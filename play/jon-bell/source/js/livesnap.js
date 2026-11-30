// livesnap.js — the portable JSON save (phase2/state/FIELDS.md).
//
// exportRecord() projects the running game onto a mazes-phase2-session-3
// record; importRecord() rebuilds a game from one.  Both walk the field tables
// of livesnap_fields.js; this file holds what is not a field of one record:
// the envelope and manifest, which entity belongs to which part, the ordered
// chains, and the rebuild steps of an import.
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import { game } from './gstate.js';
import { ledger_no, In_hell } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { COLNO, ROWNO, MAXNROFROOMS, MAX_NUM_WORMS, VISITED, LFILE_EXISTS, MV_KNOWS_EGG, NHCORE_ENTER_TUTORIAL, In_mines, In_sokoban, Is_knox_level } from './const.js';
import { GameMap } from './game.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import { permonstTemplate } from './makemon.js';
import { clear_level_structures, _engr_map } from './mklev.js';
import { vision_reset } from './vision.js';
import { docrt, _show_remembered_glyph, show_glyph_cell } from './display.js';
import {
    encode, decode, registry, int64, orNull, ledgerLevel, point, chain, ref, entityId, objectSlot, objectKey, monsterKey, enumOf,
} from './livesnap_codecs.js';
import { MKOBJ_OC_PROB, MKOBJ_OC_CLASS, MKOBJ_OC_COLOR, MKOBJ_OCLASS_PROB_TOTALS } from './mkobj_data.js';
import { MKOBJ_OC_MATERIAL } from './mkobj_erosion_meta.js';
import { OC_DESCR } from './oc_descr_data.js';
import { OC_DIR } from './nhlobj.js';
import { bubbles_up } from './mkmaze.js';
import { quest_text_loaded } from './nhlib.js';
import { light_chain, lights_rest_snapshot } from './light.js';
import { worms_save_snapshot, worms_rest_snapshot, place_wsegs } from './worm.js';
import { regions_save_snapshot, regions_rest_snapshot } from './region.js';
import { topline_started } from './display.js';
import { isWanNothingNodir, object_tough, object_runtime_rest_snapshot } from './o_init.js';
import {
    HERO, IDENTITY, TIME, PLAYER, GAMEPLAY_FLAGS, MONSTER, object, levelAddress,
    mapCell, MAP_DEFAULTS, glyph, drawnGlyph, LEVEL_FLAGS, arrivalDestination, ROOM, STAIRWAY, HERO_TRACK,
    DUNGEON, BRANCH, SPECIAL_LEVEL, LEVEL_ANCHORS, DUNGEON_NUMBERS, LEVEL_MEMORY, OBJECT_KNOWLEDGE,
    QUEST, ARTIFACT, MONSTER_VITALITY, KILLER, DELAYED_KILLER, objectDirection, ZAP_DIRECTIONS, COMMAND_CONTEXT, GAME_LOG_ENTRY,
    TRAP, TRAP_SHELL, ENGRAVING, TIMER, lightSource, wormSegments, region, MAP_WINDOW, DISPLAY_OPTIONS, EXCLUSION_ZONE,
} from './livesnap_fields.js';

/** C keeps subrooms after the main rooms: rooms[MAXNROFROOMS + 1 ..]. */
const SUBROOM_BASE = MAXNROFROOMS + 1;
const RULESET = { name: 'NetHack', version: '5.0.0', variant: 'upstream' };
const CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];

// ── schema defaults ────────────────────────────────────────────────────────
// The schema marks every defaultable property; canonical JSON leaves those
// out.  withDefaults(value, node, false) removes them, (…, true) puts them back.
const resolve = node => node?.$ref ? { ...resolve(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined } : node;
const typeOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function inArm(value, node) {
    const arm = resolve(node);
    if (arm.type && ![arm.type].flat().some(type => type === typeOf(value) || type === 'integer' && typeOf(value) === 'number')) return false;
    if ('const' in arm) return arm.const === value;
    if (arm.enum) return arm.enum.includes(value);
    if (typeOf(value) !== 'object') return true;
    return (arm.required ?? []).every(key => key in value)
        && Object.entries(arm.properties ?? {}).every(([key, property]) => !(key in value)
            || typeOf(value[key]) === 'object' || inArm(value[key], { ...resolve(property), oneOf: undefined, anyOf: undefined }));
}
function withDefaults(value, node, expand) {
    let at = resolve(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);) at = resolve(arms.find(arm => inArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value)) return at?.items ? value.map(item => withDefaults(item, at.items, expand)) : value;
    if (typeOf(value) !== 'object') return value;
    const out = {}, properties = at?.properties ?? {};
    for (const [key, property] of Object.entries(properties)) {
        const isDefault = property['x-livesnap-default'] === true;
        if (key in value) {
            const member = withDefaults(value[key], property, expand);
            if (expand || !isDefault || JSON.stringify(member) !== JSON.stringify(property.default)) out[key] = member;
        } else if (expand && isDefault) out[key] = structuredClone(property.default);
    }
    for (const key of Object.keys(value))
        if (!(key in properties)) out[key] = withDefaults(value[key], at?.additionalProperties, expand);
    return out;
}

// ── export ─────────────────────────────────────────────────────────────────
const hex64 = word => word.toString(16).padStart(16, '0');
function rngStream(context) {
    return {
        algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
        accumulator: hex64(context.a), lastResult: hex64(context.b), counter: hex64(context.c),
        remaining: context.n, memory: context.m.map(hex64), results: context.r.map(hex64),
    };
}
/** The seed as init_isaac64() feeds it: eight little-endian bytes (rnd.c:43). */
const seedBytes = seed => Array.from({ length: 8 }, (_, i) => Number((BigInt(seed) >> BigInt(8 * i)) & 0xffn));

