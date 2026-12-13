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
            const id = installed.readState(owner, level.stashState);
            if (requireId && (!Number.isSafeInteger(id) || id < 1)) continue;
            const dest = resolveBranchLevel(env,owner,level.id);
            const ledger = g('svd').dungeons[dest.dnum].ledger_start + dest.dlevel;
            rows.push({id,dest,levelId:'level:'+ledger});
        }
    }
    return rows;
}
function isContainer(env, type) {
    const variant = env.extensionTypes?.find('object',type);
    if (variant) return env.extensionBox(variant.cIndex);
    const index = typeof type === 'string' ? enumIndex('object',type) : type;
    return index >= firstBox && index <= lastBox;
}
function find(env, list, id) {
    for (let obj=list; obj; obj=obj.nobj)
        if (obj.o_id===id && isContainer(env,obj.otyp)) return obj;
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
            if (isContainer(env, obj.otyp)) Object.assign(rows, readStashTree(env, obj, levelId));
        }
    }
    (env.departedStashes ??= new Map()).set(levelId, rows);
}
function resolveStashes(env, forDisclosure = false) {
    const G=gameGlobals(env), u=G('u','struct you'), level=G('svl').level;
    const includeRetained = forDisclosure && u.uz.dnum === G('svd').dungeon_topology.d_astral_level.dnum;
    const result=[];
    for (const stash of declarations(env)) {
        const {id,dest,levelId}=stash;
        let box=includeRetained && find(env,G('gm').migrating_objs,id);
        if (box && box.ox===dest.dnum && box.oy===dest.dlevel) {
            result.push({...stash,box});
            continue;
        }
        const active=u.uz.dnum===dest.dnum && u.uz.dlevel===dest.dlevel;
        if (active) box=currentBox(env,level,id);
        else {
            const rows=env.livesnapLevels?.get(levelId)?.entities?.objects ?? env.departedStashes?.get(levelId);
            const row=rows?.['object:'+id];
            if (!row || !['floor','buried'].includes(row.placement.kind)) continue;
            if (!isContainer(env,row.type)) continue;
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
    // discard_migrations examines each migrating object once after this transfer.
    const retained = env.retainedStashIds = new Set();
    for (const {box,active,dest} of resolveStashes(env)) {
        stopTimers(env,box,active);
        env.resolve('maybe_reset_pick')(Number(box));
        if (active) env.resolve('obj_extract_self')(Number(box));
        else box.where=0; // reconstructed from an inactive level, unattached
        box.no_charge=0;
        env.resolve('add_to_migration')(Number(box));
        box.ox=box.omigr_from_dnum=dest.dnum;
        box.oy=box.omigr_from_dlevel=dest.dlevel;
        box.owornmask=0n; // MIGR_RANDOM
        retained.add(box.o_id);
    }
}
export function isRetainedStash(env,obj) {
    return env.retainedStashIds?.delete(obj.o_id);
}
export function endStashAddresses(env) {
    return env.finalStashAddresses ??= resolveStashes(env,true).map(({box})=>Number(box));
}
