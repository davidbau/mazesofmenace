// ext_types.js — builds the object, monster, and artifact types declared in
// each enabled module's `content` export (phase2/extensions/API.md Section 2:
// "`export const content`: objects and monsters", "`content.artifacts`", and
// "Types made `like` a native one").
//
// How the three type kinds are represented (and why they differ):
//   - Monsters -> REAL species indexes starting at NUMMONS (383), appended to
//     every per-species parallel table in MONSTER_COLUMNS (plus any external
//     tables registered via ext_monster_column()) and indexed in
//     `ext_types.monsters[mndx]`.  Appending gives NetHack's field/flag tests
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
//     `ext_types.objects[spec.id]`.
//   - Artifacts -> appended to objnam.js `ARTILIST` (1-based `oartifact` index
//     after NROFARTIFACTS) and added to `ARTI_NOGEN` (`SPFX_NOGEN | SPFX_RESTR`)
//     with `mod_id` linking back to the module object type.  Stored by id in
//     `ext_types.artifacts[spec.id]`.
//
//   - Shared content across modules: a type with the same id and identical
//     canonical JSON in two enabled modules is registered once with both module
//     ids in `type.mods`; the same id with different text refuses the module.
//
// Lifecycle (0 RNG):
//   - ext_build_types(loaded) is called once from ext_host.js ext_load(), after
//     every enabled module's install(api) has finished.  It first calls
//     ext_forget_types() to truncate MONSTER_COLUMNS back to NUMMONS and pop
//     custom ARTILIST/ARTI_NOGEN entries from any prior game in this process,
//     then registers each module's objects -> monsters -> artifacts in
//     config.jsModules order so indexes are deterministic across saves.
//   - Undo / redo: types are static for the session and need no rebuild.
//   - Livesnap import: ext_load() rebuilds the exact same indexes before
//     importRecord() decodes monster/artifact keys (livesnap_codecs.js).
import monsPack from './makemon_mons.json' with { type: 'json' };
import monArmedPack from './makemon_mons_armed.json' with { type: 'json' };
import monMsizePack from './makemon_msize.json' with { type: 'json' };
import monMrPack from './makemon_mr.json' with { type: 'json' };
import monAcPack from './makemon_ac.json' with { type: 'json' };
import monMattkPack from './makemon_mattk.json' with { type: 'json' };
import monMsoundPack from './makemon_msound.json' with { type: 'json' };
import monPmnamesPack from './makemon_pmnames.json' with { type: 'json' };
import monMconveysPack from './makemon_mconveys.json' with { type: 'json' };
import corpsePack from './eat_corpse_data.json' with { type: 'json' };
import { NUMMONS } from './pm.generated.js';
import { NATTK, SPBOOK_CLASS, COIN_CLASS } from './const.js';
import { NO_COLOR } from './terminal.js';
import { OC_NAME } from './oc_name_data.js';
import { MKOBJ_OC_CLASS } from './mkobj_data.js';
import { colornames } from './coloratt.js';
import { mstrength } from './mondata.js';
import { ext_types } from './ext_host.js';
import { find_objtype } from './sp_lev.js';
import { ARTILIST, ARTI_NOGEN } from './objnam.js';
import { OC_COST } from './oc_cost_data.js';

const NROFARTIFACTS = ARTILIST.length;

// The spec words of API.md, in the order of the C enums they name.
const ordinals = (words, first = 0) => Object.fromEntries(words.split(' ').map((word, at) => [word, first + at]));
const ATTACK_TYPE = { ...ordinals('claw bite kick butt touch sting hug', 1), spit: 10, breath: 12, gaze: 15,
    tentacle: 16, weapon: 254 };
const DAMAGE_TYPE = { ...ordinals('physical magic_missile fire cold sleep'), shock: 6, poison: 7, acid: 8,
    ...ordinals('blind stun slow paralyze drain_life drain_energy wound_legs', 11), stick: 19, rust: 24,
    confuse: 25, drain_dexterity: 30, drain_constitution: 31, disease: 33, decay: 34, hallucinate: 36,
    corrode: 42 };
