// livesnap.js — portable JSON save export, validation and import (phase2/state/FIELDS.md).
//
// Responsibilities (paired with livesnap_fields.js tables and livesnap_codecs.js):
//   - Envelope & manifest (FIELDS.md 0, 2.1-2.6): `mazes-phase2-session-3` wrapper,
//     `nethack-livesnap-bundle-1`, ruleset metadata, sorted level directory, and
//     `manifest.requirements` for active Phase II extensions.
//   - Parts & ownership (FIELDS.md 4, 8-12, 14):
//       * `parts.global`       — identity, time, RNG streams (core, display, unused lua),
//                                player, tutorial, flags, hero, dungeon, knowledge, progress,
//                                overlays, Lua scriptState, commandContext, history, global
//                                entity/transit chains, timers, light ordering, `modules.v1`,
//                                and enabled wizard switches absent from the core schema.
//       * `parts['level:<N>']` — one per retained level (active level via levelViews()
//                                plus inactive levels in game.levelStore), with MapColumns,
//                                rooms, entities, chains, waterLevel, and `map-descriptions.v1`.
//       * `parts.presentation` — messageWindow, mapWindow, displayOptions, sparse drawnGlyphs
//                                diff against remembered glyphs, statusTimeShown, and
//                                a port tty extension for transient status, the physical frame,
//                                buffered glyphs, and window controls.
//   - Schema defaults (FIELDS.md 1): `withDefaults()` walks livesnap.schema.json to elide
//     defaults on export (canonical JSON) and expand them on import before decoding.
//
// Export flow (`exportRecord(config, topline)`):
//   1. Unify active level + game.levelStore via levelViews().
//   2. Walk every entity chain (ownObjects / ownMonsters) to map each entity to its single
//      owning part (`ctx.partOf`), and gather billObjects, timers, and lightSources in batch
//      order (current level first, then stored levels by ascending numeric ledger, 10.2-10.3).
//   3. Encode global, each level part (manifest.levels sorted lexicographically by levelId,
//      2.1), presentation, and manifest; then strip schema defaults.
//
// Import & game re-entry flow (`checkRecord` -> `prepareImport` -> `importRecord`):
//   1. `checkRecord()` validates format, ruleset 5.0.x, no boundaryReseeding, exact launch
//      config (ignoring historyLimit, normalizing tzOffset), byte-identical ordered modules,
//      non-empty `modules.v1` / `moduleState` membership, and `nextLightSource` bounds
//      BEFORE touching game state (FIELDS.md 0, 4.1.1, 4.2).
//   2. phase2-adapter.mjs starts a bootstrap NethackGame with `beforeChargen: () => prepareImport()`
//      so newgame() builds all port tables/caches and loads enabled modules without prompts.
//   3. `importRecord()` expands schema defaults, preserves `manifest.gameId`, overwrites
//      global/dungeon/hero/entities/levels (rebuilding command bindings/autocompletions from
//      ruleset defaults + direction layout + restOnSpace), switches the active level out of
//      levelStore, applies derivations.json rebuilds (Monk `tux_penalty`, prize `nomerge`,
//      off-map monster `_mapRemoved`, `purge_monsters`, `pending_terrain_effects`, worms,
//      regions, schedules, Lua callbacks, module state), sets `context.move = 0` and
//      `resumed_at_prompt = true`, applies display options (symsets, boulder/symbol/warning
//      overrides, menuColorRules, status highlights), runs `docrt()` without learning new
//      objects, spotting monsters or revealing engravings, and restores map columns/memory,
//      drawnGlyphs, statusTimeShown, and history.
//   4. `importRecord()` returns an `installRng` callback that phase2-adapter.mjs runs once
//      moveloop_core() parks at the command boundary — installing the saved ISAAC64 contexts
//      and ^P recall cursor LAST so import reports `rng: []` regardless of bootstrap draws.
//      For our own saves it also restores the tty extension after the re-entry paint;
//      the adapter replaces that initial captured screen with the restored physical paint.
import { game } from './gstate.js';
import { ledger_no, In_hell } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { COLNO, ROWNO, MAXNROFROOMS, MAX_NUM_WORMS, VISITED, LFILE_EXISTS, MV_KNOWS_EGG, NHCORE_ENTER_TUTORIAL, In_mines, In_sokoban, Is_knox_level, Is_waterlevel, Is_airlevel, Is_rogue_level } from './const.js';
import { PM_MONK } from './pm.generated.js';
import { role_init } from './role.js';
import { GameMap, newobj, copy_you } from './game.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import { permonstTemplate, align_shift_cache } from './makemon.js';
import { clear_level_structures, _engr_map } from './mklev.js';
import { vision_reset } from './vision.js';
import { docrt, _show_remembered_glyph, show_glyph_cell, show_detected_monster_glyph, show_warning_glyph, _show_swallow_sym, capture_painted_frame, reglyph_darkroom, invalidate_map_row } from './display.js';
import { timebot, check_gold_symbol } from './botl.js';
import { assign_graphics } from './symbols.js';
import { reset_customsymbols } from './utf8map.js';
import { reset_customcolors } from './glyphs.js';
import { worn } from './worn.js';
import { adj_erinys } from './mon.js';
import { oracle_keys } from './rumors.js';
import { nhl_callback, nhcb_name, tutorial_hunger_completed } from './nhlua.js';
import {
    encode, decode, members, schema, registry, int64, orNull, ledgerLevel, dungeonName, point, chain, ref, entityId, objectSlot, objectKey, monsterKey,
    artifactKey, moduleKey, mapSymbol, enumOf,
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
import { ext_types, ext_loaded, ext_restore, ext_mon } from './ext_host.js';
import { isWanNothingNodir, object_tough, object_runtime_rest_snapshot } from './o_init.js';
import {
    HERO, IDENTITY, TIME, PLAYER, GAMEPLAY_FLAGS, MONSTER, object, levelAddress,
    mapCell, MAP_DEFAULTS, glyph, drawnGlyph, drawnDescriptor, LEVEL_FLAGS, arrivalDestination, ROOM, STAIRWAY, HERO_TRACK,
    DUNGEON, BRANCH, SPECIAL_LEVEL, LEVEL_ANCHORS, DUNGEON_NUMBERS, LEVEL_MEMORY, OBJECT_KNOWLEDGE,
    QUEST, ARTIFACT, MONSTER_VITALITY, KILLER, DELAYED_KILLER, objectDirection, ZAP_DIRECTIONS, COMMAND_CONTEXT, GAME_LOG_ENTRY,
    HISTORY, TRAP, TRAP_SHELL, ENGRAVING, cemetery, shopDamage, waterLevel, TIMER, lightSource, wormSegments, region, MAP_WINDOW, DISPLAY_OPTIONS, EXCLUSION_ZONE,
} from './livesnap_fields.js';

/** C keeps subrooms after the main rooms: rooms[MAXNROFROOMS + 1 ..]. */
const SUBROOM_BASE = MAXNROFROOMS + 1;
const RULESET = registry.ruleset;
const CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
/** The two kit extensions (FIELDS.md 4.1.1): a game's modules, a level's farlook descriptions. */
const MODULES = 'ai.mazesofmenace.phase2.modules.v1', MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
// Wizard switches have no core schema fields; preserve enabled switches for our own saves.
const WIZARD_OPTIONS = 'org.mazesofmenace.wizard-options.v1';

// ── schema defaults ────────────────────────────────────────────────────────
// The schema marks every defaultable property; canonical JSON leaves those
// out.  withDefaults(value, node, false) removes them, (…, true) puts them back.
const resolve = node => node?.$ref ? { ...resolve(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined } : node;
const typeOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const likeTypes = new Map();
function learnModuleTypes(bundle) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions[MODULES] ?? {};
    likeTypes.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) likeTypes.set(key, like);
}
/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function inArm(value, node) {
    const arm = resolve(node), tag = likeTypes.get(value) ?? value;
    if (arm.type && ![arm.type].flat().some(type => type === typeOf(value) || type === 'integer' && typeOf(value) === 'number')) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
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
            cemetery: cemetery.enc(level.bonesinfo, ctx), shopDamage: shopDamage.enc(level.damagelist, ctx),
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
        waterLevel: (Is_waterlevel(uz) || Is_airlevel(uz)) && (!view.stored || view.bubbles)
            ? waterLevel.enc(Is_waterlevel(uz), view.stored ? view.bubbles : null) : null,
        specialState: { kind: 'none', data: {} },
        extensions: mapDescriptions(level),
    };
}

