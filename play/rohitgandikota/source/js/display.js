// display.js — Map rendering and terminal output.
// C ref: display.c — newsym, show_glyph, docrt, cls, flush_screen.

import { BUFSZ, PLNMSG_UNKNOWN, NH_BASIC_COLOR, MAXTCHARS,
         In_mines, In_sokoban, Is_knox_level,
         CORPSTAT_GENDER, CORPSTAT_FEMALE } from './const.js';
import { In_hell, on_level } from './dungeon.js';
import { TRAPNUM } from './const.js';

import { MSGTYP_NORMAL, MSGTYP_NOREP, MSGTYP_NOSHOW, MSGTYP_STOP, PLINE_NOREPEAT, OVERRIDE_MSGTYPE, URGENT_MESSAGE, SUPPRESS_HISTORY, NO_CURS_ON_U } from './const.js';

import { DISP_BEAM, DISP_ALL, DISP_TETHER, DISP_FLASH, DISP_ALWAYS,
         DISP_CHANGE, DISP_END, DISP_FREEMEM, BACKTRACK, HI_ZAP,
         NUM_ZAP, docrtRecalc, docrtRefresh, docrtMapOnly, docrtNocls } from './const.js';

import { impossible } from './pline.js';

import { monsndx } from './makemon.js';

import { iter_mons } from './mon.js';

import { block_point, unblock_point } from './vision.js';

import { is_lightblocker_mappear, DEADMONSTER } from './monst.js';
import { MON_STILL_ARRIVING } from './const.js';
import { see_wsegs } from './worm.js';

import { game } from './gstate.js';
import { colors as extensionColors } from './extension-types.js';
import { extensionObjectType } from './extension-types.js';
import { mapxy_valid } from './getpos.js';

import { bot as botl_bot, timebot as botl_timebot } from './botl.js';

import { rn2_on_display_rng } from './rng.js';

import { update_inventory, sobj_at } from './invent.js';
import { can_reach_floor } from './pickup.js';

import { ONAMES, OCLASSES, objects as OBJECTS_DATA } from './objects_data.js';

import { update_topl, show_topl_nohistory } from './tty/topl.js';

import { xwaitforspace } from './tty/getline.js';
import { docorner, tty_raw_print } from './tty/wintty.js';

import { term_start_color } from './tty/termcap.js';

import { Upolyd, WARNCOUNT, IS_OBSTRUCTED, IS_ROOM, IS_POOL,
         OBJ_FLOOR, BC_CHAIN, BC_BALL } from './const.js';

import { cansee, couldsee, vision_recalc } from './vision.js';

import { Blind, Infravision, Hallucination, Confusion, Stunned, Invis, See_invisible,
         Underwater, Detect_monsters, Warn_of_mon, Protection_from_shape_changers } from './youprop.js';

import { observe_object } from './o_init.js';

import { distu, next2u } from './hacklib.js';

import { m_at, t_at } from './mon.js';

import {
    COLNO, ROWNO, STONE, ROOM, CORR, DOOR, STAIRS,
    HWALL, VWALL, TLCORNER, TRCORNER, BLCORNER, BRCORNER,
    CROSSWALL, TUWALL, TDWALL, TLWALL, TRWALL, DBWALL,
    D_NODOOR, D_ISOPEN, D_CLOSED, D_LOCKED, D_BROKEN, SDOOR, ICE,
    IRONBARS, TREE, LADDER, ALTAR, GRAVE, THRONE, SINK, FOUNTAIN,
    POOL, MOAT, WATER, LAVAPOOL, LAVAWALL, DRAWBRIDGE_UP, DRAWBRIDGE_DOWN,
    AIR, CLOUD, HI_METAL, HI_GOLD, LA_DOWN, IS_DOOR,
    DB_MOAT, DB_LAVA, DB_ICE, DB_FLOOR, DB_UNDER,
    SCORR, isok, IS_STWALL, IS_SDOOR,
    WM_MASK, WM_W_TOP, WM_W_BOTTOM, WM_W_LEFT, WM_W_RIGHT,
    WM_C_OUTER, WM_C_INNER, WM_T_LONG, WM_T_BL, WM_T_BR,
    WM_X_TL, WM_X_TR, WM_X_BL, WM_X_BR, WM_X_TLBR, WM_X_BLTR,
    SV0, SV1, SV2, SV3, SV4, SV5, SV6, SV7,
    M_AP_FURNITURE, M_AP_OBJECT, M_AP_MONSTER, M_AP_NOTHING, M_AP_TYPE,
    AM_NONE, AM_CHAOTIC, AM_NEUTRAL, AM_LAWFUL, AM_MASK, AM_SANCTUM,
    ACCESSIBLE, Is_rogue_level, Is_waterlevel,
} from './const.js';

import { engr_at, engr_can_be_felt } from './engrave.js';

import { visible_region_at } from './region.js';

import { is_pool_or_lava, is_ice } from './dbridge.js';

import { is_pool } from './mon.js';

import { nhgetch } from './input.js';

import { update_lastseentyp } from './dungeon.js';
import { cmap_to_type } from './mkroom.js';
import { DETECTED, PHYSICALLY_SEEN, NON_PM } from './const.js';

import { def_oc_syms, cmap_names, defsyms } from './drawing_data.js';

import { PMNAMES, mons, NUMMONS, MFLAGS, mons as MONS_DATA } from './monst_data.js';

import { showsym, showsym_mon, showsym_oc, showsym_other, SYM_BOULDER,
         showsyms_at, gs_showsyms, gs_symset, gc_currentgraphics, H_IBM, H_DEC, H_UTF8, ROGUESET, symbols_wire_display,
         go_ov_primary_syms, go_ov_rogue_syms,
         SYM_OFF_P, SYM_OFF_O, SYM_OFF_M, SYM_OFF_W, SYM_OFF_X } from './symbols.js';
import { has_color } from './windows.js';
import { MAX_GLYPH, GLYPH_NOTHING_OFF, GLYPH_UNEXPLORED_OFF,
         GLYPH_STATUE_FEM_PILETOP_OFF, GLYPH_STATUE_MALE_PILETOP_OFF,
         GLYPH_BODY_PILETOP_OFF, GLYPH_OBJ_PILETOP_OFF, GLYPH_STATUE_FEM_OFF,
         GLYPH_STATUE_MALE_OFF, GLYPH_WARNING_OFF, GLYPH_EXPLODE_FROSTY_OFF,
         GLYPH_EXPLODE_FIERY_OFF, GLYPH_EXPLODE_MAGICAL_OFF, GLYPH_EXPLODE_WET_OFF,
         GLYPH_EXPLODE_MUDDY_OFF, GLYPH_EXPLODE_NOXIOUS_OFF, GLYPH_EXPLODE_DARK_OFF,
         GLYPH_SWALLOW_OFF, GLYPH_CMAP_C_OFF, GLYPH_ZAP_OFF, GLYPH_CMAP_B_OFF,
         GLYPH_ALTAR_OFF, GLYPH_CMAP_A_OFF, GLYPH_CMAP_SOKO_OFF, GLYPH_CMAP_KNOX_OFF,
         GLYPH_CMAP_GEH_OFF, GLYPH_CMAP_MINES_OFF, GLYPH_CMAP_MAIN_OFF,
         GLYPH_CMAP_STONE_OFF, GLYPH_OBJ_OFF, GLYPH_RIDDEN_FEM_OFF,
         GLYPH_RIDDEN_MALE_OFF, GLYPH_BODY_OFF, GLYPH_DETECT_FEM_OFF,
         GLYPH_DETECT_MALE_OFF, GLYPH_INVIS_OFF, GLYPH_PET_FEM_OFF,
         GLYPH_PET_MALE_OFF, GLYPH_MON_FEM_OFF, GLYPH_MON_MALE_OFF,
         MG_NOTHING, MG_UNEXPL, MG_STATUE, MG_FEMALE, MG_MALE, MG_OBJPILE,
         MG_CORPSE, MG_BW_LAVA, MG_BW_ICE, MG_BW_SINK, MG_BW_ENGR, MG_RIDDEN,
         MG_DETECT, MG_INVIS, MG_PET, GMAP_SET, GMAP_ROGUELEVEL, gm_levelchange,
         main_walls, mines_walls, gehennom_walls, knox_walls, sokoban_walls,
         SYM_NOTHING, SYM_UNEXPLORED, SYM_INVISIBLE, SYM_PET_OVERRIDE,
         def_warnsyms } from './const.js';

import { boolean_option } from './options.js';

import { coord_desc } from './getpos.js';

import { GPCOORDS_NONE, GPCOORDS_COMFULL } from './const.js';

import { NO_COLOR, CLR_GRAY, CLR_BROWN, CLR_WHITE, CLR_YELLOW, CLR_BRIGHT_BLUE,
         CLR_GREEN, CLR_BLUE, CLR_RED, CLR_ORANGE, CLR_CYAN, CLR_BLACK,
         CLR_MAGENTA, CLR_BRIGHT_MAGENTA, CLR_BRIGHT_GREEN,
         DEC_TO_UNICODE, ATR_INVERSE as TERM_INVERSE,
         ATR_BOLD as TERM_BOLD,
         ATR_UNDERLINE as TERM_UNDERLINE } from './terminal.js';

import { notice_all_mons_flush } from './hack.js';

import { worm_known } from './worm.js';


// ── ANSI color codes ──
// Maps CLR_* constants (0-15) to ANSI SGR color codes.
// C ref: wintty.c term_start_color
const ANSI_DEFAULT = 39;
const ANSI_COLOR = [
    30,  // CLR_BLACK     0
    31,  // CLR_RED       1
    32,  // CLR_GREEN     2
    33,  // CLR_BROWN     3
    34,  // CLR_BLUE      4
    35,  // CLR_MAGENTA   5
    36,  // CLR_CYAN      6
    37,  // CLR_GRAY      7
    39,  // NO_COLOR      8 → default
    91,  // CLR_ORANGE    9
    92,  // CLR_BRIGHT_GREEN  10
    93,  // CLR_YELLOW    11
    94,  // CLR_BRIGHT_BLUE   12
    95,  // CLR_BRIGHT_MAGENTA 13
    96,  // CLR_BRIGHT_CYAN   14
    97,  // CLR_WHITE     15
];

/* include/display.h canspotself().  Blind heroes can locate themselves by
   touch; otherwise effective invisibility hides the hero glyph unless
   telepathy or monster detection reveals it. */
export function canspotself() {
    const u = game.u;
    if (!u)
        return false;
    const invisible = Invis() && !See_invisible();
    return Blind() || !!u.uswallow
           || (!invisible && !u.uundetected)
           || !!u.uprops?.TELEPAT
           || Detect_monsters();
}

/* src/stairs.c:180 known_branch_stairs() and stairway_at() — needed to pick
   S_brupstair over S_upstair for the displayed glyph, the same test
   back_to_glyph() makes at display.c:2346. */
export function stairway_at(x, y) {
    for (let st = game.stairs; st; st = st.next)
        if (st.sx === x && st.sy === y) return st;
    return null;
}
export function known_branch_stairs(sway) {
    return !!(sway && sway.tolev?.dnum !== game.u?.uz?.dnum
              && sway.u_traversed);
}

const CM = cmap_names;

// include/display.h:572 altar_to_glyph().
function altar_to_glyph(amsk) {
    const offset = (amsk & AM_SANCTUM) === AM_SANCTUM ? 4
        : (amsk & AM_MASK) === AM_LAWFUL ? 3
        : (amsk & AM_MASK) === AM_NEUTRAL ? 2
        : (amsk & AM_MASK) === AM_CHAOTIC ? 1 : 0;
    return GLYPH_ALTAR_OFF + offset;
}

// include/display.h:621 cmap_to_glyph(). Special effects carry their own
// numeric glyph because a symbol alone does not identify their variation.
export function cmap_to_glyph(cmap) {
    if (cmap === CM.S_stone)
        return GLYPH_CMAP_STONE_OFF;
    if (cmap <= CM.S_trwall) {
        const offset = In_mines(game.u.uz) ? GLYPH_CMAP_MINES_OFF
            : In_hell(game.u.uz) ? GLYPH_CMAP_GEH_OFF
            : Is_knox_level(game.u.uz) ? GLYPH_CMAP_KNOX_OFF
            : In_sokoban(game.u.uz) ? GLYPH_CMAP_SOKO_OFF
            : GLYPH_CMAP_MAIN_OFF;
        return offset + cmap - CM.S_vwall;
    }
    if (cmap < CM.S_altar)
        return GLYPH_CMAP_A_OFF + cmap - CM.S_ndoor;
    if (cmap === CM.S_altar)
        return altar_to_glyph(AM_NEUTRAL);
    if (cmap < CM.S_arrow_trap + MAXTCHARS)
        return GLYPH_CMAP_B_OFF + cmap - CM.S_grave;
    if (cmap <= CM.S_goodpos)
        return GLYPH_CMAP_C_OFF + cmap - CM.S_digbeam;
    return MAX_GLYPH;
}

// src/display.c:2938 map_glyphinfo() — a glyph becomes a symbol by looking its
// cmap index up in the ACTIVE symbol set. back_to_glyph() below picks the cmap
// index and a colour; this applies gs.showsyms[] on top, which is what makes a
// configuration without OPTIONS=symset:DECgraphics draw '-', '|' and '.'
// instead of the DEC line-drawing set.
export function terrain_glyph(loc, x, y) {
    const g = back_to_glyph(loc, x, y);
    const sym = (g.cmap !== undefined) ? showsym(g.cmap) : null;
    if (g.cmap !== undefined && !g.glyph)
        g.glyph = { kind: 'cmap', cmap: g.cmap,
                    glyphnum: cmap_to_glyph(g.cmap) };
    return sym ? { ...g, ch: sym.ch, dec: sym.dec } : g;
}

/* src/display.c:2336 — the wall arms of back_to_glyph(). */
/* ------------------------------------------------------------------ *
 * Wall modes.  set_wall_state() runs once per level from mklev and
 * stores a WM_* mode in each wall square's wall_info; wall_angle()
 * reads the mode plus the square's seenv to decide which wall glyph
 * (or blank stone) the hero actually gets to see.
 * ------------------------------------------------------------------ */

// src/display.c:3129 check_pos()
function check_pos(x, y, which) {
    if (!isok(x, y))
        return which;
    const type = game.level.at(x, y)?.typ ?? STONE;
    /* Everything below POOL, excluding TREE */
    if (IS_STWALL(type) || type === CORR || type === SCORR || IS_SDOOR(type))
        return which;
    return 0;
}

// src/display.c:3156 more_than_one()
function more_than_one(a, b, c) {
    return (a && (b | c)) || (b && (a | c)) || (c && (a | b));
}

// src/display.c:3161 set_twall() — wall mode for a T wall.
function set_twall(x0, y0, x1, y1, x2, y2, x3, y3) {
    const is_1 = check_pos(x1, y1, WM_T_LONG);
    const is_2 = check_pos(x2, y2, WM_T_BL);
    const is_3 = check_pos(x3, y3, WM_T_BR);
    if (more_than_one(is_1, is_2, is_3))
        return 0;
    return is_1 + is_2 + is_3;
}

// src/display.c:3186 set_wall() — wall mode for a horizontal or vertical wall.
function set_wall(x, y, horiz) {
    let is_1, is_2;
    if (horiz) {
        is_1 = check_pos(x, y - 1, WM_W_TOP);
        is_2 = check_pos(x, y + 1, WM_W_BOTTOM);
    } else {
        is_1 = check_pos(x - 1, y, WM_W_LEFT);
        is_2 = check_pos(x + 1, y, WM_W_RIGHT);
    }
    if (more_than_one(is_1, is_2, 0))
        return 0;
    return is_1 + is_2;
}

// src/display.c:3206 set_corn() — (x4,y4) is the "inner" position.
function set_corn(x1, y1, x2, y2, x3, y3, x4, y4) {
    const is_1 = check_pos(x1, y1, 1);
    const is_2 = check_pos(x2, y2, 1);
    const is_3 = check_pos(x3, y3, 1);
    const is_4 = check_pos(x4, y4, 1); /* inner location */

    /*
     * All 4 should not be true.  So if the inner location is rock,
     * use it.  If all of the outer 3 are true, use outer.  We currently
     * can't cover the case where only part of the outer is rock, so
     * we just say that all the walls are finished (if not overridden
     * by the inner section).
     */
    if (is_4)
        return WM_C_INNER;
    if (is_1 && is_2 && is_3)
        return WM_C_OUTER;
    return 0; /* finished walls on all sides */
}

// src/display.c:3236 set_crosswall()
function set_crosswall(x, y) {
    const is_1 = check_pos(x - 1, y - 1, 1);
    const is_2 = check_pos(x + 1, y - 1, 1);
    const is_3 = check_pos(x + 1, y + 1, 1);
    const is_4 = check_pos(x - 1, y + 1, 1);

    let wmode = is_1 + is_2 + is_3 + is_4;
    if (wmode > 1) {
        if (is_1 && is_3 && (is_2 + is_4 === 0)) {
            wmode = WM_X_TLBR;
        } else if (is_2 && is_4 && (is_1 + is_3 === 0)) {
            wmode = WM_X_BLTR;
        } else {
            wmode = 0;
        }
    } else if (is_1)
        wmode = WM_X_TL;
    else if (is_2)
        wmode = WM_X_TR;
    else if (is_3)
        wmode = WM_X_BR;
    else if (is_4)
        wmode = WM_X_BL;

    return wmode;
}

// src/display.c:3275 xy_set_wall_state() — also used for vault wall repair.
export function xy_set_wall_state(x, y) {
    const lev = game.level.at(x, y);
    if (!lev) return;
    let wmode;

    switch (lev.typ) {
    case SDOOR:
        wmode = set_wall(x, y, lev.horizontal ? 1 : 0);
        break;
    case VWALL:
        wmode = set_wall(x, y, 0);
        break;
    case HWALL:
        wmode = set_wall(x, y, 1);
        break;
    case TDWALL:
        wmode = set_twall(x, y, x, y - 1, x - 1, y + 1, x + 1, y + 1);
        break;
    case TUWALL:
        wmode = set_twall(x, y, x, y + 1, x + 1, y - 1, x - 1, y - 1);
        break;
    case TLWALL:
        wmode = set_twall(x, y, x + 1, y, x - 1, y - 1, x - 1, y + 1);
        break;
    case TRWALL:
        wmode = set_twall(x, y, x - 1, y, x + 1, y + 1, x + 1, y - 1);
        break;
    case TLCORNER:
        wmode = set_corn(x - 1, y - 1, x, y - 1, x - 1, y, x + 1, y + 1);
        break;
    case TRCORNER:
        wmode = set_corn(x, y - 1, x + 1, y - 1, x + 1, y, x - 1, y + 1);
        break;
    case BLCORNER:
        wmode = set_corn(x, y + 1, x - 1, y + 1, x - 1, y, x + 1, y - 1);
        break;
    case BRCORNER:
        wmode = set_corn(x + 1, y, x + 1, y + 1, x, y + 1, x - 1, y - 1);
        break;
    case CROSSWALL:
        wmode = set_crosswall(x, y);
        break;
    default:
        wmode = -1; /* don't set wall info */
        break;
    }

    if (wmode >= 0)
        lev.wall_info = ((lev.wall_info ?? 0) & ~WM_MASK) | wmode;
}

// src/display.c:3329 set_wall_state() — called from mklev; scan the level
// and set the wall modes.
export function set_wall_state() {
    for (let x = 0; x < COLNO; x++)
        for (let y = 0; y < ROWNO; y++)
            xy_set_wall_state(x, y);
}

/* src/display.c:3397 — T wall types, one for each row in wall_matrix[][]. */
const T_d = 0, T_l = 1, T_u = 2, T_r = 3;
/* Columns: results of a tdwall pattern match; all T walls are rotated to
   tdwall first. */
const T_stone = 0, T_tlcorn = 1, T_trcorn = 2, T_hwall = 3, T_tdwall = 4;

// src/display.c:3416 wall_matrix[][]
const wall_matrix = [
    [CM.S_stone, CM.S_tlcorn, CM.S_trcorn, CM.S_hwall, CM.S_tdwall], /* tdwall */
    [CM.S_stone, CM.S_trcorn, CM.S_brcorn, CM.S_vwall, CM.S_tlwall], /* tlwall */
    [CM.S_stone, CM.S_brcorn, CM.S_blcorn, CM.S_hwall, CM.S_tuwall], /* tuwall */
    [CM.S_stone, CM.S_blcorn, CM.S_tlcorn, CM.S_vwall, CM.S_trwall], /* trwall */
];

/* src/display.c:3423 — cross wall rows, one per "solid" quarter. */
const C_bl = 0, C_tl = 1, C_tr = 2, C_br = 3;
/* Columns express results in C_br terms. */
const C_trcorn = 0, C_brcorn = 1, C_blcorn = 2, C_tlwall = 3, C_tuwall = 4,
      C_crwall = 5;

// src/display.c:3444 cross_matrix[][]
const cross_matrix = [
    [CM.S_brcorn, CM.S_blcorn, CM.S_tlcorn, CM.S_tuwall, CM.S_trwall, CM.S_crwall],
    [CM.S_blcorn, CM.S_tlcorn, CM.S_trcorn, CM.S_trwall, CM.S_tdwall, CM.S_crwall],
    [CM.S_tlcorn, CM.S_trcorn, CM.S_brcorn, CM.S_tdwall, CM.S_tlwall, CM.S_crwall],
    [CM.S_trcorn, CM.S_brcorn, CM.S_blcorn, CM.S_tlwall, CM.S_tuwall, CM.S_crwall],
];

// src/display.c:3513 wall_angle() — which wall glyph (as a cmap index) the
// seen angle and wall mode allow the hero to perceive. C's t_warn()
// diagnostics are omitted; the fall-back result is kept.
// The `only(sv, bits)` macro from C wall_angle.
function only(sv, bits) { return (sv & bits) && !(sv & ~bits); }

function wall_angle(lev) {
    let seenv = (lev.seenv ?? 0) & 0xff;
    let row, idx;

    switch (lev.typ) {
    case TUWALL:
        row = wall_matrix[T_u];
        seenv = (seenv >> 4 | seenv << 4) & 0xff; /* rotate to tdwall */
        idx = do_twall(lev, row, seenv);
        break;
    case TLWALL:
        row = wall_matrix[T_l];
        seenv = (seenv >> 2 | seenv << 6) & 0xff; /* rotate to tdwall */
        idx = do_twall(lev, row, seenv);
        break;
    case TRWALL:
        row = wall_matrix[T_r];
        seenv = (seenv >> 6 | seenv << 2) & 0xff; /* rotate to tdwall */
        idx = do_twall(lev, row, seenv);
        break;
    case TDWALL:
        row = wall_matrix[T_d];
        idx = do_twall(lev, row, seenv);
        break;

    case SDOOR:
        if (lev.horizontal)
            idx = hwall_angle(lev, seenv);
        else
            idx = vwall_angle(lev, seenv);
        break;
    case VWALL:
        idx = vwall_angle(lev, seenv);
        break;
    case HWALL:
        idx = hwall_angle(lev, seenv);
        break;

    case TLCORNER:
        idx = set_corner(lev, seenv, CM.S_tlcorn, (SV3 | SV4 | SV5), SV4);
        break;
    case TRCORNER:
        idx = set_corner(lev, seenv, CM.S_trcorn, (SV5 | SV6 | SV7), SV6);
        break;
    case BLCORNER:
        idx = set_corner(lev, seenv, CM.S_blcorn, (SV1 | SV2 | SV3), SV2);
        break;
    case BRCORNER:
        idx = set_corner(lev, seenv, CM.S_brcorn, (SV7 | SV0 | SV1), SV0);
        break;

    case CROSSWALL:
        switch ((lev.wall_info ?? 0) & WM_MASK) {
        case 0:
            if (seenv === SV0)
                idx = CM.S_brcorn;
            else if (seenv === SV2)
                idx = CM.S_blcorn;
            else if (seenv === SV4)
                idx = CM.S_tlcorn;
            else if (seenv === SV6)
                idx = CM.S_trcorn;
            else if (!(seenv & ~(SV0 | SV1 | SV2))
                     && (seenv & SV1 || seenv === (SV0 | SV2)))
                idx = CM.S_tuwall;
            else if (!(seenv & ~(SV2 | SV3 | SV4))
                     && (seenv & SV3 || seenv === (SV2 | SV4)))
                idx = CM.S_trwall;
            else if (!(seenv & ~(SV4 | SV5 | SV6))
                     && (seenv & SV5 || seenv === (SV4 | SV6)))
                idx = CM.S_tdwall;
            else if (!(seenv & ~(SV0 | SV6 | SV7))
                     && (seenv & SV7 || seenv === (SV0 | SV6)))
                idx = CM.S_tlwall;
            else
                idx = CM.S_crwall;
            break;

        case WM_X_TL:
            row = cross_matrix[C_tl];
            seenv = (seenv >> 4 | seenv << 4) & 0xff;
            idx = do_crwall(row, seenv);
            break;
        case WM_X_TR:
            row = cross_matrix[C_tr];
            seenv = (seenv >> 6 | seenv << 2) & 0xff;
            idx = do_crwall(row, seenv);
            break;
        case WM_X_BL:
            row = cross_matrix[C_bl];
            seenv = (seenv >> 2 | seenv << 6) & 0xff;
            idx = do_crwall(row, seenv);
            break;
        case WM_X_BR:
            row = cross_matrix[C_br];
            idx = do_crwall(row, seenv);
            break;

        case WM_X_TLBR:
            if (only(seenv, SV1 | SV2 | SV3))
                idx = CM.S_blcorn;
            else if (only(seenv, SV5 | SV6 | SV7))
                idx = CM.S_trcorn;
            else if (only(seenv, SV0 | SV4))
                idx = CM.S_stone;
            else
                idx = CM.S_crwall;
            break;

        case WM_X_BLTR:
            if (only(seenv, SV0 | SV1 | SV7))
                idx = CM.S_brcorn;
            else if (only(seenv, SV3 | SV4 | SV5))
                idx = CM.S_tlcorn;
            else if (only(seenv, SV2 | SV6))
                idx = CM.S_stone;
            else
                idx = CM.S_crwall;
            break;

        default:
            idx = CM.S_stone;
            break;
        }
        break;

    default:
        idx = CM.S_stone;
        break;
    }

    return idx;
}

