import * as C from './livesnap_codecs.js';
import { object } from './livesnap_objects.js';
import * as Mon from './livesnap_monsters.js';
import * as M from './livesnap_map_glyphs.js';
import * as R from './livesnap_level_records.js';
import * as D from './livesnap_defaults.js';
import * as Tty from './livesnap_tty.js';
import { NH, game, listNodes, idsOf } from './runtime.js';
import { In_hell } from './dungeon.js';
import { GameMap, newobj } from './game.js';
import { MKOBJ_OC_CLASS } from './nhlobj.js';
import { lights_rest_snapshot } from './light.js';

// ── import ─────────────────────────────────────────────────────────────────
// An import runs on a game that newgame() has just built for the same
// character: every table and cache the port keeps exists, and the record
// overwrites the state it names.  prepareSavedCharacterWithoutPrompts() runs before newgame(),
// importPortableSave() after it; the adapter then enters the game loop, which stops
// at the command prompt the record was taken at.

// A worn slot or linked list can reference a record we have yet to decode.
// Allocate once on first mention, then fill that same object when its part
// arrives. All paths to a given id must still alias after import.
const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0,
    nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
export function importContext(global, command) {
    const made = new Map();
    return {
        game, global,
        owners: new Map(), made,
        resolveEntity(kind, id) {
            const existing = made.get(id);
            if (existing != null) return existing;
            return made.set(id, kind === 'object'
                ? newobj(OBJECT_SHELL)
                : { ...Mon.MONSTER_SHELL }).get(id);
        },
        command,
    };
}

export function restoreEntityRecords(part, ctx, parts) {
    for (const [id, rec] of entries(part.entities.objects)) {
        // obfree can give a merged floor stack the discarded object's ID.
        // The pending deletion must not reuse the live stack's shell.
        const deletedCollidesWithLiveStack = rec.placement.kind === 'deleted'
            && values(parts).some(p => p !== part && p.entities?.objects[id]);
        const obj = object.dec(rec, ctx, deletedCollidesWithLiveStack
            ? newobj(OBJECT_SHELL)
            : ctx.resolveEntity('object', id));
        obj.oclass = MKOBJ_OC_CLASS[obj.otyp];
        ctx.owners.set(obj, part.partId);
        // Bootstrap drains objs_deleted before input. Keep these objects in
        // the first undo checkpoint until the prompt installs the queue.
        if (obj.where === OBJ_DELETED) (game._pendingDeleted ??= []).push(obj);
        if (obj.where === OBJ_FREE && obj !== game.u.uball && obj !== game.u.uchain
            && !ctx.global.tutorial.suspension?.hero.inventory.includes(id))
            (game.looseObjects ??= []).push(obj);
    }
    for (const [id, rec] of entries(part.entities.monsters ?? {}))
        Mon.restoreMonster(rec, ctx, ctx.resolveEntity('monster', id));
}
const OBJ_FREE = 0, OBJ_DELETED = 9;

