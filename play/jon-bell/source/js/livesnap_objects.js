// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import placement before wornMask because
// migrating objects use the same native bits for arrival. Decode type
// fields before raw overrides so unusual native values survive a reload.
import {
    bitFlags, schema, bitNames, objectRef, monsterRef, choice, monsterKey, int, enumOf, species,
    historic, registry, moduleKey, objectKey, moduleObjectTypeByKey as extObjectByKey, encode, decode,
    mapped, bool, flag, orAbsent, nativeText, prefixed, charCode, int64, constant, record, objChain,
} from './livesnap_codecs.js';
import { levelAddress, arrival, MONSTER, MONSTER_SHELL } from './livesnap_monsters.js';
import { ext_obj } from './ext_host.js';
import { permonstTemplate } from './makemon.js';

function objectRecordFields() {
    return mapped('object', {
        id: ['o_id', prefixed('object')], type: savedObjectType, placement,
        position: { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; } },
        quantity: 'quan', weight: 'owt', inventoryLetter: ['invlet', charCode], artifact: 'oartifact', age: 'age',
        wornMask: { enc: obj => int64.enc(obj.where === OBJ_MIGRATING ? 0 : obj.owornmask), dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); } },
        propertiesMask: constant('0'), nutritionRemaining: 'oeaten', timersAttached: 'timed', condition: record(OBJECT_CONDITION),
        blessed: ['blessed', bool], cursed: ['cursed', bool],
        knownExact: 'known', knownDescription: 'dknown', knownBuc: 'bknown', knownErosionProof: 'rknown',
        knownContents: 'cknown', knownLock: 'lknown', knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge',
        lit: 'lamplit', greased: 'greased', globby: 'globby', pickedUpPreviously: 'pickup_prev', ghostly: 'ghostly',
        lossReason: ['how_lost', Object.values(OBJECT_LOSS_REASONS)],
        nameSource: { enc: obj => obj.oextra?.oname == null ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player', dec: () => {} },
        contents: ['cobj', objChain],
        '': { enc: () => undefined, dec: (w, ctx, obj) => typeFields.dec(ctx.wire, ctx, obj) },
        extra: record(OBJECT_EXTRA),
        extensions: {
            enc: obj => obj.otyp === SADDLE && obj.where !== OBJ_MIGRATING && obj.corpsenm > 0
                ? { 'org.nethack.saddle-carrier-history': { formerCarrier: `monster:${obj.corpsenm}` } } : {},
            dec: (w, ctx, obj) => {
                const carrier = w['org.nethack.saddle-carrier-history']?.formerCarrier;
                if (carrier) obj.corpsenm = Number(carrier.slice(8));
            },
        },
        unmodeledState,
    });
}

const defs = schema.$defs;
const OBJ_FLOOR = 1, OBJ_CONTAINED = 2, OBJ_MINVENT = 4, OBJ_MIGRATING = 5, OBJ_BURIED = 6, OBJ_ONBILL = 7;
const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const MIGR_NOBREAK = 1024, MIGR_TO_SPECIES = 4096;
const migrationFlags = bitFlags(Object.keys(defs.objectPlacement.oneOf.find(a => a.properties.kind?.const === 'migrating').properties).slice(4, 8).map((k, i) => [k, MIGR_NOBREAK << i]));
const migrationTraits = bitNames('migrationTrait');
/** Where an object is: obj.where plus whichever owner pointer goes with it. */
const placement = {
    enc: (obj, ctx) => {
        const kind = PLACEMENT_KINDS[obj.where], owner = {
            [OBJ_FLOOR]: () => ({ level: ctx.part }), [OBJ_BURIED]: () => ({ level: ctx.part }),
            [OBJ_CONTAINED]: () => ({ container: objectRef.enc(obj.ocontainer, ctx) }),
            [OBJ_MINVENT]: () => ({ monster: monsterRef.enc(obj.ocarry, ctx) }),
            [OBJ_ONBILL]: () => ({ shopkeeper: monsterRef.enc(ctx.billOwner(obj), ctx) }),
            // Migrating objects pack arrival + migrationFlags into `obj.owornmask` (wire `wornMask` is '0'),
            // so `OBJECT` decodes `placement` before `wornMask` (`obj.owornmask ??= Number(w)`).
            [OBJ_MIGRATING]: () => ({
                destination: levelAddress.enc({ dnum: obj.ox, dlevel: obj.oy }, ctx),
                migrationOrigin: levelAddress.enc({ dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel }, ctx),
                arrival: arrival.enc(obj.owornmask & (MIGR_NOBREAK - 1)), ...migrationFlags.enc(obj.owornmask),
                migrationTraits: obj.owornmask & MIGR_TO_SPECIES ? migrationTraits.enc(obj.corpsenm) : [],
            }),
        }[obj.where];
        return { kind, ...owner?.() };
    },
    dec: (w, ctx, obj) => {
        obj.where = PLACEMENT_KINDS.indexOf(w.kind);
        if (w.container) obj.ocontainer = objectRef.dec(w.container, ctx);
        if (w.monster) obj.ocarry = monsterRef.dec(w.monster, ctx);
        if (w.kind !== 'migrating') return;
        ({ dnum: obj.ox, dlevel: obj.oy } = levelAddress.dec(w.destination));
        ({ dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel } = levelAddress.dec(w.migrationOrigin));
        obj.owornmask = arrival.dec(w.arrival) | migrationFlags.dec(w);
        if (w.toSpecies) obj.corpsenm = migrationTraits.dec(w.migrationTraits);
    },
};

