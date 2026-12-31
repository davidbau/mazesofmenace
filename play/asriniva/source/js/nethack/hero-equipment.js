import { recordNativeRngCaller } from './native/rng-output.js';
import { nativeWornFor } from './native/worn-graph.js';
import { compileNativeFieldPlans } from './native/address-fields.js';
import { createEquipmentServices } from './native/equipment-services.js';
import { nativeStateFor } from './native/state-bridge.js';
import { createNativeRecordViews } from './native/record-views.js';
// Shared storage transport for unchanged WEAPON, WORN, WIELD and DO_WEAR.
import abi from './equipment-abi.json' with { type: 'json' };
import armorAbi from './armor-abi.json' with { type: 'json' };
import publicFunctions from './public-functions.json' with { type: 'json' };
import * as weapon from '../ported/weapon.js';
import { callWeapon } from './bindings/weapon.js';
import * as worn from '../ported/worn.js';
import * as wield from '../ported/wield.js';
import { createWieldEnvironment } from './bindings/wield.js';
import { withCEnvironment } from '../c-runtime/context.js';
import * as armor from '../ported/do_wear.js';
import { callDoWear } from './bindings/do_wear.js';
import { attachEquipmentFormatting } from './equipment-format.js';
const armorScalar = d => d.t ? {
    i8: 'signed char',
    u8: 'unsigned char',
    i16: 'short',
    u16: 'unsigned short',
    i32: 'int',
    u32: 'unsigned int',
    i64: 'long',
    u64: 'unsigned long'
} [d.t] : 'void *';
const armorNativeSchema = {
    schema: Object.fromEntries(Object.entries(armorAbi.schemas).map(([name, row]) => [name, {
        ctype: row.ctype,
        fields: row.fields.map(f => ({
            name: f.name,
            canonical: f.d.s || f.d.a ? f.ctype : armorScalar(f.d),
            bit: f.bit
        }))
    }]))
};
export function createArmorFieldPlans(environment) {
    return compileNativeFieldPlans(environment, armorNativeSchema);
}
export function enableHeroEquipment(environment, layouts, hero) {
    const { services, ctypes, memory, transport } = environment, address = environment.address;
    const forward = () => createEquipmentServices(environment);
    const bit = (type, p, key) => ctypes.getField(type, address(p), key, 'unsigned int');
    const setBit = (type, p, key, v) => ctypes.setField(type, address(p), key, 'unsigned int', v);
    const locals = {};
    for (const name of ['weapon', 'wield']) {
        const local = forward();
        locals[name] = local;
        for (const key of abi[name].globals) Object.defineProperty(local, key, {
            value: undefined,
            writable: true,
            configurable: true
        });
        Object.assign(local, {
            moduleKey: environment,
            heap: () => memory.HEAPU8,
            literal: services.literal,
            global: i => environment.requireGlobal(abi[name].globals[i]),
            equipmentCell: i => environment.requireGlobal(abi[name].equipment[i]),
        });
    }
    const nativeOwner = nativeStateFor(environment);
    const views =
    createNativeRecordViews(environment);
    const weaponCells = ['uleft', 'uright', 'uwep', 'uswapwep'].map(environment.requireGlobal);
    const W = layouts.weapon,
        ws = locals.weapon,
        arw = environment.allocateGlobal('weapon.arwep', W.arwSize * weapon.arwep.length),
        kebab = environment.allocateGlobal('weapon.kebabable', weapon.kebabable.length);
    ws.nativeOwner = nativeOwner;
    ws.nativeWeaponTypes = ctypes;
    Object.defineProperty(ws, 'nativeContext', {
        get: () => callWeapon(ws, W, 'environment')
    });
    ws.y_n = prompt => transport.char(environment.resolve('yn_function')(typeof prompt === 'string' ? services
        .literal(prompt) : address(prompt), environment.requireGlobal('ynchars'), 110, 1));
    Object.assign(ws, {
        storage: i => [arw, kebab][i],
        storageCount: i => [weapon.arwep.length, weapon.kebabable.length][i],
        equipment: i => nativeOwner.nativeArena.pointer(weaponCells[i]),
        hands: () => environment.requireGlobal('hands_obj'),
        distant_name: obj => environment.resolve('distant_name')(address(obj),
            environment.functionPointer('doname', 'pp')),
        nulGlyphInfo: () => environment.requireGlobal('nul_glyphinfo'),
        objectBit: (p, i) => bit('struct obj', p, ['globby', 'blessed', 'lamplit', 'dknown', 'cursed',
            'bknown', 'oeroded', 'oeroded2'
        ][i]),
        setObjectBit: (p, i, v) => setBit('struct obj', p, ['globby', 'blessed', 'lamplit', 'dknown',
            'cursed', 'bknown', 'oeroded', 'oeroded2'
        ][i], v),
        classBit: (p, i) => bit('struct objclass', p, ['oc_material', 'oc_big'][i]),
        tethered: p => bit('struct throw_and_return_weapon', p, 'tethered'),
        setTethered: (p, v) => setBit('struct throw_and_return_weapon', p, 'tethered', v),
    });
    // Original WEAPON window macros dispatch through the same live windowprocs.
    // Keep the namespace/callback identities; only native argument carriers change.
    const weaponWindow = (name, ...args) => {
        const row = abi.weapon.windows[name];
        if (!row || ctypes.record('struct window_procs').fields[row.field]?.ctype !== row.nativeType)
            throw Error('Review WEAPON native window ' + name);
        if (environment.nativeWindowCallbacks) return environment.nativeWindowCallbacks.invoke(row.field,
            row.signature, ...args);
        return environment.functions.indirect(ctypes.getField('struct window_procs', environment
            .requireGlobal('windowprocs'), row.field, 'void *'), row.signature, ...args);
    };
    Object.assign(ws, {
        create_nhwindow: type => weaponWindow('create_nhwindow', transport.int(type)),
        start_menu: (win, flags) => weaponWindow('start_menu', transport.int(win), transport.ulong(
            flags)),
        end_menu: (win, prompt) => weaponWindow('end_menu', transport.int(win), typeof prompt ===
            'string' ? services.literal(prompt) : address(prompt)),
        destroy_nhwindow: win => weaponWindow('destroy_nhwindow', transport.int(win)),
    });
    for (const kind of ['rn2', 'rnd']) ws[kind] = (n, line, caller) => {
        if (services.rng_log_enabled()) recordNativeRngCaller(services, 'weapon.c', line, caller);
        return services[kind](n);
    };
    ws.d = (dice, n, line, caller) => {
        if (services.rng_log_enabled()) recordNativeRngCaller(services, 'weapon.c', line, caller);
        return services.d(dice, n);
    };
    const wd = locals.wield;
    // Native hack.h ynq: yn_function(query, ynqchars, 'q', TRUE).
    wd.ynq = prompt => environment.resolve('yn_function')(typeof prompt === 'string' ? services.literal(
        prompt) : address(prompt), environment.requireGlobal('ynqchars'), 113, 1);
    wd.commonString = index => address(ctypes.getField('struct c_color_names', environment.requireGlobal(
            'c_color_names'), transport.int(index) === 0 ? 'c_black' : transport.int(index) === 1 ?
        'c_blue' : 'c_amber', 'const char *'));
    for (const [local, fields] of [
            [wd, ['cursed', 'bknown', 'lamplit', 'unpaid', 'oerodeproof', 'known']]
        ]) Object.assign(local, {
        objectBit: (p, i) => bit('struct obj', p, fields[i]),
        setObjectBit: (p, i, v) => setBit('struct obj', p, fields[i], v)
    });
    wd.classBit = p => bit('struct objclass', p, 'oc_big');
    wd.heroBit = () => bit('struct you', environment.requireGlobal('u'), 'uhandedness');
    wd.hands = ws.hands;
    const logged = (file, kind) => (n, line, caller) => {
        if (services.rng_log_enabled()) recordNativeRngCaller(services, file, line, caller);
        return services[kind](transport.int(n));
    };
    for (const kind of ['rn2', 'rnd']) wd[kind] = logged('wield.c', kind);
    const owned = (namespace) => Object.fromEntries(Object.entries(namespace).filter(([name, fn]) =>
        typeof fn === 'function' && Object.hasOwn(publicFunctions.functions, name) && !environment
        .hasFunction(name)));
    const weaponEntries = Object.fromEntries(Object.keys(owned(weapon)).map(name => {
        const fn = (...args) => callWeapon(ws, W, name, ...args);
        fn.nativeState = nativeOwner;
        fn.nativeDirect = true;
        fn.nativePrepared = true;
        nativeOwner.functions.set(name, fn);
        return [name, fn];
    }));
    environment.register('hero-weapons', weaponEntries, ws);
    const wornGraph = nativeWornFor(environment, layouts),
        wornEnv = wornGraph.context,
        wieldEnv = createWieldEnvironment(wd, layouts.wield, wield);
    wieldEnv.shopkeeperSpeaks = mon => {
        const u = views.record('struct you', environment.requireGlobal('u')), deaf = u.uprops[layouts.sounds.DEAF];
        return !(deaf.intrinsic || deaf.extrinsic || u.uroleplay.deaf)
            && views.record('struct monst', address(mon)).data.msound > layouts.sounds.MS_ANIMAL;
    };
    wieldEnv.mhis = wornEnv.mhis;
    // The unchanged wield bridge indexes its two private getobj filters in this order.
    // Re-enter this same context when INVENT calls the native-shaped selector token.
    wd.callbackPointer = index => {
        const name = ['ready_ok', 'wield_ok'][transport.int(index)];
        if (!name) throw new Error('Unknown WIELD callback ' + index);
        return environment.functionPointer('wield::' + name, 'ip', value => transport.scoped(() =>
            withCEnvironment(wieldEnv, () => transport.int(wield[name](wieldEnv.object(address(
                value)))))));
    };
    const getobj = (prompt, selector, flags) => environment.resolve('getobj')(typeof prompt === 'string' ?
        services.literal(prompt) : address(prompt), address(selector), transport.int(flags));
    wd.getobj = getobj;
    const signatures = new Map();

    function signature(name) {
        if (!signatures.has(name)) {
            const match = publicFunctions.functions[name].match(/^(.*?)\((.*)\)$/);
            if (!match) throw new Error('Unknown equipment prototype ' + name);
            signatures.set(name, {
                result: match[1].trim(),
                parameters: match[2].split(',').map(t => t.trim()).filter(t => t && t !== 'void')
            });
        }
        return signatures.get(name);
    }

    function boundaryValue(type, value) {
        const canonical = ctypes.abiType(type);
        if (canonical === 'void') return undefined;
        if (canonical.includes('*')) return typeof value === 'string' ? services.literal(value) : address(
            value);
        return canonical === 'long' ? transport.long(value) : canonical === 'unsigned long' ? transport.ulong(
                value) : canonical === 'signed char' || canonical === 'char' ? transport.char(value) :
            canonical === 'unsigned char' ? transport.uchar(value) : canonical === 'unsigned int' ? transport
            .uint(value) : transport.int(value);
    }

    function registerTyped(owner, namespace, context) {
        const wrappers = Object.fromEntries(Object.entries(owned(namespace)).map(([name, body]) => [name, (...
            args) => boundaryValue(signature(name).result, body(...args))]));
        environment.register(owner, wrappers, context, {
            prepareArgs: (name, args) => args.map((v, i) => {
                const type = signature(name).parameters[i],
                    wrap = {
                        'struct obj *': 'object',
                        'struct monst *': 'monster',
                        'struct permonst *': 'permonst',
                        'Loot *': 'loot'
                    } [type?.replace(/^const /, '')];
                if (wrap) return context[wrap](v);
                return boundaryValue(type, v);
            })
        });
    }
    environment.register('hero-worn', Object.fromEntries(Object.keys(owned(worn)).map(name => [name, wornGraph
        .functions[name]
    ])), wornEnv);
    registerTyped('hero-wield', wield, wieldEnv);
    const local = forward(),
        schemas = Object.keys(armorAbi.schemas),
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
    const field = (k, i) => {
        const row = armorAbi.schemas[schemas[k]],
            f = row?.fields[i];
        if (!f) throw new Error('Unknown DO_WEAR field');
        return { type: row.ctype, f };
    };
    const width = d => d.t ? Number(d.t.slice(1)) / 8 : d.p !== undefined || d.q || d.f ? 8 : d.s ? layouts
        .do_wear[d.s + 'Size'] : d.a.reduce((a, b) => a * b, 1) * width(d.e);
    Object.assign(local, {
        nativeOwner,
        nativeFieldPlans: createArmorFieldPlans(environment),
        moduleKey: environment,
        heap: () => memory.HEAPU8,
        getobj,
        unmul: message => environment.resolve('unmul')(typeof message === 'string' ? services.literal(
            message) : address(message)),
        buffer: () => offdelaybuf,
        callbackPointer: i => {
            const name = armorAbi.callbacks[i],
                prototype = armorAbi.callbackTypes[name];
            if (!prototype) throw new Error('Unknown DO_WEAR callback ' + i);
            const match = prototype.match(/^(.*?)\((.*)\)$/),
                types = [match[1], ...match[2].split(',').filter(t => t.trim() && t.trim() !==
                    'void')],
                signature = types.map(t => {
                    t = ctypes.canonical(t.trim());
                    return t === 'void' ? 'v' : t.includes('*') ? 'p' : t.includes('long') ?
                        'j' : 'i';
                }).join(''),
                privateName = typeof armor[name] === 'function' && !Object.hasOwn(publicFunctions
                    .functions, name);
            return environment.functionPointer(privateName ? 'do_wear::' + name : name, signature,
                privateName ? (...args) => callDoWear(local, layouts.do_wear, name, ...args) :
                undefined);
        },
        rng: (kind, n, fn, line) => {
            if (services.rng_log_enabled()) recordNativeRngCaller(services, 'do_wear.c', line,
                typeof fn === 'string' ? services.literal(fn) : address(fn));
            return services[kind ? 'rnd' : 'rn2'](transport.int(n));
        },
        global: i => environment.requireGlobal(armorAbi.globals[i].name),
        read: (k, p, i) => {
            const { type, f } = field(k, i);
            return f.d.a || f.d.s ? BigInt(ctypes.locate(type, address(p), f.name).at) : ctypes
                .getField(type, address(p), f.name, scalar(f.d));
        },
        write: (k, p, i, v) => {
            const { type, f } = field(k, i);
            if (f.d.a || f.d.s) return memory.memmove(ctypes.locate(type, address(p), f.name).at,
                address(v), width(f.d));
            return ctypes.setField(type, address(p), f.name, scalar(f.d), v);
        },
        address: (k, p, i) => {
            const { type, f } = field(k, i);
            return ctypes.locate(type, address(p), f.name).at;
        },
    });
    const offdelaybuf = environment.allocateGlobal('do_wear.armoroff.offdelaybuf', armorAbi.bufferBytes);
    const armorEntries = Object.fromEntries(Object.keys(owned(armor)).map(name => {
        const fn = (...args) => callDoWear(local, layouts.do_wear, name, ...args);
        fn.nativeState = nativeOwner;
        fn.nativeDirect = true;
        fn.nativePrepared = true;
        nativeOwner.functions.set(name, fn);
        return [name, fn];
    }));
    environment.register('hero-armor', armorEntries, local);
    attachEquipmentFormatting(environment, { weapon: ws, wield: wd, armor: local }, layouts);
    hero.enableSkills();
    return {
        weapon: ws,
        worn: wornEnv,
        wield: wieldEnv,
        armor: local,
        limitation: 'Shared equipment/skills transport connected; startup and later gear lifecycle require original-C verification.'
    };
}
