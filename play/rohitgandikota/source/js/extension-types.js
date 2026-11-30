// phase2/extensions/API.md:553-840, native template copies and semantic IDs.
import { objects, obj_descr, NUM_OBJECTS, ONAMES, OCLASSES, MATERIALS } from './objects_data.js';
import { mons, NUMMONS, MFLAGS, ATTKS, MSOUND } from './monst_data.js';
import { artifact_names, artifact_records } from './artilist_data.js';
import { mstrength } from './mondata.js';
import { NODIR, ARM_GLOVES, ARM_BOOTS } from './const.js';
import { game } from './gstate.js';

// src/decl.c:90 materialnm[], indexed by include/objclass.h material values.
export const materialNames = ['mysterious', 'liquid', 'wax', 'organic', 'flesh',
    'paper', 'cloth', 'leather', 'wooden', 'bone', 'dragonhide', 'iron',
    'metal', 'copper', 'silver', 'gold', 'platinum', 'mithril', 'plastic',
    'glass', 'gemstone', 'stone'];

const attackTypes = {
    claw: ATTKS.AT_CLAW, bite: ATTKS.AT_BITE, kick: ATTKS.AT_KICK,
    butt: ATTKS.AT_BUTT, touch: ATTKS.AT_TUCH, sting: ATTKS.AT_STNG,
    hug: ATTKS.AT_HUGS, spit: ATTKS.AT_SPIT, breath: ATTKS.AT_BREA,
    gaze: ATTKS.AT_GAZE, tentacle: ATTKS.AT_TENT, weapon: ATTKS.AT_WEAP,
};
const damageTypes = {
    physical: ATTKS.AD_PHYS, magic_missile: ATTKS.AD_MAGM, fire: ATTKS.AD_FIRE,
    cold: ATTKS.AD_COLD, sleep: ATTKS.AD_SLEE, shock: ATTKS.AD_ELEC,
    poison: ATTKS.AD_DRST, acid: ATTKS.AD_ACID, blind: ATTKS.AD_BLND,
    stun: ATTKS.AD_STUN, slow: ATTKS.AD_SLOW, paralyze: ATTKS.AD_PLYS,
    drain_life: ATTKS.AD_DRLI, drain_energy: ATTKS.AD_DREN, wound_legs: ATTKS.AD_LEGS,
    stick: ATTKS.AD_STCK, rust: ATTKS.AD_RUST, confuse: ATTKS.AD_CONF,
    drain_dexterity: ATTKS.AD_DRDX, drain_constitution: ATTKS.AD_DRCO,
    disease: ATTKS.AD_DISE, decay: ATTKS.AD_DCAY, hallucinate: ATTKS.AD_HALU,
    corrode: ATTKS.AD_CORR,
};
const resistances = {
    fire: MFLAGS.MR_FIRE, cold: MFLAGS.MR_COLD, sleep: MFLAGS.MR_SLEEP,
    disintegration: MFLAGS.MR_DISINT, shock: MFLAGS.MR_ELEC, poison: MFLAGS.MR_POISON,
    acid: MFLAGS.MR_ACID, stone: MFLAGS.MR_STONE,
};
const sounds = {
    silent: MSOUND.MS_SILENT, bark: MSOUND.MS_BARK, mew: MSOUND.MS_MEW,
    roar: MSOUND.MS_ROAR, growl: MSOUND.MS_GROWL, squeak: MSOUND.MS_SQEEK,
    squawk: MSOUND.MS_SQAWK, chirp: MSOUND.MS_CHIRP, hiss: MSOUND.MS_HISS,
    buzz: MSOUND.MS_BUZZ, grunt: MSOUND.MS_GRUNT, neigh: MSOUND.MS_NEIGH,
    moo: MSOUND.MS_MOO, wail: MSOUND.MS_WAIL,
};
// src/coloratt.c:12 colornames[], excluding NO_COLOR/transparent.
export const colors = { black: 0, red: 1, green: 2, brown: 3, blue: 4, magenta: 5,
    cyan: 6, gray: 7, grey: 7, orange: 9, 'light green': 10, yellow: 11,
    'light blue': 12, 'light magenta': 13, 'light cyan': 14, white: 15,
    purple: 5, 'light purple': 13, 'bright purple': 13, 'bright red': 9,
    'bright green': 10, 'bright blue': 12, 'bright magenta': 13, 'bright cyan': 14 };
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const classOf = object => typeof object.oc_class === 'number'
    ? object.oc_class : OCLASSES[object.oc_class];

