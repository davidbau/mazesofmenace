// Livesnap FIELDS 8.1 and 9: native level owners, without level-load effects.
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText,
    nativeLevel, wireLevel, entityRef } from './livesnap_native.js';
import { projectTerrainFlags, captureTerrainFlags } from './livesnap_map.js';
import { cmap_names } from './drawing_data.js';
import { captureMonsterPlacement } from './livesnap_monster.js';

const engravings = ['dust', 'engraving', 'burn', 'mark', 'blood', 'headstone'];
const exclusions = ['down stair', 'up stair', 'portal', 'branch', 'teleport',
    'up teleport', 'down teleport', 'monster generation'];
const ext = value => structuredClone(value || {});
const rect = r => ({ lx: r.lowX, ly: r.lowY, hx: r.highX, hy: r.highY });
const rectangle = r => ({ lowX: r.lx, lowY: r.ly, highX: r.hx, highY: r.hy });
const coordinate = p => ({ x: p[0], y: p[1] });
const pair = p => [p.x, p.y];
const featureId = (kind, x, y) => `${kind}:${x}:${y}`;
function linked(nodes, field = 'next') {
    nodes.forEach((n, i) => { n[field] = nodes[i + 1] || null; });
    return nodes[0] || null;
}
function chain(head) {
    const result = [], seen = new Set();
    for (let n = head; n; n = n.next) {
        check(!seen.has(n), 'level chain', 'cycle in native chain');
        seen.add(n); result.push(n);
    }
    return result;
}

// src/trap.c maketrap(); include/trap.h launch/teledest and vl union.
export function projectTrap(r, tables) {
    const t = { tx: r.position[0], ty: r.position[1], ttyp: tables.index('trap', r.type),
        dst: r.destinationLevel ? nativeLevel(r.destinationLevel, tables) : { dnum: -1, dlevel: -1 },
        launch: { x: -1, y: -1 }, vl: null, ntrap: null, tseen: +r.seen,
        once: +r.triggeredOnce, madeby_u: +r.madeByHero, extensions: ext(r.extensions) };
    if (r.type === 'teleportation trap') t.teledest = t.launch = coordinate(r.destinationPosition || [-1, -1]);
    if (r.type === 'rolling boulder trap') {
        t.launch = coordinate(r.launchPosition); t.launch2 = coordinate(r.secondaryLaunchPosition);
        t.launch_otyp = tables.index('object', 'boulder');
    }
    if (r.type === 'pit' || r.type === 'spiked pit') t.conjoined = r.adjacentPitMask ?? 0;
    if (r.type === 'squeaky board') t.tnote = r.noteIndex ?? 0;
    return t;
}
export function captureTrap(t, tables) {
    const type = tables.key('trap', t.ttyp), r = { id: featureId('trap', t.tx, t.ty), position: [t.tx, t.ty], type,
        destinationLevel: ['level teleporter', 'magic portal', 'trap door', 'hole'].includes(type)
            && t.dst?.dnum >= 0 && t.dst.dlevel > 0 ? wireLevel(t.dst, tables) : null,
        seen: !!t.tseen, triggeredOnce: !!t.once, madeByHero: !!t.madeby_u, extensions: ext(t.extensions) };
    if (type === 'teleportation trap' && t.teledest && t.teledest.x >= 0 && t.teledest.y >= 0)
        r.destinationPosition = pair(t.teledest);
    if (type === 'rolling boulder trap') {
        r.launchPosition = pair(t.launch); r.secondaryLaunchPosition = pair(t.launch2);
    }
    if (type === 'pit' || type === 'spiked pit') r.adjacentPitMask = t.conjoined || 0;
    if (type === 'squeaky board') r.noteIndex = t.tnote || 0;
    return r;
}

