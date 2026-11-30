// Livesnap FIELDS 8.1, 9 and 10.2-10.3. Native inactive owners stay dormant.
// Ordinary restore.c effects belong to getlev(), never to these staging passes.
import { gamestate_encode, gamestate_decode } from './save.js';
import { requireNative as check, nativeInteger, nativeLevel, wireLevel } from './livesnap_native.js';
import { EDOG, has_omonst, OMONST, TIMER_OBJECT } from './const.js';

const clone = value => gamestate_decode(gamestate_encode(value));
const levelKey = address => `${address.dnum}:${address.dlevel}`;
const sameLevel = (a, b) => a?.dnum === b?.dnum && a?.dlevel === b?.dlevel;

// save.c savemon/saveobjchn: only these two pet times are file-relative,
// including embedded corpse/statue remnants. Whistle time stays absolute.
function petTimes(level, shift) {
    const objects = new Set(), monsters = new Set();
    function monster(mon) {
        if (!mon || monsters.has(mon)) return;
        monsters.add(mon);
        const pet = EDOG(mon);
        if (pet) {
            pet.droptime = (pet.droptime || 0) + shift;
            pet.hungrytime = (pet.hungrytime || 0) + shift;
        }
        for (const obj of mon.minvent || []) object(obj);
    }
    function object(obj) {
        if (objects.has(obj)) return;
        objects.add(obj);
        if (has_omonst(obj)) monster(OMONST(obj));
        for (const child of obj.cobj || []) object(child);
    }
    for (const mon of level.monsters || []) monster(mon);
    for (const chain of [level.objects, level.buriedobjs, level._saved_billobjs])
        for (const obj of chain || []) object(obj);
}

function destinations(level, stairs, address, shift) {
    for (let stair = stairs; stair; stair = stair.next)
        if (stair.tolev.dnum === address.dnum) stair.tolev.dlevel += shift;
    for (const trap of level.traps || [])
        if (trap.dst?.dnum === address.dnum) trap.dst.dlevel += shift;
}

function savedLevelOwners(record, address) {
    // Capture only reads terrain, including remembered glyph identities.
    // Clone the other owners together to retain their entity/target aliases.
    const { locations, ...owners } = record;
    const level = Object.assign(Object.create(Object.getPrototypeOf(record)), clone(owners), { locations });
    return retainSavedLevel(level, address);
}

// Consume a fresh savelev() copy at the outgoing-level store boundary.
// Keep its complete graph, including terrain references into native actors.
export function retainSavedLevel(level, address) {
    const last = nativeInteger(level._saved_omoves, 'level.lastActiveMove');
    if (level._saved_format) {
        level.flags.stasis_until += last;
        petTimes(level, last);
        destinations(level, level._saved_stairs, address, address.dlevel);
    }
    // Saving already rewound these text pointers. Do not strip or reset time.
    level.lev_engr = level._saved_engravings || level.lev_engr || [];
    const track = level._saved_track || {};
    return { kind: 'native level', address: { ...address }, level, lastActiveMove: last, owners: {
        stairs: level._saved_stairs, updest: level._saved_updest, dndest: level._saved_dndest,
        timer_base: level._saved_timers?.timers || [], light_sources: level._saved_lights || [],
        worms: level._saved_worms, regions: level._saved_regions || [],
        max_regions: (level._saved_regions || []).length,
        regionSaveMove: level._saved_regions_moves ?? last,
        exclusion_zones: level._saved_exclusion_zones || [],
        utcnt: track.utcnt || 0, utpnt: track.utpnt || 0, utrack: track.utrack || [],
    } };
}

// mkmaze.c save_bubbles omits steering. Inactive planes must have null
// steering under FIELDS 9.10, independently of global traversal direction.
function nativeWaterLevel(record) {
    if (!record) return null;
    check(record.heroSteeringBubble === null, 'waterLevel', 'inactive bubble cannot be steered');
    const b = record.bounds;
    return { xmin: b.lowX - 1, ymin: b.lowY - 1, xmax: b.highX + 1, ymax: b.highY + 1,
        bubbles: record.order.map(id => {
            const node = record.bubbles[id];
            return { x: node.origin[0], y: node.origin[1], dx: node.velocity.dx, dy: node.velocity.dy,
                bm: [node.width, node.height, ...node.rows], extensions: structuredClone(node.extensions || {}) };
        }) };
}

function captureInactiveWaterLevel(saved, address, root) {
    if (!saved) return null;
    const water = sameLevel(address, root.water_level), air = sameLevel(address, root.air_level);
    check(water || air, 'waterLevel', 'inactive bubble list is outside the planes');
    const bubbles = {}, order = [];
    for (const b of saved.bubbles) {
        const id = `bubble:${order.length + 1}`; order.push(id);
        bubbles[id] = { id, origin: [b.x, b.y], velocity: { dx: b.dx, dy: b.dy },
            width: b.bm[0], height: b.bm[1], rows: b.bm.slice(2), extensions: structuredClone(b.extensions || {}) };
    }
    return { kind: water ? 'water bubbles' : 'air clouds',
        bounds: { lowX: saved.xmin + 1, lowY: saved.ymin + 1, highX: saved.xmax - 1, highY: saved.ymax - 1 },
        bubbles, order, heroSteeringBubble: null };
}

