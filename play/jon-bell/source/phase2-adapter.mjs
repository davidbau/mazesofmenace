// phase2-adapter.mjs — Phase II judge entry point and feature map (phase2/README.md).
// Exports: createSession(config, context?) -> { session, observation }; importLivesnap(record, config?, context?).
//
// ── Execution Model & Session Isolation ─────────────────────────────────────
//   Async park-and-resume chain: begin() -> for (;;) moveloop_core().  display.readKey() parks
//   `awaitedKey` / fires `parked()`; step(key) resolves it and returns:
//     - phase (observe()): 'terminal' if ended; 'command' if game.program_state.command_boundary
//       (js/cmd.js parse() / cleared in readchar_core(); also set in play() before readKey() on
//       #undo/#redo/cancelled-'#' seeks); else 'prompt'.
//     - screen (decodeScreen/decodeCells/decodeRow): per-row cached VT100/ANSI -> 24x80 frozen
//       { ch, color, attr } + cursor (visible: true); SO/SI (0x0e/0x0f) DEC_GRAPHICS
//       (0x5f..0x7e), CSI C, inline CSI m SGR (0/39, 30..37->0..7, 90..97->8..15, 1=2/4=4/7=1);
//       styled blanks keep their colour and attributes, as the judge's reference screens do.
//     - rng & animationFrames (observe()): decode _animByStep, then trimCapture() (_screens/_cursors
//       to 1, clear _animByStep/_rngSlices); filter getRngLog() (js/rng.js) from rngSeen without slice,
//       compacting diagnostic payloads while keeping canonical calls for direct readers.
//   Clock: env { NETHACK_FIXED_DATETIME: config.datetime, tzOffset: config.tzOffset ?? 0 } ->
//     js/calendar.js getnow() (+ js/display.js session_tz_seconds()) -> u.ubirthday.
//   Isolation: openSession() (createSession/importLivesnap) closes `liveSession` via unwind();
//     close() releases the game and module roots, then yields for pending garbage collection.
//     js/jsmain.js start() calls js/state.js resetState(); js/ext_host.js ext_load() calls
//     ext_build_types() -> ext_forget_types() (js/ext_types.js) whenever loaded.length || typesBuilt.
//
// ── Feature Map 1: Livesnap (phase2/state/FIELDS.md & phase2/README.md) ─────
//   Core: js/livesnap.js (orchestration), js/livesnap_codecs.js (encode/decode walkers, schema-driven
//   mapped()/schemaCodec()/schemaChoice/enumOf/bitNames/extended/ref/nativeText), js/livesnap_fields.js
//   (declarative tables; `lazy` breaks forward-ref cycles).
//   Adapter flow (phase2-adapter.mjs):
//     - Export (exportLivesnap()): requires count === '', runs restoreCommandCheckpoint() if !history.live, reads
//       trimmed row 0 (`topLine`) from cached `history.point.screen.cells[0]`, calls exportPortableSave().
//     - Validation (importLivesnap()): validatePortableSaveBeforeSessionClose(record, config) BEFORE openSession() closes
//       liveSession (format, 5.0.*, !boundaryReseeding, CONFIG_KEYS w/ tzOffset??0, ignores
//       historyLimit, !jsModules:[], ordered byte-identical modules, modules.v1, nextLightSource).
//     - Bootstrap (Session/begin()): playChargen: !record, beforeChargen: prepareSavedCharacterWithoutPrompts() (role/race/
//       initialGender/name/alignment, tutorial_set_in_config, game.ext.enabled; rc-only legacy/pettype
//       from nethackrc); `building=true` auto-Enter (10). After importPortableSave(), clears _prevLevelFlushFrame,
//       stale _lastFlushFrame, _screens/_cursors/_blankFrames/_animByStep/_rngSlices, storing `installRng`
//       on `atPrompt`. advance() runs `atPrompt()` after moveloop_core() parks (^P recall, coreCtx/dispCtx,
//       tty.v1 paint/fields/options/buffer/_r1wipe/screen or !tty _blPctSlots mirror, _screens[last], rngSeen).
//     - Loop guards: importPortableSave() sets context.move=0, resumed_at_prompt=true, _ff_sanity_done=true;
//       js/allmain.js faithful_input_redraw() skips redraw & moveloop_core_impl() skips resume_wish.
//   Key paired export <-> import paths in js/livesnap.js:
//     - Defaults: portableSaveDefaults(value, node, restoreOmittedDefaults) + resolveSchemaReference()/matchesSchemaUnionArm()/learnModuleDefaultTypes()/moduleLikeTypes.
//     - Ownership/order: collectActiveAndStoredLevels() (LEVEL_PIECES + levelStore) <-> importPortableSave() levelStore swap;
//       assignObjectSavePart()/assignMonsterSavePart() -> ctx.partOf (global: invent, gmst_invent, migrating_objs/mons,
//       mydogs, billobjs; level: fmon, fobj, buriedobjlist); `batches` (current first, numeric ledger)
//       for billObjects/timers/lights vs `manifest.levels` (lexicographic levelId sort).
//     - Envelope/extensions: exportPortableSave() (_livesnapGameId, historyEnabled), unbox() <-> importPortableSave()
//       nativeText sidecar, modulesExtension() <-> ext_restore(), WIZARD_OPTIONS (wizard-options.v1),
//       TTY_EXTENSION (tty.v1: screen, unwrappedMessages, ttyField-rebased TTY_FIELDS, TTY_OPTIONS, paint,
//       buffer, r1wipe via r1WipeWire). Reference regexes: `ctx.referencePatterns = !tty.v1` ->
//       js/livesnap_fields.js compilePattern() -> js/posixregex.js regcomp(p, glibc) GNU ERE.
//     - RNG: globalDocument() emits core, display, reserved rng.lua (isaac64_init(seedBytes));
//       importPortableSave() restores only coreCtx/dispCtx in installRng (ignores rng.lua).
//     - Map/presentation: compressMapColumns() (drops constant MapColumns) & presentationDocument()
//       (messageWindow, drawnGlyphs via js/display.js capture_painted_frame()/displayed_glyph_descriptor(),
//       statusTimeShown via js/botl.js _botlPaintedMoves); importPortableSave() preserves mspotted/meverseen/
//       dknown/erevealed/bc_felt across docrt() (temp zeroing polyDead uhp === -1), skips unchanged
//       reset_customsymbols()/reset_customcolors(), re-runs importKnowledge(), runs restoreMapMemoryAndDrawnGlyphs()
//       (shared with restoreLevelOrderingAndOccupancy(x0=0); drawGlyph() -> showGlyph() under in_docrt, skipping ext_mon)
//       and showStatusTime() (swaps moves around timebot()).
//     - Subsystems: generatedDungeonState()/restoreDungeonMetadata() (themedRoomsAlignmentOrder, branchOrder, generatedLevels,
//       _level_custom, _mapseen_entries); knowledgeState()/importKnowledge()/eggKnowledge()/vitalityState()/
//       restoreVitality(); staticOverlays()/restoreObjectDefinitionsAndAppearances() (+ js/o_init.js); tutorialSuspensionState()/
//       suspendedRealGame()/restoreTutorialSuspension() (+ js/worn.js, js/nhlua.js); scriptState() (CALLBACKS/
//       TUTORIAL_FUNCTIONS + js/nhlua.js nhl_callback + js/nhlib.js quest_text_loaded); exportMessageHistory()/
//       normalizeMessageHistoryText()/restoreMessageHistory() (_ckptToplSlot, _getlin_hist, js/display.js topline_started);
//       exportLevelEntitiesAndOrdering()/restoreLevelOrderingAndOccupancy() (SUBROOM_BASE=41, piles vs floorObjects, stasis_until +/- omoves,
//       reversed engravings & traps, mapDescriptions(), waterLevel + js/mkmaze.js |0 velocities);
//       importWorms() (+ js/worm.js); regions (+ js/region.js); restoreTimerQueueAndLightSourceOrder() (+ js/light.js).
//     - Derivations: role_init()+pl_character, game.uball/uchain, u.uprops[0].extrinsic, resume_wish->term_gone,
//       tux_penalty, prize nomerge, _mapRemoved (MON_LIMBO|MON_DETACH & usteed), purge_monsters,
//       pending_terrain_effects, youmonst, adj_erinys (js/mon.js), align_shift_cache (js/makemon.js),
//       bubbles_up/bubbles_state (js/mkmaze.js), oracle_keys (js/rumors.js); js/livesnap_fields.js
//       (HERO/IDENTITY/TIME/PLAYER/GAMEPLAY_FLAGS/MONSTER/OBJECT/mapCell/glyph/ROOM/TRAP/ENGRAVING/TIMER/
//       lightSource/region/COMMAND_CONTEXT/HISTORY `held()` statics in eat/mthrowu/uhitm/zap/mon/nhlua/DISPLAY_OPTIONS).
//
// ── Feature Map 2: JavaScript Extension API (phase2/extensions/API.md) ──────
//   Core: js/ext_host.js (lifecycle, validation, branch, hooks, state/restore), js/ext_api.js
//   (OPERATIONS, Proxy api, views, des/map/monster ops), js/ext_types.js (types), js/ext_permute.js.
//   Lifecycle, loading & selection:
//     - Selection: ext_configure() (0 JS/0 RNG), ext_new_game() (defaultEnabled), ext_mods_option()
//       (js/options.js OPTIONS=mods:), ext_selector_accept() (js/chargen_ui.js '?'/extSelector(), colorMarker),
//       all via select() (<=1 per replaced branch, stored in listing order).
//     - Loading: ext_load() (js/jsmain.js after chargen or before dorecover(); throws ExtensionError if
//       saved id missing): check_api_uses() vs ext_provides() (+ guard_api Proxy), module_url() percent-encoded
//       data: URLs (blocks escapes, cycles, import()), install(api), validate definition/levels/notices, ext_build_types().
//   Custom types (js/ext_types.js):
//     - Objects: reuse `like` otyp + `obj.mod_id` (js/mkobj.js game.ext.making), read via ext_obj()/Is_box()/Is_container().
//     - Monsters: appended >= NUMMONS (383) across MONSTER_COLUMNS (G_NOGEN, ~G_GENO, mstrength); drawn
//       with `like` glyph + `mcolor` in js/display.js (_mon_mcolor/_render_monster_glyph/show_detected_monster_glyph).
//     - Artifacts: appended to objnam.js ARTILIST (>NROFARTIFACTS) + ARTI_NOGEN. Bones blocked in js/bones.js can_make_bones().
//   Branch & object features:
//     - Sokoban/builders: ext_dungeon_table() (js/dungeon_rng.js, omits nlevels/bonetag), ext_level_id()
//       (`levels[levels.length - dlevel]`), ext_builder() (js/sp_lev.js loadLuaFile), api.des.*/to_lua()/des() (js/ext_api.js).
//     - `fixed`: js/pickup.js (lift_object, autopick_testobj), js/mon.js (can_carry, meatobj).
//     - `holds: false`: js/pickup.js (in_container, tip_target_candidate), js/cmd.js, js/objnam.js (doname_base), js/ext_api.js (monster.stow).
//     - `identified: true` & `#force`: js/do_name.js (oname preserving bknown), js/objnam.js (obj_is_pname), js/lock.js (forcelock/breakchestlock).
//     - Kept artifacts: js/ext_api.js (consume sets NO_ORIGIN in _artiexist; createObject checks is_kept).
//     - `floatState` (ext_float_at): js/hack.js (pooleffects, domove_core), js/dothrow.js (hurtle_step), js/ext_api.js (setStructure, teleport), js/do.js (transfer_landing).
//     - `stashState` (ext_stashes): js/do.js (goto_level/cant_go_back endgame retention), js/end.js (really_done identify/score, disclose).
//     - `map.reflect`/`reflectionState`: js/ext_api.js (game.ext.reflect), js/display.js (show_reflection via _glyph_attr, newsym, _flush_screen_repaint), js/do.js (clears after level_leave), js/ext_host.js (ext_restore).
//     - `map_description`/`setDescription`: js/ext_api.js (level.mapdesc), js/display.js (map_landmark, show_glyph_cell resolved), js/cmd.js (_do_look_lookat/NOT_MAP_SYMBOLS), js/ext_permute.js (animate hides mapdesc & reflect, restores remembered_glyph outside footprints; commit shifts keys).
//     - `permuteRectangles`: js/ext_permute.js (check_arguments, structures refusal: split_room/split_arrival/split_trap/split_pit/split_worm/split_drawbridge, frame_offsets, animate, commit).
//     - `transfer`/`monster.transfer`: js/ext_api.js, js/do.js (deferred_goto/transfer_landing/enexto_out), js/dog.js (migrate_to_level/migrating_mons).
//     - UI: #version js/version.js (doextversion), '?' js/pager.js (ext_notices), #conduct js/insight.js (show_conduct), waterNames js/pager.js (waterbody_name), killer js/end.js.
//   Event hooks (`ext_hook`/`HOOK_STOP_RULES` in js/ext_host.js — listing+reg order, hookCache, cloneData, 4 stop rules, sync undefined if none):
//     - cmd_before: js/cmd.js can_do_extcmd()            | hero_step / hero_bump: js/hack.js domove_core()
//     - hero_kick: js/dokick.js dokick()                 | hero_climb: js/do.js doup()
//     - pick_lock: js/lock.js pick_lock() (ext_pick_lock)| pickup: js/cmd.js _pickup_lift_list()
//     - monster_lifesave/killed: js/mon.js               | monster_action/attack_hero: monmove.js/mhitu.js
//     - object_used: js/invent.js ext_object_used()      | chat: js/sounds.js
//     - level_leave/level_travel: js/do.js goto_level()  | end_turn: js/allmain.js end_turn_callbacks()
//     - door_message: ext_door()/ext_door_message() (js/ext_host.js) + js/pline.js _pline() (one-shot; box locks x=undefined)
//     - attack_monster / hero_attack_monster: ext_attack_refused() (js/ext_host.js; 9 combat files)
//
// ── Feature Map 3: Undo and Redo (phase2/UNDO.md) ───────────────────────────
//   Core: js/undo.js retains one independent frame per command boundary.
//     - js/cmd.js parse_input() captures after flush_screen, before nhgetch's
//       housekeeping. js/allmain.js saves the command tail's level/message/study
//       context; moveloop_core(true) resumes that tail without running a world turn.
//     - restoreCommandCheckpoint() unwinds the old stack, applyState() installs the boundary, and
//       re-enters parse_input(). Imported frame 0 also repeats its atPrompt callback
//       to install the saved RNG after input housekeeping. No gameplay is replayed.
//     - ^Z/^Y and counts: undoMoves() intercepts at a boundary; #undo/#redo and
//       cancelled '#' use requestHistory()/takeHistoryRequest(). seek() returns the
//       cached screen/turn with empty RNG/animation lists and preserves the redo tail.
//     - Branching increments conduct before the replacement command. Each frame
//       contains the conduct at its boundary, so undo/redo restores it directly.
//     - state.js shares immutable paint/tables, unchanged scalar arrays, map cells,
//       and untouched stored levels; applyState always keeps mutable data independent.
//     - Storage rollback: journalUndoStorage() wraps context.storage with a stateRoot() for journal.length -> storage.takeBack().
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

