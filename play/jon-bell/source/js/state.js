import { game } from './gstate.js';

export const IMMUTABLE = Symbol('immutable');
export const CLONE = Symbol('clone');
const MATCHING_IMAGE = Symbol('matching-image');
const LEAF_CONTAINER = Symbol('leaf-container');
const IMAGE_KEY_COUNT = Symbol('image-key-count');
const MAX_MATCH_DEPTH = 500;
const roots = [];
const shared = new Set();
let initialSessionState = null;
let latestImages = new Map();
let pendingRestoredCopies = null;

export default function stateRoot(...args) {
    const [get, set] = args;
    if (typeof get === 'function') roots.push({ get, set });
    else for (const container of args) roots.push({ get: () => container });
}

export { stateRoot };

export function stateValue(access) {
    stateRoot(access, access);
    return access;
}

export function stateShared(...objects) {
    for (const object of objects) {
        if (Object.isExtensible(object)) Object.defineProperty(object, IMMUTABLE, { value: true });
        else shared.add(object);
    }
}

function copiesWithHostHandles() {
    const copies = new Map();
    for (const handle of [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})])
        if (handle) copies.set(handle, handle);
    return copies;
}

class CopyOnWriteLevels extends Map {
    get(key) {
        const entry = super.get(key);
        if (!entry?.[IMMUTABLE]) return entry;
        const writable = cloneGraph({ ...entry }, copiesWithHostHandles());
        this.set(key, writable);
        return writable;
    }
    *entries() { for (const key of super.keys()) yield [key, this.get(key)]; }
    *values() { for (const key of super.keys()) yield this.get(key); }
    [Symbol.iterator]() { return this.entries(); }
    forEach(fn, receiver) { for (const [key, value] of this) fn.call(receiver, value, key, this); }
}

function matchesTypedArray(value, image) {
    let i = value.length;
    if (i !== image.length || Object.getPrototypeOf(value) !== Object.getPrototypeOf(image))
        return false;
    if (value instanceof Float32Array || value instanceof Float64Array
        || (typeof Float16Array === 'function' && value instanceof Float16Array)) {
        while (i--) if (!Object.is(value[i], image[i])) return false;
        return true;
    }
    while (i--) if (value[i] !== image[i]) return false;
    return true;
}

function matchesSequence(value, image, copyOf, depth) {
    const len = value.length;
    if (len !== image.length || Object.getPrototypeOf(value) !== Object.getPrototypeOf(image))
        return false;
    for (let i = 0; i < len; i++) {
        const item = value[i];
        if (item === undefined) {
            if (image[i] !== undefined || (i in value) !== (i in image)) return false;
            continue;
        }
        const resolved = copyOf && typeof item === 'object' && item !== null ? copyOf(item, depth) : item;
        if (!Object.is(resolved, image[i])) return false;
    }
    return true;
}

function matchesRecord(value, image, proto, copyOf, depth) {
    if (proto !== Object.getPrototypeOf(image)) return false;
    const plain = proto === Object.prototype || proto === null;
    let count = 0;
    for (const key in value) {
        if (!plain && !Object.hasOwn(value, key)) continue;
        const item = value[key];
        const resolved = copyOf && typeof item === 'object' && item !== null ? copyOf(item, depth) : item;
        if ((item === undefined && !Object.hasOwn(image, key))
            || !Object.is(resolved, image[key]))
            return false;
        count++;
    }
    if (!plain && count === 0) return false;
    let imageCount = image[IMAGE_KEY_COUNT];
    if (imageCount === undefined) {
        imageCount = 0;
        for (const key in image) if (plain || Object.hasOwn(image, key)) imageCount++;
        if (Object.isExtensible(image)) Object.defineProperty(image, IMAGE_KEY_COUNT, { value: imageCount });
    }
    return count === imageCount;
}

