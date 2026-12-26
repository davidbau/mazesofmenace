// These monster actions bind only the owner's namespace before the supplied arguments.
export const monsterEffects = ['name','anger','flee','take','stow','remove'];

export const recordedAsyncActions = [
    'step', 'shove', 'hurtle', 'moveObject', 'transfer', 'sendObject', 'consume', 'createObject',
    'setLock', 'teleport', 'pline', 'yn', 'passage',
    'map.reflect', 'map.unreflect', 'map.canSee', 'map.setDescription', 'map.setStructure',
    'map.setTerrain', 'map.reveal', 'des.trap', 'monster.transfer', 'monster.create',
    ...monsterEffects.map(name => 'monster.' + name)];

const replayable = new Set(['stateWrite','rn2','displayRn2','permuteRectangles','markPrize','trap','map_description',
    'monsterTransfer', 'createMonster', ...recordedAsyncActions]);

export function canReplayEffect(op) {
    return !op.failed && (replayable.has(op.name) || replayable.has('map.' + op.name));
}

const squareQueries = ['objects_at', 'monsterAt', 'map.isLit', 'map.canSee'];
const squareQuerySet = new Set(squareQueries);
const queries = new Set([...squareQueries, 'hero', 'moves', 'monsters', 'monster.current',
    'monster.inventory', 'map.getmap', 'rn2', 'displayRn2', 'markPrize', ...recordedAsyncActions]);

const integer = n => typeof n === 'number' && ((n | 0) === n ? (n !== 0 || 1 / n > 0) : Number.isSafeInteger(n));

const {stringify} = JSON;

// Preserve simple results directly. JSON quotes distinguish strings from
// serialized records and arrays when comparing saved module state.
const scalar = v => v == null || typeof v === 'boolean' || integer(v);
const jsonKey = value => scalar(value) ? value : stringify(value);

// Encode only plain data. Bare undefined cannot collide with a quoted
// string or with a missing field. Never invoke accessors to form a key.
function encode(value, depth) {
    if (scalar(value) || typeof value === 'string') return stringify(value) ?? 'undefined';
    if (!depth || typeof value !== 'object') return;
    const array = Array.isArray(value);
    if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return;
    const keys = Reflect.ownKeys(value), parts = [];
    if (array && keys.length !== value.length + 1) return;
    for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || array && key !== String(parts.length)) return;
        const field = Object.getOwnPropertyDescriptor(value, key);
        if (!field.enumerable || !('value' in field)) return;
        const text = encode(field.value, depth - 1);
        if (text === undefined) return;
        parts.push(array ? text : stringify(key) + ':' + text);
    }
    return array ? '[' + parts + ']' : '{' + parts + '}';
}

export function argumentDepth(method) {
    if (method === 'monster.create') return 3;
    if (['map.permuteRectangles','createObject','transfer','des.trap','des.map_description'].includes(method)) return 2;
    return queries.has(method) ? 0 : null;
}

// In-bounds integer pairs have a unique numeric key. All other encodings are strings.
export function callbackArguments(args, depth) {
    if (depth === null) return;
    if (!args.length) return '';
    // Builders have already validated and normalized their operations.
    if (depth === undefined) return stringify(args);
    if (args.length === 2) {
        const x = args[0], y = args[1];
        if (typeof x === 'number' && (x | 0) === x && x >= 0 && x < 80
            && typeof y === 'number' && (y | 0) === y && y >= 0 && y < 21
            && (x !== 0 || 1 / x > 0) && (y !== 0 || 1 / y > 0))
            return y * 80 + x;
    }
    // The outer list consumes one level before the method-specific depth.
    return encode(args, depth + 1);
}

