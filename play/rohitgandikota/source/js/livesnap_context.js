// FIELDS 12.1: command memory, including interrupted operations and repeat input.
// These are native owners, not active occupations or saved command call stacks.
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText,
    nativeLevel, wireLevel, entityRef } from './livesnap_native.js';
import { COLNO, ROWNO, OBJ_FREE, CQ_CANNED, CQ_REPEAT, CMDQ_KEY, CMDQ_EXTCMD,
    CMDQ_DIR, CMDQ_USER_INPUT, CMDQ_INT } from './const.js';
import { extcmdlist } from './extcmd_data.js';
import { hands_obj } from './invent.js';

const counts = { wizardCount: 'no_of_wizards', mysteriousForceCounter: 'mysteryforce',
    randomizedEscapeIntroducer: 'rndencode', warningLevel: 'warnlevel' };
const times = { nextAttributeCheckMove: 'next_attrib_check', nextClairvoyanceMove: 'seer_turn',
    lastSnickersneeMove: 'snickersnee_turn', lastStethoscopeMove: 'stethoscope_seq', tipsShown: 'tips' };
const flags = { travel: 'travel', firstTravelStep: 'travel1', forceFight: 'forcefight',
    suppressPickup: 'nopick', madeAmulet: 'made_amulet', monstersMoving: 'mon_moving',
    movementInProgress: 'mv', objectBypassesPresent: 'bypasses',
    doorOpenedThisMonsterTurn: 'door_opened', resumeWish: 'resume_wish' };
const rootCounts = { makeObjectTrapWarningCount: 'mkot_trap_warn_count',
    unsafeWaitWarningCount: 'did_nothing_flag', unsafeSearchWarningCount: 'already_found_flag' };
const rootTimes = { lastBoulderPushMessageMove: 'bldrpushtime', lastMonsterCombatNoiseMove: 'noisetime',
    lastWarningWailMove: 'wailmsg', lastShopkeeperFollowMessageMove: 'followmsg',
    lastShopkeeperPickComplaintMove: 'pickmovetime' };
const engravingTypes = ['none', 'dust', 'engraving', 'burn', 'mark', 'blood', 'headstone'];
const hunger = ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted', 'starved'];
const prizes = [['minesPrize', 'mines_prize_oid', 'mines_prize_otyp'],
    ['sokobanPrize', 'soko_prize_oid', 'soko_prize_otyp'], ['castlePrize', 'castle_prize_old', 'castle_prize_otyp']];
const point = p => ({ x: p[0], y: p[1] });
const pair = p => [p?.x || 0, p?.y || 0];
const historical = (value, kind) => value ? `${kind}:${wireInteger(value, kind)}` : null;
const identity = id => id ? nativeInteger(id.slice(id.indexOf(':') + 1), id) : 0;
const nativeFlags = (r, fields) => Object.fromEntries(Object.entries(fields).map(([k, n]) => [n, +!!r[k]]));
const wireFlags = (r, fields) => Object.fromEntries(Object.entries(fields).map(([k, n]) => [k, !!r?.[n]]));

