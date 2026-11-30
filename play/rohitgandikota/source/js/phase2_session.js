// phase2/README.md: one suspended game, advanced one key at a time.
import { NethackGame } from './jsmain.js';
import { game } from './gstate.js';
import { moveloop_core } from './allmain.js';
import { GameDisplay } from './game_display.js';
import { NO_COLOR, CLR_GRAY, CLR_BLACK } from './terminal.js';
import { getRngLog } from './rng.js';
import { resetInputState } from './input.js';
import { captureSessionRecord, captureSessionState, readSessionRecord, installSessionRecord } from './livesnap_session.js';

let activeSession = null;
let nextGameId = 1;
const closed = new Error('Session closed');
class HistoryCommand extends Error {
    constructor(action, count) { super(action); this.action = action; this.count = count; }
}

function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

// History records are detached and read-only after capture. Reuse unchanged
// values between adjacent points so inactive levels do not fill the heap.
function shareHistoryValue(previous, next) {
    if (Object.is(previous, next)) return previous;
    if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return next;
    if (Array.isArray(next)) {
        if (!Array.isArray(previous)) return next;
        let same = previous.length === next.length;
        for (let i = 0; i < next.length; i++) {
            if (Object.is(previous[i], next[i])) continue;
            next[i] = shareHistoryValue(previous[i], next[i]);
            if (!Object.is(next[i], previous[i])) same = false;
        }
        return same ? previous : next;
    }
    if (next instanceof Map) {
        if (!(previous instanceof Map)) return next;
        let same = previous.size === next.size;
        for (const [key, value] of next) {
            const shared = shareHistoryValue(previous.get(key), value);
            next.set(key, shared);
            if (!previous.has(key) || shared !== previous.get(key)) same = false;
        }
        return same ? previous : next;
    }
    if (Object.getPrototypeOf(next) !== Object.prototype
        || Object.getPrototypeOf(previous) !== Object.prototype) return next;
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(previous).length;
    for (const key of keys) {
        if (Object.hasOwn(previous, key) && Object.is(previous[key], next[key])) continue;
        next[key] = shareHistoryValue(previous[key], next[key]);
        if (!Object.hasOwn(previous, key) || !Object.is(next[key], previous[key])) same = false;
    }
    return same ? previous : next;
}

// The engine grid uses NetHack colors. Gray has an empty tty hilite string,
// like NO_COLOR; it is the terminal default, not an explicit ANSI white.
export function captureScreen(display) {
    return {
        cells: display.grid.map(row => row.map(({ ch, color, attr }) => {
            let foreground = color;
            if (color === NO_COLOR || color === CLR_GRAY)
                foreground = 'default';
            else if (color === CLR_BLACK)
                // Patch 006 nomux_set_fg()/nomux_capture_screen(). The
                // use_darkgray option is fixed at startup; its off path
                // records default rather than the terminal's blue hilite.
                foreground = game.flags?.use_darkgray === false ? 'default' : 8;
            return { ch, color: foreground, attr };
        })),
        cursor: { row: display.cursorRow, col: display.cursorCol, visible: true },
    };
}

export class PhaseTwoSession extends NethackGame {
    constructor(config, context) {
        super({ ...config, tzOffset: config.tzOffset ?? 0, storage: context.storage });
        this.config = config;
        this._gameId = `game:js-${nextGameId++}`;
        this._inputSequence = 0n;
        this._generation = 0n;
        this._historyLimit = config.historyLimit ?? 100;
        if (!Number.isInteger(this._historyLimit) || this._historyLimit < 1 || this._historyLimit > 250)
            throw new TypeError('historyLimit must be an integer from 1 to 250');
        this._history = [];
        this._historyIndex = -1;
        this._moveStarted = false;
        this._countPrefix = null;
        this._result = deferred();
        this._input = null;
        this._inputKind = 'prompt';
        this._closed = false;
        this._terminal = false;
        const display = new GameDisplay(null);
        display.clearScreen();
        display.readKey = () => {
            this._input = deferred();
            this._publish(this._inputKind === 'command' ? 'command' : 'prompt');
            return this._input.promise;
        };
        this._pendingDisplay = display;
    }

    _installCaptureHook() {
        game.gameId ??= this._gameId;
        game._preNhgetchHook = (kind = 'prompt') => { this._inputKind = kind; };
        game._historyCommand = (action, count) => { throw new HistoryCommand(action, count); };
        game._historyCancel = () => { this._cancelledExtended = true; };
    }

