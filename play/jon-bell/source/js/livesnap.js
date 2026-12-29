import * as C from './livesnap_codecs.js';
import { HERO } from './livesnap_hero.js';
import { object } from './livesnap_objects.js';
import { MONSTER, MONSTER_SHELL, levelAddress, restoreMonster } from './livesnap_monsters.js';
import {
    ARTIFACT, BRANCH, DUNGEON, DUNGEON_NUMBERS, ENGRAVING, HERO_TRACK, KILLER, LEVEL_ANCHORS, LEVEL_FLAGS, LEVEL_MEMORY,
    LEVEL_MEMORY_FLAGS, MONSTER_VITALITY, QUEST, SPECIAL_LEVEL, TIMER, TRAP, TRAP_SHELL,
    arrivalAreas, cemetery, delayedKillers, exclusions, fruits, glyph, lightSource, mapCell, objectDirection,
    objectTypeKnowledge, region, levelRoom, shopDamage, stairwayChain, waterLevel,
} from './livesnap_map_levels.js';
import { GAMEPLAY_FLAGS, IDENTITY, PLAYER, TIME } from './livesnap_options.js';
import { COMMAND_CONTEXT, resumableCommandWork } from './livesnap_command_context.js';
import { DISPLAY_OPTIONS, MAP_WINDOW, menuColor, menuAttribute, symbolNames } from './livesnap_presentation.js';
import { MODULES, preservedAllDefaultColumnsFromImport, applySchemaDefaults, columnDefault } from './livesnap_defaults.js';
import { exportMessageHistory, restoreMessageHistory } from './livesnap_history.js';
import * as Tty from './livesnap_tty.js';
import { spkeys_binds } from './cmd.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import { txt2key } from './options.js';
import { regcomp } from './posixregex.js';
import { NH, game, listNodes, ext, types, idsOf as ids } from './runtime.js';
import { ledger_no, In_hell } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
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
import { bubbles_up } from './mkmaze.js';
import { quest_text_loaded } from './nhlib.js';
import { light_chain, lights_rest_snapshot as prependLightSourcesSnapshot } from './light.js';
import * as Worm from './worm.js';
import * as Region from './region.js';
import * as Objects from './o_init.js';

const { keys, values, entries, fromEntries, assign } = Object;
const { encode, decode, int64, nativeText, mapEntries, idNum } = C;
// A settled command boundary becomes a portable bundle; Undo remains owned by the session.
const RULESET = C.registry.ruleset;
const SESSION_FORMAT = 'mazes-phase2-session-3';
const MATCHED_CONFIG_KEYS = ['seed', 'datetime', 'tzOffset', 'nethackrc', 'unix_username', 'configfile_path'];
const MAP_DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
const withLaunchDefaults = config => ({ ...config, tzOffset: config?.tzOffset ?? 0, nethackrc: config?.nethackrc ?? '' });

// All five documents use the same format version. Only some carry a ruleset.
const header = kind => ({ format: `nethack-livesnap-${kind}-1`, schemaVersion: 1 });
const partRef = part => ({ partId: part.partId, format: part.format });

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
    levels.sort((a, b) => a.levelId < b.levelId ? -1 : 1);
    parts.presentation = Tty.presentationDocument(
        game.level, topline, parts.global.history, { ...ctx, part: currentLevel, wallSet: wallSet(game.u.uz) },
    );
    const moves = int64.enc(game.moves);
    const manifest = {
        ...header('manifest'), profile: 'continuous', ruleset: RULESET,
        gameId: ctx.gameId, generation: moves,
        checkpoint: { kind: 'top-level-command-boundary', moves, inputSequence: moves, turnSequence: moves },
        currentLevel, global: partRef(parts.global), levels,
        requirements: [
            ...values(parts).some(p => p.extensions?.[MAP_DESCRIPTIONS]) ? [MAP_DESCRIPTIONS] : [],
            // An opaque optional extension must not become a required capability.
            ...keys(parts.global.extensions).filter(
                requiredCapability => requiredCapability === MODULES || game._livesnapRequirements?.includes(requiredCapability),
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
    record.game = applySchemaDefaults(record.game, 'omit');
    return record;
}

const SQUEAKY_BOARD_MAX_NOTE_INDEX = 11;
const refuse = why => { throw new Error(`livesnap: ${why}`); };

// Preflight runs before the adapter closes the current session.
export function preflightEnvelopeAndConfigBeforeClose(record, config) {
    const { format, settings, config: savedConfig, game: bundle } = record ?? {};
    if (format !== SESSION_FORMAT) refuse(`not a ${SESSION_FORMAT} record`);
    if (typeof settings?.historyEnabled !== 'boolean') refuse('missing or invalid settings');
    if (typeof savedConfig?.datetime !== 'string' || !/^\d{14}$/.test(savedConfig.datetime)) refuse('invalid datetime');
    const { global, presentation } = bundle?.parts ?? {};
    const ruleset = bundle?.manifest?.ruleset;
    if (!global || ruleset?.name !== RULESET.name || ruleset.variant !== RULESET.variant
        || !['5.0.0', '5.0.1'].includes(ruleset.version)) refuse('unsupported ruleset');
    if (bundle.format !== 'nethack-livesnap-bundle-1') refuse('invalid bundle format');
    const levelParts = (bundle.manifest.levels ?? []).map(level => level.part?.partId);
    if (!levelParts.includes(bundle.manifest.currentLevel)) refuse(`level part ${bundle.manifest.currentLevel} is missing`);
    for (const partId of levelParts) {
        if (!bundle.parts[partId]) refuse(`level part ${partId} is missing`);
        for (const trap of values(bundle.parts[partId].entities?.traps ?? {}))
            if (trap.noteIndex !== undefined
                && (!Number.isInteger(trap.noteIndex) || trap.noteIndex < 0 || trap.noteIndex > SQUEAKY_BOARD_MAX_NOTE_INDEX))
                refuse(`squeaky board noteIndex out of range 0..${SQUEAKY_BOARD_MAX_NOTE_INDEX}`);
    }
    validatePortableWornMasks(bundle.parts);
    for (const id of global.ordering?.billObjects ?? []) {
        const shopkeeper = entityAt(bundle.parts, global.entities.objects[id]?.placement.shopkeeper);
        if (!shopkeeper?.extra.shopkeeper) refuse(`bill object ${id} has no shopkeeper`);
    }
    if (global.rng?.boundaryReseeding) refuse('boundary reseeding is not supported');
    const flags = global.gameplayFlags;
    validateRulesAndSymbols(flags, presentation?.displayOptions ?? {});
    validateCommandBindings(flags.commandBindings ?? []);
    validateCommandAutocompletions(flags.commandAutocompletions ?? []);
    validateLaunchConfig(record, config);
    validateModules(savedConfig?.jsModules, global.extensions?.[MODULES], config?.jsModules ?? []);
    validateLightSourceIds(global);
}

function validateLaunchConfig(record, config) {
    const launchConfig = withLaunchDefaults(config), savedConfig = withLaunchDefaults(record.config);
    for (const key of MATCHED_CONFIG_KEYS) if (savedConfig[key] !== launchConfig[key]) refuse(`launch setting ${key} differs from the record`);
}

function enabledModuleIdentities() {
    const enabledLoadedModules = ext.loaded();
    return enabledLoadedModules.map(({ id, version, content }) => ({ id, version, namespace: content?.namespace ?? null }));
}
function modulesExtension() {
    const typeList = (table, like) => values(table).map(t => ({ key: C.moduleKey(t), ...like && { like: like.enc(t.like) } }));
    const modules = enabledModuleIdentities();
    return modules.length ? { [MODULES]: {
        modules,
        moduleState: structuredClone(game.ext.state),
        objectTypes: typeList(types.objects, C.objectKey), monsterTypes: typeList(types.monsters, C.monsterKey),
        artifactTypes: typeList(types.artifacts),
    } } : {};
}

const MODULE_NAMESPACE_RE = /^[a-z][a-z0-9_]{1,31}$/;

function validateModules(savedSources, savedState, launchModules) {
    if (Array.isArray(savedSources) && !savedSources.length) refuse('empty jsModules must be omitted');
    if (Boolean(savedSources?.length) !== Boolean(savedState)) refuse('jsModules and modules extension disagree');
    const moduleSourceFingerprint = ({ id, entry, files }) => JSON.stringify([id, entry, entries(files ?? {}).sort()]);
    const launchSources = launchModules.map(moduleSourceFingerprint);
    let launchIdx = 0;
    for (const mod of savedSources ?? []) {
        launchIdx = launchSources.indexOf(moduleSourceFingerprint(mod), launchIdx) + 1;
        if (!launchIdx) refuse(`module ${mod.id} is not configured as the record has it`);
    }
    if (!savedState) return;
    const savedModules = savedState.modules ?? [];
    const savedIds = new Set(ids(savedModules));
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
            const typeNamespace = typeof entry?.key === 'string' && entry.key.startsWith('mod:') ? entry.key.split(':')[1] : null;
            if (!typeNamespace || !savedNamespaces.has(typeNamespace)) refuse(`type ${entry?.key} outside saved namespaces`);
        }
    }
}

