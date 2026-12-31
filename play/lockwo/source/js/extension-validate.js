// Validation for the Phase II extension host (phase2/extensions/API.md).
// importTree resolves module specifiers in the validated file tree. Before
// play, validateContent and validateDefinition check the exported declarations.
// During play, checkExtensionState checks already-cloned JSON against portable State limits.

// Manifest and declaration field helpers (API.md "Module identity and loading", §2).
export const inRange = (value, low, high) => Number.isSafeInteger(value) && value >= low && value <= high;
export const isList = (value, min, max = Infinity) => Array.isArray(value) && inRange(value.length, min, max);
export const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
export const plain = (value, min, max) => matches(value, /^[ -~]*$/) && inRange(value.length, min, max);
const stateKey = value => matches(value, /^[a-z][a-z0-9_]{1,31}$/);
// A relative path in the module tree, without a '..' component.
const modulePath = path => matches(path, /^(?!\/|(.*\/)?\.\.\/)[\w./-]*\.mjs$/);
const pathParts = path => path.split('/').filter(part => part && part !== '.');
const levelId = value => matches(value, /^[a-z][a-z0-9-]{1,31}$/);
export const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
export const typeError = message => { throw new TypeError(message); };
export const invalid = subject => typeError(`Invalid ${subject}`);
export const extensionError = id => rule => typeError(`Extension ${id}: ${rule}`);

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
    if (key === '__host_enabled' && value !== true) invalid('extension enabled flag');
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

