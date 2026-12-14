// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import placement before wornMask because
// migrating objects use the same native bits for arrival. Decode type
// fields before raw overrides so unusual native values survive a reload.
import * as C from './livesnap_codecs.js';
import { levelAt, arrival, MONSTER, MONSTER_SHELL } from './livesnap_monsters.js';
import * as NH from './const.js';
import ext from './ext.js';
import { permonstTemplate } from './makemon.js';

const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const migrationFlags = C.bitFlags(Object.keys(C.defs.objectPlacement.oneOf.find(a => a.properties.kind?.const === 'migrating').properties).slice(4, 8).map((k, i) => [k, NH.MIGR_NOBREAK << i]));
const migrationTraits = C.bitNames('migrationTrait');
const migrationLevels = [
    ['destination', '', levelAt('ox', 'oy')],
    ['migrationOrigin', '', levelAt('omigr_from_dnum', 'omigr_from_dlevel')],
];
/** Where an object is: obj.where plus whichever owner pointer goes with it. */
const placement = {
    enc: (obj, ctx) => {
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
    },
    dec: (w, ctx, obj) => {
        obj.where = PLACEMENT_KINDS.indexOf(w.kind);
        if (w.container) obj.ocontainer = C.objectRef.dec(w.container, ctx);
        if (w.monster) obj.ocarry = C.monsterRef.dec(w.monster, ctx);
        if (w.kind !== 'migrating') return;
        C.decode(migrationLevels, obj, w, ctx);
        obj.owornmask = arrival.dec(w.arrival) | migrationFlags.dec(w);
        if (w.toSpecies) obj.corpsenm = migrationTraits.dec(w.migrationTraits);
    },
};

