// livesnap_fields.js — declarative Livesnap field tables (phase2/state/FIELDS.md).
//
// Design:
//   One declarative table per Livesnap record drives BOTH export (encode) and
//   import (decode) through js/livesnap_codecs.js.  js/livesnap.js supplies the
//   outer document structure (envelope, manifest, part ownership, entity chains,
//   and import rebuild steps).
//
//   - mapped(schemaDef, paths, opts) (subsumed the older `fields()` helper): derives
//     scalar/enum/ref/id/choice codecs via schemaCodec() and nested subrecord `$defs` from
//     livesnap.schema.json; `[path, codec|values]` or a bare codec overrides a row; `opts.auto`
//     ('same'|'snake'|'lower'|fn) expands unlisted schema keys; `opts.prefix` prepends to
//     plain paths (leading '.' = root).
//   - `const lazy = {}` breaks declaration-order forward-ref cycles between sections:
//     HERO.polymorph -> `lazy.appearance` (6.1), `underGlyph` (HERO.punishment) -> `lazy.glyph` (8.2),
//     and VAULT_GUARD `savedTerrain` -> `lazy.terrainFlags` (8.2).
//   - Explicit key order in mapped() is preserved when decode order is significant
//     (e.g., MONSTER decodes `placement` before `MIGRATION`; OBJECT decodes `type`,
//     `placement`, and `globby` before `objectTypeConditionedFields`, `wornMask`, and `unmodeledState`).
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
    encode, decode, members, mapped, schema, schemaChoice, snakeCase, mapEntries,
    int, flag, bool, text, charCode, nativeText, int64, same, constant, orNull, orAbsent, withDefault, listOf, record,
    coord, point, bitFlags, countedList, dualSync, enumOf, choice, bitNames, monsterKey, moduleKey,
    species, terrain, mapSymbol, alignMask, objectKey, objectSlot,
    levelId, dungeonName, prefixed, coordId, historic, objectRef, monsterRef, linkList, linked, objChain, roomId, registry,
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

const defs = schema.$defs;
const extObjectByKey = key => Object.values(ext_types.objects).find(type => moduleKey(type) === key);
export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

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
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap | 0 }),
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
const lazy = {};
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

// ── 4.2-4.5 identity, time, player ─────────────────────────────────────────
// Note: `identity.gameId` is added by js/livesnap.js `globalDocument()` from `ctx.gameId`
// (`game._livesnapGameId ?? 'game:'+seed+':'+datetime`) and restored from `manifest.gameId`.
export const IDENTITY = mapped('identityState', {
    nextEntity: 'context.ident', nextTimer: ['svt.timer_id', withDefault(int64, 1)],
    nextLightSource: 'context.ident',
    nextDungeonBranch: ['context.branch_id', { enc: (v, ctx, g) => String(v ?? g._dungeon_branches.length), dec: int64.dec }],
    heroSequence: 'hero_seq',
});
export const TIME = mapped('timeState', {
    // The host's turn sequence is not the authoritative NetHack move counter.
    moves: 'moves', turnSequence: ['moves', { enc: int64.enc, dec: () => undefined }], elapsedSimulationSeconds: constant('0'),
    birthDatetime: ['u.ubirthday', { enc: s => new Date(s * 1000).toISOString().replace('.000', ''), dec: w => Date.parse(w) / 1000 }],
    realTimeSeconds: 'urealtime.realtime',
});
const PREFERRED_PET_LETTERS = choice([null, 'little dog', 'kitten', 'pony'], [undefined, 'd', 'c', 'h']);
export const PLAYER = mapped('playerIdentity', {
    name: ['plname', nativeText], role: 'flags.initrole', race: 'flags.initrace',
    gender: 'flags.female', initialGender: 'flags.initgend', alignment: 'u.ualignbase.1',
    characterCode: 'pl_character',
    preferredPet: ['preferred_pet', { enc: v => PREFERRED_PET_LETTERS.enc(v) ?? null, dec: PREFERRED_PET_LETTERS.dec }],
    dogName: ['flags.dogname', nativeText], catName: ['flags.catname', nativeText],
    horseName: ['flags.horsename', nativeText], fruitName: ['pl_fruit', nativeText], gameSeed: ['currentSeed', int64],
});

// ── 4.6 GameplayFlags ──────────────────────────────────────────────────────
/** A boolean option, read from where the options table says it is stored. */
const optionRows = new Map(DOSET_BOOLS.map(row => [row.name, row]));
const option = name => {
    const { box, fld, init } = optionRows.get(name);
    return { enc: g => !!(g[box]?.[fld] ?? init), dec: (w, ctx, g) => { (g[box] ??= {})[fld] = w; } };
};
/** Match a schema boolean wire name to a DOSET_BOOLS option via snake_case, lowercase, or common prefix/suffix rules. */
const autoOption = (wire, node) => {
    if (node.type !== 'boolean') return null;
    const match = [snakeCase(wire), wire.toLowerCase(),
        wire.replace(/(?:Command)?Enabled$/, '').toLowerCase(), wire.replace(/^use|^show/, '').toLowerCase()]
        .find(name => optionRows.has(name));
    return match ? option(match) : null;
};
const RENAMED_OPTIONS = mapEntries(Object.entries({
    confirmTameAttack: 'confirm', ignoreInterrupts: 'ignintr', insuranceCheckpoint: 'checkpoint',
    constantInventoryLetters: 'fixinv', pickup: 'autopickup', pushOldWeapon: 'pushweapon',
    goldUsesUnknownClass: 'goldX', showExperience: 'showexp', showVersion: 'showvers', silentBell: 'silent',
    sortInventory: 'sortpack', sparkleEffects: 'sparkle', standoutMore: 'standout', verboseCombat: 'verbose',
    showHeroAsRace: 'showrace', commandAssistance: 'cmdassist', accessibleMessages: 'accessiblemsg',
    combineMetaEscape: 'altmeta', eightBitInput: 'eight_bit_tty', extendedCommandMenu: 'extmenu',
    inventorySelectionMenus: 'force_invmenu', locationCommandMenu: 'herecmd_menu', queryMenus: 'query_menu',
    showDamageMessages: 'showdamage', showPriceQuotes: 'price_quotes', announceMonsterSpots: 'spot_monsters',
    announceMonsterMovement: 'mon_movement', announceMapChanges: 'mention_map',
}), ([wire, name]) => [wire, option(name)]);

