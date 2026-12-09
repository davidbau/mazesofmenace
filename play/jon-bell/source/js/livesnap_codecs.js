// livesnap_codecs.js — bidirectional value codecs for Livesnap (phase2/state/FIELDS.md 1, 3.1).
// Every table in js/livesnap_fields.js is an array of [wireName, ownerPath, codec] rows walked
// symmetrically by encode() and decode() (empty ownerPath '' passes `owner` itself).
//   - mapped(name, paths, opts) (subsumed the older `fields()` helper): derives codecs via
//     schemaCodec() from schema.$defs[name] (`#/$defs/int64`->int64, `coord`->point, `entityRef`->ref(),
//     `id`->historic()/levelId/roomId(), `enum_monster`->species/monsterKey, `enum_artifact`->orNull(artifactKey)/
//     artifactKey, `enum_object`->objectKey, other `enum_*`->enumOf(), inline `enum`->schemaChoice(),
//     arrays->roomString/listOf(point)/listOf(enumOf)/same, primitives->int/booleans/text);
//     a [path, codec|values] tuple or bare codec overrides a row; a plain object spec recursively
//     builds record(mapped(childDef, objSpec)) from the property's `$ref`; `opts.auto`
//     ('same'|'snake'|'lower'|fn) expands unlisted schema keys; `opts.prefix` prepends to plain paths
//     (leading '.' escapes to root owner).
//   - schemaChoice() wraps schema inline enums + defaults.
//   - enumOf()/bitNames()/objectSlot read phase2/state/nethack-5.0.0.json; extended() layers
//     module monster/artifact types ("mod:<id>", FIELDS.md 4.1.1) onto base enums.
//   - nativeText boxes changed UTF-8 byte strings for js/livesnap.js unbox() / importRecord() tty.v1.
// Groups: builders/walkers (schemaChoice, mapped, encode, decode, mapEntries); scalars (int, flag,
// bool, text, nativeText, int64, charCode, same, constant, orNull, orAbsent, withDefault, listOf,
// record, coord, point, bitFlags, countedList, dualSync); vocabularies (enumOf, choice, extended,
// monsterKey, artifactKey, objectSlot, bitNames); IDs/$refs (dungeonName, levelId, ledgerLevel,
// prefixed, coordId, historic, ref, objectRef, monsterRef, entityId, members, linkList, linked,
// chain, objChain, monChain, roomId, roomString).
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { frameTextUtf8 } from './frame_utf8.js';
import { game } from './gstate.js';
import { ledger_no } from './dungeon.js';
import { ext_types, ext_branch } from './ext_host.js';

export { registry, schema };

export const deferredFieldCodecs = {};
export const moduleObjectTypeByKey = key => Object.values(ext_types.objects).find(type => moduleKey(type) === key);

export const snakeCase = k => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
export const mapEntries = (items, fn) => Object.fromEntries(items.map(fn));
const AUTO_RULES = { same: k => k, snake: snakeCase, lower: k => k.toLowerCase() };
const schemaProps = name => schema.$defs[name].properties ?? schema.$defs[name].oneOf?.[0]?.properties;
const isCodec = v => v && typeof v === 'object' && 'enc' in v;

/** An inline wire vocabulary in the schema, in its declared order. */
export const schemaChoice = (name, field, values) => {
    const node = schemaProps(name)[field], codec = choice(node.enum, values);
    return node['x-livesnap-default'] ? withDefault(codec, codec.dec(node.default)) : codec;
};

