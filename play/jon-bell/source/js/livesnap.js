import {
    encode, decode, members, linkList, enums, registry, int64, nativeText, optionalText, ledgerLevel, dungeonName, point,
    chain, objChain, monChain, monsterRef, entityId, objectType, objectSlot, objectKey, monsterKey, artifactKey, moduleKey,
    terrain, vocabulary, mapEntries, idNum, refPart, cellXY, pick, definedFields, jsonEqual, forEachCell,
} from './livesnap_codecs.js';
import { HERO } from './livesnap_hero.js';
import { object } from './livesnap_objects.js';
import { MONSTER, MONSTER_SHELL, levelAddress, restoreMonster } from './livesnap_monsters.js';
import {
    ARTIFACT, BRANCH, DUNGEON, DUNGEON_NUMBERS, ENGRAVING, HERO_TRACK, KILLER, LEVEL_ANCHORS, LEVEL_FLAGS, LEVEL_MEMORY,
    LEVEL_MEMORY_FLAGS, MONSTER_VITALITY, OBJECT_KNOWLEDGE, QUEST, ROOM, SPECIAL_LEVEL, TIMER, TRAP, TRAP_SHELL, ZAP_DIRECTIONS,
    arrivalAreas, cemetery, delayedKillers, exclusions, fruits, glyph, lightSource, mapCell, objectDirection, region, shopDamage,
    stairs as stairChain, waterLevel,
} from './livesnap_map_levels.js';
import { Commands, EXTCMDLIST, GAMEPLAY_FLAGS, IDENTITY, PLAYER, TIME, compileRulePattern, txt2key } from './livesnap_options.js';
import { COMMAND_CONTEXT, PENDING_TOPLINE_MOVE, resumableCommandWork } from './livesnap_command_context.js';
import { DISPLAY_OPTIONS, MAP_WINDOW } from './livesnap_presentation.js';
import { MODULES, COLUMN_DEFAULTS, bundleDefaults } from './livesnap_defaults.js';
import { exportMessageHistory, restoreMessageHistory } from './livesnap_history.js';
import {
    TTY_EXTENSION, presentationDocument, redrawWithoutLearning, restoreSplitText, restorePrivateTty, paintWithoutTerrainAnnouncements,
    drawGlyph, showStatusTime, preserveNativeText,
} from './livesnap_tty.js';
import { NH, game, ext, types, idsOf as ids } from './runtime.js';
import { ledger_no, In_hell } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { PM_MONK } from './pm.generated.js';
import { role_init } from './role.js';
import { GameMap, newobj, copy_you } from './game.js';
import { permonstTemplate, align_shift_cache } from './makemon.js';
import { clear_level_structures, _engr_map, _gm_migrating } from './mklev.js';
import * as Display from './display.js';
import { worn } from './worn.js';
import { is_weptool } from './mhitm.js';
import { adj_erinys } from './mon.js';
import { oracle_keys } from './rumors.js';
import * as Lua from './nhlua.js';
import { OC_DESCR } from './oc_descr_data.js';
import { OC_DIR, MKOBJ_OC_CLASS, MKOBJ_OC_COLOR, MKOBJ_OC_OPROP } from './nhlobj.js';
import { bubbles_up as planeBubbleTraversalIsForward } from './mkmaze.js';
import { quest_text_loaded } from './nhlib.js';
import { light_chain, lights_rest_snapshot } from './light.js';
import * as Worm from './worm.js';
import * as Region from './region.js';
import * as Objects from './o_init.js';

// A settled command boundary becomes a portable bundle; Undo remains owned by the session.
const RULESET = registry.ruleset;
const SESSION_FORMAT = 'mazes-phase2-session-3';
const portableConfigKeysWithoutHistoryLimit = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
const MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';

// Export owns entities first, writes parts in traversal order, then omits wire defaults.
export function exportPortableSave(config, topline) {
    const current = ledger_no(game.u.uz), currentLevel = `level:${current}`;
    const ctx = exportContext(config, current);
    const parts = { global: exportGlobalDocument(ctx) }, levels = [];
    for (const [ledger, view] of ctx.views) {
        const part = parts[`level:${ledger}`] = exportLevelEntitiesAndOrdering(ledger, view, ctx);
        levels.push({ levelId: part.partId, part: partRef(part), roomOrder: part.roomOrder });
    }
    // FIELDS.md 2.1: manifest.levels MUST be sorted lexicographically by levelId
    // ("level:10" before "level:2"), distinct from the numeric batch order above.
    levels.sort((a, entry) => a.levelId < entry.levelId ? -1 : 1);
    parts.presentation = presentationDocument(game.level, topline, parts.global.history, { ...ctx, part: currentLevel, wallSet: wallSet(game.u.uz) });
    const moves = int64.enc(game.moves);
    const BUNDLE_PROFILE_CONTINUOUS = 'continuous';
    const manifest = {
        ...header('manifest'), profile: BUNDLE_PROFILE_CONTINUOUS, ruleset: RULESET,
        gameId: ctx.gameId, generation: moves,
        checkpoint: { kind: 'top-level-command-boundary', moves, inputSequence: moves, turnSequence: moves },
        currentLevel, global: partRef(parts.global), levels,
        requirements: [
            ...values(parts).some(p => p.extensions?.[MAP_DESCRIPTIONS]) ? [MAP_DESCRIPTIONS] : [],
            // An opaque optional extension must not become a required capability.
            ...keys(parts.global.extensions).filter(key => key === MODULES || game._livesnapRequirements?.includes(key)),
        ].sort(),
        presentation: partRef(parts.presentation),
    };
    const record = {
        format: SESSION_FORMAT,
        config: {
            tzOffset: 0, ...definedFields(config, portableConfigKeysWithoutHistoryLimit),
            ...ext.loaded().length && { jsModules: config.jsModules.filter(m => game.ext.enabled.includes(m.id)) },
        },
        settings: { historyEnabled: game.iflags.undo !== false },
        game: { ...header('bundle'), manifest, parts },
    };
    preserveNativeText(record.game);
    record.game = bundleDefaults(record.game, 'omit');
    return record;
}

// Preflight runs before the adapter closes the current session.
export function validatePortableSaveBeforeSessionClose(record, config) {
    const refuse = why => { throw new Error(`livesnap: ${why}`); };
    if (record?.format !== SESSION_FORMAT) refuse(`not a ${SESSION_FORMAT} record`);
    const { global, presentation } = record.game?.parts ?? {};
    const ruleset = record.game?.manifest?.ruleset;
    if (!global || ruleset?.name !== RULESET.name || ruleset.variant !== RULESET.variant
        || !['5.0.0', '5.0.1'].includes(ruleset.version)) refuse('unsupported ruleset');
    const levelParts = [record.game.manifest.currentLevel, ...(record.game.manifest.levels ?? []).map(level => level.part?.partId)];
    for (const partId of levelParts) if (!record.game.parts[partId]) refuse(`level part ${partId} is missing`);
    validatePortableWornMasks(record.game.parts, refuse);
    if (global.rng?.boundaryReseeding) refuse('boundary reseeding is not supported');
    validatePortableSettings(record, config, global, presentation, refuse);
}

function validateLaunchConfig(record, config, refuse) {
    const withDefaultTzOffset = config => ({ ...config, tzOffset: config?.tzOffset ?? 0 });
    const launchConfig = withDefaultTzOffset(config), savedConfig = withDefaultTzOffset(record.config);
    for (const key of portableConfigKeysWithoutHistoryLimit) if (savedConfig[key] !== launchConfig[key]) refuse(`launch setting ${key} differs from the record`);
}

