// FIELDS 11.1 and 11.2: native dungeon topology and remembered level facts.
import { requireNative as check, nativeText, wireText, nativeLevel, wireLevel } from './livesnap_native.js';
import { SHOPBASE } from './const.js';

const alignments = { unaligned: 0, chaotic: 1, neutral: 2, lawful: 4 };
const themeAlignments = { lawful: 'law', neutral: 'neutral', chaotic: 'chaos' };
const branchTypes = ['stairs', 'no endpoint A', 'no endpoint B', 'portal'];
const dungeonFlags = { hellish: 'hellish', mazeLike: 'maze_like', rogueLike: 'rogue_like', unconnected: 'unconnected' };
const namedDungeons = { minesDungeon: 'mines_dnum', questDungeon: 'quest_dnum',
    sokobanDungeon: 'sokoban_dnum', tutorialDungeon: 'tutorial_dnum', towerDungeon: 'tower_dnum' };
const anchors = { oracle: 'oracle_level', medusa: 'medusa_level', castle: 'stronghold_level',
    valley: 'valley_level', sanctum: 'sanctum_level', waterPlane: 'water_level', firePlane: 'fire_level',
    airPlane: 'air_level', earthPlane: 'earth_level', astralPlane: 'astral_level',
    questHome: 'qstart_level', questLocate: 'qlocate_level', questGoal: 'nemesis_level',
    minesEnd: 'mineend_level', sokobanEnd: 'sokoend_level', asmodeus: 'asmodeus_level',
    baalzebub: 'baalzebub_level', bigRoom: 'bigroom_level', fakeWizardPortal: 'portal_level',
    juiblex: 'juiblex_level', knox: 'knox_level', orcus: 'orcus_level', rogueLevel: 'rogue_level',
    wizardTower1: 'wiz1_level', wizardTower2: 'wiz2_level', wizardTower3: 'wiz3_level' };
const features = { fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone',
    graves: 'ngrave', trees: 'ntree', water: 'water', lava: 'lava', ice: 'ice', shops: 'nshop', temples: 'ntemple' };
const overviewFlags = { notReachable: 'notreachable', forgotten: 'forgot', knownBones: 'knownbones',
    oracle: 'oracle', sokobanSolved: 'sokosolved', bigRoom: 'bigroom', castle: 'castle',
    castleTuneKnown: 'castletune', valley: 'valley', sanctum: 'msanctum', ludios: 'ludios',
    rogueLevel: 'roguelevel', questSummons: 'quest_summons', questing: 'questing', vibratingSquare: 'vibrating_square' };
const altarAlignments = [null, 'chaotic', 'neutral', 'lawful'];
const levelKey = level => `${level.dnum}:${level.dlevel}`;
const readFlags = (r, fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [field, !!r[key]]));
const writeFlags = (n, fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, !!n?.[field]]));
function keyFor(table, value, path) {
    const key = Object.keys(table).find(k => table[k] === value);
    check(key !== undefined, path, 'native value has no portable representation');
    return key;
}
function projectCemetery(records) {
    let next = null;
    for (const c of records.toReversed()) next = { who: nativeText(c.who), how: nativeText(c.deathReason),
        when: c.deathDatetime, frpx: c.position[0], frpy: c.position[1], bonesknown: +c.known, next };
    return next;
}
function captureCemetery(head) {
    const records = [];
    for (let c = head; c; c = c.next) records.push({ who: wireText(c.who, 'cemetery.who'),
        deathReason: wireText(c.how, 'cemetery.how'), deathDatetime: c.when,
        position: [c.frpx, c.frpy], known: !!c.bonesknown });
    return records;
}

