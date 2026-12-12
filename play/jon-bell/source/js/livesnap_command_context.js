// Interrupted actions, repeat commands and gameplay command context.
import { align_shift_cache, permonstTemplate } from './makemon.js';
import {
    orNull, objectKey, moduleObjectTypeByKey as extObjectByKey, objectRef, point, schema, mapped,
    historic, withDefault, int64, dualSync, bool, constant, flag, levelId, nativeText, monsterKey,
    species, countedList, same, linked,
} from './livesnap_codecs.js';
import { migrationTraits } from './livesnap_objects.js';
import { HUNGER } from './livesnap_hero.js';

const defs = schema.$defs;
const alignmentCache = g => align_shift_cache()[0] === g.moves ? align_shift_cache() : [0, null];
const prizeType = (oidField, otypField, modField) => ({
    enc: a => !a?.[oidField] ? null : modField && a[modField] ? `mod:${a[modField]}` : orNull(objectKey).enc(a[otypField]),
    dec: (w, ctx, a) => {
        if (!w) { a[otypField] = 0; if (modField) delete a[modField]; return; }
        const type = modField && extObjectByKey(w);
        a[otypField] = type ? type.like : objectKey.dec(w);
        if (modField) a[modField] = type?.id;
    },
});
/** lock.c xlock; picktyp is the unlocking tool's object type, or for #force 0 (a blunt weapon) or 1 (a blade). */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: xlock.usedtime | 0, successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: xlock.picktyp > 1 ? { kind: 'picking', tool: objectKey.enc(xlock.picktyp) }
            : { kind: 'forcing', force: xlock.picktyp ? 'blade' : 'blunt' },
        box: objectRef.enc(xlock.box, ctx), door: xlock.door ? point.enc(xlock.door) : null,
    },
    dec: (w, ctx) => w && {
        usedtime: w.usedTurns, chance: w.successChance, magic_key: w.magicKey,
        picktyp: w.method.tool ? objectKey.dec(w.method.tool) : Number(w.method.force === 'blade'),
        box: objectRef.dec(w.box ?? (w.target?.kind === 'box' ? w.target.object : null), ctx),
        door: (w.door ?? (w.target?.kind === 'door' ? w.target.position : null)) && point.dec(w.door ?? w.target.position),
    },
};
const REPEAT_KINDS = defs.repeatCommandEntry.oneOf.map(arm => arm.properties.kind.const);
/** One node of the saved command queue that the repeat command replays. */
const repeatEntry = {
    enc: node => [
        () => ({ kind: 'key', character: String.fromCharCode(node.key) }),
        () => ({ kind: 'command', command: node.ec_entry.name }),
        () => ({ kind: 'direction', direction: { dx: node.dirx, dy: node.diry, dz: node.dirz } }),
        () => ({ kind: 'user input' }),
        () => ({ kind: 'integer', value: node.intval }),
    ][node.typ](),
    dec: (w, ctx) => ({
        typ: REPEAT_KINDS.indexOf(w.kind), key: w.character?.charCodeAt(0), ec_entry: w.command && ctx.command(w.command),
        dirx: w.direction?.dx, diry: w.direction?.dy, dirz: w.direction?.dz, intval: w.value, next: null,
    }),
};
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: w => Array.from({ length: 4 }, (_, tip) => !!(Number(w) & 1 << tip)),
};
/**
 * 12.1 CommandContextState — `owner` is `game`; plain paths read `game.context.<path>`, leading '.' reads `game.<path>`;
 * unlisted keys (`travel`, `jingle`, `resumeWish`) map to `context.<snake_case>`.
 * Helper tables/codecs:
 *   - Nested records (`digging`, `tin`, `spellbook`, `takeoff`, `meal`, `engraving`, `warningTarget`, `polearm`,
 *     `splitObjects`, `tribute`, `novel`, `achievementTracking`, `lifeLists`) derive their child `$def` from schema `$ref`.
 *   - `lockAttempt` (`game.xlock`, null unless box/door/usedtime): `picktyp > 1` -> `{ kind:'picking', tool }`,
 *     else `{ kind:'forcing', force: picktyp ? 'blade' : 'blunt' }`; decode also accepts legacy `w.target`.
 *   - `achievementTracking` (`context.achieveo`): `prizeType` encodes module `soko_prize_mod` as `mod:<id>`
 *     (decoding back to `soko_prize_otyp = type.like` + `soko_prize_mod = type.id`); `minetownReached` syncs
 *     both `context.achieveo` and `svc.context.achieveo` (like dual-stored `madeAmulet`, `objectBypassesPresent`,
 *     and `lastHitPosition`: `dualSync('gb.bhitpos', 'bhitpos', point)`).
 *   - `repeatCommand`: `.gc.command_queue.1` via `linked(repeatEntry)` (resolving commands through `ctx.command`).
 *   - `heroMovesThisCycle` is `constant(true)`; `savedMealHungerCategory` emits `g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null`
 *     and restores both `g._saved_hs = w !== null` and `g._save_hs = w === null ? 0 : HUNGER.dec(w)`;
 *     `resumeWish` also causes `importRecord()` to set `game.iflags.term_gone = 1`.
 */
