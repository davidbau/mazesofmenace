// These monster actions bind only the owner's namespace before the supplied arguments.
export const monsterEffects = {
    name:'monsterName', anger:'monsterAnger', flee:'monsterFlee',
    take:'monsterTake', stow:'monsterStow', remove:'monsterRemove'
};

export const recordedAsyncActions = ['step', 'shove', 'hurtle', 'moveObject', 'transfer', 'sendObject', 'consume', 'createObject', 'setLock', 'teleport', 'pline', 'yn', 'passage', 'map.reflect', 'map.unreflect',
    'map.canSee', 'map.setDescription', 'map.setStructure', 'map.setTerrain', 'map.reveal', 'des.trap', 'monster.transfer', 'monster.create',
    ...Object.keys(monsterEffects).map(name => 'monster.' + name)];

const replayable = new Set(['stateWrite','rn2','displayRn2','permuteRectangles','markPrize','trap','map_description',
    'monsterTransfer', 'createMonster', ...Object.values(monsterEffects), ...recordedAsyncActions]);

export function canReplayEffect(op) {
    return !op.failed && (replayable.has(op.name) || replayable.has('map.' + op.name));
}

// State is already JSON and getmap builds records from native integers,
// strings and booleans. Distinguish literal strings from serialized objects.
function jsonKey(value) {
    return typeof value === 'string' ? ':' + value : value && typeof value === 'object' ? JSON.stringify(value) : value;
}

const squareQueries = ['objects_at', 'monsterAt', 'map.isLit', 'map.canSee'];
const queries = new Set([...squareQueries, 'hero', 'moves', 'monsters', 'monster.current',
    'monster.inventory', 'map.getmap', 'rn2', 'displayRn2', 'markPrize', ...recordedAsyncActions]);

const integer = n => Number.isSafeInteger(n) && !Object.is(n, -0);

const scalar = v => v === null || typeof v === 'string' || typeof v === 'boolean' || integer(v);

// Encode only plain data. Bare undefined cannot collide with a quoted
// string or with a missing field. Never invoke accessors to form a key.
function encode(value, depth) {
    if (value === undefined) return 'undefined';
    if (scalar(value)) return JSON.stringify(value);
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
        parts.push(array ? text : JSON.stringify(key) + ':' + text);
    }
    return array ? '[' + parts + ']' : '{' + parts + '}';
}

export function argumentDepth(method) {
    if (method === 'monster.create') return 3;
    if (['map.permuteRectangles','createObject','transfer','des.trap','des.map_description'].includes(method)) return 2;
    return queries.has(method) ? 0 : null;
}

const squareArguments = [];
export function callbackArguments(args, depth) {
    if (depth === null) return;
    if (!args.length) return '';
    if (args.length === 2 && !('toJSON' in args)) {
        const x = args[0], y = args[1];
        if (integer(x) && x >= 0 && x < 80 && integer(y) && y >= 0 && y < 21)
            return squareArguments[y * 80 + x] ??= JSON.stringify(args);
    }
    // Builders have already validated and normalized their operations.
    if (depth === undefined) return JSON.stringify(args);
    if (!depth && args.every(scalar)) return JSON.stringify(args);
    const parts = args.map(v => encode(v, depth));
    if (!parts.includes(undefined)) return '[' + parts + ']';
}

const copyTile = view => ({...view, flags:{...view.flags}});

// Hero fields are scalars except for the array of flat item views.
export function copyHero(view) {
    return {...view, inventory:view.inventory.map(item => ({...item}))};
}

