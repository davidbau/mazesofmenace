import { withLuaSource } from './extension-dungeon.js';
import { closed, sameModule, isObject as object } from './extension-loader.js';
import { installPendingTransfer } from './extension-travel.js';
import { transferTutorialWarning } from './livesnap-tutorial-warning.js';
import { transferTutorialSuspension } from './livesnap-tutorial.js';
import { writeBubbles } from './livesnap-bubbles.js';
import { rect, transferPendingRegions, writeRegions } from './livesnap-regions.js';
import { transferCallbacks } from './livesnap-callbacks.js';
import { installNativeTypes } from './extension-types.js';
import { installMapDescriptions } from './map-descriptions.js';
import { tty, defs, snap, invalid, writeRng, nativeLevel } from './livesnap-state.js';
import { transferFeatures, transferMap } from './livesnap-level.js';
import { transferHero } from './livesnap-hero.js';
import { initialThreeLineClip, transferDisplayFlags, writePresentation } from './livesnap-presentation.js';
import { menuToggles, writeCrashOptions, wizardOptionFields, writeOptions, mapOptionFields } from './livesnap-options.js';
import { writeContext } from './livesnap-context.js';
import { transferPlayer, transferWorld } from './livesnap-world.js';
import { check, documentChecks, supportedExtensions } from './livesnap-validation.js';
import { installQueues, queueBatches } from './livesnap-queues.js';
import { writeEntities } from './livesnap-entities.js';

// Validate the portable envelope before allocating a game or opening a file.
const own = Object.hasOwn;
export function validateLivesnap(record, config = record?.config, {ownedLevels = false, documents} = {}) {
    check(closed(record, ['format', 'config', 'settings', 'game']) &&
        record.format === 'mazes-phase2-session-3', 'session envelope');
    const saved = record.config;
    const optional=['unix_username','configfile_path'];
    check(closed(saved, ['seed','datetime','tzOffset','nethackrc'], [...optional,'jsModules']), 'saved config');
    check(object(config), 'launch config');
    for (const name of ['seed','tzOffset','datetime','nethackrc',...optional]) {
        const value=saved[name], offset=name==='tzOffset';
        if (offset || name==='seed') check(Number.isSafeInteger(value),'launch settings');
        else if (own(saved,name)) check(typeof value==='string',name);
        check(value===(offset ? config[name]??0 : config[name]), 'launch mismatch for ' + name);
    }
    check(/^\d{14}$/.test(saved.datetime),'launch settings');
    check(!own(saved, 'jsModules') || (Array.isArray(saved.jsModules) && saved.jsModules.length > 0),
        'empty saved module list');
    const installed = config.jsModules ?? [];
    check(Array.isArray(installed), 'configured modules');
    let next = 0;
    const enabledIds = new Set();
    for (const mod of saved.jsModules ?? []) {
        check(closed(mod, ['id','entry','files']) && typeof mod.id === 'string' &&
            typeof mod.entry === 'string' && !enabledIds.has(mod.id), 'saved module identity');
        enabledIds.add(mod.id);
        while (next < installed.length && installed[next]?.id !== mod.id) next++;
        check(sameModule(installed[next++], mod), 'missing, reordered or changed module ' + mod.id);
    }
    check(closed(record.settings, ['historyEnabled']) &&
        typeof record.settings.historyEnabled === 'boolean', 'history setting');
    const { game } = record;
    check(closed(game, defs.bundle.required) &&
        game.format === 'nethack-livesnap-bundle-1' && game.schemaVersion === 1, 'game bundle');
    const { manifest } = game;
    // Direct callers retain their input. The adapter already owns its copy.
    const parts = ownedLevels ? game.parts : structuredClone(game.parts);
    check(object(parts), 'parts');
    const schema = documentChecks(parts.global);
    if (!schema.manifest(manifest)) invalid('schema for manifest');
    function part(ref, id, validate) {
        const value = parts[id];
        check(ref.partId === id && value?.partId === id && value.format === ref.format, 'part ' + id);
        // Only private replay checkpoints can reuse a previously validated level.
        const cache = validate === schema.levelDocument && documents?.get(value);
        if (cache?.schema !== validate) {
            if (!validate(value)) invalid('schema for ' + id);
            if (cache) cache.schema = validate;
        }
        return value;
    }
    const global = part(manifest.global, 'global', schema.globalDocument);
    const levels = manifest.levels.map(({ levelId, part: ref }) => part(ref, levelId, schema.levelDocument));
    const presentation = own(manifest, 'presentation')
        ? part(manifest.presentation, 'presentation', schema.presentationDocument) : undefined;
    // Other ports' extensions are opaque unless the manifest requires them (FIELDS.md 4.1.1).
    for (const key of manifest.requirements ?? [])
        if (!supportedExtensions.has(key)) invalid('unsupported extension ' + key);
    // Dungeon numbers follow the ledger, independent of member order.
    const {dungeons} = global.dungeon;
    const dungeonKeys = Object.keys(dungeons).sort((a,b) => dungeons[a].ledgerStart - dungeons[b].ledgerStart);
    const {currentLevel} = manifest;
    const queues = queueBatches(parts, levels, currentLevel);
    return { config, queues, documents, dungeonKeys, enabledModules:[...enabledIds], global, levels,
        currentLevel: parts[currentLevel], presentation, mapClip:presentation?.extensions?.[snap.ttyMap]?.viewport };
}