function invalid(id, reason) { throw new TypeError(`extension type '${id}': ${reason}`); }
function fields(spec, allowed) {
    for (const field of Reflect.ownKeys(spec))
        if (!allowed.includes(field)) invalid(spec.id, `unknown field ${String(field)}`);
}
function number(value, min, max, id, field) {
    if (!Number.isInteger(value) || value < min || value > max)
        invalid(id, `${field} must be an integer in ${min}..${max}`);
    return value;
}
function boolean(spec, key) {
    if (own(spec, key) && typeof spec[key] !== 'boolean') invalid(spec.id, `${key} must be boolean`);
}
function name(value, id, field = 'name', max = 40) {
    if (typeof value !== 'string' || value.length < 1 || value.length > max
        || !/^[\x20-\x7e]+$/.test(value) || value.includes(':'))
        invalid(id, `invalid ${field}`);
    return value;
}
function enumValue(table, value, id, field) {
    if (typeof value !== 'string' || !own(table, value)) invalid(id, `invalid ${field}`);
    return table[value];
}
function defaultName(spec) { return spec.id.slice(spec.id.indexOf(':') + 1).replaceAll('_', ' '); }
export function extensionObjectType(otyp) {
    return game.extensionHost?.types.objects[otyp - NUM_OBJECTS];
}
export function extensionArtifactType(art) {
    return game.extensionHost?.types.artifacts[art - artifact_names.length];
}
export function nativeObjectName(index) {
    // objnam.c obj_typename/simple_typename, with the native type known and
    // no player-given name, shuffled appearance or role-specific alias.
    const base = obj_descr[index].oc_name;
    const object = objects[index], oclass = classOf(object);
    if (index === ONAMES.SPE_NOVEL || object.oc_unique) return base;
    const prefix = { [OCLASSES.POTION_CLASS]: 'potion', [OCLASSES.RING_CLASS]: 'ring',
        [OCLASSES.SCROLL_CLASS]: 'scroll', [OCLASSES.WAND_CLASS]: 'wand',
        [OCLASSES.SPBOOK_CLASS]: 'spellbook' }[oclass];
    if (prefix) return `${prefix} of ${base}`;
    if (oclass === OCLASSES.ARMOR_CLASS) {
        if (object.oc_subtyp === ARM_GLOVES || object.oc_subtyp === ARM_BOOTS)
            return `pair of ${base}`;
        if (index >= ONAMES.GRAY_DRAGON_SCALES && index <= ONAMES.YELLOW_DRAGON_SCALES)
            return `set of ${base}`;
    }
    if (index === ONAMES.FLINT || (object.oc_material === MATERIALS.GEMSTONE
        && ![ONAMES.DILITHIUM_CRYSTAL, ONAMES.RUBY, ONAMES.DIAMOND, ONAMES.SAPPHIRE,
            ONAMES.BLACK_OPAL, ONAMES.EMERALD, ONAMES.OPAL].includes(index)))
        return `${base} stone`;
    return base;
}

