// phase2/extensions/API.md:469-500,1655-1657,1675-1700.
import { game } from './gstate.js';
import { NUM_OBJECTS, ONAMES, obj_descr } from './objects_data.js';
import { def_oc_syms } from './drawing_data.js';
import { OBJ_NAME, The, aobjnam } from './objnam.js';
import { mksobj, bless, curse, uncurse, place_object, container_weight, add_to_migration } from './mkobj.js';
import { weight, hold_another_object, obfree, obj_extract_self, update_inventory, useup, useupf } from './invent.js';
import { oname } from './do_name.js';
import { find_level, on_level } from './dungeon.js';
import { discover_artifact, exist_artifact, artifact_exists } from './artifact.js';
import { newsym } from './display.js';
import { Is_box, OBJ_FLOOR, OBJ_INVENT, OBJ_CONTAINED } from './obj.js';
import { ONAME_LEVEL_DEF, ONAME_KNOW_ARTI, ACCESSIBLE, W_WEAPONS, MIGR_RANDOM, MIGR_NOBREAK } from './const.js';
import { extensionObjectType, extensionArtifactType, nativeObjectName,
    materialNames } from './extension-types.js';

const square = (x, y) => Number.isInteger(x) && Number.isInteger(y)
    && x >= 1 && x < 80 && y >= 0 && y < 21;

export function objectView(obj, inventory = false) {
    const type = extensionObjectType(obj.otyp);
    const native = game.objects[obj.otyp];
    const name = OBJ_NAME(native);
    const view = { oid: obj.o_id, id: name, type: type?.id ?? name,
        quantity: obj.quan, class: def_oc_syms[obj.oclass],
        material: materialNames[native.oc_material], called: obj.oname || null,
        eroded: obj.oeroded || 0, artifact: extensionArtifactType(obj.oartifact)?.id ?? null,
        locked: !!obj.olocked, broken: !!obj.obroken };
    if (inventory) view.lit = !!obj.lamplit;
    return view;
}

export function objects_at(x, y) {
    if (!square(x, y)) return [];
    return (game.level.objects || []).filter(obj => obj.where === OBJ_FLOOR
        && obj.ox === x && obj.oy === y).reverse().map(obj => objectView(obj));
}

// phase2/extensions/API.md:1786-1791. Move the whole native floor stack.
export async function moveObject(oid, x, y) {
    if (!square(x, y) || !ACCESSIBLE(game.level.at(x, y).typ)) return false;
    const obj = game.level.objects.find(obj => obj.o_id === oid && obj.where === OBJ_FLOOR);
    if (!obj || obj.otyp === ONAMES.BOULDER || obj === game.u.uball || obj === game.u.uchain)
        return false;
    const ox = obj.ox, oy = obj.oy;
    obj_extract_self(obj);
    await place_object(obj, x, y);
    newsym(ox, oy);
    newsym(x, y);
    return true;
}

// Active-world lookup for the object APIs, including nested containers.
function findObject(oid) {
    function inChain(chain) {
        for (const obj of chain || []) {
            if (obj.o_id === oid) return obj;
            const found = inChain(obj.cobj);
            if (found) return found;
        }
        return null;
    }
    return inChain(game.invent) || inChain(game.level.objects)
        || inChain(game.level.buriedobjs)
        || game.level.monsters.map(mon => inChain(mon.minvent)).find(Boolean) || null;
}

// phase2/extensions/API.md:1702-1718. Only the calling module's box types.
export async function setLock(owner, oid, lock, known) {
    if (!['locked', 'unlocked', 'broken'].includes(lock))
        throw new TypeError('invalid box lock');
    if (known != null && typeof known !== 'boolean')
        throw new TypeError('lock knowledge must be boolean or null');
    const obj = findObject(oid);
    if (!obj || !Is_box(obj) || !extensionObjectType(obj.otyp)?.owners.includes(owner))
        return false;
    obj.olocked = Number(lock === 'locked');
    obj.obroken = Number(lock === 'broken');
    if (known != null) obj.lknown = Number(known);
    if (obj.where === OBJ_INVENT) update_inventory();
    else if (obj.where === OBJ_FLOOR) newsym(obj.ox, obj.oy);
    return true;
}

// phase2/extensions/API.md:1737-1754. Native useup/useupf own disposal.
export async function consume(oid) {
    const obj = findObject(oid);
    if (!obj) return false;
    let root = obj;
    while (root.where === OBJ_CONTAINED) root = root.ocontainer;
    if (root.where !== OBJ_INVENT && root.where !== OBJ_FLOOR) return false;
    if (obj.owornmask & ~W_WEAPONS) return false;

    // A consumed module artifact stays existent and known, without an origin.
    // Do not use artifact_origin: the native owner requires exactly one origin.
    if (extensionArtifactType(obj.oartifact)) {
        const flags = game.artiexist[obj.oartifact];
        flags.gift = flags.wish = flags.named = flags.viadip = 0;
        flags.lvldef = flags.bones = flags.rndm = 0;
    }
    if (obj.where === OBJ_INVENT) await useup(obj);
    else if (obj.where === OBJ_FLOOR) await useupf(obj, 1);
    else {
        if (obj.quan > 1) {
            obj.in_use = false;
            obj.quan--;
            obj.owt = weight(obj);
            container_weight(obj.ocontainer);
        } else {
            await obj_extract_self(obj);
            await obfree(obj);
        }
        if (root.where === OBJ_INVENT) update_inventory();
    }
    return true;
}

