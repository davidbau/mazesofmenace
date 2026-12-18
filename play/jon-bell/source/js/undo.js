// One point per settled command boundary, including the starting position.
// UndoHistory pairs the parser checkpoint (frame) with the observed screen,
// turn and key settings. Only a new move advances history and drops redo points.
// The limit counts moves, so we retain up to limit + 1 points.
//
// For A -> B -> C, undo from C leaves the cursor at B with C waiting.
//   #redo selects C, including its saved conduct, without playing it again.
//   Cancelling # at B selects B again, erasing the prompt and keeping C.
//   A redraw or an unknown command such as #redo 0 commits a replacement
//   for C, even if the turn stays the same. Its first key marked the branch.
// Cancelling at the tip instead updates that point's frame and screen.
//
// A signed seek (including zero) or a cancelled # prompt stops deferred
// actions in allmain.js until the adapter can settle the command. An
// unknown extended command leaves no request and commits like any move.
import { game } from './gstate.js';

const CTRL_Y = 0x19, CTRL_Z = 0x1a;
const DEFAULT_HISTORY_LIMIT = 100, MAX_HISTORY_LIMIT = 250;
// OPTIONS=!undo turns off ^Z, bare #undo/#redo and their counts. History is still recorded.
const undoEnabled = () => game.iflags.undo !== false;
const CANCEL = Symbol('cancel'), CANCEL_REPEAT = Symbol('cancel repeat');
let request = null;
// Only the argument after the verb counts. Leave an invalid or disabled
// counted form intact for cmd.js to report as an unknown command.
let argument = 1;
export function parseSeekCount(line) {
    argument = 1;
    const match = /^(undo|redo) (\d+)$/i.exec(line);
    if (!match || !undoEnabled() || Number(match[2]) === 0) return line;
    argument = Number(match[2]);
    return match[1];
}
export function requestSeek(func) {
    const moves = undoEnabled() ? argument : 0;
    request = func === 'doundo' ? -moves : moves;
    argument = 1;
}
// After e.g. 2#wait, Esc cancels just the repeated prompt. Suppress
// callbacks for that prompt but commit the move that already spent a turn.
export function cancelExtcmd() {
    request = game._cmdRepeatNoKey ? CANCEL_REPEAT : CANCEL;
}
export const historyRequested = () => request !== null;
export const clearHistoryRequest = () => { request = null; };

export class UndoHistory {
    points = [];
    cursor = -1;
    prefix = null; // null inside a command, '' at its boundary, digits or keypad n while counting
    keySent = false; // whether the current command has received a key
    live = true; // false until the adapter reinstalls the selected frame
    frame = null;
    constructor(limit) {
        limit ??= DEFAULT_HISTORY_LIMIT;
        if (!Number.isInteger(limit)) throw new RangeError('historyLimit must be an integer');
        this.maxPoints = 1 + Math.max(1, Math.min(MAX_HISTORY_LIMIT, limit));
    }
    get atCommandBoundary() { return this.prefix === ''; }
    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }
    get requestedSeek() {
        // With redo waiting, undo the prompt itself. Otherwise cancellation
        // replaces the current point, including a newly imported start.
        if (request === CANCEL) return this.hasTail ? 0 : null;
        return request === CANCEL_REPEAT ? null : request;
    }

    // Match the raw prefix starting at the boundary. Once a non-count
    // key (including Backspace) reaches the game, later keys
    // belong to that reader until it returns to a command boundary.
    rawUndoMoves(code) {
        const count = this.prefix;
        this.prefix = null;
        if (count === null) return;
        const { undoKey, numberPad } = this.point;
        if (code === undoKey) {
            const digits = numberPad ? count.slice(1) : count;
            if (!digits) return 1; // bare undo or keypad n
            return Number(digits) || undefined; // zeros pass the key through
        }
        const key = String.fromCharCode(code);
        if (numberPad && !count) {
            if (key === 'n') this.prefix = key;
        } else if (/\d/.test(key)) this.prefix = count + key;
    }

    // The first key of a move made with redo points waiting branches history,
    // so it counts the undo conduct before the game reads it. Tentative until
    // the next boundary: a seek restores the saved conduct with the hero.
    beforeGameKey() {
        const branchesHistory = !this.keySent && this.hasTail;
        if (branchesHistory) game.u.uconduct.reserved1++;
        this.keySent = true;
    }

    // Once readKey parks, pair that checkpoint with the visible screen.
    // A menu, count digit or More wait is still inside the same command.
    settle(observation, storage) {
        if (observation.phase !== 'command') return observation;
        const moves = this.requestedSeek, cancelled = request === CANCEL;
        clearHistoryRequest();
        if (moves !== null) return this.seek(moves);

        // A cancellation at the tip replaces the point in place. Every other
        // command commits a move, even a free redraw or an unknown command.
        // Disabled Undo still records moves.
        if (!cancelled) this.commitMove(storage);

        // The reached point owns its bindings. Undoing an options change
        // can disable seeking again. With number_pad -1, ^Y undoes and
        // ^Z passes to the game. Menus always read their own keys.
        const { screen, turn } = observation;
        this.points[this.cursor] = {
            screen, turn, frame: this.frame,
            undoKey: !undoEnabled() ? null : game.Cmd.swap_yz ? CTRL_Y : CTRL_Z,
            numberPad: game.Cmd.num_pad,
        };
        this.prefix = '';
        this.keySent = false;
        return observation;
    }

    // A new move drops the redo tail, with the storage writes it made, and
    // beyond the history limit the oldest point.
    commitMove(storage) {
        this.cursor++;
        this.points.length = this.cursor;
        storage?.discardRedo();
        if (this.cursor === this.maxPoints) {
            this.points.shift();
            this.cursor--;
        }
    }

    // Undo (moves < 0) or redo (moves > 0) as far as history allows.
    seek(moves) {
        const last = this.points.length - 1;
        const next = Math.min(Math.max(this.cursor + moves, 0), last);
        // Even a clamped seek must discard count digits, the # prompt and
        // any tentative undo conduct already applied on the first key.
        if (this.keySent || next !== this.cursor) this.live = false;
        this.prefix = '';
        this.keySent = false;
        this.cursor = next;
        const { turn, screen } = this.point;
        return { phase: 'command', turn, screen, rng: [], animationFrames: [] };
    }
}
