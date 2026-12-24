import { readMapDescriptions } from './map-descriptions.js';
import { readBubbles } from './livesnap-bubbles.js';
import { rect, readRegions } from './livesnap-regions.js';
import { sameJson, roomIndex, refId, transferList, writeCString, snap, engravingTypes, defs, scalars, coord, invalid, portableText, textSpelling, encodeNativeText, enums, enumIndex, enumKey, transferLevel, nativeLevel } from './livesnap-state.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';

const engravingFieldsByLine = [
    ['actualText','recoverableText'],
    ['rememberedText','recoverableRememberedText'],
    ['pristineText']
];

export function engravingLines(row) {
    const fields=row.extensions?.[snap.engravingBytes];
    let used=0;
    function bytes(key) {
        const text=row[key];
        if(text.includes('\0'))invalid('engraving text containing NUL');
        if(!Object.hasOwn(fields??{},key))return encodeNativeText(text);
        used++;
        return textSpelling(fields[key],text)??invalid('engraving text bytes');
    }
    const lines=engravingFieldsByLine.map(([key,full])=>{
        const visible=bytes(key), text=full && row[full]!=null ? bytes(full) : visible;
        if(!text.endsWith(visible))invalid('recoverable engraving text '+row.id);
        return {text,offset:text.length-visible.length};
    });
    if(fields!==undefined && (!used || used!==Object.keys(fields).length))invalid('engraving text bytes');
    return lines;
}
function recordEngravingText(row,key,raw) {
    row[key]=portableText(raw, bytes => ((row.extensions??={})[snap.engravingBytes]??={})[key]=bytes);
}

const terrainType=key=>enumIndex('terrain',key);
const STONE=terrainType('stone'), VWALL=terrainType('vertical wall'), DBWALL=terrainType('drawbridge wall'),
    TREE=terrainType('tree'), SDOOR=terrainType('secret door'), DRAWBRIDGE_UP=terrainType('drawbridge up'),
    IRONBARS=terrainType('iron bars'), DOOR=terrainType('door'), LADDER=terrainType('ladder'),
    FOUNTAIN=terrainType('fountain'), THRONE=terrainType('throne'), SINK=terrainType('sink'),
    GRAVE=terrainType('grave'), ALTAR=terrainType('altar'), ICE=terrainType('ice'),
    DRAWBRIDGE_DOWN=terrainType('drawbridge down');
const WM_MASK=7, W_NONDIGGABLE=8, D_LOCKED=8, DOOR_STATE_MASK=15, D_TRAPPED=16, DB_DIR=3, DB_UNDER=28,
    F_LOOTED=1, S_LPUDDING=1, T_LOOTED=1, LA_UP_DOWN=3, ICED_POOL_MOAT=24, AM_MASK=7, AM_SHRINE=8;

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
    function bits(mask,...keys){
        for(const key of keys){add(key,mask);mask<<=1;}
    }
    const choice=(key,mask,optional)=>add(key,mask,key,optional);
    const wall=typ>=VWALL&&typ<=DBWALL, door=typ===DOOR||typ===SDOOR;
    if(wall||typ===SDOOR)add('wallMode',WM_MASK,null);
    if(typ===STONE||wall||typ===TREE||typ===IRONBARS)bits(W_NONDIGGABLE,'wallNonDiggable','wallNonPassable');
    if(door){
        add('doorState',typ===SDOOR?D_LOCKED:DOOR_STATE_MASK,'doorMask',typ===SDOOR);
        add('doorTrapped',D_TRAPPED);
    }
    const bridge=typ===DRAWBRIDGE_UP||typ===DRAWBRIDGE_DOWN;
    if(bridge){
        choice('drawbridgeDirection',DB_DIR);
        choice('drawbridgeSubstrate',DB_UNDER);
    }
    if(typ===FOUNTAIN)bits(F_LOOTED,'fountainLooted','fountainWarned');
    if(typ===SINK)bits(S_LPUDDING,'sinkLootedPudding','sinkLootedDishwasher','sinkLootedRing');
    if(typ===TREE)bits(T_LOOTED,'treeLooted','treeSwarmReleased');
    if(typ===THRONE)add('throneLooted',T_LOOTED);
    if(typ===GRAVE)add('graveEmpty',1);
    if(typ===LADDER)choice('ladderDirection',LA_UP_DOWN,true);
    if(typ===ICE)choice('iceOrigin',ICED_POOL_MOAT,true);
    if(typ===ALTAR){add('altarAlignment',AM_MASK,'alignmentMask');bits(AM_SHRINE,'altarShrine','altarSanctum');}
    formats[typ]={fields,required,used,
        oriented:wall||bridge||door||typ===IRONBARS};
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
        if(key==='doorState'&&typ!==DOOR&&(typ!==SDOOR||value!=='locked'))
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

