import { sameModule, isObject as object } from './extension-loader.js';
import * as snap from './livesnap-extensions.js';
import { installPendingTransfer } from './extension-travel.js';
import { transferTutorialWarning } from './livesnap-tutorial-warning.js';
import { transferTutorialSuspension } from './livesnap-tutorial.js';
import { writeBubbles } from './livesnap-bubbles.js';
import { installPendingRegions, pendingRegionTypes, writeRegions } from './livesnap-regions.js';
import { transferCallbacks } from './livesnap-callbacks.js';
import { installNativeTypes } from './extension-types.js';
import { installMapDescriptions } from './map-descriptions.js';
import { createNativeRecordViews } from './native/record-views.js';
import { textSpelling, ruleset, scalars, invalid, sameJson, delayedShapeChanges, enumIndex, gameGlobals, writeRng, reservedLuaStream, nativeLevel } from './livesnap-state.js';
import { rect, roomFields, stairFields, writeLevelFeatures, writeMap } from './livesnap-level.js';
import { transferHero } from './livesnap-hero.js';
import { initialThreeLineClip, restoreUtf8Shadow, writeDisplayFlags, writePresentation } from './livesnap-presentation.js';
import { menuToggles, writeCrashOptions, wizardOptionFields, writeOptions, mapOptionFields } from './livesnap-options.js';
import { writeContext } from './livesnap-context.js';
import { transferPlayer, transferWorld } from './livesnap-world.js';
import { documentChecks, validateReferences } from './livesnap-validation.js';
import { installQueues, validateQueues } from './livesnap-queues.js';
import { writeEntities } from './livesnap-entities.js';