// Resolve only relative imports within the supplied, validated in-memory tree.
// A file with a top-level let or var gets a per-game URL so state starts over
// with each install (API.md "Persistence"), as does every file importing it.
// Other files share the native ESM cache across games.
let installs = 0;
export async function importTree({ record, files }, fail) {
    const generation = ++installs;
    const urls = { __proto__: null };
    function resolve(from, spec) {
        if (!/^\.\.?\//.test(spec)) fail(`external import ${spec}`);
        const parts = [];
        // The first '..' steps from the importing file to its directory.
        for (const part of pathParts(`${from}/../${spec}`))
            if (part !== '..') parts.push(part);
            else if (!parts.pop()) fail(`import outside module tree: ${spec}`);
        return parts.join('/');
    }
    // The private function appended to each file for its dynamic imports goes
    // through the same resolver and native ESM cache. Rebind it on every install.
    // The call keeps its text: import(v) can also head a method.
    const bridge = `data:text/javascript,export let load;export function bind(f){load=f}#${record.id}`;
    // Visit JavaScript tokens, skipping comments and literal text (but not
    // expressions inside templates). Only specifiers and import(...) change.
    function rewriteModuleImports(path, importers = []) {
        if (urls[path]) return urls[path];
        if (importers.includes(path)) fail(`cyclic static import ${path}`);
        const source = files.get(path) ?? fail(`missing module file ${path}`);
        let local = '__nh_import';
        while (source.includes(local)) local += '_';
        // A lone quote is still a token if the literal is unfinished. The
        // module loader reports syntax errors after rewriting its specifiers.
        const token = /(\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)|(["'])(?:\\[\s\S]|(?!\2)[^\\])*\2|["']|[$\w]+|./gsy;
        const template = /(?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|(\$\{))/y;
        const regexp = /(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/iy;
        const out = []; // the text taken so far, one entry for each match
        const braces = []; // those now open: true for a template's
        let pos = 0, generationTag = '', before = '', prev = '', prevIndex;
        function take(pattern) {
            pattern.lastIndex = pos;
            const match = pattern.exec(source);
            if (match) {
                pos = pattern.lastIndex;
                out.push(match[0]);
            }
            return match;
        }
        while (pos < source.length) {
            let [t, ignored] = take(token);
            if (ignored) continue;
            if (t === '`' || (t === '}' && braces.pop())) {
                braces.push(true);
                const part = take(template);
                if (!part) break;
                // Code follows the opening of a substitution, else the literal ends.
                t = part[1] ? '' : '`';
                if (t) braces.pop();
            } else if (t === '/' && (!prev || /^(?:[([{:;,=!?&|*+%~-]|return|throw|yield|case|await|void|typeof|delete|>)$/.test(prev))) {
                if (take(regexp)) t = '/regexp/';
            } else if (t === '{') braces.push(false);
            else if (/^["']/.test(t) && (prev === 'from' || prev === 'import')) {
                // Let the JS engine decode escapes in a quoted specifier. t
                // is exactly one string token, never an arbitrary expression.
                const spec = t.includes('\\') ? Function(`"use strict"; return ${t}`)() : t.slice(1, -1);
                out[out.length - 1] = JSON.stringify(rewriteModuleImports(resolve(path, spec), [...importers, path]));
            } else if (t === '(' && prev === 'import' && before !== '.' && before !== '#') {
                out[prevIndex] = local;
            } else if (!braces.length && (t === 'let' || t === 'var')) generationTag = `?${generation}`;
            before = prev;
            prev = t;
            prevIndex = out.length - 1;
        }
        if (braces.includes(true)) throw new SyntaxError('Unterminated template');
        out.push(`\nimport {load as ${local}_load} from "${bridge}";`,
            `\nfunction ${local}(spec,options){return ${local}_load("${path}",spec,options)}\n`);
        return urls[path] = 'data:text/javascript,'
            + encodeURIComponent(`${out.join('')}\n//# sourceURL=extension:${record.id}/${path}${generationTag}\n`);
    }
    (await import(bridge)).bind(async (from, spec, options) => import(rewriteModuleImports(resolve(from, String(spec))), options));
    return import(rewriteModuleImports(pathParts(record.entry).join('/')));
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

// API.md "Module identity and loading": validate the whole record without
// evaluating any code. Only the .mjs files go into the import tree.
export function readModuleManifest(record, ids, files) {
    const fail = extensionError(record?.id);
    checkRecord(record, { id: [], entry: [], files: [] }, 'module record', fail, 3);
    if (!isRecord(record.files)) fail('files must be an object');
    if (!('module.json' in record.files)) fail('missing module.json');
    for (const [path, source] of Object.entries(record.files)) {
        if (typeof source !== 'string' || (path !== 'module.json' && !modulePath(path))) fail(`invalid file ${path}`);
        const canonical = pathParts(path).join('/');
        if (files.has(canonical)) fail(`duplicate file ${path}`);
        files.set(canonical, source);
    }
    files.delete('module.json');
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
    if (adds !== undefined)
        fail('replaces' in manifest ? 'adds and replaces are mutually exclusive' : `unsupported added branch ${adds}`);
    if (replaces !== 'sokoban') fail(`unsupported replacement branch ${replaces}`);
    return { ...manifest, files, record };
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

// Content declarations (API.md §2). One index checks uniqueness across all
// kinds and queues each declaration for registration in that same order.
// Do not register anything until all fields, including attacks, are valid.
export function validateContent(content, fail) {
    const declarations = new Map();
    checkRecord(content, { namespace: [stateKey], objects: [], monsters: [], artifacts: [] }, 'content', fail);
    // livesnap.schema.json phase2Added*Type keys: mod:<namespace>:<local>.
    const typeId = new RegExp(`^${content.namespace}:[a-z][a-z0-9_]{1,31}$`);
    for (const [kind, rules] of Object.entries(contentRules)) {
        const specs = content[kind + 's'];
        if (kind === 'artifact' && specs === undefined) continue;
        if (!Array.isArray(specs)) fail(`${kind}s must be an array`);
        for (const spec of specs) {
            if (!matches(spec?.id, typeId) || declarations.has(spec.id)) fail('invalid or duplicate type id');
            const { id, name: typeName = id.split(':')[1].replaceAll('_', ' ') } = spec;
            if (!name(typeName)) fail('invalid type name');
            declarations.set(id, { kind, spec, typeName });
            checkRecord(spec, { ...rules, id: [], name: [] }, kind, fail);
            if (kind === 'artifact') {
                if (spec.name === undefined) fail('invalid artifact name');
                if (declarations.get(spec.object)?.kind !== 'object') fail('artifact must use an owned object type');
            }
            if (spec.holds !== undefined && !boxPrototypes.includes(spec.like)) fail('holds requires a box prototype');
            for (const attack of spec.attacks ?? []) {
                checkRecord(attack, {
                    type: [type => hasName(attacks, type), 'attack type'],
                    damage: [optional(damage => hasName(damages, damage)), 'attack damage'],
                    dice: [], sides: [],
                }, 'attack', fail);
                if ([attack.dice, attack.sides].includes(undefined)) fail('attack dice and sides required');
                for (const key of ['dice', 'sides']) if (!inRange(attack[key], 0, 100)) fail(`invalid attack ${key}`);
            }
        }
    }
    return declarations;
}

// Branch definition (API.md §2): only upward Sokoban replacements are supported.
// Check entry-to-top level IDs/builders and distinct saved state keys.
export function validateDefinition(definition, fail) {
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
