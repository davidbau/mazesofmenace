import cmdAbi from './command-abi.json' with { type: 'json' };
import { decodeNativeText, encodeNativeText, enumKey, enums, gameGlobals } from './livesnap-state.js';
import { nativeTextBytes, typeIndex, typeKey } from './livesnap-entities.js';
import { hungerCategories } from './livesnap-hero.js';

export const tutorialAlignmentCache = 'org.nethack.tutorial-alignment-cache';
export const extendedPromptKey='org.nethack.extended-prompt-key';
export const trapSettingExtension = 'org.nethack.trap-setting';
export const travelCursorExtension = 'org.nethack.travel-cursor';

export const engravingCommandBytes = 'org.nethack.engraving-command-bytes';
export const terrainBuilderExtension = 'org.nethack.terrain-placement';

function travelCursorFromHistory(context, history, env, move, presentation) {
    if (context.travel || context.rememberedTravelTarget || context.runMode==='automatic travel') return false;
    const repeat=context.repeatCommand, messages=history.messages??[];
    if (repeat?.[0]?.command==='reqmenu' && repeat[1]?.command==='travel') return false;
    // Esc clears repeat. Hiding both messages leaves the prior line pending.
    const pending=history.pendingMessage, travel=repeat?.[0]?.command==='travel';
    const question='Where do you want to travel to?', answer='You are already here.';
    const hidden=text=>env.resolve('msgtype_type')(env.services.literal(text),0)===2;
    if (travel && hidden(answer) && hidden(question)) {
        // Moving the cursor replaces the top line even if an earlier trip cleared the pending message.
        const G=gameGlobals(env), u=G('u','struct you');
        if (G('iflags','struct instance_flags').autodescribe) {
            if (!presentation) return !!pending;
            const line=presentation.messageWindow.currentMessages?.at(-1)?.trimEnd();
            // getpos.c can append map, screen or compass coordinates to self_lookat.
            const label=(presentation.mapWindow?.coordinateDisplay??'none')==='none' ? line
                : line?.replace(/ (?:<\d+,\d+>|\[\d+,\d+\]|\(here\))$/, '');
            return !line || label.endsWith(' called '+env.memory.readString(G('svp').plname.address));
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
                // A later command can replace travel in the repeat queue. settrack
                // records the destination before the move counter advances.
                const age=Number(BigInt(move)-BigInt(message.move??move));
                if (age<=0 || message===pending) return true;
                const next=messages[i+1]??pending;
                if (next?.move===message.move && /^(Pardon me, |You move right into )/.test(next.text)) return false;
                const {utrack,utcnt,utpnt}=env.state('track'), size=utrack.length-1;
                if (age>utcnt || age===size) return true;
                if (age===utcnt) {
                    const u=gameGlobals(env)('u','struct you');
                    return u.ux===u.ux0 && u.uy===u.uy0;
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

// Room-based towns and quest fillers skip level_init. Revisits may retain other flags.
function terrainDefaults(dungeon,level,G) {
    const special=Object.values(dungeon.specialLevels??{}).find(s=>s.level===level);
    const branch=dungeon.generatedLevels[level].address.dungeon, quest=branch===dungeon.questDungeon;
    let initialized=special ? level!==dungeon.levelAnchors.oracle : !!dungeon.dungeons[branch].fillLevel;
    if(special?.flags?.town || (quest && !special)){
        const flags=G('svl').level.flags;
        initialized=!!(flags.is_maze_lev || flags.is_cavernous_lev);
    }
    return {initialized,icedPools:quest && enumKey('role',G('flags','struct flag').initrole)==='valkyrie'};
}

export function readContext(env, extensions = {}, history, dungeon, globalEntities, presentation) {
    const G=gameGlobals(env);
    const initiator=G('gc').Cmd.extcmd_char&255;
    if(initiator!==env.promptKey())extensions[extendedPromptKey]={byte:initiator};
    const c=G('svc').context, b=G('gb'), text=p=>env.memory.readString(Number(p.address??p));
    const coord=p=>[p.x,p.y], dig=c.digging, meal=c.victual, engr=c.engraving;
    const activeLevel='level:'+env.resolve('ledger_no')(G('u','struct you').uz.address);
    const engravingText = text(engr.text);
    const out={wizardCount:c.no_of_wizards,mysteriousForceCounter:c.mysteryforce,randomizedEscapeIntroducer:c.rndencode,
        warningLevel:c.warnlevel,nextAttributeCheckMove:String(c.next_attrib_check),nextClairvoyanceMove:String(c.seer_turn),
        lastSnickersneeMove:String(c.snickersnee_turn),lastStethoscopeMove:String(c.stethoscope_seq),makeObjectTrapWarningCount:G('gm').mkot_trap_warn_count,
        tipsShown:String(c.tips),jingle:text(c.jingle),heroMovesThisCycle:true,
        digging:{effort:dig.effort,position:coord(dig.pos),lastDigMove:String(dig.lastdigtime)},
        tin:{usedTurns:c.tin.usedtime,requiredTurns:c.tin.reqtime},spellbook:{remainingDelay:c.spbook.delay},
        takeoff:{remainingMask:String(c.takeoff.mask),currentMask:String(c.takeoff.what),remainingDelay:c.takeoff.delay,verb:text(c.takeoff.disrobing)},
        meal:{usedTurns:meal.usedtime,requiredTurns:meal.reqtime,nutritionPerTurnCode:meal.nmod},
        engraving:{text:decodeNativeText(engravingText),type:['none','dust','engraving','burn','mark','blood','headstone'][engr.type],actionCount:engr.actionct,
            position:coord(engr.pos),nextCharacterIndex:engr.nextc?Number(engr.nextc)-engr.text.address:0},
        warningTarget:{},polearm:{},splitObjects:{},tribute:{},novel:{passageCount:c.novel.count},achievementTracking:{},
        lifeLists:{seenUpClose:String(c.lifelist.total_seen_upclose),photographed:String(c.lifelist.total_photographed)},
        lastBoulderPushMessageMove:String(b.bldrpushtime),lastMonsterCombatNoiseMove:String(G('gn').noisetime),
        lastWarningWailMove:String(G('gw').wailmsg),lastShopkeeperFollowMessageMove:String(G('gf').followmsg),
        lastHitPosition:coord(b.bhitpos),inventoryLetterCursor:G('gl').lastinvnr};
    if (out.engraving.text.includes('\uFFFD') && encodeNativeText(out.engraving.text) !== engravingText)
        extensions[engravingCommandBytes] = {bytes:Array.from(engravingText, ch => ch.charCodeAt(0))};
    const copyBools=(result,source,fields)=>{
        for(const [key,field] of Object.entries(fields))if(source[field])result[key]=true;
    };
    copyBools(out,c,{travel:'travel',firstTravelStep:'travel1',forceFight:'forcefight',suppressPickup:'nopick',madeAmulet:'made_amulet',
        monstersMoving:'mon_moving',movementInProgress:'mv',objectBypassesPresent:'bypasses',doorOpenedThisMonsterTurn:'door_opened',resumeWish:'resume_wish'});
    copyBools(out.digging,dig,{down:'down',chewing:'chew',warned:'warned',quiet:'quiet'});
    copyBools(out.takeoff,c.takeoff,{cancelledPuttingOn:'cancelled_don'});
    copyBools(out.meal,meal,{couldChoke:'canchoke',fullWarningGiven:'fullwarn',eating:'eating',resetAtTurnEnd:'doreset'});
    copyBools(out.tribute,c.tribute,{enabled:'enabled',bookStocked:'bookstock',deathNoticed:'Deathnotice'});
    const iFlags=G('iflags','struct instance_flags');
    if(iFlags.travelcc.x)out.rememberedTravelTarget=coord(iFlags.travelcc);
    if(iFlags.defer_decor)out.deferredDecorPending=true;
    if(G('gd').did_nothing_flag)out.unsafeWaitWarningCount=G('gd').did_nothing_flag;
    if(G('ga').already_found_flag)out.unsafeSearchWarningCount=G('ga').already_found_flag;
    const pickMove=env.ctypes.load('long',env.requireGlobal('shk.pick_pick.pickmovetime'));
    if(pickMove)out.lastShopkeeperPickComplaintMove=String(pickMove);
    const selection=env.start('monster-selection').environment;
    const move=G('svm').moves, cached=selection.oldmoves;
    if(cached>0n && (cached>=move || (G('gg').gmst_stored && cached>=G('gg').gmst_moves))){
        const target=cached===move ? out : (extensions[tutorialAlignmentCache]={});
        target.monsterAlignmentCacheMove=String(cached);
        if(selection.lev)target.monsterAlignmentCacheSpecialLevel='level:'+env.resolve('ledger_no')(selection.lev.dlevel.address);
    }
    if(G('go').oldcap)out.lastReportedBurden=enumKey('burden',G('go').oldcap);
    if(env.savedMealHunger!==null)out.savedMealHungerCategory=hungerCategories[env.savedMealHunger];
    if(c.run)out.runMode=enumKey('commandRunMode',c.run);
    if(c.current_fruit)out.currentFruit='fruit:'+c.current_fruit;
    if(c.startingpet_mid)out.startingPet='monster:'+c.startingpet_mid;
    if(c.startingpet_typ>=0)out.startingPetSpecies=typeKey(env,'monster',c.startingpet_typ);
    if(dig.level.dlevel>0)out.digging.level='level:'+env.resolve('ledger_no')(dig.level.address);
    const lock=G('gx').xlock;
    if(lock.box||lock.door||lock.usedtime){
        const method=lock.picktyp<=1?{kind:'forcing',force:lock.picktyp?'blade':'blunt'}:
            {kind:'picking',tool:typeKey(env,'object',lock.picktyp)};
        out.lockAttempt={usedTurns:lock.usedtime,successChance:lock.chance,method};
        if(lock.magic_key)out.lockAttempt.magicKey=true;
        if(lock.door){
            const tiles=G('svl').level.locations,base=tiles[0][0].address;
            const offset=lock.door.address-base,stride=tiles[1][0].address-base;
            out.lockAttempt.door=[Math.floor(offset/stride),offset%stride/env.ctypes.size('struct rm')];
        }
    }
    for(const [key,field,node] of [['tin','object',c.tin.tin],['spellbook','object',c.spbook.book],['meal','object',meal.piece],['lockAttempt','box',lock.box]])
        if(node){
            let root=node;
            while(root.where===2)root=root.v.v_ocontainer;
            const name='object:'+node.o_id;
            const scope=[1,4,6].includes(root.where) && !globalEntities?.objects?.[name]?activeLevel:'';
            out[key][field]={$ref:scope+'#/entities/objects/'+name};
        }
    for(const [key,objectId] of [['meal',meal.o_id],['tin',c.tin.o_id],['spellbook',c.spbook.o_id]]){
        if(!objectId || out[key].object)continue;
        const name='object:'+objectId;
        for(const [scope,level] of env.livesnapLevels??[]){
            if(scope!==activeLevel && level.entities?.objects?.[name]){
                out[key].object={$ref:scope+'#/entities/objects/'+name};
                break;
            }
        }
    }
    if(c.polearm.hitmon){
        const name='monster:'+c.polearm.hitmon.m_id;
        out.polearm.lastTarget={$ref:(globalEntities?.monsters?.[name]?'':activeLevel)+'#/entities/monsters/'+name};
    }
    for(const [key,field] of [['objectTraits','obj'],['polymorphedTraits','polyd']]){
        const traits=enums.migrationTrait.filter(row=>c.warntype[field]&BigInt(row.cValue));
        if(traits.length)out.warningTarget[key]=traits.map(row=>row.key);
    }
    if(c.warntype.species)out.warningTarget.species=typeKey(env,'monster',c.warntype.speciesidx);
    if(c.objsplit.parent_oid)out.splitObjects.parent='object:'+c.objsplit.parent_oid;
    if(c.objsplit.child_oid)out.splitObjects.child='object:'+c.objsplit.child_oid;
    if(c.novel.id)out.novel.object='object:'+c.novel.id;
    if(c.novel.count)out.novel.passageIndices=Array.from(c.novel.pasg).slice(0,c.novel.count);
    if(b.bldrpush_oid)out.lastPushedBoulder='object:'+b.bldrpush_oid;
    if(G('gd').disintegested)out.lastMonsterCorpseDestroyed=true;
    if(G('gf').far_noise)out.lastMonsterCombatNoiseWasFar=true;
    if(c.achieveo.minetn_reached)out.achievementTracking.minetownReached=true;
    for(const [k,id,type] of [['mines','mines_prize_oid','mines_prize_otyp'],['sokoban','soko_prize_oid','soko_prize_otyp'],['castle','castle_prize_old','castle_prize_otyp']]){
        if(c.achieveo[id]){
            out.achievementTracking[k+'Prize']='object:'+c.achieveo[id];
            out.achievementTracking[k+'PrizeType']=env.extensionTypes?.find('object',c.achieveo[type])?.key ?? enumKey('object',c.achieveo[type]);
        }
    }
    const queue=env.repeatCommandEntries()?.slice()??[];
    for(let p=G('gc').command_queue[1];p;p=p.next)queue.push(p);
    if(queue.length)out.repeatCommand=queue.map(p=>{
        switch(p.typ){
            case 0:return {kind:'key',character:String.fromCharCode(p.key&255)};
            case 1:{const at=env.address(p.ec_entry)+cmdAbi.records.ext_func_tab.fields.ef_txt.offset;return {kind:'command',command:text(env.memory.view.getBigUint64(at,true))};}
            case 2:return {kind:'direction',direction:{dx:p.dirx,dy:p.diry,dz:p.dirz}};
            case 3:return {kind:'user input'};
            case 4:return {kind:'integer',value:p.intval};
            default:throw Error('Unknown repeat command entry '+p.typ);
        }
    });
    // Base level generation resets these flags. Live module callbacks can reuse them.
    if(env.extensions?.installed?.identities.modules.length){
        const initialized=Boolean(env.memory.HEAPU8[env.requireGlobal('sp_lev.splev_init_present')]);
        const icedPools=Boolean(env.memory.HEAPU8[env.requireGlobal('sp_lev.icedpools')]);
        const defaults=terrainDefaults(dungeon,activeLevel,G);
        if(initialized!==defaults.initialized || icedPools!==defaults.icedPools)
            extensions[terrainBuilderExtension]={initialized,icedPools};
    }
    const active=Boolean(iFlags.getloc_travelmode);
    if(history && active!==travelCursorFromHistory(out,history,env,move,presentation))extensions[travelCursorExtension]={active};
    return out;
}

export function writeContext(env, global, entities, presentation) {
    const {commandContext:s,history,extensions={}}=global;
    const G=gameGlobals(env),c=G('svc').context,b=G('gb');
    G('gc').Cmd.extcmd_char=extensions[extendedPromptKey]?.byte??env.promptKey();
    const scalars=(node,wire,fields)=>{for(const [key,field] of Object.entries(fields)){
        const value=typeof node[field]==='bigint'?BigInt(wire[key]??0):Number(wire[key]??0);
        node[field]=value;
        if(node[field]!==value)throw Error('Livesnap command context '+key+' outside native range');
    }};
    const id=value=>value?Number(value.split(':').at(-1)):0;
    G('gd').did_nothing_flag=s.unsafeWaitWarningCount??0;
    G('ga').already_found_flag=s.unsafeSearchWarningCount??0;
    if(BigInt(s.lastShopkeeperPickComplaintMove??0)){
        // SHK initializes its statics on first use. A room lookup does no gameplay work.
        const hero=G('u','struct you');
        env.resolve('inside_shop')(hero.ux,hero.uy);
        env.ctypes.store('long',env.requireGlobal('shk.pick_pick.pickmovetime'),BigInt(s.lastShopkeeperPickComplaintMove));
    }
    env.savedMealHunger=s.savedMealHungerCategory==null?null:hungerCategories.indexOf(s.savedMealHungerCategory);
    const selection=env.start('monster-selection').environment;
    const historicalCache=extensions[tutorialAlignmentCache], cache=historicalCache??s, cachedMove=BigInt(cache.monsterAlignmentCacheMove??0);
    selection.oldmoves=historicalCache || cachedMove===G('svm').moves ? cachedMove : 0n;
    selection.lev=0;
    if(selection.oldmoves && cache.monsterAlignmentCacheSpecialLevel){
        const ledger=id(cache.monsterAlignmentCacheSpecialLevel);
        let level=G('svs').sp_levchn;
        while(level && env.resolve('ledger_no')(level.dlevel.address)!==ledger)level=level.next;
        if(!level)throw Error('Missing special level for monster alignment cache');
        selection.lev=level;
    }
    const resolve=(group,ref)=>{
        if(!ref)return 0;
        const key=ref.$ref.split('/').at(-1),node=entities?.[group]?.get(key);
        if(!node)throw Error('Missing '+key+' while installing command context');
        return node;
    };
    function liveObject(ref){
        const obj=resolve('objects',ref);
        if(obj.where===9)throw Error('Deleted object in Livesnap command context');
        return obj;
    }
    function restoreOccupation(node,field,ref){
        const scope=ref?.$ref.split('#')[0];
        node[field]=scope && scope!==global.hero.level && scope!=='global'?0:liveObject(ref);
        node.o_id=id(ref?.$ref);
    }
    const lock=G('gx').xlock,attempt=s.lockAttempt;
    const legacy=attempt&&!attempt.box&&!attempt.door?attempt.target:null;
    const box=attempt?.box??(legacy?.kind==='box'?legacy.object:null);
    const door=attempt?.door??(legacy?.kind==='door'?legacy.position:null);
    if (attempt && !box && !door && !attempt.usedTurns) throw Error('Invalid Livesnap empty lock attempt');
    if (door && (door[0]<1 || door[0]>=80 || door[1]<0 || door[1]>=21)) throw Error('Invalid Livesnap lock door position');
    lock.box=liveObject(box);
    lock.door=door?G('svl').level.locations[door[0]][door[1]]:0;
    lock.usedtime=attempt?.usedTurns??0;
    scalars(lock,attempt??{},{successChance:'chance'});
    lock.magic_key=Number(!!attempt?.magicKey);
    lock.picktyp=attempt?.method.kind==='picking'?typeIndex(env,'object',attempt.method.tool):
        Number(attempt?.method.force==='blade');
    scalars(c,s,{wizardCount:'no_of_wizards',mysteriousForceCounter:'mysteryforce',randomizedEscapeIntroducer:'rndencode',
        warningLevel:'warnlevel',nextAttributeCheckMove:'next_attrib_check',nextClairvoyanceMove:'seer_turn',
        lastSnickersneeMove:'snickersnee_turn',lastStethoscopeMove:'stethoscope_seq',tipsShown:'tips',travel:'travel',firstTravelStep:'travel1',
        forceFight:'forcefight',suppressPickup:'nopick',madeAmulet:'made_amulet',monstersMoving:'mon_moving',movementInProgress:'mv',
        objectBypassesPresent:'bypasses',doorOpenedThisMonsterTurn:'door_opened',resumeWish:'resume_wish'});
    c.move=1;c.run=enums.commandRunMode.find(a=>a.key===(s.runMode??'none')).cValue;
    c.current_fruit=id(s.currentFruit);c.startingpet_mid=id(s.startingPet);
    c.startingpet_typ=s.startingPetSpecies?typeIndex(env,'monster',s.startingPetSpecies):-1;
    if(s.jingle.includes('\0'))throw Error('Invalid Livesnap jingle');
    env.memory.writeString(c.jingle.address,s.jingle);
    const dig=c.digging;
    scalars(dig,s.digging,{effort:'effort',lastDigMove:'lastdigtime',down:'down',chewing:'chew',warned:'warned',quiet:'quiet'});
    scalars(dig.pos,s.digging.position,['x','y']);
    if(s.digging.level)env.resolve('get_level')(dig.level.address,id(s.digging.level));
    else{dig.level.dnum=0;dig.level.dlevel=0;}
    scalars(c.tin,s.tin,{usedTurns:'usedtime',requiredTurns:'reqtime'});
    restoreOccupation(c.tin,'tin',s.tin.object);
    scalars(c.spbook,s.spellbook,{remainingDelay:'delay'});
    if (c.spbook.delay > 0) throw Error('Invalid Livesnap positive spellbook delay');
    restoreOccupation(c.spbook,'book',s.spellbook.object);
    scalars(c.takeoff,s.takeoff,{remainingMask:'mask',currentMask:'what',remainingDelay:'delay',cancelledPuttingOn:'cancelled_don'});
    if (!['', 'disrobing', 'disarming'].includes(s.takeoff.verb)) throw Error('Invalid Livesnap takeoff verb');
    env.memory.writeString(c.takeoff.disrobing.address,s.takeoff.verb);
    scalars(c.victual,s.meal,{usedTurns:'usedtime',requiredTurns:'reqtime',nutritionPerTurnCode:'nmod',couldChoke:'canchoke',
        fullWarningGiven:'fullwarn',eating:'eating',resetAtTurnEnd:'doreset'});
    restoreOccupation(c.victual,'piece',s.meal.object);
    const engr=c.engraving, e=s.engraving;
    const bytes=nativeTextBytes(global,engravingCommandBytes,'engraving command bytes',e.text,engr.text.length) ?? encodeNativeText(e.text);
    if(bytes.length>=engr.text.length)throw Error('Livesnap engraving text exceeds its native field');
    if(bytes.includes('\0') || e.nextCharacterIndex>bytes.length)throw Error('Invalid Livesnap engraving text or cursor');
    env.memory.writeString(engr.text.address,bytes);engr.nextc=e.text?engr.text.address+e.nextCharacterIndex:0;
    engr.stylus=e.text && !e.stylus ? env.requireGlobal('hands_obj') : resolve('objects',e.stylus);
    env.engravingStylusAllocation=env.memory.live.get(engr.stylus?.address);
    engr.type=['none','dust','engraving','burn','mark','blood','headstone'].indexOf(e.type);
    scalars(engr,e,{actionCount:'actionct'});scalars(engr.pos,e.position,['x','y']);
    for(const [key,field] of [['objectTraits','obj'],['polymorphedTraits','polyd']]){
        c.warntype[field]=(s.warningTarget[key]??[]).reduce((mask,k)=>mask|BigInt(enums.migrationTrait.find(t=>t.key===k).cValue),0n);
    }
    if(s.warningTarget.species){
        c.warntype.speciesidx=typeIndex(env,'monster',s.warningTarget.species);
        c.warntype.species=env.requireGlobal('mons')+c.warntype.speciesidx*env.ctypes.size('struct permonst');
    }else{c.warntype.species=0;c.warntype.speciesidx=-1;}
    c.polearm.hitmon=resolve('monsters',s.polearm.lastTarget);
    c.objsplit.parent_oid=id(s.splitObjects.parent);c.objsplit.child_oid=id(s.splitObjects.child);
    scalars(c.tribute,s.tribute,{enabled:'enabled',bookStocked:'bookstock',deathNoticed:'Deathnotice'});
    const passages=s.novel.passageIndices??[];
    if(passages.length!==s.novel.passageCount || passages.length>c.novel.pasg.length)
        throw Error('Invalid Livesnap novel passage count');
    c.novel.id=id(s.novel.object);c.novel.count=passages.length;
    passages.forEach((value,i)=>{
        c.novel.pasg[i]=value;
        if(c.novel.pasg[i]!==value)throw Error('Livesnap novel passage index outside native range');
    });
    c.achieveo.minetn_reached=Number(!!s.achievementTracking.minetownReached);
    for(const [key,field,type] of [['mines','mines_prize_oid','mines_prize_otyp'],['sokoban','soko_prize_oid','soko_prize_otyp'],
            ['castle','castle_prize_old','castle_prize_otyp']]){
        c.achieveo[field]=id(s.achievementTracking[key+'Prize']);
        const prizeType = s.achievementTracking[key+'PrizeType'];
        if (!c.achieveo[field] && prizeType != null) throw TypeError('Livesnap '+key+' prize type without an object identity');
        c.achieveo[type]=c.achieveo[field] ? typeIndex(env,'object',prizeType) : 0;
    }
    scalars(c.lifelist,s.lifeLists,{seenUpClose:'total_seen_upclose',photographed:'total_photographed'});
    scalars(G('gm'),s,{makeObjectTrapWarningCount:'mkot_trap_warn_count'});
    b.bldrpush_oid=id(s.lastPushedBoulder);b.bldrpushtime=BigInt(s.lastBoulderPushMessageMove);
    G('gn').noisetime=BigInt(s.lastMonsterCombatNoiseMove);G('gf').far_noise=Number(!!s.lastMonsterCombatNoiseWasFar);
    G('gw').wailmsg=BigInt(s.lastWarningWailMove);G('gf').followmsg=BigInt(s.lastShopkeeperFollowMessageMove);
    G('gd').disintegested=Number(!!s.lastMonsterCorpseDestroyed);
    scalars(b.bhitpos,s.lastHitPosition??[0,0],['x','y']);G('gl').lastinvnr=s.inventoryLetterCursor??51;
    const iFlags=G('iflags','struct instance_flags');
    const setting=extensions[trapSettingExtension];
    if(setting){
        const trap=G('gt').trapinfo;
        trap.tobj=entities.objects.get(setting.object);
        [trap.tx,trap.ty]=setting.position;
        trap.time_needed=setting.remainingTurns;
        trap.force_bungle=Number(setting.forceBungle);
    }
    const terrain=extensions[terrainBuilderExtension]??terrainDefaults(global.dungeon,global.hero.level,G);
    env.memory.HEAPU8[env.requireGlobal('sp_lev.splev_init_present')]=Number(terrain.initialized);
    env.memory.HEAPU8[env.requireGlobal('sp_lev.icedpools')]=Number(terrain.icedPools);
    iFlags.getloc_travelmode=Number(extensions[travelCursorExtension]?.active??travelCursorFromHistory(s,history,env,global.time.moves,presentation));
    [iFlags.travelcc.x,iFlags.travelcc.y]=s.rememberedTravelTarget??[0,0];
    // #retravel checks travelcc but pathfinds with the hero's target.
    if(!s.travel && s.rememberedTravelTarget){
        const hero=G('u','struct you');
        [hero.tx,hero.ty]=s.rememberedTravelTarget;
    }
    iFlags.defer_decor=Number(!!s.deferredDecorPending);
    G('go').oldcap=enums.burden.find(row=>row.key===(s.lastReportedBurden??'unencumbered')).cIndex;
    const call=(name,...args)=>env.resolve(name)(...args);
    call('cmdq_clear',1);
    for(const entry of s.repeatCommand??[]){
        switch(entry.kind){
        case 'key':call('cmdq_add_key',1,entry.character.charCodeAt(0));break;
        case 'direction':call('cmdq_add_dir',1,entry.direction.dx,entry.direction.dy,entry.direction.dz);break;
        case 'user input':call('cmdq_add_userinput',1);break;
        case 'integer':call('cmdq_add_int',1,entry.value);break;
        case 'command':{
            const {fields,size}=cmdAbi.records.ext_func_tab;
            let addr=env.requireGlobal('extcmdlist');
            for(;;addr+=size){
                const p=env.memory.view.getBigUint64(addr+fields.ef_txt.offset,true);
                if(!p)throw Error('Unknown repeat command '+entry.command);
                if(env.memory.readString(Number(p))===entry.command)break;
            }
            // "name" and "call" share a function, but cmd_before receives the entry's name.
            env.repeatCommandEntries().push({typ:1,ec_entry:addr});break;
        }
        default:throw Error('Unknown repeat-command kind '+entry.kind);
        }
    }
}
