// Terrain, glyphs, rooms, dungeon metadata and ordered level entities.
import * as C from './livesnap_codecs.js';
import { remembered_glyph_cell as remember, GLYPH_OBJ_OFF, WALL_NAMES } from './display.js';
import { bubbles_state } from './mkmaze.js';
import { cmap_to_glyph } from './region.js';
import { engr_text_prefix } from './mklev.js';

const masked = codec => ({ enc: v => codec.enc(v) ?? null, dec: w => w === null ? 0 : codec.dec(w) });
const boolBits = (...names) => names.map((name, i) => [name, 1 << i, C.bool]);
const WALL_BITS = [['wallNonDiggable', 8, C.bool], ['wallNonPassable', 16, C.bool]];
const WALL_FLAGS = [['wallMode', 7, C.same], ...WALL_BITS];
// A door's highest set state bit wins, so test them in descending order.
const doorState = C.firstFlag({ locked: 8, closed: 4, open: 2, broken: 1 }, 'doorway');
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
        // Only a non-null field claims its bits. Unknown values stay in the residue.
        const cell = { terrain: key, terrainTransitionResidue: flags & 31 };
        for (const [field, bits, codec] of rows) {
            cell[field] = codec.enc(flags & bits);
            if (cell[field] != null) cell.terrainTransitionResidue &= ~bits;
        }
        return cell;
    },
    dec: w => (TERRAIN_FLAGS[w.terrain] ?? []).reduce((flags, [field, bits, codec]) => {
        const value = codec.dec(w[field] ?? null);
        return flags | (value === true ? bits : value & bits);
    }, w.terrainTransitionResidue ?? 0),
};
/** TerrainFlagState (9.8): a terrain and its five flag bits set aside in two fields of the owner, to be put back later. */
export function savedTerrain(typ) {
    return {
        enc: owner => Object.fromEntries(Object.entries(terrainFlags.enc(owner[typ], owner.flags))
            .filter(([, value]) => value !== null && value !== false)),
        dec: (w, ctx, owner) => { owner[typ] = C.terrain.dec(w.terrain); owner.flags = terrainFlags.dec(w); },
    };
}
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
    dec: (w, ctx, loc) => Object.assign(loc, {
        typ: C.terrain.dec(w.terrain), flags: terrainFlags.dec(w),
        horizontal: w.orientation === 'horizontal' || !!w.fountainBlessed || !!w.graveDisturbed,
        candig: !!w.digDownAllowed || !!w.arborealSecretDoor,
        lit: !!w.lit, waslit: !!w.wasLit, seenv: w.seenDirections ?? 0,
        roomno: w.room ? Number(w.room.slice(5)) + 3 : neighborSearch.dec(w.roomMembershipSearch ?? null),
        edge: !!w.roomEdge,
    }),
};

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = C.terrain.dec('corridor'), S_ENGROOM = 21, S_ENGRCORR = 24;
const S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
const trapKey = C.enumOf('trap');
/**
 * display.h altar_colors: the port remembers an altar glyph by its colour, red for an unaligned altar, bright
 * magenta for a high altar (written null) and one gray for the three alignments, which the square itself tells apart.
 */
