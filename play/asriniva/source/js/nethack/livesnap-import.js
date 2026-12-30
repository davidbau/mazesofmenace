import { A_LAWFUL, FREEING, NHL_SB_SAFE, WRITING } from '../const.js';
import { withLuaSource } from './extension-dungeon.js';
import { closed, sameModule, isObject as object } from './extension-loader.js';
import {
    transferTutorialSuspension, transferTutorialWarning, transferCallbacks
} from './livesnap-tutorial.js';
import { rect, importBubbles, importRegions } from './livesnap-regions.js';
import { installNativeTypes } from './extension-types.js';
import { installMapDescriptions } from './map-descriptions.js';
import { tty, defs, snap, invalid, writeRng, nativeLevel } from './livesnap-state.js';
import { transferFeatures, transferMap } from './livesnap-level.js';
import { transferHero } from './livesnap-hero.js';
import { initialThreeLineClip, transferDisplayFlags, importPresentation } from './livesnap-presentation.js';
import { menuToggles, wizardOptionFields, writeOptions, mapOptionFields } from './livesnap-options.js';
import { writeContext } from './livesnap-context.js';
import { transferPlayer, transferWorld } from './livesnap-world.js';
import { importQueues, queueBatches } from './livesnap-queues.js';
import { writeEntities } from './livesnap-entities.js';
import { checkWornMasks } from './livesnap-worn.js';

function check(test,message){
    if(!test)throw new TypeError('Invalid Livesnap: ' + message);
}
const S_PUDDING=42; // monster class number
const supportedExtensions=new Set(Object.values(snap));

// Validate the portable envelope before allocating a game or opening a file.
const own=Object.hasOwn;
export function validateLivesnap(record,config=record?.config,{ownedLevels=false}={}){
    check(closed(record,['format', 'config', 'settings', 'game']) &&
        record.format==='mazes-phase2-session-3','session envelope');
    const saved=record.config;
    const optional=['unix_username','configfile_path'];
    check(closed(saved,['seed','datetime','tzOffset','nethackrc'],[...optional,'jsModules']),'saved config');
    check(object(config),'launch config');
    for(const name of ['seed','tzOffset','datetime','nethackrc',...optional]){
        const value=saved[name], offset=name==='tzOffset';
        if(offset || name==='seed')check(Number.isSafeInteger(value),'launch settings');
        else if(own(saved,name))check(typeof value==='string',name);
        check(value===(offset ? config[name]??0 : config[name]),'launch mismatch for ' + name);
    }
    check(/^\d{14}$/.test(saved.datetime),'launch settings');
    check(!own(saved,'jsModules') || (Array.isArray(saved.jsModules) && saved.jsModules.length>0),
        'empty saved module list');
    const installed=config.jsModules ?? [];
    check(Array.isArray(installed),'configured modules');
    let next=0;
    const enabledIds=new Set();
    for(const module of saved.jsModules ?? []){
        const {id}=module;
        check(closed(module,['id','entry','files']) && typeof id==='string' &&
            typeof module.entry==='string' && !enabledIds.has(id),'saved module identity');
        enabledIds.add(id);
        while(next<installed.length && installed[next]?.id!==id)next++;
        check(sameModule(installed[next++],module),'missing, reordered or changed module ' + id);
    }
    check(closed(record.settings,['historyEnabled']) &&
        typeof record.settings.historyEnabled==='boolean','history setting');
    const { game }=record;
    check(closed(game,defs.bundle.required) &&
        game.format==='nethack-livesnap-bundle-1' && game.schemaVersion===1,'game bundle');
    const { manifest }=game;
    // Direct callers retain their input. The adapter already owns its copy.
    const parts=ownedLevels ? game.parts : structuredClone(game.parts);
    check(object(parts),'parts');
    check(object(manifest) && object(manifest.global) && Array.isArray(manifest.levels),'manifest');
    function checkRuleset(ruleset,label){
        check(closed(ruleset,['name', 'version', 'variant'],['revision', 'dataRevision', 'tableDigests']) &&
            ruleset.name==='NetHack' && ruleset.version==='5.0.0' && ruleset.variant==='upstream',label);
    }
    checkRuleset(manifest.ruleset,'unsupported ruleset');
    function part(ref,id,kind=id){
        const value=parts[id], format='nethack-livesnap-' + kind + '-1';
        check(object(ref) && ref.partId===id && ref.format===format && object(value) && value.partId===id && value.format===format,'part ' + id);
        return value;
    }
    const global=part(manifest.global,'global');
    checkRuleset(global.ruleset,'unsupported global ruleset');
    const levels=manifest.levels.map(({ levelId,part: ref })=>{
        const level=part(ref,levelId,'level');
        checkRuleset(level.ruleset,'unsupported level ruleset ' + levelId);
        return level;
    });
    const presentation=own(manifest,'presentation') ? part(manifest.presentation,'presentation') : undefined;
    // Other ports' extensions are opaque unless the manifest requires them (FIELDS.md 4.1.1).
    check(!own(manifest,'requirements') || Array.isArray(manifest.requirements),'manifest requirements');
    for(const key of manifest.requirements ?? [])
        if(!supportedExtensions.has(key))invalid('unsupported extension ' + key);
    checkWornMasks(global,levels);
    // Dungeon numbers follow the ledger, independent of member order.
    const {dungeons}=global.dungeon;
    const dungeonKeys=Object.keys(dungeons).sort((a,b)=>dungeons[a].ledgerStart - dungeons[b].ledgerStart);
    const {currentLevel}=manifest;
    const queues=queueBatches(parts,levels,currentLevel);
    return { config, queues, dungeonKeys, enabledModules:[...enabledIds], global, levels,
        currentLevel: parts[currentLevel], presentation, mapClip:presentation?.extensions?.[snap.ttyMap]?.viewport };
}

