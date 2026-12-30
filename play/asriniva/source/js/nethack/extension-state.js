import { sameJson, fitsText } from './livesnap-state.js';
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

const emptyArray = value => Array.isArray(value) && !value.length;

function cloneValue(value) {
    if (!value || typeof value !== 'object') return value;
    return emptyArray(value) ? [] : JSON.parse(JSON.stringify(value));
}

function cloneStateValue(value) {
    if (value == null) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value || 0 : null;
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    // JSON invokes getters and toJSON before the replacer. Bound that traversal
    // even when the engine uses a recursive serializer for these objects.
    const ancestors = [];
    const text = JSON.stringify(value, function (key, child) {
        if (child && typeof child === 'object') {
            while (ancestors.length && ancestors.at(-1) !== this) ancestors.pop();
            checkDepth(ancestors.push(child) + 4);
        }
        return child;
    });
    return text === '[]' ? [] : JSON.parse(text);
}

const MAX_STATE_DEPTH = 256;
const MAX_STATE_STRING_BYTES = 1048576;
const MAX_BRANCH_LEVELS = 5;
const MAX_CONDUCTS = 4;
const MAX_TITLE_LENGTH = 60;
const MAX_NOTICE_LINE_LENGTH = 79;
// s_level.proto holds 14 characters and a terminator.
const MAX_LEVEL_PROTOTYPE_LENGTH = 14;
const MAP_COLUMNS = 80, MAP_ROWS = 21;

function checkDepth(depth) {
    if (depth > MAX_STATE_DEPTH) throw new TypeError('Extension state exceeds 256 levels');
}

function validate(value, depth) {
    checkDepth(depth);
    if (typeof value === 'string' && !fitsText(value, MAX_STATE_STRING_BYTES))
        throw new TypeError('Extension state string too long');
    if (value === null || typeof value !== 'object') return;
    for (const key of Object.keys(value)) validateMember(key, value[key], depth);
}

function validateMember(key, child, depth) {
    if (key === '__proto__' || (key === 'constructor' && child && Object.hasOwn(child, 'prototype')))
        throw new TypeError('Invalid extension state member ' + key);
    validate(key, depth);
    validate(child, depth + 1);
}

// API.md section 3: each hook ends its listener loop by one of four rules.
const firstFalseStops = new Set(['cmd_before','hero_step','hero_kick','hero_climb','pick_lock','monster_action',
    'monster_attack_hero','attack_monster','hero_attack_monster']);
const firstTrueStops = new Set(['chat','monster_lifesave']);
const firstStringStops = new Set(['door_message']);
const everyListenerRuns = new Set(['hero_bump','pickup','monster_killed','level_leave','level_travel','end_turn']);
const objectUsedStoppingHows = ['apply','dip','invoke','read'];
const events = new Set([...firstFalseStops,...firstTrueStops,...firstStringStops,'object_used',...everyListenerRuns]);

function stopsListenerLoop(event, payload, result) {
    if (firstFalseStops.has(event) && result === false) return true;
    if (event === 'cmd_before' && result === 'handled') return true;
    if (firstTrueStops.has(event) && result === true) return true;
    if (firstStringStops.has(event) && typeof result === 'string' && result) return true;
    if (event === 'object_used' && objectUsedStoppingHows.includes(payload?.how))
        return result === true || result === 'used_up';
    return false;
}

const fieldsOnly = (row, keys) => Object.keys(row).every(key => keys.includes(key));
const branchId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{1,31}$/.test(id);
export function printable(value, max = 40, min = 1) {
    return typeof value === 'string' && value.length >= min && value.length <= max && !/[^ -~]/.test(value);
}

function validWaterName(entry) {
    if (typeof entry?.name !== 'string' || !/^[a-z][a-z ]{0,29}$/.test(entry.name)) return false;
    const area = entry.area;
    if (area === undefined) return true;
    if (!Array.isArray(area) || area.length !== 4 || !area.every(Number.isInteger)) return false;
    const [x1,y1,x2,y2] = area;
    return x1 >= 0 && x1 <= x2 && x2 < MAP_COLUMNS && y1 >= 0 && y1 <= y2 && y2 < MAP_ROWS;
}

