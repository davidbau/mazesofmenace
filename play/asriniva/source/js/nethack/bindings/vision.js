import {createNativeVisibilityState} from '../native/visibility-state.js';
import {nativeStateFor} from '../native/state-bridge.js';
import {createNativeDescriptorViews} from '../native/descriptor-state.js';
import {createNativeVision} from '../native/vision.js';
import measuredRecords from '../records.json' with {type:'json'};
import hackAbi from '../hack-abi.json' with {type:'json'};
import * as CAdapter from '../../c-runtime/adapter-factories.js';
import {applyRecordAliases,createFieldAliases,applyPrototypeAliases} from '../header-aliases.js';
import * as Crt from '../../c-runtime/adapter-memory.js';
const schemas={"dlevel_t":{"ctype":"dlevel_t","fields":[{"name":"locations","d":{"a":[80,21],"e":{"s":"rm"}},"ctype":"struct rm[80][21]","bit":false,"const":false},{"name":"objects","d":{"a":[80,21],"e":{"p":"obj"}},"ctype":"struct obj *[80][21]","bit":false,"const":false},{"name":"monsters","d":{"a":[80,21],"e":{"p":"monst"}},"ctype":"struct monst *[80][21]","bit":false,"const":false}]},"rm":{"ctype":"struct rm","fields":[{"name":"typ","d":{"t":"i8"},"ctype":"schar","bit":false,"const":false},{"name":"seenv","d":{"t":"u8"},"ctype":"uchar","bit":false,"const":false},{"name":"flags","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false},{"name":"lit","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false},{"name":"waslit","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false},{"name":"roomno","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false}]},"obj":{"ctype":"struct obj","fields":[{"name":"v","d":{"s":"vptrs"},"ctype":"union vptrs","bit":false,"const":false},{"name":"otyp","d":{"t":"i16"},"ctype":"short","bit":false,"const":false}]},"vptrs":{"ctype":"union vptrs","fields":[{"name":"v_nexthere","d":{"p":"obj"},"ctype":"struct obj *","bit":false,"const":false}]},"monst":{"ctype":"struct monst","fields":[{"name":"data","d":{"p":"permonst"},"ctype":"struct permonst *","bit":false,"const":false},{"name":"mx","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"my","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"mappearance","d":{"t":"u32"},"ctype":"unsigned int","bit":false,"const":false},{"name":"m_ap_type","d":{"t":"u8"},"ctype":"uchar","bit":false,"const":false},{"name":"minvis","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false},{"name":"wormno","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false}]},"permonst":{"ctype":"struct permonst","fields":[{"name":"mflags2","d":{"t":"u64"},"ctype":"unsigned long","bit":false,"const":false}]},"you":{"ctype":"struct you","fields":[{"name":"ux","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"uy","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"uz","d":{"s":"d_level"},"ctype":"d_level","bit":false,"const":false},{"name":"utrap","d":{"t":"u32"},"ctype":"unsigned int","bit":false,"const":false},{"name":"utraptype","d":{"t":"u32"},"ctype":"unsigned int","bit":false,"const":false},{"name":"uprops","d":{"a":[69],"e":{"s":"prop"}},"ctype":"struct prop[69]","bit":false,"const":false},{"name":"nv_range","d":{"t":"i32"},"ctype":"int","bit":false,"const":false},{"name":"xray_range","d":{"t":"i32"},"ctype":"int","bit":false,"const":false},{"name":"uswallow","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false},{"name":"uinwater","d":{"t":"u32"},"ctype":"unsigned int","bit":true,"const":false}]},"d_level":{"ctype":"struct d_level","fields":[{"name":"dnum","d":{"t":"i16"},"ctype":"xint16","bit":false,"const":false},{"name":"dlevel","d":{"t":"i16"},"ctype":"xint16","bit":false,"const":false}]},"prop":{"ctype":"struct prop","fields":[{"name":"extrinsic","d":{"t":"i64"},"ctype":"long","bit":false,"const":false},{"name":"blocked","d":{"t":"i64"},"ctype":"long","bit":false,"const":false},{"name":"intrinsic","d":{"t":"i64"},"ctype":"long","bit":false,"const":false}]},"instance_globals_saved_r":{"ctype":"struct instance_globals_saved_r","fields":[{"name":"rooms","d":{"a":[82],"e":{"s":"mkroom"}},"ctype":"struct mkroom[82]","bit":false,"const":false}]},"mkroom":{"ctype":"struct mkroom","fields":[{"name":"lx","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"hx","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"ly","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"hy","d":{"t":"i16"},"ctype":"coordxy","bit":false,"const":false},{"name":"rlit","d":{"t":"i8"},"ctype":"schar","bit":false,"const":false}]},"sinfo":{"ctype":"struct sinfo","fields":[{"name":"panicking","d":{"t":"i32"},"ctype":"int","bit":false,"const":false},{"name":"in_getlev","d":{"t":"i32"},"ctype":"int","bit":false,"const":false}]},"instance_globals_v":{"ctype":"struct instance_globals_v","fields":[{"name":"viz_array","d":{"q":{"q":{"t":"u8"}}},"ctype":"seenV **","bit":false,"const":false},{"name":"viz_rmin","d":{"q":{"t":"i16"}},"ctype":"coordxy *","bit":false,"const":false},{"name":"viz_rmax","d":{"q":{"t":"i16"}},"ctype":"coordxy *","bit":false,"const":false},{"name":"vision_full_recalc","d":{"t":"i8"},"ctype":"boolean","bit":false,"const":false}]},"instance_globals_saved_c":{"ctype":"struct instance_globals_saved_c","fields":[{"name":"context","d":{"s":"context_info"},"ctype":"struct context_info","bit":false,"const":false}]},"context_info":{"ctype":"struct context_info","fields":[{"name":"warntype","d":{"s":"warntype_info"},"ctype":"struct warntype_info","bit":false,"const":false}]},"warntype_info":{"ctype":"struct warntype_info","fields":[{"name":"obj","d":{"t":"u64"},"ctype":"unsigned long","bit":false,"const":false},{"name":"polyd","d":{"t":"u64"},"ctype":"unsigned long","bit":false,"const":false},{"name":"species","d":{"p":"permonst"},"ctype":"struct permonst *","bit":false,"const":false}]},"instance_globals_s":{"ctype":"struct instance_globals_s","fields":[{"name":"seethru","d":{"t":"i32"},"ctype":"int","bit":false,"const":false}]},"instance_globals_saved_d":{"ctype":"struct instance_globals_saved_d","fields":[{"name":"dungeon_topology","d":{"s":"dgn_topology"},"ctype":"struct dgn_topology","bit":false,"const":false}]},"dgn_topology":{"ctype":"struct dgn_topology","fields":[{"name":"d_rogue_level","d":{"s":"d_level"},"ctype":"d_level","bit":false,"const":false},{"name":"d_water_level","d":{"s":"d_level"},"ctype":"d_level","bit":false,"const":false},{"name":"d_air_level","d":{"s":"d_level"},"ctype":"d_level","bit":false,"const":false}]},"instance_globals_i":{"ctype":"struct instance_globals_i","fields":[{"name":"in_mklev","d":{"t":"i8"},"ctype":"boolean","bit":false,"const":false}]},"instance_flags":{"ctype":"struct instance_flags","fields":[{"name":"vision_inited","d":{"t":"i8"},"ctype":"boolean","bit":false,"const":false}]},"flag":{"ctype":"struct flag","fields":[{"name":"debug","d":{"t":"i8"},"ctype":"boolean","bit":false,"const":false}]},"instance_globals_saved_l":{"ctype":"struct instance_globals_saved_l","fields":[{"name":"level","d":{"s":"dlevel_t"},"ctype":"dlevel_t","bit":false,"const":false}]}};
const globals=[{"name":"flags","d":{"s":"flag"}},{"name":"iflags","d":{"s":"instance_flags"}},{"name":"u","d":{"s":"you"}},{"name":"gi","d":{"s":"instance_globals_i"}},{"name":"gs","d":{"s":"instance_globals_s"}},{"name":"gv","d":{"s":"instance_globals_v"}},{"name":"svc","d":{"s":"instance_globals_saved_c"}},{"name":"svd","d":{"s":"instance_globals_saved_d"}},{"name":"svl","d":{"s":"instance_globals_saved_l"}},{"name":"svr","d":{"s":"instance_globals_saved_r"}},{"name":"program_state","d":{"s":"sinfo"}},{"name":"seenv_matrix","d":{"a":[3,3],"e":{"t":"u8"}}}];
const privateStorage=[{"name":"could_see","d":{"a":[2,21,80],"e":{"t":"u8"}},"ctype":"seenV[2][21][80]"},{"name":"cs_rows0","d":{"a":[21],"e":{"q":{"t":"u8"}}},"ctype":"seenV *[21]"},{"name":"cs_rows1","d":{"a":[21],"e":{"q":{"t":"u8"}}},"ctype":"seenV *[21]"},{"name":"cs_rmin0","d":{"a":[21],"e":{"t":"i16"}},"ctype":"coordxy[21]"},{"name":"cs_rmax0","d":{"a":[21],"e":{"t":"i16"}},"ctype":"coordxy[21]"},{"name":"cs_rmin1","d":{"a":[21],"e":{"t":"i16"}},"ctype":"coordxy[21]"},{"name":"cs_rmax1","d":{"a":[21],"e":{"t":"i16"}},"ctype":"coordxy[21]"},{"name":"viz_clear","d":{"a":[21,80],"e":{"t":"i8"}},"ctype":"char[21][80]"},{"name":"viz_clear_rows","d":{"a":[21],"e":{"q":{"t":"i8"}}},"ctype":"char *[21]"},{"name":"left_ptrs","d":{"a":[21,80],"e":{"t":"i16"}},"ctype":"coordxy[21][80]"},{"name":"right_ptrs","d":{"a":[21,80],"e":{"t":"i16"}},"ctype":"coordxy[21][80]"},{"name":"start_row","d":{"t":"i32"},"ctype":"int"},{"name":"start_col","d":{"t":"i32"},"ctype":"int"},{"name":"step","d":{"t":"i32"},"ctype":"int"},{"name":"cs_rows","d":{"q":{"q":{"t":"u8"}}},"ctype":"seenV **"},{"name":"cs_left","d":{"q":{"t":"i16"}},"ctype":"coordxy *"},{"name":"cs_right","d":{"q":{"t":"i16"}},"ctype":"coordxy *"},{"name":"vis_func","d":{"f":true},"ctype":"void (*)(coordxy, coordxy, genericptr_t)"},{"name":"varg","d":{"p":""},"ctype":"genericptr_t"},{"name":"colbump","d":{"a":[81],"e":{"t":"i16"}},"ctype":"coordxy [81]"}];
import * as core from '../../ported/vision.js';
import {withCEnvironment} from '../../c-runtime/context.js';
// Only compiler-owned descriptor identities are memoized. Unknown descriptors
// retain JSON.stringify behavior, including external mutable descriptor inputs.
const descriptorKeys=new WeakMap();
function censusDescriptor(d){
    if(!d||typeof d!=='object'||descriptorKeys.has(d))return;
    descriptorKeys.set(d,JSON.stringify(d));
    for(const key of ['e','q'])if(d[key])censusDescriptor(d[key]);
}
for(const row of Object.values(schemas))for(const field of row.fields)censusDescriptor(field.d);
for(const row of [...globals,...privateStorage])censusDescriptor(row.d);
const descriptorKey=d=>descriptorKeys.has(d)?descriptorKeys.get(d):JSON.stringify(d);
// Derived children of compiler-owned descriptors share their immutable metadata
// contract, including when exposed through target.descriptor. Unknown parents
// remain dynamic; structural equality alone never establishes ownership.
function ownedChildDescriptor(parent,child){
    if(descriptorKeys.has(parent))censusDescriptor(child);
    return child;
}

