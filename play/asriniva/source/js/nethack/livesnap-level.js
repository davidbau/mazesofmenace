import {
    ALTAR, AM_MASK, AM_SHRINE, COLNO, DB_DIR, DB_UNDER, DBWALL, DOOR, DRAWBRIDGE_DOWN, DRAWBRIDGE_UP, D_LOCKED, D_TRAPPED,
    FOUNTAIN, F_LOOTED, GRAVE, ICE, IRONBARS, LADDER, MAXNROFROOMS, ROOMOFFSET, ROWNO, SDOOR, SINK, STONE, S_LPUDDING,
    THRONE, TREE, T_LOOTED, VWALL, WM_MASK, W_NONDIGGABLE
} from '../const.js';
import { readMapDescriptions } from './map-descriptions.js';
import { rect, exportBubbles, exportRegions } from './livesnap-regions.js';
import { record, choice, coord } from './livesnap-codec.js';
import {
    sameJson, roomIndex, roomNumber, roomId, refId, entityLink, transferList, writeCString, engravingTypes, defs, decodeNativeText,
    encodeNativeText, enums, enumIndex, enumKey, transferLevel, nativeLevel, nodes, readText
} from './livesnap-state.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';

const engravingFieldsByLine=[
    ['actualText','recoverableText'],
    ['rememberedText','recoverableRememberedText'],
    ['pristineText']
];

function engravingLines(row){
    const bytes=key=>encodeNativeText(row[key]);
    return engravingFieldsByLine.map(([key,full])=>{
        const visible=bytes(key), text=full && row[full]!=null ? bytes(full) : visible;
        return {text,offset:text.length-visible.length};
    });
}

const DOOR_STATE_MASK=15, LA_UP_DOWN=3, ICED_POOL_MOAT=24;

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
        const value=flags&mask;
        if(group===undefined)column(key,!!value,false);
        else if(value||!optional)column(key,group?enumKey(group,value):value,null);
    }
    if(flags)column('terrainTransitionResidue',flags&~used,0);
}

