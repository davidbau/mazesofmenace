// Validation for the Phase II extension host (phase2/extensions/API.md).
// rewriteModuleImports finds specifiers for extensions.js importTree. Before
// play, validateContent and validateDefinition check the exported declarations.
// During play, checkExtensionState checks already-cloned JSON against portable
// State limits, and extensionEvents tells the dispatcher when to stop a hook.

// Manifest and declaration field helpers (API.md "Module identity and loading", §2).
export const inRange = (value, low, high) => Number.isSafeInteger(value) && value >= low && value <= high;
export const isList = (value, min, max = Infinity) => Array.isArray(value) && inRange(value.length, min, max);
export const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
export const plain = (value, min, max) => matches(value, /^[ -~]*$/) && inRange(value.length, min, max);
const stateKey = value => matches(value, /^[a-z][a-z0-9_]{1,31}$/);
const levelId = value => matches(value, /^[a-z][a-z0-9-]{1,31}$/);
export const typeName = spec => spec.name === undefined ? spec.id.split(':')[1].replaceAll('_', ' ') : spec.name;
export const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
export const extensionError = id => rule => { throw new TypeError(`Extension ${id}: ${rule}`); };

// Hook result policies (API.md §3): the listener answers that stop dispatch.
// An empty list is notification-only, so every listener runs.
export const extensionEvents = {
    cmd_before: [false, 'handled'], hero_step: [false], hero_bump: [], hero_kick: [false], hero_climb: [false],
    door_message: [], // the first non-empty string, see stopsDispatch
    attack_monster: [false], hero_attack_monster: [false], pick_lock: [false], pickup: [],
    object_used: [true, 'used_up'],
    monster_lifesave: [true], monster_action: [false], monster_attack_hero: [false],
    monster_killed: [], chat: [true], level_leave: [], level_travel: [], end_turn: [],
};
export function stopsDispatch(event, result, payload) {
    if (event === 'door_message') return matches(result, /./s);
    // object_used: a loot or broken use never stops the dispatch.
    return extensionEvents[event].includes(result) && !['loot', 'broken'].includes(payload?.how);
}

// Content vocabulary (API.md §2 "content"): map spec names to engine constants.
export const attacks = {
    claw:'CLAW', bite:'BITE', kick:'KICK', butt:'BUTT', touch:'TUCH', sting:'STNG',
    hug:'HUGS', spit:'SPIT', breath:'BREA', gaze:'GAZE', tentacle:'TENT', weapon:'WEAP',
};
export const damages = {
    physical:'PHYS', magic_missile:'MAGM', fire:'FIRE', cold:'COLD', sleep:'SLEE',
    shock:'ELEC', poison:'DRST', acid:'ACID', blind:'BLND', stun:'STUN', slow:'SLOW',
    paralyze:'PLYS', drain_life:'DRLI', drain_energy:'DREN', wound_legs:'LEGS',
    stick:'STCK', rust:'RUST', confuse:'CONF', drain_dexterity:'DRDX',
    drain_constitution:'DRCO', disease:'DISE', decay:'DCAY', hallucinate:'HALU', corrode:'CORR',
};
export const resistances = ['fire', 'cold', 'sleep', 'disintegration', 'shock', 'poison', 'acid', 'stone'];
// monflag.h: MS_BELLOW (4) is not a declarable sound.
export const sounds = ['silent', 'bark', 'mew', 'roar', null, 'growl', 'squeak', 'squawk',
    'chirp', 'hiss', 'buzz', 'grunt', 'neigh', 'moo', 'wail'];
export const monsterNumbers = {
    level:['mlevel', 0, 49], speed:['mmove', 0, 60], ac:['ac', -40, 10],
    magic_resistance:['mr', 0, 100], alignment:['maligntyp', -20, 20],
    weight:['cwt', 0, 30000], nutrition:['cnutrit', 0, 30000],
};
export const boxPrototypes = ['large box', 'chest'];

// API.md §1 "Persistent State" and phase2/state/FIELDS.md §4.1.1.
// `value` is already a JSON clone (or read from a save). It starts at
// depth five in the global State document.
export function checkExtensionState(key, value) {
    if (typeof key !== 'string') throw new TypeError('Extension state key must be a string');
    if (key === '__host_enabled' && value !== true) throw new TypeError('Invalid extension enabled flag');
    const tooLong = s => typeof s === 'string' && s.length > 1048576 && [...s].length > 1048576;
    function visit(k, v, depth) {
        if (k === '__proto__' || (k === 'constructor' && v && Object.hasOwn(v, 'prototype')))
            throw new TypeError('Unsafe extension state member');
        if (depth > 256 || tooLong(k) || tooLong(v))
            throw new TypeError('Extension state exceeds save limits');
        if (v && typeof v === 'object')
            for (const name of Object.keys(v)) visit(name, v[name], depth + 1);
    }
    visit(key, value, 5);
}

