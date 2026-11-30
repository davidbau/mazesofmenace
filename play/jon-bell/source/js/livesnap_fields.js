// livesnap_fields.js — the Livesnap field tables (phase2/state/FIELDS.md).
//
// Each row is [wire name, path into the port's owner object, codec].  The same
// rows drive export and import (livesnap_codecs.js encode/decode).  Section
// numbers refer to FIELDS.md.
import {
    encode, decode, int, flag, text, int64, same, constant, orNull, orAbsent, withDefault, listOf, record, coord, point,
    enumOf, choice, bitNames, monsterKey, species, terrain, mapSymbol, alignment, alignMask, gender, objectKey, objectSlot,
    levelId, historic, ref, chain, roomId, roomString, registry,
} from './livesnap_codecs.js';
import { DOSET_BOOLS } from './doset_data.js';
import { def_oc_syms_chars } from './drawing.js';
import { depth, ledger_no } from './dungeon.js';
import { remembered_glyph_cell } from './display.js';
import { cmap_to_glyph } from './region.js';

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** The port keeps the six in status-line order; the wire names them. */
const ATTRIBUTE_NAMES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const ATTRIBUTE_PARTS = [['current', 'acurr'], ['maximum', 'amax'], ['bonus', 'abon'],
    ['exercise', 'aexe'], ['temporary', 'atemp'], ['temporaryTimeout', 'atime']];
const attributes = {
    enc: u => Object.fromEntries(ATTRIBUTE_NAMES.map((name, i) =>
        [name, Object.fromEntries(ATTRIBUTE_PARTS.map(([part, field]) => [part, u[field]?.a[i] ?? 0]))])),
    dec: (w, ctx, g, u) => ATTRIBUTE_PARTS.forEach(([part, field]) => {
        u[field] = { a: ATTRIBUTE_NAMES.map(name => w[name][part]) };
    }),
};
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: v => Object.fromEntries(ATTRIBUTE_NAMES.map((name, i) => [name, v?.a[i] ?? 0])),
    dec: w => ({ a: ATTRIBUTE_NAMES.map(name => w[name]) }),
};

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY = [['intrinsic', 'intrinsic', int64], ['extrinsic', 'extrinsic', int64], ['blocked', 'blocked', int64]];
const properties = {
    enc: (uprops, ctx) => Object.fromEntries(registry.enums.property.map(({ key, cIndex }) =>
        [key, record(PROPERTY).enc(uprops[cIndex], ctx)])),
    dec: (w, ctx, g, uprops) => {
        for (const { key, cIndex } of registry.enums.property) uprops[cIndex] = record(PROPERTY, Object).dec(w[key], ctx);
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const UTOTYPE_ATSTAIRS = 1, UTOTYPE_FALLING = 2, UTOTYPE_PORTAL = 4, UTOTYPE_RMPORTAL = 0x10, UTOTYPE_DEFERRED = 0x20;
const MECHANISMS = [['stairs', UTOTYPE_ATSTAIRS], ['falling', UTOTYPE_FALLING], ['portal', UTOTYPE_PORTAL]];
const levelTransition = {
    enc: utotype => ({
        mechanism: MECHANISMS.find(([, bit]) => utotype & bit)?.[0] ?? 'ordinary',
        removePortal: !!(utotype & UTOTYPE_RMPORTAL),
        deferred: !!(utotype & UTOTYPE_DEFERRED),
    }),
    dec: w => (MECHANISMS.find(([name]) => name === w.mechanism)?.[1] ?? 0)
        | (w.removePortal && UTOTYPE_RMPORTAL) | (w.deferred && UTOTYPE_DEFERRED),
};
const TRAP_KINDS = ['bear trap', 'pit', 'web', 'lava', 'embedded in floor', 'buried ball'];
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap | 0 }),
    dec: (w, ctx, g, u) => { u.utrap = w.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(w.kind), 0); },
};
const SICK_KINDS = [['food poisoning', 1], ['illness', 2]];
const sicknessKinds = {
    enc: v => SICK_KINDS.filter(([, bit]) => v & bit).map(([name]) => name),
    dec: w => SICK_KINDS.reduce((mask, [name, bit]) => mask | (w.includes(name) && bit), 0),
};
const HUNGER = choice(['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted', 'starved']);
const objectRef = ref('object'), monsterRef = ref('monster');
const skill = enumOf('skill');

const EXPERIENCE = [
    ['currentLevel', 'ulevel', int], ['highestRecoverableLevel', 'ulevelmax', int],
    ['highestLevelEver', 'ulevelpeak', int], ['experiencePoints', 'uexp', int64],
    ['scoreExperience', 'urexp', int64], ['levelHpGains', 'uhpinc', same], ['levelEnergyGains', 'ueninc', same],
];
const HEALTH = [['current', 'uhp', int], ['maximum', 'uhpmax', int], ['peakMaximum', 'uhppeak', int]];
const ENERGY = [['current', 'uen', int], ['maximum', 'uenmax', int], ['peakMaximum', 'uenpeak', int]];
const ALIGNMENT = [
    ['type', 'ualign.type', alignment], ['record', 'ualign.record', int], ['abuse', 'ualign.abuse', int],
    ['baseCurrent', 'ualignbase.0', alignment], ['baseOriginal', 'ualignbase.1', alignment],
];
const COMBAT = [
    ['toHit', 'uhitinc', int], ['damage', 'udaminc', int], ['armorClass', 'uac', int],
    ['spellProtection', 'uspellprot', int], ['spellProtectionRemaining', 'usptime', int],
    ['spellProtectionInterval', 'uspmtime', int],
];
const PRAYER = [
    ['godAnger', 'ugangr', int], ['artifactGifts', 'ugifts', int], ['blessing', 'ublessed', int],
    ['blessingCooldown', 'ublesscnt', int], ['invulnerable', 'uinvulnerable', flag], ['demigodTurns', 'udg_cnt', int],
];
const ROOMS = [
    ['currentRooms', 'urooms', roomString], ['previousRooms', 'urooms0', roomString],
    ['enteredRooms', 'uentered', roomString], ['currentShops', 'ushops', roomString],
    ['previousShops', 'ushops0', roomString], ['enteredShops', 'ushops_entered', roomString],
    ['leftShops', 'ushops_left', roomString],
];
const EQUIPMENT = [
    ['primaryWeapon', 'uwep'], ['secondaryWeapon', 'uswapwep'], ['quiver', 'uquiver'], ['armor', 'uarm'],
    ['cloak', 'uarmc'], ['helmet', 'uarmh'], ['shield', 'uarms'], ['gloves', 'uarmg'], ['boots', 'uarmf'],
    ['shirt', 'uarmu'], ['amulet', 'uamul'], ['leftRing', 'uleft'], ['rightRing', 'uright'],
    ['facewear', 'ublindf'], ['skin', 'uskin'],
].map(([wire, field]) => [wire, field, objectRef]);
const SKILL = [['current', 'skill', int], ['maximum', 'max_skill', int], ['advance', 'advance', int]];
const skillMap = {
    enc: (skills, ctx) => Object.fromEntries(registry.enums.skill.map(({ key, cIndex }) =>
        [key, record(SKILL).enc(skills?.[cIndex], ctx)])),
    dec: (w, ctx) => registry.enums.skill.map(({ key }) => record(SKILL, Object).dec(w[key], ctx)),
};
const SKILLS = [
    ['slots', 'weapon_slots', int], ['advances', 'skills_advanced', int],
    ['advancementHistory', '', {
        enc: u => (u.skill_record ?? []).slice(0, u.skills_advanced | 0).map(skill.enc),
        dec: (w, ctx, u) => { u.skill_record = w.map(skill.dec); },
    }],
    ['skills', 'weapon_skills', skillMap], ['twoWeaponing', 'twoweap', flag],
];
const CONDUCT = [
    ['animalFood', 'unvegetarian'], ['animalProduct', 'unvegan'], ['food', 'food'], ['gnostic', 'gnostic'],
    ['weaponHits', 'weaphit'], ['kills', 'killer'], ['literate', 'literate'], ['objectPolymorphs', 'polypiles'],
    ['selfPolymorphs', 'polyselfs'], ['wishes', 'wishes'], ['artifactWishes', 'wisharti'],
    ['historicElbereth', 'hf_reserved1'], ['sokobanCheats', 'sokocheat'], ['petsObtained', 'pets'],
    ['reserved1', 'reserved1'], ['reserved2', 'reserved2'], ['reserved3', 'reserved3'], ['reserved4', 'reserved4'],
].map(([wire, field]) => [wire, field, int]);
const ROLEPLAY = [
    ['blind', 'blind', flag], ['nudist', 'nudist', flag], ['deaf', 'deaf', flag], ['pauper', 'pauper', flag],
    ['rerollEnabled', 'reroll', flag], ['bonesFilesLoaded', 'numbones', int], ['rerollsUsed', 'numrerolls', int],
];
const EVENTS = [
    ['minorOracle', 'minor_oracle', flag], ['majorOracle', 'major_oracle', flag], ['readTribute', 'read_tribute', flag],
    ['questCalled', 'qcalled', flag], ['questExpelled', 'qexpelled', flag], ['questCompleted', 'qcompleted', flag],
    ['castleTuneKnowledge', 'uheard_tune', int], ['openedCastleDrawbridge', 'uopened_dbridge', flag],
    ['invoked', 'invoked', flag], ['enteredGehennom', 'gehennom_entered', flag],
    ['handOfElbereth', 'uhand_of_elbereth', int], ['demigod', 'udemigod', flag],
    ['vibratingSquare', 'uvibrated', flag], ['ascended', 'ascended', flag], ['amuletWish', 'amulet_wish', flag],
];
const POSSESSIONS = [
    ['amulet', 'amulet', flag], ['bell', 'bell', flag], ['book', 'book', flag],
    ['candelabrum', 'menorah', flag], ['questArtifact', 'questart', flag],
];
/** Learned spells: spl_book[] up to its first empty (NO_SPELL) slot. */
const SPELL = [['spell', 'sp_id', objectKey], ['level', 'sp_lev', int], ['knowledge', 'sp_know', int]];
export const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => record(SPELL).enc(slot, ctx)),
    dec: (w, ctx) => Array.from({ length: 43 }, (_, i) =>
        w[i] ? record(SPELL, Object).dec(w[i], ctx) : { sp_id: 0, sp_lev: 0, sp_know: 0 }),
};
/** u.uachieved[]: a negative entry is a rank title earned while female. */
const achievementKey = enumOf('achievement');
const ACHIEVEMENT_RANKS = [23, 30];
const achievements = {
    enc: list => (list ?? []).filter(Boolean).map(code => {
        const rank = Math.abs(code) >= ACHIEVEMENT_RANKS[0] && Math.abs(code) <= ACHIEVEMENT_RANKS[1];
        return { achievement: achievementKey.enc(Math.abs(code)), gender: rank ? (code < 0 ? 'female' : 'male') : null };
    }),
    dec: w => w.map(({ achievement, gender: sex }) => achievementKey.dec(achievement) * (sex === 'female' ? -1 : 1)),
};

const POLYMORPH = [
    ['baseSpecies', 'u.umonster', monsterKey], ['currentSpecies', 'u.umonnum', monsterKey],
    ['chameleonBaseSpecies', 'youmonst.cham', species],
    ['currentHp', 'u.mh', int], ['maximumHp', 'u.mhmax', int], ['remainingTurns', 'u.mtimedone', int],
    ['savedHumanCurrentAttributes', 'u.macurr', attributeSet], ['savedHumanMaximumAttributes', 'u.mamax', attributeSet],
    ['savedHumanGender', 'u.mfemale', gender],
    ['appearance', 'youmonst', { enc: (mon, ctx) => lazy.appearance.enc(mon, ctx), dec: (w, ctx, g) => lazy.appearance.dec(w, ctx, g.youmonst) }],
];
const NO_GLYPH = -1;
/** u.bglyph and u.cglyph: what lay under the ball and the chain when last felt. */
const underGlyph = {
    enc: (desc, ctx) => desc === undefined || desc === NO_GLYPH ? { kind: 'unexplored' } : lazy.glyph.enc(desc, ctx),
    dec: (w, ctx) => lazy.glyph.dec(w, ctx),
};
const BC_ORDERS = [[], ['ball', 'chain'], ['chain', 'ball']];
const PUNISHMENT = [
    ['ball', 'uball', objectRef], ['chain', 'uchain', objectRef], ['feltMask', 'u.bc_felt', int],
    ['displayOrder', 'u.bc_order', { enc: order => BC_ORDERS[order | 0], dec: w => BC_ORDERS.findIndex(names => names[0] === w[0]) }],
    ['ballUnderlyingGlyph', 'u.bglyph', underGlyph], ['chainUnderlyingGlyph', 'u.cglyph', underGlyph],
];
/** Codecs defined further down that the hero rows above need. */
const lazy = {};

