// Persistent NetHack 5 regions are gas clouds. Keep their native table and roster order.
import {
    refId, entityLink, entityNumber, decodeNativeText, encodeNativeText, nativeLevel
} from './livesnap-state.js';

const monsterId = id => 'monster:' + id;
const monsterNumber = id => entityNumber(id,'monster');
const cloudSymbol = damage => damage ? 'poison cloud' : 'cloud';
const messages = [['enterMessage','enter_msg'],['leaveMessage','leave_msg']];
// A wire rectangle {lowX, lowY, highX, highY} in the C members lx, ly, hx, hy (with an optional prefix).
export function rect(native,prefix='',source){
    const row={};
    for(const [key,field] of [['lowX','lx'],['lowY','ly'],['highX','hx'],['highY','hy']]){
        if(source)native[prefix+field]=source[key]??0;
        else row[key]=native[prefix+field];
    }
    return row;
}
export function exportRegions(env, entities, ordering, inactive) {
    const regionState = env.enableRegion().context;
    for (let i = 0; i < regionState.svn.n_regions; i++) {
        const cloud = regionState.gr.regions[i], id = 'region:' + (i+1);
        if (cloud.inside_f !== regionState.INSIDE_GAS_CLOUD || cloud.expire_f !== regionState.EXPIRE_GAS_CLOUD)
            throw Error('Unsupported Livesnap region callback');
        const damage = cloud.arg.a_int;
        const region = {id, kind:'gas cloud', rectangles:cloud.rects.map(box=>rect(box)),
            attachment:cloud.attach_2_u ? {kind:'hero'} : cloud.attach_2_m ?
                {kind:'monster', monster:entityLink('monsters',monsterId(cloud.attach_2_m))} : {kind:'none'},
            displaySymbol:cloudSymbol(damage), damage,
            monsterRosterCapacity:inactive ? cloud.n_monst : cloud.max_monst};
        for (const [key,field] of messages)
            if (cloud[field]) region[key]=decodeNativeText(env.memory.readString(Number(cloud[field])));
        if (cloud.ttl !== -1n) region.expirationMove = String(regionState.svm.moves + cloud.ttl);
        if (cloud.player_flags & regionState.REG_HERO_INSIDE) region.heroInside = true;
        if (!(cloud.player_flags & regionState.REG_NOT_HEROS)) region.blamedOnHero = true;
        if (cloud.visible) region.visible = true;
        if (cloud.n_monst) region.monstersInside = cloud.monsters.slice(0,cloud.n_monst).map(monsterId);
        (entities.regions ??= {})[id] = region;
        (ordering.regions ??= []).push(id);
    }
}

export function importRegions(env, level) {
    const regionState = env.enableRegion().context, ids = level.ordering.regions ?? [];
    const capacity = level.regionAllocationCapacity ?? ids.length;
    regionState.gm.max_regions = capacity;
    regionState.gr.regions = capacity ? env.memory.calloc(capacity, regionState.pointerSize) : 0;
    regionState.svn.n_regions = ids.length;
    for (const [i,id] of ids.entries()) {
        const row = level.entities.regions[id], rects = row.rectangles;
        const count = rects.length, roster = row.monstersInside ?? [];
        const rosterCapacity = row.monsterRosterCapacity ?? roster.length;
        const address = env.memory.calloc(count, regionState.rectSize);
        const rectangles = regionState.rectArray(address, count);
        rects.forEach((box,j)=>rect(rectangles[j],'',box));
        const cloud = regionState.region(env.invoke('create_region', address,count));
        env.services.free(address);
        cloud.attach_2_u = Number(row.attachment.kind === 'hero');
        const target = refId(row.attachment.monster);
        if (target != null) cloud.attach_2_m = monsterNumber(target);
        for (const [key,field] of messages)
            if (row[key]!=null) cloud[field]=env.memory.cstring(encodeNativeText(row[key]));
        if (row.expirationMove != null) cloud.ttl = BigInt(row.expirationMove) - regionState.svm.moves;
        cloud.inside_f = regionState.INSIDE_GAS_CLOUD;
        cloud.expire_f = regionState.EXPIRE_GAS_CLOUD;
        cloud.player_flags = (row.heroInside ? regionState.REG_HERO_INSIDE : 0) | (row.blamedOnHero ? 0 : regionState.REG_NOT_HEROS);
        cloud.n_monst = roster.length;
        cloud.max_monst = rosterCapacity;
        if (cloud.max_monst) cloud.monsters = env.memory.calloc(cloud.max_monst, regionState.unsignedSize);
        for (const [j,mon] of roster.entries()) cloud.monsters[j] = monsterNumber(mon);
        cloud.arg.a_int = row.damage;
        cloud.visible = Number(!!row.visible);
        cloud.glyph = regionState.cmap_to_glyph(row.damage ? regionState.S_poisoncloud : regionState.S_cloud);
        regionState.gr.regions[i] = cloud;
    }
}

