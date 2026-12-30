// Terrain, glyphs, rooms, dungeon metadata and ordered level entities.
import {
    idNum, alignMask, bool, choice, choicePairs, constant, coord, coordId, sliceToCountOnExport, decode, derived,
    encode, enums, fields, fieldsOf, highestPriorityFlag, flag, int, int64, levelId, linked, listOf, mapEntries,
    mapSymbol, maskBit, moduleObjectTypeByKey, monsterKey, monsterRef, nativeText, objectKey, objectRef, objectSlot,
    objectType, orNull, point, prefixed, record, recordOf, ROOMOFFSET, roomNumber, terrain, text, vocabulary,
} from './livesnap_codecs.js';
import { remembered_glyph_cell as remember, WALL_NAMES } from './display.js';
import { bubbles_state } from './mkmaze.js';
import { cmap_to_glyph } from './region.js';
import { engr_text_prefix } from './mklev.js';
import './const.js';

const unmappedAsNull = codec => ({
    enc: value => codec.enc(value) ?? null,
    dec: wire => wire === null ? 0 : codec.dec(wire),
});
const WALL_BITS = [['wallNonDiggable', 8, bool], ['wallNonPassable', 16, bool]];
const MAX_WALL_MODE = 6;
const wallMode = {
    enc: mode => mode <= MAX_WALL_MODE ? mode : null,
    dec: wire => wire ?? 0,
};
const WALL_FLAGS = [['wallMode', 7, wallMode], ...WALL_BITS];
// A door's highest set state bit wins, so test them in descending order.
const DOOR_STATE_MASK = 15;
const doorState = highestPriorityFlag({ locked: 8, closed: 4, open: 2, broken: 1 }, 'doorway');
const maskEnum = (name, bits) => [name, bits, unmappedAsNull(vocabulary[name])];
const ICE_ORIGIN_BITS = { pool: 8, moat: 16 };
const TERRAIN_FLAGS = {
    'stone': WALL_BITS,
    'iron bars': WALL_BITS,
    'tree': [['treeLooted', 1, bool], ['treeSwarmReleased', 2, bool], ...WALL_BITS],
    'secret door': [['wallMode', 7, wallMode], ['doorState', 8, unmappedAsNull(choicePairs([['locked', 8]]))], ['doorTrapped', 16, bool]],
    'door': [['doorState', DOOR_STATE_MASK, doorState], ['doorTrapped', 16, bool]],
    'drawbridge up': [maskEnum('drawbridgeDirection', 3), maskEnum('drawbridgeSubstrate', 28)],
    'altar': [['altarAlignment', 7, unmappedAsNull(alignMask)], ['altarShrine', 8, bool], ['altarSanctum', 16, bool]],
    'sink': [['sinkLootedPudding', 1, bool], ['sinkLootedDishwasher', 2, bool], ['sinkLootedRing', 4, bool]],
    'fountain': [['fountainLooted', 1, bool], ['fountainWarned', 2, bool]],
    'ladder': [maskEnum('ladderDirection', 3)],
    'ice': [maskEnum('iceOrigin', ICE_ORIGIN_BITS.pool | ICE_ORIGIN_BITS.moat)],
    'throne': [['throneLooted', 1, bool]],
    'grave': [['graveEmpty', 1, bool]],
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const key of vocabulary.terrain.keys) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
// A set horizontal bit survives terrain replacement, even on a floor.
// Only structural terrain interprets a clear bit as vertical. Fountains
// and graves reuse the bit for unrelated flags.
function orientation(key, horizontal) {
    if (key === 'fountain' || key === 'grave') return null;
    if (horizontal) return 'horizontal';
    const structural = TERRAIN_FLAGS[key] === WALL_FLAGS || /door|bars|drawbridge/.test(key);
    return key in TERRAIN_FLAGS && structural ? 'vertical' : null;
}
const neighborSearch = unmappedAsNull(vocabulary.roomMembershipSearch);
const TERRAIN_FLAG_MASK = 31;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
const terrainFlags = {
    enc: (typ, flags) => {
        const key = terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        const cell = { terrain: key, terrainTransitionResidue: 0 };
        let modeledBits = 0;
        for (const [field, bitMask, codec] of rows) {
            const exactMatch = codec.enc(flags & bitMask);
            cell[field] = exactMatch;
            if (exactMatch !== null && exactMatch !== undefined) modeledBits |= bitMask;
        }
        cell.terrainTransitionResidue = (flags & TERRAIN_FLAG_MASK) & ~modeledBits;
        return cell;
    },
    dec: wire => (TERRAIN_FLAGS[wire.terrain] ?? []).reduce((flags, [field, bits, codec]) => {
        const value = codec.dec(wire[field] ?? null);
        return flags | (value === true ? bits : value & bits);
    }, wire.terrainTransitionResidue ?? 0),
};
export const mapCell = {
    enc: loc => {
        const cell = terrainFlags.enc(loc.typ, loc.flags | 0), key = cell.terrain;
        // roomno 1 and 2 select a neighbor search. Direct rooms start at 3.
        const room = loc.roomno >= ROOMOFFSET
            ? roomNumber.enc(loc.roomno)
            : null;
        return {
            ...cell,
            orientation: orientation(key, loc.horizontal),
            fountainBlessed: key === 'fountain' && !!loc.horizontal,
            graveDisturbed: key === 'grave' && !!loc.horizontal,
            digDownAllowed: key !== 'secret door' && !!loc.candig,
            arborealSecretDoor: key === 'secret door' && !!loc.candig,
            lit: !!loc.lit, wasLit: !!loc.waslit, seenDirections: loc.seenv | 0,
            roomMembershipSearch: room
                ? null
                : neighborSearch.enc(loc.roomno | 0),
            room, roomEdge: !!loc.edge,
        };
    },
    dec: (wire, ctx, loc) => Object.assign(loc, {
        typ: terrain.dec(wire.terrain), flags: terrainFlags.dec(wire),
        horizontal: wire.orientation === 'horizontal' || !!wire.fountainBlessed || !!wire.graveDisturbed,
        candig: !!wire.digDownAllowed || !!wire.arborealSecretDoor,
        lit: !!wire.lit, waslit: !!wire.wasLit, seenv: wire.seenDirections ?? 0,
        roomno: wire.room
            ? roomNumber.dec(wire.room)
            : neighborSearch.dec(wire.roomMembershipSearch ?? null),
        edge: !!wire.roomEdge,
    }),
};
export const TERRAIN_DEFAULTS = {};

