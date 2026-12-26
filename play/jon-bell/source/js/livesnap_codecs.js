// Field tables pair a wire name with a path in the native owner and a
// codec. Declarations give the wire order explicitly. encode reads paths
// and decode writes them back. An empty path passes the whole owner for
// multi-field conversions.
//
// Scalar codecs convert values directly. Registry codecs translate indexes
// to portable names, including module types. Live entity references need
// the bundle context from livesnap.js to find owners on export and shared
// shells on import. A historical id alone creates no live entity.
// A codec can return undefined to omit an inapplicable field. For values
// actually encoded, livesnap_defaults.js removes only declared defaults
// after the bundle is assembled. It expands them before decode.

import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { frameTextUtf8 } from './frame_utf8.js';
import { NH, game, listNodes, ext } from './runtime.js';
import { ledger_no } from './dungeon.js';

export { registry };
export const enums = registry.enums;

/** Native UTF-8 byte buffers become Unicode wire strings without normalization. */
export const nativeText = {
    enc: value => {
        const bytes = value ?? '', wire = frameTextUtf8(bytes);
        return wire === bytes ? wire : Object.assign(new String(wire), { bytes });
    },
    // U+FFFD usually stood for one invalid byte. Keep its C length with a lone continuation byte.
    dec: wire => wire?.bytes
        ?? String.fromCharCode(...new TextEncoder().encode(wire ?? '')).replaceAll('\xef\xbf\xbd', '\xbf'),
};

/** Registry data for a native object type or a module's native template.
* Appearance-only slots leave gaps, so look up cIndex explicitly. */
export const objectType = index => enums.object.find(entry => entry.cIndex === index);
export const moduleObjectTypeByKey = key => Object.values(ext.types.objects).find(type => moduleKey(type) === key);

export const mapEntries = (items, transform) => Object.fromEntries(items.map(transform));
export const idNum = id => Number(id.slice(id.lastIndexOf(':') + 1));
export const refPart = (ref, current = 'global') => ref?.$ref?.split('#')[0] || current;
export const cellXY = index => [index % NH.COLNO, Math.floor(index / NH.COLNO)];
export const pick = (source, fields) => mapEntries(fields, key => [key, source[key]]);
export const definedFields = (source, fields) => pick(source, fields.filter(key => source[key] !== undefined));
export const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function forEachCell(grid, startX, visit, afterRow) {
    for (let y = 0; y < NH.ROWNO; y++) {
        for (let x = startX; x < NH.COLNO; x++)
            visit(grid[x][y], y * NH.COLNO + x, x, y);
        afterRow?.(y);
    }
}

// Each declaration pairs a wire key with [nativePath, codec, wireDefault?], or a bare codec
// when the wire key equals the native field name. A wire default is omitted on export and
// restored before decode (livesnap_defaults.js); withDefault separately supplies a native
// value when the game has none. An optional prefix prepends `${prefix}.` to non-empty paths.
export function fields(declarations, prefix = '') {
    return Object.entries(declarations).map(([wire, spec]) => {
        const [raw, codec, wireDefault = codec.wireDefault] = Array.isArray(spec) ? spec : [wire, spec];
        return [wire, prefix && raw ? `${prefix}.${raw}` : raw, codec, wireDefault];
    });
}

// A table can share one scalar codec (and optional wire default) without repeating it:
// `true` uses the wire key as the native path; strings name another path;
// tuples or bare codecs override the shared codec.
export const fieldsOf = (codec, declarations, prefix, wireDefault) => fields(
    mapEntries(Object.entries(declarations), ([wire, spec]) =>
        [wire, spec === true ? [wire, codec, wireDefault] : typeof spec === 'string' ? [spec, codec, wireDefault] : spec]),
    prefix);
export const recordOf = (codec, declarations, prefix, wireDefault) => record(fieldsOf(codec, declarations, prefix, wireDefault));

// Most rows name a direct field; avoid allocating a path array for each entity.
function readPath(owner, path) {
    if (!path) return owner;
    return path.includes('.') ? path.split('.').reduce((target, key) => target?.[key], owner) : owner?.[path];
}
function writePath(owner, path, value) {
    if (!path.includes('.')) { owner[path] = value; return; }
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((target, key) => target[key] ??= {}, owner)[last] = value;
}

