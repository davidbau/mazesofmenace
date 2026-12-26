import { game } from './gstate.js';
import { _msg_history_arr, _topl_more_pages, _topl_joins_snapshot, force_more } from './display.js';

export const matches_start = (line) => (start) => line === start.text || line.startsWith(start.text + '  ');

export function message_started(text, move = game.moves, semanticText) {
    (game._messageStarts ??= []).push({ text: String(text), move, ...semanticText != null && { semanticText } });
}

export function pline_started(text) {
    message_started(text);
    game._prevmsg = String(text);
    game.iflags.last_msg = 0;
}

export async function pline_more(text, ...args) {
    pline_started(text);
    return force_more(text, ...args);
}

export function checkpoint_topline() {
    topline_started();
    const history = _msg_history_arr(), lastFiled = history.at(-1);
    const buffer = game._pending_message || game._resultMessage
        || (game._toplEmptyAfterSuppress ? '' : lastFiled) || '';
    const pages = buffer === lastFiled || game._getlin_hist?.has(buffer)
        ? [buffer] : _topl_more_pages(buffer, _topl_joins_snapshot(buffer));
    if (pages.length > 1 && !pages.at(-1)) pages.pop();
    const shownPage = pages.at(-1);
    game._ckptToplSlot = (game.flags.ins_chkpt ?? true) ? shownPage || null : null;
    game._ckptToplHistoryLength = history.length
        + (shownPage ? pages.length - 1 - pages.lastIndexOf(lastFiled) : 0);
    const start = (game._messageStarts ?? []).find(matches_start(shownPage));
    game._ckptToplMove = start ? start.move
        : lastFiled === shownPage ? game._msg_moves.at(-1) : game._topl_move;
}

export function topline_started(move = game._topl_move) {
    const moves = (game._msg_moves ??= []), history = _msg_history_arr();
    const starts = game._messageStarts ?? [];
    while (moves.length < history.length) {
        const line = history[moves.length], first = starts.findIndex(matches_start(line));
        if (first < 0) {
            moves.push(game._topl_move ?? null);
            continue;
        }
        moves.push(starts[first].move);
        let retired = first, searchFrom = 0, semanticLine = line;
        for (; retired < starts.length; retired++) {
            const start = starts[retired], foundAt = line.indexOf(start.text, searchFrom);
            if (foundAt < 0) break;
            if (start.semanticText != null) semanticLine = semanticLine.replace(start.text, start.semanticText);
            searchFrom = foundAt + start.text.length;
        }
        if (semanticLine !== line) (game._msg_semantics ??= {})[moves.length - 1] = semanticLine;
        starts.splice(0, retired);
    }
    game._topl_move = move;
}
