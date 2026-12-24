// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import decodes type and placement before the
// remaining fields, then type-conditioned fields before raw overrides.
import * as C from './livesnap_codecs.js';
import { levelAt, arrival, MONSTER, restoreMonster } from './livesnap_monsters.js';
import { NH, ext } from './runtime.js';

export const OBJECT = C.fieldsOf(C.flag, {
    id: ["o_id", C.prefixed('object')],
    placement: ["", {
        ...C.derived(encodeObjectPlacement),
        wireDefaults: wire => wire.kind === 'migrating' ? { destination: null, ...migrationFlags.wireDefaults, migrationTraits: [] } : {},
    }],
    position: ["", { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (wire, ctx, obj) => { if (wire) [obj.ox, obj.oy] = wire; } }, null],
    quantity: ["quan", C.int64],
    weight: ["owt", C.int],
    inventoryLetter: ["invlet", C.charCode],
    artifact: ["oartifact", C.orNull(C.artifactKey, 0), null],
    age: C.int64,
    wornMask: ["", C.derived(obj => obj.where === NH.OBJ_MIGRATING ? '0' : C.int64.enc(obj.owornmask))],
    propertiesMask: ["", C.constant('0')],
    nutritionRemaining: ["oeaten", C.int],
    timersAttached: ["timed", C.int],
    condition: ["", C.record(objectConditionFields())],
    blessed: C.bool,
    cursed: C.bool,
    knownExact: "known",
    knownDescription: "dknown",
    knownBuc: "bknown",
    knownErosionProof: "rknown",
    knownContents: "cknown",
    knownLock: "lknown",
    knownTrap: "tknown",
    unpaid: true,
    noCharge: "no_charge",
    lit: "lamplit",
    greased: true,
    globby: true,
    pickedUpPreviously: "pickup_prev",
    ghostly: true,
    lossReason: ["how_lost", C.choice(C.vocabulary.objectLossReason.keys, [0, 5, 4, 3, 6, 2, 7, 1], 0)],
    nameSource: ["", C.derived(obj => obj.oextra?.oname == null ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player')],
    contents: ["cobj", C.objChain, []],
    extra: ["", objectExtraCodec()],
    extensions: ["", C.derived(obj => obj.otyp === SADDLE && obj.where !== NH.OBJ_MIGRATING && obj.corpsenm > 0
        ? { [SADDLE_HISTORY]: { formerCarrier: `monster:${obj.corpsenm}` } } : {}), {}],
    type: ["", C.derived(encodeObjectType)],
});

// Type fields come last on the wire. On import, type and placement run first
// so wornMask, condition and type-specific fields see obj.otyp and obj.where.
export const object = {
    enc: (obj, ctx) => {
        const record = C.encode(OBJECT, obj, ctx);
        const { stateKind } = C.objectType(obj.otyp);
        const typed = migratingToSpecies(obj) ? { ...obj, corpsenm: -1 } : obj;
        const typedFields = stateKind === 'tin' ? tin.enc(typed) : C.encode(OBJECT_STATE_FIELDS[stateKind], typed, ctx);
        Object.assign(record, typedFields);
        record.unmodeledState = unmodeledState(obj, typedFields, record.condition, ctx);
        return record;
    },
    dec: (wire, ctx, obj) => {
        decodeObjectType(wire.type, obj);
        decodeObjectPlacement(wire.placement, ctx, obj);
        if (wire.placement.kind !== 'migrating') obj.owornmask = Number(wire.wornMask);
        C.decode(OBJECT, obj, wire, ctx);
        decodeTypeFields(wire, ctx, obj);
        const carrier = wire.extensions[SADDLE_HISTORY]?.formerCarrier;
        if (carrier) obj.corpsenm = C.idNum(carrier);
        return Object.assign(obj, wire.unmodeledState);
    },
};

const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const migrationFlags = C.bitFlags([
    ['doNotBreak', NH.MIGR_NOBREAK], ['doNotScatter', NH.MIGR_NOSCATTER],
    ['toSpecies', NH.MIGR_TO_SPECIES], ['leftovers', NH.MIGR_LEFTOVERS],
]);
const migrationTraits = C.bitNames('migrationTrait');
const migrationLevels = [
    ['destination', '', levelAt('ox', 'oy')],
    ['migrationOrigin', '', levelAt('omigr_from_dnum', 'omigr_from_dlevel')],
];
// Type-conditioned state: the registry's stateKind names the rows that read
// spe, corpsenm and usecount for that object type.
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4, SPINACH = 1;
// Corpse and statue spe codes in registry order (male, female, neuter, unspecified).
const gender = C.choice(C.vocabulary.gender.keys, [2, 1, 3, 0], 0);
const corpseGender = ['gender', 'spe', {
    enc: spe => gender.enc(spe & CORPSTAT_GENDER),
    dec: (wire, ctx, obj, spe) => spe | gender.dec(wire),
}, 'unspecified'];
const SPECIES_GENDER = [['species', 'corpsenm', C.monsterKey], corpseGender];
const speIs = value => ({ wireDefault: false, enc: spe => spe === value, dec: (wire, ctx, obj) => wire ? value : obj.spe | 0 });
const speEqualsOne = speIs(1);
// Use the range minimum for a typed field outside 0..7. The comparison
// in unmodeledState keeps the original spe, e.g. after a wizard wish.
const speInRange0To7 = { enc: spe => spe >= 0 && spe <= 7 ? spe : 0, dec: C.int.dec };
const tinPreparation = C.vocabulary.tinPreparation;
/** eat.c/objnam.c: spe 1 is spinach, a negative spe -(variety + 1), corpsenm the species. */
const tin = {
    enc: obj => {
        const spinach = obj.spe === SPINACH, empty = !spinach && obj.corpsenm < 0;
        return {
            tinContents: spinach ? 'spinach' : empty ? 'empty' : 'monster',
            species: empty ? null : C.species.enc(obj.corpsenm),
            preparation: !empty && obj.spe < 0 ? tinPreparation.enc(-obj.spe - 1) ?? null : null,
        };
    },
    dec: (wire, ctx, obj) => {
        obj.corpsenm = C.species.dec(wire.species);
        obj.spe = wire.tinContents === 'spinach' ? SPINACH : wire.preparation ? -tinPreparation.dec(wire.preparation) - 1 : 0;
    },
};
const speRow = (wire, codec = C.int, wireDefault) => [[wire, 'spe', codec, wireDefault]];
const speEnum = (wire, keys) => speRow(wire, C.withFallback(C.choice(keys), keys[0]), keys[0]);
const OBJECT_STATE_FIELDS = {
    'none': [], 'tin': [], 'enchantment': speRow('enchantment', C.int, 0), 'charges': speRow('charges', C.int, 0),
    'corpse': SPECIES_GENDER, 'figurine': SPECIES_GENDER,
    'statue': [...SPECIES_GENDER, ['historic', 'spe', C.maskBit(CORPSTAT_HISTORIC), false]],
    'egg': [['species', 'corpsenm', C.species, null], ['laidByHero', 'spe', speEqualsOne], ['royalJellyUpgraded', 'spe', speIs(2)]],
    'fruit': speRow('fruit', C.idOrNull('fruit')),
    'candy wrapper': speRow('wrapper', C.withFallback(C.vocabulary.candyWrapper, 'Apollo')),
    'towel': speRow('wetness', speInRange0To7, 0), 'candelabrum': speRow('attachedCandles', speInRange0To7, 0), 'stack variant': speRow('stackVariant', speInRange0To7, 0),
    'magic lamp': speRow('djinniPresent', speEqualsOne), 'venom': speRow('createdByHero', speEqualsOne),
    'special container': speEnum('specialContents', ["ordinary", "Schrodinger's cat", "royal coffers"]), 'scare monster scroll': speEnum('pickupState', ["untouched", "picked up"]), 'mail scroll': speEnum('provenance', ["normal", "bones or wish", "written"]),
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? C.monsterRef.enc(ctx.monsters.get(mid), ctx) : null,
        dec: wire => wire ? C.idNum(wire.$ref) : 0,
    }, null]],
    'potion origin': [['fromSink', 'corpsenm', { enc: value => value === 1, dec: Number }, false]],
    'spellbook study': [['studyCount', 'usecount', C.int, 0]],
    'novel': [['novelIndex', 'corpsenm', C.int, 0], ['studyCount', 'usecount', C.int, 0]],
    'light origin': speRow('transformedFromSpecialLight', { enc: spe => spe !== 1, dec: wire => wire ? 0 : 1 }, false),
};

