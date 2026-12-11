import {createServiceForwarder} from '../../c-runtime/service-scope.js';
import {createNativeAddressFields} from '../native/address-fields.js';
import {createNativeAddressNamespace} from '../native/address/cmd.js';
import * as CAdapter from '../../c-runtime/adapter-factories.js';
import * as Crt from '../../c-runtime/adapter-memory.js';
// Typed live-memory/callback ABI for original CMD JS bodies.
import {withCEnvironment} from '../../c-runtime/context.js';
import abi from '../command-abi.json' with {type:'json'};
import records from '../records.json' with {type:'json'};
const {schema} = abi;
export function createCmdEnvironment(services,layout,namespace) {
    for(const[k,v]of Object.entries({pointerSize:8,longSize:8,vaListSize:8,intSize:4,charSigned:1,littleEndian:1}))
        if(layout[k]!==v)throw Error('Review changed CMD ABI: '+k);
    const ptr=v=>{return CAdapter.exactAddress(v,"CMD pointer exceeds exact address range",false);};
    const {env,types,memory,type,decode,kinds}=CAdapter.createScalarAdapter(services,layout,schema,ptr,{profile:"signed-enum",errors:["Review CMD scalar type ","Review CMD cell type ","Review CMD field "]});
    env.menuTabSeparated = () => memory().getUint8(env.iflags + records.records.instance_flags.fields.menu_tab_sep.offset);
    env.global=name=>{const g=schema.globals.find(g=>g.name===name);if(!g)throw Error('Review CMD global '+name);return env.cell(env[name],g.canonical);};
    const initialized=new Set();
    const array=t=>{const dims=[...t.matchAll(/\[(\d+)\]/g)].map(m=>Number(m[1]));return dims.length?{base:t.replace(/\[\d+\]/g,''),dims}:null;};
    const typeSize=t=>{const a=array(t);return a?typeSize(a.base)*a.dims.reduce((n,v)=>n*v,1):t.includes('*')?8:env.sizes[t]??({char:1,'signed char':1,'unsigned char':1,short:2,'unsigned short':2,int:4,'unsigned int':4,long:8,'unsigned long':8})[t];};
    const fill=(at,t,value)=>{const a=array(t);if(a){const count=a.dims[0],sub=a.dims.length===1?a.base:a.base.replace(/\(\*\)/,'(*'+a.dims.slice(1).map(n=>'['+n+']').join('')+')')+(a.base.includes('(*)')?'':a.dims.slice(1).map(n=>'['+n+']').join('')),step=typeSize(sub);if(a.base==='char'&&a.dims.length===1&&typeof value==='number'){const heap=services.heap();heap.set(heap.slice(value,value+count),at);return;}for(let i=0;i<count;i++)fill(at+i*step,sub,value?.[i]??0);return;}const record=Object.entries(schema.schema).find(([name,row])=>row.ctype===t);if(record){record[1].fields.forEach((field,i)=>{const p=env.field(at,record[0],field.name);if(Object.values(schema.schema).some(row=>row.ctype===field.canonical)||field.canonical.includes('['))fill(p.address,field.canonical,value?.[i]??0);else p.value=value?.[i]??0;});return;}env.cell(at,t).value=value??0;};
    env.fillArray=fill;
    env.functionPointer=name=>{const fn=services.functionPointers[name];if(!fn)throw Error('Review CMD function pointer '+name);return ptr(fn());};
    env.functionPointer.nativeAddress=true;
    schema.backings.forEach((row,i)=>{if(!row.name.includes('.')){const at=ptr(services.global(schema.globals.length+i));Object.defineProperty(env,row.name,{value:at});if(!(services.referenceData&&schema.publicData.includes(row.name)))fill(at,row.type,namespace.initializers[row.name](env));}});
    env.staticData=(owner,name,initializer)=>{const key=owner+'.'+name,index=schema.backings.findIndex(row=>row.name===key),row=schema.backings[index];if(index<0)throw Error('Review CMD local static '+key);const at=ptr(services.global(schema.globals.length+index));if(!initialized.has(key)){fill(at,row.type,initializer());services.initializedStatic?.(at,typeSize(row.type));initialized.add(key);}return at;};
    env.variadic=(site,...args)=>{const entry=schema.variadics[site];if(!entry||entry.site!==site)throw Error('Review CMD varargs site');return services['var'+site](...args);};
    env.callProc=(fn,prototype,...args)=>{const i=schema.callbackTypes.indexOf(prototype);if(i<0)throw Error("Review CMD callback prototype "+prototype);if(prototype==='int (void)'&&fn?.nativeCommandFunction&&fn.nativeState===services.nativeOwner)return fn(...args);return services.nativeOwner?services.nativeOwner.boundary(services["call"+i],fn,...args):services["call"+i](fn,...args);};
    env.callProc.nativeAddress=true;
    env.nativeWindowCall=(field,prototype)=>{
        const i=schema.callbackTypes.indexOf(prototype);if(i<0)throw Error('Review CMD native window prototype '+prototype);
        const dispatch=services.nativeCommandWindowDispatch;
        if(dispatch?.owner===services.nativeOwner&&typeof dispatch?.bind==='function')return dispatch.bind(field,prototype);
        return (fn,...args)=>services['call'+i](fn,...args);
    };
    if(services.nativeOwner){env.nativeFields=createNativeAddressFields(env,services,schema,decode,ptr);
        const commandFunctions=services.nativeCommandFunctions;
        if(commandFunctions?.owner===services.nativeOwner&&typeof commandFunctions?.view==='function'){
            let index=0;for(const [kind,row]of Object.entries(schema.schema))for(const field of row.fields){
                if(kind==='ext_func_tab'&&field.name==='ef_funct'){
                    const read=env.nativeFields.readers[index];env.nativeFields.readers[index]=at=>commandFunctions.view(read(at));
                }index++;
            }
        }
        env.nativeNamespace=createNativeAddressNamespace(env);}
    return env;
}
// Runtime scope only: no source CMD algorithm or data.
const cmdStates=new WeakMap();
export function initializeCmd(services,layout,namespace){
 let state=cmdStates.get(services.nativeFixedProvider ? services : services.moduleKey);
 if(!state){
  state={services};
  const forwarding=services.nativeFixedProvider ? services : createServiceForwarder(state);
  state.env=createCmdEnvironment(forwarding,layout,namespace);
  cmdStates.set(services.nativeFixedProvider ? services : services.moduleKey,state);
 }
 return state.env;
}
export function callCmd(services,layout,namespace,name,...args){
 const env=initializeCmd(services,layout,namespace),state=cmdStates.get(services.nativeFixedProvider ? services : services.moduleKey),previous=state.services;
 if(typeof namespace[name]!=='function')throw Error('Unknown original CMD function '+name);
 state.services=services;
 try{
  const stack=services.stackSave();
  try{
   const typed=args.map((v,i)=>{const t=schema.sourceParameters[name][i].canonical;return t==='long'?env.i64(v):t==='unsigned long'?env.u64(v):env.ptr(v);});
   const result=env.nativeNamespace?env.nativeNamespace[name](...typed):withCEnvironment(env,namespace[name],...typed);
   return schema.sourceReturns[name].includes('*')?BigInt(result??0):result;
  }finally{services.stackRestore(stack);}
 }finally{state.services=previous;}
}
