import { MON_OFF_MAP_BITS } from '../ported/monster-terrain.js';
import { recordNativeRngCaller } from './native/rng-output.js';
import {
    genders as sourceGenders
} from '../ported/role.js';
// Canonical TELEPORT bridge, original policies and source-private state, shared native fields.
import abi from './teleport-abi.json' with { type: 'json' };
import * as source from '../ported/teleport.js';
import { createTeleportBridge } from './bindings/teleport.js';
export function enableTeleport(environment, layouts, creation) {
    const { services, memory, ctypes, transport, functions } = environment, address = environment.address, { views } = creation;
    for (const [k, v] of Object.entries(abi.layout))
        if (layouts.teleport[k] !== v) throw new Error('Review TELEPORT ABI ' + k);
    const L = {
            ...layouts.teleport,
            ...abi.constants
        },
        M = abi.meta,
        text = v => typeof v === 'string' ? services.literal(v) : address(v),
        resolve = n => environment.hasFunction(n) ? environment.resolve(n) : typeof services[n] ===
        'function' ? services[n] : environment.resolve(n);
    const rootType = n => n === 'u' ? 'struct you' : n === 'flags' ? 'struct flag' : n === 'iflags' ?
        'struct instance_flags' : n === 'disp' ? 'struct display_hints' : n === 'cg' ?
        'struct const_globals' : n === 'c_common_strings' ? 'struct c_common_strings' : n ===
        'nul_glyphinfo' ? 'struct glyphinfo' : n === 'a11y' ? 'struct accessibility_data' : n === 'genders' ?
        `struct Gender[${sourceGenders.length}]` : n === 'WIN_MESSAGE' ? 'int' : ['uball', 'uchain', 'uarmf']
        .includes(n) ? 'struct obj *' : n.startsWith('sv') ? 'struct instance_globals_saved_' + n.slice(2) :
        /^g[a-z]$/.test(n) ? 'struct instance_globals_' + n.slice(1) : (() => {
            throw new Error('Unknown TELEPORT root ' + n);
        })();
    const plain = s => s.replace(/[()\s]/g, ''),
        tokens = s => plain(s).match(/[A-Za-z_]\w*|\[[^\]]+\]/g),
        fieldType = (f, k) => f.ctype.replace(new RegExp('\\b' + k + '$'), '').trim();

    // Offsets inside a C type are fixed, so each path is measured once.
    const plans = new Map();

    function measure(type, path) {
        let offset = 0, bitfield;
        for (const token of tokens(path)) {
            if (token.startsWith('[')) {
                const value = token.slice(1, -1),
                    i = /^\d+$/.test(value) ? Number(value) : L[value];
                if (!Number.isInteger(i)) throw new Error('Unknown TELEPORT array index ' + value);
                const m = ctypes.canonical(type).match(/^(.*?)\[(\d+)\](.*)$/);
                if (!m || i < 0 || i >= Number(m[2])) throw new Error('TELEPORT array bounds ' + path);
                type = m[1] + m[3];
                offset += i * ctypes.size(type);
                bitfield = undefined;
            } else {
                const { field } = ctypes.locate(type, 0, token);
                bitfield = field.bits === undefined ? undefined : { type, offset, key: token };
                offset += field.offset;
                type = fieldType(field, token);
            }
        }
        return { offset, type, bitfield };
    }

    function locate(type, p, path) {
        const key = type + ' ' + path;
        let plan = plans.get(key);
        if (!plan) plans.set(key, plan = measure(type, path));
        return place(plan, p);
    }
    const place = ({ offset, type, bitfield }, p) => ({ at: p + offset, type, bitfield, base: p });
    const roots = new Map();
    const globalPath = path => {
        let root = roots.get(path);
        if (!root) {
            const name = tokens(path)[0];
            roots.set(path, root = { name, type: rootType(name), rest: plain(path).slice(name.length) });
        }
        const p = environment.requireGlobal(root.name);
        return root.rest ? locate(root.type, p, root.rest) : { at: p, type: root.type };
    };
    const load = ({ at, type, bitfield, base }) => bitfield
        ? ctypes.getField(bitfield.type, base + bitfield.offset, bitfield.key, 'unsigned int') : ctypes.load(type, at);
    const store = ({ at, type, bitfield, base }, value) => bitfield
        ? ctypes.setField(bitfield.type, base + bitfield.offset, bitfield.key, 'unsigned int', value) : ctypes.store(type, at, value);
    const field = (type, p, key) => load(locate(type, address(p), key)),
        full = (type, p) => views.record(type, address(p));
    const u = () => full('struct you', environment.requireGlobal('u')),
        gy = () => full('struct instance_globals_y', environment.requireGlobal('gy')),
        svd = () => full('struct instance_globals_saved_d', environment.requireGlobal('svd'));
    const property = n => u().uprops[L[n]],
        has = n => {
            const p = property(n);
            return p.intrinsic || p.extrinsic;
        },
        pmflag = (p, f, mask) => BigInt(field('struct permonst', p, f)) & BigInt(mask),
        same = (a, b) => address(a) === address(b);
    const helpers = {
        ACURR: n => resolve('acurr')(n),
        DEADMONSTER: p => Number(field('struct monst', p, 'mhp') < 1),
        IS_ALTAR: n => Number(n === L.ALTAR),
        In_endgame: p => Number(field('d_level', p, 'dnum') === svd().dungeon_topology.d_astral_level
            .dnum),
        In_sokoban: p => Number(field('d_level', p, 'dnum') === svd().dungeon_topology.d_sokoban_dnum),
        In_tutorial: p => Number(field('d_level', p, 'dnum') === svd().dungeon_topology.d_tutorial_dnum),
        Is_stronghold: p => levelCheck(p, 'stronghold'),
        Is_waterlevel: p => levelCheck(p, 'water'),
        MON_AT: (x, y) => Number(Boolean(full('struct instance_globals_saved_l', environment
            .requireGlobal('svl')).level.monsters[x][y])),
        Role_if: n => Number(full('struct instance_globals_u', environment.requireGlobal('gu')).urole
            .mnum === n),
        Strcat: (a, b) => services.strcat(a, b),
        Strcpy: (a, b) => services.strcpy(a, b),
        ZAP_POS: n => Number(n >= L.POOL),
        canspotmon: p => Number(Boolean(resolve('canseemon')(p) || resolve('sensemon')(p))),
        carried: p => Number(field('struct obj', p, 'where') === 3),
        couldsee: (x, y) => {
            const at = globalPath('gv.viz_array').at,
                rows = address(ctypes.load('unsigned char **', at)),
                row = address(ctypes.load('unsigned char *', rows + y * 8));
            return Number(Boolean(memory.readBytes(row + x, 1)[0] & 1));
        },
        distu: (x, y) => resolve('dist2')(x, y, u().ux, u().uy),
        dunlev_reached: p => svd().dungeons[field('d_level', p, 'dnum')].dunlev_ureached,
        engulfing_u: p => Number(Boolean(u().uswallow && same(u().ustuck, p))),
        is_hole: n => Number(n === L.HOLE || n === L.TRAPDOOR),
        is_pit: n => Number(n === L.PIT || n === L.SPIKED_PIT),
        is_rider: p => Number([L.PM_DEATH, L.PM_FAMINE, L.PM_PESTILENCE].some(i => address(p) ===
            environment.requireGlobal('mons') + i * L.permonstSize)),
        is_silent: p => Number(field('struct permonst', p, 'msound') === L.MS_SILENT),
        is_xport: n => Number(n >= L.TELEP_TRAP && n <= L.MAGIC_PORTAL),
        likes_lava: p => Number([L.PM_FIRE_ELEMENTAL, L.PM_SALAMANDER].some(i => address(p) ===
            environment.requireGlobal('mons') + i * L.permonstSize)),
        m_next2u: p => Number(helpers.distu(field('struct monst', p, 'mx'), field('struct monst', p,
            'my')) <= 2),
        mon_offmap: p => Number((BigInt(field('struct monst', p, 'mstate')) & MON_OFF_MAP_BITS) !== 0n),
        u_at: (x, y) => Number(x === u().ux && y === u().uy),
        uhis: () => field('struct Gender', environment.requireGlobal('genders') + (full('struct flag',
                environment.requireGlobal('flags')).female ? 1 : 0) * ctypes.size('struct Gender'),
            'his'),
        within_bounded_area: (x, y, lx, ly, hx, hy) => Number(x >= lx && x <= hx && y >= ly && y <= hy),
        y_n: q => resolve('yn_function')(q, environment.requireGlobal('ynchars'), 110, 1),
        ynq: q => resolve('yn_function')(q, environment.requireGlobal('ynqchars'), 113, 1),
    };

    function levelCheck(p, name) {
        const lev = svd().dungeon_topology['d_' + name + '_level'];
        return Number(Boolean((lev.dnum || lev.dlevel) && resolve('on_level')(address(p), address(lev))));
    }
    // Configured native mondata.h flag helpers; masks and fields come from expanded C.
    for (const name of ['amorphous', 'can_teleport', 'control_teleport', 'haseyes', 'is_covetous', 'is_dlord',
            'is_dprince', 'is_swimmer', 'passes_walls', 'throws_rocks', 'unique_corpstat'
        ]) {
        const expr = abi.headerHelpers[name].expanded,
            matches = [...expr.matchAll(/->(mflags[123]|geno)\s*&\s*(0x[0-9a-f]+|\d+)L?/gi)];
        if (!matches.length) throw new Error('Review TELEPORT header mask ' + name);
        helpers[name] = p => {
            const values = matches.map(m => pmflag(p, m[1], m[2]));
            return name === 'is_covetous' ? Number(values[0]) : Number(name === 'haseyes' ? !values[0] :
                values.every(Boolean));
        };
    }
    const hero = {
        Amphibious: () => has('MAGICAL_BREATHING') || pmflag(gy().youmonst.data, 'mflags1', '0x200'),
        Antimagic: () => has('ANTIMAGIC'),
        Blind: () => has('BLINDED') && !property('BLINDED').blocked,
        Blinded: () => property('BLINDED').intrinsic && !property('BLINDED').blocked,
        Confusion: () => property('CONFUSION').intrinsic,
        Fire_resistance: () => has('FIRE_RES'),
        Flying: () => (has('FLYING') || (u().usteed && pmflag(u().usteed.data, 'mflags1', 1))) && !
            property('FLYING').blocked,
        Hallucination: () => property('HALLUC').intrinsic && !has('HALLUC_RES'),
        Inhell: () => resolve('In_hell')(address(u().uz)),
        Levitation: () => has('LEVITATION') && !property('LEVITATION').blocked,
        Passes_walls: () => has('PASSES_WALLS'),
        Punished: () => ctypes.load('struct obj *', environment.requireGlobal('uball')) !== 0n,
        Stunned: () => property('STUNNED').intrinsic,
        Swimming: () => has('SWIMMING') || (u().usteed && pmflag(u().usteed.data, 'mflags1', 2)),
        Teleport_control: () => has('TELEPORT_CONTROL'),
        Teleportation: () => has('TELEPORT'),
        Upolyd: () => u().umonnum !== u().umonster,
        Wwalking: () => has('WWALKING') && !helpers.Is_waterlevel(address(u().uz)),
        wizard: () => full('struct flag', environment.requireGlobal('flags')).debug
    };
    const split = s => {
        let depth = 0,
            at = 0,
            out = [];
        for (let i = 0; i < s.length; i++) {
            if (s[i] === '(') depth++;
            if (s[i] === ')') depth--;
            if (s[i] === ',' && !depth) {
                out.push(s.slice(at, i));
                at = i + 1;
            }
        }
        out.push(s.slice(at));
        return out.map(v => v.trim()).filter(v => v && v !== 'void');
    };
    const converter = t => {
        t = ctypes.abiType(t);
        if (t === 'void') return () => undefined;
        if (t.includes('*')) return text;
        if (t === 'char' || t === 'signed char') return transport.char;
        if (t === 'unsigned char') return transport.uchar;
        if (t === 'short') return transport.short;
        if (t === 'unsigned short') return transport.ushort;
        if (t === 'unsigned int') return transport.uint;
        if (ctypes.size(t) === 8) return t.startsWith('unsigned') ? transport.ulong : transport.long;
        return transport.int;
    };
    const base = Object.create(null);
    for (const name of new Set([...M.globalfields, ...Object.keys(M.addresses)].map(p => p.split('.')[0])))
        base[name] = undefined;
    const window = (name, sig, ...args) => {
        const entry = ctypes.locate('struct window_procs', environment.requireGlobal('windowprocs'),
        name);
        return functions.indirect(memory.view.getBigUint64(entry.at, true), sig, ...args);
    };
    Object.assign(helpers, {
        create_nhwindow: n => window('win_create_nhwindow', 'ii', n),
        destroy_nhwindow: n => window('win_destroy_nhwindow', 'vi', n),
        display_nhwindow: (n, block) => window('win_display_nhwindow', 'vii', n, block),
        start_menu: (n, flags) => window('win_start_menu', 'vij', n, flags),
        end_menu: (n, p) => window('win_end_menu', 'vip', n, p)
    });
    for (const [name, row] of Object.entries(M.dependencies)) {
        const types = row.args.map(t => converter(t.desugaredQualType ?? t.qualType)), convertResult = converter(row.ret);
        base[name] = (...args) => {
            if (args.length !== types.length) throw new Error('TELEPORT foreign arity ' + name);
            const values = args.map((v, i) => types[i](v)),
                result = helpers[name] ? helpers[name](...values) : resolve(name)(...values);
            return convertResult(result);
        };
    }
    const recordPlans = abi.recordPaths.map(() => []);
    const recordField = (k, i) => recordPlans[k]?.[i] ?? (() => {
        const row = abi.recordPaths[k];
        if (!row?.fields[i]) throw new Error('Unknown TELEPORT record field');
        return recordPlans[k][i] = measure(row.type, row.fields[i]);
    })();
    let bridge;
    const local = new Proxy(base, {
        get: (o, k, r) => {
            if (Reflect.has(o, k)) return Reflect.get(o, k, r);
            if (typeof k === 'symbol') return undefined;
            throw new Error('Missing TELEPORT native transport ' + k);
        }
    });
    Object.assign(base, {
        moduleKey: environment,
        findWizardLevel(buf) {
            const exact = resolve('find_level')(buf);
            if (exact) return full('struct s_level',exact).dlevel;
            const role = full('struct instance_globals_u',environment.requireGlobal('gu')).urole;
            return transport.scoped(() => {
                const name = transport.stackAlloc(layouts.lock.QBUFSZ);
                services.vsnprintf(name,BigInt(layouts.lock.QBUFSZ),services.literal('%s-%s'),[role.filecode,buf]);
                const quest = resolve('find_level')(name);
                return quest && full('struct s_level',quest).dlevel;
            });
        },
        rectState: undefined,
        trackState: undefined,
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        stackAlloc: transport.stackAlloc,
        recordGet: (k, i, p) => load(place(recordField(k, i), address(p))),
        recordSet: (k, i, p, v) => store(place(recordField(k, i), address(p)), v),
        get: i => {
            if (!abi.globalPaths[i]) throw new Error('Unknown TELEPORT scalar ' + i);
            return load(globalPath(abi.globalPaths[i]));
        },
        set: (i, v) => {
            if (!abi.globalPaths[i]) throw new Error('Unknown TELEPORT scalar ' + i);
            return store(globalPath(abi.globalPaths[i]), v);
        },
        address: i => {
            const row = abi.addresses[i];
            if (!row) throw new Error('Unknown TELEPORT address ' + i);
            const entry = globalPath(row.path);
            return row.address ? entry.at : address(load(entry));
        },
        hero: i => {
            const n = M.hero[i];
            if (!n || !hero[n]) throw new Error('Unknown TELEPORT header ' + i);
            return Number(Boolean(hero[n]()));
        },
        array: (k, x, y) => k === 0 ? environment.requireGlobal('mons') + x * L.permonstSize : k ===
            1 ? environment.requireGlobal('objects') + x * L.objectClassSize : k === 2 ? globalPath(
                'svd.dungeons[' + x + ']').at : k === 3 ? globalPath('svl.level.locations[' + x +
                '][' + y + ']').at : (() => {
                throw new Error('Unknown TELEPORT array ' + k);
            })(),
        pmname: (p, i) => address(ctypes.load('const char *', ctypes.locate('struct permonst',
            address(p), 'pmnames').at + i * 8)),
        m_at: (x, y) => address(full('struct instance_globals_saved_l', environment.requireGlobal(
            'svl')).level.monsters[x][y]),
        ESHK: p => address(full('struct monst', p).mextra.eshk),
        EPRI: p => address(full('struct monst', p).mextra.epri),
        copy: (to, from, n) => memory.memmove(address(to), address(from), Number(n)),
        remove_monster: (x, y) => ctypes.store('struct monst *', globalPath('svl.level.monsters[' +
            transport.short(x) + '][' + transport.short(y) + ']').at, 0n),
        callFilter: (fn, x, y) => typeof fn === 'function' ? fn(transport.short(x), transport.short(
            y)) : functions.indirect(fn, 'iii', transport.short(x), transport.short(y)),
        blocker: () => environment.functionPointer('teleport::m_blocks_teleporting', 'ip', p => call(
            'm_blocks_teleporting', p)),
        rngCaller: (line, fn) => {
            if (services.rng_log_enabled()) recordNativeRngCaller(services, 'teleport.c',
                transport.int(line), fn);
        },
        drawRn2: n => resolve('rn2')(n),
        drawRnd: n => resolve('rnd')(n),
        drawRnl: n => resolve('rnl')(n),
        Sprintf: (out, fmt, a = 0, b = 0) => resolve('sprintf')(address(out), text(fmt), text(a),
            text(b)),
        impossibleInt: (fmt, n) => resolve('impossible')(text(fmt), transport.int(n)),
        You1: s => resolve('You')(text('%s'), text(s)),
        pline_mon: (p, fmt, a = 0, b = 0) => resolve('pline_mon')(address(p), text(fmt), text(a),
            text(b)),
        debugEnabled: () => resolve('debugcore')(text('teleport.c'), 1),
        debugpline0: s => resolve('pline')(text('%s'), text(s)),
        debugInts: (fmt, ...args) => resolve('pline')(text(fmt), ...args.map(transport.int)),
        debugFail: (fmt, a, b, c, d) => resolve('pline')(text(fmt), text(a), transport.int(b),
            transport.int(c), transport.ulong(d)),
        makeknown: n => resolve('discover_object')(transport.int(n), 1, 1, 1),
        notice_mon_off: () => {
            const at = ctypes.locate('struct accessibility_data', environment.requireGlobal(
                'a11y'), 'mon_notices_blocked').at;
            ctypes.store('int', at, ctypes.load('int', at) + 1);
        },
        notice_mon_on: () => {
            const at = ctypes.locate('struct accessibility_data', environment.requireGlobal(
                    'a11y'), 'mon_notices_blocked').at,
                n = ctypes.load('int', at) - 1;
            ctypes.store('int', at, n);
            if (n < 0) {
                resolve('impossible')(text('mon_notices_blocked<0'));
                ctypes.store('int', at, 0);
            }
        },
        SetVoice: (...args) => {
            if (abi.setVoiceExpansion === '') return;
            if (!abi.setVoiceExpansion.includes('set_voice(')) throw new Error(
                'Review TELEPORT configured SetVoice header');
            return resolve('set_voice')(...args.map((v, i) => i ? transport.int(v) : address(v)));
        },
    });
    for (const n of ['pline', 'You', 'You_cant', 'You_feel', 'Your', 'verbalize', 'impossible']) base[n] = (
        fmt, ...args) => resolve(n)(text(fmt), ...args.map(text));
    bridge = createTeleportBridge(layouts.teleport);

    function call(n, ...args) {
        return transport.scoped(() => bridge(local, n, ...args.map(v => typeof v === 'string' ? services
            .literal(v) : v?.address ?? v)));
    }
    const inherited = [];
    if (environment.hasFunction('noteleport_level')) {
        const entry = environment.start('monster-teleport-eligibility');
        if (entry.namespace.noteleport_level !== source.noteleport_level) throw new Error(
            'Unexpected earlier TELEPORT eligibility owner');
        entry.namespace.noteleport_level = (...args) => call('noteleport_level', ...args);
        inherited.push('noteleport_level');
    }
    const names = [...Object.keys(abi.public), 'goodpos_onscary', 'enexto_core'].filter(n => !environment
        .hasFunction(n));
    environment.register('world-position', Object.fromEntries(names.map(n => [n, (...args) => call(n, ...
        args)])), local);
    return {
        call,
        services: local,
        exports: names,
        inherited,
        limitation: 'One original TELEPORT bridge/state and source-bound header/global transport. Core monster relocation/position/level transitions require C acceptance; optional teleport menus/traps/hero combinations remain separate.'
    };
}
