import * as C from './livesnap_codecs.js';
import * as Mon from './livesnap_monsters.js';
import { cemetery } from './livesnap_level_records.js';
import { game, idsOf } from './runtime.js';
import { ledger_no } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { bubbles_up } from './mkmaze.js';
import { quest_text_loaded } from './nhlib.js';
import { MSA_NONE, SHOPBASE } from './const.js';

// ── export ─────────────────────────────────────────────────────────────────
const u64Hex = { enc: word => word.toString(16).padStart(16, '0'), dec: hex => BigInt(`0x${hex}`) };
const isaac64Stream = C.recordOf(u64Hex, {
    algorithm: ['', C.constant('isaac64')],
    algorithmVersion: ['', C.constant(1)],
    wordEncoding: ['', C.constant('u64-lower-hex-16')],
    accumulator: 'a',
    lastResult: 'b',
    counter: 'c',
    remaining: ['n', C.int],
    memory: ['m', C.listOf(u64Hex)],
    results: ['r', C.listOf(u64Hex)],
});
/** The seed as init_isaac64() feeds it: eight little-endian bytes (rnd.c:43). */
const SEED_BYTES = 8, BITS_PER_BYTE = 8, BYTE_MASK = 0xffn;
const littleEndianSeedBytes = seed => Array.from({ length: SEED_BYTES }, (_, byteIndex) =>
    Number((BigInt(seed) >> BigInt(BITS_PER_BYTE * byteIndex)) & BYTE_MASK));

export function exportPortablePrngStreams() {
    const reseededLuaStream = isaac64_init(littleEndianSeedBytes(game.currentSeed));
    return {
        core: isaac64Stream.enc(game.coreCtx), display: isaac64Stream.enc(game.dispCtx),
        lua: isaac64Stream.enc(reseededLuaStream),
    };
}

export function restorePrng(rng) {
    game.coreCtx = isaac64Stream.dec(rng.core);
    game.dispCtx = isaac64Stream.dec(rng.display);
}

// ── 11 dungeon, knowledge, progress, overlays ──────────────────────────────
// ── 11.1 DungeonState ──────────────────────────────────────────────────────
/** The C variables that name special levels, by their levelAnchors field. */
const LEVEL_ANCHORS = C.fieldsOf(C.levelId, {
    airPlane: "air_level", asmodeus: "asmodeus_level",
    astralPlane: "astral_level", baalzebub: "baalzebub_level",
    bigRoom: "bigroom_level", castle: "stronghold_level",
    earthPlane: "earth_level", fakeWizardPortal: "portal_level",
    firePlane: "fire_level", juiblex: "juiblex_level",
    knox: "knox_level", medusa: "medusa_level",
    oracle: "oracle_level", orcus: "orcus_level",
    rogueLevel: "rogue_level", sanctum: "sanctum_level",
    valley: "valley_level", waterPlane: "water_level",
    wizardTower1: "wiz1_level", wizardTower2: "wiz2_level", wizardTower3: "wiz3_level",
    minesEnd: "mineend_level", sokobanEnd: "sokoend_level",
    questHome: "qstart_level", questLocate: "qlocate_level", questGoal: "nemesis_level",
}, '', null);
const dungeonKey = { enc: C.dungeonName, dec: (wire, ctx) => ctx.game.dungeons.findIndex((_, dnum) => C.dungeonName(dnum) === wire) };
const DUNGEON_NUMBERS = [
    ['mainDungeon', '', C.constant('The Dungeons of Doom')],
    ['minesDungeon', 'mines_dnum', dungeonKey],
    ['questDungeon', 'quest_dnum', dungeonKey],
    ['sokobanDungeon', 'sokoban_dnum', dungeonKey],
    ['tutorialDungeon', 'tutorial_dnum', dungeonKey],
    ['towerDungeon', 'tower_dnum', dungeonKey],
];

