// A command prompt can still have work to resume. The global commandContext
// records those actions and their object references, plus the repeat queue
// for control-A. Repeat input survives import. Undo and redo points do not.
// Plain paths below are relative to game.context. A leading dot selects
// another path on game, such as the lock attempt or repeat queue.
import { align_shift_cache, permonstTemplate } from './makemon.js';
import * as C from './livesnap_codecs.js';
import { migrationTraits } from './livesnap_objects.js';
import { HUNGER } from './livesnap_hero.js';

function alignmentCache(g) {
    const cached = align_shift_cache();
    return cached[0] === g.moves ? cached : [0, null];
}
// Prize fields share a prefix for the identity, native type and optional module id.
// Castle uses the historical _old spelling for its identity.
function prizeType(prefix, oid = prefix + '_oid') {
    const otyp = prefix + '_otyp', mod = prefix + '_mod';
    return {
        enc: a => !a?.[oid] ? null : a[mod] ? `mod:${a[mod]}` : C.orNull(C.objectKey).enc(a[otyp]),
        dec: (w, ctx, a) => {
            if (!w) { a[otyp] = 0; delete a[mod]; return; }
            const type = C.moduleObjectTypeByKey(w);
            a[otyp] = type ? type.like : C.objectKey.dec(w);
            a[mod] = type?.id;
        },
    };
}
/** lock.c xlock; picktyp is the unlocking tool's object type, or for #force 0 (a blunt weapon) or 1 (a blade). */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: xlock.usedtime | 0, successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: xlock.picktyp > 1 ? { kind: 'picking', tool: C.objectKey.enc(xlock.picktyp) }
            : { kind: 'forcing', force: xlock.picktyp ? 'blade' : 'blunt' },
        box: C.objectRef.enc(xlock.box, ctx), door: xlock.door ? C.point.enc(xlock.door) : null,
    },
    dec: (w, ctx) => w && {
        usedtime: w.usedTurns, chance: w.successChance, magic_key: w.magicKey,
        picktyp: w.method.tool ? C.objectKey.dec(w.method.tool) : Number(w.method.force === 'blade'),
        box: C.objectRef.dec(w.box ?? (w.target?.kind === 'box' ? w.target.object : null), ctx),
        door: (w.door ?? (w.target?.kind === 'door' ? w.target.position : null)) && C.point.dec(w.door ?? w.target.position),
    },
};
const REPEAT_KINDS = C.defs.repeatCommandEntry.oneOf.map(arm => arm.properties.kind.const);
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
    dec: w => Array.from({ length: 4 }, (_, tip) => !!(Number(w) & 1 << tip)),
};
// Warning masks are native bitsets, but their portable ordered sets retain supplied order.
const warningTraits = field => [field, C.orderedSet(migrationTraits, `_livesnapTraitOrder.${field}`)];
// A free end_turn hook can leave a transfer pending. The kit extension
// carries the landing. Our private extensions retain its before/after text
// and the fallback message clock for later paging. That clock is independent
// of the standing message. importPortableSave reinstates it after message
// recall, which would otherwise overwrite it.
const TRANSFER_LANDING = 'ai.mazesofmenace.phase2.transfer-landing';
const GOTO_MESSAGES = 'org.mazesofmenace.deferred-goto-messages.v1';
export const PENDING_TOPLINE_MOVE = 'org.mazesofmenace.pending-topline-move.v1';
// Resumable work uses a null default for its independent fallback message clock.
export const resumableCommandWork = g => g.context.victual?.piece || g.context.tin?.tin || g.context.spbook?.book
    || g.xlock?.usedtime || g.context.takeoff?.mask
    || (g.context.digging?.effort && g.context.digging.level?.dlevel > 0);
