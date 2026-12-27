// Owned-species operations and copied monster views (API.md Section 5).
import { ext, game, listNodes, newsym } from './play.js';
import { frameTextUtf8 } from './frame_utf8.js';
import * as Makemon from './makemon.js';
import { relobj, mpickobj } from './steal.js';
import { mongone } from './mon.js';
import { goodpos } from './teleport.js';
import * as Obj from './mkobj.js';
import { christen_monst } from './do_name.js';
import { OC_NAME } from './objnam.js';
import { tamedog, migrate_to_level } from './dog.js';
import { ledger_no } from './dungeon.js';
import { monster_named } from './ext_types.js';
import { objectView, objChain, checkObjectSpec, makeObject, findNested, extractObject, levelNamed } from './ext_api.js';
import { requireMapSquareOrThrowTypeError, isMapPair, nativeText, assertTypeError } from './ext_api_map.js';

const { assign } = Object;
const MALE = 0, OBJ_FLOOR = 1, NO_MINVENT = 1, MIGR_EXACT_XY = 2, MM_ANGRY = 32, MM_NOMSG = 131072, GP_AVOID_MONPOS = 16777216;

export function monsterView(mon) {
    const speciesIndex = mon.mnum ?? mon.mndx, maleSpeciesName = Makemon.monPmname(speciesIndex, MALE);
    return {
        mid: mon.m_id, name: maleSpeciesName, type: ext.mon(speciesIndex)?.id ?? maleSpeciesName,
        called: frameTextUtf8(mon.mextra?.mgivenname) ?? null, x: mon.mx, y: mon.my,
        peaceful: !!mon.mpeaceful, tame: !!mon.mtame,
    };
}

export const liveMonsters = () => listNodes(game.fmon, 'nmon').filter(m => m.mhp > 0);
export const liveMonster = mid => liveMonsters().find(m => m.m_id === mid);

// Only the module's own species may use monster.*; movement also checks trapping.
// Live lookups skip dead monsters and always use the current level chain.
const isOwnSpecies = (mod, mon) => ext.mon(mon?.mnum)?.mods.has(mod.id);
export const canMoveMonster = mon => mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck;

export function buildMonsterApi(mod) {
    const ownedMonster = mid => {
        const mon = liveMonster(mid);
        return isOwnSpecies(mod, mon) ? mon : undefined;
    };
    const monster = {};
    monster.current = function current(mid) {
        const mon = ownedMonster(mid);
        return mon ? { ...monsterView(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    };
    monster.create = async function create({ id, peaceful, tame, inventory = [] }, x, y) {
        const customMonsterMndx = monster_named(id)?.mndx;
        assertTypeError(ext.mon(customMonsterMndx)?.mods.has(mod.id), `bad monster ${id}`);
        requireMapSquareOrThrowTypeError(x, y);
        assertTypeError(Array.isArray(inventory), 'bad monster inventory');
        for (const spec of inventory) checkObjectSpec(spec);
        if (!goodpos(x, y, { data: Makemon.permonstTemplate(customMonsterMndx), mnum: customMonsterMndx, m_id: 0, wormno: 0, mx: 0, my: 0, minvent: null },
            GP_AVOID_MONPOS)) return null;
        const mon = await Makemon.makemon(customMonsterMndx, x, y, NO_MINVENT | MM_NOMSG | (peaceful === false ? MM_ANGRY : 0));
        if (!mon) return null;
        if (tame === true) {
            if (!await tamedog(mon, null, false)) {
                await mongone(mon);
                return null;
            }
        } else if (peaceful === true) {
            mon.mpeaceful = 1;
            Makemon.set_malign(mon);
        }
        for (const spec of inventory) await mpickobj(mon, await makeObject(spec));
        return monsterView(mon);
    };
    monster.take = async function take(mid, oid) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        const found = findNested(game.invent, oid) ?? findNested(game.fobj, oid);
        if (!found || found.obj.owornmask) return false;
        const { ox, oy, where } = found.obj;
        await extractObject(found);
        await mpickobj(mon, found.obj);
        if (where === OBJ_FLOOR) newsym(ox, oy);
        return true;
    };
    monster.stow = async function stow(mid, oid, containerOid) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        const pack = objChain(mon.minvent);
        const obj = pack.find(o => o.o_id === oid), box = pack.find(o => o.o_id === containerOid);
        if (!obj || !box || obj === box || obj.owornmask || !ext.Is_container(box) || OC_NAME[box.otyp] === 'bag of tricks'
            || ext.obj(box)?.holds === false) return false;
        Obj.obj_extract_self(obj);
        await Obj.add_to_container(box, obj);
        box.owt = Obj.weight(box);
        newsym(mon.mx, mon.my);
        return true;
    };
    monster.transfer = async function transfer(mid, levelId, x, y) {
        const level = levelNamed(mod, levelId), mon = ownedMonster(mid);
        const migrating = listNodes(game.migrating_mons, 'nmon').find(m => m.m_id === mid && isOwnSpecies(mod, m));
        if (!isMapPair([x, y]) || !(mon ?? migrating)) return false;
        if (mon) await migrate_to_level(mon, ledger_no(level), MIGR_EXACT_XY, { x, y });
        else assign(migrating, {
            mux: level.dnum,
            muy: level.dlevel,
            mtrack: [{ x: MIGR_EXACT_XY, y: migrating.mtrack[0].y }, { x, y }, ...migrating.mtrack.slice(2)],
        });
        return true;
    };
    monster.inventory = function inventory(mid) {
        return objChain(ownedMonster(mid)?.minvent).map(objectView);
    };
    monster.name = async function name(mid, text) {
        const mon = ownedMonster(mid);
        if (!mon || !text) return false;
        christen_monst(mon, nativeText(text));
        newsym(mon.mx, mon.my);
        return true;
    };
    monster.anger = async function anger(mid) {
        const mon = ownedMonster(mid);
        if (!mon || !mon.mpeaceful || mon.mtame) return false;
        mon.mpeaceful = 0;
        Makemon.set_malign(mon);
        return true;
    };
    monster.flee = async function flee(mid, turns) {
        assertTypeError(ext.intRange(turns, 1, 127), `bad flee turns ${turns}`);
        const mon = ownedMonster(mid);
        if (!mon) return false;
        await Makemon.monflee(mon, turns, true, false);
        return true;
    };
    monster.remove = async function remove(mid, dropInventory) {
        const mon = ownedMonster(mid);
        if (!mon) return false;
        if (dropInventory === true) await relobj(mon, 1, false);
        await mongone(mon);
        return true;
    };
    return monster;
}
