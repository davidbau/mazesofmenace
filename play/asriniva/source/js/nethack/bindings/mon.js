import { MON_OFF_MAP_BITS } from '../../ported/monster-terrain.js';
import {createNativeMonState} from '../native/mon-state.js';
import {createNativeByteValues} from '../native/byte-values.js';
import {createNativeLocalReference,isNativeLocalReference} from '../native/local-reference.js';
import * as CAdapter from '../../c-runtime/adapter-factories.js';
// MON compiler-layout/header expansion and native ABI transport. Source policy remains mon.js.
import * as mon from '../../ported/mon.js';
import {nativeStateFor} from '../native/state-bridge.js';
import {createNativeMonsterLifecycle} from '../native/monster-lifecycle.js';
import measuredRecords from '../records.json' with {type:'json'};
const environments=new WeakMap();
const schema={"mon": ["struct monst", {"cham": "Int16", "data": "ptr:pm", "m_ap_type": "Uint8", "m_id": "Uint32", "m_lev": "Uint8", "malign": "Int8", "mappearance": "Uint32", "meating": "Int32", "mextra": "ptr:mextra", "mhp": "Int32", "mhpmax": "Int32", "mintrinsics": "Uint16", "minvent": "ptr:obj", "misc_worn_check": "BigInt64", "mlstmv": "BigInt64", "mnum": "Int16", "movement": "Int16", "mspec_used": "Int32", "mstate": "BigInt64", "mstrategy": "BigUint64", "mtame": "Int8", "mtrapseen": "BigInt64", "mux": "Int16", "muy": "Int16", "mw": "ptr:obj", "mx": "Int16", "my": "Int16", "nmon": "ptr:mon", "weapon_check": "Int16"}], "you": ["struct you", {"acurr": "nested:attribs", "mh": "Int32", "mhmax": "Int32", "ualign": "nested:align", "ublessed": "Int32", "uconduct": "nested:conduct", "uevent": "nested:u_event", "ugallop": "BigInt64", "ugangr": "Int32", "uhp": "Int32", "uhpmax": "Int32", "ulevel": "Int32", "umonnum": "Int32", "umonster": "Int32", "uprops": "array:prop:69", "uroleplay": "nested:roleplay", "ushops": "array:Int8:5", "usteed": "ptr:mon", "ustuck": "ptr:mon", "uswldtim": "Uint32", "utotype": "Uint8", "utrap": "Uint32", "ux": "Int16", "uy": "Int16", "uz": "nested:level"}], "prop": ["struct prop", {"blocked": "BigInt64", "extrinsic": "BigInt64", "intrinsic": "BigInt64"}], "obj": ["struct obj", {"age": "BigInt64", "cobj": "ptr:obj", "corpsenm": "Int32", "nexthere": "ptr:obj", "nobj": "ptr:obj", "o_id": "Uint32", "oartifact": "Int8", "ocarry": "ptr:mon", "oclass": "Int8", "otyp": "Int16", "owt": "Uint32", "ox": "Int16", "oy": "Int16", "quan": "BigInt64", "spe": "Int8", "where": "Int8"}], "iflags": ["struct instance_flags", {"debug_fuzzer": "Int8", "getpos_coords": "Int32", "last_msg": "Int32", "mon_polycontrol": "Int8", "mon_telecontrol": "Int8", "purge_monsters": "Int32", "returning_missile": "ptr:raw", "sad_feeling": "Int8", "sanity_check": "Int8"}], "strings": ["struct c_common_strings", {"c_Something": "ptr:raw", "c_thats_enough_tries": "ptr:raw"}], "conduct": ["struct u_conduct", {"killer": "BigInt64"}], "flags": ["struct flag", {"debug": "Int8", "female": "Int8", "sparkle": "Int8", "verbose": "Int8"}], "topology": ["struct dgn_topology", {"d_air_level": "nested:level", "d_astral_level": "nested:level", "d_earth_level": "nested:level", "d_knox_level": "nested:level", "d_rogue_level": "nested:level", "d_sokoban_dnum": "Int16", "d_stronghold_level": "nested:level", "d_water_level": "nested:level"}], "gv": ["struct instance_globals_v", {"vamp_rise_msg": "Int8", "vision_full_recalc": "Int8", "viz_array": "ptr:ptr:Uint8"}], "svm": ["struct instance_globals_saved_m", {"moves": "BigInt64", "mvitals": "array:vital:383"}], "role": ["struct Role", {"guardnum": "Int16", "mnum": "Int16"}], "cls": ["struct objclass", {"oc_color": "Uint8", "oc_descr_idx": "Int16", "oc_subtyp": "Int8", "oc_weight": "Uint32"}], "pm": ["struct permonst", {"cwt": "Uint32", "difficulty": "Uint8", "geno": "Uint16", "maligntyp": "Int8", "mattk": "array:attack:6", "mflags1": "BigUint64", "mflags2": "BigUint64", "mflags3": "Uint16", "mlet": "Int8", "mlevel": "Int8", "mmove": "Int8", "mresists": "Uint8", "msize": "Uint8", "msound": "Uint8", "pmidx": "Int32", "pmnames": "array:ptr:raw:3"}], "vital": ["struct mvitals", {"died": "Uint8", "mvflags": "Uint8"}], "gp": ["struct instance_globals_p", {}], "gm": ["struct instance_globals_m", {"migrating_mons": "ptr:mon", "migrating_objs": "ptr:obj", "mswallower": "ptr:mon", "multi": "BigInt64"}], "attribs": ["struct attribs", {}], "level": ["struct d_level", {"dlevel": "Int16", "dnum": "Int16"}], "rm": ["struct rm", {"glyph": "Int32", "typ": "Int8"}], "svl": ["struct instance_globals_saved_l", {"level": "nested:dlevel"}], "descr": ["struct objdescr", {}], "skill": ["struct skills", {}], "roleplay": ["struct u_roleplay", {"deaf": "Int8"}], "gn": ["struct instance_globals_n", {"notonhead": "Int8"}], "gender": ["struct Gender", {"he": "ptr:raw", "him": "ptr:raw", "his": "ptr:raw"}], "stair": ["struct stairway", {"sx": "Int16", "sy": "Int16"}], "align": ["struct align", {"abuse": "Uint32", "record": "Int32", "type": "Int8"}], "context": ["struct context_info", {"achieveo": "nested:achievement_tracking", "bypasses": "Int8", "forcefight": "Int8", "lifelist": "nested:lifelists", "mon_moving": "Int8", "mv": "Int8", "polearm": "nested:polearm_info", "startingpet_mid": "Uint32", "startingpet_typ": "Int32"}], "gy": ["struct instance_globals_y", {"youmonst": "nested:mon"}], "gu": ["struct instance_globals_u", {"urace": "nested:race", "urole": "nested:role"}], "svd": ["struct instance_globals_saved_d", {"dungeon_topology": "nested:topology"}], "cg": ["struct const_globals", {"zeromonst": "nested:mon"}], "have": ["struct u_have", {}], "disp": ["struct display_hints", {"botl": "Int8"}], "race": ["struct Race", {"mnum": "Int16", "selfmask": "Int16"}], "gi": ["struct instance_globals_i", {"in_mklev": "Int8", "invent": "ptr:obj"}], "attack": ["struct attack", {"aatyp": "Uint8", "adtyp": "Uint8", "damd": "Uint8", "damn": "Uint8"}], "coord": ["struct nhcoord", {"x": "Int16", "y": "Int16"}], "killer": ["struct kinfo", {"name": "array:Int8:256"}], "mextra": ["struct mextra", {"ebones": "ptr:ebones", "edog": "ptr:edog", "egd": "ptr:egd", "emin": "ptr:emin", "epri": "ptr:epri", "eshk": "ptr:eshk", "mcorpsenm": "Int32", "mgivenname": "ptr:raw"}], "edog": ["struct edog", {"droptime": "BigInt64", "whistletime": "BigInt64"}], "eshk": ["struct eshk", {"shoptype": "Int32"}], "epri": ["struct epri", {}], "emin": ["struct emin", {}], "egd": ["struct egd", {}], "ebones": ["struct ebones", {}], "levelflags": ["struct levelflags", {}], "mfp": ["struct mfndposdata", {"cnt": "Int32", "info": "array:BigInt64:9", "poss": "array:coord:9"}], "trap": ["struct trap", {"launch": "nested:coord"}], "engr": ["struct engr", {}], "classsym": ["struct class_sym", {"sym": "Int8"}], "shclass": ["struct shclass", {"name": "ptr:raw"}], "sinfo": ["struct sinfo", {"done_hup": "Int32"}], "gb": ["struct instance_globals_b", {"bhitpos": "nested:coord"}], "svq": ["struct instance_globals_saved_q", {"quest_status": "nested:q_score"}], "q_score": ["struct q_score", {"leader_m_id": "Uint32"}], "lifelists": ["struct lifelists", {"total_photographed": "BigInt64", "total_seen_upclose": "BigInt64"}], "gz": ["struct instance_globals_z", {"zombify": "Int8"}], "svk": ["struct instance_globals_saved_k", {"killer": "nested:killer"}], "gt": ["struct instance_globals_t", {"thrownobj": "ptr:obj"}], "ga": ["struct instance_globals_a", {"animal_list": "ptr:Int16", "animal_list_count": "Int32"}], "gs": ["struct instance_globals_s", {"somebody_can_move": "Int8", "stealmid": "Uint32", "stoned": "Int8"}], "achievement_tracking": ["struct achievement_tracking", {"mines_prize_oid": "Uint32", "soko_prize_oid": "Uint32"}], "polearm_info": ["struct polearm_info", {"hitmon": "ptr:mon"}], "gl": ["struct instance_globals_l", {"last_hider": "Uint32"}], "gd": ["struct instance_globals_d", {"disintegested": "Int8"}], "u_event": ["struct u_event", {}], "svc": ["struct instance_globals_saved_c", {"context": "nested:context"}], "region": ["NhRegion", {"glyph": "Int32"}], "dlevel": ["__typeof__(svl.level)", {"buriedobjlist": "ptr:obj", "flags": "nested:levelflags", "locations": "array:rm:80,21", "monlist": "ptr:mon", "monsters": "array:ptr:mon:80,21", "objects": "array:ptr:obj:80,21", "objlist": "ptr:obj"}]},bits={"mon": ["female", "invis_blkd", "isgd", "isminion", "ispriest", "isshk", "iswiz", "mblinded", "mcan", "mcanmove", "mcansee", "mcloned", "mconf", "meverseen", "mflee", "mfleetim", "mfrozen", "mgenmklev", "minvis", "mleashed", "mpeaceful", "mrevived", "msleeping", "mspeed", "mstun", "mtrapped", "mundetected", "perminvis", "wormno"], "you": ["mfemale", "uinvulnerable", "uinwater", "uswallow", "uundetected"], "prop": [], "obj": ["blessed", "cursed", "lamplit", "obroken", "oerodeproof", "otrapped"], "iflags": [], "strings": [], "conduct": [], "flags": [], "topology": [], "gv": [], "svm": [], "role": [], "cls": ["oc_big", "oc_material"], "pm": [], "vital": ["photographed", "seen_close"], "gp": [], "gm": [], "attribs": [], "level": [], "rm": ["flags"], "svl": [], "descr": [], "skill": [], "roleplay": [], "gn": [], "gender": [], "stair": [], "align": [], "context": [], "gy": [], "gu": [], "svd": [], "cg": [], "have": [], "disp": [], "race": [], "gi": [], "attack": [], "coord": [], "killer": [], "mextra": [], "edog": ["killed_by_u"], "eshk": [], "epri": [], "emin": [], "egd": [], "ebones": [], "levelflags": ["arboreal", "deathdrops", "graveyard", "has_temple"], "mfp": [], "trap": ["ttyp"], "engr": [], "classsym": [], "shclass": [], "sinfo": [], "gb": [], "svq": [], "q_score": ["killed_leader", "leader_is_dead"], "lifelists": [], "gz": [], "svk": [], "gt": [], "ga": [], "gs": [], "achievement_tracking": [], "polearm_info": [], "gl": [], "gd": [], "u_event": ["qcompleted"], "svc": [], "region": [], "dlevel": []};
export function createMonEnvironment(services,layout,state={itermonarr:0,itermonsiz:0,statics:new Map()}){
 if(services.nativeEnvironment)return createNativeMonState(services,layout,state);
 const nativeState=nativeStateFor(services.moduleKey),originalServices=services,wrappers=new Map();
 services=new Proxy(originalServices,{get(target,key){const value=Reflect.get(target,key);if(typeof value!=='function'||value.nativeState===nativeState)return value;if(['heap','signedHeap','global','bit','setBit','equipment','stackAlloc','stackSave','stackRestore'].includes(key))return value;const old=wrappers.get(key);if(old?.value===value)return old.call;const call=(...args)=>nativeState.boundary(value,...args);if('address' in value)Object.defineProperty(call,'address',{get:()=>value.address});wrappers.set(key,{value,call});return call;}});

 const address=v=>Number(v?.address??v??0),raw=v=>BigInt.asUintN(64,BigInt(typeof v==='string'?services.literal(v):v?.address??v??0)),samePtr=(a,b)=>raw(a)===raw(b);
 const int=v=>typeof v==='bigint'?Number(BigInt.asIntN(32,v)):Number(v)|0,uint=v=>typeof v==='bigint'?Number(BigInt.asUintN(32,v)):Number(v)>>>0,coordxy=v=>typeof v==='bigint'?Number(BigInt.asIntN(16,v)):Number(v)<<16>>16,char=v=>int(v)<<24>>24,uchar=v=>int(v)&255,boolean=char,long=v=>BigInt.asIntN(64,(typeof v==='number'?BigInt(Math.trunc(v)):BigInt(v))),ulong=v=>BigInt.asUintN(64,(typeof v==='number'?BigInt(Math.trunc(v)):BigInt(v)));
 const normalize=(kind,v)=>kind==='BigInt64'?long(v):kind==='BigUint64'?ulong(v):kind==='Int8'?char(v):kind==='Uint8'?uchar(v):kind==='Int16'?coordxy(v):kind==='Uint16'?int(v)&65535:kind==='Uint32'?uint(v):int(v);

 const view=()=>nativeState.nativeArena?.view??CAdapter.currentDataView(services),global=i=>address(services.global(i)),pointer=at=>{if(nativeState.nativeArena)return nativeState.nativeArena.pointer(at);const v=view().getBigUint64(at,true);return v<=9007199254740991n?Number(v):v;};
 for(const[k,n]of Object.entries({pointerSize:8,intSize:4,longSize:8,coordxySize:2,booleanSize:1}))if(layout[k]!==n)throw new Error('Review MON ABI '+k);
 const widths={Int8:1,Uint8:1,Int16:2,Uint16:2,Int32:4,Uint32:4,BigInt64:8,BigUint64:8};
 for(const[type,entry]of Object.entries(schema))for(const[name,kind]of Object.entries(entry[1])){
  const size=layout[type+'_'+name+'_size'];let expected;
  if(widths[kind])expected=widths[kind];
  else if(kind.startsWith('ptr:')||kind==='callback')expected=8;
  else if(kind.startsWith('nested:'))expected=layout[kind.slice(7)+'Size'];
  else if(kind.startsWith('array:')){const split=kind.lastIndexOf(':'),base=kind.slice(6,split),dims=kind.slice(split+1).split(',').map(Number);expected=(base.startsWith('ptr:')?8:widths[base]??layout[base+'Size'])*dims.reduce((a,b)=>a*b,1);}
  if(!Number.isSafeInteger(expected)||size!==expected)throw new Error('Review MON ABI field '+type+'_'+name);
 }
 const indexed=(get,set,at=0,length=0)=>new Proxy({address:at,length},{get(t,k){return /^-?\d+$/.test(String(k))?get(Number(k)):Reflect.get(t,k);},set(t,k,v){if(set&&/^-?\d+$/.test(String(k))){set(Number(k),v);return true;}return Reflect.set(t,k,v);}});
 const arrayViews=new Map();
 function array(at,kind,dims){
  at=address(at);const key=kind+':'+at+':'+dims.join(',');
  if(arrayViews.has(key))return arrayViews.get(key);
  const unit=kind.startsWith('ptr:')?8:widths[kind]??layout[kind+'Size'];
  if(!Number.isSafeInteger(unit)||unit<1||dims.some(n=>!Number.isInteger(n)||n<0))throw new Error('Review MON array ABI '+kind);
  const stride=unit*dims.slice(1).reduce((a,b)=>a*b,1);
  const elements=new Map();
  function element(i){if(elements.has(i))return elements.get(i);const p=at+i*stride,slot={};
   if(dims.length>1)Object.defineProperty(slot,'value',{get:()=>array(p,kind,dims.slice(1))});
   else if(kind.startsWith('ptr:')){const child=kind.slice(4),decode=v=>!v?0:child==='raw'?v:widths[child]||child.startsWith('ptr:')?array(v,child,[0]):record(v,child);Object.defineProperty(slot,'value',nativeState.pointer(p,decode,v=>decode(raw(v)),()=>decode(pointer(p)),v=>view().setBigUint64(p,raw(v),true)));}
   else if(widths[kind])Object.defineProperty(slot,'value',nativeState.scalar(p,kind,v=>normalize(kind,v),()=>view()['get'+kind](p,true),v=>view()['set'+kind](p,v,true)));
   else Object.defineProperty(slot,'value',{get:()=>record(p,kind),set:v=>copyStruct(record(p,kind),v,unit)});
   elements.set(i,slot);return slot;
  }
  const out=indexed(i=>element(i).value,(i,v)=>{element(i).value=v;},at,dims[0]);
  arrayViews.set(key,out);return out;
 }
 const recordViews=new Map();
 nativeState.registerSchemas(new Map(Object.entries(schema).filter(([kind,[type,fields]])=>nativeState.sharedTypes.has(type)&&Object.entries(fields).every(([name,k])=>!widths[k]||layout[kind+'_'+name+'_size']===widths[k])).map(([kind,[type]])=>[type,v=>record(v,kind)])));
 function record(v,type){const at=address(v);if(!at)return 0;const handle=nativeState.nativeArena?nativeState.nativeArena.handle(v):raw(v),key=type+':'+handle;if(recordViews.has(key)){const o=recordViews.get(key);nativeState.enrich(o,schema[type][0],v);return o;}const identity=schema[type][0]+':'+handle,o=(nativeState.nativeArena&&nativeState.nativeRecords&&nativeState.sharedTypes.has(schema[type][0])?nativeState.nativeRecords.record(schema[type][0],handle):nativeState.sharedTypes.has(schema[type][0])?nativeState.records.get(identity):undefined)??{address:handle<=9007199254740991n?at:handle};if(nativeState.sharedTypes.has(schema[type][0]))nativeState.records.set(identity,o);if(!Object.hasOwn(o,'valueOf'))Object.defineProperty(o,'valueOf',{value(){return raw(v);}});for(const[k,kind]of Object.entries(schema[type][1])){if(Object.hasOwn(o,k))continue;const p=at+layout[type+'_'+k];if(kind.startsWith('nested:'))Object.defineProperty(o,k,{get(){return record(p,kind.slice(7));}});else if(kind.startsWith('array:')){const split=kind.lastIndexOf(':'),base=kind.slice(6,split),dims=kind.slice(split+1).split(',').map(Number);Object.defineProperty(o,k,{get(){return array(p,base,dims);}});}else if(kind==='callback')Object.defineProperty(o,k,{get(){return view().getBigUint64(p,true);},set(v){view().setBigUint64(p,raw(v),true);}});else if(kind.startsWith('ptr:')){const child=kind.slice(4),decode=q=>!q?0:child==='raw'?q:widths[child]||child.startsWith('ptr:')?array(address(q),child,[0]):record(q,child);Object.defineProperty(o,k,nativeState.pointer(p,decode,v=>decode(raw(v)),()=>decode(pointer(p)),v=>view().setBigUint64(p,raw(v),true),schema[type][0]==='struct instance_globals_v'?p:undefined));}else{if(layout[type+'_'+k+'_size']!==widths[kind])throw new Error('Review MON field '+type+'_'+k);Object.defineProperty(o,k,nativeState.scalar(p,kind,v=>normalize(kind,v),()=>view()['get'+kind](p,true),v=>view()['set'+kind](p,v,true),schema[type][0]==='struct instance_globals_v'?p:undefined));}}for(const k of bits[type]??[]){if(Object.hasOwn(o,k))continue;const f=measuredRecords.records[schema[type][0].replace(/^struct /,'')].fields[k];if(!f||f.bits===undefined||f.shift+f.bits>8)throw new Error('Review native MON packed field '+type+'.'+k);const p=at+f.offset,mask=(1<<f.bits)-1;Object.defineProperty(o,k,nativeState.field(()=>view().getUint8(p)>>>f.shift&mask,v=>{const byte=view().getUint8(p),packed=mask<<f.shift;view().setUint8(p,(byte&~packed)|((v&mask)<<f.shift));},v=>int(v)&mask));}if(type==='obj')for(const[alias,k]of [['degraded_horn','obroken'],['opoisoned','otrapped']])if(!Object.hasOwn(o,alias))Object.defineProperty(o,alias,{get(){return o[k];},set(v){o[k]=v;}});if(type==='rm')for(const alias of ['wall_info','doormask','ladder','icedpool'])if(!Object.hasOwn(o,alias))Object.defineProperty(o,alias,{get(){return o.flags;},set(v){o.flags=v;}});if(type==='trap')if(!Object.hasOwn(o,'teledest'))Object.defineProperty(o,'teledest',{get(){return o.launch;}});recordViews.set(key,o);nativeState.enrich(o,schema[type][0],v);return o;}
 function copyStruct(out,src,n){nativeState.flush();const heap=services.heap();heap.copyWithin(address(out),address(src),address(src)+Number(n));nativeState.invalidate();return out;}

 const ushort=v=>int(v)&65535;
 const cell=(v,kind,wrap,nativeKind)=>{if(isNativeLocalReference(v,nativeState,nativeKind??({Int8:'i8',Int32:'i32'}[kind]??kind)))return v;const p=address(v);return p?{address:p,get value(){nativeState.flush();const v=view()["get"+kind](p,true);return wrap?wrap(v):v;},set value(v){nativeState.flush();nativeState.invalidate();view()["set"+kind](p,kind.startsWith("Big")?BigInt(v?.address??v??0):Number(v),true);}}:0;};
 const local=(v,kind,wrap)=>{
  if(nativeState.nativeArena&&services.nativeEnvironment&&(wrap||kind==='Int8'||kind==='Int32')){const nativeKind=wrap?'pointer:obj':({Int8:'i8',Int32:'i32'}[kind]??kind),normalize=v=>wrap?wrap(BigInt.asUintN(64,BigInt(v?.address??v??0))):kind==='Int8'?Number(v)<<24>>24:Number(v)|0;
   return createNativeLocalReference({owner:nativeState,kind:nativeKind,width:widths[kind],allocate:services.stackAlloc,get:()=>v,set:()=>{},normalize,read:p=>{const value=view()['get'+kind](p,true);return wrap?wrap(value):value;},write:(p,value)=>view()['set'+kind](p,kind.startsWith('Big')?BigInt(value?.address??value??0):Number(value),true),uninitialized:v===undefined});
  }const p=services.stackAlloc(widths[kind]),out=cell(p,kind,wrap);if(v!==undefined)out.value=v;return out;
 };
 const staticCell=(name,kind)=>{if(!state.statics.has(name)){let value=kind==="BigInt64"?0n:0;state.statics.set(name,{get value(){return value;},set value(v){value=kind==="BigInt64"?long(v):uint(v);}});}return state.statics.get(name);};
 const nativeByteBuffer=nativeState.nativeArena&&services.nativeEnvironment?createNativeByteValues(services.nativeEnvironment):services.stackAlloc;
 const env=Object.assign(Object.create(services),layout,{state,nativeState,nativeByteBuffer,storeCharAt:(p,n,v)=>env.storeChar(env.ptrOffset(p,n),v),int,uint,char,uchar,ushort,boolean,coordxy,long,ulong,samePtr,rawPointer:raw,ptrOffset:(p,n)=>p?.nativeBytes?p.at(Number(n)):address(p)+Number(n),copyStruct,staticCell,record,object:v=>record(v,"obj"),monster:v=>record(v,"mon"),permonst:v=>record(v,"pm"),attack:v=>record(v,"attack"),loadChar:p=>p?.nativeBytes?p.load():view().getInt8(address(p)),storeChar:(p,v)=>{const n=char(v);if(p?.nativeBytes)return p.store(0,n);nativeState.flush();nativeState.invalidate();view().setInt8(address(p),n);return n;},
 objectPointerLocal:v=>local(v,"BigUint64",v=>record(v,"obj")),booleanLocal:v=>local(v,"Int8"),intLocal:v=>local(v,"Int32"),monLink:v=>cell(v,"BigUint64",v=>record(v,"mon"),"pointer:mon"),
 nativeMonsterSnapshot:count=>services.alloc(ulong(ulong(count)*ulong(layout.pointerSize))),freeMonsterSnapshot:value=>services.free(value),
 readAnimalList:i=>{nativeState.flush();return view().getInt16(pointer(global(5)+layout.ga_animal_list)+int(i)*2,true);},
 readVisibility:(y,x)=>{nativeState.flush();return view().getUint8(pointer(pointer(global(16)+layout.gv_viz_array)+y*8)+x);},writeVisibility:(y,x,value)=>{nativeState.flush();nativeState.invalidate();view().setUint8(pointer(pointer(global(16)+layout.gv_viz_array)+y*8)+x,uchar(value));return value;},
 coordLocal:v=>{const o=record(services.stackAlloc(layout.coordSize),"coord");if(v)copyStruct(o,v,layout.coordSize);return o;},levelLocal:v=>{const o=record(services.stackAlloc(layout.levelSize),"level");if(v)copyStruct(o,v,layout.levelSize);return o;},monLocal:v=>{const o=record(services.stackAlloc(layout.monSize),"mon");if(v)copyStruct(o,v,layout.monSize);return o;},shortArrayLocal:n=>array(services.stackAlloc(n*2),"Int16",[n]),
 callLocal:(fn,...args)=>fn(...args),
 invokeMonBool:(fn,m)=>typeof fn==="function"?char(env.callLocal(fn,m)):char(services.invokeMonBool(fn,m)),invokeMonVoid:(fn,m)=>typeof fn==="function"?env.callLocal(fn,m):services.invokeMonVoid(fn,m),invokeMonBoolXY:(fn,m,x,y)=>typeof fn==="function"?char(env.callLocal(fn,m,coordxy(x),coordxy(y))):char(services.invokeMonBoolXY(fn,m,x,y)),
 });
 env.flags=record(global(0),"flags");
 env.iflags=record(global(1),"iflags");
 env.c_common_strings=record(global(2),"strings");
 env.u=record(global(3),"you");
 env.disp=record(global(4),"disp");
 env.ga=record(global(5),"ga");
 env.gb=record(global(6),"gb");
 env.gd=record(global(7),"gd");
 env.gi=record(global(8),"gi");
 env.gl=record(global(9),"gl");
 env.gm=record(global(10),"gm");
 env.gn=record(global(11),"gn");
 env.gp=record(global(12),"gp");
 env.gs=record(global(13),"gs");
 env.gt=record(global(14),"gt");
 env.gu=record(global(15),"gu");
 env.gv=record(global(16),"gv");
 env.gy=record(global(17),"gy");
 env.gz=record(global(18),"gz");
 env.svc=record(global(19),"svc");
 env.svd=record(global(20),"svd");
 env.svk=record(global(21),"svk");
 env.svl=record(global(22),"svl");
 env.svm=record(global(23),"svm");
 env.svq=record(global(24),"svq");
 env.program_state=record(global(25),"sinfo");
 env.cg=record(global(26),"cg");
 env.hands_obj=record(global(27),"obj");
 env.mons=array(global(28),"pm",[0]);
 env.objects=array(global(29),"cls",[0]);
 env.genders=array(global(30),"gender",[0]);
 env.obj_descr=array(global(31),"descr",[0]);
 env.def_monsyms=array(global(32),"classsym",[0]);
 env.shtypes=array(global(33),"shclass",[0]);
 env.c_obj_colors=array(global(34),"ptr:raw",[0]);
 const {u,gy,gu,gm,svm,svl,svd,gv,svc,flags,genders,mons,objects,obj_descr}=env;
 env.levl=svl.level.locations;
 for(const[name,get,set]of [["fmon",()=>svl.level.monlist,v=>{svl.level.monlist=v;}],["fobj",()=>svl.level.objlist,v=>{svl.level.objlist=v;}],["itermonarr",()=>state.itermonarr?array(address(state.itermonarr),"ptr:mon",[state.itermonsiz]):0,v=>{state.itermonarr=raw(v);}],["itermonsiz",()=>state.itermonsiz,v=>{state.itermonsiz=uint(v);}],["fmonAddress",()=>svl.level.address+layout.dlevel_monlist]])Object.defineProperty(env,name,{get,set});
 // W_NONDIGGABLE is an int wall flag, distinct from long equipment masks.
 for(const name of Object.keys(layout).filter(k=>/^W_|^M[12]_/.test(k)).concat(["TIMEOUT","FROMOUTSIDE","INTRINSIC","I_SPECIAL","W_ARTI","W_ART"]))if(layout[name]!==undefined)env[name]=name==='W_NONDIGGABLE'?int(layout[name]):BigInt(layout[name]);
 env.add_to_container=(...args)=>record(services.add_to_container(...args),"obj");
 env.attacktype_fordmg=(...args)=>record(services.attacktype_fordmg(...args),"attack");
 env.bury_an_obj=(...args)=>record(services.bury_an_obj(...args),"obj");
 env.create_gas_cloud=(...args)=>record(services.create_gas_cloud(...args),"region");
 env.dmgtype_fromattack=(...args)=>record(services.dmgtype_fromattack(...args),"attack");
 env.g_at=(...args)=>record(services.g_at(...args),"obj");
 env.get_mleash=(...args)=>record(services.get_mleash(...args),"obj");
 env.grow_up=(...args)=>record(services.grow_up(...args),"pm");
 env.m_carrying=(...args)=>record(services.m_carrying(...args),"obj");
 env.makemon=(...args)=>record(services.makemon(...args),"mon");
 env.mkcorpstat=(...args)=>record(services.mkcorpstat(...args),"obj");
 env.mkgold=(...args)=>record(services.mkgold(...args),"obj");
 env.mkobj=(...args)=>record(services.mkobj(...args),"obj");
 env.mksobj_at=(...args)=>record(services.mksobj_at(...args),"obj");
 env.newmextra=(...args)=>record(services.newmextra(...args),"mextra");
 env.nxtobj=(...args)=>record(services.nxtobj(...args),"obj");
 env.obj_meld=(...args)=>record(services.obj_meld(...args),"obj");
 env.obj_nexto=(...args)=>record(services.obj_nexto(...args),"obj");
 env.oname=(...args)=>record(services.oname(...args),"obj");
 env.sengr_at=(...args)=>record(services.sengr_at(...args),"engr");
 env.sobj_at=(...args)=>record(services.sobj_at(...args),"obj");
 env.split_mon=(...args)=>record(services.split_mon(...args),"mon");
 env.splitobj=(...args)=>record(services.splitobj(...args),"obj");
 env.stairway_find_type_dir=(...args)=>record(services.stairway_find_type_dir(...args),"stair");
 env.t_at=(...args)=>record(services.t_at(...args),"trap");
 env.visible_region_at=(...args)=>record(services.visible_region_at(...args),"region");
 env.which_armor=(...args)=>record(services.which_armor(...args),"obj");

 // HEADER_MACROS
 env.DEADMONSTER=(mon)=>(((mon).mhp < 1));
 env.Dragon_mail_to_pm=(obj)=>(env.mons[env.PM_GRAY_DRAGON + (obj).otyp - env.GRAY_DRAGON_SCALE_MAIL]);
 env.Dragon_scales_to_pm=(obj)=>(env.mons[env.PM_GRAY_DRAGON + (obj).otyp - env.GRAY_DRAGON_SCALES]);
 env.EBONES=(mon)=>(((mon).mextra.ebones));
 env.EDOG=(mon)=>(((mon).mextra.edog));
 env.EGD=(mon)=>(((mon).mextra.egd));
 env.EMIN=(mon)=>(((mon).mextra.emin));
 env.EPRI=(mon)=>(((mon).mextra.epri));
 env.ESHK=(mon)=>(((mon).mextra.eshk));
 env.Has_contents=(o)=>(( (o).cobj !=  0));
 env.IS_DOOR=(typ)=>(((typ) == env.DOOR));
 env.IS_FOUNTAIN=(typ)=>(((typ) == env.FOUNTAIN));
 env.IS_OBSTRUCTED=(typ)=>(((typ) < env.POOL));
 env.IS_TREE=(typ)=>(((typ) == env.TREE || (env.svl.level.flags.arboreal && (typ) == env.STONE)));
 env.IS_WATERWALL=(typ)=>(((typ) == env.WATER));
 env.In_endgame=(x)=>(((x).dnum == env.astral_level.dnum));
 env.Is_astralevel=(x)=>((env.Lcheck(x, env.astral_level)));
 env.Is_dragon_mail=(obj)=>(((obj).otyp >= env.GRAY_DRAGON_SCALE_MAIL && (obj).otyp <= env.YELLOW_DRAGON_SCALE_MAIL));
 env.Is_dragon_scales=(obj)=>(((obj).otyp >= env.GRAY_DRAGON_SCALES && (obj).otyp <= env.YELLOW_DRAGON_SCALES));
 env.Is_rogue_level=(x)=>((env.Lcheck(x, env.rogue_level)));
 env.Is_stronghold=(x)=>((env.Lcheck(x, env.stronghold_level)));
 env.Is_waterlevel=(x)=>((env.Lcheck(x, env.water_level)));
 env.MGIVENNAME=(mon)=>(((mon).mextra.mgivenname));
 env.MON_AT=(x,y)=>((env.svl.level.monsters[x][y] !=  0));
 env.MON_WEP=(mon)=>(((mon).mw));
 env.M_AP_TYPE=(m)=>(((m).m_ap_type & env.M_AP_TYPMASK));
 env.NODIAG=(monnum)=>(((monnum) == env.PM_GRID_BUG));
 env.OBJ_AT=(x,y)=>((env.svl.level.objects[x][y] !=  0));
 env.Race_if=(X)=>((env.gu.urace.mnum == (X)));
 env.Role_if=(X)=>((env.gu.urole.mnum == (X)));
 env.acidic=(ptr)=>((((ptr).mflags1 & env.M1_ACID) != 0n));
 env.always_hostile=(ptr)=>((((ptr).mflags2 & env.M2_HOSTILE) != 0n));
 env.amorphous=(ptr)=>((((ptr).mflags1 & env.M1_AMORPHOUS) != 0n));
 env.bigmonst=(ptr)=>(((ptr).msize >= env.MZ_LARGE));
 env.breathless=(ptr)=>((((ptr).mflags1 & env.M1_BREATHLESS) != 0n));
 env.can_teleport=(ptr)=>((((ptr).mflags1 & env.M1_TPORT) != 0n));
 env.cansee=(x,y)=>(((env.gv.viz_array[y][x] & env.IN_SIGHT) != 0));
 env.canspotmon=(mon)=>((env.canseemon(mon) || env.sensemon(mon)));
 env.cant_drown=(ptr)=>((env.is_swimmer(ptr) || env.amphibious(ptr) || env.breathless(ptr)));
 env.ceiling_hider=(ptr)=>((env.is_hider(ptr) && ((env.is_clinger(ptr) && (ptr).mlet != env.S_MIMIC) || env.is_flyer(ptr))));
 env.completelyburns=(ptr)=>(((ptr) == env.mons[env.PM_PAPER_GOLEM] || (ptr) == env.mons[env.PM_STRAW_GOLEM]));
 env.completelyrots=(ptr)=>(((ptr) == env.mons[env.PM_WOOD_GOLEM] || (ptr) == env.mons[env.PM_LEATHER_GOLEM]));
 env.completelyrusts=(ptr)=>(((ptr) == env.mons[env.PM_IRON_GOLEM]));
 env.couldsee=(x,y)=>(((env.gv.viz_array[y][x] & env.COULD_SEE) != 0));
 env.digests=(ptr)=>((env.dmgtype_fromattack((ptr), env.AD_DGST, env.AT_ENGL) != 0));
 env.emits_light=(ptr)=>((((ptr).mlet == env.S_LIGHT || (ptr) == env.mons[env.PM_FLAMING_SPHERE] || (ptr) == env.mons[env.PM_SHOCKING_SPHERE] || (ptr) == env.mons[env.PM_BABY_GOLD_DRAGON] || (ptr) == env.mons[env.PM_FIRE_VORTEX]) ? 1 : ((ptr) == env.mons[env.PM_FIRE_ELEMENTAL] || (ptr) == env.mons[env.PM_GOLD_DRAGON]) ? 1 : 0));
 env.engulfing_u=(mon)=>((env.u.uswallow && (env.u.ustuck == (mon))));
 env.fixed_tele_trap=(t)=>(((t).ttyp == env.TELEP_TRAP && env.isok((t).teledest.x,(t).teledest.y)));
 env.flesh_petrifies=(pm)=>((env.touch_petrifies(pm) || (pm) == env.mons[env.PM_MEDUSA]));
 env.glyph_is_invisible=(glyph)=>(((glyph) == env.GLYPH_INVISIBLE));
 env.has_ebones=(mon)=>(((mon).mextra && env.EBONES(mon)));
 env.has_edog=(mon)=>(((mon).mextra && env.EDOG(mon)));
 env.has_egd=(mon)=>(((mon).mextra && env.EGD(mon)));
 env.has_emin=(mon)=>(((mon).mextra && env.EMIN(mon)));
 env.has_epri=(mon)=>(((mon).mextra && env.EPRI(mon)));
 env.has_eshk=(mon)=>(((mon).mextra && env.ESHK(mon)));
 env.has_head=(ptr)=>((((ptr).mflags1 & env.M1_NOHEAD) == 0n));
 env.has_mcorpsenm=(mon)=>(((mon).mextra && env.MCORPSENM(mon) != env.NON_PM));
 env.has_mgivenname=(mon)=>(((mon).mextra && env.MGIVENNAME(mon)));
 env.hides_under=(ptr)=>((((ptr).mflags1 & env.M1_CONCEAL) != 0n));
 env.humanoid=(ptr)=>((((ptr).mflags1 & env.M1_HUMANOID) != 0n));
 env.immune_poisongas=(ptr)=>(((ptr) == env.mons[env.PM_HEZROU] || (ptr) == env.mons[env.PM_VROCK]));
 env.is_animal=(ptr)=>((((ptr).mflags1 & env.M1_ANIMAL) != 0n));
 env.is_axe=(otmp)=>(((otmp.oclass == env.WEAPON_CLASS || otmp.oclass == env.TOOL_CLASS) && env.objects[otmp.otyp].oc_skill == env.P_AXE));
 env.is_clinger=(ptr)=>((((ptr).mflags1 & env.M1_CLING) != 0n));
 env.is_covetous=(ptr)=>((((ptr).mflags3 & env.M3_COVETOUS)));
 env.is_displacer=(ptr)=>((((ptr).mflags3 & env.M3_DISPLACES) != 0n));
 env.is_dwarf=(ptr)=>((((ptr).mflags2 & env.M2_DWARF) != 0n));
 env.is_elf=(ptr)=>((((ptr).mflags2 & env.M2_ELF) != 0n));
 env.is_female=(ptr)=>((((ptr).mflags2 & env.M2_FEMALE) != 0n));
 env.is_floater=(ptr)=>(((ptr).mlet == env.S_EYE || (ptr).mlet == env.S_LIGHT));
 env.is_flyer=(ptr)=>((((ptr).mflags1 & env.M1_FLY) != 0n));
 env.is_giant=(ptr)=>((((ptr).mflags2 & env.M2_GIANT) != 0n));
 env.is_gnome=(ptr)=>((((ptr).mflags2 & env.M2_GNOME) != 0n));
 env.is_golem=(ptr)=>(((ptr).mlet == env.S_GOLEM));
 env.is_hider=(ptr)=>((((ptr).mflags1 & env.M1_HIDE) != 0n));
 env.is_human=(ptr)=>((((ptr).mflags2 & env.M2_HUMAN) != 0n));
 env.is_lightblocker_mappear=(mon)=>((env.is_obj_mappear(mon, env.BOULDER) || (env.M_AP_TYPE(mon) == env.M_AP_FURNITURE && ((mon).mappearance == env.S_hcdoor || (mon).mappearance == env.S_vcdoor || (mon).mappearance < env.S_ndoor || (mon).mappearance == env.S_tree))));
 env.is_male=(ptr)=>((((ptr).mflags2 & env.M2_MALE) != 0n));
 env.is_metallic=(otmp)=>((env.objects[otmp.otyp].oc_material >= env.IRON && env.objects[otmp.otyp].oc_material <= env.MITHRIL));
 env.is_mines_prize=(o)=>(((o).o_id == env.svc.context.achieveo.mines_prize_oid));
 env.is_minion=(ptr)=>((((ptr).mflags2 & env.M2_MINION) != 0n));
 env.is_mplayer=(ptr)=>((((ptr) >= env.mons[env.PM_ARCHEOLOGIST]) && ((ptr) <= env.mons[env.PM_WIZARD])));
 env.is_neuter=(ptr)=>((((ptr).mflags2 & env.M2_NEUTER) != 0n));
 env.is_orc=(ptr)=>((((ptr).mflags2 & env.M2_ORC) != 0n));
 env.is_organic=(otmp)=>((env.objects[otmp.otyp].oc_material <= env.WOOD));
 env.is_pick=(otmp)=>(((otmp.oclass == env.WEAPON_CLASS || otmp.oclass == env.TOOL_CLASS) && env.objects[otmp.otyp].oc_skill == env.P_PICK_AXE));
 env.is_pit=(ttyp)=>(((ttyp) == env.PIT || (ttyp) == env.SPIKED_PIT));
 env.is_placeholder=(ptr)=>(((ptr) == env.mons[env.PM_ORC] || (ptr) == env.mons[env.PM_GIANT] || (ptr) == env.mons[env.PM_ELF] || (ptr) == env.mons[env.PM_HUMAN]));
 env.is_reviver=(ptr)=>((env.is_rider(ptr) || (ptr).mlet == env.S_TROLL));
 env.is_rider=(ptr)=>(((ptr) == env.mons[env.PM_DEATH] || (ptr) == env.mons[env.PM_FAMINE] || (ptr) == env.mons[env.PM_PESTILENCE]));
 env.is_rustprone=(otmp)=>((env.objects[otmp.otyp].oc_material == env.IRON));
 env.is_shapeshifter=(ptr)=>((((ptr).mflags2 & env.M2_SHAPESHIFTER) != 0n));
 env.is_soko_prize=(o)=>(((o).o_id == env.svc.context.achieveo.soko_prize_oid));
 env.is_swimmer=(ptr)=>((((ptr).mflags1 & env.M1_SWIM) != 0n));
 env.is_undead=(ptr)=>((((ptr).mflags2 & env.M2_UNDEAD) != 0n));
 env.is_unicorn=(ptr)=>(((ptr).mlet == env.S_UNICORN && env.likes_gems(ptr)));
 env.is_vampire=(ptr)=>(((ptr).mlet == env.S_VAMPIRE));
 env.is_vampshifter=(mon)=>(((mon).cham == env.PM_VAMPIRE || (mon).cham == env.PM_VAMPIRE_LEADER || (mon).cham == env.PM_VLAD_THE_IMPALER));
 env.is_watch=(ptr)=>(((ptr) == env.mons[env.PM_WATCHMAN] || (ptr) == env.mons[env.PM_WATCH_CAPTAIN]));
 env.is_were=(ptr)=>((((ptr).mflags2 & env.M2_WERE) != 0n));
 env.is_whirly=(ptr)=>(((ptr).mlet == env.S_VORTEX || (ptr) == env.mons[env.PM_AIR_ELEMENTAL]));
 env.ismnum=(x)=>(((x) >= env.LOW_PM && (x) < env.NUMMONS));
 env.lays_eggs=(ptr)=>((((ptr).mflags1 & env.M1_OVIPAROUS) != 0n));
 env.likes_lava=(ptr)=>((ptr == env.mons[env.PM_FIRE_ELEMENTAL] || ptr == env.mons[env.PM_SALAMANDER]));
 env.m_at=(x,y)=>((env.svl.level.monsters[x][y]));
 env.m_canseeu=(m)=>(((!env.Invis || env.perceives((m).data)) && !env.Underwater && env.couldsee((m).mx, (m).my)));
 env.m_next2u=(m)=>((env.distu((m).mx,(m).my) <= 2));
 env.makeknown=(x)=>(env.discover_object((x), env.TRUE, env.TRUE, env.TRUE));
 env.mdistu=(mon)=>(env.distu((mon).mx, (mon).my));
 env.mhealup=(obj)=>((env.ofood(obj) && (obj).corpsenm == env.PM_NURSE));
 env.mindless=(ptr)=>((((ptr).mflags1 & env.M1_MINDLESS) != 0n));
 env.mlevelgain=(obj)=>((env.ofood(obj) && (obj).corpsenm == env.PM_WRAITH));
 env.mon_offmap=(mon)=>Boolean(mon.mstate & MON_OFF_MAP_BITS);
 env.monmax_difficulty_lev=()=>((env.monmax_difficulty(env.level_difficulty())));
 env.monsndx=(ptr)=>(((ptr).pmidx));
 env.monsym=(ptr)=>((env.def_monsyms[ (ptr).mlet].sym));
 env.montoostrong=(monindx,lev)=>((env.mons[monindx].difficulty > lev));
 env.needspick=(ptr)=>((((ptr).mflags1 & env.M1_NEEDPICK) != 0n));
 env.nohands=(ptr)=>((((ptr).mflags1 & env.M1_NOHANDS) != 0n));
 env.noncorporeal=(ptr)=>(((ptr).mlet == env.S_GHOST));
 env.nonliving=(ptr)=>((env.is_undead(ptr) || (ptr) == env.mons[env.PM_MANES] || env.weirdnonliving(ptr)));
 env.notake=(ptr)=>((((ptr).mflags1 & env.M1_NOTAKE) != 0n));
 env.ofood=(o)=>(((o).otyp == env.CORPSE || (o).otyp == env.EGG || (o).otyp == env.TIN));
 env.passes_walls=(ptr)=>((((ptr).mflags1 & env.M1_WALLWALK) != 0n));
 env.perceives=(ptr)=>((((ptr).mflags1 & env.M1_SEE_INVIS) != 0n));
 env.pline1=(cstr)=>(env.pline("%s", cstr));
 env.plur=(x)=>((((x) == 1) ? "" : "s"));
 env.pm_invisible=(ptr)=>(((ptr) == env.mons[env.PM_STALKER] || (ptr) == env.mons[env.PM_BLACK_LIGHT]));
 env.polyfood=(obj)=>((env.ofood(obj) && (obj).corpsenm >= env.LOW_PM && (env.pm_to_cham((obj).corpsenm) != env.NON_PM || env.dmgtype(env.mons[(obj).corpsenm], env.AD_POLY))));
 env.polyok=(ptr)=>((((ptr).mflags2 & env.M2_NOPOLY) == 0n));
 env.remove_monster=(x,y)=>(env.svl.level.monsters[x][y] =  0);
 env.res_to_mr=(r)=>(((env.FIRE_RES <= (r) && (r) <= env.STONE_RES) ?  (1 << ((r) - 1)) : 0x00));
 env.resists_fire=(mon)=>(env.Resists_Elem(mon, env.FIRE_RES));
 env.resists_poison=(mon)=>(env.Resists_Elem(mon, env.POISON_RES));
 env.resists_ston=(mon)=>(env.Resists_Elem(mon, env.STONE_RES));
 env.slimeproof=(ptr)=>(((ptr) == env.mons[env.PM_GREEN_SLIME] || env.flaming(ptr) || env.noncorporeal(ptr)));
 env.strcmpi=(a,b)=>(env.strncmpi((a), (b), -1));
 env.strongmonst=(ptr)=>((((ptr).mflags2 & env.M2_STRONG) != 0n));
 env.throws_rocks=(ptr)=>((((ptr).mflags2 & env.M2_ROCKTHROW) != 0n));
 env.touch_petrifies=(ptr)=>(((ptr) == env.mons[env.PM_COCKATRICE] || (ptr) == env.mons[env.PM_CHICKATRICE]));
 env.tunnels=(ptr)=>((((ptr).mflags1 & env.M1_TUNNEL) != 0n));
 env.u_at=(x,y)=>(((x) == env.u.ux && (y) == env.u.uy));
 env.uhis=()=>((env.genders[env.flags.female ? 1 : 0].his));
 env.unique_corpstat=(ptr)=>((((ptr).geno & env.G_UNIQ) != 0));
 env.unsolid=(ptr)=>((((ptr).mflags1 & env.M1_UNSOLID) != 0n));
 env.vegan=(ptr)=>(((ptr).mlet == env.S_BLOB || (ptr).mlet == env.S_JELLY || (ptr).mlet == env.S_FUNGUS || (ptr).mlet == env.S_VORTEX || (ptr).mlet == env.S_LIGHT || ((ptr).mlet == env.S_ELEMENTAL && (ptr) != env.mons[env.PM_STALKER]) || ((ptr).mlet == env.S_GOLEM && (ptr) != env.mons[env.PM_FLESH_GOLEM] && (ptr) != env.mons[env.PM_LEATHER_GOLEM]) || env.noncorporeal(ptr)));
 env.verysmall=(ptr)=>(((ptr).msize < env.MZ_SMALL));
 env.flaming=(ptr)=>(((ptr) == env.mons[env.PM_FIRE_VORTEX] || (ptr) == env.mons[env.PM_FLAMING_SPHERE] || (ptr) == env.mons[env.PM_FIRE_ELEMENTAL] || (ptr) == env.mons[env.PM_SALAMANDER]));
 env.weirdnonliving=(ptr)=>((env.is_golem(ptr) || (ptr).mlet == env.S_VORTEX));
 env.monmax_difficulty=(levdif)=>(Math.trunc(env.int((levdif) + env.u.ulevel) / 2));
 env.what_mon=(mon,rng)=>((env.Hallucination ? env.random_monster(rng) : mon));
 env.distu=(xx,yy)=>(env.dist2(env.coordxy(xx), env.coordxy(yy), env.u.ux, env.u.uy));
 env.likes_gems=(ptr)=>((((ptr).mflags2 & env.M2_JEWELS) != 0n));
 env.is_obj_mappear=(mon,otyp)=>((env.M_AP_TYPE(mon) == env.M_AP_OBJECT && (mon).mappearance == (otyp)));
 env.MCORPSENM=(mon)=>(((mon).mextra.mcorpsenm));
 env.cmap_c_to_glyph=(cmap_idx)=>((((cmap_idx) - env.S_digbeam) + env.GLYPH_CMAP_C_OFF));
 env.cmap_b_to_glyph=(cmap_idx)=>((((cmap_idx) - env.S_grave) + env.GLYPH_CMAP_B_OFF));
 env.altar_to_glyph=(amsk)=>(((((amsk) & env.AM_SANCTUM) == env.AM_SANCTUM) ? (env.GLYPH_ALTAR_OFF + env.altar_other) : (((amsk) & env.AM_MASK) == env.AM_LAWFUL) ? (env.GLYPH_ALTAR_OFF + env.altar_lawful) : (((amsk) & env.AM_MASK) == env.AM_NEUTRAL) ? (env.GLYPH_ALTAR_OFF + env.altar_neutral) : (((amsk) & env.AM_MASK) == env.AM_CHAOTIC) ? (env.GLYPH_ALTAR_OFF + env.altar_chaotic) : (env.GLYPH_ALTAR_OFF + env.altar_unaligned)));
 env.cmap_a_to_glyph=(cmap_idx)=>((((cmap_idx) - env.S_ndoor) + env.GLYPH_CMAP_A_OFF));
 env.In_sokoban=(x)=>(((x).dnum == env.sokoban_dnum));
 env.Lcheck=(x,z)=>((env.Lassigned(z) && env.on_level(x, z)));
 env.Lassigned=(y)=>(((y).dlevel || (y).dnum));
 env.amphibious=(ptr)=>((((ptr).mflags1 & env.M1_AMPHIBIOUS) != 0n));

 Object.defineProperty(env,"wizard",{get:()=>(env.flags.debug)});
 Object.defineProperty(env,"Upolyd",{get:()=>((env.u.umonnum != env.u.umonster))});
 Object.defineProperty(env,"Underwater",{get:()=>((env.u.uinwater))});
 Object.defineProperty(env,"Unaware",{get:()=>((env.gm.multi < 0 && (env.unconscious() || env.is_fainted())))});
 Object.defineProperty(env,"Stone_resistance",{get:()=>((env.HStone_resistance || env.EStone_resistance))});
 Object.defineProperty(env,"EStone_resistance",{get:()=>(env.u.uprops[env.STONE_RES].extrinsic),set:v=>{env.u.uprops[env.STONE_RES].extrinsic=long(v);}});
 Object.defineProperty(env,"HStone_resistance",{get:()=>(env.u.uprops[env.STONE_RES].intrinsic),set:v=>{env.u.uprops[env.STONE_RES].intrinsic=long(v);}});
 Object.defineProperty(env,"Punished",{get:()=>((env.uball != 0))});
 Object.defineProperty(env,"Protection_from_shape_changers",{get:()=>((env.HProtection_from_shape_changers || env.EProtection_from_shape_changers))});
 Object.defineProperty(env,"EProtection_from_shape_changers",{get:()=>(env.u.uprops[env.PROT_FROM_SHAPE_CHANGERS].extrinsic),set:v=>{env.u.uprops[env.PROT_FROM_SHAPE_CHANGERS].extrinsic=long(v);}});
 Object.defineProperty(env,"HProtection_from_shape_changers",{get:()=>(env.u.uprops[env.PROT_FROM_SHAPE_CHANGERS].intrinsic),set:v=>{env.u.uprops[env.PROT_FROM_SHAPE_CHANGERS].intrinsic=long(v);}});
 Object.defineProperty(env,"Poison_resistance",{get:()=>((env.HPoison_resistance || env.EPoison_resistance))});
 Object.defineProperty(env,"EPoison_resistance",{get:()=>(env.u.uprops[env.POISON_RES].extrinsic),set:v=>{env.u.uprops[env.POISON_RES].extrinsic=long(v);}});
 Object.defineProperty(env,"HPoison_resistance",{get:()=>(env.u.uprops[env.POISON_RES].intrinsic),set:v=>{env.u.uprops[env.POISON_RES].intrinsic=long(v);}});
 Object.defineProperty(env,"Levitation",{get:()=>(((env.HLevitation || env.ELevitation) && !env.BLevitation))});
 Object.defineProperty(env,"BLevitation",{get:()=>(env.u.uprops[env.LEVITATION].blocked),set:v=>{env.u.uprops[env.LEVITATION].blocked=long(v);}});
 Object.defineProperty(env,"ELevitation",{get:()=>(env.u.uprops[env.LEVITATION].extrinsic),set:v=>{env.u.uprops[env.LEVITATION].extrinsic=long(v);}});
 Object.defineProperty(env,"HLevitation",{get:()=>(env.u.uprops[env.LEVITATION].intrinsic),set:v=>{env.u.uprops[env.LEVITATION].intrinsic=long(v);}});
 Object.defineProperty(env,"Invis",{get:()=>(((env.HInvis || env.EInvis) && !env.BInvis))});
 Object.defineProperty(env,"BInvis",{get:()=>(env.u.uprops[env.INVIS].blocked),set:v=>{env.u.uprops[env.INVIS].blocked=long(v);}});
 Object.defineProperty(env,"EInvis",{get:()=>(env.u.uprops[env.INVIS].extrinsic),set:v=>{env.u.uprops[env.INVIS].extrinsic=long(v);}});
 Object.defineProperty(env,"HInvis",{get:()=>(env.u.uprops[env.INVIS].intrinsic),set:v=>{env.u.uprops[env.INVIS].intrinsic=long(v);}});
 Object.defineProperty(env,"Hallucination",{get:()=>((env.HHallucination && !env.Halluc_resistance))});
 Object.defineProperty(env,"Halluc_resistance",{get:()=>((env.HHalluc_resistance || env.EHalluc_resistance))});
 Object.defineProperty(env,"EHalluc_resistance",{get:()=>(env.u.uprops[env.HALLUC_RES].extrinsic),set:v=>{env.u.uprops[env.HALLUC_RES].extrinsic=long(v);}});
 Object.defineProperty(env,"HHalluc_resistance",{get:()=>(env.u.uprops[env.HALLUC_RES].intrinsic),set:v=>{env.u.uprops[env.HALLUC_RES].intrinsic=long(v);}});
 Object.defineProperty(env,"HHallucination",{get:()=>(env.u.uprops[env.HALLUC].intrinsic),set:v=>{env.u.uprops[env.HALLUC].intrinsic=long(v);}});
 Object.defineProperty(env,"Half_physical_damage",{get:()=>((env.HHalf_physical_damage || env.EHalf_physical_damage))});
 Object.defineProperty(env,"EHalf_physical_damage",{get:()=>(env.u.uprops[env.HALF_PHDAM].extrinsic),set:v=>{env.u.uprops[env.HALF_PHDAM].extrinsic=long(v);}});
 Object.defineProperty(env,"HHalf_physical_damage",{get:()=>(env.u.uprops[env.HALF_PHDAM].intrinsic),set:v=>{env.u.uprops[env.HALF_PHDAM].intrinsic=long(v);}});
 Object.defineProperty(env,"HTelepat",{get:()=>(env.u.uprops[env.TELEPAT].intrinsic),set:v=>{env.u.uprops[env.TELEPAT].intrinsic=long(v);}});
 Object.defineProperty(env,"Flying",{get:()=>(((env.HFlying || env.EFlying || (env.u.usteed && env.is_flyer(env.u.usteed.data))) && !env.BFlying))});
 Object.defineProperty(env,"BFlying",{get:()=>(env.u.uprops[env.FLYING].blocked),set:v=>{env.u.uprops[env.FLYING].blocked=long(v);}});
 Object.defineProperty(env,"EFlying",{get:()=>(env.u.uprops[env.FLYING].extrinsic),set:v=>{env.u.uprops[env.FLYING].extrinsic=long(v);}});
 Object.defineProperty(env,"HFlying",{get:()=>(env.u.uprops[env.FLYING].intrinsic),set:v=>{env.u.uprops[env.FLYING].intrinsic=long(v);}});
 Object.defineProperty(env,"Displaced",{get:()=>((env.HDisplaced || env.EDisplaced))});
 Object.defineProperty(env,"EDisplaced",{get:()=>(env.u.uprops[env.DISPLACED].extrinsic),set:v=>{env.u.uprops[env.DISPLACED].extrinsic=long(v);}});
 Object.defineProperty(env,"HDisplaced",{get:()=>(env.u.uprops[env.DISPLACED].intrinsic),set:v=>{env.u.uprops[env.DISPLACED].intrinsic=long(v);}});
 Object.defineProperty(env,"Deaf",{get:()=>((env.HDeaf || env.EDeaf || env.u.uroleplay.deaf))});
 Object.defineProperty(env,"EDeaf",{get:()=>(env.u.uprops[env.DEAF].extrinsic),set:v=>{env.u.uprops[env.DEAF].extrinsic=long(v);}});
 Object.defineProperty(env,"HDeaf",{get:()=>(env.u.uprops[env.DEAF].intrinsic),set:v=>{env.u.uprops[env.DEAF].intrinsic=long(v);}});
 Object.defineProperty(env,"Conflict",{get:()=>((env.HConflict || env.EConflict))});
 Object.defineProperty(env,"EConflict",{get:()=>(env.u.uprops[env.CONFLICT].extrinsic),set:v=>{env.u.uprops[env.CONFLICT].extrinsic=long(v);}});
 Object.defineProperty(env,"HConflict",{get:()=>(env.u.uprops[env.CONFLICT].intrinsic),set:v=>{env.u.uprops[env.CONFLICT].intrinsic=long(v);}});
 Object.defineProperty(env,"Breathless",{get:()=>((env.HMagical_breathing || env.EMagical_breathing || env.breathless(env.gy.youmonst.data)))});
 Object.defineProperty(env,"EMagical_breathing",{get:()=>(env.u.uprops[env.MAGICAL_BREATHING].extrinsic),set:v=>{env.u.uprops[env.MAGICAL_BREATHING].extrinsic=long(v);}});
 Object.defineProperty(env,"HMagical_breathing",{get:()=>(env.u.uprops[env.MAGICAL_BREATHING].intrinsic),set:v=>{env.u.uprops[env.MAGICAL_BREATHING].intrinsic=long(v);}});
 Object.defineProperty(env,"Blind_telepat",{get:()=>((env.HTelepat || env.ETelepat))});
 Object.defineProperty(env,"ETelepat",{get:()=>(env.u.uprops[env.TELEPAT].extrinsic),set:v=>{env.u.uprops[env.TELEPAT].extrinsic=long(v);}});
 Object.defineProperty(env,"Blind",{get:()=>(((env.HBlinded || env.EBlinded) && !env.BBlinded))});
 Object.defineProperty(env,"BBlinded",{get:()=>(env.u.uprops[env.BLINDED].blocked),set:v=>{env.u.uprops[env.BLINDED].blocked=long(v);}});
 Object.defineProperty(env,"EBlinded",{get:()=>(env.u.uprops[env.BLINDED].extrinsic),set:v=>{env.u.uprops[env.BLINDED].extrinsic=long(v);}});
 Object.defineProperty(env,"HBlinded",{get:()=>(env.u.uprops[env.BLINDED].intrinsic),set:v=>{env.u.uprops[env.BLINDED].intrinsic=long(v);}});
 Object.defineProperty(env,"ALIGNLIM",{get:()=>((10n + (env.svm.moves / 200n)))});

 Object.defineProperty(env,'WIN_MESSAGE',{get(){return services.winMessage();}});
 for(const[i,name]of ['uwep','uball','uchain'].entries())Object.defineProperty(env,name,{get(){return record(services.equipment(i),'obj');}});
 for(const[i,name]of ['Something','thats_enough_tries','NH_BLACK','NH_GREEN','NH_RED'].entries())Object.defineProperty(env,name,{get(){return services.commonString(i);}});
 for(const[name,path]of Object.entries({astral_level:'d_astral_level',rogue_level:'d_rogue_level',stronghold_level:'d_stronghold_level',water_level:'d_water_level',knox_level:'d_knox_level'}))Object.defineProperty(env,name,{get(){return svd.dungeon_topology[path];}});
 Object.defineProperty(env,'sokoban_dnum',{get(){return svd.dungeon_topology.d_sokoban_dnum;}});
 env.newsym_rn2=services.displayRngPointer();
 env.random_monster=rng=>{if(raw(rng)!==raw(services.displayRngPointer()))throw new Error('Review MON display RNG');return services.rn2_on_display_rng(layout.NUMMONS);};
 env.mon_to_glyph=(m,rng)=>int(env.what_mon(m.data.pmidx,rng)+(m.female===0?layout.GLYPH_MON_MALE_OFF:layout.GLYPH_MON_FEM_OFF));
 env.cmap_to_glyph=n=>n===layout.S_stone?layout.GLYPH_CMAP_STONE_OFF:n<=layout.S_trwall?env.cmap_walls_to_glyph(n):n<layout.S_altar?env.cmap_a_to_glyph(n):n===layout.S_altar?env.altar_to_glyph(layout.AM_NEUTRAL):n<layout.S_arrow_trap+layout.MAXTCHARS?env.cmap_b_to_glyph(n):n<=layout.S_goodpos?env.cmap_c_to_glyph(n):layout.NO_GLYPH;
 env.Is_knox=l=>env.Lcheck(l,env.knox_level);
 env.cmap_walls_to_glyph=n=>int(n-layout.S_vwall+(services.In_mines(u.uz)?layout.GLYPH_CMAP_MINES_OFF:services.In_hell(u.uz)?layout.GLYPH_CMAP_GEH_OFF:env.Is_knox(u.uz)?layout.GLYPH_CMAP_KNOX_OFF:env.In_sokoban(u.uz)?layout.GLYPH_CMAP_SOKO_OFF:layout.GLYPH_CMAP_MAIN_OFF));
 env.nativeLifecycle=createNativeMonsterLifecycle(env);
 env.pm_to_cham=env.nativeLifecycle.pm_to_cham;
 env.nhUse=v=>{};env.Strcpy=(...a)=>services.strcpy(...a);env.Strcat=(...a)=>services.strcat(...a);env.Sprintf=(...a)=>services.Sprintf(...a);env.Snprintf=(...a)=>services.Snprintf(...a);
 return env;
}