/** TerrainFlagState (9.8): a terrain and its five flag bits set aside in two fields of the owner, to be put back later. */
export function savedVaultCorridorTerrain(typ) {
    return {
        wireDefaults: TERRAIN_DEFAULTS,
        enc: owner => Object.fromEntries(Object.entries(terrainFlags.enc(owner[typ], owner.flags))
            .filter(([, value]) => value !== null && value !== false)),
        dec: (wire, ctx, owner) => {
            owner[typ] = terrain.dec(wire.terrain);
            owner.flags = terrainFlags.dec(wire);
        },
    };
}

// This chain can survive terrain replacement. Store only the local position
// and the destination level, independent of the map's terrain and flags.
export const stairwayChain = linked(record(fieldsOf(flag, {
    id: ["", coordId('stair', 'sx', 'sy')],
    position: ["", coord('sx', 'sy')],
    up: true,
    ladder: "isladder",
    destinationLevel: ["tolev", levelId],
    traversedByHero: "u_traversed",
}), () => ({ tolev: {} })));

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
// Stored levels keep `stasis_until` relative to `omoves` (save.c:570): `exportLevelEntitiesAndOrdering()` adds `view.omoves`,
// and `importPortableSave()` subtracts `stored.omoves` back on stored levels.
export const LEVEL_FLAGS = fieldsOf(bool, {
    fountainCount: ["nfountains", int],
    sinkCount: ["nsinks", int],
    temperature: int,
    stasisUntilMove: ["stasis_until", int64],
    hasShop: "has_shop",
    hasVault: "has_vault",
    hasZoo: "has_zoo",
    hasCourt: "has_court",
    hasMorgue: "has_morgue",
    hasBeehive: "has_beehive",
    hasBarracks: "has_barracks",
    hasTemple: "has_temple",
    hasSwamp: "has_swamp",
    noTeleport: "noteleport",
    hardFloor: "hardfloor",
    noMagicMapping: "nommap",
    heroMemory: "hero_memory",
    shortSightedMonsters: "shortsighted",
    graveyard: true,
    sokobanRules: "sokoban_rules",
    maze: "is_maze_lev",
    cavernous: "is_cavernous_lev",
    arboreal: true,
    hasTown: "has_town",
    wizardBones: "wizard_bones",
    corridorMaze: "corrmaze",
    randomMonsterGeneration: "rndmongen",
    deathDrops: "deathdrops",
    noAutoSearch: "noautosearch",
    fumaroles: true,
    stormy: true,
});
const rectangle = (prefix = '') => recordOf(int, {
    lowX: prefix + 'lx',
    highX: prefix + 'hx',
    lowY: prefix + 'ly',
    highY: prefix + 'hy',
});
const rect = rectangle();
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
const arrivalRectangles = record([['area', '', rect], ['exclusionArea', '', rectangle('n')]]);
// FIELDS 3.5: null means no arrival restriction. Keep an empty runtime area
// (coordinate tests remain false) distinct from an explicit all-zero rectangle.
const arrivalDestination = {
    enc: (value, ctx) => value && value.lx === undefined ? null : arrivalRectangles.enc(value, ctx),
    dec: (wire, ctx) => wire === null ? {} : arrivalRectangles.dec(wire, ctx),
};
export const arrivalAreas = record([
    ['upDestination', 'updest', arrivalDestination],
    ['downDestination', 'dndest', arrivalDestination],
]);
const FILL_LVFLAGS = 2;
export const levelRoom = record({
    bounds: ["", rect],
    type: ["rtype", vocabulary.roomType],
    originalType: ["orig_rtype", vocabulary.roomType],
    lit: ["rlit", flag],
    needsFilling: ["needfill", flag, false],
    needsJoining: ["needjoining", bool],
    firstDoorIndex: ["fdoor", int],
    doorCount: ["doorct", int],
    irregular: bool,
    roomNumberIndex: ["", { enc: room => room.madeAs ?? room.roomnoidx, dec: (wire, ctx, room) => { room.madeAs = wire; } }],
    subrooms: ["sbrooms", listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (wire, ctx) => ctx.room(wire) }), []],
    resident: ["resident", monsterRef, null],
    fillingMode: ["needfill", { enc: value => value === FILL_LVFLAGS ? 'level flags only' : undefined,
        dec: wire => wire ? FILL_LVFLAGS : undefined }],
});

