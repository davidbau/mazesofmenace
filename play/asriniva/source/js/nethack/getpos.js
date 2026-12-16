// Original GETPOS cursor policies and callbacks, with one cached private state.
import abi from './getpos-abi.json' with { type: 'json' };
import { getposGlyphHeaders, getposMonGlyph, getposObjGlyph } from './getpos-header-functions.js';
import * as source from '../ported/getpos.js';
import { createGetposEnvironment } from './bindings/getpos.js';
import { createNativeGetpos } from './native/getpos.js';
import { nativeStateFor } from './native/state-bridge.js';
const owners = new WeakMap();
export function enableGetpos(environment, layouts) {
    if (owners.has(environment)) return owners.get(environment);
    const {
        services,
        memory,
        ctypes,
        transport,
        functions
    } = environment, L = layouts.getpos, address = environment.address, text = v => typeof v === 'string' ?
        services.literal(v) : address(v), resolve = n => environment.hasFunction(n) ? environment.resolve(n) :
        typeof services[n] === 'function' ? services[n] : environment.resolve(n);
    const state = nativeStateFor(environment),
        arena = state.nativeArena;
    for (const [k, v] of Object.entries(abi.layout))
        if (L[k] !== v) throw new Error('Review GETPOS ABI ' + k);
    const local = Object.create(services);
    for (const n of ['u', 'gg', 'gw', 'iflags', 'gc', 'gs', 'cg', 'flags', 'gi', 'svl', 'defsyms',
            'nul_glyphinfo', 'quitchars'
        ]) Object.defineProperty(local, n, { value: undefined, writable: true, configurable: true });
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
            if (!m) throw new Error('Unknown GETPOS prototype ' + p);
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
        if (ctypes.size(t) === 8) return t.startsWith('unsigned') ? transport.ulong(v) : transport.long(
        v);
        return transport.int(v);
    };
    for (const [name, row] of Object.entries(abi.calls)) {
        const { params, result } = prototype(row.prototype);
        local[name] = (...args) => {
            if (args.length !== params.length) throw new Error('GETPOS foreign arity ' + row.target);
            return scalar(result, resolve(row.target)(...args.map((value, i) => scalar(params[i],
                value))));
        };
    }
    const locate = (type, p, path) => {
        for (const k of path.split('.')) {
            const f = ctypes.locate(type, address(p), k);
            p = f.at;
            type = f.field.record ?? f.field.ctype.replace(new RegExp('\\b' + k + '$'), '').trim();
        }
        return address(p);
    };
    const root = (name, path) => locate(name === 'cg' ? 'struct const_globals' : 'struct instance_globals_' +
        name.slice(1), environment.requireGlobal(name), path);
    const buffers = [environment.allocateGlobal('getpos.dxdy_to_dist_descr.buf', 30), environment
        .allocateGlobal('getpos.coord_desc.screen_fmt', 16)
    ];
    const lookupGlobal = i => {
        switch (i) {
            case 0:
                return environment.requireGlobal('u');
            case 1:
                return locate('struct instance_globals_saved_l', environment.requireGlobal('svl'),
                    'level.locations');
            case 2:
                return environment.requireGlobal('gg');
            case 3:
                return root('gw', 'wsettings.map_frame_color');
            case 4:
                return environment.requireGlobal('iflags');
            case 5:
                return root('gc', 'Cmd.spkeys');
            case 6:
                return root('gs', 'showsyms');
            case 7:
                return environment.requireGlobal('defsyms');
            case 8:
                return root('gi', 'in_doagain');
            case 10:
                return root('cg', 'zeroany');
            case 11:
                return environment.requireGlobal('nul_glyphinfo');
            case 12:
                return environment.requireGlobal('quitchars');
            case 13:
                return environment.requireGlobal('pager.what_is_a_location');
            default:
                throw new Error('Unknown GETPOS global ' + i);
        }
    };
    const globals = [];
    const global = i => globals[i] ??= (lookupGlobal(i));
    const visibleRows = root('gv', 'viz_array');
    const callback = n => {
        if (!abi.callbacks[n]) throw new Error('Unknown GETPOS callback ' + n);
        const p = prototype(abi.callbacks[n]);
        return environment.functionPointer('getpos::' + n, n === 'cmp_coord_distu' ? 'ipp' : 'iii', (...
            args) => scalar(p.result, call(n, ...args.map((v, i) => scalar(p.params[i], v)))));
    };
    Object.assign(local, {
        moduleKey: environment,
        positionInputOffset: () => environment.positionInputOffset?.(),
        suspendPositionInput(error, force, goal, saved) {
            if (error !== environment.lineInputExhausted) return;
            const description = typeof goal === 'string' ? goal : memory.readString(Number(goal));
            const cursor = saved.travelCursor;
            saved.detectedObjectTypes = environment.detectedObjectTypes;
            error.travelCursor = cursor;
            const resume = environment.resumePositionInput = key => {
                environment.resumePositionInput = undefined;
                const searchKey = force && key !== '\x1b' && /^[\x01-\x7e]$/.test(key);
                if (searchKey || /^[hjklbynuHJKLBYNU<> \n\r]$/.test(key))
                    call('getpos', 0, force, description, saved);
            };
            resume.finishTravel = code => {
                // Ctrl-A still needs do_repeat to restore the queue and clear in_doagain.
                if (!cursor.finishTurn || context.gi.in_doagain) return;
                const keys = context.gc.Cmd.spkeys;
                if (cursor.cancelLook && keys[context.NHKF_ESC] !== code) return;
                if (![context.NHKF_ESC, context.NHKF_GETPOS_PICK, context.NHKF_GETPOS_PICK_Q,
                    context.NHKF_GETPOS_PICK_O, context.NHKF_GETPOS_PICK_V].some(index => keys[index] === code)) return;
                environment.resumePositionInput = undefined;
                return () => cursor.finishTurn(() => call('getpos', 0, force, description, {...saved, complete: true}));
            };
        },
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackAlloc: transport.stackAlloc,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        global,
        staticBuffer: i => {
            if (!buffers[i]) throw new Error('Unknown GETPOS static buffer ' + i);
            return buffers[i];
        },
        flag: i => {
            if (i < 2) return ctypes.getField('struct flag', environment.requireGlobal('flags'), [
                'help', 'verbose'
            ][i], 'boolean');
            if (i === 2) return ctypes.getField('struct levelflags', locate(
                'struct instance_globals_saved_l', environment.requireGlobal('svl'),
                'level.flags'), 'hero_memory', 'unsigned int');
            if (i === 3 || i === 4) return ctypes.load('int', environment.requireGlobal(i === 3 ?
                'WIN_MAP' : 'WIN_MESSAGE'));
            throw new Error('Unknown GETPOS flag ' + i);
        },
        trapBit: (p, i) => ctypes.getField('struct trap', address(p), ['ttyp', 'tseen'][i],
            'unsigned int'),
        nativeMapCells: state.spatial?.cells,
        cansee: (x, y) => {
            const rows = arena.pointer(visibleRows);
            const row = arena.pointer(rows + transport.short(y) * 8);
            return Number(Boolean(arena.Uint8[row + transport.short(x)] & L.IN_SIGHT));
        },
        glyphMacro: (i, g) => {
            if (!getposGlyphHeaders[i]) throw new Error('Unknown GETPOS glyph macro ' + i);
            return getposGlyphHeaders[i](transport.int(g));
        },
        monnumToGlyph: (n, g) => getposMonGlyph(transport.int(n), transport.int(g)),
        objnumToGlyph: n => getposObjGlyph(transport.int(n)),
        callHilite: (f, b) => functions.indirect(address(f), 'vi', transport.char(b)),
        callValid: (f, x, y) => functions.indirect(address(f), 'iii', transport.short(x), transport
            .short(y)),
        commandToken: i => {
            const n = abi.commands[i];
            if (!n) throw new Error('Unknown GETPOS command ' + i);
            return environment.functionPointer(n, 'i');
        },
        cmd_from_func: p => resolve('cmd_from_func')(address(p)),
        do_screen_description: (coord, b, s, out, first, pm) => resolve('do_screen_description')(
            address(coord), transport.char(b), transport.int(s), address(out), address(first),
            address(pm)),
        qsortCoords: (p, n, z) => resolve(abi.qsortDispatch.target)(address(p), transport.ulong(n),
            transport.ulong(z), callback('cmp_coord_distu')),
        setFloodfillCallback: () => resolve('set_selection_floodfillchk')(callback(
            'gloc_filter_floodfill_matcharea')),
        free: p => services.free(address(p)),
    });

    function values(fmt, args) {
        const f = memory.readString(text(fmt)),
            types = [...f.matchAll(/%(?:%|[0-9.\-]*([scd]))/g)].filter(m => m[1]).map(m => m[1] === 's' ?
                's' : 'i').join('');
        if (!['', 's', 'ss', 'sss', 'ssss', 'sssss', 'i', 'ii', 'is', 'iss'].includes(types) || types
            .length !== args.length) throw new Error('Unknown GETPOS format ' + f);
        return args.map((v, i) => types[i] === 's' ? text(v) : transport.int(v));
    }
    local.Sprintf = (out, fmt, ...args) => services.sprintf(address(out), text(fmt), ...values(fmt, args));
    local.Snprintf = (fn, line, out, n, fmt, ...args) => {
        if (!['getpos_help', 'getpos_menu'].includes(fn)) throw new Error(
            'Unknown GETPOS snprintf caller');
        return resolve('nh_snprintf')(text(fn), transport.int(line), address(out), transport.ulong(n),
            text(fmt), ...values(fmt, args));
    };
    for (const n of ['pline', 'You']) local[n] = (fmt, ...args) => resolve(n)(text(fmt), ...values(fmt,
    args));
    local.custompline = (flags, fmt, ...args) => resolve('custompline')(transport.uint(flags), text(fmt), ...
        values(fmt, args));
    const windowBase = environment.requireGlobal('windowprocs');
    const windowFields = ctypes.record('struct window_procs').fields;
    const window = (name, signature, ...args) => {
        const callbacks = environment.nativeWindowCallbacks;
        return callbacks ? callbacks.invoke(name, signature, ...args) :
            functions.indirect(memory.view.getBigUint64(windowBase + windowFields[name].offset, true),
                signature, ...args);
    };
    Object.assign(local, {
        create_nhwindow: t => window('win_create_nhwindow', 'ii', transport.int(t)),
        putstr: (w, a, s) => window('win_putstr', 'viip', transport.int(w), transport.int(a), text(
            s)),
        display_nhwindow: (w, b) => window('win_display_nhwindow', 'vii', transport.int(w), transport
            .char(b)),
        destroy_nhwindow: w => window('win_destroy_nhwindow', 'vi', transport.int(w)),
        clear_nhwindow: w => window('win_clear_nhwindow', 'vi', transport.int(w)),
        start_menu: (w, b) => window('win_start_menu', 'vij', transport.int(w), transport.ulong(b)),
        end_menu: (w, p) => window('win_end_menu', 'vip', transport.int(w), text(p)),
        curs: (w, x, y) => window('win_curs', 'viii', transport.int(w), transport.int(x), transport
            .int(y)),
        cliparound: (x, y) => window('win_cliparound', 'vii', transport.int(x), transport.int(y))
    });
    let context, native;
    const cursorFields = Object.keys(source.getpos_initial_state);
    environment.captureGetpos = () => {
        const saved = context ? Object.fromEntries(cursorFields.map(key => [key,context[key]])) : source.getpos_initial_state;
        return () => { if (context) Object.assign(context,saved); };
    };

    function call(name, ...args) {
        if (typeof source[name] !== 'function') throw new Error('Unknown GETPOS source ' + name);
        return transport.scoped(() => {
            if (!context) {
                const namespace = {
                    ...source
                };
                context = createGetposEnvironment(local, L, namespace);
                native = createNativeGetpos(context);
                Object.assign(namespace, native);
            }
            if (['getpos', 'getpos_menu'].includes(name)) args[0] = args[3] ? context.coordLocal() : context.coord(args[0]);
            if (name === 'getpos_getvalids_selection') args[0] = context.selection(args[0]);
            if (name === 'gather_locs') {
                args[0] = context.coordArrayPointer(args[0]);
                args[1] = context.intPointer(args[1]);
            }
            if (name === 'truncate_to_map') {
                args[0] = context.coordPointer(args[0]);
                args[1] = context.coordPointer(args[1]);
            }
            state.enter();
            const previousDetection = environment.detectedObjectTypes;
            if (name === 'getpos' && args[3]?.detectedObjectTypes)
                environment.detectedObjectTypes = args[3].detectedObjectTypes;
            try {
                const result = native[name](...args);
                if (name === 'getpos' && args[3]?.complete) return {result, x: args[0].x, y: args[0].y};
                return result?.address ?? result ?? 0;
            } finally {
                environment.detectedObjectTypes = previousDetection;
                state.leave();
            }
        });
    }
    const names = Object.keys(abi.public).filter(n => !environment.hasFunction(n));
    const entries = names.map(name => {
        const { result, params } = prototype(abi.public[name]);
        const entry = (...args) => scalar(result, call(name, ...args.map((value, i) => scalar(params[
            i], value))));
        return [name, Object.assign(entry, { nativeState: state, nativeDirect: true, nativePrepared: true })];
    });
    environment.register('getpos', Object.fromEntries(entries));
    const owner = {
        call,
        services: local,
        callback,
        exports: names,
        buffers,
        get context() {
            return context;
        },
        limitation: 'Original GETPOS shared private state and native cursor/callback/window transport connected. Actual selection/cancel needs source-C proof; missing PAGER/command owners fail explicitly.'
    };
    owners.set(environment, owner);
    return owner;
}
