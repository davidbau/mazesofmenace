// jsmain.js — Game engine: NethackGame class + per-segment runner.
// C ref: unixmain.c — nethack_main() initialization and game setup.
//
// Contest contract: the judge orchestrates sessions (load JSON,
// normalize v4/v5, loop segments, aggregate scores). It calls
// runSegment(segment, prevGame) for each game segment and reads back
// game.getScreens() / getRngLog() / getCursors() to compare with
// C-recorded session data.
//
// For browser play, see nethack.js (uses NethackGame directly).

import { game, resetGame } from './gstate.js';
import { reset_commands, update_rest_on_space } from './cmd.js';
import { MENU_FULL, AUTOUNLOCK_APPLY_KEY } from './const.js';
import { initRng, enableRngLog, getRngLog } from './rng.js';
import { pushKey, nhgetch } from './input.js';
import { newgame, newgame_moveloop_preamble, moveloop_core,
         maybe_do_tutorial, init_sound_disp_gamewindows } from './allmain.js';
import { wd_message, restore_savefile_prompt } from './unixmain.js';
import { parseNethackrc, optValue, fruitadd, set_menuobjsyms_flags, iflag_boolean_options } from './options.js';
import { assign_graphics, init_symbols, clear_symsetentry, PRIMARYSET, ROGUESET,
         gp_primary_syms, gr_rogue_syms, gc_currentgraphics,
         savedsym_free, go_ov_primary_syms, go_ov_rogue_syms, SYM_BOULDER,
         SYM_OFF_X } from './symbols.js';
import { apply_customizations } from './glyphs.js';
import { do_custom_symbols, do_custom_colors } from './const.js';
import { flush_screen, reglyph_darkroom, newsym, pline } from './display.js';
import { GameDisplay } from './game_display.js';
import { reset_windows, tty_wait_synch } from './tty/wintty.js';
import { init_rect_globals } from './rect.js';
import { reset_role_globals, reset_mons } from './role.js';
import { reset_objects } from './o_init.js';
import { reset_mkmaze } from './mkmaze.js';
import { reset_getpos } from './getpos.js';
import { set_configfile_name, get_configfile } from './cfgfiles.js';
import { prepareModules } from './extensions.js';
import { installGameExtensions } from './extension-host.js';
import { status_initialize } from './botl.js';
import { init_vision_globals } from './vision.js';
import { in_rooms } from './hack.js';

// ── NethackGame ──
// Wraps a single game session with replay infrastructure.
export class NethackGame {
    constructor(opts = {}) {
        this._seed = opts.seed || 0;
        this._datetime = opts.datetime || null;
        this._tzOffset = opts.tzOffset;
        this._configfilePath = opts.configfile_path ?? '/home/rodney/.nethackrc';
        this._nethackrc = opts.nethackrc || '';
        this._jsModules = opts.jsModules;
        // Cross-segment persistence handle. The judge sandbox passes a
        // shared Web-Storage-shaped object here so save / record /
        // bones survive across segments of a session; the browser
        // /play/<owner>/ page passes a localStorage-backed view so
        // those files also survive page reloads. If a port doesn't
        // need persistence (no save/restore implemented yet), it can
        // ignore this; the field just sits unused.
        this._storage = opts.storage || null;
        this._screens = [];
        this._cursors = [];
        this._rngSlices = [];
        // Animation frames captured during each step.  Outer index
        // matches _screens (one entry per input boundary); inner array
        // is the frames that fired between this boundary and the
        // previous one, in emit order.  Populated by animationFrame()
        // calls; committed at each input boundary.
        this._animFramesByStep = [];
        this._pendingAnimFrames = [];
        this._lastRngIdx = 0;
        this._nhgetchCount = 0;
    }

