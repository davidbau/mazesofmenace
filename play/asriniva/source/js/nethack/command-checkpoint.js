// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { captureWishHistory } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

// Keep untouched spans together. Bisect changed spans at 2 KiB boundaries.
function captureHeapRange(memory, start, end, previous) {
    const heap = memory.HEAPU8, pages = [];
    const words = typeof Buffer === 'undefined' && new Uint32Array(memory.buffer, 0, end / 4);
    function same(page) {
        if (!words) return !Buffer.prototype.compare.call(heap, page, 0, page.length, start, start + page.length);
        const saved = new Uint32Array(page.buffer, page.byteOffset, page.length / 4);
        for (let i = 0; i < saved.length; i++) if (words[start / 4 + i] !== saved[i]) return false;
        return true;
    }
    function capture(page) {
        if (same(page)) pages.push(page);
        else if (page.length <= 2048) pages.push(heap.slice(start, start + page.length));
        else {
            const mid = Math.ceil(page.length / 4096) * 2048;
            capture(page.subarray(0, mid));
            capture(page.subarray(mid));
            return;
        }
        start += page.length;
    }
    for (const page of previous ?? []) {
        if (start + page.length > end) break;
        capture(page);
    }
    if (start < end) pages.push(heap.slice(start, end));
    return pages;
}

function restoreHeapRange(memory, start, pages) {
    const heap = memory.HEAPU8;
    for (const page of pages) {
        heap.set(page, start);
        start += page.length;
    }
}

function copyRngState(state, env, restore) {
    const cache = env.commandBatches ??= new WeakMap();
    const rnglist = state.rnglist.map(stream => {
        const rng = stream.rng_state;
        // Only the live side is a key. Between ISAAC refills only n changes.
        let batch = cache.get(rng);
        if (batch?.c === rng.c) batch = {...batch, n:rng.n};
        else {
            batch = {...rng, m:rng.m.slice(), r:rng.r.slice()};
            if (restore) cache.set(batch, rng);
            else cache.set(rng, batch);
        }
        return {...stream, rng_state:batch};
    });
    return {...state, rnglist};
}

function trackAllocations(memory, live) {
    if (!live) {
        // Share only a matching prefix in Map order. Reused addresses can have new blocks.
        const tail = [];
        let base = memory.commandAllocationBase ?? [], n = 0;
        memory.live.forEach((block, address) => {
            if (!tail.length && base[n] === address && base[n + 1] === block && base[n + 2] === block.size)
                n += 3;
            else tail.push(address, block, block.size);
        });
        if (n < base.length) base = base.slice(0, n);
        // Start a new base when most records differ. Older checkpoints keep their arrays.
        live = n < tail.length ? [base.concat(tail)] : [base, tail];
        memory.commandAllocationBase = live[0];
    }
    return memory.commandAllocationChanges = { live, added: new Set(), resized: new Map() };
}

