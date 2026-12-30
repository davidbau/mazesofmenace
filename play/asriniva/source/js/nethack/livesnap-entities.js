// Object and Monster records (FIELDS.md sections 6 and 7): struct obj, struct monst,
// their oextra/mextra records, and the native lists that own them.
import { readSavedTerrain, writeSavedTerrain } from './livesnap-level.js';
import { record, coord, bits, store } from './livesnap-codec.js';
import {
    refId, entityLink, snap, nativeSpelling, decodeNativeText, entityNumber, enums,
    enumMask, maskKeys, objectTypes, enumIndex, enumKey, nativeLevel, transferLevel, invalid, invalidState
} from './livesnap-state.js';

// mextra records. Each also names its owner in parentMonster.
const petFields = {
    numbers: {lastDropDistance:'dropdist', apport:'apport', abuse:'abuse', revivals:'revivals', maximumHpPenalty:'mhpmax_penalty'},
    int64: {lastDropMove:'droptime', lastWhistleMove:'whistletime', hungryAtMove:'hungrytime'},
    flags: {heroTriedToKill:'killed_by_u'}
};
const guardFields = {
    numbers: {restoreCursor:'fcbeg', constructedLength:'fcend', warningCount:'warncnt', dropGoldDemandCount:'dropgoldcnt'},
    int64: {witnessFlags:'witness'},
    flags: {released:'gddone'}
};
const priestFields = {
    numbers: {cheapskateCount:'cheapskate_count'},
    int64: {lastIntoneMove:'intone_time', lastEnterMove:'enter_time', lastHostileMove:'hostile_time', lastPeacefulMove:'peaceful_time'},
    choices: {shrineAlignment:['shralign', 'alignment']}
};
const shopFields = {
    numbers: {breakSequence:'break_seq', visitCount:'visitct'},
    int64: {robbed:'robbed', credit:'credit', debit:'debit', loan:'loan'},
    flags: {following:'following', surcharge:'surcharge', dismissKops:'dismiss_kops', sequenceWasPeaceful:'seq_peaceful'},
    choices: {shopType:['shoptype', 'roomType']}
};
const bonesFields = {
    numbers: {experienceLevelAtDeath:'deathlevel', luck:'luck'},
    flags: {female:'female', demigod:'demigod', crowned:'crowned'},
    choices: {role:['role', 'role'], race:['race', 'race']}
};
const billFields = {int64: {unitPrice:'price', usedQuantity:'bquan'}, flags: {usedUp:'useup'}};
// mextra member for each wire Monster.extra record.
const monsterExtras = {shopkeeper:'eshk', priest:'epri', minion:'emin', pet:'edog', bones:'ebones', vaultGuard:'egd'};

const objectFields = {
    numbers: {weight:'owt', nutritionRemaining:'oeaten', timersAttached:'timed'},
    int64: {quantity:'quan', age:'age', wornMask:'owornmask'},
    flags: {blessed:'blessed', cursed:'cursed', knownExact:'known', knownDescription:'dknown', knownBuc:'bknown',
        knownErosionProof:'rknown', knownContents:'cknown', knownLock:'lknown', knownTrap:'tknown', unpaid:'unpaid',
        noCharge:'no_charge', lit:'lamplit', greased:'greased', globby:'globby', pickedUpPreviously:'pickup_prev', ghostly:'ghostly'}
};
const conditionFields = {
    numbers: {primaryDamage:'oeroded', secondaryDamage:'oeroded2', rechargeCount:'recharged'},
    flags: {damageProof:'oerodeproof', locked:'olocked', broken:'obroken', hazardActive:'otrapped'}
};
const monsterFields = {
    numbers: {hitPoints:'mhp', maximumHitPoints:'mhpmax', level:'m_lev', alignmentValue:'malign', movement:'movement',
        specialCooldown:'mspec_used', eatingTurns:'meating', tameness:'mtame', fleeTurns:'mfleetim', blindTurns:'mblinded',
        frozenTurns:'mfrozen'},
    int64: {lastMove:'mlstmv', strategy:'mstrategy', trapKnowledge:'mtrapseen', intrinsicResistances:'mintrinsics',
        extrinsicResistances:'mextrinsics', observedHeroResistances:'seen_resistance', wornMask:'misc_worn_check'},
    choices: {weaponPreference:['weapon_check', 'weaponCheck']}
};
const monsterStatuses = {flags: {female:'female', invisible:'minvis', invisibilityBlocked:'invis_blkd',
    intrinsicallyInvisible:'perminvis', cancelled:'mcan', buried:'mburied', undetected:'mundetected', canSee:'mcansee',
    revived:'mrevived', cloned:'mcloned', vengeful:'mavenge', fleeing:'mflee', sleeping:'msleeping', stunned:'mstun',
    canMove:'mcanmove', confused:'mconf', peaceful:'mpeaceful', trapped:'mtrapped', leashed:'mleashed',
    shopkeeper:'isshk', minion:'isminion', vaultGuard:'isgd', priest:'ispriest', wizard:'iswiz',
    temporarilyLit:'mtemplit', everSeen:'meverseen', currentlySpotted:'mspotted', wandExperienced:'mwandexp',
    generatedWithLevel:'mgenmklev'}};

// Native values in index order.
const losses = ['none', 'other', 'dropped', 'stolen', 'destroyed'];
const speeds = ['normal', 'slowed', 'fast'];
const genders = ['unspecified', 'female', 'male', 'neuter'];
const where = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating', 'buried', 'shop-bill', null, 'deleted'];
const appearanceKinds = ['self', 'map feature', 'object', 'monster'];
// Hero equipment and punishment wire slots, and the global object pointer for each.
const equipmentSlots = {
    primaryWeapon:'uwep', secondaryWeapon:'uswapwep', quiver:'uquiver', armor:'uarm', cloak:'uarmc',
    helmet:'uarmh', shield:'uarms', gloves:'uarmg', boots:'uarmf', shirt:'uarmu', amulet:'uamul',
    leftRing:'uleft', rightRing:'uright', facewear:'ublindf', skin:'uskin', ball:'uball', chain:'uchain'
};
const equipmentRef = id => entityLink('objects', id);
const objId = node => 'object:' + node.o_id;
const monId = node => 'monster:' + node.m_id;

