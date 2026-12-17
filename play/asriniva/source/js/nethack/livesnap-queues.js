import { signed64, writeList, recordViews, snap, invalid, gameGlobals,enumKey,enumIndex,enums } from './livesnap-state.js';
import lightAbi from './light-abi.json' with { type: 'json' };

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

// A level file has its own lists. Global targets share the current level's
// lists, in wire order even when deadlines or native timer IDs coincide.
export function validateQueues(parts, levels, currentLevel) {
    const {global}=parts;
    const batches=new Map(levels.map(level=>[level.levelId,{timers:[],lights:[],billObjects:[],billRecords:{}}]));
    let previousLedger=0;
    function batch(part,kind) {
        const id=part===global ? currentLevel : part.levelId;
        const ledger=id===currentLevel ? 0 : part.identity.ledger;
        if(ledger<previousLedger)invalid(kind+' batch order');
        previousLedger=ledger;
        return batches.get(id);
    }
    const timers=global.entities.timers??{};
    const remaining=new Set(Object.keys(timers)), counts=new Map();
    // Bill objects have global IDs but travel with their shopkeeper's level file.
    const billed=new Map(), active=batches.get(currentLevel);
    function assign(id,target){
        if(billed.has(id))invalid('repeated shop bill object '+id);
        billed.set(id,target);
        for(const child of global.entities.objects[id].contents??[])assign(child,target);
    }
    for(const id of global.ordering.billObjects??[]){
        const level=global.entities.objects[id].placement.shopkeeper.$ref.split('#')[0];
        const target=batch(parts[level],'shop bill');
        target.billObjects.push(id);
        assign(id,target);
    }
    previousLedger=0;
    const aliases=global.extensions?.[snap.timerIds];
    const next=BigInt(global.identity.nextTimer);
    if(next<0n || next>maxTimerId)invalid('timer allocation counter');
    // Bones keep the previous game’s timer IDs and do not advance this game’s allocation counter.
    if(aliases!==undefined && (!aliases || typeof aliases!=='object' || Array.isArray(aliases)
        || !Object.keys(aliases).length || Object.keys(aliases).some(id=>!remaining.has(id))))
        invalid('timer identity aliases');
    let candidate=maxTimerId;
    for(const id of global.scheduler.timerQueue??[]){
        const timer=timers[id];
        if(!remaining.delete(id) || timer.id!==id || !/^timer:(0|[1-9]\d*)$/.test(id) || BigInt(id.slice(6))>maxTimerId)
            invalid('timer identity or queue entry '+id);
        if(aliases && Object.hasOwn(aliases,id)){
            const native=aliases[id];
            while(Object.hasOwn(timers,'timer:'+candidate) && !Object.hasOwn(aliases,'timer:'+candidate))candidate--;
            if(id!=='timer:'+candidate-- || typeof native!=='string' || !Object.hasOwn(timers,native)
                || Object.hasOwn(aliases,native) || remaining.has(native))
                invalid('timer identity alias '+id);
        }
        if(!signed64(timer.deadline))invalid('timer deadline for '+id);
        if(enums.timerAction.find(row=>row.key===timer.action)?.targetKind!==timer.kind)
            invalid('timer action for '+id);
        let owner;
        if(timer.kind==='object'){
            const [scope,objectId]=timer.target.$ref?.split('#/entities/objects/')??[];
            owner=parts[scope||'global'];
            const object=owner?.entities.objects?.[objectId];
            if(!object || object.placement.kind==='deleted')invalid('timer object for '+id);
            counts.set(object,(counts.get(object)??0)+1);
        }else{
            owner=parts[timer.target.level];
            if(!batches.has(timer.target.level))invalid('timer level for '+id);
        }
        batch(owner,'timer').timers.push(aliases?.[id]?{...timer,id:aliases[id]}:timer);
    }
    if(remaining.size)invalid('timer missing from queue');
    const lights=new Map();
    for(const part of [global,...levels]){
        lights.set(part,new Set());
        for(const object of Object.values(part.entities.objects??{})){
            if((object.timersAttached??0)!==(counts.get(object)??0))
                invalid('timer count for '+object.id);
            if(part===global)(billed.get(object.id)??active).billRecords[object.id]=object;
        }
    }
    previousLedger=0;
    for(const ref of global.ordering.lightSources??[]){
        const [scope,id]=ref.$ref.split('#/entities/lightSources/');
        const part=parts[scope||'global'], light=part?.entities.lightSources?.[id];
        const seen=lights.get(part);
        if(!light || light.id!==id || seen.has(id))
            invalid('light directory entry '+ref.$ref);
        if(light.radius>lightAbi.layout.MAX_RADIUS)invalid('light radius for '+id);
        if(part!==global && part.ordering.lightSources?.[seen.size]!==id)invalid('local light order');
        seen.add(id);
        if(light.heroAttached){
            if(part!==global || light.target || id!=='light:hero')invalid('hero light '+id);
        }else{
            const [owner,kind,target]=light.target?.$ref.split(/#\/entities\/|\//)??[];
            if((owner||part.partId)!==part.partId || !['objects','monsters'].includes(kind) || id!=='light:'+target
                || (kind==='objects' && part.entities.objects?.[target]?.placement.kind==='deleted'))
                invalid('light target for '+id);
        }
        batch(part,'light').lights.push(ref);
    }
    for(const [part,seen] of lights){
        if(Object.keys(part.entities.lightSources??{}).length!==seen.size ||
            (part!==global && (part.ordering.lightSources?.length??0)!==seen.size))
            invalid('light directory membership');
    }
    return batches;
}

// Private Undo only. A cloud outside sight can change the blockers without
// updating the current view. Copy its active rows and bounds, never pointers.
export function undoLightState(env, saved) {
    const fields = [];
    const G=gameGlobals(env), v=G('gv'), {view,buffer}=env.memory;
    const first=view.getBigUint64(Number(v.viz_array),true);
    let i=0;
    // Pack the contiguous 80-byte rows in the same units as the light fields.
    for(const [address,n] of [[first,80*21/2],[v.viz_rmin,21],[v.viz_rmax,21]]){
        const part=new Int16Array(buffer,Number(address),n);
        if(saved)part.set(saved.subarray(i,i+n));
        else fields.push(...part);
        i+=n;
    }
    if(saved)v.vision_full_recalc=saved[i++];
    else fields.push(v.vision_full_recalc);
    for(let p=G('gl').light_base;p;p=p.next){
        if(saved){p.x=saved[i++];p.y=saved[i++];p.flags=saved[i++];}
        else fields.push(p.x,p.y,p.flags);
    }
    if(!saved)return Int16Array.from(fields);
    if(i!==saved.length)throw Error('Undo checkpoint light count changed');
}

export function readQueues(env,levelId,data,levelOnly) {
    const G=gameGlobals(env),V=recordViews(env),timers=[],lights=[];
    const objectId=ptr=>'object:'+V.record('struct obj',env.address(ptr)).o_id;
    function owner(kind,id){
        if(data.levelEntities[kind]?.[id])return levelId;
        if(levelOnly||data.globalEntities[kind]?.[id])return '';
        throw Error('Missing owner of '+id);
    }
    const ref=(part,kind,id)=>({$ref:part+'#/entities/'+kind+'/'+id});
    for(let p=G('gt').timer_base;p;p=p.next){
        const kind=enumKey('timerKind',p.kind), id='timer:'+p.tid;
        let target;
        if(kind==='level'){
            const packed=p.arg.a_long;
            target={level:levelId,position:[Number((packed>>16n)&65535n),Number(packed&65535n)]};
        } else {
            const oid=objectId(p.arg.a_void),part=owner('objects',oid);
            if(levelOnly&&!part)continue;
            target=ref(part,'objects',oid);
        }
        timers.push({id,kind,deadline:String(p.timeout),action:enumKey('timerAction',p.func_index),target});
    }
    for(let p=G('gl').light_base;p;p=p.next){
        let kind,actor;
        if(p.type===1){
            kind='objects';
            actor=objectId(p.id.a_void);
        } else if(p.type===2){
            const mon=V.record('struct monst',env.address(p.id.a_void));
            kind='monsters';
            if(mon.address!==G('gy').youmonst.address)actor='monster:'+mon.m_id;
        } else throw Error('Unsupported persistent light kind '+p.type);
        const part=actor?owner(kind,actor):'',id='light:'+(actor??'hero');
        if(levelOnly&&!part)continue;
        const pool=part?data.levelEntities:data.globalEntities;
        (pool.lightSources??={})[id]={id,radius:p.range,...actor?{target:ref('',kind,actor)}:{heroAttached:true}};
        if(part)(data.levelOrdering.lightSources??=[]).push(id);
        lights.push(ref(part,'lightSources',id));
    }
    return {timers,lights};
}

export function installQueues(env,global,level,actors,{timers,lights}) {
    const G=gameGlobals(env),views=recordViews(env);
    G('gt').timer_base=writeList(views,'struct fe',timers,(p,t)=>{
        p.tid=BigInt(t.id.slice(6));p.timeout=BigInt(t.deadline);p.kind=enumIndex('timerKind',t.kind);p.func_index=enumIndex('timerAction',t.action);
        if(t.kind==='level')p.arg.a_long=(BigInt(t.target.position[0])<<16n)|BigInt(t.target.position[1]);
        else {
            const obj=actors.objects.get(t.target.$ref.split('/').at(-1));
            if(!obj)throw Error('Missing target of '+t.id);
            p.arg.a_void=obj.address;
        }
    });
    G('gl').light_base=writeList(views,'struct ls_t',lights,(p,ref)=>{
        const [scope,id]=ref.$ref.split('#/entities/lightSources/');
        const light=(scope?level:global).entities.lightSources[id];
        const mon=light.heroAttached||light.target.$ref.includes('/monsters/');
        const actor=light.heroAttached?G('gy').youmonst:(mon?actors.monsters:actors.objects).get(light.target.$ref.split('/').at(-1));
        if(!actor)throw Error('Missing target for '+id);
        p.type=mon?2:1;p.id.a_void=actor.address;p.range=light.radius;
        const coord=name=>env.ctypes.fieldAddress('struct ls_t',p.address,name);
        env.resolve(mon?'get_mon_location':'get_obj_location')(actor.address,coord('x'),coord('y'),0);
    });
}
