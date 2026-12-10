import { decodeNativeText, encodeNativeText, enumIndex, gameGlobals } from './livesnap-state.js';
import { createNativeRecordViews } from './native/record-views.js';

export function resolveBranchLevel(env, owner, id) {
    const definition = env.extensions.installed.definitions.get(owner);
    const index = definition?.levels.findIndex(level => level.id === id) ?? -1;
    if (index < 0) throw TypeError('Unknown branch level ' + id);
    const topology = gameGlobals(env)('svd').dungeon_topology;
    return {dnum: topology.d_sokoban_dnum, dlevel: definition.levels.length - index};
}

export function resolvePlace(env, owner, id) {
    const place = typeof id === 'string' && /^dungeon:(\d+):(\d+)$/.exec(id);
    const dest = place ? {dnum: Number(place[1]), dlevel: Number(place[2])} : resolveBranchLevel(env, owner, id);
    const G=gameGlobals(env);
    if (dest.dnum >= G('svn').n_dgns || dest.dlevel < 1 || dest.dlevel > G('svd').dungeons[dest.dnum].num_dunlevs)
        throw TypeError('Unknown dungeon place ' + id);
    return dest;
}

function checkLanding(at) {
    if (at !== undefined && !(Array.isArray(at) && at.length === 2 && at.every(Number.isInteger) &&
        at[0] >= 1 && at[0] < 80 && at[1] >= 0 && at[1] < 21)) throw TypeError('Invalid transfer landing');
}

export const pendingTransferExtension = 'org.nethack.pending-hero-transfer';

export function readPendingTransfer(env) {
    const {dnum, dlevel, at} = env.pendingExtensionTransfer;
    const message = gameGlobals(env)('gd').dfr_post_msg;
    return {place: `dungeon:${dnum}:${dlevel}`, ...(at && {at: at.slice()}),
        ...(message && {message: decodeNativeText(env.memory.readString(message))})};
}

export function installPendingTransfer(env, saved) {
    const {place, at, message} = saved;
    if (!env.extensions?.installed || typeof place !== 'string' || !/^dungeon:\d+:\d+$/.test(place)
        || (message !== undefined && typeof message !== 'string')
        || Object.keys(saved).some(key => !['place', 'at', 'message'].includes(key)))
        throw TypeError('Invalid pending hero transfer');
    checkLanding(at);
    env.pendingExtensionTransfer = {...resolvePlace(env, undefined, place), at: at?.slice()};
    if (message !== undefined)
        gameGlobals(env)('gd').dfr_post_msg = env.resolve('dupstr')(env.services.literal(encodeNativeText(message)));
}

export function extensionTransfer(env) {
    const G = gameGlobals(env), views = createNativeRecordViews(env);
    const hero = G('u', 'struct you'), level = G('svl').level;
    const call = (name, ...args) => env.resolve(name)(...args);
    function transfer(owner, id, message, at) {
        const dest = resolvePlace(env,owner,id);
        if (dest.dnum === hero.uz.dnum && dest.dlevel === hero.uz.dlevel)
            throw TypeError('Cannot transfer to current level');
        if (typeof message !== 'string') throw TypeError('Invalid transfer message');
        checkLanding(at);
        if (env.pendingExtensionTransfer) return false;
        env.transport.scoped(() => {
            const z = views.record('struct d_level', env.transport.stackAlloc(env.ctypes.size('struct d_level')));
            Object.assign(z, dest);
            call('schedule_goto', Number(z), 0, 0, message ? env.services.literal(encodeNativeText(message)) : 0);
        });
        env.pendingExtensionTransfer = {...dest, at: at?.slice()};
        return true;
    }
    env.finishExtensionTransfer = () => {
        const pending = env.pendingExtensionTransfer;
        env.pendingExtensionTransfer = undefined;
        if (!pending?.at || hero.uz.dnum !== pending.dnum || hero.uz.dlevel !== pending.dlevel) return;
        let [x, y] = pending.at;
        if (level.monsters[x][y] || (level.locations[x][y].typ < enumIndex('terrain', 'door') && !env.extensionWaterSupport(x, y))) {
            const found = env.transport.scoped(() => {
                const near = views.record('struct nhcoord', env.transport.stackAlloc(env.ctypes.size('coord')));
                if (call('enexto', Number(near), x, y, 0)) return [near.x, near.y];
            });
            if (!found) {
                call('impossible', env.services.literal('extension hero transfer could not use its requested landing'));
                return;
            }
            [x, y] = found;
        }
        const oldX = hero.ux, oldY = hero.uy;
        call('u_on_newpos', x, y);
        call('newsym', oldX, oldY);
        call('newsym', x, y);
        call('vision_recalc', 0);
    };
    return transfer;
}
