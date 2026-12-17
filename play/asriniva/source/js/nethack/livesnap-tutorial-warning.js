import { gameGlobals } from './livesnap-state.js';

export function transferTutorialWarning(env, completed) {
    const L = gameGlobals(env)('gl').luacore;
    const turn = env.peekLuaGlobal(L, 'tutorial_turn');
    const index = turn?.prototype?.upvalues?.findIndex(slot => slot.name === 'tutorial_events');
    const events = turn?.upvalues?.[index]?.value;
    if (!events?.rawset) throw Error('Missing NetHack tutorial events');
    const hunger = events.values.get(1n);
    if (hunger !== undefined && !hunger?.rawget) throw Error('Unexpected tutorial hunger event');
    if (completed && hunger) events.rawset(1n, null);
    return completed || hunger === undefined;
}
