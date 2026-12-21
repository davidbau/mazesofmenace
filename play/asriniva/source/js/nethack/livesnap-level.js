import { readMapDescriptions } from './map-descriptions.js';
import { readBubbles } from './livesnap-bubbles.js';
import { readRegions } from './livesnap-regions.js';
import { roomIndex, refId, writeList, writeCString, snap, engravingTypes, defs, scalars, coord, writeNumber, invalid, portableText, textSpelling, encodeNativeText, enums, enumIndex, enumKey, nativeLevel } from './livesnap-state.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';

const visibleTextKeys = ['actualText','rememberedText','pristineText'];
const recoverableTextKeys = ['recoverableText','recoverableRememberedText'];
function engravingText(row, key) {
    if (row[key].includes('\0')) invalid('engraving text containing NUL');
    return encodeNativeText(row[key],row.extensions?.[snap.engravingBytes]?.[key]);
}
export function engravingLines(row) {
    const fields = row.extensions?.[snap.engravingBytes];
    if (fields !== undefined) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length)
            invalid('engraving text bytes');
        for (const [key,bytes] of Object.entries(fields))
            if ((!visibleTextKeys.includes(key) && !recoverableTextKeys.includes(key))
                || typeof row[key] !== 'string' || !textSpelling(bytes,row[key]))
                invalid('engraving text bytes');
    }
    return visibleTextKeys.map((key,i)=>{
        const visible=engravingText(row,key), full=recoverableTextKeys[i];
        const text=full && row[full]!=null ? engravingText(row,full) : visible;
        if (!text.endsWith(visible)) invalid('recoverable engraving text '+row.id);
        return {text,offset:text.length-visible.length};
    });
}
function recordEngravingText(row,key,raw) {
    row[key]=portableText(raw, bytes => ((row.extensions??={})[snap.engravingBytes]??={})[key]=bytes);
}

const terrainFields=new Set(), formats=[];
for(const {cIndex:typ} of enums.terrain){
    const fields=new Map(),required=[];
    let used=0;
    // A missing group denotes a bit. Null denotes a raw number.
    function add(key,mask,group,optional=false){
        terrainFields.add(key);
        const field={mask,group,optional};
        fields.set(key,field);
        used|=mask;
        if(group!==undefined&&!optional)required.push([key,field]);
    }
    const wall=typ>=1&&typ<=12, door=typ===23||typ===14;
    if(wall||typ===14)add('wallMode',7,null);
    if(typ===0||wall||typ===13||typ===22){add('wallNonDiggable',8);add('wallNonPassable',16);}
    if(door){
        add('doorState',typ===14?8:15,'doorMask',typ===14);
        add('doorTrapped',16);
    }
    const bridge=typ===19||typ===34;
    if(bridge){
        add('drawbridgeDirection',3,'drawbridgeDirection');
        add('drawbridgeSubstrate',28,'drawbridgeSubstrate');
    }
    if(typ===28){add('fountainLooted',1);add('fountainWarned',2);}
    if(typ===30){add('sinkLootedPudding',1);add('sinkLootedDishwasher',2);add('sinkLootedRing',4);}
    if(typ===13){add('treeLooted',1);add('treeSwarmReleased',2);}
    if(typ===29)add('throneLooted',1);
    if(typ===31)add('graveEmpty',1);
    if(typ===27)add('ladderDirection',3,'ladderDirection',true);
    if(typ===33)add('iceOrigin',24,'iceOrigin',true);
    if(typ===32){add('altarAlignment',7,'alignmentMask');add('altarShrine',8);add('altarSanctum',16);}
    formats[typ]={fields,required,used,
        oriented:wall||bridge||door||typ===22};
}

function readTerrainFlags(typ,flags,column){
    const {fields,required,used}=formats[typ];
    // At zero only required fields can differ from the column defaults.
    for(const [key,{mask,group,optional}] of flags?fields:required){
        const n=flags&mask;
        if(group===undefined)column(key,!!n,false);
        else if(n||!optional)column(key,group?enumKey(group,n):n,null);
    }
    if(flags)column('terrainTransitionResidue',flags&~used,0);
}

