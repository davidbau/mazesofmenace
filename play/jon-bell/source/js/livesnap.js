import * as C from './livesnap_codecs.js';
import * as R from './livesnap_level_records.js';
import { HERO } from './livesnap_hero.js';
import './livesnap_objects.js';
import * as Mon from './livesnap_monsters.js';
import * as Opt from './livesnap_options.js';
import * as Cmd from './livesnap_command_context.js';
import * as P from './livesnap_presentation.js';
import * as D from './livesnap_defaults.js';
import * as History from './livesnap_history.js';
import * as Tty from './livesnap_tty.js';
import { NH, game, listNodes, ext, types, idsOf } from './runtime.js';
import { ledger_no } from './dungeon.js';
import './isaac64.js';
import { role_init } from './role.js';
import { copy_you } from './game.js';
import * as Makemon from './makemon.js';
import * as Mklev from './mklev.js';
import * as Display from './display.js';
import { worn } from './worn.js';
import { is_weptool } from './mhitm.js';
import { adj_erinys } from './mon.js';
import * as Lua from './nhlua.js';
import './rumors.js';
import './oc_descr_data.js';
import { MKOBJ_OC_OPROP } from './nhlobj.js';
import { quest_text_loaded } from './nhlib.js';
import { light_chain } from './light.js';
import * as Worm from './worm.js';
import * as Region from './region.js';
import * as Dg from './livesnap_dungeon.js';
import * as K from './livesnap_knowledge_progress.js';
import * as L from './livesnap_level_entities.js';

// A level, in play or stored, as the bundle savelev() files: the current
// level's pieces are fields of `game`, a stored level's are in game.levelStore.
// Import counterpart (`importPortableSave()`): populates `game.levelStore` for all manifest.levels,
// extracts & deletes `current = ledger_no(game.u.uz)`, clears `LFILE_EXISTS` on `level_info[current]`,
// subtracts `stored.omoves` from each stored level's `stasis_until`, and installs `LEVEL_PIECES`,
// `_track`, `_engr_map`, `waterLevel.dec()`, `worms_rest_snapshot()`, `regions_rest_snapshot()` onto `game`.
const LEVEL_PIECES = ['level', 'stairs', 'fmon', 'fobj', 'ftrap', 'updest', 'dndest', 'exclusion_zones', 'billobjs'];
function collectActiveAndStoredLevels(current) {
    const views = new Map([...game.levelStore ?? []].map(([ledger, view]) => [ledger, { ...view, stored: true }]));
    views.set(current, {
        ...C.pick(game, LEVEL_PIECES), omoves: game.moves, track: game._track, engravings: Mklev._engr_map,
        worms: Worm.worms_save_snapshot(), regions: { ...Region.regions_save_snapshot(), current: true },
        timers: listNodes(game.gt?.timer_base), light_sources: listNodes(light_chain()),
    });
    if (!game._livesnapLevelOrder) return views;
    game._livesnapLevelOrder = [...new Set([...game._livesnapLevelOrder, ...views.keys()])].filter(l => views.has(l));
    return new Map(game._livesnapLevelOrder.map(l => [l, views.get(l)]));
}

// All five documents use the same format version. Only some carry a ruleset.
const header = kind => ({ format: `nethack-livesnap-${kind}-1`, schemaVersion: 1 });
const partRef = part => ({ partId: part.partId, format: part.format });