function initializeRuntime(env, saved) {
    const {displayOptions,extensions}=saved.presentation??{};
    const {messageHistoryLimit}=saved.global.gameplayFlags;
    const {services,transport} = env, G=env.globals;
    transport.scoped(() => {
        const argv = transport.stackAlloc(16), argc = transport.stackAlloc(4);
        transport.storePointer(argv,services.literal('nethack'));
        transport.storePointer(argv+8,0);
        transport.storeInt(argc,1);
        env.invoke('early_init', 1,argv);
        G.gh.hname=transport.pointer(argv);
        env.invoke('choose_windows', services.literal('tty'));
        env.restoringConfig = true;
        try { env.invoke('initoptions'); } finally {
            delete env.restoringConfig;
        }
        env.invoke('rng_log_init');
        // The tty windows and level glyph map initialize before presentation restore.
        const flags=G.iflags;
        flags.msg_history=messageHistoryLimit;
        const statusLines=displayOptions?.statusLines==='three'?3:2;
        // Selecting three lines during play clips the 80x24 tty to 20 map rows.
        // cliparound(hero) fixes the origin at either edge. Between them, a
        // stock record cannot distinguish prior scrolling from the initial origin.
        env.implicitOverlapRow=!extensions?.[snap.overlapRow];
        env.implicitThreeLineClip=statusLines===3 && flags.wc2_statuslines!==3
            && env.implicitOverlapRow && !extensions?.[snap.ttyMap];
        if (env.implicitThreeLineClip) saved.mapClip=initialThreeLineClip(saved.global.hero.position[1]);
        flags.wc2_statuslines=statusLines;
        flags.wc_color=Number(displayOptions?.useColor??true);
        env.invoke('tty_init_nhwindows', argc,argv);
    });
    env.invoke('vision_init');
    env.invoke('init_sound_disp_gamewindows');
}

function installLevel(env, wire, actors) {
    const G = env.globals;
    writeBubbles(env,wire);
    const deferred = writeRegions(env,wire);
    transferMap(env,wire.map);
    transferFeatures(env,wire,actors);
    for (const [target,source] of [[G.svu.updest,wire.arrival.upDestination],[G.svd.dndest,wire.arrival.downDestination]]) {
        rect(target,'',source?.area??{}); rect(target,'n',source?.exclusionArea??{});
        if (source == null) env.importedArrivalDefaults.set(wire.levelId,wire.arrival);
    }
    return deferred;
}

function installScripts(env, {global,levels,dungeonKeys}) {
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
        if (questTextLoaded)
            check(env.invoke('load_questtext', 0),'quest text unavailable');
        env.dungeonKeys=dungeonKeys;
        dungeonKeys.forEach((key,i)=>{
            const d=global.dungeon.dungeons[key];
            if (!d.themedRoomsAlignmentOrder) return;
            transport.scoped(()=>{
                const sbi=transport.stackAlloc(16);
                for (const [n,value] of [0x80000000,1048576,0,1048576].entries())
                    env.memory.view.setUint32(sbi+n*4,value,true);
                const L=env.invoke('nhl_init', sbi);
                check(L && env.invoke('nhl_loadlua', L,services.literal(d.themedRooms)),'themed rooms '+d.themedRooms);
                globals.gl.luathemes[i]=L;
                // makerooms exits Lua. The opening pager runs after the first level.
                globals.iflags.in_lua=questTextLoaded && levels.length===1 ? 1 : 0;
            });
        });
    });
}