/** 5.1 — `owner` is the game: most rows read game.u, a few its neighbours. */
export const HERO = [
    ['position', 'u', coord('ux', 'uy')],
    ['previousPosition', 'u', coord('ux0', 'uy0')],
    ['direction', 'u', record([['dx', 'dx', int], ['dy', 'dy', int], ['dz', 'dz', int]])],
    ['travelTarget', '', {
        enc: g => g.context.travel ? [g.u.tx | 0, g.u.ty | 0] : null,
        dec: (w, ctx, g) => { if (w) [g.u.tx, g.u.ty] = w; },
    }],
    ['level', 'u.uz', levelId],
    ['previousLevel', 'u.uz0', levelId],
    ['destinationLevel', '', {
        enc: g => g.u.utotype ? levelId.enc(g.u.utolev) : null,
        dec: (w, ctx, g) => { g.u.utolev = levelId.dec(w); },
    }],
    ['destinationType', 'u.utotype', levelTransition],
    ['cameFromLevel', 'u.ucamefrom', levelId],
    ['moved', 'u.umoved', flag],
    ['corridorTurnBias', 'u.last_str_turn', int],
    ['movementPoints', 'u.umovement', int],
    ['experience', 'u', record(EXPERIENCE)],
    ['health', 'u', record(HEALTH)],
    ['energy', 'u', record(ENERGY)],
    ['polymorph', '', record(POLYMORPH)],
    ['attributes', 'u', attributes],
    ['properties', 'u.uprops', properties],
    ['visionRanges', 'u', record([['night', 'nv_range', int], ['xray', 'xray_range', int],
        ['unblindTelepathy', 'unblind_telepat_range', int]])],
    ['hunger', 'u', record([['nutrition', 'uhunger', int], ['category', 'uhs', HUNGER]])],
    ['alignment', 'u', record(ALIGNMENT)],
    ['luck', 'u', record([['base', 'uluck', int], ['carriedBonus', 'moreluck', int]])],
    ['combatBonuses', 'u', record(COMBAT)],
    ['prayer', 'u', record(PRAYER)],
    ['rooms', 'u', record(ROOMS)],
    ['trap', 'u', heroTrap],
    ['swallowing', 'u', record([['active', 'uswallow', flag], ['swallowedTurns', 'uswldtim', int],
        ['stuckTo', 'ustuck', monsterRef]])],
    ['riding', 'u', record([['steed', 'usteed', monsterRef], ['gallopTurns', 'ugallop', int],
        ['totalRidingTurns', 'urideturns', int64]])],
    ['punishment', '', record(PUNISHMENT)],
    ['equipment', 'u', record([...EQUIPMENT, ['showBashingReminder', '', {
        enc: (u, ctx) => !!ctx.game.unweapon, dec: (w, ctx) => { ctx.game.unweapon = w; },
    }]])],
    ['inventory', 'invent', chain('object', 'nobj')],
    ['skills', 'u', record(SKILLS)],
    ['spells', 'spl_book', spells],
    ['conduct', 'u.uconduct', record(CONDUCT)],
    ['roleplay', 'u.uroleplay', record(ROLEPLAY)],
    ['events', 'u.uevent', record(EVENTS)],
    ['possessions', 'u.uhave', record(POSSESSIONS)],
    ['achievements', 'u.uachieved', achievements],
    ['mortality', 'u.umortality', int],
    ['graveAriseSpecies', 'u.ugrave_arise', species],
    ['moneyAtStart', 'u.umoney0', int64],
    ['vaultTurns', 'u.uinvault', int],
    ['sleepStartMove', 'u.usleep', int64],
    ['lycanthropeSpecies', 'u.ulycn', species],
    ['sicknessKinds', 'u.usick_type', sicknessKinds],
    ['confuseMonsterCharges', 'u.umconf', int],
    ['creamBlindnessTurns', 'u.ucreamed', int],
    ['inWater', 'u.uinwater', flag],
    ['canSenseUnsafeFood', 'u.uedibility', flag],
    ['lastCleansedMove', 'u.ucleansed', int64],
    ['buried', 'u.uburied', flag],
    ['undetected', 'u.uundetected', flag],
    ['handedness', 'u.uhandedness', choice(['right-handed', 'left-handed'])],
    ['extensions', '', constant({})],
];

// ── 4.2-4.5 identity, time, player ─────────────────────────────────────────
export const IDENTITY = [
    ['nextEntity', 'context.ident', int64],
    ['nextTimer', 'svt.timer_id', withDefault(int64, 1)],
    ['nextLightSource', 'context.ident', int64],
    ['nextDungeonBranch', '_dungeon_branches.length', int64],
    ['heroSequence', 'hero_seq', int64],
];
export const TIME = [
    ['moves', 'moves', int64],
    ['turnSequence', 'moves', int64],
    ['elapsedSimulationSeconds', '', constant('0')],
    ['birthDatetime', 'u.ubirthday', {
        enc: seconds => new Date(seconds * 1000).toISOString().replace('.000', ''),
        dec: w => Date.parse(w) / 1000,
    }],
    ['realTimeSeconds', 'urealtime.realtime', int64],
];
const PET_LETTERS = choice([null, 'little dog', 'kitten', 'pony'], [undefined, 'd', 'c', 'h']);
export const PLAYER = [
    ['name', 'plname', text],
    ['role', 'flags.initrole', enumOf('role')],
    ['race', 'flags.initrace', enumOf('race')],
    ['gender', 'flags.female', gender],
    ['initialGender', 'flags.initgend', gender],
    ['alignment', 'u.ualignbase.1', alignment],
    ['characterCode', 'pl_character', text],
    ['preferredPet', 'preferred_pet', { enc: v => PET_LETTERS.enc(v) ?? null, dec: PET_LETTERS.dec }],
    ['dogName', 'flags.dogname', text],
    ['catName', 'flags.catname', text],
    ['horseName', 'flags.horsename', text],
    ['fruitName', 'pl_fruit', text],
    ['gameSeed', 'currentSeed', int64],
];

// ── 4.6 GameplayFlags ──────────────────────────────────────────────────────
/** A boolean option, read from where the options table says it is stored. */
const optionRows = new Map(DOSET_BOOLS.map(row => [row.name, row]));
const option = name => {
    const { box, fld, init } = optionRows.get(name);
    return {
        enc: (g) => !!(g[box]?.[fld] ?? init),
        dec: (w, ctx, g) => { (g[box] ??= {})[fld] = w; },
    };
};
const BOOLEAN_OPTIONS = Object.entries({
    acoustics: 'acoustics', autoDig: 'autodig', autoQuiver: 'autoquiver', autoOpen: 'autoopen',
    mailEnabled: 'mail', bonesEnabled: 'bones', confirmTameAttack: 'confirm', helpEnabled: 'help',
    tipsEnabled: 'tips', tutorialEnabled: 'tutorial', ignoreInterrupts: 'ignintr',
    insuranceCheckpoint: 'checkpoint', constantInventoryLetters: 'fixinv', mentionDecor: 'mention_decor',
    mentionWalls: 'mention_walls', pickup: 'autopickup', pickupStolen: 'pickup_stolen',
    pickupThrown: 'pickup_thrown', pushOldWeapon: 'pushweapon', quickFarsight: 'quick_farsight',
    restOnSpace: 'rest_on_space', safePet: 'safe_pet', safeWait: 'safe_wait', armorStatus: 'armorstatus',
    darkRoom: 'dark_room', goldUsesUnknownClass: 'goldX', implicitUncursed: 'implicit_uncursed',
    litCorridor: 'lit_corridor', showExperience: 'showexp', showVersion: 'showvers', silentBell: 'silent',
    sortInventory: 'sortpack', sparkleEffects: 'sparkle', standoutMore: 'standout',
    terrainStatus: 'terrainstatus', showTime: 'time', tombstone: 'tombstone', verboseCombat: 'verbose',
    weaponStatus: 'weaponstatus', showHeroAsRace: 'showrace', travelCommandEnabled: 'travel',
    commandAssistance: 'cmdassist', fireAssist: 'fireassist', autoDescribe: 'autodescribe',
    statusUpdates: 'status_updates', accessibleMessages: 'accessiblemsg', combineMetaEscape: 'altmeta',
    eightBitInput: 'eight_bit_tty', extendedCommandMenu: 'extmenu', inventorySelectionMenus: 'force_invmenu',
    locationCommandMenu: 'herecmd_menu', queryMenus: 'query_menu', showDamageMessages: 'showdamage',
    showPriceQuotes: 'price_quotes', announceMonsterSpots: 'spot_monsters',
    announceMonsterMovement: 'mon_movement', announceMapChanges: 'mention_map',
}).map(([wire, name]) => [wire, '', option(name)]);

const objectClass = enumOf('objectClass');
const DISCLOSE = choice(['never', 'always', 'prompt yes', 'prompt no', 'always choose order', 'prompt choose order'],
    ['-', '+', 'y', 'n', '#', '?']);
/** flags.end_disclose: one character each for C's disclosure_options "iavgco"; 'none' is all '-'. */
const DISCLOSURES = ['inventory', 'attributes', 'vanquished', 'genocided', 'conduct', 'overview'];
const disclosurePolicy = {
    enc: policy => Object.fromEntries(DISCLOSURES.map((wire, i) =>
        [wire, DISCLOSE.enc(policy === 'none' ? '-' : policy?.[i] ?? 'n')])),
    dec: w => DISCLOSURES.map(wire => DISCLOSE.dec(w[wire])).join(''),
};
/** flags.suppress_alert packs (major << 24) | (minor << 16) | (patch << 8). */
const suppressAlert = {
    enc: v => v ? `${v >>> 24}.${(v >> 16) & 0xff}.${(v >> 8) & 0xff}` : '',
    dec: w => w ? w.split('.').reduce((packed, part, i) => packed | (part << (24 - 8 * i)), 0) : 0,
};
const KEY_LAYOUTS = ['vi', 'vi with y-z swap', 'numeric keypad', 'numeric keypad with pc compatibility',
    'phone keypad', 'phone keypad with pc compatibility'];
/** number_pad:-1,0 are the two vi layouts; 1..4 the keypad ones. */
const directionKeyLayout = {
    enc: iflags => KEY_LAYOUTS[iflags.num_pad ? 2 + (iflags.num_pad_mode | 0) : (iflags.num_pad_mode | 0)],
    dec: (w, ctx, g, iflags) => {
        const at = KEY_LAYOUTS.indexOf(w);
        iflags.num_pad = at >= 2;
        iflags.num_pad_mode = at >= 2 ? at - 2 : at;
    },
};
/** options.c:3021: pray, trap and swim are confirmed unless the rc says otherwise. */
const PARANOID_DEFAULT = 0xc20;

