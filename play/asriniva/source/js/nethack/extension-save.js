import { levelId } from './livesnap-state.js';
import { installNativeTypes } from './extension-types.js';
import { installPendingTransfer, readPendingTransfer } from './extension-travel.js';
import { sameModule } from './extension-loader.js';
import { installMapDescriptions, readMapDescriptions } from './map-descriptions.js';

export function attachExtensionSave(env, beforeSave) {
    const fs = env.filesystem;
    let restoring;

    // Mirror the uncompressed save's directory outside the native save listing.
    function metadataPath(path) {
        const {parentPath, name} = fs.FS.analyzePath(path);
        return '/nethack/.phase2-saves' + parentPath + '/' + name + '.json';
    }

    env.captureSavedExtensions = () => {
        beforeSave?.();
        const state = env.extensions?.exportState();
        const frozen = [], queues = [], current = levelId(env);
        for (const [id,{level,queues:batch}] of env.livesnapLevels ?? []) {
            // The native save already contains the live version of a revisited level.
            if (id === current) continue;
            if (level instanceof Error) frozen.push([id,null,level.message]);
            else {
                frozen.push([id,level]);
                queues.push([id,batch]);
            }
        }
        const inactive = frozen.length ? {frozen,queues} : undefined;
        const levels = [];
        for (const levelId of env.landmarks?.levels.keys() ?? []) {
            const extensions = readMapDescriptions(env, levelId);
            if (extensions) levels.push({levelId, extensions});
        }
        levels.sort((a,b)=>Number(a.levelId.slice(6))-Number(b.levelId.slice(6)));
        if (!state) return levels.length ? {levels, ...inactive} : inactive;
        return {modules:env.extensions.enabledConfig(), state, levels, ...inactive,
            ...(env.departedStashes?.size && {stashes:[...env.departedStashes]}),
            ...(env.pendingExtensionTransfer && {transfer:readPendingTransfer(env)})};
    };

    env.commitSavedExtensions = (path, payload) => {
        const metadata = metadataPath(path);
        if (payload) {
            fs.mkdirTree(metadata.slice(0, metadata.lastIndexOf('/')));
            fs.writeFile(metadata, JSON.stringify(payload));
        } else if (fs.FS.analyzePath(metadata).exists) {
            fs.unlink(metadata);
        }
    };

    env.prepareSavedExtensions = path => {
        const metadata = metadataPath(path);
        restoring = undefined;
        env.savedExtensionState = undefined;
        const catalogue = env.extensions;
        const saved = fs.FS.analyzePath(metadata).exists ? JSON.parse(fs.readFile(metadata, {encoding:'utf8'})) : undefined;
        if (!saved?.modules) {
            catalogue?.selectFromMenu([]);
            restoring = saved;
            return;
        }
        catalogue.selectFromMenu(saved.modules.map(module => module.id));
        const selected = catalogue.enabledConfig();
        if (selected.length !== saved.modules.length || !saved.modules.every((module,i) => sameModule(selected[i],module)))
            throw TypeError('Missing, reordered or changed module in native save');
        env.prepareExtensions();
        installNativeTypes(env);
        catalogue.restoreState(saved.state);
        env.savedExtensionState = saved.state;
        restoring = saved;
    };

    env.finishSavedExtensions = () => {
        if (!restoring) return;
        if (restoring.levels) installMapDescriptions(env, restoring.levels);
        if (restoring.frozen) {
            const queues = new Map(restoring.queues);
            env.livesnapLevels = new Map(restoring.frozen.map(([id,part,error]) =>
                [id,{level:part ?? new Error(error), queues:queues.get(id)}]));
        }
        if (restoring.stashes) env.departedStashes = new Map(restoring.stashes);
        if (restoring.transfer) installPendingTransfer(env, restoring.transfer);
        if (restoring.modules) env.restoreReflections?.();
        restoring = undefined;
    };
}
