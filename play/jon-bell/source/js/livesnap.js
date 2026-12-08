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
//   - Text (FIELDS.md 3.2, 12.2): native UTF-8 byte buffers become Unicode without
//     normalization; update_topl wrapping/cursor skips become semantic history text.
//     The private tty sidecar retains changed strings' bytes and unwrapped-line
//     provenance so our own saves resume the original tty representation exactly.
//     Message moves come from each logical pline's start, including deferred result
//     producers; a joined line keeps the first message's move. UTF-8 glyph
//     descriptions preserve semantic bytes independently of the physical paint.
//     Joining an Escape-suppressed pline to an early-filed history entry retires
//     that pline's queued start too, so a later repeat gets its own move.
//     Insurance checkpoint copies retain their own text and move until the
//     next ring write, even when another pline joins the live buffer.
//   - Schema defaults (FIELDS.md 1): `portableSaveDefaults()` walks livesnap.schema.json to elide
//     defaults on export (canonical JSON) and expand them on import before decoding.
//     Water/air bubble velocities are integer-normalized so reflection's -0 is the wire enum's 0.
//
// Export flow (`exportPortableSave(config, topline)`):
//   1. Unify active level + game.levelStore via levelViews().
//   2. Walk every entity chain (assignObjectSavePart / assignMonsterSavePart) to map each entity to its single
//      owning part (`ctx.savePartOwner`), and gather billObjects, timers, and lightSources in batch
//      order (current level first, then stored levels by ascending numeric ledger, 10.2-10.3).
//   3. Encode global, each level part (manifest.levels sorted lexicographically by levelId,
//      2.1), presentation, and manifest; then strip schema defaults.
//
// Import & game re-entry flow (`validatePortableSaveBeforeSessionClose` -> `prepareImport` -> `importPortableSave`):
//   1. `validatePortableSaveBeforeSessionClose()` validates format, ruleset 5.0.x, no boundaryReseeding, exact launch
//      config (ignoring historyLimit, normalizing tzOffset), byte-identical ordered modules,
//      non-empty `modules.v1` / `moduleState` membership, and `nextLightSource` bounds
//      BEFORE touching game state (FIELDS.md 0, 4.1.1, 4.2).
//   2. phase2-adapter.mjs starts a bootstrap NethackGame with `beforeChargen: () => prepareImport()`
//      so newgame() builds all port tables/caches and loads enabled modules without prompts.
//   3. `importPortableSave()` expands schema defaults, preserves `manifest.gameId`, overwrites
//      global/dungeon/hero/entities/levels (rebuilding command bindings/autocompletions from
//      ruleset defaults + direction layout + restOnSpace), switches the active level out of
//      levelStore, applies derivations.json rebuilds (Monk `tux_penalty`, prize `nomerge`,
//      off-map monster `_mapRemoved`, `purge_monsters`, `pending_terrain_effects`, worms,
//      regions, schedules, Lua callbacks, module state), sets `context.move = 0` and
//      `resumed_at_prompt = true`, applies display options (symsets, boulder/symbol/warning
//      overrides, menuColorRules, status highlights), runs `docrt()` without learning new
//      objects, spotting monsters or revealing engravings, and restores map columns/memory,
//      drawnGlyphs, statusTimeShown, and history.
//   4. `importPortableSave()` returns an `installRng` callback that phase2-adapter.mjs runs once
//      moveloop_core() parks at the command boundary — installing the saved ISAAC64 contexts
//      and ^P recall cursor LAST so import reports `rng: []` regardless of bootstrap draws.
//      For our own saves it also restores the tty extension after the re-entry paint;
//      the adapter replaces that initial captured screen with the restored physical paint.
//   Core presentation has no live status-highlight timers, the tty viewport, or
//   unpainted control-glyph residue. The tty sidecar retains these physical details;
//   records without it resume from docrt() and their semantic drawn glyphs.
//   Continuation paints share the inventory ANSI color mapper. Animation cursors follow
//   direct status writes and Escape-suppressed pline flushes, including deferred pages.
import { game } from './gstate.js';
import { ledger_no, In_hell } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { COLNO, ROWNO, MAXNROFROOMS, MAX_NUM_WORMS, MAX_TYPE, VISITED, LFILE_EXISTS, MV_KNOWS_EGG, NHCORE_ENTER_TUTORIAL, W_WEP, W_SWAPWEP, W_QUIVER, In_mines, In_sokoban, Is_knox_level, Is_waterlevel, Is_airlevel, Is_rogue_level } from './const.js';
import { PM_MONK } from './pm.generated.js';
import { role_init } from './role.js';
import { GameMap, newobj, copy_you } from './game.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import { permonstTemplate, align_shift_cache } from './makemon.js';
import { clear_level_structures, _engr_map, _gm_migrating } from './mklev.js';
import { vision_reset } from './vision.js';
import { docrt, newclipping, _show_remembered_glyph, show_glyph_cell, show_detected_monster_glyph, show_warning_glyph, _show_swallow_sym, capture_painted_frame, reglyph_darkroom, invalidate_map_row, topline_started } from './display.js';
import { bot, timebot, check_gold_symbol } from './botl.js';
import { assign_graphics } from './symbols.js';
import { reset_customsymbols } from './utf8map.js';
import { reset_customcolors } from './glyphs.js';
import { worn } from './worn.js';
import { is_weptool } from './mhitm.js';
import { adj_erinys } from './mon.js';
import { oracle_keys } from './rumors.js';
import { nhl_callback, nhcb_name, tutorial_hunger_completed } from './nhlua.js';
import {
    encode, decode, members, linkList, schema, registry, int64, nativeText, orNull, ledgerLevel, dungeonName, point,
    chain, objChain, monChain, monsterRef, entityId, objectSlot, objectKey, monsterKey, artifactKey, moduleKey, mapSymbol, enumOf, mapEntries,
} from './livesnap_codecs.js';
import { MKOBJ_OC_PROB, MKOBJ_OC_CLASS, MKOBJ_OC_COLOR, MKOBJ_OCLASS_PROB_TOTALS } from './mkobj_data.js';
import { MKOBJ_OC_MATERIAL, MKOBJ_OC_OPROP } from './mkobj_erosion_meta.js';
import { OC_DESCR } from './oc_descr_data.js';
import { OC_DIR } from './nhlobj.js';
import { bubbles_up } from './mkmaze.js';
import { quest_text_loaded } from './nhlib.js';
import { light_chain, lights_rest_snapshot } from './light.js';
import { worms_save_snapshot, worms_rest_snapshot, place_wsegs } from './worm.js';
import { regions_save_snapshot, regions_rest_snapshot } from './region.js';
import { ext_types, ext_loaded, ext_restore, ext_mon } from './ext_host.js';
import { isWanNothingNodir, object_tough, object_runtime_rest_snapshot } from './o_init.js';
import * as F from './livesnap_fields.js';

/** C keeps subrooms after the main rooms: rooms[MAXNROFROOMS + 1 ..]. */
const SUBROOM_BASE = MAXNROFROOMS + 1, RULESET = registry.ruleset;
const OMIT_SCHEMA_DEFAULTS = false, RESTORE_SCHEMA_DEFAULTS = true;
const CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
/** The two kit extensions (FIELDS.md 4.1.1): a game's modules, a level's farlook descriptions. */
const MODULES = 'ai.mazesofmenace.phase2.modules.v1', MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
// Wizard switches have no core schema fields; preserve enabled switches for our own saves.
const WIZARD_OPTIONS = 'org.mazesofmenace.wizard-options.v1';
const pileChain = chain('object', 'nexthere'), nullableInt64 = orNull(int64, null);
const keyed = records => mapEntries(records, r => [r.id, r]), ids = records => records.map(r => r.id);
const partRef = part => ({ partId: part.partId, format: part.format });
const GLOBAL_TABLES = [
    ['identity', F.IDENTITY], ['time', F.TIME], ['player', F.PLAYER],
    ['gameplayFlags', F.GAMEPLAY_FLAGS], ['hero', F.HERO], ['commandContext', F.COMMAND_CONTEXT],
];

// ── schema defaults ────────────────────────────────────────────────────────
// The schema marks every defaultable property (`x-livesnap-default: true`).
// `portableSaveDefaults(value, node, expand)` resolves `$ref` and `oneOf`/`anyOf` unions via `inArm()`
// (which maps module object/monster keys through `moduleLikeTypes` filled by `learnModuleDefaultTypes()`),
// then for each object property with `x-livesnap-default: true`, omits keys whose serialized
// value equals `property.default` when `expand=false` (export) and inserts
// `structuredClone(property.default)` for absent keys when `expand=true` (import).
const resolve = node => node?.$ref ? { ...resolve(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined } : node;
const typeOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const moduleLikeTypes = new Map();
function learnModuleDefaultTypes(bundle) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleLikeTypes.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleLikeTypes.set(key, like);
}
/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function inArm(value, node) {
    const arm = resolve(node), tag = moduleLikeTypes.get(value) ?? value, vt = typeOf(value);
    if (arm.type && ![arm.type].flat().some(t => t === vt || t === 'integer' && vt === 'number')) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (vt !== 'object') return true;
    return (arm.required ?? []).every(k => k in value)
        && Object.entries(arm.properties ?? {}).every(([k, prop]) => !(k in value)
            || typeOf(value[k]) === 'object' || inArm(value[k], { ...resolve(prop), oneOf: undefined, anyOf: undefined }));
}
function portableSaveDefaults(value, node, expand) {
    let at = resolve(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);) at = resolve(arms.find(arm => inArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value)) return at?.items ? value.map(item => portableSaveDefaults(item, at.items, expand)) : value;
    if (typeOf(value) !== 'object') return value;
    const out = {}, props = at?.properties ?? {};
    for (const [k, prop] of Object.entries(props)) {
        const isDef = prop['x-livesnap-default'] === true;
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, expand);
            if (expand || !isDef || JSON.stringify(member) !== JSON.stringify(prop.default)) out[k] = member;
        } else if (expand && isDef) out[k] = structuredClone(prop.default);
    }
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, expand);
    return out;
}

// ── export ─────────────────────────────────────────────────────────────────
const hex64 = w => w.toString(16).padStart(16, '0'), u64 = h => BigInt(`0x${h}`);
const rngStream = c => ({
    algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
    accumulator: hex64(c.a), lastResult: hex64(c.b), counter: hex64(c.c),
    remaining: c.n, memory: c.m.map(hex64), results: c.r.map(hex64),
});
const rngContext = s => ({
    a: u64(s.accumulator), b: u64(s.lastResult), c: u64(s.counter),
    n: s.remaining, m: s.memory.map(u64), r: s.results.map(u64),
});
/** The seed as init_isaac64() feeds it: eight little-endian bytes (rnd.c:43). */
const seedBytes = seed => Array.from({ length: 8 }, (_, i) => Number((BigInt(seed) >> BigInt(8 * i)) & 0xffn));

// A level, in play or stored, as the bundle savelev() files: the current
// level's pieces are fields of `game`, a stored level's are in game.levelStore.
// Import counterpart (`importPortableSave()`): populates `game.levelStore` for all manifest.levels,
// extracts & deletes `current = ledger_no(game.u.uz)`, clears `LFILE_EXISTS` on `level_info[current]`,
// subtracts `stored.omoves` from each stored level's `stasis_until`, and installs `LEVEL_PIECES`,
// `_track`, `_engr_map`, `waterLevel.dec()`, `worms_rest_snapshot()`, `regions_rest_snapshot()` onto `game`.
const LEVEL_PIECES = ['level', 'stairs', 'fmon', 'fobj', 'ftrap', 'updest', 'dndest', 'exclusion_zones', 'billobjs'];
function levelViews() {
    const views = new Map([...game.levelStore ?? []].map(([ledger, view]) => [ledger, { ...view, stored: true }]));
    return views.set(ledger_no(game.u.uz), {
        ...mapEntries(LEVEL_PIECES, p => [p, game[p]]), omoves: game.moves, track: game._track, engravings: _engr_map,
        worms: worms_save_snapshot(), regions: { ...regions_save_snapshot(), current: true },
        timers: members(game.gt?.timer_base), light_sources: members(light_chain()),
    });
}

