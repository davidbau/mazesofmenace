// Hero attributes, properties, polymorph, equipment and conduct.
import * as C from './livesnap_codecs.js';
import { DEAF, TIMEOUT } from './const.js';
import { MAXSPELL } from './spell.js';

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** Base/bonus/temporary/parked arrays use status order; exercise uses C order. */
// Display index -> C exercise index (this permutation is its own inverse).
const EXERCISE_INDEX = [0, 3, 4, 1, 2, 5];
const ATTRIBUTE_NAMES = EXERCISE_INDEX.map(i => Object.keys(C.defs.attributes.properties)[i]);
const ATTRIBUTE_FIELDS = ['acurr', 'amax', 'abon', 'aexe', 'atemp', 'atime'];
const ATTRIBUTE_PARTS = Object.keys(C.defs.attributeValue.properties).map((part, i) => [part, ATTRIBUTE_FIELDS[i]]);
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

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY = C.mapped('propertyState', {}, 'same');
/** C's one HDeaf is two words in the port: u.uprops[DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => C.mapEntries(C.enums.property, ({ key, cIndex }) => [key, C.encode(PROPERTY,
        cIndex === DEAF ? { ...u.uprops[DEAF], intrinsic: ((u.uprops[DEAF]?.intrinsic | u.HDeaf) & ~TIMEOUT)
            | Math.max((u.uprops[DEAF]?.intrinsic | 0) & TIMEOUT, (u.HDeaf | 0) & TIMEOUT) } : u.uprops[cIndex] ?? {}, ctx)]),
    dec: (w, ctx, g, u) => {
        for (const { key, cIndex } of C.enums.property) u.uprops[cIndex] = w?.[key] ? C.decode(PROPERTY, {}, w[key], ctx) : { intrinsic: 0, extrinsic: 0, blocked: 0 };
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
const TRAP_KINDS = C.defs.heroTrapState.properties.kind.enum;
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap ?? 0 }),
    dec: (w, ctx, g, u) => { u.utrap = w.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(w.kind), 0); },
};
const HUNGER = C.schemaChoice('hungerState', 'category');
const SKILL = C.mapped('skillEntry', { current: 'skill', maximum: 'max_skill', advance: 'advance' });
const skillMap = {
    enc: (skills, ctx) => C.mapEntries(C.enums.skill, ({ key, cIndex }) => [key, C.encode(SKILL, skills?.[cIndex] ?? {}, ctx)]),
    dec: (w, ctx) => C.enums.skill.map(({ key }) => w?.[key] ? C.decode(SKILL, {}, w[key], ctx) : { skill: 0, max_skill: 0, advance: 0 }),
};
// Save occupied slots in order. Knowledge is remaining retention time
// in turns. Only the menu converts it to a percentage. Rebuild the full
// book, including the spare slot initialized by u_init, for later learning.
const SPELL = C.mapped('spellState', { spell: 'sp_id', level: 'sp_lev', knowledge: 'sp_know' });
const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => C.encode(SPELL, slot, ctx)),
    dec: (learned, ctx) => Array.from({ length: MAXSPELL + 1 }, (_, i) =>
        learned[i] ? C.decode(SPELL, {}, learned[i], ctx) : { sp_id: 0, sp_lev: 0, sp_know: 0 }),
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

// Forward refs via `C.lazy`: `HERO.polymorph` -> `C.lazy.appearance`, `underGlyph` (`HERO.punishment`) -> `C.lazy.glyph`,
// and `VAULT_GUARD` (`savedTerrain` for `fakeCorridor`) -> `C.lazy.terrainFlags`.
const NO_GLYPH = -1, BC_ORDERS = [[], ['ball', 'chain'], ['chain', 'ball']];
const sicknessMask = C.bitNames('sicknessKind');
const sicknessKinds = C.orderedSet(sicknessMask, '_livesnapSicknessOrder');
/** u.bglyph and u.cglyph: what lay under the ball and the chain when last felt. */
const underGlyph = {
    enc: (desc, ctx) => desc === undefined || desc === NO_GLYPH ? { kind: 'unexplored' } : C.lazy.glyph.enc(desc, ctx),
    dec: (w, ctx) => C.lazy.glyph.dec(w, ctx),
};

