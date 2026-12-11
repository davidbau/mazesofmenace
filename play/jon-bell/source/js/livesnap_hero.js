// Hero attributes, properties, polymorph, equipment and conduct.
import {
    schema, mapEntries, mapped, registry, encode, decode, schemaChoice, enumOf,
    deferredFieldCodecs as lazy, coord, levelId, bool, objChain, countedList, bitNames,
} from './livesnap_codecs.js';
import { DEAF, TIMEOUT } from './const.js';

const defs = schema.$defs;
// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** Base/bonus/temporary/parked arrays use status order; exercise uses C order. */
// Display index -> C exercise index (this permutation is its own inverse).
const EXERCISE_INDEX = [0, 3, 4, 1, 2, 5];
const ATTRIBUTE_NAMES = EXERCISE_INDEX.map(i => Object.keys(defs.attributes.properties)[i]);
const ATTRIBUTE_FIELDS = ['acurr', 'amax', 'abon', 'aexe', 'atemp', 'atime'];
const ATTRIBUTE_PARTS = Object.keys(defs.attributeValue.properties).map((part, i) => [part, ATTRIBUTE_FIELDS[i]]);
const attributes = {
    enc: u => mapEntries(ATTRIBUTE_NAMES, (name, i) =>
        [name, mapEntries(ATTRIBUTE_PARTS, ([part, field]) => [part, u[field]?.a[field === 'aexe' ? EXERCISE_INDEX[i] : i] ?? 0])]),
    dec: (w, ctx, g, u) => ATTRIBUTE_PARTS.forEach(([part, field]) => {
        u[field] = { a: ATTRIBUTE_NAMES.map((_, i) => w[ATTRIBUTE_NAMES[field === 'aexe' ? EXERCISE_INDEX[i] : i]][part]) };
    }),
};
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: v => mapEntries(ATTRIBUTE_NAMES, (name, i) => [name, v?.a[i] ?? 0]),
    dec: w => ({ a: ATTRIBUTE_NAMES.map(name => w[name]) }),
};

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY = mapped('propertyState', {}, 'same');
/** C's one HDeaf is two words in the port: u.uprops[DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => mapEntries(registry.enums.property, ({ key, cIndex }) => [key, encode(PROPERTY,
        cIndex === DEAF ? { ...u.uprops[DEAF], intrinsic: ((u.uprops[DEAF]?.intrinsic | u.HDeaf) & ~TIMEOUT)
            | Math.max((u.uprops[DEAF]?.intrinsic | 0) & TIMEOUT, (u.HDeaf | 0) & TIMEOUT) } : u.uprops[cIndex] ?? {}, ctx)]),
    dec: (w, ctx, g, u) => {
        for (const { key, cIndex } of registry.enums.property) u.uprops[cIndex] = w?.[key] ? decode(PROPERTY, {}, w[key], ctx) : { intrinsic: 0, extrinsic: 0, blocked: 0 };
        u.HDeaf = u.uprops[DEAF].intrinsic;
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const UTOTYPE_ATSTAIRS = 1, UTOTYPE_FALLING = 2, UTOTYPE_PORTAL = 4, UTOTYPE_RMPORTAL = 0x10, UTOTYPE_DEFERRED = 0x20;
const MECHANISMS = [['stairs', UTOTYPE_ATSTAIRS], ['falling', UTOTYPE_FALLING], ['portal', UTOTYPE_PORTAL]];
const levelTransition = {
    enc: utotype => ({
        mechanism: MECHANISMS.find(([, bit]) => utotype & bit)?.[0] ?? 'ordinary',
        removePortal: !!(utotype & UTOTYPE_RMPORTAL), deferred: !!(utotype & UTOTYPE_DEFERRED),
    }),
    dec: w => (MECHANISMS.find(([name]) => name === w.mechanism)?.[1] ?? 0)
        | (w.removePortal && UTOTYPE_RMPORTAL) | (w.deferred && UTOTYPE_DEFERRED),
};
const TRAP_KINDS = defs.heroTrapState.properties.kind.enum;
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap ?? 0 }),
    dec: (w, ctx, g, u) => { u.utrap = w.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(w.kind), 0); },
};
const HUNGER = schemaChoice('hungerState', 'category');
const SKILL = mapped('skillEntry', { current: 'skill', maximum: 'max_skill', advance: 'advance' });
const skillMap = {
    enc: (skills, ctx) => mapEntries(registry.enums.skill, ({ key, cIndex }) => [key, encode(SKILL, skills?.[cIndex] ?? {}, ctx)]),
    dec: (w, ctx) => registry.enums.skill.map(({ key }) => w?.[key] ? decode(SKILL, {}, w[key], ctx) : { skill: 0, max_skill: 0, advance: 0 }),
};
/** Learned spells: spl_book[] up to its first empty (NO_SPELL) slot. */
const SPELL = mapped('spellState', { spell: 'sp_id', level: 'sp_lev', knowledge: 'sp_know' });
const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => encode(SPELL, slot, ctx)),
    dec: (w, ctx) => Array.from({ length: 43 }, (_, i) =>
        w[i] ? decode(SPELL, {}, w[i], ctx) : { sp_id: 0, sp_lev: 0, sp_know: 0 }),
};
/** u.uachieved[]: a negative entry is a rank title earned while female. */
const achievementKey = enumOf('achievement');
const achievements = {
    enc: list => (list ?? []).filter(Boolean).map(code => {
        const rank = Math.abs(code) >= 23 && Math.abs(code) <= 30;
        return { achievement: achievementKey.enc(Math.abs(code)), gender: rank ? (code < 0 ? 'female' : 'male') : null };
    }),
    dec: w => w.map(({ achievement, gender: sex }) => achievementKey.dec(achievement) * (sex === 'female' ? -1 : 1)),
};

