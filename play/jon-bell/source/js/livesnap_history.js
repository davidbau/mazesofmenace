// Portable message recall (^P), independent of the Undo timeline. The
// history ring, standing message and visible top line can all differ.
// Export separates them so import can tell what the next key will file.
// The deferred callback in livesnap.js restores the recall cursor after
// that first input wait, when the final history length is known.
import { game } from './gstate.js';
import * as NH from './const.js';
import { setBitKeys, bool, choice, decode, encode, fields, numberedIdOrNull, int, int64, listOf, nativeText,
    orNull, record, vocabulary, withDefault,
} from './livesnap_codecs.js';
import * as Display from './display.js';
import { cannibal_check_move } from './eat.js';
import { mtoss_annoy_move } from './mthrowu.js';
import { cleave_clockwise } from './uhitm.js';
import { wish_history_list } from './zap.js';
import * as Lua from './nhlua.js';
import { msgmv, set_msgmv } from './mon.js';

const nullableInt64 = orNull(int64, null);

/** A C function-static the port keeps in a module, through that module's accessor. */
const moduleVariable = (accessor, codec) => ({ enc: (state, ctx) => codec.enc(accessor(), ctx), dec: (wire, ctx) => { accessor(codec.dec(wire, ctx)); } });
const gameLog = listOf(record({
    move: ["turn", int64],
    text: ["text", nativeText],
    attributes: ["flags", setBitKeys('gameLogAttribute'), []]
}));

/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
export const HISTORY = fields({
    repeatSuppressionMessage: ["_prevmsg", nativeText, ""],
    lastMessageKind: ["iflags.last_msg", choice(["none","one item here","tower of flame","caught in explosion","enveloped in gas","object glows","object name only","okay do not die","back on ground","growl","hide under","monster removes item","not a specific message"], [
        NH.PLNMSG_UNKNOWN, NH.PLNMSG_ONE_ITEM_HERE, NH.PLNMSG_TOWER_OF_FLAME, NH.PLNMSG_CAUGHT_IN_EXPLOSION,
        NH.PLNMSG_ENVELOPED_IN_GAS, NH.PLNMSG_OBJ_GLOWS, NH.PLNMSG_OBJNAM_ONLY, NH.PLNMSG_OK_DONT_DIE,
        NH.PLNMSG_BACK_ON_GROUND, NH.PLNMSG_GROWL, NH.PLNMSG_HIDE_UNDER, NH.PLNMSG_MON_TAKES_OFF_ITEM, 12,
    ]), "none"],
    lastHidingMonster: ["l.last_hider", numberedIdOrNull("monster"), null],
    whatDoesIntroShown: ["_whatdoes_once", bool],
    versionInformationInitialized: ["", { enc: Lua.lua_version_known, dec: wire => { if (wire) Lua.get_lua_version(); } }, false],
    simpleOptionsHelpEnabled: ["simple_options_help", bool],
    warningArtifactVisibleMonsterCount: ["warn_obj_cnt", int, 0],
    autoSelectHintWithoutConfirmationCount: ["ga.A_first_hint", int, 0],
    autoSelectHintWithConfirmationCount: ["ga.A_second_hint", int, 0],
    returningWeaponMessageCooldownMove: ["", moduleVariable(mtoss_annoy_move, int64), "0"],
    elementalSiegeMessageCooldownMove: ["", { enc: () => int64.enc(msgmv), dec: wire => set_msgmv(Number(wire)) }, "0"],
    nextCleaverSweepDirection: ["", moduleVariable(cleave_clockwise, withDefault(choice(["clockwise","counterclockwise"], [true, false]), false)), "counterclockwise"],
    pendingDelayedShapeChange: ["mvl_change", choice(["none","polymorph","lycanthropy"]), "none"],
    lastCannibalismCheckMove: ["", moduleVariable(cannibal_check_move, int64), "0"],
    lastMentionedDecor: ["iflags.prev_decor", vocabulary.terrain, "stone"],
    gameLog: ["gamelog", gameLog, []],
    wishHistory: ["", moduleVariable(wish_history_list, listOf(nativeText)), []]
});