/* The `do_twall` goto target in C wall_angle — T wall dispatch after the
   seen vector has been rotated into tdwall terms. */
function do_twall(lev, row, seenv) {
    let col;
    switch ((lev.wall_info ?? 0) & WM_MASK) {
    case 0:
        if (seenv === SV4) {
            col = T_tlcorn;
        } else if (seenv === SV6) {
            col = T_trcorn;
        } else if (seenv & (SV3 | SV5 | SV7)
                   || ((seenv & SV4) && (seenv & SV6))) {
            col = T_tdwall;
        } else if (seenv & (SV0 | SV1 | SV2)) {
            col = (seenv & (SV4 | SV6) ? T_tdwall : T_hwall);
        } else {
            col = T_stone;
        }
        break;
    case WM_T_LONG:
        if (seenv & (SV3 | SV4) && !(seenv & (SV5 | SV6 | SV7))) {
            col = T_tlcorn;
        } else if (seenv & (SV6 | SV7) && !(seenv & (SV3 | SV4 | SV5))) {
            col = T_trcorn;
        } else if ((seenv & SV5)
                   || ((seenv & (SV3 | SV4)) && (seenv & (SV6 | SV7)))) {
            col = T_tdwall;
        } else {
            /* only SV0|SV1|SV2 */
            col = T_stone;
        }
        break;
    case WM_T_BL:
        if (only(seenv, SV4 | SV5))
            col = T_tlcorn;
        else if ((seenv & (SV0 | SV1 | SV2 | SV7))
                 && !(seenv & (SV3 | SV4 | SV5)))
            col = T_hwall;
        else if (only(seenv, SV6))
            col = T_stone;
        else
            col = T_tdwall;
        break;
    case WM_T_BR:
        if (only(seenv, SV5 | SV6))
            col = T_trcorn;
        else if ((seenv & (SV0 | SV1 | SV2 | SV3))
                 && !(seenv & (SV5 | SV6 | SV7)))
            col = T_hwall;
        else if (only(seenv, SV4))
            col = T_stone;
        else
            col = T_tdwall;
        break;
    default:
        col = T_stone;
        break;
    }
    return row[col];
}

/* The `do_crwall` goto target in C wall_angle — crosswall dispatch after
   rotation into bottom-right terms. */
function do_crwall(row, seenv) {
    if (seenv === SV4)
        return CM.S_stone;

    let col;
    seenv = seenv & ~SV4; /* strip SV4 */
    if (seenv === SV0) {
        col = C_brcorn;
    } else if (seenv & (SV2 | SV3)) {
        if (seenv & (SV5 | SV6 | SV7))
            col = C_crwall;
        else if (seenv & (SV0 | SV1))
            col = C_tuwall;
        else
            col = C_blcorn;
    } else if (seenv & (SV5 | SV6)) {
        if (seenv & (SV1 | SV2 | SV3))
            col = C_crwall;
        else if (seenv & (SV0 | SV7))
            col = C_tlwall;
        else
            col = C_trcorn;
    } else if (seenv & SV1) {
        col = seenv & SV7 ? C_crwall : C_tuwall;
    } else if (seenv & SV7) {
        col = seenv & SV1 ? C_crwall : C_tlwall;
    } else {
        col = C_crwall;
    }
    return row[col];
}

/* The `set_corner` macro in C wall_angle. */
function set_corner(lev, seenv, which, outer, inner) {
    switch ((lev.wall_info ?? 0) & WM_MASK) {
    case 0:
        return which;
    case WM_C_OUTER:
        return seenv & outer ? which : CM.S_stone;
    case WM_C_INNER:
        return seenv & ~inner ? which : CM.S_stone;
    default:
        return CM.S_stone;
    }
}

/* The VWALL/HWALL arms of C wall_angle. */
function vwall_angle(lev, seenv) {
    switch ((lev.wall_info ?? 0) & WM_MASK) {
    case 0:
        return seenv ? CM.S_vwall : CM.S_stone;
    case 1:
        return seenv & (SV1 | SV2 | SV3 | SV4 | SV5) ? CM.S_vwall : CM.S_stone;
    case 2:
        return seenv & (SV0 | SV1 | SV5 | SV6 | SV7) ? CM.S_vwall : CM.S_stone;
    default:
        return CM.S_stone;
    }
}

function hwall_angle(lev, seenv) {
    switch ((lev.wall_info ?? 0) & WM_MASK) {
    case 0:
        return seenv ? CM.S_hwall : CM.S_stone;
    case 1:
        return seenv & (SV3 | SV4 | SV5 | SV6 | SV7) ? CM.S_hwall : CM.S_stone;
    case 2:
        return seenv & (SV0 | SV1 | SV2 | SV3 | SV7) ? CM.S_hwall : CM.S_stone;
    default:
        return CM.S_stone;
    }
}

/* src/display.c:2336 — every wall arm of back_to_glyph is
   `idx = ptr->seenv ? wall_angle(ptr) : S_stone`. A wall whose seen angle
   or wall mode gives S_stone draws as blank even while in sight. */
function wall_glyph(loc) {
    const idx = loc.seenv ? wall_angle(loc) : CM.S_stone;
    if (idx === CM.S_stone)
        return { ch: ' ', color: NO_COLOR, dec: false, cmap: CM.S_stone };
    const d = defsyms[idx];
    return { ch: d.ch, color: wall_color_here(), dec: d.dec, cmap: idx };
}

/* src/display.c:2947 reset_glyphmap's per-dungeon wall ranges start gray.
   dat/symbols applies the branch colors below only for DECgraphics (and its
   curses approximation). The default ASCII set therefore keeps gray walls. */
function wall_color_here() {
    const uz = game.u?.uz;
    if (!uz) return NO_COLOR;
    if (!showsym(CM.S_vwall)?.dec)
        return NO_COLOR;
    if (game.sokoban_dnum !== undefined && uz.dnum === game.sokoban_dnum)
        return CLR_BLUE;
    if (game.mines_dnum !== undefined && uz.dnum === game.mines_dnum)
        return CLR_BROWN;
    if (game.dungeons?.[uz.dnum]?.flags?.hellish)
        return CLR_RED;
    if (game.dungeons?.[uz.dnum]?.dname === 'Fort Ludios')
        return CLR_YELLOW;
    return NO_COLOR;
}

/* include/defsym.h:157 — the trap span of defsyms[], '^' for every entry
   except S_web ('"') and S_vibrating_square ('~'), indexed by cmap. C reads
   the colour straight out of defsyms[]; tools/gen-drawing.mjs does not emit
   the colour column yet, so the trap span is transcribed here from defsym.h
   rather than guessed. */
const trap_cmap_color = {
    49: CLR_CYAN,   50: CLR_CYAN,   51: CLR_GRAY,   52: CLR_BROWN,
    53: CLR_CYAN,   54: CLR_RED,    55: CLR_GRAY,   56: CLR_BRIGHT_BLUE,
    57: CLR_BLUE,   58: CLR_ORANGE, 59: CLR_BLACK,  60: CLR_BLACK,
    61: CLR_BROWN,  62: CLR_BROWN,  63: CLR_MAGENTA, 64: CLR_MAGENTA,
    65: CLR_BRIGHT_MAGENTA, 66: CLR_GRAY, 67: CLR_GRAY, 68: CLR_BRIGHT_BLUE,
    69: CLR_BRIGHT_BLUE, 70: CLR_BRIGHT_GREEN, 71: CLR_MAGENTA,
    72: CLR_ORANGE, 73: CLR_ORANGE,
};

// include/display.h glyph_is_trap()/glyph_to_trap() — trap glyphs are the
// cmap entries S_arrow_trap + ttyp - 1 in this port (trap_glyph() below)
export function glyph_is_trap(glyph) {
    return !!glyph && glyph.kind === 'cmap'
           && glyph.cmap >= CM.S_arrow_trap
           && glyph.cmap < CM.S_arrow_trap + TRAPNUM - 1;
}
export function glyph_to_trap(glyph) {
    return glyph.cmap - CM.S_arrow_trap + 1;
}

// include/rm.h:497 trap_to_defsym() — S_arrow_trap + ttyp - 1.
export function trap_glyph(trap) {
    const cmap = CM.S_arrow_trap + trap.ttyp - 1;
    const sym = showsym(cmap);
    return { ch: sym ? sym.ch : '^', color: trap_cmap_color[cmap] ?? NO_COLOR,
             cmap };
}

// include/display.h:218 covers_objects() — what is really at the location
// "covers" any objects that might be there: water (unless the hero is under
// it too) and lava.
export function covers_objects(x, y) {
    const typ = game.level?.at(x, y)?.typ;
    return (is_pool(x, y) && !game.u?.uinwater)
           || typ === LAVAPOOL || typ === LAVAWALL;
}

// include/display.h:222 covers_traps()
export function covers_traps(x, y) {
    return covers_objects(x, y);
}

// ── src/display.c:2302 back_to_glyph() — terrain to cmap index + colour ──
export function back_to_glyph(loc, x, y) {
    const typ = loc.typ;
    switch (typ) {
    /* src/display.c:2294 -- a secret corridor is displayed as unexplored
       stone until searching converts it to CORR. */
    case SCORR:
    case STONE:
        return game.level?.flags?.arboreal
            ? { ch: 'g', color: CLR_GREEN, dec: true, cmap: CM.S_tree }
            : { ch: ' ', color: NO_COLOR, dec: false, cmap: CM.S_stone };
    case ROOM:      return { ch: '~', color: NO_COLOR, dec: true, cmap: CM.S_room };  // DEC middle dot
    case CORR: {
        /* src/display.c:2302 back_to_glyph() picks S_litcorr when the cell
           was lit or lit_corridor is set; :248 map_background() drops back
           to S_corr when the cell is neither seen nor waslit. Both share
           '#', so map_glyphinfo (display.c:2938) paints the lit one
           CLR_WHITE "to provide a visible difference". */
        const lit = (loc.waslit || game.flags?.lit_corridor)
                    && (loc.waslit || cansee(x, y));
        return { ch: '#', color: lit ? CLR_WHITE : NO_COLOR, dec: false,
                 cmap: lit ? CM.S_litcorr : CM.S_corr };
    }
    // src/display.c:2324 — '+' when shut, '-'/'|' when open. The open glyphs
    // read backwards from their names: S_vodoor is '-' and S_hodoor is '|'
    // (include/defsym.h:104-105), so the orientation test is inverted.
    //
    // D_NODOOR and D_BROKEN both map to S_ndoor, which defsym.h gives as '.'.
    // Under DECgraphics that renders as the same middle dot the floor uses, so
    // this keeps the floor glyph: substituting a literal '.' cost 24 screens.
    case DOOR:
        if (loc.doormask & D_ISOPEN)
            /* dat/symbols, "start: DECgraphics":
             *     S_vodoor: \xe1   # meta-a, checkerboard
             *     S_hodoor: \xe1   # meta-a, checkerboard
             * Both open-door orientations are the SAME DEC glyph, so the
             * defsym.h '-' / '|' pair never reaches a DECgraphics screen.
             * horizontal is irrelevant here. */
            return { ch: 'a', color: CLR_BROWN, dec: true,
                     cmap: loc.horizontal ? CM.S_hodoor : CM.S_vodoor };
        if (loc.doormask & (D_CLOSED | D_LOCKED))
            return { ch: '+', color: CLR_BROWN, dec: false,
                     cmap: loc.horizontal ? CM.S_hcdoor : CM.S_vcdoor };
        return { ch: '~', color: NO_COLOR, dec: true, cmap: CM.S_ndoor };
    case STAIRS: {
        /* include/defsym.h:120 — S_upstair and S_dnstair are CLR_GRAY;
           S_brupstair and S_brdnstair are CLR_YELLOW. The colour is a
           property of the SYMBOL, not of whether the hero has seen it: a
           branch staircase is yellow the moment it is drawn. This used to
           key off a `stair_seen` flag, which is not a thing C has. */
        const branch = known_branch_stairs(stairway_at(x, y));
        const scol = branch ? CLR_YELLOW : NO_COLOR;
        return (loc.ladder & LA_DOWN)
            ? { ch: '>', color: scol, dec: false,
                cmap: branch ? CM.S_brdnstair : CM.S_dnstair }
            : { ch: '<', color: scol, dec: false,
                cmap: branch ? CM.S_brupstair : CM.S_upstair };
    }
    // Wall types → DEC line-drawing characters
    /* src/display.c:2336 — every wall arm is `ptr->seenv ? wall_angle(ptr)
       : S_stone`. A wall the hero has never seen a FACE of draws as blank,
       even while it is in sight: walking down a dark corridor lights the
       corridor squares but leaves the rock beside them unmapped. */
    case HWALL: case VWALL:
    case TLCORNER: case TRCORNER: case BLCORNER: case BRCORNER:
    case CROSSWALL: case TUWALL: case TDWALL:
    case TLWALL: case TRWALL:
        return wall_glyph(loc);
    // src/display.c:2304 — a SECRET door looks exactly like the wall it hides
    // in, so it falls through to the HWALL/VWALL case.
    /* The rest of the terrain, from include/defsym.h with dat/symbols'
       "start: DECgraphics" overrides applied. Where a DEC entry exists it
       wins; where none does, defsym.h's ASCII character stands (fountain,
       sink, throne, grave and the stairs have no DEC entry).

       None of these had a case at all, so every one fell through to the
       default and drew as blank. */
    case IRONBARS:  return { ch: '|', color: HI_METAL, dec: true, cmap: CM.S_bars };   // \xfc
    case TREE:      return { ch: 'g', color: CLR_GREEN, dec: true, cmap: CM.S_tree };  // \xe7
    case LADDER: {
        /* src/display.c:2352 — the direction comes from the square's own
           `ladder` field, not from a level-wide coordinate:
               idx = (ptr->ladder & LA_DOWN) ? S_dnladder : S_upladder;
           defsym.h:122-123 gives '<' / '>', both CLR_BROWN, overridden by
           dat/symbols to \xf9 / \xfa. */
        const lbranch = known_branch_stairs(stairway_at(x, y));
        return (loc.ladder & LA_DOWN)
            ? { ch: 'z', color: CLR_BROWN, dec: true,
                cmap: lbranch ? CM.S_brdnladder : CM.S_dnladder }
            : { ch: 'y', color: CLR_BROWN, dec: true,
                cmap: lbranch ? CM.S_brupladder : CM.S_upladder };
    }
    case ALTAR: {
        let color;
        if ((loc.altarmask ?? AM_NONE) & AM_SANCTUM) {
            color = CLR_BRIGHT_MAGENTA;
        } else switch ((loc.altarmask ?? AM_NONE) & AM_MASK) {
        case AM_NONE:
            color = CLR_RED;
            break;
        case AM_CHAOTIC:
        case AM_NEUTRAL:
        case AM_LAWFUL:
            color = CLR_GRAY;
            break;
        default:
            color = CLR_BRIGHT_MAGENTA;
            break;
        }
        return { ch: '{', color, dec: true, cmap: CM.S_altar,
            glyph: { kind: 'cmap', cmap: CM.S_altar,
                     glyphnum: altar_to_glyph(loc.altarmask ?? AM_NONE) } };   // \xfb
    }
    case GRAVE:     return { ch: '|', color: CLR_WHITE, dec: false, cmap: CM.S_grave };
    case THRONE:    return { ch: '\\', color: HI_GOLD, dec: false, cmap: CM.S_throne };
    case SINK:      return { ch: '{', color: CLR_WHITE, dec: false, cmap: CM.S_sink };
    case FOUNTAIN:  return { ch: '{', color: CLR_BRIGHT_BLUE, dec: false, cmap: CM.S_fountain };
    case POOL:
    case MOAT:      return { ch: '`', color: CLR_BLUE, dec: true, cmap: CM.S_pool };   // \xe0
    case WATER:     return { ch: '`', color: CLR_BRIGHT_BLUE, dec: true, cmap: CM.S_water };
    case LAVAPOOL:  return { ch: '`', color: CLR_RED, dec: true, cmap: CM.S_lava };
    case LAVAWALL:  return { ch: '`', color: CLR_ORANGE, dec: true, cmap: CM.S_lavawall };
    case ICE:       return { ch: '~', color: CLR_CYAN, dec: true, cmap: CM.S_ice };   // \xfe
    case DBWALL:    return { ch: '#', color: CLR_BROWN, dec: false,
                             cmap: loc.horizontal ? CM.S_hcdbridge
                                                  : CM.S_vcdbridge };
    case DRAWBRIDGE_DOWN:                                  /* S_[vh]odbridge */
        return { ch: '~', color: CLR_BROWN, dec: true,
                 cmap: loc.horizontal ? CM.S_hodbridge : CM.S_vodbridge };
    case DRAWBRIDGE_UP:
        /* display.c:2396: a raised bridge displays the terrain beneath it,
           not the closed-bridge symbol used by the adjacent DBWALL gate. */
        switch (loc.drawbridgemask & DB_UNDER) {
        case DB_MOAT:
            return { ch: '`', color: CLR_BLUE, dec: true, cmap: CM.S_pool };
        case DB_LAVA:
            return { ch: '`', color: CLR_RED, dec: true, cmap: CM.S_lava };
        case DB_ICE:
            return { ch: '~', color: CLR_CYAN, dec: true, cmap: CM.S_ice };
        case DB_FLOOR:
        default:
            return { ch: '.', color: CLR_GRAY, dec: true, cmap: CM.S_room };
        }
    case AIR:       return { ch: ' ', color: CLR_CYAN, dec: false, cmap: CM.S_air };
    case CLOUD:     return { ch: '#', color: CLR_GRAY, dec: false, cmap: CM.S_cloud };
    case SDOOR:     return wall_glyph(loc);

    default:        return { ch: '?', color: NO_COLOR, dec: false };
    }
}

// include/flag.h:507 iflags.use_color is wc_color, the boolean 'color'
// option (optlist.h:236, default On).
function use_color() {
    return boolean_option('color');
}

// include/flag.h flags.dark_room && iflags.use_color — dark_room defaults ON
// in 5.0 (optlist.h:264).
function dark_room_color() {
    return game.flags?.dark_room !== false && use_color();
}

// GLYPH_NOTHING as a remembered cell: the C's levl[x][y].glyph can hold
// GLYPH_NOTHING (magic_map_background() and reglyph_darkroom() put it
// there) as distinct from GLYPH_UNEXPLORED, which is an absent record here.
export const GLYPH_NOTHING_CELL = Object.freeze({
    ch: ' ', color: NO_COLOR, decgfx: false,
    glyph: Object.freeze({ kind: 'nothing' }),
});

// include/display.h DARKROOMSYM — S_darkroom when dark_room+color, else
// S_stone. S_darkroom renders through the active symset, where
// assign_graphics() has copied S_room's symbol into its slot
// (display.c:1851): the DEC middle dot under DECgraphics, '.' otherwise.
// defsym.h's CLR_BLACK collapses to the default foreground, so the cell
// records identically to a plain floor except for its memory identity.
function darkroomsym_cell() {
    /* include/sym.h:96 DARKROOMSYM is S_stone on the Rogue level */
    if (!dark_room_color() || Is_rogue_level(game.u?.uz))
        return { ch: ' ', color: NO_COLOR, decgfx: false,
                 glyph: { kind: 'cmap', cmap: cmap_names.S_stone } };
    const s = showsym(cmap_names.S_darkroom);
    return { ch: s ? s.ch : '.', color: CLR_BLACK, decgfx: s ? !!s.dec : false,
             glyph: { kind: 'cmap', cmap: cmap_names.S_darkroom } };
}

// src/display.c:1818 reglyph_darkroom() — after a level change or a
// dark_room/color change, bring the remembered floor and corridor glyphs
// in line with the options: out-of-sight lit floor is S_darkroom while
// dark_room and color are on, S_room (or nothing) otherwise. Called
// before vision_reset() on arrival, so cansee() still answers for the
// level being left, exactly as in the C.
export function reglyph_darkroom() {
    const CM = cmap_names;
    const dark_room = game.flags?.dark_room !== false;
    for (let x = 1; x < COLNO; x++)
        for (let y = 0; y < ROWNO; y++) {
            const loc = game.level?.at(x, y);
            if (!loc)
                continue;
            let rg = loc.remembered_glyph;
            let remcmap = rg?.glyph?.kind === 'cmap' ? rg.glyph.cmap : undefined;
            if (!dark_room) {
                if (remcmap === CM.S_corr && loc.waslit)
                    loc.remembered_glyph = { ch: '#', color: CLR_WHITE, decgfx: false,
                                             glyph: { kind: 'cmap', cmap: CM.S_litcorr } };
            } else {
                if (remcmap === CM.S_litcorr && !cansee(x, y))
                    loc.remembered_glyph = { ch: '#', color: NO_COLOR, decgfx: false,
                                             glyph: { kind: 'cmap', cmap: CM.S_corr } };
            }
            rg = loc.remembered_glyph;
            remcmap = rg?.glyph?.kind === 'cmap' ? rg.glyph.cmap : undefined;
            if (!dark_room || !use_color() || Is_rogue_level(game.u?.uz)) {
                if (remcmap === CM.S_darkroom) {
                    if (loc.waslit) {
                        const tg = terrain_glyph(loc, x, y);
                        loc.remembered_glyph = { ch: tg.ch, color: tg.color, decgfx: tg.dec,
                                                 glyph: { kind: 'cmap', cmap: tg.cmap } };
                    } else {
                        loc.remembered_glyph = GLYPH_NOTHING_CELL;
                    }
                }
            } else {
                if (remcmap === CM.S_room && loc.seenv && loc.waslit && !cansee(x, y))
                    loc.remembered_glyph = darkroomsym_cell();
                else if (rg?.glyph?.kind === 'nothing' /* GLYPH_NOTHING */
                         && loc.typ === ROOM && loc.seenv && !cansee(x, y))
                    loc.remembered_glyph = darkroomsym_cell();
            }
        }
    update_darkroom_symbol();
}

// src/display.c:1851. Import needs this derived symbol without reglyphing
// any remembered terrain or consulting the old visibility cache.
export function update_darkroom_symbol() {
    gs_showsyms.P[CM.S_darkroom] = game.flags?.dark_room !== false && use_color()
        ? { ...gs_showsyms.P[CM.S_room] }
        : { ch: showsym_other(SYM_NOTHING), dec: false };
}