function planeKind(globals, here) {
    const topology = globals.svd.dungeon_topology;
    for (const [dest,kind] of [[topology.d_water_level,'water bubbles'],[topology.d_air_level,'air clouds']]) {
        if (here.dnum === dest.dnum && here.dlevel === dest.dlevel) return kind;
    }
}

export function exportBubbles(env, inactive) {
    const globals = env.globals, kind = planeKind(globals, globals.u.uz);
    if (!kind) return;
    const x = globals.svx, y = globals.svy, bubbles = {}, order = [];
    const state = {kind, bounds:{lowX:x.xmin+1, highX:x.xmax-1, lowY:y.ymin+1, highY:y.ymax-1}, bubbles, order};
    const steering = !inactive && Number(env.memory.view.getBigUint64(env.requireGlobal('mkmaze.hero_bubble'), true));
    for (let bubble = globals.svb.bbubbles; bubble; bubble = bubble.next) {
        if (bubble.cons) throw Error('Cannot save a moving plane bubble');
        const id = 'bubble:' + (order.length + 1), width = bubble.bm[0], height = bubble.bm[1];
        order.push(id);
        bubbles[id] = {id, origin:[bubble.x,bubble.y], velocity:{dx:bubble.dx, dy:bubble.dy}, width, height,
            rows:Array.from({length:height}, (_,i) => bubble.bm[i+2]), extensions:{}};
        if (kind === 'water bubbles' && Number(bubble) === steering) state.heroSteeringBubble = id;
    }
    return state;
}

export function importBubbles(env, wire) {
    const state = wire.waterLevel, [dnum,dlevel] = nativeLevel(env,wire.levelId);
    const globals = env.globals, kind = planeKind(globals, {dnum,dlevel});
    if (!kind || !state) return;
    const views = env.views, order = state.order ?? [], registry = state.bubbles;
    const steering = state.heroSteeringBubble;
    const {lowX,highX,lowY,highY} = state.bounds;
    const x = globals.svx, y = globals.svy;
    x.xmin = lowX-1; x.xmax = highX+1; y.ymin = lowY-1; y.ymax = highY+1;
    globals.gw.wportal = 0; // movebubbles locates the portal in the restored trap chain.
    let previous = 0, head = 0, heroBubble = 0;
    for (const id of order) {
        const row = registry[id], [bx,by] = row.origin;
        const bubble = views.allocate('struct bubble');
        bubble.x = bx; bubble.y = by;
        bubble.dx = row.velocity.dx; bubble.dy = row.velocity.dy;
        bubble.bm[0] = row.width; bubble.bm[1] = row.height;
        row.rows.forEach((bits,i) => { bubble.bm[i+2] = bits; });
        bubble.prev = previous;
        if (previous) previous.next = bubble;
        else head = bubble;
        if (id === steering) heroBubble = Number(bubble);
        previous = bubble;
    }
    globals.svb.bbubbles = head;
    globals.ge.ebubbles = previous;
    env.transport.storePointer(env.requireGlobal('mkmaze.hero_bubble'), heroBubble);
}
