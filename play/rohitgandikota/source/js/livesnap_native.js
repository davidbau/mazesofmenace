// Shared native representations for the entity and terrain projection passes.
import { LivesnapError } from './livesnap.js';

export function requireNative(ok, path, reason) {
    if (!ok) throw new LivesnapError(path, reason);
}
export function nativeInteger(value, path) {
    const n = Number(value);
    requireNative(Number.isSafeInteger(n) && BigInt(n) === BigInt(value), path, 'native integer would lose precision');
    return n;
}
export function wireInteger(value, path) {
    return String(nativeInteger(value ?? 0, path));
}

// Native text owners store C bytes. A malformed sequence is an explicit
// unsupported export, never a replacement-character or Latin-1 conversion.
export function nativeText(value) {
    return value === null ? null : Array.from(new TextEncoder().encode(value), b => String.fromCharCode(b)).join('');
}
export function wireText(value, path) {
    if (value == null) return null;
    if (typeof value === 'string' && !/[^\x00-\x7f]/.test(value)) return value;
    requireNative([...value].every(c => c.charCodeAt(0) <= 255), path, 'native text is not a C byte string');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value, c => c.charCodeAt(0))); }
    catch { throw new LivesnapError(path, 'native text is not valid UTF-8'); }
}

// The caller supplies reset/overlaid native tables. Extension registrations
// carry semantic keys and native indexes, never a hardcoded module identity.
export function nativeTables(registry, { objects, mons, dungeons, dungeonKeys, extensionTypes }) {
    const enums = Object.fromEntries(Object.entries(registry.enums).map(([kind, rows]) =>
        [kind, new Map(rows.map(row => [row.key, row]))]));
    for (const [kind, field] of [['object', 'objects'], ['monster', 'monsters'], ['artifact', 'artifacts']]) {
        for (const added of extensionTypes?.[field] || []) {
            const like = registry.enums[kind].find(r => r.cIndex === added.like);
            requireNative(kind === 'artifact' || like, added.key, 'extension base type is not registered');
            enums[kind].set(added.key, { ...like, key: added.key, cIndex: added.index });
        }
    }
    // Build after extension overlays, preserving the first row for aliases.
    // This index belongs to this table set, not to mutable game state.
    const byIndex = {};
    for (const [kind, rows] of Object.entries(enums)) {
        const index = byIndex[kind] = new Map();
        for (const row of rows.values())
            if (!index.has(row.cIndex)) index.set(row.cIndex, row);
    }
    const lookup = (kind, key) => {
        const row = enums[kind]?.get(key);
        requireNative(row, `${kind}.${key}`, 'type is not registered'); return row;
    };
    return { registry, objects, mons, dungeons, dungeonKeys, lookup,
        entries(kind) { return enums[kind].values(); },
        index(kind, key) {
            const row = lookup(kind, key);
            requireNative(Number.isInteger(row.cIndex), key, 'type has no native index'); return row.cIndex;
        },
        key(kind, index) {
            const row = byIndex[kind].get(index);
            requireNative(row && row.cIndex === index, `${kind}.${index}`, 'native type is not registered'); return row.key;
        } };
}

export function nativeLevel(id, tables) {
    const ledger = Number((typeof id === 'string' ? id : id.levelId).slice(6));
    const dnum = tables.dungeons?.findIndex(d => ledger > d.ledger_start && ledger <= d.ledger_start + d.num_dunlevs);
    requireNative(dnum >= 0, String(id), 'level has no native dungeon address');
    return { dnum, dlevel: ledger - tables.dungeons[dnum].ledger_start };
}
export function wireLevel(level, tables, address = false) {
    const d = tables.dungeons?.[level?.dnum];
    requireNative(d && level.dlevel > 0 && level.dlevel <= d.num_dunlevs, 'level', 'native dungeon address is invalid');
    const ledger = d.ledger_start + level.dlevel, levelId = `level:${ledger}`;
    if (!address) return levelId;
    requireNative(tables.dungeonKeys?.[level.dnum], levelId, 'canonical dungeon key must be supplied by dungeon owner');
    return { levelId, dungeon: tables.dungeonKeys[level.dnum], depth: d.depth_start + level.dlevel - 1, ledger };
}

export function entityRef(entity, kind, part, entities) {
    const id = `${kind === 'objects' ? 'object' : 'monster'}:${entity?.[kind === 'objects' ? 'o_id' : 'm_id']}`;
    requireNative(entity && entities[kind].get(id) === entity && entities.parts.has(id), id, 'native identity is not registered');
    const owner = entities.parts.get(id);
    return { $ref: `${owner === part ? '' : owner}#/entities/${kind}/${id}` };
}
