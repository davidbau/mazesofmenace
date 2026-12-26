import { recordNativeRngCaller } from './native/rng-output.js';
// One original DOGMOVE factory, shared game bytes and source-private backing.
import abi from './dogmove-abi.json' with { type: 'json' };
import * as source from '../ported/dogmove.js';
import { createDogmoveEnvironment } from './bindings/dogmove.js';
import { nativeStateFor } from './native/state-bridge.js';
import { createNativePetMovement } from './native/dogmove.js';
import { installNativeDependency, createNativeAbiCaster } from './native/execution.js';
export function enableDogmove(environment, layouts) {
    const {
        services,
        memory,
        ctypes,
        transport,
        functions
    } = environment, L = layouts.dogmove, address = environment.address, text = v => typeof v === 'string' ?
        services.literal(v) : address(v);
    for (const [k, v] of Object.entries(abi.layout))
        if (L[k] !== v) throw new Error('Review DOGMOVE ABI ' + k);
    const nativeState = nativeStateFor(environment);
    const resolve = n => nativeState.functions.get(n) ?? (environment.hasFunction(n) ? environment.resolve(
        n) : typeof services[n] === 'function' ? services[n] : environment.resolve(n));
    const local = Object.create(services),
        schemas = Object.values(abi.schemas),
        storage = [environment.allocateGlobal('dogmove.dummy', ctypes.size('struct obj')), environment
            .allocateGlobal('dogmove.nofetch', 4)
        ];
    const field = (k, p, i) => {
        const row = schemas[k],
            f = row?.fields[i];
        if (!f) throw new Error('Unknown DOGMOVE field ' + k + ':' + i);
        return {
            row,
            f,
            at: ctypes.locate(row.ctype, address(p), f.name).at
        };
    };
    const cast = createNativeAbiCaster(ctypes, transport, text),
        scalar = (t, v) => cast(t)(v);
    for (const [name, target] of Object.entries(abi.calls)) {
        const p = abi.dependencies[target];
        if (!p) throw new Error('Missing DOGMOVE dependency type ' + target);
        const m = p.match(/^(.+?)\s*\((.*)\)$/),
            types = m[2].split(',').map(t => t.trim()).filter(t => t && t !== 'void');
        const arguments_ = types.map(cast),
            result = cast(m[1]);
        const legacy = (...args) => result(resolve(target)(...args.map((v, i) => arguments_[i](v))));
        installNativeDependency(local, name, target, nativeState, legacy);
    }
    let context, native;
    const preparers = new Map();
    for (const [name, row] of Object.entries(abi.types)) {
        preparers.set(name, (row.parameters || []).map((param, i) => {
            const t = param.canonical;
            const m = t.match(/^struct (\w+) \*$/);
            if (m) { const kind = m[1]; return v => context.view(kind, address(v)); }
            if (name === 'wantdoor' && i === 2) return v => address(v);
            const c = cast(t);
            return v => c(v);
        }));
    }
    const invoke = (name, args) => {
        const prep = preparers.get(name);
        if (!prep) throw new Error('Unknown DOGMOVE argument ' + name);
        const saved = nativeState.depth ? undefined : transport.stackSave();
        nativeState.enter();
        try {
            const fn = native[name], n = args.length;
            let v;
            if (n === 0) v = fn();
            else if (n === 1) v = fn(prep[0](args[0]));
            else if (n === 2) v = fn(prep[0](args[0]), prep[1](args[1]));
            else if (n === 3) v = fn(prep[0](args[0]), prep[1](args[1]), prep[2](args[2]));
            else v = fn(...args.map((a, i) => prep[i](a)));
            return v?.address ?? v;
        } finally {
            try {
                nativeState.leave();
            } finally {
                if (saved !== undefined) transport.stackRestore(saved);
            }
        }
    };
    Object.assign(local, {
        noit_or_your_Monnam(mon) {
            const m=nativeState.nativeRecords.record('struct monst',address(mon));
            const {ARTICLE_THE,SUPPRESS_IT,SUPPRESS_SADDLE}=layouts.do_name;
            const flags=SUPPRESS_IT | (m.mextra?.mgivenname ? SUPPRESS_SADDLE : 0);
            return resolve('upstart')(resolve('x_monnam')(address(mon),ARTICLE_THE,0,flags,0));
        },
        moduleKey: environment,
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackAlloc: transport.stackAlloc,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        global: i => {
            if (i < abi.globals.length) return environment.requireGlobal(abi.globals[i].name);
            if (storage[i - abi.globals.length] === undefined) throw new Error(
                'Unknown DOGMOVE storage ' + i);
            return storage[i - abi.globals.length];
        },
        read: (k, p, i) => {
            const { row, f, at } = field(k, p, i);
            return f.d.s || f.d.a ? BigInt(at) : BigInt(ctypes.getField(row.ctype, address(p), f
                .name, f.ctype));
        },
        write: (k, p, i, v) => {
            const { row, f } = field(k, p, i);
            if (f.const) throw new Error('Write to const DOGMOVE field ' + f.name);
            ctypes.setField(row.ctype, address(p), f.name, f.ctype, v);
        },
        address: (k, p, i) => field(k, p, i).at,
        rngCaller: i => {
            const r = abi.rngSites[i];
            if (!r) throw new Error('Unknown DOGMOVE RNG site ' + i);
            if (services.rng_log_enabled()) recordNativeRngCaller(services, 'dogmove.c', r.line, r
                .function);
        },
        rn2Value: n => resolve('rn2')(transport.int(n)),
        rndValue: n => resolve('rnd')(transport.int(n)),
        donamePointer: () => environment.functionPointer('doname', 'pp'),
        callbackPointer: () => environment.functionPointer('dogmove::wantdoor', 'viip', (x, y, p) =>
            invoke('wantdoor', [x, y, p])),
        do_clear_area: (x, y, r, cb, p) => resolve('do_clear_area')(transport.short(x), transport
            .short(y), transport.int(r), address(cb), address(p)),
        display_nhwindow: (win, block) => {
            const at = ctypes.locate('struct window_procs', environment.requireGlobal(
                'windowprocs'), 'win_display_nhwindow').at;
            return functions.indirect(memory.view.getBigUint64(at, true), 'vii', transport.int(
                win), transport.char(block));
        },
        assert: v => {
            if (!v) {
                const r = abi.assertion;
                return resolve('__assert_fail')(text(r.condition), text('dogmove.c'), r.line,
                    text(r.function));
            }
        },
        pline: (fmt, ...args) => {
            if (args.length === 2) return resolve('pline')(text(fmt), ...args.map(text));
            if (args.length === 3) return resolve('pline')(text(fmt), text(args[0]), transport
                .long(args[1]), text(args[2]));
            throw new Error('Review DOGMOVE pline signature');
        },
        pline_mon: (mon, fmt, ...args) => {
            if (args.length < 1 || args.length > 4) throw new Error(
                'Review DOGMOVE pline_mon signature');
            return resolve('pline_mon')(address(mon), text(fmt), ...args.map(text));
        },
        pline_xy: (x, y, fmt, a, b) => resolve('pline_xy')(transport.short(x), transport.short(y),
            text(fmt), text(a), text(b)),
        Your: fmt => resolve('Your')(text('%s'), text(fmt)),
        You_feel: (fmt, a) => resolve('You_feel')(text(fmt), text(a)),
        You: (fmt, ...args) => {
            if (args.length !== 2 && args.length !== 4) throw new Error(
                'Review DOGMOVE You signature');
            return resolve('You')(text(fmt), ...args.map(text));
        },
        impossible: (fmt, ...a) => {
            if (!a.length) return resolve('impossible')(text('%s'), text(fmt));
            if (a.length === 7) return resolve('impossible')(text(fmt), transport.int(a[0]),
                transport.int(a[1]), transport.long(a[2]), transport.long(a[3]), transport
                .int(a[4]), transport.uint(a[5]), transport.uint(a[6]));
            throw new Error('Review DOGMOVE impossible signature');
        },
    });
    for (const r of abi.globals) Object.defineProperty(local, r.name, {
        value: undefined,
        writable: true,
        configurable: true
    });
    local.nativeOwner = nativeState;
    local.nativeRecordLayouts = Object.fromEntries(schemas.map(row => [row.ctype.replace(/^(struct |union )/,
        ''), ctypes.record(row.ctype)]));
    const namespace = {
        ...source
    };
    context = createDogmoveEnvironment(local, L, namespace);
    native = createNativePetMovement(context);
    Object.assign(namespace, native);
    environment.register('dogmove', Object.fromEntries(abi.public.map(n => {
        let started = false;
        const call = (...args) => {
            if (!started) {
                environment.startModule('dogmove');
                started = true;
            }
            return invoke(n, args);
        };
        call.nativeState = nativeState;
        call.nativeDirect = true;
        nativeState.functions.set(n, call);
        return [n, call];
    })), local);
    return {
        context,
        native,
        services: local,
        storage,
        exports: abi.public,
        call: (name, ...args) => invoke(name, args),
        limitation: 'Native DOGMOVE uses canonical actors and original private storage; finite original-C and recording acceptance is reported separately.'
    };
}
