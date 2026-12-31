import {recordNativeRngCaller} from './native/rng-output.js';
import {bindNativeAddressEntry,prepareNativeAddressText} from './native/address-entries.js';
import {parseCPrototype} from '../c-runtime/prototypes.js';
import {connectNativeDungeonWindows} from './native/dungeon-window-callbacks.js';
import {connectNativeDisplayWindows} from './native/display-window-callbacks.js';
import {nativeStateFor} from './native/state-bridge.js';
import {compileNativeFieldPlans} from './native/address-fields.js';
import {createAddressBindings} from '../c-runtime/address-bindings.js';
// Existing address-based adapters on standalone storage, with real JS symbol
// resolution. Missing game functions remain explicit link errors, never stubs.
import publicFunctions from './public-functions.json' with {type:'json'};
import metadata from './address-ports.json' with {type:'json'};
import callbackAbi from './callback-address-abi.json' with {type:'json'};
import * as mklev from '../ported/mklev.js';
import {callMklev} from './bindings/mklev.js';
import * as mkmaze from '../ported/mkmaze.js';
import {callMkmaze} from './bindings/mkmaze.js';
import pickup from '../ported/pickup.js';
import {callPickup} from './bindings/pickup.js';
import shk from '../ported/shk.js';
import {callShk} from './bindings/shk.js';
import invent from '../ported/invent.js';
import {callInvent} from './bindings/invent.js';
import dothrow from '../ported/dothrow.js';
import {callDothrow} from './bindings/dothrow.js';
import display from '../ported/display.js';
import {callDisplay,initializeDisplay} from './bindings/display.js';
import dungeon from '../ported/dungeon.js';
import {callDungeon} from './bindings/dungeon.js';
import mkobj from '../ported/mkobj.js';
import {createMkobjEnvironment} from './bindings/mkobj.js';
import * as muse from '../ported/muse.js';
import {createMuseEnvironment} from './bindings/muse.js';
import * as pray from '../ported/pray.js';
import {createPrayEnvironment} from './bindings/pray.js';
import detect from '../ported/detect.js';
import {createDetectEnvironment} from './bindings/detect.js';
import spLev from '../ported/sp_lev.js';
import {callSpLev} from './bindings/sp_lev.js';
import {C, withCEnvironment} from '../c-runtime/context.js';
const ports={mklev:[mklev,callMklev],mkmaze:[mkmaze,callMkmaze],pickup:[pickup,callPickup],shk:[shk,callShk],invent:[invent,callInvent],dothrow:[dothrow,callDothrow],display:[display,callDisplay],dungeon:[dungeon,callDungeon],
    mkobj:[mkobj,createMkobjEnvironment,'factory'],muse:[muse,createMuseEnvironment,'factory'],pray:[pray,createPrayEnvironment,'factory'],detect:[detect,createDetectEnvironment,'factory'],sp_lev:[spLev,(s,l,n,...a)=>callSpLev(s,l,spLev,n,...a),'layout']};
