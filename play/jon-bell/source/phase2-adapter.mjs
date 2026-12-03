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
//       (0x5f..0x7e), CSI C, inline CSI m SGR (0/39, 30..37->0..7, 90..97->8..15, 1=2/4=4/7=1),
//       and >=5 identical styled blank runs coalesced to BLANK_CELL.
//     - rng & animationFrames (observe()): decode _animByStep, then trimCapture() (_screens/_cursors
//       to 1, clear _animByStep/_rngSlices); filter getRngLog() (js/rng.js) from rngSeen without slice,
//       compacting diagnostic payloads while keeping canonical calls for direct readers.
//   Clock: env { NETHACK_FIXED_DATETIME: config.datetime, tzOffset: config.tzOffset ?? 0 } ->
//     js/calendar.js getnow() (+ js/display.js session_tz_seconds()) -> u.ubirthday.
//   Isolation: openSession() (createSession/importLivesnap) closes `liveSession` via unwind();
//     js/jsmain.js start() calls js/state.js resetState(); js/ext_host.js ext_load() calls
//     ext_build_types() -> ext_forget_types() (js/ext_types.js) whenever loaded.length || typesBuilt.
//
// ── Feature Map 1: Livesnap (phase2/state/FIELDS.md & phase2/README.md) ─────
//   Core: js/livesnap.js (orchestration), js/livesnap_codecs.js (encode/decode walkers, schema-driven
//   mapped()/schemaCodec()/schemaChoice/enumOf/bitNames/extended/ref/nativeText), js/livesnap_fields.js
//   (declarative tables; `lazy` breaks forward-ref cycles).
//   Adapter flow (phase2-adapter.mjs):
//     - Export (exportLivesnap()): requires count === '', runs catchUp() if !history.live, reads
//       trimmed row 0 (`topLine`) from cached `history.point.screen.cells[0]`, calls exportRecord().
//     - Validation (importLivesnap()): checkRecord(record, config) BEFORE openSession() closes
//       liveSession (format, 5.0.*, !boundaryReseeding, CONFIG_KEYS w/ tzOffset??0, ignores
//       historyLimit, !jsModules:[], ordered byte-identical modules, modules.v1, nextLightSource).
//     - Bootstrap (Session/begin()): playChargen: !record, beforeChargen: prepareImport() (role/race/
//       initialGender/name/alignment, tutorial_set_in_config, game.ext.enabled; rc-only legacy/pettype
//       from nethackrc); `building=true` auto-Enter (10). After importRecord(), clears _prevLevelFlushFrame,
//       stale _lastFlushFrame, _screens/_cursors/_blankFrames/_animByStep/_rngSlices, storing `installRng`
//       on `atPrompt`. advance() runs `atPrompt()` after moveloop_core() parks (^P recall, coreCtx/dispCtx,
//       tty.v1 paint/fields/options/buffer/_r1wipe/screen or !tty _blPctSlots mirror, _screens[last], rngSeen).
//     - Loop guards: importRecord() sets context.move=0, resumed_at_prompt=true, _ff_sanity_done=true;
//       js/allmain.js faithful_input_redraw() skips redraw & moveloop_core_impl() skips resume_wish.
//   Key paired export <-> import paths in js/livesnap.js:
//     - Defaults: withDefaults(value, node, expand) + resolve()/inArm()/learnModuleTypes()/likeTypes.
//     - Ownership/order: levelViews() (LEVEL_PIECES + levelStore) <-> importRecord() levelStore swap;
//       ownObjects()/ownMonsters() -> ctx.partOf (global: invent, gmst_invent, migrating_objs/mons,
//       mydogs, billobjs; level: fmon, fobj, buriedobjlist); `batches` (current first, numeric ledger)
//       for billObjects/timers/lights vs `manifest.levels` (lexicographic levelId sort).
//     - Envelope/extensions: exportRecord() (_livesnapGameId, historyEnabled), unbox() <-> importRecord()
//       nativeText sidecar, modulesExtension() <-> ext_restore(), WIZARD_OPTIONS (wizard-options.v1),
//       TTY_EXTENSION (tty.v1: screen, unwrappedMessages, ttyField-rebased TTY_FIELDS, TTY_OPTIONS, paint,
//       buffer, r1wipe via r1WipeWire). Reference regexes: `ctx.referencePatterns = !tty.v1` ->
//       js/livesnap_fields.js compilePattern() -> js/posixregex.js regcomp(p, glibc) GNU ERE.
//     - RNG: globalDocument() emits core, display, reserved rng.lua (isaac64_init(seedBytes));
//       importRecord() restores only coreCtx/dispCtx in installRng (ignores rng.lua).
//     - Map/presentation: mapDocument() (drops constant MapColumns) & presentationDocument()
//       (messageWindow, drawnGlyphs via js/display.js capture_painted_frame()/displayed_glyph_descriptor(),
//       statusTimeShown via js/botl.js _botlPaintedMoves); importRecord() preserves mspotted/meverseen/
//       dknown/erevealed/bc_felt across docrt() (temp zeroing polyDead uhp === -1), skips unchanged
//       reset_customsymbols()/reset_customcolors(), re-runs importKnowledge(), runs restoreMap()
//       (shared with importLevel(x0=0); drawGlyph() -> showGlyph() under in_docrt, skipping ext_mon)
//       and showStatusTime() (swaps moves around timebot()).
//     - Subsystems: dungeonState()/importDungeon() (themedRoomsAlignmentOrder, branchOrder, generatedLevels,
//       _level_custom, _mapseen_entries); knowledgeState()/importKnowledge()/eggKnowledge()/vitalityState()/
//       restoreVitality(); staticOverlays()/importObjectTable() (+ js/o_init.js); tutorialState()/
//       suspendedHero()/importTutorial() (+ js/worn.js, js/nhlua.js); scriptState() (CALLBACKS/
//       TUTORIAL_FUNCTIONS + js/nhlua.js nhl_callback + js/nhlib.js quest_text_loaded); historyState()/
//       messageText()/importHistory() (_ckptToplSlot, _getlin_hist, js/display.js topline_started);
//       levelDocument()/importLevel() (SUBROOM_BASE=41, piles vs floorObjects, stasis_until +/- omoves,
//       reversed engravings & traps, mapDescriptions(), waterLevel + js/mkmaze.js |0 velocities);
//       importWorms() (+ js/worm.js); regions (+ js/region.js); importSchedules() (+ js/light.js).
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
//   Event hooks (`ext_hook`/`HOOKS` in js/ext_host.js — listing+reg order, hookCache, heroCache/hookDepth/HERO_PURE, cloneData, 4 stop rules, sync undefined if none):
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
//   Core: phase2-adapter.mjs, js/undo.js (History, requestHistory/takeHistoryRequest/hasHistorySeek),
//   js/state.js (captureState/applyState/resetState, stateRoot, stateShared [IMMUTABLE], frozen/twin,
//   CLONE + copies._reuseLocs -> js/game.js GameMap.prototype[CLONE]/rmProto[CLONE], refill),
//   js/display.js (reglyph_darkroom shallow-copy, _SCREEN_BODY_CACHE refresh), js/allmain.js (_redrawClean).
//     - Keyframes & O(1) seek: play() calls history.atLoopTop() between moveloop_core() calls (`{ state,
//       atPrompt }` every KEYFRAME_EVERY=64; frame 0 captures imported `atPrompt` before first park).
//       Points cache `point.screen`; `api.state` is in `game.ext.state`; `loaded`/listeners/`ext_types` stay outside `game`.
//     - ^Z/^Y + count & !undo: arrive() sets `undoKey`; undoMoves() intercepts count digits ('n' if num_pad;
//       0^Z passes through) -> history.seek(-N) -> show(point) (rng:[], animationFrames:[]). step() runs eager
//       catchUp() on ^Z iff `!history.live && warmRestore && history.hasExactFrame()` (0 replay keys, <10ms).
//     - #undo/#redo/cancelled '#': js/cmd.js (doundo/doredo -> requestHistory()); play() parks (`command_boundary=true;
//       await readKey()`) when `history.live && hasHistorySeek(history.hasTail)` (allmain.js skips end_turn);
//       arrive() consumes takeHistoryRequest() -> history.seek() or history.join(); step() then catches up at once.
//     - Catch-up & conduct: catchUp() unwinds, applyState(), restores frame.atPrompt, replays route() keys
//       bumping u.uconduct.reserved1 before `marked` indices (js/insight.js, js/end.js), tracks `replayPos`/
//       `captureAt` so atLoopTop() caches `{ at, cached: true }` (keeps one other cached destination and frames[0]),
//       sets `warmRestore = true`. Tentative `reserved1++` in step() on branching move is discarded by seek() on #undo/#redo/cancel.
//     - Storage rollback: journalled() wraps context.storage with a stateRoot() for journal.length -> storage.takeBack().
let NethackGame, moveloop_core, getRngLog;
import { game } from './js/gstate.js';
import { GameDisplay } from './js/game_display.js';
import { frameTextUtf8 } from './js/frame_utf8.js';
// Ordinary play does not need the portable-save schema and codecs.
let livesnap;
const loadLivesnap = async () => livesnap ??= await import('./js/livesnap.js');
import { ext_configure, ExtensionError } from './js/ext_host.js';
import { applyState, captureState, stateRoot } from './js/state.js';
import { History, hasHistorySeek, takeHistoryRequest } from './js/undo.js';

