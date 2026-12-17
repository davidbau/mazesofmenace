// Persistent NetHack 5 regions are gas clouds. Keep their native table and roster order.
import { recordViews, snap, entityNumber, invalidState, decodeNativeText, encodeNativeText } from './livesnap-state.js';

const monsterId = id => 'monster:' + id;
const monsterNumber = id => entityNumber(id,'monster') || invalidState('gas cloud monster ID');
const monsterRef = id => ({$ref:'#/entities/monsters/' + monsterId(id)});
const rectangle = r => ({lowX:r.lx, lowY:r.ly, highX:r.hx, highY:r.hy});

export function readRegions(env, entities, ordering, inactive) {
    const r = env.enableRegion().context;
    for (let i = 0; i < r.svn.n_regions; i++) {
        const cloud = r.gr.regions[i], id = 'region:' + (i+1);
        if (cloud.inside_f !== r.INSIDE_GAS_CLOUD || cloud.expire_f !== r.EXPIRE_GAS_CLOUD)
            throw Error('Unsupported Livesnap region callback');
        const damage = cloud.arg.a_int;
        const region = {id, kind:'gas cloud', rectangles:cloud.rects.map(rectangle),
            attachment:cloud.attach_2_u ? {kind:'hero'} : cloud.attach_2_m ?
                {kind:'monster', monster:monsterRef(cloud.attach_2_m)} : {kind:'none'},
            displaySymbol:damage ? 'poison cloud' : 'cloud', damage,
            monsterRosterCapacity:inactive ? cloud.n_monst : cloud.max_monst};
        if (cloud.enter_msg) region.enterMessage = decodeNativeText(env.memory.readString(Number(cloud.enter_msg)));
        if (cloud.leave_msg) region.leaveMessage = decodeNativeText(env.memory.readString(Number(cloud.leave_msg)));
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
    if (capacity < ids.length || capacity > 0x7fffffff || ids.length !== Object.keys(level.entities.regions ?? {}).length)
        invalidState('region table');
    r.gm.max_regions = capacity;
    r.gr.regions = capacity ? env.memory.calloc(capacity, r.pointerSize) : 0;
    r.svn.n_regions = ids.length;
    for (const [i,id] of ids.entries()) {
        const row = level.entities.regions[id];
        if (id !== 'region:' + (i+1) || row?.id !== id ||
            row.displaySymbol !== (row.damage ? 'poison cloud' : 'cloud')) invalidState('gas cloud');
        const n = row.rectangles.length, roster = row.monstersInside ?? [];
        const rosterCapacity = row.monsterRosterCapacity ?? roster.length;
        if (row.enterMessage?.includes('\0') || row.leaveMessage?.includes('\0'))
            throw Error('Unrepresentable Livesnap gas cloud message');
        if (row.damage > 0x7fffffff || n > 0x7fff || row.rectangles.some(q =>
            Object.values(q).some(value => value < -32768 || value > 32767)))
            throw Error('Unrepresentable Livesnap gas cloud');
        if (rosterCapacity < roster.length || rosterCapacity > 0x7fff)
            invalidState('region roster capacity');
        const address = env.memory.calloc(n, r.rectSize);
        const rectangles = r.rectArray(address, n);
        for (const [j,q] of row.rectangles.entries())
            Object.assign(rectangles[j], {lx:q.lowX, ly:q.lowY, hx:q.highX, hy:q.highY});
        const cloud = r.region(env.resolve('create_region')(address,n));
        env.services.free(address);
        cloud.attach_2_u = Number(row.attachment.kind === 'hero');
        if (row.attachment.kind === 'monster') cloud.attach_2_m = monsterNumber(row.attachment.monster.$ref.split('/').at(-1));
        else if (row.extensions?.[snap.absentMonster]) cloud.attach_2_m = monsterNumber(row.extensions[snap.absentMonster].monster);
        if (row.enterMessage != null) cloud.enter_msg = env.memory.cstring(encodeNativeText(row.enterMessage));
        if (row.leaveMessage != null) cloud.leave_msg = env.memory.cstring(encodeNativeText(row.leaveMessage));
        if (row.expirationMove != null) {
            const remaining = BigInt(row.expirationMove) - r.svm.moves;
            if (remaining === -1n || BigInt.asIntN(64, remaining) !== remaining)
                throw Error('Unrepresentable Livesnap region expiration');
            cloud.ttl = remaining;
        }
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

// Native lr_types order (dungeon.h). Coordinates have already been made absolute by levregion_add.
export const pendingRegionTypes = ['stair-down','stair-up','portal','branch','teleport','teleport-up','teleport-down'];
const corners = ['x1','y1','x2','y2'];

export function readPendingRegions(env,G) {
    const count = G('gn').num_lregions;
    if (!count) return;
    const base = Number(G('gl').lregions), size = env.ctypes.size('lev_region'), views = recordViews(env);
    const regions = Array.from({length:count}, (_,i) => {
        const p = views.record('lev_region',base + i*size);
        const region = corners.map(k=>p.inarea[k]), exclude = corners.map(k=>p.delarea[k]);
        return {type:pendingRegionTypes[p.rtype], region,
            ...(!exclude.every(n=>n===-1) && {exclude}), ...(p.padding && {padding:p.padding}),
            ...(p.rname.str && {name:decodeNativeText(env.memory.readString(Number(p.rname.str)))})};
    });
    return {regions};
}

export function installPendingRegions(env,G,{regions}) {
    const size = env.ctypes.size('lev_region'), base = env.memory.calloc(regions.length,size);
    const views = recordViews(env);
    for (const [i,row] of regions.entries()) {
        const p = views.record('lev_region',base + i*size);
        p.rtype = pendingRegionTypes.indexOf(row.type);
        p.padding = row.padding ?? 0;
        p.in_islev = p.del_islev = 1;
        for (const [j,k] of corners.entries()) {
            p.inarea[k] = row.region[j];
            p.delarea[k] = row.exclude?.[j] ?? -1;
        }
        if (row.name !== undefined) p.rname.str = env.memory.cstring(encodeNativeText(row.name));
    }
    G('gl').lregions = base;
    G('gn').num_lregions = regions.length;
}
