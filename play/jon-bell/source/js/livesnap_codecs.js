// livesnap_codecs.js — how one port value becomes one Livesnap wire value, and back.
//
// A codec is { enc(value, ctx, owner), dec(wire, ctx, owner) }.  A field table
// (livesnap_fields.js) is a list of rows [wireName, ownerPath, codec]; encode()
// and decode() below are the only two walkers.  An empty ownerPath hands the
// codec the owner itself, for records whose fields live side by side in C.
// Enum and bitset vocabularies come from the kit's ruleset registry.
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { game } from './gstate.js';
import { ledger_no } from './dungeon.js';

export { registry };

const read = (owner, path) => path.split('.').reduce((at, key) => at?.[key], owner);
function write(owner, path, value) {
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((at, key) => at[key] ??= {}, owner)[last] = value;
}

export function encode(table, owner, ctx) {
    const wire = {};
    for (const [name, path, codec] of table) {
        const value = codec.enc(path ? read(owner, path) : owner, ctx, owner);
        if (value !== undefined) wire[name] = value;
    }
    return wire;
}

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
export const flag = { enc: v => !!v, dec: v => v };
export const not = { enc: v => !v, dec: v => !v };
export const text = { enc: v => v ?? '', dec: v => v };
/** A C long or unsigned long, as a decimal string. */
export const int64 = { enc: v => String(BigInt(Math.trunc(Number(v ?? 0)))), dec: v => Number(v) };
/** A value the port keeps as-is and the wire keeps as-is. */
export const same = { enc: v => v, dec: v => v };
export const constant = value => ({ enc: () => value, dec: () => undefined });
/** `codec`, with the port's `none` value written as null. */
export const orNull = (codec, none = 0) => ({
    enc: (v, ctx, owner) => (v ?? none) === none ? null : codec.enc(v, ctx, owner),
    dec: (w, ctx, owner) => w === null ? none : codec.dec(w, ctx, owner),
});
/** `codec`, reading a field the port has not set yet as `initial`. */
export const withDefault = (codec, initial) => ({ enc: (v, ...rest) => codec.enc(v ?? initial, ...rest), dec: codec.dec });
/** `codec` for a field the port leaves unset when there is nothing: null on the wire. */
export const orAbsent = codec => ({
    enc: (v, ctx, owner) => v == null ? null : codec.enc(v, ctx, owner),
    dec: (w, ctx, owner) => w === null ? undefined : codec.dec(w, ctx, owner),
});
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
    const toKey = new Map(), toValue = new Map();
    registry.enums[name].forEach((entry, i) => {
        const value = values ? values[i] : entry.cValue ?? entry.cIndex ?? i;
        toKey.set(value, entry.key);
        toValue.set(entry.key, value);
    });
    return {
        enc: v => toKey.get(typeof v === 'boolean' ? Number(v) : v ?? 0),
        dec: w => {
            if (!toValue.has(w)) throw new Error(`livesnap: unknown ${name} "${w}"`);
            return toValue.get(w);
        },
        toKey, toValue,
    };
}
/** An enum this file spells out itself: keys in order of the port's values. */
export function choice(keys, values = keys.map((_, i) => i)) {
    return {
        enc: v => keys[values.indexOf(typeof v === 'boolean' ? Number(v) : v ?? values[0])],
        dec: w => values[keys.indexOf(w)],
    };
}
export const monsterKey = enumOf('monster');
export const species = orNull(monsterKey, -1);
export const terrain = enumOf('terrain');
export const mapSymbol = enumOf('mapSymbol');
export const alignment = enumOf('alignment', [1, 0, -1, -128]);
/** C's AM_* mask (align.h Amask2align). */
export const alignMask = enumOf('alignment', [4, 2, 1, 0]);
export const gender = enumOf('gender', [0, 1, 2, 3]);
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
 * A reference to an object or monster record.  ctx.partOf maps an entity to
 * the part that owns it; ctx.part is the part being written; ctx.entity()
 * returns the port object for an id, making it on first mention.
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
/** A chain of entities (nobj, nmon, ...) as an array of ids, head first. */
export const chain = (kind, next) => ({
    enc: head => {
        const ids = [];
        for (let at = head; at; at = at[next]) ids.push(entityId(kind, at));
        return ids;
    },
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