function writeTerrainFlags(typ,val,keys){
    const {fields}=formats[typ];
    let flags=val('terrainTransitionResidue',0);
    for(const key of keys){
        const value=val(key);
        if(value==null||value===false)continue;
        const field=fields.get(key);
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
export function transferMap(env,map){
    const importing=map!==undefined, count=COLNO*ROWNO;
    const {level:{locations:tiles},lastseentyp:seen}=env.globals.svl;
    const heap=env.memory, tilesAt=tiles.address, seenAt=seen.address;
    const packed=packedMaps.get(map??env);
    if(packed){
        if(importing){
            heap.HEAPU8.set(packed.tiles,tilesAt);
            heap.HEAPU8.set(packed.seen,seenAt);
            return;
        }
        if(heap.matches(tilesAt,packed.tiles)&&heap.matches(seenAt,packed.seen))return packed.wire;
    }
    const wire=map??{width:COLNO,height:ROWNO,cellOrder:'row-major-yx',columns:{},memory:{}};
    const {columns,memory}=wire;
    const keys=importing&&Object.keys(columns).filter(key=>terrainFields.has(key));
    let cell=0,tile;
    function field(key,name,zero=false){
        if(importing)tile[name]=+val(key,zero);
        else column(key,zero===false?!!tile[name]:tile[name],zero);
    }
    const val=(key,zero)=>columns[key]?.[cell]??zero;
    function column(key,value,zero=false,group=columns){
        if(value!==zero)(group[key]??=new Array(count).fill(zero))[cell]=value;
    }
    for(let y=0;y<ROWNO;y++)for(let x=0;x<COLNO;x++,cell++){
        tile=tiles[x][y];
        const typ=importing?enumIndex('terrain',val('terrain','stone')):tile.typ;
        const special=typ===FOUNTAIN?'fountainBlessed':typ===GRAVE?'graveDisturbed':null;
        const {oriented}=formats[typ];
        if(!importing){
            column('terrain',enumKey('terrain',typ),'stone');
            if(special)column(special,!!tile.horizontal);
            else if(oriented||tile.horizontal)column('orientation',tile.horizontal?'horizontal':'vertical',null);
            readTerrainFlags(typ,tile.flags,column);
        }
        field(typ===SDOOR?'arborealSecretDoor':'digDownAllowed','candig');
        field('lit','lit');
        field('wasLit','waslit');
        field('seenDirections','seenv',0);
        field('roomEdge','edge');
        if(!importing){
            const room=tile.roomno;
            if(room>=ROOMOFFSET)column('room',roomId(room),null);
            else if(room)column('roomMembershipSearch',enumKey('roomMembershipSearch',room),null);
            const last=heap.HEAP8[seenAt+x*ROWNO+y];
            column('lastSeenTerrain',last<0?'stone':enumKey('terrain',last),'stone',memory);
            column('rememberedGlyph',glyphRecord(tile.glyph),unexplored,memory);
            continue;
        }
        tile.typ=typ;
        tile.horizontal=val('orientation')==='horizontal'||val('fountainBlessed')||val('graveDisturbed')?1:0;
        tile.flags=writeTerrainFlags(typ,val,keys);
        const room=val('room'),search=val('roomMembershipSearch');
        tile.roomno=room?roomNumber(room):search?enumIndex('roomMembershipSearch',search):0;
        heap.HEAP8[seenAt+x*ROWNO+y]=enumIndex('terrain',memory.lastSeenTerrain?.[cell]??'stone');
        // Preserve aliases and explicit defaults on inactive levels. Public exports
        // parse fresh copies of the immutable descriptors shared here.
        const glyphs=memory.rememberedGlyph, glyph=glyphs?.[cell];
        const number=glyph && glyph.kind!=='unexplored' ? glyphNumber(glyph) : unexploredNumber;
        tile.glyph=number;
        if(glyph){
            const shared=glyphRecord(number);
            if(shared===unexplored || sameJson(glyph,shared))glyphs[cell]=shared;
        }
    }
    const copy=(at,size=1)=>heap.HEAPU8.slice(at,at+count*size);
    packedMaps.set(map??env,{wire,tiles:copy(tilesAt,env.ctypes.size('struct rm')),seen:copy(seenAt)});
    return wire;
}

const levelFields={numbers: {fountainCount:'nfountains', sinkCount:'nsinks', temperature:'temperature'},
    int64: {stasisUntilMove:'stasis_until'},
    flags: {hasShop:'has_shop', hasVault:'has_vault', hasZoo:'has_zoo', hasCourt:'has_court',
        hasMorgue:'has_morgue', hasBeehive:'has_beehive', hasBarracks:'has_barracks', hasTemple:'has_temple',
        hasSwamp:'has_swamp', noTeleport:'noteleport', hardFloor:'hardfloor', noMagicMapping:'nommap',
        heroMemory:'hero_memory', shortSightedMonsters:'shortsighted', graveyard:'graveyard',
        sokobanRules:'sokoban_rules', maze:'is_maze_lev', cavernous:'is_cavernous_lev', arboreal:'arboreal',
        hasTown:'has_town', wizardBones:'wizard_bones', corridorMaze:'corrmaze',
        randomMonsterGeneration:'rndmongen', deathDrops:'deathdrops', noAutoSearch:'noautosearch',
        fumaroles:'fumaroles', stormy:'stormy'}};
const destinationTraps=['level teleporter','magic portal','trap door','hole'];
const trapFields={flags: {seen:'tseen', triggeredOnce:'once', madeByHero:'madeby_u'},
    choices: {type:['ttyp', 'trap']}};
const engravingFields={int64: {completionMove:'engr_time'},
    flags: {guardsObjects:'guardobjects', wipeproof:'nowipeout', read:'eread', revealed:'erevealed'}};
const stairFields={flags: {up:'up', ladder:'isladder', traversedByHero:'u_traversed'}};
const roomFields={numbers: {firstDoorIndex:'fdoor', doorCount:'doorct', roomNumberIndex:'roomnoidx'},
    flags: {lit:'rlit', needsFilling:'needfill', needsJoining:'needjoining', irregular:'irregular'},
    choices: {type:['rtype', 'roomType'], originalType:['orig_rtype', 'roomType']}};

export function* levelDoors(env,doors){
    const {svd,gd}=env.globals, size=env.ctypes.size('coord');
    if(doors){
        gd.doorindex=svd.doors_alloc=doors.length;
        svd.doors=env.memory.calloc(doors.length,size);
    }
    for(let i=0;i<gd.doorindex;i++)
        yield env.views.record('struct nhcoord',svd.doors.address+i*size);
}
const arrivalRegion=region=>({area:rect(region),exclusionArea:rect(region,'n')});

const exclusionTypes=defs.exclusionZone.properties.type.enum;

export function transferCemetery(env,importing,owner,field,rows,key){
    transferList(env,importing,owner,field,'struct cemetery',rows,key,(entry,row)=>{
        for(const [buf,name] of [[entry.who,'who'],[entry.how,'deathReason'],[entry.when,'deathDatetime']]){
            if(importing)writeCString(env.memory,buf,encodeNativeText(row[name]),'cemetery text');
            else row[name]=readText(env.memory,buf);
        }
        coord(importing,entry,row,'position','frpx','frpy');
        record(entry,row,{flags: {known:'bonesknown'}},importing);
    });
}

// Subrooms occupy the second native range even when the first is not full.
const firstSubroom=MAXNROFROOMS+1;
export function* roomIndices({svn,gn}){
    for(let i=0;i<svn.nroom;i++)yield i;
    for(let i=0;i<gn.nsubroom;i++)yield firstSubroom+i;
}
const levelFlagsOnly=2; // needfill value for a room whose contents are not created

function transferRooms(env,wire,actors){
    const {svr:{rooms:nativeRooms},svn,gn}=env.globals;
    const {rooms={},roomOrder=[]}=wire, importing=!!actors;
    if(importing){
        const first=roomOrder.indexOf('room:'+firstSubroom);
        svn.nroom=first<0?roomOrder.length:first;
        gn.nsubroom=roomOrder.length-svn.nroom;
        nativeRooms[svn.nroom].hx=nativeRooms[firstSubroom+gn.nsubroom].hx=-1;
    }
    for(const index of roomIndices(env.globals)){
        const native=nativeRooms[index],id='room:'+index;
        const room=importing?rooms[id]:rooms[id]={id,bounds:rect(native)};
        if(importing){
            rect(native,'',room.bounds);
            if(room.resident)native.resident=actors.monsters.get(refId(room.resident));
            native.nsubrooms=room.subrooms?.length??0;
            room.subrooms?.forEach((child,slot)=>{native.sbrooms[slot]=nativeRooms[roomIndex(child)];});
        }else{
            roomOrder.push(id);
            if(native.needfill===levelFlagsOnly)room.fillingMode='level flags only';
            if(native.nsubrooms)room.subrooms=Array.from({length:native.nsubrooms},(_,slot)=>
                'room:'+((native.sbrooms[slot].address-nativeRooms.address)/env.ctypes.size('struct mkroom')));
            if(native.resident)room.resident=entityLink('monsters','monster:'+native.resident.m_id);
        }
        record(native,room,roomFields,importing);
        if(importing&&room.fillingMode)native.needfill=levelFlagsOnly;
    }
    if(!importing && roomOrder.length)Object.assign(wire,{rooms,roomOrder});
}

// The wire arrays and native chains both start at the head. Import in reverse
// so that prepending a node keeps the saved traversal order.
export function transferFeatures(env,wire,actors){
    const {levelId,entities,ordering,flags}=wire,importing=!!actors;
    const {globals,views,memory}=env, {level}=globals.svl;
    record(level.flags,flags,levelFields,importing);
    transferList(env,importing,level,'damagelist','struct damage',entities,'shopDamage',(damage,row)=>{
        record(damage,row,{int64: {createdMove:'when', repairCost:'cost'}},importing);
        coord(importing,damage.place,row,'position');
        if(importing)[damage.typ,damage.flags]=writeSavedTerrain(row.originalTerrain);
        else row.originalTerrain=readSavedTerrain(damage.typ,damage.flags);
    });
    transferCemetery(env,importing,level,'bonesinfo',entities,'cemetery');
    transferList(env,importing,globals.sve,'exclusion_zones','struct exclusion_zone',wire,'exclusions',(zone,row)=>{
        choice(importing,zone,'zonetype',row,'type',exclusionTypes);
        if(importing)rect(zone,'',row.rectangle);
        else row.rectangle=rect(zone);
    });
    // Engravings allocate their own variable-size node after encoding all three strings.
    function chain(kind,type,head,link,x,y,transfer){
        const list=kind+'s';
        if(importing)return ordering[list]?.reduceRight((next,id)=>{
            const row=entities[list][id];
            const node=transfer(type && views.allocate(type),row);
            [node[x],node[y]]=row.position;
            node[link]=next;
            return node;
        },0)??0;
        for(let node=head;node;node=node[link]){
            const position=[node[x],node[y]],id=kind+':'+position.join(':');
            const row={id,position};
            (entities[list]??={})[id]=row;
            (ordering[list]??=[]).push(id);
            transfer(node,row);
        }
    }
    const traps=chain('trap','struct trap',globals.gf.ftrap,'ntrap','tx','ty',(trap,row)=>{
        transferTrap(env,levelId,trap,row,importing);
        return trap;
    });
    const engravingHead=env.requireGlobal('head_engr');
    const engravings=chain('engraving',null,!importing && views.record('struct engr',Number(memory.view.getBigUint64(engravingHead,true))),
        'nxt_engr','engr_x','engr_y',importing ? (_,row)=>importEngraving(env,row) : (engraving,row)=>exportEngraving(env,engraving,row));
    if(importing){
        globals.gf.ftrap=traps;
        env.transport.storePointer(engravingHead,env.address(engravings));
    }else if(globals.gd.doorindex)wire.doors=[];
    let doorIndex=0;
    for(const door of levelDoors(env,importing?wire.doors??[]:null))coord(importing,door,wire.doors,doorIndex++);
    transferRooms(env,wire,actors);
    const track=env.state('track'),capacity=track.utrack.length-1;
    if(!importing)wire.heroTrack={capacity,slots:[]};
    record(track,wire.heroTrack,{numbers: {count:'utcnt', nextIndex:'utpnt'}},importing);
    for(let index=0;index<capacity;index++)coord(importing,track.utrack[index],wire.heroTrack.slots,index);
    const stairs=chain('stair','struct stairway',globals.gs.stairs,'next','sx','sy',(stair,row)=>{
        record(stair,row,stairFields,importing);
        transferLevel(env,stair.tolev,row,'destinationLevel',importing);
        return stair;
    });
    if(importing)globals.gs.stairs=stairs;
}

// The launch union depends on the trap type.
function transferTrap(env,levelId,trap,row,importing){
    record(trap,row,trapFields,importing);
    const {type}=row, {launch,vl:union,dst:destination}=trap;
    if(type==='teleportation trap'){
        if(importing && !row.destinationPosition)launch.x=launch.y=-1;
        else if(importing || launch.x>=0)coord(importing,launch,row,'destinationPosition');
    } else if(type==='rolling boulder trap'){
        coord(importing,launch,row,'launchPosition');
        coord(importing,union.v_launch2,row,'secondaryLaunchPosition');
    } else if(type==='pit'||type==='spiked pit')record(union,row,{numbers: {adjacentPitMask:'v_conjoined'}},importing,true);
    else if(type==='squeaky board')record(union,row,{numbers: {noteIndex:'v_tnote'}},importing,true);
    if(destinationTraps.includes(type))
        transferLevel(env,destination,row,'destinationLevel',importing);
    if(importing && type==='magic portal' && !row.destinationLevel){
        // Floating branches retain their original depth for monster migration.
        const {svb,svn}=env.globals, [dnum,dlevel]=nativeLevel(env,levelId);
        for(const branch of nodes(svb.branches)){
            const {end1:unplaced,end2:portal}=branch;
            if(unplaced.dnum===svn.n_dgns && portal.dnum===dnum && portal.dlevel===dlevel)
                [destination.dnum,destination.dlevel]=[unplaced.dnum,unplaced.dlevel];
        }
    }
}

// A native engraving holds three text buffers of equal size after its struct.
const textBuffers=(env,engraving)=>engravingFieldsByLine.map((_,line)=>
    engraving.address+env.ctypes.size('struct engr')+line*engraving.engr_szeach);

function importEngraving(env,row){
    const lines=engravingLines(row), [actual,remembered,pristine]=lines;
    // read_engr_at copies the visible text at the remembered cursor.
    // A later level load advances both cursors past leading ASCII spaces.
    const spaces=line=>/^ */.exec(line.text)[0].length;
    const size=1+Math.max(pristine.text.length,remembered.text.length,
        actual.text.length+Math.max(0,remembered.offset-actual.offset,spaces(remembered)-spaces(actual)));
    const allocated=lines.length*size, engraving=env.views.allocate('struct engr',allocated);
    Object.assign(engraving,{engr_alloc:allocated,engr_szeach:size,engr_type:engravingTypes.indexOf(row.type)});
    record(engraving,row,engravingFields,true);
    for(const [line,buffer] of textBuffers(env,engraving).entries()){
        env.memory.writeString(buffer,lines[line].text);
        engraving.engr_txt[line]=buffer+lines[line].offset;
    }
    return engraving;
}

function exportEngraving(env,engraving,row){
    row.type=engravingTypes[engraving.engr_type];
    record(engraving,row,engravingFields,false);
    for(const [line,buffer] of textBuffers(env,engraving).entries()){
        const [visibleKey,fullKey]=engravingFieldsByLine[line], cursor=engraving.engr_txt[line];
        const visible=env.memory.readString(cursor), full=env.memory.readString(buffer);
        row[visibleKey]=decodeNativeText(visible);
        if(fullKey && buffer!==cursor && full!==visible)row[fullKey]=decodeNativeText(full);
    }
}

export function exportLevel(env,ruleset,identity,inactive=false){
    const {globals}=env;
    const {levelId}=identity,extensions=readMapDescriptions(env,levelId)??{};
    const wire={levelId,flags:{},entities:{},ordering:{},extensions};
    exportRegions(env,wire.entities,wire.ordering,inactive);
    transferFeatures(env,wire);
    // A level left behind is exported as savelev wrote it. Its room residents stay; rest_rooms
    // clears them only when the level is read back. save_engravings rewinds the wiped cursors,
    // so each engraving holds its whole buffer.
    if(inactive)for(const row of Object.values(wire.entities.engravings??{}))
        for(const [key,full] of engravingFieldsByLine)if(full && row[full]!=null){row[key]=row[full];delete row[full];}
    if(!Object.keys(extensions).length)delete wire.extensions;
    const waterLevel=exportBubbles(env,inactive);
    const arrival={upDestination:arrivalRegion(globals.svu.updest),downDestination:arrivalRegion(globals.svd.dndest)};
    const defaults=env.importedArrivalDefaults?.get(levelId);
    if(defaults)for(const [key,{area,exclusionArea}] of Object.entries(arrival)){
        if(defaults[key]!=null || Object.values(area).some(Boolean) || Object.values(exclusionArea).some(Boolean))continue;
        if(Object.hasOwn(defaults,key))arrival[key]=null;
        else delete arrival[key];
    }
    return {...wire,...waterLevel&&{waterLevel},format:'nethack-livesnap-level-1',schemaVersion:1,ruleset,identity,partId:levelId,
        lastActiveMove:String(globals.svm.moves),regionAllocationCapacity:inactive?globals.svn.n_regions:globals.gm.max_regions,
        arrival,map:transferMap(env),specialState:{kind:'none',data:{}}};
}
