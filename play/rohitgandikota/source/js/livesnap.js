// Phase2 Livesnap document and identity core. No gameplay imports or I/O.
// Contract data is supplied by the caller from the pinned schema and registry.
// Decoding produces detached owner records, not a running NetHack game.
// Installing those records into the C-shaped owners is a separate operation.

import { createModuleState } from './extensions.js';
import { defsyms } from './drawing_data.js';

const SESSION = 'mazes-phase2-session-3';
const BUNDLE = 'nethack-livesnap-bundle-1';
const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const MODS = 'ai.mazesofmenace.phase2.modules.v1';
const MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
const U64_MAX = (1n << 64n) - 1n;
const own = (value, key) => Object.hasOwn(value, key);
const plain = value => value !== null && typeof value === 'object'
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype
        || Object.getPrototypeOf(value) === null);

export class LivesnapError extends Error {
    constructor(path, reason) {
        super(`${path}: ${reason}`);
        this.name = 'LivesnapError';
        this.path = path;
    }
}

function requireValue(test, path, reason) {
    if (!test) throw new LivesnapError(path, reason);
}

// JSON keys, including __proto__, are data. Never assign them through setters.
function put(object, key, value) {
    Object.defineProperty(object, key, {
        value, writable: true, enumerable: true, configurable: true,
    });
}

function jsonCopy(value, path = '$', parents = new Set()) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string')
        return value;
    if (typeof value === 'number') {
        requireValue(Number.isFinite(value), path, 'non-finite JSON number');
        return value;
    }
    requireValue(Array.isArray(value) || plain(value), path, 'expected plain JSON');
    requireValue(!parents.has(value), path, 'cyclic JSON value');
    parents.add(value);
    const result = Array.isArray(value) ? [] : {};
    for (const key of Object.keys(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, key);
        requireValue(own(desc, 'value'), `${path}.${key}`, 'accessor is not JSON');
        put(result, key, jsonCopy(desc.value, `${path}.${key}`, parents));
    }
    if (Array.isArray(value))
        requireValue(result.length === value.length
            && Object.keys(result).length === value.length, path, 'sparse array');
    parents.delete(value);
    return result;
}

function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object'
        || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a), bk = Object.keys(b);
    return ak.length === bk.length && ak.every(k => own(b, k) && equal(a[k], b[k]));
}

function sortedJSON(value) {
    if (Array.isArray(value)) return value.map(sortedJSON);
    if (!plain(value)) return value;
    const result = {};
    for (const key of Object.keys(value).sort()) put(result, key, sortedJSON(value[key]));
    return result;
}

function closed(value, required, optional, path) {
    requireValue(plain(value), path, 'expected object');
    for (const key of required)
        requireValue(own(value, key), path, `missing ${key}`);
    for (const key of Object.keys(value))
        requireValue(required.includes(key) || optional.includes(key), path, `unknown ${key}`);
}

function moduleTypes(bundle, registry) {
    const ext = bundle?.parts?.global?.extensions?.[MODS];
    const result = { object: new Map(), monster: new Map(), artifact: new Map() };
    if (!ext) return result;
    for (const [kind, field] of [['object', 'objectTypes'], ['monster', 'monsterTypes'],
                                ['artifact', 'artifactTypes']]) {
        const base = new Set(registry.enums[kind].map(v => v.key));
        for (const entry of ext[field] || []) {
            requireValue(plain(entry) && typeof entry.key === 'string', field, 'invalid type');
            requireValue(!result[kind].has(entry.key), field, 'duplicate type key');
            if (kind !== 'artifact')
                requireValue(base.has(entry.like), field, 'like must name a base type');
            result[kind].set(entry.key, entry.like ?? null);
        }
    }
    return result;
}