// Stage topology before entities so every subsequent level address resolves.
// Generated-level retention is owned by the level store, not a cached wire map.
export function projectDungeonState(state, tables) {
    const r = state.global.dungeon;
    const keys = Object.keys(r.dungeons).sort((a, b) => r.dungeons[a].ledgerStart - r.dungeons[b].ledgerStart);
    check(r.mainDungeon === keys[0], 'mainDungeon', 'native main dungeon must be first');
    const root = { dungeons: [], dungeon_keys: keys, n_dgns: keys.length, luathemes: {},
        branches: [], sp_levchn: [], special_levels: {}, mapseen: {}, visited_ledgers: new Set() };
    for (const [i, key] of keys.entries()) {
        const d = r.dungeons[key];
        root.dungeons.push({ dname: nativeText(d.displayName), proto: nativeText(d.prototype),
            boneid: nativeText(d.bonesKey) || 0, fill_lvl: nativeText(d.fillLevel), themerms: nativeText(d.themedRooms),
            entry_lev: d.entryLevelNumber, dunlev_ureached: d.reachedLevelNumber, num_dunlevs: d.levelCount,
            ledger_start: d.ledgerStart, depth_start: d.depthStart,
            flags: { ...readFlags(d, dungeonFlags), align: alignments[d.alignment] } });
        if (d.themedRoomsAlignmentOrder) root.luathemes[i] = d.themedRoomsAlignmentOrder.map(a => themeAlignments[a]);
    }
    const t = { ...tables, dungeons: root.dungeons, dungeonKeys: keys };
    const endpoint = e => {
        check(e.position == null, 'branch endpoint', 'native branches have no position');
        return e.kind === 'unplaced' ? { dnum: keys.length, dlevel: 0 } : nativeLevel(e.level, t);
    };
    const branches = new Map();
    for (const id of r.branchOrder) {
        const b = r.branches[id], n = { id: Number(id.slice(7)), type: branchTypes.indexOf(b.type),
            end1: endpoint(b.endpointA), end2: endpoint(b.endpointB), end1_up: b.endOrientation === 'endpoint A upward' };
        root.branches.push(n); branches.set(id, n);
    }
    for (const id of r.specialLevelOrder) {
        const s = r.specialLevels[id];
        root.sp_levchn.push({ proto: nativeText(s.key), dlevel: nativeLevel(s.level, t),
            boneid: nativeText(s.bonesKey) || 0, rndlevs: s.variantCount,
            flags: { ...readFlags(s.flags, { town: 'town', ...dungeonFlags }), align: alignments[s.alignment] }, next: null });
    }
    root.sp_levchn.forEach((s, i) => { s.next = root.sp_levchn[i + 1] || null; });
    for (const [key, field] of Object.entries(namedDungeons)) {
        root[field] = keys.indexOf(r[key]);
        check(root[field] >= 0, key, 'named dungeon is absent');
    }
    for (const [key, field] of Object.entries(anchors)) {
        root[field] = r.levelAnchors[key] ? nativeLevel(r.levelAnchors[key], t) : null;
        if (root[field]) root.special_levels[field] = root[field];
    }
    root.invocation_pos = r.invocationPosition ? { x: r.invocationPosition[0], y: r.invocationPosition[1] } : { x: 0, y: 0 };
    for (const [id, m] of Object.entries(state.global.knowledge.levelOverview)) {
        const n = { ...nativeLevel(id, t), feat: {}, flags: readFlags(m.flags, overviewFlags), msrooms: [],
            custom: nativeText(m.customName), br: m.knownBranch ? branches.get(m.knownBranch) : null,
            final_resting_place: projectCemetery(m.finalRestingPlaces) };
        n.custom_lth = n.custom?.length || 0;
        for (const [key, field] of Object.entries(features)) n.feat[field] = m.features[key];
        n.feat.msalign = altarAlignments.indexOf(m.features.altarAlignment);
        n.feat.shoptype = m.features.shopType === null ? 0 : m.features.shopType === 'untended'
            ? SHOPBASE - 1 : t.index('roomType', m.features.shopType);
        for (const room of m.rooms) {
            check(room.room !== null, id, 'native room memory requires a room slot');
            n.msrooms[Number(room.room.slice(5))] = { seen: room.seen, untended: room.untended };
        }
        if (m.knownBranch) check(n.br && wireLevel(n.br.end1, t) === id, id, 'known branch is not this level entrance');
        root.mapseen[levelKey(n)] = n;
    }
    for (const [id, g] of Object.entries(r.generatedLevels)) {
        const level = nativeLevel(id, t), key = levelKey(level), address = wireLevel(level, t, true);
        check(g.level === id && Object.keys(address).every(k => g.address[k] === address[k]),
            id, 'generated-level address disagrees with topology');
        check((root.mapseen[key]?.custom ?? null) === nativeText(g.annotation), id, 'annotation disagrees with mapseen');
        check(g.partExists === state.levels.has(id), id, 'retained level differs from generated-level record');
        if (g.visited) root.visited_ledgers.add(key);
    }
    for (const id of [...state.levels.keys(), ...Object.keys(state.global.knowledge.levelOverview)])
        check(r.generatedLevels[id], id, 'generated-level record is absent');
    return { root, planeBubbleTraversal: r.planeBubbleTraversal };
}

