import * as snap from './livesnap-extensions.js';
import { readBubbles } from './livesnap-bubbles.js';
import { readRegions } from './livesnap-regions.js';
import { engravingTypes, defs, scalars, writeNumber, invalid, portableText, textSpelling, encodeNativeText, enums, enumIndex, enumKey, gameGlobals, nativeLevel } from './livesnap-state.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { createNativeRecordViews } from './native/record-views.js';

const visibleTextKeys = ['actualText','rememberedText','pristineText'];
const recoverableTextKeys = ['recoverableText','recoverableRememberedText'];
function engravingText(row, key) {
    if (row[key].includes('\0')) invalid('engraving text containing NUL');
    const bytes = row.extensions?.[snap.engravingBytes]?.[key];
    return bytes ? bytes.map(b => String.fromCharCode(b)).join('') : encodeNativeText(row[key]);
}
export function validateEngravingBytes(row) {
    const fields = row.extensions[snap.engravingBytes];
    if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length)
        invalid('engraving text bytes');
    for (const [key,bytes] of Object.entries(fields)) {
        if ((!visibleTextKeys.includes(key) && !recoverableTextKeys.includes(key)) || typeof row[key] !== 'string'
            || !textSpelling(bytes,row[key]))
            invalid('engraving text bytes');
    }
    for (const [i,key] of recoverableTextKeys.entries())
        if (row[key]!=null && !engravingText(row,key).endsWith(engravingText(row,visibleTextKeys[i])))
            throw TypeError('Invalid recoverable engraving text '+row.id);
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
        fields.set(key,{mask,group,optional});
        used|=mask;
        if(group!==undefined&&!optional)required.push(key);
    }
    const wall=typ>=1&&typ<=12;
    if(wall||typ===14)add('wallMode',7,null);
    if(typ===0||wall||typ===13||typ===22){add('wallNonDiggable',8);add('wallNonPassable',16);}
    if(typ===23||typ===14){
        add('doorState',typ===14?8:15,'doorMask',typ===14);
        add('doorTrapped',16);
    }
    if(typ===19||typ===34){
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
    formats[typ]={fields,required,used};
}

function readTerrainFlags(typ,flags,column){
    const {fields,used}=formats[typ];
    for(const [key,{mask,group,optional}] of fields){
        const n=flags&mask;
        if(group===undefined)column(key,!!n,false);
        else if(n||!optional)column(key,group?enumKey(group,n):n,null);
    }
    column('terrainTransitionResidue',flags&~used,0);
}

