// livesnap_codecs.js — bidirectional value codecs for Livesnap (phase2/state/FIELDS.md 1, 3.1).
//
// Architecture:
//   Every record table in js/livesnap_fields.js is an array of [wireName, ownerPath, codec]
//   rows.  encode() and decode() below are the ONLY two table walkers, so export and
//   import stay symmetric by construction.
//
//   - A codec is { enc(value, ctx, owner), dec(wire, ctx, owner, currentAtPath) }.
//   - An empty ownerPath ('') passes `owner` itself to the codec (for fields that span
//     multiple C struct members or mutate `owner` directly on decode).
//   - mapped() derives scalar/enum codecs straight from phase2/state/livesnap.schema.json;
//     enumOf() and bitNames() read all vocabularies and C indices/values directly from
//     phase2/state/nethack-5.0.0.json so no enum tables are duplicated in JS.
//   - extended() layers module-added monster/artifact types ("mod:<id>", FIELDS.md 4.1.1)
//     onto base ruleset enums.
//
// Codec groups in this file:
//   1. Table builders & walkers: fields, schemaChoice, mapped, encode, decode
//   2. Scalars & combinators:    int, flag, bool, text, int64, same, constant,
//                                orNull, orAbsent, withDefault, listOf, record, coord, point
//   3. Registry vocabularies:    enumOf, choice, extended, monsterKey, artifactKey,
//                                objectSlot, bitNames
//   4. Canonical IDs & $refs:    dungeonName, levelId, ledgerLevel, historic, ref,
//                                entityId, chain, roomId, roomString
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { game } from './gstate.js';
import { ledger_no } from './dungeon.js';
import { ext_types, ext_branch } from './ext_host.js';

export { registry, schema };

/** A group of fields sharing a codec, with explicit wire-to-owner paths. */
export const fields = (codec, paths) => Object.entries(paths).map(([wire, path]) => [wire, path, codec]);
/** An inline wire vocabulary in the schema, in its declared order. */
export const schemaChoice = (record, field, values) => {
    const node = schema.$defs[record].properties[field], codec = choice(node.enum, values);
    return node['x-livesnap-default'] ? withDefault(codec, codec.dec(node.default)) : codec;
};

/** A field map with scalar types supplied by the schema; tuples name custom codecs. */
export function mapped(name, paths, booleans = flag) {
    const properties = schema.$defs[name].properties;
    return Object.entries(paths).map(([wire, path]) => {
        if (Array.isArray(path)) return [wire, ...path];
        const node = properties[wire], ref = node.$ref;
        const codec = ref === '#/$defs/int64' ? int64 : ref?.startsWith('#/$defs/enum_')
            ? enumOf(ref.slice(13)) : { integer: int, boolean: booleans, string: text, array: same }[node.type];
        if (!codec) throw new Error(`livesnap: ${name}.${wire} needs a codec`);
        return [wire, path, codec];
    });
}

