import { callbackArguments, callbackPlayback, recordedAsyncActions } from './extension-callback-history.js';
import { replayBuilder } from './extension-build.js';
import { extensionGame } from './extension-game.js';
import { installExtensions } from './extension-state.js';
export { buildExtensionImports } from './extension-loader.js';

const moduleId = /^[a-z][a-z0-9_-]{1,31}$/;
const sourcePath = /^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.mjs$/;

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readManifest(record) {
    const fail = rule => { throw new TypeError(`Extension ${record?.id ?? '(unnamed)'}: ${rule}`); };
    if (!isObject(record) || Object.keys(record).sort().join(' ') !== 'entry files id')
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
    if (!isObject(manifest)) fail('expected manifest object');
    const required = ['id', 'entry', 'name', 'description', 'version', 'defaultEnabled'];
    for (const key of required) if (!Object.hasOwn(manifest, key)) fail('missing ' + key);
    for (const key of Object.keys(manifest)) {
        if (![...required, 'replaces', 'adds'].includes(key)) fail('unexpected ' + key);
    }
    if (manifest.id !== record.id || manifest.entry !== record.entry) fail('id or entry disagrees with record');
    if (!Number.isSafeInteger(manifest.version) || manifest.version < 1) fail('invalid version');
    if (typeof manifest.name !== 'string' || !/^[ -~]{1,60}$/.test(manifest.name)) fail('invalid name');
    if (typeof manifest.description !== 'string' || !/^[ -~]{0,160}$/.test(manifest.description)) fail('invalid description');
    if (typeof manifest.defaultEnabled !== 'boolean') fail('invalid defaultEnabled');
    if (Object.hasOwn(manifest, 'adds')) fail('unsupported added branch ' + manifest.adds);
    if (Object.hasOwn(manifest, 'replaces') && manifest.replaces !== 'sokoban') fail('unsupported branch ' + manifest.replaces);
    return Object.freeze(manifest);
}

// An installed module may retain either the API or an individual method.
// Route both to the native game currently replaying this session.
const recordedHosts = new Set(['hero', 'moves', 'objects_at', 'monsters', 'monsterAt', 'monster.current', 'monster.inventory', 'map.getmap', 'map.isLit', 'map.permuteRectangles', 'rn2', 'displayRn2', 'markPrize', ...recordedAsyncActions]);

// Creation accepts named types. Monster specs can also contain booleans and inventory records.
function plainArguments(value, method, depth = 0) {
    if (typeof value === 'string') return method !== 'map.permuteRectangles';
    if (typeof value === 'boolean') return method === 'monster.create' || method === 'des.trap';
    if (typeof value === 'number') return Number.isSafeInteger(value) && !Object.is(value, -0);
    if (!value || typeof value !== 'object' || depth >= (method === 'monster.create' ? 4 : 3)) return false;
    const array = Array.isArray(value);
    if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return false;
    const keys = Reflect.ownKeys(value);
    if (array && keys.length !== value.length + 1) return false;
    return keys.every((key, i) => {
        if (array && key === 'length') return true;
        const field = Object.getOwnPropertyDescriptor(value, key);
        return typeof key === 'string' && (!array || key === String(i)) && field.enumerable
            && plainArguments(field.value, method, depth + 1);
    });
}