// Restore the supplied order of an ordered set after reading native flags.
// New entries follow in their native traversal order. Only sort fresh rows.
// Symbol tables also use the saved keys to identify explicit zero overrides.
export const orderedSet = (codec, path, key = value => value) => ({
    enc: (value, ctx, owner) => {
        const saved = readPath(owner, path) ?? [];
        const rows = codec.enc(value, saved);
        const order = [...saved, ...rows.map(key)];
        return rows.sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)));
    },
    dec: (rows, ctx, owner) => {
        const value = codec.dec(rows, ctx, owner);
        writePath(owner, path, rows.map(key));
        return value;
    },
});

/**
* Walk `table` in order, reading each `path` from `owner` (or `owner` itself when
* `path === ''`) and omitting keys whose codec returns `undefined`.
*/
export function encode(table, owner, ctx) {
    const wire = {};
    for (const [name, path, codec] of table) {
        const value = codec.enc(readPath(owner, path), ctx, owner);
        if (value !== undefined) wire[name] = value;
    }
    return wire;
}

/**
* Walk `table` in order, decoding `wire[name]` into `owner`. Passes the current
* value at `path` as the 4th arg so nested `record()`/`coord()` codecs can populate in place.
*/
export function decode(table, owner, wire, ctx) {
    for (const [name, path, codec] of table) {
        const value = codec.dec(wire[name], ctx, owner, readPath(owner, path));
        if (path && value !== undefined) writePath(owner, path, value);
    }
    return owner;
}

// ── scalars ──────────────────────────────────────────────────────────────
export const int = { enc: value => Number(value ?? 0), dec: value => value };
/** Portable booleans default to false. A row can override that wire default.
 * A C bitfield stays numeric on decode (native code compares it with 0 or 1). */
export const flag = { wireDefault: false, enc: value => !!value, dec: Number };
/** An option or flag the port keeps as true or false. */
export const bool = { wireDefault: false, enc: value => !!value, dec: wire => wire };
/** A JS string, already in the form used on the wire. */
export const text = { enc: value => value ?? '', dec: value => value };
/** A single ASCII code (0 when absent) encoded as a 0-or-1-character string. */
export const charCodeOrEmpty = { enc: value => value ? String.fromCharCode(value) : '', dec: wire => wire.charCodeAt(0) || 0 };
/** A C long or unsigned long, as a decimal string. */
export const int64 = { enc: value => String(BigInt(Math.trunc(int.enc(value)))), dec: int.enc };
/** A value the port keeps as-is and the wire keeps as-is. */
export const same = { enc: value => value, dec: value => value };
/** Derived wire fields have no independent value to restore. */
export const derived = enc => ({ enc, dec: () => {} });
export const constant = value => derived(() => value);
/** A null wire value decodes to the native sentinel. Omitting it
*  leaves the field absent (decode skips undefined). */
export const orNull = (codec, none) => ({
    ...codec,
    enc: (value, ...args) => value == null || value === none ? null : codec.enc(value, ...args),
    dec: (wire, ...args) => wire === null ? none : codec.dec(wire, ...args),
});
export const optionalText = orNull(nativeText);
/** `codec`, reading a field the port has not set yet as `initial`. */
export const withDefault = (codec, initial) => ({ ...codec, enc: (value, ...rest) => codec.enc(value ?? initial, ...rest) });
export const trueByDefault = withDefault(bool, true);
/** Keep the regular decoder, but substitute a wire value for unknown native codes. */
export const withFallback = (codec, fallback) => ({ enc: value => codec.enc(value) ?? fallback, dec: codec.dec });
// Autopickup keeps a null head for an empty list. Other fields keep an array.
export const listOf = (codec, { emptyAsNull } = {}) => ({
    enc: (value, ctx, owner) => [...value ?? []].map(item => codec.enc(item, ctx, owner)),
    dec: (wire, ctx, owner) => emptyAsNull && !wire.length ? null : wire.map(item => codec.dec(item, ctx, owner)),
});
/** A nested record whose fields are `table` rows read from the same owner. */
export function record(declarations, make = null) {
    const table = Array.isArray(declarations) ? declarations : fields(declarations);
    return {
        enc: (owner, ctx) => encode(table, owner ?? {}, ctx),
        dec: (wire, ctx, owner, target) => decode(table, make ? make() : target ?? {}, wire, ctx),
    };
}
/** A [x, y] pair kept in two fields of the owner. */
export const coord = (x = 'x', y = 'y') => ({
    enc: owner => [owner?.[x] | 0, owner?.[y] | 0],
    dec: (wire, ctx, owner, target) => { target[x] = wire[0]; target[y] = wire[1]; },
});
/** A {x, y} object of its own. */
export const point = { enc: coord().enc, dec: wire => ({ x: wire[0], y: wire[1] }) };
// For exclusive states, the first matching bit in declaration order wins.
export const highestPriorityFlag = (bits, fallback) => ({
    enc: mask => Object.keys(bits).find(name => mask & bits[name]) ?? fallback,
    dec: name => bits[name] ?? 0,
});
/** One boolean in a shared mask. Decode accumulates bits over preceding
* rows (or the shell's initial value). Some native bits mean the inverse. */
export const maskBit = (bit, whenSet = true) => ({
    enc: mask => !!(mask & bit) === whenSet,
    dec: (wire, ctx, owner, mask) => mask | (!!wire === whenSet ? bit : 0),
});
/** Named booleans packed into a mask. As with maskBit, keep bits from earlier rows. */
export const bitFlags = pairs => ({
    wireDefaults: Object.fromEntries(pairs.map(([key]) => [key, false])),
    enc: mask => mapEntries(pairs, ([key, bit]) => [key, !!(mask & bit)]),
    dec: (wire, ctx, owner, mask = 0) => pairs.reduce((bits, [key, bit]) => bits | (wire[key] && bit), mask),
});
/** A prefix-counted array (`owner[list].slice(0, owner[count])`), optionally setting count or padding on decode. */
export const sliceToCountOnExport = (list, encodedCountField, item, { setCount = false, padOnImportTo = 0, empty = null } = {}) => ({
    enc: (owner, ctx) => (owner[list] ?? []).slice(0, owner[encodedCountField] | 0).map(value => item.enc(value, ctx)),
    dec: (wire, ctx, owner) => {
        const items = wire.map(value => item.dec(value, ctx));
        owner[list] = padOnImportTo ? Array.from({ length: padOnImportTo }, (_, i) => items[i] ?? empty()) : items;
        if (setCount) owner[encodedCountField] = items.length;
    },
});
/** A field on the row owner mirrored at a second path rooted at the game. */
export const dualSync = (ownerPath, gamePath, codec) => ({
    enc: (owner, ctx) => codec.enc(readPath(owner, ownerPath) || readPath(ctx.game, gamePath), ctx),
    dec: (wire, ctx, owner) => { const value = codec.dec(wire, ctx); writePath(owner, ownerPath, value); writePath(ctx.game, gamePath, value); },
});

