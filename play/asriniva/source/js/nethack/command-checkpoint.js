// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { captureWishHistory } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

// Share unchanged 4 KiB pages. Only the live heap view may alias C memory.
function captureHeapRange(memory, start, end, previous) {
    const heap = memory.HEAPU8;
    // CMemory aligns both bounds to 16 bytes.
    const words = typeof Buffer === 'undefined' && new Uint32Array(memory.buffer, 0, end / 4);
    const pages = [];
    for (let at = start; at < end; at += 4096) {
        const stop = Math.min(at + 4096, end);
        const page = previous?.[pages.length];
        let same = page?.length === stop - at;
        if (same && !words) same = Buffer.prototype.compare.call(heap, page, 0, page.length, at, stop) === 0;
        else if (same) {
            const saved = new Uint32Array(page.buffer), offset = at / 4;
            for (let i = 0; same && i < saved.length; i++) same = words[offset + i] === saved[i];
        }
        pages.push(same ? page : heap.slice(at, stop));
    }
    return pages;
}

function restoreHeapRange(memory, start, pages) {
    const heap = memory.HEAPU8;
    for (const page of pages) {
        heap.set(page, start);
        start += page.length;
    }
}

function copyFreeList(ranges) {
    return ranges.map(({address, capacity}) => ({address, capacity}));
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
    const restoreWishes = captureWishHistory(env);
    const projectiles = env.enableMthrowu().context, siege = env.enableMonsterLifecycle().siegeMessageMove;
    const weaponMove = projectiles.do_not_annoy, siegeMove = siege.value;
    const cannibalismMove = env.lastCannibalismCheckMove.value;
    const mealHunger = env.savedMealHunger;
    const bindingChanges = env.commandBindingChanges?.size ? [...env.commandBindingChanges] : undefined;
    const restoreRegexHandles = env.captureRegexHandles();
    const restoreGetpos = env.captureGetpos();
    const restoreHiliteMenu = env.captureHiliteMenu();
    const glyphPreferences=env.customGlyphPreferences;
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end;
    const before = captureHeapRange(memory, 0, arena.base, memory.commandPages?.before);
    const after = captureHeapRange(memory, arena.base + arena.capacity, end, memory.commandPages?.after);
    const pages = memory.commandPages = { before, after };
    const previous = memory.commandAllocationChanges;
    const { live } = previous && !previous.added.size && !previous.resized.size
        ? previous : trackAllocations(memory);
    const free = copyFreeList(memory.available);
    const rng = env.state('rnd'), randomState = copyRngState(rng, env);
    const owner = nativeStateFor(env);
    // Repeat entries are read-only. Peeking materializes mutable nodes in the heap.
    const repeat = owner.repeatCommands.entries?.slice(), messages = { ...owner.plineState };
    const history = owner.toplHistory, moves = history.moves.slice(), pending = history.pending;
    const chronicle = owner.chronicle.slice();
    const { movement, turn, worms } = program.commandState;
    // The segment nodes are in the heap; their roots and growth clocks belong to WORM.
    const heads = worms.wheads.slice(), tails = worms.wtails.slice(), growTimes = worms.growtimeValues.slice();
    const movementState = { ...movement, spotloc: { ...movement.spotloc } }, turnState = { ...turn };
    const restoreStack = env.transport.captureStackChunks();
    const restoreStdio = program.stdio.commandCheckpoint();
    const descriptors = [...filesystem.descriptors].map(([fd, stream]) =>
        ({ fd, stream, position: stream.position, length: stream.node.bytes?.length }));
    const cwd = filesystem.currentPath, errno = env.libc.errno;
    const stylusAllocation = env.engravingStylusAllocation;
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
        env.engravingStylusAllocation = stylusAllocation;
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
        restoreWishes();
        projectiles.do_not_annoy = weaponMove;
        siege.value = siegeMove;
        env.lastCannibalismCheckMove.value = cannibalismMove;
        env.savedMealHunger = mealHunger;
        env.commandBindingChanges = bindingChanges && new Map(bindingChanges);
        restoreRegexHandles();
        restoreGetpos();
        restoreHiliteMenu();
        env.customGlyphPreferences=glyphPreferences;
        restoreDescriptions?.();
        restoreExtension?.();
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
        memory.available = copyFreeList(free);
        Object.assign(rng, copyRngState(randomState, env, true));
        Object.assign(owner.plineState, messages);
        owner.repeatCommands.entries = repeat?.slice() ?? null;
        history.moves = moves.slice();
        history.pending = pending;
        owner.chronicle.splice(0, owner.chronicle.length, ...chronicle);
        Object.assign(movement, movementState, { spotloc: { ...movementState.spotloc } });
        Object.assign(turn, turnState);
        for (let i = 0; i < heads.length; ++i) {
            worms.wheads[i] = heads[i];
            worms.wtails[i] = tails[i];
        }
        worms.growtimeValues.set(growTimes);
        restoreStdio();
        env.libc.errno = errno;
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
