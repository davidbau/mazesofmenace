// Hero attributes, properties, polymorph, equipment and conduct.
import * as C from './livesnap_codecs.js';
import { glyph } from './livesnap_map_levels.js';
import { appearance } from './livesnap_monsters.js';
import * as NH from './const.js';
import { MAXSPELL } from './spell.js';

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** Base/bonus/temporary/parked arrays use status order; exercise uses C order. */
// Display index -> C exercise index (this permutation is its own inverse).
const EXERCISE_INDEX = [0, 3, 4, 1, 2, 5];
const ATTRIBUTE_NAMES = EXERCISE_INDEX.map(i => Object.keys(C.defs.attributes.properties)[i]);
const ATTRIBUTE_PARTS = Object.entries({
    current: 'acurr', maximum: 'amax', bonus: 'abon',
    exercise: 'aexe', temporary: 'atemp', temporaryTimeout: 'atime',
});
const attributes = {
    enc: u => C.mapEntries(ATTRIBUTE_NAMES, (name, i) =>
        [name, C.mapEntries(ATTRIBUTE_PARTS, ([part, field]) => [part, u[field]?.a[field === 'aexe' ? EXERCISE_INDEX[i] : i] ?? 0])]),
    dec: (w, ctx, g, u) => ATTRIBUTE_PARTS.forEach(([part, field]) => {
        u[field] = { a: ATTRIBUTE_NAMES.map((_, i) => w[ATTRIBUTE_NAMES[field === 'aexe' ? EXERCISE_INDEX[i] : i]][part]) };
    }),
};
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: v => C.mapEntries(ATTRIBUTE_NAMES, (name, i) => [name, v?.a[i] ?? 0]),
    dec: w => ({ a: ATTRIBUTE_NAMES.map(name => w[name]) }),
};

// Properties, skills and spells have flat, zero-initialized native slots.
// A missing row gets its own writable copy in the same field order.
const readSlot = (table, row, ctx) => row ? C.decode(table, {}, row, ctx)
    : C.mapEntries(table, ([, field]) => [field, 0]);

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY = C.mapped('propertyState', {}, C.direct);
/** C's one HDeaf is two words in the port: u.uprops[NH.DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => C.mapEntries(C.enums.property, ({ key, cIndex }) => [key, C.encode(PROPERTY,
        cIndex === NH.DEAF ? { ...u.uprops[cIndex], intrinsic: ((u.uprops[cIndex]?.intrinsic | u.HDeaf) & ~NH.TIMEOUT)
            | Math.max(u.uprops[cIndex]?.intrinsic & NH.TIMEOUT, u.HDeaf & NH.TIMEOUT) } : u.uprops[cIndex] ?? {}, ctx)]),
    dec: (w, ctx, g, u) => {
        for (const { key, cIndex } of C.enums.property) u.uprops[cIndex] = readSlot(PROPERTY, w?.[key], ctx);
        u.HDeaf = u.uprops[NH.DEAF].intrinsic;
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const mechanism = C.firstFlag({
    stairs: NH.UTOTYPE_ATSTAIRS, falling: NH.UTOTYPE_FALLING, portal: NH.UTOTYPE_PORTAL,
}, 'ordinary');
const transitionFlags = C.bitFlags([['removePortal', NH.UTOTYPE_RMPORTAL], ['deferred', NH.UTOTYPE_DEFERRED]]);
const levelTransition = {
    enc: mask => ({ mechanism: mechanism.enc(mask), ...transitionFlags.enc(mask) }),
    dec: w => (typeof w.mechanism === 'string' && mechanism.dec(w.mechanism)) | transitionFlags.dec(w),
};
const TRAP_KINDS = C.defs.heroTrapState.properties.kind.enum;
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap ?? 0 }),
    dec: (w, ctx, g, u) => { u.utrap = w.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(w.kind), 0); },
};
const HUNGER = C.schemaChoice('hungerState', 'category');
const SKILL = C.mapped('skillEntry', { current: 'skill', maximum: 'max_skill', advance: 'advance' });
const skillMap = {
    enc: (skills, ctx) => C.mapEntries(C.enums.skill, ({ key, cIndex }) => [key, C.encode(SKILL, skills?.[cIndex] ?? {}, ctx)]),
    dec: (w, ctx) => C.enums.skill.map(({ key }) => readSlot(SKILL, w?.[key], ctx)),
};
// Save occupied slots in order. Knowledge is remaining retention time
// in turns. Only the menu converts it to a percentage. Rebuild the full
// book, including the spare slot initialized by u_init, for later learning.
const SPELL = C.mapped('spellState', { spell: 'sp_id', level: 'sp_lev', knowledge: 'sp_know' });
const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => C.encode(SPELL, slot, ctx)),
    dec: (learned, ctx) => Array.from({ length: MAXSPELL + 1 }, (_, i) => readSlot(SPELL, learned[i], ctx)),
};
/** u.uachieved[]: a negative entry is a rank title earned while female. */
const achievementKey = C.enumOf('achievement');
const achievements = {
    enc: list => (list ?? []).filter(Boolean).map(code => {
        const rank = Math.abs(code) >= 23 && Math.abs(code) <= 30;
        return { achievement: achievementKey.enc(Math.abs(code)), gender: rank ? (code < 0 ? 'female' : 'male') : null };
    }),
    dec: w => w.map(({ achievement, gender: sex }) => achievementKey.dec(achievement) * (sex === 'female' ? -1 : 1)),
};

