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

const { keys, entries, fromEntries, hasOwn } = Object;
const { isArray } = Array;
const MODULE_PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._\/-]+\.mjs$/;
export const isString = (pattern) => (value) => typeof value === 'string' && pattern.test(value);
export const intRange = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

// module.json: every field it may hold, with the test its value must pass.
const MODULE_JSON = {
    id: isString(/^[a-z][a-z0-9_-]{1,31}$/),
    version: (value) => Number.isSafeInteger(value) && value > 0,
    name: isString(/^[ -~]{1,60}$/),
    description: isString(/^[ -~]{0,160}$/),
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

const stopOnAnswer = (...stopping) => (answer) => stopping.includes(answer);
// cmd_before: false vetoes the command (0 turns); 'handled' replaces it (1 turn).
const cmdBeforeVetoedOrHandled = (answer) => answer === false || answer === 'handled';
const hookGroup = (names, rule = () => false) => fromEntries(names.split(' ').map((n) => [n, rule]));
const HOOK_STOP_RULES = {
    // 1. Admission (first `false` stops; cmd_before also stops on 'handled')
    cmd_before: cmdBeforeVetoedOrHandled,
    ...hookGroup('hero_step hero_kick hero_climb pick_lock monster_action monster_attack_hero attack_monster hero_attack_monster', stopOnAnswer(false)),
    // 2. Handled (first `true` stops; object_used loot/broken are observation-only)
    ...hookGroup('monster_lifesave chat', stopOnAnswer(true)),
    object_used: (answer, { how }) => how !== 'loot' && how !== 'broken' && stopOnAnswer(true, 'used_up')(answer),
    // 3. Message replacement (first non-empty string stops)
    door_message: (answer) => typeof answer === 'string' && answer !== '',
    // 4. Observation-only (every listener runs)
    ...hookGroup('hero_bump pickup monster_killed level_leave level_travel end_turn'),
};

export function listen(mod, event, listener) {
    if (!HOOK_STOP_RULES[event] || typeof listener !== 'function') throw new TypeError(`api.on: no event ${event}`);
    (mod.listeners[event] ??= []).push(listener);
    delete listenersByEvent[event];
}

// Keep the unobserved path synchronous. Callers such as end_turn_callbacks
// use the presence of a promise to decide whether a screen flush is due.
// A registration invalidates the next lookup, leaving this dispatch intact.
export function ext_hook(event, payload) {
    if (!loaded.length) return;
    const listeners = listenersByEvent[event] ??= loaded.flatMap((mod) => mod.listeners[event] ?? []);
    if (!listeners.length) return;
    return (async () => {
        const stop = HOOK_STOP_RULES[event];
        for (let i = 0; i < listeners.length; i++) {
            let answer = listeners[i](cloneData(payload));
            if (answer && typeof answer.then === 'function') answer = await answer;
            if (stop(answer, payload)) return answer;
        }
    })();
}

// door_message (API.md Section 3): `print(...args)` prints one of NetHack's
// door lines about (x, y), or starts a booby trap's blast (b_trapped), whose
// first pline() is the door line.  pline.js checks door_pending() and calls
// door_message(), which clears `doorEvent` immediately so only that first
// line is intercepted (leaving later blast/damage lines native).  Passing
// `x === undefined` (e.g., a box lock or non-door dig line) disarms the hook.
let doorEvent = null;
export function door(x, y, action, command, print, ...args) {
    doorEvent = loaded.length && x !== undefined ? { x, y, level: level_id(), action, command } : null;
    if (!print) return;
    return (async () => { try { return await print(...args); } finally { doorEvent = null; } })();
}
// Bind only the command and square. Arm the hook when its message is due.
export const doorAt = (x, y, command) => (action, ...args) => door(x, y, action, command, ...args);
export const door_pending = () => doorEvent !== null;
export function door_message(message) {
    const event = { ...doorEvent, message };
    doorEvent = null;
    return ext_hook('door_message', event);
}


// The loaded modules' types (ext_types.js builds them): object and artifact
// types by id, monster types by species index.
export const emptyTypes = () => ({ objects: {}, monsters: {}, artifacts: {}, artifactsByIndex: {} });
export const types = emptyTypes();
// The module type of an object, or of the species `mndx`; undefined for
// NetHack's own.
export const ext_obj = (obj) => obj?.mod_id ? types.objects[obj.mod_id] : undefined;
export const ext_mon = (mndx) => types.monsters[mndx];
// The module-registered artifact an object is, if it is one: undefined for
// an ordinary object and for one of NetHack's own (native) artifacts, whose
// `oartifact` index no module registered in types.artifactsByIndex.
export const artifact = (obj) => obj?.oartifact ? types.artifactsByIndex[obj.oartifact] : undefined;
// A module type overrides its prototype's material for every native effect.
export function material(obj) {
    return (ext_obj(obj)?.material ?? MKOBJ_OC_MATERIAL[obj.otyp | 0]) | 0;
}
// obj.h Is_box() and Is_container() for any object: a module type made like
// "large box" or "chest" has box=true; one made like "sack" (e.g. Quendor's
// folded raft) has box=false so it is NOT treated as a container despite
// sharing SACK's otyp (API.md Section 2, "Types made like a native one").
const LARGE_BOX = 214, CHEST = 215, BAG_OF_TRICKS = 220;
const isNativeBox = (obj) => obj.otyp === LARGE_BOX || obj.otyp === CHEST;
const isNativeContainer = (obj) => obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS;
// For a module type the answer is its `box` alone: true when made like
// "large box" or "chest", false when made like "sack" or anything else.
// A native object has no module type (undefined) and its otyp decides.
const isCustomContainer = (obj) => ext_obj(obj)?.box;
export const Is_box = (obj) => isCustomContainer(obj) ?? isNativeBox(obj);
export const Is_container = (obj) => isCustomContainer(obj) ?? isNativeContainer(obj);

// Weight of one uneaten item before quantity, contents or special-case adjustments.
export const unit_weight = (obj) => ext_obj(obj)?.weight ?? (OC_WEIGHT[obj.otyp | 0] | 0);

// Tracks whether a prior session in this process added types to static tables,
// so a subsequent ordinary game still truncates them back to vanilla in load().
let typesBuilt = false;

// A refusal of a module, at launch or when it is loaded; it names the module.
export class ExtensionError extends Error {}

export const exactKeys = (record, expected) => keys(record ?? {}).sort().join() === expected;
// Definition, source and content errors acquire their module context in load().
export function invalid(message) {
    throw new Error(message);
}
export const distinct = values => new Set(values).size === values.length;
export const idsOf = items => items.map(entry => entry.id);
const find_listed = (id) => listing.find((m) => m.id === id);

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
        for (const [field, valid] of entries(MODULE_JSON))
            if (!valid(json[field])) refuse(`bad module.json "${field}"` + (field === 'replaces' ? `: ${JSON.stringify(json[field])}` : ''));
        for (const field of keys(json))
            if (!hasOwn(MODULE_JSON, field)) refuse(`extra module.json "${field}"`);
        if (json.id !== id || json.entry !== entry) refuse('id/entry mismatch');
        return { ...json, files };
    });
    if (!distinct(idsOf(listing)))
        throw new ExtensionError('extension: duplicate id');
}

