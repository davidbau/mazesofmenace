import {
    alignMask, bool, choicePairs, coord, coordId, enums, fieldsOf, highestPriorityFlag, flag, levelId, linked,
    mapSymbol, moduleObjectTypeByKey, monsterKey, objectKey, objectSlot, objectType, record, ROOMOFFSET,
    roomNumber, terrain, vocabulary,
} from './livesnap_codecs.js';
import { remembered_glyph_cell as remember, WALL_NAMES } from './display.js';
import './mkmaze.js';
import './region.js';
import './mklev.js';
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
    dec: wire => (TERRAIN_FLAGS[wire.terrain] ?? []).reduce((flags, [field, fieldMask, codec]) => {
        const decoded = codec.dec(wire[field] ?? null);
        const fieldBits = decoded === true ? fieldMask : decoded & fieldMask;
        return flags | fieldBits;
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

// ── remembered and drawn glyphs ────────────────────────────────────────────
// The port keeps a glyph as a descriptor {cls, cmap | otyp, corpsenm, female,
// objpile | pm, kind | trap | level}; the wire names the same facts.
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

const trapKey = vocabulary.trap;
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