export function captureDungeonState(root, tables, levels, planeBubbleTraversal) {
    const keys = root.dungeon_keys;
    check(keys?.length === root.dungeons.length, 'dungeons', 'canonical dungeon identities are absent');
    const t = { ...tables, dungeons: root.dungeons, dungeonKeys: keys };
    const r = { dungeons: {}, branches: {}, branchOrder: [], specialLevels: {}, specialLevelOrder: [],
        generatedLevels: {}, mainDungeon: keys[0], levelAnchors: {}, planeBubbleTraversal,
        invocationPosition: root.invocation_pos && (root.invocation_pos.x || root.invocation_pos.y)
            ? [root.invocation_pos.x, root.invocation_pos.y] : null };
    for (const [i, d] of root.dungeons.entries()) r.dungeons[keys[i]] = {
        displayName: wireText(d.dname, keys[i]), prototype: wireText(d.proto, keys[i]),
        bonesKey: wireText(d.boneid || '', keys[i]), fillLevel: wireText(d.fill_lvl, keys[i]),
        themedRooms: wireText(d.themerms, keys[i]), entryLevelNumber: d.entry_lev, reachedLevelNumber: d.dunlev_ureached,
        levelCount: d.num_dunlevs, ledgerStart: d.ledger_start, depthStart: d.depth_start,
        alignment: keyFor(alignments, d.flags.align, keys[i]), ...writeFlags(d.flags, dungeonFlags),
        themedRoomsAlignmentOrder: root.luathemes?.[i]?.map(a => keyFor(themeAlignments, a, keys[i])) ?? null };
    const endpoint = e => e.dnum === keys.length ? { kind: 'unplaced' }
        : { kind: 'level', level: wireLevel(e, t), position: null };
    for (const b of root.branches) {
        const id = `branch:${b.id}`;
        r.branchOrder.push(id);
        r.branches[id] = { id, endpointA: endpoint(b.end1), endpointB: endpoint(b.end2),
            type: branchTypes[b.type], endOrientation: b.end1_up ? 'endpoint A upward' : 'endpoint B upward' };
    }
    for (const [i, s] of root.sp_levchn.entries()) {
        const id = `special:${i + 1}`;
        r.specialLevelOrder.push(id);
        r.specialLevels[id] = { key: wireText(s.proto, id), level: wireLevel(s.dlevel, t),
            bonesKey: wireText(s.boneid || '', id), variantCount: s.rndlevs,
            alignment: keyFor(alignments, s.flags.align, id), flags: writeFlags(s.flags, { town: 'town', ...dungeonFlags }) };
    }
    for (const [key, field] of Object.entries(namedDungeons)) r[key] = keys[root[field]];
    for (const [key, field] of Object.entries(anchors)) r.levelAnchors[key] = root[field]?.dlevel ? wireLevel(root[field], t) : null;
    const ids = new Set(levels.keys());
    for (const m of Object.values(root.mapseen || {})) ids.add(wireLevel(m, t));
    for (const key of root.visited_ledgers || []) {
        const [dnum, dlevel] = key.split(':').map(Number);
        ids.add(wireLevel({ dnum, dlevel }, t));
    }
    for (const id of ids) {
        const level = nativeLevel(id, t), key = levelKey(level);
        r.generatedLevels[id] = { level: id, address: wireLevel(level, t, true),
            visited: !!root.visited_ledgers?.has(key), partExists: levels.has(id),
            annotation: wireText(root.mapseen?.[key]?.custom, id) };
    }
    return r;
}

export function captureLevelOverview(root, tables, levels) {
    const result = {};
    for (const m of Object.values(root.mapseen || {})) {
        const id = wireLevel(m, tables), feat = m.feat || {}, rooms = [];
        for (const [i, room] of (m.msrooms || []).entries()) if (room?.seen || room?.untended)
            rooms.push({ room: `room:${i}`, seen: !!room.seen, untended: !!room.untended });
        if (m.br) check(root.branches.includes(m.br) && wireLevel(m.br.end1, tables) === id,
            id, 'mapseen branch is not the shared entrance');
        result[id] = { level: id, features: {
            ...Object.fromEntries(Object.entries(features).map(([key, field]) => [key, feat[field] || 0])),
            altarAlignment: altarAlignments[feat.msalign || 0],
            shopType: !feat.shoptype ? null : feat.shoptype === SHOPBASE - 1 ? 'untended' : tables.key('roomType', feat.shoptype) },
            flags: writeFlags(m.flags, overviewFlags), customName: wireText(m.custom, id), rooms,
            knownBranch: m.br ? `branch:${m.br.id}` : null,
            finalRestingPlaces: captureCemetery(m.final_resting_place || levels.get(id)?.bonesinfo) };
    }
    return result;
}