function matchesMap(value, image) {
    if (!(image instanceof Map) || value.size !== image.size
        || Object.getPrototypeOf(value) !== Object.getPrototypeOf(image))
        return false;
    const entries = image.entries();
    for (const [key, item] of value) {
        const [imageKey, imageItem] = entries.next().value;
        if (!Object.is(key, imageKey) || !Object.is(item, imageItem)) return false;
    }
    return true;
}

function shallowClone(value, proto) {
    if (proto === undefined) return value.slice();
    return proto === Object.prototype ? { ...value } : { __proto__: proto, ...value };
}

function cloneGraph(source, copies, { inPlace = [], elsewhere, images, markLeafContainers = false, detached = false } = {}) {
    const pending = [];
    const skipLeafContainers = !detached && !images;
    const needsCopy = v => typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE]);

    const reuseImage = (value, image, proto, depth) => {
        const childCopy = !image[LEAF_CONTAINER] && depth < MAX_MATCH_DEPTH ? copyOf : null;
        if (childCopy) copies.set(value, MATCHING_IMAGE);
        const matched = proto === undefined
            ? matchesSequence(value, image, childCopy, depth + 1)
            : matchesRecord(value, image, proto, childCopy, depth + 1);
        if (childCopy && copies.get(value) !== MATCHING_IMAGE) return copies.get(value);
        if (matched) { copies.set(value, image); return image; }
    };

    const cloneContainer = (value, image, proto, depth) => {
        if (image) {
            const hit = reuseImage(value, image, proto, depth);
            if (hit !== undefined) return hit;
        }
        const copy = shallowClone(value, proto);
        if (detached && proto === undefined) Object.assign(copy, value);
        if (!skipLeafContainers || !value[LEAF_CONTAINER]) pending.push(copy);
        copies.set(value, copy);
        return copy;
    };

    const copyOf = (value, depth = 0) => {
        if (!needsCopy(value) || (!detached && shared.size > 0 && shared.has(value))) return value;
        let copy = copies.get(value) ?? elsewhere?.(value);
        if (copy === MATCHING_IMAGE) {
            const proto = Array.isArray(value) ? undefined : Object.getPrototypeOf(value);
            copy = shallowClone(value, proto);
            copies.set(value, copy);
            pending.push(copy);
            return copy;
        }
        if (copy !== undefined) return copy;
        const clone = value[CLONE], image = clone ? undefined : images?.get(value);
        if (clone) {
            copy = clone(value, copies, copyOf, detached);
            if (detached) pending.push(copy);
        } else if (Array.isArray(value)) {
            return cloneContainer(value, image, undefined, depth);
        } else {
            const proto = Object.getPrototypeOf(value);
            if (proto === Object.prototype) return cloneContainer(value, image, proto, depth);
            if (value instanceof Map) {
                if (image && matchesMap(value, image)) copy = image;
                else { copy = new Map(); pending.push(value, copy); }
            }
            else if (value instanceof Set) { copy = new Set(); pending.push(value, copy); }
            else if (ArrayBuffer.isView(value)) {
                if (detached) copy = new value.constructor(copyOf(value.buffer), value.byteOffset,
                    value instanceof DataView ? value.byteLength : value.length);
                else if (value instanceof DataView)
                    copy = new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
                else copy = image && matchesTypedArray(value, image) ? image : value.slice();
            } else if (value instanceof RegExp) {
                copy = new RegExp(value.source, value.flags);
                copy.lastIndex = value.lastIndex;
            } else if (value instanceof Date) copy = new Date(value.getTime());
            else if (value instanceof ArrayBuffer) copy = value.slice(0);
            else return cloneContainer(value, image, proto, depth);
        }
        copies.set(value, copy);
        return copy;
    };

    for (const original of inPlace) {
        const target = copies.get(original);
        if (ArrayBuffer.isView(target)) target.set(original);
        else if (target instanceof Map || target instanceof Set) {
            target.clear();
            pending.push(original, target);
        } else {
            if (Array.isArray(target)) target.length = 0;
            else for (const k of Object.keys(target)) if (!Object.hasOwn(original, k)) delete target[k];
            Object.assign(target, original);
            pending.push(target);
        }
    }

    const result = copyOf(source);
    while (pending.length) {
        const copy = pending.pop();
        if (copy instanceof Map) {
            for (const [k, v] of pending.pop()) copy.set(copyOf(k), copyOf(v));
        } else if (copy instanceof Set) {
            for (const v of pending.pop()) copy.add(copyOf(v));
        } else if (!detached && Array.isArray(copy)) {
            let hasChild = false;
            for (let i = 0; i < copy.length; i++) {
                const v = copy[i];
                if (needsCopy(v)) { hasChild = true; copy[i] = copyOf(v); }
            }
            if (!hasChild && markLeafContainers && copy.length >= 20)
                Object.defineProperty(copy, LEAF_CONTAINER, { value: true });
        } else {
            const keys = Object.keys(copy);
            let hasChild = false;
            for (const k of keys) {
                const v = copy[k];
                if (needsCopy(v)) { hasChild = true; copy[k] = copyOf(v); }
            }
            if (!hasChild && markLeafContainers && keys.length >= 32)
                Object.defineProperty(copy, LEAF_CONTAINER, { value: true });
        }
    }
    return result;
}