function writeTerrainFlags(typ,val,keys){
    const {fields,required,used}=formats[typ];
    let flags=val('terrainTransitionResidue',0);
    if(flags&used)throw TypeError('Terrain transition residue overlaps named terrain flags');
    for(const [key] of required)
        if(val(key)==null)throw TypeError('Missing Livesnap '+key);
    for(const key of keys){
        const value=val(key);
        if(value==null||value===false)continue;
        if(key==='doorState'&&typ!==23&&(typ!==14||value!=='locked'))
            invalid('terrain door state');
        const field=fields.get(key);
        if(!field)invalid('terrain field '+key);
        flags|=field.group===undefined?field.mask:field.group?enumIndex(field.group,value):value;
    }
    return flags;
}

export function readSavedTerrain(typ,flags){
    const state={terrain:enumKey('terrain',typ)};
    readTerrainFlags(typ,flags,(key,value,zero)=>{if(value!==zero)state[key]=value;});
    return state;
}

export function writeSavedTerrain(state){
    const typ=enumIndex('terrain',state.terrain);
    return [typ,writeTerrainFlags(typ,(key,zero)=>state[key]??zero,terrainFields)];
}

const unexplored=glyphRecord(-1),unexploredNumber=glyphNumber(unexplored);

// Supply a wire map to restore it. Without one, export the native cells.
export function transferMap(level,seen,map) {
    const width=80,height=21,count=width*height;
    const {columns,memory}=map??{columns:{},memory:{}};
    const keys=map&&Object.keys(columns).filter(key=>terrainFields.has(key));
    const tiles=level.locations;
    let i=0;
    const val=(key,zero)=>columns[key]?.[i]??zero;
    function column(key,value,zero,group=columns){
        if(value!==zero)(group[key]??=new Array(count).fill(zero))[i]=value;
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++,i++){
        const tile=tiles[x][y],typ=map?enumIndex('terrain',val('terrain','stone')):tile.typ;
        const dig=typ===14?'arborealSecretDoor':'digDownAllowed';
        const special=typ===28?'fountainBlessed':typ===31?'graveDisturbed':null;
        const {oriented}=formats[typ];
        if(!map){
            column('terrain',enumKey('terrain',typ),'stone');
            if(special)column(special,!!tile.horizontal,false);
            else if(oriented||tile.horizontal)column('orientation',tile.horizontal?'horizontal':'vertical',null);
            readTerrainFlags(typ,tile.flags,column);
            column(dig,!!tile.candig,false);
            column('lit',!!tile.lit,false);column('wasLit',!!tile.waslit,false);
            column('seenDirections',tile.seenv,0);column('roomEdge',!!tile.edge,false);
            const room=tile.roomno;
            if(room>=3)column('room','room:'+(room-3),null);
            else if(room)column('roomMembershipSearch',enumKey('roomMembershipSearch',room),null);
            const last=seen[x][y];
            column('lastSeenTerrain',last<0?'stone':enumKey('terrain',last),'stone',memory);
            column('rememberedGlyph',glyphRecord(tile.glyph),unexplored,memory);
            continue;
        }
        tile.typ=typ;
        const orientation=val('orientation'),blessed=val('fountainBlessed'),disturbed=val('graveDisturbed');
        if((!orientation&&oriented)||(orientation&&special)||(orientation==='vertical'&&!oriented)
            ||(blessed&&typ!==28)||(disturbed&&typ!==31))invalid('terrain orientation');
        tile.horizontal=orientation==='horizontal'||blessed||disturbed?1:0;
        tile.flags=writeTerrainFlags(typ,val,keys);
        if(val(typ===14?'digDownAllowed':'arborealSecretDoor'))invalid('terrain digging flag');
        tile.candig=val(dig)?1:0;
        tile.lit=val('lit')?1:0;tile.waslit=val('wasLit')?1:0;
        tile.seenv=val('seenDirections',0);tile.edge=val('roomEdge')?1:0;
        const room=val('room'),search=val('roomMembershipSearch');
        if(room&&search)invalid('conflicting room membership');
        tile.roomno=room?roomIndex(room,61,'tile room ID')+3:search?enumIndex('roomMembershipSearch',search):0;
        seen[x][y]=enumIndex('terrain',memory.lastSeenTerrain?.[i]??'stone');
        const glyph=memory.rememberedGlyph?.[i];
        tile.glyph=glyph==null?unexploredNumber:glyphNumber(glyph);
    }
    if(!map)return {width,height,cellOrder:'row-major-yx',columns,memory};
}

