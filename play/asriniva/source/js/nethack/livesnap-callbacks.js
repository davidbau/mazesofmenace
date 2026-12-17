import { gameGlobals } from './livesnap-state.js';

const callbacks=[
    ['commandBefore','cmd_before','tutorial command filter','tutorial_cmd_before'],
    ['levelEnter','level_enter','tutorial enter','tutorial_enter'],
    ['levelLeave','level_leave','tutorial leave','tutorial_leave'],
    ['endTurn','end_turn','tutorial turn','tutorial_turn'],
];

export function transferCallbacks(env,saved) {
    const L=gameGlobals(env)('gl').luacore, literal=env.services.literal;
    const call=(name,...args)=>env.resolve(name)(L,...args);
    const vars=env.peekLuaGlobal(L,'nh_lua_variables');
    if(!vars?.rawget || vars.metatable)throw Error('Expected NetHack Lua variables');
    const counts=env.requireGlobal('nhcb_counts');
    // hack.h: the consecutive NHCORE_ENTER_TUTORIAL and NHCORE_LEAVE_TUTORIAL slots.
    const gates=env.requireGlobal('nhlua.nhcore_call_available')+5, memory=env.memory;
    const data={callbacks:{}};
    for(const [i,[key,event,label,fn]] of callbacks.entries()){
        const handlers=vars.values.get('_CB_'+event);
        const found=Boolean(handlers?.rawget && handlers.values.size);
        if(found && (handlers.values.size!==1 || !handlers.values.has(fn) || handlers.values.get(fn)===false))
            throw Error('Unsupported NetHack Lua callback in '+event);
        if(Number(found)!==memory.view.getInt32(counts+i*4,true))throw Error('Inconsistent Lua callback count for '+event);
        if(!saved){
            if(found)data.callbacks[key]=[label];
            continue;
        }
        const requested=saved.callbacks[key]??[];
        if(requested.length>1||(requested.length&&requested[0]!==label))throw Error('Unknown Lua handler for '+key);
        if(found!==Boolean(requested.length)){
            const top=call('lua_gettop');
            try {
                call('lua_getglobal',literal('nh'));
                call('lua_getfield',-1,literal('callback'));
                call('lua_pushstring',literal(event));
                call('lua_pushstring',literal(fn));
                if(found)call('lua_pushboolean',1);
                if(call('lua_pcallk',found?3:2,0,0,0,0)!==0)throw Error('Lua callback registration failed for '+event);
            } finally {call('lua_settop',top);}
        }
    }
    if(saved){
        const enabled=Number(saved.tutorialTransitionAvailable!==false);
        memory.view.setInt8(gates,enabled);
        memory.view.setInt8(gates+1,enabled);
    } else {
        const enabled=memory.view.getInt8(gates);
        if(enabled!==memory.view.getInt8(gates+1))throw Error('Inconsistent tutorial transition gates');
        if(!enabled)data.tutorialTransitionAvailable=false;
    }
    return data;
}
