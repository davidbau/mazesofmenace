// These monster actions bind only the owner's namespace before the supplied arguments.
export const monsterEffects = {
    name:'monsterName', anger:'monsterAnger', flee:'monsterFlee',
    take:'monsterTake', stow:'monsterStow', remove:'monsterRemove'
};

export const recordedAsyncActions = ['step', 'shove', 'hurtle', 'moveObject', 'transfer', 'sendObject', 'consume', 'createObject', 'setLock', 'teleport', 'pline', 'yn', 'passage', 'map.reflect', 'map.unreflect',
    'map.canSee', 'map.setDescription', 'map.setStructure', 'map.setTerrain', 'map.reveal', 'des.trap', 'monster.transfer', 'monster.create',
    ...Object.keys(monsterEffects).map(name => 'monster.' + name)];

const replayable = new Set(['stateWrite','rn2','displayRn2','permuteRectangles','markPrize','trap',
    'monsterTransfer', 'createMonster', ...Object.values(monsterEffects), ...recordedAsyncActions]);

export function canReplayEffect(op) {
    return !op.failed && (replayable.has(op.name) || replayable.has('map.' + op.name));
}

// Module state is already a private JSON copy. Keep scalar types, and
// distinguish literal strings from serialized objects and arrays.
function stateValue(value) {
    return typeof value === 'string' ? ':' + value : value && typeof value === 'object' ? JSON.stringify(value) : value;
}

const queries = ('hero moves objects_at monsters monsterAt monster.current monster.inventory '
    + 'map.getmap map.isLit rn2 displayRn2 markPrize').split(' ');

const integer = n => Number.isSafeInteger(n) && !Object.is(n, -0);

// Creation accepts named types. Monster specs can also contain booleans and inventory records.
function plainArguments(value, method, depth = 0) {
    if (typeof value === 'string') return method !== 'map.permuteRectangles';
    if (typeof value === 'boolean') return method === 'monster.create' || method === 'des.trap';
    if (typeof value === 'number') return integer(value);
    if (!value || typeof value !== 'object' || depth >= (method === 'monster.create' ? 4 : 3)) return false;
    const array = Array.isArray(value);
    if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return false;
    const keys = Reflect.ownKeys(value);
    if (array && keys.length !== value.length + 1) return false;
    return keys.every((key, i) => {
        if (array && key === 'length') return true;
        const field = Object.getOwnPropertyDescriptor(value, key);
        return typeof key === 'string' && (!array || key === String(i)) && field.enumerable
            && plainArguments(field.value, method, depth + 1);
    });
}

const scalar = v => v === null || typeof v === 'string' || typeof v === 'boolean' || integer(v);

export function argumentCheck(method) {
    if (['map.permuteRectangles', 'createObject', 'transfer', 'monster.create', 'des.trap'].includes(method))
        return args => plainArguments(args, method);
    return queries.includes(method) || recordedAsyncActions.includes(method) ? args => args.every(scalar) : null;
}

const squareArguments = [];
export function callbackArguments(args, accepts) {
    // Only recorded methods have a validator. A missing key forces native replay.
    if (accepts === null) return;
    // A pair of map coordinates already satisfies both argument rules.
    if (args.length === 2 && !('toJSON' in args)) {
        const x = args[0], y = args[1];
        if (integer(x) && x >= 0 && x < 80 && integer(y) && y >= 0 && y < 21)
            return squareArguments[y * 80 + x] ??= JSON.stringify(args);
    }
    if (accepts && !accepts(args)) return;
    return args.length ? JSON.stringify(args) : '';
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
        const scans = samples[key] ?? [];
        // State reads and writes often vary at the ends. A matching middle
        // call only selects the first candidate. Verify every shared run below.
        const mid = calls.length >> 1;
        const first = scans.findIndex(sample => sample[mid] === calls[mid]);
        if (first > 0) scans.unshift(...scans.splice(first, 1));
        nextScan: for (const sample of scans) {
            // A conditional query can shift the rest of a scan. Store each
            // matching run as [exclusive end, offset]. For frequent shifts, index
            // the sample once for this comparison so unrelated scans stay linear.
            const changes = [];
            let offset = 0, misses = 0;
            for (let i = 0; i < calls.length;) {
                if (calls[i] !== sample[i + offset]) {
                    // Scratch positions on interned calls can outlive a scan. Verify identity
                    // before using one. Index backwards to match indexOf on repeats.
                    if (++misses === 8)
                        for (let j = sample.length; j--;) sample[j].position = j;
                    const match = misses < 8 ? sample.indexOf(calls[i]) : calls[i].position;
                    if (sample[match] === calls[i]) offset = match - i;
                }
                const start = i;
                while (i < calls.length && calls[i] === sample[i + offset]) i++;
                if (i > start) changes.push(i, offset);
                else changes.push(calls[i++]);
                if (changes.length > calls.length / 5) continue nextScan;
            }
            if (changes.length === 2 && changes[0] === sample.length) {
                callback.calls = sample;
                return 0;
            }
            callback.calls = changes;
            callback.shared = sample;
            return changes.length * 8 + 40;
        }
        const slot = scans.length ? 0 : 256 + 2 * key.length;
        if (bytes + size + slot > limit) return size;
        if (scans.length === 16) scans.pop();
        scans.unshift(calls);
        samples[key] = scans;
        return size + slot;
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
            try { this.note(id, method, callbackArguments(args), value, promised); }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!active || paused) return;
            if (typeof key !== 'string') return discard();
            // Native map views have scalar fields and one flat flag record.
            const tile = method === 'map.getmap' && value?.flags;
            const scan = tile || method === 'objects_at';
            let text, inventory;
            if (method === 'get' || method === 'set') text = stateValue(value);
            else if (scan && Array.isArray(value) && !value.length && !('toJSON' in value)) text = '[]';
            else if (method === 'hero') {
                inventory = JSON.stringify(value.inventory);
                text = JSON.stringify({...value, inventory:null});
            } else if (value !== undefined) {
                // A JSON replay must preserve every own property and number.
                let safe = true;
                text = JSON.stringify(value, (name, field) => {
                    if (field === undefined || typeof field === 'number'
                        && (!Number.isFinite(field) || Object.is(field, -0))) safe = false;
                    return field;
                });
                if (!safe) return discard();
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
                call = shared[index + calls[cursor + 1]];
                if (end === index + 1) cursor += 2;
            } else cursor++;
            index++;
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
            const text = call.text;
            if (text === '[]' && !call.promised && method === 'objects_at') return [];
            if (method === 'hero') return copyHero(text);
            if (method === 'map.getmap' && text?.flags) return copyTile(text);
            if (method === 'get' || method === 'set') {
                // State values are already private JSON copies.
                if (stateValue(value) !== text) unsupported();
                return;
            }
            const result = text && JSON.parse(text);
            return call.promised ? Promise.resolve(result) : result;
        },
        finish() { if (invalid || cursor !== calls.length) unsupported(); }
    };
}