// Export owns entities first, writes parts in traversal order, then omits wire defaults.
export function exportPortableSave(config, topline) {
    const current = ledger_no(game.u.uz), currentLevel = `level:${current}`;
    const gameId = game._livesnapGameId ?? `game:${config.seed}:${config.datetime}`;
    const ctx = L.exportContext(gameId, current, collectActiveAndStoredLevels(current));
    const parts = { global: exportGlobalDocument(ctx) }, levels = [];
    for (const [ledger, view] of ctx.views) {
        const part = parts[`level:${ledger}`] = L.exportLevelEntitiesAndOrdering(ledger, view, ctx, header('level'), RULESET);
        levels.push({ levelId: part.partId, part: partRef(part), roomOrder: part.roomOrder });
    }
    // FIELDS.md 2.1: manifest.levels MUST be sorted lexicographically by levelId
    // ("level:10" before "level:2"), distinct from the numeric batch order above.
    levels.sort((a, b) => a.levelId < b.levelId ? -1 : 1);
    parts.presentation = Tty.presentationDocument(
        game.level, topline, parts.global.history, { ...ctx, part: currentLevel, wallSet: L.wallSet(game.u.uz) },
    );
    const moves = C.int64.enc(game.moves);
    const manifest = {
        ...header('manifest'), profile: 'continuous', ruleset: RULESET,
        gameId: ctx.gameId, generation: moves,
        checkpoint: { kind: 'top-level-command-boundary', moves, inputSequence: moves, turnSequence: moves },
        currentLevel, global: partRef(parts.global), levels,
        requirements: [
            ...values(parts).some(p => p.extensions?.[L.MAP_DESCRIPTIONS]) ? [L.MAP_DESCRIPTIONS] : [],
            // An opaque optional extension must not become a required capability.
            ...keys(parts.global.extensions).filter(
                key => key === D.MODULES || game._livesnapRequirements?.includes(key),
            ),
        ].sort(),
        presentation: partRef(parts.presentation),
    };
    const enabledJsModules = config.jsModules?.filter(m => game.ext.enabled.includes(m.id));
    const record = {
        format: SESSION_FORMAT,
        config: {
            tzOffset: 0, ...C.definedFields(withLaunchDefaults(config), MATCHED_CONFIG_KEYS),
            ...ext.loaded().length && { jsModules: enabledJsModules },
        },
        settings: { historyEnabled: game.iflags.undo !== false },
        game: { ...header('bundle'), manifest, parts },
    };
    Tty.preserveNativeText(record.game);
    record.game = D.applySchemaDefaults(record.game, 'omit');
    return record;
}

function validateLightSourceIds(global) {
    const nextLight = Number(global.identity?.nextLightSource ?? 0);
    for (const { $ref } of global.ordering?.lightSources ?? []) {
        const lightNumber = /\/light:(\d+)$/.exec($ref)?.[1];
        if (Number(lightNumber) >= nextLight) refuse('nextLightSource not above live light');
    }
}

const SQUEAKY_BOARD_MAX_NOTE_INDEX = 11;

const SESSION_FORMAT = 'mazes-phase2-session-3';
const MATCHED_CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
const withLaunchDefaults = config => ({ ...config, tzOffset: config?.tzOffset ?? 0, nethackrc: config?.nethackrc ?? '' });

// Preflight runs before the adapter closes the current session.
export function preflightEnvelopeAndConfigBeforeClose(record, config) {
    const { format, settings, config: savedConfig, game: bundle } = record ?? {};
    if (format !== SESSION_FORMAT) refuse(`not a ${SESSION_FORMAT} record`);
    if (typeof settings?.historyEnabled !== 'boolean') refuse('missing or invalid settings');
    if (typeof savedConfig?.datetime !== 'string' || !/^\d{14}$/.test(savedConfig.datetime))
        refuse('invalid datetime');
    const { global, presentation } = bundle?.parts ?? {};
    const ruleset = bundle?.manifest?.ruleset;
    if (!global || ruleset?.name !== RULESET.name
        || ruleset.variant !== RULESET.variant
        || !['5.0.0', '5.0.1'].includes(ruleset.version))
        refuse('unsupported ruleset');
    if (bundle.format !== 'nethack-livesnap-bundle-1') refuse('invalid bundle format');
    const levelParts = (bundle.manifest.levels ?? []).map(level => level.part?.partId);
    if (!levelParts.includes(bundle.manifest.currentLevel))
        refuse(`level part ${bundle.manifest.currentLevel} is missing`);
    for (const partId of levelParts) {
        if (!bundle.parts[partId]) refuse(`level part ${partId} is missing`);
        for (const { noteIndex } of values(bundle.parts[partId].entities?.traps ?? {})) {
            if (noteIndex === undefined) continue;
            if (!Number.isInteger(noteIndex) || noteIndex < 0
                || noteIndex > SQUEAKY_BOARD_MAX_NOTE_INDEX)
                refuse(`squeaky board noteIndex out of range 0..${SQUEAKY_BOARD_MAX_NOTE_INDEX}`);
        }
    }
    Mon.validatePortableWornMasks(bundle.parts);
    for (const id of global.ordering?.billObjects ?? []) {
        const shopkeeper = C.entityAt(bundle.parts, global.entities.objects[id]?.placement.shopkeeper);
        if (!shopkeeper?.extra.shopkeeper) refuse(`bill object ${id} has no shopkeeper`);
    }
    if (global.rng?.boundaryReseeding) refuse('boundary reseeding is not supported');
    const flags = global.gameplayFlags;
    P.validateRulesAndSymbols(flags, presentation?.displayOptions ?? {});
    Opt.validateCommandOverrides(flags);
    const launch = withLaunchDefaults(config), saved = withLaunchDefaults(savedConfig);
    for (const key of MATCHED_CONFIG_KEYS)
        if (saved[key] !== launch[key]) refuse(`launch setting ${key} differs from the record`);
    validateModules(savedConfig?.jsModules, global.extensions?.[D.MODULES], config?.jsModules ?? []);
    validateLightSourceIds(global);
}