// src/engrave.c save_engravings()/rest_engravings(): continuous restore keeps
// visible suffixes and completion time; it does not rewind or trim text.
export function projectEngraving(r) {
    const actual = nativeText(r.actualText), remembered = nativeText(r.rememberedText),
        pristine = nativeText(r.pristineText), recoverable = nativeText(r.recoverableText ?? r.actualText),
        recoverableMemory = nativeText(r.recoverableRememberedText ?? r.rememberedText);
    check(recoverable.endsWith(actual) && recoverableMemory.endsWith(remembered), r.id,
        'recoverable engraving text must end with its visible suffix');
    const prefix = recoverable.slice(0, recoverable.length - actual.length),
        memoryPrefix = recoverableMemory.slice(0, recoverableMemory.length - remembered.length);
    return { x: r.position[0], y: r.position[1], engr_type: engravings.indexOf(r.type) + 1,
        engr_time: nativeInteger(r.completionMove, r.id), engr_txt: actual, engr_txt_remembered: remembered,
        engr_txt_pristine: pristine, engr_txt_offset: prefix.length, engr_remembered_offset: memoryPrefix.length,
        engr_txt_prefix: prefix, engr_remembered_prefix: memoryPrefix,
        engr_alloc: 3 * (Math.max(recoverable.length, recoverableMemory.length, pristine.length) + 1),
        guardobjects: +r.guardsObjects, nowipeout: +r.wipeproof, eread: +r.read, erevealed: +r.revealed,
        extensions: ext(r.extensions) };
}
export function captureEngraving(e) {
    const id = featureId('engraving', e.x, e.y), actual = e.engr_txt || '', remembered = e.engr_txt_remembered || '';
    const r = { id, position: [e.x, e.y], type: engravings[e.engr_type - 1],
        completionMove: wireInteger(e.engr_time, id), actualText: wireText(actual, id),
        rememberedText: wireText(remembered, id), pristineText: wireText(e.engr_txt_pristine || '', id),
        guardsObjects: !!e.guardobjects, wipeproof: !!e.nowipeout, read: !!e.eread, revealed: !!e.erevealed,
        extensions: ext(e.extensions) };
    check(r.type, id, 'unknown native engraving type');
    const prefix = e.engr_txt_prefix ?? ' '.repeat(e.engr_txt_offset || 0),
        memoryPrefix = e.engr_remembered_prefix ?? ' '.repeat(e.engr_remembered_offset || 0);
    if (prefix) r.recoverableText = wireText(prefix + actual, id);
    if (memoryPrefix) r.recoverableRememberedText = wireText(memoryPrefix + remembered, id);
    return r;
}

function projectArrival(r) {
    return r ? { ...rect(r.area), nlx: r.exclusionArea.lowX, nly: r.exclusionArea.lowY,
        nhx: r.exclusionArea.highX, nhy: r.exclusionArea.highY }
        : { lx: 0, ly: 0, hx: 0, hy: 0, nlx: 0, nly: 0, nhx: 0, nhy: 0 };
}
function captureArrival(r) {
    // C keeps an inline zero-initialized dest_area. Zero rectangles are
    // explicit in ordinary exports; they are not the wire null alternative.
    r ||= projectArrival(null);
    return { area: rectangle(r), exclusionArea: { lowX: r.nlx, lowY: r.nly, highX: r.nhx, highY: r.nhy } };
}

