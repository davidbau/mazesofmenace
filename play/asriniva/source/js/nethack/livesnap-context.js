import { commandName } from './livesnap-options.js';
import { refId, entityLink, lookup, writeCString, snap, onMap, levelId, transferLevel, engravingTypes, scalars, coord, writeNumber, invalidState, portableText, encodeNativeText, enumKey, enumMask, maskKeys } from './livesnap-state.js';
import { nativeTextBytes, typeIndex, typeKey } from './livesnap-entities.js';
import { hungerCategories } from './livesnap-hero.js';

const commandRecords = [
    ['digging', 'digging', `effort:effort
        lastDigMove:$lastdigtime
        down:?down
        chewing:?chew
        warned:?warned
        quiet:?quiet`],
    ['tin', 'tin', `usedTurns:usedtime
        requiredTurns:reqtime`],
    ['meal', 'victual', `usedTurns:usedtime
        requiredTurns:reqtime
        nutritionPerTurnCode:nmod
        couldChoke:?canchoke
        fullWarningGiven:?fullwarn
        eating:?eating
        resetAtTurnEnd:?doreset`],
    ['spellbook', 'spbook', `remainingDelay:delay`],
    ['takeoff', 'takeoff', `remainingMask:$mask
        currentMask:$what
        remainingDelay:delay
        cancelledPuttingOn:?cancelled_don`],
    ['engraving', 'engraving', `actionCount:actionct`],
    ['tribute', 'tribute', `enabled:?enabled
        bookStocked:?bookstock
        deathNoticed:?Deathnotice`],
    ['lifeLists', 'lifelist', `seenUpClose:$total_seen_upclose
        photographed:$total_photographed`]
];

function travelCursorFromHistory(context, history, env, move, presentation) {
    if (context.travel || context.rememberedTravelTarget || context.runMode==='automatic travel') return false;
    const repeat=context.repeatCommand, messages=history.messages??[];
    if (repeat?.[0]?.command==='reqmenu' && repeat[1]?.command==='travel') return false;
    // Esc clears repeat. Hiding both messages leaves the prior line pending.
    const pending=history.pendingMessage, travel=repeat?.[0]?.command==='travel';
    const question='Where do you want to travel to?', answer='You are already here.';
    const hidden=text=>env.invoke('msgtype_type', env.services.literal(text),0)===2;
    const G=env.globals, u=G.u;
    const line=presentation?.messageWindow.currentMessages?.at(-1)?.trimEnd();
    const sameSquare=()=>u.ux===u.ux0 && u.uy===u.uy0;
    // A blocked step can reset the previous position but retains a direction.
    const stationary=()=>!u.dx && !u.dy && sameSquare();
    if (travel && hidden(answer) && hidden(question)) {
        // Moving the cursor replaces the top line even if an earlier trip cleared the pending message.
        if (G.iflags.autodescribe) {
            if (!presentation) return !!pending;
            // Escape clears the visible toggle message but leaves it pending.
            if (!line) return !/^Automatic description (of features under cursor )?is on\.$/.test(pending?.text);
            if (line.endsWith(' (here)')) return true;
            // Cursor help or a toggle can leave its prompt visible. A step
            // to a different square advances the move past that prompt.
            if (pending?.move===String(move) && pending.text===line) return true;
            // Invisible heroes can see terrain instead of their name. Map and
            // screen coordinates alone can also match after a successful step.
            if (!pending && stationary() && !line.endsWith(' (no travel path)')) return true;
            // self_lookat appends mounting, concealment and trap descriptions.
            const name=' called '+env.memory.readString(G.svp.plname.address);
            const label=line.replace(/ (?:<\d+,\d+>|\[\d+,\d+\])$/, '');
            return label.endsWith(name) || label.includes(name+', ');
        }
        if (pending && (pending.move===String(move) || sameSquare())) return true;
    }
    // Ctrl-A restores the travel command on Escape. The prompt clears even
    // when a hidden question leaves the previous confirmation in history.
    if (travel && presentation && !line && (G.iflags.autodescribe || !hidden(answer))) return false;
    let confirmation;
    for (let i=messages.length; i>=0; --i) {
        const message=i===messages.length ? pending : messages[i];
        // Choosing the current square costs no turn. Older lines predate a completed trip.
        if (travel && message?.move!=null && message.move!==String(move)) break;
        if (message?.text.startsWith(question)) {
            if (!confirmation && repeat?.length && hidden(answer)) {
                // A later command can replace travel in the repeat queue. settrack
                // records the destination before the move counter advances.
                const age=Number(BigInt(move)-BigInt(message.move??move));
                if (age<=0 || message===pending) return true;
                const next=messages[i+1]??pending;
                if (next?.move===message.move && /^(Pardon me, |You move right into )/.test(next.text)) return false;
                const {utrack,utcnt,utpnt}=env.state('track'), size=utrack.length-1;
                if (age>utcnt || age===size) return true;
                if (age===utcnt) return stationary();
                const at=(utpnt+size-age)%size, before=utrack[(at+size-1)%size], after=utrack[at];
                return before.x===after.x && before.y===after.y;
            }
            return !!confirmation && (message.move==null || confirmation.move==null || message.move===confirmation.move);
        }
        if (message?.text===answer) {
            // MSGTYPE can suppress the question without suppressing its answer.
            if ((message===pending && travel) || (repeat?.length && hidden(question))) return true;
            confirmation=message;
        }
    }
    return false;
}