// Forward refs via `lazy`: `HERO.polymorph` -> `lazy.appearance`, `underGlyph` (`HERO.punishment`) -> `lazy.glyph`,
// and `VAULT_GUARD` (`savedTerrain` for `fakeCorridor`) -> `lazy.terrainFlags`.
const NO_GLYPH = -1, BC_ORDERS = [[], ['ball', 'chain'], ['chain', 'ball']];
/** u.bglyph and u.cglyph: what lay under the ball and the chain when last felt. */
const underGlyph = {
    enc: (desc, ctx) => desc === undefined || desc === NO_GLYPH ? { kind: 'unexplored' } : lazy.glyph.enc(desc, ctx),
    dec: (w, ctx) => lazy.glyph.dec(w, ctx),
};

/**
 * 5.1 — `owner` is the game: plain paths read `game.u.<path>`, leading '.' reads `game.<path>`;
 * unlisted hero flags (`moved`, `mortality`, `inWater`, `buried`, `undetected`) map to `u.<'u'+lower>`.
 * Helper codecs defined above / nested inside `HERO`:
 *   - `levelTransition`: `u.utotype` -> `{ mechanism: 'stairs'(1)|'falling'(2)|'portal'(4)|'ordinary', removePortal: 0x10, deferred: 0x20 }`.
 *   - `heroTrap`: `{ kind: u.utrap ? TRAP_KINDS[utraptype] : 'none', remainingTurns: utrap }`.
 *   - `sicknessKinds`: `u.usick_type` bits 1 ('food poisoning'), 2 ('illness') via `bitNames('sicknessKind')`.
 *   - `skills` (inline nested spec): slices `u.skill_record` by `u.skills_advanced` + `skillMap` over `registry.enums.skill`.
 *   - `spells`: filters non-zero `sp_id`; decodes back to full 43-slot `spl_book` (`{ sp_id: 0, sp_lev: 0, sp_know: 0 }`).
 *   - `achievements`: rank codes 23..30 encode `gender: 'female'` as negative; `polymorph` maps `umonster`/`umonnum`/
 *     `.youmonst.cham`/`mh`/`mhmax`/`mtimedone`/`macurr`+`mamax` (via `attributeSet`)/`mfemale` + `lazy.appearance`;
 *     `punishment` maps `uball`/`uchain`/`bc_felt`/`bc_order` (`BC_ORDERS`)/`bglyph`+`cglyph` (`underGlyph` -> `lazy.glyph`),
 *     and `importRecord()` mirrors `game.uball = u.uball`, `game.uchain = u.uchain`.
 *   - `handedness`: `u.uhandedness` via `enumOf('handedness', [1, 0])`.
 */
