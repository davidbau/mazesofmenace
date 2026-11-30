// phase2/extensions/API.md:40-379 module identity and selection.
// This file has no gameplay imports: metadata is read before character creation.

const listingFields = [
    'id', 'version', 'name', 'description', 'defaultEnabled', 'entry',
    'replaces', 'adds',
];
const branches = new Set([
    'sokoban', 'mines', 'quest', 'ludios', 'gehennom', 'vlad', 'planes', 'tutorial',
]);
const moduleId = /^[a-z][a-z0-9_-]{1,31}$/;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function fail(id, rule) {
    throw new TypeError(`extension '${id}': ${rule}`);
}

function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactFields(value, required, allowed, id, label) {
    if (!record(value)) fail(id, `${label} must be an object`);
    for (const key of required)
        if (!own(value, key)) fail(id, `${label} is missing ${key}`);
    for (const key of Reflect.ownKeys(value))
        if (!allowed.includes(key)) fail(id, `${label} has an extra field ${String(key)}`);
}

function sourcePath(path) {
    return typeof path === 'string'
        && /^[A-Za-z0-9_.\/-]+$/.test(path) && path.endsWith('.mjs')
        && !path.startsWith('/') && !path.split('/').includes('..');
}

function ascii(value, min, max) {
    return typeof value === 'string' && value.length >= min
        && value.length <= max && /^[\x20-\x7e]*$/.test(value);
}

function defaults(choices) {
    const occupied = new Set();
    for (const choice of choices) {
        choice.enabled = choice.defaultEnabled
            && (!choice.replaces || !occupied.has(choice.replaces));
        if (choice.enabled && choice.replaces) occupied.add(choice.replaces);
    }
}

export function prepareModules(jsModules = []) {
    if (!Array.isArray(jsModules)) throw new TypeError('jsModules must be an array');
    const seen = new Set();
    const choices = jsModules.map((item, index) => {
        const id = typeof item?.id === 'string' ? item.id : `#${index + 1}`;
        exactFields(item, ['id', 'entry', 'files'], ['id', 'entry', 'files'], id, 'record');
        if (typeof item.id !== 'string' || !moduleId.test(item.id))
            fail(id, 'id must match /^[a-z][a-z0-9_-]{1,31}$/');
        if (seen.has(id)) fail(id, 'duplicate module id');
        seen.add(id);
        if (!sourcePath(item.entry)) fail(id, 'entry must be a module-tree .mjs path');
        if (!record(item.files)) fail(id, 'files must be an object');
        for (const path of Reflect.ownKeys(item.files)) {
            if (path !== 'module.json' && !sourcePath(path))
                fail(id, `invalid file path ${String(path)}`);
            if (typeof item.files[path] !== 'string') fail(id, `file ${String(path)} must be text`);
        }
        if (!own(item.files, item.entry)) fail(id, 'entry is missing from files');
        if (!own(item.files, 'module.json')) fail(id, 'module.json is missing');
        let listing;
        try {
            listing = JSON.parse(item.files['module.json']);
        } catch {
            fail(id, 'module.json must be valid JSON');
        }
        exactFields(listing, listingFields.slice(0, 6), listingFields, id, 'module.json');
        if (listing.id !== item.id) fail(id, 'module.json id differs from record id');
        if (listing.entry !== item.entry) fail(id, 'module.json entry differs from record entry');
        if (!Number.isSafeInteger(listing.version) || listing.version < 1)
            fail(id, 'version must be a positive safe integer');
        if (!ascii(listing.name, 1, 60)) fail(id, 'name must be 1 to 60 printable ASCII characters');
        if (!ascii(listing.description, 0, 160))
            fail(id, 'description must be 0 to 160 printable ASCII characters');
        if (typeof listing.defaultEnabled !== 'boolean') fail(id, 'defaultEnabled must be boolean');
        if (own(listing, 'replaces') && own(listing, 'adds')) fail(id, 'replaces and adds are exclusive');
        if (own(listing, 'replaces')) {
            if (!branches.has(listing.replaces)) fail(id, `invalid replacement branch ${listing.replaces}`);
            if (listing.replaces !== 'sokoban') fail(id, `unsupported replacement branch ${listing.replaces}`);
        }
        if (own(listing, 'adds')) {
            if (listing.adds !== 'unconnected') fail(id, `invalid added branch ${listing.adds}`);
            fail(id, 'unsupported added branch unconnected');
        }
        return { ...listing, files: Object.freeze({ ...item.files }), enabled: false };
    });
    defaults(choices);
    return choices;
}

export function parseMods(choices, value = '', negated = false) {
    if (negated || !value.trim().replaceAll('+', '').trim()) {
        defaults(choices);
        return [];
    }
    const names = value.toLowerCase().split(/[ +]+/).filter(Boolean);
    for (const choice of choices) choice.enabled = false;
    if (names.length === 1 && names[0] === 'none') return [];
    const errors = [], selected = new Map();
    for (const name of new Set(names)) {
        const choice = choices.find(item => item.id === name);
        if (!choice) {
            errors.push(`mods: no extension named '${name}'`);
        } else if (choice.replaces && selected.has(choice.replaces)) {
            errors.push(`mods: '${name}' replaces the same branch as '${selected.get(choice.replaces)}'`);
        } else {
            choice.enabled = true;
            if (choice.replaces) selected.set(choice.replaces, name);
        }
    }
    return errors;
}

