import { refId, entityLink, lookup, writeList, snap, enumKey, enumIndex } from './livesnap-state.js';

const maxTimerId = 0xffffffffffffffffn;

// Bones preserve native IDs. A repeated ID needs its own directory key in a portable save.
export function collectTimers(global,batches) {
    let reserved, candidate=maxTimerId;
    for(const {timers} of batches)for(const timer of timers){
        const directory=global.entities.timers??={};
        let id=timer.id;
        if(Object.hasOwn(directory,id)){
            // Reserve even the native IDs on floors that have not been written yet.
            reserved??=new Set(batches.flatMap(batch=>batch.timers.map(t=>t.id)));
            do { id='timer:'+candidate--; } while(reserved.has(id));
            (global.extensions[snap.timerIds]??={})[id]=timer.id;
        }
        directory[id]=id===timer.id?timer:{...timer,id};
        (global.scheduler.timerQueue??=[]).push(id);
    }
}

// A used-up bill item, and anything inside it, travels in its shopkeeper's level file.
function shopBillLevels(objects, levels) {
    const billed = new Map();
    for (const level of levels)
        for (const monster of Object.values(level.entities.monsters ?? {}))
            for (const entry of monster.extra?.shopkeeper?.bill ?? [])
                if (entry.usedUp) billed.set(entry.objectId, level);
    for (const [id, level] of billed)
        for (const child of objects[id]?.contents ?? []) billed.set(child, level);
    return billed;
}

// A level file has its own lists. Global targets share the current level's
// lists, in wire order even when deadlines or native timer IDs coincide.
export function queueBatches(parts, levels, currentLevel) {
    const {global} = parts, objects = global.entities.objects ?? {};
    const batches = new Map(levels.map(level => [level.levelId, {timers:[],lights:[],sources:[],billObjects:[],billRecords:{}}]));
    const batchFor = part => batches.get(part === global ? currentLevel : part.levelId);
    const billed = shopBillLevels(objects, levels);
    for (const id of global.ordering.billObjects ?? []) batchFor(billed.get(id)).billObjects.push(id);
    for (const object of Object.values(objects))
        batches.get(billed.get(object.id)?.levelId ?? currentLevel).billRecords[object.id] = object;
    const timers = global.entities.timers ?? {}, aliases = global.extensions?.[snap.timerIds];
    for (const id of global.scheduler.timerQueue ?? []) {
        const timer = timers[id], native = aliases?.[id];
        const owner = timer.kind === 'object' ? parts[timer.target.$ref.split('#/entities/objects/')[0] || 'global']
            : parts[timer.target.level];
        batchFor(owner).timers.push(native === undefined ? timer : {...timer, id:native});
    }
    for (const ref of global.ordering.lightSources ?? []) {
        const [scope, id] = ref.$ref.split('#/entities/lightSources/'), part = parts[scope || 'global'];
        // Inactive floors keep wire references for export. Installation needs the resolved records.
        const queue = batchFor(part);
        queue.lights.push(ref);
        queue.sources.push(part.entities.lightSources[id]);
    }
    return batches;
}

// Private Undo only. A cloud outside sight can change the blockers without
// updating the current view. Copy its active rows and bounds, never pointers.
export function undoVisualState(env, saved) {
    const {gv:v,gl}=env.globals, {view,buffer}=env.memory, lights=[];
    for(let p=gl.light_base;p;p=p.next)lights.push(p);
    // One short per two visibility cells, two bounds per row and one redraw flag.
    const size=21*(80/2+2)+1+3*lights.length, fields=saved??new Int16Array(size);
    if(fields.length!==size)throw Error('Undo checkpoint light count changed');
    const first=view.getBigUint64(Number(v.viz_array),true);
    let i=0;
    // Pack the contiguous 80-byte rows in the same units as the light fields.
    for(const [address,n] of [[first,80*21/2],[v.viz_rmin,21],[v.viz_rmax,21]]){
        const part=new Int16Array(buffer,Number(address),n);
        if(saved)part.set(saved.subarray(i,i+n));
        else fields.set(part,i);
        i+=n;
    }
    function field(node,key){
        if(saved)node[key]=saved[i++];
        else fields[i++]=node[key];
    }
    field(v,'vision_full_recalc');
    for(const p of lights){
        field(p,'x');field(p,'y');field(p,'flags');
    }
    if(!saved)return fields;
}

export function readQueues(env,{levelId,entities,ordering},data,levelOnly) {
    const G=env.globals,V=env.views,timers=[],lights=[];
    const objectId=ptr=>'object:'+V.record('struct obj',env.address(ptr)).o_id;
    for(let p=G.gt.timer_base;p;p=p.next){
        const kind=enumKey('timerKind',p.kind), id='timer:'+p.tid;
        let target;
        if(kind==='level'){
            const packed=p.arg.a_long;
            target={level:levelId,position:[Number((packed>>16n)&65535n),Number(packed&65535n)]};
        } else {
            const oid=objectId(p.arg.a_void),part=data.owner('objects',oid);
            if(levelOnly&&!part)continue;
            target=entityLink('objects',oid,part);
        }
        timers.push({id,kind,deadline:String(p.timeout),action:enumKey('timerAction',p.func_index),target});
    }
    for(let p=G.gl.light_base;p;p=p.next){
        let kind,actor;
        if(p.type===1){
            kind='objects';
            actor=objectId(p.id.a_void);
        } else if(p.type===2){
            const mon=V.record('struct monst',env.address(p.id.a_void));
            kind='monsters';
            if(mon.address!==G.gy.youmonst.address)actor='monster:'+mon.m_id;
        } else throw Error('Unsupported persistent light kind '+p.type);
        const part=actor?data.owner(kind,actor):'',id='light:'+(actor??'hero');
        if(levelOnly&&!part)continue;
        const pool=part?entities:data.globalEntities;
        (pool.lightSources??={})[id]={id,radius:p.range,...actor?{target:entityLink(kind,actor)}:{heroAttached:true}};
        if(part)(ordering.lightSources??=[]).push(id);
        lights.push(entityLink('lightSources',id,part));
    }
    return {timers,lights};
}

export function installQueues(env,actors,{timers,sources}) {
    const G=env.globals,views=env.views;
    G.gt.timer_base=writeList(views,'struct fe',timers,(p,t)=>{
        p.tid=BigInt(t.id.slice(6));p.timeout=BigInt(t.deadline);p.kind=enumIndex('timerKind',t.kind);p.func_index=enumIndex('timerAction',t.action);
        if(t.kind==='level')p.arg.a_long=(BigInt(t.target.position[0])<<16n)|BigInt(t.target.position[1]);
        else {
            p.arg.a_void=lookup(actors.objects,refId(t.target)).address;
        }
    });
    G.gl.light_base=writeList(views,'struct ls_t',sources,(p,light)=>{
        const mon=light.heroAttached||light.target.$ref.includes('/monsters/');
        const actor=light.heroAttached?G.gy.youmonst:lookup(mon?actors.monsters:actors.objects,refId(light.target));
        p.type=mon?2:1;p.id.a_void=actor.address;p.range=light.radius;
        const coord=name=>env.ctypes.fieldAddress('struct ls_t',p.address,name);
        env.resolve(mon?'get_mon_location':'get_obj_location')(actor.address,coord('x'),coord('y'),0);
    });
}