const HERO_TRACK_SLOTS = 100;
export const HERO_TRACK = fields({
    capacity: ["utrack.length", derived(n => n ?? HERO_TRACK_SLOTS)],
    count: ["utcnt", int],
    nextIndex: ["utpnt", int],
    slots: ["utrack", listOf(point)],
});

/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
export const cemetery = linked(record({
    who: nativeText,
    deathReason: ["how", nativeText],
    deathDatetime: ["when", text],
    position: ["", coord('frpx', 'frpy')],
    known: ["bonesknown", bool],
}));
export const shopDamage = linked(record({
    createdMove: ["when", int64],
    repairCost: ["cost", int64],
    position: ["place", point],
    originalTerrain: ["", savedVaultCorridorTerrain('typ')],
}));

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = 24, ROOM = 25, S_STONE_C = 0, S_ROOM_C = 19, S_ENGROOM = 21, S_ENGRCORR = 24, GLYPH_OBJ_OFF = 3448;
// Module objects use their prototype's glyph. Their entity records
// retain module identity separately from the remembered appearance.
export const glyph = {
    wireDefaults: wire => wire.kind === 'terrain' ? { wallSet: null, altarAlignment: null }
        : wire.kind === 'object' ? { pileTop: false } : {},
    enc: (desc, ctx) => {
        if (desc?.nothing) return { kind: 'nothing' };
        // a descriptor that names a map symbol and no class is terrain (display.js _remembered_glyph_cell)
        switch (desc?.cls ?? (Number.isInteger(desc?.cmap) ? 'cmap' : undefined)) {
            // The remembered engraving symbol can outlive the square's current terrain.
            case 'engr': {
                const inCorridor = desc.bwengr ?? (ctx.loc?.typ === CORR);
                return {
                    kind: 'terrain',
                    symbol: mapSymbol.enc(inCorridor ? S_ENGRCORR : S_ENGROOM),
                };
            }
            case 'cmap': {
                let cmap = desc.cmap;
                if (!(cmap >= 0)) {
                    if (desc.wallSymbol) cmap = WALL_NAMES.indexOf(desc.wallSymbol);
                    else if (ctx.loc?.typ === ROOM) cmap = S_ROOM_C;
                    else cmap = S_STONE_C;
                }
                if (cmap >= FIRST_TRAP && cmap <= LAST_TRAP)
                    return { kind: 'trap', trap: trapKey.enc(cmap - FIRST_TRAP + 1) };
                return {
                    kind: 'terrain', symbol: mapSymbol.enc(cmap),
                    wallSet: WALL_NAMES[cmap] ? desc.wallSet ?? ctx.wallSet : null,
                    altarAlignment: cmap === S_ALTAR ? altarGlyphAlignment(desc, ctx.loc) : null,
                };
            }
            case 'trap': return { kind: 'trap', trap: trapKey.enc(desc.ttyp) };
            case 'obj': return { kind: 'object', detail: objectDetail(desc), pileTop: !!desc.objpile };
            case 'mon': return { kind: 'monster', species: monsterKey.enc(desc.pm ?? PM_GIANT_ANT),
                gender: sex(desc.female), presentation: desc.kind ?? 'normal' };
            case 'invis': return { kind: 'invisible monster' };
            case 'warning': return { kind: 'warning', level: desc.level };
            case 'nothing': return { kind: 'nothing' };
            default: return { kind: 'unexplored' };
        }
    },
    /** The port descriptor; the display fills in its character and colour when it draws it. */
    dec: wire => {
        switch (wire.kind) {
            case 'terrain': {
                const cmap = mapSymbol.dec(wire.symbol);
                if (cmap === S_ENGROOM || cmap === S_ENGRCORR) return remember({ cls: 'engr', bwengr: cmap === S_ENGRCORR });
                const cell = { cls: 'cmap', cmap, ...wire.wallSet && { wallSymbol: WALL_NAMES[cmap], wallSet: wire.wallSet } };
                if (cmap === S_ALTAR) {
                    const align = wire.altarAlignment;
                    if (align === 'unaligned') cell.color = CLR_UNALIGNED_ALTAR;
                    else if (align) cell.color = CLR_ALIGNED_ALTAR;
                    else cell.color = CLR_SANCTUM_HIGH_ALTAR;
                    if (align) cell.altarAlign = alignMask.dec(align);
                }
                return remember(cell);
            }
            case 'trap': return remember({ cls: 'trap', ttyp: trapKey.dec(wire.trap) });
            case 'object': {
                const { detail, pileTop } = wire, { kind, object, appearance, objectClass, gender, species } = detail;
                const modObj = object && moduleObjectTypeByKey(object);
                let otyp;
                if (modObj) {
                    otyp = modObj.like;
                } else {
                    otyp = objectSlot.dec(object ?? appearance);
                    if (kind === 'statue') otyp = STATUE;
                    else if (kind === 'corpse') otyp = CORPSE;
                    else if (kind === 'object class') {
                        otyp = enums.object.find(entry =>
                            entry.class === objectClass && entry.cIndex > 0
                            && entry.cIndex < FIRST_OBJECT).cIndex;
                    }
                }
                return remember({ cls: 'obj', otyp, objpile: pileTop, female: gender === 'female',
                    ...(modObj || (otyp > 0 && otyp < FIRST_OBJECT)) && { savedDetail: { ...detail } },
                    ...(otyp === STATUE || otyp === CORPSE) && kind === 'object' && { glyph: GLYPH_OBJ_OFF + otyp },
                    ...modObj && { mod_id: modObj.id }, ...species && { corpsenm: monsterKey.dec(species) } });
            }
            case 'monster': return { cls: 'mon', pm: monsterKey.dec(wire.species), female: wire.gender === 'female', kind: wire.presentation };
            case 'invisible monster': return remember({ cls: 'invis' });
            case 'warning': return { cls: 'warning', level: wire.level };
            case 'nothing': return { cls: 'cmap', nothing: true, ch: ' ', color: 8, decgfx: false };
            default: return undefined;
        }
    },
};
const S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
/**
* display.h altar_colors: the port remembers an altar glyph by its colour, red for an unaligned altar, bright
* magenta for a high altar (written null) and one gray for the three alignments, which the square itself tells apart.
*/
const CLR_UNALIGNED_ALTAR = 1, CLR_ALIGNED_ALTAR = 7, CLR_SANCTUM_HIGH_ALTAR = 13, AM_MASK = 7;
const altarGlyphAlignment = (desc, loc) => {
    if (desc.color === CLR_UNALIGNED_ALTAR) return 'unaligned';
    if (desc.color === CLR_SANCTUM_HIGH_ALTAR) return null;
    return alignMask.enc(desc.altarAlign ?? (loc?.flags & AM_MASK));
};
const trapKey = vocabulary.trap;
const STATUE = 476, CORPSE = 265, PM_GIANT_ANT = 0;
const sex = female => female ? 'female' : 'male';
// Preserve supplied generic arms and explicit module identities. Newly
// drawn module objects still use their prototype's glyph (§4.1.1, API §2).
function objectDetail({ savedDetail, otyp, corpsenm, female }) {
    if (savedDetail) return savedDetail;
    if (corpsenm != null && corpsenm >= 0) {
        if (otyp === STATUE) return { kind: 'statue', species: monsterKey.enc(corpsenm), gender: sex(female) };
        if (otyp === CORPSE) return { kind: 'corpse', species: monsterKey.enc(corpsenm) };
    }
    if (otyp > 0 && otyp < FIRST_OBJECT) return { kind: 'object class', objectClass: objectType(otyp).class };
    if (objectKey.toKey.has(otyp)) return { kind: 'object', object: objectKey.enc(otyp) };
    return { kind: 'appearance', appearance: objectSlot.enc(otyp) };
}
/** The glyph a map square shows now, from the display's own record of it. */
export const drawnDescriptor = (desc, ctx) => {
    // Remembered monsters/warnings can reach the tty without their identity fields.
    // Recover the whole descriptor, including monster gender and presentation.
    const missingIdentity = (desc?.cls === 'mon' && desc.pm == null)
        || (desc?.cls === 'warning' && desc.level == null);
    if (missingIdentity && ctx.loc?.remembered_glyph?.cls === desc.cls)
        desc = ctx.loc.remembered_glyph;
    if (desc?.cls === 'swallow') return {
        kind: 'swallow',
        species: monsterKey.enc(desc.pm),
        symbol: mapSymbol.enc(desc.swallowSymbol),
    };
    return glyph.enc(desc, ctx);
};

