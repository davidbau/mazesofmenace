// Native by-reference values keep the caller's local and typed writeback order.
// A true byte consumer can materialize the declaring frame's cell on demand.
const localRefTag = Symbol('nativeLocalRef');

class NativeLocalReference {
    constructor(owner, kind, descriptor, reserved, set, normalize, read, write, ready, value) {
        this[localRefTag] = owner;
        this._kind = kind;
        this.descriptor = descriptor;
        this.localRef = true;
        this.set = set;
        this._reserved = reserved;
        this._normalize = normalize;
        this._read = read;
        this._write = write;
        this._at = undefined;
        this._ready = ready;
        this._value = value;
    }
    get address() {
        const reserved = this._reserved;
        reserved.assertAlive();
        if (this._at === undefined) {
            const at = this._at = Number(reserved());
            if (this._ready) this._write(at, this._value);
        }
        return this._at;
    }
    get value() {
        this._reserved.assertAlive();
        const at = this._at;
        if (!this._ready && at === undefined) return this._read(this.address);
        return at === undefined ? this._value : this._read(at);
    }
    set value(next) {
        this._reserved.assertAlive();
        const normalized = this._value = this._normalize(next);
        this._ready = true;
        const at = this._at;
        if (at !== undefined) {
            this._write(at, normalized);
            this.set(this._read(at));
        } else {
            this.set(normalized);
        }
    }
    commit() {
        this._reserved.assertAlive();
        this.set(this.value);
    }
}

export function isNativeLocalReference(value, owner, kind) {
    return Boolean(value && typeof value === 'object' && value[localRefTag] === owner
        && (kind === undefined || value._kind === kind));
}

export function createNativeLocalReference({
    owner,
    kind,
    descriptor,
    width,
    allocate,
    get,
    set,
    normalize,
    read,
    write,
    uninitialized = false
}) {
    if (typeof allocate.reserve !== 'function') throw Error(
        'Native local references require declaring-frame reservations');
    const reserved = allocate.reserve(width);
    const ready = !uninitialized;
    const value = ready ? normalize(get()) : undefined;
    return new NativeLocalReference(owner, kind, descriptor, reserved, set, normalize, read, write, ready, value);
}
