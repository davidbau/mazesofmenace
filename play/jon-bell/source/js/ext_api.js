import { object_material } from './mkobj_erosion_meta.js';
import { frameTextUtf8 } from './frame_utf8.js';
// ext_api.js — the bound `api` surface that extension modules call during
// install(api), build(api), and gameplay hooks (phase2/extensions/API.md).
//
// Spec sections implemented here:
//   - Section 1 ("Execution, State, and Data Views"): api.on, api.state.{get,set},
//     and plain-copy semantic views `object_view` / `monster_view` (registered on
//     `ext_views` so ext_host.js hook dispatchers never leak engine structs).
//   - Section 4 ("Level Construction"): api.des.* (19 operations) and
//     api.selection.area, bridged to sp_lev.js via `levelDesignLuaValue()` and `levelDesignWithCoordinateOrigin()`.
//     Coordinates are origin-relative inside build(api) (a construction coder active)
//     and absolute (0, 0) at runtime (temporary coder with saved level.flags).
//   - Section 5 ("Runtime Queries and Effects"):
//       Core & Inventory: hero, moves, monsters, monsterAt, objects_at, rn2,
//         displayRn2, pline, yn, passage, createObject, setLock, markPrize,
//         consume, step, shove, moveObject, sendObject, hurtle, teleport, transfer
//       Map (api.map.*): getmap, canSee, isLit, reveal, setDescription,
//         setStructure, setTerrain, reflect, unreflect, permuteRectangles
//         (implemented in ext_permute.js)
//       Monster (api.monster.*): current, create, take, stow, transfer,
//         inventory, name, anger, flee, remove (all scoped via `own_monster()`
//         to species declared by the calling module).
//
// Data structures & host bridges:
//   - `OPERATIONS`: flat table keyed by dotted path ("map.getmap" -> api.map.getmap);
//     every handler receives `(mod, ...args)`.  `ext_api(mod)` binds it into a
//     nested Proxy-guarded object per module (throwing ExtensionError on any
//     unprovided property access); `ext_provides(name)` lets ext_host.js
//     statically refuse modules referencing unsupported operations before start.
//   - `selections` (WeakSet): marks opaque l_selection_fillrect handles from
//     api.selection.area so `levelDesignLuaValue()` passes them straight to sp_lev.js.
//   - `game.ext.making`: temporary module type id read by mkobj.js during
//     mksobj() / des.object() so newly created `like` objects receive `obj.mod_id`.
//   - `game.ext.transfer`: `{ at }` landing paired with schedule_goto() so
//     do.js deferred_goto() relocates the hero after level_travel hooks run.
//
// Lifecycle: dynamically imported by ext_host.js ext_load() only when at least
// one module is enabled.  Bound `api` objects stay on `loaded` outside `game`
// (surviving undo/redo unchanged; rebuilt by ext_load() on Livesnap import).
import { game } from './gstate.js';
import { rn2, rn2_on_display_rng } from './rnd.js';
import { pline } from './pline.js';
import { isString, intRange, cloneData, ext_listen, ext_storable, ext_types, ext_obj, ext_mon, ext_level_id, ext_branch, ext_views, ext_float_at, ext_artifact, Is_container, ExtensionError } from './ext_host.js';
import { set_malign, makemon, permonstTemplate, monPmname } from './makemon.js';
import { monflee } from './monmove.js';
import { relobj, mpickobj } from './steal.js';
import { mongone, minliquid } from './mon.js';
import { yn_function, dbase_display_window } from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to, teleds } from './teleport.js';
import { place_monster } from './steed.js';
import { hurtle } from './dothrow.js';
import { In_W_tower_wz as In_W_tower } from './dochug.js';
import { obj_extract_self, place_object, mksobj, weight, bless, curse, unbless, uncurse, add_to_migration, add_to_container } from './mkobj.js';
import { hold_another_object, useup, useupf, update_inventory, freeinv } from './invent.js';
import { christen_monst } from './do_name.js';
import { nameAndDiscoverCreatedModuleArtifact, exist_artifact } from './artifact.js';
import { _artiexist, The, aobjnam } from './objnam.js';
import { obfree } from './shk.js';
import { schedule_goto } from './do.js';
import { pooleffects } from './hack.js';
import { place_lregion, set_levltyp } from './mkmaze.js';
import { _obstructed_stub as obstructed } from './lock.js';
import { liquid_flow_ } from './dig.js';
import { tamedog, migrate_to_level } from './dog.js';
import { dunlevs_in_dungeon, ledger_no, on_level } from './dungeon.js';
import { canspotmon, Hallucination, newsym, native_newsym, show_reflection, display_glyph_number } from './display.js';
import { LOADSYMS } from './symbols.js';
import { colornames } from './coloratt.js';
import { NO_COLOR } from './terminal.js';
import { cansee, Blind, recalc_block_point, vision_recalc } from './vision.js';
import { acurr } from './attrib.js';
import { dist2 } from './hacklib.js';
import { t_at } from './trap.js';
import { premap_detect } from './detect.js';
import { stairway_at } from './stairs.js';
import { levltyp } from './wizcmds.js';
import { isok, IS_DOOR, IS_WALL, ACCESSIBLE, TEMP_LIT, In_endgame, In_sokoban, A_DEX, A_CHA, OBJ_FLOOR, OBJ_FREE,
    STONE, VWALL, HWALL, DBWALL, TREE, SDOOR, POOL, MOAT, IRONBARS, DOOR, CORR, ROOM, STAIRS, LADDER,
    FOUNTAIN, THRONE, SINK, ALTAR, D_NODOOR, D_BROKEN, D_ISOPEN, D_CLOSED, D_LOCKED, D_TRAPPED,
    COLNO, ROWNO, OBJ_INVENT, W_WEP, W_SWAPWEP, W_QUIVER,
    MIGR_RANDOM, MIGR_NOBREAK, MIGR_EXACT_XY, LR_UPTELE, NO_MINVENT, MM_NOMSG, MM_ANGRY, GP_AVOID_MONPOS,
    ACH_SOKO_PRIZE, SYM_PCHAR } from './const.js';
