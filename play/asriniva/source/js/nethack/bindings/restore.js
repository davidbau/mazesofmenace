import * as CAdapter from '../../c-runtime/adapter-factories.js';
import {applyRecordAliases,createFieldAliases,applyPrototypeAliases} from '../header-aliases.js';
import * as Crt from '../../c-runtime/adapter-memory.js';
import abi from '../restore-lifecycle-abi.json' with {type:'json'};
const {schemas, globals} = abi;
import * as core from '../../ported/restore.js';
import {withCEnvironment} from '../../c-runtime/context.js';
const instances=new WeakMap();
// Typed native storage and original header expansions, never restoration policy.
export function createRestoreEnvironment(services,layout){
    for(const [k,v]of Object.entries({pointerSize:8,longSize:8,intSize:4,charSigned:1}))if(layout[k]!==v)throw Error('Review changed RESTORE ABI: '+k);
    for(const [name,value]of Object.entries({DEBUG:1,SFCTOOL:0,MICRO:0,CLIPPING:1,SELECTSAVED:1,SYSCF:1,INSURANCE:1,AMII_GRAPHICS:0}))if(layout['config_'+name]!==value)throw Error('Review changed RESTORE configuration: '+name);
    const addr=v=>Number(v?.address??v??0),raw=v=>CAdapter.unsignedPointer(v);
    const memory=()=>CAdapter.currentDataView(services),cache=new Map(),names=Object.keys(schemas);
    const {width,decode,read,write,array}=CAdapter.createDescriptorMemory({services,layout,addr,raw,memory,cache,view:(name,value)=>view(name,value),pointerArrays:false,rows:false,coerceRecordSize:false,directIntegerReads:false});




    const view=CAdapter.createDescriptorViewFactory({services,schemas,address:addr,raw,cache,names,decode,decorate:(kind,result)=>applyRecordAliases(kind,result,'restore')});
    const env=Object.assign(Object.create(services),layout,{sizes:Object.fromEntries(names.map(n=>[n,layout[n+'Size']])),view,
        fieldPointer:(o,f)=>({get value(){return o[f];},set value(v){o[f]=v;}}),localPointer:(get,set,type)=>({reference:true,type:'pointer',pointee:type,get,set,get value(){return get();},set value(v){set(v);}}),
        pointerCell:(name,value)=>({get value(){return view(name,memory().getBigUint64(addr(value),true));},set value(v){memory().setBigUint64(addr(value),raw(v),true);}}),
        reference:(type,get,set)=>({reference:true,type,get,set,get value(){return get();},set value(v){set(v);}}),addressOf:(o,f)=>addr(services.address(names.indexOf(o.kind),o.address,schemas[o.kind].fields.findIndex(x=>x.name===f))),
        advance:(v,n)=>v?.kind?view(v.kind,addr(v)+n):addr(v)+n,sizeof:v=>v.byteLength,int:v=>Number(v)|0,xint8:v=>Number(v)<<24>>24,ulong:v=>BigInt.asUintN(64,BigInt(v)),
        loadChar:v=>memory().getInt8(addr(v)),storeChar:(v,b)=>memory().setInt8(addr(v),b),
    });
    for(const [name,sch]of Object.entries(schemas))for(const f of sch.fields)if(!f.bit&&width(f.d)!==layout['width_'+name+'_'+f.name])throw Error('Review changed RESTORE field width: '+name+'.'+f.name);
    if(Object.hasOwn(services,'restoreMapLocations'))env.restoreMapLocations=services.restoreMapLocations;
    if(Object.hasOwn(services,'restoreLastSeenTerrain'))env.restoreLastSeenTerrain=services.restoreLastSeenTerrain;
    for(const k of ['W_BALL','W_CHAIN','W_WEP'])env[k]=BigInt(layout[k]);
    // Arrays carry their actual descriptor, including primitive multidimensional strides.
    env.arrayAddress=(o,...ix)=>{let d=o.descriptor,at=o.address;for(const i of ix){const child=d.a.length===1?d.e:{a:d.a.slice(1),e:d.e};at+=i*width(child);d=child;}return at;};
    CAdapter.installDescriptorGlobals(globals,env,services,read,write,addr);

    Object.defineProperties(env,{
      wizard:{get:()=>env.flags.debug,set:v=>env.flags.debug=v},discover:{get:()=>env.flags.explore,set:v=>env.flags.explore=v},
      fobj:{get:()=>env.svl.level.objlist,set:v=>env.svl.level.objlist=v},fmon:{get:()=>env.svl.level.monlist,set:v=>env.svl.level.monlist=v},levl:{get:()=>env.svl.level.locations},
      SYSOPT_CHECK_SAVE_UID:{get:()=>env.sysopt.check_save_uid},Upolyd:{get:()=>env.u.umonnum!==env.u.umonster},
      wiz1_level:{get:()=>env.svd.dungeon_topology.d_wiz1_level},medusa_level:{get:()=>env.svd.dungeon_topology.d_medusa_level},stronghold_level:{get:()=>env.svd.dungeon_topology.d_stronghold_level},
    });
    env.localStruct=(name,zero=false)=>{name={anything:'any',coord:'nhcoord'}[name]||name;const p=addr(services.stackAlloc(layout[name+'Size']));if(zero)services.heap().fill(0,p,p+layout[name+'Size']);return view(name,p);};
    env.clearPointerGrid=grid=>services.heap().fill(0,grid.address,grid.address+grid.byteLength);
    env.copyStruct=(to,from)=>services.heap().copyWithin(addr(to),addr(from),addr(from)+layout[from.kind+'Size']);
    env.longPointer=p=>p?.value!==undefined?p:{address:addr(p),get value(){return memory().getBigInt64(addr(p),true);},set value(v){memory().setBigInt64(addr(p),BigInt.asIntN(64,BigInt(v)),true);}};
    env.uintPointer=p=>p?.get?p:{address:addr(p),get value(){return memory().getUint32(addr(p),true);},set value(v){memory().setUint32(addr(p),Number(v),true);}};
    env.ONAME=o=>o.oextra.oname;env.OMONST=o=>o.oextra.omonst;env.OMAILCMD=o=>o.oextra.omailcmd;env.OMID=o=>o.oextra.omid;env.Has_contents=o=>o.cobj;
    for(const[m,f]of Object.entries({MGIVENNAME:'mgivenname',EGD:'egd',EPRI:'epri',ESHK:'eshk',EMIN:'emin',EDOG:'edog',EBONES:'ebones',MCORPSENM:'mcorpsenm'}))env[m]=o=>o.mextra[f];
    env.has_omonst=o=>o.oextra&&o.oextra.omonst;env.has_omid=o=>o.oextra&&o.oextra.omid;
    env.monsndx=p=>p.pmidx;env.ismnum=n=>n>=layout.LOW_PM&&n<layout.NUMMONS;
    env.Is_IceBox=o=>o.otyp===layout.ICE_BOX?1:0;
    env.Is_rogue_level=l=>{const rogue=env.svd.dungeon_topology.d_rogue_level;return (rogue.dlevel||rogue.dnum)&&services.on_level(view('d_level',l),rogue);};
    env.MON_NOWEP=m=>{m.mw=0;};
    env.hides_under=p=>p.mflags1&BigInt(layout.M1_CONCEAL);env.is_unicorn=p=>p.mlet===layout.S_UNICORN&&!!(p.mflags2&BigInt(layout.M2_JEWELS));
    env.age_is_relative=o=>o.otyp===layout.BRASS_LANTERN||o.otyp===layout.OIL_LAMP||o.otyp===layout.CANDELABRUM_OF_INVOCATION||o.otyp===layout.TALLOW_CANDLE||o.otyp===layout.WAX_CANDLE||o.otyp===layout.POT_OIL;
    env.debugpline1=(fmt,n)=>{if(services.debugEnabled()){const saved=env.iflags.last_msg;services.debugMessage(fmt,n);env.iflags.last_msg=saved;}};
    env.N_PER_BUCKET=layout.N_PER_BUCKET;env.dealloc_fruit=services.free;env.dealloc_trap=services.free;
    for(const[name,type]of Object.entries({newobj:'obj',newmonst:'monst',newfruit:'fruit',newtrap:'trap'}))env[name]=()=>view(type,services.alloc(layout[type+'Size']));
    const outputs={newoextra:'oextra',newmextra:'mextra',create_levelfile:'nh_file',get_freeing_nhfile:'nh_file',stairway_at:'stairway',Is_branchlev:'branch'};
    for(const[name,type]of Object.entries(outputs))env[name]=(...args)=>view(type,services[name](...args));
    env.get_saved_games=()=>{const at=addr(services.get_saved_games());return at?new Proxy({address:at},{get(o,k){return typeof k==='string'&&/^\d+$/.test(k)?Number(memory().getBigUint64(at+Number(k)*8,true)):o[k];}}):0;};
    function withReferences(args,call){const saved=services.stackSave(),refs=[];try{return call(args.map(v=>{if(!v?.reference)return v;const t={int:'i32',unsigned:'u32',ulong:'u64',xint8:'i8',pointer:null}[v.type];if(t===undefined)throw Error('RESTORE reference type '+v.type);const d=t?{t}:{p:v.pointee==='menu_item'?'mi':v.pointee||''},at=addr(services.stackAlloc(width(d)));write(d,at,v.get());refs.push({v,d,at});return at;}));}finally{try{for(const {v,d,at}of refs)v.set(read(d,at));}finally{services.stackRestore(saved);}}}
    for(const name of Object.keys(services))if(/^Sfi_/.test(name)||name==='select_menu'){const call=services[name];env[name]=(...args)=>withReferences(args,converted=>call(...converted));}
    env.callLocal=(fn,...args)=>{return CAdapter.callWithStack(services,fn,...args);};
    return env;
}
export function callRestore(services,layout,name,...args){const key=services.moduleKey;if(!key)throw Error('RESTORE requires actual Module identity');let env=instances.get(key);if(!env){env=createRestoreEnvironment(services,layout);instances.set(key,env);}
    const params={"find_lev_obj":[],"inven_inuse":["boolean"],"restlevchn":["NHFILE *"],"restdamage":["NHFILE *"],"restobj":["NHFILE *","struct obj *"],"restobjchn":["NHFILE *","boolean"],"restmon":["NHFILE *","struct monst *"],"restmonchn":["NHFILE *"],"loadfruitchn":["NHFILE *"],"freefruitchn":["struct fruit *"],"ghostfruit":["struct obj *"],"restgamestate":["NHFILE *"],"restlevelstate":[],"restlevelfile":["xint8"],"dorecover":["NHFILE *"],"rest_stairs":["NHFILE *"],"restcemetery":["NHFILE *","struct cemetery **"],"rest_levl":["NHFILE *"],"trickery":["char *"],"getlev":["NHFILE *","int","xint8"],"rest_adjust_levelflags":[],"moves_to_relative_time":["long *"],"relative_time_to_moves":["long *"],"get_plname_from_file":["NHFILE *","char *","boolean"],"rest_bubbles":["NHFILE *"],"restore_gamelog":["NHFILE *"],"restore_msghistory":["NHFILE *"],"clear_id_mapping":[],"add_id_mapping":["unsigned int","unsigned int"],"lookup_id_mapping":["unsigned int","unsigned int *"],"reset_oattached_mids":["boolean"],"restore_menu":["winid"]};
    args=args.map((v,i)=>{const t=params[name][i];if(t==='unsigned int')return Number(v)>>>0;if(t==='NHFILE *')return env.view('nh_file',v);if(t==='struct obj *')return env.view('obj',v);if(t==='struct monst *')return env.view('monst',v);if(t==='struct fruit *')return env.view('fruit',v);if(t==='struct cemetery **')return env.pointerCell('cemetery',v);if(t==='long *')return env.longPointer(v);if(t==='unsigned int *')return env.uintPointer(v);return v;});
    const saved=services.stackSave();try{return withCEnvironment(env,core[name],...args);}finally{services.stackRestore(saved);}
}
