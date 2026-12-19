// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import placement before wornMask because
// migrating objects use the same native bits for arrival. Decode type
// fields before raw overrides so unusual native values survive a reload.
import {
    idNum, artifactKey, bitFlags, setBitKeys, bool, charCode, choice, constant, decode, derived, encode, fields,
    fieldsWithCodec, flag, numberedIdOrNull, int, int64, maskBit, moduleKey, moduleObjectTypeByKey, monsterKey,
    monsterRef, objChain, objectKey, objectRef, objectType, optionalText, orNull, prefixedNumber, record,
    species, vocabulary, withFallback,
} from './livesnap_codecs.js';
import { levelAt, arrival, MONSTER, restoreMonster } from './livesnap_monsters.js';
import { NH, ext } from './runtime.js';

export const OBJECT = fieldsWithCodec(flag, {
    id: ["o_id", prefixedNumber('object')],
    placement: ["", objectPlacementCodec()],
    position: ["", { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (wire, ctx, obj) => { if (wire) [obj.ox, obj.oy] = wire; } }, null],
    quantity: ["quan", int64],
    weight: ["owt", int],
    inventoryLetter: ["invlet", charCode],
    artifact: ["oartifact", orNull(artifactKey, 0), null],
    age: ["age", int64],
    wornMask: ["", { enc: obj => obj.where === NH.OBJ_MIGRATING ? '0' : int64.enc(obj.owornmask), dec: (wire, ctx, obj) => { obj.owornmask ??= Number(wire); } }],
    propertiesMask: ["", constant('0')],
    nutritionRemaining: ["oeaten", int],
    timersAttached: ["timed", int],
    condition: ["", record(objectConditionFields())],
    blessed: ["blessed", bool],
    cursed: ["cursed", bool],
    knownExact: "known",
    knownDescription: "dknown",
    knownBuc: "bknown",
    knownErosionProof: "rknown",
    knownContents: "cknown",
    knownLock: "lknown",
    knownTrap: "tknown",
    unpaid: "unpaid",
    noCharge: "no_charge",
    lit: "lamplit",
    greased: "greased",
    globby: "globby",
    pickedUpPreviously: "pickup_prev",
    ghostly: "ghostly",
    lossReason: ["how_lost", choice(vocabulary.objectLossReason.keys, [0, 5, 4, 3, 6, 2, 7, 1], 0)],
    nameSource: ["", derived(obj => obj.oextra?.oname == null ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player')],
    contents: ["cobj", objChain, []],
    extra: ["", record(objectExtraFields())],
    extensions: ["", derived(obj => obj.otyp === SADDLE && obj.where !== NH.OBJ_MIGRATING && obj.corpsenm > 0
        ? { [SADDLE_HISTORY]: { formerCarrier: `monster:${obj.corpsenm}` } } : {}), {}],
    type: ["", objectTypeCodec()]
}, ['type', 'placement']);

// Type fields come last on the wire. On import they must precede the
// saddle carrier and raw overrides, which can both replace corpsenm.
export const object = {
    enc: (obj, ctx) => {
        const record = encode(OBJECT, obj, ctx);
        const { stateKind } = objectType(obj.otyp);
        const typed = migratingToSpecies(obj) ? { ...obj, corpsenm: -1 } : obj;
        const typedFields = stateKind === 'tin' ? tin.enc(typed) : encode(OBJECT_STATE_FIELDS[stateKind], typed, ctx);
        Object.assign(record, typedFields);
        record.unmodeledState = unmodeledState(obj, typedFields, record.condition, ctx);
        return record;
    },
    dec: (wire, ctx, obj) => {
        decode(OBJECT, obj, wire, ctx);
        decodeTypeFields(wire, ctx, obj);
        const carrier = wire.extensions[SADDLE_HISTORY]?.formerCarrier;
        if (carrier) obj.corpsenm = idNum(carrier);
        return Object.assign(obj, wire.unmodeledState);
    },
};

const SUSPENDED_HERO_INVENTORY_KIND = 'free';
const PLACEMENT_KINDS = [SUSPENDED_HERO_INVENTORY_KIND, 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const migrationFlags = bitFlags([
    ['doNotBreak', NH.MIGR_NOBREAK], ['doNotScatter', NH.MIGR_NOSCATTER],
    ['toSpecies', NH.MIGR_TO_SPECIES], ['leftovers', NH.MIGR_LEFTOVERS],
]);
const migrationTraits = setBitKeys('migrationTrait');
const migrationLevels = [
    ['destination', '', levelAt('ox', 'oy')],
    ['migrationOrigin', '', levelAt('omigr_from_dnum', 'omigr_from_dlevel')],
];
// Type-conditioned state: the registry's stateKind names the rows that read
// spe, corpsenm and usecount for that object type.
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4, SPINACH = 1;
// Corpse and statue spe codes in registry order (male, female, neuter, unspecified).
const gender = choice(vocabulary.gender.keys, [2, 1, 3, 0], 0);
const corpseGender = ['gender', 'spe', {
    enc: spe => gender.enc(spe & CORPSTAT_GENDER),
    dec: (wire, ctx, obj, spe) => spe | gender.dec(wire),
}, 'unspecified'];
const SPECIES_GENDER = [['species', 'corpsenm', monsterKey], corpseGender];
const speIs = value => ({ wireDefault: false, enc: spe => spe === value, dec: (wire, ctx, obj) => wire ? value : obj.spe | 0 });
const speEqualsOne = speIs(1);
// Use the range minimum for a typed field outside 0..7. The comparison
// in unmodeledState keeps the original spe, e.g. after a wizard wish.
const speInRange0To7 = { enc: spe => spe >= 0 && spe <= 7 ? spe : 0, dec: int.dec };
const tinPreparation = vocabulary.tinPreparation;
/** eat.c/objnam.c: spe 1 is spinach, a negative spe -(variety + 1), corpsenm the species. */
const tin = {
    enc: obj => {
        const spinach = obj.spe === SPINACH, empty = !spinach && obj.corpsenm < 0;
        return {
            tinContents: spinach ? 'spinach' : empty ? 'empty' : 'monster',
            species: empty ? null : species.enc(obj.corpsenm),
            preparation: !empty && obj.spe < 0 ? tinPreparation.enc(-obj.spe - 1) ?? null : null,
        };
    },
    dec: (wire, ctx, obj) => {
        obj.corpsenm = species.dec(wire.species);
        obj.spe = wire.tinContents === 'spinach' ? SPINACH : wire.preparation ? -tinPreparation.dec(wire.preparation) - 1 : 0;
    },
};
const speRow = (wire, codec = int, wireDefault) => [[wire, 'spe', codec, wireDefault]];
const speEnum = (wire, keys) => speRow(wire, withFallback(choice(keys), keys[0]), keys[0]);
const OBJECT_STATE_FIELDS = {
    'none': [], 'tin': [], 'enchantment': speRow('enchantment', int, 0), 'charges': speRow('charges', int, 0),
    'corpse': SPECIES_GENDER, 'figurine': SPECIES_GENDER,
    'statue': [...SPECIES_GENDER, ['historic', 'spe', maskBit(CORPSTAT_HISTORIC), false]],
    'egg': [['species', 'corpsenm', species, null], ['laidByHero', 'spe', speEqualsOne], ['royalJellyUpgraded', 'spe', speIs(2)]],
    'fruit': speRow('fruit', numberedIdOrNull('fruit')),
    'candy wrapper': speRow('wrapper', withFallback(vocabulary.candyWrapper, 'Apollo')),
    'towel': speRow('wetness', speInRange0To7, 0), 'candelabrum': speRow('attachedCandles', speInRange0To7, 0), 'stack variant': speRow('stackVariant', speInRange0To7, 0),
    'magic lamp': speRow('djinniPresent', speEqualsOne), 'venom': speRow('createdByHero', speEqualsOne),
    'special container': speEnum('specialContents', ["ordinary", "Schrodinger's cat", "royal coffers"]), 'scare monster scroll': speEnum('pickupState', ["untouched", "picked up"]), 'mail scroll': speEnum('provenance', ["normal", "bones or wish", "written"]),
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? monsterRef.enc(ctx.monsters.get(mid), ctx) : null,
        dec: wire => wire ? idNum(wire.$ref) : 0,
    }, null]],
    'potion origin': [['fromSink', 'corpsenm', { enc: value => value === 1, dec: Number }, false]],
    'spellbook study': [['studyCount', 'usecount', int, 0]],
    'novel': [['novelIndex', 'corpsenm', int, 0], ['studyCount', 'usecount', int, 0]],
    'light origin': speRow('transformedFromSpecialLight', { enc: spe => spe !== 1, dec: wire => wire ? 0 : 1 }, false),
};
/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */

