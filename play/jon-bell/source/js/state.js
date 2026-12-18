// In-memory Undo checkpoints. Capture game and all registered module roots
// in one graph so a reference shared across roots still names one object.
// The adapter unwinds the old parser stack before applyState refills game
// and setter-less roots in place. resetState uses the first such snapshot
// to isolate successive sessions, including Livesnap bootstraps.
//
// History images can share immutable tables, unchanged scalar records and
// map cells (GameMap[CLONE]). Restoring creates writable live copies. The
// level store gets a separate pass so we know which inactive levels have
// references from outside. Independent ones can stay shared until read.
// copyGraph takes a detached copy for saves that need their own buffers.

import { game } from './gstate.js';

/** Marker on immutable value objects (js/terminal.js cells, js/display.js capture caches)
 *  so cloneGraph shares them by reference instead of cloning thousands of cells per frame. */
export const IMMUTABLE = Symbol('immutable');
export const CLONE = Symbol('clone');
const roots = [];
const shared = new Set();
// Capture-only leaf copies: no mutable children, cycles, or live restore targets.
// Weak keys release entries with their live objects when a history is discarded.
// One image per live leaf. Records include their key lists, while arrays
// and views are compared directly with their previous contents.
let leaves = new WeakMap();
// Restoring an image seeds the live copy's next capture with this same metadata.
const leafImages = new WeakMap();
let pristine = null;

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

// Thaw stored entries that have been replaced or re-entered, and return the
// per-pass copy map seeded with host/Lua handles that must never be cloned:
//   - mockStorage is owned by the host and rolled back via phase2-adapter.mjs's journal
//   - luacore / luathemes are Lua VMs whose closures bind their environment and cannot
//     be graph-cloned (Lua gameplay state lives in `game` / nhlua.js stateRoots).
function startPass(live = false) {
    for (const [entry, { ledger }] of frozen)
        if ((game.levelStore && Map.prototype.get.call(game.levelStore, ledger)) !== entry
            || entry.level === game.level) thaw(entry);
    const copies = new Map();
    copies._liveTree = live;
    for (const handle of [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})])
        if (handle) copies.set(handle, handle);
    return copies;
}

// A level the hero has left lies unchanged in game.levelStore until the hero
// returns, unless the rest of the game still refers into it.  Such a frozen
// level is copied once: every snapshot refers to that one copy, and applying a
// snapshot leaves alone a level that still lies there.  `twin` pairs each
// object of a frozen level with its copy, both ways.
const twin = new WeakMap();   // object -> { other, entry }
const frozen = new Map();     // levelStore entry -> { ledger, objects }
const storedImages = new WeakSet();

// Inactive levels are independent checkpoint images. Copy one before exposing it
// to game code; all Map reads that expose values go through get(). Capturing
// history uses raw entries so it can retain images without materializing them.
// Only captureState adds to storedImages. A normal set() writes a live
// entry, so replacing or deleting a level also ends its deferred restore.
class StoredLevels extends Map {
    get(key) {
        let entry = super.get(key);
        if (storedImages.has(entry)) {
            entry = cloneGraph(entry, startPass(true));
            super.set(key, entry);
        }
        return entry;
    }
    *entries() { for (const key of super.keys()) yield [key, this.get(key)]; }
    *values() { for (const key of super.keys()) yield this.get(key); }
    [Symbol.iterator]() { return this.entries(); }
    forEach(fn, receiver) { for (const [key, value] of this) fn.call(receiver, value, key, this); }
}

function thaw(entry) {
    for (const object of frozen.get(entry).objects) {
        twin.delete(twin.get(object).other);
        twin.delete(object);
    }
    frozen.delete(entry);
}

// Only captures share scalar leaves. On restore, leafImages identifies
// saved records and rows that need a shallow writable copy, with no
// children to reconnect. Keep symbol keys and sparse row holes distinct.
const canCopyByReference = v => v === null || typeof v !== 'object' || v[IMMUTABLE];
const INTERN_ARRAY_MIN = 16;
const sameFields = (value, keys, image) => keys.length === image.keys.length
    && keys.every((k, i) => k === image.keys[i] && Object.is(value[k], image.copy[k]));

