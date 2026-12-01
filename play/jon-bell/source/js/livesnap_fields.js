// livesnap_fields.js — declarative Livesnap field tables (phase2/state/FIELDS.md).
//
// Design:
//   One declarative table per Livesnap record drives BOTH export (encode) and
//   import (decode) through js/livesnap_codecs.js.  js/livesnap.js supplies the
//   outer document structure (envelope, manifest, part ownership, entity chains,
//   and import rebuild steps).
//
//   - mapped(schemaDef, paths): derives scalar/enum codecs from livesnap.schema.json;
//     a [path, codec] tuple overrides a row with a custom codec.
//   - fields(codec, paths): expands a homogeneous group sharing one codec.
//   - Explicit [wireName, path, codec] arrays: used when decode order is significant
//     (e.g., MONSTER decodes `placement` before `MIGRATION`; OBJECT decodes `type`
//     and `placement` before `typeState`, `wornMask`, and `unmodeledState`).
//
// Table index by phase2/state/FIELDS.md section:
//   3.1  levelAddress                      8.2  terrainFlags, mapCell, MAP_DEFAULTS, glyph, drawnGlyph
//   3.3  attributes                        8.3  ROOM
//   3.4  properties                        9.1  TRAP, TRAP_SHELL
//   3.5  EXCLUSION_ZONE                    9.2  ENGRAVING
//   4.2  IDENTITY                          9.3  STAIRWAY
//   4.3  TIME                              9.4  lightSource
//   4.4  (RNG streams in livesnap.js)      9.5  TIMER
//   4.5  PLAYER                            9.6  wormSegments
//   4.6  GAMEPLAY_FLAGS                    9.7  region
//   5.1  HERO (+ spells, skills, ...)      9.8  cemetery, shopDamage
//   6.1  MONSTER (+ appearance, EXTRA)     9.9  HERO_TRACK
//   7.1  OBJECT / object (+ STATE_KINDS)   9.10 waterLevel
//   8.1  LEVEL_FLAGS                       11.1-11.4 DUNGEON..objectDirection
//                                          12.1-12.2 COMMAND_CONTEXT, HISTORY, GAME_LOG_ENTRY
//                                          14   DISPLAY_OPTIONS, MAP_WINDOW
import {
    encode, decode, members, fields, mapped, schema, schemaChoice, int, flag, bool, text, int64, same, constant, orNull, orAbsent, withDefault, listOf, record, coord, point,
    enumOf, choice, bitNames, monsterKey, artifactKey, moduleKey, species, terrain, mapSymbol, alignment, alignMask, gender, objectKey, objectSlot,
    levelId, dungeonName, historic, ref, chain, roomId, roomString, registry,
} from './livesnap_codecs.js';
import { DEAF, TIMEOUT, SYM_BOULDER } from './const.js';
import { DOSET_BOOLS } from './doset_data.js';
import { ext_types, ext_obj } from './ext_host.js';
import { def_oc_syms_chars } from './drawing.js';
import { depth, ledger_no } from './dungeon.js';
import { remembered_glyph_cell, displayed_glyph_descriptor, GLYPH_OBJ_OFF } from './display.js';
import { cmap_to_glyph } from './region.js';
import { align_shift_cache, permonstTemplate } from './makemon.js';
import { regcomp } from './posixregex.js';
import { bubbles_state } from './mkmaze.js';
import { key2txt, bind_key, bind_specialkey, spkeys_binds, parseautocomplete, reset_commands } from './cmd.js';
import { txt2key, store_status_hilite, CONDTESTS, cond_enabled_arr } from './options.js';
import { status_hilite_linestr_gather } from './botl.js';
import { load_symset, clear_symsetentry, init_primary_symbols, init_rogue_symbols, init_ov_primary_symbols, init_ov_rogue_symbols, LOADSYMS, SYM_OFFSETS } from './symbols.js';
import { clr2colorname, attr2attrname, color_attr_parse_str } from './coloratt.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import { cannibal_check_move } from './eat.js';
import { mtoss_annoy_move } from './mthrowu.js';
import { cleave_clockwise } from './uhitm.js';
import { wish_history_list } from './zap.js';
import { lua_version_known, get_lua_version } from './nhlua.js';
import { msgmv, set_msgmv } from './mon.js';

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
const PROPERTY = fields(int64, {
    intrinsic: 'intrinsic', extrinsic: 'extrinsic', blocked: 'blocked',
});
/** C's one HDeaf is two words in the port: u.uprops[DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => Object.fromEntries(registry.enums.property.map(({ key, cIndex }) => [key, record(PROPERTY).enc(
        cIndex === DEAF ? { ...u.uprops[DEAF], intrinsic: ((u.uprops[DEAF]?.intrinsic | u.HDeaf) & ~TIMEOUT)
            | Math.max((u.uprops[DEAF]?.intrinsic | 0) & TIMEOUT, (u.HDeaf | 0) & TIMEOUT) } : u.uprops[cIndex], ctx)])),
    dec: (w, ctx, g, u) => {
        for (const { key, cIndex } of registry.enums.property) u.uprops[cIndex] = record(PROPERTY, Object).dec(w[key], ctx);
        u.HDeaf = u.uprops[DEAF].intrinsic;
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
const TRAP_KINDS = schema.$defs.heroTrapState.properties.kind.enum;
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap | 0 }),
    dec: (w, ctx, g, u) => { u.utrap = w.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(w.kind), 0); },
};
const SICK_KINDS = [['food poisoning', 1], ['illness', 2]];
const sicknessKinds = {
    enc: v => SICK_KINDS.filter(([, bit]) => v & bit).map(([name]) => name),
    dec: w => SICK_KINDS.reduce((mask, [name, bit]) => mask | (w.includes(name) && bit), 0),
};
const HUNGER = schemaChoice('hungerState', 'category');
const objectRef = ref('object'), monsterRef = ref('monster');
const skill = enumOf('skill');

const EXPERIENCE = mapped('heroExperience', {
    currentLevel: 'ulevel', highestRecoverableLevel: 'ulevelmax',
    highestLevelEver: 'ulevelpeak', experiencePoints: 'uexp',
    scoreExperience: 'urexp', levelHpGains: 'uhpinc', levelEnergyGains: 'ueninc',
});
const HEALTH = fields(int, {
    current: 'uhp', maximum: 'uhpmax', peakMaximum: 'uhppeak',
});
const ENERGY = fields(int, {
    current: 'uen', maximum: 'uenmax', peakMaximum: 'uenpeak',
});
const ALIGNMENT = [
    ['type', 'ualign.type', alignment], ['record', 'ualign.record', int], ['abuse', 'ualign.abuse', int],
    ['baseCurrent', 'ualignbase.0', alignment], ['baseOriginal', 'ualignbase.1', alignment],
];
const COMBAT = fields(int, {
    toHit: 'uhitinc', damage: 'udaminc', armorClass: 'uac', spellProtection: 'uspellprot',
    spellProtectionRemaining: 'usptime', spellProtectionInterval: 'uspmtime',
});
const PRAYER = mapped('prayerState', {
    godAnger: 'ugangr', artifactGifts: 'ugifts', blessing: 'ublessed',
    blessingCooldown: 'ublesscnt', invulnerable: 'uinvulnerable', demigodTurns: 'udg_cnt',
}, bool);
const ROOMS = fields(roomString, {
    currentRooms: 'urooms', previousRooms: 'urooms0', enteredRooms: 'uentered', currentShops: 'ushops',
    previousShops: 'ushops0', enteredShops: 'ushops_entered', leftShops: 'ushops_left',
});
const EQUIPMENT = fields(objectRef, {
    primaryWeapon: 'uwep', secondaryWeapon: 'uswapwep', quiver: 'uquiver', armor: 'uarm', cloak: 'uarmc',
    helmet: 'uarmh', shield: 'uarms', gloves: 'uarmg', boots: 'uarmf', shirt: 'uarmu', amulet: 'uamul',
    leftRing: 'uleft', rightRing: 'uright', facewear: 'ublindf', skin: 'uskin',
});
const SKILL = fields(int, {
    current: 'skill', maximum: 'max_skill', advance: 'advance',
});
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
const CONDUCT = fields(int, {
    animalFood: 'unvegetarian', animalProduct: 'unvegan', food: 'food', gnostic: 'gnostic',
    weaponHits: 'weaphit', kills: 'killer', literate: 'literate', objectPolymorphs: 'polypiles',
    selfPolymorphs: 'polyselfs', wishes: 'wishes', artifactWishes: 'wisharti',
    historicElbereth: 'hf_reserved1', sokobanCheats: 'sokocheat', petsObtained: 'pets', reserved1: 'reserved1',
    reserved2: 'reserved2', reserved3: 'reserved3', reserved4: 'reserved4',
});
const ROLEPLAY = mapped('roleplayState', {
    blind: 'blind', nudist: 'nudist', deaf: 'deaf', pauper: 'pauper',
    rerollEnabled: 'reroll', bonesFilesLoaded: 'numbones', rerollsUsed: 'numrerolls',
}, bool);
const EVENTS = mapped('heroEventState', {
    minorOracle: 'minor_oracle', majorOracle: 'major_oracle', readTribute: 'read_tribute',
    questCalled: 'qcalled', questExpelled: 'qexpelled', questCompleted: 'qcompleted',
    castleTuneKnowledge: 'uheard_tune', openedCastleDrawbridge: 'uopened_dbridge',
    invoked: 'invoked', enteredGehennom: 'gehennom_entered',
    handOfElbereth: 'uhand_of_elbereth', demigod: 'udemigod',
    vibratingSquare: 'uvibrated', ascended: 'ascended', amuletWish: 'amulet_wish',
});
const POSSESSIONS = fields(flag, {
    amulet: 'amulet', bell: 'bell', book: 'book', candelabrum: 'menorah', questArtifact: 'questart',
});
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
    ['ball', 'u.uball', objectRef], ['chain', 'u.uchain', objectRef], ['feltMask', 'u.bc_felt', int],
    ['displayOrder', 'u.bc_order', { enc: order => BC_ORDERS[order | 0], dec: w => BC_ORDERS.findIndex(names => names[0] === w[0]) }],
    ['ballUnderlyingGlyph', 'u.bglyph', underGlyph], ['chainUnderlyingGlyph', 'u.cglyph', underGlyph],
];
/** A linked list (its head) as an array of `codec` records. */
function linked(codec, next = 'next') {
    return {
        enc: (head, ctx) => members(head, next).map(node => codec.enc(node, ctx)),
        dec: (w, ctx) => w.map(item => codec.dec(item, ctx)).reduceRight((rest, node) => Object.assign(node, { [next]: rest }), null),
    };
}
/**
 * Forward-reference holder for codecs defined later in this file that earlier
 * tables need: HERO (5.1) uses `appearance` (6.1) and `glyph` (8.2);
 * VAULT_GUARD (6.1) uses `terrainFlags` (8.2).
 */