// The generated Livesnap schema uses this closed subset of JSON Schema.
// Keeping validation/default expansion together prevents constructor defaults
// from becoming wire defaults. This does not execute extension code.
function schemaCodec(schema, types) {
    const defs = schema.$defs;
    const compactDefaults = new WeakMap();
    const typeEquivalent = (value, expected) => {
        if (equal(value, expected)) return true;
        return ['object', 'monster'].some(kind =>
            types[kind].has(value) && types[kind].get(value) === expected);
    };
    // Object and glyph unions have explicit literal discriminators. Reject an
    // incompatible arm before walking its large common arrays and records.
    function possible(node, value) {
        if (node.$ref) return possible(defs[node.$ref.slice(8)], value);
        if (own(node, 'const') && !typeEquivalent(value, node.const)) return false;
        if (node.enum && !node.enum.some(v => typeEquivalent(value, v))) return false;
        if (node.type === 'null' && value !== null) return false;
        if (node.type === 'object' && !plain(value)) return false;
        if (node.type === 'array' && !Array.isArray(value)) return false;
        if (node.type === 'string' && typeof value !== 'string') return false;
        if (node.type === 'boolean' && typeof value !== 'boolean') return false;
        if ((node.type === 'integer' || node.type === 'number') && typeof value !== 'number') return false;
        if (plain(value) && node.properties) {
            for (const [key, child] of Object.entries(node.properties)) {
                if (!own(value, key)) continue;
                if (own(child, 'const') && !typeEquivalent(value[key], child.const)) return false;
                if (child.enum && !child.enum.some(v => typeEquivalent(value[key], v))) return false;
            }
        }
        return true;
    }
    function apply(node, value, path, compact = false, refKind = '') {
        if (node.$ref) {
            requireValue(node.$ref.startsWith('#/$defs/'), path, 'external schema ref');
            const name = node.$ref.slice(8);
            requireValue(own(defs, name), path, `unknown schema definition ${name}`);
            if (name === 'enum_artifact' && types.artifact.has(value)) return value;
            const result = apply(defs[name], value, path, compact, name);
            if (node['x-livesnap-historicalKind'] && result !== null) {
                const prefix = node['x-livesnap-historicalKind'] === 'monsters'
                    ? 'monster:' : 'object:';
                requireValue(typeof result === 'string' && result.startsWith(prefix),
                             path, 'wrong historical identity kind');
            }
            if (plain(result) && own(result, '$ref')
                && (name === 'entityRef' || node['x-livesnap-targetKinds']))
                types.refKinds.set(result, node['x-livesnap-targetKinds'] || null);
            return result;
        }
        const choices = node.oneOf || node.anyOf;
        if (choices) {
            const matches = [];
            for (const choice of choices) {
                if (!possible(choice, value)) continue;
                try { matches.push(apply(choice, value, path, compact, refKind)); }
                catch (error) { if (!(error instanceof LivesnapError)) throw error; }
            }
            requireValue(matches.length > 0 && (!node.oneOf || matches.length === 1),
                         path, `expected ${node.oneOf ? 'one' : 'an'} allowed schema arm`);
            return matches[0];
        }
        if (own(node, 'const'))
            requireValue(typeEquivalent(value, node.const), path, `expected ${node.const}`);
        if (node.enum)
            requireValue(node.enum.some(v => typeEquivalent(value, v)), path, 'unknown enum value');
        if (node.type === 'null') requireValue(value === null, path, 'expected null');
        if (node.type === 'boolean') requireValue(typeof value === 'boolean', path, 'expected boolean');
        if (node.type === 'string') {
            requireValue(typeof value === 'string', path, 'expected string');
            const length = Array.from(value).length;
            if (own(node, 'minLength')) requireValue(length >= node.minLength, path, 'string too short');
            if (own(node, 'maxLength')) requireValue(length <= node.maxLength, path, 'string too long');
            if (node.pattern) requireValue(new RegExp(node.pattern).test(value), path, 'invalid string encoding');
            if (node['x-livesnap-maximum'])
                requireValue(BigInt(value) <= BigInt(node['x-livesnap-maximum']), path, 'integer overflow');
        }
        if (node.type === 'integer' || node.type === 'number') {
            requireValue(typeof value === 'number' && Number.isFinite(value), path, 'expected number');
            if (node.type === 'integer') requireValue(Number.isSafeInteger(value), path, 'unsafe integer');
            if (own(node, 'minimum')) requireValue(value >= node.minimum, path, 'below minimum');
            if (own(node, 'maximum')) requireValue(value <= node.maximum, path, 'above maximum');
        }
        let result = value;
        if (node.type === 'array') {
            requireValue(Array.isArray(value), path, 'expected array');
            if (own(node, 'minItems')) requireValue(value.length >= node.minItems, path, 'array too short');
            if (own(node, 'maxItems')) requireValue(value.length <= node.maxItems, path, 'array too long');
            result = value.map((v, i) => apply(node.items || {}, v, `${path}[${i}]`, compact));
            if (node.uniqueItems) {
                const keys = result.map(v => JSON.stringify(sortedJSON(v)));
                requireValue(new Set(keys).size === keys.length, path, 'duplicate array entry');
            }
        }
        if (node.type === 'object' || (plain(value) && (node.properties || node.required))) {
            requireValue(plain(value), path, 'expected object');
            const props = node.properties || {};
            for (const key of node.required || [])
                requireValue(own(value, key) || own(props[key] || {}, 'default'), path, `missing ${key}`);
            result = {};
            for (const key of new Set([...Object.keys(value), ...Object.keys(props)])) {
                const child = own(props, key) ? props[key] : undefined;
                if (!child) {
                    requireValue(node.additionalProperties !== false, path, `unknown ${key}`);
                    if (node.propertyNames) apply(node.propertyNames, key, `${path}.<key>`);
                    put(result, key, typeof node.additionalProperties === 'object'
                        ? apply(node.additionalProperties, value[key], `${path}.${key}`, compact)
                        : jsonCopy(value[key], `${path}.${key}`));
                    continue;
                }
                if (!own(value, key) && !own(child, 'default')) continue;
                const input = own(value, key) ? value[key] : child.default;
                const output = apply(child, input, `${path}.${key}`, compact);
                if (compact && own(child, 'x-livesnap-columnDefault')
                    && output.every(cell => equal(cell, child['x-livesnap-columnDefault']))) continue;
                if (compact && own(child, 'default')) {
                    if (!compactDefaults.has(child))
                        compactDefaults.set(child, apply(child, child.default, `${path}.${key}`, true));
                    if (equal(output, compactDefaults.get(child))) continue;
                }
                put(result, key, output);
            }
        }
        for (const condition of node.allOf || []) {
            let matches = true;
            try { apply(condition.if, value, path); }
            catch (error) { if (!(error instanceof LivesnapError)) throw error; matches = false; }
            if (matches) apply(condition.then, value, path);
        }
        return result;
    }
    return (name, value, compact = false) => apply(defs[name], value, name, compact);
}