// Type-conditioned state: the registry's stateKind names the rows that read
// spe, corpsenm and usecount for that object type.
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4, SPINACH = 1;
const speBits = (codec, mask) => ({ enc: spe => codec.enc(spe & mask), dec: (w, ctx, obj) => { obj.spe = (obj.spe | 0) | codec.dec(w); } });
const corpseGender = ['gender', 'spe', speBits(choice(['unspecified', 'female', 'male', 'neuter']), CORPSTAT_GENDER)];
const SPECIES_GENDER = [['species', 'corpsenm', monsterKey], corpseGender];
const speIs = value => ({ enc: spe => spe === value, dec: (w, ctx, obj) => w ? value : obj.spe | 0 });
const spe1 = speIs(1);
// Use the range minimum for a typed field outside 0..7. The comparison
// in unmodeledState keeps the original spe, e.g. after a wizard wish.
const speInRange0To7 = { enc: spe => spe >= 0 && spe <= 7 ? spe : 0, dec: int.dec };
const speChoice = (codec, fallback) => ({ enc: v => codec.enc(v) ?? fallback, dec: codec.dec });
const speSchemaEnum = field => {
    const keys = defs.object.oneOf.find(arm => arm.properties[field]).properties[field].enum;
    return speChoice(choice(keys), keys[0]);
};
const tinPreparation = enumOf('tinPreparation');
/** eat.c/objnam.c: spe 1 is spinach, a negative spe -(variety + 1), corpsenm the species. */
const tin = {
    enc: obj => obj.spe === SPINACH ? { tinContents: 'spinach', species: species.enc(obj.corpsenm), preparation: null }
        : obj.corpsenm < 0 ? { tinContents: 'empty', species: null, preparation: null }
        : { tinContents: 'monster', species: species.enc(obj.corpsenm),
            preparation: obj.spe < 0 ? tinPreparation.enc(-obj.spe - 1) ?? null : null },
    dec: (w, ctx, obj) => {
        obj.corpsenm = species.dec(w.species);
        obj.spe = w.tinContents === 'spinach' ? SPINACH : w.preparation ? -tinPreparation.dec(w.preparation) - 1 : 0;
    },
};
const speRow = (wire, codec = int) => [[wire, 'spe', codec]];
const speEnum = wire => speRow(wire, speSchemaEnum(wire));
const STATE_KINDS = {
    'none': [], 'tin': [], 'enchantment': speRow('enchantment'), 'charges': speRow('charges'),
    'corpse': SPECIES_GENDER, 'figurine': SPECIES_GENDER,
    'statue': [...SPECIES_GENDER, ['historic', 'spe', speBits({ enc: v => !!v, dec: w => w ? CORPSTAT_HISTORIC : 0 }, CORPSTAT_HISTORIC)]],
    'egg': [['species', 'corpsenm', species], ['laidByHero', 'spe', spe1], ['royalJellyUpgraded', 'spe', speIs(2)]],
    'fruit': speRow('fruit', historic('fruit')),
    'candy wrapper': speRow('wrapper', speChoice(enumOf('candyWrapper'), 'Apollo')),
    'towel': speRow('wetness', speInRange0To7), 'candelabrum': speRow('attachedCandles', speInRange0To7), 'stack variant': speRow('stackVariant', speInRange0To7),
    'magic lamp': speRow('djinniPresent', spe1), 'venom': speRow('createdByHero', spe1),
    'special container': speEnum('specialContents'), 'scare monster scroll': speEnum('pickupState'), 'mail scroll': speEnum('provenance'),
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? monsterRef.enc(ctx.monsterById(mid), ctx) : null,
        dec: w => w ? Number(w.$ref.slice(w.$ref.lastIndexOf(':') + 1)) : 0,
    }]],
    'potion origin': [['fromSink', 'corpsenm', { enc: v => v === 1, dec: w => Number(w) }]],
    'spellbook study': [['studyCount', 'usecount', int]],
    'novel': [['novelIndex', 'corpsenm', int], ['studyCount', 'usecount', int]],
    'light origin': speRow('transformedFromSpecialLight', { enc: spe => spe !== 1, dec: w => w ? 0 : 1 }),
};
/** The registry entry of an object's otyp (a module type's is its `like` type's). */
const objectType = obj => registry.enums.object.find(entry => entry.cIndex === obj.otyp);
/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */
const savedObjectType = {
    enc: obj => moduleKey(ext_obj(obj)) ?? objectKey.enc(obj.otyp),
    dec: (w, ctx, obj) => {
        const type = extObjectByKey(w);
        obj.otyp = type ? type.like : objectKey.dec(w);
        if (type) obj.mod_id = type.id;
    },
};
const typeFields = {
    enc: (obj, ctx) => {
        const { stateKind } = objectType(obj);
        return stateKind === 'tin' ? tin.enc(obj) : encode(STATE_KINDS[stateKind], obj, ctx);
    },
    dec: (w, ctx, obj) => {
        const { stateKind } = objectType(obj);
        if (!(obj.where === OBJ_MIGRATING && (obj.owornmask & MIGR_TO_SPECIES)))
            obj.corpsenm = obj.globby ? monsterKey.dec(objectKey.enc(obj.otyp).slice(8))
                : ['boulder', 'loadstone'].includes(objectKey.enc(obj.otyp)) ? 0 : -1;
        if (stateKind === 'tin') tin.dec(w, ctx, obj);
        else decode(STATE_KINDS[stateKind], obj, w, ctx);
    },
};
/**
 * spe, usecount and corpsenm values the typed fields of this type cannot carry.
 * Round-trips `typeFields` into a throwaway object to detect any leftover values
 * (plus condition bits whose type declares meaning 'none') that must travel verbatim.
 */