// Immutable session inputs share packed arrays. Each game keeps only its last export.
const packedMaps=new WeakMap();
export function transferMap(env,map) {
    const width=80,height=21,count=width*height;
    const {level:{locations:tiles},lastseentyp:seen}=env.globals.svl;
    const heap=env.memory, a=tiles.address, b=seen.address;
    const packed=packedMaps.get(map??env);
    if(packed){
        if(map){
            heap.HEAPU8.set(packed.tiles,a);
            heap.HEAPU8.set(packed.seen,b);
            return;
        }
        if(heap.matches(a,packed.tiles)&&heap.matches(b,packed.seen))return packed.wire;
    }
    const wire=map??{width,height,cellOrder:'row-major-yx',columns:{},memory:{}};
    const {columns,memory}=wire;
    const keys=map&&Object.keys(columns).filter(key=>terrainFields.has(key));
    const dig=['digDownAllowed','arborealSecretDoor'];
    let i=0,tile;
    function field(key,name,zero=false){
        if(map)tile[name]=+val(key,zero);
        else column(key,zero===false?!!tile[name]:tile[name],zero);
    }
    const val=(key,zero)=>columns[key]?.[i]??zero;
    function column(key,value,zero=false,group=columns){
        if(value!==zero)(group[key]??=new Array(count).fill(zero))[i]=value;
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++,i++){
        tile=tiles[x][y];
        const typ=map?enumIndex('terrain',val('terrain','stone')):tile.typ;
        const secret=+(typ===SDOOR);
        const special=typ===FOUNTAIN?'fountainBlessed':typ===GRAVE?'graveDisturbed':null;
        const {oriented}=formats[typ];
        if(!map){
            column('terrain',enumKey('terrain',typ),'stone');
            if(special)column(special,!!tile.horizontal);
            else if(oriented||tile.horizontal)column('orientation',tile.horizontal?'horizontal':'vertical',null);
            readTerrainFlags(typ,tile.flags,column);
        }
        field(dig[secret],'candig');
        field('lit','lit');
        field('wasLit','waslit');
        field('seenDirections','seenv',0);
        field('roomEdge','edge');
        if(!map){
            const room=tile.roomno;
            if(room>=3)column('room','room:'+(room-3),null);
            else if(room)column('roomMembershipSearch',enumKey('roomMembershipSearch',room),null);
            const last=heap.HEAP8[b+x*height+y];
            column('lastSeenTerrain',last<0?'stone':enumKey('terrain',last),'stone',memory);
            column('rememberedGlyph',glyphRecord(tile.glyph),unexplored,memory);
            continue;
        }
        tile.typ=typ;
        const orientation=val('orientation'),blessed=val('fountainBlessed'),disturbed=val('graveDisturbed');
        if((!orientation&&oriented)||(orientation&&special)||(orientation==='vertical'&&!oriented)
            ||(blessed&&typ!==FOUNTAIN)||(disturbed&&typ!==GRAVE))invalid('terrain orientation');
        tile.horizontal=orientation==='horizontal'||blessed||disturbed?1:0;
        tile.flags=writeTerrainFlags(typ,val,keys);
        if(val(dig[1-secret]))invalid('terrain digging flag');
        const room=val('room'),search=val('roomMembershipSearch');
        if(room&&search)invalid('conflicting room membership');
        tile.roomno=room?roomIndex(room,61,'tile room ID')+3:search?enumIndex('roomMembershipSearch',search):0;
        heap.HEAP8[b+x*height+y]=enumIndex('terrain',memory.lastSeenTerrain?.[i]??'stone');
        // Preserve aliases and explicit defaults on inactive levels. Public exports
        // parse fresh copies of the immutable descriptors shared here.
        const glyphs=memory.rememberedGlyph, cell=glyphs?.[i];
        const number=cell && cell.kind!=='unexplored' ? glyphNumber(cell) : unexploredNumber;
        tile.glyph=number;
        if(cell){
            const record=glyphRecord(number);
            if(record===unexplored || sameJson(cell,record))glyphs[i]=record;
        }
    }
    const copy=(at,size=1)=>heap.HEAPU8.slice(at,at+count*size);
    packedMaps.set(map??env,{wire,tiles:copy(a,env.ctypes.size('struct rm')),seen:copy(b)});
    return wire;
}

