// In-memory Undo checkpoints. Capture game and all registered module roots
// in one graph so a reference shared across roots still names one object.
// The adapter unwinds the old parser stack before applyState refills game
// and setter-less roots in place. resetState uses the first such snapshot
// to isolate successive sessions, including Livesnap bootstraps.
//
// History images share immutable tables and unchanged map cells (GameMap[CLONE]).
// Restoring creates writable live copies. The level store gets a separate pass so we know which inactive levels have
// references from outside. Independent ones become immutable images, shared until read.
// copyGraph takes a detached copy for saves that need their own buffers.

import { game } from './gstate.js';

/** Marker on immutable value objects (js/terminal.js cells, js/display.js capture caches)
 *  so cloneGraph shares them by reference instead of cloning thousands of cells per frame. */
export const IMMUTABLE = Symbol('immutable');
export const CLONE = Symbol('clone');
const roots = [];
const shared = new Set();
let initialSessionState = null;
let latestImages = new Map();

/** Register a getter and setter for reassignable state, or pass fixed
 *  containers directly. Undo refills each fixed container in place. */
export default function stateRoot(...args) {
    const [get, set] = args;
    if (typeof get === 'function') roots.push({ get, set });
    else for (const container of args) roots.push({ get: () => container });
}

export { stateRoot };

// A scalar exposed to Livesnap by a single read/write accessor can
// register that same function for both halves of the checkpoint.
export function stateValue(access) {
    stateRoot(access, access);
    return access;
}

/** Declare objects whose identity matters and whose content is not game state
 *  (rows of a static table such as EXTCMDLIST, MONS_MATTK, ORACLE_RECORDS):
 *  snapshots refer to them by identity instead of copying them. */
export function stateShared(...objects) {
    for (const object of objects) {
        if (Object.isExtensible(object)) Object.defineProperty(object, IMMUTABLE, { value: true });
        else shared.add(object);
    }
}

// Return a per-pass copy map seeded with host/Lua handles that must never be cloned:
//   - mockStorage is owned by the host and rolled back via phase2-adapter.mjs's journal
//   - luacore / luathemes are Lua VMs whose closures bind their environment and cannot
//     be graph-cloned (Lua gameplay state lives in `game` / nhlua.js stateRoots).
function copiesWithHostHandles() {
    const copies = new Map();
    for (const handle of [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})])
        if (handle) copies.set(handle, handle);
    return copies;
}

// A level the hero has left lies unchanged in game.levelStore until the hero
// returns. captureState replaces it with an immutable image that history can
// share. Copy an image before exposing it to game code; all Map reads that
// expose values go through get(). Capturing history uses the raw entries so
// it can retain images without materializing them.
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

function matchesSequence(value, image) {
    const len = value.length;
    if (len === 0 || len !== image.length || Object.getPrototypeOf(value) !== Object.getPrototypeOf(image))
        return false;
    for (let i = 0; i < len; i++) {
        const item = value[i];
        if (item === undefined || !Object.is(item, image[i])) return false;
    }
    return true;
}

function matchesRecord(value, image, proto) {
    if (proto !== Object.getPrototypeOf(image)) return false;
    const plain = proto === Object.prototype || proto === null;
    let count = 0;
    for (const key in value) {
        if (!plain && !Object.hasOwn(value, key)) continue;
        const item = value[key];
        if (!Object.is(item, image[key]) || (item === undefined && !Object.hasOwn(image, key)))
            return false;
        count++;
    }
    if (count === 0) return false;
    let imageCount = 0;
    for (const key in image) if (plain || Object.hasOwn(image, key)) imageCount++;
    return count === imageCount;
}