function sessionConfig(config) {
    closed(config, ['seed', 'datetime', 'nethackrc'],
           ['tzOffset', 'jsModules', 'unix_username', 'configfile_path'], 'config');
    requireValue(Number.isSafeInteger(config.seed), 'config.seed', 'expected safe integer');
    requireValue(typeof config.datetime === 'string' && /^\d{14}$/.test(config.datetime),
                 'config.datetime', 'expected YYYYMMDDHHMMSS');
    requireValue(typeof config.nethackrc === 'string', 'config.nethackrc', 'expected string');
    const result = jsonCopy(config);
    if (!own(result, 'tzOffset')) result.tzOffset = 0;
    requireValue(Number.isSafeInteger(result.tzOffset), 'config.tzOffset', 'expected integer minutes');
    for (const key of ['unix_username', 'configfile_path'])
        if (own(result, key)) requireValue(typeof result[key] === 'string', `config.${key}`, 'expected string');
    if (own(result, 'jsModules')) {
        requireValue(Array.isArray(result.jsModules) && result.jsModules.length > 0,
                     'config.jsModules', 'omit when no module is enabled');
        const ids = new Set();
        for (const mod of result.jsModules) {
            closed(mod, ['id', 'entry', 'files'], [], 'config.jsModules[]');
            requireValue(typeof mod.id === 'string' && !ids.has(mod.id), 'config.jsModules', 'duplicate/invalid id');
            ids.add(mod.id);
            requireValue(typeof mod.entry === 'string' && plain(mod.files)
                && own(mod.files, mod.entry), 'config.jsModules', 'entry must name a supplied file');
            for (const source of Object.values(mod.files))
                requireValue(typeof source === 'string', 'config.jsModules.files', 'expected source string');
        }
    }
    return result;
}

// phase2/README.md:117-131 and extensions/API.md:444-451.
// Check before loading modules or creating a reader. The returned launch config
// retains installed-but-disabled modules and the host's undo limit; neither is
// added to the saved config. No pathname is converted to C bytes here.
export function resolveLivesnapConfig(savedConfig, suppliedConfig) {
    const saved = sessionConfig(savedConfig);
    if (suppliedConfig === undefined) return saved;
    const supplied = jsonCopy(suppliedConfig);
    requireValue(plain(supplied), 'config', 'expected launch config');
    const hasLimit = own(supplied, 'historyLimit');
    const limit = supplied.historyLimit;
    if (hasLimit) {
        requireValue(Number.isInteger(limit) && limit >= 1 && limit <= 250,
                     'config.historyLimit', 'expected integer 1..250');
        delete supplied.historyLimit;
    }
    // An empty configured-module list is a launch fact. The wire form omits it.
    if (Array.isArray(supplied.jsModules) && supplied.jsModules.length === 0)
        delete supplied.jsModules;
    const launch = sessionConfig(supplied);
    const savedSettings = { ...saved }, launchSettings = { ...launch };
    delete savedSettings.jsModules;
    delete launchSettings.jsModules;
    requireValue(equal(savedSettings, launchSettings), 'config', 'launch settings differ from record');
    let previous = -1;
    const installed = launch.jsModules || [];
    for (const mod of saved.jsModules || []) {
        const index = installed.findIndex(entry => entry.id === mod.id);
        requireValue(index > previous && equal(installed[index], mod),
                     `config.jsModules.${mod.id}`, 'enabled module absent, reordered, or source bytes differ');
        previous = index;
    }
    if (hasLimit) launch.historyLimit = limit;
    return launch;
}

// FIELDS.md:455-475. These are launch and saved-birth facts, not a query of the
// host clock. setUTCFullYear avoids Date.UTC's special treatment of years 0..99.
function validateTime(state) {
    const { config, global: { time } } = state;
    const date = new Date(0), value = config.datetime;
    const part = (start, length) => Number(value.slice(start, start + length));
    date.setUTCFullYear(part(0, 4), part(4, 2) - 1, part(6, 2));
    date.setUTCHours(part(8, 2), part(10, 2), part(12, 2) + config.tzOffset * 60, 0);
    requireValue(Number.isFinite(date.getTime()), 'config', 'birth instant outside supported calendar');
    const birth = date.toISOString().replace('.000Z', 'Z');
    requireValue(time.birthDatetime === birth, 'time.birthDatetime', 'config datetime/timezone mismatch');
    requireValue(time.elapsedSimulationSeconds === '0' && time.realTimeSeconds === '0',
                 'time', 'Phase Two uses a pinned clock');
}