export const GAMEPLAY_FLAGS = [
    ...BOOLEAN_OPTIONS,
    ['beginner', 'flags.beginner', flag],
    ['debugMode', 'flags.debug', flag],
    ['exploreMode', 'flags.explore', flag],
    ['timedDelay', 'flags.nap', flag],
    ['pickupDropped', '', { enc: g => !option('dropped_nopick').enc(g), dec: (w, ctx, g) => option('dropped_nopick').dec(!w, ctx, g) }],
    ['showOwnScores', 'flags.end_own', flag],
    ['showScore', 'flags.showscore', flag],
    ['fruitCreated', 'flags.made_fruit', flag],
    ['popupDialogs', 'iflags.wc_popup_dialog', flag],
    ['paranoidConfirmations', 'flags.paranoia_bits', withDefault(int64, PARANOID_DEFAULT)],
    ['versionComponents', 'flags.versinfo', withDefault(int64, 1)],
    ['autoUnlockActions', 'flags.autounlock', withDefault(int64, 2)],
    ['pileLimit', 'flags.pile_limit', withDefault(int, 5)],
    ['scoreListTop', 'flags.end_top', int],
    ['scoreListAround', 'flags.end_around', int],
    ['messageHistoryLimit', 'iflags.msg_history', int],
    ['pickupBurden', 'flags.pickup_burden', withDefault(enumOf('burden'), 2)],
    ['vanquishedSort', 'flags.vanq_sortmode', enumOf('vanquishedSort')],
    ['selectedPantheon', 'flags.pantheon', enumOf('pantheon')],
    ['suppressAlertsBefore', 'flags.suppress_alert', suppressAlert],
    ['discoverySort', 'flags.discosort', withDefault(enumOf('discoverySort', 'osca'), 'o')],
    ['lootSort', 'flags.sortloot', enumOf('lootSort', 'nlf')],
    ['inventoryClassOrder', 'flags.inv_order', listOf(objectClass)],
    // the port keeps pickup_types as the classes' symbols
    ['pickupClasses', 'flags.pickup_types', {
        enc: symbols => [...symbols ?? ''].map(symbol => objectClass.enc(def_oc_syms_chars.indexOf(symbol))),
        dec: w => w.map(key => def_oc_syms_chars[objectClass.dec(key)]).join(''),
    }],
    ['menuStyle', 'flags.menu_style', enumOf('menuStyle')],
    ['lootLetterStyle', '', { enc: g => option('lootabc').enc(g) ? 'a/b/c' : 'object/inventory/both',
        dec: (w, ctx, g) => option('lootabc').dec(w === 'a/b/c', ctx, g) }],
    ['runDisplayMode', 'flags.runmode', enumOf('runDisplayMode')],
    ['disclosurePolicy', 'flags.end_disclose', disclosurePolicy],
    ['directionKeyLayout', 'iflags', directionKeyLayout],
    ['menuInvertBehavior', 'iflags.menuinvertmode', withDefault(choice(['toggle every row',
        'skip protected rows when selecting', 'never toggle protected rows']), 0)],
    ['previousMessageDisplay', 'iflags.prevmsg_window', withDefault(choice(['single message',
        'combination', 'full history', 'reversed history'], [...'scfr']), 's')],
];

// ── 3.1 LevelAddress ───────────────────────────────────────────────────────
/** A d_level as {levelId, dungeon, depth, ledger}; null when it was never set. */
export const levelAddress = {
    enc: (v, ctx) => v?.dlevel ? {
        levelId: levelId.enc(v), dungeon: ctx.game.dungeons[v.dnum].dname, depth: depth(v), ledger: ledger_no(v),
    } : null,
    dec: w => levelId.dec(w?.levelId ?? null),
};

// ── 6 Monster ──────────────────────────────────────────────────────────────
const MON_DETACH = 0x02, MON_MIGRATING = 0x04, MON_LIMBO = 0x08;
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: MON_MIGRATING, limbo: MON_LIMBO | MON_MIGRATING,
    detached: MON_DETACH, deleted: MON_DETACH };
const TRANSIT_BITS = [['bubbleMoving', 0x10], ['endgameFree', 0x20], ['endgameMigrating', 0x40],
    ['obliterate', 0x80], ['stillArriving', 0x100]];
const bitFlags = pairs => ({
    enc: mask => Object.fromEntries(pairs.map(([name, bit]) => [name, !!(mask & bit)])),
    dec: w => pairs.reduce((mask, [name, bit]) => mask | (w[name] && bit), 0),
});
const transit = bitFlags(TRANSIT_BITS);
const placementOf = (mon, ctx) => mon.mstate & MON_LIMBO ? 'limbo'
    : mon.mstate & MON_MIGRATING ? 'migrating'
    : mon.mstate & MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
    : ctx.following?.has(mon) ? 'following' : 'floor';
const inTransit = mon => !!(mon.mstate & MON_MIGRATING);
/** Fields a migrating monster keeps in mux/muy and mtrack[] (dog.c:921-935). */
const whenInTransit = (codec, elseCodec = null) => ({
    enc: (mon, ctx) => inTransit(mon) ? codec.enc(mon, ctx) : elseCodec?.enc(mon, ctx),
    dec: (w, ctx, mon) => w === undefined ? undefined : (inTransit(mon) ? codec : elseCodec)?.dec(w, ctx, mon, mon),
});
const arrival = enumOf('migrationArrival');
const track = listOf(point);
const MIGRATION = [
    ['destinationLevel', '', whenInTransit({
        enc: mon => levelId.enc({ dnum: mon.mux, dlevel: mon.muy }),
        dec: (w, ctx, mon) => { ({ dnum: mon.mux, dlevel: mon.muy } = levelId.dec(w)); },
    })],
    ['arrivalMode', '', whenInTransit({
        enc: mon => arrival.enc(mon.mtrack[0].x), dec: (w, ctx, mon) => { mon.mtrack[0].x = arrival.dec(w); },
    })],
    ['preferredPosition', '', whenInTransit({
        enc: mon => point.enc(mon.mtrack[1]), dec: (w, ctx, mon) => { mon.mtrack[1] = point.dec(w); },
    })],
    ['originLevel', '', whenInTransit({
        enc: (mon, ctx) => levelAddress.enc({ dnum: mon.mtrack[2].x, dlevel: mon.mtrack[2].y }, ctx),
        dec: (w, ctx, mon) => { ({ dnum: mon.mtrack[2].x, dlevel: mon.mtrack[2].y } = levelAddress.dec(w)); },
    })],
    ['arrivingFromDeeperLevel', '', whenInTransit({
        enc: mon => !!(mon.mtrack[0].y & 1), dec: (w, ctx, mon) => { mon.mtrack[0].y |= w && 1; },
    })],
    ['originWasWizardTower', '', whenInTransit({
        enc: mon => !!(mon.mtrack[0].y & 2), dec: (w, ctx, mon) => { mon.mtrack[0].y |= w && 2; },
    })],
];
const STATUSES = [
    ['female', 'female'], ['invisible', 'minvis'], ['invisibilityBlocked', 'invis_blkd'],
    ['intrinsicallyInvisible', 'perminvis'], ['cancelled', 'mcan'], ['buried', 'mburied'],
    ['undetected', 'mundetected'], ['canSee', 'mcansee'], ['revived', 'mrevived'], ['cloned', 'mcloned'],
    ['vengeful', 'mavenge'], ['fleeing', 'mflee'], ['sleeping', 'msleeping'], ['stunned', 'mstun'],
    ['canMove', 'mcanmove'], ['confused', 'mconf'], ['peaceful', 'mpeaceful'], ['trapped', 'mtrapped'],
    ['leashed', 'mleashed'], ['shopkeeper', 'isshk'], ['minion', 'isminion'], ['vaultGuard', 'isgd'],
    ['priest', 'ispriest'], ['wizard', 'iswiz'], ['temporarilyLit', 'mtemplit'], ['everSeen', 'meverseen'],
    ['currentlySpotted', 'mspotted'], ['wandExperienced', 'mwandexp'], ['generatedWithLevel', 'mgenmklev'],
].map(([wire, field]) => [wire, field, flag]);

const M_AP_FURNITURE = 1, M_AP_OBJECT = 2, M_AP_MONSTER = 3, M_AP_TYPMASK = 7, M_AP_F_DKNOWN = 8;
const APPEARANCE_KINDS = ['self', 'map feature', 'object', 'monster'];
const APPEARANCE_VALUES = [constant(null), mapSymbol, objectKey, monsterKey];
const SPECIES_OBJECTS = ['corpse', 'statue', 'figurine', 'egg', 'tin'];
/** m_ap_type, mappearance and the mextra.mcorpsenm detail that goes with them. */
const appearance = {
    enc: mon => {
        const kind = mon.m_ap_type & M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm;
        const value = APPEARANCE_VALUES[kind].enc(mon.mappearance);
        return {
            kind: APPEARANCE_KINDS[kind], value, descriptionKnown: !!(mon.m_ap_type & M_AP_F_DKNOWN),
            ...value === 'altar' && { altarAlignment: alignMask.enc(detail) },
            ...value === 'slime mold' && { fruit: `fruit:${detail}` },
            ...SPECIES_OBJECTS.includes(value) && { objectSpecies: species.enc(detail) },
        };
    },
    dec: (w, ctx, mon) => {
        const kind = APPEARANCE_KINDS.indexOf(w.kind);
        mon.m_ap_type = kind | (w.descriptionKnown && M_AP_F_DKNOWN);
        mon.mappearance = APPEARANCE_VALUES[kind].dec(w.value) ?? 0;
        const detail = w.altarAlignment !== undefined ? alignMask.dec(w.altarAlignment)
            : w.fruit ? Number(w.fruit.slice(6)) : w.objectSpecies !== undefined ? species.dec(w.objectSpecies) : null;
        if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
    },
};

lazy.appearance = appearance;

/** `parentMonster` is the enclosing monster; parentmid is rebuilt from it. */
const parent = ['parentMonster', '', {
    enc: (extra, ctx) => ctx.monsterId, dec: (w, ctx, extra) => { extra.parentmid = Number(w.slice(8)); },
}];
const PET = [
    parent, ['lastDropMove', 'droptime', int64], ['lastDropDistance', 'dropdist', int], ['apport', 'apport', int],
    ['lastWhistleMove', 'whistletime', int64], ['hungryAtMove', 'hungrytime', int64],
    ['previousGoal', 'ogoal', point], ['abuse', 'abuse', int], ['revivals', 'revivals', int],
    ['maximumHpPenalty', 'mhpmax_penalty', int], ['heroTriedToKill', 'killed_by_u', flag],
];
const MINION = [parent, ['alignment', 'min_align', alignment], ['renegade', 'renegade', flag]];
const PRIEST = [
    parent, ['shrineAlignment', 'shralign', alignment], ['shrineRoom', 'shroom', roomId()],
    ['shrinePosition', 'shrpos', point], ['shrineLevel', 'shrlevel', levelId],
    ['cheapskateCount', 'cheapskate_count', int], ['lastIntoneMove', 'intone_time', int64],
    ['lastEnterMove', 'enter_time', int64], ['lastHostileMove', 'hostile_time', int64],
    ['lastPeacefulMove', 'peaceful_time', int64],
];
const BILL_ENTRY = [['objectId', 'bo_id', historic('object')], ['usedUp', 'useup', flag],
    ['unitPrice', 'price', int64], ['usedQuantity', 'bquan', int64]];
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = [
    parent, ['robbed', 'robbed', int64], ['credit', 'credit', int64], ['debit', 'debit', int64],
    ['loan', 'loan', int64], ['shopType', 'shoptype', enumOf('roomType')], ['shopRoom', 'shoproom', roomId()],
    ['following', 'following', flag], ['surcharge', 'surcharge', flag], ['dismissKops', 'dismiss_kops', flag],
    ['homePosition', 'shk', point], ['doorPosition', 'shd', point], ['shopLevel', 'shoplevel', levelId],
    ['bill', '', {
        enc: (eshk, ctx) => (eshk.bill ?? []).slice(0, eshk.billct | 0).map(entry => encode(BILL_ENTRY, entry, ctx)),
        dec: (w, ctx, eshk) => {
            eshk.bill = w.map(entry => decode(BILL_ENTRY, {}, entry, ctx));
            eshk.billct = w.length;
        },
    }],
    ['occupancyRecheckPending', 'bill_p', { enc: v => v === BILL_RECHECK, dec: w => w ? BILL_RECHECK : 0 }],
    ['breakSequence', 'break_seq', int], ['sequenceWasPeaceful', 'seq_peaceful', flag],
    ['visitCount', 'visitct', int], ['customerName', 'customer', text], ['shopkeeperName', 'shknam', text],
];
const BONES = [
    parent, ['role', 'role', enumOf('role')], ['race', 'race', enumOf('race')],
    ['oldAlignment', 'oldalign', record([['type', 'type', alignment], ['record', 'record', int], ['abuse', 'abuse', int]], Object)],
    ['experienceLevelAtDeath', 'deathlevel', int], ['luck', 'luck', int], ['species', 'mnum', monsterKey],
    ['female', 'female', flag], ['demigod', 'demigod', flag], ['crowned', 'crowned', flag],
];
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = {
    enc: cell => ({ position: [cell.fx, cell.fy], state: withoutDefaults(lazy.terrainFlags.enc(cell.ftyp, cell.flags)) }),
    dec: w => ({ fx: w.position[0], fy: w.position[1], ftyp: terrain.dec(w.state.terrain), flags: lazy.terrainFlags.dec(w.state) }),
};
const withoutDefaults = state => Object.fromEntries(Object.entries(state).filter(([, value]) => value !== null && value !== false));
/** mextra.h FCSIZ: ROWNO + COLNO fake-corridor slots. */
const FCSIZ = 101;
const VAULT_GUARD = [
    parent, ['restoreCursor', 'fcbeg', int], ['constructedLength', 'fcend', int], ['vaultRoom', 'vroom', roomId(0)],
    ['goal', '', coord('gdx', 'gdy')], ['previousPosition', '', coord('ogx', 'ogy')], ['homeLevel', 'gdlevel', levelId],
    ['warningCount', 'warncnt', int], ['dropGoldDemandCount', 'dropgoldcnt', int], ['released', 'gddone', flag],
    ['witnessFlags', 'witness', int64],
    ['fakeCorridor', '', {
        enc: egd => (egd.fakecorr ?? []).slice(0, egd.fcend | 0).map(fakeCorridorCell.enc),
        dec: (w, ctx, egd) => { egd.fakecorr = Array.from({ length: FCSIZ }, (_, i) => w[i] ? fakeCorridorCell.dec(w[i]) : { fx: 0, fy: 0, ftyp: 0, flags: 0 }); },
    }],
];
const optional = table => ({
    enc: (extra, ctx) => extra ? encode(table, extra, ctx) : null,
    dec: (w, ctx) => w ? decode(table, {}, w, ctx) : undefined,
});
const EXTRA = [
    ['givenName', 'mextra.mgivenname', orAbsent(text)],
    ['vaultGuard', 'mextra.egd', optional(VAULT_GUARD)],
    ['priest', 'mextra.epri', optional(PRIEST)],
    ['shopkeeper', 'mextra.eshk', optional(SHOPKEEPER)],
    ['minion', 'mextra.emin', optional(MINION)],
    ['pet', 'mextra.edog', optional(PET)],
    ['bones', 'mextra.ebones', optional(BONES)],
];
const speed = choice(['normal', 'slowed', 'fast']);
const I_SPECIAL = 0x20000000, MIGR_LEFTOVERS = 8192, MSTATE_TYPED = 0x1fe, MTSZ = 4;

