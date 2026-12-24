// Persistent NetHack 5 regions are gas clouds. Keep their native table and roster order.
import {
    refId, entityLink, entityNumber, decodeNativeText, encodeNativeText, nativeLevel
} from './livesnap-state.js';

const monsterId = id => 'monster:' + id;
const monsterNumber = id => entityNumber(id,'monster');
const cloudSymbol = damage => damage ? 'poison cloud' : 'cloud';
const messages = [['enterMessage','enter_msg'],['leaveMessage','leave_msg']];
// A wire rectangle {lowX, lowY, highX, highY} in the C members lx, ly, hx, hy (with an optional prefix).
export function rect(c,prefix='',source){
    const row={};
    for(const [key,field] of [['lowX','lx'],['lowY','ly'],['highX','hx'],['highY','hy']]){
        if(source)c[prefix+field]=source[key]??0;
        else row[key]=c[prefix+field];
    }
    return row;
}
export function readRegions(env, entities, ordering, inactive) {
    const r = env.enableRegion().context;
    for (let i = 0; i < r.svn.n_regions; i++) {
        const cloud = r.gr.regions[i], id = 'region:' + (i+1);
        if (cloud.inside_f !== r.INSIDE_GAS_CLOUD || cloud.expire_f !== r.EXPIRE_GAS_CLOUD)
            throw Error('Unsupported Livesnap region callback');
        const damage = cloud.arg.a_int;
        const region = {id, kind:'gas cloud', rectangles:cloud.rects.map(r=>rect(r)),
            attachment:cloud.attach_2_u ? {kind:'hero'} : cloud.attach_2_m ?
                {kind:'monster', monster:entityLink('monsters',monsterId(cloud.attach_2_m))} : {kind:'none'},
            displaySymbol:cloudSymbol(damage), damage,
            monsterRosterCapacity:inactive ? cloud.n_monst : cloud.max_monst};
        for (const [key,field] of messages)
            if (cloud[field]) region[key]=decodeNativeText(env.memory.readString(Number(cloud[field])));
        if (cloud.ttl !== -1n) region.expirationMove = String(r.svm.moves + cloud.ttl);
        if (cloud.player_flags & r.REG_HERO_INSIDE) region.heroInside = true;
        if (!(cloud.player_flags & r.REG_NOT_HEROS)) region.blamedOnHero = true;
        if (cloud.visible) region.visible = true;
        if (cloud.n_monst) region.monstersInside = cloud.monsters.slice(0,cloud.n_monst).map(monsterId);
        (entities.regions ??= {})[id] = region;
        (ordering.regions ??= []).push(id);
    }
}

export function writeRegions(env, level) {
    const r = env.enableRegion().context, ids = level.ordering.regions ?? [];
    const capacity = level.regionAllocationCapacity ?? ids.length;
    r.gm.max_regions = capacity;
    r.gr.regions = capacity ? env.memory.calloc(capacity, r.pointerSize) : 0;
    r.svn.n_regions = ids.length;
    for (const [i,id] of ids.entries()) {
        const row = level.entities.regions[id], rects = row.rectangles;
        const n = rects.length, roster = row.monstersInside ?? [];
        const rosterCapacity = row.monsterRosterCapacity ?? roster.length;
        const address = env.memory.calloc(n, r.rectSize);
        const rectangles = r.rectArray(address, n);
        rects.forEach((q,j)=>rect(rectangles[j],'',q));
        const cloud = r.region(env.invoke('create_region', address,n));
        env.services.free(address);
        cloud.attach_2_u = Number(row.attachment.kind === 'hero');
        const target = refId(row.attachment.monster);
        if (target != null) cloud.attach_2_m = monsterNumber(target);
        for (const [key,field] of messages)
            if (row[key]!=null) cloud[field]=env.memory.cstring(encodeNativeText(row[key]));
        if (row.expirationMove != null) cloud.ttl = BigInt(row.expirationMove) - r.svm.moves;
        cloud.inside_f = r.INSIDE_GAS_CLOUD;
        cloud.expire_f = r.EXPIRE_GAS_CLOUD;
        cloud.player_flags = (row.heroInside ? r.REG_HERO_INSIDE : 0) | (row.blamedOnHero ? 0 : r.REG_NOT_HEROS);
        cloud.n_monst = roster.length;
        cloud.max_monst = rosterCapacity;
        if (cloud.max_monst) cloud.monsters = env.memory.calloc(cloud.max_monst, r.unsignedSize);
        for (const [j,mon] of roster.entries()) cloud.monsters[j] = monsterNumber(mon);
        cloud.arg.a_int = row.damage;
        cloud.visible = Number(!!row.visible);
        cloud.glyph = r.cmap_to_glyph(row.damage ? r.S_poisoncloud : r.S_cloud);
        r.gr.regions[i] = cloud;
    }
}

function planeKind(G, here) {
    const topology = G.svd.dungeon_topology;
    for (const [dest,kind] of [[topology.d_water_level,'water bubbles'],[topology.d_air_level,'air clouds']]) {
        if (here.dnum === dest.dnum && here.dlevel === dest.dlevel) return kind;
    }
}

export function readBubbles(env, inactive) {
    const G = env.globals, kind = planeKind(G, G.u.uz);
    if (!kind) return;
    const x = G.svx, y = G.svy, bubbles = {}, order = [];
    const state = {kind, bounds:{lowX:x.xmin+1, highX:x.xmax-1, lowY:y.ymin+1, highY:y.ymax-1}, bubbles, order};
    const steering = !inactive && Number(env.memory.view.getBigUint64(env.requireGlobal('mkmaze.hero_bubble'), true));
    for (let b = G.svb.bbubbles; b; b = b.next) {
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
    const state = wire.waterLevel, [dnum,dlevel] = nativeLevel(env,wire.levelId);
    const G = env.globals, kind = planeKind(G, {dnum,dlevel});
    if (!kind || !state) return;
    const views = env.views, order = state.order ?? [], registry = state.bubbles;
    const steering = state.heroSteeringBubble;
    const {lowX,highX,lowY,highY} = state.bounds;
    const x = G.svx, y = G.svy;
    x.xmin = lowX-1; x.xmax = highX+1; y.ymin = lowY-1; y.ymax = highY+1;
    G.gw.wportal = 0; // movebubbles locates the portal in the restored trap chain.
    let previous = 0, head = 0, heroBubble = 0;
    for (const id of order) {
        const row = registry[id], [bx,by] = row.origin;
        const b = views.allocate('struct bubble');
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
    G.svb.bbubbles = head;
    G.ge.ebubbles = previous;
    env.transport.storePointer(env.requireGlobal('mkmaze.hero_bubble'), heroBubble);
}