function environment(services,layout){
 let moduleEntry=environments.get(services.moduleKey);if(!moduleEntry){moduleEntry={layouts:new WeakMap(),state:{itermonarr:0,itermonsiz:0,statics:new Map()}};environments.set(services.moduleKey,moduleEntry);}const {layouts}=moduleEntry;
 let entry=layouts.get(layout);if(!entry){
  const state=moduleEntry.state,next={services,state};
  const forwarding=new Proxy({}, {get(_target,key){return Reflect.get(next.services,key);}});
  const env=createMonEnvironment(forwarding,layout,state);next.env=env;layouts.set(layout,next);entry=next;
 }
 return entry;
}
export function monState(services,layout){return environment(services,layout).state;}
export function callMon(services,layout,name,...args){
 const entry=environment(services,layout),prior=entry.services;entry.services=services;
 const env=entry.env,types={"pet_sanity_check": ["mon", "raw"], "sanity_check_single_mon": ["mon", "", "raw"], "mon_sanity_check": [], "m_poisongas_ok": ["mon"], "zombie_maker": ["mon"], "zombie_form": ["pm"], "undead_to_corpse": [""], "genus": ["", ""], "pm_to_cham": [""], "make_corpse": ["mon", ""], "minliquid": ["mon"], "minliquid_core": ["mon"], "mcalcmove": ["mon", ""], "mcalcdistress": [], "m_calcdistress": ["mon"], "movemon_singlemon": ["mon"], "movemon": [], "meatbox": ["mon", "obj"], "m_consume_obj": ["mon", "obj"], "meatmetal": ["mon"], "meatobj": ["mon"], "meatcorpse": ["mon"], "mon_give_prop": ["mon", ""], "mon_givit": ["mon", "pm"], "mpickgold": ["mon"], "mpickstuff": ["mon"], "curr_mon_load": ["mon"], "max_mon_load": ["mon"], "can_touch_safely": ["mon", "obj"], "can_carry": ["mon", "obj"], "monlineu": ["mon", "", ""], "mon_allowflags": ["mon"], "m_in_air": ["mon"], "mfndpos": ["mon", "mfp", ""], "mm_2way_aggression": ["mon", "mon"], "mm_aggression": ["mon", "mon"], "mm_displacement": ["mon", "mon"], "monnear": ["mon", "", ""], "dmonsfree": [], "replmon": ["mon", "mon"], "relmon": ["mon", "monp"], "copy_mextra": ["mon", "mon"], "dealloc_mextra": ["mon"], "dealloc_monst": ["mon"], "mon_leaving_level": ["mon"], "m_detach": ["mon", "pm", ""], "set_mon_min_mhpmax": ["mon", ""], "mlifesaver": ["mon"], "lifesaved_monster": ["mon"], "vamprises": ["mon"], "logdeadmon": ["mon", ""], "anger_quest_guardians": ["mon"], "mondead": ["mon"], "corpse_chance": ["mon", "mon", ""], "mondied": ["mon"], "mongone": ["mon"], "monstone": ["mon"], "monkilled": ["mon", "raw", ""], "set_ustuck": ["mon"], "unstuck": ["mon"], "killed": ["mon"], "xkilled": ["mon", ""], "mon_to_stone": ["mon"], "vamp_stone": ["mon"], "m_into_limbo": ["mon"], "migrate_mon": ["mon", "", ""], "ok_to_obliterate": ["mon"], "elemental_clog": ["mon"], "mnexto": ["mon", ""], "deal_with_overcrowding": ["mon"], "maybe_mnexto": ["mon"], "mnearto": ["mon", "", "", "", ""], "m_respond_shrieker": ["mon"], "m_respond_medusa": ["mon"], "m_respond": ["mon"], "qst_guardians_respond": [], "peacefuls_respond": ["mon"], "setmangry": ["mon", ""], "wake_msg": ["mon", ""], "wakeup": ["mon", ""], "wake_nearby": [""], "wake_nearto_core": ["", "", "", ""], "wake_nearto": ["", "", ""], "seemimic": ["mon"], "normal_shape": ["mon"], "alloc_itermonarr": [""], "iter_mons_safe": ["callback"], "iter_mons": ["callback"], "get_iter_mons": ["callback"], "get_iter_mons_xy": ["callback", "", ""], "healmon": ["mon", "", ""], "rescham": [], "m_restartcham": ["mon"], "restartcham": [], "restore_cham": ["mon"], "restrap": ["mon"], "maybe_unhide_at": ["", ""], "hideunder": ["mon"], "hide_monst": ["mon"], "mon_animal_list": [""], "pick_animal": [], "decide_to_shapeshift": ["mon"], "pickvampshape": ["mon"], "isspecmon": ["mon"], "validspecmon": ["mon", ""], "valid_vampshiftform": ["", ""], "validvamp": ["mon", "intp", ""], "wiz_force_cham_form": ["mon"], "select_newcham_form": ["mon"], "accept_newcham_form": ["mon", ""], "mgender_from_permonst": ["mon", "pm"], "newcham": ["mon", "pm", ""], "can_be_hatched": [""], "egg_type_from_parent": ["", ""], "dead_species": ["", ""], "kill_eggs": ["obj"], "kill_genocided_monsters": [], "golemeffects": ["mon", "", ""], "angry_guards": [""], "pacify_guard": ["mon"], "pacify_guards": [], "mimic_hit_msg": ["mon", ""], "usmellmon": ["pm"], "check_gear_next_turn": ["mon"], "adj_erinys": [""], "see_monster_closeup": ["mon", ""], "see_nearby_monsters": [], "shieldeff_mon": ["mon"], "flash_mon": ["mon"]}[name];if(!types){entry.services=prior;throw new Error('Unknown MON '+name);}
 const ptr=v=>Number(v?.address??v??0),view=()=>CAdapter.currentDataView(services);
 const convert=(v,type)=>{if(type==='monp')return env.monLink(v);if(type==='intp'){const at=ptr(v);return at?{address:at,get value(){return view().getInt32(at,true);},set value(n){view().setInt32(at,env.int(n),true);}}:0;}if(type==='raw'||type==='callback'||!type)return v;return env.record(v,type);};
 let saved;try{saved=env.nativeState.depth?undefined:services.stackSave();env.nativeState.enter();args=args.map((v,i)=>convert(v,types[i]));const result=env.nativeLifecycle[name](...args);return typeof result==='string'?services.literal(result):result?.address??result??0;}finally{try{env.nativeState.leave();if(saved!==undefined)services.stackRestore(saved);}finally{entry.services=prior;}}
}