export const MONSTER = [
    ['id', '', { enc: mon => `monster:${mon.m_id}`, dec: (w, ctx, mon) => { mon.m_id = Number(w.slice(8)); } }],
    ['species', 'mnum', monsterKey],
    ['originalShapechangerSpecies', 'cham', species],
    // placement first: on import it decides how the fields after it are read
    ['placement', '', {
        enc: placementOf,
        dec: (w, ctx, mon) => { mon.mstate = PLACEMENT_BITS[w]; if (w === 'following') ctx.following.add(mon); },
    }],
    ['transitState', '', {
        enc: mon => transit.enc(mon.mstate), dec: (w, ctx, mon) => { mon.mstate |= transit.dec(w); },
    }],
    ['unmodeledState', '', {
        enc: (mon, ctx) => (mon.mstate | 0) === (PLACEMENT_BITS[placementOf(mon, ctx)] | mon.mstate & MSTATE_TYPED & ~0xe)
            ? {} : { mstate: mon.mstate },
        dec: (w, ctx, mon) => { mon.mstate = w.mstate ?? mon.mstate; },
    }],
    ['track', '', whenInTransit({ enc: () => [], dec: (w, ctx, mon) => { mon.mtrack = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 })); } },
        // the port allocates mtrack on a monster's first move; C's is zeroed from the start
        { enc: mon => track.enc(mon.mtrack ?? Array(MTSZ).fill(null)), dec: (w, ctx, mon) => { mon.mtrack = track.dec(w); } })],
    ['position', '', {
        enc: mon => mon.mx || mon.my ? [mon.mx, mon.my] : null,
        dec: (w, ctx, mon) => { [mon.mx, mon.my] = w ?? [0, 0]; },
    }],
    ['believedHeroPosition', '', whenInTransit({ enc: () => [0, 0], dec: () => {} }, coord('mux', 'muy'))],
    ...MIGRATION,
    ['speciesLeftovers', 'migflags', { enc: v => !!(v & MIGR_LEFTOVERS), dec: w => w ? MIGR_LEFTOVERS : 0 }],
    ['goal', 'mgoal', point],
    ['hitPoints', 'mhp', int], ['maximumHitPoints', 'mhpmax', int], ['level', 'm_lev', int],
    ['alignmentValue', 'malign', int], ['movement', 'movement', int],
    ['speed', 'mspeed', speed], ['intrinsicSpeed', 'permspeed', speed],
    ['lastMove', 'mlstmv', int64], ['specialCooldown', 'mspec_used', int], ['eatingTurns', 'meating', int],
    ['tameness', 'mtame', int], ['fleeTurns', 'mfleetim', int], ['blindTurns', 'mblinded', int],
    ['frozenTurns', 'mfrozen', int],
    ['strategy', 'mstrategy', { enc: v => String(v >>> 0), dec: w => Number(w) | 0 }],
    ['trapKnowledge', 'mtrapseen', int64],
    ['intrinsicResistances', 'mintrinsics', int64], ['extrinsicResistances', 'mextrinsics', int64],
    ['observedHeroResistances', 'seen_resistance', int64],
    ['statuses', '', record(STATUSES)],
    ['appearance', '', appearance],
    ['inventory', 'minvent', chain('object', 'nobj')],
    ['wielded', 'mw', objectRef],
    ['wornMask', '', {
        enc: mon => int64.enc(mon.misc_worn_check & ~I_SPECIAL),
        dec: (w, ctx, mon) => { mon.misc_worn_check = Number(w); },
    }],
    ['gearRecheckPending', '', {
        enc: mon => !!(mon.misc_worn_check & I_SPECIAL),
        dec: (w, ctx, mon) => { mon.misc_worn_check |= w && I_SPECIAL; },
    }],
    ['weaponPreference', 'weapon_check', enumOf('weaponCheck')],
    ['wormState', 'wormno', {
        enc: (wormno, ctx, mon) => !wormno ? { kind: 'none' }
            : inTransit(mon) ? { kind: 'detached segments', segmentCount: wormno } : { kind: 'level worm', wormId: `worm:${wormno}` },
        dec: w => w.segmentCount ?? Number(w.wormId?.slice(5) ?? 0),
    }],
    ['extra', '', {
        enc: (mon, ctx) => encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }),
        dec: (w, ctx, mon) => decode(EXTRA, mon, w, ctx),
    }],
    ['extensions', '', constant({})],
];

// ── 7 Object ───────────────────────────────────────────────────────────────
const OBJ_FLOOR = 1, OBJ_CONTAINED = 2, OBJ_MINVENT = 4, OBJ_MIGRATING = 5, OBJ_BURIED = 6, OBJ_ONBILL = 7;
const PLACEMENT_KINDS = ['free', 'floor', 'contained', 'hero-inventory', 'monster-inventory', 'migrating',
    'buried', 'shop-bill', 'free', 'deleted'];
const MIGR_NOBREAK = 1024, MIGR_NOSCATTER = 2048, MIGR_TO_SPECIES = 4096;
const MIGRATION_FLAGS = [['doNotBreak', MIGR_NOBREAK], ['doNotScatter', MIGR_NOSCATTER],
    ['toSpecies', MIGR_TO_SPECIES], ['leftovers', MIGR_LEFTOVERS]];