/** Every object of a chain with everything inside it, each mapped to its owning part. */
function assignObjectSavePart(ctx, part, head) {
    for (const obj of members(head, 'nobj')) { ctx.savePartOwner.set(obj, part); assignObjectSavePart(ctx, part, obj.cobj); }
}
function assignMonsterSavePart(ctx, part, head) {
    for (const mon of members(head, 'nmon')) { ctx.savePartOwner.set(mon, part); assignObjectSavePart(ctx, part, mon.minvent); }
}
/** The records of the entities `part` owns, keyed by id. */
const entities = (ctx, part, kind, codec) => mapEntries(
    [...ctx.savePartOwner].filter(([entity, owner]) => owner === part && kind in entity),
    ([entity]) => [entityId(kind === 'o_id' ? 'object' : 'monster', entity), codec(entity, ctx)]);

/**
 * MapColumns and cell memory: scans row-major (`y` 0..ROWNO-1, `x` 0..COLNO-1),
 * builds one column array per MapColumns field, and omits any column where every
 * cell equals `MAP_DEFAULTS[field]` (or `false`); omits `rememberedGlyph` if all
 * `{ kind: 'unexplored' }` and `lastSeenTerrain` if all `'stone'`.
 * Import counterpart: `restoreMapMemoryAndDrawnGlyphs(level, map, drawnGlyphs, ctx, x0 = 1)` — shared by
 * `importLevel()` (`x0 = 0, drawnGlyphs = null`) and `importPortableSave()` (after `docrt()`,
 * under `program_state.in_docrt = true`, `x0 = 1`): decodes `mapCell` fields, restores
 * `loc.remembered_glyph` (default `{ kind: 'unexplored' }`) and `loc.lastseentyp` (default `'stone'`),
 * and when `drawnGlyphs` is present calls `drawGlyph(x, y, loc, drawn.get(at) ?? rem, ctx)`
 * (skipping `ext_mon` species and delegating to `showGlyph()`).
 */
function compressMapColumns(level, ctx) {
    const cells = [], rememberedGlyph = [], lastSeenTerrain = [];
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 0; x < COLNO; x++) {
            const loc = level.locations[x][y];
            cells.push(F.mapCell.enc(loc));
            rememberedGlyph.push(F.glyph.enc(loc.remembered_glyph, { ...ctx, loc }));
            lastSeenTerrain.push(F.mapCell.terrainKey(loc.lastseentyp));
        }
    }
    const fieldNames = [...new Set(cells.flatMap(Object.keys))];
    const initial = f => f in F.MAP_DEFAULTS ? F.MAP_DEFAULTS[f] : false;
    const varies = (f, col) => col.some(v => v !== initial(f));
    const columns = Object.fromEntries(fieldNames.map(f => [f, cells.map(c => f in c ? c[f] : initial(f))]).filter(([f, col]) => varies(f, col)));
    return {
        width: COLNO, height: ROWNO, cellOrder: 'row-major-yx', columns,
        memory: {
            ...rememberedGlyph.some(s => s.kind !== 'unexplored') && { rememberedGlyph },
            ...varies('terrain', lastSeenTerrain) && { lastSeenTerrain },
        },
    };
}

/** The level's wall glyph family (display.c back_to_glyph). */
const wallSet = uz => In_mines(uz) ? 'Mines' : In_hell(uz) ? 'Gehennom' : Is_knox_level(uz) ? 'Fort Ludios'
    : In_sokoban(uz) ? 'Sokoban' : 'main';

/**
 * Encode one `level:<ledger>` part (active or stored); paired with `importLevel()` / `importPortableSave()`:
 *   - rooms/subrooms: `SUBROOM_BASE = MAXNROFROOMS + 1` (41); `importLevel()` splits at `roomnoidx > MAXNROFROOMS`,
 *     appends `{ hx: -1 }` sentinels, mirrors subrooms into `level.rooms[SUBROOM_BASE + i]`, sets `nsubrooms`.
 *   - ordering.piles: row-major `level.levelObjects[x][y]` via `pileChain = chain('object', 'nexthere')`,
 *     independent of `ordering.floorObjects` (`objChain = chain('object', 'nobj')` from `view.fobj`);
 *     `importLevel()` decodes `ordering.piles` via `pileChain.dec()` into `level.levelObjects[x][y]`.
 *   - billobjs & misc: `importLevel()` rebuilds `billobjs` by filtering `ctx.billObjects` to objects
 *     whose `placement.shopkeeper.$ref.startsWith(part.partId + '#')`; also restores `stairs` (`next`),
 *     `exclusions` (`EXCLUSION_ZONE`), `updest`/`dndest` (`arrivalDestination`), `track` (`HERO_TRACK.slice(1)`),
 *     `bonesinfo` (`cemetery`), and `damagelist` (`shopDamage`).
 *   - stasis_until: stored levels add `view.omoves` (save.c:570); `importPortableSave()` subtracts `stored.omoves` back.
 *   - engravings: reversed newest-first on export, reversed back to creation order in `importLevel()`;
 *     traps: `ftrap` linked newest-first, `level.traps` reversed to creation order in `importLevel()`.
 *   - worms (`levelViews` calls `worms_save_snapshot` -> `worm:<n>` <-> `importWorms` rebuilds `wheads`/`wtails`/`wgrowtime`
 *     + `importPortableSave` calls `worms_rest_snapshot` & `place_wsegs(mon, null)`);
 *     regions (`regions_save_snapshot` -> `region:<i+1>` <-> `regions_rest_snapshot(view.regions, 0, true)`).
 *   - waterLevel: emitted on Plane of Water/Air (via `waterLevel.enc` / `bubbles_state()`, active or stored `view.bubbles`);
 *     `importLevel()` builds stored snapshot via `waterLevel.toSnapshot()`, `importPortableSave()` calls `waterLevel.dec()` on active level.
 */
function levelDocument(ledger, view, base) {
    const part = `level:${ledger}`, uz = ledgerLevel(ledger), { level } = view;
    // C getlev() reconstructs a stored level's doorindex from its last main room.
    const lastRoom = level.rooms[level.nroom - 1], doorindex = view.stored
        ? (lastRoom?.fdoor | 0) + (lastRoom?.doorct | 0) : level.doorindex;
    const ctx = { ...base, part, wallSet: wallSet(uz) };
    const rooms = [...level.rooms.slice(0, level.nroom), ...(level._subrooms ?? []).slice(0, level._nsubroom | 0)];
    ctx.roomIds = new Map(rooms.map((r, i) => [r, `room:${i < level.nroom ? i : SUBROOM_BASE + i - level.nroom}`]));
    const roomRecords = rooms.map(r => ({ ...encode(F.ROOM, r, ctx), id: ctx.roomIds.get(r) }));
    const stairs = members(view.stairs).map(s => encode(F.STAIRWAY, s, ctx));
    const traps = members(view.ftrap, 'ntrap').map(t => encode(F.TRAP, t, ctx));
    // the port's engraving table is in creation order; C's chain has the newest first
    const engravings = [...view.engravings ?? []].reverse().map(([at, engr]) => {
        const [engr_x, engr_y] = at.split(',').map(Number);
        return encode(F.ENGRAVING, { ...engr, engr_x, engr_y }, ctx);
    });
    const lights = ctx.lights.filter(l => l.part === part).map(l => l.record);
    const worms = (view.worms?.wtails ?? []).flatMap((tail, n) => tail ? [{
        id: `worm:${n}`, monster: monsterRef.enc(members(view.fmon, 'nmon').find(m => m.wormno === n), ctx),
        segments: F.wormSegments.enc(tail), nextGrowthMove: int64.enc(view.worms.wgrowtime[n]),
    }] : []);
    const live = view.regions?.regions?.slice(0, view.regions.n_regions) ?? [];
    const regions = live.map((reg, i) => ({ id: `region:${i + 1}`,
        ...F.region.enc(reg, { ...ctx, lastActive: view.omoves, current: !!view.regions.current }) }));
    // `ordering.piles` walks `levelObjects[x][y]` in row-major order via `pileChain` (`nexthere`),
    // independent of `ordering.floorObjects` (`objChain.enc(view.fobj)` along `nobj`).
    const piles = [];
    for (let y = 0; y < ROWNO; y++)
        for (let x = 0; x < COLNO; x++)
            if (level.levelObjects[x][y]) piles.push({ at: [x, y], objects: pileChain.enc(level.levelObjects[x][y]) });
    return {
        format: 'nethack-livesnap-level-1', schemaVersion: 1, ruleset: RULESET, partId: part, levelId: part,
        identity: F.levelAddress.enc(uz, ctx), lastActiveMove: int64.enc(view.omoves),
        regionAllocationCapacity: view.regions?.current ? view.regions.max_regions | 0 : live.length,
        // save.c:570: a stored level keeps stasis_until relative to the move it was left on
        flags: encode(F.LEVEL_FLAGS, { ...level.flags, stasis_until: (level.flags.stasis_until | 0) + (view.stored ? view.omoves : 0) }, ctx),
        arrival: { upDestination: F.arrivalDestination.enc(view.updest, ctx), downDestination: F.arrivalDestination.enc(view.dndest, ctx) },
        map: compressMapColumns(level, ctx), doors: level.doors.slice(0, doorindex).map(point.enc),
        rooms: keyed(roomRecords), roomOrder: ids(roomRecords),
        entities: {
            monsters: entities(ctx, part, 'm_id', m => encode(F.MONSTER, m, ctx)),
            objects: entities(ctx, part, 'o_id', o => F.object.enc(o, ctx)),
            traps: keyed(traps), engravings: keyed(engravings), stairs: keyed(stairs), regions: keyed(regions),
            lightSources: keyed(lights), worms: keyed(worms),
            cemetery: F.cemetery.enc(level.bonesinfo, ctx), shopDamage: F.shopDamage.enc(level.damagelist, ctx),
        },
        ordering: {
            monsters: monChain.enc(view.fmon), floorObjects: objChain.enc(view.fobj),
            buriedObjects: objChain.enc(level.buriedobjlist), piles,
            traps: ids(traps), engravings: ids(engravings), stairs: ids(stairs), regions: ids(regions),
            lightSources: ids(lights), worms: ids(worms),
        },
        exclusions: (view.exclusion_zones ?? []).map(z => encode(F.EXCLUSION_ZONE, z, ctx)),
        heroTrack: encode(F.HERO_TRACK, view.track, ctx),
        waterLevel: (Is_waterlevel(uz) || Is_airlevel(uz)) && (!view.stored || view.bubbles)
            ? F.waterLevel.enc(Is_waterlevel(uz), view.stored ? view.bubbles : null) : null,
        specialState: { kind: 'none', data: {} },
        extensions: mapDescriptions(level),
    };
}

/**
 * `ai.mazesofmenace.phase2.map-descriptions.v1`: encodes `level.mapdesc` ("x,y" -> description)
 * as row-major sorted `{ position: [x, y], ...description }` (omitted if empty).
 * Import counterpart (`importLevel()`): maps `part.extensions[MAP_DESCRIPTIONS].descriptions`
 * back into `level.mapdesc` keyed by `String(position)`.
 */
function mapDescriptions(level) {
    const descriptions = Object.entries(level.mapdesc ?? {})
        .map(([at, d]) => ({ position: at.split(',').map(Number), ...d }))
        .sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
    return descriptions.length ? { [MAP_DESCRIPTIONS]: { descriptions } } : {};
}

/**
 * `ai.mazesofmenace.phase2.modules.v1` (`MODULES`): enabled `modules` (`{ id, version, namespace }`),
 * `moduleState` (`structuredClone(game.ext.state)`), `objectTypes`/`monsterTypes` (`{ key, like }`),
 * and `artifactTypes` (`{ key: 'mod:'+id }`).
 * Import counterpart: `importPortableSave()` calls `ext_restore(global.extensions[MODULES].moduleState)`
 * (js/ext_host.js) to validate schema_version, replace `game.ext.state` wholesale, and rebuild `game.ext.reflect`.
 */
