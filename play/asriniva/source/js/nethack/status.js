import { nativeStateFor } from './native/state-bridge.js';
import { createNativeRecordViews } from './native/record-views.js';
import { compileNativeFieldPlans } from './native/address-fields.js';
// Shared memory and typed callbacks for the unchanged BOTL adapter.
import abi from './status-abi.json' with { type: 'json' };
import records from './records.json' with { type: 'json' };
import { createCTypes } from './c-types.js';
import * as botl from '../ported/botl.js';
import { initializeBotl, callBotl } from './bindings/botl.js';
import windowAbi from './window-abi.json' with { type: 'json' };
const descriptorScalar = d => d.t ? {
    i8: 'signed char',
    u8: 'unsigned char',
    i16: 'short',
    u16: 'unsigned short',
    i32: 'int',
    u32: 'unsigned int',
    i64: 'long',
    u64: 'unsigned long'
} [d.t] : 'void *';
const nativeSchema = {
    schema: Object.fromEntries(Object.entries(abi.schemas).map(([name, row]) => [name, {
        ctype: row.ctype,
        fields: row.fields.map(field => ({
            name: field.name,
            canonical: field.d.s || field.d.a ? field.ctype :
                descriptorScalar(field.d),
            bit: field.bit
        }))
    }]))
};
let typeMetadata;
export function createStatusFieldPlans(environment, ctypes = createCTypes(environment.memory, typeMetadata ??= {
    ...records,
    records: {
        ...records.records,
        ...abi.records
    }
}, environment.bitfields)) {
    return compileNativeFieldPlans(environment, nativeSchema, ctypes);
}
export function enableStatus(environment, layouts) {
    const { services, memory, transport, functions } = environment, L = layouts.botl;
    const owner = nativeStateFor(environment);
    createNativeRecordViews(environment);
    const ctypes = createCTypes(memory, typeMetadata ??= {
        ...records,
        records: {
            ...records.records,
            ...abi.records
        }
    }, environment.bitfields);
    const width = d => d.t ? Number(d.t.slice(1)) / 8 : d.p !== undefined || d.q || d.f ? 8 : d.s ? L[d.s +
        'Size'] : d.a.reduce((n, v) => n * v, 1) * width(d.e);
    for (const name of ['enc_stat', 'conditions', 'condtests', 'cond_idx', 'terrain_descr']) {
        const row = abi.globals.find(g => g.name === name);
        environment.allocateGlobal(name, width(row.d));
    }
    const local = new Proxy(Object.create(services), {
        get: (o, k, r) => {
            if (Reflect.has(o, k)) {
                const value = Reflect.get(o, k, r);
                return typeof value === 'function' && !Object.hasOwn(o, k) ? (...args) => value(
                    ...args.map(v => v?.address ?? v)) : value;
            }
            return typeof k === 'string' ? (...args) => environment.resolve(k)(...args.map(v => v
                ?.address ?? v)) : undefined;
        }
    });
    const kinds = Object.keys(abi.schemas),
        scalar = d => d.t ? {
            i8: 'signed char',
            u8: 'unsigned char',
            i16: 'short',
            u16: 'unsigned short',
            i32: 'int',
            u32: 'unsigned int',
            i64: 'long',
            u64: 'unsigned long'
        } [d.t] : 'void *';
    const field = (kind, index) => {
        const row = abi.schemas[kinds[kind]],
            f = row?.fields[index];
        if (!f) throw new Error('Unknown status field');
        return { type: row.ctype, f };
    };
    const cptr = v => typeof v === 'string' ? services.literal(v) : environment.address(v);
    Object.assign(local, {
        nativeOwner: owner,
        nativeGlobalBindings: true,
        dataInitialized: false,
        moduleKey: environment,
        branchDisplayName: dnum => {
            const extensions = environment.extensions?.installed;
            if (!extensions) return;
            const branch = owner.nativeRecords.record('struct instance_globals_saved_d',
                environment.requireGlobal('svd')).dungeon_topology.d_sokoban_dnum;
            if (dnum === branch) {
                for (const def of extensions.definitions.values())
                    if (def.nativeRole === 'sokoban') return services.literal(def.displayName);
            }
        },
        heap: () => memory.HEAPU8,
        signedHeap: () => memory.HEAP8,
        literalLength: v => v.length,
        global: i => environment.requireGlobal(abi.globals[i].name),
        read: (kind, p, index) => {
            const e = field(kind, index);
            return e.f.d.a || e.f.d.s ? BigInt(ctypes.locate(e.type, environment.address(p), e.f
                .name).at) : ctypes.getField(e.type, environment.address(p), e.f.name, scalar(
                e.f.d));
        },
        write: (kind, p, index, value) => {
            const e = field(kind, index);
            if (e.f.d.a || e.f.d.s) return memory.memmove(ctypes.locate(e.type, environment
                .address(p), e.f.name).at, environment.address(value), width(e.f.d));
            return ctypes.setField(e.type, environment.address(p), e.f.name, scalar(e.f.d),
            value);
        },
        address: (kind, p, index) => {
            const e = field(kind, index);
            return ctypes.locate(e.type, environment.address(p), e.f.name).at;
        },
        callbackPointer: i => {
            const name = ['cond_cmp', 'menualpha_cmp'][i];
            if (!name) throw new Error('Unknown status callback');
            return environment.functionPointer('botl::' + name, 'ipp', (...args) => callBotl(
                local, L, name, ...args));
        },
        alloc: n => environment.alloc('alloc', Number(n)),
        dupstr: p => environment.alloc('dupstr', cptr(p)),
        free: p => services.free(environment.address(p)),
        memset: (p, v, n) => services.memset(environment.address(p), v, n),
        qsort: (base, count, size, compare) => environment.resolve('nh_deterministic_qsort')(
            environment.address(base), transport.ulong(count), transport.ulong(size), compare),
        Sprintf: (out, format, ...args) => services.sprintf(cptr(out), cptr(format), ...args.filter(
            v => v?.varargSite === undefined).map(v => v?.address ?? v)),
    });
    local.money_cnt = inventory => environment.restoringStatusGold ?? environment.resolve('money_cnt')(inventory?.address ?? inventory);
    for (const name of ['on_level', 'In_quest', 'depth']) local[name] = (...args) => environment.resolve(name)
        (...args.map(v => v?.address ?? v));
    for (const name of ['strlen', 'strcpy', 'strcat', 'strcmp', 'strchr', 'strrchr', 'strstr']) local[name] =
        (...args) => services[name](cptr(args[0]), ...args.slice(1).map(v => typeof v === 'string' ? cptr(v) :
            v?.address ?? v));
    const code = type => {
        type = ctypes.canonical(type);
        return type.includes('*') ? 'p' : type === 'void' ? 'v' : ctypes.size(type) === 8 ? 'j' : 'i';
    };
    for (const name of ['status_init', 'status_finish', 'status_enablefield', 'status_update']) {
        const key = 'win_' + name,
            type = windowAbi.windows.callbacks[key],
            match = type.match(/^(.+?)\s*\(\*\)\s*\((.*)\)$/);
        if (!match) throw new Error('Unknown status window ABI ' + key);
        const signature = [match[1], ...match[2].split(',').map(v => v.trim()).filter(v => v && v !== 'void')]
            .map(code).join('');
        local[name] = (...args) => {
            if (environment.nativeWindowCallbacks) return environment.nativeWindowCallbacks.invoke(key,
                signature, ...args.map(v => typeof v === 'string' ? cptr(v) : v?.address ?? v));
            const f = ctypes.record('struct window_procs').fields[key],
                fn = memory.view.getBigUint64(environment.requireGlobal('windowprocs') + f.offset, true);
            return functions.indirect(fn, signature, ...args.map(v => typeof v === 'string' ? cptr(v) : v
                ?.address ?? v));
        };
    }
    local.nativeFieldPlans = createStatusFieldPlans(environment, ctypes);
    initializeBotl(local, L);
    environment.captureHiliteMenu=callBotl(local,L,'environment').captureHiliteMenu;
    const names = Object.keys(botl).filter(name => typeof botl[name] === 'function' && !environment
        .hasFunction(name));
    const bind = name => {
        const call = (...args) => callBotl(local, L, name, ...args);
        call.nativeState = owner;
        call.nativeDirect = true;
        owner.functions.set(name, call);
        return call;
    };
    const entries = Object.fromEntries(names.map(name => [name, bind(name)]));
    environment.register('status', entries);
    if (!names.includes('max_rank_sz')) {
        const earlier = environment.start('hero-rank-size');
        if (earlier.namespace.max_rank_sz !== botl.max_rank_sz) throw Error(
            'Unexpected earlier status rank owner');
        earlier.namespace.max_rank_sz = bind('max_rank_sz');
    }
    return {
        services: local,
        context: callBotl(local, L, 'environment'),
        ctypes,
        limitation: 'Status initialization integration in progress; source state, callbacks and full-game output require C verification.'
    };
}