const RESISTANCE = ordinals('fire cold sleep disintegration shock poison acid stone');
const SOUND = { ...ordinals('silent bark mew roar'), ...ordinals('growl squeak squawk chirp hiss buzz grunt neigh moo wail', 5) };
export const MATERIAL_NAMES = ('mysterious liquid wax organic flesh paper cloth leather wooden bone dragonhide iron'
    + ' metal copper silver gold platinum mithril plastic glass gemstone stone').split(' ');
const MATERIAL = ordinals(MATERIAL_NAMES.join(' '));
const BALL_CLASS = 15, CHAIN_CLASS = 16, VENOM_CLASS = 17;   // objclass.h
// C bitmasks (monflag.h) and tuple indexes inside makemon_mons.json rows.
// DIET occupies the top 3 bits of mflags1 (0xe0000000), so writes use `>>> 0`.
const G_UNIQ = 0x1000, G_NOGEN = 0x0200, G_GENO = 0x0020, G_NOCORPSE = 0x0010;
const M1_FLY = 0x1, M1_BREATHLESS = 0x400, M1_DIET = 0xe0000000;
const DIET = { none: 0, carnivore: 0x20000000, herbivore: 0x40000000, omnivore: 0x60000000, metal: 0x80000000 };
const MONS_ROW = { mlevel: 1, difficulty: 2, geno: 3, maligntyp: 4, mresists: 5, mflags1: 6, mmove: 9 };

// Every per-species parallel table, with the row builder for a module species;
// `type` is the finished spec and `like` is the native template's mndx.
// Note: pmnames uses [female, neutral, default] so monPmname() returns `name`
// for every gender; has_weap_atk is derived from the overridden `mattk`.
const MONSTER_COLUMNS = [
    [monsPack.mons, (type) => type.row],
    [monAcPack.ac, (type, like) => type.ac ?? monAcPack.ac[like]],
    [monMrPack.mr, (type, like) => type.magic_resistance ?? monMrPack.mr[like]],
    [monMsizePack.msize, (type, like) => monMsizePack.msize[like]],
    [monMconveysPack.mconveys, (type, like) => monMconveysPack.mconveys[like]],
    [monMattkPack.mattk, (type) => type.mattk],
    [monArmedPack.has_weap_atk, (type) => Number(type.mattk.some((attack) => attack.aatyp === ATTACK_TYPE.weapon))],
    [monMsoundPack.msound, (type, like) => (type.sound ? SOUND[type.sound] : monMsoundPack.msound[like])],
    [monPmnamesPack.pmnames, (type) => [null, null, type.name]],
    [corpsePack.names, (type) => type.name],
    [corpsePack.cwt, (type, like) => type.weight ?? corpsePack.cwt[like]],
    [corpsePack.cnutrit, (type, like) => type.nutrition ?? corpsePack.cnutrit[like]],
];
// An engine file with a per-species table of its own adds it here.
export const ext_monster_column = (table, row) => { MONSTER_COLUMNS.push([table, row]); };

const PLAIN_NAME = /^[ -9;-~]{1,40}$/;   // 1 to 40 printable characters, no ':'
const isPlain = (s) => typeof s === 'string' && PLAIN_NAME.test(s);
const within = (value, low, high) => value === undefined || (Number.isInteger(value) && value >= low && value <= high);
const intRange = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const canonical = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort()) : x));
const named = (table, word, what) => {
    if (!(word in table)) throw new Error(`no ${what} "${word}"`);
    return table[word];
};
const default_name = (id) => id.slice(id.indexOf(':') + 1).replaceAll('_', ' ');
const color_of = (name) => colornames.find((entry) => entry.name === name && entry.color !== NO_COLOR)?.color
    ?? named({}, name, 'color');