const { values, keys, entries, fromEntries, assign } = Object;
const { refuse } = C;
// A settled command boundary becomes a portable bundle; Undo remains owned by the session.
const RULESET = C.registry.ruleset;
const MODULE_NAMESPACE_RE = /^[a-z][a-z0-9_]{1,31}$/;

function validateModules(savedSources, savedState, launchModules) {
    if (Array.isArray(savedSources) && !savedSources.length) refuse('empty jsModules must be omitted');
    if (Boolean(savedSources?.length) !== Boolean(savedState)) refuse('jsModules and modules extension disagree');
    const moduleSourceFingerprint = ({ id, entry, files }) => JSON.stringify([id, entry, entries(files ?? {}).sort()]);
    const launchSources = launchModules.map(moduleSourceFingerprint);
    let launchIdx = 0;
    for (const mod of savedSources ?? []) {
        const matchIndex = launchSources.indexOf(moduleSourceFingerprint(mod), launchIdx);
        if (matchIndex === -1) refuse(`module ${mod.id} is not configured as the record has it`);
        launchIdx = matchIndex + 1;
    }
    if (!savedState) return;
    const savedModules = savedState.modules ?? [];
    const savedIds = new Set(idsOf(savedModules));
    if (!savedIds.size) refuse('modules extension cannot be empty');
    if (savedModules.length !== savedSources.length) refuse('saved module identity or order differs');
    for (const id of keys(savedState.moduleState ?? {})) if (!savedIds.has(id)) refuse(`moduleState names unlisted module ${id}`);
    const savedNamespaces = new Set();
    for (let i = 0; i < savedModules.length; i++) {
        const { id, version, namespace } = savedModules[i];
        const meta = JSON.parse(savedSources[i].files['module.json']);
        if (savedSources[i].id !== id || meta.id !== id || meta.version !== version) refuse('saved module identity or order differs');
        if (namespace !== null && (typeof namespace !== 'string' || !MODULE_NAMESPACE_RE.test(namespace)))
            refuse(`invalid module namespace ${namespace}`);
        if (namespace) savedNamespaces.add(namespace);
        const state = savedState.moduleState?.[id];
        if (!state || typeof state !== 'object' || state.__host_enabled !== true) refuse(`module ${id} missing __host_enabled`);
        const { schema_version = version } = state;
        if (schema_version !== version) throw new TypeError(`extension ${id}: version ${schema_version} != ${version}`);
    }
    for (const list of [savedState.objectTypes, savedState.monsterTypes, savedState.artifactTypes]) {
        for (const entry of list ?? []) {
            const isModuleKey = typeof entry?.key === 'string' && entry.key.startsWith('mod:');
            const typeNamespace = isModuleKey ? entry.key.split(':')[1] : null;
            if (!typeNamespace || !savedNamespaces.has(typeNamespace))
                refuse(`type ${entry?.key} outside saved namespaces`);
        }
    }
}

function enabledModuleIdentities() {
    return ext.loaded().map(({ id, version, content }) => ({ id, version, namespace: content?.namespace ?? null }));
}
function modulesExtension() {
    const typeList = (table, like) => values(table).map(t => ({ key: C.moduleKey(t), ...like && { like: like.enc(t.like) } }));
    const modules = enabledModuleIdentities();
    return modules.length ? { [D.MODULES]: {
        modules,
        moduleState: structuredClone(game.ext.state),
        objectTypes: typeList(types.objects, C.objectKey), monsterTypes: typeList(types.monsters, C.monsterKey),
        artifactTypes: typeList(types.artifacts),
    } } : {};
}

