import { viDirections, coveredSlot, layoutKeys, zKeys, commandAt } from './livesnap-options.js';
import { createNativeCommandFunctions } from './native/command-functions.js';
// Original CMD adapter on measured standalone records and command tables.
import abi from './command-abi.json' with { type: 'json' };
import publicFunctions from './public-functions.json' with { type: 'json' };
import * as cmd from '../ported/cmd.js';
import { createNativeCommandWindowDispatch } from './native/command-window-callbacks.js';
import { nativeStateFor } from './native/state-bridge.js';
import { callCmd } from './bindings/cmd.js';
import { enableAddressPort } from './address-ports.js';
import { forgetMapDescriptions } from './map-descriptions.js';
export function enableCommands(environment, layouts) {
    const { ctypes } = environment;
    environment.register('history-commands', Object.fromEntries(['undo', 'redo'].map(action => [
        'do' + action, () => {
            environment.onHistoryCommand?.(action, 1);
            return 0;
        }
    ])));
    const only = Object.keys(cmd).filter(n => typeof cmd[n] === 'function' && Object.hasOwn(publicFunctions
        .functions, n) && !environment.hasFunction(n));
    const group = enableAddressPort(environment, 'cmd', {
        only,
        nativeRuntime: true,
        definition: { schema: abi.schema, layout: layouts.cmd },
        adapter: [cmd, (s, l, n, ...args) => callCmd(s, l, cmd, n, ...args.map((value, i) =>
            typeof value === 'string' && abi.schema.sourceParameters[n]?.[i]?.canonical
            .includes('*') ? environment.services.literal(value) : value?.address ?? value
            )), 'layout'],
        ctypes
    });
    group.expose(['cmdbind_add', 'cmdbind_get']);
    group.services.rm_mapseen = ledger => {
        forgetMapDescriptions(environment, 'level:' + ledger);
        return environment.resolve('rm_mapseen')(ledger);
    };
    group.services.nativeCommandFunctions = createNativeCommandFunctions(environment, nativeStateFor(
        environment));
    group.services.extensionBeforeCommand = pointer => environment.extensions?.installed &&
        environment.extensions.dispatch('cmd_before', environment.memory.readString(pointer));
    group.services.directRecord = 'ext_func_tab';
    group.services.resumeCursor = (game, cursor, func, finish) => {
        // Extended commands leave the selected table entry for rhack to consume.
        // Only resume the matching top-level cursor, never a nested command.
        const resume = cursor.cancelLook ?? cursor.finishTravel;
        if (!resume) return;
        if (func == game.functionPointer("doextcmd")) {
            const entry = game.field(game.ge, "instance_globals_e", "ext_tlist").value;
            if (!entry) return;
            func = game.field(entry, "ext_func_tab", "ef_funct").value;
        }
        if (func == game.functionPointer(cursor.look ?? "dotravel"))
            cursor.finishDispatch = choice => finish(resume(choice));
    };
    group.services.heroCanJump = () => {
        const { intrinsic, extrinsic } = environment.globals.u.uprops[layouts.worn.JUMPING];
        return Boolean(intrinsic || extrinsic);
    };
    group.services.repeatCommands = {
        entries: []
    };
    group.services.noteDefaultBinding = (key, command) => (environment.alternateCommandBindings ??= new Map()).set(key, command);
    group.services.noteCommandBinding = (key, previous, command) => {
        const changes = environment.commandBindingChanges ??= new Map();
        const prior = changes.get(key), layout = environment.commandBindingLayout(key);
        const active = environment.views.record('struct Cmd_bind', previous)?.cmd?.address ?? 0;
        // A reset installs movement even if the prior alias used that same command.
        // Space can change without a layout switch.
        const unchanged = active === prior?.command && (key === 32 || !active || !coveredSlot(environment, key, true));
        let original = unchanged || (key !== 32 && layout === prior?.layout) ? prior.original : active;
        // A layout reset can release a user binding. Only the private Wait is a Space default.
        if (key === 32 && original !== environment.requireGlobal('cmd.update_rest_on_space.restonspace')) original = 0;
        // Layout changes can remove a default key or leave it in an empty slot.
        // In either case the new binding may be out of stock order until removed.
        const moved = command && (prior?.moved || (!previous && original)
            || (!active && environment.alternateCommandBindings?.has(key)));
        // A Y/Z or keypad layout change can leave a custom command as the original binding.
        // A cleared Z key still overrides its stock command on reload after a Y/Z swap.
        if (original !== command || moved || (!command && zKeys.includes(key))
            || (layout === 'keypad' && viDirections.includes(key) && command !== (environment.alternateCommandBindings?.get(key) ?? 0))
            || (command && layoutKeys.includes(key)
                && commandAt(environment, command).key !== key))
            changes.set(key, {original, command, layout, ...(moved && {moved:true})});
        else changes.delete(key);
    };
    nativeStateFor(environment).repeatCommands = group.services.repeatCommands;
    environment.repeatCommandEntries = () => group.services.repeatCommands.entries;
    group.services.nativeCommandWindowDispatch = createNativeCommandWindowDispatch(environment,
        nativeStateFor(environment), ctypes);
    group.services.Strlen_ = (value, caller, line) => environment.strutil('Strlen_', typeof value ===
        'string' ? environment.services.literal(value) : environment.address(value), typeof caller ===
        'string' ? environment.services.literal(caller) : environment.address(caller), environment
        .transport.int(line));
    for (const name of abi.schema.publicData) environment.linkGlobal(name, environment.requireGlobal('cmd.' +
        name));
    return {
        ...group,
        limitation: 'CMD shared command storage/callback transport connected; reset/input/options lifecycle and C verification remain in progress.'
    };
}