// Native mazes and Rogue bypass des.level_init. Returning to the
// starting floor also leaves the last builder's flags in effect.
function transferTerrain(env,G,dungeon,level,extensions,writing) {
    const {rogueLevel,oracle,sokobanEnd}=dungeon.levelAnchors;
    const branchOf=key=>dungeon.generatedLevels[key].address.dungeon;
    const specials=Object.values(dungeon.specialLevels??{});
    const at=key=>specials.find(s=>s.level===key);
    const inherited=(key,maze)=>key==='level:1' || key===rogueLevel ||
        (maze && branchOf(key)===dungeon.mainDungeon && !at(key));
    let {is_maze_lev:maze,is_cavernous_lev:cavern}=G.svl.level.flags;
    if(inherited(level,maze)){
        // Same-turn travel can tie departure times. Use the newest entity
        // as a hint, retaining an explicit override whenever this is wrong.
        const current=level; let latest=-1n, newest=-1;
        for(const {level:{levelId:key,flags,entities,lastActiveMove}} of env.livesnapLevels?.values()??[]){
            if(key===current || inherited(key,flags.maze))continue;
            const move=BigInt(lastActiveMove);
            if(move<latest)continue;
            let last=0;
            for(const group of [entities.objects,entities.monsters])
                for(const name in group)last=Math.max(last,id(name));
            if(move===latest && (last<newest || (last===newest && key>=level)))continue;
            latest=move; newest=last; level=key;
            ({maze,cavernous:cavern}=flags);
        }
    }
    const special=at(level), branch=branchOf(level), quest=branch===dungeon.questDungeon;
    // The Oracle and the replacement branch's final map can be built without
    // level_init. Preserve explicit flags for alternate builders and revisits.
    const initialized=special?.flags?.town || (quest && !special) ? !!(maze || cavern)
        : special ? level!==oracle && !(level===sokobanEnd && env.extensions?.installed?.definitions.size)
        : !!dungeon.dungeons[branch].fillLevel;
    const icedPools=quest && enumKey('role',G.flags.initrole)==='valkyrie';
    const memory=env.memory.HEAPU8, init=env.requireGlobal('sp_lev.splev_init_present'), ice=env.requireGlobal('sp_lev.icedpools');
    if(writing){
        const state=extensions[snap.terrain]??{initialized,icedPools};
        memory[init]=+state.initialized;
        memory[ice]=+state.icedPools;
    }else if(!!memory[init]!==initialized || !!memory[ice]!==icedPools)
        extensions[snap.terrain]={initialized:!!memory[init],icedPools:!!memory[ice]};
}

