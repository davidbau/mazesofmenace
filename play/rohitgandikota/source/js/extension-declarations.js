// phase2/extensions/API.md:175-191,529-1118, install-time declarations.
import { SPECIAL_LEVELS } from './dat/levels.js';
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const stateKey = /^[a-z][a-z0-9_]{1,31}$/;
const levelId = /^[a-z][a-z0-9-]{1,31}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.length >= 1
    && value.length <= max && /^[\x20-\x7e]+$/.test(value);
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);

function invalid(id, reason) { throw new TypeError(`extension '${id}': ${reason}`); }

function fields(value, names, id, label) {
    if (!object(value)) invalid(id, `${label} must be an object`);
    for (const key of Reflect.ownKeys(value))
        if (!names.includes(key)) invalid(id, `${label}: unknown field ${String(key)}`);
}

function definition(choice, input) {
    const id = choice.id;
    fields(input, ['id', 'nativeRole', 'displayName', 'rulesName', 'conducts',
                   'direction', 'levels'], id, 'definition');
    if (!matches(input.id, levelId) || !text(input.displayName, 40))
        invalid(id, 'invalid definition id or displayName');
    if (input.nativeRole !== 'sokoban' || input.direction !== 'up')
        invalid(id, 'only an upward Sokoban replacement is supported');
    if (choice.replaces && choice.replaces !== input.nativeRole)
        invalid(id, 'definition disagrees with module.json replaces');
    if (own(input, 'rulesName') && !text(input.rulesName, 40))
        invalid(id, 'invalid rulesName');
    if (!Array.isArray(input.levels) || input.levels.length < 1 || input.levels.length > 5)
        invalid(id, 'Sokoban needs one to five levels');
    const seenLevels = new Set(), states = new Set();
    const seen = { stashState: new Set(), floatState: new Set(), reflectionState: new Set() };
    const result = { ...input, levels: input.levels.map(level => {
        fields(level, ['id', 'displayName', 'completionState', 'waterNames',
                       'stashState', 'floatState', 'reflectionState', 'build'], id, 'level');
        if (!matches(level.id, levelId) || seenLevels.has(level.id))
            invalid(id, 'invalid or duplicate level id');
        if (own(SPECIAL_LEVELS, level.id)) invalid(id, 'branch level id names a native special level');
        seenLevels.add(level.id);
        if (typeof level.build !== 'function') invalid(id, 'level build must be a function');
        if (own(level, 'displayName') && !text(level.displayName, 40))
            invalid(id, 'invalid level displayName');
        if (!matches(level.completionState, stateKey) || states.has(level.completionState))
            invalid(id, 'invalid or duplicate completionState');
        states.add(level.completionState);
        const copy = { ...level };
        for (const key of Object.keys(seen)) if (own(level, key)) {
            if (!matches(level[key], stateKey) || seen[key].has(level[key]))
                invalid(id, `invalid or duplicate ${key}`);
            seen[key].add(level[key]);
        }
        if (own(level, 'waterNames')) {
            if (!Array.isArray(level.waterNames) || !level.waterNames.length)
                invalid(id, 'waterNames must be a nonempty array');
            copy.waterNames = level.waterNames.map(water => {
                fields(water, ['name', 'area'], id, 'waterNames entry');
                if (typeof water.name !== 'string' || !/^[a-z][a-z ]{0,29}$/.test(water.name))
                    invalid(id, 'invalid water name');
                if (!own(water, 'area')) return { name: water.name };
                const a = water.area;
                if (!Array.isArray(a) || a.length !== 4 || !a.every(Number.isInteger)
                    || a[0] < 0 || a[0] > a[2] || a[2] > 79
                    || a[1] < 0 || a[1] > a[3] || a[3] > 20)
                    invalid(id, 'invalid water area');
                return { name: water.name, area: [...a] };
            });
        }
        return copy;
    }) };
    if (own(input, 'conducts')) {
        if (!Array.isArray(input.conducts) || input.conducts.length > 4)
            invalid(id, 'conducts must contain at most four entries');
        result.conducts = input.conducts.map(conduct => {
            fields(conduct, ['state', 'text'], id, 'conduct');
            if (!matches(conduct.state, stateKey) || states.has(conduct.state) || !text(conduct.text, 60))
                invalid(id, 'invalid or duplicate conduct state/text');
            states.add(conduct.state);
            return { ...conduct };
        });
    }
    return result;
}

