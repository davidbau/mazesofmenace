// ext_host.js — Phase II extension host: module lifecycle, branch metadata,
// api.state validation, hook dispatch, and Livesnap/undo state boundary (API.md).
//
// Spec mapping:
//   - Loading/selection: ext_configure(), ext_new_game(), ext_mods_option(),
//     ext_selector_accept(), module_url(), ext_load(); state: ext_storable(), ext_restore()
//   - Branch (Sokoban): check_definition(), ext_builder(), ext_level_id(), ext_float_at(),
//     ext_water_name(), ext_branch_name(), ext_rules_name(), ext_conducts(), ext_stashes(),
//     ext_level_solved(), ext_level_name(), ext_dungeon_table(), ext_notices()
//   - Hooks & reflect: HOOK_STOP_RULES, ext_listen(), ext_hook(), ext_monster_hook(), ext_object_hook(),
//     ext_own_*_hook(), ext_attack_refused(), ext_pick_lock(), ext_door(), ext_door_message(),
//     ext_reflection(), ext_reflections()
//
// Lifecycle flow (0 RNG):
//   1. Listing & selection: ext_configure(config.jsModules) validates { id, entry, files },
//      MODULE_PATH, module.json; ext_new_game() (defaultEnabled), options.js (OPTIONS=mods:),
//      chargen_ui.js ('?') update game.ext.enabled via select() (<=1 per branch, listing order).
//   2. Loading (ext_load(), after chargen): preflight check_api_uses() vs ext_provides();
//      module_url() compiles in-memory ESM DAG into base64 `data:text/javascript;base64,` URLs
//      (blocking cycles via `importers.includes(path)`, dynamic `/\bimport\s*\(/`, and escapes
//      via `new URL(specifier, "module:/" + path)` + `MODULE_PATH` + `files[target]`); validates
//      definition/levels, seeds game.ext.state[id], runs install(Proxy-guarded ext_api), validates notices.
//   3. Types & branch mapping: ext_build_types(loaded) (ext_types.js, calling ext_forget_types()
//      first) registers objects/monsters/artifacts. ext_level_id() maps `dlevel` on `sokoban_dnum`
//      to `levels[levels.length - dlevel]?.id || null`.
//   4. Gameplay dispatch: ext_hook() caches per-event lists in `hookCache`,
//      runs listeners on `cloneData(payload)` in listing+registration order;
//      ext_door(x, y, action, command, print?, ...args) arms one-shot `pendingDoorMessage` only when
//      `loaded.length && x !== undefined` (box locks pass `x=undefined`), invokes `print(...args)`
//      with `finally { pendingDoorMessage = null }`, and ext_door_message() clears `pendingDoorMessage` immediately.
//
// Data structures (what lives inside `game` vs outside it):
//   - `listing` (module-level): validated launch records + module.json;
//     immutable for the session.
//   - `loaded` (module-level): loaded module namespaces, listeners, and bound
//     api objects; functions/closures stay outside `game` so undo snapshots do
//     not clone them.
//   - `ext_types` (module-level, populated by ext_types.js): { objects,
//     monsters, artifacts } derived statically from `loaded`.
//   - `pendingDoorMessage` (module-level, transient): one-shot context linking ext_door()
//     call sites to pline.js's ext_door_message() on the next pline().
//   - `game.ext` (inside `game`, snapshotted by undo and saved by Livesnap):
//       enabled   ids of enabled modules, always in listing order
//       state     per-module api.state JSON maps (keyed by module id)
//       reflect   active level's reflection overlays: "tx,ty" -> [sx, sy]
//       making    transient mod_id set during mksobj() / des.object()
//       transfer  transient { at } landing for a pending api.transfer()
//     Each level also stores map descriptions in `level.mapdesc` ("x,y" ->
//     { text, glyph?, color? }).  Module objects carry `obj.mod_id` with their
//     `like` otyp; module monsters carry real species indexes >= NUMMONS.
//
// What is rebuilt after undo vs Livesnap import:
//   - Undo / redo: NOTHING here needs rebuilding.  `loaded`, listeners, `api`,
//     and `ext_types` belong to the session; the rolled-back `game` brings its
//     own `game.ext` (`enabled`, `state`, `reflect`) and `level.mapdesc`.
//   - Livesnap import: checkRecord() verifies configured modules match byte-for-
//     byte in order; phase2-adapter.mjs calls ext_configure(); livesnap.js
//     prepareImport() sets `game.ext.enabled` from record.config.jsModules;
//     jsmain.js calls ext_load() (re-running install(api) and rebuilding types
//     and listeners); then importRecord() calls ext_restore(moduleState) to
//     check schema_version, replace each `game.ext.state[id]` wholesale (no
//     default merging), and rebuild `game.ext.reflect` from reflectionState.
//   - Native save restore: jsmain.js selects the saved enabled ids and calls
//     ext_load() before dorecover(); restgamestate() restores game.ext itself.
//
// This file imports nothing of the engine except gstate.js, so any engine file
// may import it.  ext_api.js and ext_types.js are dynamically imported only
// when a game enables modules; ordinary NetHack never loads them.
import { game } from './gstate.js';
import { DUNGEON_LUA_TABLE } from './dungeon_data.js';