const id=value=>value?Number(value.split(':').at(-1)):0;
const {main:contextFields, ...contextGlobals} = {
    main: `wizardCount:no_of_wizards
        mysteriousForceCounter:mysteryforce
        randomizedEscapeIntroducer:rndencode
        warningLevel:warnlevel
        nextAttributeCheckMove:$next_attrib_check
        nextClairvoyanceMove:$seer_turn
        lastSnickersneeMove:$snickersnee_turn
        lastStethoscopeMove:$stethoscope_seq
        tipsShown:$tips
        travel:?travel
        firstTravelStep:?travel1
        forceFight:?forcefight
        suppressPickup:?nopick
        madeAmulet:?made_amulet
        monstersMoving:?mon_moving
        movementInProgress:?mv
        objectBypassesPresent:?bypasses
        doorOpenedThisMonsterTurn:?door_opened
        resumeWish:?resume_wish`,
    gm: `makeObjectTrapWarningCount:mkot_trap_warn_count`,
    gb: `lastBoulderPushMessageMove:$bldrpushtime`,
    gn: `lastMonsterCombatNoiseMove:$noisetime`,
    gf: `lastMonsterCombatNoiseWasFar:?far_noise
        lastShopkeeperFollowMessageMove:$followmsg`,
    gw: `lastWarningWailMove:$wailmsg`,
    iflags: `deferredDecorPending:?defer_decor`,
    gd: `lastMonsterCorpseDestroyed:?disintegested`
};
function transferContextFields(env,G,c,s,writing) {
    for(const [global,fields] of Object.entries(contextGlobals)) scalars(G[global],s,fields,writing);
    const at=env.requireGlobal('shk.pick_pick.pickmovetime');
    const pickMove=writing ? BigInt(s.lastShopkeeperPickComplaintMove??0) : env.ctypes.load('long',at);
    if(pickMove){
        if(writing){
            // SHK initializes its statics on first use. A room lookup does no gameplay work.
            env.invoke('inside_shop',G.u.ux,G.u.uy);
            env.ctypes.store('long',at,pickMove);
        }else s.lastShopkeeperPickComplaintMove=String(pickMove);
    }
    const b=G.gb;
    transferLevel(env,c.digging.level,s.digging,'level',writing);
    coord(writing,c.digging.pos,s.digging,'position');
    coord(writing,c.engraving.pos,s.engraving,'position');
    if(writing && !s.lastHitPosition)b.bhitpos.x=b.bhitpos.y=0;
    else coord(writing,b.bhitpos,s,'lastHitPosition');
    for(const [node,field,row,key] of [
        [c.objsplit,'parent_oid',s.splitObjects,'parent'],
        [c.objsplit,'child_oid',s.splitObjects,'child'],
        [c.novel,'id',s.novel,'object'],
        [b,'bldrpush_oid',s,'lastPushedBoulder']]){
        if(writing)writeNumber(node,field,id(row[key]),key);
        else if(node[field])row[key]='object:'+node[field];
    }
    scalars(c,s,'runMode:run:commandRunMode',writing,true);
    scalars(G.go,s,'lastReportedBurden:oldcap:burden',writing,true);
    scalars(G.gd,s,'unsafeWaitWarningCount:did_nothing_flag',writing,true);
    scalars(G.ga,s,'unsafeSearchWarningCount:already_found_flag',writing,true);
    const a=c.achieveo, tracking=s.achievementTracking;
    scalars(a,tracking,'minetownReached:?minetn_reached',writing);
    for(const [key,field,type] of [['mines','mines_prize_oid','mines_prize_otyp'],['sokoban','soko_prize_oid','soko_prize_otyp'],
            ['castle','castle_prize_old','castle_prize_otyp']]){
        const prize=key+'Prize',kind=prize+'Type';
        if(writing){
            a[field]=id(tracking[prize]);
            if(!a[field] && tracking[kind]!=null)throw TypeError('Livesnap '+key+' prize type without an object identity');
            a[type]=a[field]?typeIndex(env,'object',tracking[kind]):0;
        }else if(a[field]){
            tracking[prize]='object:'+a[field];
            tracking[kind]=typeKey(env,'object',a[type]);
        }
    }
    for(const [key,field] of [['objectTraits','obj'],['polymorphedTraits','polyd']]){
        if(writing)c.warntype[field]=BigInt(enumMask('migrationTrait',s.warningTarget[key]));
        else {
            const traits=maskKeys('migrationTrait',Number(BigInt.asUintN(32,c.warntype[field])));
            if(traits.length)s.warningTarget[key]=traits;
        }
    }
    scalars(c,s,contextFields,writing);
    for(const [key,field,mapping] of commandRecords) scalars(c[field],s[key],mapping,writing);
}