function validateModules(state, registry) {
    const ext = state.global.extensions[MODS];
    const enabled = state.config.jsModules || [];
    requireValue(!!ext === !!enabled.length, MODS, 'enabled sources and saved module state disagree');
    if (!ext) return;
    requireValue(ext.modules.length === enabled.length && ext.modules.length > 0,
                 MODS, 'wrong enabled module list');
    const namespaces = new Set();
    ext.modules.forEach((mod, i) => {
        requireValue(mod.id === enabled[i].id, MODS, 'module order/source identity mismatch');
        requireValue(plain(ext.moduleState[mod.id]) && ext.moduleState[mod.id].__host_enabled === true,
                     MODS, 'missing enabled module state');
        // extensions/API.md:392-460: use the owning validator for forbidden
        // keys, save depth, code-point limits and saved schema_version.
        try { createModuleState(mod.id, mod.version).restore(ext.moduleState[mod.id]); }
        catch (error) { throw new LivesnapError(`${MODS}.moduleState.${mod.id}`, error.message); }
        if (mod.namespace !== null) {
            requireValue(!namespaces.has(mod.namespace), MODS, 'duplicate namespace owner');
            namespaces.add(mod.namespace);
        }
    });
    requireValue(Object.keys(ext.moduleState).length === enabled.length, MODS, 'unlisted module state');
    for (const [kind, field] of [['object', 'objectTypes'], ['monster', 'monsterTypes'], ['artifact', 'artifactTypes']]) {
        const base = new Set(registry.enums[kind].map(v => v.key));
        for (const type of ext[field]) {
            requireValue(/^mod:[a-z][a-z0-9_]{1,31}:[a-z][a-z0-9_]{1,31}$/.test(type.key)
                && namespaces.has(type.key.split(':')[1]), MODS, 'type namespace has no enabled owner');
            if (kind !== 'artifact') requireValue(base.has(type.like), MODS, 'type like is not native');
        }
    }
}

function validateMapDescriptions(state, registry) {
    // FIELDS 4.1.1 uses defsym.h names. Registry cToken aliases can belong
    // to object classes with the same C numeric value (S_bars -> S_venom).
    const symbols = new Set(defsyms.map(v => v.name));
    // coloratt.c colornames includes input names absent from registry keys.
    const colors = new Set([...registry.enums.color.map(v => v.key),
        'light green', 'light blue', 'light magenta', 'light cyan', 'transparent',
        'purple', 'light purple', 'bright purple', 'grey', 'bright red']);
    for (const level of state.levels.values()) {
        const extension = level.extensions[MAP_DESCRIPTIONS];
        if (!extension) continue;
        closed(extension, ['descriptions'], [], MAP_DESCRIPTIONS);
        requireValue(Array.isArray(extension.descriptions) && extension.descriptions.length > 0,
                     MAP_DESCRIPTIONS, 'omit empty description extension');
        let previous = -1;
        for (const entry of extension.descriptions) {
            closed(entry, ['position', 'text'], ['glyph', 'color'], MAP_DESCRIPTIONS);
            const pos = entry.position;
            requireValue(Array.isArray(pos) && pos.length === 2 && pos.every(Number.isInteger)
                && pos[0] >= 1 && pos[0] <= 79 && pos[1] >= 0 && pos[1] <= 20,
                MAP_DESCRIPTIONS, 'invalid position');
            const offset = pos[1] * 80 + pos[0];
            requireValue(offset > previous, MAP_DESCRIPTIONS, 'descriptions must be unique and row-major');
            previous = offset;
            requireValue(typeof entry.text === 'string' && entry.text.length >= 1
                && entry.text.length <= 160 && !/[\0\r\n]/.test(entry.text), MAP_DESCRIPTIONS, 'invalid text');
            if (own(entry, 'glyph'))
                requireValue(typeof entry.glyph === 'string'
                    && (/^[!-~]$/.test(entry.glyph) || symbols.has(entry.glyph)), MAP_DESCRIPTIONS, 'invalid glyph');
            if (own(entry, 'color')) requireValue(colors.has(entry.color), MAP_DESCRIPTIONS, 'invalid color');
        }
    }
}