const MAX_COMMAND_PARAMETER_LENGTH = 30;
const PM_MONK = 336, WEAPON_CLASS = 2, OBJ_FREE = 0, OBJ_DELETED = 9, MAX_TYPE = 37;
const MAX_NUM_WORMS = 32, MON_DETACH = 2, MON_MIGRATING = 4, MON_LIMBO = 8;
const nonflyer_vs_liquid = 268435456, candrown_vs_liquid = 536870912, NHCORE_ENTER_TUTORIAL = 5, NHCORE_LEAVE_TUTORIAL = 6;
const CMD_PARAM = 16384, INTERNALCMD = 64, SUBROOM_BASE = 41, VISITED = 1, LFILE_EXISTS = 4, MV_KNOWS_EGG = 8;

function validateCommandBindings(bindings) {
    const boundKeys = new Set();
    for (const { key, command } of bindings) {
        const code = txt2key(key);
        if (!/^(?:(?:M-)?(?:[ -~]|\^[!-~])|<(?:space|enter|esc|del)>)$/.test(key)
            || !code || boundKeys.has(code))
            refuse('invalid or duplicate command binding key');
        boundKeys.add(code);
        if (command === 'nothing' || spkeys_binds.some(binding => binding.name === command)) continue;
        const [, name, parameter] = /^([^()]+)(?:\((.+)\))?$/.exec(command) ?? [];
        const entry = EXTCMDLIST.find(e => e.name === name && !(e.flags & INTERNALCMD));
        if (!entry || (!(entry.flags & CMD_PARAM) && parameter !== undefined) || parameter?.length > MAX_COMMAND_PARAMETER_LENGTH)
            refuse(`invalid command binding ${command}`);
    }
}

function validateCommandAutocompletions(autocompletions) {
    const commands = new Set();
    for (const { command } of autocompletions) {
        if (!EXTCMDLIST.some(e => e.name === command) || commands.has(command)) refuse(`invalid autocomplete ${command}`);
        commands.add(command);
    }
}

function validateRulesAndSymbols(flags, { menuColorRules, primarySymbolOverrides = [], rogueSymbolOverrides = [] }) {
    for (const { colorSpec } of menuColorRules ?? []) {
        const [color, attribute = 'none'] = colorSpec.split(/&(.*)/s);
        menuColor.dec(color);
        menuAttribute.dec(attribute);
    }
    for (const rules of [flags?.autopickupExceptions, flags?.messageRules, menuColorRules])
        for (const { pattern } of rules ?? []) regcomp(C.nativeText.dec(pattern));
    for (const { symbol } of [...primarySymbolOverrides, ...rogueSymbolOverrides]) symbolNames.dec(symbol);
}

function validateLightSourceIds(global) {
    const nextLight = Number(global.identity?.nextLightSource ?? 0);
    for (const { $ref } of global.ordering?.lightSources ?? []) {
        const lightNumber = /\/light:(\d+)$/.exec($ref)?.[1];
        if (Number(lightNumber) >= nextLight) refuse('nextLightSource not above live light');
    }
}

function entityAt(parts, ref, part = 'global') {
    const [kind, id] = ref?.$ref.split('/').slice(-2) ?? [];
    return parts[C.refPart(ref, part)]?.entities[kind]?.[id];
}

const W_ARM = 1, W_ARMOR = 127, W_WEP = 256, W_QUIVER = 512, W_SWAPWEP = 1024, W_ART = 4096, W_ARTI = 8192;
const W_AMUL = 65536, W_RINGL = 131072, W_RINGR = 262144, W_TOOL = 524288;
const W_SADDLE = 1048576, W_BALL = 2097152, W_CHAIN = 4194304, I_SPECIAL = 536870912;
const OBJECT_WORN_MASK = BigInt(W_ARMOR | W_WEP | W_QUIVER | W_SWAPWEP | W_ART | W_ARTI
    | W_AMUL | W_RINGL | W_RINGR | W_TOOL | W_SADDLE | W_BALL | W_CHAIN | I_SPECIAL);
const monsterAggregateFlags = BigInt(W_ARMOR | W_AMUL | W_SADDLE);
function validatePortableWornMasks(parts) {
    const rules = C.registry.bitsets, flags = new Map(rules.objectWornMask.flags.map(f => [f.key, BigInt(f.value)]));
    const bits = names => names.reduce((m, name) => m | flags.get(name), 0n);
    const mask = object => BigInt(object?.wornMask ?? 0);
    const checkSlots = (slots, definitions, inventory, part) => {
        for (const [slot, names] of entries(definitions)) {
            const required = bits(names), object = entityAt(parts, slots?.[slot], part);
            if (slots?.[slot] && (!object || (mask(object) & required) !== required)) refuse(`invalid worn slot ${slot}`);
            for (const other of inventory) {
                if (slot === 'armor' && (mask(other) & flags.get('embedded skin'))) continue;
                if (other !== object && (mask(other) & flags.get(names.at(-1)))) refuse(`competing worn slot ${slot}`);
            }
        }
    };
    const { global } = parts;
    for (const hero of [global.hero, global.tutorial?.suspension?.hero].filter(Boolean)) {
        const inventory = (hero.inventory ?? []).map(id => global.entities.objects[id]);
        checkSlots(hero.equipment, rules.heroEquipmentSlots, inventory, 'global');
        checkSlots(hero.punishment, rules.punishmentSlots, inventory, 'global');
    }
    for (const [part, body] of entries(parts)) {
        for (const object of values(body.entities?.objects ?? {}))
            if (mask(object) & ~OBJECT_WORN_MASK) refuse('unknown worn bit');
        for (const monster of values(body.entities?.monsters ?? {})) {
            const inventory = (monster.inventory ?? []).map(id => body.entities.objects[id]);
            checkSlots({ primaryWeapon: monster.wielded }, { primaryWeapon: ['primary weapon'] }, inventory, part);
            if (mask(monster) !== inventory.reduce((m, object) => m | (mask(object) & monsterAggregateFlags), 0n))
                refuse('monster worn aggregate differs');
        }
    }
}