/** Derive a codec directly from a schema property node in schema.$defs[name]. */
function schemaCodec(name, wire, node, booleans) {
    const union = node.anyOf ?? node.oneOf, nullable = !!union?.some(a => a.type === 'null');
    const inner = nullable ? union.find(a => a.type !== 'null') : node, refId = inner?.$ref;
    if (refId === '#/$defs/int64') return int64;
    if (refId === '#/$defs/coord') return point;
    if (refId === '#/$defs/entityRef') return crossPartEntityReference(inner['x-livesnap-targetKinds'][0].slice(0, -1));
    if (refId === '#/$defs/id') {
        if (inner['x-livesnap-historicalKind']) return historic(inner['x-livesnap-historicalKind'].slice(0, -1));
        if (/(?:^l|L)evel$/.test(wire)) return levelId;
        if (/Room$/.test(wire)) return roomId();
    }
    // Above: unwrap nullable `anyOf`/`oneOf` -> `inner` & `refId`: `int64`->int64, `coord`->point,
    // `entityRef`->ref(targetKind), `id`->historic(historicalKind)/levelId(/Level$/)/roomId()(/Room$/).
    if (refId?.startsWith('#/$defs/enum_')) {
        const e = refId.slice(13);
        return e === 'monster' ? (nullable ? species : monsterKey)
            : e === 'artifact' ? (nullable ? orNull(artifactKey) : artifactKey)
            : e === 'object' ? objectKey : enumOf(e);
    }
    if (inner?.enum) return schemaChoice(name, wire);
    if (inner?.type === 'array') {
        const ir = inner.items?.$ref;
        if (ir === '#/$defs/id' && /(?:Rooms|Shops)$/.test(wire)) return roomString;
        return ir === '#/$defs/coord' ? listOf(point)
            : ir?.startsWith('#/$defs/enum_') ? listOf(enumOf(ir.slice(13))) : same;
    }
    const codec = { integer: int, boolean: booleans, string: nullable ? orAbsent(text) : text }[inner?.type];
    if (!codec) throw new Error(`livesnap: ${name}.${wire} needs a codec`);
    return codec;
}

/**
 * A field map with codecs and nested subrecord `$defs` derived from livesnap.schema.json.
 * Entries in `paths`: path string | `[path, codec|values]` | `[path, nestedSpec, nestedOpts?]` |
 * bare codec (path `''`) | bare nestedSpec (path `''`) | `null` (skip under `opts.auto`).
 * `opts` may be a boolean codec (`flag`/`bool`), an auto rule (`'same'|'snake'|'lower'`),
 * or `{ booleans, auto, prefix }`.
 */
export function mapped(name, paths = {}, opts = flag) {
    const { booleans = flag, auto = null, prefix = '' } = isCodec(opts) ? { booleans: opts }
        : typeof opts === 'string' ? { auto: opts } : opts;
    const rule = typeof auto === 'string' ? AUTO_RULES[auto] : auto;
    const props = schemaProps(name), rows = [];
    const qualify = p => !p || !prefix ? p : p[0] === '.' ? p.slice(1) : prefix + p;
    const toCodec = (wire, spec, nestedOpts) => isCodec(spec) ? spec
        : Array.isArray(spec) ? (props[wire].$ref?.startsWith('#/$defs/enum_')
            ? enumOf(props[wire].$ref.slice(13), spec) : schemaChoice(name, wire, spec))
        : record(mapped(props[wire].$ref.slice(8), spec, nestedOpts ?? booleans));
    const add = (wire, spec) => {
        if (spec === null) return;
        if (Array.isArray(spec)) rows.push([wire, qualify(spec[0]), toCodec(wire, spec[1], spec[2])]);
        else if (spec && typeof spec === 'object') rows.push([wire, '', toCodec(wire, spec)]);
        else rows.push([wire, qualify(spec), schemaCodec(name, wire, props[wire], booleans)]);
    };
    for (const [wire, spec] of Object.entries(paths)) add(wire, spec);
    if (rule) for (const [wire, node] of Object.entries(props)) if (!(wire in paths) && wire !== 'extensions') add(wire, rule(wire, node));
    return rows;
}

const readPath = (owner, path) => path.split('.').reduce((at, key) => at?.[key], owner);
function writePath(owner, path, value) {
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((at, key) => at[key] ??= {}, owner)[last] = value;
}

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
 * before MIGRATION, OBJECT.type before typeState).  Passes the current value at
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
export const flag = { enc: v => !!v, dec: w => Number(w) };
/** An option or flag the port keeps as true or false. */
export const bool = { enc: v => !!v, dec: w => w };
export const text = { enc: v => v ?? '', dec: v => v };
/** A single ASCII code (0 when absent) encoded as a 0-or-1-character string. */
export const charCode = { enc: v => v ? String.fromCharCode(v) : '', dec: w => w.charCodeAt(0) || 0 };
/** Native char buffers hold UTF-8 bytes; wire strings hold Unicode (without normalization).
 * Box changed strings until exportRecord() unbox() records [path, bytes] in tty.v1.nativeText;
 * importRecord() re-boxes those paths before decode (reference saves fall back to TextEncoder). */
