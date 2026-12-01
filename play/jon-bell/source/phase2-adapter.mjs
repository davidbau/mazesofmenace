// phase2-adapter.mjs — Phase II judge entry point and feature map (phase2/README.md).
//
// Exports:
//   createSession(config, context?)           start a new game -> { session, observation }
//   importLivesnap(record, config?, context?) validate and resume a Livesnap record
//
// ── Execution Model & Session Isolation ─────────────────────────────────────
//   One game runs as an async park-and-resume chain: begin() -> for (;;) moveloop_core().
//   display.readKey() parks `awaitedKey` and fires `parked()`; step(key) resolves it and returns:
//     - phase (observe()): 'terminal' if ended; 'command' if game.program_state.command_boundary
//       (set in js/cmd.js parse(), cleared in readchar_core()); else 'prompt'.
//     - screen (decodeCells/decodeScreen): VT100/ANSI stream -> 24x80 { ch, color, attr } + cursor
//       (DEC_GRAPHICS via SO/SI, CSI C/m SGR colors & 1/2/4 attr bits, visible: true).
//     - rng (observe()): getRngLog() (js/rng.js) slice from rngSeen matching RNG_CALL.
//     - animationFrames (observe()): nhGame._animByStep slice from framesSeen (js/animframes.js).
//   Process isolation: single `liveSession` closed via unwind() before next launch;
//   js/jsmain.js NethackGame.start() calls js/state.js resetState() (restores `game` + all
//   stateRoot()s from `pristine`); js/ext_host.js ext_load() calls ext_forget_types() when needed.
//
// ── Feature Map 1: Livesnap (phase2/state/FIELDS.md & phase2/README.md) ─────
//   Core files: js/livesnap.js (orchestration), js/livesnap_codecs.js (symmetric encode/decode
//   walkers, schema/registry codecs, $ref), js/livesnap_fields.js (declarative record tables).
//   Adapter flow (phase2-adapter.mjs):
//     - Export (exportLivesnap()): requires count === '' (settled command boundary), runs catchUp()
//       if !history.live, extracts trimmed row 0 (`topLine`), calls exportRecord(config, topLine).
//     - Validation (importLivesnap()): calls js/livesnap.js checkRecord(record, config) BEFORE
//       closing liveSession (format, 5.0.*, no boundaryReseeding, CONFIG_KEYS w/ tzOffset ?? 0,
//       no empty jsModules:[], byte-identical ordered modules, modules.v1/moduleState, nextLightSource).
//     - Bootstrap (Session constructor / begin()): playChargen: !record, beforeChargen: prepareImport()
//       (decodes role/race/initialGender/name/alignment, tutorial_set_in_config, game.ext.enabled;
//       rc-only options like `legacy`/`pettype` come from config.nethackrc).  While `building = true`,
//       readKey() auto-sends Enter (10).  After importRecord(), begin() clears _screens/_cursors/
//       _blankFrames/_animByStep and stores returned `installRng` on `this.atPrompt`; advance() runs
//       it AFTER moveloop_core() parks (installing coreCtx/dispCtx via rngContext(), restoring ^P
//       recall offsets, advancing rngSeen -> rng: []).
//     - Loop guards: importRecord() sets context.move = 0 & program_state.resumed_at_prompt = true;
//       js/allmain.js faithful_input_redraw() skips redraw and moveloop_core_impl() skips resume_wish.
//   Key functions in js/livesnap.js (search by name):
//     - Defaults: withDefaults(value, node, expand); learnModuleTypes()/likeTypes/inArm() (`like` arms).
//     - Ownership/order: levelViews() (LEVEL_PIECES + levelStore); ownObjects()/ownMonsters() ->
//       ctx.partOf; `batches` (current level first, then ascending ledger) for billObjects/timers/
//       lights vs `manifest.levels` (lexicographic levelId string sort, "level:10" < "level:2").
//     - Reserved rng.lua: globalDocument() -> rngStream(isaac64_init(seedBytes(currentSeed))).
//     - Map/presentation: mapDocument() (drops constant MapColumns); presentationDocument()
//       (drawnGlyphs via js/display.js capture_painted_frame()/displayed_glyph_descriptor(),
//       statusTimeShown via js/botl.js _botlPaintedMoves); importRecord() preserves mspotted/bc_felt,
//       skips unchanged reset_customsymbols()/reset_customcolors(), runs docrt() -> restoreMap()
//       (drawGlyph/showGlyph under in_docrt) -> showStatusTime() (swaps moves around timebot()).
//     - Subsystems: dungeonState()/importDungeon() (themedRoomsAlignmentOrder, branchOrder unplaced
//       last, _level_custom, _mapseen_entries); knowledgeState()/importKnowledge()/eggKnowledge()/
//       vitalityState()/restoreVitality(); staticOverlays()/importObjectTable() (+ js/o_init.js);
//       tutorialState()/suspendedHero()/importTutorial() (+ js/worn.js, js/nhlua.js); scriptState()
//       (CALLBACKS/TUTORIAL_FUNCTIONS + js/nhlua.js nhl_callback + js/nhlib.js quest_text_loaded);
//       historyState()/importHistory() (_ckptToplSlot, js/display.js topline_started); levelDocument()/
//       importLevel() (stasis_until +/- omoves, reversed engravings & traps, mapDescriptions());
//       importWorms() (+ js/worm.js); regions (+ js/region.js); importSchedules() (+ js/light.js
//       lights_rest_snapshot reversed); modulesExtension() & manifest.requirements / config.jsModules.
//     - Derivations & engine accessors: tux_penalty, prize nomerge, _mapRemoved (MON_LIMBO|MON_DETACH
//       & usteed), purge_monsters, pending_terrain_effects, youmonst, adj_erinys (js/mon.js),
//       align_shift_cache (js/makemon.js), bubbles_up (js/mkmaze.js), oracle_keys (js/rumors.js),
//       js/calendar.js (NETHACK_FIXED_DATETIME/tzOffset -> u.ubirthday); js/livesnap_fields.js
//       (TIME.birthDatetime, PLAYER.preferredPet, properties HDeaf split, DISPLAY_OPTIONS, COMMAND_CONTEXT).
//   Codecs (js/livesnap_codecs.js): symmetric [wireName, ownerPath, codec] tables walked only by
//     encode()/decode() (decode row order matters); mapped()/enumOf()/bitNames()/extended()/ref().
//
// ── Feature Map 2: JavaScript Extension API (phase2/extensions/API.md) ──────
//   Core files: js/ext_host.js (lifecycle, validation, branch metadata, hook dispatch, api.state
//   validation/restore), js/ext_api.js (OPERATIONS, Proxy-guarded api, views, des/map/monster ops),
//   js/ext_types.js (object/monster/artifact type builders), js/ext_permute.js (permuteRectangles).
//   Lifecycle, loading & selection:
//     - Validation & selection: ext_configure() (called in Session constructor, 0 JS/0 RNG),
//       ext_new_game() (defaultEnabled), ext_mods_option() (js/options.js OPTIONS=mods:),
//       ext_selector_accept() (js/chargen_ui.js playChargen() '?' / extSelector()), all routing
//       through select() (at most one module per replaced branch, stored in listing order).
//     - In-memory loading: ext_load() (js/jsmain.js after chargen) runs static check_api_uses()
//       against ext_provides() (plus runtime guard_api Proxy in js/ext_api.js), compiles files into
//       base64 data: URLs via module_url() (blocking path escapes, cycles, dynamic import()), runs
//       install(api), validates definition/levels/notices, then calls ext_build_types(loaded).
//   Custom types (js/ext_types.js):
//     - Objects: NOT new otyps — reuse `like` otyp + `obj.mod_id` (stamped in js/mkobj.js via
//       game.ext.making), read via ext_obj()/Is_box()/Is_container() (js/ext_host.js).
//     - Monsters: appended as real species indexes >= NUMMONS (383) across MONSTER_COLUMNS
//       (G_NOGEN, ~G_GENO, recomputed difficulty via mstrength); drawn with `like` glyph + custom
//       `mcolor` in js/display.js (_mon_mcolor, _render_monster_glyph, show_detected_monster_glyph).
//     - Artifacts: appended to objnam.js ARTILIST (1-based index after NROFARTIFACTS) + ARTI_NOGEN.
//     - Bones blocked when any module entity is present: js/bones.js can_make_bones().
//   Sokoban replacement, object/artifact rules, & branch features across engine files:
//     - Sokoban rewrite & builders: ext_dungeon_table() (js/dungeon_rng.js, omits nlevels/bonetag),
//       ext_level_id() (`levels[levels.length - dlevel]`), ext_builder() (js/sp_lev.js load_special),
//       api.des.* / to_lua() / des() (js/ext_api.js: origin-relative in build, temp (0,0) at runtime).
//     - `fixed`: js/pickup.js (lift_object, autopick_testobj), js/mon.js (can_carry, meatobj).
//     - `holds: false`: js/pickup.js (in_container, tipcontainer_gettarget),
//       js/cmd.js (_drop_doname/doname_body/_weapon_prinv_line), js/objnam.js (doname_base),
//       js/ext_api.js (monster.stow).
//     - `identified: true` & `#force`: js/do_name.js (oname -> fully_identify_obj preserving bknown),
//       js/objnam.js (obj_is_pname exempting bknown/lknown), js/lock.js (forcelock -> breakchestlock).
//     - Kept artifacts: js/ext_api.js (consume sets NO_ORIGIN in _artiexist; createObject checks is_kept).
//     - `level.floatState` (ext_float_at): js/hack.js (pooleffects, domove), js/dothrow.js
//       (hurtle_step), js/ext_api.js (map.setStructure, teleport), js/do.js (transfer_landing).
//     - `level.stashState` (ext_stashes): js/do.js (cant_go_back endgame retention / discard_migrations),
//       js/end.js (really_done identify, disclose container_contents, artifact_score/contained_gold).
//     - `api.map.reflect` / `reflectionState`: js/ext_api.js (game.ext.reflect), js/display.js
//       (show_reflection, newsym, _flush_screen_repaint), js/do.js (goto_level clears after
//       level_leave), js/ext_host.js (ext_restore rebuilds from reflectionState on import).
//     - `map_description` / `setDescription`: js/ext_api.js (level.mapdesc), js/display.js
//       (map_landmark), js/cmd.js (_tree_class_description farlook), js/ext_permute.js (animate
//       hides mapdesc while sliding, permute_rectangles shifts keys).
//     - `permuteRectangles`: js/ext_permute.js (check_arguments, structures atomic refusal,
//       frame_offsets, animate, permute_rectangles).
//     - `api.transfer` & `api.monster.transfer`: js/ext_api.js, js/do.js (deferred_goto /
//       transfer_landing with enexto_out fallback), js/dog.js (migrate_to_level / migrating_mons).
//     - UI integration: #version in js/version.js (doextversion), '?' notices in js/pager.js,
//       #conduct rulesName/conducts in js/insight.js (show_conduct), waterNames in js/pager.js
//       (waterbody_name), monster `killer` in js/end.js (done_in_by).
//   Event hooks (`ext_hook` / `HOOKS` in js/ext_host.js — listing then registration order,
//   structuredClone payload, 4 stop rules, sync undefined when no listeners):
//     - cmd_before: js/cmd.js can_do_extcmd()            | hero_step / hero_bump: js/hack.js domove_core()
//     - hero_kick: js/dokick.js dokick()                 | hero_climb: js/do.js doup()
//     - pick_lock: js/lock.js pick_lock() (ext_pick_lock)| pickup: js/cmd.js _pickup_lift_list()
//     - monster_lifesave/killed: js/mon.js               | monster_action/attack_hero: monmove.js/mhitu.js
//     - object_used: js/invent.js ext_object_used()      | chat: js/sounds.js
//     - level_leave/level_travel: js/do.js goto_level()  | end_turn: js/allmain.js end_turn_callbacks()
//     - door_message: ext_door()/ext_door_message() (js/ext_host.js) + js/pline.js pline() (one-shot
//       disarm; box locks pass x=undefined; called from lock.js/dokick.js/dig.js/zap.js/monmove.js)
//     - attack_monster / hero_attack_monster: ext_attack_refused() (js/ext_host.js; called from
//       uhitm.js/dothrow.js/mthrowu.js/zap.js/explode.js/muse.js/read.js/mhitm.js/mhitu.js)
//
// ── Feature Map 3: Undo and Redo (phase2/UNDO.md) ───────────────────────────
//   Core files: phase2-adapter.mjs, js/undo.js (History, requestHistory/takeHistoryRequest),
//   js/state.js (captureState/applyState/resetState, stateRoot, frozen/twin structural sharing,
//   IMMUTABLE).  UI & options: js/cmd.js, js/options.js / js/doset_data.js, js/insight.js, js/end.js.
//     - Sparse keyframes & O(1) seek: play() calls history.atLoopTop() between moveloop_core()
//       calls (empty async stack) to snapshot `{ state: captureState(), atPrompt }` every 64 moves.
//       api.state lives in `game.ext.state` inside `game` (snapshotted automatically) while
//       `loaded`/listeners/`ext_types` live outside `game` (no rebuild needed on undo).
//     - ^Z / ^Y + count & OPTIONS=!undo: arrive() sets `undoKey = game.iflags.undo === false ? null :
//       (Cmd.swap_yz ? CTRL_Y : CTRL_Z)`; undoMoves() intercepts at command boundary or after raw
//       count digits (preceded by 'n' when Cmd.num_pad; 0^Z passes through), calling history.seek(-N)
//       and returning show(point) immediately with rng: [] and animationFrames: [].
//     - #undo / #redo / cancelled '#': un-autocompleted in js/cmd.js (tty_get_ext_cmd_inner /
//       doextcmd / dispatch_command doundo/doredo) calling requestHistory(); arrive() consumes
//       takeHistoryRequest() and calls history.seek() or history.join().
//     - Lazy catch-up & undo conduct: on the next real key (or exportLivesnap()), catchUp() unwinds
//       the parked chain, applies the nearest earlier keyframe via applyState(), and silently replays
//       logged keys from history.route() — bumping game.u.uconduct.reserved1 before branch marks in
//       `marked` (disclosed in js/insight.js show_conduct() and js/end.js).
//     - Storage rollback: journalled() wraps context.storage and registers a stateRoot() recording
//       journal.length so applyState() calls storage.takeBack() to revert writes past the keyframe.
import { NethackGame } from './js/jsmain.js';
import { GameDisplay } from './js/game_display.js';
import { moveloop_core } from './js/allmain.js';
import { game } from './js/gstate.js';
import { getRngLog } from './js/rng.js';
import { frameTextUtf8 } from './js/frame_utf8.js';
import { exportRecord, checkRecord, prepareImport, importRecord } from './js/livesnap.js';
import { ext_configure, ExtensionError } from './js/ext_host.js';
import { applyState, captureState, stateRoot } from './js/state.js';
import { History, hasHistorySeek, takeHistoryRequest } from './js/undo.js';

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
        const installRng = await importRecord(this.record);
        this.atPrompt = () => {
            const screen = installRng();
            if (screen !== undefined) this.nhGame._screens[this.nhGame._screens.length - 1] = screen.replace(/[\x80-\xff]/g, '\x1b[1C');
            this.rngSeen = getRngLog().length;
        };
        this.building = false;
        for (const captured of ['_screens', '_cursors', '_blankFrames', '_animByStep', '_rngSlices']) this.nhGame[captured].length = 0;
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
        const g = this.nhGame;
        const blank = g._blankFrames.at(-1);
        const isBlank = blank?.at === g._screens.length;
        if (g._screens.length > 1) {
            g._screens[0] = g._screens.at(-1); g._screens.length = 1;
            g._cursors[0] = g._cursors.at(-1); g._cursors.length = 1;
        }
        g._blankFrames.length = 0;
        if (isBlank) g._blankFrames.push({ at: g._screens.length, cursor: blank.cursor });
        g._animByStep.length = 0;
        g._rngSlices.length = 0;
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
            this.trimCapture();
        }
        takeHistoryRequest();   // a replayed '#' prompt asks for nothing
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
        const animationFrames = this.nhGame._animByStep.flat()
            .map(frame => decodeScreen(frame.screen, frame.cursor));
        this.trimCapture();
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
        takeHistoryRequest();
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