const migratingToSpecies = obj => obj.where === NH.OBJ_MIGRATING && (obj.owornmask & NH.MIGR_TO_SPECIES);
function decodeTypeFields(wire, ctx, obj) {
    const { stateKind, key } = objectType(obj.otyp);
    const traits = migratingToSpecies(obj) ? obj.corpsenm : null;
    if (traits === null)
    obj.corpsenm = obj.globby ? monsterKey.dec(key.slice(8))
    : ['boulder', 'loadstone'].includes(key) ? 0 : -1;
    if (stateKind === 'tin') tin.dec(wire, ctx, obj);
    else decode(OBJECT_STATE_FIELDS[stateKind], obj, wire, ctx);
    if (traits !== null) obj.corpsenm = traits;
}
/**
* spe, usecount and corpsenm values the typed fields of this type cannot carry.
* Decode the typed fields into a throwaway object to detect leftover values
* that must travel verbatim. Also retain active bits the condition codec left out.
*/
function unmodeledState(obj, typedFields, condition, ctx) {
    const projected = { otyp: obj.otyp, usecount: 0 };
    decodeTypeFields(typedFields, ctx, projected);
    const raw = {};
    const fields = ['spe', 'usecount'];
    if (typedFields.fromSink !== undefined && !migratingToSpecies(obj)) fields.push('corpsenm');
    for (const field of fields)
    if ((obj[field] | 0) !== (projected[field] | 0)) raw[field] = obj[field] | 0;
    for (const [field, modeled] of [['otrapped', 'hazardActive'], ['obroken', 'broken'], ['olocked', 'locked']])
        if (obj[field] && !condition[modeled]) raw[field] = 1;
    if (obj.bypass) raw.bypass = 1;
    return raw;
}
function conditionWhen(appliesToType, codec) {
    return { enc: (value, ctx, obj) => !!value && appliesToType(objectType(obj.otyp).conditionSemantics), dec: codec.dec };
}

