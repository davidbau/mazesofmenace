// ext_host.js — the Phase II extension host: which modules a game has, which
// of them it plays with, and how the engine reaches their code
// (phase2/extensions/API.md).
//
// Where things live, and why:
//   - `listing` is the launch configuration: every configured module's record
//     and module.json.  It never changes during a game.
//   - `game.ext` holds everything a game decides or a module stores:
//       enabled   ids of the modules enabled in this game, in listing order
//       state     each enabled module's api.state map, by module id
//       reflect   the current level's reflection overlays: "x,y" of the
//                 target -> [sourceX, sourceY] (api.map.reflect)
//     and each level carries its map descriptions in `level.mapdesc`
//     ("x,y" -> { text, glyph?, color? }).  An object of a module type names
//     it in `obj.mod_id`; a monster of a module species has that species'
//     index (383 and up) like any monster.  All of this is plain data inside
//     `game`, so a save, a Livesnap record and an undo snapshot carry it.
//   - `loaded` is what loading the enabled modules makes: their exports,
//     listeners and api objects, and (in ext_types) their types.  These are
//     functions and tables derived from the module files, so they stay
//     outside `game`.
//
// After an undo or redo nothing here needs rebuilding: `loaded` belongs to
// the session, and the rolled-back `game` brings its own `game.ext`.
//
// A restored game (Livesnap import; ext_restore below is the seam for it)
// must, before it reads the save: ext_configure() the launch modules, set
// `game.ext.enabled` to the save's modules, and ext_load() them, which runs
// each install(api) and rebuilds the types.  Then it replaces each module's
// `game.ext.state` entry with the saved one, and sets `game.ext.reflect`
// from the active level's reflectionState.
//
// This file imports nothing of the engine, so any engine file may import it.
// The operations a module calls (ext_api.js) and its types (ext_types.js) are
// imported only when a game loads a module; an ordinary game never does.
import { game } from './gstate.js';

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

// The loaded modules' types (ext_types.js builds them): object and artifact
// types by id, monster types by species index.
export const ext_types = { objects: {}, monsters: {}, artifacts: {} };
// The module type of an object, or of the species `mndx`; undefined for
// NetHack's own.
export const ext_obj = (obj) => ext_types.objects[obj?.mod_id];
export const ext_mon = (mndx) => ext_types.monsters[mndx];
// The module artifact an object is, if it is one.
export const ext_artifact = (obj) => Object.values(ext_types.artifacts).find((artifact) => artifact.index === obj?.oartifact);
// obj.h Is_box() and Is_container() for any object: one of a module type is a
// box, and a container, only when its type is like a box.
const LARGE_BOX = 214, CHEST = 215, BAG_OF_TRICKS = 220;
export const Is_box = (obj) => ext_obj(obj)?.box ?? (obj.otyp === LARGE_BOX || obj.otyp === CHEST);
export const Is_container = (obj) => ext_obj(obj)?.box ?? (obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS);
let typesBuilt = false;

// A refusal of a module, at launch or when it is loaded; it names the module.
export class ExtensionError extends Error {}

// Read the configured modules' listings; no module code runs.  A module that
// breaks a rule refuses the launch, naming itself and the rule.
export function ext_configure(jsModules = []) {
    loaded = [];
    listing = jsModules.map((record) => {
        const refuse = (rule) => { throw new ExtensionError(`extension ${record?.id}: ${rule}`); };
        const { id, entry, files } = record ?? {};
        if (Object.keys(record ?? {}).sort().join() !== 'entry,files,id' || typeof files !== 'object')
            refuse('a jsModules record has exactly the fields id, entry and files');
        for (const path of Object.keys(files))
            if (path !== 'module.json' && !MODULE_PATH.test(path)) refuse(`${path} is not a module-tree path`);
        if (typeof files[entry] !== 'string') refuse('files must contain the entry');
        let json;
        try { json = JSON.parse(files['module.json']); } catch { refuse('module.json is not JSON'); }
        if (json === null || typeof json !== 'object') refuse('module.json is not an object');
        for (const [field, valid] of Object.entries(MODULE_JSON))
            if (!valid(json[field])) refuse(`module.json "${field}" is missing, out of range or unsupported: ${json[field]}`);
        for (const field of Object.keys(json))
            if (!(field in MODULE_JSON)) refuse(`module.json has an extra field "${field}"`);
        if (json.id !== id || json.entry !== entry) refuse('module.json id and entry must equal the record\'s');
        return { ...json, files };
    });
    if (new Set(listing.map((mod) => mod.id)).size !== listing.length)
        throw new ExtensionError('extension: two configured modules share an id');
}