// ── registry and enum codecs ─────────────────────────────────────────────
/** An inline vocabulary, in the order of its port values. */
export function choice(keys, values = keys.map((_, i) => i), initial = values[0]) {
    const cmp = value => typeof value === 'boolean' ? Number(value) : value;
    const toKey = new Map(values.map((value, i) => [cmp(value), keys[i]]));
    const toValue = new Map(keys.map((key, i) => [key, values[i]]));
    return {
        enc: value => toKey.get(cmp(value ?? initial)),
        dec: wire => { if (!toValue.has(wire)) throw new Error(`livesnap: unknown enum value "${wire}"`); return toValue.get(wire); },
        keys, toKey, toValue,
    };
}
export const choicePairs = (pairs, initial = pairs[0][1]) =>
    choice(pairs.map(([key]) => key), pairs.map(([, value]) => value), initial);
const numberedChoice = (keys, first, initial) => choice(keys, keys.map((_, i) => first + i), initial);
export const vocabulary = buildVocabulary();
vocabulary.pantheon = vocabulary.role;

/** A ruleset enum extended by modules as mod:<content id> keys. */
function extended(kind, index) {
    const entries = enums[kind];
    const base = choice(entries.map(entry => entry.key), entries.map((entry, index) => entry.cValue ?? entry.cIndex ?? index), 0);
    // The host replaces its tables on load, so look up the live one each time.
    const added = () => Object.values(ext.types[kind + 's']).map(type => [type[index], type]);
    return {
        ...base,
        enc: value => base.toKey.get(value) ?? moduleKey(added().find(([val]) => val === value)?.[1]),
        dec: wire => base.toValue.get(wire) ?? added().find(([, type]) => moduleKey(type) === wire)[0],
        /** Every [key, port value] of the game: the ruleset's, then the modules'. */
        all: () => [...base.toValue, ...added().map(([val, type]) => [moduleKey(type), val])],
    };
}
export const moduleKey = type => type && `mod:${type.id}`;
export const monsterKey = extended('monster', 'mndx');
export const artifactKey = extended('artifact', 'index');
export const species = orNull(monsterKey, -1);
export const terrain = vocabulary.terrain;
export const mapSymbol = vocabulary.mapSymbol;
/** C's AM_* mask (align.h Amask2align). */
export const alignMask = choice(vocabulary.alignment.keys, [4, 2, 1, 0], 0);
/** Every slot of the object table: object types and appearance-only slots. */
export const objectKey = choice(enums.object.map(entry => entry.key), enums.object.map(entry => entry.cIndex), 0);
const looks = vocabulary.objectAppearance;
export const objectSlot = {
    enc: value => objectKey.toKey.get(value) ?? looks.toKey.get(value),
    dec: wire => objectKey.toValue.get(wire) ?? looks.toValue.get(wire),
};
/** The keys of the set bits of a mask, in registry order. */
export const bitNames = name => {
    const bits = vocabulary[name];
    return {
        enc: value => [...bits.toValue].filter(([, bit]) => value & bit).map(([key]) => key),
        dec: wire => wire.reduce((mask, key) => mask | bits.dec(key), 0),
    };
};

