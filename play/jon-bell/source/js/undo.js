import { game } from './gstate.js';
import { captureState, applyState } from './runtime.js';

const MIN_HISTORY_LIMIT = 1, DEFAULT_HISTORY_LIMIT = 100, MAX_HISTORY_LIMIT = 250, INITIAL_BOUNDARY_POINT = 1;
const seekCommandsEnabled = () => game.iflags.undo !== false;

const CTRL_Y_KEY = 0x19, CTRL_Z_KEY = 0x1a;
const PASS_THROUGH_TO_GAME = undefined, BARE_UNDO_IS_ONE_MOVE = 1;
const PLAIN_COUNT = /^\d+$/, NUMBER_PAD_COUNT = /^n\d*$/;

function undoKeyForCurrentLayout() {
    const number_padMinusOneSwapsYZ = Boolean(game.Cmd.swap_yz);
    return number_padMinusOneSwapsYZ ? CTRL_Y_KEY : CTRL_Z_KEY;
}

const CANCEL_EXTCMD = Symbol('cancel-extcmd'), CANCEL_EXTCMD_REPEAT = Symbol('cancel-extcmd-repeat');
let seekRequest = null, seekCount = 1;

export function stripSeekCountOrLeaveUnknown(line) {
    seekCount = 1;
    const match = /^(undo|redo) (\d+)$/i.exec(line);
    const positiveMoveCount = match ? Number(match[2]) : 0;
    if (!seekCommandsEnabled() || positiveMoveCount <= 0) return line;
    seekCount = positiveMoveCount;
    return match[1];
}

export function requestSeek(func) {
    const moves = seekCommandsEnabled() ? seekCount : 0;
    seekRequest = func === 'doundo' ? -moves : moves;
    if (game._cmdRepeatNoKey && seekRequest >= 0)
        seekRequest = CANCEL_EXTCMD_REPEAT;
    seekCount = 1;
}

export function cancelExtcmd() {
    seekRequest = game._cmdRepeatNoKey ? CANCEL_EXTCMD_REPEAT : CANCEL_EXTCMD;
}

export const historyRequested = () => seekRequest !== null;
export const clearHistoryRequest = () => { seekRequest = null; };

export const PHASE_COMMAND = 'command';
const undoRedoObservation = (turn, screen) => ({ phase: PHASE_COMMAND, turn, screen, rng: [], animationFrames: [] });

const MID_COMMAND_KEYS_GO_TO_GAME = null, AT_COMMAND_BOUNDARY = '';

export class UndoHistory {
    points = [];
    cursor = -1;
    countBuf = MID_COMMAND_KEYS_GO_TO_GAME;
    keySent = false;
    live = true;
    frame = null;

    constructor(historyLimit) {
        historyLimit ??= DEFAULT_HISTORY_LIMIT;
        if (!Number.isInteger(historyLimit)) throw new RangeError('historyLimit must be an integer');
        const clampedMoveLimit = Math.max(MIN_HISTORY_LIMIT, Math.min(MAX_HISTORY_LIMIT, historyLimit));
        this.maxPoints = clampedMoveLimit + INITIAL_BOUNDARY_POINT;
    }

    get atCommandBoundary() { return this.countBuf === AT_COMMAND_BOUNDARY; }
    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }

    get requestedSeek() {
        if (seekRequest === CANCEL_EXTCMD) return this.hasTail ? 0 : null;
        if (seekRequest === CANCEL_EXTCMD_REPEAT) return null;
        return seekRequest;
    }

    rawUndoMoves(code) {
        const countPrefix = this.countBuf;
        if (countPrefix === MID_COMMAND_KEYS_GO_TO_GAME) return PASS_THROUGH_TO_GAME;
        const { undoKey, numberPad } = this.point;
        const nextPrefix = countPrefix + String.fromCharCode(code);
        const continuesCountPrefix = (numberPad ? NUMBER_PAD_COUNT : PLAIN_COUNT).test(nextPrefix);
        if (continuesCountPrefix) { this.countBuf = nextPrefix; return PASS_THROUGH_TO_GAME; }
        const nonCountKeyCancelsPrefixAndLeavesBoundary = MID_COMMAND_KEYS_GO_TO_GAME;
        this.countBuf = nonCountKeyCancelsPrefixAndLeavesBoundary;
        if (code !== undoKey || (countPrefix && !game._readingCount))
            return PASS_THROUGH_TO_GAME;
        const typedDigits = countPrefix.replace('n', '');
        if (!typedDigits) return BARE_UNDO_IS_ONE_MOVE;
        const positiveCount = Number(typedDigits);
        return positiveCount > 0 ? positiveCount : PASS_THROUGH_TO_GAME;
    }

    captureFullGameSnapshot(finishImportAtPrompt) {
        if (this.live) this.frame = { state: captureState(), finishImportAtPrompt };
    }

    restoreFullGameSnapshot() {
        const { state, finishImportAtPrompt } = this.point.frame;
        applyState(state);
        return finishImportAtPrompt;
    }

    beforeGameKey() {
        const firstKeyBranchingFromUndonePoint = !this.keySent && this.hasTail;
        if (firstKeyBranchingFromUndonePoint) game.u.uconduct.reserved1++;
        this.keySent = true;
    }

    settle(observation, storage) {
        if (observation.phase !== PHASE_COMMAND) return observation;
        const cancelledExtcmdAtTip = seekRequest === CANCEL_EXTCMD && !this.hasTail;
        const seekMoves = this.requestedSeek;
        clearHistoryRequest();
        if (seekMoves !== null) return this.seek(seekMoves);
        const commitsNewPointAndDiscardsRedoTail = !cancelledExtcmdAtTip;
        if (commitsNewPointAndDiscardsRedoTail) this.commitCommandPointEvenIfUndoDisabled(storage);
        const { screen, turn } = observation;
        this.points[this.cursor] = {
            screen, turn, frame: this.frame,
            undoKey: seekCommandsEnabled() ? undoKeyForCurrentLayout() : null, numberPad: game.Cmd.num_pad,
        };
        this.countBuf = AT_COMMAND_BOUNDARY;
        this.keySent = false;
        return observation;
    }

    commitCommandPointEvenIfUndoDisabled(storage) {
        this.points.length = this.cursor + 1;
        storage?.discardRedo();
        this.cursor++;
        if (this.cursor === this.maxPoints) { this.points.shift(); this.cursor--; }
    }

    seek(moves) {
        const lastRetainedPoint = this.points.length - 1;
        const clampedCursor = Math.min(Math.max(this.cursor + moves, 0), lastRetainedPoint);
        const mustRestoreSavedGameConductAndExtState = this.keySent || clampedCursor !== this.cursor;
        if (mustRestoreSavedGameConductAndExtState) this.live = false;
        this.countBuf = AT_COMMAND_BOUNDARY;
        this.keySent = false;
        this.cursor = clampedCursor;
        return undoRedoObservation(this.point.turn, this.point.screen);
    }
}