const sameCalls = (a, b) => a.length === b.length && a.every((slot, i) => slot === b[i]);
const copyTile = view => ({...view, flags:{...view.flags}});
function tileKey(v) {
    const f = v.flags;
    let fk = '';
    for (const k in f) if (f[k]) fk += k + ',';
    return `${v.typ}|${v.glyph}|${v.seenv}|${v.horizontal ? 1 : 0}|${v.lit ? 1 : 0}|${v.waslit ? 1 : 0}|${v.roomno}|${v.edge ? 1 : 0}|${v.candig ? 1 : 0}|${v.has_trap ? 1 : 0}|${fk}`;
}
function isCleanJson(value) {
    if (value === undefined) return false;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
    if (typeof value !== 'object') return false;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) if (!isCleanJson(value[i])) return false;
        return true;
    }
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) if (!isCleanJson(value[keys[i]])) return false;
    return true;
}
function clonePayload(payload) {
    if (payload == null || typeof payload !== 'object')
        return { copy: payload, size: typeof payload === 'string' ? payload.length : 8 };
    if (Object.getPrototypeOf(payload) === Object.prototype) {
        const keys = Object.keys(payload);
        let flat = true, size = 2;
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i], v = payload[k];
            if (v != null && typeof v === 'object') { flat = false; break; }
            size += k.length + (typeof v === 'string' ? v.length + 4 : 8);
        }
        if (flat) return { copy: { ...payload }, size };
    }
    const size = stringify(payload)?.length ?? 0;
    return { copy: structuredClone(payload), size };
}

// Hero fields are scalars except for the array of flat item views.
export function copyHero(view) {
    return {...view, inventory:view.inventory.map(item => ({...item}))};
}

