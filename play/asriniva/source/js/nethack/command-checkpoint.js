// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor, messageTimers } from './native/state-bridge.js';

import { wishState } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

const CHECKPOINT_PAGE_BYTES = 384;
const ACCESS_MODE = 3; // zero means read-only
const CHRONICLE = 0; // position in the copied arrays

// Keep untouched spans together. Split changed spans at page boundaries in a single pass.
function captureHeapRange(memory, start, end, previous = []) {
    // The heap only grows between restores. Restoring also reinstalls its page lists.
    if (start === end) return previous;
    // Every prior span contributes at least one page. Splits and new bytes append more.
    const pages = Array(previous.length), heap = memory.HEAPU8;
    let count = 0;
    for (let p = 0; p < previous.length; p++) {
        const page = previous[p], size = page.length;
        if (size <= CHECKPOINT_PAGE_BYTES) {
            pages[count++] = memory.matches(start, page) ? page : heap.slice(start, start + size);
            start += size;
            continue;
        }
        let pos = 0;
        while (pos < size) {
            const changed = memory.firstDiff(start, page, pos, size);
            if (changed < 0) {
                pages[count++] = pos === 0 ? page : page.subarray(pos);
                break;
            }
            const cleanEnd = changed - changed % CHECKPOINT_PAGE_BYTES;
            if (cleanEnd > pos) pages[count++] = page.subarray(pos, cleanEnd);
            pos = Math.min(cleanEnd + CHECKPOINT_PAGE_BYTES, size);
            pages[count++] = heap.slice(start + cleanEnd, start + pos);
        }
        start += size;
    }
    if (start < end) pages[count] = heap.slice(start, end);
    return pages;
}

