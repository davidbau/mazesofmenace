// Phase II extension host (phase2/extensions/API.md).
//
// Loading: configureExtensions reads module.json from each config.jsModules
// record before chargen. options.js calls applyModsOption for OPTIONS=mods;
// jsmain.js _extensionSelector can revise the same choices with '?' at the name
// or random-character prompt. loadExtensions imports only enabled entries in
// config order. importTree rewrites relative imports to in-memory ESM data URLs.
//
// Declarations (API.md §2): loadExtensions snapshots content and definition,
// registers branch and native special-level builders, calls synchronous
// install(api) for state and listeners, and collects notices for pager.js.
// registerContent appends objects, monsters and artifacts based on native types.
// dungeon.js init_dungeons replaces Sokoban's layout in place (entry level first
// in definition.levels, at dlevel N). mklev.js dispatches to sp_lev.js load_special,
// which awaits the registered builder and runs native special-level finalization.
//
// Bridge (API.md §§1, 4, 5): extensionAPI wraps engine operations, exposing
// copied entity views and IDs rather than structs. des/selection use sp_lev and
// selvar; map effects use terrain, vision and display helpers (rectangular moves
// use extension-map.js). Entity effects use makemon, mkobj and invent; travel
// uses teleport and do.js; messages, prompts and random draws use native helpers.
//
// Hook call sites (API.md §3): api.on registers while installing. Engine calls
// await extensionEvent on the gameplay stack, copying the payload per listener.
// The extensionEvents table supplies the return value that stops each hook.
//   cmd_before: cmd.js rhack and extcmd-handlers.js doextcmd.
//   hero_step / hero_bump: cmd.js domove_core, refused_step and test_move_boulder.
//   hero_kick / hero_climb: dokick.js dokick and do.js doup (no up stair).
//   door_message: cmd.js open/close/lock/traps, extcmd-handlers.js picklock,
//     dokick.js kicks, dig.js digging, lock.js doorlock, zap.js zap_map and
//     zap_over_floor, monmove.js m_move_door and mb_trapped.
//   pick_lock: cmd.js pick_lock/pick_lock_door, extcmd-handlers.js pick_lock_box.
//   pickup: pickup.js pickup_object. object_used: apply.js doapply, potion.js
//     dodip, artifact.js arti_invoke, read.js doread/seffects, container use and
//     breakage in extcmd-handlers.js and tipping in pickup.js.
//   attack_monster / hero_attack_monster: melee and missiles in uhitm.js,
//     projectile hits in invent.js and monmove.js, magic in zap.js, muse.js,
//     explode.js, read.js and spell.js. extensionAttack orders the two hooks.
//   monster_action / monster_attack_hero: monmove.js dochug and mattacku.
//   monster_lifesave: mon.js lifesaved_monster. monster_killed: uhitm.js killed
//     and mhitm.js monkilled_mm. chat: extcmd-handlers.js dochat.
//   level_leave / level_travel: do.js goto_level before departure / after arrival.
//   end_turn: allmain.js end_turn_callbacks, before monsters answer the command.
//
// Persistence (phase2/state/FIELDS.md §4.1.1, phase2/UNDO.md "Moves"):
// api.state writes JSON to game.moduleState[moduleId]. des.map_description and
// map.setDescription write level.mapDescriptions. Livesnap exports the enabled
// source records in config.jsModules, state in the global modules.v1 extension,
// and descriptions in each level's map-descriptions.v1 extension. Import
// installs the enabled modules and replaces their initialized state with the
// saved state. Undo restores state and descriptions in the game graph without
// reinstalling modules. The runtime reflection table is derived from the
// current level's reflectionState key.
import { game } from './gstate.js';
import { extensionLevel, branchState, sokobanIndexAndDlevel, extension_water_support_at } from './extension-branch.js';
export { extensionLevel };
import { rn2 } from './rng.js';
import { rn2_on_display_rng, NUMMONS } from './disprng.js';
import { dist2 } from './hacklib.js';
import { within_bounded_area } from './rect.js';
import { MFLAGS1, MFLAGS2, MFLAGS3, MSOUND,
    M1_FLY, M1_BREATHLESS, M1_CARNIVORE, M1_HERBIVORE, M1_METALLIVORE, M1_OMNIVORE } from './monflags_data.js';
import * as attackConstants from './monattk_data.js';
import { MATTK } from './monattk_data.js';
import { MON_MR, mon_mr } from './monmr_data.js';
import * as display from './display.js';
import * as C from './const.js';
import * as mkobj from './mkobj.js';
import { objects } from './mkobj.js';
import { validateContent, validateDefinition, extensionEvents, stopsDispatch, rewriteModuleImports, checkExtensionState,
    extensionError, checkClosedRecord, plain, matches, isList, inRange, hasName, isRecord, typeName, canonicalJSON,
    attacks, damages, resistances, sounds, monsterNumbers, boxPrototypes } from './extension-validate.js';
import { undo_rebuild } from './undo.js';
import { NO_COLOR } from './terminal.js';
import * as artifactModule from './artifact.js';
import * as makemon from './makemon.js';
import * as sp from './sp_lev.js';
import * as symbols from './symbols.js';
import * as sel from './selvar.js';
import * as vision from './vision.js';
import { mobile_light_at } from './light.js';
import * as teleport from './teleport.js';
import * as dungeon from './dungeon.js';
import * as invent from './invent.js';
import { levltyp_to_name, obstructed } from './cmd.js';
import { Blind_hero } from './youprop.js';
import { pooleffects } from './trap.js';
import { fmonOrder, minliquid, mongone } from './mon.js';
import { schedule_goto } from './do.js';
import { canspotmon } from './uhitm.js';
import { nhl_getmap } from './nhlua.js';
import { yn_function } from './extcmd-handlers.js';
import { acurr_eff as ACURR } from './attrib.js';
import { match_str2clr } from './options.js';
import { fixup_special } from './mkmaze.js';
import { delete_contents } from './shk.js';
import { mdrop_special_objs } from './steal.js';
import { bury_an_obj, liquid_flow } from './dig.js';
import { hurtle, tamedog } from './dothrow.js';
import { vampshifted } from './insight.js';
import { mstrength } from './mondata.js';

// A relative path in the module tree, without a '..' component.
const modulePath = path => matches(path, /^(?!\/|(.*\/)?\.\.\/)[\w./-]*\.mjs$/);
const pathParts = path => path.split('/').filter(part => part && part !== '.');
const typeError = message => { throw new TypeError(message); };
const invalid = subject => typeError(`Invalid ${subject}`);
// The map cell at integer coordinates (x, y), or null off the map.
const squareAt = (x, y) => Number.isInteger(x) && Number.isInteger(y) && C.isok(x, y) ? game.level.at(x, y) : null;
const mapSquare = (x, y) => squareAt(x, y) ?? invalid('map coordinate');
const here = ({ dnum, dlevel }) => dnum === game.u.uz.dnum && dlevel === game.u.uz.dlevel;
const water = typ => typ === C.POOL || typ === C.MOAT;
const artifactOrigins = ['gift', 'wish', 'named', 'viadip', 'lvldef', 'bones', 'rndm'];
let nativeObjectTypes;
let moduleGeneration = 0;

