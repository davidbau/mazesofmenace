// Portable message recall (^P), independent of the Undo timeline. The
// history ring, standing message and visible top line can all differ.
// Export separates them so import can tell what the next key will file.
// The deferred callback in livesnap.js restores the recall cursor after
// that first input wait, when the final history length is known.
import { game } from './gstate.js';
import {
    encode, decode, mapped, int64, nativeText, orNull, listOf, schemaChoice, bool, bitNames,
} from './livesnap_codecs.js';
import { topline_started } from './display.js';
import { cannibal_check_move } from './eat.js';
import { mtoss_annoy_move } from './mthrowu.js';
import { cleave_clockwise } from './uhitm.js';
import { wish_history_list } from './zap.js';
import { lua_version_known, get_lua_version } from './nhlua.js';
import { msgmv, set_msgmv } from './mon.js';

const nullableInt64 = orNull(int64, null);

/** A C function-static the port keeps in a module, through that module's accessor. */
const moduleStaticAccessor = (accessor, codec) => ({ enc: (g, ctx) => codec.enc(accessor(), ctx), dec: (w, ctx) => { accessor(codec.dec(w, ctx)); } });
/** The facts of 12.2 beside the message ring: one-time notices given, message cooldowns, and what the last message was about. */
const HISTORY = mapped('historyState', {
    lastMessageKind: 'iflags.last_msg', lastHidingMonster: 'l.last_hider', whatDoesIntroShown: '_whatdoes_once',
    versionInformationInitialized: { enc: lua_version_known, dec: w => { if (w) get_lua_version(); } },
    simpleOptionsHelpEnabled: 'simple_options_help', warningArtifactVisibleMonsterCount: 'warn_obj_cnt',
    autoSelectHintWithoutConfirmationCount: 'ga.A_first_hint', autoSelectHintWithConfirmationCount: 'ga.A_second_hint',
    returningWeaponMessageCooldownMove: moduleStaticAccessor(mtoss_annoy_move, int64),
    elementalSiegeMessageCooldownMove: { enc: () => int64.enc(msgmv), dec: w => set_msgmv(Number(w)) },
    nextCleaverSweepDirection: moduleStaticAccessor(cleave_clockwise, schemaChoice('historyState', 'nextCleaverSweepDirection', [true, false])),
    pendingDelayedShapeChange: 'mvl_change',
    lastCannibalismCheckMove: moduleStaticAccessor(cannibal_check_move, int64),
    lastMentionedDecor: 'iflags.prev_decor', wishHistory: moduleStaticAccessor(wish_history_list, listOf(nativeText)),
}, bool);
const GAME_LOG_ENTRY = mapped('gameLogEntry', {
    move: 'turn', text: ['text', nativeText], attributes: ['flags', bitNames('gameLogAttribute')],
});