const CLR_RED = 1, CLR_GRAY = 7, CLR_BRIGHT_MAGENTA = 13, AM_MASK = 7;
const altarGlyphAlignment = (desc, loc) => desc.color === CLR_RED ? 'unaligned' : desc.color === CLR_BRIGHT_MAGENTA ? null : C.alignMask.enc(desc.altarAlign ?? (loc?.flags & AM_MASK));
const STATUE = C.objectKey.dec('statue'), CORPSE = C.objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
// Preserve supplied generic arms and explicit module identities. Newly
// drawn module objects still use their prototype's glyph (§4.1.1, API §2).
const objectDetail = g => g.savedDetail ?? (g.otyp === STATUE && g.corpsenm != null ? { kind: 'statue', species: C.monsterKey.enc(g.corpsenm), gender: sex(g.female) }
    : g.otyp === CORPSE && g.corpsenm != null ? { kind: 'corpse', species: C.monsterKey.enc(g.corpsenm) }
    : g.otyp > 0 && g.otyp < FIRST_OBJECT - 1 ? { kind: 'object class', objectClass: C.objectType(g.otyp).class }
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
                wallSet: WALL_NAMES[cmap] ? desc.wallSet ?? ctx.wallSet : null,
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
            if (cmap === S_ENGROOM || cmap === S_ENGRCORR) return remember({ cls: 'engr', bwengr: cmap === S_ENGRCORR });
            return remember({ cls: 'cmap', cmap, ...w.wallSet && { wallSymbol: WALL_NAMES[cmap], wallSet: w.wallSet },
                ...cmap === S_ALTAR && { color: w.altarAlignment === 'unaligned' ? CLR_RED : w.altarAlignment ? CLR_GRAY : CLR_BRIGHT_MAGENTA,
                    ...w.altarAlignment && { altarAlign: C.alignMask.dec(w.altarAlignment) } } });
        }
        case 'trap': return remember({ cls: 'trap', ttyp: trapKey.dec(w.trap) });
        case 'object': {
            const { detail } = w, modObj = detail.object && C.moduleObjectTypeByKey(detail.object);
            const otyp = modObj ? modObj.like : detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? C.enums.object.find(e => e.class === detail.objectClass && e.cIndex > 0 && e.cIndex < FIRST_OBJECT).cIndex
                : C.objectSlot.dec(detail.object ?? detail.appearance);
            return remember({ cls: 'obj', otyp, objpile: w.pileTop, female: detail.gender === 'female',
                ...(modObj || (otyp > 0 && otyp < FIRST_OBJECT)) && { savedDetail: { ...detail } },
                ...(otyp === STATUE || otyp === CORPSE) && detail.kind === 'object' && { glyph: GLYPH_OBJ_OFF + otyp },
                ...modObj && { mod_id: modObj.id }, ...detail.species && { corpsenm: C.monsterKey.dec(detail.species) } });
        }
        case 'monster': return { cls: 'mon', pm: C.monsterKey.dec(w.species), female: w.gender === 'female', kind: w.presentation };
        case 'invisible monster': return remember({ cls: 'invis' });
        case 'warning': return { cls: 'warning', level: w.level };
        case 'nothing': return { cls: 'cmap', nothing: true, ch: ' ', color: 8, decgfx: false };
        default: return undefined;
        }
    },
};
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnDescriptor = (desc, ctx) => {
    // Remembered monsters/warnings can reach the tty without their identity fields.
    // Recover the whole descriptor, including monster gender and presentation.
    if ((desc?.cls === 'mon' && desc.pm == null || desc?.cls === 'warning' && desc.level == null)
        && ctx.loc?.remembered_glyph?.cls === desc.cls) desc = ctx.loc.remembered_glyph;
    return desc?.cls === 'swallow'
        ? { kind: 'swallow', species: C.monsterKey.enc(desc.pm), symbol: C.mapSymbol.enc(desc.swallowSymbol) } : glyph.enc(desc, ctx);
};

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
// Stored levels keep `stasis_until` relative to `omoves` (save.c:570): `exportLevelEntitiesAndOrdering()` adds `view.omoves`,
// and `importPortableSave()` subtracts `stored.omoves` back on stored levels.
export const LEVEL_FLAGS = C.mapped('levelFlags', {
    fountainCount: 'nfountains', sinkCount: 'nsinks', stasisUntilMove: 'stasis_until',
    noTeleport: 'noteleport', hardFloor: 'hardfloor', noMagicMapping: 'nommap', shortSightedMonsters: 'shortsighted',
    maze: 'is_maze_lev', cavernous: 'is_cavernous_lev', corridorMaze: 'corrmaze',
    randomMonsterGeneration: 'rndmongen', deathDrops: 'deathdrops', noAutoSearch: 'noautosearch',
}, { booleans: C.bool, ...C.snake });
const rectangle = (prefix = '') => C.record(C.mapped('rectangle', {
    lowX: 'lx', highX: 'hx', lowY: 'ly', highY: 'hy',
}, { prefix }));
const rect = rectangle();
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
const arrivalRectangles = C.record([['area', '', rect], ['exclusionArea', '', rectangle('n')]]);
// FIELDS 3.5: null means no arrival restriction. Keep an empty runtime area
// (coordinate tests remain false) distinct from an explicit all-zero rectangle.
const arrivalDestination = {
    enc: (v, ctx) => v && v.lx === undefined ? null : arrivalRectangles.enc(v, ctx),
    dec: (w, ctx) => w === null ? {} : arrivalRectangles.dec(w, ctx),
};
export const arrivalAreas = C.record([
    ['upDestination', 'updest', arrivalDestination],
    ['downDestination', 'dndest', arrivalDestination],
]);
export const ROOM = C.mapped('room', {
    id: null, bounds: rect, type: 'rtype', originalType: 'orig_rtype', lit: 'rlit',
    // mkroom.h needfill: FILL_NONE 0, FILL_NORMAL 1, FILL_LVFLAGS 2
    needsFilling: 'needfill',
    fillingMode: ['needfill', { enc: v => v === 2 ? 'level flags only' : undefined, dec: (w, ctx, room) => w ? 2 : Number(room.needfill) }],
    needsJoining: ['needjoining', C.bool], firstDoorIndex: 'fdoor', doorCount: 'doorct', irregular: ['irregular', C.bool],
    roomNumberIndex: { enc: room => room.madeAs ?? room.roomnoidx, dec: (w, ctx, room) => { room.madeAs = w; } },
    subrooms: ['sbrooms', C.listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (w, ctx) => ctx.room(w) })],
}, C.direct);
// This chain can survive terrain replacement. Store only the local position
// and the destination level, independent of the map's terrain and flags.
export const stairs = C.linked(C.record(C.mapped('stairway', {
    id: C.coordId('stair', 'sx', 'sy'), position: C.coord('sx', 'sy'),
    ladder: 'isladder', destinationLevel: 'tolev', traversedByHero: 'u_traversed',
}, C.direct), () => ({ tolev: {} })));
export const HERO_TRACK = C.mapped('heroTrack', {
    capacity: 'utrack.length', count: 'utcnt', nextIndex: 'utpnt', slots: ['utrack', C.listOf(C.point)],
});

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonFlags = { booleans: C.bool, auto: wire => `flags.${C.snakeCase(wire)}` };
const dungeonKey = { enc: C.dungeonName, dec: (w, ctx) => ctx.game.dungeons.findIndex((_, dnum) => C.dungeonName(dnum) === w) };
export const DUNGEON = C.mapped('dungeonRecord', {
    displayName: C.derived((dungeon, ctx) => C.dungeonName(ctx.game.dungeons.indexOf(dungeon))),
    prototype: ['proto', C.text], bonesKey: ['boneid', C.charCode], fillLevel: ['fill_lvl', C.text], themedRooms: ['themerms', C.text],
    themedRoomsAlignmentOrder: null, entryLevelNumber: 'entry_lev', reachedLevelNumber: 'dunlev_ureached',
    levelCount: 'num_dunlevs', ledgerStart: 'ledger_start', depthStart: 'depth_start', alignment: ['flags.align', C.alignMask],
}, dungeonFlags);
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
    key: ['proto', C.text], level: 'dlevel', bonesKey: ['boneid', C.charCode], variantCount: 'rndlevs',
    alignment: ['flags.align', C.alignMask], flags: ['', {}, dungeonFlags],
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
}, { auto: key => key.toLowerCase() });
/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
export const cemetery = C.linked(C.record(C.mapped('cemeteryEntry', {
    who: 'who', deathReason: 'how', deathDatetime: ['when', C.text], position: C.coord('frpx', 'frpy'), known: 'bonesknown',
}, C.bool)));
export const shopDamage = C.linked(C.record(C.mapped('shopDamage', {
    createdMove: 'when', repairCost: 'cost', position: 'place', originalTerrain: savedTerrain('typ'),
})));
export const LEVEL_MEMORY = C.mapped('levelMemory', {
    level: 'lev',
    features: ['feat', {
        fountains: 'nfount', sinks: 'nsink', altars: 'naltar', thrones: 'nthrone', graves: 'ngrave',
        trees: 'ntree', shops: 'nshop', temples: 'ntemple',
        altarAlignment: ['msalign', C.orNull(C.choice([null, 'chaotic', 'neutral', 'lawful']), 0)],
        shopType: ['shoptype', C.orNull(shopType, 0)],
    }, C.direct],
    flags: ['flags', C.record(LEVEL_MEMORY_FLAGS)],
    customName: 'custom', knownBranch: ['br.id', C.orNull(C.prefixed('branch'))],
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
    enc: q => q?.[`oc_${side}_minseen`] <= q?.[`oc_${side}_maxseen`] ? String(q[`oc_${side}_${end}seen`]) : null,
    dec: (w, ctx, row, q) => (w === null ? q : { ...UNQUOTED, ...q, [`oc_${side}_${end}seen`]: BigInt(w) }),
}];
export const OBJECT_KNOWLEDGE = C.mapped('objectTypeKnowledge', {
    nameKnown: '_oc_name_known', encountered: '_oc_encountered', userName: '_oc_uname',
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
}, { booleans: C.bool, ...C.snake });
export const ARTIFACT = C.mapped('artifactState', { viaDip: 'viadip', levelDefined: 'lvldef', randomlyGenerated: 'rndm' }, C.direct);
const G_EXTINCT = 1, G_GENOD = 2;
export const MONSTER_VITALITY = C.mapped('monsterVitality', {
    genocided: ['mvflags', C.maskBit(G_GENOD)], extinct: ['mvflags', C.maskBit(G_EXTINCT)],
}, C.snake);
export const KILLER = C.mapped('immediateKiller', {}, C.direct);
export const delayedKillers = C.linked(C.record([['property', 'id', C.enumOf('property')], ...KILLER]));

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
export const fruits = C.linked(C.record([
    ['id', 'fid', C.prefixed('fruit')], ['name', 'fname', C.nativeText],
]), 'nextf');
const DIRECTIONS = C.enums.objectDirection.map(entry => entry.key);
export const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
export const objectDirection = { enc: (dir, zaps) => zaps ? ZAP_DIRECTIONS[dir] : dir ? DIRECTIONS[dir + 4] : 'none' };

