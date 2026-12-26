// Portable message recall (^P), independent of the Undo timeline. The
// history ring, standing message and visible top line can all differ.
// Export separates them so import can tell what the next key will file.
// The deferred callback in livesnap.js restores the recall cursor after
// that first input wait, when the final history length is known.
import { game } from './gstate.js';
import * as C from './livesnap_codecs.js';
import * as Display from './display.js';
import { cannibal_check_move } from './eat.js';
import { mtoss_annoy_move } from './mthrowu.js';
import { cleave_clockwise } from './uhitm.js';
import { wish_history_list } from './zap.js';
import * as Lua from './nhlua.js';
import { msgmv, set_msgmv } from './mon.js';

const nullableInt64 = C.orNull(C.int64, null);

/** A C function-static the port keeps in a module, through that module's accessor. */
const moduleVariable = (accessor, codec) => ({ enc: (state, ctx) => codec.enc(accessor(), ctx), dec: (wire, ctx) => { accessor(codec.dec(wire, ctx)); } });
const gameLog = C.listOf(C.record({
    move: ["turn", C.int64],
    text: C.nativeText,
    attributes: ["flags", C.bitNames('gameLogAttribute'), []],
}));

/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
const LAST_MESSAGE_KINDS = [
    "none", "one item here", "tower of flame", "caught in explosion",
    "enveloped in gas", "object glows", "object name only", "okay do not die",
    "back on ground", "growl", "hide under", "monster removes item",
    "not a specific message",
];
export const HISTORY = C.fields({
    repeatSuppressionMessage: ["_prevmsg", C.nativeText, ""],
    lastMessageKind: ["iflags.last_msg", C.choice(LAST_MESSAGE_KINDS), "none"],
    lastHidingMonster: ["l.last_hider", C.idOrNull("monster"), null],
    whatDoesIntroShown: ["_whatdoes_once", C.bool],
    versionInformationInitialized: ["", { enc: Lua.lua_version_known, dec: wire => { if (wire) Lua.get_lua_version(); } }, false],
    simpleOptionsHelpEnabled: ["simple_options_help", C.bool],
    warningArtifactVisibleMonsterCount: ["warn_obj_cnt", C.int, 0],
    autoSelectHintWithoutConfirmationCount: ["ga.A_first_hint", C.int, 0],
    autoSelectHintWithConfirmationCount: ["ga.A_second_hint", C.int, 0],
    returningWeaponMessageCooldownMove: ["", moduleVariable(mtoss_annoy_move, C.int64), "0"],
    elementalSiegeMessageCooldownMove: ["", { enc: () => C.int64.enc(msgmv), dec: wire => set_msgmv(Number(wire)) }, "0"],
    nextCleaverSweepDirection: ["", moduleVariable(cleave_clockwise, C.withDefault(C.choice(["clockwise","counterclockwise"], [true, false]), false)), "counterclockwise"],
    pendingDelayedShapeChange: ["mvl_change", C.choice(["none","polymorph","lycanthropy"]), "none"],
    lastCannibalismCheckMove: ["", moduleVariable(cannibal_check_move, C.int64), "0"],
    lastMentionedDecor: ["iflags.prev_decor", C.vocabulary.terrain, "stone"],
    gameLog: ["gamelog", gameLog, []],
    wishHistory: ["", moduleVariable(wish_history_list, C.listOf(C.nativeText)), []],
});

/** 12.2: the ^P ring, gt.toplines (not yet in the ring) and the game log. */
const FARLOOK_GLYPH_TAG = /^[\x0e\x0f]([\s\S])\x0f/;
const ENCODED_FARLOOK_GLYPH = /^([\x80-\xff]) {8}/;

function decodeRecallText(wire) {
    if (wire?.bytes != null) return wire.bytes;
    const farlookGlyph = ENCODED_FARLOOK_GLYPH.exec(wire ?? '');
    const isUtf8Symset = game.gs?.symset?.[game.gc?.currentgraphics ?? 0]?.handling === 5;
    if (!farlookGlyph || isUtf8Symset) return C.nativeText.dec(wire);
    const tag = Display.dec_mode() ? '\x0e' : '\x0f';
    const ch = String.fromCharCode(farlookGlyph[1].charCodeAt(0) & 0x7f);
    return `${tag}${ch}\x0f\x1b[8C${C.nativeText.dec(wire.slice(9))}`;
}
const decodeLine = line => ({ ...line, text: decodeRecallText(line.text) });
const messageEntry = (text, move, semantic) => ({ text: wrapRecallText(text, semantic), move: nullableInt64.enc(move) });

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
        ...C.encode(HISTORY, game, ctx),
    };
}

const RECALL_WRAP_COLS = 80;
function wrapRecallText(text, semantic = text, unwrapped = game._getlin_hist?.has(text)) {
    let wire = semantic.replace(/\x1b\[(\d+)C/g, (_, n) => ' '.repeat(Number(n)));
    const farlookGlyph = FARLOOK_GLYPH_TAG.exec(wire);
    if (farlookGlyph) wire = String.fromCharCode(0x80 | farlookGlyph[1].charCodeAt(0)) + wire.slice(farlookGlyph[0].length);
    if (!unwrapped) {
        const rows = [];
        while (wire.length >= RECALL_WRAP_COLS) {
            let i = wire.lastIndexOf(' ', RECALL_WRAP_COLS - 1);
            if (i < 0) i = wire.indexOf(' ');
            if (i < 0) break;
            rows.push(wire.slice(0, i));
            wire = wire.slice(i + 1);
        }
        wire = [...rows, wire].join('\n');
    }
    wire = farlookGlyph ? wire[0] + String(C.nativeText.enc(wire.slice(1))) : C.nativeText.enc(wire);
    return String(wire) === text ? wire : Object.assign(new String(wire), { bytes: text });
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
    const longLines = new Set([...checkpointCopied ? [savedMessages[0]] : [], ...lines].map(l => l.text).filter(t => Display._topl_visualLen(t) >= 80));
    const unwrap = s => {
        const flat = s.replace(/\n/g, ' ');
        return !longLines.has(flat) && String(wrapRecallText(flat, flat, false)) === String(wrapRecallText(s, s, true)) ? flat : s;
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
    C.decode(HISTORY, game, history, {});
}
