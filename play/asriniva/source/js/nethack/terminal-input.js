import { nativeStateFor } from './native/state-bridge.js';
// Original GETLINE input/editing/prompt policies on shared tty and game state.
import abi from './terminal-input-abi.json' with { type: 'json' };
import publicFunctions from './public-functions.json' with { type: 'json' };
import * as getline from '../ported/getline.js';
import { createGetlineState, createGetlineEnvironment } from './bindings/getline.js';
import { withCEnvironment } from '../c-runtime/context.js';

export function enableTerminalInput(environment, layouts, { readKey } = {}) {
    const { services, memory, ctypes, functions, transport } = environment;
    const address = environment.address,
        text = value => typeof value === 'string' ? services.literal(value) : address(value);
    const resolve = name => typeof services[name] === 'function' ? services[name] : environment.resolve(name);
    if (!environment.hasFunction('teleport_getch')) {
        const owner = nativeStateFor(environment),
            read = () => transport.int(readKey ? readKey() : services.getchar());
        read.nativeState = owner;
        read.nativeDirect = true;
        read.nativePrepared = true;
        owner.functions.set('teleport_getch', read);
        environment.register('terminal-key-input', { teleport_getch: read });
    }
    const local = new Proxy(Object.create(services), {
        get: (o, key, receiver) => Reflect.has(o, key) ? Reflect.get(o, key, receiver) :
            typeof key === 'string' ? (...args) => environment.resolve(key)(...args.map(value => value
                ?.address ?? value)) : undefined
    });
    const scalarCells = abi.scalars.map(name => {
        try {
            return environment.requireGlobal(name);
        } catch (error) {
            if (name !== 'morc' || !error.message.startsWith('Unresolved standalone global '))
            throw error;
            return environment.allocateGlobal(name, 1);
        }
    });
    const scalar = index => {
        if (scalarCells[index] === undefined) throw new Error('Unknown GETLINE scalar ' + index);
        return scalarCells[index];
    };
    Object.assign(local, {
        heap: () => memory.HEAPU8,
        rectState: undefined,
        trackState: undefined,
        global: index => {
            const name = abi.globals[index];
            if (!name) throw new Error('Unknown GETLINE global ' + index);
            return environment.requireGlobal(name);
        },
        scalar: index => memory.view.getInt8(scalar(index)),
        setScalar: (index, value) => memory.view.setInt8(scalar(index), transport.char(value)),
        windowMessage: () => ctypes.load('int', environment.requireGlobal('WIN_MESSAGE')),
        stdout: () => services.stdout,
        fflush: stream => services.fflush(address(stream)),
        custompline: (flags, format, query) => resolve('custompline')(transport.uint(flags), text(
            format), text(query)),
        pline: (format, prefix, command) => resolve('pline')(text(format), text(prefix), text(
            command)),
        strcpy: (destination, source) => address(services.strcpy(address(destination), text(source))),
        Strcpy: (destination, source) => address(services.strcpy(address(destination), text(source))),
        strcat: (destination, source) => address(services.strcat(address(destination), text(source))),
        Strcat: (destination, source) => address(services.strcat(address(destination), text(source))),
        eos: value => address(resolve('eos')(address(value))),
        strchr: (value, character) => address(services.strchr(text(value), transport.int(character))),
        extcmds_match: (base, flags, matches) => resolve('extcmds_match')(text(base), transport.int(
            flags), address(matches)),
        extcmds_getentry: index => address(resolve('extcmds_getentry')(transport.int(index))),
        mungspaces: value => address(resolve('mungspaces')(address(value))),
        visctrl: value => address(resolve('visctrl')(transport.char(value))),
    });
    for (const name of ['more', 'pgetchar', 'tty_doprev_message', 'tty_nhbell', 'tty_nhgetch',
            'extcmd_via_menu', 'extcmd_initiator'
        ]) local[name] = () => resolve(name)();
    local.term_curs_set = value => resolve('term_curs_set')(transport.int(value));
    local.tty_clear_nhwindow = win => resolve('tty_clear_nhwindow')(transport.int(win));
    for (const name of ['addtopl', 'putsyms', 'dumplogmsg']) local[name] = value => resolve(name)(text(
    value));
    local.clear_nhwindow = win => {
        if (environment.nativeWindowCallbacks) return environment.nativeWindowCallbacks.invoke(
            'win_clear_nhwindow', 'vi', transport.int(win));
        const field = ctypes.record('struct window_procs').fields.win_clear_nhwindow;
        const callback = memory.view.getBigUint64(environment.requireGlobal('windowprocs') + field.offset,
            true);
        return functions.indirect(callback, 'vi', transport.int(win));
    };
    const state = createGetlineState(),
        context = createGetlineEnvironment(local, layouts.getline, state);
    state.historyCommand = action => environment.onHistoryCommand?.(action, 1);
    state.submitHistoryLine = (buffer, includeBare) => {
        if (!environment.onHistoryCommand) return false;
        const match = /^(undo|redo)(?: (\d+))?$/i.exec(memory.readString(buffer));
        if (!match) return false;
        const count = match[2] === undefined ? 1 : Number(match[2]);
        if (match[2] === undefined ? !includeBare : !count || !environment.undoOptions().enabled)
            return false;
        environment.onHistoryCommand(match[1].toLowerCase(), Math.min(count, Number.MAX_SAFE_INTEGER));
        return true;
    };
    // When a session parks at a read, the surrounding C stack unwinds.
    // Preserve the editor's two pointer arguments independently for that case.
    Object.defineProperty(state, 'driveEditor', { get: () => environment.lineInputExhausted && driveEditor });
    function driveEditor(edit, query, output, hook) {
        const prompt = environment.libc.strdup(text(query));
        const buffer = memory.malloc(context.BUFSZ);
        const editor = edit(prompt, buffer, hook);
        function advance() {
            while (true) {
                let key;
                try {
                    key = context.pgetchar();
                } catch (error) {
                    if (error === environment.lineInputExhausted) {
                        environment.resumeLineInput = () => {
                            environment.resumeLineInput = undefined;
                            return transport.scoped(() => withCEnvironment(context, () => {
                                advance();
                                // Navigation can finish at the retained editor, before rebuilding its caller.
                                if (hook === getline.ext_cmd_getlin_hook) {
                                    context.mungspaces(buffer);
                                    if (memory.HEAPU8[buffer] === 0 || memory.HEAPU8[buffer] === 27)
                                        state.historyCommand('cancel');
                                    else state.submitHistoryLine(buffer, true);
                                }
                            }));
                        };
                        environment.resumeLineInput.extendedCommand = hook === getline.ext_cmd_getlin_hook;
                    }
                    throw error;
                }
                if (editor.next(key).done) return;
            }
        }
        editor.next();
        advance();
        context.strcpy(output, buffer);
        memory.free(buffer);
        memory.free(prompt);
    }
    // The unchanged factory spreads concrete services; keep missing function
    // dispatch lazy through the prototype, as the Unix tty provider does.
    Object.setPrototypeOf(context, local);
    const names = Object.keys(getline).filter(name => typeof getline[name] === 'function' && Object.hasOwn(
        publicFunctions.functions, name) && !environment.hasFunction(name));
    const prepareArgs = (name, args) => {
        if (name === 'tty_getlin') {
            args[0] = text(args[0]);
            args[1] = address(args[1]);
        } else if (name === 'xwaitforspace') args[0] = text(args[0]);
        return args;
    };
    let waitSequence = 0;
    function waitForSpace(characters) {
        const sequence = ++waitSequence;
        const allowed = text(characters);
        const accepted = allowed ? memory.readString(allowed) : '';
        // The saved game already acknowledged raw startup configuration errors.
        if (environment.restoringConfig && !context.ttyDisplay && accepted === ' ') {
            context.morc = 0;
            return;
        }
        const dismiss = context.ttyDisplay?.dismiss_more ?? 10;
        // Escape leaves dismiss_more at 1. Ctrl-A is then also accepted by xwaitforspace.
        const message = accepted === '\x1b ' && (dismiss === 0 || dismiss === 1);
        const menu = environment.retainedMenuInput;
        environment.waitingForSpace = menu !== true && !!context.iflags.cbreak
            && (accepted.includes(' ') || dismiss === 32) && {
                page: environment.finalTextPage,
                previewKey: menu ? '\n' : ' ',
                nextPageStays: menu?.nextPageStays, selectAllStays: menu?.selectAllStays,
                acceptMenuSpace: atCursor => {
                    if (!menu?.spaceCloses) return false;
                    if (atCursor) {
                        if (sequence !== waitSequence || context.morc !== 0) return false;
                        context.morc = 32;
                    }
                    return true;
                },
                message,
                acceptMessageReturn: key => {
                    // Only topl.c more() passes this exact list; message menus set dismiss_more.
                    if (key !== 10 || !message) return false;
                    if (sequence === waitSequence && context.morc === 32) context.morc = 0;
                    return true;
                },
                acknowledge: key => {
                    if (sequence !== waitSequence || context.morc !== 32
                        || context.ttyDisplay?.dismiss_more !== dismiss) return false;
                    context.morc = key === 27 ? 27 : 0;
                    if (key === 27) context.ttyDisplay.dismiss_more = 1;
                    return true;
                },
                rejects: key => key > 0 && key !== 10 && key !== 13 && key !== 27 && key !== dismiss
                    && !accepted.includes(String.fromCharCode(key)),
                ring: () => context.tty_nhbell()
            };
        try {
            return getline.xwaitforspace(allowed, context);
        } catch (error) {
            if (error === environment.lineInputExhausted) {
                // The caller's allowed-key string may live on its C stack.
                const saved = allowed ? memory.readString(allowed) : null;
                environment.resumeMoreInput = () => {
                    environment.resumeMoreInput = undefined;
                    return transport.scoped(() => waitForSpace(saved ?? 0));
                };
            }
            throw error;
        } finally {
            environment.waitingForSpace = false;
        }
    }
    waitForSpace.nativeDirect = true;
    waitForSpace.nativePrepared = true;
    environment.register('terminal-input', Object.fromEntries(names.map(name => [name, name ===
        'xwaitforspace' ? waitForSpace : getline[name]
    ])), context, { prepareArgs });
    return {
        state,
        context,
        services: local,
        scalars: scalarCells,
        call: (name, ...args) => transport.scoped(() => withCEnvironment(context, getline[name], ...
            prepareArgs(name, args))),
        limitation: 'GETLINE shared tty/scalar transport connected; real input, editing/completion and interruption paths require original-C verification.'
    };
}