const MODULE_PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._\/-]+\.mjs$/;
const isString = (pattern) => (value) => typeof value === 'string' && pattern.test(value);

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
let loaded = [];
let branchMod;
let hookCache = {};

const stopOnAnswer = (...stopping) => (answer) => stopping.includes(answer);
const observeAllListeners = () => false;
const hookGroup = (names, rule) => Object.fromEntries(names.split(' ').map((n) => [n, rule]));
const HOOK_STOP_RULES = {
    // 1. Admission (first `false` stops; cmd_before also stops on 'handled')
    cmd_before: stopOnAnswer(false, 'handled'),
    ...hookGroup('hero_step hero_kick hero_climb pick_lock monster_action monster_attack_hero attack_monster hero_attack_monster', stopOnAnswer(false)),
    // 2. Handled (first `true` stops; object_used loot/broken are observation-only)
    ...hookGroup('monster_lifesave chat', stopOnAnswer(true)),
    object_used: (answer, { how }) => how !== 'loot' && how !== 'broken' && stopOnAnswer(true, 'used_up')(answer),
    // 3. Message replacement (first non-empty string stops)
    door_message: (answer) => typeof answer === 'string' && answer !== '',
    // 4. Observation-only (every listener runs)
    ...hookGroup('hero_bump pickup monster_killed level_leave level_travel end_turn', observeAllListeners),
};

export function cloneData(v) {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.length ? v.map(cloneData) : [];
    const copy = { ...v };
    for (const k in copy)
        if (copy[k] != null && typeof copy[k] === 'object') copy[k] = cloneData(copy[k]);
    return copy;
}