// Return additions only. Native reset owners install these after resetting their
// per-game tables; shared generated arrays and native random-generation bounds
// are never changed here. Every index has a separate mod: semantic identity.
export function buildExtensionTypes(registry) {
    const result = { objects: [], monsters: [], artifacts: [] };
    for (const entry of registry.objects) {
        const spec = entry.spec;
        fields(spec, ['id', 'like', 'name', 'weight', 'cost', 'material', 'invokable', 'fixed', 'holds']);
        if (typeof spec.like !== 'string') invalid(spec.id, 'like must name a native object');
        const like = objects.findIndex((_, index) => index < NUM_OBJECTS
            && nativeObjectName(index) === spec.like);
        if (like < 0) invalid(spec.id, 'like must name a native object');
        const proto = objects[like], oclass = classOf(proto);
        if ((oclass === OCLASSES.SPBOOK_CLASS && like !== ONAMES.SPE_NOVEL)
            || [OCLASSES.COIN_CLASS, OCLASSES.BALL_CLASS, OCLASSES.CHAIN_CLASS,
                OCLASSES.VENOM_CLASS].includes(oclass))
            invalid(spec.id, 'forbidden object template');
        const index = NUM_OBJECTS + result.objects.length;
        const data = { ...proto, oc_class: oclass, oc_name_idx: index, oc_descr_idx: index,
            oc_uname: null, oc_name_known: 1, oc_encountered: 1, oc_prob: 0, oc_unique: 0 };
        for (const field of ['weight', 'cost']) if (own(spec, field))
            data[`oc_${field}`] = number(spec[field], 0, 30000, spec.id, field);
        if (own(spec, 'material')) {
            const material = materialNames.indexOf(spec.material);
            if (material < 0) invalid(spec.id, 'invalid material');
            data.oc_material = material;
        }
        if (oclass === OCLASSES.WAND_CLASS) data.oc_dir = NODIR;
        boolean(spec, 'invokable'); boolean(spec, 'holds');
        if (own(spec, 'holds') && ![ONAMES.LARGE_BOX, ONAMES.CHEST].includes(like))
            invalid(spec.id, 'holds is only valid for a large box or chest template');
        if (own(spec, 'fixed')) {
            if (typeof spec.fixed !== 'string' || !/^[\x20-\x7e]{1,80}$/.test(spec.fixed))
                invalid(spec.id, 'invalid fixed refusal text');
        }
        const objectName = name(own(spec, 'name') ? spec.name : defaultName(spec), spec.id);
        result.objects.push({ id: spec.id, key: `mod:${spec.id}`, index, like,
            owners: [...entry.owners], data, descr: { oc_name: objectName, oc_descr: null },
            invokable: spec.invokable ?? false, fixed: spec.fixed ?? null,
            holds: spec.holds ?? true });
    }

    const usedMonsterNames = new Set(mons.slice(0, NUMMONS)
        .flatMap(mon => mon.pmnames.filter(Boolean)).map(value => value.toLowerCase()));
    for (const entry of registry.monsters) {
        const spec = entry.spec;
        fields(spec, ['id', 'like', 'name', 'level', 'speed', 'ac', 'magic_resistance',
            'alignment', 'weight', 'nutrition', 'flying', 'breathless', 'no_corpse',
            'diet', 'resistances', 'killer', 'sound', 'color', 'attacks']);
        if (typeof spec.like !== 'string') invalid(spec.id, 'like must name a native monster');
        const like = mons.findIndex((mon, index) => index < NUMMONS && mon.pmnames[2] === spec.like);
        if (like < 0 || (mons[like].geno & MFLAGS.G_UNIQ))
            invalid(spec.id, 'like must name a non-unique native monster');
        const index = NUMMONS + result.monsters.length;
        const monsterName = name(own(spec, 'name') ? spec.name : defaultName(spec), spec.id);
        if (usedMonsterNames.has(monsterName.toLowerCase())) invalid(spec.id, 'monster name already exists');
        usedMonsterNames.add(monsterName.toLowerCase());
        const data = structuredClone(mons[like]);
        data.pmidx = index;
        // JS represents C's uniform name with its normal neutral fallback.
        data.pmnames = [null, null, monsterName];
        data.geno = (data.geno & ~MFLAGS.G_GENO) | MFLAGS.G_NOGEN;
        for (const [field, target, min, max] of [
            ['level', 'mlevel', 0, 49], ['speed', 'mmove', 0, 60], ['ac', 'ac', -40, 10],
            ['magic_resistance', 'mr', 0, 100], ['alignment', 'maligntyp', -20, 20],
            ['weight', 'cwt', 0, 30000], ['nutrition', 'cnutrit', 0, 30000],
        ]) if (own(spec, field)) data[target] = number(spec[field], min, max, spec.id, field);
        for (const [field, flag] of [['flying', MFLAGS.M1_FLY], ['breathless', MFLAGS.M1_BREATHLESS]]) {
            boolean(spec, field);
            if (own(spec, field)) data.mflags1 = ((data.mflags1 & ~flag) | (spec[field] ? flag : 0)) >>> 0;
        }
        boolean(spec, 'no_corpse');
        if (own(spec, 'no_corpse')) data.geno = (data.geno & ~MFLAGS.G_NOCORPSE)
            | (spec.no_corpse ? MFLAGS.G_NOCORPSE : 0);
        if (own(spec, 'diet')) {
            const diet = enumValue({ none: 0, carnivore: MFLAGS.M1_CARNIVORE,
                herbivore: MFLAGS.M1_HERBIVORE, omnivore: MFLAGS.M1_OMNIVORE,
                metal: MFLAGS.M1_METALLIVORE }, spec.diet, spec.id, 'diet');
            data.mflags1 = ((data.mflags1 & ~(MFLAGS.M1_CARNIVORE | MFLAGS.M1_HERBIVORE
                | MFLAGS.M1_METALLIVORE)) | diet) >>> 0;
        }
        if (own(spec, 'resistances')) {
            if (!Array.isArray(spec.resistances) || new Set(spec.resistances).size !== spec.resistances.length)
                invalid(spec.id, 'resistances must be a list without duplicates');
            data.mresists = spec.resistances.reduce((bits, value) => bits
                | enumValue(resistances, value, spec.id, 'resistance'), 0);
        }
        if (own(spec, 'attacks')) {
            if (!Array.isArray(spec.attacks) || spec.attacks.length > 6)
                invalid(spec.id, 'attacks must contain at most six entries');
            data.mattk = spec.attacks.map(attack => {
                if (!attack || typeof attack !== 'object' || Array.isArray(attack))
                    invalid(spec.id, 'invalid attack');
                fields(attack, ['type', 'damage', 'dice', 'sides']);
                return [enumValue(attackTypes, attack.type, spec.id, 'attack type'),
                    enumValue(damageTypes, own(attack, 'damage') ? attack.damage : 'physical', spec.id, 'damage'),
                    number(attack.dice, 0, 100, spec.id, 'dice'), number(attack.sides, 0, 100, spec.id, 'sides')];
            });
            while (data.mattk.length < 6) data.mattk.push([0, 0, 0, 0]);
        }
        if (own(spec, 'sound')) data.msound = enumValue(sounds, spec.sound, spec.id, 'sound');
        if (own(spec, 'color')) data.mcolor = enumValue(colors, spec.color, spec.id, 'color');
        if (own(spec, 'killer')) name(spec.killer, spec.id, 'killer');
        data.difficulty = mstrength(data);
        result.monsters.push({ id: spec.id, key: `mod:${spec.id}`, index, like,
            owners: [...entry.owners], data, killer: spec.killer ?? null,
            color: own(spec, 'color') ? data.mcolor : null,
            vitality: { born: 0, died: 0, mvflags: data.geno & MFLAGS.G_NOCORPSE } });
    }

    // artifact_name() ignores a leading "the " as well as case.
    const artifactName = value => value.replace(/^the /i, '').toLowerCase();
    const usedArtifactNames = new Set(artifact_names.map(artifactName));
    for (const entry of registry.artifacts) {
        const spec = entry.spec;
        fields(spec, ['id', 'object', 'name', 'cost', 'identified']);
        const type = result.objects.find(object => object.id === spec.object
            && entry.owners.every(owner => object.owners.includes(owner)));
        if (!type) invalid(spec.id, 'artifact object must be declared by its module');
        name(spec.name, spec.id);
        if (usedArtifactNames.has(artifactName(spec.name))) invalid(spec.id, 'artifact name already exists');
        usedArtifactNames.add(artifactName(spec.name));
        boolean(spec, 'identified');
        // artifact_records uses native token strings for these zero/default fields.
        // include/artifact.h:15-16 SPFX_NOGEN | SPFX_RESTR.
        const data = { ...artifact_records[0], spfx: 0x00000001 | 0x00000002,
            cost: own(spec, 'cost') ? number(spec.cost, 0, 100000, spec.id, 'cost') : type.data.oc_cost };
        result.artifacts.push({ id: spec.id, key: `mod:${spec.id}`,
            index: artifact_names.length + result.artifacts.length,
            owners: [...entry.owners], name: spec.name, otyp: type.index,
            identified: spec.identified ?? false, data });
    }
    return result;
}