    // Universal animation-frame hook.  Call once per intermediate
    // animation state — typically inside whatever your port writes as
    // the equivalent of NetHack's nh_delay_output() (zap beams, thrown
    // objects, hurtle steps, explosion expansions).
    //
    // Same call, same code, in every runtime:
    //   * Browser /play/  — your writes to the Terminal already update
    //                        the visible DOM cells; we yield via
    //                        requestAnimationFrame so the browser
    //                        actually paints between frames.
    //   * Judge sandbox    — the Terminal is a pure data structure;
    //                        we yield a microtask, effectively
    //                        immediate.
    //   * Local score.sh   — same as judge sandbox.
    //
    // The yield mechanism is the only environment-sensitive bit, and
    // it is invisible to contestant code: every caller writes the same
    // `await game.animationFrame()`.
    //
    // Frames are scored as a SUPPLEMENTAL metric (see API.md).  Not
    // implementing animation frames doesn't penalise your official
    // RNG / screen score in any way.
    async animationFrame() {
        const disp = game?.nhDisplay;
        const term = disp?.terminal || disp;
        this._pendingAnimFrames.push({
            screen: term?.serialize ? term.serialize() : '',
            cursor: disp ? [disp.cursorCol ?? 0, disp.cursorRow ?? 0, 1] : null,
        });
        if (typeof requestAnimationFrame === 'function') {
            await new Promise((resolve) => requestAnimationFrame(resolve));
        } else {
            await null;
        }
    }

    async start() {
        try {
            await this._start();
        } catch (error) {
            if (!error?.__nh_gameover)
                throw error;
            // Character cancellation exits C before the first turn.
            game.program_state.gameover = true;
        }
    }

    // Shared process-local owners. This prefix neither seeds RNG nor parses
    // configuration; ordinary startup keeps both at their original boundary.
    _resetHost() {
        const g = resetGame();
        // Read static listings before options or character creation. Disabled
        // modules and the selector must never evaluate extension source code.
        g.extensionChoices = prepareModules(this._jsModules);

        /* Give gameplay modules the universal nh_delay_output hook described
           above. This replay wrapper owns the per-step frame buffers. */
        g.animationFrame = this.animationFrame.bind(this);

        /* Module-scoped state that C keeps in globals and re-initialises per
           process. The judge runs every session in one process, so anything
           left behind leaks into the next game. */
        reset_windows();
        init_rect_globals();
        reset_role_globals();
        reset_mkmaze();
        reset_getpos();

        // Parse nethackrc. `rc.opts` is keyed by canonical option name, as
        // resolved against the generated table in js/optlist.js.
        // src/calendar.c getnow() reads this instead of the host clock, the
        // way patch 001 makes the recorder read NETHACK_FIXED_DATETIME.
        // Nothing in js/ may call Date.now(): output must not depend on when
        // it ran.
        g.fixed_datetime = this._datetime;
        g.fixed_tzOffset = this._tzOffset;
        set_configfile_name(this._configfilePath);

        /* src/symbols.c:85 init_symbols(): the SYMBOLS= overrides start
           empty before the config file is read */
        gp_primary_syms.fill(0);
        gr_rogue_syms.fill(0);
        clear_symsetentry(PRIMARYSET, true);
        clear_symsetentry(ROGUESET, true);
        gc_currentgraphics.set = PRIMARYSET;
        init_symbols();
        savedsym_free();
        // initoptions_init(): defaults precede each OPTIONS/BIND line.
        reset_commands(true);
        return g;
    }

    // Phase2 FIELDS/derivations and API.md:444-452. The parent installs the
    // saved world and RNG state afterward; no reader or gameplay starts here.
    async bootstrapHost(enabledModules, extensionHost = null) {
        const g = this._resetHost();
        const selected = g.extensionChoices.filter(c => enabledModules.includes(c.id));
        if (selected.length !== enabledModules.length
            || selected.some((c, i) => c.id !== enabledModules[i]))
            throw new TypeError('Enabled modules must be unique and in configured order');
        for (const choice of g.extensionChoices)
            choice.enabled = enabledModules.includes(choice.id);

        this._display = this._pendingDisplay || this._display || new GameDisplay(null);
        this._pendingDisplay = null;
        g.nhDisplay = this._display;
        g.storage = this._storage;
        g.iflags.colorcount = 256;
        status_initialize(false);
        init_sound_disp_gamewindows();
        init_vision_globals();
        g.in_rooms = in_rooms;
        g._newsym_ref = newsym;
        enableRngLog();
        this._installCaptureHook();
        if (extensionHost) g.extensionHost = extensionHost;
        else await installGameExtensions();
        reset_mons();
        reset_objects();
        return g;
    }

