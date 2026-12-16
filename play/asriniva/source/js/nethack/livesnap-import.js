import { reflectionBacking } from './livesnap-glyph.js';
import ruleset from '../../phase2/state/nethack-5.0.0.json' with {type:'json'};
import { installPendingTransfer, pendingTransferExtension } from './extension-travel.js';
import { transferTutorialWarning } from './livesnap-tutorial-warning.js';
import { transferTutorialSuspension } from './livesnap-tutorial.js';
import { writeBubbles } from './livesnap-bubbles.js';
import { installPendingRegions, pendingRegionExtension, pendingRegionTypes, writeRegions } from './livesnap-regions.js';
import { transferCallbacks } from './livesnap-callbacks.js';
import { installNativeTypes } from './extension-types.js';
import { installMapDescriptions, mapDescriptionExtension } from './map-descriptions.js';
import { createNativeRecordViews } from './native/record-views.js';
import { sameJson, decodeNativeText, encodeNativeText, delayedShapeChanges, enumIndex, enums, gameGlobals, writeRng, reservedLuaStream, savedLedger } from './livesnap-state.js';
import { cemeteryBytesExtension, levelFlags, writeLevelFeatures, writeMap } from './livesnap-level.js';
import { transferHero } from './livesnap-hero.js';
import { overlapRowExtension, inactiveMessageRowExtension, displayedGoldExtension, displayedPowerExtension, initialThreeLineClip, mapTtyExtension, messageBytesExtension, restoreUtf8Shadow, wishBytesExtension, writeDisplayFlags, writePresentation } from './livesnap-presentation.js';
import { menuToggles, soundOptionExtension, configOptionsExtension, crashOptionsExtension, writeCrashOptions, ttyOptionsExtension, mapOptionsExtension, wizardOptionFields, wizardOptionsExtension, writeOptions } from './livesnap-options.js';
import { tutorialAlignmentCache, writeContext } from './livesnap-context.js';
import { annotationBytesExtension, fruitBytesExtension, killerBytesExtension, nativeSpelling, overviewFallbackExtension, transferWorld, typeNameBytesExtension } from './livesnap-world.js';
import { validateDocuments, validateReferences } from './livesnap-validation.js';
import { installQueues, savedLevelQueues, validateTimers, validateLights } from './livesnap-queues.js';
import { emptyExtrasExtension, partitionBillObjects, writeEntities } from './livesnap-entities.js';

