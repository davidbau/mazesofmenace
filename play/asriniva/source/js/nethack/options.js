import { createNativeMessageFilter } from './native/message-filter.js';
import { nativeStateFor } from './native/state-bridge.js';
import { createNativeRecordViews } from './native/record-views.js';
import { optionLines, readCrashOptions, readMapOptionState, readWizardOptions } from './livesnap-options.js';
// Unchanged OPTIONS adapter owns its initializer tables and option policies.
import abi from './options-abi.json' with { type: 'json' };
import records from './records.json' with { type: 'json' };
import publicFunctions from './public-functions.json' with { type: 'json' };
import { createCTypes } from './c-types.js';
import * as options from '../ported/options.js';
import { callOptions } from './bindings/options.js';
let typeMetadata;
export function enableOptions(environment, layouts) {
    const { services, memory } = environment, S = abi.schema;
    // Insert the contest option at its position in optlist.h, retaining the
    // original layout metadata for the C ABI and the isolated C fixtures.
    const undoIndex = layouts.options.opt_use_darkgray;
    const L = { ...layouts.options, OPTCOUNT: layouts.options.OPTCOUNT + 1 };
    for (const [name, index] of Object.entries(L)) {
        if (/^(opt_|pfx_)/.test(name) && index >= undoIndex) L[name] = index + 1;
    }
    const ctypes = createCTypes(memory, typeMetadata ??= {
        ...records,
        records: {
            ...records.records,
            ...abi.records
        },
        enums: {
            ...records.enums,
            ...abi.enums
        }
    }, environment.bitfields);

    function size(type) {
        type = type.replace(/\b(const|volatile)\b/g, '').replace(/\s+/g, ' ').trim();
        const a = type.match(/^(.*?)\[(\d+)\](.*)$/);
        if (a) return Number(a[2]) * size(a[1] + a[3]);
        if (type.includes('*')) return 8;
        return L['size:' + type] ?? ctypes.size(type);
    }
    for (const [name, bytes] of [
            ['wcolors_opt', 16],
            ['options_set_window_colors_flag', 4]
        ]) environment.allocateGlobal(name, bytes);
    const undo = environment.allocateGlobal('options.undo', 1);
    const storage = S.statics.map(row => {
        let bytes = size(row.type);
        if (row.name === 'allopt' || row.name === 'allopt_init') bytes = (L.OPTCOUNT + 1) * size('struct allopt_t');
        if (row.name === 'opt_set_in_config') bytes = L.OPTCOUNT;
        return environment.allocateGlobal('options.' + row.name, bytes);
    });
    const local = new Proxy(Object.create(services), {
        get: (o, k, r) => Reflect.has(o, k) ? Reflect.get(o, k, r) : typeof k === 'string' ? (...
            args) => environment.resolve(k)(...args) : undefined
    });
    const kinds = Object.keys(S.schema),
        field = (kind, index) => {
            const row = S.schema[kinds[kind]],
                f = row?.fields[index];
            if (!f) throw new Error('Unknown OPTIONS field');
            return { type: row.ctype, f };
        };
    const code = type => {
        type = ctypes.canonical(type);
        return type.includes('*') ? 'p' : type === 'void' ? 'v' : ctypes.size(type) === 8 ? 'j' : 'i';
    };

    function pointer(name) {
        const proto = S.functionTypes[name] ?? publicFunctions.functions[name],
            m = proto?.match(/^(.+?)\s*\((.*)\)$/);
        if (!m) throw new Error('Unknown OPTIONS callback ' + name);
        const signature = [m[1], ...m[2].split(',').map(v => v.trim()).filter(v => v && v !== 'void')].map(
            code).join('');
        return environment.functionPointer(S.private.includes(name) ? 'options::' + name : name, signature,
            typeof options[name] === 'function' ? ((...args) => callOptions(local, L, name, ...args)) :
            undefined);
    }
    local.__isspace = c => services.isspace(c);
    // Rebinding alone leaves the prompt unchanged until reset_commands runs.
    let pad = 0, rebound = false, promptPad = 0;
    const layout = () => flags.num_pad ? flags.num_pad_mode + 1 : -flags.num_pad_mode;
    environment.promptKey = () => layout() === promptPad ? 35
        : environment.resolve('cmd_from_func')(environment.functionPointer('doextcmd', 'i')) & 255;
    local.bind_key = (key, command, user) => {
        if (user && environment.phase2 && !environment.changedConfigOptions && (key === 35 || memory.readString(command) === '#'))
            rebound = true;
        return environment.restoringConfig && user ? 1 : environment.resolve('bind_key')(key, command, user);
    };
    local.reset_commands = initial => {
        if (!initial && !environment.changedConfigOptions) {
            pad = layout();
            environment.configuredViReset = !pad;
            // Even a reset to the same layout picks up earlier prompt bindings.
            promptPad = rebound ? undefined : pad;
        }
        if (environment.restoringConfig && !initial) {
            // Apply the saved layout only after parsing the rc file to preserve alternate bindings.
            flags.num_pad = flags.num_pad_mode = 0;
            return;
        }
        return environment.resolve('reset_commands')(initial);
    };
    local.Strlen_ = p => environment.strutil('Strlen_', typeof p === 'string' ? services.literal(p) :
        environment.address(p));
    local.strlen = p => environment.transport.ulong(services.strlen(typeof p === 'string' ? services.literal(
        p) : environment.address(p)));
    Object.assign(local, {
        moduleKey: environment,
        undoOptionAddress: undo,
        opt_undo: undoIndex,
        heap: () => memory.HEAPU8,
        signedHeap: () => memory.HEAP8,
        layout: i => {
            const key = S.layoutKeys[i];
            if (!key || L[key] === undefined) throw new Error('Missing OPTIONS layout ' + key);
            return BigInt(L[key]);
        },
        storage: i => storage[i],
        global: i => environment.requireGlobal(S.globals[i].name),
        functionAddress: i => pointer(S.functionAddresses[i]),
        address: (kind, p, index) => {
            const e = field(kind, index);
            return ctypes.locate(e.type, environment.address(p), e.f.name).at;
        },
        read: (kind, p, index) => {
            const e = field(kind, index);
            return BigInt(ctypes.getField(e.type, environment.address(p), e.f.name, e.f
                .canonical));
        },
        write: (kind, p, index, value) => {
            const e = field(kind, index);
            return ctypes.setField(e.type, environment.address(p), e.f.name, e.f.canonical,
            value);
        },
    });
    // Existing adapter dispatches its source variadic/callback sites by index.
    for (const row of S.variadics) local['var' + row.site] = (...args) => (typeof services[row.function] ===
        'function' ? services[row.function] : environment.resolve(row.function))(...args);
    for (const row of S.callbacks) local['cb' + row.site] = (fn, ...args) => environment.functions.indirect(
        fn, [row.ret, ...row.types].map(code).join(''), ...args);
    const context = callOptions(local, L, 'environment');
    context.parseExtensionOption = pointer => environment.extensions?.parseOption(
        memory.readString(pointer), message => local.config_error_add(services.literal('%s'), services.literal(message)));
    context.extensionOptionValue = () => environment.extensions?.choices.length ? environment.extensions.optionValue() : null;
    context.extensionOptionWasSet = () => environment.extensions?.optionWasSet;
    const windowOptions = new Map();
    context.isWindowOption = (table, name) => {
        let names = windowOptions.get(table);
        if (!names) {
            names = new Set();
            const layout = ctypes.record('struct wc_Opt');
            for (let at = context.staticAddress(table);; at += layout.size) {
                const pointer = Number(memory.view.getBigUint64(at + layout.fields.wc_name.offset, true));
                if (!pointer) break;
                names.add(memory.readString(pointer));
            }
            windowOptions.set(table, names);
        }
        return Number(names.has(memory.readString(name)));
    };
    const optionTable = context.staticAddress('allopt'),
        optionLayout = ctypes.record('struct allopt_t');
    environment.booleanOptionValues = () => {
        const {view, HEAPU8} = memory;
        let values = '';
        for (let i = 0; i < L.OPTCOUNT; i++) {
            const row = optionTable + i * optionLayout.size;
            const addr = Number(view.getBigUint64(row + optionLayout.fields.addr.offset, true));
            values += String.fromCharCode(addr ? HEAPU8[addr] : 256);
        }
        return values;
    };
    const optionNameAt = optionTable + optionLayout.fields.name.offset;
    const optionMinmatchAt = optionTable + optionLayout.fields.minmatch.offset;
    context.readOptionNames = () => Array.from({ length: L.OPTCOUNT }, (_, index) => {
        const pointer = memory.view.getBigUint64(optionNameAt + index * optionLayout.size, true);
        return memory.readString(environment.address(pointer));
    });
    context.writeOptionMinmatch = (index, value) => memory.view.setInt32(optionMinmatchAt + index *
        optionLayout.size, value, true);
    const names = S.names.filter(name => !S.private.includes(name) && typeof options[name] === 'function' && !
        environment.hasFunction(name));
    const nativeOwner = nativeStateFor(environment),
        nativeViews = createNativeRecordViews(environment),
        gp = nativeViews.record('struct instance_globals_p', environment.requireGlobal('gp'));
    const flags = nativeViews.record('struct instance_flags', environment.requireGlobal('iflags'));
    const cmd = nativeViews.record('struct instance_globals_c', environment.requireGlobal('gc')).Cmd;
    // Identify only the layout switches which affect this key in reset_commands.
    environment.commandBindingLayout = key => {
        if (key === 32) return 'space';
        const ascii = key & 127;
        // Meta-Ctrl-Y, Meta-Y and Meta-y swap with Z but are never keypad directions.
        if (cmd.num_pad && ![26,90,122].includes(ascii) && ![153,217,249].includes(key)) {
            if (key === 176 && cmd.pcHack_compat) return 'pc meta-0';
            if (cmd.phone_layout && '123789'.includes(String.fromCharCode(ascii))) return 'phone digit';
            return 'keypad';
        }
        return cmd.swap_yz && [25,26,89,90,121,122].includes(ascii) ? 'vi swapped y/z' : 'vi';
    };
    environment.undoOptions = () => ({
        enabled: Boolean(memory.HEAPU8[undo]),
        numberPad: Boolean(cmd.num_pad),
        swapYZ: Boolean(cmd.swap_yz)
    });
    const filterContext = {
        ptr: value => typeof value === 'string' ? value : context.ptr(value),
        i8: context.i8,
        i32: context.i32,
        messageTypes: () => gp.plinemsg_types,
        regex_match: (msg, regex) => {
            const fn = services.regex_match ?? environment.resolve('regex_match');
            return nativeOwner.boundary(fn, typeof msg === 'string' ? services.literal(msg) :
                environment.address(msg), environment.address(regex));
        }
    };
    const filterPolicy = createNativeMessageFilter(filterContext);
    const nativeFilter = (msg, norepeat) => {
        nativeOwner.enter();
        try {
            return filterPolicy(msg, norepeat);
        } finally {
            nativeOwner.leave();
        }
    };
    const filter = (msg, norepeat) => nativeFilter(context.ptr(msg), norepeat);
    for (const fn of [filter, nativeFilter]) Object.assign(fn, {
        nativeState: nativeOwner,
        nativeDirect: true,
        nativePrepared: true
    });
    filter.nativeValuesEntry = nativeFilter;
    if (names.includes('msgtype_type')) nativeOwner.functions.set('msgtype_type', filter);
    const exports = Object.fromEntries(names.map(name => [name, name === 'msgtype_type' ? filter : (...
        args) => callOptions(local, L, name, ...args)
    ]));
    if (exports.initoptions) {
        const initialize = exports.initoptions;
        exports.initoptions = () => {
            initialize();
            if (environment.phase2) {
                environment.configuredWizardOptions = readWizardOptions(environment);
                const marks = environment.requireGlobal('options.opt_set_in_config');
                const initial = memory.HEAPU8.slice(marks, marks + L.OPTCOUNT);
                if (context.deferredDecor===true) initial[L.opt_mention_decor]=1;
                const optionNames = context.readOptionNames();
                const f = nativeViews.record('struct flag', environment.requireGlobal('flags'));
                const fruitName = nativeViews.record('struct instance_globals_saved_p', environment.requireGlobal('svp')).pl_fruit.address;
                // Only settings which cannot change through ordinary play (e.g. exclude @).
                const menu = number_pad => ({
                    // Enabling perm_invent alone promotes None to On without selecting a mode.
                    perminv_mode:flags.perminv_mode || L.InvOptOn,
                    menustyle:f.menu_style, menuinvertmode:flags.menuinvertmode, msg_window:flags.prevmsg_window,
                    runmode:f.runmode, sortloot:f.sortloot, pile_limit:f.pile_limit, whatis_coord:flags.getpos_coords,
                    autounlock:f.autounlock, paranoid_confirmation:f.paranoia_bits, versinfo:f.versinfo,
                    suppress_alert:f.suppress_alert, scores:[f.end_top,f.end_around,f.end_own].join(),
                    disclose:memory.readString(f.end_disclose.address), packorder:memory.readString(f.inv_order.address),
                    menu_objsyms:flags.menuobjsyms, menu_headings:[flags.menu_headings.color,flags.menu_headings.attr].join(),
                    statuslines:flags.wc2_statuslines===3, petattr:flags.wc2_petattr,
                    number_pad, fruit:memory.readString(fruitName), pickup_types:memory.readString(f.pickup_types.address),
                    pickup_burden:f.pickup_burden
                });
                // These can change outside the menu or are restored separately from the public flags.
                const indirect = 'autopickup autodescribe whatis_menu whatis_moveskip perm_invent'.split(' ');
                const separate = 'ascii_map bgcolors guicolor null sounds tiled_map wraptext idlecheckpoint'.split(' ');
                const initialValues = environment.booleanOptionValues();
                const configured = menu(pad), duration = flags.hilite_delta;
                const conditions = Array.from({length:layouts.botl.CONDITION_COUNT}, (_,i) =>
                    nativeViews.record('struct condtests_t', environment.requireGlobal('condtests') + i*layouts.botl.condtests_tSize));
                const completions = () => optionLines(environment,'count_autocompletions','all_options_autocomplete');
                const configuredCompletions = completions();
                // Undo rc overrides before the saved command list replaces them, even when empty.
                if (environment.restoringConfig) for (const line of configuredCompletions)
                    environment.resolve('parseautocomplete')(services.literal(line.slice('AUTOCOMPLETE='.length)),0);
                const enabled = conditions.map(row => row.enabled);
                environment.statusDurationReset = () => duration !== 3n && flags.hilite_delta === 3n;
                // tut-1.lua sets these via nh.parse_config before the player can open a menu.
                const gg = nativeViews.record('struct instance_globals_g', environment.requireGlobal('gg'));
                const tutorialOption = name => ['lit_corridor','mention_decor','mention_walls'].includes(name) && gg.gmst_stored;
                environment.menuChanges = (entries, wrapped, toggle) => {
                    let changes;
                    const now = menu(layout()), values = environment.booleanOptionValues();
                    const pickupMessage = () => entries.some(m => m?.text.includes('Autopickup: '));
                    // A filtered confirmation can leave a bound toggle as the only evidence of parsing.
                    for (const [i,name] of optionNames.entries()) if (values[i] !== initialValues[i] && !separate.includes(name)
                        && (!indirect.includes(name) || (toggle && gp.plinemsg_types
                            && !(i===L.opt_autopickup && pickupMessage()) && environment.resolve('msgtype_type')(
                                services.literal(`'${name}' option toggled ${values.charCodeAt(i)?'on':'off'}.`),0)===2))
                        && !tutorialOption(name)
                        && !(i===L.opt_mention_decor && initial[i])
                        && !(i===L.opt_menucolors && flags.use_menu_color && environment.resolve('count_menucolors')())
                        && memory.view.getInt32(optionTable+i*optionLayout.size+optionLayout.fields.setwhere.offset,true) === L.set_in_game)
                        (changes ??= {})[name] = true;
                    // @ announces its change without setting a config mark. After recall wraps,
                    // only infer a bulk boolean edit when the pickup class list stayed fixed.
                    if (!initial[L.opt_autopickup] && values[L.opt_autopickup] !== initialValues[L.opt_autopickup]
                        && !gp.plinemsg_types && (!wrapped || (changes && now.pickup_types===configured.pickup_types))
                        && !pickupMessage()) (changes ??= {}).autopickup = true;
                    for (const name in configured) if (now[name] !== configured[name]) (changes ??= {})[name] = true;
                    // Adding a status rule can automatically enable a three-turn highlight.
                    if (flags.hilite_delta !== duration && flags.hilite_delta !== 3n) (changes ??= {}).statushilites = true;
                    // Setting petattr also changes highlighting without selecting hilite_pet.
                    if (changes?.petattr) delete changes.hilite_pet;
                    // These menu edits clear redraw requests without setting a scalar option mark.
                    if (!changes && (flags.hilite_delta !== duration || conditions.some((row,i) => row.enabled !== enabled[i])
                        || completions().join() !== configuredCompletions.join())) return {};
                    return changes;
                };
                // all_options_strbuf skips OthrOpt marks and writes their contents separately.
                environment.changedConfigOptions = repeated => optionNames.filter((name,i) =>
                    ((!initial[i] && !tutorialOption(name)) || name===repeated) && memory.HEAPU8[marks+i]
                    && i!==L.pfx_cond_ && memory.view.getInt32(optionTable+i*optionLayout.size+optionLayout.fields.opttyp.offset,true)!==L.OthrOpt);
                const go = nativeViews.record('struct instance_globals_o', environment.requireGlobal('go'));
                const initiallyFromFile = go.opt_from_file;
                const usesParser = i => i === L.opt_pickup_types || !memory.HEAPU8[optionTable+i*optionLayout.size+optionLayout.fields.has_handler.offset];
                environment.missingOptionParse = (names,toggles) => initiallyFromFile && !go.opt_from_file
                    && !optionNames.some((name,i) => (names ? names.includes(name) : toggles?.[name]!=null) && usesParser(i));
                environment.needsExplicitOptionMarks = toggles => toggles && optionNames.some((name,i) =>
                    Object.hasOwn(toggles,name) && (!memory.HEAPU8[marks+i] || (go.opt_from_file && usesParser(i))));
                environment.restoreConfigOptions = (names,toggles,parsed,conditions) => {
                    environment.resolve('heed_this_option')(L.opt_mention_decor);
                    const selected = new Set(names);
                    // Deferred OPTIONS lines leave parseoptions in file mode until an interactive parse.
                    if (parsed) go.opt_from_file = 0;
                    go.opt_initial = go.opt_from_file;
                    memory.HEAPU8.set(initial, marks);
                    // all_options_conds emits only differences from the default conditions.
                    if (conditions) memory.HEAPU8[marks+L.pfx_cond_]=1;
                    for (const [i,name] of optionNames.entries()) if (selected.delete(name) || tutorialOption(name) || (!names && toggles?.[name]!=null)) {
                        memory.HEAPU8[marks+i]=1;
                        if (usesParser(i) && (!tutorialOption(name) || toggles?.[name]!=null)) go.opt_initial = go.opt_from_file = 0;
                    }
                    if (selected.size) throw TypeError('Unknown Livesnap configured option');
                };
                environment.configuredCrashOptions = readCrashOptions(environment);
                environment.configuredOptionMessages = Boolean(memory.HEAPU8[environment.requireGlobal('options.give_opt_msg')]);
                environment.configuredSounds = Boolean(flags.sounds);
                environment.configuredNullPadding = Boolean(f.null);
                environment.configuredMapOptions = readMapOptionState(environment);
                const fruit = nativeViews.record('struct instance_globals_f', environment.requireGlobal('gf')).ffruit;
                if (fruit) environment.configuredFruit = {id:'fruit:'+fruit.fid, bytes:memory.readString(fruit.fname.address)};
            }
        };
    }
    environment.register('options', exports);
    return {
        context,
        services: local,
        storage,
        ctypes,
        pointer,
        nativeMessageFilter: filter,
        limitation: 'OPTIONS source data and adapter connected; callback and full option/config lifecycle verification pending.'
    };
}