// A transfer scheduled by a free end_turn hook is still pending at the prompt.
const TRANSFER_LANDING = 'ai.mazesofmenace.phase2.transfer-landing';
const GOTO_MESSAGES = 'org.mazesofmenace.deferred-goto-messages.v1';
export const PENDING_TOPLINE_MOVE = 'org.mazesofmenace.pending-topline-move.v1';
// Resumable work uses a null default for its independent fallback message clock.
export const resumableCommandWork = g => g.context.victual?.piece || g.context.tin?.tin || g.context.spbook?.book
    || g.xlock?.usedtime || g.context.takeoff?.mask
    || (g.context.digging?.effort && g.context.digging.level?.dlevel > 0);
export const COMMAND_CONTEXT = mapped('commandContextState', {
    extensions: {
        enc: g => ({
            // Paging the next command can still file a line using this fallback clock.
            ...(g.u.utotype || g.context.resume_wish || (resumableCommandWork(g) && g._topl_move != null))
                && { [PENDING_TOPLINE_MOVE]: orNull(int64, null).enc(g._topl_move) },
            ...g.ext?.transfer && { [TRANSFER_LANDING]: structuredClone(g.ext.transfer) },
            ...g.u.utotype && (g._dfr_pre_msg || g._dfr_post_msg) && {
                [GOTO_MESSAGES]: { before: nativeText.enc(g._dfr_pre_msg), after: nativeText.enc(g._dfr_post_msg) },
            },
        }),
        dec: (w, ctx, g) => {
            if (w?.[TRANSFER_LANDING]) g.ext.transfer = structuredClone(w[TRANSFER_LANDING]);
            g._dfr_pre_msg = nativeText.dec(w?.[GOTO_MESSAGES]?.before);
            g._dfr_post_msg = nativeText.dec(w?.[GOTO_MESSAGES]?.after);
        },
    },
    wizardCount: 'no_of_wizards', runMode: 'run', startingPet: 'startingpet_mid', startingPetSpecies: 'startingpet_typ',
    currentFruit: ['.svc.context.current_fruit', historic('fruit')],
    mysteriousForceCounter: 'mysteryforce', randomizedEscapeIntroducer: 'rndencode', warningLevel: 'warnlevel',
    nextAttributeCheckMove: ['next_attrib_check', withDefault(int64, 600)],
    nextClairvoyanceMove: 'seer_turn', lastSnickersneeMove: '.svc.context.snickersnee_turn',
    lastStethoscopeMove: 'stethoscope_seq', makeObjectTrapWarningCount: '.mkot_trap_warn_count',
    firstTravelStep: 'travel1', forceFight: 'forcefight', suppressPickup: 'nopick',
    madeAmulet: dualSync('svc.context.made_amulet', 'context.made_amulet', bool),
    monstersMoving: ['mon_moving', bool], heroMovesThisCycle: constant(true), movementInProgress: 'mv',
    objectBypassesPresent: dualSync('context.bypasses', 'svc.context.bypasses', flag),
    doorOpenedThisMonsterTurn: ['door_opened', bool], tipsShown: ['tips', tipsShown],
    digging: ['digging', {
        level: ['level', { enc: lev => lev?.dlevel > 0 ? levelId.enc(lev) : null, dec: levelId.dec }],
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
        text: ['text', nativeText], nextCharacterIndex: ['nextc', { enc: v => typeof v === 'number' ? v : 0, dec: w => w }],
        stylus: ['stylus', {
            enc: (v, ctx) => v?.hands ? { $ref: '#/entities/objects/object:0' } : objectRef.enc(v, ctx),
            dec: (w, ctx) => w?.$ref === '#/entities/objects/object:0' ? { hands: true } : objectRef.dec(w, ctx),
        }],
        position: 'pos', actionCount: 'actionct',
    }, 'same'],
    warningTarget: ['warntype', {
        objectTraits: ['obj', migrationTraits], polymorphedTraits: ['polyd', migrationTraits],
        species: {
            enc: w => w.species ? monsterKey.enc(w.speciesidx) : null,
            dec: (w, ctx, warn) => { warn.speciesidx = species.dec(w); warn.species = w ? permonstTemplate(warn.speciesidx) : null; },
        },
    }],
    polearm: ['.svc.context.polearm', { lastTarget: 'hitmon' }],
    splitObjects: ['objsplit', { parent: 'parent_oid', child: 'child_oid' }],
    tribute: ['tribute', { enabled: ['enabled', bool], bookStocked: 'bookstock', deathNoticed: 'Deathnotice' }],
    novel: ['novel', { object: 'id', passageCount: 'count', passageIndices: countedList('pasg', 'count', same) }],
    achievementTracking: ['achieveo', {
        minesPrize: 'mines_prize_oid', sokobanPrize: 'soko_prize_oid', castlePrize: 'castle_prize_old',
        minesPrizeType: prizeType('mines_prize_oid', 'mines_prize_otyp', 'mines_prize_mod'),
        sokobanPrizeType: prizeType('soko_prize_oid', 'soko_prize_otyp', 'soko_prize_mod'),
        castlePrizeType: prizeType('castle_prize_old', 'castle_prize_otyp', 'castle_prize_mod'),
        minetownReached: {
            enc: (a, ctx) => !!(a?.minetn_reached || ctx.game.svc?.context?.achieveo?.minetn_reached),
            dec: (w, ctx, a) => { a.minetn_reached = (((ctx.game.svc ??= {}).context ??= {}).achieveo ??= {}).minetn_reached = !!w; },
        },
    }],
    lifeLists: ['lifelist', { seenUpClose: 'total_seen_upclose', photographed: 'total_photographed' }],
    repeatCommand: ['.gc.command_queue.1', linked(repeatEntry)],
    lastPushedBoulder: '._bldrpush_oid', lastBoulderPushMessageMove: '._bldrpushtime',
    lastMonsterCombatNoiseMove: '.noisetime', lastMonsterCombatNoiseWasFar: '.far_noise',
    lastWarningWailMove: '.wailmsg', lastShopkeeperFollowMessageMove: '.followmsg',
    lastHitPosition: dualSync('gb.bhitpos', 'bhitpos', point),
    lastMonsterCorpseDestroyed: '.gd.disintegested',
    savedMealHungerCategory: {
        enc: g => g._saved_hs ? HUNGER.enc(g._save_hs | 0) : null,
        dec: (w, ctx, g) => { g._saved_hs = w !== null; g._save_hs = w === null ? 0 : HUNGER.dec(w); },
    },
    lastShopkeeperPickComplaintMove: '._pickmovetime', deferredDecorPending: '.gd.decor_fumble_override',
    // makemon.c align_shift()'s cache is read only on the move it was made: on any other it is written neutral
    monsterAlignmentCacheMove: { enc: g => int64.enc(alignmentCache(g)[0]), dec: () => {} },
    monsterAlignmentCacheSpecialLevel: { enc: g => levelId.enc(alignmentCache(g)[1]?.dlevel), dec: () => {} },
    lastReportedBurden: '.u._oldcap', inventoryLetterCursor: '._lastinvnr',
    rememberedTravelTarget: ['.iflags.travelcc', { enc: cc => cc && cc.x > 0 ? point.enc(cc) : null, dec: w => w ? point.dec(w) : { x: 0, y: 0 } }],
    unsafeWaitWarningCount: '.gd.did_nothing_flag', unsafeSearchWarningCount: '.ga.already_found_flag',
}, { prefix: 'context.', auto: 'snake' });