    async _start() {
        const g = this._resetHost();
        // src/options.c initoptions_init(): seed before reading the rc.
        initRng(this._seed);
        enableRngLog();
        // Early config pline() uses raw output before game windows exist.
        // Keep the display for a fresh game and an in-segment restart.
        if (this._pendingDisplay) {
            this._display = this._pendingDisplay;
            this._pendingDisplay = null;
        }
        if (this._display)
            g.nhDisplay = this._display;

        const rc = parseNethackrc(this._nethackrc);
        g.rc = rc;
        // cfgfiles.c config_error_done(): acknowledge raw diagnostics before
        // character creation, which must not consume any gameplay RNG yet.
        if (rc.errors.length) {
            this._display ||= new GameDisplay(null);
            g.nhDisplay = this._display;
            this._installCaptureHook();
            for (const line of rc.diagnostics) await pline(line);
            await pline(`\n${rc.errors.length} error${rc.errors.length === 1 ? '' : 's'} in ${get_configfile()}.\n`);
            await tty_wait_synch();
        }
        /* src/options.c optfn_boulder() and initoptions_finish(). The active
           optional override is also used by object detection and farlook. */
        g.boulder_symbol = (optValue(rc, 'boulder') || '`').charAt(0) || '`';
        /* src/options.c optfn_boulder(): the option is stored as the
           S_boulder override of both symbol sets */
        if (optValue(rc, 'boulder'))
            go_ov_primary_syms[SYM_BOULDER + SYM_OFF_X]
                = go_ov_rogue_syms[SYM_BOULDER + SYM_OFF_X]
                = String(optValue(rc, 'boulder')).charCodeAt(0);
        assign_graphics(PRIMARYSET);
        /* Leave plname EMPTY when the rc does not set it: src/allmain.c calls
           askname() in that case, and the session's keystrokes supply the name.
           Defaulting it here made player_selection() skip askname and read the
           name's letters as answers to the "[ynaq]" prompt instead. */
        g.plname = optValue(rc, 'name') || '';
        /* src/options.c — OPTIONS=playmode:debug turns on wizard mode, and
           set_playmode() below renames the hero to "wizard". */
        const playmode = optValue(rc, 'playmode');
        g.wizard = (playmode === 'debug');
        g.discover = (playmode === 'explore');
        /* src/optlist.h — both are opt_out with initval On, so they are set
           unless the rc negates them. implicit_uncursed decides whether
           doname() prints "uncursed" on a charged, identified item. */
        /* pickup_thrown is opt_out initval On (optlist.h:579), like the
           other two defaults */
        g.flags = { verbose: true, implicit_uncursed: true, legacy: true,
                    menu_style: MENU_FULL, // src/options.c:7258
                    autounlock: AUTOUNLOCK_APPLY_KEY, // options.c:1074
                    sortpack: true, sortloot: 'l', // optlist.h and options.c:7208
                    pickup_thrown: true,
                    ...rc.opts };
        /* include/optlist.h:634 stores safe_pet in flags.safe_dog, default On. */
        g.flags.safe_dog = rc.opts.safe_pet ?? true;
        delete g.flags.safe_pet;
        /* MENUCOLOR= lines in the rc have already set iflags.use_menu_color
           (coloratt.js add_menu_coloring_parsed()); keep what the parse left */
        g.iflags = { ...(g.iflags || {}),
                     getpos_coords: rc.opts.getpos_coords ?? 'n',
                     /* win/tty/termcap.c:944 iflags.colorcount = tgetnum("Co"):
                        the recorder's terminal reports 256 colours */
                     colorcount: 256 };
        /* optlist.h homes some booleans in iflags; keep them where their
           readers and the 'O' menu look (see iflag_boolean_options) */
        for (const name of iflag_boolean_options) {
            if (name in rc.opts) {
                const field = name === 'eight_bit_tty' ? 'wc_eight_bit_input' : name;
                g.iflags[field] = rc.opts[name];
                delete g.flags[name];
            }
        }
        // optfn_number_pad() already updated the live bindings during parse.
        delete g.flags.num_pad;
        delete g.flags.num_pad_mode;
        // initoptions_finish(): remember a configured space binding.
        update_rest_on_space();
        /* src/options.c:4099 optfn_statuslines() writes
           iflags.wc2_statuslines and :4018 optfn_statushilites()
           iflags.hilite_delta (the hilite_status rules were installed by
           parseoptions() as the C's do_set does) */
        if ('statuslines' in rc.opts) {
            g.iflags.wc2_statuslines = rc.opts.statuslines;
            delete g.flags.statuslines;
        }
        if ('statushilites' in rc.opts) {
            g.iflags.hilite_delta = rc.opts.statushilites;
            delete g.flags.statushilites;
        }
        reglyph_darkroom();
        apply_customizations(PRIMARYSET, do_custom_symbols | do_custom_colors);
        set_menuobjsyms_flags(rc.opts.menuobjsyms ?? 4);
        const pettype = optValue(rc, 'pettype');
        if (pettype) g.preferred_pet = pettype[0];
        if ('tutorial' in rc.opts) g.tutorial_set_in_config = true;

        // Initialize hero struct
        /* include/you.h u.uroleplay. These startup-only options alter the
           inventory generator itself, so they must exist before u_init()
           rather than being copied after character creation. Pauper implies
           nudist in options.c. */
        g.u = {
            ux: 0, uy: 0, ux0: 0, uy0: 0,
            dx: 0, dy: 0, dz: 0,
            uroleplay: {
                pauper: !!g.flags.pauper,
                nudist: !!g.flags.nudist || !!g.flags.pauper,
                blind: !!g.flags.blind,
                deaf: !!g.flags.deaf,
            },
        };
        g.context = { move: 0 };
        // src/options.c:7324 initoptions_finish(), register the parsed name.
        g.ffruit = null;
        fruitadd(g.svp, null);
        g.program_state = {};
        /* src/decl.c — svm.moves starts at 0 and moveloop() advances it. Several
           things in u_init read `moves == 0` to mean "this is character
           creation"; newhp()'s alignment-record assignment is one. It was
           hardcoded to 1 here, so that branch could never run. */
        g.moves = 0;
        /* decl.c g_init_h: moves becomes 1 during role initialization, and
           hero_seq starts at moves * 8. It advances only when time passes. */
        g.hero_seq = 8;

        /* Placeholders until allmain.c's u_init_misc() installs the real
           records. Nothing should read these — allmain.js:109 overwrites both
           from roles[]/races[] before any draw depends on them. */
        g.urole = { name: { m: 'Rambler', f: 'Rambler' } };
        g.urace = { adj: 'human' };

        /* cross-segment persistence: bones, save files, the record file.
           Web-Storage-shaped (getItem/setItem/removeItem). */
        g.storage = this._storage;

        // Install capture hook
        this._installCaptureHook();

        // Run game startup
        const resuming = await newgame();

        /* sys/unix/unixmain.c:317 — "newgame(); wd_message();": the play-mode
           notice lands between welcome() and the tutorial query. */
        await wd_message();
        if (resuming)
            await restore_savefile_prompt();

        /* src/allmain.c moveloop() enters its preamble after unixmain's
           wd_message(). Initial pickup and its engraving feedback therefore
           follow the explore-mode notice as well as welcome(). */
        await newgame_moveloop_preamble(resuming);
        /* moveloop_preamble() sets this before the first command. Attribute
           changes use it to announce load changes. */
        g.program_state.in_moveloop = true;

        /* src/allmain.c moveloop() — the tutorial query sits between
           moveloop_preamble() and the first moveloop_core(). This driver calls
           moveloop_core() directly rather than moveloop(), so the query has to
           be invoked here or it never runs. */
        if (!resuming)
            await maybe_do_tutorial();
    }