// src/region.c create_region(), make_gas_cloud(), rest_regions(). TTL is
// relative to lastActiveMove; roster capacity is distinct from live count.
export function projectRegion(r, part, state, entities, lastActiveMove) {
    const rects = r.rectangles.map(rect), ids = r.monstersInside.map(id => nativeInteger(id.slice(8), id));
    const attachment = r.attachment.kind === 'monster'
        ? entities.monsters.get(state.entities.resolve(r.attachment.monster, part, 'monsters').id).m_id : 0;
    return { bounding_box: { lx: Math.min(...rects.map(r => r.lx)), ly: Math.min(...rects.map(r => r.ly)),
        hx: Math.max(...rects.map(r => r.hx)), hy: Math.max(...rects.map(r => r.hy)) },
        nrects: rects.length, rects, ttl: r.expirationMove === null ? -1
            : nativeInteger(r.expirationMove, r.id) - lastActiveMove,
        attach_2_u: r.attachment.kind === 'hero', attach_2_m: attachment,
        enter_msg: nativeText(r.enterMessage), leave_msg: nativeText(r.leaveMessage),
        expire_f: 1, inside_f: 0, enter_f: -1, leave_f: -1, can_enter_f: -1, can_leave_f: -1,
        player_flags: (r.heroInside ? 1 : 0) | (r.blamedOnHero ? 0 : 2),
        monsters: ids, n_monst: ids.length, max_monst: r.monsterRosterCapacity ?? ids.length,
        arg: r.damage, visible: r.visible, damaging: !!r.damage,
        glyph_cmap: r.damage ? cmap_names.S_poisoncloud : cmap_names.S_cloud, extensions: ext(r.extensions) };
}
export function captureRegion(r, index, part, entities, lastActiveMove, inactive = false) {
    const id = `region:${index + 1}`;
    check(r.inside_f === 0 && r.expire_f === 1
        && ['enter_f', 'leave_f', 'can_enter_f', 'can_leave_f'].every(k => r[k] === -1), id, 'non-gas region callback');
    check(r.ttl >= -1 && !(r.attach_2_u && r.attach_2_m), id, 'invalid live region');
    check(r.glyph_cmap === (r.arg ? cmap_names.S_poisoncloud : cmap_names.S_cloud), id, 'gas cloud symbol disagrees with damage');
    return { id, kind: 'gas cloud', rectangles: r.rects.slice(0, r.nrects).map(rectangle),
        attachment: r.attach_2_u ? { kind: 'hero' } : r.attach_2_m ? { kind: 'monster',
            monster: entityRef(entities.monsters.get(`monster:${r.attach_2_m}`), 'monsters', part, entities) } : { kind: 'none' },
        enterMessage: wireText(r.enter_msg, id), leaveMessage: wireText(r.leave_msg, id),
        expirationMove: r.ttl === -1 ? null : wireInteger(lastActiveMove + r.ttl, id),
        heroInside: !!(r.player_flags & 1), blamedOnHero: !(r.player_flags & 2),
        monstersInside: r.monsters.slice(0, r.n_monst).map(n => `monster:${n}`),
        monsterRosterCapacity: inactive ? r.n_monst : r.max_monst, visible: !!r.visible,
        displaySymbol: r.arg ? 'poison cloud' : 'cloud', damage: r.arg, extensions: ext(r.extensions) };
}

// These roots are staged separately because C's current level owns globals
// which an inactive GameMap alone cannot represent.
export function projectLevelFeatures(state, id, entities, tables) {
    const d = state.levels.get(id), e = d.entities, o = d.ordering, last = nativeInteger(d.lastActiveMove, id);
    const descriptionKey = 'ai.mazesofmenace.phase2.map-descriptions.v1';
    const extensions = ext(d.extensions);
    const mapDescriptions = structuredClone(extensions[descriptionKey]?.descriptions || []);
    delete extensions[descriptionKey];
    const stairs = o.stairs.map(key => { const s = e.stairs[key]; return { sx: s.position[0], sy: s.position[1],
        tolev: nativeLevel(s.destinationLevel, tables), up: s.up, isladder: s.ladder,
        u_traversed: s.traversedByHero, extensions: ext(s.extensions) }; });
    const regions = o.regions.map(key => projectRegion(e.regions[key], id, state, entities, last));
    const cemetery = e.cemetery.map(c => ({ who: nativeText(c.who), how: nativeText(c.deathReason), when: c.deathDatetime,
        frpx: c.position[0], frpy: c.position[1], bonesknown: +c.known }));
    return { level: { traps: o.traps.map(key => projectTrap(e.traps[key], tables)),
        lev_engr: o.engravings.map(key => projectEngraving(e.engravings[key])), bonesinfo: linked(cemetery),
        damagelist: e.shopDamage.map(dam => ({ ...projectTerrainFlags(dam.originalTerrain, tables),
            x: dam.position[0], y: dam.position[1], when: nativeInteger(dam.createdMove, id), cost: nativeInteger(dam.repairCost, id) })),
        extensions, mapDescriptions },
        root: { stairs: linked(stairs), updest: projectArrival(d.arrival.upDestination), dndest: projectArrival(d.arrival.downDestination),
            regions, max_regions: d.regionAllocationCapacity ?? regions.length,
            exclusion_zones: d.exclusions.map(z => ({ zonetype: exclusions.indexOf(z.type), ...rect(z.rectangle) })),
            utcnt: d.heroTrack.count, utpnt: d.heroTrack.nextIndex, utrack: d.heroTrack.slots.map(coordinate) }, lastActiveMove: last };
}