const lazy = {};

/** 5.1 — `owner` is the game: most rows read game.u, a few its neighbours. */
export const HERO = mapped('hero', {
    position: ['u', coord('ux', 'uy')],
    previousPosition: ['u', coord('ux0', 'uy0')],
    direction: ['u', record([['dx', 'dx', int], ['dy', 'dy', int], ['dz', 'dz', int]])],
    travelTarget: ['', {
        enc: g => g.context.travel ? [g.u.tx | 0, g.u.ty | 0] : null,
        dec: (w, ctx, g) => { if (w) [g.u.tx, g.u.ty] = w; },
    }],
    level: ['u.uz', levelId],
    previousLevel: ['u.uz0', levelId],
    destinationLevel: ['', {
        enc: g => g.u.utotype ? levelId.enc(g.u.utolev) : null,
        dec: (w, ctx, g) => { g.u.utolev = levelId.dec(w); },
    }],
    destinationType: ['u.utotype', levelTransition],
    cameFromLevel: ['u.ucamefrom', levelId],
    moved: 'u.umoved',
    corridorTurnBias: 'u.last_str_turn',
    movementPoints: 'u.umovement',
    experience: ['u', record(EXPERIENCE)],
    health: ['u', record(HEALTH)],
    energy: ['u', record(ENERGY)],
    polymorph: ['', record(POLYMORPH)],
    attributes: ['u', attributes],
    properties: ['u', properties],
    visionRanges: ['u', record([['night', 'nv_range', int], ['xray', 'xray_range', int],
        ['unblindTelepathy', 'unblind_telepat_range', int]])],
    hunger: ['u', record([['nutrition', 'uhunger', int], ['category', 'uhs', HUNGER]])],
    alignment: ['u', record(ALIGNMENT)],
    luck: ['u', record([['base', 'uluck', int], ['carriedBonus', 'moreluck', int]])],
    combatBonuses: ['u', record(COMBAT)],
    prayer: ['u', record(PRAYER)],
    rooms: ['u', record(ROOMS)],
    trap: ['u', heroTrap],
    swallowing: ['u', record([['active', 'uswallow', flag], ['swallowedTurns', 'uswldtim', int],
        ['stuckTo', 'ustuck', monsterRef]])],
    riding: ['u', record([['steed', 'usteed', monsterRef], ['gallopTurns', 'ugallop', int],
        ['totalRidingTurns', 'urideturns', int64]])],
    punishment: ['', record(PUNISHMENT)],
    equipment: ['u', record([...EQUIPMENT, ['showBashingReminder', '', {
        enc: (u, ctx) => !!ctx.game.unweapon, dec: (w, ctx) => { ctx.game.unweapon = w; },
    }]])],
    inventory: ['invent', chain('object', 'nobj')],
    skills: ['u', record(SKILLS)],
    spells: ['spl_book', spells],
    conduct: ['u.uconduct', record(CONDUCT)],
    roleplay: ['u.uroleplay', record(ROLEPLAY)],
    events: ['u.uevent', record(EVENTS)],
    possessions: ['u.uhave', record(POSSESSIONS)],
    achievements: ['u.uachieved', achievements],
    mortality: 'u.umortality',
    graveAriseSpecies: ['u.ugrave_arise', species],
    moneyAtStart: 'u.umoney0',
    vaultTurns: 'u.uinvault',
    sleepStartMove: 'u.usleep',
    lycanthropeSpecies: ['u.ulycn', species],
    sicknessKinds: ['u.usick_type', sicknessKinds],
    confuseMonsterCharges: 'u.umconf',
    creamBlindnessTurns: 'u.ucreamed',
    inWater: 'u.uinwater',
    canSenseUnsafeFood: 'u.uedibility',
    lastCleansedMove: 'u.ucleansed',
    buried: 'u.uburied',
    undetected: 'u.uundetected',
    handedness: ['u.uhandedness', enumOf('handedness', [1, 0])],
});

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
export const PLAYER = mapped('playerIdentity', {
    name: 'plname',
    role: 'flags.initrole',
    race: 'flags.initrace',
    gender: ['flags.female', gender],
    initialGender: ['flags.initgend', gender],
    alignment: ['u.ualignbase.1', alignment],
    characterCode: 'pl_character',
    preferredPet: ['preferred_pet', { enc: v => PET_LETTERS.enc(v) ?? null, dec: PET_LETTERS.dec }],
    dogName: 'flags.dogname',
    catName: 'flags.catname',
    horseName: 'flags.horsename',
    fruitName: 'pl_fruit',
    gameSeed: ['currentSeed', int64],
});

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
const DISCLOSE = schemaChoice('disclosurePolicy', 'inventory',
    ['-', '+', 'y', 'n', '#', '?']);
/** flags.end_disclose: one character each for C's disclosure_options "iavgco"; 'none' is all '-'. */
const DISCLOSURES = Object.keys(schema.$defs.disclosurePolicy.properties);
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
const KEY_LAYOUTS = schema.$defs.gameplayFlags.properties.directionKeyLayout.enum;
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

/** The four rule lists of an options file, each in the order the game tests it (newest rule first). */
const AUTOPICKUP_EXCEPTION = [['pattern', 'pattern', text], ['action', 'grab', choice(['never pick up', 'always pick up'], [false, true])]];
const emptyAsNull = codec => ({ enc: codec.enc, dec: (w, ctx) => w.length ? codec.dec(w, ctx) : null });
const MESSAGE_ACTIONS = choice(['show', 'hide', 'stop for acknowledgement', 'suppress repeats'], ['show', 'hide', 'stop', 'norep']);
const messageRule = {
    enc: rule => ({ pattern: rule.pattern, action: MESSAGE_ACTIONS.enc(rule.type) }),
    dec: w => ({ type: MESSAGE_ACTIONS.dec(w.action), regex: regcomp(w.pattern), pattern: w.pattern }),
};
/** BIND lines: non-default bindings and unbound default keys (cmd.c:2257), by key. */
const commandBindings = {
    enc: g => {
        const list = members(g.Cmd.cmdbinds), keys = new Set(list.map(b => b.key));
        return [
            ...list.filter(b => b.userbind && b.cmd && b.cmd.key !== b.key)
                .map(b => [b.key, b.cmd.name + (b.cmd.flags & 0x4000 ? `(${b.param})` : '')]),
            ...EXTCMDLIST.filter(ec => ec.key && !keys.has(ec.key)).map(ec => [ec.key, 'nothing']),
            ...spkeys_binds.filter(b => b.name && g.Cmd.spkeys[b.nhkf] !== b.key)
                .map(b => [g.Cmd.spkeys[b.nhkf], b.name]),
        ].sort((a, b) => a[0] - b[0]).map(([key, command]) => ({ key: key2txt(key), command }));
    },
    dec: w => {
        // derivations.json: rebuild command table from ruleset defaults + directionKeyLayout + restOnSpace first
        reset_commands(true);
        reset_commands(false);
        for (const { key, command } of w)
            if (!bind_specialkey(txt2key(key), command)) bind_key(txt2key(key), command, true);
    },
};
/** AUTOCOMPLETE lines: the extended commands whose autocompletion is not the default (cmd.js parseautocomplete). */
const AUTOCOMPLETE = 0x0002, AUTOCOMP_ADJ = 0x2000;
const commandAutocompletions = {
    enc: () => EXTCMDLIST.filter(command => command.flags & AUTOCOMP_ADJ)
        .map(command => ({ command: command.name, enabled: !!(command.flags & AUTOCOMPLETE) })),
    dec: w => { for (const { command, enabled } of w) parseautocomplete(command, enabled); },
};

