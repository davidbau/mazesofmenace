// Assemble native gameplay owners in dependency order. The session installs
// presentation, message history, tutorial suspension and module closures too.
import { requireNative as check, nativeTables, nativeLevel } from './livesnap_native.js';
import { projectIdentityState, captureIdentityState } from './livesnap_identity.js';
import { projectDungeonState, captureDungeonState, captureLevelOverview } from './livesnap_dungeon.js';
import { projectObjectKnowledge, captureObjectKnowledge } from './livesnap_knowledge.js';
import { projectProgressState, captureProgressState } from './livesnap_progress.js';
import { projectScriptState, captureScriptState } from './livesnap_script.js';
import { projectCommandContext, captureCommandContext, commandContextFreeObjects } from './livesnap_context.js';
import { projectHeroState, captureHeroState, heroFreeObjects } from './livesnap_hero.js';
import { projectLevelOwners, captureLevelOwners } from './livesnap_level_owners.js';
import { materializeRetainedLevels, collectRetainedLevels } from './livesnap_retained.js';
import { captureEntityMaps } from './livesnap_world.js';
import { isaac64_init } from './isaac64.js';
import { levelWallSet } from './livesnap_glyph.js';

// An untouched display/Lua stream is lazy in the native JS engine. Construct
// its specified initial state without advancing or installing a live stream.
function untouchedStream(seed) {
    let value = BigInt(seed) & 0xffffffffffffffffn;
    const bytes = new Uint8Array(8);
    for (let i = 0; i < bytes.length; i++, value >>= 8n) bytes[i] = Number(value & 255n);
    return isaac64_init(bytes);
}

export function projectGameplayState(state, registry, launch, symbols, mode = 'continuous') {
    check(!state.global.rng.boundaryReseeding, 'rng.boundaryReseeding', 'level-stream mode is not implemented');
    const mons = launch.mons.map(mon => ({ ...mon }));
    let tables = nativeTables(registry, { ...launch, mons });
    const dungeon = projectDungeonState(state, tables);
    tables = { ...tables, dungeons: dungeon.root.dungeons, dungeonKeys: dungeon.root.dungeon_keys };
    const knowledge = projectObjectKnowledge(state.global, tables, launch.obj_descr);
    tables = { ...tables, objects: knowledge.objects };
    const identity = projectIdentityState(state.global, registry, launch);
    const heroPosition = { ux: state.global.hero.position[0], uy: state.global.hero.position[1],
        uz: nativeLevel(state.manifest.currentLevel, tables) };
    const world = projectLevelOwners(state, tables, symbols, heroPosition);
    const hero = projectHeroState(state, tables, symbols, world.entities);
    const { context, iflags, ...command } = projectCommandContext(state, tables, world, dungeon.root, mode);
    const root = { ...identity.root, ...dungeon.root, ...knowledge,
        ...materializeRetainedLevels(world, state, tables), ...hero,
        ...projectProgressState(state, tables), ...projectScriptState(state.global.scriptState, mode), ...command,
        context: { ...identity.root.context, ...context }, iflags: { ...identity.root.iflags, ...iflags }, mons,
        extensionTypes: launch.extensionTypes, coreCtx: structuredClone(state.global.rng.core),
        dispCtx: structuredClone(state.global.rng.display), luaCtx: structuredClone(state.global.rng.lua),
        scheduler_extensions: structuredClone(state.global.scheduler.extensions) };
    return { root, tables, identity, entities: world.entities,
        bubbles: { traversal: dungeon.planeBubbleTraversal,
            waterLevel: structuredClone(state.levels.get(state.manifest.currentLevel).waterLevel) } };
}

export function captureGameplayState(root, registry, bubbles, freeObjects = []) {
    const tables = nativeTables(registry, { ...root, dungeonKeys: root.dungeon_keys,
        extensionTypes: root.extensionHost?.types ?? root.extensionTypes });
    const collected = collectRetainedLevels(root, tables, bubbles.waterLevel);
    const { current, levels, levelRoots, lastActiveMoves } = collected;
    const wallSets = new Map([...levels.keys()].map(id => [id, levelWallSet(root, nativeLevel(id, tables))]));
    const free = [...heroFreeObjects(root), ...commandContextFreeObjects(root), ...freeObjects];
    const world = captureEntityMaps(root, levels, tables, wallSets, free);
    const owners = captureLevelOwners(root, levels, levelRoots, lastActiveMoves, current, world.entities, tables);
    const { knowledge, staticOverlays } = captureObjectKnowledge(root, tables);
    const { progress, eggKnowledge } = captureProgressState(root, tables);
    const global = { ...captureIdentityState(root, registry),
        hero: captureHeroState(root, tables, world.entities, wallSets.get(current), !!root.context.travel),
        dungeon: captureDungeonState(root, tables, levels, bubbles.traversal),
        knowledge: { ...knowledge, eggKnowledge, levelOverview: captureLevelOverview(root, tables, levels) },
        progress, staticOverlays, scriptState: captureScriptState(root),
        commandContext: captureCommandContext(root, tables, world.entities),
        entities: { ...world.documents.get('global').entities, ...owners.global.entities },
        scheduler: { ...owners.global.scheduler, extensions: structuredClone(root.scheduler_extensions || {}) },
        ordering: { ...owners.global.ordering,
            migratingMonsters: (root.migrating_mons || []).map(m => `monster:${m.m_id}`),
            followersInTransit: (root.mydogs || []).map(m => `monster:${m.m_id}`),
            migratingObjects: (root.migrating_objs || []).map(o => `object:${o.o_id}`),
            billObjects: [...(root.billobjs || []), ...[...levels]
                .filter(([id]) => id !== current).sort(([a], [b]) => Number(a.slice(6)) - Number(b.slice(6)))
                .flatMap(([, level]) => level._saved_billobjs || [])].map(o => `object:${o.o_id}`) },
        rng: structuredClone({ core: root.coreCtx, display: root.dispCtx ?? untouchedStream(root.currentSeed),
            lua: root.luaCtx ?? untouchedStream(root.currentSeed) }) };
    const documents = new Map();
    for (const id of levels.keys()) {
        const map = world.documents.get(id), features = owners.documents.get(id);
        documents.set(id, { ...map, ...features, levelId: id,
            entities: { ...map.entities, ...features.entities },
            ordering: { ...map.ordering, ...features.ordering }, waterLevel: collected.waterLevels.get(id) });
    }
    return { global, levels: documents, current, entities: world.entities, tables };
}
