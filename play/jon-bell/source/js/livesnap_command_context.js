// A command prompt can still have work to resume. The global commandContext
// records those actions and their object references, plus the repeat queue
// for control-A. Repeat input survives import. Undo and redo points do not.
// Each path starts at game; command state, the lock attempt and repeat
// queue name their native owners explicitly.
import * as Makemon from './makemon.js';
import * as C from './livesnap_codecs.js';
import { migrationTraits } from './livesnap_objects.js';
import { ENGRAVING_TYPE } from './livesnap_level_records.js';
import { HUNGER } from './livesnap_hero.js';

/** lock.c xlock; picktyp is the unlocking tool's object type, or for #force 0 (a blunt weapon) or 1 (a blade). */
const lockAttempt = {
    enc: (xlock, ctx) => !xlock || !(xlock.box || xlock.door || xlock.usedtime) ? null : {
        usedTurns: Math.min(xlock.usedtime | 0, 50), successChance: xlock.chance | 0, magicKey: !!xlock.magic_key,
        method: xlock.picktyp > 1 ? { kind: 'picking', tool: C.objectKey.enc(xlock.picktyp) }
            : { kind: 'forcing', force: xlock.picktyp ? 'blade' : 'blunt' },
        box: C.objectRef.enc(xlock.box, ctx), door: xlock.door ? C.point.enc(xlock.door) : null,
    },
    dec: (wire, ctx) => {
        if (!wire) return wire;
        const { method, target } = wire;
        const box = wire.box ?? (target?.kind === 'box' ? target.object : null);
        const door = wire.door ?? (target?.kind === 'door' ? target.position : null);
        return {
            usedtime: wire.usedTurns, chance: wire.successChance, magic_key: wire.magicKey,
            picktyp: method.tool ? C.objectKey.dec(method.tool) : Number(method.force === 'blade'),
            box: C.objectRef.dec(box, ctx), door: door && C.point.dec(door),
        };
    },
};
const REPEAT_COMMAND_ENTRY_KINDS = ["key", "command", "direction", "user input", "integer"];
/** One node of the saved command queue that the repeat command replays. */
const repeatEntry = {
    enc: node => {
        switch (node.typ) {
            case 0: return { kind: 'key', character: String.fromCharCode(node.key) };
            case 1: return { kind: 'command', command: node.ec_entry.name };
            case 2: return { kind: 'direction', direction: { dx: node.dirx, dy: node.diry, dz: node.dirz } };
            case 3: return { kind: 'user input' };
            case 4: return { kind: 'integer', value: node.intval };
        }
    },
    dec: ({ kind, character, command, direction, value }, ctx) => ({
        typ: REPEAT_COMMAND_ENTRY_KINDS.indexOf(kind), key: character?.charCodeAt(0),
        ec_entry: command && ctx.command(command),
        dirx: direction?.dx, diry: direction?.dy, dirz: direction?.dz,
        intval: value, next: null,
    }),
};
export const resumableCommandWork = state => state.u.utotype || state.context.resume_wish
    || state.context.victual?.piece || state.context.tin?.tin || state.context.spbook?.book
    || state.xlock?.usedtime || state.context.takeoff?.mask
    || (state.context.digging?.effort && state.context.digging.level?.dlevel > 0);
