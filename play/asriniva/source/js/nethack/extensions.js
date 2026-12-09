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
function routeMethods(api, current) {
    return Object.fromEntries(Object.entries(api).map(([name,value]) => [name,
        typeof value === 'function' ? (...args) => current()[name](...args)
            : routeMethods(value, () => current()[name])]));
}

function installSessionScope(scope, selected, namespaces) {
    const apiFor = id => routeMethods(scope.hosts.get(id), () => scope.hosts.get(id));
    return installExtensions(selected,namespaces,apiFor,(...args) => scope.recordStateWrite(...args));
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
        get installed() { return installed; },
        dispatch: (event, payload) => game?.dispatch(event, payload),
        captureCommand: () => game?.captureCommand(),
        exportState: () => installed?.exportState(),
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
        if (choice.description) role.add_menu_str(win, '    ' + choice.description);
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
    const hero = catalogue.installed.apis.values().next().value.hero();
    const at = {x: hero.x, y: hero.y};
    return catalogue.dispatch(event, event === 'hero_climb'
        ? {at, level: hero.level} : {from: at, to: {x, y}, level: hero.level});
}
