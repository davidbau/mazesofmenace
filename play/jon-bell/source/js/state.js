// In-memory Undo checkpoints. Capture game and all registered module roots
// in one graph so a reference shared across roots still names one object.
// The adapter unwinds the old parser stack before applyState refills game
// and setter-less roots in place. resetState uses the first such snapshot
// to isolate successive sessions, including Livesnap bootstraps.
//
// History images share immutable tables and unchanged map cells (GameMap[CLONE]).
// Restoring creates writable live copies. The level store gets a separate pass so we know which inactive levels have
// references from outside. Independent ones can stay shared until read.
// copyGraph takes a detached copy for saves that need their own buffers.

import { game } from './gstate.js';

/** Marker on immutable value objects (js/terminal.js cells, js/display.js capture caches)
 *  so cloneGraph shares them by reference instead of cloning thousands of cells per frame. */
export const IMMUTABLE = Symbol('immutable');
export const CLONE = Symbol('clone');
const roots = [];
const shared = new Set();
let initialSessionState = null;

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

// Unshare stored entries that have been replaced or re-entered, and return the
// per-pass copy map seeded with host/Lua handles that must never be cloned:
//   - mockStorage is owned by the host and rolled back via phase2-adapter.mjs's journal
//   - luacore / luathemes are Lua VMs whose closures bind their environment and cannot
//     be graph-cloned (Lua gameplay state lives in `game` / nhlua.js stateRoots).
function startPass(restoringWritableState = false) {
    for (const [entry, { ledger }] of immutableSnapshots)
        if ((game.levelStore && Map.prototype.get.call(game.levelStore, ledger)) !== entry
            || entry.level === game.level) prepareLevelForCopyOnWrite(entry);
    const copies = new Map();
    copies._liveTree = restoringWritableState;
    for (const handle of [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})])
        if (handle) copies.set(handle, handle);
    return copies;
}

// A level the hero has left lies unchanged in game.levelStore until the hero
// returns, unless the rest of the game still refers into it. An independent
// level is copied once and shared across snapshots. sharedLevelCopies pairs
// each live object with its snapshot copy in both directions.
const sharedLevelCopies = new WeakMap();   // object -> { other, entry }
const immutableSnapshots = new Map();     // levelStore entry -> { ledger, objects }
const inactiveLevelSnapshots = new WeakSet();