const levelFields=`fountainCount:nfountains
    sinkCount:nsinks
    temperature:temperature
    stasisUntilMove:$stasis_until
    hasShop:?has_shop
    hasVault:?has_vault
    hasZoo:?has_zoo
    hasCourt:?has_court
    hasMorgue:?has_morgue
    hasBeehive:?has_beehive
    hasBarracks:?has_barracks
    hasTemple:?has_temple
    hasSwamp:?has_swamp
    noTeleport:?noteleport
    hardFloor:?hardfloor
    noMagicMapping:?nommap
    heroMemory:?hero_memory
    shortSightedMonsters:?shortsighted
    graveyard:?graveyard
    sokobanRules:?sokoban_rules
    maze:?is_maze_lev
    cavernous:?is_cavernous_lev
    arboreal:?arboreal
    hasTown:?has_town
    wizardBones:?wizard_bones
    corridorMaze:?corrmaze
    randomMonsterGeneration:?rndmongen
    deathDrops:?deathdrops
    noAutoSearch:?noautosearch
    fumaroles:?fumaroles
    stormy:?stormy`;
export const destinationTraps=['level teleporter','magic portal','trap door','hole'];
const trapFields='type:ttyp:trap seen:?tseen triggeredOnce:?once madeByHero:?madeby_u';
const engravingFields=`completionMove:$engr_time
    guardsObjects:?guardobjects
    wipeproof:?nowipeout
    read:?eread
    revealed:?erevealed`;
const stairFields='?up ladder:?isladder traversedByHero:?u_traversed';
const roomFields=`lit:?rlit
    needsFilling:?needfill
    needsJoining:?needjoining
    firstDoorIndex:fdoor
    doorCount:doorct
    irregular:?irregular
    roomNumberIndex:roomnoidx
    type:rtype:roomType
    originalType:orig_rtype:roomType`;

export function* levelDoors(env,doors) {
    const {svd,gd}=env.globals, size=env.ctypes.size('coord');
    if(doors){
        gd.doorindex=svd.doors_alloc=doors.length;
        svd.doors=env.memory.calloc(doors.length,size);
    }
    for(let i=0;i<gd.doorindex;i++)
        yield env.views.record('struct nhcoord',svd.doors.address+i*size);
}
const dest=c=>({area:rect(c),exclusionArea:rect(c,'n')});

const exclusionTypes=defs.exclusionZone.properties.type.enum;

export function transferCemetery(env,writing,owner,field,rows,key,extensions,id){
    transferList(env,writing,owner,field,'struct cemetery',rows,key,(p,row,i)=>{
        const prefix=id+':'+i+':';
        for(const [buf,name] of [[p.who,'who'],[p.how,'deathReason'],[p.when,'deathDatetime']]){
            if(writing){
                const raw=extensions?.[snap.cemeteryBytes]?.[prefix+name];
                writeCString(env.memory,buf,encodeNativeText(row[name],raw),'cemetery text');
            }else row[name]=portableText(env.memory.readString(buf.address),
                bytes => (extensions[snap.cemeteryBytes]??={})[prefix+name]=bytes);
        }
        coord(writing,p,row,'position','frpx','frpy');
        scalars(p,row,'known:?bonesknown',writing);
    });
}

