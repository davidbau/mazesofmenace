// A command checkpoint restores native memory, but a Lua state's objects live
// in JS. Copy everything reachable from one state so the checkpoint can put it
// back in place. Closures and native mirrors keep their object identities, and
// objects created after the copy become unreachable again.
import { types } from 'node:util';

const { isProxy } = types;
const unchanged = Symbol('unchanged');
const denseArrayTag = Symbol('denseArray');
// Snapshots of one state share the copy of every object that did not change between them.
const latestCopies = new WeakMap();
const maybeAccessorKey = new Set(['bytes', 'value', 'args', 'work', 'linenumber']);

function isDensePlainArray(arr) {
    const len = arr.length;
    for (let i = 0; i < len; i++) {
        if (!(i in arr)) return false;
    }
    return true;
}

function copyObject(object, seen, pending) {
    if (object instanceof Map) {
        const entries = new Array(object.size * 2);
        let idx = 0;
        for (const [key, value] of object) {
            entries[idx++] = key;
            entries[idx++] = value;
            if (key !== null && (typeof key === 'object' || typeof key === 'function') && !seen.has(key)) {
                seen.add(key);
                pending.push(key);
            }
            if (value !== null && (typeof value === 'object' || typeof value === 'function') && !seen.has(value)) {
                seen.add(value);
                pending.push(value);
            }
        }
        return entries;
    }
    if (object instanceof Set) {
        const values = [...object];
        for (let i = 0; i < values.length; i++) {
            const value = values[i];
            if (value !== null && (typeof value === 'object' || typeof value === 'function') && !seen.has(value)) {
                seen.add(value);
                pending.push(value);
            }
        }
        return values;
    }
    const proxied = isProxy(object);
    if (!proxied && Array.isArray(object) && isDensePlainArray(object)) {
        const snap = object.slice();
        for (let i = 0; i < snap.length; i++) {
            const v = snap[i];
            if (v !== null && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) {
                seen.add(v);
                pending.push(v);
            }
        }
        return { tag: denseArrayTag, items: snap };
    }
    // Field descriptors bypass the get and set traps of register proxies and own accessors.
    // Accessors derive from other fields. Read-only fields cannot change.
    const keys = Object.keys(object);
    const fields = new Array(keys.length * 2);
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        let v, writable = true;
        if (proxied || maybeAccessorKey.has(key)) {
            const field = Object.getOwnPropertyDescriptor(object, key);
            v = field.value;
            writable = !!field.writable;
        } else {
            v = object[key];
        }
        if (v !== null && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) {
            seen.add(v);
            pending.push(v);
        }
        fields[idx++] = key;
        fields[idx++] = writable ? v : unchanged;
    }
    return Array.isArray(object) ? { length: object.length, fields } : fields;
}

function shareCopy(object, copy) {
    const prior = latestCopies.get(object), before = prior?.items ?? prior, after = copy.items ?? copy;
    if (before?.length === after.length && Array.isArray(after) && after.every((value, i) => Object.is(value, before[i]))) return prior;
    latestCopies.set(object, copy);
    return copy;
}

function restoreObject(object, copy) {
    if (object instanceof Map) {
        object.clear();
        for (let i = 0; i < copy.length; i += 2) object.set(copy[i], copy[i + 1]);
        return;
    }
    if (object instanceof Set) {
        object.clear();
        for (let i = 0; i < copy.length; i++) object.add(copy[i]);
        return;
    }
    if (copy && copy.tag === denseArrayTag) {
        const items = copy.items;
        object.length = items.length;
        for (let i = 0; i < items.length; i++) object[i] = items[i];
        return;
    }
    let fields = copy;
    if (Array.isArray(object)) {
        Object.defineProperty(object, 'length', { value: copy.length });
        fields = copy.fields;
    }
    const keys = Object.keys(object);
    if (keys.length * 2 !== fields.length || keys.some((key, i) => key !== fields[2 * i])) {
        const kept = new Set();
        for (let i = 0; i < fields.length; i += 2) kept.add(fields[i]);
        for (let i = 0; i < keys.length; i++) if (!kept.has(keys[i])) delete object[keys[i]];
    }
    const proxied = isProxy(object);
    for (let i = 0; i < fields.length; i += 2) {
        const key = fields[i], value = fields[i + 1];
        if (value === unchanged) continue;
        if (!proxied && !maybeAccessorKey.has(key)) {
            if (object[key] !== value || !Object.hasOwn(object, key)) object[key] = value;
            continue;
        }
        const field = Object.getOwnPropertyDescriptor(object, key);
        if (!field) Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
        else if (field.value !== value) Object.defineProperty(object, key, { value });
    }
}

export function captureObjectGraph(root) {
    const seen = new Set([root]), pending = [root], objects = [], copies = [], weakMaps = new Map();
    // A weak map cannot be listed. Its entries keyed by reachable objects can be.
    for (let found = true; found;) {
        while (pending.length) {
            const object = pending.pop();
            if (object instanceof WeakMap) weakMaps.set(object, new Map());
            else if (ArrayBuffer.isView(object) || object instanceof WeakSet || object instanceof WeakRef) return;
            else if (Object.isFrozen(object)) {
                if (Array.isArray(object)) {
                    for (let i = 0; i < object.length; i++) {
                        const v = object[i];
                        if (v !== null && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) {
                            seen.add(v);
                            pending.push(v);
                        }
                    }
                } else {
                    const keys = Object.keys(object);
                    for (let i = 0; i < keys.length; i++) {
                        const v = object[keys[i]];
                        if (v !== null && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) {
                            seen.add(v);
                            pending.push(v);
                        }
                    }
                }
            } else {
                objects.push(object);
                copies.push(shareCopy(object, copyObject(object, seen, pending)));
            }
        }
        found = false;
        for (const [map, entries] of weakMaps) for (const key of seen)
            if (!entries.has(key) && map.has(key)) {
                const v = map.get(key);
                entries.set(key, v);
                if (v !== null && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) {
                    seen.add(v);
                    pending.push(v);
                }
                found = true;
            }
    }
    const keys = weakMaps.size ? [...seen] : null;
    return () => {
        for (let i = 0; i < objects.length; i++) restoreObject(objects[i], copies[i]);
        if (keys) {
            for (const [map, entries] of weakMaps) for (let i = 0; i < keys.length; i++) {
                const key = keys[i];
                if (entries.has(key)) map.set(key, entries.get(key));
                else map.delete(key);
            }
        }
    };
}