export function ext_hook(event, payload) {
    if (!loaded.length) return;
    const listeners = hookCache[event] ??= loaded.flatMap((mod) => mod.listeners[event] ?? []);
    if (listeners.length) return (async () => {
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
// first pline() is the door line.  pline.js checks ext_door_pending() and calls
// ext_door_message(), which clears `pendingDoorMessage` immediately so only that first
// line is intercepted (leaving later blast/damage lines native).  Passing
// `x === undefined` (e.g., a box lock or non-door dig line) disarms the hook.
let pendingDoorMessage = null;
export function ext_door(x, y, action, command, print, ...args) {
    pendingDoorMessage = loaded.length && x !== undefined ? { x, y, level: ext_level_id(), action, command } : null;
    if (!print) return;
    return (async () => { try { return await print(...args); } finally { pendingDoorMessage = null; } })();
}
export const ext_door_pending = () => pendingDoorMessage !== null;
export function ext_door_message(message) {
    const event = { ...pendingDoorMessage, message };
    pendingDoorMessage = null;
    return ext_hook('door_message', event);
}


// The loaded modules' types (ext_types.js builds them): object and artifact
// types by id, monster types by species index.
export const ext_types = { objects: {}, monsters: {}, artifacts: {}, artifactsByIndex: {} };
// The module type of an object, or of the species `mndx`; undefined for
// NetHack's own.
export const ext_obj = (obj) => obj?.mod_id ? ext_types.objects[obj.mod_id] : undefined;
export const ext_mon = (mndx) => ext_types.monsters[mndx];
// The module artifact an object is, if it is one.
export const ext_artifact = (obj) => obj?.oartifact ? ext_types.artifactsByIndex[obj.oartifact] : undefined;
// obj.h Is_box() and Is_container() for any object: a module type made like
// "large box" or "chest" has box=true; one made like "sack" (e.g. Quendor's
// folded raft) has box=false so it is NOT treated as a container despite
// sharing SACK's otyp (API.md Section 2, "Types made like a native one").
const LARGE_BOX = 214, CHEST = 215, BAG_OF_TRICKS = 220;
export const Is_box = (obj) => ext_obj(obj)?.box ?? (obj.otyp === LARGE_BOX || obj.otyp === CHEST);
export const Is_container = (obj) => ext_obj(obj)?.box ?? (obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS);
// Tracks whether a prior session in this process added types to static tables,
// so a subsequent ordinary game still truncates them back to vanilla in ext_load().
let typesBuilt = false;

// A refusal of a module, at launch or when it is loaded; it names the module.
export class ExtensionError extends Error {}

const find_listed = (id) => listing.find((m) => m.id === id);

// Read the configured modules' listings; no module code runs.  A module that
// breaks a rule refuses the launch, naming itself and the rule.
export function ext_configure(jsModules = []) {
    loaded = [];
    branchMod = undefined;
    hookCache = {};
    listing = jsModules.map((record) => {
        const refuse = (rule) => { throw new ExtensionError(`extension ${record?.id}: ${rule}`); };
        const { id, entry, files } = record ?? {};
        if (Object.keys(record ?? {}).sort().join() !== 'entry,files,id' || !files || typeof files !== 'object' || Array.isArray(files))
            refuse('bad record');
        for (const [path, text] of Object.entries(files)) {
            if (path !== 'module.json' && !MODULE_PATH.test(path)) refuse(`bad path ${path}`);
            if (typeof text !== 'string') refuse(`bad text ${path}`);
        }
        if (typeof files[entry] !== 'string') refuse('missing entry');
        let json;
        try { json = JSON.parse(files['module.json']); } catch { refuse('bad module.json'); }
        if (!json || typeof json !== 'object') refuse('bad module.json');
        for (const [field, valid] of Object.entries(MODULE_JSON))
            if (!valid(json[field])) refuse(`bad module.json "${field}"`);
        for (const field of Object.keys(json))
            if (!Object.hasOwn(MODULE_JSON, field)) refuse(`extra module.json "${field}"`);
        if (json.id !== id || json.entry !== entry) refuse('id/entry mismatch');
        return { ...json, files };
    });
    if (new Set(listing.map((m) => m.id)).size !== listing.length)
        throw new ExtensionError('extension: duplicate id');
}

// A new game starts with the modules that are enabled by default.
export function ext_new_game() {
    game.ext = { enabled: [], state: {}, reflect: {} };
    select(listing.filter((m) => m.defaultEnabled).map((m) => m.id));
}

// The configured modules, each with whether this game has it enabled.
export const ext_listing = () => listing.map((m) => ({ ...m, enabled: game.ext.enabled.includes(m.id) }));
export const ext_enabled = () => ext_listing().filter((m) => m.enabled);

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
    game.ext.enabled = listing.filter((m) => chosen.includes(m)).map((m) => m.id);
}

// OPTIONS=mods:<ids separated by spaces or '+'>.  The list is the whole
// selection; an empty value gives the default and `none` alone gives none.
export function ext_mods_option(value, config_error) {
    const names = value.split(/[ +]+/).filter(Boolean);
    if (!names.length) return ext_new_game();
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
export function ext_selector_accept(ids) {
    const was = game.ext.enabled;
    select([...ids.filter((id) => !was.includes(id)), ...ids.filter((id) => was.includes(id))]);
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
    if (importers.includes(path)) throw new Error(`${path} imports itself`);
    if (/\bimport\s*\(/.test(files[path])) throw new Error(`${path} uses import()`);
    const source = files[path].replace(IMPORT_FROM, (statement, q1, from, q2, bare) => {
        const specifier = from ?? bare;
        const target = specifier.startsWith('.') && new URL(specifier, `module:/${path}`).pathname.slice(1);
        if (!MODULE_PATH.test(target) || typeof files[target] !== 'string')
            throw new Error(`${path} imports ${specifier}, which is not a file of the module`);
        return statement.replace(specifier, module_url(files, target, urls, [...importers, path]));
    });
    // Keep spaces literal: repeated encoding of nested URLs otherwise balloons.
    urls.set(path, 'data:text/javascript,' + encodeURI(source).replace(/%20/g, ' ')
        .replace(/[#?']/g, c => '%' + c.charCodeAt(0).toString(16)));
    return urls.get(path);
}

// Keep one compiled module tree across launches, keyed by its exact source bytes.
// Rebuilding nested data URLs otherwise allocates several MiB on every reload.
let cachedModuleKey, cachedModuleUrl;
function module_entry_url(files, entry) {
    const key = JSON.stringify([entry, Object.entries(files).sort()]);
    if (key !== cachedModuleKey) {
        const url = module_url(files, entry);
        cachedModuleKey = key;
        cachedModuleUrl = url;
    }
    return cachedModuleUrl;
}

// Static preflight: verify every api.<op> reference (direct, bracketed,
// destructured, or bound via a file-local alias) is provided by this host.
// Combined with the runtime Proxy in ext_api(), unknown operations fail before
// gameplay starts even when reached through an alias.
const API_GROUPS = 'des|map|monster|selection|state';
const api_re = (src) => new RegExp(src.replaceAll('$G', API_GROUPS), 'g');
function check_api_uses(files, ext_provides) {
    const check = (name) => { if (!ext_provides(name)) throw new Error(`it uses api.${name}, which this host does not provide`); };
    const qual = (grp, k) => check(grp ? `${grp}.${k}` : k);
    for (const [path, src] of Object.entries(files)) {
        if (path === 'module.json' || typeof src !== 'string') continue;
        for (const [, name] of src.matchAll(api_re('\\bapi\\.((?:(?:$G)\\.)?\\w+)'))) check(name);
        for (const [, grp, key] of src.matchAll(api_re('\\bapi(?:\\.($G))?\\[[\'"](\\w+)[\'"]\\]'))) qual(grp, key);
        for (const [, list, grp] of src.matchAll(api_re('\\{([^{}]*)\\}\\s*=\\s*api(?:\\.($G))?(?![.\\w])')))
            for (const item of list.split(',')) {
                const key = item.trim().split(/[:=\s]/)[0];
                if (/^\w+$/.test(key)) qual(grp, key);
            }
        for (const [, alias, grp] of src.matchAll(api_re('\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*api(?:\\.($G))?(?![.\\w])')))
            for (const [, op] of src.matchAll(api_re(`\\b${alias}\\.((?:(?:$G)\\.)?\\w+)`))) qual(grp, op);
    }
}

// Import and install the enabled modules, in listing order, once the
// selection is final.  Nothing here draws a random number.  A module that
// cannot be loaded refuses the game.
export async function ext_load() {
    loaded = [];
    branchMod = undefined;
    hookCache = {};
    for (const id of game.ext.enabled)
        if (!find_listed(id)) throw new ExtensionError(`extension ${id}: not configured`);
    for (const listed of ext_enabled()) {
        try {
            const { ext_api, ext_provides } = await import('./ext_api.js');
            check_api_uses(listed.files, ext_provides);
            const mod = { ...listed, ...await import(module_entry_url(listed.files, listed.entry)), listeners: {} };
            if (typeof mod.install !== 'function') throw new Error('no install(api)');
            if (mod.definition) check_definition(mod);
            for (const [name, build] of Object.entries(mod.levels ?? {}))
                if (!/^[\w-]{1,31}$/.test(name) || typeof build !== 'function') throw new Error(`bad level "${name}"`);
            // Seed state and push to `loaded` before install(api) so install can
            // call api.state.set() and api.on() synchronously.
            game.ext.state[mod.id] = { __host_enabled: true };
            loaded.push(mod);
            if (!branchMod && mod.definition) branchMod = mod;
            mod.api = ext_api(mod);
            mod.install(mod.api);
            if (mod.notices !== undefined && !Array.isArray(mod.notices)) throw new Error('bad notices');
            for (const { title, text } of mod.notices ?? [])
                if (typeof title !== 'string' || typeof text !== 'string'
                    || !/^[ -~]{1,60}$/.test(title) || !/^([ -~]{0,79}(\n|$))*$/.test(text))
                    throw new Error(`bad notice "${title}"`);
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
const DEFINITION_FIELDS = 'id nativeRole displayName rulesName conducts direction levels'.split(' ');
const LEVEL_FIELDS = 'id displayName completionState waterNames stashState floatState reflectionState build'.split(' ');
const BRANCH_ID = /^[a-z][a-z0-9-]{1,31}$/, STATE_KEY = /^[a-z][a-z0-9_]{1,31}$/, TITLE = /^[ -~]{1,40}$/;

function check_definition(mod) {
    const { definition } = mod;
    const only = (record, fields) => Object.keys(record).every((field) => fields.includes(field));
    const levels = definition.levels ?? [];
    const distinct = (values) => new Set(values).size === values.length;
    const optional = (value, test) => value === undefined || test(value);
    const title = isString(TITLE), conducts = definition.conducts ?? [];
    // each state key a level may name: a key, and no two levels the same one
    const keyed = (field) => { const keys = levels.map((level) => level[field]).filter((key) => key !== undefined);
        return distinct(keys) && keys.every(isString(STATE_KEY)); };
    const waterArea = (a) => Array.isArray(a) && a.length === 4 && a.every(Number.isInteger)
        && a[0] >= 0 && a[2] <= 79 && a[0] <= a[2] && a[1] >= 0 && a[3] <= 20 && a[1] <= a[3];
    const nativeLevel = (id) => DUNGEON_LUA_TABLE.some((d) => d.levels.some((l) =>
        id === l.name || Array.from({ length: l.nlevels ?? 0 }, (_, i) => `${l.name}-${i + 1}`).includes(id)));
    const valid = only(definition, DEFINITION_FIELDS) && isString(BRANCH_ID)(definition.id)
        && title(definition.displayName) && optional(definition.rulesName, title) && definition.direction === 'up'
        && Array.isArray(levels) && levels.length >= 1 && levels.length <= 5 && distinct(levels.map((level) => level.id))
        && ['completionState', 'floatState', 'stashState', 'reflectionState'].every(keyed)
        && Array.isArray(conducts) && conducts.length <= 4 && distinct(conducts.map((conduct) => conduct.state))
        && conducts.every(({ state, text }) => isString(STATE_KEY)(state) && isString(/^[ -~]{1,60}$/)(text))
        && levels.every((level) => only(level, LEVEL_FIELDS) && isString(BRANCH_ID)(level.id) && !nativeLevel(level.id)
            && level.completionState !== undefined && typeof level.build === 'function' && optional(level.displayName, title)
            && optional(level.waterNames, (names) => Array.isArray(names) && names.length > 0
                && names.every(({ name, area }) => isString(/^[a-z][a-z ]{0,29}$/)(name) && optional(area, waterArea))));
    if (!valid) throw new Error('its definition is not a valid one-to-five level branch');
    if (definition.nativeRole !== (mod.replaces ?? 'sokoban'))
        throw new Error(`its definition replaces ${definition.nativeRole}, but module.json says ${mod.replaces}`);
}

// The modules this game plays with, as loaded: listing fields and exports.
export const ext_loaded = () => loaded;

// The loaded module that replaces Sokoban, or undefined.
export const ext_branch = () => branchMod;

// The module builder that makes the special level `file` in place of its
// .lua script (a branch level, or a module's replacement for a native level).
export function ext_builder(file) {
    const id = file.replace(/\.lua$/, '');
    for (const mod of loaded) {
        const build = mod.definition?.levels.find((level) => level.id === id)?.build ?? mod.levels?.[id];
        if (build) return () => build(mod.api);
    }
}

// The id of the branch level the hero is on, or null outside the branch.
// Sokoban climbs upward from its entry level (levels[0] at dlevel = n) to its
// top level (levels[n-1] at dlevel = 1), hence `levels[levels.length - dlevel]`.
export function ext_level_id() {
    const levels = ext_branch()?.definition.levels, { dnum, dlevel } = game.u.uz;
    return (levels && dnum === game.sokoban_dnum && levels[levels.length - dlevel]?.id) || null;
}

// The definition of the branch level the hero is on, and what the branch's
// module has stored under `key`.
const here = () => ext_branch()?.definition.levels.find((level) => level.id === ext_level_id());
const branch_state = (key) => key && game.ext.state[ext_branch().id][key];

// Whether (x, y) is the square the current branch level's floatState names:
// water there carries the hero (API.md, level.floatState).
export function ext_float_at(x, y) {
    const square = branch_state(here()?.floatState);
    return Array.isArray(square) && square.length === 2 && square[0] === x && square[1] === y;
}

// What the current branch level calls the deep water at (x, y) (level.waterNames).
export const ext_water_name = (x, y) => here()?.waterNames
    ?.find(({ area }) => !area || (x >= area[0] && y >= area[1] && x <= area[2] && y <= area[3]))?.name;

// The replaced branch in the game's own text: its displayName, a leading
// "The " lowered, or dropped before a noun; without a replacement, Sokoban.
export const ext_branch_name = (beforeNoun) =>
    (ext_branch()?.definition.displayName ?? 'Sokoban').replace(/^The /, beforeNoun ? '' : 'the ');
// The conduct disclosure of the branch: the name of its boulder rules, and the
// module's own conducts that are still kept.
export const ext_rules_name = () => ext_branch()?.definition.rulesName;
export const ext_conducts = () => (ext_branch()?.definition.conducts ?? [])
    .filter(({ state }) => branch_state(state) !== true).map(({ text }) => text);
// Resolve each level's stashState container (API.md Section 2, level.stashState):
// checks floor (`fobj`) and buried (`buriedobjlist`) on that level (live or in
// levelStore), plus `migrating_objs` tagged with `(ox=dnum, oy=dlevel)` after
// endgame retention (do.js cant_go_back).  Uncarried containers only; 0 RNG.
export function ext_stashes() {
    const result = [], branch = ext_branch()?.definition, dnum = game.sokoban_dnum;
    for (const [i, level] of (branch?.levels ?? []).entries()) {
        const oid = branch_state(level.stashState), dlevel = branch.levels.length - i;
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
export function ext_level_solved(dlevel) {
    const levels = ext_branch()?.definition.levels;
    return levels && branch_state(levels[levels.length - dlevel]?.completionState) === true;
}

// A special level's name in the wizard's level lists and the overview.
export const ext_level_name = (id) =>
    ext_branch()?.definition.levels.find((level) => level.id === id)?.displayName ?? id;

// dat/dungeon.lua as the game reads it: with a replacement branch, Sokoban's
// entry lists that branch's levels, entry level first, and nothing else
// (API.md, "Replacing Sokoban during dungeon setup").  Omitting `nlevels`
// drops native Sokoban's rnd(2) variant roll; omitting `bonetag` disables bones.
export function ext_dungeon_table(table) {
    const levels = ext_branch()?.definition.levels;
    return !levels ? table : table.map((dungeon) => (dungeon.name !== 'Sokoban' ? dungeon : {
        name: 'Sokoban', base: levels.length, alignment: 'neutral', flags: ['mazelike'], entry: -1, branches: [],
        levels: levels.map((level, index) => ({ name: level.id, base: levels.length - index })),
    }));
}

// The loaded modules' license notices, as rows of the '?' help menu.
export const ext_notices = () => loaded.flatMap((mod) => mod.notices ?? [])
    .map(({ title, text }) => ({ text: title, lines: text.replace(/\n$/, '').split('\n') }));

// ── Module state (API.md Section 1, "Persistent State") ───────────────────
// In a Livesnap global part, a stored value lives at depth 5:
// global -> extensions -> modules.v1 -> moduleState -> <modId> -> <key>.
// Limits: <= 256 total nesting levels, <= 1,048,576 Unicode code points/string.
const STATE_DEPTH = 256, VALUE_DEPTH = 5, STRING_LIMIT = 1048576;

// The JSON clone of `value` that a save can hold, or a throw.
export function ext_storable(key, value) {
    if (key === '__proto__') throw new TypeError(`api.state.set: a save cannot hold ${key}`);
    if (value === undefined || value === null || typeof value === 'boolean') return value ?? null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
        if (value.length > STRING_LIMIT && [...value].length > STRING_LIMIT)
            throw new TypeError(`api.state.set: a save cannot hold ${key}`);
        return value;
    }
    if (Array.isArray(value) && !value.length) return [];
    const clone = JSON.parse(JSON.stringify(value));
    const check = (name, member, depth) => {
        // Fast-path UTF-16 length <= STRING_LIMIT before counting code points.
        if (name === '__proto__' || depth > STATE_DEPTH
            || (typeof member === 'string' && member.length > STRING_LIMIT && [...member].length > STRING_LIMIT)
            || (name === 'constructor' && member && Object.hasOwn(member, 'prototype')))
            throw new TypeError(`api.state.set: a save cannot hold ${name}`);
        if (member && typeof member === 'object')
            for (const [inner, value] of Object.entries(member)) check(inner, value, depth + 1);
    };
    check(key, clone, VALUE_DEPTH);
    return clone;
}

// ── Hooks (API.md Section 3, "Event Hooks") ───────────────────────────────
// Each event maps to its stop predicate: returning true ends the listener loop
// and forwards that answer to the engine call site.  Four stop rules:
//   1. First `false` (admission; cmd_before also stops on 'handled')
//   2. First `true` (object_used also stops on 'used_up', except loot/broken)
//   3. First non-empty string (door_message)
//   4. Observation-only: every listener runs, return values ignored
// Engine call sites by event:
//   - cmd_before:          js/cmd.js can_do_extcmd()
//   - hero_step/hero_bump: js/hack.js domove_core()
//   - hero_kick:           js/dokick.js dokick()
//   - hero_climb:          js/do.js doup()
//   - pick_lock:           js/lock.js pick_lock() via ext_pick_lock()
//   - door_message:        js/pline.js pline() via ext_door()/ext_door_message()
//                          (wrapped in lock.js, dokick.js, dig.js, zap.js, monmove.js)
//   - attack_monster / hero_attack_monster: ext_attack_refused(mon, kind, hero) calls
//                          ext_own_monster_hook('attack_monster', ...) then (if hero)
//                          ext_monster_hook('hero_attack_monster', ...) from uhitm.js,
//                          dothrow.js, mthrowu.js, zap.js, explode.js, muse.js,
//                          read.js, mhitm.js, mhitu.js
//   - monster_lifesave:    js/mon.js lifesaved_monster() (when mlifesaver() has no amulet)
//   - monster_killed:      js/mon.js mondead() / xkilled()
//   - monster_action:      js/monmove.js; monster_attack_hero: js/mhitu.js
//   - object_used:         js/invent.js ext_object_used() (apply/artifact/potion/read/lock/pickup)
//   - pickup:              js/cmd.js _pickup_lift_list(); chat: js/sounds.js
//   - level_leave/travel:  js/do.js goto_level(); end_turn: js/allmain.js end_turn_callbacks()

// How a module sees a monster or an object (ext_api.js supplies these when a
// module is loaded), and the hooks whose payload is such a view.
export const ext_views = {};
const view_hook = (kind) => (event, entity, extra) =>
    loaded.length ? ext_hook(event, { ...ext_views[kind](entity), ...extra }) : undefined;
export const ext_monster_hook = view_hook('monster');
export const ext_object_hook = view_hook('object');

// The same hooks, asked only about a module's own monster or object.
export const ext_own_monster_hook = (event, mon, extra) =>
    (ext_mon(mon.mnum) ? ext_monster_hook(event, mon, extra) : undefined);
export const ext_own_object_hook = (event, obj, extra) => (ext_obj(obj) ? ext_object_hook(event, obj, extra) : undefined);

// Whether an attack of `kind` on `mon` is refused: by a module monster's own
// attack_monster listeners or, for the hero's attacks, by hero_attack_monster.
export async function ext_attack_refused(mon, kind, hero = true) {
    return await ext_own_monster_hook('attack_monster', mon, { kind }) === false
        || (hero && await ext_monster_hook('hero_attack_monster', mon, { kind }) === false);
}

// pick_lock: an attempt with `tool` (null for none) on the door at (x, y),
// or on `box` there.
export const ext_pick_lock = (tool, x, y, box) => (!loaded.length ? undefined : ext_hook('pick_lock', {
    tool: tool && ext_views.object(tool), target: box ? 'box' : 'door', x, y, ...(box && { object: ext_views.object(box) }) }));

export function ext_listen(mod, event, listener) {
    if (!HOOK_STOP_RULES[event] || typeof listener !== 'function') throw new TypeError(`api.on: no event ${event}`);
    (mod.listeners[event] ??= []).push(listener);
    delete hookCache[event];
}

// Run `event`'s listeners in module listing order, then `api.on` registration
// order, each on its own `cloneData(payload)` deep copy.  Stops early when
// HOOK_STOP_RULES[event](answer, payload) is true — 4 rules: (1) admission: first `false`
// (cmd_before also stops on 'handled'), (2) handled: first `true` (object_used
// also stops on 'used_up', except loot/broken which are observation-only),
// (3) message replacement: first non-empty string (door_message), (4) observeAllListeners:
// never stops.  With no listener, returns undefined synchronously (no Promise)
// so unhooked paths pay zero microtask cost and allmain.js can test `if (listening)`
// to know whether to call flush_screen(1).
// ── Reflection overlays (API.md Section 5, api.map.reflect) ───────────────
// The source square reflected onto (x, y), if any; and every overlay of the
// current level as [[targetX, targetY], [sourceX, sourceY]].  Cleared on level
// leave in js/do.js goto_level() right after `level_leave` hooks; rebuilt on
// Livesnap import from `level.reflectionState` in ext_restore() below.
export const ext_reflection = (x, y) => (loaded.length ? game.ext.reflect[`${x},${y}`] : undefined);
export const ext_reflections = () => (!loaded.length ? []
    : Object.entries(game.ext.reflect).map(([target, source]) => [target.split(',').map(Number), source]));

// ── Restoring (API.md Section 1, "On import" / "Versioning", & reflectionState)
// Put back the module state of a saved game whose modules ext_load() has just
// loaded: each saved api.state map replaces the installed one wholesale (keys
// install(api) wrote that are absent from `saved` do not survive; no default
// merging), and the active level's transient reflection overlays are rebuilt
// directly from its `reflectionState` ([sx, sy, tx, ty] -> "tx,ty": [sx, sy]).
export function ext_restore(moduleState) {
    for (const mod of loaded) {
        const saved = moduleState[mod.id];
        if ('schema_version' in saved && saved.schema_version !== mod.version)
            throw new TypeError(`extension ${mod.id}: version ${saved.schema_version} != ${mod.version}`);
        game.ext.state[mod.id] = cloneData(saved);
    }
    const targets = branch_state(here()?.reflectionState);
    game.ext.reflect = Object.fromEntries((Array.isArray(targets) ? targets : [])
        .map(([sx, sy, tx, ty]) => [`${tx},${ty}`, [sx, sy]]));
}
