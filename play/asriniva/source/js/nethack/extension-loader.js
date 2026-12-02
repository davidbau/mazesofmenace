// Resolve ES module requests in supplied trees, without the host filesystem.
import { parse } from '../vendor/es-module-lexer/lexer.js';

let instance = 0;
function resolvePath(from, request) {
    if (typeof request !== 'string' || !/^\.\.?\/[A-Za-z0-9_./-]+\.mjs$/.test(request))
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

function entryURL({ files, entry, id }) {
    const serial = ++instance, urls = new Map(), active = new Set();
    function visit(path) {
        if (urls.has(path)) return urls.get(path);
        if (!Object.hasOwn(files, path)) throw Error(id + ': missing import ' + path);
        if (active.has(path)) throw Error(id + ': cyclic import at ' + path);
        active.add(path);
        let source = files[path];
        const [imports] = parse(source, path);
        for (const { s, e, d, n } of imports.reverse()) {
            if (d === -2) continue; // import.meta is local to the evaluated module.
            const target = visit(resolvePath(path, n));
            source = source.slice(0, s) + (d === -1 ? target : JSON.stringify(target)) + source.slice(e);
        }
        // Fresh module scope for every game, including a restored game.
        const bytes = new TextEncoder().encode(source);
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 16384)
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
        const url = 'data:text/javascript;base64,' + btoa(binary) + '#' + serial + '/' + id + '/' + path;
        active.delete(path);
        urls.set(path, url);
        return url;
    }
    return visit(entry);
}

export async function buildExtensionImports(records) {
    const result = new Map();
    for (const record of records) result.set(record.id, await import(entryURL(record)));
    return result;
}