export function levelAddress(env, dnum, dlevel) {
    const dungeon = env.globals.svd.dungeons[dnum], ledger = dungeon.ledger_start + dlevel;
    return {levelId:'level:' + ledger, ledger, depth:dungeon.depth_start + dlevel - 1,
        dungeon:env.dungeonKeys?.[dnum] ?? env.memory.readString(dungeon.dname.address)};
}
// Module object, monster and artifact types extend the ruleset enums.
export function typeIndex(env, group, key) {
    return env.extensionTypes?.find(group, key)?.cIndex ?? enumIndex(group, key);
}
export function typeKey(env, group, index) {
    return env.extensionTypes?.find(group, index)?.key ?? enumKey(group, index);
}

// oname and mgivenname. A configured pet name keeps its launch spelling.
function writeGivenName(env, name, original) {
    return name == null ? 0 : env.memory.cstring(nativeSpelling(name, original));
}
const readGivenName = (env, pointer) => decodeNativeText(env.memory.readString(pointer));

// A migrating object keeps its destination in ox/oy, its origin in omigr_from_*,
// the arrival mode and flags in owornmask, and target-species traits in corpsenm.
const MIGR_NOBREAK = 1024, MIGR_ARRIVAL_MASK = MIGR_NOBREAK - 1, MIGR_LEFTOVERS = 8192n;
function migrateObject(env, obj, placement, importing) {
    const flags = bits(importing, placement, importing ? enumIndex('migrationArrival', placement.arrival) : Number(obj.owornmask),
        MIGR_NOBREAK, 'doNotBreak', 'doNotScatter', 'toSpecies', 'leftovers');
    if (importing) {
        [obj.ox, obj.oy] = placement.destination ? nativeLevel(env, placement.destination.levelId) : [0, 0];
        [obj.omigr_from_dnum, obj.omigr_from_dlevel] = nativeLevel(env, placement.migrationOrigin.levelId);
        obj.owornmask = BigInt(flags);
        if (placement.toSpecies) obj.corpsenm = enumMask('migrationTrait', placement.migrationTraits);
    } else {
        placement.destination = obj.oy ? levelAddress(env, obj.ox, obj.oy) : null;
        placement.migrationOrigin = levelAddress(env, obj.omigr_from_dnum, obj.omigr_from_dlevel);
        placement.arrival = enumKey('migrationArrival', flags & MIGR_ARRIVAL_MASK);
        if (placement.toSpecies) placement.migrationTraits = maskKeys('migrationTrait', obj.corpsenm);
    }
}

// Object state kinds whose wire value is one choice stored in spe, in native spe order.
const countValues = [0, 1, 2, 3, 4, 5, 6, 7], flagValues = [false, true];
const speChoices = {
    towel:['wetness', countValues], candelabrum:['attachedCandles', countValues], 'stack variant':['stackVariant', countValues],
    'magic lamp':['djinniPresent', flagValues], venom:['createdByHero', flagValues],
    'light origin':['transformedFromSpecialLight', [true, false]],
    'special container':['specialContents', ['ordinary', "Schrodinger's cat", 'royal coffers']],
    'scare monster scroll':['pickupState', ['untouched', 'picked up']],
    'mail scroll':['provenance', ['normal', 'bones or wish', 'written']]
};
const requiredSpecies = ['corpse', 'statue', 'figurine'];
export const speciesObjects = [...requiredSpecies, 'egg', 'tin'];
// Highest spe each kind models. Other spe values travel in unmodeledState.
const maxSpe = {corpse:3, figurine:3, statue:7, egg:2, tin:1, 'candy wrapper':enums.candyWrapper.length};

// struct obj overloads spe, corpsenm and usecount by object kind (the ruleset's
// stateKind). A raw value the kind does not model goes to unmodeledState.<field>.
function objectState(env, obj, row, placement, importing) {
    const type = importing ? row.type : obj.otyp;
    const def = env.extensionTypes?.find('object', type) ?? (importing ? objectTypes.byKey : objectTypes.byIndex).get(type);
    if (importing) importObjectIdentity(env, obj, row, def);
    else exportObjectIdentity(env, obj, row, def, placement);
    record(obj, row, objectFields, importing);
    if (!importing) row.nameSource = row.extra.givenName == null ? 'none' : row.artifact ? 'artifact' : row.ghostly ? 'bones' : 'player';
    record(obj, row.condition, conditionFields, importing);
    const migrating = placement.kind === 'migrating';
    if (!importing && migrating) {
        migrateObject(env, obj, placement, false);
        row.wornMask = '0';
    }
    // Species-targeted delivery owns corpsenm until the object reaches its recipient.
    const {toSpecies} = placement;
    const corpsenm = importing ? row.unmodeledState?.corpsenm : toSpecies ? -1 : obj.corpsenm;
    const baseType = def.baseIndex == null ? def.key : enumKey('object', def.baseIndex);
    if (!importing) exportUnmodeledConditions(obj, row, def, baseType);
    const stored = transferObjectKind(env, obj, row, def, baseType, corpsenm, importing);
    const saddle = baseType === 'saddle' && !toSpecies && !migrating;
    const carrier = transferSaddleHistory(obj, row, saddle, corpsenm, importing);
    if (importing) {
        store(obj, 'corpsenm', carrier ?? stored);
        for (const [key, value] of Object.entries(row.unmodeledState ?? {})) {
            // next_boulder is a push-time flag that must be clear at a checkpoint.
            if (key === 'corpsenm' && baseType === 'boulder' && value) invalid('boulder push flag');
            store(obj, key, value);
        }
        if (migrating) migrateObject(env, obj, placement, true);
    } else if (!toSpecies && baseType !== 'boulder' && corpsenm !== (carrier ?? stored)) {
        // Migration traits and the temporary next_boulder flag have no raw wire value.
        preserveRaw(obj, row, 'corpsenm');
    }
}