const objectClass = enumOf('objectClass');
const DISCLOSE = schemaChoice('disclosurePolicy', 'inventory', ['-', '+', 'y', 'n', '#', '?']);
/** flags.end_disclose: one character each for C's disclosure_options "iavgco"; 'none' is all '-'. */
const DISCLOSURES = Object.keys(defs.disclosurePolicy.properties);
const disclosurePolicy = {
    enc: p => mapEntries(DISCLOSURES, (wire, i) => [wire, DISCLOSE.enc(p === 'none' ? '-' : p?.[i] ?? 'n')]),
    dec: w => DISCLOSURES.map(wire => DISCLOSE.dec(w[wire])).join(''),
};
/** flags.suppress_alert packs (major << 24) | (minor << 16) | (patch << 8). */
const suppressAlert = {
    enc: v => v ? `${v >>> 24}.${(v >> 16) & 0xff}.${(v >> 8) & 0xff}` : '',
    dec: w => w ? w.split('.').reduce((packed, part, i) => packed | (part << (24 - 8 * i)), 0) : 0,
};
const KEY_LAYOUTS = defs.gameplayFlags.properties.directionKeyLayout.enum;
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
const AUTOPICKUP_EXCEPTION = mapped('autopickupException', {
    pattern: {
        enc: ape => nativeText.enc(ape.pattern),
        dec: (w, ctx, ape) => { ape.pattern = nativeText.dec(w); ape.regex = compilePortableGnuErePattern(ape.pattern, ctx); },
    },
    action: ['grab', [true, false]],
}, 'same');
const emptyAsNull = codec => ({ enc: codec.enc, dec: (w, ctx) => w.length ? codec.dec(w, ctx) : null });
const MESSAGE_ACTIONS = schemaChoice('messageRule', 'action', ['show', 'hide', 'stop', 'norep']);
// Linux reference records (no `tty.v1` presentation extension: `ctx.referenceGnuErePatterns =
// !presentation?.extensions?.[TTY_EXTENSION]` set in js/livesnap.js `importRecord()`) may contain
// GNU ERE syntax absent from the ordinary BSD rc parser; `regcomp(p, ctx.referenceGnuErePatterns)` enables glibc mode.
const compilePortableGnuErePattern = (p, ctx) => {
    try { return regcomp(p, ctx.referenceGnuErePatterns); }
    catch { try { return new RegExp(p.replace(/^([+*?])/, '\\$1')); } catch { return { test: () => false }; } }
};
const messageRule = {
    enc: rule => ({ pattern: nativeText.enc(rule.pattern), action: MESSAGE_ACTIONS.enc(rule.type) }),
    dec: (w, ctx) => { const p = nativeText.dec(w.pattern); return { type: MESSAGE_ACTIONS.dec(w.action), regex: compilePortableGnuErePattern(p, ctx), pattern: p }; },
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
    dec: (w, ctx, g) => {
        // derivations.json: rebuild command table cleanly from ruleset defaults + directionKeyLayout + restOnSpace first
        g.Cmd.cmdbinds = null;
        delete g._command_binding_statics;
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

// 4.6 GameplayFlags — helper codecs defined above:
//   - `option(name)` (`autoOption` + `RENAMED_OPTIONS`): looks up `{ box, fld, init }` in `optionRows`
//     (from `DOSET_BOOLS`) to read/write `game[box][fld]`; `pickupDropped` inverts `dropped_nopick`,
//     `lootLetterStyle` maps `option('lootabc')` to `'a/b/c'` vs `'object/inventory/both'`.
//     29 boolean options match schema wire names automatically.
//   - `disclosurePolicy`: 6-char `flags.end_disclose` ('none' -> all '-') via `DISCLOSE` ('-','+','y','n','#','?').
//   - `suppressAlert`: packs/unpacks `(major << 24) | (minor << 16) | (patch << 8)` <-> 'major.minor.patch'.
//   - `directionKeyLayout`: `KEY_LAYOUTS` index `num_pad ? 2 + num_pad_mode : num_pad_mode`
//     (decode sets `iflags.num_pad = at >= 2`, `iflags.num_pad_mode = at >= 2 ? at - 2 : at`).
//   - `autopickupExceptions` (`emptyAsNull` + `AUTOPICKUP_EXCEPTION`: `pattern`, `grab` <-> never/always pick up);
//     `messageRules` (`messageRule`: `MESSAGE_ACTIONS` show/hide/stop/norep + `compilePortableGnuErePattern(p, ctx)` ->
//     `regcomp(p, ctx.referenceGnuErePatterns)` for GNU ERE support on reference saves).
//   - `commandBindings`: exports non-default `Cmd.cmdbinds` userbinds (incl. `flags & 0x4000` params), unbound
//     `EXTCMDLIST` defaults as `'nothing'`, and changed `spkeys_binds` sorted by `key2txt`;
//     decode calls `reset_commands(true); reset_commands(false)` then `bind_specialkey`/`bind_key`.
//   - `commandAutocompletions`: `EXTCMDLIST` entries with `AUTOCOMP_ADJ` (0x2000) replayed via `parseautocomplete()`.
export const GAMEPLAY_FLAGS = mapped('gameplayFlags', {
    ...RENAMED_OPTIONS,
    beginner: 'beginner', debugMode: 'debug', exploreMode: 'explore', timedDelay: 'nap',
    pickupDropped: { enc: g => !option('dropped_nopick').enc(g), dec: (w, ctx, g) => option('dropped_nopick').dec(!w, ctx, g) },
    showOwnScores: 'end_own', showScore: 'showscore', fruitCreated: 'made_fruit', popupDialogs: '.iflags.wc_popup_dialog',
    paranoidConfirmations: ['paranoia_bits', withDefault(int64, PARANOID_DEFAULT)],
    versionComponents: ['versinfo', withDefault(int64, 1)],
    autoUnlockActions: ['autounlock', withDefault(int64, 2)],
    pileLimit: ['pile_limit', withDefault(int, 5)],
    scoreListTop: 'end_top', scoreListAround: 'end_around', messageHistoryLimit: '.iflags.msg_history',
    pickupBurden: ['pickup_burden', withDefault(enumOf('burden'), 2)],
    vanquishedSort: 'vanq_sortmode', selectedPantheon: 'pantheon',
    suppressAlertsBefore: ['suppress_alert', suppressAlert],
    discoverySort: ['discosort', withDefault(enumOf('discoverySort', 'osca'), 'o')],
    lootSort: ['sortloot', [...'nlf']], inventoryClassOrder: 'inv_order',
    // the port keeps pickup_types as the classes' symbols
    pickupClasses: ['pickup_types', {
        enc: syms => [...syms ?? ''].map(s => objectClass.enc(def_oc_syms_chars.indexOf(s))),
        dec: w => w.map(k => def_oc_syms_chars[objectClass.dec(k)]).join(''),
    }],
    menuStyle: 'menu_style',
    lootLetterStyle: { enc: g => option('lootabc').enc(g) ? 'a/b/c' : 'object/inventory/both',
        dec: (w, ctx, g) => option('lootabc').dec(w === 'a/b/c', ctx, g) },
    runDisplayMode: 'runmode', disclosurePolicy: ['end_disclose', disclosurePolicy],
    directionKeyLayout: ['.iflags', directionKeyLayout], menuInvertBehavior: '.iflags.menuinvertmode',
    previousMessageDisplay: ['.iflags.prevmsg_window', [...'scfr']],
    autopickupExceptions: ['.apelist', emptyAsNull(listOf(record(AUTOPICKUP_EXCEPTION, Object)))],
    messageRules: ['.msgtypes', listOf(messageRule)], commandBindings, commandAutocompletions,
}, { booleans: bool, prefix: 'flags.', auto: autoOption });

// ── 3.1 LevelAddress ───────────────────────────────────────────────────────
/** A d_level as {levelId, dungeon, depth, ledger}; null when it was never set. */
export const levelAddress = {
    enc: v => v?.dlevel ? { levelId: levelId.enc(v), dungeon: dungeonName(v.dnum), depth: depth(v), ledger: ledger_no(v) } : null,
    dec: w => levelId.dec(w?.levelId ?? null),
};

// ── 6 Monster ──────────────────────────────────────────────────────────────
const MON_DETACH = 0x02, MON_MIGRATING = 0x04, MON_LIMBO = 0x08;
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: MON_MIGRATING, limbo: MON_LIMBO | MON_MIGRATING, detached: MON_DETACH, deleted: MON_DETACH };
const transit = bitFlags(Object.keys(defs.monsterTransitState.properties).map((k, i) => [k, 0x10 << i]));
const placementOf = (mon, ctx) => mon.mstate & MON_LIMBO ? 'limbo'
    : mon.mstate & MON_MIGRATING ? 'migrating'
    : mon.mstate & MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
    : ctx.following?.has(mon) ? 'following' : 'floor';
const inTransit = mon => !!(mon.mstate & MON_MIGRATING);
/**
 * Fields a migrating monster keeps in mux/muy and mtrack[] (dog.c:921-935):
 *   - On-level (`!inTransit`): `believedHeroPosition` reads/writes `mux`/`muy`; `track` encodes all `MTSZ = 4` `mtrack` slots.
 *   - Migrating (`inTransit`): `believedHeroPosition` emits `[0, 0]`, `track` emits `[]` (initing 4 `{x:0,y:0}` slots on decode),
 *     while `MIGRATION` uses `mux`/`muy` for `destinationLevel` and `mtrack[0..2]` for `arrivalMode`, flags, `preferredPosition`, `originLevel`.
 */
const whenInTransit = (codec, elseCodec = null) => ({
    enc: (mon, ctx) => inTransit(mon) ? codec.enc(mon, ctx) : elseCodec?.enc(mon, ctx),
    dec: (w, ctx, mon) => w === undefined ? undefined : (inTransit(mon) ? codec : elseCodec)?.dec(w, ctx, mon, mon),
});
const arrival = enumOf('migrationArrival'), track = listOf(point);
const transitBit = bit => ({ enc: m => !!(m.mtrack[0].y & bit), dec: (w, ctx, m) => { m.mtrack[0].y |= w && bit; } });
const MIGRATION = mapEntries(Object.entries({
    destinationLevel: { enc: m => levelId.enc({ dnum: m.mux, dlevel: m.muy }), dec: (w, ctx, m) => { ({ dnum: m.mux, dlevel: m.muy } = levelId.dec(w)); } },
    arrivalMode: { enc: m => arrival.enc(m.mtrack[0].x), dec: (w, ctx, m) => { m.mtrack[0].x = arrival.dec(w); } },
    preferredPosition: { enc: m => point.enc(m.mtrack[1]), dec: (w, ctx, m) => { m.mtrack[1] = point.dec(w); } },
    originLevel: {
        enc: (m, ctx) => levelAddress.enc({ dnum: m.mtrack[2].x, dlevel: m.mtrack[2].y }, ctx),
        dec: (w, ctx, m) => { ({ dnum: m.mtrack[2].x, dlevel: m.mtrack[2].y } = levelAddress.dec(w)); },
    },
    arrivingFromDeeperLevel: transitBit(1), originWasWizardTower: transitBit(2),
}), ([k, codec]) => [k, whenInTransit(codec)]);

const M_AP_TYPMASK = 7, M_AP_F_DKNOWN = 8;
const APPEARANCE_KINDS = ['self', 'map feature', 'object', 'monster'];
const APPEARANCE_VALUES = [constant(null), mapSymbol, objectKey, monsterKey];
const SPECIES_OBJECTS = ['corpse', 'statue', 'figurine', 'egg', 'tin'];
/** m_ap_type, mappearance and the mextra.mcorpsenm detail that goes with them. */
const appearance = {
    enc: mon => {
        const kind = mon.m_ap_type & M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm, value = APPEARANCE_VALUES[kind].enc(mon.mappearance);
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
const parentMonster = { enc: (extra, ctx) => ctx.monsterId, dec: (w, ctx, extra) => { extra.parentmid = Number(w.slice(8)); } };
const PET = mapped('petExtra', {
    parentMonster, lastDropMove: 'droptime', lastDropDistance: 'dropdist', lastWhistleMove: 'whistletime',
    hungryAtMove: 'hungrytime', previousGoal: 'ogoal', maximumHpPenalty: 'mhpmax_penalty', heroTriedToKill: 'killed_by_u',
}, 'same');
const MINION = mapped('minionExtra', { parentMonster, alignment: 'min_align' }, 'same');
const PRIEST = mapped('priestExtra', {
    parentMonster, shrineAlignment: 'shralign', shrineRoom: 'shroom', shrinePosition: 'shrpos', shrineLevel: 'shrlevel',
    lastIntoneMove: 'intone_time', lastEnterMove: 'enter_time', lastHostileMove: 'hostile_time', lastPeacefulMove: 'peaceful_time',
}, 'snake');
const BILL_ENTRY = mapped('billEntry', { objectId: ['bo_id', historic('object')], usedUp: 'useup', unitPrice: 'price', usedQuantity: 'bquan' });
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = mapped('shopkeeperExtra', {
    parentMonster, shopType: 'shoptype', shopRoom: 'shoproom', homePosition: 'shk', doorPosition: 'shd', shopLevel: 'shoplevel',
    bill: countedList('bill', 'billct', record(BILL_ENTRY, Object), { setCount: true }),
    occupancyRecheckPending: ['bill_p', { enc: v => v === BILL_RECHECK, dec: (w, ctx, eshk) => w ? BILL_RECHECK : eshk.bill }],
    breakSequence: 'break_seq', sequenceWasPeaceful: ['seq_peaceful', flag],
    visitCount: 'visitct', customerName: 'customer', shopkeeperName: 'shknam',
}, { booleans: bool, auto: 'snake' });
const BONES = mapped('bonesExtra', {
    parentMonster, oldAlignment: ['oldalign', {}, 'same'], experienceLevelAtDeath: 'deathlevel', species: 'mnum',
}, 'same');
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
const VAULT_GUARD = mapped('vaultGuardExtra', {
    parentMonster, restoreCursor: 'fcbeg', constructedLength: 'fcend', vaultRoom: ['vroom', roomId(0)],
    goal: coord('gdx', 'gdy'), previousPosition: coord('ogx', 'ogy'), homeLevel: 'gdlevel',
    warningCount: 'warncnt', dropGoldDemandCount: 'dropgoldcnt', released: 'gddone', witnessFlags: 'witness',
    fakeCorridor: countedList('fakecorr', 'fcend', fakeCorridorCell, { pad: FCSIZ, empty: () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 }) }),
});
const optional = table => ({ enc: (e, ctx) => e ? encode(table, e, ctx) : null, dec: (w, ctx) => w ? decode(table, {}, w, ctx) : undefined });
// 6.1 mextra subrecords: givenName (`mgivenname`), vaultGuard (`egd`), priest (`epri`),
// shopkeeper (`eshk`), minion (`emin`), pet (`edog`), and bones (`ebones`), each optional
// via `optional(table)`. Each subrecord starts with `parentMonster` (`enc`: `ctx.monsterId`,
// `dec`: `extra.parentmid = Number(w.slice(8))`).
const EXTRA = [
    ['givenName', 'mextra.mgivenname', orAbsent(nativeText)],
    ...[['vaultGuard', 'egd', VAULT_GUARD], ['priest', 'epri', PRIEST], ['shopkeeper', 'eshk', SHOPKEEPER],
        ['minion', 'emin', MINION], ['pet', 'edog', PET], ['bones', 'ebones', BONES]]
        .map(([wire, field, table]) => [wire, `mextra.${field}`, optional(table)]),
];
const I_SPECIAL = 0x20000000, MIGR_LEFTOVERS = 8192, MSTATE_TYPED = 0x1fe, MTSZ = 4;

/**
 * 6.1 Monster — row order is significant on decode: `placement`, `transitState`,
 * and `unmodeledState` populate `mon.mstate` first so `whenInTransit()` (`mon.mstate & MON_MIGRATING`)
 * knows whether `track`, `believedHeroPosition`, `MIGRATION`, and `wormState` read the
 * migrating layout (`mux`/`muy` = destinationLevel, `mtrack[0].x` = arrivalMode, `mtrack[0].y` bits 1/2 =
 * arrivingFromDeeperLevel/originWasWizardTower, `mtrack[1]` = preferredPosition, `mtrack[2]` = originLevel;
 * wire `track: []`, `believedHeroPosition: [0,0]`) or the on-level layout (`mux`/`muy` = believedHeroPosition,
 * 4-slot `mtrack` = `track`).
 * `placementOf()`: `MON_LIMBO`(0x08) -> 'limbo', `MON_MIGRATING`(0x04) -> 'migrating', `MON_DETACH`(0x02) ->
 * 'detached' (`mhp>0`) / 'deleted', `ctx.following.has(mon)` -> 'following', else 'floor'.
 * `transit`: `bitFlags` derived from `schema.$defs.monsterTransitState.properties` (`0x10 << i`, covering `0x10..0x100`;
 * `MSTATE_TYPED = 0x1fe`); `PLACEMENT_BITS` maps wire placement to `mstate`.
 */
export const MONSTER = mapped('monster', {
    id: ['m_id', prefixed('monster')], species: 'mnum', originalShapechangerSpecies: 'cham',
    // placement first: on import it decides how the fields after it are read
    placement: { enc: placementOf, dec: (w, ctx, mon) => { mon.mstate = PLACEMENT_BITS[w]; if (w === 'following') ctx.following.add(mon); } },
    transitState: { enc: mon => transit.enc(mon.mstate), dec: (w, ctx, mon) => { mon.mstate |= transit.dec(w); } },
    unmodeledState: {
        enc: (mon, ctx) => (mon.mstate | 0) === (PLACEMENT_BITS[placementOf(mon, ctx)] | mon.mstate & MSTATE_TYPED & ~0xe) ? {} : { mstate: mon.mstate },
        dec: (w, ctx, mon) => { mon.mstate = w.mstate ?? mon.mstate; },
    },
    track: whenInTransit({ enc: () => [], dec: (w, ctx, mon) => { mon.mtrack = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 })); } },
        // C retains four slots, including unused zero coordinates after a short port track.
        { enc: mon => track.enc(Array.from({ length: MTSZ }, (_, i) => mon.mtrack?.[i])), dec: (w, ctx, mon) => { mon.mtrack = track.dec(w); } }),
    position: { enc: mon => mon.mx || mon.my ? [mon.mx, mon.my] : null, dec: (w, ctx, mon) => { [mon.mx, mon.my] = w ?? [0, 0]; } },
    believedHeroPosition: whenInTransit({ enc: () => [0, 0], dec: () => {} }, coord('mux', 'muy')),
    ...MIGRATION,
    speciesLeftovers: ['migflags', { enc: v => !!(v & MIGR_LEFTOVERS), dec: w => w ? MIGR_LEFTOVERS : 0 }],
    goal: 'mgoal', hitPoints: 'mhp', maximumHitPoints: 'mhpmax', level: 'm_lev',
    alignmentValue: 'malign', movement: 'movement', speed: ['mspeed', [1, 0, 2]], intrinsicSpeed: ['permspeed', [1, 0, 2]],
    lastMove: 'mlstmv', specialCooldown: 'mspec_used', eatingTurns: 'meating', tameness: 'mtame',
    fleeTurns: 'mfleetim', blindTurns: 'mblinded', frozenTurns: 'mfrozen',
    strategy: ['mstrategy', { enc: v => String(v >>> 0), dec: w => Number(w) | 0 }],
    trapKnowledge: 'mtrapseen', intrinsicResistances: 'mintrinsics', extrinsicResistances: 'mextrinsics',
    observedHeroResistances: 'seen_resistance',
    statuses: ['', {
        female: 'female', invisible: 'minvis', invisibilityBlocked: 'invis_blkd', intrinsicallyInvisible: 'perminvis',
        cancelled: 'mcan', vengeful: 'mavenge', fleeing: 'mflee', stunned: 'mstun', confused: 'mconf',
        shopkeeper: 'isshk', minion: 'isminion', vaultGuard: 'isgd', priest: 'ispriest', wizard: 'iswiz',
        temporarilyLit: 'mtemplit', currentlySpotted: 'mspotted', wandExperienced: 'mwandexp', generatedWithLevel: 'mgenmklev',
    }, { auto: wire => `m${wire.toLowerCase()}` }],
    appearance, inventory: ['minvent', objChain], wielded: 'mw',
    wornMask: { enc: mon => int64.enc(mon.misc_worn_check & ~I_SPECIAL), dec: (w, ctx, mon) => { mon.misc_worn_check = Number(w); } },
    gearRecheckPending: { enc: mon => !!(mon.misc_worn_check & I_SPECIAL), dec: (w, ctx, mon) => { mon.misc_worn_check |= w && I_SPECIAL; } },
    weaponPreference: 'weapon_check',
    wormState: ['wormno', {
        enc: (wormno, ctx, mon) => !wormno ? { kind: 'none' }
            : inTransit(mon) ? { kind: 'detached segments', segmentCount: wormno } : { kind: 'level worm', wormId: `worm:${wormno}` },
        dec: w => w.segmentCount ?? Number(w.wormId?.slice(5) ?? 0),
    }],
    extra: { enc: (mon, ctx) => encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }), dec: (w, ctx, mon) => decode(EXTRA, mon, w, ctx) },
});

