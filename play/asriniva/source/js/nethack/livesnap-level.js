import { readBubbles } from './livesnap-bubbles.js';
import { readRegions } from './livesnap-regions.js';
import { decodeNativeText, encodeNativeText, enumIndex, enumKey, gameGlobals, savedLedger } from './livesnap-state.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { createNativeRecordViews } from './native/record-views.js';

export const engravingBytesExtension = 'org.nethack.engraving-text-bytes';
const visibleTextKeys = ['actualText','rememberedText','pristineText'];
const recoverableTextKeys = ['recoverableText','recoverableRememberedText'];
function engravingText(row, key) {
    if (row[key].includes('\0')) throw TypeError('Invalid Livesnap engraving text containing NUL');
    const bytes = row.extensions?.[engravingBytesExtension]?.[key];
    return bytes ? bytes.map(b => String.fromCharCode(b)).join('') : encodeNativeText(row[key]);
}
export function validateEngravingBytes(row) {
    const fields = row.extensions[engravingBytesExtension];
    if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length)
        throw TypeError('Invalid Livesnap engraving text bytes');
    for (const [key,bytes] of Object.entries(fields)) {
        if ((!visibleTextKeys.includes(key) && !recoverableTextKeys.includes(key)) || typeof row[key] !== 'string'
            || !Array.isArray(bytes) || !bytes.every(b=>Number.isInteger(b) && b>0 && b<=255))
            throw TypeError('Invalid Livesnap engraving text bytes');
        const raw = engravingText(row,key);
        if (decodeNativeText(raw)!==row[key] || encodeNativeText(row[key])===raw)
            throw TypeError('Invalid Livesnap engraving text bytes');
    }
    for (const [i,key] of recoverableTextKeys.entries())
        if (row[key]!=null && !engravingText(row,key).endsWith(engravingText(row,visibleTextKeys[i])))
            throw TypeError('Invalid recoverable engraving text '+row.id);
}
function recordEngravingText(row,key,raw) {
    const value = row[key] = decodeNativeText(raw);
    if (value.includes('\uFFFD') && encodeNativeText(value)!==raw)
        ((row.extensions??={})[engravingBytesExtension]??={})[key]=Array.from(raw,ch=>ch.charCodeAt(0));
}

function readTerrainFlags(typ,flags,column){
    const wall=typ>=1&&typ<=12, secret=typ===14, door=typ===23, bridge=typ===19||typ===34;
    let used=0;
    function bit(key,mask){used|=mask;column(key,!!(flags&mask),false);}
    if(wall||secret){used|=7;column('wallMode',flags&7,null);}
    if(typ===0||wall||typ===13||typ===22){bit('wallNonDiggable',8);bit('wallNonPassable',16);}
    if(door||secret){
        if(door) {
            const kinds={0:'doorway',1:'broken',2:'open',4:'closed',8:'locked'};
            used|=15;column('doorState',kinds[flags&15],null);
        } else {used|=8;column('doorState',flags&8?'locked':null,null);}
        bit('doorTrapped',16);
    }
    if(bridge){used|=31;column('drawbridgeDirection',enumKey('drawbridgeDirection',flags&3),null);
        column('drawbridgeSubstrate',enumKey('drawbridgeSubstrate',flags&28),null);}
    if(typ===28){bit('fountainLooted',1);bit('fountainWarned',2);}
    if(typ===30){bit('sinkLootedPudding',1);bit('sinkLootedDishwasher',2);bit('sinkLootedRing',4);}
    if(typ===13){bit('treeLooted',1);bit('treeSwarmReleased',2);}
    if(typ===29)bit('throneLooted',1);
    if(typ===31)bit('graveEmpty',1);
    if(typ===27){used|=3;column('ladderDirection',flags&3?enumKey('ladderDirection',flags&3):null,null);}
    if(typ===33){used|=24;column('iceOrigin',flags&24?enumKey('iceOrigin',flags&24):null,null);}
    if(typ===32){
        const align=['unaligned','chaotic','neutral',null,'lawful'][flags&7];
        if(!align)throw Error('Unsupported altar alignment '+flags);
        used|=7;column('altarAlignment',align,null);bit('altarShrine',8);bit('altarSanctum',16);
    }
    column('terrainTransitionResidue',flags&~used,0);
    return used;
}

