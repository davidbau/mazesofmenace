import { recordNativeRngCaller } from './native/rng-output.js';
import {
    genders as sourceGenders
} from '../ported/role.js';
// Original EXPLODE policies, one native-shaped context on the shared game heap.
import abi from './explode-abi.json' with { type: 'json' };
import * as source from '../ported/explode.js';
import { createExplodeEnvironment } from './bindings/explode.js';
import { withCEnvironment } from '../c-runtime/context.js';
const cache = new WeakMap();
export function enableExplode(environment, layouts) {
    if (cache.has(environment)) return cache.get(environment);
    const {
        services,
        memory,
        ctypes,
        transport,
        functions
    } = environment, address = environment.address, L = {
        ...layouts.explode,
        ...abi.constants
    };
    for (const [k, v] of Object.entries(abi.layout))
        if (layouts.explode[k] !== v) throw new Error('Review EXPLODE ABI ' + k);
    const text = v => typeof v === 'string' ? services.literal(v) : address(v),
        resolve = n => environment.hasFunction(n) ? environment.resolve(n) : typeof services[n] ===
        'function' ? services[n] : environment.resolve(n);
    const typeOf = n => n === 'u' ? 'struct you' : n === 'flags' ? 'struct flag' : n === 'iflags' ?
        'struct instance_flags' : n === 'disp' ? 'struct display_hints' : n === 'objects' ?
        'struct objclass[NUM_OBJECTS]' : n === 'genders' ? `struct Gender[${sourceGenders.length}]` : n
        .startsWith('sv') ? 'struct instance_globals_saved_' + n.slice(2) : /^g[a-z]$/.test(n) ?
        'struct instance_globals_' + n.slice(1) : null;

    function locate(type, p, path) {
        for (const key of path.split('.')) {
            const e = ctypes.locate(type, p, key);
            p = e.at;
            type = e.field.ctype.replace(new RegExp('\\b' + key + '$'), '').trim();
        }
        return { at: p, type };
    }
    const global = p => {
        const [n, ...rest] = p.split('.');
        return rest.length ? locate(typeOf(n), environment.requireGlobal(n), rest.join('.')).at :
            environment.requireGlobal(n);
    };
    const read = (type, p, k) => {
        const f = ctypes.record(type).fields[k];
        return ctypes.getField(type, address(p), k, f.bits !== undefined ? 'unsigned int' : f.ctype
            .replace(new RegExp('\\b' + k + '$'), '').trim());
    };
    const write = (type, p, k, v) => {
        const f = ctypes.record(type).fields[k];
        return ctypes.setField(type, address(p), k, f.bits !== undefined ? 'unsigned int' : f.ctype
            .replace(new RegExp('\\b' + k + '$'), '').trim(), v);
    };
    const u = () => environment.requireGlobal('u'),
        prop = (n, k) => {
            const p = ctypes.locate('struct you', u(), 'uprops').at + L[n] * ctypes.size('struct prop');
            return read('struct prop', p, k);
        },
        has = n => prop(n, 'intrinsic') || prop(n, 'extrinsic'),
        pm = (p, k) => read('struct permonst', p, k),
        species = (p, n) => address(p) === environment.requireGlobal('mons') + L[n] * ctypes.size(
            'struct permonst');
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
    if (abi.expressions.sound !== '' || L.config_SOUND !== 0) throw new Error(
        'Review configured EXPLODE sound macro');
    const base = Object.create(null);
    base.isShapeshifter = p => !!(BigInt(pm(p,'mflags2')) & BigInt(layouts.mondata.M2_SHAPESHIFTER));
    base.explodingForm = mon => {
        const origin = read('struct monst',mon,'cham');
        if (origin < 0) return 0;
        const ptr = environment.requireGlobal('mons') + origin * ctypes.size('struct permonst');
        return base.isShapeshifter(ptr) ? mon.data : 0;
    };
    base.strstr = (p,needle) => services.strstr(address(p),text(needle));
    base.an = name => resolve('an')(text(name));
    base.moduleAttack = (target,kind) => environment.extensionModuleAttack?.(target,kind);
    for (const key of ['se_blast', 'se_chain_shatters', 'se_stone_breaking', 'se_stone_crumbling']) base[
        key] = undefined;
    for (const [n, prototype] of Object.entries(abi.dependencies)) {
        const m = prototype.match(/^(.*?)\((.*)\)$/);
        if (!m) throw new Error('Review EXPLODE prototype ' + n);
        const types = m[2] === 'void' || !m[2] ? [] : m[2].split(',').map(s => s.trim());
        base[n] = (...args) => scalar(m[1].trim(), resolve(n)(...types.map((t, i) => scalar(t, args[i]))));
    }
    Object.assign(base, {
        moduleKey: environment,
        rectState: undefined,
        trackState: undefined,
        heap: () => memory.HEAPU8,
        literal: services.literal,
        stackSave: transport.stackSave,
        stackRestore: transport.stackRestore,
        stackAlloc: transport.stackAlloc,
        alloc: n => environment.alloc('alloc', transport.uint(n)),
        global: i => {
            if (!abi.globals[i]) throw new Error('Unknown EXPLODE global ' + i);
            return global(abi.globals[i]);
        },
        heroFlag: i => {
            if (i <= 6) return Number(Boolean(has(['ANTIMAGIC', 'FIRE_RES', 'COLD_RES',
                'DISINT_RES', 'SHOCK_RES', 'POISON_RES', 'ACID_RES'
            ][i])));
            switch (i) {
                case 7:
                    return Number(Boolean(prop('HALLUC', 'intrinsic') && !has('HALLUC_RES')));
                case 8:
                    return Number(Boolean(has('DEAF') || ctypes.load('boolean', locate(
                        'struct you', u(), 'uroleplay.deaf').at)));
                case 9:
                    return Number(Boolean(prop('INVULNERABLE', 'intrinsic')));
                case 10:
                    return Number(read('struct you', u(), 'umonnum') !== read('struct you', u(),
                        'umonster'));
                case 11:
                    return ctypes.load('short', global('gu.urole.mnum'));
                case 12:
                    return read('struct you', u(), 'uswallow');
                case 13:
                    return read('struct you', u(), 'uundetected');
                case 14:
                    return Number(Boolean(has('HALF_PHDAM')));
                case 15:
                    return read('struct display_hints', environment.requireGlobal('disp'),
                    'botl');
                default:
                    throw new Error('Unknown EXPLODE hero ' + i);
            }
        },
        setBotl: v => write('struct display_hints', environment.requireGlobal('disp'), 'botl', v),
        objectBit: (p, i) => read('struct obj', p, ['oeroded', 'lamplit', 'how_lost'][i]),
        setObjectBit: (p, i, v) => write('struct obj', p, ['oeroded', 'lamplit', 'how_lost'][i], v),
        monsterBit: p => read('struct monst', p, 'mtrapped'),
        setMonsterBit: (p, i, v) => write('struct monst', p, 'mtrapped', v),
        trapType: p => read('struct trap', p, 'ttyp'),
        objectClassBit: (type, i) => read('struct objclass', environment.requireGlobal('objects') +
            type * L.objectClassSize, i ? 'oc_material' : 'oc_dir'),
        monsterMacro: (p, i) => {
            if (i < 6) return resolve('Resists_Elem')(address(p), L[['FIRE_RES', 'COLD_RES',
                'DISINT_RES', 'SHOCK_RES', 'POISON_RES', 'ACID_RES'
            ][i]]);
            if (i === 6) return Number(['PM_VAMPIRE', 'PM_VAMPIRE_LEADER', 'PM_VLAD_THE_IMPALER']
                .some(n => read('struct monst', p, 'cham') === L[n]));
            throw new Error('Unknown EXPLODE monster macro ' + i);
        },
        permonstMacro: (p, i) => {
            switch (i) {
                case 0:
                    return Number(Boolean((BigInt(pm(p, 'mflags2')) & 2n) || species(p,
                            'PM_MANES') || [L.S_GOLEM, L.S_VORTEX].includes(pm(p,
                        'mlet'))));
                case 1:
                    return Number(Boolean(BigInt(pm(p, 'mflags2')) & 256n));
                case 2:
                    return Number(Boolean(resolve('dmgtype_fromattack')(address(p), 26, 11)));
                case 3:
                    return Number(species(p, 'PM_PAPER_GOLEM') || species(p, 'PM_STRAW_GOLEM'));
                case 4:
                    return Number(pm(p, 'msize') >= 3);
                case 5:
                    return Number(Boolean(BigInt(pm(p, 'mflags1')) & 128n));
                default:
                    throw new Error('Unknown EXPLODE species macro ' + i);
            }
        },
        displayMacro: (i, a, b) => {
            if (i === 0) {
                const rows = address(ctypes.load('unsigned char **', global('gv.viz_array'))),
                    row = address(ctypes.load('unsigned char *', rows + b * 8));
                return Number(Boolean(memory.HEAPU8[row + a] & 2));
            }
            if (i === 1) return b - L.S_expl_tl + L[a === L.EXPL_FROSTY ?
                'GLYPH_EXPLODE_FROSTY_OFF' : a === L.EXPL_MAGICAL ?
                'GLYPH_EXPLODE_MAGICAL_OFF' : a === L.EXPL_WET ? 'GLYPH_EXPLODE_WET_OFF' :
                a === L.EXPL_MUDDY ? 'GLYPH_EXPLODE_MUDDY_OFF' : a === L.EXPL_NOXIOUS ?
                'GLYPH_EXPLODE_NOXIOUS_OFF' : 'GLYPH_EXPLODE_FIERY_OFF'];
            if (i !== 2) throw new Error('Unknown EXPLODE display macro ' + i);
            if (a === L.S_stone) return L.GLYPH_CMAP_STONE_OFF;
            if (a <= L.S_trwall) {
                const uz = global('u.uz'),
                    knox = global('svd.dungeon_topology.d_knox_level'),
                    atKnox = (read('d_level', knox, 'dlevel') || read('d_level', knox, 'dnum')) &&
                    resolve('on_level')(uz, knox);
                return a - L.S_vwall + L[resolve('In_mines')(uz) ? 'GLYPH_CMAP_MINES_OFF' :
                    resolve('In_hell')(uz) ? 'GLYPH_CMAP_GEH_OFF' : atKnox ?
                    'GLYPH_CMAP_KNOX_OFF' : read('d_level', uz, 'dnum') === ctypes.load('int',
                        global('svd.dungeon_topology.d_sokoban_dnum')) ?
                    'GLYPH_CMAP_SOKO_OFF' : 'GLYPH_CMAP_MAIN_OFF'];
            }
            if (a < L.S_altar) return a - L.S_ndoor + L.GLYPH_CMAP_A_OFF;
            if (a === L.S_altar) return L.GLYPH_ALTAR_OFF + L.altar_neutral;
            if (a < L.S_arrow_trap + L.TRAPNUM - 1) return a - L.S_grave + L.GLYPH_CMAP_B_OFF;
            if (a <= L.S_goodpos) return a - L.S_digbeam + L.GLYPH_CMAP_C_OFF;
            return L.MAX_GLYPH;
        },
        delay: () => resolve('nh_delay_output')(),
        pronoun: possessive => read('struct Gender', environment.requireGlobal('genders') + (read(
                'struct flag', environment.requireGlobal('flags'), 'female') ? 1 : 0) * ctypes
            .size('struct Gender'), possessive ? 'his' : 'him'),
        monstseesu_ad: a => resolve('monstseesu')(resolve('cvt_adtyp_to_mseenres')(transport.uchar(
            a))),
        monstunseesu_ad: a => resolve('monstunseesu')(resolve('cvt_adtyp_to_mseenres')(transport
            .uchar(a))),
        Strcpy: (out, value) => resolve('strcpy')(text(out), text(value)),
        strcmpi: (a, b) => resolve('strncmpi')(text(a), text(b), -1),
        Sprintf: (out, fmt, ...args) => {
            resolve('sprintf')(address(out), text(fmt), ...args.map(text));
            return address(out);
        },
        Snprintf: (out, size, fmt, a, b, c, line) => resolve('nh_snprintf')(text('explode'), transport
                .int(line), address(out), transport.ulong(size), text(fmt), text(a), text(b), text(c)
                ),
        impossible: (fmt, ...args) => resolve('impossible')(text(fmt), ...[0, 1, 2, 3].map(i =>
            transport.int(args[i] ?? 0))),
        You_hear: fmt => resolve('You_hear')(text(fmt), 0),
    });
    for (const name of ['pline', 'pline_The', 'You']) base[name] = (fmt, ...args) => resolve(name)(text(fmt),
        ...args.map(text));
    for (const name of ['rn2', 'rnd', 'd']) base[name] = (...args) => {
        const caller = args.pop(),
            line = args.pop();
        if (!['scatter', 'splatter_burning_oil', 'mon_explodes'].includes(caller)) throw new Error(
            'Unknown EXPLODE RNG caller');
        if (services.rng_log_enabled()) recordNativeRngCaller(services, 'explode.c', transport.int(line),
            caller);
        return resolve(name)(...args.map(transport.int));
    };
    const local = new Proxy(base, {
            get: (o, k) => {
                if (Object.hasOwn(o, k)) return o[k];
                if (typeof k === 'symbol') return undefined;
                throw new Error('Missing EXPLODE native transport ' + k);
            }
        }),
        context = createExplodeEnvironment(local, layouts.explode);

    function call(name, ...args) {
        return transport.scoped(() => {
            const m = abi.public[name].match(/^(.*?)\((.*)\)$/),
                types = m[2] ? m[2].split(',').map(s => s.trim()) : [];
            args = args.map((v, i) => scalar(types[i], v?.address ?? v));
            if (name === 'scatter') args[4] = context.object(args[4]);
            if (name === 'explode_oil') args[0] = context.object(args[0]);
            if (name === 'mon_explodes') {
                args[0] = context.monster(args[0]);
                args[1] = context.attack(args[1]);
            }
            return withCEnvironment(context, source[name], ...args) ?? 0;
        });
    }
    const exports = Object.keys(abi.public).filter(n => !environment.hasFunction(n));
    environment.register('explosions', Object.fromEntries(exports.map(n => [n, (...args) => call(n, ...
        args)])));
    const result = { call, context, services: local, exports };
    cache.set(environment, result);
    return result;
}