// A level, in play or stored, as the bundle savelev() files: the current
// level's pieces are fields of `game`, a stored level's are in game.levelStore.
const LEVEL_PIECES = ['level', 'stairs', 'fmon', 'fobj', 'ftrap', 'updest', 'dndest', 'exclusion_zones', 'billobjs'];
function levelViews() {
    const current = Object.fromEntries(LEVEL_PIECES.map(piece => [piece, game[piece]]));
    const views = new Map([...game.levelStore ?? []].map(([ledger, view]) => [ledger, { ...view, stored: true }]));
    return views.set(ledger_no(game.u.uz), {
        ...current, omoves: game.moves, track: game._track, engravings: _engr_map,
        worms: worms_save_snapshot(), regions: { ...regions_save_snapshot(), current: true },
        timers: members(game.gt?.timer_base, 'next'), light_sources: members(light_chain(), 'next'),
    });
}

const members = (head, next) => { const list = []; for (let at = head; at; at = at[next]) list.push(at); return list; };
/** Every object of a chain with everything inside it, each mapped to its owning part. */
function ownObjects(ctx, part, head) {
    for (const obj of members(head, 'nobj')) {
        ctx.partOf.set(obj, part);
        ownObjects(ctx, part, obj.cobj);
    }
}
function ownMonsters(ctx, part, head) {
    for (const mon of members(head, 'nmon')) {
        ctx.partOf.set(mon, part);
        ownObjects(ctx, part, mon.minvent);
    }
}
/** The records of the entities `part` owns, keyed by id. */
const entities = (ctx, part, kind, codec) => Object.fromEntries([...ctx.partOf]
    .filter(([entity, owner]) => owner === part && kind in entity)
    .map(([entity]) => [entityId(kind === 'o_id' ? 'object' : 'monster', entity), codec(entity, ctx)]));
const keyed = (records) => Object.fromEntries(records.map(record => [record.id, record]));
const ids = records => records.map(record => record.id);

/** MapColumns and the cell memory: one array per field, constant columns left out. */
function mapDocument(level, ctx) {
    const cells = [], rememberedGlyph = [], lastSeenTerrain = [];
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 0; x < COLNO; x++) {
            const loc = level.locations[x][y];
            cells.push(mapCell.enc(loc));
            rememberedGlyph.push(glyph.enc(loc.remembered_glyph, { ...ctx, loc }));
            lastSeenTerrain.push(mapCell.terrainKey(loc.lastseentyp));
        }
    }
    const fields = [...new Set(cells.flatMap(Object.keys))];
    const initial = field => field in MAP_DEFAULTS ? MAP_DEFAULTS[field] : false;
    const columns = Object.fromEntries(fields.map(field =>
        [field, cells.map(cell => field in cell ? cell[field] : initial(field))]));
    const varies = ([field, column]) => column.some(value => value !== initial(field));
    return {
        width: COLNO, height: ROWNO, cellOrder: 'row-major-yx',
        columns: Object.fromEntries(Object.entries(columns).filter(varies)),
        memory: {
            ...rememberedGlyph.some(seen => seen.kind !== 'unexplored') && { rememberedGlyph },
            ...varies(['terrain', lastSeenTerrain]) && { lastSeenTerrain },
        },
    };
}

/** The level's wall glyph family (display.c back_to_glyph). */
const wallSet = uz => In_mines(uz) ? 'Mines' : In_hell(uz) ? 'Gehennom' : Is_knox_level(uz) ? 'Fort Ludios'
    : In_sokoban(uz) ? 'Sokoban' : 'main';

function levelDocument(ledger, view, base) {
    const part = `level:${ledger}`, uz = ledgerLevel(ledger), { level } = view;
    const ctx = { ...base, part, wallSet: wallSet(uz) };
    const rooms = [...level.rooms.slice(0, level.nroom), ...(level._subrooms ?? []).slice(0, level._nsubroom | 0)];
    ctx.roomIds = new Map(rooms.map((room, i) => [room, `room:${i < level.nroom ? i : SUBROOM_BASE + i - level.nroom}`]));
    const roomRecords = rooms.map(room => ({ ...encode(ROOM, room, ctx), id: ctx.roomIds.get(room) }));
    const stairs = members(view.stairs, 'next').map(stair => encode(STAIRWAY, stair, ctx));
    const traps = members(view.ftrap, 'ntrap').map(trap => encode(TRAP, trap, ctx));
    // the port's engraving table is in creation order; C's chain has the newest first
    const engravings = [...view.engravings ?? []].reverse().map(([at, engr]) => {
        const [engr_x, engr_y] = at.split(',').map(Number);
        return encode(ENGRAVING, { ...engr, engr_x, engr_y }, ctx);
    });
    const lights = ctx.lights.filter(light => light.part === part).map(light => light.record);
    const worms = (view.worms?.wtails ?? []).flatMap((tail, n) => tail ? [{
        id: `worm:${n}`, monster: ref('monster').enc(members(view.fmon, 'nmon').find(mon => mon.wormno === n), ctx),
        segments: wormSegments.enc(tail), nextGrowthMove: int64.enc(view.worms.wgrowtime[n]),
    }] : []);
    const live = view.regions?.regions?.slice(0, view.regions.n_regions) ?? [];
    const regions = live.map((reg, i) => ({ id: `region:${i + 1}`,
        ...region.enc(reg, { ...ctx, lastActive: view.omoves, current: !!view.regions.current }) }));
    const piles = [];
    for (let y = 0; y < ROWNO; y++)
        for (let x = 0; x < COLNO; x++)
            if (level.levelObjects[x][y]) piles.push({ at: [x, y], objects: chain('object', 'nexthere').enc(level.levelObjects[x][y]) });
    return {
        format: 'nethack-livesnap-level-1', schemaVersion: 1, ruleset: RULESET, partId: part, levelId: part,
        identity: levelAddress.enc(uz, ctx),
        lastActiveMove: int64.enc(view.omoves),
        regionAllocationCapacity: view.regions?.current ? view.regions.max_regions | 0 : live.length,
        // save.c:570: a stored level keeps stasis_until relative to the move it was left on
        flags: encode(LEVEL_FLAGS, { ...level.flags, stasis_until: (level.flags.stasis_until | 0) + (view.stored ? view.omoves : 0) }, ctx),
        arrival: { upDestination: arrivalDestination.enc(view.updest, ctx), downDestination: arrivalDestination.enc(view.dndest, ctx) },
        map: mapDocument(level, ctx),
        doors: level.doors.slice(0, level.doorindex).map(point.enc),
        rooms: keyed(roomRecords), roomOrder: ids(roomRecords),
        entities: {
            monsters: entities(ctx, part, 'm_id', (mon) => encode(MONSTER, mon, ctx)),
            objects: entities(ctx, part, 'o_id', (obj) => object.enc(obj, ctx)),
            traps: keyed(traps), engravings: keyed(engravings), stairs: keyed(stairs), regions: keyed(regions),
            lightSources: keyed(lights), worms: keyed(worms),
            cemetery: [], shopDamage: [],
        },
        ordering: {
            monsters: chain('monster', 'nmon').enc(view.fmon),
            floorObjects: chain('object', 'nobj').enc(view.fobj),
            buriedObjects: chain('object', 'nobj').enc(level.buriedobjlist),
            piles, traps: ids(traps), engravings: ids(engravings), stairs: ids(stairs), regions: ids(regions),
            lightSources: ids(lights), worms: ids(worms),
        },
        exclusions: (view.exclusion_zones ?? []).map(zone => encode(EXCLUSION_ZONE, zone, ctx)),
        heroTrack: encode(HERO_TRACK, view.track, ctx),
        waterLevel: null,
        specialState: { kind: 'none', data: {} },
        extensions: {},
    };
}