const bits=Object.entries({wallNonDiggable:8,wallNonPassable:16,doorTrapped:16,fountainLooted:1,fountainWarned:2,
    sinkLootedPudding:1,sinkLootedDishwasher:2,sinkLootedRing:4,treeLooted:1,treeSwarmReleased:2,
    throneLooted:1,graveEmpty:1,altarShrine:8,altarSanctum:16});
const doors={doorway:0,broken:1,open:2,closed:4,locked:8};

const terrainFormats=[];
function writeTerrainFlags(typ,val,booleans=bits){
    let format=terrainFormats[typ];
    if(!format){
        const fields=new Set(), required=[];
        // Non-default fields at zero flags encode real choices, including north and moat.
        const mask=readTerrainFlags(typ,0,(key,value,zero)=>{
            fields.add(key);
            if(value!==zero)required.push(key);
        });
        format=terrainFormats[typ]={fields,mask,required};
    }
    function named(key,mask){
        if(!format.fields.has(key))throw TypeError('Invalid Livesnap terrain field '+key);
        return mask;
    }
    const residue=val('terrainTransitionResidue',0);
    if(residue & format.mask)throw TypeError('Terrain transition residue overlaps named terrain flags');
    for(const key of format.required)
        if(val(key)==null)throw TypeError('Missing Livesnap '+key);
    const door=val('doorState');
    if(door && typ!==23 && (typ!==14 || door!=='locked'))
        throw TypeError('Invalid door state for Livesnap terrain');
    let flags=residue;
    const wallMode=val('wallMode');
    if(wallMode!=null)flags|=named('wallMode',wallMode);
    for(const [key,mask] of booleans)if(val(key,false))flags|=named(key,mask);
    if(door)flags|=doors[door];
    for(const key of ['drawbridgeDirection','drawbridgeSubstrate','ladderDirection','iceOrigin']){
        const value=val(key);
        if(value)flags|=named(key,enumIndex(key,value));
    }
    const alignment=val('altarAlignment');
    if(alignment)flags|=named('altarAlignment',{unaligned:0,chaotic:1,neutral:2,lawful:4}[alignment]);
    return flags;
}

export function readSavedTerrain(typ,flags){
    const state={terrain:enumKey('terrain',typ)};
    readTerrainFlags(typ,flags,(key,value,zero)=>{if(value!==zero)state[key]=value;});
    return state;
}

export function writeSavedTerrain(state){
    const typ=enumIndex('terrain',state.terrain);
    return [typ,writeTerrainFlags(typ,(key,zero)=>state[key]??zero)];
}

const orientedTerrain=typ=>(typ>=1&&typ<=12)||typ===14||typ===19||typ===22||typ===23||typ===34;

const mapColumns=grid=>Array.from({length:80},(_,x)=>grid[x]);

export function readMap(level, lastSeen) {
    const width=80,height=21, columns={},memory={};
    const tiles=mapColumns(level.locations), seen=mapColumns(lastSeen);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
        const tile=tiles[x][y], i=y*width+x, typ=tile.typ, flags=tile.flags;
        const secret=typ===14;
        function column(key,value,zero,group=columns){
            if(value===zero)return;
            (group[key]??=new Array(width*height).fill(zero))[i]=value;
        }
        column('terrain',enumKey('terrain',typ),'stone');
        if(orientedTerrain(typ))column('orientation',tile.horizontal?'horizontal':'vertical',null);
        else if(typ===28)column('fountainBlessed',!!tile.horizontal,false);
        else if(typ===31)column('graveDisturbed',!!tile.horizontal,false);
        else if(tile.horizontal)column('orientation','horizontal',null);
        readTerrainFlags(typ,flags,column);
        column(secret?'arborealSecretDoor':'digDownAllowed',!!tile.candig,false);
        column('lit',!!tile.lit,false);column('wasLit',!!tile.waslit,false);
        column('seenDirections',tile.seenv,0);column('roomEdge',!!tile.edge,false);
        if(tile.roomno>=3)column('room','room:'+(tile.roomno-3),null);
        else if(tile.roomno)column('roomMembershipSearch',enumKey('roomMembershipSearch',tile.roomno),null);
        const last=seen[x][y];
        column('lastSeenTerrain',last<0?'stone':enumKey('terrain',last),'stone',memory);
        (memory.rememberedGlyph??=[]).push(glyphRecord(tile.glyph));
    }
    return {width,height,cellOrder:'row-major-yx',columns,memory};
}

