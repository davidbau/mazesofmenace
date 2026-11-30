// phase2-adapter.mjs — the Phase II judge's entry to the port (phase2/README.md).
//
// Exports (phase2/README.md, "Launch config and observation"):
//   createSession(config, context?)          start a new game, return { session, observation }
//   importLivesnap(record, config?, context?) validate and resume a Livesnap record
//
// Execution model (async park & resume):
//   One game runs as a single long-lived async call chain: begin() -> for (;;) moveloop_core().
//   Whenever NetHack reads a key via display.readKey(), it parks a Promise (`awaitedKey`) and
//   signals `parked()`.  session.step(key) resolves `awaitedKey`, waits for the next park (or
//   termination), and returns { phase, turn, screen, rng, animationFrames }.  Only one live
//   session exists per ES module graph (`liveSession`), closed cleanly before the next launch.
//
// How Undo and Redo route (phase2/UNDO.md, paired with js/undo.js and js/state.js):
//   - Keyframes: play() calls history.atLoopTop() between moveloop_core() calls (empty stack)
//     to capture sparse snapshots ({ state: captureState(), atPrompt }) every 64 moves.
//   - ^Z / ^Y + count: undoMoves() intercepts the undo key at a command boundary (or after
//     raw count digits) before it reaches NetHack, calls history.seek(-N), and returns
//     show(point) immediately with rng: [] and animationFrames: [].
//   - #undo / #redo / cancelled '#': handled in js/cmd.js via requestHistory(); arrive()
//     consumes takeHistoryRequest() and calls history.seek() or history.join().
//   - Lazy catch-up replay: after seek(), `history.live` is false.  On the next real key (or
//     exportLivesnap()), catchUp() unwinds the parked call chain, installs the nearest earlier
//     keyframe via applyState(), re-enters moveloop_core(), and silently replays the logged
//     keys — incrementing u.uconduct.reserved1 before any branch mark in `marked`.
//   - Storage rollback: journalled() wraps context.storage and registers a stateRoot so
//     applyState() automatically takes back any virtual storage writes made past the keyframe.
//
// How Livesnap routes (phase2/state/FIELDS.md, paired with js/livesnap.js):
//   - Export: exportLivesnap() checks `this.count === ''` (command boundary), catches up if
//     needed, extracts row 0 (`topLine`), and delegates to exportRecord(config, topLine).
//   - Import: importLivesnap() runs checkRecord() first (refusing before closing any live
//     session), launches a bootstrap NethackGame with `beforeChargen: () => prepareImport()`
//     while `building = true` auto-answers startup pauses with Enter, overwrites the game via
//     importRecord(), and defers PRNG + ^P recall installation to `this.atPrompt` so it runs
//     after moveloop_core() parks at the command boundary (guaranteeing rng: []).
import { NethackGame } from './js/jsmain.js';
import { GameDisplay } from './js/game_display.js';
import { moveloop_core } from './js/allmain.js';
import { game } from './js/gstate.js';
import { getRngLog } from './js/rng.js';
import { frameTextUtf8 } from './js/frame_utf8.js';
import { exportRecord, checkRecord, prepareImport, importRecord } from './js/livesnap.js';
import { ext_configure, ExtensionError } from './js/ext_host.js';
import { applyState, captureState, stateRoot } from './js/state.js';
import { History, takeHistoryRequest } from './js/undo.js';