const migrationFlags = bitFlags(MIGRATION_FLAGS), migrationTraits = bitNames('migrationTrait');
/** Where an object is: obj.where plus whichever owner pointer goes with it. */
const placement = {
    enc: (obj, ctx) => {
        const kind = PLACEMENT_KINDS[obj.where];
        const owner = {
            [OBJ_FLOOR]: () => ({ level: ctx.part }),
            [OBJ_BURIED]: () => ({ level: ctx.part }),
            [OBJ_CONTAINED]: () => ({ container: objectRef.enc(obj.ocontainer, ctx) }),
            [OBJ_MINVENT]: () => ({ monster: monsterRef.enc(obj.ocarry, ctx) }),
            [OBJ_ONBILL]: () => ({ shopkeeper: monsterRef.enc(ctx.billOwner(obj), ctx) }),
            [OBJ_MIGRATING]: () => ({
                destination: levelAddress.enc({ dnum: obj.ox, dlevel: obj.oy }, ctx),
                migrationOrigin: levelAddress.enc({ dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel }, ctx),
                arrival: arrival.enc(obj.owornmask & (MIGR_NOBREAK - 1)),
                ...migrationFlags.enc(obj.owornmask),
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
const CORPSTAT_GENDER = 3, CORPSTAT_HISTORIC = 4;
const speBits = (codec, mask) => ({
    enc: spe => codec.enc(spe & mask),
    dec: (w, ctx, obj) => { obj.spe = (obj.spe | 0) | codec.dec(w); },
});
const corpseGender = ['gender', 'spe', speBits(choice(['unspecified', 'female', 'male', 'neuter']), CORPSTAT_GENDER)];
const speIs = value => ({ enc: spe => spe === value, dec: (w, ctx, obj) => w ? value : obj.spe | 0 });
const tinPreparation = enumOf('tinPreparation');
const SPINACH = 1;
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
const whole = codec => ({ enc: (obj, ctx) => codec.enc(obj, ctx), dec: (w, ctx, obj) => codec.dec(w, ctx, obj) });
const STATE_KINDS = {
    'none': [],
    'enchantment': [['enchantment', 'spe', int]],
    'charges': [['charges', 'spe', int]],
    'corpse': [['species', 'corpsenm', monsterKey], corpseGender],
    'statue': [['species', 'corpsenm', monsterKey], corpseGender,
        ['historic', 'spe', speBits({ enc: v => !!v, dec: w => w ? CORPSTAT_HISTORIC : 0 }, CORPSTAT_HISTORIC)]],
    'figurine': [['species', 'corpsenm', monsterKey], corpseGender],
    'egg': [['species', 'corpsenm', species], ['laidByHero', 'spe', speIs(1)], ['royalJellyUpgraded', 'spe', speIs(2)]],
    'tin': [],
    'fruit': [['fruit', 'spe', historic('fruit')]],
    'candy wrapper': [['wrapper', 'spe', enumOf('candyWrapper')]],
    'towel': [['wetness', 'spe', int]],
    'candelabrum': [['attachedCandles', 'spe', int]],
    'magic lamp': [['djinniPresent', 'spe', speIs(1)]],
    'special container': [['specialContents', 'spe', choice(['ordinary', "Schrodinger's cat", 'royal coffers'])]],
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? monsterRef.enc(ctx.monsterById(mid), ctx) : null,
        dec: w => w ? Number(w.$ref.slice(w.$ref.lastIndexOf(':') + 1)) : 0,
    }]],
    'potion origin': [['fromSink', 'corpsenm', { enc: v => v === 1, dec: w => Number(w) }]],
    'spellbook study': [['studyCount', 'usecount', int]],
    'novel': [['novelIndex', 'corpsenm', int], ['studyCount', 'usecount', int]],
    'scare monster scroll': [['pickupState', 'spe', choice(['untouched', 'picked up'])]],
    'mail scroll': [['provenance', 'spe', choice(['normal', 'bones or wish', 'written'])]],
    'venom': [['createdByHero', 'spe', speIs(1)]],
    'light origin': [['transformedFromSpecialLight', 'spe', { enc: spe => spe !== 1, dec: w => w ? 0 : 1 }]],
    'stack variant': [['stackVariant', 'spe', int]],
};
const objectType = key => registry.enums.object.find(entry => entry.key === key);
const typeState = {
    enc: (obj, ctx) => {
        const { stateKind } = objectType(objectKey.enc(obj.otyp));
        return stateKind === 'tin' ? tin.enc(obj) : encode(STATE_KINDS[stateKind], obj, ctx);
    },
    dec: (w, ctx, obj) => {
        const { stateKind } = objectType(w.type);
        obj.corpsenm = -1;
        if (stateKind === 'tin') tin.dec(w, ctx, obj);
        else decode(STATE_KINDS[stateKind], obj, w, ctx);
    },
};
/** spe, usecount and corpsenm values the typed fields of this type cannot carry. */
const UNMODELED = ['spe', 'usecount', 'corpsenm'];
const unmodeled = {
    enc: (obj, ctx) => {
        if (obj.where === OBJ_MIGRATING && obj.owornmask & MIGR_TO_SPECIES) return {};
        const wire = { type: objectKey.enc(obj.otyp), ...typeState.enc(obj, ctx) }, back = { usecount: 0 };
        typeState.dec(wire, ctx, back);
        const meaning = objectType(wire.type).conditionSemantics;
        return {
            ...Object.fromEntries(UNMODELED.filter(field => field !== 'corpsenm' || wire.fromSink !== undefined)
                .filter(field => (obj[field] | 0) !== (back[field] | 0)).map(field => [field, obj[field] | 0])),
            ...obj.otrapped && meaning.hazard === 'none' && { otrapped: 1 },
            ...obj.obroken && meaning.broken === 'none' && { obroken: 1 },
            ...obj.olocked && meaning.broken !== 'broken lock' && { olocked: 1 },
            ...obj.bypass && { bypass: 1 },
        };
    },
    dec: (w, ctx, obj) => Object.assign(obj, w),
};
/** Erosion, proofing and the lock/trap bits, named as the type's registry entry reads them. */
const condition = {
    enc: obj => {
        const meaning = objectType(objectKey.enc(obj.otyp)).conditionSemantics;
        return {
            primaryDamage: obj.oeroded | 0, secondaryDamage: obj.oeroded2 | 0, damageProof: !!obj.oerodeproof,
            rechargeCount: obj.recharged | 0, onIce: meaning.recharge === 'on ice' && !!obj.recharged,
            locked: !!obj.olocked && meaning.broken === 'broken lock',
            broken: !!obj.obroken && meaning.broken !== 'none',
            hazardActive: !!obj.otrapped && meaning.hazard !== 'none',
        };
    },
    dec: (w, ctx, obj) => Object.assign(obj, {
        oeroded: w.primaryDamage, oeroded2: w.secondaryDamage, oerodeproof: w.damageProof,
        recharged: w.rechargeCount, olocked: w.locked, obroken: w.broken, otrapped: w.hazardActive,
    }),
};
const lossReason = enumOf('objectLossReason', [0, 5, 4, 3, 6, 2, 7, 1]);
const OBJECT_EXTRA = [
    ['givenName', 'oextra.oname', orAbsent(text)],
    ['attachedMonster', 'oextra.omonst', {
        enc: (mon, ctx) => mon ? encode(MONSTER, mon, ctx) : null,
        dec: (w, ctx) => w ? decode(MONSTER, {}, w, ctx) : undefined,
    }],
    // oextra.omid is a glob's billing weight, any other object's former monster
    ['associatedIdentity', '', {
        enc: obj => obj.globby ? null : historic('monster').enc(obj.oextra?.omid),
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = historic('monster').dec(w); },
    }],
    ['billingWeight', '', {
        enc: obj => obj.globby && obj.oextra?.omid || null,
        dec: (w, ctx, obj) => { if (w) (obj.oextra ??= {}).omid = w; },
    }],
];
const OBJECT_FLAGS = [
    ['blessed', 'blessed'], ['cursed', 'cursed'], ['knownExact', 'known'], ['knownDescription', 'dknown'],
    ['knownBuc', 'bknown'], ['knownErosionProof', 'rknown'], ['knownContents', 'cknown'], ['knownLock', 'lknown'],
    ['knownTrap', 'tknown'], ['unpaid', 'unpaid'], ['noCharge', 'no_charge'], ['lit', 'lamplit'],
    ['greased', 'greased'], ['globby', 'globby'], ['pickedUpPreviously', 'pickup_prev'], ['ghostly', 'ghostly'],
].map(([wire, field]) => [wire, field, flag]);
const SADDLE = objectKey.dec('saddle');
const onMap = obj => obj.where === OBJ_FLOOR || obj.where === OBJ_BURIED;

export const OBJECT = [
    ['id', '', { enc: obj => `object:${obj.o_id}`, dec: (w, ctx, obj) => { obj.o_id = Number(w.slice(7)); } }],
    ['type', 'otyp', objectKey],
    ['placement', '', placement],
    ['position', '', {
        enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null,
        dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; },
    }],
    ['quantity', 'quan', int64],
    ['weight', 'owt', int],
    ['inventoryLetter', 'invlet', { enc: v => v ? String.fromCharCode(v) : '', dec: w => w.charCodeAt(0) || 0 }],
    ['artifact', 'oartifact', orNull(enumOf('artifact'))],
    ['age', 'age', int64],
    ['wornMask', '', {
        enc: obj => int64.enc(obj.where === OBJ_MIGRATING ? 0 : obj.owornmask),
        dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); },
    }],
    ['propertiesMask', '', constant('0')],
    ['nutritionRemaining', 'oeaten', int],
    ['timersAttached', 'timed', int],
    ['condition', '', condition],
    ...OBJECT_FLAGS,
    ['lossReason', 'how_lost', lossReason],
    ['nameSource', '', {
        enc: obj => !obj.oextra?.oname ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player',
        dec: () => {},
    }],
    ['contents', 'cobj', chain('object', 'nobj')],
    ['', '', { enc: () => undefined, dec: (w, ctx, obj) => typeState.dec(ctx.wire, ctx, obj) }],
    ['extra', '', record(OBJECT_EXTRA)],
    ['extensions', '', {
        enc: obj => obj.otyp === SADDLE && obj.where !== OBJ_MIGRATING && obj.corpsenm > 0
            ? { 'org.nethack.saddle-carrier-history': { formerCarrier: `monster:${obj.corpsenm}` } } : {},
        dec: (w, ctx, obj) => {
            const carrier = w['org.nethack.saddle-carrier-history']?.formerCarrier;
            if (carrier) obj.corpsenm = Number(carrier.slice(8));
        },
    }],
    ['unmodeledState', '', unmodeled],
];
/** An object record: the common rows plus the direct fields of its type. */
export const object = {
    enc: (obj, ctx) => ({ ...encode(OBJECT, obj, ctx), ...typeState.enc(obj, ctx) }),
    dec: (w, ctx, obj) => decode(OBJECT, obj, w, { ...ctx, wire: w }),
};

// ── 8.2 Map: terrain and its five flag bits ────────────────────────────────
// C keeps every terrain-dependent fact in rm.flags; which bits mean what
// depends on rm.typ.  Each row here is [wire field, mask, codec]; set bits
// that the terrain's rows do not name are the transition residue.
const masked = (keys, values) => ({ enc: v => keys[values.indexOf(v)] ?? null, dec: w => values[keys.indexOf(w)] ?? 0 });
const WALL_BITS = [['wallNonDiggable', 8, flag], ['wallNonPassable', 16, flag]];
const WALL_FLAGS = [['wallMode', 7, same], ...WALL_BITS];
const D_BROKEN = 1, D_ISOPEN = 2, D_CLOSED = 4, D_LOCKED = 8;
/** A door's state is its highest set doormask bit. */
const doorState = {
    enc: mask => mask & D_LOCKED ? 'locked' : mask & D_CLOSED ? 'closed' : mask & D_ISOPEN ? 'open'
        : mask & D_BROKEN ? 'broken' : 'doorway',
    dec: w => ({ locked: D_LOCKED, closed: D_CLOSED, open: D_ISOPEN, broken: D_BROKEN })[w] ?? 0,
};
const TERRAIN_FLAGS = {
    'stone': WALL_BITS,
    'iron bars': WALL_BITS,
    'tree': [['treeLooted', 1, flag], ['treeSwarmReleased', 2, flag], ...WALL_BITS],
    'secret door': [['wallMode', 7, same], ['doorState', 8, masked(['locked'], [8])], ['doorTrapped', 16, flag]],
    'door': [['doorState', 15, doorState], ['doorTrapped', 16, flag]],
    'drawbridge up': [['drawbridgeDirection', 3, enumOf('drawbridgeDirection')],
        ['drawbridgeSubstrate', 0x1c, enumOf('drawbridgeSubstrate')]],
    'altar': [['altarAlignment', 7, alignMask], ['altarShrine', 8, flag], ['altarSanctum', 16, flag]],
    'sink': [['sinkLootedPudding', 1, flag], ['sinkLootedDishwasher', 2, flag], ['sinkLootedRing', 4, flag]],
    'fountain': [['fountainLooted', 1, flag], ['fountainWarned', 2, flag]],
    'ladder': [['ladderDirection', 3, masked(['up', 'down'], [1, 2])]],
    'ice': [['iceOrigin', 0x18, masked(['pool', 'moat'], [8, 16])]],
    'throne': [['throneLooted', 1, flag]],
    'grave': [['graveEmpty', 1, flag]],
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const { key } of registry.enums.terrain) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
export const terrainFlags = {
    enc: (typ, flags) => {
        const key = terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        const named = rows.reduce((mask, [, bits]) => mask | bits, 0);
        return {
            terrain: key, terrainTransitionResidue: flags & ~named,
            ...Object.fromEntries(rows.map(([field, bits, codec]) => [field, codec.enc(flags & bits)])),
        };
    },
    dec: w => (TERRAIN_FLAGS[w.terrain] ?? []).reduce((flags, [field, bits, codec]) => {
        const value = codec.dec(w[field] ?? null);
        return flags | (value === true ? bits : value & bits);
    }, w.terrainTransitionResidue ?? 0),
};
lazy.terrainFlags = terrainFlags;
/** The terrains whose `horizontal` bit is an orientation, and its two other meanings. */
const ORIENTED = key => key in TERRAIN_FLAGS && (TERRAIN_FLAGS[key] === WALL_FLAGS || /door|bars|drawbridge/.test(key));
const SHARED_ROOMS = masked(['diagonal neighbors', 'all neighbors'], [1, 2]);
/** One map square, as the values of every MapColumns field (their defaults when not applicable). */
export const mapCell = {
    enc: loc => {
        const cell = terrainFlags.enc(loc.typ, loc.flags | 0), key = cell.terrain;
        return {
            ...cell,
            orientation: key === 'fountain' || key === 'grave' ? null
                : loc.horizontal ? 'horizontal' : ORIENTED(key) ? 'vertical' : null,
            fountainBlessed: key === 'fountain' && !!loc.horizontal,
            graveDisturbed: key === 'grave' && !!loc.horizontal,
            digDownAllowed: key !== 'secret door' && !!loc.candig,
            arborealSecretDoor: key === 'secret door' && !!loc.candig,
            lit: !!loc.lit, wasLit: !!loc.waslit, seenDirections: loc.seenv | 0,
            roomMembershipSearch: SHARED_ROOMS.enc(loc.roomno | 0),
            room: loc.roomno >= 3 ? `room:${loc.roomno - 3}` : null,
            roomEdge: !!loc.edge,
        };
    },
    terrainKey: typ => terrain.enc(typ), terrainCode: key => terrain.dec(key),
    dec: (w, ctx, loc) => Object.assign(loc, {
        typ: terrain.dec(w.terrain), flags: terrainFlags.dec(w),
        horizontal: w.orientation === 'horizontal' || !!w.fountainBlessed || !!w.graveDisturbed,
        candig: !!w.digDownAllowed || !!w.arborealSecretDoor,
        lit: !!w.lit, waslit: !!w.wasLit, seenv: w.seenDirections ?? 0,
        roomno: w.room ? Number(w.room.slice(5)) + 3 : SHARED_ROOMS.dec(w.roomMembershipSearch),
        edge: !!w.roomEdge,
    }),
};
/** MapColumns defaults, for cells and for leaving out constant columns. */
export const MAP_DEFAULTS = {
    terrain: 'stone', orientation: null, wallMode: null, doorState: null, drawbridgeDirection: null,
    drawbridgeSubstrate: null, ladderDirection: null, iceOrigin: null, altarAlignment: null,
    roomMembershipSearch: null, room: null, terrainTransitionResidue: 0, seenDirections: 0,
};

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = terrain.dec('corridor'), S_ENGROOM = 21, S_ENGRCORR = 24;
const FIRST_WALL = 1, LAST_WALL = 11, S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
const trapKey = enumOf('trap');
const STATUE = objectKey.dec('statue'), CORPSE = objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
const objectDetail = glyph => glyph.otyp === STATUE
    ? { kind: 'statue', species: monsterKey.enc(glyph.corpsenm), gender: sex(glyph.female) }
    : glyph.otyp === CORPSE ? { kind: 'corpse', species: monsterKey.enc(glyph.corpsenm) }
    : glyph.otyp < FIRST_OBJECT ? { kind: 'object class', objectClass: objectType(objectKey.enc(glyph.otyp)).class }
    : objectKey.toKey.has(glyph.otyp) ? { kind: 'object', object: objectKey.enc(glyph.otyp) }
    : { kind: 'appearance', appearance: objectSlot.enc(glyph.otyp) };