// Compare bytes to preserve signed zero and NaN payloads. Only captures
// can reuse an old image. Restore needs writable storage and seeds the
// next comparison with the image we just restored.
// Read the length once and keep byte loads separate from array loads.
// Only sparse rows distinguish holes from explicit undefined.
function sameElements(a, b, sparse) {
    let i = a.length;
    if (i !== b.length) return false;
    while (i--)
        if (sparse ? !Object.is(a[i], b[i]) || (i in a) !== (i in b) : a[i] !== b[i]) return false;
    return true;
}
const byteView = v => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
// Copy an object graph iteratively (avoiding recursion depth limits on long
// monster/object/worm chains), keeping aliasing and prototypes.  `copies` maps
// objects that already have a counterpart; of those, the `inPlace` ones are
// refilled from their original; `elsewhere` looks up the rest.  A frozen
// level's object stands for its twin on restore or a stored-level copy.
// When a normal capture finds such an object outside levelStore, thaw
// the level so the two references will still share one copy.
function cloneGraph(source, copies, { inPlace = [], useTwins = copies._liveTree, elsewhere, detached = false, capture = false } = {}) {
    // Queue each container for a second pass. A shallow copy already holds
    // the original references. Only empty Maps and Sets also need their source.
    const pending = [];
    const needsCopy = v => typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE]);
    const copyOf = value => {
        if (!needsCopy(value) || (!detached && shared.size && shared.has(value))) return value;
        let copy = copies.get(value) ?? elsewhere?.(value);
        if (copy !== undefined) return copy;
        if (!detached && frozen.size) {
            const pair = twin.get(value);
            if (pair) {
                if (useTwins) return pair.other;
                thaw(pair.entry);
            }
        }
        const clone = value[CLONE];
        const previous = capture && leaves.get(value);
        const leaf = !capture && !detached && leafImages.get(value);
        if (clone) {
            copy = clone(value, copies, copyOf, detached);
            // Save copies walk every field, including the whole location grid.
            if (detached) pending.push(copy);
        } else if (leaf) {
            copy = Array.isArray(value) ? value.slice() : { ...value };
            leaves.set(copy, leaf);
        } else if (capture && Array.isArray(value) && value.length >= INTERN_ARRAY_MIN && value.every(canCopyByReference)) {
            if (previous && sameElements(value, previous, true)) copy = previous;
            else {
                copy = value.slice();
                leafImages.set(copy, copy);
                leaves.set(value, copy);
            }
        } else if (Array.isArray(value)) {
            copy = value.slice();
            if (detached) Object.assign(copy, value);
            pending.push(copy);
        } else {
            const proto = Object.getPrototypeOf(value);
            if (proto === Object.prototype) {
                // Compare before spreading the common unchanged plain record.
                if (previous && !Object.getOwnPropertySymbols(value).length
                    && sameFields(value, Object.keys(value), previous)) {
                    copy = previous.copy;
                } else {
                    copy = { ...value };
                    const keys = capture && Reflect.ownKeys(copy);
                    if (!keys || !keys.every(k => canCopyByReference(copy[k]))) pending.push(copy);
                    else if (previous && sameFields(copy, keys, previous)) copy = previous.copy;
                    else {
                        const image = { keys, copy };
                        leaves.set(value, image);
                        leafImages.set(copy, image);
                    }
                }
            }
            else if (value instanceof Map) { copy = new Map(); pending.push(value, copy); }
            else if (value instanceof Set) { copy = new Set(); pending.push(value, copy); }
            else if (ArrayBuffer.isView(value)) {
                // Detached graphs preserve aliases between views of one buffer.
                if (detached) copy = new value.constructor(copyOf(value.buffer), value.byteOffset,
                    value instanceof DataView ? value.byteLength : value.length);
                else {
                    if (previous && sameElements(byteView(value), byteView(previous))) copy = previous;
                    else {
                        copy = value instanceof DataView
                            ? new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))
                            : value.slice();
                        if (capture) leaves.set(value, copy);
                        else if (copies._liveTree) leaves.set(copy, value);
                    }
                }
            }
            else if (value instanceof RegExp) {
                copy = new RegExp(value.source, value.flags);
                copy.lastIndex = value.lastIndex;
            } else if (value instanceof Date) copy = new Date(value.getTime());
            else if (value instanceof ArrayBuffer) copy = value.slice(0);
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
    const copy = cloneGraph(value, startPass());
    stateShared(copy);
    return copy;
}