// Trap fields depend on type. Only emit the matching fields and leave
// the shell's initial values in place when a field is absent.
const onlyForTrapTypes = (types, path, codec, wireDefault) => [path, {
    enc: (value, ctx, trap) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(value, ctx) : undefined,
    dec: (wire, ctx, trap) => wire === undefined ? undefined : codec.dec(wire, ctx, trap),
}, wireDefault];
const DESTINATIONS = ['level teleporter', 'magic portal', 'trap door', 'hole'], PITS = ['pit', 'spiked pit'];
export const TRAP = fieldsOf(flag, {
    id: ["", coordId('trap', 'tx', 'ty')],
    position: ["", coord('tx', 'ty')],
    type: ["ttyp", trapKey],
    launchPosition: onlyForTrapTypes(['rolling boulder trap'], 'launch', point),
    secondaryLaunchPosition: onlyForTrapTypes(['rolling boulder trap'], 'launch2', point),
    destinationLevel: ["", {
        enc: trap => DESTINATIONS.includes(trapKey.enc(trap.ttyp)) && trap.dst?.dlevel > 0 ? levelId.enc(trap.dst) : null,
        dec: (wire, ctx, trap) => { trap.dst = wire ? levelId.dec(wire) : { dnum: -1, dlevel: -1 }; },
    }, null],
    seen: "tseen",
    triggeredOnce: "once",
    madeByHero: "madeby_u",
    destinationPosition: onlyForTrapTypes(['teleportation trap'], '', {
        enc: trap => {
            const destination = trap.teledest?.x >= 0 ? trap.teledest : trap.launch;
            return destination?.x >= 0 ? point.enc(destination) : undefined;
        },
        dec: (wire, ctx, trap) => { trap.launch = trap.teledest = point.dec(wire); },
    }),
    adjacentPitMask: onlyForTrapTypes(PITS, 'conjoined', int, 0),
    noteIndex: onlyForTrapTypes(['squeaky board'], 'tnote', int, 0),
});
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
const recoverableText = (visibleSuffix, hidden) => ({
    enc: engr => engr[hidden] > 0 || engr[hidden + '_explicit']
        ? nativeText.enc(engr_text_prefix(engr, hidden) + engr[visibleSuffix]) : undefined,
    dec: (wire, ctx, engr) => {
        const saved = wire === undefined ? '' : nativeText.dec(wire);
        engr[hidden] = wire === undefined ? 0 : saved.length - engr[visibleSuffix].length;
        engr[hidden + '_prefix'] = saved.slice(0, engr[hidden]);
        // A prefix forces emission until level save re-exposes it. Only an
        // explicitly equal value needs a separate presence marker.
        engr[hidden + '_explicit'] = wire !== undefined && !engr[hidden];
    },
});
export const ENGRAVING_TYPE = choice(["none","dust","engraving","burn","mark","blood","headstone"]);
export const ENGRAVING = fieldsOf(flag, {
    id: ["", coordId('engraving', 'engr_x', 'engr_y')],
    position: ["", coord('engr_x', 'engr_y')],
    type: ["engr_type", ENGRAVING_TYPE],
    completionMove: ["engr_time", int64],
    actualText: ["text", nativeText],
    rememberedText: ["remembered", nativeText],
    pristineText: ["pristine", nativeText],
    guardsObjects: "guardobjects",
    wipeproof: "nowipeout",
    read: "eread",
    revealed: "erevealed",
    recoverableText: ["", recoverableText('text', 'off')],
    recoverableRememberedText: ["", recoverableText('remembered', 'remembered_off')]
});
// Water and Air store the inclusive bounce limits. The ordinary 80 x 21
// map has outer x = 3..78, y = 1..20, so the wire uses x = 4..77, y = 2..19.
// Expand by one when restoring the runtime rectangle, including stored levels.
const decodeBubbles = ({ bounds: wireInnerBounds, bubbles, order }) => ({
    xmin: wireInnerBounds.lowX - 1, ymin: wireInnerBounds.lowY - 1, xmax: wireInnerBounds.highX + 1, ymax: wireInnerBounds.highY + 1,
    records: order.map(id => {
        const { origin: [x, y], velocity, width, height, rows } = bubbles[id];
        return { x, y, ...velocity, bm: [width, height, ...rows] };
    }),
});
const WATER_LEVEL_DEFAULT_BOUNDS = { lowX: 4, highX: 77, lowY: 2, highY: 19 };
export const waterLevel = {
    enc: (water, saved = null) => {
        const { xmin, ymin, xmax, ymax, records, hero } = saved || bubbles_state();
        const bubbleId = i => `bubble:${i + 1}`;
        const bubbles = mapEntries(records, ({ x, y, dx, dy, bm }, i) => [bubbleId(i), {
            id: bubbleId(i), origin: [x, y], velocity: { dx: dx | 0, dy: dy | 0 },
            width: bm[0], height: bm[1], rows: bm.slice(2, 2 + bm[1]),
        }]);
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds: xmin != null && xmax != null
                ? { lowX: xmin + 1, highX: xmax - 1, lowY: ymin + 1, highY: ymax - 1 }
                : WATER_LEVEL_DEFAULT_BOUNDS,
            bubbles, order: Object.keys(bubbles),
            heroSteeringBubble: water && !saved && hero >= 0 ? bubbleId(hero) : null,
        };
    },
    toSnapshot: decodeBubbles,
    dec: wire => bubbles_state(decodeBubbles(wire), wire.order.indexOf(wire.heroSteeringBubble)),
};

