import { gameGlobals } from './livesnap-state.js';
import { createNativeRecordViews } from './native/record-views.js';

function planeKind(G, here) {
    const topology = G('svd').dungeon_topology;
    for (const [dest,kind] of [[topology.d_water_level,'water bubbles'],[topology.d_air_level,'air clouds']]) {
        if (here.dnum === dest.dnum && here.dlevel === dest.dlevel) return kind;
    }
}

export function readBubbles(env, inactive) {
    const G = gameGlobals(env), kind = planeKind(G, G('u', 'struct you').uz);
    if (!kind) return;
    const x = G('svx'), y = G('svy'), bubbles = {}, order = [];
    const state = {kind, bounds:{lowX:x.xmin+1, highX:x.xmax-1, lowY:y.ymin+1, highY:y.ymax-1}, bubbles, order};
    const steering = !inactive && Number(env.memory.view.getBigUint64(env.requireGlobal('mkmaze.hero_bubble'), true));
    for (let b = G('svb').bbubbles; b; b = b.next) {
        if (b.cons) throw Error('Cannot save a moving plane bubble');
        const id = 'bubble:' + (order.length + 1), width = b.bm[0], height = b.bm[1];
        order.push(id);
        bubbles[id] = {id, origin:[b.x,b.y], velocity:{dx:b.dx, dy:b.dy}, width, height,
            rows:Array.from({length:height}, (_,i) => b.bm[i+2]), extensions:{}};
        if (kind === 'water bubbles' && Number(b) === steering) state.heroSteeringBubble = id;
    }
    return state;
}

export function writeBubbles(env, wire) {
    const state = wire.waterLevel, ledger = wire.identity.ledger;
    const G = gameGlobals(env), kind = planeKind(G, {
        dnum:env.resolve('ledger_to_dnum')(ledger), dlevel:env.resolve('ledger_to_dlev')(ledger)
    });
    if (!kind && !state) return;
    if (state?.kind !== kind || !state) throw Error('Missing or misplaced Livesnap plane bubble state');
    const views = createNativeRecordViews(env), order = state.order ?? [], registry = state.bubbles;
    const steering = state.heroSteeringBubble;
    if (order.length !== Object.keys(registry).length || order.some((id,i) => id !== 'bubble:' + (i+1)) ||
        (steering && (kind !== 'water bubbles' || !order.includes(steering)))) throw Error('Invalid plane bubble order or steering');
    const {lowX,highX,lowY,highY} = state.bounds;
    // setup_waterlevel uses the same inclusive movement bounds on Air and Water.
    if (lowX !== 4 || highX !== 77 || lowY !== 2 || highY !== 19) throw Error('Invalid plane bubble bounds');
    const x = G('svx'), y = G('svy');
    x.xmin = lowX-1; x.xmax = highX+1; y.ymin = lowY-1; y.ymax = highY+1;
    G('gw').wportal = 0; // movebubbles locates the portal in the restored trap chain.
    let previous = 0, head = 0, heroBubble = 0;
    for (const id of order) {
        const row = registry[id];
        if (row?.id !== id || row.rows.length !== row.height || row.rows.some(bits => bits >= 2**row.width))
            throw Error('Invalid plane bubble ' + id);
        const [bx,by] = row.origin;
        if (bx < lowX || bx > highX - row.width + 1 || by < lowY || by > highY - row.height + 1)
            throw Error('Plane bubble outside movement bounds: ' + id);
        const b = views.record('struct bubble', env.memory.calloc(1,env.ctypes.size('struct bubble')));
        b.x = bx; b.y = by;
        b.dx = row.velocity.dx; b.dy = row.velocity.dy;
        b.bm[0] = row.width; b.bm[1] = row.height;
        row.rows.forEach((bits,i) => { b.bm[i+2] = bits; });
        b.prev = previous;
        if (previous) previous.next = b;
        else head = b;
        if (id === steering) heroBubble = Number(b);
        previous = b;
    }
    G('svb').bbubbles = head;
    G('ge').ebubbles = previous;
    env.transport.storePointer(env.requireGlobal('mkmaze.hero_bubble'), heroBubble);
}
