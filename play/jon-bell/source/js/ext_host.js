// Extension lifetime (phase2/extensions/API.md). ext_configure reads the
// launch listing. Selection resolves branch conflicts, then load installs
// enabled modules in listing order. Each receives its own bound API from
// ext_api.js. ext_types.js builds the shared type tables after installation.
//
// Calls cross this boundary in both directions. Modules call engine operations
// through their API. Engine sites call ext_hook with an event and data. Each
// listener sees a fresh copy, and HOOK_STOP_RULES decides which answer, if
// any, goes back to the caller.
//
// Keep code, listeners and type tables for the session. Undo restores the
// mutable game.ext data and each level's mapdesc with the game graph.
// Livesnap starts a new session, runs install again, then restore replaces
// installed state with the saved maps and rebuilds the active reflections.
// Keys absent from the save stay absent even if install created them.

import { game } from './gstate.js';
import { DUNGEON_LUA_TABLE } from './dungeon_data.js';
import { MKOBJ_OC_MATERIAL } from './mkobj_erosion_meta.js';
import { OC_WEIGHT } from './oc_weight.generated.js';

// Read the configured modules' listings; no module code runs.  A module that
// breaks a rule refuses the launch, naming itself and the rule.
export function ext_configure(jsModules = []) {
    resetModules();
    listing = jsModules.map((record) => {
        const refuse = (rule) => { throw new ExtensionError(`extension ${record?.id}: ${rule}`); };
        const { id, entry, files } = record ?? {};
        if (!exactKeys(record, 'entry,files,id') || !files || typeof files !== 'object' || isArray(files))
            refuse('bad record');
        for (const [path, text] of entries(files)) {
            if (path !== 'module.json' && !MODULE_PATH.test(path)) refuse(`bad path ${path}`);
            if (typeof text !== 'string') refuse(`bad text ${path}`);
        }
        if (typeof files[entry] !== 'string') refuse('missing entry');
        let json;
        try { json = JSON.parse(files['module.json']); } catch { /* checked below */ }
        if (!json || typeof json !== 'object') refuse('bad module.json');
        for (const [field, valid] of entries(MODULE_JSON)) {
            if (valid(json[field])) continue;
            const detail = field === 'replaces' ? `: ${JSON.stringify(json[field])}` : '';
            refuse(`bad module.json "${field}"` + detail);
        }
        for (const field of keys(json))
            if (!hasOwn(MODULE_JSON, field)) refuse(`extra module.json "${field}"`);
        if (json.id !== id || json.entry !== entry) refuse('id/entry mismatch');
        return { ...json, files };
    });
    if (!distinct(idsOf(listing)))
        throw new ExtensionError('extension: duplicate id');
}

export const exactKeys = (record, expected) => keys(record ?? {}).sort().join() === expected;

const { keys, entries, fromEntries, hasOwn } = Object;
const { isArray } = Array;
const MODULE_PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._\/-]+\.mjs$/;
export const isString = (pattern) => (value) => typeof value === 'string' && pattern.test(value);
export const intRange = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

// module.json: every field it may hold, with the test its value must pass.
const branchTitle = isString(/^[ -~]{1,40}$/);
const MODULE_JSON = {
    id: isString(/^[a-z][a-z0-9_-]{1,31}$/),
    version: (value) => Number.isSafeInteger(value) && value > 0,
    name: isString(/^[ -~]{1,60}$/), description: isString(/^[ -~]{0,160}$/),
    defaultEnabled: (value) => typeof value === 'boolean',
    entry: isString(MODULE_PATH),
    // Sokoban is the one branch this host replaces, and it adds none.
    replaces: (value) => value === undefined || value === 'sokoban',
    adds: (value) => value === undefined,
};

let listing = [];
let loaded, branchMod, listenersByEvent;
resetModules();

function resetModules() {
    loaded = [];
    branchMod = undefined;
    listenersByEvent = {};
}
export const distinct = values => new Set(values).size === values.length;
export const idsOf = items => items.map(entry => entry.id);

// ── The replaced branch ───────────────────────────────────────────────────
// What a `definition` and each of its levels may hold.
const MAX_SOKOBAN_LEVELS = 5;
const LEVEL_STATE_KEYS = 'completionState floatState stashState reflectionState'.split(' ');
const branchId = isString(/^[a-z][a-z0-9-]{1,31}$/);
const stateKey = isString(/^[a-z][a-z0-9_]{1,31}$/);
const optional = test => value => value === undefined || test(value);
const waterArea = area => isArray(area) && area.length === 4
    && intRange(area[0], 0, 79) && intRange(area[2], area[0], 79)
    && intRange(area[1], 0, 20) && intRange(area[3], area[1], 20);
