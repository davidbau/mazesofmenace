// Terrain, glyphs, rooms, dungeon metadata and ordered level entities.
import * as C from './livesnap_codecs.js';
import { objectType } from './livesnap_objects.js';
import { remembered_glyph_cell, GLYPH_OBJ_OFF, displayed_glyph_descriptor } from './display.js';
import { savedTerrain } from './livesnap_monsters.js';
import { bubbles_state, bubbleBounceBounds } from './mkmaze.js';
import { cmap_to_glyph } from './region.js';
import { engr_text_prefix } from './mklev.js';

const masked = codec => ({ enc: v => codec.enc(v) ?? null, dec: w => w === null ? 0 : codec.dec(w) });
const boolBits = (...names) => names.map((name, i) => [name, 1 << i, C.bool]);
const WALL_BITS = [['wallNonDiggable', 8, C.bool], ['wallNonPassable', 16, C.bool]];
const WALL_FLAGS = [['wallMode', 7, C.same], ...WALL_BITS];
const D_BROKEN = 1, D_ISOPEN = 2, D_CLOSED = 4, D_LOCKED = 8;
/** A door's state is its highest set doormask bit. */
const doorState = {
    enc: mask => mask & D_LOCKED ? 'locked' : mask & D_CLOSED ? 'closed' : mask & D_ISOPEN ? 'open'
        : mask & D_BROKEN ? 'broken' : 'doorway',
    dec: w => ({ locked: D_LOCKED, closed: D_CLOSED, open: D_ISOPEN, broken: D_BROKEN })[w] ?? 0,
};
const maskEnum = (name, bits) => [name, bits, masked(C.enumOf(name))];
const TERRAIN_FLAGS = {
    'stone': WALL_BITS, 'iron bars': WALL_BITS,
    'tree': [...boolBits('treeLooted', 'treeSwarmReleased'), ...WALL_BITS],
    'secret door': [['wallMode', 7, C.same], ['doorState', 8, masked(C.choice(['locked'], [8]))], ['doorTrapped', 16, C.bool]],
    'door': [['doorState', 15, doorState], ['doorTrapped', 16, C.bool]],
    'drawbridge up': [maskEnum('drawbridgeDirection', 3), maskEnum('drawbridgeSubstrate', 0x1c)],
    'altar': [['altarAlignment', 7, masked(C.alignMask)], ['altarShrine', 8, C.bool], ['altarSanctum', 16, C.bool]],
    'sink': boolBits('sinkLootedPudding', 'sinkLootedDishwasher', 'sinkLootedRing'),
    'fountain': boolBits('fountainLooted', 'fountainWarned'),
    'ladder': [maskEnum('ladderDirection', 3)], 'ice': [maskEnum('iceOrigin', 0x18)],
    'throne': boolBits('throneLooted'), 'grave': boolBits('graveEmpty'),
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const { key } of C.enums.terrain) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
const terrainFlags = {
    enc: (typ, flags) => {
        const key = C.terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        const named = rows.reduce((mask, [, bits, codec]) => codec.enc(flags & bits) == null ? mask : mask | bits, 0);
        return {
            terrain: key, terrainTransitionResidue: flags & 31 & ~named,
            ...C.mapEntries(rows, ([field, bits, codec]) => [field, codec.enc(flags & bits)]),
        };
    },
    dec: w => (TERRAIN_FLAGS[w.terrain] ?? []).reduce((flags, [field, bits, codec]) => {
        const value = codec.dec(w[field] ?? null);
        return flags | (value === true ? bits : value & bits);
    }, w.terrainTransitionResidue ?? 0),
};
C.lazy.terrainFlags = terrainFlags;
// A set horizontal bit survives terrain replacement, even on a floor.
// Only structural terrain interprets a clear bit as vertical. Fountains
// and graves reuse the bit for unrelated flags.
function orientation(key, horizontal) {
    if (key === 'fountain' || key === 'grave') return null;
    if (horizontal) return 'horizontal';
    const structural = TERRAIN_FLAGS[key] === WALL_FLAGS || /door|bars|drawbridge/.test(key);
    return key in TERRAIN_FLAGS && structural ? 'vertical' : null;
}
const neighborSearch = masked(C.enumOf('roomMembershipSearch'));
export const mapCell = {
    enc: loc => {
        const cell = terrainFlags.enc(loc.typ, loc.flags | 0), key = cell.terrain;
        // roomno 1 and 2 select a neighbor search. Direct rooms start at 3.
        const room = loc.roomno >= 3 ? `room:${loc.roomno - 3}` : null;
        return {
            ...cell,
            orientation: orientation(key, loc.horizontal),
            fountainBlessed: key === 'fountain' && !!loc.horizontal, graveDisturbed: key === 'grave' && !!loc.horizontal,
            digDownAllowed: key !== 'secret door' && !!loc.candig, arborealSecretDoor: key === 'secret door' && !!loc.candig,
            lit: !!loc.lit, wasLit: !!loc.waslit, seenDirections: loc.seenv | 0,
            roomMembershipSearch: room ? null : neighborSearch.enc(loc.roomno | 0),
            room, roomEdge: !!loc.edge,
        };
    },
    terrainKey: typ => C.terrain.enc(typ), terrainCode: key => C.terrain.dec(key),
    dec: (w, ctx, loc) => Object.assign(loc, {
        typ: C.terrain.dec(w.terrain), flags: terrainFlags.dec(w),
        horizontal: w.orientation === 'horizontal' || !!w.fountainBlessed || !!w.graveDisturbed,
        candig: !!w.digDownAllowed || !!w.arborealSecretDoor,
        lit: !!w.lit, waslit: !!w.wasLit, seenv: w.seenDirections ?? 0,
        roomno: w.room ? Number(w.room.slice(5)) + 3 : neighborSearch.dec(w.roomMembershipSearch ?? null),
        edge: !!w.roomEdge,
    }),
};
/** MapColumns defaults, for cells and for leaving out constant columns. */
export const MAP_DEFAULTS = C.mapEntries(Object.entries(C.defs.mapColumns.properties), ([f, col]) => [f, col['x-livesnap-columnDefault']]);

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = C.terrain.dec('corridor'), S_ENGROOM = 21, S_ENGRCORR = 24;
const FIRST_WALL = 1, LAST_WALL = 11, S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
const trapKey = C.enumOf('trap');
/**
 * display.h altar_colors: the port remembers an altar glyph by its colour, red for an unaligned altar, bright
 * magenta for a high altar (written null) and one gray for the three alignments, which the square itself tells apart.
 */