function importObjectIdentity(env, obj, row, def) {
    obj.otyp = def.cIndex;
    obj.oclass = enumIndex('objectClass', def.class);
    obj.where = where.indexOf(row.placement.kind);
    obj.o_id = entityNumber(row.id, 'object');
    if (!losses.includes(row.lossReason)) invalidState('lossReason ' + row.lossReason);
    obj.how_lost = losses.indexOf(row.lossReason);
    obj.invlet = row.inventoryLetter.charCodeAt(0) || 0;
    obj.oartifact = row.artifact ? typeIndex(env, 'artifact', row.artifact) : 0;
    [obj.ox, obj.oy] = row.position ?? [0, 0];
    const {extra} = row, name = writeGivenName(env, extra.givenName);
    if (!name && !extra.associatedIdentity && !extra.billingWeight && !extra.attachedMonster) return;
    obj.oextra = env.invoke('newoextra');
    if (extra.attachedMonster) {
        env.invoke('newomonst', obj.address);
        monsterState(env, obj.oextra.omonst, extra.attachedMonster, true, 'remnant');
    }
    if (name) obj.oextra.oname = name;
    obj.oextra.omid = extra.associatedIdentity ? entityNumber(extra.associatedIdentity, 'monster') : extra.billingWeight ?? 0;
}

function exportObjectIdentity(env, obj, row, def, placement) {
    Object.assign(row, {id:objId(obj), type:def.key, placement,
        inventoryLetter:obj.invlet ? String.fromCharCode(obj.invlet & 255) : '',
        lossReason:losses[obj.how_lost], propertiesMask:'0', condition:{}, extra:{}});
    if (placement.kind === 'floor' || placement.kind === 'buried') row.position = [obj.ox, obj.oy];
    if (obj.oartifact) row.artifact = typeKey(env, 'artifact', obj.oartifact);
    const {oextra} = obj;
    if (oextra?.omonst) monsterState(env, oextra.omonst, row.extra.attachedMonster = {}, false, 'remnant');
    if (oextra?.oname) row.extra.givenName = readGivenName(env, oextra.oname);
    if (oextra?.omid) {
        if (obj.globby) row.extra.billingWeight = oextra.omid;
        else row.extra.associatedIdentity = 'monster:' + oextra.omid;
    }
}

const hasStudyCount = kind => kind === 'novel' || kind === 'spellbook study';
function preserveRaw(obj, row, field) {
    (row.unmodeledState ??= {})[field] = obj[field];
}
function exportUnmodeledConditions(obj, row, def, baseType) {
    if (obj.bypass) preserveRaw(obj, row, 'bypass');
    if (obj.usecount && !hasStudyCount(def.stateKind)) preserveRaw(obj, row, 'usecount');
    for (const [name, field, meaningful] of [
        ['locked', 'olocked', ['large box', 'chest', 'ice box'].includes(baseType)],
        ['broken', 'obroken', def.conditionSemantics.broken !== 'none'],
        ['hazardActive', 'otrapped', def.conditionSemantics.hazard !== 'none'],
    ]) {
        if (!meaningful && obj[field]) {
            delete row.condition[name];
            preserveRaw(obj, row, field);
        }
    }
}

