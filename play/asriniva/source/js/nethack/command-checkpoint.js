// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { wishState } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

// Keep untouched spans together. Bisect changed spans at 384-byte boundaries.
function captureHeapRange(memory, start, end, previous) {
    // Every prior span contributes at least one page. Splits and new bytes append more.
    const pages = Array(previous?.length ?? 0), heap = memory.HEAPU8;
    let i = 0;
    function capture(page) {
        const n = page.length;
        if (memory.matches(start, page)) pages[i++] = page;
        else if (n <= 384) pages[i++] = heap.slice(start, start + n);
        else {
            const mid = Math.ceil(n / 768) * 384;
            capture(page.subarray(0, mid));
            return capture(page.subarray(mid));
        }
        start += n;
    }
    previous?.forEach(capture);
    if (start < end) pages[i] = heap.slice(start, end);
    return pages;
}

function copyRngState(state) {
    const rnglist = state.rnglist.map(stream => {
        stream.rng_state.shared = true;
        return {...stream, rng_state:{...stream.rng_state}};
    });
    return {...state, rnglist};
}

function trackAllocations(memory, live) {
    if (!live) {
        // Share only a matching prefix in Map order. Reused addresses can have new blocks.
        const tail = [];
        let base = memory.commandPages?.base ?? [], n = 0;
        // A block keeps its address for life. Its size can change in place.
        memory.live.forEach((block, address) => {
            if (!tail.length && base[n] === block && base[n + 1] === block.size) n += 2;
            else {
                block.address ??= address;
                tail.push(block, block.size);
            }
        });
        if (n < base.length) base = base.slice(0, n);
        // Rebase when more than a third is new, so later checkpoints can share that suffix too.
        live = n < 2 * tail.length ? [n ? base.concat(tail) : tail] : [base, tail];
    }
    return memory.allocationLog = { live, added: new Set(), resized: new Map() };
}

// Mutable containers need a fresh copy on every restore. Other fields retain identity.
function field(object, key, copy) {
    const saved = copy(object[key]);
    return () => { object[key] = copy(saved); };
}
function save(object, ...keys) {
    const saved = keys.length ? {} : {...object};
    for (const key of keys) saved[key] = object[key];
    return Object.assign.bind(null, object, saved);
}