// Decode over the bootstrap game; finish RNG, recall and tty state at its first prompt.
export async function importPortableSave(record) {
    const { manifest, parts } = bundleDefaults(record.game, 'restore');
    const { currentLevel, levels, gameId } = manifest;
    const { global, presentation } = parts;
    const { commandContext: commands, extensions, history, ordering } = global;
    const savedTty = presentation?.extensions?.[TTY_EXTENSION];
    // Restore byte strings before the field codecs see their Unicode values.
    if (!savedTty) restoreSplitText(parts);
    for (const [path, bytes] of savedTty?.nativeText ?? []) {
        const key = path.at(-1), owner = path.slice(0, -1).reduce((value, fieldKey) => value[fieldKey], { manifest, parts });
        owner[key] = Object.assign(new String(owner[key]), { bytes });
    }
    const modules = extensions?.[MODULES];
    const saved = modules?.modules ?? [], loaded = moduleIdentities();
    // Check the identity fields in launch order, regardless of JSON property order.
    if (saved.length !== loaded.length || saved.some((mod, i) =>
        keys(loaded[i]).some(key => mod[key] !== loaded[i][key])))
        throw new Error('livesnap: saved module identity or order differs');
    const ctx = importContext(global);

    // Restore global state and fill shared entity shells before relinking levels.
    game._livesnapGameId = gameId;
    game._livesnapRequirements = manifest.requirements;
    game._livesnapExtensions = structuredClone(fromEntries(entries(extensions ?? {}).filter(([key]) => key !== MODULES)));
    game.iflags.undo = record.settings?.historyEnabled !== false;
    restoreDungeonMetadata(ctx);
    for (const [key, tbl] of GLOBAL_TABLES) decode(tbl, game, global[key], ctx);
    const { u, iflags } = game;
    // Portable retravel memory supplies the executor target when travel is inactive.
    if (!global.hero.travelTarget && commands.rememberedTravelTarget)
        [u.tx, u.ty] = commands.rememberedTravelTarget;
    // restore.c: role_init() also sets Priest clerical light spell and resets `pl_character`
    // to the default masculine role name, so restore `global.player.characterCode` afterward
    // to preserve any post-polymorph sex-change name.
    role_init();   // restore.c rebuilds the role/race and borrowed pantheon from the saved flags
    game.pl_character = global.player.characterCode;
    const wiz = savedTty?.wizardOptions;
    if (wiz) assign(iflags, { debug_hunger: wiz.noHunger, debug_mongen: wiz.noMonsterGeneration });
    // zap.c makewish defers only after getlin reports a gone terminal.
    if (game.context.resume_wish) iflags.term_gone = 1;
    adj_erinys(u.ualign.abuse);
    const [cachedOn, special] = savedTty?.tutorialAlignment
        ?? [commands.monsterAlignmentCacheMove, commands.monsterAlignmentCacheSpecialLevel];
    align_shift_cache([Number(cachedOn), game._sp_levchn.find(lev => special && `level:${ledger_no(lev.dlevel)}` === special) ?? null]);
    for (const part of values(parts)) if (part.entities) restoreEntityRecords(part, ctx, parts);
    game.migrating_mons = monChain.dec(ordering.migratingMonsters, ctx);
    // The ordering array alone restores the follower chain. Placement marks followers on export.
    game.mydogs = monChain.dec(ordering.followersInTransit, ctx);
    _gm_migrating().migrating_objs = objChain.dec(ordering.migratingObjects, ctx);
    // The port reads punishment through both the global and hero worn-slot views.
    game.uball = u.uball; game.uchain = u.uchain;
    // worn.c:setworn tracks worn items with oc_oprop == 0 in u.uprops[0].extrinsic.
    u.uprops[0] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    for (const [mask, slot] of worn) {
        const owner = u[slot];
        if (owner && (mask & ~(NH.W_SWAPWEP | NH.W_QUIVER)) && !MKOBJ_OC_OPROP[owner.otyp] && (mask !== NH.W_WEP || owner.oclass === 2 || is_weptool(owner)))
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
    importKnowledge(ctx);
    restoreTutorialSuspension(global.tutorial, ctx);

    // Activate the current level; the other views remain in numeric storage.
    // The manifest sorts level ids lexicographically. Preserve the supplied parts
    // order separately so moving the active level out of storage and back
    // does not silently reorder the next export.
    const views = new Map(keys(parts)
        .filter(id => levels.some(level => level.levelId === id))
        .map(id => [idNum(id), restoreLevelView(parts[id], ctx)]));
    game.levelStore = views;
    game._livesnapLevelOrder = [...views.keys()];
    // the current level leaves the store and becomes the level in play
    const current = ledger_no(u.uz), view = views.get(current);
    views.delete(current);
    game.level_info[current].flags &= ~NH.LFILE_EXISTS;   // do.c:1651: a level is filed when it is left
    for (const stored of views.values()) stored.level.flags.stasis_until -= stored.omoves;   // save.c:570
    clear_level_structures();
    game.gx.xstart = game.gy.ystart = 0;    // mklev.c:1555 leaves the map origin zero; nhlobj.c:424 still reads it
    assign(game, pick(view, LEVEL_PIECES));
    assign(game._track, view.track);
    _engr_map.clear();
    for (const [cellIndex, engr] of view.engravings) _engr_map.set(cellIndex, engr);
    const activePart = parts[currentLevel];
    if (activePart.waterLevel) waterLevel.dec(activePart.waterLevel);
    Worm.worms_rest_snapshot(view.worms);
    Region.regions_rest_snapshot(view.regions, 0, true);
    const activeMons = members(game.fmon, 'nmon');
    for (const mon of activeMons) if (levelWorm(mon)) await Worm.place_wsegs(mon, null);
    iflags.purge_monsters = activeMons.filter(m => (m.mstate & NH.MON_DETACH) && m.mhp <= 0).length;
    game.pending_terrain_effects = activeMons.reduce((mask, m) => mask | (m.mstate & (NH.nonflyer_vs_liquid | NH.candrown_vs_liquid)), 0);
    restoreTimerQueueAndLightSourceOrder(parts, views, currentLevel, ctx);
    // derivations.json monster-template-from-species, for the hero's current form
    const mnum = u.umonnum;
    assign(game.youmonst, { mnum, data_mndx: mnum, data: permonstTemplate(mnum) });

    // Restore Lua callbacks and presentation options before redrawing.
    // 11.5: each registered callback is the tutorial's one Lua function for that event (dat/nhlib.lua)
    const script = global.scriptState.data;
    game.nhcore_call_available[NH.NHCORE_ENTER_TUTORIAL] = script.tutorialTransitionAvailable;
    for (const [i, [name, , luaFunction]] of TUTORIAL_LUA_CALLBACKS.entries()) {
        const enabled = !!script.callbacks[name].length;
        if (!!game.nhcb_counts[i] !== enabled) await Lua.nhl_callback(Lua.nhcb_name[i], luaFunction, !enabled);
    }
    if (modules) ext.restore(modules.moduleState);
    game.context.move = 0;   // allmain.c:94 moveloop_preamble(): no time passes before the first command
    game.program_state.resumed_at_prompt = true;   // nor is the map redrawn for it (allmain.js faithful_input_redraw)
    game._ff_sanity_done = true;   // pre-prompt sanity check already ran before the checkpoint
    game.ffruit = fruits.dec(global.staticOverlays.fruits);
    const { mapWindow, displayOptions, drawnGlyphs, statusTimeShown, messageWindow } = presentation ?? {};
    const colors = iflags.customcolors !== false, symbols = iflags.customsymbols !== false;
    const statusLines = iflags.wc2_statuslines ?? 2;
    if (mapWindow) decode(MAP_WINDOW, game, mapWindow, ctx);
    if (displayOptions) decode(DISPLAY_OPTIONS, game, displayOptions, ctx);
    if (statusLines !== (iflags.wc2_statuslines ?? 2)) Display.newclipping();
    // Reuse the saved viewport before docrt parks the import cursor on the hero.
    const ttyFields = savedTty?.fields;
    if (ttyFields) for (const key of ['_ttyClipY', '_ttyClipYmax']) if (key in ttyFields) game[key] = ttyFields[key];
    // Sync aliased color flag and drop stale bootstrap terrain status before redraw.
    iflags.use_color = iflags.wc_color !== false;
    delete game._gm_use_color;
    delete iflags._blTerrain;
    iflags.terrain_typ = NH.MAX_TYPE;
    // the top line's and the status lines' own bookkeeping (display.js, botl.js) is still the newly built game's
    for (const key of keys(game)) if (/^_(topl|prevmsg|more|botl|bl[A-Z]|status)/.test(key)) delete game[key];

    await redrawWithoutLearning(ctx, activeMons, colors, symbols, savedTty, importKnowledge);
    // Supplied drawn glyphs already resolve reflections, including
    // hallucinations. Suspend live overlays through the first input paint
    // to avoid resolving the same reflection twice.
    const reflections = !savedTty && drawnGlyphs && structuredClone(game.ext.reflect);
    if (reflections) game.ext.reflect = {};
    // Keep terrain announcements suppressed for both the saved glyphs
    // and the later restoration of the private buffer.
    paintWithoutTerrainAnnouncements(() => restoreMapMemoryAndDrawnGlyphs(game.level, activePart.map,
        drawnGlyphs, { ...ctx, wallSet: wallSet(game.u.uz) }));
    const heroCell = game.level.at(game.u.ux, game.u.uy), heroMemory = heroCell?.remembered_glyph;
    // Public object glyphs name the prototype; own saves retain module memory separately.
    for (const [part, cellIndex, id] of savedTty?.moduleMemory ?? []) {
        const level = part === currentLevel ? game.level : game.levelStore.get(idNum(part))?.level;
        const [x, y] = cellXY(cellIndex);
        const loc = level?.locations[x]?.[y];
        if (loc?.remembered_glyph) loc.remembered_glyph.mod_id = id;
    }
    if (statusTimeShown != null) await showStatusTime(Number(statusTimeShown));

    restoreMessageHistory(history, messageWindow, savedTty?.checkpointDisplaced);
    const repeat = commands.repeatCommand[0]?.command;
    // dotravel_target returns early on the hero's square, before clearing
    // getloc_travelmode. An older message alone cannot establish that latch.
    if (!savedTty && repeat === 'travel'
        && !commands.rememberedTravelTarget && history.pendingMessage?.text === 'You are already here.'
        && messageWindow?.requiresAcknowledgement)
        game.iflags.getloc_travelmode = true;
    // A queued clicklook used getdir's displacement unless the here menu
    // could offer Look at map symbol too. No turn passed before this prompt.
    const { ux, uy, dx, dy } = game.u;
    if (repeat === 'clicklook'
        && !NH.Upolyd(game.u) && Display.glyph_matches_hero_at(ux, uy))
        game.clicklook_cc = { x: ux + dx, y: uy + dy };
    const pendingToplineMove = commands.extensions?.[PENDING_TOPLINE_MOVE];
    // A standing message's move is not the resumable action's fallback clock.
    if (pendingToplineMove !== undefined || resumableCommandWork(game))
        game._topl_move = pendingToplineMove == null ? null : Number(pendingToplineMove);
    // Input housekeeping can file the standing message and draw again.
    // Wait for it before setting recall offsets, RNG streams and tty paint.
    // Undo can revisit this boundary, so each call needs fresh mutable data.
    return function finishImportAtPrompt() {
        if (game._pendingDeleted) {
            game.objs_deleted = linkList(game._pendingDeleted, 'nobj');
            delete game._pendingDeleted;
        }
        if (reflections) game.ext.reflect = structuredClone(reflections);
        // An underwater redraw leaves vision pending; its look re-rolls a hallucinated memory here.
        if (heroCell) heroCell.remembered_glyph = heroMemory;
        const pending = history.pendingMessage, len = game._msg_history.length, off = history.messageRecallOffset;
        const PREVMSG_OLDEST_BEYOND_RING = -2;
        if (off) assign(game, {
            _prevmsg_next: pending && off === len ? PREVMSG_OLDEST_BEYOND_RING : len - Number(!!pending) - off,
            _prevmsg_history_length: len, _prevmsg_combo: off,
            _prevmsg_emptyTopl: !pending, _prevmsg_cycleEmpty: !pending, _prevmsg_emptyLen: len,
        });
        restorePrngStreams(global.rng);
        if (savedTty) return restorePrivateTty(structuredClone(savedTty), history, len, ctx);

        // Portable-only import keeps the redraw. It populated just one
        // status bank. Seed both so the next HP or Pw drop compares correctly.
        for (const slots of values(game._blPctSlots ?? {})) slots.fill(slots[0] || slots[1]);
    };
}

function exportPortablePrngStreams() {
    return {
        core: exportIsaac64Stream(game.coreCtx), display: exportIsaac64Stream(game.dispCtx),
        // FIELDS.md 4.4: `lua` is a reserved stream that gameplay never draws from;
        // emit a fresh ISAAC64 context seeded from the 8 little-endian bytes of seed.
        lua: exportIsaac64Stream(isaac64_init(littleEndianSeedBytes(game.currentSeed))),
    };
}

function restorePrngStreams(streams) {
    game.coreCtx = restoreIsaac64Stream(streams.core);
    game.dispCtx = restoreIsaac64Stream(streams.display);
}

/** Make newgame() build the record's character without asking anything. */
export function prepareSavedCharacterWithoutPrompts(record) {
    const { player } = record.game.parts.global;
    decode(PLAYER.filter(([name]) => ['role', 'race', 'initialGender'].includes(name)), game, player, { game });
    // Keep matching launch bytes in case the 31-byte limit split a UTF-8 character.
    if (String(nativeText.enc(game.plname)) !== player.name) game.plname = nativeText.dec(player.name);
    game.flags.initalign = enums.alignment.findIndex(e => e.key === player.alignment);
    game.tutorial_set_in_config = true;
    const enabledIds = new Set(ids(record.config.jsModules ?? []));
    game.ext.enabled = ext.list().filter(module => enabledIds.has(module.id)).map(module => module.id);
}

const pileChain = chain('object', 'nexthere');
// Portable dictionaries follow JavaScript's own property order. Maps and
// linked lists have independent traversal orders, recorded separately.
const { keys, values, entries, fromEntries, assign } = Object;

const keyRecordsById = records => mapEntries(records, record => [record.id, record]);
// All five documents use the same format version. Only some carry a ruleset.
const header = kind => ({ format: `nethack-livesnap-${kind}-1`, schemaVersion: 1 });
const partRef = part => ({ partId: part.partId, format: part.format });
const GLOBAL_TABLES = [
    ['identity', IDENTITY], ['time', TIME], ['player', PLAYER],
    ['gameplayFlags', GAMEPLAY_FLAGS], ['hero', HERO], ['commandContext', COMMAND_CONTEXT],
];

// ── export ─────────────────────────────────────────────────────────────────
const hex64 = wire => wire.toString(16).padStart(16, '0'), u64 = h => BigInt(`0x${h}`);
const exportIsaac64Stream = c => ({
    algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
    accumulator: hex64(c.a), lastResult: hex64(c.b), counter: hex64(c.c),
    remaining: c.n, memory: c.m.map(hex64), results: c.r.map(hex64),
});
const restoreIsaac64Stream = s => ({
    a: u64(s.accumulator), b: u64(s.lastResult), c: u64(s.counter),
    n: s.remaining, m: s.memory.map(u64), r: s.results.map(u64),
});
/** The seed as init_isaac64() feeds it: eight little-endian bytes (rnd.c:43). */
const littleEndianSeedBytes = seed => Array.from({ length: 8 }, (_, i) => Number((BigInt(seed) >> BigInt(8 * i)) & 0xffn));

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
        ...pick(game, LEVEL_PIECES), omoves: game.moves, track: game._track, engravings: _engr_map,
        worms: Worm.worms_save_snapshot(), regions: { ...Region.regions_save_snapshot(), current: true },
        timers: members(game.gt?.timer_base), light_sources: members(light_chain()),
    });
    if (!game._livesnapLevelOrder) return views;
    game._livesnapLevelOrder = [...new Set([...game._livesnapLevelOrder, ...views.keys()])].filter(l => views.has(l));
    return new Map(game._livesnapLevelOrder.map(l => [l, views.get(l)]));
}

