// The extension API (phase2/extensions/API.md Section 5). buildApi(mod) is
// the whole public surface: every operation is assigned under the name and
// with the parameters a module calls it by (api.step = ..., api.state.set =
// ..., api.map.reveal = ...), grouped as api.state, api.monster, api.map,
// api.des and api.selection. Each module gets its own copy whose functions
// close over the module, which selects the right state map, listener list
// and ownership checks even when the module passes a function around on its
// own.
//
// Views copy public fields out of live objects. Operations that change an
// entity look it up again by id. Construction uses sp_lev's current region
// in a builder and absolute map coordinates at runtime. Rectangle animation
// and relocation share one implementation in ext_permute.js.

import { NH, ext, game } from './runtime.js';
import { frameTextUtf8 } from './frame_utf8.js';
import { rn2, rn2_on_display_rng } from './rnd.js';
import { pline } from './pline.js';
import * as Makemon from './makemon.js';
import { relobj, mpickobj } from './steal.js';
import { mongone as removeWithInventoryResistancePRNG, minliquid } from './mon.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to as relocateWithSetApparxyPRNG, teleds as teleportHeroWithPRNG } from './teleport.js';
import { place_monster as placeMonsterWithoutWakingOrPRNG } from './steed.js';
import { In_W_tower_wz as In_W_tower } from './dochug.js';
import * as Obj from './mkobj.js';
import * as Invent from './invent.js';
import { christen_monst, oname } from './do_name.js';
import { discover_artifact, exist_artifact } from './artifact.js';
import { _artiexist, The, aobjnam, OC_NAME } from './objnam.js';
import { obfree } from './shk.js';
import { place_lregion, set_levltyp } from './mkmaze.js';
import { _obstructed_stub as obstructed } from './lock.js';
import { liquid_flow_ as floodSquareWithWaterEffectsPRNG } from './dig.js';
import { tamedog, migrate_to_level as migrateMonsterExactZeroPRNG } from './dog.js';
import { dunlevs_in_dungeon, ledger_no, on_level } from './dungeon.js';
import { canspotmon, Hallucination, newsym, native_newsym, show_reflection, display_glyph_number, restore_command_topline } from './display.js';
import { LOADSYMS } from './symbols.js';
import { colornames } from './coloratt.js';
import { cansee, Blind, recalc_block_point, vision_recalc } from './vision.js';
import { acurr } from './attrib.js';
import { dist2 } from './hacklib.js';
import { t_at } from './trap.js';
import { premap_detect } from './detect.js';
import { levltyp } from './wizcmds.js';
import * as SPLEV from './sp_lev.js';
import { l_selection_fillrect as fillInclusiveOriginRelativeSelection } from './sp_lev.js';
import { LuaTable } from './lua/interp.js';
import { check_mapchr } from './nhlua.js';
import { def_oc_syms_chars } from './drawing.js';
import { MATERIAL_NAMES, monster_named } from './ext_types.js';
import { permute_rectangles, chain } from './ext_permute.js';

// ── Views: what a module sees of an object or a monster ───────────────────
// `id` is the name the game prints and `type` the id a module registered;
// an object or monster of NetHack's own has its native name as both.
function objectView(obj) {
    const customType = ext.obj(obj);
    // Only an artifact a module defined: one of NetHack's own artifacts
    // (Excalibur, ...) has `artifact: null`, like an ordinary object.
    const nativeName = OC_NAME[obj.otyp], moduleArtifact = ext.artifact(obj);
    return {
        oid: obj.o_id,
        id: customType?.name ?? nativeName,
        type: customType?.id ?? nativeName,
        quantity: obj.quan,
        class: def_oc_syms_chars[obj.oclass],
        material: MATERIAL_NAMES[ext.material(obj)],
        called: frameTextUtf8(obj.oextra?.oname) ?? null,
        eroded: obj.oeroded | 0,
        artifact: moduleArtifact?.id ?? null,
        locked: !!obj.olocked,
        broken: !!obj.obroken,
    };
}

function monsterView(mon) {
    const speciesIndex = mon.mnum ?? mon.mndx;
    const nativeName = Makemon.monPmname(speciesIndex, 0);
    return {
        mid: mon.m_id,
        name: nativeName,
        type: ext.mon(speciesIndex)?.id ?? nativeName,
        called: frameTextUtf8(mon.mextra?.mgivenname) ?? null,
        x: mon.mx,
        y: mon.my,
        peaceful: !!mon.mpeaceful,
        tame: !!mon.mtame,
    };
}

const { assign, entries, hasOwn, fromEntries } = Object;
const throwTypeErrorUnless = (ok, msg) => { if (!ok) throw new TypeError(msg); };
// Native text buffers hold one UTF-8 byte per JS character.
// One extra UTF-16 unit keeps a surrogate pair at the byte limit intact.
const nativeText = (text, limit = Infinity) => Array.from(
    new TextEncoder().encode(typeof text === 'string' ? text.slice(0, limit + 1) : text).subarray(0, limit),
    byte => String.fromCharCode(byte)
).join('');
const objChain = (first) => chain(first, 'nobj');
const liveMonsters = () => chain(game.fmon, 'nmon').filter((m) => m.mhp > 0);
const liveMonster = (mid) => liveMonsters().find((m) => m.m_id === mid);
// Whether a monster is of a species the module `mod` defined.
const isOwnSpecies = (mod, mon) => ext.mon(mon?.mnum)?.mods.has(mod.id);
const canMoveMonster = (mon) => mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck;
const mapSquareOrThrowTypeError = (x, y) => {
    throwTypeErrorUnless(isMapPair([x, y]), `(${x}, ${y}) off map`);
    return game.level.at(x, y);
};

