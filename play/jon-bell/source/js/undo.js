// Undo and redo history (phase2/UNDO.md). One point per settled command
// boundary (phase 'command'), including the starting position: the first
// prompt of a new game, or the restored boundary after importLivesnap.
// UndoHistory pairs the parser checkpoint (frame) with the observed screen,
// turn and key settings. Only a new move advances history and drops redo
// points. The limit counts moves, so we retain up to limit + 1 points.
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

// config.historyLimit is host-chosen and never saved with a Livesnap.
const MIN_HISTORY_LIMIT = 1, DEFAULT_HISTORY_LIMIT = 100, MAX_HISTORY_LIMIT = 250;

// OPTIONS=!undo disables ^Z, bare #undo/#redo and their counts. History is
// still recorded, so re-enabling later resumes seeking from that point.
const undoCommandsEnabled = () => game.iflags.undo !== false;

// ^Z undoes by default. OPTIONS=number_pad:-1 swaps the y and z keys, so the
// bindings also swap: ^Y undoes and ^Z passes through as rush.
const CTRL_Y_KEY = 0x19, CTRL_Z_KEY = 0x1a;
const PASS_THROUGH_TO_GAME = undefined;
const BARE_UNDO_IS_ONE_MOVE = 1;
const PLAIN_COUNT = /^\d+$/, NUMBER_PAD_COUNT = /^n\d*$/;
function currentUndoKey() {
    if (!undoCommandsEnabled()) return null;
    const number_padMinusOneSwapsYZ = Boolean(game.Cmd.swap_yz);
    return number_padMinusOneSwapsYZ ? CTRL_Y_KEY : CTRL_Z_KEY;
}

// What the command just finished asks of history: a signed number of moves
// (negative undoes, positive redoes, zero returns to the boundary), or a
// cancelled extended-command prompt, which is not a move.
const CANCEL_EXTCMD_PROMPT = Symbol('cancel-extcmd');
const CANCEL_EXTCMD_PROMPT_DURING_REPEAT = Symbol('cancel-extcmd-repeat');
let seekRequest = null;

// '#undo N' / '#redo N' with N >= 1 and Undo enabled: pull the count out of
// the line, leaving the bare name for dispatch. Invalid or disabled counts
// stay intact for cmd.js to report as an unknown extended command.
let seekCount = 1;
export function commandWithoutSeekCount(line) {
    seekCount = 1;
    const match = /^(undo|redo) (\d+)$/i.exec(line);
    if (!match || !undoCommandsEnabled()) return line;
    const positiveMoveCount = Number(match[2]);
    if (positiveMoveCount === 0) return line;
    seekCount = positiveMoveCount;
    return match[1];
}

// Request a signed seek: negative for '#undo', positive for '#redo'.
// With Undo disabled, bare #undo and #redo seek zero moves: not a move,
// and the screen returns to how it was before '#'.
export function requestSeek(func) {
    const moves = undoCommandsEnabled() ? seekCount : 0;
    seekRequest = func === 'doundo' ? -moves : moves;
    seekCount = 1;
}

// Esc on a '#' prompt. The repeat variant (e.g. 2#wait, Esc cancels just
// the repeated prompt) suppresses later prompts but commits the move that
// already spent a turn.
export function cancelExtcmd() {
    seekRequest = game._cmdRepeatNoKey ? CANCEL_EXTCMD_PROMPT_DURING_REPEAT : CANCEL_EXTCMD_PROMPT;
}

export const historyRequested = () => seekRequest !== null;
export const clearHistoryRequest = () => { seekRequest = null; };

export const PHASE_COMMAND = 'command';
const undoRedoObservation = (turn, screen) =>
    ({ phase: PHASE_COMMAND, turn, screen, rng: [], animationFrames: [] });

// countBuf: the count digits typed since the last command boundary.
//   null  -> past the boundary; later keys belong to the command
//   ''    -> at the boundary; next key may start a count or be the undo key
//   '87' / 'n' / 'n3' -> count digits ('n' prefix under number_pad)
const MID_COMMAND_KEYS_GO_TO_GAME = null;
const AT_COMMAND_BOUNDARY = '';

