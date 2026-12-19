// Resolve ES module requests in supplied trees, without the host filesystem.
import { parse } from '../vendor/es-module-lexer/lexer.js';
import { encodeFileBytes } from './game-files.js';

export function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function closed(value, required, optional = []) {
    return isObject(value) && required.every(key => Object.hasOwn(value, key)) &&
        Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

export function sameModule(installed, saved) {
    if (!installed || installed.id !== saved.id || installed.entry !== saved.entry ||
        !isObject(installed.files) || !isObject(saved.files)) return false;
    return Object.keys(installed.files).length === Object.keys(saved.files).length &&
        Object.keys(saved.files).every(name => Object.hasOwn(installed.files, name) &&
            typeof saved.files[name] === 'string' && installed.files[name] === saved.files[name]);
}

let instance = 0;
function resolvePath(from, request) {
    if (typeof request !== 'string' || !/^\.\.?\/[A-Za-z0-9_./-]*\.mjs$/.test(request))
        throw Error('Expected a relative .mjs import in ' + from);
    const parts = from.split('/').slice(0, -1);
    for (const part of request.split('/')) {
        if (part === '..') {
            if (!parts.length) throw Error('Import leaves module tree in ' + from);
            parts.pop();
        } else if (part !== '.') parts.push(part);
    }
    return parts.join('/');
}

function moduleURL(source) {
    return 'data:text/javascript;base64,' + encodeFileBytes(new TextEncoder().encode(source));
}

function entryURL({ files, entry, id }, parsed) {
    const serial = ++instance, active = new Set(), urls = new Map();
    function visit(path) {
        if (urls.has(path)) return urls.get(path);
        if (!Object.hasOwn(files, path)) throw Error(id + ': missing import ' + path);
        if (active.has(path)) throw Error(id + ': cyclic import at ' + path);
        active.add(path);
        let source = files[path];
        const [imports, exports] = parse(source, path);
        for (const { s, e, d, n } of imports.slice().reverse()) {
            if (d === -2) continue; // import.meta is local to the evaluated module.
            const target = visit(resolvePath(path, n));
            source = source.slice(0, s) + (d === -1 ? target : JSON.stringify(target)) + source.slice(e);
        }
        // Fresh module scope for every game, including a restored game.
        const url = moduleURL(source) + '#' + serial + '/' + id + '/' + path;
        active.delete(path);
        urls.set(path, url);
        parsed.push([path, imports, exports]);
        return url;
    }
    return visit(entry);
}

// An ESM registry keeps imported URLs for the process lifetime. Repeated games
// with the same static tree can instead run its declarations in fresh scopes.
const identifier = /^[A-Za-z_]\w*$/;
let previousTrees = [];

async function compileTree(record, parsed, entryNames) {
    const files = new Map(), dependencies = new Map(), entryPath = record.entry;
    for (const [path, imports, exports] of parsed) {
        const source = record.files[path];
        if (/\\u|\b(?:arguments|eval|__dependencies)\b/.test(source)) return;
        const deps = [], bindings = [], edits = [], declarations = [];
        for (const { ss, se, d, n, a } of imports) {
            const match = /^import\s*\{([\s\w,]*)\}\s*from\s*['"]/.exec(source.slice(ss, se));
            if (d !== -1 || a >= 0 || !match) return;
            const target = resolvePath(path, n);
            const props = match[1].trim().replace(/,\s*$/, '').split(',').map(s => s.trim().split(/\s+as\s+/));
            if (props.some(pair => pair.length > 2 || !pair.every(name => identifier.test(name)))) return;
            const requested = dependencies.get(target) ?? new Set();
            for (const [name] of props) requested.add(name);
            dependencies.set(target, requested);
            bindings.push('const {' + props.map(pair => pair.join(':')).join(',') + '}=__dependencies[' + deps.length + '];');
            deps.push(target);
            edits.push([ss, se, ';']);
        }
        for (const { s, e, n } of exports) {
            const match = /\bexport\s+((?:async\s+)?function\s+|const\s+)$/.exec(source.slice(0, s));
            if (!match || !identifier.test(n) || n === 'then') return;
            edits.push([match.index, s, match[1]]);
            if (match[1].includes('function')) declarations.push({s, e, n});
        }
        function rewrite(changes) {
            let result = source;
            for (const [start, end, text] of changes.sort((a, b) => b[0] - a[0]))
                result = result.slice(0, start) + text + result.slice(end);
            return result;
        }
        // Imports below become const bindings. A strict-mode parser rejects
        // every write to eval, including destructuring, updates and for-of.
        // Test the uses of exported function names while keeping their own
        // declarations legal. Other unsupported forms use the original ESM path.
        let proof = '';
        if (declarations.length) {
            const renames = declarations.map(({s, e}, i) => [s, e, '__declaration' + i]);
            const used = new RegExp('\\b(?:' + declarations.map(d => d.n).join('|') + ')\\b', 'g');
            proof = '(function(){' + rewrite([...edits, ...renames]).replace(used, 'eval') + '\n});';
        }
        files.set(path, {deps, bindings, body:rewrite(edits), proof});
    }
    const factories = [];
    for (const [path, file] of files) {
        const {bindings, body, proof} = file;
        files.set(path, {deps:file.deps, index:factories.length});
        const names = path === entryPath ? entryNames : [...dependencies.get(path) ?? []];
        if (!names.every(name => identifier.test(name))) return;
        factories.push('function(__dependencies){' + bindings.join('\n') + '\n' + body
            + '\nreturn {' + names.join(',') + '};\n' + proof + '\n}');
    }
    let compiled;
    try {
        compiled = (await import(moduleURL('export default [' + factories.join(',\n') + ']'))).default;
    } catch (error) {
        if (error instanceof SyntaxError) return;
        throw error;
    }
    return () => {
        const values = new Map();
        function evaluate(path) {
            if (!values.has(path)) {
                const {deps, index} = files.get(path), factory = compiled[index];
                values.set(path, factory(deps.map(evaluate)));
            }
            return values.get(path);
        }
        const entry = evaluate(entryPath), namespace = Object.create(null);
        for (const name of entryNames)
            Object.defineProperty(namespace, name, {value:entry[name], enumerable:true, writable:true});
        Object.defineProperty(namespace, Symbol.toStringTag, {value:'Module'});
        Object.preventExtensions(namespace);
        return new Proxy(namespace, {set:() => false, defineProperty(target, key, descriptor) {
            const prior = Object.getOwnPropertyDescriptor(target, key);
            return !!prior && !('get' in descriptor || 'set' in descriptor)
                && (!('value' in descriptor) || Object.is(descriptor.value, prior.value))
                && ['configurable','enumerable','writable'].every(k => !(k in descriptor) || descriptor[k] === prior[k]);
        }});
    };
}

export async function buildExtensionImports(records) {
    const result = new Map(), current = [];
    for (const record of records) {
        let tree = previousTrees.find(prior => sameModule(record, prior));
        let namespace;
        // Only a second load needs factories. The first uses the native module graph.
        if (tree?.plan) {
            tree.instantiate = await compileTree(tree, ...tree.plan);
            tree.plan = null;
        }
        if (tree?.instantiate) namespace = await Promise.resolve().then(tree.instantiate);
        else {
            const parsed = [], firstLoad = !tree;
            tree ??= {id:record.id, entry:record.entry, files:{...record.files}};
            namespace = await import(entryURL(tree, parsed));
            if (firstLoad) tree.plan = Object.prototype.toString.call(namespace) === '[object Module]'
                && [parsed, Object.keys(namespace)];
        }
        current.push(tree);
        result.set(tree.id, namespace);
    }
    // Alternating saves can return to earlier source trees. Keep factories, never game instances.
    previousTrees = [...new Set([...current, ...previousTrees])].slice(0, Math.max(8, current.length));
    return result;
}