// Type-conditioned state: the registry's stateKind names the rows that read
// spe, corpsenm and usecount for that object type.
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4, SPINACH = 1;
const gender = C.choice(['unspecified', 'female', 'male', 'neuter']);
const corpseGender = ['gender', 'spe', {
    enc: spe => gender.enc(spe & CORPSTAT_GENDER),
    dec: (w, ctx, obj, spe) => spe | gender.dec(w),
}];
const SPECIES_GENDER = [['species', 'corpsenm', C.monsterKey], corpseGender];
const speIs = value => ({ enc: spe => spe === value, dec: (w, ctx, obj) => w ? value : obj.spe | 0 });
const spe1 = speIs(1);
// Use the range minimum for a typed field outside 0..7. The comparison
// in unmodeledState keeps the original spe, e.g. after a wizard wish.
const speRange = (min, max) => ({ enc: spe => spe >= min && spe <= max ? spe : min, dec: C.int.dec });
const boundedSpe = speRange(0, 7);
const speChoice = (codec, fallback) => ({ enc: v => codec.enc(v) ?? fallback, dec: codec.dec });
const speSchemaEnum = field => {
    const keys = C.defs.object.oneOf.find(arm => arm.properties[field]).properties[field].enum;
    return speChoice(C.choice(keys), keys[0]);
};
const tinPreparation = C.enumOf('tinPreparation');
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
    dec: (w, ctx, obj) => {
        obj.corpsenm = C.species.dec(w.species);
        obj.spe = w.tinContents === 'spinach' ? SPINACH : w.preparation ? -tinPreparation.dec(w.preparation) - 1 : 0;
    },
};
const speRow = (wire, codec = C.int) => [[wire, 'spe', codec]];
const speEnum = wire => speRow(wire, speSchemaEnum(wire));
const STATE_KINDS = {
    'none': [], 'tin': [], 'enchantment': speRow('enchantment'), 'charges': speRow('charges'),
    'corpse': SPECIES_GENDER, 'figurine': SPECIES_GENDER,
    'statue': [...SPECIES_GENDER, ['historic', 'spe', C.maskBit(CORPSTAT_HISTORIC)]],
    'egg': [['species', 'corpsenm', C.species], ['laidByHero', 'spe', spe1], ['royalJellyUpgraded', 'spe', speIs(2)]],
    'fruit': speRow('fruit', C.historic('fruit')),
    'candy wrapper': speRow('wrapper', speChoice(C.enumOf('candyWrapper'), 'Apollo')),
    'towel': speRow('wetness', boundedSpe), 'candelabrum': speRow('attachedCandles', boundedSpe), 'stack variant': speRow('stackVariant', boundedSpe),
    'magic lamp': speRow('djinniPresent', spe1), 'venom': speRow('createdByHero', spe1),
    'special container': speEnum('specialContents'), 'scare monster scroll': speEnum('pickupState'), 'mail scroll': speEnum('provenance'),
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? C.monsterRef.enc(ctx.monsters.get(mid), ctx) : null,
        dec: w => w ? Number(w.$ref.slice(w.$ref.lastIndexOf(':') + 1)) : 0,
    }]],
    'potion origin': [['fromSink', 'corpsenm', { enc: v => v === 1, dec: Number }]],
    'spellbook study': [['studyCount', 'usecount', C.int]],
    'novel': [['novelIndex', 'corpsenm', C.int], ['studyCount', 'usecount', C.int]],
    'light origin': speRow('transformedFromSpecialLight', { enc: spe => spe !== 1, dec: w => w ? 0 : 1 }),
};
/** The registry entry of an object's otyp (a module type's is its `like` type's). */
const objectType = obj => C.enums.object.find(entry => entry.cIndex === obj.otyp);
/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */
const savedObjectType = {
    enc: obj => C.moduleKey(ext.obj(obj)) ?? C.objectKey.enc(obj.otyp),
    dec: (w, ctx, obj) => {
        const type = C.moduleObjectTypeByKey(w);
        obj.otyp = type ? type.like : C.objectKey.dec(w);
        if (type) obj.mod_id = type.id;
    },
};
const migratingToSpecies = obj => obj.where === NH.OBJ_MIGRATING && (obj.owornmask & NH.MIGR_TO_SPECIES);
function decodeTypeFields(w, ctx, obj) {
    const { stateKind, key } = objectType(obj);
    if (!migratingToSpecies(obj))
        obj.corpsenm = obj.globby ? C.monsterKey.dec(key.slice(8))
            : ['boulder', 'loadstone'].includes(key) ? 0 : -1;
    if (stateKind === 'tin') tin.dec(w, ctx, obj);
    else C.decode(STATE_KINDS[stateKind], obj, w, ctx);
}
/**
 * spe, usecount and corpsenm values the typed fields of this type cannot carry.
 * Decode the typed fields into a throwaway object to detect leftover values
 * that must travel verbatim. Also retain active bits the condition codec left out.
 */
function unmodeledState(obj, typed, condition, ctx) {
    if (migratingToSpecies(obj)) return {};
    const projected = { otyp: obj.otyp, usecount: 0 };
    decodeTypeFields(typed, ctx, projected);
    const raw = {};
    const fields = ['spe', 'usecount'];
    if (typed.fromSink !== undefined) fields.push('corpsenm');
    for (const field of fields)
        if ((obj[field] | 0) !== (projected[field] | 0)) raw[field] = obj[field] | 0;
    if (obj.otrapped && !condition.hazardActive) raw.otrapped = 1;
    if (obj.obroken && !condition.broken) raw.obroken = 1;
    if (obj.olocked && !condition.locked) raw.olocked = 1;
    if (obj.bypass) raw.bypass = 1;
    return raw;
}
// Hazard, damage and lock bits belong to condition only when the type
// gives them that meaning. Otherwise they survive in unmodeledState.
const gatedCond = (pred, codec) => ({ enc: (v, ctx, obj) => !!v && pred(objectType(obj).conditionSemantics), dec: codec.dec });
const OBJECT_CONDITION = C.mapped('objectCondition', {
    primaryDamage: 'oeroded', secondaryDamage: 'oeroded2', damageProof: 'oerodeproof', rechargeCount: 'recharged',
    onIce: C.derived(obj => objectType(obj).conditionSemantics.recharge === 'on ice' && !!obj.recharged),
    locked: ['olocked', gatedCond(m => m.broken === 'broken lock', C.bool)],
    broken: ['obroken', gatedCond(m => m.broken !== 'none', C.flag)],
    hazardActive: ['otrapped', gatedCond(m => m.hazard !== 'none', C.flag)],
});
const formerMonster = C.historic('monster');
const OBJECT_EXTRA = [
    ['givenName', 'oextra.oname', C.orAbsent(C.nativeText)],
    ['attachedMonster', 'oextra.omonst', {
        enc: (mon, ctx) => mon ? C.encode(MONSTER, mon, ctx) : null,
        dec: (w, ctx) => {
            if (!w) return undefined;
            const mon = C.decode(MONSTER, { ...MONSTER_SHELL }, w, ctx);
            mon.data = permonstTemplate(mon.mnum);
            return mon;
        },
    }],
    // Only one field has a value. A glob uses omid for its billing
    // weight. Otherwise omid is a historical monster id.
    ['associatedIdentity', 'oextra.omid', {
        enc: (id, ctx, obj) => obj.globby ? null : formerMonster.enc(id),
        dec: w => w ? formerMonster.dec(w) : undefined,
    }],
    ['billingWeight', 'oextra.omid', {
        enc: (weight, ctx, obj) => obj.globby ? weight || null : null,
        dec: w => w || undefined,
    }],
];
const SADDLE = C.objectKey.dec('saddle');
const onMap = obj => obj.where === NH.OBJ_FLOOR || obj.where === NH.OBJ_BURIED;