// Ownership follows the outer chain through nested containers and monster
// inventories. Inventory, tutorial and transit chains belong to global.
// Used-up bill objects are also global, but their shopkeepers belong to
// levels. Assign every owner before encoding any cross-part references.
export function exportContext(gameId, current, views) {
    const owners = new Map();
    const ctx = {
        game, part: 'global', owners, moduleMemory: [],
        gameId, views,
    };
    // Both chains own objects. Recurse through contents or a monster's
    // inventory immediately so the registry retains depth-first order.
    function own(part, head, next = 'nobj') {
        for (const entity of listNodes(head, next)) {
            owners.set(entity, part);
            const contents = next === 'nmon' ? entity.minvent : entity.cobj;
            own(part, contents);
        }
    }

    // During the tutorial gmst_invent orders the suspended real hero's free objects.
    const suspendedFreeInventory = game.gg.gmst_invent;
    for (const head of [game.invent, suspendedFreeInventory, game.migrating_objs]) own('global', head);
    for (const head of [game.migrating_mons, game.mydogs]) own('global', head, 'nmon');
    ctx.following = new Set(listNodes(game.mydogs, 'nmon'));
    for (const [ledger, view] of views) {
        const part = `level:${ledger}`;
        own(part, view.fmon, 'nmon');
        own(part, view.fobj);
        own(part, view.level.buriedobjlist);
        own('global', view.billobjs);   // 10.2: used-up shop goods are global, in level batches
    }
    own('global', game.objs_deleted);
    // Free roots have no ownership index (§10.4). Include their contents.
    for (const obj of game.looseObjects ?? [])
        if (obj.o_id && obj.where === OBJ_FREE) own('global', obj);
    // Swallowing lifts the ball and chain off the level's object chains.
    for (const obj of [game.u.uball, game.u.uchain])
        if (obj && !owners.has(obj)) owners.set(obj, 'global');

    ctx.monsters = new Map([...owners.keys()].filter(entity => 'm_id' in entity).map(mon => [mon.m_id, mon]));
    const shopkeepers = [...ctx.monsters.values()].filter(mon => mon.mextra?.eshk);
    ctx.billOwner = obj => shopkeepers.find(shopkeeper => shopkeeper.mextra.eshk.bill
        ?.slice(0, shopkeeper.mextra.eshk.billct | 0)
        .some(entry => entry.bo_id === obj.o_id));

    // Bills, timers and lights use the same traversal. The manifest
    // has a separate ordering rule and never determines these queues.
    const batches = [...views].sort(([a], [b]) => Number(b === current) - Number(a === current) || a - b);
    ctx.billObjects = batches.flatMap(([, view]) => C.objChain.enc(view.billobjs));
    ctx.timerLevels = new Map(batches.flatMap(([ledger, view]) =>
        (view.timers ?? []).map(timer => [timer, `level:${ledger}`])));
    ctx.timers = [...ctx.timerLevels.keys()].map(t => C.encode(R.TIMER, t, ctx));
    const isLiveLight = ({ id }) => owners.has(id.a_obj ?? id.a_monst) || id.a_monst === game.youmonst;
    ctx.lights = batches.flatMap(([, view]) => view.light_sources ?? []).filter(isLiveLight).map(light => {
        const part = owners.get(light.id.a_obj ?? light.id.a_monst) ?? 'global';
        return { part, record: R.lightSource.enc(light, { ...ctx, part }) };
    });
    return ctx;
}

/**
 * Timers and light sources go to the batch of the part that owns their target (10.2, 10.3):
 *   - `batchOf`: `'global'` or `currentPart` -> `active`; other `level:<N>` -> `views.get(N)`.
 *   - Timers (`timerQueue`): routed by `record.target.level ?? ctx.owners.get(timer.arg.a_obj)`;
 *     active timers link via `.next` into `game.gt.timer_base`.
 *   - Light sources (`ordering.lightSources`): routed by `$ref` part prefix (`'global'` when local);
 *     active lights pass `active.light_sources.reverse()` to `lights_rest_snapshot()` (which prepends each).
 */
export function restoreTimerQueueAndLightSourceOrder(parts, views, currentPart, ctx) {
    const active = { timers: [], light_sources: [] }, { global } = parts;
    const batchOf = part => {
        if (part === 'global' || part === currentPart) return active;
        return views.get(C.idNum(part)) ?? active;
    };
    for (const id of global.scheduler.timerQueue) {
        const rec = global.entities.timers[id];
        const timer = C.decode(R.TIMER, { needs_fixup: 0, next: null }, rec, ctx);
        batchOf(rec.target.level ?? ctx.owners.get(timer.arg.a_obj)).timers.push(timer);
    }
    for (const ref of global.ordering.lightSources) {
        const part = C.refPart(ref);
        const id = ref.$ref.split('/').at(-1);
        batchOf(part).light_sources.push(R.lightSource.dec(parts[part].entities.lightSources[id], ctx));
    }
    (game.gt ??= {}).timer_base = C.linkList(active.timers);
    lights_rest_snapshot({ global: active.light_sources.reverse(), local: [] });   // it prepends each in turn
}

/** The level's wall glyph family (display.c back_to_glyph). */
export const wallSet = uz => {
    if (NH.In_mines(uz)) return 'Mines';
    if (In_hell(uz)) return 'Gehennom';
    if (NH.Is_knox_level(uz)) return 'Fort Ludios';
    if (NH.In_sokoban(uz)) return 'Sokoban';
    return 'main';
};

