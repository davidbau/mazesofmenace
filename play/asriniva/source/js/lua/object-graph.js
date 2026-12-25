// A command checkpoint restores native memory, but a Lua state's objects live
// in JS. Copy everything reachable from one state so the checkpoint can put it
// back in place. Closures and native mirrors keep their object identities, and
// objects created after the copy become unreachable again.
const unchanged = Symbol('unchanged');

function copyObject(object, visit) {
    if (object instanceof Map) {
        const entries = [];
        for (const [key, value] of object) entries.push(key, value), visit(key), visit(value);
        return entries;
    }
    if (object instanceof Set) {
        const values = [...object];
        values.forEach(visit);
        return values;
    }
    // Field descriptors bypass the get and set traps of register proxies.
    // Accessors derive from other fields. Read-only fields cannot change.
    const fields = [];
    for (const key of Object.keys(object)) {
        const field = Object.getOwnPropertyDescriptor(object, key);
        visit(field.value);
        fields.push(key, field.writable ? field.value : unchanged);
    }
    return Array.isArray(object) ? {length:object.length, fields} : fields;
}

function restoreObject(object, copy) {
    if (object instanceof Map) {
        object.clear();
        for (let i = 0; i < copy.length; i += 2) object.set(copy[i], copy[i + 1]);
        return;
    }
    if (object instanceof Set) {
        object.clear();
        for (const value of copy) object.add(value);
        return;
    }
    let fields = copy;
    if (Array.isArray(object)) {
        Object.defineProperty(object, 'length', {value:copy.length});
        fields = copy.fields;
    }
    const keys = Object.keys(object);
    if (keys.length * 2 !== fields.length || keys.some((key, i) => key !== fields[2 * i])) {
        const kept = new Set(fields.filter((_, i) => i % 2 === 0));
        for (const key of keys) if (!kept.has(key)) delete object[key];
    }
    for (let i = 0; i < fields.length; i += 2) {
        const key = fields[i], value = fields[i + 1];
        if (value === unchanged) continue;
        const field = Object.getOwnPropertyDescriptor(object, key);
        if (!field) Object.defineProperty(object, key, {value, writable:true, enumerable:true, configurable:true});
        else if (field.value !== value) Object.defineProperty(object, key, {value});
    }
}

export function captureObjectGraph(root) {
    const seen = new Set([root]), pending = [root], objects = [], copies = [], weakMaps = new Map();
    const visit = value => {
        if (value !== null && (typeof value === 'object' || typeof value === 'function') && !seen.has(value)) {
            seen.add(value);
            pending.push(value);
        }
    };
    // A weak map cannot be listed. Its entries keyed by reachable objects can be.
    for (let found = true; found;) {
        while (pending.length) {
            const object = pending.pop();
            if (object instanceof WeakMap) weakMaps.set(object, new Map());
            else if (ArrayBuffer.isView(object) || object instanceof WeakSet || object instanceof WeakRef) return;
            else objects.push(object), copies.push(copyObject(object, visit));
        }
        found = false;
        for (const [map, entries] of weakMaps) for (const key of seen)
            if (!entries.has(key) && map.has(key)) {
                entries.set(key, map.get(key));
                visit(entries.get(key));
                found = true;
            }
    }
    const keys = [...seen];
    return () => {
        objects.forEach((object, i) => restoreObject(object, copies[i]));
        for (const [map, entries] of weakMaps) for (const key of keys)
            if (entries.has(key)) map.set(key, entries.get(key));
            else map.delete(key);
    };
}