// ── 11 dungeon, knowledge, progress, overlays ──────────────────────────────
const THEME_ALIGNMENTS = { law: 'lawful', neutral: 'neutral', chaos: 'chaotic' };
function dungeonState(views, ctx) {
    const branches = game._dungeon_branches.map(branch => encode(BRANCH, branch, ctx));
    const specials = game._sp_levchn.map((special, i) => [`special:${i + 1}`, encode(SPECIAL_LEVEL, special, ctx)]);
    const generated = new Set([...views.keys(),
        ...Object.keys(game.level_info ?? {}).filter(ledger => game.level_info[ledger].flags & VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: Object.fromEntries(game.dungeons.map((dungeon, dnum) => [dungeon.dname, {
            ...encode(DUNGEON, dungeon, ctx),
            // nhlib.lua's shuffled align[], once makerooms() has loaded this dungeon's themed rooms
            themedRoomsAlignmentOrder: game._luathemes_loaded?.[dnum] ? game._themedAlign.map(name => THEME_ALIGNMENTS[name]) : null,
        }])),
        // C sorts a branch whose near end is not placed yet after all the others
        branches: keyed(branches), branchOrder: ids([...branches].sort((a, b) => (a.endpointA.kind === 'unplaced') - (b.endpointA.kind === 'unplaced'))),
        specialLevels: Object.fromEntries(specials), specialLevelOrder: specials.map(([id]) => id),
        generatedLevels: Object.fromEntries([...generated].map(ledger => [`level:${ledger}`, {
            level: `level:${ledger}`, address: levelAddress.enc(ledgerLevel(ledger), ctx),
            visited: !!(game.level_info?.[ledger]?.flags & VISITED), partExists: views.has(ledger),
            annotation: game._mapseen_entries?.find(seen => ledger_no(seen) === ledger)?.custom ?? null,
        }])),
        ...encode(DUNGEON_NUMBERS, game, ctx),
        levelAnchors: encode(LEVEL_ANCHORS, game, ctx),
        planeBubbleTraversal: bubbles_up() ? 'forward' : 'reverse',
        invocationPosition: game.svi?.inv_pos?.x ? point.enc(game.svi.inv_pos) : null,
    };
}

/** The game's per-type columns (_oc_name_known[otyp], ...) read as one row for `otyp`. */
const objectRow = otyp => new Proxy(game, { get: (g, column) => g[column]?.[otyp] });
function knowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: Object.keys(game._disco ?? {}).map(Number).sort((a, b) => a - b)
            .flatMap(oclass => game._disco[oclass].filter(Boolean).map(objectKey.enc)),
        objectTypeKnowledge: Object.fromEntries(registry.enums.object.map(({ key, cIndex }) =>
            [key, encode(OBJECT_KNOWLEDGE, objectRow(cIndex), ctx)])),
        levelOverview: Object.fromEntries((game._mapseen_entries ?? []).map(seen => {
            const lev = { dnum: seen.dnum, dlevel: seen.dlevel }, level = `level:${ledger_no(lev)}`;
            return [level, { ...encode(LEVEL_MEMORY, { ...seen, lev }, ctx), finalRestingPlaces: [] }];
        })),
        eggKnowledge: Object.fromEntries(registry.enums.monster.filter(({ cIndex }) =>
            game.mvitals?.[cIndex]?.mvflags & MV_KNOWS_EGG).map(({ key }) => [key, true])),
        extensions: {},
    };
}

function progressState(ctx) {
    const killer = game.svk?.killer;
    return {
        quest: encode(QUEST, game.quest_status, ctx),
        artifacts: Object.fromEntries(registry.enums.artifact.map(({ key, cIndex }) =>
            [key, encode(ARTIFACT, game._artiexist?.[cIndex] ?? {}, ctx)])),
        artifactDiscoveryOrder: (game._artidisco ?? []).filter(Boolean).map(enumOf('artifact').enc),
        monsterVitality: Object.fromEntries(registry.enums.monster.map(({ key, cIndex }) =>
            [key, encode(MONSTER_VITALITY, game.mvitals?.[cIndex] ?? {}, ctx)])),
        remainingOracles: (game.oracle_flg > 0 ? game.oracle_loc.slice(0, game.oracle_cnt) : [])
            .map(oracle => oracle.special ? 'scornful oracle' : `oracle ${oracle.index}`),
        castleTune: game._tune ?? '',
        immediateKiller: killer?.name ? encode(KILLER, killer, ctx) : null,
        delayedKillers: members(killer?.next, 'next').map(delayed => encode(DELAYED_KILLER, delayed, ctx)),
        extensions: {},
    };
}

