// Map terrain, vision, descriptions, runtime design and selections (API.md Section 5).
import { NH, ext, game, listNodes } from './runtime.js';
import * as Makemon from './makemon.js';
import { minliquid } from './mon.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { set_levltyp } from './mkmaze.js';
import { _obstructed_stub as obstructed } from './lock.js';
import { liquid_flow_ } from './dig.js';
import { newsym, native_newsym, show_reflection, display_glyph_number } from './display.js';
import { LOADSYMS } from './symbols.js';
import { colornames } from './coloratt.js';
import { cansee, recalc_block_point, vision_recalc } from './vision.js';
import { t_at } from './trap.js';
import { premap_detect } from './detect.js';
import { levltyp } from './wizcmds.js';
import * as SPLEV from './sp_lev.js';
import { l_selection_fillrect } from './sp_lev.js';
import { LuaTable } from './lua/interp.js';
import { monster_named } from './ext_types.js';
import { permute_rectangles } from './ext_permute.js';
import { objectView, stampType } from './ext_api.js';
import { monsterView } from './ext_api_monster.js';

const { assign, entries, hasOwn, fromEntries } = Object;
export const assertTypeError = (ok, msg) => {
    if (!ok) throw new TypeError(msg);
};
export const nativeText = text => Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join('');
const MIN_MAP_X = 1, MAX_MAP_X = 79, MIN_MAP_Y = 0, MAX_MAP_Y = 20;
export const isMapPair = at => Array.isArray(at) && at.length === 2
    && ext.intRange(at[0], MIN_MAP_X, MAX_MAP_X) && ext.intRange(at[1], MIN_MAP_Y, MAX_MAP_Y);
export const requireMapSquareOrThrowTypeError = (x, y) => {
    assertTypeError(isMapPair([x, y]), `(${x}, ${y}) off map`);
    return game.level.at(x, y);
};
export const isWater = typ => typ === NH.POOL || typ === NH.MOAT;
const MAPCHR_BY_TYP = {
    [NH.STONE]: ' ',
    [NH.VWALL]: '|',
    [NH.SDOOR]: 'S',
    [NH.SCORR]: 'H',
    [NH.POOL]: 'P',
    [NH.MOAT]: '}',
    [NH.TREE]: 'T',
    [NH.LAVAPOOL]: 'L',
    [NH.IRONBARS]: 'F',
    [NH.DOOR]: '+',
    [NH.CORR]: '#',
    [NH.FOUNTAIN]: '{',
    [NH.ROOM]: '.',
    [NH.THRONE]: '\\',
    [NH.SINK]: 'K',
    [NH.AIR]: 'A',
    [NH.CLOUD]: 'C',
    [NH.ICE]: 'I',
    [NH.WATER]: 'W',
    [NH.LAVAWALL]: 'Z',
};
const UNSUPPORTED_MAPCHR = 'x';
const mapchr = typ => MAPCHR_BY_TYP[typ] ?? (typ >= NH.HWALL && typ <= NH.DBWALL ? '-' : UNSUPPORTED_MAPCHR);
const TERRAIN_FLAGS = {
    [NH.DOOR]: { broken: NH.D_BROKEN, isopen: NH.D_ISOPEN, closed: NH.D_CLOSED, locked: NH.D_LOCKED, trapped: NH.D_TRAPPED },
    [NH.ALTAR]: { shrine: 8 },
    [NH.THRONE]: { looted: 1 },
    [NH.TREE]: { looted: 1, swarm: 2 },
    [NH.FOUNTAIN]: { looted: 1, warned: 2 },
    [NH.SINK]: { pudding: 1, dishwasher: 2, ring: 4 },
};
const EDITABLE_TERRAIN = [NH.STONE, NH.ROOM, NH.CORR, NH.POOL, NH.MOAT, NH.VWALL, NH.HWALL];
const TERRAIN = { floor: NH.ROOM, pool: NH.POOL, moat: NH.MOAT };
const STRUCTURES = {
    'vertical wall': [NH.VWALL, 0],
    'horizontal wall': [NH.HWALL, 0],
    'iron bars': [NH.IRONBARS, 0],
    'secret door': [NH.SDOOR, 0],
    'closed door': [NH.DOOR, NH.D_CLOSED],
    'locked door': [NH.DOOR, NH.D_LOCKED],
    'open door': [NH.DOOR, NH.D_ISOPEN],
};
const PLAIN_DES_FUNCTIONS = 'door engraving exclusion feature ladder level_flags level_init levregion map non_diggable non_passwall region stair teleport_region terrain'.split(' ');

function checkKind(table, kind) {
    assertTypeError(typeof kind === 'string' && hasOwn(table, kind), `bad kind "${kind}"`);
    return table[kind];
}

