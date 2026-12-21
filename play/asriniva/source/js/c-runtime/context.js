// Synchronous C dependency scope, outside translated TUs. Nested C→JS→C calls
// restore the previous scope even if C panic/longjmp unwinds through JS.
// Translated routines cannot retain this binding across asynchronous work.
export let C;
export let R;
export let T;

export function withCEnvironment(environment, callback, ...args) {
    const previous = C;
    const previousRect = R;
    const previousTrack = T;
    C = environment;
    R = environment.rectState;
    T = environment.trackState;
    try {
        return callback(...args);
    } finally {
        C = previous;
        R = previousRect;
        T = previousTrack;
    }
}

// Portable callbacks can enter another game synchronously. Resolve the live
// context on each access and preserve the receiver for its methods.
export const activeContext = new Proxy({}, {
    get(_, key) {
        // Binding a C callback would discard its function pointer.
        const value = C[key];
        return typeof value === 'function' && !Object.hasOwn(value, 'address') ? value.bind(C) : value;
    },
    getOwnPropertyDescriptor(_, key) {
        const descriptor = Object.getOwnPropertyDescriptor(C, key);
        if (descriptor) return {...descriptor, configurable: true};
    },
    set(_, key, value) { return Reflect.set(C, key, value); }
});

// Keep the same key order and read-only surface as the generated module namespaces.
export function bindPortable(factory) {
    const members = factory(activeContext), api = Object.create(null);
    for (const key of Object.keys(members).sort()) api[key] = members[key];
    return Object.freeze(api);
}

// Address kernels capture field and scalar operations during construction.
// Resolve those operations against the active game when called portably.
export function bindAddress(factory) {
    const fields = {};
    for (const group of ['readers', 'writers', 'addresses'])
        fields[group] = new Proxy([], {get: (_, i) => (...args) => C.nativeFields[group][i](...args)});
    for (const op of ['update', 'compound'])
        fields[op] = (...args) => C.nativeFields[op](...args);
    return bindPortable(context => factory(new Proxy({}, {
        getOwnPropertyDescriptor: (_, key) => Object.getOwnPropertyDescriptor(context, key),
        get(target, key) {
            if (key === 'nativeWindowCall') return (...binding) => (...args) => C.nativeWindowCall(...binding)(...args);
            if (key === 'nativeFields') return fields;
            if (key === 'nativeAddressNamespaceReady') return namespace => namespace;
            if (/^(read|write)\w+At$/.test(key)) return (...args) => C[key](...args);
            return context[key];
        }
    })));
}
