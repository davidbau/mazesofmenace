// Exact configured original game data. No filesystem/cache/Wasm/network access.
// Reproduce with scripts/export-standalone-game-assets.py from the sealed recipe.
// NetHack license is retained verbatim in game-assets.LICENSE and bundle /license;
// terminal data retains nethack-c/wasm/terminfo/LICENSE.ncurses and its provenance.
import bundle from './game-assets.json' with {type:'json'};
// scripts/export-standalone-game-assets.py generates the Phase II text edits.
import updates from './game-asset-updates.json' with {type:'json'};
import { decodeFileBytes } from './game-files.js';
export function loadGameAssets(){
 if(bundle.version!==1||bundle.root!=='/nethack')throw new Error('Unknown bundled game asset format');
 const assets=Object.create(null);
 for(const entry of bundle.entries){
  const bytes=applyPhase2Edits(entry.path,decodeFileBytes(entry.base64));
  assets[bundle.root+'/'+entry.path]={bytes,mode:entry.mode};
 }
 return assets;
}

// A multi-line edit text is stored as its array of lines.
function editText(text) {
    if (Array.isArray(text) && text.every(line => typeof line === 'string')) return text.join('\n');
    return typeof text === 'string' ? text : null;
}

// Edits refer to UTF-16 offsets in the unmodified text.
function applyPhase2Edits(path, bytes) {
    const edits = updates[path];
    if (!edits) return bytes;
    const source = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    let cursor = 0, result = '';
    for (const edit of edits) {
        const {at} = edit, replaced = editText(edit.old), replacement = editText(edit.new);
        if (!Number.isInteger(at) || at < cursor || replaced === null || replacement === null
            || source.slice(at, at + replaced.length) !== replaced)
            throw Error('Invalid asset edit at ' + path + ':' + at);
        result += source.slice(cursor, at) + replacement;
        cursor = at + replaced.length;
    }
    return new TextEncoder().encode(result + source.slice(cursor));
}