function cloneGraph(source, copies, { inPlace = [], elsewhere, images, detached = false } = {}) {
    // Queue each container for a second pass. A shallow copy already holds
    // the original references. Only empty Maps and Sets also need their source.
    const pending = [];
    const needsCopy = v => typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE]);
    const copyOf = value => {
        if (!needsCopy(value) || (!detached && shared.size > 0 && shared.has(value))) return value;
        let copy = copies.get(value) ?? elsewhere?.(value);
        if (copy !== undefined) return copy;
        const clone = value[CLONE], image = clone ? undefined : images?.get(value);
        if (clone) {
            copy = clone(value, copies, copyOf, detached);
            if (detached) pending.push(copy);
        } else if (Array.isArray(value)) {
            if (image && matchesSequence(value, image)) copy = image;
            else {
                copy = value.slice();
                if (detached) Object.assign(copy, value);
                pending.push(copy);
            }
        } else {
            const proto = Object.getPrototypeOf(value);
            if (proto === Object.prototype) {
                if (image && matchesRecord(value, image, proto)) copy = image;
                else { copy = { ...value }; pending.push(copy); }
            }
            else if (value instanceof Map) { copy = new Map(); pending.push(value, copy); }
            else if (value instanceof Set) { copy = new Set(); pending.push(value, copy); }
            else if (ArrayBuffer.isView(value)) {
                if (detached) copy = new value.constructor(copyOf(value.buffer), value.byteOffset,
                    value instanceof DataView ? value.byteLength : value.length);
                else if (value instanceof DataView)
                    copy = new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
                else copy = image && matchesSequence(value, image) ? image : value.slice();
            }
            else if (value instanceof RegExp) {
                copy = new RegExp(value.source, value.flags);
                copy.lastIndex = value.lastIndex;
            } else if (value instanceof Date) copy = new Date(value.getTime());
            else if (value instanceof ArrayBuffer) copy = value.slice(0);
            else if (image && matchesRecord(value, image, proto)) copy = image;
            else { copy = { __proto__: proto, ...value }; pending.push(copy); }
        }
        copies.set(value, copy);
        return copy;
    };
    for (const original of inPlace) {
        // Refill roots in place. Views have no children to reconnect.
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
    // A pending copy still refers to its original's objects: point it at their copies.
    while (pending.length) {
        const copy = pending.pop();
        if (copy instanceof Map) {
            for (const [k, v] of pending.pop()) copy.set(copyOf(k), copyOf(v));
        } else if (copy instanceof Set) {
            for (const v of pending.pop()) copy.add(copyOf(v));
        } else if (!detached && Array.isArray(copy)) {
            // History slices have only indices. Leave holes untouched.
            for (let i = 0; i < copy.length; i++) {
                const v = copy[i];
                if (needsCopy(v)) copy[i] = copyOf(v);
            }
        } else {
            for (const k of Object.keys(copy)) {
                const v = copy[k];
                if (needsCopy(v)) copy[k] = copyOf(v);
            }
        }
    }
    return result;
}

// Save files need a detached copy even of immutable paint cells and stored levels.
// Detached mode keeps prototypes, array properties and shared buffer identities.
export const copyGraph = value => cloneGraph(value, new Map(), { detached: true });

// A private read-only cache value can still share immutable paint and tables.
export function immutableCopy(value) {
    const copy = cloneGraph(value, copiesWithHostHandles());
    stateShared(copy);
    return copy;
}

export function captureState() {
    const copies = copiesWithHostHandles();
    // Pre-register an empty replacement Map for `levelStore` so the main pass
    // does not walk stored levels; copy them afterwards, once
    // `copies` contains every object reachable from the active game and roots.
    const store = game.levelStore &&= new CopyOnWriteLevels(rawEntries(game.levelStore));
    const images = store && new Map();
    if (store) copies.set(store, images);
    const snapshot = cloneGraph({ game, roots: roots.map(r => r.get()) }, copies, { images: latestImages });
    for (const [ledger, entry] of rawEntries(store))
        images.set(ledger, entry[IMMUTABLE] ? entry : captureStoredLevel(ledger, entry, copies));
    latestImages = copies;
    return snapshot;
}

const rawEntries = levels => levels ? Map.prototype.entries.call(levels) : [];

// Copy a stored level for a snapshot whose other objects are in `copies`. If none
// of those objects is part of the level, the copy also becomes its live image.
function captureStoredLevel(ledger, entry, copies) {
    const own = new Map();
    let aliased = false;
    const image = cloneGraph(entry, own, {
        images: latestImages,
        // `known !== object` excludes self-mapped shared handles (mockStorage/Lua VMs);
        // any other hit in `copies` means live state outside levelStore aliases into
        // this level, so it must join `copies` instead of being shared.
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
    const copies = copiesWithHostHandles();
    const stored = snapshot.game.levelStore, levels = stored && new CopyOnWriteLevels();
    if (stored) copies.set(stored, levels);
    // Refill the exported `game` singleton and setter-less container roots in place
    // so every module holding a direct reference sees the restored contents.
    const inPlace = [snapshot.game];
    copies.set(snapshot.game, game);
    roots.forEach((root, i) => {
        if (root.set) return;
        const image = snapshot.roots[i];
        copies.set(image, root.get());
        inPlace.push(image);
    });
    const state = cloneGraph(snapshot, copies, { inPlace });
    // Defer an independent image, or copy an aliased level through the same map
    // as the active game to preserve outside references.
    for (const [ledger, entry] of stored ?? []) levels.set(ledger, cloneGraph(entry, copies));
    roots.forEach((root, i) => root.set?.(state.roots[i]));
    latestImages = new Map();
    for (const [image, live] of copies) latestImages.set(live, image);
}

export function resetState() {
    initialSessionState ??= captureState();
    applyState(initialSessionState);
}