function partIdentity(state) {
    const { manifest, global, levels, presentation } = state;
    requireValue(manifest.profile === 'continuous', 'manifest.profile', 'continuous state required');
    requireValue(manifest.global.partId === 'global' && global.partId === 'global', 'global', 'bad part identity');
    requireValue(global.identity.gameId === manifest.gameId, 'identity.gameId', 'manifest mismatch');
    requireValue(global.time.moves === manifest.checkpoint.moves, 'time.moves', 'checkpoint mismatch');
    requireValue(global.hero.level === manifest.currentLevel && levels.has(manifest.currentLevel),
                 'hero.level', 'current level mismatch');
    const rules = manifest.ruleset;
    requireValue(rules.name === 'NetHack' && rules.version === '5.0.0' && rules.variant === 'upstream',
                 'ruleset', 'unsupported ruleset');
    const directory = new Set();
    for (const entry of manifest.levels) {
        const part = levels.get(entry.levelId);
        requireValue(part && !directory.has(entry.levelId), 'manifest.levels', 'missing/duplicate level');
        directory.add(entry.levelId);
        requireValue(part.levelId === entry.levelId && part.partId === entry.part.partId
            && part.format === entry.part.format && equal(part.roomOrder, entry.roomOrder),
            entry.levelId, 'directory/body mismatch');
        requireValue(part.levelId === `level:${part.identity.ledger}`, entry.levelId, 'ledger identity mismatch');
        requireValue(equal(part.ruleset, rules), entry.levelId, 'ruleset mismatch');
    }
    requireValue(directory.size === levels.size, 'manifest.levels', 'unlisted level');
    requireValue(equal(global.ruleset, rules), 'global.ruleset', 'ruleset mismatch');
    requireValue(!!manifest.presentation === !!presentation, 'presentation', 'part reference mismatch');
    if (presentation)
        requireValue(manifest.presentation.partId === presentation.partId
            && manifest.presentation.format === presentation.format, 'presentation', 'format mismatch');
    const requirements = new Set(manifest.requirements);
    requireValue(requirements.size === manifest.requirements.length, 'requirements', 'duplicate requirement');
    requireValue(requirements.has(MODS) === own(global.extensions, MODS), 'requirements', 'module requirement mismatch');
    const described = [...levels.values()].some(level => own(level.extensions, MAP_DESCRIPTIONS));
    requireValue(requirements.has(MAP_DESCRIPTIONS) === described, 'requirements', 'map description requirement mismatch');
}