function writeTerrainFlags(typ,val,keys){
    const {fields,required,used}=formats[typ];
    let flags=val('terrainTransitionResidue',0);
    if(flags&used)throw TypeError('Terrain transition residue overlaps named terrain flags');
    for(const key of required)
        if(val(key)==null)throw TypeError('Missing Livesnap '+key);
    for(const key of keys){
        const value=val(key);
        if(value==null||value===false)continue;
        if(key==='doorState'&&typ!==23&&(typ!==14||value!=='locked'))
            throw TypeError('Invalid door state for Livesnap terrain');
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
    const keys=Object.keys(map.columns).filter(key=>terrainFields.has(key));
    let j=0;
    const val=(key,zero)=>map.columns[key]?.[j]??zero;
    const tiles=mapColumns(level.locations), seen=mapColumns(lastSeen);
    for(let y=0;y<21;y++)for(let x=0;x<80;x++,j++){
        const tile=tiles[x][y];
        const typ=enumIndex('terrain',val('terrain','stone'));
        tile.typ=typ;
        const orientation=val('orientation');
        if((orientation==null && orientedTerrain(typ)) || (orientation && (typ===28 || typ===31)) || (orientation==='vertical' && !orientedTerrain(typ))
            || (val('fountainBlessed') && typ!==28) || (val('graveDisturbed') && typ!==31))
            throw TypeError('Invalid orientation for Livesnap terrain');
        tile.horizontal=Number(orientation==='horizontal'||val('fountainBlessed',false)||val('graveDisturbed',false));
        tile.flags=writeTerrainFlags(typ,val,keys);
        if(val(typ===14?'digDownAllowed':'arborealSecretDoor',false)) throw TypeError('Invalid digging flag for Livesnap terrain');
        tile.candig=Number(val(typ===14?'arborealSecretDoor':'digDownAllowed',false));
        tile.lit=Number(val('lit',false));tile.waslit=Number(val('wasLit',false));
        tile.seenv=val('seenDirections',0);tile.edge=Number(val('roomEdge',false));
        const room=val('room');
        if(room && val('roomMembershipSearch'))throw TypeError('Conflicting Livesnap room membership');
        tile.roomno=room?Number(room.slice(5))+3:
            val('roomMembershipSearch')?enumIndex('roomMembershipSearch',val('roomMembershipSearch')):0;
        if(room && (tile.roomno<3 || room!=='room:'+(tile.roomno-3)))invalid('tile room ID');
        seen[x][y]=enumIndex('terrain',map.memory.lastSeenTerrain?.[j]??'stone');
        tile.glyph=glyphNumber(map.memory.rememberedGlyph?.[j]??{kind:'unexplored'});
    }
}

const levelFields=`fountainCount:nfountains sinkCount:nsinks temperature stasisUntilMove:$stasis_until
    hasShop:?has_shop hasVault:?has_vault hasZoo:?has_zoo hasCourt:?has_court
    hasMorgue:?has_morgue hasBeehive:?has_beehive hasBarracks:?has_barracks hasTemple:?has_temple
    hasSwamp:?has_swamp noTeleport:?noteleport hardFloor:?hardfloor noMagicMapping:?nommap
    heroMemory:?hero_memory shortSightedMonsters:?shortsighted ?graveyard sokobanRules:?sokoban_rules
    maze:?is_maze_lev cavernous:?is_cavernous_lev ?arboreal hasTown:?has_town wizardBones:?wizard_bones
    corridorMaze:?corrmaze randomMonsterGeneration:?rndmongen deathDrops:?deathdrops noAutoSearch:?noautosearch
    ?fumaroles ?stormy`;
const trapFields='seen:?tseen triggeredOnce:?once madeByHero:?madeby_u';
const engravingFields='completionMove:$engr_time guardsObjects:?guardobjects wipeproof:?nowipeout read:?eread revealed:?erevealed';
export const stairFields='?up ladder:?isladder traversedByHero:?u_traversed';
export const roomFields=`roomNumberIndex:roomnoidx firstDoorIndex:fdoor doorCount:doorct
    lit:?rlit needsFilling:?needfill needsJoining:?needjoining ?irregular`;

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
    const views=createNativeRecordViews(env);
    let head=0;
    for(let i=(entries?.length??0)-1;i>=0;i--){
        const row=entries[i], p=views.allocate('struct cemetery');
        for(const [field,key] of [[p.who,'who'],[p.how,'deathReason'],[p.when,'deathDatetime']]){
            const raw=extensions?.[snap.cemeteryBytes]?.[id+':'+i+':'+key];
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
    const G=gameGlobals(env),{allocate}=createNativeRecordViews(env);
    scalars(G('svl').level.flags,wire.flags,levelFields,true);
    let head=0;
    for(const row of (wire.entities.shopDamage??[]).toReversed()){
        const damage=allocate('struct damage');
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
        const p=allocate('struct exclusion_zone'),r=row.rectangle;
        p.zonetype=exclusionTypes.indexOf(row.type);
        if(p.zonetype<0)throw Error('Unknown exclusion '+row.type);
        rect(p,'',r);
        p.next=head;head=p;
    }
    G('sve').exclusion_zones=head;
    head=0;
    for(const id of (wire.ordering.traps??[]).toReversed()){
        const row=wire.entities.traps[id],p=allocate('struct trap');
        [p.tx,p.ty]=row.position;p.ttyp=enumIndex('trap',row.type);
        scalars(p,row,trapFields,true);
        if(row.destinationLevel)[p.dst.dnum,p.dst.dlevel]=nativeLevel(env,row.destinationLevel);
        else if(row.type==='magic portal'){
            // A floating branch still carries its original depth for monster migration.
            const [d,n]=nativeLevel(env,wire.levelId);
            for(let b=G('svb').branches;b;b=b.next)
                if(b.end1.dnum===G('svn').n_dgns && b.end2.dnum===d && b.end2.dlevel===n)
                    [p.dst.dnum,p.dst.dlevel]=[b.end1.dnum,b.end1.dlevel];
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
        const p=allocate('struct engr',3*size),base=p.address+env.ctypes.size('struct engr');
        p.engr_alloc=3*size;p.engr_szeach=size;
        [p.engr_x,p.engr_y]=row.position;
        p.engr_type=engravingTypes.indexOf(row.type);
        scalars(p,row,engravingFields,true);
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
    const flags={};
    scalars(f,flags,levelFields,false);
    const doors=Array.from({length:g.doorindex},(_,i)=>{
        const p=V.record('struct nhcoord',gd.doors.address+i*env.ctypes.size('coord'));return [p.x,p.y];
    });
    const rooms={},roomOrder=[];
    function addRoom(index){
        const c=r[index],id='room:'+index;
        const room={id,type:enumKey('roomType',c.rtype),originalType:enumKey('roomType',c.orig_rtype),bounds:rect(c)};
        scalars(c,room,roomFields,false);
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
        scalars(p,trap,trapFields,false);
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
        const row={id,position:[p.engr_x,p.engr_y],type:engravingTypes[p.engr_type]};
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
        (entities.engravings??={})[id]=row;
        (ordering.engravings??=[]).push(id);
    }
    for(let p=G('gs').stairs;p;p=p.next){
        const id='stair:'+p.sx+':'+p.sy;
        const stair={id,position:[p.sx,p.sy],destinationLevel:'level:'+env.resolve('ledger_no')(p.tolev.address)};
        scalars(p,stair,stairFields,false);
        (entities.stairs??={})[id]=stair;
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
