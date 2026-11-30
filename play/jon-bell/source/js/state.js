// state.js — the whole mutable state of a game as one value.
//
//   stateRoot(get, set)      a module declares state it keeps outside `game`
//   stateShared(...objects)  a module declares objects no snapshot may copy
//   captureState()           snapshot: an independent deep copy of `game` and every root
//   applyState(snapshot)     make the live state a copy of the snapshot (reusable afterwards)
//   resetState()             every root back to its module-load value, as in a fresh process
//
// Undo frames, Livesnap import and the reset between sessions all go through
// these.  Code running across an applyState() would keep references into the
// replaced state, so call it only while no game code is on the stack: the
// adapter unwinds the game first and re-enters it at moveloop_core() afterwards.
import { game } from './gstate.js';

const roots = [];
const shared = [];
let pristine = null;

/** Declare module-level state.  A container that is never reassigned needs no
 *  `set`: it keeps its identity and is refilled in place. */
export function stateRoot(get, set) {
    roots.push({ get, set });
}

/** Declare objects whose identity matters and whose content is not game state
 *  (rows of a static table): snapshots refer to them instead of copying them. */
export function stateShared(...objects) {
    shared.push(...objects);
}

// The host's storage object and the Lua interpreters are shared the same way.
function sharedObjects() {
    const handles = [game.mockStorage, game.gl?.luacore, ...Object.values(game.gl?.luathemes ?? {})];
    return new Map([...shared, ...handles.filter(Boolean)].map(object => [object, object]));
}

const isObject = value => typeof value === 'object' && value !== null;

function shallowCopy(value) {
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return value.slice();
    if (value instanceof Map) return new Map(value);
    if (value instanceof Set) return new Set(value);
    return { __proto__: Object.getPrototypeOf(value), ...value };
}

// Make `target` hold what `source` holds, keeping its identity.
function refill(target, source) {
    if (ArrayBuffer.isView(target)) return void target.set(source);
    if (Array.isArray(target)) target.length = 0;
    else if (target instanceof Map || target instanceof Set) target.clear();
    else for (const key of Reflect.ownKeys(target)) delete target[key];
    if (target instanceof Map) for (const [key, value] of source) target.set(key, value);
    else if (target instanceof Set) for (const value of source) target.add(value);
    else Object.assign(target, source);
}

// A level the hero has left lies unchanged in game.levelStore until the hero
// returns, unless the rest of the game still refers into it.  Such a frozen
// level is copied once: every snapshot refers to that one copy, and applying a
// snapshot leaves alone a level that still lies there.  `twin` pairs each
// object of a frozen level with its copy, both ways.
const twin = new WeakMap();   // object -> { other, entry }
const frozen = new Map();     // levelStore entry -> { ledger, objects }

function thaw(entry) {
    for (const object of frozen.get(entry).objects) {
        twin.delete(twin.get(object).other);
        twin.delete(object);
    }
    frozen.delete(entry);
}

function thawChangedLevels() {
    for (const [entry, { ledger }] of frozen) {
        if (game.levelStore?.get(ledger) !== entry || entry.level === game.level) thaw(entry);
    }
}

// Copy a stored level for a snapshot whose other objects are in `copies`, and
// freeze the level if none of those objects is part of it.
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
        else twin.set(object, { other, entry }).set(other, { other: object, entry });
    }
    if (!inUse) frozen.set(entry, { ledger, objects: [...own.keys()] });
    return copy;
}

// Copy an object graph, keeping its aliasing and prototypes.  `copies` maps the
// objects that already have a counterpart; of those, the `inPlace` ones are
// refilled from their original; `elsewhere` looks up the rest.  A frozen
// level's object stands for its twin when `useTwins`; met anywhere else, it
// shows the level is still in use.
function cloneGraph(source, copies, { inPlace = [], useTwins = false, elsewhere } = {}) {
    const pending = [];
    const copyOf = value => {
        if (!isObject(value)) return value;
        let copy = copies.get(value) ?? elsewhere?.(value);
        if (copy === undefined) {
            const pair = twin.get(value);
            if (pair && useTwins) return pair.other;
            if (pair) thaw(pair.entry);
            copies.set(value, copy = shallowCopy(value));
            pending.push(copy);
        }
        return copy;
    };
    const relink = (copy, keys) => {
        for (const key of keys) if (isObject(copy[key])) copy[key] = copyOf(copy[key]);
    };
    for (const original of inPlace) {
        refill(copies.get(original), original);
        pending.push(copies.get(original));
    }
    const result = copyOf(source);
    // A pending copy still refers to its original's objects: point it at their copies.
    while (pending.length) {
        const copy = pending.pop();
        if (copy instanceof Map) {
            const entries = [...copy];
            copy.clear();
            for (const [key, value] of entries) copy.set(copyOf(key), copyOf(value));
        } else if (copy instanceof Set) {
            const values = [...copy];
            copy.clear();
            for (const value of values) copy.add(copyOf(value));
        } else if (!ArrayBuffer.isView(copy)) {
            relink(copy, Object.keys(copy));
            relink(copy, Object.getOwnPropertySymbols(copy));
        }
    }
    return result;
}

export function captureState() {
    thawChangedLevels();
    const copies = sharedObjects();
    // The stored levels come last, when it is known which of them are referred to.
    const { levelStore } = game;
    const storedLevels = levelStore && new Map();
    if (levelStore) copies.set(levelStore, storedLevels);
    const snapshot = cloneGraph({ game, roots: roots.map(root => root.get()) }, copies);
    for (const [ledger, entry] of levelStore ?? []) storedLevels.set(ledger, copyStoredLevel(ledger, entry, copies));
    return snapshot;
}

export function applyState(snapshot) {
    thawChangedLevels();
    const copies = sharedObjects();
    const inPlace = [snapshot.game];
    copies.set(snapshot.game, game);
    roots.forEach((root, i) => {
        if (root.set) return;
        copies.set(snapshot.roots[i], root.get());
        inPlace.push(snapshot.roots[i]);
    });
    const state = cloneGraph(snapshot, copies, { inPlace, useTwins: true });
    roots.forEach((root, i) => root.set?.(state.roots[i]));
}

export function resetState() {
    pristine ??= captureState();
    applyState(pristine);
}