const UNMODELED = ['spe', 'usecount', 'corpsenm'];
const unmodeledState = {
    enc: (obj, ctx) => {
        if (obj.where === OBJ_MIGRATING && obj.owornmask & MIGR_TO_SPECIES) return {};
        const typed = typeFields.enc(obj, ctx);
        const projected = { otyp: obj.otyp, usecount: 0 };
        typeFields.dec(typed, ctx, projected);
        const m = objectType(obj).conditionSemantics;
        return {
            ...Object.fromEntries(UNMODELED.filter(f => f !== 'corpsenm' || typed.fromSink !== undefined)
                .filter(f => (obj[f] | 0) !== (projected[f] | 0)).map(f => [f, obj[f] | 0])),
            ...obj.otrapped && m.hazard === 'none' && { otrapped: 1 },
            ...obj.obroken && m.broken === 'none' && { obroken: 1 },
            ...obj.olocked && m.broken !== 'broken lock' && { olocked: 1 },
            ...obj.bypass && { bypass: 1 },
        };
    },
    dec: (w, ctx, obj) => Object.assign(obj, w),
};
// Hazard, damage and lock bits belong to condition only when the type
// gives them that meaning. Otherwise they survive in unmodeledState.
const gatedCond = (pred, codec) => ({ enc: (v, ctx, obj) => !!v && pred(objectType(obj).conditionSemantics), dec: codec.dec });
const OBJECT_CONDITION = mapped('objectCondition', {
    primaryDamage: 'oeroded', secondaryDamage: 'oeroded2', damageProof: 'oerodeproof', rechargeCount: 'recharged',
    onIce: { enc: obj => objectType(obj).conditionSemantics.recharge === 'on ice' && !!obj.recharged, dec: () => {} },
    locked: ['olocked', gatedCond(m => m.broken === 'broken lock', bool)],
    broken: ['obroken', gatedCond(m => m.broken !== 'none', flag)],
    hazardActive: ['otrapped', gatedCond(m => m.hazard !== 'none', flag)],
});
const formerMonster = historic('monster');
const OBJECT_EXTRA = [
    ['givenName', 'oextra.oname', orAbsent(nativeText)],
    ['attachedMonster', 'oextra.omonst', {
        enc: (mon, ctx) => mon ? encode(MONSTER, mon, ctx) : null,
        dec: (w, ctx) => {
            if (!w) return undefined;
            const mon = decode(MONSTER, { ...MONSTER_SHELL }, w, ctx);
            mon.data = permonstTemplate(mon.mnum);
            return mon;
        },
    }],
    // Only one field has a value. A glob uses omid for its billing
    // weight. Otherwise omid is a historical monster id.
    ['associatedIdentity', '', {
        enc: obj => obj.globby ? null : formerMonster.enc(obj.oextra?.omid),
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = formerMonster.dec(w); },
    }],
    ['billingWeight', '', {
        enc: obj => obj.globby && obj.oextra?.omid || null,
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = w; },
    }],
];
const SADDLE = objectKey.dec('saddle');
const onMap = obj => obj.where === OBJ_FLOOR || obj.where === OBJ_BURIED;

// Native how_lost codes in registry order.
const OBJECT_LOSS_REASONS = { none: 0, used: 5, destroyed: 4, stolen: 3, sold: 6, dropped: 2, migrated: 7, other: 1 };
const OBJECT = objectRecordFields();
/** An object record: the common rows plus the direct fields of its type. */
export const object = {
    enc: (obj, ctx) => ({ ...encode(OBJECT, obj, ctx), ...typeFields.enc(obj, ctx) }),
    dec: (w, ctx, obj) => decode(OBJECT, obj, w, { ...ctx, wire: w }),
};

export { objectType, migrationTraits };
