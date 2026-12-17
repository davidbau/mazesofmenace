export const monsterEffects = {
    'monster.transfer': 'monsterTransfer', 'monster.remove': 'monsterRemove', 'monster.flee': 'monsterFlee', 'monster.stow': 'monsterStow',
    'monster.create': 'createMonster', 'monster.take': 'monsterTake', 'monster.name': 'monsterName', 'monster.anger': 'monsterAnger',
};

export const recordedAsyncActions = ['step', 'shove', 'hurtle', 'moveObject', 'transfer', 'sendObject', 'consume', 'createObject', 'setLock', 'teleport', 'pline', 'yn', 'passage', 'map.reflect', 'map.unreflect',
    'map.canSee', 'map.setDescription', 'map.setStructure', 'map.setTerrain', 'map.reveal', 'des.trap', ...Object.keys(monsterEffects)];

const replayable = new Set(['stateWrite','rn2','displayRn2','permuteRectangles','markPrize','trap',
    ...Object.values(monsterEffects), ...recordedAsyncActions]);

export function canReplayEffect(op) {
    return !op.failed && (replayable.has(op.name) || replayable.has('map.' + op.name));
}

// Module state is already a private JSON copy. Keep scalar types, and
// distinguish literal strings from serialized objects and arrays.
function stateValue(value) {
    if (typeof value === 'string') return ':' + value;
    if (!value || typeof value !== 'object') return value;
    return Array.isArray(value) && !value.length ? '[]' : JSON.stringify(value);
}

const squareArguments = new Array(80 * 21).fill(undefined);
export function callbackArguments(args) {
    if (args.length === 2 && !('toJSON' in args)) {
        const x = args[0], y = args[1];
        if (Number.isInteger(x) && x >= 0 && x < 80 && Number.isInteger(y) && y >= 0 && y < 21)
            return squareArguments[y * 80 + x] ??= JSON.stringify(args);
    }
    return args.length ? JSON.stringify(args) : '';
}

// Native checkpoints restore the engine and api.state. A module can also have
// private JS variables. Record the inputs of flat event handlers so
// a fresh installation can reconstruct those variables without running NetHack.
export function createCallbackHistory() {
    const dictionary = () => Object.create(null);
    let bytes = 0, active, paused, previous = dictionary();
    const samples = new Map();
    const limit = 4 * 1024 * 1024;
    function charge(size) {
        bytes += size;
        if (bytes <= limit) return true;
        previous = undefined;
        samples.clear();
        discard();
        return false;
    }
    function shareScan({key, callback}) {
        const {calls} = callback;
        if (calls.length < 16 || typeof key !== 'string') return;
        // Keep a short scan from displacing a full map scan for the same event.
        key += ':' + Math.clz32(calls.length);
        const sample = samples.get(key);
        if (sample) {
            // A shared midpoint aligns a scan even when its prefix changes.
            const mid = calls.length >> 1, match = sample.indexOf(calls[mid]);
            const offset = match < 0 ? sample.length - calls.length : match - mid;
            // Numbers encode runs of identical calls in the aligned sample.
            const changes = [];
            for (let i = 0; i < calls.length;) {
                const start = i;
                while (i < calls.length && calls[i] === sample[i + offset]) i++;
                if (i > start) changes.push(i - start);
                if (i < calls.length) changes.push(calls[i++]);
            }
            if (changes.length === 1 && changes[0] === sample.length && !offset) {
                callback.calls = sample;
                bytes -= calls.length * 8;
                return;
            }
            const saved = calls.length - changes.length;
            if (saved >= 16 && saved >= calls.length * 0.8) {
                callback.calls = changes;
                callback.shared = {calls: sample, offset};
                bytes -= saved * 8 - 80;
                return;
            }
        }
        // Only flat, already charged arrays become samples.
        const slot = sample ? 0 : 64 + 2 * key.length;
        if (bytes + slot <= limit) {
            bytes += slot;
            samples.set(key, calls);
        }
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
            samples.clear();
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
        end(entry) { if (active === entry) { shareScan(entry); entry.callback.bytes = bytes; active = undefined; paused = false; } },
        pause() { paused = !!active; },
        resume(entry) { if (entry === active) paused = false; },
        discard,
        get recording() { return !paused && active?.callback; },
        host(id, method, args, value, promised) {
            if (!active || paused) return;
            if (value && typeof value.then === 'function') return discard();
            try { this.note(id, method, callbackArguments(args), value, promised); }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!active || paused) return;
            if (typeof key !== 'string') return discard();
            let text;
            if (method === 'get' || method === 'set') text = stateValue(value);
            else if (method === 'objects_at' && Array.isArray(value) && !value.length && !('toJSON' in value)) text = '[]';
            // extension-game.hero builds JSON scalars and a flat inventory before the module sees them.
            else if (method !== 'hero' && value !== undefined) {
                // A JSON replay must preserve every own property and number.
                let safe = true;
                text = JSON.stringify(value, (name, field) => {
                    if (field === undefined || typeof field === 'number'
                        && (!Number.isFinite(field) || Object.is(field, -0))) safe = false;
                    return field;
                });
                if (!safe) return discard();
            } else text = JSON.stringify(value);
            // Floor scans have many coordinates with the same contents.
            // State and hero calls typically have a stable key and changing answers.
            const [group, index] = method === 'objects_at' ? [text, key] : [key, text];
            const table = (previous[id] ??= dictionary())[method] ??= dictionary();
            const bucket = table[group] ??= new Map();
            let call = bucket.get(index);
            if (call && call.promised === promised) {
                if (!charge(8)) return;
            } else {
                // Include the map on its first insertion.
                if (!charge((bucket.size ? 100 : 300) + 2 * (id.length + method.length + key.length + (text?.length ?? 0)))) return;
                bucket.set(index, call = {id, method, key, text, promised});
            }
            active.callback.calls.push(call);
        }
    };
}

export function callbackPlayback() {
    let calls = [], index = 0, cursor = 0, end = 0, invalid = false, shared;
    let heroCall, hero;
    const unsupported = () => {
        invalid = true;
        throw Error('Callback requires native replay');
    };
    return {
        unsupported,
        start(entry) { ({calls, shared} = entry.callback); index = cursor = end = 0; },
        consume(id, method, key, value) {
            let call;
            if (index >= end) {
                call = calls[cursor++];
                if (typeof call === 'number') end = index + call;
            }
            if (index < end) call = shared.calls[index + shared.offset];
            index++;
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
            const text = call.text;
            if (text === '[]' && !call.promised && method === 'objects_at') return [];
            // hero() contains scalar fields and an inventory of flat object views.
            if (method === 'hero') {
                if (heroCall !== call) {
                    hero = JSON.parse(text);
                    heroCall = call;
                }
                return {...hero, inventory: hero.inventory.map(item => ({...item}))};
            }
            if (method === 'get' || method === 'set') {
                // State values are already private JSON copies.
                if (stateValue(value) !== text) unsupported();
                return;
            }
            const result = text && JSON.parse(text);
            return call.promised ? Promise.resolve(result) : result;
        },
        finish() { if (invalid || index < end || cursor !== calls.length) unsupported(); }
    };
}