export class UndoHistory {
    points = [];
    cursor = -1;
    countBuf = MID_COMMAND_KEYS_GO_TO_GAME;
    keySent = false;        // whether the current command has received a key
    live = true;            // false until the adapter reinstalls the selected frame
    frame = null;
    constructor(historyLimit) {
        historyLimit ??= DEFAULT_HISTORY_LIMIT;
        if (!Number.isInteger(historyLimit)) throw new RangeError('historyLimit must be an integer');
        const clampHistoryLimit = n => Math.max(MIN_HISTORY_LIMIT, Math.min(MAX_HISTORY_LIMIT, n));
        const START_POINT = 1;
        this.maxPoints = clampHistoryLimit(historyLimit) + START_POINT;
    }
    get atCommandBoundary() { return this.countBuf === AT_COMMAND_BOUNDARY; }
    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }

    // The signed seek the finished command asks for, or null for an
    // extcmd cancel that produced no request to honour here:
    //   CANCEL with a redo tail  -> rewind just the '#' prompt (seek 0)
    //   CANCEL without a tail    -> replace the current point in place
    //   CANCEL_REPEAT            -> keep the already-committed move
    get requestedSeek() {
        if (seekRequest === CANCEL_EXTCMD_PROMPT) {
            const hasRedoTail = this.hasTail;
            return hasRedoTail ? 0 : null;
        }
        if (seekRequest === CANCEL_EXTCMD_PROMPT_DURING_REPEAT) return null;
        return seekRequest;
    }

    // Read one raw key the adapter is about to deliver. While countBuf is
    // at or past the boundary the key may still be a count digit or the
    // undo key; once a non-count key reaches the game, countBuf stays
    // MID_COMMAND_KEYS_GO_TO_GAME until the next settled boundary. (So 'F' followed by
    // ^Z passes ^Z through to the game rather than triggering undo.)
    rawUndoMoves(code) {
        const countSoFar = this.countBuf;
        if (countSoFar === MID_COMMAND_KEYS_GO_TO_GAME) return PASS_THROUGH_TO_GAME;
        const { undoKey, numberPad } = this.point;
        const countWithKey = countSoFar + String.fromCharCode(code);
        const continuesCount = (numberPad ? NUMBER_PAD_COUNT : PLAIN_COUNT).test(countWithKey);
        this.countBuf = continuesCount ? countWithKey : MID_COMMAND_KEYS_GO_TO_GAME;
        if (code !== undoKey) return PASS_THROUGH_TO_GAME;

        const typedDigits = countSoFar.replace('n', '');
        if (!typedDigits) return BARE_UNDO_IS_ONE_MOVE;
        const count = Number(typedDigits);
        return count > 0 ? count : PASS_THROUGH_TO_GAME;
    }

    // The first key of a move made with redo points waiting branches
    // history, so it counts the undo conduct before the game reads it.
    // Tentative until the next boundary: a seek restores the saved
    // conduct with the hero.
    beforeGameKey() {
        const UNDO_CONDUCT_FIELD = 'reserved1';
        const branchesHistory = !this.keySent && this.hasTail;
        if (branchesHistory) game.u.uconduct[UNDO_CONDUCT_FIELD]++;
        this.keySent = true;
    }

    // Once readKey parks, pair that checkpoint with the visible screen.
    // A menu, count digit or More wait is still inside the same command,
    // and a game in phase 'terminal' can no longer undo or redo.
    settle(observation, storage) {
        if (observation.phase !== PHASE_COMMAND) return observation;
        const cancelAtHistoryTip = seekRequest === CANCEL_EXTCMD_PROMPT && !this.hasTail;
        const moves = this.requestedSeek;
        clearHistoryRequest();
        if (moves !== null) return this.seek(moves);

        // A cancellation at the tip replaces the point in place. Every
        // other command commits a move, even a free redraw or an unknown
        // command. Disabled Undo still records moves.
        if (!cancelAtHistoryTip) this.commitMove(storage);

        // The reached point owns its bindings. Undoing an options change
        // can disable seeking again. With number_pad -1, ^Y undoes and
        // ^Z passes to the game. Menus always read their own keys.
        const { screen, turn } = observation;
        this.points[this.cursor] = {
            screen, turn, frame: this.frame,
            undoKey: currentUndoKey(),
            numberPad: game.Cmd.num_pad,
        };
        this.countBuf = AT_COMMAND_BOUNDARY;
        this.keySent = false;
        return observation;
    }

    // A new move drops the redo tail, with the storage writes it made, and
    // beyond the history limit the oldest point.
    commitMove(storage) {
        this.discardRedoPoints(storage);
        this.cursor++;
        const overLimit = this.cursor === this.maxPoints;
        if (overLimit) {
            this.points.shift();
            this.cursor--;
        }
    }

    discardRedoPoints(storage) {
        this.points.length = this.cursor + 1;
        storage?.discardRedo();
    }

    // Undo (moves < 0) or redo (moves > 0) as far as history allows, silently.
    // The stored screen and turn come back as drawn; no gameplay runs, so
    // there are no PRNG calls and no animation frames.
    seek(moves) {
        const lastRetainedPoint = this.points.length - 1;
        const clampedCursor = Math.min(Math.max(this.cursor + moves, 0), lastRetainedPoint);
        // Even a clamped seek must discard count digits, the # prompt and
        // any tentative undo conduct already applied on the first key.
        if (this.keySent || clampedCursor !== this.cursor) this.live = false;
        this.countBuf = AT_COMMAND_BOUNDARY;
        this.keySent = false;
        this.cursor = clampedCursor;
        const { turn, screen } = this.point;
        return undoRedoObservation(turn, screen);
    }
}
