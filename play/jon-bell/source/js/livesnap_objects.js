// An object has one flat wire record. Its type (or module prototype)
// selects additional fields. Import placement before wornMask because
// migrating objects use the same native bits for arrival. Decode type
// fields before raw overrides so unusual native values survive a reload.
import * as C from './livesnap_codecs.js';
import { levelAddress, arrival, MONSTER, MONSTER_SHELL } from './livesnap_monsters.js';
import * as NH from './const.js';
import { ext_obj } from './ext_host.js';
import { permonstTemplate } from './makemon.js';

function objectRecordFields() {
    return C.mapped('object', {
        id: ['o_id', C.prefixed('object')], type: savedObjectType, placement,
        position: { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; } },
        quantity: 'quan', weight: 'owt', inventoryLetter: ['invlet', C.charCode], artifact: 'oartifact', age: 'age',
        wornMask: { enc: obj => obj.where === NH.OBJ_MIGRATING ? '0' : C.int64.enc(obj.owornmask), dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); } },
        propertiesMask: C.constant('0'), nutritionRemaining: 'oeaten', timersAttached: 'timed', condition: C.record(OBJECT_CONDITION),
        blessed: ['blessed', C.bool], cursed: ['cursed', C.bool],
        knownExact: 'known', knownDescription: 'dknown', knownBuc: 'bknown', knownErosionProof: 'rknown',
        knownContents: 'cknown', knownLock: 'lknown', knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge',
        lit: 'lamplit', greased: 'greased', globby: 'globby', pickedUpPreviously: 'pickup_prev', ghostly: 'ghostly',
        lossReason: ['how_lost', Object.values(OBJECT_LOSS_REASONS)],
        nameSource: { enc: obj => obj.oextra?.oname == null ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player', dec: () => {} },
        contents: ['cobj', C.objChain],
        '': { enc: () => undefined, dec: (w, ctx, obj) => typeFields.dec(ctx.wire, ctx, obj) },
        extra: C.record(OBJECT_EXTRA),
        extensions: {
            enc: obj => obj.otyp === SADDLE && obj.where !== NH.OBJ_MIGRATING && obj.corpsenm > 0
                ? { 'org.nethack.saddle-carrier-history': { formerCarrier: `monster:${obj.corpsenm}` } } : {},
            dec: (w, ctx, obj) => {
                const carrier = w['org.nethack.saddle-carrier-history']?.formerCarrier;
                if (carrier) obj.corpsenm = Number(carrier.slice(8));
            },
        },
        unmodeledState,
    });
}

const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const migrationFlags = C.bitFlags(Object.keys(C.defs.objectPlacement.oneOf.find(a => a.properties.kind?.const === 'migrating').properties).slice(4, 8).map((k, i) => [k, NH.MIGR_NOBREAK << i]));
const migrationTraits = C.bitNames('migrationTrait');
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
                destination: levelAddress.enc({ dnum: obj.ox, dlevel: obj.oy }, ctx),
                migrationOrigin: levelAddress.enc({ dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel }, ctx),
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
        ({ dnum: obj.ox, dlevel: obj.oy } = levelAddress.dec(w.destination));
        ({ dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel } = levelAddress.dec(w.migrationOrigin));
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
    enc: obj => obj.spe === SPINACH ? { tinContents: 'spinach', species: C.species.enc(obj.corpsenm), preparation: null }
        : obj.corpsenm < 0 ? { tinContents: 'empty', species: null, preparation: null }
        : { tinContents: 'monster', species: C.species.enc(obj.corpsenm),
            preparation: obj.spe < 0 ? tinPreparation.enc(-obj.spe - 1) ?? null : null },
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
        enc: (mid, ctx) => mid > 0 ? C.monsterRef.enc(ctx.monsterById(mid), ctx) : null,
        dec: w => w ? Number(w.$ref.slice(w.$ref.lastIndexOf(':') + 1)) : 0,
    }]],
    'potion origin': [['fromSink', 'corpsenm', { enc: v => v === 1, dec: w => Number(w) }]],
    'spellbook study': [['studyCount', 'usecount', C.int]],
    'novel': [['novelIndex', 'corpsenm', C.int], ['studyCount', 'usecount', C.int]],
    'light origin': speRow('transformedFromSpecialLight', { enc: spe => spe !== 1, dec: w => w ? 0 : 1 }),
};
/** The registry entry of an object's otyp (a module type's is its `like` type's). */
const objectType = obj => C.enums.object.find(entry => entry.cIndex === obj.otyp);
/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */
const savedObjectType = {
    enc: obj => C.moduleKey(ext_obj(obj)) ?? C.objectKey.enc(obj.otyp),
    dec: (w, ctx, obj) => {
        const type = C.moduleObjectTypeByKey(w);
        obj.otyp = type ? type.like : C.objectKey.dec(w);
        if (type) obj.mod_id = type.id;
    },
};
const typeFields = {
    enc: (obj, ctx) => {
        const { stateKind } = objectType(obj);
        return stateKind === 'tin' ? tin.enc(obj) : C.encode(STATE_KINDS[stateKind], obj, ctx);
    },
    dec: (w, ctx, obj) => {
        const { stateKind } = objectType(obj);
        if (!(obj.where === NH.OBJ_MIGRATING && (obj.owornmask & NH.MIGR_TO_SPECIES)))
            obj.corpsenm = obj.globby ? C.monsterKey.dec(C.objectKey.enc(obj.otyp).slice(8))
                : ['boulder', 'loadstone'].includes(C.objectKey.enc(obj.otyp)) ? 0 : -1;
        if (stateKind === 'tin') tin.dec(w, ctx, obj);
        else C.decode(STATE_KINDS[stateKind], obj, w, ctx);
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
        if (obj.where === NH.OBJ_MIGRATING && obj.owornmask & NH.MIGR_TO_SPECIES) return {};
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
const OBJECT_CONDITION = C.mapped('objectCondition', {
    primaryDamage: 'oeroded', secondaryDamage: 'oeroded2', damageProof: 'oerodeproof', rechargeCount: 'recharged',
    onIce: { enc: obj => objectType(obj).conditionSemantics.recharge === 'on ice' && !!obj.recharged, dec: () => {} },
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
    ['associatedIdentity', '', {
        enc: obj => obj.globby ? null : formerMonster.enc(obj.oextra?.omid),
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = formerMonster.dec(w); },
    }],
    ['billingWeight', '', {
        enc: obj => obj.globby ? obj.oextra?.omid || null : null,
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = w; },
    }],
];
const SADDLE = C.objectKey.dec('saddle');
const onMap = obj => obj.where === NH.OBJ_FLOOR || obj.where === NH.OBJ_BURIED;

// Native how_lost codes in registry order.
const OBJECT_LOSS_REASONS = { none: 0, used: 5, destroyed: 4, stolen: 3, sold: 6, dropped: 2, migrated: 7, other: 1 };
const OBJECT = objectRecordFields();
/** An object record: the common rows plus the direct fields of its type. */
export const object = {
    enc: (obj, ctx) => ({ ...C.encode(OBJECT, obj, ctx), ...typeFields.enc(obj, ctx) }),
    dec: (w, ctx, obj) => C.decode(OBJECT, obj, w, { ...ctx, wire: w }),
};

export { objectType, migrationTraits };