export function enableAddressPort(environment,name,{only,definition:providedDefinition,adapter:providedAdapter,ctypes:providedTypes,backingAddresses={},nativeRuntime=false}={}) {
    const definition=providedDefinition??metadata.ports[name],pair=providedAdapter??ports[name];if(!definition||!pair)throw new Error('Unsupported address adapter '+name);
    const {schema,layout}=definition,{services,transport}=environment,ctypes=providedTypes??environment.ctypes;
    const nativeState=nativeStateFor(environment),namespace=pair[0],bridge=pair[1];
    const nativeMode=nativeRuntime||(!providedDefinition&&!providedAdapter&&!providedTypes&&pair===ports[name]);
    const tables=schema.statics??schema.backings??[];
    const backings=tables.map(row=>Object.hasOwn(backingAddresses,row.name)?environment.address(backingAddresses[row.name]):environment.allocateGlobal(name+'.'+row.name,ctypes.size(row.type)));
    if(['muse','pray'].includes(name))backings.push(environment.allocateGlobal(name+'.localStrings',Math.max(1,...schema.localStatics.map(r=>r.offset+r.bytes))));
    if(name==='detect')backings.push(environment.allocateGlobal('detect.dummytrap',ctypes.size('struct trap')));
    const binding=createAddressBindings({environment,name,schema,layout,namespace,backings,ctypes,
        publicFunctions,callbackTypes:callbackAbi.ports[name]?.functionTypes,
        fallbackSignatures:{mkroom_cmp:'ipp',rn2_on_display_rng:'ii'},
        indirectCalls:{callObject:'ipp',callMonster:'ipp',callBuzz:'viiiiii',callCursor:'vii',callWindow:'vii',callRng:'ii'},
        resolveFunction:fn=>nativeState.functions.get(fn),
        nativeOwner:nativeMode?nativeState:undefined,
        bind:key=>bind(key),
    });
    const local=binding.services,keys=binding.layout,resolve=binding.resolve;
    const env=environment;
    // Resolve hooks on each access. A builder can install or replace them mid-game.
    const expose=(key,source=key)=>Object.defineProperty(local,key,{get:()=>env[source]});
    if(name==='dothrow') {
        local.simpleonames = obj => env.resolve('simpleonames')(obj);
        local.moduleProjectileHit = mon => nativeState.extensionAttackMonster?.(mon,'projectile',false);
    }
    if(name==='detect') {
        expose('heroDisplayGlyph');
        local.beginObjectDetection = () => {
            if (!env.extensionTypes?.groups.object.length) return;
            const previous = env.detectedObjectTypes;
            env.detectedObjectTypes = new Map();
            return () => { env.detectedObjectTypes = previous; };
        };
        const mapObject = local.map_object;
        local.map_object = (ptr, show) => {
            if (env.detectedObjectTypes && show) {
                const obj = nativeState.nativeRecords.record('struct obj',env.address(ptr));
                env.detectedObjectTypes.set(`${obj.ox},${obj.oy}`, obj.otyp);
            }
            return mapObject(ptr,show);
        };
    }
    if(name==='mkmaze') expose('selectTeleportSquare');
    if(name==='invent' || name==='pickup') expose('corpseMenuNames');
    if(name==='mkobj') {
        expose('builderInventoryMerge');
        local.extensionMonster = index => env.extensionTypes?.find('monster',index);
    }
    if(name==='pickup') {
        expose('extensionBox');
        expose('extensionObjectType');
        expose('notifyPickup', 'extensionPickup');
        expose('notifyContainer', 'extensionUseObject');
    }
    if(name==='sp_lev') {
        local.extensionTypeIndex=(group,p)=>p&&env.extensionTypes?.find(group,env.memory.readString(p))?.cIndex;
        expose('builderEntity');
        // Ported callbacks use the current C scope after the builder returns.
        // Native callbacks already close over their own env.
        local.deferBuilderClose = function (close, ...args) {
            if (this === C) close = withCEnvironment.bind(null, C, close);
            return env.deferBuilderClose?.(close, ...args);
        };
    }
    if(['display','pickup','shk','invent','dothrow'].includes(name))expose('objectGlyph');
    if (name === 'shk') {
        local.glyphInfoSize = ctypes.size('struct glyphinfo');
        local.map_glyphinfo = (...args) => env.resolve('map_glyphinfo')(...args);
    }
    if(name==='display' || name==='detect')
        local.extensionGlyphIndex=(group,index)=>env.extensionTypes?.find(group,index)?.baseIndex ?? index;
    if(name==='detect') expose('extensionBox');
    if(name==='display'){
        env.heroDisplayGlyph = () => initializeDisplay(local).heroDisplayGlyph();
        local.isVaultGuard = mon => ctypes.getField('struct monst', env.address(mon), 'isgd', 'unsigned int');
        expose('extensionReflection');
        expose('refreshReflections');
        if(env.extensionTableLengths.has(env.requireGlobal('mons')))local.extensionMonsterColor=(x,y,glyphIndex)=>
            env.extensionTypes?.monsterColor(x,y,glyphIndex);
    }
    if(nativeMode&&name==='display')local.nativeEnvironment=environment;
    if(nativeMode&&name==='display')connectNativeDisplayWindows(environment,local,schema);
    if(nativeMode&&name==='dungeon')connectNativeDungeonWindows(environment,local,schema);
    // The portable bridges use the measured read/write transport directly.
    if(nativeMode)local.nativeFieldPlans=compileNativeFieldPlans(environment,schema,ctypes);
    if(nativeMode)local.nativeAddressRngCaller=(provider,file,line,caller)=>recordNativeRngCaller(provider===local?services:provider,file,line,caller);
    if(nativeMode){local.nativeFixedProvider=true;local.nativeOwner=nativeState;local.nativeModuleName=name;local.stackSave=()=>nativeState.depth?undefined:transport.stackSave();local.stackRestore=saved=>{if(saved!==undefined)transport.stackRestore(saved);};}
    const execution={ready:false,namespace:null,context:null,scope:null};
    if(nativeMode)local.nativeAddressNamespaceReady=(namespace,context,scope)=>{
        execution.namespace=namespace;execution.context=context;execution.scope=scope;
        // The module has just filled its tables. Rewinding to an earlier checkpoint must not clear them.
        tables.forEach((row,i)=>environment.memory.rememberCommandStatic?.(backings[i],ctypes.size(row.type)));
    };
    const pointerArguments=new Map();
    const nativeArgument=(key,index,value)=>{
        let plan=pointerArguments.get(key);
        if(!plan){const source=schema.functionTypes?.[key];if(!source)throw new Error('Missing MKOBJ native prototype '+key);plan=parseCPrototype(source).parameters.map(type=>{type=ctypes.canonical(type);return{pointer:type.includes('*'),text:/char\s*\*/.test(type)};});pointerArguments.set(key,plan);}
        return plan[index]?.pointer?(typeof value==='string'&&plan[index].text?services.literal(value):environment.address(value)):value;
    };
    let nativeInitialized=false;
    let factoryEnvironment;
    if(only)for(const key of only)if(typeof namespace[key]!=='function')throw new Error('Unknown address adapter export '+name+'.'+key);
    const calls=new Map();
    const bind=key=>{if(calls.has(key))return calls.get(key);const rawCall=(...args)=>{
        for(let i=0;i<args.length;i++)if(args[i]){const address=args[i].address;if(address!==undefined)args[i]=address;}
        prepareNativeAddressText(name,key,args,services);
        // The native MKOBJ public entries receive addresses, not record carriers.
        if(name==='mkobj'){const prototype=schema.functionTypes?.[key];if(!prototype)throw new Error('Missing MKOBJ native prototype '+key);const match=prototype.match(/\((.*)\)$/);if(!match)throw new Error('Unknown MKOBJ native prototype '+key);const params=match[1].split(',').map(type=>ctypes.canonical(type.trim()));args=args.map((value,i)=>params[i]?.includes('*')?(typeof value==='string'&&/char\s*\*/.test(params[i])?services.literal(value):environment.address(value)):value);}
        if(pair[2]==='layout')return bridge(local,layout,key,...args);
        if(pair[2]==='factory'){factoryEnvironment??=bridge(local,layout,namespace);return factoryEnvironment.nativeNamespace?factoryEnvironment.nativeNamespace[key](...args):withCEnvironment(factoryEnvironment,namespace[key],...args);}
        return bridge(local,key,...args);
    };
    let started=false;
    const pointerResult=(name==='cmd'||name==='sp_lev')&&schema.sourceReturns[key]?.includes('*');
    function canRunNative(arity){
        return call.nativeValuesEntry&&execution.ready&&nativeState.depth>0
            &&(!execution.scope||execution.scope.services===local)&&arity===call.nativeValuesEntry.length;
    }
    function runNative(args){
        const value=call.nativeValuesEntry(...args);
        return pointerResult?BigInt(value??0):value;
    }
    const call=(...args)=>{
        if(canRunNative(args.length))return runNative(args);
        if(!started){environment.startModule(name);started=true;}
        if(!nativeMode){
            const saved=transport.stackSave();
            try{return nativeState.boundary(rawCall,...args);}finally{transport.stackRestore(saved);}
        }
        const saved=nativeState.depth?undefined:transport.stackSave();
        nativeState.enter();
        try{
            if(!nativeInitialized&&pair[2]==='factory'){
                factoryEnvironment??=bridge(local,layout,namespace);
                execution.ready=Boolean(execution.namespace);
                nativeInitialized=execution.ready;
            }
            if(canRunNative(args.length))return runNative(args);
            if(!nativeInitialized){
                const value=nativeState.boundary(rawCall,...args);
                nativeInitialized=true;
                execution.ready=Boolean(execution.namespace);
                return value;
            }
            return rawCall(...args);
        }finally{
            try{nativeState.leave();}finally{if(saved!==undefined)transport.stackRestore(saved);}
        }
    };
    call.nativeState=nativeState;
    call.nativeDirect=true;
    if(nativeMode){const entry=bindNativeAddressEntry(name,key,execution,nativeState,local,call,nativeArgument);if(entry){Object.assign(entry,{nativeState,nativeDirect:true,nativePrepared:true,nativeAddressExecution:true,nativeExecutionState:execution});call.nativeValuesEntry=entry;}}
    calls.set(key,call);return call;};
    const wrappers=Object.fromEntries(Object.entries(namespace).filter(([key,fn])=>typeof fn==='function'&&(!only||only.includes(key))&&!/StaticInitializers$/.test(key)&&(!schema.functionTypes||Object.hasOwn(schema.functionTypes,key))).map(([key])=>[key,bind(key)]));
    environment.register(name,wrappers,local);
    for(const[key,call]of Object.entries(wrappers))nativeState.functions.set(key,call);
    // Only the module's other public functions can become deferred calls.
    environment.deferFunctions(name,Object.fromEntries(Object.keys(namespace).filter(fn=>Object.hasOwn(publicFunctions.functions,fn)&&typeof namespace[fn]==='function'&&!Object.hasOwn(wrappers,fn)).map(fn=>[fn,bind(fn)])));
    return{
        services:local,layout:keys,nativeExecution:execution,
        expose:names=>{for(const key of names)if(typeof namespace[key]!=='function')throw new Error('Unknown '+name+' export '+key);const extra=Object.fromEntries(names.map(key=>[key,bind(key)]));environment.extend(name,extra);for(const[key,call]of Object.entries(extra))nativeState.functions.set(key,call);},
        unresolved:()=>Object.keys(schema.dependencies??{}).filter(fn=>{try{resolve(fn);return false;}catch{return true;}}),
        limitation:'Adapter transport only until the complete game dependency closure and original component tests pass.',
    };
}