const WAN_NOTHING = objectKey.dec('wand of nothing');
const ZAP_CLASSES = ['wand', 'spellbook'];
/** The mutable part of one object-table slot (o_init.c shuffles and gem probabilities). */
function objectDefinition({ cIndex, class: oclass }) {
    const shown = game._objDescrIdx?.[cIndex] ?? cIndex;
    return {
        unidentifiedDescription: OC_DESCR[shown] ?? null,
        color: enumOf('color').enc(game._objColors?.[cIndex] ?? MKOBJ_OC_COLOR[cIndex]),
        material: enumOf('material').enc(MKOBJ_OC_MATERIAL[cIndex]),
        tough: object_tough(cIndex),
        generationProbability: MKOBJ_OC_PROB[cIndex],
        directionBehavior: objectDirection.enc(cIndex === WAN_NOTHING && isWanNothingNodir() ? 1 : OC_DIR[cIndex], ZAP_CLASSES.includes(oclass)),
        descriptionSource: shown === cIndex ? null : objectSlot.enc(shown),
    };
}
function staticOverlays() {
    return {
        fruits: members(game.ffruit, 'nextf').map(fruit => ({ id: `fruit:${fruit.fid}`, name: fruit.fname })).reverse(),
        objectDefinitions: Object.fromEntries(registry.enums.object.map(entry => [entry.key, objectDefinition(entry)])),
        appearanceDefinitions: Object.fromEntries(registry.enums.objectAppearance.map(entry => {
            const { generationProbability, directionBehavior, ...overlay } = objectDefinition(entry);
            return [entry.key, overlay];
        })),
        extensions: {},
    };
}

/** 11.5: which of the four Lua callback tables hold their one tutorial handler. */
const CALLBACKS = ['commandBefore', 'levelEnter', 'levelLeave', 'endTurn'];
const HANDLER_ENUMS = ['commandBeforeHandler', 'levelEnterHandler', 'levelLeaveHandler', 'endTurnHandler'];
function scriptState() {
    return {
        kind: 'upstream-5.0.0',
        data: {
            callbacks: Object.fromEntries(CALLBACKS.map((name, i) =>
                [name, game.nhcb_counts?.[i] ? [registry.enums[HANDLER_ENUMS[i]][0].key] : []])),
            tutorialTransitionAvailable: !!game.nhcore_call_available?.[NHCORE_ENTER_TUTORIAL],
            questTextLoaded: quest_text_loaded(),
        },
    };
}

/** 12.2: the ^P ring, gt.toplines (not yet in the ring) and the game log. */
function historyState(ctx) {
    topline_started();
    const filed = (game._msg_history ?? []).map((text, i) => ({ text, move: orNull(int64, null).enc(game._msg_moves[i]) }));
    const standing = game._toplEmptyAfterSuppress ? null : filed.pop() ?? null;
    return {
        messages: filed.slice(-game.iflags.msg_history), pendingMessage: standing,
        repeatSuppressionMessage: game._prevmsg ?? '',
        gameLog: (game.gamelog ?? []).map(entry => encode(GAME_LOG_ENTRY, entry, ctx)),
        wishHistory: [],
    };
}

function globalDocument(ctx) {
    return {
        format: 'nethack-livesnap-global-1', schemaVersion: 1, ruleset: RULESET, partId: 'global',
        identity: { gameId: ctx.gameId, ...encode(IDENTITY, game, ctx) },
        time: encode(TIME, game, ctx),
        rng: {
            core: rngStream(game.coreCtx), display: rngStream(game.dispCtx),
            lua: rngStream(isaac64_init(seedBytes(game.currentSeed))),
        },
        player: encode(PLAYER, game, ctx),
        gameplayFlags: encode(GAMEPLAY_FLAGS, game, ctx),
        hero: encode(HERO, game, ctx),
        dungeon: dungeonState(ctx.views, ctx),
        knowledge: knowledgeState(ctx),
        progress: progressState(ctx),
        staticOverlays: staticOverlays(),
        scriptState: scriptState(),
        commandContext: encode(COMMAND_CONTEXT, game, ctx),
        history: historyState(ctx),
        entities: {
            monsters: entities(ctx, 'global', 'm_id', (mon) => encode(MONSTER, mon, ctx)),
            objects: entities(ctx, 'global', 'o_id', (obj) => object.enc(obj, ctx)),
            timers: keyed(ctx.timers), lightSources: keyed(ctx.lights.filter(light => light.part === 'global').map(light => light.record)),
        },
        ordering: {
            migratingMonsters: chain('monster', 'nmon').enc(game.migrating_mons),
            migratingObjects: chain('object', 'nobj').enc(game.migrating_objs),
            billObjects: ctx.billObjects, followersInTransit: chain('monster', 'nmon').enc(game.mydogs),
            lightSources: ctx.lights.map(light => ({ $ref: `${light.part === 'global' ? '' : light.part}#/entities/lightSources/${light.record.id}` })),
        },
        scheduler: { timerQueue: ids(ctx.timers), extensions: {} },
        extensions: {},
    };
}

