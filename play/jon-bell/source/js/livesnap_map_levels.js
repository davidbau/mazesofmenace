// Terrain, glyphs, rooms, dungeon metadata and ordered level entities.
import { alignMask, bool, charCode, choice, constant, coord, coordId, countedList, decode, derived,
    dungeonName, encode, entityId, enums, fields, firstFlag, flag, historic, int, int64, levelId, linked,
    listOf, mapEntries, mapSymbol, maskBit, moduleObjectTypeByKey, monsterKey, monsterRef, nativeText,
    objectKey, objectRef, objectSlot, objectType, optionalText, orNull, point, prefixed,
    record as recordCodec, same, terrain, text, vocabulary,
} from './livesnap_codecs.js';
import { remembered_glyph_cell as remember, GLYPH_OBJ_OFF, WALL_NAMES } from './display.js';
import { bubbles_state } from './mkmaze.js';
import { cmap_to_glyph } from './region.js';
import { engr_text_prefix } from './mklev.js';

const masked = codec => ({ enc: value => codec.enc(value) ?? null, dec: wire => wire === null ? 0 : codec.dec(wire) });
const boolBits = (...names) => names.map((name, i) => [name, 1 << i, bool]);
const WALL_BITS = [['wallNonDiggable', 8, bool], ['wallNonPassable', 16, bool]];
const MAX_WALL_MODE = 6;
const wallMode = {
    enc: same.enc,
    dec: wire => {
        if (wire < 0 || wire > MAX_WALL_MODE) throw new RangeError(`wallMode out of range 0..${MAX_WALL_MODE}`);
        return same.dec(wire);
    },
};
const WALL_FLAGS = [['wallMode', 7, wallMode], ...WALL_BITS];
// A door's highest set state bit wins, so test them in descending order.
const doorState = firstFlag({ locked: 8, closed: 4, open: 2, broken: 1 }, 'doorway');
const maskEnum = (name, bits) => [name, bits, masked(vocabulary[name])];
const TERRAIN_FLAGS = {
    'stone': WALL_BITS, 'iron bars': WALL_BITS,
    'tree': [...boolBits('treeLooted', 'treeSwarmReleased'), ...WALL_BITS],
    'secret door': [['wallMode', 7, wallMode], ['doorState', 8, masked(choice(['locked'], [8]))], ['doorTrapped', 16, bool]],
    'door': [['doorState', 15, doorState], ['doorTrapped', 16, bool]],
    'drawbridge up': [maskEnum('drawbridgeDirection', 3), maskEnum('drawbridgeSubstrate', 0x1c)],
    'altar': [['altarAlignment', 7, masked(alignMask)], ['altarShrine', 8, bool], ['altarSanctum', 16, bool]],
    'sink': boolBits('sinkLootedPudding', 'sinkLootedDishwasher', 'sinkLootedRing'),
    'fountain': boolBits('fountainLooted', 'fountainWarned'),
    'ladder': [maskEnum('ladderDirection', 3)], 'ice': [maskEnum('iceOrigin', 0x18)],
    'throne': boolBits('throneLooted'), 'grave': boolBits('graveEmpty'),
};
TERRAIN_FLAGS['drawbridge down'] = TERRAIN_FLAGS['drawbridge up'];
for (const key of vocabulary.terrain.keys) if (key.endsWith(' wall') && key !== 'lava wall') TERRAIN_FLAGS[key] = WALL_FLAGS;
/** {terrain, ...named flag fields, terrainTransitionResidue} of one typ/flags pair. */
const terrainFlags = {
    enc: (typ, flags) => {
        const key = terrain.enc(typ), rows = TERRAIN_FLAGS[key] ?? [];
        // Only a non-null field claims its bits. Unknown values stay in the residue.
        const cell = { terrain: key, terrainTransitionResidue: flags & 31 };
        for (const [field, bits, codec] of rows) {
            cell[field] = codec.enc(flags & bits);
            if (cell[field] != null) cell.terrainTransitionResidue &= ~bits;
        }
        return cell;
    },
    dec: wire => (TERRAIN_FLAGS[wire.terrain] ?? []).reduce((flags, [field, bits, codec]) => {
        const value = codec.dec(wire[field] ?? null);
        return flags | (value === true ? bits : value & bits);
    }, wire.terrainTransitionResidue ?? 0),
};
/** TerrainFlagState (9.8): a terrain and its five flag bits set aside in two fields of the owner, to be put back later. */
export function savedTerrain(typ) {
    return {
        enc: owner => Object.fromEntries(Object.entries(terrainFlags.enc(owner[typ], owner.flags))
            .filter(([, value]) => value !== null && value !== false)),
        dec: (wire, ctx, owner) => { owner[typ] = terrain.dec(wire.terrain); owner.flags = terrainFlags.dec(wire); },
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
const neighborSearch = masked(vocabulary.roomMembershipSearch);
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
    dec: (wire, ctx, loc) => Object.assign(loc, {
        typ: terrain.dec(wire.terrain), flags: terrainFlags.dec(wire),
        horizontal: wire.orientation === 'horizontal' || !!wire.fountainBlessed || !!wire.graveDisturbed,
        candig: !!wire.digDownAllowed || !!wire.arborealSecretDoor,
        lit: !!wire.lit, waslit: !!wire.wasLit, seenv: wire.seenDirections ?? 0,
        roomno: wire.room ? Number(wire.room.slice(5)) + 3 : neighborSearch.dec(wire.roomMembershipSearch ?? null),
        edge: !!wire.roomEdge,
    }),
};

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
const CORR = terrain.dec('corridor'), S_ENGROOM = 21, S_ENGRCORR = 24;
const S_ALTAR = 33, FIRST_TRAP = 49, LAST_TRAP = 71, FIRST_OBJECT = 18;
const trapKey = vocabulary.trap;
/**
* display.h altar_colors: the port remembers an altar glyph by its colour, red for an unaligned altar, bright
* magenta for a high altar (written null) and one gray for the three alignments, which the square itself tells apart.
*/
const CLR_RED = 1, CLR_GRAY = 7, CLR_BRIGHT_MAGENTA = 13, AM_MASK = 7;
const altarGlyphAlignment = (desc, loc) => desc.color === CLR_RED ? 'unaligned' : desc.color === CLR_BRIGHT_MAGENTA ? null : alignMask.enc(desc.altarAlign ?? (loc?.flags & AM_MASK));
const STATUE = objectKey.dec('statue'), CORPSE = objectKey.dec('corpse');
const sex = female => female ? 'female' : 'male';
// Preserve supplied generic arms and explicit module identities. Newly
// drawn module objects still use their prototype's glyph (§4.1.1, API §2).
const objectDetail = state => state.savedDetail ?? (state.otyp === STATUE && state.corpsenm != null ? { kind: 'statue', species: monsterKey.enc(state.corpsenm), gender: sex(state.female) }
: state.otyp === CORPSE && state.corpsenm != null ? { kind: 'corpse', species: monsterKey.enc(state.corpsenm) }
: state.otyp > 0 && state.otyp < FIRST_OBJECT - 1 ? { kind: 'object class', objectClass: objectType(state.otyp).class }
: objectKey.toKey.has(state.otyp) ? { kind: 'object', object: objectKey.enc(state.otyp) }
: { kind: 'appearance', appearance: objectSlot.enc(state.otyp) });
// Module objects use their prototype's glyph. Their entity records
// retain module identity separately from the remembered appearance.
export const glyph = {
    enc: (desc, ctx) => {
        if (desc?.nothing) return { kind: 'nothing' };
        // a descriptor that names a map symbol and no class is terrain (display.js _remembered_glyph_cell)
        switch (desc?.cls ?? (Number.isInteger(desc?.cmap) ? 'cmap' : undefined)) {
            // The remembered engraving symbol can outlive the square's current terrain.
            case 'engr': return { kind: 'terrain', symbol: mapSymbol.enc((desc.bwengr ?? (ctx.loc?.typ === CORR)) ? S_ENGRCORR : S_ENGROOM) };
            case 'cmap': {
                const cmap = desc.cmap >= 0 ? desc.cmap : desc.wallSymbol ? WALL_NAMES.indexOf(desc.wallSymbol) : (ctx.loc?.typ === 25 ? 19 : 0);
                if (cmap >= FIRST_TRAP && cmap <= LAST_TRAP) return { kind: 'trap', trap: trapKey.enc(cmap - FIRST_TRAP + 1) };
                return {
                    kind: 'terrain', symbol: mapSymbol.enc(cmap),
                    wallSet: WALL_NAMES[cmap] ? desc.wallSet ?? ctx.wallSet : null,
                    altarAlignment: cmap === S_ALTAR ? altarGlyphAlignment(desc, ctx.loc) : null,
                };
            }
            case 'trap': return { kind: 'trap', trap: trapKey.enc(desc.ttyp) };
            case 'obj': return { kind: 'object', detail: objectDetail(desc), pileTop: !!desc.objpile };
            case 'mon': return { kind: 'monster', species: monsterKey.enc(desc.pm), gender: sex(desc.female), presentation: desc.kind ?? 'normal' };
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
                return remember({ cls: 'cmap', cmap, ...wire.wallSet && { wallSymbol: WALL_NAMES[cmap], wallSet: wire.wallSet },
                    ...cmap === S_ALTAR && { color: wire.altarAlignment === 'unaligned' ? CLR_RED : wire.altarAlignment ? CLR_GRAY : CLR_BRIGHT_MAGENTA,
                        ...wire.altarAlignment && { altarAlign: alignMask.dec(wire.altarAlignment) } } });
            }
            case 'trap': return remember({ cls: 'trap', ttyp: trapKey.dec(wire.trap) });
            case 'object': {
                const { detail } = wire, modObj = detail.object && moduleObjectTypeByKey(detail.object);
                const otyp = modObj ? modObj.like : detail.kind === 'statue' ? STATUE : detail.kind === 'corpse' ? CORPSE
                : detail.kind === 'object class' ? enums.object.find(e => e.class === detail.objectClass && e.cIndex > 0 && e.cIndex < FIRST_OBJECT).cIndex
                : objectSlot.dec(detail.object ?? detail.appearance);
                return remember({ cls: 'obj', otyp, objpile: wire.pileTop, female: detail.gender === 'female',
                    ...(modObj || (otyp > 0 && otyp < FIRST_OBJECT)) && { savedDetail: { ...detail } },
                    ...(otyp === STATUE || otyp === CORPSE) && detail.kind === 'object' && { glyph: GLYPH_OBJ_OFF + otyp },
                    ...modObj && { mod_id: modObj.id }, ...detail.species && { corpsenm: monsterKey.dec(detail.species) } });
            }
            case 'monster': return { cls: 'mon', pm: monsterKey.dec(wire.species), female: wire.gender === 'female', kind: wire.presentation };
            case 'invisible monster': return remember({ cls: 'invis' });
            case 'warning': return { cls: 'warning', level: wire.level };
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
        ? { kind: 'swallow', species: monsterKey.enc(desc.pm), symbol: mapSymbol.enc(desc.swallowSymbol) } : glyph.enc(desc, ctx);
};

// ── 8.1, 8.3, 9 Level records ──────────────────────────────────────────────
// Stored levels keep `stasis_until` relative to `omoves` (save.c:570): `exportLevelEntitiesAndOrdering()` adds `view.omoves`,
// and `importPortableSave()` subtracts `stored.omoves` back on stored levels.
export const LEVEL_FLAGS = fields({
    fountainCount: ["nfountains", int],
    sinkCount: ["nsinks", int],
    temperature: ["temperature", int],
    stasisUntilMove: ["stasis_until", int64],
    hasShop: ["has_shop", bool],
    hasVault: ["has_vault", bool],
    hasZoo: ["has_zoo", bool],
    hasCourt: ["has_court", bool],
    hasMorgue: ["has_morgue", bool],
    hasBeehive: ["has_beehive", bool],
    hasBarracks: ["has_barracks", bool],
    hasTemple: ["has_temple", bool],
    hasSwamp: ["has_swamp", bool],
    noTeleport: ["noteleport", bool],
    hardFloor: ["hardfloor", bool],
    noMagicMapping: ["nommap", bool],
    heroMemory: ["hero_memory", bool],
    shortSightedMonsters: ["shortsighted", bool],
    graveyard: ["graveyard", bool],
    sokobanRules: ["sokoban_rules", bool],
    maze: ["is_maze_lev", bool],
    cavernous: ["is_cavernous_lev", bool],
    arboreal: ["arboreal", bool],
    hasTown: ["has_town", bool],
    wizardBones: ["wizard_bones", bool],
    corridorMaze: ["corrmaze", bool],
    randomMonsterGeneration: ["rndmongen", bool],
    deathDrops: ["deathdrops", bool],
    noAutoSearch: ["noautosearch", bool],
    fumaroles: ["fumaroles", bool],
    stormy: ["stormy", bool]
});
const rectangle = (prefix = '') => recordCodec(fields({
    lowX: [prefix + 'lx', int],
    highX: [prefix + 'hx', int],
    lowY: [prefix + 'ly', int],
    highY: [prefix + 'hy', int]
}));
const rect = rectangle();
/** dest_area: where arrivals land (lx..hy) and the area they avoid (nlx..nhy). */
const arrivalRectangles = recordCodec([['area', '', rect], ['exclusionArea', '', rectangle('n')]]);
// FIELDS 3.5: null means no arrival restriction. Keep an empty runtime area
// (coordinate tests remain false) distinct from an explicit all-zero rectangle.
const arrivalDestination = {
    enc: (value, ctx) => value && value.lx === undefined ? null : arrivalRectangles.enc(value, ctx),
    dec: (wire, ctx) => wire === null ? {} : arrivalRectangles.dec(wire, ctx),
};
export const arrivalAreas = recordCodec([
    ['upDestination', 'updest', arrivalDestination],
    ['downDestination', 'dndest', arrivalDestination],
]);
export const ROOM = fields({
    bounds: ["", rect],
    type: ["rtype", vocabulary.roomType],
    originalType: ["orig_rtype", vocabulary.roomType],
    lit: ["rlit", flag],
    needsFilling: ["needfill", flag],
    needsJoining: ["needjoining", bool],
    firstDoorIndex: ["fdoor", int],
    doorCount: ["doorct", int],
    irregular: ["irregular", bool],
    roomNumberIndex: ["", { enc: room => room.madeAs ?? room.roomnoidx, dec: (wire, ctx, room) => { room.madeAs = wire; } }],
    subrooms: ["sbrooms", listOf({ enc: (room, ctx) => ctx.roomIds.get(room), dec: (wire, ctx) => ctx.room(wire) })],
    resident: ["resident", monsterRef],
    fillingMode: ["needfill", { enc: value => value === 2 ? 'level flags only' : undefined, dec: (wire, ctx, room) => wire ? 2 : Number(room.needfill) }]
});
// This chain can survive terrain replacement. Store only the local position
// and the destination level, independent of the map's terrain and flags.
export const stairs = linked(recordCodec(fields({
    id: ["", coordId('stair', 'sx', 'sy')],
    position: ["", coord('sx', 'sy')],
    up: ["up", flag],
    ladder: ["isladder", flag],
    destinationLevel: ["tolev", levelId],
    traversedByHero: ["u_traversed", flag]
}), () => ({ tolev: {} })));
const HERO_TRACK_CAPACITY = 100;
export const HERO_TRACK = fields({
    capacity: ["utrack.length", {
        enc: length => (length ?? HERO_TRACK_CAPACITY) | 0,
        dec: wire => {
            const capacity = int.dec(wire);
            if (capacity !== HERO_TRACK_CAPACITY) throw new RangeError(`hero track capacity must be ${HERO_TRACK_CAPACITY}`);
            return capacity;
        },
    }],
    count: ["utcnt", int],
    nextIndex: ["utpnt", int],
    slots: ["utrack", listOf(point)]
});

// ── 11.1 DungeonState ──────────────────────────────────────────────────────
const dungeonKey = { enc: dungeonName, dec: (wire, ctx) => ctx.game.dungeons.findIndex((_, dnum) => dungeonName(dnum) === wire) };
export const DUNGEON = fields({
    displayName: ["", derived((dungeon, ctx) => dungeonName(ctx.game.dungeons.indexOf(dungeon)))],
    prototype: ["proto", text],
    bonesKey: ["boneid", charCode],
    fillLevel: ["fill_lvl", text],
    themedRooms: ["themerms", text],
    entryLevelNumber: ["entry_lev", int],
    reachedLevelNumber: ["dunlev_ureached", int],
    levelCount: ["num_dunlevs", int],
    ledgerStart: ["ledger_start", int],
    depthStart: ["depth_start", int],
    alignment: ["flags.align", alignMask],
    hellish: ["flags.hellish", bool],
    mazeLike: ["flags.maze_like", bool],
    rogueLike: ["flags.rogue_like", bool],
    unconnected: ["flags.unconnected", bool]
});
/** A branch end that was never attached to a level has dlevel 0. */
const endpoint = {
    enc: lev => lev.dlevel ? { kind: 'level', level: levelId.enc(lev), position: null } : { kind: 'unplaced' },
    dec: wire => levelId.dec(wire.level ?? null),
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
    dec: (wire, ctx, branch) => { branch.end1 = endpoint.dec(wire); branch.end1_floating = wire.kind === 'unplaced'; },
};
export const BRANCH = fields({
    id: ["id", prefixed('branch')],
    endpointA: ["", floatingEndpoint],
    endpointB: ["end2", endpoint],
    type: ["type", choice(["stairs","no endpoint A","no endpoint B","portal"])],
    endOrientation: ["end1_up", choice(["endpoint A upward","endpoint B upward"], [1, 0])]
});
export const SPECIAL_LEVEL = fields({
    key: ["proto", text],
    level: ["dlevel", levelId],
    bonesKey: ["boneid", charCode],
    variantCount: ["rndlevs", int],
    alignment: ["flags.align", alignMask],
    flags: ["", recordCodec(fields({
        town: ["flags.town", bool],
        hellish: ["flags.hellish", bool],
        mazeLike: ["flags.maze_like", bool],
        rogueLike: ["flags.rogue_like", bool],
        unconnected: ["flags.unconnected", bool]
    }))]
});
/** The C variables that name special levels, by their levelAnchors field. */
export const LEVEL_ANCHORS = fields({
    airPlane: ["air_level", levelId],
    asmodeus: ["asmodeus_level", levelId],
    astralPlane: ["astral_level", levelId],
    baalzebub: ["baalzebub_level", levelId],
    bigRoom: ["bigroom_level", levelId],
    castle: ["stronghold_level", levelId],
    earthPlane: ["earth_level", levelId],
    fakeWizardPortal: ["portal_level", levelId],
    firePlane: ["fire_level", levelId],
    juiblex: ["juiblex_level", levelId],
    knox: ["knox_level", levelId],
    medusa: ["medusa_level", levelId],
    oracle: ["oracle_level", levelId],
    orcus: ["orcus_level", levelId],
    rogueLevel: ["rogue_level", levelId],
    sanctum: ["sanctum_level", levelId],
    valley: ["valley_level", levelId],
    waterPlane: ["water_level", levelId],
    wizardTower1: ["wiz1_level", levelId],
    wizardTower2: ["wiz2_level", levelId],
    wizardTower3: ["wiz3_level", levelId],
    minesEnd: ["mineend_level", levelId],
    sokobanEnd: ["sokoend_level", levelId],
    questHome: ["qstart_level", levelId],
    questLocate: ["qlocate_level", levelId],
    questGoal: ["nemesis_level", levelId]
});
export const DUNGEON_NUMBERS = [
    ['mainDungeon', '', constant('The Dungeons of Doom')],
    ...['mines', 'quest', 'sokoban', 'tutorial', 'tower'].map(name => [`${name}Dungeon`, `${name}_dnum`, dungeonKey]),
];

// ── 11.2 KnowledgeState ────────────────────────────────────────────────────
const roomType = vocabulary.roomType;
const shopType = { enc: value => value === 13 ? 'untended' : roomType.enc(value), dec: wire => wire === 'untended' ? 13 : roomType.dec(wire) };
export const LEVEL_MEMORY_FLAGS = fields({
    notReachable: ["unreachable", flag],
    forgotten: ["forgot", flag],
    knownBones: ["knownbones", flag],
    oracle: ["oracle", flag],
    sokobanSolved: ["sokosolved", flag],
    bigRoom: ["bigroom", flag],
    castle: ["castle", flag],
    castleTuneKnown: ["castletune", flag],
    valley: ["valley", flag],
    sanctum: ["msanctum", flag],
    ludios: ["ludios", flag],
    rogueLevel: ["roguelevel", flag],
    questSummons: ["quest_summons", flag],
    questing: ["questing", flag],
    vibratingSquare: ["vibrating_square", flag]
});
/** 9.8: level.bonesinfo and level.damagelist, each a chain in C's order. */
export const cemetery = linked(recordCodec(fields({
    who: ["who", nativeText],
    deathReason: ["how", nativeText],
    deathDatetime: ["when", text],
    position: ["", coord('frpx', 'frpy')],
    known: ["bonesknown", bool]
})));
export const shopDamage = linked(recordCodec(fields({
    createdMove: ["when", int64],
    repairCost: ["cost", int64],
    position: ["place", point],
    originalTerrain: ["", savedTerrain('typ')]
})));
export const LEVEL_MEMORY = fields({
    level: ["lev", levelId],
    features: ["feat", recordCodec(fields({
        fountains: ["nfount", int],
        sinks: ["nsink", int],
        altars: ["naltar", int],
        thrones: ["nthrone", int],
        graves: ["ngrave", int],
        trees: ["ntree", int],
        water: ["water", int],
        lava: ["lava", int],
        ice: ["ice", int],
        shops: ["nshop", int],
        temples: ["ntemple", int],
        altarAlignment: ["msalign", orNull(choice([null, 'chaotic', 'neutral', 'lawful']), 0)],
        shopType: ["shoptype", orNull(shopType, 0)]
    }))],
    flags: ["flags", recordCodec(LEVEL_MEMORY_FLAGS)],
    customName: ["custom", optionalText],
    rooms: ["msrooms", {
        enc: rooms => Object.entries(rooms ?? {}).flatMap(([slot, room]) => room?.seen || room?.untended
            ? [{ room: `room:${slot}`, seen: !!room.seen, untended: !!room.untended }] : []),
        dec: wire => wire.reduce((rooms, { room, seen, untended }) => { rooms[Number(room.slice(5))] = { seen, untended }; return rooms; }, []),
    }],
    finalRestingPlaces: ["final_resting_place", cemetery],
    knownBranch: ["br.id", orNull(prefixed('branch'))]
});
/** The prices quoted for a type so far (shk.js record_price_quote); never quoted is C's reversed pair, written null. */
const UNQUOTED = { oc_sell_minseen: Infinity, oc_sell_maxseen: 0, oc_buy_minseen: Infinity, oc_buy_maxseen: 0 };
const priceBound = (side, end) => ['_oc_price_seen', {
    enc: q => q?.[`oc_${side}_minseen`] <= q?.[`oc_${side}_maxseen`] ? String(q[`oc_${side}_${end}seen`]) : null,
    dec: (wire, ctx, row, q) => (wire === null ? q : { ...UNQUOTED, ...q, [`oc_${side}_${end}seen`]: BigInt(wire) }),
}];
export const OBJECT_KNOWLEDGE = fields({
    nameKnown: ["_oc_name_known", flag],
    encountered: ["_oc_encountered", flag],
    userName: ["_oc_uname", optionalText],
    sellPriceMinimumSeen: priceBound('sell', 'min'),
    sellPriceMaximumSeen: priceBound('sell', 'max'),
    buyPriceMinimumSeen: priceBound('buy', 'min'),
    buyPriceMaximumSeen: priceBound('buy', 'max')
});

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
export const QUEST = fields({
    firstHomeReached: ["first_start", bool],
    metLeader: ["met_leader", bool],
    leaderAngry: ["pissed_off", bool],
    questAssigned: ["got_quest", bool],
    leaderKilled: ["killed_leader", bool],
    firstLocateReached: ["first_locate", bool],
    metIntermediary: ["met_intermed", bool],
    finalQuestAssigned: ["got_final", bool],
    metNemesis: ["met_nemesis", bool],
    nemesisKilled: ["killed_nemesis", bool],
    fightingNemesis: ["in_battle", bool],
    cheatingDetected: ["cheater", bool],
    touchedArtifact: ["touched_artifact", bool],
    offeredArtifact: ["offered_artifact", bool],
    receivedThanks: ["got_thanks", bool],
    leaderDead: ["leader_is_dead", bool],
    readinessRejections: ["not_ready", int],
    goalVisits: ["made_goal", int],
    leaderGender: ["ldrgend", vocabulary.gender],
    nemesisGender: ["nemgend", vocabulary.gender],
    deityGender: ["godgend", vocabulary.gender],
    leader: ["leader_m_id", historic("monster")]
});
export const ARTIFACT = fields({
    exists: ["exists", flag],
    found: ["found", flag],
    gift: ["gift", flag],
    wish: ["wish", flag],
    named: ["named", flag],
    viaDip: ["viadip", flag],
    levelDefined: ["lvldef", flag],
    bones: ["bones", flag],
    randomlyGenerated: ["rndm", flag]
});
const G_EXTINCT = 1, G_GENOD = 2;
export const MONSTER_VITALITY = fields({
    born: ["born", int],
    died: ["died", int],
    genocided: ["mvflags", maskBit(G_GENOD)],
    extinct: ["mvflags", maskBit(G_EXTINCT)],
    seenClose: ["seen_close", flag],
    photographed: ["photographed", flag]
});
export const KILLER = fields({
    format: ["format", choice(["killed by an","killed by","no prefix"])],
    name: ["name", nativeText]
});
export const delayedKillers = linked(recordCodec([['property', 'id', vocabulary.property], ...KILLER]));

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
export const fruits = linked(recordCodec([
    ['id', 'fid', prefixed('fruit')], ['name', 'fname', nativeText],
]), 'nextf');
const DIRECTIONS = vocabulary.objectDirection.keys;
export const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
export const objectDirection = { enc: (dir, zaps) => zaps ? ZAP_DIRECTIONS[dir] : dir ? DIRECTIONS[dir + 4] : 'none' };

// Trap fields depend on type. Only emit the matching fields and leave
// the shell's initial values in place when a field is absent.
const typed = (types, path, codec) => [path, {
    enc: (value, ctx, trap) => types.includes(trapKey.enc(trap.ttyp)) ? codec.enc(value, ctx) : undefined,
    dec: (wire, ctx, trap) => wire === undefined ? undefined : codec.dec(wire, ctx, trap),
}];
const DESTINATIONS = ['level teleporter', 'magic portal', 'trap door', 'hole'], PITS = ['pit', 'spiked pit'];
export const TRAP = fields({
    destinationPosition: typed(['teleportation trap'], '', {
        enc: trap => { const d = trap.teledest?.x >= 0 ? trap.teledest : trap.launch; return d?.x >= 0 ? point.enc(d) : undefined; },
        dec: (wire, ctx, trap) => { trap.launch = trap.teledest = point.dec(wire); },
    }),
    adjacentPitMask: typed(PITS, 'conjoined', int),
    noteIndex: typed(['squeaky board'], 'tnote', {
        enc: int.enc,
        dec: wire => {
            const note = int.dec(wire);
            if (note < 0 || note > 11) throw new RangeError('squeaky board noteIndex out of range 0..11');
            return note;
        },
    }),
    id: ["", coordId('trap', 'tx', 'ty')],
    position: ["", coord('tx', 'ty')],
    type: ["ttyp", trapKey],
    launchPosition: typed(['rolling boulder trap'], 'launch', point),
    secondaryLaunchPosition: typed(['rolling boulder trap'], 'launch2', point),
    destinationLevel: ["", {
        enc: trap => DESTINATIONS.includes(trapKey.enc(trap.ttyp)) && trap.dst?.dlevel > 0 ? levelId.enc(trap.dst) : null,
        dec: (wire, ctx, trap) => { trap.dst = wire ? levelId.dec(wire) : { dnum: -1, dlevel: -1 }; },
    }],
    seen: ["tseen", flag],
    triggeredOnce: ["once", flag],
    madeByHero: ["madeby_u", flag]
});
export const TRAP_SHELL = () => ({ vl: {}, launch: { x: -1, y: -1 }, teledest: { x: -1, y: -1 }, tnote: 0, conjoined: 0,
    launch_otyp: 0, launch2: { x: 0, y: 0 }, ntrap: null });

/** 9.2 — text and remembered are the visible suffixes; `off` characters before them were wiped. */
const recoverableText = (visibleSuffix, hidden) => ({
    enc: engr => engr[hidden] > 0 || engr[hidden + '_explicit'] ? nativeText.enc(engr_text_prefix(engr, hidden) + engr[visibleSuffix]) : undefined,
    dec: (wire, ctx, engr) => {
        const saved = wire === undefined ? '' : nativeText.dec(wire);
        engr[hidden] = wire === undefined ? 0 : saved.length - engr[visibleSuffix].length;
        engr[hidden + '_prefix'] = saved.slice(0, engr[hidden]);
        // A prefix forces emission until level save re-exposes it. Only an
        // explicitly equal value needs a separate presence marker.
        engr[hidden + '_explicit'] = wire !== undefined && !engr[hidden];
    },
});
export const ENGRAVING = fields({
    id: ["", coordId('engraving', 'engr_x', 'engr_y')],
    position: ["", coord('engr_x', 'engr_y')],
    type: ["engr_type", choice(["none","dust","engraving","burn","mark","blood","headstone"])],
    completionMove: ["engr_time", int64],
    actualText: ["text", nativeText],
    rememberedText: ["remembered", nativeText],
    pristineText: ["pristine", nativeText],
    guardsObjects: ["guardobjects", flag],
    wipeproof: ["nowipeout", flag],
    read: ["eread", flag],
    revealed: ["erevealed", flag],
    recoverableText: ["", recoverableText('text', 'off')],
    recoverableRememberedText: ["", recoverableText('remembered', 'remembered_off')]
});
// Water and Air store the inclusive bounce limits. The ordinary 80 x 21
// map has outer x = 3..78, y = 1..20, so the wire uses x = 4..77, y = 2..19.
// Expand by one when restoring the runtime rectangle, including stored levels.
const decodeBubbles = ({ bounds, bubbles, order }) => ({
    xmin: bounds.lowX - 1, ymin: bounds.lowY - 1, xmax: bounds.highX + 1, ymax: bounds.highY + 1,
    records: order.map(id => bubbles[id]).map(bubble => ({ x: bubble.origin[0], y: bubble.origin[1], ...bubble.velocity, bm: [bubble.width, bubble.height, ...bubble.rows] })),
});
const WATER_LEVEL_DEFAULT_BOUNDS = { lowX: 4, highX: 77, lowY: 2, highY: 19 };
export const waterLevel = {
    enc: (water, saved = null) => {
        const { xmin, ymin, xmax, ymax, records, hero } = saved || bubbles_state();
        const id = i => `bubble:${i + 1}`;
        const bounds = xmin != null && xmax != null
            ? { lowX: xmin + 1, highX: xmax - 1, lowY: ymin + 1, highY: ymax - 1 }
            : WATER_LEVEL_DEFAULT_BOUNDS;
        return {
            kind: water ? 'water bubbles' : 'air clouds',
            bounds,
            // bm is C's bitmap: width, height, then one row of bits per line
            bubbles: mapEntries(records, (bubble, i) => [id(i), { id: id(i), origin: [bubble.x, bubble.y], velocity: { dx: bubble.dx | 0, dy: bubble.dy | 0 },
                width: bubble.bm[0], height: bubble.bm[1], rows: bubble.bm.slice(2, 2 + bubble.bm[1]) }]),
            order: records.map((_, i) => id(i)), heroSteeringBubble: saved || hero < 0 ? null : id(hero),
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
    kind: ["kind", vocabulary.timerKind],
    action: ["func_index", vocabulary.timerAction],
    target: ["", {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
        : { level: ctx.timerLevels.get(timer), position: [timer.arg.a_long >>> 16, timer.arg.a_long & 0xffff] },
        dec: (wire, ctx, timer) => {
            const target = wire.$ref && objectRef.dec(wire, ctx);   // C's `anything` is a union: the port mirrors both views
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null } : { a_long: wire.position[0] << 16 | wire.position[1] };
        },
    }]
});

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
            id: hero ? 'light:hero' : `light:${entityId(isObject ? 'object' : 'monster', target)}`,
            target: hero ? null : (isObject ? objectRef : monsterRef).enc(target, ctx),
            radius: light.range, heroAttached: hero,
        };
    },
    dec: (wire, ctx) => {
        const isObject = wire.target?.$ref.includes('/objects/');
        const target = wire.heroAttached ? ctx.game.youmonst : (isObject ? objectRef : monsterRef).dec(wire.target, ctx);
        return { type: isObject ? LS_OBJECT : LS_MONSTER, id: { a_obj: target, a_monst: target }, range: wire.radius, flags: 0, x: 0, y: 0, next: null };
    },
};

