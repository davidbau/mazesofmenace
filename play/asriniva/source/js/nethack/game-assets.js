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
            // Each splice uses a zero-based line index in the original file.
            // Apply edits backwards so earlier indices stay valid.
            for (let i = edits.length - 1; i >= 0; i--) {
                const [start, remove] = edits[i];
                if (start < 0 || remove < 0 || start + remove > lines.length)
                    throw Error('Invalid asset edit at ' + entry.path + ':' + (start + 1));
                lines.splice(...edits[i]);
            }
            bytes = new TextEncoder().encode(lines.join('\n'));
        }
        assets[bundle.root + '/' + entry.path] = {bytes, mode: entry.mode};
    }
    return assets;
}