export function captureLevelFeatures(level, root, id, lastActiveMove, entities, tables, inactive = false) {
    const descriptionKey = 'ai.mazesofmenace.phase2.map-descriptions.v1';
    const extensions = ext(level.extensions);
    delete extensions[descriptionKey];
    if (level.mapDescriptions?.length)
        extensions[descriptionKey] = { descriptions: structuredClone(level.mapDescriptions)
            .sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]) };
    const traps = (level.traps || []).map(t => captureTrap(t, tables)), engr = (level.lev_engr || []).map(captureEngraving);
    const stairs = chain(root.stairs).map(s => ({ id: featureId('stair', s.sx, s.sy), position: [s.sx, s.sy],
        destinationLevel: wireLevel(s.tolev, tables), up: !!s.up, ladder: !!s.isladder,
        traversedByHero: !!s.u_traversed, extensions: ext(s.extensions) }));
    const regions = (root.regions || []).map((r, i) => captureRegion(r, i, id, entities, lastActiveMove, inactive));
    const lists = { traps, engravings: engr, stairs, regions };
    return { identity: wireLevel(nativeLevel(id, tables), tables, true), lastActiveMove: wireInteger(lastActiveMove, id),
        regionAllocationCapacity: inactive ? regions.length : root.max_regions ?? 0,
        arrival: { upDestination: captureArrival(root.updest), downDestination: captureArrival(root.dndest) },
        entities: { ...Object.fromEntries(Object.entries(lists).map(([key, list]) => [key, Object.fromEntries(list.map(r => [r.id, r]))])),
            cemetery: chain(level.bonesinfo).map(c => ({ who: wireText(c.who, id), deathReason: wireText(c.how, id),
                deathDatetime: c.when, position: [c.frpx, c.frpy], known: !!c.bonesknown })),
            shopDamage: (level.damagelist || []).map(d => ({ createdMove: wireInteger(d.when, id), repairCost: wireInteger(d.cost, id),
                position: [d.x, d.y], originalTerrain: captureTerrainFlags(d, tables, d.flags !== undefined) })) },
        ordering: Object.fromEntries(Object.entries(lists).map(([key, list]) => [key, list.map(r => r.id)])),
        exclusions: (root.exclusion_zones || []).map(z => ({ type: exclusions[z.zonetype], rectangle: rectangle(z) })),
        heroTrack: { capacity: 100, count: root.utcnt ?? 0, nextIndex: root.utpnt ?? 0,
            slots: Array.from({ length: 100 }, (_, i) => pair(root.utrack?.[i] || { x: 0, y: 0 })) },
        specialState: { kind: 'none', data: {} }, extensions };
}

// src/worm.c save_worm()/rest_worm(): the last node is a hidden head helper.
export function captureWorms(worms, level, part, entities) {
    const records = {}, order = [];
    for (const n of Object.keys(worms?.wtails || {}).map(Number).filter(n => worms.wtails[n]).sort((a, b) => a - b)) {
        const mon = level.monsters.find(m => m.wormno === n), id = `worm:${n}`, segments = [], seen = new Set();
        check(mon, id, 'native tail has no monster');
        let head;
        for (let s = worms.wtails[n]; s; s = s.nseg) {
            check(!seen.has(s), id, 'cycle in worm tail'); seen.add(s); segments.push([s.wx, s.wy]); head = s;
        }
        check(head === worms.wheads[n], id, 'worm head helper is not the tail-chain endpoint');
        records[id] = { id, monster: entityRef(mon, 'monsters', part, entities), segments,
            nextGrowthMove: wireInteger(worms.wgrowtime[n], id) }; order.push(id);
    }
    for (const m of level.monsters) if (m.wormno && captureMonsterPlacement(m) === 'floor')
        check(records[`worm:${m.wormno}`], `monster:${m.m_id}`, 'native worm monster has no tail');
    return { records, order };
}
