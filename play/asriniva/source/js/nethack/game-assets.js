// The sealed base bundle retains binary assets (including terminfo) byte for byte.
// scripts/export-standalone-game-assets.py generates the Phase II text changes.
import bundle from './game-assets.json' with {type:'json'};
import updates from './game-asset-updates.json' with {type:'json'};
import { decodeFileBytes } from './game-files.js';

export function loadGameAssets() {
    if (bundle.version !== 1 || bundle.root !== '/nethack') throw Error('Unknown bundled game asset format');
    const assets = Object.create(null);
    for (const entry of bundle.entries) {
        let bytes = decodeFileBytes(entry.base64);
        const edits = updates[entry.path];
        if (edits) {
            const source = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
            // Edits refer to UTF-16 offsets in the unmodified text.
            function invalid(start) {
                throw Error('Invalid asset edit at ' + entry.path + ':' + start);
            }
            let cursor = 0, result = '';
            for (const {at, old: replaced, new: replacement} of edits) {
                if (!Number.isInteger(at) || at < cursor || typeof replaced !== 'string' || typeof replacement !== 'string'
                    || source.slice(at, at + replaced.length) !== replaced)
                    invalid(at);
                result += source.slice(cursor, at) + replacement;
                cursor = at + replaced.length;
            }
            bytes = new TextEncoder().encode(result + source.slice(cursor));
        }
        assets[bundle.root + '/' + entry.path] = {bytes, mode: entry.mode};
    }
    return assets;
}
