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
    const vars=!saved && env.peekLuaGlobal(L,'nh_lua_variables');
    const inspect=vars?.rawget && !vars.metatable;
    const top=inspect ? undefined : call('lua_gettop'), counts=env.requireGlobal('nhcb_counts');
    // hack.h: the consecutive NHCORE_ENTER_TUTORIAL and NHCORE_LEAVE_TUTORIAL slots.
    const gates=env.requireGlobal('nhlua.nhcore_call_available')+5, memory=env.memory;
    const data={callbacks:{}};
    try {
        if (!inspect) call('lua_getglobal',literal('nh_lua_variables'));
        for(const [i,[key,event,label,fn]] of callbacks.entries()){
            let found=false;
            if (inspect) {
                const table=vars.values.get('_CB_'+event);
                if (table?.rawget && table.values.size) {
                    if (table.values.size!==1 || !table.values.has(fn) || table.values.get(fn)===false)
                        throw Error('Unsupported NetHack Lua callback in '+event);
                    found=true;
                }
            } else if(call('lua_getfield',-1,literal('_CB_'+event))===5){
                call('lua_pushnil');
                while(call('lua_next',-2)){
                    const at=call('lua_type',-2)===4 && call('lua_tolstring',-2,0);
                    if(!at||memory.readString(Number(at))!==fn||!call('lua_toboolean',-1))
                        throw Error('Unsupported NetHack Lua callback in '+event);
                    found=true;
                    call('lua_settop',-2);
                }
            }
            if (!inspect) call('lua_settop',-2);
            if(Number(found)!==memory.view.getInt32(counts+i*4,true))throw Error('Inconsistent Lua callback count for '+event);
            if(!saved){
                if(found)data.callbacks[key]=[label];
                continue;
            }
            const handlers=saved.callbacks[key]??[];
            if(handlers.length>1||(handlers.length&&handlers[0]!==label))throw Error('Unknown Lua handler for '+key);
            if(found!==Boolean(handlers.length)){
                call('lua_getglobal',literal('nh'));
                call('lua_getfield',-1,literal('callback'));
                call('lua_pushstring',literal(event));
                call('lua_pushstring',literal(fn));
                if(found)call('lua_pushboolean',1);
                if(call('lua_pcallk',found?3:2,0,0,0,0)!==0)throw Error('Lua callback registration failed for '+event);
                call('lua_settop',-2);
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
    } finally {if (!inspect) call('lua_settop',top);}
}