// Rebuilt callback installations can share module data and restore each other's checkpoints.
const checkpointValues = new WeakSet();
export function installExtensions(choices, namespaces, host, recordStateWrite, observeState) {
    const levelPrototypes = new Map();
    const hooks = new Map(), definitions = new Map(), builders = new Map(), notices = [];
    const types = { object: new Map(), monster: new Map(), artifact: new Map() };
    let store = { data: Object.create(null) };
    const apis = new Map(), declarations = new Map();
    function readState(id, key) {
        const data = store.data[id];
        return Object.hasOwn(data, key) ? data[key] : undefined;
    }
    // Each value is already a private JSON copy. Detach the module's keys on its first write after capture.
    function writeState(id, key, value) {
        const data = store.data[id], previous = data[key];
        if (Object.hasOwn(data, key) && (Object.is(previous, value) ||
            (emptyArray(value) && emptyArray(previous)))) return;
        store.restore = undefined;
        if (checkpointValues.has(data)) store.data[id] = { ...data, [key]: value };
        else data[key] = value;
    }
    const modules = [], identities = { modules, objectTypes:[], monsterTypes:[], artifactTypes:[] };
    const segment = id => typeof id === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(id);
    for (const [moduleIndex, { id, version, replaces }] of choices.entries()) {
        function fail(reason) { throw new TypeError(id + ': ' + reason); }
        const ns = namespaces.get(id);
        if (typeof ns?.install !== 'function') fail('missing install(api)');
        const namespace = ns.content?.namespace ?? null;
        if (ns.content !== undefined && !segment(namespace)) fail('invalid namespace');
        modules.push({id, version, namespace});
        const declared = {};
        declarations.set(id, declared);
        for (const [kind, registry] of Object.entries(types)) {
            const seen = new Set();
            declared[kind] = seen;
            for (const type of ns.content?.[kind + 's'] ?? []) {
                const key = 'mod:' + type.id;
                const [prefix, name, extra] = typeof type.id === 'string' ? type.id.split(':') : [];
                if (prefix !== namespace || !segment(name) || extra !== undefined || seen.has(key))
                    fail('invalid or duplicate ' + kind + 's id ' + type.id);
                seen.add(key);
                if (registry.has(key)) {
                    if (!sameJson(registry.get(key), type))
                        fail('conflicting ' + kind + 's id ' + type.id);
                    continue;
                }
                registry.set(key, {...type});
                identities[kind + 'Types'].push({ key, ...(kind !== 'artifact' && { like: type.like }) });
            }
        }
        const definition = ns.definition;
        if (replaces && definition?.nativeRole !== replaces)
            fail('definition does not match replaces');
        if (definition !== undefined) {
            const { nativeRole, direction, levels, conducts, rulesName } = definition ?? {};
            if (nativeRole !== 'sokoban' || direction !== 'up' || !Array.isArray(levels) || !levels.length
                || levels.length > MAX_BRANCH_LEVELS
                || !fieldsOnly(definition, ['id','nativeRole','displayName','rulesName','conducts','direction','levels'])
                || !branchId(definition.id)
                || !printable(definition.displayName) || (rulesName !== undefined && !printable(rulesName)))
                fail('invalid Sokoban definition');
            const ids = new Set();
            const progressKeys = new Set();
            function registerKey(key, field, used = progressKeys) {
                if (!segment(key) || used.has(key))
                    fail('invalid or duplicate ' + field);
                used.add(key);
            }
            if (conducts !== undefined) {
                if (!Array.isArray(conducts) || conducts.length > MAX_CONDUCTS) fail('invalid conducts');
                for (const conduct of conducts) {
                    registerKey(conduct?.state, 'conduct state');
                    if (!printable(conduct.text, MAX_TITLE_LENGTH))
                        fail('invalid conduct text');
                }
            }
            const stateKeys = {floatState:new Set(), reflectionState:new Set(), stashState:new Set()};
            for (const level of levels) {
                const levelFields = ['id','displayName','completionState','waterNames','stashState','floatState',
                    'reflectionState','build'];
                if (!fieldsOnly(level, levelFields)
                    || !branchId(level.id)
                    || (level.displayName !== undefined && !printable(level.displayName))
                    || ids.has(level.id) || nativeLevels.has(level.id) || typeof level.build !== 'function')
                    fail('invalid level ' + level.id);
                ids.add(level.id);
                if (level.waterNames !== undefined && (!Array.isArray(level.waterNames) || !level.waterNames.length
                    || !Array.from(level.waterNames).every(validWaterName))) fail('invalid waterNames for ' + level.id);
                registerKey(level.completionState, 'completionState');
                for (const [field, used] of Object.entries(stateKeys)) {
                    const key = level[field];
                    if (key !== undefined) registerKey(key, field + ' for ' + level.id, used);
                }
            }
            definitions.set(id, definition);
            for (const [index,level] of levels.entries()) {
                const builder={moduleId:id, level};
                builders.set(level.id + '.lua', builder);
                if (level.id.length > MAX_LEVEL_PROTOTYPE_LENGTH) {
                    const prototype = '@floor' + index;
                    levelPrototypes.set(level.id,prototype);
                    builders.set(prototype+'.lua',builder);
                }
            }
        }
        if (ns.levels !== undefined) {
            if (!ns.levels || typeof ns.levels !== 'object' || Array.isArray(ns.levels))
                fail('invalid levels export');
            for (const [name, build] of Object.entries(ns.levels)) {
                if (!/^[A-Za-z0-9_-]{1,31}$/.test(name) || typeof build !== 'function')
                    fail('invalid special level ' + name);
                builders.set(name + '.lua', {moduleId:id, level:{id:name, build}});
            }
        }
        store.data[id] = { __host_enabled: true };
        const api = Object.assign(Object.create(null), typeof host === 'function' ? host(id) : host, {
            state: {
                get(key) {
                    key = String(key);
                    const value = cloneValue(readState(id, key));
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
                if (typeof callback !== 'function' || !events.has(event))
                    fail('invalid event registration ' + event);
                if (!hooks.has(event)) hooks.set(event, choices.map(() => []));
                hooks.get(event)[moduleIndex].push(callback);
            }
        });
        apis.set(id, api);
        ns.install(api);
        if (ns.notices !== undefined) {
            if (!Array.isArray(ns.notices)) fail('invalid notices');
            for (const notice of ns.notices) {
                if (!printable(notice?.title, MAX_TITLE_LENGTH) || typeof notice.text !== 'string'
                    || notice.text.split('\n').some(line => !printable(line, MAX_NOTICE_LINE_LENGTH, 0)))
                    fail('invalid license notice');
                notices.push({title: notice.title, text: notice.text});
            }
        }
    }
    const serializeState = () => JSON.stringify({ ...identities, moduleState: store.data });
    return {
        serializeState,
        definitions, builders, levelPrototypes, notices, apis, identities, readState, writeState,
        shareCommandState(target) { target.useCommandState(store); },
        useCommandState(shared) { store = shared; },
        hasListeners: event => hooks.has(event),
        owns(id, group, key) { return declarations.get(id)[group].has(key); },
        type(group, key) { return types[group]?.get(key); },
        baseKey(group, key) { return types[group]?.get(key)?.like; },
        captureCommand() {
            // Repeated commands with no writes share the same restore function.
            if (store.restore) return store.restore;
            const target = store, data = {...store.data};
            for (const value of Object.values(data)) checkpointValues.add(value);
            return store.restore = function restore() {
                Object.assign(target, {data:{...data}, restore});
            };
        },
        exportState() {
            return modules.length ? JSON.parse(serializeState()) : undefined;
        },
        restoreState(saved, {builderReplay = false} = {}) {
            for (const key of Object.keys(identities)) {
                if (!sameJson(saved?.[key] ?? [], identities[key]))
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
            store.restore = undefined;
            for (const [id, data] of replacements) store.data[id] = cloneValue(data);
        },
        dispatch(event, payload) {
            const groups = hooks.get(event);
            if (!groups?.length) return undefined;
            let i = 0, j = 0;
            const step = (result, fromAsync) => {
                if (fromAsync && stopsListenerLoop(event, payload, result)) return result;
                for (; i < groups.length; i++, j = 0) {
                    const moduleListeners = groups[i];
                    for (; j < moduleListeners.length; j++) {
                        const listener = moduleListeners[j];
                        // Every listener receives its own copy of the payload.
                        let payloadCopy;
                        if (typeof payload === 'string') payloadCopy = payload;
                        else if (event === 'end_turn') payloadCopy = {...payload};
                        else payloadCopy = structuredClone(payload);
                        const out = listener(payloadCopy);
                        if (out && typeof out.then === 'function') {
                            j++;
                            return out.then(resolved => step(resolved, true));
                        }
                        if (stopsListenerLoop(event, payload, out)) return out;
                    }
                }
                return undefined;
            };
            return step(undefined, false);
        }
    };
}
