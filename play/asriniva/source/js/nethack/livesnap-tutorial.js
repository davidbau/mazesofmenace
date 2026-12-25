// The tutorial sequesters the original character until the return level change.
import { transferHero } from './livesnap-hero.js';
import { transferVitality, transferDiscoveries } from './livesnap-world.js';
import { entityLink, ruleset, invalid } from './livesnap-state.js';

export function transferTutorialSuspension(env, saved, actors) {
    const globals=env.globals, gg=globals.gg, views=env.views;
    const importing=saved!==undefined;
    if (!importing && !gg.gmst_stored) return null;
    const wire=saved??{moves:String(gg.gmst_moves),objectDiscoveries:[],eggKnowledge:{},monsterVitality:{}};
    const count=globals.svd.disco.length, species=env.vitalityCount;
    if (importing) {
        gg.gmst_stored=1;
        gg.gmst_moves=BigInt(wire.moves);
        gg.gmst_ubak=env.memory.calloc(1,env.ctypes.size('struct you'));
        gg.gmst_disco=env.memory.calloc(count,env.ctypes.size('short'));
        gg.gmst_mvitals=env.memory.calloc(species,env.ctypes.size('struct mvitals'));
    }
    const disco=views.array('short',env.address(gg.gmst_disco),count);
    transferDiscoveries(wire.objectDiscoveries,disco,importing);
    const vitals=views.array('struct mvitals',env.address(gg.gmst_mvitals),species);
    transferVitality(env,vitals,wire,wire,importing);
    const hero=transferHero(env,saved?.hero,actors,gg);
    if (!importing) {
        hero.inventory=actors.suspendedInventory;
        hero.equipment=equipmentFor(hero.inventory,actors.globalEntities.objects);
        wire.hero=hero;
    }
    return wire;
}

const {objectWornMask, monsterAggregateFlags} = ruleset.bitsets;
const maskFor = names => objectWornMask.flags.reduce((mask, flag) =>
    names.includes(flag.key) ? mask | BigInt(flag.value) : mask, 0n);
const heroSlots = new Map(Object.entries(ruleset.bitsets.heroEquipmentSlots).map(([slot,names]) => [maskFor(names),slot]));
const heroMask = [...heroSlots.keys()].reduce((mask,bits) => mask | bits, 0n);
const equipmentMask = heroMask | maskFor(monsterAggregateFlags);

// The tutorial retains only the worn bits. Both heroes use the same slot rules.
function equipmentFor(inventory,objects) {
    const equipment = {};
    let used = 0n;
    for (const id of inventory ?? []) {
        if (!objects?.[id]) invalid('inventory object '+id);
        const mask = BigInt(objects[id].wornMask) & equipmentMask;
        if (!mask) continue;
        const slot = heroSlots.get(mask);
        if (!slot) invalid('hero equipment mask for '+id);
        if (used & mask) throw TypeError('Competing Livesnap hero equipment for '+slot);
        used |= mask;
        equipment[slot] = entityLink('objects',id);
    }
    return equipment;
}

export function transferTutorialWarning(env, completed) {
    const lua = env.globals.gl.luacore;
    const turn = env.peekLuaGlobal(lua, 'tutorial_turn');
    const index = turn?.prototype?.upvalues?.findIndex(slot => slot.name === 'tutorial_events');
    const events = turn?.upvalues?.[index]?.value;
    if (!events?.rawset) throw Error('Missing NetHack tutorial events');
    const hunger = events.values.get(1n);
    if (hunger !== undefined && !hunger?.rawget) throw Error('Unexpected tutorial hunger event');
    if (completed && hunger) events.rawset(1n, null);
    return completed || hunger === undefined;
}

const callbacks=[
    ['commandBefore','cmd_before','tutorial command filter','tutorial_cmd_before'],
    ['levelEnter','level_enter','tutorial enter','tutorial_enter'],
    ['levelLeave','level_leave','tutorial leave','tutorial_leave'],
    ['endTurn','end_turn','tutorial turn','tutorial_turn'],
];

export function transferCallbacks(env,saved) {
    const lua=env.globals.gl.luacore, literal=env.services.literal;
    const call=(name,...args)=>env.resolve(name)(lua,...args);
    const vars=env.peekLuaGlobal(lua,'nh_lua_variables');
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
