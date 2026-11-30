// phase2/state/FIELDS.md:1420-1646, 1913-2006; include/mkroom.h and rm.h.
// Detached identity, ownership and level-structure passes. Object/monster
// field bodies and map memory must be projected before this can be installed.
import { LivesnapError } from './livesnap.js';

function check(ok, path, message) {
    if (!ok) throw new LivesnapError(path, message);
}
function integer(value, path) {
    const n = Number(value);
    check(Number.isSafeInteger(n) && BigInt(n) === BigInt(value), path, 'native integer would lose precision');
    return n;
}
function typeIndex(registry, kind, key) {
    const row = registry.enums[kind].find(e => e.key === key);
    check(Number.isInteger(row?.cIndex), key, 'native type index is not registered');
    return row.cIndex;
}
function typeKey(registry, kind, index) {
    const row = registry.enums[kind].find(e => e.cIndex === index);
    check(row, kind, 'unknown native type index'); return row.key;
}
function nativeId(value, kind, map) {
    const id = `${kind === 'objects' ? 'object' : 'monster'}:${value?.[kind === 'objects' ? 'o_id' : 'm_id']}`;
    check(value && map.has(id) && map.get(id) === value, id, 'native instance differs from identity map');
    return id;
}
const flags = { hasShop: 'has_shop', hasVault: 'has_vault', hasZoo: 'has_zoo', hasCourt: 'has_court',
    hasMorgue: 'has_morgue', hasBeehive: 'has_beehive', hasBarracks: 'has_barracks', hasTemple: 'has_temple',
    hasSwamp: 'has_swamp', noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap',
    heroMemory: 'hero_memory', shortSightedMonsters: 'shortsighted', graveyard: 'graveyard',
    sokobanRules: 'sokoban_rules', maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', arboreal: 'arboreal',
    hasTown: 'has_town', wizardBones: 'wizard_bones', corridorMaze: 'corrmaze',
    randomMonsterGeneration: 'rndmongen', deathDrops: 'deathdrops', noAutoSearch: 'noautosearch',
    fumaroles: 'fumaroles', stormy: 'stormy' };

/** First allocation pass only. Call the object and monster field projectors
 * on these same instances, then link ownership. Never allocate through
 * mksobj()/makemon()/next_ident(), which change gameplay and draw RNG. */
export function allocateEntityIdentities(state) {
    const result = { objects: new Map(), monsters: new Map(), parts: new Map() };
    for (const [part, document] of [['global', state.global], ...state.levels]) {
        for (const kind of ['objects', 'monsters']) for (const id of Object.keys(document.entities[kind])) {
            const number = integer(id.split(':')[1], id);
            check(!result[kind].has(id), id, 'duplicate entity identity');
            result[kind].set(id, { [kind === 'objects' ? 'o_id' : 'm_id']: number });
            result.parts.set(id, part);
        }
    }
    return result;
}

/** Returns actual native room/door/flag fields, without generating geometry,
 * allocating entities, aging an inactive level or selecting a symbol set. */
export function projectLevelStructure(state, levelId, registry, entities) {
    const record = state.levels.get(levelId);
    check(record, levelId, 'missing level document');
    const f = record.flags;
    const level = {
        flags: { nfountains: f.fountainCount, nsinks: f.sinkCount, temperature: f.temperature,
            stasis_until: integer(f.stasisUntilMove, `${levelId}.flags.stasisUntilMove`),
            ...Object.fromEntries(Object.entries(flags).map(([wire, native]) => [native, f[wire]])) },
        doors: record.doors.map(([x, y]) => ({ x, y })), doorindex: record.doors.length,
        rooms: [], subrooms: [],
    };
    const rooms = new Map();
    for (const id of record.roomOrder) {
        const room = record.rooms[id], b = room.bounds;
        const native = { lx: b.lowX, hx: b.highX, ly: b.lowY, hy: b.highY,
            rtype: typeIndex(registry, 'roomType', room.type),
            orig_rtype: typeIndex(registry, 'roomType', room.originalType), rlit: Number(room.lit),
            needfill: room.needsFilling ? (room.fillingMode === 'level flags only' ? 2 : 1) : 0,
            needjoining: room.needsJoining, fdoor: room.firstDoorIndex, doorct: room.doorCount,
            irregular: room.irregular, roomnoidx: room.roomNumberIndex,
            nsubrooms: room.subrooms.length, sbrooms: [], resident: null };
        rooms.set(id, native);
        const slot = Number(id.split(':')[1]);
        // Room identity is its native slot. roomnoidx is a separate saved
        // field and may retain an earlier value after native room sorting.
        const list = slot < 41 ? level.rooms : level.subrooms;
        check(slot === list.length + (slot < 41 ? 0 : 41), id, 'room order does not follow native slots');
        list.push(native);
    }
    for (const [id, native] of rooms) {
        const room = record.rooms[id];
        native.sbrooms = room.subrooms.map(child => {
            check(rooms.has(child), child, 'missing subroom'); return rooms.get(child);
        });
        if (room.resident) {
            const node = state.entities.resolve(room.resident, levelId, 'monsters');
            native.resident = entities.monsters.get(node.id);
            check(native.resident, id, 'missing native room resident');
        }
    }
    level.nroom = level.rooms.length; level.nsubroom = level.subrooms.length;
    level.rooms.push({ hx: -1 }); // mkroom.c room-array terminator
    return level;
}