// A command can retain an ID while its target is on another level.
// A lock always points at a live box or current map cell when set.
function transferTargets(env,G,c,s,level,entities,writing) {
    const lock=G.gx.xlock;
    if(!writing && (lock.box || lock.door || lock.usedtime)){
        s.lockAttempt={method:lock.picktyp<=1
            ? {kind:'forcing',force:lock.picktyp?'blade':'blunt'}
            : {kind:'picking',tool:typeKey(env,'object',lock.picktyp)}};
        if(lock.door){
            const tiles=G.svl.level.locations, base=tiles[0][0].address;
            const offset=lock.door.address-base, stride=tiles[1][0].address-base;
            s.lockAttempt.door=[Math.floor(offset/stride),offset%stride/env.ctypes.size('struct rm')];
        }
    }
    const attempt=s.lockAttempt, legacy=attempt?.target;
    if(writing){
        if(legacy && (attempt.box || attempt.door))invalidState('mixed lock targets');
        const door=attempt?.door??legacy?.position;
        if(attempt && !attempt.box && !legacy && !door && !attempt.usedTurns)invalidState('empty lock attempt');
        if(door && !onMap(door))invalidState('lock door position');
        lock.door=door?G.svl.level.locations[door[0]][door[1]]:0;
        lock.picktyp=attempt?.method.kind==='picking'?typeIndex(env,'object',attempt.method.tool):
            Number(attempt?.method.force==='blade');
    }
    scalars(lock,attempt??{},'usedTurns:usedtime successChance:chance ?magicKey',writing);
    for(const [owner,field,row,key='object',kind='object'] of [
        [c.tin,'tin',s.tin],[c.spbook,'book',s.spellbook],[c.victual,'piece',s.meal],
        [lock,'box',attempt,'box'],[c.polearm,'hitmon',s.polearm,'lastTarget','monster']]){
        const group=kind+'s', monster=kind==='monster', identity=monster?'m_id':'o_id';
        if(writing){
            const ref=owner===lock ? attempt?.box??legacy?.object : row[key];
            const scope=ref?.$ref.split('#')[0];
            const remote=owner!==lock && scope && scope!==level && scope!=='global';
            const target=ref && !remote ? lookup(entities[group],refId(ref)) : 0;
            if(!monster && target.where===9)throw Error('Deleted object in Livesnap command context');
            owner[field]=target;
            if(owner!==lock)owner[identity]=monster && target?0:id(ref?.$ref);
        }else{
            const node=owner[field], number=node?.[identity]??(owner!==lock && owner[identity]);
            if(!number)continue;
            const name=kind+':'+number;
            const scope=node ? (entities?.[group]?.[name]?'':level)
                : env.livesnapLevels?.values().find(({level:l})=>l.levelId!==level && l.entities?.[group]?.[name])?.level.levelId;
            if(scope!=null)row[key]=entityLink(group,name,scope);
        }
    }
}

