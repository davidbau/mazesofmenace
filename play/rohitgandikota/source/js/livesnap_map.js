// FIELDS 8.2 and 9.8; include/rm.h:160-224. No terrain setter or redraw.
import { requireNative as check } from './livesnap_native.js';
import { projectRememberedGlyph, captureRememberedGlyph } from './livesnap_glyph.js';

const wallTypes = new Set(['VWALL', 'HWALL', 'TLCORNER', 'TRCORNER', 'BLCORNER',
    'BRCORNER', 'CROSSWALL', 'TUWALL', 'TDWALL', 'TLWALL', 'TRWALL', 'DBWALL']);
const nullFlags = ['wallMode', 'doorState', 'drawbridgeDirection', 'drawbridgeSubstrate',
    'ladderDirection', 'iceOrigin', 'altarAlignment'];
const booleanFlags = ['wallNonDiggable', 'wallNonPassable', 'doorTrapped', 'sinkLootedPudding',
    'sinkLootedDishwasher', 'sinkLootedRing', 'treeLooted', 'treeSwarmReleased', 'throneLooted',
    'fountainLooted', 'fountainWarned', 'graveEmpty', 'altarShrine', 'altarSanctum'];
const terrainDefaults = { terrain: 'stone', ...Object.fromEntries(nullFlags.map(k => [k, null])),
    ...Object.fromEntries(booleanFlags.map(k => [k, false])), terrainTransitionResidue: 0 };
const terrainColumns = Object.keys(terrainDefaults);
const columnDefaults = { ...terrainDefaults,
    orientation: null, fountainBlessed: false, graveDisturbed: false, digDownAllowed: false,
    arborealSecretDoor: false, lit: false, wasLit: false, seenDirections: 0,
    roomMembershipSearch: null, room: null, roomEdge: false };
const doorBits = { doorway: 0, broken: 1, open: 2, closed: 4, locked: 8 };
const directionBits = { north: 0, south: 1, east: 2, west: 3 };
const substrateBits = { moat: 0, lava: 4, ice: 8, floor: 16 };
const alignmentBits = { unaligned: 0, chaotic: 1, neutral: 2, lawful: 4 };
const reverse = (map, value, path) => {
    const key = Object.keys(map).find(k => map[k] === value);
    check(key !== undefined, path, 'native terrain flags have no semantic value'); return key;
};
const wall = t => wallTypes.has(t);
const oriented = t => wall(t) || ['SDOOR', 'DOOR', 'IRONBARS', 'DRAWBRIDGE_UP', 'DRAWBRIDGE_DOWN'].includes(t);
function alias(t) {
    if (wall(t) || ['STONE', 'IRONBARS'].includes(t)) return 'wall_info';
    if (t === 'DOOR' || t === 'SDOOR') return 'doormask';
    if (t.startsWith('DRAWBRIDGE_')) return 'drawbridgemask';
    if (['TREE', 'SINK', 'THRONE', 'FOUNTAIN'].includes(t)) return 'looted';
    return { ALTAR: 'altarmask', LADDER: 'ladder', STAIRS: 'ladder', ICE: 'icedpool', GRAVE: 'emptygrave' }[t] || 'flags';
}
function namedMask(t) {
    return wall(t) || ['SDOOR', 'DOOR', 'ALTAR', 'DRAWBRIDGE_UP', 'DRAWBRIDGE_DOWN'].includes(t) ? 31
        : ['STONE', 'IRONBARS', 'ICE'].includes(t) ? 24 : t === 'TREE' ? 27
        : t === 'SINK' ? 7 : ['FOUNTAIN', 'LADDER'].includes(t) ? 3
        : ['THRONE', 'GRAVE'].includes(t) ? 1 : 0;
}