// Active roots, inactive terrain and native envelopes are borrowed read-only.
// Inactive relative owners are decoded on detached copies for this capture.
export function collectRetainedLevels(root, tables, activeWaterLevel) {
    const current = wireLevel(root.u.uz, tables), levels = new Map([[current, root.level]]),
        levelRoots = new Map([[current, root]]), lastActiveMoves = new Map([[current, root.moves]]),
        waterLevels = new Map([[current, activeWaterLevel ?? null]]);
    check(activeWaterLevel !== undefined || (!sameLevel(root.u.uz, root.water_level)
        && !sameLevel(root.u.uz, root.air_level)), current, 'active plane bubble capture is required');
    for (const [key, record] of root.saved_levels || []) {
        if (key === levelKey(root.u.uz)) continue; // getlev leaves a stale active cache entry.
        const [dnum, dlevel] = key.split(':').map(Number), address = { dnum, dlevel };
        const id = wireLevel(address, tables);
        check(!levels.has(id), id, 'duplicate retained level');
        const e = record.kind === 'native level' ? record : savedLevelOwners(record, address);
        check(sameLevel(e.address, address), id, 'retained address disagrees with its owner');
        levels.set(id, e.level); levelRoots.set(id, e.owners);
        lastActiveMoves.set(id, nativeInteger(e.lastActiveMove, id));
        waterLevels.set(id, captureInactiveWaterLevel(e.level._waterlevel, address, root));
    }
    return { current, levels, levelRoots, lastActiveMoves, waterLevels };
}

// projectLevelOwners already allocated every shared entity and local batch.
// Return a fragment for the parent's transaction, without changing live game.
export function materializeRetainedLevels(projected, state, tables) {
    const current = state.manifest.currentLevel, saved_levels = new Map();
    check(projected.levels.has(current), current, 'selected level is absent');
    for (const [id, original] of projected.levels) {
        if (id === current) continue;
        const owners = projected.levelRoots.get(id), address = nativeLevel(id, tables);
        check(owners && projected.lastActiveMoves.has(id), id, 'retained level owners are absent');
        // The header is detached; its object/monster references remain shared
        // with the allocator, bill owners and local timer targets.
        const level = Object.assign(Object.create(Object.getPrototypeOf(original)), original);
        const water = nativeWaterLevel(state.levels.get(id).waterLevel);
        if (water) level._waterlevel = water;
        else delete level._waterlevel;
        saved_levels.set(levelKey(address), { kind: 'native level', level, owners, address,
            lastActiveMove: nativeInteger(projected.lastActiveMoves.get(id), id) });
    }
    return { ...projected.root, level: projected.levels.get(current), saved_levels };
}

// Actual getlev only: make the traditional input without invoking savelev's
// freeing, priest resets, RNG, map placement or any entry effect prematurely.
export function retainedLevelRecord(envelope) {
    const e = clone(envelope), level = e.level, r = e.owners, last = e.lastActiveMove;
    check(e.kind === 'native level' && level && r, 'level', 'invalid native level envelope');
    Object.assign(level, { _saved_format: 1, _saved_omoves: last,
        _saved_stairs: r.stairs, _saved_updest: r.updest, _saved_dndest: r.dndest,
        _saved_timers: { timers: (r.timer_base || []).map(timer => {
            if (timer.kind !== TIMER_OBJECT || timer.needs_fixup) return timer;
            return { ...timer, arg: timer.arg.o_id, needs_fixup: 1 };
        }) }, _saved_lights: r.light_sources || [], _saved_worms: r.worms,
        _saved_regions: r.regions || [], _saved_regions_moves: r.regionSaveMove ?? last,
        _saved_exclusion_zones: r.exclusion_zones || [],
        _saved_track: { utcnt: r.utcnt, utpnt: r.utpnt, utrack: r.utrack },
        _saved_engravings: (level.lev_engr || []).map(ep => ({ ...ep,
            engr_txt: (ep.engr_txt_prefix ?? ' '.repeat(ep.engr_txt_offset || 0)) + ep.engr_txt,
            engr_txt_remembered: (ep.engr_remembered_prefix ?? ' '.repeat(ep.engr_remembered_offset || 0))
                + (ep.engr_txt_remembered || ''),
            engr_txt_prefix: '', engr_remembered_prefix: '', engr_txt_offset: 0, engr_remembered_offset: 0 })) });
    level.flags.stasis_until = (level.flags.stasis_until || 0) - last;
    petTimes(level, -last);
    destinations(level, level._saved_stairs, e.address, -e.address.dlevel);
    return level;
}
