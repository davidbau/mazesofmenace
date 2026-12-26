import { closed, isObject } from './extension-loader.js';
import { callbackArguments, callbackPlayback, argumentDepth, recordedAsyncActions } from './extension-callback-history.js';
import { replayBuilder } from './extension-build.js';
import { extensionGame } from './extension-game.js';
import { installExtensions, printable } from './extension-state.js';
export { buildExtensionImports } from './extension-loader.js';

const moduleId = /^[a-z][a-z0-9_-]{1,31}$/;
const sourcePath = /^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]*\.mjs$/;
const MAX_NAME_LENGTH = 60;
const MAX_DESCRIPTION_LENGTH = 160;
const SELECTOR_DESCRIPTION_WIDTH = 72;
const SELECTOR_ACCELERATORS = 26;
const SCREEN_CELL_BYTES = 24 * 80 * 4;

function readManifest(record) {
    const fail = rule => { throw new TypeError(`Extension ${record?.id ?? '(unnamed)'}: ${rule}`); };
    if (!closed(record, ['id','entry','files']))
        fail('expected id, entry and files');
    if (!moduleId.test(record.id) || typeof record.id !== 'string') fail('invalid module id');
    if (!isObject(record.files) || !Object.hasOwn(record.files, 'module.json')) fail('missing module.json');
    for (const [path, source] of Object.entries(record.files)) {
        if (path !== 'module.json' && (!sourcePath.test(path) || path.split('/').some(p => p === '..' || p === '.')))
            fail('invalid module path ' + path);
        if (typeof source !== 'string') fail('expected UTF-8 text for ' + path);
    }
    if (typeof record.entry !== 'string' || !sourcePath.test(record.entry) || !Object.hasOwn(record.files, record.entry))
        fail('missing JavaScript entry');
    let manifest;
    try { manifest = JSON.parse(record.files['module.json']); } catch { fail('invalid module.json'); }
    if (!closed(manifest, ['id','entry','name','description','version','defaultEnabled'], ['replaces','adds']))
        fail('invalid manifest fields');
    if (manifest.id !== record.id || manifest.entry !== record.entry) fail('id or entry disagrees with record');
    if (!Number.isSafeInteger(manifest.version) || manifest.version < 1) fail('invalid version');
    if (!printable(manifest.name, MAX_NAME_LENGTH)) fail('invalid name');
    if (!printable(manifest.description, MAX_DESCRIPTION_LENGTH, 0)) fail('invalid description');
    if (typeof manifest.defaultEnabled !== 'boolean') fail('invalid defaultEnabled');
    if (Object.hasOwn(manifest, 'adds')) fail('unsupported added branch ' + manifest.adds);
    if (Object.hasOwn(manifest, 'replaces') && manifest.replaces !== 'sokoban') fail('unsupported branch ' + manifest.replaces);
    return Object.freeze(manifest);
}

// An installed module may retain either the API or an individual method.
// Route both to the native game currently replaying this session.
function routeMethods(api, scope, id, path = []) {
    const prefix = path.length ? path.join('.') + '.' : '';
    const resolve = () => {
        let obj = scope.hosts.get(id);
        for (let i = 0; i < path.length; i++) obj = obj[path[i]];
        return obj;
    };
    return Object.fromEntries(Object.entries(api).map(([name, value]) => {
        const method = prefix + name;
        if (typeof value !== 'function')
            return [name, routeMethods(value, scope, id, [...path, name])];
        const asynchronous = recordedAsyncActions.includes(method);
        const depth = argumentDepth(method);
        const creates = method === 'monster.create' || method === 'createObject';
        const waits = creates || name === 'yn' || name === 'pline' || name === 'passage' || name === 'hurtle';
        let cachedRoot, cachedHost, cachedFn;
        const syncHost = () => {
            const root = scope.hosts.get(id);
            if (root !== cachedRoot) {
                cachedRoot = root;
                cachedHost = resolve();
                cachedFn = cachedHost[name];
            }
        };
        const callHost = args => {
            syncHost();
            return cachedFn.apply(cachedHost, args);
        };
        async function action(args, history, callback, key) {
            let result = callHost(args);
            if (!callback) return result;
            if (waits && result instanceof Promise) result = await result;
            if (history.recording === callback) {
                const recordable = creates || typeof result === 'boolean' || result === undefined
                    || (name === 'yn' && typeof result === 'string');
                if (recordable) history.note(id,method,key,result);
                else history.discard();
            }
            return result;
        }
        return [name, (...args) => {
            const argc = args.length;
            const {playback, history} = scope;
            // Playback owns the call until reconstruction finishes. The live journal can be paused.
            const callback = playback || history?.recording;
            if (!callback && !asynchronous) {
                syncHost();
                if (argc === 0) return cachedFn.call(cachedHost);
                if (argc === 1) return cachedFn.call(cachedHost, args[0]);
                if (argc === 2) return cachedFn.call(cachedHost, args[0], args[1]);
                return cachedFn.apply(cachedHost, args);
            }
            let key;
            if (callback) {
                if (depth === null) key = undefined;
                else if (argc === 0) key = '';
                else if (argc === 2 && depth === 0) {
                    const a = args[0], b = args[1];
                    if (typeof a === 'number' && (a | 0) === a && a >= 0 && a < 80
                        && typeof b === 'number' && (b | 0) === b && b >= 0 && b < 21
                        && (a !== 0 || 1 / a > 0) && (b !== 0 || 1 / b > 0))
                        key = b * 80 + a;
                    else key = callbackArguments(args, depth);
                } else key = callbackArguments(args, depth);
            }
            if (playback) {
                const result = playback.consume(id, method, key);
                return asynchronous ? Promise.resolve(result) : result;
            }
            if (callback && key === undefined) history.discard();
            if (asynchronous && (history || method !== 'monster.create')) return action(args,history,callback,key);
            syncHost();
            let result;
            try {
                if (argc === 0) result = cachedFn.call(cachedHost);
                else if (argc === 1) result = cachedFn.call(cachedHost, args[0]);
                else if (argc === 2) result = cachedFn.call(cachedHost, args[0], args[1]);
                else result = cachedFn.apply(cachedHost, args);
            } catch (error) { history.discard(); throw error; }
            // An animated permutation can suspend to acknowledge the previous message.
            if (method === 'map.permuteRectangles' && result instanceof Promise) {
                result.then(value => {
                    if (history.recording === callback) history.note(id, method, key, value, true);
                }, () => {});
            } else history.note(id, method, key, result);
            return result;
        }];
    }));
}