const read = (owner, path) => path.split('.').reduce((at, key) => at?.[key], owner);
function write(owner, path, value) {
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
        const value = codec.enc(path ? read(owner, path) : owner, ctx, owner);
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
        const value = codec.dec(wire[name], ctx, owner, path ? read(owner, path) : owner);
        if (path && value !== undefined) write(owner, path, value);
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
/** A C long or unsigned long, as a decimal string. */
export const int64 = { enc: v => String(BigInt(Math.trunc(Number(v ?? 0)))), dec: v => Number(v) };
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
export const coord = (xField = 'x', yField = 'y') => ({
    enc: owner => [owner?.[xField] | 0, owner?.[yField] | 0],
    dec: (w, ctx, owner, at) => { at[xField] = w[0]; at[yField] = w[1]; },
});
/** A {x, y} object of its own. */
export const point = {
    enc: v => [v?.x | 0, v?.y | 0],
    dec: w => ({ x: w[0], y: w[1] }),
};

// ── registry vocabularies ────────────────────────────────────────────────
/**
 * A ruleset enum.  The port's value of an entry is `values[i]` when given,
 * else the registry's cValue, else its cIndex, else its position.
 */
export function enumOf(name, values = null) {
    const entries = registry.enums[name];
    return choice(entries.map(entry => entry.key),
        values ? Array.from(values) : entries.map((entry, i) => entry.cValue ?? entry.cIndex ?? i), 0);
}
/** An inline vocabulary, in the order of its port values. */
export function choice(keys, values = keys.map((_, i) => i), initial = values[0]) {
    const comparable = v => typeof v === 'boolean' ? Number(v) : v;
    const toKey = new Map(values.map((v, i) => [comparable(v), keys[i]]));
    const toValue = new Map(keys.map((key, i) => [key, values[i]]));
    return {
        enc: v => toKey.get(comparable(v ?? initial)),
        dec: w => {
            if (!toValue.has(w)) throw new Error(`livesnap: unknown enum value "${w}"`);
            return toValue.get(w);
        },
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
        enc: v => base.toKey.get(v) ?? moduleKey(added().find(([value]) => value === v)?.[1]),
        dec: w => base.toValue.get(w) ?? added().find(([, type]) => moduleKey(type) === w)[0],
        /** Every [key, port value] of the game: the ruleset's, then the modules'. */
        all: () => [...base.toValue, ...added().map(([value, type]) => [moduleKey(type), value])],
    };
}
export const moduleKey = type => type && `mod:${type.id}`;
/** A module species has the index ext_types gave it, after NetHack's own. */
export const monsterKey = extended(enumOf('monster'), () => Object.entries(ext_types.monsters).map(([mndx, type]) => [Number(mndx), type]));
export const artifactKey = extended(enumOf('artifact'), () => Object.values(ext_types.artifacts).map(type => [type.index, type]));
export const species = orNull(monsterKey, -1);
export const terrain = enumOf('terrain');
export const mapSymbol = enumOf('mapSymbol');
export const alignment = enumOf('alignment');
/** C's AM_* mask (align.h Amask2align). */
export const alignMask = enumOf('alignment', [4, 2, 1, 0]);
export const gender = enumOf('gender');
/** Every slot of the object table: object types and appearance-only slots. */
export const objectSlot = (() => {
    const types = enumOf('object'), looks = enumOf('objectAppearance');
    return {
        enc: v => types.toKey.get(v) ?? looks.toKey.get(v),
        dec: w => types.toValue.get(w) ?? looks.toValue.get(w),
        types, looks,
    };
})();
export const objectKey = objectSlot.types;
/** The keys of the set bits of a mask, in registry order. */
export const bitNames = name => {
    const entries = registry.enums[name];
    return {
        enc: v => entries.filter(e => v & e.cValue).map(e => e.key),
        dec: w => w.reduce((mask, key) => mask | entries.find(e => e.key === key).cValue, 0),
    };
};

// ── identities ───────────────────────────────────────────────────────────
/** A dungeon's name in a record: a branch a module replaces keeps Sokoban's (FIELDS.md 4.1.1). */
export const dungeonName = dnum => ext_branch() && dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[dnum].dname;
/** A d_level; a level that was never set (dlevel 0) is null. */
export const levelId = {
    enc: v => v?.dlevel ? `level:${ledger_no(v)}` : null,
    dec: w => w === null ? { dnum: 0, dlevel: 0 } : ledgerLevel(Number(w.slice(6))),
};
export function ledgerLevel(ledger) {
    const dnum = game.dungeons.findLastIndex(dgn => dgn.ledger_start < ledger);
    return { dnum, dlevel: ledger - game.dungeons[dnum].ledger_start };
}
/** A plain "<kind>:<number>" identity that need not resolve; 0 is null. */
export const historic = kind => ({
    enc: v => v ? `${kind}:${v}` : null,
    dec: w => w === null ? 0 : Number(w.slice(kind.length + 1)),
});
/**
 * A JSON Pointer `$ref` to an object or monster record (FIELDS.md 0 & 3.1).
 * Export writes `#/entities/<kind>s/<id>` within the same part (`ctx.part`), or
 * `<partId>#/entities/<kind>s/<id>` across parts using `ctx.partOf`.
 * Import calls `ctx.entity(kind, id)` which lazily creates a shared shell on first
 * mention so forward references and cycles resolve in one pass.
 */
export const ref = kind => ({
    enc: (v, ctx) => {
        if (!v) return null;
        const id = entityId(kind, v), part = ctx.partOf.get(v);
        return { $ref: `${part === ctx.part ? '' : part}#/entities/${kind}s/${id}` };
    },
    dec: (w, ctx) => w === null ? null : ctx.entity(kind, w.$ref.slice(w.$ref.lastIndexOf('/') + 1)),
});
export const entityId = (kind, entity) => `${kind}:${kind === 'object' ? entity.o_id : entity.m_id}`;
/** Nodes of a linked list in head-first order. */
export function members(head, next = 'next') {
    const nodes = [];
    for (let node = head; node; node = node[next]) nodes.push(node);
    return nodes;
}
/** A chain of entities (nobj, nmon, ...) as an array of ids, head first. */
export const chain = (kind, next) => ({
    enc: head => members(head, next).map(node => entityId(kind, node)),
    dec: (w, ctx) => {
        const members = w.map(id => ctx.entity(kind, id));
        members.forEach((member, i) => { member[next] = members[i + 1] ?? null; });
        return members[0] ?? null;
    },
});
/** A room number biased by C's ROOMOFFSET, or an unbiased one. */
export const roomId = (offset = 3) => ({
    enc: v => `room:${v - offset}`,
    dec: w => Number(w.slice(5)) + offset,
});
/** urooms-style strings: one character per room, code = room number + ROOMOFFSET. */
export const roomString = {
    enc: v => [...(v ?? '')].map(ch => `room:${ch.charCodeAt(0) - 3}`),
    dec: w => w.map(id => String.fromCharCode(Number(id.slice(5)) + 3)).join(''),
};