export function writeMap(level, lastSeen, map) {
    if (map.width !== 80 || map.height !== 21 || map.cellOrder !== 'row-major-yx')
        throw Error('Unsupported NetHack map dimensions or cell order');
    const booleans=bits.filter(([key])=>map.columns[key]);
    const tiles=mapColumns(level.locations), seen=mapColumns(lastSeen);
    for(let y=0;y<21;y++)for(let x=0;x<80;x++){
        const j=80*y+x,tile=tiles[x][y];
        const val=(key,zero)=>map.columns[key]?.[j]??zero;
        const typ=enumIndex('terrain',val('terrain','stone'));
        tile.typ=typ;
        const orientation=val('orientation');
        if((orientation==null && orientedTerrain(typ)) || (orientation && (typ===28 || typ===31)) || (orientation==='vertical' && !orientedTerrain(typ))
            || (val('fountainBlessed') && typ!==28) || (val('graveDisturbed') && typ!==31))
            throw TypeError('Invalid orientation for Livesnap terrain');
        tile.horizontal=Number(orientation==='horizontal'||val('fountainBlessed',false)||val('graveDisturbed',false));
        tile.flags=writeTerrainFlags(typ,val,booleans);
        if(val(typ===14?'digDownAllowed':'arborealSecretDoor',false)) throw TypeError('Invalid digging flag for Livesnap terrain');
        tile.candig=Number(val(typ===14?'arborealSecretDoor':'digDownAllowed',false));
        tile.lit=Number(val('lit',false));tile.waslit=Number(val('wasLit',false));
        tile.seenv=val('seenDirections',0);tile.edge=Number(val('roomEdge',false));
        const room=val('room');
        if(room && val('roomMembershipSearch'))throw TypeError('Conflicting Livesnap room membership');
        tile.roomno=room?Number(room.slice(5))+3:
            val('roomMembershipSearch')?enumIndex('roomMembershipSearch',val('roomMembershipSearch')):0;
        if(room && (tile.roomno<3 || room!=='room:'+(tile.roomno-3)))throw TypeError('Invalid Livesnap tile room ID');
        seen[x][y]=enumIndex('terrain',map.memory.lastSeenTerrain?.[j]??'stone');
        tile.glyph=glyphNumber(map.memory.rememberedGlyph?.[j]??{kind:'unexplored'});
    }
}

export const levelFlags={hasShop:'has_shop',hasVault:'has_vault',hasZoo:'has_zoo',hasCourt:'has_court',
    hasMorgue:'has_morgue',hasBeehive:'has_beehive',hasBarracks:'has_barracks',hasTemple:'has_temple',
    hasSwamp:'has_swamp',noTeleport:'noteleport',hardFloor:'hardfloor',noMagicMapping:'nommap',
    heroMemory:'hero_memory',shortSightedMonsters:'shortsighted',graveyard:'graveyard',sokobanRules:'sokoban_rules',
    maze:'is_maze_lev',cavernous:'is_cavernous_lev',arboreal:'arboreal',hasTown:'has_town',wizardBones:'wizard_bones',
    corridorMaze:'corrmaze',randomMonsterGeneration:'rndmongen',deathDrops:'deathdrops',noAutoSearch:'noautosearch',
    fumaroles:'fumaroles',stormy:'stormy'};
const rect=(c,prefix='')=>({lowX:c[prefix+'lx'],lowY:c[prefix+'ly'],highX:c[prefix+'hx'],highY:c[prefix+'hy']});
const dest=c=>({area:rect(c),exclusionArea:rect(c,'n')});

const exclusionTypes=['down stair','up stair','portal','branch','teleport','up teleport','down teleport','monster generation'];
const engravingTypes=['none','dust','engraving','burn','mark','blood','headstone'];