    async animationFrame() {
        this._pendingAnimFrames.push(captureScreen(this._display));
    }

    _publish(phase) {
        const log = getRngLog();
        const rng = log.slice(this._lastRngIdx)
            .filter(call => !call.startsWith('~'))
            .map(call => call.split(' @')[0]);
        this._lastRngIdx = log.length;
        const observation = {
            phase,
            turn: game.moves,
            screen: captureScreen(this._display),
            rng,
            animationFrames: this._pendingAnimFrames,
        };
        this._pendingAnimFrames = [];
        if (phase === 'command' && !this._restoringHistory) {
            if (this._cancelledExtended && this._branching) {
                this._result.resolve(new HistoryCommand('cancel', 0));
                return;
            }
            if (this._cancelledExtended || (!this._moveStarted && this._historyIndex >= 0)) {
                this._history[this._historyIndex] = this._captureHistory();
            } else {
                this._history.splice(this._historyIndex + 1);
                this._history.push(this._captureHistory());
                if (this._history.length > this._historyLimit + 1) this._history.shift();
                this._historyIndex = this._history.length - 1;
            }
            this._moveStarted = false;
            this._branching = false;
            this._cancelledExtended = false;
            this._countPrefix = null;
        }
        this._result.resolve(observation);
    }

    async _drive(resumeAtCommand = false) {
        try {
            if (resumeAtCommand)
                await moveloop_core(true);
            else
                await this.start();
            while (!game.program_state?.gameover && !game.program_state_gameover)
                await moveloop_core();
            this._terminal = true;
            this._publish('terminal');
        } catch (error) {
            if (error?.__nh_gameover) {
                this._terminal = true;
                this._publish('terminal');
            } else if (error instanceof HistoryCommand) {
                this._result.resolve(error);
            } else if (error !== closed) {
                this._error = error;
                this._result.reject(error);
            }
        }
    }

    async step(key) {
        if (this._closed || this._terminal)
            throw new Error('Session is not accepting input');
        if (this._error) throw this._error;
        if (typeof key !== 'string' || [...key].length !== 1)
            throw new TypeError('step requires one character');
        if (!this._input)
            throw new Error('A step is already in progress');
        const undoKey = !game.Cmd?.num_pad && game.iflags?.num_pad_mode === 1 ? '\x19' : '\x1a';
        const command = this._inputKind === 'command';
        const count = this._inputKind === 'count' ? this._countPrefix : null;
        if (this._historyIndex >= 0 && game.iflags.undo !== false && key === undoKey
            && (command || (count && (count.value > 0 || !count.digits))))
            return this._restoreHistory('undo', command ? 1 : count.value || 1);
        if (command && this._historyIndex >= 0) {
            this._moveStarted = true;
            this._branching = this._historyIndex < this._history.length - 1;
            if (this._branching) {
                const conduct = game.u.uconduct ||= {};
                conduct.reserved1 = (conduct.reserved1 || 0) + 1;
            }
            this._countPrefix = game.Cmd?.num_pad
                ? (key === 'n' ? { value: 0, digits: 0 } : null)
                : (/^[0-9]$/.test(key) ? { value: Number(key), digits: 1 } : null);
        } else if (count) {
            if (/^[0-9]$/.test(key)) {
                count.value = Math.min(this._historyLimit, count.value * 10 + Number(key));
                count.digits++;
            } else this._countPrefix = null;
        }
        this._result = deferred();
        const input = this._input;
        this._input = null;
        this._inputSequence++;
        input.resolve(key.codePointAt(0));
        const result = await this._result.promise;
        return result instanceof HistoryCommand ? this._restoreHistory(result.action, result.count) : result;
    }

    _captureHistory() {
        // Pending extension landings have no portable wire owner yet. Internal
        // history keeps them explicitly; public export still rejects them.
        const pending = game.context?.extensionTransfer;
        const root = pending ? { ...game, context: { ...game.context, extensionTransfer: null } } : game;
        const point = { state: captureSessionState(this.config, this._inputSequence, this._generation + 1n, root),
            transfer: structuredClone(pending ?? null),
            preMessage: game.dfr_pre_msg ?? null, postMessage: game.dfr_post_msg ?? null,
            grid: structuredClone(this._display.grid),
            cursor: [this._display.cursorCol, this._display.cursorRow] };
        return shareHistoryValue(this._history[this._historyIndex], point);
    }

