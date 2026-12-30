// ext_types.js — builds the object, monster, and artifact types declared in
// each enabled module's `content` export (phase2/extensions/API.md Section 2:
// "`export const content`: objects and monsters", "`content.artifacts`", and
// "Types made `like` a native one").
//
// How the three type kinds are represented (and why they differ):
//   - Monsters -> REAL species indexes starting at NUMMONS (383), appended to
//     every per-species parallel table in MONSTER_COLUMNS and indexed in
//     `ext.types.monsters[mndx]`.  Appending gives NetHack's field/flag tests
//     the overridden stats automatically while ensuring species-equality checks
//     (e.g. touch_petrifies, gremlin water-split) never match a module type.
//     G_NOGEN is set and G_GENO cleared so random spawns and genocide skip it.
//     Difficulty is recomputed via mstrength(mndx) after columns are populated.
//     Module species have no custom glyphs; display.js maps them through `like`
//     and applies `type.mcolor` when declared.
//   - Objects -> NOT new otyps.  Instances carry the otyp of their `like`
//     native template (inheriting class, glyph, and class-level behaviour) and
//     record their module type id in `obj.mod_id` (stamped in mkobj.js when
//     `game.ext.making` is set).  Engine sites read overrides (name, weight,
//     cost, material, invokable, fixed, holds, box) through `ext_obj(obj)` and
//     `Is_box()`/`Is_container()` (ext_host.js).  This avoids resizing ~30
//     per-otyp tables (12 of them fixed-length TypedArrays).  Stored by id in
//     `ext.types.objects[spec.id]`.
//   - Artifacts -> appended to objnam.js `ARTILIST` (1-based `oartifact` index
//     after NROFARTIFACTS) and added to `ARTI_NOGEN` (`SPFX_NOGEN | SPFX_RESTR`)
//     with `mod_id` linking back to the module object type.  Stored by id in
//     `ext.types.artifacts[spec.id]`.
//
//   - Shared content across modules: a type with the same id and identical
//     canonical JSON in two enabled modules is registered once with both module
//     ids in `type.mods`; the same id with different text refuses the module.
//
// Lifecycle (0 RNG):
//   - ext_build_types(loaded) is called once from ext_host.js ext.load(), after
//     every enabled module's install(api) has finished.  It first calls
//     ext_forget_types() to truncate MONSTER_COLUMNS back to NUMMONS and pop
//     custom ARTILIST/ARTI_NOGEN entries from any prior game in this process,
//     then registers each module's objects -> monsters -> artifacts in
//     config.jsModules order so indexes are deterministic across saves.
//   - Undo / redo: types are static for the session and need no rebuild.
//   - Livesnap import: ext.load() rebuilds the exact same indexes before
//     importPortableSave() decodes monster/artifact keys (livesnap_codecs.js).
import corpsePack from './eat_corpse_data.json' with { type: 'json' };
// Load constants via runtime before terminal enters the state import cycle.
import { types, emptyTypes, invalid, distinct, intRange, isString } from './runtime.js';
import { colornames } from './coloratt.js';
import { mstrength, MONS_AC } from './mondata.js';
import { MONS, MON_HAS_WEAP_ATK, MONS_MSIZE, MONS_MR, MONS_MATTK, MONS_MSOUND, MONS_PMNAMES, MONS_MCONVEYS } from './makemon.js';
import { find_objtype } from './sp_lev.js';
import { ARTILIST, ARTI_NOGEN, OC_NAME, MKOBJ_OC_CLASS, OC_COST } from './objnam.js';
import './artifact.js';

export const MATERIAL_NAMES = ['mysterious', 'liquid', 'wax', 'organic', 'flesh', 'paper',
    'cloth', 'leather', 'wooden', 'bone', 'dragonhide', 'iron',
    'metal', 'copper', 'silver', 'gold', 'platinum', 'mithril',
    'plastic', 'glass', 'gemstone', 'stone'];
const MATERIAL = Object.fromEntries(MATERIAL_NAMES.map((k, i) => [k, i]));
const SPBOOK_CLASS = 10, COIN_CLASS = 12, BALL_CLASS = 15, CHAIN_CLASS = 16, VENOM_CLASS = 17;   // objclass.h

const REFUSED_OBJECT_CLASSES = [COIN_CLASS, BALL_CLASS, CHAIN_CLASS, VENOM_CLASS];