/** 12.2: the ^P ring, gt.toplines (not yet in the ring) and the game log. */
function normalizeMessageHistoryText(text, semantic = text, unwrapped = game._getlin_hist?.has(text)) {
    // update_topl replaces wrapping spaces with newlines in the semantic buffer.
    // getlin/putmsghistory bypass that loop. Terminal cursor skips are spaces.
    let wire = semantic.replace(/\x1b\[(\d+)C/g, (_, n) => ' '.repeat(Number(n)));
    if (!unwrapped) {
        const rows = [];
        while (wire.length >= 80) {
            let i = 79;
            while (i && wire[i] !== ' ') --i;
            if (!i) i = wire.indexOf(' ');
            if (i < 0) break;
            rows.push(wire.slice(0, i));
            wire = wire.slice(i + 1);
        }
        wire = [...rows, wire].join('\n');
    }
    wire = nativeText.enc(wire);
    return String(wire) === text ? wire : Object.assign(new String(wire), { bytes: text });
}
// A suppressed line may still be waiting to enter history. Put it last
// before separating the standing message from the bounded ring.
export function exportMessageHistory(ctx) {
    topline_started();
    const filed = (game._msg_history ?? []).map((text, i) => ({
        text: normalizeMessageHistoryText(text, game._msg_semantics?.[i] ?? text),
        move: nullableInt64.enc(game._msg_moves[i]),
    }));
    const hidden = game._topl_unfiled;
    if (hidden) filed.push({
        text: normalizeMessageHistoryText(hidden),
        move: nullableInt64.enc(game._messageStarts?.find(s =>
            hidden === s.text || hidden.startsWith(s.text + '  '))?.move),
    });
    const standing = !hidden && game._toplEmptyAfterSuppress ? null : filed.pop() ?? null;
    const capacity = game.iflags.msg_history | 0, messages = capacity ? filed.slice(-capacity) : [];
    // topl.c:186 remember_topl() under a level change's checkpoint copies the standing line into the ring's
    // next slot without advancing (_ckptToplSlot): until the next ring write, that copy is the oldest
    const copied = capacity > 0 && !!standing && !!game._ckptToplSlot && game._ckptToplHistoryLength === game._msg_history.length;
    if (copied) messages.splice(0, messages.length === capacity ? 1 : 0, {
        text: normalizeMessageHistoryText(game._ckptToplSlot),
        move: nullableInt64.enc(game._ckptToplMove),
    });
    const recalling = game._prevmsg_next != null && game._prevmsg_history_length === game._msg_history.length;
    const offset = !recalling || game._prevmsg_next === -1 ? 0
        : game.iflags.prevmsg_window === 'c' ? game._prevmsg_combo | 0
        : filed.length - game._prevmsg_next;
    return {
        messageRecallOffset: Math.max(0, Math.min(messages.length, offset)),
        messages, pendingMessage: standing, oldestAtNextWrite: copied || messages.length === capacity,
        repeatSuppressionMessage: nativeText.enc(game._prevmsg),
        gameLog: (game.gamelog ?? []).map(e => encode(GAME_LOG_ENTRY, e, ctx)),
        ...encode(HISTORY, game, ctx),
    };
}

export function restoreMessageHistory(history, messageWindow) {
    game._msg_semantics = {};
    game._messageStarts = []; // bootstrap messages have no part in the restored tty stream.
    const msgs = history.messages.map(l => ({ ...l, text: nativeText.dec(l.text) }));
    const standing = history.pendingMessage && { ...history.pendingMessage, text: nativeText.dec(history.pendingMessage.text) };
    const shown = messageWindow?.currentMessages?.join('\n') ?? '';
    // Input will file a displayed standing line, including a prompt whose
    // answer is already in the saved text. A recalled line may cover the
    // real standing message, in which case we must file that message now.
    const answered = !!standing && !!shown && standing.text !== shown && standing.text.startsWith(shown);
    const filedAtNextKey = standing?.text === shown || answered;
    // a ring that is not full yet has an oldest-at-next-write entry only as a checkpoint's copy of the standing line
    const copied = history.oldestAtNextWrite && msgs.length < game.iflags.msg_history;
    const lines = [...msgs.slice(copied ? 1 : 0), ...standing && !filedAtNextKey ? [standing] : []];
    // Use an unwrapped buffer only when exporting it reproduces the exact saved text.
    const unwrap = s => {
        const flat = s.replace(/\n/g, ' ');
        return String(normalizeMessageHistoryText(flat, flat, false)) === String(nativeText.enc(s)) ? flat : s;
    };
    Object.assign(game, {
        _ckptToplSlot: copied ? unwrap(msgs[0].text) : null,
        _ckptToplMove: copied ? nullableInt64.dec(msgs[0].move) : null,
        _msg_history: lines.map(l => unwrap(l.text)),
        _getlin_hist: new Set([...copied ? [msgs[0]] : [], ...lines].map(l => l.text).filter(t => t.length >= 80 && unwrap(t) === t)),
        _ckptToplHistoryLength: lines.length + Number(filedAtNextKey),
        _msg_moves: lines.map(l => nullableInt64.dec(l.move)),
        _topl_move: nullableInt64.dec(standing?.move ?? null),
        _toplEmptyAfterSuppress: !standing, _pending_message: shown,
        _topl_answered: answered ? standing.text : null,
        _topl_suppress_once: !!shown && !standing,
        _topl_history_recall: shown && standing && !filedAtNextKey ? shown : null,
        _msg_ring_imported: msgs.length >= Math.max(game.iflags.msg_history | 0, 20),
        _prevmsg: nativeText.dec(history.repeatSuppressionMessage),
        gamelog: history.gameLog.map(e => decode(GAME_LOG_ENTRY, {}, e, {})),
    });
    decode(HISTORY, game, history, {});
}