function routeMethods(api, current, scope, id, prefix = '') {
    return Object.fromEntries(Object.entries(api).map(([name, value]) => {
        const method = prefix + name;
        if (typeof value !== 'function')
            return [name, routeMethods(value, () => current()[name], scope, id, method + '.')];
        const known = recordedHosts.has(method), asynchronous = recordedAsyncActions.includes(method);
        const structured = ['map.permuteRectangles', 'createObject', 'transfer', 'monster.create', 'des.trap'].includes(method);
        return [name, (...args) => {
            if (!scope.playback && !scope.history?.recording) return current()[name](...args);
            const supported = known && (structured ? plainArguments(args, method)
                : method === 'monster.transfer' ? args.length === 4 && typeof args[1] === 'string'
                    && [args[0],args[2],args[3]].every(n => Number.isSafeInteger(n) && !Object.is(n,-0))
                : method === 'monster.name' || method === 'sendObject' ? args.length === 2 && Number.isSafeInteger(args[0]) && !Object.is(args[0], -0) && typeof args[1] === 'string'
                : method === 'monster.remove' ? Number.isSafeInteger(args[0]) && !Object.is(args[0], -0)
                    && (args.length === 1 || args.length === 2 && typeof args[1] === 'boolean')
                : method === 'setLock' ? Number.isSafeInteger(args[0]) && !Object.is(args[0], -0) && typeof args[1] === 'string'
                    && (args.length === 2 || args.length === 3 && (args[2] === null || typeof args[2] === 'boolean'))
                : ['pline','yn','passage'].includes(method) ? args.length === 1 && typeof args[0] === 'string'
                : args.every(arg => arg === null || (typeof arg === 'string' && ['map.setDescription','map.setStructure','map.setTerrain'].includes(method))
                    || Number.isSafeInteger(arg) && !Object.is(arg, -0)));
            if (scope.playback) {
                if (!supported) scope.playback.unsupported();
                const result = scope.playback.consume(id, method, callbackArguments(method, args));
                return asynchronous ? Promise.resolve(result) : result;
            }
            if (!supported) scope.history?.discard();
            const permutation = method === 'map.permuteRectangles' && scope.history.recording;
            let result;
            try { result = current()[name](...args); }
            catch (error) { scope.history.discard(); throw error; }
            // An animated permutation can suspend to acknowledge the previous message.
            if (permutation && result instanceof Promise) {
                const original = structuredClone(args);
                result.then(value => {
                    if (scope.history.recording === permutation) scope.history.host(id, method, original, value, true);
                }, () => {});
            } else if (supported && !asynchronous) scope.history?.host(id, method, args, result);
            return result;
        }];
    }));
}

function installSessionScope(scope, selected, namespaces) {
    const apiFor = id => routeMethods(scope.hosts.get(id), () => scope.hosts.get(id), scope, id);
    return installExtensions(selected,namespaces,apiFor,(...args) => scope.recordStateWrite?.(...args),
        (id, method, key, value) => {
            if (!scope.installed) return;
            // A second listener keeps the native event boundary. Replay its registration in order.
            if (method === 'on' && !(scope.installed.hasListeners(key) && (scope.playback || scope.history?.recording))) {
                scope.dynamicRegistration = true;
                if (scope.playback) scope.playback.unsupported();
                scope.history?.discard();
            } else if (scope.playback) scope.playback.consume(id, method, key, value);
            else scope.history?.note(id, method, key, value);
        });
}