/** 9.5 — a timer's target is an object, or a map square packed as (x << 16) | y. */
const TIMER_OBJECT = 3;
export const TIMER = fields({
    id: ["tid", prefixed('timer')],
    deadline: ["timeout", int64],
    kind: vocabulary.timerKind,
    action: ["func_index", vocabulary.timerAction],
    target: ["", {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
        : { level: ctx.timerLevels.get(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (wire, ctx, timer) => {
            const target = wire.$ref && objectRef.dec(wire, ctx);
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null }
                : { a_long: (wire.position[0] << 16) | wire.position[1] };
        },
    }]
});

function defaultLightId(hero, isObject, target) {
    if (hero) return 'light:hero';
    if (isObject) return `light:object:${target.o_id}`;
    return `light:monster:${target.m_id}`;
}
/**
* 9.4 — the target's kind stands for LS_OBJECT / LS_MONSTER; the hero is monster 1.
* `dec`: sets `type = isObject ? LS_OBJECT : LS_MONSTER`, `target = w.heroAttached ? ctx.game.youmonst :
* (isObject ? objectRef : monsterRef).dec(w.target, ctx)`, mirroring `id: { a_obj: target, a_monst: target }`.
*/
const LS_OBJECT = 1, LS_MONSTER = 2;
export const lightSource = {
    enc: (light, ctx) => {
        const isObject = light.type === LS_OBJECT;
        const target = isObject ? light.id.a_obj : light.id.a_monst;
        const hero = !isObject && target === ctx.game.youmonst;
        const id = light.livesnapId ?? defaultLightId(hero, isObject, target);
        const targetRef = isObject ? objectRef : monsterRef;
        return {
            id,
            target: hero ? null : targetRef.enc(target, ctx),
            radius: light.range, heroAttached: hero,
        };
    },
    dec: (wire, ctx) => {
        const isObject = wire.target?.$ref.includes('/objects/');
        const targetRef = isObject ? objectRef : monsterRef;
        const target = wire.heroAttached
            ? ctx.game.youmonst
            : targetRef.dec(wire.target, ctx);
        return { livesnapId: wire.id, type: isObject ? LS_OBJECT : LS_MONSTER,
            id: { a_obj: target, a_monst: target }, range: wire.radius, flags: 0, x: 0, y: 0, next: null };
    },
};

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
const REGION = fields({
    kind: ["", constant('gas cloud')],
    rectangles: ["rects", listOf(rect)],
    attachment: ["", {
        enc: (reg, ctx) => {
            if (reg.attach_2_u) return { kind: 'hero' };
            if (reg.attach_2_m) return { kind: 'monster', monster: monsterRef.enc(ctx.monsters.get(reg.attach_2_m), ctx) };
            return { kind: 'none' };
        },
        dec: (wire, ctx, reg) => {
            reg.attach_2_u = wire.kind === 'hero';
            reg.attach_2_m = wire.monster ? idNum(wire.monster.$ref) : 0;
        },
    }],
    enterMessage: ["enter_msg", orNull(nativeText, null)],
    leaveMessage: ["leave_msg", orNull(nativeText, null)],
    expirationMove: ["ttl", {
        enc: (ttl, ctx) => ttl === -1 ? null : int64.enc(ctx.lastActive + ttl),
        dec: (wire, ctx) => wire === null ? -1 : Number(wire) - ctx.lastActive,
    }],
    heroInside: ["player_flags", maskBit(REG_HERO_INSIDE)],
    blamedOnHero: ["player_flags", maskBit(REG_NOT_HEROS, false)],
    monstersInside: ["", sliceToCountOnExport('monsters', 'n_monst', prefixed('monster'), { setCount: true })],
    monsterRosterCapacity: ["", {
        enc: (reg, ctx) => ctx.current ? reg.max_monst : reg.n_monst,
        dec: (wire, ctx, reg) => { reg.max_monst = wire ?? reg.n_monst; },
    }],
    visible: bool,
    displaySymbol: ["", { enc: reg => reg.arg.a_int > 0 ? 'poison cloud' : 'cloud',
        dec: (wire, ctx, reg) => { reg.glyph = cmap_to_glyph(mapSymbol.dec(wire)); } }],
    damage: ["arg.a_int", int],
});
export const region = {
    enc: (reg, ctx) => encode(REGION, reg, ctx),
    dec: (wire, ctx) => {
        const reg = decode(REGION, { player_flags: 0, expire_f: 1, can_enter_f: -1, enter_f: -1,
            can_leave_f: -1, leave_f: -1, inside_f: 0 }, wire, ctx);
        const bound = (fn, side) => fn(...reg.rects.map(rect => rect[side]));
        reg.bounding_box = { lx: bound(Math.min, 'lx'), ly: bound(Math.min, 'ly'), hx: bound(Math.max, 'hx'), hy: bound(Math.max, 'hy') };
        reg.nrects = reg.rects.length;
        return reg;
    },
};

// Keep each exclusion as one record. The level's chain already carries
// the partition and order produced by construction or permutation.
const EXCLUSION_ZONE_TYPES = ["down stair", "up stair", "portal", "branch", "teleport", "up teleport", "down teleport", "monster generation"];
export const exclusions = listOf(record({
    type: ["zonetype", choice(EXCLUSION_ZONE_TYPES)],
    rectangle: ["", rect]
}));