/** A branch end that was never attached to a level has dlevel 0. */
const endpoint = {
    wireDefaults: wire => wire.kind === 'unplaced' ? {} : { position: null },
    enc: lev => lev.dlevel ? { kind: 'level', level: C.levelId.enc(lev), position: null } : { kind: 'unplaced' },
    dec: wire => C.levelId.dec(wire.level ?? null),
};
/**
* The Fort Ludios portal's near end floats until its level is made.
* Section 11.1 tables (all decoded by `importDungeon()`): `DUNGEON` (`displayName` via `dungeonName`,
* `proto`, `bonesKey` char<->code, `fillLevel`, `themedRooms`, entry/reached/count/ledgerStart/depthStart,
* alignment, `flags.*` booleans), `BRANCH`, `SPECIAL_LEVEL`, `LEVEL_ANCHORS` (26 `*_level` via `levelId`),
* and `DUNGEON_NUMBERS` (`*_dnum` via `dungeonKey`, `mainDungeon` `'The Dungeons of Doom'`).
*/
const UNPLACED_LUDIOS_DLEVEL = 18;
const floatingEndpoint = {
    ...endpoint,
    enc: (branch, ctx) => branch.end1_floating ? { kind: 'unplaced' } : endpoint.enc(branch.end1, ctx),
    dec: (wire, ctx, branch) => {
        branch.end1_floating = wire.kind === 'unplaced';
        branch.end1 = branch.end1_floating ? { dnum: 0, dlevel: UNPLACED_LUDIOS_DLEVEL } : endpoint.dec(wire);
    },
};

const DUNGEON_FLAGS = { hellish: true, mazeLike: "maze_like", rogueLike: "rogue_like", unconnected: true };
const DUNGEON = [
    ...C.fieldsOf(C.int, {
        displayName: ["", C.derived((dungeon, ctx) => C.dungeonName(ctx.game.dungeons.indexOf(dungeon)))],
        prototype: ["proto", C.text], bonesKey: ["boneid", C.charCodeOrEmpty],
        fillLevel: ["fill_lvl", C.text], themedRooms: ["themerms", C.text],
        entryLevelNumber: "entry_lev", reachedLevelNumber: "dunlev_ureached",
        levelCount: "num_dunlevs",
        ledgerStart: "ledger_start", depthStart: "depth_start",
    }),
    ...C.fieldsOf(C.bool, { alignment: ["align", C.alignMask], ...DUNGEON_FLAGS }, 'flags'),
];
const BRANCH = C.fields({
    id: C.prefixed('branch'),
    endpointA: ["", floatingEndpoint], endpointB: ["end2", endpoint],
    type: C.choice(["stairs","no endpoint A","no endpoint B","portal"]),
    endOrientation: ["end1_up", C.choicePairs([["endpoint A upward", 1], ["endpoint B upward", 0]])],
});
const SPECIAL_LEVEL = C.fields({
    key: ["proto", C.text], level: ["dlevel", C.levelId],
    bonesKey: ["boneid", C.charCodeOrEmpty], variantCount: ["rndlevs", C.int],
    alignment: ["flags.align", C.alignMask],
    flags: ["flags", C.recordOf(C.bool, { town: true, ...DUNGEON_FLAGS })],
});

export const LFILE_EXISTS = 4;
const VISITED = 1;
const themeAlignment = C.choicePairs([['lawful', 'law'], ['neutral', 'neutral'], ['chaotic', 'chaos']]);
const DUNGEON_META = [
    ...DUNGEON_NUMBERS,
    ...C.fields({
        levelAnchors: ['', C.record(LEVEL_ANCHORS)],
        planeBubbleTraversal: ['', C.moduleVariable(bubbles_up, C.choicePairs([['forward', true], ['reverse', false]]))],
        invocationPosition: ['svi.inv_pos', {
            enc: pos => pos?.x ? C.point.enc(pos) : null,
            dec: wire => wire ? C.point.dec(wire) : { x: 0, y: 0 },
        }],
    }),
];