/** 12.2: the ^P ring, gt.toplines (not yet in the ring) and the game log. */
function recallText(text, semantic = text, unwrapped = game._getlin_hist?.has(text)) {
    // update_topl replaces wrapping spaces with newlines in the semantic buffer.
    // getlin/putmsghistory bypass that loop. Terminal cursor skips are spaces.
    let wire = semantic.replace(/\x1b\[(\d+)C/g, (_, n) => ' '.repeat(Number(n)));
    if (!unwrapped) {
        const rows = [];
        while (wire.length >= 80) {
            let i = wire.lastIndexOf(' ', 79);
            if (i < 0) i = wire.indexOf(' ');
            if (i < 0) break;
            rows.push(wire.slice(0, i));
            wire = wire.slice(i + 1);
        }
        wire = [...rows, wire].join('\n');
    }
    wire = nativeText.enc(wire);
    return String(wire) === text ? wire : Object.assign(new String(wire), { bytes: text });
}
const decodeLine = line => ({ ...line, text: nativeText.dec(line.text) });
const messageEntry = (text, move, semantic) => ({ text: recallText(text, semantic), move: nullableInt64.enc(move) });

// A suppressed line may still be waiting to enter history. Put it last
// before separating the standing message from the bounded ring.
export function exportMessageHistory(ctx) {
    Display.topline_started();
    const filed = game._msg_history.map((text, i) =>
        messageEntry(text, game._msg_moves[i], game._msg_semantics?.[i] ?? text));
    const hidden = game._topl_unfiled;
    if (hidden) filed.push(messageEntry(hidden, game._messageStarts?.find(Display.matches_start(hidden))?.move));
    const pendingMessage = !hidden && game._toplEmptyAfterSuppress ? null : filed.pop() ?? null;
    const capacity = game.iflags.msg_history | 0, messages = capacity ? filed.slice(-capacity) : [];
    // topl.c:186 remember_topl() under a level change's checkpoint copies the standing line into the ring's
    // next slot without advancing (_ckptToplSlot): until the next ring write, that copy is the oldest
    const checkpointCopied = capacity > 0 && !!pendingMessage && !!game._ckptToplSlot && game._ckptToplHistoryLength === game._msg_history.length;
    const ringFull = messages.length === capacity;
    if (checkpointCopied) {
        // The port still retains the displaced line in its append-only array.
        // A full wire ring cannot distinguish that copy from an ordinary entry.
        if (messages.length >= capacity - 1) ctx.checkpointDisplaced = ringFull ? decodeLine(messages[0]) : null;
        messages.splice(0, ringFull ? 1 : 0, messageEntry(game._ckptToplSlot, game._ckptToplMove));
    }
    const recalling = game._prevmsg_next != null && game._prevmsg_history_length === game._msg_history.length;
    const offset = !recalling || game._prevmsg_next === -1 ? 0
    : game.iflags.prevmsg_window === 'c' ? game._prevmsg_combo | 0
    : filed.length - game._prevmsg_next;
    return {
        messages, pendingMessage,
        messageRecallOffset: Math.max(0, Math.min(messages.length, offset)),
        oldestAtNextWrite: checkpointCopied || ringFull,
        ...encode(HISTORY, game, ctx),
    };
}

export function restoreMessageHistory(history, messageWindow, checkpointDisplaced) {
    game._msg_semantics = {};
    game._messageStarts = []; // bootstrap messages have no part in the restored tty stream.
    const savedMessages = history.messages.map(decodeLine);
    const pendingMessage = history.pendingMessage && decodeLine(history.pendingMessage);
    // Trim before tty hard wrapping so padding cannot push the next row down.
    const shown = messageWindow?.currentMessages?.join('\n').replace(/ +(?=\n|$)/g, '') ?? '';
    // Partial rings identify the checkpoint copy directly. Own saves also
    // retain the displaced native line (or null for the last empty slot).
    const checkpointCopied = history.oldestAtNextWrite
        && (savedMessages.length < game.iflags.msg_history || checkpointDisplaced !== undefined);
    // As after ^P, the window is paint only. Restore the logical buffer
    // from HistoryState even when the same text happens to be visible.
    const lines = savedMessages.slice(checkpointCopied ? 1 : 0);
    if (checkpointDisplaced) lines.unshift(checkpointDisplaced);
    if (pendingMessage) lines.push(pendingMessage);
    // Hard wrapping is keyed by text. Flattening a newline onto a verbatim
    // long line would give both entries the same recall and export behavior.
    const longLines = new Set([...checkpointCopied ? [savedMessages[0]] : [], ...lines].map(l => l.text).filter(t => t.length >= 80));
    const unwrap = s => {
        const flat = s.replace(/\n/g, ' ');
        return !longLines.has(flat) && String(recallText(flat, flat, false)) === String(nativeText.enc(s)) ? flat : s;
    };
    Object.assign(game, {
        _ckptToplSlot: checkpointCopied ? unwrap(savedMessages[0].text) : null,
        _ckptToplMove: checkpointCopied ? nullableInt64.dec(savedMessages[0].move) : null,
        _msg_history: lines.map(l => l === checkpointDisplaced ? l.text : unwrap(l.text)),
        _getlin_hist: new Set([...longLines].filter(t => unwrap(t) === t)),
        _ckptToplHistoryLength: lines.length,
        _msg_moves: lines.map(l => nullableInt64.dec(l.move)),
        _topl_move: nullableInt64.dec(pendingMessage?.move ?? null),
        _toplEmptyAfterSuppress: !pendingMessage, _pending_message: shown,
        _topl_suppress_once: !!shown && !pendingMessage,
        _topl_history_recall: shown && pendingMessage ? shown : null,
        _msg_ring_imported: savedMessages.length >= Math.max(game.iflags.msg_history | 0, 20),
    });
    decode(HISTORY, game, history, {});
}