/** 14: what the terminal shows that the game state does not say. `topline` is screen row 0. */
function presentationDocument(level, topline, ctx) {
    const drawnGlyphs = [], standing = game._toplEmptyAfterSuppress ? null : game._msg_history?.at(-1);
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            const loc = level.locations[x][y], cell = { ...ctx, loc };
            const drawn = drawnGlyph(loc, cell);
            if (JSON.stringify(drawn) !== JSON.stringify(glyph.enc(loc.remembered_glyph, cell))) drawnGlyphs.push({ x, y, glyph: drawn });
        }
    }
    return {
        format: 'nethack-livesnap-presentation-1', schemaVersion: 1, partId: 'presentation',
        terminal: { columns: COLNO, rows: ROWNO + 3 },
        messageWindow: {
            currentMessages: topline ? [topline] : [], requiresAcknowledgement: !!topline && topline === standing,
            stagedMessages: standing ? [standing] : [],
        },
        mapWindow: encode(MAP_WINDOW, game, ctx),
        displayOptions: { ...encode(DISPLAY_OPTIONS, game, ctx), primarySymbolSet: game.gs.symset[0].name ?? null },
        drawnGlyphs,
        statusTimeShown: game.flags.time && game._botlPaintedMoves !== game.moves ? int64.enc(game._botlPaintedMoves) : null,
        extensions: {},
    };
}

/** The record of the running game, which must stand at a command boundary. */
export function exportRecord(config, topline) {
    const currentLevel = `level:${ledger_no(game.u.uz)}`;
    const ctx = { game, part: 'global', partOf: new Map(), gameId: `game:${config.seed}:${config.datetime}` };
    const views = ctx.views = levelViews();
    ownObjects(ctx, 'global', game.invent);
    ownObjects(ctx, 'global', game.migrating_objs);
    ownMonsters(ctx, 'global', game.migrating_mons);
    ownMonsters(ctx, 'global', game.mydogs);
    ctx.following = new Set(members(game.mydogs, 'nmon'));
    for (const [ledger, view] of views) {
        ownMonsters(ctx, `level:${ledger}`, view.fmon);
        ownObjects(ctx, `level:${ledger}`, view.fobj);
        ownObjects(ctx, `level:${ledger}`, view.level.buriedobjlist);
        ownObjects(ctx, 'global', view.billobjs);   // 10.2: used-up shop goods are global, in level batches
    }
    // 10.2, 10.3: the batch in play first, then each stored level's in ledger order
    const current = ledger_no(game.u.uz);
    const batches = [[current, views.get(current)], ...[...views].filter(([ledger]) => ledger !== current).sort((a, b) => a[0] - b[0])];
    const monsters = new Map([...ctx.partOf.keys()].filter(entity => 'm_id' in entity).map(mon => [mon.m_id, mon]));
    ctx.monsterById = mid => monsters.get(mid);
    const shopkeepers = [...monsters.values()].filter(mon => mon.mextra?.eshk);
    ctx.billOwner = obj => shopkeepers.find(shk => shk.mextra.eshk.bill?.some(entry => entry.bo_id === obj.o_id));
    ctx.billObjects = batches.flatMap(([, view]) => chain('object', 'nobj').enc(view.billobjs));
    const timerLevels = new Map(batches.flatMap(([ledger, view]) => (view.timers ?? []).map(timer => [timer, `level:${ledger}`])));
    ctx.levelOfTimer = timer => timerLevels.get(timer);
    ctx.timers = [...timerLevels.keys()].map(timer => encode(TIMER, timer, ctx));
    ctx.lights = batches.flatMap(([, view]) => view.light_sources ?? []).map(light => {
        const part = ctx.partOf.get(light.id.a_obj ?? light.id.a_monst) ?? 'global';
        return { part, record: lightSource.enc(light, { ...ctx, part }) };
    });
    const parts = { global: globalDocument(ctx) };
    const levels = [];
    for (const [ledger, view] of views) {
        const part = parts[`level:${ledger}`] = levelDocument(ledger, view, ctx);
        levels.push({ levelId: part.partId, part: { partId: part.partId, format: part.format }, roomOrder: part.roomOrder });
    }
    levels.sort((a, b) => a.levelId < b.levelId ? -1 : 1);
    parts.presentation = presentationDocument(game.level, topline, { ...ctx, part: currentLevel, wallSet: wallSet(game.u.uz) });
    const moves = int64.enc(game.moves);
    const manifest = {
        format: 'nethack-livesnap-manifest-1', schemaVersion: 1, profile: 'continuous', ruleset: RULESET,
        gameId: ctx.gameId, generation: moves,
        checkpoint: { kind: 'top-level-command-boundary', moves, inputSequence: moves, turnSequence: moves },
        currentLevel,
        global: { partId: 'global', format: parts.global.format },
        presentation: { partId: 'presentation', format: parts.presentation.format },
        levels,
        requirements: [],
        extensions: {},
    };
    const record = {
        format: 'mazes-phase2-session-3',
        config: { tzOffset: 0, ...Object.fromEntries(CONFIG_KEYS.filter(key => key in config).map(key => [key, config[key]])) },
        settings: { historyEnabled: game.iflags.undo !== false },
        game: { format: 'nethack-livesnap-bundle-1', schemaVersion: 1, manifest, parts },
    };
    record.game = withDefaults(record.game, schema.$defs.bundle, false);
    return record;
}

// ── import ─────────────────────────────────────────────────────────────────
// An import runs on a game that newgame() has just built for the same
// character: every table and cache the port keeps exists, and the record
// overwrites the state it names.  prepareImport() runs before newgame(),
// importRecord() after it; the adapter then enters the game loop, which stops
// at the command prompt the record was taken at.
const u64 = hex => BigInt(`0x${hex}`);
const rngContext = stream => ({
    a: u64(stream.accumulator), b: u64(stream.lastResult), c: u64(stream.counter), n: stream.remaining,
    m: stream.memory.map(u64), r: stream.results.map(u64),
});

