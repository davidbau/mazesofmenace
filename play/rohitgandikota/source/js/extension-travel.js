// phase2/extensions/API.md:1806-1880. Native hero relocation and scheduling.
import { game } from './gstate.js';
import { ACCESSIBLE } from './const.js';
import { m_at } from './mon.js';
import { find_level, on_level, dunlevs_in_dungeon } from './dungeon.js';
import { teleds, TELEDS_NO_FLAGS } from './teleport.js';
import { place_lregion, LR_UPTELE } from './mkmaze.js';
import { schedule_goto, UTOTYPE_NONE } from './do.js';
import { mapPoint } from './extension-map.js';
import { extension_water_support_at } from './extension-queries.js';

export async function teleport(x, y) {
    if (arguments.length === 0) {
        const r = game.updest || {};
        return await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
            r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, LR_UPTELE, null,
            (x, y) => teleds(x, y, TELEDS_NO_FLAGS));
    }
    mapPoint(x, y);
    if (m_at(x, y)
        || (!ACCESSIBLE(game.level.at(x, y).typ) && !extension_water_support_at(x, y)))
        return false;
    await teleds(x, y, TELEDS_NO_FLAGS);
    return true;
}

// API hero and monster transfers accept the same owned level IDs and places.
export function transferDestination(owner, levelId) {
    if (typeof levelId !== 'string') throw new TypeError('transfer requires a level id');
    const place = /^dungeon:(\d+):(\d+)$/.exec(levelId);
    let to;
    if (place) {
        to = { dnum: Number(place[1]), dlevel: Number(place[2]) };
        if (!Number.isSafeInteger(to.dnum) || !Number.isSafeInteger(to.dlevel)
            || to.dnum >= game.dungeons.length || to.dlevel < 1
            || to.dlevel > dunlevs_in_dungeon(to))
            throw new TypeError('transfer destination is not a dungeon level');
    } else {
        const branch = game.extensionHost.registry.definitions.find(item => item.owner === owner);
        if (branch?.definition.levels.some(level => level.id === levelId))
            to = find_level(levelId)?.dlevel;
        if (!to) throw new TypeError(`unknown transfer level '${levelId}'`);
    }
    return to;
}

export async function transfer(owner, levelId, message, at) {
    if (game.context.extensionTransfer) return false;
    if (typeof levelId !== 'string' || typeof message !== 'string')
        throw new TypeError('transfer requires a level id and message');
    if (at !== undefined) {
        if (!Array.isArray(at) || at.length !== 2)
            throw new TypeError('transfer landing must be a coordinate pair');
        mapPoint(at[0], at[1]);
    }
    const to = transferDestination(owner, levelId);
    if (on_level(to, game.u.uz)) throw new TypeError('transfer destination is the current level');
    game.context.extensionTransfer = { dnum: to.dnum, dlevel: to.dlevel,
        at: at === undefined ? null : [...at] };
    schedule_goto(to, UTOTYPE_NONE, null, message || null);
    return true;
}
