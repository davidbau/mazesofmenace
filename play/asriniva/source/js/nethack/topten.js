import { replacementBranchName } from './extension-dungeon.js';
import { recordNativeRngCaller } from './native/rng-output.js';
// Original TOPTEN record/log/ranking policies on real shared files and state.
import abi from './topten-abi.json' with { type: 'json' };
import runtimeInfo from './runtime-info-abi.json' with { type: 'json' };
import * as source from '../ported/topten.js';
import { createToptenEnvironment } from './bindings/topten.js';
const owners = new WeakMap();
export function enableTopten(environment, layouts) {
    if (owners.has(environment)) return owners.get(environment);
    const {
        services,
        memory,
        ctypes,
        transport,
        functions
    } = environment, L = layouts.topten, address = environment.address;
    for (const [key, value] of Object.entries(abi.layout))
        if (L[key] !== value) throw new Error('Review TOPTEN configured ABI ' + key);
    const text = value => typeof value === 'string' ? services.literal(value) : address(value),
        boundary = args => args.map(v => typeof v === 'string' ? services.literal(v) : v?.address ?? v),
        resolve = name => environment.hasFunction(name) ? environment.resolve(name) : typeof services[
        name] === 'function' ? services[name] : environment.resolve(name),
        forwards = new Map();
    const local = new Proxy(Object.create(services), {
        get: (o, key, r) => {
            if (Object.hasOwn(o, key)) return Reflect.get(o, key, r);
            const value = Reflect.has(o, key) ? Reflect.get(o, key, r) : undefined;
            if (value !== undefined && typeof value !== 'function') return value;
            if (typeof key !== 'string') return value;
            if (!forwards.has(key)) forwards.set(key, (...args) => resolve(key)(...boundary(
                args)));
            return forwards.get(key);
        }
    });
    for (const name of ['u', 'gm', 'svk', 'gt', 'iflags', 'program_state', 'sysopt', 'flags', 'urealtime',
            'svm', 'gi', 'gh', 'gu', 'genders', 'aligns', 'roles', 'svp', 'svd', 'astral_level',
            'knox_level', 'wiz1_level'
        ]) Object.defineProperty(local, name, { value: undefined, writable: true, configurable: true });
    const storage = abi.storageSizes.map((n, i) => environment.allocateGlobal('topten.' + (i ? 'buffer' :
            'zero'), n)),
        paths = abi.paths.map(text);
    const code = type => {
        type = ctypes.canonical(type);
        return type.includes('*') ? 'p' : type === 'void' ? 'v' : /\b(float|double)\b/.test(type) ? 'd' :
            ctypes.size(type) === 8 ? 'j' : 'i';
    };
    const windowCall = (name, ...args) => {
        const row = abi.windows[name],
            type = row?.replace(new RegExp('\\s+' + name + '$'), '').replace(new RegExp('\\(\\s*\\*\\s*' +
                name + '\\s*\\)'), '(*)'),
            match = type?.match(/^(.+?)\s*\(\*\)\s*\((.*)\)$/);
        if (!match) throw new Error('Unknown TOPTEN window callback ' + name);
        const signature = [match[1], ...match[2].split(',').map(v => v.trim()).filter(v => v && v !==
                'void')].map(code).join(''),
            at = ctypes.locate('struct window_procs', environment.requireGlobal('windowprocs'), name).at;
        return functions.indirect(memory.view.getBigUint64(at, true), signature, ...boundary(args));
    };
    Object.assign(local, {
        branchDisplayName: dnum => replacementBranchName(environment, dnum),
        moduleKey: environment,
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackAlloc: transport.stackAlloc,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        global: index => {
            const row = abi.globals[index];
            if (!row) throw new Error('Unknown TOPTEN global ' + index);
            return environment.requireGlobal(row.name) + row.offset;
        },
        storage: index => {
            const p = storage[index];
            if (p === undefined) throw new Error('Unknown TOPTEN static entry ' + index);
            return p;
        },
        path: index => {
            const p = paths[index];
            if (p === undefined) throw new Error('Unknown TOPTEN file path ' + index);
            return p;
        },
        RECORD: paths[0],
        LOGFILE: paths[1],
        XLOGFILE: paths[2],
        alloc: n => environment.alloc('alloc', transport.uint(n)),
        free: p => services.free(address(p)),
        fclose: p => services.fclose(address(p)),
        female: () => ctypes.getField('struct flag', environment.requireGlobal('flags'), 'female',
            'signed char'),
        monsterFemale: p => ctypes.getField('struct monst', address(p), 'female', 'unsigned int'),
        setMonsterFemale: (p, value) => ctypes.setField('struct monst', address(p), 'female',
            'unsigned int', value),
        Strlen: (input, line, caller) => {
            if (!['formatkiller', 'outentry', 'prscore'].includes(caller)) throw new Error(
                'Unknown TOPTEN length origin ' + caller);
            return environment.strutil('Strlen_', text(input), text(caller), transport.int(line));
        },
        Sprintf: (out, format, ...args) => services.sprintf(address(out), text(format), ...boundary(
            args)),
        Snprintf: (line, out, n, format, ...args) => resolve('nh_snprintf')(text('outentry'),
            transport.int(line), address(out), transport.ulong(n), text(format), ...boundary(args)
            ),
        fprintf: (file, format, ...args) => services.fprintf(address(file), text(format), ...boundary(
            args)),
        sscanf: (input, format, ...args) => services.sscanf(text(input), text(format), ...boundary(
            args)),
        fscanf: (file, format, ...args) => resolve('fscanf')(address(file), text(format), ...boundary(
            args)),
    });
    const callbacks = {
        create_nhwindow: 'win_create_nhwindow',
        display_nhwindow: 'win_display_nhwindow',
        destroy_nhwindow: 'win_destroy_nhwindow',
        putstr: 'win_putstr',
        raw_print: 'win_raw_print',
        raw_print_bold: 'win_raw_print_bold'
    };
    for (const [name, target] of Object.entries(callbacks)) local[name] = (...args) => windowCall(target, ...
        args);
    for (const name of ['raw_printf', 'impossible']) local[name] = (...args) => resolve(name)(...boundary(
        args));
    const rng = (name, n, line, caller) => {
        if (!['get_rnd_toptenentry', 'tt_doppel'].includes(caller)) throw new Error(
            'Unknown TOPTEN RNG origin ' + caller);
        if (services.rng_log_enabled()) recordNativeRngCaller(services, 'topten.c', transport.int(line),
            caller);
        return resolve(name)(transport.int(n));
    };
    local.rnd = (n, line, caller) => rng('rnd', n, line, caller);
    local.rn2 = (n, line, caller) => rng('rn2', n, line, caller);
    local.rn1 = (n, base, line, caller) => transport.int(rng('rn2', n, line, caller) + transport.int(base));
    const { VERSION_MAJOR, VERSION_MINOR, PATCHLEVEL } = runtimeInfo.mdlib;
    const context = createToptenEnvironment(local, { ...L, VERSION_MAJOR, VERSION_MINOR, PATCHLEVEL }),
        names = Object.keys(abi.public).filter(name => !environment.hasFunction(name)),
        parameters = name => abi.public[name].match(/\(([^)]*)\)/)[1].split(',').map(v => v.trim()).filter(
            v => v && v !== 'void');
    const prepare = (name, args) => {
        const types = parameters(name);
        args = args.map((value, i) => {
            const type = types[i];
            if (!type) throw new Error('Extra TOPTEN argument ' + name);
            return type.includes('*') ? text(value) : type === 'boolean' || type === 'char' ?
                transport.char(value) : type === 'unsigned int' ? transport.uint(value) : [
                    'time_t', 'long'
                ].includes(type) ? transport.long(value) : transport.int(value);
        });
        if (name === 'observable_depth') args[0] = context.level(args[0]);
        if (name === 'prscore') args[1] = context.stringArray(args[1]);
        if (name === 'tt_oname') args[0] = context.object(args[0]);
        if (name === 'tt_doppel') args[0] = context.monster(args[0]);
        return args;
    };
    environment.register('topten', Object.fromEntries(names.map(name => [name, (...args) => {
        const value = source[name](...args);
        return value?.address ?? value;
    }])), context, { prepareArgs: prepare });
    const owner = {
        context,
        services: local,
        storage,
        paths,
        exports: names,
        limitation: 'Whole original TOPTEN context and canonical public dispatch connected on shared state/real files; no ranking/parser/record/log policy changed. Nonempty records require actual canonical fscanf; score/log formatting, ranking/file rewriting, display and death/quit termination require strict original-C acceptance.'
    };
    owners.set(environment, owner);
    return owner;
}