// Listing and selection (API.md "Module identity and loading", "The mods option").
// Reading manifests never evaluates module JavaScript.
// A module record holds module.json and .mjs files at safe relative paths,
// each canonical path once.
function checkModuleFiles(record, fail) {
    const keys = ['id', 'entry', 'files'];
    checkClosedRecord(record, keys, 'module record', fail, keys);
    if (!isRecord(record.files)) fail('files must be an object');
    if (!('module.json' in record.files)) fail('missing module.json');
    const files = new Map();
    for (const [path, source] of Object.entries(record.files)) {
        if (typeof source !== 'string') fail(`invalid file ${path}`);
        if (path === 'module.json') continue;
        if (!modulePath(path)) fail(`invalid file ${path}`);
        const canonical = pathParts(path).join('/');
        if (files.has(canonical)) fail(`duplicate file ${path}`);
        files.set(canonical, source);
    }
    return files;
}

// module.json (API.md "Module identity and loading"): its id and entry must
// match the record's. The id is then taken.
function readModuleManifest(record, ids, fail) {
    let m;
    try { m = JSON.parse(record.files['module.json']); } catch { fail('module.json must be JSON'); }
    const required = ['id', 'version', 'name', 'description', 'defaultEnabled', 'entry'];
    checkClosedRecord(m, [...required, 'replaces', 'adds'], 'module.json', fail, required);
    if (!matches(m.id, /^[a-z][a-z0-9_-]{1,31}$/) || m.id !== record.id || ids.has(m.id)) fail('invalid or duplicate id');
    if (!inRange(m.version, 1, Infinity)) fail('invalid version');
    if (!plain(m.name, 1, 60) || !plain(m.description, 0, 160)) fail('invalid name or description');
    if (typeof m.defaultEnabled !== 'boolean') fail('defaultEnabled must be boolean');
    if (!modulePath(m.entry) || m.entry !== record.entry || !(m.entry in record.files)) fail('invalid entry');
    if ('adds' in m && 'replaces' in m) fail('adds and replaces are mutually exclusive');
    if ('adds' in m) fail(`unsupported added branch ${m.adds}`);
    if ('replaces' in m && m.replaces !== 'sokoban') fail(`unsupported replacement branch ${m.replaces}`);
    ids.add(m.id);
    return m;
}

// Drop the types an earlier configuration added to the native tables.
function resetNativeTables() {
    objects.length = mkobj.NATIVE_OBJECT_COUNT;
    nativeObjectTypes ||= objects.map(o => ({ ...o }));
    for (const table of [MFLAGS1, MFLAGS2, MFLAGS3, MSOUND, MATTK, MON_MR, game.mvitals])
        if (table?.length > NUMMONS) table.length = NUMMONS;
}

export function configureExtensions(records = []) {
    if (!Array.isArray(records)) typeError('jsModules must be an array');
    resetNativeTables();
    const ids = new Set();
    const choices = Array.from(records, record => {
        const fail = extensionError(record?.id);
        const files = checkModuleFiles(record, fail);
        return { ...readModuleManifest(record, ids, fail), files, record };
    });
    game.moduleState = {};
    // The display uses native symbols even when no optional content is enabled.
    game.extensions = { choices, symbols, matchColor: match_str2clr, modules: [], objects: [], monsters: [], listeners: new Map(),
        builders: new Map(), types: new Map(), generation: ++moduleGeneration };
    selectExtensions();
}

export function applyModsOption(value, complain) {
    if (!value?.trim()) return selectExtensions();
    const names = new Set(value.toLowerCase().split(/[ +]+/).filter(Boolean));
    if (names.size === 1) names.delete('none');
    selectExtensions(names, complain);
}

// The first choice for each branch wins. The menu puts new selections first.
export function selectExtensions(names, complain) {
    const choices = game.extensions?.choices || [];
    names ??= choices.filter(c => c.defaultEnabled).map(c => c.id);
    for (const c of choices) c.enabled = false;
    for (const id of names) {
        const choice = choices.find(c => c.id === id);
        if (!choice) { complain?.(`mods: no extension named '${id}'`); continue; }
        const conflict = choice.replaces && choices.find(c => c.enabled && c.replaces === choice.replaces);
        if (conflict) complain?.(`mods: '${id}' replaces the same branch as '${conflict.id}'`);
        else choice.enabled = true;
    }
}