const CLR_RED = 1, CLR_GRAY = 7, CLR_BRIGHT_MAGENTA = 13, AM_MASK = 7;
const altarGlyphAlignment = (desc, loc) => desc.color === CLR_RED ? 'unaligned' : desc.color === CLR_BRIGHT_MAGENTA ? null : C.alignMask.enc(desc.altarAlign ?? (loc?.flags & AM_MASK));
const STATUE = C.objectKey.dec('statue'), CORPSE = C.objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
// Both generic-object union arms are valid; preserve the imported arm for reload equality.
const objectDetail = g => g.savedDetail ?? (g.otyp === STATUE && g.corpsenm != null ? { kind: 'statue', species: C.monsterKey.enc(g.corpsenm), gender: sex(g.female) }
    : g.otyp === CORPSE ? { kind: 'corpse', species: C.monsterKey.enc(g.corpsenm) }
    : g.otyp > 0 && g.otyp < FIRST_OBJECT - 1 ? { kind: 'object class', objectClass: objectType(g).class }
    : C.objectKey.toKey.has(g.otyp) ? { kind: 'object', object: C.objectKey.enc(g.otyp) }
    : { kind: 'appearance', appearance: C.objectSlot.enc(g.otyp) });
// Module objects use their prototype's glyph. Their entity records
// retain module identity separately from the remembered appearance.
export const glyph = {
    enc: (desc, ctx) => {
        if (desc?.nothing) return { kind: 'nothing' };
        // a descriptor that names a map symbol and no class is terrain (display.js _remembered_glyph_cell)
        switch (desc?.cls ?? (Number.isInteger(desc?.cmap) ? 'cmap' : undefined)) {
        // The remembered engraving symbol can outlive the square's current terrain.
        case 'engr': return { kind: 'terrain', symbol: C.mapSymbol.enc((desc.bwengr ?? (ctx.loc?.typ === CORR)) ? S_ENGRCORR : S_ENGROOM) };
        case 'cmap': {
            const cmap = desc.cmap >= 0 ? desc.cmap : desc.wallSymbol ? WALL_NAMES.indexOf(desc.wallSymbol) : (ctx.loc?.typ === 25 ? 19 : 0);
            if (cmap >= FIRST_TRAP && cmap <= LAST_TRAP) return { kind: 'trap', trap: trapKey.enc(cmap - FIRST_TRAP + 1) };
            return {
                kind: 'terrain', symbol: C.mapSymbol.enc(cmap),
                wallSet: cmap >= FIRST_WALL && cmap <= LAST_WALL ? desc.wallSet ?? ctx.wallSet : null,
                altarAlignment: cmap === S_ALTAR ? altarGlyphAlignment(desc, ctx.loc) : null,
            };
        }
        case 'trap': return { kind: 'trap', trap: trapKey.enc(desc.ttyp) };
        case 'obj': return { kind: 'object', detail: objectDetail(desc), pileTop: !!desc.objpile };
        case 'mon': return { kind: 'monster', species: C.monsterKey.enc(desc.pm), gender: sex(desc.female), presentation: desc.kind ?? 'normal' };
        case 'invis': return { kind: 'invisible monster' };
        case 'warning': return { kind: 'warning', level: desc.level };
        case 'nothing': return { kind: 'nothing' };
        default: return { kind: 'unexplored' };
        }
    },
    /** The port descriptor; the display fills in its character and colour when it draws it. */
    dec: w => {
        switch (w.kind) {
        case 'terrain': {
            const cmap = C.mapSymbol.dec(w.symbol);
            if (cmap === S_ENGROOM || cmap === S_ENGRCORR) return remembered_glyph_cell({ cls: 'engr', bwengr: cmap === S_ENGRCORR });
            return remembered_glyph_cell({ cls: 'cmap', cmap, ...w.wallSet && { wallSymbol: WALL_NAMES[cmap], wallSet: w.wallSet },
                ...cmap === S_ALTAR && { color: w.altarAlignment === 'unaligned' ? CLR_RED : w.altarAlignment ? CLR_GRAY : CLR_BRIGHT_MAGENTA,
                    ...w.altarAlignment && { altarAlign: C.alignMask.dec(w.altarAlignment) } } });
        }
        case 'trap': return remembered_glyph_cell({ cls: 'trap', ttyp: trapKey.dec(w.trap) });
        case 'object': {
            const { detail } = w, modObj = detail.object && C.moduleObjectTypeByKey(detail.object);
            const otyp = modObj ? modObj.like : detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? C.enums.object.find(e => e.class === detail.objectClass && e.cIndex > 0 && e.cIndex < FIRST_OBJECT).cIndex
                : C.objectSlot.dec(detail.object ?? detail.appearance);
            return remembered_glyph_cell({ cls: 'obj', otyp, objpile: w.pileTop, female: detail.gender === 'female',
                ...otyp > 0 && otyp < FIRST_OBJECT && { savedDetail: { ...detail } },
                ...otyp === STATUE && detail.kind === 'object' && { glyph: GLYPH_OBJ_OFF + otyp },
                ...modObj && { mod_id: modObj.id }, ...detail.species && { corpsenm: C.monsterKey.dec(detail.species) } });
        }
        case 'monster': return { cls: 'mon', pm: C.monsterKey.dec(w.species), female: w.gender === 'female', kind: w.presentation };
        case 'invisible monster': return remembered_glyph_cell({ cls: 'invis' });
        case 'warning': return { cls: 'warning', level: w.level };
        case 'nothing': return { cls: 'cmap', nothing: true, ch: ' ', color: 8, decgfx: false };
        default: return undefined;
        }
    },
};
const WALL_NAMES = [, ...'vwall hwall tlcorn trcorn blcorn brcorn crwall tuwall tdwall tlwall trwall'.split(' ')];
C.lazy.glyph = glyph;
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnDescriptor = (desc, ctx) => {
    // Remembered monsters/warnings can reach the tty without their identity fields.
    // Recover the whole descriptor, including monster gender and presentation.
    if ((desc?.cls === 'mon' && desc.pm == null || desc?.cls === 'warning' && desc.level == null)
        && ctx.loc?.remembered_glyph?.cls === desc.cls) desc = ctx.loc.remembered_glyph;
    return desc?.cls === 'swallow'
        ? { kind: 'swallow', species: C.monsterKey.enc(desc.pm), symbol: C.mapSymbol.enc(desc.swallowSymbol) } : glyph.enc(desc, ctx);
};
export const drawnGlyph = (loc, ctx) => drawnDescriptor(displayed_glyph_descriptor(loc), ctx);

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
// Stored levels keep `stasis_until` relative to `omoves` (save.c:570): `exportLevelEntitiesAndOrdering()` adds `view.omoves`,
// and `importPortableSave()` subtracts `stored.omoves` back on stored levels.
export const LEVEL_FLAGS = C.mapped('levelFlags', {
    fountainCount: 'nfountains', sinkCount: 'nsinks', stasisUntilMove: 'stasis_until',
    noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap', shortSightedMonsters: 'shortsighted',
    maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', corridorMaze: 'corrmaze',
    randomMonsterGeneration: 'rndmongen', deathDrops: 'deathdrops', noAutoSearch: 'noautosearch',
}, { booleans: C.bool, auto: 'snake' });
const rectangle = (lx, hx, ly, hy, make = null) => C.record([['lowX', lx, C.int], ['highX', hx, C.int], ['lowY', ly, C.int], ['highY', hy, C.int]], make);
const rect = rectangle('lx', 'hx', 'ly', 'hy');
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
const arrivalRectangles = C.record([['area', '', rect], ['exclusionArea', '', rectangle('nlx', 'nhx', 'nly', 'nhy')]]);
// FIELDS 3.5: null means no arrival restriction. Keep an empty runtime area
// (coordinate tests remain false) distinct from an explicit all-zero rectangle.
export const arrivalDestination = {
    enc: (v, ctx) => v && v.lx === undefined ? null : arrivalRectangles.enc(v, ctx),
    dec: (w, ctx) => w === null ? {} : arrivalRectangles.dec(w, ctx),
};
export const ROOM = C.mapped('room', {
    id: null, bounds: rect, type: 'rtype', originalType: 'orig_rtype', lit: 'rlit',
    // mkroom.h needfill: FILL_NONE 0, FILL_NORMAL 1, FILL_LVFLAGS 2
    needsFilling: 'needfill',
    fillingMode: ['needfill', { enc: v => v === 2 ? 'level flags only' : undefined, dec: (w, ctx, room) => w ? 2 : Number(room.needfill) }],
    needsJoining: ['needjoining', C.bool], firstDoorIndex: 'fdoor', doorCount: 'doorct', irregular: ['irregular', C.bool],
    roomNumberIndex: { enc: room => room.madeAs ?? room.roomnoidx, dec: (w, ctx, room) => { room.madeAs = w; } },
    subrooms: ['sbrooms', C.listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (w, ctx) => ctx.room(w) })],
}, 'same');
// This chain can survive terrain replacement. Store only the local position
// and the destination level, independent of the map's terrain and flags.
export const STAIRWAY = C.mapped('stairway', {
    id: C.coordId('stair', 'sx', 'sy'), position: C.coord('sx', 'sy'),
    ladder: 'isladder', destinationLevel: 'tolev', traversedByHero: 'u_traversed',
}, 'same');
export const HERO_TRACK = C.mapped('heroTrack', {
    capacity: 'utrack.length', count: 'utcnt', nextIndex: 'utpnt', slots: 'utrack',
});

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonKey = { enc: C.dungeonName, dec: (w, ctx) => ctx.game.dungeons.findIndex((_, dnum) => C.dungeonName(dnum) === w) };
export const DUNGEON = C.mapped('dungeonRecord', {
    displayName: { enc: (dungeon, ctx) => C.dungeonName(ctx.game.dungeons.indexOf(dungeon)), dec: () => {} },
    prototype: 'proto', bonesKey: ['boneid', C.charCode], fillLevel: 'fill_lvl', themedRooms: 'themerms',
    themedRoomsAlignmentOrder: null, entryLevelNumber: 'entry_lev', reachedLevelNumber: 'dunlev_ureached',
    levelCount: 'num_dunlevs', ledgerStart: 'ledger_start', depthStart: 'depth_start', alignment: ['flags.align', C.alignMask],
}, { booleans: C.bool, auto: wire => `flags.${C.snakeCase(wire)}` });
/** A branch end that was never attached to a level has dlevel 0. */
const endpoint = {
    enc: lev => lev.dlevel ? { kind: 'level', level: C.levelId.enc(lev), position: null } : { kind: 'unplaced' },
    dec: w => C.levelId.dec(w.level ?? null),
};
/**
 * The Fort Ludios portal's near end floats until its level is made.
 * Section 11.1 tables (all decoded by `importDungeon()`): `DUNGEON` (`displayName` via `dungeonName`,
 * `proto`, `bonesKey` char<->code, `fillLevel`, `themedRooms`, entry/reached/count/ledgerStart/depthStart,
 * alignment, `flags.*` booleans), `BRANCH`, `SPECIAL_LEVEL`, `LEVEL_ANCHORS` (26 `*_level` via `levelId`),
 * and `DUNGEON_NUMBERS` (`*_dnum` via `dungeonKey`, `mainDungeon` `'The Dungeons of Doom'`).
 */
