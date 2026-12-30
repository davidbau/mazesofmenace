// End-of-game stashes are selected by the module's current state and branch level.
import { enumIndex } from './livesnap-state.js';
import { objectTree, readEntities, restoreStashTree } from './livesnap-entities.js';
import { resolveBranchLevel } from './extension-travel.js';

const OBJ_FREE = 0, MIGR_RANDOM = 0n;
const firstBox = enumIndex('object','large box'), lastBox = enumIndex('object','bag of tricks');
function* declarations(env, requireId = true) {
    const installed = env.extensions?.installed;
    if (!installed) return;
    const globals = env.globals;
    for (const [owner, definition] of installed.definitions) {
        for (const level of definition.levels ?? []) {
            if (!level.stashState) continue;
            const id = installed.readState(owner, level.stashState);
            if (requireId && (!Number.isSafeInteger(id) || id < 1)) continue;
            const dest = resolveBranchLevel(env,owner,level.id);
            const ledger = globals.svd.dungeons[dest.dnum].ledger_start + dest.dlevel;
            yield {id,dest,levelId:'level:'+ledger};
        }
    }
}
// A stock container other than a bag of tricks, or a module box that does not declare holds: false.
export function holdsObjects(env, type) {
    const variant = env.extensionTypes?.find('object',type);
    if (variant) return env.extensionBox(variant.cIndex) && env.extensionObjectType?.(variant.cIndex)?.holds !== false;
    const index = typeof type === 'string' ? enumIndex('object',type) : type;
    return index >= firstBox && index < lastBox;
}
function find(env, list, id) {
    for (let obj=list; obj; obj=obj.nobj)
        if (obj.o_id===id && holdsObjects(env,obj.otyp)) return obj;
}
// Standalone games can leave an active level without a portable snapshot.
export function captureStashes(env, ledger) {
    const levelId = 'level:'+ledger;
    if (!declarations(env, false).some(stash => stash.levelId === levelId)) return;
    const {levelEntities} = readEntities(env, levelId, {stashFilter:obj => holdsObjects(env,obj.otyp)});
    (env.departedStashes ??= new Map()).set(levelId, levelEntities.objects ?? {});
}
function resolveStashes(env, forDisclosure = false) {
    const globals=env.globals, u=globals.u, level=globals.svl.level;
    const includeRetained = forDisclosure && u.uz.dnum === globals.svd.dungeon_topology.d_astral_level.dnum;
    const result=[];
    for (const stash of declarations(env)) {
        const {id,dest,levelId}=stash;
        let box=includeRetained && find(env,globals.gm.migrating_objs,id);
        if (box && box.ox===dest.dnum && box.oy===dest.dlevel) {
            result.push({box});
            continue;
        }
        const active=u.uz.dnum===dest.dnum && u.uz.dlevel===dest.dlevel;
        if (active) box=find(env,level.objlist,id) || find(env,level.buriedobjlist,id);
        else {
            const rows=env.livesnapLevels?.get(levelId)?.level.entities?.objects ?? env.departedStashes?.get(levelId);
            const row=rows?.['object:'+id];
            if (!row || !['floor','buried'].includes(row.placement.kind)) continue;
            if (!holdsObjects(env,row.type)) continue;
            box=restoreStashTree(env,rows,row);
        }
        if (box) result.push({box,dest,active});
    }
    return result;
}
export function retainEndgameStashes(env) {
    // discard_migrations examines each migrating object once after this transfer.
    const retained = env.retainedStashIds = new Set();
    for (const {box,active,dest} of resolveStashes(env)) {
        for(const [obj] of objectTree(box)){
            if(active && obj.timed)env.invoke('obj_stop_timers',Number(obj));
            obj.timed=0;
        }
        env.invoke('maybe_reset_pick', Number(box));
        if (active) env.invoke('obj_extract_self', Number(box));
        else box.where=OBJ_FREE; // reconstructed from an inactive level, unattached
        box.no_charge=0;
        env.invoke('add_to_migration', Number(box));
        box.ox=box.omigr_from_dnum=dest.dnum;
        box.oy=box.omigr_from_dlevel=dest.dlevel;
        box.owornmask=MIGR_RANDOM;
        retained.add(box.o_id);
    }
}
export function isRetainedStash(env,obj) {
    return env.retainedStashIds?.delete(obj.o_id);
}
export function endStashAddresses(env) {
    return env.finalStashAddresses ??= resolveStashes(env,true).map(({box})=>Number(box));
}