function initializeRuntime(env,saved){
    const {displayOptions,extensions}=saved.presentation??{};
    const {messageHistoryLimit}=saved.global.gameplayFlags;
    const {services,transport,globals}=env;
    transport.scoped(()=>{
        const argv=transport.stackAlloc(16), argc=transport.stackAlloc(4);
        transport.storePointer(argv,services.literal('nethack'));
        transport.storePointer(argv+8,0);
        transport.storeInt(argc,1);
        env.invoke('early_init',1,argv);
        globals.gh.hname=transport.pointer(argv);
        env.invoke('choose_windows',services.literal('tty'));
        env.restoringConfig=true;
        try { env.invoke('initoptions'); } finally {
            delete env.restoringConfig;
        }
        env.invoke('rng_log_init');
        // The tty windows and level glyph map initialize before presentation restore.
        const flags=globals.iflags;
        flags.msg_history=messageHistoryLimit;
        // Without a presentation part, the launch options still apply.
        const statusLines=!saved.presentation ? flags.wc2_statuslines : displayOptions?.statusLines==='three'?3:2;
        // Selecting three lines during play clips the 80x24 tty to 20 map rows.
        // cliparound(hero) fixes the origin at either edge. Between them, a
        // stock record cannot distinguish prior scrolling from the initial origin.
        env.implicitOverlapRow=!extensions?.[snap.overlapRow];
        env.implicitThreeLineClip=statusLines===3 && flags.wc2_statuslines!==3
            && env.implicitOverlapRow && !extensions?.[snap.ttyMap];
        if(env.implicitThreeLineClip)saved.mapClip=initialThreeLineClip(saved.global.hero.position[1]);
        flags.wc2_statuslines=statusLines;
        if(saved.presentation)flags.wc_color=Number(displayOptions?.useColor??true);
        env.invoke('tty_init_nhwindows',argc,argv);
    });
    env.invoke('vision_init');
    env.invoke('init_sound_disp_gamewindows');
}

