import {parseCPrototype} from './prototypes.js';
// Synchronous symbols, globals, initialization and calls for translated C.
// Application declarations and dependency scope are supplied by the provider.
import {address} from './memory.js';
export function createLinker({memory,transport,functions,services,ctypes,prototypes={},withEnvironment,resolveFunction}) {
    const modules=new Map(),owners=new Map(),globals=new Map();
    const deferredFunctions=new Map(),symbolPointers=new Map(),resolvedFunctions=new Map();
    function functionPointer(name,signature,invoke) {
        const previous=symbolPointers.get(name);
        if(previous){if(previous.signature!==signature)throw new Error('Conflicting C function prototype '+name);return previous.id;}
        const callback=invoke??((...args)=>(resolveFunction??resolve)(name)(...args));
        // A named callback can expose its initialized native implementation at
        // the boundary where a game model adopts its stable function identity.
        // Explicit callback overrides keep their own normalization/semantics.
        if(!invoke){
            const nativeEntry=prepare=>{const module=owners.get(name),entry=prepare&&module?start(module):modules.get(module),fn=entry?.namespace[name];return entry?.status==='ready'&&fn?.nativeDirect&&(!entry.prepareArgs||fn.nativePrepared)?fn:undefined;};
            Object.defineProperties(callback,{nativeEntry:{get:()=>nativeEntry(false)},prepareNativeEntry:{value:()=>nativeEntry(true)}});
        }
        const id=functions.functionPointer(callback,signature);
        symbolPointers.set(name,{id,signature});return id;
    }
    function publishFunction(module,name){
        if(name in services)return;
        const entry=modules.get(module),prototype=prototypes[name];
        let direct;
        const invoke=(...args)=>{
            if(direct){
                const result=direct(...args);
                if(result&&typeof result.then==='function')throw new TypeError('C calls must be synchronous');
                return result;
            }
            if(entry.status==='ready'){
                const callback=entry.namespace[name];
                if(typeof callback==='function'&&callback.nativeDirect&&(!entry.prepareArgs||callback.nativePrepared)){
                    direct=callback;
                    const result=callback(...args);
                    if(result&&typeof result.then==='function')throw new TypeError('C calls must be synchronous');
                    return result;
                }
            }
            return invokeEntry(entry,module,name,args);
        };
        Object.defineProperty(invoke,'nativeEntry',{get(){const fn=entry.namespace[name];return fn?.nativeDirect?fn:undefined;}});
        if(prototype)Object.defineProperty(invoke,'address',{get(){
            let parsed;try{parsed=parseCPrototype(prototype);}catch(error){throw new Error('Unknown C function address prototype '+name+': '+error.message);}
            const code=t=>{t=ctypes.canonical(t);if(t.includes('*')||t.includes('['))return'p';if(t==='void')return'v';if(t==='...')throw new Error('Variadic C callback address requires an explicit ABI '+name);if(t==='double')return'd';if(t==='float')return'f';if(t.startsWith('struct ')||t.startsWith('union ')||ctypes.isRecord?.(t))throw new Error('C aggregate callback address requires an explicit ABI '+name);const width=ctypes.size(t);if(![1,2,4,8].includes(width))throw new Error('C extended scalar callback address requires an explicit ABI '+name);return width===8?'j':'i';};
            return functionPointer(name,[parsed.result,...parsed.parameters].map(code).join(''));
        }});
        services[name]=invoke;
    }
    function deferFunctions(module,namespace){for(const [name,callback]of Object.entries(namespace)){const candidates=deferredFunctions.get(name)??new Map();candidates.set(module,callback);deferredFunctions.set(name,candidates);}}
    function resolve(name){
        const resolved=resolvedFunctions.get(name);if(resolved)return resolved;
        if(!owners.has(name)){
            const candidates=deferredFunctions.get(name);
            if(candidates?.size>1)throw new Error('Ambiguous standalone public symbol '+name);
            if(candidates?.size===1){const [module,callback]=candidates.entries().next().value;extend(module,{[name]:callback});}
        }
        const owner=owners.get(name);if(!owner)throw new Error('Unresolved standalone function '+name);const entry=modules.get(owner);
        let direct;
        const invoke=(...args)=>{
            if(direct){
                const result=direct(...args);
                if(result&&typeof result.then==='function')throw new TypeError('C calls must be synchronous');
                return result;
            }
            if(entry.status==='ready'){
                const callback=entry.namespace[name];
                if(typeof callback==='function'&&callback.nativeDirect&&(!entry.prepareArgs||callback.nativePrepared)){
                    direct=callback;
                    const result=callback(...args);
                    if(result&&typeof result.then==='function')throw new TypeError('C calls must be synchronous');
                    return result;
                }
            }
            return invokeEntry(entry,owner,name,args);
        };
        resolvedFunctions.set(name,invoke);return invoke;
    }
    function extend(name,namespace) {
        const entry=modules.get(name);if(!entry)throw new Error('Unknown standalone module '+name);
        const exports=Object.entries(namespace);
        for(const [fn,value]of exports)if(typeof value!=='function'||owners.has(fn))throw new Error('Duplicate or invalid standalone export '+fn);
        for(const [fn,value]of exports){entry.namespace[fn]=value;owners.set(fn,name);publishFunction(name,fn);}
    }
    function register(name,namespace,environment=services,{initialize,dependencies=[],prepareArgs}={}) {
        if(modules.has(name))throw new Error('Duplicate standalone module '+name);
        const exports=Object.entries(namespace).filter(([,v])=>typeof v==='function');
        for(const [fn] of exports)if(owners.has(fn))throw new Error('Ambiguous standalone symbol '+fn);
        const entry={namespace,environment,initialize,dependencies,prepareArgs,status:'registered'};modules.set(name,entry);
        for(const [fn] of exports){owners.set(fn,name);publishFunction(name,fn);}
        return entry;
    }
    function start(name) {
        const entry=modules.get(name);if(!entry)throw new Error('Unresolved standalone module '+name);
        if(entry.status==='ready'||entry.status==='initializing')return entry;
        if(entry.initialize)memory.invalidateCommandRetry?.();
        entry.status='initializing';
        try{for(const dep of entry.dependencies)start(dep);if(entry.initialize)transport.scoped(()=>withEnvironment(entry.environment,entry.initialize));entry.status='ready';return entry;}
        catch(error){entry.status='failed';throw error;}
    }
    function invokeEntry(entry,name,fn,args) {
        if(entry.status!=='ready')start(name);
        const callback=entry.namespace[fn];
        if(typeof callback!=='function')throw new Error('Unknown standalone function '+name+'.'+fn);
        if(callback.nativeDirect&&(!entry.prepareArgs||callback.nativePrepared)){
            const result=callback(...args);
            if(result&&typeof result.then==='function')throw new TypeError('C calls must be synchronous');
            return result;
        }
        return transport.scoped(()=>withEnvironment(entry.environment,callback,...(entry.prepareArgs?entry.prepareArgs(fn,args):args)));
    }
    function call(name,fn,...args) {return invokeEntry(start(name),name,fn,args);}
    function allocateGlobal(name,size,initial) {
        memory.invalidateCommandRetry?.();
        if(globals.get(name)?.address!==undefined)throw new Error('Duplicate standalone global '+name);
        const at=memory.calloc(1,size);if(!at)throw new RangeError('Global allocation failed');
        if(initial) {if(initial.length>size){memory.free(at);throw new RangeError('Global initializer too large');}memory.HEAPU8.set(initial,at);}
        globalSlot(name).address=at;return at;
    }
    function globalSlot(name){
        let slot=globals.get(name);
        if(!slot){slot={address:undefined};globals.set(name,slot);}
        return slot;
    }
    function checkedAddress(slot,name){
        if(slot?.address===undefined)throw new Error('Unresolved standalone global '+name);
        return slot.address;
    }
    const requireGlobal=name=>checkedAddress(globals.get(name),name);
    function bindGlobal(name){
        const slot=globalSlot(name);
        return ()=>checkedAddress(slot,name);
    }
    function linkGlobal(name,pointer) {
        memory.invalidateCommandRetry?.();
        if(globals.get(name)?.address!==undefined)throw new Error('Duplicate standalone global alias '+name);
        globalSlot(name).address=address(pointer);
    }
    return {functionPointer,deferFunctions,resolve,extend,register,start,call,
        allocateGlobal,requireGlobal,bindGlobal,linkGlobal,
        hasFunction:name=>owners.has(name),
        status:()=>Object.fromEntries([...modules].map(([k,v])=>[k,v.status])),
    };
}
