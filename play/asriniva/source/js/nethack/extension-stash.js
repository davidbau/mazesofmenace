// End-of-game stashes are selected by the module's current state and branch level.
import { enumIndex, gameGlobals } from './livesnap-state.js';
import { readStashTree, restoreStashTree } from './livesnap-entities.js';
import { resolveBranchLevel } from './extension-travel.js';

const firstBox = enumIndex('object','large box'), lastBox = enumIndex('object','bag of tricks');
function declarations(env, requireId = true) {
    const installed = env.extensions?.installed, rows = [];
    if (!installed) return rows;
    const g = gameGlobals(env);
    for (const [owner, definition] of installed.definitions) {
        for (const level of definition.levels ?? []) {
            if (!level.stashState) continue;
            const id = installed.apis.get(owner).state.get(level.stashState);
            if (requireId && (!Number.isSafeInteger(id) || id < 1)) continue;
            const dest = resolveBranchLevel(env,owner,level.id);
            const ledger = g('svd').dungeons[dest.dnum].ledger_start + dest.dlevel;
            rows.push({id,dest,levelId:'level:'+ledger});
        }
    }
    return rows;
}
function isContainer(env, obj) {
    const variant = env.extensionTypes?.find('object',obj.otyp);
    const type = variant?.baseIndex ?? obj.otyp;
    return type >= firstBox && type <= lastBox;
}
function find(env, list, id) {
    for (let obj=list; obj; obj=obj.nobj)
        if (obj.o_id===id && isContainer(env,obj)) return obj;
}
function currentBox(env, level, id) {
    return find(env,level.objlist,id) || find(env,level.buriedobjlist,id);
}

// Standalone games can leave an active level without a portable snapshot.
export function captureStashes(env, ledger) {
    if (!env.extensions?.installed) return;
    const G=gameGlobals(env), level=G('svl').level;
    const levelId = 'level:'+ledger;
    if (!declarations(env, false).some(stash => stash.levelId === levelId)) return;
    const rows = {};
    for (const head of [level.objlist, level.buriedobjlist]) {
        for (let obj = head; obj; obj = obj.nobj) {
            if (isContainer(env, obj)) Object.assign(rows, readStashTree(env, obj, levelId));
        }
    }
    (env.departedStashes ??= new Map()).set(levelId, rows);
}
function resolveStashes(env) {
    const G=gameGlobals(env), u=G('u','struct you'), level=G('svl').level;
    const result=[];
    for (const stash of declarations(env)) {
        const {id,dest,levelId}=stash;
        let box=find(env,G('gm').migrating_objs,id);
        if (box && box.ox===dest.dnum && box.oy===dest.dlevel) {
            result.push({...stash,box,migrating:true});
            continue;
        }
        const active=u.uz.dnum===dest.dnum && u.uz.dlevel===dest.dlevel;
        if (active) box=currentBox(env,level,id);
        else {
            const rows=env.livesnapLevels?.get(levelId)?.entities?.objects ?? env.departedStashes?.get(levelId);
            const row=rows?.['object:'+id];
            if (!row || !['floor','buried'].includes(row.placement.kind)) continue;
            const type = env.extensions.installed.baseKey('object',row.type) ?? row.type;
            const index = enumIndex('object',type);
            if (index < firstBox || index > lastBox) continue;
            box=restoreStashTree(env,rows,row);
        }
        if (box) result.push({...stash,box,active});
    }
    return result;
}
function stopTimers(env, obj, active) {
    if (active && obj.timed) env.resolve('obj_stop_timers')(Number(obj));
    obj.timed=0;
    for (let sub=obj.cobj;sub;sub=sub.nobj) stopTimers(env,sub,active);
}
export function retainEndgameStashes(env) {
    for (const {box,active,dest,migrating} of resolveStashes(env)) {
        if (migrating) continue;
        stopTimers(env,box,active);
        env.resolve('maybe_reset_pick')(Number(box));
        if (active) env.resolve('obj_extract_self')(Number(box));
        else box.where=0; // reconstructed from an inactive level, unattached
        box.no_charge=0;
        env.resolve('add_to_migration')(Number(box));
        box.ox=box.omigr_from_dnum=dest.dnum;
        box.oy=box.omigr_from_dlevel=dest.dlevel;
        box.owornmask=0n; // MIGR_RANDOM
    }
}
export function isRetainedStash(env,obj) {
    return declarations(env).some(({id,dest}) => obj.o_id===id
        && obj.ox===dest.dnum && obj.oy===dest.dlevel && isContainer(env,obj));
}
export function endStashAddresses(env) {
    return env.finalStashAddresses ??= resolveStashes(env).map(({box})=>Number(box));
}