// Resolve only relative imports within the supplied, validated in-memory tree.
// No filesystem or network module lookup is involved. Node and browsers keep
// every imported module for the life of the process, so a file's URL is the
// same in every game and its one instance serves them all. A file with a
// top-level let or var gets a per-game URL so that state starts over with each
// install (API.md "Persistence"), and so does every file importing it.
async function importTree({ record, files }) {
    const { generation } = game.extensions;
    const fail = extensionError(record.id);
    const urls = new Map();
    function resolve(from, spec) {
        if (!/^\.\.?\//.test(spec)) fail(`external import ${spec}`);
        const parts = from.split('/').slice(0, -1);
        for (const part of pathParts(spec))
            if (part !== '..') parts.push(part);
            else if (!parts.pop()) fail(`import outside module tree: ${spec}`);
        return parts.join('/');
    }
    // Each dynamic import uses the same private resolver and native ESM cache
    // as static imports, even when its specifier is computed during play.
    // Every install rebinds the resolver to its own tree.
    const bridge = `data:text/javascript,export let load;export function bind(f){load=f}#${record.id}`;
    function url(path, importers = []) {
        if (urls.has(path)) return urls.get(path);
        if (importers.includes(path)) fail(`cyclic static import ${path}`);
        if (!files.has(path)) fail(`missing module file ${path}`);
        const original = files.get(path);
        let local = '__nh_import';
        while (original.includes(local)) local += '_';
        let { source, dynamic, variables } = rewriteModuleImports(original,
            spec => url(resolve(path, spec), [...importers, path]), local);
        if (dynamic) source += `\nimport {load as ${local}_load} from ${JSON.stringify(bridge)};`
            + `\nfunction ${local}(spec,options){return ${local}_load(${JSON.stringify(path)},spec,options)}\n`;
        const tag = variables ? `?${generation}` : '';
        urls.set(path, 'data:text/javascript,' + encodeURIComponent(source + `\n//# sourceURL=extension:${record.id}/${path}${tag}\n`));
        return urls.get(path);
    }
    const entry = url(pathParts(record.entry).join('/'));
    (await import(bridge)).bind(async (from, spec, options) => import(url(resolve(from, String(spec))), options));
    return import(entry);
}

// Snapshot the branch declaration (API.md §2 "definition"). An install
// function may retain the exported object, but cannot change the registered
// branch later.
function registerBranchDefinition(host, installed, fail) {
    const { levels, ...metadata } = installed.definition;
    const def = installed.definition = {
        ...structuredClone(metadata),
        levels: levels.map(({ build, ...fields }) => ({ ...structuredClone(fields), build })),
    };
    if (host.branch) fail(`branch already replaced by ${host.branch.id}`);
    // A refused branch leaves nothing registered, so check every id first.
    for (const level of def.levels)
        if (dungeon.nativeSpecialLevel(level.id)) fail(`native level id ${level.id}`);
    host.branch = installed;
    for (const level of def.levels) host.builders.set(level.id, { module: installed, ...level });
}

// Native special-level builders a module exports as `levels`.
function validateLevelBuilders(host, installed, fail, levels = {}) {
    if (Object.prototype.toString.call(levels) !== '[object Object]') fail('levels must be an object');
    for (const [id, build] of Object.entries(levels)) {
        if (!/^[A-Za-z0-9_-]{1,31}$/.test(id) || typeof build !== 'function') fail(`invalid builder ${id}`);
        host.builders.set(id, { module: installed, build });
    }
}

// API.md §1 "Persistent State" and §3 "Event Hooks": during install only
// api.on() and api.state work. Afterwards the gameplay functions work and
// registration is refused, even for a captured reference to api.on.
function installApi(mod, api, fail) {
    let playing = false;
    function guard(object, path = '') {
        for (const [key, value] of Object.entries(object)) {
            if (!path && key === 'state') continue;
            const name = path + key;
            if (typeof value !== 'function') guard(value, name + '.');
            else object[key] = (...args) => {
                if (name === 'on' ? playing : !playing)
                    fail(playing ? 'on() is only available during install' : `${name}() is unavailable during install`);
                return value(...args);
            };
        }
    }
    guard(api);
    const result = mod.install(api);
    if (typeof result?.then === 'function') {
        Promise.resolve(result).catch(() => {}); // the startup error below owns this failure
        fail('install must be synchronous');
    }
    playing = true;
}

// API.md §2 "notices": pager.js adds these to the help menu.
function readLicenseNotices(notices, fail) {
    if (!Array.isArray(notices)) fail('notices must be an array');
    return Array.from(notices, notice => {
        if (!plain(notice?.title,1,60) || !matches(notice.text, /^[ -~]{0,79}(\n[ -~]{0,79})*$/))
            fail('invalid license notice');
        return { title:notice.title, text:notice.text };
    });
}

// One enabled module: import its files, validate its declarations, then
// register its branch, builders and listeners through install(api).
async function installModule(host, choice) {
    const mod = await importTree(choice);
    const fail = extensionError(choice.id);
    if (typeof mod.install !== 'function') fail('install must be a function');
    const installed = { ...choice, definition: mod.definition };
    if (mod.content !== undefined) {
        try { installed.content = structuredClone(mod.content); }
        catch { fail('content must contain only static data'); }
        validateContent(installed);
        registerContent(installed);
    }
    validateDefinition(installed);
    installed.api = extensionAPI(installed);
    host.modules.push(installed);
    game.moduleState[choice.id] = { __host_enabled: true };
    if (installed.definition) registerBranchDefinition(host, installed, fail);
    validateLevelBuilders(host, installed, fail, mod.levels);
    installApi(mod, installed.api, fail);
    if (mod.notices !== undefined) installed.notices = readLicenseNotices(mod.notices, fail);
}

// Install-time declarations (API.md §2): keep builders, listeners and type
// registries on the runtime host, and initialize the separately saved state map.
export async function loadExtensions() {
    artifactModule.reset_module_artifacts();
    const host = game.extensions;
    const enabled = host.choices.filter(c => c.enabled);
    game.extensionModules = enabled.map(c => c.record);
    sp.bind_sp_lev_externs({ fixup_special, def_char_to_monclass: monClass,
        oname: invent.oname, artifact_exists: artifactModule.artifact_exists, delete_contents,
        mdrop_special_objs, bury_an_obj, vampshifted, rndmonnum: mkobj.rndmonnum });
    for (const choice of enabled) await installModule(host, choice);
}

// Event dispatch (API.md §3): await listeners in registration order and give
// each a fresh copy of the payload, including data from native entity views.
export async function extensionEvent(event, payload) {
    const listeners = game.extensions?.listeners.get(event);
    if (!listeners) return;
    for (const fn of listeners) {
        const result = await fn(payload && JSON.parse(JSON.stringify(payload)));
        if (stopsDispatch(event, result, payload)) return result;
    }
}

// The per-module API closes over identity, not persistent values or entity
// pointers. Resolve saved state and IDs against the live game on each call.
// extensionAPI assigns each api path where it is implemented
// (api.state.get, api.monster.create, ...), closing over the module.
const monClass = code => {
    const i = symbols.def_monsyms.findIndex(m => m.sym === String.fromCharCode(code));
    return i < 0 ? symbols.def_monsyms.length : i;
};

// API.md §§1, 5: validate IDs/specs and resolve native objects on demand.
function itemType(spec) {
    if (!spec || typeof spec.id !== 'string') typeError('Object id required');
    const { quantity, spe, buc } = spec;
    if (quantity !== undefined && !inRange(quantity, 1, Infinity)) invalid('object quantity');
    if (spe !== undefined && !Number.isInteger(spe)) invalid('enchantment');
    if (buc !== undefined && !['blessed', 'uncursed', 'cursed'].includes(buc)) invalid('curse status');
    const otyp = sp.find_objtype(spec.id, -1);
    if (otyp <= 0) typeError(`Unknown object id ${spec.id}`);
    return otyp;
}
function makeItem(spec, otyp = itemType(spec)) {
    const obj = mkobj.mksobj(otyp, false, false);
    const { quantity, spe, buc } = spec;
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    // mksobj without init leaves the object uncursed.
    if (buc === 'blessed') mkobj.bless(obj);
    if (buc === 'cursed') mkobj.curse(obj);
    obj.owt = mkobj.weight(obj);
    return obj;
}
const accessibleObject = oid => invent.o_on(oid, game.invent) || invent.o_on(oid, game.level.objects);
const anyObject = oid => accessibleObject(oid) || invent.o_on(oid, game.level.buriedobjlist)
    || game.level.monsters.map(mon => invent.o_on(oid, mon.minvent)).find(Boolean);
// Take an object out of the hero's inventory, the floor or a container.
function extractObject(obj) {
    const { where, ox, oy } = obj;
    if (where === C.OBJ_INVENT) invent.freeinv(obj);
    else invent.obj_extract_self(obj);
    if (where === C.OBJ_FLOOR) display.newsym(ox, oy);
}
function destination(mod, id, branchOnly) {
    const levels = mod.definition?.levels;
    const index = levels?.findIndex(level => level.id === id) ?? -1;
    const place = typeof id === 'string' && /^dungeon:(\d+):(\d+)$/.exec(id);
    const dest = index >= 0 ? { dnum: game.sokoban_dnum, dlevel: sokobanIndexAndDlevel(levels, index) }
        : place && { dnum: Number(place[1]), dlevel: Number(place[2]) };
    const dungeon = dest && game.dungeons[dest.dnum];
    if (!dungeon || dest.dlevel < 1 || dest.dlevel > dungeon.num_dunlevs)
        typeError(`Unknown extension destination ${id}`);
    if (branchOnly && index < 0) typeError('Object destination must be in module branch');
    return dest;
}
const liveMonster = mid => game.level.monsters.find(m => m.m_id === mid && m.mhp > 0);
function mobileMonster(mid) {
    const mon = liveMonster(mid);
    return mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck ? mon : null;
}
function redraw(x, y) {
    vision.vision_recalc(0);
    display.newsym(x, y);
    return true;
}

const ordinaryTerrain = [C.STONE, C.VWALL, C.HWALL, C.ROOM, C.CORR, C.POOL, C.MOAT];
const structures = { 'vertical wall': [C.VWALL, 0], 'horizontal wall': [C.HWALL, 0],
    'iron bars': [C.IRONBARS, 0], 'secret door': [C.SDOOR, 0], 'closed door': [C.DOOR, C.D_CLOSED],
    'locked door': [C.DOOR, C.D_LOCKED], 'open door': [C.DOOR, C.D_ISOPEN] };
const terrain = { __proto__: null, floor: C.ROOM, pool: C.POOL, moat: C.MOAT };

function setLevltyp(x, y, loc, typ, doormask, horizontal) {
    sp.set_levltyp_lit(x, y, typ, sp.SET_LIT_NOCHANGE);
    loc.flags = 0;
    loc.doormask = doormask;
    loc.horizontal = horizontal;
    if (typ === C.DOOR || typ === C.SDOOR) sp.set_door_orientation(x, y);
    vision.recalc_block_point(x, y);
}

// For des calls during play, use a temporary coder and absolute coordinates.
// Restore the previous coder, map origin and dimensions even on failure.
const wrapDesForRuntime = fn => async (...args) => {
    if (game.extensions.building || game.extensions.runtimeDes) return await fn(...args);
    const state=sp.sp_lev_state(), saved={...state}, gx={...sp.gx}, gy={...sp.gy};
    Object.assign(state, { coder: { croom: null, n_subroom: 1, tmproomlist: [null], failed_room: [false] },
        container_idx: 0, container_obj: [], invent_carrying_monster: null });
    sp.gx.xstart=sp.gy.ystart=0; sp.gx.xsize=80; sp.gy.ysize=21;
    game.extensions.runtimeDes=true;
    try {
        return await fn(...args);
    } finally {
        Object.assign(state,saved); Object.assign(sp.gx,gx); Object.assign(sp.gy,gy);
        game.extensions.runtimeDes=false;
    }
};

function extensionAPI(mod) {
    const api = { des: {}, map: {}, monster: {}, selection: {}, state: {} };
    // A live monster of a type this module owns, else null.
    const ownedMonster = mid => {
        const m = liveMonster(mid);
        return ownsType(m?.data, mod.id) ? m : null;
    };

    // Map queries and mutations (API.md §5, api.map.*). Runtime coordinates are absolute.
    api.map.reveal = async (x1,y1,x2,y2) => {
        mapSquare(x1,y1); mapSquare(x2,y2);
        if (x1 > x2 || y1 > y2) invalid('reveal rectangle');
        for(let x=x1;x<=x2;x++) for(let y=y1;y<=y2;y++) {
            const loc=game.level.at(x,y);
            if(loc.typ===C.STONE && (loc.wall_info & (C.W_NONDIGGABLE|C.W_NONPASSWALL))) continue;
            loc.seenv=C.SVALL;
            if(!vision.cansee(x,y)) loc.waslit=true;
            if(loc.typ===C.SDOOR) loc.flags=0;
            display.map_background(x,y,1);
            const boulder = invent.sobj_at(mkobj.BOULDER, x, y);
            if(boulder) display.map_object(boulder,1);
        }
        const { map_trap } = await import('./detect.js');
        for (const trap of game.level.traps || []) if (within_bounded_area(trap.tx, trap.ty, x1, y1, x2, y2)) {
            trap.tseen = 1;
            map_trap(trap, 1);
        }
        for(let x=x1;x<=x2;x++) for(let y=y1;y<=y2;y++)
            if(vision.cansee(x,y) || C.u_at(x,y)) display.newsym(x,y);
    };
    api.map.permuteRectangles = async (...args) => (await import('./extension-map.js')).permuteRectangles(...args);
    api.map.getmap = (x, y) => {
        mapSquare(x, y);
        const view = nhl_getmap(x - sp.gx.xstart, y - sp.gy.ystart);
        view.typ_name = levltyp_to_name(view.typ);
        const stair = display.stairway_at(x, y);
        if (stair && (view.typ === C.STAIRS || view.typ === C.LADDER)) view.flags.up = !!stair.up;
        return view;
    };
    api.map.canSee = async (x, y) => {
        mapSquare(x, y);
        if (game.vision_full_recalc) vision.vision_recalc(0);
        return !Blind_hero() && !!vision.cansee(x, y);
    };
    api.map.isLit = (x, y) => {
        const { lit } = mapSquare(x, y);
        return !!lit || mobile_light_at(x, y);
    };
    api.map.setDescription = async (x, y, text, color, glyph) => {
        if (text === null && (color != null || glyph != null)) typeError('Cleared description has overrides');
        const key = descriptionKey(x, y, text, color, glyph), descriptions = game.level.mapDescriptions ||= {};
        const value = text === null ? undefined : { text, color: color ?? undefined, glyph: glyph ?? undefined };
        if (canonicalJSON(descriptions[key]) === canonicalJSON(value)) return false;
        if (value) descriptions[key] = value;
        else delete descriptions[key];
        // newsym reuses the rendered memory outside sight. Restyle only
        // remembered terrain, not an object, trap or unexplored square.
        const loc = game.level.at(x, y);
        if (loc.remembered_glyph && (loc.remembered_glyph.darkroom || loc.glyph === display.back_to_glyph(x, y)))
            loc.remembered_glyph = display.remembered_cell(loc.glyph, x, y);
        display.newsym(x, y);
        return true;
    };
    api.map.setStructure = async (x, y, kind) => {
        const loc = mapSquare(x, y), structure = structures[kind];
        if (!structure) invalid('structure');
        const [typ, doormask] = structure;
        if (![...ordinaryTerrain, C.SDOOR, C.DOOR, C.IRONBARS].includes(loc.typ)) return false;
        if (water(loc.typ) && (C.u_at(x, y) || makemon.mm_mon_at(x, y) || display.vobj_at(x, y)
            || extension_water_support_at(x, y))) return false;
        if (loc.typ === typ && (loc.doormask || loc.wall_info || loc.flags || 0) === doormask) return false;
        if (kind !== 'open door' && (C.u_at(x, y) || await obstructed(x, y, true))) return false;
        setLevltyp(x, y, loc, typ, doormask, typ === C.HWALL);
        return redraw(x, y);
    };
    api.map.setTerrain = async (x, y, kind) => {
        const loc = mapSquare(x, y), typ = terrain[kind] ?? invalid('terrain');
        if (typ === loc.typ || !ordinaryTerrain.includes(loc.typ)) return false;
        setLevltyp(x, y, loc, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== C.ROOM) await liquid_flow(x, y, typ, null);
        else {
            if (C.u_at(x, y)) await pooleffects(false);
            const mon = makemon.mm_mon_at(x, y);
            if (mon) await minliquid(mon);
        }
        return redraw(x, y);
    };
    api.map.reflect = async (sx, sy, x, y) => {
        mapSquare(sx, sy); mapSquare(x, y);
        (game.extensions.reflections ||= {})[`${x},${y}`] = [sx, sy];
        return display.extensionReflection(x, y);
    };
    api.map.unreflect = async (x, y) => {
        mapSquare(x, y);
        delete game.extensions.reflections?.[`${x},${y}`];
        display.newsym(x, y); return true;
    };

    // Level construction (API.md §4, api.des.*): use the native des bindings. A
    // build shares the sp_lev coder and map origin established by load_special.
    const nativeDes = sp.l_register_des();
    for (const name of ['door', 'engraving', 'exclusion', 'feature', 'ladder',
        'level_flags', 'level_init', 'levregion', 'non_diggable', 'non_passwall',
        'stair', 'teleport_region', 'terrain', 'trap'])
        api.des[name] = nativeDes[name];
    api.des.map = spec => sp.lspo_map({ ...spec, in_themerooms: false });
    api.des.region = (region, lit) => {
        if (!lit) return sp.lspo_region(region);
        sel.selection_iterate(lit === 'lit' ? sel.l_selection_grow(region) : region,
            (x, y) => sp.sel_set_lit(x, y, lit === 'lit'));
    };
    api.des.map_description = spec => {
        if (spec.text === null) typeError('Missing map description');
        const key = descriptionKey(spec.x + sp.gx.xstart, spec.y + sp.gy.ystart, spec.text, spec.color, spec.glyph),
            descriptions = game.level.mapDescriptions ||= {};
        if (descriptions[key]) typeError('Duplicate map description');
        descriptions[key] = { text: spec.text, glyph: spec.glyph, color: spec.color };
    };
    // Both construction operations expose semantic views, including inside
    // the callback for contents or inventory generated by sp_lev.
    for (const [name, view, callback] of [['object', toObjectView, 'contents'], ['monster', toMonsterView, 'inventory']])
        api.des[name] = async spec => view(await nativeDes[name]({
            ...spec, ...(spec[callback] && { [callback]: entity => spec[callback](view(entity)) }),
        }));
    for (const [name, fn] of Object.entries(api.des)) api.des[name] = wrapDesForRuntime(fn);
    // Runtime effects (API.md §5): UI, monsters, objects, movement and travel.
    api.yn = question => yn_function(question, 'yn', 'n', false);
    api.passage = async text => {
        if (!matches(text, /^[ -~\n]{0,65536}$/)) invalid('passage');
        await invent.tty_text_window(wrapExtensionText(text,76));
    };
    // api.monster.*: only monsters of types the module owns.
    api.monster.create = async (spec,x,y) => {
        mapSquare(x,y);
        if (typeof spec?.id !== 'string'
            || [spec.tame, spec.peaceful].some(v => v !== undefined && typeof v !== 'boolean')
            || (spec.inventory !== undefined && !Array.isArray(spec.inventory)))
            invalid('monster specification');
        const type = game.extensions.monsters.find(m => m.mod_id === spec.id && ownsType(m, mod.id));
        if(!type) typeError('Monster type is not owned by module');
        const inventory = spec.inventory ?? [];
        for (const entry of inventory) itemType(entry);
        if(!teleport.goodpos(x,y,{data:type},C.GP_AVOID_MONPOS)) return null;
        const mon=makemon.makemon(type,x,y,C.NO_MINVENT|C.MM_NOMSG|(spec.peaceful===false?C.MM_ANGRY:0));
        if(!mon) return null;
        // makemon()'s own end: dochugw() lets a new threat stop an occupation.
        await makemon.makemon_appears_msg(mon,x,y,C.MM_NOMSG);
        if(spec.tame) {
            if (!await tamedog(mon, null, false)) { await mongone(mon); return null; }
        } else if(spec.peaceful) { mon.mpeaceful=1; makemon.set_malign(mon); }
        for (const entry of inventory) makemon.mpickobj(mon, makeItem(entry));
        display.newsym(x,y); return toMonsterView(mon);
    };
    api.monster.take = async (mid,oid) => {
        const mon=ownedMonster(mid), obj=accessibleObject(oid);
        if(!mon||!obj||obj.owornmask) return false;
        extractObject(obj);
        makemon.mpickobj(mon,obj); return true;
    };
    api.monster.stow = async (mid,oid,containerOid) => {
        const mon=ownedMonster(mid), obj=mon?.minvent?.find(o=>o.o_id===oid),
            box=mon?.minvent?.find(o=>o.o_id===containerOid);
        if(!obj||!box||obj===box||obj.owornmask||!mkobj.Is_container(box.otyp)
            ||box.otyp===mkobj.BAG_OF_TRICKS||objects[box.otyp].holds===false) return false;
        invent.obj_extract_self(obj); mkobj.add_to_container(box,obj); box.owt=mkobj.weight(box);
        display.newsym(mon.mx,mon.my); return true;
    };
    api.monster.transfer = async (mid,id,x,y) => {
        if (!squareAt(x, y)) return false;
        const dest=destination(mod,id);
        const migrating=(game.migrating_mons||[]).find(m=>m.m_id===mid&&ownsType(m.data,mod.id));
        if(migrating) {
            migrating.mux=dest.dnum; migrating.muy=dest.dlevel;
            migrating.mtrack[0].x=C.MIGR_EXACT_XY;
            migrating.mtrack[1]={x,y}; return true;
        }
        const mon=ownedMonster(mid); if(!mon) return false;
        await (await import('./dog.js')).migrate_to_level(mon,dungeon.ledger_no(dest),C.MIGR_EXACT_XY,{x,y});
        return true;
    };
    api.monster.current = mid => { const m = ownedMonster(mid); return m && { ...toMonsterView(m), hp:m.mhp, max_hp:m.mhpmax }; };
    api.monster.inventory = mid => (ownedMonster(mid)?.minvent || []).map(toObjectView);
    api.monster.name = async (mid, text) => {
        const m = ownedMonster(mid); if (!m || !text) return false;
        (await import('./do_name.js')).christen_monst(m, text); display.newsym(m.mx, m.my); return true;
    };
    api.monster.anger = async mid => {
        const m = ownedMonster(mid); if (!m || m.mtame || !m.mpeaceful) return false;
        m.mpeaceful = 0; makemon.set_malign(m); return true;
    };
    api.monster.flee = async (mid, turns) => {
        if (!inRange(turns, 1, 127)) invalid('flee duration');
        const m = ownedMonster(mid); if (!m) return false;
        await (await import('./monmove.js')).monflee(m, turns, true, false); return true;
    };
    api.monster.remove = async (mid, drop) => {
        const m = ownedMonster(mid); if (!m) return false;
        if (drop === true) await (await import('./dogmove.js')).relobj(m, 1, false);
        await mongone(m); return true;
    };
    // api.step and api.shove move any ordinary monster, not only owned ones.
    api.step = async (mid, x, y) => {
        const m = mobileMonster(mid);
        if (!m) return false;
        const { mx, my } = m;
        let distance = dist2(mx, my, x, y), target;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = mx + dx, ny = my + dy, d = dist2(nx, ny, x, y);
            if (!C.isok(nx, ny) || d >= distance || !teleport.goodpos(nx, ny, m, 0)
                || (dx && dy && (game.level.at(nx, ny).typ === C.DOOR || game.level.at(mx, my).typ === C.DOOR))) continue;
            distance = d;
            target = [nx, ny];
        }
        if (!target) return false;
        [m.mx, m.my] = target;
        display.newsym(mx, my);
        display.newsym(m.mx, m.my);
        return true;
    };
    api.shove = async (mid,x,y) => {
        mapSquare(x,y); const m = mobileMonster(mid);
        if (!m || (m.mx === x && m.my === y) || C.u_at(x,y) || !teleport.goodpos(x,y,m,0)) return false;
        await teleport.rloc_to(m,x,y); return true;
    };
    api.moveObject = async (oid,x,y) => {
        const { typ } = mapSquare(x, y), obj = game.level.objects.find(o => o.o_id === oid);
        if (!obj || obj.otyp === mkobj.BOULDER || obj === game.uball || obj === game.uchain || !C.ACCESSIBLE(typ)) return false;
        const { ox, oy } = obj;
        mkobj.obj_extract_self_mkobj(obj); mkobj.place_object(obj,x,y); display.newsym(ox,oy); display.newsym(x,y); return true;
    };
    api.hurtle = async (...args) => hurtle(...args, false);
    api.createObject = async (spec,x,y) => {
        if(x!==undefined||y!==undefined) mapSquare(x,y);
        const otyp=itemType(spec);
        const artifact = spec.artifact ? artifactModule.artilist.findIndex(a => a.mod_id === spec.artifact) : 0;
        if (artifact < 0) typeError('Unknown module artifact');
        const record = artifactModule.artilist[artifact];
        if (artifact && record.otyp !== otyp) typeError('Artifact has a different object type');
        const obj=makeItem(spec, otyp);
        if(artifact) {
            // Without an origin it is only kept by its module, after api.consume.
            if (artifactModule.arti_exists(artifact) && artifactOrigins.some(key => game.artiinfo[artifact][key])) {
                invent.obfree(obj, null);
                return null;
            }
            game.artiexist.delete(artifact);
            await invent.oname(obj,record.name,C.ONAME_LEVEL_DEF|C.ONAME_KNOW_ARTI);
            obj.dknown=obj.known=obj.rknown=1; artifactModule.discover_artifact(artifact);
        }
        if(x!==undefined) { mkobj.place_object(obj,x,y); display.newsym(x,y); return toObjectView(obj); }
        const {The}=await import('./objnam.js');
        const held=await invent.hold_another_object(obj,'Oops!  %s out of your grasp!',The(invent.aobjnam(obj,'slip')),null);
        return held?.where===C.OBJ_INVENT?toObjectView(held):null;
    };
    api.consume = async oid => {
        const obj=accessibleObject(oid);
        if(!obj || (obj.owornmask & ~(C.W_WEP|C.W_SWAPWEP|C.W_QUIVER))) return false;
        const artifact = artifactModule.artilist[obj.oartifact]?.mod_id && obj.oartifact;
        const info=artifact && {...game.artiinfo[artifact]};
        if(obj.where===C.OBJ_INVENT) invent.useup(obj);
        else if(obj.where===C.OBJ_FLOOR) await invent.useupf(obj,1);
        else if (obj.quan > 1) { obj.quan--; mkobj.container_weight(obj); }
        else { invent.obj_extract_self(obj); invent.obfree(obj,null); }
        if(artifact) {
            game.artiexist.add(artifact);
            for (const key of artifactOrigins) info[key] = 0;
            game.artiinfo[artifact] = info;
        }
        return true;
    };
    api.setLock = async (oid,lock,known) => {
        if (!['locked', 'unlocked', 'broken'].includes(lock) || (known != null && typeof known !== 'boolean')) invalid('box lock');
        const obj=anyObject(oid), type=objects[obj?.otyp];
        if(!obj||!ownsType(type,mod.id)||!type.mod_box) return false;
        obj.olocked=Number(lock==='locked'); obj.obroken=Number(lock==='broken');
        if(known!=null) obj.lknown=Number(known);
        if(obj.where===C.OBJ_FLOOR) display.newsym(obj.ox,obj.oy); else invent.update_inventory();
        return true;
    };
    api.markPrize = oid => {
        const obj=anyObject(oid);
        if(!obj||mod!==game.extensions.branch||game.context.achieveo?.soko_prize_oid
            || game.u.uachieved?.includes(C.ACH_SOKO_PRIZE)) return false;
        const ach=game.context.achieveo ||= {};
        ach.soko_prize_oid=obj.o_id; ach.soko_prize_otyp=obj.otyp; obj.nomerge=1;
        return true;
    };
    api.sendObject = async (oid,id) => {
        const dest = destination(mod, id, true), obj = invent.o_on(oid, game.level.objects);
        if (!obj || obj.owornmask || here(dest)) return false;
        extractObject(obj);
        mkobj.add_to_migration(obj);
        obj.ox=dest.dnum; obj.oy=dest.dlevel; obj.owornmask=C.MIGR_RANDOM|C.MIGR_NOBREAK; return true;
    };
    // api.transfer queues the transition. do.js deferred_goto applies any custom
    // landing after goto_level, rather than changing levels inside a callback.
    api.transfer = async (id,message,at) => {
        const dest=destination(mod,id);
        if (typeof message !== 'string' || here(dest)) invalid('hero transfer');
        if(at!==undefined) {
            if (!isList(at, 2, 2)) invalid('transfer landing');
            mapSquare(...at);
        }
        if(game.context.extensionTransfer) return false;
        game.context.extensionTransfer={...dest,at:at??null};
        schedule_goto(dest,0,null,message||null); return true;
    };
    api.teleport = async (x,y) => {
        if (x === undefined && y === undefined) {
            // Without an arrival region place_lregion takes the whole map and excludes nothing.
            const { lx, ly, hx, hy, nlx, nly, nhx, nhy } = game.updest || {};
            const { place_lregion } = await import('./mklev.js');
            let target;
            await place_lregion(lx,ly,hx,hy,nlx,nly,nhx,nhy,C.LR_UPTELE,null,(...spot) => { target = spot; });
            if (!target) { await display.impossible("Couldn't place lregion type 4!"); return false; }
            [x,y]=target;
        }
        mapSquare(x,y);
        if (!clearLanding(x,y)) return false;
        await teleport.teleds(x,y,0); return true;
    };
    // API.md §4: selection bounds are relative to the builder's map origin.
    api.selection.area = (x1, y1, x2, y2) => {
        const { building } = game.extensions;
        const dx = building ? sp.gx.xstart : 0, dy = building ? sp.gy.ystart : 0;
        return sel.l_selection_fillrect(null, x1 + dx, y1 + dy, x2 + dx, y2 + dy);
    };
    // Semantic queries and state (API.md §1).
    api.hero = oid => {
        const u = game.u, level = extensionLevel();
        const hero = { x: u.ux, y: u.uy, blind: !!Blind_hero(), hallucinating: !!display.Hallucination_u(),
            dex: ACURR(C.A_DEX), cha: ACURR(C.A_CHA), female: !!game.flags.female, role: game.urole?.name?.m ?? '',
            inventory: (game.invent || []).map(o => ({ ...toObjectView(o), lit: !!o.lamplit })), amulet: !!u.uhave?.amulet,
            dungeon: game.dungeons[u.uz.dnum].dname,
            level: level?.id ?? null, place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
            zone: C.In_endgame(u.uz) ? 'endgame' : dungeon.Is_sanctum(u.uz) ? 'sanctum'
                : teleport.In_W_tower(u.ux,u.uy,u.uz) ? 'wizard_tower'
                : !level && C.In_sokoban(u.uz) ? 'sokoban' : null };
        if (oid != null) hero.carries = !!invent.o_on(oid, game.invent);
        return hero;
    };
    api.monsters = () => fmonOrder().filter(m => m.mhp > 0 && canspotmon(m)).map(toMonsterView);
    api.monsterAt = (x, y) => {
        const m = squareAt(x, y) && display.m_at(x, y);
        return m?.mhp > 0 ? toMonsterView(m) : null;
    };
    api.objects_at = (x, y) => game.level.objects.filter(o => o.where === C.OBJ_FLOOR && o.ox === x && o.oy === y)
        .sort(mkobj.oldestPlacedFirst).map(toObjectView);
    api.state.get = key => {
        const state = game.moduleState[mod.id];
        return Object.hasOwn(state, key) ? JSON.parse(JSON.stringify(state[key])) : undefined;
    };
    api.state.set = (key, value) => {
        const saved = JSON.parse(JSON.stringify(value ?? null));
        checkExtensionState(key, saved);
        game.moduleState[mod.id][key] = saved;
    };
    api.on = (event, callback) => {
        if (!hasName(extensionEvents, event)) typeError(`Unknown extension event ${event}`);
        if (typeof callback !== 'function') typeError('Extension callback must be a function');
        const { listeners } = game.extensions;
        listeners.set(event, [...listeners.get(event) ?? [], callback]);
    };
    api.rn2 = rn2;
    api.displayRn2 = rn2_on_display_rng;
    api.pline = display.pline;
    api.moves = () => game.moves;
    return api;
}