// Only checkpoints can share unchanged words. Live draws refill arrays in place,
// so a restore deliberately supplies no prior state and gets fresh arrays.
function copyRngState(state, prior) {
    return {...state, rnglist:state.rnglist.map((stream, i) => {
        const current = stream.rng_state, last = prior?.rnglist[i].rng_state;
        return {...stream, rng_state:{...current,
            m:snapshot(current.m, last?.m), r:snapshot(current.r, last?.r)}};
    })};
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

// live is [blocks shared with other checkpoints, later blocks], each a flat list of block and size.
function restoreAllocations(memory, live) {
    const {live:prior, added, resized} = memory.allocationLog ?? {};
    if (prior?.[0] === live[0]) {
        for (const address of added) memory.live.delete(address);
        for (const [block, size] of resized) block.size = size;
        added.clear();
        resized.clear();
        if (prior === live) return;
        // The common prefix is in Map order. Replace only the old suffix.
        for (let i = 0; i < prior[1]?.length; i += 2)
            memory.live.delete(prior[1][i].address);
    } else memory.live = new Map();
    for (const part of live) if (part !== prior?.[0]) for (let i = 0; i < part.length; i += 2) {
        const block = part[i];
        memory.live.set(block.address, block);
        block.size = part[i + 1];
    }
    trackAllocations(memory, live);
}

// Mutable containers need a fresh copy on every restore. Other fields retain identity.
const identity = value => value;
function field(object, key, copy = identity) {
    const saved = copy(object[key]);
    return () => { object[key] = copy(saved); };
}

// Only the append-only chronicle can identify its prefix by the final entry.
// Preserve holes in message and wish rings even when the value is undefined.
function snapshot(array, prior, isChronicle) {
    if (array.length !== prior?.length) return array.slice();
    if (ArrayBuffer.isView(array)) {
        for (let i = array.length - 1; i >= 0; i--)
            if (array[i] !== prior[i]) return array.slice();
        return prior;
    }
    for (let i = array.length - 1; i >= 0; i--) {
        if (array[i] !== prior[i] || (i in array) !== (i in prior)) return array.slice();
        if (isChronicle) break;
    }
    return prior;
}

export function captureCommand(program) {
    const env = program.environment, { memory, filesystem:fs } = env;
    // The first monster move can initialize the trap-note buffer after a portable import.
    env.prepareTrapState();
    const statics = memory.commandStatics ??= [];
    memory.rememberCommandStatic ??= (at, size) => statics.push([at, memory.HEAPU8.slice(at, at + size)]);
    const staticCount = statics.length;
    const restoreLua = env.captureLuaStates?.();
    const restoreExtension = env.extensions?.captureCommand?.();
    const owner = nativeStateFor(env), wishes = wishState(env), cursor = wishes.wish_history_idx;
    const timers = messageTimers(env);
    const { movement, turn, worms } = program.commandState;
    // Movement owns a mutable coordinate pair. Save its fields as well as the reference.
    const resets = [env.capitalizedMonsterNames, owner.plineState, movement, movement.spotloc, turn, env.state('rect')]
        .map(state => state && Object.assign.bind(null, state, {...state}));
    resets.push(
        field(owner.repeatCommands, 'entries', entries => entries?.slice() ?? null),
        field(owner.toplHistory, 'pending'),
        field(env, 'commandBindingChanges', changes => changes?.size ? new Map(changes) : undefined),
        env.restoreLevels ??= env.captureLevels?.(),
        field(timers.weapon, 'do_not_annoy'),
        field(timers.siege, 'value'),
        field(timers.cannibal, 'value'),
        field(env.libc, 'errno'),
        ...['engravingStylusAllocation', 'savedMealHunger', 'customGlyphPreferences', 'finalStashAddresses', 'questLua'].map(key => field(env, key)),
        env.captureRegexHandles(), env.captureGetpos(), env.captureHiliteMenu(),
        restoreExtension && captureMapDescriptions(env), restoreExtension,
        // Commands start without glyph names. #wizcustom holds pointers to them while its menu waits for a key.
        () => env.glyphCache?.reset()
    );
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end, tail = arena.base + arena.capacity;
    const last = memory.commandPages;
    const before = captureHeapRange(memory, 0, arena.base, last?.before);
    const after = captureHeapRange(memory, tail, end, last?.after);
    const log = memory.allocationLog;
    const { live } = log && !log.added.size && !log.resized.size ? log : trackAllocations(memory);
    const rng = env.state('rnd'), randomState = copyRngState(rng, last?.randomState);
    const arrays = [owner.chronicle, worms.wheads, worms.wtails, worms.growtimeValues, wishes.wish_history.table, owner.toplHistory.moves];
    // Splits and merges replace range objects. Only saved lists share storage.
    const pages = memory.commandPages = {
        before, after, randomState, base:live[0], free:snapshot(memory.available, last?.free),
        copies:arrays.map((array, i) => snapshot(array, last?.copies[i], i === CHRONICLE))
    };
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
        let extra;
        if (streams.length !== descriptors.size) {
            if (!discardReadFile || descriptors.size !== streams.length + 1) return false;
            extra = descriptors.entries().find(([fd]) => !streams.some(([key]) => key === fd));
            const {node, flags} = extra[1];
            if (node.type !== 'file' || (flags & ACCESS_MODE)) return false;
        }
        const applyLua = restoreLua?.();
        if ((restoreLua && !applyLua) || !restoreStack()) return false;
        applyLua?.();
        if (extra) fs.close(extra[0]);
        const heap = memory.HEAPU8;
        // Leave the fixed literal arena between the two ranges intact.
        let at = 0;
        for (const range of [before, after]) {
            for (const page of range) {
                heap.set(page, at);
                at += page.length;
            }
            at = tail;
        }
        memory.commandPages = pages;
        heap.fill(0, end, memory.end);
        memory.end = end;
        for (let i = staticCount; i < statics.length; i++) {
            const [at, bytes] = statics[i];
            heap.set(bytes, at);
        }
        for (const reset of resets) reset?.();
        restoreAllocations(memory, live);
        memory.available = pages.free.slice();
        Object.assign(rng, copyRngState(randomState));
        wishes.wish_history_idx = cursor;
        arrays.forEach((array, i) => {
            const saved = pages.copies[i];
            if (Array.isArray(array)) array.length = saved.length;
            for (let j = saved.length - 1; j >= 0; j--) {
                if (i === CHRONICLE && array[j] === saved[j]) break;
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