function installSessionScope(scope, selected, namespaces) {
    const apiFor = id => routeMethods(scope.hosts.get(id), scope, id);
    const recordStateWrite = (...args) => scope.recordStateWrite?.(...args);
    function recordRegistration(id, method, key, value) {
        if (!scope.installed) return;
        // A second listener keeps the native event boundary. Replay its registration in order.
        const replayable = scope.installed.hasListeners(key) && (scope.playback || scope.history?.recording);
        if (method === 'on' && !replayable) {
            scope.dynamicRegistration = true;
            if (scope.playback) scope.playback.unsupported();
            scope.history?.discard();
        } else if (scope.playback) scope.playback.consume(id, method, key, value);
        else scope.history?.note(id, method, key, value);
    }
    const store = scope.installed = installExtensions(selected, namespaces, apiFor, recordStateWrite, recordRegistration);
    scope.playback?.finish();
    scope.reset = store.captureCommand();
    return store;
}

export function createExtensionCatalogue(modules = []) {
    if (!Array.isArray(modules)) throw new TypeError('jsModules must be an array');
    const choices = modules.map(readManifest);
    // Validated module records contain only strings and a flat file table.
    const copy = record => ({...record, files:{...record.files}});
    const records = modules.map(copy);
    const byId = new Map(choices.map(choice => [choice.id, choice]));
    if (byId.size !== choices.length) throw new TypeError('Duplicate extension id');
    let enabled, installed, game, explicit = false;

    function select(ids, report) {
        enabled = new Set();
        const branches = new Map();
        for (const id of ids) {
            const choice = byId.get(id);
            if (!choice) report?.(`mods: no extension named '${id}'`);
            else if (choice.replaces && branches.has(choice.replaces))
                report?.(`mods: '${id}' replaces the same branch as '${branches.get(choice.replaces)}'`);
            else {
                enabled.add(id);
                if (choice.replaces) branches.set(choice.replaces, id);
            }
        }
    }

    const idOf = choice => choice.id;
    const included = choice => enabled.has(choice.id);
    const activeModules = () => choices.filter(included);
    const defaults = choices.filter(choice => choice.defaultEnabled).map(idOf);
    select(defaults);
    return {
        choices,
        install(namespaces, environment, scope) {
            if (environment.memory) game = extensionGame(environment,scope);
            const modules = activeModules();
            if (!scope) installed = installExtensions(modules,namespaces,game && ((id,namespace) => {
                const api = game.apiFor(id,namespace);
                return routeMethods(api,()=>api,{},id);
            }),game?.recordStateWrite);
            else {
                scope.recordStateWrite = game.recordStateWrite;
                scope.hosts = new Map(modules.map(({id}) => [id,game.apiFor(id,namespaces.get(id).content?.namespace ?? null)]));
                if (scope.installed) {
                    scope.reset();
                    installed = scope.installed;
                } else installed = installSessionScope(scope,modules,namespaces);
            }
            return installed;
        },
        async reconstruct(scope, namespaces, entries, initial) {
            const playback = callbackPlayback();
            const fresh = {entries, namespaces, hosts: scope.hosts,
                playback, history: scope.history};
            const store = installSessionScope(fresh, activeModules(), namespaces);
            if (initial) store.restoreState(initial);
            for (const entry of entries) {
                playback.start(entry);
                const result = entry.key.startsWith('level:') ? await replayBuilder(store, entry, playback)
                    : await store.dispatch(entry.key.slice(6), entry.callback.payload);
                playback.finish();
                if (result !== entry.value.result) playback.unsupported();
            }
            if (store.serializeState() !== installed.serializeState())
                playback.unsupported();
            fresh.playback = undefined;
            fresh.recordStateWrite = game.recordStateWrite;
            // The current native host can suspend a prompt before the next
            // launch attaches a new host to this reconstructed scope.
            fresh.journals = scope.journals;
            fresh.suspended = scope.suspended;
            // Native checkpoints still own these map identities, including
            // entity labels. Both callback installations must see their restores.
            installed.shareCommandState(store);
            installed = store;
            return fresh;
        },
        useScope(scope) { installed = scope.installed; },
        get installed() { return installed; },
        dispatch: (event, payload) => game?.dispatch(event, payload),
        captureCommand: () => game?.captureCommand(),
        exportState() {
            const saved = installed?.exportState();
            if (saved) for (const data of Object.values(saved.moduleState)) data.__host_enabled = true;
            return saved;
        },
        restoreState: saved => installed.restoreState(saved),
        isEnabled: id => enabled.has(id),
        enabledConfig: () => records.filter(included).map(copy),
        optionValue: () => activeModules().map(idOf).join(' ') || 'none',
        get optionWasSet() { return explicit; },
        parseOption(text, report) {
            const match = /^(!?mods)(?:\s*[:=]\s*(.*))?$/i.exec(text);
            if (!match) return false;
            const ids = [...new Set((match[2] ?? '').toLowerCase().split(/[ +]+/).filter(Boolean))];
            explicit = match[1][0] !== '!' && ids.length > 0;
            if (!explicit) select(defaults);
            else select(ids.length === 1 && ids[0] === 'none' ? [] : ids, report);
            return true;
        },
        selectFromMenu(ids) {
            const selected = new Set(ids);
            // A new selection wins conflicts. Stable sort keeps catalogue order within each group.
            select(choices.map(idOf).filter(id => selected.has(id))
                .sort((a,b) => enabled.has(a) - enabled.has(b)));
        }
    };
}