// Content registration (API.md §2): copy allowed native prototypes into
// engine tables. Matching shared declarations reuse a type and add its owner.
const F_CONTAINER = 8, F_UNIQUE = 64, NODIR = 1;
// "potion of water", "spellbook of sleep", and the plain "novel" and "large box".
const nativeObjectName = ({ oclass, name }) => name !== 'novel'
    && [mkobj.RING_CLASS, mkobj.POTION_CLASS, mkobj.SCROLL_CLASS, mkobj.SPBOOK_CLASS, mkobj.WAND_CLASS].includes(oclass)
    ? `${symbols.def_oc_syms[oclass].explain} of ${name}` : name;
function registerObjectType(spec, fail) {
    const name = typeName(spec);
    const prototype = nativeObjectTypes.find(o => o.name && nativeObjectName(o) === spec.like);
    if (!prototype) fail(`invalid object prototype ${spec.like}`);
    if (objects.some(o => o.name?.toLowerCase() === name.toLowerCase())) fail(`duplicate object name ${name}`);
    if ([mkobj.COIN_CLASS, mkobj.BALL_CLASS, mkobj.CHAIN_CLASS, mkobj.VENOM_CLASS].includes(prototype.oclass)
        || (prototype.oclass === mkobj.SPBOOK_CLASS && prototype.name !== 'novel'))
        fail('forbidden object prototype');
    const otyp = objects.length;
    const object = { ...prototype, otyp, mod_id: spec.id, mod_like: prototype.otyp,
        name, sym: spec.id, // its own identity, also for native enum-symbol lookups
        oc_prob: 0, oc_unique: 0, oc_name_known: 1, oc_encountered: 1,
        oc_uname: null, oc_descr_idx: otyp, oc_name_idx: otyp,
        oc_weight: spec.weight ?? mkobj.base_oc_weight({ otyp: prototype.otyp }),
        oc_cost: spec.cost ?? mkobj.base_oc_cost(prototype.otyp), fixed: spec.fixed,
        invokable: !!spec.invokable, holds: spec.holds !== false,
        mod_box: boxPrototypes.includes(spec.like),
    };
    if (spec.material !== undefined) {
        object.material = C.materialnm.indexOf(spec.material);
        if (object.material < 0) fail('invalid material');
    }
    object.flags &= ~(F_UNIQUE | (object.mod_box ? 0 : F_CONTAINER));
    if (prototype.oclass === mkobj.WAND_CLASS) object.dir = NODIR;
    objects.push(object);
    game.extensions.objects.push(object);
    return object;
}

