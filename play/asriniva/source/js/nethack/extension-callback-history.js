export const recordedAsyncActions = ['step', 'shove', 'hurtle', 'moveObject', 'consume', 'createObject', 'setLock', 'teleport', 'pline', 'yn', 'passage', 'map.reflect', 'map.unreflect',
    'map.canSee', 'map.setDescription', 'map.setStructure', 'map.setTerrain', 'map.reveal', 'monster.remove'];

export function canReplayEffect(op) {
    return !op.failed && (op.name === 'stateWrite' || op.name === 'rn2' || op.name === 'displayRn2' || op.name === 'permuteRectangles' || op.name === 'markPrize'
        || op.name === 'monsterRemove' || recordedAsyncActions.includes(op.name) || recordedAsyncActions.includes('map.' + op.name));
}

// Native checkpoints restore the engine and api.state. A module can also have
// private JS variables. Record the inputs of flat event handlers so
// a fresh installation can reconstruct those variables without running NetHack.
export function createCallbackHistory() {
    let bytes = 0, active, paused;
    const previous = new Map();
    const limit = 4 * 1024 * 1024;
    function charge(size) {
        bytes += size;
        if (bytes <= limit) return true;
        previous.clear();
        discard();
        return false;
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
        end(entry) { if (active === entry) { active = undefined; paused = false; } },
        pause() { paused = !!active; },
        resume(entry) { if (entry === active) paused = false; },
        discard,
        get recording() { return !paused && active?.callback; },
        host(id, method, args, value, promised) {
            if (!this.recording) return;
            if (value && typeof value.then === 'function') { discard(); return; }
            try { this.note(id, method, args.length ? JSON.stringify(args) : '', value, promised); }
            catch { discard(); }
        },
        note(id, method, key, value, promised) {
            if (!this.recording) return;
            if (typeof key !== 'string') { discard(); return; }
            let text;
            if (method !== 'get' && method !== 'set' && value !== undefined) {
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
    let calls = [], index = 0, invalid = false;
    const unsupported = () => {
        invalid = true;
        throw Error('Callback requires native replay');
    };
    return {
        unsupported,
        start(entry) { calls = entry.callback.calls; index = 0; },
        consume(id, method, key, value) {
            const call = calls?.[index++];
            if (!call || call.id !== id || call.method !== method || call.key !== key) unsupported();
            if (method !== 'get' && method !== 'set') {
                const result = call.text === undefined ? undefined : JSON.parse(call.text);
                return call.promised ? Promise.resolve(result) : result;
            }
            if (JSON.stringify(value) !== call.text) unsupported();
        },
        finish() { if (invalid || index !== calls.length) unsupported(); }
    };
}