// Index by native how_lost code, including thrown items under 'other'.
const lossReason = C.choice(['none', 'other', 'dropped', 'stolen', 'destroyed', 'used', 'sold', 'migrated']);
const OBJECT = C.mapped('object', {
    id: ['o_id', C.prefixed('object')], type: savedObjectType, placement,
    position: { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; } },
    quantity: 'quan', weight: 'owt', inventoryLetter: ['invlet', C.charCode], artifact: 'oartifact', age: 'age',
    wornMask: { enc: obj => obj.where === NH.OBJ_MIGRATING ? '0' : C.int64.enc(obj.owornmask), dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); } },
    propertiesMask: C.constant('0'), nutritionRemaining: 'oeaten', timersAttached: 'timed', condition: C.record(OBJECT_CONDITION),
    blessed: ['blessed', C.bool], cursed: ['cursed', C.bool],
    knownExact: 'known', knownDescription: 'dknown', knownBuc: 'bknown', knownErosionProof: 'rknown',
    knownContents: 'cknown', knownLock: 'lknown', knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge',
    lit: 'lamplit', greased: 'greased', globby: 'globby', pickedUpPreviously: 'pickup_prev', ghostly: 'ghostly',
    lossReason: ['how_lost', lossReason],
    nameSource: C.derived(obj => obj.oextra?.oname == null ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player'),
    contents: ['cobj', C.objChain],
});
const SADDLE_HISTORY = 'org.nethack.saddle-carrier-history';

// Type fields come last on the wire. On import they must precede the
// saddle carrier and raw overrides, which can both replace corpsenm.
export const object = {
    enc: (obj, ctx) => {
        const record = C.encode(OBJECT, obj, ctx);
        record.extra = C.encode(OBJECT_EXTRA, obj, ctx);
        record.extensions = obj.otyp === SADDLE && obj.where !== NH.OBJ_MIGRATING && obj.corpsenm > 0
            ? { [SADDLE_HISTORY]: { formerCarrier: `monster:${obj.corpsenm}` } } : {};
        const { stateKind } = objectType(obj);
        const typed = stateKind === 'tin' ? tin.enc(obj) : C.encode(STATE_KINDS[stateKind], obj, ctx);
        record.unmodeledState = unmodeledState(obj, typed, record.condition, ctx);
        return Object.assign(record, typed);
    },
    dec: (w, ctx, obj) => {
        C.decode(OBJECT, obj, w, ctx);
        decodeTypeFields(w, ctx, obj);
        C.decode(OBJECT_EXTRA, obj, w.extra, ctx);
        const carrier = w.extensions[SADDLE_HISTORY]?.formerCarrier;
        if (carrier) obj.corpsenm = Number(carrier.slice(8));
        return Object.assign(obj, w.unmodeledState);
    },
};

export { objectType, migrationTraits };
