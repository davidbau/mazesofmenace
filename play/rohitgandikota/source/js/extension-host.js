// phase2/extensions/API.md:175-191,997-1124. Per-game code and native integration.
import { game } from './gstate.js';
import { createModuleState, createModuleHooks } from './extensions.js';
import { loadModules } from './extension-loader.js';
import { createExtensionRegistry, registerExtensionModule } from './extension-declarations.js';
import { buildExtensionTypes } from './extension-types.js';
import * as core from './extension-core.js';
import { createObject, objects_at, moveObject, setLock, consume, sendObject, markPrize } from './extension-objects.js';
import { hero, monsters, monsterAt, currentExtensionLevel } from './extension-queries.js';
import { createBuilders } from './extension-builders.js';
import { getmap, canSee, isLit, reveal, setDescription, setStructure, setTerrain, reflect, unreflect } from './extension-map.js';
import { createMonsterAPI, step, shove } from './extension-actors.js';
import { permuteRectangles } from './extension-permutation.js';
import { hurtle } from './dothrow.js';
import { teleport, transfer } from './extension-travel.js';

// Parent startup calls after chargen and before the native table resets.
// Restore calls before installing saved native state, then restores state maps.
export async function installGameExtensions() {
    game.extensionHost?.close?.();
    const choices = game.extensionChoices ?? [];
    const registry = createExtensionRegistry(), hooks = createModuleHooks(choices);
    const host = { registry, hooks, states: new Map(), apis: new Map(), builders: new Map(),
        reflections: new Map(),
        types: { objects: [], monsters: [], artifacts: [] }, building: false,
        dispatch: hooks.dispatch };
    game.extensionHost = host;
    host.close = await loadModules(choices, (choice, namespace) => {
        const state = createModuleState(choice.id, choice.version);
        const api = { ...core, state: state.api,
            on: (event, callback) => hooks.on(choice.id, event, callback),
            hero, monsters, monsterAt, createObject, objects_at, moveObject, consume, ...createBuilders(),
            map: { getmap, canSee, isLit, reveal, setDescription, setStructure, setTerrain, reflect, unreflect, permuteRectangles },
            setLock: (oid, lock, known) => setLock(choice.id, oid, lock, known),
            sendObject: (oid, levelId) => sendObject(choice.id, oid, levelId),
            markPrize: oid => markPrize(choice.id, oid),
            monster: createMonsterAPI(choice.id), step, shove, teleport,
            transfer: (levelId, message, at) => transfer(choice.id, levelId, message, at),
            hurtle: (dx, dy, distance) => hurtle(dx, dy, distance, false) };
        host.states.set(choice.id, state);
        host.apis.set(choice.id, api);
        registerExtensionModule(registry, choice, namespace, api);
    });
    host.types = buildExtensionTypes(registry);
    for (const { owner, definition } of registry.definitions)
        for (const level of definition.levels) host.builders.set(level.id, { owner, build: level.build });
    for (const [name, builder] of registry.levels) host.builders.set(name, builder);
    return host;
}

export function extensionDungeonData(native) {
    const branch = game.extensionHost?.registry.definitions.find(
        item => item.definition.nativeRole === 'sokoban');
    if (!branch) return native;
    const levels = branch.definition.levels, n = levels.length;
    return native.map(entry => entry.name !== 'Sokoban' ? entry : {
        name: 'Sokoban', base: n, alignment: 'neutral', flags: ['mazelike'], entry: -1,
        levels: levels.map((level, i) => ({ name: level.id, base: n - i })),
    });
}

export async function buildExtensionLevel(name) {
    const host = game.extensionHost, builder = host.builders.get(name);
    const previous = host.building;
    host.building = true;
    try { await builder.build(host.apis.get(builder.owner)); }
    finally { host.building = previous; }
}

// API.md:941-949. Restore native state and each module state before this call;
// the subsequent native redraw seeds paint bases. No callbacks, paint or RNG.
export function restoreExtensionReflections() {
    const host = game.extensionHost;
    if (!host) return;
    host.reflections.clear();
    const current = currentExtensionLevel();
    if (!current?.level.reflectionState) return;
    const entries = host.states.get(current.owner).api.get(current.level.reflectionState);
    if (!Array.isArray(entries)) return;
    for (const point of entries) {
        if (!Array.isArray(point) || point.length !== 4 || !point.every(Number.isInteger)) continue;
        const [sx, sy, x, y] = point;
        if (sx < 1 || sx > 79 || sy < 0 || sy > 20 || x < 1 || x > 79 || y < 0 || y > 20) continue;
        host.reflections.set(`${x},${y}`, { sx, sy, x, y });
    }
}