export function readContext(env, extensions = {}, history, dungeon, globalEntities, presentation) {
    const G=env.globals;
    const initiator=G.gc.Cmd.extcmd_char&255;
    if(initiator!==env.promptKey())extensions[snap.promptKey]={byte:initiator};
    const c=G.svc.context, text=p=>env.memory.readString(Number(p.address??p));
    const engr=c.engraving;
    const activeLevel=levelId(env);
    const engravingText = text(engr.text);
    const out={jingle:text(c.jingle),heroMovesThisCycle:true,
        digging:{},tin:{},spellbook:{},meal:{},takeoff:{verb:text(c.takeoff.disrobing)},
        engraving:{text:portableText(engravingText,bytes => extensions[snap.stylusBytes]={bytes}),type:engravingTypes[engr.type],
            nextCharacterIndex:engr.nextc?Number(engr.nextc)-engr.text.address:0},
        warningTarget:{},polearm:{},splitObjects:{},tribute:{},novel:{passageCount:c.novel.count},achievementTracking:{},
        lifeLists:{},
        inventoryLetterCursor:G.gl.lastinvnr};
    transferContextFields(env,G,c,out,false);
    const iFlags=G.iflags;
    if(iFlags.travelcc.x)coord(false,iFlags.travelcc,out,'rememberedTravelTarget');
    const selection=env.start('monster-selection').environment;
    const move=G.svm.moves, cached=selection.oldmoves;
    if(cached>0n && (cached>=move || (G.gg.gmst_stored && cached>=G.gg.gmst_moves))){
        const target=cached===move ? out : (extensions[snap.alignmentCache]={});
        target.monsterAlignmentCacheMove=String(cached);
        if(selection.lev)target.monsterAlignmentCacheSpecialLevel=levelId(env,selection.lev.dlevel);
    }
    if(env.savedMealHunger!==null)out.savedMealHungerCategory=hungerCategories[env.savedMealHunger];
    if(c.current_fruit)out.currentFruit='fruit:'+c.current_fruit;
    if(c.startingpet_mid){
        out.startingPet='monster:'+c.startingpet_mid;
        out.startingPetSpecies=typeKey(env,'monster',c.startingpet_typ);
    }
    transferTargets(env,G,c,out,activeLevel,globalEntities,false);
    if(c.warntype.species)out.warningTarget.species=typeKey(env,'monster',c.warntype.speciesidx);
    if(c.novel.count)out.novel.passageIndices=Array.from(c.novel.pasg).slice(0,c.novel.count);
    let queue=env.repeatCommandEntries();
    // Peeking materializes the entire queue as native nodes until cmdq_clear.
    if(!queue){
        queue=[];
        for(let p=G.gc.command_queue[1];p;p=p.next)queue.push(p);
    }
    if(queue.length)out.repeatCommand=queue.map(entry=>repeatEntry(env,entry));
    // Base level generation resets these flags. Live module callbacks can reuse them.
    if(env.extensions?.installed?.identities.modules.length)transferTerrain(env,G,dungeon,activeLevel,extensions,false);
    const active=Boolean(iFlags.getloc_travelmode);
    if(history && active!==travelCursorFromHistory(out,history,env,move,presentation))extensions[snap.travelCursor]={active};
    return out;
}

