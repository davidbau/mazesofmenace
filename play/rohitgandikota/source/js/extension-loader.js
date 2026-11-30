// phase2/README.md:124-128; extensions/API.md:101-111,175-191.
// Link the supplied source map in memory. Native import() evaluates each module.
import { init, parse } from './vendor/es-module-lexer.js';

let nextGraph = 0;
const graphs = new Map();

function normalize(path, label) {
    const parts = [];
    for (const part of path.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
            if (!parts.length) throw new TypeError(`${label}: import escapes the module tree`);
            parts.pop();
        } else {
            parts.push(part);
        }
    }
    return parts.join('/');
}

function resolve(graph, from, specifier) {
    // Template conversion has import()'s TypeError for a Symbol specifier.
    const name = `${specifier}`;
    const label = `extension '${graph.id}', ${from}`;
    if ((!name.startsWith('./') && !name.startsWith('../'))
        || !/^[A-Za-z0-9_.\/-]+$/.test(name))
        throw new TypeError(`${label}: import must be a relative module-tree path: ${name}`);
    const slash = from.lastIndexOf('/');
    const target = normalize(from.slice(0, slash + 1) + name, label);
    if (!graph.files.has(target)) throw new TypeError(`${label}: missing module file ${target}`);
    return target;
}

function dataURL(source, identity) {
    const bytes = new TextEncoder().encode(source);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return `data:text/javascript;base64,${btoa(binary)}#${identity}`;
}

function link(graph, path, stack = []) {
    if (graph.urls.has(path)) return graph.urls.get(path);
    if (stack.includes(path))
        throw new TypeError(`extension '${graph.id}': static import cycle is not yet supported: ${[...stack, path].join(' -> ')}`);
    const source = graph.files.get(path);
    const [imports] = parse(source, `${graph.id}/${path}`);
    const edits = [];
    let dynamic = false, local = '__extensionImport';
    while (source.includes(local)) local += '_';
    for (const item of imports) {
        if (item.d === -2) continue; // native import.meta
        if (item.d === -1) {
            const target = resolve(graph, path, item.n);
            const url = link(graph, target, [...stack, path]);
            // Static s/e exclude quotes; the lexer handles escapes and re-exports.
            edits.push({ start: item.s - 1, end: item.e + 1, text: JSON.stringify(url) });
        } else {
            // Ordinary dynamic import only. Source/defer phases have different semantics.
            if (item.t !== 2)
                throw new TypeError(`extension '${graph.id}', ${path}: unsupported dynamic import phase`);
            if (item.n !== undefined) resolve(graph, path, item.n);
            dynamic = true;
            edits.push({ start: item.ss, end: item.d + 1,
                text: `${local}(${JSON.stringify(graph.key)}, ${JSON.stringify(path)}, ` });
        }
    }
    edits.sort((a, b) => b.start - a.start);
    let transformed = source;
    for (const edit of edits)
        transformed = transformed.slice(0, edit.start) + edit.text + transformed.slice(edit.end);
    if (dynamic) {
        transformed = `import { importFromFiles as ${local} } from ${JSON.stringify(import.meta.url)};\n`
            + transformed;
    }
    const url = dataURL(transformed, `extension=${encodeURIComponent(graph.id)}&graph=${graph.key}&file=${encodeURIComponent(path)}`);
    graph.urls.set(path, url);
    return url;
}

// Used by transformed dynamic imports, not by the public gameplay API.
export async function importFromFiles(key, from, specifier, options) {
    const graph = graphs.get(key);
    if (!graph) throw new TypeError('extension module session is closed');
    return import(link(graph, resolve(graph, from, specifier)), options);
}

export async function loadModules(choices, register) {
    if (typeof register !== 'function') throw new TypeError('module registration callback is required');
    await init();
    const keys = [];
    function close() {
        for (const key of keys) graphs.delete(key);
    }
    try {
        for (const choice of choices) {
            if (!choice.enabled) continue;
            const graph = { id: choice.id, key: String(++nextGraph), files: new Map(), urls: new Map() };
            for (const [name, text] of Object.entries(choice.files)) {
                if (name === 'module.json') continue;
                const path = normalize(name, `extension '${choice.id}'`);
                if (graph.files.has(path) && graph.files.get(path) !== text)
                    throw new TypeError(`extension '${choice.id}': conflicting normalized file path ${path}`);
                graph.files.set(path, text);
            }
            const url = link(graph, normalize(choice.entry, `extension '${choice.id}'`));
            graphs.set(graph.key, graph);
            keys.push(graph.key);
            const namespace = await import(url);
            // Register and install this module before evaluating the next enabled one.
            await register(choice, namespace);
        }
    } catch (error) {
        close();
        throw error;
    }
    return close;
}
