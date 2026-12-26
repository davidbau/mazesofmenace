// Resolve ES module requests in supplied trees, without the host filesystem.
import { parse } from '../vendor/es-module-lexer/lexer.js';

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
    const files = Object.entries(saved.files);
    return files.length === Object.keys(installed.files).length &&
        files.every(([name,text]) => typeof text === 'string' && Object.hasOwn(installed.files,name)
            && installed.files[name] === text);
}

// es-module-lexer import records: {s, e} span the specifier, d is the kind.
const STATIC_IMPORT = -1, IMPORT_META = -2;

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
    // A child URL also appears inside its parent's JS string literal. Escape both
    // quote styles and backslashes, plus URL delimiters, escapes and controls.
    return 'data:text/javascript,' + source.toWellFormed().replace(/[\x00-\x1f"'#%?\\]/g,
        c => '%' + c.charCodeAt(0).toString(16).padStart(2,'0'));
}

function entryURL({ files, entry, id }, parsed) {
    const serial = ++instance, urls = new Map();
    function visit(path) {
        const cached = urls.get(path);
        if (cached) return cached;
        if (cached === null) throw Error(id + ': cyclic import at ' + path);
        if (!Object.hasOwn(files, path)) throw Error(id + ': missing import ' + path);
        urls.set(path, null);
        const source = files[path];
        const [imports, exports] = parse(source, path);
        // Visit siblings in source order so postorder also gives static evaluation order.
        let code = '', cursor = 0;
        for (const { s: specifierStart, e: specifierEnd, d: kind, n: specifier } of imports) {
            if (kind === IMPORT_META) continue; // import.meta is local to the evaluated module.
            const target = visit(resolvePath(path, specifier));
            const replacement = kind === STATIC_IMPORT ? target : JSON.stringify(target);
            code += source.slice(cursor, specifierStart) + replacement;
            cursor = specifierEnd;
        }
        // Fresh module scope for every game, including a restored game.
        const url = moduleURL(code + source.slice(cursor)) + '#' + serial + '/' + id + '/' + path;
        urls.set(path, url);
        parsed.push([path, imports, exports]);
        return url;
    }
    return visit(entry);
}

// An ESM registry keeps imported data: URLs for the process lifetime. Compile
// clean static trees directly into fresh-scope factories so repeated or varied
// module loads leave no permanent ESM entries behind, falling back to ESM only
// for unsupported syntax.
const identifier = /^[A-Za-z_]\w*$/;
let previousTrees = [];

function parseTree({ files, entry, id }) {
    const seen = new Map(), parsed = [];
    function visit(path) {
        const state = seen.get(path);
        if (state === 1) return;
        if (state === 0) throw Error(id + ': cyclic import at ' + path);
        if (!Object.hasOwn(files, path)) throw Error(id + ': missing import ' + path);
        seen.set(path, 0);
        const [imports, exports] = parse(files[path], path);
        for (const { d: kind, n: specifier } of imports) {
            if (kind === IMPORT_META) continue;
            visit(resolvePath(path, specifier));
        }
        seen.set(path, 1);
        parsed.push([path, imports, exports]);
    }
    visit(entry);
    return parsed;
}

function compileTree(record, parsed) {
    const files = new Map();
    for (const [path, imports, exports] of parsed) {
        const source = record.files[path];
        if (/\\u|\b(?:arguments|eval|__dependencies)\b/.test(source)) return;
        const bindings = [], edits = [], declarations = [], exported = new Set();
        for (const { ss: statementStart, se: statementEnd, d: kind, n: specifier, a: assertion } of imports) {
            const statement = source.slice(statementStart, statementEnd);
            const match = /^import\s*(?:\{([\s\w,]*)\}\s*from\s*)?['"]/.exec(statement);
            if (kind !== STATIC_IMPORT || assertion >= 0 || !match) return;
            edits.push([statementStart, statementEnd, ';']);
            if (!match[1]?.trim()) continue; // Side effects still run in the ordered factory pass.
            const target = files.get(resolvePath(path, specifier));
            const props = match[1].trim().replace(/,\s*$/, '').split(',').map(s => s.trim().split(/\s+as\s+/));
            if (props.some(pair => pair.length > 2 || !pair.every(name => identifier.test(name)) || !target.exported.has(pair[0]))) return;
            for (const [name] of props) target.names.add(name);
            bindings.push('const {' + props.map(pair => pair.join(':')).join(',') + '}=__dependencies[' + target.index + '];');
        }
        for (const { s: nameStart, e: nameEnd, n: exportedName } of exports) {
            const match = /\bexport\s+((?:async\s+)?function\s+|const\s+)$/.exec(source.slice(0, nameStart));
            if (!match || !identifier.test(exportedName) || exportedName === 'then' || exported.has(exportedName)) return;
            exported.add(exportedName);
            edits.push([match.index, nameStart, match[1]]);
            if (match[1].includes('function')) declarations.push({start: nameStart, end: nameEnd, name: exportedName});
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
            const renames = declarations.map(({start, end}, i) => [start, end, '__declaration' + i]);
            const used = new RegExp('\\b(?:' + declarations.map(declaration => declaration.name).join('|') + ')\\b', 'g');
            proof = '(function(){' + rewrite([...edits, ...renames]).replace(used, 'eval') + '\n});';
        }
        files.set(path, {index:files.size, bindings, body:rewrite(edits), proof, exported, names:new Set()});
    }
    const entryNames = [...files.get(record.entry).exported].sort();
    const factories = [];
    for (const [path, {bindings, body, proof, names:requested}] of files) {
        const names = path === record.entry ? entryNames : [...requested];
        if (!names.every(name => identifier.test(name))) return;
        factories.push('function(__dependencies){' + bindings.join('\n') + '\n' + body
            + '\nreturn {' + names.join(',') + '};\n' + proof + '\n}');
    }
    let compiled;
    try {
        compiled = new Function('"use strict";return [' + factories.join(',\n') + '];')();
    } catch (error) {
        if (error instanceof SyntaxError) return;
        throw error;
    }
    return () => {
        const values = [];
        for (const factory of compiled) values.push(factory(values));
        const entry = values.at(-1), namespace = Object.create(null);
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
    // Snapshot the entire configuration before yielding to the first import.
    const current = Array.from(records, record => previousTrees.find(tree => sameModule(record, tree))
        ?? {id:record.id, entry:record.entry, files:{...record.files}});
    previousTrees = [...new Set([...current, ...previousTrees])].slice(0, Math.max(8, current.length));
    const result = new Map();
    for (const tree of current) {
        // Share only the compiled factory, never a game namespace.
        if (tree.factory === undefined) {
            let parsed;
            try { parsed = parseTree(tree); } catch { parsed = null; }
            tree.factory = (parsed && compileTree(tree, parsed)) || null;
        }
        if (tree.factory) result.set(tree.id, tree.factory());
        else result.set(tree.id, await import(entryURL(tree, [])));
    }
    return result;
}