// Native checkpoints restore the engine and api.state. A module can also have
// private JS variables. Record the inputs of flat event handlers so
// a fresh installation can reconstruct those variables without running NetHack.
export function createCallbackHistory() {
    const dictionary = () => Object.create(null);
    let pool = [], bytes = 0, active, paused, previous = dictionary(), samples = dictionary();
    const limit = 4 * 1024 * 1024;
    function charge(size) {
        if ((bytes += size) <= limit) return true;
        pool = previous = samples = undefined;
        discard();
    }
    function shareScan({key, callback}) {
        const {calls} = callback, count = calls.length;
        if (count < 16 || typeof key !== 'string') return count * 8;
        const scans = samples[key] ??= [];
        nextScan: for (const {sample, variants} of scans) {
            if (sameCalls(calls, sample)) {
                callback.calls = sample;
                return 0;
            }
            // Positions are scratch hints. Other samples may share these calls.
            for (let i = sample.length; i--;) pool[sample[i]].position = i;
            // Nonnegative slots are direct calls. A negative exclusive end
            // and an offset copy a run from the shared scan.
            const changes = [];
            let offset = 0;
            for (let i = 0; i < count;) {
                const call = calls[i], at = pool[call].position;
                if (call !== sample[i + offset] && sample[at] === call)
                    offset = at - i;
                const start = i;
                while (i < count && calls[i] === sample[i + offset]) i++;
                // A single matching query costs less than a shifted run.
                if (i <= start + 1) {
                    changes.push(call);
                    i = start + 1;
                }
                else changes.push(-i, offset);
                if (changes.length > count / 2) continue nextScan;
            }
            callback.shared = sample;
            // Offsets are relative to this sample. Never share them across samples.
            const prior = variants.find(variant => sameCalls(changes, variant));
            callback.calls = prior ?? Int32Array.from(changes);
            if (prior) return 40;
            // Bound lookup time even for scans that change every turn. An evicted
            // list stays valid for callbacks already referring to it.
            if (variants.push(callback.calls) > 128) variants.shift();
            return callback.calls.byteLength + 224; // Include the reference in variants.
        }
        // At least 120 bytes per distinct call bounds every ID below 35,000.
        callback.calls = Uint16Array.from(calls);
        if (scans.unshift({sample:callback.calls, variants:[]}) > 16) scans.pop();
        return callback.calls.byteLength + 256 + (scans[1] ? 0 : 256 + 2 * key.length);
    }
    function discard() {
        delete active?.callback;
        active = paused = undefined;
    }
    return {
        // Keep reusable map scans until the discarded charge exceeds free space.
        // Redo can also return to a larger prefix after a cache reset.
        resumeBudget(journal) {
            if (active) return;
            const prior = journal.at(-1)?.callback, retained = prior?.bytes ?? 0;
            if (retained <= bytes && bytes - retained <= limit - bytes) return;
            // A saved prefix must not pin calls from a discarded branch.
            // Redo entries outside this journal still need the original table.
            if (prior && prior.used < prior.pool.length) {
                const prefix = prior.pool.slice(0, prior.used);
                for (const {callback} of journal) if (callback?.pool === prior.pool) callback.pool = prefix;
            }
            bytes = retained;
            pool = [];
            previous = dictionary();
            samples = dictionary();
        },
        begin(entry, payload) {
            if (active) return discard();
            if (entry.callback === false || bytes > limit) return;
            let cloned;
            try { cloned = clonePayload(payload); }
            catch { return; }
            if (charge(112 + 2 * cloned.size)) {
                entry.callback = {pool, payload: cloned.copy, calls: []};
                active = entry;
            }
        },
        end(entry) {
            if (active === entry && charge(shareScan(entry))) {
                entry.callback.bytes = bytes;
                entry.callback.used = pool.length;
                active = paused = undefined;
            }
        },
        pause() { paused = !!active; },
        resume(entry) { if (entry === active) paused = false; },
        discard,
        get recording() { return !paused && active?.callback; },
        note(id, method, key, value, promised) {
            if (!active || paused) return;
            if (typeof value?.then === 'function') return discard();
            try {
                if (Array.isArray(key)) key = callbackArguments(key, method === 'build' ? undefined : argumentDepth(method));
                if (typeof key !== 'string' && !integer(key)) return discard();
                // Native map views have scalar fields and one flat flag record.
                const tile = method === 'map.getmap' && value?.flags;
                const scan = tile || squareQuerySet.has(method);
                let text = value, inventory;
                // Floor scans usually return an empty array. Its wire form is constant.
                if (tile) text = tileKey(value);
                else if (method === 'get' || method === 'set') text = jsonKey(value);
                else if (method === 'hero') {
                    inventory = value.inventory.length ? stringify(value.inventory) : '[]';
                    text = stringify({...value, inventory:null});
                } else if (Array.isArray(value) && !value.length) text = '[]';
                else if (!scalar(value)) {
                    // For other host results, abort recording if JSON would change a field.
                    if (!isCleanJson(value)) throw new TypeError();
                    text = stringify(value);
                }
                // Group map queries by result and hero views by pack. A hero key is
                // empty or a complete JSON argument array followed by the view object.
                const group = inventory ?? (scan ? text : key);
                const index = inventory ? key + text : scan ? key : text;
                const table = (previous[id] ??= dictionary())[method] ??= dictionary();
                const bucket = table[group] ??= new Map();
                let slot = bucket.get(index);
                if (slot === undefined || pool[slot].promised !== promised) {
                    const pack = !inventory ? 0 : bucket.size ? 256
                        : inventory.length * 2 + (1 + value.inventory.length) * 256;
                    // A scan bucket shares the owner, method and answer across coordinates.
                    const entryBytes = bucket.size ? 120 : tile ? 832 : 320;
                    const sharedText = scan && bucket.size ? 0 : id.length + method.length + (text?.length ?? 0);
                    if (!charge(pack + entryBytes + 2 * ((key.length ?? 0) + sharedText))) return;
                    if (scan) text = bucket.answer ??= tile ? copyTile(value) : text;
                    if (inventory) text = {...value, inventory:bucket.inventory ??= copyHero(value).inventory};
                    bucket.set(index, slot = pool.length);
                    pool.push({id, method, key, text, promised, position:0});
                }
                // Bound scratch space independently. Only retained runs count after sharing.
                if (active.callback.calls.push(slot) > limit / 8) discard();
            } catch { discard(); }
        }
    };
}

export function callbackPlayback() {
    let calls = [], index = 0, cursor = 0, invalid, shared, pool;
    const unsupported = () => {
        invalid = true;
        throw Error('Callback requires native replay');
    };
    return {
        unsupported,
        start(entry) {
            ({calls, shared, pool} = entry.callback);
            index = cursor = 0;
        },
        consume(id, method, key, value) {
            let slot = calls[cursor];
            if (slot < 0) {
                const end = -slot;
                slot = shared[index + calls[cursor + 1]];
                if (index + 1 === end) cursor += 2;
            } else cursor++;
            index++;
            const call = pool?.[slot];
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
            let {text, promised} = call;
            if (method === 'get' || method === 'set') {
                // State values are already private JSON copies.
                if (jsonKey(value) !== text) unsupported();
                return;
            }
            // Empty floor scans need a fresh array per query. State comparisons must run first.
            if (text === '[]' && !promised) return [];
            if (method === 'hero') return copyHero(text);
            if (method === 'map.getmap' && text?.flags) return copyTile(text);
            if (typeof text === 'string') text = JSON.parse(text);
            return promised ? Promise.resolve(text) : text;
        },
        finish() { if (invalid || cursor !== calls.length) unsupported(); }
    };
}
