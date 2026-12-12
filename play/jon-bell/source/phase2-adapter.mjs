// Phase II runs one live game per module graph. openSession closes its
// predecessor, starts NetHack and returns the first observation. Each step
// supplies one key and waits for the next readKey or termination. A prompt
// can be part of a command, so history records only settled command boundaries.
//
// Undo uses two views of that boundary. cmd.js captures the engine just
// before input housekeeping. Once readKey parks, the adapter pairs that
// frame with the screen the player saw. Seeking reports the stored screen
// with no draws or animation. To continue, unwind the suspended stack before
// replacing its objects, then resume only the parser's input path.
//
// Livesnap crosses sessions. Validate launch compatibility before closing
// the old one, bootstrap the saved character and enabled extensions, then
// decode the bundle over that game. The first prompt finishes the import
// and starts a fresh history. Export serializes the current boundary alone.
// See js/livesnap.js for the wire format and js/ext_host.js for module state.

let NethackGame, moveloop_core, getRngLog;
import { game } from './js/gstate.js';
import { GameDisplay } from './js/game_display.js';
import { frameTextUtf8 } from './js/frame_utf8.js';
import { DEC_TO_UNICODE } from './js/terminal.js';
// Ordinary play does not need the portable-save schema and codecs.
let livesnap;
const loadLivesnap = async () => livesnap ??= await import('./js/livesnap.js');
import { ext_configure, ExtensionError } from './js/ext_host.js';
import { applyState, captureState, resetState, stateRoot } from './js/state.js';
import { History, hasHistorySeek, takeHistoryRequest } from './js/undo.js';