function transferObjectKind(env, obj, row, def, baseType, corpsenm, importing) {
    const kind = def.stateKind, required = requiredSpecies.includes(kind);
    const {toSpecies} = row.placement;
    let stored = -1;
    if (speciesObjects.includes(kind)) {
        // Module objects can start at NON_PM even when the wire requires a species.
        const fallback = required && def.baseIndex != null ? 0 : -1;
        if (importing) {
            if (row.species) stored = typeIndex(env, 'monster', row.species);
        } else {
            stored = corpsenm >= 0 ? corpsenm : fallback;
            if (stored >= 0) row.species = typeKey(env, 'monster', stored);
        }
    } else if (row.globby && baseType.startsWith('glob of ')) stored = enumIndex('monster', baseType.slice(8));
    // Stock gems can start at zero or NON_PM. Both omit the field on the wire.
    else if (baseType === 'boulder' || baseType === 'loadstone'
        || (baseType === row.type && def.class === 'gem' && (importing || corpsenm === 0))) stored = 0;
    // spe: a debug wish can exceed the kind's range. Out-of-range values keep the default.
    const choice = speChoices[kind], raw = importing ? row.unmodeledState?.spe : obj.spe;
    const defaultSpe = Number(kind === 'candy wrapper');
    const low = kind === 'tin' && row.species ? -enums.tinPreparation.length : defaultSpe;
    const high = choice ? choice[1].length - 1 : maxSpe[kind] ?? 0;
    const spe = raw >= low && raw <= high ? raw : defaultSpe;
    const numericSpe = kind === 'enchantment' || kind === 'charges';
    if (numericSpe) {
        if (importing) store(obj, 'spe', row[kind] ?? 0);
        else if (obj.spe) row[kind] = obj.spe;
    } else if (kind === 'egg') {
        if (importing) obj.spe = row.laidByHero ? 1 : row.royalJellyUpgraded ? 2 : 0;
        else if (spe) row[spe === 1 ? 'laidByHero' : 'royalJellyUpgraded'] = true;
    } else if (required) {
        // Corpse, statue and figurine spe: gender in the low two bits, CORPSTAT_HISTORIC 4.
        if (importing) obj.spe = genders.indexOf(row.gender ?? 'unspecified') + (row.historic ? 4 : 0);
        else {
            if (spe & 3) row.gender = genders[spe & 3];
            if (kind === 'statue' && spe & 4) row.historic = true;
            if (kind === 'corpse' && obj.recharged) row.condition.onIce = true;
        }
    } else if (hasStudyCount(kind)) {
        if (importing) obj.usecount = row.studyCount ?? 0;
        else if (obj.usecount) row.studyCount = obj.usecount;
        if (kind === 'novel') {
            if (!importing && !toSpecies && corpsenm) row.novelIndex = corpsenm;
            stored = row.novelIndex ?? 0;
        }
    } else if (kind === 'potion origin') {
        if (!importing && corpsenm === 1) row.fromSink = true;
        stored = Number(!!row.fromSink);
    } else if (kind === 'tin') {
        // Tin spe: 1 spinach, -1-preparation for a prepared tin, otherwise 0.
        if (importing) obj.spe = row.tinContents === 'spinach' ? 1 : row.preparation ? -1 - enumIndex('tinPreparation', row.preparation) : 0;
        else {
            row.tinContents = spe === 1 ? 'spinach' : row.species ? 'monster' : 'empty';
            if (spe < 0) row.preparation = enumKey('tinPreparation', -spe - 1);
        }
    } else if (kind === 'fruit') {
        if (importing) obj.spe = entityNumber(row.fruit, 'fruit');
        else if (env.invoke('fruit_from_indx', obj.spe)) row.fruit = 'fruit:' + obj.spe;
        else {
            row.fruit = 'fruit:' + env.globals.svc.context.current_fruit;
            preserveRaw(obj, row, 'spe');
        }
    } else if (kind === 'candy wrapper') {
        if (importing) obj.spe = enumIndex('candyWrapper', row.wrapper);
        else row.wrapper = enumKey('candyWrapper', spe);
    } else if (kind === 'leash') {
        // A leash's corpsenm is its leashed monster's m_id.
        if (!importing && !toSpecies && corpsenm && !(corpsenm === -1 && def.baseIndex != null))
            row.leashedMonster = entityLink('monsters', 'monster:' + (corpsenm >>> 0));
        stored = row.leashedMonster ? entityNumber(refId(row.leashedMonster), 'monster') | 0 : 0;
    } else if (choice) {
        const [key, values] = choice, fallback = kind === 'light origin' ? false : values[0];
        if (importing) obj.spe = values.indexOf(row[key] ?? fallback);
        else if (values[spe] !== fallback) row[key] = values[spe];
    }
    if (!importing && !numericSpe && kind !== 'fruit' && raw !== spe) preserveRaw(obj, row, 'spe');
    return stored;
}

const W_SADDLE = 0x100000n;
function transferSaddleHistory(obj, row, saddle, corpsenm, importing) {
    const {placement} = row, history = row.extensions?.[snap.saddleHistory];
    const wornBy = saddle && placement.kind === 'monster-inventory' && (obj.owornmask & W_SADDLE) && placement.monster.$ref;
    if (importing) return history ? entityNumber(history.formerCarrier, 'monster') | 0 : undefined;
    if (!saddle || !corpsenm || corpsenm === -1) return;
    const formerCarrier = 'monster:' + (corpsenm >>> 0);
    if (wornBy && wornBy !== '#/entities/monsters/' + formerCarrier) return;
    (row.extensions ??= {})[snap.saddleHistory] = {formerCarrier};
    return corpsenm;
}

function monsterData(env, mon) {
    if (!mon.mextra) mon.mextra = env.invoke('newmextra');
    return mon.mextra;
}

function monsterExtra(env, mon, row, importing) {
    const {extra} = row, globals = env.globals;
    if (importing) {
        // The starting pet's name keeps the bytes of its catname, dogname or horsename option.
        const {startingpet_mid:pet, startingpet_typ:petType} = globals.svc.context;
        const petNames = {kitten:globals.gc.catname, 'little dog':globals.gd.dogname, pony:globals.gh.horsename};
        const option = mon.m_id && mon.m_id === pet && petNames[typeKey(env, 'monster', petType)];
        const name = writeGivenName(env, extra.givenName, option ? env.memory.readString(option.address) : undefined);
        if (name) monsterData(env, mon).mgivenname = name;
    } else if (mon.mextra?.mgivenname) extra.givenName = readGivenName(env, mon.mextra.mgivenname);
    const level = (native, wire, key) => transferLevel(env, native, wire, key, importing);
    // Room fields store a room index, by default offset by ROOMOFFSET 3.
    const room = (native, field, wire, key, bias = 3) => {
        if (importing) native[field] = Number(wire[key].slice(5)) + bias;
        else wire[key] = 'room:' + (native[field] - bias);
    };
    for (const [key, field] of Object.entries(monsterExtras)) {
        if (importing ? !extra[key] : !mon.mextra?.[field]) continue;
        const wire = importing ? extra[key] : (extra[key] = {parentMonster:row.id}), mx = monsterData(env, mon);
        if (importing) mx[field] = env.views.allocate('struct ' + field);
        const native = mx[field];
        if (importing) native.parentmid = mon.m_id;
        if (key === 'pet') {
            record(native, wire, petFields, importing);
            coord(importing, native.ogoal, wire, 'previousGoal');
        } else if (key === 'vaultGuard') {
            record(native, wire, guardFields, importing);
            level(native.gdlevel, wire, 'homeLevel');
            room(native, 'vroom', wire, 'vaultRoom', 0);
            coord(importing, native, wire, 'goal', 'gdx', 'gdy');
            coord(importing, native, wire, 'previousPosition', 'ogx', 'ogy');
            // The fake corridor cells up to fcend.
            for (let i = 0; i < native.fcend; i++) {
                const cell = native.fakecorr[i];
                if (importing) {
                    const entry = wire.fakeCorridor[i];
                    [cell.fx, cell.fy] = entry.position;
                    [cell.ftyp, cell.flags] = writeSavedTerrain(entry.state);
                } else (wire.fakeCorridor ??= []).push({position:[cell.fx, cell.fy], state:readSavedTerrain(cell.ftyp, cell.flags)});
            }
        } else if (key === 'bones') {
            if (importing) native.mnum = typeIndex(env, 'monster', wire.species);
            else wire.species = typeKey(env, 'monster', native.mnum);
            record(native.oldalign, wire.oldAlignment ??= {}, {numbers: {record:'record', abuse:'abuse'}, choices: {type:['type', 'alignment']}}, importing);
            record(native, wire, bonesFields, importing);
        } else if (key === 'minion') {
            record(native, wire, {flags: {renegade:'renegade'}, choices: {alignment:['min_align', 'alignment']}}, importing);
        } else if (key === 'priest') {
            room(native, 'shroom', wire, 'shrineRoom');
            coord(importing, native.shrpos, wire, 'shrinePosition');
            level(native.shrlevel, wire, 'shrineLevel');
            record(native, wire, priestFields, importing);
        } else shopkeeperExtra(env, native, wire, importing, room, level);
    }
    transferAppearance(env, mon, row.appearance, importing);
}