// Decode over the bootstrap game; finish RNG, recall and tty state at its first prompt.
export async function importPortableSave(record) {
    const { manifest, parts } = applySchemaDefaults(record.game, 'restore');
    const { currentLevel, levels, gameId } = manifest;
    const { global, presentation } = parts;
    const { commandContext: commands, extensions, history, ordering } = global;
    const savedTty = presentation?.extensions?.[Tty.TTY_EXTENSION];
    // Restore byte strings before the field codecs see their Unicode values.
    if (!savedTty) Tty.restoreSplitText(parts);
    Tty.restoreNativeText({ manifest, parts }, savedTty);
    const modules = extensions?.[MODULES];
    const saved = modules?.modules ?? [], loaded = enabledModuleIdentities();
    // Check the identity fields in launch order, regardless of JSON property order.
    if (saved.length !== loaded.length || saved.some((mod, i) =>
        keys(loaded[i]).some(key => mod[key] !== loaded[i][key])))
        refuse('saved module identity or order differs');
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
    // zap.c makewish defers only after getlin reports a gone terminal.
    if (game.context.resume_wish) iflags.term_gone = 1;
    adj_erinys(u.ualign.abuse);
    const [cachedOn, special] = savedTty?.tutorialAlignment
        ?? [commands.monsterAlignmentCacheMove, commands.monsterAlignmentCacheSpecialLevel];
    align_shift_cache([Number(cachedOn), game._sp_levchn.find(lev => special && `level:${ledger_no(lev.dlevel)}` === special) ?? null]);
    for (const part of values(parts)) if (part.entities) restoreEntityRecords(part, ctx, parts);
    game.migrating_mons = C.monChain.dec(ordering.migratingMonsters, ctx);
    // The ordering array alone restores the follower chain. Placement marks followers on export.
    game.mydogs = C.monChain.dec(ordering.followersInTransit, ctx);
    _gm_migrating().migrating_objs = C.objChain.dec(ordering.migratingObjects, ctx);
    // The port reads punishment through both the global and hero worn-slot views.
    game.uball = u.uball; game.uchain = u.uchain;
    let activePart, activeMons, reflections, heroCell, heroMemory;
    restoreWornSlotExtrinsics();
    importKnowledge(ctx);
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
            if (owner && (mask & ~(W_SWAPWEP | W_QUIVER)) && !MKOBJ_OC_OPROP[owner.otyp]
                && (mask !== W_WEP || owner.oclass === WEAPON_CLASS || is_weptool(owner)))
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
            .map(id => [idNum(id), restoreLevelView(parts[id], ctx)]));
        game.levelStore = views;
        game._livesnapLevelOrder = [...views.keys()];
        // the current level leaves the store and becomes the level in play
        const current = ledger_no(u.uz), view = views.get(current);
        views.delete(current);
        game.level_info[current].flags &= ~LFILE_EXISTS;   // do.c:1651: a level is filed when it is left
        for (const stored of views.values()) stored.level.flags.stasis_until -= stored.omoves;   // save.c:570
        clear_level_structures();
        game.gx.xstart = game.gy.ystart = 0;    // mklev.c:1555 leaves the map origin zero; nhlobj.c:424 still reads it
        assign(game, C.pick(view, LEVEL_PIECES));
        assign(game._track, view.track);
        _engr_map.clear();
        for (const [positionKey, engr] of view.engravings) _engr_map.set(positionKey, engr);
        activePart = parts[currentLevel];
        if (activePart.waterLevel) waterLevel.dec(activePart.waterLevel);
        Worm.worms_rest_snapshot(view.worms);
        Region.regions_rest_snapshot(view.regions, 0, true);
        activeMons = listNodes(game.fmon, 'nmon');
        for (const mon of activeMons) if (onLevelWormNumber(mon)) await Worm.place_wsegs(mon, null);
        iflags.purge_monsters = activeMons.filter(m => (m.mstate & MON_DETACH) && m.mhp <= 0).length;
        game.pending_terrain_effects = activeMons.reduce((mask, m) => mask | (m.mstate & (nonflyer_vs_liquid | candrown_vs_liquid)), 0);
        restoreTimerQueueAndLightSourceOrder(parts, views, currentLevel, ctx);
        // derivations.json monster-template-from-species, for the hero's current form
        const mnum = u.umonnum;
        assign(game.youmonst, { mnum, data_mndx: mnum, data: permonstTemplate(mnum) });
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
        game.ffruit = fruits.dec(global.staticOverlays.fruits);
    }

    async function restorePresentationAndTty() {
        const { mapWindow, displayOptions, statusTimeShown, messageWindow } = presentation ?? {};
        const drawnGlyphs = presentation?.drawnGlyphs || null;
        const colors = iflags.customcolors !== false, symbols = iflags.customsymbols !== false;
        const statusLines = iflags.wc2_statuslines ?? 2;
        if (mapWindow) decode(MAP_WINDOW, game, mapWindow, ctx);
        if (displayOptions) decode(DISPLAY_OPTIONS, game, displayOptions, ctx);
        if (statusLines !== (iflags.wc2_statuslines ?? 2)) Display.newclipping();
        // Reuse the saved viewport before docrt parks the import cursor on the hero.
        const ttyFields = savedTty?.fields;
        if (ttyFields) for (const key of ['_ttyClipY', '_ttyClipYmax', '_dfr_pre_msg', '_dfr_post_msg'])
            if (key in ttyFields) game[key] = ttyFields[key];
        // Sync aliased color flag and drop stale bootstrap terrain status before redraw.
        iflags.use_color = iflags.wc_color !== false;
        delete game._gm_use_color;
        delete iflags._blTerrain;
        iflags.terrain_typ = MAX_TYPE;
        // the top line's and the status lines' own bookkeeping (display.js, botl.js) is still the newly built game's
        for (const key of keys(game)) if (/^_(topl|prevmsg|more|botl|bl[A-Z]|status)/.test(key)) delete game[key];

        await Tty.redrawWithoutLearning(ctx, activeMons, colors, symbols, savedTty, importKnowledge);
        // Supplied drawn glyphs already resolve reflections, including
        // hallucinations. Suspend live overlays through the first input paint
        // to avoid resolving the same reflection twice.
        reflections = !savedTty && drawnGlyphs !== null && structuredClone(game.ext.reflect);
        if (reflections) game.ext.reflect = {};
        // Keep terrain announcements suppressed for both the saved glyphs
        // and the later restoration of the private buffer.
        Tty.paintWithoutTerrainAnnouncements(() => restoreMapMemoryAndDrawnGlyphs(game.level, activePart.map,
            drawnGlyphs, { ...ctx, wallSet: wallSet(game.u.uz) }));
        heroCell = game.level.at(game.u.ux, game.u.uy);
        heroMemory = heroCell?.remembered_glyph;
        // Public object glyphs name the prototype; own saves retain module memory separately.
        for (const [part, cellIndex, id] of savedTty?.moduleMemory ?? []) {
            const level = part === currentLevel ? game.level : game.levelStore.get(idNum(part))?.level;
            const [x, y] = C.cellXY(cellIndex);
            const loc = level?.locations[x]?.[y];
            if (loc?.remembered_glyph) loc.remembered_glyph.mod_id = id;
        }
        if (statusTimeShown != null) await Tty.showStatusTime(Number(statusTimeShown));
        restoreMessageHistory(history, messageWindow, savedTty?.checkpointDisplaced);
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
        if (resumableCommandWork(game)) game._topl_move = pendingToplineMove;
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
        const pending = history.pendingMessage, len = game._msg_history.length, off = history.messageRecallOffset;
        if (off) assign(game, {
            _prevmsg_next: pending && off === len ? -2 : len - Number(!!pending) - off,
            _prevmsg_history_length: len, _prevmsg_combo: off,
            _prevmsg_emptyTopl: !pending, _prevmsg_cycleEmpty: !pending, _prevmsg_emptyLen: len,
        });
        game.coreCtx = isaac64Stream.dec(global.rng.core);
        game.dispCtx = isaac64Stream.dec(global.rng.display);
        if (savedTty) return Tty.restorePrivateTty(savedTty, history, len, ctx);

        // Portable-only import keeps the redraw. It populated just one
        // status bank. Seed both so the next HP or Pw drop compares correctly.
        for (const slots of values(game._blPctSlots ?? {})) slots.fill(slots[0] || slots[1]);
    }
}

