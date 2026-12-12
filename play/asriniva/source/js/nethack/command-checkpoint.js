// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { captureWishHistory } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

// CMemory aligns every allocation and its end to 16 bytes. Compare complete
// words and let adjacent checkpoints share unchanged 16 KiB pages.
function captureHeapRange(memory, start, end, previous) {
    const words = new Uint32Array(memory.buffer, start, (end - start) / 4);
    const bytes = typeof Buffer === 'undefined' ? undefined : Buffer.from(memory.buffer, start, end - start);
    const pages = [];
    for (let at = 0; at < words.length; at += 4096) {
        const length = Math.min(4096, words.length - at);
        const page = previous?.[pages.length];
        let matched = 0;
        if (page?.length === length) {
            if (bytes) {
                const saved = Buffer.from(page.buffer, page.byteOffset, page.byteLength);
                if (bytes.compare(saved, 0, saved.length, at * 4, (at + length) * 4) === 0) matched = length;
            } else {
                while (matched < length && page[matched] === words[at + matched]) matched++;
            }
        }
        pages.push(matched === length ? page : words.slice(at, at + length));
    }
    return pages;
}

function restoreHeapRange(memory, start, pages) {
    for (const page of pages) {
        new Uint32Array(memory.buffer, start, page.length).set(page);
        start += page.byteLength;
    }
}

function copyFreeList(ranges) {
    return ranges.map(({address, capacity}) => ({address, capacity}));
}

function copyRngState(state) {
    const rnglist = state.rnglist.map(stream => {
        const rng = stream.rng_state;
        return {...stream, rng_state:{...rng, m:rng.m.slice(), r:rng.r.slice()}};
    });
    return {...state, rnglist};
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
    const conduct = env.undoConduct;
    const glyphPreferences=env.customGlyphPreferences;
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end;
    const before = captureHeapRange(memory, 0, arena.base, memory.commandPages?.before);
    const after = captureHeapRange(memory, arena.base + arena.capacity, end, memory.commandPages?.after);
    memory.commandPages = { before, after };
    const previous = memory.commandAllocationChanges;
    const unchanged = previous && !previous.added.size && !previous.resized.size;
    const live = unchanged ? previous.live : new Map(memory.live);
    const sizes = unchanged ? previous.sizes : Uint32Array.from(live.values(), block => block.size);
    const free = copyFreeList(memory.available);
    const trackAllocations = () => ({ live, sizes, added: new Set(), resized: new Map() });
    memory.commandAllocationChanges = trackAllocations();
    const rng = env.state('rnd'), randomState = copyRngState(rng);
    const owner = nativeStateFor(env);
    const repeat = structuredClone(owner.repeatCommands.entries), messages = { ...owner.plineState };
    const history = owner.toplHistory, moves = history.moves.slice(), pending = history.pendingMove;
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
        env.undoConduct = conduct;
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
            memory.live = new Map(live);
            let index = 0;
            for (const block of live.values()) block.size = sizes[index++];
            memory.commandAllocationChanges = trackAllocations();
        }
        memory.available = copyFreeList(free);
        Object.assign(rng, copyRngState(randomState));
        Object.assign(owner.plineState, messages);
        owner.repeatCommands.entries = structuredClone(repeat);
        history.moves = moves.slice();
        history.pendingMove = pending;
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
        return true;
    };
    restore.keepForRedo = () => {
        if (descriptors.some(({stream, length, rngBytes}) => stream.node.name === 'rng.log'
            && !rngBytes && stream.node.bytes.length < length) || !restoreStdio.keepForRedo()) return false;
        if (readCount && !retainedReads && luaReads[readCount - 1] === lastRead)
            retainedReads = luaReads.slice(0, readCount);
        for (const entry of descriptors) {
            if (entry.stream.node.name === 'rng.log') entry.rngBytes ??= entry.stream.node.bytes.slice(0, entry.length);
        }
        return true;
    };
    return restore;
}