function entityGraph(state, refKinds, registry) {
    const byRef = new Map(), byKind = new Map(), parts = [state.global, ...state.levels.values()];
    const keyFor = (part, kind, id) => `${part}#/entities/${kind}/${id}`;
    for (const part of parts) for (const [kind, records] of Object.entries(part.entities)) {
        // These two FIELDS 9.8 collections are ordered values, not named
        // entities. Their contents were validated by the document schema.
        if (kind === 'cemetery' || kind === 'shopDamage') continue;
        if (!byKind.has(kind)) byKind.set(kind, new Map());
        const ids = byKind.get(kind);
        for (const [id, record] of Object.entries(records)) {
            requireValue(id === record.id, `${part.partId}.${kind}.${id}`, 'record identity mismatch');
            const prefix = { objects: 'object', monsters: 'monster', timers: 'timer',
                lightSources: 'light', traps: 'trap', engravings: 'engraving',
                stairs: 'stair', regions: 'region', worms: 'worm' }[kind];
            requireValue(prefix && id.startsWith(`${prefix}:`), id, 'wrong identity kind');
            if (['objects', 'monsters', 'timers', 'regions', 'worms'].includes(kind))
                requireValue(new RegExp(`^${prefix}:[1-9][0-9]*$`).test(id), id, 'invalid numeric identity');
            if (['traps', 'engravings', 'stairs'].includes(kind))
                requireValue(id === `${prefix}:${record.position.join(':')}`, id, 'coordinate identity mismatch');
            const globallyUnique = ['objects', 'monsters', 'timers'].includes(kind);
            requireValue(!globallyUnique || !ids.has(id), id, 'duplicate global identity');
            const node = { partId: part.partId, kind, id, record, owner: null, contents: [] };
            byRef.set(keyFor(part.partId, kind, id), node);
            ids.set(globallyUnique ? id : keyFor(part.partId, kind, id), node);
        }
    }
    const resolve = (ref, partId, kind) => {
        requireValue(plain(ref) && typeof ref.$ref === 'string', partId, 'invalid entity reference');
        const text = ref.$ref.startsWith('#') ? partId + ref.$ref : ref.$ref;
        const node = byRef.get(text);
        requireValue(node && (!kind || node.kind === kind), text, 'missing/wrong-kind reference');
        return node;
    };
    const local = (partId, kind, id) => resolve({ $ref: keyFor(partId, kind, id) }, partId, kind);
    function visit(value, partId) {
        if (!value || typeof value !== 'object') return;
        if (refKinds.has(value)) {
            const node = resolve(value, partId), kinds = refKinds.get(value);
            requireValue(!kinds || kinds.includes(node.kind), value.$ref, 'wrong reference target kind');
            return;
        }
        for (const child of Object.values(value)) visit(child, partId);
    }
    if (refKinds) for (const part of parts) visit(part, part.partId);
    const claim = (node, owner) => {
        requireValue(node.owner === null, node.id, 'multiple ownership chains');
        node.owner = owner;
    };
    const chain = (partId, kind, ids, owner) => {
        requireValue(new Set(ids).size === ids.length, partId, 'duplicate chain identity');
        return ids.map(id => { const node = local(partId, kind, id); claim(node, owner); return node; });
    };
    state.inventory = chain('global', 'objects', state.global.hero.inventory, { kind: 'hero-inventory' });
    for (const part of parts) {
        const pid = part.partId;
        for (const [id, record] of Object.entries(part.entities.objects)) {
            const node = local(pid, 'objects', id);
            node.contents = chain(pid, 'objects', record.contents, { kind: 'contained', node });
        }
        for (const [id, record] of Object.entries(part.entities.monsters)) {
            const node = local(pid, 'monsters', id);
            node.contents = chain(pid, 'objects', record.inventory, { kind: 'monster-inventory', node });
            if (record.wielded) {
                const weapon = resolve(record.wielded, pid, 'objects');
                requireValue(node.contents.includes(weapon), id, 'wielded object outside inventory');
            }
        }
    }
    for (const level of state.levels.values()) {
        const pid = level.partId, order = level.ordering;
        chain(pid, 'objects', order.floorObjects, { kind: 'floor', level: pid });
        chain(pid, 'objects', order.buriedObjects, { kind: 'buried', level: pid });
        const pileObjects = new Set(), squares = new Set();
        for (const pile of order.piles) {
            const square = pile.at.join(',');
            requireValue(!squares.has(square), pid, 'duplicate pile position'); squares.add(square);
            for (const id of pile.objects) {
                const node = local(pid, 'objects', id);
                requireValue(!pileObjects.has(id) && node.owner?.kind === 'floor'
                    && equal(node.record.position, pile.at), id, 'pile/placement mismatch');
                pileObjects.add(id);
            }
        }
        requireValue(pileObjects.size === order.floorObjects.length, pid, 'incomplete floor piles');
        for (const kind of ['monsters', 'traps', 'engravings', 'stairs', 'regions', 'lightSources', 'worms']) {
            const ids = order[kind], records = level.entities[kind] || {};
            requireValue(ids.length === Object.keys(records).length && new Set(ids).size === ids.length,
                         `${pid}.${kind}`, 'ordering does not cover entity registry');
            for (const id of ids) local(pid, kind, id);
        }
        requireValue(level.roomOrder.length === Object.keys(level.rooms).length
            && new Set(level.roomOrder).size === level.roomOrder.length
            && level.roomOrder.every(id => own(level.rooms, id)), pid, 'room order mismatch');
        for (const columns of [level.map.columns, level.map.memory])
            for (const [name, values] of Object.entries(columns))
                requireValue(values.length === 80 * 21, `${pid}.map.${name}`, 'expected 1680 cells');
    }
    for (const [list, kind] of [['migratingObjects', 'objects'], ['billObjects', 'objects'],
                              ['migratingMonsters', 'monsters'], ['followersInTransit', 'monsters']]) {
        const ids = state.global.ordering[list];
        requireValue(new Set(ids).size === ids.length, list, 'duplicate identity');
        for (const id of ids) {
            const node = local('global', kind, id);
            if (kind === 'objects') claim(node, { kind: list === 'billObjects' ? 'shop-bill' : 'migrating' });
        }
    }
    for (const node of byKind.get('objects')?.values() || []) {
        const placement = node.record.placement, owner = node.owner;
        const onMap = placement.kind === 'floor' || placement.kind === 'buried';
        requireValue(onMap ? Array.isArray(node.record.position) : node.record.position === null,
                     node.id, 'position does not match placement');
        if (['free', 'deleted'].includes(placement.kind)) {
            requireValue(owner === null, node.id, 'free/deleted object has chain owner');
        } else {
            requireValue(owner?.kind === placement.kind, node.id, 'placement/ownership mismatch');
            if (placement.kind === 'contained')
                requireValue(resolve(placement.container, node.partId, 'objects') === owner.node,
                             node.id, 'container mismatch');
            if (placement.kind === 'monster-inventory')
                requireValue(resolve(placement.monster, node.partId, 'monsters') === owner.node,
                             node.id, 'monster owner mismatch');
            if (placement.kind === 'floor' || placement.kind === 'buried')
                requireValue(placement.level === owner.level, node.id, 'wrong owning level');
        }
        const seen = new Set([node]);
        for (let parent = owner?.kind === 'contained' ? owner.node : null; parent;
             parent = parent.owner?.kind === 'contained' ? parent.owner.node : null) {
            requireValue(!seen.has(parent), node.id, 'container ownership cycle'); seen.add(parent);
        }
    }
    // FIELDS 10.4: references and worn masks are independent authorities.
    const rules = registry.bitsets;
    const flags = new Map(rules.objectWornMask.flags.map(f => [f.key, BigInt(f.value)]));
    const bits = names => names.reduce((mask, name) => mask | flags.get(name), 0n);
    const allowed = BigInt(rules.objectWornMask.allowedMask);
    const artifacts = bits(['carried artifact effect', 'invoked artifact effect']);
    const weapons = bits(['primary weapon', 'secondary weapon', 'quiver']);
    const aggregate = bits(rules.monsterAggregateFlags);
    const worn = new Map(), expected = new Map(), skins = new Set(), carriedBalls = new Set();
    const punishmentUsed = new Set();
    for (const node of byKind.get('objects')?.values() || []) {
        const mask = BigInt(node.record.wornMask);
        requireValue((mask & ~allowed) === 0n, `${node.id}.wornMask`, 'unknown worn bit');
        worn.set(node, mask);
    }
    const equip = (node, mask, path) => {
        requireValue((worn.get(node) & mask) === mask, path, 'required worn bits missing');
        expected.set(node, (expected.get(node) || 0n) | mask);
    };
    function heroEquipment(hero, inventory, path) {
        const used = new Set();
        for (const [slot, names] of Object.entries(rules.heroEquipmentSlots)) {
            const ref = hero.equipment[slot];
            if (ref === null) continue;
            const node = resolve(ref, 'global', 'objects');
            requireValue(inventory.includes(node), `${path}.equipment.${slot}`, 'equipment outside hero inventory');
            requireValue(!used.has(node), `${path}.equipment.${slot}`, 'object occupies competing equipment slots');
            used.add(node);
            equip(node, bits(names), `${path}.equipment.${slot}`);
            if (slot === 'skin') skins.add(node);
        }
        for (const [slot, names] of Object.entries(rules.punishmentSlots)) {
            const ref = hero.punishment[slot];
            if (ref === null) continue;
            const node = resolve(ref, 'global', 'objects'), placement = node.record.placement;
            const carried = slot === 'ball' && inventory.includes(node);
            const free = node.partId === 'global' && placement.kind === 'free';
            const floor = node.partId === hero.level && placement.kind === 'floor';
            requireValue(carried || free || floor, `${path}.punishment.${slot}`, 'incompatible punishment ownership');
            requireValue(!punishmentUsed.has(node), `${path}.punishment.${slot}`, 'competing punishment references');
            punishmentUsed.add(node);
            equip(node, bits(names), `${path}.punishment.${slot}`);
            if (carried) carriedBalls.add(node);
        }
    }
    heroEquipment(state.global.hero, state.inventory, 'hero');
    const suspension = state.global.tutorial.suspension;
    if (suspension) {
        const ids = suspension.hero.inventory;
        requireValue(new Set(ids).size === ids.length, 'tutorial.suspension.hero.inventory', 'duplicate inventory identity');
        const inventory = ids.map(id => local('global', 'objects', id));
        requireValue(inventory.every(node => node.record.placement.kind === 'free'
            && !state.inventory.includes(node)), 'tutorial.suspension.hero.equipment', 'suspended equipment inventory must be sequestered free objects');
        heroEquipment(suspension.hero, inventory, 'tutorial.suspension.hero');
    }
    for (const node of byKind.get('monsters')?.values() || []) {
        let union = 0n;
        for (const object of node.contents) {
            const mask = worn.get(object) & aggregate;
            requireValue((union & mask) === 0n, `${node.id}.wornMask`, 'competing monster equipment slot');
            union |= mask;
            if (mask) equip(object, mask, `${object.id}.wornMask`);
        }
        if (node.record.wielded)
            equip(resolve(node.record.wielded, node.partId, 'objects'), flags.get('primary weapon'), `${node.id}.wielded`);
        requireValue(BigInt(node.record.wornMask) === union, `${node.id}.wornMask`, 'monster aggregate differs from carried armor/accessories');
    }
    for (const [node, mask] of worn) {
        requireValue((mask & ~artifacts) === (expected.get(node) || 0n), `${node.id}.wornMask`, 'worn mask disagrees with equipment or punishment references');
        let slots = mask & ~artifacts;
        if (skins.has(node)) slots &= ~flags.get('embedded skin');
        // mkobj.c:3499: a carried punishment ball may also occupy one weapon slot.
        if (carriedBalls.has(node) && (slots & weapons)) slots &= ~flags.get('punishment ball');
        requireValue((slots & (slots - 1n)) === 0n, `${node.id}.wornMask`, 'object occupies multiple worn slots');
    }
    const timers = byKind.get('timers') || new Map(), queue = state.global.scheduler.timerQueue;
    requireValue(queue.length === timers.size && new Set(queue).size === queue.length,
                 'scheduler.timerQueue', 'must cover every timer once');
    const timed = new Map();
    for (const id of queue) {
        const timer = timers.get(id);
        requireValue(timer, id, 'unknown queued timer');
        if (own(timer.record.target, '$ref')) {
            const target = resolve(timer.record.target, timer.partId, 'objects');
            timed.set(target, (timed.get(target) || 0) + 1);
        }
    }
    for (const node of byKind.get('objects')?.values() || [])
        requireValue(node.record.timersAttached === (timed.get(node) || 0), node.id, 'timer count mismatch');
    return { byRef, byKind, resolve, local };
}