// A new game starts with the modules that are enabled by default.
export function new_game() {
    game.ext = { enabled: [], state: {}, reflect: {} };
    select(idsOf(listing.filter(m => m.defaultEnabled)));
}

// Passage lines and indented selector descriptions end at column 76.
// Only a passage can break at a leading space or end with an empty row.
export function wrap_text(line, description = false) {
    const width = description ? 72 : 76, rows = [];
    while (line.length > width) {
        const space = line.lastIndexOf(' ', width);
        const split = description ? space > 0 : space >= 0;
        rows.push(line.slice(0, split ? space : width));
        line = line.slice(split ? space + 1 : width);
    }
    if (line || !description) rows.push(line);
    return rows;
}

// The configured modules, each with whether this game has it enabled.
export const list = () => listing.map((m) => ({ ...m, enabled: game.ext.enabled.includes(m.id) }));
export const enabled = (items = list()) => items.filter(m => m.enabled);

// Enable `ids`, earlier ones first: a module that replaces the same branch as
// one already chosen stays off and is reported.  `game.ext.enabled` is always
// stored in `listing` (config.jsModules) order, never the caller's `ids` order.
function select(ids, conflict = () => {}) {
    const chosen = [];
    for (const id of ids) {
        const mod = find_listed(id);
        const rival = mod.replaces && chosen.find((other) => other.replaces === mod.replaces);
        if (rival && rival !== mod) conflict(mod, rival);
        else chosen.push(mod);
    }
    game.ext.enabled = idsOf(listing.filter(m => chosen.includes(m)));
}