function exportPortablePrngStreams() {
    const reseededLuaStream = isaac64_init(littleEndianSeedBytes(game.currentSeed));
    return {
        core: isaac64Stream.enc(game.coreCtx), display: isaac64Stream.enc(game.dispCtx),
        lua: isaac64Stream.enc(reseededLuaStream),
    };
}

/** Make newgame() build the record's character without asking anything. */
export function prepareSavedCharacterWithoutPrompts(record) {
    const { player } = record.game.parts.global;
    decode(PLAYER.filter(([name]) => ['role', 'race', 'initialGender'].includes(name)), game, player, { game });
    // Keep matching launch bytes in case the 31-byte limit split a UTF-8 character.
    if (String(nativeText.enc(game.plname)) !== player.name) game.plname = nativeText.dec(player.name);
    game.flags.initalign = C.enums.alignment.findIndex(e => e.key === player.alignment);
    game.tutorial_set_in_config = true;
    const savedIds = ids(record.config.jsModules ?? []);
    const extraStayDisabled = ids(ext.list()).filter(id => savedIds.includes(id));
    game.ext.enabled = extraStayDisabled;
}

const pileChain = C.chain('object', 'nexthere');
const keyRecordsById = records => mapEntries(records, record => [record.id, record]);
const GLOBAL_TABLES = [
    ['identity', IDENTITY], ['time', TIME], ['player', PLAYER],
    ['gameplayFlags', GAMEPLAY_FLAGS], ['hero', HERO], ['commandContext', COMMAND_CONTEXT],
];

// ── export ─────────────────────────────────────────────────────────────────
const u64Hex = { enc: word => word.toString(16).padStart(16, '0'), dec: hex => BigInt(`0x${hex}`) };
const isaac64Stream = C.recordOf(u64Hex, {
    algorithm: ['', C.constant('isaac64')],
    algorithmVersion: ['', C.constant(1)],
    wordEncoding: ['', C.constant('u64-lower-hex-16')],
    accumulator: 'a',
    lastResult: 'b',
    counter: 'c',
    remaining: ['n', C.int],
    memory: ['m', C.listOf(u64Hex)],
    results: ['r', C.listOf(u64Hex)],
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
        ...C.pick(game, LEVEL_PIECES), omoves: game.moves, track: game._track, engravings: _engr_map,
        worms: Worm.worms_save_snapshot(), regions: { ...Region.regions_save_snapshot(), current: true },
        timers: listNodes(game.gt?.timer_base), light_sources: listNodes(light_chain()),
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
        ([entity]) => [C.entityId(kind, entity), encodeRow(entity, ctx)]);
    return {
        monsters: rows('m_id', 'monster', m => encode(MONSTER, m, ctx)),
        objects: rows('o_id', 'object', object.enc),
    };
}
const lightSourcesForPart = ctx => ctx.lights.filter(l => l.part === ctx.part).map(l => l.record);

const COLNO = 80, ROWNO = 21, MAP_COLUMN_CELLS = 1680, LEVEL_FIRST_X = 0;

// A column covers the entire map (80 × 21 cells), one value per y * width + x.
// Compress whole columns only. Default cells inside a present column stay.
// Upstream memory comes from rememberedGlyph and lastSeenTerrain. Its
// decomposed fields have no independent source. Empty object and
// objectColor columns both use null, even for a colored remembered glyph.
function compressMapColumns(level, ctx) {
    const mapColumn = value => Array(MAP_COLUMN_CELLS).fill(value);
    const allColumns = {}, rememberedGlyph = [], lastSeenTerrain = [], glyphCtx = { ...ctx };
    C.forEachCell(level.locations, LEVEL_FIRST_X, (loc, cellIndex) => {
        const cell = mapCell.enc(loc);
        // Insertion order is the first row-major occurrence of each field.
        for (const f of keys(cell)) {
            const col = allColumns[f] ??= mapColumn(columnDefault(f));
            col[cellIndex] = cell[f];
        }
        glyphCtx.loc = loc;
        if (game._epyxPhys && loc.remembered_glyph?.mod_id) ctx.moduleMemory.push([ctx.part, cellIndex, loc.remembered_glyph.mod_id]);
        rememberedGlyph.push(glyph.enc(loc.remembered_glyph, glyphCtx));
        lastSeenTerrain.push(C.terrain.enc(loc.lastseentyp));
    });
    function hasNonDefaultCell(field, column) {
        const defaultValue = columnDefault(field);
        return column.some(value => value !== defaultValue);
    }
    const columns = fromEntries(entries(allColumns).filter(([f, col]) => hasNonDefaultCell(f, col)));
    // Export these columns again even while every live cell holds the default.
    const presentInImport = level._livesnapDefaultColumnsPresentInImport;
    for (const f of presentInImport?.columns ?? []) columns[f] ??= mapColumn(columnDefault(f));
    return {
        width: COLNO, height: ROWNO, cellOrder: 'row-major-yx', columns,
        memory: {
            ...mapEntries((presentInImport?.memory ?? []).filter(f => f !== 'rememberedGlyph'),
                f => [f, mapColumn(columnDefault(f, 'cellMemoryColumns'))]),
            ...(rememberedGlyph.some(s => s.kind !== 'unexplored') || presentInImport?.memory.includes('rememberedGlyph')) && { rememberedGlyph },
            ...hasNonDefaultCell('terrain', lastSeenTerrain) && { lastSeenTerrain },
        },
    };
}

/** The level's wall glyph family (display.c back_to_glyph). */
const wallSet = uz => NH.In_mines(uz) ? 'Mines' : In_hell(uz) ? 'Gehennom' : NH.Is_knox_level(uz) ? 'Fort Ludios'
    : NH.In_sokoban(uz) ? 'Sokoban' : 'main';

// On the level chain a limbo worm carries a detached segment count.
const onLevelWormNumber = mon => !(mon.mstate & MON_MIGRATING) && mon.wormno;