export function decodeIsaac64(stream) {
    requireValue(stream.algorithm === 'isaac64' && stream.algorithmVersion === 1
        && stream.wordEncoding === 'u64-lower-hex-16', 'rng', 'unsupported algorithm');
    const word = text => {
        requireValue(typeof text === 'string' && /^[0-9a-f]{16}$/.test(text), 'rng', 'invalid word');
        return BigInt(`0x${text}`);
    };
    requireValue(Number.isInteger(stream.remaining) && stream.remaining >= 0 && stream.remaining <= 256,
                 'rng.remaining', 'invalid cursor');
    requireValue(stream.memory.length === 256 && stream.results.length === 256, 'rng', 'invalid state length');
    return { a: word(stream.accumulator), b: word(stream.lastResult), c: word(stream.counter),
             n: stream.remaining, m: stream.memory.map(word), r: stream.results.map(word) };
}

export function encodeIsaac64(ctx) {
    const word = value => {
        requireValue(typeof value === 'bigint' && value >= 0n && value <= U64_MAX,
                     'rng', 'expected unsigned 64-bit BigInt');
        return value.toString(16).padStart(16, '0');
    };
    requireValue(Number.isInteger(ctx.n) && ctx.n >= 0 && ctx.n <= 256, 'rng.n', 'invalid cursor');
    requireValue(ctx.m.length === 256 && ctx.r.length === 256, 'rng', 'invalid state length');
    return { algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
             accumulator: word(ctx.a), lastResult: word(ctx.b), counter: word(ctx.c),
             remaining: ctx.n, memory: Array.from(ctx.m, word), results: Array.from(ctx.r, word) };
}