export const GAMEPLAY_FLAGS = [
    ...BOOLEAN_OPTIONS,
    ['beginner', 'flags.beginner', bool],
    ['debugMode', 'flags.debug', bool],
    ['exploreMode', 'flags.explore', bool],
    ['timedDelay', 'flags.nap', bool],
    ['pickupDropped', '', { enc: g => !option('dropped_nopick').enc(g), dec: (w, ctx, g) => option('dropped_nopick').dec(!w, ctx, g) }],
    ['showOwnScores', 'flags.end_own', bool],
    ['showScore', 'flags.showscore', bool],
    ['fruitCreated', 'flags.made_fruit', bool],
    ['popupDialogs', 'iflags.wc_popup_dialog', bool],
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
    ['menuInvertBehavior', 'iflags.menuinvertmode', schemaChoice('gameplayFlags', 'menuInvertBehavior')],
    ['previousMessageDisplay', 'iflags.prevmsg_window', schemaChoice('gameplayFlags', 'previousMessageDisplay', [...'scfr'])],
    ['autopickupExceptions', 'apelist', emptyAsNull(listOf(record(AUTOPICKUP_EXCEPTION, Object)))],
    ['messageRules', 'msgtypes', listOf(messageRule)],
    ['commandBindings', '', commandBindings], ['commandAutocompletions', '', commandAutocompletions],
];