// ── identities ───────────────────────────────────────────────────────────
/** A dungeon's name in a record: a branch a module replaces keeps Sokoban's (FIELDS.md 4.1.1). */
export const dungeonName = dnum => ext.branch() && dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[dnum].dname;
/** A numeric id formatted as "<prefix>:<n>". */
export const prefixed = p => ({ enc: value => `${p}:${value}`, dec: wire => Number(wire.slice(p.length + 1)) });
/** A coordinate-derived id "<prefix>:<x>:<y>" (discarded on decode; position holds x/y). */
export const coordId = (p, x, y) => derived(owner => `${p}:${owner[x]}:${owner[y]}`);
/** A d_level; a level that was never set (dlevel 0) is null. */
export const levelId = {
    enc: value => value?.dlevel ? `level:${ledger_no(value)}` : null,
    dec: wire => wire === null ? { dnum: 0, dlevel: 0 } : ledgerLevel(idNum(wire)),
};
export function ledgerLevel(ledger) {
    const dnum = game.dungeons.findLastIndex(dgn => dgn.ledger_start < ledger);
    return { dnum, dlevel: ledger - game.dungeons[dnum].ledger_start };
}
/** A plain "<kind>:<number>" identity. Zero means null. */
export const idOrNull = kind => orNull(prefixed(kind), 0);
/**
* A JSON Pointer `$ref` to an object or monster record (FIELDS.md 0 & 3.1).
* Export writes `#/entities/<kind>s/<id>` within the same part (`ctx.part`), or
* `<partId>#/entities/<kind>s/<id>` across parts using `ctx.owners`.
* Import calls `ctx.resolveEntity(kind, id)` which lazily creates a shared shell on first
* mention so forward references and cycles share the same object.
*/
const entityRef = kind => ({
    enc: (value, ctx) => {
        if (!value) return null;
        const part = ctx.owners.get(value);
        if (part === undefined) return null;    // freed with its level: C nulled the pointer (save.c:783-794)
        return { $ref: `${part === ctx.part ? '' : part}#/entities/${kind}s/${entityId(kind, value)}` };
    },
    dec: (wire, ctx) => wire === null ? null : ctx.resolveEntity(kind, wire.$ref.slice(wire.$ref.lastIndexOf('/') + 1)),
});
export const objectRef = entityRef('object'), monsterRef = entityRef('monster');
export const entityId = (kind, e) => `${kind}:${kind === 'object' ? e.o_id : e.m_id}`;
/** Link an array of nodes in place via `next` and return its head (or null if empty). */
export function linkList(nodes, next = 'next') {
    nodes.forEach((n, i) => { n[next] = nodes[i + 1] ?? null; });
    return nodes[0] ?? null;
}
/** A linked list (its head) as an array of `codec` records. */
export const linked = (codec, next = 'next') => ({
    enc: (head, ctx) => listNodes(head, next).map(n => codec.enc(n, ctx)),
    dec: (wire, ctx) => linkList(wire.map(value => codec.dec(value, ctx)), next),
});
/** A chain of entities (nobj, nmon, ...) as an array of ids, head first. */
export const chain = (kind, next) => linked({
    enc: entity => entityId(kind, entity),
    dec: (id, ctx) => ctx.resolveEntity(kind, id),
}, next);
export const objChain = chain('object', 'nobj'), monChain = chain('monster', 'nmon');
/** A native room number, biased by ROOMOFFSET, as an unbiased room id. */
export const ROOMOFFSET = 3;
export const roomNumber = { enc: value => `room:${value - ROOMOFFSET}`, dec: wire => idNum(wire) + ROOMOFFSET };
/** urooms-style strings: one character per room, code = room number + ROOMOFFSET. */
export const roomString = {
    enc: value => [...(value ?? '')].map(ch => roomNumber.enc(ch.charCodeAt(0))),
    dec: wire => wire.map(id => String.fromCharCode(roomNumber.dec(id))).join(''),
};