export function selectModules(choices, selectedIds) {
    const selected = new Set(selectedIds);
    for (const id of selected)
        if (!choices.some(choice => choice.id === id)) fail(id, 'selector returned an unknown id');
    const newlyEnabled = choices.filter(choice => selected.has(choice.id) && !choice.enabled);
    const retained = choices.filter(choice => selected.has(choice.id) && choice.enabled);
    const occupied = new Set(), accepted = new Set();
    for (const choice of [...newlyEnabled, ...retained]) {
        if (choice.replaces && occupied.has(choice.replaces)) continue;
        accepted.add(choice.id);
        if (choice.replaces) occupied.add(choice.replaces);
    }
    for (const choice of choices) choice.enabled = accepted.has(choice.id);
}

export function moduleOptionValue(choices) {
    if (!choices.length) return undefined;
    return choices.filter(choice => choice.enabled).map(choice => choice.id).join(' ') || 'none';
}

export function enabledModuleRecords(choices) {
    return choices.filter(choice => choice.enabled).map(({ id, entry, files }) =>
        ({ id, entry, files: { ...files } }));
}

export function extensionVersionLine(choices) {
    const enabled = choices.filter(choice => choice.enabled);
    return enabled.length
        ? `Extensions: ${enabled.map(choice => `${choice.name} ${choice.version}`).join(', ')}`
        : null;
}

// phase2/extensions/API.md:392-460 persistent module JSON state.
function checkState(value, depth = 5) {
    if (depth > 256) throw new TypeError('module state exceeds the save depth limit');
    if (typeof value === 'string' && [...value].length > 1048576)
        throw new TypeError('module state string exceeds 1048576 code points');
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
        if (key === '__proto__') throw new TypeError('module state cannot contain __proto__');
        if (key === 'constructor' && child && typeof child === 'object' && own(child, 'prototype'))
            throw new TypeError('module state cannot contain constructor.prototype');
        if ([...key].length > 1048576) throw new TypeError('module state key exceeds 1048576 code points');
        checkState(child, depth + 1);
    }
}

function jsonClone(value) {
    let text;
    try {
        text = JSON.stringify(value === undefined ? null : value);
    } catch (error) {
        if (error instanceof RangeError) throw new TypeError('module state exceeds the save depth limit');
        throw error;
    }
    return JSON.parse(text);
}

export function createModuleState(id, version) {
    let values = { __host_enabled: true };
    function keyCheck(key) {
        if (typeof key !== 'string') fail(id, 'state key must be a string');
        if (key === '__proto__') fail(id, 'state key cannot be __proto__');
        if ([...key].length > 1048576) fail(id, 'state key exceeds 1048576 code points');
    }
    return {
        api: Object.freeze({
            get(key) {
                if (typeof key !== 'string') fail(id, 'state key must be a string');
                return own(values, key) ? jsonClone(values[key]) : undefined;
            },
            set(key, value) {
                keyCheck(key);
                const copy = jsonClone(value);
                checkState(copy);
                // The top-level key is also a member of the saved state map.
                if (key === 'constructor' && copy && typeof copy === 'object' && own(copy, 'prototype'))
                    fail(id, 'state cannot contain constructor.prototype');
                values[key] = copy;
            },
        }),
        snapshot() {
            return jsonClone(values);
        },
        restore(saved) {
            const copy = jsonClone(saved);
            if (!record(copy) || copy.__host_enabled !== true)
                fail(id, 'saved state must be an object with __host_enabled true');
            checkState(copy, 4);
            if (own(copy, 'schema_version') && copy.schema_version !== version)
                fail(id, `saved schema_version ${copy.schema_version} differs from installed version ${version}`);
            values = copy;
        },
    };
}

// phase2/extensions/API.md:1128-1151 listener order and stopping rules.
const admissionEvents = new Set([
    'cmd_before', 'hero_step', 'hero_kick', 'hero_climb', 'pick_lock',
    'monster_action', 'monster_attack_hero', 'attack_monster', 'hero_attack_monster',
]);
const observationEvents = new Set([
    'hero_bump', 'pickup', 'monster_killed', 'level_leave', 'level_travel', 'end_turn',
]);
const eventNames = new Set([
    ...admissionEvents, ...observationEvents,
    'monster_lifesave', 'chat', 'object_used', 'door_message',
]);

export function createModuleHooks(choices) {
    const listeners = new Map(choices.filter(choice => choice.enabled)
        .map(choice => [choice.id, new Map()]));
    function checkEvent(event) {
        if (!eventNames.has(event)) throw new TypeError(`unknown extension event '${event}'`);
    }
    return {
        on(id, event, callback) {
            checkEvent(event);
            const events = listeners.get(id);
            if (!events) fail(id, 'cannot register a listener for a disabled or unknown module');
            if (typeof callback !== 'function') fail(id, `${event} listener must be a function`);
            if (!events.has(event)) events.set(event, []);
            events.get(event).push(callback);
        },
        has(event) {
            checkEvent(event);
            return [...listeners.values()].some(events => events.has(event));
        },
        async dispatch(event, payload) {
            checkEvent(event);
            const objectAdmission = event === 'object_used'
                && ['apply', 'dip', 'invoke', 'read'].includes(payload.how);
            for (const events of listeners.values()) {
                for (const callback of events.get(event) || []) {
                    const answer = await callback(structuredClone(payload));
                    if (admissionEvents.has(event) && answer === false) return false;
                    if (event === 'cmd_before' && answer === 'handled') return answer;
                    if ((event === 'monster_lifesave' || event === 'chat' || objectAdmission)
                        && answer === true) return true;
                    if (objectAdmission && answer === 'used_up') return answer;
                    if (event === 'door_message' && typeof answer === 'string' && answer.length)
                        return answer;
                }
            }
            return undefined;
        },
    };
}