const PM_MONK = 336, WEAPON_CLASS = 2;

// Decode over the bootstrap game; finish RNG, recall and tty state at its first prompt.
export async function importPortableSave(record) {
    const { manifest, parts } = D.applySchemaDefaults(record.game, 'restore');
    const { currentLevel, levels, gameId } = manifest;
    const { global, presentation } = parts;
    const { commandContext: commands, extensions, history, ordering } = global;
    const savedTty = presentation?.extensions?.[Tty.TTY_EXTENSION];
    // Restore byte strings before the field codecs see their Unicode values.
    if (!savedTty) Tty.restoreSplitText(parts);
    Tty.restoreNativeText({ manifest, parts }, savedTty);
    const modules = extensions?.[D.MODULES];
    const saved = modules?.modules ?? [];
    const loaded = enabledModuleIdentities();
    // Check the identity fields in launch order, regardless of JSON property order.
    if (saved.length !== loaded.length
        || saved.some((mod, i) =>
            keys(loaded[i]).some(key => mod[key] !== loaded[i][key])))
        refuse('saved module identity or order differs');
    const ctx = L.importContext(global, Opt.commandByName);

    // Restore global state and fill shared entity shells before relinking levels.
    game._livesnapGameId = gameId;
    game._livesnapRequirements = manifest.requirements;
    game._livesnapExtensions = structuredClone(fromEntries(entries(extensions ?? {}).filter(([key]) => key !== D.MODULES)));
    game.iflags.undo = record.settings?.historyEnabled !== false;
    Dg.restoreDungeonMetadata(ctx);
    for (const [key, tbl] of GLOBAL_TABLES) C.decode(tbl, game, global[key], ctx);
    const { u, iflags } = game;
    // Portable retravel memory supplies the executor target when travel is inactive.
    if (!global.hero.travelTarget && commands.rememberedTravelTarget)
        [u.tx, u.ty] = commands.rememberedTravelTarget;
    // restore.c: role_init() also sets Priest clerical light spell and resets `pl_character`
    // to the default masculine role name, so restore `global.player.characterCode` afterward
    // to preserve any post-polymorph sex-change name.
    role_init();   // restore.c rebuilds the role/race and borrowed pantheon from the saved flags
    game.pl_character = global.player.characterCode;
    // zap.c makewish defers only after getlin reports a gone terminal.
    if (game.context.resume_wish) iflags.term_gone = 1;
    adj_erinys(u.ualign.abuse);
    const [cachedOn, special] = savedTty?.tutorialAlignment
        ?? [commands.monsterAlignmentCacheMove, commands.monsterAlignmentCacheSpecialLevel];
    Makemon.align_shift_cache([Number(cachedOn), game._sp_levchn.find(lev => special && `level:${ledger_no(lev.dlevel)}` === special) ?? null]);
    for (const part of values(parts)) if (part.entities) L.restoreEntityRecords(part, ctx, parts);
    game.migrating_mons = C.monChain.dec(ordering.migratingMonsters, ctx);
    // The ordering array alone restores the follower chain. Placement marks followers on export.
    game.mydogs = C.monChain.dec(ordering.followersInTransit, ctx);
    Mklev._gm_migrating().migrating_objs = C.objChain.dec(ordering.migratingObjects, ctx);
    // The port reads punishment through both the global and hero worn-slot views.
    game.uball = u.uball;
    game.uchain = u.uchain;
    let activePart, activeMons, reflections, heroCell, heroMemory;
    restoreWornSlotExtrinsics();
    K.importKnowledge(ctx);
    restoreTutorialSuspension(global.tutorial, ctx);
    await activateCurrentLevelAndEntities();
    await restoreScriptCallbacks();
    await restorePresentationAndTty();
    restorePendingTravelAndClicklook();
    return finishImportAtPrompt;

    function restoreWornSlotExtrinsics() {
        // worn.c:setworn tracks worn items with oc_oprop == 0 in u.uprops[0].extrinsic.
        u.uprops[0] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
        for (const [mask, slot] of worn) {
            const owner = u[slot];
            if (owner && (mask & ~(Mon.W_SWAPWEP | Mon.W_QUIVER)) && !MKOBJ_OC_OPROP[owner.otyp]
                && (mask !== Mon.W_WEP || owner.oclass === WEAPON_CLASS || is_weptool(owner)))
                u.uprops[0].extrinsic |= mask;
        }
        // derivations.json rebuilds on import: `adj_erinys`, `align_shift_cache`, `tux_penalty` (Monk
        // body-armor penalty when wearing `u.uarm`), prize `nomerge = 1` (`mines_prize_oid`/`soko_prize_oid`),
        // off-map `_mapRemoved` (`MON_LIMBO|MON_DETACH` in `restoreLevelView()` and `u.usteed` below),
        // `iflags.purge_monsters`, `pending_terrain_effects`, `youmonst` template, and `place_wsegs()`.
        iflags.tux_penalty = !!(u.uarm && game.urole?.mnum === PM_MONK && game.urole.spelarmr);
        for (const oid of [game.context.achieveo?.mines_prize_oid, game.context.achieveo?.soko_prize_oid]) {
            const prize = oid > 0 && ctx.made.get(`object:${oid}`);
            if (prize) prize.nomerge = 1;
        }
    }

    async function activateCurrentLevelAndEntities() {
        // Activate the current level; the other views remain in numeric storage.
        // The manifest sorts level ids lexicographically. Preserve the supplied parts
        // order separately so moving the active level out of storage and back
        // does not silently reorder the next export.
        const views = new Map(keys(parts)
            .filter(id => levels.some(level => level.levelId === id))
            .map(id => [C.idNum(id), L.restoreLevelView(parts[id], ctx)]));
        game.levelStore = views;
        game._livesnapLevelOrder = [...views.keys()];
        // the current level leaves the store and becomes the level in play
        const current = ledger_no(u.uz);
        const view = views.get(current);
        views.delete(current);
        game.level_info[current].flags &= ~Dg.LFILE_EXISTS;   // do.c:1651: a level is filed when it is left
        for (const stored of views.values()) stored.level.flags.stasis_until -= stored.omoves;   // save.c:570
        Mklev.clear_level_structures();
        game.gx.xstart = game.gy.ystart = 0;    // mklev.c:1555 leaves the map origin zero; nhlobj.c:424 still reads it
        assign(game, C.pick(view, LEVEL_PIECES));
        assign(game._track, view.track);
        Mklev._engr_map.clear();
        for (const [positionKey, engr] of view.engravings) Mklev._engr_map.set(positionKey, engr);
        activePart = parts[currentLevel];
        if (activePart.waterLevel) R.waterLevel.dec(activePart.waterLevel);
        Worm.worms_rest_snapshot(view.worms);
        Region.regions_rest_snapshot(view.regions, 0, true);
        activeMons = listNodes(game.fmon, 'nmon');
        for (const mon of activeMons)
            if (L.onLevelWormNumber(mon)) await Worm.place_wsegs(mon, null);
        iflags.purge_monsters = activeMons.filter(mon =>
            (mon.mstate & Mon.MON_DETACH) && mon.mhp <= 0).length;
        const NONFLYER_VS_LIQUID = 268435456, CAN_DROWN_VS_LIQUID = 536870912;
        const liquidMask = NONFLYER_VS_LIQUID | CAN_DROWN_VS_LIQUID;
        game.pending_terrain_effects = activeMons.reduce(
            (mask, mon) => mask | (mon.mstate & liquidMask), 0);
        L.restoreTimerQueueAndLightSourceOrder(parts, views, currentLevel, ctx);
        // derivations.json monster-template-from-species, for the hero's current form
        const mnum = u.umonnum;
        assign(game.youmonst, { mnum, data_mndx: mnum, data: Makemon.permonstTemplate(mnum) });
    }

    async function restoreScriptCallbacks() {
        // Restore Lua callbacks and presentation options before redrawing.
        // 11.5: each registered callback is the tutorial's one Lua function for that event (dat/nhlib.lua)
        const script = global.scriptState.data;
        game.nhcore_call_available[NHCORE_ENTER_TUTORIAL] = game.nhcore_call_available[NHCORE_LEAVE_TUTORIAL]
            = script.tutorialTransitionAvailable;
        for (const [i, [name, , luaFunction]] of TUTORIAL_LUA_CALLBACKS.entries()) {
            const enabled = !!script.callbacks[name].length;
            if (!!game.nhcb_counts[i] !== enabled) await Lua.nhl_callback(Lua.nhcb_name[i], luaFunction, !enabled);
        }
        if (modules) ext.restore(modules.moduleState);
        game.context.move = 0;   // allmain.c:94 moveloop_preamble(): no time passes before the first command
        game.program_state.resumed_at_prompt = true;   // nor is the map redrawn for it (allmain.js faithful_input_redraw)
        game._ff_sanity_done = true;   // pre-prompt sanity check already ran before the checkpoint
        K.restoreFruits(global.staticOverlays);
    }

    async function restorePresentationAndTty() {
        const { mapWindow, displayOptions, statusTimeShown, messageWindow } = presentation ?? {};
        const drawnGlyphs = presentation?.drawnGlyphs || null;
        const colors = iflags.customcolors !== false, symbols = iflags.customsymbols !== false;
        const statusLines = iflags.wc2_statuslines ?? 2;
        if (mapWindow) C.decode(P.MAP_WINDOW, game, mapWindow, ctx);
        if (displayOptions) C.decode(P.DISPLAY_OPTIONS, game, displayOptions, ctx);
        if (statusLines !== (iflags.wc2_statuslines ?? 2)) Display.newclipping();
        // Reuse the saved viewport before docrt parks the import cursor on the hero.
        const ttyFields = savedTty?.fields;
        if (ttyFields) for (const key of ['_ttyClipY', '_ttyClipYmax', '_dfr_pre_msg', '_dfr_post_msg'])
            if (key in ttyFields) game[key] = ttyFields[key];
        // Sync aliased color flag and drop stale bootstrap terrain status before redraw.
        iflags.use_color = iflags.wc_color !== false;
        delete game._gm_use_color;
        delete iflags._blTerrain;
        const RESET_TERRAIN_TYPE = 37;
        iflags.terrain_typ = RESET_TERRAIN_TYPE;
        // the top line's and the status lines' own bookkeeping (display.js, botl.js) is still the newly built game's
        for (const key of keys(game)) if (/^_(topl|prevmsg|more|botl|bl[A-Z]|status)/.test(key)) delete game[key];

        await Tty.redrawWithoutLearning(ctx, activeMons, colors, symbols, savedTty, K.importKnowledge);
        // Supplied drawn glyphs already resolve reflections, including
        // hallucinations. Suspend live overlays through the first input paint
        // to avoid resolving the same reflection twice.
        reflections = !savedTty && drawnGlyphs !== null && structuredClone(game.ext.reflect);
        if (reflections) game.ext.reflect = {};
        // Keep terrain announcements suppressed for both the saved glyphs
        // and the later restoration of the private buffer.
        Tty.paintWithoutTerrainAnnouncements(() => L.restoreMapMemoryAndDrawnGlyphs(game.level, activePart.map,
            drawnGlyphs, { ...ctx, wallSet: L.wallSet(game.u.uz) }));
        heroCell = game.level.at(game.u.ux, game.u.uy);
        heroMemory = heroCell?.remembered_glyph;
        // Public object glyphs name the prototype; own saves retain module memory separately.
        for (const [part, cellIndex, id] of savedTty?.moduleMemory ?? []) {
            const level = part === currentLevel ? game.level : game.levelStore.get(C.idNum(part))?.level;
            const [x, y] = C.cellXY(cellIndex);
            const loc = level?.locations[x]?.[y];
            if (loc?.remembered_glyph) loc.remembered_glyph.mod_id = id;
        }
        if (statusTimeShown != null) await Tty.showStatusTime(Number(statusTimeShown));
        History.restoreMessageHistory(history, messageWindow, savedTty?.checkpointDisplaced);
    }

    function restorePendingTravelAndClicklook() {
        const repeat = commands.repeatCommand[0]?.command;
        // Self-travel leaves inspection in travel mode until another picker
        // clears it. Use the last recorded travel exchange when no target remains.
        if (!savedTty && !commands.rememberedTravelTarget
            && [...history.messages, history.pendingMessage].findLast(m =>
                m?.text === 'You are already here.' || m?.text.startsWith('Where do you want to travel to?')
            )?.text === 'You are already here.')
            game.iflags.getloc_travelmode = true;
        // A queued clicklook used getdir's displacement unless the here menu
        // could offer Look at map symbol too. No turn passed before this prompt.
        const { ux, uy, dx, dy } = game.u;
        if (repeat === 'clicklook'
            && !NH.Upolyd(game.u) && Display.glyph_matches_hero_at(ux, uy))
            game.clicklook_cc = { x: ux + dx, y: uy + dy };
        const { pendingToplineMove = null, transferLanding } = savedTty ?? {};
        // A standing message's move is not the resumable action's fallback clock.
        if (Cmd.resumableCommandWork(game)) game._topl_move = pendingToplineMove;
        if (transferLanding) game.ext.transfer = structuredClone(transferLanding);
    }

    // Input housekeeping can file the standing message and draw again.
    // Wait for it before setting recall offsets, RNG streams and tty paint.
    // Undo can revisit this boundary, so each call needs fresh mutable data.
    function finishImportAtPrompt() {
        if (game._pendingDeleted) {
            game.objs_deleted = C.linkList(game._pendingDeleted, 'nobj');
            delete game._pendingDeleted;
        }
        if (reflections) game.ext.reflect = structuredClone(reflections);
        // An underwater redraw leaves vision pending; its look re-rolls a hallucinated memory here.
        if (heroCell) heroCell.remembered_glyph = heroMemory;
        const PENDING_AT_FULL_OFFSET = -2;
        const pending = history.pendingMessage, len = game._msg_history.length, recallOffset = history.messageRecallOffset;
        if (recallOffset) assign(game, {
            _prevmsg_next: pending && recallOffset === len ? PENDING_AT_FULL_OFFSET : len - Number(!!pending) - recallOffset,
            _prevmsg_history_length: len, _prevmsg_combo: recallOffset,
            _prevmsg_emptyTopl: !pending, _prevmsg_cycleEmpty: !pending, _prevmsg_emptyLen: len,
        });
        Dg.restorePrng(global.rng);
        if (savedTty) return Tty.restorePrivateTty(savedTty, history, len, ctx);

        // Portable-only import keeps the redraw. It populated just one
        // status bank. Seed both so the next HP or Pw drop compares correctly.
        for (const slots of values(game._blPctSlots ?? {})) slots.fill(slots[0] || slots[1]);
    }
}