// For each chain keep the records keyed by id and the traversal order
// separately. In particular piles and floorObjects link the same objects
// through different pointers. Preserve exclusion rectangles as filed,
// including the row runs a previous permutation may have produced.
function exportLevelEntitiesAndOrdering(ledger, view, base) {
    const part = `level:${ledger}`, uz = C.ledgerLevel(ledger), { level } = view;
    const ctx = { ...base, part, wallSet: wallSet(uz) };
    // The sentinel after the 40 main slots puts the first subroom at room:41.
    const rooms = [...level.rooms.slice(0, level.nroom), ...(level._subrooms ?? []).slice(0, level._nsubroom | 0)];
    ctx.roomIds = new Map(rooms.map((record, i) => [record, `room:${i < level.nroom ? i : SUBROOM_BASE + i - level.nroom}`]));
    const roomRecords = rooms.map(record => ({ id: ctx.roomIds.get(record), ...levelRoom.enc(record, ctx) }));
    const stairs = stairwayChain.enc(view.stairs, ctx);
    const traps = listNodes(view.ftrap, 'ntrap').map(t => encode(TRAP, t, ctx));
    // the port's engraving table is in creation order; C's chain has the newest first
    const engravings = [...view.engravings ?? []].reverse().map(([positionKey, engr]) => {
        const [engr_x, engr_y] = positionKey.split(',').map(Number);
        return encode(ENGRAVING, { ...engr, engr_x, engr_y }, ctx);
    });
    const worms = (view.worms?.wtails ?? []).flatMap((tail, n) => tail ? [{
        id: `worm:${n}`, monster: C.monsterRef.enc(listNodes(view.fmon, 'nmon').find(m => onLevelWormNumber(m) === n), ctx),
        segments: listNodes(tail, 'nseg').map(seg => [seg.wx, seg.wy]), nextGrowthMove: int64.enc(view.worms.wgrowtime[n]),
    }] : []);
    const live = view.regions?.regions?.slice(0, view.regions.n_regions) ?? [];
    const regions = live.map((reg, i) => ({ id: `region:${i + 1}`,
        ...region.enc(reg, { ...ctx, lastActive: view.omoves, current: !!view.regions.current }) }));
    // Each of these chains supplies both a dictionary and its ordered
    // ids. Keep the same field order in both sections of the record.
    const chains = entries({ traps, engravings, stairs, regions, lightSources: lightSourcesForPart(ctx), worms });
    // `ordering.piles` walks `levelObjects[x][y]` in row-major order via `pileChain` (`nexthere`),
    // independent of `ordering.floorObjects` (`objChain.enc(view.fobj)` along `nobj`).
    const piles = [];
    C.forEachCell(level.levelObjects, LEVEL_FIRST_X, (pile, cellIndex, x, y) => {
        if (pile) piles.push({ at: [x, y], objects: pileChain.enc(pile) });
    });
    const exportedStasisUntilMove = (level.flags.stasis_until ?? 0) + (view.stored ? view.omoves : 0);
    return {
        ...header('level'), ruleset: RULESET, partId: part, levelId: part,
        identity: levelAddress.enc(uz, ctx), lastActiveMove: int64.enc(view.omoves),
        regionAllocationCapacity: view.regions?.current ? view.regions.max_regions | 0 : live.length,
        flags: encode(LEVEL_FLAGS, { ...level.flags, stasis_until: exportedStasisUntilMove }, ctx),
        arrival: arrivalAreas.enc(view, ctx),
        map: compressMapColumns(level, ctx), doors: level.doors.slice(0, level.doorindex).map(C.point.enc),
        rooms: keyRecordsById(roomRecords), roomOrder: ids(roomRecords),
        entities: {
            ...ownedEntities(ctx),
            ...mapEntries(chains, ([name, rows]) => [name, keyRecordsById(rows)]),
            cemetery: cemetery.enc(level.bonesinfo, ctx), shopDamage: shopDamage.enc(level.damagelist, ctx),
        },
        ordering: {
            monsters: C.monChain.enc(view.fmon), floorObjects: C.objChain.enc(view.fobj),
            buriedObjects: C.objChain.enc(level.buriedobjlist), piles,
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
    const byYThenX = ({ position: [x1, y1] }, { position: [x2, y2] }) => y1 - y2 || x1 - x2;
    const descriptions = entries(level.mapdesc ?? {}).map(([xy, d]) => ({ position: xy.split(',').map(Number), ...d })).sort(byYThenX);
    return descriptions.length ? { [MAP_DESCRIPTIONS]: { descriptions } } : {};
}

// ── 11 dungeon, knowledge, progress, overlays ──────────────────────────────
/** The port keeps a level's #annotate text in game._level_custom["dnum:dlevel"] (dungeon.js). */
const levelKey = ({ dnum, dlevel }) => `${dnum}:${dlevel}`;
const themeAlignment = C.choicePairs([['lawful', 'law'], ['neutral', 'neutral'], ['chaotic', 'chaos']]);
const DUNGEON_META = [
    ...DUNGEON_NUMBERS,
    ...C.fields({
        levelAnchors: ['', C.record(LEVEL_ANCHORS)],
        planeBubbleTraversal: ['', C.moduleVariable(bubbles_up, C.choicePairs([['forward', true], ['reverse', false]]))],
        invocationPosition: ['svi.inv_pos', {
            enc: pos => pos?.x ? C.point.enc(pos) : null,
            dec: wire => wire ? C.point.dec(wire) : { x: 0, y: 0 },
        }],
    }),
];
function exportDungeonState(ctx) {
    const branches = game._dungeon_branches.map(right => encode(BRANCH, right, ctx));
    // The dictionary's insertion order can differ from the traversal order (floating branches).
    const traversal = ids(branches);
    const unchanged = game._livesnapBranchTraversal === traversal.join();
    const branchRecords = unchanged ? game._livesnapBranchKeys.map(id => branches.find(entry => entry.id === id)) : branches;
    const specialLevels = mapEntries(game._sp_levchn, (s, i) => [`special:${i + 1}`, encode(SPECIAL_LEVEL, s, ctx)]);
    const generated = new Set([...ctx.views.keys(),
        ...keys(game.level_info ?? {}).filter(l => game.level_info[l].flags & VISITED).map(Number),
        ...(game._mapseen_entries ?? []).map(ledger_no)]);
    return {
        dungeons: mapEntries(game.dungeons, (d, dnum) => [C.dungeonName(dnum), {
            ...encode(DUNGEON, d, ctx),
            // nhlib.lua's shuffled align[], once makerooms() has loaded this dungeon's themed rooms
            themedRoomsAlignmentOrder: game._luathemes_loaded?.[dnum] ? game._themedAlign.map(themeAlignment.enc) : null,
        }]),
        // C sorts a branch whose near end is not placed yet after all the others
        branches: keyRecordsById(branchRecords),
        branchOrder: unchanged ? traversal
            : ids(branches.toSorted((a, b) => Number(a.endpointA.kind === 'unplaced') - Number(b.endpointA.kind === 'unplaced'))),
        specialLevels, specialLevelOrder: keys(specialLevels),
        generatedLevels: mapEntries([...generated], ledger => [`level:${ledger}`, {
            level: `level:${ledger}`, address: levelAddress.enc(C.ledgerLevel(ledger), ctx),
            visited: !!(game.level_info?.[ledger]?.flags & VISITED), partExists: ctx.views.has(ledger),
            annotation: C.optionalText.enc(game._level_custom?.[levelKey(C.ledgerLevel(ledger))]),
        }]),
        ...encode(DUNGEON_META, game, ctx),
    };
}

// The port keeps mapseen's flags (all LEVEL_MEMORY_FLAGS except `oracle`) in `_level_<table>` maps.
const tableNames = { unreachable: 'notreachable', sokosolved: 'soko_solved' };
const OVERVIEW_FLAGS = LEVEL_MEMORY_FLAGS.filter(([, flag]) => flag !== 'oracle')
    .map(([, flag]) => [flag, '_level_' + (tableNames[flag] ?? flag)]);
function overviewEntry(seen, ctx) {
    const ledger = ledger_no(seen);
    const key = levelKey(seen), feat = game._mapseen_features?.[key] ?? seen.feat ?? {};
    const flags = { ...seen.flags, oracle: feat.oracle };
    for (const [flag, table] of OVERVIEW_FLAGS)
        flags[flag] = game[table]?.[key] ?? seen.flags?.[flag];
    const memory = encode(LEVEL_MEMORY, {
        // The mapseen entry already has the dnum and dlevel needed by the level codec.
        ...seen, lev: seen, feat, flags,
        custom: game._level_custom?.[key], msrooms: game._level_msrooms?.[key],
        // FIELDS 11.2: recalc_mapseen has not necessarily cloned this cemetery yet.
        final_resting_place: seen.final_resting_place ?? ctx.views.get(ledger)?.level?.bonesinfo,
    }, ctx);
    memory.rooms.push(...seen.anonymousRoomMemory ?? []);
    return [`level:${ledger}`, memory];
}
function exportKnowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: discoveryOrder(game._disco),
        objectTypeKnowledge: fromEntries([
            ...C.enums.object.map(({ key, cIndex }) => [key, objectTypeKnowledge.enc(cIndex)]),
            ...values(types.objects).map(modObj => {
                const key = C.moduleKey(modObj);
                return [key, { ...objectTypeKnowledge.enc(key), encountered: true, nameKnown: true }];
            }),
        ]),
        levelOverview: mapEntries((game._mapseen_entries ?? []).filter(seen => !seen.duplicate), seen => overviewEntry(seen, ctx)),
        eggKnowledge: eggKnowledge(game.mvitals),
    };
}