const levelFields=`fountainCount:nfountains sinkCount:nsinks temperature stasisUntilMove:$stasis_until
    ?hasShop ?hasVault ?hasZoo ?hasCourt
    ?hasMorgue ?hasBeehive ?hasBarracks ?hasTemple
    ?hasSwamp noTeleport:?noteleport hardFloor:?hardfloor noMagicMapping:?nommap
    ?heroMemory shortSightedMonsters:?shortsighted ?graveyard ?sokobanRules
    maze:?is_maze_lev cavernous:?is_cavernous_lev ?arboreal ?hasTown ?wizardBones
    corridorMaze:?corrmaze randomMonsterGeneration:?rndmongen deathDrops:?deathdrops noAutoSearch:?noautosearch
    ?fumaroles ?stormy`;
const trapFields='type:ttyp:trap seen:?tseen triggeredOnce:?once madeByHero:?madeby_u';
const engravingFields='completionMove:$engr_time guardsObjects:?guardobjects wipeproof:?nowipeout read:?eread revealed:?erevealed';
const stairFields='?up ladder:?isladder traversedByHero:?u_traversed';
const roomFields=`type:rtype:roomType originalType:orig_rtype:roomType roomNumberIndex:roomnoidx firstDoorIndex:fdoor doorCount:doorct
    lit:?rlit needsFilling:?needfill needsJoining:?needjoining ?irregular`;

function transferDoors(env,doors) {
    const {svd,gd}=env.globals, size=env.ctypes.size('coord');
    if(doors){
        gd.doorindex=svd.doors_alloc=doors.length;
        svd.doors=env.memory.calloc(doors.length,size);
    }
    const rows=doors??[];
    for(let i=0;i<gd.doorindex;i++)
        coord(!!doors,env.views.record('struct nhcoord',svd.doors.address+i*size),rows,i);
    return rows;
}

export function rect(c,prefix='',source){
    const row={};
    for(const [key,field] of [['lowX','lx'],['lowY','ly'],['highX','hx'],['highY','hy']]){
        if(source)writeNumber(c,prefix+field,source[key]??0,'rectangle coordinate');
        else row[key]=c[prefix+field];
    }
    return row;
}
const dest=c=>({area:rect(c),exclusionArea:rect(c,'n')});

const exclusionTypes=defs.exclusionZone.properties.type.enum;

export function readCemetery(env,head,extensions,id){
    const entries=[];
    for(let p=head;p;p=p.next){
        const row={deathDatetime:env.memory.readString(p.when.address),position:[p.frpx,p.frpy],...(p.bonesknown&&{known:true})};
        for(const [key,field] of [['who',p.who],['deathReason',p.how]]){
            const raw=env.memory.readString(field.address);
            row[key]=portableText(raw, bytes => (extensions[snap.cemeteryBytes]??={})[id+':'+entries.length+':'+key]=bytes);
        }
        entries.push(row);
    }
    return entries;
}

export function writeCemetery(env,entries,extensions,id){
    return writeList(env.views,'struct cemetery',entries,(p,row,i)=>{
        for(const [field,key] of [[p.who,'who'],[p.how,'deathReason'],[p.when,'deathDatetime']]){
            const raw=extensions?.[snap.cemeteryBytes]?.[id+':'+i+':'+key];
            writeCString(env.memory,field,encodeNativeText(row[key],raw),'cemetery text');
        }
        [p.frpx,p.frpy]=row.position;
        p.bonesknown=Number(!!row.known);
    });
}

// The native launch union has a different meaning for each trap kind.
function transferTrapData(p,row,writing) {
    scalars(p,row,trapFields,writing);
    const {type}=row;
    if(type==='teleportation trap'){
        if(writing && !row.destinationPosition)p.launch.x=p.launch.y=-1;
        else if(writing || p.launch.x>=0)coord(writing,p.launch,row,'destinationPosition');
    } else if(type==='rolling boulder trap'){
        coord(writing,p.launch,row,'launchPosition');
        coord(writing,p.vl.v_launch2,row,'secondaryLaunchPosition');
    } else if(type==='pit'||type==='spiked pit')scalars(p.vl,row,'adjacentPitMask:v_conjoined',writing,true);
    else if(type==='squeaky board')scalars(p.vl,row,'noteIndex:v_tnote',writing,true);
}

function transferTrack(env,wire){
    const t=env.state('track'),capacity=t.utrack.length-1;
    const row=wire??{capacity};
    scalars(t,row,'count:utcnt nextIndex:utpnt',!!wire);
    if(!wire)row.slots=[];
    for(let i=0;i<capacity;i++)coord(!!wire,t.utrack[i],row.slots,i);
    return row;
}