export function writeContext(env, global, entities, presentation, command) {
    const {commandContext:s,history,extensions={}}=global;
    const G=env.globals,c=G.svc.context;
    G.gc.Cmd.extcmd_char=extensions[snap.promptKey]?.byte??env.promptKey();
    transferContextFields(env,G,c,s,true);
    env.savedMealHunger=s.savedMealHungerCategory==null?null:hungerCategories.indexOf(s.savedMealHungerCategory);
    const selection=env.start('monster-selection').environment;
    const historicalCache=extensions[snap.alignmentCache], cache=historicalCache??s, cachedMove=BigInt(cache.monsterAlignmentCacheMove??0);
    selection.oldmoves=historicalCache || cachedMove===G.svm.moves ? cachedMove : 0n;
    selection.lev=0;
    if(selection.oldmoves && cache.monsterAlignmentCacheSpecialLevel){
        let level=G.svs.sp_levchn;
        while(level && levelId(env,level.dlevel)!==cache.monsterAlignmentCacheSpecialLevel)level=level.next;
        if(!level)throw Error('Missing special level for monster alignment cache');
        selection.lev=level;
    }
    transferTargets(env,G,c,s,global.hero.level,entities,true);
    c.move=1;
    c.current_fruit=id(s.currentFruit);
    writeCString(env.memory,c.jingle,s.jingle,'jingle');
    if (c.spbook.delay > 0) invalidState('positive spellbook delay');
    if (!['', 'disrobing', 'disarming'].includes(s.takeoff.verb)) invalidState('takeoff verb');
    writeCString(env.memory,c.takeoff.disrobing,s.takeoff.verb);
    const engr=c.engraving, e=s.engraving;
    const bytes=nativeTextBytes(global,snap.stylusBytes,e.text,engr.text.length) ?? encodeNativeText(e.text);
    if(e.nextCharacterIndex>bytes.length)invalidState('engraving text or cursor');
    writeCString(env.memory,engr.text,bytes,'engraving text or cursor');
    engr.nextc=e.text?engr.text.address+e.nextCharacterIndex:0;
    engr.stylus=e.stylus ? lookup(entities.objects,refId(e.stylus)) : e.text ? env.requireGlobal('hands_obj') : 0;
    env.engravingStylusAllocation=env.memory.live.get(engr.stylus?.address);
    engr.type=engravingTypes.indexOf(e.type);
    if(s.warningTarget.species){
        c.warntype.speciesidx=typeIndex(env,'monster',s.warningTarget.species);
        c.warntype.species=env.speciesAddress(c.warntype.speciesidx);
    }else{c.warntype.species=0;c.warntype.speciesidx=-1;}
    const passages=s.novel.passageIndices??[];
    if(passages.length!==s.novel.passageCount || passages.length>c.novel.pasg.length)
        invalidState('novel passage count');
    c.novel.count=passages.length;
    passages.forEach((value,i)=>writeNumber(c.novel.pasg,i,value,'novel passage index'));
    G.gl.lastinvnr=s.inventoryLetterCursor??51;
    const iFlags=G.iflags;
    const setting=extensions[snap.trapSetting];
    if(setting){
        const trap=G.gt.trapinfo;
        trap.tobj=entities.objects.get(setting.object);
        [trap.tx,trap.ty]=setting.position;
        trap.time_needed=setting.remainingTurns;
        trap.force_bungle=Number(setting.forceBungle);
    }
    transferTerrain(env,G,global.dungeon,global.hero.level,extensions,true);
    iFlags.getloc_travelmode=Number(extensions[snap.travelCursor]?.active??travelCursorFromHistory(s,history,env,global.time.moves,presentation));
    [iFlags.travelcc.x,iFlags.travelcc.y]=s.rememberedTravelTarget??[0,0];
    // #retravel checks travelcc but pathfinds with the hero's target.
    if(!s.travel && s.rememberedTravelTarget){
        const hero=G.u;
        [hero.tx,hero.ty]=s.rememberedTravelTarget;
    }
    env.invoke('cmdq_clear', 1);
    const queue=env.repeatCommandEntries();
    for(const entry of s.repeatCommand??[])queue.push(repeatEntry(env,entry,command));
}

// Native CMDQ order. A lookup converts validated wire entries to the command
// adapter's private queue. Preserve the exact alias even for shared functions.
const repeatKinds=['key','command','direction','user input','integer'];
function repeatEntry(env,entry,lookup) {
    const typ=lookup?repeatKinds.indexOf(entry.kind):entry.typ, kind=repeatKinds[typ];
    switch(kind){
    case 'key':return lookup ? {typ,key:entry.character.charCodeAt(0)<<24>>24}
        : {kind,character:String.fromCharCode(entry.key&255)};
    case 'command':return lookup ? {typ,ec_entry:lookup(entry.command)?.address??invalidState('repeat command')}
        : {kind,command:commandName(env,env.address(entry.ec_entry))};
    case 'direction':return lookup ? {typ,dirx:entry.direction.dx,diry:entry.direction.dy,dirz:entry.direction.dz}
        : {kind,direction:{dx:entry.dirx,dy:entry.diry,dz:entry.dirz}};
    case 'user input':return lookup ? {typ} : {kind};
    case 'integer':return lookup ? {typ,intval:entry.value} : {kind,value:entry.intval};
    default:invalidState('repeat command kind');
    }
}
