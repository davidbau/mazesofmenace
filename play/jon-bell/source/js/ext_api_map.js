// Map terrain, vision, descriptions, runtime design and selections (API.md Section 5).
import { NH, ext, game, listNodes, newsym, native_newsym, show_reflection, display_glyph_number } from './play.js';
import * as Makemon from './makemon.js';
import { minliquid } from './mon.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { set_levltyp } from './mkmaze.js';
import { _obstructed_stub as obstructed } from './lock.js';
import { liquid_flow_ } from './dig.js';
import { LOADSYMS } from './symbols.js';
import { colornames } from './coloratt.js';
import { cansee, recalc_block_point, vision_recalc } from './vision.js';
import { t_at } from './trap.js';
import { premap_detect } from './detect.js';
import { levltyp } from './wizcmds.js';
import * as SPLEV from './sp_lev.js';
import { LuaTable } from './lua/interp.js';
import { monster_named } from './ext_types.js';
import { permuteRectangles } from './ext_permute.js';
import { monsterView, objectView, stampType } from './ext_api.js';
import './ext_api_monster.js';

const mapdescKey = (x, y) => `${x},${y}`;
const MAX_MAP_DESCRIPTION_LEN = 160, SYM_PCHAR = 2;
function checkDescription(text, color, glyph) {
    assertTypeError(typeof text === 'string'
        && text.length >= 1 && text.length <= MAX_MAP_DESCRIPTION_LEN
        && /^[^\0\r\n]+$/.test(text), 'bad text');
    assertTypeError(glyph == null || (typeof glyph === 'string'
        && (/^[!-~]$/.test(glyph)
            || LOADSYMS.some(sym => sym.range === SYM_PCHAR && sym.name === glyph))),
        'bad glyph');
    assertTypeError(color == null || (typeof color === 'string'
        && colornames.some(entry => entry.name === color)), 'bad color');
    return { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
}
const MIN_MAP_X = 1, MAX_MAP_X = 79, MIN_MAP_Y = 0, MAX_MAP_Y = 20;
export const isMapPair = at => Array.isArray(at) && at.length === 2 && ext.intRange(at[0], MIN_MAP_X, MAX_MAP_X) && ext.intRange(at[1], MIN_MAP_Y, MAX_MAP_Y);
const { STONE, VWALL, HWALL, DBWALL, TREE, SDOOR, SCORR, POOL, MOAT, WATER, LAVAPOOL, LAVAWALL } = NH;
const { IRONBARS, DOOR, CORR, ROOM, STAIRS, LADDER, FOUNTAIN, THRONE, SINK, ALTAR, ICE, AIR, CLOUD } = NH;
const MAPCHR_BY_TYP = { [STONE]: ' ', [VWALL]: '|', [SDOOR]: 'S', [SCORR]: 'H', [POOL]: 'P', [MOAT]: '}', [TREE]: 'T',
    [LAVAPOOL]: 'L', [IRONBARS]: 'F', [DOOR]: '+', [CORR]: '#', [FOUNTAIN]: '{', [ROOM]: '.', [THRONE]: '\\',
    [SINK]: 'K', [AIR]: 'A', [CLOUD]: 'C', [ICE]: 'I', [WATER]: 'W', [LAVAWALL]: 'Z' };
const UNSUPPORTED_MAPCHR = 'x';
const mapchr = typ => MAPCHR_BY_TYP[typ] ?? (typ >= HWALL && typ <= DBWALL ? '-' : UNSUPPORTED_MAPCHR);
const { D_NODOOR, D_BROKEN, D_ISOPEN, D_CLOSED, D_LOCKED, D_TRAPPED } = NH;
const TERRAIN_FLAGS = {
    [DOOR]: { broken: D_BROKEN, isopen: D_ISOPEN, closed: D_CLOSED, locked: D_LOCKED, trapped: D_TRAPPED },
    [ALTAR]: { shrine: 8 }, [THRONE]: { looted: 1 }, [TREE]: { looted: 1, swarm: 2 },
    [FOUNTAIN]: { looted: 1, warned: 2 }, [SINK]: { pudding: 1, dishwasher: 2, ring: 4 },
};
export function assertTypeError(ok, msg) { if (!ok) throw new TypeError(msg); }

function checkKind(table, kind) {
    assertTypeError(typeof kind === 'string' && hasOwn(table, kind), `bad kind "${kind}"`);
    return table[kind];
}
const TERRAIN = { floor: ROOM, pool: POOL, moat: MOAT };
const STRUCTURES = { 'vertical wall': [VWALL, 0], 'horizontal wall': [HWALL, 0], 'iron bars': [IRONBARS, 0],
    'secret door': [SDOOR, 0], 'closed door': [DOOR, D_CLOSED],
    'locked door': [DOOR, D_LOCKED], 'open door': [DOOR, D_ISOPEN] };
const EDITABLE_TERRAIN = [STONE, ROOM, CORR, POOL, MOAT, VWALL, HWALL];
export const isWater = typ => typ === POOL || typ === MOAT;
export const requireMapSquareOrThrowTypeError = (x, y) => {
    assertTypeError(isMapPair([x, y]), `(${x}, ${y}) off map`);
    return game.level.at(x, y);
};

export function buildMapApi(api) {
    api.map = {};
    api.map.getmap = function getmap(x, y) {
        const loc = requireMapSquareOrThrowTypeError(x, y), typ = loc.typ, bits = loc.flags | 0, flags = {};
        for (const [k, bit] of entries(TERRAIN_FLAGS[typ] ?? {})) flags[k] = !!(bits & bit);
        if (typ === DOOR) flags.nodoor = bits === D_NODOOR;
        const stair = (typ === STAIRS || typ === LADDER) && Makemon.stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
        return {
            glyph: display_glyph_number(loc.remembered_glyph ?? { cls: 'unexplored' }, loc),
            typ, typ_name: levltyp[typ], mapchr: mapchr(typ), seenv: loc.seenv | 0,
            horizontal: !!loc.horizontal, lit: !!loc.lit, waslit: !!loc.waslit,
            roomno: loc.roomno | 0, edge: !!loc.edge, candig: !!loc.candig, has_trap: !!t_at(x, y), flags,
        };
    };
    const TEMP_LIT = 4;
    api.map.isLit = (x, y) => !!requireMapSquareOrThrowTypeError(x, y).lit || !!(game.viz_array[y][x] & TEMP_LIT);
    api.map.setDescription = async function setDescription(x, y, text, color, glyph) {
        requireMapSquareOrThrowTypeError(x, y);
        assertTypeError(text !== null || (color == null && glyph == null), 'bad clear');
        const all = (game.level.mapdesc ??= {}), key = mapdescKey(x, y);
        const next = text === null ? undefined : checkDescription(text, color, glyph);
        if (['text', 'glyph', 'color'].every(field => all[key]?.[field] === next?.[field])) return false;
        if (next) all[key] = next;
        else delete all[key];
        newsym(x, y);
        return true;
    };
    api.map.setStructure = async function setStructure(x, y, kind) {
        const loc = requireMapSquareOrThrowTypeError(x, y);
        const [typ, doormask] = checkKind(STRUCTURES, kind);
        const editableSquare = [...EDITABLE_TERRAIN, SDOOR, DOOR, IRONBARS].includes(loc.typ);
        const occupied = !!m_at(x, y) || !!game.level.levelObjects[x]?.[y], here = NH.u_at(x, y);
        const waterInUse = isWater(loc.typ) && (here || occupied || ext.float_at(x, y));
        if (!editableSquare || waterInUse || (loc.typ === typ && (loc.flags | 0) === doormask)) return false;
        if (kind !== 'open door' && (here || await obstructed(x, y, true))) return false;
        const wall = (dx, dy) => NH.isok(x + dx, y + dy)
            && NH.IS_WALL(game.level.at(x + dx, y + dy).typ);
        const horizontal = typ === HWALL
            || ((typ === DOOR || typ === SDOOR)
                && (wall(-1, 0) || wall(1, 0))
                && !(wall(0, -1) && wall(0, 1)));
        setSquare(x, y, typ, doormask, horizontal);
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    api.map.reveal = async function reveal(x1, y1, x2, y2) {
        requireMapSquareOrThrowTypeError(x1, y1);
        requireMapSquareOrThrowTypeError(x2, y2);
        assertTypeError(x1 <= x2 && y1 <= y2, 'bad rect');
        premap_detect([x1, y1, x2, y2]);
        for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
            if (cansee(x, y) || NH.u_at(x, y)) newsym(x, y);
    };
    api.map.setTerrain = async function setTerrain(x, y, kind) {
        const loc = requireMapSquareOrThrowTypeError(x, y), typ = checkKind(TERRAIN, kind);
        if (!EDITABLE_TERRAIN.includes(loc.typ) || loc.typ === typ) return false;
        setSquare(x, y, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== ROOM) await liquid_flow_(x, y, typ, t_at(x, y), null);
        else if (NH.u_at(x, y)) await Cmd.pooleffects(false);
        else if (m_at(x, y)) await minliquid(m_at(x, y));
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    api.map.canSee = async function canSee(x, y) {
        const VISION_RECALC_FULL = 0;
        requireMapSquareOrThrowTypeError(x, y);
        if (game.vision_full_recalc) await vision_recalc(VISION_RECALC_FULL);
        return !!cansee(x, y);
    };
    api.map.reflect = async function reflect(sourceX, sourceY, targetX, targetY) {
        requireMapSquareOrThrowTypeError(sourceX, sourceY);
        requireMapSquareOrThrowTypeError(targetX, targetY);
        game.ext.reflect[`${targetX},${targetY}`] = [sourceX, sourceY];
        const occupied = show_reflection(targetX, targetY, [sourceX, sourceY]);
        if (!occupied) native_newsym(targetX, targetY);
        return occupied;
    };
    api.map.permuteRectangles = permuteRectangles;
    api.map.unreflect = async function unreflect(targetX, targetY) {
        requireMapSquareOrThrowTypeError(targetX, targetY);
        delete game.ext.reflect[`${targetX},${targetY}`];
        native_newsym(targetX, targetY);
        return true;
    };

    const design = name => (...args) => designCall(name, ...args);
    api.des = {};
    api.des.door = design('door');
    api.des.engraving = design('engraving');
    api.des.exclusion = design('exclusion');
    api.des.feature = design('feature');
    api.des.ladder = design('ladder');
    api.des.level_flags = design('level_flags');
    api.des.level_init = design('level_init');
    api.des.levregion = design('levregion');
    api.des.map = design('map');
    api.des.non_diggable = design('non_diggable');
    api.des.non_passwall = design('non_passwall');
    api.des.region = design('region');
    api.des.stair = design('stair');
    api.des.teleport_region = design('teleport_region');
    api.des.terrain = design('terrain');
    api.des.object = async function object(...args) {
        const [spec] = args, customType = ext.types.objects[spec?.id ?? spec];
        const made = await stampType(customType, () => designCall('object', ...withNativeId(args, customType?.likeName)));
        const view = made.obj && objectView(made.obj);
        try {
            if (typeof spec?.contents === 'function') await spec.contents(view);
        } finally {
            if (made.isContainer) SPLEV.spo_pop_container();
        }
        return view;
    };
    api.des.monster = async function monster(...args) {
        const [spec] = args, made = await designCall('monster', ...withNativeId(args, monster_named(spec?.id ?? spec)?.name));
        const view = made.mtmp && monsterView(made.mtmp);
        if (made.hasCustomInvent && typeof spec?.inventory === 'function') {
            try {
                await spec.inventory(view);
            } finally {
                await SPLEV.spo_end_moninvent();
            }
        }
        return view;
    };
    api.des.trap = async function trap(spec, ...xy) {
        const inLevelBuilder = inBuilder();
        const requestedSquare = typeof spec === 'string' ? xy.flat() : spec?.coord ?? [spec?.x, spec?.y];
        const previousVlByTrap = !inLevelBuilder && !isMapPair(requestedSquare)
            && new Map(listNodes(game.ftrap, 'ntrap').map(trap => [trap, trap.vl]));
        await designCall('trap', ...(spec === undefined ? [] : [spec, ...xy]));
        if (inLevelBuilder) return;
        if (!previousVlByTrap) {
            newsym(...requestedSquare);
        } else {
            for (const trap of listNodes(game.ftrap, 'ntrap')) {
                if (!previousVlByTrap.has(trap) || previousVlByTrap.get(trap) !== trap.vl)
                    newsym(trap.tx, trap.ty);
            }
        }
    };
    api.des.map_description = function map_description({ x, y, text, glyph, color }) {
        x += inBuilder() ? game.gx.xstart : 0;
        y += inBuilder() ? game.gy.ystart : 0;
        requireMapSquareOrThrowTypeError(x, y);
        const key = mapdescKey(x, y);
        assertTypeError(!(game.level.mapdesc ??= {})[key], `map_description: ${key} exists`);
        game.level.mapdesc[key] = checkDescription(text, color, glyph);
    };

    api.selection = {};
    api.selection.area = function area(x1, y1, x2, y2) {
        const createCoder = false;
        const restore = beginRuntimeDesign(createCoder);
        try {
            const area = SPLEV.l_selection_fillrect(x1, y1, x2, y2);
            selections.add(area);
            return area;
        } finally { restore?.(); }
    };
}

const withNativeId = (args, name) => {
    if (name === undefined) return args;
    const spec = typeof args[0] === 'string' ? name : { ...args[0], id: name };
    return [spec, ...args.slice(1)];
};

// Region contents run while their room frame is active, then close it even on error.
async function designCall(name, ...args) {
    const restore = beginRuntimeDesign();
    try {
        let result = SPLEV[`lspo_${name}`](...args.map(designValue));
        if (result?.then) result = await result;
        if (name === 'region' && result?.needsContentsCall) {
            const room = result.troom;
            try {
                await args[0].contents({
                    width: room.hx - room.lx + 1,
                    height: room.hy - room.ly + 1,
                    region: { x1: room.lx, y1: room.ly, x2: room.hx, y2: room.hy },
                    lit: !!room.rlit,
                    irregular: !!room.irregular,
                    needjoining: !!room.needjoining,
                    type: SPLEV.get_mkroom_name(room.rtype),
                });
            } finally { SPLEV.spo_finish_room(); }
            return 0;
        }
        if (name === 'map' && result?.needsContentsCall) {
            try { await args[0].contents({ width: result.wid, height: result.hei }); }
            finally { SPLEV.map_contents_done(); }
            result = result.sel;
        }
        if (name === 'map' && result) selections.add(result);
        return result;
    } finally { restore?.(); }
}

const { assign, entries, hasOwn } = Object;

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
    const COLNO = 80, ROWNO = 21;
    assign(game.gx, { xstart: 0, xsize: COLNO });
    assign(game.gy, { ystart: 0, ysize: ROWNO });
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
export const nativeText = text => Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join('');
// Arrays and records become Lua tables; native selections pass through unchanged.
const selections = new WeakSet();

function designValue(value) {
    if (typeof value === 'string') return nativeText(value);
    if (value === null || typeof value !== 'object' || selections.has(value)) return value;
    const table = new LuaTable();
    for (const [key, member] of entries(value))
        if (member !== undefined) table.set(Array.isArray(value) ? Number(key) + 1 : key, designValue(member));
    return table;
}

// Builder coordinates use the current origin; runtime calls use an isolated coder.
// Runtime callbacks must not become build(api), and nested calls restore their caller.
const setSquare = (x, y, typ, flags, horizontal) => {
    set_levltyp(x, y, typ);
    assign(game.level.at(x, y), { flags, horizontal });
    recalc_block_point(x, y);
};