// On the level chain a limbo worm carries a detached segment count.
export const onLevelWormNumber = mon => !(mon.mstate & Mon.MON_MIGRATING) && mon.wormno;
export const lightSourcesForPart = ctx => ctx.lights.filter(l => l.part === ctx.part).map(l => l.record);

// For each chain keep the records keyed by id and the traversal order
// separately. In particular piles and floorObjects link the same objects
// through different pointers. Preserve exclusion rectangles as filed,
// including the row runs a previous permutation may have produced.
export function exportLevelEntitiesAndOrdering(ledger, view, base, levelHeader, ruleset) {
    const part = `level:${ledger}`, uz = C.ledgerLevel(ledger), { level } = view;
    const ctx = { ...base, part, wallSet: wallSet(uz) };
    // The sentinel after the 40 main slots puts the first subroom at room:41.
    const rooms = [...level.rooms.slice(0, level.nroom), ...(level._subrooms ?? []).slice(0, level._nsubroom | 0)];
    ctx.roomIds = new Map(rooms.map((record, i) => [record, `room:${i < level.nroom ? i : SUBROOM_BASE + i - level.nroom}`]));
    const roomRecords = rooms.map(record => ({ id: ctx.roomIds.get(record), ...R.levelRoom.enc(record, ctx) }));
    const stairs = M.stairwayChain.enc(view.stairs, ctx);
    const traps = listNodes(view.ftrap, 'ntrap').map(t => C.encode(R.TRAP, t, ctx));
    // the port's engraving table is in creation order; C's chain has the newest first
    const engravings = [...view.engravings ?? []].reverse().map(([positionKey, engr]) => {
        const [engr_x, engr_y] = positionKey.split(',').map(Number);
        return C.encode(R.ENGRAVING, { ...engr, engr_x, engr_y }, ctx);
    });
    const worms = (view.worms?.wtails ?? []).flatMap((tail, n) => tail ? [{
        id: `worm:${n}`, monster: C.monsterRef.enc(listNodes(view.fmon, 'nmon').find(m => onLevelWormNumber(m) === n), ctx),
        segments: listNodes(tail, 'nseg').map(seg => [seg.wx, seg.wy]), nextGrowthMove: C.int64.enc(view.worms.wgrowtime[n]),
    }] : []);
    const live = view.regions?.regions?.slice(0, view.regions.n_regions) ?? [];
    const regions = live.map((reg, i) => ({ id: `region:${i + 1}`,
        ...R.region.enc(reg, { ...ctx, lastActive: view.omoves, current: !!view.regions.current }) }));
    // Each of these chains supplies both a dictionary and its ordered
    // ids. Keep the same field order in both sections of the record.
    const chains = entries({ traps, engravings, stairs, regions, lightSources: lightSourcesForPart(ctx), worms });
    // `ordering.piles` walks `levelObjects[x][y]` in row-major order via `pileChain` (`nexthere`),
    // independent of `ordering.floorObjects` (`objChain.enc(view.fobj)` along `nobj`).
    const piles = [];
    C.forEachCell(level.levelObjects, LEVEL_FIRST_X, (pile, cellIndex, x, y) => {
        if (pile) piles.push({ at: [x, y], objects: pileChain.enc(pile) });
    });
    const exportedStasisUntilMove = (level.flags.stasis_until ?? 0)
        + (view.stored ? view.omoves : 0);
    return {
        ...levelHeader, ruleset, partId: part, levelId: part,
        identity: Mon.levelAddress.enc(uz, ctx), lastActiveMove: C.int64.enc(view.omoves),
        regionAllocationCapacity: view.regions?.current
            ? view.regions.max_regions | 0
            : live.length,
        flags: C.encode(R.LEVEL_FLAGS, { ...level.flags, stasis_until: exportedStasisUntilMove }, ctx),
        arrival: R.arrivalAreas.enc(view, ctx),
        map: compressMapColumns(level, ctx), doors: level.doors.slice(0, level.doorindex).map(C.point.enc),
        rooms: C.keyRecordsById(roomRecords), roomOrder: idsOf(roomRecords),
        entities: {
            ...ownedEntities(ctx),
            ...C.mapEntries(chains, ([name, rows]) => [name, C.keyRecordsById(rows)]),
            cemetery: R.cemetery.enc(level.bonesinfo, ctx), shopDamage: R.shopDamage.enc(level.damagelist, ctx),
        },
        ordering: {
            monsters: C.monChain.enc(view.fmon), floorObjects: C.objChain.enc(view.fobj),
            buriedObjects: C.objChain.enc(level.buriedobjlist), piles,
            ...C.mapEntries(chains, ([name, rows]) => [name, idsOf(rows)]),
        },
        exclusions: R.exclusions.enc(view.exclusion_zones, ctx),
        heroTrack: C.encode(R.HERO_TRACK, view.track, ctx),
        waterLevel: exportPlaneBubbles(uz, view),
        specialState: { kind: 'none', data: {} },
        extensions: mapDescriptions(level),
    };
}
function exportPlaneBubbles(uz, view) {
    if (!(NH.Is_waterlevel(uz) || NH.Is_airlevel(uz))) return null;
    if (view.stored && !view.bubbles) return null;
    return R.waterLevel.enc(NH.Is_waterlevel(uz), view.stored ? view.bubbles : null);
}
// Global and level registries partition one graph. Use the same owner
// index here and when resolving relative and cross-part references.
export function ownedEntities(ctx) {
    const rows = (field, kind, encodeRow) => C.mapEntries(
        [...ctx.owners].filter(([entity, part]) => part === ctx.part && field in entity),
        ([entity]) => [C.entityId(kind, entity), encodeRow(entity, ctx)]);
    return {
        monsters: rows('m_id', 'monster', m => C.encode(Mon.MONSTER, m, ctx)),
        objects: rows('o_id', 'object', object.enc),
    };
}