/** level.mapdesc ("x,y" -> description) as the extension's row-major list. */
function mapDescriptions(level) {
    const descriptions = Object.entries(level.mapdesc ?? {})
        .map(([at, description]) => ({ position: at.split(',').map(Number), ...description }))
        .sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
    return descriptions.length ? { [MAP_DESCRIPTIONS]: { descriptions } } : {};
}

/** The enabled modules, what each stored with api.state, and the types they add. */
function modulesExtension() {
    const typeList = (types, like) => Object.values(types).map(type => ({ key: moduleKey(type), ...like && { like: like.enc(type.like) } }));
    return ext_loaded().length ? { [MODULES]: {
        modules: ext_loaded().map(({ id, version, content }) => ({ id, version, namespace: content?.namespace ?? null })),
        moduleState: structuredClone(game.ext.state),
        objectTypes: typeList(ext_types.objects, objectKey), monsterTypes: typeList(ext_types.monsters, monsterKey),
        artifactTypes: typeList(ext_types.artifacts),
    } } : {};
}

// ── 11 dungeon, knowledge, progress, overlays ──────────────────────────────
/** The port keeps a level's #annotate text in game._level_custom["dnum:dlevel"] (dungeon.js). */
const annotationKey = ledger => Object.values(ledgerLevel(ledger)).join(':');
const THEME_ALIGNMENTS = { law: 'lawful', neutral: 'neutral', chaos: 'chaotic' };
function dungeonState(views, ctx) {
    const branches = game._dungeon_branches.map(branch => encode(BRANCH, branch, ctx));
    const specials = game._sp_levchn.map((special, i) => [`special:${i + 1}`, encode(SPECIAL_LEVEL, special, ctx)]);
    const generated = new Set([...views.keys(),
        ...Object.keys(game.level_info ?? {}).filter(ledger => game.level_info[ledger].flags & VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: Object.fromEntries(game.dungeons.map((dungeon, dnum) => [dungeonName(dnum), {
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
            annotation: game._level_custom?.[annotationKey(ledger)] ?? null,
        }])),
        ...encode(DUNGEON_NUMBERS, game, ctx),
        levelAnchors: encode(LEVEL_ANCHORS, game, ctx),
        planeBubbleTraversal: bubbles_up() ? 'forward' : 'reverse',
        invocationPosition: game.svi?.inv_pos?.x ? point.enc(game.svi.inv_pos) : null,
    };
}

/** The game's per-type columns (_oc_name_known[otyp], ...) read as one row for `otyp`. */
const objectRow = otyp => new Proxy(game, { get: (g, column) => g[column]?.[otyp] });
// The port keeps mapseen's fields in per-level tables, keyed by dungeon and depth.
const OVERVIEW_FLAGS = {
    unreachable: 'notreachable', forgot: 'forgot', knownbones: 'knownbones', sokosolved: 'soko_solved',
    bigroom: 'bigroom', castle: 'castle', castletune: 'castletune', valley: 'valley', msanctum: 'msanctum',
    ludios: 'ludios', roguelevel: 'roguelevel', quest_summons: 'quest_summons', questing: 'questing',
    vibrating_square: 'vibrating_square',
};
function overviewMemory(seen) {
    const key = `${seen.dnum}:${seen.dlevel}`;
    const feat = game._mapseen_features?.[key] ?? seen.feat ?? {};
    return {
        ...seen, feat, custom: game._level_custom?.[key], msrooms: game._level_msrooms?.[key],
        flags: { ...seen.flags, oracle: feat.oracle, ...Object.fromEntries(Object.entries(OVERVIEW_FLAGS)
            .map(([flag, table]) => [flag, game[`_level_${table}`]?.[key] ?? seen.flags?.[flag]])) },
    };
}
function knowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: discoveryOrder(game._disco),
        objectTypeKnowledge: Object.fromEntries([
            ...registry.enums.object.map(({ key, cIndex }) => [key, encode(OBJECT_KNOWLEDGE, objectRow(cIndex), ctx)]),
            ...Object.values(ext_types.objects).map(type => [moduleKey(type), { encountered: true, nameKnown: true }]),
        ]),
        levelOverview: Object.fromEntries((game._mapseen_entries ?? []).map(seen => {
            const lev = { dnum: seen.dnum, dlevel: seen.dlevel }, level = `level:${ledger_no(lev)}`;
            return [level, encode(LEVEL_MEMORY, { ...overviewMemory(seen), lev }, ctx)];
        })),
        eggKnowledge: eggKnowledge(game.mvitals),
    };
}