// ── show_glyph_cell ──
// `glyph` is the provenance of what is displayed — C keeps a glyph NUMBER in
// its buffer (gbuf) and every classifier (glyph_is_monster & friends) reads
// it back; this port keeps a descriptor object: { kind: 'hero'|'mon'|'obj'
// |'cmap'|'nothing', mon?, obj?, cmap? }.
// src/display.c gbuf[][] — what is currently PAINTED, kept apart from the
// level so that switching levels does not silently repaint the screen. Only
// clear_glyph_buffer() empties it, which is what leaves the old map under
// the "You descend the stairs.--More--" prompt.
export function gbuf_at(x, y) {
    const rows = (game.gbuf ||= []);
    return (rows[y] ||= [])[x];
}

// API.md:1581-1611. This display layer changes no terrain, memory or glyph
// identity. Saved buffers use the same style without running newsym.
export function map_description_style(x, y, glyph) {
    const loc = game.level?.at(x, y);
    const landmark = glyph?.kind === 'cmap' && loc?.seenv
        ? game.level.mapDescriptions?.find(entry => entry.position[0] === x
            && entry.position[1] === y) : null;
    if (!landmark) return null;
    const background = back_to_glyph(loc, x, y).cmap;
    if (glyph.cmap !== background
        && !(background === CM.S_room && glyph.cmap === CM.S_darkroom)) return null;
    const style = {};
    if (landmark.glyph !== undefined) {
        const index = defsyms.findIndex(symbol => symbol.name === landmark.glyph);
        const symbol = index >= 0 ? showsym(index) : null;
        style.ch = symbol ? symbol.ch : landmark.glyph;
        style.decgfx = symbol ? !!symbol.dec : false;
    }
    if (landmark.color !== undefined && use_color())
        style.color = extensionColors[landmark.color] ?? NO_COLOR;
    return style;
}

// Phase2 API: custom monsters draw their native prototype's glyph slot.
function native_monster_glyph(glyph) {
    const type = glyph?.kind === 'mon' && !Hallucination()
        ? game.extensionHost?.types.monsters[glyph.mnum - NUMMONS] : null;
    return type ? { ...glyph, mnum: type.like,
        glyphnum: glyph.glyphnum === undefined ? undefined
            : glyph.glyphnum - glyph.mnum + type.like } : glyph;
}

export function show_glyph_cell(x, y, ch, color = NO_COLOR, decgfx = false, attr = 0, glyph = undefined) {
    // src/display.c:1933 show_glyph(): column zero is never a map display.
    if (x === 0) return;
    const loc = game.level?.at(x, y);
    if (!loc) return;
    const reflection = game.extensionHost?.reflections?.get(`${x},${y}`);
    if (reflection) reflection.base = [ch, color, decgfx, attr, glyph];
    glyph = native_monster_glyph(glyph);
    // src/display.c:2739 reset_glyphmap(), Rogue colors and active symbols.
    if (Is_rogue_level(game.u?.uz)) {
        const has_rogue_color = gc_currentgraphics.set === ROGUESET
            && gs_symset[ROGUESET].handling === H_IBM
            && !gs_symset[ROGUESET].nocolor;
        if (!has_rogue_color) {
            color = NO_COLOR;
        } else if (glyph?.cmap !== undefined) {
            if (glyph.cmap < CM.S_expl_tl || glyph.cmap > CM.S_expl_br)
                color = cmap_to_roguecolor(glyph.cmap);
        } else if (glyph?.kind === 'obj') {
            const oclass = glyph.body ? OCLASSES.FOOD_CLASS : glyph.oclass;
            color = glyph.statue ? CLR_RED
                : oclass === OCLASSES.COIN_CLASS ? CLR_YELLOW
                : oclass === OCLASSES.FOOD_CLASS ? CLR_RED : CLR_BRIGHT_BLUE;
        } else if (glyph?.kind === 'hero') {
            const female = Upolyd(game.u) ? game.u.mfemale : game.flags.female;
            color = glyph.mon || female ? NO_COLOR : CLR_YELLOW;
            if (!glyph.mon && !Upolyd(game.u)
                && M_AP_TYPE(game.youmonst) === M_AP_NOTHING)
                color = CLR_YELLOW;
        } else if (glyph?.kind === 'mon') {
            if (glyph.glyphnum !== undefined) {
                // src/display.c:2987-3067: only normal male glyphs are yellow.
                color = glyph.glyphnum >= GLYPH_MON_MALE_OFF
                    && glyph.glyphnum < GLYPH_MON_FEM_OFF ? CLR_YELLOW : NO_COLOR;
            } else {
                color = glyph.detected || (glyph.mon?.mtame && !Hallucination())
                    || (glyph.female ?? glyph.mon?.female) ? NO_COLOR : CLR_YELLOW;
            }
        } else if (glyph?.kind === 'warn') {
            color = NO_COLOR;
        }
    }
    if (!use_color())
        color = NO_COLOR;
    if (glyph?.cmap !== undefined) {
        const sym = showsym(glyph.cmap);
        if (sym) {
            ch = sym.ch;
            decgfx = !!sym.dec;
        }
    }
    // src/display.c:2822, :2968, :3004 reset_glyphmap(). Object memory
    // retains a glyph identity; its character follows the active symbol set.
    if (glyph?.kind === 'obj') {
        if (glyph.statue)
            ch = showsym_mon(game.mons[glyph.corpsenm].mlet);
        else if (glyph.body)
            ch = showsym_oc(game.objects[ONAMES.CORPSE].oc_class);
        else if (glyph.otyp === ONAMES.BOULDER)
            ch = showsym_other(SYM_BOULDER);
        else
            ch = showsym_oc(game.objects[glyph.otyp].oc_class);
        decgfx = false;
    }
    // src/display.c:2774, :2778, :3030 reset_glyphmap().
    if (glyph?.kind === 'nothing' || glyph?.kind === 'unexplored'
        || glyph?.kind === 'invis') {
        const index = glyph.kind === 'nothing' ? SYM_NOTHING
            : glyph.kind === 'unexplored' ? SYM_UNEXPLORED : SYM_INVISIBLE;
        ch = showsym_other(index);
        color = NO_COLOR;
        decgfx = false;
    }
    const style = map_description_style(x, y, glyph);
    if (style) {
        if (style.ch !== undefined) ch = style.ch;
        if (style.decgfx !== undefined) decgfx = style.decgfx;
        if (style.color !== undefined) color = style.color;
    }
    /* Debug-only cell watch (never set during scoring): log who writes a
       watched map cell. globalThis.__cell_watch = {cells: [[x,y],...]} */
    if (globalThis.__cell_watch
        && globalThis.__cell_watch.cells.some(([wx, wy]) => wx === x && wy === y))
        console.error(`CELLWATCH (${x},${y}) ch=${JSON.stringify(ch)} dec=${!!decgfx}\n`
            + (new Error().stack || '').split('\n').slice(2, 6).join('\n'));
    /* src/display.c:2938 map_glyphinfo(), CMAP_A arm: an engraving in a
       corridor whose symbol is the corridor's (or lit corridor's) symbol
       gets MG_BW_ENGR, which win/tty/wintty.c:3934 tty_print_glyph() draws
       inverse while iflags.use_inverse is on */
    if (glyph?.kind === 'cmap' && glyph.cmap === CM.S_engrcorr
        && game.flags?.use_inverse !== false) {
        const symof = (c) => { const sy = showsym(c) || defsyms[c]; return sy?.ch ?? sy?.sym; };
        const sym = symof(CM.S_engrcorr);
        if (sym === symof(CM.S_corr) || sym === symof(CM.S_litcorr))
            attr = (attr | 0) | TERM_INVERSE;
    }
    // src/display.c:2006, :2051 show_glyph(): snapshot glyphmap metadata.
    // The remaining descriptor-only effect producers need explicit identities.
    let glyphnum = glyph?.glyphnum;
    if (glyphnum === undefined) {
        if (glyph?.kind === 'cmap' || glyph?.kind === 'shield'
            || glyph?.kind === 'camera-flash' || glyph?.kind === 'boomerang')
            glyphnum = cmap_to_glyph(glyph.cmap);
        else if (glyph?.kind === 'mon' && glyph.mnum !== undefined
                 && glyph.female !== undefined)
            glyphnum = glyph.mnum + (glyph.detected
                ? (glyph.female ? GLYPH_DETECT_FEM_OFF : GLYPH_DETECT_MALE_OFF)
                : (glyph.female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF));
        else if (glyph?.kind === 'zap' && glyph.beam_type !== undefined)
            glyphnum = GLYPH_ZAP_OFF + (glyph.beam_type << 2)
                + glyph.cmap - CM.S_vbeam;
        else if (glyph?.kind === 'warn')
            glyphnum = GLYPH_WARNING_OFF + glyph.wl;
        else if (glyph?.kind === 'invis')
            glyphnum = GLYPH_INVIS_OFF;
        else if (glyph?.kind === 'nothing')
            glyphnum = GLYPH_NOTHING_OFF;
        else if (glyph?.kind === 'unexplored')
            glyphnum = GLYPH_UNEXPLORED_OFF;
    }
    const reflected = reflection ? reflection_glyph(reflection.sx, reflection.sy) : null;
    if (reflection) reflection.present = !!reflected;
    if (reflected) {
        ch = reflected.ch;
        decgfx = !!reflected.dec;
        glyph = reflected.glyph;
        glyphnum = glyph.glyphnum;
    }
    const gm = glyphnum === undefined ? null : glyphmap()[glyphnum];
    if (reflected) {
        // src/display.c:2635 map_glyphinfo(): resolve the selected glyph at
        // the destination, not the displaced terrain's color metadata.
        color = gm.sym.color;
        if (use_color() && glyph.kind === 'mon') {
            if (x === game.u.ux && y === game.u.uy) {
                const female = Upolyd(game.u) ? game.u.mfemale : game.flags.female;
                const hero_glyph = (Upolyd(game.u) || !game.flags.showrace
                    ? game.u.umonnum : game.urace.mnum)
                    + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF);
                if (!Upolyd(game.u) && glyphnum === hero_glyph) {
                    if (gc_currentgraphics.set === ROGUESET
                        && gs_symset[ROGUESET].handling === H_IBM
                        && !gs_symset[ROGUESET].nocolor)
                        color = CLR_YELLOW;
                    else if (game.flags.showrace)
                        color = CLR_WHITE;
                }
            } else if (!Hallucination() && !Is_rogue_level(game.u.uz)) {
                // API.md:639: a module color override belongs to the
                // monster at the destination, not the reflected source.
                const mon = m_at(x, y);
                const type = mon && game.extensionHost.types.monsters[monsndx(mon.data) - NUMMONS];
                if (type?.color != null && type.like === glyph.mnum)
                    color = type.color;
            }
        }
    }
    // Unresolved descriptors retain their existing tame hint until their
    // producer supplies an identity. Capture it here, never during repaint.
    const glyphflags = gm?.glyphflags ?? (glyph?.mon?.mtame ? MG_PET : 0);
    // src/display.c:2088 nul_gbuf: absent buffer entries are unexplored.
    const old = gbuf_at(x, y) ?? {
        disp_glyphnum: GLYPH_UNEXPLORED_OFF, disp_ch: ' ',
        disp_color: NO_COLOR, disp_decgfx: false, disp_attr: 0,
        disp_customcolor: 0, disp_glyphflags: MG_UNEXPL, disp_tileidx: 0,
    };
    /* src/display.c:2031 show_glyph(): unchanged glyph information leaves
       the existing dirty flag and buffered metadata alone. Descriptors
       without a numeric identity still require conservative redraws. */
    if (glyphnum === undefined || old.disp_glyphnum !== glyphnum
        || old.disp_ch !== ch || old.disp_color !== color
        || old.disp_decgfx !== !!decgfx || old.disp_attr !== (attr | 0)
        || old.disp_customcolor !== (gm?.customcolor ?? 0)
        || old.disp_glyphflags !== glyphflags
        || old.disp_tileidx !== (gm?.tileidx ?? 0)
        || game.iflags?.use_background_glyph) {
        const rows = (game.gbuf ||= []);
        (rows[y] ||= [])[x] = {
            disp_ch: ch,
            disp_color: color,
            disp_decgfx: !!decgfx,
            disp_attr: attr | 0,
            disp_glyph: glyph,
            disp_glyphnum: glyphnum,
            disp_customcolor: gm?.customcolor ?? 0,
            disp_glyphflags: glyphflags,
            disp_tileidx: gm?.tileidx ?? 0,
            disp_color256idx: gm?.color256idx ?? 0,
            disp_u: gm?.u ?? null,
            gnew: 1,
        };
        (game.gbuf_start ||= new Array(ROWNO).fill(COLNO - 1))[y]
            = Math.min(game.gbuf_start[y], x);
        (game.gbuf_stop ||= new Array(ROWNO).fill(0))[y]
            = Math.max(game.gbuf_stop[y], x);
    }
    loc.disp_ch = ch;
    loc.disp_color = color;
    loc.disp_decgfx = !!decgfx;
    loc.disp_attr = attr | 0;
    loc.disp_glyph = glyph;
    loc.gnew = 1;
}

/* the glyph buffer's unexplored entry, what glyph_at() reads after cls() */
const GLYPH_UNEXPLORED_GLYPH = Object.freeze({ kind: 'unexplored' });

// src/display.c:2088 nul_gbuf, cached metadata for the buffered tty build.
const nul_gbuf = {
    gnew: 0, disp_glyph: GLYPH_UNEXPLORED_GLYPH,
    disp_glyphnum: GLYPH_UNEXPLORED_OFF, disp_ch: ' ', disp_color: NO_COLOR,
    disp_decgfx: false, disp_attr: 0, disp_glyphflags: MG_UNEXPL,
    disp_customcolor: 0, disp_tileidx: 0, disp_color256idx: 0, disp_u: null,
};

// src/display.c:2107 clear_glyph_buffer(), reset to unexplored glyphs.
export function clear_glyph_buffer() {
    // src/decl.c:353 initializes the C buffer to zero before its first clear.
    const origin = game.gbuf?.[0]?.[0];
    const gnew = ((origin?.disp_ch ?? '\0') !== nul_gbuf.disp_ch
        || (origin?.disp_color ?? 0) !== nul_gbuf.disp_color
        || (origin?.disp_glyphflags ?? 0) !== nul_gbuf.disp_glyphflags
        || (origin?.disp_customcolor ?? 0) !== nul_gbuf.disp_customcolor
        || (origin?.disp_tileidx ?? 0) !== nul_gbuf.disp_tileidx) ? 1 : 0;
    game.gbuf = Array.from({ length: ROWNO }, () =>
        Array.from({ length: COLNO }, () => ({ ...nul_gbuf, gnew })));
    game.gbuf_start = new Array(ROWNO).fill(1);
    game.gbuf_stop = new Array(ROWNO).fill(COLNO - 1);
    const lev = game.level;
    if (!lev)
        return;
    for (let x = 1; x < COLNO; x++) {
        for (let y = 0; y < ROWNO; y++) {
            const loc = lev.at(x, y);
            if (!loc)
                continue;
            loc.disp_ch = ' ';
            loc.disp_color = NO_COLOR;
            loc.disp_decgfx = false;
            loc.disp_attr = 0;
            loc.disp_glyph = GLYPH_UNEXPLORED_GLYPH;
            loc.gnew = 0;
        }
    }
}

// C glyph_at() (display.h:200) — what the glyph buffer holds for the spot.
// A cell nothing was ever drawn to reads as unexplored, the same default C
// fills gbuf with.
export function glyph_at(x, y) {
    const loc = game.level?.at(x, y);
    if (!loc) return { kind: 'unexplored' };
    if (loc.disp_glyph) return loc.disp_glyph;
    if (loc.disp_ch && loc.disp_ch !== ' ')
        return { kind: 'cmap', cmap: cmap_names.S_stone };
    return loc.seenv ? { kind: 'nothing' } : { kind: 'unexplored' };
}

// API.md:2026-2061. A permutation carries painted glyph information, not
// live actors. Reading or repainting an image never calls newsym/reflection.
export function displayed_glyph_image(x, y) {
    return { ...(gbuf_at(x, y) ?? nul_gbuf) };
}

export function stored_glyph_image(cell) {
    const glyph = cell.glyph;
    const number = glyph.glyphnum ?? (glyph.cmap !== undefined ? cmap_to_glyph(glyph.cmap)
        : glyph.kind === 'invis' ? GLYPH_INVIS_OFF : glyph.kind === 'nothing'
            ? GLYPH_NOTHING_OFF : GLYPH_UNEXPLORED_OFF);
    const gm = glyphmap()[number];
    const sym = glyph.cmap === undefined ? null : showsym(glyph.cmap);
    return { disp_ch: sym?.ch ?? cell.ch, disp_color: use_color() ? cell.color : NO_COLOR,
        disp_decgfx: sym ? !!sym.dec : !!cell.decgfx, disp_attr: pile_attr(glyph),
        disp_glyph: glyph, disp_glyphnum: number, disp_customcolor: gm?.customcolor ?? 0,
        disp_glyphflags: gm?.glyphflags ?? 0, disp_tileidx: gm?.tileidx ?? 0,
        disp_color256idx: gm?.color256idx ?? 0, disp_u: gm?.u ?? null };
}

// FIELDS.md PresentationDocument: paint the restored buffer directly. Unlike
// flush_screen, this does not run status, reflections, vision or map selectors.
export function paint_saved_glyphs() {
    const display = game.nhDisplay;
    for (let y = 0; y < ROWNO; y++) for (let x = 1; x < COLNO; x++) {
        const g = gbuf_at(x, y) ?? nul_gbuf;
        _paint_map_cell(display, x, y, g);
        g.gnew = 0;
        if (game.level?.at(x, y)) game.level.at(x, y).gnew = 0;
    }
    game.gbuf_start = new Array(ROWNO).fill(COLNO - 1);
    game.gbuf_stop = new Array(ROWNO).fill(0);
}

export function stone_glyph_image() {
    return stored_glyph_image({ ch: ' ', color: NO_COLOR,
        glyph: { kind: 'cmap', cmap: CM.S_stone } });
}

export function remembered_glyph_image(x, y) {
    const memory = game.level.at(x, y).remembered_glyph;
    if (!memory) return stone_glyph_image();
    const image = stored_glyph_image(memory);
    // API.md:1581-1611,2054-2061: cleanup restores this square's landmark.
    const style = map_description_style(x, y, memory.glyph);
    if (style) {
        if (style.ch !== undefined) image.disp_ch = style.ch;
        if (style.decgfx !== undefined) image.disp_decgfx = style.decgfx;
        if (style.color !== undefined) image.disp_color = style.color;
    }
    return image;
}

export function show_glyph_image(x, y, image) {
    if (!image || !isok(x, y)) return;
    (game.gbuf[y] ||= [])[x] = { ...image, gnew: 1 };
    game.gbuf_start[y] = Math.min(game.gbuf_start[y], x);
    game.gbuf_stop[y] = Math.max(game.gbuf_stop[y], x);
    const loc = game.level.at(x, y);
    for (const key of ['disp_ch', 'disp_color', 'disp_decgfx', 'disp_attr', 'disp_glyph'])
        loc[key] = image[key];
    loc.gnew = 1;
}

// FIELDS PresentationDocument: sober reconstruction without observation.
// The import owner rejects hallucinated records without a saved glyph list.
export function reconstructed_glyph(x, y, memory) {
    const u = game.u, self = x === u.ux && y === u.uy;
    if (u.uswallow) {
        if (self) return stored_glyph_image(self_glyph()).disp_glyphnum;
        const dx = x - u.ux, dy = y - u.uy;
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
            const slot = (dy + 1) * 3 + dx + 1;
            const n = game.extensionHost?.types.monsters[u.ustuck.mnum - NUMMONS]?.like ?? u.ustuck.mnum;
            return GLYPH_SWALLOW_OFF + (n << 3) + (slot > 4 ? slot - 1 : slot);
        }
        return GLYPH_UNEXPLORED_OFF;
    }
    // display.c under_ground(1) clears the map without a hero update.
    if (u.uburied) return GLYPH_UNEXPLORED_OFF;
    if (Underwater() && !Is_waterlevel(u.uz)
        && (!(is_pool_or_lava(x, y) || is_ice(x, y)) || !next2u(x, y)
            || (Blind() && !self))) return GLYPH_UNEXPLORED_OFF;

    const seen = cansee(x, y), loc = game.level.at(x, y);
    const found = m_at(x, y), mon = found?.mhp > 0 && !found.msleeping_hidden ? found : null;
    const tail = !!mon && (mon.mx !== x || mon.my !== y);
    if (seen) {
        const reg = visible_region_at(x, y);
        if (reg && (ACCESSIBLE(loc.typ) || (reg.visible && is_pool_or_lava(x, y)))
            && !mon_overrides_region(mon, x, y))
            return cmap_to_glyph(reg.glyph_cmap ?? CM.S_cloud);
    }
    if (self && canspotself()) return stored_glyph_image(self_glyph()).disp_glyphnum;
    const sightflags = monster_sightflags(mon, seen, tail);
    if (sightflags !== null && !self) {
        const appearance = M_AP_TYPE(mon);
        if (appearance !== M_AP_NOTHING && !(Protection_from_shape_changers() || sensemon(mon))) {
            if (sightflags !== PHYSICALLY_SEEN) return memory;
            if (appearance === M_AP_FURNITURE) return cmap_to_glyph(mon.mappearance);
            if (appearance === M_AP_OBJECT)
                return floor_object_glyph(mimic_object(mon, x, y), x, y, false, false, false).glyph.glyphnum;
            if (appearance === M_AP_MONSTER)
                return mon.mappearance + (mon.female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF);
        }
        const n = tail ? PMNAMES.PM_LONG_WORM_TAIL : monsndx(mon.data);
        return native_monster_glyph(monster_glyph(mon, sightflags, n).glyph).glyphnum;
    }
    if (mon && !tail && mon_warning(mon)) return GLYPH_WARNING_OFF + warning_of(mon);
    if (!seen || glyph_is_invisible_at(x, y)) return memory;
    const obj = covers_objects(x, y) ? null : vobj_at(x, y);
    if (obj) return floor_object_glyph(obj, x, y, true, false, false).glyph.glyphnum;
    const trap = t_at(x, y);
    if (trap?.tseen && !covers_traps(x, y)) return cmap_to_glyph(trap_glyph(trap).cmap);
    const engraving = engraving_image(loc, engr_at(x, y));
    return engraving ? cmap_to_glyph(engraving.cmap) : terrain_glyph(loc, x, y).glyph.glyphnum;
}

// A restored overlay follows its real source, not another displayed reflection.
export function reconstructed_reflection(x, y) {
    const image = reflection_glyph(x, y);
    return image?.glyph.glyphnum ?? null;
}

// ── newsym ──
/* include/display.h:894 obj_to_glyph() — a CORPSE does NOT become an object
   glyph. It becomes `corpsenm + GLYPH_BODY_OFF`, a BODY glyph, and a body
   glyph takes the colour of the MONSTER it came from rather than
   objects[CORPSE].oc_color. Drawing every corpse the object's brown was wrong
   for every species that is not brown: seed1500's first frame differs by
   exactly one cell, a red '%' we drew brown.

   The symbol is unchanged, because def_oc_syms[FOOD_CLASS] and the body
   glyph's symbol are both '%'. */
// include/display.h:806 obj_is_generic() — an undetailed (!dknown) potion,
// real/glass gem, or spellbook displays as its CLASS's generic glyph.
function obj_is_generic(obj) {
    return !obj.dknown
           && (obj.oclass === OCLASSES.POTION_CLASS
               || (obj.otyp >= ONAMES.FIRST_REAL_GEM
                   && obj.otyp <= ONAMES.LAST_GLASS_GEM)
               || (obj.otyp >= ONAMES.FIRST_SPELL
                   && obj.otyp <= ONAMES.LAST_SPELL));
}

function pile_attr(glyph) {
    return glyph?.pile && game.flags?.hilite_pile
           && game.flags?.use_inverse !== false ? TERM_INVERSE : 0;
}