function shopkeeperExtra(env, eshk, wire, importing, room, level) {
    const {memory} = env;
    room(eshk, 'shoproom', wire, 'shopRoom');
    coord(importing, eshk.shk, wire, 'homePosition');
    coord(importing, eshk.shd, wire, 'doorPosition');
    level(eshk.shoplevel, wire, 'shopLevel');
    record(eshk, wire, shopFields, importing);
    // A customer named like the hero keeps the hero's plname bytes.
    const player = memory.readString(env.globals.svp.plname.address);
    for (const [key, field, original] of [['customerName', 'customer', player], ['shopkeeperName', 'shknam']]) {
        if (importing) memory.writeString(eshk[field].address, nativeSpelling(wire[key], original));
        else wire[key] = decodeNativeText(memory.readString(eshk[field].address));
    }
    // bill_p is -1000 while the shopkeeper must recheck who is in the shop (ESHK billing).
    const billPointer = env.ctypes.locate('struct eshk', eshk.address, 'bill_p').at, {view} = memory;
    if (importing) {
        eshk.billct = wire.bill?.length ?? 0;
        view.setBigInt64(billPointer, wire.occupancyRecheckPending ? -1000n : BigInt(eshk.bill.address), true);
    } else if (view.getBigInt64(billPointer, true) === -1000n) wire.occupancyRecheckPending = true;
    for (let i = 0; i < eshk.billct; i++) {
        const native = eshk.bill[i], entry = importing ? wire.bill[i] : {};
        if (importing) native.bo_id = entityNumber(entry.objectId, 'object');
        else entry.objectId = 'object:' + native.bo_id;
        record(native, entry, billFields, importing);
        if (!importing) (wire.bill ??= []).push(entry);
    }
}

// m_ap_type: the disguise kind in the low three bits, M_AP_F_DKNOWN 8.
// mcorpsenm qualifies an altar, slime mold or species object disguise.
export function transferAppearance(env, mon, appearance, importing) {
    const kind = importing ? appearanceKinds.indexOf(appearance.kind) : mon.m_ap_type & 7;
    const group = kind === 1 ? 'mapSymbol' : appearanceKinds[kind];
    if (importing) {
        mon.m_ap_type = kind + (appearance.descriptionKnown ? 8 : 0);
        mon.mappearance = kind ? typeIndex(env, group, appearance.value) : 0;
    } else {
        appearance.kind = appearanceKinds[kind];
        appearance.value = kind ? typeKey(env, group, mon.mappearance) : null;
        if (mon.m_ap_type & 8) appearance.descriptionKnown = true;
    }
    const object = kind === 2 ? env.extensions?.installed?.baseKey('object', appearance.value) ?? appearance.value : null;
    if (appearance.value === 'altar') {
        if (importing) monsterData(env, mon).mcorpsenm = enumIndex('alignmentMask', appearance.altarAlignment);
        else appearance.altarAlignment = enumKey('alignmentMask', mon.mextra?.mcorpsenm ?? 0);
    } else if (object === 'slime mold') {
        if (importing) monsterData(env, mon).mcorpsenm = entityNumber(appearance.fruit, 'fruit');
        else appearance.fruit = 'fruit:' + mon.mextra.mcorpsenm;
    } else if (speciesObjects.includes(object)) {
        if (importing) {
            if (appearance.objectSpecies) monsterData(env, mon).mcorpsenm = typeIndex(env, 'monster', appearance.objectSpecies);
        } else if (mon.mextra && mon.mextra.mcorpsenm >= 0) appearance.objectSpecies = typeKey(env, 'monster', mon.mextra.mcorpsenm);
    }
}

// mstate bits (monst.h). The transit flags follow MON_BUBBLEMOVE.
const MON_OFFMAP = 1, MON_DETACH = 2, MON_MIGRATING = 4, MON_LIMBO = 8, MON_BUBBLEMOVE = 16, MON_TRANSIT_FLAGS = 0x1f0;
const placementBits = {floor:0, following:0, detached:MON_OFFMAP, deleted:MON_DETACH, migrating:MON_MIGRATING,
    limbo:MON_LIMBO | MON_MIGRATING};
function monsterPlacement(chain, state, hp) {
    if (state & MON_LIMBO) return 'limbo';
    if (chain === 'following' || chain === 'migrating') return chain;
    if (state & MON_DETACH) return hp <= 0 ? 'deleted' : 'detached';
    return state & MON_OFFMAP ? 'detached' : 'floor';
}
// Native wormno zero can mean no worm or a detached tail with no segments.
// Allocation identity survives Undo but cannot alias a later occupant of the address.
const emptyTails = new WeakSet();