    async _restoreHistory(action, count) {
        const distance = game.iflags.undo === false ? 0 : Number(count);
        let index = this._historyIndex;
        if (action === 'undo') index = Math.max(0, index - distance);
        if (action === 'redo') index = Math.min(this._history.length - 1, index + distance);
        const point = this._history[index];
        const input = this._input;
        this._input = null;
        input?.reject(closed);
        await this._driver;
        this._historyIndex = index;
        this._moveStarted = false;
        this._branching = false;
        this._cancelledExtended = false;
        this._countPrefix = null;
        this._inputSequence = BigInt(point.state.manifest.checkpoint.inputSequence);
        this._restoringHistory = true;
        try {
            return await this._resumeAtCommand(async () => {
                const host = game.extensionHost;
                await this.bootstrapHost((point.state.config.jsModules || []).map(module => module.id), host);
                this._display.clearScreen();
                installSessionRecord(point.state);
                game.context.extensionTransfer = structuredClone(point.transfer);
                game.dfr_pre_msg = point.preMessage; game.dfr_post_msg = point.postMessage;
                for (const [row, cells] of point.grid.entries())
                    for (const [col, cell] of cells.entries())
                        this._display.setCell(col, row, cell.ch, cell.color, cell.attr);
                this._display.setCursor(...point.cursor);
            });
        } finally { this._restoringHistory = false; }
    }

    async exportLivesnap() {
        if (this._closed || this._terminal || this._error
            || !this._input || this._inputKind !== 'command')
            throw new Error('Livesnap export requires a waiting command boundary');
        const record = captureSessionRecord(this.config, this._inputSequence, this._generation + 1n);
        this._generation++;
        return record;
    }

    // The installer owns saved gameplay and private module state. It runs
    // only after the old command stack has unwound, before a new reader exists.
    async restoreCommandBoundary(install) {
        const freshHost = this._hostReady && !this._driver;
        if (this._closed || this._terminal || this._error
            || (!freshHost && (!this._input || this._inputKind !== 'command')))
            throw new Error('Restore requires a waiting command boundary');
        if (typeof install !== 'function')
            throw new TypeError('A state installer is required');
        const input = this._input;
        this._input = null;
        input?.reject(closed);
        await this._driver;
        return this._resumeAtCommand(install);
    }

    async _resumeAtCommand(install) {
        try {
            await install(this._display);
        } catch (error) {
            this._error = error;
            throw error;
        }
        resetInputState();
        game.nhDisplay = this._display;
        game.storage = this._storage;
        game.animationFrame = this.animationFrame.bind(this);
        this._installCaptureHook();
        this._lastRngIdx = getRngLog().length;
        this._pendingAnimFrames = [];
        this._result = deferred();
        this._driver = this._drive(true);
        return this._result.promise;
    }

    async close() {
        if (this._closed) return;
        this._closed = true;
        this._input?.reject(closed);
        await this._driver;
        game.extensionHost?.close?.();
        this._input = null;
        this._history = [];
        this._historyIndex = -1;
        if (activeSession === this) activeSession = null;
    }
}

// Prepare only host owners for a validated Livesnap. Saved module identities
// and source equality are the caller's contract; the order is checked here.
// The caller installs state through restoreCommandBoundary, then publishes
// that observation. Merely creating this host never starts the game driver.
export async function createEngineHost(config, context = {}, enabledModules = []) {
    if (activeSession)
        throw new Error('Close the active session before starting another');
    resetInputState();
    const session = new PhaseTwoSession(config, context);
    activeSession = session;
    try {
        await session.bootstrapHost(enabledModules);
        session._hostReady = true;
        return session;
    } catch (error) {
        await session.close();
        throw error;
    }
}

export async function createEngineSession(config, context = {}) {
    if (activeSession)
        throw new Error('Close the active session before starting another');
    resetInputState();
    const session = new PhaseTwoSession(config, context);
    activeSession = session;
    session._driver = session._drive();
    try {
        return { session, observation: await session._result.promise };
    } catch (error) {
        await session.close();
        throw error;
    }
}

export async function importEngineLivesnap(record, config, context = {}) {
    const { state, launch } = readSessionRecord(record, config);
    const enabled = (state.config.jsModules || []).map(module => module.id);
    const session = await createEngineHost(launch, context, enabled);
    try {
        session._gameId = state.manifest.gameId;
        session._inputSequence = BigInt(state.manifest.checkpoint.inputSequence);
        session._generation = BigInt(state.manifest.generation);
        const observation = await session.restoreCommandBoundary(() => installSessionRecord(state));
        return { session, observation };
    } catch (error) {
        await session.close();
        throw error;
    }
}