/* include/display.h: vobj_at(), the actual per-square pile head. */
export function vobj_at(x, y) {
    return game.level?.objectAt(x, y) || null;
}

function floor_object_glyph(obj, x, y, piletop = true,
                            suppressHallucination = false, observe = true) {
    if (!suppressHallucination && Hallucination()) {
        /* include/display.h statue_to_glyph(): hallucinated statues sample
           a monster and then its gender. Retain both values because custom
           representations can distinguish the two glyph ranges. */
        if (obj.otyp === ONAMES.STATUE) {
            const mnum = rn2_on_display_rng(NUMMONS);
            const female = rn2_on_display_rng(2);
            const mptr = game.mons?.[mnum];
            return {
                ch: mptr ? (showsym_mon(mptr.mlet) || '?') : '?',
                color: mptr?.mcolor ?? NO_COLOR,
                dec: false,
                glyph: { kind: 'mon', hallucinated_statue: true, mnum, female,
                    glyphnum: mnum + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF) },
                attr: 0,
            };
        }
        return random_object_glyph(x, y);
    }
    /* src/display.c:340 _map_location() — if the object would display as
       generic but the hero can see the spot from nearby (same radius as
       distant_name(): r = max(u.xray_range, 2), neardist = 2r²−r), mark
       it as seen up close first; it is then drawn as the specific object. */
    let generic = obj_is_generic(obj);
    let glyphOtyp = generic ? (obj.oclass ?? OCLASSES.RANDOM_CLASS)
                            : obj.otyp;
    /* map_object() tests glyph_is_generic_object(), not obj_is_generic(),
       before observing a nearby object.  That distinction matters for the
       zeroed fake object used by display_monster(): a generic gem carried by
       that fake has oclass 0, so C maps it as STRANGE_OBJECT and does not
       identify it merely because it is nearby. */
    const recognizedGeneric = generic
        && glyphOtyp > ONAMES.STRANGE_OBJECT
        && glyphOtyp < ONAMES.FIRST_OBJECT - 1;
    if (observe && x !== undefined && recognizedGeneric && cansee(x, y)
        && !Hallucination()) {
        const r = ((game.u?.xray_range ?? -1) > 2) ? game.u.xray_range : 2;
        const neardist = r * r * 2 - r;
        if (distu(x, y) <= neardist)
            observe_object(obj);
    }
    generic = obj_is_generic(obj);
    glyphOtyp = generic ? (obj.oclass ?? OCLASSES.RANDOM_CLASS) : obj.otyp;
    // Phase2 API: custom types have native prototype glyphs, separate identities.
    if (!generic)
        glyphOtyp = extensionObjectType(obj.otyp)?.like ?? glyphOtyp;
    const oc = game.objects?.[glyphOtyp];
    const glyphClass = oc?.oc_class ?? obj.oclass;
    let color = oc?.oc_color ?? NO_COLOR;
    let sym = showsym_oc(glyphClass) || '?';
    /* src/display.c:2806 map_glyphinfo(). A configured boulder symbol
       replaces the ordinary rock-class symbol for boulders only. */
    if (glyphOtyp === ONAMES.BOULDER)
        sym = showsym_other(SYM_BOULDER) || sym;
    /* the glyph descriptor mirrors C's obj_to_glyph(): a statue and a corpse
       get their own glyph ranges (GLYPH_STATUE_OFF / GLYPH_BODY_OFF), which
       is what glyph_is_statue() tests in do_screen_description() */
    const gdesc = { kind: 'obj', otyp: glyphOtyp, oclass: glyphClass,
                    actual_otyp: obj.otyp,
                    corpsenm: obj.corpsenm,
                    statue: obj.otyp === ONAMES.STATUE && obj.corpsenm >= 0,
                    body: obj.otyp === ONAMES.CORPSE && obj.corpsenm >= 0 };
    if (piletop && (game.level?.objects || []).includes(obj)
        && game.level.objectsAt(x, y).length > 1)
        gdesc.pile = true;

    /* include/display.h:950 statue_to_glyph() — a STATUE becomes
       corpsenm + GLYPH_STATUE_*_OFF, i.e. it is drawn with the MONSTER's
       symbol and colour, not the object's. Unlike a corpse, where only the
       colour changes because both glyphs use '%', a statue's SYMBOL changes
       too: we were drawing '`' where C draws the creature's letter. */
    if (obj.otyp === ONAMES.STATUE && obj.corpsenm >= 0) {
        /* src/display.c:2829 — the statue takes the MONSTER's symbol
           but the STATUE OBJECT's colour:
               sym.symidx = mons[offset].mlet + SYM_OFF_M;
               obj_color(STATUE);
           so a grid bug statue is an 'x' in stone grey, not in the
           grid bug's magenta. */
        const mptr = game.mons?.[obj.corpsenm];
        if (mptr)
            sym = showsym_mon(mptr.mlet) || sym;
        color = game.objects?.[ONAMES.STATUE]?.oc_color ?? color;
    } else if (obj.otyp === ONAMES.CORPSE && obj.corpsenm >= 0) {
        color = game.mons?.[obj.corpsenm]?.mcolor ?? color;
    } else if (generic) {
        /* include/display.h:940 generic_obj_to_glyph() — the generic glyph
           is oclass + GLYPH_OBJ_OFF, whose colour comes from the dummy
           class entry objects[oclass] (grey), not from the shuffled
           description of the specific otyp. */
        gdesc.generic = true;
    }
    // include/display.h:936-960 corpse, object and statue glyph ranges.
    if (gdesc.statue) {
        const female = (obj.spe & CORPSTAT_GENDER) === CORPSTAT_FEMALE;
        gdesc.glyphnum = gdesc.corpsenm + (female
            ? (gdesc.pile ? GLYPH_STATUE_FEM_PILETOP_OFF : GLYPH_STATUE_FEM_OFF)
            : (gdesc.pile ? GLYPH_STATUE_MALE_PILETOP_OFF : GLYPH_STATUE_MALE_OFF));
    } else if (gdesc.body) {
        gdesc.glyphnum = gdesc.corpsenm
            + (gdesc.pile ? GLYPH_BODY_PILETOP_OFF : GLYPH_BODY_OFF);
    } else {
        gdesc.glyphnum = gdesc.otyp
            + (gdesc.pile ? GLYPH_OBJ_PILETOP_OFF : GLYPH_OBJ_OFF);
    }
    return { ch: sym, color, dec: false, glyph: gdesc,
             attr: pile_attr(gdesc) };
}

// API.md reflect: unlike map_object, a reflection never observes an object or
// writes hero memory. Monster sources use their real species, including tails.
function reflection_glyph(x, y) {
    let mnum, female;
    if (game.u.ux === x && game.u.uy === y) {
        // include/display.h hero_glyph, with the API's display-RNG substitute.
        mnum = Hallucination() ? rn2_on_display_rng(NUMMONS)
            : Upolyd(game.u) || !game.flags.showrace ? game.u.umonnum : game.urace.mnum;
        female = !!(Upolyd(game.u) ? game.u.mfemale : game.flags.female);
    } else {
        const mon = m_at(x, y);
        if (!mon) {
            const obj = game.level.objectAt(x, y);
            return obj ? floor_object_glyph(obj, x, y, true, false, false) : null;
        }
        mnum = Hallucination() ? rn2_on_display_rng(NUMMONS) : monsndx(mon.data);
        female = !!mon.female;
    }
    const type = !Hallucination() && game.extensionHost.types.monsters[mnum - NUMMONS];
    if (type) mnum = type.like;
    return { ch: showsym_mon(game.mons[mnum].mlet), dec: false,
        glyph: { kind: 'mon', mnum, female,
            glyphnum: mnum + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF) } };
}

// API.md:1981-1996. Callers validate coordinates before touching the overlay.
export function reflect_glyph(sx, sy, x, y) {
    const overlays = game.extensionHost.reflections, key = `${x},${y}`;
    const old = overlays.get(key), cell = gbuf_at(x, y) ?? nul_gbuf;
    const entry = { sx, sy, x, y, base: old?.base
        ?? [cell.disp_ch, cell.disp_color, cell.disp_decgfx, cell.disp_attr, cell.disp_glyph] };
    overlays.set(key, entry);
    show_glyph_cell(x, y, ...entry.base);
    return entry.present;
}

export function unreflect_glyph(x, y) {
    game.extensionHost.reflections.delete(`${x},${y}`);
    newsym(x, y);
    return true;
}

/* include/display.h random_obj_to_glyph(). This deliberately bypasses the
   hallucination dispatch in floor_object_glyph(): a random CORPSE needs one
   additional display-RNG draw for its body species. */
function random_object_glyph(x, y) {
    const otyp = rn2_on_display_rng(
        ONAMES.NUM_OBJECTS - ONAMES.FIRST_OBJECT) + ONAMES.FIRST_OBJECT;
    const obj = {
        otyp,
        oclass: game.objects?.[otyp]?.oc_class,
        corpsenm: otyp === ONAMES.CORPSE
            ? rn2_on_display_rng(NUMMONS) : -1,
        quan: 1,
        dknown: 1,
    };
    return floor_object_glyph(obj, x, y, false, true);
}

/* src/display.c map_object(). A hallucinated statue's visible monster glyph
   and remembered random-object glyph are intentionally different. */
function mapped_object_glyphs(obj, x, y, piletop = true) {
    const shown = floor_object_glyph(obj, x, y, piletop);
    const remembered = game.level?.flags?.hero_memory
        && Hallucination() && obj.otyp === ONAMES.STATUE
        ? random_object_glyph(x, y) : shown;
    return { shown, remembered };
}

/* swallowed() state: last drawn position (C statics) */
let swallowed_lastx = 0, swallowed_lasty = 0;

// FIELDS drawnGlyphs: install the position saved by swallowed(1), without
// redrawing the box or advancing display RNG during portable restoration.
export function restore_swallowed_view() {
    if (game.u.uswallow) {
        swallowed_lastx = game.u.ux;
        swallowed_lasty = game.u.uy;
    }
}

// src/display.c:1332 swallowed() — display the hero surrounded by the
// engulfer's interior. first=1 clears the screen and redraws the status
// line; later calls just erase the old 3x3 patch.
export async function swallowed(first) {
    const u = game.u;

    if (first) {
        await cls();
        await bot();
    } else {
        for (let y = swallowed_lasty - 1; y <= swallowed_lasty + 1; y++)
            for (let x = swallowed_lastx - 1; x <= swallowed_lastx + 1; x++)
                if (isok(x, y))
                    show_glyph_cell(x, y, ' ', NO_COLOR, false, 0,
                                    { kind: 'unexplored' });
    }

    const swallower = u.ustuck ? game.mons[u.ustuck.mnum] : null;
    const swcolor = swallower?.mcolor ?? NO_COLOR;
    const sw = (name) => {
        const idx = defsyms.findIndex(d => d.name === name);
        const s = showsym(idx);
        return { ch: s ? s.ch : '?', dec: s ? s.dec : false, cmap: idx };
    };
    const put = (x, y, name) => {
        const g = sw(name);
        // include/display.h swallow_to_glyph(): retain the species chosen by
        // this draw, including the hallucinated one, for a pure later repaint.
        const mnum = Hallucination() ? rn2_on_display_rng(NUMMONS) : u.ustuck.mnum;
        const color = game.mons?.[mnum]?.mcolor ?? swcolor;
        show_glyph_cell(x, y, g.ch, color, g.dec, 0,
                        { kind: 'swallow', cmap: g.cmap, mnum,
                          glyphnum: GLYPH_SWALLOW_OFF + (mnum << 3) + g.cmap - CM.S_sw_tl });
    };
    const left_ok = isok(u.ux - 1, u.uy);
    const rght_ok = isok(u.ux + 1, u.uy);

    if (isok(u.ux, u.uy - 1)) {
        if (left_ok) put(u.ux - 1, u.uy - 1, 'S_sw_tl');
        put(u.ux, u.uy - 1, 'S_sw_tc');
        if (rght_ok) put(u.ux + 1, u.uy - 1, 'S_sw_tr');
    }
    if (left_ok) put(u.ux - 1, u.uy, 'S_sw_ml');
    display_self();
    if (rght_ok) put(u.ux + 1, u.uy, 'S_sw_mr');
    if (isok(u.ux, u.uy + 1)) {
        if (left_ok) put(u.ux - 1, u.uy + 1, 'S_sw_bl');
        put(u.ux, u.uy + 1, 'S_sw_bc');
        if (rght_ok) put(u.ux + 1, u.uy + 1, 'S_sw_br');
    }

    swallowed_lastx = u.ux;
    swallowed_lasty = u.uy;
}

/* src/display.c:1395 under_water().  Ordinary vision is replaced by the
   liquid squares in the hero's immediate neighborhood.  A full update calls
   cls(), whose message-window flush is also the blocking --More-- C displays
   when a swimming-only form first enters a pool. */
let underwater_lastx = 0, underwater_lasty = 0;
let underwater_delayed = false;

// FIELDS drawnGlyphs: restore the cache set by display.c under_water(1),
// without redrawing, changing remembered state, or consuming display RNG.
export function restore_underwater_view() {
    if (Underwater() && !Is_waterlevel(game.u.uz) && !game.u.uswallow) {
        underwater_lastx = game.u.ux;
        underwater_lasty = game.u.uy;
        underwater_delayed = false;
    }
}

// src/display.c:1490 under_ground() — very restricted display: you can
// only see yourself. Swallowing has a higher precedence than under ground.
let underground_delayed = false;

export async function under_ground(mode) {
    if (game.u?.uswallow)
        return;

    /* full update */
    if (mode === 1 || underground_delayed) {
        await cls();
        underground_delayed = false;

    /* delayed full update */
    } else if (mode === 2) {
        underground_delayed = true;
        return;

    /* limited update */
    } else {
        newsym(game.u.ux, game.u.uy);
    }
}

export async function under_water(mode) {
    const u = game.u;
    if (!u || Is_waterlevel(u.uz) || u.uswallow)
        return;

    if (mode === 1 || underwater_delayed) {
        await cls();
        underwater_delayed = false;
    } else if (mode === 2) {
        underwater_delayed = true;
        return;
    } else {
        for (let y = underwater_lasty - 1; y <= underwater_lasty + 1; y++)
            for (let x = underwater_lastx - 1; x <= underwater_lastx + 1; x++)
                if (isok(x, y))
                    show_glyph_cell(x, y, ' ', NO_COLOR, false, 0,
                                    { kind: 'unexplored' });
    }

    for (let x = u.ux - 1; x <= u.ux + 1; x++)
        for (let y = u.uy - 1; y <= u.uy + 1; y++) {
            if (!isok(x, y)
                || (!is_pool_or_lava(x, y)
                    && game.level?.at(x, y)?.typ !== ICE))
                continue;
            if (Blind() && (x !== u.ux || y !== u.uy))
                show_glyph_cell(x, y, ' ', NO_COLOR, false, 0,
                                { kind: 'unexplored' });
            else
                newsym(x, y);
        }

    underwater_lastx = u.ux;
    underwater_lasty = u.uy;
}

// src/display.c:1574 see_nearby_objects() — mark the top object of nearby
// stacks as having been seen, and if that object was being displayed as
// generic, redisplay it as specific.  Called from u_on_newpos() whenever the
// hero moves on the same level.
export function see_nearby_objects() {
    const x = game.u.ux, y = game.u.uy;
    /* these 'r' and 'neardist' calculations match distant_name(objnam.c) */
    const r = ((game.u?.xray_range ?? -1) > 2) ? game.u.xray_range : 2;
    const neardist = r * r * 2 - r;

    for (let iy = y - r; iy <= y + r; ++iy)
        for (let ix = x - r; ix <= x + r; ++ix) {
            if (!isok(ix, iy))
                continue;
            /* skip if no object or the object has already been marked as
               having been seen up close */
            const obj = vobj_at(ix, iy);
            if (!obj || obj.dknown)
                continue;
            /* skip if the spot can't be seen or is too far (diagonal) */
            if (!cansee(ix, iy) || distu(ix, iy) > neardist)
                continue;

            const was_generic = obj_is_generic(obj);
            observe_object(obj);
            /* C tests the remembered glyph: only a generic-displayed
               object needs a redisplay after being observed */
            if (was_generic)
                newsym(ix, iy);
        }
}

// src/display.c:483 show_mon_or_warn(), clear a stale object-layer marker.
function show_mon_or_warn(x, y, monglyph) {
    if (glyph_is_invisible_at(x, y)) {
        unmap_object(x, y);
        const obj = cansee(x, y) ? vobj_at(x, y) : null;
        if (obj)
            map_object(obj, false);
    }
    show_glyph_cell(x, y, monglyph.ch, monglyph.color, monglyph.decgfx,
                    monglyph.attr, monglyph.glyph);
}

// src/display.c:970-974,1047-1053: no observation or random draw.
function monster_sightflags(mon, seen, worm_tail) {
    if (!mon) return null;
    const visible = seen
        ? mon_visible(mon) || (!worm_tail && (tp_sensemon(mon) || match_warn_of_mon(mon)))
        : tp_sensemon(mon) || match_warn_of_mon(mon) || (see_with_infrared(mon) && mon_visible(mon));
    if (visible) return seen ? PHYSICALLY_SEEN : 0;
    return Detect_monsters() && !worm_tail ? DETECTED : null;
}

// src/display.c:599-619. The caller selects any random species first.
function monster_glyph(mon, sightflags, mnum) {
    const female = !!mon.female, pet = mon.mtame && !Hallucination();
    const detected = !pet && sightflags === DETECTED;
    const glyphnum = mnum + (pet ? (female ? GLYPH_PET_FEM_OFF : GLYPH_PET_MALE_OFF)
        : detected ? (female ? GLYPH_DETECT_FEM_OFF : GLYPH_DETECT_MALE_OFF)
        : female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF);
    const shown = game.mons[mnum];
    return { ch: showsym_mon(shown.mlet), color: shown.mcolor, decgfx: false,
        attr: detected && game.flags?.use_inverse !== false ? TERM_INVERSE : 0,
        glyph: { kind: 'mon', mon, mnum, female, detected, glyphnum } };
}

// src/display.c:564-575: the zeroobj disguise passed to map_object().
function mimic_object(mon, x, y) {
    const corpsenm = mon.mcorpsenm ?? mon.mextra?.mcorpsenm ?? NON_PM;
    return { ox: x, oy: y, otyp: mon.mappearance,
        corpsenm: corpsenm !== NON_PM ? corpsenm : PMNAMES.PM_TENGU,
        oclass: OCLASSES.RANDOM_CLASS, quan: 0, spe: 0, dknown: 0 };
}

// src/display.c:514 display_monster(), including an overridden mimic glyph.
function display_monster(x, y, mon, sightflags, worm_tail) {
    const mon_mimic = M_AP_TYPE(mon) !== M_AP_NOTHING;
    const sensed = mon_mimic && (Protection_from_shape_changers() || sensemon(mon));
    const female = !!mon.female;

    // A physically seen disguise updates memory even when sensing reveals
    // the real monster afterward. Its hallucination draws still occur.
    if (mon_mimic && sightflags === PHYSICALLY_SEEN) {
        switch (M_AP_TYPE(mon)) {
        default:
            impossible(`display_monster:  bad m_ap_type value [ = ${mon.m_ap_type} ]`);
            // fall through
        case M_AP_NOTHING: {
            const g = mon_to_glyph(mon, rn2_on_display_rng);
            show_glyph_cell(x, y, g.ch, g.color, g.decgfx, 0, g.glyph);
            break;
        }
        case M_AP_FURNITURE: {
            const sym = mon.mappearance;
            const s = showsym(sym);
            const g = { ch: s.ch, color: defsyms[sym].color, decgfx: !!s.dec,
                glyph: { kind: 'cmap', cmap: sym, glyphnum: cmap_to_glyph(sym) } };
            const loc = game.level.at(x, y);
            loc.remembered_glyph = g;
            if (!sensed) {
                show_glyph_cell(x, y, g.ch, g.color, g.decgfx, 0, g.glyph);
                loc.lastseentyp = cmap_to_type(sym);
            }
            break;
        }
        case M_AP_OBJECT: {
            const obj = mimic_object(mon, x, y);
            map_object(obj, !sensed);
            break;
        }
        case M_AP_MONSTER: {
            const mnum = Hallucination() ? rn2_on_display_rng(NUMMONS) : mon.mappearance;
            const shown = game.mons[mnum];
            const glyphnum = mnum + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF);
            show_glyph_cell(x, y, showsym_mon(shown.mlet), shown.mcolor, false, 0,
                { kind: 'mon', mon, mnum, female, detected: false, glyphnum });
            break;
        }
        }
    }

    if (!mon_mimic || sensed) {
        const mnum = Hallucination() ? rn2_on_display_rng(NUMMONS)
            : worm_tail ? PMNAMES.PM_LONG_WORM_TAIL : monsndx(mon.data);
        show_mon_or_warn(x, y, monster_glyph(mon, sightflags, mnum));
        mon.meverseen = 1;
    }
}

// src/display.c:715 suppress_map_output(), including the hangup build guard.
export function suppress_map_output() {
    const state = game.program_state || {};
    return !!(game.in_mklev || state.saving || state.restoring || state.done_hup);
}