// chainKind is the native list holding the monster, or 'remnant' for a corpse's or statue's omonst.
function monsterState(env, mon, row, importing, chainKind = 'floor') {
    let state = Number(mon.mstate);
    if (importing) {
        mon.m_id = entityNumber(row.id, 'monster');
        mon.mnum = typeIndex(env, 'monster', row.species);
        // get_mtraits supplies the species pointer when an object revives.
        if (chainKind !== 'remnant') mon.data = env.speciesAddress(mon.mnum);
        mon.cham = row.originalShapechangerSpecies ? typeIndex(env, 'monster', row.originalShapechangerSpecies) : -1;
        mon.mspeed = speeds.indexOf(row.speed);
        mon.permspeed = speeds.indexOf(row.intrinsicSpeed);
    } else {
        Object.assign(row, {id:monId(mon), species:typeKey(env, 'monster', mon.mnum), placement:monsterPlacement(chainKind, state, mon.mhp),
            track:[], speed:speeds[mon.mspeed], intrinsicSpeed:speeds[mon.permspeed],
            appearance:{}, wormState:{kind:'none'}, transitState:{}, statuses:{}, extra:{}});
        if (mon.cham >= 0) row.originalShapechangerSpecies = typeKey(env, 'monster', mon.cham);
    }
    if (importing ? row.position : mon.mx || mon.my) coord(importing, mon, row, 'position', 'mx', 'my');
    coord(importing, mon.mgoal, row, 'goal');
    const placed = placementBits[row.placement], migrating = !!(placed & MON_MIGRATING);
    state = bits(importing, row.transitState, importing ? placed : state,
        MON_BUBBLEMOVE, 'bubbleMoving', 'endgameFree', 'endgameMigrating', 'obliterate', 'stillArriving');
    if (importing) {
        mon.mstate = BigInt(row.unmodeledState?.mstate ?? state);
        mon.migflags = row.speciesLeftovers ? MIGR_LEFTOVERS : 0n;
    } else {
        // A living detached monster may have MON_DETACH instead of MON_OFFMAP, or both.
        if ((state & ~MON_TRANSIT_FLAGS) !== placed) row.unmodeledState = {mstate:state};
        if (mon.migflags & MIGR_LEFTOVERS) row.speciesLeftovers = true;
    }
    // Migration reuses mux/muy for the destination and mtrack for arrival details.
    const track = mon.mtrack;
    if (migrating) {
        coord(importing, track[1], row, 'preferredPosition');
        record(track[0], row, {choices: {arrivalMode:['x', 'migrationArrival']}}, importing);
        const origin = bits(importing, row, importing ? 0 : track[0].y, 1, 'arrivingFromDeeperLevel', 'originWasWizardTower');
        if (importing) {
            [mon.mux, mon.muy] = nativeLevel(env, row.destinationLevel);
            track[0].y = origin;
            [track[2].x, track[2].y] = nativeLevel(env, row.originLevel.levelId);
        } else {
            row.believedHeroPosition = [0, 0];
            row.destinationLevel = levelAddress(env, mon.mux, mon.muy).levelId;
            row.originLevel = levelAddress(env, track[2].x, track[2].y);
        }
    } else {
        coord(importing, mon, row, 'believedHeroPosition', 'mux', 'muy');
        const count = importing ? row.track?.length ?? 0 : track.length;
        for (let i = 0; i < count; i++) coord(importing, track[i], row.track, i);
    }
    const worm = row.wormState, detached = migrating || row.placement === 'following';
    const block = detached && env.memory.live.get(mon.address);
    if (importing ? worm.kind !== 'none' : mon.wormno || emptyTails.has(block)) {
        if (importing) {
            mon.wormno = worm.segmentCount ?? entityNumber(worm.wormId, 'worm');
            if (!mon.wormno) emptyTails.add(block);
        } else row.wormState = detached ? {kind:'detached segments', segmentCount:mon.wormno} : {kind:'level worm', wormId:'worm:' + mon.wormno};
    }
    monsterExtra(env, mon, row, importing);
    record(mon, row, monsterFields, importing);
    record(mon, row.statuses, monsterStatuses, importing);
    const I_SPECIAL = 0x20000000n;
    if (importing && row.gearRecheckPending) mon.misc_worn_check |= I_SPECIAL;
    else if (!importing && mon.misc_worn_check & I_SPECIAL) {
        row.gearRecheckPending = true;
        row.wornMask = String(mon.misc_worn_check & ~I_SPECIAL);
    }
}

function* chain(head, link) {
    for (let node = head; node; node = link(node)) yield node;
}
function restoreObject(env, row) {
    const obj = env.views.allocate('struct obj');
    objectState(env, obj, row, row.placement, true);
    return obj;
}

// Depth-first in native order. Save siblings before children so a deep
// container never needs a JavaScript call frame per object.
export function* objectTree(root) {
    const pending = [[root]];
    while (pending.length) {
        const pair = pending.pop(), [obj, parent] = pair;
        yield pair;
        if (parent && obj.nobj) pending.push([obj.nobj, parent]);
        if (obj.cobj) pending.push([obj.cobj, obj]);
    }
}

// Rebuild only the designated container on a discarded level.
export function restoreStashTree(env, rows, root) {
    const box = restoreObject(env, root), pending = [[box, root]];
    while (pending.length) {
        const [obj, row, index = 0, last] = pending.pop();
        const ids = row.contents;
        if (!ids?.length) continue;
        const item = rows[ids[index]], child = restoreObject(env, item);
        child.v.v_ocontainer = obj;
        if (last) last.nobj = child;
        else obj.cobj = child;
        if (index + 1 < ids.length) pending.push([obj, row, index + 1, child]);
        if (item.contents) pending.push([child, item]);
    }
    return box;
}