const migratingToSpecies = obj => obj.where === NH.OBJ_MIGRATING && (obj.owornmask & NH.MIGR_TO_SPECIES);
function decodeTypeFields(wire, ctx, obj) {
    const { stateKind, key } = C.objectType(obj.otyp);
    const traits = migratingToSpecies(obj) ? obj.corpsenm : null;
    if (traits === null)
        obj.corpsenm = obj.globby ? C.monsterKey.dec(key.slice(8))
            : ['boulder', 'loadstone'].includes(key) ? 0 : -1;
    if (stateKind === 'tin') tin.dec(wire, ctx, obj);
    else C.decode(OBJECT_STATE_FIELDS[stateKind], obj, wire, ctx);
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
    return { enc: (value, ctx, obj) => !!value && appliesToType(C.objectType(obj.otyp).conditionSemantics), dec: codec.dec };
}

const formerMonster = C.idOrNull('monster');
const SADDLE = C.objectKey.dec('saddle');
const onMap = obj => obj.where === NH.OBJ_FLOOR || obj.where === NH.OBJ_BURIED;
const SADDLE_HISTORY = 'org.nethack.saddle-carrier-history';

export { migrationTraits };

/** Where an object is: obj.where plus whichever owner pointer goes with it. */
function encodeObjectPlacement(obj, ctx) {
    const kind = PLACEMENT_KINDS[obj.where];
    switch (kind) {
        case 'floor':
        case 'buried': return { kind, level: ctx.part };
        case 'contained': return { kind, container: C.objectRef.enc(obj.ocontainer, ctx) };
        case 'monster-inventory': return { kind, monster: C.monsterRef.enc(obj.ocarry, ctx) };
        case 'shop-bill': return { kind, shopkeeper: C.monsterRef.enc(ctx.billOwner(obj), ctx) };
        case 'migrating':
            // The native mask holds arrival flags here. The wire wornMask is zero.
            return {
                kind,
                ...C.encode(migrationLevels, obj, ctx),
                arrival: arrival.enc(obj.owornmask & (NH.MIGR_NOBREAK - 1)), ...migrationFlags.enc(obj.owornmask),
                migrationTraits: obj.owornmask & NH.MIGR_TO_SPECIES ? migrationTraits.enc(obj.corpsenm) : [],
            };
        default: return { kind };
    }
}

