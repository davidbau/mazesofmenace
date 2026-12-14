import { gameGlobals,enumKey,enumIndex,enums } from './livesnap-state.js';
import { createNativeRecordViews } from './native/record-views.js';
import lightAbi from './light-abi.json' with { type: 'json' };

export const timerIdentities = 'org.nethack.timer-identities';
const maxTimerId = 0xffffffffffffffffn;

// Bones preserve native IDs. A repeated ID needs its own directory key in a portable save.
export function collectTimers(global,batches) {
    let reserved, candidate=maxTimerId;
    for(const batch of batches){
        for(let i=0;i<batch.timerQueue.length;i++){
            const key=batch.timerQueue[i], timer=batch.timers[key], native=timer.id;
            const timers=global.entities.timers??={};
            let id=native;
            if(Object.hasOwn(timers,id)){
                if(batch.timerQueue.indexOf(key)!==i)throw Error('Missing duplicate timer descriptor in saved level');
                // Reserve even the native IDs on floors that have not been written yet.
                reserved??=new Set(batches.flatMap(batch=>Object.values(batch.timers).map(timer=>timer.id)));
                do { id='timer:'+candidate--; } while(reserved.has(id));
                (global.extensions[timerIdentities]??={})[id]=native;
            }
            timers[id]=id===native?timer:{...timer,id};
            (global.scheduler.timerQueue??=[]).push(id);
        }
    }
}

export function validateTimers(global, levels, currentLevel) {
    const timers=global.entities.timers??{}, queue=global.scheduler.timerQueue??[];
    const remaining=new Set(Object.keys(timers)), counts=new Map();
    const owners=new Map(levels.map(level=>[level.levelId,level]));
    const aliases=global.extensions?.[timerIdentities];
    const next=BigInt(global.identity.nextTimer);
    if(next<0n || next>maxTimerId)throw TypeError('Invalid Livesnap timer allocation counter');
    // Bones keep the previous game’s timer IDs and do not advance this game’s allocation counter.
    if(aliases!==undefined && (!aliases || typeof aliases!=='object' || Array.isArray(aliases)
        || !Object.keys(aliases).length || Object.keys(aliases).some(id=>!remaining.has(id))))
        throw TypeError('Invalid Livesnap timer identity aliases');
    let candidate=maxTimerId, previousLedger=0;
    for(const id of queue){
        const timer=timers[id];
        if(!remaining.delete(id) || timer.id!==id || !/^timer:(0|[1-9]\d*)$/.test(id) || BigInt(id.slice(6))>maxTimerId)
            throw TypeError('Invalid Livesnap timer identity or queue entry '+id);
        if(aliases && Object.hasOwn(aliases,id)){
            const native=aliases[id];
            while(Object.hasOwn(timers,'timer:'+candidate) && !Object.hasOwn(aliases,'timer:'+candidate))candidate--;
            if(id!=='timer:'+candidate-- || typeof native!=='string' || !Object.hasOwn(timers,native)
                || Object.hasOwn(aliases,native) || remaining.has(native))
                throw TypeError('Invalid Livesnap timer identity alias '+id);
        }
        const deadline=BigInt(timer.deadline);
        if(BigInt.asIntN(64,deadline)!==deadline)throw TypeError('Invalid Livesnap timer deadline for '+id);
        if(enums.timerAction.find(row=>row.key===timer.action)?.targetKind!==timer.kind)
            throw TypeError('Invalid Livesnap timer action for '+id);
        let owner;
        if(timer.kind==='object'){
            const [scope,objectId]=timer.target.$ref?.split('#/entities/objects/')??[];
            owner=!scope || scope==='global' ? global : owners.get(scope);
            const object=owner?.entities.objects?.[objectId];
            if(!object || object.placement.kind==='deleted')throw TypeError('Invalid Livesnap timer object for '+id);
            counts.set(object,(counts.get(object)??0)+1);
        }else{
            owner=owners.get(timer.target.level);
            if(!owner)throw TypeError('Invalid Livesnap timer level for '+id);
        }
        const ledger=owner===global || owner.levelId===currentLevel ? 0 : owner.identity.ledger;
        if(ledger<previousLedger)throw TypeError('Invalid Livesnap timer batch order');
        previousLedger=ledger;
    }
    if(remaining.size)throw TypeError('Invalid Livesnap timer missing from queue');
    for(const part of [global,...levels])
        for(const object of Object.values(part.entities.objects??{}))
            if((object.timersAttached??0)!==(counts.get(object)??0))
                throw TypeError('Invalid Livesnap timer count for '+object.id);
}