import * as SPLEV from './sp_lev.js';
import { l_selection_fillrect } from './nhlsel.js';
import { LuaTable } from './lua/interp.js';
import { check_mapchr } from './nhlua.js';
import { OC_NAME } from './oc_name_data.js';
import { def_oc_syms_chars } from './drawing.js';
import { MATERIAL_NAMES } from './ext_types.js';
import { permute_rectangles, chain } from './ext_permute.js';

// ── Views: what a module sees of an object or a monster ───────────────────
function semanticObjectView(obj) {
    const type = ext_obj(obj);
    return {
        oid: obj.o_id, id: type?.name ?? OC_NAME[obj.otyp], type: type?.id ?? OC_NAME[obj.otyp],
        quantity: obj.quan, class: def_oc_syms_chars[obj.oclass],
        material: MATERIAL_NAMES[object_material(obj)],
        called: frameTextUtf8(obj.oextra?.oname) ?? null, eroded: obj.oeroded | 0,
        artifact: ext_artifact(obj)?.id ?? null,
        locked: !!obj.olocked, broken: !!obj.obroken,
    };
}

function semanticMonsterView(mon) {
    const mndx = mon.mnum ?? mon.mndx, name = monPmname(mndx, 0);
    return { mid: mon.m_id, name, type: ext_mon(mndx)?.id ?? name, called: frameTextUtf8(mon.mextra?.mgivenname) ?? null,
        x: mon.mx, y: mon.my, peaceful: !!mon.mpeaceful, tame: !!mon.mtame };
}

const require_ok = (ok, msg) => { if (!ok) throw new TypeError(msg); };
// Native text buffers hold one UTF-8 byte per JS character.
const native_text = (text) => Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join('');
const obj_chain = (first) => chain(first, 'nobj');
const mon_chain = (first) => chain(first, 'nmon');
const live_monsters = () => mon_chain(game.fmon).filter((m) => m.mhp > 0);
const liveMonsterBySemanticId = (mid) => live_monsters().find((m) => m.m_id === mid);
// A live monster of one of the calling module's own species.
const ownedModuleMonsterBySemanticId = (mod, mid) => {
    const mon = liveMonsterBySemanticId(mid);
    return ext_mon(mon?.mnum)?.mods.has(mod.id) ? mon : undefined;
};
const can_move_mon = (mon) => mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck;
const on_map = (x, y) => {
    require_ok(Number.isInteger(x) && Number.isInteger(y) && isok(x, y), `(${x}, ${y}) off map`);
    return game.level.at(x, y);
};

// Invert the native special-level character lookup for getmap's supported glyphs.
// Other terrain keeps the wall-or-unknown fallback of nhl_getmap.
const MAPCHR = Object.fromEntries([...' |SHP}TLF+#{.'].map((ch) => [check_mapchr(ch), ch]));
const mapchr = (typ) => MAPCHR[typ] ?? (typ >= HWALL && typ <= DBWALL ? '-' : 'x');
// The flags table of nhl_getmap, by terrain: each name with its bit of the
// square's flags (stairs and ladders report their stairway instead).
const TERRAIN_FLAGS = {
    [DOOR]: { broken: D_BROKEN, isopen: D_ISOPEN, closed: D_CLOSED, locked: D_LOCKED, trapped: D_TRAPPED },
    [ALTAR]: { shrine: 8 }, [THRONE]: { looted: 1 }, [TREE]: { looted: 1, swarm: 2 },
    [FOUNTAIN]: { looted: 1, warned: 2 }, [SINK]: { pudding: 1, dishwasher: 2, ring: 4 },
};

// api.map.setStructure's kinds: the terrain type and door state of each.
const STRUCTURES = { 'vertical wall': [VWALL, 0], 'horizontal wall': [HWALL, 0], 'iron bars': [IRONBARS, 0],
    'secret door': [SDOOR, 0], 'closed door': [DOOR, D_CLOSED], 'locked door': [DOOR, D_LOCKED],
    'open door': [DOOR, D_ISOPEN] };

// api.setLock's states.
const LOCKS = { locked: { olocked: 1, obroken: 0 }, unlocked: { olocked: 0, obroken: 0 }, broken: { olocked: 0, obroken: 1 } };

