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
import { ext_configure, ExtensionError, captureState, applyState, resetState, stateRoot } from './js/runtime.js';
import { UndoHistory, historyRequested, clearHistoryRequest, PHASE_COMMAND } from './js/undo.js';

const PHASE_PROMPT = 'prompt';
const PHASE_TERMINAL = 'terminal';
const ROWS = 24, COLS = 80, KIT_RUN_MIN = 5;
// The canonical PRNG log entries an observation reports (README, `rng`). The
// engine logs rn1 as its inner rn2, d(n,x) as one roll, and rne/rnl/rnz
// after their inner draws; display-only draws (rn2_on_display_rng) are
// never logged. Anything else in the log is a trace annotation.
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
const CSI = /\x1b\[([\d;]*)(.)/y;
const SGR_ATTR = { 1: 2, 4: 4, 7: 1 }; // bold, underline, inverse
// Pack the 16 ANSI colours and the default in the same numeric slot
// for both the per-row state and the cell cache. Expose 'default' on output.
const DEFAULT_COLOR = 16;
const BLANK_CELL = Object.freeze({ ch: ' ', color: 'default', attr: 0 });

// The port keeps the terminal as text: rows separated by '\n', SGR colour and
// attribute changes, ESC[nC to skip columns, and SO/SI around DECgraphics bytes.
// Decoded screens are immutable, so observations and history can share their rows.
const BLANK_ROW = Object.freeze(Array(COLS).fill(BLANK_CELL));
let decodedText, decodedScreen;
const rowCache = Array(ROWS);

// Animation frames repeatedly paint the same immutable glyph/style combinations.
const cellCache = new Map();
function styledCell(ch, color, attr) {
    if (ch === ' ' && color === DEFAULT_COLOR && !attr) return BLANK_CELL;
    const key = ch.codePointAt(0) * 256 + color * 8 + attr;
    let cell = cellCache.get(key);
    if (!cell) {
        if (cellCache.size === 4096) cellCache.clear();
        if (color === DEFAULT_COLOR) color = 'default';
        cellCache.set(key, cell = Object.freeze({ ch, color, attr }));
    }
    return cell;
}

function decodeRow(line, input) {
    if (!line) return { line, input, cells: BLANK_ROW, out: input };
    let color = input >>> 4;
    let attr = (input >>> 1) & 7, graphics = (input & 1) !== 0;
    const text = frameTextUtf8(line);
    const cells = Array(COLS).fill(BLANK_CELL);
    let col = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.codePointAt(i);
        if (c === 0x0e || c === 0x0f) {
            graphics = c === 0x0e;
            continue;
        }
        if (c === 0x1b) {
            CSI.lastIndex = i;
            const match = CSI.exec(text);
            if (match) {
                const [, params, final] = match;
                if (final === 'C') {
                    // The recorder writes five or more blanks as one skip, keeping their
                    // colour and attributes; a shorter skip passes over unpainted cells.
                    const end = Math.min(col + (Number(params) || 1), COLS);
                    if (end - col >= KIT_RUN_MIN) cells.fill(styledCell(' ', color, attr), col, end);
                    col = end;
                }
                else if (final === 'm') for (const s of params.split(';')) {
                    const code = Number(s); // An empty SGR parameter also means reset.
                    if (!code) { color = DEFAULT_COLOR; attr = 0; }
                    else if (code === 39) color = DEFAULT_COLOR;
                    else if (code >= 30 && code <= 37) color = code - 30;
                    else if (code >= 90 && code <= 97) color = code - 82;
                    else attr |= SGR_ATTR[code] ?? 0;
                }
                i = CSI.lastIndex - 1;
                continue;
            }
            // An incomplete escape occupies one cell like any other byte.
        }
        let shown = text[i];
        if (c > 0xffff) shown += text[++i];
        else if (graphics && c < 0x80) shown = DEC_TO_UNICODE[shown] ?? shown;
        if (col < COLS) cells[col] = styledCell(shown, color, attr);
        col++;
    }
    return { line, input, cells: Object.freeze(cells), out: (color << 4) | (attr << 1) | graphics };
}