// The experience system keeps both C longs as BigInts, including after resume.
const experience = { enc: v => String(v ?? 0), dec: BigInt };
// HP and energy use the same current, maximum and peak fields.
const pool = field => ['.u', { current: field, maximum: field + 'max', peakMaximum: field + 'peak' }];
const BC_ORDERS = [[], ['ball', 'chain'], ['chain', 'ball']];

// The owner is game. Plain paths start at u and a leading dot selects
// the game itself. Unlisted flags map to u plus the lowercase field name.
// Conduct includes reserved1, the number of branches after Undo. The
// timeline itself stays in the session even when this hero is suspended.
export const HERO = C.mapped('hero', {
    position: ['.u', C.coord('ux', 'uy')], previousPosition: ['.u', C.coord('ux0', 'uy0')],
    direction: ['.u', {}, C.direct],
    travelTarget: { enc: g => g.context.travel ? [g.u.tx | 0, g.u.ty | 0] : null, dec: (w, ctx, g) => { if (w) [g.u.tx, g.u.ty] = w; } },
    level: 'uz', previousLevel: 'uz0',
    destinationLevel: ['utolev', { enc: (level, ctx, g) => g.u.utotype ? C.levelId.enc(level) : null, dec: C.levelId.dec }],
    destinationType: ['utotype', levelTransition], cameFromLevel: 'ucamefrom',
    corridorTurnBias: 'last_str_turn', movementPoints: 'umovement',
    experience: ['.u', {
        currentLevel: 'ulevel', highestRecoverableLevel: 'ulevelmax', highestLevelEver: 'ulevelpeak',
        experiencePoints: ['uexp', experience], scoreExperience: ['urexp', experience],
        // Keep all MAXULEV slots (30), including the unused zero entries.
        levelHpGains: ['uhpinc', C.same], levelEnergyGains: ['ueninc', C.same],
    }],
    health: pool('uhp'), energy: pool('uen'),
    polymorph: ['', {
        baseSpecies: 'umonster', currentSpecies: 'umonnum', chameleonBaseSpecies: '.youmonst.cham',
        currentHp: 'mh', maximumHp: 'mhmax', remainingTurns: 'mtimedone',
        savedHumanCurrentAttributes: ['macurr', attributeSet], savedHumanMaximumAttributes: ['mamax', attributeSet],
        savedHumanGender: 'mfemale',
        appearance: ['.youmonst', appearance],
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
    }, C.bool],
    rooms: ['.u', {
        currentRooms: 'urooms', previousRooms: 'urooms0', enteredRooms: 'uentered', currentShops: 'ushops',
        previousShops: 'ushops0', enteredShops: 'ushops_entered', leftShops: 'ushops_left',
    }], trap: ['.u', heroTrap],
    swallowing: ['.u', { active: 'uswallow', swallowedTurns: 'uswldtim', stuckTo: 'ustuck' }],
    riding: ['.u', { steed: 'usteed', gallopTurns: 'ugallop', totalRidingTurns: 'urideturns' }],
    punishment: ['', {
        ball: 'uball', chain: 'uchain', feltMask: 'bc_felt',
        displayOrder: ['bc_order', { enc: o => BC_ORDERS[o | 0], dec: w => BC_ORDERS.findIndex(n => n[0] === w[0]) }],
        // Like map memory, the glyph under either object defaults to unexplored
        // for both an unset descriptor and the native NO_GLYPH (-1).
        ballUnderlyingGlyph: ['bglyph', glyph], chainUnderlyingGlyph: ['cglyph', glyph],
    }, { prefix: 'u.' }],
    equipment: ['', {
        primaryWeapon: 'uwep', secondaryWeapon: 'uswapwep', quiver: 'uquiver', armor: 'uarm', cloak: 'uarmc',
        helmet: 'uarmh', shield: 'uarms', gloves: 'uarmg', boots: 'uarmf', shirt: 'uarmu', amulet: 'uamul',
        leftRing: 'uleft', rightRing: 'uright', facewear: 'ublindf', skin: 'uskin',
        showBashingReminder: ['.unweapon', C.bool],
    }, { prefix: 'u.' }],
    inventory: ['.invent', C.objChain],
    skills: ['.u', {
        slots: 'weapon_slots', advances: 'skills_advanced',
        advancementHistory: C.countedList('skill_record', 'skills_advanced', C.enumOf('skill')),
        skills: ['weapon_skills', skillMap], twoWeaponing: 'twoweap',
    }],
    spells: ['.spl_book', spells],
    conduct: ['uconduct', {
        animalFood: 'unvegetarian', animalProduct: 'unvegan', weaponHits: 'weaphit', kills: 'killer',
        objectPolymorphs: 'polypiles', selfPolymorphs: 'polyselfs', artifactWishes: 'wisharti',
        historicElbereth: 'hf_reserved1', sokobanCheats: 'sokocheat', petsObtained: 'pets',
    }, C.direct],
    roleplay: ['uroleplay', { rerollEnabled: 'reroll', bonesFilesLoaded: 'numbones', rerollsUsed: 'numrerolls' }, { booleans: C.bool, ...C.direct }],
    events: ['uevent', {
        questCalled: 'qcalled', questExpelled: 'qexpelled', questCompleted: 'qcompleted',
        castleTuneKnowledge: 'uheard_tune', openedCastleDrawbridge: 'uopened_dbridge',
        enteredGehennom: 'gehennom_entered', handOfElbereth: 'uhand_of_elbereth', demigod: 'udemigod', vibratingSquare: 'uvibrated',
    }, C.snake],
    possessions: ['uhave', { candelabrum: 'menorah', questArtifact: 'questart' }, C.direct],
    achievements: ['uachieved', achievements],
    graveAriseSpecies: 'ugrave_arise', moneyAtStart: 'umoney0', vaultTurns: 'uinvault',
    sleepStartMove: 'usleep', lycanthropeSpecies: 'ulycn',
    sicknessKinds: ['usick_type', C.orderedSet(C.bitNames('sicknessKind'), '_livesnapSicknessOrder')],
    confuseMonsterCharges: 'umconf',
    creamBlindnessTurns: 'ucreamed', canSenseUnsafeFood: 'uedibility', lastCleansedMove: 'ucleansed',
    handedness: ['uhandedness', [1, 0]],
}, { prefix: 'u.', auto: wire => `u${wire.toLowerCase()}` });

export { HUNGER };