function installInactiveLevels(env,saved) {
    const G=env.globals,u=G.u,V=env.views;
    env.importedArrivalDefaults=new Map();
    env.livesnapLevels=new Map();
    for (const level of saved.levels) {
        if (level===saved.currentLevel) continue;
        const ledger=level.identity.ledger;
        [u.uz.dnum,u.uz.dlevel]=nativeLevel(env,level.levelId);
        G.svm.moves=BigInt(level.lastActiveMove);
        const actors=writeEntities(env,saved,level);
        const batch=saved.queues.get(level.levelId);
        installQueues(env,actors,batch);
        installLevel(env,level,actors);
        const file=env.invoke('create_levelfile', ledger,0);
        check(file,'cannot create inactive level file '+level.levelId);
        const nhfp=V.record('struct nh_file',env.address(file));
        try {
            env.invoke('bufon', nhfp.fd);
            nhfp.mode=6; // WRITING | FREEING, as in a level change
            // Preserve the imported VISITED bit while savelev stages the file.
            const info=G.svl.level_info[ledger], flags=info.flags;
            env.invoke('savelev', file,ledger);
            info.flags=flags;
        } finally { env.invoke('close_nhfile', file); }
        // Private checkpoints already store level-file counts and memory columns.
        // Keep the parsed document identity so later exports reuse its JSON.
        let cached = level;
        if (!saved.documents?.has(level)) {
            const {rememberedGlyph,lastSeenTerrain:seen} = level.map.memory;
            const memory = {rememberedGlyph,lastSeenTerrain:seen?.includes(null) ? seen.map(t => t ?? 'stone') : seen};
            const regions = structuredClone(level.entities.regions);
            for (const row of Object.values(regions ?? {})) row.monsterRosterCapacity = row.monstersInside?.length ?? 0;
            cached = {...level, map:{...level.map,memory}, entities:{...level.entities,regions},
                regionAllocationCapacity:level.ordering.regions?.length ?? 0};
        }
        env.livesnapLevels.set(level.levelId,{level:cached,queues:batch});
    }
    G.svm.moves=BigInt(saved.global.time.moves);
}

function applyOptions(flags,fields,values,fallback) {
    if (!values && !fallback) return;
    for (const [name,field] of Object.entries(fields)) {
        const value=values?.[name] ?? fallback?.[name];
        if (value!=null) flags[field]=Number(value);
    }
}

// Install independent parts before reconnecting pointers owned by them.
export function installLivesnapCore(program, saved, resumeModuleLoad = false) {
    const env=program.environment, {global,currentLevel}=saved;
    const ext=global.extensions??{},moduleState=ext[snap.modules];
    const ids=saved.enabledModules;
    if (!resumeModuleLoad) {
        initializeRuntime(env,saved);
        installMapDescriptions(env,saved.levels);
        env.livesnapGameId=global.identity.gameId;
        env.extensions?.selectFromMenu(ids);
    }
    if(ids.length){
        env.prepareExtensions?.();
        check(env.extensions?.installed,'extension host unavailable');
        installNativeTypes(env);
        env.extensions.restoreState(moduleState);
    }
    const G=env.globals;
    transferPlayer(env,G,global);
    env.memory.view.setBigInt64(env.requireGlobal('ubirthday'),BigInt(Date.parse(global.time.birthDatetime)/1000),true);
    G.svm.moves = BigInt(global.time.moves);
    G.svc.context.ident = Number(global.identity.nextEntity);
    G.svh.hackpid=env.services.getpid();
    G.gl.locknum=global.gameplayFlags.debugMode?0:G.sysopt.maxplayers;
    env.invoke('getlock');
    env.invoke('set_savefile_name', 1);
    installScripts(env,saved);
    transferWorld(env,global);
    installInactiveLevels(env,saved);
    const actors=writeEntities(env,saved,currentLevel);
    const deferred = installLevel(env,currentLevel,actors);
    transferHero(env,global.hero,actors);
    installQueues(env,actors,saved.queues.get(currentLevel.levelId));
    if (ext[snap.pendingRegions]) transferPendingRegions(env,G,ext[snap.pendingRegions]);
    if (ext[snap.transfer]) installPendingTransfer(env, ext[snap.transfer]);
    if(global.tutorial?.suspension)transferTutorialSuspension(env,global.tutorial.suspension,actors);
    const hero=G.u;
    env.invoke('adj_erinys', hero.ualign.abuse);
    const state=G.program_state;
    G.iflags.tux_penalty=Number(Boolean(
        global.hero.equipment.armor && global.player.role==='monk' && G.gu.urole.spelarmr));
    const clock=G.urealtime;
    clock.realtime=BigInt(global.time.realTimeSeconds);
    clock.start_timing=env.invoke('getnow');
    // level_finalize_topology clears script coordinate offsets for regular play.
    G.gx.xstart=G.gy.ystart=0;
    G.gh.hero_seq=BigInt(global.identity.heroSequence);
    G.svt.timer_id=BigInt(global.identity.nextTimer);
    // A live change of form would recalculate properties already supplied by the save.
    const monster=G.gy.youmonst;
    monster.m_id=1;
    monster.mnum=hero.umonnum;
    monster.data=env.speciesAddress(hero.umonnum);
    monster.cham=hero.mcham;
    env.invoke('reset_glyphmap', 2);
    env.invoke('max_rank_sz');
    // Rebuild the last view, then install later blockers without redrawing it.
    env.invoke('vision_reset');
    // Derive line of sight without revealing terrain, actors or engravings.
    const notices=G.a11y;
    state.restoring=1;
    notices.mon_notices_blocked++;
    try { env.invoke('vision_recalc', 0); }
    finally { notices.mon_notices_blocked--; state.restoring=0; }
    for (const cloud of deferred) {
        cloud.visible = 1;
        for (const r of cloud.rects)
            for (let x=Math.max(1,r.lx); x<=Math.min(79,r.hx); x++)
                for (let y=Math.max(0,r.ly); y<=Math.min(20,r.hy); y++)
                    env.invoke('block_point', x,y);
    }
    transferMap(env,currentLevel.map);
    state.something_worth_saving=1;
    state.beyond_savefile_load=1;
    state.in_moveloop=1;
    writeRng(env,global.rng);
    return actors;
}