// In-memory import rewriting (API.md "Module identity and loading").
// Visit JavaScript tokens, skipping comments and literal text (but not the
// expressions inside template strings). Only module specifiers are rewritten.
// `variables` reports a top-level let or var: module state of its own.
export function rewriteModuleImports(source, staticURL, dynamicName) {
    // A lone quote is still a token if the literal is unfinished. The
    // module loader reports syntax errors after rewriting its specifiers.
    const token = /(\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)|(["'])(?:\\[\s\S]|(?!\2)[^\\])*\2|["']|[$\w]+|./gsy;
    const template = /(?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|\$\{)/y;
    const regexp = /(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/iy;
    const out = []; // the text taken so far, one entry for each match
    let pos = 0, dynamic = false, variables = false;
    // Take what `pattern` matches at the current position, if it does.
    function take(pattern) {
        pattern.lastIndex = pos;
        const match = pattern.exec(source);
        if (match) {
            pos = pattern.lastIndex;
            out.push(match[0]);
        }
        return match;
    }
    function scan(substitution) {
        let prev = '', before = '', prevIndex, depth = 0;
        while (pos < source.length) {
            let [t, ignored] = take(token);
            if (ignored) continue;
            const index = out.length - 1;
            if (t === '`') {
                for (;;) {
                    const part = take(template);
                    if (!part) throw new SyntaxError('Unterminated template');
                    if (part[0].endsWith('`')) break;
                    scan(true);
                }
            } else if (t === '/' && (!prev || /^(?:[([{:;,=!?&|*+%~-]|return|throw|yield|case|await|void|typeof|delete|>)$/.test(prev))) {
                if (take(regexp)) t = '/regexp/';
            } else if (t === '{') depth++;
            else if (t === '}' && --depth < 0 && substitution) return;
            else if (/^["']/.test(t) && (prev === 'from' || prev === 'import')) {
                // Let the JS engine decode escapes in a quoted specifier. t
                // is exactly one string token, never an arbitrary expression.
                const spec = t.includes('\\') ? Function(`"use strict"; return ${t}`)() : t.slice(1, -1);
                out[index] = JSON.stringify(staticURL(spec));
            } else if (t === '(' && prev === 'import' && before !== '.' && before !== '#') {
                dynamic = true;
                out[prevIndex] = dynamicName;
            } else if (!depth && !substitution && (t === 'let' || t === 'var')) variables = true;
            before = prev; prev = t; prevIndex = index;
        }
    }
    scan(false);
    return { source: out.join(''), dynamic, variables };
}

const integer = (low, high) => value => inRange(value, low, high);
const boolean = value => typeof value === 'boolean';
const name = value => plain(value, 1, 40) && !value.includes(':');
export const hasName = (table, value) => typeof value === 'string' && Object.hasOwn(table, value);

// Closed record validation, shared by module.json and exported declarations.
export function checkClosedRecord(record, allowed, label, fail, required = []) {
    if (!isRecord(record) || Object.keys(record).some(key => !allowed.includes(key))
        || required.some(key => !Object.hasOwn(record, key))) fail(`invalid ${label} fields`);
}

// JSON with object keys sorted (arrays keep their order): equal for records
// that differ only in key order.
export const canonicalJSON = value => JSON.stringify(value, (name, member) => isRecord(member)
    ? Object.fromEntries(Object.keys(member).sort().map(key => [key, member[key]])) : member);

// Content field tables also define the allowed keys. An empty rule
// defers validation of a prototype, material or color to the registry.
const contentRules = {
    object: {
        like: [],
        weight: [integer(0, 30000), 'object weight'],
        cost: [integer(0, 30000), 'object cost'],
        invokable: [boolean], holds: [boolean],
        fixed: [value => plain(value, 1, 80), 'fixed message'],
        material: [],
    },
    monster: {
        like: [],
        ...Object.fromEntries(Object.entries(monsterNumbers).map(([key, [, low, high]]) => [key, [integer(low, high)]])),
        flying: [boolean], breathless: [boolean], no_corpse: [boolean], killer: [name],
        diet: [value => ['none', 'carnivore', 'herbivore', 'omnivore', 'metal'].includes(value)],
        sound: [value => value !== null && sounds.includes(value)],
        resistances: [values => Array.isArray(values) && new Set(values).size === values.length
            && Array.from(values).every(r => resistances.includes(r))],
        attacks: [values => isList(values, 0, 6)],
        color: [],
    },
    artifact: { object: [], cost: [integer(0, 100000), 'artifact cost'], identified: [boolean] },
};

// Content declarations (API.md §2): check namespaced IDs across all type kinds,
// admissible overrides, and artifact ownership. registerContent resolves the
// native prototypes and turns these records into engine types.
export function validateContent({ id, content }) {
    const fail = extensionError(id);
    checkClosedRecord(content, ['namespace', 'objects', 'monsters', 'artifacts'], 'content', fail);
    // livesnap.schema.json phase2Added*Type keys: mod:<namespace>:<local>.
    if (!stateKey(content.namespace)) fail('invalid namespace');
    const prefix = content.namespace + ':';
    const ids = new Set();
    for (const [kind, rules] of Object.entries(contentRules)) {
        const specs = content[kind + 's'];
        if (kind === 'artifact' && specs === undefined) continue;
        if (!Array.isArray(specs)) fail(`${kind}s must be an array`);
        for (const spec of specs) {
            if (typeof spec?.id !== 'string' || !spec.id.startsWith(prefix)
                || !stateKey(spec.id.slice(prefix.length)) || ids.has(spec.id))
                fail('invalid or duplicate type id');
            ids.add(spec.id);
            if (!name(typeName(spec))) fail('invalid type name');
            checkClosedRecord(spec, ['id', 'name', ...Object.keys(rules)], kind, fail);
            for (const [key, [check, label = key]] of Object.entries(rules))
                if (check && spec[key] !== undefined && !check(spec[key])) fail(`invalid ${label}`);
            if (kind === 'artifact') {
                if (spec.name === undefined) fail('invalid artifact name');
                if (!content.objects.some(object => object.id === spec.object)) fail('artifact must use an owned object type');
            } else if (!plain(spec.like, 1, 80)) {
                fail(`invalid ${kind} prototype`);
            } else if (kind === 'object') {
                if (spec.holds !== undefined && !boxPrototypes.includes(spec.like)) fail('holds requires a box prototype');
            } else {
                for (const attack of spec.attacks || []) {
                    checkClosedRecord(attack, ['type', 'damage', 'dice', 'sides'], 'attack', fail);
                    if (!hasName(attacks, attack.type)) fail('invalid attack type');
                    if (attack.damage !== undefined && !hasName(damages, attack.damage)) fail('invalid attack damage');
                    if (attack.dice === undefined || attack.sides === undefined) fail('attack dice and sides required');
                    for (const key of ['dice', 'sides']) if (!inRange(attack[key], 0, 100)) fail(`invalid attack ${key}`);
                }
            }
        }
    }
}

const optionalName = value => value === undefined || plain(value, 1, 40);

// Branch definition (API.md §2): only upward Sokoban replacements are supported.
// Check entry-to-top level IDs/builders and distinct saved state keys.
export function validateDefinition({ id, definition: def, replaces }) {
    const fail = extensionError(id);
    if (def === undefined) {
        if (replaces) fail('branch declaration requires definition');
        return;
    }
    checkClosedRecord(def, ['id', 'nativeRole', 'displayName', 'rulesName', 'conducts', 'direction', 'levels'], 'definition', fail);
    if (!levelId(def.id) || def.nativeRole !== 'sokoban' || def.direction !== 'up') fail('invalid branch definition');
    if (!plain(def.displayName, 1, 40)) fail('invalid branch name');
    if (!optionalName(def.rulesName)) fail('invalid rules name');
    if (!isList(def.levels, 1, 5)) fail('invalid branch levels');
    const ids = new Set(), keys = new Set();
    const key = value => {
        if (!stateKey(value) || keys.has(value)) fail('invalid or duplicate state key');
        keys.add(value);
    };
    const stateFields = ['stashState', 'floatState', 'reflectionState'];
    for (const level of def.levels) {
        checkClosedRecord(level, ['id', 'displayName', 'completionState', ...stateFields, 'waterNames', 'build'], 'level', fail);
        if (!levelId(level.id) || ids.has(level.id) || typeof level.build !== 'function')
            fail('invalid level id or builder');
        ids.add(level.id);
        key(level.completionState);
        if (!optionalName(level.displayName)) fail('invalid level name');
        for (const field of stateFields) if (level[field] !== undefined) key(level[field]);
        if (level.waterNames === undefined) continue;
        if (!isList(level.waterNames, 1)) fail('invalid water names');
        for (const water of level.waterNames) {
            checkClosedRecord(water, ['name', 'area'], 'water name', fail);
            if (!matches(water.name, /^[a-z][a-z ]{0,29}$/)) fail('invalid water name');
            const area = water.area;
            // [lx, ly, hx, hy]: 0 <= lx <= hx <= 79 and 0 <= ly <= hy <= 20.
            if (area !== undefined && (!isList(area, 4, 4)
                || !inRange(area[0], 0, area[2]) || !inRange(area[2], 0, 79)
                || !inRange(area[1], 0, area[3]) || !inRange(area[3], 0, 20))) fail('invalid area');
        }
    }
    if (def.conducts !== undefined) {
        if (!isList(def.conducts, 0, 4)) fail('invalid conducts');
        for (const conduct of def.conducts) {
            checkClosedRecord(conduct, ['state', 'text'], 'conduct', fail);
            key(conduct.state);
            if (!plain(conduct.text, 1, 60)) fail('invalid conduct text');
        }
    }
}