export const copyGraph = value => cloneGraph(value, new Map(), { detached: true });

export function immutableCopy(value) {
    const copy = cloneGraph(value, copiesWithHostHandles());
    stateShared(copy);
    return copy;
}

export function captureState() {
    if (!latestImages) {
        latestImages = new Map();
        if (pendingRestoredCopies) {
            for (const [image, live] of pendingRestoredCopies) latestImages.set(live, image);
            pendingRestoredCopies = null;
        }
    }
    const copies = copiesWithHostHandles();
    const store = game.levelStore &&= new CopyOnWriteLevels(rawEntries(game.levelStore));
    const images = store && new Map();
    if (store) copies.set(store, images);
    const snapshot = cloneGraph({ game, roots: roots.map(r => r.get()) }, copies, { images: latestImages, markLeafContainers: true });
    for (const [ledger, entry] of rawEntries(store))
        images.set(ledger, entry[IMMUTABLE] ? entry : captureStoredLevel(ledger, entry, copies));
    latestImages = copies;
    return snapshot;
}

const rawEntries = levels => levels ? Map.prototype.entries.call(levels) : [];

function captureStoredLevel(ledger, entry, copies) {
    const own = new Map();
    let aliased = false;
    const image = cloneGraph(entry, own, {
        images: latestImages,
        markLeafContainers: true,
        elsewhere(object) {
            const known = copies.get(object);
            aliased ||= known !== undefined && known !== object;
            return known;
        },
    });
    if (aliased) for (const [object, copy] of own) copies.set(object, copy);
    else {
        stateShared(image);
        game.levelStore.set(ledger, image);
    }
    return image;
}

export function applyState(snapshot) {
    latestImages = pendingRestoredCopies = null;
    const copies = copiesWithHostHandles();
    const stored = snapshot.game.levelStore, levels = stored && new CopyOnWriteLevels();
    if (stored) copies.set(stored, levels);
    const inPlace = [snapshot.game];
    copies.set(snapshot.game, game);
    roots.forEach((root, i) => {
        if (root.set) return;
        const image = snapshot.roots[i];
        copies.set(image, root.get());
        inPlace.push(image);
    });
    const state = cloneGraph(snapshot, copies, { inPlace });
    for (const [ledger, entry] of stored ?? []) levels.set(ledger, cloneGraph(entry, copies));
    roots.forEach((root, i) => root.set?.(state.roots[i]));
    pendingRestoredCopies = copies;
}

export function resetState() {
    initialSessionState ??= captureState();
    applyState(initialSessionState);
}