function importLevel(env,wire,actors){
    const {globals}=env;
    importBubbles(env,wire);
    importRegions(env,wire);
    transferMap(env,wire.map);
    transferFeatures(env,wire,actors);
    for(const [target,source] of [[globals.svu.updest,wire.arrival.upDestination],[globals.svd.dndest,wire.arrival.downDestination]]){
        rect(target,'',source?.area??{}); rect(target,'n',source?.exclusionArea??{});
        if(source==null)env.importedArrivalDefaults.set(wire.levelId,wire.arrival);
    }
}

// The struct nhl_sandbox_info that mklev.c passes for themed rooms, in member order. Zero means no total step limit.
const themedRoomSandbox={flags:NHL_SB_SAFE,memoryLimit:1024*1024,totalSteps:0,stepsPerCall:1024*1024};

function installScripts(env,{global,levels,dungeonKeys}){
    const {services,transport,globals}=env;
    // Persistent script caches already have an alignment order.
    withLuaSource(env,'nhlib',source=>{
        const edited=source.replace(/^shuffle\(align\);?$/m,'');
        check(edited!==source,'Lua helper library version');
        return edited;
    },()=>{
        env.invoke('l_nhcore_init');
        transferCallbacks(env,global.scriptState.data);
        if(global.tutorial?.hungerWarningCompleted)transferTutorialWarning(env,true);
        const {questTextLoaded}=global.scriptState.data;
        if(questTextLoaded)
            check(env.invoke('load_questtext',0),'quest text unavailable');
        env.dungeonKeys=dungeonKeys;
        dungeonKeys.forEach((key,i)=>{
            const dungeon=global.dungeon.dungeons[key];
            if(!dungeon.themedRoomsAlignmentOrder)return;
            transport.scoped(()=>{
                const sandbox=transport.stackAlloc(16);
                for(const [index,limit] of Object.values(themedRoomSandbox).entries())
                    env.memory.view.setUint32(sandbox+index*4,limit,true);
                const lua=env.invoke('nhl_init',sandbox);
                check(lua && env.invoke('nhl_loadlua',lua,services.literal(dungeon.themedRooms)),'themed rooms '+dungeon.themedRooms);
                globals.gl.luathemes[i]=lua;
                // makerooms exits Lua. The opening pager runs after the first level.
                globals.iflags.in_lua=questTextLoaded && levels.length===1 ? 1 : 0;
            });
        });
    });
}

function installInactiveLevels(env,saved){
    const {globals,views}=env, {u}=globals;
    env.importedArrivalDefaults=new Map();
    env.livesnapLevels=new Map();
    for(const level of saved.levels){
        if(level===saved.currentLevel)continue;
        const {ledger}=level.identity;
        [u.uz.dnum,u.uz.dlevel]=nativeLevel(env,level.levelId);
        globals.svm.moves=BigInt(level.lastActiveMove);
        const actors=writeEntities(env,saved,level);
        const batch=saved.queues.get(level.levelId);
        importQueues(env,actors,batch);
        importLevel(env,level,actors);
        const file=env.invoke('create_levelfile',ledger,0);
        check(file,'cannot create inactive level file '+level.levelId);
        const nhfp=views.record('struct nh_file',env.address(file));
        try {
            env.invoke('bufon',nhfp.fd);
            nhfp.mode=WRITING | FREEING; // as in a level change
            // Preserve the imported VISITED bit while savelev stages the file.
            const info=globals.svl.level_info[ledger], {flags}=info;
            env.invoke('savelev',file,ledger);
            info.flags=flags;
        } finally { env.invoke('close_nhfile',file); }
        const {rememberedGlyph,lastSeenTerrain:seen}=level.map.memory;
        const memory={rememberedGlyph,lastSeenTerrain:seen?.includes(null) ? seen.map(terrain=>terrain ?? 'stone') : seen};
        const regions=structuredClone(level.entities.regions);
        for(const row of Object.values(regions ?? {}))row.monsterRosterCapacity=row.monstersInside?.length ?? 0;
        const cached={...level, map:{...level.map,memory}, entities:{...level.entities,regions},
            regionAllocationCapacity:level.ordering.regions?.length ?? 0};
        env.livesnapLevels.set(level.levelId,{level:cached,queues:batch});
    }
    globals.svm.moves=BigInt(saved.global.time.moves);
}