// The runtime uses coordinate keys. The level extension uses row-major positions.
function mapDescriptions(level) {
    const byYThenX = ({ position: [x1, y1] }, { position: [x2, y2] }) => y1 - y2 || x1 - x2;
    const descriptions = entries(level.mapdesc ?? {}).map(([xy, d]) => ({ position: xy.split(',').map(Number), ...d })).sort(byYThenX);
    return descriptions.length ? { [MAP_DESCRIPTIONS]: { descriptions } } : {};
}

const SUBROOM_BASE = 41;
const pileChain = C.chain('object', 'nexthere');
const COLNO = 80, ROWNO = 21, MAP_COLUMN_CELLS = 1680, LEVEL_FIRST_X = 0;
const { entries, values, keys, fromEntries, assign } = Object;

// A column covers the entire map (80 × 21 cells), one value per y * width + x.
// Compress whole columns only. Default cells inside a present column stay.
// Upstream memory comes from rememberedGlyph and lastSeenTerrain. Its
// decomposed fields have no independent source. Empty object and
// objectColor columns both use null, even for a colored remembered glyph.
function compressMapColumns(level, ctx) {
    const mapColumn = value => Array(MAP_COLUMN_CELLS).fill(value);
    const allColumns = {}, rememberedGlyph = [], lastSeenTerrain = [], glyphCtx = { ...ctx };
    C.forEachCell(level.locations, LEVEL_FIRST_X, (loc, cellIndex) => {
        const cell = M.mapCell.enc(loc);
        // Insertion order is the first row-major occurrence of each field.
        for (const f of keys(cell)) {
            const col = allColumns[f] ??= mapColumn(mapColumns[f]);
            col[cellIndex] = cell[f];
        }
        glyphCtx.loc = loc;
        if (game._epyxPhys && loc.remembered_glyph?.mod_id)
            ctx.moduleMemory.push([ctx.part, cellIndex, loc.remembered_glyph.mod_id]);
        rememberedGlyph.push(M.glyph.enc(loc.remembered_glyph, glyphCtx));
        lastSeenTerrain.push(C.terrain.enc(loc.lastseentyp));
    });
    const differsFrom = initial => value => value !== initial;
    const columns = fromEntries(entries(allColumns).filter(([f, col]) => col.some(differsFrom(mapColumns[f]))));
    // Export these columns again even while every live cell holds the default.
    const presentInImport = level._livesnapDefaultColumnsPresentInImport;
    for (const f of presentInImport?.columns ?? []) columns[f] ??= mapColumn(mapColumns[f]);
    return {
        width: COLNO, height: ROWNO, cellOrder: 'row-major-yx', columns,
        memory: {
            ...C.mapEntries((presentInImport?.memory ?? []).filter(f => f !== 'rememberedGlyph'),
                f => [f, mapColumn(cellMemoryColumns[f])]),
            ...(rememberedGlyph.some(entry => entry.kind !== 'unexplored')
                || presentInImport?.memory.includes('rememberedGlyph'))
                && { rememberedGlyph },
            ...lastSeenTerrain.some(differsFrom(cellMemoryColumns.lastSeenTerrain)) && { lastSeenTerrain },
        },
    };
}