// Global and level registries partition one graph. Use the same owner
// index here and when resolving relative and cross-part references.
function ownedEntities(ctx) {
    const rows = (field, kind, encodeRow) => mapEntries(
        [...ctx.owners].filter(([entity, part]) => part === ctx.part && field in entity),
        ([entity]) => [entityId(kind, entity), encodeRow(entity, ctx)]);
    return {
        monsters: rows('m_id', 'monster', m => encode(MONSTER, m, ctx)),
        objects: rows('o_id', 'object', object.enc),
    };
}
const partLights = ctx => ctx.lights.filter(l => l.part === ctx.part).map(l => l.record);

const LEVEL_FIRST_X = 0;
const TTY_FIRST_X = 1;
const MAP_CELL_COUNT = NH.COLNO * NH.ROWNO;

const columnDefault = (field, group = 'mapColumns') => COLUMN_DEFAULTS[group][field];

// A column covers the entire map (80 × 21 cells), one value per y * width + x.
// Compress whole columns only. Default cells inside a present column stay.
// Upstream memory comes from rememberedGlyph and lastSeenTerrain. Its
// decomposed fields have no independent source. Empty object and
// objectColor columns both use null, even for a colored remembered glyph.
function compressMapColumns(level, ctx) {
    const mapColumn = value => Array(MAP_CELL_COUNT).fill(value);
    const allColumns = {}, rememberedGlyph = [], lastSeenTerrain = [], glyphCtx = { ...ctx };
    const initial = field => field in COLUMN_DEFAULTS.mapColumns ? columnDefault(field) : false;
    forEachCell(level.locations, LEVEL_FIRST_X, (loc, cellIndex) => {
        const cell = mapCell.enc(loc);
        // Insertion order is the first row-major occurrence of each field.
        for (const f of keys(cell)) {
            const col = allColumns[f] ??= mapColumn(initial(f));
            col[cellIndex] = cell[f];
        }
        glyphCtx.loc = loc;
        if (game._epyxPhys && loc.remembered_glyph?.mod_id) ctx.moduleMemory.push([ctx.part, cellIndex, loc.remembered_glyph.mod_id]);
        rememberedGlyph.push(glyph.enc(loc.remembered_glyph, glyphCtx));
        lastSeenTerrain.push(terrain.enc(loc.lastseentyp));
    });
    function hasNonDefaultCell(field, column) {
        const defaultValue = initial(field);
        return column.some(value => value !== defaultValue);
    }
    const columns = fromEntries(entries(allColumns).filter(([f, col]) => hasNonDefaultCell(f, col)));
    // Keep supplied constant-column shape while deriving values from live cells.
    const supplied = level._livesnapConstantColumns;
    for (const f of supplied?.columns ?? []) columns[f] ??= mapColumn(initial(f));
    return {
        width: NH.COLNO, height: NH.ROWNO, cellOrder: 'row-major-yx', columns,
        memory: {
            ...mapEntries((supplied?.memory ?? []).filter(f => f !== 'rememberedGlyph'),
                f => [f, mapColumn(columnDefault(f, 'cellMemoryColumns'))]),
            ...(rememberedGlyph.some(s => s.kind !== 'unexplored') || supplied?.memory.includes('rememberedGlyph')) && { rememberedGlyph },
            ...hasNonDefaultCell('terrain', lastSeenTerrain) && { lastSeenTerrain },
        },
    };
}

/** The level's wall glyph family (display.c back_to_glyph). */
const wallSet = uz => NH.In_mines(uz) ? 'Mines' : In_hell(uz) ? 'Gehennom' : NH.Is_knox_level(uz) ? 'Fort Ludios'
    : NH.In_sokoban(uz) ? 'Sokoban' : 'main';

// On the level chain a limbo worm carries a detached segment count.
const levelWorm = mon => !(mon.mstate & NH.MON_MIGRATING) && mon.wormno;

