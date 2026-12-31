// Owned-species operations and copied monster views (API.md Section 5).
import { ext, game, listNodes, newsym } from './play.js';
import './frame_utf8.js';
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
import { monsterView, objectView, objChain, checkObjectSpec, makeObject, findNested, extractObject, levelNamed } from './ext_api.js';
import { requireMapSquareOrThrowTypeError, isMapPair, nativeText, assertTypeError } from './ext_api_map.js';

const { assign } = Object;
const MALE = 0, OBJ_FLOOR = 1, NO_MINVENT = 1, MIGR_EXACT_XY = 2, MM_ANGRY = 32, MM_NOMSG = 131072, GP_AVOID_MONPOS = 16777216;

export const monsterSpeciesName = index => Makemon.monPmname(index, MALE);
export const liveMonsters = () => listNodes(game.fmon, 'nmon').filter(m => m.mhp > 0);
export const liveMonster = mid => liveMonsters().find(m => m.m_id === mid);

// Only the module's own species may use monster.*; movement also checks trapping.
// Live lookups skip dead monsters and always use the current level chain.
const isOwnSpecies = (mod, mon) => ext.mon(mon?.mnum)?.mods.has(mod.id);
export const canMoveMonster = mon => mon && !mon.wormno && !mon.mtrapped && mon !== game.u.usteed && mon !== game.u.ustuck;

export function buildMonsterApi(api, mod) {
    api.monster = {};
    api.monster.current = function current(mid) {
        const mon = ownedHere(mid);
        return mon ? { ...monsterView(mon), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    };
    api.monster.create = async function create({ id, peaceful, tame, inventory = [] }, x, y) {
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
    function ownedHere(mid) {
        const mon = liveMonster(mid);
        return isOwnSpecies(mod, mon) ? mon : undefined;
    }
    api.monster.take = async function take(mid, oid) {
        const mon = ownedHere(mid);
        if (!mon) return false;
        const found = findNested(game.invent, oid) ?? findNested(game.fobj, oid);
        if (!found || found.obj.owornmask) return false;
        const { ox, oy, where } = found.obj;
        await extractObject(found);
        await mpickobj(mon, found.obj);
        if (where === OBJ_FLOOR) newsym(ox, oy);
        return true;
    };
    api.monster.stow = async function stow(mid, oid, containerOid) {
        const mon = ownedHere(mid);
        if (!mon) return false;
        const pack = objChain(mon.minvent);
        const obj = pack.find(item => item.o_id === oid);
        const box = pack.find(item => item.o_id === containerOid);
        if (!obj || !box || obj === box || obj.owornmask) return false;
        if (!ext.Is_container(box) || OC_NAME[box.otyp] === 'bag of tricks' || ext.holdsNothing(box)) return false;
        Obj.obj_extract_self(obj);
        await Obj.add_to_container(box, obj);
        box.owt = Obj.weight(box);
        newsym(mon.mx, mon.my);
        return true;
    };
    api.monster.transfer = async function transfer(mid, levelId, x, y) {
        const level = levelNamed(mod, levelId), mon = ownedHere(mid);
        const migrating = listNodes(game.migrating_mons, 'nmon').find(m => m.m_id === mid && isOwnSpecies(mod, m));
        if (!isMapPair([x, y]) || !(mon ?? migrating)) return false;
        if (mon) await migrate_to_level(mon, ledger_no(level), MIGR_EXACT_XY, { x, y });
        else {
            const departureFlags = migrating.mtrack[0].y;
            const preferredPosition = { x, y };
            assign(migrating, {
                mux: level.dnum,
                muy: level.dlevel,
                mtrack: [{ x: MIGR_EXACT_XY, y: departureFlags }, preferredPosition, ...migrating.mtrack.slice(2)],
            });
        }
        return true;
    };
    api.monster.inventory = function inventory(mid) {
        return objChain(ownedHere(mid)?.minvent).map(objectView);
    };
    api.monster.name = async function name(mid, text) {
        const mon = ownedHere(mid);
        if (!mon || !text) return false;
        christen_monst(mon, nativeText(text));
        newsym(mon.mx, mon.my);
        return true;
    };
    api.monster.anger = async function anger(mid) {
        const mon = ownedHere(mid);
        if (!mon || !mon.mpeaceful || mon.mtame) return false;
        mon.mpeaceful = 0;
        Makemon.set_malign(mon);
        return true;
    };
    api.monster.flee = async function flee(mid, turns) {
        const MAX_FLEE_TURNS = 127;
        assertTypeError(ext.intRange(turns, 1, MAX_FLEE_TURNS), `bad flee turns ${turns}`);
        const mon = ownedHere(mid);
        if (!mon) return false;
        const firstFleeOnly = true, fleeMsg = false;
        await Makemon.monflee(mon, turns, firstFleeOnly, fleeMsg);
        return true;
    };
    api.monster.remove = async function remove(mid, dropInventory) {
        const mon = ownedHere(mid);
        if (!mon) return false;
        const redraw = 1, petDropRules = false;
        if (dropInventory === true) await relobj(mon, redraw, petDropRules);
        await mongone(mon);
        return true;
    };
}
