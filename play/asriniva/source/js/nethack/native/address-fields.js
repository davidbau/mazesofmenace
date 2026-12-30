import { recordNativeRngCaller } from './rng-output.js';
import { serviceScopeFor } from '../../c-runtime/service-scope.js';
import { nativeStateFor } from './state-bridge.js';
const littleHost = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
// Native field operations used by the generated address-engine kernels.
// Public byte-level transports remain available for lvalue carriers/ABI callbacks.
import { connectNativeAddressState } from './address-state.js';
export function createNativeAddressFields(env, services, schema, decode, convert = env.ptr) {
    const connected = connectNativeAddressState(env, services),
        owner = connected?.owner;
    const readers = [],
        writers = [],
        addresses = [],
        nativeScalars = new Set(['char', 'signed char', 'unsigned char', 'short', 'unsigned short', 'int',
            'unsigned int', 'unsigned', 'long', 'unsigned long', 'long long', 'unsigned long long'
        ]);
    const baseOf = owner?.nativeArena ?
        value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : convert(
            value?.address ?? value) :
        value => convert(value?.address ?? value);
    Object.values(schema.schema).forEach((row, kind) => row.fields.forEach((field, index) => {
        const id = readers.length,
            plan = services.nativeFieldPlans?.[kind]?.[index];
        const readRaw = plan ? plan.read : (at => services.read(kind, at, index));
        const writeRaw = plan ? plan.write : ((at, value) => services.write(kind, at, index,
            value));
        const addressRaw = plan ? plan.address : (at => services.address(kind, at, index));
        const native = owner?.nativeArena && plan?.nativeRead && plan.nativeWrite ? undefined : connected?.accessor(row, field),
            pointer = field.canonical.includes('*');
        const read = plan && !field.bit && nativeScalars.has(field.canonical) ? readRaw : (at =>
            decode(field.canonical, readRaw(at)));
        // The native bit-field extractor already returns an unsigned 32-bit number.
        readers[id] = owner?.nativeArena && plan?.nativeRead ? (nativeScalars.has(field
            .canonical) && (!field.bit || field.canonical === 'unsigned int')
                ? plan.nativeRead : at => decode(field
                .canonical, plan.nativeRead(at))) : at => {
            at = convert(at?.address ?? at);
            const record = native?.(at);
            if (record) {
                const value = record[field.name];
                return decode(field.canonical, value?.address ?? value);
            }
            if (owner?.depth) owner.flush();
            return read(at);
        };
        writers[id] = owner?.nativeArena && plan?.nativeWrite ? plan.nativeWrite : (at, value) => {
            at = convert(at?.address ?? at);
            const record = native?.(at);
            let encoded;
            if (record && (nativeScalars.has(field.canonical) || pointer || field.canonical
                    .startsWith('enum '))) {
                if (typeof value === 'number' && Number.isInteger(value)) {
                    if (!pointer || (Number.isSafeInteger(value) && value >= 0)) {
                        record[field.name] = decode(field.canonical, value);
                        return value;
                    }
                } else {
                    encoded = BigInt.asUintN(64, BigInt(value));
                    if (!pointer || encoded <= 9007199254740991n) {
                        record[field.name] = decode(field.canonical, encoded);
                        return value;
                    }
                }
            }
            encoded ??= BigInt.asUintN(64, BigInt(value));
            if (owner?.depth) owner.flush();
            try {
                writeRaw(at, encoded);
            } finally {
                if (owner) owner.invalidate();
            }
            return value;
        };
        addresses[id] = at => baseOf(addressRaw(baseOf(at)));
    }));
    const compound = (get, set, at, op, rhs) => {
        const before = get(at);
        let after;
        switch (op) {
            case '+=':
                after = before + rhs();
                break;
            case '-=':
                after = before - rhs();
                break;
            case '*=':
                after = before * rhs();
                break;
            case '/=':
                after = before / rhs();
                break;
            case '%=':
                after = before % rhs();
                break;
            case '**=':
                after = before ** rhs();
                break;
            case '<<=':
                after = before << rhs();
                break;
            case '>>=':
                after = before >> rhs();
                break;
            case '>>>=':
                after = before >>> rhs();
                break;
            case '&=':
                after = before & rhs();
                break;
            case '|=':
                after = before | rhs();
                break;
            case '^=':
                after = before ^ rhs();
                break;
            case '&&=':
                if (!before) return before;
                after = rhs();
                break;
            case '||=':
                if (before) return before;
                after = rhs();
                break;
            case '??=':
                if (before !== null && before !== undefined) return before;
                after = rhs();
                break;
            default:
                throw Error('Unknown native field assignment ' + op);
        }
        set(at, after);
        return after;
    };
    const update = (get, set, at, op, prefix) => {
        const before = get(at),
            one = typeof before === 'bigint' ? 1n : 1;
        const after = op === '++' ? before + one : before - one;
        set(at, after);
        return prefix ? after : before;
    };
    env.nativeRngCaller = (file, line, caller) => {
        const provider = serviceScopeFor(services)?.services ?? services;
        return typeof provider.nativeAddressRngCaller === 'function' ? provider.nativeAddressRngCaller(
            provider, file, line, caller) : recordNativeRngCaller(provider, file, line, caller);
    };
    env.nativeAddressNamespaceReady = (namespace, context) => {
        if (owner && typeof services.nativeAddressNamespaceReady === 'function') services
            .nativeAddressNamespaceReady(namespace, context, serviceScopeFor(services));
        return namespace;
    };
    return { readers, writers, addresses, compound, update };
}