export function captureState() {
    // Display owns this Map and copies it before writing. Imported paint
    // can contain mutable records, which still need the normal graph walk.
    const phys = game._epyxPhys;
    if (phys && !phys[IMMUTABLE] && phys.values().every(cell => cell?.[IMMUTABLE]))
        phys[IMMUTABLE] = true;
    const copies = startPass();
    // Pre-register an empty replacement Map for `levelStore` so the main pass
    // does not walk stored levels; copy them afterwards, once
    // `copies` contains every object reachable from the active game and roots.
    const store = game.levelStore;
    const images = store && new Map();
    if (store) copies.set(store, images);
    const snapshot = cloneGraph({ game, roots: roots.map(r => r.get()) }, copies, { capture: true });

    // Copy a stored level for a snapshot whose other objects are in `copies`, and
    // freeze the level if none of those objects is part of it.
    // `known !== object` excludes self-mapped shared handles (mockStorage/Lua VMs);
    // any other hit in `copies` means live state outside levelStore aliases into
    // this level, so it must join `copies` instead of being frozen.
    if (store) for (const [ledger, entry] of Map.prototype.entries.call(store)) {
        let copy = entry;
        if (!storedImages.has(entry)) {
            if (frozen.has(entry)) copy = twin.get(entry).other;
            else {
                const own = new Map();
                let aliased = false;
                copy = cloneGraph(entry, own, {
                    useTwins: true,
                    elsewhere(object) {
                        const known = copies.get(object);
                        aliased ||= known !== undefined && known !== object;
                        return known;
                    },
                });
                for (const [object, other] of own) {
                    if (aliased) copies.set(object, other);
                    // Bidirectional pairing: live->copy lets future captures reuse `other`,
                    // copy->live lets applyState() with useTwins reuse the untouched live entry.
                    else twin.set(object, { other, entry }).set(other, { other: object, entry });
                }
                if (!aliased) {
                    frozen.set(entry, { ledger, objects: [...own.keys()] });
                    storedImages.add(copy);
                }
            }
        }
        images.set(ledger, copy);
    }
    return snapshot;
}

export function applyState(snapshot) {
    // Replace the live comparison cache along with the live graph. Keep
    // leafImages for every retained snapshot so restore can seed it anew.
    leaves = new WeakMap();
    const copies = startPass(true);
    const stored = snapshot.game.levelStore, levels = stored && new StoredLevels();
    if (stored) copies.set(stored, levels);
    // Reuse the dying live level's Location grid in place (new GameMap identity
    // still resets display caches, without allocating 1,680 Location copies).
    copies._reuseLocs = game.level?.locations;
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
    // Reuse an untouched live twin, defer an independent image, or copy
    // through the same map as the active game to preserve outside aliases.
    for (const [ledger, entry] of stored ?? []) {
        const live = twin.get(entry)?.other;
        if (frozen.has(live)) levels.set(ledger, live);
        else levels.set(ledger, storedImages.has(entry) ? entry : cloneGraph(entry, copies));
    }
    roots.forEach((root, i) => root.set?.(state.roots[i]));
    startPass(); // release obsolete frozen pairs without materializing stored images
}

export function resetState() {
    pristine ??= captureState();
    for (const entry of frozen.keys()) thaw(entry);
    applyState(pristine);
}
