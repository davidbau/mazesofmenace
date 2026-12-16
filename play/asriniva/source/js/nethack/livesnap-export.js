import { reflectionBacking } from './livesnap-glyph.js';
import { pendingRegionExtension, readPendingRegions, resolveRegionAttachments } from './livesnap-regions.js';
import { readPendingTransfer, pendingTransferExtension } from './extension-travel.js';
import { transferTutorialWarning } from './livesnap-tutorial-warning.js';
import { transferTutorialSuspension } from './livesnap-tutorial.js';
import { transferCallbacks } from './livesnap-callbacks.js';
import { readMapDescriptions,mapDescriptionExtension } from './map-descriptions.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { questTextLoaded } from './bindings/questpgr.js';
import { transferHero } from './livesnap-hero.js';
import { readCurrentLevel } from './livesnap-level.js';
import { emptyExtrasExtension, readEntities } from './livesnap-entities.js';
import { decodeNativeText,delayedShapeChanges,enums,enumKey,gameGlobals,readRng } from './livesnap-state.js';
import { overviewFallbackExtension, transferWorld } from './livesnap-world.js';
import { collectTimers, readQueues } from './livesnap-queues.js';
import { readContext, trapSettingExtension } from './livesnap-context.js';
import { coveredBindingsExtension, menuToggles, configOptionsExtension, crashOptionsExtension, readCrashOptions, ttyOptionsExtension, mapOptionsExtension, readMapOptionState, readOptions, readWizardOptions, wizardOptionsExtension } from './livesnap-options.js';
import { readHistory,readPresentation } from './livesnap-presentation.js';

const defaultRuleset={name:'NetHack',variant:'upstream',version:'5.0.0'};
const partRef=(id,format)=>({partId:id,format:'nethack-livesnap-'+format+'-1'});

function collectLevel(env, levelOnly, emptyEntityExtras = levelOnly ? [] : undefined) {
    const G=gameGlobals(env), u=G('u','struct you'), ledger=Number(env.resolve('ledger_no')(u.uz.address));
    const levelId='level:'+ledger;
    const identity={levelId,ledger,depth:Number(env.resolve('depth')(u.uz.address)),
        dungeon:env.memory.readString(G('svd').dungeons[u.uz.dnum].dname.address)};
    const level=readCurrentLevel(env,env.livesnapRuleset??defaultRuleset,identity,levelOnly), data=readEntities(env,levelId,{levelOnly,emptyEntityExtras});
    const descriptions=readMapDescriptions(env,levelId);
    if(descriptions)(level.extensions??={})[mapDescriptionExtension]=descriptions;
    const queues=readQueues(env,levelId,data,levelOnly);
    Object.assign(level.entities,data.levelEntities);
    Object.assign(level.ordering,data.levelOrdering);
    if(levelOnly && emptyEntityExtras.length)queues.emptyEntityExtras=emptyEntityExtras;
    if(levelOnly)Object.assign(queues,{billObjects:data.billObjects,billRecords:data.billRecords});
    return {level,data,queues};
}

export function enableLevelCapture(env) {
    env.livesnapLevels=new Map();
    env.livesnapQueues=new Map();
    env.captureDepartingLevel=ledger=>{
        const id='level:'+ledger;
        try {
            const {level,queues}=collectLevel(env,true);
            env.livesnapQueues.set(id,queues);
            if(level.levelId!==id)throw Error('Departure ledger differs from active level');
            env.livesnapLevels.set(id,level);
        } catch(error) {
            // Capture must never interrupt a real level transition. Surface any
            // unsupported state when the caller asks to exchange the game.
            env.livesnapLevels.set(id,error);
        }
    };
}

export function exportLivesnap(program,config,options) {
    return JSON.parse(serializeLivesnap(program,config,options));
}

