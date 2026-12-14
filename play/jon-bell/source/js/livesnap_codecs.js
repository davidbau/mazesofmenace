// Field tables pair a wire name with a path in the native owner and a
// codec. mapped builds explicit rows first, then appends auto-mapped
// properties in schema order. encode reads paths and decode writes them
// back. An empty path passes the whole owner for multi-field conversions.
//
// Scalar codecs convert values directly. Registry codecs translate indexes
// to portable names, including module types. Live entity references need
// the bundle context from livesnap.js to find owners on export and shared
// shells on import. A historical id alone creates no live entity.
// A codec can return undefined to omit an inapplicable field. For values
// actually encoded, livesnap_defaults.js removes only declared defaults
// after the bundle is assembled. It expands them before decode.

import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { frameTextUtf8 } from './frame_utf8.js';
import { game, listNodes as members } from './gstate.js';
import { ledger_no } from './dungeon.js';
import ext from './ext.js';

export { registry, schema };
export const defs = schema.$defs, enums = registry.enums;

/** Native UTF-8 byte buffers become Unicode wire strings without normalization. */
export const nativeText = {
    enc: v => {
        const bytes = v ?? '', wire = frameTextUtf8(bytes);
        return wire === bytes ? wire : Object.assign(new String(wire), { bytes });
    },
    dec: w => w?.bytes ?? String.fromCharCode(...new TextEncoder().encode(w ?? '')),
};

/** Registry data for a native object type or a module's native template.
 * Appearance-only slots leave gaps, so look up cIndex explicitly. */
export const objectType = index => enums.object.find(entry => entry.cIndex === index);
export const moduleObjectTypeByKey = key => Object.values(ext.types.objects).find(type => moduleKey(type) === key);

export const snakeCase = k => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
export const mapEntries = (items, fn) => Object.fromEntries(items.map(fn));

// Common auto-mapping options for native field names.
export const direct = { auto: key => key };
export const snake = { auto: snakeCase };
const schemaProps = name => defs[name].properties ?? defs[name].oneOf?.[0]?.properties;
// All schema references are local, beginning with #/$defs/.
const definition = node => node?.$ref?.slice(8);
const isCodec = v => v && typeof v === 'object' && 'enc' in v;

/** An inline wire vocabulary in the schema, in its declared order. */
export const schemaChoice = (name, field, values) => {
    const node = schemaProps(name)[field], codec = choice(node.enum, values);
    return node['x-livesnap-default'] ? withDefault(codec, codec.dec(node.default)) : codec;
};

/** Derive a codec directly from a schema property node in defs[name]. */
function schemaCodec(name, wire, node, booleans, values) {
    // Auto-mapped unions in this kit are [value, null]. Other unions
    // have an explicit codec in their field table.
    const inner = node.anyOf?.[0] ?? node, nullable = inner !== node, ref = definition(inner);
    if (ref === 'int64') return int64;
    if (ref === 'coord') return point;
    if (ref === 'entityRef') return entityRef(inner['x-livesnap-targetKinds'][0].slice(0, -1));
    if (ref === 'id') {
        const kind = inner['x-livesnap-historicalKind'];
        if (kind) return historic(kind.slice(0, -1));
        if (/(?:^l|L)evel$/.test(wire)) return levelId;
        if (/Room$/.test(wire)) return roomId();
    }
    if (!values && ref === 'enum_monster') return nullable ? species : monsterKey;
    if (ref?.startsWith('enum_')) return enumOf(ref.slice(5), values);
    if (inner?.enum) return schemaChoice(name, wire, values);
    // Only room and shop membership use arrays of room ids.
    if (definition(inner?.items) === 'id') return roomString;
    // Default to native buffers for strings. Plain JS strings (such as
    // dungeon keys) use text explicitly. Nullable buffers default to absent.
    const codec = { integer: int, boolean: booleans, string: nullable ? orAbsent(nativeText) : nativeText }[inner?.type];
    if (!codec) throw new Error(`livesnap: ${name}.${wire} needs a codec`);
    return codec;
}

/**
 * A field map with codecs and nested subrecord `$defs` derived from livesnap.schema.json.
 * Entries in `paths`: path string | `[path, codec|values]` | `[path, nestedSpec, nestedOpts?]` |
 * bare codec (path `''`) | bare nestedSpec (path `''`) | `null` (skip under `opts.auto`).
 * Options may be a boolean codec or { booleans, auto, prefix }.
 * auto maps each remaining wire key to its native name.
 * A leading dot starts at the owner, even when this table has a prefix.
 */