// A new game starts with the modules that are enabled by default.
export function ext_new_game() {
    game.ext = { enabled: [], state: {}, reflect: {} };
    select(listing.filter((mod) => mod.defaultEnabled).map((mod) => mod.id));
}

// The configured modules, each with whether this game has it enabled.
export const ext_listing = () => listing.map((mod) => ({ ...mod, enabled: game.ext.enabled.includes(mod.id) }));
export const ext_enabled = () => ext_listing().filter((mod) => mod.enabled);

// Enable `ids`, earlier ones first: a module that replaces the same branch as
// one already chosen stays off and is reported.
function select(ids, conflict = () => {}) {
    const chosen = [];
    for (const id of ids) {
        const mod = listing.find((candidate) => candidate.id === id);
        const rival = mod.replaces && chosen.find((other) => other.replaces === mod.replaces);
        if (rival && rival !== mod) conflict(mod, rival);
        else chosen.push(mod);
    }
    game.ext.enabled = listing.filter((mod) => chosen.includes(mod)).map((mod) => mod.id);
}

// OPTIONS=mods:<ids separated by spaces or '+'>.  The list is the whole
// selection; an empty value gives the default and `none` alone gives none.
export function ext_mods_option(value, config_error) {
    const names = value.split(/[ +]+/).filter(Boolean);
    if (!names.length) return ext_new_game();
    if (names.length === 1 && names[0].toLowerCase() === 'none') return select([]);
    const ids = names.map((name) => name.toLowerCase()).filter((id, at) => listing.some((mod) => mod.id === id)
        || void config_error(`mods: no extension named '${names[at]}'`));
    select(ids, (second, first) => config_error(`mods: '${second.id}' replaces the same branch as '${first.id}'`));
}

// The selector's answer: `ids` are the modules left selected.  One the player
// has just turned on wins a branch from one that was on before.
export function ext_selector_accept(ids) {
    const was = game.ext.enabled;
    select([...ids.filter((id) => !was.includes(id)), ...ids.filter((id) => was.includes(id))]);
}

