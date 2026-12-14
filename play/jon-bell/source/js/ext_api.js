// The extension API has one dispatch table, OPERATIONS. ext_provides checks
// names during module loading. ext_api turns the same dotted names into
// namespaces and binds the calling module as the first argument. This lets
// handlers select the right state map, listener list and ownership checks
// even when the module passes a method around on its own.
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
import { mongone, minliquid } from './mon.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to, teleds } from './teleport.js';
import { place_monster } from './steed.js';
import { In_W_tower_wz as In_W_tower } from './dochug.js';
import * as Obj from './mkobj.js';
import * as Invent from './invent.js';
import { christen_monst, oname } from './do_name.js';
import { discover_artifact, exist_artifact } from './artifact.js';
import { _artiexist, The, aobjnam } from './objnam.js';
import { obfree } from './shk.js';
import { place_lregion, set_levltyp } from './mkmaze.js';
import { _obstructed_stub as obstructed } from './lock.js';
import { liquid_flow_ } from './dig.js';
import * as Dog from './dog.js';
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
import { LuaTable } from './lua/interp.js';
import { check_mapchr } from './nhlua.js';
import { OC_NAME } from './oc_name_data.js';
import { def_oc_syms_chars } from './drawing.js';
import { MATERIAL_NAMES, monster_named } from './ext_types.js';
import { permute_rectangles, chain } from './ext_permute.js';

// ── Views: what a module sees of an object or a monster ───────────────────
function object_view(obj) {
    const type = ext.obj(obj);
    return {
        oid: obj.o_id, id: type?.name ?? OC_NAME[obj.otyp], type: type?.id ?? OC_NAME[obj.otyp],
        quantity: obj.quan, class: def_oc_syms_chars[obj.oclass],
        material: MATERIAL_NAMES[ext.material(obj)],
        called: frameTextUtf8(obj.oextra?.oname) ?? null, eroded: obj.oeroded | 0,
        artifact: ext.artifact(obj)?.id ?? null,
        locked: !!obj.olocked, broken: !!obj.obroken,
    };
}

function monster_view(mon) {
    const mndx = mon.mnum ?? mon.mndx, name = Makemon.monPmname(mndx, 0);
    return { mid: mon.m_id, name, type: ext.mon(mndx)?.id ?? name, called: frameTextUtf8(mon.mextra?.mgivenname) ?? null,
        x: mon.mx, y: mon.my, peaceful: !!mon.mpeaceful, tame: !!mon.mtame };
}

const check = (ok, msg) => { if (!ok) throw new TypeError(msg); };
// Native text buffers hold one UTF-8 byte per JS character.
// One extra UTF-16 unit keeps a surrogate pair at the byte limit intact.
const native_text = (text, limit = Infinity) => Array.from(
    new TextEncoder().encode(typeof text === 'string' ? text.slice(0, limit + 1) : text).subarray(0, limit),
    byte => String.fromCharCode(byte)
).join('');
const obj_chain = (first) => chain(first, 'nobj');
const live_monsters = () => chain(game.fmon, 'nmon').filter((m) => m.mhp > 0);
const live_monster = (mid) => live_monsters().find((m) => m.m_id === mid);
// A live monster of one of the calling module's own species.
const owned_monster = (mod, mid) => {
    const mon = live_monster(mid);
    return ext.mon(mon?.mnum)?.mods.has(mod.id) ? mon : undefined;
};
const can_move_mon = (mon) => mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck;
const on_map = (x, y) => {
    check(map_pair([x, y]), `(${x}, ${y}) off map`);
    return game.level.at(x, y);
};

// Invert the native special-level character lookup for getmap's supported glyphs.
// Other terrain keeps the wall-or-unknown fallback of nhl_getmap.
const MAPCHR = Object.fromEntries([...' |SHP}TLF+#{.'].map((ch) => [check_mapchr(ch), ch]));
const mapchr = (typ) => MAPCHR[typ] ?? (typ >= NH.HWALL && typ <= NH.DBWALL ? '-' : 'x');
// The flags table of nhl_getmap, by terrain: each name with its bit of the
// square's flags (stairs and ladders report their stairway instead).
const TERRAIN_FLAGS = {
    [NH.DOOR]: { broken: NH.D_BROKEN, isopen: NH.D_ISOPEN, closed: NH.D_CLOSED, locked: NH.D_LOCKED, trapped: NH.D_TRAPPED },
    [NH.ALTAR]: { shrine: 8 }, [NH.THRONE]: { looted: 1 }, [NH.TREE]: { looted: 1, swarm: 2 },
    [NH.FOUNTAIN]: { looted: 1, warned: 2 }, [NH.SINK]: { pudding: 1, dishwasher: 2, ring: 4 },
};

