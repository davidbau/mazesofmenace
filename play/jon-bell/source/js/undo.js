import { game } from './gstate.js';
import { captureState, applyState } from './runtime.js';

const undoRedoEnabled = () => game.iflags.undo !== false;

const CANCEL_EXTCMD = Symbol('cancel-extcmd'), CANCEL_EXTCMD_REPEAT = Symbol('cancel-extcmd-repeat');
export const NO_SEEK = null;
const RESTORE_CURRENT_POINT = 0;
let seekRequest = null, seekCount = 1;

export function stripSeekCountOrLeaveUnknown(line) {
    seekCount = 1;
    const match = /^(undo|redo) (\d+)$/i.exec(line);
    const positiveMoveCount = match ? Number(match[2]) : 0;
    if (!undoRedoEnabled() || positiveMoveCount <= 0) return line;
    seekCount = positiveMoveCount;
    return match[1];
}

export function requestSeek(func) {
    const moves = undoRedoEnabled() ? seekCount : RESTORE_CURRENT_POINT;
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
export const inputPhase = () => game.program_state?.command_boundary ? PHASE_COMMAND : 'prompt';
const undoRedoObservation = (turn, screen) => ({ phase: PHASE_COMMAND, turn, screen, rng: [], animationFrames: [] });

const MIN_HISTORY_LIMIT = 1, DEFAULT_HISTORY_LIMIT = 100, MAX_HISTORY_LIMIT = 250, INITIAL_BOUNDARY_POINT = 1;
const MID_COMMAND_KEYS_GO_TO_GAME = null, AT_COMMAND_BOUNDARY = '';
const CTRL_Y_KEY = 0x19, CTRL_Z_KEY = 0x1a;
const PASS_THROUGH_TO_GAME = undefined, BARE_UNDO_IS_ONE_MOVE = 1;
const PLAIN_COUNT = /^\d+$/, NUMBER_PAD_COUNT = /^n\d*$/;

function enabledUndoKeyForLayout() {
    if (!undoRedoEnabled()) return null;
    const number_padMinusOneSwapsYZ = Boolean(game.Cmd.swap_yz);
    return number_padMinusOneSwapsYZ ? CTRL_Y_KEY : CTRL_Z_KEY;
}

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

    rawUndoMoves(code) {
        const countPrefix = this.countBuf;
        if (countPrefix === MID_COMMAND_KEYS_GO_TO_GAME) return PASS_THROUGH_TO_GAME;
        const { undoKey, numberPad } = this.point;
        const nextPrefix = countPrefix + String.fromCharCode(code);
        const countPattern = numberPad ? NUMBER_PAD_COUNT : PLAIN_COUNT;
        if (countPattern.test(nextPrefix)) {
            this.countBuf = nextPrefix;
            return PASS_THROUGH_TO_GAME;
        }
        this.countBuf = MID_COMMAND_KEYS_GO_TO_GAME;
        if (code !== undoKey) return PASS_THROUGH_TO_GAME;
        const atBoundaryOrCountPrompt = !countPrefix || game._readingCount;
        if (!atBoundaryOrCountPrompt) return PASS_THROUGH_TO_GAME;
        const typedDigits = countPrefix.replace('n', '');
        if (!typedDigits) return BARE_UNDO_IS_ONE_MOVE;
        const positiveCount = Number(typedDigits);
        return positiveCount > 0 ? positiveCount : PASS_THROUGH_TO_GAME;
    }

    get requestedSeek() {
        if (seekRequest === CANCEL_EXTCMD) return this.hasTail ? RESTORE_CURRENT_POINT : NO_SEEK;
        if (seekRequest === CANCEL_EXTCMD_REPEAT) return NO_SEEK;
        return seekRequest;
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
        if (seekMoves !== NO_SEEK) return this.seek(seekMoves);

        if (!cancelledExtcmdAtTip) this.commitMoveAndDiscardRedo(storage);
        const { screen, turn } = observation;
        this.points[this.cursor] = {
            screen, turn, frame: this.frame,
            undoKey: enabledUndoKeyForLayout(), numberPad: game.Cmd.num_pad,
        };
        this.countBuf = AT_COMMAND_BOUNDARY;
        this.keySent = false;
        return observation;
    }

    commitMoveAndDiscardRedo(storage) {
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

    captureFullGameSnapshot(finishImportAtPrompt) {
        if (this.live) this.frame = { state: captureState(), finishImportAtPrompt };
    }

    restoreFullGameSnapshot() {
        const { state, finishImportAtPrompt } = this.point.frame;
        applyState(state);
        return finishImportAtPrompt;
    }
}