function modulesExtension() {
    const typeList = (types, like) => Object.values(types).map(t => ({ key: moduleKey(t), ...like && { like: like.enc(t.like) } }));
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
// Export counterpart of `restoreDungeonMetadata()` (and `knowledgeState()`, which merges `_mapseen_entries`,
// `_mapseen_features`, `_level_msrooms`, and `OVERVIEW_FLAGS` into `levelOverview`):
//   - Export: keys `dungeons` by `dungeonName(dnum)` (keeping 'Sokoban' for a replaced branch),
//     emits `themedRoomsAlignmentOrder` when `_luathemes_loaded[dnum]`, sorts unplaced-endpoint branches
//     after placed ones in `branchOrder`, unions views + VISITED + `_mapseen_entries` into
//     `generatedLevels` with `_level_custom` annotations, and exports `planeBubbleTraversal` via `bubbles_up()`.
//   - Import (`restoreDungeonMetadata()`): decodes `DUNGEON`, `_luathemes_loaded`/`_themedAlign`, `_dungeon_branches`
//     (and relinks `seen.br` into `_dungeon_branches`), `_sp_levchn`, `LEVEL_ANCHORS`, `DUNGEON_NUMBERS`,
//     `bubbles_up(planeBubbleTraversal === 'forward')`, rebuilds `game.level_info` with
//     `(level.visited && VISITED) | (level.partExists && LFILE_EXISTS)` (then `importPortableSave()` clears
//     `LFILE_EXISTS` on current level), and populates `game._level_custom` from non-null annotations.
function generatedDungeonState(views, ctx) {
    const branches = game._dungeon_branches.map(b => encode(F.BRANCH, b, ctx));
    const specials = game._sp_levchn.map((s, i) => [`special:${i + 1}`, encode(F.SPECIAL_LEVEL, s, ctx)]);
    const generated = new Set([...views.keys(),
        ...Object.keys(game.level_info ?? {}).filter(l => game.level_info[l].flags & VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: mapEntries(game.dungeons, (d, dnum) => [dungeonName(dnum), {
            ...encode(F.DUNGEON, d, ctx),
            // nhlib.lua's shuffled align[], once makerooms() has loaded this dungeon's themed rooms
            themedRoomsAlignmentOrder: game._luathemes_loaded?.[dnum] ? game._themedAlign.map(n => THEME_ALIGNMENTS[n]) : null,
        }]),
        // C sorts a branch whose near end is not placed yet after all the others
        branches: keyed(branches), branchOrder: ids([...branches].sort((a, b) => (a.endpointA.kind === 'unplaced') - (b.endpointA.kind === 'unplaced'))),
        specialLevels: Object.fromEntries(specials), specialLevelOrder: specials.map(([id]) => id),
        generatedLevels: mapEntries([...generated], ledger => [`level:${ledger}`, {
            level: `level:${ledger}`, address: F.levelAddress.enc(ledgerLevel(ledger), ctx),
            visited: !!(game.level_info?.[ledger]?.flags & VISITED), partExists: views.has(ledger),
            annotation: game._level_custom?.[annotationKey(ledger)] ? nativeText.enc(game._level_custom[annotationKey(ledger)]) : null,
        }]),
        ...encode(F.DUNGEON_NUMBERS, game, ctx), levelAnchors: encode(F.LEVEL_ANCHORS, game, ctx),
        planeBubbleTraversal: bubbles_up() ? 'forward' : 'reverse',
        invocationPosition: game.svi?.inv_pos?.x ? point.enc(game.svi.inv_pos) : null,
    };
}

/** The game's per-type columns (_oc_name_known[otyp], ...) read as one row for `otyp`. */
const objectRow = otyp => new Proxy(game, { get: (g, col) => g[col]?.[otyp] });
// The port keeps mapseen's flags (all LEVEL_MEMORY_FLAGS except `oracle`) in `_level_<table>` maps.
const OVERVIEW_FLAGS = F.LEVEL_MEMORY_FLAGS.map(([, f]) => f).filter(f => f !== 'oracle')
    .map(f => [f, f === 'unreachable' ? 'notreachable' : f === 'sokosolved' ? 'soko_solved' : f]);
function overviewMemory(seen) {
    const key = `${seen.dnum}:${seen.dlevel}`, feat = game._mapseen_features?.[key] ?? seen.feat ?? {};
    return {
        ...seen, feat, custom: game._level_custom?.[key], msrooms: game._level_msrooms?.[key],
        flags: { ...seen.flags, oracle: feat.oracle, ...mapEntries(OVERVIEW_FLAGS, ([fl, tbl]) => [fl, game[`_level_${tbl}`]?.[key] ?? seen.flags?.[fl]]) },
    };
}
// Export counterpart of `importKnowledge()` (`objectDiscoveries`: `discoveryOrder()` flattens `_disco`
// in ascending numeric `oclass` order -> `discoveries()` regroups by `MKOBJ_OC_CLASS[otyp]`;
// `objectTypeKnowledge`: `objectRow(cIndex)` is a `new Proxy(game, { get: (g, col) => g[col]?.[cIndex] })`
// reading per-type columns + `{ encountered: true, nameKnown: true }` for `ext_types.objects`;
// `eggKnowledge`) and `restoreDungeonMetadata()` (`levelOverview` via `overviewMemory()`).
function knowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: discoveryOrder(game._disco),
        objectTypeKnowledge: Object.fromEntries([
            ...registry.enums.object.map(({ key, cIndex }) => [key, encode(F.OBJECT_KNOWLEDGE, objectRow(cIndex), ctx)]),
            ...Object.values(ext_types.objects).map(type => [moduleKey(type), { encountered: true, nameKnown: true }]),
        ]),
        levelOverview: mapEntries(game._mapseen_entries ?? [], seen => {
            const lev = { dnum: seen.dnum, dlevel: seen.dlevel };
            return [`level:${ledger_no(lev)}`, encode(F.LEVEL_MEMORY, { ...overviewMemory(seen), lev }, ctx)];
        }),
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
// Used by both `knowledgeState()`/`progressState()`/`importKnowledge()` (`game.mvitals = restoreVitality(...)`)
// and `tutorialSuspensionState()`/`restoreTutorialSuspension()` (`game.gg.gmst_mvitals`).  `monsterKey.all()` covers native + module species.
const eggKnowledge = vitals => mapEntries(monsterKey.all().filter(([, mndx]) => vitals?.[mndx]?.mvflags & MV_KNOWS_EGG), ([k]) => [k, true]);
const vitalityState = (vitals, ctx) => mapEntries(monsterKey.all(), ([k, mndx]) => [k, encode(F.MONSTER_VITALITY, vitals?.[mndx] ?? {}, ctx)]);
function restoreVitality(rows, eggs, ctx) {
    const vitals = {};
    for (const [key, mndx] of monsterKey.all()) {
        const vital = rows?.[key] ? decode(F.MONSTER_VITALITY, {}, rows[key], ctx) : {};
        if (eggs?.[key]) vital.mvflags |= MV_KNOWS_EGG;
        if (Object.values(vital).some(Boolean)) vitals[mndx] = vital;
    }
    return vitals;
}
/** The suspended ordinary game shares the active game's entity registry. */
const suspendedRealGame = () => ({ ...game, u: copy_you(game.gg.gmst_ubak ?? game.u), invent: game.gg.gmst_invent,
    spl_book: game.gg.gmst_spl_book, context: { travel: false }, unweapon: false, youmonst: { cham: -1 } });
function tutorialSuspensionState(ctx) {
    const gg = game.gg;
    let suspension = null;
    if (gg.gmst_stored) {
        const parked = suspendedRealGame(), inv = members(parked.invent, 'nobj');
        for (const [mask, slot] of worn) parked.u[slot] = inv.find(o => o.owornmask & mask) ?? null;
        suspension = { moves: int64.enc(gg.gmst_moves), hero: encode(F.HERO, parked, { ...ctx, game: parked }),
            objectDiscoveries: discoveryOrder(gg.gmst_disco), monsterVitality: vitalityState(gg.gmst_mvitals, ctx),
            eggKnowledge: eggKnowledge(gg.gmst_mvitals) };
    }
    return { hungerWarningCompleted: tutorial_hunger_completed(), suspension };
}
function restoreTutorialSuspension(tutorial, ctx) {
    tutorial_hunger_completed(tutorial.hungerWarningCompleted);
    const saved = tutorial.suspension;
    if (!saved) { game.gg.gmst_stored = false; game.gg.gmst_invent = null; return; }
    const parked = suspendedRealGame();
    decode(F.HERO, parked, saved.hero, { ...ctx, game: parked });
    Object.assign(game.gg, { gmst_stored: true, gmst_moves: Number(saved.moves), gmst_ubak: copy_you(parked.u),
        gmst_invent: parked.invent, gmst_spl_book: parked.spl_book, gmst_disco: discoveries(saved.objectDiscoveries),
        gmst_mvitals: restoreVitality(saved.monsterVitality, saved.eggKnowledge, ctx) });
}

function progressState(ctx) {
    const killer = game.svk?.killer;
    return {
        quest: encode(F.QUEST, game.quest_status, ctx),
        artifacts: mapEntries(artifactKey.all(), ([k, i]) => [k, encode(F.ARTIFACT, game._artiexist?.[i] ?? {}, ctx)]),
        artifactDiscoveryOrder: (game.artidisco ?? []).filter(Boolean).map(artifactKey.enc),
        monsterVitality: vitalityState(game.mvitals, ctx), remainingOracles: oracle_keys(), castleTune: game._tune ?? '',
        immediateKiller: killer?.name ? encode(F.KILLER, killer, ctx) : null,
        delayedKillers: members(killer?.next).map(d => encode(F.DELAYED_KILLER, d, ctx)),
    };
}

const WAN_NOTHING = objectKey.dec('wand of nothing'), ZAP_CLASSES = ['wand', 'spellbook'];
/** The mutable part of one object-table slot (o_init.c shuffles and gem probabilities). */
function objectDefinition({ cIndex, class: oclass }) {
    const shown = game._objDescrIdx?.[cIndex] ?? cIndex;
    return {
        unidentifiedDescription: OC_DESCR[shown] ?? null,
        color: enumOf('color').enc(game._objColors?.[cIndex] ?? MKOBJ_OC_COLOR[cIndex]),
        material: enumOf('material').enc(MKOBJ_OC_MATERIAL[cIndex]),
        tough: object_tough(cIndex), generationProbability: MKOBJ_OC_PROB[cIndex],
        directionBehavior: F.objectDirection.enc(cIndex === WAN_NOTHING && isWanNothingNodir() ? 1 : OC_DIR[cIndex], ZAP_CLASSES.includes(oclass)),
        descriptionSource: shown === cIndex ? null : objectSlot.enc(shown),
    };
}
// Export counterpart of `importObjectTable()` (which restores MKOBJ_OC_MATERIAL, MKOBJ_OC_PROB,
// `_objDescrIdx`/`_objDescriptions`/`_objColors`/`_objMaterials`/`_objTough`, recomputes
// MKOBJ_OCLASS_PROB_TOTALS, and calls `object_runtime_rest_snapshot()` in js/o_init.js).
// `appearanceDefinitions` encodes `registry.enums.objectAppearance` via `objectDefinition(e)`
// omitting `generationProbability` and `directionBehavior`.
function staticOverlays() {
    return {
        fruits: members(game.ffruit, 'nextf').map(f => ({ id: `fruit:${f.fid}`, name: nativeText.enc(f.fname) })),
        objectDefinitions: Object.fromEntries([
            ...registry.enums.object.map(e => [e.key, objectDefinition(e)]),
            // 4.1.1: a module type is its `like` type's slot with its own material, never generated
            ...Object.values(ext_types.objects).map(type => {
                const like = registry.enums.object.find(e => e.cIndex === type.like);
                return [moduleKey(type), {
                    ...objectDefinition(like), unidentifiedDescription: null, descriptionSource: null, generationProbability: 0,
                    ...like.class === 'wand' && { directionBehavior: 'non-directional' },
                    ...type.material !== undefined && { material: enumOf('material').enc(type.material) },
                }];
            }),
        ]),
        appearanceDefinitions: mapEntries(registry.enums.objectAppearance, e => {
            const { generationProbability, directionBehavior, ...overlay } = objectDefinition(e);
            return [e.key, overlay];
        }),
    };
}

/** 11.5: which of the four Lua callback tables hold their one tutorial handler. */
const CALLBACKS = ['commandBefore', 'levelEnter', 'levelLeave', 'endTurn'];
const TUTORIAL_FUNCTIONS = ['tutorial_cmd_before', 'tutorial_enter', 'tutorial_leave', 'tutorial_turn'];
const scriptState = () => ({
    kind: 'upstream-5.0.0',
    data: {
        callbacks: mapEntries(CALLBACKS, (name, i) => [name, game.nhcb_counts?.[i] ? [registry.enums[`${name}Handler`][0].key] : []]),
        tutorialTransitionAvailable: !!game.nhcore_call_available?.[NHCORE_ENTER_TUTORIAL],
        questTextLoaded: quest_text_loaded(),
    },
});

/** 12.2: the ^P ring, gt.toplines (not yet in the ring) and the game log. */
function normalizeMessageHistoryText(text, semantic = text) {
    // update_topl replaces wrapping spaces with newlines in the semantic buffer.
    // getlin/putmsghistory bypass that loop. Terminal cursor skips are spaces.
    let wire = semantic.replace(/\x1b\[(\d+)C/g, (_, n) => ' '.repeat(Number(n)));
    if (!game._getlin_hist?.has(text)) {
        // Replaces /\x1b\[(\d+)C/g cursor-right escapes with spaces, then wraps lines >= 80 chars
        // unless exempted by `game._getlin_hist?.has(text)` (getlin/putmsghistory bypass update_topl).
        const rows = [];
        while (wire.length >= 80) {
            let i = 79;
            while (i && wire[i] !== ' ') --i;
            if (!i) i = wire.indexOf(' ');
            if (i < 0) break;
            rows.push(wire.slice(0, i));
            wire = wire.slice(i + 1);
        }
        wire = [...rows, wire].join('\n');
    }
    wire = nativeText.enc(wire);
    return String(wire) === text ? wire : Object.assign(new String(wire), { bytes: text });
}
// Export: splices `_ckptToplSlot`/`_ckptToplMove` at index 0 when `_ckptToplHistoryLength === _msg_history.length`
// (`oldestAtNextWrite = copied || messages.length === capacity`), computes `messageRecallOffset` from `_prevmsg_next`/`_prevmsg_combo`.
// Import (`importHistory(history, messageWindow)`): `shown = messageWindow.currentMessages.join('\n')`,
// `standing = history.pendingMessage`, `answered = standing.text !== shown && standing.text.startsWith(shown)`,
// `filedAtNextKey = standing?.text === shown || answered`; checkpoint copy when `oldestAtNextWrite && messages.length < iflags.msg_history`
// (`_ckptToplSlot`/`_ckptToplMove` from `messages[0]`, sliced off `lines`); sets `_pending_message = shown`,
// `_topl_answered`, `_topl_suppress_once = !!shown && !standing`, `_topl_history_recall = shown && standing && !filedAtNextKey ? shown : null`,
// `_toplEmptyAfterSuppress = !standing`. Deferred `installRng` restores `_prevmsg_next`/`_prevmsg_combo`/`_prevmsg_emptyTopl`/`_msg_moves[last]`.
function historyState(ctx) {
    topline_started();
    const filed = (game._msg_history ?? []).map((t, i) => ({ text: normalizeMessageHistoryText(t, game._msg_semantics?.[i] ?? t), move: nullableInt64.enc(game._msg_moves[i]) }));
    const standing = game._toplEmptyAfterSuppress ? null : filed.pop() ?? null;
    const cap = game.iflags.msg_history | 0, messages = cap ? filed.slice(-cap) : [];
    // topl.c:186 remember_topl() under a level change's checkpoint copies the standing line into the ring's
    // next slot without advancing (_ckptToplSlot): until the next ring write, that copy is the oldest
    const copied = cap > 0 && !!standing && !!game._ckptToplSlot && game._ckptToplHistoryLength === game._msg_history.length;
    if (copied) messages.splice(0, messages.length === cap ? 1 : 0, { text: normalizeMessageHistoryText(game._ckptToplSlot), move: nullableInt64.enc(game._ckptToplMove) });
    const recalling = game._prevmsg_next != null && game._prevmsg_history_length === game._msg_history.length;
    const offset = !recalling || game._prevmsg_next === -1 ? 0 : game.iflags.prevmsg_window === 'c' ? game._prevmsg_combo | 0
        : game._msg_history.length - Number(!!standing) - game._prevmsg_next;
    return {
        messageRecallOffset: Math.max(0, Math.min(messages.length, offset)),
        messages, pendingMessage: standing, oldestAtNextWrite: copied || messages.length === cap,
        repeatSuppressionMessage: nativeText.enc(game._prevmsg),
        gameLog: (game.gamelog ?? []).map(e => encode(F.GAME_LOG_ENTRY, e, ctx)),
        ...encode(F.HISTORY, game, ctx),
    };
}

// Global part (`parts.global`).  Note:
//   - `identity.gameId` comes from `ctx.gameId` (`game._livesnapGameId ?? 'game:'+seed+':'+datetime`)
//     and is restored to `game._livesnapGameId = manifest.gameId` in `importPortableSave()`.
//   - `rng.lua` is a reserved untouched stream seeded from `currentSeed` (FIELDS.md 4.4); on import,
//     `importPortableSave()` restores ONLY `coreCtx` and `dispCtx` via `rngContext()` in `installRng` and ignores `rng.lua`.
//   - `extensions[WIZARD_OPTIONS]` (`org.mazesofmenace.wizard-options.v1`: `{ noHunger, noMonsterGeneration }`)
//     preserves `iflags.debug_hunger`/`debug_mongen` when set, restored in `importPortableSave()`.
function globalDocument(ctx) {
    const tables = mapEntries(GLOBAL_TABLES, ([k, tbl]) => [k, encode(tbl, game, ctx)]);
    return {
        format: 'nethack-livesnap-global-1', schemaVersion: 1, ruleset: RULESET, partId: 'global',
        ...tables, identity: { gameId: ctx.gameId, ...tables.identity },
        rng: {
            core: rngStream(game.coreCtx), display: rngStream(game.dispCtx),
            // FIELDS.md 4.4: `lua` is a reserved stream that gameplay never draws from;
            // emit a fresh ISAAC64 context seeded from the 8 little-endian bytes of seed.
            lua: rngStream(isaac64_init(seedBytes(game.currentSeed))),
        },
        tutorial: tutorialSuspensionState(ctx), dungeon: generatedDungeonState(ctx.views, ctx), knowledge: knowledgeState(ctx),
        progress: progressState(ctx), staticOverlays: staticOverlays(), scriptState: scriptState(), history: historyState(ctx),
        entities: {
            monsters: entities(ctx, 'global', 'm_id', m => encode(F.MONSTER, m, ctx)),
            objects: entities(ctx, 'global', 'o_id', o => F.object.enc(o, ctx)),
            timers: keyed(ctx.timers), lightSources: keyed(ctx.lights.filter(l => l.part === 'global').map(l => l.record)),
        },
        ordering: {
            migratingMonsters: monChain.enc(game.migrating_mons), migratingObjects: objChain.enc(game.migrating_objs),
            billObjects: ctx.billObjects, followersInTransit: monChain.enc(game.mydogs),
            lightSources: ctx.lights.map(l => ({ $ref: `${l.part === 'global' ? '' : l.part}#/entities/lightSources/${l.record.id}` })),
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
const TTY_FIELDS = '_messageStarts _msg_semantics _ckptToplSlot _ckptToplHistoryLength _ckptToplMove _blTemp bl_hilite_moves _blTimeBank _blPctSlots _blExpPercent _blOldGoldSym _blRndencodeNew _goldLabelCache _statusFieldColors _hpbarPlain _hpbarTitleHl _statusHiliteHeld _statusHeldUhs _statusHeldRow _ttyDismissMore _status1Whole _status1FinalX _ttyClipY _ttyClipYmax'.split(' ');
// These two caches index the port's unbounded history. Wire indices are
// relative to its end because importing retains only the configured ring.
function ttyField(key, value, offset) {
    if (key === '_ckptToplHistoryLength') return value + offset;
    if (key === '_msg_semantics') return mapEntries(Object.entries(value), ([i, t]) => [Number(i) + offset, t]);
    return value;
}
const TTY_OPTIONS = '_blTerrain sounds getloc_travelmode'.split(' ');
// Private `org.mazesofmenace.tty.v1` (`TTY_EXTENSION`) holds `screen` (`_screen_output`),
// `unwrappedMessages` (`_getlin_hist`), `fields` (TTY_FIELDS with `_ckptToplHistoryLength` &
// `_msg_semantics` rebased by `-_msg_history.length` via `ttyField`), `options` (TTY_OPTIONS),
// `paint`, `buffer`, `epyx` (physical paint retained under control-byte glyphs),
// optional `r1wipe` (statuslines:3 partial row-1 overlay via `r1WipeWire`),
// plus `nativeText` added by `unbox()`.
// `presentationDocument()` also builds `messageWindow: { currentMessages: topline ? [topline] : [],
// requiresAcknowledgement: !!topline && topline === standing, stagedMessages: standing ? [standing] : [] }`
// and sparsifies `drawnGlyphs` by pushing `{ x, y, glyph: drawn }` only when `drawn` differs from
// `F.glyph.enc(loc.remembered_glyph, cell)`.
// On import, `installRng` restores `_getlin_hist`, `TTY_FIELDS` (rebased `+game._msg_history.length`),
// `TTY_OPTIONS`, `_r1wipe` (`r1WipeWire`), `tty.buffer` via `drawGlyph()` under `in_docrt = true`,
// `tty.paint` (`disp_ch`/`disp_color`/`disp_decgfx`/`disp_attr`, clearing `disp_capture_cell`/
// `disp_capture_cache` + `invalidate_map_row`), and returns `game._screen_output = tty.screen`.
// Reference saves omit `tty.v1`, mirror `_blPctSlots`, and use `docrt()` + `restoreMapMemoryAndDrawnGlyphs()`.
const TTY_EXTENSION = 'org.mazesofmenace.tty.v1';
const r1WipeWire = (w, dec) => w && {
    ...w, lvl: dec ? game.level : undefined,
    ...mapEntries(['cell', 'over', 'overDel'].filter(k => w[k]), k => [k, dec ? new Map(w[k]) : [...w[k]]]),
};
function presentationDocument(level, topline, ctx) {
    const painted = (game._inMovemonMore ? game._paintedSnapshot : capture_painted_frame())?.cells;
    const drawnGlyphs = [], buffer = [], standing = game._toplEmptyAfterSuppress ? null : game._msg_history?.at(-1);
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            const loc = level.locations[x][y], cell = { ...ctx, loc }, held = painted?.get(y * COLNO + x);
            // A blank stone glyph still has an identity for look and travel, even though it paints no cell.
            const drawn = held ? F.drawnDescriptor(held.glyph, cell)
                : (!painted || loc.disp_ch === ' ') ? F.drawnGlyph(loc, cell) : { kind: 'unexplored' };
            const buffered = F.drawnGlyph(loc, cell);
            if (JSON.stringify(buffered) !== JSON.stringify(drawn)) buffer.push({ x, y, glyph: buffered });
            if (JSON.stringify(drawn) !== JSON.stringify(F.glyph.enc(loc.remembered_glyph, cell))) drawnGlyphs.push({ x, y, glyph: drawn });
        }
    }
    return {
        format: 'nethack-livesnap-presentation-1', schemaVersion: 1, partId: 'presentation',
        terminal: { columns: COLNO, rows: ROWNO + 3 },
        messageWindow: { currentMessages: topline ? [topline] : [], requiresAcknowledgement: !!topline && topline === standing, stagedMessages: standing ? [standing] : [] },
        mapWindow: encode(F.MAP_WINDOW, game, ctx), displayOptions: encode(F.DISPLAY_OPTIONS, game, ctx), drawnGlyphs,
        statusTimeShown: game.flags.time && game._botlPaintedMoves != null && game._botlPaintedMoves !== game.moves ? int64.enc(game._botlPaintedMoves) : null,
        // A glyph can still occupy nul_gbuf's literal blank, or have paint from an earlier
        // symset/colour option. Glyph identity alone cannot describe these tty cells.
        extensions: { [TTY_EXTENSION]: structuredClone({
            screen: game._screen_output, unwrappedMessages: [...game._getlin_hist ?? []],
            fields: mapEntries(TTY_FIELDS.filter(k => game[k] !== undefined), k => [k, ttyField(k, game[k], -game._msg_history.length)]),
            options: mapEntries(TTY_OPTIONS.filter(k => game.iflags[k] !== undefined), k => [k, game.iflags[k]]),
            paint: [...painted ?? []].map(([at, c]) => [at, c.ch, c.color, c.dec, c.attr]), buffer,
            epyx: game._epyxPhys ? [...game._epyxPhys] : null,
            ...game._r1wipe && { r1wipe: r1WipeWire(game._r1wipe) },
        }) },
    };
}

/**
 * Export the running game at a command boundary as `mazes-phase2-session-3` (`{ format, config, settings,
 * game: { format: 'nethack-livesnap-bundle-1', schemaVersion: 1, manifest, parts } }`) where `manifest` has
 * format `'nethack-livesnap-manifest-1'`, schemaVersion 1, profile `'continuous'`, ruleset `RULESET`,
 * `gameId`, `generation`, `checkpoint` (`top-level-command-boundary`, `moves`/`inputSequence`/`turnSequence`),
 * `currentLevel`, `global`/`presentation` part refs, lexicographically sorted `levels`, sorted `requirements`.
 * Ownership (`ctx.savePartOwner`): `global` owns `invent`, `gg.gmst_invent`, `migrating_objs`, `migrating_mons`,
 * `mydogs`, and all levels' `billobjs` (`ctx.billOwner` matches `eshk.bill` `bo_id`; `ctx.billObjects` in batch
 * order; `importLevel()` filters `ctx.billObjects` by `placement.shopkeeper.$ref.startsWith(part.partId + '#')`);
 * each `level:<N>` owns its `fmon`, `fobj`, `buriedobjlist`. `unbox()` moves boxed `nativeText` to `tty.v1`.
 */
export function exportPortableSave(config, topline) {
    const current = ledger_no(game.u.uz), currentLevel = `level:${current}`;
    const ctx = { game, part: 'global', savePartOwner: new Map(), gameId: game._livesnapGameId ?? `game:${config.seed}:${config.datetime}` };
    const views = ctx.views = levelViews();
    for (const head of [game.invent, game.gg.gmst_invent, game.migrating_objs]) assignObjectSavePart(ctx, 'global', head);
    for (const head of [game.migrating_mons, game.mydogs]) assignMonsterSavePart(ctx, 'global', head);
    ctx.following = new Set(members(game.mydogs, 'nmon'));
    for (const [ledger, view] of views) {
        const lp = `level:${ledger}`;
        assignMonsterSavePart(ctx, lp, view.fmon);
        assignObjectSavePart(ctx, lp, view.fobj);
        assignObjectSavePart(ctx, lp, view.level.buriedobjlist);
        assignObjectSavePart(ctx, 'global', view.billobjs);   // 10.2: used-up shop goods are global, in level batches
    }
    // Swallowing lifts the ball and chain off the level's object chains.
    for (const obj of [game.u.uball, game.u.uchain])
        if (obj && !ctx.savePartOwner.has(obj)) ctx.savePartOwner.set(obj, 'global');
    // 10.2, 10.3: the batch in play first, then each stored level's in ledger order
    const batches = [[current, views.get(current)], ...[...views].filter(([l]) => l !== current).sort((a, b) => a[0] - b[0])];
    const monsters = new Map([...ctx.savePartOwner.keys()].filter(e => 'm_id' in e).map(m => [m.m_id, m]));
    ctx.monsterById = mid => monsters.get(mid);
    const shopkeepers = [...monsters.values()].filter(m => m.mextra?.eshk);
    ctx.billOwner = obj => shopkeepers.find(s => s.mextra.eshk.bill?.slice(0, s.mextra.eshk.billct | 0).some(e => e.bo_id === obj.o_id));
    ctx.billObjects = batches.flatMap(([, v]) => objChain.enc(v.billobjs));
    const timerLevels = new Map(batches.flatMap(([l, v]) => (v.timers ?? []).map(t => [t, `level:${l}`])));
    ctx.levelOfTimer = t => timerLevels.get(t);
    ctx.timers = [...timerLevels.keys()].map(t => encode(F.TIMER, t, ctx));
    ctx.lights = batches.flatMap(([, v]) => v.light_sources ?? []).map(light => {
        const part = ctx.savePartOwner.get(light.id.a_obj ?? light.id.a_monst) ?? 'global';
        return { part, record: F.lightSource.enc(light, { ...ctx, part }) };
    });
    const parts = { global: globalDocument(ctx) }, levels = [];
    for (const [ledger, view] of views) {
        const part = parts[`level:${ledger}`] = levelDocument(ledger, view, ctx);
        levels.push({ levelId: part.partId, part: partRef(part), roomOrder: part.roomOrder });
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
        currentLevel, global: partRef(parts.global), presentation: partRef(parts.presentation), levels,
        requirements: [...Object.values(parts).some(p => p.extensions?.[MAP_DESCRIPTIONS]) ? [MAP_DESCRIPTIONS] : [], ...Object.keys(parts.global.extensions)].sort(),
    };
    // `record.config.jsModules` is emitted iff `ext_loaded().length > 0`, filtered to `game.ext.enabled` (omitted, never `[]`).
    const record = {
        format: 'mazes-phase2-session-3',
        config: {
            tzOffset: 0, ...mapEntries(CONFIG_KEYS.filter(k => config[k] !== undefined), k => [k, config[k]]),
            ...ext_loaded().length && { jsModules: config.jsModules.filter(m => game.ext.enabled.includes(m.id)) },
        },
        settings: { historyEnabled: game.iflags.undo !== false },
        game: { format: 'nethack-livesnap-bundle-1', schemaVersion: 1, manifest, parts },
    };
    // Native text codecs temporarily box strings so the tty sidecar can retain exact
    // pre-decoding bytes by bundle path; portable fields themselves remain Unicode.
    const native = [];
    const unbox = (val, path = []) => {
        for (const [k, child] of Object.entries(val)) {
            if (child instanceof String) { native.push([[...path, k], child.bytes]); val[k] = String(child); }
            else if (child && typeof child === 'object') unbox(child, [...path, k]);
        }
    };
    unbox(record.game);
    if (native.length) parts.presentation.extensions[TTY_EXTENSION].nativeText = native;
    learnModuleDefaultTypes(record.game);
    record.game = portableSaveDefaults(record.game, schema.$defs.bundle, OMIT_SCHEMA_DEFAULTS);
    return record;
}

// ── import ─────────────────────────────────────────────────────────────────
// An import runs on a game that newgame() has just built for the same
// character: every table and cache the port keeps exists, and the record
// overwrites the state it names.  prepareImport() runs before newgame(),
// importPortableSave() after it; the adapter then enters the game loop, which stops
// at the command prompt the record was taken at.

/**
 * Refuse a record this engine cannot resume, before any game owns input (FIELDS.md 0, 4.1.1, 4.2).
 * Checks: format `mazes-phase2-session-3`, ruleset `5.0.*`, no `boundaryReseeding`, exact match on
 * `CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path']`
 * (normalizing `tzOffset ?? 0` and ignoring `historyLimit`), no empty `jsModules: []`, byte-identical
 * ordered modules in `config.jsModules`, non-empty `MODULES` (`ai.mazesofmenace.phase2.modules.v1`)
 * and `moduleState` membership, and `identity.nextLightSource` > every anonymous `/light:<n>`.
 */
export function validatePortableSaveBeforeSessionClose(record, config) {
    const refuse = why => { throw new Error(`livesnap: ${why}`); };
    if (record?.format !== 'mazes-phase2-session-3') refuse('not a mazes-phase2-session-3 record');
    const global = record.game?.parts?.global;
    if (!global || !/^5\.0\./.test(record.game?.manifest?.ruleset?.version ?? '')) refuse('unsupported ruleset');
    if (global.rng?.boundaryReseeding) refuse('boundary reseeding is not supported');
    const norm = c => ({ ...c, tzOffset: c?.tzOffset ?? 0 }), launch = norm(config), saved = norm(record.config);
    for (const k of CONFIG_KEYS) if (saved[k] !== launch[k]) refuse(`launch setting ${k} differs from the record`);
    if (Array.isArray(record.config?.jsModules) && !record.config.jsModules.length) refuse('empty jsModules must be omitted');
    // the record's modules must be configured, in the same order, with the same bytes
    const bytes = ({ id, entry, files }) => JSON.stringify([id, entry, Object.entries(files ?? {}).sort()]);
    const configured = (config?.jsModules ?? []).map(bytes);
    let after = 0;
    for (const mod of record.config?.jsModules ?? []) {
        after = configured.indexOf(bytes(mod), after) + 1;
        if (!after) refuse(`module ${mod.id} is not configured as the record has it`);
    }
    const modExt = global.extensions?.[MODULES];
    if (modExt) {
        const modIds = new Set((modExt.modules ?? []).map(m => m.id));
        if (!modIds.size) refuse('modules extension cannot be empty');
        for (const id of Object.keys(modExt.moduleState ?? {})) if (!modIds.has(id)) refuse(`moduleState names unlisted module ${id}`);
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
    decode(F.PLAYER.filter(([name]) => ['role', 'race', 'initialGender', 'name'].includes(name)), game, player, { game });
    game.flags.initalign = registry.enums.alignment.findIndex(e => e.key === player.alignment);
    game.tutorial_set_in_config = true;
    game.ext.enabled = (record.config.jsModules ?? []).map(m => m.id);
}

// Shared lazy shell cache: `OBJECT_SHELL` below, and `F.MONSTER_SHELL` in js/livesnap_fields.js
// (`{ nmon: null, minvent: null, mw: null, mextra: null, mtrack: null }`).
const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0, nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
const MON_DETACH = 0x02, MON_LIMBO = 0x08;
function importContext() {
    const made = new Map();
    return {
        game, following: new Set(), partOfEntity: new Map(), made,
        resolveEntity: function resolveEntityShell(kind, id) {
            return made.get(id) ?? made.set(id, kind === 'object' ? newobj(OBJECT_SHELL) : { ...F.MONSTER_SHELL }).get(id);
        },
        command: name => EXTCMDLIST.find(e => e.name === name),
    };
}

function restoreDungeonMetadata(dungeon, knowledge, ctx) {
    const records = game.dungeons.map((rec, dnum) => decode(F.DUNGEON, rec, dungeon.dungeons[dungeonName(dnum)], ctx) && dungeon.dungeons[dungeonName(dnum)]);
    const themed = records.find(r => r.themedRoomsAlignmentOrder)?.themedRoomsAlignmentOrder;
    game._luathemes_loaded = Object.fromEntries(records.flatMap((r, dnum) => r.themedRoomsAlignmentOrder ? [[dnum, true]] : []));
    if (themed) game._themedAlign = themed.map(n => Object.keys(THEME_ALIGNMENTS).find(lua => THEME_ALIGNMENTS[lua] === n));
    game._dungeon_branches = dungeon.branchOrder.map(id => decode(F.BRANCH, {}, dungeon.branches[id], ctx));
    game._sp_levchn = dungeon.specialLevelOrder.map(id => decode(F.SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    decode(F.LEVEL_ANCHORS, game, dungeon.levelAnchors, ctx);
    decode(F.DUNGEON_NUMBERS, game, dungeon, ctx);
    (game.svi ??= {}).inv_pos = dungeon.invocationPosition ? point.dec(dungeon.invocationPosition) : { x: 0, y: 0 };
    bubbles_up(dungeon.planeBubbleTraversal === 'forward');
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    const genLevels = Object.values(dungeon.generatedLevels);
    game.level_info = mapEntries(genLevels, l => [l.address.ledger, { flags: (l.visited && VISITED) | (l.partExists && LFILE_EXISTS) }]);
    game._mapseen_features = {};
    game._level_msrooms = {};
    for (const [, tbl] of OVERVIEW_FLAGS) game[`_level_${tbl}`] = {};
    game._mapseen_entries = Object.values(knowledge.levelOverview).map(mem => {
        const seen = decode(F.LEVEL_MEMORY, { feat: {}, flags: {} }, mem, ctx);
        if (seen.br) seen.br = game._dungeon_branches.find(b => b.id === seen.br.id);
        const key = `${seen.lev.dnum}:${seen.lev.dlevel}`;
        game._mapseen_features[key] = {
            ...seen.feat, oracle: seen.flags.oracle,
            castle: seen.flags.castle, castletune: seen.flags.castletune, ludios: seen.flags.ludios,
        };
        game._level_msrooms[key] = seen.msrooms;
        for (const [fl, tbl] of OVERVIEW_FLAGS) game[`_level_${tbl}`][key] = seen.flags[fl];
        return Object.assign(seen, seen.lev);
    });
    game._level_custom = mapEntries(genLevels.filter(l => l.annotation), l => [annotationKey(l.address.ledger), nativeText.dec(l.annotation)]);
}

function importEntities(part, ctx) {
    for (const [id, rec] of Object.entries(part.entities.objects)) {
        const obj = F.object.dec(rec, ctx, ctx.resolveEntity('object', id));
        obj.oclass = MKOBJ_OC_CLASS[obj.otyp];
        ctx.partOfEntity.set(obj, part.partId);
    }
    for (const [id, rec] of Object.entries(part.entities.monsters ?? {})) {
        const mon = decode(F.MONSTER, ctx.resolveEntity('monster', id), rec, ctx);
        mon.data = permonstTemplate(mon.mnum);
    }
}

/**
 * Decode one level part into a `levelStore` view (see `levelViews()` / `levelDocument()`):
 *   - Restores `map.columns` + `remembered_glyph` + `lastseentyp` via `restoreMapMemoryAndDrawnGlyphs(level, part.map, null, ctx, 0)`,
 *     splits main rooms vs subrooms (`SUBROOM_BASE = MAXNROFROOMS + 1 = 41`) with `{ hx: -1 }` sentinels and `nsubrooms`,
 *     restores `level.mapdesc` from `MAP_DESCRIPTIONS`, `bonesinfo` (`cemetery`), `damagelist`
 *     (`shopDamage`), `levelObjects[x][y]` from `ordering.piles` (`nexthere`), `ftrap` + reversed
 *     `level.traps`, `stairs` (`next`), reversed `engravings`, `fmon` (`_mapRemoved` on limbo/detached),
 *     `worms` (`importWorms`), `bubbles` (`waterLevel.toSnapshot`), `regions`, `billobjs` (filtered by
 *     shopkeeper `$ref` starting with `${part.partId}#`), `updest`/`dndest`, and `track` (`HERO_TRACK.slice(1)`).
 */
function importLevel(part, base) {
    const made = new Map(), room = id => made.get(id) ?? made.set(id, {}).get(id);
    const ctx = { ...base, part: part.partId, room }, level = new GameMap();
    restoreMapMemoryAndDrawnGlyphs(level, part.map, null, ctx, 0);
    const rooms = part.roomOrder.map(id => Object.assign(decode(F.ROOM, ctx.room(id), part.rooms[id], ctx), { roomnoidx: Number(id.slice(5)) }));
    const mainCount = rooms.findIndex(r => r.roomnoidx > MAXNROFROOMS);
    level.nroom = mainCount < 0 ? rooms.length : mainCount;
    level.rooms = [...rooms.slice(0, level.nroom), { hx: -1 }];
    level._subrooms = [...rooms.slice(level.nroom), { hx: -1 }];
    level._nsubroom = rooms.length - level.nroom;
    if (level._nsubroom) level._subrooms.forEach((r, i) => { level.rooms[SUBROOM_BASE + i] = r; });
    for (const r of rooms) r.nsubrooms = r.sbrooms.length;
    // Rebuilds `level.levelObjects[x][y]` via `pileChain.dec(objects, ctx)` from `part.ordering.piles`,
    // separate from `fobj: objChain.dec(part.ordering.floorObjects, ctx)`.
    const described = part.extensions?.[MAP_DESCRIPTIONS]?.descriptions;
    if (described) level.mapdesc = mapEntries(described, ({ position, ...desc }) => [String(position), desc]);
    level.bonesinfo = F.cemetery.dec(part.entities.cemetery, ctx);
    level.damagelist = F.shopDamage.dec(part.entities.shopDamage, ctx);
    level.doors = part.doors.map(point.dec);
    level.doorindex = level.doors.length;
    decode(F.LEVEL_FLAGS, level.flags, part.flags, ctx);
    for (const { at: [x, y], objects } of part.ordering.piles) level.levelObjects[x][y] = pileChain.dec(objects, ctx);
    level.buriedobjlist = objChain.dec(part.ordering.buriedObjects, ctx);
    const traps = part.ordering.traps.map(id => decode(F.TRAP, F.TRAP_SHELL(), part.entities.traps[id], ctx));
    const ftrap = linkList(traps, 'ntrap');
    level.traps = traps.toReversed();   // the port's array is in creation order, the chain newest first
    const stairs = linkList(part.ordering.stairs.map(id => decode(F.STAIRWAY, { tolev: {} }, part.entities.stairs[id], ctx)));
    const fmon = monChain.dec(part.ordering.monsters, ctx), grid = new Map();
    for (const mon of members(fmon, 'nmon')) {
        if (mon.mstate & (MON_LIMBO | MON_DETACH)) { mon._mapRemoved = true; continue; }
        const at = (mon.mx | 0) * 256 + (mon.my | 0), prev = grid.get(at);
        if (prev) prev._mapRemoved = true;
        if (mon === game.u.usteed) { mon._mapRemoved = true; grid.delete(at); }
        else grid.set(at, mon);
    }
    const regionList = part.ordering.regions.map(id => F.region.dec(part.entities.regions[id], { ...ctx, lastActive: Number(part.lastActiveMove) }));
    return {
        level, omoves: Number(part.lastActiveMove), stairs, fmon, fobj: objChain.dec(part.ordering.floorObjects, ctx), ftrap,
        exclusion_zones: part.exclusions.map(z => decode(F.EXCLUSION_ZONE, {}, z, ctx)),
        engravings: new Map(part.ordering.engravings.map(id => decode(F.ENGRAVING, { off: 0, remembered_off: 0 }, part.entities.engravings[id], ctx))
            .reverse().map(e => [`${e.engr_x},${e.engr_y}`, e])),
        worms: importWorms(part), bubbles: part.waterLevel ? F.waterLevel.toSnapshot(part.waterLevel) : null, timers: [], light_sources: [],
        regions: { regions: regionList, n_regions: regionList.length, max_regions: part.regionAllocationCapacity ?? regionList.length },
        // the bill objects whose shopkeeper lives here, in the global order (10.2)
        billobjs: objChain.dec(ctx.billObjects.filter(id => ctx.global.entities.objects[id].placement.shopkeeper.$ref.startsWith(`${part.partId}#`)), ctx),
        updest: F.arrivalDestination.dec(part.arrival.upDestination, ctx, {}),
        dndest: F.arrivalDestination.dec(part.arrival.downDestination, ctx, {}),
        track: decode(F.HERO_TRACK.slice(1), {}, part.heroTrack, ctx),
    };
}

function importWorms(part) {
    const worms = { wheads: Array(MAX_NUM_WORMS).fill(null), wtails: Array(MAX_NUM_WORMS).fill(null), wgrowtime: Array(MAX_NUM_WORMS).fill(0) };
    for (const w of Object.values(part.entities.worms)) {
        const n = Number(w.id.slice(5)), tail = F.wormSegments.dec(w.segments);
        worms.wtails[n] = tail; worms.wheads[n] = members(tail, 'nseg').at(-1) ?? null; worms.wgrowtime[n] = Number(w.nextGrowthMove);
    }
    return worms;
}

/**
 * Timers and light sources go to the batch of the part that owns their target (10.2, 10.3):
 *   - `batchOf`: `'global'` or `currentPart` -> `null` (active lists); other `level:<N>` -> `views.get(N)`.
 *   - Timers (`timerQueue`): routed by `record.target.level ?? ctx.partOfEntity.get(timer.arg.a_obj)`;
 *     active timers link via `.next` into `game.gt.timer_base`.
 *   - Light sources (`ordering.lightSources`): routed by `$ref` part prefix (`'global'` when local);
 *     active lights pass `active.lights.reverse()` to `lights_rest_snapshot()` (which prepends each).
 */
function importSchedules(parts, views, currentPart, ctx) {
    const batchOf = part => part === 'global' || part === currentPart ? null : views.get(Number(part.slice(6)));
    const active = { timers: [], lights: [] }, { global } = parts;
    for (const id of global.scheduler.timerQueue) {
        const rec = global.entities.timers[id], timer = decode(F.TIMER, { needs_fixup: 0, next: null }, rec, ctx);
        (batchOf(rec.target.level ?? ctx.partOfEntity.get(timer.arg.a_obj))?.timers ?? active.timers).push(timer);
    }
    for (const { $ref } of global.ordering.lightSources) {
        const [part, id] = [$ref.split('#')[0] || 'global', $ref.slice($ref.lastIndexOf('/') + 1)];
        (batchOf(part)?.light_sources ?? active.lights).push(F.lightSource.dec(parts[part].entities.lightSources[id], ctx));
    }
    (game.gt ??= {}).timer_base = linkList(active.timers);
    lights_rest_snapshot({ global: active.lights.reverse(), local: [] });   // it prepends each in turn
}

/**
 * Overwrite the newly built game with the record's, leaving it ready for the game loop:
 *   1. `learnModuleDefaultTypes()` + `portableSaveDefaults(..., true)` expands schema defaults; re-boxes
 *      `tty.v1.nativeText` paths so `nativeText.dec()` recovers raw bytes; sets `ctx.referencePatterns =
 *      !presentation?.extensions?.[TTY_EXTENSION]` so js/livesnap_fields.js `compilePattern()` enables
 *      GNU ERE mode (`regcomp(p, glibc)` in js/posixregex.js) for Linux reference records.
 *   2. Preserves `game._livesnapGameId = manifest.gameId` (reused by future `exportPortableSave()`),
 *      restores `game.iflags.undo = record.settings?.historyEnabled !== false`, decodes dungeon,
 *      identity/time/player/flags/hero/commandContext, runs `role_init()` + restores `pl_character`,
 *      restores `WIZARD_OPTIONS` (`debug_hunger`/`debug_mongen`), sets `iflags.term_gone = 1` if
 *      `context.resume_wish`, syncs `game.uball`/`game.uchain`, rebuilds `u.uprops[0].extrinsic`
 *      from `worn` items (excl. `W_SWAPWEP|W_QUIVER`, `!MKOBJ_OC_OPROP[o.otyp]`, `W_WEP` requiring
 *      `oclass === 2 || is_weptool(o)`), imports entities/knowledge/tutorial/levels (extracting active
 *      level from `levelStore`, subtracting `omoves` from stored `stasis_until`), rebuilds derived fields,
 *      runs `ext_restore(global.extensions[MODULES].moduleState)`, applies display options, snapshots
 *      `[mon, mspotted, meverseen]` (`fmon`), `[obj, dknown]` (`ctx.made`), `[engr, erevealed]` (`_engr_map`),
 *      and `u.bc_felt` before `await docrt()` (temporarily zeroing `u.uhp = 0` when `polyDead`: `(uhp|0) === -1 &&
 *      umonnum !== umonster`, then calling `await bot()` and restoring `u.uhp = -1`), restores `dknown`/`erevealed`,
 *      re-runs `importKnowledge(global, ctx)`, and restores `mspotted`/`meverseen`/`bc_felt` before `restoreMapMemoryAndDrawnGlyphs()`
 *      (under `program_state.in_docrt = true`), `showStatusTime()`, and `importHistory()`.
 *   3. Returns `installRng` callback for `phase2-adapter.mjs` `atPrompt`: restores ^P recall, `coreCtx`/`dispCtx`
 *      (ignoring `rng.lua`); if `tty.v1` is absent, mirrors `_blPctSlots` banks (`s.fill(s[0] || s[1])`) and returns;
 *      when `tty.v1` is present restores `_getlin_hist`, `TTY_FIELDS` (rebased `+length` via `ttyField()`),
 *      `TTY_OPTIONS`, `_r1wipe` (`r1WipeWire(tty.r1wipe, true) ?? null`), `tty.buffer` (`drawGlyph()` under
 *      `in_docrt`), `tty.paint` (`disp_ch`/`disp_color`/`disp_decgfx`/`disp_attr`, clearing `disp_capture_cell`/
 *      `disp_capture_cache` + `invalidate_map_row`), returning `tty.screen`.
 */
export async function importPortableSave(record) {
    learnModuleDefaultTypes(record.game);
    const { manifest, parts } = portableSaveDefaults(record.game, schema.$defs.bundle, RESTORE_SCHEMA_DEFAULTS);
    for (const [path, bytes] of parts.presentation?.extensions?.[TTY_EXTENSION]?.nativeText ?? []) {
        const key = path.at(-1), owner = path.slice(0, -1).reduce((v, k) => v[k], { manifest, parts });
        owner[key] = Object.assign(new String(owner[key]), { bytes });
    }
    const { global, presentation } = parts, ctx = Object.assign(importContext(), { global, billObjects: global.ordering.billObjects, referenceGnuErePatterns: !presentation?.extensions?.[TTY_EXTENSION] });
    const savedModules = global.extensions?.[MODULES]?.modules ?? [], loadedModules = ext_loaded();
    if (savedModules.length !== loadedModules.length || savedModules.some(({ id, version, namespace }, i) => {
        const loaded = loadedModules[i];
        return id !== loaded.id || version !== loaded.version || namespace !== (loaded.content?.namespace ?? null);
    })) throw new Error('livesnap: saved module identity or order differs');
    game._livesnapGameId = manifest.gameId;
    game.iflags.undo = record.settings?.historyEnabled !== false;
    restoreDungeonMetadata(global.dungeon, global.knowledge, ctx);
    for (const [k, tbl] of GLOBAL_TABLES) decode(tbl, game, global[k], ctx);
    // restore.c: role_init() also sets Priest clerical light spell and resets `pl_character`
    // to the default masculine role name, so restore `global.player.characterCode` afterward
    // to preserve any post-polymorph sex-change name.
    role_init();   // restore.c rebuilds the role/race and borrowed pantheon from the saved flags
    game.pl_character = global.player.characterCode;
    const wiz = global.extensions?.[WIZARD_OPTIONS];
    if (wiz) Object.assign(game.iflags, { debug_hunger: wiz.noHunger, debug_mongen: wiz.noMonsterGeneration });
    // zap.c makewish defers only after getlin reports a gone terminal.
    if (game.context.resume_wish) game.iflags.term_gone = 1;
    adj_erinys(game.u.ualign.abuse);
    const { monsterAlignmentCacheMove: cachedOn, monsterAlignmentCacheSpecialLevel: special } = global.commandContext;
    align_shift_cache([Number(cachedOn), game._sp_levchn.find(lev => special && `level:${ledger_no(lev.dlevel)}` === special) ?? null]);
    for (const part of Object.values(parts)) if (part.entities) importEntities(part, ctx);
    game.migrating_mons = monChain.dec(global.ordering.migratingMonsters, ctx);
    game.mydogs = monChain.dec(global.ordering.followersInTransit, ctx);
    _gm_migrating().migrating_objs = objChain.dec(global.ordering.migratingObjects, ctx);
    // The port reads punishment through both the global and hero worn-slot views.
    game.uball = game.u.uball; game.uchain = game.u.uchain;
    // worn.c:setworn tracks worn items with oc_oprop == 0 in u.uprops[0].extrinsic.
    game.u.uprops[0] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    for (const [mask, slot] of worn) {
        const o = game.u[slot];
        if (o && (mask & ~(W_SWAPWEP | W_QUIVER)) && !MKOBJ_OC_OPROP[o.otyp] && (mask !== W_WEP || o.oclass === 2 || is_weptool(o)))
            game.u.uprops[0].extrinsic |= mask;
    }
    // derivations.json rebuilds on import: `adj_erinys`, `align_shift_cache`, `tux_penalty` (Monk
    // body-armor penalty when wearing `u.uarm`), prize `nomerge = 1` (`mines_prize_oid`/`soko_prize_oid`),
    // off-map `_mapRemoved` (`MON_LIMBO|MON_DETACH` in `importLevel()` and `u.usteed` below),
    // `iflags.purge_monsters`, `pending_terrain_effects`, `youmonst` template, and `place_wsegs()`.
    game.iflags.tux_penalty = !!(game.u.uarm && game.urole?.mnum === PM_MONK && game.urole.spelarmr);
    for (const oid of [game.context.achieveo?.mines_prize_oid, game.context.achieveo?.soko_prize_oid]) {
        const prize = oid > 0 && ctx.made.get(`object:${oid}`);
        if (prize) prize.nomerge = 1;
    }
    importKnowledge(global, ctx);
    restoreTutorialSuspension(global.tutorial, ctx);
    game.levelStore = new Map(manifest.levels.map(({ levelId: id }) => [Number(id.slice(6)), importLevel(parts[id], ctx)]));
    // the current level leaves the store and becomes the level in play
    const current = ledger_no(game.u.uz), view = game.levelStore.get(current);
    game.levelStore.delete(current);
    game.level_info[current].flags &= ~LFILE_EXISTS;   // do.c:1651: a level is filed when it is left
    for (const stored of game.levelStore.values()) stored.level.flags.stasis_until -= stored.omoves;   // save.c:570
    clear_level_structures();
    Object.assign(game, mapEntries(LEVEL_PIECES, p => [p, view[p]]));
    Object.assign(game._track, view.track);
    _engr_map.clear();
    for (const [at, engr] of view.engravings) _engr_map.set(at, engr);
    if (parts[manifest.currentLevel].waterLevel) F.waterLevel.dec(parts[manifest.currentLevel].waterLevel);
    worms_rest_snapshot(view.worms);
    regions_rest_snapshot(view.regions, 0, true);
    const activeMons = members(game.fmon, 'nmon');
    for (const mon of activeMons) if (mon.wormno) await place_wsegs(mon, null);
    game.iflags.purge_monsters = activeMons.filter(m => (m.mstate & MON_DETACH) && m.mhp <= 0).length;
    game.pending_terrain_effects = activeMons.reduce((mask, m) => mask | (m.mstate & 0x30000000), 0);
    importSchedules(parts, game.levelStore, manifest.currentLevel, ctx);
    // derivations.json monster-template-from-species, for the hero's current form
    Object.assign(game.youmonst, { mnum: game.u.umonnum, data_mndx: game.u.umonnum, data: permonstTemplate(game.u.umonnum) });
    // 11.5: each registered callback is the tutorial's one Lua function for that event (dat/nhlib.lua)
    game.nhcore_call_available[NHCORE_ENTER_TUTORIAL] = global.scriptState.data.tutorialTransitionAvailable;
    for (const [i, name] of CALLBACKS.entries()) {
        const enabled = !!global.scriptState.data.callbacks[name].length;
        if (!!game.nhcb_counts[i] !== enabled) await nhl_callback(nhcb_name[i], TUTORIAL_FUNCTIONS[i], !enabled);
    }
    if (global.extensions?.[MODULES]) ext_restore(global.extensions[MODULES].moduleState);
    game.context.move = 0;   // allmain.c:94 moveloop_preamble(): no time passes before the first command
    game.program_state.resumed_at_prompt = true;   // nor is the map redrawn for it (allmain.js faithful_input_redraw)
    game._ff_sanity_done = true;   // pre-prompt sanity check already ran before the checkpoint
    game.ffruit = linkList(global.staticOverlays.fruits.map(({ id, name }) => ({ fid: Number(id.slice(6)), fname: nativeText.dec(name) })), 'nextf');
    const colors = game.iflags.customcolors !== false, symbols = game.iflags.customsymbols !== false;
    const statusLines = game.iflags.wc2_statuslines ?? 2;
    if (presentation?.mapWindow) decode(F.MAP_WINDOW, game, presentation.mapWindow, ctx);
    if (presentation?.displayOptions) decode(F.DISPLAY_OPTIONS, game, presentation.displayOptions, ctx);
    if (statusLines !== (game.iflags.wc2_statuslines ?? 2)) newclipping();
    // Reuse the saved viewport before docrt parks the import cursor on the hero.
    const ttyFields = presentation?.extensions?.[TTY_EXTENSION]?.fields;
    if (ttyFields) for (const k of ['_ttyClipY', '_ttyClipYmax']) if (k in ttyFields) game[k] = ttyFields[k];
    // Sync aliased color flag and drop stale bootstrap terrain status before redraw.
    game.iflags.use_color = game.iflags.wc_color !== false;
    delete game._gm_use_color;
    delete game.iflags._blTerrain;
    game.iflags.terrain_typ = MAX_TYPE;
    // the top line's and the status lines' own bookkeeping (display.js, botl.js) is still the newly built game's
    for (const k of Object.keys(game)) if (/^_(topl|prevmsg|more|botl|bl[A-Z]|status)/.test(k)) delete game[k];
    // Redraw rebuilds visibility, but notice_all_mons must not rewrite the saved spotting history.
    const savedMonsterSpotting = activeMons.map(m => [m, m.mspotted, m.meverseen]);
    const savedObjectDiscovery = [...ctx.made.values()].filter(o => 'o_id' in o).map(o => [o, o.dknown]);
    const savedEngravingKnowledge = [..._engr_map.values()].map(e => [e, e.erevealed]);
    const savedPunishmentFeeling = game.u.bc_felt;
    // restore.c selects Rogue graphics; do.c's level-change check derives the gold fallback.
    assign_graphics(Is_rogue_level(game.u.uz) ? 1 : 0);
    // Reapplying an unchanged set would erase its installed branch wall colors.
    if (symbols !== (game.iflags.customsymbols !== false)) reset_customsymbols();
    if (colors !== (game.iflags.customcolors !== false)) reset_customcolors();
    check_gold_symbol(); reglyph_darkroom(); vision_reset();
    // Polymorphed hero after human-form self-genocide has uhp == -1; let docrt paint live status.
    const polyDead = (game.u.uhp | 0) === -1 && (game.u.umonnum | 0) !== (game.u.umonster | 0);
    if (polyDead) game.u.uhp = 0;
    await docrt();
    if (polyDead) { await bot(); game.u.uhp = -1; }
    for (const [o, dknown] of savedObjectDiscovery) o.dknown = dknown;
    for (const [e, wasRevealed] of savedEngravingKnowledge) e.erevealed = wasRevealed;
    importKnowledge(global, ctx);
    for (const [m, wasSpotted, everSeen] of savedMonsterSpotting) Object.assign(m, { mspotted: wasSpotted, meverseen: everSeen });
    game.u.bc_felt = savedPunishmentFeeling;
    // Applying saved glyphs is part of the redraw, not newly discovered terrain to announce.
    game.program_state.in_docrt = true;
    try { restoreMapMemoryAndDrawnGlyphs(game.level, parts[manifest.currentLevel].map, presentation?.drawnGlyphs, { ...ctx, wallSet: wallSet(game.u.uz) }); }
    finally { game.program_state.in_docrt = false; }
    if (presentation?.statusTimeShown != null) await showStatusTime(Number(presentation.statusTimeShown));
    importHistory(global.history, presentation?.messageWindow);
    // `installRng` callback: runs in phase2-adapter.mjs `atPrompt` once moveloop_core() parks at
    // the command boundary.  Restores ^P recall offsets (`_prevmsg_next`, `_prevmsg_history_length`,
    // `_prevmsg_combo`, `_prevmsg_emptyTopl`, `_prevmsg_cycleEmpty`, `_prevmsg_emptyLen`, `_msg_moves[last]`),
    // installs saved `coreCtx`/`dispCtx` via `rngContext()` LAST (ignoring reserved `rng.lua`, erasing
    // bootstrap/docrt draws), and for self-exports with `org.mazesofmenace.tty.v1` (`TTY_EXTENSION`)
    // restores `_getlin_hist`, `TTY_FIELDS` (rebased `+length` via `ttyField`), `TTY_OPTIONS`, `tty.buffer`
    // via `drawGlyph()`, physical `tty.paint` (`invalidate_map_row`), and returns `game._screen_output = tty.screen`.
    return () => {
        const { history } = global, pending = history.pendingMessage, len = game._msg_history.length, off = history.messageRecallOffset;
        if (off) Object.assign(game, {
            _prevmsg_next: len - Number(!!pending) - off, _prevmsg_history_length: len, _prevmsg_combo: off,
            _prevmsg_emptyTopl: !pending, _prevmsg_cycleEmpty: !pending, _prevmsg_emptyLen: len,
        });
        if (pending?.move != null && game._msg_history.at(-1) === nativeText.dec(pending.text).replace(/\n/g, ' ')) game._msg_moves[len - 1] = Number(pending.move);
        game.coreCtx = rngContext(global.rng.core);
        game.dispCtx = rngContext(global.rng.display);
        // Re-entry can paint bot() once more, including over map row 20. Restore the
        // delivered fields and physical frame after that paint; do not evaluate bot() again.
        const tty = structuredClone(presentation?.extensions?.[TTY_EXTENSION]);
        if (!tty) {
            // Initial import bot() wrote only one _blPctSlots bank; mirror it so the first HP/Pw drop is not read as UP.
            for (const s of Object.values(game._blPctSlots ?? {})) s.fill(s[0] || s[1]);
            return;
        }
        game._getlin_hist = new Set(tty.unwrappedMessages ?? []);
        for (const [target, keys, src, rebase] of [[game, TTY_FIELDS, tty.fields, true], [game.iflags, TTY_OPTIONS, tty.options, false]])
            for (const k of keys) if (k in src) target[k] = rebase ? ttyField(k, src[k], len) : src[k]; else delete target[k];
        game._r1wipe = r1WipeWire(tty.r1wipe, true) ?? null;
        game.program_state.in_docrt = true;
        try { for (const { x, y, glyph: wire } of tty.buffer) drawGlyph(x, y, game.level.locations[x][y], wire, ctx); }
        finally { game.program_state.in_docrt = false; }
        game._epyxPhys = tty.epyx && new Map(tty.epyx);
        const paint = new Map(tty.paint.map(([at, ...cell]) => [at, cell]));
        for (let y = 0; y < ROWNO; y++) {
            for (let x = 1; x < COLNO; x++) {
                const loc = game.level.locations[x][y];
                // Control glyphs keep their buffer identity and the physical paint beneath it.
                if (loc.disp_ch !== '\x01')
                    [loc.disp_ch, loc.disp_color, loc.disp_decgfx, loc.disp_attr] = paint.get(y * COLNO + x) ?? [' ', 8 /* NO_COLOR */, false, 0];
                loc.disp_capture_cell = loc.disp_capture_cache = null;
            }
            invalidate_map_row(y);
        }
        return (game._screen_output = tty.screen);
    };
}

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there (glyph and terrain) and draws what a fresh look shows.  The
// record's memory is the exporter's: put it back.  With the exporter's drawnGlyphs the map
// window becomes the exporter's too: each square shows its entry, or else
// its remembered glyph (FIELDS.md, "Drawn glyphs"); a record without the
// list keeps the redraw.  Also called by `importLevel()` with `x0 = 0, drawnGlyphs = null`.
function restoreMapMemoryAndDrawnGlyphs(level, { memory, columns }, drawnGlyphs, ctx, x0 = 1) {
    const colEntries = Object.entries(columns), drawn = drawnGlyphs && new Map(drawnGlyphs.map(e => [e.y * COLNO + e.x, e.glyph]));
    for (let y = 0; y < ROWNO; y++) {
        for (let x = x0; x < COLNO; x++) {
            const at = y * COLNO + x, loc = level.locations[x][y];
            F.mapCell.dec({ terrain: 'stone', ...mapEntries(colEntries, ([k, vals]) => [k, vals[at]]) }, ctx, loc);
            const rem = memory.rememberedGlyph?.[at] ?? { kind: 'unexplored' };
            loc.remembered_glyph = F.glyph.dec(rem, ctx);
            loc.lastseentyp = F.mapCell.terrainCode(memory.lastSeenTerrain?.[at] ?? 'stone');
            if (!drawn) continue;
            drawGlyph(x, y, loc, drawn.get(at) ?? rem, ctx);
        }
    }
}
function showGlyph(x, y, desc) {
    if (desc?.cls === 'mon') show_detected_monster_glyph(x, y, desc.pm, { female: desc.female, mtame: desc.kind === 'pet' }, desc.kind === 'detected');
    else if (desc?.cls === 'warning') show_warning_glyph(x, y, desc.level);
    else if (desc) _show_remembered_glyph(x, y, desc);
    else show_glyph_cell(x, y, ' ', undefined, false, 0, 'unexplored');
}
/** Draw one drawnGlyphs entry, unless the redraw has drawn just that already. */
function drawGlyph(x, y, loc, wire, ctx) {
    if (JSON.stringify(wire) === JSON.stringify(F.drawnGlyph(loc, { ...ctx, loc }))) return;
    const mndx = wire.species && monsterKey.dec(wire.species);
    if (wire.kind === 'swallow') _show_swallow_sym(x, y, mapSymbol.dec(wire.symbol), mndx, mndx);
    // a module species has no glyph of its own: the redraw drew it as its module declares
    else if (wire.kind === 'monster' && ext_mon(mndx)) return;
    else {
        showGlyph(x, y, F.glyph.dec(wire, ctx));
        if (wire.kind === 'monster') loc.disp_mon_kind = wire.presentation;
    }
}

/** What timebot() does with `moves` equal to the turn the exporter's status line showed (FIELDS.md, "Status time shown"). */
async function showStatusTime(shown) {
    const { moves } = game;
    await bot();
    game.moves = shown; game.disp.time_botl = true;
    timebot();
    game.moves = moves;
    game._timeBotlFrozenMoves = shown;
}

function importKnowledge(global, ctx) {
    const { knowledge, progress, staticOverlays } = global;
    for (const [, col] of F.OBJECT_KNOWLEDGE) game[col] = {};
    for (const { key, cIndex } of registry.enums.object) {
        if (!knowledge.objectTypeKnowledge[key]) continue;
        const row = decode(F.OBJECT_KNOWLEDGE, {}, knowledge.objectTypeKnowledge[key], ctx);
        for (const [col, val] of Object.entries(row)) if (val) game[col][cIndex] = val;
    }
    importObjectTable(staticOverlays);
    game._disco = discoveries(knowledge.objectDiscoveries);
    game.quest_status = decode(F.QUEST, game.quest_status, progress.quest, ctx);
    game._tune = progress.castleTune;
    game.artidisco = progress.artifactDiscoveryOrder.map(artifactKey.dec);
    oracle_keys(progress.remainingOracles);
    // end.c save_killers: immediate attribution and the ordered delayed chain are independent.
    (game.svk ??= {}).killer = {
        id: 0, format: 0, name: '', ...progress.immediateKiller && decode(F.KILLER, {}, progress.immediateKiller, ctx),
        next: linkList(progress.delayedKillers.map(k => decode(F.DELAYED_KILLER, {}, k, ctx))),
    };
    game.mvitals = restoreVitality(progress.monsterVitality, knowledge.eggKnowledge, ctx);
    game._artiexist = {};
    for (const [key, i] of artifactKey.all()) {
        if (!progress.artifacts[key]) continue;
        const state = decode(F.ARTIFACT, {}, progress.artifacts[key], ctx);
        if (Object.values(state).some(Boolean)) game._artiexist[i] = state;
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
    MKOBJ_OC_PROB.forEach((prob, otyp) => { MKOBJ_OCLASS_PROB_TOTALS[MKOBJ_OC_CLASS[otyp]] += prob; });
    object_runtime_rest_snapshot({
        wandNothingDirection: F.ZAP_DIRECTIONS.indexOf(objectDefinitions['wand of nothing'].directionBehavior),
        probabilities: MKOBJ_OC_PROB, classTotals: MKOBJ_OCLASS_PROB_TOTALS,
    });
}

// The port files the line standing on row 0 (gt.toplines) into its ^P history at the next key read, as it
// did for the exporter, so that line is put back as shown-but-unfiled: a message as itself, an answered
// prompt as the prompt with its answer to come.  Any other standing line is filed already, and what the
// screen shows instead (a recalled line, or a prompt that was never gt.toplines) is not to be filed.
// Note: `messageRecallOffset` (`_prevmsg_next`, `_prevmsg_history_length`, `_prevmsg_combo`,
// `_prevmsg_emptyTopl`, `_prevmsg_cycleEmpty`, `_prevmsg_emptyLen`) is restored in the deferred
// `installRng` callback returned by `importPortableSave()` after nhgetch files the standing line.
function importHistory(history, messageWindow) {
    game._msg_semantics = {};
    game._messageStarts = []; // bootstrap messages have no part in the restored tty stream.
    const msgs = history.messages.map(l => ({ ...l, text: nativeText.dec(l.text) }));
    const standing = history.pendingMessage && { ...history.pendingMessage, text: nativeText.dec(history.pendingMessage.text) };
    const shown = messageWindow?.currentMessages?.join('\n') ?? '';
    const answered = !!standing && !!shown && standing.text !== shown && standing.text.startsWith(shown);
    const filedAtNextKey = standing?.text === shown || answered;
    // a ring that is not full yet has an oldest-at-next-write entry only as a checkpoint's copy of the standing line
    const copied = history.oldestAtNextWrite && msgs.length < game.iflags.msg_history;
    const lines = [...msgs.slice(copied ? 1 : 0), ...standing && !filedAtNextKey ? [standing] : []];
    const unwrap = s => s.replace(/\n/g, ' ');
    Object.assign(game, {
        _ckptToplSlot: copied ? unwrap(msgs[0].text) : null,
        _ckptToplMove: copied ? nullableInt64.dec(msgs[0].move) : null,
        _msg_history: lines.map(l => unwrap(l.text)),
        _getlin_hist: new Set([...copied ? [msgs[0]] : [], ...lines].map(l => l.text).filter(t => t.length >= 80 && !t.includes('\n'))),
        _ckptToplHistoryLength: lines.length + Number(filedAtNextKey),
        _msg_moves: lines.map(l => nullableInt64.dec(l.move)),
        _topl_move: nullableInt64.dec(standing?.move ?? null),
        _toplEmptyAfterSuppress: !standing, _pending_message: shown,
        _topl_answered: answered ? standing.text : null,
        _topl_suppress_once: !!shown && !standing,
        _topl_history_recall: shown && standing && !filedAtNextKey ? shown : null,
        _msg_ring_imported: msgs.length >= Math.max(game.iflags.msg_history | 0, 20),
        _prevmsg: nativeText.dec(history.repeatSuppressionMessage),
        gamelog: history.gameLog.map(e => decode(F.GAME_LOG_ENTRY, {}, e, {})),
    });
    decode(F.HISTORY, game, history, {});
}