export const cemeteryBytesExtension = 'org.nethack.cemetery-text-bytes';
export function readCemetery(env,head,extensions,id){
    const entries=[];
    for(let p=head;p;p=p.next){
        const row={deathDatetime:env.memory.readString(p.when.address),position:[p.frpx,p.frpy],...(p.bonesknown&&{known:true})};
        for(const [key,field] of [['who',p.who],['deathReason',p.how]]){
            const raw=env.memory.readString(field.address);
            row[key]=decodeNativeText(raw);
            if(row[key].includes('\uFFFD') && encodeNativeText(row[key])!==raw)
                (extensions[cemeteryBytesExtension]??={})[id+':'+entries.length+':'+key]=Array.from(raw,ch=>ch.charCodeAt(0));
        }
        entries.push(row);
    }
    return entries;
}

export function writeCemetery(env,entries,extensions,id){
    const views=createNativeRecordViews(env);
    let head=0;
    for(let i=(entries?.length??0)-1;i>=0;i--){
        const row=entries[i], p=views.record('struct cemetery',env.memory.calloc(1,env.ctypes.size('struct cemetery')));
        for(const [field,key] of [[p.who,'who'],[p.how,'deathReason'],[p.when,'deathDatetime']]){
            const raw=extensions?.[cemeteryBytesExtension]?.[id+':'+i+':'+key];
            const bytes=raw ? String.fromCharCode(...raw) : encodeNativeText(row[key]);
            if(bytes.length>=field.length)throw Error('Livesnap cemetery text exceeds its native field');
            env.memory.writeString(field.address,bytes);
        }
        [p.frpx,p.frpy]=row.position;
        p.bonesknown=Number(!!row.known);p.next=head;head=p;
    }
    return head;
}

export function writeLevelFeatures(env,wire) {
    const G=gameGlobals(env),V=createNativeRecordViews(env);
    const make=(type,extra=0)=>V.record(type,env.memory.calloc(1,env.ctypes.size(type)+extra));
    let head=0;
    for(const row of (wire.entities.shopDamage??[]).toReversed()){
        const damage=make('struct damage');
        damage.when=BigInt(row.createdMove);
        damage.cost=BigInt(row.repairCost);
        [damage.place.x,damage.place.y]=row.position;
        [damage.typ,damage.flags]=writeSavedTerrain(row.originalTerrain);
        damage.next=head;head=damage;
    }
    G('svl').level.damagelist=head;
    G('svl').level.bonesinfo=writeCemetery(env,wire.entities.cemetery,wire.extensions,wire.levelId);
    head=0;
    for(const row of (wire.exclusions??[]).toReversed()){
        const p=make('struct exclusion_zone'),r=row.rectangle;
        p.zonetype=exclusionTypes.indexOf(row.type);
        if(p.zonetype<0)throw Error('Unknown exclusion '+row.type);
        p.lx=r.lowX;p.ly=r.lowY;p.hx=r.highX;p.hy=r.highY;
        p.next=head;head=p;
    }
    G('sve').exclusion_zones=head;
    head=0;
    for(const id of (wire.ordering.traps??[]).toReversed()){
        const row=wire.entities.traps[id],p=make('struct trap');
        [p.tx,p.ty]=row.position;p.ttyp=enumIndex('trap',row.type);
        p.tseen=Number(!!row.seen);p.once=Number(!!row.triggeredOnce);p.madeby_u=Number(!!row.madeByHero);
        if(row.destinationLevel){
            const ledger=savedLedger(env,row.destinationLevel);
            p.dst.dnum=env.resolve('ledger_to_dnum')(ledger);p.dst.dlevel=env.resolve('ledger_to_dlev')(ledger);
        }
        if(row.type==='teleportation trap')[p.launch.x,p.launch.y]=row.destinationPosition??[-1,-1];
        if(row.type==='rolling boulder trap'){
            [p.launch.x,p.launch.y]=row.launchPosition;
            [p.vl.v_launch2.x,p.vl.v_launch2.y]=row.secondaryLaunchPosition;
        }
        if(row.adjacentPitMask)p.vl.v_conjoined=row.adjacentPitMask;
        if(row.noteIndex)p.vl.v_tnote=row.noteIndex;
        p.ntrap=head;head=p;
    }
    G('gf').ftrap=head;
    head=0;
    for(const id of (wire.ordering.engravings??[]).toReversed()){
        const row=wire.entities.engravings[id];
        const visible=visibleTextKeys.map(key=>engravingText(row,key));
        const recoverable=[row.recoverableText==null?visible[0]:engravingText(row,'recoverableText'),
            row.recoverableRememberedText==null?visible[1]:engravingText(row,'recoverableRememberedText'),visible[2]];
        const size=Math.max(...recoverable.map(v=>v.length))+1;
        const p=make('struct engr',3*size),base=p.address+env.ctypes.size('struct engr');
        p.engr_alloc=3*size;p.engr_szeach=size;
        [p.engr_x,p.engr_y]=row.position;p.engr_time=BigInt(row.completionMove);p.engr_type=engravingTypes.indexOf(row.type);
        p.guardobjects=Number(!!row.guardsObjects);p.nowipeout=Number(!!row.wipeproof);
        p.eread=Number(!!row.read);p.erevealed=Number(!!row.revealed);
        for(const [i,text] of recoverable.entries()){
            if(!text.endsWith(visible[i]))throw Error('Invalid recoverable engraving text '+id);
            const at=base+i*size;
            env.memory.writeString(at,text);
            p.engr_txt[i]=at+text.length-visible[i].length;
        }
        p.nxt_engr=head;head=p;
    }
    env.transport.storePointer(env.requireGlobal('head_engr'),env.address(head));
}