const ROWS = 24, COLS = 80;
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
// VT100 special graphics for the bytes 0x5f..0x7e, as xterm draws them.
const DEC_GRAPHICS = ' ◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';
const DEC_FIRST = 0x5f, SHIFT_OUT = '\x0e', SHIFT_IN = '\x0f';
const CSI = /\x1b\[([\d;]*)(.)/y;
const ATTR_INVERSE = 1, ATTR_BOLD = 2, ATTR_UNDERLINE = 4;
const SGR_ATTR = { 1: ATTR_BOLD, 4: ATTR_UNDERLINE, 7: ATTR_INVERSE };
const CTRL_Y = 0x19, CTRL_Z = 0x1a;
const BLANK_CELL = Object.freeze({ ch: ' ', color: 'default', attr: 0 });

// The port keeps the terminal as text: rows separated by '\n', SGR colour and
// attribute changes, ESC[nC to skip columns, and SO/SI around DECgraphics bytes.
function decodeCells(text) {
    const cells = Array.from({ length: ROWS }, () => Array(COLS).fill(BLANK_CELL));
    let row = 0, col = 0, color = 'default', attr = 0, graphics = false;
    const selectGraphicRendition = code => {
        if (code === 0) { color = 'default'; attr = 0; }
        else if (code === 39) color = 'default';
        else if (code >= 30 && code <= 37) color = code - 30;
        else if (code >= 90 && code <= 97) color = code - 90 + 8;
        else attr |= SGR_ATTR[code] ?? 0;
    };
    text = frameTextUtf8(text);
    for (let i = 0; i < text.length; i++) {
        const ch = String.fromCodePoint(text.codePointAt(i));
        if (ch === '\n') { row++; col = 0; }
        else if (ch === SHIFT_OUT) graphics = true;
        else if (ch === SHIFT_IN) graphics = false;
        else if (ch === '\x1b') {
            CSI.lastIndex = i;
            const [sequence, params, final] = CSI.exec(text) ?? [ch];
            if (final === 'C') col = Math.min(col + (Number(params) || 1), COLS);
            else if (final === 'm') (params || '0').split(';').forEach(code => selectGraphicRendition(Number(code)));
            i += sequence.length - 1;
        } else {
            const shown = graphics ? DEC_GRAPHICS[ch.charCodeAt(0) - DEC_FIRST] ?? ch : ch;
            if (row < ROWS && col < COLS) cells[row][col] = Object.freeze({ ch: shown, color, attr });
            col++;
            i += ch.length - 1;
        }
    }
    return cells;
}

// Only the latest text is cached; callers get their own rows and cursor.
let decodedText, decodedCells;
function decodeScreen(text, cursor) {
    if (text !== decodedText) {
        decodedCells = decodeCells(text);
        decodedText = text;
    }
    const [cursorCol, cursorRow] = cursor ?? [0, 0];
    const clamp = (value, size) => Math.min(Math.max(value | 0, 0), size - 1);
    return { cells: decodedCells.map(row => row.slice()), cursor: { row: clamp(cursorRow, ROWS), col: clamp(cursorCol, COLS), visible: true } };
}

// The message the port's replay path uses, and tolerates, when its keys run out.
const END_OF_INPUT = 'Input queue empty';


let liveSession = null;

// Two things outside `game` change as a game is played and go back with it: what
// NethackGame carries from one terminal capture to the next, and the host's
// storage, kept as the number of journalled writes to take back.
const CAPTURE_FIELDS = ['_nhgetchCount', '_lastRngIdx'];
stateRoot(() => liveSession && {
    capture: Object.fromEntries(CAPTURE_FIELDS.map(field => [field, liveSession.nhGame[field]])),
    writes: liveSession.journal.length,
}, saved => {
    if (!saved) return;
    Object.assign(liveSession.nhGame, saved.capture);
    liveSession.storage?.takeBack(liveSession.journal.splice(saved.writes));
});

// The host's storage with every write journalled as [key, value replaced].
function journalled(storage, journal) {
    const write = (key, change) => {
        journal.push([key, storage.getItem(key)]);
        change();
    };
    return {
        getItem: key => storage.getItem(key),
        setItem: (key, value) => write(key, () => storage.setItem(key, value)),
        removeItem: key => write(key, () => storage.removeItem(key)),
        key: index => storage.key(index),
        get length() { return storage.length; },
        takeBack(writes) {
            for (const [key, replaced] of writes.reverse()) {
                if (replaced === null) storage.removeItem(key);
                else storage.setItem(key, replaced);
            }
        },
    };
}

class Session {
    // With a Livesnap `record`, the game is first built as a new game of the
    // record's character, acknowledging its own startup messages with Enter, and
    // then overwritten from the record (js/livesnap.js importRecord).
    constructor(config, storage, record = null) {
        this.config = config;
        this.record = record;
        this.journal = [];
        this.storage = storage ? journalled(storage, this.journal) : null;
        ext_configure(config.jsModules);
        this.nhGame = new NethackGame({
            seed: config.seed,
            datetime: config.datetime,
            nethackrc: config.nethackrc ?? '',
            env: { NETHACK_FIXED_DATETIME: config.datetime, tzOffset: config.tzOffset ?? 0 },
            configfile: config.configfile_path ?? '/home/rodney/.nethackrc',
            storage: this.storage,
            playChargen: !record,
            beforeChargen: record && (() => prepareImport(record)),
        });
        const display = new GameDisplay(null);
        // The game asks for every key here.  While it is being unwound the answer is
        // the one a replay that ran out of keys gets, which ends its call chain.
        display.readKey = () => new Promise((resolve, reject) => {
            if (this.unwinding) return reject(new Error(END_OF_INPUT));
            if (this.building) return resolve(10);
            this.awaitedKey = { resolve, reject };
            this.parked();
        });
        this.nhGame._pendingDisplay = display;
        this.history = new History(config.historyLimit);
        this.count = null;       // keys typed at a command boundary so far, while they form a count
        this.branched = false;   // the move being typed began by discarding waiting moves
        this.rngSeen = 0;
        this.framesSeen = 0;
        this.ended = false;
    }

    // Run the game until it next waits for a key, or ends.  `go` starts it or
    // hands it the awaited key.
    async advance(go) {
        const parked = new Promise(resolve => { this.parked = resolve; });
        go();
        await Promise.race([parked, this.running]);
        this.atPrompt?.();
        this.atPrompt = null;
    }

    // Start the game's call chain: `begin`, then moveloop_core() for ever.
    // Between two moveloop_core() calls no game code is running, which is where
    // the history takes its state frames.
    launch(begin) {
        this.running = this.play(begin);
    }

    async play(begin) {
        try {
            await begin();
            for (;;) {
                // Capture `atPrompt` alongside `state`: for an imported game, the base
                // frame is taken BEFORE the first moveloop_core() parks and runs
                // `installRng()`, so catchUp() to frame 0 must re-run `atPrompt`.
                this.history.atLoopTop(() => ({ state: captureState(), atPrompt: this.atPrompt }));
                await moveloop_core();
            }
        } catch (error) {
            // NetHack leaves through nh_terminate(); anything else is a defect in the
            // port, kept for diagnosis while the session reports the screen it reached.
            const expected = this.unwinding || String(error?.message).startsWith('nh_terminate: ');
            if (!expected) this.crash = error;
        }
        this.ended = !this.unwinding;
    }

    // A new game, or the record's game put in place of a new one.  What that
    // build drew and printed is forgotten; the record's PRNG states go in once
    // the game loop has reached the command prompt, so nothing it does on the
    // way can move them.
    async begin() {
        this.building = !!this.record;
        await this.nhGame.start();
        if (!this.record) return;
        const installRng = await importRecord(this.record);
        this.atPrompt = () => {
            installRng();
            this.rngSeen = getRngLog().length;
        };
        this.building = false;
        for (const captured of ['_screens', '_cursors', '_blankFrames', '_animByStep']) this.nhGame[captured].length = 0;
    }

    // Abandon the game's call chain where it waits for a key.
    async unwind() {
        this.unwinding = true;
        this.awaitedKey?.reject(new Error(END_OF_INPUT));
        await this.running;
        this.unwinding = false;
    }

    // Bring the game to the history cursor after undo or redo: restore the
    // nearest earlier frame and replay the logged keys from there, unobserved.
    async catchUp() {
        const { frame, keys, marked } = this.history.route();
        await this.unwind();
        applyState(frame.state);
        this.atPrompt = frame.atPrompt;
        await this.advance(() => this.launch(() => {}));
        for (const [i, key] of keys.entries()) {
            if (marked.has(i)) game.u.uconduct.reserved1++;
            await this.advance(() => this.awaitedKey.resolve(key));
        }
        takeHistoryRequest();   // a replayed '#' prompt asks for nothing
        this.rngSeen = getRngLog().length;
        this.framesSeen = this.nhGame._animByStep.length;
        this.history.live = true;
    }

    // The terminal as last captured: its text and cursor.
    shot() {
        const { _screens, _cursors, _blankFrames } = this.nhGame;
        // A capture of an empty terminal is filed in _blankFrames, not in _screens.
        const blank = _blankFrames.at(-1);
        return blank?.at === _screens.length ? { text: '', cursor: blank.cursor }
            : { text: _screens.at(-1) ?? '', cursor: _cursors.at(-1) };
    }

    observe() {
        const { text, cursor } = this.shot();
        const { _animByStep } = this.nhGame;
        const animationFrames = _animByStep.slice(this.framesSeen).flat()
            .map(frame => decodeScreen(frame.screen, frame.cursor));
        this.framesSeen = _animByStep.length;
        const log = getRngLog();
        const rng = log.slice(this.rngSeen).filter(call => RNG_CALL.test(call));
        this.rngSeen = log.length;
        const phase = this.ended ? 'terminal'
            : game.program_state?.command_boundary ? 'command' : 'prompt';
        const turn = Math.max(game.moves | 0, 0);
        return { phase, turn, screen: decodeScreen(text, cursor), rng, animationFrames };
    }

    // What undo and redo report: the stored screen and turn of a history point.
    show(point) {
        this.count = '';
        this.branched = false;
        return { phase: 'command', turn: point.turn, screen: decodeScreen(point.text, point.cursor), rng: [], animationFrames: [] };
    }

    // The game has stopped.  At a command boundary the keys typed since the last
    // one are filed (UNDO.md): #undo, #redo and a cancelled '#' prompt leave a
    // request and are not moves; anything else is.
    arrive() {
        const observation = this.observe();
        if (observation.phase !== 'command') return observation;
        const { history } = this;
        const request = takeHistoryRequest();
        if (request && (request.moves !== undefined || history.hasTail)) {
            return this.show(history.seek(request.moves ?? 0));
        }
        const point = {
            ...this.shot(),
            turn: observation.turn,
            undoKey: game.iflags.undo === false ? null : game.Cmd.swap_yz ? CTRL_Y : CTRL_Z,
            numberPad: game.Cmd.num_pad,
        };
        if (request) history.join(point);
        else history.commit(point, this.branched);
        this.count = '';
        this.branched = false;
        return observation;
    }

    // UNDO.md "^Z": the number of moves this key takes back, or 0 when the key
    // is for the game.  Digits typed at a command boundary (after 'n' when the
    // number pad is on) are the count; an all-zero count leaves ^Z to the game.
    undoMoves(code) {
        const count = this.count;
        this.count = null;
        if (count === null) return 0;
        const { undoKey, numberPad } = this.history.point;
        const key = String.fromCharCode(code);
        const digits = count.slice(numberPad ? 1 : 0);
        if (code === undoKey) return digits === '' ? 1 : Number(digits);
        const isCountKey = /\d/.test(key) ? !numberPad || count !== '' : numberPad && key === 'n' && count === '';
        if (isCountKey) this.count = count + key;
        return 0;
    }

    async step(key) {
        if (liveSession !== this) throw new Error('phase2-adapter: this session is closed');
        if (this.ended) return this.observe();
        const { history } = this;
        const code = String(key).charCodeAt(0) & 0xff;
        const undone = this.undoMoves(code);
        if (undone) return this.show(history.seek(-undone));
        if (!history.live) await this.catchUp();
        // UNDO.md "Undo conduct": bump reserved1 before the first key of a branching
        // move.  If that move turns out to be #undo/#redo or a cancelled '#' prompt,
        // arrive() calls seek() and discards the live state, taking this bump back.
        if (!history.pending.length && history.hasTail) {
            game.u.uconduct.reserved1++;
            this.branched = true;
        }
        // Normalize CR to LF so replays match NetHack's tty Enter handling.
        history.pending.push(code === 0x0d ? 0x0a : code);
        await this.advance(() => this.awaitedKey.resolve(history.pending.at(-1)));
        return this.arrive();
    }

    async exportLivesnap() {
        // `count` is '' only at a settled command boundary before any key/count digit.
        if (this.count !== '') throw new Error('phase2-adapter: not at a command boundary');
        if (!this.history.live) await this.catchUp();
        const topLine = decodeScreen(this.history.point.text).cells[0].map(cell => cell.ch).join('').trimEnd();
        return exportRecord(this.config, topLine);
    }

    async close() {
        if (liveSession === this) liveSession = null;
        await this.unwind();
    }
}

export async function createSession(config, context = {}) {
    await liveSession?.close();   // the port holds one game per module graph
    const session = liveSession = new Session(config, context.storage);
    await session.advance(() => session.launch(() => session.begin()));
    if (session.crash instanceof ExtensionError) throw session.crash;   // a module refused when loaded
    return { session, observation: session.arrive() };
}

export async function importLivesnap(record, config = record?.config, context = {}) {
    checkRecord(record, config);
    await liveSession?.close();
    const session = liveSession = new Session(config, context.storage, record);
    await session.advance(() => session.launch(() => session.begin()));
    if (session.crash) throw session.crash;   // a record this engine could not rebuild is refused
    return { session, observation: session.arrive() };
}