const DIET_FLAGS = { none:0, carnivore:M1_CARNIVORE, herbivore:M1_HERBIVORE, omnivore:M1_OMNIVORE, metal:M1_METALLIVORE };
// The prototype's flags with `bit` as the declaration sets it, if it does.
const withBit = (flags, bit, set) => set === undefined ? flags : set ? flags | bit : flags & ~bit;
function registerMonsterType(spec, fail) {
    const name = typeName(spec);
    const prototype = makemon.monster_by_pmidx(makemon.name_to_pmidx(spec.like));
    if (!prototype || prototype.mod_id || (prototype.geno & C.G_UNIQ)
        || (prototype.name !== spec.like && makemon.pmname_of_pmidx(prototype.pmidx, C.MALE) !== spec.like))
        fail(`invalid monster prototype ${spec.like}`);
    if (makemon.hasNativeMonsterName(name) || makemon.name_to_pmidx(name) >= 0) fail(`duplicate monster name ${name}`);
    const pmidx = NUMMONS + game.extensions.monsters.length;
    const monster = { ...prototype, pmidx, mr: mon_mr(prototype),
        mod_id: spec.id, mod_like: prototype.pmidx, name,
        geno: withBit((prototype.geno & ~C.G_GENO) | C.G_NOGEN, C.G_NOCORPSE, spec.no_corpse), killer: spec.killer };
    for (const [field, [native]] of Object.entries(monsterNumbers))
        if (spec[field] !== undefined) monster[native] = spec[field];
    if (spec.color !== undefined) monster.mcolor = extensionColor(spec.color);
    if (spec.resistances)
        monster.mresists = spec.resistances.reduce((bits, r) => bits | (1 << resistances.indexOf(r)), 0);
    // The new type starts with its prototype's row in the other native tables.
    for (const table of [MFLAGS2, MFLAGS3, MSOUND, MATTK])
        table[pmidx] = structuredClone(table[prototype.pmidx]);
    MON_MR[pmidx] = monster.mr;
    let f1 = withBit(withBit(MFLAGS1[prototype.pmidx], M1_FLY, spec.flying), M1_BREATHLESS, spec.breathless);
    if (spec.diet !== undefined) f1 = (f1 & ~(M1_CARNIVORE | M1_HERBIVORE | M1_METALLIVORE)) | DIET_FLAGS[spec.diet];
    MFLAGS1[pmidx] = f1;
    monster.carnivore = !!(f1 & M1_CARNIVORE);
    monster.herbivore = !!(f1 & M1_HERBIVORE);
    if (spec.sound !== undefined) MSOUND[pmidx] = sounds.indexOf(spec.sound);
    if (spec.attacks) MATTK[pmidx] = spec.attacks.map(a => [
        attackConstants['AT_' + attacks[a.type]], attackConstants['AD_' + damages[a.damage ?? 'physical']], a.dice, a.sides,
    ]);
    monster.difficulty = mstrength(monster);
    (game.mvitals ??= [])[pmidx] ??= { born: 0, died: 0, mvflags: monster.geno & C.G_NOCORPSE };
    game.extensions.monsters.push(monster);
    return monster;
}

