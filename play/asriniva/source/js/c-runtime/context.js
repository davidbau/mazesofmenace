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
        const value = C[key];
        return typeof value === 'function' ? value.bind(C) : value;
    },
    getOwnPropertyDescriptor(_, key) {
        const descriptor = Object.getOwnPropertyDescriptor(C, key);
        if (descriptor) return {...descriptor, configurable: true};
    },
    set(_, key, value) { return Reflect.set(C, key, value); }
});