/** Refuse a record this engine cannot resume, before any game owns input. */
export function checkRecord(record, config) {
    const refuse = why => { throw new Error(`livesnap: ${why}`); };
    if (record?.format !== 'mazes-phase2-session-3') refuse('not a mazes-phase2-session-3 record');
    if (!/^5\.0\./.test(record.game?.manifest?.ruleset?.version ?? '')) refuse('unsupported ruleset');
    if (record.game.parts.global.rng.boundaryReseeding) refuse('boundary reseeding is not supported');
    const launch = { tzOffset: 0, ...config };
    for (const key of CONFIG_KEYS)
        if (record.config[key] !== launch[key]) refuse(`launch setting ${key} differs from the record`);
    const installed = new Map((config.jsModules ?? []).map(module => [module.id, JSON.stringify(module)]));
    for (const module of record.config.jsModules ?? [])
        if (installed.get(module.id) !== JSON.stringify(module)) refuse(`module ${module.id} differs from the record`);
}

/** Make newgame() build the record's character without asking anything. */
export function prepareImport(record) {
    const { player } = record.game.parts.global;
    decode(PLAYER.filter(([name]) => ['role', 'race', 'initialGender', 'name'].includes(name)), game, player, { game });
    game.flags.initalign = registry.enums.alignment.findIndex(entry => entry.key === player.alignment);
    game.tutorial_set_in_config = true;
}

const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0, nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };
function importContext() {
    const made = new Map();
    return {
        game, following: new Set(), partOfEntity: new Map(),
        entity: (kind, id) => made.get(id) ?? made.set(id, { ...(kind === 'object' ? OBJECT_SHELL : MONSTER_SHELL) }).get(id),
        command: name => EXTCMDLIST.find(entry => entry.name === name),
    };
}