export const COMMAND_CONTEXT = C.mapped('commandContextState', {
    extensions: {
        enc: g => ({
            // Paging the next command can still file a line using this fallback clock.
            ...(g.u.utotype || g.context.resume_wish || (resumableCommandWork(g) && g._topl_move != null))
                && { [PENDING_TOPLINE_MOVE]: C.orNull(C.int64, null).enc(g._topl_move) },
            ...g.ext?.transfer && { [TRANSFER_LANDING]: structuredClone(g.ext.transfer) },
            ...g.u.utotype && (g._dfr_pre_msg || g._dfr_post_msg) && {
                [GOTO_MESSAGES]: { before: C.nativeText.enc(g._dfr_pre_msg), after: C.nativeText.enc(g._dfr_post_msg) },
            },
        }),
        dec: (w, ctx, g) => {
            if (w?.[TRANSFER_LANDING]) g.ext.transfer = structuredClone(w[TRANSFER_LANDING]);
            g._dfr_pre_msg = C.nativeText.dec(w?.[GOTO_MESSAGES]?.before);
            g._dfr_post_msg = C.nativeText.dec(w?.[GOTO_MESSAGES]?.after);
        },
    },
    wizardCount: 'no_of_wizards', runMode: 'run', startingPet: 'startingpet_mid', startingPetSpecies: 'startingpet_typ',
    currentFruit: ['.svc.context.current_fruit', C.historic('fruit')],
    mysteriousForceCounter: 'mysteryforce', randomizedEscapeIntroducer: 'rndencode', warningLevel: 'warnlevel',
    nextAttributeCheckMove: ['next_attrib_check', C.withDefault(C.int64, 600)],
    nextClairvoyanceMove: 'seer_turn', lastSnickersneeMove: '.svc.context.snickersnee_turn',
    lastStethoscopeMove: 'stethoscope_seq', makeObjectTrapWarningCount: '.mkot_trap_warn_count',
    firstTravelStep: 'travel1', forceFight: 'forcefight', suppressPickup: 'nopick',
    madeAmulet: C.dualSync('svc.context.made_amulet', 'context.made_amulet', C.bool),
    monstersMoving: ['mon_moving', C.bool], heroMovesThisCycle: C.constant(true), movementInProgress: 'mv',
    objectBypassesPresent: C.dualSync('context.bypasses', 'svc.context.bypasses', C.flag),
    doorOpenedThisMonsterTurn: ['door_opened', C.bool], tipsShown: ['tips', tipsShown],
    digging: ['digging', {
        level: ['level', { enc: lev => lev?.dlevel > 0 ? C.levelId.enc(lev) : null, dec: C.levelId.dec }],
        position: 'pos', lastDigMove: 'lastdigtime', chewing: 'chew',
    }, 'same'],
    lockAttempt: ['.xlock', lockAttempt],
    tin: ['tin', { object: 'tin', usedTurns: 'usedtime', requiredTurns: 'reqtime' }],
    spellbook: ['spbook', { object: 'book', remainingDelay: 'delay' }],
    takeoff: ['takeoff', { remainingMask: 'mask', currentMask: 'what', remainingDelay: 'delay', cancelledPuttingOn: 'cancelled_don', verb: 'disrobing' }],
    meal: ['victual', {
        object: 'piece', usedTurns: 'usedtime', requiredTurns: 'reqtime', nutritionPerTurnCode: 'nmod',
        couldChoke: 'canchoke', fullWarningGiven: 'fullwarn', resetAtTurnEnd: 'doreset',
    }, 'same'],
    engraving: ['engraving', {
        text: ['text', C.nativeText], nextCharacterIndex: ['nextc', { enc: v => typeof v === 'number' ? v : 0, dec: w => w }],
        stylus: ['stylus', {
            // C's hands_obj has no entity ID. Keep reading the old object:0 sentinel.
            enc: (v, ctx) => v?.hands ? null : C.objectRef.enc(v, ctx),
            dec: (w, ctx, eng) => (!w && eng.text) || w?.$ref === '#/entities/objects/object:0'
                ? { hands: true } : C.objectRef.dec(w, ctx),
        }],
        position: 'pos', actionCount: 'actionct',
    }, 'same'],
    warningTarget: ['warntype', {
        objectTraits: warningTraits('obj'), polymorphedTraits: warningTraits('polyd'),
        species: {
            enc: w => w.species ? C.monsterKey.enc(w.speciesidx) : null,
            dec: (w, ctx, warn) => { warn.speciesidx = C.species.dec(w); warn.species = w ? permonstTemplate(warn.speciesidx) : null; },
        },
    }],
    polearm: ['.svc.context.polearm', { lastTarget: 'hitmon' }],
    splitObjects: ['objsplit', { parent: 'parent_oid', child: 'child_oid' }],
    tribute: ['tribute', { enabled: ['enabled', C.bool], bookStocked: 'bookstock', deathNoticed: 'Deathnotice' }],
    novel: ['novel', { object: 'id', passageCount: 'count', passageIndices: C.countedList('pasg', 'count', C.same) }],
    achievementTracking: ['achieveo', {
        minesPrize: 'mines_prize_oid', sokobanPrize: 'soko_prize_oid', castlePrize: 'castle_prize_old',
        minesPrizeType: prizeType('mines_prize'),
        sokobanPrizeType: prizeType('soko_prize'),
        castlePrizeType: prizeType('castle_prize', 'castle_prize_old'),
        minetownReached: {
            enc: (a, ctx) => !!(a?.minetn_reached || ctx.game.svc?.context?.achieveo?.minetn_reached),
            dec: (w, ctx, a) => { a.minetn_reached = (((ctx.game.svc ??= {}).context ??= {}).achieveo ??= {}).minetn_reached = !!w; },
        },
    }],
    lifeLists: ['lifelist', { seenUpClose: 'total_seen_upclose', photographed: 'total_photographed' }],
    repeatCommand: ['.gc.command_queue.1', C.linked(repeatEntry)],
    lastPushedBoulder: '._bldrpush_oid', lastBoulderPushMessageMove: '._bldrpushtime',
    lastMonsterCombatNoiseMove: '.noisetime', lastMonsterCombatNoiseWasFar: '.far_noise',
    lastWarningWailMove: '.wailmsg', lastShopkeeperFollowMessageMove: '.followmsg',
    lastHitPosition: C.dualSync('gb.bhitpos', 'bhitpos', C.point),
    lastMonsterCorpseDestroyed: '.gd.disintegested',
    savedMealHungerCategory: {
        enc: g => g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null,
        dec: (w, ctx, g) => { g._saved_hs = w !== null; g._save_hs = w === null ? 0 : HUNGER.dec(w); },
    },
    lastShopkeeperPickComplaintMove: '._pickmovetime', deferredDecorPending: '.gd.decor_fumble_override',
    // makemon.c align_shift()'s cache is read only on the move it was made: on any other it is written neutral
    monsterAlignmentCacheMove: { enc: g => C.int64.enc(alignmentCache(g)[0]), dec: () => {} },
    monsterAlignmentCacheSpecialLevel: { enc: g => C.levelId.enc(alignmentCache(g)[1]?.dlevel), dec: () => {} },
    lastReportedBurden: '.u._oldcap', inventoryLetterCursor: '._lastinvnr',
    rememberedTravelTarget: ['.iflags.travelcc', { enc: cc => cc && cc.x > 0 ? C.point.enc(cc) : null, dec: w => w ? C.point.dec(w) : { x: 0, y: 0 } }],
    unsafeWaitWarningCount: '.gd.did_nothing_flag', unsafeSearchWarningCount: '.ga.already_found_flag',
}, { prefix: 'context.', auto: 'snake' });