const NHCORE_ENTER_TUTORIAL = 5, NHCORE_LEAVE_TUTORIAL = 6;
const TUTORIAL_LUA_CALLBACKS = [
    ['commandBefore', 'tutorial command filter', 'tutorial_cmd_before'],
    ['levelEnter', 'tutorial enter', 'tutorial_enter'],
    ['levelLeave', 'tutorial leave', 'tutorial_leave'],
    ['endTurn', 'tutorial turn', 'tutorial_turn'],
];

/** Make newgame() build the record's character without asking anything. */
export function prepareSavedCharacterWithoutPrompts(record) {
    const { player } = record.game.parts.global;
    C.decode(Opt.PLAYER.filter(([name]) => ['role', 'race', 'initialGender'].includes(name)), game, player, { game });
    // Keep matching launch bytes in case the 31-byte limit split a UTF-8 character.
    if (String(C.nativeText.enc(game.plname)) !== player.name) game.plname = C.nativeText.dec(player.name);
    game.flags.initalign = C.enums.alignment.findIndex(e => e.key === player.alignment);
    game.tutorial_set_in_config = true;
    const savedIds = idsOf(record.config.jsModules ?? []);
    game.ext.enabled = idsOf(ext.list()).filter(id => savedIds.includes(id));
}

const GLOBAL_TABLES = [
    ['identity', Opt.IDENTITY], ['time', Opt.TIME], ['player', Opt.PLAYER],
    ['gameplayFlags', Opt.GAMEPLAY_FLAGS], ['hero', HERO], ['commandContext', Cmd.COMMAND_CONTEXT],
];