function importDungeon(dungeon, knowledge, ctx) {
    for (const record of game.dungeons) decode(DUNGEON, record, dungeon.dungeons[record.dname], ctx);
    const themed = dungeon.dungeons[game.dungeons[0].dname].themedRoomsAlignmentOrder;
    game._luathemes_loaded = Object.fromEntries(game.dungeons.flatMap((record, dnum) =>
        dungeon.dungeons[record.dname].themedRoomsAlignmentOrder ? [[dnum, true]] : []));
    if (themed) game._themedAlign = themed.map(name => Object.keys(THEME_ALIGNMENTS).find(lua => THEME_ALIGNMENTS[lua] === name));
    game._dungeon_branches = dungeon.branchOrder.map(id => decode(BRANCH, {}, dungeon.branches[id], ctx));
    game._sp_levchn = dungeon.specialLevelOrder.map(id => decode(SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    decode(LEVEL_ANCHORS, game, dungeon.levelAnchors, ctx);
    decode(DUNGEON_NUMBERS, game, dungeon, ctx);
    bubbles_up(dungeon.planeBubbleTraversal === 'forward');
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    game.level_info = Object.fromEntries(Object.values(dungeon.generatedLevels)
        .map(level => [level.address.ledger, { flags: (level.visited && VISITED) | (level.partExists && LFILE_EXISTS) }]));
    game._mapseen_entries = Object.values(knowledge.levelOverview).map(memory => {
        const seen = decode(LEVEL_MEMORY, { feat: {}, flags: {} }, memory, ctx);
        return Object.assign(seen, seen.lev, { custom: dungeon.generatedLevels[memory.level]?.annotation ?? undefined });
    });
}

function importEntities(part, ctx) {
    for (const [id, record] of Object.entries(part.entities.objects)) {
        const obj = object.dec(record, ctx, ctx.entity('object', id));
        obj.oclass = MKOBJ_OC_CLASS[obj.otyp];
        ctx.partOfEntity.set(obj, part.partId);
    }
    for (const [id, record] of Object.entries(part.entities.monsters ?? {})) {
        const mon = decode(MONSTER, ctx.entity('monster', id), record, ctx);
        mon.data = permonstTemplate(mon.mnum);
    }
}

/** A level part as the bundle savelev() files (see levelViews). */
function importLevel(part, base) {
    const made = new Map(), room = id => made.get(id) ?? made.set(id, {}).get(id);
    const ctx = { ...base, part: part.partId, room }, level = new GameMap(), { map } = part;
    const column = (group, field, initial) => group[field] ?? Array(COLNO * ROWNO).fill(initial);
    for (let y = 0, at = 0; y < ROWNO; y++) {
        for (let x = 0; x < COLNO; x++, at++) {
            const cell = Object.fromEntries(Object.keys(map.columns).map(field => [field, map.columns[field][at]]));
            const loc = mapCell.dec({ terrain: 'stone', ...cell }, ctx, level.locations[x][y]);
            loc.remembered_glyph = glyph.dec(column(map.memory, 'rememberedGlyph', { kind: 'unexplored' })[at], ctx);
            loc.lastseentyp = mapCell.terrainCode(column(map.memory, 'lastSeenTerrain', 'stone')[at] ?? 'stone');
        }
    }
    const rooms = part.roomOrder.map(id => Object.assign(decode(ROOM, ctx.room(id), part.rooms[id], ctx), { roomnoidx: Number(id.slice(5)) }));
    level.nroom = rooms.findIndex(room => room.roomnoidx > MAXNROFROOMS);
    if (level.nroom < 0) level.nroom = rooms.length;
    level.rooms = [...rooms.slice(0, level.nroom), { hx: -1 }];
    level._subrooms = [...rooms.slice(level.nroom), { hx: -1 }];
    level._nsubroom = rooms.length - level.nroom;
    level._subrooms.forEach((room, i) => { level.rooms[SUBROOM_BASE + i] = room; });
    for (const room of rooms) room.nsubrooms = room.sbrooms.length;
    level.doors = part.doors.map(point.dec);
    level.doorindex = level.doors.length;
    decode(LEVEL_FLAGS, level.flags, part.flags, ctx);
    for (const { at: [x, y], objects } of part.ordering.piles) level.levelObjects[x][y] = chain('object', 'nexthere').dec(objects, ctx);
    level.buriedobjlist = chain('object', 'nobj').dec(part.ordering.buriedObjects, ctx);
    const traps = part.ordering.traps.map(id => decode(TRAP, TRAP_SHELL(), part.entities.traps[id], ctx));
    traps.forEach((trap, i) => { trap.ntrap = traps[i + 1] ?? null; });
    level.traps = [...traps];
    const stairs = part.ordering.stairs.map(id => decode(STAIRWAY, { tolev: {} }, part.entities.stairs[id], ctx));
    stairs.forEach((stair, i) => { stair.next = stairs[i + 1] ?? null; });
    return {
        level, omoves: Number(part.lastActiveMove), stairs: stairs[0] ?? null,
        fmon: chain('monster', 'nmon').dec(part.ordering.monsters, ctx),
        fobj: chain('object', 'nobj').dec(part.ordering.floorObjects, ctx),
        ftrap: traps[0] ?? null, exclusion_zones: part.exclusions.map(zone => decode(EXCLUSION_ZONE, {}, zone, ctx)),
        engravings: new Map(part.ordering.engravings.map(id => decode(ENGRAVING, { off: 0, remembered_off: 0 }, part.entities.engravings[id], ctx))
            .reverse().map(engr => [`${engr.engr_x},${engr.engr_y}`, engr])),
        worms: importWorms(part), timers: [], light_sources: [],
        regions: (list => ({ regions: list, n_regions: list.length, max_regions: part.regionAllocationCapacity ?? list.length }))(
            part.ordering.regions.map(id => region.dec(part.entities.regions[id], { ...ctx, lastActive: Number(part.lastActiveMove) }))),
        // the bill objects whose shopkeeper lives here, in the global order (10.2)
        billobjs: chain('object', 'nobj').dec(ctx.billObjects.filter(id =>
            ctx.global.entities.objects[id].placement.shopkeeper.$ref.startsWith(part.partId)), ctx),
        updest: arrivalDestination.dec(part.arrival.upDestination, ctx, {}),
        dndest: arrivalDestination.dec(part.arrival.downDestination, ctx, {}),
        track: decode(HERO_TRACK.slice(1), {}, part.heroTrack, ctx),
    };
}

function importWorms(part) {
    const worms = { wheads: Array(MAX_NUM_WORMS).fill(null), wtails: Array(MAX_NUM_WORMS).fill(null), wgrowtime: Array(MAX_NUM_WORMS).fill(0) };
    for (const worm of Object.values(part.entities.worms)) {
        const n = Number(worm.id.slice(5)), segments = wormSegments.dec(worm.segments);
        worms.wtails[n] = segments[0];
        worms.wheads[n] = segments.at(-1);
        worms.wgrowtime[n] = Number(worm.nextGrowthMove);
    }
    return worms;
}

/** Timers and light sources go to the batch of the part that owns their target (10.2, 10.3). */
function importSchedules(parts, views, currentPart, ctx) {
    const batchOf = part => part === 'global' || part === currentPart ? null : views.get(Number(part.slice(6)));
    const active = { timers: [], lights: [] }, { global } = parts;
    for (const id of global.scheduler.timerQueue) {
        const record = global.entities.timers[id], timer = decode(TIMER, { needs_fixup: 0, next: null }, record, ctx);
        const owner = record.target.level ?? ctx.partOfEntity.get(timer.arg.a_obj);
        (batchOf(owner)?.timers ?? active.timers).push(timer);
    }
    for (const { $ref } of global.ordering.lightSources) {
        const [part, id] = [$ref.split('#')[0] || 'global', $ref.slice($ref.lastIndexOf('/') + 1)];
        (batchOf(part)?.light_sources ?? active.lights).push(lightSource.dec(parts[part].entities.lightSources[id], ctx));
    }
    active.timers.forEach((timer, i) => { timer.next = active.timers[i + 1] ?? null; });
    (game.gt ??= {}).timer_base = active.timers[0] ?? null;
    lights_rest_snapshot({ global: active.lights.reverse(), local: [] });   // it prepends each in turn
}

/** Overwrite the newly built game with the record's, leaving it ready for the game loop. */
export async function importRecord(record) {
    const { manifest, parts } = withDefaults(record.game, schema.$defs.bundle, true);
    const { global } = parts, ctx = importContext();
    game.iflags.undo = record.settings?.historyEnabled !== false;
    Object.assign(ctx, { global, billObjects: global.ordering.billObjects });
    importDungeon(global.dungeon, global.knowledge, ctx);
    for (const table of [[IDENTITY, global.identity], [TIME, global.time], [PLAYER, global.player],
        [GAMEPLAY_FLAGS, global.gameplayFlags], [HERO, global.hero], [COMMAND_CONTEXT, global.commandContext]])
        decode(table[0], game, table[1], ctx);
    for (const part of Object.values(parts)) if (part.entities) importEntities(part, ctx);
    importKnowledge(global, ctx);
    game.levelStore = new Map(manifest.levels.map(({ levelId: id }) => [Number(id.slice(6)), importLevel(parts[id], ctx)]));
    // the current level leaves the store and becomes the level in play
    const current = ledger_no(game.u.uz), view = game.levelStore.get(current);
    game.levelStore.delete(current);
    game.level_info[current].flags &= ~LFILE_EXISTS;   // do.c:1651: a level is filed when it is left
    for (const stored of game.levelStore.values()) stored.level.flags.stasis_until -= stored.omoves;   // save.c:570
    clear_level_structures();
    Object.assign(game, Object.fromEntries(LEVEL_PIECES.map(piece => [piece, view[piece]])));
    Object.assign(game._track, view.track);
    _engr_map.clear();
    for (const [at, engr] of view.engravings) _engr_map.set(at, engr);
    worms_rest_snapshot(view.worms);
    regions_rest_snapshot(view.regions);
    for (const mon of members(game.fmon, 'nmon')) if (mon.wormno) await place_wsegs(mon, null);
    if (game.u.usteed) game.u.usteed._mapRemoved = true;   // a steed is on the chain but not on the map
    importSchedules(parts, game.levelStore, manifest.currentLevel, ctx);
    game.context.move = 0;   // allmain.c:94 moveloop_preamble(): no time passes before the first command
    game.ffruit = global.staticOverlays.fruits.map(({ id, name }) => ({ fid: Number(id.slice(6)), fname: name }))
        .reduce((nextf, fruit) => Object.assign(fruit, { nextf }), null);
    const { presentation } = parts;
    if (presentation) {
        decode(MAP_WINDOW, game, presentation.mapWindow, ctx);
        decode(DISPLAY_OPTIONS, game, presentation.displayOptions, ctx);
    }
    vision_reset();
    await docrt();
    restoreMemory(parts[manifest.currentLevel].map.memory, presentation?.drawnGlyphs ?? [], ctx);
    importHistory(global.history, presentation?.messageWindow);
    return () => {
        game.coreCtx = rngContext(global.rng.core);
        game.dispCtx = rngContext(global.rng.display);
    };
}

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there.  The record's memory is the exporter's: put it back, and
// show it wherever the exporter's screen did not draw something else.
function restoreMemory(memory, drawnGlyphs, ctx) {
    const drawn = new Set(drawnGlyphs.map(({ x, y }) => y * COLNO + x));
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            const at = y * COLNO + x, loc = game.level.locations[x][y];
            loc.remembered_glyph = glyph.dec(memory.rememberedGlyph?.[at] ?? { kind: 'unexplored' }, ctx);
            if (drawn.has(at)) continue;
            if (loc.remembered_glyph) _show_remembered_glyph(x, y, loc.remembered_glyph);
            else show_glyph_cell(x, y, ' ', undefined, false, 0, 'unexplored');
        }
    }
}