export const glyph = {
    enc: (desc, ctx) => {
        switch (desc?.cls) {
        case 'engr': return { kind: 'terrain', symbol: mapSymbol.enc(ctx.loc.typ === CORR ? S_ENGRCORR : S_ENGROOM) };
        case 'cmap':
            if (desc.cmap >= FIRST_TRAP && desc.cmap <= LAST_TRAP) return { kind: 'trap', trap: trapKey.enc(desc.cmap - FIRST_TRAP + 1) };
            return {
                kind: 'terrain', symbol: mapSymbol.enc(desc.cmap),
                wallSet: desc.cmap >= FIRST_WALL && desc.cmap <= LAST_WALL ? ctx.wallSet : null,
                altarAlignment: desc.cmap === S_ALTAR ? desc.altarAlignment ?? null : null,
            };
        case 'trap': return { kind: 'trap', trap: trapKey.enc(desc.ttyp) };
        case 'obj': return { kind: 'object', detail: objectDetail(desc), pileTop: !!desc.objpile };
        case 'mon': return { kind: 'monster', species: monsterKey.enc(desc.pm), gender: sex(desc.female), presentation: desc.kind ?? 'normal' };
        case 'invis': return { kind: 'invisible monster' };
        case 'warning': return { kind: 'warning', level: desc.level };
        case 'nothing': return { kind: 'nothing' };
        default: return { kind: 'unexplored' };
        }
    },
    /** The port descriptor; the display fills in its character and colour when it draws it. */
    dec: (w) => {
        switch (w.kind) {
        case 'terrain': {
            const cmap = mapSymbol.dec(w.symbol);
            if (cmap === S_ENGROOM || cmap === S_ENGRCORR) return remembered_glyph_cell({ cls: 'engr', bwengr: false });
            return remembered_glyph_cell({ cls: 'cmap', cmap, ...w.wallSet && { wallSymbol: WALL_NAMES[cmap] },
                ...w.altarAlignment && { altarAlignment: w.altarAlignment } });
        }
        case 'trap': return remembered_glyph_cell({ cls: 'trap', ttyp: trapKey.dec(w.trap) });
        case 'object': {
            const { detail } = w, otyp = detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? registry.enums.object.find(entry => entry.class === detail.objectClass && entry.cIndex < FIRST_OBJECT).cIndex
                : objectSlot.dec(detail.object ?? detail.appearance);
            return remembered_glyph_cell({ cls: 'obj', otyp, objpile: w.pileTop, female: detail.gender === 'female',
                ...detail.species && { corpsenm: monsterKey.dec(detail.species) } });
        }
        case 'monster': return { cls: 'mon', pm: monsterKey.dec(w.species), female: w.gender === 'female', kind: w.presentation };
        case 'invisible monster': return remembered_glyph_cell({ cls: 'invis' });
        case 'warning': return { cls: 'warning', level: w.level };
        case 'nothing': return { cls: 'nothing', nothing: true, ch: ' ', color: 8, decgfx: false };
        default: return undefined;
        }
    },
};
const WALL_NAMES = [, 'vwall', 'hwall', 'tlcorn', 'trcorn', 'blcorn', 'brcorn', 'crwall', 'tuwall', 'tdwall', 'tlwall', 'trwall'];
lazy.glyph = glyph;
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnGlyph = (loc, ctx) => glyph.enc({
    cls: loc.disp_cls, cmap: loc.disp_cmap, ttyp: loc.disp_trap_type, otyp: loc.disp_obj_otyp,
    corpsenm: loc.disp_obj_corpsenm, female: loc.disp_cls === 'mon' ? loc.disp_mon_female : loc.disp_obj_female,
    objpile: loc.disp_obj_pile, pm: loc.disp_mon_pm, kind: loc.disp_mon_kind, level: loc.disp_warning_level,
}, ctx);

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
export const LEVEL_FLAGS = [
    ['fountainCount', 'nfountains', int], ['sinkCount', 'nsinks', int],
    ...Object.entries({
        hasShop: 'has_shop', hasVault: 'has_vault', hasZoo: 'has_zoo', hasCourt: 'has_court', hasMorgue: 'has_morgue',
        hasBeehive: 'has_beehive', hasBarracks: 'has_barracks', hasTemple: 'has_temple', hasSwamp: 'has_swamp',
        noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap', heroMemory: 'hero_memory',
        shortSightedMonsters: 'shortsighted', graveyard: 'graveyard', sokobanRules: 'sokoban_rules',
        maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', arboreal: 'arboreal', hasTown: 'has_town',
        wizardBones: 'wizard_bones', corridorMaze: 'corrmaze', randomMonsterGeneration: 'rndmongen',
        deathDrops: 'deathdrops', noAutoSearch: 'noautosearch', fumaroles: 'fumaroles', stormy: 'stormy',
    }).map(([wire, field]) => [wire, field, flag]),
    ['temperature', 'temperature', int], ['stasisUntilMove', 'stasis_until', int64],
];
const rectangle = (lx, hx, ly, hy) => record([['lowX', lx, int], ['highX', hx, int], ['lowY', ly, int], ['highY', hy, int]]);
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
export const arrivalDestination = record([['area', '', rectangle('lx', 'hx', 'ly', 'hy')],
    ['exclusionArea', '', rectangle('nlx', 'nhx', 'nly', 'nhy')]]);
const roomType = enumOf('roomType');
export const ROOM = [
    ['bounds', '', rectangle('lx', 'hx', 'ly', 'hy')],
    ['type', 'rtype', roomType], ['originalType', 'orig_rtype', roomType],
    ['lit', 'rlit', flag],
    // mkroom.h needfill: FILL_NONE 0, FILL_NORMAL 1, FILL_LVFLAGS 2
    ['needsFilling', 'needfill', flag],
    ['fillingMode', 'needfill', { enc: v => v === 2 ? 'level flags only' : undefined, dec: (w, ctx, room) => w ? 2 : Number(room.needfill) }],
    ['needsJoining', 'needjoining', flag],
    ['firstDoorIndex', 'fdoor', int], ['doorCount', 'doorct', int],
    ['irregular', 'irregular', flag],
    ['roomNumberIndex', '', { enc: room => room.madeAs ?? room.roomnoidx, dec: (w, ctx, room) => { room.madeAs = w; } }],
    ['subrooms', 'sbrooms', listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (w, ctx) => ctx.room(w) })],
    ['resident', 'resident', monsterRef],
];
export const STAIRWAY = [
    ['id', '', { enc: stair => `stair:${stair.sx}:${stair.sy}`, dec: () => {} }],
    ['position', '', coord('sx', 'sy')],
    ['up', 'up', flag], ['ladder', 'isladder', flag],
    ['destinationLevel', 'tolev', levelId], ['traversedByHero', 'u_traversed', flag],
    ['extensions', '', constant({})],
];
export const HERO_TRACK = [
    ['capacity', 'utrack.length', int], ['count', 'utcnt', int], ['nextIndex', 'utpnt', int],
    ['slots', 'utrack', listOf(point)],
];

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonKey = { enc: (dnum, ctx) => ctx.game.dungeons[dnum].dname, dec: (w, ctx) => ctx.game.dungeons.findIndex(dgn => dgn.dname === w) };
const bonesKey = { enc: code => code ? String.fromCharCode(code) : '', dec: w => w.charCodeAt(0) || 0 };
const DUNGEON_FLAGS = [['hellish', 'flags.hellish', flag], ['mazeLike', 'flags.maze_like', flag],
    ['rogueLike', 'flags.rogue_like', flag], ['unconnected', 'flags.unconnected', flag]];
export const DUNGEON = [
    ['displayName', 'dname', text], ['prototype', 'proto', text], ['bonesKey', 'boneid', bonesKey],
    ['fillLevel', 'fill_lvl', text], ['themedRooms', 'themerms', text],
    ['entryLevelNumber', 'entry_lev', int], ['reachedLevelNumber', 'dunlev_ureached', int],
    ['levelCount', 'num_dunlevs', int], ['ledgerStart', 'ledger_start', int], ['depthStart', 'depth_start', int],
    ['alignment', 'flags.align', alignMask], ...DUNGEON_FLAGS,
];
const BR_STAIR = 0, BR_PORTAL = 3;
/** A branch end that was never attached to a level has dlevel 0. */
const endpoint = {
    enc: lev => lev.dlevel ? { kind: 'level', level: levelId.enc(lev), position: null } : { kind: 'unplaced' },
    dec: w => levelId.dec(w.level ?? null),
};
/** The Fort Ludios portal's near end floats until its level is made. */
const floatingEndpoint = {
    enc: (branch, ctx) => branch.end1_floating ? { kind: 'unplaced' } : endpoint.enc(branch.end1, ctx),
    dec: (w, ctx, branch) => { branch.end1 = endpoint.dec(w); branch.end1_floating = w.kind === 'unplaced'; },
};
export const BRANCH = [
    ['id', 'id', { enc: id => `branch:${id}`, dec: w => Number(w.slice(7)) }],
    ['endpointA', '', floatingEndpoint], ['endpointB', 'end2', endpoint],
    ['type', 'type', choice(['stairs', 'no endpoint A', 'no endpoint B', 'portal'], [BR_STAIR, 1, 2, BR_PORTAL])],
    ['endOrientation', 'end1_up', choice(['endpoint B upward', 'endpoint A upward'])],
];
export const SPECIAL_LEVEL = [
    ['key', 'proto', text], ['level', 'dlevel', levelId], ['bonesKey', 'boneid', bonesKey],
    ['variantCount', 'rndlevs', int], ['alignment', 'flags.align', alignMask],
    ['flags', '', record([['town', 'flags.town', flag], ...DUNGEON_FLAGS])],
];
/** The C variables that name special levels, by their levelAnchors field. */
export const LEVEL_ANCHORS = Object.entries({
    oracle: 'oracle', medusa: 'medusa', castle: 'stronghold', valley: 'valley', sanctum: 'sanctum',
    waterPlane: 'water', firePlane: 'fire', airPlane: 'air', earthPlane: 'earth', astralPlane: 'astral',
    questHome: 'qstart', questLocate: 'qlocate', questGoal: 'nemesis', minesEnd: 'mineend', sokobanEnd: 'sokoend',
    asmodeus: 'asmodeus', baalzebub: 'baalzebub', bigRoom: 'bigroom', fakeWizardPortal: 'portal',
    juiblex: 'juiblex', knox: 'knox', orcus: 'orcus', rogueLevel: 'rogue',
    wizardTower1: 'wiz1', wizardTower2: 'wiz2', wizardTower3: 'wiz3',
}).map(([wire, name]) => [wire, `${name}_level`, levelId]);
export const DUNGEON_NUMBERS = [
    ['mainDungeon', '', constant('The Dungeons of Doom')],
    ['minesDungeon', 'mines_dnum', dungeonKey], ['questDungeon', 'quest_dnum', dungeonKey],
    ['sokobanDungeon', 'sokoban_dnum', dungeonKey], ['tutorialDungeon', 'tutorial_dnum', dungeonKey],
    ['towerDungeon', 'tower_dnum', dungeonKey],
];