function applyOptions(flags,fields,values,fallback){
    if(!values && !fallback)return;
    for(const [name,field] of Object.entries(fields)){
        const value=values?.[name] ?? fallback?.[name];
        if(value!=null)flags[field]=Number(value);
    }
}

// Install independent parts before reconnecting pointers owned by them.
function installLivesnapCore(program,saved,resumeModuleLoad=false){
    const env=program.environment, {global,currentLevel}=saved;
    const savedExtensions=saved.presentation?.extensions??{}, {enabledModules}=saved;
    if(!resumeModuleLoad){
        initializeRuntime(env,saved);
        installMapDescriptions(env,saved.levels);
        env.livesnapGameId=global.identity.gameId;
        env.extensions?.selectFromMenu(enabledModules);
    }
    if(enabledModules.length){
        env.prepareExtensions?.();
        check(env.extensions?.installed,'extension host unavailable');
        installNativeTypes(env);
        env.extensions.restoreState(global.extensions?.[snap.modules]);
    }
    const {globals}=env;
    transferPlayer(env,globals,global);
    env.memory.view.setBigInt64(env.requireGlobal('ubirthday'),BigInt(Date.parse(global.time.birthDatetime)/1000),true);
    globals.svm.moves=BigInt(global.time.moves);
    globals.svc.context.ident=Number(global.identity.nextEntity);
    globals.svh.hackpid=env.services.getpid();
    globals.gl.locknum=global.gameplayFlags.debugMode?0:globals.sysopt.maxplayers;
    env.invoke('getlock');
    env.invoke('set_savefile_name',1);
    installScripts(env,saved);
    transferWorld(env,global);
    installInactiveLevels(env,saved);
    const actors=writeEntities(env,saved,currentLevel);
    importLevel(env,currentLevel,actors);
    transferHero(env,global.hero,actors);
    importQueues(env,actors,saved.queues.get(currentLevel.levelId));
    if(global.tutorial?.suspension)transferTutorialSuspension(env,global.tutorial.suspension,actors);
    const hero=globals.u;
    const classOrder=savedExtensions[snap.classOrder];
    const {ualign}=hero, {abuse}=ualign;
    if(classOrder){
        ualign.abuse=classOrder.abuse; // adj_erinys reads the difficulty from here.
        env.invoke('adj_erinys',classOrder.abuse);
        env.invoke('mkclass_aligned',S_PUDDING,0,A_LAWFUL); // No pudding is lawful. This only sorts the classes.
        ualign.abuse=abuse;
    }
    env.invoke('adj_erinys',abuse);
    globals.iflags.tux_penalty=Number(Boolean(
        global.hero.equipment.armor && global.player.role==='monk' && globals.gu.urole.spelarmr));
    Object.assign(globals.urealtime,{realtime:BigInt(global.time.realTimeSeconds),start_timing:env.invoke('getnow')});
    // level_finalize_topology clears script coordinate offsets for regular play.
    globals.gx.xstart=globals.gy.ystart=0;
    globals.gh.hero_seq=BigInt(global.identity.heroSequence);
    globals.svt.timer_id=BigInt(global.identity.nextTimer);
    // A live change of form would recalculate properties already supplied by the save.
    Object.assign(globals.gy.youmonst,{m_id:1,mnum:hero.umonnum,data:env.speciesAddress(hero.umonnum),cham:hero.mcham});
    env.invoke('reset_glyphmap',2);
    env.invoke('max_rank_sz');
    restoreLineOfSight(env,savedExtensions[snap.engulfedSight]);
    transferMap(env,currentLevel.map);
    Object.assign(globals.program_state,{something_worth_saving:1,beyond_savefile_load:1,in_moveloop:1});
    writeRng(env,global.rng);
    return actors;
}