export function serializeLivesnap(program,config,{inputSequence=0,screen,omitInactive}={}) {
    const emptyEntityExtras = [];
    const env=program.environment,G=gameGlobals(env), f=G('flags','struct flag');
    const text=p=>decodeNativeText(env.memory.readString(p.address));
    const extensions={};
    const {level,data,queues}=collectLevel(env,false,emptyEntityExtras),levelId=level.levelId, world=transferWorld(env,undefined,extensions);
    const {ruleset}=level;
    const backing = env.readReflectionBacking?.();
    if (backing) (level.extensions??={})[reflectionBacking] = backing;
    const parts=new Map(env.livesnapLevels);
    parts.set(levelId,level);
    for(const part of parts.values())if(part instanceof Error)throw part;
    resolveRegionAttachments(parts,data.globalEntities);
    const overviewFallbacks = [];
    for(const part of parts.values()){
        const memory=world.knowledge.levelOverview[part.levelId];
        if(memory && part.entities.cemetery?.length && memory.finalRestingPlaces==null){
            overviewFallbacks.push(part.levelId);
            memory.finalRestingPlaces=structuredClone(part.entities.cemetery);
        }
    }
    const hero=transferHero(env),moves=String(G('svm').moves);
    hero.inventory=data.inventory;
    hero.equipment=data.equipment;
    const gameId=env.livesnapGameId??'game:'+config.seed, p=G('svp'),nextEntity=String(G('svc').context.ident);
    const born=env.memory.view.getBigInt64(env.requireGlobal('ubirthday'),true);
    const history=readHistory(env,extensions,screen);
    const pending=program.commandState.turn.mvl_change;
    if(pending)history.pendingDelayedShapeChange=delayedShapeChanges[pending];
    const player={name:text(p.plname),characterCode:text(p.pl_character),fruitName:text(p.pl_fruit),
        dogName:text(G('gd').dogname),catName:text(G('gc').catname),horseName:text(G('gh').horsename),
        role:enumKey('role',f.initrole),race:enumKey('race',f.initrace),gender:enumKey('gender',f.female),initialGender:enumKey('gender',f.initgend),
        alignment:enums.alignment.find(a=>a.cIndex===f.initalign).key,gameSeed:String(config.seed)};
    const preference=G('gp').preferred_pet;
    if(preference===99)player.preferredPet='kitten';
    if(preference===100)player.preferredPet='little dog';
    if(preference===104)player.preferredPet='pony';
    const presentation=readPresentation(env,history,screen);
    const commandContext=readContext(env,extensions,history,world.dungeon,data.globalEntities,presentation);
    const {toggles,messages,parsed,ambiguous,display}=menuToggles(env,{commandContext,history});
    const global={...partRef('global','global'),schemaVersion:1,ruleset,...world,hero,entities:data.globalEntities,ordering:data.globalOrdering,
        player,rng:readRng(env,config.seed),history,gameplayFlags:readOptions(env,extensions,toggles),commandContext,scheduler:{},
        scriptState:{kind:'upstream-5.0.0',data:{...transferCallbacks(env),...questTextLoaded(env,layouts.questpgr)&&{questTextLoaded:true}}},
        extensions,time:{moves,turnSequence:moves,elapsedSimulationSeconds:'0',realTimeSeconds:String(G('urealtime','struct u_realtime').realtime),
            birthDatetime:new Date(Number(born)*1000).toISOString().replace('.000Z','Z')},
        identity:{gameId,nextEntity,nextLightSource:nextEntity,nextTimer:String(G('svt').timer_id),
            nextDungeonBranch:String(Object.keys(world.dungeon.branches).length),heroSequence:String(G('gh').hero_seq)}};
    // Retain a preconfigured selection when only parser mode distinguishes Enter from Esc.
    const configOptions=env.changedConfigOptions?.(ambiguous && !parsed && !G('go').opt_from_file ? ambiguous : undefined);
    if (configOptions) {
        const actual=Boolean(env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]);
        if (actual!==messages || env.needsExplicitOptionMarks(toggles)) extensions[configOptionsExtension]={names:configOptions,messages:actual};
        else if (configOptions.some(name=>toggles?.[name]==null)) extensions[configOptionsExtension]={names:configOptions};
        if (!parsed && env.missingOptionParse(extensions[configOptionsExtension]?.names,toggles))
            (extensions[configOptionsExtension] ??= {names:configOptions}).parsed=true;
        const options=G('go');
        if (options.opt_initial!==options.opt_from_file)
            (extensions[configOptionsExtension] ??= {names:configOptions}).initial=Boolean(options.opt_initial);
    }
    if (env.configuredCrashOptions) {
        const changes=Object.entries(readCrashOptions(env)).filter(([key,value])=>value!==env.configuredCrashOptions[key]);
        if (changes.length) extensions[crashOptionsExtension]=Object.fromEntries(changes);
    }
    if (env.configuredNullPadding !== undefined && Boolean(f.null) !== (toggles?.null ?? env.configuredNullPadding))
        extensions[ttyOptionsExtension] = {nullPadding:Boolean(f.null)};
    if(env.configuredMapOptions){
        const state=readMapOptionState(env);
        const initial=env.configuredMapOptions;
        // Omit flags recoverable from the launch config and retained toggle messages.
        for (const name of ['guiColor','wrapText','asciiMap','tiledMap'])
            if (state[name]===(display[name] ?? initial[name])) delete state[name];
        // Both option menus clear redraw requests before use. Only a bound toggle can consume them first.
        const pending=state.pendingRedraw || state.pendingGlyphReset;
        if (Object.keys(state).length>3 || state.backgroundColors!==(toggles?.bgcolors ?? initial.backgroundColors)
            || (toggles ? pending : (pending || extensions[coveredBindingsExtension]
                || global.gameplayFlags.commandBindings?.some(b=>b.command.startsWith('toggle(')))
                && Object.keys(state).some(k=>state[k]!==initial[k]))) extensions[mapOptionsExtension]=state;
    }
    if (f.debug && env.configuredWizardOptions) {
        const overrides = Object.entries(readWizardOptions(env)).filter(([name,value]) => value !== (toggles?.[name] ?? env.configuredWizardOptions[name]));
        if (overrides.length) extensions[wizardOptionsExtension] = Object.fromEntries(overrides);
    }
    if (overviewFallbacks.length) global.extensions[overviewFallbackExtension] = {levels:overviewFallbacks.sort()};
    const suspension=transferTutorialSuspension(env);
    const hungerWarningCompleted=transferTutorialWarning(env);
    if(suspension || hungerWarningCompleted)global.tutorial={hungerWarningCompleted,suspension};
    const batches=[queues,...[...parts.values()].filter(p=>p.levelId!==levelId)
        .sort((a,b)=>a.identity.ledger-b.identity.ledger).map(p=>env.livesnapQueues?.get(p.levelId)).filter(Boolean)];
    collectTimers(global,batches);
    for(const batch of batches){
        if(batch.emptyEntityExtras)for(const id of batch.emptyEntityExtras)emptyEntityExtras.push(id);
        if(batch.billObjects?.length){
            Object.assign(global.entities.objects??={},batch.billRecords);
            (global.ordering.billObjects??=[]).push(...batch.billObjects);
        }
        if(batch.lights.length)(global.ordering.lightSources??=[]).push(...batch.lights);
    }
    if (emptyEntityExtras.length) global.extensions[emptyExtrasExtension] = {
        entities:emptyEntityExtras.sort()
    };
    if (data.trapSetting) extensions[trapSettingExtension] = data.trapSetting;
    if (data.engravingStylus) global.commandContext.engraving.stylus = data.engravingStylus;
    const manifest={format:'nethack-livesnap-manifest-1',schemaVersion:1,profile:'continuous',ruleset,gameId,
        generation:String(BigInt(inputSequence)+1n),checkpoint:{kind:'top-level-command-boundary',moves,turnSequence:moves,inputSequence:String(inputSequence)},
        currentLevel:levelId,global:partRef('global','global'),presentation:partRef('presentation','presentation'),
        levels:[...parts.keys()].sort().map(levelId=>({
            levelId,part:partRef(levelId,'level'),roomOrder:parts.get(levelId).roomOrder??[]}))};
    const extensionState=env.extensions?.exportState();
    if(extensionState)global.extensions['ai.mazesofmenace.phase2.modules.v1']=extensionState;
    if (env.pendingExtensionTransfer) global.extensions[pendingTransferExtension] = readPendingTransfer(env);
    const pendingRegions = readPendingRegions(env,G);
    if (pendingRegions) global.extensions[pendingRegionExtension] = pendingRegions;
    const requirements=new Set();
    for(const part of [global,...parts.values()]){
        for(const key of Object.keys(part.extensions??{}))requirements.add(key);
        for(const object of Object.values(part.entities.objects??{})){
            for(const key of Object.keys(object.extensions??{}))requirements.add(key);
            for(const key of Object.keys(object.extra.attachedMonster?.extensions??{}))requirements.add(key);
        }
        for(const kind of ['monsters','engravings','regions'])
            for(const entity of Object.values(part.entities[kind]??{}))
                for(const key of Object.keys(entity.extensions??{}))requirements.add(key);
    }
    if(requirements.size)manifest.requirements=[...requirements].sort();
    const launch={seed:config.seed,datetime:config.datetime,nethackrc:config.nethackrc,tzOffset:config.tzOffset??0};
    for(const name of ['unix_username','configfile_path'])if(config[name]!==undefined)launch[name]=config[name];
    const modules=env.extensions?.enabledConfig();
    if(modules?.length)launch.jsModules=modules;
    if (omitInactive) for (const [id,part] of parts)
        if (id !== levelId && omitInactive(id,part)) parts.set(id,null);
    return JSON.stringify({format:'mazes-phase2-session-3',config:launch,settings:{historyEnabled:env.undoOptions().enabled},
        game:{format:'nethack-livesnap-bundle-1',schemaVersion:1,manifest,parts:{global,...Object.fromEntries(parts),presentation}}});
}