const MAX_MAP_DESCRIPTION_LEN = 160;
function checkDescription(text, color, glyph) {
    assertTypeError(typeof text === 'string' && text.length >= 1 && text.length <= MAX_MAP_DESCRIPTION_LEN
        && /^[^\0\r\n]+$/.test(text), 'bad text');
    assertTypeError(glyph == null || (typeof glyph === 'string' && (/^[!-~]$/.test(glyph) || LOADSYMS.some(s => s.range === NH.SYM_PCHAR && s.name === glyph))), 'bad glyph');
    assertTypeError(color == null || (typeof color === 'string' && colornames.some(c => c.name === color)), 'bad color');
    return { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
}

export function buildMapApi() {
    const map = {};
    map.getmap = function getmap(x, y) {
        const loc = requireMapSquareOrThrowTypeError(x, y), typ = loc.typ, bits = loc.flags | 0, flags = {};
        for (const [k, bit] of entries(TERRAIN_FLAGS[typ] ?? {})) flags[k] = !!(bits & bit);
        if (typ === NH.DOOR) flags.nodoor = bits === NH.D_NODOOR;
        const stair = (typ === NH.STAIRS || typ === NH.LADDER) && Makemon.stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
        return {
            glyph: display_glyph_number(loc.remembered_glyph ?? { cls: 'unexplored' }, loc),
            typ,
            typ_name: levltyp[typ],
            mapchr: mapchr(typ),
            seenv: loc.seenv | 0,
            horizontal: !!loc.horizontal,
            lit: !!loc.lit,
            waslit: !!loc.waslit,
            roomno: loc.roomno | 0,
            edge: !!loc.edge,
            candig: !!loc.candig,
            has_trap: !!t_at(x, y),
            flags,
        };
    };
    map.isLit = function isLit(x, y) {
        return !!requireMapSquareOrThrowTypeError(x, y).lit || !!(game.viz_array[y][x] & NH.TEMP_LIT);
    };
    map.setDescription = async function setDescription(x, y, text, color, glyph) {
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
    map.setStructure = async function setStructure(x, y, kind) {
        const loc = requireMapSquareOrThrowTypeError(x, y);
        const [typ, doormask] = checkKind(STRUCTURES, kind);
        const editableSquare = [...EDITABLE_TERRAIN, NH.SDOOR, NH.DOOR, NH.IRONBARS].includes(loc.typ);
        const occupied = !!m_at(x, y) || !!game.level.levelObjects[x]?.[y];
        const here = NH.u_at(x, y);
        const waterInUse = isWater(loc.typ) && (here || occupied || ext.float_at(x, y));
        const unchangedStructure = loc.typ === typ && (loc.flags | 0) === doormask;
        if (!editableSquare || waterInUse || unchangedStructure) return false;
        const blockedByHeroOrObstacle = kind !== 'open door' && (here || await obstructed(x, y, true));
        if (blockedByHeroOrObstacle) return false;
        const wall = (dx, dy) => NH.isok(x + dx, y + dy) && NH.IS_WALL(game.level.at(x + dx, y + dy).typ);
        setSquare(x, y, typ, doormask, typ === NH.HWALL
            || ((typ === NH.DOOR || typ === NH.SDOOR) && (wall(-1, 0) || wall(1, 0)) && !(wall(0, -1) && wall(0, 1))));
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    map.reveal = async function reveal(x1, y1, x2, y2) {
        requireMapSquareOrThrowTypeError(x1, y1);
        requireMapSquareOrThrowTypeError(x2, y2);
        assertTypeError(x1 <= x2 && y1 <= y2, 'bad rect');
        premap_detect([x1, y1, x2, y2]);
        for (let x = x1; x <= x2; x++) {
            for (let y = y1; y <= y2; y++) {
                if (cansee(x, y) || NH.u_at(x, y)) newsym(x, y);
            }
        }
    };
    map.setTerrain = async function setTerrain(x, y, kind) {
        const loc = requireMapSquareOrThrowTypeError(x, y), typ = checkKind(TERRAIN, kind);
        if (!EDITABLE_TERRAIN.includes(loc.typ) || loc.typ === typ) return false;
        setSquare(x, y, typ, 0, 0);
        game.vision_full_recalc = 1;
        if (typ !== NH.ROOM) await liquid_flow_(x, y, typ, t_at(x, y), null);
        else if (NH.u_at(x, y)) await Cmd.pooleffects(false);
        else if (m_at(x, y)) await minliquid(m_at(x, y));
        await vision_recalc(0);
        newsym(x, y);
        return true;
    };
    map.canSee = async function canSee(x, y) {
        requireMapSquareOrThrowTypeError(x, y);
        if (game.vision_full_recalc) await vision_recalc(0);
        return !!cansee(x, y);
    };
    map.reflect = async function reflect(sourceX, sourceY, targetX, targetY) {
        requireMapSquareOrThrowTypeError(sourceX, sourceY);
        requireMapSquareOrThrowTypeError(targetX, targetY);
        game.ext.reflect[`${targetX},${targetY}`] = [sourceX, sourceY];
        const occupied = show_reflection(targetX, targetY, [sourceX, sourceY]);
        if (!occupied) native_newsym(targetX, targetY);
        return occupied;
    };
    map.permuteRectangles = permute_rectangles;
    map.unreflect = async function unreflect(targetX, targetY) {
        requireMapSquareOrThrowTypeError(targetX, targetY);
        delete game.ext.reflect[`${targetX},${targetY}`];
        native_newsym(targetX, targetY);
        return true;
    };

    const des = fromEntries(PLAIN_DES_FUNCTIONS.map(name => [name, (...args) => designCall(name, ...args)]));
    des.object = async function object(...args) {
        const [spec] = args, customType = ext.types.objects[spec?.id ?? spec];
        const made = await stampType(customType,
            () => designCall('object', ...withNativeId(args, customType?.likeName)));
        const view = made.obj && objectView(made.obj);
        try {
            if (typeof spec?.contents === 'function') await spec.contents(view);
        } finally {
            if (made.isContainer) SPLEV.spo_pop_container();
        }
        return view;
    };
    des.monster = async function monster(...args) {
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
    des.trap = async function trap(spec, ...xy) {
        const building = inBuilder(), at = typeof spec === 'string' ? xy.flat() : spec?.coord ?? [spec?.x, spec?.y];
        const before = !building && !isMapPair(at) && new Map(listNodes(game.ftrap, 'ntrap').map(t => [t, t.vl]));
        await designCall('trap', ...(spec === undefined ? [] : [spec, ...xy]));
        if (!building) {
            if (!before) {
                newsym(...at);
            } else {
                for (const t of listNodes(game.ftrap, 'ntrap')) {
                    if (!before.has(t) || before.get(t) !== t.vl) newsym(t.tx, t.ty);
                }
            }
        }
    };
    des.map_description = function map_description({ x, y, text, glyph, color }) {
        x += inBuilder() ? game.gx.xstart : 0;
        y += inBuilder() ? game.gy.ystart : 0;
        requireMapSquareOrThrowTypeError(x, y);
        const key = mapdescKey(x, y);
        if ((game.level.mapdesc ??= {})[key]) throw new TypeError(`map_description: ${key} exists`);
        game.level.mapdesc[key] = checkDescription(text, color, glyph);
    };

    const selection = {};
    selection.area = function area(x1, y1, x2, y2) {
        const restore = beginRuntimeDesign(false);
        try {
            const area = l_selection_fillrect(x1, y1, x2, y2);
            selections.add(area);
            return area;
        } finally {
            restore?.();
        }
    };
    return { map, des, selection };
}

// Builder coordinates use the current origin; runtime calls use an isolated coder.
// Runtime callbacks must not become build(api), and nested calls restore their caller.
const setSquare = (x, y, typ, flags, horizontal) => {
    set_levltyp(x, y, typ);
    assign(game.level.at(x, y), { flags, horizontal });
    recalc_block_point(x, y);
};

const mapdescKey = (x, y) => `${x},${y}`;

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

// Region contents run while their room frame is active, then close it even on error.
async function designCall(name, ...args) {
    const restore = beginRuntimeDesign();
    try {
        let result = SPLEV[`lspo_${name}`](...args.map(designValue));
        // A synchronous builder closes its coder before the next un-awaited call.
        if (result?.then) result = await result;
        if (name === 'region' && result?.needsContentsCall) {
            const r = result.troom;
            try {
                await args[0].contents({
                    width: r.hx - r.lx + 1,
                    height: r.hy - r.ly + 1,
                    region: { x1: r.lx, y1: r.ly, x2: r.hx, y2: r.hy },
                    lit: !!r.rlit,
                    irregular: !!r.irregular,
                    needjoining: !!r.needjoining,
                    type: SPLEV.get_mkroom_name(r.rtype),
                });
            } finally {
                SPLEV.spo_finish_room();
            }
            return 0;
        }
        if (name === 'map' && result?.needsContentsCall) {
            try {
                await args[0].contents({ width: result.wid, height: result.hei });
            } finally {
                SPLEV.map_contents_done();
            }
            result = result.sel;
        }
        if (name === 'map' && result) selections.add(result);
        return result;
    } finally {
        restore?.();
    }
}

const withNativeId = (args, name) => (name === undefined ? args
    : [typeof args[0] === 'string' ? name : { ...args[0], id: name }, ...args.slice(1)]);
