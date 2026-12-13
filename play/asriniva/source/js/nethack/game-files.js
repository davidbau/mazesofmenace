// Runtime-independent save/bones state transport. The filesystem and persistence
// policy are injected; no Emscripten, host files or global storage is accessed.
// The {files,deleted} payload remains compatible with the existing adapter.
export function filesUnder(filesystem, directory, result = {}, shouldRead, select) {
    const entries = filesystem.directoryEntries?.(directory);
    for (const name of entries ? Object.keys(entries) : filesystem.readdir(directory)) {
        if (name === '.' || name === '..') continue;
        const path = `${directory}/${name}`;
        const node = entries?.[name], mode = node?.mode ?? filesystem.stat(path).mode;
        if (filesystem.isDir(mode)) filesUnder(filesystem, path, result, shouldRead, select);
        else if (filesystem.isFile(mode)) {
            if (shouldRead && !shouldRead(path)) result[path] = null;
            else if (node) result[path] = select ? select(node.bytes, path) : node.bytes.slice();
            else if (select && filesystem.withFileBytes) result[path] = filesystem.withFileBytes(path, select);
            else {
                const bytes = filesystem.snapshotFile ? filesystem.snapshotFile(path) : filesystem.readFile(path);
                result[path] = select ? select(bytes, path) : bytes;
            }
        }
    }
    return result;
}

export function encodeFileBytes(bytes) {
    if (bytes instanceof Uint8Array && Uint8Array.prototype.toBase64) return bytes.toBase64();
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
}

export function decodeFileBytes(text) {
    if (typeof text === 'string' && Uint8Array.fromBase64) {
        try { return Uint8Array.fromBase64(text); }
        catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    }
    const binary = atob(text), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function restoreGameFiles(filesystem, state) {
    if (typeof state === 'string') state = JSON.parse(state);
    for (const path of state.deleted) {
        try { filesystem.unlink(path); } catch { /* already absent, as before */ }
    }
    for (const [path, text] of Object.entries(state.files)) {
        filesystem.mkdirTree(path.slice(0, path.lastIndexOf('/')));
        filesystem.writeFile(path, decodeFileBytes(text));
    }
}

function sameFileBytes(original, data) {
    if (!original || original.length !== data.length) return false;
    if (typeof Buffer !== 'undefined' && original instanceof Uint8Array && data instanceof Uint8Array)
        return Buffer.compare(original, data) === 0;
    for (let i = 0; i < data.length; i++)
        if (original[i] !== data[i]) return false;
    return true;
}

export function captureGameFiles(filesystem, baseline, shouldPersist) {
    if (typeof shouldPersist !== 'function') throw new TypeError('Game-file persistence policy is required');
    const after = filesUnder(filesystem, '/nethack', {}, shouldPersist,
        (bytes, path) => sameFileBytes(baseline[path], bytes) ? null : encodeFileBytes(bytes));
    const files = Object.fromEntries(Object.entries(after).filter(([, encoded]) => encoded !== null));
    return { files, deleted: Object.keys(baseline).filter(path => !(path in after)) };
}