// Validate the portable envelope before allocating a game or opening a file.
const own = Object.hasOwn;
const range = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
const coordxy = n => range(n,-32768,32767);
const int32 = n => range(n,-2147483648,2147483647);
function check(test, message) {
    if (!test) throw new TypeError('Invalid Livesnap: ' + message);
}
function closed(value, required, optional = []) {
    return object(value) && required.every(key => own(value, key)) &&
        Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function validatePendingRegions(part) {
    if (!own(part.extensions ?? {}, snap.pendingRegions)) return;
    const saved = part.extensions[snap.pendingRegions];
    check(part.format === 'nethack-livesnap-global-1' && closed(saved,['regions']) &&
        Array.isArray(saved.regions) && saved.regions.length > 0, 'pending level regions');
    // levregion_add retains signed coordxy values. Placement clamps them only when the level is built.
    const bounds = r => Array.isArray(r) && r.length === 4 && [...r].every(coordxy);
    for (const row of saved.regions) {
        check(closed(row,['type','region'],['exclude','name','padding']) &&
            pendingRegionTypes.includes(row.type) && bounds(row.region) && (!own(row,'exclude') || bounds(row.exclude)) &&
            (!own(row,'padding') || coordxy(row.padding)) &&
            (!own(row,'name') || (typeof row.name === 'string' && !row.name.includes('\0'))), 'pending level region');
    }
}

function validateMapDescriptions(part, isLevel) {
    if (!own(part.extensions ?? {}, snap.descriptions)) return;
    const data = part.extensions[snap.descriptions];
    check(isLevel && closed(data, ['descriptions']) &&
        Array.isArray(data.descriptions) && data.descriptions.length > 0, 'map descriptions');
    let previous = -1;
    for (const row of data.descriptions) {
        check(closed(row, ['position','text'], ['glyph','color']) &&
            Array.isArray(row.position) && row.position.length === 2 &&
            (!own(row, 'glyph') || typeof row.glyph === 'string') &&
            (!own(row, 'color') || typeof row.color === 'string'), 'map description row');
        const [x,y] = row.position, index = y * 80 + x;
        check(range(x,1,79) && range(y,0,20) && index > previous, 'map description position or order');
        previous = index;
    }
}

export function validateLivesnap(record, config = record?.config, {ownedLevels = false, privateLevelSchemas} = {}) {
    check(closed(record, ['format', 'config', 'settings', 'game']) &&
        record.format === 'mazes-phase2-session-3', 'session envelope');
    const saved = record.config;
    check(closed(saved, ['seed','datetime','tzOffset','nethackrc'],
        ['unix_username','configfile_path','jsModules']), 'saved config');
    check(Number.isSafeInteger(saved.seed) && Number.isSafeInteger(saved.tzOffset) &&
        typeof saved.nethackrc === 'string' && typeof saved.datetime === 'string' &&
        /^\d{14}$/.test(saved.datetime), 'launch settings');
    for (const name of ['unix_username','configfile_path'])
        check(!own(saved, name) || typeof saved[name] === 'string', name);
    check(object(config), 'launch config');
    for (const name of ['seed','datetime','nethackrc','unix_username','configfile_path'])
        check(saved[name] === config[name], 'launch mismatch for ' + name);
    check((config.tzOffset ?? 0) === saved.tzOffset, 'launch mismatch for tzOffset');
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
    check(closed(game, ['format','schemaVersion','manifest','parts']) &&
        game.format === 'nethack-livesnap-bundle-1' && game.schemaVersion === 1, 'game bundle');
    const { manifest, parts } = game;
    check(object(parts), 'parts');
    const schema = documentChecks(parts.global), seen = new Set();
    if (!schema.manifest(manifest)) invalid('schema for manifest');
    function part(ref, id, validate) {
        const value = parts[id];
        check(ref.partId === id && own(parts, id) && !seen.has(id) &&
            value?.partId === id && value.format === ref.format, 'part ' + id);
        seen.add(id);
        // Only private replay checkpoints can reuse a previously validated level.
        if (validate !== schema.levelDocument || privateLevelSchemas?.get(value) !== validate) {
            if (!validate(value)) invalid('schema for ' + id);
            if (validate === schema.levelDocument) privateLevelSchemas?.set(value, validate);
        }
        return value;
    }
    const global = part(manifest.global, 'global', schema.globalDocument);
    check(global.identity?.gameId === manifest.gameId && global.time?.moves === manifest.checkpoint.moves &&
        global.hero?.level === manifest.currentLevel, 'inconsistent game identity, move or current level');
    const levels = manifest.levels.map(({ levelId, part: ref, roomOrder = [] }, i) => {
        check(!i || manifest.levels[i-1].levelId < levelId, 'manifest level order');
        const level = part(ref, levelId, schema.levelDocument);
        check(level.levelId === levelId && level.identity?.levelId === levelId &&
            levelId === 'level:' + level.identity.ledger && JSON.stringify(roomOrder) === JSON.stringify(level.roomOrder ?? []),
            'level identity or room order ' + levelId);
        for (const column of [...Object.values(level.map.columns), ...Object.values(level.map.memory)])
            check(column.length === 1680, 'level column length');
        return level;
    });
    check(global.partId !== manifest.currentLevel && seen.has(manifest.currentLevel), 'missing current level');
    const presentation = own(manifest, 'presentation')
        ? part(manifest.presentation, 'presentation', schema.presentationDocument) : undefined;
    check(Object.keys(parts).length === seen.size, 'unlisted parts');
    const rulesetWithDefaults = value => ({tableDigests:{}, ...value});
    const manifestRuleset = rulesetWithDefaults(manifest.ruleset);
    for (const part of [global, ...levels])
        check(sameJson(rulesetWithDefaults(part.ruleset), manifestRuleset), 'ruleset mismatch for ' + part.partId);
    const mapTty=presentation?.extensions?.[snap.ttyMap];
    if (mapTty!==undefined) {
        check(closed(mapTty,[],['viewport','cells']) && Object.keys(mapTty).length, 'tty map');
        if (own(mapTty,'viewport')) {
            const v=mapTty.viewport;
            check(closed(v,['clipx','clipy','clipxmax','clipymax']) && range(v.clipx,0,78) &&
                range(v.clipxmax,v.clipx+2,80) && range(v.clipy,0,20) && range(v.clipymax,v.clipy+1,21), 'tty map viewport');
        }
        if (own(mapTty,'cells')) {
            const {cells}=mapTty;
            check(Array.isArray(cells) && cells.length && cells.length<=80*21, 'tty map cells');
            let previous=-1;
            for (const c of cells) {
                check(closed(c,['row','col','ch','fg','attr','decgfx']) && range(c.row,1,21) && range(c.col,0,79) &&
                    range(c.ch,32,255) && range(c.fg,0,15) && range(c.attr,0,7) && range(c.decgfx,0,1) &&
                    (c.ch!==32 || c.fg!==7 && c.fg!==0 || c.attr) && c.row*80+c.col>previous, 'tty map cell');
                previous=c.row*80+c.col;
            }
        }
    }
    function validTtyRow(row) {
        return closed(row,['bytes']) && Array.isArray(row.bytes) && row.bytes.length>0 && row.bytes.length<=320
            && row.bytes.length%4===0 && row.bytes.every((n,i)=>range(n,0,[255,15,7,1][i%4])
                && (i%4!==0 || n===0 || n>=32));
    }
    const row=presentation?.extensions?.[snap.inactiveRow];
    if(row!==undefined){
        const bytes=row?.bytes;
        check(validTtyRow(row) && !presentation.messageWindow.currentMessages?.length
            && (bytes.at(-4)>32 || ![0,7].includes(bytes.at(-3)) || bytes.at(-2)), 'inactive tty message row');
    }
    const overlap=presentation?.extensions?.[snap.overlapRow];
    if(overlap!==undefined)
        check(validTtyRow(overlap) && overlap.bytes.length===320 && presentation.displayOptions?.statusLines==='three'
            && !mapTty?.viewport, 'overlapping tty status row');
    const power=presentation?.extensions?.[snap.displayedPower];
    if (power!==undefined)
        check(closed(power,['current']) && int32(power.current) &&
            power.current!==global.hero.energy.current, 'displayed power');
    const {castleTune, remainingOracles = [], immediateKiller} = global.progress;
    check(castleTune === '' || /^[A-G]{5}$/.test(castleTune), 'castle tune');
    check(!remainingOracles.length || (remainingOracles[0] === 'scornful oracle' &&
        new Set(remainingOracles).size === remainingOracles.length), 'remaining oracle order');
    check(immediateKiller?.name !== '', 'empty immediate killer');
    check(global.player.gameSeed === String(saved.seed), 'player game seed');
    const lua = global.rng.lua;
    check(Object.entries(reservedLuaStream(saved.seed)).every(([key,value]) => Array.isArray(value)
        ? value.every((word,i) => word === lua[key][i]) : value === lua[key]), 'reserved Lua RNG stream');
    const ctx = global.commandContext;
    function checkTurn(counter) {
        const value = BigInt(counter);
        check(BigInt.asIntN(64, value) === value, 'turn counter outside native range');
    }
    const history = global.history;
    for (const counter of [global.time.moves, global.tutorial?.suspension?.moves ?? 0, global.identity.heroSequence, ctx.lastBoulderPushMessageMove,
        ctx.lastMonsterCombatNoiseMove, ctx.lastWarningWailMove, ctx.lastShopkeeperFollowMessageMove,
        ctx.lastShopkeeperPickComplaintMove ?? 0, history.returningWeaponMessageCooldownMove ?? 0,
        history.elementalSiegeMessageCooldownMove ?? 0, history.lastCannibalismCheckMove ?? 0,
        history.pendingMessage?.move ?? 0, ...levels.map(level => level.lastActiveMove)]) checkTurn(counter);
    for (const entry of history.messages ?? []) if (entry.move != null) checkTurn(entry.move);
    for (const entry of history.gameLog ?? []) checkTurn(entry.move);
    check(parts[manifest.currentLevel].lastActiveMove === global.time.moves, 'current level last active move');
    const birth = global.time.birthDatetime;
    const local = new Date(Date.parse(birth) - saved.tzOffset * 60000);
    check(new Date(birth).toJSON() === birth.replace('Z', '.000Z')
        && local.toJSON()?.replace(/\D/g, '') === saved.datetime + '000', 'birth datetime');
    check(global.time.elapsedSimulationSeconds === '0' && global.time.realTimeSeconds === '0', 'pinned clock counters');
    function checkLevelAddress(address) {
        const dungeon = global.dungeon.dungeons[address.dungeon];
        const local = address.ledger - dungeon?.ledgerStart;
        check(dungeon && local >= 1 && local <= dungeon.levelCount &&
            address.levelId === 'level:' + address.ledger && address.depth === dungeon.depthStart + local - 1,
            'inconsistent level address ' + address.levelId);
    }
    const generated = global.dungeon.generatedLevels, overview = global.knowledge.levelOverview ?? {};
    check(global.dungeon.dungeons[global.dungeon.mainDungeon]?.ledgerStart === 0, 'inconsistent main dungeon');
    if (global.dungeon.invocationPosition != null) {
        const [x,y] = global.dungeon.invocationPosition;
        check(x >= 1 && x < 80 && y >= 0 && y < 21, 'invocation position outside the map');
    }
    for (const level of levels) {
        checkLevelAddress(level.identity);
        check(BigInt(level.lastActiveMove) <= BigInt(global.time.moves), 'level last active move is in the future');
        check(level.levelId === manifest.currentLevel || level.waterLevel?.heroSteeringBubble == null,
            'steering bubble on an inactive level');
        check(!level.map.columns.room?.some(id => id !== null && !own(level.rooms ?? {}, id)),
            'unresolved tile room ID');
        for (const room of Object.values(level.rooms ?? {})) {
            check(room.roomNumberIndex <= 127 && room.doorCount <= 127 && room.firstDoorIndex <= 0x7fffffff,
                'room field outside native range');
            check((room.subrooms?.length ?? 0) <= 24, 'room subroom list');
        }
        const {fountainCount, sinkCount, temperature} = level.flags;
        check(fountainCount <= 255 && sinkCount <= 255 && range(temperature,-128,127),
            'level flags outside native byte range');
        const deadline = BigInt(level.flags.stasisUntilMove);
        check(BigInt.asIntN(64, deadline) === deadline, 'level stasis deadline outside native range');
        const memory = level.map.memory;
        check(!memory.objectColor?.some((color, i) => color !== null && memory.object?.[i] == null),
            'remembered object color without an object');
        const {capacity,count,nextIndex,slots} = level.heroTrack;
        check(capacity === 100 && slots.length === capacity && count <= capacity && nextIndex <= capacity,
            'hero track bounds');
        check(slots.every(([x,y]) => coordxy(x) && coordxy(y)),
            'hero track coordinate outside native range');
        // The native cursor can point one past the final slot until the next move wraps it.
        for (let i = 0; i < capacity - count; i++) {
            const [x,y] = slots[(nextIndex + i) % capacity];
            check(x === 0 && y === 0, 'unused hero track slot');
        }
        check(generated[level.levelId]?.partExists, 'missing generated level ' + level.levelId);
    }
    for (const [id, row] of Object.entries(overview)) {
        check(own(generated,id) && row.level === id, 'inconsistent overview level ' + id);
        if (row.rooms) check(new Set(row.rooms.map(r => r.room)).size === row.rooms.length, 'duplicate overview room slot');
        check(!row.customName?.includes('\0'), 'level annotation contains NUL');
        check(row.features.altarAlignment !== 'unaligned', 'overview altar alignment');
        const shop = row.features.shopType;
        check(shop == null || shop === 'untended' || enumIndex('roomType',shop) >= enumIndex('roomType','shop base'),
            'overview shop type');
        if (row.knownBranch != null)
            check(global.dungeon.branches?.[row.knownBranch]?.endpointA?.level === id, 'inconsistent overview branch ' + id);
    }
    for (const [id,row] of Object.entries(generated)) {
        checkLevelAddress(row.address);
        check(id === row.level && id === row.address.levelId && !!row.partExists === own(parts,id) &&
            (row.visited || row.partExists || own(overview,id)) &&
            (row.annotation ?? null) === (overview[id]?.customName ?? null), 'inconsistent generated level ' + id);
    }
    for (const actor of Object.values(global.entities?.monsters ?? {}))
        if (actor.originLevel) checkLevelAddress(actor.originLevel);
    for (const {placement,wornMask} of Object.values(global.entities?.objects ?? {})) {
        if (placement.kind !== 'migrating') continue;
        check(wornMask === '0', 'migrating object has equipment bits');
        const traits = placement.migrationTraits ?? [];
        check(!!placement.toSpecies === (traits.length > 0) && traits.every((key,i) =>
            i === 0 || enumIndex('migrationTrait',key) > enumIndex('migrationTrait',traits[i-1])), 'migration traits');
        if (placement.destination) checkLevelAddress(placement.destination);
        checkLevelAddress(placement.migrationOrigin);
    }
    let emptyEntityExtras;
    for (const part of Object.values(parts)) {
        for (const [key,label] of [[snap.fruitBytes,'fruit name bytes'],[snap.wishBytes,'wish history bytes'],
            [snap.killerBytes,'killer name bytes'],[snap.messageBytes,'message history bytes'],[snap.annotationBytes,'level annotation bytes'],
            [snap.typeBytes,'object type name bytes'],[snap.cemeteryBytes,'cemetery text bytes']]) {
            if (!own(part.extensions ?? {},key)) continue;
            const raw=part.extensions[key], fruit=key===snap.fruitBytes;
            check((part===global || (key===snap.cemeteryBytes && part.format==='nethack-livesnap-level-1'))
                && object(raw) && Object.keys(raw).length, label);
            for (const [id,bytes] of Object.entries(raw)) {
                let name, limit;
                if (key===snap.cemeteryBytes) {
                    const match=/^(level:[1-9]\d*):(0|[1-9]\d*):(who|deathReason)$/.exec(id);
                    check(match, label);
                    const [,levelId,i,field]=match;
                    const entries=part===global ? overview[levelId]?.finalRestingPlaces : part.entities.cemetery;
                    check(part===global ? !global.extensions?.[snap.overviewFallback]?.levels?.includes(levelId)
                        : part.levelId===levelId, label);
                    name=entries?.[i]?.[field];
                    limit=field==='who' ? 49 : 101;
                } else if (key===snap.killerBytes) {
                    name=id==='immediate' ? global.progress.immediateKiller?.name
                        : /^(0|[1-9]\d*)$/.test(id) && global.progress.delayedKillers?.[id]?.name;
                    limit=256;
                } else if (fruit) {
                    name=id==='preferred' ? global.player.fruitName : global.staticOverlays.fruits?.find(f=>f.id===id)?.name;
                    limit=32;
                } else if (key===snap.typeBytes) {
                    name=global.knowledge.objectTypeKnowledge[id]?.userName;
                    limit=63;
                } else if (key===snap.annotationBytes) {
                    name=overview[id]?.customName;
                    limit=256;
                } else if (key===snap.wishBytes) {
                    name=/^(0|[1-9][0-9]?)$/.test(id) && global.history.wishHistory?.[id];
                    limit=256;
                } else {
                    const entry=/^(messages|gameLog):(0|[1-9][0-9]*)$/.exec(id);
                    if (entry) name=global.history[entry[1]]?.[entry[2]]?.text;
                    else if (id==='pendingMessage') name=global.history.pendingMessage?.text;
                    else if (id==='repeatSuppressionMessage') name=global.history.repeatSuppressionMessage;
                    limit=entry?.[1]==='gameLog' ? 512 : id==='repeatSuppressionMessage' ? 256 : 300;
                }
                // Fruit and farlook use context-dependent spellings checked during restore.
                const contextual = fruit || (key===snap.messageBytes && name?.startsWith?.('\uFFFD        '));
                check(typeof name==='string' && name.includes('\uFFFD') && !name.includes('\0')
                    && textSpelling(bytes,name,limit,contextual ? '' : undefined), label);
            }
        }
        if (own(part.extensions ?? {}, snap.alignmentCache)) {
            const cache = part.extensions[snap.alignmentCache], context = global.commandContext;
            check(part === global && closed(cache, ['monsterAlignmentCacheMove'], ['monsterAlignmentCacheSpecialLevel'])
                && typeof cache.monsterAlignmentCacheMove === 'string' && /^[1-9][0-9]{0,18}$/.test(cache.monsterAlignmentCacheMove)
                && (!own(cache, 'monsterAlignmentCacheSpecialLevel') || Object.values(global.dungeon.specialLevels ?? {})
                    .some(level => level.level === cache.monsterAlignmentCacheSpecialLevel))
                && !BigInt(context.monsterAlignmentCacheMove ?? 0) && !context.monsterAlignmentCacheSpecialLevel,
                'tutorial alignment cache');
            const cached = BigInt(cache.monsterAlignmentCacheMove), move = BigInt(global.time.moves), suspension = global.tutorial?.suspension;
            check(cached <= 0x7fffffffffffffffn && cached !== move && (cached > move || (suspension && cached >= BigInt(suspension.moves))),
                'unreachable tutorial alignment cache move');
        }
        if (own(part.extensions ?? {}, snap.emptyExtras)) {
            const value = part.extensions[snap.emptyExtras];
            check(part === global && closed(value,['entities']) && Array.isArray(value.entities) &&
                value.entities.length && new Set(value.entities).size === value.entities.length, 'empty entity extras');
            emptyEntityExtras = value.entities;
            for (const id of emptyEntityExtras) {
                check(typeof id === 'string' && /^(object|monster):(0|[1-9][0-9]*)$/.test(id), 'empty extra identity');
                const [kind, number] = id.split(':');
                const row = [global,...levels].find(p => own(p.entities[kind+'s'] ?? {},id))?.entities[kind+'s'][id];
                check(Number(number) <= 0xffffffff && row && Object.values(row.extra).every(v => v == null) &&
                    row.appearance?.fruit == null && row.appearance?.altarAlignment == null &&
                    row.appearance?.objectSpecies == null, 'empty extra owner');
            }
        }
        validateMapDescriptions(part, part.format === 'nethack-livesnap-level-1');
        validatePendingRegions(part);
        if (own(part.extensions ?? {}, snap.overviewFallback)) {
            const value = part.extensions[snap.overviewFallback];
            check(part === global && closed(value,['levels']) && Array.isArray(value.levels) &&
                value.levels.length && new Set(value.levels).size === value.levels.length, 'overview cemetery levels');
            for (const id of value.levels) {
                const graves = parts[id]?.entities?.cemetery, places = overview[id]?.finalRestingPlaces;
                check(typeof id === 'string' && Array.isArray(graves) && places?.length === graves.length &&
                    graves.every((g,i) => g.who === places[i].who && g.deathReason === places[i].deathReason &&
                        g.deathDatetime === places[i].deathDatetime && !!g.known === !!places[i].known &&
                        g.position.every((n,j) => n === places[i].position[j])), 'overview cemetery fallback');
            }
        }
    }
    const {nextEntity, nextLightSource, nextDungeonBranch} = global.identity;
    check(BigInt(nextEntity) > 0n && BigInt(nextEntity) <= 0xffffffffn, 'entity allocation counter');
    check(nextLightSource === nextEntity, 'light allocation counter');
    const {branches = {}, branchOrder = [], specialLevels = {}, specialLevelOrder = []} = global.dungeon;
    const branchCount = Object.keys(branches).length;
    check(BigInt(nextDungeonBranch) === BigInt(branchCount), 'dungeon branch counter');
    check(branchOrder.length === branchCount && branchOrder.every((id,i) =>
        branches[id]?.id === id && own(branches,'branch:'+i)), 'dungeon branch directory');
    for (const {endpointA,endpointB} of Object.values(branches))
        check(endpointA.position == null && endpointB.position == null, 'dungeon branch endpoint position');
    check(specialLevelOrder.length === Object.keys(specialLevels).length && specialLevelOrder.every((id,i) =>
        id === 'special:'+(i+1) && own(specialLevels,id)), 'special level directory');
    for (const level of Object.values(specialLevels))
        check(level.variantCount <= 255, 'special level variant count');
    const {startingPet, startingPetSpecies, tipsShown} = global.commandContext;
    check((startingPet == null) === (startingPetSpecies == null), 'incomplete starting pet');
    check((BigInt(tipsShown) & ~BigInt(ruleset.bitsets.tipsShown.allowedMask)) === 0n, 'unknown tutorial tip bits');
    const options = global.gameplayFlags;
    for (const field of ['pileLimit','scoreListTop','scoreListAround'])
        check(int32(options[field]), field);
    for (const field of ['paranoidConfirmations','versionComponents','autoUnlockActions']) {
        const mask = BigInt(options[field]);
        check(mask >= 0n && mask <= 0xffffffffn, field);
    }
    for (const field of ['autoSelectHintWithoutConfirmationCount','autoSelectHintWithConfirmationCount','warningArtifactVisibleMonsterCount'])
        check((global.history[field] ?? 0) <= 2147483647, field);
    for (const field of ['unsafeWaitWarningCount', 'unsafeSearchWarningCount'])
        check((global.commandContext[field] ?? 0) <= 2147483647, field);
    for (const entry of global.commandContext.repeatCommand ?? []) {
        if (entry.kind === 'key') check(entry.character.codePointAt(0) <= 255, 'repeat command key');
        if (entry.kind === 'integer') check(int32(entry.value), 'repeat command integer');
        if (entry.kind === 'direction') check(Object.values(entry.direction).every(n => range(n,-128,127)), 'repeat command direction');
    }
    validateReferences(manifest,parts);
    const queues=validateQueues(global,levels,manifest.currentLevel);
    return { config, queues, enabledModules:[...enabledIds], emptyEntityExtras, global, levels, ownedLevels, currentLevel: parts[manifest.currentLevel], presentation, mapClip:mapTty?.viewport, displayedPower:power?.current };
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
        const flags=G('iflags');
        flags.msg_history=saved.global.gameplayFlags.messageHistoryLimit;
        const statusLines=saved.presentation?.displayOptions?.statusLines==='three'?3:2;
        // Selecting three lines during play clips the 80x24 tty to 20 map rows.
        // cliparound(hero) fixes the origin at either edge. Between them, a
        // stock record cannot distinguish prior scrolling from the initial origin.
        env.implicitOverlapRow=!saved.presentation?.extensions?.[snap.overlapRow];
        env.implicitThreeLineClip=saved.implicitThreeLineClip ??
            (statusLines===3 && flags.wc2_statuslines!==3 && env.implicitOverlapRow && !saved.presentation.extensions?.[snap.ttyMap]);
        if (env.implicitThreeLineClip && statusLines===3)
            saved.mapClip??=initialThreeLineClip(saved.global.hero.position[1]);
        flags.wc2_statuslines=statusLines;
        flags.wc_color=Number(saved.presentation?.displayOptions?.useColor??true);
        env.resolve('tty_init_nhwindows')(argc,argv);
    });
    env.resolve('vision_init')();
    env.resolve('init_sound_disp_gamewindows')();
    check(G('iflags').msg_history===saved.global.gameplayFlags.messageHistoryLimit, 'messageHistoryLimit');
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