// Derive line of sight without revealing terrain, actors or engravings.
function restoreLineOfSight(env,seesWhileEngulfed){
    const {a11y:notices,u:hero,program_state:state}=env.globals, {uswallow}=hero;
    env.invoke('vision_reset');
    state.restoring=1;
    notices.mon_notices_blocked++;
    if(seesWhileEngulfed)hero.uswallow=0;
    try { env.invoke('vision_recalc',0); }
    finally { notices.mon_notices_blocked--; state.restoring=0; hero.uswallow=uswallow; }
}

export function restoreLivesnap(program,saved,record,resumeModuleLoad=false){
    const env=program.environment;
    const actors=installLivesnapCore(program,saved,resumeModuleLoad);
    env.livesnapRuleset=structuredClone(record.game.manifest.ruleset);
    if(saved.mapClip)Object.assign(tty(env),{clipping:1},saved.mapClip);
    const {global,presentation}=saved, {gameplayFlags}=global, {globals}=env;
    const commands=writeOptions(env,gameplayFlags);
    const {iflags:flags,a11y:notices}=globals;
    env.memory.HEAPU8[env.requireGlobal('options.undo')]=Number(record.settings.historyEnabled);
    if(presentation)transferDisplayFlags(env,flags,presentation,true);
    const {toggles,messages,parsed,display}=menuToggles(env,global);
    const {[snap.mapOptions]:mapOptions,[snap.ttyOptions]:ttyOptions,[snap.displayedPower]:power,
        [snap.displayedGold]:gold,[snap.displayedBurden]:burden}=presentation?.extensions??{};
    applyOptions(flags,mapOptionFields,mapOptions,display);
    if(toggles || mapOptions){
        globals.go.opt_need_redraw=Number(!!mapOptions?.pendingRedraw);
        globals.go.opt_need_glyph_reset=Number(!!mapOptions?.pendingGlyphReset);
    }
    if(toggles?.sounds!=null)flags.sounds=Number(toggles.sounds);
    if(gameplayFlags.debugMode)applyOptions(flags,wizardOptionFields,undefined,toggles);
    const padding=ttyOptions?.nullPadding ?? toggles?.null;
    if(padding!=null)globals.flags.null=Number(padding);
    writeContext(env,global,actors,presentation,commands);
    delete env.levelAddresses;
    // The status window can still show older values than the saved hero has.
    if(gold!==undefined)env.restoringStatusGold=BigInt(gold.current);
    if(burden!==undefined)env.restoringStatusBurden=burden.current;
    const hasModules=saved.enabledModules.length, redrawn=presentation?.drawnGlyphs==null;
    if(hasModules && redrawn)env.restoreReflections();
    notices.mon_notices_blocked++;
    try {
        if(power)globals.u.uen=power.current;
        importPresentation(env,presentation,global,program.commandState.turn);
    } finally {
        delete env.restoringStatusGold;
        delete env.restoringStatusBurden;
        if(power)globals.u.uen=global.hero.energy.current;
        notices.mon_notices_blocked--;
    }
    if(redrawn){
        // A full redraw can remember hallucinated objects and advance display RNG.
        transferMap(env,saved.currentLevel.map);
        writeRng(env,global.rng);
    }
    env.restoreConfigOptions(undefined,toggles,parsed,presentation?.displayOptions?.statusConditions);
    env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]=Number(messages);
    if(hasModules && !redrawn)env.restoreReflections();
    env.invoke('nomux_capture_write_input_boundary');
    return program.terminal.frames.at(-1);
}