function runMode(value, tables) {
    const row = [...tables.entries('commandRunMode')].find(r => r.cValue === value);
    check(row, 'runMode', 'native run mode is not registered'); return row.key;
}
function traitMask(keys, tables) {
    return keys.reduce((mask, key) => mask | tables.lookup('migrationTrait', key).cValue, 0);
}
function traitKeys(mask, tables) {
    const rows = [...tables.entries('migrationTrait')], allowed = rows.reduce((n, r) => n | r.cValue, 0);
    check(Number.isSafeInteger(mask) && mask >= 0 && !(BigInt(mask) & ~BigInt(allowed)),
        'warningTarget', 'native warning traits are not registered');
    return rows.filter(r => mask & r.cValue).map(r => r.key);
}
function projectRepeat(entry) {
    switch (entry.kind) {
    case 'key': {
        const key = nativeText(entry.character);
        check(key.length === 1, 'repeatCommand.character', 'native command key must occupy one byte');
        return { typ: CMDQ_KEY, key };
    }
    case 'command': {
        const ec_entry = extcmdlist.find(e => e.ef_txt === entry.command);
        check(ec_entry, 'repeatCommand', 'command has no native table entry');
        return { typ: CMDQ_EXTCMD, ec_entry, fn: null };
    }
    case 'direction': return { typ: CMDQ_DIR, dirx: entry.direction.dx, diry: entry.direction.dy, dirz: entry.direction.dz };
    case 'user input': return { typ: CMDQ_USER_INPUT };
    case 'integer': return { typ: CMDQ_INT, intval: entry.value };
    default: check(false, 'repeatCommand', 'unknown command queue entry');
    }
}
function captureRepeat(entry) {
    switch (entry.typ) {
    case CMDQ_KEY: return { kind: 'key', character: wireText(entry.key, 'repeatCommand.character') };
    case CMDQ_EXTCMD:
        check(extcmdlist.includes(entry.ec_entry), 'repeatCommand', 'command lacks native table identity');
        return { kind: 'command', command: entry.ec_entry.ef_txt };
    case CMDQ_DIR: return { kind: 'direction', direction: { dx: entry.dirx, dy: entry.diry, dz: entry.dirz } };
    case CMDQ_USER_INPUT: return { kind: 'user input' };
    case CMDQ_INT: return { kind: 'integer', value: entry.intval };
    default: check(false, 'repeatCommand', 'unknown native command queue entry');
    }
}