const matchesSchema = (record, schema) => keys(record).every(field => hasOwn(schema, field))
    && entries(schema).every(([field, valid]) => valid(record[field]));
const LEVEL_SCHEMA = {
    id: branchId, displayName: optional(branchTitle), build: value => typeof value === 'function',
    completionState: stateKey, floatState: optional(stateKey), stashState: optional(stateKey), reflectionState: optional(stateKey),
    waterNames: optional(names => isArray(names) && names.length > 0
        && names.every(({ name, area }) => isString(/^[a-z][a-z ]{0,29}$/)(name) && optional(waterArea)(area))),
};
const BRANCH_SCHEMA = {
    id: branchId, nativeRole: () => true, displayName: branchTitle, rulesName: optional(branchTitle), direction: value => value === 'up',
    levels: levels => isArray(levels) && intRange(levels.length, 1, MAX_SOKOBAN_LEVELS) && distinct(idsOf(levels))
        && LEVEL_STATE_KEYS.every(field => distinct(levels.map(level => level[field]).filter(key => key !== undefined)))
        && levels.every(level => matchesSchema(level, LEVEL_SCHEMA)),
    conducts: conducts => conducts == null || (isArray(conducts) && conducts.length <= 4
        && distinct(conducts.map(conduct => conduct.state))
        && conducts.every(({ state, text }) => stateKey(state) && isString(/^[ -~]{1,60}$/)(text))),
};

function check_definition({ definition: branch, replaces }) {
    const levels = branch.levels ?? [];
    const isNativeDungeonLevel = (id) => DUNGEON_LUA_TABLE.some((d) => d.levels.some((l) =>
        id === l.name || Array.from({ length: l.nlevels ?? 0 }, (_, i) => `${l.name}-${i + 1}`).includes(id)));
    const badBranch = 'its definition is not a valid one-to-five level branch';
    const validBranch = matchesSchema(branch, BRANCH_SCHEMA);
    if (isArray(levels) && levels.some(level => isNativeDungeonLevel(level.id)))
        invalid(`${badBranch}: level id collides with native dungeon level (refused)`);
    if (!validBranch)
        invalid(badBranch);
    if (branch.nativeRole !== (replaces ?? 'sokoban'))
        invalid(`its definition replaces ${branch.nativeRole}, but module.json says ${replaces}`);
}