// ── 11.2 KnowledgeState ────────────────────────────────────────────────────
const shopType = { enc: v => v === 13 ? 'untended' : roomType.enc(v), dec: w => w === 'untended' ? 13 : roomType.dec(w) };
const LEVEL_FEATURES = [
    ...Object.entries({ fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone', graves: 'ngrave',
        trees: 'ntree', water: 'water', lava: 'lava', ice: 'ice', shops: 'nshop', temples: 'ntemple',
    }).map(([wire, field]) => [wire, field, int]),
    ['altarAlignment', 'msalign', orNull(choice([null, 'chaotic', 'neutral', 'lawful']))],
    ['shopType', 'shoptype', orNull(shopType)],
];
const LEVEL_MEMORY_FLAGS = Object.entries({
    notReachable: 'unreachable', forgotten: 'forgot', knownBones: 'knownbones', oracle: 'oracle',
    sokobanSolved: 'sokosolved', bigRoom: 'bigroom', castle: 'castle', castleTuneKnown: 'castletune',
    valley: 'valley', sanctum: 'msanctum', ludios: 'ludios', rogueLevel: 'roguelevel',
    questSummons: 'quest_summons', questing: 'questing', vibratingSquare: 'vibrating_square',
}).map(([wire, field]) => [wire, field, flag]);
export const CEMETERY_ENTRY = [
    ['who', 'who', text], ['deathReason', 'how', text], ['deathDatetime', 'when', text],
    ['position', '', coord('frpx', 'frpy')], ['known', 'bonesknown', flag],
];
export const LEVEL_MEMORY = [
    ['level', 'lev', levelId],
    ['features', 'feat', record(LEVEL_FEATURES)],
    ['flags', 'flags', record(LEVEL_MEMORY_FLAGS)],
    ['customName', 'custom', orAbsent(text)],
    ['knownBranch', 'br.id', orAbsent(historic('branch'))],
    ['rooms', 'msrooms', {
        enc: rooms => (rooms ?? []).flatMap((room, slot) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: w => w.reduce((rooms, { room, seen, untended }) => { rooms[Number(room.slice(5))] = { seen, untended }; return rooms; }, []),
    }],
];
const priceBound = field => ({ enc: v => v === undefined ? null : int64.enc(v), dec: w => w === null ? undefined : Number(w) });
export const OBJECT_KNOWLEDGE = [
    ['nameKnown', '_oc_name_known', flag], ['encountered', '_oc_encountered', flag],
    ['userName', '_oc_uname', orAbsent(text)],
    ['sellPriceMinimumSeen', '_oc_sell_minseen', priceBound()], ['sellPriceMaximumSeen', '_oc_sell_maxseen', priceBound()],
    ['buyPriceMinimumSeen', '_oc_buy_minseen', priceBound()], ['buyPriceMaximumSeen', '_oc_buy_maxseen', priceBound()],
];

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
export const QUEST = [
    ...Object.entries({
        firstHomeReached: 'first_start', metLeader: 'met_leader', leaderAngry: 'pissed_off', questAssigned: 'got_quest',
        leaderKilled: 'killed_leader', firstLocateReached: 'first_locate', metIntermediary: 'met_intermed',
        finalQuestAssigned: 'got_final', metNemesis: 'met_nemesis', nemesisKilled: 'killed_nemesis',
        fightingNemesis: 'in_battle', cheatingDetected: 'cheater', touchedArtifact: 'touched_artifact',
        offeredArtifact: 'offered_artifact', receivedThanks: 'got_thanks', leaderDead: 'leader_is_dead',
    }).map(([wire, field]) => [wire, field, flag]),
    ['readinessRejections', 'not_ready', int], ['goalVisits', 'made_goal', int],
    ['leaderGender', 'ldrgend', gender], ['nemesisGender', 'nemgend', gender], ['deityGender', 'godgend', gender],
    ['leader', 'leader_m_id', historic('monster')],
];
export const ARTIFACT = Object.entries({
    exists: 'exists', found: 'found', gift: 'gift', wish: 'wish', named: 'named', viaDip: 'viadip',
    levelDefined: 'lvldef', bones: 'bones', randomlyGenerated: 'rndm',
}).map(([wire, field]) => [wire, field, flag]);
const G_EXTINCT = 1, G_GENOD = 2;
const vitalityBit = bit => ({ enc: v => !!(v & bit), dec: (w, ctx, vital) => (vital.mvflags | 0) | (w && bit) });
export const MONSTER_VITALITY = [
    ['born', 'born', int], ['died', 'died', int],
    ['genocided', 'mvflags', vitalityBit(G_GENOD)], ['extinct', 'mvflags', vitalityBit(G_EXTINCT)],
    ['seenClose', 'seen_close', flag], ['photographed', 'photographed', flag],
];
const KILLER_FORMAT = choice(['killed by an', 'killed by', 'no prefix']);
export const KILLER = [['format', 'format', KILLER_FORMAT], ['name', 'name', text]];
export const DELAYED_KILLER = [['property', 'id', enumOf('property')], ...KILLER];

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
const PIERCE = 1, SLASH = 2, WHACK = 4, STRIKES = [[PIERCE, 'piercing'], [SLASH, 'slashing'], [WHACK, 'whacking']];
export const ZAP_DIRECTIONS = ['not applicable', 'non-directional', 'immediate', 'ray'];
/** oc_dir: a zap direction for wands and spellbooks, a strike mask for everything else. */
export const objectDirection = {
    enc: (dir, zaps) => {
        if (zaps) return ZAP_DIRECTIONS[dir];
        const strikes = STRIKES.filter(([bit]) => dir & bit).map(([, name]) => name);
        return strikes.length > 2 ? 'piercing, slashing, and whacking' : strikes.join(' and ') || 'none';
    },
};

// ── 12.1 CommandContextState ───────────────────────────────────────────────
const absoluteMove = { enc: (v, ctx) => int64.enc(v), dec: w => Number(w) };
const DIGGING = [
    ['effort', 'effort', int], ['level', 'level', { enc: lev => lev?.dlevel > 0 ? levelId.enc(lev) : null, dec: levelId.dec }],
    ['position', 'pos', point], ['lastDigMove', 'lastdigtime', absoluteMove],
    ['down', 'down', flag], ['chewing', 'chew', flag], ['warned', 'warned', flag], ['quiet', 'quiet', flag],
];
const MEAL = [
    ['object', 'piece', objectRef], ['usedTurns', 'usedtime', int], ['requiredTurns', 'reqtime', int],
    ['nutritionPerTurnCode', 'nmod', int], ['couldChoke', 'canchoke', flag], ['fullWarningGiven', 'fullwarn', flag],
    ['eating', 'eating', flag], ['resetAtTurnEnd', 'doreset', flag],
];
const ENGRAVING_TYPE = choice(['none', 'dust', 'engraving', 'burn', 'mark', 'blood', 'headstone']);
const ENGRAVING_CONTEXT = [
    ['text', 'text', text], ['nextCharacterIndex', 'nextc', { enc: v => typeof v === 'number' ? v : 0, dec: w => w }],
    ['stylus', 'stylus', objectRef], ['type', 'type', ENGRAVING_TYPE], ['position', 'pos', point], ['actionCount', 'actionct', int],
];
const TAKEOFF = [
    ['remainingMask', 'mask', int64], ['currentMask', 'what', int64], ['remainingDelay', 'delay', int],
    ['cancelledPuttingOn', 'cancelled_don', flag], ['verb', 'disrobing', text],
];
const traits = bitNames('migrationTrait');
const WARNING_TARGET = [['objectTraits', 'obj', traits], ['polymorphedTraits', 'polyd', traits],
    ['species', '', { enc: w => w.species ? monsterKey.enc(w.speciesidx) : null, dec: (w, ctx, warn) => { warn.speciesidx = species.dec(w); } }]];
const historicObject = historic('object');
const ACHIEVEMENT_TRACKING = [
    ['minesPrize', 'mines_prize_oid', historicObject], ['sokobanPrize', 'soko_prize_oid', historicObject],
    ['castlePrize', 'castle_prize_old', historicObject],
    ['minesPrizeType', 'mines_prize_otyp', orNull(objectKey)], ['sokobanPrizeType', 'soko_prize_otyp', orNull(objectKey)],
    ['castlePrizeType', 'castle_prize_otyp', orNull(objectKey)], ['minetownReached', 'minetn_reached', flag],
];
const NOVEL = [
    ['object', 'id', historicObject], ['passageCount', 'count', int],
    ['passageIndices', '', { enc: novel => (novel.pasg ?? []).slice(0, novel.count | 0), dec: (w, ctx, novel) => { novel.pasg = w; } }],
];
const LOCK_METHODS = [['forcing', 'blunt'], ['picking', 'lock pick'], ['picking', 'credit card'], ['picking', 'skeleton key'], ['forcing', 'blade']];
/** lock.c xlock; picktyp 0 blunt force, 1 lock pick, 2 credit card, 3 key, 4 blade. */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: xlock.usedtime | 0, successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: (([kind, tool]) => ({ kind, [kind === 'picking' ? 'tool' : 'weapon']: tool }))(LOCK_METHODS[xlock.picktyp | 0]),
        box: objectRef.enc(xlock.box, ctx), door: xlock.door ? point.enc(xlock.door) : null,
    },
    dec: (w, ctx) => w && {
        usedtime: w.usedTurns, chance: w.successChance, magic_key: w.magicKey,
        picktyp: LOCK_METHODS.findIndex(([, tool]) => tool === (w.method.tool ?? w.method.weapon)),
        box: objectRef.dec(w.box, ctx), door: w.door && point.dec(w.door),
    },
};
const CMDQ_KEY = 0, CMDQ_EXTCMD = 1, CMDQ_DIR = 2, CMDQ_USER_INPUT = 3, CMDQ_INT = 4;
/** One node of the saved command queue that the repeat command replays. */
const repeatEntry = {
    enc: node => [
        () => ({ kind: 'key', character: String.fromCharCode(node.key) }),
        () => ({ kind: 'command', command: node.ec_entry.name }),
        () => ({ kind: 'direction', direction: { dx: node.dirx, dy: node.diry, dz: node.dirz } }),
        () => ({ kind: 'user input' }),
        () => ({ kind: 'integer', value: node.intval }),
    ][node.typ](),
    dec: (w, ctx) => ({
        typ: ['key', 'command', 'direction', 'user input', 'integer'].indexOf(w.kind),
        key: w.character?.charCodeAt(0), ec_entry: w.command && ctx.command(w.command),
        dirx: w.direction?.dx, diry: w.direction?.dy, dirz: w.direction?.dz, intval: w.value, next: null,
    }),
};
const linked = (codec, next = 'next') => ({
    enc: (head, ctx) => { const list = []; for (let at = head; at; at = at[next]) list.push(codec.enc(at, ctx)); return list; },
    dec: (w, ctx) => w.map(item => codec.dec(item, ctx)).reduceRight((rest, node) => Object.assign(node, { [next]: rest }), null),
});
const NUM_TIPS = 4;
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: w => Array.from({ length: NUM_TIPS }, (_, tip) => !!(Number(w) & 1 << tip)),
};
const RUN_MODE = enumOf('commandRunMode');
/** 12.1 — `owner` is the game; most rows read game.context. */
export const COMMAND_CONTEXT = [
    ['wizardCount', 'context.no_of_wizards', int], ['runMode', 'context.run', RUN_MODE],
    ['startingPet', 'context.startingpet_mid', historic('monster')],
    ['startingPetSpecies', 'context.startingpet_typ', species],
    ['currentFruit', 'svc.context.current_fruit', historic('fruit')],
    ['mysteriousForceCounter', 'context.mysteryforce', int], ['randomizedEscapeIntroducer', 'context.rndencode', int],
    ['warningLevel', 'context.warnlevel', int], ['nextAttributeCheckMove', 'context.next_attrib_check', withDefault(int64, 600)],
    ['nextClairvoyanceMove', 'context.seer_turn', int64], ['lastSnickersneeMove', 'context.snickersnee_turn', int64],
    ['lastStethoscopeMove', 'context.stethoscope_seq', int64], ['makeObjectTrapWarningCount', 'mkot_trap_warn_count', int],
    ['travel', 'context.travel', flag], ['firstTravelStep', 'context.travel1', flag],
    ['forceFight', 'context.forcefight', flag], ['suppressPickup', 'context.nopick', flag],
    ['madeAmulet', 'context.made_amulet', flag], ['monstersMoving', 'context.mon_moving', flag],
    ['heroMovesThisCycle', '', constant(true)], ['movementInProgress', 'context.mv', flag],
    ['objectBypassesPresent', 'context.bypasses', flag], ['doorOpenedThisMonsterTurn', 'context.door_opened', flag],
    ['resumeWish', 'context.resume_wish', flag],
    ['tipsShown', 'context.tips', tipsShown], ['jingle', 'context.jingle', text],
    ['digging', 'context.digging', record(DIGGING)],
    ['lockAttempt', 'xlock', lockAttempt],
    ['tin', 'context.tin', record([['object', 'tin', objectRef], ['usedTurns', 'usedtime', int], ['requiredTurns', 'reqtime', int]])],
    ['spellbook', 'context.spbook', record([['object', 'book', objectRef], ['remainingDelay', 'delay', int]])],
    ['takeoff', 'context.takeoff', record(TAKEOFF)],
    ['meal', 'context.victual', record(MEAL)],
    ['engraving', 'context.engraving', record(ENGRAVING_CONTEXT)],
    ['warningTarget', 'context.warntype', record(WARNING_TARGET)],
    ['polearm', 'context.polearm', record([['lastTarget', 'hitmon', monsterRef]])],
    ['splitObjects', 'context.objsplit', record([['parent', 'parent_oid', historicObject], ['child', 'child_oid', historicObject]])],
    ['tribute', 'context.tribute', record([['enabled', 'enabled', flag], ['bookStocked', 'bookstock', flag], ['deathNoticed', 'Deathnotice', flag]])],
    ['novel', 'context.novel', record(NOVEL)],
    ['achievementTracking', 'context.achieveo', record(ACHIEVEMENT_TRACKING)],
    ['lifeLists', 'context.lifelist', record([['seenUpClose', 'total_seen_upclose', int64], ['photographed', 'total_photographed', int64]])],
    ['repeatCommand', 'gc.command_queue.1', linked(repeatEntry)],
    ['lastPushedBoulder', '_bldrpush_oid', historicObject], ['lastBoulderPushMessageMove', '_bldrpushtime', int64],
    ['lastMonsterCombatNoiseMove', 'noisetime', int64], ['lastMonsterCombatNoiseWasFar', 'far_noise', flag],
    ['lastWarningWailMove', 'wailmsg', int64], ['lastShopkeeperFollowMessageMove', 'followmsg', int64],
    ['lastHitPosition', 'gb.bhitpos', point],
    ['lastMonsterCorpseDestroyed', 'disintegested', flag],
    ['savedMealHungerCategory', 'gs.save_hs', orAbsent(HUNGER)],
    ['lastShopkeeperPickComplaintMove', 'pickmovetime', int64],
    ['deferredDecorPending', 'gd.decor_fumble_override', flag],
    ['monsterAlignmentCacheMove', '', constant('0')], ['monsterAlignmentCacheSpecialLevel', '', constant(null)],
    ['lastReportedBurden', 'u._oldcap', enumOf('burden')],
    ['inventoryLetterCursor', '_lastinvnr', int],
    ['rememberedTravelTarget', 'iflags.travelcc', { enc: cc => cc && cc.x > 0 ? point.enc(cc) : null, dec: w => w ? point.dec(w) : { x: 0, y: 0 } }],
    ['unsafeWaitWarningCount', 'unsafe_wait_count', int], ['unsafeSearchWarningCount', 'unsafe_search_count', int],
    ['extensions', '', constant({})],
];

