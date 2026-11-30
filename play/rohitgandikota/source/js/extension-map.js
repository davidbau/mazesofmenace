// phase2/extensions/API.md:1881-1974. Absolute runtime map operations.
import { game } from './gstate.js';
import { Blind } from './youprop.js';
import { cansee, vision_recalc, recalc_block_point, TEMP_LIT } from './vision.js';
import { m_at, t_at, minliquid } from './mon.js';
import { newsym, cmap_to_glyph, reflect_glyph, unreflect_glyph,
    map_background, map_object, map_trap } from './display.js';
import { skip_premap_detect } from './detect.js';
import { liquid_flow } from './dig.js';
import { pooleffects } from './hack.js';
import { ONAMES } from './objects_data.js';
import { levltyp } from './cmd.js';
import { splev_typ2chr } from './sp_lev.js';
import { stairway_at } from './stairs.js';
import { obstructed } from './lock.js';
import { set_levltyp } from './mkmaze.js';
import { extension_water_support_at } from './extension-queries.js';
import { colors } from './extension-types.js';
import { defsyms } from './drawing_data.js';
import { STONE, VWALL, HWALL, SDOOR, DOOR, IRONBARS, ROOM, CORR, POOL, MOAT,
    ALTAR, THRONE, TREE, FOUNTAIN, SINK, STAIRS, LADDER, IS_WALL,
    D_NODOOR, D_BROKEN, D_ISOPEN, D_CLOSED, D_LOCKED, D_TRAPPED,
    AM_SHRINE, T_LOOTED, TREE_LOOTED, TREE_SWARM, F_LOOTED, F_WARNED,
    S_LPUDDING, S_LDWASHER, S_LRING, GLYPH_INVIS_OFF, GLYPH_NOTHING_OFF, GLYPH_CMAP_STONE_OFF,
    GLYPH_UNEXPLORED_OFF, SVALL } from './const.js';

export function mapPoint(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 79 || y < 0 || y > 20)
        throw new TypeError('coordinates must name a map square');
}

// API.md:1581-1592. Builders and runtime edits share the stored fields.
export function mapDescriptionEntry({ x, y, text, glyph, color }) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 79 || y < 0 || y > 20)
        throw new TypeError('map_description requires an in-map square');
    if (typeof text !== 'string' || !text.length || text.length > 160
        || /[\0\r\n]/.test(text)) throw new TypeError('invalid map description text');
    if (glyph !== undefined && (typeof glyph !== 'string'
        || (!/^[!-~]$/.test(glyph) && !defsyms.some(symbol => symbol.name === glyph))))
        throw new TypeError('invalid map description glyph');
    if (color !== undefined && (typeof color !== 'string'
        || (!Object.hasOwn(colors, color) && color !== 'no color' && color !== 'transparent')))
        throw new TypeError('invalid map description color');
    const entry = { position: [x, y], text };
    if (glyph !== undefined) entry.glyph = glyph;
    if (color !== undefined) entry.color = color;
    return entry;
}

// API.md:1936-1942. Validate before editing; no-ops do not redraw.
export async function setDescription(x, y, text, color, glyph) {
    mapPoint(x, y);
    if (text === null && (color != null || glyph != null))
        throw new TypeError('a cleared map description cannot have a color or glyph');
    const entry = text === null ? null
        : mapDescriptionEntry({ x, y, text, color: color ?? undefined, glyph: glyph ?? undefined });
    const entries = game.level.mapDescriptions ?? [];
    const index = entries.findIndex(item => item.position[0] === x && item.position[1] === y);
    if (entry === null) {
        if (index < 0) return false;
        entries.splice(index, 1);
    } else if (index < 0) {
        entries.push(entry);
        entries.sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
        game.level.mapDescriptions = entries;
    } else {
        const previous = entries[index];
        if (previous.text === entry.text && previous.color === entry.color && previous.glyph === entry.glyph)
            return false;
        entries[index] = entry;
    }
    newsym(x, y);
    return true;
}

// src/nhlua.c:525 nhl_getmap(), without its special-level origin conversion.
export function getmap(x, y) {
    mapPoint(x, y);
    const loc = game.level.at(x, y), flags = {}, bits = loc.looted | 0;
    if (loc.typ === DOOR) {
        flags.nodoor = loc.doormask === D_NODOOR;
        for (const [key, bit] of [['broken', D_BROKEN], ['isopen', D_ISOPEN],
            ['closed', D_CLOSED], ['locked', D_LOCKED], ['trapped', D_TRAPPED]])
            flags[key] = !!(loc.doormask & bit);
    } else if (loc.typ === ALTAR) flags.shrine = !!(loc.altarmask & AM_SHRINE);
    else if (loc.typ === THRONE) flags.looted = !!(bits & T_LOOTED);
    else if (loc.typ === TREE) { flags.looted = !!(bits & TREE_LOOTED); flags.swarm = !!(bits & TREE_SWARM); }
    else if (loc.typ === FOUNTAIN) { flags.looted = !!(bits & F_LOOTED); flags.warned = !!(bits & F_WARNED); }
    else if (loc.typ === SINK) {
        flags.pudding = !!(bits & S_LPUDDING);
        flags.dishwasher = !!(bits & S_LDWASHER); flags.ring = !!(bits & S_LRING);
    } else if (loc.typ === STAIRS || loc.typ === LADDER) {
        const stair = stairway_at(x, y);
        if (stair) flags.up = !!stair.up;
    }
    const remembered = loc.remembered_glyph?.glyph;
    const glyph = loc.remembered_glyph === null ? GLYPH_CMAP_STONE_OFF
        : remembered?.glyphnum ?? (remembered?.kind === 'cmap'
        ? cmap_to_glyph(remembered.cmap) : remembered?.kind === 'invis'
            ? GLYPH_INVIS_OFF : remembered?.kind === 'nothing'
                ? GLYPH_NOTHING_OFF : GLYPH_UNEXPLORED_OFF);
    return { glyph, typ: loc.typ, typ_name: levltyp[loc.typ], mapchr: splev_typ2chr(loc.typ),
        seenv: loc.seenv, horizontal: !!loc.horizontal, lit: !!loc.lit, waslit: !!loc.waslit,
        roomno: loc.roomno, edge: !!loc.edge, candig: !!loc.candig,
        has_trap: !!t_at(x, y), flags };
}

