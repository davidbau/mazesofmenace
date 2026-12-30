// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import decodes type and placement before the
// remaining fields, then type-conditioned fields before raw overrides.
import * as C from './livesnap_codecs.js';
import { levelAt, arrival, MONSTER, restoreMonster } from './livesnap_monsters.js';
import { ext } from './runtime.js';

const formerMonster = C.idOrNull('monster');
// A glob uses oextra.omid for its billing weight; other objects store a historical monster id.
const objectExtra = {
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
        const set = (field, value) => { if (value !== undefined) (obj.oextra ??= {})[field] = value; };
        set('oname', C.optionalText.dec(wire.givenName));
        set('omonst', wire.attachedMonster ? restoreMonster(wire.attachedMonster, ctx) : undefined);
        if (obj.globby) set('omid', wire.billingWeight || undefined);
        else set('omid', wire.associatedIdentity ? formerMonster.dec(wire.associatedIdentity) : undefined);
    },
};

const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const MIGR_NOBREAK = 1024, MIGR_NOSCATTER = 2048, MIGR_TO_SPECIES = 4096, MIGR_LEFTOVERS = 8192;
const ARRIVAL_MASK = MIGR_NOBREAK - 1;
const migrationFlags = C.bitFlags([
    ['doNotBreak', MIGR_NOBREAK], ['doNotScatter', MIGR_NOSCATTER],
    ['toSpecies', MIGR_TO_SPECIES], ['leftovers', MIGR_LEFTOVERS],
]);
export const migrationTraits = C.bitNames('migrationTrait');
const migrationLevels = [
    ['destination', '', levelAt('ox', 'oy')],
    ['migrationOrigin', '', levelAt('omigr_from_dnum', 'omigr_from_dlevel')],
];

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
                arrival: arrival.enc(obj.owornmask & ARRIVAL_MASK),
                ...migrationFlags.enc(obj.owornmask),
                migrationTraits: obj.owornmask & MIGR_TO_SPECIES
                    ? migrationTraits.enc(obj.corpsenm) : [],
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
const LOST_NONE = 0, LOST_THROWN = 1, LOST_DROPPED = 2, LOST_STOLEN = 3;
const LOST_EXPLODING = 4, WIRE_LOST_USED = 5, WIRE_LOST_SOLD = 6, WIRE_LOST_MIGRATED = 7;
const OBJECT_LOSS_REASONS = [
    ['none', LOST_NONE],
    ['used', WIRE_LOST_USED],
    ['destroyed', LOST_EXPLODING],
    ['stolen', LOST_STOLEN],
    ['sold', WIRE_LOST_SOLD],
    ['dropped', LOST_DROPPED],
    ['migrated', WIRE_LOST_MIGRATED],
    ['other', LOST_THROWN],
];

const GENERIC_WEAPON = 2, ARROW = 18, BEC_DE_CORBIN = 70;
const isPoisonableWeapon = otyp => otyp === GENERIC_WEAPON || (otyp >= ARROW && otyp <= BEC_DE_CORBIN);
const LARGE_BOX = 214, CHEST = 215, UNICORN_HORN = 261, CORPSE = 265, BOULDER = 475;
const supportsLock = otyp => otyp === LARGE_BOX || otyp === CHEST;
const canBeBroken = otyp => supportsLock(otyp) || otyp === UNICORN_HORN;
const canHaveHazard = otyp => isPoisonableWeapon(otyp) || supportsLock(otyp) || otyp === BOULDER;

function conditionWhen(appliesToOtyp, codec) {
    return {
        enc: (value, ctx, obj) => !!value && appliesToOtyp(obj.otyp),
        dec: codec.dec,
    };
}
// Hazard, damage and lock bits belong to condition only when the type
// gives them that meaning. Otherwise they survive in unmodeledState.
const condition = C.recordOf(C.int, {
    primaryDamage: "oeroded",
    secondaryDamage: "oeroded2",
    damageProof: ["oerodeproof", C.flag],
    rechargeCount: "recharged",
    onIce: ["", C.derived(obj => obj.otyp === CORPSE && !!obj.recharged), false],
    locked: ["olocked", conditionWhen(supportsLock, C.bool), false],
    broken: ["obroken", conditionWhen(canBeBroken, C.flag), false],
    hazardActive: ["otrapped", conditionWhen(canHaveHazard, C.flag), false],
});