// Invert the native special-level character lookup for getmap's supported glyphs.
// Other terrain keeps the wall-or-unknown fallback of nhl_getmap.
const MAPCHR = fromEntries([...' |SHP}TLF+#{.'].map((ch) => [check_mapchr(ch), ch]));
const mapchr = (typ) => MAPCHR[typ] ?? (typ >= NH.HWALL && typ <= NH.DBWALL ? '-' : 'x');
// The flags table of nhl_getmap, by terrain: each name with its bit of the
// square's flags (stairs and ladders report their stairway instead).
const getmapFlagBits = {
    [NH.DOOR]: { broken: NH.D_BROKEN, isopen: NH.D_ISOPEN, closed: NH.D_CLOSED, locked: NH.D_LOCKED, trapped: NH.D_TRAPPED },
    [NH.ALTAR]: { shrine: 8 }, [NH.THRONE]: { looted: 1 }, [NH.TREE]: { looted: 1, swarm: 2 },
    [NH.FOUNTAIN]: { looted: 1, warned: 2 }, [NH.SINK]: { pudding: 1, dishwasher: 2, ring: 4 },
};

// Terrain edits accept these tiles. Structures may also replace doors and bars.
const EDITABLE_TERRAIN = [NH.STONE, NH.ROOM, NH.CORR, NH.POOL, NH.MOAT, NH.VWALL, NH.HWALL];
const isWater = typ => typ === NH.POOL || typ === NH.MOAT;
const setTerrainKinds = { floor: NH.ROOM, pool: NH.POOL, moat: NH.MOAT };
function mapKind(table, kind) {
    throwTypeErrorUnless(typeof kind === 'string' && hasOwn(table, kind), `bad kind "${kind}"`);
    return table[kind];
}

// api.map.setStructure's kinds: the terrain type and door state of each.
const setStructureKinds = { 'vertical wall': [NH.VWALL, 0], 'horizontal wall': [NH.HWALL, 0], 'iron bars': [NH.IRONBARS, 0],
    'secret door': [NH.SDOOR, 0], 'closed door': [NH.DOOR, NH.D_CLOSED], 'locked door': [NH.DOOR, NH.D_LOCKED],
    'open door': [NH.DOOR, NH.D_ISOPEN] };

// api.setLock's states.
const setLockStates = ['locked', 'unlocked', 'broken'];

// The zone of api.hero(): the special part of the dungeon the hero is in.
function heroZone() {
    const { ux, uy, uz } = game.u;
    return NH.In_endgame(uz) ? 'endgame' : on_level(uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower(ux, uy, uz) ? 'wizard_tower'
        : NH.In_sokoban(uz) && !ext.branch() ? 'sokoban' : null;
}

// Object `oid` in the chain `first` or inside a container of it: { obj,
// within }, `within` being the containers that hold it, outermost first.
function findNested(first, oid, within = []) {
    for (const obj of objChain(first)) {
        if (obj.o_id === oid) return { obj, within };
        const found = findNested(obj.cobj, oid, [...within, obj]);
        if (found) return found;
    }
}
// The same on the current level, wherever the object is: carried, on the
// floor, buried, or with a monster.
const levelObject = (oid) => [game.invent, game.fobj, game.level.buriedobjlist,
    ...liveMonsters().map((m) => m.minvent)].reduce((hit, first) => hit ?? findNested(first, oid), undefined);
function reweighContainers(within) {
    for (const box of within.toReversed()) box.owt = Obj.weight(box);
}
// Take a located object out of whatever holds it; recompute enclosing
// containers' weights innermost-first so outer containers see updated `owt`.
function extractObject({ obj, within }) {
    if (obj.where === NH.OBJ_INVENT) Invent.freeinv(obj); else Obj.obj_extract_self(obj);
    reweighContainers(within);
}

// The level a module names: a level id of its branch, or (unless
// `branchOnly`) any level's place, "dungeon:<dnum>:<dlevel>".
function levelNamed(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex((l) => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: levels.length - at }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    throwTypeErrorUnless(Number.isSafeInteger(level.dnum) && level.dnum >= 0 && level.dnum < (game._n_dgns ?? game.dungeons.length)
        && Number.isSafeInteger(level.dlevel) && level.dlevel >= 1
        && level.dlevel <= dunlevs_in_dungeon(level), `no level "${id}"`);
    return level;
}
const isMapPair = (at) => Array.isArray(at) && at.length === 2 && at.every(Number.isInteger) && NH.isok(...at);

// A new object as a module names it (`id` is a loaded module's type or a
// NetHack object name): mksobj(otyp, FALSE, FALSE) skips random BUC/enchant/
// box-init rolls, while `game.ext.making` tells mkobj.js to stamp `obj.mod_id`
// onto the new instance before quantity, spe, and BUC overrides are applied.
const BUC = { blessed: Obj.bless, cursed: Obj.curse, async uncursed(obj) { await Obj.unbless(obj); await Obj.uncurse(obj); } };
const stampingModuleId = (type, fn) => {
    game.ext.making = type?.id;
    return fn().finally(() => { delete game.ext.making; });
};
function objectOtyp({ id, buc }) {
    const type = ext.types.objects[id], otyp = type ? type.like : SPLEV.find_objtype(id, 0);
    throwTypeErrorUnless(otyp && (buc === undefined || BUC[buc]), `bad object "${id}"`);
    return [otyp, type];
}
async function makeObject(spec) {
    const { quantity, spe, buc } = spec, [otyp, type] = objectOtyp(spec);
    const obj = await stampingModuleId(type, () => Obj.mksobj(otyp, false, false));
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc) await BUC[buc](obj);
    obj.owt = Obj.weight(obj);
    return obj;
}