export function mapped(name, paths = {}, opts = flag) {
    const { booleans = isCodec(opts) ? opts : flag, auto, prefix = '' } = opts;
    const props = schemaProps(name), rows = [];
    const qualify = p => !p ? p : p[0] === '.' ? p.slice(1) : prefix + p;
    const add = (wire, spec) => {
        if (spec === null) return;
        const [path, field, options] = Array.isArray(spec) ? spec : typeof spec === 'string' ? [spec] : ['', spec];
        // A value list overrides the native codes of a schema enum.
        const node = props[wire];
        const codec = isCodec(field) ? field
            : field === undefined || Array.isArray(field) ? schemaCodec(name, wire, node, booleans, field)
            : record(mapped(definition(node), field, options ?? booleans));
        rows.push([wire, qualify(path), codec]);
    };
    for (const [wire, spec] of Object.entries(paths)) add(wire, spec);
    if (auto) for (const [wire, node] of Object.entries(props)) {
        if (!(wire in paths) && wire !== 'extensions') add(wire, auto(wire, node));
    }
    return rows;
}

// Most rows name a direct field; avoid allocating a path array for each entity.
const readPath = (owner, path) => path.includes('.')
    ? path.split('.').reduce((at, key) => at?.[key], owner) : owner?.[path];
function writePath(owner, path, value) {
    if (!path.includes('.')) { owner[path] = value; return; }
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((at, key) => at[key] ??= {}, owner)[last] = value;
}