const { mapColumns, cellMemoryColumns } = D.COLUMN_DEFAULTS;

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there (glyph and terrain) and draws what a fresh look shows.  The
// record's memory is the exporter's: put it back.  With the exporter's drawnGlyphs the map
// window becomes the exporter's too: each square shows its entry, or else
// its remembered glyph (FIELDS.md, "Drawn glyphs"); a record without the
// list keeps the redraw.  Also called by `restoreLevelView()` with `x0 = 0, drawnGlyphs = null`.
export function restoreMapMemoryAndDrawnGlyphs(level, { memory, columns }, drawnGlyphs, ctx, startX = Tty.TTY_FIRST_X) {
    const colEntries = entries(columns);
    const keepRedraw = drawnGlyphs === null;
    const overrides = keepRedraw ? null
        : new Map(drawnGlyphs.map(entry => [entry.y * COLNO + entry.x, entry.glyph]));
    // mapCell.dec consumes these scalars immediately; reuse the row across cells.
    const cell = { terrain: 'stone' };
    C.forEachCell(level.locations, startX, (loc, cellIndex, x, y) => {
        for (const [key, vals] of colEntries) cell[key] = vals[cellIndex];
        M.mapCell.dec(cell, ctx, loc);
        const remembered = memory.rememberedGlyph?.[cellIndex] ?? { kind: 'unexplored' };
        loc.remembered_glyph = M.glyph.dec(remembered, ctx);
        loc.lastseentyp = C.terrain.dec(memory.lastSeenTerrain?.[cellIndex] ?? 'stone');
        if (keepRedraw) return;
        const drawnGlyph = overrides.get(cellIndex) ?? remembered;
        Tty.drawGlyph(x, y, loc, drawnGlyph, ctx);
    });
}
export const MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';