const discoveryOrder = disco => Object.keys(disco ?? {}).map(Number).sort((a, b) => a - b)
    .flatMap(oclass => disco[oclass].filter(Boolean).map(objectKey.enc));
function discoveries(keys) {
    const disco = {};
    for (const otyp of keys.map(objectKey.dec)) (disco[MKOBJ_OC_CLASS[otyp]] ??= []).push(otyp);
    return disco;
}
const eggKnowledge = vitals => Object.fromEntries(monsterKey.all().filter(([, mndx]) =>
    vitals?.[mndx]?.mvflags & MV_KNOWS_EGG).map(([key]) => [key, true]));
const vitalityState = (vitals, ctx) => Object.fromEntries(monsterKey.all().map(([key, mndx]) =>
    [key, encode(MONSTER_VITALITY, vitals?.[mndx] ?? {}, ctx)]));
function restoreVitality(rows, eggs, ctx) {
    const vitals = {};
    for (const [key, mndx] of monsterKey.all()) {
        const vital = decode(MONSTER_VITALITY, {}, rows[key], ctx);
        if (eggs[key]) vital.mvflags |= MV_KNOWS_EGG;
        if (Object.values(vital).some(Boolean)) vitals[mndx] = vital;
    }
    return vitals;
}
/** The suspended ordinary game shares the active game's entity registry. */
function suspendedHero() {
    return { ...game, u: copy_you(game.gg.gmst_ubak ?? game.u), invent: game.gg.gmst_invent,
        spl_book: game.gg.gmst_spl_book, context: { travel: false }, unweapon: false,
        youmonst: { cham: -1 } };
}
function tutorialState(ctx) {
    const gg = game.gg;
    let suspension = null;
    if (gg.gmst_stored) {
        const parked = suspendedHero(), inventory = members(parked.invent, 'nobj');
        for (const [mask, slot] of worn) parked.u[slot] = inventory.find(obj => obj.owornmask & mask) ?? null;
        suspension = { moves: int64.enc(gg.gmst_moves), hero: encode(HERO, parked, { ...ctx, game: parked }),
            objectDiscoveries: discoveryOrder(gg.gmst_disco), monsterVitality: vitalityState(gg.gmst_mvitals, ctx),
            eggKnowledge: eggKnowledge(gg.gmst_mvitals) };
    }
    return { hungerWarningCompleted: tutorial_hunger_completed(), suspension };
}
function importTutorial(tutorial, ctx) {
    tutorial_hunger_completed(tutorial.hungerWarningCompleted);
    const saved = tutorial.suspension;
    if (!saved) {
        game.gg.gmst_stored = false;
        game.gg.gmst_invent = null;
        return;
    }
    const parked = suspendedHero();
    decode(HERO, parked, saved.hero, { ...ctx, game: parked });
    Object.assign(game.gg, { gmst_stored: true, gmst_moves: Number(saved.moves),
        gmst_ubak: copy_you(parked.u), gmst_invent: parked.invent, gmst_spl_book: parked.spl_book,
        gmst_disco: discoveries(saved.objectDiscoveries),
        gmst_mvitals: restoreVitality(saved.monsterVitality, saved.eggKnowledge, ctx) });
}

function progressState(ctx) {
    const killer = game.svk?.killer;
    return {
        quest: encode(QUEST, game.quest_status, ctx),
        artifacts: Object.fromEntries(artifactKey.all().map(([key, index]) =>
            [key, encode(ARTIFACT, game._artiexist?.[index] ?? {}, ctx)])),
        artifactDiscoveryOrder: (game.artidisco ?? []).filter(Boolean).map(artifactKey.enc),
        monsterVitality: vitalityState(game.mvitals, ctx),
        remainingOracles: oracle_keys(),
        castleTune: game._tune ?? '',
        immediateKiller: killer?.name ? encode(KILLER, killer, ctx) : null,
        delayedKillers: members(killer?.next, 'next').map(delayed => encode(DELAYED_KILLER, delayed, ctx)),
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
        objectDefinitions: Object.fromEntries([
            ...registry.enums.object.map(entry => [entry.key, objectDefinition(entry)]),
            // 4.1.1: a module type is its `like` type's slot with its own material, never generated
            ...Object.values(ext_types.objects).map(type => {
                const like = registry.enums.object.find(entry => entry.cIndex === type.like);
                return [moduleKey(type), {
                    ...objectDefinition(like),
                    unidentifiedDescription: null, descriptionSource: null, generationProbability: 0,
                    ...like.class === 'wand' && { directionBehavior: 'non-directional' },
                    ...type.material !== undefined && { material: enumOf('material').enc(type.material) },
                }];
            }),
        ]),
        appearanceDefinitions: Object.fromEntries(registry.enums.objectAppearance.map(entry => {
            const { generationProbability, directionBehavior, ...overlay } = objectDefinition(entry);
            return [entry.key, overlay];
        })),
    };
}

