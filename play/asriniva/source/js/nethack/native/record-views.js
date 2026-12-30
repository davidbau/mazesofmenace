// Complete measured record projections for native engine owners. Shared actors,
// properties and map cells join the existing canonical identities; other state
// remains local to this view owner. Byte aliases use the same typed arena.
import { createArrayView } from '../../c-runtime/records.js';
import { fieldAliases } from '../declarations.js';
import { nativeStateFor } from './state-bridge.js';

const scalars = {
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
    'unsigned long long': 'BigUint64'
};
// Species tables are read for every candidate monster and never assigned a whole row.
const readOnlyTables = new Set(['struct permonst', 'struct mvitals']);
const owners = new WeakMap(),
    storageAddress = Symbol('native record storage');

function nativeStorageAddress() {
    return this[storageAddress];
}
const littleHost = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const normalizers = Object.fromEntries([...new Set(Object.values(scalars))].map(kind => {
    const bits = Number(kind.match(/\d+/)[0]);
    return [kind, kind.startsWith('Big') ? BigInt : value =>
        typeof value === 'number' && Number.isInteger(value) ? value : Number(BigInt[kind
            .startsWith('Uint') ? 'asUintN' : 'asIntN'](bits, BigInt(value)))
    ];
}));
export function createNativeRecordViews(environment) {
    if (owners.has(environment)) return owners.get(environment);
    const { ctypes, memory } = environment, owner = nativeStateFor(environment), arena = owner.nativeArena;
    if (!arena) throw new Error('Native record views require typed state');
    // Each game installs its own field accessors. Keep their cache key local so
    // restored games can share a record shape within each game.
    const projectionCache = Symbol('native record projections'),
        enrichedKey = owner.enrichedVersion,
        records = new Map(),
        arrays = new Map(),
        definitions = new Map(),
        viewDefinitions = new WeakMap(),
        shapes = new Map(),
        recordTypes = new Map();
    const address = environment.address;
    const isRecord = type => ctypes.isRecord(type);

    function definition(type) {
        let row = definitions.get(type);
        if (!row) {
            row = ctypes.record(type);
            definitions.set(type, row);
        }
        return row;
    }

    function extensionLength(type, base) {
        const ext = environment.extensionTableLengths?.get(base);
        if (ext && ext.type === (isRecord(type) ? definition(type).type : type)) return ext.length;
    }

    function value(type, p) {
        type = ctypes.canonical(type);
        p = address(p);
        const match = type.match(/^(.*?)\[(\d+)\](.*)$/);
        if (match) {
            const key = type + ':' + p;
            if (arrays.has(key)) return arrays.get(key);
            const child = match[1] + match[3],
                length = Number(match[2]),
                stride = ctypes.size(child),
                totalLength = Math.max(length, extensionLength(child, p) ?? 0),
                aggregate = child.includes('[') && length <= 80,
                kind = scalars[ctypes.abiType(child)],
                pointer = child.endsWith('*'),
                pointee = pointer ? child.slice(0, -1).trim() : undefined,
                pointerRecord = pointer && isRecord(pointee),
                childRecord = !pointer && !kind && isRecord(child),
                inlineRecord = childRecord && totalLength <= 32,
                readOnlyTable = readOnlyTables.has(child) && totalLength > 32;
            const aligned = littleHost && kind && p >= 16 && p % stride === 0 && p + length * stride <= memory
                .buffer.byteLength;
            const cells = aligned && kind.startsWith('Big') ? new Map() : undefined;
            const inlineCache = inlineRecord ? Array(totalLength) : undefined;
            const inlineShared = inlineRecord ? (() => {
                const name = 'struct ' + definition(child).type;
                return owner.sharedTypes.has(name) ? name : undefined;
            })() : undefined;
            const read = aligned ? (cells ? i => {
                let cell = cells.get(i);
                if (!cell) {
                    cell = arena.scalar(kind, p + i * stride);
                    cells.set(i, cell);
                }
                return cell.get();
            } : i => arena[kind][p / stride + i]) : pointer ? i => {
                const at = p + i * stride;
                memory.bounds(at, 8);
                const raw = arena.pointer(at);
                return pointerRecord ? record(pointee, raw) : raw;
            } : inlineRecord ? i => {
                let item = inlineCache[i];
                if (item === undefined) item = inlineCache[i] = record(child, p + i * stride);
                else if (inlineShared && item[enrichedKey] !== owner.schemaVersion)
                    owner.enrich(item, inlineShared, p + i * stride);
                return item;
            } : childRecord ? i => record(child, p + i * stride) : i => value(child, p + i * stride);
            const target = {
                address: p,
                length,
                [Symbol.toPrimitive]: () => p,
                [Symbol.iterator]: function*() {
                    for (let i = 0; i < length; i++) yield read(i);
                }
            };
            const out = createArrayView(target, {
                length: totalLength,
                allowLeadingZeroes: true,
                // Cache only nested arrays. Fetch records through the indexed reader
                // so late field providers still run after a restore.
                propertyCount: aggregate ? length : inlineRecord ? totalLength : readOnlyTable ? 0 : undefined,
                cacheReads: aggregate,
                read,
                write: (i, v) => {
                    const at = p + i * stride;
                    if (pointer) {
                        memory.bounds(at, 8);
                        arena.storePointer(at, v);
                    } else if (kind) {
                        memory.bounds(at, stride);
                        v = normalizers[kind](v);
                        if (aligned) arena[kind][p / stride + i] = v;
                        else memory.view['set' + kind](at, v, true);
                    } else ctypes.store(child, at, v);
                },
                onePast: i => {
                    if (!isRecord(child)) throw new RangeError('C array bounds');
                    return Object.freeze({
                        address: p + i * stride
                    });
                },
            });
            if (readOnlyTable) {
                // Plain elements avoid a trap on every read. A later schema extends the rows in place.
                for (let i = 0; i < totalLength; i++) Object.defineProperty(out, i,
                    { value: read(i), writable: true, enumerable: true, configurable: true });
                owner.recordTables.push({ rows: out, length: totalLength, refresh: row => record(child, row) });
            }
            arrays.set(key, out);
            return out;
        }
        if (type.endsWith('*')) {
            memory.bounds(p, 8);
            const target = type.slice(0, -1).trim(),
                pointer = arena.pointer(p);
            return isRecord(target) ? record(target, pointer) : pointer;
        }
        if (isRecord(type)) return record(type, p);
        const kind = scalars[ctypes.abiType(type)];
        memory.bounds(p, ctypes.size(type));
        return kind ? arena.scalar(kind, p).get() : ctypes.load(type, p);
    }

    function sharedDescriptor(field, slots, declared, scalar) {
        const
            offset = field.offset;
        let result;
        if (field.bits !== undefined && field.shift + field.bits <= 32) {
            const bytes = Math.ceil((field.shift + field.bits) / 8),
                mask = (1 << field.bits) - 1 >>> 0 || 0xffffffff,
                packed = mask << field.shift,
                shift = field.shift,
                bits = field.bits;
            const normBit = v => typeof v === 'number' && Number.isInteger(v) ? v : Number(BigInt.asUintN(bits, BigInt(v)));
            if (bytes === 1) {
                result = {
                    enumerable: true,
                    get: shift ? function() {
                        return (arena.Uint8[this[storageAddress] + offset] >>> shift) & mask;
                    } : function() {
                        return arena.Uint8[this[storageAddress] + offset] & mask;
                    },
                    set(v) {
                        const at = this[storageAddress] + offset, u8 = arena.Uint8;
                        u8[at] = (u8[at] & ~packed) | ((normBit(v) & mask) << shift);
                    }
                };
            } else if (bytes === 2) {
                result = {
                    enumerable: true,
                    get() {
                        const at = this[storageAddress] + offset, u8 = arena.Uint8;
                        return (((u8[at] | (u8[at + 1] << 8)) >>> shift) & mask) >>> 0;
                    },
                    set(v) {
                        const at = this[storageAddress] + offset, u8 = arena.Uint8;
                        const raw = (((u8[at] | (u8[at + 1] << 8)) & ~packed) | ((normBit(v) & mask) << shift)) >>> 0;
                        u8[at] = raw & 255;
                        u8[at + 1] = (raw >>> 8) & 255;
                    }
                };
            } else {
                result = {
                    enumerable: true,
                    get() {
                        const at = this[storageAddress] + offset, u8 = arena.Uint8;
                        let raw = u8[at] | (u8[at + 1] << 8) | (u8[at + 2] << 16);
                        if (bytes === 4) raw = (raw | (u8[at + 3] << 24)) >>> 0;
                        return ((raw >>> shift) & mask) >>> 0;
                    },
                    set(v) {
                        const at = this[storageAddress] + offset, u8 = arena.Uint8;
                        let raw = u8[at] | (u8[at + 1] << 8) | (u8[at + 2] << 16);
                        if (bytes === 4) raw = (raw | (u8[at + 3] << 24)) >>> 0;
                        raw = ((raw & ~packed) | ((normBit(v) & mask) << shift)) >>> 0;
                        u8[at] = raw & 255;
                        u8[at + 1] = (raw >>> 8) & 255;
                        u8[at + 2] = (raw >>> 16) & 255;
                        if (bytes === 4) u8[at + 3] = (raw >>> 24) & 255;
                    }
                };
            }
        } else if (field.bits === undefined) {
            if (field.record || scalar.includes('[') || isRecord(scalar)) {
                const slot = slots.next++;
                const nested = field.record ?? scalar,
                    size = field.record ? definition(field.record).size : undefined,
                    nestedShared = !scalar.includes('[') && owner.sharedTypes.has('struct ' + definition(nested).type);
                result = {
                    enumerable: true,
                    get: nestedShared ? function() {
                        const cache = this[projectionCache], cached = cache[slot];
                        if (cached === undefined || cached[enrichedKey] !== owner.schemaVersion)
                            return cache[slot] = value(nested, this[storageAddress] + offset);
                        return cached;
                    } : function() {
                        const cache = this[projectionCache], cached = cache[slot];
                        return cached !== undefined ? cached : (cache[slot] = value(nested, this[storageAddress] + offset));
                    },
                    set(v) {
                        const at = this[storageAddress] + offset;
                        if (field.record) memory.memmove(at, address(v), size);
                        else ctypes.store(scalar, at, v);
                    }
                };
            } else if (scalar.endsWith('*')) {
                const target = scalar.slice(0, -1).trim(),
                    pointee = isRecord(target),
                    slot = pointee && slots.next++;
                result = {
                    enumerable: true,
                    get() {
                        const raw = arena.pointer(this[storageAddress] + offset);
                        if (!pointee || !raw) return raw;
                        const cache = this[projectionCache],
                            old = cache[slot];
                        if (!old || old.raw !== raw || old.version !== owner.schemaVersion) {
                            const decoded = record(target, raw);
                            if (old) {
                                old.raw = raw;
                                old.version = owner.schemaVersion;
                                old.value = decoded;
                            } else cache[slot] = { raw, version: owner.schemaVersion, value: decoded };
                            return decoded;
                        }
                        return old.value;
                    },
                    set(v) {
                        arena.storePointer(this[storageAddress] + offset, typeof v === 'string' &&
                            declared.includes('*') ? environment.services.literal(v) : v);
                    }
                };
            } else {
                const kind = scalar.includes('*') ? 'BigUint64' : scalars[scalar];
                if (kind) {
                    const normalize = scalar.includes('*') ? v => BigInt.asUintN(64, BigInt(typeof v ===
                        'string' && declared.includes('*') ? environment.services.literal(v) : v
                        ?.address ?? v ?? 0)) : normalizers[kind];
                    const read = DataView.prototype['get' + kind], write = DataView.prototype['set' + kind];
                    const shift = kind === 'Int8' || kind === 'Uint8' ? 0 : kind === 'Int16' || kind === 'Uint16' ? 1 : kind === 'Int32' || kind === 'Uint32' ? 2 : kind === 'BigInt64' || kind === 'BigUint64' ? 3 : -1;
                    const mask = shift >= 0 ? (1 << shift) - 1 : 0;
                    if (littleHost && shift === 0) {
                        result = kind === 'Int8'
                            ? { enumerable: true, get() { return arena.Int8[this[storageAddress] + offset]; }, set(v) { arena.Int8[this[storageAddress] + offset] = normalize(v); } }
                            : { enumerable: true, get() { return arena.Uint8[this[storageAddress] + offset]; }, set(v) { arena.Uint8[this[storageAddress] + offset] = normalize(v); } };
                    } else if (littleHost && shift === 1) {
                        result = kind === 'Int16'
                            ? { enumerable: true, get() { const at = this[storageAddress] + offset; return (at & 1) ? read.call(memory.view, at, true) : arena.Int16[at >>> 1]; }, set(v) { v = normalize(v); const at = this[storageAddress] + offset; if (at & 1) write.call(memory.view, at, v, true); else arena.Int16[at >>> 1] = v; } }
                            : { enumerable: true, get() { const at = this[storageAddress] + offset; return (at & 1) ? read.call(memory.view, at, true) : arena.Uint16[at >>> 1]; }, set(v) { v = normalize(v); const at = this[storageAddress] + offset; if (at & 1) write.call(memory.view, at, v, true); else arena.Uint16[at >>> 1] = v; } };
                    } else if (littleHost && shift === 2) {
                        result = kind === 'Int32'
                            ? { enumerable: true, get() { const at = this[storageAddress] + offset; return (at & 3) ? read.call(memory.view, at, true) : arena.Int32[at >>> 2]; }, set(v) { v = normalize(v); const at = this[storageAddress] + offset; if (at & 3) write.call(memory.view, at, v, true); else arena.Int32[at >>> 2] = v; } }
                            : { enumerable: true, get() { const at = this[storageAddress] + offset; return (at & 3) ? read.call(memory.view, at, true) : arena.Uint32[at >>> 2]; }, set(v) { v = normalize(v); const at = this[storageAddress] + offset; if (at & 3) write.call(memory.view, at, v, true); else arena.Uint32[at >>> 2] = v; } };
                    } else if (littleHost && shift === 3) {
                        result = {
                            enumerable: true,
                            get() { const at = this[storageAddress] + offset; return (at & 7) ? read.call(memory.view, at, true) : arena[kind][at / 8]; },
                            set(v) { v = normalize(v); const at = this[storageAddress] + offset; if (at & 7) write.call(memory.view, at, v, true); else arena[kind][at / 8] = v; }
                        };
                    } else {
                        result = {
                            enumerable: true,
                            get() { return read.call(memory.view, this[storageAddress] + offset, true); },
                            set(v) { write.call(memory.view, this[storageAddress] + offset, normalize(v), true); }
                        };
                    }
                } else if (scalar === 'float' || scalar === 'double') {
                    const kind = scalar === 'float' ? 'Float32' : 'Float64';
                    result = {
                        enumerable: true,
                        get() {
                            return memory.view['get' + kind](this[storageAddress] + offset, true);
                        },
                        set(v) {
                            v = Number(v);
                            memory.view['set' + kind](this[storageAddress] + offset, v, true);
                        }
                    };
                }
            }
        }
        return result;
    }

    function stripFieldName(ctype, name) {
        if (!ctype.endsWith(name)) return ctype;
        let i = ctype.length - name.length;
        if (i <= 0 || ctype.charCodeAt(i - 1) > 32) return ctype;
        while (i > 0 && ctype.charCodeAt(i - 1) <= 32) i--;
        return ctype.slice(0, i);
    }

    function descriptor(type, p, name, field) {
        const declared = stripFieldName(field.ctype, name),
            scalar = ctypes.abiType(declared),
            at = p + field.offset;
        if (field.bits !== undefined) {
            return {
                enumerable: true,
                get: () => ctypes.getField(type, p, name, scalar),
                set: v => ctypes.setField(type, p, name, scalar, v)
            };
        }
        return {
            enumerable: true,
            get: () => ctypes.load(scalar, at),
            set: v => ctypes.store(scalar, at, v)
        };
    }

    function shape(row) {
        if (shapes.has(row.type)) return shapes.get(row.type);
        // Only aggregate and pointer fields need projection slots.
        const slots = { next: 0 };
        const proto = Object.create(Object.prototype);
        Object.defineProperty(proto, Symbol.toPrimitive, { value: nativeStorageAddress });
        const unshared = [];
        let counted = 0;
        const fields = Object.entries(row.fields).map(([name, field]) => {
            const scalar = ctypes.abiType(stripFieldName(field.ctype, name));
            const shared = sharedDescriptor(field, slots, field.ctype, scalar);
            const isCounted = field.bits === undefined && !field.record && !scalar.includes('[') && !
                isRecord(scalar) && scalar !== 'float' && scalar !== 'double';
            if (shared) {
                Object.defineProperty(proto, name, shared);
                if (isCounted) counted++;
            } else unshared.push({ name, field });
            return {
                name,
                field,
                shared,
                counted: isCounted
            };
        });
        const aliases = Object.entries(fieldAliases[row.type] ?? {}).map(([alias, name]) => ({
            alias,
            name,
            descriptor: {
                get() {
                    return this[name];
                },
                set(v) {
                    this[name] = v;
                }
            }
        }));
        for (const { alias, name, descriptor: desc } of aliases)
            if (!Object.hasOwn(proto, alias) && Object.hasOwn(proto, name))
                Object.defineProperty(proto, alias, desc);
        const result = { fields, aliases, slots: slots.next, proto, unshared, counted };
        shapes.set(row.type, result);
        return result;
    }

    function record(type, pointer) {
        if (!pointer) return 0;
        let plan = recordTypes.get(type);
        if (!plan) {
            const row = definition(type),
                name = 'struct ' + row.type;
            let byAddress = records.get(row.type);
            if (!byAddress) {
                byAddress = new Map();
                records.set(row.type, byAddress);
            }
            plan = {
                row,
                sharedType: owner.sharedTypes.has(name) ? name : undefined,
                byAddress
            };
            recordTypes.set(type, plan);
        }
        const { row, sharedType, byAddress } = plan;
        const identity = typeof pointer === 'object' && viewDefinitions.get(pointer)?.type === row.type;
        const at = typeof pointer === 'number' && (pointer | 0) === pointer && pointer > 0 ? pointer :
            address(pointer);
        if (!at) return 0;
        if (identity && pointer[storageAddress] === at) {
            if (sharedType && pointer[enrichedKey] !== owner.schemaVersion) owner.enrich(pointer, sharedType, at);
            return pointer;
        }
        const old = byAddress.get(at);
        if (old) {
            if (sharedType && old[enrichedKey] !== owner.schemaVersion) owner.enrich(old, sharedType, at);
            return old;
        }
        memory.bounds(at, row.size);
        const recordShape = shape(row);
        let out = sharedType ? owner.records.get(sharedType + ':' + at) : undefined;
        if (!out) {
            out = Object.create(recordShape.proto);
            out.address = at;
            out[storageAddress] = at;
            out[projectionCache] = recordShape.slots ? Array(recordShape.slots) : null;
            owner.fields += recordShape.counted;
            for (const { name, field } of recordShape.unshared)
                Object.defineProperty(out, name, descriptor(type, at, name, field));
            byAddress.set(at, out);
            if (sharedType) owner.records.set(sharedType + ':' + at, out);
            viewDefinitions.set(out, row);
            if (sharedType) owner.enrich(out, sharedType, at);
            return out;
        }
        byAddress.set(at, out);
        if (sharedType) owner.records.set(sharedType + ':' + at, out);
        viewDefinitions.set(out, row);
        if (!Object.hasOwn(out, storageAddress)) Object.defineProperty(out, storageAddress, { value: at });
        // Even slotless rows need the game-local key before their game-specific accessors.
        if (!Object.hasOwn(out, projectionCache)) Object.defineProperty(out, projectionCache, {
            value: recordShape.slots ? [] : null
        });
        if (!Object.hasOwn(out, Symbol.toPrimitive) && !Object.hasOwn(out, 'valueOf')) Object.defineProperty(
            out, Symbol.toPrimitive, { value: nativeStorageAddress });
        for (const { name, field, shared, counted }
            of recordShape.fields)
            if (!Object.hasOwn(out, name)) {
                if (shared && counted) owner.fields++;
                Object.defineProperty(out, name, shared ?? descriptor(type, at, name, field));
            }
        for (const { alias, name, descriptor }
            of recordShape.aliases)
            if (!Object.hasOwn(out, alias) && Object.hasOwn(out, name)) Object.defineProperty(out, alias,
                descriptor);
        if (sharedType) owner.enrich(out, sharedType, at);
        return out;
    }
    owner.completeRecordTypes = new Set([...owner.sharedTypes].filter(isRecord));
    owner.registerSchemas(new Map([...owner.completeRecordTypes].map(type => [type, p => record(type, p)])));
    // Native adapters share fixed record tables within a game. The extension
    // reservation can add rows before the entries themselves are populated.
    function table(type, base, stride, length, addressed = false) {
        length = extensionLength(type, base) ?? length;
        const key = [type, base, stride, length, addressed].join(':');
        if (arrays.has(key)) return arrays.get(key);
        const out = Array(length);
        if (addressed) Object.defineProperty(out, 'address', { value: base });
        for (let i = 0; i < length; i++) {
            Object.defineProperty(out, i, { enumerable: true, configurable: true,
                get: () => record(type, base + i * stride) });
        }
        arrays.set(key, out);
        return out;
    }
    const result = {
        record,
        allocate: (type, extra = 0) => record(type, memory.calloc(1, ctypes.size(type) + extra)),
        table,
        value,
        argument: record,
        kindOf: value => value && typeof value === 'object' ? viewDefinitions.get(value)?.type :
            undefined,
        array: (type, p, length) => value(type + '[' + length + ']', p),
        advance(view, n) {
            const row = viewDefinitions.get(view);
            if (!row) throw new TypeError('Unrecognized native record view');
            return record(row.type, view.address + Number(n) * row.size);
        }
    };
    owner.nativeRecords = result;
    owners.set(environment, result);
    return result;
}
