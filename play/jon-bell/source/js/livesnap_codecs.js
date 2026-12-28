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
import { game, listNodes, ext } from './runtime.js';
import { ledger_no } from './dungeon.js';
import { MATERIAL_NAMES } from './ext_types.js';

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
const COLNO = 80, ROWNO = 21;
export const cellXY = index => [index % COLNO, Math.floor(index / COLNO)];
export const pick = (source, fields) => mapEntries(fields, key => [key, source[key]]);
export const definedFields = (source, fields) => pick(source, fields.filter(key => source[key] !== undefined));
export const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function forEachCell(grid, startX, visit, afterRow) {
    for (let y = 0; y < ROWNO; y++) {
        for (let x = startX; x < COLNO; x++)
            visit(grid[x][y], y * COLNO + x, x, y);
        afterRow?.(y);
    }
}

// Each declaration pairs a wire key with [nativePath, codec, wireDefault?], or a bare codec
// when the wire key equals the native field name. A wire default is omitted on export and
// restored before decode (livesnap_defaults.js); withDefault separately supplies a native
// value when the game has none. An optional prefix prepends `${prefix}.` to non-empty paths.
export function fieldsOf(shared, declarations, prefix = '', sharedDefault) {
    return Object.entries(declarations).map(([wire, spec]) => {
        let row;
        if (spec === true) row = [wire, shared, sharedDefault];
        else if (typeof spec === 'string') row = [spec, shared, sharedDefault];
        else if (Array.isArray(spec)) row = spec;
        else row = [wire, spec];
        const [raw, codec, wireDefault = codec.wireDefault] = row;
        return [wire, prefix && raw ? `${prefix}.${raw}` : raw, codec, wireDefault];
    });
}
export const fields = (declarations, prefix = '') => fieldsOf(null, declarations, prefix);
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
export const ifUnset = (codec, initial) => ({ ...codec, enc: (value, ...rest) => codec.enc(value ?? initial, ...rest) });
export const nativeTrue = ifUnset(bool, true);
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
    dec: (wire, ctx, owner, target) => {
        target[x] = wire[0];
        target[y] = wire[1];
    },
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
export const maskBit = (bit, bitSet = true) => ({
    enc: mask => !!(mask & bit) === bitSet,
    dec: (wire, ctx, owner, mask) => mask | (!!wire === bitSet ? bit : 0),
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
    dec: (wire, ctx, owner) => {
        const value = codec.dec(wire, ctx);
        writePath(owner, ownerPath, value);
        writePath(ctx.game, gamePath, value);
    },
});
export const moduleVariable = (accessor, codec) => ({
    enc: (state, ctx) => codec.enc(accessor(), ctx),
    dec: (wire, ctx) => { accessor(codec.dec(wire, ctx)); },
});

// ── registry and enum codecs ─────────────────────────────────────────────
/** An inline vocabulary, in the order of its port values. */
export function choice(keys, values = keys.map((_, i) => i), initial = values[0]) {
    const cmp = value => typeof value === 'boolean' ? Number(value) : value;
    const toKey = new Map(values.map((value, i) => [cmp(value), keys[i]]));
    const toValue = new Map(keys.map((key, i) => [key, values[i]]));
    return {
        enc: value => toKey.get(cmp(value ?? initial)),
        dec: wire => {
            if (!toValue.has(wire)) throw new Error(`livesnap: unknown enum value "${wire}"`);
            return toValue.get(wire);
        },
        keys, toKey, toValue,
    };
}
export const choicePairs = (pairs, initial = pairs[0][1]) =>
    choice(pairs.map(([key]) => key), pairs.map(([, value]) => value), initial);
const enumChoice = (entries, initial = 0) =>
    choice(entries.map(entry => entry.key), entries.map((entry, index) => entry.cValue ?? entry.cIndex ?? index), initial);
const registryChoice = (name, enumName = name) => enumChoice(enums[enumName]);
export const vocabulary = buildVocabulary();
vocabulary.pantheon = vocabulary.role;