// Detached projection follows entity allocation and dungeon staging. In
// particular xlock.door and the alignment cache must share those native owners.
export function projectCommandContext(state, tables, world, dungeonRoot, mode = 'continuous') {
    check(mode === 'continuous' || mode === 'c-load', 'commandContext', 'unknown resume mode');
    const r = state.global.commandContext, c = nativeFlags(r, flags), root = { context: c, iflags: {} };
    const resolve = (ref, kind = 'objects') => {
        if (ref == null) return null;
        const node = state.entities.resolve(ref, 'global', kind), native = world.entities[kind].get(node.id);
        check(native, node.id, 'native context entity is missing'); return native;
    };
    for (const [k, n] of Object.entries(counts)) c[n] = r[k];
    for (const [k, n] of Object.entries(times)) c[n] = nativeInteger(r[k], k);
    for (const [k, n] of Object.entries(rootCounts)) root[n] = r[k];
    for (const [k, n] of Object.entries(rootTimes)) root[n] = nativeInteger(r[k], k);
    Object.assign(c, { move: 1, run: tables.lookup('commandRunMode', r.runMode).cValue,
        startingpet_mid: identity(r.startingPet), startingpet_typ: r.startingPetSpecies === null ? -1 : tables.index('monster', r.startingPetSpecies),
        current_fruit: identity(r.currentFruit), jingle: nativeText(r.jingle) });
    check(c.jingle.length <= 5, 'jingle', 'native jingle exceeds five bytes');
    const d = r.digging, t = r.tin, s = r.spellbook, m = r.meal, e = r.engraving, w = r.warningTarget;
    c.digging = { effort: d.effort, level: d.level ? nativeLevel(d.level, tables) : null,
        pos: point(d.position), lastdigtime: nativeInteger(d.lastDigMove, 'digging.lastDigMove'),
        down: d.down, chew: d.chewing, warned: d.warned, quiet: d.quiet };
    const tin = resolve(t.object), book = resolve(s.object), piece = resolve(m.object), target = resolve(r.polearm.lastTarget, 'monsters');
    c.tin = { tin, o_id: tin?.o_id || 0, usedtime: t.usedTurns, reqtime: t.requiredTurns };
    c.spbook = { book, o_id: book?.o_id || 0, delay: s.remainingDelay };
    c.victual = { piece, o_id: piece?.o_id || 0, usedtime: m.usedTurns, reqtime: m.requiredTurns, nmod: m.nutritionPerTurnCode,
        canchoke: +m.couldChoke, fullwarn: +m.fullWarningGiven, eating: +m.eating, doreset: +m.resetAtTurnEnd };
    c.takeoff = { mask: nativeInteger(r.takeoff.remainingMask, 'takeoff.remainingMask'),
        what: nativeInteger(r.takeoff.currentMask, 'takeoff.currentMask'), delay: r.takeoff.remainingDelay,
        cancelled_don: r.takeoff.cancelledPuttingOn, disrobing: nativeText(r.takeoff.verb) };
    c.engraving = { text: nativeText(e.text), nextc: e.nextCharacterIndex,
        stylus: e.stylus ? resolve(e.stylus) : e.text ? hands_obj : null,
        type: engravingTypes.indexOf(e.type), pos: point(e.position), actionct: e.actionCount };
    const speciesidx = w.species === null ? -1 : tables.index('monster', w.species);
    c.warntype = { obj: traitMask(w.objectTraits, tables), polyd: traitMask(w.polymorphedTraits, tables),
        speciesidx, species: speciesidx < 0 ? null : tables.mons[speciesidx] };
    c.polearm = { hitmon: target, m_id: target?.m_id || 0 };
    c.objsplit = { parent_oid: identity(r.splitObjects.parent), child_oid: identity(r.splitObjects.child) };
    c.tribute = { enabled: r.tribute.enabled, bookstock: r.tribute.bookStocked, Deathnotice: +r.tribute.deathNoticed };
    c.novel = { id: identity(r.novel.object), count: r.novel.passageCount,
        pasg: [...r.novel.passageIndices, ...Array(30 - r.novel.passageCount).fill(0)] };
    c.achieveo = { minetn_reached: r.achievementTracking.minetownReached };
    for (const [key, id, type] of prizes) {
        c.achieveo[id] = identity(r.achievementTracking[key]);
        c.achieveo[type] = r.achievementTracking[key + 'Type'] === null ? 0 : tables.index('object', r.achievementTracking[key + 'Type']);
    }
    c.lifelist = { total_seen_upclose: nativeInteger(r.lifeLists.seenUpClose, 'lifeLists.seenUpClose'),
        total_photographed: nativeInteger(r.lifeLists.photographed, 'lifeLists.photographed') };
    const lock = r.lockAttempt;
    root.xlock = { usedtime: 0, chance: 0, picktyp: 0, magic_key: false, box: null, door: null };
    if (lock) {
        check(!lock.target || (!lock.box && !lock.door), 'lockAttempt', 'legacy and current targets conflict');
        const box = lock.box || (lock.target?.kind === 'box' ? lock.target.object : null);
        const door = lock.door || (lock.target?.kind === 'door' ? lock.target.position : null);
        root.xlock = { usedtime: lock.usedTurns, chance: lock.successChance, magic_key: lock.magicKey,
            picktyp: lock.method.kind === 'forcing' ? +(lock.method.force === 'blade') : tables.index('object', lock.method.tool),
            box: resolve(box), door: door ? world.levels.get(state.manifest.currentLevel).at(...door) : null };
    }
    root.command_queue = [null, mode === 'c-load' || !r.repeatCommand.length ? null : r.repeatCommand.map(projectRepeat)];
    root.in_doagain = false;
    root.bldrpush_oid = identity(r.lastPushedBoulder); root.far_noise = r.lastMonsterCombatNoiseWasFar;
    root.bhitpos = mode === 'c-load' ? { x: 0, y: 0 } : point(r.lastHitPosition);
    root.disintegested = mode === 'c-load' ? false : r.lastMonsterCorpseDestroyed;
    root.saved_hs = mode !== 'c-load' && r.savedMealHungerCategory !== null;
    root.save_hs = root.saved_hs ? hunger.indexOf(r.savedMealHungerCategory) : 0;
    root.iflags.defer_decor = r.deferredDecorPending;
    root.iflags.travelcc = r.rememberedTravelTarget ? point(r.rememberedTravelTarget) : { x: 0, y: 0 };
    root.oldcap = tables.index('burden', r.lastReportedBurden); root.lastinvnr = r.inventoryLetterCursor;
    const move = nativeInteger(r.monsterAlignmentCacheMove, 'monsterAlignmentCacheMove');
    root._align_shift_cache = { moves: 0, slev: null };
    if (move === nativeInteger(state.manifest.checkpoint.moves, 'moves')) {
        const id = r.monsterAlignmentCacheSpecialLevel;
        const slev = id ? dungeonRoot.sp_levchn.find(s => wireLevel(s.dlevel, tables) === id) : null;
        check(!id || slev, 'monsterAlignmentCacheSpecialLevel', 'cached special level is absent');
        root._align_shift_cache = { moves: move, slev };
    }
    root.command_context_extensions = structuredClone(r.extensions);
    return root;
}