// The zone of api.hero(): the special part of the dungeon the hero is in.
function hero_zone() {
    const { u } = game;
    return In_endgame(u.uz) ? 'endgame' : on_level(u.uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower(u.ux, u.uy, u.uz) ? 'wizard_tower'
        : In_sokoban(u.uz) && !ext_branch() ? 'sokoban' : null;
}

// Object `oid` in the chain `first` or inside a container of it: { obj,
// within }, `within` being the containers that hold it, outermost first.
function locateObjectBySemanticId(first, oid, within = []) {
    for (const obj of obj_chain(first)) {
        const found = obj.o_id === oid ? { obj, within } : locateObjectBySemanticId(obj.cobj, oid, [...within, obj]);
        if (found) return found;
    }
}
// The same on the current level, wherever the object is: carried, on the
// floor, buried, or with a monster.
const locateObjectAcrossCurrentLevel = (oid) => [game.invent, game.fobj, game.level.buriedobjlist,
    ...live_monsters().map((m) => m.minvent)].reduce((hit, first) => hit ?? locateObjectBySemanticId(first, oid), undefined);
const reweighEnclosingContainers = (within) => { for (let i = within.length - 1; i >= 0; i--) within[i].owt = weight(within[i]); };
// Take a located object out of whatever holds it; recompute enclosing
// containers' weights innermost-first so outer containers see updated `owt`.
function extractObjectAndReweighContainers({ obj, within }) {
    if (obj.where === OBJ_INVENT) freeinv(obj); else obj_extract_self(obj);
    reweighEnclosingContainers(within);
}

// The level a module names: a level id of its branch, or (unless
// `branchOnly`) any level's place, "dungeon:<dnum>:<dlevel>".
function level_named(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex((l) => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: levels.length - at }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    require_ok(level.dlevel >= 1 && level.dlevel <= dunlevs_in_dungeon(level), `no level "${id}"`);
    return level;
}
const map_pair = (at) => Array.isArray(at) && at.length === 2 && at.every(Number.isInteger) && isok(...at);

// A new object as a module names it (`id` is a loaded module's type or a
// NetHack object name): mksobj(otyp, FALSE, FALSE) skips random BUC/enchant/
// box-init rolls, while `game.ext.making` tells mkobj.js to stamp `obj.mod_id`
// onto the new instance before quantity, spe, and BUC overrides are applied.
const BUC = { blessed: bless, cursed: curse, uncursed: async (obj) => { await unbless(obj); await uncurse(obj); } };
const with_making = (type, fn) => {
    game.ext.making = type?.id;
    return fn().finally(() => { delete game.ext.making; });
};
function object_otyp({ id, buc }) {
    const type = ext_types.objects[id], otyp = type ? type.like : SPLEV.find_objtype(id, 0);
    require_ok(otyp && (buc === undefined || BUC[buc]), `bad object "${id}"`);
    return [otyp, type];
}
async function make_object(spec) {
    const { quantity, spe, buc } = spec, [otyp, type] = object_otyp(spec);
    const obj = await with_making(type, () => mksobj(otyp, false, false));
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc) await BUC[buc](obj);
    obj.owt = weight(obj);
    return obj;
}

// "Kept artifact" protocol (API.md Section 5, api.consume & api.createObject):
// api.consume() zeroes every origin bit while keeping `exists: 1` so wishes
// still see the artifact as existing; api.createObject() recognizes `kept_artifact()`
// so the owning module can recreate it later (e.g. egg <-> canary in Quendor).
const CONSUMED_ARTIFACT_ORIGIN_BITS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
const kept_artifact = (record) => !!record?.exists && Object.keys(CONSUMED_ARTIFACT_ORIGIN_BITS).every((bit) => !record[bit]);

// api.passage's lines: at most 76 characters, broken at the last space.
function passage_lines(line) {
    const lines = [];
    while (line.length > 76) {
        const space = line.lastIndexOf(' ', 76), end = space < 0 ? 76 : space;
        lines.push(line.slice(0, end));
        line = line.slice(space < 0 ? end : end + 1);
    }
    return [...lines, line];
}

Object.assign(ext_views, { monster: semanticMonsterView, object: semanticObjectView });

// ── Level construction (api.des.*, api.selection.*) ───────────────────────
// A module's JavaScript arguments as the special-level functions take them
// from Lua: arrays and plain records become Lua tables; a selection made by
// api.selection.area is the engine's own and passes as it is.
const selections = new WeakSet();
function levelDesignLuaValue(value) {
    if (typeof value === 'string') return native_text(value);
    if (value === null || typeof value !== 'object' || selections.has(value)) return value;
    const table = new LuaTable();
    for (const [key, member] of Object.entries(value))
        if (member !== undefined) table.set(Array.isArray(value) ? Number(key) + 1 : key, levelDesignLuaValue(member));
    return table;
}

// Run sp_lev.c's lspo_<name>.  Inside build(api) the level coder that
// load_special() made is active and coordinates are relative to the map's
// origin.  At any other time the call gets a coder of its own with origin
// (0, 0), which must leave the live level's flags as they were.
// Temporary runtime coders do not turn nested callbacks into build(api).
let runtimeCoder = null;
const inBuilder = () => !!game.gc.coder && game.gc.coder !== runtimeCoder;
const designOrigin = () => [game.gx.xstart, game.gx.xsize, game.gy.ystart, game.gy.ysize];
function setDesignOrigin([xstart, xsize, ystart, ysize]) {
    Object.assign(game.gx, { xstart, xsize });
    Object.assign(game.gy, { ystart, ysize });
}
async function levelDesignWithCoordinateOrigin(name, ...args) {
    const constructionOriginIsActive = inBuilder(), coder = game.gc.coder;
    const flags = { ...game.level.flags }, map = game.splev_map, origin = coder && designOrigin();
    if (!constructionOriginIsActive) {
        // A runtime region callback may already have a temporary coder/croom.
        game.gc.coder = null;
        SPLEV.create_des_coder();
        Object.assign(game.level.flags, flags);
        runtimeCoder = game.gc.coder;
        setDesignOrigin([0, COLNO, 0, ROWNO]);
    }
    try {
        const result = await SPLEV[`lspo_${name}`](...args.map(levelDesignLuaValue));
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
        if (!constructionOriginIsActive) {
            game.splev_map = map;
            game.gc.coder = runtimeCoder = coder;
            if (origin) setDesignOrigin(origin);
        }
    }
}