// ── 3.1 LevelAddress ───────────────────────────────────────────────────────
/** A d_level as {levelId, dungeon, depth, ledger}; null when it was never set. */
export const levelAddress = {
    enc: (v, ctx) => v?.dlevel ? {
        levelId: levelId.enc(v), dungeon: dungeonName(v.dnum), depth: depth(v), ledger: ledger_no(v),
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
const STATUSES = fields(flag, {
    female: 'female', invisible: 'minvis', invisibilityBlocked: 'invis_blkd',
    intrinsicallyInvisible: 'perminvis', cancelled: 'mcan', buried: 'mburied', undetected: 'mundetected',
    canSee: 'mcansee', revived: 'mrevived', cloned: 'mcloned', vengeful: 'mavenge', fleeing: 'mflee',
    sleeping: 'msleeping', stunned: 'mstun', canMove: 'mcanmove', confused: 'mconf', peaceful: 'mpeaceful',
    trapped: 'mtrapped', leashed: 'mleashed', shopkeeper: 'isshk', minion: 'isminion', vaultGuard: 'isgd',
    priest: 'ispriest', wizard: 'iswiz', temporarilyLit: 'mtemplit', everSeen: 'meverseen',
    currentlySpotted: 'mspotted', wandExperienced: 'mwandexp', generatedWithLevel: 'mgenmklev',
});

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
    ['following', 'following', bool], ['surcharge', 'surcharge', bool], ['dismissKops', 'dismiss_kops', bool],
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
/** TerrainFlagState (9.8): a terrain and its five flag bits set aside in two fields of the owner, to be put back later. */
function savedTerrain(typ, flags) {
    return {
        enc: owner => Object.fromEntries(Object.entries(lazy.terrainFlags.enc(owner[typ], owner[flags]))
            .filter(([, value]) => value !== null && value !== false)),
        dec: (w, ctx, owner) => { owner[typ] = terrain.dec(w.terrain); owner[flags] = lazy.terrainFlags.dec(w); },
    };
}
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = record([['position', '', coord('fx', 'fy')], ['state', '', savedTerrain('ftyp', 'flags')]], Object);
/** mextra.h FCSIZ: ROWNO + COLNO fake-corridor slots. */
const FCSIZ = 101;
const VAULT_GUARD = [
    parent, ['restoreCursor', 'fcbeg', int], ['constructedLength', 'fcend', int], ['vaultRoom', 'vroom', roomId(0)],
    ['goal', '', coord('gdx', 'gdy')], ['previousPosition', '', coord('ogx', 'ogy')], ['homeLevel', 'gdlevel', levelId],
    ['warningCount', 'warncnt', int], ['dropGoldDemandCount', 'dropgoldcnt', int], ['released', 'gddone', flag],
    ['witnessFlags', 'witness', int64],
    ['fakeCorridor', '', {
        enc: egd => (egd.fakecorr ?? []).slice(0, egd.fcend | 0).map(fakeCorridorCell.enc),
        dec: (w, ctx, egd) => { egd.fakecorr = Array.from({ length: FCSIZ }, (_, i) => w[i] ? fakeCorridorCell.dec(w[i], ctx) : { fx: 0, fy: 0, ftyp: 0, flags: 0 }); },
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
const speed = enumOf('monsterSpeed', [1, 0, 2]);
const I_SPECIAL = 0x20000000, MIGR_LEFTOVERS = 8192, MSTATE_TYPED = 0x1fe, MTSZ = 4;

/**
 * 6.1 Monster — row order is significant on decode: `placement`, `transitState`,
 * and `unmodeledState` populate `mon.mstate` first so `whenInTransit()` knows
 * whether `track`, `believedHeroPosition`, `MIGRATION`, and `wormState` read the
 * migrating layout (mux/muy/mtrack) or the on-level layout.
 */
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
const speRange = (min, max) => ({ enc: v => v >= min && v <= max ? v : min, dec: int.dec });
const speChoice = (codec, fallback) => ({ enc: v => codec.enc(v) ?? fallback, dec: codec.dec });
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
    'candy wrapper': [['wrapper', 'spe', speChoice(enumOf('candyWrapper'), 'Apollo')]],
    'towel': [['wetness', 'spe', speRange(0, 7)]],
    'candelabrum': [['attachedCandles', 'spe', speRange(0, 7)]],
    'magic lamp': [['djinniPresent', 'spe', speIs(1)]],
    'special container': [['specialContents', 'spe', speChoice(choice(['ordinary', "Schrodinger's cat", 'royal coffers']), 'ordinary')]],
    'leash': [['leashedMonster', 'corpsenm', {
        enc: (mid, ctx) => mid > 0 ? monsterRef.enc(ctx.monsterById(mid), ctx) : null,
        dec: w => w ? Number(w.$ref.slice(w.$ref.lastIndexOf(':') + 1)) : 0,
    }]],
    'potion origin': [['fromSink', 'corpsenm', { enc: v => v === 1, dec: w => Number(w) }]],
    'spellbook study': [['studyCount', 'usecount', int]],
    'novel': [['novelIndex', 'corpsenm', int], ['studyCount', 'usecount', int]],
    'scare monster scroll': [['pickupState', 'spe', speChoice(choice(['untouched', 'picked up']), 'untouched')]],
    'mail scroll': [['provenance', 'spe', speChoice(choice(['normal', 'bones or wish', 'written']), 'normal')]],
    'venom': [['createdByHero', 'spe', speIs(1)]],
    'light origin': [['transformedFromSpecialLight', 'spe', { enc: spe => spe !== 1, dec: w => w ? 0 : 1 }]],
    'stack variant': [['stackVariant', 'spe', speRange(0, 7)]],
};
/** The registry entry of an object's otyp (a module type's is its `like` type's). */
const objectType = obj => registry.enums.object.find(entry => entry.cIndex === obj.otyp);
/** An object's type: its otyp, or the module type it names in mod_id (4.1.1). */
const objectTypeKey = {
    enc: obj => moduleKey(ext_obj(obj)) ?? objectKey.enc(obj.otyp),
    dec: (w, ctx, obj) => {
        const type = Object.values(ext_types.objects).find(candidate => moduleKey(candidate) === w);
        obj.otyp = type ? type.like : objectKey.dec(w);
        if (type) obj.mod_id = type.id;
    },
};
const typeState = {
    enc: (obj, ctx) => {
        const { stateKind } = objectType(obj);
        return stateKind === 'tin' ? tin.enc(obj) : encode(STATE_KINDS[stateKind], obj, ctx);
    },
    dec: (w, ctx, obj) => {
        const { stateKind } = objectType(obj);
        if (!(obj.where === OBJ_MIGRATING && (obj.owornmask & MIGR_TO_SPECIES)))
            obj.corpsenm = obj.globby ? monsterKey.dec(objectKey.enc(obj.otyp).slice(8))
                : obj.otyp === objectKey.dec('boulder') ? 0 : -1;
        if (stateKind === 'tin') tin.dec(w, ctx, obj);
        else decode(STATE_KINDS[stateKind], obj, w, ctx);
    },
};
/**
 * spe, usecount and corpsenm values the typed fields of this type cannot carry.
 * Round-trips `typeState` into a throwaway object to detect any leftover values
 * (plus condition bits whose type declares meaning 'none') that must travel verbatim.
 */
const UNMODELED = ['spe', 'usecount', 'corpsenm'];
const unmodeled = {
    enc: (obj, ctx) => {
        if (obj.where === OBJ_MIGRATING && obj.owornmask & MIGR_TO_SPECIES) return {};
        const wire = typeState.enc(obj, ctx), back = { otyp: obj.otyp, usecount: 0 };
        typeState.dec(wire, ctx, back);
        const meaning = objectType(obj).conditionSemantics;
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
        const meaning = objectType(obj).conditionSemantics;
        return {
            primaryDamage: obj.oeroded | 0, secondaryDamage: obj.oeroded2 | 0, damageProof: !!obj.oerodeproof,
            rechargeCount: obj.recharged | 0, onIce: meaning.recharge === 'on ice' && !!obj.recharged,
            locked: !!obj.olocked && meaning.broken === 'broken lock',
            broken: !!obj.obroken && meaning.broken !== 'none',
            hazardActive: !!obj.otrapped && meaning.hazard !== 'none',
        };
    },
    dec: (w, ctx, obj) => Object.assign(obj, {
        oeroded: w.primaryDamage, oeroded2: w.secondaryDamage, oerodeproof: +w.damageProof,
        recharged: w.rechargeCount, olocked: w.locked, obroken: +w.broken, otrapped: +w.hazardActive,
    }),
};
const lossReason = enumOf('objectLossReason', [0, 5, 4, 3, 6, 2, 7, 1]);
const OBJECT_EXTRA = [
    ['givenName', 'oextra.oname', orAbsent(text)],
    ['attachedMonster', 'oextra.omonst', {
        enc: (mon, ctx) => mon ? encode(MONSTER, mon, ctx) : null,
        dec: (w, ctx) => {
            if (!w) return undefined;
            const mon = decode(MONSTER, { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null }, w, ctx);
            mon.data = permonstTemplate(mon.mnum);
            return mon;
        },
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
const OBJECT_FLAGS = fields(flag, {
    knownExact: 'known', knownDescription: 'dknown', knownBuc: 'bknown', knownErosionProof: 'rknown',
    knownContents: 'cknown', knownLock: 'lknown', knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge',
    lit: 'lamplit', greased: 'greased', globby: 'globby', pickedUpPreviously: 'pickup_prev',
    ghostly: 'ghostly',
});
const SADDLE = objectKey.dec('saddle');
const onMap = obj => obj.where === OBJ_FLOOR || obj.where === OBJ_BURIED;

/**
 * 7.1 Object — row order is significant on decode:
 *   - `type` sets `obj.otyp` (and `mod_id`) before `typeState` and `unmodeledState`.
 *   - `placement` sets `obj.where` (and migration `owornmask`) before `wornMask`
 *     (`??=` preserves migration bits decoded by `placement`).
 *   - The anonymous row decodes flattened type-conditioned fields (`STATE_KINDS`)
 *     from `ctx.wire` before `unmodeledState` applies any raw overrides on top.
 */
export const OBJECT = [
    ['id', '', { enc: obj => `object:${obj.o_id}`, dec: (w, ctx, obj) => { obj.o_id = Number(w.slice(7)); } }],
    ['type', '', objectTypeKey],
    ['placement', '', placement],
    ['position', '', {
        enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null,
        dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; },
    }],
    ['quantity', 'quan', int64],
    ['weight', 'owt', int],
    ['inventoryLetter', 'invlet', { enc: v => v ? String.fromCharCode(v) : '', dec: w => w.charCodeAt(0) || 0 }],
    ['artifact', 'oartifact', orNull(artifactKey)],
    ['age', 'age', int64],
    ['wornMask', '', {
        enc: obj => int64.enc(obj.where === OBJ_MIGRATING ? 0 : obj.owornmask),
        dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); },
    }],
    ['propertiesMask', '', constant('0')],
    ['nutritionRemaining', 'oeaten', int],
    ['timersAttached', 'timed', int],
    ['condition', '', condition],
    ['blessed', 'blessed', bool], ['cursed', 'cursed', bool],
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
const masked = codec => ({ enc: v => codec.enc(v) ?? null, dec: w => w === null ? 0 : codec.dec(w) });
const WALL_BITS = [['wallNonDiggable', 8, bool], ['wallNonPassable', 16, bool]];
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
    'tree': [['treeLooted', 1, bool], ['treeSwarmReleased', 2, bool], ...WALL_BITS],
    'secret door': [['wallMode', 7, same], ['doorState', 8, masked(choice(['locked'], [8]))], ['doorTrapped', 16, bool]],
    'door': [['doorState', 15, doorState], ['doorTrapped', 16, bool]],
    'drawbridge up': [['drawbridgeDirection', 3, masked(enumOf('drawbridgeDirection'))],
        ['drawbridgeSubstrate', 0x1c, masked(enumOf('drawbridgeSubstrate'))]],
    'altar': [['altarAlignment', 7, masked(alignMask)], ['altarShrine', 8, bool], ['altarSanctum', 16, bool]],
    'sink': [['sinkLootedPudding', 1, bool], ['sinkLootedDishwasher', 2, bool], ['sinkLootedRing', 4, bool]],
    'fountain': [['fountainLooted', 1, bool], ['fountainWarned', 2, bool]],
    'ladder': [['ladderDirection', 3, masked(enumOf('ladderDirection'))]],
    'ice': [['iceOrigin', 0x18, masked(enumOf('iceOrigin'))]],
    'throne': [['throneLooted', 1, bool]],
    'grave': [['graveEmpty', 1, bool]],
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const { key } of registry.enums.terrain) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
export const terrainFlags = {
    enc: (typ, flags) => {
        const key = terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        const named = rows.reduce((mask, [, bits, codec]) => codec.enc(flags & bits) == null ? mask : mask | bits, 0);
        return {
            terrain: key, terrainTransitionResidue: flags & 31 & ~named,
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
const SHARED_ROOMS = masked(enumOf('roomMembershipSearch'));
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
        roomno: w.room ? Number(w.room.slice(5)) + 3 : SHARED_ROOMS.dec(w.roomMembershipSearch ?? null),
        edge: !!w.roomEdge,
    }),
};
/** MapColumns defaults, for cells and for leaving out constant columns. */
export const MAP_DEFAULTS = Object.fromEntries(Object.entries(schema.$defs.mapColumns.properties)
    .map(([field, column]) => [field, column['x-livesnap-columnDefault']]));

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = terrain.dec('corridor'), S_ENGROOM = 21, S_ENGRCORR = 24;
const FIRST_WALL = 1, LAST_WALL = 11, S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
const trapKey = enumOf('trap');
/**
 * display.h altar_colors: the port remembers an altar glyph by its colour, red for an unaligned altar, bright
 * magenta for a high altar (written null) and one gray for the three alignments, which the square itself tells apart.
 */
const CLR_RED = 1, CLR_GRAY = 7, CLR_BRIGHT_MAGENTA = 13, AM_MASK = 7;
const altarGlyphAlignment = (color, loc) => color === CLR_RED ? 'unaligned' : color === CLR_BRIGHT_MAGENTA ? null
    : alignMask.enc(loc?.flags & AM_MASK);
const STATUE = objectKey.dec('statue'), CORPSE = objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
const objectDetail = glyph => glyph.mod_id ? { kind: 'object', object: `mod:${glyph.mod_id}` }
    : glyph.otyp === STATUE && glyph.corpsenm != null
    ? { kind: 'statue', species: monsterKey.enc(glyph.corpsenm), gender: sex(glyph.female) }
    : glyph.otyp === CORPSE ? { kind: 'corpse', species: monsterKey.enc(glyph.corpsenm) }
    : glyph.otyp < FIRST_OBJECT ? { kind: 'object class', objectClass: objectType(glyph).class }
    : objectKey.toKey.has(glyph.otyp) ? { kind: 'object', object: objectKey.enc(glyph.otyp) }
    : { kind: 'appearance', appearance: objectSlot.enc(glyph.otyp) };
export const glyph = {
    enc: (desc, ctx) => {
        if (desc?.nothing) return { kind: 'nothing' };
        // a descriptor that names a map symbol and no class is terrain (display.js _remembered_glyph_cell)
        switch (desc?.cls ?? (Number.isInteger(desc?.cmap) ? 'cmap' : undefined)) {
        case 'engr': return { kind: 'terrain', symbol: mapSymbol.enc(ctx.loc.typ === CORR ? S_ENGRCORR : S_ENGROOM) };
        case 'cmap': {
            const cmap = desc.cmap >= 0 ? desc.cmap : (ctx.loc?.typ === 25 ? 19 : 0);
            if (cmap >= FIRST_TRAP && cmap <= LAST_TRAP) return { kind: 'trap', trap: trapKey.enc(cmap - FIRST_TRAP + 1) };
            return {
                kind: 'terrain', symbol: mapSymbol.enc(cmap),
                wallSet: cmap >= FIRST_WALL && cmap <= LAST_WALL ? ctx.wallSet : null,
                altarAlignment: cmap === S_ALTAR ? altarGlyphAlignment(desc.color, ctx.loc) : null,
            };
        }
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
                ...cmap === S_ALTAR && { color: w.altarAlignment === 'unaligned' ? CLR_RED : w.altarAlignment ? CLR_GRAY : CLR_BRIGHT_MAGENTA } });
        }
        case 'trap': return remembered_glyph_cell({ cls: 'trap', ttyp: trapKey.dec(w.trap) });
        case 'object': {
            const { detail } = w;
            const modObj = detail.object && Object.values(ext_types.objects).find(t => moduleKey(t) === detail.object);
            const otyp = modObj ? modObj.like : detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? registry.enums.object.find(entry => entry.class === detail.objectClass && entry.cIndex < FIRST_OBJECT).cIndex
                : objectSlot.dec(detail.object ?? detail.appearance);
            return remembered_glyph_cell({ cls: 'obj', otyp, objpile: w.pileTop, female: detail.gender === 'female',
                ...otyp === STATUE && detail.kind === 'object' && { glyph: GLYPH_OBJ_OFF + otyp },
                ...modObj && { mod_id: modObj.id }, ...detail.species && { corpsenm: monsterKey.dec(detail.species) } });
        }
        case 'monster': return { cls: 'mon', pm: monsterKey.dec(w.species), female: w.gender === 'female', kind: w.presentation };
        case 'invisible monster': return remembered_glyph_cell({ cls: 'invis' });
        case 'warning': return { cls: 'warning', level: w.level };
        case 'nothing': return { cls: 'cmap', nothing: true, ch: ' ', color: 8, decgfx: false };
        default: return undefined;
        }
    },
};
const WALL_NAMES = [, 'vwall', 'hwall', 'tlcorn', 'trcorn', 'blcorn', 'brcorn', 'crwall', 'tuwall', 'tdwall', 'tlwall', 'trwall'];
lazy.glyph = glyph;
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnDescriptor = (desc, ctx) => desc?.cls === 'swallow'
    ? { kind: 'swallow', species: monsterKey.enc(desc.pm), symbol: mapSymbol.enc(desc.swallowSymbol) }
    : glyph.enc(desc, ctx);
export const drawnGlyph = (loc, ctx) => drawnDescriptor(displayed_glyph_descriptor(loc), ctx);

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
export const LEVEL_FLAGS = [
    ['fountainCount', 'nfountains', int], ['sinkCount', 'nsinks', int],
    ...fields(bool, {
        hasShop: 'has_shop', hasVault: 'has_vault', hasZoo: 'has_zoo', hasCourt: 'has_court', hasMorgue: 'has_morgue',
        hasBeehive: 'has_beehive', hasBarracks: 'has_barracks', hasTemple: 'has_temple', hasSwamp: 'has_swamp',
        noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap', heroMemory: 'hero_memory',
        shortSightedMonsters: 'shortsighted', graveyard: 'graveyard', sokobanRules: 'sokoban_rules',
        maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', arboreal: 'arboreal', hasTown: 'has_town',
        wizardBones: 'wizard_bones', corridorMaze: 'corrmaze', randomMonsterGeneration: 'rndmongen',
        deathDrops: 'deathdrops', noAutoSearch: 'noautosearch', fumaroles: 'fumaroles', stormy: 'stormy',
    }),
    ['temperature', 'temperature', int], ['stasisUntilMove', 'stasis_until', int64],
];
const rectangle = (lx, hx, ly, hy) => record([['lowX', lx, int], ['highX', hx, int], ['lowY', ly, int], ['highY', hy, int]]);
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
export const arrivalDestination = record([['area', '', rectangle('lx', 'hx', 'ly', 'hy')],
    ['exclusionArea', '', rectangle('nlx', 'nhx', 'nly', 'nhy')]]);
const roomType = enumOf('roomType');
export const ROOM = mapped('room', {
    bounds: ['', rectangle('lx', 'hx', 'ly', 'hy')],
    type: ['rtype', roomType], originalType: ['orig_rtype', roomType],
    lit: 'rlit',
    // mkroom.h needfill: FILL_NONE 0, FILL_NORMAL 1, FILL_LVFLAGS 2
    needsFilling: 'needfill',
    fillingMode: ['needfill', { enc: v => v === 2 ? 'level flags only' : undefined, dec: (w, ctx, room) => w ? 2 : Number(room.needfill) }],
    needsJoining: ['needjoining', bool],
    firstDoorIndex: 'fdoor', doorCount: 'doorct',
    irregular: ['irregular', bool],
    roomNumberIndex: ['', { enc: room => room.madeAs ?? room.roomnoidx, dec: (w, ctx, room) => { room.madeAs = w; } }],
    subrooms: ['sbrooms', listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (w, ctx) => ctx.room(w) })],
    resident: ['resident', monsterRef],
});
export const STAIRWAY = [
    ['id', '', { enc: stair => `stair:${stair.sx}:${stair.sy}`, dec: () => {} }],
    ['position', '', coord('sx', 'sy')],
    ['up', 'up', flag], ['ladder', 'isladder', flag],
    ['destinationLevel', 'tolev', levelId], ['traversedByHero', 'u_traversed', flag],
];
export const HERO_TRACK = [
    ['capacity', 'utrack.length', int], ['count', 'utcnt', int], ['nextIndex', 'utpnt', int],
    ['slots', 'utrack', listOf(point)],
];

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonKey = { enc: dungeonName, dec: (w, ctx) => ctx.game.dungeons.findIndex((dungeon, dnum) => dungeonName(dnum) === w) };
const bonesKey = { enc: code => code ? String.fromCharCode(code) : '', dec: w => w.charCodeAt(0) || 0 };
const DUNGEON_FLAGS = fields(bool, {
    hellish: 'flags.hellish', mazeLike: 'flags.maze_like', rogueLike: 'flags.rogue_like',
    unconnected: 'flags.unconnected',
});
export const DUNGEON = [
    ['displayName', '', { enc: (dungeon, ctx) => dungeonName(ctx.game.dungeons.indexOf(dungeon)), dec: () => {} }], ['prototype', 'proto', text], ['bonesKey', 'boneid', bonesKey],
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
    ['flags', '', record([['town', 'flags.town', bool], ...DUNGEON_FLAGS])],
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
    ...fields(int, { fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone', graves: 'ngrave',
        trees: 'ntree', water: 'water', lava: 'lava', ice: 'ice', shops: 'nshop', temples: 'ntemple',
    }),
    ['altarAlignment', 'msalign', orNull(choice([null, 'chaotic', 'neutral', 'lawful']))],
    ['shopType', 'shoptype', orNull(shopType)],
];
const LEVEL_MEMORY_FLAGS = fields(flag, {
    notReachable: 'unreachable', forgotten: 'forgot', knownBones: 'knownbones', oracle: 'oracle',
    sokobanSolved: 'sokosolved', bigRoom: 'bigroom', castle: 'castle', castleTuneKnown: 'castletune',
    valley: 'valley', sanctum: 'msanctum', ludios: 'ludios', rogueLevel: 'roguelevel',
    questSummons: 'quest_summons', questing: 'questing', vibratingSquare: 'vibrating_square',
});
/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
const CEMETERY_ENTRY = [
    ['who', 'who', text], ['deathReason', 'how', text], ['deathDatetime', 'when', text],
    ['position', '', coord('frpx', 'frpy')], ['known', 'bonesknown', bool],
];
export const cemetery = linked(record(CEMETERY_ENTRY, Object));
export const shopDamage = linked(record([['createdMove', 'when', int64], ['repairCost', 'cost', int64],
    ['position', 'place', point], ['originalTerrain', '', savedTerrain('typ', 'flags')]], Object));