function decodeObjectPlacement(wire, ctx, obj) {
    obj.where = PLACEMENT_KINDS.indexOf(wire.kind);
    if (wire.container) obj.ocontainer = C.objectRef.dec(wire.container, ctx);
    if (wire.monster) obj.ocarry = C.monsterRef.dec(wire.monster, ctx);
    if (wire.kind !== 'migrating') return;
    C.decode(migrationLevels, obj, wire, ctx);
    obj.owornmask = arrival.dec(wire.arrival) | migrationFlags.dec(wire);
    if (wire.toSpecies) obj.corpsenm = migrationTraits.dec(wire.migrationTraits);
}

/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */
function encodeObjectType(obj) {
    return C.moduleKey(ext.obj(obj)) ?? C.objectKey.enc(obj.otyp);
}

function decodeObjectType(wire, obj) {
    const type = C.moduleObjectTypeByKey(wire);
    obj.otyp = type ? type.like : C.objectKey.dec(wire);
    if (type) obj.mod_id = type.id;
}

// Hazard, damage and lock bits belong to condition only when the type
// gives them that meaning. Otherwise they survive in unmodeledState.
function objectConditionFields() {
    return C.fields({
        primaryDamage: ["oeroded", C.int],
        secondaryDamage: ["oeroded2", C.int],
        damageProof: ["oerodeproof", C.flag],
        rechargeCount: ["recharged", C.int],
        onIce: ["", C.derived(obj => C.objectType(obj.otyp).conditionSemantics.recharge === 'on ice' && !!obj.recharged), false],
        locked: ["olocked", conditionWhen(semantics => semantics.broken === 'broken lock', C.bool), false],
        broken: ["obroken", conditionWhen(semantics => semantics.broken !== 'none', C.flag), false],
        hazardActive: ["otrapped", conditionWhen(semantics => semantics.hazard !== 'none', C.flag), false],
    });
}

// A glob uses oextra.omid for its billing weight; other objects store a historical monster id.
function objectExtraCodec() {
    return {
        wireDefaults: { givenName: null, attachedMonster: null, associatedIdentity: null, billingWeight: null },
        enc: (obj, ctx) => {
            const extra = obj.oextra;
            return {
                givenName: C.optionalText.enc(extra?.oname),
                attachedMonster: extra?.omonst ? C.encode(MONSTER, extra.omonst, ctx) : null,
                associatedIdentity: obj.globby ? null : formerMonster.enc(extra?.omid),
                billingWeight: obj.globby ? extra?.omid || null : null,
            };
        },
        dec: (wire, ctx, obj) => {
            const oname = C.optionalText.dec(wire.givenName);
            const omonst = wire.attachedMonster ? restoreMonster(wire.attachedMonster, ctx) : undefined;
            const omid = obj.globby ? (wire.billingWeight || undefined)
                : (wire.associatedIdentity ? formerMonster.dec(wire.associatedIdentity) : undefined);
            if (oname !== undefined) (obj.oextra ??= {}).oname = oname;
            if (omonst !== undefined) (obj.oextra ??= {}).omonst = omonst;
            if (omid !== undefined) (obj.oextra ??= {}).omid = omid;
        },
    };
}