// A single combined C word is returned as well as the currently active JS
// alias. Saved repair/corridor records use only typ and flags, not aliases.
export function projectTerrainFlags(r, tables) {
    const typ = tables.index('terrain', r.terrain), t = tables.lookup('terrain', r.terrain).cToken;
    let flags = r.terrainTransitionResidue ?? 0;
    check(!(flags & namedMask(t)), r.terrain, 'transition residue overlaps active terrain bits');
    if (wall(t) || t === 'SDOOR') flags |= r.wallMode;
    if (r.wallNonDiggable) flags |= 8;
    if (r.wallNonPassable) flags |= 16;
    if (r.doorState !== null && r.doorState !== undefined) flags |= doorBits[r.doorState];
    if (r.doorTrapped) flags |= 16;
    if (t.startsWith('DRAWBRIDGE_')) flags |= directionBits[r.drawbridgeDirection] | substrateBits[r.drawbridgeSubstrate];
    if (r.sinkLootedPudding || r.treeLooted || r.throneLooted || r.fountainLooted || r.graveEmpty) flags |= 1;
    if (r.sinkLootedDishwasher || r.treeSwarmReleased || r.fountainWarned) flags |= 2;
    if (r.sinkLootedRing) flags |= 4;
    if (r.ladderDirection) flags |= r.ladderDirection === 'up' ? 1 : 2;
    if (r.iceOrigin) flags |= r.iceOrigin === 'pool' ? 8 : 16;
    if (t === 'ALTAR') flags |= alignmentBits[r.altarAlignment] | (r.altarShrine ? 8 : 0) | (r.altarSanctum ? 16 : 0);
    return { typ, flags, doormask: flags, wall_info: flags, drawbridgemask: flags,
        looted: flags, altarmask: flags, ladder: flags, icedpool: flags, emptygrave: flags };
}

export function captureTerrainFlags(loc, tables, savedWord = false) {
    const terrain = tables.key('terrain', loc.typ), t = tables.lookup('terrain', terrain).cToken;
    let bits = Number((savedWord ? loc.flags : loc[alias(t)]) ?? loc.flags ?? 0);
    // These terrains have two active JS aliases for disjoint portions of
    // C's one word: wall angle versus lock, and tree loot versus dig flags.
    if (!savedWord && t === 'SDOOR') bits = (bits & 24) | ((loc.wall_info ?? bits) & 7);
    if (!savedWord && t === 'TREE') bits = (bits & 7) | ((loc.wall_info ?? bits) & 24);
    check(Number.isInteger(bits) && bits >= 0 && bits <= 31, 'terrain.flags', 'native terrain word exceeds five bits');
    const r = { ...terrainDefaults, terrain, terrainTransitionResidue: bits & ~namedMask(t) };
    if (wall(t) || t === 'SDOOR') {
        r.wallMode = bits & 7; check(r.wallMode <= 6, 'wallMode', 'native wall mode is outside the format');
    }
    if (wall(t) || ['STONE', 'IRONBARS', 'TREE'].includes(t)) {
        r.wallNonDiggable = !!(bits & 8); r.wallNonPassable = !!(bits & 16);
    }
    if (t === 'DOOR') r.doorState = reverse(doorBits, bits & 15, 'doorState');
    if (t === 'SDOOR') r.doorState = bits & 8 ? 'locked' : null;
    if (t === 'DOOR' || t === 'SDOOR') r.doorTrapped = !!(bits & 16);
    if (t.startsWith('DRAWBRIDGE_')) {
        r.drawbridgeDirection = reverse(directionBits, bits & 3, 'drawbridgeDirection');
        r.drawbridgeSubstrate = reverse(substrateBits, bits & 28, 'drawbridgeSubstrate');
    }
    if (t === 'SINK') { r.sinkLootedPudding = !!(bits & 1); r.sinkLootedDishwasher = !!(bits & 2); r.sinkLootedRing = !!(bits & 4); }
    if (t === 'TREE') { r.treeLooted = !!(bits & 1); r.treeSwarmReleased = !!(bits & 2); }
    if (t === 'THRONE') r.throneLooted = !!(bits & 1);
    if (t === 'FOUNTAIN') { r.fountainLooted = !!(bits & 1); r.fountainWarned = !!(bits & 2); }
    if (t === 'LADDER') r.ladderDirection = reverse({ up: 1, down: 2 }, bits & 3, 'ladderDirection');
    if (t === 'ICE') r.iceOrigin = bits & 24 ? reverse({ pool: 8, moat: 16 }, bits & 24, 'iceOrigin') : null;
    if (t === 'GRAVE') r.graveEmpty = !!(bits & 1);
    if (t === 'ALTAR') {
        r.altarAlignment = reverse(alignmentBits, bits & 7, 'altarAlignment');
        r.altarShrine = !!(bits & 8); r.altarSanctum = !!(bits & 16);
    }
    return r;
}

