// phase2/extensions/API.md:1756-1770,2063-2070. Native current-level actors.
import { game } from './gstate.js';
import { DEADMONSTER } from './monst.js';
import { NUMMONS } from './monst_data.js';
import { IS_DOOR } from './const.js';
import { monsndx, goodpos, remove_monster, place_monster, set_malign } from './makemon.js';
import { newsym } from './display.js';
import { monsterView } from './extension-queries.js';
import { mapPoint } from './extension-map.js';
import { rloc_to } from './teleport.js';
import { monflee } from './monmove.js';
import { freeinv, obj_extract_self } from './invent.js';
import { mpickobj } from './steal.js';
import { OBJ_INVENT, OBJ_FLOOR } from './obj.js';

function liveMonster(mid) {
    return game.level.monsters.find(mon => mon.m_id === mid && !DEADMONSTER(mon));
}

function ownedMonster(mid, owner) {
    const mon = liveMonster(mid);
    if (!mon) return null;
    const type = game.extensionHost.types.monsters[monsndx(mon.data) - NUMMONS];
    return type?.owners.includes(owner) ? mon : null;
}

function findObject(chain, oid) {
    for (const obj of chain || []) {
        if (obj.o_id === oid) return obj;
        const found = findObject(obj.cobj, oid);
        if (found) return found;
    }
    return null;
}

export function createMonsterAPI(owner) {
    return {
        current(mid) {
            const mon = ownedMonster(mid, owner);
            return mon ? { ...monsterView(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
        },
        // API.md:2112-2119; invent.c freeinv, mkobj.c obj_extract_self,
        // steal.c:618 mpickobj. Only the hero and active floor are reachable.
        async take(mid, oid) {
            const mon = ownedMonster(mid, owner);
            if (!mon) return false;
            const obj = findObject(game.invent, oid)
                || findObject(game.level.objects.filter(o => o.where === OBJ_FLOOR), oid);
            if (!obj || obj.owornmask) return false;
            if (obj.where === OBJ_INVENT) await freeinv(obj);
            else await obj_extract_self(obj);
            await mpickobj(mon, obj);
            return true;
        },
        // API.md:2121-2125; src/makemon.c:2321 set_malign().
        async anger(mid) {
            const mon = ownedMonster(mid, owner);
            if (!mon || mon.mtame || !mon.mpeaceful) return false;
            mon.mpeaceful = 0;
            set_malign(mon);
            return true;
        },
        // API.md:2127-2128; src/monmove.c:462 monflee().
        async flee(mid, turns) {
            if (!Number.isInteger(turns) || turns < 1 || turns > 127)
                throw new TypeError('flee turns must be an integer from 1 to 127');
            const mon = ownedMonster(mid, owner);
            if (!mon) return false;
            await monflee(mon, turns, true, false);
            return true;
        },
    };
}

export async function step(mid, x, y) {
    mapPoint(x, y);
    const mon = liveMonster(mid);
    if (!mon || mon.wormno || mon.mtrapped || mon === game.u.usteed || mon === game.u.ustuck)
        return false;
    const ox = mon.mx, oy = mon.my;
    let bestX = ox, bestY = oy, bestDist = (ox - x) ** 2 + (oy - y) ** 2;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = ox + dx, ny = oy + dy;
        if (nx < 1 || nx > 79 || ny < 0 || ny > 20 || !goodpos(nx, ny, mon, 0)) continue;
        if (dx && dy && (IS_DOOR(game.level.at(ox, oy).typ) || IS_DOOR(game.level.at(nx, ny).typ)))
            continue;
        const distance = (nx - x) ** 2 + (ny - y) ** 2;
        if (distance >= bestDist) continue;
        bestX = nx; bestY = ny; bestDist = distance;
    }
    if (bestX === ox && bestY === oy) return false;
    remove_monster(ox, oy);
    place_monster(mon, bestX, bestY);
    newsym(ox, oy);
    newsym(bestX, bestY);
    return true;
}

// phase2/extensions/API.md:1775-1784. Native relocation includes perception,
// region membership, shop checks and occupation interruption.
export async function shove(mid, x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)
        || x < 1 || x > 79 || y < 0 || y > 20) return false;
    const mon = liveMonster(mid);
    if (!mon || mon.wormno || mon.mtrapped || mon === game.u.usteed || mon === game.u.ustuck
        || (x === game.u.ux && y === game.u.uy) || (x === mon.mx && y === mon.my)
        || !goodpos(x, y, mon, 0)) return false;
    await rloc_to(mon, x, y);
    return true;
}
