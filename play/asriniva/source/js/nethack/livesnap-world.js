// World tables which remain mutable after NetHack initializes its ruleset.
import { createNativeRecordViews } from './native/record-views.js';
import { readCemetery, writeCemetery } from './livesnap-level.js';
import { enums, objectTypes, enumKey, enumIndex, decodeNativeText, encodeNativeText, savedLedger } from './livesnap-state.js';

const objectSlots = [...enums.object, ...enums.objectAppearance].sort((a,b) => a.cIndex-b.cIndex);
const spellDirections = ['not applicable','non-directional','immediate','ray'];
const weaponDirections = ['none','piercing','slashing','piercing and slashing','whacking',
    'piercing and whacking','slashing and whacking','piercing, slashing, and whacking'];

function appearancePhrase(slot) {
    return slot.baseIndex == null ? (slot.defaultAppearance ?? slot.description) || null : null;
}

export function writeObjectDiscoveries(keys = [], disco, classBases) {
    const bases = Array.from(classBases), next = bases.slice();
    let previous = -1;
    if (new Set(keys).size !== keys.length) throw Error('Duplicate Livesnap object discovery');
    for (let i=0;i<disco.length;i++) disco[i]=0;
    for (const key of keys) {
        const id = enumIndex('object',key);
        const cls = bases.findLastIndex(start => start <= id);
        if (cls < 0 || cls < previous) throw Error('Invalid Livesnap object discovery '+key);
        disco[next[cls]++] = id;
        previous = cls;
    }
}

function flags(raw, wire, fields, writing) {
    for (const [key,field] of Object.entries(fields)) {
        if (writing) raw[field] = Number(Boolean(wire[key]));
        else if (raw[field]) wire[key] = true;
    }
}
function numbers(raw, wire, fields, writing) {
    for (const [key,field] of Object.entries(fields)) {
        if (writing) {
            raw[field] = wire[key];
            if (Number(raw[field]) !== wire[key]) throw Error('Livesnap '+key+' outside native range');
        } else wire[key] = Number(raw[field]);
    }
}

export function transferVitality(environment,vitals,progress,knowledge,writing) {
    const views=createNativeRecordViews(environment), types=environment.extensionTypes?.groups;
    for (const species of types ? [...enums.monster,...types.monster] : enums.monster) {
        const vital = vitals[species.cIndex];
        const entry = writing ? progress.monsterVitality[species.key] : (progress.monsterVitality[species.key]={});
        numbers(vital,entry,{born:'born',died:'died'},writing);
        flags(vital,entry,{seenClose:'seen_close',photographed:'photographed'},writing);
        if (writing) {
            if (species.baseIndex != null && entry.genocided) throw Error('Invalid Livesnap genocide of '+species.key);
            const monster = views.record('struct permonst',environment.requireGlobal('mons')+species.cIndex*environment.ctypes.size('struct permonst'));
            vital.mvflags = (monster.geno&16)|(entry.extinct?1:0)|(entry.genocided?18:0)|(knowledge.eggKnowledge?.[species.key]?8:0);
        }
        else {
            if(vital.mvflags&1)entry.extinct=true;
            if(vital.mvflags&2)entry.genocided=true;
            if(vital.mvflags&8)knowledge.eggKnowledge[species.key]=true;
        }
    }
}

export const overviewFallbackExtension = 'org.nethack.overview-cemetery-fallback';

export const killerBytesExtension = 'org.nethack.killer-name-bytes';
export const typeNameBytesExtension = 'org.nethack.object-type-name-bytes';
export const annotationBytesExtension = 'org.nethack.level-annotation-bytes';
export const fruitBytesExtension = 'org.nethack.fruit-name-bytes';

// A launch spelling can already reproduce a truncated native UTF-8 string.
export function nativeSpelling(name, original) {
    return original !== undefined && decodeNativeText(original) === name ? original : encodeNativeText(name);
}

