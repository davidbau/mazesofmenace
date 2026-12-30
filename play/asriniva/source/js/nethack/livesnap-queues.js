import { refId, entityLink, lookup, writeList, enumKey, enumIndex, invalid, nodes } from './livesnap-state.js';

const maxTimerId=0xffffffffffffffffn;
const LIGHT_FROM_OBJECT=1, LIGHT_FROM_MONSTER=2;

// Bones preserve native IDs. A repeated ID needs its own directory key in a portable save.
export function collectTimers(global,batches){
    let reserved, candidate=maxTimerId;
    for(const {timers} of batches)for(const timer of timers){
        const directory=global.entities.timers??={};
        let id=timer.id;
        if(Object.hasOwn(directory,id)){
            // Reserve even the native IDs on floors that have not been written yet.
            reserved??=new Set(batches.flatMap(batch=>batch.timers.map(timer=>timer.id)));
            do { id='timer:'+candidate--; } while(reserved.has(id));
        }
        directory[id]=id===timer.id?timer:{...timer,id};
        (global.scheduler.timerQueue??=[]).push(id);
    }
}

// A shop-bill item, and anything inside it, travels in its referenced shopkeeper's level file.
function shopBillLevels(parts,objects,billIds){
    const billed=new Map();
    const resolveShopkeeper=object=>{
        const ref=object?.placement?.kind==='shop-bill' ? object.placement.shopkeeper?.$ref : null;
        if(typeof ref!=='string')invalid('bill object shopkeeper');
        const [scope,id]=ref.split('#/entities/monsters/');
        const level=scope && parts[scope];
        const monster=id && level?.format==='nethack-livesnap-level-1' ? level.entities?.monsters?.[id] : null;
        if(!monster?.statuses?.shopkeeper)invalid('bill object shopkeeper ' + ref);
        return level;
    };
    for(const id of billIds)billed.set(id,resolveShopkeeper(objects[id]));
    for(const object of Object.values(objects))
        if(object.placement?.kind==='shop-bill' && !billed.has(object.id))
            billed.set(object.id,resolveShopkeeper(object));
    for(const [id,level] of billed)
        for(const child of objects[id]?.contents ?? [])billed.set(child,level);
    return billed;
}

// A level file has its own lists. Global targets share the current level's
// lists, in wire order even when deadlines or native timer IDs coincide.
export function queueBatches(parts,levels,currentLevel){
    const {global}=parts, objects=global.entities.objects ?? {};
    const batches=new Map(levels.map(level=>[level.levelId, {timers:[],lights:[],sources:[],billObjects:[],billRecords:{}}]));
    const batchFor=part=>batches.get(part===global ? currentLevel : part.levelId);
    const billIds=global.ordering.billObjects ?? [];
    const billed=shopBillLevels(parts,objects,billIds);
    for(const id of billIds)batchFor(billed.get(id)).billObjects.push(id);
    for(const object of Object.values(objects))
        batches.get(billed.get(object.id)?.levelId ?? currentLevel).billRecords[object.id]=object;
    const timers=global.entities.timers ?? {};
    for(const id of global.scheduler.timerQueue ?? []){
        const timer=timers[id];
        const owner=timer.kind==='object' ? parts[timer.target.$ref.split('#/entities/objects/')[0] || 'global']
            : parts[timer.target.level];
        batchFor(owner).timers.push(timer);
    }
    for(const ref of global.ordering.lightSources ?? []){
        const [scope,id]=ref.$ref.split('#/entities/lightSources/'), part=parts[scope || 'global'];
        // Inactive floors keep wire references for export. Installation needs the resolved records.
        const queue=batchFor(part);
        queue.lights.push(ref);
        queue.sources.push(part.entities.lightSources[id]);
    }
    return batches;
}

export function exportQueues(env,{levelId,entities,ordering},data,levelOnly){
    const {globals,views}=env, timers=[], lights=[];
    const objectId=ptr=>'object:'+views.record('struct obj',env.address(ptr)).o_id;
    for(const timer of nodes(globals.gt.timer_base)){
        const kind=enumKey('timerKind',timer.kind), id='timer:'+timer.tid;
        let target;
        if(kind==='level'){
            const packed=timer.arg.a_long;
            target={level:levelId,position:[Number((packed>>16n)&65535n),Number(packed&65535n)]};
        } else {
            const oid=objectId(timer.arg.a_void),part=data.owner('objects',oid);
            if(levelOnly&&!part)continue;
            target=entityLink('objects',oid,part);
        }
        timers.push({id,kind,deadline:String(timer.timeout),action:enumKey('timerAction',timer.func_index),target});
    }
    for(const light of nodes(globals.gl.light_base)){
        let kind,actor;
        if(light.type===LIGHT_FROM_OBJECT){
            kind='objects';
            actor=objectId(light.id.a_void);
        } else if(light.type===LIGHT_FROM_MONSTER){
            const mon=views.record('struct monst',env.address(light.id.a_void));
            kind='monsters';
            if(mon.address!==globals.gy.youmonst.address)actor='monster:'+mon.m_id;
        } else throw Error('Unsupported persistent light kind '+light.type);
        const part=actor?data.owner(kind,actor):'',id='light:'+(actor??'hero');
        if(levelOnly&&!part)continue;
        const pool=part?entities:data.globalEntities;
        (pool.lightSources??={})[id]={id,radius:light.range,...actor?{target:entityLink(kind,actor)}:{heroAttached:true}};
        if(part)(ordering.lightSources??=[]).push(id);
        lights.push(entityLink('lightSources',id,part));
    }
    return {timers,lights};
}

export function importQueues(env,actors,{timers,sources}){
    const {globals,views}=env;
    globals.gt.timer_base=writeList(views,'struct fe',timers,(node,timer)=>{
        node.tid=BigInt(timer.id.slice(6));
        node.timeout=BigInt(timer.deadline);
        node.kind=enumIndex('timerKind',timer.kind);
        node.func_index=enumIndex('timerAction',timer.action);
        if(timer.kind==='level')node.arg.a_long=(BigInt(timer.target.position[0])<<16n)|BigInt(timer.target.position[1]);
        else {
            const target=lookup(actors.objects,refId(timer.target));
            node.arg.a_void=target.address;
            target.timed++;
        }
    });
    globals.gl.light_base=writeList(views,'struct ls_t',sources,(node,light)=>{
        const monster=light.heroAttached||light.target.$ref.includes('/monsters/');
        const actor=light.heroAttached?globals.gy.youmonst:lookup(monster?actors.monsters:actors.objects,refId(light.target));
        node.type=monster?LIGHT_FROM_MONSTER:LIGHT_FROM_OBJECT;
        node.id.a_void=actor.address;
        node.range=light.radius;
        const coord=name=>env.ctypes.fieldAddress('struct ls_t',node.address,name);
        env.resolve(monster?'get_mon_location':'get_obj_location')(actor.address,coord('x'),coord('y'),0);
    });
}