// Export every object and monster list into wire records and ordering arrays.
// levelOnly reads just the current level, for a departing level's part.
export function readEntities(env, levelId, {stashFilter, levelOnly = !!stashFilter, levelEntities = {}, levelOrdering = {}} = {}) {
    const {globals, views} = env, {gm} = globals;
    const level = globals.svl.level, globalEntities = {}, equipment = {}, punishment = {};
    const globalOrdering = {};
    const seenObjects = new Set(), cells = {};
    const stylus = !levelOnly && globals.svc.context.engraving.stylus?.address;
    let engravingStylus;
    function objects(head, placement, entities = globalEntities) {
        const ids = [];
        for (const root of chain(head, obj => obj.nobj)) {
            if (stashFilter && !stashFilter(root)) continue;
            // obfree can transfer a merged object's ID to the survivor.
            if (placement.kind === 'deleted' && seenObjects.has(objId(root))) continue;
            for (const [obj, parent] of objectTree(root)) {
                const id = objId(obj), row = {};
                seenObjects.add(id);
                const container = parent && objId(parent);
                (container ? entities.objects[container].contents : ids).push(id);
                if (obj.address === stylus && env.memory.live.get(stylus) === env.engravingStylusAllocation)
                    engravingStylus = entityLink('objects', id, entities === levelEntities ? levelId : '');
                (entities.objects ??= {})[id] = row;
                const where = container ? {kind:'contained', container:equipmentRef(container)}
                    : typeof placement === 'function' ? placement(obj) : placement;
                objectState(env, obj, row, where, false);
                if (where.kind === 'floor') cells[80 * row.position[1] + row.position[0]] = row.position;
                if (obj.cobj) row.contents = [];
            }
        }
        return ids;
    }
    const free = {kind:'free'};
    const suspendedInventory = levelOnly ? [] : objects(globals.gg.gmst_invent, free);
    const inventory = levelOnly ? [] : objects(globals.gi.invent, {kind:'hero-inventory'});
    for (const [list, head, kind] of [['floorObjects', level.objlist, 'floor'], ['buriedObjects', level.buriedobjlist, 'buried']]) {
        if (head) levelOrdering[list] = objects(head, {kind, level:levelId}, levelEntities);
    }
    // Only the roots are filtered. Each retained container owns its whole subtree.
    if (stashFilter) return {levelEntities};
    if (!levelOnly) {
        // Ball, chain and other objects that are on no list.
        const loose = piece => {
            if (piece && piece.where === 0 && !seenObjects.has(objId(piece))) objects(piece, free);
        };
        for (const [key, name] of Object.entries(equipmentSlots)) {
            const item = views.record('struct obj', env.transport.pointer(env.requireGlobal(name)));
            if (!item) continue;
            const id = objId(item);
            if (key === 'ball' || key === 'chain') {
                loose(item);
                punishment[key] = entityLink('objects', id, owner('objects', id));
            } else equipment[key] = equipmentRef(id);
        }
        for (const [piece, block] of env.looseObjects ?? [])
            if (env.memory.live.get(piece.address) === block) loose(piece);
        if (globals.gu.unweapon) equipment.showBashingReminder = true;
    }
    const lists = [[level.monlist, 'floor', 'monsters', levelEntities, levelOrdering]];
    if (!levelOnly) {
        lists.push([gm.migrating_mons, 'migrating', 'migratingMonsters'], [gm.mydogs, 'following', 'followersInTransit']);
        if (gm.migrating_objs) globalOrdering.migratingObjects = objects(gm.migrating_objs, () => ({kind:'migrating'}));
    }
    const wormSlots = [];
    for (const [head, placement, list, entities = globalEntities, ordering = globalOrdering] of lists) {
        for (const mon of chain(head, node => node.nmon)) {
            // savelev purges dead non-guards after departure capture.
            if (levelOnly && globals.iflags.purge_monsters && mon.mhp < 1 && !mon.isgd) continue;
            const row = {};
            monsterState(env, mon, row, false, placement);
            if (levelOnly) {
                // savelev zeroes mtemplit in savemon and clears priest visit times in savemonchn.
                delete row.statuses.temporarilyLit;
                if (mon.ispriest && row.extra.priest) {
                    row.extra.priest.lastIntoneMove = '0';
                    row.extra.priest.lastEnterMove = '0';
                    row.extra.priest.lastHostileMove = '0';
                    row.extra.priest.lastPeacefulMove = '0';
                }
            }
            (entities.monsters ??= {})[row.id] = row;
            if (row.wormState.kind === 'level worm') {
                const id = row.wormState.wormId, slot = mon.wormno;
                (entities.worms ??= {})[id] = env.withWormSegments(worms => ({
                    id, monster:entityLink('monsters', row.id),
                    segments:Array.from(chain(worms.wtails[slot], seg => seg.nseg), seg => [seg.wx, seg.wy]),
                    nextGrowthMove:String(worms.wgrowtime[slot])
                }));
                wormSlots[slot] = id;
            }
            if (mon.minvent) row.inventory = objects(mon.minvent, {kind:'monster-inventory', monster:entityLink('monsters', row.id)}, entities);
            if (mon.mw) row.wielded = equipmentRef(objId(mon.mw));
            (ordering[list] ??= []).push(row.id);
        }
    }
    if (wormSlots.length) levelOrdering.worms = wormSlots.filter(Boolean);
    // Used-up bill objects belong to the shopkeeper whose bill lists them.
    const billed = new Map();
    for (const mon of Object.values(levelEntities.monsters ?? {}))
        for (const entry of mon.extra.shopkeeper?.bill ?? []) if (entry.usedUp) billed.set(entry.objectId, mon.id);
    if (globals.gb.billobjs) globalOrdering.billObjects = objects(globals.gb.billobjs,
        obj => ({kind:'shop-bill', shopkeeper:entityLink('monsters', billed.get(objId(obj)), levelId)}));
    if (!levelOnly) objects(globals.go.objs_deleted, {kind:'deleted'});
    // Integer keys enumerate occupied cells in row-major order.
    for (const at of Object.values(cells)) {
        const head = level.objects[at[0]][at[1]];
        (levelOrdering.piles ??= []).push({at, objects:Array.from(chain(head, obj => obj.v.v_nexthere), objId)});
    }
    function owner(kind, id) {
        return levelEntities[kind]?.[id] ? levelId : '';
    }
    // u.bc_order (BCPOS_DIFFER 0, BCPOS_CHAIN 1, BCPOS_BALL 2) keeps its value after a sighted drag
    // separates the pieces, and a later blind drag still reads it.
    const order = [, ['ball','chain'], ['chain','ball']][globals.u.bc_order];
    if (order && punishment.ball && punishment.chain) punishment.displayOrder = order;
    return {owner, hero:{inventory, equipment, punishment}, suspendedInventory, globalEntities, globalOrdering, engravingStylus};
}