    _installCaptureHook() {
        const nhGame = this;
        game._preNhgetchHook = async () => {
            const keyIdx = nhGame._nhgetchCount++;

            // Capture RNG slice since last capture
            const fullLog = getRngLog() || [];
            const slice = fullLog.slice(nhGame._lastRngIdx);
            nhGame._lastRngIdx = fullLog.length;

            // Capture screen from the terminal grid. The fixture for
            // screen scoring is the Terminal: contestants drive it
            // however they like, judge reads back terminal.serialize()
            // and compares to the C session's recorded screen.
            const disp = game?.nhDisplay;
            const term = disp?.terminal || disp;
            nhGame._screens.push(term?.serialize ? term.serialize() : '');
            nhGame._rngSlices.push(slice);

            /* Debug-only probe seam (never set during scoring): snapshot
               the live game at an exact input boundary on a FULL replay,
               avoiding the step-vs-char truncation trap documented in
               STATUS. */
            if (globalThis.__step_snapshot
                && (nhGame._screens.length - 1 === globalThis.__step_snapshot.step
                    || globalThis.__step_snapshot.step === '*'))
                globalThis.__step_snapshot.cb(game, nhGame._screens.length - 1);

            const cursor = disp ? [disp.cursorCol ?? 0, disp.cursorRow ?? 0, 1] : null;
            nhGame._cursors.push(cursor);

            // Commit animation frames accumulated since the previous
            // input boundary as belonging to this step.  Frames are
            // captured by animationFrame() into _pendingAnimFrames; we
            // snapshot and reset here so the next step starts empty.
            nhGame._animFramesByStep.push(nhGame._pendingAnimFrames);
            nhGame._pendingAnimFrames = [];
        };
    }

