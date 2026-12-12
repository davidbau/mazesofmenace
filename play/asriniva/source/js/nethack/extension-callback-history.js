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
export function callbackArguments(method, args) {
    if (method === 'objects_at' && args.length === 2 && !('toJSON' in args)) {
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
    let bytes = 0, active, paused;
    const previous = new Map(), samples = new Map();
    const limit = 4 * 1024 * 1024;
    function charge(size) {
        bytes += size;
        if (bytes <= limit) return true;
        previous.clear();
        samples.clear();
        discard();
        return false;
    }
    function shareScan(entry) {
        const record = entry.callback, calls = record.calls;
        if (calls.length < 16 || typeof entry.key !== 'string') return;
        const sample = samples.get(entry.key);
        if (sample) {
            // A shared midpoint aligns a scan even when its prefix changes.
            const mid = calls.length >> 1, match = sample.indexOf(calls[mid]);
            const offset = match < 0 ? sample.length - calls.length : match - mid;
            let length = 0, start;
            for (let i = 0, run = 0; i < calls.length; i++) {
                run = calls[i] === sample[i + offset] ? run + 1 : 0;
                if (run > length) {
                    length = run;
                    start = i + 1 - run;
                }
            }
            // A persistent change inside a scan can split the match in half.
            // Refresh the sample once instead of storing that half every turn.
            if (length >= 16 && length >= calls.length * 0.75) {
                record.calls = calls.slice(0, start).concat(calls.slice(start + length));
                record.shared = {calls: sample, start, length, offset};
                bytes -= length * 8 - 80;
                return;
            }
        }
        // Only flat, already charged arrays become samples.
        if (sample && calls.length < sample.length * 0.75) return;
        const slot = sample ? 0 : 64 + 2 * entry.key.length;
        if (bytes + slot <= limit) {
            bytes += slot;
            samples.set(entry.key, calls);
        }
    }
    function discard() {
        if (active) delete active.callback;
        active = undefined;
        paused = false;
    }
    return {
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
        end(entry) { if (active === entry) { shareScan(entry); active = undefined; paused = false; } },
        pause() { paused = !!active; },
        resume(entry) { if (entry === active) paused = false; },
        discard,
        get recording() { return !paused && active?.callback; },
        host(id, method, args, value, promised) {
            if (!this.recording) return;
            if (value && typeof value.then === 'function') { discard(); return; }
            try { this.note(id, method, callbackArguments(method, args), value, promised); }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!this.recording) return;
            if (typeof key !== 'string') { discard(); return; }
            let text;
            if (method === 'objects_at' && Array.isArray(value) && !value.length && !('toJSON' in value)) text = '[]';
            else if (method !== 'get' && method !== 'set' && value !== undefined) {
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
            const signature = id + ':' + method + ':' + key;
            let call = previous.get(signature);
            if (call && call.text === text && call.promised === promised) {
                if (!charge(8)) return;
            } else {
                if (!charge(96 + 2 * (signature.length + (text?.length ?? 0)))) return;
                call = {id, method, key, text, promised};
                previous.set(signature, call);
            }
            active.callback.calls.push(call);
        }
    };
}

export function callbackPlayback() {
    let calls = [], index = 0, invalid = false, shared;
    let heroCall, hero;
    const unsupported = () => {
        invalid = true;
        throw Error('Callback requires native replay');
    };
    return {
        unsupported,
        start(entry) { ({calls, shared} = entry.callback); index = 0; },
        consume(id, method, key, value) {
            const i = index++;
            const call = !shared || i < shared.start ? calls[i]
                : i < shared.start + shared.length ? shared.calls[i + shared.offset] : calls[i - shared.length];
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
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
        },
        finish() { if (invalid || index !== calls.length + (shared?.length ?? 0)) unsupported(); }
    };
}