function registerArtifactType(spec, fail) {
    if (artifactModule.artifact_name(spec.name)) fail('duplicate artifact name');
    // validateContent requires an object declared by the same module.
    const object = game.extensions.types.get(spec.object).value;
    artifactModule.add_module_artifact({ ...spec, cost: spec.cost ?? object.oc_cost }, object.otyp);
    return {};
}

// Several modules may own one type if their declarations match. Ids are
// distinct within a module (validateContent), so each adds itself once.
const registerType = { object: registerObjectType, monster: registerMonsterType, artifact: registerArtifactType };
function registerContent({ id, content }) {
    const fail = extensionError(id), { types } = game.extensions;
    for (const [kind, register] of Object.entries(registerType)) for (const spec of content[kind + 's'] ?? []) {
        const text = kind + canonicalJSON(spec);
        if (!types.has(spec.id))
            types.set(spec.id, { text, value: Object.assign(register(spec, fail), { mod_owners: [] }) });
        const type = types.get(spec.id);
        if (type.text !== text) fail(`conflicting declaration ${spec.id}`);
        type.value.mod_owners.push(id);
    }
}

function extensionColor(name) {
    const color = matches(name, /^[a-z][a-z _-]*$/i)
        ? match_str2clr(name, true) : C.CLR_MAX;
    if (color >= C.CLR_MAX || color === NO_COLOR) invalid(`extension color ${name}`);
    return color;
}

