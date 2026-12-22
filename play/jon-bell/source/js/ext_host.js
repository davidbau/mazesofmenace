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

const STOP_ON_FALSE        = answer => answer === false;
const STOP_ON_TRUE         = answer => answer === true;
// cmd_before: false vetoes the command (0 turns); 'handled' replaces it (1 turn).

const ADMISSION_HOOKS   = 'cmd_before hero_step hero_kick hero_climb pick_lock '
                        + 'monster_action monster_attack_hero attack_monster hero_attack_monster';
const OBSERVATION_HOOKS = 'hero_bump pickup monster_killed level_leave level_travel end_turn';
const OBSERVATION_ONLY_USES = ['loot', 'broken'];

const hookGroup = (names, rule) => fromEntries(names.split(' ').map((n) => [n, rule]));
const HOOK_STOP_RULES = {
    ...hookGroup(ADMISSION_HOOKS, STOP_ON_FALSE),
    cmd_before:   answer => answer === false || answer === 'handled',
    ...hookGroup('monster_lifesave chat', STOP_ON_TRUE),
    object_used:  (answer, { how }) =>
        !OBSERVATION_ONLY_USES.includes(how) && (answer === true || answer === 'used_up'),
    door_message: answer => typeof answer === 'string' && answer !== '',
    ...hookGroup(OBSERVATION_HOOKS, () => false),
};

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
// obj.h Is_box() and Is_container() for any object.  A module type answers
// with its `box` alone (ext_types.js: true only when made like "large box" or
// "chest"), so one made like "sack" is not a container despite SACK's otyp
// (API.md Section 2, "Types made like a native one").  A native object has no
// module type and its otyp decides.
const LARGE_BOX = 214, CHEST = 215, BAG_OF_TRICKS = 220;
const isNativeBox = (obj) => obj.otyp === LARGE_BOX || obj.otyp === CHEST;
const isNativeContainer = (obj) => obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS;
export function Is_box(obj) {
    const moduleType = ext_obj(obj);
    return moduleType ? moduleType.box : isNativeBox(obj);
}
export function Is_container(obj) {
    const moduleType = ext_obj(obj);
    return moduleType ? moduleType.box : isNativeContainer(obj);
}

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
// cannot represent). A launch nonce gives every file fresh lexical bindings;
// the per-launch URL map preserves shared dependencies, including diamonds.
let launchId = 0, cachedModule;
function module_entry_url(files, entry) {
    const sorted = entries(files).sort();
    const totalBytes = sorted.reduce((sum, [, text]) => sum + (typeof text === 'string' ? text.length : 0), 0);
    // Reuse a large stateless module tree (e.g. Quendor) to avoid retaining ~10 MiB/launch
    // in Node's ESM cache, while giving small or stateful modules fresh per-launch bindings.
    if (totalBytes > 65536) {
        const key = JSON.stringify([entry, sorted]);
        if (key === cachedModule?.key) return cachedModule.url;
        const stateful = sorted.some(([p, src]) => p.endsWith('.mjs')
            && lexJS(src).some(t => t.depth === 0 && (t.text === 'let' || t.text === 'var')));
        if (!stateful) {
            cachedModule = { key, url: module_url(files, entry, ++launchId) };
            return cachedModule.url;
        }
    }
    return module_url(files, entry, ++launchId);
}
function module_url(files, path, launch, urls = new Map(), importers = []) {
    if (urls.has(path)) return urls.get(path);
    if (importers.includes(path)) invalid(`${path} imports itself`);
    let source = files[path];
    const tokens = lexJS(source);
    // Work backwards so each string span keeps its original offsets.
    for (let i = tokens.length - 1; i >= 0; i--) {
        const { text } = tokens[i];
        if (!['import', 'export'].includes(text) || tokens[i - 1]?.text === '.') continue;
        let j = i + 1;
        const at = () => tokens[j]?.text;
        // An empty import() method is legal; import expressions require an argument.
        if (at() === '(' && tokens[j + 1]?.text === ')' && tokens[j + 2]?.text === '{') continue;
        if (text === 'import' && at() === '(') invalid(`${path} uses import()`);
        if (text === 'export' && !['{', '*'].includes(at())) continue;
        if (!/^['"]/.test(at())) {
            if (text === 'import' && /^[\w$]+$/.test(at())) j++;
            if (at() === ',') j++;
            if (at() === '*') {
                j++;
                if (at() === 'as') j += 2;
            } else if (at() === '{') {
                while (j < tokens.length && at() !== '}') j++;
                j++;
            }
            if (at() !== 'from') continue;
            j++;
        }
        if (!/^['"]/.test(at())) continue;
        const { text: literal, start, end: stop } = tokens[j];
        // The lexer supplies one quoted literal; parse its JS escape sequences.
        const specifier = Function(`return ${literal}`)();
        const target = specifier.startsWith('.') && new URL(specifier, `module:/${path}`).pathname.slice(1);
        if (!MODULE_PATH.test(target) || typeof files[target] !== 'string')
            invalid(`${path} imports ${specifier}, which is not a file of the module`);
        source = source.slice(0, start) + JSON.stringify(module_url(files, target, launch, urls, [...importers, path])) + source.slice(stop);
    }
    // Quoted specifiers use double quotes, so apostrophes and spaces can stay
    // literal instead of expanding at each level of the nested URLs.
    urls.set(path, 'data:text/javascript,' + encodeURI(source + `\n/*${launch}:${path}*/`).replace(/%20/g, ' ')
        .replace(/[#?]/g, c => '%' + c.charCodeAt(0).toString(16)));
    return urls.get(path);
}

// Shared lexical scan: retain literal spans for import rewriting, while skipping
// comments and visiting expressions inside arbitrarily nested templates.
export function lexJS(src) {
    const token = /\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|[\w$]+|=>|\+\+|--|\s+|./gy;
    const stack = [], parens = [], braces = [], functions = [], out = [];
    let prev = '', depth = 0, i = 0;
    while (i < src.length) {
        token.lastIndex = i;
        let t = token.exec(src)[0];
        if (t === '`' || t === '}' && stack.at(-1) === depth) {
            // Consume template text up to its next expression or closing backtick.
            t = /^[`}](?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|\$\{)/.exec(src.slice(i))[0];
            if (t[0] === '}') stack.pop();
            if (t.endsWith('${')) stack.push(depth);
        } else if (t === '/' && (!/[\w$'")\]]$/.test(prev)
            || /^(return|throw|case|delete|void|typeof|yield|await|in|instanceof|new|of|else|do)$/.test(prev)))
            t = /^\/(?:\\[^\r\n]|\[(?:\\.|[^\]\\])*\]|[^/\\[\r\n])+\/[a-z]*/.exec(src.slice(i))?.[0] || t;
        const start = i;
        i += t.length;
        if (/^\s|^\/[/*]/.test(t)) continue;
        const text = t;
        if (t.length > 1 && !/^\w|^=>|^['"]\w+['"]$/.test(t)) t = t.endsWith('${') ? ';' : '0';
        out.push({ text, start, end: i, value: t, depth });
        if (/^(function|class)$/.test(t) && prev !== '.') {
            const before = prev === 'async' ? out.at(-3)?.text : prev;
            functions.push({ depth, parens: parens.length, block: /^(|;|\{|export|default|else)$/.test(before) });
        }
        if (t === ':' && /^(function|class)$/.test(prev)) functions.pop();
        if (t === '{') {
            const fn = functions.at(-1);
            braces.push(fn?.depth === depth && fn.parens === parens.length ? functions.pop().block
                : !/^(=|=>|\(|\[|,|:|return|yield)$/.test(prev));
            depth++;
        }
        if (t === '}') {
            depth--;
            t = braces.pop() ? ';' : '0';
        }
        if (t === '(') parens.push(/^(if|while|for|with|switch|catch)$/.test(prev));
        prev = text.endsWith('${') ? '=' : prev === '.' ? '0' : t === ')' && parens.pop() ? ';' : t;
    }
    return out;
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

// The branch climbs from its entry level: of n levels, definition.levels[0]
// is the entry at dungeon level n and levels[n - 1] the top at dungeon level
// 1.  A level's ledger number, the N of its save id `level:N`, is its
// dungeon's ledger_start plus its dungeon level.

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
// entry lists that branch's levels and nothing else (API.md, "Replacing
// Sokoban during dungeon setup"), in the order of the game's special-level
// chain: by dungeon level, so the top level comes first and the entry level,
// definition.levels[0], last.  Omitting `nlevels` drops native Sokoban's
// rnd(2) variant roll; omitting `bonetag` disables bones.
export function dungeon_table(table) {
    const levels = branchLevels();
    if (!levels) return table;
    const placed = levels.map((level, index) => ({ name: level.id, base: levels.length - index }));
    return table.map((dungeon) => (dungeon.name !== 'Sokoban' ? dungeon : {
        name: 'Sokoban', base: levels.length, alignment: 'neutral', flags: ['mazelike'], entry: -1, branches: [],
        levels: placed.toSorted((a, b) => a.base - b.base),
    }));
}

// The loaded modules' license notices, as rows of the '?' help menu.
export const notices = () => loaded.flatMap((mod) => mod.notices ?? [])
    .map(({ title, text }) => ({ text: title, lines: text.replace(/\n$/, '').split('\n') }));

// Persistent Extension state (api.state.get and api.state.set in ext_api.js,
// which also decides what a value may be).
// The host creates each map before install. Livesnap replaces the installed
// maps and Undo restores them with game.

function replaceInstalledState(loaded, moduleState) {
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
    if (isArray(v)) return v.map(cloneData);
    const copy = { ...v };
    for (const k of keys(copy)) copy[k] = cloneData(copy[k]);
    return copy;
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