/** A ruleset enum extended by modules as mod:<content id> keys. */
function extended(kind, index) {
    const base = enumChoice(enums[kind]);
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
export const alignMask = choicePairs([["lawful", 4], ["neutral", 2], ["chaotic", 1], ["unaligned", 0]], 0);
/** Every slot of the object table: object types and appearance-only slots. */
export const objectKey = enumChoice(enums.object);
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
export const prefixed = p => ({ enc: value => `${p}:${value}`, dec: idNum });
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
        mapSymbol: registryChoice('mapSymbol'),
        terrain: choice([
            'stone', 'vertical wall', 'horizontal wall', 'top-left corner wall', 'top-right corner wall',
            'bottom-left corner wall', 'bottom-right corner wall', 'cross wall', 'tee-up wall', 'tee-down wall',
            'tee-left wall', 'tee-right wall', 'drawbridge wall', 'tree', 'secret door',
            'secret corridor', 'pool', 'moat', 'water', 'drawbridge up',
            'lava pool', 'lava wall', 'iron bars', 'door', 'corridor',
            'room', 'stairs', 'ladder', 'fountain', 'throne',
            'sink', 'grave', 'altar', 'ice', 'drawbridge down',
            'air', 'cloud',
        ]),
        skill: choice([
            'no skill', 'dagger', 'knife', 'axe', 'pick-axe',
            'short sword', 'broadsword', 'long sword', 'two-handed sword', 'saber',
            'club', 'mace', 'morning star', 'flail', 'hammer',
            'quarterstaff', 'polearms', 'spear', 'trident', 'lance',
            'bow', 'sling', 'crossbow', 'dart', 'shuriken',
            'boomerang', 'whip', 'unicorn horn', 'attack spells', 'healing spells',
            'divination spells', 'enchantment spells', 'clerical spells', 'escape spells', 'matter spells',
            'bare handed combat', 'two weapon combat', 'riding',
        ]),
        trap: choice([
            'none', 'arrow trap', 'dart trap', 'falling rock trap', 'squeaky board',
            'bear trap', 'land mine', 'rolling boulder trap', 'sleeping gas trap', 'rust trap',
            'fire trap', 'pit', 'spiked pit', 'hole', 'trap door',
            'teleportation trap', 'level teleporter', 'magic portal', 'web', 'statue trap',
            'magic trap', 'anti-magic field', 'polymorph trap', 'vibrating square', 'trapped door memory',
            'trapped chest memory',
        ]),
        roomType: choice([
            'ordinary room', 'themed room', 'court', 'swamp', 'vault',
            'beehive', 'morgue', 'barracks', 'zoo', 'Delphi',
            'temple', 'leprechaun hall', 'cockatrice nest', 'anthole', 'shop base',
            'armor shop', 'scroll shop', 'potion shop', 'weapon shop', 'food shop',
            'ring shop', 'wand shop', 'tool shop', 'book shop', 'health food shop',
            'candle shop',
        ]),
        material: choice(MATERIAL_NAMES),
        role: choice([
            'archeologist', 'barbarian', 'caveman', 'healer', 'knight',
            'monk', 'priest', 'rogue', 'ranger', 'samurai',
            'tourist', 'valkyrie', 'wizard',
        ]),
        color: choice([
            'black', 'red', 'green', 'brown',
            'blue', 'magenta', 'cyan', 'gray',
            'no color', 'orange', 'bright green', 'yellow',
            'bright blue', 'bright magenta', 'bright cyan', 'white',
        ]),
        objectAppearance: choicePairs([
            ["scroll appearance: FOOBIE BLETCH", 344], ["scroll appearance: TEMOV", 345], ["scroll appearance: GARVEN DEH", 346],
            ["scroll appearance: READ ME", 347], ["scroll appearance: ETAOIN SHRDLU", 348], ["scroll appearance: LOREM IPSUM", 349],
            ["scroll appearance: FNORD", 350], ["scroll appearance: KO BATE", 351], ["scroll appearance: ABRA KA DABRA", 352],
            ["scroll appearance: ASHPD SODALG", 353], ["scroll appearance: ZLORFIK", 354], ["scroll appearance: GNIK SISI VLE", 355],
            ["scroll appearance: HAPAX LEGOMENON", 356], ["scroll appearance: EIRIS SAZUN IDISI", 357], ["scroll appearance: PHOL ENDE WODAN", 358],
            ["scroll appearance: GHOTI", 359], ["scroll appearance: MAPIRO MAHAMA DIROMAT", 360], ["scroll appearance: VAS CORP BET MANI", 361],
            ["scroll appearance: XOR OTA", 362], ["scroll appearance: STRC PRST SKRZ KRK", 363],
            ["wand appearance: forked", 435], ["wand appearance: spiked", 436], ["wand appearance: jeweled", 437],
        ], 0),
        objectClass: choicePairs([
            ["strange object", 1], ["weapon", 2], ["armor", 3], ["ring", 4], ["amulet", 5], ["tool", 6], ["food", 7], ["potion", 8],
            ["scroll", 9], ["spellbook", 10], ["wand", 11], ["coin", 12], ["gem", 13], ["rock", 14], ["iron ball", 15], ["chain", 16], ["venom", 17],
        ], 0),
        property: choicePairs([
            ["fire resistance", 1], ["cold resistance", 2], ["sleep resistance", 3], ["disintegration resistance", 4],
            ["shock resistance", 5], ["poison resistance", 6], ["acid resistance", 7], ["stoning resistance", 8],
            ["drain resistance", 9], ["sickness resistance", 10], ["invulnerability", 11], ["magic resistance", 12],
            ["stunned", 13], ["confusion", 14], ["blindness", 15], ["deafness", 16], ["fatal sickness", 17],
            ["petrification", 18], ["strangulation", 19], ["vomiting", 20], ["slippery fingers", 21], ["sliming", 22],
            ["hallucination", 23], ["hallucination resistance", 24], ["fumbling", 25], ["wounded legs", 26],
            ["sleepiness", 27], ["voracious hunger", 28], ["see invisible", 29], ["telepathy", 30], ["warning", 31],
            ["warning of monster type", 32], ["warning of undead", 33], ["automatic searching", 34], ["clairvoyance", 35],
            ["infravision", 36], ["monster detection", 37], ["light-induced blindness resistance", 38], ["adornment", 39],
            ["invisibility", 40], ["displacement", 41], ["stealth", 42], ["aggravate monster", 43], ["conflict", 44],
            ["jumping", 45], ["teleportation", 46], ["teleport control", 47], ["levitation", 48], ["flying", 49],
            ["water walking", 50], ["swimming", 51], ["magical breathing", 52], ["pass through walls", 53],
            ["slow digestion", 54], ["half spell damage", 55], ["half physical damage", 56], ["hit point regeneration", 57],
            ["energy regeneration", 58], ["protection", 59], ["protection from shape changers", 60], ["polymorph", 61],
            ["polymorph control", 62], ["unchanging", 63], ["speed", 64], ["reflection", 65], ["free action", 66],
            ["fixed abilities", 67], ["life saving", 68],
        ], 0),
        race: choice(["human", "elf", "dwarf", "gnome", "orc"]),
        alignment: choicePairs([["lawful", 1], ["neutral", 0], ["chaotic", -1], ["unaligned", -128]], 0),
        gender: choice(["male", "female", "neuter", "unspecified"]),
        commandRunMode: choicePairs([["none", 0], ["run past interest", 1], ["rush straight", 2],
            ["rush to interest", 3], ["automatic travel", 8]], 0),
        arrivalMode: choice([
            "random location", "approximate coordinates", "exact coordinates", "up stairs", "down stairs",
            "up ladder", "down ladder", "branch stairs", "magic portal", "with hero",
        ]),
        migrationTrait: choicePairs([
            ["undead", 2], ["werecreature", 4], ["human", 8], ["elf", 16], ["dwarf", 32], ["gnome", 64], ["orc", 128], ["demon", 256], ["giant", 8192],
        ], 0),
        roomMembershipSearch: choicePairs([["diagonal neighbors", 1], ["all neighbors", 2]], 0),
        drawbridgeDirection: choice(["north", "south", "east", "west"]),
        drawbridgeSubstrate: choicePairs([["moat", 0], ["lava", 4], ["ice", 8], ["floor", 16]], 0),
        ladderDirection: choicePairs([["up", 1], ["down", 2]], 0),
        iceOrigin: choicePairs([["pool", 8], ["moat", 16]], 0),
        timerKind: choicePairs([["level", 1], ["object", 3]], 0),
        timerAction: choice([
            "rot organic", "rot corpse", "revive monster", "zombify monster", "burn object", "hatch egg",
            "transform figurine", "shrink glob", "melt ice",
        ]),
        gameLogAttribute: choicePairs([
            ["wish", 1], ["achievement", 2], ["unique monster", 4], ["divine gift", 8],
            ["life saving", 16], ["conduct", 32], ["artifact", 64], ["genocide", 128],
            ["killed pet", 256], ["alignment", 512], ["ascension dump", 1024], ["game dump", 2048],
            ["minor achievement", 4096], ["spoiler", 8192], ["dump only", 16384], ["debug", 32768],
        ], 0),
        tinPreparation: choicePairs([
            ["rotten", 0], ["homemade", 1], ["soup", 2], ["french fried", 3], ["pickled", 4], ["boiled", 5], ["smoked", 6],
            ["dried", 7], ["deep fried", 8], ["szechuan", 9], ["broiled", 10], ["stir fried", 11], ["sauteed", 12], ["candied", 13], ["pureed", 14],
        ]),
        candyWrapper: choicePairs([
            ["Apollo", 1], ["Moon Crunchy", 2], ["Snacky Cake", 3], ["Chocolate Nuggie", 4], ["The Small Bar", 5], ["Crispy Yum Yum", 6],
            ["Nilla Crunchie", 7], ["Berry Bar", 8], ["Choco Nummer", 9], ["Om-nom", 10], ["Fruity Oaty", 11], ["Wonka Bar", 12],
        ], 0),
        sicknessKind: choicePairs([["food poisoning", 1], ["illness", 2]], 0),
        burden: choice(["unencumbered", "burdened", "stressed", "strained", "overtaxed", "overloaded"]),
        runDisplayMode: choice(["teleport", "run", "walk", "crawl"]),
        menuStyle: choice(["traditional", "combination", "full", "partial"]),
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
        achievement: choicePairs([
            ["acquired the Bell of Opening", 1], ["entered Gehennom", 2], ["acquired the Candelabrum of Invocation", 3],
            ["acquired the Book of the Dead", 4], ["performed the invocation", 5], ["acquired the Amulet of Yendor", 6],
            ["entered the end game", 7], ["entered the Astral Plane", 8], ["ascended", 9], ["acquired the Mines' End prize", 10],
            ["acquired the Sokoban prize", 11], ["killed Medusa", 12], ["always blind", 13], ["never wore armor", 14],
            ["entered the Gnomish Mines", 15], ["reached Minetown", 16], ["entered a shop", 17], ["entered a temple", 18],
            ["consulted the Oracle", 19], ["read a novel passage", 20], ["entered Sokoban", 21], ["entered the Big Room", 22],
            ["attained rank 2", 23], ["attained rank 3", 24], ["attained rank 4", 25], ["attained rank 5", 26],
            ["attained rank 6", 27], ["attained rank 7", 28], ["attained rank 8", 29], ["attained rank 9", 30],
            ["discovered the castle tune", 31],
        ], 0),
    };
}
