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
// A relative path in the module tree, without a '..' component.
export const modulePath = path => matches(path, /^(?!\/|(.*\/)?\.\.\/)[\w./-]*\.mjs$/);
const levelId = value => matches(value, /^[a-z][a-z0-9-]{1,31}$/);
export const typeName = ({ id, name = id.split(':')[1].replaceAll('_', ' ') }) => name;
export const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
export const typeError = message => { throw new TypeError(message); };
export const extensionError = id => rule => typeError(`Extension ${id}: ${rule}`);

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
// monattk.h: attack types are AT_ numbers, damage types AD_ numbers.
export const attacks = {
    claw: 1, bite: 2, kick: 3, butt: 4, touch: 5, sting: 6,
    hug: 7, spit: 10, breath: 12, gaze: 15, tentacle: 16, weapon: 254,
};
export const damages = {
    physical: 0, magic_missile: 1, fire: 2, cold: 3, sleep: 4,
    shock: 6, poison: 7, acid: 8, blind: 11, stun: 12, slow: 13,
    paralyze: 14, drain_life: 15, drain_energy: 16, wound_legs: 17,
    stick: 19, rust: 24, confuse: 25, drain_dexterity: 30,
    drain_constitution: 31, disease: 33, decay: 34, hallucinate: 36, corrode: 42,
};
// monflag.h: M1_CARNIVORE, M1_HERBIVORE, both (M1_OMNIVORE) and M1_METALLIVORE.
export const diets = { none: 0, carnivore: 0x20000000, herbivore: 0x40000000, omnivore: 0x60000000, metal: 0x80000000 };
// A resistance is the MR_ bit of its place in the list.
export const resistances = ['fire', 'cold', 'sleep', 'disintegration', 'shock', 'poison', 'acid', 'stone'];
// monflag.h: MS_BELLOW (4) is not a declarable sound. No declaration can give undefined.
export const sounds = ['silent', 'bark', 'mew', 'roar', undefined, 'growl', 'squeak', 'squawk',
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
    if (typeof key !== 'string') typeError('Extension state key must be a string');
    if (key === '__host_enabled' && value !== true) typeError('Invalid extension enabled flag');
    const tooLong = s => typeof s === 'string' && s.length > 1048576 && [...s].length > 1048576;
    function visit(k, v, depth) {
        if (k === '__proto__' || (k === 'constructor' && v && Object.hasOwn(v, 'prototype')))
            typeError('Unsafe extension state member');
        if (depth > 256 || tooLong(k) || tooLong(v))
            typeError('Extension state exceeds save limits');
        if (v && typeof v === 'object')
            for (const name of Object.keys(v)) visit(name, v[name], depth + 1);
    }
    visit(key, value, 5);
}