export const nativeText = {
    enc: v => {
        const bytes = v ?? '', wire = frameTextUtf8(bytes);
        return wire === bytes ? wire : Object.assign(new String(wire), { bytes });
    },
    dec: w => w?.bytes ?? String.fromCharCode(...new TextEncoder().encode(w ?? '')),
};
/** A C long or unsigned long, as a decimal string. */
export const int64 = { enc: v => String(BigInt(Math.trunc(Number(v ?? 0)))), dec: v => Number(v ?? 0) };
/** A value the port keeps as-is and the wire keeps as-is. */
export const same = { enc: v => v, dec: v => v };
export const constant = value => ({ enc: () => value, dec: () => undefined });
/** `codec`, with the port's `none` value written as null. */
const nullable = (codec, none) => ({
    enc: (v, ...args) => v == null || v === none ? null : codec.enc(v, ...args),
    dec: (w, ...args) => w === null ? none : codec.dec(w, ...args),
});
export const orNull = (codec, none = 0) => nullable(codec, none);
export const orAbsent = codec => nullable(codec, undefined);
/** `codec`, reading a field the port has not set yet as `initial`. */
export const withDefault = (codec, initial) => ({ enc: (v, ...rest) => codec.enc(v ?? initial, ...rest), dec: codec.dec });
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
/** Named booleans packed into one bitmask integer. */
export const bitFlags = pairs => ({
    enc: mask => mapEntries(pairs, ([k, b]) => [k, !!(mask & b)]),
    dec: w => pairs.reduce((m, [k, b]) => m | (w[k] && b), 0),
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
/** A field mirrored across two port paths (e.g., `context.X` and `svc.context.X`). */
export const dualSync = (a, b, codec) => ({
    enc: (o, ctx) => codec.enc(readPath(o, a) || readPath(o, b), ctx),
    dec: (w, ctx, o) => { const v = codec.dec(w, ctx); writePath(o, a, v); writePath(o, b, v); },
});

// ── registry vocabularies ────────────────────────────────────────────────
const enumCache = new Map();
/**
 * A ruleset enum.  The port's value of an entry is `values[i]` when given,
 * else the registry's cValue, else its cIndex, else its position.
 */
export function enumOf(name, values = null) {
    if (!values && enumCache.has(name)) return enumCache.get(name);
    const entries = registry.enums[name];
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
function extended(base, added) {
    return {
        ...base,
        enc: v => base.toKey.get(v) ?? moduleKey(added().find(([val]) => val === v)?.[1]),
        dec: w => base.toValue.get(w) ?? added().find(([, type]) => moduleKey(type) === w)[0],
        /** Every [key, port value] of the game: the ruleset's, then the modules'. */
        all: () => [...base.toValue, ...added().map(([val, type]) => [moduleKey(type), val])],
    };
}
export const moduleKey = type => type && `mod:${type.id}`;
/** A module species has the index ext_types gave it, after NetHack's own. */
export const monsterKey = extended(enumOf('monster'), () => Object.entries(ext_types.monsters).map(([m, t]) => [Number(m), t]));
export const artifactKey = extended(enumOf('artifact'), () => Object.values(ext_types.artifacts).map(t => [t.index, t]));
export const species = orNull(monsterKey, -1);
export const terrain = enumOf('terrain');
export const mapSymbol = enumOf('mapSymbol');
/** C's AM_* mask (align.h Amask2align). */
export const alignMask = enumOf('alignment', [4, 2, 1, 0]);
/** Every slot of the object table: object types and appearance-only slots. */
export const objectSlot = (() => {
    const types = enumOf('object'), looks = enumOf('objectAppearance');
    return { enc: v => types.toKey.get(v) ?? looks.toKey.get(v), dec: w => types.toValue.get(w) ?? looks.toValue.get(w), types, looks };
})();
export const objectKey = objectSlot.types;
/** The keys of the set bits of a mask, in registry order. */
export const bitNames = name => {
    const entries = registry.enums[name].map((e, i) => [e.key, e.cValue ?? (1 << i)]);
    return {
        enc: v => entries.filter(([, b]) => v & b).map(([k]) => k),
        dec: w => w.reduce((m, k) => m | entries.find(([key]) => key === k)[1], 0),
    };
};

// ── identities ───────────────────────────────────────────────────────────
/** A dungeon's name in a record: a branch a module replaces keeps Sokoban's (FIELDS.md 4.1.1). */
export const dungeonName = dnum => ext_branch() && dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[dnum].dname;
/** A numeric id formatted as "<prefix>:<n>". */
export const prefixed = p => ({ enc: v => `${p}:${v}`, dec: w => Number(w.slice(p.length + 1)) });
/** A coordinate-derived id "<prefix>:<x>:<y>" (discarded on decode; position holds x/y). */
export const coordId = (p, x, y) => ({ enc: o => `${p}:${o[x]}:${o[y]}`, dec: () => {} });
/** A d_level; a level that was never set (dlevel 0) is null. */
export const levelId = {
    enc: v => v?.dlevel ? `level:${ledger_no(v)}` : null,
    dec: w => w === null ? { dnum: 0, dlevel: 0 } : ledgerLevel(Number(w.slice(6))),
};
export function ledgerLevel(ledger) {
    const dnum = game.dungeons.findLastIndex(dgn => dgn.ledger_start < ledger);
    return { dnum, dlevel: ledger - game.dungeons[dnum].ledger_start };
}
/** A plain "<kind>:<number>" identity that need not resolveSchemaReference; 0 is null. */
export const historic = kind => orNull(prefixed(kind), 0);
/**
 * A JSON Pointer `$ref` to an object or monster record (FIELDS.md 0 & 3.1).
 * Export writes `#/entities/<kind>s/<id>` within the same part (`ctx.part`), or
 * `<partId>#/entities/<kind>s/<id>` across parts using `ctx.savePartOwner`.
 * Import calls `ctx.resolveEntity(kind, id)` which lazily creates a shared shell on first
 * mention so forward references and cycles resolveSchemaReference in one pass.
 */
export const crossPartEntityReference = kind => ({
    enc: (v, ctx) => {
        if (!v) return null;
        const part = ctx.savePartOwner.get(v);
        return { $ref: `${part === ctx.part ? '' : part}#/entities/${kind}s/${entityId(kind, v)}` };
    },
    dec: (w, ctx) => w === null ? null : ctx.resolveEntity(kind, w.$ref.slice(w.$ref.lastIndexOf('/') + 1)),
});
export const objectRef = crossPartEntityReference('object'), monsterRef = crossPartEntityReference('monster');
export const entityId = (kind, e) => `${kind}:${kind === 'object' ? e.o_id : e.m_id}`;
/** Nodes of a linked list in head-first order. */
export function members(head, next = 'next') {
    const nodes = [];
    for (let n = head; n; n = n[next]) nodes.push(n);
    return nodes;
}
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
export const chain = (kind, next) => ({
    enc: head => members(head, next).map(n => entityId(kind, n)),
    dec: (w, ctx) => linkList(w.map(id => ctx.resolveEntity(kind, id)), next),
});
export const objChain = chain('object', 'nobj'), monChain = chain('monster', 'nmon');
/** A room number biased by C's ROOMOFFSET, or an unbiased one. */
export const roomId = (offset = 3) => ({ enc: v => `room:${v - offset}`, dec: w => Number(w.slice(5)) + offset });
/** urooms-style strings: one character per room, code = room number + ROOMOFFSET. */
const roomString = {
    enc: v => [...(v ?? '')].map(ch => `room:${ch.charCodeAt(0) - 3}`),
    dec: w => w.map(id => String.fromCharCode(Number(id.slice(5)) + 3)).join(''),
};
