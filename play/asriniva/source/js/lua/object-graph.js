// A command checkpoint restores native memory, but a Lua state's objects live
// in JS. Copy everything reachable from one state so the checkpoint can put it
// back in place. Closures and native mirrors keep their object identities, and
// objects created after the copy become unreachable again.
const isProxy = globalThis.process?.versions?.node
    ? (await import('node:util')).types.isProxy
    : () => true;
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

// Entries of the object being copied. Most objects are unchanged since the last snapshot and need no new copy.
let scratch = [];

function copyObject(object, reach) {
    let count = 0;
    if (object instanceof Map) {
        for (const [key, value] of object) {
            scratch[count++] = key;
            scratch[count++] = value;
            reach(key);
            reach(value);
        }
        return shareCopy(object, count);
    }
    if (object instanceof Set) {
        for (const value of object) {
            scratch[count++] = value;
            reach(value);
        }
        return shareCopy(object, count);
    }
    const proxied = isProxy(object), isArray = Array.isArray(object);
    if (!proxied && isArray && isDensePlainArray(object)) {
        for (; count < object.length; count++) reach(scratch[count] = object[count]);
        return shareCopy(object, count, true);
    }
    // Field descriptors bypass the get and set traps of register proxies and own accessors.
    // Accessors derive from other fields. Read-only fields cannot change.
    for (const key of Object.keys(object)) {
        let v, writable = true;
        if (proxied || maybeAccessorKey.has(key)) {
            const field = Object.getOwnPropertyDescriptor(object, key);
            v = field.value;
            writable = !!field.writable;
        } else {
            v = object[key];
        }
        reach(v);
        scratch[count++] = key;
        scratch[count++] = writable ? v : unchanged;
    }
    return isArray ? { length: object.length, fields: scratch.slice(0, count) } : shareCopy(object, count);
}

function shareCopy(object, count, dense = false) {
    const prior = latestCopies.get(object), before = prior?.items ?? prior;
    if (before?.length === count) {
        let i = 0;
        while (i < count && Object.is(scratch[i], before[i])) i++;
        if (i === count) return prior;
    }
    const items = scratch.slice(0, count), copy = dense ? { tag: denseArrayTag, items } : items;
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
    const seen = new Set([root]), pending = [root], objects = [], copies = [];
    const reach = value => {
        if (value === null || typeof value !== 'object' && typeof value !== 'function' || seen.has(value)) return;
        seen.add(value);
        pending.push(value);
    };
    while (pending.length) {
        const object = pending.pop();
        // The entries of a weak collection cannot be listed.
        if (ArrayBuffer.isView(object) || object instanceof WeakMap || object instanceof WeakSet || object instanceof WeakRef) return;
        // Allocation records and compiled prototypes are frozen. The heap also lists the strings they hold.
        if (Object.isFrozen(object)) continue;
        objects.push(object);
        copies.push(copyObject(object, reach));
    }
    scratch = [];
    return () => {
        for (let i = 0; i < objects.length; i++) restoreObject(objects[i], copies[i]);
    };
}