export const HERO = mapped('hero', {
    position: ['.u', coord('ux', 'uy')], previousPosition: ['.u', coord('ux0', 'uy0')],
    direction: ['.u', {}, 'same'],
    travelTarget: { enc: g => g.context.travel ? [g.u.tx | 0, g.u.ty | 0] : null, dec: (w, ctx, g) => { if (w) [g.u.tx, g.u.ty] = w; } },
    level: 'uz', previousLevel: 'uz0',
    destinationLevel: { enc: g => g.u.utotype ? levelId.enc(g.u.utolev) : null, dec: (w, ctx, g) => { g.u.utolev = levelId.dec(w); } },
    destinationType: ['utotype', levelTransition], cameFromLevel: 'ucamefrom',
    corridorTurnBias: 'last_str_turn', movementPoints: 'umovement',
    experience: ['.u', {
        currentLevel: 'ulevel', highestRecoverableLevel: 'ulevelmax', highestLevelEver: 'ulevelpeak',
        experiencePoints: 'uexp', scoreExperience: 'urexp', levelHpGains: 'uhpinc', levelEnergyGains: 'ueninc',
    }],
    health: ['.u', { current: 'uhp', maximum: 'uhpmax', peakMaximum: 'uhppeak' }],
    energy: ['.u', { current: 'uen', maximum: 'uenmax', peakMaximum: 'uenpeak' }],
    polymorph: ['', {
        baseSpecies: 'umonster', currentSpecies: 'umonnum', chameleonBaseSpecies: '.youmonst.cham',
        currentHp: 'mh', maximumHp: 'mhmax', remainingTurns: 'mtimedone',
        savedHumanCurrentAttributes: ['macurr', attributeSet], savedHumanMaximumAttributes: ['mamax', attributeSet],
        savedHumanGender: 'mfemale',
        appearance: ['.youmonst', { enc: (m, ctx) => lazy.appearance.enc(m, ctx), dec: (w, ctx, g) => lazy.appearance.dec(w, ctx, g.youmonst) }],
    }, { prefix: 'u.' }],
    attributes: ['.u', attributes], properties: ['.u', properties],
    visionRanges: ['.u', { night: 'nv_range', xray: 'xray_range', unblindTelepathy: 'unblind_telepat_range' }],
    hunger: ['.u', { nutrition: 'uhunger', category: 'uhs' }],
    alignment: ['.u', { type: 'ualign.type', record: 'ualign.record', abuse: 'ualign.abuse', baseCurrent: 'ualignbase.0', baseOriginal: 'ualignbase.1' }],
    luck: ['.u', { base: 'uluck', carriedBonus: 'moreluck' }],
    combatBonuses: ['.u', {
        toHit: 'uhitinc', damage: 'udaminc', armorClass: 'uac', spellProtection: 'uspellprot',
        spellProtectionRemaining: 'usptime', spellProtectionInterval: 'uspmtime',
    }],
    prayer: ['.u', {
        godAnger: 'ugangr', artifactGifts: 'ugifts', blessing: 'ublessed',
        blessingCooldown: 'ublesscnt', invulnerable: 'uinvulnerable', demigodTurns: 'udg_cnt',
    }, bool],
    rooms: ['.u', {
        currentRooms: 'urooms', previousRooms: 'urooms0', enteredRooms: 'uentered', currentShops: 'ushops',
        previousShops: 'ushops0', enteredShops: 'ushops_entered', leftShops: 'ushops_left',
    }], trap: ['.u', heroTrap],
    swallowing: ['.u', { active: 'uswallow', swallowedTurns: 'uswldtim', stuckTo: 'ustuck' }],
    riding: ['.u', { steed: 'usteed', gallopTurns: 'ugallop', totalRidingTurns: 'urideturns' }],
    punishment: ['', {
        ball: 'uball', chain: 'uchain', feltMask: 'bc_felt',
        displayOrder: ['bc_order', { enc: o => BC_ORDERS[o | 0], dec: w => BC_ORDERS.findIndex(n => n[0] === w[0]) }],
        ballUnderlyingGlyph: ['bglyph', underGlyph], chainUnderlyingGlyph: ['cglyph', underGlyph],
    }, { prefix: 'u.' }],
    equipment: ['.u', {
        primaryWeapon: 'uwep', secondaryWeapon: 'uswapwep', quiver: 'uquiver', armor: 'uarm', cloak: 'uarmc',
        helmet: 'uarmh', shield: 'uarms', gloves: 'uarmg', boots: 'uarmf', shirt: 'uarmu', amulet: 'uamul',
        leftRing: 'uleft', rightRing: 'uright', facewear: 'ublindf', skin: 'uskin',
        showBashingReminder: { enc: (u, ctx) => !!ctx.game.unweapon, dec: (w, ctx) => { ctx.game.unweapon = w; } },
    }],
    inventory: ['.invent', objChain],
    skills: ['.u', {
        slots: 'weapon_slots', advances: 'skills_advanced',
        advancementHistory: countedList('skill_record', 'skills_advanced', enumOf('skill')),
        skills: ['weapon_skills', skillMap], twoWeaponing: 'twoweap',
    }],
    spells: ['.spl_book', spells],
    conduct: ['uconduct', {
        animalFood: 'unvegetarian', animalProduct: 'unvegan', weaponHits: 'weaphit', kills: 'killer',
        objectPolymorphs: 'polypiles', selfPolymorphs: 'polyselfs', artifactWishes: 'wisharti',
        historicElbereth: 'hf_reserved1', sokobanCheats: 'sokocheat', petsObtained: 'pets',
    }, 'same'],
    roleplay: ['uroleplay', { rerollEnabled: 'reroll', bonesFilesLoaded: 'numbones', rerollsUsed: 'numrerolls' }, { booleans: bool, auto: 'same' }],
    events: ['uevent', {
        questCalled: 'qcalled', questExpelled: 'qexpelled', questCompleted: 'qcompleted',
        castleTuneKnowledge: 'uheard_tune', openedCastleDrawbridge: 'uopened_dbridge',
        enteredGehennom: 'gehennom_entered', handOfElbereth: 'uhand_of_elbereth', demigod: 'udemigod', vibratingSquare: 'uvibrated',
    }, 'snake'],
    possessions: ['uhave', { candelabrum: 'menorah', questArtifact: 'questart' }, 'same'],
    achievements: ['uachieved', achievements],
    graveAriseSpecies: 'ugrave_arise', moneyAtStart: 'umoney0', vaultTurns: 'uinvault',
    sleepStartMove: 'usleep', lycanthropeSpecies: 'ulycn',
    sicknessKinds: ['usick_type', bitNames('sicknessKind')], confuseMonsterCharges: 'umconf',
    creamBlindnessTurns: 'ucreamed', canSenseUnsafeFood: 'uedibility', lastCleansedMove: 'ucleansed',
    handedness: ['uhandedness', [1, 0]],
}, { prefix: 'u.', auto: wire => `u${wire.toLowerCase()}` });

export { HUNGER };
