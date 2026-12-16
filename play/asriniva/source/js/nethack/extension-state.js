import assets from './game-assets-manifest.json' with {type:'json'};

// Native names from dungeon.lua, including prototypes with numbered variants.
const nativeLevels = new Set(('rogue oracle bigrm medusa castle valley sanctum juiblex baalz asmodeus '
    + 'wizard1 wizard2 wizard3 orcus fakewiz1 fakewiz2 minetn minend x-strt x-loca x-goal '
    + 'soko1 soko2 soko3 soko4 knox tower1 tower2 tower3 astral water fire air earth dummy tut-1 tut-2 '
    + 'minefill hellfill').split(' '));
for (const {path} of assets.files) {
    const variant = /^(.+)-\d+\.lua$/.exec(path);
    if (variant && nativeLevels.has(variant[1])) nativeLevels.add(path.slice(0, -4));
}

function cloneValue(value) {
    if (Array.isArray(value) && !value.length) return [];
    return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

function cloneStateValue(value) {
    if (value == null) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value || 0 : null;
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    // JSON invokes getters and toJSON before the replacer. Bound that traversal
    // even when the engine uses a recursive serializer for these objects.
    const depths = new WeakMap();
    const text = JSON.stringify(value, function (key, child) {
        if (child && typeof child === 'object') {
            const depth = (depths.get(this) ?? 4) + 1;
            if (depth > 256) throw new TypeError('Extension state exceeds 256 levels');
            depths.set(child, depth);
        }
        return child;
    });
    return text === '[]' ? [] : JSON.parse(text);
}

function validate(value, depth) {
    if (depth > 256) throw new TypeError('Extension state exceeds 256 levels');
    if (typeof value === 'string' && value.length > 1048576) {
        let points = 0;
        for (let i = 0; i < value.length; i++) {
            if (++points > 1048576) throw new TypeError('Extension state string too long');
            if (value.codePointAt(i) > 0xffff) i++;
        }
    }
    if (value === null || typeof value !== 'object') return;
    for (const key of Object.keys(value)) validateMember(key, value[key], depth);
}

function validateMember(key, child, depth) {
    if (key === '__proto__' || (key === 'constructor' && child && Object.hasOwn(child, 'prototype')))
        throw new TypeError('Invalid extension state member ' + key);
    validate(key, depth);
    validate(child, depth + 1);
}

const admissions = new Set(['cmd_before','hero_step','hero_kick','hero_climb','pick_lock','monster_action',
    'monster_attack_hero','attack_monster','hero_attack_monster']);
const handled = new Set(['chat','monster_lifesave']);
const notifications = new Set(['hero_bump','pickup','monster_killed','level_leave','level_travel','end_turn']);
const branchFields = new Set(['id','nativeRole','displayName','rulesName','conducts','direction','levels']);
const levelFields = new Set(['id','displayName','completionState','waterNames','stashState','floatState','reflectionState','build']);
const branchId = /^[a-z][a-z0-9-]{1,31}$/;
const displayName = value => typeof value === 'string' && /^[ -~]{1,40}$/.test(value);

function validWaterName(entry) {
    if (typeof entry?.name !== 'string' || !/^[a-z][a-z ]{0,29}$/.test(entry.name)) return false;
    const area = entry.area;
    if (area === undefined) return true;
    if (!Array.isArray(area) || area.length !== 4 || !area.every(Number.isInteger)) return false;
    const [x1,y1,x2,y2] = area;
    return x1 >= 0 && x1 <= x2 && x2 < 80 && y1 >= 0 && y1 <= y2 && y2 < 21;
}

// Rebuilt callback installations can share these maps and restore each other's checkpoints.
const checkpointValues = new WeakSet();
export function installExtensions(choices, namespaces, host, recordStateWrite, observeState) {
    const levelPrototypes = new Map();
    const hooks = new Map(), definitions = new Map(), builders = new Map(), notices = [];
    let states = new Map();
    const types = { object: new Map(), monster: new Map(), artifact: new Map() };
    let entities = { object: new Map(), monster: new Map(), artifact: new Map() };
    const apis = new Map();
    function readState(id, key) {
        const data = states.get(id);
        return Object.hasOwn(data, key) ? data[key] : undefined;
    }
    // Each value is already a private JSON copy. Detach the module's keys on its first write after capture.
    function writeState(id, key, value) {
        const data = states.get(id), previous = data[key];
        if (Object.hasOwn(data, key) && (Object.is(previous, value) ||
            (Array.isArray(value) && !value.length && Array.isArray(previous) && !previous.length))) return;
        if (checkpointValues.has(data)) states.set(id, { ...data, [key]: value });
        else data[key] = value;
    }
    const modules = [], objectTypes = [], monsterTypes = [], artifactTypes = [];
    const owners = new Set(), segments = /^[a-z][a-z0-9_]{1,31}$/;
    for (const [moduleIndex, { id, version, replaces }] of choices.entries()) {
        const ns = namespaces.get(id);
        if (typeof ns?.install !== 'function') throw new TypeError(id + ': missing install(api)');
        const namespace = ns.content?.namespace ?? null;
        if (namespace !== null && (typeof namespace !== 'string' || !segments.test(namespace) || owners.has(namespace)))
            throw new TypeError(id + ': invalid or duplicate namespace');
        if (namespace !== null) owners.add(namespace);
        modules.push({id, version, namespace});
        for (const [kind, records] of [['objects',objectTypes],['monsters',monsterTypes],['artifacts',artifactTypes]]) {
            for (const type of ns.content?.[kind] ?? []) {
                const [prefix, name, extra] = typeof type.id === 'string' ? type.id.split(':') : [];
                if (prefix !== namespace || !segments.test(name ?? '') || extra !== undefined ||
                    records.some(record => record.key === 'mod:' + type.id))
                    throw new TypeError(id + ': invalid or duplicate ' + kind + ' id ' + type.id);
                types[{objects:'object',monsters:'monster',artifacts:'artifact'}[kind]].set('mod:' + type.id, {...type});
                records.push({ key: 'mod:' + type.id, ...(kind !== 'artifacts' && { like: type.like }) });
            }
        }
        if (replaces && ns.definition?.nativeRole !== replaces)
            throw new TypeError(id + ': definition does not match replaces');
        if (ns.definition !== undefined) {
            if (!ns.definition || Object.keys(ns.definition).some(key => !branchFields.has(key))
                || typeof ns.definition.id !== 'string' || !branchId.test(ns.definition.id)
                || !displayName(ns.definition.displayName) || (ns.definition.rulesName !== undefined && !displayName(ns.definition.rulesName)))
                throw TypeError(id + ': invalid Sokoban definition');
            const { nativeRole, direction, levels } = ns.definition;
            if (nativeRole !== 'sokoban' || direction !== 'up' || !Array.isArray(levels) || levels.length < 1 || levels.length > 5)
                throw new TypeError(id + ': invalid Sokoban definition');
            const ids = new Set();
            const progressKeys = new Set();
            function registerProgressKey(key, field) {
                if (typeof key !== 'string' || !segments.test(key) || progressKeys.has(key))
                    throw TypeError(id + ': invalid or duplicate ' + field);
                progressKeys.add(key);
            }
            if (ns.definition.conducts !== undefined) {
                const conducts = ns.definition.conducts;
                if (!Array.isArray(conducts) || conducts.length > 4) throw TypeError(id + ': invalid conducts');
                for (const conduct of conducts) {
                    registerProgressKey(conduct?.state, 'conduct state');
                    if (typeof conduct.text !== 'string' || !/^[ -~]{1,60}$/.test(conduct.text))
                        throw TypeError(id + ': invalid conduct text');
                }
            }
            const stateKeys = {floatState:new Set(), reflectionState:new Set(), stashState:new Set()};
            for (const level of levels) {
                if (Object.keys(level).some(key => !levelFields.has(key)) || typeof level.id !== 'string' || !branchId.test(level.id)
                    || (level.displayName !== undefined && !displayName(level.displayName))
                    || ids.has(level.id) || nativeLevels.has(level.id) || typeof level.build !== 'function')
                    throw new TypeError(id + ': invalid level ' + level.id);
                ids.add(level.id);
                if (level.waterNames !== undefined && (!Array.isArray(level.waterNames) || !level.waterNames.length
                    || !Array.from(level.waterNames).every(validWaterName))) throw TypeError(id + ': invalid waterNames for ' + level.id);
                registerProgressKey(level.completionState, 'completionState');
                for (const [field, used] of Object.entries(stateKeys)) {
                    const key = level[field];
                    if (key === undefined) continue;
                    if (typeof key !== 'string' || !segments.test(key) || used.has(key))
                        throw TypeError(id + ': invalid or duplicate ' + field + ' for ' + level.id);
                    used.add(key);
                }
            }
            definitions.set(id, ns.definition);
            for (const [index,level] of levels.entries()) {
                const builder={moduleId:id, level};
                builders.set(level.id + '.lua', builder);
                if (level.id.length >= 15) {
                    // s_level.proto has room for 14 characters and a terminator.
                    const prototype='@floor'+index;
                    levelPrototypes.set(level.id,prototype);
                    builders.set(prototype+'.lua',builder);
                }
            }
        }
        if (ns.levels !== undefined) {
            if (!ns.levels || typeof ns.levels !== 'object' || Array.isArray(ns.levels))
                throw TypeError(id + ': invalid levels export');
            for (const [name, build] of Object.entries(ns.levels)) {
                if (!/^[A-Za-z0-9_-]{1,31}$/.test(name) || typeof build !== 'function')
                    throw TypeError(id + ': invalid special level ' + name);
                builders.set(name + '.lua', {moduleId:id, level:{id:name, build}});
            }
        }
        states.set(id, { __host_enabled: true });
        const api = Object.assign(Object.create(null), typeof host === 'function' ? host(id, namespace) : host, {
            state: {
                get(key) {
                    const stored = readState(id, key);
                    const value = stored !== null && typeof stored === 'object' ? cloneValue(stored) : stored;
                    observeState?.(id, 'get', key, value);
                    return value;
                },
                set(key, value) {
                    key = String(key);
                    const copy = cloneStateValue(value);
                    validateMember(key, copy, 4);
                    writeState(id, key, copy);
                    observeState?.(id, 'set', key, copy);
                    recordStateWrite?.(id,key,copy);
                }
            },
            on(event, callback) {
                observeState?.(id, 'on', event);
                if (typeof callback !== 'function' || !(admissions.has(event) || notifications.has(event)
                    || handled.has(event) || event === 'door_message' || event === 'object_used'))
                    throw new TypeError(id + ': invalid event registration ' + event);
                if (!hooks.has(event)) hooks.set(event, choices.map(() => []));
                hooks.get(event)[moduleIndex].push(callback);
            }
        });
        apis.set(id, api);
        ns.install(api);
        if (ns.notices !== undefined) {
            if (!Array.isArray(ns.notices)) throw TypeError(id + ': invalid notices');
            for (const notice of ns.notices) {
                if (typeof notice?.title !== 'string' || notice.title.length < 1 || notice.title.length > 60
                    || /[^ -~]/.test(notice.title) || typeof notice.text !== 'string'
                    || notice.text.split('\n').some(line => line.length > 79 || /[^ -~]/.test(line)))
                    throw TypeError(id + ': invalid license notice');
                notices.push({title: notice.title, text: notice.text});
            }
        }
    }
    const identities = { modules, objectTypes, monsterTypes, artifactTypes };
    const serializeState = () => JSON.stringify({ ...identities, moduleState: Object.fromEntries(states) });
    return {
        serializeState,
        definitions, builders, levelPrototypes, notices, apis, identities, readState, writeState,
        shareCommandState(target) { target.useCommandState(states, entities); },
        useCommandState(maps, labels) { states = maps; entities = labels; },
        hasListeners: event => hooks.has(event),
        type(group, key) { return types[group]?.get(key); },
        baseKey(group, key) { return types[group]?.get(key)?.like; },
        entityType(group, id) { return entities[group]?.get(String(id)); },
        setEntityType(group, id, key) {
            if (!types[group]?.has(key)) throw new TypeError('Unknown extension ' + group + ' ' + key);
            if (checkpointValues.has(entities[group])) entities[group] = new Map(entities[group]);
            entities[group].set(String(id), key);
        },
        captureCommand() {
            const saved = new Map(states), labels = {...entities};
            for (const data of saved.values()) checkpointValues.add(data);
            for (const map of Object.values(labels)) checkpointValues.add(map);
            return () => {
                for (const [id, value] of saved) states.set(id, value);
                Object.assign(entities, labels);
            };
        },
        exportState() {
            return modules.length ? JSON.parse(serializeState()) : undefined;
        },
        restoreState(saved, {builderReplay = false} = {}) {
            const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
                ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
            for (const key of Object.keys(identities)) {
                if (JSON.stringify(sorted(saved?.[key] ?? [])) !== JSON.stringify(sorted(identities[key])))
                    throw new TypeError('Invalid saved extension identities: ' + key);
            }
            const replacements = Object.entries(saved?.moduleState ?? {});
            if (replacements.length !== modules.length) throw new TypeError('Invalid saved module state count');
            for (const [id, data] of replacements) {
                const module = modules.find(item => item.id === id);
                if (!module || (!builderReplay && data?.__host_enabled !== true)) throw new TypeError('Invalid saved module ' + id);
                if (Object.hasOwn(data, 'schema_version') && data.schema_version !== module.version)
                    throw new TypeError(id + ': saved version ' + data.schema_version + ', installed ' + module.version);
                validate(data, 4);
            }
            for (const [id, data] of replacements) states.set(id, cloneValue(data));
        },
        async dispatch(event, payload) {
            for (const listeners of hooks.get(event) ?? []) {
                for (const handler of listeners) {
                    const result = await handler(typeof payload === 'string' ? payload
                        : event === 'end_turn' ? {...payload} : structuredClone(payload));
                    if ((admissions.has(event) && result === false) || (event === 'cmd_before' && result === 'handled')
                        || (handled.has(event) && result === true) || (event === 'door_message' && typeof result === 'string' && result)
                        || (event === 'object_used' && ['apply','dip','invoke','read'].includes(payload?.how)
                            && (result === true || result === 'used_up'))) return result;
                }
            }
        }
    };
}
