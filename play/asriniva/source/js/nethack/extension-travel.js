import { decodeNativeText, encodeNativeText, gameGlobals } from './livesnap-state.js';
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

const sameLevel = (a,b) => a.dnum === b.dnum && a.dlevel === b.dlevel;

export function readPendingTransfer(env) {
    const {dnum, dlevel, at} = env.pendingExtensionTransfer;
    const message = gameGlobals(env)('gd').dfr_post_msg;
    return {place: `dungeon:${dnum}:${dlevel}`, ...(at && {at: at.slice()}),
        ...(message && {message: decodeNativeText(env.memory.readString(message))})};
}

export function installPendingTransfer(env, saved) {
    const {place, at, message} = saved;
    const G = gameGlobals(env), {uz, utolev} = G('u','struct you');
    if (!env.extensions?.installed || place !== `dungeon:${utolev.dnum}:${utolev.dlevel}` || sameLevel(uz, utolev)
        || (message !== undefined && (typeof message !== 'string' || message.includes('\0')))
        || Object.keys(saved).some(key => !['place', 'at', 'message'].includes(key)))
        throw TypeError('Invalid pending hero transfer');
    checkLanding(at);
    env.pendingExtensionTransfer = {...resolvePlace(env, undefined, place), at: at?.slice()};
    if (message !== undefined)
        G('gd').dfr_post_msg = env.resolve('dupstr')(env.services.literal(encodeNativeText(message)));
}

export function extensionTransfer(env) {
    const G = gameGlobals(env), views = createNativeRecordViews(env);
    const hero = G('u', 'struct you');
    const call = (name, ...args) => env.resolve(name)(...args);
    function transfer(owner, id, message, at) {
        const dest = resolvePlace(env,owner,id);
        if (sameLevel(dest, hero.uz))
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
        if (!pending?.at || !sameLevel(pending, hero.uz)) return;
        let [x, y] = pending.at;
        if (!env.canLandAt(x, y)) {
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