const ROWS = 24, COLS = 80, KIT_RUN_MIN = 5;
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
const CSI = /\x1b\[([\d;]*)(.)/y;
const SGR_ATTR = { 1: 2, 4: 4, 7: 1 }; // bold, underline, inverse
const CTRL_Y = 0x19, CTRL_Z = 0x1a;
const BLANK_CELL = Object.freeze({ ch: ' ', color: 'default', attr: 0 });

// The port keeps the terminal as text: rows separated by '\n', SGR colour and
// attribute changes, ESC[nC to skip columns, and SO/SI around DECgraphics bytes.
// Decoded screens are immutable, so observations and history can share their rows.
const HIGH_BYTE = /[\x80-\xff]/;
const BLANK_ROW = Object.freeze(Array(COLS).fill(BLANK_CELL));
let decodedText, decodedCells, decodedScreen;
const rowCache = Array(ROWS);

// Animation frames repeatedly paint the same immutable glyph/style combinations.
const cellCache = new Map();
function styledCell(ch, color, attr) {
    const key = ch.codePointAt(0) * 256 + (color === 'default' ? 16 : color) * 8 + attr;
    let cell = cellCache.get(key);
    if (!cell) {
        if (cellCache.size === 4096) cellCache.clear();
        cellCache.set(key, cell = Object.freeze({ ch, color, attr }));
    }
    return cell;
}

function decodeRow(line, state) {
    if (!line) return { cells: BLANK_ROW, out: state };
    let color = (state >>> 4) === 256 ? 'default' : (state >>> 4);
    let attr = (state >>> 1) & 7, graphics = (state & 1) !== 0;
    if (HIGH_BYTE.test(line)) line = frameTextUtf8(line);
    const cells = Array(COLS).fill(BLANK_CELL);
    let col = 0;
    for (let i = 0; i < line.length; i++) {
        const c = line.charCodeAt(i);
        if (c === 0x0e || c === 0x0f) graphics = c === 0x0e;
        else if (c === 0x1b) {
            CSI.lastIndex = i;
            const match = CSI.exec(line);
            if (match) {
                const [seq, params, final] = match;
                if (final === 'C') {
                    // The recorder writes five or more blanks as one skip, keeping their
                    // colour and attributes; a shorter skip passes over unpainted cells.
                    const end = Math.min(col + (Number(params) || 1), COLS);
                    if (end - col >= KIT_RUN_MIN && (attr || color !== 'default')) cells.fill(styledCell(' ', color, attr), col, end);
                    col = end;
                }
                else if (final === 'm') for (const s of (params || '0').split(';')) {
                    const code = Number(s);
                    if (!code) { color = 'default'; attr = 0; }
                    else if (code === 39) color = 'default';
                    else if (code >= 30 && code <= 37) color = code - 30;
                    else if (code >= 90 && code <= 97) color = code - 82;
                    else attr |= SGR_ATTR[code] ?? 0;
                }
                i += seq.length - 1;
            } else {
                if (col < COLS) cells[col] = styledCell('\x1b', color, attr);
                col++;
            }
        } else {
            let shown;
            if (c < 0x80) shown = graphics ? DEC_TO_UNICODE[line[i]] ?? line[i] : line[i];
            else { shown = String.fromCodePoint(line.codePointAt(i)); i += shown.length - 1; }
            if (col < COLS) {
                cells[col] = shown === ' ' && color === 'default' && !attr
                    ? BLANK_CELL : styledCell(shown, color, attr);
            }
            col++;
        }
    }
    return { cells: Object.freeze(cells), out: (graphics ? 1 : 0) | (attr << 1) | ((color === 'default' ? 256 : color) << 4) };
}

// Attribute and graphics state can cross a newline. A cached row must
// match both its text and the state left by the preceding row.
function decodeCells(text) {
    const lines = text.split('\n');
    let state = 256 << 4;
    return Object.freeze(Array.from({ length: ROWS }, (_, r) => {
        const line = lines[r] ?? '', cached = rowCache[r];
        const row = cached?.line === line && cached.input === state ? cached
            : (rowCache[r] = { line, input: state, ...decodeRow(line, state) });
        state = row.out;
        return row.cells;
    }));
}

function decodeScreen(text, cursor) {
    if (text !== decodedText) {
        decodedCells = decodeCells(text);
        decodedText = text;
    }
    const [cursorCol, cursorRow] = cursor ?? [0, 0];
    // C's raw terminal cursor counts lines beyond the shadow grid without scrolling.
    const row = cursorRow | 0, col = cursorCol | 0;
    if (decodedScreen?.cells !== decodedCells || decodedScreen.cursor.row !== row || decodedScreen.cursor.col !== col)
        decodedScreen = Object.freeze({ cells: decodedCells, cursor: Object.freeze({ row, col, visible: true }) });
    return decodedScreen;
}

// The message the port's replay path uses, and tolerates, when its keys run out.
const END_OF_INPUT = 'Input queue empty';


let liveSession = null;

// Two things outside `game` change as a game is played and go back with it: what
// NethackGame carries from one terminal capture to the next, and the host's
// storage, kept as the position in its reversible write journal.
stateRoot(() => liveSession && {
    nhg: liveSession.nhGame._nhgetchCount,
    rng: liveSession.nhGame._lastRngIdx,
    writes: liveSession.storage?.position ?? 0,
}, saved => {
    if (!saved || !liveSession) return;
    liveSession.nhGame._nhgetchCount = saved.nhg;
    liveSession.nhGame._lastRngIdx = saved.rng;
    liveSession.storage?.seek(saved.writes);
});

// Each checkpoint stores just the write position. Keep the values on both
// sides of that position available until a new write or command branches.
function journalUndoStorage(storage, journal) {
    let position = 0;
    const write = (key, change) => {
        const previous = storage.getItem(key);
        change();
        journal.length = position;
        journal.push([key, previous]);
        position++;
    };
    // Crossing a write swaps the file with its saved value. Crossing it again
    // redoes it, without running gameplay or retaining a second file copy.
    const swap = index => {
        const entry = journal[index], current = storage.getItem(entry[0]);
        if (entry[1] === null) storage.removeItem(entry[0]);
        else storage.setItem(entry[0], entry[1]);
        entry[1] = current;
    };
    return {
        getItem: key => storage.getItem(key),
        setItem: (key, value) => write(key, () => storage.setItem(key, value)),
        removeItem: key => write(key, () => storage.removeItem(key)),
        key: index => storage.key(index),
        get length() { return storage.length; },
        get position() { return position; },
        seek(target) {
            while (position > target) swap(--position);
            while (position < target) swap(position++);
        },
    };
}

class Session {
    // With a Livesnap `record`, the game is first built as a new game of the
    // record's character, acknowledging its own startup messages with Enter, and
    // then overwritten from the record (js/livesnap.js importPortableSave).
    constructor(config, storage, record = null) {
        this.config = config;
        this.record = record;
        this.journal = [];
        this.storage = storage ? journalUndoStorage(storage, this.journal) : null;
        ext_configure(config.jsModules);
        this.nhGame = new NethackGame({
            seed: config.seed,
            datetime: config.datetime,
            nethackrc: config.nethackrc ?? '',
            env: { NETHACK_FIXED_DATETIME: config.datetime, tzOffset: config.tzOffset ?? 0 },
            configfile: config.configfile_path ?? '/home/rodney/.nethackrc',
            storage: this.storage,
            playChargen: !record,
            beforeChargen: record && (() => livesnap.prepareSavedCharacterWithoutPrompts(record)),
        });
        // observe() consumes the canonical log directly, without per-input log copies.
        this.nhGame._captureRngSlices = false;
        const display = new GameDisplay(null);
        // The game asks for every key here.  While it is being unwound the answer is
        // the one a replay that ran out of keys gets, which ends its call chain.
        display.readKey = () => new Promise((resolve, reject) => {
            if (this.unwinding) return reject(new Error(END_OF_INPUT));
            if (this.building) return resolve(10);
            this.awaitedKey = { resolve, reject };
            this.parked();
        });
        // C emits tty input boundaries even when the fuzzer supplies the answer.
        display.readFuzzerKey = display.readKey;
        this.display = this.nhGame._pendingDisplay = display;
        this.history = new History(config.historyLimit);
        // null delegates input to the game. Only a fresh boundary starts
        // an empty raw count, which also marks the legal export point.
        this.rawCount = null;
        this.rngSeen = 0;
        this.ended = false;
    }

    // Run the game until it next waits for a key, or ends.  `go` starts it or
    // hands it the awaited key.
    async advance(go) {
        const parked = new Promise(resolve => { this.parked = resolve; });
        go();
        await parked;
        this.atPrompt?.();
        this.atPrompt = null;
    }

    // begin either starts a game or resumes the command interrupted by a seek.
    launch(begin) {
        this.running = this.play(begin);
        // Wake the current advance on termination without retaining a handler for every key.
        this.running.then(() => this.parked());
    }

    async play(begin) {
        try {
            await begin();
            // parse_input calls this before reading the first command key.
            // Frame zero of an import also needs the pending atPrompt callback
            // because the saved RNG and final paint are still to be installed.
            const { history } = this;
            game._captureUndo = () => {
                if (history.live)
                    history.frame = { state: captureState(), atPrompt: this.atPrompt };
            };
            for (;;) {
                // Also guard the command completed by begin() after a restore.
                // #undo, #redo, and a cancelled '#' with a redo tail seek immediately
                // without entering the next moveloop_core() (which could fire deferred
                // prompts like resume_wish before returning to parse()).
                if (history.live && hasHistorySeek(history.hasTail)) {
                    game.program_state.command_boundary = true;
                    await this.display.readKey();
                }
                // A cancelled '#' without a redo tail joins the previous move.
                // Keep its post-cancel screen, but leave any deferred wish for
                // the next actual move, just as at an imported command boundary.
                await moveloop_core(false, history.live && hasHistorySeek(true));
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
    // the game loop has reached the command prompt. Bootstrap draws must
    // neither change the saved streams nor appear in the first observation.
    async bootstrapGameAndImportLivesnap() {
        this.building = !!this.record;
        await this.nhGame.start();
        if (!this.record) return;
        const finishImport = await livesnap.importPortableSave(this.record);
        // Re-entry can repaint the map and status. Keep the supplied presentation
        // for an immediate re-export, with the pending message as displayed.
        // The first key sent to the engine releases these overrides.
        const { presentation } = this.record.game.parts;
        game._importedPresentation = structuredClone(presentation);
        // Restored message rows are already displayed. They owe no new more().
        const messageWindow = presentation?.messageWindow;
        game._importedMessageWindow = game._pending_message ? { ...messageWindow,
            currentMessages: [game._pending_message.replace(/ +(?=\n|$)/g, '')] } : messageWindow;
        game._topl_show_only = game._pending_message;
        this.nhGame._beforeChargen = this.record = null;
        this.atPrompt = () => {
            game._prevLevelFlushFrame = null;
            const screen = finishImport();
            if (screen !== undefined) this.nhGame._screens[this.nhGame._screens.length - 1] = screen.replace(/[\x80-\xff]/g, '\x1b[1C');
            this.rngSeen = getRngLog().length;
        };
        this.building = false;
        game._prevLevelFlushFrame = null;
        if (game._lastFlushFrame?.level !== game.level) game._lastFlushFrame = null;
        for (const k of '_screens _cursors _blankFrames _animByStep _rngSlices'.split(' ')) this.nhGame[k].length = 0;
    }

    // Abandon the game's call chain where it waits for a key.
    async unwind() {
        this.unwinding = true;
        this.awaitedKey?.reject(new Error(END_OF_INPUT));
        await this.running;
        this.unwinding = false;
    }

    // Retain only the latest captured screen/cursor (jsmain.js reads _cursors.at(-1))
    // so long sessions and repeated seeks do not retain every keystroke.
    trimCapture() {
        const g = this.nhGame, blank = g._blankFrames.at(-1);
        const isBlank = blank?.at === g._screens.length;
        for (const k of ['_screens', '_cursors']) if (g[k].length > 1) {
            g[k][0] = g[k].at(-1);
            g[k].length = 1;
        }
        g._blankFrames.length = g._animByStep.length = g._rngSlices.length = 0;
        if (isBlank) g._blankFrames.push({ at: g._screens.length, cursor: blank.cursor });
    }

    // The suspended parser still owns references into the old game. Let its
    // finally blocks run before applyState refills the shared roots. Keep
    // history.live false through re-entry so parse_input cannot replace the
    // checkpoint we just selected.
    async restoreCommandCheckpoint() {
        const { state, atPrompt } = this.history.point.frame;
        await this.unwind();
        applyState(state);
        this.atPrompt = atPrompt;
        await this.advance(() => this.launch(() => moveloop_core(true)));
        takeHistoryRequest();
        this.rngSeen = getRngLog().length;
        this.trimCapture();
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
        const animationFrames = [];
        for (const frames of this.nhGame._animByStep)
            for (const frame of frames) animationFrames.push(decodeScreen(frame.screen, frame.cursor));
        this.trimCapture();
        const log = getRngLog();
        const rng = [];
        // Deferred paging can run ahead of C's blocking more(). Report those
        // draws only after the page is dismissed (tty/topl.c:274).
        const end = Math.max(this.rngSeen, Math.min(log.length, game._moreRngMark ?? log.length));
        // Discard trace payloads after observation; keep canonical calls for direct readers.
        for (let i = this.rngSeen; i < end; i++) {
            if (RNG_CALL.test(log[i])) rng.push(log[i]);
            else log[i] = '^';
        }
        this.rngSeen = end;
        const phase = this.ended ? 'terminal'
            : game.program_state?.command_boundary ? 'command' : 'prompt';
        // Livesnap move counters can exceed the signed 32-bit range.
        const turn = Math.max(game._moreMoves ?? game.moves ?? 0, 0);
        return { phase, turn, screen: decodeScreen(text, cursor), rng, animationFrames };
    }

    // What undo and redo report: the stored screen and turn of a history point.
    showHistoryPoint(point) {
        this.rawCount = '';
        return { phase: 'command', turn: point.turn, screen: point.screen, rng: [], animationFrames: [] };
    }

    // Only a completed move drops the redo tail. A cancelled # with a tail
    // seeks by zero to recover the pre-prompt screen. Without a tail the
    // post-cancel screen becomes the current point, even at position zero.
    settleCommandBoundary() {
        const observation = this.observe();
        if (observation.phase !== 'command') return observation;
        const { history } = this;
        const seek = hasHistorySeek(history.hasTail);
        const request = takeHistoryRequest();
        if (seek) return this.showHistoryPoint(history.seek(request.moves ?? 0));
        // Bind raw keys to the reached point. Undoing an options command
        // also restores its old preference, even when that disables undo.
        const { screen, turn } = observation;
        const point = {
            screen, turn,
            undoKey: game.iflags.undo === false ? null : game.Cmd.swap_yz ? CTRL_Y : CTRL_Z,
            numberPad: game.Cmd.num_pad,
        };
        if (request) history.join(point);
        else {
            history.commit(point);
            this.journal.length = this.storage?.position ?? 0;
        }
        this.rawCount = '';
        return observation;
    }

    // Match the raw boundary prefix, not the game's edited count. Once a
    // non-count key (including Backspace) reaches the game, later keys
    // belong to that reader until it returns to a command boundary.
    rawUndoMoves(code) {
        const count = this.rawCount;
        this.rawCount = null;
        if (count === null) return;
        const { undoKey, numberPad } = this.history.point;
        if (code === undoKey) {
            const digits = numberPad ? count.slice(1) : count;
            if (!digits) return 1; // bare undo or keypad n with no digits
            return Number(digits) || undefined; // all zeros pass the key through
        }
        const key = String.fromCharCode(code);
        if (numberPad && !count) {
            if (key === 'n') this.rawCount = key;
        } else if (/\d/.test(key)) this.rawCount = count + key;
    }

    async step(key) {
        if (liveSession !== this) throw new Error('phase2-adapter: this session is closed');
        const { history } = this;
        if (this.ended || String(key) === '')
            return history.live ? this.observe() : this.showHistoryPoint(history.point);
        const code = String(key).charCodeAt(0) & 0xff;
        const undoMoves = this.rawUndoMoves(code);
        // Restore on ^Z itself so the next move starts from the settled boundary.
        if (undoMoves) {
            const point = history.seek(-undoMoves);
            if (!history.live) await this.restoreCommandCheckpoint();
            return this.showHistoryPoint(point);
        }
        if (!history.live) await this.restoreCommandCheckpoint();
        // The first actual input ends the immediate re-export window.
        game._importedPresentation = null;
        if (game._importedMessageWindow) {
            game._importedMessageWindow = game._topl_show_only = null;
        }
        // UNDO.md "Undo conduct": bump reserved1 before the first key of a branching
        // move.  If that move turns out to be #undo/#redo or a cancelled '#' prompt,
        // seek discards this tentative change along with the prompt state.
        if (!history.pending && history.hasTail) game.u.uconduct.reserved1++;
        history.pending = true;
        // Normalize CR to LF so replays match NetHack's tty Enter handling.
        await this.advance(() => this.awaitedKey.resolve(code === 0x0d ? 0x0a : code));
        const observation = this.settleCommandBoundary();
        // After #undo/#redo, catch up now rather than on the next key, which
        // forward play would otherwise pay for.
        if (!history.live) await this.restoreCommandCheckpoint();
        return observation;
    }

    async exportLivesnap() {
        // Export reads the selected point without committing it or discarding redo.
        if (this.rawCount !== '') throw new Error('phase2-adapter: not at a command boundary');
        if (!this.history.live) await this.restoreCommandCheckpoint();
        const topLine = this.history.point.screen.cells[0].map(cell => cell.ch).join('').trimEnd();
        const record = (await loadLivesnap()).exportPortableSave(this.config, topLine);
        if (game._importedPresentation)
            record.game.parts.presentation = structuredClone(game._importedPresentation);
        if (game._importedMessageWindow)
            record.game.parts.presentation.messageWindow = structuredClone(game._importedMessageWindow);
        return record;
    }

    async close() {
        if (liveSession !== this) return;
        liveSession = null;
        await this.unwind();
        this.history.points.length = 0;
        this.history.frame = null;
        this.journal.length = 0;
        this.config = this.record = null;
        takeHistoryRequest();
        resetState();
        this.nhGame = this.display = this.storage = this.awaitedKey = this.atPrompt = null;
        // End the microtask chain so pending garbage collection can finish between games.
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

async function openSession(config, context, record, shouldThrow) {
    ({ NethackGame, moveloop_core, getRngLog } = await import('./js/jsmain.js'));
    await liveSession?.close();   // the port holds one game per module graph
    const session = liveSession = new Session(config, context.storage, record);
    await session.advance(() => session.launch(() => session.bootstrapGameAndImportLivesnap()));
    if (shouldThrow(session.crash)) throw session.crash;
    return { session, observation: session.settleCommandBoundary() };
}

export const createSession = (config, context = {}) =>
    openSession(config, context, null, err => err instanceof ExtensionError);

export async function importLivesnap(record, config = record?.config, context = {}) {
    (await loadLivesnap()).validatePortableSaveBeforeSessionClose(record, config);
    const bindings = record.game.parts.global.gameplayFlags.commandBindings ?? [];
    if (bindings.length) {
        const { txt2key } = await import('./js/options.js');
        const keys = new Set();
        for (const { key } of bindings) {
            const code = txt2key(key);
            // Portable spellings can alias one byte (^J and <enter>, for example).
            if (!/^(?:(?:M-)?(?:[ -~]|\^[!-~])|<(?:space|enter|esc|del)>)$/.test(key)
                || !code || keys.has(code))
                throw new Error('livesnap: invalid or duplicate command binding key');
            keys.add(code);
        }
    }
    return openSession(config, context, record, Boolean);
}