/** 11.5: which of the four Lua callback tables hold their one tutorial handler. */
const CALLBACKS = ['commandBefore', 'levelEnter', 'levelLeave', 'endTurn'];
const HANDLER_ENUMS = ['commandBeforeHandler', 'levelEnterHandler', 'levelLeaveHandler', 'endTurnHandler'];
const TUTORIAL_FUNCTIONS = ['tutorial_cmd_before', 'tutorial_enter', 'tutorial_leave', 'tutorial_turn'];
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
    const capacity = game.iflags.msg_history | 0, messages = capacity ? filed.slice(-capacity) : [];
    // topl.c:186 remember_topl() under a level change's checkpoint copies the standing line into the ring's
    // next slot without advancing (do.js goto_level, _ckptToplSlot): until a message replaces it, it is the oldest
    const copied = capacity > 0 && !!standing && game._ckptToplSlot === standing.text;
    if (copied) messages.splice(0, messages.length === capacity ? 1 : 0, standing);
    const recalling = game._prevmsg_next != null && game._prevmsg_history_length === game._msg_history.length;
    const offset = !recalling || game._prevmsg_next === -1 ? 0 : game.iflags.prevmsg_window === 'c' ? game._prevmsg_combo | 0
        : game._msg_history.length - Number(!!standing) - game._prevmsg_next;
    return {
        messageRecallOffset: Math.max(0, Math.min(messages.length, offset)),
        messages, pendingMessage: standing, oldestAtNextWrite: copied || messages.length === capacity,
        repeatSuppressionMessage: game._prevmsg ?? '',
        gameLog: (game.gamelog ?? []).map(entry => encode(GAME_LOG_ENTRY, entry, ctx)),
        ...encode(HISTORY, game, ctx),
    };
}

function globalDocument(ctx) {
    return {
        format: 'nethack-livesnap-global-1', schemaVersion: 1, ruleset: RULESET, partId: 'global',
        identity: { gameId: ctx.gameId, ...encode(IDENTITY, game, ctx) },
        time: encode(TIME, game, ctx),
        rng: {
            core: rngStream(game.coreCtx), display: rngStream(game.dispCtx),
            // FIELDS.md 4.4: `lua` is a reserved stream that gameplay never draws from;
            // emit a fresh ISAAC64 context seeded from the 8 little-endian bytes of seed.
            lua: rngStream(isaac64_init(seedBytes(game.currentSeed))),
        },
        player: encode(PLAYER, game, ctx),
        tutorial: tutorialState(ctx),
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
        scheduler: { timerQueue: ids(ctx.timers) },
        extensions: { ...modulesExtension(),
            ...(game.iflags.debug_hunger || game.iflags.debug_mongen) && { [WIZARD_OPTIONS]: {
                noHunger: !!game.iflags.debug_hunger, noMonsterGeneration: !!game.iflags.debug_mongen,
            } },
        },
    };
}

/** 14: what the terminal shows that the game state does not say. `topline` is screen row 0. */
// botl.c retains alternating field values and temporary highlight expiry between paints.
// The tty also retains physical paint separately from glyph identity (nul_gbuf,
// deferred flushes, and symset changes). These caches have no core wire fields;
// the optional presentation extension preserves them for self reloads. Reference
// records without it use the specified docrt + drawnGlyphs reconstruction.
const TTY_FIELDS = '_blTemp bl_hilite_moves _blTimeBank _blPctSlots _blExpPercent _blOldGoldSym _blRndencodeNew _goldLabelCache _statusFieldColors _hpbarPlain _hpbarTitleHl _statusHiliteHeld _statusHeldUhs _statusHeldRow _ttyDismissMore'.split(' ');
const TTY_OPTIONS = '_blTerrain sounds getloc_travelmode'.split(' ');
const TTY_EXTENSION = 'org.mazesofmenace.tty.v1';
function presentationDocument(level, topline, ctx) {
    const painted = (game._inMovemonMore ? game._paintedSnapshot : capture_painted_frame())?.cells;
    const drawnGlyphs = [], buffer = [], standing = game._toplEmptyAfterSuppress ? null : game._msg_history?.at(-1);
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            const loc = level.locations[x][y], cell = { ...ctx, loc };
            const held = painted?.get(y * COLNO + x);
            // A blank stone glyph still has an identity for look and travel, even though it paints no cell.
            const drawn = held ? drawnDescriptor(held.glyph, cell)
                : (!painted || loc.disp_ch === ' ') ? drawnGlyph(loc, cell) : { kind: 'unexplored' };
            const buffered = drawnGlyph(loc, cell);
            if (JSON.stringify(buffered) !== JSON.stringify(drawn)) buffer.push({ x, y, glyph: buffered });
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
        displayOptions: encode(DISPLAY_OPTIONS, game, ctx),
        drawnGlyphs,
        statusTimeShown: game.flags.time && game._botlPaintedMoves != null && game._botlPaintedMoves !== game.moves ? int64.enc(game._botlPaintedMoves) : null,
        // A glyph can still occupy nul_gbuf's literal blank, or have paint from an earlier
        // symset/colour option. Glyph identity alone cannot describe these tty cells.
        extensions: { [TTY_EXTENSION]: structuredClone({
            screen: game._screen_output,
            fields: Object.fromEntries(TTY_FIELDS.filter(key => game[key] !== undefined).map(key => [key, game[key]])),
            options: Object.fromEntries(TTY_OPTIONS.filter(key => game.iflags[key] !== undefined).map(key => [key, game.iflags[key]])),
            paint: [...painted ?? []].map(([at, cell]) => [at, cell.ch, cell.color, cell.dec, cell.attr]),
            buffer,
        }) },
    };
}

