import { COULD_SEE } from '../const.js';
import {
    transferTutorialSuspension, transferTutorialWarning, transferCallbacks
} from './livesnap-tutorial.js';
import { questTextLoaded } from './bindings/questpgr.js';
import { transferHero } from './livesnap-hero.js';
import { exportLevel } from './livesnap-level.js';
import { levelAddress, readEntities } from './livesnap-entities.js';
import { layouts, ruleset, refId, entityLink, snap, readRng } from './livesnap-state.js';
import { registeredExtensions } from './livesnap-extensions.js';
import { transferPlayer, transferWorld } from './livesnap-world.js';
import { collectTimers, exportQueues } from './livesnap-queues.js';
import { alignmentCache, classOrderAbuse, readContext, recallsTravel } from './livesnap-context.js';
import { menuToggles, readMapOptionState, readOptions } from './livesnap-options.js';
import { readHistory, exportPresentation } from './livesnap-presentation.js';

const partRef=(partId,kind=partId)=>({partId,format:'nethack-livesnap-'+kind+'-1'});

// A light source can mark the hero's own square TEMP_LIT without COULD_SEE.
function hasLineOfSight(env,x,y){
    const {view,HEAPU8}=env.memory, {at}=env.ctypes.locate('struct instance_globals_v',env.requireGlobal('gv'),'viz_array');
    const pointer=address=>Number(view.getBigUint64(address,true));
    return (HEAPU8[pointer(pointer(at)+8*y)+x] & COULD_SEE)!==0;
}

function collectLevel(env,levelOnly){
    const {dnum,dlevel}=env.globals.u.uz;
    const identity=levelAddress(env,dnum,dlevel), {levelId}=identity;
    const level=exportLevel(env,env.livesnapRuleset??ruleset.ruleset,identity,levelOnly);
    const data=readEntities(env,levelId,{levelOnly,levelEntities:level.entities,levelOrdering:level.ordering});
    const queues=exportQueues(env,level,data,levelOnly);
    if(levelOnly){
        queues.billObjects=data.globalOrdering.billObjects??[];
        queues.billRecords=data.globalEntities.objects??{};
    }
    return {level,data,queues};
}

export function enableLevelCapture(env){
    env.livesnapLevels=new Map();
    env.captureDepartingLevel=ledger=>{
        const id='level:'+ledger;
        try {
            const {level,queues}=collectLevel(env,true);
            if(level.levelId!==id)throw Error('Departure ledger differs from active level');
            env.livesnapLevels.set(id,{level,queues});
            return true;
        } catch(error){
            // Capture must never interrupt a real level transition. Surface any
            // unsupported state when the caller asks to exchange the game.
            env.livesnapLevels.set(id,{level:error});
        }
    };
}

export function exportLivesnap(program,config,options){
    return JSON.parse(serializeLivesnap(program,config,options));
}

export function serializeLivesnap(program,config,{inputSequence=0,screen,share}={}){
    const env=program.environment,{globals}=env;
    const {level,data,queues}=collectLevel(env,false),{levelId,ruleset}=level, world=transferWorld(env);
    const parts=new Map(env.livesnapLevels).set(levelId,{level,queues});
    const levels=[...parts.keys()].sort().map(id=>parts.get(id).level);
    for(const part of levels){
        if(part instanceof Error)throw part;
        const memory=world.knowledge.levelOverview[part.levelId];
        if(memory && part.entities.cemetery?.length && memory.finalRestingPlaces==null)
            memory.finalRestingPlaces=structuredClone(part.entities.cemetery);
    }
    const hero=transferHero(env,undefined,data),moves=String(globals.svm.moves);
    const gameId=env.livesnapGameId??'game:'+config.seed, nextEntity=String(globals.svc.context.ident);
    // Restoring a game file resets the pinned launch clock but retains the character's birthday.
    const ubirthday=env.memory.view.getBigInt64(env.requireGlobal('ubirthday'),true), clock=globals.urealtime;
    const instant=seconds=>new Date(Number(seconds)*1000).toISOString().replace('.000Z','Z');
    const history=readHistory(env,program.commandState.turn);
    const player=transferPlayer(env,globals);
    player.gameSeed=String(config.seed);
    const presentation=exportPresentation(env,history,screen);
    const {globalEntities:entities,globalOrdering:ordering}=data;
    const commandContext=readContext(env,entities);
    const {toggles,display}=menuToggles(env,{commandContext,history});
    const global={...partRef('global'),schemaVersion:1,ruleset,...world,hero,entities,ordering,
        player,rng:readRng(env,config.seed),history,gameplayFlags:readOptions(env),commandContext,scheduler:{},
        scriptState:{kind:'upstream-5.0.0',data:{...transferCallbacks(env),...questTextLoaded(env,layouts.questpgr)&&{questTextLoaded:true}}},
        time:{moves,turnSequence:moves,elapsedSimulationSeconds:'0',realTimeSeconds:String(clock.realtime),
            birthDatetime:instant(ubirthday)},
        identity:{gameId,nextEntity,nextLightSource:nextEntity,nextTimer:String(globals.svt.timer_id),
            nextDungeonBranch:String(Object.keys(world.dungeon.branches).length),heroSequence:String(globals.gh.hero_seq)}};
    const addExtension=(key,value)=>{(presentation.extensions??={})[key]=value;};
    // Only the terminal consumes these settings. Menu confirmations can expire.
    const nullPadding=Boolean(globals.flags.null);
    if(env.configuredNullPadding!==undefined && nullPadding!==(toggles?.null ?? env.configuredNullPadding))
        addExtension(snap.ttyOptions,{nullPadding});
    const configuredMap=env.configuredMapOptions, mapOptions=configuredMap && readMapOptionState(env);
    if(mapOptions && Object.entries(mapOptions).some(([name,value])=>value!==(display?.[name] ?? configuredMap[name])))
        addExtension(snap.mapOptions,mapOptions);
    const travelCursor=Boolean(globals.iflags.getloc_travelmode);
    if(travelCursor || recallsTravel(commandContext,history))
        addExtension(snap.travelCursor,{active:travelCursor});
    const suspension=transferTutorialSuspension(env,undefined,data);
    // Leaving the tutorial winds the clock back, which can make an older cache current again.
    const cache=suspension && alignmentCache(env);
    if(cache && cache.move!=='0' && cache.move!==moves)
        addExtension(snap.alignmentCache,cache);
    // #terrain redraws the map as if the hero were free, so an engulfed hero keeps a line of sight.
    const {uswallow,ux,uy}=globals.u;
    if(uswallow && hasLineOfSight(env,ux,uy))
        addExtension(snap.engulfedSight,{active:true});
    const abuse=classOrderAbuse(env);
    if(abuse!==undefined)addExtension(snap.classOrder,{abuse});
    const hungerWarningCompleted=transferTutorialWarning(env);
    if(suspension || hungerWarningCompleted)global.tutorial={hungerWarningCompleted,suspension};
    mergeLevelQueues(global,level,levels,parts);
    if(data.engravingStylus)commandContext.engraving.stylus=data.engravingStylus;
    const manifest={format:'nethack-livesnap-manifest-1',schemaVersion:1,profile:'continuous',ruleset,gameId,
        generation:String(BigInt(inputSequence)+1n),checkpoint:{kind:'top-level-command-boundary',moves,turnSequence:moves,inputSequence:String(inputSequence)},
        currentLevel:levelId,global:partRef('global'),presentation:partRef('presentation'),
        levels:levels.map(({levelId,roomOrder=[]})=>({levelId,part:partRef(levelId,'level'),roomOrder}))};
    const modules=env.extensions?.exportState();
    global.extensions=modules ? {[snap.modules]:modules} : {};
    const documents=linkMonsterAttachments(env,manifest,global,level,levels,share);
    function launchConfig(){
        const {seed,datetime,nethackrc,tzOffset,unix_username,configfile_path}=config;
        const jsModules=env.extensions?.enabledConfig();
        return {seed,datetime,nethackrc,tzOffset:tzOffset??0,unix_username,configfile_path,...jsModules?.length && {jsModules}};
    }
    documents.presentation=presentation;
    return JSON.stringify({format:'mazes-phase2-session-3',config:share ? share('config',config,launchConfig) : launchConfig(),settings:{historyEnabled:env.undoEnabled()},
        game:{format:'nethack-livesnap-bundle-1',schemaVersion:1,manifest,parts:documents}});
}

