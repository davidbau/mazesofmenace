import { gameGlobals } from './livesnap-state.js';

export function transferTutorialWarning(env, completed) {
    const L = gameGlobals(env)('gl').luacore;
    const call = (name, ...args) => env.resolve(name)(L, ...args);
    if (completed === undefined) {
        const turn = env.peekLuaGlobal(L, 'tutorial_turn');
        const index = turn?.prototype?.upvalues?.findIndex(slot => slot.name === 'tutorial_events');
        const events = turn?.upvalues?.[index]?.value;
        if (events?.rawget) {
            const hunger = events.values.get(1n);
            if (hunger === undefined || hunger?.rawget) return hunger === undefined;
        }
    }
    const top = call('lua_gettop');
    try {
        call('lua_getglobal', env.services.literal('tutorial_turn'));
        for (let index = 1; ; index++) {
            const name = call('lua_getupvalue', -1, index);
            if (!name) throw Error('Missing NetHack tutorial events');
            if (env.memory.readString(name) === 'tutorial_events') break;
            call('lua_settop', -2);
        }
        if (call('lua_type', -1) !== 5) throw Error('Expected NetHack tutorial event table');
        const kind = call('lua_rawgeti', -1, 1);
        if (kind !== 0 && kind !== 5) throw Error('Unexpected tutorial hunger event');
        call('lua_settop', -2);
        if (completed === true && kind === 5) {
            call('lua_pushnil');
            call('lua_rawseti', -2, 1);
            return true;
        }
        if (completed === false && kind === 0) throw Error('Missing initial tutorial hunger event');
        return kind === 0;
    } finally {
        call('lua_settop', top);
    }
}
