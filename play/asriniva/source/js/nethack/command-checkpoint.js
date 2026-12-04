// One private command start. Portable saves and undo history have separate lifetimes.
import { nativeStateFor } from './native/state-bridge.js';

import { captureWishHistory } from './zap.js';
import { captureMapDescriptions } from './map-descriptions.js';

export function captureCommand(program) {
    const env = program.environment, { memory, filesystem } = env;
    const statics = memory.commandStatics ??= [];
    memory.rememberCommandStatic ??= (at, size) => statics.push([at, memory.HEAPU8.slice(at, at + size)]);
    const staticCount = statics.length;
    const luaReads = env.luaLookupUndo ??= [];
    const readCount = luaReads.length, lastRead = luaReads.at(-1);
    const capitalizedNames = {...env.capitalizedMonsterNames};
    const restoreExtension = env.extensions?.captureCommand?.();
    const restoreDescriptions = restoreExtension && captureMapDescriptions(env);
    const restoreWishes = captureWishHistory(env);
    const conduct = env.undoConduct;
    const glyphPreferences=env.customGlyphPreferences;
    const arena = env.transport.commandLiteralArena();
    const overflow = arena.overflow, end = memory.end;
    const before = memory.HEAPU8.slice(0, arena.base);
    const after = memory.HEAPU8.slice(arena.base + arena.capacity, end);
    const live = new Map(memory.live), free = structuredClone(memory.available);
    const sizes = Uint32Array.from(live.values(), block => block.size);
    const rng = env.state('rnd'), randomState = structuredClone(rng);
    const owner = nativeStateFor(env);
    const repeat = structuredClone(owner.repeatCommands.entries), messages = { ...owner.plineState };
    const history = owner.toplHistory, moves = history.moves.slice(), pending = history.pendingMove;
    const chronicle = owner.chronicle.slice();
    const { movement, turn } = program.commandState;
    const movementState = { ...movement, spotloc: { ...movement.spotloc } }, turnState = { ...turn };
    const restoreStack = env.transport.captureStackChunks();
    const restoreStdio = program.stdio.commandCheckpoint();
    const descriptors = [...filesystem.descriptors].map(([fd, stream]) =>
        ({ fd, stream, position: stream.position, length: stream.node.bytes?.length }));
    const cwd = filesystem.currentPath, errno = env.libc.errno;

    const restore = () => {
        if (arena.overflow !== overflow || filesystem.currentPath !== cwd
            || descriptors.length !== filesystem.descriptors.size
            || descriptors.some(({fd, stream}) => filesystem.descriptors.get(fd) !== stream)) return false;
        if (luaReads[readCount - 1] !== lastRead || !restoreStack()) return false;
        while (luaReads.length > readCount) luaReads.pop()();
        memory.HEAPU8.set(before);
        memory.HEAPU8.set(after, arena.base + arena.capacity);
        memory.HEAPU8.fill(0, end, memory.end);
        memory.end = end;
        for (let i = staticCount; i < statics.length; i++) {
            const [at, bytes] = statics[i];
            memory.HEAPU8.set(bytes, at);
        }
        if (env.capitalizedMonsterNames) Object.assign(env.capitalizedMonsterNames, capitalizedNames);
        restoreWishes();
        env.undoConduct = conduct;
        env.customGlyphPreferences=glyphPreferences;
        restoreDescriptions?.();
        restoreExtension?.();
        memory.live = new Map(live);
        let index = 0;
        for (const block of live.values()) block.size = sizes[index++];
        memory.available = structuredClone(free);
        Object.assign(rng, structuredClone(randomState));
        Object.assign(owner.plineState, messages);
        owner.repeatCommands.entries = structuredClone(repeat);
        history.moves = moves.slice();
        history.pendingMove = pending;
        owner.chronicle.splice(0, owner.chronicle.length, ...chronicle);
        Object.assign(movement, movementState, { spotloc: { ...movementState.spotloc } });
        Object.assign(turn, turnState);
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
        for (const entry of descriptors) {
            if (entry.stream.node.name === 'rng.log') entry.rngBytes ??= entry.stream.node.bytes.slice(0, entry.length);
        }
        return true;
    };
    return restore;
}
