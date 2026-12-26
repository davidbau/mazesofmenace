let NethackGame, moveloop_core, getRngLog;
import { game } from './js/gstate.js';
import { GameDisplay } from './js/game_display.js';
import { frameTextUtf8 } from './js/frame_utf8.js';
import { DEC_TO_UNICODE } from './js/terminal.js';
let livesnap;
const loadLivesnap = async () => livesnap ??= await import('./js/livesnap.js');
import { ext_configure, ExtensionError, resetState, stateRoot } from './js/runtime.js';
import { UndoHistory, historyRequested, clearHistoryRequest } from './js/undo.js';

let liveSession = null;

export const createSession = (config, context = {}) =>
    openSession(config, context);

export async function importLivesnap(record, config, context = {}) {
    config ??= record?.config;
    (await loadLivesnap()).preflightEnvelopeAndConfigBeforeClose(record, config);
    const { session, observation } = await openSession(config, context, record);
    return { session, observation: { ...observation, rng: [], animationFrames: [] } };
}

async function openSession(config, context, record = null) {
    ({ NethackGame, moveloop_core, getRngLog } = await import('./js/jsmain.js'));
    await liveSession?.close();
    const session = liveSession = new Session(config, context.storage, record);
    await session.advance();
    if (record ? session.crash : session.crash instanceof ExtensionError) throw session.crash;
    return { session, observation: session.history.settle(session.observe(), session.storage) };
}