function importKnowledge(global, ctx) {
    const { knowledge, progress, staticOverlays } = global;
    for (const column of OBJECT_KNOWLEDGE.map(([, field]) => field)) game[column] = {};
    for (const { key, cIndex } of registry.enums.object) {
        const row = decode(OBJECT_KNOWLEDGE, {}, knowledge.objectTypeKnowledge[key], ctx);
        for (const [column, value] of Object.entries(row)) if (value) game[column][cIndex] = value;
    }
    importObjectTable(staticOverlays);
    game._disco = {};
    for (const otyp of knowledge.objectDiscoveries.map(objectKey.dec)) (game._disco[MKOBJ_OC_CLASS[otyp]] ??= []).push(otyp);
    game.quest_status = decode(QUEST, game.quest_status, progress.quest, ctx);
    game._tune = progress.castleTune;
    game.mvitals = {};
    for (const { key, cIndex } of registry.enums.monster) {
        const vital = decode(MONSTER_VITALITY, {}, progress.monsterVitality[key], ctx);
        if (knowledge.eggKnowledge[key]) vital.mvflags |= MV_KNOWS_EGG;
        if (vital.born || vital.died || vital.mvflags || vital.seen_close || vital.photographed) game.mvitals[cIndex] = vital;
    }
    game._artiexist = {};
    for (const { key, cIndex } of registry.enums.artifact) {
        const state = decode(ARTIFACT, {}, progress.artifacts[key], ctx);
        if (Object.values(state).some(Boolean)) game._artiexist[cIndex] = state;
    }
}

/** 11.4: the shuffled appearances, materials and probabilities of the object table. */
function importObjectTable({ objectDefinitions, appearanceDefinitions }) {
    for (const { key, cIndex } of [...registry.enums.object, ...registry.enums.objectAppearance]) {
        const slot = objectDefinitions[key] ?? appearanceDefinitions[key];
        const shown = slot.descriptionSource ? objectSlot.dec(slot.descriptionSource) : cIndex;
        MKOBJ_OC_MATERIAL[cIndex] = enumOf('material').dec(slot.material);
        MKOBJ_OC_PROB[cIndex] = slot.generationProbability ?? 0;
        // the port keeps appearance columns only for the ranges o_init.c shuffles
        if (cIndex in game._objDescrIdx) {
            game._objDescrIdx[cIndex] = shown;
            game._objDescriptions[cIndex] = OC_DESCR[shown];
            game._objColors[cIndex] = enumOf('color').dec(slot.color);
        }
        if (cIndex in game._objMaterials) game._objMaterials[cIndex] = MKOBJ_OC_MATERIAL[cIndex];
        if (cIndex in game._objTough) game._objTough[cIndex] = slot.tough;
    }
    MKOBJ_OCLASS_PROB_TOTALS.fill(0);
    MKOBJ_OC_PROB.forEach((probability, otyp) => { MKOBJ_OCLASS_PROB_TOTALS[MKOBJ_OC_CLASS[otyp]] += probability; });
    object_runtime_rest_snapshot({
        wandNothingDirection: ZAP_DIRECTIONS.indexOf(objectDefinitions['wand of nothing'].directionBehavior),
        probabilities: MKOBJ_OC_PROB, classTotals: MKOBJ_OCLASS_PROB_TOTALS,
    });
}

// A line still on screen goes back as the port's shown-but-unfiled message:
// the next key read files it into the ^P history, as it did for the exporter.
function importHistory(history, messageWindow) {
    const shown = messageWindow?.currentMessages.join('\n') ?? '', standing = history.pendingMessage;
    const lines = [...history.messages, ...standing && standing.text !== shown ? [standing] : []];
    game._msg_history = lines.map(line => line.text);
    game._msg_moves = lines.map(line => orNull(int64, null).dec(line.move));
    game._topl_move = orNull(int64, null).dec(standing?.move ?? null);
    game._toplEmptyAfterSuppress = !history.pendingMessage;
    game._prevmsg = history.repeatSuppressionMessage;
    game.gamelog = history.gameLog.map(entry => decode(GAME_LOG_ENTRY, {}, entry, {}));
    game._pending_message = shown;
    // a prompt left showing is on screen but was never gt.toplines: the key read must not file it
    game._topl_suppress_once = !!shown && shown !== standing?.text;
}
