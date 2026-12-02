// The sealed base bundle retains binary assets (including terminfo) byte for byte.
// scripts/export-standalone-game-assets.py generates the Phase II text changes.
import bundle from './game-assets.json' with {type:'json'};
import updates from './game-asset-updates.json' with {type:'json'};

export function loadGameAssets() {
    if (bundle.version !== 1 || bundle.root !== '/nethack') throw Error('Unknown bundled game asset format');
    const assets = Object.create(null);
    for (const entry of bundle.entries) {
        const raw = atob(entry.base64);
        let bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const edits = updates[entry.path];
        if (edits) {
            const lines = new TextDecoder('utf-8', {fatal: true}).decode(bytes).split('\n');
            // Line numbers refer to the unmodified base. Apply changes from the end.
            for (let i = edits.length - 1; i >= 0; i--) {
                const {line, remove, add} = edits[i];
                if (remove.some((text, j) => lines[line - 1 + j] !== text))
                    throw Error('Unexpected base text at ' + entry.path + ':' + line);
                lines.splice(line - 1, remove.length, ...add);
            }
            bytes = new TextEncoder().encode(lines.join('\n'));
        }
        assets[bundle.root + '/' + entry.path] = {bytes, mode: entry.mode};
    }
    return assets;
}