    getScreens() { return this._screens; }
    getCursors() { return this._cursors; }
    getRngLog() { return getRngLog(); }
    // Per-step PRNG slices, parallel to getScreens(). Each entry is the
    // log of PRNG calls that fired since the previous capture (i.e.
    // since the previous nhgetch). Useful for tooling like the PS
    // visualizer that wants to attribute calls to individual keystrokes;
    // the judge ignores this and uses getRngLog() flat.
    getRngSlices() { return this._rngSlices; }
    // Per-step animation frames, parallel to getScreens().  Each entry
    // is the array of frames captured (via animationFrame()) between
    // the previous input boundary and this one — i.e. the intermediate
    // display states for that step's animation.  Empty inner arrays
    // for steps that didn't animate.  SUPPLEMENTAL metric — not part
    // of the official ranking; see API.md.
    getAnimationFramesByStep() { return this._animFramesByStep; }
}

// ── Per-segment runner — the contest contract ──
//
// The judge calls this once per segment. Input is a clean replay
// descriptor with up to five fields (NO recorded answers):
//
//   { seed: number,        // PRNG seed
//     datetime: string,    // fixed datetime "YYYYMMDDHHMMSS"
//     nethackrc: string,   // game-options rc text
//     moves: string,       // raw key sequence to replay from launch
//     storage: object }    // Web-Storage-shaped (getItem/setItem/...)
//                          //   handle for cross-segment persistence —
//                          //   shared across all segments of a
//                          //   session. The browser passes a
//                          //   localStorage-backed view so save files
//                          //   survive page reload too.
//
// Each call returns a self-contained game whose getScreens() /
// getRngLog() / getCursors() / getAnimationFramesByStep() cover ONLY
// this segment. The harness concatenates them itself. Cross-segment
// C-side state (bones, record file, save) lives in `input.storage`.
export async function runSegment(input) {
    const { seed, datetime, tzOffset, configfile_path, nethackrc, jsModules, storage } = input;
    const moves = input.moves || '';

    // datetime must be threaded through: src/calendar.c reads it for moon
    // phase, Friday-the-13th luck, night/midnight and shopkeeper greetings,
    // and js/calendar.js throws rather than silently falling back to the host
    // clock if it is missing.
    const nhGame = new NethackGame({ seed, datetime, tzOffset, configfile_path, nethackrc, jsModules, storage });

    const display = new GameDisplay(null);
    display.onEmptyQueue = () => { throw new Error('Input queue empty - test may be missing keystrokes'); };
    nhGame._pendingDisplay = display;

    for (const ch of moves) display.pushKey(ch.charCodeAt(0));

    /* A recording can end while the C game is still inside a startup
       prompt (the legacy text, chargen, the name). Running out of keys
       there is the same clean end as running out inside the move loop;
       letting it throw here discarded every screen the segment recorded. */
    try {
        await nhGame.start();
    } catch (e) {
        if (!String(e?.message || '').includes('Input queue empty'))
            throw e;
        return nhGame;
    }

    // Drive the game loop until input is exhausted. The judge looks
    // at game.getScreens() afterwards; whatever the contestant
    // captured is what gets compared.
    const repeatCounts = [...moves.matchAll(/\d+/g)]
        .map((match) => Number.parseInt(match[0], 10))
        .filter(Number.isFinite);
    const maxRepeat = repeatCounts.length ? Math.max(...repeatCounts) : 0;
    const maxIter = Math.max(moves.length * 8, maxRepeat + 1024, 1024);
    for (let iter = 0; iter < maxIter; iter++) {
        if (game.program_state?.gameover)
            break;
        try {
            await moveloop_core();
        } catch (e) {
            if (String(e?.message || '').includes('Input queue empty')) break;
            throw e;
        }
    }

    return nhGame;
}