export const OBJECT = C.fieldsOf(C.flag, {
    id: ["o_id", C.prefixed('object')],
    placement: ["", {
        ...C.derived(encodeObjectPlacement),
        wireDefaults: wire => wire.kind === 'migrating' ? { destination: null, ...migrationFlags.wireDefaults, migrationTraits: [] } : {},
    }],
    position: ["", {
        enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null,
        dec: (wire, ctx, obj) => { if (wire) [obj.ox, obj.oy] = wire; },
    }, null],
    quantity: ["quan", C.int64],
    weight: ["owt", C.int],
    inventoryLetter: ["invlet", C.charCodeOrEmpty],
    artifact: ["oartifact", C.orNull(C.artifactKey, 0), null],
    age: C.int64,
    wornMask: ["owornmask", {
        enc: (mask, ctx, obj) => obj.where === OBJ_MIGRATING ? '0' : C.int64.enc(mask),
        dec: (wire, ctx, obj) => obj.where === OBJ_MIGRATING ? undefined : Number(wire),
    }],
    propertiesMask: ["", C.constant('0')],
    nutritionRemaining: ["oeaten", C.int],
    timersAttached: ["timed", C.int],
    condition: ["", condition],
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
    lossReason: ["how_lost", C.choicePairs(OBJECT_LOSS_REASONS, LOST_NONE)],
    nameSource: ["", C.derived(nameSourceOf)],
    contents: ["cobj", C.objChain, []],
    extra: ["", objectExtra],
    extensions: ["", C.derived(obj => obj.otyp === SADDLE && obj.where !== OBJ_MIGRATING && obj.corpsenm > 0
        ? { [SADDLE_HISTORY]: { formerCarrier: `monster:${obj.corpsenm}` } } : {}), {}],
    type: ["", C.derived(obj => C.moduleKey(ext.obj(obj)) ?? C.objectKey.enc(obj.otyp))],
});

const OBJ_FLOOR = 1, OBJ_MIGRATING = 5, OBJ_BURIED = 6;

const onMap = obj => obj.where === OBJ_FLOOR || obj.where === OBJ_BURIED;

function nameSourceOf(obj) {
    if (obj.oextra?.oname == null) return 'none';
    if (obj.oartifact) return 'artifact';
    if (obj.ghostly) return 'bones';
    return 'player';
}

const SADDLE = 235;
const SADDLE_HISTORY = 'org.nethack.saddle-carrier-history';

const migratingToSpecies = obj => obj.where === OBJ_MIGRATING && (obj.owornmask & MIGR_TO_SPECIES);

// Type fields come last on the wire. On import, type and placement run first
// so wornMask, condition and type-specific fields see obj.otyp and obj.where.
export const object = {
    enc: (obj, ctx) => {
        const record = C.encode(OBJECT, obj, ctx);
        const { stateKind } = C.objectType(obj.otyp);
        const typed = migratingToSpecies(obj) ? { ...obj, corpsenm: -1 } : obj;
        const typedFields = stateKind === 'tin' ? tin.enc(typed) : C.encode(OBJECT_SPECIAL_FIELDS[stateKind], typed, ctx);
        return Object.assign(record, typedFields, {
            unmodeledState: preserveUnmodeledRawFields(obj, typedFields, record.condition, ctx),
        });
    },
    dec: (wire, ctx, obj) => {
        const moduleType = C.moduleObjectTypeByKey(wire.type);
        obj.otyp = moduleType ? moduleType.like : C.objectKey.dec(wire.type);
        if (moduleType) obj.mod_id = moduleType.id;
        decodeObjectPlacement(wire.placement, ctx, obj);
        C.decode(OBJECT, obj, wire, ctx);
        decodeTypeFields(wire, ctx, obj);
        const carrier = wire.extensions[SADDLE_HISTORY]?.formerCarrier;
        if (carrier) obj.corpsenm = C.idNum(carrier);
        return Object.assign(obj, wire.unmodeledState);
    },
};