const upstreamScriptState = () => ({ kind: 'upstream-5.0.0',
    data: {
        callbacks: C.mapEntries(TUTORIAL_LUA_CALLBACKS, ([name, key], i) => [name, game.nhcb_counts?.[i] ? [key] : []]),
        tutorialTransitionAvailable: !!game.nhcore_call_available?.[NHCORE_ENTER_TUTORIAL],
        questTextLoaded: quest_text_loaded(),
    },
});

// Preserve an imported gameId across exports. A new game derives one
// from the launch seed and time. Lua has a reserved stream on the wire,
// while only core and display consume random numbers during play.
function exportGlobalDocument(ctx) {
    const tables = C.mapEntries(GLOBAL_TABLES, ([key, tbl]) => [key, C.encode(tbl, game, ctx)]);
    return {
        ...header('global'), ruleset: RULESET, partId: 'global',
        ...tables, identity: { gameId: ctx.gameId, ...tables.identity },
        rng: Dg.exportPortablePrngStreams(),
        tutorial: exportTutorialState(ctx), dungeon: Dg.exportDungeonState(ctx), knowledge: K.exportKnowledgeState(ctx),
        progress: K.exportProgress(ctx), staticOverlays: K.exportStaticOverlays(),
        scriptState: upstreamScriptState(), history: History.exportMessageHistory(ctx),
        entities: {
            ...L.ownedEntities(ctx),
            timers: C.keyRecordsById(ctx.timers), lightSources: C.keyRecordsById(L.lightSourcesForPart(ctx)),
        },
        ordering: {
            migratingMonsters: C.monChain.enc(game.migrating_mons), migratingObjects: C.objChain.enc(game.migrating_objs),
            billObjects: ctx.billObjects, followersInTransit: C.monChain.enc(game.mydogs),
            lightSources: ctx.lights.map(l => ({ $ref: `${l.part === 'global' ? '' : l.part}#/entities/lightSources/${l.record.id}` })),
        },
        scheduler: { timerQueue: idsOf(ctx.timers) },
        extensions: { ...game._livesnapExtensions, ...modulesExtension() },
    };
}

