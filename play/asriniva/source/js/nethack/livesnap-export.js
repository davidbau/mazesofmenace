import { transferPendingRegions } from './livesnap-regions.js';
import { readPendingTransfer } from './extension-travel.js';
import { transferTutorialWarning } from './livesnap-tutorial-warning.js';
import { transferTutorialSuspension } from './livesnap-tutorial.js';
import { transferCallbacks } from './livesnap-callbacks.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { questTextLoaded } from './bindings/questpgr.js';
import { transferHero } from './livesnap-hero.js';
import { readCurrentLevel } from './livesnap-level.js';
import { levelAddress, readEntities } from './livesnap-entities.js';
import { refId, entityLink, snap, readRng } from './livesnap-state.js';
import { transferPlayer, transferWorld } from './livesnap-world.js';
import { collectTimers, readQueues } from './livesnap-queues.js';
import { readContext } from './livesnap-context.js';
import { menuToggles, readCrashOptions, readMapOptionState, readOptions, readWizardOptions } from './livesnap-options.js';
import { readHistory,readPresentation } from './livesnap-presentation.js';

const defaultRuleset={name:'NetHack',variant:'upstream',version:'5.0.0'};
const partRef=(id,format=id)=>({partId:id,format:'nethack-livesnap-'+format+'-1'});

function collectLevel(env, levelOnly, emptyEntityExtras = []) {
    const {dnum,dlevel}=env.globals.u.uz;
    const identity=levelAddress(env,dnum,dlevel), {levelId}=identity;
    const level=readCurrentLevel(env,env.livesnapRuleset??defaultRuleset,identity,levelOnly);
    const data=readEntities(env,levelId,{levelOnly,emptyEntityExtras,levelEntities:level.entities,levelOrdering:level.ordering});
    const queues=readQueues(env,level,data,levelOnly);
    if(levelOnly){
        if(emptyEntityExtras.length)queues.emptyEntityExtras=emptyEntityExtras;
        queues.billObjects=data.globalOrdering.billObjects??[];
        queues.billRecords=data.globalEntities.objects??{};
    }
    return {level,data,queues};
}

export function enableLevelCapture(env) {
    env.livesnapLevels=new Map();
    env.captureDepartingLevel=ledger=>{
        const id='level:'+ledger;
        try {
            const {level,queues}=collectLevel(env,true);
            if(level.levelId!==id)throw Error('Departure ledger differs from active level');
            env.livesnapLevels.set(id,{level,queues});
        } catch(error) {
            // Capture must never interrupt a real level transition. Surface any
            // unsupported state when the caller asks to exchange the game.
            env.livesnapLevels.set(id,{level:error});
        }
    };
}

export function exportLivesnap(program,config,options) {
    return JSON.parse(serializeLivesnap(program,config,options));
}

