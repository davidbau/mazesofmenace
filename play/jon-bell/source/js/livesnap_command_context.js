// A command prompt can still have work to resume. The global commandContext
// records those actions and their object references, plus the repeat queue
// for control-A. Repeat input survives import. Undo and redo points do not.
// Each path starts at game; command state, the lock attempt and repeat
// queue name their native owners explicitly.
import * as Makemon from './makemon.js';
import {
    bool, choice, constant, countedList, derived, syncedWithGame, fieldsWithCodec, flag, numberedIdOrNull, int,
    int64, levelId, linked, moduleObjectTypeByKey, monsterKey, monsterRef, nativeText, objectKey,
    objectRef, orNull, orderedSet, point, record, recordWithCodec, same, species, text, vocabulary,
    withDefault,
} from './livesnap_codecs.js';
import { migrationTraits } from './livesnap_objects.js';
import { HUNGER } from './livesnap_hero.js';

const STALE_ALIGN_SHIFT_CACHE = [0, null];
function alignShiftCacheForThisMove(state) {
    const [cachedOnMove, cachedSpecialLevel] = Makemon.align_shift_cache();
    return cachedOnMove === state.moves ? [cachedOnMove, cachedSpecialLevel] : STALE_ALIGN_SHIFT_CACHE;
}
// Prize fields share a prefix for the identity, native type and optional module id.
// Castle uses the historical _old spelling for its identity.
function prizeType(prefix, oid = prefix + '_oid') {
    const otyp = prefix + '_otyp', mod = prefix + '_mod';
    return {
        enc: a => !a?.[oid] ? null : a[mod] ? `mod:${a[mod]}` : orNull(objectKey, 0).enc(a[otyp]),
        dec: (wire, ctx, a) => {
            if (!wire) { a[otyp] = 0; delete a[mod]; return; }
            const type = moduleObjectTypeByKey(wire);
            a[otyp] = type ? type.like : objectKey.dec(wire);
            a[mod] = type?.id;
        },
    };
}
/** lock.c xlock; picktyp is the unlocking tool's object type, or for #force 0 (a blunt weapon) or 1 (a blade). */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: xlock.usedtime | 0, successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: xlock.picktyp > 1 ? { kind: 'picking', tool: xlock.pickmod ? `mod:${xlock.pickmod}` : objectKey.enc(xlock.picktyp) }
        : { kind: 'forcing', force: xlock.picktyp ? 'blade' : 'blunt' },
        box: objectRef.enc(xlock.box, ctx), door: xlock.door ? point.enc(xlock.door) : null,
    },
    dec: (wire, ctx) => wire && {
        usedtime: wire.usedTurns, chance: wire.successChance, magic_key: wire.magicKey,
        picktyp: wire.method.tool ? moduleObjectTypeByKey(wire.method.tool)?.like ?? objectKey.dec(wire.method.tool) : Number(wire.method.force === 'blade'),
        pickmod: moduleObjectTypeByKey(wire.method.tool)?.id,
        box: objectRef.dec(wire.box ?? (wire.target?.kind === 'box' ? wire.target.object : null), ctx),
        door: (wire.door ?? (wire.target?.kind === 'door' ? wire.target.position : null)) && point.dec(wire.door ?? wire.target.position),
    },
};
const REPEAT_KINDS = ["key", "command", "direction", "user input", "integer"];
/** One node of the saved command queue that the repeat command replays. */
const repeatEntry = {
    enc: node => [
        () => ({ kind: 'key', character: String.fromCharCode(node.key) }),
        () => ({ kind: 'command', command: node.ec_entry.name }),
        () => ({ kind: 'direction', direction: { dx: node.dirx, dy: node.diry, dz: node.dirz } }),
        () => ({ kind: 'user input' }),
        () => ({ kind: 'integer', value: node.intval }),
    ][node.typ](),
    dec: ({ kind, character, command, direction, value }, ctx) => ({
        typ: REPEAT_KINDS.indexOf(kind), key: character?.charCodeAt(0),
        ec_entry: command && ctx.command(command),
        dirx: direction?.dx, diry: direction?.dy, dirz: direction?.dz,
        intval: value, next: null,
    }),
};
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: wire => Array.from({ length: 4 }, (_, tip) => !!(Number(wire) & 1 << tip)),
};
// Warning masks are native bitsets, but their portable ordered sets retain supplied order.
const warningTraits = field => [field, orderedSet(migrationTraits, `_livesnapTraitOrder.${field}`), []];
// A free end_turn hook can leave a transfer pending. The kit extension
// carries the landing. Our private extensions retain its before/after text
// and the fallback message clock for later paging. That clock is independent
// of the standing message. importPortableSave reinstates it after message
// recall, which would otherwise overwrite it.
const TRANSFER_LANDING = 'ai.mazesofmenace.phase2.transfer-landing';
const GOTO_MESSAGES = 'org.mazesofmenace.deferred-goto-messages.v1';
export const PENDING_TOPLINE_MOVE = 'org.mazesofmenace.pending-topline-move.v1';
// Resumable work uses a null default for its independent fallback message clock.
export const resumableCommandWork = state => state.u.utotype || state.context.resume_wish
    || state.context.victual?.piece || state.context.tin?.tin || state.context.spbook?.book
    || state.xlock?.usedtime || state.context.takeoff?.mask
    || (state.context.digging?.effort && state.context.digging.level?.dlevel > 0);