/** 9.7 — a gas cloud; C's remaining ttl is written as the move it expires on. */
const REG_HERO_INSIDE = 1, REG_NOT_HEROS = 2;
const REGION = fields({
    kind: ["", constant('gas cloud')],
    rectangles: ["rects", listOf(rect)],
    attachment: ["", {
        enc: (record, ctx) => record.attach_2_u ? { kind: 'hero' }
        : record.attach_2_m ? { kind: 'monster', monster: monsterRef.enc(ctx.monsters.get(record.attach_2_m), ctx) } : { kind: 'none' },
        dec: (wire, ctx, record) => {
            record.attach_2_u = wire.kind === 'hero';
            record.attach_2_m = wire.monster ? Number(wire.monster.$ref.split(':').pop()) : 0;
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
    monstersInside: ["", countedList('monsters', 'n_monst', prefixed('monster'), { setCount: true })],
    monsterRosterCapacity: ["", {
        enc: (record, ctx) => ctx.current ? record.max_monst : record.n_monst,
        dec: (wire, ctx, record) => { record.max_monst = wire ?? record.n_monst; },
    }],
    visible: ["visible", bool],
    displaySymbol: ["", {
        enc: record => record.arg.a_int > 0 ? 'poison cloud' : 'cloud',
        dec: (wire, ctx, record) => { record.glyph = cmap_to_glyph(mapSymbol.dec(wire)); },
    }],
    damage: ["arg.a_int", int]
});
export const region = {
    enc: (reg, ctx) => encode(REGION, reg, ctx),
    dec: (wire, ctx) => {
        // region.c callback table: a gas cloud has only inside_gas_cloud (0) and expire_gas_cloud (1)
        const reg = decode(REGION, { player_flags: 0, expire_f: 1, can_enter_f: -1, enter_f: -1, can_leave_f: -1, leave_f: -1, inside_f: 0 }, wire, ctx);
        const bound = (pick, side) => pick(...reg.rects.map(record => record[side]));
        reg.bounding_box = { lx: bound(Math.min, 'lx'), ly: bound(Math.min, 'ly'), hx: bound(Math.max, 'hx'), hy: bound(Math.max, 'hy') };
        reg.nrects = reg.rects.length;
        return reg;
    },
};

// Keep each exclusion as one record. The level's chain already carries
// the partition and order produced by construction or permutation.
const exclusion = fields({
    type: ["zonetype", choice(["down stair","up stair","portal","branch","teleport","up teleport","down teleport","monster generation"])],
    rectangle: ["", rect]
});
export const exclusions = listOf(recordCodec(exclusion));
