import { branchAdjectiveForFormat } from '../extension-dungeon.js';
// Native TRAP records, arithmetic and source-private values; bytes are explicit.
import { createTrapEnvironment } from '../bindings/trap.js';
import { nativeStateLinksFor } from './state-links.js';
export function createNativeTrapState(environment, schema, layout, owner, pointer) {
    const {
        memory,
        transport,
        ctypes,
        services: S,
        functions
    } = environment, arena = owner.nativeArena, views = owner.nativeRecords, address = v => environment
        .address(v), links = nativeStateLinksFor(environment), size = t => typeof t === 'string' ? Number(t
            .slice(1)) / 8 : t.pointer ? 8 : t.record ? schema.records[t.record].size : t.array.reduce((n,
            d) => n * d, size(t.of));
    const typeName = n => {
            const name = schema.records[n]?.nativeName;
            if (!name) throw Error('Unknown native TRAP record ' + n);
            return name;
        },
        record = (n, v) => views.kindOf(v) === ctypes.record(typeName(n)).type ? v : views.record(typeName(n),
            v),
        recordPointer = t => typeof t === 'object' && t.pointer && ctypes.isRecord(t.pointer) ? t.pointer :
        undefined;
    const castCache = new Map();

    function cast(t) {
        const key = JSON.stringify(t);
        if (castCache.has(key)) return castCache.get(key);
        let fn;
        if (typeof t === 'object') {
            const target = recordPointer(t);
            fn = target ? v => isRef(v) ? v : views.kindOf(v) === ctypes.record(target).type ? v : views
                .record(target, v) : v => typeof v === 'string' ? S.literal(v) : address(v);
        } else if (t === 'void') fn = () => undefined;
        else if (t[0] === 'f') fn = t === 'f32' ? v => Math.fround(Number(v)) : Number;
        else if (t === 'i64' || t === 'u64') fn = v => BigInt[t === 'i64' ? 'asIntN' : 'asUintN'](64,
            typeof v === 'bigint' ? v : BigInt(Math.trunc(v)));
        else {
            const narrow = {
                i8: v => v << 24 >> 24,
                u8: v => v & 255,
                i16: v => v << 16 >> 16,
                u16: v => v & 65535,
                i32: v => v | 0,
                u32: v => v >>> 0
            } [t];
            if (!narrow) throw Error('Unknown native TRAP cast ' + t);
            fn = v => narrow(typeof v === 'bigint' ? Number(BigInt.asUintN(32, v)) : Number(v));
        }
        castCache.set(key, fn);
        return fn;
    }
    const fieldPlans = new Map();

    function nativeField(kind, key) {
        const cache = kind + '.' + key;
        if (fieldPlans.has(cache)) return fieldPlans.get(cache);
        const f = schema.records[kind].fields.find(f => f.name === key),
            native = ctypes.record(typeName(kind)).fields[key];
        if (!f || !native) throw Error('Unmeasured native TRAP field ' + cache);
        if (f.bits !== null) {
            if (f.bits !== native.bits || 8 * f.offset + f.bitOffset !== 8 * native.offset + native.shift)
                throw Error('Native TRAP packed field drift ' + cache);
        } else if (f.offset !== native.offset) throw Error('Native TRAP field drift ' + cache);
        const cells = new WeakMap(),
            read = base => isRef(base) ? f.bits !== null ? bytes.bit(ref(base.root, base.offset + f.offset)
                .address, f.bitOffset, f.bits) : readValue(ref(base.root, base.offset + f.offset), f.type) : f
            .type.pointer ? cast(f.type)(record(kind, base)[key]) : record(kind, base)[key],
            write = (base, value) => {
                if (isRef(base)) return f.bits !== null ? bytes.setBit(ref(base.root, base.offset + f.offset)
                    .address, f.bitOffset, f.bits, value) : writeValue(ref(base.root, base.offset + f
                    .offset), f.type, value);
                const row = record(kind, base),
                    v = f.bits !== null ? BigInt.asUintN(f.bits, typeof value === 'bigint' ? value : BigInt(
                        Math.trunc(value))) : cast(f.type)(value);
                row[key] = v;
                return f.bits !== null ? Number(v) : v;
            };
        const at = base => {
            if (isRef(base)) return ref(base.root, base.offset + f.offset);
            const row = record(kind, base);
            if (f.type.record || f.type.array) return row[key];
            if (f.type.pointer) return links.record(row, key);
            let cell = cells.get(row);
            if (!cell) {
                cell = {
                    get address() {
                        return row.address + f.offset;
                    },
                    get value() {
                        return row[key];
                    },
                    set value(v) {
                        row[key] = v;
                    }
                };
                cells.set(row, cell);
            }
            return cell;
        };
        const plan = { read, write, address: at };
        fieldPlans.set(cache, plan);
        return plan;
    }
    const globalNames = Object.keys(schema.foreignGlobals),
        globals = new Map(),
        nativeGlobal = name => {
            if (!globals.has(name)) {
                const def = schema.foreignGlobals[name];
                if (!def) throw Error('Unknown native TRAP global ' + name);
                const at = environment.requireGlobal(name);
                globals.set(name, def.type.record ? views.record(typeName(def.type.record), at) : at);
            }
            return () => globals.get(name);
        };
    const dataNames = Object.keys(schema.data),
        roots = new Map(),
        refMeta = new WeakMap();

    function isRef(v) {
        return Boolean(v && typeof v === 'object' && refMeta.has(v));
    }

    function ref(root, offset = 0) {
        if (root.refs.has(offset)) return root.refs.get(offset);
        const value = {
            root,
            offset,
            get address() {
                return materialize(root) + offset;
            },
            [Symbol.toPrimitive]() {
                return this.address;
            }
        };
        refMeta.set(value, { root, offset });
        root.refs.set(offset, value);
        return value;
    }

    function initial(value) {
        if (!value || typeof value !== 'object') return value;
        if (value.constant) return schema.constants[value.constant];
        if (value.function) return pointer(value.function);
        if (value.binary) return nativeBinary(value.type, value.binary)(initial(value.left), initial(value
            .right));
        if (value.address) {
            const location = a => a.global ? environment.requireGlobal(a.global) : location(a.base) + schema
                .records[a.record].fields.find(f => f.name === a.field).offset;
            return location(value.address);
        }
        return value;
    }

    function flatten(root, t, value, offset = 0) {
        if (t.array) {
            const child = t.array.length === 1 ? t.of : {
                    array: t.array.slice(1),
                    of: t.of
                },
                stride = size(child);
            for (let i = 0; i < t.array[0]; i++) flatten(root, child, typeof value === 'string' ? value
                .charCodeAt(i) : value?.[i], offset + i * stride);
            return;
        }
        if (t.record) {
            for (const f of schema.records[t.record].fields) flatten(root, f.type, value?.[f.name], offset + f
                .offset);
            return;
        }
        root.leaves.set(JSON.stringify(t) + ':' + offset, {
            type: t,
            offset,
            value: value === undefined || value === null ? 0 : initial(value)
        });
    }

    function data(name) {
        if (!roots.has(name)) {
            const def = schema.data[name];
            if (!def) throw Error('Unknown native TRAP static ' + name);
            const root = {
                name,
                def,
                refs: new Map(),
                leaves: new Map(),
                at: undefined
            };
            flatten(root, def.type, def.initial);
            roots.set(name, root);
        }
        return ref(roots.get(name));
    }
    const local = {
        layout,
        moduleKey: environment,
        heap: () => memory.HEAPU8,
        literal: S.literal,
        stackAlloc: transport.stackAlloc,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        global: i => environment.requireGlobal(globalNames[i]),
        storage: i => data(dataNames[i]).address,
        functionPointer: pointer
    };
    // Retained helpers are used for actual byte copies, locals and serialization.
    const bytes = createTrapEnvironment(local, { initialized: true });
    // Keep these buffers in the heap captured by undo. Allocating one later discards the checkpoint.
    for (const name of ['trapnote__tnbuf', 'tower_of_flame']) materialize(data(name).root);

    function materialize(root) {
        if (root.at === undefined) {
            root.at = environment.allocateGlobal('trap.' + root.name, size(root.def.type));
            bytes.initialize(root.at, root.def.type, root.def.initial);
            for (const leaf of root.leaves.values())
                if (leaf.dirty) bytes.write(root.at + leaf.offset, leaf.type, typeof leaf.value === 'string' ?
                    S.literal(leaf.value) : leaf.value);
        }
        return root.at;
    }

    function readValue(at, t) {
        if (isRef(at)) {
            const { root, offset } = at;
            if (typeof t === 'object' && !t.pointer) return at;
            if (root.at !== undefined) return readValue(root.at + offset, t);
            const leaf = root.leaves.get(JSON.stringify(t) + ':' + offset);
            if (leaf) return cast(t)(leaf.value);
            return readValue(at.address, t);
        }
        if (typeof t === 'object') {
            if (t.pointer) return cast(t)(arena.pointer(address(at)));
            if (t.record) return record(t.record, at);
            return at;
        }
        return bytes.read(address(at), t);
    }

    function writeValue(at, t, value) {
        const v = cast(t)(value);
        if (isRef(at)) {
            const { root, offset } = at;
            if (root.at === undefined) {
                const leaf = root.leaves.get(JSON.stringify(t) + ':' + offset),
                    overlap = [...root.leaves.values()].some(other => other !== leaf && other.offset <
                        offset + size(t) && offset < other.offset + size(other.type));
                if (leaf && !overlap) {
                    leaf.value = v;
                    leaf.dirty = true;
                    return v;
                }
            }
            at = at.address;
        }
        bytes.write(address(at), t, v);
        return v;
    }
    const binaryCache = new Map();

    function nativeBinary(t, op) {
        const key = JSON.stringify([t, op]);
        if (binaryCache.has(key)) return binaryCache.get(key);
        let fn;
        if (typeof t === 'object') {
            if (!['+', '-'].includes(op)) throw Error('Native TRAP pointer operator ' + op);
            fn = (a, b) => op === '+' ? address(a) + Number(b) : address(a) - Number(b);
        } else {
            const wide = t === 'i64' || t === 'u64',
                integer = v => typeof v === 'bigint' ? v : BigInt(Math.trunc(v)),
                convert = cast(t),
                operation = {
                    '+': (a, b) => a + b,
                    '-': (a, b) => a - b,
                    '*': !wide && ['i32', 'u32'].includes(t) ? Math.imul : (a, b) => a * b,
                    '/': wide ? (a, b) => a / b : t[0] === 'f' ? (a, b) => a / b : (a, b) => Math.trunc(a /
                        b),
                    '%': (a, b) => a % b,
                    '&': (a, b) => a & b,
                    '|': (a, b) => a | b,
                    '^': (a, b) => a ^ b,
                    '<<': (a, b) => a << b,
                    '>>': !wide && t[0] === 'u' ? (a, b) => a >>> b : (a, b) => a >> b
                } [op];
            if (!operation) throw Error('Native TRAP binary ' + op);
            fn = wide ? (a, b) => convert(operation(integer(a), integer(b))) : (a, b) => convert(operation(
                Number(a), Number(b)));
        }
        binaryCache.set(key, fn);
        return fn;
    }
    const code = t => typeof t === 'object' ? 'p' : t === 'void' ? 'v' : t[0] === 'f' ? 'd' : t.endsWith(
        '64') ? 'j' : 'i',
        signature = row => [row.return, ...row.args].map(code).join(''),
        result = (type, v) => {
            if (type === 'void') return undefined;
            if (typeof type === 'object') return cast(type)(v);
            if (type[0] === 'f') return type === 'f32' ? Math.fround(Number(v)) : Number(v);
            const bits = Number(type.slice(1));
            if (bits < 64 && typeof v === 'number' && Number.isInteger(v)) return cast(type)(v);
            const n = BigInt(typeof v === 'boolean' ? Number(v) : v);
            return bits === 64 ? BigInt[type[0] === 'i' ? 'asIntN' : 'asUintN'](bits, n) : Number(BigInt[type[
                0] === 'i' ? 'asIntN' : 'asUintN'](bits, n));
        };
    const resolve = name => owner.functions.get(name) ?? S[name]?.nativeEntry ?? (typeof S[name] ===
        'function' ? S[name] : environment.resolve(name));
    const targets = new Map();

    function nativeTarget(name) {
        if (targets.has(name)) return targets.get(name);
        const foreign = (...args) => owner.boundary(resolve(name), ...args.map(v => typeof v === 'string' ? S
            .literal(v) : v?.address ?? v));
        const get = () => {
            const fn = resolve(name),
                target = fn.nativeValuesEntry ?? fn;
            return (target.nativeState === owner && target.nativeDirect) || target
                .nativeStateIndependent ? target : foreign;
        };
        targets.set(name, get);
        return get;
    }

    function nativeApi(site) {
        const row = schema.callSites[site];
        if (!row?.name) throw Error('Unknown native TRAP call ' + site);
        return (...args) => {
            const fn = resolve(row.name),
                target = fn.nativeValuesEntry ?? fn;
            if (target.nativeState === owner && target.nativeDirect) return result(row.return, target(...
                args));
            return result(row.return, owner.boundary(fn, ...args.map(v => typeof v === 'string' ? S
                .literal(v) : v?.address ?? v)));
        };
    }
    const env = Object.assign({}, bytes, {
        extensionBox: type => environment.extensionBox?.(type),
        branchAdjective: () => branchAdjectiveForFormat(environment),
        nativeField,
        nativeTarget,
        nativeResult: t => v => result(t, v),
        nativeCast: cast,
        nativeBinary,
        nativeRead: t => at => readValue(at, t),
        nativeApi,
        nativeGlobal,
        cast: (t, v) => cast(t)(v),
        read: readValue,
        write: writeValue,
        data,
        global: name => nativeGlobal(name)(),
        offset: (base, index, stride) => isRef(base) ? ref(base.root, base.offset + Number(index) *
            stride) : base === globals.get('mons') ? views.record('struct permonst', base + Number(index) * stride)
            : address(base) + Number(index) * stride,
        indirect: (site, token, ...args) => {
            const row = schema.callSites[site];
            if (!row?.indirect) throw Error('Unknown native TRAP indirect ' + site);
            return result(row.return, owner.boundary(functions.indirect, token, signature(row),
                ...args.map(v => v?.address ?? v)));
        },
        functionPointer: pointer
    });
    // Validate source schemas against the measured native record owner once.
    for (const [name, row] of Object.entries(schema.records)) {
        const native = ctypes.record(row.nativeName);
        if (native.size !== row.size) throw Error('Native TRAP record size ' + name);
    }
    return env;
}
