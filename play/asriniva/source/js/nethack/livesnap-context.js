import { commandName } from './livesnap-options.js';
import { record, coord, store } from './livesnap-codec.js';
import {
    refId, entityLink, lookup, writeCString, levelId, transferLevel, engravingTypes, invalidState,
    decodeNativeText, encodeNativeText, enumKey, enumMask, maskKeys
} from './livesnap-state.js';
import { typeIndex, typeKey } from './livesnap-entities.js';
import { hungerCategories } from './livesnap-hero.js';
import { snap } from './livesnap-extensions.js';

const commandRecords = [
    ['digging', 'digging', {numbers: {effort:'effort'},
        int64: {lastDigMove:'lastdigtime'},
        flags: {down:'down', chewing:'chew', warned:'warned', quiet:'quiet'}}],
    ['tin', 'tin', {numbers: {usedTurns:'usedtime', requiredTurns:'reqtime'}}],
    ['meal', 'victual', {numbers: {usedTurns:'usedtime', requiredTurns:'reqtime', nutritionPerTurnCode:'nmod'},
        flags: {couldChoke:'canchoke', fullWarningGiven:'fullwarn', eating:'eating', resetAtTurnEnd:'doreset'}}],
    ['spellbook', 'spbook', {numbers: {remainingDelay:'delay'}}],
    ['takeoff', 'takeoff', {numbers: {remainingDelay:'delay'},
        int64: {remainingMask:'mask', currentMask:'what'},
        flags: {cancelledPuttingOn:'cancelled_don'}}],
    ['engraving', 'engraving', {numbers: {actionCount:'actionct'}}],
    ['tribute', 'tribute', {flags: {enabled:'enabled', bookStocked:'bookstock', deathNoticed:'Deathnotice'}}],
    ['lifeLists', 'lifelist', {int64: {seenUpClose:'total_seen_upclose', photographed:'total_photographed'}}]
];

const travelQuestion='Where do you want to travel to?', travelAnswer='You are already here.';
// Whether the saved fields hold any trace of a travel command.
export function recallsTravel({repeatCommand}, {messages=[], pendingMessage}) {
    return repeatCommand?.[0]?.command==='travel' || [...messages, pendingMessage].some(message =>
        message?.text.startsWith(travelQuestion) || message?.text===travelAnswer);
}

