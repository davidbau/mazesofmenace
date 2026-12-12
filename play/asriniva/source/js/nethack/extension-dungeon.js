import { nativeStateFor } from './native/state-bridge.js';

export function replacementBranch(environment, dnum) {
    const definitions = environment.extensions?.installed?.definitions;
    for (const branch of definitions?.values() ?? []) {
        if (branch.nativeRole !== 'sokoban') continue;
        if (dnum !== undefined && dnum !== nativeStateFor(environment).nativeRecords
            .record('struct instance_globals_saved_d', environment.requireGlobal('svd')).dungeon_topology.d_sokoban_dnum)
            return;
        return branch;
    }
}

export function replacementBranchName(environment, dnum) {
    return replacementBranch(environment, dnum)?.displayName;
}

// Both callers embed the adjective in a printf format; keep a literal percent.
export function branchAdjectiveForFormat(environment) {
    return (replacementBranchName(environment) ?? 'Sokoban').replace(/^The /, '').replaceAll('%', '%%');
}

// Give the upstream dungeon initializer the selected branch's actual level list.
export function initializeExtensionDungeon(environment, views) {
    const definitions = environment.extensions?.installed?.definitions;
    const replacement = definitions && [...definitions.values()].find(def => def.nativeRole === 'sokoban');
    const initialize = environment.resolve('init_dungeons');
    if (!replacement) return initialize();
    const { filesystem } = environment, path = '/nethack/dungeon.lua';
    const original = filesystem.readFile(path), source = new TextDecoder().decode(original);
    const { levels } = replacement, count = levels.length;
    const list = levels.map(({ id }, index) => `{ name = "${environment.extensions.installed.levelPrototypes.get(id) ?? id}", base = ${count - index} }`);
    const patch = `
for _, branch in ipairs(dungeon) do
    if branch.name == "Sokoban" then
        branch.base = ${count}
        branch.levels = { ${list.join(', ')} }
    end
end
`;
    filesystem.writeFile(path, new TextEncoder().encode(source + patch));
    try {
        initialize();
        const topology = views.record('struct instance_globals_saved_d', environment.requireGlobal('svd')).dungeon_topology;
        topology.d_sokoend_level.dnum = topology.d_sokoban_dnum;
        topology.d_sokoend_level.dlevel = 1;
    } finally {
        filesystem.writeFile(path, original);
    }
}