// "Kept artifact" protocol (API.md Section 5, api.consume & api.createObject):
// api.consume() zeroes every origin bit while keeping `exists: 1` so wishes
// still see the artifact as existing; api.createObject() recognizes `isKeptArtifact()`
// so the owning module can recreate it later (e.g. egg <-> canary in Quendor).
const KEPT_ARTIFACT_ORIGIN_BITS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
const isKeptArtifact = (record) => !!record?.exists && Object.keys(KEPT_ARTIFACT_ORIGIN_BITS).every((bit) => !record[bit]);

assign(ext.views, { monster: monsterView, object: objectView });

// ── Level construction (api.des.*, api.selection.*) ───────────────────────
// A module's JavaScript arguments as the special-level functions take them
// from Lua: arrays and plain records become Lua tables; a selection made by
// api.selection.area is the engine's own and passes as it is.
const selections = new WeakSet();
function designValue(value) {
    if (typeof value === 'string') return nativeText(value);
    if (value === null || typeof value !== 'object' || selections.has(value)) return value;
    const table = new LuaTable();
    for (const [key, member] of entries(value))
        if (member !== undefined) table.set(Array.isArray(value) ? Number(key) + 1 : key, designValue(member));
    return table;
}

// Run sp_lev.c's lspo_<name>.  Inside build(api) the level coder that
// load_special() made is active and coordinates are relative to the map's
// origin.  At any other time the call gets a coder of its own with origin
// (0, 0), which must leave the live level's flags as they were.
// Temporary runtime coders do not turn nested callbacks into build(api).
let runtimeCoder = null;
const inBuilder = () => !!game.gc.coder && game.gc.coder !== runtimeCoder;
function beginRuntimeDesign(createCoder = true) {
    if (inBuilder()) return;
    // A runtime region callback may already have a temporary coder/croom.
    const coder = game.gc.coder, map = game.splev_map;
    const { xstart, xsize } = game.gx, { ystart, ysize } = game.gy;
    game.gc.coder = null;
    if (createCoder) {
        const flags = { ...game.level.flags };
        SPLEV.create_des_coder();
        assign(game.level.flags, flags);
        runtimeCoder = game.gc.coder;
    }
    assign(game.gx, { xstart: 0, xsize: NH.COLNO });
    assign(game.gy, { ystart: 0, ysize: NH.ROWNO });
    return () => {
        if (createCoder) {
            game.splev_map = map;
            runtimeCoder = coder;
        }
        game.gc.coder = coder;
        // A top-level des call keeps its new origin. Nested calls and
        // selection arguments always leave the caller's origin intact.
        if (coder || !createCoder) {
            assign(game.gx, { xstart, xsize });
            assign(game.gy, { ystart, ysize });
        }
    };
}
async function designCall(name, ...args) {
    const restore = beginRuntimeDesign();
    try {
        const result = await SPLEV[`lspo_${name}`](...args.map(designValue));
        if (name === 'region' && result?.needsContentsCall) {
            const r = result.troom;
            try {
                await args[0].contents({ width: r.hx - r.lx + 1, height: r.hy - r.ly + 1,
                    region: { x1: r.lx, y1: r.ly, x2: r.hx, y2: r.hy }, lit: !!r.rlit,
                    irregular: !!r.irregular, needjoining: !!r.needjoining, type: SPLEV.get_mkroom_name(r.rtype) });
            } finally { SPLEV.spo_finish_room(); }
            return 0;
        }
        return result;
    } finally {
        restore?.();
    }
}

// Pass the native prototype name to sp_lev for a module type.
const withNativeId = (spec, name) => (name === undefined ? spec : { ...spec, id: name });

const PLAIN_DES_FUNCTIONS = 'door engraving exclusion feature ladder level_flags level_init levregion map non_diggable non_passwall region stair teleport_region terrain'.split(' ');

