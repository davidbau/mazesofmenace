// phase2/extensions/API.md:1756-1770,2063-2070. Native current-level actors.
import { game } from './gstate.js';
import { DEADMONSTER } from './monst.js';
import { NUMMONS } from './monst_data.js';
import { IS_DOOR, GP_AVOID_MONPOS, NO_MINVENT, MM_NOMSG, MM_ANGRY, MIGR_EXACT_XY } from './const.js';
import { monsndx, goodpos, remove_monster, place_monster, set_malign, makemon } from './makemon.js';
import { newsym } from './display.js';
import { monsterView } from './extension-queries.js';
import { mapPoint } from './extension-map.js';
import { rloc_to } from './teleport.js';
import { monflee } from './monmove.js';
import { freeinv, obj_extract_self, weight } from './invent.js';
import { mpickobj, relobj } from './steal.js';
import { OBJ_INVENT, OBJ_FLOOR, Is_container } from './obj.js';
import { ONAMES } from './objects_data.js';
import { objectView, objectCreationSpec } from './extension-objects.js';
import { extensionObjectType } from './extension-types.js';
import { christen_monst } from './do_name.js';
import { mongone } from './mon.js';
import { add_to_container, mksobj, bless, curse, uncurse } from './mkobj.js';
import { tamedog, migrate_to_level } from './dog.js';
import { transferDestination } from './extension-travel.js';
import { ledger_no } from './dungeon.js';

function liveMonster(mid) {
    return game.level.monsters.find(mon => mon.m_id === mid && !DEADMONSTER(mon));
}

function ownedMonster(mid, owner, chain = game.level.monsters) {
    const mon = chain.find(mon => mon.m_id === mid && !DEADMONSTER(mon));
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
        // API.md:2071-2074; src/do_name.c:133 christen_monst().
        async name(mid, text) {
            const mon = ownedMonster(mid, owner);
            if (!mon || !text) return false;
            christen_monst(mon, text);
            newsym(mon.mx, mon.my);
            return true;
        },
        // API.md:2076-2090. Native placement, creation, taming, then inventory.
        async create(spec, x, y) {
            if (!spec || typeof spec !== 'object' || Array.isArray(spec))
                throw new TypeError('create requires a monster specification');
            const type = game.extensionHost.types.monsters.find(type => type.id === spec?.id);
            if (!type?.owners.includes(owner)) throw new TypeError('create requires an owned monster type');
            mapPoint(x, y);
            for (const key of ['peaceful', 'tame'])
                if (spec[key] !== undefined && typeof spec[key] !== 'boolean')
                    throw new TypeError(`${key} must be boolean`);
            const inventory = spec.inventory === undefined ? [] : spec.inventory;
            if (!Array.isArray(inventory)) throw new TypeError('monster inventory must be an array');
            const items = Array.from(inventory, item => ({ ...objectCreationSpec(item), spec: item }));
            const data = game.mons[type.index];
            if (!goodpos(x, y, { data, wormno: 0 }, GP_AVOID_MONPOS)) return null;
            const mon = await makemon(data, x, y, NO_MINVENT | MM_NOMSG
                | (spec.peaceful === false ? MM_ANGRY : 0));
            if (!mon) return null;
            if (spec.peaceful === true && spec.tame !== true) {
                mon.mpeaceful = 1;
                set_malign(mon);
            }
            if (spec.tame === true && !await tamedog(mon, null, false)) {
                await mongone(mon);
                return null;
            }
            for (const { otyp, quantity, spec: item } of items) {
                const obj = mksobj(otyp, false, false);
                obj.quan = quantity;
                if (item.spe !== undefined) obj.spe = item.spe;
                if (item.buc === 'blessed') await bless(obj);
                else if (item.buc === 'cursed') await curse(obj);
                else if (item.buc === 'uncursed') await uncurse(obj);
                obj.owt = weight(obj);
                await mpickobj(mon, obj);
            }
            return monsterView(mon);
        },
        // API.md:2092-2099; src/steal.c:881 relobj(), mon.c:3280 mongone().
        async remove(mid, drop) {
            const mon = ownedMonster(mid, owner);
            if (!mon) return false;
            if (drop === true) await relobj(mon, 1, false);
            await mongone(mon);
            return true;
        },
        inventory(mid) {
            const mon = ownedMonster(mid, owner);
            return mon ? (mon.minvent || []).map(obj => objectView(obj)) : [];
        },
        // API.md:2104-2110; src/mkobj.c:2575,2694 native chain ownership.
        async stow(mid, oid, containerOid) {
            const mon = ownedMonster(mid, owner);
            if (!mon || oid === containerOid) return false;
            const obj = mon.minvent?.find(obj => obj.o_id === oid);
            const container = mon.minvent?.find(obj => obj.o_id === containerOid);
            if (!obj || !container || obj.owornmask || !Is_container(container)
                || container.otyp === ONAMES.BAG_OF_TRICKS
                || extensionObjectType(container.otyp)?.holds === false) return false;
            await obj_extract_self(obj);
            await add_to_container(container, obj);
            container.owt = weight(container);
            newsym(mon.mx, mon.my);
            return true;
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
        // API.md:2130-2142; src/dog.c:896 migrate_to_level().
        async transfer(mid, levelId, x, y) {
            if (!Number.isInteger(x) || !Number.isInteger(y)
                || x < 1 || x > 79 || y < 0 || y > 20) return false;
            const migrating = game.migrating_mons || [];
            const mon = ownedMonster(mid, owner) || ownedMonster(mid, owner, migrating);
            if (!mon) return false;
            const to = transferDestination(owner, levelId);
            if (migrating.includes(mon)) {
                mon.mux = to.dnum; mon.muy = to.dlevel;
                mon.mtrack[0].x = MIGR_EXACT_XY;
                mon.mtrack[1] = { x, y };
            } else {
                await migrate_to_level(mon, ledger_no(to), MIGR_EXACT_XY, { x, y });
            }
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