// The module species with the id `id`; and a spec that names a module type,
// as sp_lev knows that type.
const monster_named = (id) => Object.values(ext_types.monsters).find((type) => type.id === id);
const native_spec = (spec, name) => (name === undefined ? spec : { ...spec, id: name });

const DES_PLAIN = 'door engraving exclusion feature ladder level_flags level_init levregion map non_diggable non_passwall region stair teleport_region terrain'.split(' ');

// A map description as a level keeps it: { text, glyph?, color? }, or a throw.
function ext_description(text, color, glyph) {
    require_ok(isString(/^[^\0\r\n]{1,160}$/)(text), 'bad text');
    require_ok(glyph == null || (typeof glyph === 'string' && (/^[!-~]$/.test(glyph)
        || LOADSYMS.some((s) => s.range === SYM_PCHAR && s.name === glyph))), 'bad glyph');
    require_ok(color == null || (typeof color === 'string'
        && colornames.some((c) => c.name === color && c.color !== NO_COLOR)), 'bad color');
    return { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
}

const withOwnedModuleMonster = (fn) => (mod, mid, ...args) => { const mon = ownedModuleMonsterBySemanticId(mod, mid); return mon ? fn(mon, ...args) : false; };
// Async operations must also return a Promise when the monster is absent.
const withOwnedModuleMonsterAsync = (fn) => {
    const scoped = withOwnedModuleMonster(fn);
    return async (...args) => scoped(...args);
};
const set_square = (x, y, typ, flags, horizontal) => {
    set_levltyp(x, y, typ);
    Object.assign(game.level.at(x, y), { flags, horizontal });
    recalc_block_point(x, y);
};

const OPERATIONS = {
    on: ext_listen,
    'state.get': (mod, key) => {
        const state = game.ext.state[mod.id];
        return Object.hasOwn(state, key) ? cloneData(state[key]) : undefined;
    },
    'state.set': (mod, key, value) => { game.ext.state[mod.id][key] = ext_storable(key, value); },
    moves: () => game.moves,
    rn2: (_, n) => rn2(n),
    displayRn2: (_, n) => rn2_on_display_rng(n),
    pline: (_, text) => pline('%s', native_text(text)),
    yn: (_, q) => yn_function(native_text(q), 'yn', 'n', false),
    hero: (_, oid) => {
        const { u } = game;
        const view = {
            x: u.ux, y: u.uy, blind: Blind(), hallucinating: Hallucination(),
            dex: acurr(u, A_DEX), cha: acurr(u, A_CHA), female: !!game.flags.female, role: game.urole.name.m,
            inventory: obj_chain(game.invent).map(obj => ({ ...semanticObjectView(obj), lit: !!obj.lamplit })),
            amulet: !!u.uhave?.amulet, dungeon: game.dungeons[u.uz.dnum].dname, level: ext_level_id(),
            place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`, zone: hero_zone(),
        };
        if (oid != null) view.carries = !!locateObjectBySemanticId(game.invent, oid);
        return view;
    },
    monsters: () => live_monsters().filter(canspotmon).map(semanticMonsterView),
    monsterAt: (_, x, y) => {
        const mon = isok(x, y) && m_at(x, y);
        return mon ? semanticMonsterView(mon) : null;
    },
    // Floor objects oldest-placed first (game.fobj is prepended newest-first).
    objects_at: (_, x, y) => obj_chain(game.fobj)
        .filter((obj) => obj.ox === x && obj.oy === y).map(semanticObjectView).reverse(),
    'monster.current': (mod, mid) => {
        const mon = ownedModuleMonsterBySemanticId(mod, mid);
        return mon ? { ...semanticMonsterView(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    },
    // One step toward (x, y) (API.md Section 5, api.step, 0 RNG): scan neighbors
    // in exact row-major order (dy outer, dx inner), breaking ties in favor of
    // the earlier neighbor (`< bestDist`), forbidding diagonal doorway moves,
    // and leaving `mtrack` / traps / liquids untouched.
    step: async (_, mid, x, y) => {
        const mon = liveMonsterBySemanticId(mid);
        if (!can_move_mon(mon)) return false;
        let best = null, bestDist = dist2(mon.mx, mon.my, x, y);
        const isDoor = (px, py) => IS_DOOR(game.level.at(px, py).typ);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = mon.mx + dx, ny = mon.my + dy;
            if (!isok(nx, ny) || !goodpos(nx, ny, mon, 0)) continue;
            if (dx && dy && (isDoor(mon.mx, mon.my) || isDoor(nx, ny))) continue;
            const d = dist2(nx, ny, x, y);
            if (d < bestDist) { best = [nx, ny]; bestDist = d; }
        }
        if (!best) return false;
        const old = [mon.mx, mon.my];
        place_monster(mon, ...best);
        newsym(...old);
        newsym(...best);
        return true;
    },
    shove: async (_, mid, x, y) => {
        const mon = liveMonsterBySemanticId(mid), { u } = game;
        if (!can_move_mon(mon) || (x === u.ux && y === u.uy) || (x === mon.mx && y === mon.my)
            || !map_pair([x, y]) || !goodpos(x, y, mon, 0)) return false;
        await rloc_to(mon, x, y);
        return true;
    },
    moveObject: async (_, oid, x, y) => {
        const obj = obj_chain(game.fobj).find((o) => o.o_id === oid);
        if (!obj || obj.where !== OBJ_FLOOR || OC_NAME[obj.otyp] === 'boulder' || obj === game.uball || obj === game.uchain
            || !map_pair([x, y]) || !ACCESSIBLE(game.level.at(x, y).typ)) return false;
        const old = [obj.ox, obj.oy];
        obj_extract_self(obj);
        place_object(obj, x, y);
        newsym(...old);
        newsym(x, y);
        return true;
    },
    hurtle: (_, dx, dy, dist) => hurtle(dx, dy, dist, false),
    // To (x, y); or, with no square, to where an arrival from below would land.
    // place_lregion() writes its chosen spot into u.ux/u.uy, so we restore
    // `from` before teleds() so teleds() redraws the old square and handles
    // trap/ball/vision teardown cleanly (API.md Section 5, api.teleport).
    teleport: async (_, x, y) => {
        const { u } = game;
        if (x === undefined && y === undefined) {
            const from = [u.ux, u.uy], r = game.updest ?? {};
            const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, LR_UPTELE, null);
            [x, y] = [u.ux, u.uy];
            [u.ux, u.uy] = from;
            if (!placed) return false;
        } else {
            const typ = on_map(x, y).typ;
            if ((!ACCESSIBLE(typ) && !((typ === POOL || typ === MOAT) && ext_float_at(x, y))) || m_at(x, y)) return false;
        }
        await teleds(x, y, 0);
        return true;
    },
    // The hero goes to another level at the end of the command, as a level
    // teleport takes him; deferred_goto() (do.js) lands him on `at`.
    transfer: async (mod, levelId, message, at) => {
        const level = level_named(mod, levelId);
        require_ok(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || map_pair(at)), 'bad transfer');
        if (game.ext.transfer) return false;
        game.ext.transfer = { at: at ?? null };
        schedule_goto(level, 0, null, message ? native_text(message) : null);
        return true;
    },
    passage: (_, text) => {
        require_ok(isString(/^[ -~\n]{0,65536}$/)(text), 'bad passage');
        return dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(passage_lines));
    },

    createObject: async (_, spec, x, y) => {
        if (x !== undefined) on_map(x, y);
        const artifact = ext_types.artifacts[spec.artifact];
        require_ok(spec.artifact === undefined || artifact?.object.id === spec.id, `bad artifact "${spec.artifact}"`);
        // API.md Section 5: allocate via mksobj() BEFORE checking exist_artifact
        // so o_id still advances when an already-existing artifact returns null.
        let obj = await make_object(spec);
        if (artifact) {
            const existence = _artiexist();
            if (exist_artifact(obj.otyp, artifact.name, obj.mod_id) && !kept_artifact(existence[artifact.index])) {
                await obfree(obj, null);
                return null;
            }
            // Clear a kept-artifact entry so oname() accepts and stamps ONAME_LEVEL_DEF.
            delete existence[artifact.index];
            await nameAndDiscoverCreatedModuleArtifact(obj, artifact);
        }
        if (x !== undefined) {
            place_object(obj, x, y);
            newsym(x, y);
            return semanticObjectView(obj);
        }
        obj = await hold_another_object(obj, 'Oops!  %s out of your grasp!', The(aobjnam(obj, 'slip')), null);
        return obj?.where === OBJ_INVENT ? semanticObjectView(obj) : null;
    },
    // Use up one of an object the hero carries unworn (wielded/quivered items
    // are unwielded by useup()), or on this level's floor, or inside a container
    // in either place.  A consumed module artifact becomes "kept" (CONSUMED_ARTIFACT_ORIGIN_BITS).
    consume: async (_, oid) => {
        const held = locateObjectBySemanticId(game.invent, oid), found = held ?? locateObjectBySemanticId(game.fobj, oid);
        if (!found) return false;
        const { obj, within } = found, artifact = ext_artifact(obj);
        if (within.length) {
            if (obj.quan > 1) obj.owt = weight(Object.assign(obj, { quan: obj.quan - 1 }));
            else obj_extract_self(obj);
            reweighEnclosingContainers(within);
            if (obj.where === OBJ_FREE) await obfree(obj, null);
            if (held) update_inventory();
        } else if (!held) await useupf(obj, 1);
        else if (obj.owornmask & ~(W_WEP | W_SWAPWEP | W_QUIVER)) return false;
        else await useup(obj);
        if (artifact) Object.assign(_artiexist()[artifact.index], CONSUMED_ARTIFACT_ORIGIN_BITS);
        return true;
    },
    setLock: async (mod, oid, lock, known) => {
        require_ok(typeof lock === 'string' && Object.hasOwn(LOCKS, lock) && [undefined, null, true, false].includes(known), `bad lock "${lock}"`);
        const obj = locateObjectAcrossCurrentLevel(oid)?.obj, type = ext_obj(obj);
        if (!type?.box || !type.mods.has(mod.id)) return false;
        Object.assign(obj, LOCKS[lock], known != null && { lknown: known ? 1 : 0 });
        if (obj.where === OBJ_INVENT) update_inventory();
        else if (obj.where === OBJ_FLOOR) newsym(obj.ox, obj.oy);
        return true;
    },
    // The branch's prize, as Sokoban's bag or amulet is: one a game.
    markPrize: (mod, oid) => {
        const obj = locateObjectAcrossCurrentLevel(oid)?.obj, prize = (game.context.achieveo ??= {});
        if (!obj || ext_branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(ACH_SOKO_PRIZE)) return false;
        Object.assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
        obj.nomerge = 1;
        return true;
    },
    // Send a floor object, loose or in a container, to another level of the
    // branch, as a trap door sends what falls through it.
    sendObject: async (mod, oid, levelId) => {
        const level = level_named(mod, levelId, true), found = locateObjectBySemanticId(game.fobj, oid);
        if (!found || on_level(level, game.u.uz)) return false;
        const { ox, oy } = found.within[0] ?? found.obj;
        extractObjectAndReweighContainers(found);
        add_to_migration(found.obj);
        Object.assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: MIGR_RANDOM | MIGR_NOBREAK });
        newsym(ox, oy);
        return true;
    },

    // Validate owned type, coordinates, and inventory specs before goodpos()
    // so blocked squares return null with 0 RNG; tamedog() runs before inventory.
    'monster.create': async (mod, { id, peaceful, tame, inventory = [] }, x, y) => {
        const mndx = monster_named(id)?.mndx;
        require_ok(ext_mon(mndx)?.mods.has(mod.id), `bad monster ${id}`);
        on_map(x, y);
        require_ok(Array.isArray(inventory), 'bad monster inventory');
        for (const spec of inventory) object_otyp(spec);
        if (!goodpos(x, y, { data: permonstTemplate(mndx), mnum: mndx, m_id: 0, wormno: 0, mx: 0, my: 0, minvent: null },
            GP_AVOID_MONPOS)) return null;
        const mon = await makemon(mndx, x, y, NO_MINVENT | MM_NOMSG | (peaceful === false ? MM_ANGRY : 0));
        if (!mon) return null;
        if (tame === true) {
            if (!await tamedog(mon, null, false)) { await mongone(mon); return null; }
        } else if (peaceful === true) {
            mon.mpeaceful = 1;
            set_malign(mon);
        }
        for (const spec of inventory) await mpickobj(mon, await make_object(spec));
        return semanticMonsterView(mon);
    },
    // The monster takes an object from the hero's pack or this level's floor,
    // or out of a container in either place.
    'monster.take': withOwnedModuleMonsterAsync(async (mon, oid) => {
        const found = locateObjectBySemanticId(game.invent, oid) ?? locateObjectBySemanticId(game.fobj, oid);
        if (!found || found.obj.owornmask) return false;
        const { ox, oy, where } = found.obj;
        extractObjectAndReweighContainers(found);
        await mpickobj(mon, found.obj);
        if (where === OBJ_FLOOR) newsym(ox, oy);
        return true;
    }),
    'monster.stow': withOwnedModuleMonsterAsync(async (mon, oid, containerOid) => {
        const pack = obj_chain(mon.minvent);
        const obj = pack.find((o) => o.o_id === oid), box = pack.find((o) => o.o_id === containerOid);
        if (!obj || !box || obj === box || obj.owornmask || !Is_container(box) || OC_NAME[box.otyp] === 'bag of tricks'
            || ext_obj(box)?.holds === false) return false;
        obj_extract_self(obj);
        await add_to_container(box, obj);
        box.owt = weight(box);
        newsym(mon.mx, mon.my);
        return true;
    }),
    // Send the monster to (x, y) of another level via migrate_to_level(); if it
    // is already in migrating_mons, redirect its destination and exact landing
    // slot (mtrack[0].x = MIGR_EXACT_XY, mtrack[1] = { x, y }) in place.
    'monster.transfer': async (mod, mid, levelId, x, y) => {
        const level = level_named(mod, levelId), mon = ownedModuleMonsterBySemanticId(mod, mid);
        const migrating = mon_chain(game.migrating_mons).find((m) => m.m_id === mid && ext_mon(m.mnum)?.mods.has(mod.id));
        if (!map_pair([x, y]) || !(mon ?? migrating)) return false;
        if (mon) await migrate_to_level(mon, ledger_no(level), MIGR_EXACT_XY, { x, y });
        else Object.assign(migrating, { mux: level.dnum, muy: level.dlevel,
            mtrack: [{ x: MIGR_EXACT_XY, y: migrating.mtrack[0].y }, { x, y }, ...migrating.mtrack.slice(2)] });
        return true;
    },
    'monster.inventory': (mod, mid) => obj_chain(ownedModuleMonsterBySemanticId(mod, mid)?.minvent).map(semanticObjectView),
    'monster.name': withOwnedModuleMonsterAsync((mon, text) => {
        if (!text) return false;
        christen_monst(mon, String.fromCharCode(...new TextEncoder().encode(text).slice(0, 63)));
        newsym(mon.mx, mon.my);
        return true;
    }),
    'monster.anger': withOwnedModuleMonsterAsync((mon) => {
        if (!mon.mpeaceful || mon.mtame) return false;
        mon.mpeaceful = 0;
        set_malign(mon);
        return true;
    }),
    'monster.flee': withOwnedModuleMonsterAsync(async (mon, turns) => {
        if (!intRange(turns, 1, 127)) return false;
        await monflee(mon, turns, true, false);
        return true;
    }),
    'monster.remove': withOwnedModuleMonsterAsync(async (mon, drop) => {
        if (drop === true) await relobj(mon, 1, false);
        await mongone(mon);
        return true;
    }),

    'map.getmap': (_, x, y) => {
        const loc = on_map(x, y), typ = loc.typ, bits = loc.flags | 0, flags = {};
        for (const [k, bit] of Object.entries(TERRAIN_FLAGS[typ] ?? {})) flags[k] = !!(bits & bit);
        if (typ === DOOR) flags.nodoor = bits === D_NODOOR;
        const stair = (typ === STAIRS || typ === LADDER) && stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
        return { glyph: display_glyph_number(loc.remembered_glyph ?? { cls: 'unexplored' }, loc), typ, typ_name: levltyp[typ], mapchr: mapchr(typ), seenv: loc.seenv | 0,
            horizontal: !!loc.horizontal, lit: !!loc.lit, waslit: !!loc.waslit, roomno: loc.roomno | 0,
            edge: !!loc.edge, candig: !!loc.candig, has_trap: !!t_at(x, y), flags };
    },
    'map.isLit': (_, x, y) => !!on_map(x, y).lit || !!(game.viz_array[y][x] & TEMP_LIT),
    // Set, replace, or clear (text === null) the farlook/landmark map_description
    // at absolute (x, y) in `game.level.mapdesc["x,y"]`, then redraw via newsym (0 RNG).
    // Consumers: js/display.js show_glyph_cell()/map_landmark() (glyph/color override),
    // js/cmd.js _do_look_lookat() (farlook `;` reads level.mapdesc["x,y"]?.text unless
    // target.kind is in NOT_MAP_SYMBOLS), and js/ext_permute.js (hides mapdesc during
    // slide animation, shifts keys on commit).
    'map.setDescription': async (_, x, y, text, color, glyph) => {
        on_map(x, y);
        require_ok(text !== null || (color == null && glyph == null), 'bad clear');
        const all = (game.level.mapdesc ??= {}), key = `${x},${y}`;
        const next = text === null ? undefined : ext_description(text, color, glyph);
        if (['text', 'glyph', 'color'].every((field) => all[key]?.[field] === next?.[field])) return false;
        if (next) all[key] = next; else delete all[key];
        newsym(x, y);
        return true;
    },
    // Rebuild a square as a wall, bars or a door (API.md Section 5, setStructure).
    // Refusal order: (1) non-convertible terrain, (2) water holding hero/monster/
    // object/floatState, (3) already matching typ+doormask, (4) non-open-door
    // with hero or obstructed(x, y, true).  0 RNG.
    'map.setStructure': async (_, x, y, kind) => {
        const loc = on_map(x, y), { u } = game;
        require_ok(typeof kind === 'string' && Object.hasOwn(STRUCTURES, kind), `bad kind "${kind}"`);
        const [typ, doormask] = STRUCTURES[kind], occupied = !!m_at(x, y) || !!game.level.levelObjects[x]?.[y];
        const here = x === u.ux && y === u.uy, water = loc.typ === POOL || loc.typ === MOAT;
        if (![STONE, VWALL, HWALL, SDOOR, DOOR, IRONBARS, ROOM, CORR, POOL, MOAT].includes(loc.typ)
            || (water && (here || occupied || ext_float_at(x, y)))
            || (loc.typ === typ && (loc.flags | 0) === doormask)
            || (kind !== 'open door' && (here || await obstructed(x, y, true)))) return false;
        const wall = (dx, dy) => isok(x + dx, y + dy) && IS_WALL(game.level.at(x + dx, y + dy).typ);
        set_square(x, y, typ, doormask, typ === HWALL
            || ((typ === DOOR || typ === SDOOR) && (wall(-1, 0) || wall(1, 0)) && !(wall(0, -1) && wall(0, 1))));
        vision_recalc(0);
        newsym(x, y);
        return true;
    },
    // Map a rectangle into the hero's memory, as premap_detect() maps a level.
    'map.reveal': async (_, x1, y1, x2, y2) => {
        on_map(x1, y1);
        on_map(x2, y2);
        require_ok(x1 <= x2 && y1 <= y2, 'bad rect');
        premap_detect([x1, y1, x2, y2]);
        for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
            if (cansee(x, y) || (x === game.u.ux && y === game.u.uy)) newsym(x, y);
    },
    // Turn rock, floor, a wall or water into floor or water, with NetHack's
    // own consequences for whoever and whatever is there.
    'map.setTerrain': async (_, x, y, kind) => {
        const loc = on_map(x, y), typ = typeof kind === 'string' ? { floor: ROOM, pool: POOL, moat: MOAT }[kind] : undefined;
        require_ok(Number.isInteger(typ), `bad kind "${kind}"`);
        if (![STONE, ROOM, CORR, POOL, MOAT, VWALL, HWALL].includes(loc.typ) || loc.typ === typ) return false;
        set_square(x, y, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== ROOM) await liquid_flow_(x, y, typ, t_at(x, y), null);
        else if (x === game.u.ux && y === game.u.uy) await pooleffects(false);
        else if (m_at(x, y)) await minliquid(m_at(x, y));
        vision_recalc(0);
        newsym(x, y);
        return true;
    },
    'map.canSee': async (_, x, y) => {
        on_map(x, y);
        if (game.vision_full_recalc) vision_recalc(0);
        return !!cansee(x, y);
    },
    // A reflection overlay: the target square shows whoever or whatever is on
    // the source square (display only; display.js show_reflection/newsym/_flush_screen_repaint).
    // Cleared on level leave in js/do.js goto_level() right after `level_leave` hooks,
    // and rebuilt from `level.reflectionState` on Livesnap import by ext_host.js ext_restore().
    'map.reflect': async (_, sx, sy, tx, ty) => {
        on_map(sx, sy);
        on_map(tx, ty);
        game.ext.reflect[`${tx},${ty}`] = [sx, sy];
        const occupied = show_reflection(tx, ty, [sx, sy]);
        // The overlay was already checked; an empty source needs only the base.
        if (!occupied) native_newsym(tx, ty);
        return occupied;
    },
    'map.permuteRectangles': (_, ...args) => permute_rectangles(...args),
    'map.unreflect': async (_, tx, ty) => {
        on_map(tx, ty);
        delete game.ext.reflect[`${tx},${ty}`];
        native_newsym(tx, ty);
        return true;
    },

    ...Object.fromEntries(DES_PLAIN.map((name) => [`des.${name}`, (_, ...args) => levelDesignWithCoordinateOrigin(name, ...args)])),
    'selection.area': (_, ...corners) => {
        const runtime = !inBuilder(), coder = game.gc.coder, origin = designOrigin();
        // Selection arguments are evaluated before the runtime des scope begins.
        if (runtime) {
            game.gc.coder = null;
            setDesignOrigin([0, COLNO, 0, ROWNO]);
        }
        try {
            const selection = l_selection_fillrect(...corners);
            selections.add(selection);
            return selection;
        } finally {
            if (runtime) {
                game.gc.coder = coder;
                setDesignOrigin(origin);
            }
        }
    },
    // An object of a module type is created through its `like` native name while
    // `game.ext.making` stamps `obj.mod_id`; `contents` runs while sp_lev's
    // container frame is pushed, then spo_pop_container() closes it.
    'des.object': async (_, spec) => {
        const type = ext_types.objects[spec?.id];
        const made = await with_making(type, () => levelDesignWithCoordinateOrigin('object', native_spec(spec, type && OC_NAME[type.like])));
        const view = made.obj && semanticObjectView(made.obj);
        try { if (typeof spec?.contents === 'function') await spec.contents(view); }
        finally { if (made.isContainer) SPLEV.spo_pop_container(); }
        return view;
    },
    // A module monster resolves by its registered pmnames name; `inventory` runs
    // before spo_end_moninvent() (which calls m_dowear).
    'des.monster': async (_, spec) => {
        const made = await levelDesignWithCoordinateOrigin('monster', native_spec(spec, monster_named(spec?.id)?.name));
        const view = made.mtmp && semanticMonsterView(made.mtmp);
        if (made.hasCustomInvent && typeof spec?.inventory === 'function') {
            try { await spec.inventory(view); }
            finally { await SPLEV.spo_end_moninvent(); }
        }
        return view;
    },
    'des.trap': async (_, spec) => {
        const building = inBuilder(), at = spec?.coord ?? [spec?.x, spec?.y];
        // maketrap replaces vl even when recreating an identical existing trap.
        const before = !building && !map_pair(at) && new Map(chain(game.ftrap, 'ntrap').map(t => [t, t.vl]));
        await levelDesignWithCoordinateOrigin('trap', spec);
        if (!building) {
            if (!before) newsym(...at);
            else for (const t of chain(game.ftrap, 'ntrap'))
                if (!before.has(t) || before.get(t) !== t.vl) newsym(t.tx, t.ty);
        }
    },
    'des.map_description': (_, { x, y, text, glyph, color }) => {
        const ax = x + (inBuilder() ? game.gx.xstart : 0), ay = y + (inBuilder() ? game.gy.ystart : 0);
        on_map(ax, ay);
        const key = `${ax},${ay}`;
        if ((game.level.mapdesc ??= {})[key]) throw new Error(`map_description: ${key} exists`);
        game.level.mapdesc[key] = ext_description(text, color, glyph);
    },
};

// Whether `name` is an operation, or a group of operations (api.map).
export const ext_provides = (name) => Object.keys(OPERATIONS).some((known) => known === name || known.startsWith(`${name}.`));

// Wrap `api` and each sub-namespace in a Proxy so accessing an unprovided
// operation (even through an alias or destructuring) throws ExtensionError.
export function ext_api(mod) {
    const modId = mod.id;
    const guard = (target, prefix) => new Proxy(target, {
        get(obj, prop) {
            if (Object.hasOwn(obj, prop)) return obj[prop];
            if (typeof prop === 'string' && prop !== 'then')
                throw new ExtensionError(`extension ${modId}: it uses ${prefix}.${prop}, which this host does not provide`);
        },
    });
    const api = {};
    for (const [name, operation] of Object.entries(OPERATIONS)) {
        const [group, key] = name.split('.');
        const target = key ? (api[group] ??= guard({}, `api.${group}`)) : api;
        target[key ?? group] = operation.bind(null, mod);
    }
    return guard(api, 'api');
}
