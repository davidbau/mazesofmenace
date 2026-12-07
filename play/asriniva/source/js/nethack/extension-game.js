import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { extensionObjectActions } from './extension-objects.js';
import { extensionTransfer, resolvePlace } from './extension-travel.js';
import { extensionMap } from './extension-map.js';
import { permuteRectangles } from './extension-permute.js';
import { gameGlobals, enumKey, enumIndex } from './livesnap-state.js';
import { nativeStateFor } from './native/state-bridge.js';
import { createNativeRecordViews } from './native/record-views.js';

const inMap = (x,y) => Number.isInteger(x) && x > 0 && x < 80 && Number.isInteger(y) && y >= 0 && y < 21;
function chain(node, next) {
    const list = [];
    for (;node;node=node[next]) list.push(node);
    return list;
}

export function extensionGame(env) {
    const G = gameGlobals(env), V = createNativeRecordViews(env);
    const u = G('u','struct you'), level = G('svl').level;
    const installed = () => env.extensions.installed;
    const text = p => p ? env.memory.readString(Number(p)) : null;
    const call = (name,...args) => env.resolve(name)(...args);
    const objectClasses = env.requireGlobal('objects'), descriptors = env.requireGlobal('obj_descr');
    function object(o) {
        const key = env.extensionTypes?.find('object',o.otyp)?.key ?? installed().entityType('object',o.o_id);
        const type = key && installed().type('object',key);
        const cls = V.record('struct objclass',objectClasses + o.otyp * env.ctypes.size('struct objclass'));
        const desc = V.record('struct objdescr',descriptors + cls.oc_name_idx * env.ctypes.size('struct objdescr'));
        const name = type?.name ?? (type ? type.id.split(':')[1].replaceAll('_',' ') : text(desc.oc_name));
        const symbol = V.record('struct class_sym',env.requireGlobal('def_oc_syms') + o.oclass * env.ctypes.size('struct class_sym'));
        return { oid:o.o_id, id:name, type:type?.id ?? name, quantity:Number(o.quan), class:String.fromCharCode(symbol.sym),
            material:type?.material ?? enumKey('material',cls.oc_material), called:text(o.oextra?.oname), eroded:o.oeroded,
            artifact:(env.extensionTypes?.find('artifact',o.oartifact)?.key ?? installed().entityType('artifact',o.o_id))?.slice(4) ?? null, locked:!!o.olocked, broken:!!o.obroken };
    }
    function monsterKey(m) {
        return env.extensionTypes ? env.extensionTypes.find('monster',m.data.pmidx)?.key : installed().entityType('monster',m.m_id);
    }
    function monster(m) {
        const id = monsterKey(m);
        const type = id && installed().type('monster',id);
        const name = type?.name ?? (type ? type.id.split(':')[1].replaceAll('_',' ') : text(m.data.pmnames[0] || m.data.pmnames[2]));
        return { mid:m.m_id,name,type:type?.id ?? name,called:text(m.mextra?.mgivenname),
            x:m.mx,y:m.my,peaceful:!!m.mpeaceful,tame:!!m.mtame };
    }
    const monByID = id => chain(level.monlist,'nmon').find(m => m.m_id === id && m.mhp > 0);
    function ownedMonster(owner,id) {
        const m=monByID(id);
        return m && monsterKey(m)?.startsWith('mod:'+owner+':') ? m : null;
    }
    const objByID = id => chain(level.objlist,'nobj').find(obj => obj.o_id === id);
    function hero(oid) {
        const {dnum,dlevel} = u.uz, svd = G('svd'), topology = svd.dungeon_topology;
        const def = [...installed().definitions.values()].find(d=>d.nativeRole === 'sokoban' && dnum === topology.d_sokoban_dnum);
        const inventory = chain(G('gi').invent,'nobj');
        const carries = items => items.some(o=>o.o_id === oid || carries(chain(o.cobj,'nobj')));
        const name = text(svd.dungeons[dnum].dname.address);
        const sanctum = topology.d_sanctum_level;
        let zone = null;
        if (dnum === topology.d_astral_level.dnum) zone = 'endgame';
        else if ((sanctum.dnum || sanctum.dlevel) && dnum === sanctum.dnum && dlevel === sanctum.dlevel) zone = 'sanctum';
        else if (call('In_W_tower',u.ux,u.uy,u.uz.address)) zone = 'wizard_tower';
        else if (dnum === topology.d_sokoban_dnum && !def) zone = 'sokoban';
        return {x:u.ux,y:u.uy,...env.extensionHeroSenses(),dex:call('acurr',3),cha:call('acurr',5),
            female:!!G('flags','struct flag').female,role:text(G('gu').urole.name.m),
            inventory:inventory.map(o=>({...object(o),lit:!!o.lamplit})),amulet:!!u.uhave.amulet,
            level:def?.levels[def.levels.length-dlevel]?.id ?? null,dungeon:def?.displayName ?? name,
            place:`dungeon:${dnum}:${dlevel}`,zone, ...(oid!=null&&{carries:carries(inventory)})};
    }
    function moveMonster(id,x,y,step) {
        const m = monByID(id);
        if (!m || !inMap(x,y) || m.wormno || m.mtrapped || Number(u.usteed)===Number(m) || Number(u.ustuck)===Number(m)) return false;
        const ox = m.mx, oy = m.my;
        if (step) {
            let nx=ox,ny=oy,best=(ox-x)**2+(oy-y)**2;
            const door=enumIndex('terrain','door');
            for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
                const cx=ox+dx,cy=oy+dy,d=(cx-x)**2+(cy-y)**2;
                if(d>=best||!inMap(cx,cy)||!call('goodpos',cx,cy,Number(m),0))continue;
                if(dx&&dy&&(level.locations[ox][oy].typ===door||level.locations[cx][cy].typ===door))continue;
                best=d; nx=cx; ny=cy;
            }
            if(nx===ox&&ny===oy)return false;
            level.monsters[ox][oy]=0;
            call('place_monster',Number(m),nx,ny);
            call('newsym',ox,oy);call('newsym',nx,ny);
        } else {
            if ((ox===x&&oy===y)||(u.ux===x&&u.uy===y)||!call('goodpos',x,y,Number(m),0))return false;
            call('rloc_to',Number(m),x,y);
        }
        return true;
    }
    const reflections = new Map();
    env.restoreReflections = () => {
        reflections.clear();
        if(u.uz.dnum!==G('svd').dungeon_topology.d_sokoban_dnum)return;
        for(const [id,definition] of installed().definitions){
            const current=definition.levels[definition.levels.length-u.uz.dlevel];
            if(!current?.reflectionState)continue;
            for(const [sx,sy,x,y] of installed().apis.get(id).state.get(current.reflectionState)??[]){
                const occupied=(u.ux===sx && u.uy===sy) || level.monsters[sx][sy] || level.objects[sx][sy];
                reflections.set(y*80+x,[sx,sy,occupied?level.locations[x][y].glyph:call('glyph_at',x,y)]);
            }
        }
    };
    function reflectedGlyph(sx,sy) {
        const m = level.monsters[sx][sy], o = level.objects[sx][sy];
        const self=u.ux===sx && u.uy===sy;
        if (self || m) {
            const flags=G('flags','struct flag'), polymorphed=u.umonnum!==u.umonster;
            const female=self?(polymorphed?u.mfemale:flags.female):m.female;
            let species;
            if(env.extensionHeroSenses().hallucinating)species=env.services.rn2_on_display_rng(layouts.mon.NUMMONS);
            else {
                species=self?(polymorphed||!flags.showrace?u.umonnum:G('gu').urace.mnum):m.mnum;
                if(species>=layouts.mon.NUMMONS)species=env.extensionTypes?.find('monster',species)?.baseIndex ?? species;
            }
            return species+(female?layouts.mon.GLYPH_MON_FEM_OFF:layouts.mon.GLYPH_MON_MALE_OFF);
        }
        if (o) return env.objectGlyph(Number(o));
    }
    // Preserve the underlying glyph so an empty source restores the target
    // without touching hero memory, vision or the remembered map.
    env.extensionReflection = (x,y,underlying) => {
        const entry = reflections.get(y*80+x);
        if (!entry) return underlying;
        entry[2] = underlying;
        return reflectedGlyph(entry[0],entry[1]) ?? underlying;
    };
    env.refreshReflections = () => {
        if(env.resumingInputRead)return;
        for (const [key,entry] of reflections) call('show_glyph',key%80,Math.floor(key/80),entry[2]);
    };
    function reflect(sx,sy,x,y) {
        if (!inMap(sx,sy)||!inMap(x,y)) throw TypeError('Invalid reflection coordinates');
        const key = y*80+x, underlying = reflections.get(key)?.[2] ?? call('glyph_at',x,y);
        reflections.set(key,[sx,sy,underlying]);
        call('show_glyph',x,y,underlying);
        return !!((sx===u.ux && sy===u.uy) || level.monsters[sx][sy] || level.objects[sx][sy]);
    }
    function passageLines(text) {
        if (typeof text !== 'string' || text.length > 65536 || /[^\x20-\x7e\n]/.test(text))
            throw TypeError('A passage must be printable ASCII and newlines, at most 65536 bytes');
        const lines = [];
        for (let line of text.replace(/\n$/, '').split('\n')) {
            while (line.length > 76) {
                const space = line.lastIndexOf(' ', 76);
                const end = space < 0 ? 76 : space;
                lines.push(line.slice(0, end));
                line = line.slice(space < 0 ? 76 : end + 1);
            }
            lines.push(line);
        }
        return lines;
    }
    const {prepareMonster,...objectActions} = extensionObjectActions(env,G,V,object,monster,ownedMonster);
    const {floatingAt,isLit,getmap,canSee,...mapActions}=extensionMap(env);
    const ops = {
        stateWrite:(id,key,value)=>installed().apis.get(id).state.set(key,value),
        passage(lines) {
            const win = call('create_nhwindow', layouts.wintty.NHW_MENU);
            env.transport.scoped(() => {
                const buffer = env.transport.stackAlloc(77);
                for (const line of lines) {
                    env.memory.writeString(buffer, line);
                    call('putstr', win, 0, buffer);
                }
            });
            call('display_nhwindow', win, 0);
            call('destroy_nhwindow', win);
        },
        transfer:extensionTransfer(env,floatingAt),
        monsterTransfer(owner,namespace,id,levelId,x,y) {
            if (!inMap(x,y)) return false;
            const current=ownedMonster(namespace,id);
            const mon=current ?? chain(G('gm').migrating_mons,'nmon').find(m=>
                m.m_id===id && monsterKey(m)?.startsWith('mod:'+namespace+':'));
            if (!mon) return false;
            const dest=resolvePlace(env,owner,levelId), exact=layouts.dog.MIGR_EXACT_XY;
            if (current) {
                const ledger=G('svd').dungeons[dest.dnum].ledger_start+dest.dlevel;
                env.transport.scoped(()=>{
                    const cc=V.record('struct nhcoord',env.transport.stackAlloc(env.ctypes.size('struct nhcoord')));
                    cc.x=x; cc.y=y;
                    call('migrate_to_level',Number(mon),ledger,exact,Number(cc));
                });
            } else {
                mon.mux=dest.dnum; mon.muy=dest.dlevel;
                mon.mtrack[0].x=exact;
                mon.mtrack[1].x=x; mon.mtrack[1].y=y;
            }
            return true;
        },
        ...objectActions,
        monsterName(owner,id,name) {
            const m=ownedMonster(owner,id);
            if(!m || typeof name!=='string' || !name) return false;
            call('christen_monst',Number(m),env.services.literal(name));
            call('newsym',m.mx,m.my);
            return true;
        },
        monsterAnger(owner,id) {
            const m=ownedMonster(owner,id);
            if(!m || m.mtame || !m.mpeaceful) return false;
            m.mpeaceful=0;
            call('set_malign',Number(m));
            return true;
        },
        monsterFlee(owner,id,turns) {
            const m=ownedMonster(owner,id);
            if(!m || !Number.isInteger(turns) || turns<1 || turns>127) return false;
            call('monflee',Number(m),turns,1,0);
            return true;
        },
        monsterRemove(owner,id,drop) {
            const m=ownedMonster(owner,id);
            if(!m) return false;
            if(drop===true) call('relobj',Number(m),1,0);
            call('mongone',Number(m));
            return true;
        },
        reflect,
        hurtle:(dx,dy,distance)=>call('hurtle',dx,dy,distance,0),
        teleport(x,y) {
            if (!arguments.length) {
                let destination;
                env.selectTeleportSquare=(tx,ty)=>{destination=[tx,ty];return true;};
                try {call('u_on_rndspot',1);} finally {delete env.selectTeleportSquare;}
                if(!destination) return false;
                call('teleds',...destination,0);
                return true;
            }
            if (!inMap(x,y)) throw TypeError('Invalid teleport destination');
            if (level.monsters[x][y] || (level.locations[x][y].typ < enumIndex('terrain','door') && !env.extensionWaterSupport(x,y))) return false;
            call('teleds',x,y,0);
            return true;
        },
        unreflect(x,y) {
            if (!inMap(x,y)) throw TypeError('Invalid reflection coordinates');
            reflections.delete(y*80+x);
            call('newsym',x,y);
            return true;
        },
        permuteRectangles:(...args)=>permuteRectangles(env,...args),
        rn2:n=>env.services.rn2(n),displayRn2:n=>env.services.rn2_on_display_rng(n),
        yn:question=>String.fromCharCode(call('yn_function',env.services.literal(question),env.services.literal('yn'),110,0)),
        pline:message=>call('pline',env.services.literal('%s'),env.services.literal(message)),
        step:(...args)=>moveMonster(...args,true),shove:(...args)=>moveMonster(...args,false),
        moveObject(id,x,y) {
            const o = objByID(id);
            if(!o||!inMap(x,y)||level.locations[x][y].typ<enumIndex('terrain','door'))return false;
            if(o.otyp===layouts.nhlobj.BOULDER || ['uball','uchain'].some(name=>
                env.memory.view.getBigUint64(env.requireGlobal(name),true)===BigInt(Number(o))))return false;
            const {ox,oy}=o;
            call('obj_extract_self',Number(o));call('place_object',Number(o),x,y);
            call('newsym',ox,oy);call('newsym',x,y);
            return true;
        }
    };
    let journal;
    const effect = name => (...args) => {
        if(!journal)throw Error('Extension action outside gameplay callback: '+name);
        journal.push({name,args:structuredClone(args)});
        return ops[name](...args);
    };
    env.extensionWaterSupport=(x,y)=>floatingAt(x,y) && !!call('is_pool',x,y);
    const api = {
        hero, moves:()=>Number(G('svm').moves),objects_at:(x,y)=>inMap(x,y)?chain(level.objlist,'nobj').filter(o=>o.ox===x&&o.oy===y).reverse().map(object):[],
        monsterAt(x,y){const m=inMap(x,y)&&level.monsters[x][y];return m&&m.mhp>0?monster(m):null;},
        monsters:()=>chain(level.monlist,'nmon').filter(m=>m.mhp>0 && (call('canseemon',Number(m)) || call('sensemon',Number(m)))).map(monster),
        map:{ getmap, isLit, canSee, ...Object.fromEntries(Object.keys(mapActions).map(name=>[name,async (...args)=>effect(name)(...args)])), reflect:effect('reflect'), unreflect:effect('unreflect'), permuteRectangles:effect('permuteRectangles') },
        ...Object.fromEntries(['reflect','unreflect','permuteRectangles','hurtle','teleport','rn2','displayRn2','yn','pline','step','shove','moveObject'].map(key=>[key,effect(key)]))
    };
    Object.assign(ops,mapActions);
    function dispatch(event,payload) {
        const store=installed();
        if(!store?.hasListeners(event)){
            if(event==='level_leave')reflections.clear();
            return;
        }
        const result = env.runExtensionBoundary('event:'+event,async()=>{
            journal=[];
            try {const result=await store.dispatch(event,payload);return {ops:journal,result};}
            finally {journal=undefined;}
        },entry=>{
            for(const {name,args} of entry.ops)ops[name](...args);
            return entry.result;
        });
        if (event === 'level_leave') reflections.clear();
        return result;
    }
    const liveMonster = m => V.record('struct monst',env.address(m));
    env.extensionPickup = (ptr,count) => {
        if (installed()?.hasListeners('pickup'))
            dispatch('pickup',{...object(V.record('struct obj',ptr)),quantity:Number(count)});
    };
    env.extensionChat = ptr => installed()?.hasListeners('chat') && dispatch('chat',monster(liveMonster(ptr)))===true;
    env.extensionDoorMessage = (x,y,command,action,message) => installed()?.hasListeners('door_message')
        && dispatch('door_message',{x,y,level:hero().level,command,action,message});
    env.extensionPickLock = (tool,box,x,y) => {
        if(!installed()?.hasListeners('pick_lock')) return;
        const view=ptr=>object(V.record('struct obj',ptr));
        return dispatch('pick_lock',{tool:tool?view(tool):null,target:box?'box':'door',x,y,...box&&{object:view(box)}});
    };
    const state = nativeStateFor(env);
    state.extensionMonsterTurn = (target,run,offMap) => {
        if (!installed()?.hasListeners('monster_action')) return run(target);
        const m = liveMonster(target);
        if (!monsterKey(m)) return run(target);
        if (dispatch('monster_action',{...monster(m),phase:'before'}) === false) return 0;
        if (m.mhp <= 0) return 1;
        const result = run(target);
        if (m.mhp > 0 && !offMap(target)) dispatch('monster_action',{...monster(m),phase:'after'});
        return result;
    };
    state.extensionAttackMonster = (target,kind,heroAttack=true) => {
        const m = liveMonster(target);
        if (installed()?.hasListeners('attack_monster') && monsterKey(m)
            && dispatch('attack_monster',{...monster(m),kind}) === false) return false;
        if (heroAttack && installed()?.hasListeners('hero_attack_monster')) return dispatch('hero_attack_monster',{...monster(m),kind});
    };
    env.extensionModuleAttack = (target,kind) => state.extensionAttackMonster(env.address(target),kind,false);
    state.extensionMonsterAttackHero = (target,slot) => {
        if (!installed()?.hasListeners('monster_attack_hero')) return;
        const m=liveMonster(target);
        if (!monsterKey(m)) return;
        const allowed=dispatch('monster_attack_hero',{...monster(m),slot});
        return m.mhp<=0 ? 'dead' : allowed;
    };
    state.extensionMonsterKilled = (target,how) => {
        if (installed()?.hasListeners('monster_killed'))
            dispatch('monster_killed',{...monster(liveMonster(target)),how});
    };
    state.extensionMonsterLifesave = target => installed()?.hasListeners('monster_lifesave')
        && dispatch('monster_lifesave',monster(liveMonster(target)));
    function captureCommand() {
        const saved = structuredClone(reflections), restore = installed()?.captureCommand();
        const transfer = structuredClone(env.pendingExtensionTransfer);
        return () => {
            env.pendingExtensionTransfer = structuredClone(transfer);
            reflections.clear();
            for (const [position, source] of saved) reflections.set(position, [...source]);
            restore?.();
        };
    }
    const moduleObject = index => {
        const key = env.extensionTypes?.find('object', index)?.key;
        return key && installed().type('object', key);
    };
    state.extensionObjectType = env.extensionObjectType = moduleObject;
    env.extensionBox = index => ['large box','chest'].includes(moduleObject(index)?.like);
    env.builderEntityView = (kind,ptr) => kind === 'object'
        ? object(V.record('struct obj',ptr)) : monster(V.record('struct monst',ptr));
    env.extensionInvokable = index => !!moduleObject(index)?.invokable;
    env.extensionUseObject = (ptr, how) => {
        if (!installed()?.hasListeners('object_used') && !env.extensionTypes?.groups.object.length) return;
        const obj = V.record('struct obj', ptr), spec = moduleObject(obj.otyp);
        if (how === 'loot' && (obj.where === 0 || obj.where === 9)) return; // OBJ_FREE / OBJ_DELETED
        if (how !== 'apply' && (!spec || (how === 'invoke' && !spec.invokable))) return;
        const result = dispatch('object_used', {...object(obj), how});
        if (result === true || result === 'used_up') return result;
        if (!spec) return;
        return how === 'apply' && ['large box','chest'].includes(spec.like) ? 'box' : false;
    };
    const apiFor = (owner, namespace=owner) => ({...api,
        monster:{
            transfer:async (...args)=>effect('monsterTransfer')(owner,namespace,...args),
            create:async (...args)=>effect('createMonster')(prepareMonster(namespace,...args)),
            current(id){const m=ownedMonster(namespace,id);return m?{...monster(m),hp:m.mhp,max_hp:m.mhpmax}:null;},
            inventory(id){return chain(ownedMonster(namespace,id)?.minvent,'nobj').map(object);},
            name:(id,text)=>effect('monsterName')(namespace,id,text),
            anger:id=>effect('monsterAnger')(namespace,id),
            flee:(id,turns)=>effect('monsterFlee')(namespace,id,turns),
            take:(mid,oid)=>effect('monsterTake')(namespace,mid,oid),
            stow:(mid,oid,box)=>effect('monsterStow')(namespace,mid,oid,box),
            remove:(id,drop)=>effect('monsterRemove')(namespace,id,drop),
        },
        transfer:(...args)=>effect('transfer')(owner,...args),
        sendObject:(...args)=>effect('sendObject')(owner,...args),
        passage: async text => effect('passage')(passageLines(text)),
        createObject:(...args)=>effect('createObject')(namespace,...args),
        consume:id=>effect('consume')(namespace,id),
        markPrize:id=>effect('markPrize')(owner,id),
        setLock:(...args)=>effect('setLock')(namespace,...args)});
    return {apiFor,dispatch,captureCommand,recordStateWrite:(id,key,value)=>journal?.push({name:'stateWrite',args:[id,key,value]})};
}