export const LEVEL_MEMORY = [
    ['level', 'lev', levelId],
    ['features', 'feat', record(LEVEL_FEATURES)],
    ['flags', 'flags', record(LEVEL_MEMORY_FLAGS)],
    ['customName', 'custom', orAbsent(text)],
    ['knownBranch', 'br.id', orAbsent(historic('branch'))],
    ['finalRestingPlaces', 'final_resting_place', cemetery],
    ['rooms', 'msrooms', {
        enc: rooms => Object.entries(rooms ?? {}).flatMap(([slot, room]) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: w => w.reduce((rooms, { room, seen, untended }) => { rooms[Number(room.slice(5))] = { seen, untended }; return rooms; }, []),
    }],
];
/** The prices quoted for a type so far (shk.js record_price_quote); never quoted is C's reversed pair, written null. */
const UNQUOTED = { oc_sell_minseen: Infinity, oc_sell_maxseen: 0, oc_buy_minseen: Infinity, oc_buy_maxseen: 0 };
const priceBound = (side, end) => ({
    enc: quoted => quoted?.[`oc_${side}_minseen`] <= quoted?.[`oc_${side}_maxseen`] ? int64.enc(quoted[`oc_${side}_${end}seen`]) : null,
    dec: (w, ctx, row, quoted) => ({ ...UNQUOTED, ...quoted, ...w !== null && { [`oc_${side}_${end}seen`]: Number(w) } }),
});
export const OBJECT_KNOWLEDGE = [
    ['nameKnown', '_oc_name_known', flag], ['encountered', '_oc_encountered', flag],
    ['userName', '_oc_uname', orAbsent(text)],
    ['sellPriceMinimumSeen', '_oc_price_seen', priceBound('sell', 'min')], ['sellPriceMaximumSeen', '_oc_price_seen', priceBound('sell', 'max')],
    ['buyPriceMinimumSeen', '_oc_price_seen', priceBound('buy', 'min')], ['buyPriceMaximumSeen', '_oc_price_seen', priceBound('buy', 'max')],
];

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
export const QUEST = [
    ...fields(bool, {
        firstHomeReached: 'first_start', metLeader: 'met_leader', leaderAngry: 'pissed_off', questAssigned: 'got_quest',
        leaderKilled: 'killed_leader', firstLocateReached: 'first_locate', metIntermediary: 'met_intermed',
        finalQuestAssigned: 'got_final', metNemesis: 'met_nemesis', nemesisKilled: 'killed_nemesis',
        fightingNemesis: 'in_battle', cheatingDetected: 'cheater', touchedArtifact: 'touched_artifact',
        offeredArtifact: 'offered_artifact', receivedThanks: 'got_thanks', leaderDead: 'leader_is_dead',
    }),
    ['readinessRejections', 'not_ready', int], ['goalVisits', 'made_goal', int],
    ['leaderGender', 'ldrgend', gender], ['nemesisGender', 'nemgend', gender], ['deityGender', 'godgend', gender],
    ['leader', 'leader_m_id', historic('monster')],
];
export const ARTIFACT = fields(flag, {
    exists: 'exists', found: 'found', gift: 'gift', wish: 'wish', named: 'named', viaDip: 'viadip',
    levelDefined: 'lvldef', bones: 'bones', randomlyGenerated: 'rndm',
});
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
const DIRECTIONS = registry.enums.objectDirection.map(entry => entry.key);
export const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
export const objectDirection = { enc: (dir, zaps) => zaps ? ZAP_DIRECTIONS[dir] : dir ? DIRECTIONS[dir + 4] : 'none' };

// ── 12.1 CommandContextState ───────────────────────────────────────────────
const alignmentCache = g => align_shift_cache()[0] === g.moves ? align_shift_cache() : [0, null];
const DIGGING = mapped('diggingContext', {
    effort: 'effort', level: ['level', { enc: lev => lev?.dlevel > 0 ? levelId.enc(lev) : null, dec: levelId.dec }],
    position: ['pos', point], lastDigMove: 'lastdigtime',
    down: 'down', chewing: 'chew', warned: 'warned', quiet: 'quiet',
});
const MEAL = mapped('mealContext', {
    object: ['piece', objectRef], usedTurns: 'usedtime', requiredTurns: 'reqtime',
    nutritionPerTurnCode: 'nmod', couldChoke: 'canchoke', fullWarningGiven: 'fullwarn',
    eating: 'eating', resetAtTurnEnd: 'doreset',
});
const ENGRAVING_TYPE = schemaChoice('engravingContext', 'type');
const ENGRAVING_CONTEXT = [
    ['text', 'text', text], ['nextCharacterIndex', 'nextc', { enc: v => typeof v === 'number' ? v : 0, dec: w => w }],
    ['stylus', 'stylus', objectRef], ['type', 'type', ENGRAVING_TYPE], ['position', 'pos', point], ['actionCount', 'actionct', int],
];
const TAKEOFF = mapped('takeoffContext', {
    remainingMask: 'mask', currentMask: 'what', remainingDelay: 'delay',
    cancelledPuttingOn: 'cancelled_don', verb: 'disrobing',
});
const traits = bitNames('migrationTrait');
const WARNING_TARGET = [['objectTraits', 'obj', traits], ['polymorphedTraits', 'polyd', traits],
    ['species', '', { enc: w => w.species ? monsterKey.enc(w.speciesidx) : null, dec: (w, ctx, warn) => {
        warn.speciesidx = species.dec(w); warn.species = w ? permonstTemplate(warn.speciesidx) : null;
    } }]];
const historicObject = historic('object');
const prizeType = (oidField, otypField, modField) => ({
    enc: a => !a?.[oidField] ? null : modField && a[modField] ? `mod:${a[modField]}` : orNull(objectKey).enc(a[otypField]),
    dec: (w, ctx, a) => {
        if (!w) { a[otypField] = 0; if (modField) delete a[modField]; return; }
        const type = modField && Object.values(ext_types.objects).find(t => moduleKey(t) === w);
        a[otypField] = type ? type.like : objectKey.dec(w);
        if (modField) a[modField] = type?.id;
    },
});
const ACHIEVEMENT_TRACKING = [
    ['minesPrize', 'mines_prize_oid', historicObject], ['sokobanPrize', 'soko_prize_oid', historicObject],
    ['castlePrize', 'castle_prize_old', historicObject],
    ['minesPrizeType', '', prizeType('mines_prize_oid', 'mines_prize_otyp')],
    ['sokobanPrizeType', '', prizeType('soko_prize_oid', 'soko_prize_otyp', 'soko_prize_mod')],
    ['castlePrizeType', '', prizeType('castle_prize_old', 'castle_prize_otyp')],
    ['minetownReached', '', {
        enc: (a, ctx) => !!(a?.minetn_reached || ctx.game.svc?.context?.achieveo?.minetn_reached),
        dec: (w, ctx, a) => {
            a.minetn_reached = (((ctx.game.svc ??= {}).context ??= {}).achieveo ??= {}).minetn_reached = !!w;
        },
    }],
];
const NOVEL = [
    ['object', 'id', historicObject], ['passageCount', 'count', int],
    ['passageIndices', '', { enc: novel => (novel.pasg ?? []).slice(0, novel.count | 0), dec: (w, ctx, novel) => { novel.pasg = w; } }],
];
/** lock.c xlock; picktyp is the unlocking tool's object type, or for #force 0 (a blunt weapon) or 1 (a blade). */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: xlock.usedtime | 0, successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: xlock.picktyp > 1 ? { kind: 'picking', tool: objectKey.enc(xlock.picktyp) }
            : { kind: 'forcing', force: xlock.picktyp ? 'blade' : 'blunt' },
        box: objectRef.enc(xlock.box, ctx), door: xlock.door ? point.enc(xlock.door) : null,
    },
    dec: (w, ctx) => w && {
        usedtime: w.usedTurns, chance: w.successChance, magic_key: w.magicKey,
        picktyp: w.method.tool ? objectKey.dec(w.method.tool) : Number(w.method.force === 'blade'),
        box: objectRef.dec(w.box ?? (w.target?.kind === 'box' ? w.target.object : null), ctx),
        door: (w.door ?? (w.target?.kind === 'door' ? w.target.position : null))
            && point.dec(w.door ?? w.target.position),
    },
};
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
const NUM_TIPS = 4;
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: w => Array.from({ length: NUM_TIPS }, (_, tip) => !!(Number(w) & 1 << tip)),
};
const RUN_MODE = enumOf('commandRunMode');
/** 12.1 — `owner` is the game; most rows read game.context. */
export const COMMAND_CONTEXT = mapped('commandContextState', {
    wizardCount: 'context.no_of_wizards', runMode: ['context.run', RUN_MODE],
    startingPet: ['context.startingpet_mid', historic('monster')],
    startingPetSpecies: ['context.startingpet_typ', species],
    currentFruit: ['svc.context.current_fruit', historic('fruit')],
    mysteriousForceCounter: 'context.mysteryforce', randomizedEscapeIntroducer: 'context.rndencode',
    warningLevel: 'context.warnlevel', nextAttributeCheckMove: ['context.next_attrib_check', withDefault(int64, 600)],
    nextClairvoyanceMove: 'context.seer_turn', lastSnickersneeMove: 'svc.context.snickersnee_turn',
    lastStethoscopeMove: 'context.stethoscope_seq', makeObjectTrapWarningCount: 'mkot_trap_warn_count',
    travel: 'context.travel', firstTravelStep: 'context.travel1',
    forceFight: 'context.forcefight', suppressPickup: 'context.nopick',
    madeAmulet: ['', {
        enc: g => !!(g.svc?.context?.made_amulet || g.context?.made_amulet),
        dec: (w, ctx, g) => { g.context.made_amulet = ((g.svc ??= {}).context ??= {}).made_amulet = !!w; },
    }],
    monstersMoving: ['context.mon_moving', bool],
    heroMovesThisCycle: ['', constant(true)], movementInProgress: 'context.mv',
    objectBypassesPresent: ['', {
        enc: g => !!(g.context?.bypasses || g.svc?.context?.bypasses),
        dec: (w, ctx, g) => { g.context.bypasses = ((g.svc ??= {}).context ??= {}).bypasses = Number(w); },
    }],
    doorOpenedThisMonsterTurn: ['context.door_opened', bool],
    resumeWish: 'context.resume_wish',
    tipsShown: ['context.tips', tipsShown], jingle: 'context.jingle',
    digging: ['context.digging', record(DIGGING)],
    lockAttempt: ['xlock', lockAttempt],
    tin: ['context.tin', record([['object', 'tin', objectRef], ['usedTurns', 'usedtime', int], ['requiredTurns', 'reqtime', int]])],
    spellbook: ['context.spbook', record([['object', 'book', objectRef], ['remainingDelay', 'delay', int]])],
    takeoff: ['context.takeoff', record(TAKEOFF)],
    meal: ['context.victual', record(MEAL)],
    engraving: ['context.engraving', record(ENGRAVING_CONTEXT)],
    warningTarget: ['context.warntype', record(WARNING_TARGET)],
    polearm: ['svc.context.polearm', record([['lastTarget', 'hitmon', monsterRef]])],
    splitObjects: ['context.objsplit', record([['parent', 'parent_oid', historicObject], ['child', 'child_oid', historicObject]])],
    tribute: ['context.tribute', record([['enabled', 'enabled', bool], ['bookStocked', 'bookstock', flag], ['deathNoticed', 'Deathnotice', flag]])],
    novel: ['context.novel', record(NOVEL)],
    achievementTracking: ['context.achieveo', record(ACHIEVEMENT_TRACKING)],
    lifeLists: ['context.lifelist', record([['seenUpClose', 'total_seen_upclose', int64], ['photographed', 'total_photographed', int64]])],
    repeatCommand: ['gc.command_queue.1', linked(repeatEntry)],
    lastPushedBoulder: ['_bldrpush_oid', historicObject], lastBoulderPushMessageMove: '_bldrpushtime',
    lastMonsterCombatNoiseMove: 'noisetime', lastMonsterCombatNoiseWasFar: 'far_noise',
    lastWarningWailMove: 'wailmsg', lastShopkeeperFollowMessageMove: 'followmsg',
    lastHitPosition: ['', {
        enc: g => point.enc(g.gb?.bhitpos ?? g.bhitpos),
        dec: (w, ctx, g) => { g.bhitpos = (g.gb ??= {}).bhitpos = point.dec(w); },
    }],
    lastMonsterCorpseDestroyed: 'gd.disintegested',
    savedMealHungerCategory: ['', {
        enc: g => g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null,
        dec: (w, ctx, g) => { g._saved_hs = w !== null; g._save_hs = w === null ? 0 : HUNGER.dec(w); },
    }],
    lastShopkeeperPickComplaintMove: '_pickmovetime',
    deferredDecorPending: 'gd.decor_fumble_override',
    // makemon.c align_shift()'s cache is read only on the move it was made: on any other it is written neutral
    monsterAlignmentCacheMove: ['', { enc: g => int64.enc(alignmentCache(g)[0]), dec: () => {} }],
    monsterAlignmentCacheSpecialLevel: ['', { enc: g => levelId.enc(alignmentCache(g)[1]?.dlevel), dec: () => {} }],
    lastReportedBurden: 'u._oldcap',
    inventoryLetterCursor: '_lastinvnr',
    rememberedTravelTarget: ['iflags.travelcc', { enc: cc => cc && cc.x > 0 ? point.enc(cc) : null, dec: w => w ? point.dec(w) : { x: 0, y: 0 } }],
    unsafeWaitWarningCount: 'gd.did_nothing_flag', unsafeSearchWarningCount: 'ga.already_found_flag',
});

