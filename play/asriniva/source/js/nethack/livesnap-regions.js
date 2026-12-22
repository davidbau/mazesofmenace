// Persistent NetHack 5 regions are gas clouds. Keep their native table and roster order.
import { writeNumber, refId, entityLink, snap, entityNumber, invalidState, decodeNativeText, encodeNativeText } from './livesnap-state.js';

const monsterId = id => 'monster:' + id;
const monsterNumber = id => entityNumber(id,'monster') || invalidState('gas cloud monster ID');
const cloudSymbol = damage => damage ? 'poison cloud' : 'cloud';
const messages = [['enterMessage','enter_msg'],['leaveMessage','leave_msg']];
export function rect(c,prefix='',source,label='rectangle coordinate'){
    const row={};
    for(const [key,field] of [['lowX','lx'],['lowY','ly'],['highX','hx'],['highY','hy']]){
        if(source)writeNumber(c,prefix+field,source[key]??0,label);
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
        if (cloud.visible) {
            region.visible = true;
            if (!inactive && !env.viewClouds?.includes(env.memory.live.get(cloud.address)))
                region.extensions = {[snap.pendingCloud]:{pending:true}};
        }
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
    const deferred = [];
    for (const [i,id] of ids.entries()) {
        const row = level.entities.regions[id], rects = row?.rectangles;
        if (id !== 'region:' + (i+1) || row?.id !== id ||
            row.displaySymbol !== cloudSymbol(row.damage) || row.damage > 0x7fffffff ||
            rects.length > 0x7fff)
            invalidState('gas cloud');
        const n = rects.length, roster = row.monstersInside ?? [];
        const rosterCapacity = row.monsterRosterCapacity ?? roster.length;
        if (rosterCapacity < roster.length || rosterCapacity > 0x7fff)
            invalidState('region roster capacity');
        const address = env.memory.calloc(n, r.rectSize);
        const rectangles = r.rectArray(address, n);
        rects.forEach((q,j)=>rect(rectangles[j],'',q,'gas cloud coordinate'));
        const cloud = r.region(env.invoke('create_region', address,n));
        env.services.free(address);
        cloud.attach_2_u = Number(row.attachment.kind === 'hero');
        const target = refId(row.attachment.monster) ?? row.extensions?.[snap.absentMonster]?.monster;
        if (target != null) cloud.attach_2_m = monsterNumber(target);
        for (const [key,field] of messages) if (row[key]!=null) {
            if (row[key].includes('\0')) invalidState('gas cloud message');
            cloud[field]=env.memory.cstring(encodeNativeText(row[key]));
        }
        if (row.expirationMove != null) {
            const remaining = BigInt(row.expirationMove) - r.svm.moves;
            if (remaining === -1n || BigInt.asIntN(64, remaining) !== remaining)
                invalidState('region expiration');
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
        if (row.extensions?.[snap.pendingCloud]) deferred.push(cloud);
        else cloud.visible = Number(!!row.visible);
        cloud.glyph = r.cmap_to_glyph(row.damage ? r.S_poisoncloud : r.S_cloud);
        r.gr.regions[i] = cloud;
    }
    return deferred;
}

// Native lr_types order (dungeon.h). Coordinates have already been made absolute by levregion_add.
export const pendingRegionTypes = ['stair-down','stair-up','portal','branch','teleport','teleport-up','teleport-down'];
const corners = ['x1','y1','x2','y2'];

export function transferPendingRegions(env,G,saved) {
    const regions=saved?.regions ?? [], count=saved?regions.length:G.gn.num_lregions;
    if (!count) return;
    const size=env.ctypes.size('lev_region'), views=env.views;
    const base=saved?env.memory.calloc(count,size):Number(G.gl.lregions);
    for (let i=0;i<count;i++) {
        const p=views.record('lev_region',base+i*size);
        if (saved) {
            const row=regions[i];
            p.rtype=pendingRegionTypes.indexOf(row.type);
            p.padding=row.padding??0;
            p.in_islev=p.del_islev=1;
            for (const [j,k] of corners.entries()) {
                p.inarea[k]=row.region[j];
                p.delarea[k]=row.exclude?.[j]??-1;
            }
            if (row.name!==undefined) p.rname.str=env.memory.cstring(encodeNativeText(row.name));
        } else {
            const row={type:pendingRegionTypes[p.rtype],region:corners.map(k=>p.inarea[k])};
            const exclude=corners.map(k=>p.delarea[k]);
            if (exclude.some(n=>n!==-1)) row.exclude=exclude;
            if (p.padding) row.padding=p.padding;
            if (p.rname.str) row.name=decodeNativeText(env.memory.readString(Number(p.rname.str)));
            regions.push(row);
        }
    }
    if (!saved) return {regions};
    G.gl.lregions=base;
    G.gn.num_lregions=count;
}