// For each chain keep the records keyed by id and the traversal order
// separately. In particular piles and floorObjects link the same objects
// through different pointers. Preserve exclusion rectangles as filed,
// including the row runs a previous permutation may have produced.
function exportLevelEntitiesAndOrdering(ledger, view, base) {
    const part = `level:${ledger}`, uz = ledgerLevel(ledger), { level } = view;
    // C getlev() reconstructs a stored level's doorindex from its last main room.
    const lastRoom = level.rooms[level.nroom - 1], doorindex = view.stored
        ? (lastRoom?.fdoor | 0) + (lastRoom?.doorct | 0) : level.doorindex;
    const ctx = { ...base, part, wallSet: wallSet(uz) };
    // The sentinel after the 40 main slots puts the first subroom at room:41.
    const rooms = [...level.rooms.slice(0, level.nroom), ...(level._subrooms ?? []).slice(0, level._nsubroom | 0)];
    ctx.roomIds = new Map(rooms.map((record, i) => [record, `room:${i < level.nroom ? i : NH.SUBROOM_BASE + i - level.nroom}`]));
    const roomRecords = rooms.map(record => ({ id: ctx.roomIds.get(record), ...encode(ROOM, record, ctx) }));
    const stairs = stairChain.enc(view.stairs, ctx);
    const traps = members(view.ftrap, 'ntrap').map(t => encode(TRAP, t, ctx));
    // the port's engraving table is in creation order; C's chain has the newest first
    const engravings = [...view.engravings ?? []].reverse().map(([positionKey, engr]) => {
        const [engr_x, engr_y] = positionKey.split(',').map(Number);
        return encode(ENGRAVING, { ...engr, engr_x, engr_y }, ctx);
    });
    const worms = (view.worms?.wtails ?? []).flatMap((tail, n) => tail ? [{
        id: `worm:${n}`, monster: monsterRef.enc(members(view.fmon, 'nmon').find(m => levelWorm(m) === n), ctx),
        segments: members(tail, 'nseg').map(seg => [seg.wx, seg.wy]), nextGrowthMove: int64.enc(view.worms.wgrowtime[n]),
    }] : []);
    const live = view.regions?.regions?.slice(0, view.regions.n_regions) ?? [];
    const regions = live.map((reg, i) => ({ id: `region:${i + 1}`,
        ...region.enc(reg, { ...ctx, lastActive: view.omoves, current: !!view.regions.current }) }));
    // Each of these chains supplies both a dictionary and its ordered
    // ids. Keep the same field order in both sections of the record.
    const chains = entries({ traps, engravings, stairs, regions, lightSources: partLights(ctx), worms });
    // `ordering.piles` walks `levelObjects[x][y]` in row-major order via `pileChain` (`nexthere`),
    // independent of `ordering.floorObjects` (`objChain.enc(view.fobj)` along `nobj`).
    const piles = [];
    forEachCell(level.levelObjects, LEVEL_FIRST_X, (pile, cellIndex, x, y) => {
        if (pile) piles.push({ at: [x, y], objects: pileChain.enc(pile) });
    });
    return {
        ...header('level'), ruleset: RULESET, partId: part, levelId: part,
        identity: levelAddress.enc(uz, ctx), lastActiveMove: int64.enc(view.omoves),
        regionAllocationCapacity: view.regions?.current ? view.regions.max_regions | 0 : live.length,
        // save.c:570: a stored level keeps stasis_until relative to the move it was left on
        flags: encode(LEVEL_FLAGS, { ...level.flags, stasis_until: (level.flags.stasis_until ?? 0) + (view.stored ? view.omoves : 0) }, ctx),
        arrival: arrivalAreas.enc(view, ctx),
        map: compressMapColumns(level, ctx), doors: level.doors.slice(0, doorindex).map(point.enc),
        rooms: keyRecordsById(roomRecords), roomOrder: ids(roomRecords),
        entities: {
            ...ownedEntities(ctx),
            ...mapEntries(chains, ([name, rows]) => [name, keyRecordsById(rows)]),
            cemetery: cemetery.enc(level.bonesinfo, ctx), shopDamage: shopDamage.enc(level.damagelist, ctx),
        },
        ordering: {
            monsters: monChain.enc(view.fmon), floorObjects: objChain.enc(view.fobj),
            buriedObjects: objChain.enc(level.buriedobjlist), piles,
            ...mapEntries(chains, ([name, rows]) => [name, ids(rows)]),
        },
        exclusions: exclusions.enc(view.exclusion_zones, ctx),
        heroTrack: encode(HERO_TRACK, view.track, ctx),
        waterLevel: (NH.Is_waterlevel(uz) || NH.Is_airlevel(uz)) && (!view.stored || view.bubbles)
            ? waterLevel.enc(NH.Is_waterlevel(uz), view.stored ? view.bubbles : null) : null,
        specialState: { kind: 'none', data: {} },
        extensions: mapDescriptions(level),
    };
}

// The runtime uses coordinate keys. The level extension uses row-major positions.
function mapDescriptions(level) {
    const descriptions = entries(level.mapdesc ?? {})
        .map(([positionKey, d]) => ({ position: positionKey.split(',').map(Number), ...d }))
        .sort((a, entry) => a.position[1] - entry.position[1] || a.position[0] - entry.position[0]);
    return descriptions.length ? { [MAP_DESCRIPTIONS]: { descriptions } } : {};
}

// Kit module state belongs to global, independent of the private tty extension.
// Bootstrap registers types in module order before ext.restore installs state.
const moduleIdentities = () => ext.loaded().map(({ id, version, content }) =>
    ({ id, version, namespace: content?.namespace ?? null }));
function modulesExtension() {
    const typeList = (table, like) => values(table).map(t => ({ key: moduleKey(t), ...like && { like: like.enc(t.like) } }));
    const modules = moduleIdentities();
    return modules.length ? { [MODULES]: {
        modules,
        moduleState: structuredClone(game.ext.state),
        objectTypes: typeList(types.objects, objectKey), monsterTypes: typeList(types.monsters, monsterKey),
        artifactTypes: typeList(types.artifacts),
    } } : {};
}

// ── 11 dungeon, knowledge, progress, overlays ──────────────────────────────
/** The port keeps a level's #annotate text in game._level_custom["dnum:dlevel"] (dungeon.js). */
const annotationKey = ledger => values(ledgerLevel(ledger)).join(':');
const THEME_ALIGNMENTS = { law: 'lawful', neutral: 'neutral', chaos: 'chaotic' };
// Export counterpart of `restoreDungeonMetadata()` (and `exportKnowledgeState()`, which merges `_mapseen_entries`,
// `_mapseen_features`, `_level_msrooms`, and `OVERVIEW_FLAGS` into `levelOverview`):
//   - Export: keys `dungeons` by `dungeonName(dnum)` (keeping 'Sokoban' for a replaced branch),
//     emits `themedRoomsAlignmentOrder` when `_luathemes_loaded[dnum]`, sorts unplaced-endpoint branches
//     after placed ones in `branchOrder`, unions views + VISITED + `_mapseen_entries` into
//     `generatedLevels` with `_level_custom` annotations, and exports `planeBubbleTraversal` via `planeBubbleTraversalIsForward()`.
//   - Import (`restoreDungeonMetadata()`): decodes `DUNGEON`, `_luathemes_loaded`/`_themedAlign`, `_dungeon_branches`
//     (and relinks `seen.br` into `_dungeon_branches`), `_sp_levchn`, `LEVEL_ANCHORS`, `DUNGEON_NUMBERS`,
//     `planeBubbleTraversalIsForward(planeBubbleTraversal === 'forward')`, rebuilds `game.level_info` with
//     `(level.visited && VISITED) | (level.partExists && LFILE_EXISTS)` (then `importPortableSave()` clears
//     `LFILE_EXISTS` on current level), and populates `game._level_custom` from non-null annotations.
function exportDungeonState(ctx) {
    const branches = game._dungeon_branches.map(right => encode(BRANCH, right, ctx));
    // The dictionary's insertion order can differ from the traversal order (floating branches).
    const traversal = ids(branches);
    const unchanged = game._livesnapBranchTraversal === traversal.join();
    const branchRecords = unchanged ? game._livesnapBranchKeys.map(id => branches.find(entry => entry.id === id)) : branches;
    const specialLevels = mapEntries(game._sp_levchn, (s, i) => [`special:${i + 1}`, encode(SPECIAL_LEVEL, s, ctx)]);
    const generated = new Set([...ctx.views.keys(),
        ...keys(game.level_info ?? {}).filter(l => game.level_info[l].flags & NH.VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: mapEntries(game.dungeons, (d, dnum) => [dungeonName(dnum), {
            ...encode(DUNGEON, d, ctx),
            // nhlib.lua's shuffled align[], once makerooms() has loaded this dungeon's themed rooms
            themedRoomsAlignmentOrder: game._luathemes_loaded?.[dnum] ? game._themedAlign.map(n => THEME_ALIGNMENTS[n]) : null,
        }]),
        // C sorts a branch whose near end is not placed yet after all the others
        branches: keyRecordsById(branchRecords),
        branchOrder: unchanged ? traversal
            : ids(branches.toSorted((a, entry) => (a.endpointA.kind === 'unplaced') - (entry.endpointA.kind === 'unplaced'))),
        specialLevels, specialLevelOrder: keys(specialLevels),
        generatedLevels: mapEntries([...generated], ledger => [`level:${ledger}`, {
            level: `level:${ledger}`, address: levelAddress.enc(ledgerLevel(ledger), ctx),
            visited: !!(game.level_info?.[ledger]?.flags & NH.VISITED), partExists: ctx.views.has(ledger),
            annotation: optionalText.enc(game._level_custom?.[annotationKey(ledger)]),
        }]),
        ...encode(DUNGEON_NUMBERS, game, ctx), levelAnchors: encode(LEVEL_ANCHORS, game, ctx),
        planeBubbleTraversal: planeBubbleTraversalIsForward() ? 'forward' : 'reverse',
        invocationPosition: game.svi?.inv_pos?.x ? point.enc(game.svi.inv_pos) : null,
    };
}

/** The game's per-type columns (_oc_name_known[otyp], ...) read as one row for `otyp`. */
const objectRow = otyp => new Proxy(game, { get: (state, col) => state[col]?.[otyp] });
// The port keeps mapseen's flags (all LEVEL_MEMORY_FLAGS except `oracle`) in `_level_<table>` maps.
const tableNames = { unreachable: 'notreachable', sokosolved: 'soko_solved' };
const OVERVIEW_FLAGS = LEVEL_MEMORY_FLAGS.filter(([, flag]) => flag !== 'oracle')
    .map(([, flag]) => [flag, '_level_' + (tableNames[flag] ?? flag)]);
function overviewEntry(seen, ctx) {
    const ledger = ledger_no(seen);
    const key = `${seen.dnum}:${seen.dlevel}`, feat = game._mapseen_features?.[key] ?? seen.feat ?? {};
    const flags = { ...seen.flags, oracle: feat.oracle };
    for (const [flag, table] of OVERVIEW_FLAGS)
        flags[flag] = game[table]?.[key] ?? seen.flags?.[flag];
    if (NH.In_sokoban(seen)) flags.sokosolved = ext.level_solved(seen.dlevel) ?? flags.sokosolved;
    return [`level:${ledger}`, encode(LEVEL_MEMORY, {
        // The mapseen entry already has the dnum and dlevel needed by the level codec.
        ...seen, lev: seen, feat, flags,
        custom: game._level_custom?.[key], msrooms: game._level_msrooms?.[key],
        // FIELDS 11.2: recalc_mapseen has not necessarily cloned this cemetery yet.
        final_resting_place: seen.final_resting_place ?? ctx.views.get(ledger)?.level?.bonesinfo,
    }, ctx)];
}
// Export counterpart of `importKnowledge()` (`objectDiscoveries`: `discoveryOrder()` flattens `_disco`
// in ascending numeric `oclass` order -> `discoveries()` regroups by `MKOBJ_OC_CLASS[otyp]`;
// `objectTypeKnowledge`: `objectRow(cIndex)` is a `new Proxy(game, { get: (g, col) => g[col]?.[cIndex] })`
// reading per-type columns + `{ encountered: true, nameKnown: true }` for `types.objects`;
// `eggKnowledge`) and `restoreDungeonMetadata()` (`levelOverview` via `overviewEntry()`).
function exportKnowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: discoveryOrder(game._disco),
        objectTypeKnowledge: fromEntries([
            ...enums.object.map(({ key, cIndex }) => [key, encode(OBJECT_KNOWLEDGE, objectRow(cIndex), ctx)]),
            ...values(types.objects).map(type => {
                const key = moduleKey(type);
                return [key, { ...encode(OBJECT_KNOWLEDGE, objectRow(key), ctx), encountered: true, nameKnown: true }];
            }),
        ]),
        levelOverview: mapEntries(game._mapseen_entries ?? [], seen => overviewEntry(seen, ctx)),
        eggKnowledge: eggKnowledge(game.mvitals),
    };
}