// An object type is `like` one of NetHack's own, written as the game prints
// it: its oc_name, or "<class word> of <oc_name>".
// An artifact follows NetHack's own in artilist[]: never generated, never
// made by naming (SPFX_NOGEN | SPFX_RESTR), with no powers.  `index` is the
// 1-based oartifact slot (ARTILIST is 0-indexed, so length + 1 before push).
const ARTIFACT_LIMITS = { cost: [0, 100000] };
function registerArtifact(modId, spec) {
    const { id, name, object: objectId, cost, identified } = spec;
    const object = types.objects[objectId];
    if (!object || !object.mods.has(modId)) unknownName(objectId, 'object type of the module');
    const type = { ...spec, identified: Boolean(identified), object, index: ARTILIST.length + 1 };
    if (!isTypeName(name) || !inSpecLimits(spec, ARTIFACT_LIMITS)
        || ARTILIST.some((other) => other.name.toLowerCase() === name.toLowerCase()))
        type_error(id);
    ARTILIST.push({ name, otyp: object.like, mod_id: object.id,
        cost: BigInt(cost ?? object.cost ?? OC_COST[object.like]) });
    ARTI_NOGEN.add(type.index);
    return type;
}
const OBJECT_LIMITS = { weight: [0, 30000], cost: [0, 30000] };
function object_type(spec) {
    const validPickupRefusal = isString(/^[ -~]{1,80}$/);
    const like = find_objtype(spec.like, 0) || unknownName(spec.like, 'object');
    const oclass = MKOBJ_OC_CLASS[like];
    const type = { ...spec, like, likeName: spec.like, name: spec.name ?? defaultTypeName(spec.id) };
    const refusedSpellbookLike = oclass === SPBOOK_CLASS && spec.like !== 'novel';
    if (refusedSpellbookLike || REFUSED_OBJECT_CLASSES.includes(oclass))
        invalid(`${spec.id} may not be like ${spec.like}`);
    type.isBoxContainer = ['large box', 'chest'].includes(spec.like);
    const duplicateObjectName = OC_NAME.includes(type.name)
        || Object.values(types.objects).some((other) => other.name === type.name);
    if (!inSpecLimits(spec, OBJECT_LIMITS) || !isTypeName(type.name)
        || duplicateObjectName
        || (spec.holds === false && !type.isBoxContainer)
        || (spec.fixed !== undefined && !validPickupRefusal(spec.fixed)))
        type_error(spec.id);
    if (spec.material !== undefined) type.material = named(MATERIAL, spec.material, 'material');
    return type;
}

const defaultTypeName = id => id.slice(id.indexOf(':') + 1).replaceAll('_', ' ');
const MAX_TYPE_NAME_LEN = 40;
const isTypeName = value => typeof value === 'string' && value.length >= 1 && value.length <= MAX_TYPE_NAME_LEN
    && /^[ -9;-~]+$/.test(value);
const inSpecLimits = (spec, limits) => Object.entries(limits).every(([field, [low, high]]) =>
    spec[field] === undefined || intRange(spec[field], low, high));
const type_error = id => invalid(`${id} has a field out of range or a name in use`);
const unknownName = (word, what) => invalid(`no ${what} "${word}"`);

const MAX_MMOVE = 60;
const MONSTER_LIMITS = {
    level: [0, 49], speed: [0, MAX_MMOVE], ac: [-40, 10], magic_resistance: [0, 100],
    alignment: [-20, 20], weight: [0, 30000], nutrition: [0, 30000],
};

// C bitmasks (monflag.h) and tuple indexes inside makemon_mons.json rows.
// DIET occupies the top 3 bits of mflags1 (0xe0000000), so writes use `>>> 0`.
const G_UNIQ = 4096, G_NOGEN = 512, G_GENO = 32, G_NOCORPSE = 16;
const M1_FLY = 1, M1_BREATHLESS = 1024, M1_DIET = 0xe0000000;
const DIET = { none: 0, carnivore: 0x20000000, herbivore: 0x40000000, omnivore: 0x60000000, metal: 0x80000000 };
const LEVEL = 1, DIFFICULTY = 2, GENO = 3, ALIGNMENT = 4, RESISTS = 5, FLAGS1 = 6, MMOVE = 9;
const named = (table, word, what) => typeof word === 'string' && Object.hasOwn(table, word) ? table[word] : unknownName(word, what);
const color_of = (name) => colornames.find((entry) => entry.name === name && entry.color !== NO_COLOR)?.color
    ?? unknownName(name, 'color');
