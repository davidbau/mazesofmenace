// phase2/extensions/API.md:1881-1974. Absolute runtime map operations.
import { game } from './gstate.js';
import { Blind } from './youprop.js';
import { cansee, vision_recalc, recalc_block_point, TEMP_LIT } from './vision.js';
import { m_at, t_at } from './mon.js';
import { newsym, cmap_to_glyph, reflect_glyph, unreflect_glyph } from './display.js';
import { levltyp } from './cmd.js';
import { splev_typ2chr } from './sp_lev.js';
import { stairway_at } from './stairs.js';
import { obstructed } from './lock.js';
import { set_levltyp } from './mkmaze.js';
import { extension_water_support_at } from './extension-queries.js';
import { STONE, VWALL, HWALL, SDOOR, DOOR, IRONBARS, ROOM, CORR, POOL, MOAT,
    ALTAR, THRONE, TREE, FOUNTAIN, SINK, STAIRS, LADDER, IS_WALL,
    D_NODOOR, D_BROKEN, D_ISOPEN, D_CLOSED, D_LOCKED, D_TRAPPED,
    AM_SHRINE, T_LOOTED, TREE_LOOTED, TREE_SWARM, F_LOOTED, F_WARNED,
    S_LPUDDING, S_LDWASHER, S_LRING, GLYPH_INVIS_OFF, GLYPH_NOTHING_OFF, GLYPH_CMAP_STONE_OFF,
    GLYPH_UNEXPLORED_OFF } from './const.js';

export function mapPoint(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 79 || y < 0 || y > 20)
        throw new TypeError('coordinates must name a map square');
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