const formerMonster = numberedIdOrNull('monster');

const SADDLE = objectKey.dec('saddle');
const onMap = obj => obj.where === NH.OBJ_FLOOR || obj.where === NH.OBJ_BURIED;

const SADDLE_HISTORY = 'org.nethack.saddle-carrier-history';

export { migrationTraits };

/** Where an object is: obj.where plus whichever owner pointer goes with it. */
function objectPlacementCodec() {
    return {
        wireDefaults: wire => wire.kind === 'migrating'
            ? { destination: null, ...migrationFlags.wireDefaults, migrationTraits: [] } : {},
        enc: (obj, ctx) => {
            const kind = PLACEMENT_KINDS[obj.where];
            switch (kind) {
                case 'floor':
                case 'buried': return { kind, level: ctx.part };
                case 'contained': return { kind, container: objectRef.enc(obj.ocontainer, ctx) };
                case 'monster-inventory': return { kind, monster: monsterRef.enc(obj.ocarry, ctx) };
                case 'shop-bill': return { kind, shopkeeper: monsterRef.enc(ctx.billOwner(obj), ctx) };
                case 'migrating':
                // The native mask holds arrival flags here. The wire wornMask is zero.
                return {
                    kind,
                    ...encode(migrationLevels, obj, ctx),
                    arrival: arrival.enc(obj.owornmask & (NH.MIGR_NOBREAK - 1)), ...migrationFlags.enc(obj.owornmask),
                    migrationTraits: obj.owornmask & NH.MIGR_TO_SPECIES ? migrationTraits.enc(obj.corpsenm) : [],
                };
                default: return { kind };
            }
        },
        dec: (wire, ctx, obj) => {
            obj.where = PLACEMENT_KINDS.indexOf(wire.kind);
            if (wire.container) obj.ocontainer = objectRef.dec(wire.container, ctx);
            if (wire.monster) obj.ocarry = monsterRef.dec(wire.monster, ctx);
            if (wire.kind !== 'migrating') return;
            decode(migrationLevels, obj, wire, ctx);
            obj.owornmask = arrival.dec(wire.arrival) | migrationFlags.dec(wire);
            if (wire.toSpecies) obj.corpsenm = migrationTraits.dec(wire.migrationTraits);
        },
};
}

function objectTypeCodec() {
    return {
        enc: obj => moduleKey(ext.obj(obj)) ?? objectKey.enc(obj.otyp),
        dec: (wire, ctx, obj) => {
            const type = moduleObjectTypeByKey(wire);
            obj.otyp = type ? type.like : objectKey.dec(wire);
            if (type) obj.mod_id = type.id;
        },
};
}

// Hazard, damage and lock bits belong to condition only when the type
// gives them that meaning. Otherwise they survive in unmodeledState.
function objectConditionFields() {
    return fields({
        primaryDamage: ["oeroded", int],
        secondaryDamage: ["oeroded2", int],
        damageProof: ["oerodeproof", flag],
        rechargeCount: ["recharged", int],
        onIce: ["", derived(obj => objectType(obj.otyp).conditionSemantics.recharge === 'on ice' && !!obj.recharged), false],
        locked: ["olocked", conditionWhen(semantics => semantics.broken === 'broken lock', bool), false],
        broken: ["obroken", conditionWhen(semantics => semantics.broken !== 'none', flag), false],
        hazardActive: ["otrapped", conditionWhen(semantics => semantics.hazard !== 'none', flag), false]
});
}

function objectExtraFields() {

    return [
        ['givenName', 'oextra.oname', optionalText, null],
        ['attachedMonster', 'oextra.omonst', {
            table: MONSTER,
            enc: (mon, ctx) => mon ? encode(MONSTER, mon, ctx) : null,
            dec: (wire, ctx) => wire ? restoreMonster(wire, ctx) : undefined,
        }, null],
        // Only one field has a value. A glob uses omid for its billing
        // weight. Otherwise omid is a historical monster id.
        ['associatedIdentity', 'oextra.omid', {
            enc: (omid, ctx, obj) => obj.globby ? null : formerMonster.enc(omid),
            dec: wire => wire ? formerMonster.dec(wire) : undefined,
        }, null],
        ['billingWeight', 'oextra.omid', {
            enc: (omid, ctx, obj) => obj.globby ? omid || null : null,
            dec: wire => wire || undefined,
        }, null],
    ];
}
