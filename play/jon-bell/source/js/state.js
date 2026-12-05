// state.js — the whole mutable state of a game as one value.
//
// Used by three subsystems:
//   1. Undo keyframes (js/undo.js + phase2-adapter.mjs: captureState / applyState)
//   2. Livesnap import (js/jsmain.js calls resetState before rebuilding a game)
//   3. Session isolation (resetState restores every module root between sessions)
//
// Public API:
//   stateRoot(get, set)      a module declares mutable state it keeps outside `game`
//   stateShared(...objects)  defines non-enumerable `[IMMUTABLE]: true` on extensible
//                            static tables (else `shared` Set) so cloneGraph skips them
//   IMMUTABLE                symbol on value objects (terminal cells, paint caches)
//                            that never mutate and can be shared by reference
//   CLONE                    symbol for custom cloners (js/game.js GameMap/Location)
//   copyGraph(value)         detached save copy, including immutable cells and buffer aliases
//   captureState()           independent snapshot, sharing unchanged scalar/immutable leaves
//   applyState(snapshot)     install a fresh copy of `snapshot` into live state in place
//                            (reuses dying live `game.level.locations` via `copies._reuseLocs`)
//   resetState()             restore every root to its first-load value (fresh process)
//
// Data structures and flow:
//   - `roots` holds { get, set } entries registered beside module-level declarations.
//     A single `cloneGraph` pass clones { game, roots } together so cross-root aliases
//     survive intact.  `refill(target, source)` refills in-place targets keeping identity:
//     TypedArrays use `.set()` (returns false), Maps/Sets `.clear()` (returns source),
//     Arrays zero `.length` (returns null), plain objects delete only keys missing from
//     `source` (`!Object.hasOwn`) before `Object.assign` (returns target).
//   - `startPass()` thaws stale/re-entered `frozen` entries (`thaw()` clears `twin` pairs
//     and `frozen`) and seeds `copies` with self-mapped handles (`game.mockStorage`,
//     `game.gl.luacore`, `game.gl.luathemes`); `copyStoredLevel()` freezes untouched
//     `game.levelStore` entries in bidirectional `twin`/`frozen` maps unless aliased outside.
//   - `pristine` captures module-load state once on the first resetState() call.
//
// Stack-safety invariant:
//   Code parked across applyState() would retain references into the replaced graph,
//   so applyState() is called ONLY while no game code is on the async stack: the
//   adapter (phase2-adapter.mjs) unwinds the parked call chain first and re-enters at
//   moveloop_core() afterwards.
import { game } from './gstate.js';

/** Marker on immutable value objects (js/terminal.js cells, js/display.js capture caches)
 *  so cloneGraph shares them by reference instead of cloning thousands of cells per frame. */
export const IMMUTABLE = Symbol('immutable');
export const CLONE = Symbol('clone');
const roots = [];
const shared = new Set();
// Capture-only leaf copies: no mutable children, cycles, or live restore targets.
// Weak keys release entries with their live objects when a history is discarded.
const leaves = new WeakMap();
// Restoring an image seeds the live copy's next capture with this same metadata.
const leafImages = new WeakMap();
// Reuse scalar records from the last restore; retain only one set of live copies.
let liveLeaves = new Map();
let pristine = null;

/** Declare module-level state.  A container that is never reassigned needs no
 *  `set`: it keeps its identity and is refilled in place. */
export function stateRoot(get, set) {
    roots.push({ get, set });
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

// Thaw any stored level the game has modified or re-entered, and return the
// per-pass copy map seeded with host/Lua handles that must never be cloned:
//   - mockStorage is owned by the host and rolled back via phase2-adapter.mjs's journal
//   - luacore / luathemes are Lua VMs whose closures bind their environment and cannot
//     be graph-cloned (Lua gameplay state lives in `game` / nhlua.js stateRoots).
function startPass(live = false) {
    for (const [entry, { ledger }] of frozen)
        if ((game.levelStore && Map.prototype.get.call(game.levelStore, ledger)) !== entry
            || entry.level === game.level) thaw(entry);
    const copies = new Map();
    copies._live = live;
    for (const handle of [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})])
        if (handle) copies.set(handle, handle);
    return copies;
}