// Attribute and graphics state can cross a newline. A cached row must
// match both its text and the state left by the preceding row.
function decodeCells(text) {
    const lines = text.split('\n'), cells = Array(ROWS);
    let state = DEFAULT_COLOR << 4;
    for (let r = 0; r < ROWS; r++) {
        const line = lines[r] ?? '';
        let row = rowCache[r];
        if (row?.line !== line || row.input !== state) {
            row = decodeRow(line, state);
            rowCache[r] = row;
        }
        cells[r] = row.cells;
        state = row.out;
    }
    return Object.freeze(cells);
}

function decodeScreen(text, cursor) {
    // The cursor can move without changing the grid, even beyond the last row.
    const row = cursor?.[1] | 0, col = cursor?.[0] | 0;
    const cached = text === decodedText ? decodedScreen : null;
    if (!cached || cached.cursor.row !== row || cached.cursor.col !== col) {
        const cells = cached?.cells ?? decodeCells(text);
        decodedScreen = Object.freeze({ cells, cursor: Object.freeze({ row, col, visible: true }) });
        decodedText = text;
    }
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
function journalUndoStorage(storage) {
    const journal = [];
    let position = 0;
    const write = method => (key, ...args) => {
        const previous = storage.getItem(key);
        storage[method](key, ...args);
        journal.length = position;
        position = journal.push([key, previous]);
    };
    // Crossing a write swaps the file with its saved value. Crossing it again
    // redoes it, without running gameplay or retaining a second file copy.
    const swap = index => {
        const entry = journal[index];
        const [key, previous] = entry;
        const current = storage.getItem(key);
        if (previous === null) storage.removeItem(key);
        else storage.setItem(key, previous);
        entry[1] = current;
    };
    return {
        getItem: key => storage.getItem(key),
        setItem: write('setItem'),
        removeItem: write('removeItem'),
        key: index => storage.key(index),
        get length() { return storage.length; },
        get position() { return position; },
        discardRedo() { journal.length = position; },
        clearJournal() { journal.length = 0; },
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
        this.storage = storage ? journalUndoStorage(storage) : null;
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
        const RESOLVE_LF_DURING_BOOTSTRAP = 10;
        const readKeyOrAbortOnUnwind = () => new Promise((resolve, reject) => {
            if (this.unwinding) return reject(new Error(END_OF_INPUT));
            if (this.building) return resolve(RESOLVE_LF_DURING_BOOTSTRAP);
            this.awaitedKey = { resolve, reject };
            this.parked();
        });
        display.readKey = readKeyOrAbortOnUnwind;
        // C emits tty input boundaries even when the fuzzer supplies the answer.
        display.readFuzzerKey = display.readKey;
        this.display = this.nhGame._pendingDisplay = display;
        // Even an imported session starts with zero moves. Its first
        // command observation becomes point zero, with the saved options.
        this.history = new UndoHistory(config.historyLimit);   // 1..250 moves, default 100
        this.rngSeen = 0;
        this.ended = false;
    }

    // Wait for the next input prompt or termination. Without a key, start
    // the game loop from the initial config or the selected checkpoint.
    async advance(code) {
        const parked = new Promise(resolve => { this.parked = resolve; });
        if (code === undefined) {
            this.running = this.play();
            // One termination handler per game loop, independent of key count.
            this.running.then(() => this.parked());
        } else {
            // NetHack's tty reads Enter as LF.
            this.awaitedKey.resolve(code === 0x0d ? 0x0a : code);
        }
        await parked;
        this.onFirstPrompt?.();
        this.onFirstPrompt = null;
    }

    async play() {
        try {
            const { history } = this;
            if (history.live) await this.bootstrap();
            else await moveloop_core(true);
            // The parser also enters here during a seek. Preserve the chosen
            // checkpoint until its first input wait has been restored.
            const captureUndoCheckpoint = () => {
                if (history.live) history.frame = { state: captureState(), onFirstPrompt: this.onFirstPrompt };
            };
            game._captureUndo = captureUndoCheckpoint;
            for (;;) {
                // Also guard the first command completed after a restore.
                // #undo, #redo, and a cancelled '#' with a redo tail seek immediately
                // without entering the next moveloop_core() (which could fire deferred
                // prompts like resume_wish before returning to parse()).
                if (history.live && history.requestedSeek !== null) {
                    game.program_state.command_boundary = true;
                    await this.display.readKey();
                }
                // A cancelled '#' without a redo tail joins the previous move.
                // Keep its post-cancel screen, but leave any deferred wish for
                // the next actual move, just as at an imported command boundary.
                await moveloop_core(false, history.live && historyRequested());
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
    async bootstrap() {
        this.building = !!this.record;
        await this.nhGame.start();
        if (!this.record) return;
        // The bootstrap game may restore and remove a save file that the exporting
        // game still had. An import leaves the supplied storage as it was given.
        if (this.storage?.position) { this.storage.seek(0); this.storage.discardRedo(); }
        const finishImport = await livesnap.importPortableSave(this.record);
        // Re-entry can repaint the map and status. Keep the supplied presentation
        // for an immediate re-export, with the pending message as displayed.
        // The first key sent to the engine releases these overrides.
        const importedPresentation = structuredClone(this.record.game.parts.presentation);
        game._importedPresentation = importedPresentation;
        // Restored message rows are already displayed. They owe no new more().
        const alreadyDisplayedMessage = game._pending_message;
        game._topl_show_only = alreadyDisplayedMessage;
        // restoreMessageHistory derives a nonempty line only from currentMessages.
        if (alreadyDisplayedMessage)
            importedPresentation.messageWindow.currentMessages = [alreadyDisplayedMessage];
        this.nhGame._beforeChargen = this.record = null;
        this.onFirstPrompt = () => {
            game._prevLevelFlushFrame = null;
            const screen = finishImport();
            const screens = this.nhGame._screens;
            if (screen !== undefined) screens[screens.length - 1] = screen.replace(/[\x80-\xff]/g, '\x1b[1C');
            this.rngSeen = getRngLog().length;
        };
        this.building = false;
        game._prevLevelFlushFrame = null;
        if (game._lastFlushFrame?.level !== game.level) game._lastFlushFrame = null;
        this.trimCapture(true);
    }

    // Abandon the game's call chain where it waits for a key.
    async unwindParser() {
        this.unwinding = true;
        this.awaitedKey?.reject(new Error(END_OF_INPUT));
        await this.running;
        this.unwinding = false;
    }

    // Retain only the latest captured screen/cursor (jsmain.js reads _cursors.at(-1))
    // so long sessions and repeated seeks do not retain every keystroke.
    // Imported games also discard the bootstrap's last frame.
    trimCapture(reset = false) {
        const { _screens, _cursors, _blankFrames, _animByStep } = this.nhGame;
        // Blank terminals have a cursor but no entry in _screens.
        const blank = _blankFrames.at(-1);
        const isBlank = !reset && blank?.at === _screens.length;
        // Drop earlier captures in place. On reset, discard the last one too.
        for (const list of [_screens, _cursors])
            list.splice(0, reset ? list.length : list.length - 1);
        _blankFrames.length = _animByStep.length = 0;
        if (isBlank) {
            _blankFrames.push({ at: _screens.length, cursor: blank.cursor });
            return { text: '', cursor: blank.cursor };
        }
        return { text: _screens.at(-1) ?? '', cursor: _cursors.at(-1) };
    }

    // The suspended parser still owns references into the old game. Let its
    // finally blocks run before applyState refills the shared roots. Keep
    // history.live false through re-entry so parse cannot replace the
    // checkpoint we just selected.
    async restoreCheckpoint() {
        const { state, onFirstPrompt } = this.history.point.frame;
        await this.unwindParser();
        applyState(state);
        this.onFirstPrompt = onFirstPrompt;
        await this.advance();
        clearHistoryRequest();
        this.rngSeen = getRngLog().length;
        this.trimCapture();
        this.history.live = true;
    }

    observe() {
        const animationFrames = this.nhGame._animByStep.flatMap(frames =>
            frames.map(({ screen, cursor }) => decodeScreen(screen, cursor)));
        const { text, cursor } = this.trimCapture();
        const log = getRngLog();
        const rng = [];
        const FILTERED_TRACE_MARKER = '^';
        // Deferred paging can run ahead of C's blocking more(). Report those
        // draws only after the page is dismissed (tty/topl.c:274).
        const deferredPagingBound = Math.min(log.length, game._moreRngMark ?? log.length);
        const end = Math.max(this.rngSeen, deferredPagingBound);
        // Discard trace payloads after observation; keep canonical calls for direct readers.
        for (let i = this.rngSeen; i < end; i++) {
            if (RNG_CALL.test(log[i])) rng.push(log[i]);
            else log[i] = FILTERED_TRACE_MARKER;
        }
        this.rngSeen = end;
        // 'terminal' once nh_terminate() has fired (no further input).
        // 'command'  while the parser is parked for the first key of a
        //            new command (readchar_core clears command_boundary
        //            as soon as it reads that key).
        // 'prompt'   mid-command: menu, yn, count prompt, getlin, --More--.
        const phase = this.ended ? PHASE_TERMINAL
            : game.program_state?.command_boundary ? PHASE_COMMAND : PHASE_PROMPT;
        // Livesnap move counters can exceed the signed 32-bit range.
        const turn = Math.max(game._moreMoves ?? game.moves ?? 0, 0);
        return { phase, turn, screen: decodeScreen(text, cursor), rng, animationFrames };
    }

    async step(key) {
        if (liveSession !== this) throw new Error('phase2-adapter: this session is closed');
        const { history } = this;
        // Once the game reaches phase 'terminal', keys (^Z included) do nothing.
        if (this.ended || String(key) === '') return this.observe();
        const code = String(key).charCodeAt(0) & 0xff;
        // ^Z (or ^Y with number_pad:-1) at a boundary, with any count typed
        // before it, undoes without reaching the game.
        const undoMoves = history.rawUndoMoves(code);
        let observation;
        if (undoMoves) {
            observation = history.seek(-undoMoves);
        } else {
            // The first key delivered to the game ends immediate re-export.
            if (game._importedPresentation?.messageWindow) game._topl_show_only = null;
            game._importedPresentation = null;
            history.beforeGameKey();
            await this.advance(code);
            observation = history.settle(this.observe(), this.storage);
        }
        // Both raw and extended seeks finish here. Restore before returning
        // so the next step or export always starts with a live parser.
        if (!history.live) await this.restoreCheckpoint();
        return observation;
    }

    async exportLivesnap() {
        // Export reads the selected point without committing it or discarding redo.
        if (!this.history.atCommandBoundary) throw new Error('phase2-adapter: not at a command boundary');
        const topLine = this.history.point.screen.cells[0].map(cell => cell.ch).join('').trimEnd();
        const record = (await loadLivesnap()).exportPortableSave(this.config, topLine);
        if (game._importedPresentation)
            record.game.parts.presentation = structuredClone(game._importedPresentation);
        return record;
    }

    // Leave no module-level state behind: the next createSession or
    // importLivesnap in this process starts from the pristine game roots.
    async close() {
        if (liveSession !== this) return;
        liveSession = null;
        await this.unwindParser();
        this.history.points.length = 0;
        this.history.frame = null;
        this.storage?.clearJournal();
        this.config = this.record = null;
        clearHistoryRequest();
        resetState();
        this.nhGame = this.display = this.storage = this.awaitedKey = this.onFirstPrompt = null;
        // End the microtask chain so pending garbage collection can finish between games.
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

async function openSession(config, context, record = null) {
    ({ NethackGame, moveloop_core, getRngLog } = await import('./js/jsmain.js'));
    await liveSession?.close();   // the port holds one game per module graph
    const session = liveSession = new Session(config, context.storage, record);
    await session.advance();
    // Fresh games can report a terminal screen for a port failure. An
    // import must complete before we can expose the saved game.
    if (record ? session.crash : session.crash instanceof ExtensionError) throw session.crash;
    return { session, observation: session.history.settle(session.observe(), session.storage) };
}

export const createSession = (config, context = {}) =>
    openSession(config, context);

// Refuse an incompatible record before closing the live session: each of
// its config.jsModules must be configured, in the same order and with the
// same bytes (modules it leaves out stay listed but disabled), and its other
// launch settings must match (config.historyLimit is never saved).
export async function importLivesnap(record, config = record?.config, context = {}) {
    (await loadLivesnap()).validatePortableSaveBeforeSessionClose(record, config);
    return openSession(config, context, record);
}