/** Captures current native fields. No old wire room IDs or flags are cached. */
export function captureLevelStructure(level, registry, entities) {
    const f = level.flags;
    const record = { flags: { fountainCount: f.nfountains, sinkCount: f.nsinks,
        temperature: f.temperature, stasisUntilMove: String(integer(f.stasis_until ?? 0, 'level.stasis_until')),
        ...Object.fromEntries(Object.entries(flags).map(([wire, native]) => [wire, !!f[native]])) },
        doors: level.doors.slice(0, level.doorindex).map(d => [d.x, d.y]), rooms: {}, roomOrder: [] };
    const ids = new Map();
    for (const [i, room] of level.rooms.slice(0, level.nroom).entries()) ids.set(room, `room:${i}`);
    for (const [i, room] of (level.subrooms || []).entries()) ids.set(room, `room:${i + 41}`);
    for (const [room, id] of ids) {
        check(room.needfill >= 0 && room.needfill <= 2, id, 'unknown native room filling mode');
        const resident = room.resident ? { $ref: `#/entities/monsters/${nativeId(room.resident, 'monsters', entities.monsters)}` } : null;
        record.roomOrder.push(id);
        record.rooms[id] = { id, bounds: { lowX: room.lx, highX: room.hx, lowY: room.ly, highY: room.hy },
            type: typeKey(registry, 'roomType', room.rtype), originalType: typeKey(registry, 'roomType', room.orig_rtype),
            lit: !!room.rlit, needsFilling: room.needfill !== 0, needsJoining: !!room.needjoining,
            firstDoorIndex: room.fdoor, doorCount: room.doorct, irregular: !!room.irregular,
            roomNumberIndex: room.roomnoidx,
            subrooms: (room.sbrooms || []).map(child => {
                check(ids.has(child), id, 'subroom is outside native room arrays'); return ids.get(child);
            }), resident,
            ...(room.needfill === 2 ? { fillingMode: 'level flags only' } : {}) };
    }
    return record;
}

const placement = { free: 0, floor: 1, contained: 2, 'hero-inventory': 3,
    'monster-inventory': 4, migrating: 5, buried: 6, 'shop-bill': 7, deleted: 9 };

/** Link only staged instances. Returned level fragments must be merged with
 * projected terrain, fields and remaining level owners before installation.
 * C fobj/fmon order and nexthere pile order have separate authorities. */