export const COMMAND_CONTEXT = fieldsWithCodec(flag, {
    wizardCount: ["context.no_of_wizards", int],
    runMode: ["context.run", vocabulary.commandRunMode, "none"],
    startingPet: ["context.startingpet_mid", numberedIdOrNull("monster"), null],
    startingPetSpecies: ["context.startingpet_typ", species, null],
    currentFruit: ["svc.context.current_fruit", numberedIdOrNull('fruit'), null],
    mysteriousForceCounter: ["context.mysteryforce", int],
    randomizedEscapeIntroducer: ["context.rndencode", int],
    warningLevel: ["context.warnlevel", int],
    nextAttributeCheckMove: ["context.next_attrib_check", withDefault(int64, 600)],
    nextClairvoyanceMove: ["context.seer_turn", int64],
    lastSnickersneeMove: ["svc.context.snickersnee_turn", int64],
    lastStethoscopeMove: ["context.stethoscope_seq", int64],
    makeObjectTrapWarningCount: ["mkot_trap_warn_count", int],
    tipsShown: ["context.tips", tipsShown],
    jingle: ["context.jingle", text],
    lockAttempt: ["xlock", lockAttempt, null],
    digging: ["context.digging", recordWithCodec(flag, {
        effort: ["effort", int],
        level: ["level", { enc: lev => lev?.dlevel > 0 ? levelId.enc(lev) : null, dec: levelId.dec }, null],
        position: ["pos", point],
        lastDigMove: ["lastdigtime", int64],
        down: "down",
        chewing: "chew",
        warned: "warned",
        quiet: "quiet"
    })],
    tin: ["context.tin", record({
        object: ["tin", objectRef, null],
        usedTurns: ["usedtime", int],
        requiredTurns: ["reqtime", int]
    })],
    spellbook: ["context.spbook", record({
        object: ["book", objectRef, null],
        remainingDelay: ["delay", int]
    })],
    takeoff: ["context.takeoff", record({
        remainingMask: ["mask", int64],
        currentMask: ["what", int64],
        remainingDelay: ["delay", int],
        cancelledPuttingOn: ["cancelled_don", flag],
        verb: ["disrobing", text]
    })],
    meal: ["context.victual", recordWithCodec(flag, {
        object: ["piece", objectRef, null],
        usedTurns: ["usedtime", int],
        requiredTurns: ["reqtime", int],
        nutritionPerTurnCode: ["nmod", int],
        couldChoke: "canchoke",
        fullWarningGiven: "fullwarn",
        eating: "eating",
        resetAtTurnEnd: "doreset"
    })],
    engraving: ["context.engraving", record({
        text: ["text", nativeText],
        nextCharacterIndex: ["nextc", { enc: value => typeof value === 'number' ? value : 0, dec: wire => wire }],
        type: ["type", choice(["none","dust","engraving","burn","mark","blood","headstone"])],
        stylus: ["stylus", {
            // C's hands_obj has no entity ID. Keep reading the old object:0 sentinel.
            enc: (value, ctx) => value?.hands ? null : objectRef.enc(value, ctx),
            dec: (wire, ctx, eng) => (!wire && (eng.text || eng.type)) || wire?.$ref === '#/entities/objects/object:0'
                ? { hands: true } : objectRef.dec(wire, ctx),
        }, null],
        position: ["pos", point],
        actionCount: ["actionct", int]
    })],
    warningTarget: ["context.warntype", record({
        objectTraits: warningTraits('obj'),
        polymorphedTraits: warningTraits('polyd'),
        species: ["", {
            enc: wire => wire.species ? monsterKey.enc(wire.speciesidx) : null,
            dec: (wire, ctx, warn) => { warn.speciesidx = species.dec(wire); warn.species = wire ? Makemon.permonstTemplate(warn.speciesidx) : null; },
        }, null]
    })],
    polearm: ["svc.context.polearm", record({
        lastTarget: ["hitmon", monsterRef, null]
    })],
    splitObjects: ["context.objsplit", record({
        parent: ["parent_oid", numberedIdOrNull("object"), null],
        child: ["child_oid", numberedIdOrNull("object"), null]
    })],
    tribute: ["context.tribute", record({
        enabled: ["enabled", bool],
        bookStocked: ["bookstock", flag],
        deathNoticed: ["Deathnotice", flag]
    })],
    novel: ["context.novel", record({
        object: ["id", numberedIdOrNull("object"), null],
        passageCount: ["count", int],
        passageIndices: ["", countedList('pasg', 'count', same), []]
    })],
    achievementTracking: ["context.achieveo", record({
        minesPrize: ["mines_prize_oid", numberedIdOrNull("object"), null],
        sokobanPrize: ["soko_prize_oid", numberedIdOrNull("object"), null],
        castlePrize: ["castle_prize_old", numberedIdOrNull("object"), null],
        minesPrizeType: ["", prizeType('mines_prize'), null],
        sokobanPrizeType: ["", prizeType('soko_prize'), null],
        castlePrizeType: ["", prizeType('castle_prize', 'castle_prize_old'), null],
        minetownReached: ["", syncedWithGame('minetn_reached', 'svc.context.achieveo.minetn_reached', { enc: Boolean, dec: Boolean }), false]
    })],
    lifeLists: ["context.lifelist", record({
        seenUpClose: ["total_seen_upclose", int64],
        photographed: ["total_photographed", int64]
    })],
    repeatCommand: ["gc.command_queue.1", linked(repeatEntry), []],
    extensions: ["", {
        enc: state => ({
            // Paging the next command can still file a line using this fallback clock.
            ...(resumableCommandWork(state) && state._topl_move != null)
                && { [PENDING_TOPLINE_MOVE]: int64.enc(state._topl_move) },
            ...state.ext?.transfer && { [TRANSFER_LANDING]: structuredClone(state.ext.transfer) },
            ...state.u.utotype && (state._dfr_pre_msg || state._dfr_post_msg) && {
                [GOTO_MESSAGES]: { before: nativeText.enc(state._dfr_pre_msg), after: nativeText.enc(state._dfr_post_msg) },
            },
        }),
        dec: (wire, ctx, state) => {
            if (wire?.[TRANSFER_LANDING]) state.ext.transfer = structuredClone(wire[TRANSFER_LANDING]);
            state._dfr_pre_msg = nativeText.dec(wire?.[GOTO_MESSAGES]?.before);
            state._dfr_post_msg = nativeText.dec(wire?.[GOTO_MESSAGES]?.after);
        },
    }, {}],
    lastPushedBoulder: ["_bldrpush_oid", numberedIdOrNull("object"), null],
    lastBoulderPushMessageMove: ["_bldrpushtime", int64],
    lastMonsterCombatNoiseMove: ["noisetime", int64],
    lastMonsterCombatNoiseWasFar: "far_noise",
    lastWarningWailMove: ["wailmsg", int64],
    lastShopkeeperFollowMessageMove: ["followmsg", int64],
    lastShopkeeperPickComplaintMove: ["_pickmovetime", int64, "0"],
    deferredDecorPending: "gd.decor_fumble_override",
    monsterAlignmentCacheMove: ["", derived(state => int64.enc(alignShiftCacheForThisMove(state)[0])), "0"],
    monsterAlignmentCacheSpecialLevel: ["", derived(state => levelId.enc(alignShiftCacheForThisMove(state)[1]?.dlevel)), null],
    lastReportedBurden: ["u._oldcap", vocabulary.burden, "unencumbered"],
    inventoryLetterCursor: ["_lastinvnr", int, 51],
    rememberedTravelTarget: ["iflags.travelcc", { enc: cc => cc && cc.x > 0 ? point.enc(cc) : null, dec: wire => wire ? point.dec(wire) : { x: 0, y: 0 } }, null],
    unsafeWaitWarningCount: ["gd.did_nothing_flag", int, 0],
    unsafeSearchWarningCount: ["ga.already_found_flag", int, 0],
    lastHitPosition: ["", syncedWithGame('gb.bhitpos', 'bhitpos', point), [0,0]],
    lastMonsterCorpseDestroyed: "gd.disintegested",
    savedMealHungerCategory: ["", {
        enc: state => state._saved_hs ? HUNGER.enc(state._save_hs | 0) : null,
        dec: (wire, ctx, state) => { state._saved_hs = wire !== null; state._save_hs = wire === null ? 0 : HUNGER.dec(wire); },
    }, null],
    travel: "context.travel",
    firstTravelStep: "context.travel1",
    forceFight: "context.forcefight",
    suppressPickup: "context.nopick",
    madeAmulet: ["", syncedWithGame('svc.context.made_amulet', 'context.made_amulet', bool), false],
    monstersMoving: ["context.mon_moving", bool],
    heroMovesThisCycle: ["", constant(true), false],
    movementInProgress: "context.mv",
    objectBypassesPresent: ["", syncedWithGame('context.bypasses', 'svc.context.bypasses', flag), false],
    doorOpenedThisMonsterTurn: ["context.door_opened", bool],
    resumeWish: "context.resume_wish"
});
