// phase2/extensions/API.md:175-191,997-1124. Per-game code and native integration.
import { game } from './gstate.js';
import { createModuleState, createModuleHooks } from './extensions.js';
import { loadModules } from './extension-loader.js';
import { createExtensionRegistry, registerExtensionModule } from './extension-declarations.js';
import { buildExtensionTypes } from './extension-types.js';
import * as core from './extension-core.js';
import { createObject, objects_at } from './extension-objects.js';
import { hero, monsters, monsterAt } from './extension-queries.js';
import { createBuilders } from './extension-builders.js';

// Parent startup calls after chargen and before the native table resets.
// Restore calls before installing saved native state, then restores state maps.
export async function installGameExtensions() {
    game.extensionHost?.close?.();
    const choices = game.extensionChoices ?? [];
    const registry = createExtensionRegistry(), hooks = createModuleHooks(choices);
    const host = { registry, hooks, states: new Map(), apis: new Map(), builders: new Map(),
        types: { objects: [], monsters: [], artifacts: [] }, building: false,
        dispatch: hooks.dispatch };
    game.extensionHost = host;
    host.close = await loadModules(choices, (choice, namespace) => {
        const state = createModuleState(choice.id, choice.version);
        const api = { ...core, state: state.api,
            on: (event, callback) => hooks.on(choice.id, event, callback),
            hero, monsters, monsterAt, createObject, objects_at, ...createBuilders() };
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
