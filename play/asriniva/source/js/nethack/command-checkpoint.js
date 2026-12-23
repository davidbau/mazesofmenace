// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { captureWishHistory } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

// Keep untouched spans together. Bisect changed spans at 1 KiB boundaries.
function captureHeapRange(memory, start, end, previous) {
    const pages = [];
    function capture(page) {
        if (memory.matches(start,page)) pages.push(page);
        else if (page.length <= 1024) pages.push(memory.HEAPU8.slice(start, start + page.length));
        else {
            const mid = Math.ceil(page.length / 2048) * 1024;
            capture(page.subarray(0, mid));
            capture(page.subarray(mid));
            return;
        }
        start += page.length;
    }
    // The arena stays fixed. Only a restore can shrink memory.end, and it
    // reinstates the corresponding pages at the same time.
    previous?.forEach(capture);
    if (start < end) pages.push(memory.HEAPU8.slice(start, end));
    return pages;
}

function restoreHeapRange(heap, start, pages) {
    for (const page of pages) {
        heap.set(page, start);
        start += page.length;
    }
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
    return memory.commandAllocationChanges = { live, added: new Set(), resized: new Map() };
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
    const owner = nativeStateFor(env);
    const { movement, turn, worms } = program.commandState;
    // Movement owns a mutable coordinate pair. Save its fields as well as the reference.
    const resets = [env.capitalizedMonsterNames, owner.plineState, movement, movement.spotloc, turn]
        .map(state => state && save(state));
    resets.push(
        field(owner.repeatCommands, 'entries', entries => entries?.slice() ?? null),
        save(owner.toplHistory, 'pending'),
        field(env, 'commandBindingChanges', changes => changes?.size ? new Map(changes) : undefined),
        captureWishHistory(env),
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
    const previous = memory.commandAllocationChanges;
    const { live } = previous && !previous.added.size && !previous.resized.size
        ? previous : trackAllocations(memory);
    const restoreFree = field(memory, 'available', ranges => ranges.map(range => ({ ...range })));
    const rng = env.state('rnd'), randomState = copyRngState(rng);
    // pline appends a fresh object per event. A shared event identifies its whole
    // prefix, even after branching. Worm slots can change independently.
    const arrays = [owner.chronicle, worms.wheads, worms.wtails, worms.growtimeValues, owner.toplHistory.moves];
    const copies = arrays.map((array, i) => {
        const prior = last?.copies[i];
        if (prior?.length !== array.length || (!i && array.at(-1) !== prior.at(-1))) return array.slice();
        // Message slots may be sparse and can change anywhere in the ring.
        if (i) for (let j = 0; j < array.length; j++) {
            if (array[j] !== prior[j] || (j in array) !== (j in prior)) return array.slice();
        }
        return prior;
    });
    const pages = memory.commandPages = { before, after, copies, base:live[0] };
    const restoreStack = env.transport.captureStackChunks();
    resets.push(program.stdio.commandCheckpoint());
    // A later branch can replace the log with different bytes of the same length.
    const streams = Array.from(fs.descriptors, ([fd, stream]) =>
        ({ fd, stream, position:stream.position,
            log: stream.node.name === 'rng.log' && fs.checkpointFile(stream.node) }));
    const cwd = fs.currentPath, rc = env.undoOptionsFile;

    return (discardReadFile = false) => {
        const {descriptors} = fs;
        if (arena.overflow !== overflow || fs.currentPath !== cwd
            || (rc && rc !== env.undoOptionsFile)
            || streams.some(({fd, stream}) => descriptors.get(fd) !== stream)) return false;
        let readFd;
        if (streams.length !== descriptors.size) {
            if (!discardReadFile || descriptors.size !== streams.length + 1) return false;
            const [fd, stream] = descriptors.entries().find(([fd]) => !streams.some(saved => saved.fd === fd));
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
        restoreHeapRange(heap, 0, before);
        restoreHeapRange(heap, tail, after);
        memory.commandPages = pages;
        heap.fill(0, end, memory.end);
        memory.end = end;
        for (let i = staticCount; i < statics.length; i++) {
            const [at, bytes] = statics[i];
            heap.set(bytes, at);
        }
        for (const reset of resets) reset?.();
        const {live:prior, added, resized} = memory.commandAllocationChanges ?? {};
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
        restoreFree();
        Object.assign(rng, copyRngState(randomState));
        arrays.forEach((array, i) => {
            const saved = copies[i];
            if (Array.isArray(array)) array.length = saved.length;
            for (let j = saved.length - 1; j >= 0; j--) {
                if (!i && array[j] === saved[j]) break;
                if (j in saved) array[j] = saved[j];
                else delete array[j];
            }
        });
        for (const { stream, position, log } of streams) {
            stream.position = position;
            if (log) fs.checkpointFile(stream.node, log);
        }
        // A pending editor belongs to the abandoned command.
        env.resumeMoreInput = env.resumeCountInput = env.resumeLineInput = env.resumePositionInput = undefined;
        return true;
    };
}