function rngStates(value, decode) {
    if (plain(value) && (decode ? value.algorithm === 'isaac64' : own(value, 'a') && own(value, 'm') && own(value, 'r')))
        return decode ? decodeIsaac64(value) : encodeIsaac64(value);
    if (Array.isArray(value)) return value.map(v => rngStates(v, decode));
    if (!plain(value)) return value;
    const result = {};
    for (const [key, child] of Object.entries(value)) put(result, key, rngStates(child, decode));
    return result;
}

// Captured native records already have semantic scalar values. Internal
// history needs their identity graph without serializing and decoding JSON.
export function linkCapturedEntities(state, registry) {
    return entityGraph(state, null, registry);
}

/** Decode all normative owner records, exact ISAAC states, and shared identity
 * links. This function never imports gameplay, starts a session, or installs
 * into gstate. The returned records are mutable staged state; no original
 * record string is retained. contract = { schema, registry }. */
export function decodeLivesnap(input, contract) {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input).length : null;
    requireValue(bytes === null || bytes <= MAX_RECORD_BYTES, '$', 'record exceeds 32 MiB');
    let raw;
    try { raw = typeof input === 'string' ? JSON.parse(input) : jsonCopy(input); }
    catch (error) {
        if (error instanceof LivesnapError) throw error;
        throw new LivesnapError('$', `invalid JSON: ${error.message}`);
    }
    if (bytes === null)
        requireValue(new TextEncoder().encode(JSON.stringify(raw)).length <= MAX_RECORD_BYTES,
                     '$', 'record exceeds 32 MiB');
    closed(raw, ['format', 'config', 'settings', 'game'], [], '$');
    requireValue(raw.format === SESSION, '$.format', 'unsupported session format');
    const config = sessionConfig(raw.config);
    closed(raw.settings, ['historyEnabled'], [], 'settings');
    requireValue(typeof raw.settings.historyEnabled === 'boolean', 'settings.historyEnabled', 'expected boolean');
    requireValue(raw.game?.format === BUNDLE, 'game.format', 'unsupported bundle');
    const { schema, registry } = contract;
    const types = moduleTypes(raw.game, registry);
    types.refKinds = new WeakMap();
    const apply = schemaCodec(schema, types);
    const bundle = apply('bundle', raw.game);
    const global = bundle.parts.global;
    requireValue(global?.format === 'nethack-livesnap-global-1', 'global', 'missing global part');
    const levels = new Map();
    let presentation = null;
    for (const [id, part] of Object.entries(bundle.parts)) {
        requireValue(part.partId === id, id, 'part key/identity mismatch');
        if (part.format === 'nethack-livesnap-level-1') levels.set(id, part);
        else if (part.format === 'nethack-livesnap-presentation-1') {
            requireValue(id === 'presentation' && presentation === null, id, 'duplicate presentation');
            presentation = part;
        } else requireValue(id === 'global', id, 'unexpected part');
    }
    const state = { config, settings: raw.settings, manifest: bundle.manifest, global, levels, presentation };
    partIdentity(state);
    validateTime(state);
    validateModules(state, registry);
    validateMapDescriptions(state, registry);
    state.entities = entityGraph(state, types.refKinds, registry);
    state.global.rng = rngStates(state.global.rng, true);
    return state;
}

/** Encode the current staged records, including mutations through entity
 * identities and ISAAC contexts. This is not an export of the old input blob. */
export function encodeLivesnap(state, contract) {
    const global = { ...state.global, rng: rngStates(state.global.rng, false) };
    const parts = { global };
    for (const [id, level] of state.levels) put(parts, id, level);
    if (state.presentation) parts.presentation = state.presentation;
    const raw = { format: SESSION, config: state.config, settings: state.settings,
                  game: { format: BUNDLE, schemaVersion: 1, manifest: state.manifest, parts } };
    // Revalidate current values and links. No owner mutates during validation.
    decodeLivesnap(raw, contract);
    const types = moduleTypes(raw.game, contract.registry);
    types.refKinds = new WeakMap();
    const apply = schemaCodec(contract.schema, types);
    const result = { ...raw, game: apply('bundle', raw.game, true) };
    result.game.manifest.levels.sort((a, b) => a.levelId < b.levelId ? -1 : a.levelId > b.levelId ? 1 : 0);
    const text = JSON.stringify(sortedJSON(result));
    requireValue(new TextEncoder().encode(text).length <= MAX_RECORD_BYTES, '$', 'record exceeds 32 MiB');
    return text;
}