const IMPORT_FROM = /(?<=^[ \t]*|;[ \t]*|\*\/[ \t]*)(?:(?:import\b|export\s*[*{])(?:\/\/.*|\/\*[\s\S]*?\*\/|[^'"`;/])*?\bfrom\s*(['"])(.+?)\1|import\s*(['"])(.+?)\3)/gm;
function inlineModuleImports(files, path, id, urls = new Map(), importStack = []) {
    if (urls.has(path)) return urls.get(path);
    if (importStack.includes(path)) invalid(`${path} imports itself`);
    const source = files[path].replace(IMPORT_FROM, (statement, q1, from, q2, bare) => {
        const specifier = from ?? bare;
        const urlResolvedPath = specifier.startsWith('.') && new URL(specifier, `module:/${path}`).pathname.slice(1);
        if (!MODULE_PATH.test(urlResolvedPath) || typeof files[urlResolvedPath] !== 'string')
            invalid(`${path} imports ${specifier}, which is not a file of the module`);
        return statement.replace(specifier, () => inlineModuleImports(files, urlResolvedPath, id, urls, [...importStack, path]));
    });
    urls.set(path, 'data:text/javascript,' + encodeURI(source).replace(/%20/g, ' ')
        .replace(/[#?']/g, c => '%' + c.charCodeAt(0).toString(16)) + '#' + id);
    return urls.get(path);
}

const cachedModules = new Map();
function module_entry_url({ id, files, entry }) {
    const key = JSON.stringify([id, entry, entries(files).sort()]);
    if (!cachedModules.has(key)) cachedModules.set(key, inlineModuleImports(files, entry, id));
    return cachedModules.get(key);
}

function checkModuleExports(mod) {
    if (typeof mod.install !== 'function') invalid('no install(api)');
    if (mod.definition) check_definition(mod);
    else if (mod.replaces) invalid('replaces requires definition');
    const MAX_LEVEL_KEY_LENGTH = 31;
    for (const [key, build] of entries(mod.levels ?? {}))
        if (key.length > MAX_LEVEL_KEY_LENGTH || !/^[\w-]+$/.test(key) || typeof build !== 'function') invalid(`bad level "${key}"`);
}
// Definition, source and content errors acquire their module context in load().
export function invalid(message) {
    throw new Error(message);
}

// A refusal of a module, at launch or when it is loaded; it names the module.
export class ExtensionError extends Error {}

export async function load() {
    resetModules();
    for (const id of game.ext.enabled)
        if (!find_listed(id)) throw new ExtensionError(`extension ${id}: not configured`);
    const enabledMods = enabled();
    const { ext_api, refuseUnknownApisInSourceBeforeInstall, views: apiViews } = enabledMods.length
        ? await import('./ext_api.js') : {};
    if (apiViews) views = apiViews;

    for (const listed of enabledMods) {
        try {
            refuseUnknownApisInSourceBeforeInstall(listed);
            const mod = { ...await import(module_entry_url(listed)), ...listed, listeners: {} };
            checkModuleExports(mod);
            game.ext.state[mod.id] = { __host_enabled: true };
            loaded.push(mod);
            if (!branchMod && mod.definition) branchMod = mod;
            mod.api = ext_api(mod);
            mod.install(mod.api);

            if (mod.notices !== undefined && !isArray(mod.notices)) invalid('bad notices');
            const validTitle = isString(/^[ -~]{1,60}$/);
            const validNoticeTextLines = isString(/^([ -~]{0,79}(\n|$))*$/);
            for (const { title, text } of mod.notices ?? [])
                if (!validTitle(title) || !validNoticeTextLines(text)) invalid(`bad notice "${title}"`);
        } catch (error) {
            throw error instanceof ExtensionError ? error : new ExtensionError(`extension ${listed.id}: ${error.message}`);
        }
    }

    const rebuildObjectMonsterAndArtifactTypes = loaded.length > 0 || typesBuilt;
    if (rebuildObjectMonsterAndArtifactTypes) {
        const { ext_build_types } = await import('./ext_types.js');
        typesBuilt = true;
        try {
            ext_build_types(loaded);
        } catch (error) {
            throw new ExtensionError(`extension: ${error.message}`);
        }
        typesBuilt = loaded.length > 0;
    }
}

// Tracks whether a prior session in this process added types to static tables,
// so a subsequent ordinary game still truncates them back to vanilla in load().
let typesBuilt = false;
const find_listed = (id) => listing.find((m) => m.id === id);

export const list = () => listing.map((m) => ({ ...m, enabled: game.ext.enabled.includes(m.id) }));
export const enabled = (items = list()) => items.filter(m => m.enabled);

// A new game starts with the modules that are enabled by default.
export function new_game() {
    game.ext = { enabled: [], state: {}, reflect: {} };
    enableKeepingFirstPerBranch(idsOf(listing.filter(m => m.defaultEnabled)));
}

function enableKeepingFirstPerBranch(orderedIds, onConflict = () => {}) {
    const chosen = [];
    for (const id of orderedIds) {
        const mod = find_listed(id);
        const rival = mod.replaces && chosen.find(other => other.replaces === mod.replaces);
        if (rival && rival !== mod) onConflict(mod, rival);
        else chosen.push(mod);
    }
    game.ext.enabled = idsOf(listing.filter(m => chosen.includes(m)));
}

export function selector_accept(ids) {
    const wasEnabled = id => game.ext.enabled.includes(id);
    enableKeepingFirstPerBranch([...ids.filter(id => !wasEnabled(id)), ...ids.filter(wasEnabled)]);
}

export function mods_option(value, configError) {
    const tokens = value.split(/[ +]+/).filter(Boolean);
    if (!tokens.length) return new_game();
    if (tokens.length === 1 && tokens[0].toLowerCase() === 'none') return enableKeepingFirstPerBranch([]);
    const uniqueLowerIds = new Set(), ids = [];
    for (const raw of tokens) {
        const lowerId = raw.toLowerCase();
        if (uniqueLowerIds.has(lowerId)) continue;
        uniqueLowerIds.add(lowerId);
        if (find_listed(lowerId)) ids.push(lowerId);
        else configError(`mods: no extension named '${raw}'`);
    }
    enableKeepingFirstPerBranch(ids, (second, first) => configError(`mods: '${second.id}' replaces the same branch as '${first.id}'`));
}

const PASSAGE_WRAP_WIDTH = 76, SELECTOR_DESCRIPTION_WRAP_WIDTH = 72;
export const wrap_passage = line => wrap_line(line, PASSAGE_WRAP_WIDTH, 0);
export const wrap_description = text => wrap_line(text, SELECTOR_DESCRIPTION_WRAP_WIDTH, 1).filter(Boolean);
export function wrap_line(line, width, minSpaceIndex) {
    const rows = [];
    while (line.length > width) {
        const spaceUpToWidth = line.lastIndexOf(' ', width), breaksAtSpace = spaceUpToWidth >= minSpaceIndex;
        rows.push(line.slice(0, breaksAtSpace ? spaceUpToWidth : width));
        line = line.slice(breaksAtSpace ? spaceUpToWidth + 1 : width);
    }
    return [...rows, line];
}

// How a module sees a monster or an object (supplied explicitly by ext_api.js
// when load() imports it), and the hooks whose payload is such a view.
let views;

// ── Hooks (API.md Section 3, "Event Hooks") ───────────────────────────────
// Engine call sites by event:
//   - cmd_before:          js/cmd.js can_do_extcmd()
//   - hero_step/hero_bump: js/hack.js domove_core()
//   - hero_kick:           js/dokick.js dokick()
//   - hero_climb:          js/do.js doup()
//   - pick_lock:           js/lock.js pick_lock() via ext.pick_lock()
//   - door_message:        js/pline.js pline() via ext.door()/ext.door_message()
//                          (wrapped in lock.js, dokick.js, dig.js, zap.js, monmove.js)
//   - monster_lifesave:    js/mon.js lifesaved_monster() (when mlifesaver() has no amulet)
//   - monster_killed:      js/mon.js mondead() / xkilled()
//   - monster_action:      js/monmove.js; monster_attack_hero: js/mhitu.js
//   - object_used:         js/invent.js ext_object_used() (apply/artifact/potion/read/lock/pickup)
//   - pickup:              js/cmd.js _pickup_lift_list(); chat: js/sounds.js
//   - level_leave/travel:  js/do.js goto_level(); end_turn: js/allmain.js end_turn_callbacks()

const STOP_ON_FALSE = answer => answer === false;
const OBSERVATION_NEVER_STOPS = () => false;
const HOOK_STOPS_CHAIN = {
    hero_step: STOP_ON_FALSE,
    hero_kick: STOP_ON_FALSE,
    hero_climb: STOP_ON_FALSE,
    pick_lock: STOP_ON_FALSE,
    monster_action: STOP_ON_FALSE,
    monster_attack_hero: STOP_ON_FALSE,
    attack_monster: STOP_ON_FALSE,
    hero_attack_monster: STOP_ON_FALSE,
    hero_bump: OBSERVATION_NEVER_STOPS,
    pickup: OBSERVATION_NEVER_STOPS,
    monster_killed: OBSERVATION_NEVER_STOPS,
    level_leave: OBSERVATION_NEVER_STOPS,
    level_travel: OBSERVATION_NEVER_STOPS,
    end_turn: OBSERVATION_NEVER_STOPS,
    monster_lifesave: answer => answer === true,
    chat: answer => answer === true,
    cmd_before: answer => answer === false || answer === 'handled',
    object_used: (answer, { how }) => {
        if (how === 'loot' || how === 'broken') return false;
        return answer === true || answer === 'used_up';
    },
    door_message: answer => typeof answer === 'string' && answer !== '',
};

export function listen(mod, event, listener) {
    if (!HOOK_STOPS_CHAIN[event] || typeof listener !== 'function') throw new TypeError(`api.on: no event ${event}`);
    (mod.listeners[event] ??= []).push(listener);
    delete listenersByEvent[event];
}

// Gameplay qualifies these names with the ext namespace.
export function ext_hook(event, payload) {
    if (!loaded.length) return;
    const listeners = listenersByEvent[event] ??= loaded.flatMap((mod) => mod.listeners[event] ?? []);
    if (!listeners.length) return;
    return (async () => {
        for (const listener of listeners) {
            let answer = listener(structuredClone(payload));
            if (answer && typeof answer.then === 'function') answer = await answer;
            if (HOOK_STOPS_CHAIN[event](answer, payload)) return answer;
        }
    })();
}
export { ext_hook as hook };

// Kicks, bumps and admitted steps all describe the attempted move.
// The caller may keep the origin to detect relocation by a listener.
export const hero_target = (event, from, x, y) => ext_hook(event, { from, to: { x, y }, level: level_id() });

export const monster_hook = (event, mon, extra) =>
    loaded.length ? ext_hook(event, { ...views.monster(mon), ...extra }) : undefined;
export const object_hook = (event, obj, extra) =>
    loaded.length ? ext_hook(event, { ...views.object(obj), ...extra }) : undefined;
export const floorPickup = (mergedStack, lifted) => object_hook('pickup', mergedStack, { quantity: lifted || mergedStack.quan });

// Only module-defined entities trigger these hooks. Dispatch still visits
// the event's listeners across all loaded modules.
export const module_monster_hook = (event, mon, extra) =>
    ext_mon(mon.mnum) ? monster_hook(event, mon, extra) : undefined;
export const own_object_hook = (event, obj, extra) =>
    ext_obj(obj) ? object_hook(event, obj, extra) : undefined;

// Whether an attack of `kind` on `mon` is refused by the module-monster
// attack_monster listeners or, for the hero's attacks, by hero_attack_monster.
export async function attack_monster_refused(mon, kind, checkHeroAttackHook = true) {
    if (ext_mon(mon.mnum) && await monster_hook('attack_monster', mon, { kind }) === false) return true;
    if (!checkHeroAttackHook) return false;
    return await monster_hook('hero_attack_monster', mon, { kind }) === false;
}

// pick_lock: an attempt with `tool` (null for none) on the door at (x, y),
// or on `box` there.
export const pick_lock = (tool, x, y, box) => {
    if (!loaded.length) return;
    return ext_hook('pick_lock', {
        tool: tool && views.object(tool),
        target: box ? 'box' : 'door',
        x, y,
        ...(box && { object: views.object(box) })
    });
};

// The loaded modules' types (ext_types.js builds them): object and artifact
// types by id, monster types by species index.
const nullMap = () => Object.create(null);
export const emptyTypes = () => ({ objects: nullMap(), monsters: nullMap(), artifacts: nullMap(), artifactsByIndex: nullMap() });
export const types = emptyTypes();
// The module type of an object, or of the species `mndx`; undefined for
// NetHack's own.
export const ext_obj = (obj) => obj?.mod_id ? types.objects[obj.mod_id] : undefined;
export const ext_mon = (mndx) => types.monsters[mndx];
export { ext_obj as obj, ext_mon as mon };
// The module-registered artifact an object is, if it is one: undefined for
// an ordinary object and for one of NetHack's own (native) artifacts, whose
// `oartifact` index no module registered in types.artifactsByIndex.
export const artifact = (obj) => obj?.oartifact ? types.artifactsByIndex[obj.oartifact] : undefined;
// A module type overrides its prototype's material for every native effect.
export function material(obj) {
    return (ext_obj(obj)?.material ?? MKOBJ_OC_MATERIAL[obj.otyp | 0]) | 0;
}
// obj.h Is_box() and Is_container() for any object.  A module type answers
// with its `box` alone (ext_types.js: true only when made like "large box" or
// "chest"), so one made like "sack" is not a container despite SACK's otyp
// (API.md Section 2, "Types made like a native one").  A native object has no
// module type and its otyp decides.
const LARGE_BOX = 214, CHEST = 215, BAG_OF_TRICKS = 220;
const isNativeBox = (obj) => obj.otyp === LARGE_BOX || obj.otyp === CHEST;
const isNativeContainer = (obj) => obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS;
export const Is_box = obj => ext_obj(obj) ? ext_obj(obj).isBoxContainer : isNativeBox(obj);
export const Is_container = obj => ext_obj(obj) ? ext_obj(obj).isBoxContainer : isNativeContainer(obj);
export const holdsNothing = obj => ext_obj(obj)?.holds === false;

// Weight of one uneaten item before quantity, contents or special-case adjustments.
export const unit_weight = (obj) => ext_obj(obj)?.weight ?? (OC_WEIGHT[obj.otyp | 0] | 0);

// door_message (API.md Section 3): `print(...args)` prints one of NetHack's
// door lines about (x, y), or starts a booby trap's blast (b_trapped), whose
// first pline() is the door line.  pline.js checks door_pending() and calls
// door_message(), which clears `doorEvent` immediately so only that first
// line is intercepted (leaving later blast/damage lines native).  Passing
// `x === undefined` (e.g., a box lock or non-door dig line) disarms the hook, as
// does clear_door() where the native line was never printed.
let doorEvent = null;
export function door(x, y, action, command, print, ...args) {
    doorEvent = loaded.length && x !== undefined ? { x, y, level: level_id(), action, command } : null;
    if (!print) return;
    return (async () => {
        try {
            return await print(...args);
        } finally {
            doorEvent = null;
        }
    })();
}
// Bind only the command and square. Arm the hook when its message is due.
const doorMessageAt = (x, y, command) => (action, ...args) => door(x, y, action, command, ...args);
export { doorMessageAt as doorAt };
export const door_pending = () => doorEvent !== null;
export const clear_door = () => { doorEvent = null; };
export function door_message(message) {
    const event = { ...doorEvent, message };
    doorEvent = null;
    return ext_hook('door_message', event);
}

// The modules this game plays with, as loaded: listing fields and exports.
export const ext_loaded = () => loaded;
export { ext_loaded as loaded };

// The loaded module that replaces Sokoban, or undefined.
export const branch = () => branchMod;
const branchLevels = () => branchMod?.definition.levels;

// The module builder that makes the special level `file` in place of its
// .lua script (a branch level, or a module's replacement for a native level).
export function builder(file) {
    const id = file.replace(/\.lua$/, '');
    for (const mod of loaded) {
        const build = mod.definition?.levels.find((level) => level.id === id)?.build ?? mod.levels?.[id];
        if (build) return () => build(mod.api);
    }
}

// The branch climbs from its entry level: of n levels, definition.levels[0]
// is the entry at dungeon level n and levels[n - 1] the top at dungeon level
// 1.  A level's ledger number, the N of its save id `level:N`, is its
// dungeon's ledger_start plus its dungeon level.

export const branchDlevel = (levels, index) => levels.length - index;

function here() {
    const levels = branchLevels();
    if (!levels || game.u.uz.dnum !== game.sokoban_dnum) return;
    return levels[levels.length - game.u.uz.dlevel];
}

export const level_id = () => here()?.id || null;
const branch_state = (key) => key && game.ext.state[branchMod.id][key];

// Whether (x, y) is the square the current branch level's floatState names:
// water there carries the hero (API.md, level.floatState).
export function float_at(x, y) {
    const square = branch_state(here()?.floatState);
    return isArray(square) && square.length === 2 && square[0] === x && square[1] === y;
}

// What the current branch level calls the deep water at (x, y) (level.waterNames).
export const water_name = (x, y) => here()?.waterNames
    ?.find(({ area }) => !area || (x >= area[0] && y >= area[1] && x <= area[2] && y <= area[3]))?.name;

// The replaced branch in the game's own text: its displayName, a leading
// "The " lowered, or dropped before a noun; without a replacement, Sokoban.
export const branch_name = (beforeNoun) => (branchMod?.definition.displayName ?? 'Sokoban').replace(/^The /, beforeNoun ? '' : 'the ');
// The conduct disclosure of the branch: the name of its boulder rules, and the
// module's own conducts that are still kept.
export const rules_name = () => branchMod?.definition.rulesName;
export const conducts = () => (branchMod?.definition.conducts ?? [])
    .filter(({ state: brokenStateKey }) => branch_state(brokenStateKey) !== true)
    .map(({ text }) => text);
// Resolve each level's stashState container (API.md Section 2, level.stashState):
// checks floor (`fobj`) and buried (`buriedobjlist`) on that level (live or in
// levelStore), plus `migrating_objs` tagged with `(ox=dnum, oy=dlevel)` after
// endgame retention (do.js cant_go_back).  Uncarried containers only; 0 RNG.
export function stashes() {
    const result = [], levels = branchLevels() ?? [], dnum = game.sokoban_dnum;
    for (const [i, level] of levels.entries()) {
        const oid = branch_state(level.stashState), dlevel = branchDlevel(levels, i);
        if (!Number.isSafeInteger(oid) || oid < 1) continue;
        const current = game.u.uz.dnum === dnum && game.u.uz.dlevel === dlevel;
        const owner = current ? game : game.levelStore?.get(game.dungeons[dnum].ledger_start + dlevel);
        for (const [root, field] of [
            [owner, 'fobj'],
            [owner?.level, 'buriedobjlist'],
            [game, 'migrating_objs']
        ]) {
            for (let obj = root?.[field]; obj; obj = obj.nobj) {
                if (obj.o_id !== oid || !Is_container(obj)) continue;
                if (field === 'migrating_objs' && (obj.ox !== dnum || obj.oy !== dlevel))
                    continue;
                result.push({ obj, level: { dnum, dlevel }, owner: root, field, current });
            }
        }
    }
    return result;
}
// Whether the branch level at dungeon level `dlevel` is solved: its completionState is true.
export function level_solved(dlevel) {
    const levels = branchLevels();
    return levels && branch_state(levels[levels.length - dlevel]?.completionState) === true;
}

// A special level's name in the wizard's level lists and the overview.
export const level_name = (id) =>
    branchLevels()?.find((level) => level.id === id)?.displayName ?? id;

// dat/dungeon.lua as the game reads it: with a replacement branch, Sokoban's
// entry lists that branch's levels and nothing else (API.md, "Replacing
// Sokoban during dungeon setup"), in the order of the game's special-level
// chain: by dungeon level, so the top level comes first and the entry level,
// definition.levels[0], last.  Omitting `nlevels` drops native Sokoban's
// rnd(2) variant roll; omitting `bonetag` disables bones.
export function dungeon_table(table) {
    const levels = branchLevels();
    if (!levels) return table;
    const placed = levels.map((level, index) => ({ name: level.id, base: branchDlevel(levels, index) }));
    const ENTER_AT_LAST_DLEVEL = -1;
    return table.map((dungeon) => (dungeon.name !== 'Sokoban' ? dungeon : {
        name: 'Sokoban', base: levels.length, alignment: 'neutral', flags: ['mazelike'], entry: ENTER_AT_LAST_DLEVEL, branches: [],
        levels: placed.toReversed(),
    }));
}

// The loaded modules' license notices, as rows of the '?' help menu.
export const notices = () => loaded.flatMap((mod) => mod.notices ?? [])
    .map(({ title, text }) => ({ text: title, lines: text.replace(/\n$/, '').split('\n') }));

// ── Reflection overlays (API.md Section 5, api.map.reflect) ───────────────
// The source square reflected onto (x, y), if any; and every overlay of the
// current level as [[targetX, targetY], [sourceX, sourceY]].  Cleared on level
// leave in js/do.js goto_level() right after `level_leave` hooks; rebuilt on
// Livesnap import from `level.reflectionState` in restore() below.
export const reflection = (x, y) => (loaded.length ? game.ext.reflect[`${x},${y}`] : undefined);
export const reflections = () => (!loaded.length ? []
    : entries(game.ext.reflect).map(([target, source]) => [target.split(',').map(Number), source]));

// Persistent Extension state (api.state.get and api.state.set in ext_api.js,
// which also decides what a value may be).
// The host creates each map before install. Livesnap replaces the installed
// maps (restore() below) and Undo restores them with game.

// ── Restoring (API.md Section 1, "On import" / "Versioning", & reflectionState)
// Put back the module state of a saved game whose modules load() has just
// loaded, at versions Livesnap's preflight has checked: each saved api.state
// map replaces the installed one wholesale (keys install(api) wrote that are
// absent from `saved` do not survive; no default merging), and the active
// level's transient reflection overlays are rebuilt directly from its
// `reflectionState` ([sx, sy, tx, ty] -> "tx,ty": [sx, sy]).
const MIN_MAP_X = 1, MAX_MAP_X = 79, MIN_MAP_Y = 0, MAX_MAP_Y = 20;
const isReflectionTuple = entry => isArray(entry) && entry.length === 4
    && intRange(entry[0], MIN_MAP_X, MAX_MAP_X) && intRange(entry[1], MIN_MAP_Y, MAX_MAP_Y)
    && intRange(entry[2], MIN_MAP_X, MAX_MAP_X) && intRange(entry[3], MIN_MAP_Y, MAX_MAP_Y);
export function restore(moduleState) {
    for (const { id } of loaded) game.ext.state[id] = structuredClone(moduleState?.[id] ?? { __host_enabled: true });
    const targets = branch_state(here()?.reflectionState);
    game.ext.reflect = fromEntries((isArray(targets) ? targets : [])
        .filter(isReflectionTuple)
        .map(([sourceX, sourceY, targetX, targetY]) => [`${targetX},${targetY}`, [sourceX, sourceY]]));
}