function mergeLevelQueues(global,level,levels,parts){
    const {entities,ordering}=global;
    const others=levels.filter(other=>other!==level).sort((a,b)=>a.identity.ledger - b.identity.ledger);
    const batches=[level, ...others].map(part=>parts.get(part.levelId).queues);
    collectTimers(global,batches);
    for(const batch of batches){
        if(batch.billObjects?.length){
            Object.assign(entities.objects??={},batch.billRecords);
            (ordering.billObjects??=[]).push(...batch.billObjects);
        }
        if(batch.lights.length)(ordering.lightSources??=[]).push(...batch.lights);
    }
}

function linkMonsterAttachments(env,manifest,global,level,levels,share){
    const requirements=new Set(), documents={};
    function collectRequirements(row){
        for(const key in row?.extensions)if(!registeredExtensions.has(key))requirements.add(key);
    }
    // Replay can rebuild the cache in a different visit order.
    const all=[global,...levels];
    for(const part of all){
        collectRequirements(part);
        let entities;
        for(const kind of ['objects','monsters','engravings','regions']){
            const rows=part.entities[kind];
            const object=kind==='objects';
            for(let row of Object.values(rows??{})){
                const leashedId=object && row.unmodeledState?.corpsenm;
                // Module leashes initialize corpsenm to -1, unlike stock leashes.
                const leash=leashedId && (row.type==='leash' || leashedId!==-1 && env.extensions?.installed?.baseKey('object',row.type)==='leash');
                if(object)collectRequirements(row.extra.attachedMonster);
                const ref=row.leashedMonster ?? row.attachment?.monster;
                const id=refId(ref) ?? (leash && 'monster:'+(leashedId>>>0));
                if(id){
                    const owner=all.find(candidate=>candidate.entities.monsters?.[id]);
                    const monster=owner && entityLink('monsters',id,owner===part?'':owner.partId);
                    // The monster may have moved independently of a cached level.
                    if(monster?.$ref!==ref?.$ref){
                        entities??={...part.entities};
                        if(entities[kind]===rows)entities[kind]={...rows};
                        row=entities[kind][row.id]=structuredClone(row);
                        if(object){
                            if(!monster)(row.unmodeledState??={}).corpsenm=Number(id.slice(8))|0;
                            else if(row.unmodeledState){
                                delete row.unmodeledState.corpsenm;
                                if(!Object.keys(row.unmodeledState).length)delete row.unmodeledState;
                            }
                            row.leashedMonster=monster; // JSON omits missing targets
                        }else row.attachment=monster?{kind:'monster',monster}:{kind:'none'};
                    }
                }
                collectRequirements(row);
            }
        }
        const document=entities?{...part,entities}:part;
        documents[part.partId]=share && part!==global && part!==level ? share(part.partId,document) : document;
    }
    if(requirements.size)manifest.requirements=[...requirements].sort();
    return documents;
}