// Entity views (API.md §1): these records hold semantic names and stable IDs.
function toMonsterView(mon) {
    if (!mon) return null;
    const name = makemon.pmname_of_pmidx(mon.data.pmidx, C.MALE);
    return { mid: mon.m_id, name, type: mon.data.mod_id ?? name,
        called: mon.mextra?.mgivenname ?? null, x: mon.mx, y: mon.my,
        peaceful: !!mon.mpeaceful, tame: !!mon.mtame };
}

export function toObjectView(obj) {
    if (!obj) return null;
    const type = objects[obj.otyp];
    return { oid: obj.o_id, id: type.name, type: type.mod_id ?? type.name,
        quantity: obj.quan, class: symbols.def_oc_syms[type.oclass].sym,
        material: C.materialnm[type.material] ?? 'mysterious',
        called: obj.oextra?.oname ?? null, eroded: mkobj.oeroded(obj),
        artifact: artifactModule.artilist[obj.oartifact]?.mod_id ?? null,
        locked: !!obj.olocked, broken: mkobj.obroken(obj) };
}

function clearLanding(x, y) {
    const typ = game.level.at(x, y).typ;
    return (C.ACCESSIBLE(typ) || (water(typ) && extension_water_support_at(x, y))) && !display.m_at(x, y);
}