export function newsym(x, y) {
    /* src/display.c:926 — don't try to produce map output when level is in
       a state of flux (_suppress_map_output: in_mklev, saving, restoring).
       Without this, an object placed during level GENERATION could pass the
       cansee() test against the PREVIOUS level's vision array and write
       itself into the new level's map memory: seed0373's sokoban arrival
       remembered a spellbook in a dark room the hero had never seen. */
    if (suppress_map_output())
        return;
    if (!isok(x, y)) {
        const message = `newsym: attempting screen update for <${x},${y}>`;
        if (x < 0 || y < 0 || x > COLNO - 1 || y > ROWNO - 1)
            throw new Error(message);
        return impossible(message);
    }
    const loc = game.level?.at(x, y);
    if (!loc) return;

    /* src/display.c:939. The swallowed view owns the map. Ordinary
       newsym() calls may repaint only the hero's center cell. */
    if (game.u?.uswallow) {
        if (game.u.ux === x && game.u.uy === y) {
            display_self();
        }
        return;
    }

    /* src/display.c:944: underwater updates are adjacent liquid or ice. */
    if (Underwater() && !Is_waterlevel(game.u.uz)
        && (!(is_pool_or_lava(x, y) || is_ice(x, y)) || !next2u(x, y)))
        return;

    /* src/display.c:967 — `lev->waslit = (lev->lit != 0)`, inside newsym's
       cansee() branch and BEFORE the hero-specific handling, so the hero's own
       square is updated too. C deliberately uses lev->lit rather than
       templit(): otherwise a non-permanently lit area just out of sight would
       stay remembered as lit ("the light pool problem"). Without this, a
       square that a scroll of light had just lit kept waslit clear, so
       back_to_glyph picked S_corr over S_litcorr and the corridor stayed
       default-coloured instead of white. */
    if (cansee(x, y))
        loc.waslit = loc.lit ? 1 : 0;

    /* src/display.c:993 — a visible gas-cloud region covers the spot:
       normal region shown only on accessible positions, but poison clouds
       and steam clouds also shown above lava, pools and moats. Sensed or
       adjacent-visible monsters take precedence over the cloud. */
    if (cansee(x, y)) {
        const reg = visible_region_at(x, y);
        if (reg && (ACCESSIBLE(loc.typ)
                    || (reg.visible && is_pool_or_lava(x, y)))) {
            const mon0 = game.level?.monAt instanceof Map
                ? game.level.monAt.get(`${x},${y}`)
                : (game.level?.monsters || [])
                    .find(m => m.mx === x && m.my === y && m.mhp > 0);
            if (!mon_overrides_region(mon0?.mhp > 0 ? mon0 : null, x, y)) {
                show_region(reg, x, y);
                return;
            }
        }
    }

    if (game.u?.ux === x && game.u?.uy === y) {
        /* src/display.c:1043 — out of sight (blind), the hero's own square
           is mapped by touch: feel_location() applies its own dark-floor
           rule, `flags.dark_room ? S_darkroom : S_stone`, rather than
           DARKROOMSYM. The difference shows on the Rogue level, where
           DARKROOMSYM is S_stone but the Rogue symset draws S_darkroom as
           '.', so the vacated square stays a dot behind a blind hero. */
        if (!cansee(x, y)) {
            feel_location(game.u.ux, game.u.uy); /* forces an update */
            if (canspotself())
                display_self();
            return;
        }
        /* Hero. Map memory keeps the topmost non-monster layer, so an object
           underfoot is what the cell reverts to after stepping off —
           src/display.c _map_location() sets lev->glyph to the object glyph,
           and display_self() draws '@' over it.
           include/display.h:246 maybe_display_usteed() — while riding, the
           hero's square shows the STEED's glyph, not '@'. */
        const under = covers_objects(x, y) ? null : vobj_at(x, y);
        /* src/display.c:455 _map_location(): objects, then a seen trap,
           then the engraving, then the background. The trap arm matters
           here when the hero is blind on a trap just triggered (seetrap()
           ran before the blindness): feel_location() remembers '^', which
           is what the square shows once the hero steps off it. */
        const trapHere = !under ? t_at(x, y) : null;
        const trapg = (trapHere && trapHere.tseen && !covers_traps(x, y))
            ? trap_glyph(trapHere) : null;
        const mapped = under ? mapped_object_glyphs(under, x, y) : null;
        const tg = mapped?.shown
                   ?? (trapg ? { ...trapg,
                                 glyph: { kind: 'cmap', cmap: trapg.cmap } }
                             : (engraving_glyph(loc, x, y)
                                ?? terrain_glyph(loc, x, y)));
        const memg = mapped?.remembered ?? tg;
        if (canspotself())
            display_self(); /* the steed, the disguise, or the hero */
        else
            show_glyph_cell(x, y, tg.ch, tg.color, tg.dec, pile_attr(tg.glyph),
                            tg.glyph ?? { kind: 'cmap', cmap: tg.cmap });
        if (game.level?.flags?.hero_memory)
            loc.remembered_glyph = { ch: memg.ch, color: memg.color,
                                     decgfx: memg.dec,
                                     glyph: memg.glyph
                                         ?? { kind: 'cmap', cmap: memg.cmap } };
        update_lastseentyp(x, y);   /* _map_location(x, y, !see_self) */
        return;
    }

    // src/display.c newsym() picks in priority order: hero, then monster, then
    // object, then trap, then terrain. Only the cell in sight is redrawn; a
    // remembered glyph is what the hero recalls of somewhere no longer
    // visible. Memory (lev->glyph in C, _map_location()) stores the object
    // layer too — a monster is drawn OVER it and is not itself remembered.
    if (cansee(x, y)) {
        const mon0 = game.level?.monAt instanceof Map
            ? game.level.monAt.get(`${x},${y}`)
            : (game.level?.monsters || [])
                .find(m => m.mx === x && m.my === y && m.mhp > 0
                           && !m.msleeping_hidden);
        const mon = mon0?.mhp > 0 ? mon0 : null;
        /* display.c:970 is_worm_tail().  A tail square maps to the worm,
           but the monster's own coordinates remain at its head.  Since this
           square is visible, mon_visible() is enough to see the tail; using
           canspotmon() would incorrectly test cansee() at the distant head. */
        const wormTail = !!(mon && (mon.mx !== x || mon.my !== y));
        const sightflags = monster_sightflags(mon, true, wormTail);
        const spotMon = sightflags !== null;
        /* src/display.c:1029, a warning glyph takes precedence over a
           remembered invisible-monster marker. */
        if (!spotMon && mon && mon_warning(mon) && !wormTail) {
            let wl = Hallucination()
                ? rn2_on_display_rng(5) + 1
                : ((mon.m_lev ?? 0) / 4) | 0;
            if (wl > 5) wl = 5;
            if (wl < 1) wl = 1;
            const warncolor = [CLR_WHITE, 1, 1, 1, 5, 13];
            clear_invisible_memory(x, y);
            show_glyph_cell(x, y, String(wl), warncolor[wl], false, 0,
                            { kind: 'warn', wl });
            return;
        }
        /* src/display.c:1031 — an 'I' stays mapped until some action proves
           that it is stale. Merely seeing the square again is not proof. */
        if (!spotMon && glyph_is_invisible_at(x, y)) {
            map_invisible(x, y);
            return;
        }

        /* _map_location: vobj_at(x,y) && !covers_objects(x,y) -- a pool or
           lava square hides what floats... sinks under it. */
        const obj = covers_objects(x, y) ? null : vobj_at(x, y);
        const seenTrap = !obj ? t_at(x, y) : null;
        const trapg = seenTrap?.tseen && !covers_traps(x, y)
            ? trap_glyph(seenTrap) : null;
        const mapped = obj ? mapped_object_glyphs(obj, x, y) : null;
        const memg = mapped?.remembered ?? (trapg ? {
                ...trapg,
                glyph: { kind: 'cmap', cmap: trapg.cmap },
            }
                : (engraving_glyph(loc, x, y)
                   || terrain_glyph(loc, x, y)));
        if (game.level?.flags?.hero_memory)
            loc.remembered_glyph = { ch: memg.ch, color: memg.color,
                                     decgfx: memg.dec,
                                     glyph: memg.glyph
                                         ?? { kind: 'cmap', cmap: memg.cmap } };
        update_lastseentyp(x, y);   /* _map_location(x, y, 1) */

        if (spotMon) {
            display_monster(x, y, mon, sightflags, wormTail);
            return;
        }

        if (obj) {
            const shown = mapped.shown;
            show_glyph_cell(x, y, shown.ch, shown.color, shown.dec,
                            shown.attr, shown.glyph);
            return;
        }
    } else {
        /* src/display.c:1047, sensed tails are shown by telepathy or
           specific warning; monster detection alone shows only the head. */
        const mon = m_at(x, y);
        const wormTail = !!(mon && (mon.mx !== x || mon.my !== y));
        const sightflags = monster_sightflags(mon, false, wormTail);
        if (sightflags !== null) {
            display_monster(x, y, mon, sightflags, wormTail);
            return;
        }
    }

    /* src/display.c:455 _map_location() — the TRAP layer sits between the
       object layer and the engraving/background one:
           else if ((trap = t_at(x,y)) && trap->tseen && !covers_traps(x,y))
               map_trap(trap, show);
       It was missing entirely, so a trap the hero had already discovered was
       never drawn: seed0002 knew about the dart trap at (75,12) with tseen
       set from step 87 on and still painted plain floor there. */
    {
        /* _map_location's chain: the OBJECT arm comes first, so a trap under
           a visible object never reaches map_trap — the corpse on seed0004's
           bear trap keeps showing '%' after the trap is found. */
        const trap = t_at(x, y);
        const objhere = !covers_objects(x, y)
            && (game.level?.objects || [])
                   .some(o => o.ox === x && o.oy === y);
        if (!objhere && trap && trap.tseen && !covers_traps(x, y)
            && cansee(x, y)) {
            const tg = trap_glyph(trap);
            if (game.level?.flags?.hero_memory)
                loc.remembered_glyph = { ch: tg.ch, color: tg.color,
                                         decgfx: false,
                                         glyph: { kind: 'cmap', cmap: tg.cmap } };
            show_glyph_cell(x, y, tg.ch, tg.color, false, 0,
                            { kind: 'cmap', cmap: tg.cmap });
            return;
        }
    }

    /* src/display.c:422 map_location():
     *
     *     if (spot_shows_engravings(x, y)
     *         && (ep = engr_at(x, y)) != 0 && !covers_traps(x, y)) {
     *         if (cansee(x, y)) ep->erevealed = 1;
     *         map_engraving(ep, 0);
     *     } else {
     *         map_background(x, y, 0);
     *     }
     *
     * An engraving REPLACES the background glyph. We generate engravings
     * (js/engrave.js) but drew the plain floor over them, so seed0105's very
     * first frame was one cell wrong and every one of its 30 steps failed.
     */
    /* src/display.c newsym(), the out-of-sight arm: a dangerous monster the
       hero cannot see but is Warned of floats above the memory as a digit.
       display_warning() -> warning_of(): level/4 clamped to 1..5; colors from
       drawing.c def_warnsyms (1-3 red, 4 magenta, 5 bright magenta). */
    if (!cansee(x, y)) {
        const wmon = m_at(x, y);
        if (wmon && mon_warning(wmon) && wmon.mx === x && wmon.my === y) {
            let wl = Hallucination()
                ? rn2_on_display_rng(5) + 1
                : ((wmon.m_lev ?? 0) / 4) | 0;
            if (wl > 5) wl = 5;
            if (wl < 1) wl = 1;
            const warncolor = [CLR_WHITE, 1, 1, 1, 5, 13];
            clear_invisible_memory(x, y);
            show_glyph_cell(x, y, String(wl), warncolor[wl], false, 0,
                            { kind: 'warn', wl });
            return;
        }
    }

    const tg = engraving_glyph(loc, x, y) || terrain_glyph(loc, x, y);
    // Only update display/memory if cell is IN_SIGHT (lit and visible)
    if (cansee(x, y)) {
        show_glyph_cell(x, y, tg.ch, tg.color, tg.dec, 0,
                        tg.glyph ?? { kind: 'cmap', cmap: tg.cmap });
        if (game.level?.flags?.hero_memory) {
            loc.remembered_glyph = { ch: tg.ch, color: tg.color, decgfx: tg.dec,
                                     glyph: tg.glyph
                                         ?? { kind: 'cmap', cmap: tg.cmap } };
        }
    } else if (loc.remembered_glyph) {
        /* src/display.c:1058 — memory of a dark place that was displayed lit
           (night vision, or darkened out of sight) is manually corrected to
           match waslit once the spot is out of sight:
           - the rogue level uses S_stone for both dark floor and corridor;
           - otherwise !waslit reverts S_litcorr to S_corr and S_room to
             DARKROOMSYM, which with dark_room off is S_stone — the classic
             "dark room floors vanish when you leave". C rewrites lev->glyph
             and shows it. */
        const remcmap = loc.remembered_glyph.glyph?.cmap;
        if (Is_rogue_level(game.u.uz)) {
            if (remcmap === CM.S_litcorr && loc.typ === CORR)
                loc.remembered_glyph = { ch: '#', color: NO_COLOR,
                                         decgfx: false,
                                         glyph: { kind: 'cmap',
                                                  cmap: CM.S_corr } };
            else if (remcmap === CM.S_room && loc.typ === ROOM
                     && !loc.waslit)
                loc.remembered_glyph = { ch: ' ', color: NO_COLOR,
                                         decgfx: false,
                                         glyph: { kind: 'cmap',
                                                  cmap: CM.S_stone } };
        } else if (!loc.waslit || dark_room_color()) {
            /* flags.dark_room defaults ON in 5.0 (optlist.h:264 opt_out On),
               so a remembered floor out of sight becomes DARKROOMSYM ==
               S_darkroom. It is wire-invisible: init_showsyms copies
               showsyms[S_room] into showsyms[S_darkroom] (display.c:1851)
               and its CLR_BLACK collapses to the default foreground, so the
               cell still records as an uncoloured '·'. The IDENTITY matters
               to code that compares memory, e.g. pick_lock's learned test. */
            if (loc.typ === CORR && remcmap === CM.S_litcorr)
                loc.remembered_glyph = { ch: '#', color: NO_COLOR,
                                         decgfx: false,
                                         glyph: { kind: 'cmap',
                                                  cmap: CM.S_corr } };
            else if (remcmap === CM.S_room && loc.typ === ROOM)
                loc.remembered_glyph = darkroomsym_cell();
        }
        // Out of sight but remembered — show remembered glyph
        show_glyph_cell(x, y, loc.remembered_glyph.ch,
            loc.remembered_glyph.color, loc.remembered_glyph.decgfx,
            pile_attr(loc.remembered_glyph.glyph),
            loc.remembered_glyph.glyph);
    } else {
        /* src/display.c map_location(): out of sight with NO memory is
           GLYPH_UNEXPLORED — painted blank. Without this, a glyph drawn
           here by the sensed/infravision arm above survives after the
           monster leaves. */
        show_glyph_cell(x, y, ' ', NO_COLOR, false, 0,
                        { kind: 'unexplored' });
    }
}

// src/display.c:1863 newsym_force()
export function newsym_force(x, y) {
    newsym(x, y);
    const rows = (game.gbuf ||= []);
    const g = ((rows[y] ||= [])[x] ||= { ...nul_gbuf });
    g.gnew = 1;
    (game.gbuf_start ||= new Array(ROWNO).fill(COLNO - 1))[y]
        = Math.min(game.gbuf_start[y], x);
    (game.gbuf_stop ||= new Array(ROWNO).fill(0))[y]
        = Math.max(game.gbuf_stop[y], x);
}

/* region.js is already an input to display.js, so publish this redraw hook
   without adding the reverse module import. */
game._newsym_ref = newsym;


// include/engrave.h:50 spot_shows_engravings(), include/display.h:633
// engraving_to_glyph() -> engraving_to_defsym(), include/defsym.h:114,118.
//
// S_engroom and S_engrcorr are both CLR_BRIGHT_BLUE; only the character
// differs, and it is picked from the terrain the engraving sits on.
function engraving_glyph(loc, x, y) {
    const ep = engr_at(x, y), image = engraving_image(loc, ep);
    if (image && cansee(x, y)) ep.erevealed = 1;
    return image;
}

function engraving_image(loc, ep) {
    const typ = loc?.typ;
    if (!(typ === CORR || typ === ICE || typ === ROOM) || !ep) return null;
    const cmap = typ === CORR ? CM.S_engrcorr : CM.S_engroom;
    const sym = showsym(cmap) || defsyms[cmap];
    return { ch: sym?.ch ?? sym?.sym ?? (typ === CORR ? '#' : '`'),
        color: CLR_BRIGHT_BLUE, dec: !!sym?.dec, cmap };
}

// src/display.c:1702 docrt(), the ordinary full redraw.
export async function docrt() {
    if (!game.level || !game.u?.ux || game.program_state?.in_docrt)
        return;
    await docrt_flags(docrtRecalc);

    /* Keep the port's caller flush after the redraw owner has finished.
       goto_level's flush_screen(-1) bracket still postpones this paint. */
    await flush_screen(0);
}

// src/display.c:1709 docrt_flags().
export async function docrt_flags(refresh_flags) {
    const maponly = (refresh_flags & docrtMapOnly) !== 0,
          redrawonly = (refresh_flags & docrtRefresh) !== 0,
          nocls = (refresh_flags & docrtNocls) !== 0;

    if (!game.level || !game.u?.ux || game.program_state?.in_docrt)
        return;

    const state = (game.program_state ||= {});
    state.in_docrt = true;
    try {
        if (redrawonly) {
            await redraw_map(false);
        } else if (game.u.uswallow) {
            await swallowed(1);
        } else if (Underwater() && !Is_waterlevel(game.u.uz)) {
            await under_water(1);
        } else if (game.u.uburied) {
            await under_ground(1);
        } else {
            /* Shut down vision before clearing and repainting memory. */
            vision_recalc(2);
            if (!nocls)
                await cls();

            for (let x = 1; x < COLNO; x++)
                for (let y = 0; y < ROWNO; y++) {
                    const loc = game.level.at(x, y);
                    if (loc?.remembered_glyph) {
                        show_glyph_cell(x, y, loc.remembered_glyph.ch,
                            loc.remembered_glyph.color, loc.remembered_glyph.decgfx,
                            pile_attr(loc.remembered_glyph.glyph),
                            loc.remembered_glyph.glyph);
                    } else if (loc) {
                        // C show_glyph(lev->glyph) includes unexplored memory.
                        show_glyph_cell(x, y, ' ', NO_COLOR, false, 0,
                                        GLYPH_UNEXPLORED_GLYPH);
                    }
                }

            /* The live view overlays memory, followed by sensed monsters. */
            vision_recalc(0);
            await notice_all_mons_flush();
            await see_monsters();
        }

        if (!maponly) {
            update_inventory();
            (game.disp ||= {}).botlx = true;
        }
    } finally {
        state.in_docrt = false;
    }
}

// src/display.c:1778 redraw_map(), resend the current glyph buffer.
async function redraw_map(cursor_on_u) {
    const u = game.u;
    if (!u.ux || suppress_map_output() || !on_level(u.uz0, u.uz))
        return;

    /* Sparse buffer entries represent C's unexplored glyph. */
    for (let y = 0; y < ROWNO; y++)
        for (let x = 1; x < COLNO; x++) {
            const background = await get_bkglyph_and_framecolor(x, y);
            _paint_map_cell(game.nhDisplay, x, y, gbuf_at(x, y) ?? nul_gbuf,
                            background);
        }
    await flush_screen(cursor_on_u);
}

// ── Serialize a map row with DEC line-drawing and ANSI colors ──
function render_map_row(y) {
    if (!game.level) return '';
    let firstCol = -1, lastCol = -1;
    for (let x = 1; x < COLNO; x++) {
        const loc = gbuf_at(x, y);
        if (loc?.disp_ch && loc.disp_ch !== ' ') {
            if (firstCol < 0) firstCol = x;
            lastCol = x;
        }
    }
    if (firstCol < 0) return '';

    let output = '';
    let activeColor = ANSI_DEFAULT;  // default
    let activeDec = false;

    // Leading gap
    const gap = firstCol - 1;
    if (gap > 4) output += `\x1b[${gap}C`;
    else if (gap > 0) output += ' '.repeat(gap);

    for (let x = firstCol; x <= lastCol; x++) {
        const loc = gbuf_at(x, y);
        const ch = loc?.disp_ch ?? ' ';
        const color = term_start_color(loc?.disp_color ?? NO_COLOR);
        const dec = !!loc?.disp_decgfx;

        if (ch === ' ') {
            // Space runs
            let run = 1;
            while (x + run <= lastCol && (gbuf_at(x + run, y)?.disp_ch ?? ' ') === ' ') run++;
            if (activeDec) { output += '\x0f'; activeDec = false; }
            if (run > 4) output += `\x1b[${run}C`;
            else output += ' '.repeat(run);
            x += run - 1;
            continue;
        }

        let wantAnsi = ANSI_COLOR[color] ?? ANSI_DEFAULT;
        if (wantAnsi !== activeColor) {
            output += `\x1b[${wantAnsi}m`;
            activeColor = wantAnsi;
        }

        // DEC mode switching
        if (dec && !activeDec) { output += '\x0e'; activeDec = true; }
        else if (!dec && activeDec) { output += '\x0f'; activeDec = false; }

        output += ch;
    }

    // Reset state at end of row (C does per-row SO/SI)
    if (activeColor !== ANSI_DEFAULT) output += `\x1b[${ANSI_DEFAULT}m`;
    if (activeDec) output += '\x0f';

    return output;
}

// src/botl.c:20 get_strength_str() — Strength above 18 prints as 18/xx.
//
// include/attrib.h:36-37: STR18(x) is 18+x and STR19(x) is 100+x, so a stored
// 19 means 18/01 and a stored 119 means 19. Printing the raw number showed
// "St:19" where C shows "St:18/01" — the value was right, the rendering wasn't.
// ── Serialize terminal grid for screen comparison ──
export function serialize_terminal_grid(display) {
    let output = '';
    let lastRow = 0;
    for (let r = 0; r < display.rows; r++) {
        for (let c = 0; c < display.cols; c++) {
            if (display.grid[r][c].ch !== ' ') { lastRow = r; break; }
        }
    }
    for (let r = 0; r <= lastRow; r++) {
        let lastCol = -1;
        for (let c = display.cols - 1; c >= 0; c--) {
            if (display.grid[r][c].ch !== ' ') { lastCol = c; break; }
        }
        if (lastCol < 0) { if (r < lastRow) output += '\n'; continue; }
        let firstCol = 0;
        for (let c = 0; c <= lastCol; c++) {
            if (display.grid[r][c].ch !== ' ') { firstCol = c; break; }
        }
        if (firstCol > 4) output += `\x1b[${firstCol}C`;
        else if (firstCol > 0) output += ' '.repeat(firstCol);
        for (let c = firstCol; c <= lastCol; c++) output += display.grid[r][c].ch;
        if (r < lastRow) output += '\n';
    }
    return output;
}

// ── Build screen output ──
/* Paint one gbuf cell to the terminal grid. The DEC→Unicode translation
   is for the browser-facing grid; the frozen serializer re-encodes it. */
function _paint_map_cell(display, x, y, g = gbuf_at(x, y), background = null) {
    if (!g) return;
    /* win/tty/wintty.c:3949,4042: tty_print_glyph() positions the cursor
       and advances it once even when nomux does not capture the byte. */
    display.setCursor(x, y + 1);
    /* tty_print_glyph() sends a UTF-8 override through g_pututf8(), which
       bypasses the recorder's nomux screen buffer. The physical recorder
       cell therefore stays unchanged. This is observable when a hero moves
       off a Unicode floor: the old '@' remains until some ordinary glyph or
       screen clear overwrites it. */
    const handling = gs_symset[gc_currentgraphics.set]?.handling;
    if (handling === H_UTF8 && g.disp_u?.utf8str)
        return;
    // Descriptors without a numeric identity still use the existing path.
    const cmap = g.disp_glyph?.cmap;
    if (g.disp_glyphnum === undefined && cmap !== undefined
        && showsym(cmap)?.utf8 && game.iflags?.customsymbols !== false)
        return;
    let raw = g.disp_ch || ' ';
    let dec = g.disp_decgfx;
    const code = raw.charCodeAt(0);
    if (code >= 0x80 && code <= 0xff) {
        dec = handling !== H_IBM && handling !== H_UTF8
            && (!game.iflags?.wc_eight_bit_input
                || (handling === H_DEC && (code & 0x7f) >= 0x60));
        raw = String.fromCharCode(code & 0x7f);
    }
    // win/tty/termcap.c:755 nomux_putch() ignores control bytes.
    if (raw.charCodeAt(0) < 0x20)
        return;
    const ch = dec ? (DEC_TO_UNICODE[raw] || raw) : raw;
    // win/tty/wintty.c:3923 frame highlighting precedes pet and inverse.
    // term_start_bgcolor's escape bypasses nomux; its attribute precedence does not.
    const frame = use_color() && background && background.framecolor !== NO_COLOR;
    const attr = frame ? 0 : (g.disp_attr ?? 0) | pet_terminal_attr(g.disp_glyphflags);
    // win/tty/wintty.c:3966 tty_print_glyph(). Extra RGB/256-color
    // escapes bypass the nomux foreground buffer; basic colors use g_putch.
    let color = g.disp_color ?? NO_COLOR;
    if (use_color() && g.disp_customcolor && game.iflags.colorcount >= 256)
        color = (g.disp_customcolor & NH_BASIC_COLOR)
            ? g.disp_customcolor & 0xffffff : NO_COLOR;
    display.setCell(x - 1, y + 1, ch, term_start_color(color), attr);
}

// src/display.c:3365 set_seenv() — set the seen vector of lev as if seen
// from (x0,y0) to (x,y). Note dy is inverted, as in C.
const seenv_matrix_d = [
    [SV2, SV1,   SV0],
    [SV3, 0xFF,  SV7],   /* SVALL center */
    [SV4, SV5,   SV6],
];
export function set_seenv(lev, x0, y0, x, y) {
    const dx = x - x0, dy = y0 - y;
    lev.seenv = (lev.seenv || 0)
        | seenv_matrix_d[Math.sign(dy) + 1][Math.sign(dx) + 1];
}

// src/display.c:3384 unset_seenv(); clear an adjacent view from restored stone.
export function unset_seenv(lev, x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y0 - y1;
    lev.seenv &= ~seenv_matrix_d[dy + 1][dx + 1];
}