// Free objects held only by an interrupted operation belong to the global
// entity part. The hands sentinel has no entity identity.
export function commandContextFreeObjects(root) {
    const c = root.context || {};
    return [...new Set([root.xlock?.box, c.tin?.tin, c.spbook?.book, c.victual?.piece, c.engraving?.stylus])]
        .filter(o => o && o !== hands_obj && o.where === OBJ_FREE);
}

export function captureCommandContext(root, tables, entities) {
    check(!root.occupation && !root.in_doagain && !root.command_queue?.[CQ_CANNED]?.length,
        'commandContext', 'active occupation, repeat or canned queue is not a command boundary');
    const c = root.context || {};
    check(!c.extensionTransfer, 'commandContext', 'pending extension transfer has no registered wire representation');
    const ref = (value, kind = 'objects') => value == null ? null : entityRef(value, kind, 'global', entities);
    const r = { ...wireFlags(c, flags), heroMovesThisCycle: true, runMode: runMode(c.run || 0, tables),
        startingPet: historical(c.startingpet_mid, 'monster'),
        startingPetSpecies: c.startingpet_typ == null || c.startingpet_typ < 0 ? null : tables.key('monster', c.startingpet_typ),
        currentFruit: historical(c.current_fruit, 'fruit'), jingle: wireText(c.jingle || '', 'jingle') };
    for (const [k, n] of Object.entries(counts)) r[k] = c[n] || 0;
    for (const [k, n] of Object.entries(times)) r[k] = wireInteger(c[n], k);
    check(BigInt(r.tipsShown) >= 0n && !(BigInt(r.tipsShown) & ~15n), 'tipsShown', 'unregistered tip bits');
    for (const [k, n] of Object.entries(rootCounts)) r[k] = root[n] || 0;
    for (const [k, n] of Object.entries(rootTimes)) r[k] = wireInteger(root[n], k);
    const d = c.digging || {}, t = c.tin || {}, s = c.spbook || {}, m = c.victual || {}, e = c.engraving || {}, w = c.warntype || {};
    r.digging = { effort: d.effort || 0, level: d.level?.dlevel > 0 ? wireLevel(d.level, tables) : null,
        position: pair(d.pos), lastDigMove: wireInteger(d.lastdigtime, 'digging.lastDigMove'),
        down: !!d.down, chewing: !!d.chew, warned: !!d.warned, quiet: !!d.quiet };
    r.tin = { object: ref(t.tin), usedTurns: t.usedtime || 0, requiredTurns: t.reqtime || 0 };
    r.spellbook = { object: ref(s.book), remainingDelay: s.delay || 0 };
    r.meal = { object: ref(m.piece), usedTurns: m.usedtime || 0, requiredTurns: m.reqtime || 0, nutritionPerTurnCode: m.nmod || 0,
        couldChoke: !!m.canchoke, fullWarningGiven: !!m.fullwarn, eating: !!m.eating, resetAtTurnEnd: !!m.doreset };
    r.takeoff = { remainingMask: wireInteger(c.takeoff?.mask, 'takeoff.remainingMask'),
        currentMask: wireInteger(c.takeoff?.what, 'takeoff.currentMask'), remainingDelay: c.takeoff?.delay || 0,
        cancelledPuttingOn: !!c.takeoff?.cancelled_don, verb: wireText(c.takeoff?.disrobing || '', 'takeoff.verb') };
    check(engravingTypes[e.type || 0], 'engraving.type', 'unknown engraving type');
    r.engraving = { text: wireText(e.text || '', 'engraving.text'), nextCharacterIndex: e.nextc || 0,
        stylus: e.stylus === hands_obj ? null : ref(e.stylus), type: engravingTypes[e.type || 0], position: pair(e.pos), actionCount: e.actionct || 0 };
    const speciesidx = w.species ? tables.mons.indexOf(w.species) : -1;
    check(!w.species || speciesidx >= 0, 'warningTarget.species', 'warning species lacks native table identity');
    r.warningTarget = { objectTraits: traitKeys(w.obj || 0, tables), polymorphedTraits: traitKeys(w.polyd || 0, tables),
        species: speciesidx < 0 ? null : tables.key('monster', speciesidx) };
    r.polearm = { lastTarget: ref(c.polearm?.hitmon, 'monsters') };
    r.splitObjects = { parent: historical(c.objsplit?.parent_oid, 'object'), child: historical(c.objsplit?.child_oid, 'object') };
    r.tribute = { enabled: !!c.tribute?.enabled, bookStocked: !!c.tribute?.bookstock, deathNoticed: !!c.tribute?.Deathnotice };
    r.novel = { object: historical(c.novel?.id, 'object'), passageCount: c.novel?.count || 0,
        passageIndices: (c.novel?.pasg || []).slice(0, c.novel?.count || 0) };
    r.achievementTracking = { minetownReached: !!c.achieveo?.minetn_reached };
    for (const [key, id, type] of prizes) {
        r.achievementTracking[key] = historical(c.achieveo?.[id], 'object');
        r.achievementTracking[key + 'Type'] = r.achievementTracking[key] ? tables.key('object', c.achieveo[type]) : null;
    }
    r.lifeLists = { seenUpClose: wireInteger(c.lifelist?.total_seen_upclose, 'lifeLists.seenUpClose'),
        photographed: wireInteger(c.lifelist?.total_photographed, 'lifeLists.photographed') };
    const lock = root.xlock || {};
    r.lockAttempt = null;
    if (lock.box || lock.door || lock.usedtime) {
        let door = null;
        if (lock.door) {
            for (let x = 1; x < COLNO; x++) for (let y = 0; y < ROWNO; y++)
                if (root.level.at(x, y) === lock.door) door = [x, y];
            check(door, 'lockAttempt.door', 'door is not a current-level cell');
        }
        const method = lock.picktyp < 2 ? { kind: 'forcing', force: lock.picktyp ? 'blade' : 'blunt' }
            : { kind: 'picking', tool: tables.key('object', lock.picktyp) };
        check(method.kind === 'forcing' || ['skeleton key', 'lock pick', 'credit card'].includes(method.tool),
            'lockAttempt.method', 'unknown native lock tool');
        r.lockAttempt = { usedTurns: lock.usedtime || 0, successChance: lock.chance || 0,
            magicKey: !!lock.magic_key, method, box: ref(lock.box), door };
    }
    r.repeatCommand = (root.command_queue?.[CQ_REPEAT] || []).map(captureRepeat);
    r.lastPushedBoulder = historical(root.bldrpush_oid, 'object'); r.lastMonsterCombatNoiseWasFar = !!root.far_noise;
    r.lastHitPosition = pair(root.bhitpos); r.lastMonsterCorpseDestroyed = !!root.disintegested;
    check(!root.saved_hs || hunger[root.save_hs], 'savedMealHungerCategory', 'unknown native hunger category');
    r.savedMealHungerCategory = root.saved_hs ? hunger[root.save_hs] : null;
    r.deferredDecorPending = !!root.iflags?.defer_decor;
    r.rememberedTravelTarget = root.iflags?.travelcc?.x ? pair(root.iflags.travelcc) : null;
    r.lastReportedBurden = tables.key('burden', root.oldcap || 0); r.inventoryLetterCursor = root.lastinvnr ?? 51;
    const cache = root._align_shift_cache, current = cache?.moves === root.moves;
    check(!current || !cache.slev || root.sp_levchn.includes(cache.slev),
        'monsterAlignmentCacheSpecialLevel', 'cached special level lacks native identity');
    r.monsterAlignmentCacheMove = current ? wireInteger(cache.moves, 'monsterAlignmentCacheMove') : '0';
    r.monsterAlignmentCacheSpecialLevel = current && cache.slev ? wireLevel(cache.slev.dlevel, tables) : null;
    r.extensions = structuredClone(root.command_context_extensions || {});
    return r;
}
