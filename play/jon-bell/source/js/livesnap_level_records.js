import {
    idNum, bool, choice, constant, coord, coordId, sliceToCountOnExport, decode, derived, encode, fields,
    fieldsOf, flag, int, int64, levelId, linked, listOf, mapEntries, mapSymbol, maskBit, monsterRef, nativeText,
    objectRef, orNull, point, prefixed, record, recordOf, text, vocabulary,
} from './livesnap_codecs.js';
import { savedVaultCorridorTerrain } from './livesnap_map_glyphs.js';
import { bubbles_state } from './mkmaze.js';
import { cmap_to_glyph } from './region.js';
import { engr_text_prefix } from './mklev.js';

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

const trapKey = vocabulary.trap;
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
const TIMER_X_SHIFT = 16, TIMER_Y_MASK = 0xffff;
export const TIMER = fields({
    id: ["tid", prefixed('timer')],
    deadline: ["timeout", int64],
    kind: vocabulary.timerKind,
    action: ["func_index", vocabulary.timerAction],
    target: ["", {
        enc: (timer, ctx) => timer.kind === TIMER_OBJECT ? objectRef.enc(timer.arg.a_obj, ctx)
            : { level: ctx.timerLevels.get(timer),
                position: [timer.arg.a_long >>> TIMER_X_SHIFT, timer.arg.a_long & TIMER_Y_MASK] },
        dec: (wire, ctx, timer) => {
            const target = wire.$ref && objectRef.dec(wire, ctx);
            timer.arg = target ? { a_obj: target, a_monst: target, a_long: null }
                : { a_long: (wire.position[0] << TIMER_X_SHIFT) | wire.position[1] };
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