export function validateLights(global, levels, currentLevel) {
    const owners=new Map([global,...levels].map(part=>[part.partId,part]));
    const seen=new Set(), localOrders=new Map();
    let previousLedger=0;
    for(const ref of global.ordering.lightSources??[]){
        const [scope,id]=ref.$ref.split('#/entities/lightSources/');
        const part=owners.get(scope||'global'), light=part?.entities.lightSources?.[id];
        if(!light || light.id!==id || seen.has(light))
            throw TypeError('Invalid Livesnap light directory entry '+ref.$ref);
        if(light.radius>lightAbi.layout.MAX_RADIUS)throw TypeError('Invalid Livesnap light radius for '+id);
        seen.add(light);
        if(light.heroAttached){
            if(part!==global || light.target || id!=='light:hero')throw TypeError('Invalid Livesnap hero light '+id);
        }else{
            const [owner,kind,target]=light.target?.$ref.split(/#\/entities\/|\//)??[];
            if((owner||part.partId)!==part.partId || !['objects','monsters'].includes(kind) || id!=='light:'+target
                || (kind==='objects' && part.entities.objects?.[target]?.placement.kind==='deleted'))
                throw TypeError('Invalid Livesnap light target for '+id);
        }
        const ledger=part===global || part.levelId===currentLevel ? 0 : part.identity.ledger;
        if(ledger<previousLedger)throw TypeError('Invalid Livesnap light batch order');
        previousLedger=ledger;
        if(part!==global){
            const i=localOrders.get(part)??0;
            if(part.ordering.lightSources?.[i]!==id)throw TypeError('Invalid Livesnap local light order');
            localOrders.set(part,i+1);
        }
    }
    for(const part of owners.values()){
        if(Object.values(part.entities.lightSources??{}).some(light=>!seen.has(light)) ||
            (part!==global && (part.ordering.lightSources?.length??0)!==(localOrders.get(part)??0)))
            throw TypeError('Invalid Livesnap light directory membership');
    }
}

// The active lights are rebuilt in their saved order. A blind hero can move
// before vision updates a light's cached position and visibility flags.
export function undoLightState(env, saved) {
    const fields = [];
    let index = 0;
    for (let p = gameGlobals(env)('gl').light_base; p; p = p.next) {
        if (saved === undefined) fields.push(p.x, p.y, p.flags);
        else {
            if (index + 3 > saved.length) throw Error('Undo checkpoint light count changed');
            p.x = saved[index++]; p.y = saved[index++]; p.flags = saved[index++];
        }
    }
    if (saved === undefined) return Int16Array.from(fields);
    if (index !== saved.length) throw Error('Undo checkpoint light count changed');
}

export function readQueues(env,levelId,data,levelOnly) {
    const G=gameGlobals(env),V=createNativeRecordViews(env),timers={},timerQueue=[],lights=[];
    function owner(kind,id){
        if(data.levelEntities[kind]?.[id])return levelId;
        if(levelOnly||data.globalEntities[kind]?.[id])return 'global';
        throw Error('Missing owner of '+id);
    }
    const ref=(part,kind,id)=>({$ref:(part==='global'?'':part)+'#/entities/'+kind+'/'+id});
    for(let p=G('gt').timer_base;p;p=p.next){
        const kind=enumKey('timerKind',p.kind), id='timer:'+p.tid;
        let target;
        if(kind==='level'){
            const packed=p.arg.a_long;
            target={level:levelId,position:[Number(packed>>16n),Number(packed&65535n)]};
        } else {
            const obj=V.record('struct obj',env.address(p.arg.a_void)), oid='object:'+obj.o_id,part=owner('objects',oid);
            if(levelOnly&&part==='global')continue;
            target=ref(part,'objects',oid);
        }
        const key=Object.hasOwn(timers,id)?id+':'+timerQueue.length:id;
        timers[key]={id,kind,deadline:String(p.timeout),action:enumKey('timerAction',p.func_index),target};
        timerQueue.push(key);
    }
    for(let p=G('gl').light_base;p;p=p.next){
        let target,part,id;
        if(p.type===1){
            const oid='object:'+V.record('struct obj',env.address(p.id.a_void)).o_id;
            part=owner('objects',oid);id='light:'+oid;target={$ref:'#/entities/objects/'+oid};
        } else if(p.type===2){
            const mon=V.record('struct monst',env.address(p.id.a_void));
            if(mon.address===G('gy').youmonst.address){part='global';id='light:hero';}
            else {const mid='monster:'+mon.m_id;part=owner('monsters',mid);id='light:'+mid;target={$ref:'#/entities/monsters/'+mid};}
        } else throw Error('Unsupported persistent light kind '+p.type);
        if(levelOnly&&part==='global')continue;
        const pool=part==='global'?data.globalEntities:data.levelEntities;
        (pool.lightSources??={})[id]={id,radius:p.range,...target?{target}:{heroAttached:true}};
        if(part!=='global')(data.levelOrdering.lightSources??=[]).push(id);
        lights.push(ref(part,'lightSources',id));
    }
    return {timers,timerQueue,lights};
}

export function installQueues(env,global,level,actors,active) {
    const G=gameGlobals(env),V=createNativeRecordViews(env),newNode=type=>V.record(type,env.memory.calloc(1,env.ctypes.size(type)));
    const scope=ref=>ref.split('#')[0]||'global';
    const participates=part=>part===level.levelId||(active&&part==='global');
    const timerQueue=global.scheduler.timerQueue??[], timers=global.entities.timers??{};
    let head=0;
    for(const id of timerQueue.toReversed()){
        const t=timers[id],part=t.kind==='level'?t.target.level:scope(t.target.$ref);
        if(!participates(part))continue;
        const p=newNode('struct fe');
        p.tid=BigInt((global.extensions?.[timerIdentities]?.[id]??id).slice(6));p.timeout=BigInt(t.deadline);p.kind=enumIndex('timerKind',t.kind);p.func_index=enumIndex('timerAction',t.action);
        if(t.kind==='level')p.arg.a_long=(BigInt(t.target.position[0])<<16n)|BigInt(t.target.position[1]);
        else {
            const obj=actors.objects.get(t.target.$ref.split('/').at(-1));
            if(!obj)throw Error('Missing target of '+id);
            p.arg.a_void=obj.address;
        }
        p.next=head;head=p;
    }
    G('gt').timer_base=head;
    head=0;
    for(const ref of (global.ordering.lightSources??[]).toReversed()){
        const part=scope(ref.$ref),id=ref.$ref.split('/').at(-1);
        if(!participates(part))continue;
        const light=(part==='global'?global:level).entities.lightSources[id],p=newNode('struct ls_t');
        const mon=light.heroAttached||light.target.$ref.includes('/monsters/');
        const actor=light.heroAttached?G('gy').youmonst:(mon?actors.monsters:actors.objects).get(light.target.$ref.split('/').at(-1));
        if(!actor)throw Error('Missing target for '+id);
        p.type=mon?2:1;p.id.a_void=actor.address;p.range=light.radius;
        const coord=name=>env.ctypes.fieldAddress('struct ls_t',p.address,name);
        env.resolve(mon?'get_mon_location':'get_obj_location')(actor.address,coord('x'),coord('y'),0);
        p.next=head;head=p;
    }
    G('gl').light_base=head;
}

export function savedLevelQueues(global,levelId) {
    const timerQueue=(global.scheduler.timerQueue??[]).filter(id=>{
        const t=global.entities.timers[id];
        return t.kind==='level'?t.target.level===levelId:t.target.$ref.startsWith(levelId+'#');
    });
    const timers=Object.fromEntries(timerQueue.map(id=>{
        const timer=global.entities.timers[id], native=global.extensions?.[timerIdentities]?.[id];
        return [id,native?{...timer,id:native}:timer];
    }));
    return {timerQueue,timers,
        lights:(global.ordering.lightSources??[]).filter(ref=>ref.$ref.startsWith(levelId+'#'))};
}