// Resolve immutable field declarations once, rather than on every engine read.
export function compileNativeFieldPlans(environment, schema, ctypes = environment.ctypes) {
    const { memory } = environment, scalarMethods = {
        char: 'Int8',
        'signed char': 'Int8',
        'unsigned char': 'Uint8',
        short: 'Int16',
        'unsigned short': 'Uint16',
        int: 'Int32',
        'unsigned int': 'Uint32',
        unsigned: 'Uint32',
        long: 'BigInt64',
        'unsigned long': 'BigUint64',
        'long long': 'BigInt64',
        'unsigned long long': 'BigUint64',
        float: 'Float32',
        double: 'Float64'
    };
    const owner = nativeStateFor(environment),
        arena = owner.nativeArena;
    const at = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value :
        environment.address(value);
    const readBytes = (p, n) => {
        if (n === 1) return memory.view.getUint8(p);
        if (n === 2) return memory.view.getUint16(p, true);
        if (n === 4) return memory.view.getUint32(p, true);
        let v = 0;
        for (let i = 0; i < n; i++) v += memory.HEAPU8[p + i] * 2 ** (8 * i);
        return v;
    };
    const writeBytes = (p, n, v) => {
        for (let i = 0; i < n; i++) memory.HEAPU8[p + i] = v / 2 ** (8 * i) & 255;
    };
    // Generated ports repeat fields of the same measured records. Plans close
    // over this game's memory and are only interchangeable for its default ABI.
    const plans = arena && ctypes === environment.ctypes && (owner.fieldPlans ??= Object.create(null));
    return Object.values(schema.schema).map(row => {
        const definition = ctypes.record(row.ctype);
        return row.fields.map(declaration => {
            if (!plans) return compile(declaration);
            const key = row.ctype + ':' + declaration.name + ':' + declaration.canonical;
            return plans[key] ??= compile(declaration);
        });
        function compile(declaration) {
            const field = definition.fields[declaration.name];
            if (!field) throw Error('Unmeasured native field ' + row.ctype + '.' + declaration
                .name);
            const address = base => {
                if (field.bits !== undefined) throw Error('C bitfields have no address');
                return at(base) + field.offset;
            };
            const shared = owner.sharedTypes.has(row.ctype) || owner.sharedTypes.has(
                'struct ' + row.ctype);
            const offset = field.offset, defSize = definition.size;
            const nativeReader = (bytes, read) => {
                if (!arena) return;
                return base => {
                    if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                    if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                    const p = base + offset;
                    if (p < 16) memory.bounds(p, bytes);
                    return read(p);
                };
            };
            const nativeWriter = (bytes, write) => {
                if (!arena) return;
                return (base, value) => {
                    if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                    if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                    const v = typeof value === 'number' && Number.isInteger(value) ?
                        value : BigInt.asUintN(64, BigInt(value));
                    const p = base + offset;
                    if (p < 16) memory.bounds(p, bytes);
                    write(p, v);
                    return value;
                };
            };
            if (field.bits !== undefined) {
                const bytes = Math.ceil((field.shift + field.bits) / 8),
                    mask = 2 ** field.bits - 1;
                if (field.shift + field.bits > 32) {
                    return {
                        address,
                        read: base => ctypes.getField(row.ctype, base, declaration.name,
                            declaration.canonical),
                        write: (base, v) => ctypes.setField(row.ctype, base, declaration.name,
                            declaration.canonical, v)
                    };
                }
                const shift = field.shift, packed = mask << shift, bits = field.bits;
                const readBit = bytes === 1
                    ? (shift ? p => (arena.Uint8[p] >>> shift) & mask : p => arena.Uint8[p] & mask)
                    : bytes === 2
                    ? p => (((arena.Uint8[p] | (arena.Uint8[p + 1] << 8)) >>> shift) & mask) >>> 0
                    : p => {
                        const u8 = arena.Uint8;
                        let raw = u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16);
                        if (bytes === 4) raw = (raw | (u8[p + 3] << 24)) >>> 0;
                        return ((raw >>> shift) & mask) >>> 0;
                    };
                const writeBit = bytes === 1
                    ? (p, v) => {
                        const u8 = arena.Uint8, value = typeof v === 'number' ? v : Number(BigInt.asUintN(bits, v));
                        u8[p] = (u8[p] & ~packed) | ((value & mask) << shift);
                    }
                    : bytes === 2
                    ? (p, v) => {
                        const u8 = arena.Uint8, value = typeof v === 'number' ? v : Number(BigInt.asUintN(bits, v));
                        const raw = (((u8[p] | (u8[p + 1] << 8)) & ~packed) | ((value & mask) << shift)) >>> 0;
                        u8[p] = raw & 255;
                        u8[p + 1] = (raw >>> 8) & 255;
                    }
                    : (p, v) => {
                        const u8 = arena.Uint8, value = typeof v === 'number' ? v : Number(BigInt.asUintN(bits, v));
                        let old = u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16);
                        if (bytes === 4) old = (old | (u8[p + 3] << 24)) >>> 0;
                        const raw = ((old & ~packed) | ((value & mask) << shift)) >>> 0;
                        u8[p] = raw & 255;
                        u8[p + 1] = (raw >>> 8) & 255;
                        u8[p + 2] = (raw >>> 16) & 255;
                        if (bytes === 4) u8[p + 3] = (raw >>> 24) & 255;
                    };
                return {
                    address,
                    nativeRead: nativeReader(bytes, p => {
                        if (p < 16 || p + bytes > memory.buffer.byteLength) memory.bounds(p, bytes);
                        return readBit(p);
                    }),
                    nativeWrite: nativeWriter(bytes, (p, v) => {
                        if (p < 16 || p + bytes > memory.buffer.byteLength) memory.bounds(p, bytes);
                        writeBit(p, v);
                    }),
                    read: base => {
                        const p = at(base) + field.offset;
                        memory.bounds(p, bytes);
                        return ((readBytes(p, bytes) >>> field.shift) & mask) >>> 0;
                    },
                    write: (base, v) => {
                        const p = at(base) + field.offset;
                        memory.bounds(p, bytes);
                        const packed = mask << field.shift,
                            old = readBytes(p, bytes),
                            value = Number(BigInt.asUintN(field.bits, BigInt(v)));
                        writeBytes(p, bytes, ((old & ~packed) | ((value & mask) << field
                            .shift)) >>> 0);
                    },
                };
            }
            const type = ctypes.canonical(declaration.canonical),
                pointer = type.includes('*'),
                aggregate = field.record || type.includes('[') || (!scalarMethods[type] && !
                    pointer && !type.startsWith('enum '));
            if (aggregate) {
                let bytes;
                const size = () => bytes ??= (field.record ? ctypes.record(field.record)
                    .size : ctypes.size(type));
                return {
                    address,
                    read: base => {
                        const p = at(base) + field.offset;
                        if (!field.record) memory.bounds(p, size());
                        return BigInt(p);
                    },
                    write: (base, v) => memory.memmove(at(base) + field.offset, at(v), size())
                };
            }
            if (type.startsWith('enum ')) return {
                address,
                read: base => ctypes.load(type, at(base) + field.offset),
                write: (base, v) => ctypes.store(type, at(base) + field.offset, v)
            };
            const method = pointer ? 'BigUint64' : scalarMethods[type],
                bytes = Number(method.match(/\d+/)[0]) / 8,
                shift = bytes === 1 ? 0 : bytes === 2 ? 1 : bytes === 4 ? 2 : 3,
                alignMask = bytes - 1,
                isUint = method.startsWith('Uint'),
                isFloat = method.startsWith('Float');
            let nativeRead;
            if (arena) {
                if (pointer) {
                    nativeRead = base => {
                        if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                        if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                        const p = base + offset;
                        if (p < 16) memory.bounds(p, 8);
                        return arena.pointer(p);
                    };
                } else if (littleHost && !isFloat && bytes <= 4) {
                    if (method === 'Int8') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16) { const v = arena.Int8[p]; if (v !== undefined) return v; }
                            memory.bounds(p, 1);
                            return memory.view.getInt8(p);
                        };
                    } else if (method === 'Uint8') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16) { const v = arena.Uint8[p]; if (v !== undefined) return v; }
                            memory.bounds(p, 1);
                            return memory.view.getUint8(p);
                        };
                    } else if (method === 'Int16') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16 && (p & 1) === 0) { const v = arena.Int16[p >>> 1]; if (v !== undefined) return v; }
                            memory.bounds(p, 2);
                            return memory.view.getInt16(p, true);
                        };
                    } else if (method === 'Uint16') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16 && (p & 1) === 0) { const v = arena.Uint16[p >>> 1]; if (v !== undefined) return v; }
                            memory.bounds(p, 2);
                            return memory.view.getUint16(p, true);
                        };
                    } else if (method === 'Int32') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16 && (p & 3) === 0) { const v = arena.Int32[p >>> 2]; if (v !== undefined) return v; }
                            memory.bounds(p, 4);
                            return memory.view.getInt32(p, true);
                        };
                    } else if (method === 'Uint32') {
                        nativeRead = base => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const p = base + offset;
                            if (p >= 16 && (p & 3) === 0) { const v = arena.Uint32[p >>> 2]; if (v !== undefined) return v; }
                            memory.bounds(p, 4);
                            return memory.view.getUint32(p, true);
                        };
                    }
                } else if (!isFloat && bytes <= 4) {
                    nativeRead = nativeReader(bytes, p => {
                        memory.bounds(p, bytes);
                        return memory.view['get' + method](p, true);
                    });
                }
            }
            let nativeWrite;
            if (arena) {
                if (pointer) {
                    nativeWrite = (base, value) => {
                        if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                        if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                        const v = typeof value === 'number' && Number.isInteger(value) ? value : BigInt.asUintN(64, BigInt(value));
                        const p = base + offset;
                        if (p < 16) memory.bounds(p, 8);
                        arena.storePointer(p, v);
                        return value;
                    };
                } else if (littleHost && !isFloat && bytes <= 4) {
                    const asBig = isUint ? BigInt.asUintN : BigInt.asIntN;
                    const bits = bytes * 8;
                    if (method === 'Int8' || method === 'Uint8') {
                        const isU = method === 'Uint8';
                        nativeWrite = (base, value) => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const v = typeof value === 'number' && Number.isInteger(value) ? value : Number(asBig(8, BigInt(value)));
                            const p = base + offset;
                            const view = isU ? arena.Uint8 : arena.Int8;
                            if (p >= 16 && p < view.length) { view[p] = v; return value; }
                            memory.bounds(p, 1);
                            if (isU) memory.view.setUint8(p, v); else memory.view.setInt8(p, v);
                            return value;
                        };
                    } else if (method === 'Int16' || method === 'Uint16') {
                        const isU = method === 'Uint16';
                        nativeWrite = (base, value) => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const v = typeof value === 'number' && Number.isInteger(value) ? value : Number(asBig(16, BigInt(value)));
                            const p = base + offset;
                            const view = isU ? arena.Uint16 : arena.Int16;
                            if (p >= 16 && (p & 1) === 0) { const idx = p >>> 1; if (idx < view.length) { view[idx] = v; return value; } }
                            memory.bounds(p, 2);
                            if (isU) memory.view.setUint16(p, v, true); else memory.view.setInt16(p, v, true);
                            return value;
                        };
                    } else {
                        const isU = method === 'Uint32';
                        nativeWrite = (base, value) => {
                            if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) base = at(base);
                            if (shared && base >= 16 && base + defSize > memory.byteLength) memory.bounds(base, defSize);
                            const v = typeof value === 'number' && Number.isInteger(value) ? value : Number(asBig(32, BigInt(value)));
                            const p = base + offset;
                            const view = isU ? arena.Uint32 : arena.Int32;
                            if (p >= 16 && (p & 3) === 0) { const idx = p >>> 2; if (idx < view.length) { view[idx] = v; return value; } }
                            memory.bounds(p, 4);
                            if (isU) memory.view.setUint32(p, v, true); else memory.view.setInt32(p, v, true);
                            return value;
                        };
                    }
                } else if (!isFloat) {
                    nativeWrite = nativeWriter(bytes, (p, v) => {
                        if (bytes === 8) {
                            if (typeof v !== 'bigint') v = BigInt(v);
                        } else if (typeof v === 'bigint') v = Number(BigInt[isUint ? 'asUintN' : 'asIntN'](bytes * 8, v));
                        const view = arena[method];
                        if (littleHost && p >= 16 && (p & alignMask) === 0) {
                            const index = bytes === 8 ? p / 8 : p >>> shift;
                            if (index >= 0 && index < view.length) {
                                view[index] = v;
                                return;
                            }
                        }
                        memory.bounds(p, bytes);
                        memory.view['set' + method](p, v, true);
                    });
                }
            }
            return {
                address,
                nativeRead,
                nativeWrite,
                read: base => {
                    const p = at(base) + field.offset;
                    memory.bounds(p, bytes);
                    return memory.view['get' + method](p, true);
                },
                write: (base, v) => {
                    const p = at(base) + field.offset;
                    memory.bounds(p, bytes);
                    const value = method.startsWith('Big') ? BigInt.asUintN(64, BigInt(
                        v)) : method.startsWith('Float') ? Number(v) : Number(BigInt[
                            method.startsWith('Uint') ? 'asUintN' : 'asIntN'](bytes *
                            8, BigInt(v)));
                    memory.view['set' + method](p, value, true);
                },
            };
        }
    });
}