// The owner is game. Plain paths start at u and a leading dot selects
// the game itself. Unlisted flags map to u plus the lowercase field name.
// Conduct includes reserved1, the number of branches after Undo. The
// timeline itself stays in the session even when this hero is suspended.
export const HERO = C.mapped('hero', {
    position: ['.u', C.coord('ux', 'uy')], previousPosition: ['.u', C.coord('ux0', 'uy0')],
    direction: ['.u', {}, 'same'],
    travelTarget: { enc: g => g.context.travel ? [g.u.tx | 0, g.u.ty | 0] : null, dec: (w, ctx, g) => { if (w) [g.u.tx, g.u.ty] = w; } },
    level: 'uz', previousLevel: 'uz0',
    destinationLevel: { enc: g => g.u.utotype ? C.levelId.enc(g.u.utolev) : null, dec: (w, ctx, g) => { g.u.utolev = C.levelId.dec(w); } },
    destinationType: ['utotype', levelTransition], cameFromLevel: 'ucamefrom',
    corridorTurnBias: 'last_str_turn', movementPoints: 'umovement',
    experience: ['.u', {
        currentLevel: 'ulevel', highestRecoverableLevel: 'ulevelmax', highestLevelEver: 'ulevelpeak',
        experiencePoints: 'uexp', scoreExperience: 'urexp',
        // Keep all MAXULEV slots (30), including the unused zero entries.
        levelHpGains: ['uhpinc', C.same], levelEnergyGains: ['ueninc', C.same],
    }],
    health: ['.u', { current: 'uhp', maximum: 'uhpmax', peakMaximum: 'uhppeak' }],
    energy: ['.u', { current: 'uen', maximum: 'uenmax', peakMaximum: 'uenpeak' }],
    polymorph: ['', {
        baseSpecies: 'umonster', currentSpecies: 'umonnum', chameleonBaseSpecies: '.youmonst.cham',
        currentHp: 'mh', maximumHp: 'mhmax', remainingTurns: 'mtimedone',
        savedHumanCurrentAttributes: ['macurr', attributeSet], savedHumanMaximumAttributes: ['mamax', attributeSet],
        savedHumanGender: 'mfemale',
        appearance: ['.youmonst', { enc: (m, ctx) => C.lazy.appearance.enc(m, ctx), dec: (w, ctx, g) => C.lazy.appearance.dec(w, ctx, g.youmonst) }],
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
        ballUnderlyingGlyph: ['bglyph', underGlyph], chainUnderlyingGlyph: ['cglyph', underGlyph],
    }, { prefix: 'u.' }],
    equipment: ['.u', {
        primaryWeapon: 'uwep', secondaryWeapon: 'uswapwep', quiver: 'uquiver', armor: 'uarm', cloak: 'uarmc',
        helmet: 'uarmh', shield: 'uarms', gloves: 'uarmg', boots: 'uarmf', shirt: 'uarmu', amulet: 'uamul',
        leftRing: 'uleft', rightRing: 'uright', facewear: 'ublindf', skin: 'uskin',
        showBashingReminder: { enc: (u, ctx) => !!ctx.game.unweapon, dec: (w, ctx) => { ctx.game.unweapon = w; } },
    }],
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
    }, 'same'],
    roleplay: ['uroleplay', { rerollEnabled: 'reroll', bonesFilesLoaded: 'numbones', rerollsUsed: 'numrerolls' }, { booleans: C.bool, auto: 'same' }],
    events: ['uevent', {
        questCalled: 'qcalled', questExpelled: 'qexpelled', questCompleted: 'qcompleted',
        castleTuneKnowledge: 'uheard_tune', openedCastleDrawbridge: 'uopened_dbridge',
        enteredGehennom: 'gehennom_entered', handOfElbereth: 'uhand_of_elbereth', demigod: 'udemigod', vibratingSquare: 'uvibrated',
    }, 'snake'],
    possessions: ['uhave', { candelabrum: 'menorah', questArtifact: 'questart' }, 'same'],
    achievements: ['uachieved', achievements],
    graveAriseSpecies: 'ugrave_arise', moneyAtStart: 'umoney0', vaultTurns: 'uinvault',
    sleepStartMove: 'usleep', lycanthropeSpecies: 'ulycn',
    sicknessKinds: ['usick_type', sicknessKinds], confuseMonsterCharges: 'umconf',
    creamBlindnessTurns: 'ucreamed', canSenseUnsafeFood: 'uedibility', lastCleansedMove: 'ucleansed',
    handedness: ['uhandedness', [1, 0]],
}, { prefix: 'u.', auto: wire => `u${wire.toLowerCase()}` });

export { HUNGER };