// Restore the supplied order of an ordered set after reading native flags.
// New entries follow in their native traversal order. Only sort fresh rows.
// Symbol tables also use the saved keys to identify explicit zero overrides.
export const orderedSet = (codec, path, key = v => v) => ({
    enc: (v, ctx, owner) => {
        const saved = readPath(owner, path) ?? [];
        const rows = codec.enc(v, saved);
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
        const value = codec.enc(path ? readPath(owner, path) : owner, ctx, owner);
        if (value !== undefined) wire[name] = value;
    }
    return wire;
}

/**
 * Walk `table` in order, decoding `wire[name]` into `owner`.  Row order matters
 * when later rows inspect fields decoded by earlier rows (e.g., MONSTER.placement
 * before MIGRATION, OBJECT.type before its type-specific fields).  Passes the current value at
 * `path` as the 4th arg so nested `record()`/`coord()` codecs can populate in place.
 */
export function decode(table, owner, wire, ctx) {
    for (const [name, path, codec] of table) {
        // a codec gets the table's owner and what is at the row's path now
        const value = codec.dec(wire[name], ctx, owner, path ? readPath(owner, path) : owner);
        if (path && value !== undefined) writePath(owner, path, value);
    }
    return owner;
}

// ── scalars ──────────────────────────────────────────────────────────────
export const int = { enc: v => Number(v ?? 0), dec: v => v };
/** A C bitfield or boolean the port keeps as 0 or 1 (its code compares them with numbers). */
export const flag = { enc: v => !!v, dec: Number };
/** An option or flag the port keeps as true or false. */
export const bool = { enc: v => !!v, dec: w => w };
/** A JS string, already in the form used on the wire. */
export const text = { enc: v => v ?? '', dec: v => v };
/** A single ASCII code (0 when absent) encoded as a 0-or-1-character string. */
export const charCode = { enc: v => v ? String.fromCharCode(v) : '', dec: w => w.charCodeAt(0) || 0 };
/** A C long or unsigned long, as a decimal string. */
export const int64 = { enc: v => String(BigInt(Math.trunc(Number(v ?? 0)))), dec: v => Number(v ?? 0) };
/** A value the port keeps as-is and the wire keeps as-is. */
export const same = { enc: v => v, dec: v => v };
/** Derived wire fields have no independent value to restore. */
export const derived = enc => ({ enc, dec: () => {} });
export const constant = value => derived(() => value);
/** `codec`, with the port's `none` value written as null. */
const nullable = (codec, none) => ({
    enc: (v, ...args) => v == null || v === none ? null : codec.enc(v, ...args),
    dec: (w, ...args) => w === null ? none : codec.dec(w, ...args),
});
export const orNull = (codec, none = 0) => nullable(codec, none);
export const orAbsent = codec => nullable(codec, undefined);
/** `codec`, reading a field the port has not set yet as `initial`. */
export const withDefault = (codec, initial) => ({ enc: (v, ...rest) => codec.enc(v ?? initial, ...rest), dec: codec.dec });
/** Keep the regular decoder, but substitute a wire value for unknown native codes. */
export const withFallback = (codec, fallback) => ({ enc: v => codec.enc(v) ?? fallback, dec: codec.dec });
export const listOf = codec => ({
    enc: (v, ctx, owner) => [...v ?? []].map(item => codec.enc(item, ctx, owner)),
    dec: (w, ctx, owner) => w.map(item => codec.dec(item, ctx, owner)),
});
/** A nested record whose fields are `table` rows read from the same owner. */
export const record = (table, make = null) => ({
    enc: (owner, ctx) => encode(table, owner ?? {}, ctx),
    dec: (w, ctx, owner, at) => decode(table, make ? make() : at ?? {}, w, ctx),
});
/** A [x, y] pair kept in two fields of the owner. */
export const coord = (x = 'x', y = 'y') => ({
    enc: o => [o?.[x] | 0, o?.[y] | 0],
    dec: (w, ctx, o, at) => { at[x] = w[0]; at[y] = w[1]; },
});
/** A {x, y} object of its own. */
export const point = { enc: v => [v?.x | 0, v?.y | 0], dec: w => ({ x: w[0], y: w[1] }) };
// For exclusive states, the first matching bit in declaration order wins.
export const firstFlag = (bits, fallback) => ({
    enc: mask => Object.keys(bits).find(name => mask & bits[name]) ?? fallback,
    dec: name => bits[name] ?? 0,
});
/** One boolean in a shared mask. Decode accumulates bits over preceding
 * rows (or the shell's initial value). Some native bits mean the inverse. */
export const maskBit = (bit, whenSet = true) => ({
    enc: mask => !!(mask & bit) === whenSet,
    dec: (w, ctx, owner, mask) => mask | (!!w === whenSet ? bit : 0),
});
/** Named booleans packed into a mask. As with maskBit, keep bits from earlier rows. */
export const bitFlags = pairs => ({
    enc: mask => mapEntries(pairs, ([k, b]) => [k, !!(mask & b)]),
    dec: (w, ctx, owner, mask = 0) => pairs.reduce((m, [k, b]) => m | (w[k] && b), mask),
});
/** A prefix-counted array (`owner[list].slice(0, owner[count])`), optionally setting count or padding on decode. */
export const countedList = (list, count, item, { setCount = false, pad = 0, empty = null } = {}) => ({
    enc: (o, ctx) => (o[list] ?? []).slice(0, o[count] | 0).map(v => item.enc(v, ctx)),
    dec: (w, ctx, o) => {
        const items = w.map(v => item.dec(v, ctx));
        o[list] = pad ? Array.from({ length: pad }, (_, i) => items[i] ?? empty()) : items;
        if (setCount) o[count] = items.length;
    },
});
/** A field on the row owner mirrored at a second path rooted at the game. */
export const dualSync = (a, b, codec) => ({
    enc: (o, ctx) => codec.enc(readPath(o, a) || readPath(ctx.game, b), ctx),
    dec: (w, ctx, o) => { const v = codec.dec(w, ctx); writePath(o, a, v); writePath(ctx.game, b, v); },
});

// ── registry vocabularies ────────────────────────────────────────────────
const enumCache = new Map();
/**
 * A ruleset enum.  The port's value of an entry is `values[i]` when given,
 * else the registry's cValue, else its cIndex, else its position.
 */
export function enumOf(name, values = null) {
    if (!values && enumCache.has(name)) return enumCache.get(name);
    const entries = enums[name];
    const codec = choice(entries.map(e => e.key),
        values ? Array.from(values) : entries.map((e, i) => e.cValue ?? e.cIndex ?? i), 0);
    if (!values) enumCache.set(name, codec);
    return codec;
}
/** An inline vocabulary, in the order of its port values. */
export function choice(keys, values = keys.map((_, i) => i), initial = values[0]) {
    const cmp = v => typeof v === 'boolean' ? Number(v) : v;
    const toKey = new Map(values.map((v, i) => [cmp(v), keys[i]]));
    const toValue = new Map(keys.map((key, i) => [key, values[i]]));
    return {
        enc: v => toKey.get(cmp(v ?? initial)),
        dec: w => { if (!toValue.has(w)) throw new Error(`livesnap: unknown enum value "${w}"`); return toValue.get(w); },
        toKey, toValue,
    };
}
/**
 * A ruleset enum that the game's modules extend (FIELDS.md 4.1.1): an added
 * type is written "mod:<its content id>".  `added()` lists [port value, type].
 */
function extended(kind, index) {
    const base = enumOf(kind);
    // The host replaces its tables on load, so look up the live one each time.
    const added = () => Object.values(ext.types[kind + 's']).map(type => [type[index], type]);
    return {
        ...base,
        enc: v => base.toKey.get(v) ?? moduleKey(added().find(([val]) => val === v)?.[1]),
        dec: w => base.toValue.get(w) ?? added().find(([, type]) => moduleKey(type) === w)[0],
        /** Every [key, port value] of the game: the ruleset's, then the modules'. */
        all: () => [...base.toValue, ...added().map(([val, type]) => [moduleKey(type), val])],
    };
}
export const moduleKey = type => type && `mod:${type.id}`;
export const monsterKey = extended('monster', 'mndx');
export const artifactKey = extended('artifact', 'index');
export const species = orNull(monsterKey, -1);
export const terrain = enumOf('terrain');
export const mapSymbol = enumOf('mapSymbol');
/** C's AM_* mask (align.h Amask2align). */
export const alignMask = enumOf('alignment', [4, 2, 1, 0]);
/** Every slot of the object table: object types and appearance-only slots. */
export const objectKey = enumOf('object');
const looks = enumOf('objectAppearance');
export const objectSlot = {
    enc: v => objectKey.toKey.get(v) ?? looks.toKey.get(v),
    dec: w => objectKey.toValue.get(w) ?? looks.toValue.get(w),
};
/** The keys of the set bits of a mask, in registry order. */
export const bitNames = name => {
    const entries = enums[name].map((e, i) => [e.key, e.cValue ?? (1 << i)]);
    return {
        enc: v => entries.filter(([, b]) => v & b).map(([k]) => k),
        dec: w => w.reduce((m, k) => m | entries.find(([key]) => key === k)[1], 0),
    };
};

// ── identities ───────────────────────────────────────────────────────────
/** A dungeon's name in a record: a branch a module replaces keeps Sokoban's (FIELDS.md 4.1.1). */
export const dungeonName = dnum => ext.branch() && dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[dnum].dname;
/** A numeric id formatted as "<prefix>:<n>". */
export const prefixed = p => ({ enc: v => `${p}:${v}`, dec: w => Number(w.slice(p.length + 1)) });
/** A coordinate-derived id "<prefix>:<x>:<y>" (discarded on decode; position holds x/y). */
export const coordId = (p, x, y) => derived(o => `${p}:${o[x]}:${o[y]}`);
/** A d_level; a level that was never set (dlevel 0) is null. */
export const levelId = {
    enc: v => v?.dlevel ? `level:${ledger_no(v)}` : null,
    dec: w => w === null ? { dnum: 0, dlevel: 0 } : ledgerLevel(Number(w.slice(6))),
};
export function ledgerLevel(ledger) {
    const dnum = game.dungeons.findLastIndex(dgn => dgn.ledger_start < ledger);
    return { dnum, dlevel: ledger - game.dungeons[dnum].ledger_start };
}
/** A plain "<kind>:<number>" identity. Zero means null. */
export const historic = kind => orNull(prefixed(kind), 0);
/**
 * A JSON Pointer `$ref` to an object or monster record (FIELDS.md 0 & 3.1).
 * Export writes `#/entities/<kind>s/<id>` within the same part (`ctx.part`), or
 * `<partId>#/entities/<kind>s/<id>` across parts using `ctx.owners`.
 * Import calls `ctx.resolveEntity(kind, id)` which lazily creates a shared shell on first
 * mention so forward references and cycles share the same object.
 */
const entityRef = kind => ({
    enc: (v, ctx) => {
        if (!v) return null;
        const part = ctx.owners.get(v);
        return { $ref: `${part === ctx.part ? '' : part}#/entities/${kind}s/${entityId(kind, v)}` };
    },
    dec: (w, ctx) => w === null ? null : ctx.resolveEntity(kind, w.$ref.slice(w.$ref.lastIndexOf('/') + 1)),
});
export const objectRef = entityRef('object'), monsterRef = entityRef('monster');
export const entityId = (kind, e) => `${kind}:${kind === 'object' ? e.o_id : e.m_id}`;
export { members };
/** Link an array of nodes in place via `next` and return its head (or null if empty). */
export function linkList(nodes, next = 'next') {
    nodes.forEach((n, i) => { n[next] = nodes[i + 1] ?? null; });
    return nodes[0] ?? null;
}
/** A linked list (its head) as an array of `codec` records. */
export const linked = (codec, next = 'next') => ({
    enc: (head, ctx) => members(head, next).map(n => codec.enc(n, ctx)),
    dec: (w, ctx) => linkList(w.map(v => codec.dec(v, ctx)), next),
});
/** A chain of entities (nobj, nmon, ...) as an array of ids, head first. */
export const chain = (kind, next) => linked({
    enc: entity => entityId(kind, entity),
    dec: (id, ctx) => ctx.resolveEntity(kind, id),
}, next);
export const objChain = chain('object', 'nobj'), monChain = chain('monster', 'nmon');
/** A room number biased by C's ROOMOFFSET, or an unbiased one. */
export const roomId = (offset = 3) => ({ enc: v => `room:${v - offset}`, dec: w => Number(w.slice(5)) + offset });
/** urooms-style strings: one character per room, code = room number + ROOMOFFSET. */
const roomString = {
    enc: v => [...(v ?? '')].map(ch => `room:${ch.charCodeAt(0) - 3}`),
    dec: w => w.map(id => String.fromCharCode(Number(id.slice(5)) + 3)).join(''),
};