// ── 12.2 HistoryState ──────────────────────────────────────────────────────
export const GAME_LOG_ENTRY = [['move', 'turn', int64], ['text', 'text', text], ['attributes', 'flags', bitNames('gameLogAttribute')]];

// ── 9 Remaining level entities ─────────────────────────────────────────────
const typed = (types, codec) => ({
    enc: (trap, ctx) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(trap, ctx) : undefined,
    dec: (w, ctx, trap) => w === undefined ? undefined : codec.dec(w, ctx, trap, trap),
});
const DESTINATIONS = ['level teleporter', 'magic portal', 'trap door', 'hole'], PITS = ['pit', 'spiked pit'];
const field = (name, codec) => ({ enc: owner => codec.enc(owner[name]), dec: (w, ctx, owner) => { owner[name] = codec.dec(w); } });
/** 9.1 — trap.launch and trap.vl are read according to the trap's type. */
export const TRAP = [
    ['id', '', { enc: trap => `trap:${trap.tx}:${trap.ty}`, dec: () => {} }],
    ['type', 'ttyp', trapKey],
    ['position', '', coord('tx', 'ty')],
    ['destinationLevel', '', {
        enc: trap => DESTINATIONS.includes(trapKey.enc(trap.ttyp)) && trap.dst?.dlevel > 0 ? levelId.enc(trap.dst) : null,
        dec: (w, ctx, trap) => { trap.dst = w ? levelId.dec(w) : { dnum: -1, dlevel: -1 }; },
    }],
    ['seen', 'tseen', flag], ['triggeredOnce', 'once', flag], ['madeByHero', 'madeby_u', flag],
    ['destinationPosition', '', typed(['teleportation trap'], {
        enc: trap => trap.launch.x < 0 ? undefined : point.enc(trap.launch),
        dec: (w, ctx, trap) => { trap.launch = trap.teledest = point.dec(w); },
    })],
    ['launchPosition', '', typed(['rolling boulder trap'], field('launch', point))],
    ['secondaryLaunchPosition', '', typed(['rolling boulder trap'], field('launch2', point))],
    ['adjacentPitMask', '', typed(PITS, field('conjoined', int))],
    ['noteIndex', '', typed(['squeaky board'], field('tnote', int))],
    ['extensions', '', constant({})],
];
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
export const ENGRAVING = [
    ['id', '', { enc: engr => `engraving:${engr.engr_x}:${engr.engr_y}`, dec: () => {} }],
    ['position', '', coord('engr_x', 'engr_y')],
    ['type', 'engr_type', choice(['none', 'dust', 'engraving', 'burn', 'mark', 'blood', 'headstone'])],
    ['completionMove', 'engr_time', int64],
    ['actualText', 'text', text], ['rememberedText', 'remembered', text], ['pristineText', 'pristine', text],
    ['guardsObjects', 'guardobjects', flag], ['wipeproof', 'nowipeout', flag], ['read', 'eread', flag],
    ['revealed', 'erevealed', flag],
    ['extensions', '', constant({})],
];

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const timerAction = enumOf('timerAction'), TIMER_OBJECT = 3;
export const TIMER = [
    ['id', 'tid', { enc: tid => `timer:${tid}`, dec: w => Number(w.slice(6)) }],
    ['deadline', 'timeout', int64],
    ['kind', 'kind', enumOf('timerKind')],
    ['action', 'func_index', timerAction],
    ['target', '', {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.levelOfTimer(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (w, ctx, timer) => {
            const target = w.$ref && objectRef.dec(w, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: w.position[0] << 16 | w.position[1] };
        },
    }],
    ['extensions', '', constant({})],
];

/** 9.4 — the target's kind stands for LS_OBJECT / LS_MONSTER; the hero is monster 1. */
const LS_OBJECT = 1, LS_MONSTER = 2;
export const lightSource = {
    enc: (light, ctx) => {
        const hero = light.type === LS_MONSTER && light.id.a_monst === ctx.game.youmonst;
        const target = light.type === LS_OBJECT ? light.id.a_obj : light.id.a_monst;
        return {
            id: hero ? 'light:hero' : `light:${light.type === LS_OBJECT ? `object:${target.o_id}` : `monster:${target.m_id}`}`,
            target: hero ? null : (light.type === LS_OBJECT ? objectRef : monsterRef).enc(target, ctx),
            radius: light.range, heroAttached: hero, extensions: {},
        };
    },
    dec: (w, ctx) => {
        const isObject = w.target?.$ref.includes('/objects/');
        const target = w.heroAttached ? ctx.game.youmonst : (isObject ? objectRef : monsterRef).dec(w.target, ctx);
        return { type: isObject ? LS_OBJECT : LS_MONSTER, id: isObject ? { a_obj: target } : { a_monst: target },
            range: w.radius, flags: 0, x: 0, y: 0, next: null };
    },
};

/** 9.6 — a worm's segments from its tail to the helper segment under its head. */
export const wormSegments = {
    enc: tail => { const cells = []; for (let seg = tail; seg; seg = seg.nseg) cells.push([seg.wx, seg.wy]); return cells; },
    dec: w => w.map(([wx, wy]) => ({ wx, wy, nseg: null })).map((seg, i, all) => Object.assign(seg, { nseg: all[i + 1] ?? null })),
};

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
export const region = {
    enc: (reg, ctx) => ({
        kind: 'gas cloud',
        rectangles: reg.rects.map(rect => ({ lowX: rect.lx, highX: rect.hx, lowY: rect.ly, highY: rect.hy })),
        attachment: reg.attach_2_u ? { kind: 'hero' }
            : reg.attach_2_m ? { kind: 'monster', monster: monsterRef.enc(ctx.monsterById(reg.attach_2_m), ctx) } : { kind: 'none' },
        enterMessage: reg.enter_msg ?? null, leaveMessage: reg.leave_msg ?? null,
        expirationMove: reg.ttl === -1 ? null : int64.enc(ctx.lastActive + reg.ttl),
        heroInside: !!(reg.player_flags & REG_HERO_INSIDE), blamedOnHero: !(reg.player_flags & REG_NOT_HEROS),
        monstersInside: reg.monsters.slice(0, reg.n_monst).map(mid => `monster:${mid}`),
        visible: !!reg.visible, displaySymbol: reg.arg.a_int > 0 ? 'poison cloud' : 'cloud', damage: reg.arg.a_int,
        monsterRosterCapacity: ctx.current ? reg.max_monst : reg.n_monst, extensions: {},
    }),
    dec: (w, ctx) => {
        const rects = w.rectangles.map(rect => ({ lx: rect.lowX, hx: rect.highX, ly: rect.lowY, hy: rect.highY }));
        const bound = (pick, side) => pick(...rects.map(rect => rect[side]));
        const inside = w.monstersInside.map(id => Number(id.slice(8)));
        return {
            bounding_box: { lx: bound(Math.min, 'lx'), ly: bound(Math.min, 'ly'), hx: bound(Math.max, 'hx'), hy: bound(Math.max, 'hy') },
            rects, nrects: rects.length, attach_2_u: w.attachment.kind === 'hero',
            attach_2_m: w.attachment.monster ? Number(w.attachment.monster.$ref.split(':').pop()) : 0,
            enter_msg: w.enterMessage, leave_msg: w.leaveMessage,
            ttl: w.expirationMove === null ? -1 : Number(w.expirationMove) - ctx.lastActive,
            // region.c callback table: a gas cloud has only inside_gas_cloud (0) and expire_gas_cloud (1)
            expire_f: 1, can_enter_f: -1, enter_f: -1, can_leave_f: -1, leave_f: -1, inside_f: 0,
            player_flags: (w.heroInside && REG_HERO_INSIDE) | (!w.blamedOnHero && REG_NOT_HEROS),
            monsters: inside, n_monst: inside.length, max_monst: w.monsterRosterCapacity ?? inside.length,
            visible: w.visible, glyph: cmap_to_glyph(mapSymbol.dec(w.displaySymbol)), arg: { a_int: w.damage },
        };
    },
};

// ── 14 Presentation ────────────────────────────────────────────────────────
export const DISPLAY_OPTIONS = Object.entries({
    useColor: 'color', useInverse: 'use_inverse', customColors: 'customcolors', customSymbols: 'customsymbols',
    hitPointBar: 'hitpointbar', menuOverlay: 'menu_overlay', useMenuColor: 'menucolors', topScoresWindow: 'toptenwin',
}).map(([wire, name]) => [wire, '', option(name)]);
export const MAP_WINDOW = Object.entries({
    highlightPets: 'hilite_pet', highlightObjectPiles: 'hilite_pile', useLocationMenus: 'whatis_menu',
    skipSimilarTerrain: 'whatis_moveskip',
}).map(([wire, name]) => [wire, '', option(name)]);

/** 3.5 ExclusionZone: lregion types LR_DOWNSTAIR.. in C's order. */
const ZONE_TYPES = choice(['down stair', 'up stair', 'portal', 'branch', 'teleport', 'up teleport', 'down teleport', 'monster generation']);
export const EXCLUSION_ZONE = [['type', 'zonetype', ZONE_TYPES], ['rectangle', '', rectangle('lx', 'hx', 'ly', 'hy')]];