export function exportDungeonState(ctx) {
    const branches = game._dungeon_branches.map(right => C.encode(BRANCH, right, ctx));
    // The dictionary's insertion order can differ from the traversal order (floating branches).
    const traversal = idsOf(branches);
    const unchanged = game._livesnapBranchTraversal === traversal.join();
    const branchRecords = unchanged ? game._livesnapBranchKeys.map(id => branches.find(entry => entry.id === id)) : branches;
    const specialLevels = C.mapEntries(game._sp_levchn, (s, i) => [`special:${i + 1}`, C.encode(SPECIAL_LEVEL, s, ctx)]);
    const generated = new Set([...ctx.views.keys(),
        ...keys(game.level_info ?? {}).filter(l => game.level_info[l].flags & VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: C.mapEntries(game.dungeons, (d, dnum) => [C.dungeonName(dnum), {
            ...C.encode(DUNGEON, d, ctx),
            // nhlib.lua's shuffled align[], once makerooms() has loaded this dungeon's themed rooms
            themedRoomsAlignmentOrder: game._luathemes_loaded?.[dnum] ? game._themedAlign.map(themeAlignment.enc) : null,
        }]),
        // C sorts a branch whose near end is not placed yet after all the others
        branches: C.keyRecordsById(branchRecords),
        branchOrder: unchanged ? traversal
            : idsOf(branches.toSorted((a, b) => Number(a.endpointA.kind === 'unplaced') - Number(b.endpointA.kind === 'unplaced'))),
        specialLevels, specialLevelOrder: keys(specialLevels),
        generatedLevels: C.mapEntries([...generated], ledger => [`level:${ledger}`, {
            level: `level:${ledger}`, address: Mon.levelAddress.enc(C.ledgerLevel(ledger), ctx),
            visited: !!(game.level_info?.[ledger]?.flags & VISITED), partExists: ctx.views.has(ledger),
            annotation: C.optionalText.enc(game._level_custom?.[levelKey(C.ledgerLevel(ledger))]),
        }]),
        ...C.encode(DUNGEON_META, game, ctx),
    };
}

export function restoreDungeonMetadata(ctx) {
    const { dungeon, knowledge } = ctx.global;
    // Each dungeon tracks whether its themes are loaded. The first
    // loaded dungeon supplies the alignment order shared by all of them.
    let themedAlignments;
    game._luathemes_loaded = {};
    game.dungeons.forEach((rec, dnum) => {
        const saved = dungeon.dungeons[C.dungeonName(dnum)];
        C.decode(DUNGEON, rec, saved, ctx);
        if (saved.themedRoomsAlignmentOrder) game._luathemes_loaded[dnum] = true;
        themedAlignments ??= saved.themedRoomsAlignmentOrder;
    });
    if (themedAlignments) game._themedAlign = themedAlignments.map(themeAlignment.dec);
    game._dungeon_branches = dungeon.branchOrder.map(id => C.decode(BRANCH, {}, dungeon.branches[id], ctx));
    game._livesnapBranchKeys = keys(dungeon.branches);
    game._livesnapBranchTraversal = dungeon.branchOrder.join();
    game._sp_levchn = dungeon.specialLevelOrder.map(id => C.decode(SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    C.decode(DUNGEON_META, game, dungeon, ctx);
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    const genLevels = values(dungeon.generatedLevels);
    game.level_info = C.mapEntries(genLevels, l => [l.address.ledger, { flags: (l.visited && VISITED) | (l.partExists && LFILE_EXISTS) }]);
    game._mapseen_features = {};
    game._level_msrooms = {};
    game._level_custom = {};
    for (const [, table] of OVERVIEW_FLAGS) game[table] = {};
    game._mapseen_entries = values(knowledge.levelOverview).map(mem => {
        const seen = C.decode(LEVEL_MEMORY, { feat: {}, flags: {} }, { ...mem, rooms: mem.rooms.filter(room => room.room !== null) }, ctx);
        seen.anonymousRoomMemory = mem.rooms.filter(room => room.room === null);
        if (seen.br) seen.br = game._dungeon_branches.find(entry => entry.id === seen.br.id);
        const key = levelKey(seen.lev);
        game._mapseen_features[key] = { ...seen.feat, ...C.pick(seen.flags, ['oracle', 'castle', 'castletune', 'ludios']) };
        game._level_msrooms[key] = seen.msrooms;
        if (seen.custom != null) game._level_custom[key] = seen.custom;
        for (const [flag, table] of OVERVIEW_FLAGS) game[table][key] = seen.flags[flag];
        return assign(seen, seen.lev);
    });
    for (const l of genLevels) if (l.annotation != null)
        game._level_custom[levelKey(C.ledgerLevel(l.address.ledger))] = C.nativeText.dec(l.annotation);
}

const { keys, values, assign } = Object;

// ── 11.2 KnowledgeState ────────────────────────────────────────────────────
const roomType = C.vocabulary.roomType;
/** cmd.js _mapseen_feat() reports a shop without its shopkeeper as SHOPBASE - 1. */
const UNTENDED_SHOP = SHOPBASE - 1;
const shopType = { enc: value => value === UNTENDED_SHOP ? 'untended' : roomType.enc(value),
    dec: wire => wire === 'untended' ? UNTENDED_SHOP : roomType.dec(wire) };
const LEVEL_MEMORY_FLAGS = C.fieldsOf(C.flag, {
    notReachable: "unreachable", forgotten: "forgot",
    knownBones: "knownbones", oracle: true,
    sokobanSolved: "sokosolved", bigRoom: "bigroom",
    castle: true, castleTuneKnown: "castletune",
    valley: true, sanctum: "msanctum",
    ludios: true, rogueLevel: "roguelevel",
    questSummons: "quest_summons", questing: true,
    vibratingSquare: "vibrating_square",
});
// The port keeps mapseen's flags (all LEVEL_MEMORY_FLAGS except `oracle`) in `_level_<table>` maps.
const tableNames = { unreachable: 'notreachable', sokosolved: 'soko_solved' };
const OVERVIEW_FLAGS = LEVEL_MEMORY_FLAGS.filter(([, flag]) => flag !== 'oracle')
    .map(([, flag]) => [flag, '_level_' + (tableNames[flag] ?? flag)]);

/** The port keeps a level's #annotate text in game._level_custom["dnum:dlevel"] (dungeon.js). */
const levelKey = ({ dnum, dlevel }) => `${dnum}:${dlevel}`;
function overviewEntry(seen, ctx) {
    const ledger = ledger_no(seen);
    const key = levelKey(seen), feat = game._mapseen_features?.[key] ?? seen.feat ?? {};
    const flags = { ...seen.flags, oracle: feat.oracle };
    for (const [flag, table] of OVERVIEW_FLAGS)
        flags[flag] = game[table]?.[key] ?? seen.flags?.[flag];
    const memory = C.encode(LEVEL_MEMORY, {
        // The mapseen entry already has the dnum and dlevel needed by the level codec.
        ...seen, lev: seen, feat, flags,
        custom: game._level_custom?.[key], msrooms: game._level_msrooms?.[key],
        // FIELDS 11.2: recalc_mapseen has not necessarily cloned this cemetery yet.
        final_resting_place: seen.final_resting_place ?? ctx.views.get(ledger)?.level?.bonesinfo,
    }, ctx);
    memory.rooms.push(...seen.anonymousRoomMemory ?? []);
    return [`level:${ledger}`, memory];
}

const LEVEL_MEMORY = C.fields({
    level: ["lev", C.levelId],
    features: ["feat", C.recordOf(C.int, {
        fountains: "nfount", sinks: "nsink",
        altars: "naltar", thrones: "nthrone",
        graves: "ngrave", trees: "ntree",
        water: C.int, lava: C.int, ice: C.int,
        shops: "nshop", temples: "ntemple",
        altarAlignment: ["msalign", C.orNull(C.choice([null, 'chaotic', 'neutral', 'lawful']), MSA_NONE), null],
        shopType: ["shoptype", C.orNull(shopType, 0), null],
    })],
    flags: C.record(LEVEL_MEMORY_FLAGS),
    customName: ["custom", C.optionalText, null],
    rooms: ["msrooms", {
        enc: rooms => Object.entries(rooms ?? {}).flatMap(([slot, room]) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: wire => wire.reduce((rooms, { room, seen, untended }) => {
            rooms[C.idNum(room)] = { seen, untended };
            return rooms;
        }, []),
    }, []],
    finalRestingPlaces: ["final_resting_place", cemetery, []],
    knownBranch: ["br.id", C.orNull(C.prefixed('branch')), null],
});

export const overview = ctx => C.mapEntries((game._mapseen_entries ?? []).filter(seen => !seen.duplicate), seen => overviewEntry(seen, ctx));