// Engine hook adapters (API.md §3): convert native arguments into payloads
// and interpret the dispatch result where it changes the native operation.
function stepPayload(x, y) {
    return { from: {x:game.u.ux, y:game.u.uy}, to: {x,y}, level:extensionLevel()?.id ?? null };
}

export async function extensionStep(x, y) {
    const payload = stepPayload(x, y);
    if (await extensionEvent('hero_step', payload) === false) {
        game.context.move = 0;
        (await import('./hack.js')).nomul(0);
        return false;
    }
    return C.u_at(payload.from.x, payload.from.y);
}

export async function extensionMonsterEvent(event, mon, extra) {
    if (!game.extensions?.listeners.has(event)) return;
    return extensionEvent(event, { ...toMonsterView(mon), ...extra });
}

export async function extensionObjectEvent(obj, how) {
    const result = await extensionEvent('object_used', { ...toObjectView(obj), how });
    if (result === 'used_up' && !(how === 'read' && obj.oclass === mkobj.SCROLL_CLASS))
        invent.useup(obj);
    return result === true || result === 'used_up';
}

export async function extensionAttack(mon, kind, hero = true) {
    if (mon.data.mod_id && await extensionMonsterEvent('attack_monster', mon, {kind}) === false) return false;
    return !hero || await extensionMonsterEvent('hero_attack_monster', mon, {kind}) !== false;
}

// Reflection coordinates are a derived display overlay. Level arrival, local
// save restore and undo rebuild it from the saved tuples.
export function restoreExtensionReflections() {
    if (!game.extensions) return;
    game.extensions.reflections = {};
    const tuples = branchState(extensionLevel()?.reflectionState);
    for (const tuple of Array.isArray(tuples) ? tuples : []) {
        if (!isList(tuple, 4, 4)) continue;
        const [sx, sy, x, y] = tuple;
        if (squareAt(sx, sy) && squareAt(x, y)) game.extensions.reflections[`${x},${y}`] = [sx,sy];
    }
}
undo_rebuild(restoreExtensionReflections);

export async function extensionTransferLanding() {
    const pending = game.context.extensionTransfer;
    delete game.context.extensionTransfer;
    if (!pending?.at || !here(pending)) return;
    const [x, y] = pending.at, { ux, uy } = game.u;
    const spot = clearLanding(x, y) ? { x, y } : teleport.enexto_gpflags(x, y, null, 0);
    if (!spot) return display.impossible('extension hero transfer could not use its requested landing');
    await dungeon.u_on_newpos(spot.x, spot.y);
    display.newsym(ux, uy);
    redraw(spot.x, spot.y);
}

export async function extensionPickLock(tool, box, x, y) {
    return await extensionEvent('pick_lock', {
        tool:toObjectView(tool), target:box?'box':'door', x,y,
        ...(box && { object: toObjectView(box) }),
    }) !== false;
}

export function extensionMagicKind(obj) {
    const name = objects[obj.otyp].name;
    // The other names stand as they are: 'turn-undead', 'stone-to-flesh', 'drain-life', 'polymorph', ...
    const kind = {
        'force bolt':'striking', 'slow monster':'slow', 'speed monster':'speed', 'undead turning':'turn-undead',
        'teleport away':'teleportation', 'make invisible':'invisibility',
        'wizard lock':'locking', knock:'opening', 'extra healing':'healing', 'cure sickness':'healing',
    }[name] || name.replaceAll(' ', '-');
    return `magic:${kind}`;
}

// Map descriptions share validation between builder and runtime API paths.
// Display and pager read overrides from game.level.mapDescriptions, keyed
// "x,y" (the key this returns).
function descriptionKey(x, y, text, color, glyph) {
    mapSquare(x, y);
    if (text !== null && !matches(text, /^[^\0\r\n]{1,160}$/)) invalid('map description');
    if (color != null) extensionColor(color);
    if (glyph != null && !matches(glyph, /^[!-~]$/)
        && !(typeof glyph === 'string' && glyph.startsWith('S_') && inRange(symbols[glyph], 0, symbols.MAXPCHARS - 1)))
        invalid('map description glyph');
    return `${x},${y}`;
}

export async function extensionDoorMessage(x, y, action, command, message) {
    return await extensionEvent('door_message', {x,y,action,command,message,
        level:extensionLevel()?.id ?? null}) || message;
}

// One command's door messages at one square, shown with pline:
// doorLine(action, message).
export function extensionDoorLine(x, y, command) {
    return async (action, message) => display.pline(await extensionDoorMessage(x, y, action, command, message));
}

export async function extensionBump(x, y) {
    await extensionEvent('hero_bump', stepPayload(x, y));
}

export async function extensionDoorHear(x, y, action, command, line) {
    await display.You_hear(line,
        message => extensionDoorMessage(x,y,action,command,message));
}

export function wrapExtensionText(text, width) {
    // Break a line that is longer than `width` at its last space in reach, or else at `width`.
    const breaks = new RegExp(`(?=.{${width + 1}})(?:(.{0,${width}}) |(.{${width}}))`, 'g');
    return text.replace(/\n$/, '').replace(breaks, '$1$2\n').split('\n');
}

function ownsType(type, owner) {
    return !!type?.mod_owners?.includes(owner);
}