function monster_type(mod, spec, specText) {
    // Only native species (< NUMMONS) qualify as `like` templates (API.md Section 2).
    const like = monPmnamesPack.pmnames.findIndex((names, mndx) => mndx < NUMMONS && names.includes(spec.like));
    const row = [...(monsPack.mons[like] ?? named({}, spec.like, 'monster'))];
    const type = { ...spec, mod_id: spec.id, mod, mods: new Set([mod]), specText, like,
        name: spec.name ?? default_name(spec.id), row };
    if (row[MONS_ROW.geno] & G_UNIQ) throw new Error(`${spec.id} is like a unique monster`);
    if (!within(spec.level, 0, 49) || !within(spec.speed, 0, 60) || !within(spec.ac, -40, 10)
        || !within(spec.magic_resistance, 0, 100) || !within(spec.alignment, -20, 20)
        || !within(spec.weight, 0, 30000) || !within(spec.nutrition, 0, 30000)
        || !isPlain(type.name) || (spec.killer !== undefined && !isPlain(spec.killer))
        || monPmnamesPack.pmnames.some((names) => names.includes(type.name)))
        throw new Error(`${spec.id} has a field out of range or a name in use`);
    row[MONS_ROW.mlevel] = spec.level ?? row[MONS_ROW.mlevel];
    row[MONS_ROW.mmove] = spec.speed ?? row[MONS_ROW.mmove];
    row[MONS_ROW.maligntyp] = spec.alignment ?? row[MONS_ROW.maligntyp];
    row[MONS_ROW.geno] = (row[MONS_ROW.geno] & ~G_GENO) | G_NOGEN;
    const set = (index, bit, on) => { if (on !== undefined) row[index] = (on ? row[index] | bit : row[index] & ~bit) >>> 0; };
    set(MONS_ROW.geno, G_NOCORPSE, spec.no_corpse);
    set(MONS_ROW.mflags1, M1_FLY, spec.flying);
    set(MONS_ROW.mflags1, M1_BREATHLESS, spec.breathless);
    if (spec.diet !== undefined) row[MONS_ROW.mflags1] = ((row[MONS_ROW.mflags1] & ~M1_DIET) | named(DIET, spec.diet, 'diet')) >>> 0;
    if (spec.resistances !== undefined) {
        if (!Array.isArray(spec.resistances) || new Set(spec.resistances).size !== spec.resistances.length)
            throw new Error(`${spec.id} repeats a resistance`);
        row[MONS_ROW.mresists] = spec.resistances.reduce((bits, word) => bits | (1 << named(RESISTANCE, word, 'resistance')), 0);
    }
    if (spec.sound !== undefined) named(SOUND, spec.sound, 'sound');
    if (spec.color !== undefined) type.mcolor = color_of(spec.color);
    const none = { aatyp: 0, adtyp: 0, damn: 0, damd: 0 };
    if (spec.attacks !== undefined && (!Array.isArray(spec.attacks) || spec.attacks.length > NATTK))
        throw new Error(`${spec.id} has too many attacks`);
    type.mattk = !spec.attacks ? monMattkPack.mattk[like] : Array.from({ length: NATTK }, (unused, slot) => {
        const attack = spec.attacks[slot];
        if (attack && (!intRange(attack.dice, 0, 100) || !intRange(attack.sides, 0, 100)))
            throw new Error(`${spec.id} has an attack out of range`);
        return !attack ? none : { aatyp: named(ATTACK_TYPE, attack.type, 'attack type'),
            adtyp: named(DAMAGE_TYPE, attack.damage ?? 'physical', 'damage type'), damn: attack.dice, damd: attack.sides };
    });
    return type;
}

// An object type is `like` one of NetHack's own, written as the game prints
// it: its oc_name, or "<class word> of <oc_name>".
function object_type(mod, spec, specText) {
    const like = find_objtype(spec.like, 0) || named({}, spec.like, 'object');
    const oclass = MKOBJ_OC_CLASS[like];
    const type = { ...spec, mod, mods: new Set([mod]), specText, like, name: spec.name ?? default_name(spec.id) };
    // Disallow spellbooks other than "novel", plus coins, ball, chain, and venom;
    // only "large box" / "chest" get box=true (gating Is_box/Is_container/holds).
    if ((oclass === SPBOOK_CLASS && spec.like !== 'novel') || [COIN_CLASS, BALL_CLASS, CHAIN_CLASS, VENOM_CLASS].includes(oclass))
        throw new Error(`${spec.id} may not be like ${spec.like}`);
    type.box = ['large box', 'chest'].includes(spec.like);
    if (!within(spec.weight, 0, 30000) || !within(spec.cost, 0, 30000) || !isPlain(type.name)
        || OC_NAME.includes(type.name) || Object.values(ext_types.objects).some((other) => other.name === type.name)
        || (spec.holds === false && !type.box)
        || (spec.fixed !== undefined && (typeof spec.fixed !== 'string' || !/^[ -~]{1,80}$/.test(spec.fixed))))
        throw new Error(`${spec.id} has a field out of range or a name in use`);
    if (spec.material !== undefined) type.material = named(MATERIAL, spec.material, 'material');
    return type;
}