export function createExtensionRegistry() {
    return { modules: [], objects: [], monsters: [], artifacts: [],
             definitions: [], levels: new Map(), notices: [] };
}

// The loader calls this once per enabled module, in configured order. Native
// type construction follows every install; bad templates fail at that stage.
export function registerExtensionModule(registry, choice, namespace, api) {
    const id = choice.id;
    if (registry.modules.some(module => module.id === id)) invalid(id, 'already installed');
    let contentNamespace = null;
    if (own(namespace, 'content')) {
        const content = namespace.content;
        fields(content, ['namespace', 'objects', 'monsters', 'artifacts'], id, 'content');
        if (typeof content.namespace !== 'string' || !stateKey.test(content.namespace))
            invalid(id, 'invalid content namespace');
        contentNamespace = content.namespace;
        for (const kind of ['objects', 'monsters', 'artifacts']) {
            const specs = kind === 'artifacts' && !own(content, kind) ? [] : content[kind];
            if (!Array.isArray(specs)) invalid(id, `content.${kind} must be an array`);
            for (const spec of specs) {
                if (!object(spec) || typeof spec.id !== 'string'
                    || !spec.id.startsWith(contentNamespace + ':')
                    || !stateKey.test(spec.id.slice(contentNamespace.length + 1)))
                    invalid(id, `invalid ${kind} content id`);
                const previous = registry[kind].find(item => item.spec.id === spec.id);
                if (previous) {
                    if (JSON.stringify(previous.spec) !== JSON.stringify(spec))
                        invalid(id, `conflicting type ${spec.id}`);
                    if (!previous.owners.includes(id)) previous.owners.push(id);
                } else {
                    registry[kind].push({ owners: [id], spec: structuredClone(spec) });
                }
            }
        }
    }
    let branch = null;
    if (own(namespace, 'definition')) {
        branch = definition(choice, namespace.definition);
        if (registry.definitions.some(item => item.definition.nativeRole === branch.nativeRole))
            invalid(id, `duplicate enabled replacement for ${branch.nativeRole}`);
        registry.definitions.push({ owner: id, definition: branch });
    } else if (choice.replaces) {
        invalid(id, 'module.json replaces requires a definition');
    }
    if (own(namespace, 'levels')) {
        if (!object(namespace.levels)) invalid(id, 'levels must be an object');
        for (const name of Reflect.ownKeys(namespace.levels)) {
            if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,31}$/.test(name)
                || typeof namespace.levels[name] !== 'function')
                invalid(id, 'invalid native special-level builder');
            registry.levels.set(name, { owner: id, build: namespace.levels[name] });
        }
    }
    if (typeof namespace.install !== 'function') invalid(id, 'install must be a function');
    const installed = namespace.install(api);
    if (installed && typeof installed.then === 'function')
        invalid(id, 'install must be synchronous');
    if (own(namespace, 'notices')) {
        if (!Array.isArray(namespace.notices)) invalid(id, 'notices must be an array');
        for (const notice of namespace.notices) {
            fields(notice, ['title', 'text'], id, 'notice');
            if (!text(notice.title, 60) || typeof notice.text !== 'string'
                || !/^[\x20-\x7e\n]*$/.test(notice.text)
                || notice.text.split('\n').some(line => line.length > 79))
                invalid(id, 'invalid license notice');
            registry.notices.push({ owner: id, title: notice.title, text: notice.text });
        }
    }
    const module = { id, version: choice.version, namespace: contentNamespace };
    registry.modules.push(module);
    return module;
}