function transferRooms(env,wire,actors){
    const {svr:{rooms:r},svn,gn}=env.globals;
    const {rooms={},roomOrder=[]}=wire??{};
    if(wire){
        const first=roomOrder.indexOf('room:41');
        svn.nroom=first<0?roomOrder.length:first;
        gn.nsubroom=roomOrder.length-svn.nroom;
        r[svn.nroom].hx=r[41+gn.nsubroom].hx=-1;
    }
    for(let i=0;i<svn.nroom+gn.nsubroom;i++){
        const index=i<svn.nroom?i:41+i-svn.nroom,c=r[index],id='room:'+index;
        const room=wire?rooms[id]:rooms[id]={id,bounds:rect(c)};
        if(wire){
            rect(c,'',room.bounds);
            if(room.resident)c.resident=actors.monsters.get(refId(room.resident));
            c.nsubrooms=room.subrooms?.length??0;
            room.subrooms?.forEach((child,n)=>{c.sbrooms[n]=r[Number(child.slice(5))];});
        }else{
            roomOrder.push(id);
            if(c.needfill===2)room.fillingMode='level flags only';
            if(c.nsubrooms)room.subrooms=Array.from({length:c.nsubrooms},(_,n)=>
                'room:'+((c.sbrooms[n].address-r.address)/env.ctypes.size('struct mkroom')));
            if(c.resident)room.resident={$ref:'#/entities/monsters/monster:'+c.resident.m_id};
        }
        scalars(c,room,roomFields,!!wire);
        if(wire&&room.fillingMode)c.needfill=2;
    }
    return {rooms,roomOrder};
}

export function writeLevelFeatures(env,wire,actors) {
    const G=env.globals,views=env.views,level=G.svl.level;
    scalars(level.flags,wire.flags,levelFields,true);
    level.damagelist=writeList(views,'struct damage',wire.entities.shopDamage,(damage,row)=>{
        damage.when=BigInt(row.createdMove);
        damage.cost=BigInt(row.repairCost);
        [damage.place.x,damage.place.y]=row.position;
        [damage.typ,damage.flags]=writeSavedTerrain(row.originalTerrain);
    });
    level.bonesinfo=writeCemetery(env,wire.entities.cemetery,wire.extensions,wire.levelId);
    G.sve.exclusion_zones=writeList(views,'struct exclusion_zone',wire.exclusions,(p,row)=>{
        p.zonetype=exclusionTypes.indexOf(row.type);
        if(p.zonetype<0)throw Error('Unknown exclusion '+row.type);
        rect(p,'',row.rectangle);
    });
    G.gf.ftrap=writeList(views,'struct trap',wire.ordering.traps,(p,id)=>{
        const row=wire.entities.traps[id];
        [p.tx,p.ty]=row.position;
        if(row.destinationLevel)[p.dst.dnum,p.dst.dlevel]=nativeLevel(env,row.destinationLevel);
        else if(row.type==='magic portal'){
            // A floating branch still carries its original depth for monster migration.
            const [d,n]=nativeLevel(env,wire.levelId);
            for(let b=G.svb.branches;b;b=b.next)
                if(b.end1.dnum===G.svn.n_dgns && b.end2.dnum===d && b.end2.dlevel===n)
                    [p.dst.dnum,p.dst.dlevel]=[b.end1.dnum,b.end1.dlevel];
        }
        transferTrapData(p,row,true);
    },'ntrap');
    let head=0;
    for(const id of (wire.ordering.engravings??[]).toReversed()){
        const row=wire.entities.engravings[id];
        const lines=engravingLines(row);
        const size=Math.max(...lines.map(line=>line.text.length))+1;
        const p=views.allocate('struct engr',3*size),base=p.address+env.ctypes.size('struct engr');
        p.engr_alloc=3*size;p.engr_szeach=size;
        [p.engr_x,p.engr_y]=row.position;
        p.engr_type=engravingTypes.indexOf(row.type);
        scalars(p,row,engravingFields,true);
        for(const [i,{text,offset}] of lines.entries()){
            const at=base+i*size;
            env.memory.writeString(at,text);
            p.engr_txt[i]=at+offset;
        }
        p.nxt_engr=head;head=p;
    }
    env.transport.storePointer(env.requireGlobal('head_engr'),env.address(head));
    transferDoors(env,wire.doors??[]);
    transferRooms(env,wire,actors);
    transferTrack(env,wire.heroTrack);
    G.gs.stairs=writeList(views,'struct stairway',wire.ordering.stairs,(p,id)=>{
        const row=wire.entities.stairs[id];
        [p.sx,p.sy]=row.position;
        scalars(p,row,stairFields,true);
        [p.tolev.dnum,p.tolev.dlevel]=nativeLevel(env,row.destinationLevel);
    });
}