// Object classes are nonnegative integer indices, so values() visits
// them in numeric order even when a higher class was discovered first.
const discoveryOrder = disco => values(disco ?? {}).flatMap(list => list.filter(Boolean).map(objectKey.enc));
function discoveries(discovered) {
    const disco = {};
    for (const otyp of discovered.map(objectKey.dec)) (disco[MKOBJ_OC_CLASS[otyp]] ??= []).push(otyp);
    return disco;
}
// Export every native and module key in registry order. Native progress
// tables keep only nonzero rows. Egg knowledge can create a row on its
// own, even when the tutorial or current game has no other species data.
const progressTable = (types, fields) => ({
    enc: (table, ctx) => mapEntries(types.all(), ([key, i]) => [key, encode(fields, table?.[i] ?? {}, ctx)]),
    dec: (rows, ctx, eggs) => {
        const table = {};
        for (const [key, i] of types.all()) {
            const row = rows[key] ? decode(fields, {}, rows[key], ctx) : {};
            if (eggs?.[key]) row.mvflags |= NH.MV_KNOWS_EGG;
            if (values(row).some(Boolean)) table[i] = row;
        }
        return table;
    },
});
const artifacts = progressTable(artifactKey, ARTIFACT);
const vitality = progressTable(monsterKey, MONSTER_VITALITY);
const eggKnowledge = vitals => mapEntries(monsterKey.all().filter(([, mndx]) => vitals?.[mndx]?.mvflags & NH.MV_KNOWS_EGG), ([key]) => [key, true]);
/** The suspended ordinary game shares the active game's entity registry. */
const suspendedRealGame = () => ({ ...game, u: copy_you(game.gg.gmst_ubak ?? game.u), invent: game.gg.gmst_invent,
    spl_book: game.gg.gmst_spl_book, context: { travel: false }, unweapon: false, youmonst: { cham: -1 } });
function exportTutorialState(ctx) {
    const gg = game.gg;
    let suspension = null;
    if (gg.gmst_stored) {
        const parked = suspendedRealGame(), inv = members(parked.invent, 'nobj');
        const isEmbeddedSkin = o => (o.owornmask & (NH.W_ARM | NH.I_SPECIAL)) === (NH.W_ARM | NH.I_SPECIAL);
        parked.u.uskin = inv.find(isEmbeddedSkin) ?? null;
        for (const [mask, slot] of worn)
            parked.u[slot] = inv.find(o => (o.owornmask & mask) && !(slot === 'uarm' && isEmbeddedSkin(o))) ?? null;
        suspension = { moves: int64.enc(gg.gmst_moves), hero: encode(HERO, parked, { ...ctx, game: parked }),
            objectDiscoveries: discoveryOrder(gg.gmst_disco), monsterVitality: vitality.enc(gg.gmst_mvitals, ctx),
            eggKnowledge: eggKnowledge(gg.gmst_mvitals) };
    }
    return { hungerWarningCompleted: Lua.tutorial_hunger_completed(), suspension };
}
function restoreTutorialSuspension(tutorial, ctx) {
    Lua.tutorial_hunger_completed(tutorial.hungerWarningCompleted);
    const saved = tutorial.suspension;
    if (!saved) { game.gg.gmst_stored = false; game.gg.gmst_invent = null; return; }
    const parked = suspendedRealGame();
    decode(HERO, parked, saved.hero, { ...ctx, game: parked });
    assign(game.gg, { gmst_stored: true, gmst_moves: Number(saved.moves), gmst_ubak: copy_you(parked.u),
        gmst_invent: parked.invent, gmst_spl_book: parked.spl_book, gmst_disco: discoveries(saved.objectDiscoveries),
        gmst_mvitals: vitality.dec(saved.monsterVitality ?? {}, ctx, saved.eggKnowledge) });
}

function exportProgressState(ctx) {
    const killer = game.svk?.killer;
    return {
        quest: encode(QUEST, game.quest_status, ctx),
        artifacts: artifacts.enc(game._artiexist, ctx),
        artifactDiscoveryOrder: (game.artidisco ?? []).filter(Boolean).map(artifactKey.enc),
        monsterVitality: vitality.enc(game.mvitals, ctx), remainingOracles: oracle_keys(), castleTune: game._tune ?? '',
        immediateKiller: killer?.name ? encode(KILLER, killer, ctx) : null,
        delayedKillers: delayedKillers.enc(killer?.next, ctx),
    };
}

// o_init keeps these three tables live across shuffles and restores.
// Read the wand direction separately, since that scalar changes on each reset.
const { materials, probabilities, classTotals } = Objects.object_runtime_save_snapshot();
const colorKey = vocabulary.color, materialKey = vocabulary.material;
const WAN_NOTHING = objectKey.dec('wand of nothing'), ZAP_CLASSES = ['wand', 'spellbook'];
/** The mutable part of one object-table slot (o_init.c shuffles and gem probabilities). */
function objectDefinition({ cIndex, class: oclass }) {
    const shown = game._objDescrIdx?.[cIndex] ?? cIndex;
    return {
        unidentifiedDescription: OC_DESCR[shown] ?? null,
        color: colorKey.enc(game._objColors?.[cIndex] ?? MKOBJ_OC_COLOR[cIndex]),
        material: materialKey.enc(materials[cIndex]),
        tough: Objects.object_tough(cIndex), generationProbability: probabilities[cIndex],
        directionBehavior: objectDirection.enc(cIndex === WAN_NOTHING && Objects.isWanNothingNodir() ? 1 : OC_DIR[cIndex], ZAP_CLASSES.includes(oclass)),
        descriptionSource: shown === cIndex ? null : objectSlot.enc(shown),
    };
}
// Export counterpart of `restoreObjectDefinitionsAndAppearances()` (which restores materials, probabilities,
// `_objDescrIdx`/`_objDescriptions`/`_objColors`/`_objMaterials`/`_objTough`, recomputes
// classTotals, and calls `setWandDirection()` in js/o_init.js).
// `appearanceDefinitions` encodes `enums.objectAppearance` via `objectDefinition(e)`
// omitting `generationProbability` and `directionBehavior`.
function exportStaticOverlays() {
    return {
        fruits: fruits.enc(game.ffruit),
        objectDefinitions: fromEntries([
            ...enums.object.map(e => [e.key, objectDefinition(e)]),
            // 4.1.1: a module type is its `like` type's slot with its own material, never generated
            ...values(types.objects).map(type => {
                const like = objectType(type.like);
                return [moduleKey(type), {
                    ...objectDefinition(like), unidentifiedDescription: null, descriptionSource: null, generationProbability: 0,
                    ...like.class === 'wand' && { directionBehavior: 'non-directional' },
                    ...type.material !== undefined && { material: materialKey.enc(type.material) },
                }];
            }),
        ]),
        appearanceDefinitions: mapEntries(enums.objectAppearance, e => {
            const { generationProbability, directionBehavior, ...overlay } = objectDefinition(e);
            return [e.key, overlay];
        }),
    };
}