// Object classes are nonnegative integer indices, so values() visits
// them in numeric order even when a higher class was discovered first.
const discoveryOrder = disco => values(disco ?? {}).flatMap(list => list.filter(Boolean).map(C.objectKey.enc));
function discoveries(discovered) {
    const disco = {};
    for (const otyp of discovered.map(C.objectKey.dec)) (disco[MKOBJ_OC_CLASS[otyp]] ??= []).push(otyp);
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
            if (eggs?.[key]) row.mvflags |= MV_KNOWS_EGG;
            if (values(row).some(Boolean)) table[i] = row;
        }
        return table;
    },
});
const artifacts = progressTable(C.artifactKey, ARTIFACT);
const vitality = progressTable(C.monsterKey, MONSTER_VITALITY);
const eggKnowledge = vitals => mapEntries(
    C.monsterKey.all().filter(([, mndx]) => vitals?.[mndx]?.mvflags & MV_KNOWS_EGG),
    ([key]) => [key, true],
);
/** The suspended ordinary game shares the active game's entity registry. */
const suspendedRealGame = () => ({ ...game, u: copy_you(game.gg.gmst_ubak ?? game.u), invent: game.gg.gmst_invent,
    spl_book: game.gg.gmst_spl_book, context: { travel: false }, unweapon: false, youmonst: { cham: -1 } });