// ── static wire vocabularies ─────────────────────────────────────────────
function buildVocabulary() {
    return {
        objectAppearance: choice([
            "scroll appearance: FOOBIE BLETCH", "scroll appearance: TEMOV", "scroll appearance: GARVEN DEH",
            "scroll appearance: READ ME", "scroll appearance: ETAOIN SHRDLU", "scroll appearance: LOREM IPSUM",
            "scroll appearance: FNORD", "scroll appearance: KO BATE", "scroll appearance: ABRA KA DABRA",
            "scroll appearance: ASHPD SODALG", "scroll appearance: ZLORFIK", "scroll appearance: GNIK SISI VLE",
            "scroll appearance: HAPAX LEGOMENON", "scroll appearance: EIRIS SAZUN IDISI",
            "scroll appearance: PHOL ENDE WODAN", "scroll appearance: GHOTI",
            "scroll appearance: MAPIRO MAHAMA DIROMAT", "scroll appearance: VAS CORP BET MANI",
            "scroll appearance: XOR OTA", "scroll appearance: STRC PRST SKRZ KRK", "wand appearance: forked",
            "wand appearance: spiked", "wand appearance: jeweled",
        ], [344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 435, 436, 437], 0),
        objectClass: numberedChoice([
            "strange object", "weapon", "armor", "ring", "amulet", "tool", "food", "potion", "scroll", "spellbook",
            "wand", "coin", "gem", "rock", "iron ball", "chain", "venom",
        ], 1, 0),
        material: choice([
            "mysterious", "liquid", "wax", "organic", "flesh", "paper", "cloth", "leather", "wooden", "bone",
            "dragonhide", "iron", "metal", "copper", "silver", "gold", "platinum", "mithril", "plastic", "glass",
            "gemstone", "stone",
        ]),
        mapSymbol: choice([
            "solid stone", "vertical wall", "horizontal wall", "top left corner wall", "top right corner wall",
            "bottom left corner wall", "bottom right corner wall", "cross wall", "tuwall", "tdwall", "tlwall",
            "trwall", "no door", "vertical open door", "horizontal open door", "vertical closed door",
            "horizontal closed door", "iron bars", "tree", "floor of a room", "dark part of a room",
            "engraving in a room", "dark corridor", "lit corridor", "engraving in a corridor", "up stairs",
            "down stairs", "up ladder", "down ladder", "branch staircase up", "branch staircase down",
            "branch ladder up", "branch ladder down", "altar", "grave", "throne", "sink", "fountain", "pool", "ice",
            "molten lava", "wall of lava", "vertical open drawbridge", "horizontal open drawbridge",
            "vertical closed drawbridge", "horizontal closed drawbridge", "air", "cloud", "water", "arrow trap",
            "dart trap", "falling rock trap", "squeaky board", "bear trap", "land mine", "rolling boulder trap",
            "sleeping gas trap", "rust trap", "fire trap", "pit", "spiked pit", "hole", "trap door",
            "teleportation trap", "level teleporter", "magic portal", "web", "statue trap", "magic trap",
            "anti magic trap", "polymorph trap", "vibrating square", "trapped door", "trapped chest",
            "vertical beam", "horizontal beam", "left slant beam", "right slant beam", "dig beam", "flash beam",
            "boom left", "boom right", "shield1", "shield2", "shield3", "shield4", "poison cloud", "valid position",
            "swallow top left", "swallow top center", "swallow top right", "swallow middle left",
            "swallow middle right", "swallow bottom left", "swallow bottom center", "swallow bottom right",
            "explosion top left", "explosion top center", "explosion top right", "explosion middle left",
            "explosion middle center", "explosion middle right", "explosion bottom left", "explosion bottom center",
            "explosion bottom right",
        ]),
        terrain: choice([
            "stone", "vertical wall", "horizontal wall", "top-left corner wall", "top-right corner wall",
            "bottom-left corner wall", "bottom-right corner wall", "cross wall", "tee-up wall", "tee-down wall",
            "tee-left wall", "tee-right wall", "drawbridge wall", "tree", "secret door", "secret corridor", "pool",
            "moat", "water", "drawbridge up", "lava pool", "lava wall", "iron bars", "door", "corridor", "room",
            "stairs", "ladder", "fountain", "throne", "sink", "grave", "altar", "ice", "drawbridge down", "air",
            "cloud",
        ]),
        trap: choice([
            "none", "arrow trap", "dart trap", "falling rock trap", "squeaky board", "bear trap", "land mine",
            "rolling boulder trap", "sleeping gas trap", "rust trap", "fire trap", "pit", "spiked pit", "hole",
            "trap door", "teleportation trap", "level teleporter", "magic portal", "web", "statue trap",
            "magic trap", "anti-magic field", "polymorph trap", "vibrating square", "trapped door memory",
            "trapped chest memory",
        ]),
        roomType: choice([
            "ordinary room", "themed room", "court", "swamp", "vault", "beehive", "morgue", "barracks", "zoo",
            "Delphi", "temple", "leprechaun hall", "cockatrice nest", "anthole", "shop base", "armor shop",
            "scroll shop", "potion shop", "weapon shop", "food shop", "ring shop", "wand shop", "tool shop",
            "book shop", "health food shop", "candle shop",
        ]),
        property: numberedChoice([
            "fire resistance", "cold resistance", "sleep resistance", "disintegration resistance",
            "shock resistance", "poison resistance", "acid resistance", "stoning resistance", "drain resistance",
            "sickness resistance", "invulnerability", "magic resistance", "stunned", "confusion", "blindness",
            "deafness", "fatal sickness", "petrification", "strangulation", "vomiting", "slippery fingers",
            "sliming", "hallucination", "hallucination resistance", "fumbling", "wounded legs", "sleepiness",
            "voracious hunger", "see invisible", "telepathy", "warning", "warning of monster type",
            "warning of undead", "automatic searching", "clairvoyance", "infravision", "monster detection",
            "light-induced blindness resistance", "adornment", "invisibility", "displacement", "stealth",
            "aggravate monster", "conflict", "jumping", "teleportation", "teleport control", "levitation", "flying",
            "water walking", "swimming", "magical breathing", "pass through walls", "slow digestion",
            "half spell damage", "half physical damage", "hit point regeneration", "energy regeneration",
            "protection", "protection from shape changers", "polymorph", "polymorph control", "unchanging", "speed",
            "reflection", "free action", "fixed abilities", "life saving",
        ], 1, 0),
        skill: choice([
            "no skill", "dagger", "knife", "axe", "pick-axe", "short sword", "broadsword", "long sword",
            "two-handed sword", "saber", "club", "mace", "morning star", "flail", "hammer", "quarterstaff",
            "polearms", "spear", "trident", "lance", "bow", "sling", "crossbow", "dart", "shuriken", "boomerang",
            "whip", "unicorn horn", "attack spells", "healing spells", "divination spells", "enchantment spells",
            "clerical spells", "escape spells", "matter spells", "bare handed combat", "two weapon combat", "riding",
        ]),
        role: choice([
            "archeologist", "barbarian", "caveman", "healer", "knight", "monk", "priest", "rogue", "ranger",
            "samurai", "tourist", "valkyrie", "wizard",
        ]),
        race: choice(["human", "elf", "dwarf", "gnome", "orc"]),
        alignment: choice(["lawful", "neutral", "chaotic", "unaligned"], [1, 0, -1, -128], 0),
        gender: choice(["male", "female", "neuter", "unspecified"]),
        commandRunMode: choice(["none", "run past interest", "rush straight", "rush to interest", "automatic travel"], [0, 1, 2, 3, 8], 0),
        arrivalMode: choice([
            "random location", "approximate coordinates", "exact coordinates", "up stairs", "down stairs",
            "up ladder", "down ladder", "branch stairs", "magic portal", "with hero",
        ]),
        migrationTrait: choice(["undead", "werecreature", "human", "elf", "dwarf", "gnome", "orc", "demon", "giant"], [2, 4, 8, 16, 32, 64, 128, 256, 8192], 0),
        monsterSpeed: choice(["slowed", "normal", "fast"]),
        roomMembershipSearch: choice(["diagonal neighbors", "all neighbors"], [1, 2], 0),
        drawbridgeDirection: choice(["north", "south", "east", "west"]),
        drawbridgeSubstrate: choice(["moat", "lava", "ice", "floor"], [0, 4, 8, 16], 0),
        ladderDirection: choice(["up", "down"], [1, 2], 0),
        iceOrigin: choice(["pool", "moat"], [8, 16], 0),
        timerKind: choice(["level", "object"], [1, 3], 0),
        timerAction: choice([
            "rot organic", "rot corpse", "revive monster", "zombify monster", "burn object", "hatch egg",
            "transform figurine", "shrink glob", "melt ice",
        ]),
        gameLogAttribute: choice([
            "wish", "achievement", "unique monster", "divine gift", "life saving", "conduct", "artifact", "genocide",
            "killed pet", "alignment", "ascension dump", "game dump", "minor achievement", "spoiler", "dump only",
            "debug",
        ], [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768], 0),
        tinPreparation: choice([
            "rotten", "homemade", "soup", "french fried", "pickled", "boiled", "smoked", "dried", "deep fried",
            "szechuan", "broiled", "stir fried", "sauteed", "candied", "pureed",
        ]),
        candyWrapper: numberedChoice([
            "Apollo", "Moon Crunchy", "Snacky Cake", "Chocolate Nuggie", "The Small Bar", "Crispy Yum Yum",
            "Nilla Crunchie", "Berry Bar", "Choco Nummer", "Om-nom", "Fruity Oaty", "Wonka Bar",
        ], 1, 0),
        sicknessKind: choice(["food poisoning", "illness"], [1, 2], 0),
        handedness: choice(["left-handed", "right-handed"]),
        color: choice([
            "black", "red", "green", "brown", "blue", "magenta", "cyan", "gray", "no color", "orange",
            "bright green", "yellow", "bright blue", "bright magenta", "bright cyan", "white",
        ]),
        burden: choice(["unencumbered", "burdened", "stressed", "strained", "overtaxed", "overloaded"]),
        runDisplayMode: choice(["teleport", "run", "walk", "crawl"]),
        menuStyle: choice(["traditional", "combination", "full", "partial"]),
        lootSort: choice(["none", "loot", "full"]),
        discoverySort: choice(["discovery order", "loot order", "alphabetical within class", "alphabetical across classes"]),
        vanquishedSort: choice([
            "traditional monster level", "monster difficulty", "alphabetical with uniques separate",
            "alphabetical with uniques intermixed", "monster class high-to-low", "monster class low-to-high",
            "count high-to-low", "count low-to-high",
        ]),
        weaponCheck: choice([
            "no weapon wanted", "need weapon", "need ranged weapon", "need melee weapon", "need pick-axe",
            "need axe", "need pick-axe or axe",
        ]),
        directionBehavior: choice([
            "none", "not applicable", "non-directional", "immediate", "ray", "piercing", "slashing",
            "piercing and slashing", "whacking", "piercing and whacking", "slashing and whacking",
            "piercing, slashing, and whacking",
        ]),
        objectLossReason: choice(["none", "used", "destroyed", "stolen", "sold", "dropped", "migrated", "other"]),
        achievement: numberedChoice([
            "acquired the Bell of Opening", "entered Gehennom", "acquired the Candelabrum of Invocation",
            "acquired the Book of the Dead", "performed the invocation", "acquired the Amulet of Yendor",
            "entered the end game", "entered the Astral Plane", "ascended", "acquired the Mines' End prize",
            "acquired the Sokoban prize", "killed Medusa", "always blind", "never wore armor",
            "entered the Gnomish Mines", "reached Minetown", "entered a shop", "entered a temple",
            "consulted the Oracle", "read a novel passage", "entered Sokoban", "entered the Big Room",
            "attained rank 2", "attained rank 3", "attained rank 4", "attained rank 5", "attained rank 6",
            "attained rank 7", "attained rank 8", "attained rank 9", "discovered the castle tune",
        ], 1, 0),
    };
}