// Terrain edits accept these tiles. Structures may also replace doors and bars.
const EDITABLE_TERRAIN = [NH.STONE, NH.ROOM, NH.CORR, NH.POOL, NH.MOAT, NH.VWALL, NH.HWALL];
const water = typ => typ === NH.POOL || typ === NH.MOAT;
const TERRAIN = { floor: NH.ROOM, pool: NH.POOL, moat: NH.MOAT };
function map_kind(table, kind) {
    check(typeof kind === 'string' && Object.hasOwn(table, kind), `bad kind "${kind}"`);
    return table[kind];
}

// api.map.setStructure's kinds: the terrain type and door state of each.
const STRUCTURES = { 'vertical wall': [NH.VWALL, 0], 'horizontal wall': [NH.HWALL, 0], 'iron bars': [NH.IRONBARS, 0],
    'secret door': [NH.SDOOR, 0], 'closed door': [NH.DOOR, NH.D_CLOSED], 'locked door': [NH.DOOR, NH.D_LOCKED],
    'open door': [NH.DOOR, NH.D_ISOPEN] };

// api.setLock's states.
const LOCKS = ['locked', 'unlocked', 'broken'];

// The zone of api.hero(): the special part of the dungeon the hero is in.
function hero_zone() {
    const { ux, uy, uz } = game.u;
    return NH.In_endgame(uz) ? 'endgame' : on_level(uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower(ux, uy, uz) ? 'wizard_tower'
        : NH.In_sokoban(uz) && !ext.branch() ? 'sokoban' : null;
}

// Object `oid` in the chain `first` or inside a container of it: { obj,
// within }, `within` being the containers that hold it, outermost first.
function find_nested(first, oid, within = []) {
    for (const obj of obj_chain(first)) {
        if (obj.o_id === oid) return { obj, within };
        const found = find_nested(obj.cobj, oid, [...within, obj]);
        if (found) return found;
    }
}
// The same on the current level, wherever the object is: carried, on the
// floor, buried, or with a monster.
const level_object = (oid) => [game.invent, game.fobj, game.level.buriedobjlist,
    ...live_monsters().map((m) => m.minvent)].reduce((hit, first) => hit ?? find_nested(first, oid), undefined);
function reweigh_containers(within) {
    for (const box of within.toReversed()) box.owt = Obj.weight(box);
}
// Take a located object out of whatever holds it; recompute enclosing
// containers' weights innermost-first so outer containers see updated `owt`.
function extract_object({ obj, within }) {
    if (obj.where === NH.OBJ_INVENT) Invent.freeinv(obj); else Obj.obj_extract_self(obj);
    reweigh_containers(within);
}

// The level a module names: a level id of its branch, or (unless
// `branchOnly`) any level's place, "dungeon:<dnum>:<dlevel>".
function level_named(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex((l) => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: levels.length - at }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    check(level.dlevel >= 1 && level.dlevel <= dunlevs_in_dungeon(level), `no level "${id}"`);
    return level;
}
const map_pair = (at) => Array.isArray(at) && at.length === 2 && at.every(Number.isInteger) && NH.isok(...at);

// A new object as a module names it (`id` is a loaded module's type or a
// NetHack object name): mksobj(otyp, FALSE, FALSE) skips random BUC/enchant/
// box-init rolls, while `game.ext.making` tells mkobj.js to stamp `obj.mod_id`
// onto the new instance before quantity, spe, and BUC overrides are applied.
const BUC = { blessed: Obj.bless, cursed: Obj.curse, async uncursed(obj) { await Obj.unbless(obj); await Obj.uncurse(obj); } };
const with_making = (type, fn) => {
    game.ext.making = type?.id;
    return fn().finally(() => { delete game.ext.making; });
};
function object_otyp({ id, buc }) {
    const type = ext.types.objects[id], otyp = type ? type.like : SPLEV.find_objtype(id, 0);
    check(otyp && (buc === undefined || BUC[buc]), `bad object "${id}"`);
    return [otyp, type];
}
async function make_object(spec) {
    const { quantity, spe, buc } = spec, [otyp, type] = object_otyp(spec);
    const obj = await with_making(type, () => Obj.mksobj(otyp, false, false));
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc) await BUC[buc](obj);
    obj.owt = Obj.weight(obj);
    return obj;
}

