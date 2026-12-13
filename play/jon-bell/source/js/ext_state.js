// Persistent Extension state. The host creates each map before install.
// Livesnap replaces the installed maps and Undo restores them with game.
import { game } from './gstate.js';

export const stateOperations = {
    // Look up the map on every call. Undo and import can both replace it
    // while the bound method survives. Neither reads nor writes lend out
    // mutable references to the game's copy.
    'state.get': (mod, key) => {
        const state = game.ext.state[mod.id];
        return Object.hasOwn(state, key) ? cloneData(state[key]) : undefined;
    },
    'state.set': (mod, key, value) => {
        game.ext.state[mod.id][key] = ext_storable(key, value);
    },
};

export function replaceInstalledState(loaded, moduleState) {
    for (const mod of loaded) {
        const saved = moduleState[mod.id];
        if ('schema_version' in saved && saved.schema_version !== mod.version)
            throw new TypeError(`extension ${mod.id}: version ${saved.schema_version} != ${mod.version}`);
        game.ext.state[mod.id] = cloneData(saved);
    }
}

// Reads and event payloads already contain data values.
export function cloneData(v) {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.length ? v.map(cloneData) : [];
    const copy = { ...v };
    for (const k in copy)
        if (copy[k] != null && typeof copy[k] === 'object') copy[k] = cloneData(copy[k]);
    return copy;
}

// In a Livesnap global part, a stored value lives at depth 5:
// global -> extensions -> modules.v1 -> moduleState -> <modId> -> <key>.
// Limits: <= 256 total nesting levels, <= 1,048,576 Unicode code points/string.
const STATE_DEPTH = 256, VALUE_DEPTH = 5, STRING_LIMIT = 1048576;

// A missing key reads as undefined. Writing undefined stores null.
// JSON.parse also supplies the SyntaxError for a non-JSON top-level value
// such as a function. Validate the resulting data tree, including array holes
// that JSON.stringify converted to null.
export function ext_storable(key, value) {
    if (key === '__proto__' || typeof value === 'string') {
        check(key, value, VALUE_DEPTH);
        return value;
    }
    if (value == null || typeof value === 'boolean') return value ?? null;
    // JSON writes -0 as 0. Even an empty array can supply its own toJSON.
    if (typeof value === 'number') return Number.isFinite(value) ? value || 0 : null;
    const clone = JSON.parse(JSON.stringify(value));
    function check(name, member, depth) {
        // Fast-path UTF-16 length <= STRING_LIMIT before counting code points.
        if (name === '__proto__' || depth > STATE_DEPTH
            || (typeof member === 'string' && member.length > STRING_LIMIT && [...member].length > STRING_LIMIT)
            || (name === 'constructor' && member && Object.hasOwn(member, 'prototype')))
            throw new TypeError(`api.state.set: a save cannot hold ${name}`);
        if (member && typeof member === 'object')
            for (const [inner, value] of Object.entries(member)) check(inner, value, depth + 1);
    }
    check(key, clone, VALUE_DEPTH);
    return clone;
}