// ── 12.2 HistoryState ──────────────────────────────────────────────────────
/** A C function-static the port keeps in a module, through that module's accessor. */
const held = (accessor, codec) => ({ enc: (g, ctx) => codec.enc(accessor(), ctx), dec: (w, ctx) => { accessor(codec.dec(w, ctx)); } });
/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
export const HISTORY = mapped('historyState', {
    lastMessageKind: ['iflags.last_msg', schemaChoice('historyState', 'lastMessageKind')],
    lastHidingMonster: ['l.last_hider', historic('monster')],
    whatDoesIntroShown: '_whatdoes_once',
    versionInformationInitialized: ['', { enc: lua_version_known, dec: w => { if (w) get_lua_version(); } }],
    simpleOptionsHelpEnabled: 'simple_options_help',
    warningArtifactVisibleMonsterCount: 'warn_obj_cnt',
    autoSelectHintWithoutConfirmationCount: 'ga.A_first_hint',
    autoSelectHintWithConfirmationCount: 'ga.A_second_hint',
    returningWeaponMessageCooldownMove: ['', held(mtoss_annoy_move, int64)],
    elementalSiegeMessageCooldownMove: ['', { enc: () => int64.enc(msgmv), dec: w => set_msgmv(Number(w)) }],
    nextCleaverSweepDirection: ['', held(cleave_clockwise, choice(['counterclockwise', 'clockwise'], [false, true]))],
    pendingDelayedShapeChange: ['mvl_change', choice(['none', 'polymorph', 'lycanthropy'])],
    lastCannibalismCheckMove: ['', held(cannibal_check_move, int64)],
    lastMentionedDecor: ['iflags.prev_decor', terrain],
    wishHistory: ['', held(wish_history_list, same)],
}, bool);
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
        enc: trap => { const d = trap.teledest?.x >= 0 ? trap.teledest : trap.launch; return d?.x >= 0 ? point.enc(d) : undefined; },
        dec: (w, ctx, trap) => { trap.launch = trap.teledest = point.dec(w); },
    })],
    ['launchPosition', '', typed(['rolling boulder trap'], field('launch', point))],
    ['secondaryLaunchPosition', '', typed(['rolling boulder trap'], field('launch2', point))],
    ['adjacentPitMask', '', typed(PITS, field('conjoined', int))],
    ['noteIndex', '', typed(['squeaky board'], field('tnote', int))],
];
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
const hiddenPrefix = (field, hidden) => ({
    enc: engr => engr[hidden] > 0 ? ' '.repeat(engr[hidden]) + engr[field] : undefined,
    dec: (w, ctx, engr) => { engr[hidden] = w === undefined ? 0 : w.length - engr[field].length; },
});
export const ENGRAVING = mapped('engraving', {
    id: ['', { enc: engr => `engraving:${engr.engr_x}:${engr.engr_y}`, dec: () => {} }],
    position: ['', coord('engr_x', 'engr_y')],
    type: ['engr_type', ENGRAVING_TYPE],
    completionMove: 'engr_time',
    actualText: 'text', rememberedText: 'remembered', pristineText: 'pristine',
    guardsObjects: 'guardobjects', wipeproof: 'nowipeout', read: 'eread',
    revealed: 'erevealed',
    // wiping hides leading blanks of the stored text (engr.off of them) until a level save re-exposes them
    recoverableText: ['', hiddenPrefix('text', 'off')], recoverableRememberedText: ['', hiddenPrefix('remembered', 'remembered_off')],
});
/** 9.10 WaterLevelState: the Plane of Water's bubbles or the Plane of Air's clouds (mkmaze.js bubbles_state). */
export const waterLevel = {
    enc: (water, saved = null) => {
        const { bounds: [xmin, ymin, xmax, ymax], bubbles, hero } = saved
            ? { bounds: [saved.xmin, saved.ymin, saved.xmax, saved.ymax], bubbles: saved.records, hero: -1 }
            : bubbles_state(), id = i => `bubble:${i + 1}`;
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds: { lowX: xmin + 1, highX: xmax - 1, lowY: ymin + 1, highY: ymax - 1 },
            // bm is C's bitmap: width, height, then one row of bits per line
            bubbles: Object.fromEntries(bubbles.map((b, i) => [id(i), { id: id(i), origin: [b.x, b.y], velocity: { dx: b.dx, dy: b.dy },
                width: b.bm[0], height: b.bm[1], rows: b.bm.slice(2, 2 + b.bm[1]) }])),
            order: bubbles.map((b, i) => id(i)), heroSteeringBubble: hero < 0 ? null : id(hero),
        };
    },
    toSnapshot: ({ bounds, bubbles, order }) => ({
        xmin: bounds.lowX - 1, ymin: bounds.lowY - 1, xmax: bounds.highX + 1, ymax: bounds.highY + 1,
        records: order.map(id => bubbles[id]).map(b => ({ x: b.origin[0], y: b.origin[1], ...b.velocity, bm: [b.width, b.height, ...b.rows] })),
    }),
    dec: ({ bounds, bubbles, order, heroSteeringBubble }) => bubbles_state({
        bounds: [bounds.lowX - 1, bounds.lowY - 1, bounds.highX + 1, bounds.highY + 1],
        bubbles: order.map(id => bubbles[id]).map(b => ({ x: b.origin[0], y: b.origin[1], ...b.velocity, bm: [b.width, b.height, ...b.rows] })),
        hero: order.indexOf(heroSteeringBubble),
    }),
};

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const timerAction = enumOf('timerAction'), TIMER_OBJECT = 3;
export const TIMER = mapped('timer', {
    id: ['tid', { enc: tid => `timer:${tid}`, dec: w => Number(w.slice(6)) }],
    deadline: 'timeout',
    kind: 'kind',
    action: ['func_index', timerAction],
    target: ['', {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.levelOfTimer(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (w, ctx, timer) => {
            const target = w.$ref && objectRef.dec(w, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: w.position[0] << 16 | w.position[1] };
        },
    }],
});

/** 9.4 — the target's kind stands for LS_OBJECT / LS_MONSTER; the hero is monster 1. */
const LS_OBJECT = 1, LS_MONSTER = 2;
export const lightSource = {
    enc: (light, ctx) => {
        const hero = light.type === LS_MONSTER && light.id.a_monst === ctx.game.youmonst;
        const target = light.type === LS_OBJECT ? light.id.a_obj : light.id.a_monst;
        return {
            id: hero ? 'light:hero' : `light:${light.type === LS_OBJECT ? `object:${target.o_id}` : `monster:${target.m_id}`}`,
            target: hero ? null : (light.type === LS_OBJECT ? objectRef : monsterRef).enc(target, ctx),
            radius: light.range, heroAttached: hero,
        };
    },
    dec: (w, ctx) => {
        const isObject = w.target?.$ref.includes('/objects/');
        const target = w.heroAttached ? ctx.game.youmonst : (isObject ? objectRef : monsterRef).dec(w.target, ctx);
        return { type: isObject ? LS_OBJECT : LS_MONSTER, id: { a_obj: target, a_monst: target },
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
        monstersInside: (reg.monsters ?? []).slice(0, reg.n_monst).map(mid => `monster:${mid}`),
        visible: !!reg.visible, displaySymbol: reg.arg.a_int > 0 ? 'poison cloud' : 'cloud', damage: reg.arg.a_int,
        monsterRosterCapacity: ctx.current ? reg.max_monst : reg.n_monst,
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
const symbolSet = slot => ({
    enc: g => g.gs.symset[slot].name ?? null,
    dec: (name, ctx, g) => {
        if ((g.gs.symset[slot].name ?? null) === name) return;
        if (name) load_symset(name, slot);
        else { clear_symsetentry(slot, true); (slot ? init_rogue_symbols : init_primary_symbols)(); }
    },
});
const BOULDER_IDX = SYM_OFFSETS.X + SYM_BOULDER;
const SYM_BY_IDX = new Map(LOADSYMS.filter(sp => sp.range !== 1).map(sp => [sp.idx, sp.name]));
const SYM_BY_NAME = new Map(LOADSYMS.filter(sp => sp.range !== 1).map(sp => [sp.name, sp.idx]));
const symbolOverrides = (field, init) => ({
    enc: g => {
        const ov = g.go?.[field] ?? [], b = g.go?.ov_primary_syms?.[BOULDER_IDX] || 96;
        const out = [];
        for (const [idx, symbol] of SYM_BY_IDX) {
            if (idx === BOULDER_IDX) {
                if (field === 'ov_rogue_syms' && (ov[idx] || 96) !== b) out.push({ symbol, codePoint: ov[idx] || 96 });
            } else if (ov[idx]) out.push({ symbol, codePoint: ov[idx] });
        }
        return out;
    },
    dec: (w, ctx, g) => {
        const b = g.go?.[field]?.[BOULDER_IDX] || 0;
        init();
        if (b) g.go[field][BOULDER_IDX] = b;
        for (const { symbol, codePoint } of w) {
            const idx = SYM_BY_NAME.get(symbol);
            if (idx === undefined) throw new Error(`livesnap: unknown symbol override ${symbol}`);
            g.go[field][idx] = codePoint;
        }
    },
});
const DEF_WARN = [48, 49, 50, 51, 52, 53];
const presentationChoice = (field, values) => schemaChoice('displayOptionsPresentation', field, values);
const attribute = field => presentationChoice(field, [0, 1, 2, 3, 4, 5, 7]);
export const DISPLAY_OPTIONS = [
    ['primarySymbolSet', '', symbolSet(0)], ['rogueSymbolSet', '', symbolSet(1)],
    ['boulderCodePoint', '', {
        enc: g => g.go?.ov_primary_syms?.[BOULDER_IDX] || 96,
        dec: (w, ctx, g) => {
            init_ov_primary_symbols(); init_ov_rogue_symbols();
            if (w !== 96) g.go.ov_primary_syms[BOULDER_IDX] = g.go.ov_rogue_syms[BOULDER_IDX] = w;
        },
    }],
    ['primarySymbolOverrides', '', symbolOverrides('ov_primary_syms', init_ov_primary_symbols)],
    ['rogueSymbolOverrides', '', symbolOverrides('ov_rogue_syms', init_ov_rogue_symbols)],
    ['warningCodePoints', '', {
        enc: g => (g.gw?.warnsyms ?? DEF_WARN).slice(0, 6),
        dec: (w, ctx, g) => { (g.gw ??= {}).warnsyms = w.slice(); },
    }],
    ['persistentInventoryMode', 'iflags.perminv_mode', presentationChoice('persistentInventoryMode', [0, 1, 2, 5, 6, 8])],
    ['menuHeadingColor', 'iflags.menu_headings.color', presentationChoice('menuHeadingColor', [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 8])],
    ['menuHeadingAttribute', 'iflags.menu_headings.attr', attribute('menuHeadingAttribute')],
    ['menuObjectSymbols', 'iflags.menuobjsyms', presentationChoice('menuObjectSymbols')],
    ['menuColorRules', '', {
        enc: g => (g.menu_colorings ?? []).toReversed().map(r => ({
            pattern: r.origstr ?? r.match.source,
            colorSpec: r.color === 8 && r.attr ? attr2attrname(r.attr)
                : clr2colorname(r.color) + (r.attr ? `&${attr2attrname(r.attr)}` : ''),
        })),
        dec: (w, ctx, g) => {
            g.menu_colorings = w.length ? w.toReversed().map(({ pattern, colorSpec }) => {
                const ca = {};
                if (!color_attr_parse_str(ca, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                return { match: regcomp(pattern), color: ca.color, attr: ca.attr, origstr: pattern };
            }) : null;
        },
    }],
    ['statusConditionSort', 'condmenu_sortorder', presentationChoice('statusConditionSort')],
    ['statusConditions', '', {
        enc: () => CONDTESTS.filter((row, i) => cond_enabled_arr()[i]).map(row => row[0]),
        dec: (keys, ctx, g) => { g._condEnabled = CONDTESTS.map(row => keys.includes(row[0])); },
    }],
    ['statusLines', 'iflags.wc2_statuslines', schemaChoice('displayOptionsPresentation', 'statusLines', [2, 3])],
    ['statusHighlightTurns', 'iflags.hilite_delta', int],
    ['statusHighlightRules', '', {
        enc: () => status_hilite_linestr_gather().map(line => line.str),
        dec: (rules, ctx, game) => {
            game.status_field_hilites = [];
            game.status_condition_hilites = [];
            for (const rule of rules) store_status_hilite(rule);
        },
    }],
    ...Object.entries({
    useColor: 'color', useInverse: 'use_inverse', customColors: 'customcolors', customSymbols: 'customsymbols',
    persistentInventory: 'perm_invent', hitPointBar: 'hitpointbar', menuOverlay: 'menu_overlay', useMenuColor: 'menucolors', topScoresWindow: 'toptenwin',
    }).map(([wire, name]) => [wire, '', option(name)]),
];
const COORD_DISPLAY = schemaChoice('mapWindowPresentation', 'coordinateDisplay', [...'nmcfs']);
export const MAP_WINDOW = [
    ['coordinateDisplay', 'iflags.getpos_coords', { enc: v => COORD_DISPLAY.enc(v || 'n'), dec: COORD_DISPLAY.dec }],
    ['locationFilter', 'iflags.getloc_filter', schemaChoice('mapWindowPresentation', 'locationFilter')],
    ['petHighlightAttribute', 'iflags.wc2_petattr', schemaChoice('mapWindowPresentation', 'petHighlightAttribute', [0, 1, 2, 3, 4, 5, 7])],
    ...Object.entries({
    highlightPets: 'hilite_pet', highlightObjectPiles: 'hilite_pile', useLocationMenus: 'whatis_menu',
    skipSimilarTerrain: 'whatis_moveskip',
    }).map(([wire, name]) => [wire, '', option(name)]),
];

/** 3.5 ExclusionZone: lregion types LR_DOWNSTAIR.. in C's order. */
const ZONE_TYPES = schemaChoice('exclusionZone', 'type');
export const EXCLUSION_ZONE = [['type', 'zonetype', ZONE_TYPES], ['rectangle', '', rectangle('lx', 'hx', 'ly', 'hy')]];