// ── 7 Object ───────────────────────────────────────────────────────────────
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
const spe1 = speIs(1), spe07 = { enc: v => v >= 0 && v <= 7 ? v : 0, dec: int.dec };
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
    'towel': speRow('wetness', spe07), 'candelabrum': speRow('attachedCandles', spe07), 'stack variant': speRow('stackVariant', spe07),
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
const nativeOrModuleObjectType = {
    enc: obj => moduleKey(ext_obj(obj)) ?? objectKey.enc(obj.otyp),
    dec: (w, ctx, obj) => {
        const type = extObjectByKey(w);
        obj.otyp = type ? type.like : objectKey.dec(w);
        if (type) obj.mod_id = type.id;
    },
};
const objectTypeConditionedFields = {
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
 * Round-trips `objectTypeConditionedFields` into a throwaway object to detect any leftover values
 * (plus condition bits whose type declares meaning 'none') that must travel verbatim.
 */
const UNMODELED = ['spe', 'usecount', 'corpsenm'];
const unmodeled = {
    enc: (obj, ctx) => {
        if (obj.where === OBJ_MIGRATING && obj.owornmask & MIGR_TO_SPECIES) return {};
        const wire = objectTypeConditionedFields.enc(obj, ctx), back = { otyp: obj.otyp, usecount: 0 };
        objectTypeConditionedFields.dec(wire, ctx, back);
        const m = objectType(obj).conditionSemantics;
        return {
            ...Object.fromEntries(UNMODELED.filter(f => f !== 'corpsenm' || wire.fromSink !== undefined)
                .filter(f => (obj[f] | 0) !== (back[f] | 0)).map(f => [f, obj[f] | 0])),
            ...obj.otrapped && m.hazard === 'none' && { otrapped: 1 },
            ...obj.obroken && m.broken === 'none' && { obroken: 1 },
            ...obj.olocked && m.broken !== 'broken lock' && { olocked: 1 },
            ...obj.bypass && { bypass: 1 },
        };
    },
    dec: (w, ctx, obj) => Object.assign(obj, w),
};
/**
 * Erosion, proofing and the lock/trap bits, named as the type's registry entry reads them.
 * (Also in `OBJECT.extensions` below: non-migrating `SADDLE` objects with `corpsenm > 0`
 * emit `{ 'org.nethack.saddle-carrier-history': { formerCarrier: 'monster:' + obj.corpsenm } }`
 * and restore `obj.corpsenm = Number(carrier.slice(8))` on decode.)
 */
const gatedCond = (pred, codec) => ({ enc: (v, ctx, obj) => !!v && pred(objectType(obj).conditionSemantics), dec: codec.dec });
const OBJECT_CONDITION = mapped('objectCondition', {
    primaryDamage: 'oeroded', secondaryDamage: 'oeroded2', damageProof: 'oerodeproof', rechargeCount: 'recharged',
    onIce: { enc: obj => objectType(obj).conditionSemantics.recharge === 'on ice' && !!obj.recharged, dec: () => {} },
    locked: ['olocked', gatedCond(m => m.broken === 'broken lock', bool)],
    broken: ['obroken', gatedCond(m => m.broken !== 'none', flag)],
    hazardActive: ['otrapped', gatedCond(m => m.hazard !== 'none', flag)],
});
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
const SADDLE = objectKey.dec('saddle');
const onMap = obj => obj.where === OBJ_FLOOR || obj.where === OBJ_BURIED;

/**
 * 7.1 Object — `export const object` below flattens `OBJECT` + `objectTypeConditionedFields` into one wire record:
 *   `enc`: `{ ...encode(OBJECT, obj, ctx), ...objectTypeConditionedFields.enc(obj, ctx) }`;
 *   `dec`: `decode(OBJECT, obj, w, { ...ctx, wire: w })` (anonymous row calls `objectTypeConditionedFields.dec(ctx.wire, ctx, obj)`).
 * Row order is significant on decode:
 *   - `type` (`nativeOrModuleObjectType`) sets `obj.otyp` (`type.like` + `obj.mod_id = type.id` for module objects)
 *     and `globby` decodes before `objectTypeConditionedFields` (`STATE_KINDS` / `tin`, which initializes `obj.corpsenm` to glob
 *     species via `slice(8)` if `globby`, `0` if boulder, else `-1` unless `OBJ_MIGRATING && MIGR_TO_SPECIES`)
 *     and `unmodeledState`.
 *   - `placement` sets `obj.where` (and migration `owornmask`) before `wornMask` (`??=` preserves migration bits).
 *   - `lossReason` maps `how_lost` via `enumOf('objectLossReason', [0, 5, 4, 3, 6, 2, 7, 1])`.
 *   - `unmodeledState` runs last (`Object.assign(obj, w)`) to apply raw overrides on top of typed fields.
 */
const OBJECT_LOSS_REASONS = { none: 0, used: 5, destroyed: 4, stolen: 3, sold: 6, dropped: 2, migrated: 7, other: 1 };
const OBJECT = mapped('object', {
    id: ['o_id', prefixed('object')], type: nativeOrModuleObjectType, placement,
    position: { enc: obj => onMap(obj) ? [obj.ox, obj.oy] : null, dec: (w, ctx, obj) => { if (w) [obj.ox, obj.oy] = w; } },
    quantity: 'quan', weight: 'owt', inventoryLetter: ['invlet', charCode], artifact: 'oartifact', age: 'age',
    wornMask: { enc: obj => int64.enc(obj.where === OBJ_MIGRATING ? 0 : obj.owornmask), dec: (w, ctx, obj) => { obj.owornmask ??= Number(w); } },
    propertiesMask: constant('0'), nutritionRemaining: 'oeaten', timersAttached: 'timed', condition: record(OBJECT_CONDITION),
    blessed: ['blessed', bool], cursed: ['cursed', bool],
    knownExact: 'known', knownDescription: 'dknown', knownBuc: 'bknown', knownErosionProof: 'rknown',
    knownContents: 'cknown', knownLock: 'lknown', knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge',
    lit: 'lamplit', greased: 'greased', globby: 'globby', pickedUpPreviously: 'pickup_prev', ghostly: 'ghostly',
    lossReason: ['how_lost', Object.values(OBJECT_LOSS_REASONS)],
    nameSource: { enc: obj => !obj.oextra?.oname ? 'none' : obj.oartifact ? 'artifact' : obj.ghostly ? 'bones' : 'player', dec: () => {} },
    contents: ['cobj', objChain],
    '': { enc: () => undefined, dec: (w, ctx, obj) => objectTypeConditionedFields.dec(ctx.wire, ctx, obj) },
    extra: record(OBJECT_EXTRA),
    extensions: {
        enc: obj => obj.otyp === SADDLE && obj.where !== OBJ_MIGRATING && obj.corpsenm > 0
            ? { 'org.nethack.saddle-carrier-history': { formerCarrier: `monster:${obj.corpsenm}` } } : {},
        dec: (w, ctx, obj) => {
            const carrier = w['org.nethack.saddle-carrier-history']?.formerCarrier;
            if (carrier) obj.corpsenm = Number(carrier.slice(8));
        },
    },
    unmodeledState: unmodeled,
});
/** An object record: the common rows plus the direct fields of its type. */
export const object = {
    enc: (obj, ctx) => ({ ...encode(OBJECT, obj, ctx), ...objectTypeConditionedFields.enc(obj, ctx) }),
    dec: (w, ctx, obj) => decode(OBJECT, obj, w, { ...ctx, wire: w }),
};

// ── 8.2 Map: terrain and its five flag bits ────────────────────────────────
// C keeps every terrain-dependent fact in rm.flags; which bits mean what
// depends on rm.typ.  Each row here is [wire field, mask, codec]; set bits
// that the terrain's rows do not name are the transition residue.
const masked = codec => ({ enc: v => codec.enc(v) ?? null, dec: w => w === null ? 0 : codec.dec(w) });
const boolBits = (...names) => names.map((name, i) => [name, 1 << i, bool]);
const WALL_BITS = [['wallNonDiggable', 8, bool], ['wallNonPassable', 16, bool]];
const WALL_FLAGS = [['wallMode', 7, same], ...WALL_BITS];
const D_BROKEN = 1, D_ISOPEN = 2, D_CLOSED = 4, D_LOCKED = 8;
/** A door's state is its highest set doormask bit. */
const doorState = {
    enc: mask => mask & D_LOCKED ? 'locked' : mask & D_CLOSED ? 'closed' : mask & D_ISOPEN ? 'open'
        : mask & D_BROKEN ? 'broken' : 'doorway',
    dec: w => ({ locked: D_LOCKED, closed: D_CLOSED, open: D_ISOPEN, broken: D_BROKEN })[w] ?? 0,
};
const maskEnum = (name, bits) => [name, bits, masked(enumOf(name))];
const TERRAIN_FLAGS = {
    'stone': WALL_BITS, 'iron bars': WALL_BITS,
    'tree': [...boolBits('treeLooted', 'treeSwarmReleased'), ...WALL_BITS],
    'secret door': [['wallMode', 7, same], ['doorState', 8, masked(choice(['locked'], [8]))], ['doorTrapped', 16, bool]],
    'door': [['doorState', 15, doorState], ['doorTrapped', 16, bool]],
    'drawbridge up': [maskEnum('drawbridgeDirection', 3), maskEnum('drawbridgeSubstrate', 0x1c)],
    'altar': [['altarAlignment', 7, masked(alignMask)], ['altarShrine', 8, bool], ['altarSanctum', 16, bool]],
    'sink': boolBits('sinkLootedPudding', 'sinkLootedDishwasher', 'sinkLootedRing'),
    'fountain': boolBits('fountainLooted', 'fountainWarned'),
    'ladder': [maskEnum('ladderDirection', 3)], 'ice': [maskEnum('iceOrigin', 0x18)],
    'throne': boolBits('throneLooted'), 'grave': boolBits('graveEmpty'),
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const { key } of registry.enums.terrain) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
const terrainFlags = {
    enc: (typ, flags) => {
        const key = terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        const named = rows.reduce((mask, [, bits, codec]) => codec.enc(flags & bits) == null ? mask : mask | bits, 0);
        return {
            terrain: key, terrainTransitionResidue: flags & 31 & ~named,
            ...mapEntries(rows, ([field, bits, codec]) => [field, codec.enc(flags & bits)]),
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
/**
 * One map square, as the values of every MapColumns field (their defaults when not applicable).
 * Both `enc` and `dec` split `loc.horizontal` into `fountainBlessed` (fountain), `graveDisturbed`
 * (grave), or `orientation` (`'horizontal'`/`'vertical'` for `ORIENTED`, else null), and `loc.candig`
 * into `arborealSecretDoor` (secret door) or `digDownAllowed` (all other terrains).
 * (`doorState` in `TERRAIN_FLAGS` encodes highest set `doormask` bit: D_LOCKED 8/'locked', D_CLOSED 4/'closed',
 * D_ISOPEN 2/'open', D_BROKEN 1/'broken', else 0/'doorway', and decodes back to that single bit.)
 */
export const mapCell = {
    enc: loc => {
        const cell = terrainFlags.enc(loc.typ, loc.flags | 0), key = cell.terrain;
        return {
            ...cell,
            orientation: key === 'fountain' || key === 'grave' ? null : loc.horizontal ? 'horizontal' : ORIENTED(key) ? 'vertical' : null,
            fountainBlessed: key === 'fountain' && !!loc.horizontal, graveDisturbed: key === 'grave' && !!loc.horizontal,
            digDownAllowed: key !== 'secret door' && !!loc.candig, arborealSecretDoor: key === 'secret door' && !!loc.candig,
            lit: !!loc.lit, wasLit: !!loc.waslit, seenDirections: loc.seenv | 0,
            roomMembershipSearch: SHARED_ROOMS.enc(loc.roomno | 0),
            room: loc.roomno >= 3 ? `room:${loc.roomno - 3}` : null, roomEdge: !!loc.edge,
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
export const MAP_DEFAULTS = mapEntries(Object.entries(defs.mapColumns.properties), ([f, col]) => [f, col['x-livesnap-columnDefault']]);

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
const altarGlyphAlignment = (desc, loc) => desc.color === CLR_RED ? 'unaligned' : desc.color === CLR_BRIGHT_MAGENTA ? null : alignMask.enc(desc.altarAlign ?? (loc?.flags & AM_MASK));
const STATUE = objectKey.dec('statue'), CORPSE = objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
// Both generic-object union arms are valid; preserve the imported arm for reload equality.
const objectDetail = g => g.savedDetail ?? (g.otyp === STATUE && g.corpsenm != null ? { kind: 'statue', species: monsterKey.enc(g.corpsenm), gender: sex(g.female) }
    : g.otyp === CORPSE ? { kind: 'corpse', species: monsterKey.enc(g.corpsenm) }
    : g.otyp > 0 && g.otyp < FIRST_OBJECT - 1 ? { kind: 'object class', objectClass: objectType(g).class }
    : objectKey.toKey.has(g.otyp) ? { kind: 'object', object: objectKey.enc(g.otyp) }
    : { kind: 'appearance', appearance: objectSlot.enc(g.otyp) });
// `altarGlyphAlignment(desc, loc)` maps CLR_RED(1)->'unaligned', CLR_BRIGHT_MAGENTA(13)->null, else `desc.altarAlign ?? (loc.flags & AM_MASK)`.
// Module objects use their prototype's glyph (API.md, Object fields); entity types retain module identity.
// `objectDetail(g)` encodes `STATUE` (with `corpsenm != null`) ->
// `{ kind: 'statue', species, gender }`, `CORPSE` -> `{ kind: 'corpse', species }`, generic otyp 1..16 ->
// `{ kind: 'object class', objectClass }`, `objectKey` -> `{ kind: 'object', object }`, else `{ kind: 'appearance', appearance: objectSlot.enc(otyp) }`.
// `glyph.dec` rebuilds port descriptors via `remembered_glyph_cell()` (js/display.js), including `'nothing'` and `'unexplored'`.
export const glyph = {
    enc: (desc, ctx) => {
        if (desc?.nothing) return { kind: 'nothing' };
        // a descriptor that names a map symbol and no class is terrain (display.js _remembered_glyph_cell)
        switch (desc?.cls ?? (Number.isInteger(desc?.cmap) ? 'cmap' : undefined)) {
        case 'engr': return { kind: 'terrain', symbol: mapSymbol.enc((ctx.loc ? ctx.loc.typ === CORR : desc.bwengr) ? S_ENGRCORR : S_ENGROOM) };
        case 'cmap': {
            const cmap = desc.cmap >= 0 ? desc.cmap : desc.wallSymbol ? WALL_NAMES.indexOf(desc.wallSymbol) : (ctx.loc?.typ === 25 ? 19 : 0);
            if (cmap >= FIRST_TRAP && cmap <= LAST_TRAP) return { kind: 'trap', trap: trapKey.enc(cmap - FIRST_TRAP + 1) };
            return {
                kind: 'terrain', symbol: mapSymbol.enc(cmap),
                wallSet: cmap >= FIRST_WALL && cmap <= LAST_WALL ? desc.wallSet ?? ctx.wallSet : null,
                altarAlignment: cmap === S_ALTAR ? altarGlyphAlignment(desc, ctx.loc) : null,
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
    dec: w => {
        switch (w.kind) {
        case 'terrain': {
            const cmap = mapSymbol.dec(w.symbol);
            if (cmap === S_ENGROOM || cmap === S_ENGRCORR) return remembered_glyph_cell({ cls: 'engr', bwengr: cmap === S_ENGRCORR });
            return remembered_glyph_cell({ cls: 'cmap', cmap, ...w.wallSet && { wallSymbol: WALL_NAMES[cmap], wallSet: w.wallSet },
                ...cmap === S_ALTAR && { color: w.altarAlignment === 'unaligned' ? CLR_RED : w.altarAlignment ? CLR_GRAY : CLR_BRIGHT_MAGENTA,
                    ...w.altarAlignment && { altarAlign: alignMask.dec(w.altarAlignment) } } });
        }
        case 'trap': return remembered_glyph_cell({ cls: 'trap', ttyp: trapKey.dec(w.trap) });
        case 'object': {
            const { detail } = w, modObj = detail.object && extObjectByKey(detail.object);
            const otyp = modObj ? modObj.like : detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? registry.enums.object.find(e => e.class === detail.objectClass && e.cIndex > 0 && e.cIndex < FIRST_OBJECT).cIndex
                : objectSlot.dec(detail.object ?? detail.appearance);
            return remembered_glyph_cell({ cls: 'obj', otyp, objpile: w.pileTop, female: detail.gender === 'female',
                ...otyp > 0 && otyp < FIRST_OBJECT && { savedDetail: { ...detail } },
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
const WALL_NAMES = [, ...'vwall hwall tlcorn trcorn blcorn brcorn crwall tuwall tdwall tlwall trwall'.split(' ')];
lazy.glyph = glyph;
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnDescriptor = (desc, ctx) => desc?.cls === 'swallow'
    ? { kind: 'swallow', species: monsterKey.enc(desc.pm), symbol: mapSymbol.enc(desc.swallowSymbol) } : glyph.enc(desc, ctx);
export const drawnGlyph = (loc, ctx) => drawnDescriptor(displayed_glyph_descriptor(loc), ctx);

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
// Stored levels keep `stasis_until` relative to `omoves` (save.c:570): `levelDocument()` adds `view.omoves`,
// and `importRecord()` subtracts `stored.omoves` back on stored levels.
export const LEVEL_FLAGS = mapped('levelFlags', {
    fountainCount: 'nfountains', sinkCount: 'nsinks', stasisUntilMove: 'stasis_until',
    noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap', shortSightedMonsters: 'shortsighted',
    maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', corridorMaze: 'corrmaze',
    randomMonsterGeneration: 'rndmongen', deathDrops: 'deathdrops', noAutoSearch: 'noautosearch',
}, { booleans: bool, auto: 'snake' });
const rectangle = (lx, hx, ly, hy, make = null) => record([['lowX', lx, int], ['highX', hx, int], ['lowY', ly, int], ['highY', hy, int]], make);
const rect = rectangle('lx', 'hx', 'ly', 'hy');
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
export const arrivalDestination = record([['area', '', rect], ['exclusionArea', '', rectangle('nlx', 'nhx', 'nly', 'nhy')]]);
export const ROOM = mapped('room', {
    id: null, bounds: rect, type: 'rtype', originalType: 'orig_rtype', lit: 'rlit',
    // mkroom.h needfill: FILL_NONE 0, FILL_NORMAL 1, FILL_LVFLAGS 2
    needsFilling: 'needfill',
    fillingMode: ['needfill', { enc: v => v === 2 ? 'level flags only' : undefined, dec: (w, ctx, room) => w ? 2 : Number(room.needfill) }],
    needsJoining: ['needjoining', bool], firstDoorIndex: 'fdoor', doorCount: 'doorct', irregular: ['irregular', bool],
    roomNumberIndex: { enc: room => room.madeAs ?? room.roomnoidx, dec: (w, ctx, room) => { room.madeAs = w; } },
    subrooms: ['sbrooms', listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (w, ctx) => ctx.room(w) })],
}, 'same');
// Level misc tables (serialized in `levelDocument()`, restored in `importLevel()`):
//   - `STAIRWAY` (`stair:<x>:<y>`, linked via `next`), `EXCLUSION_ZONE` (`mapped('exclusionZone', { type: 'zonetype', rectangle: rect })`),
//   - `arrivalDestination` (`area` `lx..hy` + `exclusionArea` `nlx..nhy`), `HERO_TRACK` (import slices off capacity via `HERO_TRACK.slice(1)`),
//   - `cemetery` (`level.bonesinfo`: `who`/`how`/`when`/`frpx,frpy`/`bonesknown`) and `shopDamage` (`level.damagelist`:
//     `when`/`cost`/`place`/`savedTerrain('typ','flags')`), both via `linked(record(...))` preserving C's chain order.
export const STAIRWAY = mapped('stairway', {
    id: coordId('stair', 'sx', 'sy'), position: coord('sx', 'sy'),
    ladder: 'isladder', destinationLevel: 'tolev', traversedByHero: 'u_traversed',
}, 'same');
export const HERO_TRACK = mapped('heroTrack', {
    capacity: 'utrack.length', count: 'utcnt', nextIndex: 'utpnt', slots: 'utrack',
});

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonKey = { enc: dungeonName, dec: (w, ctx) => ctx.game.dungeons.findIndex((_, dnum) => dungeonName(dnum) === w) };
export const DUNGEON = mapped('dungeonRecord', {
    displayName: { enc: (dungeon, ctx) => dungeonName(ctx.game.dungeons.indexOf(dungeon)), dec: () => {} },
    prototype: 'proto', bonesKey: ['boneid', charCode], fillLevel: 'fill_lvl', themedRooms: 'themerms',
    themedRoomsAlignmentOrder: null, entryLevelNumber: 'entry_lev', reachedLevelNumber: 'dunlev_ureached',
    levelCount: 'num_dunlevs', ledgerStart: 'ledger_start', depthStart: 'depth_start', alignment: ['flags.align', alignMask],
}, { booleans: bool, auto: wire => `flags.${snakeCase(wire)}` });
/** A branch end that was never attached to a level has dlevel 0. */
const endpoint = {
    enc: lev => lev.dlevel ? { kind: 'level', level: levelId.enc(lev), position: null } : { kind: 'unplaced' },
    dec: w => levelId.dec(w.level ?? null),
};
/**
 * The Fort Ludios portal's near end floats until its level is made.
 * Section 11.1 tables (all decoded by `importDungeon()`): `DUNGEON` (`displayName` via `dungeonName`,
 * `proto`, `bonesKey` char<->code, `fillLevel`, `themedRooms`, entry/reached/count/ledgerStart/depthStart,
 * alignment, `flags.*` booleans), `BRANCH`, `SPECIAL_LEVEL`, `LEVEL_ANCHORS` (26 `*_level` via `levelId`),
 * and `DUNGEON_NUMBERS` (`*_dnum` via `dungeonKey`, `mainDungeon` `'The Dungeons of Doom'`).
 */
const floatingEndpoint = {
    enc: (branch, ctx) => branch.end1_floating ? { kind: 'unplaced' } : endpoint.enc(branch.end1, ctx),
    dec: (w, ctx, branch) => { branch.end1 = endpoint.dec(w); branch.end1_floating = w.kind === 'unplaced'; },
};
export const BRANCH = mapped('branchRecord', {
    id: ['id', prefixed('branch')], endpointA: floatingEndpoint, endpointB: ['end2', endpoint],
    type: 'type', endOrientation: ['end1_up', [1, 0]],
});
export const SPECIAL_LEVEL = mapped('specialLevelAssignment', {
    key: 'proto', level: 'dlevel', bonesKey: ['boneid', charCode], variantCount: 'rndlevs',
    alignment: ['flags.align', alignMask], flags: ['', {}, { booleans: bool, auto: wire => `flags.${snakeCase(wire)}` }],
});
/** The C variables that name special levels, by their levelAnchors field. */
const ANCHOR_NAMES = {
    castle: 'stronghold', questHome: 'qstart', questLocate: 'qlocate', questGoal: 'nemesis',
    minesEnd: 'mineend', sokobanEnd: 'sokoend', fakeWizardPortal: 'portal',
    wizardTower1: 'wiz1', wizardTower2: 'wiz2', wizardTower3: 'wiz3',
};
export const LEVEL_ANCHORS = Object.keys(defs.levelAnchors.properties)
    .map(wire => [wire, `${ANCHOR_NAMES[wire] ?? wire.replace(/Plane$|Level$/, '').toLowerCase()}_level`, levelId]);
export const DUNGEON_NUMBERS = [
    ['mainDungeon', '', constant('The Dungeons of Doom')],
    ...['mines', 'quest', 'sokoban', 'tutorial', 'tower'].map(name => [`${name}Dungeon`, `${name}_dnum`, dungeonKey]),
];

// ── 11.2 KnowledgeState ────────────────────────────────────────────────────
const roomType = enumOf('roomType');
const shopType = { enc: v => v === 13 ? 'untended' : roomType.enc(v), dec: w => w === 'untended' ? 13 : roomType.dec(w) };
export const LEVEL_MEMORY_FLAGS = mapped('levelMemoryFlags', {
    notReachable: 'unreachable', forgotten: 'forgot', sokobanSolved: 'sokosolved', castleTuneKnown: 'castletune',
    sanctum: 'msanctum', questSummons: 'quest_summons', vibratingSquare: 'vibrating_square',
}, 'lower');
/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
export const cemetery = linked(record(mapped('cemeteryEntry', {
    who: 'who', deathReason: 'how', deathDatetime: 'when', position: coord('frpx', 'frpy'), known: 'bonesknown',
}, bool), Object));
export const shopDamage = linked(record(mapped('shopDamage', {
    createdMove: 'when', repairCost: 'cost', position: 'place', originalTerrain: savedTerrain('typ', 'flags'),
}), Object));
export const LEVEL_MEMORY = mapped('levelMemory', {
    level: 'lev',
    features: ['feat', {
        fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone', graves: 'ngrave',
        trees: 'ntree', shops: 'nshop', temples: 'ntemple',
        altarAlignment: ['msalign', orNull(choice([null, 'chaotic', 'neutral', 'lawful']))],
        shopType: ['shoptype', orNull(shopType)],
    }, 'same'],
    flags: ['flags', record(LEVEL_MEMORY_FLAGS)],
    customName: 'custom', knownBranch: ['br.id', orAbsent(historic('branch'))],
    finalRestingPlaces: ['final_resting_place', cemetery],
    rooms: ['msrooms', {
        enc: rooms => Object.entries(rooms ?? {}).flatMap(([slot, room]) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: w => w.reduce((rooms, { room, seen, untended }) => { rooms[Number(room.slice(5))] = { seen, untended }; return rooms; }, []),
    }],
});
/** The prices quoted for a type so far (shk.js record_price_quote); never quoted is C's reversed pair, written null. */
const UNQUOTED = { oc_sell_minseen: Infinity, oc_sell_maxseen: 0, oc_buy_minseen: Infinity, oc_buy_maxseen: 0 };
const priceBound = (side, end) => ({
    enc: q => q?.[`oc_${side}_minseen`] <= q?.[`oc_${side}_maxseen`] ? int64.enc(q[`oc_${side}_${end}seen`]) : null,
    dec: (w, ctx, row, q) => (w === null ? q : { ...UNQUOTED, ...q, [`oc_${side}_${end}seen`]: Number(w) }),
});
export const OBJECT_KNOWLEDGE = mapped('objectTypeKnowledge', {
    nameKnown: '_oc_name_known', encountered: '_oc_encountered', userName: ['_oc_uname', orAbsent(nativeText)],
    sellPriceMinimumSeen: ['_oc_price_seen', priceBound('sell', 'min')], sellPriceMaximumSeen: ['_oc_price_seen', priceBound('sell', 'max')],
    buyPriceMinimumSeen: ['_oc_price_seen', priceBound('buy', 'min')], buyPriceMaximumSeen: ['_oc_price_seen', priceBound('buy', 'max')],
});

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
export const QUEST = mapped('questState', {
    firstHomeReached: 'first_start', leaderAngry: 'pissed_off', questAssigned: 'got_quest',
    leaderKilled: 'killed_leader', firstLocateReached: 'first_locate', metIntermediary: 'met_intermed',
    finalQuestAssigned: 'got_final', nemesisKilled: 'killed_nemesis', fightingNemesis: 'in_battle',
    cheatingDetected: 'cheater', receivedThanks: 'got_thanks', leaderDead: 'leader_is_dead',
    readinessRejections: 'not_ready', goalVisits: 'made_goal',
    leaderGender: 'ldrgend', nemesisGender: 'nemgend', deityGender: 'godgend', leader: 'leader_m_id',
}, { booleans: bool, auto: 'snake' });
export const ARTIFACT = mapped('artifactState', { viaDip: 'viadip', levelDefined: 'lvldef', randomlyGenerated: 'rndm' }, 'same');
const G_EXTINCT = 1, G_GENOD = 2;
const vitalityBit = bit => ({ enc: v => !!(v & bit), dec: (w, ctx, vital) => (vital.mvflags | 0) | (w && bit) });
export const MONSTER_VITALITY = mapped('monsterVitality', {
    genocided: ['mvflags', vitalityBit(G_GENOD)], extinct: ['mvflags', vitalityBit(G_EXTINCT)],
}, 'snake');
export const KILLER = mapped('immediateKiller', {}, 'same');
export const DELAYED_KILLER = [['property', 'id', enumOf('property')], ...KILLER];

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
const DIRECTIONS = registry.enums.objectDirection.map(entry => entry.key);
export const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
export const objectDirection = { enc: (dir, zaps) => zaps ? ZAP_DIRECTIONS[dir] : dir ? DIRECTIONS[dir + 4] : 'none' };

// ── 12.1 CommandContextState ───────────────────────────────────────────────
const alignmentCache = g => align_shift_cache()[0] === g.moves ? align_shift_cache() : [0, null];
const prizeType = (oidField, otypField, modField) => ({
    enc: a => !a?.[oidField] ? null : modField && a[modField] ? `mod:${a[modField]}` : orNull(objectKey).enc(a[otypField]),
    dec: (w, ctx, a) => {
        if (!w) { a[otypField] = 0; if (modField) delete a[modField]; return; }
        const type = modField && extObjectByKey(w);
        a[otypField] = type ? type.like : objectKey.dec(w);
        if (modField) a[modField] = type?.id;
    },
});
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
        door: (w.door ?? (w.target?.kind === 'door' ? w.target.position : null)) && point.dec(w.door ?? w.target.position),
    },
};
const REPEAT_KINDS = defs.repeatCommandEntry.oneOf.map(arm => arm.properties.kind.const);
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
        typ: REPEAT_KINDS.indexOf(w.kind), key: w.character?.charCodeAt(0), ec_entry: w.command && ctx.command(w.command),
        dirx: w.direction?.dx, diry: w.direction?.dy, dirz: w.direction?.dz, intval: w.value, next: null,
    }),
};
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: w => Array.from({ length: 4 }, (_, tip) => !!(Number(w) & 1 << tip)),
};
/**
 * 12.1 CommandContextState — `owner` is `game`; plain paths read `game.context.<path>`, leading '.' reads `game.<path>`;
 * unlisted keys (`travel`, `jingle`, `resumeWish`) map to `context.<snake_case>`.
 * Helper tables/codecs:
 *   - Nested records (`digging`, `tin`, `spellbook`, `takeoff`, `meal`, `engraving`, `warningTarget`, `polearm`,
 *     `splitObjects`, `tribute`, `novel`, `achievementTracking`, `lifeLists`) derive their child `$def` from schema `$ref`.
 *   - `lockAttempt` (`game.xlock`, null unless box/door/usedtime): `picktyp > 1` -> `{ kind:'picking', tool }`,
 *     else `{ kind:'forcing', force: picktyp ? 'blade' : 'blunt' }`; decode also accepts legacy `w.target`.
 *   - `achievementTracking` (`context.achieveo`): `prizeType` encodes module `soko_prize_mod` as `mod:<id>`
 *     (decoding back to `soko_prize_otyp = type.like` + `soko_prize_mod = type.id`); `minetownReached` syncs
 *     both `context.achieveo` and `svc.context.achieveo` (like dual-stored `madeAmulet`, `objectBypassesPresent`,
 *     and `lastHitPosition`: `dualSync('gb.bhitpos', 'bhitpos', point)`).
 *   - `repeatCommand`: `.gc.command_queue.1` via `linked(repeatEntry)` (resolving commands through `ctx.command`).
 *   - `heroMovesThisCycle` is `constant(true)`; `savedMealHungerCategory` emits `g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null`
 *     and restores both `g._saved_hs = w !== null` and `g._save_hs = w === null ? 0 : HUNGER.dec(w)`;
 *     `resumeWish` also causes `importRecord()` to set `game.iflags.term_gone = 1`.
 */
// A transfer scheduled by a free end_turn hook is still pending at the prompt.
const TRANSFER_LANDING = 'ai.mazesofmenace.phase2.transfer-landing';
export const COMMAND_CONTEXT = mapped('commandContextState', {
    extensions: {
        enc: g => g.ext?.transfer ? { [TRANSFER_LANDING]: structuredClone(g.ext.transfer) } : {},
        dec: (w, ctx, g) => { if (w?.[TRANSFER_LANDING]) g.ext.transfer = structuredClone(w[TRANSFER_LANDING]); },
    },
    wizardCount: 'no_of_wizards', runMode: 'run', startingPet: 'startingpet_mid', startingPetSpecies: 'startingpet_typ',
    currentFruit: ['.svc.context.current_fruit', historic('fruit')],
    mysteriousForceCounter: 'mysteryforce', randomizedEscapeIntroducer: 'rndencode', warningLevel: 'warnlevel',
    nextAttributeCheckMove: ['next_attrib_check', withDefault(int64, 600)],
    nextClairvoyanceMove: 'seer_turn', lastSnickersneeMove: '.svc.context.snickersnee_turn',
    lastStethoscopeMove: 'stethoscope_seq', makeObjectTrapWarningCount: '.mkot_trap_warn_count',
    firstTravelStep: 'travel1', forceFight: 'forcefight', suppressPickup: 'nopick',
    madeAmulet: dualSync('svc.context.made_amulet', 'context.made_amulet', bool),
    monstersMoving: ['mon_moving', bool], heroMovesThisCycle: constant(true), movementInProgress: 'mv',
    objectBypassesPresent: dualSync('context.bypasses', 'svc.context.bypasses', flag),
    doorOpenedThisMonsterTurn: ['door_opened', bool], tipsShown: ['tips', tipsShown],
    digging: ['digging', {
        level: ['level', { enc: lev => lev?.dlevel > 0 ? levelId.enc(lev) : null, dec: levelId.dec }],
        position: 'pos', lastDigMove: 'lastdigtime', chewing: 'chew',
    }, 'same'],
    lockAttempt: ['.xlock', lockAttempt],
    tin: ['tin', { object: 'tin', usedTurns: 'usedtime', requiredTurns: 'reqtime' }],
    spellbook: ['spbook', { object: 'book', remainingDelay: 'delay' }],
    takeoff: ['takeoff', { remainingMask: 'mask', currentMask: 'what', remainingDelay: 'delay', cancelledPuttingOn: 'cancelled_don', verb: 'disrobing' }],
    meal: ['victual', {
        object: 'piece', usedTurns: 'usedtime', requiredTurns: 'reqtime', nutritionPerTurnCode: 'nmod',
        couldChoke: 'canchoke', fullWarningGiven: 'fullwarn', resetAtTurnEnd: 'doreset',
    }, 'same'],
    engraving: ['engraving', {
        text: ['text', nativeText], nextCharacterIndex: ['nextc', { enc: v => typeof v === 'number' ? v : 0, dec: w => w }],
        stylus: ['stylus', {
            enc: (v, ctx) => v?.hands ? { $ref: '#/entities/objects/object:0' } : objectRef.enc(v, ctx),
            dec: (w, ctx) => w?.$ref === '#/entities/objects/object:0' ? { hands: true } : objectRef.dec(w, ctx),
        }],
        position: 'pos', actionCount: 'actionct',
    }, 'same'],
    warningTarget: ['warntype', {
        objectTraits: ['obj', migrationTraits], polymorphedTraits: ['polyd', migrationTraits],
        species: {
            enc: w => w.species ? monsterKey.enc(w.speciesidx) : null,
            dec: (w, ctx, warn) => { warn.speciesidx = species.dec(w); warn.species = w ? permonstTemplate(warn.speciesidx) : null; },
        },
    }],
    polearm: ['.svc.context.polearm', { lastTarget: 'hitmon' }],
    splitObjects: ['objsplit', { parent: 'parent_oid', child: 'child_oid' }],
    tribute: ['tribute', { enabled: ['enabled', bool], bookStocked: 'bookstock', deathNoticed: 'Deathnotice' }],
    novel: ['novel', { object: 'id', passageCount: 'count', passageIndices: countedList('pasg', 'count', same) }],
    achievementTracking: ['achieveo', {
        minesPrize: 'mines_prize_oid', sokobanPrize: 'soko_prize_oid', castlePrize: 'castle_prize_old',
        minesPrizeType: prizeType('mines_prize_oid', 'mines_prize_otyp'),
        sokobanPrizeType: prizeType('soko_prize_oid', 'soko_prize_otyp', 'soko_prize_mod'),
        castlePrizeType: prizeType('castle_prize_old', 'castle_prize_otyp'),
        minetownReached: {
            enc: (a, ctx) => !!(a?.minetn_reached || ctx.game.svc?.context?.achieveo?.minetn_reached),
            dec: (w, ctx, a) => { a.minetn_reached = (((ctx.game.svc ??= {}).context ??= {}).achieveo ??= {}).minetn_reached = !!w; },
        },
    }],
    lifeLists: ['lifelist', { seenUpClose: 'total_seen_upclose', photographed: 'total_photographed' }],
    repeatCommand: ['.gc.command_queue.1', linked(repeatEntry)],
    lastPushedBoulder: '._bldrpush_oid', lastBoulderPushMessageMove: '._bldrpushtime',
    lastMonsterCombatNoiseMove: '.noisetime', lastMonsterCombatNoiseWasFar: '.far_noise',
    lastWarningWailMove: '.wailmsg', lastShopkeeperFollowMessageMove: '.followmsg',
    lastHitPosition: dualSync('gb.bhitpos', 'bhitpos', point),
    lastMonsterCorpseDestroyed: '.gd.disintegested',
    savedMealHungerCategory: {
        enc: g => g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null,
        dec: (w, ctx, g) => { g._saved_hs = w !== null; g._save_hs = w === null ? 0 : HUNGER.dec(w); },
    },
    lastShopkeeperPickComplaintMove: '._pickmovetime', deferredDecorPending: '.gd.decor_fumble_override',
    // makemon.c align_shift()'s cache is read only on the move it was made: on any other it is written neutral
    monsterAlignmentCacheMove: { enc: g => int64.enc(alignmentCache(g)[0]), dec: () => {} },
    monsterAlignmentCacheSpecialLevel: { enc: g => levelId.enc(alignmentCache(g)[1]?.dlevel), dec: () => {} },
    lastReportedBurden: '.u._oldcap', inventoryLetterCursor: '._lastinvnr',
    rememberedTravelTarget: ['.iflags.travelcc', { enc: cc => cc && cc.x > 0 ? point.enc(cc) : null, dec: w => w ? point.dec(w) : { x: 0, y: 0 } }],
    unsafeWaitWarningCount: '.gd.did_nothing_flag', unsafeSearchWarningCount: '.ga.already_found_flag',
}, { prefix: 'context.', auto: 'snake' });

// ── 12.2 HistoryState ──────────────────────────────────────────────────────
/** A C function-static the port keeps in a module, through that module's accessor. */
const moduleStaticAccessor = (accessor, codec) => ({ enc: (g, ctx) => codec.enc(accessor(), ctx), dec: (w, ctx) => { accessor(codec.dec(w, ctx)); } });
/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
export const HISTORY = mapped('historyState', {
    lastMessageKind: 'iflags.last_msg', lastHidingMonster: 'l.last_hider', whatDoesIntroShown: '_whatdoes_once',
    versionInformationInitialized: { enc: lua_version_known, dec: w => { if (w) get_lua_version(); } },
    simpleOptionsHelpEnabled: 'simple_options_help', warningArtifactVisibleMonsterCount: 'warn_obj_cnt',
    autoSelectHintWithoutConfirmationCount: 'ga.A_first_hint', autoSelectHintWithConfirmationCount: 'ga.A_second_hint',
    returningWeaponMessageCooldownMove: moduleStaticAccessor(mtoss_annoy_move, int64),
    elementalSiegeMessageCooldownMove: { enc: () => int64.enc(msgmv), dec: w => set_msgmv(Number(w)) },
    nextCleaverSweepDirection: moduleStaticAccessor(cleave_clockwise, schemaChoice('historyState', 'nextCleaverSweepDirection', [true, false])),
    pendingDelayedShapeChange: 'mvl_change',
    lastCannibalismCheckMove: moduleStaticAccessor(cannibal_check_move, int64),
    lastMentionedDecor: 'iflags.prev_decor', wishHistory: moduleStaticAccessor(wish_history_list, same),
}, bool);
export const GAME_LOG_ENTRY = mapped('gameLogEntry', {
    move: 'turn', text: ['text', nativeText], attributes: ['flags', bitNames('gameLogAttribute')],
});

// ── 9 Remaining level entities ─────────────────────────────────────────────
const typed = (types, codec) => ({
    enc: (trap, ctx) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(trap, ctx) : undefined,
    dec: (w, ctx, trap) => w === undefined ? undefined : codec.dec(w, ctx, trap, trap),
});
const DESTINATIONS = ['level teleporter', 'magic portal', 'trap door', 'hole'], PITS = ['pit', 'spiked pit'];
const field = (name, codec) => ({ enc: owner => codec.enc(owner[name]), dec: (w, ctx, owner) => { owner[name] = codec.dec(w); } });
/**
 * 9.1 — trap.launch and trap.vl are read according to the trap's type via `typed(types, codec)`
 * (gates on `types.includes(trapKey.enc(trap.ttyp))`): `DESTINATIONS` = `['level teleporter',
 * 'magic portal', 'trap door', 'hole']`, `PITS` = `['pit', 'spiked pit']`.
 */
export const TRAP = mapped('trapRecord', {
    id: coordId('trap', 'tx', 'ty'), type: ['ttyp', trapKey], position: coord('tx', 'ty'),
    destinationLevel: {
        enc: trap => DESTINATIONS.includes(trapKey.enc(trap.ttyp)) && trap.dst?.dlevel > 0 ? levelId.enc(trap.dst) : null,
        dec: (w, ctx, trap) => { trap.dst = w ? levelId.dec(w) : { dnum: -1, dlevel: -1 }; },
    },
    seen: 'tseen', triggeredOnce: 'once', madeByHero: 'madeby_u',
    // Above: `destinationLevel` gates on `DESTINATIONS = ['level teleporter','magic portal','trap door','hole']`
    // (`dst.dlevel > 0 ? levelId : null`; decodes null -> `{-1,-1}`); `typed(types, codec)` gates on
    // `types.includes(trapKey.enc(trap.ttyp))`; `PITS = ['pit','spiked pit']`; `field(name, codec)` reads/writes `owner[name]`.
    destinationPosition: typed(['teleportation trap'], {
        enc: trap => { const d = trap.teledest?.x >= 0 ? trap.teledest : trap.launch; return d?.x >= 0 ? point.enc(d) : undefined; },
        dec: (w, ctx, trap) => { trap.launch = trap.teledest = point.dec(w); },
    }),
    launchPosition: typed(['rolling boulder trap'], field('launch', point)),
    secondaryLaunchPosition: typed(['rolling boulder trap'], field('launch2', point)),
    adjacentPitMask: typed(PITS, field('conjoined', int)),
    noteIndex: typed(['squeaky board'], field('tnote', int)),
});
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
const hiddenPrefix = (fieldName, hidden) => ({
    enc: engr => engr[hidden] > 0 || engr[hidden + '_explicit'] ? nativeText.enc(' '.repeat(engr[hidden]) + engr[fieldName]) : undefined,
    dec: (w, ctx, engr) => {
        engr[hidden] = w === undefined ? 0 : nativeText.dec(w).length - engr[fieldName].length;
        engr[hidden + '_explicit'] = w !== undefined;
    },
});
export const ENGRAVING = mapped('engraving', {
    id: coordId('engraving', 'engr_x', 'engr_y'), position: coord('engr_x', 'engr_y'),
    type: ['engr_type', schemaChoice('engravingContext', 'type')], completionMove: 'engr_time',
    actualText: ['text', nativeText], rememberedText: ['remembered', nativeText], pristineText: ['pristine', nativeText],
    guardsObjects: 'guardobjects', wipeproof: 'nowipeout', read: 'eread', revealed: 'erevealed',
    // wiping hides leading blanks of the stored text (engr.off of them) until a level save re-exposes them;
    // Preserve explicit default members too: the kit's comparator does not expand these dynamic defaults.
    recoverableText: hiddenPrefix('text', 'off'), recoverableRememberedText: hiddenPrefix('remembered', 'remembered_off'),
});
/** 9.10 WaterLevelState: the Plane of Water's bubbles or the Plane of Air's clouds (mkmaze.js bubbles_state). */
const decodeBubbles = ({ bounds, bubbles, order }) => ({
    bounds: [bounds.lowX - 1, bounds.lowY - 1, bounds.highX + 1, bounds.highY + 1],
    bubbles: order.map(id => bubbles[id]).map(b => ({ x: b.origin[0], y: b.origin[1], ...b.velocity, bm: [b.width, b.height, ...b.rows] })),
});
export const waterLevel = {
    enc: (water, saved = null) => {
        const { bounds: [xmin, ymin, xmax, ymax], bubbles, hero } = saved
            ? { bounds: [saved.xmin, saved.ymin, saved.xmax, saved.ymax], bubbles: saved.records, hero: -1 }
            : bubbles_state(), id = i => `bubble:${i + 1}`;
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds: { lowX: xmin + 1, highX: xmax - 1, lowY: ymin + 1, highY: ymax - 1 },
            // bm is C's bitmap: width, height, then one row of bits per line
            bubbles: mapEntries(bubbles, (b, i) => [id(i), { id: id(i), origin: [b.x, b.y], velocity: { dx: b.dx | 0, dy: b.dy | 0 },
                width: b.bm[0], height: b.bm[1], rows: b.bm.slice(2, 2 + b.bm[1]) }]),
            order: bubbles.map((_, i) => id(i)), heroSteeringBubble: hero < 0 ? null : id(hero),
        };
    },
    toSnapshot: wire => {
        const { bounds: [xmin, ymin, xmax, ymax], bubbles: records } = decodeBubbles(wire);
        return { xmin, ymin, xmax, ymax, records };
    },
    dec: wire => bubbles_state({ ...decodeBubbles(wire), hero: wire.order.indexOf(wire.heroSteeringBubble) }),
};

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const TIMER_OBJECT = 3;
export const TIMER = mapped('timer', {
    id: ['tid', prefixed('timer')], deadline: 'timeout', action: 'func_index',
    target: {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.levelOfTimer(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (w, ctx, timer) => {
            const target = w.$ref && objectRef.dec(w, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: w.position[0] << 16 | w.position[1] };
        },
    },
}, 'same');

/**
 * 9.4 — the target's kind stands for LS_OBJECT / LS_MONSTER; the hero is monster 1.
 * `dec`: sets `type = isObject ? LS_OBJECT : LS_MONSTER`, `target = w.heroAttached ? ctx.game.youmonst :
 * (isObject ? objectRef : monsterRef).dec(w.target, ctx)`, mirroring `id: { a_obj: target, a_monst: target }`.
 */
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
        return { type: isObject ? LS_OBJECT : LS_MONSTER, id: { a_obj: target, a_monst: target }, range: w.radius, flags: 0, x: 0, y: 0, next: null };
    },
};

/** 9.6 — a worm's segments from its tail to the helper segment under its head. */
export const wormSegments = {
    enc: tail => members(tail, 'nseg').map(seg => [seg.wx, seg.wy]),
    dec: w => linkList(w.map(([wx, wy]) => ({ wx, wy, nseg: null })), 'nseg'),
};

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
const rectObj = rectangle('lx', 'hx', 'ly', 'hy', Object);
const REGION = mapped('region', {
    id: null, kind: constant('gas cloud'),
    rectangles: ['rects', listOf(rectObj)],
    attachment: {
        enc: (r, ctx) => r.attach_2_u ? { kind: 'hero' }
            : r.attach_2_m ? { kind: 'monster', monster: monsterRef.enc(ctx.monsterById(r.attach_2_m), ctx) } : { kind: 'none' },
        dec: (w, ctx, r) => {
            r.attach_2_u = w.kind === 'hero';
            r.attach_2_m = w.monster ? Number(w.monster.$ref.split(':').pop()) : 0;
        },
    },
    enterMessage: ['enter_msg', orNull(text, null)], leaveMessage: ['leave_msg', orNull(text, null)],
    expirationMove: ['ttl', {
        enc: (ttl, ctx) => ttl === -1 ? null : int64.enc(ctx.lastActive + ttl),
        dec: (w, ctx) => w === null ? -1 : Number(w) - ctx.lastActive,
    }],
    heroInside: { enc: r => !!(r.player_flags & REG_HERO_INSIDE), dec: (w, ctx, r) => { r.player_flags |= w && REG_HERO_INSIDE; } },
    blamedOnHero: { enc: r => !(r.player_flags & REG_NOT_HEROS), dec: (w, ctx, r) => { r.player_flags |= !w && REG_NOT_HEROS; } },
    monstersInside: countedList('monsters', 'n_monst', prefixed('monster'), { setCount: true }),
    visible: 'visible',
    displaySymbol: {
        enc: r => r.arg.a_int > 0 ? 'poison cloud' : 'cloud',
        dec: (w, ctx, r) => { r.glyph = cmap_to_glyph(mapSymbol.dec(w)); },
    },
    damage: 'arg.a_int',
    monsterRosterCapacity: {
        enc: (r, ctx) => ctx.current ? r.max_monst : r.n_monst,
        dec: (w, ctx, r) => { r.max_monst = w ?? r.n_monst; },
    },
}, bool);
export const region = {
    enc: (reg, ctx) => encode(REGION, reg, ctx),
    dec: (w, ctx) => {
        // region.c callback table: a gas cloud has only inside_gas_cloud (0) and expire_gas_cloud (1)
        const reg = decode(REGION, { player_flags: 0, expire_f: 1, can_enter_f: -1, enter_f: -1, can_leave_f: -1, leave_f: -1, inside_f: 0 }, w, ctx);
        const bound = (pick, side) => pick(...reg.rects.map(r => r[side]));
        reg.bounding_box = { lx: bound(Math.min, 'lx'), ly: bound(Math.min, 'ly'), hx: bound(Math.max, 'hx'), hy: bound(Math.max, 'hy') };
        reg.nrects = reg.rects.length;
        return reg;
    },
};

// ── 14 Presentation ────────────────────────────────────────────────────────
const portableSymbolSet = slot => ({
    enc: g => g.gs.symset[slot].name ?? null,
    dec: (name, ctx, g) => {
        if ((g.gs.symset[slot].name ?? null) !== name) {
            if (name) load_symset(name, slot);
            else { clear_symsetentry(slot, true); (slot ? init_rogue_symbols : init_primary_symbols)(); }
        }
        if (!slot) g._symsetLoaded = name;
    },
});
const BOULDER_IDX = SYM_OFFSETS.X + SYM_BOULDER;
const SYM_BY_IDX = new Map(LOADSYMS.filter(sp => sp.range !== 1).map(sp => [sp.idx, sp.name]));
const SYM_BY_NAME = new Map(LOADSYMS.filter(sp => sp.range !== 1).map(sp => [sp.name, sp.idx]));
const symbolOverrides = (fieldName, init) => ({
    enc: g => {
        const ov = g.go?.[fieldName] ?? [], b = g.go?.ov_primary_syms?.[BOULDER_IDX] || DEFAULT_BOULDER_CODE_POINT, out = [];
        for (const [idx, symbol] of SYM_BY_IDX) {
            if (idx === BOULDER_IDX) {
                if (fieldName === 'ov_rogue_syms' && (ov[idx] || 96) !== b) out.push({ symbol, codePoint: ov[idx] || 96 });
            } else if (ov[idx]) out.push({ symbol, codePoint: ov[idx] });
        }
        return out;
    },
    dec: (w, ctx, g) => {
        const b = g.go?.[fieldName]?.[BOULDER_IDX] || 0;
        init();
        if (b) g.go[fieldName][BOULDER_IDX] = b;
        for (const { symbol, codePoint } of w) {
            const idx = SYM_BY_NAME.get(symbol);
            if (idx === undefined) throw new Error(`livesnap: unknown symbol override ${symbol}`);
            g.go[fieldName][idx] = codePoint;
        }
    },
});
const DEF_WARN = [48, 49, 50, 51, 52, 53], ATTR_VALUES = [0, 1, 2, 3, 4, 5, 7];
// 14 DisplayOptionsPresentation — helper codecs:
//   - `portableSymbolSet(0/1)`: `gs.symset[slot].name` (`load_symset` or `clear_symsetentry` + `init_*_symbols` when changed).
//   - `boulderCodePoint`: `ov_primary_syms[BOULDER_IDX] || 96` (init both tables); `symbolOverrides`: skips BOULDER_IDX on primary.
//   - `warningCodePoints`: `gw.warnsyms ?? DEF_WARN` (6); `menuColorRules`: reversed `menu_colorings` + `color_attr_parse_str` + `regcomp`.
//   - `statusConditions`: `CONDTESTS`/`cond_enabled_arr()` -> `game._condEnabled`;
//     `statusHighlightRules`: `status_hilite_linestr_gather()` (js/botl.js) <-> `store_status_hilite()` (js/options.js).
const DEFAULT_BOULDER_CODE_POINT = 96, WARNING_CODE_POINT_COUNT = 6;
export const DISPLAY_OPTIONS = mapped('displayOptionsPresentation', {
    primarySymbolSet: portableSymbolSet(0), rogueSymbolSet: portableSymbolSet(1),
    boulderCodePoint: {
        enc: g => g.go?.ov_primary_syms?.[BOULDER_IDX] || DEFAULT_BOULDER_CODE_POINT,
        dec: (w, ctx, g) => {
            init_ov_primary_symbols(); init_ov_rogue_symbols();
            if (w !== DEFAULT_BOULDER_CODE_POINT) g.go.ov_primary_syms[BOULDER_IDX] = g.go.ov_rogue_syms[BOULDER_IDX] = w;
        },
    },
    primarySymbolOverrides: symbolOverrides('ov_primary_syms', init_ov_primary_symbols),
    rogueSymbolOverrides: symbolOverrides('ov_rogue_syms', init_ov_rogue_symbols),
    warningCodePoints: { enc: g => (g.gw?.warnsyms ?? DEF_WARN).slice(0, WARNING_CODE_POINT_COUNT), dec: (w, ctx, g) => { (g.gw ??= {}).warnsyms = w.slice(); } },
    persistentInventoryMode: ['iflags.perminv_mode', [0, 1, 2, 5, 6, 8]],
    menuHeadingColor: ['iflags.menu_headings.color', [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 8]],
    menuHeadingAttribute: ['iflags.menu_headings.attr', ATTR_VALUES],
    menuObjectSymbols: 'iflags.menuobjsyms',
    menuColorRules: {
        enc: g => (g.menu_colorings ?? []).toReversed().map(r => ({
            pattern: nativeText.enc(r.origstr ?? r.match.source),
            colorSpec: r.color === 8 && r.attr ? attr2attrname(r.attr)
                : clr2colorname(r.color) + (r.attr ? `&${attr2attrname(r.attr)}` : ''),
        })),
        dec: (w, ctx, g) => {
            g.menu_colorings = w.length ? w.toReversed().map(({ pattern, colorSpec }) => {
                const ca = {};
                if (!color_attr_parse_str(ca, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                const p = nativeText.dec(pattern);
                return { match: compilePortableGnuErePattern(p, ctx), color: ca.color, attr: ca.attr, origstr: p };
            }) : null;
        },
    },
    statusConditionSort: 'condmenu_sortorder',
    statusConditions: {
        enc: () => CONDTESTS.filter((_, i) => cond_enabled_arr()[i]).map(row => row[0]),
        dec: (keys, ctx, g) => { g._condEnabled = CONDTESTS.map(row => keys.includes(row[0])); },
    },
    statusLines: ['iflags.wc2_statuslines', [2, 3]],
    statusHighlightTurns: 'iflags.hilite_delta',
    statusHighlightRules: {
        enc: () => status_hilite_linestr_gather().map(line => line.str),
        dec: (rules, ctx, game) => {
            game.status_field_hilites = []; game.status_condition_hilites = [];
            for (const rule of rules) store_status_hilite(rule);
        },
    },
    persistentInventory: option('perm_invent'), useMenuColor: option('menucolors'), topScoresWindow: option('toptenwin'),
}, { auto: autoOption });
const COORD_DISPLAY = schemaChoice('mapWindowPresentation', 'coordinateDisplay', [...'nmcfs']);
export const MAP_WINDOW = mapped('mapWindowPresentation', {
    coordinateDisplay: ['iflags.getpos_coords', { enc: v => COORD_DISPLAY.enc(v || 'n'), dec: COORD_DISPLAY.dec }],
    locationFilter: 'iflags.getloc_filter',
    petHighlightAttribute: ['iflags.wc2_petattr', ATTR_VALUES],
    highlightPets: option('hilite_pet'), highlightObjectPiles: option('hilite_pile'),
    useLocationMenus: option('whatis_menu'), skipSimilarTerrain: option('whatis_moveskip'),
});

/** 3.5 ExclusionZone: lregion types LR_DOWNSTAIR.. in C's order. */
export const EXCLUSION_ZONE = mapped('exclusionZone', { type: 'zonetype', rectangle: rect });