// Inactive levels are independent checkpoint images. Copy one before exposing it
// to game code; all Map reads that expose values go through get(). Capturing
// history uses raw entries so it can retain images without materializing them.
// Only captureState adds to inactiveLevelSnapshots. A normal set() writes a live
// entry, so replacing or deleting a level also ends its deferred restore.
class CopyOnWriteLevels extends Map {
    get(key) {
        let entry = super.get(key);
        if (inactiveLevelSnapshots.has(entry)) {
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

// Remove shared pairings; the graph copier will now make writable copies.
function prepareLevelForCopyOnWrite(entry) {
    for (const object of immutableSnapshots.get(entry).objects) {
        sharedLevelCopies.delete(sharedLevelCopies.get(object).other);
        sharedLevelCopies.delete(object);
    }
    immutableSnapshots.delete(entry);
}

// Copy an object graph iteratively (avoiding recursion depth limits on long
// monster/object/worm chains), keeping aliasing and prototypes.  `copies` maps
// objects that already have a counterpart; of those, the `inPlace` ones are
// refilled from their original; `elsewhere` looks up the rest. An inactive
// level can reuse its paired live or snapshot copy. If capture finds an
// outside reference into that level, unshare it so both references are
// copied together and keep their identity.
function cloneGraph(source, copies, { inPlace = [], reuseSharedLevelCopies = copies._liveTree, elsewhere, detached = false } = {}) {
    // Queue each container for a second pass. A shallow copy already holds
    // the original references. Only empty Maps and Sets also need their source.
    const pending = [];
    const needsCopy = v => typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE]);
    const copyOf = value => {
        if (!needsCopy(value) || (!detached && shared.size && shared.has(value))) return value;
        let copy = copies.get(value) ?? elsewhere?.(value);
        if (copy !== undefined) return copy;
        if (!detached && immutableSnapshots.size) {
            const pair = sharedLevelCopies.get(value);
            if (pair) {
                if (reuseSharedLevelCopies) return pair.other;
                prepareLevelForCopyOnWrite(pair.entry);
            }
        }
        const clone = value[CLONE];
        if (clone) {
            copy = clone(value, copies, copyOf, detached);
            // Save copies walk every field, including the whole location grid.
            if (detached) pending.push(copy);
        } else if (Array.isArray(value)) {
            copy = value.slice();
            if (detached) Object.assign(copy, value);
            pending.push(copy);
        } else {
            const proto = Object.getPrototypeOf(value);
            if (proto === Object.prototype) {
                copy = { ...value };
                pending.push(copy);
            }
            else if (value instanceof Map) { copy = new Map(); pending.push(value, copy); }
            else if (value instanceof Set) { copy = new Set(); pending.push(value, copy); }
            else if (ArrayBuffer.isView(value)) {
                // Detached graphs preserve aliases between views of one buffer.
                if (detached) copy = new value.constructor(copyOf(value.buffer), value.byteOffset,
                    value instanceof DataView ? value.byteLength : value.length);
                else {
                    copy = value instanceof DataView
                        ? new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))
                        : value.slice();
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
    const snapshot = cloneGraph({ game, roots: roots.map(r => r.get()) }, copies);

    // Copy a stored level for a snapshot whose other objects are in `copies`, and
    // freeze the level if none of those objects is part of it.
    // `known !== object` excludes self-mapped shared handles (mockStorage/Lua VMs);
    // any other hit in `copies` means live state outside levelStore aliases into
    // this level, so it must join `copies` instead of being shared.
    if (store) for (const [ledger, entry] of Map.prototype.entries.call(store)) {
        let copy = entry;
        if (!inactiveLevelSnapshots.has(entry)) {
            if (immutableSnapshots.has(entry)) copy = sharedLevelCopies.get(entry).other;
            else {
                const own = new Map();
                let aliased = false;
                copy = cloneGraph(entry, own, {
                    reuseSharedLevelCopies: true,
                    elsewhere(object) {
                        const known = copies.get(object);
                        aliased ||= known !== undefined && known !== object;
                        return known;
                    },
                });
                for (const [object, other] of own) {
                    if (aliased) copies.set(object, other);
                    // Bidirectional pairing: live->copy lets future captures reuse `other`,
                    // copy->live lets applyState() with reuseSharedLevelCopies reuse the untouched live entry.
                    else sharedLevelCopies.set(object, { other, entry }).set(other, { other: object, entry });
                }
                if (!aliased) {
                    immutableSnapshots.set(entry, { ledger, objects: [...own.keys()] });
                    inactiveLevelSnapshots.add(copy);
                }
            }
        }
        images.set(ledger, copy);
    }
    return snapshot;
}

export function applyState(snapshot) {
    const copies = startPass(true);
    const stored = snapshot.game.levelStore, levels = stored && new CopyOnWriteLevels();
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
    // Reuse an untouched live level, defer an independent image, or copy
    // through the same map as the active game to preserve outside aliases.
    for (const [ledger, entry] of stored ?? []) {
        const live = sharedLevelCopies.get(entry)?.other;
        if (immutableSnapshots.has(live)) levels.set(ledger, live);
        else levels.set(ledger, inactiveLevelSnapshots.has(entry) ? entry : cloneGraph(entry, copies));
    }
    roots.forEach((root, i) => root.set?.(state.roots[i]));
    startPass(); // release obsolete shared pairs without materializing stored images
}

export function resetState() {
    initialSessionState ??= captureState();
    for (const entry of immutableSnapshots.keys()) prepareLevelForCopyOnWrite(entry);
    applyState(initialSessionState);
}
