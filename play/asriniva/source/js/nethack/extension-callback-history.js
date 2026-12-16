export const monsterEffects = {
    'monster.transfer': 'monsterTransfer', 'monster.remove': 'monsterRemove', 'monster.flee': 'monsterFlee', 'monster.stow': 'monsterStow',
    'monster.create': 'createMonster', 'monster.take': 'monsterTake', 'monster.name': 'monsterName', 'monster.anger': 'monsterAnger',
};
const replayableMonsterEffects = new Set(Object.values(monsterEffects));

export const recordedAsyncActions = ['step', 'shove', 'hurtle', 'moveObject', 'transfer', 'sendObject', 'consume', 'createObject', 'setLock', 'teleport', 'pline', 'yn', 'passage', 'map.reflect', 'map.unreflect',
    'map.canSee', 'map.setDescription', 'map.setStructure', 'map.setTerrain', 'map.reveal', 'des.trap', ...Object.keys(monsterEffects)];

export function canReplayEffect(op) {
    return !op.failed && (op.name === 'stateWrite' || op.name === 'rn2' || op.name === 'displayRn2' || op.name === 'permuteRectangles' || op.name === 'markPrize'
        || op.name === 'trap' || replayableMonsterEffects.has(op.name) || recordedAsyncActions.includes(op.name) || recordedAsyncActions.includes('map.' + op.name));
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
    let bytes = 0, active, paused, previous = Object.create(null);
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
        if (active) delete active.callback;
        active = undefined;
        paused = false;
    }
    return {
        // Exhaustion cleared both lookup tables. A fork can retain the charged
        // prefix without paying for callbacks in its discarded future.
        resumeBudget(prior) {
            if (!previous) {
                bytes = prior?.callback.bytes ?? 0;
                previous = Object.create(null);
            }
        },
        begin(entry, payload) {
            if (active) { discard(); return; }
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
            if (value && typeof value.then === 'function') { discard(); return; }
            try { this.note(id, method, callbackArguments(args), value, promised); }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!active || paused) return;
            if (typeof key !== 'string') { discard(); return; }
            let text;
            if (method === 'objects_at' && Array.isArray(value) && !value.length && !('toJSON' in value)) text = '[]';
            // extension-game.hero builds JSON scalars and a flat inventory before the module sees them.
            else if (method !== 'get' && method !== 'set' && method !== 'hero' && value !== undefined) {
                // A JSON replay must preserve every own property and number.
                let safe = true;
                text = JSON.stringify(value, (name, field) => {
                    if (field === undefined || typeof field === 'number'
                        && (!Number.isFinite(field) || Object.is(field, -0))) safe = false;
                    return field;
                });
                if (!safe) { discard(); return; }
            } else text = JSON.stringify(value);
            // Map scans often ask the same question of every square each turn.
            // Keep the latest answer per method and argument list.
            const methods = previous[id] ??= Object.create(null);
            const answers = methods[method] ??= Object.create(null);
            let call = answers[key];
            if (call && call.text === text && call.promised === promised) {
                if (!charge(8)) return;
            } else {
                if (!charge(100 + 2 * (id.length + method.length + key.length + (text?.length ?? 0)))) return;
                answers[key] = call = {id, method, key, text, promised};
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
    function decode(call, method, value) {
        // hero() contains scalar fields and an inventory of flat object views.
        if (method === 'hero') {
            if (heroCall !== call) {
                hero = JSON.parse(call.text);
                heroCall = call;
            }
            return {...hero, inventory: hero.inventory.map(item => ({...item}))};
        }
        if (method !== 'get' && method !== 'set') {
            const result = call.text === undefined ? undefined : call.text === '[]' ? [] : JSON.parse(call.text);
            return call.promised ? Promise.resolve(result) : result;
        }
        if (JSON.stringify(value) !== call.text) unsupported();
    }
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
            if (call.text === '[]' && !call.promised && method === 'objects_at') return [];
            return decode(call, method, value);
        },
        finish() { if (invalid || index < end || cursor !== calls.length) unsupported(); }
    };
}