// Import the level part's and global entities, then link every native list.
export function writeEntities(env, saved, levelPart) {
    const {billObjects, billRecords} = saved.queues.get(levelPart.levelId);
    const active = levelPart === saved.currentLevel, source = saved.global;
    const {hero, ordering, tutorial, entities} = active ? source : {hero:{equipment:{}}, ordering:{}};
    const suspended = tutorial?.suspension?.hero.inventory;
    const {globals, views} = env, level = globals.svl.level;
    const monsters = new Map(), objects = new Map(), deleted = [];
    for (const part of [{objects:billRecords, monsters:entities?.monsters}, levelPart.entities]) {
        for (const [id, row] of Object.entries(part.objects ?? {})) {
            const obj = restoreObject(env, row);
            const prizes = source.commandContext?.achievementTracking;
            if (id === prizes?.sokobanPrize || id === prizes?.minesPrize) obj.nomerge = 1;
            objects.set(id, obj);
            if (row.placement.kind === 'deleted') deleted.push(id);
            if (row.placement.kind === 'free' && !suspended?.includes(id))
                (env.looseObjects ??= []).push([obj, env.memory.live.get(obj.address)]);
        }
        for (const [id, row] of Object.entries(part.monsters ?? {})) {
            const mon = views.allocate('struct monst');
            monsterState(env, mon, row, true, row.placement);
            monsters.set(id, mon);
        }
    }
    // Link wire ids head first. Piles use a second, independent link.
    const link = (ids = [], registry, assign) => {
        // A repeated id would make the native list a cycle.
        if (new Set(ids).size !== ids.length) invalidState('repeated list entry');
        return ids.reduceRight((next, id) => {
            const node = registry.get(id);
            assign(node, next, id);
            return node;
        }, 0);
    };
    const chainObjects = (ids, field, parent) => link(ids, objects, (obj, next) => {
        obj.nobj = next;
        if (field) obj.v[field] = parent;
    });
    if (deleted.length) globals.go.objs_deleted = chainObjects(deleted);
    if (suspended) globals.gg.gmst_invent = chainObjects(suspended);
    globals.gi.invent = chainObjects(hero.inventory);
    level.objlist = chainObjects(levelPart.ordering.floorObjects);
    level.buriedobjlist = chainObjects(levelPart.ordering.buriedObjects);
    const {gm} = globals, steed = refId(hero.riding?.steed);
    function restoreWorm(mon, row, onMap) {
        const slot = mon.wormno;
        env.withWormSegments(worms => {
            let last;
            for (const [x, y] of row.segments) {
                const seg = worms.newseg();
                seg.nseg = 0;
                [seg.wx, seg.wy] = [x, y];
                if (last) last.nseg = seg;
                else worms.wtails[slot] = seg;
                last = seg;
            }
            worms.wheads[slot] = last;
            worms.wgrowtime[slot] = BigInt(row.nextGrowthMove);
        });
        // place_wsegs also rewrites the head helper. Off-map tails retain their saved coordinates.
        if (onMap) env.invoke('place_wsegs', Number(mon), 0);
    }
    const chainMonsters = (ids, part) => link(ids, monsters, (mon, next, id) => {
        mon.nmon = next;
        const row = part.monsters[id];
        mon.minvent = chainObjects(row.inventory, 'v_ocarry', mon);
        if (row.wielded) mon.mw = objects.get(refId(row.wielded));
        const onMap = id !== steed && row.placement === 'floor';
        if (onMap) level.monsters[mon.mx][mon.my] = mon;
        if (row.wormState.kind === 'level worm') restoreWorm(mon, part.worms[row.wormState.wormId], onMap);
        if (part === levelPart.entities) {
            if (row.placement === 'deleted' && !mon.isgd) globals.iflags.purge_monsters++;
            globals.gp.pending_terrain_effects |= Number(mon.mstate) & 0x70000000;
        }
    });
    globals.iflags.purge_monsters = 0;
    globals.gp.pending_terrain_effects = 0;
    level.monlist = chainMonsters(levelPart.ordering.monsters, levelPart.entities);
    gm.migrating_mons = chainMonsters(ordering.migratingMonsters, entities);
    gm.mydogs = chainMonsters(ordering.followersInTransit, entities);
    gm.migrating_objs = chainObjects(ordering.migratingObjects);
    globals.gb.billobjs = chainObjects(billObjects);
    for (const [id, obj] of objects) {
        const {contents} = billRecords[id] ?? levelPart.entities.objects[id];
        if (contents?.length) obj.cobj = chainObjects(contents, 'v_ocontainer', obj);
    }
    for (const {at:[x, y], objects:ids} of levelPart.ordering.piles ?? [])
        level.objects[x][y] = link(ids, objects, (obj, next) => { obj.v.v_nexthere = next; });
    for (const [slot, name] of Object.entries(equipmentSlots)) {
        const id = refId(hero.equipment[slot] ?? hero.punishment?.[slot]);
        env.transport.storePointer(env.requireGlobal(name), id ? env.address(objects.get(id)) : 0);
    }
    globals.gu.unweapon = Number(!!hero.equipment.showBashingReminder);
    return {objects, monsters};
}