// An artifact follows NetHack's own in artilist[]: never generated, never
// made by naming (SPFX_NOGEN | SPFX_RESTR), with no powers.  `index` is the
// 1-based oartifact slot (ARTILIST is 0-indexed, so length + 1 before push).
function artifact_type(mod, spec, objects, specText) {
    const object = objects[spec.object];
    if (!object?.mods.has(mod)) named({}, spec.object, 'object type of the module');
    const type = { ...spec, mod, mods: new Set([mod]), specText, object, index: ARTILIST.length + 1 };
    if (!isPlain(spec.name) || !within(spec.cost, 0, 100000)
        || ARTILIST.some((other) => other.name.toLowerCase() === spec.name.toLowerCase()))
        throw new Error(`${spec.id} has a field out of range or a name in use`);
    ARTILIST.push({ name: spec.name, otyp: object.like, mod_id: object.id,
        cost: BigInt(spec.cost ?? object.cost ?? OC_COST[object.like]) });
    ARTI_NOGEN.add(type.index);
    return type;
}

// Build every loaded module's types, in module order: objects, then monsters,
// then artifacts.  Identical specs with the same id across modules share one
// type owned by each; differing text for the same id refuses the second module.
// No RNG.
export function ext_build_types(loaded) {
    ext_forget_types();
    const share = (existing, specText, modId, id) => {
        if (!existing) return false;
        if (existing.specText !== specText) throw new Error(`${id} conflicts with another module's definition`);
        existing.mods.add(modId);
        return true;
    };
    for (const mod of loaded) {
        const { namespace, objects = [], monsters = [], artifacts = [] } = mod.content ?? {};
        const owned = (spec) => {
            if (!String(spec.id).startsWith(`${namespace}:`)) throw new Error(`${spec.id} is outside the namespace ${namespace}`);
            return [spec, canonical(spec)];
        };
        for (const raw of objects) {
            const [spec, text] = owned(raw);
            if (!share(ext_types.objects[spec.id], text, mod.id, spec.id))
                ext_types.objects[spec.id] = object_type(mod.id, spec, text);
        }
        for (const raw of monsters) {
            const [spec, text] = owned(raw);
            const prev = Object.values(ext_types.monsters).find((t) => t.id === spec.id);
            if (share(prev, text, mod.id, spec.id)) continue;
            const mndx = monsPack.mons.length, type = { ...monster_type(mod.id, spec, text), mndx };
            for (const [table, row] of MONSTER_COLUMNS) table[mndx] = row(type, type.like);
            // Recompute monster difficulty after all MONSTER_COLUMNS rows exist (API.md Section 2).
            type.row[MONS_ROW.difficulty] = mstrength(mndx);
            ext_types.monsters[mndx] = type;
        }
        for (const raw of artifacts) {
            const [spec, text] = owned(raw);
            if (!share(ext_types.artifacts[spec.id], text, mod.id, spec.id))
                ext_types.artifacts[spec.id] = artifact_type(mod.id, spec, ext_types.objects, text);
        }
    }
}

// Back to NetHack's own species, for the next game of this process.
export function ext_forget_types() {
    for (const [table] of MONSTER_COLUMNS) table.length = NUMMONS;
    while (ARTILIST.length > NROFARTIFACTS) ARTI_NOGEN.delete(ARTILIST.length), ARTILIST.pop();
    Object.assign(ext_types, { objects: {}, monsters: {}, artifacts: {} });
}