// "Kept artifact" protocol (API.md Section 5, api.consume & api.createObject):
// api.consume() zeroes every origin bit while keeping `exists: 1` so wishes
// still see the artifact as existing; api.createObject() recognizes `kept_artifact()`
// so the owning module can recreate it later (e.g. egg <-> canary in Quendor).
const CLEARED_ORIGINS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
const kept_artifact = (record) => !!record?.exists && Object.keys(CLEARED_ORIGINS).every((bit) => !record[bit]);

Object.assign(ext.views, { monster: monster_view, object: object_view });

// ── Level construction (api.des.*, api.selection.*) ───────────────────────
// A module's JavaScript arguments as the special-level functions take them
// from Lua: arrays and plain records become Lua tables; a selection made by
// api.selection.area is the engine's own and passes as it is.
const selections = new WeakSet();
function design_value(value) {
    if (typeof value === 'string') return native_text(value);
    if (value === null || typeof value !== 'object' || selections.has(value)) return value;
    const table = new LuaTable();
    for (const [key, member] of Object.entries(value))
        if (member !== undefined) table.set(Array.isArray(value) ? Number(key) + 1 : key, design_value(member));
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
        Object.assign(game.level.flags, flags);
        runtimeCoder = game.gc.coder;
    }
    Object.assign(game.gx, { xstart: 0, xsize: NH.COLNO });
    Object.assign(game.gy, { ystart: 0, ysize: NH.ROWNO });
    return () => {
        if (createCoder) {
            game.splev_map = map;
            runtimeCoder = coder;
        }
        game.gc.coder = coder;
        // A top-level des call keeps its new origin. Nested calls and
        // selection arguments always leave the caller's origin intact.
        if (coder || !createCoder) {
            Object.assign(game.gx, { xstart, xsize });
            Object.assign(game.gy, { ystart, ysize });
        }
    };
}
async function design_call(name, ...args) {
    const restore = beginRuntimeDesign();
    try {
        const result = await SPLEV[`lspo_${name}`](...args.map(design_value));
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
const native_spec = (spec, name) => (name === undefined ? spec : { ...spec, id: name });

const DES_PLAIN = 'door engraving exclusion feature ladder level_flags level_init levregion map non_diggable non_passwall region stair teleport_region terrain'.split(' ');

// A map description as a level keeps it: { text, glyph?, color? }, or a throw.
function ext_description(text, color, glyph) {
    check(ext.isString(/^[^\0\r\n]{1,160}$/)(text), 'bad text');
    check(glyph == null || (typeof glyph === 'string' && (/^[!-~]$/.test(glyph)
        || LOADSYMS.some((s) => s.range === NH.SYM_PCHAR && s.name === glyph))), 'bad glyph');
    check(color == null || (typeof color === 'string'
        && colornames.some((c) => c.name === color)), 'bad color');
    return { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
}

// Async operations must also return a Promise when the monster is absent.
const with_owned_monster = (fn) => async (mod, mid, ...args) => {
    const mon = owned_monster(mod, mid);
    return mon ? fn(mon, ...args) : false;
};
const set_square = (x, y, typ, flags, horizontal) => {
    set_levltyp(x, y, typ);
    Object.assign(game.level.at(x, y), { flags, horizontal });
    recalc_block_point(x, y);
};

const OPERATIONS = {
    on: ext.listen,
    ...ext.stateOperations,
    moves: () => game.moves,
    rn2: (_, n) => rn2(n),
    displayRn2: (_, n) => rn2_on_display_rng(n),
    pline: (_, text) => pline('%s', native_text(text)),
    yn(_, q) {
        restore_command_topline();
        // Modules ask again on repeat. Skip reading and recording queued replies.
        return Cmd.yn_function(native_text(q), 'yn', 'n', false);
    },
    hero(_, oid) {
        const { u } = game;
        const view = {
            x: u.ux, y: u.uy, blind: Blind(), hallucinating: Hallucination(),
            dex: acurr(u, NH.A_DEX), cha: acurr(u, NH.A_CHA), female: !!game.flags.female, role: game.urole.name.m,
            inventory: obj_chain(game.invent).map(obj => ({ ...object_view(obj), lit: !!obj.lamplit })),
            amulet: !!u.uhave?.amulet, dungeon: game.dungeons[u.uz.dnum].dname, level: ext.level_id(),
            place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`, zone: hero_zone(),
        };
        if (oid != null) view.carries = !!find_nested(game.invent, oid);
        return view;
    },
    monsters: () => live_monsters().filter(canspotmon).map(monster_view),
    monsterAt(_, x, y) {
        const mon = NH.isok(x, y) && m_at(x, y);
        return mon ? monster_view(mon) : null;
    },
    objects_at(_, x, y) {
        return obj_chain(game.fobj).filter(obj => obj.ox === x && obj.oy === y)
            .map(object_view).reverse();
    },
    'monster.current'(mod, mid) {
        const mon = owned_monster(mod, mid);
        return mon ? { ...monster_view(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    },
    // One step toward (x, y) (API.md Section 5, api.step, 0 RNG): scan neighbors
    // in exact row-major order (dy outer, dx inner), breaking ties in favor of
    // the earlier neighbor (`< bestDist`), forbidding diagonal doorway moves,
    // and leaving `mtrack` / traps / liquids untouched.
    async step(_, mid, x, y) {
        const mon = live_monster(mid);
        if (!can_move_mon(mon)) return false;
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
        place_monster(mon, ...best);
        newsym(...old);
        newsym(...best);
        return true;
    },
    async shove(_, mid, x, y) {
        const mon = live_monster(mid);
        if (!can_move_mon(mon) || NH.u_at(x, y) || (x === mon.mx && y === mon.my)
            || !map_pair([x, y]) || !goodpos(x, y, mon, 0)) return false;
        await rloc_to(mon, x, y);
        return true;
    },
    async moveObject(_, oid, x, y) {
        const obj = obj_chain(game.fobj).find((o) => o.o_id === oid);
        if (!obj || obj.where !== NH.OBJ_FLOOR || OC_NAME[obj.otyp] === 'boulder' || obj === game.uball || obj === game.uchain
            || !map_pair([x, y]) || !NH.ACCESSIBLE(game.level.at(x, y).typ)) return false;
        const old = [obj.ox, obj.oy];
        Obj.obj_extract_self(obj);
        Obj.place_object(obj, x, y);
        newsym(...old);
        newsym(x, y);
        return true;
    },
    hurtle: (_, dx, dy, dist) => Cmd.hurtle(dx, dy, dist, false),
    // To (x, y); or, with no square, to where an arrival from below would land.
    // place_lregion() writes its chosen spot into u.ux/u.uy, so we restore
    // `from` before teleds() so teleds() redraws the old square and handles
    // trap/ball/vision teardown cleanly (API.md Section 5, api.teleport).
    async teleport(_, x, y) {
        const { u } = game;
        if (x === undefined && y === undefined) {
            const from = [u.ux, u.uy], r = game.updest ?? {};
            const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, NH.LR_UPTELE, null);
            [x, y] = [u.ux, u.uy];
            [u.ux, u.uy] = from;
            if (!placed) return false;
        } else {
            const typ = on_map(x, y).typ;
            if ((!NH.ACCESSIBLE(typ) && !(water(typ) && ext.float_at(x, y))) || m_at(x, y)) return false;
        }
        await teleds(x, y, 0);
        return true;
    },
    // The hero goes to another level at the end of the command, as a level
    // teleport takes him; deferred_goto() (do.js) lands him on `at`.
    async transfer(mod, levelId, message, at) {
        const level = level_named(mod, levelId);
        check(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || map_pair(at)), 'bad transfer');
        if (game.ext.transfer) return false;
        game.ext.transfer = { at: at ?? null };
        Cmd.schedule_goto(level, 0, null, message ? native_text(message) : null);
        return true;
    },
    passage(_, text) {
        check(ext.isString(/^[ -~\n]{0,65536}$/)(text), 'bad passage');
        // A command's result is still on the tty when end_turn opens a window.
        restore_command_topline();
        return Cmd.dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(line => ext.wrap_text(line)));
    },

    async createObject(_, spec, x, y) {
        if (x !== undefined) on_map(x, y);
        const artifact = ext.types.artifacts[spec.artifact];
        check(spec.artifact === undefined || artifact?.object.id === spec.id, `bad artifact "${spec.artifact}"`);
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
            await oname(obj, artifact.name, NH.ONAME_LEVEL_DEF | NH.ONAME_KNOW_ARTI);
            obj.dknown = obj.known = obj.rknown = 1;
            discover_artifact(artifact.index);
        }
        if (x !== undefined) {
            Obj.place_object(obj, x, y);
            newsym(x, y);
            return object_view(obj);
        }
        obj = await Invent.hold_another_object(obj, 'Oops!  %s out of your grasp!', The(aobjnam(obj, 'slip')), null);
        return obj?.where === NH.OBJ_INVENT ? object_view(obj) : null;
    },
    // Use up one of an object the hero carries unworn (wielded/quivered items
    // are unwielded by useup()), or on this level's floor, or inside a container
    // in either place.  A consumed module artifact becomes "kept" (CLEARED_ORIGINS).
    async consume(_, oid) {
        const held = find_nested(game.invent, oid), found = held ?? find_nested(game.fobj, oid);
        if (!found) return false;
        const { obj, within } = found, artifact = ext.artifact(obj);
        if (within.length) {
            if (obj.quan > 1) obj.owt = Obj.weight(Object.assign(obj, { quan: obj.quan - 1 }));
            else Obj.obj_extract_self(obj);
            reweigh_containers(within);
            if (obj.where === NH.OBJ_FREE) await obfree(obj, null);
            if (held) Invent.update_inventory();
        } else if (!held) await Invent.useupf(obj, 1);
        else if (obj.owornmask & ~(NH.W_WEP | NH.W_SWAPWEP | NH.W_QUIVER)) return false;
        else await Invent.useup(obj);
        if (artifact) Object.assign(_artiexist()[artifact.index], CLEARED_ORIGINS);
        return true;
    },
    async setLock(mod, oid, lock, known) {
        check(LOCKS.includes(lock) && [undefined, null, true, false].includes(known), `bad lock "${lock}"`);
        const obj = level_object(oid)?.obj, type = ext.obj(obj);
        if (!type?.box || !type.mods.has(mod.id)) return false;
        obj.olocked = Number(lock === 'locked');
        obj.obroken = Number(lock === 'broken');
        if (known != null) obj.lknown = Number(known);
        if (obj.where === NH.OBJ_INVENT) Invent.update_inventory();
        else if (obj.where === NH.OBJ_FLOOR) newsym(obj.ox, obj.oy);
        return true;
    },
    // The branch's prize, as Sokoban's bag or amulet is: one a game.
    markPrize(mod, oid) {
        const obj = level_object(oid)?.obj, prize = (game.context.achieveo ??= {});
        if (!obj || ext.branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(NH.ACH_SOKO_PRIZE)) return false;
        Object.assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
        obj.nomerge = 1;
        return true;
    },
    // Send a floor object, loose or in a container, to another level of the
    // branch, as a trap door sends what falls through it.
    async sendObject(mod, oid, levelId) {
        const level = level_named(mod, levelId, true), found = find_nested(game.fobj, oid);
        if (!found || on_level(level, game.u.uz)) return false;
        const { ox, oy } = found.within[0] ?? found.obj;
        extract_object(found);
        Obj.add_to_migration(found.obj);
        Object.assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: NH.MIGR_RANDOM | NH.MIGR_NOBREAK });
        newsym(ox, oy);
        return true;
    },

    // Validate owned type, coordinates, and inventory specs before goodpos()
    // so blocked squares return null with 0 RNG; tamedog() runs before inventory.
    async 'monster.create'(mod, { id, peaceful, tame, inventory = [] }, x, y) {
        const mndx = monster_named(id)?.mndx;
        check(ext.mon(mndx)?.mods.has(mod.id), `bad monster ${id}`);
        on_map(x, y);
        check(Array.isArray(inventory), 'bad monster inventory');
        for (const spec of inventory) object_otyp(spec);
        if (!goodpos(x, y, { data: Makemon.permonstTemplate(mndx), mnum: mndx, m_id: 0, wormno: 0, mx: 0, my: 0, minvent: null },
            NH.GP_AVOID_MONPOS)) return null;
        const mon = await Makemon.makemon(mndx, x, y, NH.NO_MINVENT | NH.MM_NOMSG | (peaceful === false ? NH.MM_ANGRY : 0));
        if (!mon) return null;
        if (tame === true) {
            if (!await Dog.tamedog(mon, null, false)) { await mongone(mon); return null; }
        } else if (peaceful === true) {
            mon.mpeaceful = 1;
            Makemon.set_malign(mon);
        }
        for (const spec of inventory) await mpickobj(mon, await make_object(spec));
        return monster_view(mon);
    },
    // The monster takes an object from the hero's pack or this level's floor,
    // or out of a container in either place.
    'monster.take': with_owned_monster(async (mon, oid) => {
        const found = find_nested(game.invent, oid) ?? find_nested(game.fobj, oid);
        if (!found || found.obj.owornmask) return false;
        const { ox, oy, where } = found.obj;
        extract_object(found);
        await mpickobj(mon, found.obj);
        if (where === NH.OBJ_FLOOR) newsym(ox, oy);
        return true;
    }),
    'monster.stow': with_owned_monster(async (mon, oid, containerOid) => {
        const pack = obj_chain(mon.minvent);
        const obj = pack.find((o) => o.o_id === oid), box = pack.find((o) => o.o_id === containerOid);
        if (!obj || !box || obj === box || obj.owornmask || !ext.isContainer(box) || OC_NAME[box.otyp] === 'bag of tricks'
            || ext.obj(box)?.holds === false) return false;
        Obj.obj_extract_self(obj);
        await Obj.add_to_container(box, obj);
        box.owt = Obj.weight(box);
        newsym(mon.mx, mon.my);
        return true;
    }),
    // Send the monster to (x, y) of another level via migrate_to_level(); if it
    // is already in migrating_mons, redirect its destination and exact landing
    // slot (mtrack[0].x = MIGR_EXACT_XY, mtrack[1] = { x, y }) in place.
    async 'monster.transfer'(mod, mid, levelId, x, y) {
        const level = level_named(mod, levelId), mon = owned_monster(mod, mid);
        const migrating = chain(game.migrating_mons, 'nmon').find((m) => m.m_id === mid && ext.mon(m.mnum)?.mods.has(mod.id));
        if (!map_pair([x, y]) || !(mon ?? migrating)) return false;
        if (mon) await Dog.migrate_to_level(mon, ledger_no(level), NH.MIGR_EXACT_XY, { x, y });
        else Object.assign(migrating, { mux: level.dnum, muy: level.dlevel,
            mtrack: [{ x: NH.MIGR_EXACT_XY, y: migrating.mtrack[0].y }, { x, y }, ...migrating.mtrack.slice(2)] });
        return true;
    },
    'monster.inventory': (mod, mid) => obj_chain(owned_monster(mod, mid)?.minvent).map(object_view),
    'monster.name': with_owned_monster((mon, text) => {
        if (!text) return false;
        christen_monst(mon, native_text(text, 63));
        newsym(mon.mx, mon.my);
        return true;
    }),
    'monster.anger': with_owned_monster((mon) => {
        if (!mon.mpeaceful || mon.mtame) return false;
        mon.mpeaceful = 0;
        Makemon.set_malign(mon);
        return true;
    }),
    'monster.flee': with_owned_monster(async (mon, turns) => {
        if (!ext.intRange(turns, 1, 127)) return false;
        await Makemon.monflee(mon, turns, true, false);
        return true;
    }),
    'monster.remove': with_owned_monster(async (mon, drop) => {
        if (drop === true) await relobj(mon, 1, false);
        await mongone(mon);
        return true;
    }),

    'map.getmap'(_, x, y) {
        const loc = on_map(x, y), typ = loc.typ, bits = loc.flags | 0, flags = {};
        for (const [k, bit] of Object.entries(TERRAIN_FLAGS[typ] ?? {})) flags[k] = !!(bits & bit);
        if (typ === NH.DOOR) flags.nodoor = bits === NH.D_NODOOR;
        const stair = (typ === NH.STAIRS || typ === NH.LADDER) && Makemon.stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
        return {
            glyph: display_glyph_number(loc.remembered_glyph ?? { cls: 'unexplored' }, loc),
            typ, typ_name: levltyp[typ], mapchr: mapchr(typ), seenv: loc.seenv | 0,
            horizontal: !!loc.horizontal, lit: !!loc.lit, waslit: !!loc.waslit, roomno: loc.roomno | 0,
            edge: !!loc.edge, candig: !!loc.candig, has_trap: !!t_at(x, y), flags,
        };
    },
    'map.isLit': (_, x, y) => !!on_map(x, y).lit || !!(game.viz_array[y][x] & NH.TEMP_LIT),
    // Set, replace, or clear (text === null) the farlook/landmark map_description
    // at absolute (x, y) in `game.level.mapdesc["x,y"]`, then redraw via newsym (0 RNG).
    // Consumers: js/display.js show_glyph_cell()/map_landmark() (glyph/color override),
    // js/cmd.js _do_look_lookat() (farlook `;` reads level.mapdesc["x,y"]?.text unless
    // target.kind is in NOT_MAP_SYMBOLS), and js/ext_permute.js (hides mapdesc during
    // slide animation, shifts keys on commit).
    async 'map.setDescription'(_, x, y, text, color, glyph) {
        on_map(x, y);
        check(text !== null || (color == null && glyph == null), 'bad clear');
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
    async 'map.setStructure'(_, x, y, kind) {
        const loc = on_map(x, y);
        const [typ, doormask] = map_kind(STRUCTURES, kind);
        const occupied = !!m_at(x, y) || !!game.level.levelObjects[x]?.[y];
        const here = NH.u_at(x, y);
        if (![...EDITABLE_TERRAIN, NH.SDOOR, NH.DOOR, NH.IRONBARS].includes(loc.typ)
            || (water(loc.typ) && (here || occupied || ext.float_at(x, y)))
            || (loc.typ === typ && (loc.flags | 0) === doormask)
            || (kind !== 'open door' && (here || await obstructed(x, y, true)))) return false;
        const wall = (dx, dy) => NH.isok(x + dx, y + dy) && NH.IS_WALL(game.level.at(x + dx, y + dy).typ);
        set_square(x, y, typ, doormask, typ === NH.HWALL
            || ((typ === NH.DOOR || typ === NH.SDOOR) && (wall(-1, 0) || wall(1, 0)) && !(wall(0, -1) && wall(0, 1))));
        vision_recalc(0);
        newsym(x, y);
        return true;
    },
    // Map a rectangle into the hero's memory, as premap_detect() maps a level.
    async 'map.reveal'(_, x1, y1, x2, y2) {
        on_map(x1, y1);
        on_map(x2, y2);
        check(x1 <= x2 && y1 <= y2, 'bad rect');
        premap_detect([x1, y1, x2, y2]);
        for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
            if (cansee(x, y) || NH.u_at(x, y)) newsym(x, y);
    },
    // Turn rock, floor, a wall or water into floor or water, with NetHack's
    // own consequences for whoever and whatever is there.
    async 'map.setTerrain'(_, x, y, kind) {
        const loc = on_map(x, y), typ = map_kind(TERRAIN, kind);
        if (!EDITABLE_TERRAIN.includes(loc.typ) || loc.typ === typ) return false;
        set_square(x, y, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== NH.ROOM) await liquid_flow_(x, y, typ, t_at(x, y), null);
        else if (NH.u_at(x, y)) await Cmd.pooleffects(false);
        else if (m_at(x, y)) await minliquid(m_at(x, y));
        vision_recalc(0);
        newsym(x, y);
        return true;
    },
    async 'map.canSee'(_, x, y) {
        on_map(x, y);
        if (game.vision_full_recalc) vision_recalc(0);
        return !!cansee(x, y);
    },
    // A reflection overlay: the target square shows whoever or whatever is on
    // the source square (display only; display.js show_reflection/newsym/_flush_screen_repaint).
    // Cleared on level leave in js/do.js goto_level() right after `level_leave` hooks,
    // and rebuilt from `level.reflectionState` on Livesnap import by ext_host.js restore().
    async 'map.reflect'(_, sx, sy, tx, ty) {
        on_map(sx, sy);
        on_map(tx, ty);
        game.ext.reflect[`${tx},${ty}`] = [sx, sy];
        const occupied = show_reflection(tx, ty, [sx, sy]);
        // The overlay was already checked; an empty source needs only the base.
        if (!occupied) native_newsym(tx, ty);
        return occupied;
    },
    'map.permuteRectangles': (_, ...args) => permute_rectangles(...args),
    async 'map.unreflect'(_, tx, ty) {
        on_map(tx, ty);
        delete game.ext.reflect[`${tx},${ty}`];
        native_newsym(tx, ty);
        return true;
    },

    ...Object.fromEntries(DES_PLAIN.map((name) => [`des.${name}`, (_, ...args) => design_call(name, ...args)])),
    'selection.area'(_, ...corners) {
        // Selection needs the absolute origin but no temporary des coder.
        const restore = beginRuntimeDesign(false);
        try {
            const selection = SPLEV.l_selection_fillrect(...corners);
            selections.add(selection);
            return selection;
        } finally {
            restore?.();
        }
    },
    // An object of a module type is created through its `like` native name while
    // `game.ext.making` stamps `obj.mod_id`; `contents` runs while sp_lev's
    // container frame is pushed, then spo_pop_container() closes it.
    async 'des.object'(_, spec) {
        const type = ext.types.objects[spec?.id];
        const made = await with_making(type, () => design_call('object', native_spec(spec, type && OC_NAME[type.like])));
        const view = made.obj && object_view(made.obj);
        try { if (typeof spec?.contents === 'function') await spec.contents(view); }
        finally { if (made.isContainer) SPLEV.spo_pop_container(); }
        return view;
    },
    // A module monster resolves by its registered pmnames name; `inventory` runs
    // before spo_end_moninvent() (which calls m_dowear).
    async 'des.monster'(_, spec) {
        const made = await design_call('monster', native_spec(spec, monster_named(spec?.id)?.name));
        const view = made.mtmp && monster_view(made.mtmp);
        if (made.hasCustomInvent && typeof spec?.inventory === 'function') {
            try { await spec.inventory(view); }
            finally { await SPLEV.spo_end_moninvent(); }
        }
        return view;
    },
    async 'des.trap'(_, spec) {
        const building = inBuilder(), at = spec?.coord ?? [spec?.x, spec?.y];
        // maketrap replaces vl even when recreating an identical existing trap.
        const before = !building && !map_pair(at) && new Map(chain(game.ftrap, 'ntrap').map(t => [t, t.vl]));
        await design_call('trap', spec);
        if (!building) {
            if (!before) newsym(...at);
            else for (const t of chain(game.ftrap, 'ntrap'))
                if (!before.has(t) || before.get(t) !== t.vl) newsym(t.tx, t.ty);
        }
    },
    'des.map_description'(_, { x, y, text, glyph, color }) {
        x += inBuilder() ? game.gx.xstart : 0;
        y += inBuilder() ? game.gy.ystart : 0;
        on_map(x, y);
        const key = `${x},${y}`;
        if ((game.level.mapdesc ??= {})[key]) throw new Error(`map_description: ${key} exists`);
        game.level.mapdesc[key] = ext_description(text, color, glyph);
    },
};

// Whether `name` is an operation, or a group of operations (api.map).
export const ext_provides = (name) => Object.keys(OPERATIONS).some((known) => known === name || known.startsWith(`${name}.`));

function missingApi(id, path) {
    throw new ext.ExtensionError(`extension ${id}: it uses ${path}, which this host does not provide`);
}

// Catch recognizable API references before install, including simple aliases.
// A computed property can escape this scan. The proxy in ext_api checks the
// actual name when code reads it.
const API_GROUPS = 'des|map|monster|selection|state';
export function check_api_uses({ id, files }) {
    const check = (key, group) => {
        const name = group ? `${group}.${key}` : key;
        if (!ext_provides(name)) missingApi(id, `api.${name}`);
    };
    for (const [path, src] of Object.entries(files)) {
        if (path === 'module.json' || typeof src !== 'string') continue;
        const matches = pattern => src.matchAll(new RegExp(pattern.replaceAll('$G', API_GROUPS), 'g'));
        for (const [, name] of matches('\\bapi\\.((?:(?:$G)\\.)?\\w+)')) check(name);
        for (const [, grp, key] of matches('\\bapi(?:\\.($G))?\\[[\'"](\\w+)[\'"]\\]')) check(key, grp);
        for (const [, list, grp] of matches('\\{([^{}]*)\\}\\s*=\\s*api(?:\\.($G))?(?![.\\w])'))
            for (const item of list.split(',')) {
                const key = item.trim().split(/[:=\s]/)[0];
                if (/^\w+$/.test(key)) check(key, grp);
            }
        for (const [, alias, grp] of matches('\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*api(?:\\.($G))?(?![.\\w])'))
            for (const [, op] of matches(`\\b${alias}\\.((?:(?:$G)\\.)?\\w+)`)) check(op, grp);
    }
}

// Guard the root and each namespace. Promise resolution probes "then" even
// on an ordinary object, so that lookup must be allowed to miss.
export function ext_api(mod) {
    const moduleId = mod.id;
    const guard = (target, prefix) => new Proxy(target, {
        get(obj, prop) {
            if (Object.hasOwn(obj, prop)) return obj[prop];
            if (typeof prop === 'string' && prop !== 'then')
                missingApi(moduleId, `${prefix}.${prop}`);
        },
    });
    const api = {};
    for (const [path, operation] of Object.entries(OPERATIONS)) {
        const [group, key] = path.split('.');
        const target = key ? (api[group] ??= guard({}, `api.${group}`)) : api;
        target[key ?? group] = operation.bind(null, mod);
    }
    return guard(api, 'api');
}