function monster_type(spec) {
    // Only native species (< NUMMONS) qualify as `like` templates (API.md Section 2).
    if (typeof spec.like !== 'string') invalid('bad like');
    const like = MONS_PMNAMES.findIndex((names, mndx) => mndx < NATIVE_MONSTER_COUNT && names.includes(spec.like));
    const row = [...(MONS[like] ?? unknownName(spec.like, 'monster'))];
    const type = { ...spec, like, likeName: spec.like, name: spec.name ?? defaultTypeName(spec.id), row };
    if (row[GENO] & G_UNIQ) invalid(`${spec.id} is like a unique monster`);
    if (!inSpecLimits(spec, MONSTER_LIMITS)
        || !isTypeName(type.name) || (spec.killer !== undefined && !isTypeName(spec.killer))
        || MONS_PMNAMES.some((names) => names.includes(type.name)))
        type_error(spec.id);
    for (const [field, index] of [['level', LEVEL], ['speed', MMOVE], ['alignment', ALIGNMENT]])
        row[index] = spec[field] ?? row[index];
    row[GENO] = (row[GENO] & ~G_GENO) | G_NOGEN;
    for (const [columnIndex, bit, enabled] of [
        [GENO, G_NOCORPSE, spec.no_corpse],
        [FLAGS1, M1_FLY, spec.flying],
        [FLAGS1, M1_BREATHLESS, spec.breathless]
    ]) {
        if (enabled === undefined) continue;
        const updatedFlags = enabled ? row[columnIndex] | bit : row[columnIndex] & ~bit;
        row[columnIndex] = updatedFlags >>> 0;
    }
    if (spec.diet !== undefined) {
        const otherFlags = row[FLAGS1] & ~M1_DIET;
        row[FLAGS1] = (otherFlags | named(DIET, spec.diet, 'diet')) >>> 0;
    }
    const { resistances, attacks } = spec;
    if (resistances !== undefined) {
        if (!Array.isArray(resistances) || !distinct(resistances))
            invalid(`${spec.id} repeats a resistance`);
        row[RESISTS] = resistances.reduce((mask, resistance) => {
            const bitIndex = named(RESISTANCE, resistance, 'resistance');
            return mask | (1 << bitIndex);
        }, 0);
    }
    // Resolve the sound override once, as object_type does for material.
    if (spec.sound !== undefined) type.sound = named(SOUND, spec.sound, 'sound');
    if (spec.color !== undefined) type.mcolor = color_of(spec.color);
    const none = { aatyp: 0, adtyp: 0, damn: 0, damd: 0 };
    if (attacks !== undefined && (!Array.isArray(attacks) || attacks.length > NATTK))
        invalid(`${spec.id} has too many attacks`);
    if (!attacks) {
        type.mattk = MONS_MATTK[like];
        return type;
    }
    const MAX_DICE_OR_SIDES = 100;
    type.mattk = Array.from({ length: NATTK }, (unused, slot) => {
        if (slot >= attacks.length) return none;
        const attack = attacks[slot];
        if (!Object.hasOwn(attacks, slot) || !attack) invalid('bad attack');
        if (!intRange(attack.dice, 0, MAX_DICE_OR_SIDES)
            || !intRange(attack.sides, 0, MAX_DICE_OR_SIDES))
            invalid(`${spec.id} has an attack out of range`);
        const { type: attackType, damage = DEFAULT_ATTACK_DAMAGE_TYPE } = attack;
        return {
            aatyp: named(ATTACK_TYPE, attackType, 'attack type'),
            adtyp: named(ATTACK_DAMAGE_TYPE, damage, 'damage type'),
            damn: attack.dice,
            damd: attack.sides
        };
    });
    return type;
}

// The spec words of API.md, in the order of the C enums they name.
const ATTACK_TYPE = { claw: 1, bite: 2, kick: 3, butt: 4, touch: 5, sting: 6, hug: 7, spit: 10, breath: 12, gaze: 15, tentacle: 16, weapon: 254 };
const ATTACK_DAMAGE_TYPE = { physical: 0, magic_missile: 1, fire: 2, cold: 3, sleep: 4, shock: 6, poison: 7, acid: 8,
    blind: 11, stun: 12, slow: 13, paralyze: 14, drain_life: 15, drain_energy: 16, wound_legs: 17,
    stick: 19, rust: 24, confuse: 25, drain_dexterity: 30, drain_constitution: 31,
    disease: 33, decay: 34, hallucinate: 36, corrode: 42 };
const DEFAULT_ATTACK_DAMAGE_TYPE = 'physical';
const RESISTANCE = { fire: 0, cold: 1, sleep: 2, disintegration: 3, shock: 4, poison: 5, acid: 6, stone: 7 };
const SOUND = { silent: 0, bark: 1, mew: 2, roar: 3, growl: 5, squeak: 6, squawk: 7, chirp: 8,
    hiss: 9, buzz: 10, grunt: 11, neigh: 12, moo: 13, wail: 14 };