const ROWS = 24, COLS = 80;
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
// VT100 special graphics for the bytes 0x5f..0x7e, as xterm draws them.
const DEC_GRAPHICS = ' ◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';
const DEC_FIRST = 0x5f;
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
const rowCacheText = Array(ROWS), rowCacheIn = Int32Array.from({ length: ROWS }, () => -1);
const rowCacheOut = new Int32Array(ROWS), rowCacheCells = Array(ROWS);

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
    const cells = Array(COLS).fill(BLANK_CELL), modes = [];
    let col = 0;
    for (let i = 0; i < line.length; i++) {
        const c = line.charCodeAt(i);
        if (c === 0x0e || c === 0x0f) graphics = c === 0x0e;
        else if (c === 0x1b) {
            CSI.lastIndex = i;
            const match = CSI.exec(line);
            if (match) {
                const [seq, params, final] = match;
                if (final === 'C') col = Math.min(col + (Number(params) || 1), COLS);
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
            if (c < 0x80) shown = graphics ? DEC_GRAPHICS[c - DEC_FIRST] ?? line[i] : line[i];
            else { shown = String.fromCodePoint(line.codePointAt(i)); i += shown.length - 1; }
            if (col < COLS) {
                modes[col] = graphics;
                cells[col] = shown === ' ' && color === 'default' && !attr
                    ? BLANK_CELL : styledCell(shown, color, attr);
            }
            col++;
        }
    }
    // The kit RLE replaces five identical styled blanks with a cursor skip.
    // Coalesce redundant SGR wrappers too, as C's cell serializer does.
    for (let start = 0; start < COLS;) {
        const a = cells[start];
        let end = start + 1;
        if (a.ch === ' ' && (a.attr || a.color !== 'default')) {
            while (end < COLS && cells[end].ch === ' ' && cells[end].attr === a.attr
                && cells[end].color === a.color && modes[end] === modes[start]) end++;
            if (end - start >= 5) cells.fill(BLANK_CELL, start, end);
        }
        start = end;
    }
    return { cells: Object.freeze(cells), out: (graphics ? 1 : 0) | (attr << 1) | ((color === 'default' ? 256 : color) << 4) };
}