export function readCurrentLevel(env, ruleset, identity, inactive = false) {
    const G=gameGlobals(env), V=createNativeRecordViews(env);
    const locations=G('svl'), level=locations.level, f=level.flags;
    const g=G('gd'), gd=G('svd'), r=G('svr').rooms;
    const flags={fountainCount:f.nfountains,sinkCount:f.nsinks,temperature:f.temperature,stasisUntilMove:String(f.stasis_until)};
    for(const [key,field] of Object.entries(levelFlags))if(f[field])flags[key]=true;
    const doors=Array.from({length:g.doorindex},(_,i)=>{
        const p=V.record('struct nhcoord',gd.doors.address+i*env.ctypes.size('coord'));return [p.x,p.y];
    });
    const rooms={},roomOrder=[];
    function addRoom(index){
        const c=r[index],id='room:'+index;
        const room={id,roomNumberIndex:c.roomnoidx,type:enumKey('roomType',c.rtype),originalType:enumKey('roomType',c.orig_rtype),
            bounds:rect(c),firstDoorIndex:c.fdoor,doorCount:c.doorct};
        for(const [key,source] of [['lit','rlit'],['needsFilling','needfill'],['needsJoining','needjoining'],['irregular','irregular']])if(c[source])room[key]=true;
        if(c.needfill===2)room.fillingMode='level flags only';
        if(c.nsubrooms)room.subrooms=Array.from({length:c.nsubrooms},(_,n)=>
            'room:'+((c.sbrooms[n].address-r.address)/env.ctypes.size('struct mkroom')));
        if(c.resident)room.resident={$ref:'#/entities/monsters/monster:'+c.resident.m_id};
        rooms[id]=room;roomOrder.push(id);
    }
    for(let i=0;i<G('svn').nroom;i++)addRoom(i);
    for(let i=0;i<G('gn').nsubroom;i++)addRoom(41+i);
    const track=env.state('track');
    const slots=track.utrack.slice(0,-1).map(c=>[c.x,c.y]);
    const entities={},ordering={},extensions={};
    readRegions(env,entities,ordering,inactive);
    if(level.bonesinfo)entities.cemetery=readCemetery(env,level.bonesinfo,extensions,identity.levelId);
    for(let p=level.damagelist;p;p=p.next){
        (entities.shopDamage??=[]).push({
            createdMove:String(p.when),repairCost:String(p.cost),position:[p.place.x,p.place.y],
            originalTerrain:readSavedTerrain(p.typ,p.flags),
        });
    }
    for(let p=G('gf').ftrap;p;p=p.ntrap){
        const id='trap:'+p.tx+':'+p.ty,type=enumKey('trap',p.ttyp);
        const trap={id,position:[p.tx,p.ty],type};
        if(p.tseen)trap.seen=true;
        if(p.once)trap.triggeredOnce=true;
        if(p.madeby_u)trap.madeByHero=true;
        if (['level teleporter','magic portal','trap door','hole'].includes(type) && p.dst.dlevel>0
            && p.dst.dnum>=0 && p.dst.dnum<G('svn').n_dgns)
            trap.destinationLevel='level:'+env.resolve('ledger_no')(p.dst.address);
        if(type==='teleportation trap'&&p.launch.x>=0)trap.destinationPosition=[p.launch.x,p.launch.y];
        if(type==='rolling boulder trap'){
            trap.launchPosition=[p.launch.x,p.launch.y];
            trap.secondaryLaunchPosition=[p.vl.v_launch2.x,p.vl.v_launch2.y];
        }
        if((type==='pit'||type==='spiked pit')&&p.vl.v_conjoined)trap.adjacentPitMask=p.vl.v_conjoined;
        if(type==='squeaky board'&&p.vl.v_tnote)trap.noteIndex=p.vl.v_tnote;
        (entities.traps??={})[id]=trap;
        (ordering.traps??=[]).push(id);
    }
    const engrAddr=Number(env.memory.view.getBigUint64(env.requireGlobal('head_engr'),true));
    for(let p=V.record('struct engr',engrAddr);p;p=p.nxt_engr){
        const id='engraving:'+p.engr_x+':'+p.engr_y;
        const row={id,position:[p.engr_x,p.engr_y],type:engravingTypes[p.engr_type],completionMove:String(p.engr_time)};
        const base=p.address+env.ctypes.size('struct engr');
        for(const [i,key] of visibleTextKeys.entries()){
            const raw=env.memory.readString(p.engr_txt[i]);
            recordEngravingText(row,key,raw);
            if(i<2){
                const whole=env.memory.readString(base+i*p.engr_szeach);
                if(whole!==raw)recordEngravingText(row,recoverableTextKeys[i],whole);
            }
        }
        if(p.guardobjects)row.guardsObjects=true;
        if(p.nowipeout)row.wipeproof=true;
        if(p.eread)row.read=true;
        if(p.erevealed)row.revealed=true;
        (entities.engravings??={})[id]=row;
        (ordering.engravings??=[]).push(id);
    }
    for(let p=G('gs').stairs;p;p=p.next){
        const id='stair:'+p.sx+':'+p.sy;
        (entities.stairs??={})[id]={id,position:[p.sx,p.sy],destinationLevel:'level:'+env.resolve('ledger_no')(p.tolev.address),
            ...p.up&&{up:true},...p.isladder&&{ladder:true},...p.u_traversed&&{traversedByHero:true}};
        (ordering.stairs??=[]).push(id);
    }
    const exclusions=[];
    for(let p=G('sve').exclusion_zones;p;p=p.next)exclusions.push({type:exclusionTypes[p.zonetype],rectangle:rect(p)});
    const waterLevel = readBubbles(env,inactive);
    const arrival = {upDestination:dest(G('svu').updest),downDestination:dest(gd.dndest)};
    const defaults = env.importedArrivalDefaults?.get(identity.levelId);
    if (defaults) for (const [key,{area,exclusionArea}] of Object.entries(arrival)) {
        if (defaults[key] != null || Object.values(area).some(Boolean) || Object.values(exclusionArea).some(Boolean)) continue;
        if (Object.hasOwn(defaults,key)) arrival[key] = null;
        else delete arrival[key];
    }
    return {...waterLevel&&{waterLevel},...exclusions.length&&{exclusions},format:'nethack-livesnap-level-1',schemaVersion:1,ruleset,identity,levelId:identity.levelId,partId:identity.levelId,
        lastActiveMove:String(G('svm').moves),regionAllocationCapacity:inactive?G('svn').n_regions:G('gm').max_regions,flags,
        arrival,
        map:readMap(level,locations.lastseentyp),doors,rooms,roomOrder,entities,ordering,...Object.keys(extensions).length&&{extensions},
        heroTrack:{capacity:slots.length,count:track.utcnt,nextIndex:track.utpnt,slots},specialState:{kind:'none',data:{}}};
}