// Subrooms occupy the second native range even when the first is not full.
export function* roomIndices({svn,gn}){
    for(let i=0;i<svn.nroom;i++)yield i;
    for(let i=0;i<gn.nsubroom;i++)yield 41+i;
}

function transferRooms(env,wire,actors){
    const {svr:{rooms:r},svn,gn}=env.globals;
    const {rooms={},roomOrder=[]}=wire;
    if(actors){
        const first=roomOrder.indexOf('room:41');
        svn.nroom=first<0?roomOrder.length:first;
        gn.nsubroom=roomOrder.length-svn.nroom;
        r[svn.nroom].hx=r[41+gn.nsubroom].hx=-1;
    }
    for(const index of roomIndices(env.globals)){
        const c=r[index],id='room:'+index;
        const room=actors?rooms[id]:rooms[id]={id,bounds:rect(c)};
        if(actors){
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
        scalars(c,room,roomFields,!!actors);
        if(actors&&room.fillingMode)c.needfill=2;
    }
    if(!actors && roomOrder.length)Object.assign(wire,{rooms,roomOrder});
}

// The wire arrays and native chains both start at the head. Import in reverse
// so that prepending a node keeps the saved traversal order.
export function transferFeatures(env,wire,actors){
    const {levelId,entities,ordering,extensions,flags}=wire,writing=!!actors;
    const {globals:G,views,memory}=env,level=G.svl.level;
    scalars(level.flags,flags,levelFields,writing);
    transferList(env,writing,level,'damagelist','struct damage',entities,'shopDamage',(p,row)=>{
        scalars(p,row,'createdMove:$when repairCost:$cost',writing);
        coord(writing,p.place,row,'position');
        if(writing)[p.typ,p.flags]=writeSavedTerrain(row.originalTerrain);
        else row.originalTerrain=readSavedTerrain(p.typ,p.flags);
    });
    transferCemetery(env,writing,level,'bonesinfo',entities,'cemetery',extensions,levelId);
    transferList(env,writing,G.sve,'exclusion_zones','struct exclusion_zone',wire,'exclusions',(p,row)=>{
        if(writing){
            p.zonetype=exclusionTypes.indexOf(row.type);
            rect(p,'',row.rectangle);
        }else{
            row.type=exclusionTypes[p.zonetype];
            row.rectangle=rect(p);
        }
    });
    // Engravings allocate their own variable-size node after encoding all three strings.
    function chain(kind,type,head,link,x,y,transfer){
        const list=kind+'s';
        if(writing)return ordering[list]?.reduceRight((next,id)=>{
            const row=entities[list][id];
            const node=transfer(type && views.allocate(type),row);
            [node[x],node[y]]=row.position;
            node[link]=next;
            return node;
        },0)??0;
        for(let p=head;p;p=p[link]){
            const position=[p[x],p[y]],id=kind+':'+position.join(':');
            const row={id,position};
            (entities[list]??={})[id]=row;
            (ordering[list]??=[]).push(id);
            transfer(p,row);
        }
    }
    const traps=chain('trap','struct trap',G.gf.ftrap,'ntrap','tx','ty',(p,row)=>{
        // The launch union depends on the trap type.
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
        if(destinationTraps.includes(type))
            transferLevel(env,p.dst,row,'destinationLevel',writing);
        if(writing && type==='magic portal' && !row.destinationLevel){
            // Floating branches retain their original depth for monster migration.
            const [d,n]=nativeLevel(env,levelId);
            for(let b=G.svb.branches;b;b=b.next)
                if(b.end1.dnum===G.svn.n_dgns && b.end2.dnum===d && b.end2.dlevel===n)
                    [p.dst.dnum,p.dst.dlevel]=[b.end1.dnum,b.end1.dlevel];
        }
        return p;
    });
    const slot=env.requireGlobal('head_engr'),type='struct engr';
    const head=chain('engraving',null,!writing && views.record(type,Number(memory.view.getBigUint64(slot,true))),
        'nxt_engr','engr_x','engr_y',(p,row)=>{
        const lines=writing && engravingLines(row);
        if(writing){
            // read_engr_at copies the visible text at the remembered cursor.
            // A later level load advances both cursors past leading ASCII spaces.
            const [actual,memoryLine,original]=lines;
            const spaces=line=>/^ */.exec(line.text)[0].length;
            const size=1+Math.max(original.text.length,memoryLine.text.length,
                actual.text.length+Math.max(0,memoryLine.offset-actual.offset,spaces(memoryLine)-spaces(actual)));
            p=views.allocate(type,3*size);
            p.engr_alloc=3*size;p.engr_szeach=size;
            p.engr_type=engravingTypes.indexOf(row.type);
        }else row.type=engravingTypes[p.engr_type];
        scalars(p,row,engravingFields,writing);
        const base=p.address+env.ctypes.size(type);
        for(const [i,[key,full]] of engravingFieldsByLine.entries()){
            const at=base+i*p.engr_szeach;
            if(writing){
                memory.writeString(at,lines[i].text);
                p.engr_txt[i]=at+lines[i].offset;
            }else{
                const raw=memory.readString(p.engr_txt[i]);
                recordEngravingText(row,key,raw);
                if(full && at!==p.engr_txt[i]){
                    const whole=memory.readString(at);
                    if(whole!==raw)recordEngravingText(row,full,whole);
                }
            }
        }
        return p;
    });
    if(writing){
        G.gf.ftrap=traps;
        env.transport.storePointer(slot,env.address(head));
    }else if(G.gd.doorindex)wire.doors=[];
    let i=0;
    for(const door of levelDoors(env,writing?wire.doors??[]:null))coord(writing,door,wire.doors,i++);
    transferRooms(env,wire,actors);
    const track=env.state('track'),capacity=track.utrack.length-1;
    if(!writing)wire.heroTrack={capacity,slots:[]};
    scalars(track,wire.heroTrack,'count:utcnt nextIndex:utpnt',writing);
    for(let j=0;j<capacity;j++)coord(writing,track.utrack[j],wire.heroTrack.slots,j);
    const stairs=chain('stair','struct stairway',G.gs.stairs,'next','sx','sy',(p,row)=>{
        scalars(p,row,stairFields,writing);
        transferLevel(env,p.tolev,row,'destinationLevel',writing);
        return p;
    });
    if(writing)G.gs.stairs=stairs;
}

export function readCurrentLevel(env, ruleset, identity, inactive = false) {
    const G=env.globals;
    const {levelId}=identity,extensions=readMapDescriptions(env,levelId)??{};
    const wire={levelId,flags:{},entities:{},ordering:{},extensions};
    readRegions(env,wire.entities,wire.ordering,inactive);
    transferFeatures(env,wire);
    // rest_rooms clears every room resident when a level file is read back.
    if(inactive)for(const room of Object.values(wire.rooms??{}))delete room.resident;
    if(!Object.keys(extensions).length)delete wire.extensions;
    const waterLevel = readBubbles(env,inactive);
    const arrival = {upDestination:dest(G.svu.updest),downDestination:dest(G.svd.dndest)};
    const defaults = env.importedArrivalDefaults?.get(levelId);
    if (defaults) for (const [key,{area,exclusionArea}] of Object.entries(arrival)) {
        if (defaults[key] != null || Object.values(area).some(Boolean) || Object.values(exclusionArea).some(Boolean)) continue;
        if (Object.hasOwn(defaults,key)) arrival[key] = null;
        else delete arrival[key];
    }
    return {...wire,...waterLevel&&{waterLevel},format:'nethack-livesnap-level-1',schemaVersion:1,ruleset,identity,partId:levelId,
        lastActiveMove:String(G.svm.moves),regionAllocationCapacity:inactive?G.svn.n_regions:G.gm.max_regions,
        arrival,map:transferMap(env),specialState:{kind:'none',data:{}}};
}