// In-memory import rewriting (API.md "Module identity and loading").
// Visit JavaScript tokens, skipping comments and literal text (but not the
// expressions inside template strings). Only module specifiers are rewritten,
// and import(...) becomes dynamicName(...), see importTree.
// `variables` reports a top-level let or var: module state of its own.
export function rewriteModuleImports(source, staticURL, dynamicName) {
    // A lone quote is still a token if the literal is unfinished. The
    // module loader reports syntax errors after rewriting its specifiers.
    const token = /(\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)|(["'])(?:\\[\s\S]|(?!\2)[^\\])*\2|["']|[$\w]+|./gsy;
    const template = /(?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|(\$\{))/y;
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
                let part = take(template);
                for (; part?.[1]; part = take(template)) scan(true);
                if (!part) throw new SyntaxError('Unterminated template');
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

const optional = check => value => value === undefined || check(value);
export const boolean = optional(value => typeof value === 'boolean');
const integer = (low, high) => optional(value => inRange(value, low, high));
const list = (min, max) => optional(value => isList(value, min, max));
const text = (min, max) => value => plain(value, min, max);
const name = value => plain(value, 1, 40) && !value.includes(':');
const isNew = (seen, value) => !seen.has(value) && seen.add(value);
export const hasName = (table, value) => typeof value === 'string' && Object.hasOwn(table, value);

// Closed record validation, shared by module.json, exported declarations and
// api arguments. `rules` lists every member allowed, the first `required` of
// them present, and is checked in its order: { member: [check, what, rules of
// its elements, their label] }. An empty rule leaves the member to the caller.
// boolean, integer and list let an absent member pass, as optional() does.
export function checkRecord(record, rules, label, fail, required = 0) {
    const allowed = Object.keys(rules);
    if (!isRecord(record) || Object.keys(record).some(key => !allowed.includes(key))
        || allowed.slice(0, required).some(key => !Object.hasOwn(record, key))) fail(`invalid ${label} fields`);
    for (const [key, [check, what = key, elementRules, elementLabel]] of Object.entries(rules)) {
        if (check && !check(record[key])) fail(`invalid ${what}`);
        if (elementRules) for (const element of record[key] ?? []) checkRecord(element, elementRules, elementLabel, fail);
    }
}

// JSON with object keys sorted (arrays keep their order): equal for records
// that differ only in key order.
export const canonicalJSON = value => JSON.stringify(value, (name, member) => isRecord(member)
    ? Object.fromEntries(Object.keys(member).sort().map(key => [key, member[key]])) : member);

// module.json (API.md "Module identity and loading"): its id and entry must
// match the record's. The id is then taken.
export function readModuleManifest(record, ids, fail) {
    let manifest;
    try { manifest = JSON.parse(record.files['module.json']); } catch { fail('module.json must be JSON'); }
    checkRecord(manifest, {
        id: [id => matches(id, /^[a-z][a-z0-9_-]{1,31}$/) && id === record.id && isNew(ids, id), 'or duplicate id'],
        version: [integer(1, Infinity)],
        name: [text(1, 60), 'name or description'],
        description: [text(0, 160), 'name or description'],
        defaultEnabled: [value => boolean(value) || fail('defaultEnabled must be boolean')],
        entry: [entry => modulePath(entry) && entry === record.entry && entry in record.files],
        replaces: [], adds: [],
    }, 'module.json', fail, 6);
    const { replaces = 'sokoban', adds } = manifest;
    if ('replaces' in manifest && adds !== undefined) fail('adds and replaces are mutually exclusive');
    if (adds !== undefined) fail(`unsupported added branch ${adds}`);
    if (replaces !== 'sokoban') fail(`unsupported replacement branch ${replaces}`);
    return manifest;
}

// Content field tables. An empty rule defers validation of a material or
// color to the registry. `like` is checked after the other fields.
const contentRules = {
    object: {
        weight: [integer(0, 30000), 'object weight'],
        cost: [integer(0, 30000), 'object cost'],
        invokable: [boolean], holds: [boolean],
        fixed: [optional(text(1, 80)), 'fixed message'],
        material: [],
        like: [text(1, 80), 'object prototype'],
    },
    monster: {
        ...Object.fromEntries(Object.entries(monsterNumbers).map(([key, [, low, high]]) => [key, [integer(low, high)]])),
        flying: [boolean], breathless: [boolean], no_corpse: [boolean], killer: [optional(name)],
        diet: [optional(diet => hasName(diets, diet))],
        sound: [value => sounds.includes(value)],
        // A list without duplicates or unknown names is as long as its part of the vocabulary.
        resistances: [(values = []) => Array.isArray(values)
            && resistances.filter(r => values.includes(r)).length === values.length],
        attacks: [list(0, 6)],
        color: [],
        like: [text(1, 80), 'monster prototype'],
    },
    artifact: { object: [], cost: [integer(0, 100000), 'artifact cost'], identified: [boolean] },
};

// Content declarations (API.md §2): check namespaced IDs across all type kinds,
// admissible overrides, and artifact ownership. registerContent resolves the
// native prototypes and turns these records into engine types.
export function validateContent(content, fail) {
    checkRecord(content, { namespace: [stateKey], objects: [], monsters: [], artifacts: [] }, 'content', fail);
    // livesnap.schema.json phase2Added*Type keys: mod:<namespace>:<local>.
    const typeId = new RegExp(`^${content.namespace}:[a-z][a-z0-9_]{1,31}$`);
    const ids = new Set();
    for (const [kind, rules] of Object.entries(contentRules)) {
        const specs = content[kind + 's'];
        if (kind === 'artifact' && specs === undefined) continue;
        if (!Array.isArray(specs)) fail(`${kind}s must be an array`);
        for (const spec of specs) {
            if (!matches(spec?.id, typeId) || !isNew(ids, spec.id)) fail('invalid or duplicate type id');
            if (!name(typeName(spec))) fail('invalid type name');
            checkRecord(spec, { ...rules, id: [], name: [] }, kind, fail);
            if (kind === 'artifact') {
                if (spec.name === undefined) fail('invalid artifact name');
                if (!content.objects.some(object => object.id === spec.object)) fail('artifact must use an owned object type');
            }
            if (spec.holds !== undefined && !boxPrototypes.includes(spec.like)) fail('holds requires a box prototype');
            for (const attack of spec.attacks ?? []) {
                checkRecord(attack, {
                    type: [type => hasName(attacks, type), 'attack type'],
                    damage: [optional(damage => hasName(damages, damage)), 'attack damage'],
                    dice: [], sides: [],
                }, 'attack', fail);
                if (attack.dice === undefined || attack.sides === undefined) fail('attack dice and sides required');
                for (const key of ['dice', 'sides']) if (!inRange(attack[key], 0, 100)) fail(`invalid attack ${key}`);
            }
        }
    }
}

// Branch definition (API.md §2): only upward Sokoban replacements are supported.
// Check entry-to-top level IDs/builders and distinct saved state keys.
export function validateDefinition({ definition, replaces }, fail) {
    if (definition === undefined) {
        if (replaces) fail('branch declaration requires definition');
        return;
    }
    const ids = new Set(), keys = new Set();
    const key = value => stateKey(value) && isNew(keys, value);
    const requiredKey = [key, 'or duplicate state key'], optionalKey = [optional(key), 'or duplicate state key'];
    checkRecord(definition, {
        id: [levelId, 'branch definition'],
        nativeRole: [value => value === 'sokoban', 'branch definition'],
        direction: [value => value === 'up', 'branch definition'],
        displayName: [text(1, 40), 'branch name'],
        rulesName: [optional(text(1, 40)), 'rules name'],
        levels: [value => isList(value, 1, 5), 'branch levels', {
            id: [id => levelId(id) && isNew(ids, id), 'level id or builder'],
            build: [value => typeof value === 'function', 'level id or builder'],
            completionState: requiredKey,
            displayName: [optional(text(1, 40)), 'level name'],
            stashState: optionalKey, floatState: optionalKey, reflectionState: optionalKey,
            waterNames: [list(1), 'water names', {
                name: [value => matches(value, /^[a-z][a-z ]{0,29}$/), 'water name'],
                // [lx, ly, hx, hy]: 0 <= lx <= hx <= 79 and 0 <= ly <= hy <= 20.
                area: [optional(area => isList(area, 4, 4) && inRange(area[0], 0, area[2]) && inRange(area[2], 0, 79)
                    && inRange(area[1], 0, area[3]) && inRange(area[3], 0, 20))],
            }, 'water name'],
        }, 'level'],
        conducts: [list(0, 4), 'conducts', { state: requiredKey, text: [text(1, 60), 'conduct text'] }, 'conduct'],
    }, 'definition', fail);
}
