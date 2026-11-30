// phase2/README.md: one suspended game, advanced one key at a time.
import { NethackGame } from './jsmain.js';
import { game } from './gstate.js';
import { moveloop_core } from './allmain.js';
import { GameDisplay } from './game_display.js';
import { NO_COLOR, CLR_GRAY, CLR_BLACK } from './terminal.js';
import { getRngLog } from './rng.js';
import { resetInputState } from './input.js';
import { captureSessionRecord, readSessionRecord, installSessionRecord } from './livesnap_session.js';

let activeSession = null;
let nextGameId = 1;
const closed = new Error('Session closed');

function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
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
        this._result = deferred();
        const input = this._input;
        this._input = null;
        this._inputSequence++;
        input.resolve(key.codePointAt(0));
        return this._result.promise;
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