export function showExtensionMenu(environment, role) {
    const {memory, extensions:catalogue} = environment;
    if (!catalogue?.choices.length) return false;
    const shadow = environment.requireGlobal('nomux_buf');
    const savedScreen = memory.HEAPU8.slice(shadow, shadow + SCREEN_CELL_BYTES);
    const {ttyDisplay} = environment.start('wintty').environment.nativeContext;
    const {curx, cury} = ttyDisplay;
    environment.resolve('term_clear_screen')();
    const win = role.create_nhwindow(role.NHW_MENU);
    role.start_menu(win, role.MENU_BEHAVE_STANDARD);
    const line = text => role.add_menu_str(win, text);
    line('Selected extensions are enabled for this game.');
    line('');
    const identifier = role.anythingLocal();
    catalogue.choices.forEach(({name, id, description}, index) => {
        identifier.a_int = index + 1;
        const accelerator = index < SELECTOR_ACCELERATORS ? 'a'.charCodeAt(0) + index : 0;
        const itemFlags = catalogue.isEnabled(id) ? role.MENU_ITEMFLAGS_SELECTED : 0;
        role.add_menu(win, role.nulGlyphInfo(), identifier, accelerator, 0,
            role.ATR_NONE, role.NO_COLOR, name, itemFlags);
        let remaining = description;
        while (remaining.length > SELECTOR_DESCRIPTION_WIDTH) {
            const space = remaining.lastIndexOf(' ', SELECTOR_DESCRIPTION_WIDTH);
            const end = space > 0 ? space : SELECTOR_DESCRIPTION_WIDTH;
            line('    ' + remaining.slice(0, end));
            remaining = remaining.slice(space > 0 ? end + 1 : end);
        }
        if (remaining) line('    ' + remaining);
    });
    role.end_menu(win, 'Enable which game extensions?');
    const picks = role.menuPointerLocal();
    const pickedCount = role.select_menu(win, role.PICK_ANY, picks);
    if (pickedCount >= 0) {
        const pickedIds = Array.from({ length: pickedCount },
            (_, i) => catalogue.choices[picks.value[i].item.a_int - 1].id);
        catalogue.selectFromMenu(pickedIds);
    }
    if (picks.value) role.free(picks.value);
    role.destroy_nhwindow(win);
    memory.HEAPU8.set(savedScreen, shadow);
    Object.assign(ttyDisplay, {curx, cury});
    return true;
}

export function dispatchPositionEvent(environment, event, x, y) {
    const catalogue = environment.extensions;
    if (!catalogue?.installed?.hasListeners(event)) return;
    const hero = environment.extensionHeroPosition();
    const at = {x: hero.x, y: hero.y};
    return catalogue.dispatch(event, event === 'hero_climb'
        ? {at, level: hero.level} : {from: at, to: {x, y}, level: hero.level});
}