const W_ARM = 1;

/** The suspended ordinary game shares the active game's entity registry. */
const suspendedRealGame = () => ({ ...game, u: copy_you(game.gg.gmst_ubak ?? game.u), invent: game.gg.gmst_invent,
    spl_book: game.gg.gmst_spl_book, context: { travel: false }, unweapon: false, youmonst: { cham: -1 } });
function exportTutorialState(ctx) {
    const gg = game.gg;
    let suspension = null;
    if (gg.gmst_stored) {
        const parked = suspendedRealGame(), suspendedFreePlacementInv = listNodes(parked.invent, 'nobj');
        const isEmbeddedSkin = o => (o.owornmask & (W_ARM | Mon.I_SPECIAL)) === (W_ARM | Mon.I_SPECIAL);
        parked.u.uskin = suspendedFreePlacementInv.find(isEmbeddedSkin) ?? null;
        for (const [mask, slot] of worn)
            parked.u[slot] = suspendedFreePlacementInv.find(o => (o.owornmask & mask) && !(slot === 'uarm' && isEmbeddedSkin(o))) ?? null;
        suspension = { moves: C.int64.enc(gg.gmst_moves), hero: C.encode(HERO, parked, { ...ctx, game: parked }),
            objectDiscoveries: K.discoveryOrder(gg.gmst_disco), monsterVitality: K.vitality.enc(gg.gmst_mvitals, ctx),
            eggKnowledge: K.eggKnowledge(gg.gmst_mvitals) };
    }
    return { hungerWarningCompleted: Lua.tutorial_hunger_completed(), suspension };
}
function restoreTutorialSuspension(tutorial, ctx) {
    Lua.tutorial_hunger_completed(tutorial.hungerWarningCompleted);
    const saved = tutorial.suspension;
    if (!saved) {
        game.gg.gmst_stored = false;
        game.gg.gmst_invent = null;
        return;
    }
    const parked = suspendedRealGame();
    C.decode(HERO, parked, saved.hero, { ...ctx, game: parked });
    assign(game.gg, { gmst_stored: true, gmst_moves: Number(saved.moves), gmst_ubak: copy_you(parked.u),
        gmst_invent: parked.invent, gmst_spl_book: parked.spl_book, gmst_disco: K.discoveries(saved.objectDiscoveries),
        gmst_mvitals: K.vitality.dec(saved.monsterVitality ?? {}, ctx, saved.eggKnowledge) });
}