/** The record of the running game, which must stand at a command boundary. */
export function exportRecord(config, topline) {
    const currentLevel = `level:${ledger_no(game.u.uz)}`;
    const ctx = { game, part: 'global', partOf: new Map(), gameId: game._livesnapGameId ?? `game:${config.seed}:${config.datetime}` };
    const views = ctx.views = levelViews();
    ownObjects(ctx, 'global', game.invent);
    ownObjects(ctx, 'global', game.gg.gmst_invent);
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
    ctx.billOwner = obj => shopkeepers.find(shk => shk.mextra.eshk.bill?.slice(0, shk.mextra.eshk.billct | 0).some(entry => entry.bo_id === obj.o_id));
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
    // FIELDS.md 2.1: manifest.levels MUST be sorted lexicographically by levelId
    // ("level:10" before "level:2"), distinct from the numeric batch order above.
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
        requirements: [
            ...Object.values(parts).some(part => part.extensions?.[MAP_DESCRIPTIONS]) ? [MAP_DESCRIPTIONS] : [],
            ...Object.keys(parts.global.extensions),
        ].sort(),
    };
    const record = {
        format: 'mazes-phase2-session-3',
        config: {
            tzOffset: 0, ...Object.fromEntries(CONFIG_KEYS.filter(key => config[key] !== undefined).map(key => [key, config[key]])),
            ...ext_loaded().length && { jsModules: config.jsModules.filter(module => game.ext.enabled.includes(module.id)) },
        },
        settings: { historyEnabled: game.iflags.undo !== false },
        game: { format: 'nethack-livesnap-bundle-1', schemaVersion: 1, manifest, parts },
    };
    learnModuleTypes(record.game);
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
    const global = record.game?.parts?.global;
    if (!global || !/^5\.0\./.test(record.game?.manifest?.ruleset?.version ?? '')) refuse('unsupported ruleset');
    if (global.rng?.boundaryReseeding) refuse('boundary reseeding is not supported');
    const norm = c => ({ ...c, tzOffset: c?.tzOffset ?? 0 }), launch = norm(config), saved = norm(record.config);
    for (const key of CONFIG_KEYS)
        if (saved[key] !== launch[key]) refuse(`launch setting ${key} differs from the record`);
    if (Array.isArray(record.config?.jsModules) && !record.config.jsModules.length) refuse('empty jsModules must be omitted');
    // the record's modules must be configured, in the same order, with the same bytes
    const bytes = ({ id, entry, files }) => JSON.stringify([id, entry, Object.entries(files ?? {}).sort()]);
    const configured = (config?.jsModules ?? []).map(bytes);
    let after = 0;
    for (const module of record.config?.jsModules ?? []) {
        after = configured.indexOf(bytes(module), after) + 1;
        if (!after) refuse(`module ${module.id} is not configured as the record has it`);
    }
    const modExt = global.extensions?.[MODULES];
    if (modExt) {
        const ids = new Set((modExt.modules ?? []).map(m => m.id));
        if (!ids.size) refuse('modules extension cannot be empty');
        for (const id of Object.keys(modExt.moduleState ?? {}))
            if (!ids.has(id)) refuse(`moduleState names unlisted module ${id}`);
    }
    const nextLight = Number(global.identity?.nextLightSource ?? 0);
    for (const { $ref } of global.ordering?.lightSources ?? []) {
        const m = /\/light:(\d+)$/.exec($ref);
        if (m && Number(m[1]) >= nextLight) refuse('nextLightSource not above live light');
    }
}

/** Make newgame() build the record's character without asking anything. */
export function prepareImport(record) {
    const { player } = record.game.parts.global;
    decode(PLAYER.filter(([name]) => ['role', 'race', 'initialGender', 'name'].includes(name)), game, player, { game });
    game.flags.initalign = registry.enums.alignment.findIndex(entry => entry.key === player.alignment);
    game.tutorial_set_in_config = true;
    game.ext.enabled = (record.config.jsModules ?? []).map(module => module.id);
}

const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0, nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };
const MON_DETACH = 0x02, MON_LIMBO = 0x08;
function importContext() {
    const made = new Map();
    return {
        game, following: new Set(), partOfEntity: new Map(), made,
        entity: (kind, id) => made.get(id) ?? made.set(id, kind === 'object' ? newobj(OBJECT_SHELL) : { ...MONSTER_SHELL }).get(id),
        command: name => EXTCMDLIST.find(entry => entry.name === name),
    };
}