const NATTK = 6;
const NATIVE_OBJECT_COUNT = 481, NATIVE_MONSTER_COUNT = 383, NATIVE_ARTIFACT_COUNT = 33, NO_COLOR = 8;
const isIdSegment = isString(/^[a-z][a-z0-9_]{1,31}$/);

export const monster_named = id => Object.values(types.monsters).find(type => type.id === id);

// Build every loaded module's types, in module order: objects, then monsters,
// then artifacts.  Identical specs with the same id across modules share one
// type owned by each; differing text for the same id refuses the second module.
// Ownership and canonical spec data are shared across all three content kinds.
// No RNG.
const sortedKeysJson = value => JSON.stringify(value, (_, entry) => (entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort()) : entry));
export function ext_build_types(loaded) {
    ext_forget_types();
    try {
        for (const mod of loaded) {
            if (mod.content === undefined) continue;
            const { namespace, objects = [], monsters = [], artifacts = [] } = mod.content ?? {};
            if (!isIdSegment(namespace)) invalid(`bad namespace ${namespace}`);
            const addAll = (specs, find, create) => {
                for (const spec of specs) {
                    const id = typeof spec?.id === 'string' ? spec.id : '';
                    if (!id.startsWith(`${namespace}:`)) invalid(`${spec?.id} outside ${namespace}`);
                    const text = sortedKeysJson(spec), existing = find(id);
                    if (existing) {
                        if (existing.specText !== text || existing.mods.has(mod.id)) invalid(`${id} conflicts across modules`);
                        existing.mods.add(mod.id);
                    } else create({ ...spec, mods: new Set([mod.id]), specText: text });
                }
            };
            addAll(objects, (id) => types.objects[id], (spec) => {
                types.objects[spec.id] = {
                    ...object_type(spec),
                    otyp: NATIVE_OBJECT_COUNT + Object.keys(types.objects).length
                };
            });
            addAll(monsters, monster_named, (spec) => {
                const mndx = MONS.length;
                const type = { ...monster_type(spec), mndx };
                for (const [table, row] of MONSTER_COLUMNS)
                    table[mndx] = row(type, type.like);
                type.row[DIFFICULTY] = mstrength(mndx);
                types.monsters[mndx] = type;
            });
            addAll(artifacts, (id) => types.artifacts[id], (spec) => {
                const type = registerArtifact(mod.id, spec);
                types.artifacts[spec.id] = types.artifactsByIndex[type.index] = type;
            });
        }
        for (const table of [types.objects, types.monsters, types.artifacts]) {
            for (const { id } of Object.values(table)) {
                if (!isIdSegment(id.slice(id.indexOf(':') + 1))) invalid(`bad type id ${id}`);
            }
        }
    } catch (error) {
        ext_forget_types();
        throw error;
    }
}

// Every per-species parallel table, with the row builder for a module species;
// `type` is the finished spec and `like` is the native template's mndx.
// Note: pmnames uses [female, neutral, default] so monPmname() returns `name`
// for every gender; has_weap_atk is derived from the overridden `mattk`.
const inherited = table => [table, (type, like) => table[like]];
const column = (table, field) => [table, (type, like) => type[field] ?? table[like]];
const MONSTER_COLUMNS = [
    [MONS, t => t.row],
    column(MONS_AC, 'ac'),
    column(MONS_MR, 'magic_resistance'),
    inherited(MONS_MSIZE),
    inherited(MONS_MCONVEYS),
    [MONS_MATTK, t => t.mattk],
    [MON_HAS_WEAP_ATK, t => Number(t.mattk.some(a => a.aatyp === ATTACK_TYPE.weapon))],
    column(MONS_MSOUND, 'sound'),
    [MONS_PMNAMES, t => [null, null, t.name]],
    [corpsePack.names, t => t.name],
    column(corpsePack.cwt, 'weight'),
    column(corpsePack.cnutrit, 'nutrition'),
];

// Back to NetHack's own species, for the next game of this process.
function ext_forget_types() {
    for (const [table] of MONSTER_COLUMNS) table.length = NATIVE_MONSTER_COUNT;
    while (ARTILIST.length > NATIVE_ARTIFACT_COUNT) {
        ARTI_NOGEN.delete(ARTILIST.length);
        ARTILIST.pop();
    }
    Object.assign(types, emptyTypes());
}