function exportTutorialState(ctx) {
    const gg = game.gg;
    let suspension = null;
    if (gg.gmst_stored) {
        const parked = suspendedRealGame(), suspendedFreePlacementInv = listNodes(parked.invent, 'nobj');
        const isEmbeddedSkin = o => (o.owornmask & (W_ARM | I_SPECIAL)) === (W_ARM | I_SPECIAL);
        parked.u.uskin = suspendedFreePlacementInv.find(isEmbeddedSkin) ?? null;
        for (const [mask, slot] of worn)
            parked.u[slot] = suspendedFreePlacementInv.find(o => (o.owornmask & mask) && !(slot === 'uarm' && isEmbeddedSkin(o))) ?? null;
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

const PROGRESS = C.fields({
    quest: ['quest_status', C.record(QUEST)],
    artifacts: ['_artiexist', artifacts],
    artifactDiscoveryOrder: ['artidisco', {
        enc: list => (list ?? []).filter(Boolean).map(C.artifactKey.enc),
        dec: wire => wire.map(C.artifactKey.dec),
    }],
    monsterVitality: ['mvitals', {
        enc: (v, ctx) => vitality.enc(v, ctx),
        dec: (w, ctx) => vitality.dec(w ?? {}, ctx, ctx.global.knowledge.eggKnowledge),
    }],
    remainingOracles: ['', C.moduleVariable(oracle_keys, C.same)],
    castleTune: ['_tune', C.text],
    immediateKiller: ['svk.killer', {
        enc: (k, ctx) => k?.name ? encode(KILLER, k, ctx) : null,
        dec: (w, ctx) => ({ id: 0, format: 0, name: '', ...w && decode(KILLER, {}, w, ctx), next: null }),
    }],
    delayedKillers: ['svk.killer.next', delayedKillers],
});

// o_init keeps these three tables live across shuffles and restores.
// Read the wand direction separately, since that scalar changes on each reset.
const { materials, probabilities, classTotals } = Objects.object_runtime_save_snapshot();
const colorKey = C.vocabulary.color, materialKey = C.vocabulary.material;
const WAN_NOTHING = 416, ZAP_CLASSES = ['wand', 'spellbook'];
/** The mutable part of one object-table slot (o_init.c shuffles and gem probabilities). */
function objectDefinition({ cIndex, class: oclass }) {
    const shown = game._objDescrIdx?.[cIndex] ?? cIndex;
    return {
        unidentifiedDescription: Object.hasOwn(game._objDescriptions ?? {}, cIndex) ? game._objDescriptions[cIndex] : OC_DESCR[shown] ?? null,
        color: colorKey.enc(game._objColors?.[cIndex] ?? MKOBJ_OC_COLOR[cIndex]),
        material: materialKey.enc(materials[cIndex]),
        tough: Objects.object_tough(cIndex), generationProbability: probabilities[cIndex],
        directionBehavior: objectDirection.enc(
            game._objDirections?.[cIndex]
                ?? (cIndex === WAN_NOTHING && Objects.isWanNothingNodir() ? 1 : OC_DIR[cIndex]),
            ZAP_CLASSES.includes(oclass),
        ),
        descriptionSource: shown === cIndex ? null : C.objectSlot.enc(shown),
    };
}
function exportStaticOverlays() {
    return {
        fruits: fruits.enc(game.ffruit),
        objectDefinitions: fromEntries([
            ...C.enums.object.map(e => [e.key, objectDefinition(e)]),
            // 4.1.1: a module type is its `like` type's slot with its own material, never generated
            ...values(types.objects).map(type => {
                const like = C.objectType(type.like);
                return [C.moduleKey(type), {
                    ...objectDefinition(like), unidentifiedDescription: null, descriptionSource: null, generationProbability: 0,
                    ...like.class === 'wand' && { directionBehavior: 'non-directional' },
                    ...type.material !== undefined && { material: materialKey.enc(type.material) },
                }];
            }),
        ]),
        appearanceDefinitions: mapEntries(C.enums.objectAppearance, e => {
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
const upstreamScriptState = () => ({ kind: 'upstream-5.0.0',
    data: {
        callbacks: mapEntries(TUTORIAL_LUA_CALLBACKS, ([name, key], i) => [name, game.nhcb_counts?.[i] ? [key] : []]),
        tutorialTransitionAvailable: !!game.nhcore_call_available?.[NHCORE_ENTER_TUTORIAL],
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
        progress: encode(PROGRESS, game, ctx), staticOverlays: exportStaticOverlays(),
        scriptState: upstreamScriptState(), history: exportMessageHistory(ctx),
        entities: {
            ...ownedEntities(ctx),
            timers: keyRecordsById(ctx.timers), lightSources: keyRecordsById(lightSourcesForPart(ctx)),
        },
        ordering: {
            migratingMonsters: C.monChain.enc(game.migrating_mons), migratingObjects: C.objChain.enc(game.migrating_objs),
            billObjects: ctx.billObjects, followersInTransit: C.monChain.enc(game.mydogs),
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
function exportContext(config, current) {
    const owners = new Map();
    const ctx = {
        game, part: 'global', owners, moduleMemory: [],
        gameId: game._livesnapGameId ?? `game:${config.seed}:${config.datetime}`,
    };
    const views = ctx.views = collectActiveAndStoredLevels(current);
    // Both chains own objects. Recurse through contents or a monster's
    // inventory immediately so the registry retains depth-first order.
    function own(part, head, next = 'nobj') {
        for (const entity of listNodes(head, next)) {
            owners.set(entity, part);
            own(part, next === 'nmon' ? entity.minvent : entity.cobj);
        }
    }

    // During the tutorial gmst_invent orders the suspended real hero's free objects.
    for (const head of [game.invent, game.gg.gmst_invent, game.migrating_objs]) own('global', head);
    for (const head of [game.migrating_mons, game.mydogs]) own('global', head, 'nmon');
    ctx.following = new Set(listNodes(game.mydogs, 'nmon'));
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
        if (obj.o_id && obj.where === OBJ_FREE) own('global', obj);
    // Swallowing lifts the ball and chain off the level's object chains.
    for (const obj of [game.u.uball, game.u.uchain])
        if (obj && !owners.has(obj)) owners.set(obj, 'global');

    ctx.monsters = new Map([...owners.keys()].filter(e => 'm_id' in e).map(m => [m.m_id, m]));
    const shopkeepers = [...ctx.monsters.values()].filter(m => m.mextra?.eshk);
    ctx.billOwner = obj => shopkeepers.find(s => s.mextra.eshk.bill?.slice(0, s.mextra.eshk.billct | 0).some(e => e.bo_id === obj.o_id));

    // Bills, timers and lights use the same traversal. The manifest
    // has a separate ordering rule and never determines these queues.
    const batches = [...views].sort(([a], [b]) => Number(b === current) - Number(a === current) || a - b);
    ctx.billObjects = batches.flatMap(([, view]) => C.objChain.enc(view.billobjs));
    ctx.timerLevels = new Map(batches.flatMap(([ledger, view]) =>
        (view.timers ?? []).map(timer => [timer, `level:${ledger}`])));
    ctx.timers = [...ctx.timerLevels.keys()].map(t => encode(TIMER, t, ctx));
    const isLiveLight = ({ id }) => owners.has(id.a_obj ?? id.a_monst) || id.a_monst === game.youmonst;
    ctx.lights = batches.flatMap(([, view]) => view.light_sources ?? []).filter(isLiveLight).map(light => {
        const part = owners.get(light.id.a_obj ?? light.id.a_monst) ?? 'global';
        return { part, record: lightSource.enc(light, { ...ctx, part }) };
    });
    return ctx;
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
        const part = C.refPart(ref), id = ref.$ref.split('/').at(-1);
        batchOf(part).light_sources.push(lightSource.dec(parts[part].entities.lightSources[id], ctx));
    }
    (game.gt ??= {}).timer_base = C.linkList(active.timers);
    prependLightSourcesSnapshot({ global: active.light_sources.reverse(), local: [] });   // it prepends each in turn
}

// ── import ─────────────────────────────────────────────────────────────────
// An import runs on a game that newgame() has just built for the same
// character: every table and cache the port keeps exists, and the record
// overwrites the state it names.  prepareSavedCharacterWithoutPrompts() runs before newgame(),
// importPortableSave() after it; the adapter then enters the game loop, which stops
// at the command prompt the record was taken at.

// A worn slot or linked list can reference a record we have yet to decode.
// Allocate once on first mention, then fill that same object when its part
// arrives. All paths to a given id must still alias after import.
const OBJECT_SHELL = { nobj: null, nexthere: null, cobj: null, oextra: null, lua_ref_cnt: 0, in_use: 0,
    nomerge: 0, named_how: 0, usecount: 0, ox: 0, oy: 0 };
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
    let themedAlignments;
    game._luathemes_loaded = {};
    game.dungeons.forEach((rec, dnum) => {
        const saved = dungeon.dungeons[C.dungeonName(dnum)];
        decode(DUNGEON, rec, saved, ctx);
        if (saved.themedRoomsAlignmentOrder) game._luathemes_loaded[dnum] = true;
        themedAlignments ??= saved.themedRoomsAlignmentOrder;
    });
    if (themedAlignments) game._themedAlign = themedAlignments.map(themeAlignment.dec);
    game._dungeon_branches = dungeon.branchOrder.map(id => decode(BRANCH, {}, dungeon.branches[id], ctx));
    game._livesnapBranchKeys = keys(dungeon.branches);
    game._livesnapBranchTraversal = dungeon.branchOrder.join();
    game._sp_levchn = dungeon.specialLevelOrder.map(id => decode(SPECIAL_LEVEL, { flags: {} }, dungeon.specialLevels[id], ctx));
    decode(DUNGEON_META, game, dungeon, ctx);
    quest_text_loaded(ctx.global.scriptState.data.questTextLoaded);
    const genLevels = values(dungeon.generatedLevels);
    game.level_info = mapEntries(genLevels, l => [l.address.ledger, { flags: (l.visited && VISITED) | (l.partExists && LFILE_EXISTS) }]);
    game._mapseen_features = {};
    game._level_msrooms = {};
    game._level_custom = {};
    for (const [, table] of OVERVIEW_FLAGS) game[table] = {};
    game._mapseen_entries = values(knowledge.levelOverview).map(mem => {
        const seen = decode(LEVEL_MEMORY, { feat: {}, flags: {} }, { ...mem, rooms: mem.rooms.filter(room => room.room !== null) }, ctx);
        seen.anonymousRoomMemory = mem.rooms.filter(room => room.room === null);
        if (seen.br) seen.br = game._dungeon_branches.find(entry => entry.id === seen.br.id);
        const key = levelKey(seen.lev);
        game._mapseen_features[key] = { ...seen.feat, ...C.pick(seen.flags, ['oracle', 'castle', 'castletune', 'ludios']) };
        game._level_msrooms[key] = seen.msrooms;
        if (seen.custom != null) game._level_custom[key] = seen.custom;
        for (const [flag, table] of OVERVIEW_FLAGS) game[table][key] = seen.flags[flag];
        return assign(seen, seen.lev);
    });
    for (const l of genLevels) if (l.annotation != null)
        game._level_custom[levelKey(C.ledgerLevel(l.address.ledger))] = nativeText.dec(l.annotation);
}

function restoreEntityRecords(part, ctx, parts) {
    for (const [id, rec] of entries(part.entities.objects)) {
        // obfree can give a merged floor stack the discarded object's ID.
        // The pending deletion must not reuse the live stack's shell.
        const deletedCollidesWithLiveStack = rec.placement.kind === 'deleted'
            && values(parts).some(p => p !== part && p.entities?.objects[id]);
        const obj = object.dec(rec, ctx, deletedCollidesWithLiveStack ? newobj(OBJECT_SHELL) : ctx.resolveEntity('object', id));
        obj.oclass = MKOBJ_OC_CLASS[obj.otyp];
        ctx.owners.set(obj, part.partId);
        // Bootstrap drains objs_deleted before input. Keep these objects in
        // the first undo checkpoint until the prompt installs the queue.
        if (obj.where === OBJ_DELETED) (game._pendingDeleted ??= []).push(obj);
        if (obj.where === OBJ_FREE && obj !== game.u.uball && obj !== game.u.uchain
            && !ctx.global.tutorial.suspension?.hero.inventory.includes(id))
            (game.looseObjects ??= []).push(obj);
    }
    for (const [id, rec] of entries(part.entities.monsters ?? {}))
        restoreMonster(rec, ctx, ctx.resolveEntity('monster', id));
}

// The invisible head helper is the last serialized segment. Reuse the
// node in the tail chain so movement can extend it through either pointer.
function importWorms(part) {
    const slots = value => Array(MAX_NUM_WORMS).fill(value);
    const wheads = slots(null), wtails = slots(null), wgrowtime = slots(0);
    for (const { id, segments, nextGrowthMove } of values(part.entities.worms)) {
        const n = idNum(id);
        const nodes = segments.map(([wx, wy]) => ({ wx, wy }));
        wtails[n] = C.linkList(nodes, 'nseg');
        wheads[n] = nodes.at(-1) ?? null;
        wgrowtime[n] = Number(nextGrowthMove);
    }
    return { wheads, wtails, wgrowtime };
}

// The saved monster chain is the processing order. A monster can remain
// in that chain without occupying a map square.
function restoreMonsterOccupancy(fmon) {
    const grid = new Map();
    for (const mon of listNodes(fmon, 'nmon')) {
        if (mon === game.u.usteed || mon.mstate & (MON_LIMBO | MON_DETACH)) {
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
    level._livesnapDefaultColumnsPresentInImport = {
        columns: preservedAllDefaultColumnsFromImport(part.map.columns, 'mapColumns'),
        memory: preservedAllDefaultColumnsFromImport(part.map.memory, 'cellMemoryColumns'),
    };
    const rooms = part.roomOrder.map(id => assign(
        levelRoom.dec(part.rooms[id], ctx, null, ctx.room(id)), { roomnoidx: idNum(id) }));
    const firstSubroom = rooms.findIndex(room => room.roomnoidx >= SUBROOM_BASE);
    level.nroom = firstSubroom < 0 ? rooms.length : firstSubroom;
    level.rooms = [...rooms.slice(0, level.nroom), { hx: -1 }];
    level._subrooms = [...rooms.slice(level.nroom), { hx: -1 }];
    level._nsubroom = rooms.length - level.nroom;
    if (level._nsubroom) level._subrooms.forEach((record, i) => { level.rooms[SUBROOM_BASE + i] = record; });
    for (const record of rooms) record.nsubrooms = record.sbrooms.length;
    const described = part.extensions?.[MAP_DESCRIPTIONS]?.descriptions;
    if (described) level.mapdesc = mapEntries(described, ({ position, ...desc }) => [String(position), desc]);
    level.bonesinfo = cemetery.dec(entities.cemetery, ctx);
    level.damagelist = shopDamage.dec(entities.shopDamage, ctx);
    level.doors = part.doors.map(C.point.dec);
    level.doorindex = level.doors.length;
    decode(LEVEL_FLAGS, level.flags, part.flags, ctx);
    const floorStacks = level.levelObjects;
    for (const { at: [x, y], objects } of ordering.piles) floorStacks[x][y] = pileChain.dec(objects, ctx);
    level.buriedobjlist = C.objChain.dec(ordering.buriedObjects, ctx);
    // Entity dictionaries have no traversal semantics. Rebuild each
    // chain in the sequence given by its corresponding ordering array.
    const ordered = (name, read = row => row) => ordering[name].map(id => read(entities[name][id]));
    const traps = ordered('traps', row => decode(TRAP, TRAP_SHELL(), row, ctx));
    const ftrap = C.linkList(traps, 'ntrap');
    level.traps = traps.toReversed();   // the port's array is in creation order, the chain newest first
    const stairs = stairwayChain.dec(ordered('stairs'), ctx);
    const fmon = C.monChain.dec(ordering.monsters, ctx);
    restoreMonsterOccupancy(fmon);
    const omoves = Number(part.lastActiveMove);
    const regionList = ordered('regions', row => region.dec(row, { ...ctx, lastActive: omoves }));
    return {
        level, omoves, stairs, fmon, fobj: C.objChain.dec(ordering.floorObjects, ctx), ftrap,
        exclusion_zones: exclusions.dec(part.exclusions, ctx),
        engravings: new Map(ordered('engravings', row => decode(ENGRAVING, { off: 0, remembered_off: 0 }, row, ctx))
            .reverse().map(e => [`${e.engr_x},${e.engr_y}`, e])),
        worms: importWorms(part), bubbles: part.waterLevel ? waterLevel.toSnapshot(part.waterLevel) : null, timers: [], light_sources: [],
        regions: { regions: regionList, n_regions: regionList.length, max_regions: part.regionAllocationCapacity ?? regionList.length },
        // The bill objects whose shopkeeper lives here, in the global order (10.2).
        // One in transit left its bill on the level in play.
        billobjs: C.objChain.dec(ctx.global.ordering.billObjects.filter(id => {
            const owner = C.refPart(ctx.global.entities.objects[id].placement.shopkeeper);
            return part.partId === (owner === 'global' ? ctx.global.hero.level : owner);
        }), ctx),
        ...arrivalAreas.dec(part.arrival, ctx),
        track: decode(HERO_TRACK.slice(1), {}, part.heroTrack, ctx),
    };
}

// docrt() looks again at every square in view, which rewrites what the hero
// remembers there (glyph and terrain) and draws what a fresh look shows.  The
// record's memory is the exporter's: put it back.  With the exporter's drawnGlyphs the map
// window becomes the exporter's too: each square shows its entry, or else
// its remembered glyph (FIELDS.md, "Drawn glyphs"); a record without the
// list keeps the redraw.  Also called by `restoreLevelView()` with `x0 = 0, drawnGlyphs = null`.
function restoreMapMemoryAndDrawnGlyphs(level, { memory, columns }, drawnGlyphs, ctx, startX = Tty.TTY_FIRST_X) {
    const colEntries = entries(columns);
    const overrides = drawnGlyphs === null ? null : new Map(drawnGlyphs.map(e => [e.y * COLNO + e.x, e.glyph]));
    // mapCell.dec consumes these scalars immediately; reuse the row across cells.
    const cell = { terrain: 'stone' };
    C.forEachCell(level.locations, startX, (loc, cellIndex, x, y) => {
        for (const [key, vals] of colEntries) cell[key] = vals[cellIndex];
        mapCell.dec(cell, ctx, loc);
        const rem = memory.rememberedGlyph?.[cellIndex] ?? { kind: 'unexplored' };
        loc.remembered_glyph = glyph.dec(rem, ctx);
        loc.lastseentyp = C.terrain.dec(memory.lastSeenTerrain?.[cellIndex] ?? 'stone');
        if (overrides !== null) Tty.drawGlyph(x, y, loc, overrides.get(cellIndex) ?? rem, ctx);
    });
}

function importKnowledge(ctx) {
    const { knowledge, progress, staticOverlays } = ctx.global;
    game._oc_name_known = {}; game._oc_encountered = {}; game._oc_uname = {}; game._oc_price_seen = {};
    for (const { key, cIndex = key } of [...C.enums.object, ...values(types.objects).map(t => ({ key: C.moduleKey(t) }))]) {
        if (knowledge.objectTypeKnowledge[key]) objectTypeKnowledge.dec(knowledge.objectTypeKnowledge[key], cIndex);
    }
    restoreObjectDefinitionsAndAppearances(staticOverlays);
    game._disco = discoveries(knowledge.objectDiscoveries);
    decode(PROGRESS, game, progress, ctx);
}

/** 11.4: the shuffled appearances, materials and probabilities of the object table. */
function restoreObjectDefinitionsAndAppearances({ objectDefinitions, appearanceDefinitions }) {
    game._objDirections = {};
    for (const { key, cIndex } of [...C.enums.object, ...C.enums.objectAppearance]) {
        const slot = objectDefinitions[key] ?? appearanceDefinitions[key];
        const shown = slot.descriptionSource ? C.objectSlot.dec(slot.descriptionSource) : cIndex;
        materials[cIndex] = game._objMaterials[cIndex] = materialKey.dec(slot.material);
        probabilities[cIndex] = slot.generationProbability ?? 0;
        game._objDescrIdx[cIndex] = shown;
        game._objDescriptions[cIndex] = slot.unidentifiedDescription;
        game._objColors[cIndex] = colorKey.dec(slot.color);
        game._objTough[cIndex] = slot.tough;
        if (slot.directionBehavior !== undefined) {
            const direction = objectDirection.dec(slot.directionBehavior, ZAP_CLASSES.includes(C.objectType(cIndex).class), OC_DIR[cIndex]);
            if (direction >= 0 && direction !== OC_DIR[cIndex]) game._objDirections[cIndex] = direction;
        }
    }
    classTotals.fill(0);
    probabilities.forEach((prob, otyp) => { classTotals[MKOBJ_OC_CLASS[otyp]] += prob; });
    const wandDirection = objectDefinitions['wand of nothing'].directionBehavior;
    if (wandDirection !== 'none') Objects.setWandDirection(objectDirection.dec(wandDirection, true));
}