function importDungeon(dungeon, knowledge, ctx) {
    const records = game.dungeons.map((record, dnum) => decode(DUNGEON, record, dungeon.dungeons[dungeonName(dnum)], ctx) && dungeon.dungeons[dungeonName(dnum)]);
    const themed = records.find(r => r.themedRoomsAlignmentOrder)?.themedRoomsAlignmentOrder;
    game._luathemes_loaded = Object.fromEntries(records.flatMap((record, dnum) => record.themedRoomsAlignmentOrder ? [[dnum, true]] : []));
    if (themed) game._themedAlign = themed.map(name => Object.keys(THEME_ALIGNMENTS).find(lua => THEME_ALIGNMENTS[lua] === name));
    game._dungeon_branches = dungeon.branchOrder.map(id => decode(BRANCH, {}, dungeon.branches[id], ctx));
    game._sp_levchn = dungeon.specialLevelOrder.map(id => decode(SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    decode(LEVEL_ANCHORS, game, dungeon.levelAnchors, ctx);
    decode(DUNGEON_NUMBERS, game, dungeon, ctx);
    (game.svi ??= {}).inv_pos = dungeon.invocationPosition ? point.dec(dungeon.invocationPosition) : { x: 0, y: 0 };
    bubbles_up(dungeon.planeBubbleTraversal === 'forward');
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    game.level_info = Object.fromEntries(Object.values(dungeon.generatedLevels)
        .map(level => [level.address.ledger, { flags: (level.visited && VISITED) | (level.partExists && LFILE_EXISTS) }]));
    game._mapseen_features = {};
    game._level_msrooms = {};
    for (const table of Object.values(OVERVIEW_FLAGS)) game[`_level_${table}`] = {};
    game._mapseen_entries = Object.values(knowledge.levelOverview).map(memory => {
        const seen = decode(LEVEL_MEMORY, { feat: {}, flags: {} }, memory, ctx);
        if (seen.br) seen.br = game._dungeon_branches.find(branch => branch.id === seen.br.id);
        const key = `${seen.lev.dnum}:${seen.lev.dlevel}`;
        game._mapseen_features[key] = { ...seen.feat, oracle: seen.flags.oracle };
        game._level_msrooms[key] = seen.msrooms;
        for (const [flag, table] of Object.entries(OVERVIEW_FLAGS)) game[`_level_${table}`][key] = seen.flags[flag];
        return Object.assign(seen, seen.lev);
    });
    game._level_custom = Object.fromEntries(Object.values(dungeon.generatedLevels).filter(level => level.annotation)
        .map(level => [annotationKey(level.address.ledger), level.annotation]));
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
    if (level._nsubroom) level._subrooms.forEach((room, i) => { level.rooms[SUBROOM_BASE + i] = room; });
    for (const room of rooms) room.nsubrooms = room.sbrooms.length;
    const described = part.extensions?.[MAP_DESCRIPTIONS]?.descriptions;
    if (described) level.mapdesc = Object.fromEntries(described.map(({ position, ...description }) => [String(position), description]));
    level.bonesinfo = cemetery.dec(part.entities.cemetery, ctx);
    level.damagelist = shopDamage.dec(part.entities.shopDamage, ctx);
    level.doors = part.doors.map(point.dec);
    level.doorindex = level.doors.length;
    decode(LEVEL_FLAGS, level.flags, part.flags, ctx);
    for (const { at: [x, y], objects } of part.ordering.piles) level.levelObjects[x][y] = chain('object', 'nexthere').dec(objects, ctx);
    level.buriedobjlist = chain('object', 'nobj').dec(part.ordering.buriedObjects, ctx);
    const traps = part.ordering.traps.map(id => decode(TRAP, TRAP_SHELL(), part.entities.traps[id], ctx));
    traps.forEach((trap, i) => { trap.ntrap = traps[i + 1] ?? null; });
    level.traps = traps.toReversed();   // the port's array is in creation order, the chain newest first
    const stairs = part.ordering.stairs.map(id => decode(STAIRWAY, { tolev: {} }, part.entities.stairs[id], ctx));
    stairs.forEach((stair, i) => { stair.next = stairs[i + 1] ?? null; });
    const fmon = chain('monster', 'nmon').dec(part.ordering.monsters, ctx);
    for (const mon of members(fmon, 'nmon')) if (mon.mstate & (MON_LIMBO | MON_DETACH)) mon._mapRemoved = true;
    return {
        level, omoves: Number(part.lastActiveMove), stairs: stairs[0] ?? null, fmon,
        fobj: chain('object', 'nobj').dec(part.ordering.floorObjects, ctx),
        ftrap: traps[0] ?? null, exclusion_zones: part.exclusions.map(zone => decode(EXCLUSION_ZONE, {}, zone, ctx)),
        engravings: new Map(part.ordering.engravings.map(id => decode(ENGRAVING, { off: 0, remembered_off: 0 }, part.entities.engravings[id], ctx))
            .reverse().map(engr => [`${engr.engr_x},${engr.engr_y}`, engr])),
        worms: importWorms(part), bubbles: part.waterLevel ? waterLevel.toSnapshot(part.waterLevel) : null, timers: [], light_sources: [],
        regions: (list => ({ regions: list, n_regions: list.length, max_regions: part.regionAllocationCapacity ?? list.length }))(
            part.ordering.regions.map(id => region.dec(part.entities.regions[id], { ...ctx, lastActive: Number(part.lastActiveMove) }))),
        // the bill objects whose shopkeeper lives here, in the global order (10.2)
        billobjs: chain('object', 'nobj').dec(ctx.billObjects.filter(id =>
            ctx.global.entities.objects[id].placement.shopkeeper.$ref.startsWith(`${part.partId}#`)), ctx),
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
    learnModuleTypes(record.game);
    const { manifest, parts } = withDefaults(record.game, schema.$defs.bundle, true);
    const { global } = parts, ctx = importContext();
    game._livesnapGameId = manifest.gameId;
    game.iflags.undo = record.settings?.historyEnabled !== false;
    Object.assign(ctx, { global, billObjects: global.ordering.billObjects });
    importDungeon(global.dungeon, global.knowledge, ctx);
    for (const table of [[IDENTITY, global.identity], [TIME, global.time], [PLAYER, global.player],
        [GAMEPLAY_FLAGS, global.gameplayFlags], [HERO, global.hero], [COMMAND_CONTEXT, global.commandContext]])
        decode(table[0], game, table[1], ctx);
    role_init();   // restore.c rebuilds the role/race and borrowed pantheon from the saved flags
    const wizardOptions = global.extensions[WIZARD_OPTIONS];
    if (wizardOptions) {
        game.iflags.debug_hunger = wizardOptions.noHunger;
        game.iflags.debug_mongen = wizardOptions.noMonsterGeneration;
    }
    // zap.c makewish defers only after getlin reports a gone terminal.
    if (game.context.resume_wish) game.iflags.term_gone = 1;
    adj_erinys(game.u.ualign.abuse);
    const { monsterAlignmentCacheMove: cachedOn, monsterAlignmentCacheSpecialLevel: special } = global.commandContext;
    align_shift_cache([Number(cachedOn), game._sp_levchn.find(lev => special && `level:${ledger_no(lev.dlevel)}` === special) ?? null]);
    for (const part of Object.values(parts)) if (part.entities) importEntities(part, ctx);
    game.migrating_mons = chain('monster', 'nmon').dec(global.ordering.migratingMonsters, ctx);
    game.mydogs = chain('monster', 'nmon').dec(global.ordering.followersInTransit, ctx);
    game.migrating_objs = chain('object', 'nobj').dec(global.ordering.migratingObjects, ctx);
    // The port reads punishment through both the global and hero worn-slot views.
    game.uball = game.u.uball;
    game.uchain = game.u.uchain;
    // derivations.json: Monk body-armor penalty and prize nomerge (FIELDS.md 7.1)
    game.iflags.tux_penalty = !!(game.u.uarm && game.urole?.mnum === PM_MONK && game.urole.spelarmr);
    for (const oid of [game.context.achieveo?.mines_prize_oid, game.context.achieveo?.soko_prize_oid]) {
        const prize = oid > 0 && ctx.made.get(`object:${oid}`);
        if (prize) prize.nomerge = 1;
    }
    importKnowledge(global, ctx);
    importTutorial(global.tutorial, ctx);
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
    if (parts[manifest.currentLevel].waterLevel) waterLevel.dec(parts[manifest.currentLevel].waterLevel);
    worms_rest_snapshot(view.worms);
    regions_rest_snapshot(view.regions, 0, true);
    for (const mon of members(game.fmon, 'nmon')) if (mon.wormno) await place_wsegs(mon, null);
    if (game.u.usteed) game.u.usteed._mapRemoved = true;   // a steed is on the chain but not on the map
    const activeMons = members(game.fmon, 'nmon');
    game.iflags.purge_monsters = activeMons.filter(mon => (mon.mstate & MON_DETACH) && mon.mhp <= 0).length;
    game.pending_terrain_effects = activeMons.reduce((mask, mon) => mask | (mon.mstate & 0x30000000), 0);
    importSchedules(parts, game.levelStore, manifest.currentLevel, ctx);
    // derivations.json monster-template-from-species, for the hero's current form
    Object.assign(game.youmonst, { mnum: game.u.umonnum, data_mndx: game.u.umonnum, data: permonstTemplate(game.u.umonnum) });
    // 11.5: each registered callback is the tutorial's one Lua function for that event (dat/nhlib.lua)
    game.nhcore_call_available[NHCORE_ENTER_TUTORIAL] = global.scriptState.data.tutorialTransitionAvailable;
    for (const [i, name] of CALLBACKS.entries()) {
        const enabled = !!global.scriptState.data.callbacks[name].length;
        if (!!game.nhcb_counts[i] !== enabled) await nhl_callback(nhcb_name[i], TUTORIAL_FUNCTIONS[i], !enabled);
    }
    if (global.extensions[MODULES]) ext_restore(global.extensions[MODULES].moduleState);
    game.context.move = 0;   // allmain.c:94 moveloop_preamble(): no time passes before the first command
    game.program_state.resumed_at_prompt = true;   // nor is the map redrawn for it (allmain.js faithful_input_redraw)
    game.ffruit = global.staticOverlays.fruits.map(({ id, name }) => ({ fid: Number(id.slice(6)), fname: name }))
        .reduce((nextf, fruit) => Object.assign(fruit, { nextf }), null);
    const { presentation } = parts;
    const colors = game.iflags.customcolors !== false, symbols = game.iflags.customsymbols !== false;
    if (presentation) {
        decode(MAP_WINDOW, game, presentation.mapWindow, ctx);
        decode(DISPLAY_OPTIONS, game, presentation.displayOptions, ctx);
    }
    // the top line's and the status lines' own bookkeeping (display.js, botl.js) is still the newly built game's
    for (const key of Object.keys(game)) if (/^_(topl|prevmsg|more|botl|bl[A-Z]|status)/.test(key)) delete game[key];
    // Redraw rebuilds visibility, but notice_all_mons must not rewrite the saved spotting history.
    const spotted = members(game.fmon, 'nmon').map(mon => [mon, mon.mspotted, mon.meverseen]);
    const observed = [...ctx.made.values()].filter(obj => 'o_id' in obj).map(obj => [obj, obj.dknown]);
    const revealed = [..._engr_map.values()].map(engr => [engr, engr.erevealed]);
    const felt = game.u.bc_felt;
    // restore.c selects Rogue graphics; do.c's level-change check derives the gold fallback.
    assign_graphics(Is_rogue_level(game.u.uz) ? 1 : 0);
    // Reapplying an unchanged set would erase its installed branch wall colors.
    if (symbols !== (game.iflags.customsymbols !== false)) reset_customsymbols();
    if (colors !== (game.iflags.customcolors !== false)) reset_customcolors();
    check_gold_symbol();
    reglyph_darkroom();
    vision_reset();
    await docrt();
    for (const [obj, dknown] of observed) obj.dknown = dknown;
    for (const [engr, wasRevealed] of revealed) engr.erevealed = wasRevealed;
    importKnowledge(global, ctx);
    for (const [mon, wasSpotted, everSeen] of spotted) Object.assign(mon, { mspotted: wasSpotted, meverseen: everSeen });
    game.u.bc_felt = felt;
    // Applying saved glyphs is part of the redraw, not newly discovered terrain to announce.
    game.program_state.in_docrt = true;
    try {
        restoreMap(parts[manifest.currentLevel].map, presentation?.drawnGlyphs, { ...ctx, wallSet: wallSet(game.u.uz) });
    } finally { game.program_state.in_docrt = false; }
    if (presentation?.statusTimeShown != null) await showStatusTime(Number(presentation.statusTimeShown));
    importHistory(global.history, presentation?.messageWindow);
    return () => {
        // Runs in phase2-adapter.mjs `atPrompt` once moveloop_core() parks at the
        // command boundary: nhgetch has filed the visible line, so we now restore
        // the semantic ^P recall distance and install the saved PRNG states LAST
        // (erasing any draws consumed by bootstrap newgame(), Lua init, or docrt()).
        const { history } = global, pending = history.pendingMessage;
        const length = game._msg_history.length, offset = history.messageRecallOffset;
        if (offset) {
            game._prevmsg_next = length - Number(!!pending) - offset;
            game._prevmsg_history_length = length;
            game._prevmsg_combo = offset;
            game._prevmsg_emptyTopl = game._prevmsg_cycleEmpty = !pending;
            game._prevmsg_emptyLen = length;
        }
        if (pending?.move != null && game._msg_history.at(-1) === pending.text)
            game._msg_moves[length - 1] = Number(pending.move);
        game.coreCtx = rngContext(global.rng.core);
        game.dispCtx = rngContext(global.rng.display);
        // Re-entry can paint bot() once more, including over map row 20. Restore the
        // delivered fields and physical frame after that paint; do not evaluate bot() again.
        const tty = structuredClone(presentation?.extensions[TTY_EXTENSION]);
        if (tty) {
            for (const key of TTY_FIELDS) {
                if (key in tty.fields) game[key] = tty.fields[key];
                else delete game[key];
            }
            for (const key of TTY_OPTIONS) {
                if (key in tty.options) game.iflags[key] = tty.options[key];
                else delete game.iflags[key];
            }
            game.program_state.in_docrt = true;
            try {
                for (const { x, y, glyph: wire } of tty.buffer) drawGlyph(x, y, game.level.locations[x][y], wire, ctx);
            } finally { game.program_state.in_docrt = false; }
            const paint = new Map(tty.paint.map(([at, ...cell]) => [at, cell]));
            for (let y = 0; y < ROWNO; y++) {
                for (let x = 1; x < COLNO; x++) {
                    const loc = game.level.locations[x][y];
                    [loc.disp_ch, loc.disp_color, loc.disp_decgfx, loc.disp_attr] = paint.get(y * COLNO + x) ?? [' ', 8 /* NO_COLOR */, false, 0];
                    loc.disp_capture_cell = loc.disp_capture_cache = null;
                }
                invalidate_map_row(y);
            }
            game._screen_output = tty.screen;
            return game._screen_output;
        }
    };
}

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there (glyph and terrain) and draws what a fresh look shows.  The
// record's memory is the exporter's: put it back.  With the exporter's drawnGlyphs the map
// window becomes the exporter's too: each square shows its entry, or else
// its remembered glyph (FIELDS.md, "Drawn glyphs"); a record without the
// list keeps the redraw.
function restoreMap({ memory, columns }, drawnGlyphs, ctx) {
    const drawn = new Map(drawnGlyphs?.map(entry => [entry.y * COLNO + entry.x, entry.glyph]));
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            const at = y * COLNO + x, loc = game.level.locations[x][y];
            mapCell.dec({ terrain: 'stone', ...Object.fromEntries(Object.entries(columns).map(([key, values]) => [key, values[at]])) }, ctx, loc);
            loc.remembered_glyph = glyph.dec(memory.rememberedGlyph?.[at] ?? { kind: 'unexplored' }, ctx);
            loc.lastseentyp = mapCell.terrainCode(memory.lastSeenTerrain?.[at] ?? 'stone');
            if (!drawnGlyphs) continue;
            if (drawn.has(at)) drawGlyph(x, y, loc, drawn.get(at), ctx);
            else showGlyph(x, y, loc.remembered_glyph);

        }
    }
}
function showGlyph(x, y, descriptor) {
    if (descriptor?.cls === 'mon') {
        const { pm, female, kind } = descriptor;
        show_detected_monster_glyph(x, y, pm, { female, mtame: kind === 'pet' }, kind === 'detected');
    } else if (descriptor?.cls === 'warning') show_warning_glyph(x, y, descriptor.level);
    else if (descriptor) _show_remembered_glyph(x, y, descriptor);
    else show_glyph_cell(x, y, ' ', undefined, false, 0, 'unexplored');
}
/** Draw one drawnGlyphs entry, unless the redraw has drawn just that already. */
function drawGlyph(x, y, loc, wire, ctx) {
    if (JSON.stringify(wire) === JSON.stringify(drawnGlyph(loc, { ...ctx, loc }))) return;
    const mndx = wire.species && monsterKey.dec(wire.species);
    if (wire.kind === 'warning') show_warning_glyph(x, y, wire.level);
    else if (wire.kind === 'swallow') _show_swallow_sym(x, y, mapSymbol.dec(wire.symbol), mndx, mndx);
    else if (wire.kind !== 'monster') showGlyph(x, y, glyph.dec(wire, ctx));
    // a module species has no glyph of its own: the redraw drew it as its module declares
    else if (!ext_mon(mndx)) {
        const { gender, presentation } = wire;
        show_detected_monster_glyph(x, y, mndx, { female: gender === 'female', mtame: presentation === 'pet' }, presentation === 'detected');
        loc.disp_mon_kind = presentation;
    }
}

/** What timebot() does with `moves` equal to the turn the exporter's status line showed (FIELDS.md, "Status time shown"). */
async function showStatusTime(shown) {
    const { moves } = game;
    game.moves = shown;
    game.disp.time_botl = true;
    await timebot();
    game.moves = moves;
}

function importKnowledge(global, ctx) {
    const { knowledge, progress, staticOverlays } = global;
    for (const column of OBJECT_KNOWLEDGE.map(([, field]) => field)) game[column] = {};
    for (const { key, cIndex } of registry.enums.object) {
        const row = decode(OBJECT_KNOWLEDGE, {}, knowledge.objectTypeKnowledge[key], ctx);
        for (const [column, value] of Object.entries(row)) if (value) game[column][cIndex] = value;
    }
    importObjectTable(staticOverlays);
    game._disco = discoveries(knowledge.objectDiscoveries);
    game.quest_status = decode(QUEST, game.quest_status, progress.quest, ctx);
    game._tune = progress.castleTune;
    game.artidisco = progress.artifactDiscoveryOrder.map(artifactKey.dec);
    oracle_keys(progress.remainingOracles);
    // end.c save_killers: immediate attribution and the ordered delayed chain are independent.
    (game.svk ??= {}).killer = { id: 0, format: 0, name: '', ...progress.immediateKiller
        && decode(KILLER, {}, progress.immediateKiller, ctx),
        next: progress.delayedKillers.map(killer => decode(DELAYED_KILLER, {}, killer, ctx))
            .reduceRight((next, killer) => Object.assign(killer, { next }), null),
    };
    game.mvitals = restoreVitality(progress.monsterVitality, knowledge.eggKnowledge, ctx);
    game._artiexist = {};
    for (const [key, index] of artifactKey.all()) {
        const state = decode(ARTIFACT, {}, progress.artifacts[key], ctx);
        if (Object.values(state).some(Boolean)) game._artiexist[index] = state;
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

// The port files the line standing on row 0 (gt.toplines) into its ^P history at the next key read, as it
// did for the exporter, so that line is put back as shown-but-unfiled: a message as itself, an answered
// prompt as the prompt with its answer to come.  Any other standing line is filed already, and what the
// screen shows instead (a recalled line, or a prompt that was never gt.toplines) is not to be filed.
function importHistory(history, messageWindow) {
    const shown = messageWindow?.currentMessages.join('\n') ?? '', standing = history.pendingMessage;
    const answered = !!standing && !!shown && standing.text !== shown && standing.text.startsWith(shown);
    const filedAtNextKey = standing?.text === shown || answered;
    // a ring that is not full yet has an oldest-at-next-write entry only as a checkpoint's copy of the standing line
    const copied = history.oldestAtNextWrite && history.messages.length < game.iflags.msg_history;
    game._ckptToplSlot = copied ? standing?.text ?? null : null;
    const lines = [...history.messages.slice(copied ? 1 : 0), ...standing && !filedAtNextKey ? [standing] : []];
    game._msg_history = lines.map(line => line.text);
    game._msg_moves = lines.map(line => orNull(int64, null).dec(line.move));
    game._topl_move = orNull(int64, null).dec(standing?.move ?? null);
    game._toplEmptyAfterSuppress = !standing;
    game._pending_message = shown;
    game._topl_answered = answered ? standing.text : null;
    game._topl_suppress_once = !!shown && !standing;
    game._topl_history_recall = shown && standing && !filedAtNextKey ? shown : null;
    game._prevmsg = history.repeatSuppressionMessage;
    game.gamelog = history.gameLog.map(entry => decode(GAME_LOG_ENTRY, {}, entry, {}));
    decode(HISTORY, game, history, {});
}