export function readCurrentLevel(env, ruleset, identity, inactive = false) {
    const G=env.globals, V=env.views;
    const locations=G.svl, level=locations.level, f=level.flags;
    const gd=G.svd, flags={};
    scalars(f,flags,levelFields,false);
    const doors=transferDoors(env);
    const entities={},ordering={},extensions=readMapDescriptions(env,identity.levelId)??{};
    readRegions(env,entities,ordering,inactive);
    if(level.bonesinfo)entities.cemetery=readCemetery(env,level.bonesinfo,extensions,identity.levelId);
    for(let p=level.damagelist;p;p=p.next){
        (entities.shopDamage??=[]).push({
            createdMove:String(p.when),repairCost:String(p.cost),position:[p.place.x,p.place.y],
            originalTerrain:readSavedTerrain(p.typ,p.flags),
        });
    }
    // The three position-keyed feature lists use native traversal order.
    function feature(kind,x,y) {
        const id=kind+':'+x+':'+y, list=kind+'s';
        const row={id,position:[x,y]};
        (entities[list]??={})[id]=row;
        (ordering[list]??=[]).push(id);
        return row;
    }
    for(let p=G.gf.ftrap;p;p=p.ntrap){
        const trap=feature('trap',p.tx,p.ty);
        transferTrapData(p,trap,false);
        if (['level teleporter','magic portal','trap door','hole'].includes(trap.type) && p.dst.dlevel>0
            && p.dst.dnum>=0 && p.dst.dnum<G.svn.n_dgns)
            trap.destinationLevel='level:'+env.invoke('ledger_no', p.dst.address);
    }
    const engrAddr=Number(env.memory.view.getBigUint64(env.requireGlobal('head_engr'),true));
    for(let p=V.record('struct engr',engrAddr);p;p=p.nxt_engr){
        const row=feature('engraving',p.engr_x,p.engr_y);
        row.type=engravingTypes[p.engr_type];
        const base=p.address+env.ctypes.size('struct engr');
        for(const [i,key] of visibleTextKeys.entries()){
            const raw=env.memory.readString(p.engr_txt[i]);
            recordEngravingText(row,key,raw);
            if(i<2){
                const whole=env.memory.readString(base+i*p.engr_szeach);
                if(whole!==raw)recordEngravingText(row,recoverableTextKeys[i],whole);
            }
        }
        scalars(p,row,engravingFields,false);
    }
    for(let p=G.gs.stairs;p;p=p.next){
        const stair=feature('stair',p.sx,p.sy);
        stair.destinationLevel='level:'+env.invoke('ledger_no', p.tolev.address);
        scalars(p,stair,stairFields,false);
    }
    const exclusions=[];
    for(let p=G.sve.exclusion_zones;p;p=p.next)exclusions.push({type:exclusionTypes[p.zonetype],rectangle:rect(p)});
    const waterLevel = readBubbles(env,inactive);
    const arrival = {upDestination:dest(G.svu.updest),downDestination:dest(gd.dndest)};
    const defaults = env.importedArrivalDefaults?.get(identity.levelId);
    if (defaults) for (const [key,{area,exclusionArea}] of Object.entries(arrival)) {
        if (defaults[key] != null || Object.values(area).some(Boolean) || Object.values(exclusionArea).some(Boolean)) continue;
        if (Object.hasOwn(defaults,key)) arrival[key] = null;
        else delete arrival[key];
    }
    return {...waterLevel&&{waterLevel},...exclusions.length&&{exclusions},format:'nethack-livesnap-level-1',schemaVersion:1,ruleset,identity,levelId:identity.levelId,partId:identity.levelId,
        lastActiveMove:String(G.svm.moves),regionAllocationCapacity:inactive?G.svn.n_regions:G.gm.max_regions,flags,
        arrival,
        map:transferMap(level,locations.lastseentyp),doors,...transferRooms(env),entities,ordering,...Object.keys(extensions).length&&{extensions},
        heroTrack:transferTrack(env),specialState:{kind:'none',data:{}}};
}