export function projectLevelMap(record, level, tables, symbols) {
    const { width, height, columns: c, memory: m } = record;
    check(width === 80 && height === 21, 'map', 'native map dimensions differ');
    const columns = Object.entries(c), r = { ...columnDefaults };
    const decomposed = [['background', 'unexplored'], ['object', null], ['objectColor', null], ['trap', null], ['invisibleMonster', false]];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        for (const [key, values] of columns) r[key] = values[i];
        const loc = level.at(x, y), t = tables.lookup('terrain', r.terrain).cToken;
        const terrain = projectTerrainFlags(r, tables);
        const roomno = r.room ? Number(r.room.slice(5)) + 3 : r.roomMembershipSearch === 'diagonal neighbors' ? 1
            : r.roomMembershipSearch === 'all neighbors' ? 2 : 0;
        const lastseentyp = tables.index('terrain', m.lastSeenTerrain?.[i] ?? 'stone');
        const remembered_glyph = projectRememberedGlyph(m.rememberedGlyph?.[i] ?? { kind: 'unexplored' }, tables, symbols);
        // Finish projection before writing this cell, including all glyph checks.
        loc.typ = terrain.typ;
        loc.flags = terrain.flags;
        loc.doormask = terrain.doormask;
        loc.wall_info = terrain.wall_info;
        loc.drawbridgemask = terrain.drawbridgemask;
        loc.looted = terrain.looted;
        loc.altarmask = terrain.altarmask;
        loc.ladder = terrain.ladder;
        loc.icedpool = terrain.icedpool;
        loc.emptygrave = terrain.emptygrave;
        loc.horizontal = t === 'FOUNTAIN' ? r.fountainBlessed : t === 'GRAVE' ? r.graveDisturbed : r.orientation === 'horizontal';
        loc.candig = t === 'SDOOR' ? r.arborealSecretDoor : r.digDownAllowed;
        loc.lit = r.lit; loc.waslit = r.wasLit; loc.seenv = r.seenDirections; loc.edge = r.roomEdge;
        loc.roomno = roomno;
        loc.lastseentyp = lastseentyp;
        loc.remembered_glyph = remembered_glyph;
        if (t === 'FOUNTAIN') loc.blessedftn = Number(r.fountainBlessed);
        if (t === 'GRAVE') loc.disturbed = Number(r.graveDisturbed);
        if (t === 'SDOOR') loc.arboreal_sdoor = Number(r.arborealSecretDoor);
        for (const [k, neutral] of decomposed)
            if ((m[k]?.[i] ?? neutral) !== neutral)
                check(false, `map.memory.${k}[${i}]`, 'decomposed memory has no native owner');
    }
    return level;
}

export function captureLevelMap(level, tables, wallSet) {
    const columns = Object.fromEntries(Object.keys(columnDefaults).map(k => [k, []]));
    const memory = { rememberedGlyph: [], lastSeenTerrain: [], background: [], object: [], objectColor: [], trap: [], invisibleMonster: [] };
    for (let y = 0; y < 21; y++) for (let x = 0; x < 80; x++) {
        const loc = level.at(x, y), flags = captureTerrainFlags(loc, tables);
        const t = tables.lookup('terrain', flags.terrain).cToken, horizontal = t === 'FOUNTAIN'
            ? loc.blessedftn ?? loc.horizontal : t === 'GRAVE' ? loc.disturbed ?? loc.horizontal : loc.horizontal;
        for (const key of terrainColumns) columns[key].push(flags[key]);
        columns.orientation.push(['FOUNTAIN', 'GRAVE'].includes(t) ? null
            : horizontal ? 'horizontal' : oriented(t) ? 'vertical' : null);
        columns.fountainBlessed.push(t === 'FOUNTAIN' && !!horizontal);
        columns.graveDisturbed.push(t === 'GRAVE' && !!horizontal);
        columns.digDownAllowed.push(t !== 'SDOOR' && !!loc.candig);
        columns.arborealSecretDoor.push(t === 'SDOOR' && !!(loc.arboreal_sdoor ?? loc.candig));
        columns.lit.push(!!loc.lit); columns.wasLit.push(!!loc.waslit);
        columns.seenDirections.push(loc.seenv ?? 0);
        columns.roomMembershipSearch.push(loc.roomno === 1 ? 'diagonal neighbors' : loc.roomno === 2 ? 'all neighbors' : null);
        columns.room.push(loc.roomno >= 3 ? `room:${loc.roomno - 3}` : null);
        columns.roomEdge.push(!!loc.edge);
        memory.rememberedGlyph.push(captureRememberedGlyph(loc.remembered_glyph, tables, wallSet));
        memory.lastSeenTerrain.push(tables.key('terrain', loc.lastseentyp ?? 0));
        memory.background.push('unexplored'); memory.object.push(null); memory.objectColor.push(null);
        memory.trap.push(null); memory.invisibleMonster.push(false);
    }
    return { width: 80, height: 21, cellOrder: 'row-major-yx', columns, memory };
}
