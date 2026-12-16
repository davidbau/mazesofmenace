import { monsterEffects, recordedAsyncActions } from './extension-callback-history.js';
import { glyphNumber, glyphRecord } from './livesnap-glyph.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { extensionObjectActions } from './extension-objects.js';
import { extensionTransfer, resolvePlace } from './extension-travel.js';
import { setMapDescription } from './map-descriptions.js';
import { runtimeDes, runtimeMapBuilderApi, runtimeTrap } from './extension-build.js';
import { extensionMap } from './extension-map.js';
import { permuteRectangles } from './extension-permute.js';
import { sameJson, decodeNativeText, encodeNativeText, gameGlobals, enumKey, enumIndex } from './livesnap-state.js';
import { nativeStateFor } from './native/state-bridge.js';
import { createNativeRecordViews } from './native/record-views.js';

const inMap = (x,y) => Number.isInteger(x) && x > 0 && x < 80 && Number.isInteger(y) && y >= 0 && y < 21;
function chain(node, next) {
    const list = [];
    for (;node;node=node[next]) list.push(node);
    return list;
}

export function extensionGame(env, scope = {}) {
    const G = gameGlobals(env), V = createNativeRecordViews(env);
    const u = G('u','struct you'), level = G('svl').level;
    const floorGrid = level.objects.address, pointerSize = env.ctypes.size('struct obj *');
    const installed = () => env.extensions.installed;
    const text = p => p ? decodeNativeText(env.memory.readString(Number(p))) : null;
    const call = (name,...args) => env.resolve(name)(...args);
    function table(name,type) {
        const base=env.requireGlobal(name), size=env.ctypes.size(type);
        return i=>V.record(type,base+i*size);
    }
    const objectClass=table('objects','struct objclass'), descriptor=table('obj_descr','struct objdescr');
    const classSymbol=table('def_oc_syms','struct class_sym');
    function object(o) {
        const key = env.extensionTypes ? env.extensionTypes.find('object',o.otyp)?.key : installed().entityType('object',o.o_id);
        const type = key && installed().type('object',key);
        const cls = objectClass(o.otyp), desc = descriptor(cls.oc_name_idx);
        const name = type?.name ?? (type ? type.id.split(':')[1].replaceAll('_',' ') : text(desc.oc_name));
        const symbol = classSymbol(o.oclass);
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
    function monByID(id) {
        for (let m = level.monlist; m; m = m.nmon)
            if (m.m_id === id && m.mhp > 0) return m;
    }
    function ownedMonster(owner,id) {
        const m=monByID(id);
        return m && monsterKey(m)?.startsWith('mod:'+owner+':') ? m : null;
    }
    const currentBranch = () => u.uz.dnum === G('svd').dungeon_topology.d_sokoban_dnum
        ? [...installed().definitions.values()].find(def => def.nativeRole === 'sokoban') : undefined;
    const floorId = def => def?.levels[def.levels.length-u.uz.dlevel]?.id ?? null;
    env.extensionHeroPosition = () => ({x:u.ux, y:u.uy, level:floorId(currentBranch())});
    function hero(oid) {
        const {dnum,dlevel} = u.uz, svd = G('svd'), topology = svd.dungeon_topology;
        const def = currentBranch();
        const inventory = G('gi').invent;
        const name = text(svd.dungeons[dnum].dname.address);
        const sanctum = topology.d_sanctum_level;
        let zone = null;
        if (dnum === topology.d_astral_level.dnum) zone = 'endgame';
        else if ((sanctum.dnum || sanctum.dlevel) && dnum === sanctum.dnum && dlevel === sanctum.dlevel) zone = 'sanctum';
        else if (call('In_W_tower',u.ux,u.uy,u.uz.address)) zone = 'wizard_tower';
        else if (dnum === topology.d_sokoban_dnum && !def) zone = 'sokoban';
        return {x:u.ux,y:u.uy,...env.extensionHeroSenses(),dex:call('acurr',3),cha:call('acurr',5),
            female:!!G('flags','struct flag').female,role:text(G('gu').urole.name.m),
            inventory:chain(inventory,'nobj').map(o=>({...object(o),lit:!!o.lamplit})),amulet:!!u.uhave.amulet,
            level:floorId(def),dungeon:name,
            place:`dungeon:${dnum}:${dlevel}`,zone, ...(oid!=null&&{carries:!!findIn(inventory,oid)})};
    }
    function refreshMovedLight(m) {
        const lights = G('gl').light_base;
        if (lights && (chain(m.minvent,'nobj').some(item => item.lamplit)
            || chain(lights,'next').some(light => light.type === layouts.light.LS_MONSTER
                && env.address(light.id.a_void) === Number(m))))
            G('gv').vision_full_recalc = 1;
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
        refreshMovedLight(m);
        return true;
    }
    const reflections = new Map();
    const actorAt = (x,y) => (u.ux===x && u.uy===y) || level.monsters[x][y];
    const occupied = (x,y) => actorAt(x,y) || level.objects[x][y];
    function copyReflections(source, target = new Map()) {
        for (const [key, entry] of source) target.set(key, entry.slice());
        return target;
    }
    env.captureReflections = () => copyReflections(reflections);
    function* declaredReflections() {
        if (u.uz.dnum !== G('svd').dungeon_topology.d_sokoban_dnum) return;
        for (const [id, definition] of installed().definitions) {
            const current = definition.levels[definition.levels.length-u.uz.dlevel];
            if (current?.reflectionState)
                yield* installed().readState(id, current.reflectionState) ?? [];
        }
    }
    const usesMapMemory = (x,y) => !actorAt(x,y) || env.extensionHeroSenses().hallucinating;
    env.readReflectionBacking = () => {
        if (!reflections.size) return;
        const rows = new Map();
        for (const [sx,sy,x,y] of declaredReflections()) {
            const key = y*80+x, entry = reflections.get(key);
            if (entry?.[0] === sx && entry[1] === sy && occupied(sx,sy) && usesMapMemory(x,y)
                && entry[2] !== undefined && entry[2] !== level.locations[x][y].glyph)
                rows.set(key, [sx,sy,x,y,glyphRecord(entry[2])]);
        }
        if (rows.size) return [...rows.values()];
    };
    env.restoreReflections = (saved, backing) => {
        reflections.clear();
        if (saved) {
            copyReflections(saved, reflections);
            return;
        }
        for (const [sx,sy,x,y] of declaredReflections()) {
            let underlying = call('glyph_at',x,y);
            if (occupied(sx,sy)) {
                underlying = usesMapMemory(x,y) ? level.locations[x][y].glyph : undefined;
            }
            reflections.set(y*80+x,[sx,sy,underlying]);
        }
        if (backing === undefined) return;
        const seen = new Set();
        if (!Array.isArray(backing) || !backing.length)
            throw TypeError('Invalid reflection backing');
        for (const row of backing) {
            if (!Array.isArray(row) || row.length !== 5) throw TypeError('Invalid reflection backing row');
            const [sx,sy,x,y,glyph] = row, key = y*80+x, entry = reflections.get(key);
            if (!inMap(sx,sy) || !inMap(x,y) || entry?.[0] !== sx || entry[1] !== sy
                || seen.has(key) || !occupied(sx,sy) || entry[2] === undefined)
                throw TypeError('Invalid reflection backing coordinates');
            const number = glyphNumber(glyph);
            if (number === entry[2] || !sameJson(glyphRecord(number),glyph))
                throw TypeError('Invalid reflection backing glyph');
            entry[2] = number;
            seen.add(key);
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
    const reflectGlyph = (x,y,underlying) => {
        const entry = reflections.get(y*80+x);
        if (!entry) return underlying;
        entry[2] = underlying;
        return reflectedGlyph(entry[0],entry[1]) ?? underlying;
    };
    Object.defineProperty(env, 'extensionReflection', { configurable:true, enumerable:true, get:() => reflections.size ? reflectGlyph : undefined });
    function drawReflection(x,y,entry) {
        const [sx,sy,underlying] = entry;
        // A save carries the visible reflection. If it disappears before a
        // native redraw supplies its backing glyph, ask DISPLAY for the square.
        if (underlying === undefined && !occupied(sx,sy)) {
            call('newsym',x,y);
        } else {
            call('show_glyph',x,y,underlying ?? level.locations[x][y].glyph);
            entry[2] = underlying;
        }
    }
    env.refreshReflections = () => {
        if(env.resumingInputRead)return;
        for (const [key,entry] of reflections) drawReflection(key%80,Math.floor(key/80),entry);
    };
    function reflect(sx,sy,x,y) {
        if (!inMap(sx,sy)||!inMap(x,y)) throw TypeError('Invalid reflection coordinates');
        const key = y*80+x, previous = reflections.get(key);
        const entry = [sx,sy,previous ? previous[2] : call('glyph_at',x,y)];
        reflections.set(key,entry);
        drawReflection(x,y,entry);
        return !!occupied(sx,sy);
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
    const {findIn,prepareMonster,...objectActions} = extensionObjectActions(env,G,V,object,monster,ownedMonster);
    const {floatingAt,isLit,getmap,canSee,...mapActions}=extensionMap(env);
    const ops = {
        runtimeDes:op=>runtimeDes(env,G,op),
        trap:(...args)=>runtimeTrap(env,G,...args),
        map_description(spec) { setMapDescription(env, spec, {refresh:true}); },
        stateWrite(id, changes) {
            const store = installed();
            for (let i = 0; i < changes.length; i += 2) store.writeState(id, changes[i], changes[i + 1]);
        },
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
        transfer:extensionTransfer(env),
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
                refreshMovedLight(mon);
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
            call('christen_monst',Number(m),env.services.literal(encodeNativeText(name)));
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
        hurtle(dx,dy,distance) { call('hurtle',dx,dy,distance,0); },
        teleport(x,y) {
            if (!arguments.length) {
                let destination;
                const {lx, ly, hx, hy, nlx, nly, nhx, nhy} = G('svu').updest;
                env.selectTeleportSquare=(tx,ty)=>{destination=[tx,ty];return true;};
                try {
                    call('place_lregion', lx, ly, hx, hy, nlx, nly, nhx, nhy, layouts.sp_lev.LR_UPTELE, 0);
                } finally { delete env.selectTeleportSquare; }
                if(!destination) return false;
                call('teleds',...destination,0);
                return true;
            }
            if (!inMap(x,y)) throw TypeError('Invalid teleport destination');
            if (!env.canLandAt(x,y)) return false;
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
        yn:question=>String.fromCharCode(call('yn_function',env.services.literal(encodeNativeText(question)),env.services.literal('yn'),110,0)),
        pline(message) { call('pline',env.services.literal('%s'),env.services.literal(encodeNativeText(message))); },
        step:(...args)=>moveMonster(...args,true),shove:(...args)=>moveMonster(...args,false),
        moveObject(id,x,y) {
            let o = level.objlist;
            while (o && o.o_id !== id) o = o.nobj;
            if(!o||!inMap(x,y)||level.locations[x][y].typ<enumIndex('terrain','door'))return false;
            if(o.otyp===layouts.mkobj.BOULDER || ['uball','uchain'].some(name=>
                env.memory.view.getBigUint64(env.requireGlobal(name),true)===BigInt(Number(o))))return false;
            const {ox,oy}=o;
            call('obj_extract_self',Number(o));call('place_object',Number(o),x,y);
            if (o.lamplit && (ox!==x || oy!==y)) G('gv').vision_full_recalc = 1;
            call('newsym',ox,oy);call('newsym',x,y);
            return true;
        }
    };
    const journals = scope.journals ??= [], suspended = scope.suspended ??= new WeakMap();
    const history = scope.history;
    function replayEffects(journal) {
        // Nested listeners record and replay their own effects.
        const index = journals.push(null) - 1;
        try {
            let result;
            for (const op of journal) {
                try { result = ops[op.name](...op.args); }
                catch (error) {
                    if (!op.failed || env.isExtensionSuspension?.(error)) throw error;
                }
            }
            return result;
        } finally { journals.splice(index,1); }
    }
    const effect = name => (...args) => {
        const journal = journals.at(-1);
        if(!journal)throw Error('Extension action outside gameplay callback: '+name);
        const op = {name,args:structuredClone(args)};
        journal.hero = undefined;
        journal.ops.push(op);
        try { return (journal.opsForResume ?? ops)[name](...args); }
        catch (error) {
            if (!env.isExtensionSuspension?.(error)) {
                op.failed = true;
                throw error;
            }
            // Keep the JS caller waiting while the adapter rewinds native state.
            journals.splice(journals.indexOf(journal),1);
            history?.pause();
            journal.effect = Promise.withResolvers();
            journal.boundary.reject(error);
            return journal.effect.promise;
        }
    };
    const asyncEffect = (name,...bound) => async (...args) => effect(name)(...bound,...args);
    const builderApi = runtimeMapBuilderApi(effect('runtimeDes'),env);
    const passage = text => effect('passage')(passageLines(text));
    env.extensionWaterSupport=(x,y)=>floatingAt(x,y) && !!call('is_pool',x,y);
    const api = {
        // State writes leave the hero unchanged. Game effects invalidate the view before entering C.
        hero(oid) {
            const journal = journals.at(-1);
            if (oid != null || !journal || journal.opsForResume) return hero(oid);
            const view = journal.hero ??= hero();
            return {...view, inventory:view.inventory.map(item=>({...item}))};
        },
        moves:()=>Number(G('svm').moves),
        objects_at(x,y) {
            const head = inMap(x,y) && state.nativeArena.pointer(floorGrid + (21*x+y)*pointerSize);
            if (!head) return [];
            const first = V.record('struct obj',head);
            if (!first.v.v_nexthere) return [object(first)];
            // The API orders floor objects by placement, even when the pile order differs.
            const items = [];
            for (let o=level.objlist; o; o=o.nobj)
                if (o.ox===x && o.oy===y) items.push(object(o));
            return items.reverse();
        },
        monsterAt(x,y){const m=inMap(x,y)&&level.monsters[x][y];return m&&m.mhp>0?monster(m):null;},
        monsters:()=>chain(level.monlist,'nmon').filter(m=>m.mhp>0 && (call('canseemon',Number(m)) || call('sensemon',Number(m)))).map(monster),
        selection:{area:builderApi.area},
        des:{...builderApi.des, trap:asyncEffect('trap'), map_description:effect('map_description')},
        map:{ getmap, isLit, canSee:async (x,y)=>canSee(x,y), permuteRectangles:effect('permuteRectangles'),
            ...Object.fromEntries([...Object.keys(mapActions),'reflect','unreflect'].map(name=>[name,asyncEffect(name)])) },
        ...Object.fromEntries(['reflect','unreflect','permuteRectangles','rn2','displayRn2'].map(name=>[name,effect(name)])),
        ...Object.fromEntries(['hurtle','teleport','yn','pline','step','shove','moveObject'].map(name=>[name,asyncEffect(name)]))
    };
    Object.assign(ops,mapActions);
    function dispatch(event,payload) {
        const store=installed();
        if(!store?.hasListeners(event)){
            if(event==='level_leave')reflections.clear();
            return;
        }
        const result = env.runExtensionBoundary('event:'+event,entry=>{
            let journal = suspended.get(entry);
            if (journal) {
                // Builders already awaiting a prompt can finish through their original effect closure.
                journal.opsForResume = ops;
                const value = replayEffects(journal.ops);
                journal.boundary = Promise.withResolvers();
                journals.push(journal);
                history?.resume(entry);
                journal.effect.resolve(value);
            } else {
                journal = {ops:[], boundary:Promise.withResolvers()};
                if (entry) suspended.set(entry,journal);
                journals.push(journal);
                history?.begin(entry, payload);
                store.dispatch(event,payload).then(result => {
                    journal.boundary.resolve({ops:journal.ops,result});
                }, error => journal.boundary.reject(error)).finally(() => {
                    journals.splice(journals.indexOf(journal),1);
                    suspended.delete(entry);
                    history?.end(entry);
                });
            }
            return journal.boundary.promise;
        },entry=>{
            replayEffects(entry.ops);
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
        && dispatch('door_message',{x,y,level:floorId(currentBranch()),command,action,message});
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
        const saved = env.captureReflections(), restore = installed()?.captureCommand();
        // Scheduling copies the landing square. Arrival clears the whole request.
        const transfer = env.pendingExtensionTransfer;
        return () => {
            env.pendingExtensionTransfer = transfer;
            env.restoreReflections(saved);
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
    function recordedActions(owner, namespace, actions) {
        if (!history) return actions;
        actions.map = {...actions.map};
        actions.des = {...actions.des};
        for (const method of recordedAsyncActions) {
            const name = method.split('.').at(-1);
            const target = method === name ? actions : actions[method.split('.')[0]];
            const createsEntity = method === 'monster.create' || method === 'createObject';
            const run = method === 'monster.create' ? actions.monster.create : name === 'canSee' ? canSee : name === 'passage' ? passage
                : method === 'transfer' || method === 'sendObject' ? effect(name).bind(null, owner)
                : method === 'monster.transfer' ? effect('monsterTransfer').bind(null, owner, namespace)
                : monsterEffects[method] ? effect(monsterEffects[method]).bind(null, namespace)
                : name === 'createObject' || name === 'setLock' ? effect(name).bind(null, namespace) : effect(name);
            target[name] = async (...args) => {
                const callback = history.recording;
                let result = run(...args);
                if ((name === 'yn' || name === 'pline' || name === 'passage' || createsEntity || name === 'hurtle') && result instanceof Promise) {
                    if (callback && createsEntity) args = structuredClone(args);
                    result = await result;
                    if (!callback || history.recording !== callback) return result;
                }
                if (createsEntity || typeof result === 'boolean' || result === undefined || name === 'yn' && typeof result === 'string')
                    history.host(owner, method, args, result);
                else history.discard();
                return result;
            };
        }
        return actions;
    }
    const actionsFor = (owner, namespace) => recordedActions(owner, namespace, {...api,
        monster:{
            transfer:asyncEffect('monsterTransfer',owner,namespace),
            create:async (...args)=>effect('createMonster')(prepareMonster(namespace,...args)),
            current(id){const m=ownedMonster(namespace,id);return m?{...monster(m),hp:m.mhp,max_hp:m.mhpmax}:null;},
            inventory(id){return chain(ownedMonster(namespace,id)?.minvent,'nobj').map(object);},
            name:asyncEffect('monsterName',namespace),
            anger:asyncEffect('monsterAnger',namespace),
            flee:asyncEffect('monsterFlee',namespace),
            take:asyncEffect('monsterTake',namespace),
            stow:asyncEffect('monsterStow',namespace),
            remove:asyncEffect('monsterRemove',namespace),
        },
        passage: async text => passage(text),
        consume:asyncEffect('consume'),
        createObject:asyncEffect('createObject',namespace),
        setLock:asyncEffect('setLock',namespace),
        transfer:asyncEffect('transfer',owner),
        sendObject:asyncEffect('sendObject',owner),
        markPrize:id=>effect('markPrize')(owner,id)});
    // The string "null" is a valid content namespace; an absent namespace owns no types.
    const apiFor = (owner, namespace=owner) => actionsFor(owner, namespace ?? '');
    function recordStateWrite(id, key, value) {
        const journal = journals.at(-1);
        if (!journal) return;
        const last = journal.ops.at(-1);
        if (last?.name === 'stateWrite' && last.args[0] === id) last.args[1].push(key, value);
        else journal.ops.push({name:'stateWrite', args:[id, [key, value]]});
    }
    return {apiFor,dispatch,captureCommand,recordStateWrite};
}