function preserveUnmodeledRawFields(obj, typedFields, condition, ctx) {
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
function decodeTypeFields(wire, ctx, obj) {
    const { stateKind, key } = C.objectType(obj.otyp);
    const savedMigrationTraits = migratingToSpecies(obj) ? obj.corpsenm : null;
    if (savedMigrationTraits === null) {
        const NO_SPECIES = -1;
        let initialCorpsenm = NO_SPECIES;
        if (obj.globby)
            initialCorpsenm = C.monsterKey.dec(key.slice('glob of '.length));
        else if (['boulder', 'loadstone'].includes(key))
            initialCorpsenm = 0;
        obj.corpsenm = initialCorpsenm;
    }
    if (stateKind === 'tin') tin.dec(wire, ctx, obj);
    else C.decode(OBJECT_SPECIAL_FIELDS[stateKind], obj, wire, ctx);
    if (savedMigrationTraits !== null) obj.corpsenm = savedMigrationTraits;
}
const tinPreparation = C.vocabulary.tinPreparation;
const SPINACH = 1;
const tin = {
    enc: obj => {
        const spinach = obj.spe === SPINACH;
        const empty = !spinach && obj.corpsenm < 0;
        let kind = 'monster';
        if (spinach) kind = 'spinach';
        else if (empty) kind = 'empty';
        const species = empty ? null : C.species.enc(obj.corpsenm);
        let preparation = null;
        if (!empty && obj.spe < 0)
            preparation = tinPreparation.enc(-obj.spe - 1) ?? null;
        return { tinContents: kind, species, preparation };
    },
    dec: (wire, ctx, obj) => {
        obj.corpsenm = C.species.dec(wire.species);
        if (wire.tinContents === 'spinach') obj.spe = SPINACH;
        else if (wire.preparation) obj.spe = -tinPreparation.dec(wire.preparation) - 1;
        else obj.spe = 0;
    },
};

// Type-conditioned state: the registry's stateKind names the rows that read
// spe, corpsenm and usecount for that object type.
const CORPSTAT_RANDOM = 0, CORPSTAT_FEMALE = 1, CORPSTAT_MALE = 2, CORPSTAT_NEUTER = 3;
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4;
const CORPSE_GENDERS = [
    ['male', CORPSTAT_MALE], ['female', CORPSTAT_FEMALE],
    ['neuter', CORPSTAT_NEUTER], ['unspecified', CORPSTAT_RANDOM],
];
const gender = C.choicePairs(CORPSE_GENDERS, CORPSTAT_RANDOM);
const corpseGender = ['gender', 'spe', {
    enc: spe => gender.enc(spe & CORPSTAT_GENDER),
    dec: (wire, ctx, obj, spe) => spe | gender.dec(wire),
}, 'unspecified'];
const SPECIES_GENDER = [['species', 'corpsenm', C.monsterKey], corpseGender];
const speEquals = value => ({
    wireDefault: false,
    enc: spe => spe === value,
    dec: (wire, ctx, obj) => wire ? value : obj.spe | 0,
});
const speEnum = (wire, keys) => [[wire, 'spe', C.withFallback(C.choice(keys), keys[0]), keys[0]]];
const threeBitSpe = {
    enc: spe => spe >= 0 && spe <= 7 ? spe : 0,
    dec: C.int.dec,
};
const OBJECT_SPECIAL_FIELDS = {
    'none': [],
    'tin': [],
    'enchantment': [['enchantment', 'spe', C.int, 0]],
    'charges': [['charges', 'spe', C.int, 0]],
    'corpse': SPECIES_GENDER,
    'figurine': SPECIES_GENDER,
    'statue': [...SPECIES_GENDER, ['historic', 'spe', C.maskBit(CORPSTAT_HISTORIC), false]],
    'egg': [['species', 'corpsenm', C.species, null], ['laidByHero', 'spe', speEquals(1)], ['royalJellyUpgraded', 'spe', speEquals(2)]],
    'fruit': [['fruit', 'spe', C.idOrNull('fruit')]],
    'candy wrapper': [['wrapper', 'spe', C.withFallback(C.vocabulary.candyWrapper, 'Apollo')]],
    'towel': [['wetness', 'spe', threeBitSpe, 0]],
    'candelabrum': [['attachedCandles', 'spe', threeBitSpe, 0]],
    'stack variant': [['stackVariant', 'spe', threeBitSpe, 0]],
    'magic lamp': [['djinniPresent', 'spe', speEquals(1)]],
    'venom': [['createdByHero', 'spe', speEquals(1)]],
    'special container': speEnum('specialContents', ["ordinary", "Schrodinger's cat", "royal coffers"]),
    'scare monster scroll': speEnum('pickupState', ["untouched", "picked up"]),
    'mail scroll': speEnum('provenance', ["normal", "bones or wish", "written"]),
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? C.monsterRef.enc(ctx.monsters.get(mid), ctx) : null,
        dec: wire => wire ? C.idNum(wire.$ref) : 0,
    }, null]],
    'potion origin': [['fromSink', 'corpsenm', {
        enc: value => value === 1,
        dec: Number,
    }, false]],
    'spellbook study': [['studyCount', 'usecount', C.int, 0]],
    'novel': [['novelIndex', 'corpsenm', C.int, 0], ['studyCount', 'usecount', C.int, 0]],
    'light origin': [['transformedFromSpecialLight', 'spe', {
        enc: spe => spe !== 1,
        dec: wire => wire ? 0 : 1,
    }, false]],
};