// ── Loading ───────────────────────────────────────────────────────────────
// A module tree is imported from memory: each file becomes a data: URL whose
// relative imports are rewritten to the URLs of the files they name, so the
// tree can import nothing but itself.  Equal text gives equal URLs, hence one
// instance of each file, shared by every game of this process.
const IMPORT_FROM = /^[ \t]*(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])(.+?)\1|^[ \t]*import\s*(['"])(.+?)\3/gm;
function module_url(files, path, urls = new Map(), importers = []) {
    if (importers.includes(path)) throw new Error(`${path} imports itself`);
    if (/\bimport\s*\(/.test(files[path])) throw new Error(`${path} uses import()`);
    const source = files[path].replace(IMPORT_FROM, (statement, q1, from, q2, bare) => {
        const specifier = from ?? bare;
        const target = specifier.startsWith('.') && new URL(specifier, `module:/${path}`).pathname.slice(1);
        if (!MODULE_PATH.test(target) || typeof files[target] !== 'string')
            throw new Error(`${path} imports ${specifier}, which is not a file of the module`);
        return statement.replace(specifier, module_url(files, target, urls, [...importers, path]));
    });
    if (!urls.has(path))
        urls.set(path, 'data:text/javascript;base64,' + btoa(unescape(encodeURIComponent(source))));
    return urls.get(path);
}

// Import and install the enabled modules, in listing order, once the
// selection is final.  Nothing here draws a random number.  A module that
// cannot be loaded refuses the game.
export async function ext_load() {
    loaded = [];
    for (const listed of ext_enabled()) {
        try {
            const { ext_api, ext_provides } = await import('./ext_api.js');
            // Every operation the module's source names must be one this host provides.
            for (const [, name] of Object.values(listed.files).join('\n').matchAll(/\bapi\.((?:(?:des|map|monster|selection|state)\.)?\w+)/g))
                if (!ext_provides(name)) throw new Error(`it uses api.${name}, which this host does not provide`);
            const mod = { ...listed, ...await import(module_url(listed.files, listed.entry)), listeners: {} };
            if (typeof mod.install !== 'function') throw new Error('its entry exports no install(api)');
            if (mod.definition) check_definition(mod);
            for (const [name, build] of Object.entries(mod.levels ?? {}))
                if (!/^[\w-]{1,31}$/.test(name) || typeof build !== 'function') throw new Error(`its levels export has a bad level "${name}"`);
            game.ext.state[mod.id] = { __host_enabled: true };
            loaded.push(mod);
            mod.api = ext_api(mod);
            mod.install(mod.api);
            for (const { title, text } of mod.notices ?? [])
                if (!/^[ -~]{1,60}$/.test(title) || !/^([ -~]{0,79}(\n|$))*$/.test(text))
                    throw new Error(`its notice "${title}" is not printable text in lines of at most 79 characters`);
        } catch (error) {
            throw new ExtensionError(`extension ${listed.id}: ${error.message}`);
        }
    }
    // The types exist once every module is installed; the previous game's go.
    if (loaded.length || typesBuilt) {
        const { ext_build_types } = await import('./ext_types.js');
        try { ext_build_types(loaded); } catch (error) { throw new ExtensionError(`extension: ${error.message}`); }
        typesBuilt = loaded.length > 0;
    }
}

// ── The replaced branch ───────────────────────────────────────────────────
// What a `definition` and each of its levels may hold.
const DEFINITION_FIELDS = ['id', 'nativeRole', 'displayName', 'rulesName', 'conducts', 'direction', 'levels'];
const LEVEL_FIELDS = ['id', 'displayName', 'completionState', 'waterNames', 'stashState', 'floatState',
    'reflectionState', 'build'];
const BRANCH_ID = /^[a-z][a-z0-9-]{1,31}$/, STATE_KEY = /^[a-z][a-z0-9_]{1,31}$/, TITLE = /^[ -~]{1,40}$/;

function check_definition(mod) {
    const { definition } = mod;
    const only = (record, fields) => Object.keys(record).every((field) => fields.includes(field));
    const levels = definition.levels ?? [];
    const distinct = (values) => new Set(values).size === values.length;
    const optional = (value, test) => value === undefined || test(value);
    const title = (text) => TITLE.test(text), conducts = definition.conducts ?? [];
    // each state key a level may name: a key, and no two levels the same one
    const keyed = (field) => { const keys = levels.map((level) => level[field]).filter((key) => key !== undefined);
        return distinct(keys) && keys.every((key) => STATE_KEY.test(key)); };
    const valid = only(definition, DEFINITION_FIELDS) && BRANCH_ID.test(definition.id)
        && title(definition.displayName) && optional(definition.rulesName, title) && definition.direction === 'up'
        && levels.length >= 1 && levels.length <= 5 && distinct(levels.map((level) => level.id))
        && ['completionState', 'floatState', 'stashState', 'reflectionState'].every(keyed)
        && conducts.length <= 4 && distinct(conducts.map((conduct) => conduct.state))
        && conducts.every(({ state, text }) => STATE_KEY.test(state) && /^[ -~]{1,60}$/.test(text))
        && levels.every((level) => only(level, LEVEL_FIELDS) && BRANCH_ID.test(level.id)
            && level.completionState !== undefined && typeof level.build === 'function' && optional(level.displayName, title)
            && optional(level.waterNames, (names) => names.length > 0 && names.every(({ name }) => /^[a-z][a-z ]{0,29}$/.test(name))));
    if (!valid) throw new Error('its definition is not a valid one-to-five level branch');
    if (definition.nativeRole !== (mod.replaces ?? 'sokoban'))
        throw new Error(`its definition replaces ${definition.nativeRole}, but module.json says ${mod.replaces}`);
}

// The modules this game plays with, as loaded: listing fields and exports.
export const ext_loaded = () => loaded;

// The loaded module that replaces Sokoban, or undefined.
export const ext_branch = () => loaded.find((mod) => mod.definition);

// The module builder that makes the special level `file` in place of its
// .lua script (a branch level, or a module's replacement for a native level).
export function ext_builder(file) {
    const id = file.replace(/\.lua$/, '');
    for (const mod of loaded) {
        const build = mod.definition?.levels.find((level) => level.id === id)?.build ?? mod.levels?.[id];
        if (build) return () => build(mod.api);
    }
}

// The id of the branch level the hero is on, or null outside the branch.  The
// branch is entered at its bottom, so its first level has the highest dlevel.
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
// Resolve each stash only on its declared level, or retained in migration.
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
// (API.md, "Replacing Sokoban during dungeon setup").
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

// ── Module state (api.state) ──────────────────────────────────────────────
const STATE_DEPTH = 256, VALUE_DEPTH = 5, STRING_LIMIT = 1048576;

// The JSON clone of `value` that a save can hold, or a throw.
export function ext_storable(key, value) {
    const clone = value === undefined ? null : JSON.parse(JSON.stringify(value));
    const check = (name, member, depth) => {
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

// ── Hooks (api.on) ────────────────────────────────────────────────────────
// Each event, with the test that says whether a listener's answer ends the
// loop; the stopping answer is what the engine's call site receives.
const answers = (...stopping) => (answer) => stopping.includes(answer);
const observed = () => false;
const HOOKS = {
    cmd_before: answers(false, 'handled'),
    hero_step: answers(false), hero_kick: answers(false), hero_climb: answers(false),
    pick_lock: answers(false), monster_action: answers(false), monster_attack_hero: answers(false),
    attack_monster: answers(false), hero_attack_monster: answers(false),
    monster_lifesave: answers(true), chat: answers(true),
    object_used: (answer, { how }) => how !== 'loot' && how !== 'broken' && answers(true, 'used_up')(answer),
    door_message: (answer) => typeof answer === 'string' && answer !== '',
    hero_bump: observed, pickup: observed, monster_killed: observed, level_leave: observed,
    level_travel: observed, end_turn: observed,
};

// How a module sees a monster or an object (ext_api.js supplies these when a
// module is loaded), and the hooks whose payload is such a view.
export const ext_views = {};
export const ext_monster_hook = (event, mon, extra) =>
    (loaded.length ? ext_hook(event, { ...ext_views.monster(mon), ...extra }) : undefined);
export const ext_object_hook = (event, obj, extra) =>
    (loaded.length ? ext_hook(event, { ...ext_views.object(obj), ...extra }) : undefined);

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
    if (!HOOKS[event] || typeof listener !== 'function') throw new TypeError(`api.on: no event ${event}`);
    (mod.listeners[event] ??= []).push(listener);
}

// Run `event`'s listeners in module order, then registration order, each on
// its own copy of the payload.  Returns the answer that stopped the loop, or
// undefined; with no listener it returns at once, without a promise.
export function ext_hook(event, payload) {
    const listeners = loaded.flatMap((mod) => mod.listeners[event] ?? []);
    if (listeners.length) return (async () => {
        for (const listener of listeners) {
            const answer = await listener(structuredClone(payload));
            if (HOOKS[event](answer, payload)) return answer;
        }
    })();
}

// door_message: `print(...args)` prints one of NetHack's door lines about
// (x, y), or starts a booby trap's blast, whose first line is the door line.
// pline() hands that line to ext_door_message(), which gives the listeners'
// replacement for it.  A line about a box's lock (no x) is not a door line.
let doorLine = null;
export async function ext_door(x, y, action, command, print, ...args) {
    doorLine = loaded.length && x !== undefined ? { x, y, level: ext_level_id(), action, command } : null;
    try { return await print(...args); } finally { doorLine = null; }
}
export const ext_door_pending = () => doorLine !== null;
export function ext_door_message(message) {
    const event = { ...doorLine, message };
    doorLine = null;
    return ext_hook('door_message', event);
}

// ── Reflection overlays (api.map.reflect) ─────────────────────────────────
// The source square reflected onto (x, y), if any; and every overlay of the
// current level as [[targetX, targetY], [sourceX, sourceY]].
export const ext_reflection = (x, y) => (loaded.length ? game.ext.reflect[`${x},${y}`] : undefined);
export const ext_reflections = () => (!loaded.length ? []
    : Object.entries(game.ext.reflect).map(([target, source]) => [target.split(',').map(Number), source]));

// ── Restoring (the Livesnap seam) ─────────────────────────────────────────
// Put back the module state of a saved game whose modules ext_load() has just
// loaded: each saved api.state map replaces the installed one whole, and the
// current level's reflection overlays are read from its reflectionState.
export function ext_restore(moduleState) {
    for (const mod of loaded) {
        const saved = moduleState[mod.id];
        if ('schema_version' in saved && saved.schema_version !== mod.version)
            throw new TypeError(`extension ${mod.id}: saved under version ${saved.schema_version}, installed ${mod.version}`);
        game.ext.state[mod.id] = structuredClone(saved);
    }
    const targets = branch_state(here()?.reflectionState);
    game.ext.reflect = Object.fromEntries((Array.isArray(targets) ? targets : [])
        .map(([sx, sy, tx, ty]) => [`${tx},${ty}`, [sx, sy]]));
}