// Validate the portable envelope before allocating a game or opening a file.
const own = (value, key) => Object.hasOwn(value, key);
function requireValue(test, message) {
    if (!test) throw new TypeError('Invalid Livesnap: ' + message);
}
function object(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function closed(value, required, optional = []) {
    return object(value) && required.every(key => own(value, key)) &&
        Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function validatePendingRegions(part) {
    if (!own(part.extensions ?? {}, pendingRegionExtension)) return;
    const saved = part.extensions[pendingRegionExtension];
    requireValue(part.format === 'nethack-livesnap-global-1' && closed(saved,['regions']) &&
        Array.isArray(saved.regions) && saved.regions.length > 0, 'pending level regions');
    // levregion_add retains signed coordxy values. Placement clamps them only when the level is built.
    const coordxy = n => Number.isInteger(n) && n >= -32768 && n <= 32767;
    const bounds = r => Array.isArray(r) && r.length === 4 && [...r].every(coordxy);
    for (const row of saved.regions) {
        requireValue(closed(row,['type','region'],['exclude','name','padding']) &&
            pendingRegionTypes.includes(row.type) && bounds(row.region) && (!own(row,'exclude') || bounds(row.exclude)) &&
            (!own(row,'padding') || coordxy(row.padding)) &&
            (!own(row,'name') || (typeof row.name === 'string' && !row.name.includes('\0'))), 'pending level region');
    }
}

function validateMapDescriptions(part, isLevel) {
    if (!own(part.extensions ?? {}, mapDescriptionExtension)) return;
    const data = part.extensions[mapDescriptionExtension];
    requireValue(isLevel && closed(data, ['descriptions']) &&
        Array.isArray(data.descriptions) && data.descriptions.length > 0, 'map descriptions');
    let previous = -1;
    for (const row of data.descriptions) {
        requireValue(closed(row, ['position','text'], ['glyph','color']) &&
            Array.isArray(row.position) && row.position.length === 2 &&
            (!own(row, 'glyph') || typeof row.glyph === 'string') &&
            (!own(row, 'color') || typeof row.color === 'string'), 'map description row');
        const [x,y] = row.position, index = y * 80 + x;
        requireValue(Number.isInteger(x) && x >= 1 && x < 80 && Number.isInteger(y) &&
            y >= 0 && y < 21 && index > previous, 'map description position or order');
        previous = index;
    }
}

export function sameModule(installed, saved) {
    if (!installed || installed.id !== saved.id || installed.entry !== saved.entry ||
        !object(installed.files) || !object(saved.files)) return false;
    return Object.keys(installed.files).length === Object.keys(saved.files).length &&
        Object.keys(saved.files).every(name => own(installed.files, name) &&
            typeof saved.files[name] === 'string' && installed.files[name] === saved.files[name]);
}

export function validateLivesnap(record, config = record?.config, {ownedLevels = false, privateLevelSchemas} = {}) {
    requireValue(closed(record, ['format', 'config', 'settings', 'game']) &&
        record.format === 'mazes-phase2-session-3', 'session envelope');
    const saved = record.config;
    requireValue(closed(saved, ['seed','datetime','tzOffset','nethackrc'],
        ['unix_username','configfile_path','jsModules']), 'saved config');
    requireValue(Number.isSafeInteger(saved.seed) && Number.isSafeInteger(saved.tzOffset) &&
        typeof saved.nethackrc === 'string' && typeof saved.datetime === 'string' &&
        /^\d{14}$/.test(saved.datetime), 'launch settings');
    for (const name of ['unix_username','configfile_path'])
        requireValue(!own(saved, name) || typeof saved[name] === 'string', name);
    requireValue(object(config), 'launch config');
    for (const name of ['seed','datetime','nethackrc','unix_username','configfile_path'])
        requireValue(saved[name] === config[name], 'launch mismatch for ' + name);
    requireValue((config.tzOffset ?? 0) === saved.tzOffset, 'launch mismatch for tzOffset');
    requireValue(!own(saved, 'jsModules') || (Array.isArray(saved.jsModules) && saved.jsModules.length > 0),
        'empty saved module list');
    const installed = config.jsModules ?? [];
    requireValue(Array.isArray(installed), 'configured modules');
    let next = 0;
    const enabledIds = new Set();
    for (const mod of saved.jsModules ?? []) {
        requireValue(closed(mod, ['id','entry','files']) && typeof mod.id === 'string' &&
            typeof mod.entry === 'string' && !enabledIds.has(mod.id), 'saved module identity');
        enabledIds.add(mod.id);
        while (next < installed.length && installed[next]?.id !== mod.id) next++;
        requireValue(sameModule(installed[next++], mod), 'missing, reordered or changed module ' + mod.id);
    }
    requireValue(closed(record.settings, ['historyEnabled']) &&
        typeof record.settings.historyEnabled === 'boolean', 'history setting');
    const { game } = record;
    requireValue(closed(game, ['format','schemaVersion','manifest','parts']) &&
        game.format === 'nethack-livesnap-bundle-1' && game.schemaVersion === 1, 'game bundle');
    const { manifest, parts } = game;
    requireValue(object(manifest) && object(parts) && Array.isArray(manifest.levels) &&
        manifest.format === 'nethack-livesnap-manifest-1' && manifest.schemaVersion === 1 &&
        manifest.checkpoint?.kind === 'top-level-command-boundary' && manifest.profile === 'continuous',
        'manifest');
    requireValue(manifest.ruleset?.name === 'NetHack' && manifest.ruleset?.variant === 'upstream' &&
        manifest.ruleset?.version === '5.0.0', 'ruleset');
    const seen = new Set();
    function part(ref, id, format) {
        requireValue(ref?.partId === id && ref.format === format && !seen.has(id) && own(parts, id), 'part ' + id);
        seen.add(id);
        const value = parts[id];
        requireValue(value?.partId === id && value.format === format && value.schemaVersion === 1, 'document ' + id);
        return value;
    }
    const global = part(manifest.global, 'global', 'nethack-livesnap-global-1');
    requireValue(global.identity?.gameId === manifest.gameId && global.time?.moves === manifest.checkpoint.moves &&
        global.hero?.level === manifest.currentLevel, 'inconsistent game identity, move or current level');
    const levels = manifest.levels.map(({ levelId, part: ref, roomOrder = [] }, i) => {
        requireValue(!i || manifest.levels[i-1].levelId < levelId, 'manifest level order');
        const level = part(ref, levelId, 'nethack-livesnap-level-1');
        requireValue(level.levelId === levelId && level.identity?.levelId === levelId &&
            levelId === 'level:' + level.identity.ledger && JSON.stringify(roomOrder) === JSON.stringify(level.roomOrder ?? []),
            'level identity or room order ' + levelId);
        requireValue(level.map?.width === 80 && level.map.height === 21 && level.map.cellOrder === 'row-major-yx' &&
            object(level.map.columns) && object(level.map.memory), 'level geometry');
        for (const column of [...Object.values(level.map.columns), ...Object.values(level.map.memory)])
            requireValue(Array.isArray(column) && column.length === 1680, 'level column length');
        return level;
    });
    requireValue(seen.has(manifest.currentLevel), 'missing current level');
    const presentation = own(manifest, 'presentation')
        ? part(manifest.presentation, 'presentation', 'nethack-livesnap-presentation-1') : undefined;
    requireValue(Object.keys(parts).length === seen.size, 'unlisted parts');
    validateDocuments(manifest,global,levels,presentation,privateLevelSchemas);
    const rulesetWithDefaults = value => ({tableDigests:{}, ...value});
    const manifestRuleset = rulesetWithDefaults(manifest.ruleset);
    for (const part of [global, ...levels])
        requireValue(sameJson(rulesetWithDefaults(part.ruleset), manifestRuleset), 'ruleset mismatch for ' + part.partId);
    const mapTty=presentation?.extensions?.[mapTtyExtension];
    if (mapTty!==undefined) {
        const range=(n,min,max)=>Number.isInteger(n) && n>=min && n<=max;
        requireValue(closed(mapTty,[],['viewport','cells']) && Object.keys(mapTty).length, 'tty map');
        if (own(mapTty,'viewport')) {
            const v=mapTty.viewport;
            requireValue(closed(v,['clipx','clipy','clipxmax','clipymax']) && range(v.clipx,0,78) &&
                range(v.clipxmax,v.clipx+2,80) && range(v.clipy,0,20) && range(v.clipymax,v.clipy+1,21), 'tty map viewport');
        }
        if (own(mapTty,'cells')) {
            const {cells}=mapTty;
            requireValue(Array.isArray(cells) && cells.length && cells.length<=80*21, 'tty map cells');
            let previous=-1;
            for (const c of cells) {
                requireValue(closed(c,['row','col','ch','fg','attr','decgfx']) && range(c.row,1,21) && range(c.col,0,79) &&
                    range(c.ch,32,255) && range(c.fg,0,15) && range(c.attr,0,7) && range(c.decgfx,0,1) &&
                    (c.ch!==32 || c.fg!==7 && c.fg!==0 || c.attr) && c.row*80+c.col>previous, 'tty map cell');
                previous=c.row*80+c.col;
            }
        }
    }
    function validTtyRow(row) {
        return closed(row,['bytes']) && Array.isArray(row.bytes) && row.bytes.length>0 && row.bytes.length<=320
            && row.bytes.length%4===0 && row.bytes.every((n,i)=>Number.isInteger(n) && n>=0 && n<=[255,15,7,1][i%4]
                && (i%4!==0 || n===0 || n>=32));
    }
    const row=presentation?.extensions?.[inactiveMessageRowExtension];
    if(row!==undefined){
        const bytes=row?.bytes;
        requireValue(validTtyRow(row) && !presentation.messageWindow.currentMessages?.length
            && (bytes.at(-4)>32 || ![0,7].includes(bytes.at(-3)) || bytes.at(-2)), 'inactive tty message row');
    }
    const overlap=presentation?.extensions?.[overlapRowExtension];
    if(overlap!==undefined)
        requireValue(validTtyRow(overlap) && overlap.bytes.length===320 && presentation.displayOptions?.statusLines==='three'
            && !mapTty?.viewport, 'overlapping tty status row');
    const power=presentation?.extensions?.[displayedPowerExtension];
    if (power!==undefined)
        requireValue(closed(power,['current']) && Number.isInteger(power.current) && (power.current|0)===power.current &&
            power.current!==global.hero.energy.current, 'displayed power');
    const {castleTune, remainingOracles = [], immediateKiller} = global.progress;
    requireValue(castleTune === '' || /^[A-G]{5}$/.test(castleTune), 'castle tune');
    requireValue(!remainingOracles.length || (remainingOracles[0] === 'scornful oracle' &&
        new Set(remainingOracles).size === remainingOracles.length), 'remaining oracle order');
    requireValue(immediateKiller?.name !== '', 'empty immediate killer');
    requireValue(global.player.gameSeed === String(saved.seed), 'player game seed');
    const lua = global.rng.lua;
    requireValue(Object.entries(reservedLuaStream(saved.seed)).every(([key,value]) => Array.isArray(value)
        ? value.every((word,i) => word === lua[key][i]) : value === lua[key]), 'reserved Lua RNG stream');
    const ctx = global.commandContext;
    function checkTurn(counter) {
        const value = BigInt(counter);
        requireValue(BigInt.asIntN(64, value) === value, 'turn counter outside native range');
    }
    const history = global.history;
    for (const counter of [global.time.moves, global.tutorial?.suspension?.moves ?? 0, global.identity.heroSequence, ctx.lastBoulderPushMessageMove,
        ctx.lastMonsterCombatNoiseMove, ctx.lastWarningWailMove, ctx.lastShopkeeperFollowMessageMove,
        ctx.lastShopkeeperPickComplaintMove ?? 0, history.returningWeaponMessageCooldownMove ?? 0,
        history.elementalSiegeMessageCooldownMove ?? 0, history.lastCannibalismCheckMove ?? 0,
        history.pendingMessage?.move ?? 0, ...levels.map(level => level.lastActiveMove)]) checkTurn(counter);
    for (const entry of history.messages ?? []) if (entry.move != null) checkTurn(entry.move);
    for (const entry of history.gameLog ?? []) checkTurn(entry.move);
    requireValue(parts[manifest.currentLevel].lastActiveMove === global.time.moves, 'current level last active move');
    const birth = global.time.birthDatetime;
    const local = new Date(Date.parse(birth) - saved.tzOffset * 60000);
    requireValue(new Date(birth).toJSON() === birth.replace('Z', '.000Z')
        && local.toJSON()?.replace(/\D/g, '') === saved.datetime + '000', 'birth datetime');
    requireValue(global.time.elapsedSimulationSeconds === '0' && global.time.realTimeSeconds === '0', 'pinned clock counters');
    function checkLevelAddress(address) {
        const dungeon = global.dungeon.dungeons[address.dungeon];
        const local = address.ledger - dungeon?.ledgerStart;
        requireValue(dungeon && local >= 1 && local <= dungeon.levelCount &&
            address.levelId === 'level:' + address.ledger && address.depth === dungeon.depthStart + local - 1,
            'inconsistent level address ' + address.levelId);
    }
    const generated = global.dungeon.generatedLevels, overview = global.knowledge.levelOverview ?? {};
    requireValue(global.dungeon.dungeons[global.dungeon.mainDungeon]?.ledgerStart === 0, 'inconsistent main dungeon');
    if (global.dungeon.invocationPosition != null) {
        const [x,y] = global.dungeon.invocationPosition;
        requireValue(x >= 1 && x < 80 && y >= 0 && y < 21, 'invocation position outside the map');
    }
    for (const level of levels) {
        checkLevelAddress(level.identity);
        requireValue(BigInt(level.lastActiveMove) <= BigInt(global.time.moves), 'level last active move is in the future');
        requireValue(level.levelId === manifest.currentLevel || level.waterLevel?.heroSteeringBubble == null,
            'steering bubble on an inactive level');
        requireValue(!level.map.columns.room?.some(id => id !== null && !own(level.rooms ?? {}, id)),
            'unresolved tile room ID');
        for (const room of Object.values(level.rooms ?? {})) {
            requireValue(room.roomNumberIndex <= 127 && room.doorCount <= 127 && room.firstDoorIndex <= 0x7fffffff,
                'room field outside native range');
            requireValue((room.subrooms?.length ?? 0) <= 24, 'room subroom list');
        }
        const {fountainCount, sinkCount, temperature} = level.flags;
        requireValue(fountainCount <= 255 && sinkCount <= 255 && temperature >= -128 && temperature <= 127,
            'level flags outside native byte range');
        const deadline = BigInt(level.flags.stasisUntilMove);
        requireValue(BigInt.asIntN(64, deadline) === deadline, 'level stasis deadline outside native range');
        const memory = level.map.memory;
        requireValue(!memory.objectColor?.some((color, i) => color !== null && memory.object?.[i] == null),
            'remembered object color without an object');
        const {capacity,count,nextIndex,slots} = level.heroTrack;
        requireValue(capacity === 100 && slots.length === capacity && count <= capacity && nextIndex <= capacity,
            'hero track bounds');
        requireValue(!slots.some(([x,y]) => x < -32768 || x > 32767 || y < -32768 || y > 32767),
            'hero track coordinate outside native range');
        // The native cursor can point one past the final slot until the next move wraps it.
        for (let i = 0; i < capacity - count; i++) {
            const [x,y] = slots[(nextIndex + i) % capacity];
            requireValue(x === 0 && y === 0, 'unused hero track slot');
        }
        requireValue(generated[level.levelId]?.partExists, 'missing generated level ' + level.levelId);
    }
    for (const [id, row] of Object.entries(overview)) {
        requireValue(own(generated,id) && row.level === id, 'inconsistent overview level ' + id);
        if (row.rooms) requireValue(new Set(row.rooms.map(r => r.room)).size === row.rooms.length, 'duplicate overview room slot');
        requireValue(!row.customName?.includes('\0'), 'level annotation contains NUL');
        requireValue(row.features.altarAlignment !== 'unaligned', 'overview altar alignment');
        const shop = row.features.shopType;
        requireValue(shop == null || shop === 'untended' || enumIndex('roomType',shop) >= enumIndex('roomType','shop base'),
            'overview shop type');
        if (row.knownBranch != null)
            requireValue(global.dungeon.branches?.[row.knownBranch]?.endpointA?.level === id, 'inconsistent overview branch ' + id);
    }
    for (const [id,row] of Object.entries(generated)) {
        checkLevelAddress(row.address);
        requireValue(id === row.level && id === row.address.levelId && !!row.partExists === own(parts,id) &&
            (row.visited || row.partExists || own(overview,id)) &&
            (row.annotation ?? null) === (overview[id]?.customName ?? null), 'inconsistent generated level ' + id);
    }
    for (const actor of Object.values(global.entities?.monsters ?? {}))
        if (actor.originLevel) checkLevelAddress(actor.originLevel);
    for (const {placement,wornMask} of Object.values(global.entities?.objects ?? {})) {
        if (placement.kind !== 'migrating') continue;
        requireValue(wornMask === '0', 'migrating object has equipment bits');
        const traits = placement.migrationTraits ?? [];
        requireValue(!!placement.toSpecies === (traits.length > 0) && traits.every((key,i) =>
            i === 0 || enumIndex('migrationTrait',key) > enumIndex('migrationTrait',traits[i-1])), 'migration traits');
        if (placement.destination) checkLevelAddress(placement.destination);
        checkLevelAddress(placement.migrationOrigin);
    }
    let emptyEntityExtras;
    for (const part of Object.values(parts)) {
        for (const [key,label] of [[fruitBytesExtension,'fruit name bytes'],[wishBytesExtension,'wish history bytes'],
            [killerBytesExtension,'killer name bytes'],[messageBytesExtension,'message history bytes'],[annotationBytesExtension,'level annotation bytes'],
            [typeNameBytesExtension,'object type name bytes'],[cemeteryBytesExtension,'cemetery text bytes']]) {
            if (!own(part.extensions ?? {},key)) continue;
            const raw=part.extensions[key], fruit=key===fruitBytesExtension;
            requireValue((part===global || (key===cemeteryBytesExtension && part.format==='nethack-livesnap-level-1'))
                && object(raw) && Object.keys(raw).length, label);
            for (const [id,bytes] of Object.entries(raw)) {
                let name, limit;
                if (key===cemeteryBytesExtension) {
                    const match=/^(level:[1-9]\d*):(0|[1-9]\d*):(who|deathReason)$/.exec(id);
                    requireValue(match, label);
                    const [,levelId,i,field]=match;
                    const entries=part===global ? overview[levelId]?.finalRestingPlaces : part.entities.cemetery;
                    requireValue(part===global ? !global.extensions?.[overviewFallbackExtension]?.levels?.includes(levelId)
                        : part.levelId===levelId, label);
                    name=entries?.[i]?.[field];
                    limit=field==='who' ? 49 : 101;
                } else if (key===killerBytesExtension) {
                    name=id==='immediate' ? global.progress.immediateKiller?.name
                        : /^(0|[1-9]\d*)$/.test(id) && global.progress.delayedKillers?.[id]?.name;
                    limit=256;
                } else if (fruit) {
                    name=id==='preferred' ? global.player.fruitName : global.staticOverlays.fruits?.find(f=>f.id===id)?.name;
                    limit=32;
                } else if (key===typeNameBytesExtension) {
                    name=global.knowledge.objectTypeKnowledge[id]?.userName;
                    limit=63;
                } else if (key===annotationBytesExtension) {
                    name=overview[id]?.customName;
                    limit=256;
                } else if (key===wishBytesExtension) {
                    name=/^(0|[1-9][0-9]?)$/.test(id) && global.history.wishHistory?.[id];
                    limit=256;
                } else {
                    const entry=/^(messages|gameLog):(0|[1-9][0-9]*)$/.exec(id);
                    if (entry) name=global.history[entry[1]]?.[entry[2]]?.text;
                    else if (id==='pendingMessage') name=global.history.pendingMessage?.text;
                    else if (id==='repeatSuppressionMessage') name=global.history.repeatSuppressionMessage;
                    limit=entry?.[1]==='gameLog' ? 512 : id==='repeatSuppressionMessage' ? 256 : 300;
                }
                requireValue(typeof name==='string' && name.includes('\uFFFD') && !name.includes('\0')
                    && Array.isArray(bytes) && bytes.length>0 && bytes.length<limit
                    && bytes.every(n=>Number.isInteger(n) && n>0 && n<=255), label);
                const native=String.fromCharCode(...bytes);
                // A literal U+FFFD can have the same spelling as a decoded farlook glyph.
                requireValue(decodeNativeText(native)===name && (fruit || native!==encodeNativeText(name)
                    || (key===messageBytesExtension && name.startsWith('\uFFFD        '))), label);
            }
        }
        if (own(part.extensions ?? {}, tutorialAlignmentCache)) {
            const cache = part.extensions[tutorialAlignmentCache], context = global.commandContext;
            requireValue(part === global && closed(cache, ['monsterAlignmentCacheMove'], ['monsterAlignmentCacheSpecialLevel'])
                && typeof cache.monsterAlignmentCacheMove === 'string' && /^[1-9][0-9]{0,18}$/.test(cache.monsterAlignmentCacheMove)
                && (!own(cache, 'monsterAlignmentCacheSpecialLevel') || Object.values(global.dungeon.specialLevels ?? {})
                    .some(level => level.level === cache.monsterAlignmentCacheSpecialLevel))
                && !BigInt(context.monsterAlignmentCacheMove ?? 0) && !context.monsterAlignmentCacheSpecialLevel,
                'tutorial alignment cache');
            const cached = BigInt(cache.monsterAlignmentCacheMove), move = BigInt(global.time.moves), suspension = global.tutorial?.suspension;
            requireValue(cached <= 0x7fffffffffffffffn && cached !== move && (cached > move || (suspension && cached >= BigInt(suspension.moves))),
                'unreachable tutorial alignment cache move');
        }
        if (own(part.extensions ?? {}, emptyExtrasExtension)) {
            const value = part.extensions[emptyExtrasExtension];
            requireValue(part === global && closed(value,['entities']) && Array.isArray(value.entities) &&
                value.entities.length && new Set(value.entities).size === value.entities.length, 'empty entity extras');
            emptyEntityExtras = value.entities;
            for (const id of emptyEntityExtras) {
                requireValue(typeof id === 'string' && /^(object|monster):(0|[1-9][0-9]*)$/.test(id), 'empty extra identity');
                const [kind, number] = id.split(':');
                const row = [global,...levels].find(p => own(p.entities[kind+'s'] ?? {},id))?.entities[kind+'s'][id];
                requireValue(Number(number) <= 0xffffffff && row && Object.values(row.extra).every(v => v == null) &&
                    row.appearance?.fruit == null && row.appearance?.altarAlignment == null &&
                    row.appearance?.objectSpecies == null, 'empty extra owner');
            }
        }
        validateMapDescriptions(part, part.format === 'nethack-livesnap-level-1');
        validatePendingRegions(part);
        if (own(part.extensions ?? {}, overviewFallbackExtension)) {
            const value = part.extensions[overviewFallbackExtension];
            requireValue(part === global && closed(value,['levels']) && Array.isArray(value.levels) &&
                value.levels.length && new Set(value.levels).size === value.levels.length, 'overview cemetery levels');
            for (const id of value.levels) {
                const graves = parts[id]?.entities?.cemetery, places = overview[id]?.finalRestingPlaces;
                requireValue(typeof id === 'string' && Array.isArray(graves) && places?.length === graves.length &&
                    graves.every((g,i) => g.who === places[i].who && g.deathReason === places[i].deathReason &&
                        g.deathDatetime === places[i].deathDatetime && !!g.known === !!places[i].known &&
                        g.position.every((n,j) => n === places[i].position[j])), 'overview cemetery fallback');
            }
        }
    }
    const {nextEntity, nextLightSource, nextDungeonBranch} = global.identity;
    requireValue(BigInt(nextEntity) > 0n && BigInt(nextEntity) <= 0xffffffffn, 'entity allocation counter');
    requireValue(nextLightSource === nextEntity, 'light allocation counter');
    const {branches = {}, branchOrder = [], specialLevels = {}, specialLevelOrder = []} = global.dungeon;
    const branchCount = Object.keys(branches).length;
    requireValue(BigInt(nextDungeonBranch) === BigInt(branchCount), 'dungeon branch counter');
    requireValue(branchOrder.length === branchCount && branchOrder.every((id,i) =>
        branches[id]?.id === id && own(branches,'branch:'+i)), 'dungeon branch directory');
    for (const {endpointA,endpointB} of Object.values(branches))
        requireValue(endpointA.position == null && endpointB.position == null, 'dungeon branch endpoint position');
    requireValue(specialLevelOrder.length === Object.keys(specialLevels).length && specialLevelOrder.every((id,i) =>
        id === 'special:'+(i+1) && own(specialLevels,id)), 'special level directory');
    for (const level of Object.values(specialLevels))
        requireValue(level.variantCount <= 255, 'special level variant count');
    const {startingPet, startingPetSpecies, tipsShown} = global.commandContext;
    requireValue((startingPet == null) === (startingPetSpecies == null), 'incomplete starting pet');
    requireValue((BigInt(tipsShown) & ~BigInt(ruleset.bitsets.tipsShown.allowedMask)) === 0n, 'unknown tutorial tip bits');
    const options = global.gameplayFlags;
    for (const field of ['pileLimit','scoreListTop','scoreListAround'])
        requireValue(options[field] >= -2147483648 && options[field] <= 2147483647, field);
    for (const field of ['paranoidConfirmations','versionComponents','autoUnlockActions']) {
        const mask = BigInt(options[field]);
        requireValue(mask >= 0n && mask <= 0xffffffffn, field);
    }
    for (const field of ['autoSelectHintWithoutConfirmationCount','autoSelectHintWithConfirmationCount','warningArtifactVisibleMonsterCount'])
        requireValue((global.history[field] ?? 0) <= 2147483647, field);
    for (const field of ['unsafeWaitWarningCount', 'unsafeSearchWarningCount'])
        requireValue((global.commandContext[field] ?? 0) <= 2147483647, field);
    for (const entry of global.commandContext.repeatCommand ?? []) {
        if (entry.kind === 'key') requireValue(entry.character.codePointAt(0) <= 255, 'repeat command key');
        if (entry.kind === 'integer') requireValue(entry.value >= -2147483648 && entry.value <= 2147483647, 'repeat command integer');
        if (entry.kind === 'direction') requireValue(Object.values(entry.direction).every(n => n >= -128 && n <= 127), 'repeat command direction');
    }
    validateReferences(manifest,parts);
    validateTimers(global,levels,manifest.currentLevel);
    validateLights(global,levels,manifest.currentLevel);
    return { config, enabledModules:[...enabledIds], emptyEntityExtras, global, levels, ownedLevels, currentLevel: parts[manifest.currentLevel], presentation, mapClip:mapTty?.viewport, displayedPower:power?.current };
}

function initializeRuntime(env, saved) {
    const {services,transport} = env, G=gameGlobals(env);
    transport.scoped(() => {
        const argv = transport.stackAlloc(16), argc = transport.stackAlloc(4);
        transport.storePointer(argv,services.literal('nethack'));
        transport.storePointer(argv+8,0);
        transport.storeInt(argc,1);
        env.resolve('early_init')(1,argv);
        G('gh').hname=transport.pointer(argv);
        env.resolve('choose_windows')(services.literal('tty'));
        env.restoringConfig = true;
        try { env.resolve('initoptions')(); } finally {
            delete env.restoringConfig;
            delete env.startupGlyphMemo;
        }
        env.resolve('rng_log_init')();
        // The tty windows and level glyph map initialize before presentation restore.
        const flags=G('iflags','struct instance_flags');
        flags.msg_history=saved.global.gameplayFlags.messageHistoryLimit;
        const statusLines=saved.presentation?.displayOptions?.statusLines==='three'?3:2;
        // Selecting three lines during play clips the 80x24 tty to 20 map rows.
        // cliparound(hero) fixes the origin at either edge. Between them, a
        // stock record cannot distinguish prior scrolling from the initial origin.
        env.implicitOverlapRow=!saved.presentation?.extensions?.[overlapRowExtension];
        env.implicitThreeLineClip=saved.implicitThreeLineClip ??
            (statusLines===3 && flags.wc2_statuslines!==3 && env.implicitOverlapRow && !saved.presentation.extensions?.[mapTtyExtension]);
        if (env.implicitThreeLineClip && statusLines===3)
            saved.mapClip??=initialThreeLineClip(saved.global.hero.position[1]);
        flags.wc2_statuslines=statusLines;
        flags.wc_color=Number(saved.presentation?.displayOptions?.useColor??true);
        env.resolve('tty_init_nhwindows')(argc,argv);
    });
    env.resolve('vision_init')();
    env.resolve('init_sound_disp_gamewindows')();
    requireValue(G('iflags','struct instance_flags').msg_history===saved.global.gameplayFlags.messageHistoryLimit, 'messageHistoryLimit');
}

function setString(env, target, text) {
    requireValue(!text.includes('\0'), 'player identity string contains NUL');
    // Startup can leave a name ending partway through a UTF-8 character.
    if (decodeNativeText(env.memory.readString(target.address)) === text) return;
    const bytes = new TextEncoder().encode(text);
    requireValue(bytes.length < target.length,'native string extent');
    env.memory.HEAPU8.set(bytes,target.address);
    env.memory.HEAPU8[target.address+bytes.length] = 0;
}

function installPlayer(env, global) {
    const G = gameGlobals(env), flags = G('flags','struct flag'), p = global.player;
    flags.initrole = enumIndex('role',p.role); flags.initrace = enumIndex('race',p.race);
    flags.initgend = enumIndex('gender',p.initialGender); flags.female = enumIndex('gender',p.gender);
    flags.initalign = enums.alignment.find(a=>a.key === p.alignment).cIndex;
    flags.pantheon = enumIndex('pantheon',global.gameplayFlags.selectedPantheon);
    flags.moonphase = env.resolve('phase_of_the_moon')();
    flags.friday13 = env.resolve('friday_13th')();
    const ident = G('svp');
    setString(env,ident.plname,p.name);
    const fruitBytes=global.extensions?.[fruitBytesExtension]?.preferred;
    if (fruitBytes) {
        const bytes=String.fromCharCode(...fruitBytes);
        requireValue(bytes!==nativeSpelling(p.fruitName,env.memory.readString(ident.pl_fruit.address)), 'redundant fruit name bytes');
        env.memory.writeString(ident.pl_fruit.address,bytes);
    } else setString(env,ident.pl_fruit,p.fruitName);
    for (const [target,value] of [[G('gd').dogname,p.dogName],[G('gc').catname,p.catName],
        [G('gh').horsename,p.horseName]]) setString(env,target,value);
    env.resolve('role_init')({leader:enumIndex('gender',global.progress.quest.leaderGender),
        nemesis:enumIndex('gender',global.progress.quest.nemesisGender)});
    env.resolve('hack_artifacts')();
    setString(env,ident.pl_character,p.characterCode);
    if (p.preferredPet) {
        const pet = {kitten:'c','little dog':'d',pony:'h'};
        requireValue(Object.hasOwn(pet,p.preferredPet),'preferred pet');
        G('gp').preferred_pet = pet[p.preferredPet].charCodeAt(0);
    } else if (G('gp').preferred_pet !== 'n'.charCodeAt(0)) {
        G('gp').preferred_pet = 0;
    }
    env.memory.view.setBigInt64(env.requireGlobal('ubirthday'),BigInt(Date.parse(global.time.birthDatetime)/1000),true);
    G('svm').moves = BigInt(global.time.moves);
    G('svc').context.ident = Number(global.identity.nextEntity);
}

// Session-owned map documents are immutable. Both native arrays contain only scalar fields.
const packedMaps = new WeakMap();
function installMap(env, state, map, owned) {
    if (!owned) return writeMap(state.level,state.lastseentyp,map);
    const tiles = state.level.locations.address, seen = state.lastseentyp.address;
    const heap = env.memory.HEAPU8, packed = packedMaps.get(map);
    if (packed) {
        heap.set(packed.tiles,tiles);
        heap.set(packed.seen,seen);
        return;
    }
    writeMap(state.level,state.lastseentyp,map);
    const count = map.width * map.height;
    packedMaps.set(map,{tiles:heap.slice(tiles,tiles + count * env.ctypes.size('struct rm')),seen:heap.slice(seen,seen + count)});
}

function installLevel(env, global, wire, actors, owned) {
    const G = gameGlobals(env), V = createNativeRecordViews(env);
    const level = G('svl').level, flags = level.flags;
    writeBubbles(env,wire);
    writeRegions(env,wire);
    installMap(env,G('svl'),wire.map,owned);
    writeLevelFeatures(env,wire);
    flags.nfountains = wire.flags.fountainCount; flags.nsinks = wire.flags.sinkCount;
    flags.temperature = wire.flags.temperature; flags.stasis_until = BigInt(wire.flags.stasisUntilMove);
    for (const [key,name] of Object.entries(levelFlags)) flags[name] = Number(!!wire.flags[key]);
    const rect = (c,r,p='') => {
        if (r) requireValue(Object.values(r).every(n=>n>=-32768 && n<=32767),'rectangle coordinate outside native range');
        c[p+'lx']=r?.lowX??0; c[p+'ly']=r?.lowY??0; c[p+'hx']=r?.highX??0; c[p+'hy']=r?.highY??0;
    };
    for (const [target,source] of [[G('svu').updest,wire.arrival.upDestination],[G('svd').dndest,wire.arrival.downDestination]]) {
        rect(target,source?.area); rect(target,source?.exclusionArea,'n');
        if (source == null) env.importedArrivalDefaults.set(wire.levelId,wire.arrival);
    }
    const doors = wire.doors ?? [];
    G('svd').doors_alloc = doors.length;
    G('svd').doors = env.memory.calloc(doors.length,env.ctypes.size('coord'));
    G('gd').doorindex = doors.length;
    for (const [i,[x,y]] of doors.entries()) {
        const dest=V.record('struct nhcoord',G('svd').doors.address+i*env.ctypes.size('coord'));
        dest.x=x; dest.y=y;
        requireValue(dest.x===x && dest.y===y,'door coordinate outside native range');
    }
    const rooms=G('svr').rooms, order=wire.roomOrder ?? [];
    let main=0, sub=0;
    requireValue(order.length===Object.keys(wire.rooms??{}).length,'room directory');
    for (const id of order) {
        const room=wire.rooms[id], i=Number(id.slice(5)), isMain=i<41;
        requireValue(room?.id===id && id==='room:'+(isMain?main:41+sub) &&
            (isMain ? !sub && i<40 : i<rooms.length-1),'room directory '+id);
        requireValue(!room.fillingMode || room.needsFilling,'room filling mode '+id);
        const c=rooms[i]; rect(c,room.bounds);
        c.roomnoidx=room.roomNumberIndex; c.rtype=enumIndex('roomType',room.type); c.orig_rtype=enumIndex('roomType',room.originalType);
        c.fdoor=room.firstDoorIndex; c.doorct=room.doorCount;
        c.rlit=Number(!!room.lit); c.needfill=room.fillingMode === 'level flags only' ? 2 : Number(!!room.needsFilling);
        c.needjoining=Number(!!room.needsJoining); c.irregular=Number(!!room.irregular);
        if (room.resident) c.resident=actors.monsters.get(room.resident.$ref.split('/').pop());
        c.nsubrooms=(room.subrooms ?? []).length;
        (room.subrooms ?? []).forEach((child,n)=>{
            const index=Number(child.slice(5));
            requireValue(index>=41 && Object.hasOwn(wire.rooms,child),'room subroom '+child);
            c.sbrooms[n]=rooms[index];
        });
        if (isMain) main++; else sub++;
    }
    // save_room recursively follows children starting from the main rooms.
    const reached = new Set(order.slice(0,main));
    for (const id of reached) for (const child of wire.rooms[id].subrooms ?? []) {
        requireValue(!reached.has(child),'room subroom list');
        reached.add(child);
    }
    requireValue(reached.size === order.length,'room subroom detached');
    G('svn').nroom=main; G('gn').nsubroom=sub;
    rooms[main].hx=-1; rooms[41+sub].hx=-1;
    const dungeons=Object.values(global.dungeon.dungeons).sort((a,b)=>a.ledgerStart-b.ledgerStart);
    let next=0;
    for (const id of (wire.ordering.stairs ?? []).toReversed()) {
        const stair=wire.entities.stairs[id];
        const p=V.record('struct stairway',env.memory.calloc(1,env.ctypes.size('struct stairway')));
        [p.sx,p.sy]=stair.position; p.up=Number(!!stair.up); p.isladder=Number(!!stair.ladder); p.u_traversed=Number(!!stair.traversedByHero);
        const ledger=savedLedger(env,stair.destinationLevel);
        const dnum=dungeons.findIndex(d=>ledger>d.ledgerStart && ledger<=d.ledgerStart+d.levelCount);
        requireValue(dnum!==-1,'stair destination '+stair.destinationLevel);
        p.tolev.dnum=dnum; p.tolev.dlevel=ledger-dungeons[dnum].ledgerStart;
        p.next=next; next=p;
    }
    G('gs').stairs=next;
    const track=env.state('track');
    track.utcnt=wire.heroTrack.count; track.utpnt=wire.heroTrack.nextIndex;
    wire.heroTrack.slots.forEach(([x,y],i)=>{track.utrack[i].x=x;track.utrack[i].y=y;});
}

function installScripts(env, global) {
    const {filesystem,services,transport}=env, path='/nethack/nhlib.lua';
    const original=filesystem.readFile(path), source=new TextDecoder().decode(original);
    // Persistent script caches have already initialized their alignment order.
    // Skip that single initialization while reopening the saved states.
    const withoutShuffle=source.replace(/^shuffle\(align\);?$/m,'');
    requireValue(withoutShuffle!==source,'Lua helper library version');
    filesystem.writeFile(path,withoutShuffle);
    try {
        env.resolve('l_nhcore_init')();
        transferCallbacks(env,global.scriptState.data);
        if(global.tutorial?.hungerWarningCompleted)transferTutorialWarning(env,true);
        if (global.scriptState.data.questTextLoaded)
            requireValue(env.resolve('load_questtext')(0),'quest text unavailable');
        const slots=gameGlobals(env)('gl').luathemes;
        Object.values(global.dungeon.dungeons).sort((a,b)=>a.ledgerStart-b.ledgerStart).forEach((d,i)=>{
            if (!d.themedRoomsAlignmentOrder) return;
            transport.scoped(()=>{
                const sbi=transport.stackAlloc(16);
                for (const [n,value] of [0x80000000,1048576,0,1048576].entries())
                    env.memory.view.setUint32(sbi+n*4,value,true);
                const L=env.resolve('nhl_init')(sbi);
                requireValue(L && env.resolve('nhl_loadlua')(L,services.literal(d.themedRooms)),'themed rooms '+d.themedRooms);
                slots[i]=L;
            });
        });
    } finally { filesystem.writeFile(path,original); }
}

// Removing a name leaves the native extra allocated and counted by #stats.
function restoreEmptyEntityExtras(env, actors, ids) {
    return ids?.filter(id => {
        if (id.startsWith('monster:')) {
            const mon = actors.monsters.get(id);
            if (mon && !mon.mextra) mon.mextra = env.resolve('newmextra')();
            return !!mon;
        }
        const obj = actors.objects.get(id);
        if (obj && !obj.oextra) obj.oextra = env.memory.calloc(1,env.ctypes.size('struct oextra'));
        return !!obj;
    });
}

function installInactiveLevels(env,saved) {
    const G=gameGlobals(env),u=G('u','struct you'),V=createNativeRecordViews(env);
    env.importedArrivalDefaults=new Map();
    env.livesnapLevels=new Map();
    env.livesnapQueues=new Map();
    for (const level of saved.levels) {
        if (level===saved.currentLevel) continue;
        const ledger=level.identity.ledger;
        u.uz.dnum=env.resolve('ledger_to_dnum')(ledger);
        u.uz.dlevel=env.resolve('ledger_to_dlev')(ledger);
        G('svm').moves=BigInt(level.lastActiveMove);
        const inventory=partitionBillObjects(saved.global,level.levelId,false);
        const actors=writeEntities(env,inventory,level);
        const emptyEntityExtras=restoreEmptyEntityExtras(env,actors,saved.emptyEntityExtras);
        installQueues(env,saved.global,level,actors,false);
        installLevel(env,saved.global,level,actors,saved.ownedLevels);
        const file=env.resolve('create_levelfile')(ledger,0);
        requireValue(file,'cannot create inactive level file '+level.levelId);
        const nhfp=V.record('struct nh_file',env.address(file));
        try {
            env.resolve('bufon')(nhfp.fd);
            nhfp.mode=6; // WRITING | FREEING, as in a level change
            // Preserve the imported VISITED bit while savelev stages the file.
            const info=G('svl').level_info[ledger], flags=info.flags;
            env.resolve('savelev')(file,ledger);
            info.flags=flags;
        } finally { env.resolve('close_nhfile')(file); }
        // Session-owned documents can share their untouched columns and entities with the cache.
        const cached = saved.ownedLevels
            ? {...level,map:{...level.map,memory:{...level.map.memory}}} : structuredClone(level);
        // NetHack 5.0 stores the remembered glyph and last-seen terrain on each square.
        for (const key of ['background','object','objectColor','trap','invisibleMonster'])
            delete cached.map.memory[key];
        const seen = cached.map.memory.lastSeenTerrain;
        if (seen?.includes(null)) cached.map.memory.lastSeenTerrain = seen.map(t => t ?? 'stone');
        env.livesnapLevels.set(level.levelId,cached);
        env.livesnapQueues.set(level.levelId,{...savedLevelQueues(saved.global,level.levelId),
            emptyEntityExtras,billObjects:inventory.ordering.billObjects,billRecords:inventory.entities.objects});
    }
    G('svm').moves=BigInt(saved.global.time.moves);
}

// Install independent parts before reconnecting pointers owned by them.
export function installLivesnapCore(program, saved, resumeModuleLoad = false) {
    const env=program.environment, {global,currentLevel}=saved;
    const moduleState=global.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    const ids=saved.enabledModules;
    if (!resumeModuleLoad) {
        requireValue(Boolean(global.tutorial?.suspension)===(currentLevel.identity.dungeon===global.dungeon.tutorialDungeon),'tutorial suspension and current dungeon');
        initializeRuntime(env,saved);
        installMapDescriptions(env,saved.levels);
        env.livesnapGameId=global.identity.gameId;
        requireValue(Boolean(ids.length)===Boolean(moduleState),'enabled module state');
        env.extensions?.selectFromMenu(ids);
    }
    if(ids.length){
        env.prepareExtensions?.();
        requireValue(env.extensions?.installed,'extension host unavailable');
        installNativeTypes(env);
        env.extensions.restoreState(moduleState);
    }
    installPlayer(env,global);
    const G=gameGlobals(env);
    G('svh').hackpid=env.services.getpid();
    G('gl').locknum=global.gameplayFlags.debugMode?0:G('sysopt','struct sysopt_s').maxplayers;
    env.resolve('getlock')();
    env.resolve('set_savefile_name')(1);
    installScripts(env,global);
    transferWorld(env,global);
    installInactiveLevels(env,saved);
    const actors=writeEntities(env,partitionBillObjects(global,currentLevel.levelId,true),currentLevel);
    installLevel(env,global,currentLevel,actors,saved.ownedLevels);
    transferHero(env,global.hero,actors);
    installQueues(env,global,currentLevel,actors,true);
    if (global.extensions?.[pendingRegionExtension]) installPendingRegions(env,G,global.extensions[pendingRegionExtension]);
    if (global.extensions?.[pendingTransferExtension]) {
        requireValue(global.hero.destinationType.deferred && global.hero.destinationLevel, 'pending hero transfer destination');
        installPendingTransfer(env, global.extensions[pendingTransferExtension]);
    }
    if(global.tutorial?.suspension)transferTutorialSuspension(env,global.tutorial.suspension,actors);
    const hero=gameGlobals(env)('u','struct you');
    env.resolve('adj_erinys')(hero.ualign.abuse);
    const state=G('program_state','struct sinfo');
    G('iflags','struct instance_flags').tux_penalty=Number(Boolean(
        global.hero.equipment.armor && global.player.role==='monk' && G('gu').urole.spelarmr));
    const clock=G('urealtime','struct u_realtime');
    clock.realtime=BigInt(global.time.realTimeSeconds);
    clock.start_timing=env.resolve('getnow')();
    // level_finalize_topology clears script coordinate offsets for regular play.
    G('gx').xstart=G('gy').ystart=0;
    G('gh').hero_seq=BigInt(global.identity.heroSequence);
    G('svt').timer_id=BigInt(global.identity.nextTimer);
    // A live change of form would recalculate properties already supplied by the save.
    const monster=G('gy').youmonst;
    monster.m_id=1;
    monster.mnum=hero.umonnum;
    monster.data=env.requireGlobal('mons')+hero.umonnum*env.ctypes.size('struct permonst');
    monster.cham=hero.mcham;
    if (saved.wizardFlags) Object.assign(G('iflags','struct instance_flags'), saved.wizardFlags);
    else if (global.extensions?.[wizardOptionsExtension]) {
        const flags = G('iflags','struct instance_flags');
        for (const [name,value] of Object.entries(global.extensions[wizardOptionsExtension])) flags[wizardOptionFields[name]] = Number(value);
    }
    env.resolve('reset_glyphmap')(2);
    env.resolve('max_rank_sz')();
    env.resolve('vision_reset')();
    // Derive line of sight without revealing terrain, actors or engravings.
    const notices=G('a11y','struct accessibility_data');
    state.restoring=1;
    notices.mon_notices_blocked++;
    try { env.resolve('vision_recalc')(0); }
    finally { notices.mon_notices_blocked--; state.restoring=0; }
    installMap(env,G('svl'),currentLevel.map,saved.ownedLevels);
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
    restoreEmptyEntityExtras(env,actors,saved.emptyEntityExtras);
    if(saved.mapClip){
        env.memory.HEAPU8[env.requireGlobal('clipping')]=1;
        for(const [name,value] of Object.entries(saved.mapClip))env.memory.view.setInt32(env.requireGlobal(name),value,true);
    }
    const {global}=saved, {extensions:ext={},gameplayFlags}=global, G=gameGlobals(env);
    program.commandState.turn.mvl_change=delayedShapeChanges.indexOf(global.history.pendingDelayedShapeChange ?? 'none');
    writeOptions(env,gameplayFlags,ext);
    const flags=G('iflags','struct instance_flags');
    env.memory.HEAPU8[env.requireGlobal('options.undo')]=Number(record.settings.historyEnabled);
    writeDisplayFlags(env,flags,saved.presentation);
    const {toggles,messages,parsed,display}=menuToggles(env,global), map=ext[mapOptionsExtension];
    if (toggles || map) {
        const options=G('go');
        options.opt_need_redraw=Number(!!map?.pendingRedraw);
        options.opt_need_glyph_reset=Number(!!map?.pendingGlyphReset);
        const colors=map?.backgroundColors ?? toggles?.bgcolors;
        if(colors!=null)flags.bgcolors=Number(colors);
        for (const [name,field] of Object.entries({guiColor:'wc2_guicolor',wrapText:'wc2_wraptext',asciiMap:'wc_ascii_map',tiledMap:'wc_tiled_map'})) {
            const value=map?.[name] ?? display[name];
            if(value!=null)flags[field]=Number(value);
        }
    }
    if(toggles?.sounds!=null && !ext[soundOptionExtension])flags.sounds=Number(toggles.sounds);
    if(toggles && gameplayFlags.debugMode && !saved.wizardFlags)
        for(const [name,value] of Object.entries(toggles))
            if(Object.hasOwn(wizardOptionFields,name) && ext[wizardOptionsExtension]?.[name]==null)flags[wizardOptionFields[name]]=Number(value);
    if(ext[crashOptionsExtension])writeCrashOptions(env,ext[crashOptionsExtension]);
    const padding=ext[ttyOptionsExtension]?.nullPadding ?? toggles?.null;
    if(padding!=null)G('flags','struct flag').null=Number(padding);
    writeContext(env,global,actors,saved.presentation);
    const notices = G('a11y','struct accessibility_data');
    const hero = saved.displayedPower === undefined ? null : G('u','struct you');
    const gold=saved.presentation?.extensions?.[displayedGoldExtension];
    if (gold!==undefined) {
        if (typeof gold?.current!=='string' || Object.keys(gold).length!==1 || !/^(0|[1-9]\d{0,18})$/.test(gold.current)
            || BigInt(gold.current)>0x7fffffffffffffffn || BigInt(gold.current)===env.resolve('money_cnt')(G('gi').invent?.address??0))
            throw Error('Invalid Livesnap displayed gold');
        env.restoringStatusGold=BigInt(gold.current);
    }
    notices.mon_notices_blocked++;
    try {
        const cells=saved.presentation?.extensions?.[mapTtyExtension]?.cells;
        if (saved.utf8Shadow || cells) env.restoreUtf8ShadowCell = restoreUtf8Shadow(env, saved.utf8Shadow, cells);
        if (hero) hero.uen = saved.displayedPower;
        writePresentation(env,saved.presentation,global,saved.messageWriteSlot);
    } finally {
        delete env.restoringStatusGold;
        env.restoreUtf8ShadowCell = undefined;
        if (hero) hero.uen = global.hero.energy.current;
        notices.mon_notices_blocked--;
    }
    if (saved.presentation?.drawnGlyphs == null) {
        // A full redraw can remember hallucinated objects and advance display RNG.
        const levelState = G('svl');
        installMap(env,levelState,saved.currentLevel.map,saved.ownedLevels);
        writeRng(env,global.rng);
    }
    const configured=ext[configOptionsExtension];
    env.restoreConfigOptions(configured?.names, toggles, parsed || configured?.parsed, saved.presentation?.displayOptions?.statusConditions);
    if (configured?.initial!==undefined) G('go').opt_initial=Number(configured.initial);
    env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]=Number(configured?.messages ?? messages);
    env.resolve('nomux_capture_write_input_boundary')();
    if (saved.enabledModules.length) env.restoreReflections(undefined,saved.currentLevel.extensions?.[reflectionBacking]);
    return program.terminal.frames.at(-1);
}