// Make `target` hold what `source` holds, keeping its identity.
// Returns `target` for plain objects, `null` for containers, `false` for views.
function refill(target, source) {
    if (ArrayBuffer.isView(target)) return target.set(source), false;
    if (target instanceof Map || target instanceof Set) { target.clear(); return source; }
    if (Array.isArray(target)) target.length = 0;
    else for (const k of Object.keys(target)) if (!Object.hasOwn(source, k)) delete target[k];
    Object.assign(target, source);
    return Array.isArray(target) ? null : target;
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
class StoredLevels extends Map {
    pending = new Set();
    defer(key, image) { super.set(key, image); this.pending.add(key); }
    get(key) {
        let entry = super.get(key);
        if (this.pending.delete(key)) {
            entry = cloneGraph(entry, startPass(true), { useTwins: true });
            super.set(key, entry);
        }
        return entry;
    }
    set(key, entry) { this.pending.delete(key); return super.set(key, entry); }
    delete(key) { this.pending.delete(key); return super.delete(key); }
    clear() { this.pending.clear(); super.clear(); }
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

// Copy a stored level for a snapshot whose other objects are in `copies`, and
// freeze the level if none of those objects is part of it.
// `known !== object` excludes self-mapped shared handles (mockStorage/Lua VMs);
// any other hit in `copies` means live state outside levelStore aliases into
// this level, so it must join `copies` instead of being frozen.
function copyStoredLevel(ledger, entry, copies) {
    if (frozen.has(entry)) return twin.get(entry).other;
    const own = new Map();
    let inUse = false;
    const copy = cloneGraph(entry, own, {
        useTwins: true,
        elsewhere(object) {
            const known = copies.get(object);
            inUse ||= known !== undefined && known !== object;
            return known;
        },
    });
    for (const [object, other] of own) {
        if (inUse) copies.set(object, other);
        // Bidirectional pairing: live->copy lets future captures reuse `other`,
        // copy->live lets applyState() with useTwins reuse the untouched live entry.
        else twin.set(object, { other, entry }).set(other, { other: object, entry });
    }
    if (!inUse) {
        frozen.set(entry, { ledger, objects: [...own.keys()] });
        storedImages.add(copy);
    }
    return copy;
}

// Copy an object graph iteratively (avoiding recursion depth limits on long
// monster/object/worm chains), keeping aliasing and prototypes.  `copies` maps
// objects that already have a counterpart; of those, the `inPlace` ones are
// refilled from their original; `elsewhere` looks up the rest.  A frozen
// level's object stands for its twin when `useTwins`; met during a normal
// capture (`useTwins` false), it shows the level is referenced outside
// levelStore and must be thawed.
function cloneGraph(source, copies, { inPlace = [], useTwins = false, elsewhere, detached = false, sharing = false } = {}) {
    const pending = [];
    const copyOf = value => {
        if (typeof value !== 'object' || value === null || (!detached && (value[IMMUTABLE] || (shared.size && shared.has(value))))) return value;
        let copy = copies.get(value);
        if (copy !== undefined) return copy;
        if (elsewhere && (copy = elsewhere(value)) !== undefined) return copy;
        if (!detached && frozen.size) {
            const pair = twin.get(value);
            if (pair && useTwins) return pair.other;
            if (pair) thaw(pair.entry);
        }
        const cloneFn = value[CLONE];
        if (cloneFn) return cloneFn(value, copies, copyOf, detached);
        const leaf = !sharing && !detached && leafImages.get(value);
        if (leaf) {
            copy = copies._leaves?.get(value);
            if (copy && twin.has(copy)) copy = undefined;
            const keys = copy && Reflect.ownKeys(copy);
            if (copy && (keys.length !== leaf.keys.length || keys.some((k, i) => k !== leaf.keys[i]))) copy = undefined;
            if (copy) Object.assign(copy, value);
            else copy = Array.isArray(value) ? value.slice() : { ...value };
            if (copies._leaves && !Array.isArray(value)) liveLeaves.set(value, copy);
            leaves.set(copy, leaf);
            copies.set(value, copy);
            return copy;
        }
        // Share unchanged scalar/immutable rows, including the terminal grid.
        // Apply and detached copies must allocate their own mutable arrays.
        if (sharing && Array.isArray(value) && value.length >= 16
            && value.every(v => v === null || typeof v !== 'object' || v[IMMUTABLE])) {
            const previous = leaves.get(value);
            let same = previous && previous.length === value.length;
            for (let i = 0; same && i < value.length; i++)
                same = Object.is(value[i], previous[i]) && (i in value) === (i in previous);
            copy = same ? previous : value.slice();
            if (!same) leafImages.set(copy, copy);
            leaves.set(value, copy);
            copies.set(value, copy);
            return copy;
        }
        // Only containers need a second pass to reconnect their children.
        let src = false;
        if (Array.isArray(value)) { copy = value.slice(); src = detached ? Object.assign(copy, value) : null; }
        else {
            const proto = Object.getPrototypeOf(value);
            if (proto === Object.prototype) {
                // Avoid spreading large unchanged leaves; small records copy faster natively.
                const previous = sharing && leaves.get(value);
                let keys = previous && previous.keys.length >= 32 && Reflect.ownKeys(value);
                const sameKeys = keys && keys.length === previous.keys.length
                    && keys.every((k, i) => k === previous.keys[i]);
                copy = sameKeys ? previous.copy : { ...value };
                if (sharing) {
                    if (!sameKeys) keys = Reflect.ownKeys(copy);
                    let leaf = true, same = previous && keys.length === previous.keys.length;
                    for (let i = 0; i < keys.length; i++) {
                        const k = keys[i];
                        if (sameKeys && !Object.prototype.propertyIsEnumerable.call(value, k)) {
                            if (same) { copy = { ...copy }; same = false; }
                            delete copy[k];
                            continue;
                        }
                        const v = sameKeys ? value[k] : copy[k];
                        if (!sameKeys) same &&= k === previous.keys[i] && Object.is(v, previous.copy[k]);
                        if (sameKeys && !Object.is(v, previous.copy[k])) {
                            if (same) { copy = { ...copy }; same = false; }
                            copy[k] = v;
                        }
                        if (v !== null && typeof v === 'object' && !v[IMMUTABLE]) {
                            leaf = false;
                            if (!sameKeys) break;
                        }
                    }
                    if (leaf) {
                        if (same) copy = previous.copy;
                        else {
                            const image = { keys: sameKeys ? Reflect.ownKeys(copy) : keys, copy };
                            leaves.set(value, image);
                            leafImages.set(copy, image);
                        }
                        copies.set(value, copy);
                        return copy;
                    }
                }
                src = copy;
            }
            else if (value instanceof Map) { copy = new Map(); src = value; }
            else if (value instanceof Set) { copy = new Set(); src = value; }
            else if (ArrayBuffer.isView(value))
                copy = detached
                    ? new value.constructor(copyOf(value.buffer), value.byteOffset,
                        value instanceof DataView ? value.byteLength : value.length)
                    : value instanceof DataView
                    ? new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))
                    : value.slice();
            else if (value instanceof RegExp) {
                copy = new RegExp(value.source, value.flags);
                copy.lastIndex = value.lastIndex;
            } else if (value instanceof Date) copy = new Date(value.getTime());
            else if (value instanceof ArrayBuffer) copy = value.slice(0);
            else { copy = { __proto__: proto, ...value }; src = copy; }
        }
        copies.set(value, copy);
        if (src !== false) pending.push(src, copy);
        return copy;
    };
    for (const original of inPlace) {
        const target = copies.get(original), src = refill(target, original);
        if (src !== false) pending.push(src, target);
    }
    const result = copyOf(source);
    // A pending copy still refers to its original's objects: point it at their copies.
    while (pending.length) {
        const copy = pending.pop(), src = pending.pop();
        if (src === null) {
            for (let i = 0; i < copy.length; i++) {
                const v = copy[i];
                if (typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE])) copy[i] = copyOf(v);
            }
        } else if (copy instanceof Map) {
            for (const [k, v] of src) copy.set(copyOf(k), copyOf(v));
        } else if (copy instanceof Set) {
            for (const v of src) copy.add(copyOf(v));
        } else {
            for (const k of Object.keys(src)) {
                const v = src[k];
                if (typeof v === 'object' && v !== null && (detached || !v[IMMUTABLE])) copy[k] = copyOf(v);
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
    const copies = startPass();
    // Pre-register an empty replacement Map for `levelStore` so the main pass
    // does not walk stored levels; copyStoredLevel() runs afterwards, once
    // `copies` contains every object reachable from the active game and roots.
    const { levelStore } = game;
    const storedLevels = levelStore && new Map();
    if (levelStore) copies.set(levelStore, storedLevels);
    const snapshot = cloneGraph({ game, roots: roots.map(r => r.get()) }, copies, { sharing: true });
    for (const [ledger, entry] of levelStore ? Map.prototype.entries.call(levelStore) : [])
        storedLevels.set(ledger, levelStore instanceof StoredLevels && levelStore.pending.has(ledger)
            ? entry : copyStoredLevel(ledger, entry, copies));
    return snapshot;
}

export function applyState(snapshot) {
    const copies = startPass(true);
    copies._leaves = liveLeaves;
    liveLeaves = new Map();
    const stored = snapshot.game.levelStore, levels = stored && new StoredLevels();
    if (stored) copies.set(stored, levels);
    // Reuse the dying live level's Location grid in place (new GameMap identity
    // still resets display caches, without allocating 1,680 Location copies).
    if (game.level?.locations) copies._reuseLocs = game.level.locations;
    // Refill the exported `game` singleton and setter-less container roots in place
    // so every module holding a direct reference sees the restored contents.
    const inPlace = [snapshot.game];
    copies.set(snapshot.game, game);
    roots.forEach((root, i) => {
        if (root.set) return;
        copies.set(snapshot.roots[i], root.get());
        inPlace.push(snapshot.roots[i]);
    });
    const state = cloneGraph(snapshot, copies, { inPlace, useTwins: true });
    for (const [ledger, entry] of stored ?? []) {
        const live = twin.get(entry)?.other;
        if (frozen.has(live)) levels.set(ledger, live);
        else if (storedImages.has(entry)) levels.defer(ledger, entry);
        else levels.set(ledger, cloneGraph(entry, copies, { useTwins: true }));
    }
    roots.forEach((root, i) => root.set?.(state.roots[i]));
    startPass(); // release obsolete frozen pairs without materializing stored images
}

export function resetState() {
    pristine ??= captureState();
    for (const entry of [...frozen.keys()]) thaw(entry);
    applyState(pristine);
}