// An earlier travel prompt can leave later prompts marking unreachable squares.
// No standard field records that, so infer it for saves that lack our extension.
function travelCursorFromHistory(context, history, env, move, presentation) {
    if (context.travel || context.rememberedTravelTarget || context.runMode==='automatic travel') return false;
    const repeat=context.repeatCommand, messages=history.messages??[];
    if (repeat?.[0]?.command==='reqmenu' && repeat[1]?.command==='travel') return false;
    // Esc clears repeat. Hiding both messages leaves the prior line pending.
    const pending=history.pendingMessage, travel=repeat?.[0]?.command==='travel';
    const hidden=text=>env.invoke('msgtype_type', env.services.literal(text),0)===2;
    const globals=env.globals, u=globals.u;
    const line=presentation?.messageWindow.currentMessages?.at(-1)?.trimEnd();
    const sameSquare=()=>u.ux===u.ux0 && u.uy===u.uy0;
    // A blocked step can reset the previous position but retains a direction.
    const stationary=()=>!u.dx && !u.dy && sameSquare();
    if (travel && hidden(travelAnswer) && hidden(travelQuestion)) {
        // Moving the cursor replaces the top line even if an earlier trip cleared the pending message.
        if (globals.iflags.autodescribe) {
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
            const name=' called '+env.memory.readString(globals.svp.plname.address);
            const label=line.replace(/ (?:<\d+,\d+>|\[\d+,\d+\])$/, '');
            return label.endsWith(name) || label.includes(name+', ');
        }
        if (pending && (pending.move===String(move) || sameSquare())) return true;
    }
    // Ctrl-A restores the travel command on Escape. The prompt clears even
    // when a hidden question leaves the previous confirmation in history.
    if (travel && presentation && !line && (globals.iflags.autodescribe || !hidden(travelAnswer))) return false;
    let confirmation;
    for (let i=messages.length; i>=0; --i) {
        const message=i===messages.length ? pending : messages[i];
        // Choosing the current square costs no turn. Older lines predate a completed trip.
        if (travel && message?.move!=null && message.move!==String(move)) break;
        if (message?.text.startsWith(travelQuestion)) {
            if (!confirmation && repeat?.length && hidden(travelAnswer)) {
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
        if (message?.text===travelAnswer) {
            // MSGTYPE can suppress the question without suppressing its answer.
            if ((message===pending && travel) || (repeat?.length && hidden(travelQuestion))) return true;
            confirmation=message;
        }
    }
    return false;
}

// Native mazes and Rogue bypass des.level_init. Returning to the
// starting floor also leaves the last builder's flags in effect.
function writeTerrain(env,globals,dungeon,level) {
    const {rogueLevel,oracle,sokobanEnd}=dungeon.levelAnchors;
    const branchOf=key=>dungeon.generatedLevels[key].address.dungeon;
    const specials=Object.values(dungeon.specialLevels??{});
    const at=key=>specials.find(special=>special.level===key);
    const inherited=(key,maze)=>key==='level:1' || key===rogueLevel ||
        (maze && branchOf(key)===dungeon.mainDungeon && !at(key));
    let {is_maze_lev:maze,is_cavernous_lev:cavern}=globals.svl.level.flags;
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
    const icedPools=quest && enumKey('role',globals.flags.initrole)==='valkyrie';
    const memory=env.memory.HEAPU8, init=env.requireGlobal('sp_lev.splev_init_present'), ice=env.requireGlobal('sp_lev.icedpools');
    memory[init]=+initialized;
    memory[ice]=+icedPools;
}

const id=value=>value?Number(value.split(':').at(-1)):0;
const {main:contextFields, ...contextGlobals} = {
    main: {numbers: {wizardCount:'no_of_wizards', mysteriousForceCounter:'mysteryforce',
            randomizedEscapeIntroducer:'rndencode', warningLevel:'warnlevel'},
        int64: {nextAttributeCheckMove:'next_attrib_check', nextClairvoyanceMove:'seer_turn',
            lastSnickersneeMove:'snickersnee_turn', lastStethoscopeMove:'stethoscope_seq', tipsShown:'tips'},
        flags: {travel:'travel', firstTravelStep:'travel1', forceFight:'forcefight', suppressPickup:'nopick',
            madeAmulet:'made_amulet', monstersMoving:'mon_moving', movementInProgress:'mv',
            objectBypassesPresent:'bypasses', doorOpenedThisMonsterTurn:'door_opened',
            resumeWish:'resume_wish'}},
    gm: {numbers: {makeObjectTrapWarningCount:'mkot_trap_warn_count'}},
    gb: {int64: {lastBoulderPushMessageMove:'bldrpushtime'}},
    gn: {int64: {lastMonsterCombatNoiseMove:'noisetime'}},
    gf: {int64: {lastShopkeeperFollowMessageMove:'followmsg'},
        flags: {lastMonsterCombatNoiseWasFar:'far_noise'}},
    gw: {int64: {lastWarningWailMove:'wailmsg'}},
    iflags: {flags: {deferredDecorPending:'defer_decor'}},
    gd: {flags: {lastMonsterCorpseDestroyed:'disintegested'}}
};
function transferContextFields(env,globals,context,wire,importing) {
    for(const [global,fields] of Object.entries(contextGlobals)) record(globals[global],wire,fields,importing);
    const at=env.requireGlobal('shk.pick_pick.pickmovetime');
    const pickMove=importing ? BigInt(wire.lastShopkeeperPickComplaintMove??0) : env.ctypes.load('long',at);
    if(pickMove){
        if(importing){
            // SHK initializes its statics on first use. A room lookup does no gameplay work.
            env.invoke('inside_shop',globals.u.ux,globals.u.uy);
            env.ctypes.store('long',at,pickMove);
        }else wire.lastShopkeeperPickComplaintMove=String(pickMove);
    }
    const gb=globals.gb;
    transferLevel(env,context.digging.level,wire.digging,'level',importing);
    coord(importing,context.digging.pos,wire.digging,'position');
    coord(importing,context.engraving.pos,wire.engraving,'position');
    if(importing && !wire.lastHitPosition)gb.bhitpos.x=gb.bhitpos.y=0;
    else coord(importing,gb.bhitpos,wire,'lastHitPosition');
    for(const [node,field,row,key] of [
        [context.objsplit,'parent_oid',wire.splitObjects,'parent'],
        [context.objsplit,'child_oid',wire.splitObjects,'child'],
        [context.novel,'id',wire.novel,'object'],
        [gb,'bldrpush_oid',wire,'lastPushedBoulder']]){
        if(importing)store(node,field,id(row[key]));
        else if(node[field])row[key]='object:'+node[field];
    }
    record(context,wire,{choices: {runMode:['run', 'commandRunMode']}},importing,true);
    record(globals.go,wire,{choices: {lastReportedBurden:['oldcap', 'burden']}},importing,true);
    record(globals.gd,wire,{numbers: {unsafeWaitWarningCount:'did_nothing_flag'}},importing,true);
    record(globals.ga,wire,{numbers: {unsafeSearchWarningCount:'already_found_flag'}},importing,true);
    const achieve=context.achieveo, tracking=wire.achievementTracking;
    record(achieve,tracking,{flags: {minetownReached:'minetn_reached'}},importing);
    for(const [key,field,type] of [['mines','mines_prize_oid','mines_prize_otyp'],['sokoban','soko_prize_oid','soko_prize_otyp'],
            ['castle','castle_prize_old','castle_prize_otyp']]){
        const prize=key+'Prize',kind=prize+'Type';
        if(importing){
            achieve[field]=id(tracking[prize]);
            achieve[type]=achieve[field]?typeIndex(env,'object',tracking[kind]):0;
        }else if(achieve[field]){
            tracking[prize]='object:'+achieve[field];
            tracking[kind]=typeKey(env,'object',achieve[type]);
        }
    }
    for(const [key,field] of [['objectTraits','obj'],['polymorphedTraits','polyd']]){
        if(importing)context.warntype[field]=BigInt(enumMask('migrationTrait',wire.warningTarget[key]));
        else {
            const traits=maskKeys('migrationTrait',Number(BigInt.asUintN(32,context.warntype[field])));
            if(traits.length)wire.warningTarget[key]=traits;
        }
    }
    record(context,wire,contextFields,importing);
    for(const [key,field,mapping] of commandRecords) record(context[field],wire[key],mapping,importing);
}

// A command can retain an ID while its target is on another level.
// A lock always points at a live box or current map cell when set.
function transferTargets(env,globals,context,wire,level,entities,importing) {
    const lock=globals.gx.xlock;
    if(!importing && (lock.box || lock.door || lock.usedtime)){
        wire.lockAttempt={method:lock.picktyp<=1
            ? {kind:'forcing',force:lock.picktyp?'blade':'blunt'}
            : {kind:'picking',tool:typeKey(env,'object',lock.picktyp)}};
        if(lock.door){
            const tiles=globals.svl.level.locations, base=tiles[0][0].address;
            const offset=lock.door.address-base, stride=tiles[1][0].address-base;
            wire.lockAttempt.door=[Math.floor(offset/stride),offset%stride/env.ctypes.size('struct rm')];
        }
    }
    const attempt=wire.lockAttempt, legacy=attempt?.target;
    if(importing){
        const door=attempt?.door??legacy?.position;
        lock.door=door?globals.svl.level.locations[door[0]][door[1]]:0;
        lock.picktyp=attempt?.method.kind==='picking'?typeIndex(env,'object',attempt.method.tool):
            Number(attempt?.method.force==='blade');
    }
    record(lock,attempt??{},{numbers: {usedTurns:'usedtime', successChance:'chance'},
        flags: {magicKey:'magic_key'}},importing);
    for(const [owner,field,row,key='object',kind='object'] of [
        [context.tin,'tin',wire.tin],[context.spbook,'book',wire.spellbook],[context.victual,'piece',wire.meal],
        [lock,'box',attempt,'box'],[context.polearm,'hitmon',wire.polearm,'lastTarget','monster']]){
        const group=kind+'s', monster=kind==='monster', identity=monster?'m_id':'o_id';
        if(importing){
            const ref=owner===lock ? attempt?.box??legacy?.object : row[key];
            const scope=ref?.$ref.split('#')[0];
            const remote=owner!==lock && scope && scope!==level && scope!=='global';
            const target=ref && !remote ? lookup(entities[group],refId(ref)) : 0;
            owner[field]=target;
            if(owner!==lock)owner[identity]=monster && target?0:id(ref?.$ref);
        }else{
            const node=owner[field], number=node?.[identity]??(owner!==lock && owner[identity]);
            if(!number)continue;
            const name=kind+':'+number;
            const scope=node ? (entities?.[group]?.[name]?'':level)
                : env.livesnapLevels?.values().find(({level:other})=>other.levelId!==level && other.entities?.[group]?.[name])?.level.levelId;
            if(scope!=null)row[key]=entityLink(group,name,scope);
        }
    }
}

// align_shift() keeps the special level it last looked up and the move it did so.
export function alignmentCache(env) {
    const {oldmoves, lev}=env.start('monster-selection').environment;
    return {move:String(oldmoves), level:lev ? levelId(env,lev.dlevel) : null};
}

export function readContext(env, globalEntities) {
    const globals=env.globals;
    const context=globals.svc.context, text=pointer=>env.memory.readString(Number(pointer.address??pointer));
    const engr=context.engraving;
    const activeLevel=levelId(env);
    const engravingText = text(engr.text);
    const out={jingle:text(context.jingle),heroMovesThisCycle:true,
        digging:{},tin:{},spellbook:{},meal:{},takeoff:{verb:text(context.takeoff.disrobing)},
        engraving:{text:decodeNativeText(engravingText),type:engravingTypes[engr.type],
            nextCharacterIndex:engr.nextc?Number(engr.nextc)-engr.text.address:0},
        warningTarget:{},polearm:{},splitObjects:{},tribute:{},novel:{passageCount:context.novel.count},achievementTracking:{},
        lifeLists:{},
        inventoryLetterCursor:globals.gl.lastinvnr};
    transferContextFields(env,globals,context,out,false);
    const iFlags=globals.iflags;
    if(iFlags.travelcc.x)coord(false,iFlags.travelcc,out,'rememberedTravelTarget');
    const {move,level}=alignmentCache(env);
    if(move===String(globals.svm.moves)){
        out.monsterAlignmentCacheMove=move;
        if(level)out.monsterAlignmentCacheSpecialLevel=level;
    }
    if(env.savedMealHunger!==null)out.savedMealHungerCategory=hungerCategories[env.savedMealHunger];
    if(context.current_fruit)out.currentFruit='fruit:'+context.current_fruit;
    if(context.startingpet_mid){
        out.startingPet='monster:'+context.startingpet_mid;
        out.startingPetSpecies=typeKey(env,'monster',context.startingpet_typ);
    }
    transferTargets(env,globals,context,out,activeLevel,globalEntities,false);
    if(context.warntype.species)out.warningTarget.species=typeKey(env,'monster',context.warntype.speciesidx);
    if(context.novel.count)out.novel.passageIndices=Array.from(context.novel.pasg).slice(0,context.novel.count);
    let queue=env.repeatCommandEntries();
    // Peeking materializes the entire queue as native nodes until cmdq_clear.
    if(!queue){
        queue=[];
        for(let node=globals.gc.command_queue[1];node;node=node.next)queue.push(node);
    }
    if(queue.length)out.repeatCommand=queue.map(entry=>repeatEntry(env,entry));
    return out;
}

export function writeContext(env, global, entities, presentation, command) {
    const {commandContext:wire,history}=global;
    const globals=env.globals,context=globals.svc.context;
    globals.gc.Cmd.extcmd_char=env.promptKey();
    transferContextFields(env,globals,context,wire,true);
    env.savedMealHunger=wire.savedMealHungerCategory==null?null:hungerCategories.indexOf(wire.savedMealHungerCategory);
    const selection=env.start('monster-selection').environment;
    const cached=presentation?.extensions?.[snap.alignmentCache]
        ?? {move:wire.monsterAlignmentCacheMove??0, level:wire.monsterAlignmentCacheSpecialLevel};
    selection.oldmoves=BigInt(cached.move);
    selection.lev=0;
    if(cached.level){
        let level=globals.svs.sp_levchn;
        while(level && levelId(env,level.dlevel)!==cached.level)level=level.next;
        selection.lev=level;
    }
    transferTargets(env,globals,context,wire,global.hero.level,entities,true);
    context.move=1;
    context.current_fruit=id(wire.currentFruit);
    writeCString(env.memory,context.jingle,wire.jingle,'jingle');
    writeCString(env.memory,context.takeoff.disrobing,wire.takeoff.verb);
    const engr=context.engraving, engraving=wire.engraving;
    const bytes=encodeNativeText(engraving.text);
    writeCString(env.memory,engr.text,bytes,'engraving text or cursor');
    engr.nextc=engraving.text?engr.text.address+engraving.nextCharacterIndex:0;
    engr.stylus=engraving.stylus ? lookup(entities.objects,refId(engraving.stylus)) : engraving.text ? env.requireGlobal('hands_obj') : 0;
    env.engravingStylusAllocation=env.memory.live.get(engr.stylus?.address);
    engr.type=engravingTypes.indexOf(engraving.type);
    if(wire.warningTarget.species){
        context.warntype.speciesidx=typeIndex(env,'monster',wire.warningTarget.species);
        context.warntype.species=env.speciesAddress(context.warntype.speciesidx);
    }else{context.warntype.species=0;context.warntype.speciesidx=-1;}
    const passages=wire.novel.passageIndices??[];
    context.novel.count=passages.length;
    passages.forEach((value,i)=>{ context.novel.pasg[i]=value; });
    globals.gl.lastinvnr=wire.inventoryLetterCursor??51;
    const iFlags=globals.iflags;
    writeTerrain(env,globals,global.dungeon,global.hero.level);
    const travelCursor=presentation?.extensions?.[snap.travelCursor]?.active
        ?? travelCursorFromHistory(wire,history,env,global.time.moves,presentation);
    iFlags.getloc_travelmode=Number(travelCursor);
    [iFlags.travelcc.x,iFlags.travelcc.y]=wire.rememberedTravelTarget??[0,0];
    // Pets avoid the last kicked square until a later command takes time,
    // and every such command replaces the kick in the repeat queue.
    const kicked=globals.gk.kickedloc, [kick,aim]=wire.repeatCommand??[];
    kicked.x=kicked.y=0;
    if(kick?.command==='kick' && aim){
        const hero=globals.u, {dx,dy,dz}=hero;
        if(aim.kind==='direction'){hero.dx=aim.direction.dx;hero.dy=aim.direction.dy;}
        else if(aim.kind!=='key' || !env.invoke('movecmd',aim.character.charCodeAt(0)<<24>>24,0))hero.dx=hero.dy=0;
        if(hero.dx||hero.dy){kicked.x=hero.ux+hero.dx;kicked.y=hero.uy+hero.dy;}
        hero.dx=dx;hero.dy=dy;hero.dz=dz;
    }
    // #retravel checks travelcc but pathfinds with the hero's target.
    if(!wire.travel && wire.rememberedTravelTarget){
        const hero=globals.u;
        [hero.tx,hero.ty]=wire.rememberedTravelTarget;
    }
    env.invoke('cmdq_clear', 1);
    const queue=env.repeatCommandEntries();
    for(const entry of wire.repeatCommand??[])queue.push(repeatEntry(env,entry,command));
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