// Trap fields depend on type. Only emit the matching fields and leave
// the shell's initial values in place when a field is absent.
const typed = (types, path, codec) => [path, {
    enc: (value, ctx, trap) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(value, ctx) : undefined,
    dec: (w, ctx, trap) => w === undefined ? undefined : codec.dec(w, ctx, trap),
}];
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
    destinationPosition: typed(['teleportation trap'], '', {
        enc: trap => { const d = trap.teledest?.x >= 0 ? trap.teledest : trap.launch; return d?.x >= 0 ? C.point.enc(d) : undefined; },
        dec: (w, ctx, trap) => { trap.launch = trap.teledest = C.point.dec(w); },
    }),
    launchPosition: typed(['rolling boulder trap'], 'launch', C.point),
    secondaryLaunchPosition: typed(['rolling boulder trap'], 'launch2', C.point),
    adjacentPitMask: typed(PITS, 'conjoined', C.int),
    noteIndex: typed(['squeaky board'], 'tnote', C.int),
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
        // A prefix forces emission until level save re-exposes it. Only an
        // explicitly equal value needs a separate presence marker.
        engr[hidden + '_explicit'] = w !== undefined && !engr[hidden];
    },
});
export const ENGRAVING = C.mapped('engraving', {
    id: C.coordId('engraving', 'engr_x', 'engr_y'), position: C.coord('engr_x', 'engr_y'),
    type: ['engr_type', C.schemaChoice('engravingContext', 'type')], completionMove: 'engr_time',
    actualText: 'text', rememberedText: 'remembered', pristineText: 'pristine',
    guardsObjects: 'guardobjects', wipeproof: 'nowipeout', read: 'eread', revealed: 'erevealed',
    // Wiping hides leading blanks until level save. An explicitly supplied
    // recoverable value must survive even when it equals the visible text.
    recoverableText: recoverableText('text', 'off'), recoverableRememberedText: recoverableText('remembered', 'remembered_off'),
});
// Water and Air store the inclusive bounce limits. The ordinary 80 x 21
// map has outer x = 3..78, y = 1..20, so the wire uses x = 4..77, y = 2..19.
// Expand by one when restoring the runtime rectangle, including stored levels.
const decodeBubbles = ({ bounds, bubbles, order }) => ({
    xmin: bounds.lowX - 1, ymin: bounds.lowY - 1, xmax: bounds.highX + 1, ymax: bounds.highY + 1,
    records: order.map(id => bubbles[id]).map(b => ({ x: b.origin[0], y: b.origin[1], ...b.velocity, bm: [b.width, b.height, ...b.rows] })),
});
export const waterLevel = {
    enc: (water, saved = null) => {
        const { xmin, ymin, xmax, ymax, records, hero } = saved || bubbles_state();
        const id = i => `bubble:${i + 1}`;
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds: { lowX: xmin + 1, highX: xmax - 1, lowY: ymin + 1, highY: ymax - 1 },
            // bm is C's bitmap: width, height, then one row of bits per line
            bubbles: C.mapEntries(records, (b, i) => [id(i), { id: id(i), origin: [b.x, b.y], velocity: { dx: b.dx | 0, dy: b.dy | 0 },
                width: b.bm[0], height: b.bm[1], rows: b.bm.slice(2, 2 + b.bm[1]) }]),
            order: records.map((_, i) => id(i)), heroSteeringBubble: saved || hero < 0 ? null : id(hero),
        };
    },
    toSnapshot: decodeBubbles,
    dec: wire => bubbles_state(decodeBubbles(wire), wire.order.indexOf(wire.heroSteeringBubble)),
};

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const TIMER_OBJECT = 3;
export const TIMER = C.mapped('timer', {
    id: ['tid', C.prefixed('timer')], deadline: 'timeout', action: 'func_index',
    target: {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? C.objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.timerLevels.get(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (w, ctx, timer) => {
            const target = w.$ref && C.objectRef.dec(w, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: w.position[0] << 16 | w.position[1] };
        },
    },
}, C.direct);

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

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
const REGION = C.mapped('region', {
    id: null, kind: C.constant('gas cloud'),
    rectangles: ['rects', C.listOf(rect)],
    attachment: {
        enc: (r, ctx) => r.attach_2_u ? { kind: 'hero' }
            : r.attach_2_m ? { kind: 'monster', monster: C.monsterRef.enc(ctx.monsters.get(r.attach_2_m), ctx) } : { kind: 'none' },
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
const exclusion = C.mapped('exclusionZone', { type: 'zonetype', rectangle: rect });
export const exclusions = C.listOf(C.record(exclusion));