// src/display.c:746 feel_location() — the hero maps a square by touch:
// seen vector set as if seen, then the memory written from the level's
// truth subject to reach, remembered terrain and underwater restrictions.
export function feel_location(x, y) {
    if (game.in_mklev)
        return;
    if (!isok(x, y))
        return;
    const loc = game.level?.at(x, y);
    if (!loc)
        return;

    /* src/display.c:761: keep an accurately remembered invisible-monster
       marker. Search relies on this early return to avoid finding and
       exercising Wisdom from the same unseen monster every turn. */
    if (glyph_is_invisible_at(x, y) && m_at(x, y))
        return;

    if (Underwater() && !Is_waterlevel(game.u.uz)
        && !is_pool_or_lava(x, y) && !is_ice(x, y))
        return;

    set_seenv(loc, game.u.ux, game.u.uy, x, y);

    if (!can_reach_floor(false)) {
        const boulder = sobj_at(ONAMES.BOULDER, x, y);
        if (IS_OBSTRUCTED(loc.typ)
            || (IS_DOOR(loc.typ) && (loc.doormask & (D_LOCKED | D_CLOSED)))) {
            map_background(x, y, 1);
        } else if (boulder) {
            map_object(boulder, 1);
        } else if (IS_DOOR(loc.typ)) {
            map_background(x, y, 1);
        } else if (IS_ROOM(loc.typ) || IS_POOL(loc.typ)) {
            let do_room_glyph = false;
            const glyph = loc.remembered_glyph?.glyph;
            if ((glyph?.kind === 'obj' && glyph.otyp === ONAMES.BOULDER)
                || glyph_is_invisible_at(x, y)) {
                if (loc.typ !== ROOM && loc.seenv)
                    map_background(x, y, 1);
                else
                    do_room_glyph = true;
            } else if (glyph?.kind === 'cmap' && glyph.cmap >= CM.S_stone
                       && glyph.cmap < CM.S_darkroom) {
                do_room_glyph = true;
            }
            if (do_room_glyph) {
                const cmap = dark_room_color() && !Is_rogue_level(game.u.uz)
                    ? CM.S_darkroom : loc.waslit ? CM.S_room : CM.S_stone;
                const sym = showsym(cmap);
                const cell = { ch: sym.ch, color: defsyms[cmap].color,
                    decgfx: !!sym.dec, glyph: { kind: 'cmap', cmap } };
                loc.remembered_glyph = cell;
                show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, 0, cell.glyph);
            }
        } else {
            map_background(x, y, 1);
            const glyph = loc.remembered_glyph?.glyph;
            if (loc.typ === CORR && glyph?.cmap === CM.S_litcorr && !loc.waslit) {
                const sym = showsym(CM.S_corr);
                const cell = { ch: sym.ch, color: defsyms[CM.S_corr].color,
                    decgfx: !!sym.dec, glyph: { kind: 'cmap', cmap: CM.S_corr } };
                loc.remembered_glyph = cell;
                show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, 0, cell.glyph);
            }
        }
        const mon = m_at(x, y);
        if ((game.u.ux !== x || game.u.uy !== y) && mon && sensemon(mon))
            display_monster(x, y, mon,
                tp_sensemon(mon) || match_warn_of_mon(mon) ? PHYSICALLY_SEEN : DETECTED,
                mon.mx !== x || mon.my !== y);
        return;
    }

    const ep = engr_at(x, y);
    if (ep && engr_can_be_felt(ep))
        ep.erevealed = 1;

    map_location(x, y, 1);
    if (game.u.uball) {
        for (const [piece, bit] of [[game.u.uchain, BC_CHAIN], [game.u.uball, BC_BALL]]) {
            if (piece?.where === OBJ_FLOOR && piece.ox === x && piece.oy === y
                && vobj_at(x, y) === piece)
                game.u.bc_felt |= bit;
            else
                game.u.bc_felt &= ~bit;
        }
    }
    /* src/display.c:893, show the dark floor after mapping the location. */
    const rg = loc.remembered_glyph;
    let cmap;
    if (loc.typ === ROOM && rg?.glyph?.cmap === CM.S_room
        && (!loc.waslit || dark_room_color()))
        cmap = game.flags?.dark_room !== false ? CM.S_darkroom : CM.S_stone;
    else if (loc.typ === CORR && rg?.glyph?.cmap === CM.S_litcorr
             && !loc.waslit)
        cmap = CM.S_corr;
    if (cmap !== undefined) {
        const sym = showsym(cmap);
        const cell = { ch: sym.ch, color: defsyms[cmap].color,
            decgfx: !!sym.dec, glyph: { kind: 'cmap', cmap } };
        loc.remembered_glyph = cell;
        show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, 0, cell.glyph);
    }
    const mon = m_at(x, y);
    if ((game.u.ux !== x || game.u.uy !== y) && mon && sensemon(mon))
        display_monster(x, y, mon,
            tp_sensemon(mon) || match_warn_of_mon(mon) ? PHYSICALLY_SEEN : DETECTED,
            mon.mx !== x || mon.my !== y);
}

// src/display.c:726 feel_newsym(): use touch mapping while blind, otherwise
// redraw the visible location normally.
export function feel_newsym(x, y) {
    if (Blind())
        feel_location(x, y);
    else
        newsym(x, y);
}

// src/display.c:2147 row_refresh() — repaint map row y, columns start..stop,
// from the glyph buffer. Cells never drawn to stay blank, like C's
// GLYPH_UNEXPLORED skip.
export async function row_refresh(start, stop, y) {
    const display = game?.nhDisplay;
    if (!display) return;
    const origin = gbuf_at(0, 0) ?? nul_gbuf;
    const force = origin.disp_ch !== nul_gbuf.disp_ch
        || origin.disp_color !== nul_gbuf.disp_color
        || origin.disp_glyphflags !== nul_gbuf.disp_glyphflags
        || origin.disp_customcolor !== nul_gbuf.disp_customcolor
        || origin.disp_tileidx !== nul_gbuf.disp_tileidx;
    for (let x = start; x <= stop; x++) {
        const g = gbuf_at(x, y) ?? nul_gbuf;
        const background = await get_bkglyph_and_framecolor(x, y);
        if (force || g.disp_glyphnum !== GLYPH_UNEXPLORED_OFF
            || background.framecolor !== NO_COLOR)
            _paint_map_cell(display, x, y, g, background);
    }
}

/* win/tty/topl.c putsyms()/cl_end() — paint the pending topline text into
   the terminal grid. A wrapped message overlays map rows below row 0, and
   each painted row is blanked to the right edge, exactly the tty behavior.
   Painting is IMMEDIATE in C (pline writes to the terminal at once); the
   map, in contrast, only reaches the terminal at flush_screen(). */
export function paint_topline() {
    const display = game?.nhDisplay;
    if (!display) return;
    const CO = display.cols ?? 80;
    const painted = (game._topline_physical_prefix || '')
        + (game._pending_message || '');
    const msgLines = painted.split('\n');
    for (let r = 0; r < msgLines.length && r < 24; r++) {
        const line = msgLines[r];
        for (let c = 0; c < CO; c++) {
            // win/tty/topl.c:305 topl_putsym(char), then nomux_putch(int).
            const ch = c < line.length ? line[c] : ' ';
            const byte = (ch.charCodeAt(0) << 24) >> 24;
            if (byte >= 32)
                display.setCell(c, r, ch, NO_COLOR, 0);
        }
    }
    // win/tty/topl.c:305 putsyms()/topl_putsym() leave the cursor after the text.
    display.setCursor(msgLines[msgLines.length - 1].length, msgLines.length - 1);
}

// src/display.c:1912 flush_screen() — push every not-yet-flushed gbuf
// cell to the terminal, then park the cursor on the hero (any non-zero
// cursor_on_u does, as in C, where -1 is truthy). Until this runs, newsym
// writes are invisible: that is what leaves the OLD level on screen under
// the "You descend the stairs.--More--" prompt during goto_level.
export async function flush_screen(cursor_on_u) {
    if (suppress_map_output())
        return;
    const display = game?.nhDisplay;
    if (!display) return;

    /* src/display.c:1922 — cursor_on_u == -1 TOGGLES delayed flushing.
       goto_level brackets its body in a pair of flush_screen(-1) calls so
       that plines inside the level switch cannot repaint the map early;
       the closing call flips the flag back and falls through to a real
       flush. While delayed, bot() is suppressed too: the status row keeps
       the old level's Dlvl under "You descend the stairs.--More--". */
    if (cursor_on_u === -1)
        game._delay_flushing = !game._delay_flushing;
    if (game._delay_flushing)
        return;
    if (game._flushing)
        return;
    game._flushing = true;

    // API.md reflect: a moving source changes the overlay even when nothing
    // redrew its target. A restore builds coordinates first; docrt seeds bases.
    if (!game.extensionHost?.drawingPermutation)
        for (const entry of game.extensionHost?.reflections?.values() ?? [])
            if (entry.base) show_glyph_cell(entry.x, entry.y, ...entry.base);

    /* src/display.c:2236: a message does not refresh unchanged status.
       Object removal and polymorph can change live values before C marks
       the status dirty. Keep the preceding status until that write. */
    if (game.disp?.botl || game.disp?.botlx)
        await bot();
    else if (game.disp?.time_botl)
        timebot();

    const rows = game.gbuf || [];
    for (let y = 0; y < ROWNO; y++) {
        const row = rows[y];
        if (!row) continue;
        for (let x = game.gbuf_start?.[y] ?? COLNO - 1;
             x <= (game.gbuf_stop?.[y] ?? 0); x++) {
            const g = row[x];
            const background = await get_bkglyph_and_framecolor(x, y);
            if (g && (g.gnew || (game.wsettings.map_frame_color !== NO_COLOR
                                && background.framecolor !== NO_COLOR))) {
                _paint_map_cell(display, x, y, g, background);
                g.gnew = 0;
            }
        }
    }

    game.gbuf_start = new Array(ROWNO).fill(COLNO - 1);
    game.gbuf_stop = new Array(ROWNO).fill(0);
    if (cursor_on_u) {
        /* curs_on_u() — unless getpos has parked the cursor elsewhere */
        if (game._map_cursor)
            display.setCursor(game._map_cursor.col, game._map_cursor.row);
        else if (game.u?.ux > 0)
            display.setCursor(game.u.ux - 1, game.u.uy + 1);
    }
    game._flushing = false;
}

// src/display.c:2507 get_bkglyph_and_framecolor()
async function get_bkglyph_and_framecolor(x, y) {
    let glyph = GLYPH_UNEXPLORED_OFF;
    // C's zeroed level array exists before JS creates the first level.
    const lev = game.level?.at(x, y);
    if (game.iflags.use_background_glyph && lev && lev.seenv !== 0
        && (gbuf_at(x, y) ?? nul_gbuf).disp_glyphnum !== GLYPH_UNEXPLORED_OFF) {
        let idx;
        switch (lev.typ) {
        case SCORR:
        case STONE: idx = game.level.flags.arboreal ? CM.S_tree : CM.S_stone; break;
        case ROOM: idx = CM.S_room; break;
        case CORR: idx = (lev.waslit || game.flags.lit_corridor) ? CM.S_litcorr : CM.S_corr; break;
        case ICE: idx = CM.S_ice; break;
        case AIR: idx = CM.S_air; break;
        case CLOUD: idx = CM.S_cloud; break;
        case POOL:
        case MOAT: idx = CM.S_pool; break;
        case WATER: idx = CM.S_water; break;
        case LAVAPOOL: idx = CM.S_lava; break;
        case LAVAWALL: idx = CM.S_lavawall; break;
        default: idx = CM.S_room; break;
        }
        if (!cansee(x, y) && (!lev.waslit || game.flags.dark_room !== false)) {
            if (lev.typ === CORR && idx === CM.S_litcorr)
                idx = CM.S_corr;
            else if (idx === CM.S_room)
                idx = dark_room_color() ? darkroomsym_cell().glyph.cmap : CM.S_stone;
        }
        if (idx !== CM.S_room)
            glyph = cmap_to_glyph(idx);
    }
    const framecolor = game.iflags.bgcolors
        && game.wsettings.map_frame_color !== NO_COLOR && await mapxy_valid(x, y)
        ? game.wsettings.map_frame_color : NO_COLOR;
    return { glyph, framecolor };
}

// src/display.c:2189 cls()
//
//     display_nhwindow(WIN_MESSAGE, FALSE); / * flush messages * /
//     disp.botlx = TRUE;
//     clear_nhwindow(WIN_MAP);
//     clear_glyph_buffer();
//
// The first line is the one that was missing. C FLUSHES the message window:
// win/tty/wintty.c's NHW_MESSAGE arm calls more() when a message is still
// unacknowledged, then clears it, leaving toplin == TOPLINE_EMPTY. Wiping the
// text without touching the flag left toplin at TOPLINE_NEED_MORE with nothing
// behind it, so the NEXT message took update_topl's joining branch and got
// glued onto an empty string -- two leading spaces, and seed8000's last two
// screens shifted right by two columns.
export async function cls() {
    if (game._in_cls)
        return;
    game._in_cls = true;

    /* display_nhwindow(WIN_MESSAGE, FALSE) — the more() comes FIRST, while
       the previous map is still painted; only then is the map cleared.
       WIN_STOP shares WIN_CANCELLED's bit for the message window, so an ESC
       at the preceding --More-- makes display_nhwindow return before trying
       to acknowledge a newly queued line. clear_nhwindow(WIN_MAP) below then
       clears that line along with the rest of the terminal. */
    if (game._toplin === TOPLINE_NEED_MORE && !game._win_stop) {
        await more();
        game._toplin = TOPLINE_NEED_MORE;   /* more() reset it; force the erase */
        await tty_clear_nhwindow_message(game._topl_cury || 0);
    }
    game._pending_message = '';
    game._toplin = TOPLINE_EMPTY;

    /* clear_nhwindow(WIN_MAP) — wintty's NHW_MAP arm falls through to
       clear_screen(): the WHOLE terminal blanks, status rows included, and
       context.botlx makes bot() repaint them before the next boundary.
       clear_glyph_buffer() empties the logical buffer. */
    (game.disp ||= {}).botlx = true;
    clear_glyph_buffer();
    const display = game?.nhDisplay;
    if (display?.clearScreen) display.clearScreen();

    game._in_cls = false;
}

// src/botl.c:253 bot(). Repaint the two status rows and clear their dirty
// flags. Between calls, even a blocking message keeps the painted status.
export async function bot() {
    return botl_bot();
}

// src/botl.c:275 timebot()
export function timebot() {
    return botl_timebot();
}

// include/wintty.h:85 — toplin states. NEED_MORE is 1 and NON_EMPTY is 2, the
// opposite of what their order in the header suggests.
export const TOPLINE_EMPTY = 0, TOPLINE_NEED_MORE = 1, TOPLINE_NON_EMPTY = 2,
             TOPLINE_SPECIAL_PROMPT = 3;

const defmorestr = '--More--';

// ── pline ──
//
// win/tty/topl.c update_topl() ends with `ttyDisplay->toplin =
// TOPLINE_NEED_MORE`, so EVERY message leaves the top line needing
// acknowledgement. The next thing that blocks calls more(), which draws
// "--More--" and CONSUMES A KEY. Without that, the key meant for the --More--
// is read by whatever comes next — which is how the tutorial menu ended up on
// its second pass.
async function prepare_pline() {
    /* src/pline.c:266-274 — a message settles any pending vision recalc and
       flushes the screen FIRST, so the map and status under it are current.
       During goto_level's flush_screen(-1) bracket the flush is a no-op and
       the old level stays painted, exactly as in C. */
    if (game.vision_full_recalc) {
        vision_recalc(0);
        /* C emits these notices inside vision_recalc, with this message's
           flags, before its screen flush and output. */
        await notice_all_mons_flush();
    }
    if (game.u?.ux)
        await flush_screen((game.pline_flags & NO_CURS_ON_U) ? 0 : 1);
}

// src/pline.c:162-189 vpline(), consume the location before any message work.
export function message_with_location(msg) {
    const loc = game.a11y?.msg_loc;
    if (game.a11y)
        game.a11y.msg_loc = { x: 0, y: 0 };
    if (msg && loc && isok(loc.x, loc.y) && boolean_option('accessiblemsg')) {
        const mode = game.iflags?.getpos_coords ?? GPCOORDS_NONE;
        msg = `${coord_desc(loc.x, loc.y, mode === GPCOORDS_NONE ? GPCOORDS_COMFULL : mode)}: ${msg}`;
    }
    /* src/pline.c:218 vpline(): truncate after formatting and the location
       prefix, retaining the final three bytes of a long message. */
    const ln = msg?.length || 0;
    if (ln > 5 * BUFSZ - 1)
        throw new Error(`pline attempting to print ${ln} characters!`);
    if (ln > BUFSZ - 1)
        msg = msg.slice(0, BUFSZ - 7) + '...' + msg.slice(-3);
    return msg;
}

export async function pline(msg) {
    /* src/pline.c:162-173: save this message's location before earlier
       queued notices set and consume their own locations. */
    msg = message_with_location(msg);
    // src/pline.c:237 vpline(), raw output completes before any await.
    if (msg && !game.iflags?.window_inited) {
        tty_raw_print(msg);
        (game.iflags ||= {}).last_msg = PLNMSG_UNKNOWN;
        return;
    }
    /* a monster notice queued by a synchronous docrt() (window erase) is
       an earlier pline in C; deliver it before this message */
    await notice_all_mons_flush();
    if (!msg) return;
    let msgtyp = MSGTYP_NORMAL;

    /* src/pline.c:244 vpline(): the MSGTYPE gate, before the vision
       recalculation and the screen flush */
    const no_repeat = ((game.pline_flags | 0) & PLINE_NOREPEAT) !== 0;
    if (((game.pline_flags | 0) & OVERRIDE_MSGTYPE) === 0) {
        /* options.js imports this module; a static import back would put
           the tty tables ahead of const.js in the load order */
        const { msgtype_type } = await import('./options.js');
        msgtyp = msgtype_type(msg, no_repeat);
        if (((game.pline_flags | 0) & URGENT_MESSAGE) === 0
            && (msgtyp === MSGTYP_NOSHOW
                || (msgtyp === MSGTYP_NOREP && msg === (game._prevmsg || ''))))
            return; /* pline_done */
    }
    await prepare_pline();

    /* src/pline.c vpline() -> putstr(WIN_MESSAGE) -> tty_putstr() ->
       update_topl(). Assigning the message straight into the top line skipped
       the state machine entirely: a second message overwrote the first instead
       of either joining it or raising --More-- and waiting for a key. */
    /* src/pline.c:putmesg(), win/tty/wintty.c:tty_putstr(NHW_MESSAGE).
       Urgency takes effect only after vision and screen flushing. */
    if (game.pline_flags & URGENT_MESSAGE) {
        if (game._win_stop) {
            await tty_clear_nhwindow_message(game._topl_cury || 0);
            game._win_stop = false;
        }
        game._win_nostop = true;
    }
    if (game.pline_flags & SUPPRESS_HISTORY)
        await show_topl_nohistory(msg);
    else
        await update_topl(msg);
    game._win_nostop = false; /* tty_putstr: one message only */
    /* this gets cleared after every pline message */
    (game.iflags ||= {}).last_msg = PLNMSG_UNKNOWN;
    /* src/pline.c vpline() records the most recent individual message after
       the tty has accepted it. Norep compares against this, not against the
       combined top line that update_topl may have built. */
    game._prevmsg = msg;
    if (msgtyp === MSGTYP_STOP)
        await display_nhwindow_message(); /* --more-- */
}

// src/pline.c:299 custompline(SUPPRESS_HISTORY).
export async function pline_nohistory(msg) {
    game.pline_flags = SUPPRESS_HISTORY;
    await pline(msg);
    game.pline_flags = 0;
}

// src/getpos.c:652 custompline() for automatic target descriptions.
export async function pline_nohistory_no_cursor(msg) {
    game.pline_flags = SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U;
    await pline(msg);
    game.pline_flags = 0;
}

// src/pline.c:315 urgent_pline().  The tty lifts ESC message suppression only
// after pline's vision and screen flush.  Doing it earlier briefly painted a
// suppressed spell message before the urgent polymorph-reversion message.
export async function urgent_pline(msg) {
    game.pline_flags = URGENT_MESSAGE;
    await pline(msg);
    game.pline_flags = 0;
}

// win/tty/topl.c more() — draw the suffix, block for a key, clear the top line.
//
//     tty_curs(BASE_WINDOW, cw->curx + 1, cw->cury);
//     if (cw->curx >= CO - 8) topl_putsym('\n');
//     putsyms(defmorestr);
//     xwaitforspace("\033 ");
//     ...
//     ttyDisplay->toplin = TOPLINE_EMPTY;
//
// The suffix is appended at the message's own end column with NO separating
// space, and wraps to the next row only when that column is within 8 of the
// right edge.
export async function more() {
    /* C has already painted the message by the time more() runs — pline()
       writes straight to the tty. The map is NOT brought up to date here:
       whatever flush_screen last pushed is what sits under the --More--. */
    paint_topline();

    const display = game?.nhDisplay;
    const msg = (game._topline_physical_prefix || '')
        + (game._pending_message || '');
    /* cury must outlive the paint block: tty_clear_nhwindow() erases through
       cw->cury, and that is set here by the same test that wraps the suffix.
       A message update_topl wrapped with '\n' already sits on multiple rows;
       the suffix goes at the end of the LAST one (tty_curs(BASE_WINDOW,
       cw->curx + 1, cw->cury)). */
    const mlines = msg.split('\n');
    let row = mlines.length - 1;
    if (display) {
        const CO = display.cols ?? 80;
        let col = mlines[mlines.length - 1].length;
        if (col >= CO - 8) {
            col = 0;
            row++;
            /* topl_putsym('\n') calls cl_end() again after advancing to
               the continuation row, clearing the map beneath --More--. */
            for (let c = 0; c < CO; c++)
                display.setCell(c, row, ' ', NO_COLOR, 0);
        }
        for (let i = 0; i < defmorestr.length && col + i < CO; i++)
            display.setCell(col + i, row, defmorestr[i], NO_COLOR, 0);
        display.setCursor(Math.min(col + defmorestr.length, CO - 1), row);
        game._topl_curx = col + defmorestr.length;
        game._topl_cury = row;
    }
    /* win/tty/topl.c more(): xwaitforspace("\033 "), NOT a bare getch. Only
       space, ESC and newline dismiss the prompt; anything else rings the bell
       and waits again, so a movement key pressed at a --More-- is still
       waiting to be read as a command afterwards. */
    await xwaitforspace('\x1b ');

    /* win/tty/topl.c more():234 — ESC sets WIN_STOP: the player has asked to
       skip this turn's remaining messages. update_topl drops the paint (but
       still buffers) and tty_yn_function skips its own more() while set. */
    if (game.morc === '\x1b' && !game._win_nostop)
        game._win_stop = true;

    // win/tty/topl.c:236 more(): the display-window caller clears separately.
    if (game._toplin && row) {
        if (display)
            await docorner(1, row + 1, display);
        game._topl_curx = game._topl_cury = 0;
        display?.setCursor(0, 0);
        game._pending_message = game._topline_physical_prefix = '';
    } else if (game.morc === '\x1b') {
        game._topl_curx = game._topl_cury = 0;
        if (display) {
            display.setCursor(0, 0);
            for (let c = 0; c < (display.cols ?? 80); c++)
                display.setCell(c, 0, ' ', NO_COLOR, 0);
        }
        game._pending_message = game._topline_physical_prefix = '';
    }
    game._toplin = TOPLINE_EMPTY;
}

// win/tty/wintty.c tty_display_nhwindow(WIN_MESSAGE, FALSE).  A message
// which still needs acknowledgement blocks and is then cleared here. An
// already-seen message is only marked empty, leaving its terminal pixels in
// place until later output overwrites them.
export async function display_nhwindow_message() {
    /* WIN_STOP and WIN_CANCELLED are the same window-flag bit. The generic
       tty_display_nhwindow() guard returns before its NHW_MESSAGE switch. */
    if (game._win_stop)
        return;
    if (game._toplin === TOPLINE_NEED_MORE) {
        await more();
        game._toplin = TOPLINE_NEED_MORE; /* more resets this */
        await tty_clear_nhwindow_message();
        game._pending_message = '';
    } else
        game._toplin = TOPLINE_EMPTY;
    game._topl_curx = game._topl_cury = 0;
}