function installLevel(env, wire, actors, owned) {
    const G = gameGlobals(env), V = createNativeRecordViews(env);
    writeBubbles(env,wire);
    writeRegions(env,wire);
    installMap(env,G('svl'),wire.map,owned);
    writeLevelFeatures(env,wire);
    for (const [target,source] of [[G('svu').updest,wire.arrival.upDestination],[G('svd').dndest,wire.arrival.downDestination]]) {
        rect(target,'',source?.area??{}); rect(target,'n',source?.exclusionArea??{});
        if (source == null) env.importedArrivalDefaults.set(wire.levelId,wire.arrival);
    }
    const doors = wire.doors ?? [];
    G('svd').doors_alloc = doors.length;
    G('svd').doors = env.memory.calloc(doors.length,env.ctypes.size('coord'));
    G('gd').doorindex = doors.length;
    for (const [i,[x,y]] of doors.entries()) {
        const dest=V.record('struct nhcoord',G('svd').doors.address+i*env.ctypes.size('coord'));
        dest.x=x; dest.y=y;
        check(dest.x===x && dest.y===y,'door coordinate outside native range');
    }
    const rooms=G('svr').rooms, order=wire.roomOrder ?? [];
    let main=0, sub=0;
    check(order.length===Object.keys(wire.rooms??{}).length,'room directory');
    for (const id of order) {
        const room=wire.rooms[id], i=Number(id.slice(5)), isMain=i<41;
        check(room?.id===id && id==='room:'+(isMain?main:41+sub) &&
            (isMain ? !sub && i<40 : i<rooms.length-1),'room directory '+id);
        check(!room.fillingMode || room.needsFilling,'room filling mode '+id);
        const c=rooms[i]; rect(c,'',room.bounds);
        scalars(c,room,roomFields,true);
        c.rtype=enumIndex('roomType',room.type); c.orig_rtype=enumIndex('roomType',room.originalType);
        if (room.fillingMode==='level flags only') c.needfill=2;
        if (room.resident) c.resident=actors.monsters.get(room.resident.$ref.split('/').pop());
        c.nsubrooms=(room.subrooms ?? []).length;
        (room.subrooms ?? []).forEach((child,n)=>{
            const index=Number(child.slice(5));
            check(index>=41 && Object.hasOwn(wire.rooms,child),'room subroom '+child);
            c.sbrooms[n]=rooms[index];
        });
        if (isMain) main++; else sub++;
    }
    // save_room recursively follows children starting from the main rooms.
    const reached = new Set(order.slice(0,main));
    for (const id of reached) for (const child of wire.rooms[id].subrooms ?? []) {
        check(!reached.has(child),'room subroom list');
        reached.add(child);
    }
    check(reached.size === order.length,'room subroom detached');
    G('svn').nroom=main; G('gn').nsubroom=sub;
    rooms[main].hx=-1; rooms[41+sub].hx=-1;
    let next=0;
    for (const id of (wire.ordering.stairs ?? []).toReversed()) {
        const stair=wire.entities.stairs[id];
        const p=V.allocate('struct stairway');
        [p.sx,p.sy]=stair.position;
        scalars(p,stair,stairFields,true);
        [p.tolev.dnum,p.tolev.dlevel]=nativeLevel(env,stair.destinationLevel);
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
    check(withoutShuffle!==source,'Lua helper library version');
    filesystem.writeFile(path,withoutShuffle);
    try {
        env.resolve('l_nhcore_init')();
        transferCallbacks(env,global.scriptState.data);
        if(global.tutorial?.hungerWarningCompleted)transferTutorialWarning(env,true);
        if (global.scriptState.data.questTextLoaded)
            check(env.resolve('load_questtext')(0),'quest text unavailable');
        const slots=gameGlobals(env)('gl').luathemes;
        Object.values(global.dungeon.dungeons).sort((a,b)=>a.ledgerStart-b.ledgerStart).forEach((d,i)=>{
            if (!d.themedRoomsAlignmentOrder) return;
            transport.scoped(()=>{
                const sbi=transport.stackAlloc(16);
                for (const [n,value] of [0x80000000,1048576,0,1048576].entries())
                    env.memory.view.setUint32(sbi+n*4,value,true);
                const L=env.resolve('nhl_init')(sbi);
                check(L && env.resolve('nhl_loadlua')(L,services.literal(d.themedRooms)),'themed rooms '+d.themedRooms);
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
    const G=gameGlobals(env),u=G('u'),V=createNativeRecordViews(env);
    env.importedArrivalDefaults=new Map();
    env.livesnapLevels=new Map();
    env.livesnapQueues=new Map();
    for (const level of saved.levels) {
        if (level===saved.currentLevel) continue;
        const ledger=level.identity.ledger;
        [u.uz.dnum,u.uz.dlevel]=nativeLevel(env,level.levelId);
        G('svm').moves=BigInt(level.lastActiveMove);
        const actors=writeEntities(env,saved,level);
        const emptyEntityExtras=restoreEmptyEntityExtras(env,actors,saved.emptyEntityExtras);
        const batch=saved.queues.get(level.levelId);
        installQueues(env,saved.global,level,actors,batch);
        installLevel(env,level,actors,saved.ownedLevels);
        const file=env.resolve('create_levelfile')(ledger,0);
        check(file,'cannot create inactive level file '+level.levelId);
        const nhfp=V.record('struct nh_file',env.address(file));
        try {
            env.resolve('bufon')(nhfp.fd);
            nhfp.mode=6; // WRITING | FREEING, as in a level change
            // Preserve the imported VISITED bit while savelev stages the file.
            const info=G('svl').level_info[ledger], flags=info.flags;
            env.resolve('savelev')(file,ledger);
            info.flags=flags;
        } finally { env.resolve('close_nhfile')(file); }
        // Like restore_regions, inactive files retain counts but no spare slots.
        const cached = saved.ownedLevels ? {...level,map:{...level.map}} : structuredClone(level);
        cached.regionAllocationCapacity = cached.ordering.regions?.length ?? 0;
        if (cached.regionAllocationCapacity) {
            const regions = structuredClone(cached.entities.regions);
            for (const row of Object.values(regions)) row.monsterRosterCapacity = row.monstersInside?.length ?? 0;
            cached.entities = {...cached.entities,regions};
        }
        // Only these two memory columns survive NetHack 5.0 level files.
        const {rememberedGlyph,lastSeenTerrain:seen} = cached.map.memory;
        cached.map.memory = {rememberedGlyph,lastSeenTerrain:seen?.includes(null) ? seen.map(t => t ?? 'stone') : seen};
        env.livesnapLevels.set(level.levelId,cached);
        env.livesnapQueues.set(level.levelId,{...batch,emptyEntityExtras});
    }
    G('svm').moves=BigInt(saved.global.time.moves);
}

// Install independent parts before reconnecting pointers owned by them.
export function installLivesnapCore(program, saved, resumeModuleLoad = false) {
    const env=program.environment, {global,currentLevel}=saved;
    const moduleState=global.extensions?.[snap.modules];
    const ids=saved.enabledModules;
    if (!resumeModuleLoad) {
        check(Boolean(global.tutorial?.suspension)===(currentLevel.identity.dungeon===global.dungeon.tutorialDungeon),'tutorial suspension and current dungeon');
        initializeRuntime(env,saved);
        installMapDescriptions(env,saved.levels);
        env.livesnapGameId=global.identity.gameId;
        check(Boolean(ids.length)===Boolean(moduleState),'enabled module state');
        env.extensions?.selectFromMenu(ids);
    }
    if(ids.length){
        env.prepareExtensions?.();
        check(env.extensions?.installed,'extension host unavailable');
        installNativeTypes(env);
        env.extensions.restoreState(moduleState);
    }
    const G=gameGlobals(env);
    transferPlayer(env,G,global);
    env.memory.view.setBigInt64(env.requireGlobal('ubirthday'),BigInt(Date.parse(global.time.birthDatetime)/1000),true);
    G('svm').moves = BigInt(global.time.moves);
    G('svc').context.ident = Number(global.identity.nextEntity);
    G('svh').hackpid=env.services.getpid();
    G('gl').locknum=global.gameplayFlags.debugMode?0:G('sysopt').maxplayers;
    env.resolve('getlock')();
    env.resolve('set_savefile_name')(1);
    installScripts(env,global);
    transferWorld(env,global);
    installInactiveLevels(env,saved);
    const actors=writeEntities(env,saved,currentLevel);
    installLevel(env,currentLevel,actors,saved.ownedLevels);
    transferHero(env,global.hero,actors);
    installQueues(env,global,currentLevel,actors,saved.queues.get(currentLevel.levelId));
    if (global.extensions?.[snap.pendingRegions]) installPendingRegions(env,G,global.extensions[snap.pendingRegions]);
    if (global.extensions?.[snap.transfer]) {
        check(global.hero.destinationType.deferred && global.hero.destinationLevel, 'pending hero transfer destination');
        installPendingTransfer(env, global.extensions[snap.transfer]);
    }
    if(global.tutorial?.suspension)transferTutorialSuspension(env,global.tutorial.suspension,actors);
    delete env.levelAddresses;
    const hero=G('u');
    env.resolve('adj_erinys')(hero.ualign.abuse);
    const state=G('program_state');
    G('iflags').tux_penalty=Number(Boolean(
        global.hero.equipment.armor && global.player.role==='monk' && G('gu').urole.spelarmr));
    const clock=G('urealtime');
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
    if (saved.wizardFlags) Object.assign(G('iflags'), saved.wizardFlags);
    else if (global.extensions?.[snap.wizardOptions]) {
        const flags = G('iflags');
        for (const [name,value] of Object.entries(global.extensions[snap.wizardOptions])) flags[wizardOptionFields[name]] = Number(value);
    }
    env.resolve('reset_glyphmap')(2);
    env.resolve('max_rank_sz')();
    env.resolve('vision_reset')();
    // Derive line of sight without revealing terrain, actors or engravings.
    const notices=G('a11y');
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
    const flags=G('iflags');
    env.memory.HEAPU8[env.requireGlobal('options.undo')]=Number(record.settings.historyEnabled);
    writeDisplayFlags(env,flags,saved.presentation);
    const {toggles,messages,parsed,display}=menuToggles(env,global), map=ext[snap.mapOptions];
    if (toggles || map) {
        const options=G('go');
        options.opt_need_redraw=Number(!!map?.pendingRedraw);
        options.opt_need_glyph_reset=Number(!!map?.pendingGlyphReset);
        const colors=map?.backgroundColors ?? toggles?.bgcolors;
        if(colors!=null)flags.bgcolors=Number(colors);
        for (const [name,field] of Object.entries(mapOptionFields)) {
            const value=map?.[name] ?? display[name];
            if(value!=null)flags[field]=Number(value);
        }
    }
    if(toggles?.sounds!=null && !ext[snap.soundOption])flags.sounds=Number(toggles.sounds);
    if(toggles && gameplayFlags.debugMode && !saved.wizardFlags)
        for(const [name,value] of Object.entries(toggles))
            if(Object.hasOwn(wizardOptionFields,name) && ext[snap.wizardOptions]?.[name]==null)flags[wizardOptionFields[name]]=Number(value);
    if(ext[snap.crashOptions])writeCrashOptions(env,ext[snap.crashOptions]);
    const padding=ext[snap.ttyOptions]?.nullPadding ?? toggles?.null;
    if(padding!=null)G('flags').null=Number(padding);
    writeContext(env,global,actors,saved.presentation);
    const notices = G('a11y');
    const hero = saved.displayedPower === undefined ? null : G('u');
    const gold=saved.presentation?.extensions?.[snap.displayedGold];
    if (gold!==undefined) {
        if (typeof gold?.current!=='string' || Object.keys(gold).length!==1 || !/^(0|[1-9]\d{0,18})$/.test(gold.current)
            || BigInt(gold.current)>0x7fffffffffffffffn || BigInt(gold.current)===env.resolve('money_cnt')(G('gi').invent?.address??0))
            throw Error('Invalid Livesnap displayed gold');
        env.restoringStatusGold=BigInt(gold.current);
    }
    notices.mon_notices_blocked++;
    try {
        const cells=saved.presentation?.extensions?.[snap.ttyMap]?.cells;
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
    const configured=ext[snap.configOptions];
    env.restoreConfigOptions(configured?.names, toggles, parsed || configured?.parsed, saved.presentation?.displayOptions?.statusConditions);
    if (configured?.initial!==undefined) G('go').opt_initial=Number(configured.initial);
    env.memory.HEAPU8[env.requireGlobal('options.give_opt_msg')]=Number(configured?.messages ?? messages);
    env.resolve('nomux_capture_write_input_boundary')();
    if (saved.enabledModules.length) env.restoreReflections(undefined,saved.currentLevel.extensions?.[snap.reflection]);
    return program.terminal.frames.at(-1);
}
