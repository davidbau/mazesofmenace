import { recordNativeRngCaller } from './native/rng-output.js';
import { nativeStateFor } from './native/state-bridge.js';
// One unchanged cached SPELL context, including source startup spellbook initialization.
import abi from './spell-abi.json' with { type: 'json' };
import * as source from '../ported/spell.js';
import { callSpell } from './bindings/spell.js';
const owners = new WeakMap();
export function enableSpell(environment, layouts) {
    if (owners.has(environment)) return owners.get(environment);
    const {
        services,
        memory,
        ctypes,
        transport,
        functions
    } = environment, L = layouts.spell, address = environment.address, text = v => typeof v === 'string' ?
        services.literal(v) : address(v), resolve = n => environment.hasFunction(n) ? environment.resolve(n) :
        typeof services[n] === 'function' ? services[n] : environment.resolve(n);
    for (const [k, v] of Object.entries(abi.layout))
        if (L[k] !== v) throw new Error('Review SPELL ABI ' + k);
    const local = Object.create(services);
    local.moduleAttack = (target,kind) => environment.extensionModuleAttack?.(target,kind);
    for (const n of abi.globals) Object.defineProperty(local, n, {
        value: undefined,
        writable: true,
        configurable: true
    });
    const split = s => {
            let depth = 0,
                start = 0,
                out = [];
            for (let i = 0; i < s.length; i++) {
                if (s[i] === '(') depth++;
                else if (s[i] === ')') depth--;
                else if (s[i] === ',' && !depth) {
                    out.push(s.slice(start, i).trim());
                    start = i + 1;
                }
            }
            out.push(s.slice(start).trim());
            return out.filter(t => t && t !== 'void');
        },
        prototype = p => {
            const m = p.match(/^(.+?)\s*\((.*)\)$/);
            if (!m) throw new Error('Unknown SPELL prototype ' + p);
            return {
                result: m[1].trim(),
                params: split(m[2])
            };
        };
    const scalar = (t, v) => {
        t = ctypes.abiType(t);
        if (t === 'void') return undefined;
        if (t.includes('*')) return text(v);
        if (t === 'char' || t === 'signed char') return transport.char(v);
        if (t === 'unsigned char') return transport.uchar(v);
        if (t === 'short') return transport.short(v);
        if (t === 'unsigned short') return transport.ushort(v);
        if (t === 'unsigned int') return transport.uint(v);
        if (t === 'float' || t === 'double') return Number(v);
        if (ctypes.size(t) === 8) return t.startsWith('unsigned') ? transport.ulong(v) : transport.long(
        v);
        return transport.int(v);
    };
    const invoke = (row, args) => {
        const p = prototype(row.prototype);
        if (args.length !== p.params.length) throw new Error('SPELL foreign arity ' + row.target);
        return scalar(p.result, resolve(row.target)(...args.map((v, i) => scalar(p.params[i], v))));
    };
    for (const [n, row] of Object.entries(abi.calls)) local[n] = (...args) => invoke(row, args);
    const signature = p => {
        const row = prototype(p),
            one = t => {
                t = ctypes.canonical(t);
                return t.includes('*') ? 'p' : t === 'void' ? 'v' : t === 'float' || t === 'double' ?
                    'd' : ctypes.size(t) === 8 ? 'j' : 'i';
            };
        return [one(row.result), ...row.params.map(one)].join('');
    };
    const callback = n => {
        if (!abi.callbacks[n]) throw new Error('Unknown SPELL callback ' + n);
        return environment.functionPointer('spell::' + n, signature(abi.callbacks[n]), (...args) => call(
            n, ...args));
    };
    const field = (type, p, path, v) => {
        const parts = path.split('.');
        while (parts.length > 1) {
            const key = parts.shift(),
                entry = ctypes.locate(type, address(p), key);
            p = entry.at;
            type = entry.field.record ?? entry.field.ctype.replace(new RegExp('\\b' + key + '$'), '')
                .trim();
        }
        const scalar = path === 'uroleplay.pauper' ? 'signed char' : 'unsigned int';
        return v === undefined ? ctypes.getField(type, address(p), parts[0], scalar) : ctypes
            .setField(type, address(p), parts[0], scalar, v);
    };
    for (const [k, type] of Object.entries({
            monster: 'struct monst',
            object: 'struct obj',
            class: 'struct objclass',
            terrain: 'struct rm'
        })) {
        local[k + 'Bit'] = (p, i) => {
            const key = abi.bits[k][i];
            if (!key) throw new Error('Unknown SPELL ' + k + ' bit ' + i);
            return field(type, p, key);
        };
        local['set' + k[0].toUpperCase() + k.slice(1) + 'Bit'] = (p, i, v) => {
            const key = abi.bits[k][i];
            if (!key) throw new Error('Unknown SPELL ' + k + ' bit ' + i);
            return field(type, p, key, v);
        };
    }
    Object.assign(local, {
        moduleKey: environment,
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackAlloc: transport.stackAlloc,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        global: i => {
            const n = abi.globals[i];
            if (!n) throw new Error('Unknown SPELL global ' + i);
            return environment.requireGlobal(n);
        },
        equipment: i => {
            const n = abi.equipment[i];
            if (!n) throw new Error('Unknown SPELL equipment ' + i);
            return ctypes.load('struct obj *', environment.requireGlobal(n));
        },
        heroBit: i => field('struct you', environment.requireGlobal('u'), abi.heroBits[i]),
        setHeroBit: (i, v) => field('struct you', environment.requireGlobal('u'), abi.heroBits[i], v),
        commonString: i => i < 3 ? ctypes.getField('struct c_common_strings', environment
                .requireGlobal('c_common_strings'), ['c_Never_mind', 'c_nothing_happens',
                    'c_something'
                ][i], 'const char *') : i === 4 ? ctypes.getField('struct c_color_names', environment
                .requireGlobal('c_color_names'), 'c_golden', 'const char *') : environment
            .requireGlobal(i === 3 ? 'quitchars' : 'ynchars'),
        winMessage: () => ctypes.load('int', environment.requireGlobal('WIN_MESSAGE')),
        nulGlyphInfo: () => environment.requireGlobal('nul_glyphinfo'),
        free: p => services.free(address(p)),
        callbackPointer: i => {
            if (i !== 0) throw new Error('Unknown SPELL occupation ' + i);
            return callback('learn');
        },
        iter_mons: () => resolve('iter_mons')(callback('deadbook_pacify_undead')),
        qsort: (base, n, size) => resolve(abi.qsortDispatch.target)(address(base), transport.ulong(n),
            transport.ulong(size), callback('spell_cmp')),
        getpos_sethilite: () => resolve('getpos_sethilite')(callback(
            'display_spell_target_positions'), callback('can_center_spell_location')),
        walk_path: (a, b, arg) => resolve('walk_path')(address(a), address(b), environment
            .functionPointer('spell::native_aim', 'ipii', (p, x, y) => call('spell_aim_step',
                BigInt(p), x, y)), address(arg)),
        Strcpy: (a, b) => services.strcpy(text(a), text(b)),
        strcmpi: (a, b) => resolve('strncmpi')(text(a), text(b), -1),
    });
    const origin = (line, fn) => {
        if (services.rng_log_enabled()) recordNativeRngCaller(services, 'spell.c', transport.int(line),
            fn);
    };
    for (const n of ['rn2', 'rnd', 'rnl']) local[n] = (v, line, fn) => {
        origin(line, fn);
        return resolve(n)(transport.int(v));
    };
    local.rn1 = (n, b, line, fn) => {
        origin(line, fn);
        return transport.int(resolve('rn2')(transport.int(n)) + transport.int(b));
    };
    local.d = (n, x, line, fn) => {
        origin(line, fn);
        return resolve('d')(transport.int(n), transport.int(x));
    };
    const shape = fmt => (memory.readString(text(fmt)).match(/%[-+ 0#]*\d*(?:\.\d+)?(?:l)?[sdiuc]/g) || [])
        .map(x => x.endsWith('s') ? 'p' : x.startsWith('%l') ? 'l' : 'i').join('');
    for (const [n, rows] of Object.entries(abi.formats)) local[n] = (...args) => {
        const index = n === 'Sprintf' || n === 'livelog_printf' ? 1 : 0,
            row = rows[shape(args[index])];
        if (!row) throw new Error('Unknown SPELL format ' + n);
        return invoke(row, args);
    };
    local.Snprintf = (out, n, fmt, arg, line, fn) => {
        if (line !== abi.snprintfSite.line || fn !== abi.snprintfSite.function) throw new Error(
            'Unknown SPELL snprintf source site');
        return resolve('nh_snprintf')(text(fn), transport.int(line), text(out), transport.ulong(n), text(
            fmt), text(arg));
    };
    const window = (name, sig, ...args) => functions.indirect(memory.view.getBigUint64(environment
        .requireGlobal('windowprocs') + ctypes.record('struct window_procs').fields[name].offset, true
        ), sig, ...args);
    Object.assign(local, {
        create_nhwindow: t => window('win_create_nhwindow', 'ii', transport.int(t)),
        destroy_nhwindow: w => window('win_destroy_nhwindow', 'vi', transport.int(w)),
        start_menu: (w, b) => window('win_start_menu', 'vij', transport.int(w), transport.ulong(b)),
        end_menu: (w, p) => window('win_end_menu', 'vip', transport.int(w), text(p)),
        clear_nhwindow: w => window('win_clear_nhwindow', 'vi', transport.int(w)),
        display_nhwindow: (w, b) => window('win_display_nhwindow', 'vii', transport.int(w), transport
            .char(b)),
        nh_delay_output: () => window('win_delay_output', 'v')
    });

    function call(name, ...args) {
        if (typeof source[name] !== 'function') throw new Error('Unknown SPELL source ' + name);
        return callSpell(local, L, name, ...args.map(v => typeof v === 'string' ? services.literal(v) : v
            ?.address ?? v));
    }
    const spellbook = environment.requireGlobal(abi.globals[8]) + L.spl_book;
    const spellAging = {
        id: index => memory.view.getInt16(spellbook + index * L.spellSize + L.spell_sp_id, true),
        knowledge: index => memory.view.getInt32(spellbook + index * L.spellSize + L.spell_sp_know, true),
        setKnowledge: (index, value) => memory.view.setInt32(spellbook + index * L.spellSize + L
            .spell_sp_know, value, true),
    };
    const ageContext = { MAXSPELL: L.MAXSPELL, NO_SPELL: L.NO_SPELL, spellAging };
    const ageSpells = () => source.age_spells(ageContext);
    ageSpells.nativeDirect = true;
    const native = nativeStateFor(environment);
    ageSpells.nativeState = native;
    native.functions.set('age_spells', ageSpells);
    const initial = ['spell_skilltype', 'initialspell', 'num_spells', 'skill_based_spellbook_id',
        'age_spells'];
    if (initial.some(n => environment.hasFunction(n))) throw new Error(
        'SPELL must own initial spell context from construction');
    environment.register('initial-spells', Object.fromEntries(initial.map(n => [n, n === 'age_spells' ?
        ageSpells : (...args) => call(n, ...args)
    ])));
    const names = Object.keys(abi.public).filter(n => !environment.hasFunction(n));
    environment.register('spell', Object.fromEntries(names.map(n => [n, (...args) => call(n, ...args)])));
    const owner = {
        call,
        services: local,
        callback,
        exports: [...initial, ...names],
        limitation: 'Original cached SPELL context/private save_tport and shared spellbook owned coherently from startup. Ordinary casting/study and Book-of-Dead invocation require separate source-C acceptance; missing foreign owners fail explicitly.'
    };
    owners.set(environment, owner);
    return owner;
}