export function captureCommand(program) {
    const env = program.environment, { memory, filesystem:fs } = env;
    // The first monster move can initialize the trap-note buffer after a portable import.
    env.prepareTrapState();
    const statics = memory.commandStatics ??= [];
    memory.rememberCommandStatic ??= (at, size) => statics.push([at, memory.HEAPU8.slice(at, at + size)]);
    const staticCount = statics.length;
    const luaReads = env.luaLookupUndo ??= [];
    const readCount = luaReads.length, lastRead = luaReads.at(-1);
    const restoreExtension = env.extensions?.captureCommand?.();
    const owner = nativeStateFor(env), wishes = wishState(env), cursor = wishes.wish_history_idx;
    const { movement, turn, worms } = program.commandState;
    // Movement owns a mutable coordinate pair. Save its fields as well as the reference.
    const resets = [env.capitalizedMonsterNames, owner.plineState, movement, movement.spotloc, turn, env.state('rect')]
        .map(state => state && save(state));
    resets.push(
        field(owner.repeatCommands, 'entries', entries => entries?.slice() ?? null),
        save(owner.toplHistory, 'pending'),
        field(env, 'commandBindingChanges', changes => changes?.size ? new Map(changes) : undefined),
        env.restoreLevels ??= env.captureLevels?.(),
        save(env.enableMthrowu().context, 'do_not_annoy'),
        save(env.enableMonsterLifecycle().siegeMessageMove, 'value'),
        save(env.lastCannibalismCheckMove, 'value'),
        save(env.libc, 'errno'),
        save(env, 'engravingStylusAllocation', 'viewClouds', 'savedMealHunger', 'customGlyphPreferences'),
        env.captureRegexHandles(), env.captureGetpos(), env.captureHiliteMenu(),
        restoreExtension && captureMapDescriptions(env), restoreExtension
    );
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end, tail = arena.base + arena.capacity;
    const last = memory.commandPages;
    const before = captureHeapRange(memory, 0, arena.base, last?.before);
    const after = captureHeapRange(memory, tail, end, last?.after);
    const previous = memory.allocationLog;
    const { live } = previous && !previous.added.size && !previous.resized.size
        ? previous : trackAllocations(memory);
    const rng = env.state('rnd'), randomState = copyRngState(rng);
    // pline appends a fresh object per event. A shared event identifies its whole
    // prefix, even after branching. Worm slots can change independently.
    const arrays = [owner.chronicle, worms.wheads, worms.wtails, worms.growtimeValues, wishes.wish_history.table, owner.toplHistory.moves];
    const copies = arrays.map((array, i) => {
        const prior = last?.copies[i];
        if (prior?.length !== array.length || (!i && array.at(-1) !== prior.at(-1))) return array.slice();
        // Message and wish rings can wrap to the same cursor with changed slots.
        if (i) for (let j = 0; j < array.length; j++) {
            if (array[j] !== prior[j] || (j in array) !== (j in prior)) return array.slice();
        }
        return prior;
    });
    // The allocator replaces split and merged ranges while command pages exist.
    const pages = memory.commandPages = { before, after, copies, free:memory.available.slice(), base:live[0] };
    const restoreStack = env.transport.captureStackChunks();
    resets.push(program.stdio.commandCheckpoint());
    // A later branch can replace the log with different bytes of the same length.
    const streams = Array.from(fs.descriptors, ([fd, stream]) =>
        [fd, stream, stream.position, stream.flags,
            stream.node.name === 'rng.log' && fs.checkpointFile(stream.node)]);
    const cwd = fs.currentPath, rc = env.undoOptionsFile;

    return (discardReadFile = false) => {
        const {descriptors} = fs;
        if (arena.overflow !== overflow || fs.currentPath !== cwd
            || (rc && rc !== env.undoOptionsFile)
            || streams.some(([fd, stream]) => descriptors.get(fd) !== stream)) return false;
        let readFd;
        if (streams.length !== descriptors.size) {
            if (!discardReadFile || descriptors.size !== streams.length + 1) return false;
            const [fd, stream] = descriptors.entries().find(([fd]) => !streams.some(([key]) => key === fd));
            if (stream.node.type !== 'file' || (stream.flags & 3) !== 0) return false;
            readFd = fd;
        }
        // Each read retains its own prefix. Validate recreated reads before
        // changing the stack, stopping at the first shared node.
        let first = readCount, pending;
        for (let read = lastRead; read && read !== luaReads[first - 1]; read = read.previous) {
            const live = luaReads[--first];
            if (live && live.identity.some((field,j) => field !== read.identity[j])) return false;
            (pending ??= []).push(read);
        }
        if (!restoreStack()) return false;
        if (readFd !== undefined) fs.close(readFd);
        while (luaReads.length > readCount) luaReads.pop().restore();
        while (pending?.length) {
            const read = pending.pop();
            if (first === luaReads.length) read.redo();
            luaReads[first++] = read;
        }
        const heap = memory.HEAPU8;
        // Leave the fixed literal arena between the two ranges intact.
        for (const range of [before, after]) {
            let at = range === before ? 0 : tail;
            for (const page of range) {
                heap.set(page, at);
                at += page.length;
            }
        }
        memory.commandPages = pages;
        heap.fill(0, end, memory.end);
        memory.end = end;
        for (let i = staticCount; i < statics.length; i++) {
            const [at, bytes] = statics[i];
            heap.set(bytes, at);
        }
        for (const reset of resets) reset?.();
        const {live:prior, added, resized} = memory.allocationLog ?? {};
        if (prior?.[0] === live[0]) {
            for (const address of added) memory.live.delete(address);
            for (const [block, size] of resized) block.size = size;
            added.clear();
            resized.clear();
            // The common prefix is in Map order. Replace only the old suffix.
            if (prior !== live) for (let i = 0; i < prior[1]?.length; i += 2)
                memory.live.delete(prior[1][i].address);
        } else memory.live = new Map();
        if (prior !== live) {
            for (const part of live) if (part !== prior?.[0]) for (let i = 0; i < part.length; i += 2) {
                const block = part[i];
                memory.live.set(block.address, block);
                block.size = part[i + 1];
            }
            trackAllocations(memory, live);
        }
        memory.available = pages.free.slice();
        Object.assign(rng, copyRngState(randomState));
        wishes.wish_history_idx = cursor;
        arrays.forEach((array, i) => {
            const saved = copies[i];
            if (Array.isArray(array)) array.length = saved.length;
            for (let j = saved.length - 1; j >= 0; j--) {
                if (!i && array[j] === saved[j]) break;
                if (j in saved) array[j] = saved[j];
                else delete array[j];
            }
        });
        for (const [, stream, position, flags, log] of streams) {
            stream.position = position;
            stream.flags = flags;
            if (log) fs.checkpointFile(stream.node, log);
        }
        // A pending editor belongs to the abandoned command.
        env.resumeMoreInput = env.resumeCountInput = env.resumeLineInput = env.resumePositionInput = undefined;
        return true;
    };
}