// OPTIONS=mods:<ids separated by spaces or '+'>.  The list is the whole
// selection; an empty value gives the default and `none` alone gives none.
export function mods_option(value, config_error) {
    const names = value.split(/[ +]+/).filter(Boolean);
    if (!names.length) return new_game();
    if (names.length === 1 && names[0].toLowerCase() === 'none') return select([]);
    const seen = new Set(), ids = [];
    for (const raw of names) {
        const id = raw.toLowerCase();
        if (seen.has(id)) continue;
        seen.add(id);
        if (find_listed(id)) ids.push(id);
        else config_error(`mods: no extension named '${raw}'`);
    }
    select(ids, (second, first) => config_error(`mods: '${second.id}' replaces the same branch as '${first.id}'`));
}

// The selector's answer: `ids` are the modules left selected.  One the player
// has just turned on wins a branch from one that was on before.
export function selector_accept(ids) {
    const was = game.ext.enabled;
    select(ids.toSorted((a, b) => was.includes(a) - was.includes(b)));
}

// ── Loading (API.md, "Module identity and loading") ───────────────────────
// A module tree is imported from in-memory `files`: each file becomes a percent-encoded
// data: URL whose static relative `import`/`export ... from` specifiers are
// recursively rewritten to the data: URLs of their targets.  Virtual resolution
// via `new URL(specifier, "module:/" + path)` normalizes `./` and `../` while
// MODULE_PATH + `files[target]` confine imports strictly to the module tree
// (forbidding bare specifiers, dynamic `import()`, and cycles, which data: URLs
// cannot represent).  Equal text yields equal URLs, so Node's ESM cache shares
// one module instance across games in this process without retaining 4.5 MB/run.
const IMPORT_FROM = /^[ \t]*(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])(.+?)\1|^[ \t]*import\s*(['"])(.+?)\3/gm;
function module_url(files, path, urls = new Map(), importers = []) {
    if (urls.has(path)) return urls.get(path);
    if (importers.includes(path)) invalid(`${path} imports itself`);
    if (/\bimport\s*\(/.test(files[path])) invalid(`${path} uses import()`);
    const source = files[path].replace(IMPORT_FROM, (statement, q1, from, q2, bare) => {
        const specifier = from ?? bare;
        const target = specifier.startsWith('.') && new URL(specifier, `module:/${path}`).pathname.slice(1);
        if (!MODULE_PATH.test(target) || typeof files[target] !== 'string')
            invalid(`${path} imports ${specifier}, which is not a file of the module`);
        return statement.replace(specifier, module_url(files, target, urls, [...importers, path]));
    });
    // Keep spaces literal: repeated encoding of nested URLs otherwise balloons.
    urls.set(path, 'data:text/javascript,' + encodeURI(source).replace(/%20/g, ' ')
        .replace(/[#?']/g, c => '%' + c.charCodeAt(0).toString(16)));
    return urls.get(path);
}

// Keep one compiled module tree across launches, keyed by its exact source bytes.
// Rebuilding nested data URLs otherwise allocates several MiB on every reload.
let cachedModule;
function module_entry_url(files, entry) {
    const key = JSON.stringify([entry, entries(files).sort()]);
    if (key !== cachedModule?.key)
        cachedModule = { key, url: module_url(files, entry) };
    return cachedModule.url;
}

// Import and install the enabled modules, in listing order, once the
// selection is final.  Nothing here draws a random number.  A module that
// cannot be loaded refuses the game.
export async function load() {
    resetModules();
    for (const id of game.ext.enabled)
        if (!find_listed(id)) throw new ExtensionError(`extension ${id}: not configured`);
    for (const listed of enabled()) {
        try {
            const { ext_api, check_api_uses } = await import('./ext_api.js');
            check_api_uses(listed);
            const mod = { ...await import(module_entry_url(listed.files, listed.entry)), ...listed, listeners: {} };
            if (typeof mod.install !== 'function') invalid('no install(api)');
            if (mod.definition) check_definition(mod);
            for (const [name, build] of entries(mod.levels ?? {}))
                if (!/^[\w-]{1,31}$/.test(name) || typeof build !== 'function') invalid(`bad level "${name}"`);
            // Seed state and push to `loaded` before install(api) so install can
            // call api.state.set() and api.on() synchronously.
            game.ext.state[mod.id] = { __host_enabled: true };
            loaded.push(mod);
            if (!branchMod && mod.definition) branchMod = mod;
            mod.api = ext_api(mod);
            mod.install(mod.api);
            if (mod.notices !== undefined && !isArray(mod.notices)) invalid('bad notices');
            for (const { title, text } of mod.notices ?? [])
                if (!MODULE_JSON.name(title) || !isString(/^([ -~]{0,79}(\n|$))*$/)(text))
                    invalid(`bad notice "${title}"`);
        } catch (error) {
            throw error instanceof ExtensionError ? error : new ExtensionError(`extension ${listed.id}: ${error.message}`);
        }
    }
    // Build all custom types once every enabled module's install(api) has run
    // (API.md Section 2); if no modules loaded after a prior modded game, reset.
    if (loaded.length || typesBuilt) {
        const { ext_build_types } = await import('./ext_types.js');
        try { ext_build_types(loaded); } catch (error) { throw new ExtensionError(`extension: ${error.message}`); }
        typesBuilt = loaded.length > 0;
    }
}

// ── The replaced branch ───────────────────────────────────────────────────
// What a `definition` and each of its levels may hold.
const LEVEL_STATE_KEYS = 'completionState floatState stashState reflectionState'.split(' ');
const DEFINITION_FIELDS = 'id nativeRole displayName rulesName conducts direction levels'.split(' ');
const LEVEL_FIELDS = ['id', 'displayName', 'waterNames', 'build', ...LEVEL_STATE_KEYS];
const branchId = isString(/^[a-z][a-z0-9-]{1,31}$/);
const stateKey = isString(/^[a-z][a-z0-9_]{1,31}$/);
const title = isString(/^[ -~]{1,40}$/);

function check_definition({ definition: branch, replaces }) {
    const only = (record, fields) => keys(record).every((field) => fields.includes(field));
    const levels = branch.levels ?? [];
    const optional = (value, test) => value === undefined || test(value);
    const conducts = branch.conducts ?? [];
    // each state key a level may name: a key, and no two levels the same one
    const keyed = field => {
        const names = levels.map(level => level[field]).filter(key => key !== undefined);
        return distinct(names) && names.every(stateKey);
    };
    const waterArea = a => isArray(a) && a.length === 4 && a.every(Number.isInteger)
        && a[0] >= 0 && a[2] <= 79 && a[0] <= a[2] && a[1] >= 0 && a[3] <= 20 && a[1] <= a[3];
    const nativeLevel = (id) => DUNGEON_LUA_TABLE.some((d) => d.levels.some((l) =>
        id === l.name || Array.from({ length: l.nlevels ?? 0 }, (_, i) => `${l.name}-${i + 1}`).includes(id)));
    const valid = only(branch, DEFINITION_FIELDS) && branchId(branch.id)
        && title(branch.displayName) && optional(branch.rulesName, title) && branch.direction === 'up'
        && isArray(levels) && intRange(levels.length, 1, 5) && distinct(idsOf(levels))
        && LEVEL_STATE_KEYS.every(keyed)
        && isArray(conducts) && conducts.length <= 4 && distinct(conducts.map((conduct) => conduct.state))
        && conducts.every(({ state, text }) => stateKey(state) && MODULE_JSON.name(text))
        && levels.every((level) => only(level, LEVEL_FIELDS) && branchId(level.id) && !nativeLevel(level.id)
            && level.completionState !== undefined && typeof level.build === 'function' && optional(level.displayName, title)
            && optional(level.waterNames, (names) => isArray(names) && names.length > 0
                && names.every(({ name, area }) => isString(/^[a-z][a-z ]{0,29}$/)(name) && optional(area, waterArea))));
    if (!valid) invalid('its definition is not a valid one-to-five level branch');
    if (branch.nativeRole !== (replaces ?? 'sokoban'))
        invalid(`its definition replaces ${branch.nativeRole}, but module.json says ${replaces}`);
}

// The modules this game plays with, as loaded: listing fields and exports.
export const ext_loaded = () => loaded;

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

// Sokoban climbs upward from its entry (levels[0] at dlevel = n)
// to the top (levels[n-1] at dlevel = 1). Level ids are unique.
function here() {
    const levels = branchLevels();
    if (!levels) return;
    const { dnum, dlevel } = game.u.uz;
    if (dnum === game.sokoban_dnum) return levels[levels.length - dlevel];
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
export const branch_name = (beforeNoun) =>
    (branchMod?.definition.displayName ?? 'Sokoban').replace(/^The /, beforeNoun ? '' : 'the ');
// The conduct disclosure of the branch: the name of its boulder rules, and the
// module's own conducts that are still kept.
export const rules_name = () => branchMod?.definition.rulesName;
export const conducts = () => (branchMod?.definition.conducts ?? [])
    .filter(({ state }) => branch_state(state) !== true).map(({ text }) => text);
// Resolve each level's stashState container (API.md Section 2, level.stashState):
// checks floor (`fobj`) and buried (`buriedobjlist`) on that level (live or in
// levelStore), plus `migrating_objs` tagged with `(ox=dnum, oy=dlevel)` after
// endgame retention (do.js cant_go_back).  Uncarried containers only; 0 RNG.
export function stashes() {
    const result = [], levels = branchLevels() ?? [], dnum = game.sokoban_dnum;
    for (const [i, level] of levels.entries()) {
        const oid = branch_state(level.stashState), dlevel = levels.length - i;
        if (!Number.isSafeInteger(oid) || oid < 1) continue;
        const current = game.u.uz.dnum === dnum && game.u.uz.dlevel === dlevel;
        const owner = current ? game : game.levelStore?.get(game.dungeons[dnum].ledger_start + dlevel);
        for (const [root, field] of [[owner, 'fobj'], [owner?.level, 'buriedobjlist'], [game, 'migrating_objs']])
            for (let obj = root?.[field]; obj; obj = obj.nobj)
                if (obj.o_id === oid && Is_container(obj)
                    && (field !== 'migrating_objs' || (obj.ox === dnum && obj.oy === dlevel)))
                    result.push({ obj, level: { dnum, dlevel }, owner: root, field, current });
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
// entry lists that branch's levels, entry level first, and nothing else
// (API.md, "Replacing Sokoban during dungeon setup").  Omitting `nlevels`
// drops native Sokoban's rnd(2) variant roll; omitting `bonetag` disables bones.
export function dungeon_table(table) {
    const levels = branchLevels();
    return !levels ? table : table.map((dungeon) => (dungeon.name !== 'Sokoban' ? dungeon : {
        name: 'Sokoban', base: levels.length, alignment: 'neutral', flags: ['mazelike'], entry: -1, branches: [],
        levels: levels.map((level, index) => ({ name: level.id, base: levels.length - index })),
    }));
}

// The loaded modules' license notices, as rows of the '?' help menu.
export const notices = () => loaded.flatMap((mod) => mod.notices ?? [])
    .map(({ title, text }) => ({ text: title, lines: text.replace(/\n$/, '').split('\n') }));

// Persistent Extension state (api.state.get and api.state.set in ext_api.js).
// The host creates each map before install. Livesnap replaces the installed
// maps and Undo restores them with game.

export function replaceInstalledState(loaded, moduleState) {
    for (const { id, version } of loaded) {
        const saved = moduleState[id];
        if ('schema_version' in saved && saved.schema_version !== version)
            throw new TypeError(`extension ${id}: version ${saved.schema_version} != ${version}`);
        game.ext.state[id] = cloneData(saved);
    }
}

// Reads and event payloads already contain data values.
export function cloneData(v) {
    if (v == null || typeof v !== 'object') return v;
    if (isArray(v)) return v.length ? v.map(cloneData) : [];
    const copy = { ...v };
    for (const k of keys(copy)) copy[k] = cloneData(copy[k]);
    return copy;
}

// In a Livesnap global part, a stored value lives at depth 5:
// global -> extensions -> modules.v1 -> moduleState -> <modId> -> <key>.
const MAX_SAVE_NESTING_DEPTH = 256;
const STATE_VALUE_NESTING_DEPTH = 5;
const MAX_STRING_CODE_POINTS = 1048576;

function unsavable(name) {
    throw new TypeError(`api.state.set: a save cannot hold ${name}`);
}

// Walk a value as JSON holds it, with the key or member name it is kept under.
function assertSavable(name, value, depth) {
    if (name === '__proto__') unsavable(name);
    if (depth > MAX_SAVE_NESTING_DEPTH) unsavable(name);
    // Only a string over the limit in UTF-16 units can be over it in code points.
    if (typeof value === 'string' && value.length > MAX_STRING_CODE_POINTS
        && [...value].length > MAX_STRING_CODE_POINTS) unsavable(name);
    if (name === 'constructor' && value && hasOwn(value, 'prototype')) unsavable(name);
    if (value && typeof value === 'object')
        for (const [memberName, member] of entries(value)) assertSavable(memberName, member, depth + 1);
}

// What api.state.set(key, value) stores: a deep JSON clone of `value`, or a
// throw.  undefined is stored as null; a bare function or symbol is a
// SyntaxError; anything a save cannot hold is a TypeError "api.state.set: ...".
export function storableStateValue(key, value) {
    if (key === '__proto__' || typeof value === 'string') {
        assertSavable(key, value, STATE_VALUE_NESTING_DEPTH);
        return value;
    }
    // JSON has no undefined: api.state.set(key, undefined) stores null.
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value;
    // JSON writes NaN and the infinities as null, and -0 as 0.
    if (typeof value === 'number') return Number.isFinite(value) ? value || 0 : null;
    // JSON.stringify throws a TypeError for a cycle or a BigInt, and drops
    // undefined members and turns array holes into null.
    const json = JSON.stringify(value);
    // A bare function or symbol (typeof value === 'function' || typeof value
    // === 'symbol') has no JSON text at all: stringify answers undefined, and
    // the store throws the SyntaxError that JSON.parse(undefined) would.
    const isBareFunctionOrSymbol = json === undefined;
    if (isBareFunctionOrSymbol) throw new SyntaxError('"undefined" is not valid JSON');
    const jsonClone = JSON.parse(json);
    assertSavable(key, jsonClone, STATE_VALUE_NESTING_DEPTH);
    return jsonClone;
}

// ── Hooks (API.md Section 3, "Event Hooks") ───────────────────────────────
// Engine call sites by event:
//   - cmd_before:          js/cmd.js can_do_extcmd()
//   - hero_step/hero_bump: js/hack.js domove_core()
//   - hero_kick:           js/dokick.js dokick()
//   - hero_climb:          js/do.js doup()
//   - pick_lock:           js/lock.js pick_lock() via ext.pick_lock()
//   - door_message:        js/pline.js pline() via ext.door()/ext.door_message()
//                          (wrapped in lock.js, dokick.js, dig.js, zap.js, monmove.js)
//   - attack_monster / hero_attack_monster: attack_refused(mon, kind, hero) calls
//                          own_monster_hook('attack_monster', ...) then (if hero)
//                          monster_hook('hero_attack_monster', ...) from uhitm.js,
//                          dothrow.js, mthrowu.js, zap.js, explode.js, muse.js,
//                          read.js, mhitm.js, mhitu.js
//   - monster_lifesave:    js/mon.js lifesaved_monster() (when mlifesaver() has no amulet)
//   - monster_killed:      js/mon.js mondead() / xkilled()
//   - monster_action:      js/monmove.js; monster_attack_hero: js/mhitu.js
//   - object_used:         js/invent.js ext_object_used() (apply/artifact/potion/read/lock/pickup)
//   - pickup:              js/cmd.js _pickup_lift_list(); chat: js/sounds.js
//   - level_leave/travel:  js/do.js goto_level(); end_turn: js/allmain.js end_turn_callbacks()

// Kicks, bumps and admitted steps all describe the attempted move.
// The caller may keep the origin to detect relocation by a listener.
export const hero_target = (event, from, x, y) => ext_hook(event, { from, to: { x, y }, level: level_id() });

// How a module sees a monster or an object (ext_api.js supplies these when a
// module is loaded), and the hooks whose payload is such a view.
export const views = {};
const view_hook = (kind, accepts = () => true) => (event, entity, extra) =>
    accepts(entity) && loaded.length ? ext_hook(event, { ...views[kind](entity), ...extra }) : undefined;
export const monster_hook = view_hook('monster');
export const object_hook = view_hook('object');

// Only module-defined entities trigger these hooks. Dispatch still visits
// the event's listeners across all loaded modules.
export const own_monster_hook = view_hook('monster', mon => ext_mon(mon.mnum));
export const own_object_hook = view_hook('object', ext_obj);

// Whether an attack of `kind` on `mon` is refused by the module-monster
// attack_monster listeners or, for the hero's attacks, by hero_attack_monster.
export async function attack_refused(mon, kind, heroAttack = true) {
    return await own_monster_hook('attack_monster', mon, { kind }) === false
        || (heroAttack && await monster_hook('hero_attack_monster', mon, { kind }) === false);
}

// pick_lock: an attempt with `tool` (null for none) on the door at (x, y),
// or on `box` there.
export const pick_lock = (tool, x, y, box) => (!loaded.length ? undefined : ext_hook('pick_lock', {
    tool: tool && views.object(tool), target: box ? 'box' : 'door', x, y, ...(box && { object: views.object(box) }) }));

// ── Reflection overlays (API.md Section 5, api.map.reflect) ───────────────
// The source square reflected onto (x, y), if any; and every overlay of the
// current level as [[targetX, targetY], [sourceX, sourceY]].  Cleared on level
// leave in js/do.js goto_level() right after `level_leave` hooks; rebuilt on
// Livesnap import from `level.reflectionState` in restore() below.
export const reflection = (x, y) => (loaded.length ? game.ext.reflect[`${x},${y}`] : undefined);
export const reflections = () => (!loaded.length ? []
    : entries(game.ext.reflect).map(([target, source]) => [target.split(',').map(Number), source]));

// ── Restoring (API.md Section 1, "On import" / "Versioning", & reflectionState)
// Put back the module state of a saved game whose modules load() has just
// loaded: each saved api.state map replaces the installed one wholesale (keys
// install(api) wrote that are absent from `saved` do not survive; no default
// merging), and the active level's transient reflection overlays are rebuilt
// directly from its `reflectionState` ([sx, sy, tx, ty] -> "tx,ty": [sx, sy]).
export function restore(moduleState) {
    replaceInstalledState(loaded, moduleState);
    const targets = branch_state(here()?.reflectionState);
    game.ext.reflect = fromEntries((isArray(targets) ? targets : [])
        .map(([sx, sy, tx, ty]) => [`${tx},${ty}`, [sx, sy]]));
}

// Gameplay qualifies these names with the ext namespace.
export {
    types as ext_types, ext_obj as obj, ext_mon as mon, ext_hook as hook,
    Is_box as isBox, Is_container as isContainer, ext_loaded as loaded,
};