export function captureCommand(program) {
    const env = program.environment, { memory, filesystem } = env;
    // The first monster move can initialize the trap-note buffer after a portable import.
    env.prepareTrapState();
    const statics = memory.commandStatics ??= [];
    memory.rememberCommandStatic ??= (at, size) => statics.push([at, memory.HEAPU8.slice(at, at + size)]);
    const staticCount = statics.length;
    const luaReads = env.luaLookupUndo ??= [];
    const readCount = luaReads.length, lastRead = luaReads.at(-1);
    let retainedReads;
    const capitalizedNames = {...env.capitalizedMonsterNames};
    const restoreExtension = env.extensions?.captureCommand?.();
    const restoreDescriptions = restoreExtension && captureMapDescriptions(env);
    const owner = nativeStateFor(env);
    function field(object, key, copy = value => value) {
        const saved = copy(object[key]);
        return () => { object[key] = copy(saved); };
    }
    const resets = [
        field(owner.repeatCommands, 'entries', entries => entries?.slice() ?? null),
        field(owner.toplHistory, 'moves', moves => moves.slice()),
        field(owner.toplHistory, 'pending'),
        field(env, 'commandBindingChanges', changes => changes?.size ? new Map(changes) : undefined),
        captureWishHistory(env),
        field(env.enableMthrowu().context, 'do_not_annoy'),
        field(env.enableMonsterLifecycle().siegeMessageMove, 'value'),
        field(env.lastCannibalismCheckMove, 'value'),
        field(env, 'viewClouds'),
        field(env, 'savedMealHunger'),
        env.captureRegexHandles(), env.captureGetpos(), env.captureHiliteMenu(),
        field(env, 'customGlyphPreferences'), restoreDescriptions, restoreExtension
    ];
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end;
    const before = captureHeapRange(memory, 0, arena.base, memory.commandPages?.before);
    const after = captureHeapRange(memory, arena.base + arena.capacity, end, memory.commandPages?.after);
    const previous = memory.commandAllocationChanges;
    const { live } = previous && !previous.added.size && !previous.resized.size
        ? previous : trackAllocations(memory);
    const restoreFree = field(memory, 'available', ranges => ranges.map(range => ({ ...range })));
    const rng = env.state('rnd'), randomState = copyRngState(rng, env);
    const messages = { ...owner.plineState };
    const { movement, turn, worms } = program.commandState;
    // pline appends a fresh object per event. A shared event identifies its whole
    // prefix, even after branching. Worm slots can change independently.
    const arrays = [owner.chronicle, worms.wheads, worms.wtails, worms.growtimeValues];
    const copies = arrays.map((array, i) => {
        const prior = memory.commandPages?.copies[i];
        return prior?.length === array.length && (i ? array.every((v,j) => v === prior[j])
            : array.at(-1) === prior.at(-1)) ? prior : array.slice();
    });
    const pages = memory.commandPages = { before, after, copies };
    const movementState = { ...movement, spotloc: { ...movement.spotloc } }, turnState = { ...turn };
    const restoreStack = env.transport.captureStackChunks();
    const restoreStdio = program.stdio.commandCheckpoint();
    const descriptors = [...filesystem.descriptors].map(([fd, stream]) =>
        ({ fd, stream, position: stream.position, length: stream.node.bytes?.length }));
    const cwd = filesystem.currentPath, restoreErrno = field(env.libc, 'errno');
    const restoreStylus = field(env, 'engravingStylusAllocation');
    const rc = env.undoOptionsFile, changedOptionsFile = env.changedOptionsFile;
    if (rc && !rc.bytes) rc.bytes = rc.node.bytes.slice();

    const restore = (discardReadFile = false) => {
        if (arena.overflow !== overflow || filesystem.currentPath !== cwd
            || (rc && rc.node !== env.undoOptionsFile?.node)
            || descriptors.some(({fd, stream}) => filesystem.descriptors.get(fd) !== stream)) return false;
        let readFd;
        if (descriptors.length !== filesystem.descriptors.size) {
            if (!discardReadFile || filesystem.descriptors.size !== descriptors.length + 1) return false;
            const [fd, stream] = [...filesystem.descriptors].find(([fd]) => !descriptors.some(saved => saved.fd === fd));
            if (stream.node.type !== 'file' || (stream.flags & 3) !== 0) return false;
            readFd = fd;
        }
        // Replaying to the redo editor can recreate the same raw reads with new closures.
        const compareReads = luaReads[readCount - 1] !== lastRead;
        const overlap = Math.min(readCount, luaReads.length);
        if (compareReads) {
            if (!retainedReads) return false;
            for (let i = 0; i < overlap; i++) {
                const live = luaReads[i], saved = retainedReads[i];
                if (live !== saved && live.identity.some((field,j) => field !== saved.identity[j])) return false;
            }
        }
        if (!restoreStack()) return false;
        restoreStylus();
        if (rc && rc !== env.undoOptionsFile) {
            filesystem.restoreFileBytes(rc.node, rc.bytes);
            env.undoOptionsFile = rc;
            env.changedOptionsFile = changedOptionsFile;
        }
        if (compareReads) for (let i = 0; i < overlap; i++) luaReads[i] = retainedReads[i];
        if (readFd !== undefined) filesystem.close(readFd);
        while (luaReads.length > readCount) luaReads.pop()();
        while (luaReads.length < readCount) {
            const lookup = retainedReads[luaReads.length];
            lookup.redo();
            luaReads.push(lookup);
        }
        restoreHeapRange(memory, 0, before);
        restoreHeapRange(memory, arena.base + arena.capacity, after);
        memory.commandPages = pages;
        memory.HEAPU8.fill(0, end, memory.end);
        memory.end = end;
        for (let i = staticCount; i < statics.length; i++) {
            const [at, bytes] = statics[i];
            memory.HEAPU8.set(bytes, at);
        }
        if (env.capitalizedMonsterNames) Object.assign(env.capitalizedMonsterNames, capitalizedNames);
        for (const reset of resets) reset?.();
        const changes = memory.commandAllocationChanges;
        if (changes?.live === live) {
            for (const address of changes.added) memory.live.delete(address);
            for (const [block, size] of changes.resized) block.size = size;
            changes.added.clear();
            changes.resized.clear();
        } else {
            memory.live = new Map();
            for (const part of live) for (let i = 0; i < part.length; i += 3) {
                memory.live.set(part[i], part[i + 1]);
                part[i + 1].size = part[i + 2];
            }
            trackAllocations(memory, live);
        }
        restoreFree();
        Object.assign(rng, copyRngState(randomState, env, true));
        Object.assign(owner.plineState, messages);
        Object.assign(movement, movementState, { spotloc: { ...movementState.spotloc } });
        Object.assign(turn, turnState);
        owner.chronicle.length = copies[0].length;
        arrays.forEach((array, i) => {
            const saved = copies[i];
            for (let j = saved.length - 1; j >= 0; j--) {
                if (!i && array[j] === saved[j]) break;
                array[j] = saved[j];
            }
        });
        restoreStdio();
        restoreErrno();
        for (const { stream, position, length, rngBytes } of descriptors) {
            stream.position = position;
            if (rngBytes) filesystem.restoreFileBytes(stream.node, rngBytes);
            else if (stream.node.name === 'rng.log') stream.node.bytes = stream.node.bytes.subarray(0, length);
        }
        // A pending editor belongs to the abandoned command.
        env.resumeMoreInput = env.resumeCountInput = env.resumeLineInput = env.resumePositionInput = undefined;
        return true;
    };
    restore.keepForRedo = () => {
        // Even an empty saved read list means the output and RNG bytes are retained too.
        if (retainedReads) return true;
        if (descriptors.some(({stream, length, rngBytes}) => stream.node.name === 'rng.log'
            && !rngBytes && stream.node.bytes.length < length) || !restoreStdio.keepForRedo()) return false;
        for (const entry of descriptors) {
            if (entry.length && entry.stream.node.name === 'rng.log') entry.rngBytes ??= entry.stream.node.bytes.slice(0, entry.length);
        }
        if (luaReads[readCount - 1] === lastRead) retainedReads = luaReads.slice(0, readCount);
        return true;
    };
    return restore;
}