// Native checkpoints restore the engine and api.state. A module can also have
// private JS variables. Record the inputs of flat event handlers so
// a fresh installation can reconstruct those variables without running NetHack.
export function createCallbackHistory() {
    const dictionary = () => Object.create(null);
    let bytes = 0, active, paused, previous = dictionary(), samples = dictionary();
    const limit = 4 * 1024 * 1024;
    function charge(size) {
        if ((bytes += size) <= limit) return true;
        previous = samples = undefined;
        discard();
    }
    function shareScan({key, callback}) {
        const {calls} = callback, size = calls.length * 8;
        if (calls.length < 16 || typeof key !== 'string') return size;
        const scans = samples[key] ??= [];
        const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
        nextScan: for (const {sample, variants} of scans) {
            if (same(calls, sample)) {
                callback.calls = sample;
                return 0;
            }
            // Positions are scratch hints. Other samples may share these calls.
            for (let i = sample.length; i--;) sample[i].position = i;
            // Positive ends copy aligned calls. Negative ends carry a following offset
            // for shifted runs, such as a scan interrupted by a conditional query.
            const changes = [];
            let offset = 0;
            for (let i = 0; i < calls.length;) {
                const call = calls[i];
                if (call !== sample[i + offset] && sample[call.position] === call)
                    offset = call.position - i;
                const start = i;
                while (i < calls.length && calls[i] === sample[i + offset]) i++;
                if (i === start) changes.push(calls[i++]);
                else if (offset) changes.push(-i, offset);
                else changes.push(i);
                if (changes.length > calls.length / 4) continue nextScan;
            }
            callback.shared = sample;
            // Offsets are relative to this sample. Never share them across samples.
            const prior = variants.find(v => same(changes, v));
            callback.calls = prior ?? changes;
            if (prior) return 40;
            // Bound lookup time even for scans that change every turn. An evicted
            // list stays valid for callbacks already referring to it.
            if (variants.push(changes) > 128) variants.shift();
            return changes.length * 8 + 48; // Include the reference in variants.
        }
        if (scans.unshift({sample:calls, variants:[]}) > 16) scans.pop();
        return size + 80 + (scans.length === 1 ? 256 + 2 * key.length : 0);
    }
    function discard() {
        delete active?.callback;
        active = undefined;
        paused = false;
    }
    return {
        // Keep reusable map scans until the discarded charge exceeds free space.
        // Redo can also return to a larger prefix after a cache reset.
        resumeBudget(prior) {
            if (active) return;
            const retained = prior?.callback.bytes ?? 0;
            if (retained <= bytes && bytes - retained <= limit - bytes) return;
            bytes = retained;
            previous = dictionary();
            samples = dictionary();
        },
        begin(entry, payload) {
            if (active) return discard();
            if (entry.callback === false || bytes > limit) return;
            let size;
            try { size = typeof payload === 'string' ? payload.length : JSON.stringify(payload)?.length ?? 0; }
            catch { return; }
            if (charge(96 + 2 * size)) {
                entry.callback = {payload: structuredClone(payload), calls: []};
                active = entry;
            }
        },
        end(entry) {
            if (active !== entry || !charge(shareScan(entry))) return;
            entry.callback.bytes = bytes;
            active = undefined;
            paused = false;
        },
        pause() { paused = !!active; },
        resume(entry) { if (entry === active) paused = false; },
        discard,
        get recording() { return !paused && active?.callback; },
        host(id, method, args, value, promised) {
            if (!active || paused) return;
            if (typeof value?.then === 'function') return discard();
            try {
                const key = Array.isArray(args) ? callbackArguments(args, method === 'build' ? undefined : argumentDepth(method)) : args;
                this.note(id, method, key, value, promised);
            }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!active || paused) return;
            if (typeof key !== 'string') return discard();
            // Native map views have scalar fields and one flat flag record.
            const tile = method === 'map.getmap' && value?.flags;
            const scan = tile || squareQueries.includes(method);
            let text, inventory;
            if (tile || method === 'get' || method === 'set') text = jsonKey(value);
            else if (method === 'hero') {
                inventory = JSON.stringify(value.inventory);
                text = JSON.stringify({...value, inventory:null});
            } else if (value !== undefined) {
                // For other host results, abort recording if JSON would change a field.
                text = JSON.stringify(value, scalar(value) ? null : (name, field) => {
                    if (field === undefined || typeof field === 'number'
                        && (!Number.isFinite(field) || Object.is(field, -0))) throw new TypeError();
                    return field;
                });
            }
            // Group map queries by result and hero views by pack. A hero key is
            // empty or a complete JSON argument array followed by the view object.
            const group = inventory ?? (scan ? text : key);
            const index = inventory ? key + text : scan ? key : text;
            const table = (previous[id] ??= dictionary())[method] ??= dictionary();
            const bucket = table[group] ??= new Map();
            let call = bucket.get(index);
            if (!call || call.promised !== promised) {
                const pack = inventory && !bucket.size ? inventory.length * 2 + value.inventory.length * 256 : 0;
                // The first eight-byte reference is now counted with the completed list.
                if (!charge(pack + (bucket.size ? 92 : tile ? 804 : 292) + (inventory ? 256 : 0)
                    + 2 * (id.length + method.length + key.length + (tile && bucket.size ? 0 : text?.length ?? 0)))) return;
                if (tile) text = bucket.tile ??= copyTile(value);
                if (inventory) {
                    bucket.inventory ??= copyHero(value).inventory;
                    text = {...value, inventory:bucket.inventory};
                }
                bucket.set(index, call = {id, method, key, text, promised});
            }
            // Bound scratch space independently. Only retained runs count after sharing.
            if (active.callback.calls.push(call) > limit / 8) discard();
        }
    };
}

export function callbackPlayback() {
    let calls = [], index = 0, cursor = 0, invalid = false, shared;
    const unsupported = () => {
        invalid = true;
        throw Error('Callback requires native replay');
    };
    return {
        unsupported,
        start(entry) { ({calls, shared} = entry.callback); index = cursor = 0; },
        consume(id, method, key, value) {
            let call = calls[cursor];
            if (typeof call === 'number') {
                const end = call;
                call = shared[end < 0 ? index + calls[cursor + 1] : index];
                if (Math.abs(end) === index + 1) cursor += end < 0 ? 2 : 1;
            } else cursor++;
            index++;
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
            const text = call.text;
            if (method === 'hero') return copyHero(text);
            if (method === 'map.getmap' && text?.flags) return copyTile(text);
            if (method === 'get' || method === 'set') {
                // State values are already private JSON copies.
                if (jsonKey(value) !== text) unsupported();
                return;
            }
            const result = text && JSON.parse(text);
            return call.promised ? Promise.resolve(result) : result;
        },
        finish() { if (invalid || cursor !== calls.length) unsupported(); }
    };
}
