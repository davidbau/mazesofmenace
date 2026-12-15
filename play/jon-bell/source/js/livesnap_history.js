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
const moduleStatic = (accessor, codec) => ({ enc: (g, ctx) => codec.enc(accessor(), ctx), dec: (w, ctx) => { accessor(codec.dec(w, ctx)); } });
const gameLog = C.listOf(C.record(C.mapped('gameLogEntry', {
    move: 'turn', text: 'text', attributes: ['flags', C.bitNames('gameLogAttribute')],
})));

/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
const HISTORY = C.mapped('historyState', {
    repeatSuppressionMessage: '_prevmsg', gameLog: ['gamelog', gameLog],
    lastMessageKind: 'iflags.last_msg', lastHidingMonster: 'l.last_hider', whatDoesIntroShown: '_whatdoes_once',
    versionInformationInitialized: { enc: Lua.lua_version_known, dec: w => { if (w) Lua.get_lua_version(); } },
    simpleOptionsHelpEnabled: 'simple_options_help', warningArtifactVisibleMonsterCount: 'warn_obj_cnt',
    autoSelectHintWithoutConfirmationCount: 'ga.A_first_hint', autoSelectHintWithConfirmationCount: 'ga.A_second_hint',
    returningWeaponMessageCooldownMove: moduleStatic(mtoss_annoy_move, C.int64),
    elementalSiegeMessageCooldownMove: { enc: () => C.int64.enc(msgmv), dec: w => set_msgmv(Number(w)) },
    nextCleaverSweepDirection: moduleStatic(cleave_clockwise, C.schemaChoice('historyState', 'nextCleaverSweepDirection', [true, false])),
    pendingDelayedShapeChange: 'mvl_change',
    lastCannibalismCheckMove: moduleStatic(cannibal_check_move, C.int64),
    lastMentionedDecor: 'iflags.prev_decor', wishHistory: moduleStatic(wish_history_list, C.listOf(C.nativeText)),
}, C.bool);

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
    wire = C.nativeText.enc(wire);
    return String(wire) === text ? wire : Object.assign(new String(wire), { bytes: text });
}
const decodeLine = line => ({ ...line, text: C.nativeText.dec(line.text) });
const recallLine = (text, move, semantic) => ({ text: recallText(text, semantic), move: nullableInt64.enc(move) });

// A suppressed line may still be waiting to enter history. Put it last
// before separating the standing message from the bounded ring.
export function exportMessageHistory(ctx) {
    Display.topline_started();
    const filed = game._msg_history.map((text, i) =>
        recallLine(text, game._msg_moves[i], game._msg_semantics?.[i] ?? text));
    const hidden = game._topl_unfiled;
    if (hidden) filed.push(recallLine(hidden, game._messageStarts?.find(Display.matches_start(hidden))?.move));
    const standing = !hidden && game._toplEmptyAfterSuppress ? null : filed.pop() ?? null;
    const capacity = game.iflags.msg_history | 0, messages = capacity ? filed.slice(-capacity) : [];
    // topl.c:186 remember_topl() under a level change's checkpoint copies the standing line into the ring's
    // next slot without advancing (_ckptToplSlot): until the next ring write, that copy is the oldest
    const copied = capacity > 0 && !!standing && !!game._ckptToplSlot && game._ckptToplHistoryLength === game._msg_history.length;
    const full = messages.length === capacity;
    if (copied) {
        // The port still retains the displaced line in its append-only array.
        // A full wire ring cannot distinguish that copy from an ordinary entry.
        if (messages.length >= capacity - 1) ctx.checkpointDisplaced = full ? decodeLine(messages[0]) : null;
        messages.splice(0, full ? 1 : 0, recallLine(game._ckptToplSlot, game._ckptToplMove));
    }
    const recalling = game._prevmsg_next != null && game._prevmsg_history_length === game._msg_history.length;
    const offset = !recalling || game._prevmsg_next === -1 ? 0
        : game.iflags.prevmsg_window === 'c' ? game._prevmsg_combo | 0
        : filed.length - game._prevmsg_next;
    return {
        messageRecallOffset: Math.max(0, Math.min(messages.length, offset)),
        messages, pendingMessage: standing, oldestAtNextWrite: copied || full,
        ...C.encode(HISTORY, game, ctx),
    };
}

export function restoreMessageHistory(history, messageWindow, checkpointDisplaced) {
    game._msg_semantics = {};
    game._messageStarts = []; // bootstrap messages have no part in the restored tty stream.
    const msgs = history.messages.map(decodeLine);
    const standing = history.pendingMessage && decodeLine(history.pendingMessage);
    // Trim before tty hard wrapping so padding cannot push the next row down.
    const shown = messageWindow?.currentMessages?.join('\n').replace(/ +(?=\n|$)/g, '') ?? '';
    // Partial rings identify the checkpoint copy directly. Own saves also
    // retain the displaced native line (or null for the last empty slot).
    const copied = history.oldestAtNextWrite
        && (msgs.length < game.iflags.msg_history || checkpointDisplaced !== undefined);
    // As after ^P, the window is paint only. Restore the logical buffer
    // from HistoryState even when the same text happens to be visible.
    const lines = msgs.slice(copied ? 1 : 0);
    if (checkpointDisplaced) lines.unshift(checkpointDisplaced);
    if (standing) lines.push(standing);
    // Hard wrapping is keyed by text. Flattening a newline onto a verbatim
    // long line would give both entries the same recall and export behavior.
    const longLines = new Set([...copied ? [msgs[0]] : [], ...lines].map(l => l.text).filter(t => t.length >= 80));
    const unwrap = s => {
        const flat = s.replace(/\n/g, ' ');
        return !longLines.has(flat) && String(recallText(flat, flat, false)) === String(C.nativeText.enc(s)) ? flat : s;
    };
    Object.assign(game, {
        _ckptToplSlot: copied ? unwrap(msgs[0].text) : null,
        _ckptToplMove: copied ? nullableInt64.dec(msgs[0].move) : null,
        _msg_history: lines.map(l => l === checkpointDisplaced ? l.text : unwrap(l.text)),
        _getlin_hist: new Set([...longLines].filter(t => unwrap(t) === t)),
        _ckptToplHistoryLength: lines.length,
        _msg_moves: lines.map(l => nullableInt64.dec(l.move)),
        _topl_move: nullableInt64.dec(standing?.move ?? null),
        _toplEmptyAfterSuppress: !standing, _pending_message: shown,
        _topl_suppress_once: !!shown && !standing,
        _topl_history_recall: shown && standing ? shown : null,
        _msg_ring_imported: msgs.length >= Math.max(game.iflags.msg_history | 0, 20),
    });
    C.decode(HISTORY, game, history, {});
}