const TUTORIAL_LUA_CALLBACKS = [
    ['commandBefore', 'tutorial command filter', 'tutorial_cmd_before'],
    ['levelEnter', 'tutorial enter', 'tutorial_enter'],
    ['levelLeave', 'tutorial leave', 'tutorial_leave'],
    ['endTurn', 'tutorial turn', 'tutorial_turn'],
];
const upstreamScriptState = () => ({
    kind: 'upstream-5.0.0',
    data: {
        callbacks: mapEntries(TUTORIAL_LUA_CALLBACKS, ([name, key], i) => [name, game.nhcb_counts?.[i] ? [key] : []]),
        tutorialTransitionAvailable: !!game.nhcore_call_available?.[NH.NHCORE_ENTER_TUTORIAL],
        questTextLoaded: quest_text_loaded(),
    },
});

// Preserve an imported gameId across exports. A new game derives one
// from the launch seed and time. Lua has a reserved stream on the wire,
// while only core and display consume random numbers during play.
function exportGlobalDocument(ctx) {
    const tables = mapEntries(GLOBAL_TABLES, ([key, tbl]) => [key, encode(tbl, game, ctx)]);
    return {
        ...header('global'), ruleset: RULESET, partId: 'global',
        ...tables, identity: { gameId: ctx.gameId, ...tables.identity },
        rng: exportPortablePrngStreams(),
        tutorial: exportTutorialState(ctx), dungeon: exportDungeonState(ctx), knowledge: exportKnowledgeState(ctx),
        progress: exportProgressState(ctx), staticOverlays: exportStaticOverlays(), scriptState: upstreamScriptState(), history: exportMessageHistory(ctx),
        entities: {
            ...ownedEntities(ctx),
            timers: keyRecordsById(ctx.timers), lightSources: keyRecordsById(partLights(ctx)),
        },
        ordering: {
            migratingMonsters: monChain.enc(game.migrating_mons), migratingObjects: objChain.enc(game.migrating_objs),
            billObjects: ctx.billObjects, followersInTransit: monChain.enc(game.mydogs),
            lightSources: ctx.lights.map(l => ({ $ref: `${l.part === 'global' ? '' : l.part}#/entities/lightSources/${l.record.id}` })),
        },
        scheduler: { timerQueue: ids(ctx.timers) },
        extensions: { ...game._livesnapExtensions, ...modulesExtension() },
    };
}

// Ownership follows the outer chain through nested containers and monster
// inventories. Inventory, tutorial and transit chains belong to global.
// Used-up bill objects are also global, but their shopkeepers belong to
// levels. Assign every owner before encoding any cross-part references.
const defaultGameId = (seed, datetime) => `game:${seed}:${datetime}`;
function exportContext(config, current) {
    const owners = new Map();
    const ctx = {
        game, part: 'global', owners, moduleMemory: [],
        gameId: game._livesnapGameId ?? defaultGameId(config.seed, config.datetime),
    };
    const views = ctx.views = collectActiveAndStoredLevels(current);
    // Both chains own objects. Recurse through contents or a monster's
    // inventory immediately so the registry retains depth-first order.
    function own(part, head, next = 'nobj') {
        for (const entity of members(head, next)) {
            owners.set(entity, part);
            own(part, next === 'nmon' ? entity.minvent : entity.cobj);
        }
    }

    // During the tutorial gmst_invent orders the suspended real hero's free objects.
    for (const head of [game.invent, game.gg.gmst_invent, game.migrating_objs]) own('global', head);
    for (const head of [game.migrating_mons, game.mydogs]) own('global', head, 'nmon');
    ctx.following = new Set(members(game.mydogs, 'nmon'));
    for (const [ledger, view] of views) {
        const part = `level:${ledger}`;
        own(part, view.fmon, 'nmon');
        own(part, view.fobj);
        own(part, view.level.buriedobjlist);
        own('global', view.billobjs);   // 10.2: used-up shop goods are global, in level batches
    }
    own('global', game.objs_deleted);
    // Free roots have no ownership index (§10.4). Include their contents.
    for (const obj of game.looseObjects ?? [])
        if (obj.o_id && obj.where === NH.OBJ_FREE) own('global', obj);
    // Swallowing lifts the ball and chain off the level's object chains.
    for (const obj of [game.u.uball, game.u.uchain])
        if (obj && !owners.has(obj)) owners.set(obj, 'global');

    ctx.monsters = new Map([...owners.keys()].filter(e => 'm_id' in e).map(m => [m.m_id, m]));
    const shopkeepers = [...ctx.monsters.values()].filter(m => m.mextra?.eshk);
    ctx.billOwner = obj => shopkeepers.find(s => s.mextra.eshk.bill?.slice(0, s.mextra.eshk.billct | 0).some(e => e.bo_id === obj.o_id));

    // Bills, timers and lights use the same traversal. The manifest
    // has a separate ordering rule and never determines these queues.
    const batches = [...views].sort(([a], [b]) => (b === current) - (a === current) || a - b);
    ctx.billObjects = batches.flatMap(([, view]) => objChain.enc(view.billobjs));
    ctx.timerLevels = new Map(batches.flatMap(([ledger, view]) =>
        (view.timers ?? []).map(timer => [timer, `level:${ledger}`])));
    ctx.timers = [...ctx.timerLevels.keys()].map(t => encode(TIMER, t, ctx));
    ctx.lights = batches.flatMap(([, view]) => view.light_sources ?? []).map(light => {
        const part = owners.get(light.id.a_obj ?? light.id.a_monst) ?? 'global';
        return { part, record: lightSource.enc(light, { ...ctx, part }) };
    });
    return ctx;
}

// ── import ─────────────────────────────────────────────────────────────────
// An import runs on a game that newgame() has just built for the same
// character: every table and cache the port keeps exists, and the record
// overwrites the state it names.  prepareSavedCharacterWithoutPrompts() runs before newgame(),
// importPortableSave() after it; the adapter then enters the game loop, which stops
// at the command prompt the record was taken at.

/** FIELDS.md 1984-1997: equipment references and worn masks have one authority. */
function validatePortableWornMasks(parts, refuse) {
    const rules = registry.bitsets, flags = new Map(rules.objectWornMask.flags.map(f => [f.key, BigInt(f.value)]));
    const bits = names => names.reduce((m, name) => m | flags.get(name), 0n);
    const mask = object => BigInt(object?.wornMask ?? 0);
    const objectAt = (ref, part) => parts[refPart(ref, part)]?.entities?.objects?.[ref?.$ref?.split('/').at(-1)];
    const checkSlots = (slots, definitions, inventory, part) => {
        for (const [slot, names] of entries(definitions)) {
            const required = bits(names), object = objectAt(slots?.[slot], part);
            if (slots?.[slot] && (!object || (mask(object) & required) !== required)) refuse(`invalid worn slot ${slot}`);
            for (const other of inventory) {
                if (slot === 'armor' && (mask(other) & flags.get('embedded skin'))) continue;
                if (other !== object && (mask(other) & flags.get(names.at(-1)))) refuse(`competing worn slot ${slot}`);
            }
        }
    };
    const { global } = parts;
    // Active and suspended hero inventories both order global objects.
    for (const hero of [global.hero, global.tutorial?.suspension?.hero].filter(Boolean)) {
        const inventory = (hero.inventory ?? []).map(id => global.entities.objects[id]);
        checkSlots(hero.equipment, rules.heroEquipmentSlots, inventory, 'global');
        checkSlots(hero.punishment, rules.punishmentSlots, inventory, 'global');
    }
    const aggregateMask = bits(rules.monsterAggregateFlags);
    for (const [part, body] of entries(parts)) {
        for (const object of values(body.entities?.objects ?? {}))
            if (mask(object) & ~BigInt(rules.objectWornMask.allowedMask)) refuse('unknown worn bit');
        for (const monster of values(body.entities?.monsters ?? {})) {
            const inventory = (monster.inventory ?? []).map(id => body.entities.objects[id]);
            checkSlots({ primaryWeapon: monster.wielded }, { primaryWeapon: ['primary weapon'] }, inventory, part);
            if (mask(monster) !== inventory.reduce((m, object) => m | (mask(object) & aggregateMask), 0n))
                refuse('monster worn aggregate differs');
        }
    }
}

// A worn slot or linked list can reference a record we have yet to decode.
// Allocate once on first mention, then fill that same object when its part
// arrives. All paths to a given id must still alias after import.
const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0, nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
function importContext(global) {
    const made = new Map();
    return {
        game, global,
        owners: new Map(), made,
        resolveEntity(kind, id) {
            return made.get(id) ?? made.set(id, kind === 'object' ? newobj(OBJECT_SHELL) : { ...MONSTER_SHELL }).get(id);
        },
        command: name => EXTCMDLIST.find(e => e.name === name),
    };
}