export function restoreLivesnap(program,saved,record,resumeModuleLoad=false) {
    const env=program.environment;
    const actors=installLivesnapCore(program,saved,resumeModuleLoad);
    env.livesnapRuleset=structuredClone(record.game.manifest.ruleset);
    if(saved.mapClip)Object.assign(tty(env),{clipping:1},saved.mapClip);
    const {global,presentation}=saved, {extensions:ext={},gameplayFlags}=global, G=env.globals;
    const command=writeOptions(env,gameplayFlags,ext);
    const flags=G.iflags;
    env.memory.HEAPU8[env.requireGlobal('options.undo')]=Number(record.settings.historyEnabled);
    transferDisplayFlags(env,flags,presentation,true);
    const {toggles,messages,parsed,display}=menuToggles(env,global);
    const visual=key=>presentation?.extensions?.[key] ?? ext[key];
    const map=visual(snap.mapOptions);
    applyOptions(flags,mapOptionFields,map,display);
    if (toggles || map) {
        G.go.opt_need_redraw=Number(!!map?.pendingRedraw);
        G.go.opt_need_glyph_reset=Number(!!map?.pendingGlyphReset);
    }
    if(toggles?.sounds!=null && !ext[snap.soundOption])flags.sounds=Number(toggles.sounds);
    if(gameplayFlags.debugMode)
        applyOptions(flags,wizardOptionFields,ext[snap.wizardOptions],toggles);
    if(ext[snap.crashOptions])writeCrashOptions(env,ext[snap.crashOptions]);
    const padding=visual(snap.ttyOptions)?.nullPadding ?? toggles?.null;
    if(padding!=null)G.flags.null=Number(padding);
    writeContext(env,global,actors,presentation,command);
    delete env.levelAddresses;
    const notices=G.a11y;
    const {[snap.displayedPower]:power,[snap.displayedGold]:gold}=presentation?.extensions??{};
    if (gold!==undefined) env.restoringStatusGold=BigInt(gold.current);
    notices.mon_notices_blocked++;
    try {
        if (power) G.u.uen=power.current;
        writePresentation(env,presentation,global,program.commandState.turn);
    } finally {
        delete env.restoringStatusGold;
        if (power) G.u.uen=global.hero.energy.current;
        notices.mon_notices_blocked--;
    }
    if (presentation?.drawnGlyphs == null) {
        // A full redraw can remember hallucinated objects and advance display RNG.
        transferMap(env,saved.currentLevel.map);
        writeRng(env,global.rng);
    }
    const configured=ext[snap.configOptions];
    env.restoreConfigOptions(configured?.names, toggles, parsed || configured?.parsed, presentation?.displayOptions?.statusConditions);
    if (configured?.initial!==undefined) G.go.opt_initial=Number(configured.initial);
    env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]=Number(configured?.messages ?? messages);
    env.invoke('nomux_capture_write_input_boundary');
    if (saved.enabledModules.length) env.restoreReflections(undefined,saved.currentLevel.extensions?.[snap.reflection]);
    return program.terminal.frames.at(-1);
}