// Decode positions and map bits before connecting the chains. A stair
// records a local square and a destination level. Its presence neither
// supplies a remote coordinate nor repaints terrain changed by a wizard.
// The active level leaves the store only after all views have been built.
export function restoreLevelView(part, base) {
    const { ordering, entities } = part;
    const made = new Map(), room = id => made.get(id) ?? made.set(id, {}).get(id);
    const ctx = { ...base, part: part.partId, room }, level = new GameMap();
    restoreMapMemoryAndDrawnGlyphs(level, part.map, null, ctx, LEVEL_FIRST_X);
    level._livesnapDefaultColumnsPresentInImport = {
        columns: D.preservedAllDefaultColumnsFromImport(part.map.columns, mapColumns),
        memory: D.preservedAllDefaultColumnsFromImport(part.map.memory, cellMemoryColumns),
    };
    const rooms = part.roomOrder.map(id => assign(
        R.levelRoom.dec(part.rooms[id], ctx, null, ctx.room(id)), { roomnoidx: C.idNum(id) }));
    const firstSubroom = rooms.findIndex(room => room.roomnoidx >= SUBROOM_BASE);
    level.nroom = firstSubroom < 0 ? rooms.length : firstSubroom;
    level.rooms = [...rooms.slice(0, level.nroom), { hx: -1 }];
    level._subrooms = [...rooms.slice(level.nroom), { hx: -1 }];
    level._nsubroom = rooms.length - level.nroom;
    if (level._nsubroom) level._subrooms.forEach((record, i) => { level.rooms[SUBROOM_BASE + i] = record; });
    for (const record of rooms) record.nsubrooms = record.sbrooms.length;
    const described = part.extensions?.[MAP_DESCRIPTIONS]?.descriptions;
    if (described) level.mapdesc = C.mapEntries(described, ({ position, ...desc }) => [String(position), desc]);
    level.bonesinfo = R.cemetery.dec(entities.cemetery, ctx);
    level.damagelist = R.shopDamage.dec(entities.shopDamage, ctx);
    level.doors = part.doors.map(C.point.dec);
    level.doorindex = level.doors.length;
    C.decode(R.LEVEL_FLAGS, level.flags, part.flags, ctx);
    const floorStacks = level.levelObjects;
    for (const { at: [x, y], objects } of ordering.piles) floorStacks[x][y] = pileChain.dec(objects, ctx);
    level.buriedobjlist = C.objChain.dec(ordering.buriedObjects, ctx);
    // Entity dictionaries have no traversal semantics. Rebuild each
    // chain in the sequence given by its corresponding ordering array.
    const ordered = (name, read = row => row) => ordering[name].map(id => read(entities[name][id]));
    const traps = ordered('traps', row => C.decode(R.TRAP, R.TRAP_SHELL(), row, ctx));
    const ftrap = C.linkList(traps, 'ntrap');
    level.traps = traps.toReversed();   // the port's array is in creation order, the chain newest first
    const stairs = M.stairwayChain.dec(ordered('stairs'), ctx);
    const fmon = C.monChain.dec(ordering.monsters, ctx);
    restoreMonsterOccupancy(fmon);
    const omoves = Number(part.lastActiveMove);
    const regionList = ordered('regions', row => R.region.dec(row, { ...ctx, lastActive: omoves }));
    return {
        level, omoves, stairs, fmon, fobj: C.objChain.dec(ordering.floorObjects, ctx), ftrap,
        exclusion_zones: R.exclusions.dec(part.exclusions, ctx),
        engravings: new Map(ordered('engravings', row => C.decode(R.ENGRAVING, { off: 0, remembered_off: 0 }, row, ctx))
            .reverse().map(e => [`${e.engr_x},${e.engr_y}`, e])),
        worms: importWorms(part),
        bubbles: part.waterLevel ? R.waterLevel.toSnapshot(part.waterLevel) : null,
        timers: [], light_sources: [],
        regions: {
            regions: regionList, n_regions: regionList.length,
            max_regions: part.regionAllocationCapacity ?? regionList.length,
        },
        // The bill objects whose shopkeeper lives here, in the global order (10.2).
        // One in transit left its bill on the level in play.
        billobjs: C.objChain.dec(ctx.global.ordering.billObjects.filter(id => {
            const owner = C.refPart(ctx.global.entities.objects[id].placement.shopkeeper);
            return part.partId === (owner === 'global' ? ctx.global.hero.level : owner);
        }), ctx),
        ...R.arrivalAreas.dec(part.arrival, ctx),
        track: C.decode(R.HERO_TRACK.slice(1), {}, part.heroTrack, ctx),
    };
}

// The saved monster chain is the processing order. A monster can remain
// in that chain without occupying a map square.
function restoreMonsterOccupancy(fmon) {
    const grid = new Map(), OCCUPANCY_X_STRIDE = 256;
    for (const mon of listNodes(fmon, 'nmon')) {
        if (mon === game.u.usteed || mon.mstate & (Mon.MON_LIMBO | Mon.MON_DETACH)) {
            mon._mapRemoved = true;
            continue;
        }
        const cellIndex = (mon.mx | 0) * OCCUPANCY_X_STRIDE + (mon.my | 0);
        const previousOccupant = grid.get(cellIndex);
        if (previousOccupant) previousOccupant._mapRemoved = true;
        grid.set(cellIndex, mon);
    }
}
const MAX_NUM_WORMS = 32;

// The invisible head helper is the last serialized segment. Reuse the
// node in the tail chain so movement can extend it through either pointer.
function importWorms(part) {
    const slots = value => Array(MAX_NUM_WORMS).fill(value);
    const wheads = slots(null), wtails = slots(null), wgrowtime = slots(0);
    for (const { id, segments, nextGrowthMove } of values(part.entities.worms)) {
        const n = C.idNum(id);
        const nodes = segments.map(([wx, wy]) => ({ wx, wy }));
        wtails[n] = C.linkList(nodes, 'nseg');
        wheads[n] = nodes.at(-1) ?? null;
        wgrowtime[n] = Number(nextGrowthMove);
    }
    return { wheads, wtails, wgrowtime };
}

