import { commandName, commandLookup } from './livesnap-options.js';
import { refId, entityLink, lookup, writeCString, snap, onMap, transferLevel, engravingTypes, scalars, coord, writeNumber, invalidState, portableText, encodeNativeText, enumKey, enumMask, maskKeys } from './livesnap-state.js';
import { nativeTextBytes, typeIndex, typeKey } from './livesnap-entities.js';
import { hungerCategories } from './livesnap-hero.js';

function travelCursorFromHistory(context, history, env, move, presentation) {
    if (context.travel || context.rememberedTravelTarget || context.runMode==='automatic travel') return false;
    const repeat=context.repeatCommand, messages=history.messages??[];
    if (repeat?.[0]?.command==='reqmenu' && repeat[1]?.command==='travel') return false;
    // Esc clears repeat. Hiding both messages leaves the prior line pending.
    const pending=history.pendingMessage, travel=repeat?.[0]?.command==='travel';
    const question='Where do you want to travel to?', answer='You are already here.';
    const hidden=text=>env.invoke('msgtype_type', env.services.literal(text),0)===2;
    const autoDescribe=travel && env.globals.iflags.autodescribe;
    if (travel && hidden(answer) && hidden(question)) {
        // Moving the cursor replaces the top line even if an earlier trip cleared the pending message.
        const G=env.globals, u=G.u;
        if (autoDescribe) {
            if (!presentation) return !!pending;
            const line=presentation.messageWindow.currentMessages?.at(-1)?.trimEnd();
            // getpos.c can append map, screen or compass coordinates to self_lookat.
            const label=(presentation.mapWindow?.coordinateDisplay??'none')==='none' ? line
                : line?.replace(/ (?:<\d+,\d+>|\[\d+,\d+\]|\(here\))$/, '');
            return !line || label.endsWith(' called '+env.memory.readString(G.svp.plname.address));
        }
        if (pending && (pending.move===String(move) || (u.ux===u.ux0 && u.uy===u.uy0))) return true;
    }
    let confirmation;
    for (let i=messages.length; i>=0; --i) {
        const message=i===messages.length ? pending : messages[i];
        // Choosing the current square costs no turn. Older lines predate a completed trip.
        if (travel && message?.move!=null && message.move!==String(move)) break;
        if (message?.text.startsWith(question)) {
            if (!confirmation && repeat?.length && hidden(answer)) {
                // Ctrl-A restores the travel command even on Escape, which clears the prompt.
                if (autoDescribe && presentation && !presentation.messageWindow.currentMessages?.length) return false;
                // A later command can replace travel in the repeat queue. settrack
                // records the destination before the move counter advances.
                const age=Number(BigInt(move)-BigInt(message.move??move));
                if (age<=0 || message===pending) return true;
                const next=messages[i+1]??pending;
                if (next?.move===message.move && /^(Pardon me, |You move right into )/.test(next.text)) return false;
                const {utrack,utcnt,utpnt}=env.state('track'), size=utrack.length-1;
                if (age>utcnt || age===size) return true;
                if (age===utcnt) {
                    // A blocked final step resets the previous position but retains
                    // a direction. Picking the starting square sets no direction.
                    const u=env.globals.u;
                    return !u.dx && !u.dy && u.ux===u.ux0 && u.uy===u.uy0;
                }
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
    const memory=env.memory.HEAPU8, init=env.requireGlobal('sp_lev.splev_init_present'), ice=env.requireGlobal('sp_lev.icedpools');
    const {levelAnchors,generatedLevels,mainDungeon}=dungeon;
    const specials=Object.values(dungeon.specialLevels??{});
    const inherited=(key,maze)=>key==='level:1' || key===levelAnchors.rogueLevel ||
        (maze && generatedLevels[key].address.dungeon===mainDungeon && !specials.some(s=>s.level===key));
    let flags=G.svl.level.flags, maze=flags.is_maze_lev, cavern=flags.is_cavernous_lev;
    if(inherited(level,maze)){
        // Same-turn travel can tie departure times. Use the newest entity
        // as a hint, retaining an explicit override whenever this is wrong.
        const current=level; let latest=-1n, newest=-1;
        for(const part of env.livesnapLevels?.values()??[]){
            if(part.levelId===current || inherited(part.levelId,part.flags.maze))continue;
            const move=BigInt(part.lastActiveMove);
            if(move<latest)continue;
            let last=0;
            for(const group of [part.entities.objects,part.entities.monsters])
                for(const key in group)last=Math.max(last,id(key));
            if(move===latest && (last<newest || (last===newest && part.levelId>=level)))continue;
            latest=move; newest=last; level=part.levelId;
            maze=part.flags.maze; cavern=part.flags.cavernous;
        }
    }
    const special=specials.find(s=>s.level===level);
    const branch=generatedLevels[level].address.dungeon, quest=branch===dungeon.questDungeon;
    const initialized=special?.flags?.town || (quest && !special) ? !!(maze || cavern)
        : special ? level!==levelAnchors.oracle : !!dungeon.dungeons[branch].fillLevel;
    const icedPools=quest && enumKey('role',G.flags.initrole)==='valkyrie';
    if(writing){
        const state=extensions[snap.terrain]??{initialized,icedPools};
        memory[init]=+state.initialized;
        memory[ice]=+state.icedPools;
    }else if(!!memory[init]!==initialized || !!memory[ice]!==icedPools)
        extensions[snap.terrain]={initialized:!!memory[init],icedPools:!!memory[ice]};
}

const id=value=>value?Number(value.split(':').at(-1)):0;
const contextGlobals={
    gb:'lastBoulderPushMessageMove:$bldrpushtime',
    gn:'lastMonsterCombatNoiseMove:$noisetime',
    gw:'lastWarningWailMove:$wailmsg',
    gf:'lastShopkeeperFollowMessageMove:$followmsg lastMonsterCombatNoiseWasFar:?far_noise',
    gd:'lastMonsterCorpseDestroyed:?disintegested',
    iflags:'deferredDecorPending:?defer_decor'
};
function transferContextFields(env,G,c,s,writing) {
    for(const [global,fields] of Object.entries(contextGlobals)) scalars(G[global],s,fields,writing);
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
    scalars(c,s,'wizardCount:no_of_wizards mysteriousForceCounter:mysteryforce randomizedEscapeIntroducer:rndencode warningLevel:warnlevel '
        + 'nextAttributeCheckMove:$next_attrib_check nextClairvoyanceMove:$seer_turn lastSnickersneeMove:$snickersnee_turn lastStethoscopeMove:$stethoscope_seq tipsShown:$tips '
        + 'travel:?travel firstTravelStep:?travel1 forceFight:?forcefight suppressPickup:?nopick madeAmulet:?made_amulet monstersMoving:?mon_moving '
        + 'movementInProgress:?mv objectBypassesPresent:?bypasses doorOpenedThisMonsterTurn:?door_opened resumeWish:?resume_wish',writing);
    scalars(G.gm,s,'makeObjectTrapWarningCount:mkot_trap_warn_count',writing);
    scalars(c.digging,s.digging,'effort lastDigMove:$lastdigtime down:?down chewing:?chew warned:?warned quiet:?quiet',writing);
    const turns='usedTurns:usedtime requiredTurns:reqtime';
    scalars(c.tin,s.tin,turns,writing);
    scalars(c.victual,s.meal,turns+' nutritionPerTurnCode:nmod couldChoke:?canchoke fullWarningGiven:?fullwarn eating:?eating resetAtTurnEnd:?doreset',writing);
    scalars(c.spbook,s.spellbook,'remainingDelay:delay',writing);
    scalars(c.takeoff,s.takeoff,'remainingMask:$mask currentMask:$what remainingDelay:delay cancelledPuttingOn:?cancelled_don',writing);
    scalars(c.engraving,s.engraving,'actionCount:actionct',writing);
    scalars(c.tribute,s.tribute,'enabled:?enabled bookStocked:?bookstock deathNoticed:?Deathnotice',writing);
    scalars(c.lifelist,s.lifeLists,'seenUpClose:$total_seen_upclose photographed:$total_photographed',writing);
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
    scalars(lock,attempt??{},'usedTurns:usedtime successChance:chance magicKey:?magic_key',writing);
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
                : env.livesnapLevels?.values().find(l=>l.levelId!==level && l.entities?.[group]?.[name])?.levelId;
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
    const activeLevel='level:'+env.invoke('ledger_no', G.u.uz.address);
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
    const pickMove=env.ctypes.load('long',env.requireGlobal('shk.pick_pick.pickmovetime'));
    if(pickMove)out.lastShopkeeperPickComplaintMove=String(pickMove);
    const selection=env.start('monster-selection').environment;
    const move=G.svm.moves, cached=selection.oldmoves;
    if(cached>0n && (cached>=move || (G.gg.gmst_stored && cached>=G.gg.gmst_moves))){
        const target=cached===move ? out : (extensions[snap.alignmentCache]={});
        target.monsterAlignmentCacheMove=String(cached);
        if(selection.lev)target.monsterAlignmentCacheSpecialLevel='level:'+env.invoke('ledger_no', selection.lev.dlevel.address);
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

export function writeContext(env, global, entities, presentation) {
    const {commandContext:s,history,extensions={}}=global;
    const G=env.globals,c=G.svc.context;
    G.gc.Cmd.extcmd_char=extensions[snap.promptKey]?.byte??env.promptKey();
    transferContextFields(env,G,c,s,true);
    if(BigInt(s.lastShopkeeperPickComplaintMove??0)){
        // SHK initializes its statics on first use. A room lookup does no gameplay work.
        const hero=G.u;
        env.invoke('inside_shop', hero.ux,hero.uy);
        env.ctypes.store('long',env.requireGlobal('shk.pick_pick.pickmovetime'),BigInt(s.lastShopkeeperPickComplaintMove));
    }
    env.savedMealHunger=s.savedMealHungerCategory==null?null:hungerCategories.indexOf(s.savedMealHungerCategory);
    const selection=env.start('monster-selection').environment;
    const historicalCache=extensions[snap.alignmentCache], cache=historicalCache??s, cachedMove=BigInt(cache.monsterAlignmentCacheMove??0);
    selection.oldmoves=historicalCache || cachedMove===G.svm.moves ? cachedMove : 0n;
    selection.lev=0;
    if(selection.oldmoves && cache.monsterAlignmentCacheSpecialLevel){
        let level=G.svs.sp_levchn;
        while(level && 'level:'+env.invoke('ledger_no', level.dlevel.address)!==cache.monsterAlignmentCacheSpecialLevel)level=level.next;
        if(!level)throw Error('Missing special level for monster alignment cache');
        selection.lev=level;
    }
    transferTargets(env,G,c,s,global.hero.level,entities,true);
    c.move=1;
    c.current_fruit=id(s.currentFruit);c.startingpet_mid=id(s.startingPet);
    c.startingpet_typ=s.startingPetSpecies?typeIndex(env,'monster',s.startingPetSpecies):-1;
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
        c.warntype.species=env.requireGlobal('mons')+c.warntype.speciesidx*env.ctypes.size('struct permonst');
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
    const queue=env.repeatCommandEntries(), command=commandLookup(env);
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
    case 'command':return lookup ? {typ,ec_entry:lookup(entry.command)?.at??invalidState('repeat command')}
        : {kind,command:commandName(env,env.address(entry.ec_entry))};
    case 'direction':return lookup ? {typ,dirx:entry.direction.dx,diry:entry.direction.dy,dirz:entry.direction.dz}
        : {kind,direction:{dx:entry.dirx,dy:entry.diry,dz:entry.dirz}};
    case 'user input':return lookup ? {typ} : {kind};
    case 'integer':return lookup ? {typ,intval:entry.value} : {kind,value:entry.intval};
    default:invalidState('repeat command kind');
    }
}