// decodeRow() unpacks (color<<4 | attr<<1 | graphics), converts high bytes via frameTextUtf8(),
// toggles DECgraphics on 0x0e (SO) / 0x0f (SI), using the shared terminal glyph table,
// skips columns on CSI C, maps CSI m SGR codes inline (0 reset, 39 default color, 30..37 -> 0..7,
// 90..97 -> 8..15, SGR_ATTR 1=bold/2, 4=ul/4, 7=inv/1).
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

// The host's storage with every write journalUndoStorage as [key, value replaced].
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
        this.count = null;       // keys typed at a command boundary so far, while they form a count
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

    // Start the game's call chain: `begin`, then moveloop_core() for ever.
    // Between two moveloop_core() calls no game code is running, which is where
    // the history takes its state frames.
    launch(begin) {
        this.running = this.play(begin);
        // Wake the current advance on termination without retaining a handler for every key.
        this.running.then(() => this.parked());
    }

    async play(begin) {
        try {
            await begin();
            game._captureUndo = () => {
                if (this.history.live) this.history.frame = { state: captureState(), atPrompt: this.atPrompt };
            };
            for (;;) {
                // Also guard the command completed by begin() after a restore.
                // #undo, #redo, and a cancelled '#' with a redo tail seek immediately
                // without entering the next moveloop_core() (which could fire deferred
                // prompts like resume_wish before returning to parse()).
                if (this.history.live && hasHistorySeek(this.history.hasTail)) {
                    game.program_state.command_boundary = true;
                    await this.display.readKey();
                }
                // A cancelled '#' without a redo tail joins the previous move.
                // Keep its post-cancel screen, but leave any deferred wish for
                // the next actual move, just as at an imported command boundary.
                await moveloop_core(false, this.history.live && hasHistorySeek(true));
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
    async bootstrapGameAndImportLivesnap() {
        this.building = !!this.record;
        await this.nhGame.start();
        if (!this.record) return;
        const installRng = await livesnap.importPortableSave(this.record);
        // Redraw rebuilds internal buffers; presentation stays as delivered until input.
        game._importedPresentation = structuredClone(this.record.game.parts.presentation);
        // Restored message rows are already displayed; they owe no new more().
        const messageWindow = this.record.game.parts.presentation?.messageWindow;
        game._importedMessageWindow = game._pending_message ? { ...messageWindow,
            currentMessages: [game._pending_message.replace(/ +(?=\n|$)/g, '')] } : messageWindow;
        game._topl_show_only = game._pending_message;
        this.nhGame._beforeChargen = this.record = null;
        this.atPrompt = () => {
            game._prevLevelFlushFrame = null;
            const screen = installRng();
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
    // so long sessions and restoreCommandCheckpoint() replays do not pile up per-keystroke frames.
    trimCapture() {
        const g = this.nhGame, blank = g._blankFrames.at(-1), isBlank = blank?.at === g._screens.length;
        for (const k of ['_screens', '_cursors']) if (g[k].length > 1) { g[k][0] = g[k].at(-1); g[k].length = 1; }
        g._blankFrames.length = g._animByStep.length = g._rngSlices.length = 0;
        if (isBlank) g._blankFrames.push({ at: g._screens.length, cursor: blank.cursor });
    }

    // Restore the exact parser checkpoint, then repeat only input housekeeping.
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
    showUndoRedoBoundary(point) {
        this.count = '';
        return { phase: 'command', turn: point.turn, screen: point.screen, rng: [], animationFrames: [] };
    }

    // The game has stopped.  At a command boundary the keys typed since the last
    // one are filed (UNDO.md): #undo, #redo and a cancelled '#' prompt leave a
    // request and are not moves; anything else is.
    recordCommandBoundaryOrSeekHistory() {
        const observation = this.observe();
        if (observation.phase !== 'command') return observation;
        const { history } = this;
        const request = takeHistoryRequest();
        if (request && (request.moves !== undefined || history.hasTail)) {
            return this.showUndoRedoBoundary(history.seek(request.moves ?? 0));
        }
        const point = {
            screen: observation.screen,
            turn: observation.turn,
            undoKey: game.iflags.undo === false ? null : game.Cmd.swap_yz ? CTRL_Y : CTRL_Z,
            numberPad: game.Cmd.num_pad,
        };
        if (request) history.join(point);
        else {
            history.commit(point);
            this.journal.length = this.storage?.position ?? 0;
        }
        this.count = '';
        return observation;
    }

    // UNDO.md "^Z": the number of moves this key takes back, or 0 when the key
    // is for the game.  Digits typed at a command boundary (after 'n' when the
    // number pad is on) are the count; an all-zero count leaves ^Z to the game.
    countedUndoMovesAtCommandBoundary(code) {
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
        if (this.ended || String(key) === '') return this.history.live ? this.observe() : this.showUndoRedoBoundary(this.history.point);
        const { history } = this;
        const code = String(key).charCodeAt(0) & 0xff;
        const undone = this.countedUndoMovesAtCommandBoundary(code);
        // Restore on ^Z itself so the next move starts from the settled boundary.
        if (undone) {
            const point = history.seek(-undone);
            if (!history.live) await this.restoreCommandCheckpoint();
            return this.showUndoRedoBoundary(point);
        }
        if (!history.live) await this.restoreCommandCheckpoint();
        game._importedPresentation = null;
        if (game._importedMessageWindow) {
            game._importedMessageWindow = game._topl_show_only = null;
        }
        // UNDO.md "Undo conduct": bump reserved1 before the first key of a branching
        // move.  If that move turns out to be #undo/#redo or a cancelled '#' prompt,
        // arrive() calls seek() and discards the live state, taking this bump back.
        if (!history.pending && history.hasTail) {
            game.u.uconduct.reserved1++;
        }
        // Normalize CR to LF so replays match NetHack's tty Enter handling.
        history.pending = true;
        await this.advance(() => this.awaitedKey.resolve(code === 0x0d ? 0x0a : code));
        const observation = this.recordCommandBoundaryOrSeekHistory();
        // After #undo/#redo, catch up now rather than on the next key, which
        // forward play would otherwise pay for.
        if (!history.live) await this.restoreCommandCheckpoint();
        return observation;
    }

    async exportLivesnap() {
        // `count` is '' only at a settled command boundary before any key/count digit.
        if (this.count !== '') throw new Error('phase2-adapter: not at a command boundary');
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
    return { session, observation: session.recordCommandBoundaryOrSeekHistory() };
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