const floatingEndpoint = {
    enc: (branch, ctx) => branch.end1_floating ? { kind: 'unplaced' } : endpoint.enc(branch.end1, ctx),
    dec: (w, ctx, branch) => { branch.end1 = endpoint.dec(w); branch.end1_floating = w.kind === 'unplaced'; },
};
export const BRANCH = C.mapped('branchRecord', {
    id: ['id', C.prefixed('branch')], endpointA: floatingEndpoint, endpointB: ['end2', endpoint],
    type: 'type', endOrientation: ['end1_up', [1, 0]],
});
export const SPECIAL_LEVEL = C.mapped('specialLevelAssignment', {
    key: 'proto', level: 'dlevel', bonesKey: ['boneid', C.charCode], variantCount: 'rndlevs',
    alignment: ['flags.align', C.alignMask], flags: ['', {}, { booleans: C.bool, auto: wire => `flags.${C.snakeCase(wire)}` }],
});
/** The C variables that name special levels, by their levelAnchors field. */
const ANCHOR_NAMES = {
    castle: 'stronghold', questHome: 'qstart', questLocate: 'qlocate', questGoal: 'nemesis',
    minesEnd: 'mineend', sokobanEnd: 'sokoend', fakeWizardPortal: 'portal',
    wizardTower1: 'wiz1', wizardTower2: 'wiz2', wizardTower3: 'wiz3',
};
export const LEVEL_ANCHORS = Object.keys(C.defs.levelAnchors.properties)
    .map(wire => [wire, `${ANCHOR_NAMES[wire] ?? wire.replace(/Plane$|Level$/, '').toLowerCase()}_level`, C.levelId]);