const historicalObjectId = C.idOrNull("object");
const historicalMonsterId = C.idOrNull("monster");
// Prize fields share a prefix for the identity, native type and optional module id.
// Castle uses the historical _old spelling for its identity.
function prizeType(prefix, oid = prefix + '_oid') {
    const otyp = prefix + '_otyp', mod = prefix + '_mod';
    return {
        enc: prizes => {
            if (!prizes?.[oid]) return null;
            if (prizes[mod]) return `mod:${prizes[mod]}`;
            return C.orNull(C.objectKey, 0).enc(prizes[otyp]);
        },
        dec: (wire, ctx, prizes) => {
            if (!wire) {
                prizes[otyp] = 0;
                delete prizes[mod];
                return;
            }
            const type = C.moduleObjectTypeByKey(wire);
            prizes[otyp] = type ? type.like : C.objectKey.dec(wire);
            prizes[mod] = type?.id;
        },
    };
}
const COMMAND_CONTEXT_HISTORY = {
    splitObjects: ["objsplit", C.recordOf(historicalObjectId, {
        parent: "parent_oid",
        child: "child_oid",
    }, '', null)],
    tribute: C.recordOf(C.flag, {
        enabled: C.bool,
        bookStocked: "bookstock",
        deathNoticed: "Deathnotice",
    }),
    novel: C.record({
        object: ["id", historicalObjectId, null],
        passageCount: ["count", C.int],
        passageIndices: ["", C.sliceToCountOnExport('pasg', 'count', C.same), []],
    }),
    achievementTracking: ["achieveo", C.recordOf(historicalObjectId, {
        minesPrize: "mines_prize_oid",
        sokobanPrize: "soko_prize_oid",
        castlePrize: "castle_prize_old",
        minesPrizeType: ["", prizeType('mines_prize'), null],
        sokobanPrizeType: ["", prizeType('soko_prize'), null],
        castlePrizeType: ["", prizeType('castle_prize', 'castle_prize_old'), null],
        minetownReached: ["", C.dualSync('minetn_reached', 'svc.context.achieveo.minetn_reached', C.bool), false],
    }, '', null)],
};
const tipsShown = {
    enc: tips => String((tips ?? []).reduce((mask, shown, tip) => mask | (shown && 1 << tip), 0)),
    dec: wire => Array.from({ length: 4 }, (_, tip) => !!(Number(wire) & 1 << tip)),
};
// Warning masks are native bitsets, but their portable ordered sets retain supplied order.
const warningTraits = field => [field, C.orderedSet(migrationTraits, `_livesnapTraitOrder.${field}`), []];
export const COMMAND_CONTEXT = [
    ...C.fieldsOf(C.flag, {
        wizardCount: ["no_of_wizards", C.int],
        runMode: ["run", C.vocabulary.commandRunMode, "none"],
        startingPet: ["startingpet_mid", historicalMonsterId, null],
        startingPetSpecies: ["startingpet_typ", C.species, null],
        mysteriousForceCounter: ["mysteryforce", C.int],
        randomizedEscapeIntroducer: ["rndencode", C.int],
        warningLevel: ["warnlevel", C.int],
        nextAttributeCheckMove: ["next_attrib_check", C.nativeDefault(C.int64, 600)],
        nextClairvoyanceMove: ["seer_turn", C.int64],
        lastStethoscopeMove: ["stethoscope_seq", C.int64],
        tipsShown: ["tips", tipsShown],
        jingle: C.text,
        digging: C.recordOf(C.flag, {
            effort: C.int,
            level: ["level", {
                enc: lev => lev?.dlevel > 0 ? C.levelId.enc(lev) : null,
                dec: C.levelId.dec,
            }, null],
            position: ["pos", C.point],
            lastDigMove: ["lastdigtime", C.int64],
            down: true,
            chewing: "chew",
            warned: true,
            quiet: true,
        }),
        tin: C.recordOf(C.int, {
            object: ["tin", C.objectRef, null],
            usedTurns: "usedtime",
            requiredTurns: "reqtime",
        }),
        spellbook: ["spbook", C.record({
            object: ["book", C.objectRef, null],
            remainingDelay: ["delay", C.int],
        })],
        takeoff: C.recordOf(C.int64, {
            remainingMask: "mask",
            currentMask: "what",
            remainingDelay: ["delay", C.int],
            cancelledPuttingOn: ["cancelled_don", C.flag],
            verb: ["disrobing", C.text],
        }),
        meal: ["victual", C.recordOf(C.flag, {
            object: ["piece", C.objectRef, null],
            usedTurns: ["usedtime", C.int],
            requiredTurns: ["reqtime", C.int],
            nutritionPerTurnCode: ["nmod", C.int],
            couldChoke: "canchoke",
            fullWarningGiven: "fullwarn",
            eating: true,
            resetAtTurnEnd: "doreset",
        })],
        engraving: C.record({
            text: C.nativeText,
            nextCharacterIndex: ["nextc", {
                enc: value => typeof value === 'number' ? value : 0,
                dec: wire => wire,
            }],
            type: ENGRAVING_TYPE,
            stylus: ["stylus", {
                // C's hands_obj has no entity ID. Keep reading the old object:0 sentinel.
                enc: (value, ctx) => value?.hands ? null : C.objectRef.enc(value, ctx),
                dec: (wire, ctx, eng) => (!wire && (eng.text || eng.type)) || wire?.$ref === '#/entities/objects/object:0'
                    ? { hands: true } : C.objectRef.dec(wire, ctx),
            }, null],
            position: ["pos", C.point],
            actionCount: ["actionct", C.int],
        }),
        warningTarget: ["warntype", C.record({
            objectTraits: warningTraits('obj'),
            polymorphedTraits: warningTraits('polyd'),
            species: ["", {
                enc: warn => warn.species ? C.monsterKey.enc(warn.speciesidx) : null,
                dec: (wire, ctx, warn) => {
                    warn.speciesidx = C.species.dec(wire);
                    warn.species = wire ? Makemon.permonstTemplate(warn.speciesidx) : null;
                },
            }, null],
        })],
        ...COMMAND_CONTEXT_HISTORY,
        lifeLists: ["lifelist", C.recordOf(C.int64, {
            seenUpClose: "total_seen_upclose",
            photographed: "total_photographed",
        })],
        travel: true,
        firstTravelStep: "travel1",
        forceFight: "forcefight",
        suppressPickup: "nopick",
        monstersMoving: ["mon_moving", C.bool],
        movementInProgress: "mv",
        doorOpenedThisMonsterTurn: ["door_opened", C.bool],
        resumeWish: "resume_wish",
    }, 'context'),
    ...C.fieldsOf(C.flag, {
        currentFruit: ["svc.context.current_fruit", C.idOrNull("fruit"), null],
        lastSnickersneeMove: ["svc.context.snickersnee_turn", C.int64],
        makeObjectTrapWarningCount: ["mkot_trap_warn_count", C.int],
        lockAttempt: ["xlock", lockAttempt, null],
        polearm: ["svc.context.polearm", C.record({ lastTarget: ["hitmon", C.monsterRef, null] })],
        repeatCommand: ["gc.command_queue.1", C.linked(repeatEntry), []],
        extensions: ["", C.derived(() => ({})), {}],
        lastPushedBoulder: ["_bldrpush_oid", historicalObjectId, null],
        lastBoulderPushMessageMove: ["_bldrpushtime", C.int64],
        lastMonsterCombatNoiseMove: ["noisetime", C.int64],
        lastMonsterCombatNoiseWasFar: "far_noise",
        lastWarningWailMove: ["wailmsg", C.int64],
        lastShopkeeperFollowMessageMove: ["followmsg", C.int64],
        lastShopkeeperPickComplaintMove: ["_pickmovetime", C.int64, "0"],
        deferredDecorPending: "gd.decor_fumble_override",
        monsterAlignmentCacheMove: ["", C.derived(state => C.int64.enc(alignShiftCacheForThisMove(state)[0])), "0"],
        monsterAlignmentCacheSpecialLevel: ["", C.derived(state => C.levelId.enc(alignShiftCacheForThisMove(state)[1]?.dlevel)), null],
        lastReportedBurden: ["u._oldcap", C.vocabulary.burden, "unencumbered"],
        inventoryLetterCursor: ["_lastinvnr", C.int, 51],
        rememberedTravelTarget: ["iflags.travelcc", {
            enc: cc => cc && cc.x > 0 ? C.point.enc(cc) : null,
            dec: wire => wire ? C.point.dec(wire) : { x: 0, y: 0 },
        }, null],
        unsafeWaitWarningCount: ["gd.did_nothing_flag", C.int, 0],
        unsafeSearchWarningCount: ["ga.already_found_flag", C.int, 0],
        lastHitPosition: ["", C.dualSync('gb.bhitpos', 'bhitpos', C.point), [0, 0]],
        lastMonsterCorpseDestroyed: "gd.disintegested",
        savedMealHungerCategory: ["", {
            enc: state => state._saved_hs ? HUNGER.enc(state._save_hs | 0) : null,
            dec: (wire, ctx, state) => {
                state._saved_hs = wire !== null;
                state._save_hs = wire === null ? 0 : HUNGER.dec(wire);
            },
        }, null],
        madeAmulet: ["", C.dualSync('svc.context.made_amulet', 'context.made_amulet', C.bool), false],
        heroMovesThisCycle: ["", C.constant(true), false],
        objectBypassesPresent: ["", C.dualSync('context.bypasses', 'svc.context.bypasses', C.flag), false],
    }),
];

const STALE_ALIGN_SHIFT_CACHE = [0, null];
function alignShiftCacheForThisMove(state) {
    const [cachedOnMove, cachedSpecialLevel] = Makemon.align_shift_cache();
    return cachedOnMove === state.moves ? [cachedOnMove, cachedSpecialLevel] : STALE_ALIGN_SHIFT_CACHE;
}