export function transferWorld(environment, saved, extensions) {
    const { ctypes, memory, requireGlobal } = environment;
    const views = createNativeRecordViews(environment);
    const global = name => views.record('struct instance_globals_' +
        (name.startsWith('sv') ? 'saved_' : '') + name.at(-1), requireGlobal(name));
    const writing = saved !== undefined;
    const world = saved ?? {
        knowledge: { objectTypeKnowledge:{}, objectDiscoveries:[], eggKnowledge:{}, levelOverview:{} },
        progress: { artifacts:{}, monsterVitality:{}, quest:{} },
        staticOverlays: { objectDefinitions:{}, appearanceDefinitions:{}, fruits:[] },
        dungeon: { dungeons:{}, branches:{}, branchOrder:[], specialLevels:{}, specialLevelOrder:[],
            generatedLevels:{}, levelAnchors:{} }
    };
    const {knowledge, progress, staticOverlays: overlays, dungeon} = world;
    const text = p => p ? memory.readString(Number(p.address ?? p)) : '';
    function portableName(extension,key,bytes,original) {
        const name=decodeNativeText(bytes);
        if (name.includes('\uFFFD') && bytes!==nativeSpelling(name,original))
            (extensions[extension] ??= {})[key]=Array.from(bytes,ch=>ch.charCodeAt(0));
        return name;
    }
    const readChar = n => n ? String.fromCharCode(n & 255) : '';
    const bonesByte = key => {
        const byte = key.charCodeAt(0) || 0;
        if (readChar(byte) !== key) throw Error('Invalid Livesnap bones key');
        return byte;
    };
    const storeText = (buffer, value) => {
        const bytes = new TextEncoder().encode(value);
        if (bytes.includes(0) || bytes.length >= buffer.length) throw Error('Livesnap string cannot fit its C field');
        for (let i=0;i<=bytes.length;i++) buffer[i]=bytes[i]??0;
    };
    const row = (type, base, index) => views.record(type, base + ctypes.size(type)*index);
    const svd = global('svd'), svm = global('svm');
    const objects = requireGlobal('objects');
    const types=environment.extensionTypes?.groups;
    const allObjects=types ? [...objectSlots,...types.object] : objectSlots;
    for (const slot of allObjects) {
        const obj = row('struct objclass', objects, slot.cIndex);
        const named = slot.stateKind;
        const table = named ? overlays.objectDefinitions : overlays.appearanceDefinitions;
        const overlay = writing ? table[slot.key] : (table[slot.key] = {});
        const spell = slot.class==='wand' || slot.class==='spellbook';
        const weapon = ['weapon','iron ball','chain'].includes(slot.class) || (slot.class==='tool' && obj.oc_skill!==0);
        const directions = spell ? spellDirections : weapon ? weaponDirections : ['none'];
        if (writing) {
            const source = overlay.descriptionSource;
            if (slot.baseIndex != null) {
                const {material} = environment.extensions.installed.type('object',slot.key);
                if (overlay.generationProbability !== 0 || source != null || overlay.unidentifiedDescription != null
                    || (material != null && overlay.material !== material)
                    || (slot.class === 'wand' && !['non-directional','none'].includes(overlay.directionBehavior)))
                    throw Error('Invalid Livesnap added object definition for '+slot.key);
            }
            obj.oc_name_idx = slot.cIndex;
            const appearance = source != null ? objectTypes.byKey.get(source) ?? allObjects.find(o=>o.key===source) : slot;
            if (!appearance || source === slot.key || (overlay.unidentifiedDescription ?? null) !== appearancePhrase(appearance))
                throw Error('Invalid Livesnap appearance for '+slot.key);
            obj.oc_descr_idx = appearance.cIndex;
            obj.oc_color = enumIndex('color',overlay.color);
            obj.oc_material = enumIndex('material',overlay.material);
            obj.oc_tough = Number(Boolean(overlay.tough));
            if (named) {
                obj.oc_prob = overlay.generationProbability;
                if (obj.oc_prob !== overlay.generationProbability) throw Error('Invalid Livesnap generation weight for '+slot.key);
                // Early v1 used "none" for both zero and NODIR.
                const dir = spell && overlay.directionBehavior==='none' && obj.oc_dir<=1
                    ? obj.oc_dir : directions.indexOf(overlay.directionBehavior);
                if(dir<0)throw Error('Invalid Livesnap direction for '+slot.key);
                obj.oc_dir = dir;
            }
        } else {
            const source = allObjects[obj.oc_descr_idx];
            // Module types inherit a prototype but have no unidentified appearance.
            const desc = appearancePhrase(source);
            if (desc) overlay.unidentifiedDescription = desc;
            if (source !== slot) overlay.descriptionSource = source.key;
            overlay.color = enumKey('color',obj.oc_color);
            overlay.material = enumKey('material',obj.oc_material);
            if (obj.oc_tough) overlay.tough = true;
            if (named) {
                overlay.generationProbability = obj.oc_prob;
                overlay.directionBehavior = directions[obj.oc_dir];
            }
        }
        if (!named) continue;
        const known = writing ? knowledge.objectTypeKnowledge[slot.key] : (knowledge.objectTypeKnowledge[slot.key]={});
        if (writing && slot.baseIndex != null && !(known.encountered && known.nameKnown))
            throw Error('Invalid Livesnap added object knowledge for '+slot.key);
        flags(obj,known,{nameKnown:'oc_name_known',encountered:'oc_encountered'},writing);
        if (writing) {
            if (known.userName?.includes('\0')) throw Error('Invalid Livesnap object type name');
            const spelling=saved.extensions?.[typeNameBytesExtension]?.[slot.key];
            obj.oc_uname=known.userName == null ? 0 : memory.cstring(spelling ? String.fromCharCode(...spelling) : encodeNativeText(known.userName));
        } else if (obj.oc_uname) known.userName=portableName(typeNameBytesExtension,slot.key,text(obj.oc_uname));
        for (const kind of ['buy','sell']) {
            const min = 'oc_'+kind+'_minseen', max = 'oc_'+kind+'_maxseen';
            const low = kind+'PriceMinimumSeen', high = kind+'PriceMaximumSeen';
            if (writing) {
                const minimum = BigInt(known[low] ?? '18446744073709551615');
                const maximum = BigInt(known[high] ?? 0);
                if ((known[low] == null) !== (known[high] == null)
                    || (known[low] != null && (minimum < 0n || minimum > maximum || BigInt.asUintN(64,maximum) !== maximum)))
                    throw Error('Invalid Livesnap '+kind+' price bounds for '+slot.key);
                obj[min]=minimum;
                obj[max]=maximum;
            } else if (obj[min]<=obj[max]) {
                known[low]=String(obj[min]); known[high]=String(obj[max]);
            }
        }
    }
    if (writing) {
        // Rebuild the class starts which o_init computes at new-game time.
        const starts = global('svb').bases;
        let previousClass = -1;
        const classCount=starts.length-2;
        for(const slot of objectSlots.slice(classCount)) {
            const cls=row('struct objclass',objects,slot.cIndex).oc_class;
            if(cls!==previousClass) {starts[cls]=slot.cIndex;previousClass=cls;}
        }
        starts[classCount]=starts[classCount+1]=objectSlots.length;
        for(let cls=classCount-1;cls>=0;cls--)
            if(!starts[cls])starts[cls]=starts[cls+1];
        environment.resolve('init_oclass_probs')();
        // disco[] reserves one contiguous slice per class, even with empty slots.
        writeObjectDiscoveries(knowledge.objectDiscoveries,svd.disco,starts);
    } else for(let i=0;i<svd.disco.length;i++) {
        if(svd.disco[i]) knowledge.objectDiscoveries.push(enumKey('object',svd.disco[i]));
    }

    transferVitality(environment,svm.mvitals,progress,knowledge,writing);
    const origins={gift:'gift',wish:'wish',named:'named',
        viaDip:'viadip',levelDefined:'lvldef',bones:'bones',randomlyGenerated:'rndm'};
    const artifactFlags={exists:'exists',found:'found',...origins}, originKeys=Object.keys(origins);
    const artBase=requireGlobal('artiexist'), artDiscovery=views.array('short',requireGlobal('artidisco'),enums.artifact.length+(types?.artifact.length??0));
    for(const art of types ? [...enums.artifact,...types.artifact] : enums.artifact) {
        const info=row('struct arti_info',artBase,art.cIndex);
        const wire=writing?progress.artifacts[art.key]:(progress.artifacts[art.key]={});
        if (writing && originKeys.filter(key=>wire[key]).length>1) throw Error('Conflicting Livesnap artifact origins for '+art.key);
        flags(info,wire,artifactFlags,writing);
    }
    if(writing && new Set(progress.artifactDiscoveryOrder).size !== (progress.artifactDiscoveryOrder?.length??0))
        throw Error('Duplicate Livesnap artifact discovery');
    if(writing && progress.artifactDiscoveryOrder?.length>artDiscovery.length)throw Error('Invalid Livesnap artifact discovery count');
    if(writing)for(let i=0;i<artDiscovery.length;i++)artDiscovery[i]=progress.artifactDiscoveryOrder?.[i]?
        (environment.extensionTypes?.find('artifact',progress.artifactDiscoveryOrder[i])?.cIndex ?? enumIndex('artifact',progress.artifactDiscoveryOrder[i])):0;
    else for(let i=0;i<artDiscovery.length && artDiscovery[i];i++)
        (progress.artifactDiscoveryOrder??=[]).push(environment.extensionTypes?.find('artifact',artDiscovery[i])?.key ?? enumKey('artifact',artDiscovery[i]));
    const killer=global('svk').killer, formats=['killed by an','killed by','no prefix'];
    function transferKiller(raw, entry, key) {
        if (writing) {
            const bytes=saved.extensions?.[killerBytesExtension]?.[key];
            if(bytes)memory.writeString(raw.name.address,Uint8Array.from(bytes));
            else storeText(raw.name,entry?.name??'');
            raw.format=formats.indexOf(entry?.format??formats[0]);
        } else return {name:portableName(killerBytesExtension,key,text(raw.name)),format:formats[raw.format]};
    }
    if (writing) transferKiller(killer,progress.immediateKiller,'immediate');
    else if (killer.name[0]) progress.immediateKiller=transferKiller(killer,undefined,'immediate');
    let delayedIndex=progress.delayedKillers?.length??0; // The reader prepends each node in reverse order.
    chain(killer,'next','struct kinfo',progress.delayedKillers??[],(raw,entry)=>{
        if (writing) {
            transferKiller(raw,entry,--delayedIndex);
            raw.id=enumIndex('property',entry.property);
        } else (progress.delayedKillers??=[]).push({...transferKiller(raw,undefined,entry-1),property:enumKey('property',raw.id)});
    });

    const oracles=global('svo'), oracleState=global('go');
    const oracleCount=writing?(progress.remainingOracles?.length??0):Number(oracles.oracle_cnt);
    if (oracleCount && (writing || oracleState.oracle_flg>=0)) {
        const lines=new TextDecoder().decode(environment.filesystem.readFile('/nethack/oracles')).split('\n');
        const entries=lines.slice(2,2+Number(lines[1])).map((line,i)=>({
            key:i?'oracle '+i:'scornful oracle',offset:BigInt(parseInt(line,16))
        }));
        if (writing) {
            oracles.oracle_loc=memory.calloc(oracleCount,8);
            oracles.oracle_cnt=oracleCount;
            oracleState.oracle_flg=1;
        }
        for (let i=0;i<oracleCount;i++) {
            const at=Number(oracles.oracle_loc)+8*i;
            if (writing) {
                const entry=entries.find(item=>item.key===progress.remainingOracles[i]);
                if (!entry) throw Error('Unknown Livesnap oracle');
                memory.view.setBigUint64(at,entry.offset,true);
            } else {
                const entry=entries.find(item=>item.offset===memory.view.getBigUint64(at,true));
                if (!entry) throw Error('Unknown NetHack oracle offset');
                (progress.remainingOracles??=[]).push(entry.key);
            }
        }
    } else if (writing) {
        oracles.oracle_loc=oracles.oracle_cnt=oracleState.oracle_flg=0;
    }
    const q=global('svq').quest_status;
    flags(q,progress.quest,{firstHomeReached:'first_start',metLeader:'met_leader',leaderAngry:'pissed_off',
        questAssigned:'got_quest',leaderKilled:'killed_leader',firstLocateReached:'first_locate',
        metIntermediary:'met_intermed',finalQuestAssigned:'got_final',metNemesis:'met_nemesis',
        nemesisKilled:'killed_nemesis',fightingNemesis:'in_battle',cheatingDetected:'cheater',
        touchedArtifact:'touched_artifact',offeredArtifact:'offered_artifact',receivedThanks:'got_thanks',
        leaderDead:'leader_is_dead'},writing);
    numbers(q,progress.quest,{readinessRejections:'not_ready',goalVisits:'made_goal'},writing);
    for(const [key,field] of [['leaderGender','ldrgend'],['nemesisGender','nemgend'],['deityGender','godgend']]) {
        if(writing) q[field]=enumIndex('gender',progress.quest[key]);
        else progress.quest[key]=enumKey('gender',q[field]);
    }
    if(writing) q.leader_m_id=Number(progress.quest.leader?.split(':')[1]??0);
    else if(q.leader_m_id)progress.quest.leader='monster:'+q.leader_m_id;
    const tune=global('svt').tune;
    if(writing)storeText(tune,progress.castleTune); else progress.castleTune=text(tune);
    const gf=global('gf');
    const preferred=text(global('svp').pl_fruit);
    if(writing) {
        const launchNames=new Map(), spellings=saved.extensions?.[fruitBytesExtension];
        for(let fruit=gf.ffruit;fruit;fruit=fruit.nextf)launchNames.set(fruit.fid,text(fruit.fname));
        gf.ffruit=0;
        for(const fruit of [...(overlays.fruits ?? [])].reverse()){
            const rec=views.record('struct fruit',memory.calloc(1,ctypes.size('struct fruit')));
            rec.fid=Number(fruit.id.slice(6));
            if(fruit.name.includes('\0'))throw Error('Invalid Livesnap fruit name');
            const original=fruit.id===saved.commandContext.currentFruit?preferred:launchNames.get(rec.fid);
            const fallback=nativeSpelling(fruit.name,original), override=spellings?.[fruit.id];
            const bytes=override ? String.fromCharCode(...override) : fallback;
            if(bytes.length>=rec.fname.length || (override && bytes===fallback))throw Error('Invalid Livesnap fruit name bytes');
            memory.writeString(rec.fname.address,bytes);
            rec.nextf=gf.ffruit;gf.ffruit=rec;
        }
    } else {
        const configured=environment.configuredFruit, current=global('svc').context.current_fruit;
        portableName(fruitBytesExtension,'preferred',preferred,configured?.bytes);
        for(let fruit=gf.ffruit;fruit;fruit=fruit.nextf) {
            const id='fruit:'+fruit.fid, original=fruit.fid===current ? preferred : id===configured?.id ? configured.bytes : undefined;
            overlays.fruits.push({id,name:portableName(fruitBytesExtension,id,text(fruit.fname),original)});
        }
    }
    const topology = svd.dungeon_topology;
    const count = global('svn');
    const dungeonFields={entryLevelNumber:'entry_lev',reachedLevelNumber:'dunlev_ureached',levelCount:'num_dunlevs',
        ledgerStart:'ledger_start',depthStart:'depth_start'};
    const dungeonFlags={hellish:'hellish',mazeLike:'maze_like',rogueLike:'rogue_like',unconnected:'unconnected'};
    const alignments={0:'unaligned',1:'chaotic',2:'neutral',4:'lawful'};
    const alignment = (raw,wire) => {
        if(writing) raw.align=Number(Object.keys(alignments).find(i=>alignments[i]===wire.alignment));
        else wire.alignment=alignments[raw.align];
    };
    const names = [];
    if(writing) count.n_dgns=Object.keys(dungeon.dungeons).length;
    const ordered=writing ? Object.values(dungeon.dungeons).sort((a,b)=>a.ledgerStart-b.ledgerStart) : [];
    for(let i=0;i<count.n_dgns;i++){
        const d=svd.dungeons[i], wire=writing ? ordered[i] : {};
        if(writing){
            const {levelCount,entryLevelNumber,reachedLevelNumber,ledgerStart,depthStart}=wire;
            const previous=ordered[i-1];
            if(levelCount<1 || levelCount>32 || entryLevelNumber<1 || entryLevelNumber>levelCount ||
                reachedLevelNumber<0 || reachedLevelNumber>levelCount || depthStart!==(depthStart|0) ||
                ledgerStart!==(previous ? previous.ledgerStart+previous.levelCount : 0))
                throw TypeError('Invalid Livesnap dungeon bounds for '+wire.displayName);
        }
        numbers(d,wire,dungeonFields,writing); flags(d.flags,wire,dungeonFlags,writing); alignment(d.flags,wire);
        for(const [key,field] of [['displayName','dname'],['prototype','proto'],['fillLevel','fill_lvl'],['themedRooms','themerms']]){
            if(writing)storeText(d[field],wire[key]); else wire[key]=decodeNativeText(text(d[field]));
        }
        if(writing)d.boneid=bonesByte(wire.bonesKey); else wire.bonesKey=readChar(d.boneid);
        names.push(wire.displayName);
        if(!writing)dungeon.dungeons[wire.displayName]=wire;
        const themes=global('gl').luathemes[i];
        if(themes) {
            const call=(name,...args)=>environment.resolve(name)(themes,...args);
            const names={law:'lawful',neutral:'neutral',chaos:'chaotic'};
            if (!writing) {
                const align=environment.peekLuaGlobal(themes,'align');
                const order=align?.rawget && [1n,2n,3n].map(index=>align.values.get(index));
                if (order && order.every(word=>typeof word==='string' && Object.hasOwn(names,word))) {
                    wire.themedRoomsAlignmentOrder=order.map(word=>names[word]);
                    continue;
                }
            }
            const top=call('lua_gettop');
            try {
                call('lua_getglobal',environment.services.literal('align'));
                if(!writing) wire.themedRoomsAlignmentOrder=[];
                for(let k=1;k<=3;k++){
                    if(writing){
                        const word=Object.keys(names).find(v=>names[v]===wire.themedRoomsAlignmentOrder[k-1]);
                        call('lua_pushstring',environment.services.literal(word)); call('lua_rawseti',-2,BigInt(k));
                    } else {
                        call('lua_rawgeti',-1,BigInt(k));
                        wire.themedRoomsAlignmentOrder.push(names[text(call('lua_tolstring',-1,0))]);
                        call('lua_settop',top+1);
                    }
                }
            } finally {call('lua_settop',top);}
        }
    }
    if(!writing)dungeon.mainDungeon=names[0];
    for(const name of ['tower','mines','sokoban','quest','tutorial']){
        if(writing)topology['d_'+name+'_dnum']=names.indexOf(dungeon[name+'Dungeon']);
        else dungeon[name+'Dungeon']=names[topology['d_'+name+'_dnum']];
    }
    const byLedger=ledger=>names.findIndex((name,i)=>svd.dungeons[i].ledger_start<ledger &&
        svd.dungeons[i].ledger_start+svd.dungeons[i].num_dunlevs>=ledger);
    function readLevel(raw) {
        return raw.dlevel && raw.dnum<names.length ? 'level:'+(svd.dungeons[raw.dnum].ledger_start+raw.dlevel) : null;
    }
    function writeLevel(raw,id) {
        const ledger=id == null ? 0 : savedLedger(environment,id), i=byLedger(ledger);
        raw.dnum=i<0?0:i;raw.dlevel=i<0?0:ledger-svd.dungeons[i].ledger_start;
    }
    const anchors={oracle:'oracle',bigRoom:'bigroom',rogueLevel:'rogue',medusa:'medusa',castle:'stronghold',
        valley:'valley',wizardTower1:'wiz1',wizardTower2:'wiz2',wizardTower3:'wiz3',juiblex:'juiblex',
        orcus:'orcus',baalzebub:'baalzebub',asmodeus:'asmodeus',fakeWizardPortal:'portal',sanctum:'sanctum',
        earthPlane:'earth',waterPlane:'water',firePlane:'fire',airPlane:'air',astralPlane:'astral',
        questHome:'qstart',questLocate:'qlocate',questGoal:'nemesis',knox:'knox',minesEnd:'mineend',sokobanEnd:'sokoend'};
    for(const [key,field] of Object.entries(anchors)){
        const loc=topology['d_'+field+'_level'];
        if(writing)writeLevel(loc,dungeon.levelAnchors[key]);
        else if(readLevel(loc))dungeon.levelAnchors[key]=readLevel(loc);
    }
    const inv=global('svi').inv_pos;
    if(writing)[inv.x,inv.y]=dungeon.invocationPosition??[0,0];
    else if(inv.x||inv.y)dungeon.invocationPosition=[inv.x,inv.y];
    // Initialize mkmaze's file statics before installing the saved traversal bit.
    if(writing)environment.resolve('is_exclusion_zone')(0,-1,-1);
    const bubble=requireGlobal('mkmaze.up');
    if(writing)memory.HEAPU8[bubble]=Number(dungeon.planeBubbleTraversal==='forward');
    else dungeon.planeBubbleTraversal=memory.HEAPU8[bubble]?'forward':'reverse';

    function chain(group,field,type,ids,transfer){
        if(writing){
            group[field]=0;
            for(const id of (ids ?? []).toReversed()){
                const item=views.record(type,memory.calloc(1,ctypes.size(type)));
                item.next=group[field];group[field]=item;transfer(item,id);
            }
        } else {
            let index=0;
            for(let item=group[field];item;item=item.next)transfer(item,++index);
        }
    }
    const branchTypes=['stairs','no endpoint A','no endpoint B','portal'];
    const branchPointers=new Map();
    chain(global('svb'),'branches','struct branch',dungeon.branchOrder,(b,index)=>{
        const id=writing?index:'branch:'+b.id;
        branchPointers.set(id,b);
        const wire=writing?dungeon.branches[id]:{id};
        if(writing){b.id=Number(id.slice(7));b.type=branchTypes.indexOf(wire.type);b.end1_up=Number(wire.endOrientation==='endpoint A upward');}
        else {wire.type=branchTypes[b.type];wire.endOrientation=b.end1_up?'endpoint A upward':'endpoint B upward';}
        for(const [key,loc] of [['endpointA',b.end1],['endpointB',b.end2]]){
            if(writing){
                if(wire[key].kind==='unplaced'){
                    loc.dnum=names.length;loc.dlevel=0;
                    // Floating Knox keeps its original main-dungeon level for named level teleport.
                    if(key==='endpointA' && wire.endpointB.kind==='level' && wire.endpointB.level===dungeon.levelAnchors.knox){
                        const knox=topology.d_knox_level;
                        loc.dlevel=svd.dungeons[knox.dnum].depth_start+knox.dlevel-ordered[0].depthStart;
                    }
                }
                else writeLevel(loc,wire[key].level);
            }else wire[key]=loc.dnum>=names.length?{kind:'unplaced'}:{kind:'level',level:readLevel(loc)};
        }
        if(!writing){dungeon.branches[id]=wire;dungeon.branchOrder.push(id);}
    });
    const installed=environment.extensions?.installed;
    chain(global('svs'),'sp_levchn','struct s_level',dungeon.specialLevelOrder,(level,index)=>{
        const id=writing?index:'special:'+index;
        const wire=writing?dungeon.specialLevels[id]:{flags:{}};
        if(writing){
            writeLevel(level.dlevel,wire.level);
            let key=wire.key;
            if(key.length===15 && level.dlevel.dnum===topology.d_sokoban_dnum && installed?.levelPrototypes.size){
                // Older exports truncated long IDs at 15 bytes. The branch depth disambiguates shared prefixes.
                for(const def of installed.definitions.values()){
                    const declared=def.levels[def.levels.length-level.dlevel.dlevel]?.id;
                    if(declared?.startsWith(key))key=declared;
                }
            }
            storeText(level.proto,installed?.levelPrototypes.get(key) ?? key);
            level.boneid=bonesByte(wire.bonesKey);level.rndlevs=wire.variantCount;
        }
        else {
            wire.level=readLevel(level.dlevel);
            const proto=decodeNativeText(text(level.proto));
            wire.key=installed?.builders.get(proto+'.lua')?.level.id ?? proto;
            wire.bonesKey=readChar(level.boneid);wire.variantCount=level.rndlevs;
        }
        flags(level.flags,wire.flags,{town:'town',...dungeonFlags},writing);alignment(level.flags,wire);
        if(!writing){dungeon.specialLevels[id]=wire;dungeon.specialLevelOrder.push(id);}
    });

    const featureFields={altars:'naltar',fountains:'nfount',graves:'ngrave',ice:'ice',lava:'lava',shops:'nshop',
        sinks:'nsink',temples:'ntemple',thrones:'nthrone',trees:'ntree',water:'water'};
    const memoryFlags={notReachable:'notreachable',forgotten:'forgot',knownBones:'knownbones',oracle:'oracle',
        sokobanSolved:'sokosolved',bigRoom:'bigroom',castle:'castle',castleTuneKnown:'castletune',valley:'valley',
        sanctum:'msanctum',ludios:'ludios',rogueLevel:'roguelevel',questSummons:'quest_summons',
        questing:'questing',vibratingSquare:'vibrating_square'};
    const overviewOrder=Object.keys(knowledge.levelOverview ?? {}).sort((a,b)=>Number(a.slice(6))-Number(b.slice(6)));
    chain(svm,'mapseenchn','struct mapseen',overviewOrder,(item,index)=>{
        const id=writing?index:readLevel(item.lev);
        const wire=writing?knowledge.levelOverview[id]:{level:id,features:{},flags:{}};
        numbers(item.feat,wire.features,featureFields,writing);flags(item.flags,wire.flags,memoryFlags,writing);
        const altar=[null,'chaotic','neutral','lawful'];
        if(writing){
            writeLevel(item.lev,id);
            item.final_resting_place=saved.extensions?.[overviewFallbackExtension]?.levels.includes(id)?0:writeCemetery(environment,wire.finalRestingPlaces,saved.extensions,id);
            item.br=branchPointers.get(wire.knownBranch)??0;
            const spelling=saved.extensions?.[annotationBytesExtension]?.[id];
            const annotation=spelling ? String.fromCharCode(...spelling) : encodeNativeText(wire.customName??'');
            item.custom=annotation?memory.cstring(annotation):0;
            item.custom_lth=annotation.length;
            item.feat.msalign=altar.indexOf(wire.features.altarAlignment??null);
            item.feat.shoptype=wire.features.shopType==='untended'?13:wire.features.shopType?enumIndex('roomType',wire.features.shopType):0;
            for(const room of wire.rooms??[]){
                const slot=Number(room.room?.slice(5));
                if(room.room!=='room:'+slot || !Number.isInteger(slot) || slot<0 || slot>=item.msrooms.length)
                    throw Error('Invalid Livesnap overview room slot');
                flags(item.msrooms[slot],room,{seen:'seen',untended:'untended'},true);
            }
        } else {
            if(item.final_resting_place)wire.finalRestingPlaces=readCemetery(environment,item.final_resting_place,extensions,id);
            if(item.br)wire.knownBranch='branch:'+item.br.id;
            if(item.custom)wire.customName=portableName(annotationBytesExtension,id,text(item.custom));
            if(item.feat.msalign)wire.features.altarAlignment=altar[item.feat.msalign];
            if(item.feat.shoptype)wire.features.shopType=item.feat.shoptype===13?'untended':enumKey('roomType',item.feat.shoptype);
            for(let i=0;i<item.msrooms.length;i++)if(item.msrooms[i].seen||item.msrooms[i].untended){
                const room={room:'room:'+i};flags(item.msrooms[i],room,{seen:'seen',untended:'untended'},false);(wire.rooms??=[]).push(room);
            }
            knowledge.levelOverview[id]=wire;
        }
    });
    const info=global('svl').level_info;
    const hero=views.record('struct you',requireGlobal('u'));
    for(let ledger=1;ledger<info.length;ledger++){
        const id='level:'+ledger, item=info[ledger];
        if(writing){
            const wire=dungeon.generatedLevels[id];
            item.flags=(wire?.visited?1:0)|(wire?.partExists&&id!==world.hero?.level?4:0);
        }else if(item.flags&5||id===readLevel(hero.uz)||knowledge.levelOverview[id]){
            const dn=byLedger(ledger),d=svd.dungeons[dn],wire={level:id,address:{levelId:id,ledger,
                dungeon:names[dn],depth:d.depth_start+ledger-d.ledger_start-1}};
            if(item.flags&1)wire.visited=true;
            if(item.flags&4||id===readLevel(hero.uz))wire.partExists=true;
            if(knowledge.levelOverview[id]?.customName)wire.annotation=knowledge.levelOverview[id].customName;
            dungeon.generatedLevels[id]=wire;
        }
    }
    return world;
}