export function projectEntityOwnership(state, entities) {
    const { objects, monsters } = entities;
    const get = (map, id) => { check(map.has(id), id, 'native entity missing'); return map.get(id); };
    const objectList = ids => ids.map(id => get(objects, id));
    const monsterList = ids => ids.map(id => get(monsters, id));
    const resolve = (ref, part, kind) => ref === null ? null
        : get(entities[kind], state.entities.resolve(ref, part, kind).id);
    const levels = new Map([...state.levels].map(([id, level]) => [id, {
        objects: objectList(level.ordering.floorObjects), buriedobjs: objectList(level.ordering.buriedObjects),
        monsters: monsterList(level.ordering.monsters), objAt: new Map(), monAt: new Map(), _saved_billobjs: [],
    }]));
    const root = { invent: objectList(state.global.hero.inventory),
        migrating_objs: objectList(state.global.ordering.migratingObjects),
        migrating_mons: monsterList(state.global.ordering.migratingMonsters),
        mydogs: monsterList(state.global.ordering.followersInTransit), billobjs: [] };
    const steed = resolve(state.global.hero.riding.steed, 'global', 'monsters');
    for (const [part, document] of [['global', state.global], ...state.levels]) {
        for (const [id, record] of Object.entries(document.entities.objects)) {
            const obj = get(objects, id), p = record.placement;
            check(Object.hasOwn(placement, p.kind), id, 'unknown object placement');
            obj.where = placement[p.kind]; obj.cobj = objectList(record.contents);
            obj.ocontainer = p.kind === 'contained' ? resolve(p.container, part, 'objects') : null;
            obj.ocarry = p.kind === 'monster-inventory' ? resolve(p.monster, part, 'monsters') : null;
            obj.nexthere = null;
            if (record.position) [obj.ox, obj.oy] = record.position;
        }
        for (const [id, record] of Object.entries(document.entities.monsters)) {
            const mon = get(monsters, id);
            mon.minvent = objectList(record.inventory); mon.mw = resolve(record.wielded, part, 'objects');
            [mon.mx, mon.my] = record.position || [0, 0];
            if (record.placement === 'floor' && mon !== steed) {
                const level = levels.get(part), square = `${mon.mx},${mon.my}`;
                check(level && !level.monAt.has(square), id, 'duplicate or ownerless monster occupancy');
                level.monAt.set(square, mon);
            }
        }
    }
    for (const [id, record] of state.levels) {
        const level = levels.get(id);
        // src/worm.c rest_worm()/place_wsegs(): retain the non-rendered head
        // helper as the tail chain's final node, without resetting its square.
        level.worms = { wheads: {}, wtails: {}, wgrowtime: {} };
        for (const wormId of record.ordering.worms) {
            const w = record.entities.worms[wormId];
            check(w, wormId, 'ordered worm record is absent');
            const mon = resolve(w.monster, id, 'monsters');
            const n = Number(wormId.slice(5)), segments = w.segments.map(([wx, wy]) => ({ wx, wy, nseg: null }));
            check(mon.wormno === n, wormId, 'worm number disagrees with monster');
            for (let i = 0; i < segments.length; i++) segments[i].nseg = segments[i + 1] || null;
            level.worms.wtails[n] = segments[0];
            level.worms.wheads[n] = segments.at(-1);
            level.worms.wgrowtime[n] = Number(w.nextGrowthMove);
            check(Number.isSafeInteger(level.worms.wgrowtime[n]), wormId, 'growth deadline loses native precision');
            const nativeMonster = state.entities.resolve(w.monster, id, 'monsters').record;
            if (nativeMonster.placement === 'floor') for (const segment of segments.slice(0, -1)) {
                const square = `${segment.wx},${segment.wy}`;
                check(!level.monAt.has(square), wormId, 'worm tail overlaps an occupied square');
                level.monAt.set(square, mon);
            }
        }
        for (const pile of record.ordering.piles) {
            const list = objectList(pile.objects);
            for (let i = 0; i < list.length; i++) list[i].nexthere = list[i + 1] || null;
            if (list.length) level.objAt.set(pile.at.join(','), list[0]);
        }
    }
    for (const id of state.global.ordering.billObjects) {
        const record = state.global.entities.objects[id];
        const shk = state.entities.resolve(record.placement.shopkeeper, 'global', 'monsters');
        const part = entities.parts.get(shk.id);
        check(levels.has(part) && shk.record.statuses.shopkeeper, id, 'bill owner is not a retained shopkeeper');
        (part === state.global.hero.level ? root.billobjs : levels.get(part)._saved_billobjs).push(get(objects, id));
    }
    return { root, levels };
}

/** Four current level-order fields, independent of the original document.
 * Other entity owners capture their own timers, lights, traps and worms. */
export function captureLevelOwnership(level, entities) {
    const objectId = o => nativeId(o, 'objects', entities.objects);
    const floorObjects = level.objects.map(objectId), found = new Set(), piles = [];
    for (const [square, head] of level.objAt) {
        const at = square.split(',').map(Number), objects = [];
        for (let o = head; o; o = o.nexthere) {
            const id = objectId(o);
            check(!found.has(id), id, 'pile cycle or duplicate object'); found.add(id);
            check(o.where === 1 && o.ox === at[0] && o.oy === at[1], id, 'pile placement mismatch');
            objects.push(id);
        }
        if (objects.length) piles.push({ at, objects });
    }
    check(new Set(floorObjects).size === floorObjects.length && found.size === floorObjects.length
        && floorObjects.every(id => found.has(id)), 'level.floorObjects', 'floor chain and piles disagree');
    piles.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0]);
    return { monsters: level.monsters.map(m => nativeId(m, 'monsters', entities.monsters)),
        floorObjects, buriedObjects: (level.buriedobjs || []).map(objectId), piles };
}