// decodeRow() unpacks (color<<4 | attr<<1 | graphics), converts high bytes via frameTextUtf8(),
// toggles DECgraphics on 0x0e (SO) / 0x0f (SI) mapping 0x5f..0x7e via DEC_GRAPHICS[c - DEC_FIRST],
// skips columns on CSI C, maps CSI m SGR codes inline (0 reset, 39 default color, 30..37 -> 0..7,
// 90..97 -> 8..15, SGR_ATTR 1=bold/2, 4=ul/4, 7=inv/1), and coalesces >=5 styled blanks to BLANK_CELL.
function decodeCells(text) {
    const lines = text.split('\n');
    const cells = Array(ROWS);
    let state = 256 << 4;
    for (let r = 0; r < ROWS; r++) {
        const line = r < lines.length ? lines[r] : '';
        if (rowCacheText[r] === line && rowCacheIn[r] === state) {
            cells[r] = rowCacheCells[r];
            state = rowCacheOut[r];
        } else {
            const decoded = decodeRow(line, state);
            rowCacheText[r] = line;
            rowCacheIn[r] = state;
            rowCacheOut[r] = state = decoded.out;
            cells[r] = rowCacheCells[r] = decoded.cells;
        }
    }
    return Object.freeze(cells);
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
// storage, kept as the number of journalled writes to take back.
stateRoot(() => liveSession && {
    nhg: liveSession.nhGame._nhgetchCount,
    rng: liveSession.nhGame._lastRngIdx,
    writes: liveSession.journal.length,
}, saved => {
    if (!saved) return;
    liveSession.nhGame._nhgetchCount = saved.nhg;
    liveSession.nhGame._lastRngIdx = saved.rng;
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
            beforeChargen: record && (() => livesnap.prepareImport(record)),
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
        this.branched = false;   // the move being typed began by discarding waiting moves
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
            for (;;) {
                // Capture `atPrompt` alongside `state`: for an imported game, the base
                // frame is taken BEFORE the first moveloop_core() parks and runs
                // `installRng()`, so catchUp() to frame 0 must re-run `atPrompt`.
                this.history.atLoopTop(() => ({ state: captureState(), atPrompt: this.atPrompt }));
                await moveloop_core();
                // #undo, #redo, and a cancelled '#' with a redo tail seek immediately
                // without entering the next moveloop_core() (which could fire deferred
                // prompts like resume_wish before returning to parse()).
                if (this.history.live && hasHistorySeek(this.history.hasTail)) {
                    game.program_state.command_boundary = true;
                    await this.display.readKey();
                }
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
        const installRng = await livesnap.importRecord(this.record);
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
    // so long sessions and catchUp() replays do not pile up per-keystroke frames.
    trimCapture() {
        const g = this.nhGame, blank = g._blankFrames.at(-1), isBlank = blank?.at === g._screens.length;
        for (const k of ['_screens', '_cursors']) if (g[k].length > 1) { g[k][0] = g[k].at(-1); g[k].length = 1; }
        g._blankFrames.length = g._animByStep.length = g._rngSlices.length = 0;
        if (isBlank) g._blankFrames.push({ at: g._screens.length, cursor: blank.cursor });
    }

    // Bring the game to the history cursor after undo or redo: restore the
    // nearest earlier frame and replay the logged keys from there, unobserved.
    async catchUp() {
        const { frame, keys, marked } = this.history.route();
        await this.unwind();
        applyState(frame.state);
        this.atPrompt = frame.atPrompt;
        this.history.replayPos = frame.at;
        this.history.captureAt = keys.length ? frame.at + keys.length : -1;
        await this.advance(() => this.launch(() => {}));
        for (const [i, key] of keys.entries()) {
            if (marked.has(i)) game.u.uconduct.reserved1++;
            this.history.replayPos = frame.at + i + 1;
            await this.advance(() => this.awaitedKey.resolve(key));
            this.trimCapture();
        }
        this.history.captureAt = this.history.replayPos = -1;
        takeHistoryRequest();   // a replayed '#' prompt asks for nothing
        this.rngSeen = getRngLog().length;
        this.trimCapture();
        this.history.live = true;
        this.warmRestore = true;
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
        // Discard trace payloads after observation; keep canonical calls for direct readers.
        for (let i = this.rngSeen; i < log.length; i++) {
            if (RNG_CALL.test(log[i])) rng.push(log[i]);
            else log[i] = '^';
        }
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
        return { phase: 'command', turn: point.turn, screen: point.screen, rng: [], animationFrames: [] };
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
            screen: observation.screen,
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
        if (this.ended || String(key) === '') return this.history.live ? this.observe() : this.show(this.history.point);
        const { history } = this;
        const code = String(key).charCodeAt(0) & 0xff;
        const undone = this.undoMoves(code);
        // Restore eagerly on ^Z once applyState is warm (`this.warmRestore = true`,
        // set after the first catchUp()) and an exact frame exists (0 replay keys),
        // keeping both restore (<10ms) and capture free of spikes.
        if (undone) {
            const point = history.seek(-undone);
            if (!history.live && this.warmRestore && history.hasExactFrame()) await this.catchUp();
            return this.show(point);
        }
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
        const observation = this.arrive();
        // After #undo/#redo, catch up now rather than on the next key, which
        // forward play would otherwise pay for.
        if (!history.live) await this.catchUp();
        return observation;
    }

    async exportLivesnap() {
        // `count` is '' only at a settled command boundary before any key/count digit.
        if (this.count !== '') throw new Error('phase2-adapter: not at a command boundary');
        if (!this.history.live) await this.catchUp();
        const topLine = this.history.point.screen.cells[0].map(cell => cell.ch).join('').trimEnd();
        return (await loadLivesnap()).exportRecord(this.config, topLine);
    }

    async close() {
        if (liveSession !== this) return;
        liveSession = null;
        await this.unwind();
        this.history.frames.length = this.history.points.length = 0;
        this.journal.length = 0;
        this.record = null;
        takeHistoryRequest();
    }
}

async function openSession(config, context, record, shouldThrow) {
    ({ NethackGame, moveloop_core, getRngLog } = await import('./js/jsmain.js'));
    await liveSession?.close();   // the port holds one game per module graph
    const session = liveSession = new Session(config, context.storage, record);
    await session.advance(() => session.launch(() => session.begin()));
    if (shouldThrow(session.crash)) throw session.crash;
    return { session, observation: session.arrive() };
}

export const createSession = (config, context = {}) =>
    openSession(config, context, null, err => err instanceof ExtensionError);

export async function importLivesnap(record, config = record?.config, context = {}) {
    (await loadLivesnap()).checkRecord(record, config);
    return openSession(config, context, record, Boolean);
}