// win/tty/wintty.c tty_clear_nhwindow(), the NHW_MESSAGE arm:
//
//     if (ttyDisplay->toplin != TOPLINE_EMPTY) {
//         home(); cl_end();
//         if (cw->cury) docorner(1, cw->cury + 1, 0);
//         cw->curx = cw->cury = 0;
//         ttyDisplay->toplin = TOPLINE_EMPTY;
//     }
//
// docorner restores covered rows using numeric glyph identity and real frames.
export async function tty_clear_nhwindow_message(cury = game._topl_cury || 0) {
    if (game._toplin !== TOPLINE_EMPTY) {
        const display = game?.nhDisplay;
        if (display && !game._erasing_tty_screen) {
            display.setCursor(0, 0); /* home(); cl_end(); */
            const CO = display.cols ?? 80;
            for (let c = 0; c < CO; c++)
                display.setCell(c, 0, ' ', NO_COLOR, 0);
            if (cury)
                await docorner(1, cury + 1, display);
        }
        game._topline_physical_prefix = '';
        game._toplin = TOPLINE_EMPTY;
    }
    game._topl_curx = game._topl_cury = 0;
}

/* ---- include/display.h vision predicates, and src/display.c is_safemon ----
   These are macros in the C, shared by every file that includes display.h, so
   they belong in one place rather than a private copy per module. */

// include/display.h:27 _mon_visible()
export function mon_visible(mon) {
    /* The hero can see the monster IF it is not invisible, is not an
       undetected hider, and neither you nor it is buried. */
    return (!mon.minvis || See_invisible())
        && !mon.mundetected
        && !(mon.mburied || game.u.uburied);
}

// include/display.h:35 _tp_sensemon()
export function tp_sensemon(mon) {
    const u = game.u;
    if (mon.data?.mflags1 & MFLAGS.M1_MINDLESS)
        return false;
    const blindTelepat = !!(u.intrinsic?.HTelepat || u.uprops?.TELEPAT);
    const unblindTelepat = !!u.uprops?.TELEPAT;
    return (Blind() && blindTelepat)
        || (unblindTelepat
            && distu(mon.mx, mon.my) <= (u.unblind_telepat_range ?? -1));
}

// include/hack.h:1135 MATCH_WARN_OF_MON()
export function match_warn_of_mon(mon) {
    if (!(game.u.intrinsic?.HWarn_of_mon || game.u.uprops?.WARN_OF_MON))
        return false;
    const wt = game.context?.warntype || {};
    return !!(((wt.obj || 0) & (mon.data?.mflags2 || 0))
              || ((wt.polyd || 0) & (mon.data?.mflags2 || 0))
              || (wt.species
                  && (wt.species === mon.data || wt.species === mon.mnum)));
}

// include/display.h:55 _sensemon(), telepathy, detection, and specific warning.
export function sensemon(mon) {
    const u = game.u;
    if (u.uswallow && mon !== u.ustuck)
        return false;
    if (Underwater()
        && !(distu(mon.mx, mon.my) <= 2 && is_pool(mon.mx, mon.my)))
        return false;
    return !!(Detect_monsters()
              || tp_sensemon(mon)
              || match_warn_of_mon(mon));
}

// include/display.h:106 _see_with_infrared() — caller must check
// invisibility; infravision doesn't see invisible monsters.
export function see_with_infrared(mon) {
    return !Blind() && Infravision()
           && infravisible(game.mons[mon.mnum])
           && couldsee(mon.mx, mon.my);
}

/* include/mondata.h:155 infravisible() */
const infravisible = (ptr) => !!(ptr
                                 && (ptr.mflags3 & 512 /* M3_INFRAVISIBLE */));

// include/display.h:117 _canseemon()
export function canseemon(mon) {
    return (mon.wormno ? worm_known(mon)
            : (cansee(mon.mx, mon.my) || see_with_infrared(mon)))
           && mon_visible(mon);
}

// include/display.h:129 canspotmon()
export function canspotmon(mon) {
    return canseemon(mon) || sensemon(mon);
}

// src/display.c:1487 see_monsters() redraws every live monster, then the
// hero. Callers use this when a sensing property changes or needs refreshing.
export function see_monsters() {
    if (game.defer_see_monsters)
        return;

    /* steed and unseen engulfer/holder/holdee are recognized via touch
       even if they aren't going to be rendered; other monsters
       may get flagged as having been seen by display_monster() if it's
       called by newsym() */
    if (game.u?.usteed)
        game.u.usteed.meverseen = 1;
    if (game.u?.ustuck)
        game.u.ustuck.meverseen = 1;

    let new_warn_obj_cnt = 0;

    const monsters = game.level?.monsters || [];
    return redraw_from(0);

    function count_monster(mon) {
        if (mon.wormno)
            see_wsegs(mon);
        if (Warn_of_mon()
            && ((game.context?.warntype?.obj || 0) & mon.data.mflags2) !== 0)
            new_warn_obj_cnt++;
    }

    function redraw_from(start) {
        for (let i = start; i < monsters.length; i++) {
            const mon = monsters[i];
            if (DEADMONSTER(mon)
                || (mon.mstate & MON_STILL_ARRIVING) !== 0)
                continue;
            const pending = newsym(mon.mx, mon.my);
            if (pending) {
                // Resume the C loop only after this diagnostic is complete.
                return pending.then(() => {
                    count_monster(mon);
                    return redraw_from(i + 1);
                });
            }
            count_monster(mon);
        }

        if (new_warn_obj_cnt !== (game.warn_obj_cnt ?? 0)) {
            return import('./artifact.js')
                .then(({ Sting_effects }) => Sting_effects(new_warn_obj_cnt))
                .then(() => {
                    game.warn_obj_cnt = new_warn_obj_cnt;
                    return redraw_hero();
                });
        }
        return redraw_hero();
    }

    function redraw_hero() {
        // When mounted, the monster loop already drew the hero's location.
        if (!game.u?.usteed)
            return newsym(game.u.ux, game.u.uy);
    }
}

// src/display.c:1537 mimic_light_blocking()
function mimic_light_blocking(mtmp) {
    if (mtmp.minvis && is_lightblocker_mappear(mtmp)) {
        if (See_invisible())
            block_point(mtmp.mx, mtmp.my);
        else
            unblock_point(mtmp.mx, mtmp.my);
    }
}

// src/display.c:1548 set_mimic_blocking(); Block/unblock light depending on
// what a mimic is mimicking and if it's invisible or not.  Should be called
// only when the state of See_invisible changes.
export function set_mimic_blocking() {
    iter_mons(mimic_light_blocking);
}

// src/display.c:1558 see_objects() redraws the top object at every occupied
// floor location while hallucinating.
export function see_objects() {
    for (const obj of game.level?.objects || [])
        if (vobj_at(obj.ox, obj.oy) === obj)
            newsym(obj.ox, obj.oy);
    update_inventory();
}

// src/display.c:1611 see_traps() refreshes traps which are currently the
// topmost displayed layer.
export function see_traps() {
    for (const trap of game.level?.traps || []) {
        const glyph = gbuf_at(trap.tx, trap.ty)?.disp_glyph;
        if (glyph?.kind === 'cmap' && glyph.cmap in trap_cmap_color)
            newsym(trap.tx, trap.ty);
    }
}

// win/tty/wintty.c tty_print_glyph(), MG_PET with hilite_pet. NetHack's
// attribute numbers differ from the terminal grid's bit flags.
function pet_terminal_attr(glyphflags) {
    if (!(glyphflags & MG_PET) || !game.flags?.hilite_pet)
        return 0;
    switch (game.iflags?.wc2_petattr ?? 7 /* ATR_INVERSE */) {
    case 1: return TERM_BOLD;
    case 4: return TERM_UNDERLINE;
    case 7: return TERM_INVERSE;
    default: return 0;
    }
}

// src/display.c map_invisible() — remember an 'I' marker for an unseen
// monster the hero bumped into or found by searching.
export function map_invisible(x, y) {
    if (x !== game.u.ux || y !== game.u.uy) {
        const loc = game.level?.at(x, y);
        if (game.level?.flags?.hero_memory && loc)
            loc.remembered_glyph = { ch: 'I', color: NO_COLOR, decgfx: false,
                                     glyph: { kind: 'invis' } };
        show_glyph_cell(x, y, 'I', NO_COLOR, false, 0, { kind: 'invis' });
    }
}

/* include/display.h glyph_is_invisible(levl[x][y].glyph) on the REMEMBERED
   glyph */
export function glyph_is_invisible_at(x, y) {
    return game.level?.at(x, y)?.remembered_glyph?.glyph?.kind === 'invis';
}

function clear_invisible_memory(x, y) {
    if (!isok(x, y) || !glyph_is_invisible_at(x, y))
        return false;
    /* src/display.c:486 show_mon_or_warn() uses unmap_object(), whose
       seenv and waslit handling can deliberately leave an unseen dark
       square blank instead of revealing its real floor. */
    unmap_object(x, y);
    return true;
}

// src/display.c unmap_invisible() — clear a stale 'I' marker.
export function unmap_invisible(x, y) {
    if (clear_invisible_memory(x, y)) {
        newsym(x, y);
        return true;
    }
    return false;
}

// src/display.c:215 is_safemon() / include/display.h:159 _is_safemon()
//
// Note it is mpeaceful, NOT mtame: it covers peacefuls as well as pets, which
// is why C's comment at uhitm.c:471 says "non-pets mustn't be forced to flee".
//
// safe_dog defaults ON (include/optlist.h:634), so this reads !== false rather
// than testing truthiness -- an unset option must behave as the C default.
// See NOTES, "Default-On options: read them defensively".
export function is_safemon(mon) {
    return !!(game.flags?.safe_dog !== false && mon.mpeaceful && canspotmon(mon)
              && !Confusion() && !Hallucination() && !Stunned());
}

// src/display.c:258 map_background() — remember and (optionally) show the
// background glyph for one cell, with none of magic mapping's dark-room
// corrections. premap_detect() sets waslit first, so the plain form is what
// the sokoban pre-map needs.
export function map_background(x, y, show) {
    const loc = game.level?.at(x, y);
    if (!loc) return;
    const tg = terrain_glyph(loc, x, y);
    if (game.level?.flags?.hero_memory)
        loc.remembered_glyph = { ch: tg.ch, color: tg.color, decgfx: tg.dec,
                                 glyph: tg.glyph
                                     ?? { kind: 'cmap', cmap: tg.cmap } };
    if (show)
        show_glyph_cell(x, y, tg.ch, tg.color, tg.dec, 0,
                        tg.glyph ?? { kind: 'cmap', cmap: tg.cmap });
    update_lastseentyp(x, y);   /* src/display.c:257 */
}

// src/display.c:295 map_object() — remember and (optionally) show one
// object's glyph at its own location.
export function map_object(obj, show) {
    const x = obj.ox, y = obj.oy;
    const loc = game.level?.at(x, y);
    if (!loc) return;
    const mapped = mapped_object_glyphs(obj, x, y);
    const og = mapped.remembered;
    if (game.level?.flags?.hero_memory)
        loc.remembered_glyph = { ch: og.ch, color: og.color, decgfx: og.dec,
                                 glyph: og.glyph
                                     ?? { kind: 'cmap', cmap: og.cmap } };
    if (show) {
        const shown = mapped.shown;
        show_glyph_cell(x, y, shown.ch, shown.color, shown.dec, shown.attr,
                        shown.glyph
                            ?? { kind: 'cmap', cmap: shown.cmap });
    }
}

// src/display.c:440 map_location(), including its _map_location macro.
export function map_location(x, y, show) {
    let obj, trap, ep, reg;
    if ((obj = vobj_at(x, y)) && !covers_objects(x, y)) {
        map_object(obj, show);
    } else if ((trap = t_at(x, y)) && trap.tseen && !covers_traps(x, y)) {
        map_trap(trap, show);
    } else if (spot_shows_engravings(x, y)
               && (ep = engr_at(x, y)) && ep.erevealed && !covers_traps(x, y)) {
        map_engraving(ep, show);
    } else {
        map_background(x, y, show);
    }
    update_lastseentyp(x, y);
    if (show && !Blind() && (reg = visible_region_at(x, y)))
        show_region(reg, x, y);
}

// include/display.h:554 mon_to_glyph(), in the port's cell representation.
export function mon_to_glyph(mon, rng) {
    const mnum = Hallucination() ? rng(NUMMONS) : monsndx(mon.data);
    const ptr = game.mons[mnum];
    return { ch: showsym_mon(ptr.mlet), color: ptr.mcolor, decgfx: false,
        glyph: { kind: 'mon', mon, mnum, female: !!mon.female } };
}

// src/display.c:1127 tether_glyph()
async function tether_glyph(x, y) {
    const tdx = game.u.ux - x, tdy = game.u.uy - y;
    return await zapdir_to_glyph(Math.sign(tdx), Math.sign(tdy), 2);
}

// src/display.c:1174 tmp_at()
export async function tmp_at(x, y) {
    let tglyph = game.tmp_glyph;
    switch (x) {
    case DISP_BEAM:
    case DISP_ALL:
    case DISP_TETHER:
    case DISP_FLASH:
    case DISP_ALWAYS:
        game.tmp_glyph = { prev: tglyph, saved: [], sidx: 0, style: x, glyph: y };
        await flush_screen(0);
        return;
    case DISP_FREEMEM:
        while (game.tmp_glyph)
            game.tmp_glyph = game.tmp_glyph.prev;
        return;
    }
    if (!tglyph)
        throw new Error('tmp_at: tglyph not initialized');
    switch (x) {
    case DISP_CHANGE:
        tglyph.glyph = y;
        break;
    case DISP_END:
        if (tglyph.style === DISP_BEAM || tglyph.style === DISP_ALL) {
            for (let i = 0; i < tglyph.sidx; i++)
                newsym(tglyph.saved[i].x, tglyph.saved[i].y);
        } else if (tglyph.style === DISP_TETHER) {
            if (y === BACKTRACK && tglyph.sidx > 1) {
                for (let i = tglyph.sidx - 1; i > 0; i--) {
                    newsym(tglyph.saved[i].x, tglyph.saved[i].y);
                    const g = tglyph.glyph;
                    show_glyph_cell(tglyph.saved[i - 1].x, tglyph.saved[i - 1].y,
                        g.ch, g.color, g.decgfx, g.attr, g.glyph);
                    await flush_screen(0);
                    if (game.animationFrame)
                        await game.animationFrame();
                }
                tglyph.sidx = 1;
            }
            for (let i = 0; i < tglyph.sidx; i++)
                newsym(tglyph.saved[i].x, tglyph.saved[i].y);
        } else if (tglyph.sidx) {
            newsym(tglyph.saved[0].x, tglyph.saved[0].y);
        }
        game.tmp_glyph = tglyph.prev;
        break;
    default:
        if (!isok(x, y))
            break;
        if (tglyph.style === DISP_BEAM || tglyph.style === DISP_ALL) {
            if (tglyph.style !== DISP_ALL && !cansee(x, y))
                break;
            if (tglyph.sidx >= COLNO * 2)
                break;
            tglyph.saved[tglyph.sidx++] = { x, y };
        } else if (tglyph.style === DISP_TETHER) {
            if (tglyph.sidx >= COLNO * 2)
                break;
            if (tglyph.sidx) {
                const { x: px, y: py } = tglyph.saved[tglyph.sidx - 1];
                const g = await tether_glyph(px, py);
                show_glyph_cell(px, py, g.ch, g.color, g.decgfx, g.attr, g.glyph);
            }
            tglyph.saved[tglyph.sidx++] = { x, y };
        } else {
            if (tglyph.sidx) {
                newsym(tglyph.saved[0].x, tglyph.saved[0].y);
                tglyph.sidx = 0;
            }
            if (!cansee(x, y) && tglyph.style !== DISP_ALWAYS)
                break;
            tglyph.saved[0] = { x, y };
            tglyph.sidx = 1;
        }
        const g = tglyph.glyph;
        show_glyph_cell(x, y, g.ch, g.color, g.decgfx, g.attr, g.glyph);
        await flush_screen(0);
        break;
    }
}

// src/display.c:2461 zapdir_to_glyph()
export async function zapdir_to_glyph(dx, dy, beam_type) {
    if (beam_type >= NUM_ZAP) {
        await impossible('zapdir_to_glyph:  illegal beam type');
        beam_type = 0;
    }
    dx = dx === dy ? 2 : dx && dy ? 3 : dx ? 1 : 0;
    const cmap = cmap_names.S_vbeam + dx;
    const sym = showsym(cmap);
    const colors = [HI_ZAP, CLR_ORANGE, CLR_WHITE, HI_ZAP,
        CLR_BLACK, CLR_WHITE, CLR_GREEN, CLR_YELLOW];
    return { ch: sym.ch, color: colors[beam_type], decgfx: !!sym.dec,
        glyph: { kind: 'zap', cmap, beam_type } };
}

// include/display.h obj_to_glyph(). Capture the glyph tmp_at() will retain
// for an object's entire flight.
export function temporary_object_glyph(obj) {
    return floor_object_glyph(obj, undefined, undefined, false);
}

// src/display.c tmp_at() object display. Paint an object glyph at a temporary
// coordinate without changing floor-object memory or the object's location.
export function display_object_at(obj, x, y, capturedGlyph = null) {
    const og = capturedGlyph ?? floor_object_glyph(obj, x, y, false);
    show_glyph_cell(x, y, og.ch, og.color, og.dec, og.attr,
                    og.glyph ?? { kind: 'cmap', cmap: og.cmap });
}

// src/display.c tmp_at() glyph display. Paint one cmap symbol temporarily
// without changing map memory; the caller restores it with newsym().
export function display_cmap_at(cmap, x, y, color = NO_COLOR,
                                kind = 'cmap') {
    const sym = showsym(cmap) || defsyms[cmap];
    if (!sym)
        return;
    show_glyph_cell(x, y, sym.ch ?? sym.sym, color, !!sym.dec, 0,
                    { kind, cmap });
}

// src/display.c:1110 shieldeff(). A resisted magical attack cycles through
// the four shield glyphs three times, with seven frames per cycle.
export async function shieldeff(x, y) {
    if (game.flags?.sparkle === false || !cansee(x, y))
        return;
    const shield = [cmap_names.S_ss1, cmap_names.S_ss2, cmap_names.S_ss3,
                    cmap_names.S_ss2, cmap_names.S_ss1, cmap_names.S_ss2,
                    cmap_names.S_ss4];
    for (let repeat = 0; repeat < 3; ++repeat) {
        for (const cmap of shield) {
            display_cmap_at(cmap, x, y, CLR_BRIGHT_BLUE, 'shield');
            await flush_screen(1);
            if (game.animationFrame)
                await game.animationFrame();
        }
    }
    newsym(x, y);
}

// src/display.c:276 map_trap() — remember and (optionally) show one trap.
export function map_trap(trap, show) {
    const x = trap.tx, y = trap.ty;
    const loc = game.level?.at(x, y);
    if (!loc) return;
    const tg = trap_glyph(trap);
    if (game.level?.flags?.hero_memory)
        loc.remembered_glyph = { ch: tg.ch, color: tg.color, decgfx: !!tg.dec,
                                 glyph: { kind: 'cmap', cmap: tg.cmap } };
    if (show)
        show_glyph_cell(x, y, tg.ch, tg.color, !!tg.dec, 0,
                        { kind: 'cmap', cmap: tg.cmap });
}

// src/display.c:233 magic_map_background() — write the true terrain into map
// memory for one cell, with the dark-cell corrections: an unlit unseen room
// floor is remembered as DARKROOMSYM when dark-room display is enabled and as
// NOTHING otherwise; an unlit unseen corridor is the dark form. Memory is only
// overwritten when it currently holds background (never a remembered object).
export function magic_map_background(x, y, show) {
    const loc = game.level?.at(x, y);
    if (!loc) return;

    let tg = terrain_glyph(loc, x, y);
    /* src/display.c:242: out-of-sight room and corridor memory follows what
       the hero remembers, not the square's current light bit. */
    if (!cansee(x, y) && !loc.waslit) {
        if (loc.typ === ROOM && tg.cmap === cmap_names.S_room) {
            if (dark_room_color()) {
                const dr = darkroomsym_cell(); /* DARKROOMSYM */
                tg = { ch: dr.ch, color: dr.color, dec: dr.decgfx,
                       cmap: dr.glyph.cmap };
            } else {
                tg = null;                      /* GLYPH_NOTHING */
            }
        }
        else if (loc.typ === CORR)
            tg = { ch: '#', color: NO_COLOR, dec: false,
                   cmap: cmap_names.S_corr };   /* dark corr */
    }

    /* glyph_is_unexplored(lev->glyph) || glyph_is_cmap(lev->glyph) — the
       remembered glyph is background (or absent), not an object. Object
       symbols stay; '+' only counts as an object when the terrain is not
       a door (a spellbook's '+' vs the door's own glyph). */
    const rg = loc.remembered_glyph;
    const objsyms = '])[="(%!?+/$*`0_.';
    /* object glyphs are never DEC; the door's own '+' is background */
    const is_obj_memory = rg && !rg.decgfx && objsyms.includes(rg.ch)
                          && !(rg.ch === '+' && IS_DOOR(loc.typ));
    /* a memory record that names its glyph kind decides directly: only
       unexplored memory and cmap memory are background; an 'I' marker
       (kind 'invis'), an object, a trap or a monster stays put */
    /* trap glyphs live in the cmap range in this port (trap_glyph()), but
       C's glyph_is_cmap() is false for them: remembered traps stay put */
    const kind = rg?.glyph?.kind;
    const is_background = !rg || (kind === 'cmap' && !glyph_is_trap(rg.glyph))
                          || (kind === undefined && !is_obj_memory);
    if (game.level?.flags?.hero_memory && is_background)
        loc.remembered_glyph = tg
            ? { ch: tg.ch, color: tg.color, decgfx: tg.dec,
                glyph: { kind: 'cmap', cmap: tg.cmap } }
            : GLYPH_NOTHING_CELL;
    if (show) {
        if (tg)
            show_glyph_cell(x, y, tg.ch, tg.color, tg.dec, 0,
                            { kind: 'cmap', cmap: tg.cmap });
        else
            show_glyph_cell(x, y, showsym_other(SYM_NOTHING), NO_COLOR,
                            false, 0, { kind: 'nothing' });
    }
    update_lastseentyp(x, y); /* src/display.c:257, even when not displayed */
}

// src/region.c:732 show_region() — paint the region's cloud glyph over the
// spot. include/defsym.h: S_cloud is '#' CLR_GRAY, S_poisoncloud is '#'
// CLR_BRIGHT_GREEN; neither has a DECgraphics override.
export function show_region(reg, x, y) {
    const cmap = reg.glyph_cmap ?? cmap_names.S_cloud;
    show_glyph_cell(x, y, '#',
                    cmap === cmap_names.S_poisoncloud ? CLR_BRIGHT_GREEN
                                                      : CLR_GRAY,
                    false, 0, { kind: 'cmap', cmap });
}

// src/display.c:668 mon_overrides_region() — used by newsym() to decide
// whether to show a monster or a visible gas cloud region when both are at
// the same spot; caller deals with the region.
function mon_overrides_region(mon, mx, my) {
    const u = game.u;

    /* this is redundant because newsym() doesn't call us when swallowed */
    if (u.uswallow && (!mon || mon !== u.ustuck))
        return false;

    if (mon) {
        /* when not a worm tail, show mon if sensed rather than seen */
        if (mx === mon.mx && my === mon.my
            && (sensemon(mon) || mon_warning(mon)))
            return true;

        /* check whether the spot is adjacent and 'mon' would be visible
           there if the gas cloud wasn't interfering with normal vision */
        const r = ((u.xray_range ?? -1) > 1) ? u.xray_range : 1;
        if (!Blind() && mon_visible(mon)
            && M_AP_TYPE(mon) !== M_AP_FURNITURE
            && M_AP_TYPE(mon) !== M_AP_OBJECT
            && distu(mx, my) <= r * (r + 1))
            return true;
    }

    /* if not overriding region for current mon, propagate "remembered,
       unseen monster" */
    return glyph_is_invisible_at(mx, my);
}

// include/display.h:64 _mon_warning() — Warning, hostile, within 10 squares,
// and at least the context warnlevel.
export function mon_warning(mon) {
    const u = game.u;
    const Warning = !!(u.uprops?.WARNING || u.intrinsic?.HWarning);
    if (!Warning || mon.mpeaceful)
        return false;
    const dx = mon.mx - u.ux, dy = mon.my - u.uy;
    if (dx * dx + dy * dy >= 100)
        return false;
    return (((mon.m_lev ?? 0) / 4) | 0) >= (game.context?.warnlevel ?? 1);
}

// src/display.c:654 warning_of()
export function warning_of(mon) {
    return mon_warning(mon) ? Math.min(Math.trunc(mon.m_lev / 4), WARNCOUNT - 1) : 0;
}

