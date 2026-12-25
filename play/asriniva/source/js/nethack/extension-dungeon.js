export function replacementBranch(environment, dnum) {
    const definitions = environment.extensions?.installed?.definitions;
    for (const branch of definitions?.values() ?? []) {
        if (branch.nativeRole !== 'sokoban') continue;
        if (dnum !== undefined && dnum !== environment.globals.svd.dungeon_topology.d_sokoban_dnum)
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

// Both new-game and restore loaders temporarily change one installed Lua file.
export function withLuaSource({filesystem},name,edit,load) {
    const path='/nethack/'+name+'.lua', original=filesystem.readFile(path);
    filesystem.writeFile(path,edit(new TextDecoder().decode(original)));
    try { load(); }
    finally { filesystem.writeFile(path,original); }
}

// Give the upstream dungeon initializer the selected branch's actual level list.
export function initializeExtensionDungeon(environment) {
    const replacement = replacementBranch(environment);
    const initialize = environment.resolve('init_dungeons');
    if (!replacement) return initialize();
    const { levels } = replacement, count = levels.length;
    const prototypes = environment.extensions.installed.levelPrototypes;
    const list = levels.map(({ id }, index) => `{ name = "${prototypes.get(id) ?? id}", base = ${count - index} }`);
    const patch = `
for _, branch in ipairs(dungeon) do
    if branch.name == "Sokoban" then
        branch.base = ${count}
        branch.levels = { ${list.join(', ')} }
    end
end
`;
    withLuaSource(environment,'dungeon',source=>source+patch,initialize);
    const topology = environment.globals.svd.dungeon_topology;
    topology.d_sokoend_level.dnum = topology.d_sokoban_dnum;
    topology.d_sokoend_level.dlevel = 1;
}