export const DUNGEON_NUMBERS = [
    ['mainDungeon', '', C.constant('The Dungeons of Doom')],
    ...['mines', 'quest', 'sokoban', 'tutorial', 'tower'].map(name => [`${name}Dungeon`, `${name}_dnum`, dungeonKey]),
];

// ── 11.2 KnowledgeState ────────────────────────────────────────────────────
const roomType = C.enumOf('roomType');
const shopType = { enc: v => v === 13 ? 'untended' : roomType.enc(v), dec: w => w === 'untended' ? 13 : roomType.dec(w) };
export const LEVEL_MEMORY_FLAGS = C.mapped('levelMemoryFlags', {
    notReachable: 'unreachable', forgotten: 'forgot', sokobanSolved: 'sokosolved', castleTuneKnown: 'castletune',
    sanctum: 'msanctum', questSummons: 'quest_summons', vibratingSquare: 'vibrating_square',
}, 'lower');
/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
export const cemetery = C.linked(C.record(C.mapped('cemeteryEntry', {
    who: ['who', C.nativeText], deathReason: ['how', C.nativeText], deathDatetime: 'when', position: C.coord('frpx', 'frpy'), known: 'bonesknown',
}, C.bool), Object));
export const shopDamage = C.linked(C.record(C.mapped('shopDamage', {
    createdMove: 'when', repairCost: 'cost', position: 'place', originalTerrain: savedTerrain('typ', 'flags'),
}), Object));
export const LEVEL_MEMORY = C.mapped('levelMemory', {
    level: 'lev',
    features: ['feat', {
        fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone', graves: 'ngrave',
        trees: 'ntree', shops: 'nshop', temples: 'ntemple',
        altarAlignment: ['msalign', C.orNull(C.choice([null, 'chaotic', 'neutral', 'lawful']))],
        shopType: ['shoptype', C.orNull(shopType)],
    }, 'same'],
    flags: ['flags', C.record(LEVEL_MEMORY_FLAGS)],
    customName: ['custom', C.orAbsent(C.nativeText)], knownBranch: ['br.id', C.orAbsent(C.prefixed('branch'))],
    finalRestingPlaces: ['final_resting_place', cemetery],
    rooms: ['msrooms', {
        enc: rooms => Object.entries(rooms ?? {}).flatMap(([slot, room]) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: w => w.reduce((rooms, { room, seen, untended }) => { rooms[Number(room.slice(5))] = { seen, untended }; return rooms; }, []),
    }],
});
/** The prices quoted for a type so far (shk.js record_price_quote); never quoted is C's reversed pair, written null. */
const UNQUOTED = { oc_sell_minseen: Infinity, oc_sell_maxseen: 0, oc_buy_minseen: Infinity, oc_buy_maxseen: 0 };
const priceBound = (side, end) => ['_oc_price_seen', {
    enc: q => q?.[`oc_${side}_minseen`] <= q?.[`oc_${side}_maxseen`] ? C.int64.enc(q[`oc_${side}_${end}seen`]) : null,
    dec: (w, ctx, row, q) => (w === null ? q : { ...UNQUOTED, ...q, [`oc_${side}_${end}seen`]: Number(w) }),
}];
export const OBJECT_KNOWLEDGE = C.mapped('objectTypeKnowledge', {
    nameKnown: '_oc_name_known', encountered: '_oc_encountered', userName: ['_oc_uname', C.orAbsent(C.nativeText)],
    sellPriceMinimumSeen: priceBound('sell', 'min'), sellPriceMaximumSeen: priceBound('sell', 'max'),
    buyPriceMinimumSeen: priceBound('buy', 'min'), buyPriceMaximumSeen: priceBound('buy', 'max'),
});

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
export const QUEST = C.mapped('questState', {
    firstHomeReached: 'first_start', leaderAngry: 'pissed_off', questAssigned: 'got_quest',
    leaderKilled: 'killed_leader', firstLocateReached: 'first_locate', metIntermediary: 'met_intermed',
    finalQuestAssigned: 'got_final', nemesisKilled: 'killed_nemesis', fightingNemesis: 'in_battle',
    cheatingDetected: 'cheater', receivedThanks: 'got_thanks', leaderDead: 'leader_is_dead',
    readinessRejections: 'not_ready', goalVisits: 'made_goal',
    leaderGender: 'ldrgend', nemesisGender: 'nemgend', deityGender: 'godgend', leader: 'leader_m_id',
}, { booleans: C.bool, auto: 'snake' });
export const ARTIFACT = C.mapped('artifactState', { viaDip: 'viadip', levelDefined: 'lvldef', randomlyGenerated: 'rndm' }, 'same');
const G_EXTINCT = 1, G_GENOD = 2;
export const MONSTER_VITALITY = C.mapped('monsterVitality', {
    genocided: ['mvflags', C.maskBit(G_GENOD)], extinct: ['mvflags', C.maskBit(G_EXTINCT)],
}, 'snake');
export const KILLER = C.mapped('immediateKiller', { format: 'format', name: ['name', C.nativeText] });
export const DELAYED_KILLER = [['property', 'id', C.enumOf('property')], ...KILLER];

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
const DIRECTIONS = C.enums.objectDirection.map(entry => entry.key);
export const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
export const objectDirection = { enc: (dir, zaps) => zaps ? ZAP_DIRECTIONS[dir] : dir ? DIRECTIONS[dir + 4] : 'none' };

// Trap fields depend on type. Only emit the matching fields and leave
// the shell's initial values in place when a field is absent.
const typed = (types, codec) => ({
    enc: (trap, ctx) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(trap, ctx) : undefined,
    dec: (w, ctx, trap) => w === undefined ? undefined : codec.dec(w, ctx, trap, trap),
});
const DESTINATIONS = ['level teleporter', 'magic portal', 'trap door', 'hole'], PITS = ['pit', 'spiked pit'];
export const TRAP = C.mapped('trapRecord', {
    id: C.coordId('trap', 'tx', 'ty'), type: ['ttyp', trapKey], position: C.coord('tx', 'ty'),
    destinationLevel: {
        enc: trap => DESTINATIONS.includes(trapKey.enc(trap.ttyp)) && trap.dst?.dlevel > 0 ? C.levelId.enc(trap.dst) : null,
        dec: (w, ctx, trap) => { trap.dst = w ? C.levelId.dec(w) : { dnum: -1, dlevel: -1 }; },
    },
    seen: 'tseen', triggeredOnce: 'once', madeByHero: 'madeby_u',
    // Teleport traps use two native names for the same destination.
    // Preserve that alias so permutation shifts the endpoint only once.
    destinationPosition: typed(['teleportation trap'], {
        enc: trap => { const d = trap.teledest?.x >= 0 ? trap.teledest : trap.launch; return d?.x >= 0 ? C.point.enc(d) : undefined; },
        dec: (w, ctx, trap) => { trap.launch = trap.teledest = C.point.dec(w); },
    }),
    launchPosition: typed(['rolling boulder trap'], C.field('launch', C.point)),
    secondaryLaunchPosition: typed(['rolling boulder trap'], C.field('launch2', C.point)),
    adjacentPitMask: typed(PITS, C.field('conjoined', C.int)),
    noteIndex: typed(['squeaky board'], C.field('tnote', C.int)),
});
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
const recoverableText = (visibleSuffix, hidden) => ({
    enc: engr => engr[hidden] > 0 || engr[hidden + '_explicit'] ? C.nativeText.enc(engr_text_prefix(engr, hidden) + engr[visibleSuffix]) : undefined,
    dec: (w, ctx, engr) => {
        const saved = w === undefined ? '' : C.nativeText.dec(w);
        engr[hidden] = w === undefined ? 0 : saved.length - engr[visibleSuffix].length;
        engr[hidden + '_prefix'] = saved.slice(0, engr[hidden]);
        engr[hidden + '_explicit'] = w !== undefined;
    },
});
export const ENGRAVING = C.mapped('engraving', {
    id: C.coordId('engraving', 'engr_x', 'engr_y'), position: C.coord('engr_x', 'engr_y'),
    type: ['engr_type', C.schemaChoice('engravingContext', 'type')], completionMove: 'engr_time',
    actualText: ['text', C.nativeText], rememberedText: ['remembered', C.nativeText], pristineText: ['pristine', C.nativeText],
    guardsObjects: 'guardobjects', wipeproof: 'nowipeout', read: 'eread', revealed: 'erevealed',
    // Wiping hides leading blanks until level save. An explicitly supplied
    // recoverable value must survive even when it equals the visible text.
    recoverableText: recoverableText('text', 'off'), recoverableRememberedText: recoverableText('remembered', 'remembered_off'),
});
// Water and Air store the inclusive bounce limits. The ordinary 80 x 21
// map has outer x = 3..78, y = 1..20, so the wire uses x = 4..77, y = 2..19.
// Expand by one when restoring the runtime rectangle, including stored levels.
const decodeBubbles = ({ bounds, bubbles, order }) => ({
    bounds: [bounds.lowX - 1, bounds.lowY - 1, bounds.highX + 1, bounds.highY + 1],
    bubbles: order.map(id => bubbles[id]).map(b => ({ x: b.origin[0], y: b.origin[1], ...b.velocity, bm: [b.width, b.height, ...b.rows] })),
});
export const waterLevel = {
    enc: (water, saved = null) => {
        const { bounds, bubbles, hero } = saved
            ? { bounds: [saved.xmin, saved.ymin, saved.xmax, saved.ymax], bubbles: saved.records, hero: -1 }
            : bubbles_state(), id = i => `bubble:${i + 1}`;
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds: bubbleBounceBounds(bounds),
            // bm is C's bitmap: width, height, then one row of bits per line
            bubbles: C.mapEntries(bubbles, (b, i) => [id(i), { id: id(i), origin: [b.x, b.y], velocity: { dx: b.dx | 0, dy: b.dy | 0 },
                width: b.bm[0], height: b.bm[1], rows: b.bm.slice(2, 2 + b.bm[1]) }]),
            order: bubbles.map((_, i) => id(i)), heroSteeringBubble: hero < 0 ? null : id(hero),
        };
    },
    toSnapshot: wire => {
        const { bounds: [xmin, ymin, xmax, ymax], bubbles: records } = decodeBubbles(wire);
        return { xmin, ymin, xmax, ymax, records };
    },
    dec: wire => bubbles_state({ ...decodeBubbles(wire), hero: wire.order.indexOf(wire.heroSteeringBubble) }),
};

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const TIMER_OBJECT = 3;
export const TIMER = C.mapped('timer', {
    id: ['tid', C.prefixed('timer')], deadline: 'timeout', action: 'func_index',
    target: {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? C.objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.levelOfTimer(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (w, ctx, timer) => {
            const target = w.$ref && C.objectRef.dec(w, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: w.position[0] << 16 | w.position[1] };
        },
    },
}, 'same');

/**
 * 9.4 — the target's kind stands for LS_OBJECT / LS_MONSTER; the hero is monster 1.
 * `dec`: sets `type = isObject ? LS_OBJECT : LS_MONSTER`, `target = w.heroAttached ? ctx.game.youmonst :
 * (isObject ? objectRef : monsterRef).dec(w.target, ctx)`, mirroring `id: { a_obj: target, a_monst: target }`.
 */
const LS_OBJECT = 1, LS_MONSTER = 2;
export const lightSource = {
    enc: (light, ctx) => {
        const isObject = light.type === LS_OBJECT;
        const hero = light.type === LS_MONSTER && light.id.a_monst === ctx.game.youmonst;
        const target = isObject ? light.id.a_obj : light.id.a_monst;
        return {
            id: hero ? 'light:hero' : `light:${C.entityId(isObject ? 'object' : 'monster', target)}`,
            target: hero ? null : (isObject ? C.objectRef : C.monsterRef).enc(target, ctx),
            radius: light.range, heroAttached: hero,
        };
    },
    dec: (w, ctx) => {
        const isObject = w.target?.$ref.includes('/objects/');
        const target = w.heroAttached ? ctx.game.youmonst : (isObject ? C.objectRef : C.monsterRef).dec(w.target, ctx);
        return { type: isObject ? LS_OBJECT : LS_MONSTER, id: { a_obj: target, a_monst: target }, range: w.radius, flags: 0, x: 0, y: 0, next: null };
    },
};

/** 9.6 — a worm's segments from its tail to the helper segment under its head. */
export const wormSegments = C.linked({
    enc: seg => [seg.wx, seg.wy],
    dec: ([wx, wy]) => ({ wx, wy, nseg: null }),
}, 'nseg');

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
const rectObj = rectangle('lx', 'hx', 'ly', 'hy', Object);
const REGION = C.mapped('region', {
    id: null, kind: C.constant('gas cloud'),
    rectangles: ['rects', C.listOf(rectObj)],
    attachment: {
        enc: (r, ctx) => r.attach_2_u ? { kind: 'hero' }
            : r.attach_2_m ? { kind: 'monster', monster: C.monsterRef.enc(ctx.monsterById(r.attach_2_m), ctx) } : { kind: 'none' },
        dec: (w, ctx, r) => {
            r.attach_2_u = w.kind === 'hero';
            r.attach_2_m = w.monster ? Number(w.monster.$ref.split(':').pop()) : 0;
        },
    },
    enterMessage: ['enter_msg', C.orNull(C.nativeText, null)], leaveMessage: ['leave_msg', C.orNull(C.nativeText, null)],
    expirationMove: ['ttl', {
        enc: (ttl, ctx) => ttl === -1 ? null : C.int64.enc(ctx.lastActive + ttl),
        dec: (w, ctx) => w === null ? -1 : Number(w) - ctx.lastActive,
    }],
    heroInside: ['player_flags', C.maskBit(REG_HERO_INSIDE)],
    blamedOnHero: ['player_flags', C.maskBit(REG_NOT_HEROS, false)],
    // This roster can outlive its members. Only attachment uses a live reference.
    monstersInside: C.countedList('monsters', 'n_monst', C.prefixed('monster'), { setCount: true }),
    visible: 'visible',
    displaySymbol: {
        enc: r => r.arg.a_int > 0 ? 'poison cloud' : 'cloud',
        dec: (w, ctx, r) => { r.glyph = cmap_to_glyph(C.mapSymbol.dec(w)); },
    },
    damage: 'arg.a_int',
    monsterRosterCapacity: {
        enc: (r, ctx) => ctx.current ? r.max_monst : r.n_monst,
        dec: (w, ctx, r) => { r.max_monst = w ?? r.n_monst; },
    },
}, C.bool);
export const region = {
    enc: (reg, ctx) => C.encode(REGION, reg, ctx),
    dec: (w, ctx) => {
        // region.c callback table: a gas cloud has only inside_gas_cloud (0) and expire_gas_cloud (1)
        const reg = C.decode(REGION, { player_flags: 0, expire_f: 1, can_enter_f: -1, enter_f: -1, can_leave_f: -1, leave_f: -1, inside_f: 0 }, w, ctx);
        const bound = (pick, side) => pick(...reg.rects.map(r => r[side]));
        reg.bounding_box = { lx: bound(Math.min, 'lx'), ly: bound(Math.min, 'ly'), hx: bound(Math.max, 'hx'), hy: bound(Math.max, 'hy') };
        reg.nrects = reg.rects.length;
        return reg;
    },
};

// Keep each exclusion as one record. The level's chain already carries
// the partition and order produced by construction or permutation.
export const EXCLUSION_ZONE = C.mapped('exclusionZone', { type: 'zonetype', rectangle: rect });