/* include/engrave.h:50 spot_shows_engravings() */
const spot_shows_engravings = (x, y) => {
    const typ = game.level?.at(x, y)?.typ;
    return typ === CORR || typ === ICE || typ === ROOM;
};

// src/display.c:313 map_engraving(), remember (and optionally show) an
// engraving.
export function map_engraving(ep, show) {
    const x = ep.x, y = ep.y;
    const loc = game.level?.at(x, y);
    if (!loc) return;
    const cmap = loc.typ === CORR ? CM.S_engrcorr : CM.S_engroom;
    const sym = showsym(cmap) || defsyms[cmap];
    const cell = { ch: sym.ch ?? sym.sym, color: CLR_BRIGHT_BLUE,
                   decgfx: !!sym.dec, glyph: { kind: 'cmap', cmap } };

    if (game.level?.flags?.hero_memory)
        loc.remembered_glyph = cell;
    if (show)
        show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, 0, cell.glyph);
}

// src/display.c:409 unmap_object(), the hero no longer remembers an object
// at <x,y>; remember what is under it instead.
export function unmap_object(x, y) {
    let trap, ep;
    const loc = game.level?.at(x, y);

    if (!game.level?.flags?.hero_memory || !loc)
        return;

    if ((trap = t_at(x, y)) != null && trap.tseen && !covers_traps(x, y)) {
        map_trap(trap, 0);
    } else if (loc.seenv) {
        if (spot_shows_engravings(x, y)
            && (ep = engr_at(x, y)) != null && !covers_traps(x, y)) {
            if (cansee(x, y))
                ep.erevealed = 1;
            map_engraving(ep, 0);
        } else {
            map_background(x, y, 0);
        }
        /* turn remembered dark room squares dark */
        if (!loc.waslit && loc.remembered_glyph?.glyph?.kind === 'cmap'
            && loc.remembered_glyph.glyph.cmap === cmap_names.S_room
            && loc.typ === ROOM)
            loc.remembered_glyph = null; /* cmap_to_glyph(S_stone) */
    } else {
        loc.remembered_glyph = null; /* cmap_to_glyph(S_stone): default val */
    }
}

// src/display.c:1305 flash_glyph_at(), alternate a glyph with what is
// remembered at <x,y>, rpt times.
export async function flash_glyph_at(x, y, tg, rpt) {
    const loc = game.level?.at(x, y);
    let back;

    rpt *= 2; /* two loop iterations per 'count' */
    if (game.level?.flags?.hero_memory && loc?.remembered_glyph) {
        back = loc.remembered_glyph;
    } else {
        const b = terrain_glyph(loc, x, y);
        back = { ch: b.ch, color: b.color, decgfx: !!b.dec,
                 glyph: b.glyph ?? { kind: 'cmap', cmap: b.cmap } };
    }
    const cells = [tg, back];
    /* even iterations gave the target glyph, odd ones the remembered one;
       caller might want to override that, but no newsym() calls here
       in case caller has tinkered with location visibility */
    for (let i = 0; i < rpt; i++) {
        const c = cells[i % 2];
        show_glyph_cell(x, y, c.ch, c.color, !!c.decgfx, c.attr ?? 0, c.glyph);
        await flush_screen(1);
        if (game.animationFrame)
            await game.animationFrame(); /* nh_delay_output() */
    }
}

// include/display.h:251 display_self(), draw the hero (or the steed the
// hero is riding, or the hero's disguise) without touching map memory.
export function display_self() {
    const steed = game.u.usteed;
    const mnum = steed && mon_visible(steed) && Hallucination()
        ? rn2_on_display_rng(NUMMONS) : undefined;
    const g = self_glyph(mnum);
    show_glyph_cell(game.u.ux, game.u.uy, g.ch, g.color, g.decgfx, 0, g.glyph);
}

// include/display.h:246-260,654-656. Select only; no random draw or paint.
function self_glyph(steed_mnum) {
    const steed = game.u.usteed, aptype = M_AP_TYPE(game.youmonst);
    const female = !!(Upolyd(game.u) ? game.u.mfemale : game.flags.female);
    if (steed && mon_visible(steed)) {
        const mnum = steed_mnum ?? monsndx(steed.data), shown = game.mons[mnum];
        return { ch: showsym_mon(shown.mlet) || '?', color: shown.mcolor ?? NO_COLOR,
            decgfx: false, glyph: { kind: 'hero', mon: steed, mnum, female: !!steed.female,
                glyphnum: mnum + (steed.female ? GLYPH_RIDDEN_FEM_OFF : GLYPH_RIDDEN_MALE_OFF) } };
    }
    const appearance = game.youmonst.mappearance;
    if (aptype === M_AP_FURNITURE) {
        const sym = showsym(appearance);
        return { ch: sym ? sym.ch : '?', color: defsyms[appearance]?.color ?? NO_COLOR,
            decgfx: sym ? sym.dec : false, glyph: { kind: 'cmap', cmap: appearance } };
    }
    if (aptype === M_AP_OBJECT) {
        const obj = game.objects[appearance];
        return { ch: showsym_oc(obj.oc_class), color: obj.oc_color, decgfx: false,
            glyph: { kind: 'obj', otyp: appearance, oclass: obj.oc_class,
                glyphnum: GLYPH_OBJ_OFF + appearance } };
    }
    if (aptype === M_AP_MONSTER) {
        const shown = game.mons[appearance];
        return { ch: showsym_mon(shown.mlet) || '?', color: shown.mcolor ?? NO_COLOR,
            decgfx: false, glyph: { kind: 'hero',
                glyphnum: appearance + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF) } };
    }
    const self = game.youmonst?.data;
    const mnum = Upolyd(game.u) || !game.flags.showrace ? game.u.umonnum : game.urace.mnum;
    return { ch: showsym_mon((!Upolyd(game.u) && game.flags.showrace
                ? game.mons[game.urace.mnum] : self).mlet) || '?',
        color: Upolyd(game.u) ? self.mcolor : CLR_WHITE, decgfx: false,
        glyph: { kind: 'hero', glyphnum: mnum + (female ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF) } };
}

/* ---------------------------------------------------------------------------
 * src/display.c:1672 glyphmap[MAX_GLYPH] and :2739 reset_glyphmap(). The
 * Base glyph metadata and symbol-set customizations. show_glyph_cell
 * snapshots the selected entry into the map buffer. glyphs.js names
 * these identities and applies their customizations.
 * ------------------------------------------------------------------------- */

let glyphmap_table = null;
export function glyphmap() {
    if (!glyphmap_table) {
        glyphmap_table = new Array(MAX_GLYPH);
        for (let glyph = 0; glyph < MAX_GLYPH; ++glyph)
            glyphmap_table[glyph] = { glyphflags: 0, sym: { symidx: 0, color: NO_COLOR },
                                      customcolor: 0, color256idx: 0, u: null };
    }
    return glyphmap_table;
}

// src/display.c:2661 zapcolors[], :2666 altarcolors[], :2670 explodecolors[],
// :2677 wallcolors[] (include/display.h:280 enum zap_colors, ...)
export const zapcolors = [
    HI_ZAP, CLR_ORANGE, CLR_WHITE, HI_ZAP, CLR_BLACK, CLR_WHITE, CLR_GREEN, CLR_YELLOW,
];
export const altarcolors = [CLR_RED, CLR_BLACK, CLR_GRAY, CLR_WHITE, CLR_BRIGHT_MAGENTA];
export const explodecolors = [
    CLR_BLACK, CLR_GREEN, CLR_BROWN, CLR_BLUE, CLR_MAGENTA, CLR_ORANGE, CLR_WHITE,
];
/* main_walls, mines_walls, gehennom_walls, knox_walls, sokoban_walls */
export const wallcolors = [
    /* default init value is to match defsym[S_vwall + n].color (CLR_GRAY) */
    CLR_GRAY, CLR_GRAY, CLR_GRAY, CLR_GRAY, CLR_GRAY,
    /* CLR_GRAY, CLR_BROWN, CLR_RED, CLR_GRAY, CLR_BRIGHT_BLUE, */
];

// src/display.c:2699 cmap_to_roguecolor()
function cmap_to_roguecolor(cmap) {
    let color = NO_COLOR;

    if (gs_symset[gc_currentgraphics.set]?.nocolor)
        return NO_COLOR;
    if (cmap >= CM.S_vwall && cmap <= CM.S_hcdoor)
        color = CLR_BROWN;
    else if (cmap >= CM.S_arrow_trap && cmap <= CM.S_polymorph_trap)
        color = CLR_MAGENTA;
    else if (cmap === CM.S_corr || cmap === CM.S_litcorr)
        color = CLR_GRAY;
    else if (cmap >= CM.S_room && cmap <= CM.S_water
             && cmap !== CM.S_darkroom)
        color = CLR_GREEN;
    else
        color = NO_COLOR;
    return color;
}

// src/display.c:2739 reset_glyphmap() — map every glyph to a symbol index
// and colour. Warning: for speed, this makes an assumption on the order of
// offsets. The order is set in display.h.
export function reset_glyphmap(trigger) {
    let glyph, offset;
    let color = NO_COLOR;
    const gm = glyphmap();
    /* mons[] and objects[] are static data in the C; the game copies (the
       shuffled object descriptions carry their colours) may not exist yet
       when the startup symset selection reaches here */
    const mons = game.mons || MONS_DATA, objects = game.objects || OBJECTS_DATA;
    const usecolor = use_color();
    /* condense multiple tests in macro version down to single */
    const has_rogue_ibm_graphics = (gc_currentgraphics.set === ROGUESET
                                    && gs_symset[gc_currentgraphics.set]?.handling === H_IBM),
          has_rogue_color = (has_rogue_ibm_graphics
                             && !gs_symset[gc_currentgraphics.set]?.nocolor);
    const cmap_color = (n) => { color = usecolor ? defsyms[n].color : NO_COLOR; };
    const obj_color = (n) => { color = usecolor ? objects[n].oc_color : NO_COLOR; };
    const mon_color = (n) => { color = usecolor ? mons[n].mcolor : NO_COLOR; };
    const invis_color = (n) => { color = NO_COLOR; };
    const pet_color = (n) => { color = usecolor ? mons[n].mcolor : NO_COLOR; };
    const warn_color = (n) => { color = usecolor ? def_warnsyms[n].color : NO_COLOR; };
    const explode_color = (n) => { color = usecolor ? explodecolors[n] : NO_COLOR; };
    const wall_color = (n) => { color = usecolor ? wallcolors[n] : NO_COLOR; };
    const altar_color = (n) => { color = usecolor ? altarcolors[n] : NO_COLOR; };
    const expl_dark = 0, expl_noxious = 1, expl_muddy = 2, expl_wet = 3,
          expl_magical = 4, expl_fiery = 5, expl_frosty = 6;

    if (trigger === gm_levelchange)
        game.glyphmap_perlevel_flags = 0;

    if (!game.glyphmap_perlevel_flags) {
        /*
         *    GMAP_SET                0x00000001
         *    GMAP_ROGUELEVEL         0x00000002
         */
        game.glyphmap_perlevel_flags |= GMAP_SET;

        if (Is_rogue_level(game.u?.uz))
            game.glyphmap_perlevel_flags |= GMAP_ROGUELEVEL;
    }

    for (glyph = 0; glyph < MAX_GLYPH; ++glyph) {
        const gmap = gm[glyph];
        gmap.glyphflags = 0;

        /*
         *  Map the glyph to a character and color.
         *
         *  Warning:  For speed, this makes an assumption on the order of
         *            offsets.  The order is set in display.h.
         */
        if ((offset = (glyph - GLYPH_NOTHING_OFF)) >= 0) {
            gmap.sym.symidx = SYM_NOTHING + SYM_OFF_X;
            color = NO_COLOR;
            gmap.glyphflags |= MG_NOTHING;
        } else if ((offset = (glyph - GLYPH_UNEXPLORED_OFF)) >= 0) {
            gmap.sym.symidx = SYM_UNEXPLORED + SYM_OFF_X;
            color = NO_COLOR;
            gmap.glyphflags |= MG_UNEXPL;
        } else if ((offset = (glyph - GLYPH_STATUE_FEM_PILETOP_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = CLR_RED;
            else
                obj_color(ONAMES.STATUE);
            gmap.glyphflags |= (MG_STATUE | MG_FEMALE | MG_OBJPILE);
        } else if ((offset = (glyph - GLYPH_STATUE_MALE_PILETOP_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = CLR_RED;
            else
                obj_color(ONAMES.STATUE);
            gmap.glyphflags |= (MG_STATUE | MG_MALE | MG_OBJPILE);
        } else if ((offset = (glyph - GLYPH_BODY_PILETOP_OFF)) >= 0) {
            gmap.sym.symidx = objects[ONAMES.CORPSE].oc_class + SYM_OFF_O;
            if (has_rogue_color)
                color = CLR_RED;
            else
                mon_color(offset);
            gmap.glyphflags |= (MG_CORPSE | MG_OBJPILE);
        } else if ((offset = (glyph - GLYPH_OBJ_PILETOP_OFF)) >= 0) {
            gmap.sym.symidx = objects[offset].oc_class + SYM_OFF_O;
            if (offset === ONAMES.BOULDER)
                gmap.sym.symidx = SYM_BOULDER + SYM_OFF_X;
            if (has_rogue_color) {
                switch (objects[offset].oc_class) {
                case OCLASSES.COIN_CLASS:
                    color = CLR_YELLOW;
                    break;
                case OCLASSES.FOOD_CLASS:
                    color = CLR_RED;
                    break;
                default:
                    color = CLR_BRIGHT_BLUE;
                    break;
                }
            } else
                obj_color(offset);
            gmap.glyphflags |= MG_OBJPILE;
        } else if ((offset = (glyph - GLYPH_STATUE_FEM_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = CLR_RED;
            else
                obj_color(ONAMES.STATUE);
            gmap.glyphflags |= (MG_STATUE | MG_FEMALE);
        } else if ((offset = (glyph - GLYPH_STATUE_MALE_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = CLR_RED;
            else
                obj_color(ONAMES.STATUE);
            gmap.glyphflags |= (MG_STATUE | MG_MALE);
        } else if ((offset = (glyph - GLYPH_WARNING_OFF)) >= 0) { /* warn flash */
            gmap.sym.symidx = offset + SYM_OFF_W;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                warn_color(offset);
        } else if ((offset = (glyph - GLYPH_EXPLODE_FROSTY_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_frosty);
        } else if ((offset = (glyph - GLYPH_EXPLODE_FIERY_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_fiery);
        } else if ((offset = (glyph - GLYPH_EXPLODE_MAGICAL_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_magical);
        } else if ((offset = (glyph - GLYPH_EXPLODE_WET_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_wet);
        } else if ((offset = (glyph - GLYPH_EXPLODE_MUDDY_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_muddy);
        } else if ((offset = (glyph - GLYPH_EXPLODE_NOXIOUS_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_noxious);
        } else if ((offset = (glyph - GLYPH_EXPLODE_DARK_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_expl_tl + offset + SYM_OFF_P;
            explode_color(expl_dark);
        } else if ((offset = (glyph - GLYPH_SWALLOW_OFF)) >= 0) {
            /* see swallow_to_glyph() in display.c */
            gmap.sym.symidx = (CM.S_sw_tl + (offset & 0x7)) + SYM_OFF_P;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                mon_color(offset >> 3);
        } else if ((offset = (glyph - GLYPH_CMAP_C_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_digbeam + offset + SYM_OFF_P;
            if (has_rogue_color)
                color = cmap_to_roguecolor(CM.S_digbeam + offset);
            else
                cmap_color(CM.S_digbeam + offset);
        } else if ((offset = (glyph - GLYPH_ZAP_OFF)) >= 0) {
            /* see zapdir_to_glyph() in display.c */
            gmap.sym.symidx = (CM.S_vbeam + (offset & 0x3)) + SYM_OFF_P;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                color = usecolor ? zapcolors[offset >> 2] : NO_COLOR;
        } else if ((offset = (glyph - GLYPH_CMAP_B_OFF)) >= 0) {
            const cmap = CM.S_grave + offset;
            const sym = showsyms_at(cmap + SYM_OFF_P);

            gmap.sym.symidx = cmap + SYM_OFF_P;
            cmap_color(cmap);
            if (!usecolor) {
                let spec_cmap = 0;

                /* provide a visible difference between water and lava
                   if they use the same symbol and color is disabled;
                   similar for floor and ice, for fountain vs sink, and for
                   corridor engravings (CMAP_A below) */
                switch (cmap) {
                case CM.S_lava:
                case CM.S_lavawall:
                    if (sym === showsyms_at(CM.S_pool + SYM_OFF_P)
                        || sym === showsyms_at(CM.S_water + SYM_OFF_P))
                        spec_cmap = MG_BW_LAVA;
                    break;
                case CM.S_ice:
                    if (sym === showsyms_at(CM.S_room + SYM_OFF_P)
                        || sym === showsyms_at(CM.S_darkroom + SYM_OFF_P))
                        spec_cmap = MG_BW_ICE;
                    break;
                case CM.S_sink:
                    if (sym === showsyms_at(CM.S_fountain + SYM_OFF_P))
                        spec_cmap = MG_BW_SINK;
                    break;
                }
                gmap.glyphflags |= spec_cmap;
            } else if (has_rogue_color) {
                color = cmap_to_roguecolor(cmap);
            }
        } else if ((offset = (glyph - GLYPH_ALTAR_OFF)) >= 0) {
            /* unaligned, chaotic, neutral, lawful, other altar */
            gmap.sym.symidx = CM.S_altar + SYM_OFF_P;
            if (has_rogue_color)
                color = cmap_to_roguecolor(CM.S_altar);
            else
                altar_color(offset);
        } else if ((offset = (glyph - GLYPH_CMAP_A_OFF)) >= 0) {
            const cmap = CM.S_ndoor + offset;

            gmap.sym.symidx = cmap + SYM_OFF_P;
            cmap_color(cmap);
            const sym = showsyms_at(gmap.sym.symidx);
            /*
             *   Some specialty color mappings not hardcoded in data init
             */
            if (has_rogue_color) {
                color = cmap_to_roguecolor(cmap);
            /* provide a visible difference if normal and lit corridor
               use the same symbol */
            } else if (cmap === CM.S_litcorr
                       && sym === showsyms_at(CM.S_corr + SYM_OFF_P)) {
                color = CLR_WHITE;
            /* likewise for corridor and engraving-in-corridor */
            } else if (cmap === CM.S_engrcorr
                       && (sym === showsyms_at(CM.S_corr + SYM_OFF_P)
                           || sym === showsyms_at(CM.S_litcorr + SYM_OFF_P))) {
                gmap.glyphflags |= MG_BW_ENGR;
            }
        } else if ((offset = (glyph - GLYPH_CMAP_SOKO_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_vwall + offset + SYM_OFF_P;
            wall_color(sokoban_walls);
        } else if ((offset = (glyph - GLYPH_CMAP_KNOX_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_vwall + offset + SYM_OFF_P;
            wall_color(knox_walls);
        } else if ((offset = (glyph - GLYPH_CMAP_GEH_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_vwall + offset + SYM_OFF_P;
            wall_color(gehennom_walls);
        } else if ((offset = (glyph - GLYPH_CMAP_MINES_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_vwall + offset + SYM_OFF_P;
            wall_color(mines_walls);
        } else if ((offset = (glyph - GLYPH_CMAP_MAIN_OFF)) >= 0) {
            gmap.sym.symidx = CM.S_vwall + offset + SYM_OFF_P;
            if (has_rogue_color)
                color = cmap_to_roguecolor(CM.S_vwall + offset);
            else
                wall_color(main_walls);
        } else if ((offset = (glyph - GLYPH_CMAP_STONE_OFF)) >= 0) {
            gmap.sym.symidx = SYM_OFF_P;
            cmap_color(CM.S_stone);
        } else if ((offset = (glyph - GLYPH_OBJ_OFF)) >= 0) {
            gmap.sym.symidx = objects[offset].oc_class + SYM_OFF_O;
            if (offset === ONAMES.BOULDER)
                gmap.sym.symidx = SYM_BOULDER + SYM_OFF_X;
            if (has_rogue_color) {
                switch (objects[offset].oc_class) {
                case OCLASSES.COIN_CLASS:
                    color = CLR_YELLOW;
                    break;
                case OCLASSES.FOOD_CLASS:
                    color = CLR_RED;
                    break;
                default:
                    color = CLR_BRIGHT_BLUE;
                    break;
                }
            } else
                obj_color(offset);
        } else if ((offset = (glyph - GLYPH_RIDDEN_FEM_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                /* This currently implies that the hero is here -- monsters */
                /* don't ride (yet...).  Should we set it to yellow like in */
                /* the monster case below?  There is no equivalent in rogue.
                 */
                color = NO_COLOR;
            else
                mon_color(offset);
            gmap.glyphflags |= (MG_RIDDEN | MG_FEMALE);
        } else if ((offset = (glyph - GLYPH_RIDDEN_MALE_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                mon_color(offset);
            gmap.glyphflags |= (MG_RIDDEN | MG_MALE);
        } else if ((offset = (glyph - GLYPH_BODY_OFF)) >= 0) {
            gmap.sym.symidx = objects[ONAMES.CORPSE].oc_class + SYM_OFF_O;
            if (has_rogue_color)
                color = CLR_RED;
            else
                mon_color(offset);
            gmap.glyphflags |= MG_CORPSE;
        } else if ((offset = (glyph - GLYPH_DETECT_FEM_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                mon_color(offset);
            /* Disabled for now; anyone want to get reverse video to work? */
            /* is_reverse = TRUE; */
            gmap.glyphflags |= (MG_DETECT | MG_FEMALE);
        } else if ((offset = (glyph - GLYPH_DETECT_MALE_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                mon_color(offset);
            /* Disabled for now; anyone want to get reverse video to work? */
            /* is_reverse = TRUE; */
            gmap.glyphflags |= (MG_DETECT | MG_MALE);
        } else if ((offset = (glyph - GLYPH_INVIS_OFF)) >= 0) {
            gmap.sym.symidx = SYM_INVISIBLE + SYM_OFF_X;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                invis_color(offset);
            gmap.glyphflags |= MG_INVIS;
        } else if ((offset = (glyph - GLYPH_PET_FEM_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                pet_color(offset);
            gmap.glyphflags |= (MG_PET | MG_FEMALE);
        } else if ((offset = (glyph - GLYPH_PET_MALE_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color)
                color = NO_COLOR;
            else
                pet_color(offset);
            gmap.glyphflags |= (MG_PET | MG_MALE);
        } else if ((offset = (glyph - GLYPH_MON_FEM_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color) {
                color = NO_COLOR;
            } else {
                mon_color(offset);
            }
            gmap.glyphflags |= MG_FEMALE;
        } else if ((offset = (glyph - GLYPH_MON_MALE_OFF)) >= 0) {
            gmap.sym.symidx = mons[offset].mlet + SYM_OFF_M;
            if (has_rogue_color) {
                color = CLR_YELLOW;
            } else {
                mon_color(offset);
            }
            gmap.glyphflags |= MG_MALE;
        }

        /* This was requested by a blind player to enhance screen reader use
         */
        if (game.sysopt?.accessibility === 1 && (gmap.glyphflags & MG_PET) !== 0) {
            const pet_override = ((game.glyphmap_perlevel_flags & GMAP_ROGUELEVEL)
                         ? go_ov_rogue_syms[SYM_PET_OVERRIDE + SYM_OFF_X]
                         : go_ov_primary_syms[SYM_PET_OVERRIDE + SYM_OFF_X]);

            if (showsyms_at(pet_override) !== ' '.charCodeAt(0))
                gmap.sym.symidx = SYM_PET_OVERRIDE + SYM_OFF_X;
        }

        /* Turn off color if no color defined, or rogue level w/o PC graphics.
         */
        if ((!has_color(color)
             || ((game.glyphmap_perlevel_flags & GMAP_ROGUELEVEL)
                 && !has_rogue_color)) || !usecolor)
            color = NO_COLOR;
        gmap.sym.color = color;
    }
    game.glyph_reset_timestamp = game.moves;
}

symbols_wire_display({ reset_glyphmap });