// phase2/extensions/API.md:1792-1800. Scheduling only; obj_delivery places it.
export async function sendObject(owner, oid, levelId) {
    const branch = game.extensionHost.registry.definitions.find(item => item.owner === owner);
    const to = branch?.definition.levels.some(level => level.id === levelId)
        ? find_level(levelId)?.dlevel : null;
    if (!to) throw new TypeError(`unknown object destination '${levelId}'`);
    if (on_level(to, game.u.uz)) return false;
    const obj = findObject(oid);
    if (!obj) return false;
    let root = obj;
    while (root.where === OBJ_CONTAINED) root = root.ocontainer;
    if (root.where !== OBJ_FLOOR) return false;
    const { ox, oy } = root;
    await obj_extract_self(obj);
    add_to_migration(obj);
    obj.ox = to.dnum;
    obj.oy = to.dlevel;
    obj.owornmask = MIGR_RANDOM | MIGR_NOBREAK;
    newsym(ox, oy);
    return true;
}

// phase2/extensions/API.md:1720-1735; src/sp_lev.c create_object().
export function markPrize(owner, oid) {
    const branch = game.extensionHost.registry.definitions.find(item => item.owner === owner
        && item.definition.nativeRole === 'sokoban');
    const achieveo = game.context.achieveo;
    if (!branch || achieveo?.soko_prize_oid || game.u.uachieved?.includes(11))
        return false; // include/you.h ACH_SOKO_PRIZE
    const obj = findObject(oid);
    if (!obj) return false;
    const prize = game.context.achieveo ||= {};
    prize.soko_prize_oid = obj.o_id;
    prize.soko_prize_otyp = obj.otyp;
    obj.nomerge = 1;
    return true;
}

// Shared validation happens before either floor creation or monster placement.
export function objectCreationSpec(spec) {
    if (!spec || typeof spec !== 'object' || typeof spec.id !== 'string')
        throw new TypeError('createObject requires an object id');
    const types = game.extensionHost?.types;
    let otyp = types?.objects.find(type => type.id === spec.id)?.index;
    if (otyp === undefined) {
        const name = spec.id.toLowerCase();
        for (let i = ONAMES.FIRST_OBJECT; i < NUM_OBJECTS; i++) {
            const base = obj_descr[i].oc_name;
            if (!base) continue; // C NULL-name entries are not object names.
            if (base.toLowerCase() === name
                || nativeObjectName(i).toLowerCase() === name) {
                otyp = i;
                break;
            }
        }
    }
    if (otyp === undefined) throw new TypeError(`unknown object '${spec.id}'`);
    const quantity = spec.quantity ?? 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new TypeError('quantity must be a positive safe integer');
    if (spec.spe !== undefined && (!Number.isInteger(spec.spe) || spec.spe < -128 || spec.spe > 127))
        throw new TypeError('spe must fit the native signed byte');
    if (spec.buc !== undefined && !['blessed', 'uncursed', 'cursed'].includes(spec.buc))
        throw new TypeError('invalid object beatitude');
    return { otyp, quantity };
}

export async function createObject(spec, x, y) {
    if (!spec || typeof spec !== 'object' || typeof spec.id !== 'string')
        throw new TypeError('createObject requires an object id');
    const floor = x !== undefined || y !== undefined;
    if (floor && !square(x, y)) throw new TypeError('invalid object square');
    const { otyp, quantity } = objectCreationSpec(spec);
    const types = game.extensionHost?.types;
    const artifact = spec.artifact === undefined ? null
        : types?.artifacts.find(type => type.id === spec.artifact);
    if (spec.artifact !== undefined && (!artifact || artifact.otyp !== otyp))
        throw new TypeError('artifact must belong to this object type');

    let obj = mksobj(otyp, false, false);
    obj.quan = quantity;
    if (spec.spe !== undefined) obj.spe = spec.spe;
    if (spec.buc === 'blessed') await bless(obj);
    else if (spec.buc === 'cursed') await curse(obj);
    else if (spec.buc === 'uncursed') await uncurse(obj);
    if (artifact) {
        if (exist_artifact(otyp, artifact.name)) {
            const flags = game.artiexist[artifact.index];
            const kept = !flags.gift && !flags.wish && !flags.named && !flags.viadip
                && !flags.lvldef && !flags.bones && !flags.rndm;
            if (!kept) {
                await obfree(obj);
                return null;
            }
            artifact_exists(obj, artifact.name, false, 0);
        }
        obj = await oname(obj, artifact.name, ONAME_LEVEL_DEF | ONAME_KNOW_ARTI);
        obj.dknown = obj.known = obj.rknown = 1;
        discover_artifact(obj.oartifact);
    }
    obj.owt = weight(obj);
    if (floor) {
        await place_object(obj, x, y);
        newsym(x, y);
    } else {
        obj = await hold_another_object(obj, 'Oops!  %s out of your grasp!',
            The(aobjnam(obj, 'slip')), null);
        if (!obj || obj.where !== OBJ_INVENT) return null;
    }
    return objectView(obj);
}