export function serializeLivesnap(program,config,{inputSequence=0,screen,share}={}) {
    const emptyEntityExtras = [];
    const env=program.environment,G=env.globals, f=G.flags;
    const extensions={};
    function include(key,value) {
        if (value) extensions[key]=value;
    }
    const {level,data,queues}=collectLevel(env,false,emptyEntityExtras),levelId=level.levelId, world=transferWorld(env,undefined,extensions);
    const {ruleset}=level;
    const backing = env.readReflectionBacking?.();
    if (backing) (level.extensions??={})[snap.reflection] = backing;
    // A revisited level can still have a departure image in the cache.
    const parts=new Map(env.livesnapLevels);
    parts.set(levelId,{level,queues});
    const levels=[...parts.keys()].sort().map(id=>parts.get(id).level);
    const overviewFallbacks = [];
    for(const part of levels){
        if(part instanceof Error)throw part;
        const memory=world.knowledge.levelOverview[part.levelId];
        if(memory && part.entities.cemetery?.length && memory.finalRestingPlaces==null){
            overviewFallbacks.push(part.levelId);
            memory.finalRestingPlaces=structuredClone(part.entities.cemetery);
        }
    }
    const hero=transferHero(env,undefined,data),moves=String(G.svm.moves);
    const gameId=env.livesnapGameId??'game:'+config.seed, nextEntity=String(G.svc.context.ident);
    // Restoring a game file resets the pinned launch clock but retains the character's birthday.
    const born=env.memory.view.getBigInt64(env.requireGlobal('ubirthday'),true), clock=G.urealtime;
    const instant=seconds=>new Date(Number(seconds)*1000).toISOString().replace('.000Z','Z');
    include(snap.originalBirth,born!==clock.start_timing && {birthDatetime:instant(born)});
    const history=readHistory(env,extensions,screen,program.commandState.turn);
    const player=transferPlayer(env,G);
    player.gameSeed=String(config.seed);
    const presentation=readPresentation(env,history,screen);
    const commandContext=readContext(env,extensions,history,world.dungeon,data.globalEntities,presentation);
    const {toggles,messages,parsed,ambiguous,display}=menuToggles(env,{commandContext,history});
    const global={...partRef('global'),schemaVersion:1,ruleset,...world,hero,entities:data.globalEntities,ordering:data.globalOrdering,
        player,rng:readRng(env,config.seed),history,gameplayFlags:readOptions(env,extensions,toggles),commandContext,scheduler:{},
        scriptState:{kind:'upstream-5.0.0',data:{...transferCallbacks(env),...questTextLoaded(env,layouts.questpgr)&&{questTextLoaded:true}}},
        extensions,time:{moves,turnSequence:moves,elapsedSimulationSeconds:'0',realTimeSeconds:String(clock.realtime),
            birthDatetime:instant(clock.start_timing)},
        identity:{gameId,nextEntity,nextLightSource:nextEntity,nextTimer:String(G.svt.timer_id),
            nextDungeonBranch:String(Object.keys(world.dungeon.branches).length),heroSequence:String(G.gh.hero_seq)}};
    // Retain a preconfigured selection when only parser mode distinguishes Enter from Esc.
    const options=G.go;
    const names=env.changedConfigOptions?.(ambiguous && !parsed && !options.opt_from_file ? ambiguous : undefined);
    if (names) {
        const actual=Boolean(env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]);
        const changed=actual!==messages || env.needsExplicitOptionMarks(toggles);
        const retain=changed || names.some(name=>toggles?.[name]==null);
        const missing=!parsed && env.missingOptionParse(retain ? names : undefined,toggles);
        const initial=options.opt_initial!==options.opt_from_file;
        if (retain || missing || initial) extensions[snap.configOptions]={names,
            ...changed && {messages:actual}, ...missing && {parsed:true}, ...initial && {initial:Boolean(options.opt_initial)}};
    }
    function overrides(key,read,initial,changes) {
        if (!initial) return;
        const entries=Object.entries(read(env)).filter(([name,value])=>value!==(changes?.[name] ?? initial[name]));
        include(key,entries.length && Object.fromEntries(entries));
    }
    overrides(snap.crashOptions,readCrashOptions,env.configuredCrashOptions);
    if (f.debug) overrides(snap.wizardOptions,readWizardOptions,env.configuredWizardOptions,toggles);
    // Only the terminal consumes these settings. Menu confirmations can expire.
    if (env.configuredNullPadding !== undefined && Boolean(f.null) !== (toggles?.null ?? env.configuredNullPadding))
        (presentation.extensions??={})[snap.ttyOptions] = {nullPadding:Boolean(f.null)};
    const initial=env.configuredMapOptions;
    if(initial){
        const state=readMapOptionState(env);
        if (Object.keys(state).some(name=>state[name] !== (display[name] ?? initial[name])))
            (presentation.extensions??={})[snap.mapOptions]=state;
    }
    include(snap.overviewFallback,overviewFallbacks.length && {levels:overviewFallbacks});
    const suspension=transferTutorialSuspension(env,undefined,data);
    const hungerWarningCompleted=transferTutorialWarning(env);
    if(suspension || hungerWarningCompleted)global.tutorial={hungerWarningCompleted,suspension};
    // Manifest order is lexical, native queue batches follow numeric ledger order.
    const batches=[queues,...levels.filter(p=>p!==level)
        .sort((a,b)=>a.identity.ledger-b.identity.ledger).map(p=>parts.get(p.levelId).queues)];
    collectTimers(global,batches);
    for(const batch of batches){
        if(batch.emptyEntityExtras)for(const id of batch.emptyEntityExtras)emptyEntityExtras.push(id);
        if(batch.billObjects?.length){
            Object.assign(global.entities.objects??={},batch.billRecords);
            (global.ordering.billObjects??=[]).push(...batch.billObjects);
        }
        if(batch.lights.length)(global.ordering.lightSources??=[]).push(...batch.lights);
    }
    include(snap.emptyExtras,emptyEntityExtras.length && {entities:emptyEntityExtras.sort()});
    include(snap.trapSetting,data.trapSetting);
    if (data.engravingStylus) commandContext.engraving.stylus = data.engravingStylus;
    const manifest={format:'nethack-livesnap-manifest-1',schemaVersion:1,profile:'continuous',ruleset,gameId,
        generation:String(BigInt(inputSequence)+1n),checkpoint:{kind:'top-level-command-boundary',moves,turnSequence:moves,inputSequence:String(inputSequence)},
        currentLevel:levelId,global:partRef('global'),presentation:partRef('presentation'),
        levels:levels.map(({levelId,roomOrder=[]})=>({levelId,part:partRef(levelId,'level'),roomOrder}))};
    include(snap.modules,env.extensions?.exportState());
    include(snap.transfer,env.pendingExtensionTransfer && readPendingTransfer(env));
    include(snap.pendingRegions,transferPendingRegions(env,G));
    const requirements=new Set(), documents={};
    function collect(row) {
        if(row?.extensions)for(const key of Object.keys(row.extensions))requirements.add(key);
    }
    // Replay can rebuild the cache in a different visit order.
    const all=[global,...levels];
    for(const part of all){
        collect(part);
        let entities;
        for(const kind of ['objects','monsters','engravings','regions']){
            const rows=part.entities[kind];
            if(!rows)continue;
            for(let row of Object.values(rows)){
                if(kind==='objects')collect(row.extra.attachedMonster);
                const ref=row.leashedMonster ?? row.attachment?.monster;
                const id=refId(ref) ?? row.extensions?.[snap.absentMonster]?.monster;
                if(id){
                    const owner=all.find(p=>p.entities.monsters?.[id]);
                    const monster=owner && entityLink('monsters',id,owner===part?'':owner.partId);
                    // The monster may have moved independently of a cached level.
                    if(monster?.$ref!==ref?.$ref){
                        entities??={...part.entities};
                        if(entities[kind]===rows)entities[kind]={...rows};
                        row=entities[kind][row.id]=structuredClone(row);
                        if(kind==='objects'){
                            if(monster)row.leashedMonster=monster;
                            else {
                                delete row.leashedMonster;
                                (row.unmodeledState??={}).corpsenm=Number(id.slice(8))|0;
                            }
                        }else if(monster){
                            row.attachment={kind:'monster',monster};
                            if(row.extensions){
                                delete row.extensions[snap.absentMonster];
                                if(!Object.keys(row.extensions).length)delete row.extensions;
                            }
                        }else{
                            row.attachment={kind:'none'};
                            (row.extensions??={})[snap.absentMonster]={monster:id};
                        }
                    }
                }
                collect(row);
            }
        }
        const doc=entities?{...part,entities}:part;
        const field=part===global?'staticOverlays':part===level?'map':null;
        documents[part.partId]=share ? share(part.partId,doc,field) : doc;
    }
    if(requirements.size)manifest.requirements=[...requirements].sort();
    const {seed,datetime,nethackrc,tzOffset,unix_username,configfile_path}=config;
    const launch={seed,datetime,nethackrc,tzOffset:tzOffset??0,unix_username,configfile_path};
    const modules=env.extensions?.enabledConfig();
    if(modules?.length)launch.jsModules=modules;
    documents.presentation=presentation;
    return JSON.stringify({format:'mazes-phase2-session-3',config:share ? share('config',launch) : launch,settings:{historyEnabled:env.undoOptions().enabled},
        game:{format:'nethack-livesnap-bundle-1',schemaVersion:1,manifest,parts:documents}});
}