function restoreDungeonMetadata(ctx) {
    const { dungeon, knowledge } = ctx.global;
    // Each dungeon tracks whether its themes are loaded. The first
    // loaded dungeon supplies the alignment order shared by all of them.
    const loaded = {};
    let themed;
    game.dungeons.forEach((rec, dnum) => {
        const saved = dungeon.dungeons[dungeonName(dnum)];
        decode(DUNGEON, rec, saved, ctx);
        const order = saved.themedRoomsAlignmentOrder;
        if (order) {
            loaded[dnum] = true;
            themed ??= order;
        }
    });
    game._luathemes_loaded = loaded;
    if (themed) game._themedAlign = themed.map(n => keys(THEME_ALIGNMENTS).find(lua => THEME_ALIGNMENTS[lua] === n));
    game._dungeon_branches = dungeon.branchOrder.map(id => decode(BRANCH, {}, dungeon.branches[id], ctx));
    game._livesnapBranchKeys = keys(dungeon.branches);
    game._livesnapBranchTraversal = dungeon.branchOrder.join();
    game._sp_levchn = dungeon.specialLevelOrder.map(id => decode(SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    decode(LEVEL_ANCHORS, game, dungeon.levelAnchors, ctx);
    decode(DUNGEON_NUMBERS, game, dungeon, ctx);
    (game.svi ??= {}).inv_pos = dungeon.invocationPosition ? point.dec(dungeon.invocationPosition) : { x: 0, y: 0 };
    planeBubbleTraversalIsForward(dungeon.planeBubbleTraversal === 'forward');
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    const genLevels = values(dungeon.generatedLevels);
    game.level_info = mapEntries(genLevels, l => [l.address.ledger, { flags: (l.visited && NH.VISITED) | (l.partExists && NH.LFILE_EXISTS) }]);
    game._mapseen_features = {};
    game._level_msrooms = {};
    for (const [, table] of OVERVIEW_FLAGS) game[table] = {};
    game._mapseen_entries = values(knowledge.levelOverview).map(mem => {
        const seen = decode(LEVEL_MEMORY, { feat: {}, flags: {} }, mem, ctx);
        if (seen.br) seen.br = game._dungeon_branches.find(entry => entry.id === seen.br.id);
        const key = `${seen.lev.dnum}:${seen.lev.dlevel}`;
        const { oracle, castle, castletune, ludios } = seen.flags;
        game._mapseen_features[key] = { ...seen.feat, oracle, castle, castletune, ludios };
        game._level_msrooms[key] = seen.msrooms;
        for (const [flag, table] of OVERVIEW_FLAGS) game[table][key] = seen.flags[flag];
        return assign(seen, seen.lev);
    });
    game._level_custom = mapEntries(genLevels.filter(l => l.annotation != null), l => [annotationKey(l.address.ledger), nativeText.dec(l.annotation)]);
}

function restoreEntityRecords(part, ctx, parts) {
    for (const [id, rec] of entries(part.entities.objects)) {
        // obfree can give a merged floor stack the discarded object's ID.
        // The pending deletion must not reuse the live stack's shell.
        const discarded = rec.placement.kind === 'deleted'
            && values(parts).some(p => p !== part && p.entities?.objects[id]);
        const obj = object.dec(rec, ctx, discarded ? newobj(OBJECT_SHELL) : ctx.resolveEntity('object', id));
        obj.oclass = MKOBJ_OC_CLASS[obj.otyp];
        ctx.owners.set(obj, part.partId);
        // Bootstrap drains objs_deleted before input. Keep these objects in
        // the first undo checkpoint until the prompt installs the queue.
        if (obj.where === NH.OBJ_DELETED) (game._pendingDeleted ??= []).push(obj);
        if (obj.where === NH.OBJ_FREE && obj !== game.u.uball && obj !== game.u.uchain
            && !ctx.global.tutorial.suspension?.hero.inventory.includes(id))
            (game.looseObjects ??= []).push(obj);
    }
    for (const [id, rec] of entries(part.entities.monsters ?? {}))
        restoreMonster(rec, ctx, ctx.resolveEntity('monster', id));
}

// The invisible head helper is the last serialized segment. Reuse the
// node in the tail chain so movement can extend it through either pointer.
function importWorms(part) {
    const slots = value => Array(NH.MAX_NUM_WORMS).fill(value);
    const wheads = slots(null), wtails = slots(null), wgrowtime = slots(0);
    for (const { id, segments, nextGrowthMove } of values(part.entities.worms)) {
        const n = idNum(id);
        const nodes = segments.map(([wx, wy]) => ({ wx, wy }));
        wtails[n] = linkList(nodes, 'nseg');
        wheads[n] = nodes.at(-1) ?? null;
        wgrowtime[n] = Number(nextGrowthMove);
    }
    return { wheads, wtails, wgrowtime };
}

// The saved monster chain is the processing order. A monster can remain
// in that chain without occupying a map square.
function restoreMonsterOccupancy(fmon) {
    const grid = new Map();
    for (const mon of members(fmon, 'nmon')) {
        if (mon === game.u.usteed || mon.mstate & (NH.MON_LIMBO | NH.MON_DETACH)) {
            mon._mapRemoved = true;
            continue;
        }
        const cellIndex = (mon.mx | 0) * 256 + (mon.my | 0);
        const previousOccupant = grid.get(cellIndex);
        if (previousOccupant) previousOccupant._mapRemoved = true;
        grid.set(cellIndex, mon);
    }
}

// Decode positions and map bits before connecting the chains. A stair
// records a local square and a destination level. Its presence neither
// supplies a remote coordinate nor repaints terrain changed by a wizard.
// The active level leaves the store only after all views have been built.
function restoreLevelView(part, base) {
    const { ordering, entities } = part;
    const made = new Map(), room = id => made.get(id) ?? made.set(id, {}).get(id);
    const ctx = { ...base, part: part.partId, room }, level = new GameMap();
    restoreMapMemoryAndDrawnGlyphs(level, part.map, null, ctx, LEVEL_FIRST_X);
    const rooms = part.roomOrder.map(id => assign(
        decode(ROOM, ctx.room(id), part.rooms[id], ctx), { roomnoidx: idNum(id) }));
    const firstSubroom = rooms.findIndex(room => room.roomnoidx >= NH.SUBROOM_BASE);
    level.nroom = firstSubroom < 0 ? rooms.length : firstSubroom;
    level.rooms = [...rooms.slice(0, level.nroom), { hx: -1 }];
    level._subrooms = [...rooms.slice(level.nroom), { hx: -1 }];
    level._nsubroom = rooms.length - level.nroom;
    if (level._nsubroom) level._subrooms.forEach((record, i) => { level.rooms[NH.SUBROOM_BASE + i] = record; });
    for (const record of rooms) record.nsubrooms = record.sbrooms.length;
    const described = part.extensions?.[MAP_DESCRIPTIONS]?.descriptions;
    if (described) level.mapdesc = mapEntries(described, ({ position, ...desc }) => [String(position), desc]);
    level.bonesinfo = cemetery.dec(entities.cemetery, ctx);
    level.damagelist = shopDamage.dec(entities.shopDamage, ctx);
    level.doors = part.doors.map(point.dec);
    level.doorindex = level.doors.length;
    decode(LEVEL_FLAGS, level.flags, part.flags, ctx);
    for (const { at: [x, y], objects } of ordering.piles) level.levelObjects[x][y] = pileChain.dec(objects, ctx);
    level.buriedobjlist = objChain.dec(ordering.buriedObjects, ctx);
    // Entity dictionaries have no traversal semantics. Rebuild each
    // chain in the sequence given by its corresponding ordering array.
    const ordered = (name, read = row => row) => ordering[name].map(id => read(entities[name][id]));
    const traps = ordered('traps', row => decode(TRAP, TRAP_SHELL(), row, ctx));
    const ftrap = linkList(traps, 'ntrap');
    level.traps = traps.toReversed();   // the port's array is in creation order, the chain newest first
    const stairs = stairChain.dec(ordered('stairs'), ctx);
    const fmon = monChain.dec(ordering.monsters, ctx);
    restoreMonsterOccupancy(fmon);
    const omoves = Number(part.lastActiveMove);
    const regionList = ordered('regions', row => region.dec(row, { ...ctx, lastActive: omoves }));
    return {
        level, omoves, stairs, fmon, fobj: objChain.dec(ordering.floorObjects, ctx), ftrap,
        exclusion_zones: exclusions.dec(part.exclusions, ctx),
        engravings: new Map(ordered('engravings', row => decode(ENGRAVING, { off: 0, remembered_off: 0 }, row, ctx))
            .reverse().map(e => [`${e.engr_x},${e.engr_y}`, e])),
        worms: importWorms(part), bubbles: part.waterLevel ? waterLevel.toSnapshot(part.waterLevel) : null, timers: [], light_sources: [],
        regions: { regions: regionList, n_regions: regionList.length, max_regions: part.regionAllocationCapacity ?? regionList.length },
        // the bill objects whose shopkeeper lives here, in the global order (10.2)
        billobjs: objChain.dec(ctx.global.ordering.billObjects.filter(id =>
            ctx.global.entities.objects[id].placement.shopkeeper.$ref.startsWith(`${part.partId}#`)), ctx),
        ...arrivalAreas.dec(part.arrival, ctx),
        track: decode(HERO_TRACK.slice(1), {}, part.heroTrack, ctx),
    };
}

/**
 * Timers and light sources go to the batch of the part that owns their target (10.2, 10.3):
 *   - `batchOf`: `'global'` or `currentPart` -> `active`; other `level:<N>` -> `views.get(N)`.
 *   - Timers (`timerQueue`): routed by `record.target.level ?? ctx.owners.get(timer.arg.a_obj)`;
 *     active timers link via `.next` into `game.gt.timer_base`.
 *   - Light sources (`ordering.lightSources`): routed by `$ref` part prefix (`'global'` when local);
 *     active lights pass `active.light_sources.reverse()` to `lights_rest_snapshot()` (which prepends each).
 */
function restoreTimerQueueAndLightSourceOrder(parts, views, currentPart, ctx) {
    const active = { timers: [], light_sources: [] }, { global } = parts;
    const batchOf = part => part === 'global' || part === currentPart ? active : views.get(idNum(part)) ?? active;
    for (const id of global.scheduler.timerQueue) {
        const rec = global.entities.timers[id], timer = decode(TIMER, { needs_fixup: 0, next: null }, rec, ctx);
        batchOf(rec.target.level ?? ctx.owners.get(timer.arg.a_obj)).timers.push(timer);
    }
    for (const ref of global.ordering.lightSources) {
        const part = refPart(ref), id = ref.$ref.split('/').at(-1);
        batchOf(part).light_sources.push(lightSource.dec(parts[part].entities.lightSources[id], ctx));
    }
    (game.gt ??= {}).timer_base = linkList(active.timers);
    lights_rest_snapshot({ global: active.light_sources.reverse(), local: [] });   // it prepends each in turn
}

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there (glyph and terrain) and draws what a fresh look shows.  The
// record's memory is the exporter's: put it back.  With the exporter's drawnGlyphs the map
// window becomes the exporter's too: each square shows its entry, or else
// its remembered glyph (FIELDS.md, "Drawn glyphs"); a record without the
// list keeps the redraw.  Also called by `restoreLevelView()` with `x0 = 0, drawnGlyphs = null`.
function restoreMapMemoryAndDrawnGlyphs(level, { memory, columns }, drawnGlyphs, ctx, startX = TTY_FIRST_X) {
    if (startX === LEVEL_FIRST_X) level._livesnapConstantColumns = mapEntries([['columns', columns, 'mapColumns'], ['memory', memory, 'cellMemoryColumns']],
        ([group, data, def]) => [group, keys(data).filter(f => f !== 'lastSeenTerrain'
            && data[f].every(value => jsonEqual(value, columnDefault(f, def))))]);
    const colEntries = entries(columns), drawn = drawnGlyphs && new Map(drawnGlyphs.map(e => [e.y * NH.COLNO + e.x, e.glyph]));
    // mapCell.dec consumes these scalars immediately; reuse the row across cells.
    const cell = { terrain: 'stone' };
    forEachCell(level.locations, startX, (loc, cellIndex, x, y) => {
        for (const [key, vals] of colEntries) cell[key] = vals[cellIndex];
        mapCell.dec(cell, ctx, loc);
        const rem = memory.rememberedGlyph?.[cellIndex] ?? { kind: 'unexplored' };
        loc.remembered_glyph = glyph.dec(rem, ctx);
        loc.lastseentyp = terrain.dec(memory.lastSeenTerrain?.[cellIndex] ?? 'stone');
        if (drawn) drawGlyph(x, y, loc, drawn.get(cellIndex) ?? rem, ctx);
    });
}

function importKnowledge(ctx) {
    const { knowledge, progress, staticOverlays } = ctx.global;
    for (const [, col] of OBJECT_KNOWLEDGE) game[col] = {};
    for (const { key, cIndex = key } of [...enums.object, ...values(types.objects).map(t => ({ key: moduleKey(t) }))]) {
        if (!knowledge.objectTypeKnowledge[key]) continue;
        const row = decode(OBJECT_KNOWLEDGE, {}, knowledge.objectTypeKnowledge[key], ctx);
        for (const [col, val] of entries(row)) if (val != null) game[col][cIndex] = val;
    }
    restoreObjectDefinitionsAndAppearances(staticOverlays);
    game._disco = discoveries(knowledge.objectDiscoveries);
    game.quest_status = decode(QUEST, game.quest_status, progress.quest, ctx);
    game._tune = progress.castleTune;
    game.artidisco = progress.artifactDiscoveryOrder.map(artifactKey.dec);
    oracle_keys(progress.remainingOracles);
    // end.c save_killers: immediate attribution and the ordered delayed chain are independent.
    (game.svk ??= {}).killer = {
        id: 0, format: 0, name: '', ...progress.immediateKiller && decode(KILLER, {}, progress.immediateKiller, ctx),
        next: delayedKillers.dec(progress.delayedKillers, ctx),
    };
    game.mvitals = vitality.dec(progress.monsterVitality ?? {}, ctx, knowledge.eggKnowledge);
    game._artiexist = artifacts.dec(progress.artifacts, ctx);
}

/** 11.4: the shuffled appearances, materials and probabilities of the object table. */
function restoreObjectDefinitionsAndAppearances({ objectDefinitions, appearanceDefinitions }) {
    for (const { key, cIndex } of [...enums.object, ...enums.objectAppearance]) {
        const slot = objectDefinitions[key] ?? appearanceDefinitions[key];
        const shown = slot.descriptionSource ? objectSlot.dec(slot.descriptionSource) : cIndex;
        materials[cIndex] = materialKey.dec(slot.material);
        probabilities[cIndex] = slot.generationProbability ?? 0;
        // the port keeps appearance columns only for the ranges o_init.c shuffles
        if (cIndex in game._objDescrIdx) {
            game._objDescrIdx[cIndex] = shown;
            game._objDescriptions[cIndex] = OC_DESCR[shown];
            game._objColors[cIndex] = colorKey.dec(slot.color);
        }
        if (cIndex in game._objMaterials) game._objMaterials[cIndex] = materials[cIndex];
        if (cIndex in game._objTough) game._objTough[cIndex] = slot.tough;
    }
    classTotals.fill(0);
    probabilities.forEach((prob, otyp) => { classTotals[MKOBJ_OC_CLASS[otyp]] += prob; });
    const wandDirection = objectDefinitions['wand of nothing'].directionBehavior;
    if (wandDirection !== 'none') Objects.setWandDirection(ZAP_DIRECTIONS.indexOf(wandDirection));
}

function validatePortableSettings(record, config, global, presentation, refuse) {
    // FIELDS.md 747-754, 3073-3079: compile saved rules before publishing a game.
    const flags = global.gameplayFlags;
    for (const rules of [flags?.autopickupExceptions, flags?.messageRules,
        presentation?.displayOptions?.menuColorRules])
        for (const { pattern } of rules ?? []) compileRulePattern(nativeText.dec(pattern));
    // FIELDS.md 760-773: bindings and autocomplete overrides name real commands.
    const boundKeys = new Set();
    for (const { key, command } of flags.commandBindings ?? []) {
        const code = txt2key(key);
        // Portable spellings can alias one byte (^J and <enter>, for example).
        if (!/^(?:(?:M-)?(?:[ -~]|\^[!-~])|<(?:space|enter|esc|del)>)$/.test(key)
            || !code || boundKeys.has(code))
            refuse('invalid or duplicate command binding key');
        boundKeys.add(code);
        if (command === 'nothing' || Commands.spkeys_binds.some(binding => binding.name === command)) continue;
        const match = /^([^()]+)(?:\((.+)\))?$/.exec(command);
        const entry = EXTCMDLIST.find(e => e.name === match?.[1] && !(e.flags & NH.INTERNALCMD));
        if (!entry || !!(entry.flags & NH.CMD_PARAM) !== (match[2] !== undefined) || (match[2]?.length ?? 0) > 30)
            refuse(`invalid command binding ${command}`);
    }
    const commands = new Set();
    for (const { command } of flags?.commandAutocompletions ?? []) {
        if (!EXTCMDLIST.some(e => e.name === command) || commands.has(command)) refuse(`invalid autocomplete ${command}`);
        commands.add(command);
    }
    validateLaunchConfig(record, config, refuse);
    const modules = record.config?.jsModules;
    if (Array.isArray(modules) && !modules.length) refuse('empty jsModules must be omitted');
    // Export includes only enabled modules. Match them as an ordered
    // subsequence of the launch listing, allowing extra disabled modules.
    // Sort file entries within a module, preserving the source text exactly.
    const moduleSourceFingerprint = ({ id, entry, files }) => JSON.stringify([id, entry, entries(files ?? {}).sort()]);
    const configuredModuleFingerprints = (config?.jsModules ?? []).map(moduleSourceFingerprint);
    let searchFrom = 0;
    for (const mod of modules ?? []) {
        searchFrom = configuredModuleFingerprints.indexOf(moduleSourceFingerprint(mod), searchFrom) + 1;
        if (!searchFrom) refuse(`module ${mod.id} is not configured as the record has it`);
    }
    const modExt = global.extensions?.[MODULES];
    if (modExt) {
        const modIds = new Set(ids(modExt.modules ?? []));
        if (!modIds.size) refuse('modules extension cannot be empty');
        for (const id of keys(modExt.moduleState ?? {})) if (!modIds.has(id)) refuse(`moduleState names unlisted module ${id}`);
    }
    const nextLight = Number(global.identity?.nextLightSource ?? 0);
    for (const { $ref } of global.ordering?.lightSources ?? []) {
        const m = /\/light:(\d+)$/.exec($ref);
        if (m && Number(m[1]) >= nextLight) refuse('nextLightSource not above live light');
    }
}