const ROWS = 24, COLS = 80, MIN_FILLED_SKIP_COLS = 5;
const CSI = /\x1b\[([\d;]*)(.)/y;
const SGR_RESET_ALL = 0, SGR_DEFAULT_FG = 39;
const SGR_ATTR = { 1: 2, 4: 4, 7: 1 };
const DEFAULT_COLOR = 16;
const BLANK_CELL = Object.freeze({ ch: ' ', color: 'default', attr: 0 });
const BLANK_ROW = Object.freeze(Array(COLS).fill(BLANK_CELL));

function styledCell(ch, color, attr) {
    if (ch === ' ' && color === DEFAULT_COLOR && !attr) return BLANK_CELL;
    if (color === DEFAULT_COLOR) color = 'default';
    return Object.freeze({ ch, color, attr });
}

function decodeRow(line, startStyle) {
    const carryStyleAcrossEmptyRow = startStyle;
    if (!line) return { cells: BLANK_ROW, endStyle: carryStyleAcrossEmptyRow };
    let { color, attr, graphics } = startStyle;
    const text = frameTextUtf8(line);
    const cells = Array(COLS).fill(BLANK_CELL);
    let col = 0;
    for (let i = 0; i < text.length; i++) {
        const codePoint = text.codePointAt(i);
        if (codePoint === 0x0e || codePoint === 0x0f) {
            graphics = codePoint === 0x0e;
            continue;
        }
        if (codePoint === 0x1b) {
            CSI.lastIndex = i;
            const match = CSI.exec(text);
            if (match) {
                const [, params, final] = match;
                if (final === 'C') {
                    const advanceCols = Number(params) || 1;
                    const clampedEnd = Math.min(col + advanceCols, COLS);
                    const filledSkippedCols = clampedEnd - col;
                    if (filledSkippedCols >= MIN_FILLED_SKIP_COLS) cells.fill(styledCell(' ', color, attr), col, clampedEnd);
                    col = clampedEnd;
                } else if (final === 'm') for (const independentCodeText of params.split(';')) {
                    const code = Number(independentCodeText);
                    const onlyZeroResetsAttr = code === SGR_RESET_ALL;
                    if (onlyZeroResetsAttr) { color = DEFAULT_COLOR; attr = 0; }
                    else if (code === SGR_DEFAULT_FG) color = DEFAULT_COLOR;
                    else if (code >= 30 && code <= 37) color = code - 30;
                    else if (code >= 90 && code <= 97) color = code - 82;
                    else attr |= SGR_ATTR[code] ?? 0;
                }
                i = CSI.lastIndex - 1;
                continue;
            }
        }
        let shown = text[i];
        if (codePoint > 0xffff) shown += text[++i];
        else if (graphics && codePoint < 0x80) shown = DEC_TO_UNICODE[shown] ?? shown;
        if (col < COLS) cells[col] = styledCell(shown, color, attr);
        col++;
    }
    const endStyle = (color !== startStyle.color || attr !== startStyle.attr || graphics !== startStyle.graphics)
        ? { color, attr, graphics } : startStyle;
    return { cells: Object.freeze(cells), endStyle };
}

const PLAIN_STYLE = { color: DEFAULT_COLOR, attr: 0, graphics: false };
const previousRows = [];

function decodeScreen(text, cursor) {
    const lines = text.split('\n'), cells = Array(ROWS);
    let rowStyle = PLAIN_STYLE;
    for (let r = 0; r < ROWS; r++) {
        const line = lines[r] ?? '';
        let cached = previousRows[r];
        if (cached?.line !== line || cached.startStyle !== rowStyle) {
            const decoded = decodeRow(line, rowStyle);
            cached = previousRows[r] = { line, startStyle: rowStyle, cells: decoded.cells, endStyle: decoded.endStyle };
        }
        cells[r] = cached.cells;
        rowStyle = cached.endStyle;
    }
    const row = cursor?.[1] | 0, col = cursor?.[0] | 0;
    return Object.freeze({ cells: Object.freeze(cells), cursor: Object.freeze({ row, col, visible: true }) });
}

class Session {
    async step(key) {
        if (liveSession !== this) throw new Error('phase2-adapter: this session is closed');
        const { history } = this;
        if (this.ended || String(key) === '') return this.observe();
        const firstCharLowByte = String(key).charCodeAt(0) & 0xff;
        const undoMoves = history.rawUndoMoves(firstCharLowByte);
        let observation;
        if (undoMoves) {
            observation = history.seek(-undoMoves);
        } else {
            if (game._importedPresentation?.messageWindow) game._topl_show_only = null;
            game._importedPresentation = null;
            history.beforeGameKey();
            await this.advance(firstCharLowByte);
            observation = history.settle(this.observe(), this.storage);
        }
        if (!history.live) await this.restoreCheckpoint();
        return observation;
    }

    async exportLivesnap() {
        if (!this.history.atCommandBoundary) throw new Error('phase2-adapter: not at a command boundary');
        const topLine = this.history.point.screen.cells[0].map(cell => cell.ch).join('').trimEnd();
        const record = (await loadLivesnap()).exportPortableSave(this.config, topLine);
        if (game._importedPresentation)
            record.game.parts.presentation = structuredClone(game._importedPresentation);
        return record;
    }

    async play() {
        try {
            const { history } = this;
            if (history.live) await this.bootstrap();
            else await moveloop_core(true);
            game._captureUndo = () => {
                history.captureFullGameSnapshot(this.finishImportAtPrompt);
            };
            for (;;) {
                if (history.live && history.requestedSeek !== null) {
                    game.program_state.command_boundary = true;
                    await this.display.readKey();
                }
                await moveloop_core(false, history.live && historyRequested());
            }
        } catch (error) {
            const expected = this.unwinding || String(error?.message).startsWith('nh_terminate: ');
            const crashThrownOnlyDuringOpenSession = !expected;
            if (crashThrownOnlyDuringOpenSession) this.crash = error;
        }
        this.ended = !this.unwinding;
    }

    observe() {
        const animationFrames = this.nhGame._animByStep.flatMap(frames =>
            frames.map(({ screen, cursor }) => decodeScreen(screen, cursor)));
        const { text, cursor } = this.trimCapture();
        const log = getRngLog();
        const rng = [];
        const end = Math.max(this.rngSeen, Math.min(log.length, game._moreRngMark ?? log.length));
        for (let i = this.rngSeen; i < end; i++) {
            if (GAMEPLAY_RNG_CALL.test(log[i])) rng.push(log[i]);
            else log[i] = '^';
        }
        this.rngSeen = end;
        const phase = this.ended ? 'terminal'
            : game.program_state?.command_boundary ? 'command' : 'prompt';
        const turn = Math.max(game._moreMoves ?? game.moves ?? 0, 0);
        return { phase, turn, screen: decodeScreen(text, cursor), rng, animationFrames };
    }

    async restoreCheckpoint() {
        await this.unwindParser();
        this.finishImportAtPrompt = this.history.restoreFullGameSnapshot();
        await this.advance();
        clearHistoryRequest();
        this.rngSeen = getRngLog().length;
        this.trimCapture();
        this.history.live = true;
    }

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
        this.nhGame = this.display = this.storage = this.awaitedKey = this.finishImportAtPrompt = null;
        await new Promise(resolve => setTimeout(resolve, 0));
    }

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
        this.nhGame._captureRngSlices = false;
        const display = new GameDisplay(null);
        display.readKey = () => new Promise((resolve, reject) => {
            if (this.unwinding) return reject(new Error(END_OF_INPUT));
            if (this.building) return resolve(10);
            this.awaitedKey = { resolve, reject };
            this.parked();
        });
        display.readFuzzerKey = display.readKey;
        this.display = this.nhGame._pendingDisplay = display;
        const freshUndoHistoryWithoutPriorPoints = new UndoHistory(config.historyLimit);
        this.history = freshUndoHistoryWithoutPriorPoints;
        this.rngSeen = 0;
        this.ended = false;
    }

    async advance(code) {
        const parked = new Promise(resolve => { this.parked = resolve; });
        if (code === undefined) {
            this.running = this.play();
            this.running.then(() => this.parked());
        } else {
            this.awaitedKey.resolve(code === 0x0d ? 0x0a : code);
        }
        await parked;
        this.finishImportAtPrompt?.();
        this.finishImportAtPrompt = null;
    }

    async bootstrap() {
        this.building = !!this.record;
        await this.nhGame.start();
        if (!this.record) return;
        if (this.storage?.position) { this.storage.seek(0); this.storage.discardRedo(); }
        const finishImport = await livesnap.importPortableSave(this.record);
        const presentation = structuredClone(this.record.game.parts.presentation);
        game._importedPresentation = presentation;
        game._topl_show_only = game._pending_message;
        if (game._pending_message)
            presentation.messageWindow.currentMessages = [game._pending_message];
        this.nhGame._beforeChargen = this.record = null;
        this.finishImportAtPrompt = () => {
            game._prevLevelFlushFrame = null;
            const screen = finishImport();
            const screens = this.nhGame._screens;
            if (screen !== undefined) screens[screens.length - 1] = screen.replace(/[\x80-\xff]/g, '\x1b[1C');
            if (game._rawCursorFrozen)
                this.nhGame._cursors[this.nhGame._cursors.length - 1] = game._rawCursorFrozen.slice();
            this.rngSeen = getRngLog().length;
        };
        this.building = false;
        game._prevLevelFlushFrame = null;
        if (game._lastFlushFrame?.level !== game.level) game._lastFlushFrame = null;
        this.trimCapture(true);
    }

    async unwindParser() {
        this.unwinding = true;
        this.awaitedKey?.reject(new Error(END_OF_INPUT));
        await this.running;
        this.unwinding = false;
    }

    trimCapture(reset = false) {
        const { _screens, _cursors, _blankFrames, _animByStep } = this.nhGame;
        const blank = _blankFrames.at(-1);
        const isBlank = !reset && blank?.at === _screens.length;
        for (const list of [_screens, _cursors])
            list.splice(0, reset ? list.length : list.length - 1);
        _blankFrames.length = _animByStep.length = 0;
        if (isBlank) {
            _blankFrames.push({ at: _screens.length, cursor: blank.cursor });
            return { text: '', cursor: blank.cursor };
        }
        return { text: _screens.at(-1) ?? '', cursor: _cursors.at(-1) };
    }
}

const GAMEPLAY_RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
const END_OF_INPUT = 'Input queue empty';

stateRoot(() => liveSession && {
    keysRead: liveSession.nhGame._nhgetchCount,
    rngLogIndex: liveSession.nhGame._lastRngIdx,
    storagePosition: liveSession.storage?.position ?? 0,
}, saved => {
    if (!saved || !liveSession) return;
    liveSession.nhGame._nhgetchCount = saved.keysRead;
    liveSession.nhGame._lastRngIdx = saved.rngLogIndex;
    liveSession.storage?.seek(saved.storagePosition);
});

function journalUndoStorage(storage) {
    const journal = [];
    let position = 0;
    const write = method => (key, ...args) => {
        const previous = storage.getItem(key);
        storage[method](key, ...args);
        journal.length = position;
        position = journal.push([key, previous]);
    };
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