export async function canSee(x, y) {
    mapPoint(x, y);
    if (game.vision_full_recalc) vision_recalc(0);
    return !Blind() && cansee(x, y);
}

export function isLit(x, y) {
    mapPoint(x, y);
    return !!(game.level.at(x, y).lit || (game.viz_array?.[y]?.[x] & TEMP_LIT));
}

// API.md:1915-1934. Premapping changes memory, not continued visibility.
export async function reveal(x1, y1, x2, y2) {
    mapPoint(x1, y1); mapPoint(x2, y2);
    if (x1 > x2 || y1 > y2) throw new TypeError('invalid reveal rectangle');
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) {
        if (skip_premap_detect(x, y)) continue;
        const loc = game.level.at(x, y);
        loc.seenv = SVALL;
        if (!cansee(x, y)) loc.waslit = true;
        if (loc.typ === SDOOR) loc.wall_info = 0;
        map_background(x, y, 1);
        const boulder = game.level.objectsAt(x, y).find(obj => obj.otyp === ONAMES.BOULDER);
        if (boulder) map_object(boulder, 1);
    }
    for (const trap of game.level.traps || []) {
        if (trap.tx < x1 || trap.tx > x2 || trap.ty < y1 || trap.ty > y2) continue;
        trap.tseen = 1;
        map_trap(trap, 1);
    }
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
        if (cansee(x, y) || (game.u.ux === x && game.u.uy === y)) newsym(x, y);
}

// API.md:1971-1979. Native liquid handling owns damage, messages and RNG.
export async function setTerrain(x, y, kind) {
    mapPoint(x, y);
    const types = { floor: ROOM, pool: POOL, moat: MOAT };
    if (typeof kind !== 'string' || !Object.hasOwn(types, kind))
        throw new TypeError('invalid terrain kind');
    const loc = game.level.at(x, y), typ = types[kind];
    if (![STONE, ROOM, CORR, POOL, MOAT, VWALL, HWALL].includes(loc.typ) || loc.typ === typ)
        return false;
    set_levltyp(x, y, typ);
    loc.flags = loc.wall_info = loc.doormask = 0;
    loc.horizontal = false;
    recalc_block_point(x, y);
    game.vision_full_recalc = 1;
    if (typ === POOL || typ === MOAT) {
        await liquid_flow(x, y, typ, t_at(x, y), null);
    } else if (game.u.ux === x && game.u.uy === y) {
        await pooleffects(false);
    } else {
        const mon = m_at(x, y);
        if (mon) await minliquid(mon);
    }
    vision_recalc(0);
    newsym(x, y);
    return true;
}

export async function reflect(sx, sy, x, y) {
    mapPoint(sx, sy); mapPoint(x, y);
    return reflect_glyph(sx, sy, x, y);
}

export async function unreflect(x, y) {
    mapPoint(x, y);
    return unreflect_glyph(x, y);
}

const structures = {
    'vertical wall': [VWALL, 0], 'horizontal wall': [HWALL, 0], 'iron bars': [IRONBARS, 0],
    'secret door': [SDOOR, 0], 'closed door': [DOOR, D_CLOSED],
    'locked door': [DOOR, D_LOCKED], 'open door': [DOOR, D_ISOPEN],
};
export async function setStructure(x, y, kind) {
    mapPoint(x, y);
    if (!Object.hasOwn(structures, kind)) throw new TypeError('invalid structure kind');
    const loc = game.level.at(x, y), [typ, mask] = structures[kind];
    if (![STONE, VWALL, HWALL, SDOOR, DOOR, IRONBARS, ROOM, CORR, POOL, MOAT].includes(loc.typ))
        return false;
    const hero = game.u.ux === x && game.u.uy === y;
    if ((loc.typ === POOL || loc.typ === MOAT) && (hero || m_at(x, y)
        || extension_water_support_at(x, y) || game.level.objectsAt(x, y).length)) return false;
    if (loc.typ === typ && loc.doormask === mask) return false;
    if (kind !== 'open door' && (hero || await obstructed(x, y, true))) return false;
    set_levltyp(x, y, typ);
    loc.doormask = mask;
    const wall = (xx, yy) => IS_WALL(game.level.at(xx, yy)?.typ);
    loc.horizontal = typ === DOOR || typ === SDOOR
        ? (wall(x - 1, y) || wall(x + 1, y)) && !(wall(x, y - 1) && wall(x, y + 1))
        : typ === HWALL;
    recalc_block_point(x, y);
    game.vision_full_recalc = 1;
    vision_recalc(0);
    newsym(x, y);
    return true;
}
