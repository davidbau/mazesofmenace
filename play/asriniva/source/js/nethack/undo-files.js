// Virtual files that Undo restores together with a native command checkpoint.
import { shouldPersistGameFile } from '../wasm-replay-support.js';

const MAX_UNDO_OPTIONS_BYTES = 64 * 1024;

// The callbacks report a write that a checkpoint cannot take back, a rewritten
// options file and a change to saved storage.
export function trackUndoFiles(env, configPath, {invalidateCheckpoints, optionsRewritten, storageChanged}) {
    const fs = env.filesystem, optionsEntry = fs.FS.analyzePath(configPath), optionsPath = optionsEntry.path;
    const smallEnough = file => file.bytes.length <= MAX_UNDO_OPTIONS_BYTES;
    // A rewritten options file must keep its original inode.
    const optionsFile = optionsEntry.object;
    if (optionsFile?.type === 'file' && /^\/(home|nethack)\//.test(optionsPath) && smallEnough(optionsFile))
        env.undoOptionsFile = optionsFile;
    const dir = fs.root.children.get('nethack');
    // A death writes these before its last prompts.
    const isDeathFile = node => /^(bon.*|record|x?logfile)$/.test(node.name);
    let deathFiles = {}; // Replaced at each of their writes.
    const isLevelFile = node => node.type === 'file' && '/nethack/' + node.name !== optionsPath
        && (isDeathFile(node) || !shouldPersistGameFile('/nethack/' + node.name));

    env.captureLevels = () => {
        const {rcWrite} = env, {mtime,ctime} = dir, {nextInode} = fs;
        const files = new Map();
        const keep = node => files.set(node,fs.checkpointFile(node));
        if (env.undoOptionsFile) keep(env.undoOptionsFile);
        for (const node of dir.children.values()) if (isLevelFile(node)) keep(node);
        const deaths = deathFiles;
        const maps = ['livesnapLevels','departedStashes'].map(key => [key,env[key] && new Map(env[key])]);
        return function restore() {
            if (env.restoreLevels === restore) return;
            env.rcWrite = rcWrite;
            fs.nextInode = nextInode;
            Object.assign(dir,{mtime,ctime});
            for (const node of dir.children.values())
                if (isLevelFile(node) && !files.has(node)) dir.children.delete(node.name);
            for (const [node,state] of files) {
                fs.checkpointFile(node,state);
                if (node !== optionsFile) dir.children.set(node.name,node);
            }
            for (const [key,map] of maps) env[key] = map && new Map(map);
            if (deathFiles !== deaths) storageChanged();
            deathFiles = deaths;
            env.restoreLevels = restore;
        };
    };

    fs.onChange = (path,node,entry) => {
        if (path === '/rng.log') return;
        // Restoring a command removes level files it created and reattaches those it removed.
        env.restoreLevels = undefined;
        const changed = node === dir ? entry : path === '/nethack/' + node.name && node;
        if (changed && path !== optionsPath && isDeathFile(changed)) {
            deathFiles = {};
            return storageChanged();
        }
        if (node === dir && entry && isLevelFile(entry)) return;
        const isOptions = path === optionsPath, persistent = shouldPersistGameFile(path);
        if (!isOptions && !persistent) return;
        const tracked = env.undoOptionsFile;
        if (isOptions && tracked && node === tracked && smallEnough(tracked)) optionsRewritten();
        else {
            invalidateCheckpoints();
            if (isOptions || (tracked && path === optionsEntry.parentPath && fs.FS.analyzePath(optionsPath).object !== tracked))
                env.undoOptionsFile = undefined;
        }
        // A persisted file contains the bytes but omits the live timestamps.
        // History retains the revision, never the live file node.
        if (isOptions) env.rcWrite = {node, id:{}};
        if (/^\/nethack(?:\/|$)/.test(path)) {
            if (persistent) storageChanged();
        } else if (!isOptions && path !== '/') env.changedExternalFile = true;
    };
}

// A replayed options write gives the file new timestamps. Each history
// point reinstates the file it saw before a checkpoint can capture it.
export function reinstateOptionsFile(env, point) {
    if (point?.options && env.rcWrite.id !== point.rc)
        env.rcWrite = {node:env.filesystem.checkpointFile(env.rcWrite.node, point.options), id:point.rc};
}