export function createExtensionCatalogue(modules = []) {
    if (!Array.isArray(modules)) throw new TypeError('jsModules must be an array');
    const records = structuredClone(modules);
    const choices = records.map(readManifest);
    const byId = new Map(choices.map(choice => [choice.id, choice]));
    if (byId.size !== choices.length) throw new TypeError('Duplicate extension id');
    let enabled, installed, game, explicit = false;

    function select(ids, report) {
        enabled = new Set();
        const branches = new Map();
        for (const id of ids) {
            const choice = byId.get(id);
            if (!choice) report?.(`mods: no extension named '${id}'`);
            else if (!enabled.has(id)) {
                if (choice.replaces && branches.has(choice.replaces)) {
                    report?.(`mods: '${id}' replaces the same branch as '${branches.get(choice.replaces)}'`);
                } else {
                    enabled.add(id);
                    if (choice.replaces) branches.set(choice.replaces, id);
                }
            }
        }
    }

    const defaults = choices.filter(choice => choice.defaultEnabled).map(choice => choice.id);
    select(defaults);
    return {
        choices,
        install(namespaces, environment, scope) {
            if (environment.memory) game = extensionGame(environment,scope);
            const selected = choices.filter(choice => enabled.has(choice.id));
            if (!scope) installed = installExtensions(selected,namespaces,game?.apiFor,game?.recordStateWrite);
            else {
                scope.recordStateWrite = game.recordStateWrite;
                scope.hosts = new Map(selected.map(({id}) => [id,game.apiFor(id,namespaces.get(id).content?.namespace ?? null)]));
                if (scope.installed) {
                    scope.reset();
                    installed = scope.installed;
                } else {
                    installed = installSessionScope(scope,selected,namespaces);
                    scope.installed = installed;
                    scope.reset = installed.captureCommand();
                }
            }
            return installed;
        },
        async reconstruct(scope, namespaces, entries, initial) {
            const fresh = {selection: scope.selection, entries, namespaces, hosts: scope.hosts,
                playback: callbackPlayback(), history: scope.history};
            const selected = choices.filter(choice => enabled.has(choice.id));
            const store = fresh.installed = installSessionScope(fresh, selected, namespaces);
            fresh.playback.finish();
            fresh.reset = store.captureCommand();
            if (initial) store.restoreState(initial);
            for (const entry of entries) {
                fresh.playback.start(entry);
                const result = entry.key.startsWith('level:') ? await replayBuilder(store, entry, fresh.playback)
                    : await store.dispatch(entry.key.slice(6), entry.callback.payload);
                fresh.playback.finish();
                if (result !== entry.value.result) fresh.playback.unsupported();
            }
            if (JSON.stringify(store.exportState()) !== JSON.stringify(installed.exportState()))
                fresh.playback.unsupported();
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
        enabledConfig: () => structuredClone(records.filter(record => enabled.has(record.id))),
        optionValue: () => choices.filter(choice => enabled.has(choice.id)).map(choice => choice.id).join(' ') || 'none',
        get optionWasSet() { return explicit; },
        parseOption(text, report) {
            const match = /^(!?mods)(?:\s*[:=]\s*(.*))?$/i.exec(text);
            if (!match) return false;
            const ids = (match[2] ?? '').toLowerCase().split(/[ +]+/).filter(Boolean);
            explicit = match[1][0] !== '!' && ids.length > 0;
            if (!explicit) select(defaults);
            else select(ids.length === 1 && ids[0] === 'none' ? [] : ids, report);
            return true;
        },
        selectFromMenu(ids) {
            const selected = new Set(ids);
            const inOrder = choices.map(choice => choice.id).filter(id => selected.has(id));
            select([...inOrder.filter(id => !enabled.has(id)), ...inOrder.filter(id => enabled.has(id))]);
        }
    };
}

export function showExtensionMenu(environment, role) {
    const catalogue = environment.extensions;
    if (!catalogue?.choices.length) return false;
    const { memory, ctypes } = environment;
    const shadow = environment.requireGlobal('nomux_buf');
    const screen = memory.HEAPU8.slice(shadow, shadow + 24 * 80 * 4);
    const display = Number(memory.view.getBigUint64(environment.requireGlobal('ttyDisplay'), true));
    const field = name => ctypes.locate('struct DisplayDesc', display, name).at;
    const x = memory.view.getInt16(field('curx'), true), y = memory.view.getInt16(field('cury'), true);
    environment.resolve('term_clear_screen')();
    const win = role.create_nhwindow(role.NHW_MENU);
    role.start_menu(win, role.MENU_BEHAVE_STANDARD);
    role.add_menu_str(win, 'Selected extensions are enabled for this game.');
    role.add_menu_str(win, '');
    const identifier = role.anythingLocal();
    catalogue.choices.forEach((choice, i) => {
        identifier.a_int = i + 1;
        role.add_menu(win, role.nulGlyphInfo(), identifier, i < 26 ? 97 + i : 0, 0,
            role.ATR_NONE, role.NO_COLOR, choice.name, catalogue.isEnabled(choice.id) ? role.MENU_ITEMFLAGS_SELECTED : 0);
        let description = choice.description;
        while (description.length > 72) {
            const space = description.lastIndexOf(' ', 72);
            const end = space > 0 ? space : 72;
            role.add_menu_str(win, '    ' + description.slice(0, end));
            description = description.slice(space > 0 ? end + 1 : end);
        }
        if (description) role.add_menu_str(win, '    ' + description);
    });
    role.end_menu(win, 'Enable which game extensions?');
    const selected = role.menuPointerLocal();
    const count = role.select_menu(win, role.PICK_ANY, selected);
    if (count >= 0) catalogue.selectFromMenu(Array.from({ length: count },
        (_, i) => catalogue.choices[selected.value[i].item.a_int - 1].id));
    if (selected.value) role.free(selected.value);
    role.destroy_nhwindow(win);
    memory.HEAPU8.set(screen, shadow);
    memory.view.setInt16(field('curx'), x, true);
    memory.view.setInt16(field('cury'), y, true);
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