const instances=new WeakMap();
export function createVisionEnvironment(services,layout){
    for(const[k,v]of Object.entries({pointerSize:8,longSize:8,intSize:4,COLNO:80,ROWNO:21,MAX_RADIUS:15,charSigned:1,seenVSize:1,coordxySize:2,config_MACRO_CPATH:1,config_EXTEND_SPINE:0,config_DEBUG:1}))if(layout[k]!==v)throw Error('Review changed VISION ABI/config '+k);
    const nativeState=nativeStateFor(services.moduleKey),originalServices=services,wrappers=new Map();
    services=new Proxy(originalServices,{get(target,key){const value=Reflect.get(target,key);if(typeof value!=='function'||value.nativeState===nativeState)return value;if(['heap','global','storage','read','write','address','stackAlloc','stackSave','stackRestore'].includes(key))return value;const old=wrappers.get(key);if(old?.value===value)return old.call;const call=(...args)=>nativeState.boundary(value,...args);if('address' in value)Object.defineProperty(call,'address',{get:()=>value.address});wrappers.set(key,{value,call});return call;}});
    const addr=v=>Number(v?.address??v??0),raw=v=>CAdapter.unsignedPointer(v);
    let dataView;
    const memory=()=>{if(nativeState.nativeArena)return nativeState.nativeArena.view;if('dataView' in services)return services.dataView();const buffer=services.heap().buffer;if(dataView?.buffer!==buffer)dataView=new DataView(buffer);return dataView;},cache=new Map(),names=Object.keys(schemas);
    const {width,decode,read,write,array}=CAdapter.createDescriptorMemory({services,layout,addr,raw,memory,cache,view:(name,value)=>view(name,value),pointerArrays:true,rows:false,coerceRecordSize:false,directIntegerReads:true,pointerRead:nativeState.nativeArena?(at=>nativeState.nativeArena.pointer(at)):undefined,pointerWrite:nativeState.nativeArena?((at,v)=>nativeState.nativeArena.storePointer(at,typeof v==='string'||(typeof v==='number'&&(!Number.isSafeInteger(v)||v<0))?raw(v):v)):undefined,beforeRead:nativeState.nativeArena?undefined:(d,at)=>{if(nativeState.dirty.size&&!privateRange(at,width(d)))nativeState.flush();},beforeWrite:nativeState.nativeArena?undefined:(d,at)=>{if(!privateRange(at,width(d))){if(nativeState.dirty.size)nativeState.flush();nativeState.invalidate();}},voidPointer:'bigint',arrays:{profile:'identity',types:new WeakMap(),keyOf:d=>descriptorKey(d),childOf:d=>d.a.length===1?d.e:ownedChildDescriptor(d,{a:d.a.slice(1),e:d.e})}});




    // These original VISION workspaces cannot alias canonical game records.
    // Mutating a visibility byte must not invalidate unrelated hero/map fields.
    const regions=privateStorage.map((row,i)=>{const begin=addr(services.storage(i));return [begin,begin+width(row.d)];}).concat(['circle_data','circle_start'].map((name,i)=>{const begin=addr(services.storage(20+i));return [begin,begin+core[name].length*2];})).sort((a,b)=>a[0]-b[0]);
    let lastRegion;
    function privateRange(at,bytes){
        if(lastRegion&&at>=lastRegion[0]&&at+bytes<=lastRegion[1])return true;
        let lo=0,hi=regions.length;while(lo<hi){const mid=(lo+hi)>>>1;if(regions[mid][0]<=at)lo=mid+1;else hi=mid;}
        const row=regions[lo-1];if(row&&at>=row[0]&&at+bytes<=row[1]){lastRegion=row;return true;}return false;
    }
    const workspace=services.nativeGlobalBindings===true?createNativeVisibilityState({environment:services.moduleKey,owner:nativeState,layout,storage:services.storage,privateStorage,circleLengths:{circle_data:core.circle_data.length,circle_start:core.circle_start.length},read,write}):undefined;
    const recordView=createNativeDescriptorViews({owner:nativeState,schemas,stableInline:Boolean(nativeState.nativeArena&&services.nativeGlobalBindings===true),records:{...measuredRecords.records,...hackAbi.records},memory,addr,raw,read,write,decode,decorate:(kind,result)=>applyRecordAliases(kind,result,'vision',true)});
    const view=(name,value)=>{const result=recordView(name,value);return workspace&&name==='instance_globals_v'?workspace.wrapGlobals(result):result;};
    view.kindOf=value=>recordView.kindOf(workspace?workspace.original(value):value);
    const env=Object.assign(Object.create(services),layout,{sizes:Object.fromEntries(names.map(n=>[n,layout[n+'Size']])),view,nativeState,
        boolean:v=>Number(v)<<24>>24,samePointer:(a,b)=>addr(a)===addr(b),reference:(get,set)=>({get value(){return get();},set value(v){set(v);}}),
        element:(a,i)=>({address:addr(a)+i*width(a.descriptor.e),descriptor:a.descriptor.e,get value(){return a[i];},set value(v){a[i]=v;}}),
        advance:(v,n)=>{
            const records=nativeState.nativeRecords;
            // Shared map cells exist before any VISION-specific descriptor is installed.
            if(records?.kindOf(v)==='rm')return records.advance(v,n);
            return Crt.advanceDescriptor(view,addr,layout,array,width,read,write,v,n);
        },

    });
    for(const [name,sch]of Object.entries(schemas))for(const f of sch.fields)if(!f.bit&&width(f.d)!==layout['width_'+name+'_'+f.name])throw Error('Review changed RESTORE field width: '+name+'.'+f.name);

    // Arrays carry their actual descriptor, including primitive multidimensional strides.
    env.arrayAddress=(o,...ix)=>{let d=o.descriptor,at=o.address;for(const i of ix){const child=d.a.length===1?d.e:{a:d.a.slice(1),e:d.e};at+=i*width(child);d=child;}return at;};
    let seenv;const globalRead=(d,p)=>workspace&&d===globals[11].d?(seenv??=workspace.seenv(p)):read(d,p);
    CAdapter.installDescriptorGlobals(globals,env,services,globalRead,write,addr,Boolean(nativeState.nativeArena&&services.nativeGlobalBindings===true),nativeState.nativeArena);


    privateStorage.forEach((g,i)=>Object.defineProperty(env,g.name,workspace?.descriptors[g.name]??{get:()=>read(g.d,addr(services.storage(i))),set:v=>write(g.d,addr(services.storage(i)),v)}));
    for(const[name,index]of [['circle_data',20],['circle_start',21]])env[name]=workspace?.arrays.get(name)??array({a:[core[name].length],e:{t:'i16'}},addr(services.storage(index)));
    env.workspaceSize=name=>width(privateStorage.find(x=>x.name===name).d);
    Object.defineProperties(env,{
      wizard:{get:()=>env.flags.debug},levl:{get:()=>nativeState.spatial?.cells??env.svl.level.locations},Underwater:{get:()=>env.u.uinwater},
    });
    const prop=n=>env.u.uprops[n];for(const[key,name]of [['Blind','BLINDED'],['See_invisible','SEE_INVIS'],['Detect_monsters','DETECT_MONSTERS']])Object.defineProperty(env,key,{get(){const p=prop(layout[name]);return key==='Blind'?(p.intrinsic||p.extrinsic)&&!p.blocked:p.intrinsic||p.extrinsic;}});
    env.IS_OBSTRUCTED=t=>t<layout.POOL;env.IS_DOOR=t=>t===layout.DOOR;env.IS_WALL=t=>t&&t<=layout.DBWALL;env.IS_WATERWALL=t=>t===layout.WATER;
    env.m_at=nativeState.spatial?.grid.monsterAt??((x,y)=>env.svl.level.monsters[x][y]);
    env.is_lightblocker_mappear=m=>{const type=m.m_ap_type&layout.M_AP_TYPMASK;return type===layout.M_AP_OBJECT&&m.mappearance===layout.BOULDER||type===layout.M_AP_FURNITURE&&(m.mappearance===layout.S_hcdoor||m.mappearance===layout.S_vcdoor||m.mappearance<layout.S_ndoor||m.mappearance===layout.S_tree);};
    env.MATCH_WARN_OF_MON=m=>{const p=prop(layout.WARN_OF_MON),w=env.svc.context.warntype;return (p.intrinsic||p.extrinsic)&&((w.obj&m.data.mflags2)!==0n||(w.polyd&m.data.mflags2)!==0n||w.species&&addr(w.species)===addr(m.data));};
    for(const[name,field]of [['Is_waterlevel','d_water_level'],['Is_airlevel','d_air_level'],['Is_rogue_level','d_rogue_level']])env[name]=l=>{const z=env.svd.dungeon_topology[field];return (z.dlevel||z.dnum)&&services.on_level(l,z);};
    env.mdistu=m=>services.dist2(m.mx,m.my,env.u.ux,env.u.uy);
    env.cansee=(x,y)=>!!(env.gv.viz_array[y][x]&layout.IN_SIGHT);env.couldsee=(x,y)=>!!(env.gv.viz_array[y][x]&layout.COULD_SEE);
    env.circle_ptr=n=>env.advance(env.circle_data,env.circle_start[n]);
    env.sign=z=>z<0?-1:z?1:0;env.v_abs=z=>z<0?-z:z;env.good_row=z=>z>=0&&z<layout.ROWNO;env.is_clear=(row,col)=>env.viz_clear_rows[row][col];
    env.min=(a,b)=>a<b?a:b;env.max=(a,b)=>a>b?a:b;
    env.pointerBox=(p,d)=>({address:addr(p),get value(){return read(d,addr(p));},set value(v){write(d,addr(p),v);}});
    env.rowPointers=p=>addr(p)?array({a:[0],e:{q:{t:'u8'}}},addr(p)):0;env.coordArray=p=>addr(p)?array({a:[0],e:{t:'i16'}},addr(p)):0;
    env.invoke=(cb,x,y,arg)=>services.invoke(cb,x,y,arg);
    env.nativeVisionRow=(table,index,value)=>{if(!workspace?.setRow(table,index,value))table[index]=value;};
    if(workspace){
        const oldAdvance=env.advance,oldElement=env.element,oldRows=env.rowPointers,oldCoords=env.coordArray;
        env.advance=(value,n)=>workspace.advance(value,n)??oldAdvance(value,n);
        env.element=(value,n)=>workspace.element(value,n)??oldElement(value,n);
        env.rowPointers=value=>workspace.rows(value)??oldRows(value);
        env.coordArray=value=>workspace.coords(value)??oldCoords(value);
        env.memset=(value,byte,n)=>workspace.fill(value,byte,n)??services.memset(value,byte,n);
        env.cansee=(x,y)=>!!(workspace.read(y,x)&layout.IN_SIGHT);
        env.couldsee=(x,y)=>!!(workspace.read(y,x)&layout.COULD_SEE);
    }
    if(nativeState.nativeArena&&services.nativeGlobalBindings===true)env.assert=(ok,expression,fn,line)=>{if(!ok)return services.assert(ok,expression,fn,line);};
    env.nativeVisibilityState=workspace;
    env.levelGrid=nativeState.spatial?.grid;
    env.nativeVision=createNativeVision(env);
    return env;
}
export function initializeVision(services,layout){const env=environment(services,layout);for(const name of ['circle_data','circle_start'])for(let i=0;i<core[name].length;i++)env[name][i]=core[name][i];return env;}
function environment(services,layout){const key=services.moduleKey;if(!key)throw Error('VISION requires actual Module identity');let env=instances.get(key);if(!env){env=createVisionEnvironment(services,layout);instances.set(key,env);}return env;}
export function callVision(services,layout,name,...args){const env=environment(services,layout);if(name==='environment')return env;
    const p={"get_viz_clear": ["int", "int"], "vision_init": [], "does_block": ["int", "int", "struct rm *"], "vision_reset": [], "get_unused_cs": ["seenV ***", "coordxy **", "coordxy **"], "rogue_vision": ["seenV **", "coordxy *", "coordxy *"], "vision_recalc": ["int"], "block_point": ["int", "int"], "unblock_point": ["int", "int"], "recalc_block_point": ["coordxy", "coordxy"], "dig_point": ["int", "int"], "fill_point": ["int", "int"], "clear_path": ["int", "int", "int", "int"], "view_init": [], "right_side": ["int", "int", "int", "const coordxy *"], "left_side": ["int", "int", "int", "const coordxy *"], "view_from": ["coordxy", "coordxy", "seenV **", "coordxy *", "coordxy *", "int", "void (*)(coordxy, coordxy, genericptr_t)", "genericptr_t"], "do_clear_area": ["coordxy", "coordxy", "int", "void (*)(coordxy, coordxy, genericptr_t)", "genericptr_t"], "howmonseen": ["struct monst *"]};
    args=args.map((v,i)=>{const t=p[name][i];if(t==='struct rm *')return env.view('rm',v);if(t==='struct monst *')return env.view('monst',v);if(t==='seenV ***')return env.pointerBox(v,{q:{q:{t:'u8'}}});if(t==='coordxy **')return env.pointerBox(v,{q:{t:'i16'}});if(t==='coordxy')return Number(v)<<16>>16;if(t==='seenV **')return env.rowPointers(v);if(t==='coordxy *'||t==='const coordxy *')return env.coordArray(v);return v;});
    const owner=env.nativeState,sp=owner.depth?undefined:services.stackSave();owner.enter();try{return env.nativeVision[name](...args);}finally{try{owner.leave();}finally{if(sp!==undefined)services.stackRestore(sp);}}
}