// A map description as a level keeps it: { text, glyph?, color? }, or a throw.
function mapDescription(text, color, glyph) {
    throwTypeErrorUnless(ext.isString(/^[^\0\r\n]{1,160}$/)(text), 'bad text');
    throwTypeErrorUnless(glyph == null || (typeof glyph === 'string' && (/^[!-~]$/.test(glyph)
        || LOADSYMS.some((s) => s.range === NH.SYM_PCHAR && s.name === glyph))), 'bad glyph');
    throwTypeErrorUnless(color == null || (typeof color === 'string'
        && colornames.some((c) => c.name === color)), 'bad color');
    return { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
}

const setSquare = (x, y, typ, flags, horizontal) => {
    set_levltyp(x, y, typ);
    assign(game.level.at(x, y), { flags, horizontal });
    recalc_block_point(x, y);
};
const mapdescKey = (x, y) => `${x},${y}`;

// What api.state.set may store.  In a Livesnap global part a stored value
// lives at depth 5: global -> extensions -> modules.v1 -> moduleState ->
// <modId> -> <key>.
const MAX_DEPTH_FROM_GLOBAL_PART = 256;
const STATE_VALUE_DEPTH_IN_GLOBAL_PART = 5;
const MAX_STRING_CODE_POINTS = 1048576;

function unsavable(name) {
    throw new TypeError(`api.state.set: a save cannot hold ${name}`);
}

// Walk a value as JSON holds it, with the key or member name it is kept under.
function assertSavable(name, value, depth) {
    if (name === '__proto__') unsavable(name);
    if (depth > MAX_DEPTH_FROM_GLOBAL_PART) unsavable(name);
    // Only a string over the limit in UTF-16 units can be over it in code points.
    if (typeof value === 'string' && value.length > MAX_STRING_CODE_POINTS
        && [...value].length > MAX_STRING_CODE_POINTS) unsavable(name);
    if (name === 'constructor' && value && hasOwn(value, 'prototype')) unsavable(name);
    if (value && typeof value === 'object')
        for (const [memberName, member] of entries(value)) assertSavable(memberName, member, depth + 1);
}

// ── The public API (API.md Section 5) ─────────────────────────────────────
// Every operation is assigned under the name and signature a module calls it
// by: api.step(mid, x, y), api.monster.remove(mid, dropInventory),
// api.map.reveal(x1, y1, x2, y2), api.state.set(key, value).  The functions
// close over `mod` instead of using `this`, so a module may pass them around.
function buildApi(mod) {
    const ownedMonster = (mid) => {
        const mon = liveMonster(mid);
        return isOwnSpecies(mod, mon) ? mon : undefined;
    };
    // Reading a name this host lacks throws.  Promise resolution probes
    // "then" even on an ordinary object, so that lookup must be allowed to miss.
    const refuseUnknownNames = (path, members) => new Proxy(members, {
        get(target, name) {
            if (hasOwn(target, name)) return target[name];
            if (typeof name === 'string' && name !== 'then') missingApi(mod.id, `${path}.${name}`);
        },
    });

    const api = {};
    api.on = function on(event, listener) { return ext.listen(mod, event, listener); };

    // The map is looked up on every call: Undo and import both replace it.
    // Reads and writes copy, so a module never holds the game's own value.
    api.state = {};
    api.state.get = function get(key) {
        const moduleState = game.ext.state[mod.id];
        return hasOwn(moduleState, key) ? ext.cloneData(moduleState[key]) : undefined;
    };
    // api.state.set(key, value) stores a deep JSON clone of `value`, or throws:
    // undefined is stored as null (api.state.get then answers null), a bare
    // function or symbol is a SyntaxError, and anything a save cannot hold is
    // a TypeError "api.state.set: ...".
    api.state.set = function set(key, value) {
        const store = (storable) => { game.ext.state[mod.id][key] = storable; };
        if (key === '__proto__' || typeof value === 'string') {
            assertSavable(key, value, STATE_VALUE_DEPTH_IN_GLOBAL_PART);
            return store(value);
        }
        if (value === undefined || value === null) return store(null);
        if (typeof value === 'boolean') return store(value);
        // JSON writes NaN and the infinities as null, and -0 as 0.
        if (typeof value === 'number') return store(Number.isFinite(value) ? value || 0 : null);
        // JSON.stringify throws a TypeError for a cycle or a BigInt, drops
        // undefined members and turns array holes into null.
        const json = JSON.stringify(value);
        if (json === undefined) throw new SyntaxError('"undefined" is not valid JSON');
        const jsonClone = JSON.parse(json);
        assertSavable(key, jsonClone, STATE_VALUE_DEPTH_IN_GLOBAL_PART);
        store(jsonClone);
    };

    api.moves = function moves() { return game.moves; };
    // api.rn2 and api.pline are arrows, so that the rn2 and pline they call
    // are the game's own.
    api.rn2 = (n) => rn2(n);
    api.displayRn2 = function displayRn2(n) { return rn2_on_display_rng(n); };
    api.pline = (text) => pline('%s', nativeText(text));
    api.yn = function yn(question) {
        restore_command_topline();
        // Modules ask again on repeat. Skip reading and recording queued replies.
        const useQueuedReplies = false;
        return Cmd.yn_function(nativeText(question), 'yn', 'n', useQueuedReplies);
    };
    api.hero = function hero(oid) {
        const { u } = game;
        const view = {
            x: u.ux,
            y: u.uy,
            blind: Blind(),
            hallucinating: Hallucination(),
            dex: acurr(u, NH.A_DEX),
            cha: acurr(u, NH.A_CHA),
            female: !!game.flags.female,
            role: game.urole.name.m,
            inventory: objChain(game.invent).map(obj => ({ ...objectView(obj), lit: !!obj.lamplit })),
            amulet: !!u.uhave?.amulet,
            dungeon: game.dungeons[u.uz.dnum].dname,
            level: ext.level_id(),
            place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
            zone: heroZone(),
        };
        if (oid != null) view.carries = !!findNested(game.invent, oid);
        return view;
    };
    api.monsters = function monsters() { return liveMonsters().filter(canspotmon).map(monsterView); };
    api.monsterAt = function monsterAt(x, y) {
        const mon = NH.isok(x, y) && m_at(x, y);
        return mon ? monsterView(mon) : null;
    };
    // game.fobj lists the newest floor object first.
    api.objects_at = function objects_at(x, y) {
        const newestPlacedFirst = objChain(game.fobj).filter(obj => obj.ox === x && obj.oy === y);
        return newestPlacedFirst.reverse().map(objectView);
    };

    // One step toward (x, y), 0 RNG: scan the neighbours in row-major order
    // (dy outer, dx inner); the earlier neighbour wins a tie (`<`); no
    // diagonal move through a doorway; mtrack, traps and liquids untouched.
    api.step = async function step(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon)) return false;
        let best = null, bestDist = dist2(mon.mx, mon.my, x, y);
        const isDoor = (px, py) => NH.IS_DOOR(game.level.at(px, py).typ);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = mon.mx + dx, ny = mon.my + dy;
            if (!NH.isok(nx, ny) || !goodpos(nx, ny, mon, 0)) continue;
            if (dx && dy && (isDoor(mon.mx, mon.my) || isDoor(nx, ny))) continue;
            const d = dist2(nx, ny, x, y);
            if (d < bestDist) { best = [nx, ny]; bestDist = d; }
        }
        if (!best) return false;
        const old = [mon.mx, mon.my];
        placeMonsterWithoutWakingOrPRNG(mon, ...best);
        newsym(...old);
        newsym(...best);
        return true;
    };
    // rloc_to() draws from the gameplay PRNG (set_apparxy's displacement).
    api.shove = async function shove(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon) || NH.u_at(x, y) || (x === mon.mx && y === mon.my)
            || !isMapPair([x, y]) || !goodpos(x, y, mon, 0)) return false;
        await relocateWithSetApparxyPRNG(mon, x, y);
        return true;
    };
    api.moveObject = async function moveObject(oid, x, y) {
        const obj = objChain(game.fobj).find((o) => o.o_id === oid);
        if (!obj || obj.where !== NH.OBJ_FLOOR || OC_NAME[obj.otyp] === 'boulder' || obj === game.uball || obj === game.uchain
            || !isMapPair([x, y]) || !NH.ACCESSIBLE(game.level.at(x, y).typ)) return false;
        const old = [obj.ox, obj.oy];
        Obj.obj_extract_self(obj);
        Obj.place_object(obj, x, y);
        newsym(...old);
        newsym(x, y);
        return true;
    };
    api.hurtle = function hurtle(dx, dy, distance) { return Cmd.hurtle(dx, dy, distance, false); };
    // To (x, y); or, with no square, to where an arrival from below would land.
    // place_lregion() writes its chosen spot into u.ux/u.uy, so `from` is
    // restored before teleds(), which then redraws the old square and handles
    // trap/ball/vision teardown (API.md Section 5, api.teleport).
    api.teleport = async function teleport(x, y) {
        const { u } = game;
        if (x === undefined && y === undefined) {
            const from = [u.ux, u.uy], r = game.updest ?? {};
            const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, NH.LR_UPTELE, null);
            [x, y] = [u.ux, u.uy];
            [u.ux, u.uy] = from;
            if (!placed) return false;
        } else {
            const typ = mapSquareOrThrowTypeError(x, y).typ;
            if ((!NH.ACCESSIBLE(typ) && !(isWater(typ) && ext.float_at(x, y))) || m_at(x, y)) return false;
        }
        await teleportHeroWithPRNG(x, y, 0);
        return true;
    };
    // The hero goes to another level at the end of the command, as a level
    // teleport takes him; deferred_goto() (do.js) lands him on `at`.
    api.transfer = async function transfer(levelId, message, at) {
        const level = levelNamed(mod, levelId);
        throwTypeErrorUnless(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || isMapPair(at)), 'bad transfer');
        if (game.ext.transfer) return false;
        game.ext.transfer = { at: at ?? null };
        Cmd.schedule_goto(level, 0, null, message ? nativeText(message) : null);
        return true;
    };
    api.passage = function passage(text) {
        const printableAsciiPassage = ext.isString(/^[ -~\n]{0,65536}$/);
        throwTypeErrorUnless(printableAsciiPassage(text), 'bad passage');
        // A command's result is still on the tty when end_turn opens a window.
        restore_command_topline();
        return Cmd.dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(line => ext.wrap_text(line)));
    };

    api.createObject = async function createObject(spec, x, y) {
        if (x !== undefined) mapSquareOrThrowTypeError(x, y);
        const artifact = ext.types.artifacts[spec.artifact];
        throwTypeErrorUnless(spec.artifact === undefined || artifact?.object.id === spec.id, `bad artifact "${spec.artifact}"`);
        // API.md Section 5: allocate via mksobj() BEFORE checking exist_artifact
        // so o_id still advances when an already-existing artifact returns null.
        let obj = await makeObject(spec);
        if (artifact) {
            const existence = _artiexist();
            if (exist_artifact(obj.otyp, artifact.name, obj.mod_id) && !isKeptArtifact(existence[artifact.index])) {
                await obfree(obj, null);
                return null;
            }
            // Clear a kept-artifact entry so oname() accepts and stamps ONAME_LEVEL_DEF.
            delete existence[artifact.index];
            await oname(obj, artifact.name, NH.ONAME_LEVEL_DEF | NH.ONAME_KNOW_ARTI);
            obj.dknown = obj.known = obj.rknown = 1;
            discover_artifact(artifact.index);
        }
        if (x !== undefined) {
            Obj.place_object(obj, x, y);
            newsym(x, y);
            return objectView(obj);
        }
        obj = await Invent.hold_another_object(obj, 'Oops!  %s out of your grasp!', The(aobjnam(obj, 'slip')), null);
        return obj?.where === NH.OBJ_INVENT ? objectView(obj) : null;
    };
    // Use up one of an object the hero carries unworn (wielded/quivered items
    // are unwielded by useup()), or on this level's floor, or inside a container
    // in either place.  A consumed module artifact becomes "kept" (KEPT_ARTIFACT_ORIGIN_BITS).
    api.consume = async function consume(oid) {
        const held = findNested(game.invent, oid), found = held ?? findNested(game.fobj, oid);
        if (!found) return false;
        const { obj, within } = found, artifact = ext.artifact(obj);
        if (within.length) {
            if (obj.quan > 1) {
                obj.quan -= 1;
                obj.owt = Obj.weight(obj);
            } else Obj.obj_extract_self(obj);
            reweighContainers(within);
            if (obj.where === NH.OBJ_FREE) await obfree(obj, null);
            if (held) Invent.update_inventory();
        } else if (!held) await Invent.useupf(obj, 1);
        else if (obj.owornmask & ~(NH.W_WEP | NH.W_SWAPWEP | NH.W_QUIVER)) return false;
        else await Invent.useup(obj);
        if (artifact) assign(_artiexist()[artifact.index], KEPT_ARTIFACT_ORIGIN_BITS);
        return true;
    };
    api.setLock = async function setLock(oid, lock, known) {
        if (!setLockStates.includes(lock) || ![undefined, null, true, false].includes(known))
            throw new TypeError(`bad lock "${lock}"`);
        const obj = levelObject(oid)?.obj, type = ext.obj(obj);
        if (!type?.box || !type.mods.has(mod.id)) return false;
        obj.olocked = Number(lock === 'locked');
        obj.obroken = Number(lock === 'broken');
        if (known != null) obj.lknown = Number(known);
        if (obj.where === NH.OBJ_INVENT) Invent.update_inventory();
        else if (obj.where === NH.OBJ_FLOOR) newsym(obj.ox, obj.oy);
        return true;
    };
    // The branch's prize, as Sokoban's bag or amulet is: one a game.
    api.markPrize = function markPrize(oid) {
        const obj = levelObject(oid)?.obj, prize = (game.context.achieveo ??= {});
        if (!obj || ext.branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(NH.ACH_SOKO_PRIZE)) return false;
        assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
        obj.nomerge = 1;
        return true;
    };
    // Send a floor object, loose or in a container, to another level of the
    // branch, as a trap door sends what falls through it.
    api.sendObject = async function sendObject(oid, levelId) {
        const level = levelNamed(mod, levelId, true), found = findNested(game.fobj, oid);
        if (!found || on_level(level, game.u.uz)) return false;
        const { ox, oy } = found.within[0] ?? found.obj;
        extractObject(found);
        Obj.add_to_migration(found.obj);
        assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: NH.MIGR_RANDOM | NH.MIGR_NOBREAK });
        newsym(ox, oy);
        return true;
    };

    // Every operation but create acts only on a live monster of one of the
    // calling module's own species, and answers false (or null) otherwise.
    api.monster = {};
    api.monster.current = function current(mid) {
        const mon = ownedMonster(mid);
        return mon ? { ...monsterView(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    };
    // Validate owned type, coordinates, and inventory specs before goodpos()
    // so blocked squares return null with 0 RNG; tamedog() runs before inventory.
    api.monster.create = async function create({ id, peaceful, tame, inventory = [] }, x, y) {
        const mndx = monster_named(id)?.mndx;
        throwTypeErrorUnless(ext.mon(mndx)?.mods.has(mod.id), `bad monster ${id}`);
        mapSquareOrThrowTypeError(x, y);
        throwTypeErrorUnless(Array.isArray(inventory), 'bad monster inventory');
        for (const spec of inventory) objectOtyp(spec);
        if (!goodpos(x, y, { data: Makemon.permonstTemplate(mndx), mnum: mndx, m_id: 0, wormno: 0, mx: 0, my: 0, minvent: null },
            NH.GP_AVOID_MONPOS)) return null;
        const mon = await Makemon.makemon(mndx, x, y, NH.NO_MINVENT | NH.MM_NOMSG | (peaceful === false ? NH.MM_ANGRY : 0));
        if (!mon) return null;
        if (tame === true) {
            if (!await tamedog(mon, null, false)) { await removeWithInventoryResistancePRNG(mon); return null; }
        } else if (peaceful === true) {
            mon.mpeaceful = 1;
            Makemon.set_malign(mon);
        }
        for (const spec of inventory) await mpickobj(mon, await makeObject(spec));
        return monsterView(mon);
    };
    // The monster takes an object from the hero's pack or this level's floor,
    // or out of a container in either place.
    api.monster.take = async function take(mid, oid) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        const found = findNested(game.invent, oid) ?? findNested(game.fobj, oid);
        if (!found || found.obj.owornmask) return false;
        const { ox, oy, where } = found.obj;
        extractObject(found);
        await mpickobj(mon, found.obj);
        if (where === NH.OBJ_FLOOR) newsym(ox, oy);
        return true;
    };
    api.monster.stow = async function stow(mid, oid, containerOid) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        const pack = objChain(mon.minvent);
        const obj = pack.find((o) => o.o_id === oid), box = pack.find((o) => o.o_id === containerOid);
        if (!obj || !box || obj === box || obj.owornmask || !ext.isContainer(box) || OC_NAME[box.otyp] === 'bag of tricks'
            || ext.obj(box)?.holds === false) return false;
        Obj.obj_extract_self(obj);
        await Obj.add_to_container(box, obj);
        box.owt = Obj.weight(box);
        newsym(mon.mx, mon.my);
        return true;
    };
    // Send the monster to (x, y) of another level via migrate_to_level(); if it
    // is already in migrating_mons, redirect its destination and exact landing
    // slot (mtrack[0].x = MIGR_EXACT_XY, mtrack[1] = { x, y }) in place.
    api.monster.transfer = async function transfer(mid, levelId, x, y) {
        const level = levelNamed(mod, levelId), mon = ownedMonster(mid);
        const migrating = chain(game.migrating_mons, 'nmon').find((m) => m.m_id === mid && isOwnSpecies(mod, m));
        if (!isMapPair([x, y]) || !(mon ?? migrating)) return false;
        if (mon) await migrateMonsterExactZeroPRNG(mon, ledger_no(level), NH.MIGR_EXACT_XY, { x, y });
        else assign(migrating, { mux: level.dnum, muy: level.dlevel,
            mtrack: [{ x: NH.MIGR_EXACT_XY, y: migrating.mtrack[0].y }, { x, y }, ...migrating.mtrack.slice(2)] });
        return true;
    };
    api.monster.inventory = function inventory(mid) { return objChain(ownedMonster(mid)?.minvent).map(objectView); };
    api.monster.name = async function name(mid, text) {
        const mon = ownedMonster(mid);
        if (!mon || !text) return false;
        christen_monst(mon, nativeText(text, 63));
        newsym(mon.mx, mon.my);
        return true;
    };
    api.monster.anger = async function anger(mid) {
        const mon = ownedMonster(mid);
        if (!mon || !mon.mpeaceful || mon.mtame) return false;
        mon.mpeaceful = 0;
        Makemon.set_malign(mon);
        return true;
    };
    api.monster.flee = async function flee(mid, turns) {
        const mon = ownedMonster(mid);
        if (!mon || !ext.intRange(turns, 1, 127)) return false;
        await Makemon.monflee(mon, turns, true, false);
        return true;
    };
    api.monster.remove = async function remove(mid, dropInventory) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        if (dropInventory === true) await relobj(mon, 1, false);
        await removeWithInventoryResistancePRNG(mon);
        return true;
    };

    api.map = {};
    api.map.getmap = function getmap(x, y) {
        const loc = mapSquareOrThrowTypeError(x, y), typ = loc.typ, bits = loc.flags | 0, flags = {};
        for (const [k, bit] of entries(getmapFlagBits[typ] ?? {})) flags[k] = !!(bits & bit);
        if (typ === NH.DOOR) flags.nodoor = bits === NH.D_NODOOR;
        const stair = (typ === NH.STAIRS || typ === NH.LADDER) && Makemon.stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
        return {
            glyph: display_glyph_number(loc.remembered_glyph ?? { cls: 'unexplored' }, loc),
            typ, typ_name: levltyp[typ], mapchr: mapchr(typ), seenv: loc.seenv | 0,
            horizontal: !!loc.horizontal, lit: !!loc.lit, waslit: !!loc.waslit, roomno: loc.roomno | 0,
            edge: !!loc.edge, candig: !!loc.candig, has_trap: !!t_at(x, y), flags,
        };
    };
    api.map.isLit = function isLit(x, y) { return !!mapSquareOrThrowTypeError(x, y).lit || !!(game.viz_array[y][x] & NH.TEMP_LIT); };
    // Set, replace, or clear (text === null) the farlook/landmark description
    // of absolute (x, y) in game.level.mapdesc["x,y"], then redraw (0 RNG).
    // Readers: display.js show_glyph_cell()/map_landmark() (glyph and color),
    // cmd.js _do_look_lookat() (farlook text), and ext_permute.js (hides the
    // descriptions during a slide and shifts their keys on commit).
    api.map.setDescription = async function setDescription(x, y, text, color, glyph) {
        mapSquareOrThrowTypeError(x, y);
        throwTypeErrorUnless(text !== null || (color == null && glyph == null), 'bad clear');
        const all = (game.level.mapdesc ??= {}), key = mapdescKey(x, y);
        const next = text === null ? undefined : mapDescription(text, color, glyph);
        if (['text', 'glyph', 'color'].every((field) => all[key]?.[field] === next?.[field])) return false;
        if (next) all[key] = next; else delete all[key];
        newsym(x, y);
        return true;
    };
    // Rebuild a square as a wall, bars or a door (API.md Section 5), 0 RNG.
    // Refused, in this order, for terrain that cannot be converted, water
    // that holds anything, a square already of this kind, and (unless
    // opening a door) a square the hero or anything else obstructs.
    api.map.setStructure = async function setStructure(x, y, kind) {
        const loc = mapSquareOrThrowTypeError(x, y);
        const [typ, doormask] = mapKind(setStructureKinds, kind);
        const occupied = !!m_at(x, y) || !!game.level.levelObjects[x]?.[y];
        const here = NH.u_at(x, y);
        if (![...EDITABLE_TERRAIN, NH.SDOOR, NH.DOOR, NH.IRONBARS].includes(loc.typ)
            || (isWater(loc.typ) && (here || occupied || ext.float_at(x, y)))
            || (loc.typ === typ && (loc.flags | 0) === doormask)
            || (kind !== 'open door' && (here || await obstructed(x, y, true)))) return false;
        const wall = (dx, dy) => NH.isok(x + dx, y + dy) && NH.IS_WALL(game.level.at(x + dx, y + dy).typ);
        setSquare(x, y, typ, doormask, typ === NH.HWALL
            || ((typ === NH.DOOR || typ === NH.SDOOR) && (wall(-1, 0) || wall(1, 0)) && !(wall(0, -1) && wall(0, 1))));
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    // Map a rectangle into the hero's memory, as premap_detect() maps a level.
    api.map.reveal = async function reveal(x1, y1, x2, y2) {
        mapSquareOrThrowTypeError(x1, y1);
        mapSquareOrThrowTypeError(x2, y2);
        throwTypeErrorUnless(x1 <= x2 && y1 <= y2, 'bad rect');
        premap_detect([x1, y1, x2, y2]);
        for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
            if (cansee(x, y) || NH.u_at(x, y)) newsym(x, y);
    };
    // Turn rock, floor, a wall or water into floor or water.  The one map
    // operation that can draw from the gameplay PRNG: NetHack's own water
    // handling runs for whoever and whatever is there.
    api.map.setTerrain = async function setTerrain(x, y, kind) {
        const loc = mapSquareOrThrowTypeError(x, y), typ = mapKind(setTerrainKinds, kind);
        if (!EDITABLE_TERRAIN.includes(loc.typ) || loc.typ === typ) return false;
        setSquare(x, y, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== NH.ROOM) await floodSquareWithWaterEffectsPRNG(x, y, typ, t_at(x, y), null);
        else if (NH.u_at(x, y)) await Cmd.pooleffects(false);
        else if (m_at(x, y)) await minliquid(m_at(x, y));
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    api.map.canSee = async function canSee(x, y) {
        mapSquareOrThrowTypeError(x, y);
        if (game.vision_full_recalc) await vision_recalc(0);
        return !!cansee(x, y);
    };
    // A reflection overlay: the target square shows whoever or whatever is on
    // the source square (display only; display.js show_reflection()).
    // do.js goto_level() clears the overlays right after the `level_leave`
    // hooks; ext_host.js restore() rebuilds them from `level.reflectionState`.
    api.map.reflect = async function reflect(sourceX, sourceY, targetX, targetY) {
        mapSquareOrThrowTypeError(sourceX, sourceY);
        mapSquareOrThrowTypeError(targetX, targetY);
        game.ext.reflect[`${targetX},${targetY}`] = [sourceX, sourceY];
        const occupied = show_reflection(targetX, targetY, [sourceX, sourceY]);
        // The overlay was already checked; an empty source needs only the base.
        if (!occupied) native_newsym(targetX, targetY);
        return occupied;
    };
    api.map.permuteRectangles = function permuteRectangles(rectangles, order, options) { return permute_rectangles(rectangles, order, options); };
    api.map.unreflect = async function unreflect(targetX, targetY) {
        mapSquareOrThrowTypeError(targetX, targetY);
        delete game.ext.reflect[`${targetX},${targetY}`];
        native_newsym(targetX, targetY);
        return true;
    };

    api.des = fromEntries(PLAIN_DES_FUNCTIONS.map((name) => [name, (...args) => designCall(name, ...args)]));
    // An object of a module type is created through its `like` native name while
    // `game.ext.making` stamps `obj.mod_id`; `contents` runs while sp_lev's
    // container frame is pushed, then spo_pop_container() closes it.
    api.des.object = async function object(spec) {
        const customType = ext.types.objects[spec?.id];
        const made = await stampingModuleId(customType,
            () => designCall('object', withNativeId(spec, customType && OC_NAME[customType.like])));
        const view = made.obj && objectView(made.obj);
        try { if (typeof spec?.contents === 'function') await spec.contents(view); }
        finally { if (made.isContainer) SPLEV.spo_pop_container(); }
        return view;
    };
    // A module monster resolves by its registered pmnames name; `inventory` runs
    // before spo_end_moninvent() (which calls m_dowear).
    api.des.monster = async function monster(spec) {
        const made = await designCall('monster', withNativeId(spec, monster_named(spec?.id)?.name));
        const view = made.mtmp && monsterView(made.mtmp);
        if (made.hasCustomInvent && typeof spec?.inventory === 'function') {
            try { await spec.inventory(view); }
            finally { await SPLEV.spo_end_moninvent(); }
        }
        return view;
    };
    api.des.trap = async function trap(spec) {
        const building = inBuilder(), at = spec?.coord ?? [spec?.x, spec?.y];
        // maketrap replaces vl even when recreating an identical existing trap.
        const before = !building && !isMapPair(at) && new Map(chain(game.ftrap, 'ntrap').map(t => [t, t.vl]));
        await designCall('trap', spec);
        if (!building) {
            if (!before) newsym(...at);
            else for (const t of chain(game.ftrap, 'ntrap'))
                if (!before.has(t) || before.get(t) !== t.vl) newsym(t.tx, t.ty);
        }
    };
    api.des.map_description = function map_description({ x, y, text, glyph, color }) {
        x += inBuilder() ? game.gx.xstart : 0;
        y += inBuilder() ? game.gy.ystart : 0;
        mapSquareOrThrowTypeError(x, y);
        const key = mapdescKey(x, y);
        if ((game.level.mapdesc ??= {})[key]) throw new Error(`map_description: ${key} exists`);
        game.level.mapdesc[key] = mapDescription(text, color, glyph);
    };

    api.selection = {};
    api.selection.area = function area(x1, y1, x2, y2) {
        // Selection needs the absolute origin but no temporary des coder.
        const restore = beginRuntimeDesign(false);
        try {
            const selection = fillInclusiveOriginRelativeSelection(x1, y1, x2, y2);
            selections.add(selection);
            return selection;
        } finally {
            restore?.();
        }
    };

    // Every group and the api itself refuse names this host lacks.
    api.state = refuseUnknownNames('api.state', api.state);
    api.monster = refuseUnknownNames('api.monster', api.monster);
    api.map = refuseUnknownNames('api.map', api.map);
    api.des = refuseUnknownNames('api.des', api.des);
    api.selection = refuseUnknownNames('api.selection', api.selection);
    return refuseUnknownNames('api', api);
}

export const ext_api = buildApi;

function missingApi(id, path) {
    throw new ext.ExtensionError(`extension ${id}: it uses ${path}, which this host does not provide`);
}

// Catch recognizable references before install; dynamic names still use the API proxies.
function lexApi(src) {
    const token = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|[\w$]+|\+\+|--|\s+|./gy;
    const stack = [], parens = [], out = [];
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
            || /^(return|throw|case|delete|void|typeof|yield|await|in|of|else|do)$/.test(prev)))
            t = /^\/(?:\\[^\r\n]|\[(?:\\.|[^\]\\])*\]|[^/\\[\r\n])+\/[a-z]*/.exec(src.slice(i))?.[0] || t;
        i += t.length;
        if (/^\s|^\/[/*]/.test(t)) continue;
        if (t.length > 1 && !/^\w|^['"]\w+['"]$/.test(t)) t = t.endsWith('${') ? ';' : '0';
        if (t === '{') depth++;
        if (t === '}') depth--;
        if (t === '(') parens.push(/^(if|while|for|with|switch|catch)$/.test(prev));
        prev = t === ')' && parens.pop() ? ';' : t;
        out.push(t);
    }
    return out;
}
export function check_api_uses({ id, files }) {
    const provided = buildApi({ id });
    for (const [path, src] of entries(files)) {
        if (path === 'module.json' || typeof src !== 'string') continue;
        let code = lexApi(src).join(' ').replace(/\s*([.\[\]])\s*/g, '$1')
            .replace(/\[['"](\w+)['"]\]/g, '.$1');
        for (const [, alias, group] of code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*api((?:\.\w+)*)(?!\w)/g))
            code = code.replace(new RegExp(`(?<!\\.)\\b${alias}(?=\\.)`, 'g'), `api${group}`);
        for (const [, list, group] of code.matchAll(/\{([^{}]*)\}\s*=\s*api((?:\.\w+)*)(?!\w)/g))
            code += ' ' + list.split(',').map(item => `api${group}.${item.trim().split(/[:=\s]/)[0]}`).join(' ');
        // Use the same property guards as runtime reads, stopping at API functions.
        for (const [, name] of code.matchAll(/\bapi\.(\w[\w.]*)/g))
            name.split('.').reduce((value, key) => typeof value === 'function' ? value : value[key], provided);
    }
}
