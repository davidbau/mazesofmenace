import { maybe_unhide_at } from './mon.js';
import { is_rider, locomotion } from './mondata.js';
import { goodpos } from './makemon.js';
import { rloc_to, enexto, random_teleport_level, rloco } from './teleport.js';
import { extension_water_support_at } from './extension-queries.js';
import { revive_corpse, flooreffects } from './do.js';
import { obj_ice_effects, add_to_migration, is_weptool } from './mkobj.js';
import { spot_time_left, spot_stop_timers, MELT_ICE_AWAY } from './timeout.js';
import { float_vs_flight } from './polyself.js';
import { float_up, float_down, blow_up_landmine, fill_pit, deltrap, seetrap, feeltrap, launch_obj, selftouch } from './trap.js';
import { incr_itimeout } from './potion.js';
import { You_cant, pline_dir } from './pline.js';
import { u_wield_art, attacks } from './artifact.js';
import { ART_STING } from './artilist_data.js';
import { TT_NONE } from './const.js';
import { FROMOUTSIDE, FROMFORM, I_SPECIAL, W_ARTI, NO_KILLER_PREFIX, TIMEOUT, A_DEX, Is_airlevel, DRAWBRIDGE_UP, DB_UNDER, DB_ICE, MAX_TYPE, IN_SIGHT, MIGR_RANDOM, ROLL, LAUNCH_KNOWN, xFLOOR, xGROUND, xOPENDOOR, xSHUTDOOR, xSWAMP, xSUBMERGED, xSEA, xWATERWALL, TREE, DOOR, D_TRAPPED, MOAT, Is_earthlevel, Is_juiblex_level } from './const.js';
import { obj_extract_self, useupf, freeinv } from './invent.js';
import { place_object, splitobj, remove_object } from './mkobj.js';
import { exercise, ACURR, acurrstr } from './attrib.js';
import { breaktest } from './dothrow.js';
import { hit_bars } from './mthrowu.js';
import { setuwep_with_feedback } from './wield.js';
import { BRK_BY_HERO, BRK_FROM_INV, BRK_MELEE, BRK_KNOWN2BREAK,
         BRK_KNOWN2NOTBREAK, WEB, P_UNSKILLED } from './const.js';
import { A_STR, LANDMINE, SPIKED_PIT, PIT, HOLE, TRAPDOOR,
         LEVEL_TELEP, TELEP_TRAP, ROLLING_BOULDER_TRAP, FAILEDUNTRAP, NO_TRAP } from './const.js';
import { the, xname, doname, ansimpleoname, Tobjnam, otense,
         bare_artifactname, makeplural } from './objnam.js';
import { costly_spot, stolen_value } from './shk.js';
import { You_hear, There } from './pline.js';
import { flush_screen, glyph_at, map_invisible, newsym, unmap_invisible,
         unmap_object, map_object, back_to_glyph } from './display.js';
import { YMonnam, m_monnam, mon_nam, y_monnam } from './do_name.js';
import { is_flimsy } from './obj.js';
import { You, You_feel, pline_xy, pline_The, set_msg_xy, Norep } from './pline.js';
import { feel_location } from './display.js';
import { can_ooze, can_fog, accessible } from './monmove.js';
import { dig_typ, use_pick_axe2, bury_objs, buried_ball,
         buried_ball_to_punishment } from './dig.js';
import { docrt } from './display.js';
import { worm_cross } from './worm.js';
import { block_door, block_entry, u_entered_shop, u_left_shop } from './shk.js';
import { curr_mon_load } from './mon.js';
import { inv_weight, weight_cap } from './attrib.js';
import { carrying } from './invent.js';
import { a_monnam, upstart, pmname } from './do_name.js';
import { an } from './objnam.js';
import { is_door_mappear, helpless, DEADMONSTER } from './monst.js';
import { dist2, distmin, ing_suffix } from './hacklib.js';
import { Levitation, Flying, Fire_resistance, Underwater,
         Hallucination, Deaf, Passes_walls, Stealth, Swimming,
         Amphibious, Breathless } from './youprop.js';
import { is_pool_or_lava, is_db_wall, db_under_typ, is_ice } from './dbridge.js';
import { is_pool, is_lava, t_at, m_at, is_pick, is_blade, seemimic,
         wake_msg } from './mon.js';
import { hliquid } from './do_name.js';
import { Is_waterlevel, WATER, LAVAPOOL, POOL, AIR, PLNMSG_BACK_ON_GROUND } from './const.js';
import { waterbody_name } from './pager.js';
import { surface, recalc_mapseen, depth, get_level, Is_medusa_level } from './dungeon.js';
import { pickup, can_reach_floor, loot_mon } from './pickup.js';
import { dotrap, immune_to_trap, into_vs_onto } from './trap.js';
import { is_pit, EXT_ENCUMBER, HVY_ENCUMBER, IS_FURNITURE, STAIRS, ECMD_OK, ECMD_TIME, OBJ_AT, GOLD_SYM, TT_BEARTRAP, TT_PIT, TT_WEB, TT_LAVA, TT_INFLOOR, TT_BURIEDBALL } from './const.js';
import { near_capacity } from './attrib.js';
import { gethungry } from './eat.js';
import { cmdq_clear, cmdq_peek, closed_door, paranoid_query, xytodir } from './cmd.js';
import { doopen_indir } from './lock.js';
import { dokick } from './dokick.js';
import { CMDQ_EXTCMD } from './const.js';
import { delobj } from './mon.js';
import { block_point, recalc_block_point } from './vision.js';
import { add_damage, pay_for_damage } from './shk.js';
import { IS_WALL, SDOOR, NO_PART, LL_CONDUCT, SHOP_DOOR_COST } from './const.js';
import { dissolve_bars } from './monmove.js';
import { morehungry } from './eat.js';
import { b_trapped } from './trap.js';
import { livelog_printf } from './pline.js';
import { watch_dig, digging_context, clear_digging_context, SHOP_WALL_DMG } from './dig.js';
import { on_level } from './dungeon.js';
import { d } from './rng.js';
import { Warning, Half_physical_damage, Protection_from_shape_changers } from './youprop.js';
import { ESHK, RLOC_NOMSG, something, DISMOUNT_FELL, DISMOUNT_GENERIC, invlet_basic, GP_ALLOW_U, A_CON } from './const.js';
import { hard_helmet, helm_simple_name, Ring_off, Boots_off, off_msg, stop_donning } from './do_wear.js';
import { fall_asleep } from './timeout.js';
import { mnexto } from './mon.js';
import { mdamageu } from './mhitu.js';
import { ceiling } from './dungeon.js';
import { Amonnam } from './do_name.js';
import { dismount_steed } from './steed.js';
import { grounded, sokoban_guilt, back_on_ground } from './trap.js';
import { autopick_testobj } from './pickup.js';
import { addtobill, subfrombill, shop_keeper, onshopbill, find_objowner } from './shk.js';
import { paranoia_bits, boolean_option } from './options.js';
import { PARANOID_TRAP, PARANOID_CONFIRM, TRAPNUM, TRAP_CLEARLY_IMMUNE } from './const.js';
import { Blind, Stunned, Confusion, Cold_resistance, Fumbling } from './youprop.js';
import { visible_region_at, reg_damg } from './region.js';
import { defsyms } from './drawing_data.js';
// hack.js — the hero's movement and the terrain predicates that go with it.
// C ref: src/hack.c
//
// These three predicates decide, for every monster and for the hero, whether a
// square can be entered. They had been living in mon.js and dog.js because
// those were their first callers; their C home is hack.c and this is it.
//
// None of them draws.

import { game } from './gstate.js';
import { do_attack, explum, stumble_onto_mimic } from './uhitm.js';
import { rehumanize, body_part } from './polyself.js';
import { FOOT } from './const.js';
import { wake_nearto } from './mon.js';
import { attacktype, attacktype_fordmg } from './mondata.js';
import { sensemon, is_safemon, mon_visible, pline, urgent_pline, canspotmon } from './display.js';
import { hides_under, noattacks, is_hider, ceiling_hider } from './mondata.js';
import { onscary } from './monmove.js';
import { PMNAMES, MONSYMS, ATTKS } from './monst_data.js';
import { rn1, rn2, rnd } from './rng.js';
import {
    IS_STWALL, IS_TREE, IS_OBSTRUCTED,
    W_NONDIGGABLE, W_NONPASSWALL,

    ROOMOFFSET, MAXNROFROOMS, OROOM, COURT, SWAMP, BEEHIVE, MORGUE,
    BARRACKS, ZOO, DELPHI, TEMPLE, LEPREHALL, COCKNEST, ANTHOLE,
    SHOPBASE, NO_ROOM, SHARED, SHARED_PLUS, COLNO, ROWNO, CQ_CANNED,
    VIBRATING_SQUARE, LAVAWALL, IS_WATERWALL, STONE, CORR, SCORR, ICE, ROOM, IS_AIR,
    THRONE, SINK, GRAVE, FOUNTAIN, ALTAR, D_ISOPEN, ACCESSIBLE, IS_SDOOR,
    M_AP_OBJECT, M_AP_FURNITURE, M_AP_TYPE, isok, u_at,
    IRONBARS, IS_DOOR, D_NODOOR, D_BROKEN, WT_SQUEEZABLE_INV,
    WT_TOOMUCH_DIAGONAL, DO_MOVE, TEST_MOVE, TEST_TRAV, TEST_TRAP,
    RUN_TPORT, RUN_LEAP, RUN_STEP, RUN_CRAWL,
    DIR_W, DIR_N, DIR_E, DIR_S, DIR_NW, DIR_NE, DIR_SE, DIR_SW,
    xdir, ydir, N_DIRS, Upolyd } from './const.js';
import { sobj_at } from './invent.js';
import { couldsee, cansee } from './vision.js';
import { D_CLOSED, D_LOCKED } from './const.js';
import { done } from './end.js';
import { DIED } from './const.js';
import { ONAMES, OCLASSES } from './objects_data.js';
import { In_sokoban, dungeon_display_name } from './dungeon.js';
import { inside_room } from './sp_lev.js';
import { cmap_names } from './drawing_data.js';
import { tunnels, needspick, passes_walls, passes_bars, dmgtype,
         metallivorous, throws_rocks, verysmall, bigmonst, amorphous,
         is_whirly, noncorporeal, slithy } from './mondata.js';
import { INTRINSIC } from './const.js';
import { start_timer, stop_timer, peek_timer, TIMER_OBJECT, ZOMBIFY_MON }
    from './timeout.js';
import { Hello } from './role.js';
import { digests, is_floater, is_clinger, likes_lava, resists_cold } from './mondata.js';
import { objdescr_is } from './o_init.js';
import { Wwalking } from './youprop.js';
import { s_suffix } from './hacklib.js';
import { uteetering_at_seen_pit } from './trap.js';
import { P_SKILL, uwep_skill_type, use_skill, weapon_descr } from './weapon.js';
import { P_RIDING, P_BASIC } from './const.js';
import { rider_cant_reach } from './steed.js';
import { canseemon } from './display.js';
import { x_monnam } from './do_name.js';
import { has_mgivenname, SUPPRESS_SADDLE, ARTICLE_YOUR, ARTICLE_A, ARTICLE_NONE } from './const.js';
import { distu, next2u } from './hacklib.js';
import { type_is_pname } from './mondata.js';
import { impossible } from './pline.js';
import { directionname } from './cmd.js';
import { trapname } from './trap.js';
import { Is_rogue_level } from './const.js';
import { tmp_at } from './display.js';
import { DISP_ALL, DISP_END, def_warnsyms } from './const.js';
import { showsyms_at, SYM_OFF_W } from './symbols.js';

// src/hack.c:2996 runmode_delay_output(). Multi-turn actions and running
// periodically expose their intermediate screen. The default "run" mode
// does so every seventh move; "walk" does so every move, "crawl" adds four
// more delays, and "teleport" suppresses all intermediate updates.
export async function runmode_delay_output() {
    const mode = game.flags?.runmode ?? RUN_LEAP;
    if (!(game.context?.run || game.multi) || mode === RUN_TPORT)
        return;
    if (mode === RUN_LEAP && (game.moves % 7) !== 0)
        return;

    (game.disp ||= {}).time_botl = !!game.flags?.time;
    await flush_screen(1); /* curs_on_u() */
    if (!game.animationFrame)
        return;
    await game.animationFrame();
    if (mode === RUN_CRAWL) {
        await game.animationFrame();
        await game.animationFrame();
        await game.animationFrame();
        await game.animationFrame();
    }
}

// src/hack.c:982 invocation_pos(), the ritual square on the penultimate
// Gehennom level.
export function invocation_pos(x, y) {
    const uz = game.u?.uz;
    const dgn = uz && game.dungeons?.[uz.dnum];
    const pos = game.invocation_pos;
    return !!(uz && dgn?.flags?.hellish
              && uz.dlevel === dgn.num_dunlevs - 1 && pos
              && x === pos.x && y === pos.y);
}

// src/hack.c:3064 invocation_message(), the clue emitted after arriving on
// the ritual square.
export async function invocation_message() {
    const u = game.u;
    const onStairs = (() => {
        for (let stway = game.stairs; stway; stway = stway.next)
            if (stway.sx === u.ux && stway.sy === u.uy)
                return true;
        return false;
    })();
    if (!invocation_pos(u.ux, u.uy) || onStairs)
        return;

    const candelabrum = carrying(ONAMES.CANDELABRUM_OF_INVOCATION);
    nomul(0);
    let where;
    if (u.usteed)
        where = `beneath ${y_monnam(u.usteed)}`;
    else if (Levitation() || Flying())
        where = 'beneath you';
    else
        where = `under your ${makeplural(body_part(FOOT))}`;
    await You_feel(`a strange vibration ${where}.`);
    (u.uevent ||= {}).uvibrated = 1;

    if (candelabrum?.spe === 7 && candelabrum.lamplit) {
        await pline(`${The(xname(candelabrum))} ${
            Blind() ? 'throbs palpably' : 'glows with a strange light'}!`);
    }
}

// src/hack.c:647 still_chewing() — the hero, as a tunneling monster, chews
// through rock, a boulder, a tree, iron bars or a door at <x,y>; 1 while
// still chewing, 0 once through
export async function still_chewing(x, y) {
    const u = game.u;
    const lev = game.level.at(x, y);
    const boulder = sobj_at(ONAMES.BOULDER, x, y);
    let digtxt = null, dmgtxt = null;
    const dig = digging_context();

    if (dig.down) /* not continuing prev dig (w/ pick-axe) */
        clear_digging_context();

    if (!boulder
        && ((IS_OBSTRUCTED(lev.typ) && !may_dig(x, y))
            /* may_dig() checks W_NONDIGGABLE but doesn't handle iron bars */
            || (lev.typ === IRONBARS && (lev.wall_info & W_NONDIGGABLE)))) {
        await You(`hurt your teeth on the ${
            (lev.typ === IRONBARS)
                ? 'bars'
                : IS_TREE(lev.typ)
                    ? 'tree'
                    : 'hard stone'}.`);
        nomul(0);
        return 1;
    } else if (lev.typ === IRONBARS
               && metallivorous(game.youmonst.data) && u.uhunger > 1500) {
        /* finishing eating via 'morehungry()' doesn't handle choking */
        await You('are too full to eat the bars.');
        nomul(0);
        return 1;
    } else if (!dig.chew
               || dig.pos.x !== x
               || dig.pos.y !== y
               || !dig.level || !on_level(dig.level, u.uz)) {
        dig.down = false;
        dig.chew = true;
        dig.warned = false;
        dig.pos.x = x;
        dig.pos.y = y;
        dig.level = { dnum: u.uz.dnum, dlevel: u.uz.dlevel }; /* assign_level() */
        /* solid rock takes more work & time to dig through */
        dig.effort =
            (IS_OBSTRUCTED(lev.typ) && !IS_TREE(lev.typ) ? 30 : 60) + (u.udaminc | 0);
        await You(`start chewing ${
            (boulder || IS_TREE(lev.typ) || lev.typ === IRONBARS)
                ? 'on a'
                : 'a hole in the'} ${
            boulder
                ? 'boulder'
                : IS_TREE(lev.typ)
                    ? 'tree'
                    : IS_OBSTRUCTED(lev.typ)
                        ? 'rock'
                        : (lev.typ === IRONBARS)
                            ? 'bar'
                            : 'door'}.`);
        await watch_dig(null, x, y, false);
        return 1;
    } else if ((dig.effort += (30 + (u.udaminc | 0))) <= 100) {
        if (game.flags?.verbose !== false)
            await You(`${dig.chew ? 'continue' : 'begin'} chewing on the ${
                boulder
                    ? 'boulder'
                    : IS_TREE(lev.typ)
                        ? 'tree'
                        : IS_OBSTRUCTED(lev.typ)
                            ? 'rock'
                            : (lev.typ === IRONBARS)
                                ? 'bars'
                                : 'door'}.`);
        dig.chew = true;
        await watch_dig(null, x, y, false);
        return 1;
    }

    /* Okay, you've chewed through something */
    if (!(u.uconduct.food | 0))
        livelog_printf(LL_CONDUCT,
                       `ate for the first time, by chewing through ${
                       boulder ? 'a boulder'
                       : IS_TREE(lev.typ) ? 'a tree'
                         : IS_OBSTRUCTED(lev.typ) ? 'rock'
                           : (lev.typ === IRONBARS) ? 'iron bars'
                             : 'a door'}`);
    u.uconduct.food = (u.uconduct.food | 0) + 1;
    u.uhunger += rnd(20);

    if (boulder) {
        delobj(boulder);         /* boulder goes bye-bye */
        await You('eat the boulder.'); /* yum */

        /*
         *  The location could still block because of
         *      1. More than one boulder
         *      2. Boulder stuck in a wall/stone/door.
         *
         *  [perhaps use does_block() below (from vision.c)]
         */
        if (IS_OBSTRUCTED(lev.typ) || closed_door(x, y)
            || sobj_at(ONAMES.BOULDER, x, y)) {
            block_point(x, y); /* delobj will unblock the point */
            /* reset dig state */
            clear_digging_context();
            return 1;
        }

    } else if (IS_WALL(lev.typ)) {
        if (in_rooms(x, y, SHOPBASE)) {
            add_damage(x, y, SHOP_WALL_DMG());
            dmgtxt = 'damage';
        }
        digtxt = 'chew a hole in the wall.';
        if (game.level.flags?.is_maze_lev) {
            lev.typ = ROOM;
        } else if (game.level.flags?.is_cavernous_lev && !in_town(x, y)) {
            lev.typ = CORR;
        } else {
            lev.typ = DOOR;
            lev.doormask = D_NODOOR;
        }
    } else if (IS_TREE(lev.typ)) {
        digtxt = 'chew through the tree.';
        lev.typ = ROOM;
    } else if (lev.typ === IRONBARS) {
        if (metallivorous(game.youmonst.data)) { /* should always be True here */
            /* arbitrary amount; unlike proper eating, nutrition is
               bestowed in a lump sum at the end */
            const nut = game.objects[ONAMES.HEAVY_IRON_BALL].oc_weight;

            /* lesshungry() requires that victual be set up, so skip it;
               morehungry() of a negative amount will increase nutrition
               without any possibility of choking to death on the meal;
               updates hunger state and requests status update if changed */
            await morehungry(-nut);
        }
        digtxt = u_at(x, y)
                 ? 'devour the iron bars.'
                 : 'eat through the bars.';
        await dissolve_bars(x, y);
    } else if (lev.typ === SDOOR) {
        if (lev.doormask & D_TRAPPED) {
            lev.doormask = D_NODOOR;
            await b_trapped('secret door', NO_PART);
        } else {
            digtxt = 'chew through the secret door.';
            lev.doormask = D_BROKEN;
        }
        lev.typ = DOOR;

    } else if (IS_DOOR(lev.typ)) {
        if (in_rooms(x, y, SHOPBASE)) {
            add_damage(x, y, SHOP_DOOR_COST);
            dmgtxt = 'break';
        }
        if (lev.doormask & D_TRAPPED) {
            lev.doormask = D_NODOOR;
            await b_trapped('door', NO_PART);
        } else {
            digtxt = 'chew through the door.';
            lev.doormask = D_BROKEN;
        }

    } else { /* STONE or SCORR */
        digtxt = 'chew a passage through the rock.';
        lev.typ = CORR;
    }

    recalc_block_point(x, y); /* vision */
    newsym(x, y);
    if (digtxt)
        await You(digtxt); /* after newsym */
    if (dmgtxt)
        await pay_for_damage(dmgtxt, false);
    clear_digging_context();
    return 0;
}

// src/hack.c:825 movobj()
export function movobj(obj, ox, oy) {
    /* optimize by leaving on the fobj chain? */
    obj_extract_self(obj); /* remove_object(obj) */
    maybe_unhide_at(obj.ox, obj.oy);
    newsym(obj.ox, obj.oy);
    const placement = place_object(obj, ox, oy);
    if (placement)
        return placement.then(() => newsym(ox, oy));
    newsym(ox, oy);
}

// src/hack.c:836 dosinkfall()
async function dosinkfall() {
    const fell_on_sink = 'fell onto a sink';
    const u = game.u;
    let lev_boots = u.uarmf && u.uarmf.otyp === ONAMES.LEVITATION_BOOTS;
    const innate_lev = !!(u.intrinsic.HLevitation & (FROMOUTSIDE | FROMFORM));
    const blockd_lev = u.blocked.LEVITATION === I_SPECIAL;
    const ufall = !innate_lev && !blockd_lev
        && !(u.intrinsic.HFlying || u.uprops.FLYING);

    if (!ufall) {
        await You(innate_lev || blockd_lev ? 'wobble unsteadily for a moment.'
                                          : 'gain control of your flight.');
    } else {
        const save_ELev = u.uprops.LEVITATION;
        const save_HLev = u.intrinsic.HLevitation;
        u.uprops.LEVITATION = u.intrinsic.HLevitation = 0;
        await You('crash to the floor!');
        let dmg = rn1(8, 25 - ACURR(A_CON));
        if (Half_physical_damage())
            dmg = Math.trunc((dmg + 1) / 2);
        await losehp(dmg, fell_on_sink, NO_KILLER_PREFIX);
        exercise(A_DEX, false);
        await selftouch('Falling, you');
        for (let obj = game.level.objectAt(u.ux, u.uy); obj; obj = obj.nexthere) {
            if (obj.oclass === OCLASSES.WEAPON_CLASS || is_weptool(obj, game.objects)) {
                await You(`fell on ${doname(obj)}.`);
                let dmg = rnd(3);
                if (Half_physical_damage())
                    dmg = Math.trunc((dmg + 1) / 2);
                await losehp(dmg, fell_on_sink, NO_KILLER_PREFIX);
                await exercise(A_CON, false);
            }
        }
        u.uprops.LEVITATION = save_ELev;
        u.intrinsic.HLevitation = save_HLev;
    }

    // Falling interrupts dressing. Levitation boots are removed even without a fall.
    if (ufall || lev_boots) {
        await stop_donning(lev_boots ? u.uarmf : null);
        lev_boots = u.uarmf && u.uarmf.otyp === ONAMES.LEVITATION_BOOTS;
    }

    u.uprops.LEVITATION &= ~W_ARTI;
    u.intrinsic.HLevitation &= ~(I_SPECIAL | TIMEOUT);
    u.intrinsic.HLevitation++;
    if (u.uleft && u.uleft.otyp === ONAMES.RIN_LEVITATION) {
        const obj = u.uleft;
        await Ring_off(obj);
        await off_msg(obj);
    }
    if (u.uright && u.uright.otyp === ONAMES.RIN_LEVITATION) {
        const obj = u.uright;
        await Ring_off(obj);
        await off_msg(obj);
    }
    if (lev_boots) {
        const obj = u.uarmf;
        await Boots_off();
        await off_msg(obj);
    }
    u.intrinsic.HLevitation--;
    float_vs_flight();
}

// src/hack.c:922 may_dig() — intended to be called only on ROCKs or TREEs. A
// non-diggable wall or tree cannot be tunnelled through, which is what stops
// can_reach_location() routing a pet's path through solid rock.
export function may_dig(x, y) {
    const lev = game.level.at(x, y);
    if (!lev)
        return false;

    return !((IS_STWALL(lev.typ) || IS_TREE(lev.typ))
             && (lev.wall_info & W_NONDIGGABLE));
}

// src/hack.c may_passwall() — a phasing monster still cannot cross a wall the
// level generator marked non-passable (vault walls, the Sanctum).
export function may_passwall(x, y) {
    const lev = game.level.at(x, y);
    if (!lev)
        return false;

    return !(IS_STWALL(lev.typ) && (lev.wall_info & W_NONPASSWALL));
}

// include/rm.h:538 Sokoban, active puzzle rules on the current level.
const Sokoban = () => !!game.level.flags.sokoban_rules;

// src/hack.c:939 bad_rock() — is this square one a monster cannot walk through?
//
// The port used to carry only three of the five terms. It was missing
// `|| !may_dig(x, y)`, so a tunneller with no pick was let through undiggable
// rock, and it was missing `&& may_passwall(x, y)`, so a phasing monster was
// let through a vault wall. Both errors open paths the C never opens, and a
// pet that believes it can reach a square walks a different route to it.
export function bad_rock(mdat, x, y) {
    const lev = game.level?.at(x, y);
    if (!lev)
        return true;

    return !!((Sokoban() && sobj_at(ONAMES.BOULDER, x, y))
            || (IS_OBSTRUCTED(lev.typ)
                && (!tunnels(mdat) || needspick(mdat) || !may_dig(x, y))
                && !(passes_walls(mdat) && may_passwall(x, y))));
}

// src/hack.c:145 could_move_onto_boulder() — can hero move onto a spot
// containing one or more boulders? used for m<dir>, travel, and boulder-push
// failure.
export function could_move_onto_boulder(sx, sy) {
    /* can if able to phaze through rock (must be poly'd, so not riding) */
    if (Passes_walls())
        return true;
    /* can't when riding */
    if (game.u.usteed)
        return false;
    /* can if a giant, unless doing so allows hero to pass into a
       diagonal squeeze at the same time */
    if (throws_rocks(game.youmonst.data))
        return (!game.u.dx || !game.u.dy
                || !(IS_OBSTRUCTED(game.level.at(game.u.ux, sy).typ)
                     && IS_OBSTRUCTED(game.level.at(sx, game.u.uy).typ)));
    /* can if tiny (implies carrying very little else couldn't move at all) */
    if (verysmall(game.youmonst.data))
        return true;
    /* can squeeze to spot if carrying extremely little, otherwise can't */
    /* src/hack.c:139 squeezeablylightinvent() */
    return !game.invent.length || inv_weight() <= -WT_SQUEEZABLE_INV;
}

// src/hack.c:953 cant_squeeze_thru() — caller has already decided that it's a
// tight diagonal; 1: can't fit, 2: possessions won't fit, 3: sokoban,
// 0: can squeeze through. Handles the hero as well as monsters; js/mon.js has
// an older private copy for mfndpos which predates this one.
export function cant_squeeze_thru(mon) {
    const is_u = mon === game.youmonst;
    const ptr = is_u ? game.youmonst.data : mon.data;

    if (is_u ? Passes_walls() : passes_walls(ptr))
        return 0;

    /* too big? */
    if (bigmonst(ptr)
        && !(amorphous(ptr) || is_whirly(ptr) || noncorporeal(ptr)
             || slithy(ptr) || can_fog(mon)))
        return 1;

    /* lugging too much junk? */
    const amt = is_u ? inv_weight() + weight_cap() : curr_mon_load(mon);
    /* (monsters take js/mon.js's private copy via mfndpos; the hero is the
       only caller that reaches here) */
    if (amt > WT_TOOMUCH_DIAGONAL)
        return 2;

    /* Sokoban restriction applies to hero only */
    if (is_u && Sokoban())
        return 3;

    return 0;
}

// src/hack.c:4063 doorless_door() — a doorway which lacks its door (NODOOR or
// BROKEN). All rogue level doors are doorless but disallow diagonal access, so
// they are treated as if their non-existent doors were actually present; the
// rogue level itself is not modelled yet.
export function doorless_door(x, y) {
    const lev_p = game.level?.at(x, y);

    if (!lev_p || !IS_DOOR(lev_p.typ))
        return false;
    /* all rogue level doors are doorless but disallow diagonal access, so
       we treat them as if their non-existent doors were actually present */
    if (Is_rogue_level(game.u.uz))
        return false;
    return !(lev_p.doormask & ~(D_NODOOR | D_BROKEN));
}

// src/hack.c:991 test_move() — is (ux+dx,uy+dy) an OK place to move? mode is
// DO_MOVE, TEST_MOVE, TEST_TRAV or TEST_TRAP.
export async function test_move(ux, uy, dx, dy, mode) {
    const x = ux + dx;
    const y = uy + dy;

    game.context.door_opened = false;

    if (!isok(x, y))
        return false;

    const tmpr = game.level.at(x, y);

    /*
     *  Check for physical obstacles.  First, the place we are going.
     */
    if (IS_OBSTRUCTED(tmpr.typ) || tmpr.typ === IRONBARS) {
        if (Blind() && mode === DO_MOVE)
            await feel_location(x, y);
        if (Passes_walls() && may_passwall(x, y)) {
            ; /* do nothing */
        } else if (Underwater()) {
            if (mode === DO_MOVE)
                await pline('There is an obstacle there.');
            return false;
        } else if (tmpr.typ === IRONBARS) {
            if (mode === DO_MOVE
                && (dmgtype(game.youmonst.data, ATTKS.AD_RUST)
                    || dmgtype(game.youmonst.data, ATTKS.AD_CORR)
                    || metallivorous(game.youmonst.data))
                && await still_chewing(x, y)) {
                return false;
            }
            if (!(Passes_walls() || passes_bars(game.youmonst.data))) {
                if (mode === DO_MOVE && game.flags?.mention_walls)
                    await You('cannot pass through the bars.');
                return false;
            }
        } else if (tunnels(game.youmonst.data)
                   && !needspick(game.youmonst.data)) {
            /* Eat the rock. */
            if (mode === DO_MOVE && await still_chewing(x, y))
                return false;
        } else if (game.flags?.autodig && !game.context.run
                   && !game.context.nopick
                   && game.u.uwep && is_pick(game.u.uwep)) {
            /* MRKR: Automatic digging when wielding the appropriate tool */
            if (mode === DO_MOVE)
                await use_pick_axe2(game.u.uwep);
            return false;
        } else {
            if (mode === DO_MOVE) {
                if (is_db_wall(x, y)) {
                    await pline('That drawbridge is up!');
                } else if (Passes_walls() && !may_passwall(x, y)
                           && In_sokoban(game.u.uz)) {
                    /* soko restriction stays even after puzzle is solved */
                    const name = dungeon_display_name(game.u.uz.dnum).replace(/^The /, '');
                    await pline_The(`${name} walls resist your ability.`);
                } else if (game.flags?.mention_walls) {
                    /* back_to_glyph() here yields a cmap glyph descriptor;
                       glyph_is_cmap(glyph) ? glyph_to_cmap(glyph) : -1 */
                    const glyph = back_to_glyph(tmpr, x, y);
                    const sym = Number.isInteger(glyph?.cmap) ? glyph.cmap : -1;
                    let buf;

                    if (sym === cmap_names.S_stone)
                        buf = 'solid stone';
                    else if (sym >= 0)
                        buf = an(defsyms[sym].explain);
                    else
                        buf = `impossible [background glyph=${sym}]`;
                    await pline_dir(xytodir(dx, dy), `It's ${buf}.`);
                }
            }
            return false;
        }
    } else if (IS_DOOR(tmpr.typ)) {
        if (closed_door(x, y)) {
            if (Blind() && mode === DO_MOVE)
                await feel_location(x, y);
            if (Passes_walls()) {
                ; /* do nothing */
            } else if (can_ooze(game.youmonst)) {
                if (mode === DO_MOVE)
                    await You('ooze under the door.');
            } else if (Underwater()) {
                if (mode === DO_MOVE)
                    await pline('There is an obstacle there.');
                return false;
            } else if (tunnels(game.youmonst.data)
                       && !needspick(game.youmonst.data)) {
                /* Eat the door. */
                if (mode === DO_MOVE && await still_chewing(x, y))
                    return false;
            } else {
                let through_testdiag = false;
                if (mode === DO_MOVE) {
                    if (amorphous(game.youmonst.data))
                        await You('try to ooze under the door,'
                                  + " but can't squeeze your possessions through.");
                    if ((game.flags?.autoopen !== false) && !game.context.run
                        && !Confusion() && !Stunned() && !Fumbling()) {
                        const tmp = await doopen_indir(x, y);
                        const cq = cmdq_peek(CQ_CANNED);
                        if (tmp === ECMD_OK && cq?.typ === CMDQ_EXTCMD
                            && cq.fn === dokick)
                            game.context.door_opened = true;
                        else
                            game.context.door_opened = !closed_door(x, y);
                        game.context.move = (ux !== game.u.ux || uy !== game.u.uy);
                    } else if (x === ux || y === uy) {
                        if (Blind() || Stunned() || ACURR(A_DEX) < 10
                            || Fumbling()) {
                            if (game.u.usteed) {
                                await You_cant(`lead ${y_monnam(game.u.usteed)} through that closed door.`);
                            } else {
                                await pline('Ouch!  You bump into a door.');
                                await exercise(A_DEX, false);
                            }
                            /* use current move; needed for the "ouch" case
                               but done for steed case too for consistency;
                               we haven't opened a door but we're going to
                               return False and without having 'door_opened'
                               set, 'move' would get reset by caller */
                            game.context.door_opened = true;
                            game.context.move = 1;
                            /* since we've just lied about successfully
                               moving, we need to manually stop running */
                            nomul(0);
                        } else
                            await pline('That door is closed.');
                    }
                } else if (mode === TEST_TRAV || mode === TEST_TRAP) {
                    /* C: goto testdiag — on survival, control falls out of
                       the door branch into the squeeze tests below */
                    const r = await test_move_testdiag(x, y, dx, dy, mode,
                                                       Passes_walls());
                    if (r !== 'fallthru')
                        return r;
                    through_testdiag = true;
                }
                if (!through_testdiag)
                    return false;
            }
        } else {
            const r = await test_move_testdiag(x, y, dx, dy, mode,
                                               Passes_walls());
            if (r !== 'fallthru')
                return r;
        }
    }
    if (dx && dy && bad_rock(game.youmonst.data, ux, y)
        && bad_rock(game.youmonst.data, x, uy)) {
        /* Move at a diagonal. */
        switch (cant_squeeze_thru(game.youmonst)) {
        case 3:
            if (mode === DO_MOVE)
                await You('cannot pass that way.');
            return false;
        case 2:
            if (mode === DO_MOVE)
                await You('are carrying too much to get through.');
            return false;
        case 1:
            if (mode === DO_MOVE)
                await pline('Your body is too large to fit through.');
            return false;
        default:
            break; /* can squeeze through */
        }
    } else if (dx && dy && worm_cross(ux, uy, x, y)) {
        /* consecutive long worm segments are at <ux,y> and <x,uy> */
        if (mode === DO_MOVE)
            await pline(`${YMonnam(m_at(ux, y))} is in your way.`);
        return false;
    }
    /* Pick travel path that does not require crossing a trap.
     * Avoid water and lava using the usual running rules.
     * (but not u.ux/u.uy because findtravelpath walks toward u.ux/u.uy) */
    if (game.context.run === 8 && mode !== DO_MOVE && !u_at(x, y)) {
        const t = t_at(x, y);

        if (t && t.tseen && t.ttyp !== VIBRATING_SQUARE)
            return (mode === TEST_TRAP);

        if ((tmpr.seenv && is_pool_or_lava(x, y))
            && ((IS_WATERWALL(tmpr.typ)
                 || tmpr.typ === LAVAWALL)
                || !(Levitation() || Flying()
                     || (is_pool(x, y) ? Known_wwalking()
                         : (Known_lwalking()
                            && is_lava(game.u.ux, game.u.uy))))))
            return (mode === TEST_TRAP);
    }

    if (mode === TEST_TRAP)
        return false; /* do not move through traps */

    const ust = game.level.at(ux, uy);

    /* Now see if other things block our way . . */
    if (dx && dy && !Passes_walls() && IS_DOOR(ust.typ)
        && (!doorless_door(ux, uy) || await block_entry(x, y))) {
        /* Can't move at a diagonal out of a doorway with door. */
        if (mode === DO_MOVE && game.flags?.mention_walls)
            await pline("You can't move diagonally out of an intact doorway.");
        return false;
    }

    if (sobj_at(ONAMES.BOULDER, x, y)
        && (Sokoban() || !Passes_walls())) {
        if (mode !== TEST_TRAV && game.context.run >= 2
            && !(Blind() || Hallucination())
            && !could_move_onto_boulder(x, y)) {
            if (mode === DO_MOVE && game.flags?.mention_walls)
                await pline_dir(xytodir(dx, dy), 'A boulder blocks your path.');
            return false;
        }
        if (mode === DO_MOVE) {
            /* tunneling monsters will chew before pushing */
            if (tunnels(game.youmonst.data) && !needspick(game.youmonst.data)
                && !Sokoban()) {
                if (await still_chewing(x, y))
                    return false;
            } else if ((await moverock()) < 0)
                return false;
        } else if (mode === TEST_TRAV) {
            /* never travel through boulders in Sokoban */
            if (Sokoban())
                return false;

            /* don't pick two boulders in a row, unless there's a way thru */
            if (sobj_at(ONAMES.BOULDER, ux, uy) && !Sokoban()) {
                if (!Passes_walls()
                    && !could_move_onto_boulder(ux, uy)
                    && !(tunnels(game.youmonst.data)
                         && !needspick(game.youmonst.data))
                    && !carrying(ONAMES.PICK_AXE)
                    && !carrying(ONAMES.DWARVISH_MATTOCK)
                    && !(carrying(ONAMES.WAN_DIGGING)
                         && !game.objects[ONAMES.WAN_DIGGING].oc_name_known))
                    return false;
            }
        }
        /* assume you'll be able to push it when you get there... */
    }

    /* OK, it is a legal place to move. */
    return true;
}

// The `testdiag` label inside src/hack.c:1138 test_move(): diagonal moves
// into an intact doorway are not allowed. Returns 'fallthru' when the C would
// fall out of the door branch and continue with the squeeze tests.
async function test_move_testdiag(x, y, dx, dy, mode, passesWalls) {
    if (dx && dy && !passesWalls
        && (!doorless_door(x, y) || await block_door(x, y))) {
        /* Diagonal moves into a door are not allowed. */
        if (mode === DO_MOVE) {
            if (Blind())
                await feel_location(x, y);
            if (Underwater() || game.flags?.mention_walls)
                await You_cant('move diagonally into an intact doorway.');
        }
        return false;
    }
    return 'fallthru';
}

// src/hack.c:4212 maybe_wail()
async function maybe_wail() {
    if ((game.moves || 0) <= (game.wailmsg || 0) + 50)
        return;

    game.wailmsg = game.moves || 0;
    const role = game.urole?.mnum;
    const race = game.urace?.mnum;
    const isWizard = role === 'PM_WIZARD' || role === PMNAMES.PM_WIZARD;
    const isValkyrie = role === 'PM_VALKYRIE' || role === PMNAMES.PM_VALKYRIE;
    const isElf = race === 'PM_ELF' || race === PMNAMES.PM_ELF;
    if (isWizard || isValkyrie || isElf) {
        const who = (isWizard || isValkyrie) ? game.urole.name.m : 'Elf';
        if (game.u.uhp === 1) {
            await pline(`${who} is about to die.`);
        } else {
            const powers = [
                'HTeleportation', 'HSee_invisible', 'HPoison_resistance',
                'HCold_resistance', 'HShock_resistance', 'HFire_resistance',
                'HSleep_resistance', 'HDisint_resistance',
                'HTeleport_control', 'HStealth', 'HFast', 'HInvis',
            ];
            const count = powers.filter(
                key => ((game.u.intrinsic?.[key] | 0) & INTRINSIC)).length;
            await pline(count >= 4
                ? `${who}, all your powers will be lost...`
                : `${who}, your life force is running out.`);
        }
    } else {
        await You_hear(game.u.uhp === 1
            ? 'the wailing of the Banshee...'
            : 'the howling of the CwnAnnwn...');
    }
}

// src/hack.c:4247 showdamage().
export async function showdamage(dmg) {
    if (!boolean_option('showdamage') || !dmg)
        return;
    await pline(`[HP ${-dmg}, ${Upolyd(game.u) ? game.u.mh : game.u.uhp} left]`);
}

// src/hack.c:4256 losehp().
export async function losehp(n, knam, k_format) {
    (game.disp ||= {}).botl = true;
    end_running(true);
    if (Upolyd(game.u)) {
        game.u.mh -= n;
        await showdamage(n);
        if (game.u.mh > game.u.mhmax)
            game.u.mhmax = game.u.mh;
        if (game.u.mh < 1) {
            const { rehumanize } = await import('./polyself.js');
            await rehumanize();
        } else if (n > 0 && game.u.mh * 10 < game.u.mhmax
                   && (game.u.intrinsic?.HUnchanging
                       || game.u.uprops?.UNCHANGING)) {
            await maybe_wail();
        }
        return;
    }

    game.u.uhp -= n;
    await showdamage(n);
    if (game.u.uhp > game.u.uhpmax)
        game.u.uhpmax = game.u.uhp;     /* perhaps n was negative */

    if (game.u.uhp < 1) {
        game.killer.format = k_format;
        game.killer.name = knam || '';
        await urgent_pline('You die...');
        await done(DIED);
    } else if (n > 0 && game.u.uhp * 10 < game.u.uhpmax) {
        await maybe_wail();
    }
}

// src/hack.c:3498 in_rooms() — the room numbers touching (x,y), as a string.
//
// Returns a STRING of room numbers, not a boolean, and callers test it with
// `*in_rooms(...)` — i.e. "is it non-empty". The odd shape comes from a square
// on a shared wall belonging to more than one room: SHARED steps by 2 to skip
// the diagonals, SHARED_PLUS steps by 1 to include them, and a plain room
// number short-circuits to just itself.
//
// `typewanted` filters: 0 accepts any room, SHOPBASE accepts every shop type.
// No draws anywhere in it.
export function in_rooms(x, y, typewanted) {
    /* svr.rooms in the C. The live array is game.level.rooms, assigned by
       mklev; game.rooms is initialised once in js/game.js and never written,
       so reading it here made every TYPE-FILTERED lookup fail -- in_rooms(x,
       y, SHOPBASE) and in_rooms(x, y, TEMPLE) always returned empty. */
    const rooms = game.level?.rooms || [];
    const subrooms = game.level?.subrooms || [];
    const goodtype = (rno) => {
        if (!typewanted)
            return true;
        const roomidx = rno - ROOMOFFSET;
        const room = roomidx <= MAXNROFROOMS
            ? rooms[roomidx]
            : subrooms.find(r => r.roomnoidx === roomidx);
        const typefound = room?.rtype;
        return typefound === typewanted
            || (typewanted === SHOPBASE && typefound > SHOPBASE);
    };

    let out = '';
    const push = (rno) => { out = String.fromCharCode(rno) + out; };

    let rno = game.level?.at(x, y)?.roomno ?? NO_ROOM;
    let step;
    switch (rno) {
    case NO_ROOM:
        return out;
    case SHARED:
        step = 2;
        break;
    case SHARED_PLUS:
        step = 1;
        break;
    default:                            /* a regular room number */
        if (goodtype(rno))
            push(rno);
        return out;
    }

    let min_x = x - 1, max_x = x + 1;
    if (x < 1) min_x += step;
    else if (x >= COLNO) max_x -= step;

    let min_y = y - 1, max_y_offset = 2;
    if (min_y < 0) {
        min_y += step;
        max_y_offset -= step;
    } else if ((min_y + max_y_offset) >= ROWNO) {
        max_y_offset -= step;
    }

    for (let xx = min_x; xx <= max_x; xx += step)
        for (let yy = 0; yy <= max_y_offset; yy += step) {
            rno = game.level?.at(xx, min_y + yy)?.roomno ?? NO_ROOM;
            if (rno >= ROOMOFFSET && !out.includes(String.fromCharCode(rno))
                && goodtype(rno))
                push(rno);
        }
    return out;
}

// src/hack.c:3588 move_update() tracks the rooms and shops which touch the
// hero's current square.  Vault timing and ambient sounds read u.urooms.
export function move_update(newlev) {
    const u = game.u;
    u.urooms0 = u.urooms || '';
    u.ushops0 = u.ushops || '';
    if (newlev) {
        u.urooms = u.uentered = u.ushops = u.ushops_entered = '';
        u.ushops_left = u.ushops0;
        return;
    }

    u.urooms = in_rooms(u.ux, u.uy, 0);
    u.uentered = '';
    u.ushops = '';
    u.ushops_entered = '';
    for (const ch of u.urooms) {
        if (!u.urooms0.includes(ch))
            u.uentered += ch;
        const roomidx = ch.charCodeAt(0) - ROOMOFFSET;
        const room = game.level?.rooms?.[roomidx]
            || (game.level?.subrooms || [])
                .find(candidate => candidate.roomnoidx === roomidx);
        const rtype = room?.rtype;
        if (rtype >= SHOPBASE) {
            u.ushops += ch;
            if (!u.ushops0.includes(ch))
                u.ushops_entered += ch;
        }
    }
    u.ushops_left = [...u.ushops0]
        .filter(ch => !u.ushops.includes(ch)).join('');
}

// src/hack.c:3466 monstinroom() and 3482 furniture_present().
function monster_in_room(mnum, roomno) {
    const roomch = String.fromCharCode(roomno + ROOMOFFSET);
    for (const mtmp of game.level?.monsters || []) {
        if (!DEADMONSTER(mtmp) && mtmp.mnum === mnum
            && in_rooms(mtmp.mx, mtmp.my, 0).includes(roomch))
            return mtmp;
    }
    return null;
}

function furniture_present(furniture, room) {
    for (let y = room.ly; y <= room.hy; y++)
        for (let x = room.lx; x <= room.hx; x++)
            if (game.level.at(x, y)?.typ === furniture
                && inside_room(room, x, y))
                return true;
    return false;
}

export function room_discovered(roomno) {
    const seen = (game.level._mapseen_rooms ||= []);
    if (!seen.includes(roomno)) {
        seen.push(roomno);
        recalc_mapseen();
    }
}

// src/hack.c:3626 check_special_room(): update room membership, deliver each
// special room's one-time entry message, and retire consumed room types.
export async function check_special_room(newlev) {
    move_update(newlev);

    if (newlev) {
        if (game.u.ushops0)
            await u_left_shop(game.u.ushops_left, true);
        return;
    }

    if (game.u.ushops0)
        await u_left_shop(game.u.ushops_left, false);

    const achieveo = ((game.context ||= {}).achieveo ||= {});
    if (game.level?.flags?.has_town && !achieveo.minetn_reached
        && game.u.uz.dnum === game.mines_dnum
        && in_town(game.u.ux, game.u.uy)) {
        const { ACH_TOWN, record_achievement } = await import('./insight.js');
        record_achievement(ACH_TOWN);
        achieveo.minetn_reached = true;
    }
    if (!game.u.uentered && !game.u.ushops_entered)
        return;

    if (game.u.ushops_entered) {
        await u_entered_shop(game.u.ushops_entered);
        const seen = (game.level._mapseen_rooms ||= []);
        for (const ch of game.u.ushops_entered) {
            const roomno = ch.charCodeAt(0) - ROOMOFFSET;
            if (!seen.includes(roomno))
                seen.push(roomno);
        }
    }

    for (const ch of game.u.uentered) {
        const roomno = ch.charCodeAt(0) - ROOMOFFSET;
        const room = roomno <= MAXNROFROOMS
            ? game.level?.rooms?.[roomno]
            : game.level?.subrooms?.find(r => r.roomnoidx === roomno);
        if (!room || room.rtype >= SHOPBASE)
            continue;
        let rt = room.rtype;
        let msg_given = true;

        switch (rt) {
        case ZOO:
            await pline("Welcome to David's treasure zoo!");
            break;
        case SWAMP:
            await pline(`It ${game.u.ublind ? 'feels' : 'looks'} rather ${
                game.u.ublind ? 'humid' : 'muddy'} down here.`);
            break;
        case COURT:
            await You(`enter an opulent${
                furniture_present(THRONE, room) ? ' throne' : ''} room!`);
            break;
        case LEPREHALL:
            await You('enter a leprechaun hall!');
            break;
        case MORGUE: {
            const { midnight } = await import('./calendar.js');
            if (midnight()) {
                const run = u_locomotion('Run');
                await pline(`${run} away!  ${run} away!`);
            } else {
                await You('have an uncanny feeling...');
            }
            break;
        }
        case BEEHIVE:
            await You('enter a giant beehive!');
            break;
        case COCKNEST:
            await You('enter a disgusting nest!');
            break;
        case ANTHOLE:
            await You('enter an anthole!');
            break;
        case BARRACKS:
            if (monster_in_room(PMNAMES.PM_SOLDIER, roomno)
                || monster_in_room(PMNAMES.PM_SERGEANT, roomno)
                || monster_in_room(PMNAMES.PM_LIEUTENANT, roomno)
                || monster_in_room(PMNAMES.PM_CAPTAIN, roomno)) {
                await You('enter a military barracks!');
            } else {
                await You('enter an abandoned barracks.');
            }
            break;
        case DELPHI: {
            const oracle = monster_in_room(PMNAMES.PM_ORACLE, roomno);
            if (oracle) {
                const speech = oracle.mpeaceful
                    ? `${Hello(null)}, ${game.plname}, welcome to Delphi!`
                    : `You're in Delphi, ${game.plname}.`;
                await pline(`"${speech}"`);
            } else {
                msg_given = false;
            }
            break;
        }
        case TEMPLE: {
            const { intemple } = await import('./priest.js');
            await intemple(ch.charCodeAt(0));
            rt = 0;
            break;
        }
        default:
            msg_given = rt === TEMPLE || rt >= SHOPBASE;
            rt = 0;
            break;
        }

        if (msg_given)
            room_discovered(roomno);

        if (rt !== 0) {
            room.rtype = OROOM;
            const another = [...(game.level.rooms || []),
                             ...(game.level.subrooms || [])]
                .some(candidate => candidate?.rtype === rt);
            if (!another) {
                const flag = rt === COURT ? 'has_court'
                    : rt === SWAMP ? 'has_swamp'
                      : rt === MORGUE ? 'has_morgue'
                        : rt === ZOO ? 'has_zoo'
                          : rt === BARRACKS ? 'has_barracks'
                            : rt === TEMPLE ? 'has_temple'
                              : rt === BEEHIVE ? 'has_beehive' : null;
                if (flag)
                    game.level.flags[flag] = false;
            }

            if (rt === COURT || rt === SWAMP || rt === MORGUE || rt === ZOO) {
                for (const mtmp of game.level.monsters || []) {
                    if (DEADMONSTER(mtmp))
                        continue;
                    if (!isok(mtmp.mx, mtmp.my)
                        || roomno !== game.level.at(mtmp.mx, mtmp.my)?.roomno)
                        continue;
                    if (!Stealth() && !rn2(3)) {
                        await wake_msg(mtmp, false);
                        mtmp.msleeping = 0;
                    }
                }
            }
        }
    }
}

/* js/monmove.js needs in_rooms() but cannot import this file without closing
   a cycle, and adding the import to the entry point perturbs module init order
   (see STATUS). Publishing on the shared game object avoids both. */
game.in_rooms = in_rooms;

// src/hack.c:3564 in_town() — is (x,y) in a town? A room with subrooms is
// assumed to be the town; with no subrooms anywhere the whole level is.
export function in_town(x, y) {
    let has_subrooms = false;

    if (!game.level?.flags?.has_town)
        return false;

    for (const sroom of (game.level.rooms || [])) {
        if (sroom.hx <= 0)
            break;
        if ((sroom.nsubrooms ?? 0) > 0) {
            has_subrooms = true;
            if (inside_room(sroom, x, y))
                return true;
        }
    }

    return !has_subrooms;
}


// src/hack.c:1996 domove_fight_ironbars()
export async function domove_fight_ironbars(x, y) {
    if (game.context.forcefight && game.level.at(x, y).typ === IRONBARS
        && game.u.uwep) {
        let obj = game.u.uwep;
        let breakflags = BRK_BY_HERO | BRK_FROM_INV | BRK_MELEE;

        if (breaktest(obj)) {
            if (obj.quan > 1)
                obj = splitobj(obj, 1);
            else
                await setuwep_with_feedback(null);
            await freeinv(obj);
            breakflags |= BRK_KNOWN2BREAK;
        } else {
            breakflags |= BRK_KNOWN2NOTBREAK;
        }

        await hit_bars({ obj }, game.u.ux, game.u.uy, x, y, breakflags);
        return true;
    }
    return false;
}

// src/hack.c:2021 domove_fight_web()
export async function domove_fight_web(x, y) {
    const trap = t_at(x, y);

    if (game.context.forcefight && trap && trap.ttyp === WEB && trap.tseen) {
        const u = game.u;
        const wtype = uwep_skill_type();
        const wskill_minus_2 = Math.max(P_SKILL(wtype), P_UNSKILLED) - 2;
        const roll = rn2(u.uwep ? 20 : 45 - 5 * wskill_minus_2);

        if (u.uwep && (u_wield_art(ART_STING)
                      || (u.uwep.oartifact && attacks(ATTKS.AD_FIRE, u.uwep)))) {
            await pline(`${bare_artifactname(u.uwep)} ${
                u_wield_art(ART_STING) ? 'cuts' : 'burns'} through the web!`);
        } else if (u.uwep && !is_blade(u.uwep)
                   && (!u.twoweap || !is_blade(u.uswapwep))) {
            const uwepbuf = weapon_descr(u.uwep);
            const scndbuf = u.twoweap ? weapon_descr(u.uswapwep) : '';
            const onewep = !scndbuf || uwepbuf === scndbuf;
            let uwepstr, scndstr = '';
            if (['armor', 'food', 'venom'].includes(uwepbuf.toLowerCase())) {
                uwepstr = uwepbuf;
            } else if (u.uwep.quan === 1 && !(u.twoweap && onewep)) {
                uwepstr = an(uwepbuf);
            } else {
                uwepstr = makeplural(uwepbuf);
            }
            if (!onewep)
                scndstr = u.uswapwep.quan === 1 ? an(scndbuf) : makeplural(scndbuf);
            await You_cant(`cut a web with ${uwepstr}${
                !onewep ? ' or ' + scndstr : ''}!`);
            return true;
        } else if (roll > acurrstr() - 2
                   + (u.uwep ? u.uwep.spe + wskill_minus_2 : 0)) {
            await You(`${u.uwep ? 'hack' : 'thrash'} ineffectually at some of the strands.`);
            return true;
        } else {
            await You(`${u.uwep ? 'cut' : 'punch'} through the web.`);
            await use_skill(wtype, 1);
        }

        deltrap(trap);
        newsym(x, y);
        return true;
    }
    return false;
}

// src/hack.c:2229 domove_fight_empty()
export async function domove_fight_empty(x, y) {
    const unknown_obstacle = 'an unknown obstacle';
    const off_edge = !isok(x, y);
    let glyph = !off_edge ? glyph_at(x, y) : { kind: 'unexplored' };
    if (off_edge) {
        x = 0; y = 1;
    }
    if (game.context.forcefight
        || (glyph.kind === 'invis' && !m_at(x, y) && !game.context.nopick)) {
        let boulder = null;
        const explo = Upolyd(game.u) && attacktype(game.youmonst.data, ATTKS.AT_EXPL);
        const solid = off_edge || !accessible(x, y)
            || IS_FURNITURE(game.level.at(x, y).typ);
        let buf;
        if (off_edge) {
            buf = unknown_obstacle;
        } else {
            const loc = game.level.at(x, y);
            if (!Underwater()) {
                boulder = sobj_at(ONAMES.BOULDER, x, y);
                if ((glyph.kind === 'obj' && glyph.statue)
                    || (Hallucination() && glyph.kind === 'mon'))
                    boulder = sobj_at(ONAMES.STATUE, x, y);
                if (game.context.forcefight && game.u.uwep
                    && dig_typ(game.u.uwep, x, y)
                    && glyph.kind !== 'invis' && glyph.kind !== 'mon') {
                    await use_pick_axe2(game.u.uwep);
                    return true;
                }
            }
            /* Clear remembered objects even while blind. */
            unmap_object(x, y);
            if (boulder)
                map_object(boulder, true);
            newsym(x, y);
            glyph = glyph_at(x, y);
            if (boulder) {
                buf = ansimpleoname(boulder);
            } else if (Underwater() && !is_pool(x, y)) {
                buf = Is_waterlevel(game.u.uz) && loc.typ === AIR
                    ? 'an air bubble' : 'nothing';
            } else if (solid) {
                if (loc.seenv || IS_STWALL(loc.typ) || IS_SDOOR(loc.typ)
                    || loc.typ === SCORR) {
                    glyph = back_to_glyph(loc, x, y);
                    buf = the(defsyms[glyph.cmap].explain);
                } else {
                    buf = unknown_obstacle;
                }
            } else {
                buf = 'thin air';
            }
        }
        await You(`${!(boulder || solid) ? '' : !explo ? 'harmlessly ' : 'futilely '}${
            explo ? 'explode at' : 'attack'} ${buf}.`);
        nomul(0);
        if (explo) {
            const attk = attacktype_fordmg(game.youmonst.data, ATTKS.AT_EXPL, ATTKS.AD_ANY);
            await wake_nearto(game.u.ux, game.u.uy, 7 * 7);
            if (attk)
                await explum(null, attk);
            game.u.mh = -1;
            await rehumanize();
        }
        return true;
    }
    return false;
}

// src/hack.c:2515 avoid_trap_andor_region()
export async function avoid_trap_andor_region(x, y) {
    const bits = paranoia_bits();
    let newreg, oldreg, trap;
    if ((bits & PARANOID_TRAP) && !Blind() && !Stunned() && !Confusion() && !Hallucination()
        && (!game.context.nopick || game.context.run)
        && (newreg = visible_region_at(x, y))
        && (!(oldreg = visible_region_at(game.u.ux, game.u.uy))
            || (reg_damg(newreg) > 0 && reg_damg(oldreg) === 0))
        && await test_move(game.u.ux, game.u.uy, game.u.dx, game.u.dy, TEST_MOVE)) {
        const qbuf = `${u_locomotion('step')} into that ${reg_damg(newreg) > 0
            ? 'poison gas' : 'vapor'} cloud?`;
        if (!(await paranoid_query(bits & PARANOID_CONFIRM, upstart(qbuf)))) {
            nomul(0);
            game.context.move = 0;
            return true;
        }
    }
    if ((bits & PARANOID_TRAP) && !Stunned() && !Confusion()
        && (!game.context.nopick || game.context.run)
        && (trap = t_at(x, y)) && trap.tseen
        && await test_move(game.u.ux, game.u.uy, game.u.dx, game.u.dy, TEST_MOVE)
        && ((await immune_to_trap(game.youmonst, trap.ttyp)) !== TRAP_CLEARLY_IMMUNE
            || Hallucination())) {
        const traptype = Hallucination() ? rnd(TRAPNUM - 1) : trap.ttyp;
        const into = into_vs_onto(traptype);
        const qbuf = `Really ${u_locomotion('step')} ${into ? 'into' : 'onto'} that ${
            defsyms[cmap_names.S_arrow_trap + traptype - 1].explain}?`;
        if (!(await paranoid_query(bits & PARANOID_CONFIRM, qbuf))) {
            nomul(0);
            game.context.move = 0;
            return true;
        }
    }
    return false;
}

// src/hack.c domove_attackmon_at() — the gate between walking into a square
// and attacking what is standing on it.
//
// The guard is four ways to be allowed to attack: forcefight, the monster is
// not hidden, you sense it, or it is a hider/eel that is NOT safe to bump
// into. A hider you cannot see still routes to do_attack, which prints the
// "Wait!" message -- that is why the hides_under clause exists at all.
//
// The displacer-beast check reads as a long list of draws but is not: the
// FIRST term is an identity test against PM_DISPLACER_BEAST, so for every
// other monster the rn2(2) is never reached. Reordering these terms to put
// the cheap boolean tests first -- which looks like an optimisation -- would
// change how often that rn2(2) fires and desynchronise the stream.
//
// do_attack is only called when the displacement did NOT happen.
export async function domove_attackmon_at(mtmp, x, y, displaceu) {
    if (game.context?.forcefight || !mtmp.mundetected || sensemon(mtmp)
        || ((hides_under(game.mons[mtmp.mnum])
             || game.mons[mtmp.mnum].mlet === MONSYMS.S_EEL)
            && !is_safemon(mtmp))) {
        /* target monster might decide to switch places with you... */
        displaceu.value =
            !!(mtmp.mnum === PMNAMES.PM_DISPLACER_BEAST && !rn2(2)
               && mtmp.mux === game.u.ux0 && mtmp.muy === game.u.uy0
               && !helpless(mtmp)
               && !mtmp.meating && !mtmp.mtrapped
               && !game.u.utrap && !game.u.ustuck && !game.u.usteed
               && !(game.u.dx && game.u.dy
                    && (NODIAG(game.u.umonnum)
                        || (bad_rock(mtmp.data, x, game.u.uy0)
                            && bad_rock(mtmp.data, game.u.ux0, y))
                        || (bad_rock(game.youmonst.data, game.u.ux0, y)
                            && bad_rock(game.youmonst.data, x, game.u.uy0))))
               && goodpos(game.u.ux0, game.u.uy0, mtmp, GP_ALLOW_U));

        /* if not displacing, try to attack; note that it might evade; also,
           we don't attack tame or peaceful when safemon() */
        if (!displaceu.value) {
            if (await do_attack(mtmp))
                return true;
        }
    }
    return false;
}

const note_unported_hack = (w) => {
    (game.unported ||= new Set()).add('hack:' + w);
    return false;
};

// src/hack.c:1832 u_simple_floortyp() — floor solid/liquid state for the
// hero: walls of water/lava always count; pools only when grounded.
function u_simple_floortyp(x, y) {
    const u_in_air = Levitation() || Flying() || !grounded(game.youmonst.data);
    const typ = game.level?.at(x, y)?.typ;
    if (typ === WATER)
        return WATER;
    if (typ === LAVAWALL)
        return LAVAWALL;
    if (!u_in_air) {
        if (is_pool(x, y))
            return POOL;
        if (is_lava(x, y))
            return LAVAPOOL;
    }
    return ROOM;
}

// src/hack.c:1885 swim_move_danger() — refuse to walk into known water or
// lava without the m prefix. paranoid_confirmation defaults include swim,
// so ParanoidSwim is on unless the rc turns it off.
export async function swim_move_danger(x, y) {
    const newtyp = u_simple_floortyp(x, y);
    const liquid_wall = (newtyp === WATER || newtyp === LAVAWALL);

    if (Underwater() && (is_pool(x, y) || newtyp === WATER))
        return false;

    const loc = game.level?.at(x, y);
    if ((newtyp !== u_simple_floortyp(game.u.ux, game.u.uy))
        && !Stunned() && !Confusion()
        && loc?.seenv
        && (is_pool(x, y) || is_lava(x, y) || liquid_wall)) {
        if ((is_pool(x, y) && !Known_wwalking())
            || (is_lava(x, y) && !Known_lwalking()
                && !is_lava(game.u.ux, game.u.uy))
            || liquid_wall) {
            if (game.context.nopick) {
                /* moving with m-prefix */
                game.context.tips = (game.context.tips | 0) | (1 << TIP_SWIM);
                return false;
            } else if (paranoid_swim() || liquid_wall) {
                await You(`avoid ${ing_suffix(u_locomotion('step'))} into the ${
                    waterbody_name(x, y)}.`);
                await handle_tip(TIP_SWIM);
                return true;
            }
        }
    }
    return false;
}

// src/hack.c:1925 domove_bump_mon(). Moving without pickup does not attack a
// monster the hero senses or already has marked on the map. It spends the
// move and reports the collision before domove_attackmon_at() can run.
export async function domove_bump_mon(mtmp, x, y) {
    const glyph = glyph_at(x, y);
    if (game.context?.nopick && !game.context?.travel
        && (canspotmon(mtmp) || glyph?.kind === 'invis'
            || glyph?.kind === 'warn')) {
        if (M_AP_TYPE(mtmp) && !Protection_from_shape_changers()
            && !sensemon(mtmp)) {
            await stumble_onto_mimic(mtmp);
        } else if (mtmp.mpeaceful && !Hallucination()) {
            await pline(`Pardon me, ${m_monnam(mtmp)}.`);
        } else {
            await You(`move right into ${mon_nam(mtmp)}.`);
        }
        return true;
    }
    return false;
}

/* flag.h:580 ParanoidSwim — paranoid_confirmation's default list includes
   swim; an rc override would land in game.flags.paranoia_bits */
function paranoid_swim() {
    if (game.flags?.paranoia_bits !== undefined)
        return (game.flags.paranoia_bits & 0x0400) !== 0; /* PARANOID_SWIM */
    return true;
}

// src/hack.c:3230 pooleffects() — entering/leaving water or lava.
// Returns true when the hero changed location surviving the problem (the
// caller skips the rest of spoteffects then).
export async function pooleffects(newspot) {
    const u = game.u;

    // phase2/extensions/API.md:919-939. Floating support is module state.
    if (is_pool(u.ux, u.uy) && extension_water_support_at(u.ux, u.uy)) {
        await set_uinwater(0);
        return false;
    }

    /* check for leaving water */
    if (u.uinwater) {
        let still_inwater = false;
        if (!is_pool(u.ux, u.uy)) {
            if (Is_waterlevel(u.uz)) {
                await You('pop into an air bubble.');
                game.iflags.last_msg = PLNMSG_BACK_ON_GROUND;
            } else if (is_lava(u.ux, u.uy)) {
                await You(`leave the ${hliquid('water')}...`); /* oops! */
            } else {
                await back_on_ground(false);
            }
        } else if (Is_waterlevel(u.uz)) {
            still_inwater = true;
        } else if (Levitation()) {
            await You(`pop out of the ${hliquid('water')} like a cork!`);
        } else if (Flying()) {
            await You(`fly out of the ${hliquid('water')}.`);
        } else if (Wwalking()) {
            await You('slowly rise above the surface.');
        } else {
            still_inwater = true;
        }
        if (!still_inwater) {
            const was_underwater = (Underwater() && !Is_waterlevel(game.u.uz));

            await set_uinwater(0); /* u.uinwater = 0; leave the water */
            if (was_underwater) { /* restore vision */
                await docrt();
                game.vision_full_recalc = 1;
            }
        }
    }

    /* check for entering water or lava */
    if (!u.ustuck && !Levitation() && !Flying()
        && is_pool_or_lava(u.ux, u.uy)) {
        if (u.usteed && !grounded(u.usteed.data)) {
            /* floating or clinging steed keeps hero safe (is_flyer() test
               is redundant; it can't be true since Flying yielded false) */
            return false;
        } else if (u.usteed) {
            /* steed enters pool */
            await dismount_steed(Underwater() ? DISMOUNT_FELL : DISMOUNT_GENERIC);
            /* dismount_steed() -> float_down() -> pickup()
               (float_down doesn't do autopickup on Air or Water) */
            if (Is_airlevel(u.uz) || Is_waterlevel(u.uz))
                return false;
            /* even if we actually end up at same location, float_down()
               has already done trap and pickup actions of spoteffects() */
            if (newspot)
                await check_special_room(false); /* spoteffects */
            return true;
        }
        /* not mounted */
        if (Upolyd(u) && ceiling_hider(game.mons[u.umonnum]) && u.uundetected)
            return false;
        if (is_lava(u.ux, u.uy)) {
            const { lava_effects } = await import('./trap.js');
            if (await lava_effects())
                return true;
        } else if ((!Wwalking()
                    || game.level?.at(u.ux, u.uy)?.typ === WATER)
                   && (newspot || !u.uinwater
                       || !(Swimming() || Amphibious() || Breathless()))) {
            const { drown } = await import('./trap.js');
            if (await drown())
                return true;
        }
    }
    return false;
}

// src/hack.c:3312 spoteffects() — what happens on the square just moved onto.
export async function spoteffects(pick) {
    // C static locals, kept per game and excluded from saved game state.
    let state = game._spoteffects;
    if (!state) {
        state = {
            inspoteffects: 0, spotloc: { x: 0, y: 0 }, spotterrain: STONE,
            spottrap: null, spottraptyp: NO_TRAP,
        };
        Object.defineProperty(game, '_spoteffects', { value: state, configurable: true });
    }
    let trap = t_at(game.u.ux, game.u.uy);
    const trapflag = game.iflags.failing_untrap ? FAILEDUNTRAP : 0;

    /* prevent recursion from affecting the hero all over again */
    if (state.inspoteffects && u_at(state.spotloc.x, state.spotloc.y)
        /* except when reason is transformed terrain (ice -> water) */
        && state.spotterrain === game.level.at(game.u.ux, game.u.uy).typ
        /* or transformed trap (land mine -> pit) */
        && (!state.spottrap || !trap || trap.ttyp === state.spottraptyp))
        return;
    /* defer spoteffects until after "you are back on solid <surface>" */
    if (game.iflags.in_lava_effects)
        return;

    ++state.inspoteffects;
    state.spotterrain = game.level.at(game.u.ux, game.u.uy).typ;
    state.spotloc.x = game.u.ux, state.spotloc.y = game.u.uy;

    spotdone: {
        /* moving onto different terrain might cause Lev or Fly to toggle */
        if (state.spotterrain !== game.level.at(game.u.ux0, game.u.uy0).typ
            || game.iflags.terrain_typ === MAX_TYPE)
            await switch_terrain();

        if (await pooleffects(true))
            break spotdone;

        await check_special_room(false);
        if (game.level.at(game.u.ux, game.u.uy).typ === SINK && Levitation())
            await dosinkfall();
        if (!game.in_steed_dismounting) { /* if dismounting, check again later */
            /* If levitation is due to time out at the end of this turn,
               adjust it to avoid the perception of triggering a trap twice. */
            if (trap && ((game.u.intrinsic?.HLevitation || 0) & TIMEOUT) === 1
                && !(game.u.uprops?.LEVITATION
                     || ((game.u.intrinsic?.HLevitation || 0) & ~(I_SPECIAL | TIMEOUT)))) {
                if (rn2(2)) { /* defer timeout */
                    incr_itimeout('HLevitation', 1);
                } else { /* timeout early */
                    if (await float_down(I_SPECIAL | TIMEOUT, 0)) {
                        /* trap activation and usually autopickup already happened */
                        trap = null;
                        pick = false;
                    }
                }
            }
            /* If not a pit, pickup before triggering trap.
               If pit, trigger trap before pickup. */
            const pit = !!(trap && is_pit(trap.ttyp));
            if (pick && !pit)
                await pickup(1);
            if (trap) {
                /* Fire on ice can recurse; a changed trap type must still trigger. */
                if (!state.spottrap || state.spottraptyp !== trap.ttyp) {
                    state.spottrap = trap;
                    state.spottraptyp = trap.ttyp;
                    await dotrap(trap, trapflag);
                    state.spottrap = null;
                    state.spottraptyp = NO_TRAP;
                }
            }
            if (pick && pit)
                await pickup(1);
        }

        /* Warning alerts you to ice danger */
        if (Warning() && is_ice(game.u.ux, game.u.uy)) {
            const icewarnings = [
                'The ice seems very soft and slushy.',
                'You feel the ice shift beneath you!',
                'The ice, is gonna BREAK!', /* The Dead Zone */
            ];
            const time_left = spot_time_left(game.u.ux, game.u.uy, MELT_ICE_AWAY);

            if (time_left && time_left < 15)
                await pline(icewarnings[(time_left < 5) ? 2
                                        : (time_left < 10) ? 1
                                          : 0]);
        }

        const mtmp = m_at(game.u.ux, game.u.uy);
        if (mtmp && !game.u.uswallow) {
            mtmp.mundetected = mtmp.msleeping = 0;
            switch (mtmp.data.mlet) {
            case MONSYMS.S_PIERCER:
                await pline(`${Amonnam(mtmp)} suddenly drops from the ${
                    ceiling(game.u.ux, game.u.uy)}!`);
                if (mtmp.mtame) { /* jumps to greet you, not attack */
                    ;
                } else if (hard_helmet(game.u.uarmh)) {
                    await pline(`Its blow glances off your ${helm_simple_name(game.u.uarmh)}.`);
                } else if (game.u.uac + 3 <= rnd(20)) {
                    await You(`are almost hit by ${
                        x_monnam(mtmp, ARTICLE_A, 'falling', 0, true)}!`);
                } else {
                    await You(`are hit by ${
                        x_monnam(mtmp, ARTICLE_A, 'falling', 0, true)}!`);
                    let dmg = d(4, 6);
                    if (Half_physical_damage())
                        dmg = Math.trunc((dmg + 1) / 2);
                    await mdamageu(mtmp, dmg);
                }
                break;
            default: /* monster surprises you. */
                if (mtmp.mtame)
                    await pline(`${Amonnam(mtmp)} jumps near you from the ${
                        ceiling(game.u.ux, game.u.uy)}.`);
                else if (mtmp.mpeaceful) {
                    await You(`surprise ${
                        Blind() && !sensemon(mtmp) ? something : a_monnam(mtmp)}!`);
                    mtmp.mpeaceful = 0;
                } else
                    await pline(`${Amonnam(mtmp)} attacks you by surprise!`);
                break;
            }
            await mnexto(mtmp, RLOC_NOMSG); /* have to move the monster */
        }
    }
    if (!--state.inspoteffects) {
        state.spotterrain = STONE;
        state.spotloc.x = state.spotloc.y = 0;
    }
}

// src/hack.c:4130 end_running() — stop a run/rush/travel.
//
// The time_botl line is the one with a visible consequence: moveloop()
// suppresses the time field while context.run is non-zero, so the turn counter
// has to be forced to repaint at the moment running stops, or it shows a stale
// value for one frame.
export function end_running(and_travel) {
    const ctx = (game.context ||= {});

    if (ctx.run) {
        ctx.run = 0;
        if (game.flags?.time)
            (game.disp ||= {}).time_botl = true;
        /* classify_terrain() suppresses setting disp.botl when
           running; after that, it can no longer compare current terrain
           against iflaga.terrain_typ to detect a change, so recompute */
        if (game.flags?.terrainstatus) {
            game.iflags.terrain_typ = MAX_TYPE; /* "none of the above" value */
            classify_terrain();
        }
    }

    /* 'context.mv' isn't travel but callers who want to end travel
       all clear it too */
    if (and_travel)
        ctx.travel = ctx.travel1 = ctx.mv = 0;
    if (game.travelmap) {
        /* selection_free(gt.travelmap, TRUE) */
        game.travelmap = null;
    }
    /* cancel multi */
    if (game.multi > 0)
        game.multi = 0;
}

// src/hack.c:4161 nomul() — set the multi-turn counter.
//
// The early return carries C's own comment ("This is a bug fix by ab@unido"):
// a caller asking for a SHORTER helplessness than the one already in effect is
// ignored, so the longest wins rather than the latest.
export function nomul(nval) {
    if (globalThis.__dog_trace && game.context?.travel)
        console.error('NOMUL during travel:', (new Error().stack || '')
            .split('\n')[2]?.trim());
    if (game.multi < nval)
        return;              /* This is a bug fix by ab@unido */
    (game.disp ||= {}).botl ||= (game.multi >= 0);
    if (game.u) {
        game.u.uinvulnerable = false; /* Kludge to avoid ctrl-C bug -dlc */
        game.u.usleep = 0;
    }
    game.multi = nval;
    if (nval === 0)
        game.multi_reason = null, game.multireasonbuf = '';
    end_running(true);
    cmdq_clear(CQ_CANNED);
}

// src/hack.c:4177 unmul() — a non-movement multi-turn action has finished.
//
// THE CLEAR-BEFORE-CALL on afternmv IS LOAD-BEARING and C comments it: a
// callback that sets afternmv again must not be clobbered after it returns.
export async function unmul(msg_override) {
    (game.disp ||= {}).botl = true;
    game.multi = 0; /* caller will usually have done this already */
    if (msg_override !== undefined && msg_override !== null)
        game.nomovemsg = msg_override;
    /* C tests the POINTER here (`!gn.nomovemsg`), so only an unset message
       gets the default; an explicitly EMPTY string survives. */
    else if (game.nomovemsg == null)
        game.nomovemsg = "You can move again.";
    /* and dereferences it here (`if (*gn.nomovemsg)`), so "" prints nothing.
       Collapsing the two states made every nomovemsg="" caller -- jump is
       one -- announce "You can move again." where C stays silent. */
    if (game.nomovemsg) {
        await pline(game.nomovemsg);
        if (Upolyd(game.u) && /^You survived that /i.test(game.nomovemsg))
            await You(`are ${an(pmname(game.mons[game.u.umonnum], game.u.mfemale ? 1 : 0))}.`);
    }
    game.nomovemsg = null;
    if (game.u)
        game.u.usleep = 0;
    game.multi_reason = null;
    game.multireasonbuf = '';

    if (game.afternmv) {
        const f = game.afternmv;
        /* clear afternmv BEFORE calling it */
        game.afternmv = null;
        await f();
    }
}

// src/hack.c:59 Known_wwalking, :63 Known_lwalking — file-local macros, not
// youprop.h ones, which is why they live here rather than in js/youprop.js.
//
// "Known" is the operative word: these ask whether the HERO KNOWS they can
// walk on the liquid, not whether they actually can. Unidentified water
// walking boots still work, but the run stops at the water's edge anyway,
// because the player has no reason to believe it is safe. C's own comment
// notes this should use cause_known() if anything but boots ever grants it.
const Known_wwalking = () =>
    !!(game.u.uarmf && game.u.uarmf.otyp === ONAMES.WATER_WALKING_BOOTS
       && game.objects[ONAMES.WATER_WALKING_BOOTS]?.oc_name_known
       && !game.u?.usteed);

const Known_lwalking = () =>
    !!(Known_wwalking() && Fire_resistance()
       && game.u.uarmf.oerodeproof && game.u.uarmf.rknown);

/* include/context.h:15 — the one-shot gameplay tips, a bitfield in
   svc.context.tips */
export const TIP_ENHANCE = 0, TIP_SWIM = 1, TIP_UNTRAP_MON = 2,
             TIP_GETPOS = 3;

// src/hack.c:1852 handle_tip() — maybe show a helpful gameplay tip once per
// game. flags.tips defaults on. Only the getpos tip has a window; the others
// are plines.
export async function handle_tip(tip) {
    if (game.flags?.tips === false)
        return false;

    game.context.tips = game.context.tips || 0;
    if (!(game.context.tips & (1 << tip))) {
        game.context.tips |= (1 << tip);
        switch (tip) {
        case TIP_ENHANCE:
            await pline('(Tip: use the #enhance command to advance them.)');
            break;
        case TIP_SWIM:
            /* visctrl(cmd_from_func(do_reqmenu)) is the m prefix */
            await pline("(Tip: use 'm' prefix to step in if you really want to.)");
            break;
        case TIP_UNTRAP_MON:
            await pline('(Tip: perhaps #untrap would help?)');
            break;
        case TIP_GETPOS: {
            /* l_nhcore_call(NHCORE_GETPOS_TIP) -> nhcore.lua's
               show_getpos_tip() */
            const { show_getpos_tip } = await import('./nhlua.js');
            await show_getpos_tip();
            break;
        }
        default:
            break;
        }
        return true;
    }
    return false;
}

// src/hack.c:2342 air_turbulence() — on the Plane of Air a hero who is
// neither levitating nor flying loses 3 moves in 4 to the wind.
export async function air_turbulence() {
    if (Is_airlevel(game.u.uz) && rn2(4) && !Levitation() && !Flying()) {
        switch (rn2(3)) {
        case 0:
            await You('tumble in place.');
            exercise(A_DEX, false);
            break;
        case 1:
            await You_cant('control your movements very well.');
            break;
        case 2:
            await pline("It's hard to walk in thin air.");
            exercise(A_DEX, true);
            break;
        }
        return true;
    }
    return false;
}

// src/hack.c:2396 slippery_ice_fumbling() — standing on ice without snow
// boots, cold resistance, flight or a floating/clinging/whirly form gives
// a 1 in 2 (1 in 3 when cold resistant) chance of fumbling on the next
// move; leaving the ice drops the FROMOUTSIDE fumbling again.
export function slippery_ice_fumbling() {
    const u = game.u;
    let on_ice = !Levitation() && is_ice(u.ux, u.uy);
    const iceskater = u.usteed ? u.usteed : game.youmonst;

    if (on_ice) {
        if ((u.uarmf && objdescr_is(u.uarmf, 'snow boots'))
            || resists_cold(iceskater) || Flying()
            || is_floater(iceskater.data) || is_clinger(iceskater.data)
            || is_whirly(iceskater.data)) {
            on_ice = false;
        } else if (!rn2(Cold_resistance() ? 3 : 2)) {
            u.intrinsic.HFumbling |= FROMOUTSIDE;
            u.intrinsic.HFumbling &= ~TIMEOUT;
            u.intrinsic.HFumbling += 1; /* slip on next move */
        }
    }
    if (!on_ice && (u.intrinsic.HFumbling & FROMOUTSIDE))
        u.intrinsic.HFumbling &= ~FROMOUTSIDE;
}

// src/hack.c:2444 avoid_moving_on_trap() — stop a run at a known trap.
//
// The vibrating square is a trap structurally but terrain in spirit, so it is
// excluded; running across it does not stop.
export async function avoid_moving_on_trap(x, y, msg) {
    const trap = t_at(x, y);

    if (trap && trap.tseen
        /* the vibrating square is implemented as a trap but treated as if
           it were a type of terrain */
        && trap.ttyp !== VIBRATING_SQUARE) {
        if (msg && game.flags?.mention_walls) {
            set_msg_xy(x, y);
            await You(`stop in front of ${an(trapname(trap.ttyp, false))}.`);
        }
        return true;
    }
    return false;
}

// src/hack.c:2463 avoid_moving_on_liquid() — stop a run at water or lava.
//
// The first condition is a tangle worth reading carefully: it returns FALSE
// (safe, keep going) when you are NOT crossing a terrain boundary, OR you are
// shift-running and the transition is not lava, OR you are travelling -- AND
// you know you will not fall in -- AND it is not a waterwall or lavawall.
// Everything else falls through to the stop test.
export async function avoid_moving_on_liquid(x, y, msg) {
    const in_air = (Levitation() || Flying());
    const here = game.level?.at?.(game.u.ux, game.u.uy);
    const there = game.level?.at?.(x, y);
    if (!there || !here)
        return false;

    /* don't stop if you're not on a transition between terrain types... */
    if ((there.typ === here.typ
         /* or you are using shift-dir running and the transition isn't
            dangerous... */
         || ((game.context?.run | 0) < 2 && (!is_lava(x, y) || in_air))
         || game.context?.travel)
        /* and you know you won't fall in */
        && (in_air || Known_lwalking()
            || (is_pool(x, y) && Known_wwalking()))
        && !(IS_WATERWALL(there.typ) || there.typ === LAVAWALL)) {
        return false; /* liquid is safe to traverse */
    } else if (is_pool_or_lava(x, y) && there.seenv) {
        if (msg && game.flags?.mention_walls) {
            set_msg_xy(x, y);
            await You(`stop at the edge of the ${
                      hliquid(is_pool(x, y) ? 'water' : 'lava')}.`);
        }
        return true;
    }
    return false;
}

// src/hack.c:2495 avoid_running_into_trap_or_liquid() — a run (run >= 2)
// stops short of a known trap or, while blind, a known liquid; a walk-style
// run (run == 1) only clears multi and lets the move go on
export async function avoid_running_into_trap_or_liquid(x, y) {
    const would_stop = ((game.context.run | 0) >= 2);

    if (!game.context.run)
        return false;
    if (await avoid_moving_on_trap(x, y, would_stop)
        || (Blind() && await avoid_moving_on_liquid(x, y, would_stop))) {
        nomul(0);
        if (would_stop)
            game.context.move = 0;
        return would_stop;
    }
    return false;
}

// include/hack.h:1414 NODIAG() — only grid bugs cannot move diagonally.
export const NODIAG = (monnum) => monnum === PMNAMES.PM_GRID_BUG;

// src/hack.c:3898 lookaround() — decide whether a run/rush should stop here,
// and if it is following a corridor, which way to turn next.
//
// This is what makes a rush cover several squares in one command. Without it
// the port zeroed context.run and took a single step, so every G/shift move
// diverged from C by however many squares C would have continued.
//
// C uses two gotos. `stop` is the ordinary "end the run" exit, translated as
// nomul(0) + return. `bcorr` is a FORWARD jump landing inside the corridor
// arm of the if-else chain, reached from the trap arm and the closed-door
// arm; it is translated as an explicit flag rather than by restructuring,
// because the fall-through order is load bearing and rewriting it as nested
// conditions is exactly the kind of "cleaner" shape that diverges later.
//
// The turn logic at the bottom is the part with no obvious intuition: i0
// tracks the closest corridor square seen, m0 whether a monster was on it,
// noturn whether two corridor squares were non-adjacent (a fork). A turn is
// only taken when exactly one corridor continues, and never more than a half
// turn per step, which is what u.last_str_turn accumulates.
export async function lookaround() {
    let x, y, i, x0 = 0, y0 = 0, m0 = 1, i0 = 9;
    let corrct = 0, noturn = 0;
    const u = game.u;
    const lev = game.level;

    /* Grid bugs stop if trying to move diagonal, even if blind.  Maybe */
    /* they polymorphed while in the middle of a long move. */
    if (NODIAG(u.umonnum) && u.dx && u.dy) {
        await You('cannot move diagonally.');
        nomul(0);
        return;
    }

    if (Blind() || (game.context?.run | 0) === 0)
        return;

    for (x = u.ux - 1; x <= u.ux + 1; x++) {
        for (y = u.uy - 1; y <= u.uy + 1; y++) {
            const infront = (x === u.ux + u.dx && y === u.uy + u.dy);
            const run = game.context?.run | 0;

            /* ignore out of bounds, and our own location */
            if (!isok(x, y) || u_at(x, y))
                continue;
            /* (grid bugs) ignore diagonals */
            if (NODIAG(u.umonnum) && x !== u.ux && y !== u.uy)
                continue;

            const mtmp = m_at(x, y);
            let bcorr = false, stop = false, next = false;

            /* can we see a monster there? */
            if (mtmp
                && M_AP_TYPE(mtmp) !== M_AP_FURNITURE
                && M_AP_TYPE(mtmp) !== M_AP_OBJECT
                && mon_visible(mtmp)) {
                /* running movement and not a hostile monster */
                /* OR it blocks our move direction and we're not traveling */
                if ((run !== 1 && !is_safemon(mtmp))
                    || (infront && !game.context?.travel)) {
                    if (game.flags?.mention_walls)
                        await pline_xy(x, y, upstart(a_monnam(mtmp))
                                       + ' blocks your path.');
                    nomul(0);
                    return;
                }
            }

            const loc = lev?.at?.(x, y);
            if (!loc)
                continue;

            /* stone is never interesting */
            if (loc.typ === STONE)
                continue;
            /* ignore the square we're moving away from */
            if (x === u.ux - u.dx && y === u.uy - u.dy)
                continue;

            /* stop for traps, sometimes */
            if (await avoid_moving_on_trap(x, y, (infront && run > 1))) {
                if (run === 1)
                    bcorr = true;       /* goto bcorr -- if you must */
                else if (infront)
                    stop = true;
            }

            if (!bcorr && !stop) {
                const here = lev?.at?.(u.ux, u.uy);
                /* more uninteresting terrain */
                if (IS_OBSTRUCTED(loc.typ) || loc.typ === ROOM
                    || IS_AIR(loc.typ) || loc.typ === ICE) {
                    continue;
                } else if (closed_door(x, y)
                           || (mtmp && is_door_mappear(mtmp))) {
                    /* a closed door? */
                    /* ignore if diagonal */
                    if (x !== u.ux && y !== u.uy)
                        continue;
                    if (run !== 1 && !game.context?.travel) {
                        if (game.flags?.mention_walls) {
                            set_msg_xy(x, y);
                            await You('stop in front of the door.');
                        }
                        stop = true;
                    } else {
                        /* orthogonal to a closed door, treat as a corridor */
                        bcorr = true;
                    }
                } else if (loc.typ === CORR) {
                    bcorr = true;
                } else if (is_pool_or_lava(x, y)) {
                    if (infront && await avoid_moving_on_liquid(x, y, true))
                        stop = true;
                    else
                        next = true;
                } else { /* e.g. objects or trap or stairs */
                    if (run === 1)
                        bcorr = true;
                    else if (run === 8)
                        next = true;
                    else if (mtmp)
                        next = true;            /* d */
                    else if (((x === u.ux - u.dx) && (y !== u.uy + u.dy))
                             || ((y === u.uy - u.dy) && (x !== u.ux + u.dx)))
                        next = true;
                    /* otherwise falls through to stop */
                }
            }

            if (next)
                continue;

            if (bcorr) {
                /* bcorr: */
                const here = lev?.at?.(u.ux, u.uy);
                if (here && here.typ !== ROOM) {
                    /* running or traveling */
                    if (run === 1 || run === 3 || run === 8) {
                        /* distance from x,y to location we're moving to */
                        i = dist2(x, y, u.ux + u.dx, u.uy + u.dy);
                        /* ignore if not on or directly adjacent to it */
                        if (i > 2)
                            continue;
                        /* if we've seen one corridor, and x,y is not directly
                           orthogonally next to it, mark noturn */
                        if (corrct === 1 && dist2(x, y, x0, y0) !== 1)
                            noturn = 1;
                        /* if previous x,y was diagonal, now x,y is
                           orthogonal (or this is first time we're here) */
                        if (i < i0) {
                            i0 = i;
                            x0 = x;
                            y0 = y;
                            m0 = mtmp ? 1 : 0;
                        }
                    }
                    corrct++;
                }
                continue;
            }

            /* stop: */
            nomul(0);
            return;
        }
    } /* end for loops */

    if (corrct > 1 && (game.context?.run | 0) === 2) {
        if (game.flags?.mention_walls)
            await pline_The('corridor widens here.');
        nomul(0);
        return;
    }

    const run = game.context?.run | 0;
    if ((run === 1 || run === 3 || run === 8)
        && !noturn && !m0 && i0
        && (corrct === 1 || (corrct === 2 && i0 === 1))) {
        /* make sure that we do not turn too far */
        if (i0 === 2) {
            if (u.dx === y0 - u.uy && u.dy === u.ux - x0)
                i = 2; /* straight turn right */
            else
                i = -2; /* straight turn left */
        } else if (u.dx && u.dy) {
            if ((u.dx === u.dy && y0 === u.uy)
                || (u.dx !== u.dy && y0 !== u.uy))
                i = -1; /* half turn left */
            else
                i = 1; /* half turn right */
        } else {
            if ((x0 - u.ux === y0 - u.uy && !u.dy)
                || (x0 - u.ux !== y0 - u.uy && u.dy))
                i = 1; /* half turn right */
            else
                i = -1; /* half turn left */
        }

        i += (u.last_str_turn | 0);
        if (i <= 2 && i >= -2) {
            u.last_str_turn = i;
            u.dx = x0 - u.ux;
            u.dy = y0 - u.uy;
        }
    }
}

// include/flag.h:233 notice_mon_off() — temporarily disable the a11y
// monster notices (nested)
export function notice_mon_off() {
    const a11y = (game.a11y ||= {});
    a11y.mon_notices_blocked = (a11y.mon_notices_blocked | 0) + 1;
}

// include/flag.h:234 notice_mon_on()
export function notice_mon_on() {
    const a11y = (game.a11y ||= {});
    if (--a11y.mon_notices_blocked < 0) {
        impossible('mon_notices_blocked<0');
        a11y.mon_notices_blocked = 0;
    }
}

// src/hack.c:2589 move_out_of_bounds() — trying to move out-of-bounds?
export async function move_out_of_bounds(x, y) {
    if (!isok(x, y)) {
        if (game.context.forcefight)
            return domove_fight_empty(x, y);

        if (game.flags?.mention_walls) {
            let dx = game.u.dx, dy = game.u.dy;

            if (dx && dy) { /* diagonal */
                /* only as far as possible diagonally if in very
                   corner; otherwise just report whichever of the
                   cardinal directions has reached its limit */
                if (isok(x, game.u.uy))
                    dx = 0;
                else if (isok(game.u.ux, y))
                    dy = 0;
            }
            await You(`have already gone as far ${
                directionname(xytodir(dx, dy))} as possible.`);
        }
        nomul(0);
        game.context.move = 0;
        return true;
    }
    return false;
}

// src/hack.c:1693 u_rooted() — a hero in a form that cannot move
export async function u_rooted() {
    if (!game.youmonst.data.mmove) {
        await You(`are rooted ${
            Levitation() || Is_airlevel(game.u.uz) || Is_waterlevel(game.u.uz)
                ? 'in place'
                : 'to the ground'}.`);
        nomul(0);
        return true;
    }
    return false;
}

// src/hack.c:1707 notice_mon() — a11y.mon_notices is the spot_monsters
// option; mspotted records that the hero has already been told. The
// mspotted update happens here, at C's moment; the message text is
// composed now too but queued on game.a11y.notices, because pline() is
// asynchronous here and this is reached from synchronous vision_recalc().
// notice_all_mons_flush() delivers the queue.
export function notice_mon(mtmp) {
    if (game.flags?.spot_monsters && !(game.a11y?.mon_notices_blocked)) {
        const spot = canspotmon(mtmp)
            && !(is_hider(mtmp.data)
                 && (mtmp.mundetected
                     || M_AP_TYPE(mtmp) === M_AP_FURNITURE
                     || M_AP_TYPE(mtmp) === M_AP_OBJECT));

        if (spot && !mtmp.mspotted && !DEADMONSTER(mtmp)) {
            mtmp.mspotted = true;
            ((game.a11y ||= {}).notices ||= []).push({
                x: mtmp.mx, y: mtmp.my,
                /* C calls You now, possibly within a flagged vpline. */
                flags: game.pline_flags | 0,
                text: `${canseemon(mtmp) ? 'see' : 'notice'} ${
                    x_monnam(mtmp,
                             mtmp.mtame ? ARTICLE_YOUR
                             : (!has_mgivenname(mtmp)
                                && !type_is_pname(mtmp.data)) ? ARTICLE_A
                             : ARTICLE_NONE,
                             (mtmp.mpeaceful && !mtmp.mtame) ? 'peaceful' : null,
                             has_mgivenname(mtmp) ? SUPPRESS_SADDLE : 0,
                             false)}.`,
            });
        } else if (!spot) {
            mtmp.mspotted = false;
        }
    }
}

// src/hack.c:1735 notice_mons_cmp()
function notice_mons_cmp(m1, m2) {
    return distu(m1.mx, m1.my) - distu(m2.mx, m2.my);
}

// src/hack.c:1744 notice_all_mons() — C walks fmon (newest first, as
// game.level.monsters is) and qsorts by distance; ties keep list order here
export function notice_all_mons(reset) {
    if (game.flags?.spot_monsters && !(game.a11y?.mon_notices_blocked)) {
        const arr = [];
        let cnt = 0;

        for (const mtmp of game.level?.monsters || []) {
            if (DEADMONSTER(mtmp))
                continue;
            if (canspotmon(mtmp))
                cnt++;
            else if (reset)
                mtmp.mspotted = false;
        }
        if (!cnt)
            return;

        for (const mtmp of game.level.monsters) {
            if (DEADMONSTER(mtmp))
                continue;
            if (!canspotmon(mtmp))
                mtmp.mspotted = false;
            else if (arr.length < cnt)
                arr.push(mtmp);
        }

        if (arr.length) {
            arr.sort(notice_mons_cmp);
            for (const mtmp of arr)
                notice_mon(mtmp);
        }
    }
}

/* deliver the notices queued by notice_mon(); C printed them on the spot */
export async function notice_all_mons_flush() {
    const a11y = game.a11y;
    if (!a11y?.notices?.length)
        return;
    const list = a11y.notices;
    a11y.notices = [];
    const saved_flags = game.pline_flags;
    try {
        for (const n of list) {
            game.pline_flags = n.flags;
            set_msg_xy(n.x, n.y);
            await You(n.text);
        }
    } finally {
        game.pline_flags = saved_flags;
    }
}

// src/hack.c:1787 impact_disturbs_zombies() — a heavy object hitting the floor
// wakes zombies buried nearby.
//
// Note the threshold flips with `violent`: 10 for a violent impact, 100 for an
// ordinary drop, so an ordinary drop has to be ten times heavier to matter.
export function impact_disturbs_zombies(obj, violent) {
    /* if object won't make a noticeable impact, let buried zombies rest */
    if (obj.owt < (violent ? 10 : 100) || is_flimsy(obj))
        return;

    disturb_buried_zombies(obj.ox, obj.oy);
}

// src/hack.c:1798 disturb_buried_zombies().
export function disturb_buried_zombies(x, y) {
    for (const obj of (game.level?.buriedobjs || [])) {
        if (obj.otyp === ONAMES.CORPSE && obj.timed
            && obj.ox >= x - 1 && obj.ox <= x + 1
            && obj.oy >= y - 1 && obj.oy <= y + 1
            && peek_timer(ZOMBIFY_MON, obj) > 0) {
            const remaining = stop_timer(ZOMBIFY_MON, obj);
            start_timer(Math.max(1, Math.trunc(remaining * 2 / 3)),
                        TIMER_OBJECT, ZOMBIFY_MON, obj);
        }
    }
}

// src/hack.c:4106 monster_nearby() — a spottable hostile adjacent to the hero.
export function monster_nearby() {
    const u = game.u;
    for (let x = u.ux - 1; x <= u.ux + 1; x++) {
        for (let y = u.uy - 1; y <= u.uy + 1; y++) {
            if (!isok(x, y) || (x === u.ux && y === u.uy))
                continue;
            const mtmp = m_at(x, y);
            if (mtmp
                && M_AP_TYPE(mtmp) !== M_AP_FURNITURE
                && M_AP_TYPE(mtmp) !== M_AP_OBJECT
                && (Hallucination()
                    || (!mtmp.mpeaceful && !noattacks(game.mons[mtmp.mnum])))
                && (!is_hider(game.mons[mtmp.mnum]) || !mtmp.mundetected)
                && !helpless(mtmp)
                && !onscary(u.ux, u.uy, mtmp) && canspotmon(mtmp))
                return true;
        }
    }
    return false;
}

// src/hack.c:1817 u_locomotion(), effective flight and form-specific movement.
export function u_locomotion(def) {
    const capitalize = def[0] === def[0].toUpperCase();
    return Levitation() ? (capitalize ? 'Float' : 'float')
        : Flying() ? (capitalize ? 'Fly' : 'fly')
        : locomotion(game.youmonst.data, def);
}

// src/hack.c:4399 check_capacity() — refuse an action when overloaded.
export async function check_capacity(str) {
    if (near_capacity() >= EXT_ENCUMBER) {
        if (str)
            await pline(str);
        else
            await You("can't do that while carrying so much stuff.");
        return 1;
    }
    return 0;
}

// src/hack.c:3040 overexert_hp() — HP loss or passing out from overexerting
// yourself
export async function overexert_hp() {
    const u = game.u;
    const hp = !Upolyd(u) ? 'uhp' : 'mh';

    if (u[hp] > 1) {
        u[hp] -= 1;
        (game.disp ||= {}).botl = true;
    } else {
        await You('pass out from exertion!');
        await exercise(A_CON, false);
        await fall_asleep(-10, false);
    }
}

// src/hack.c:3051 overexertion() — combat increases metabolism
export async function overexertion() {
    /* this used to be part of domove() when moving to a monster's
       position, but is now called by do_attack() so that it doesn't
       execute if you decline to attack a peaceful monster */
    await gethungry();
    if ((game.moves % 3) !== 0 && near_capacity() >= HVY_ENCUMBER) {
        await overexert_hp();
    }
    return game.multi < 0; /* might have fainted (forced to sleep) */
}


// src/hack.c:3788 pickup_checks() — everything that can stop a pickup before
// it starts. Returns 0 or 1 to mean "handled, that many moves", -2 to loot an
// engulfer's inventory, and -1 for "go ahead and pick up".
//
// Draws nothing; every arm is a message.
export async function pickup_checks() {
    if (game.u.uswallow) {
        if (!game.u.ustuck.minvent?.length) {
            if (digests(game.u.ustuck.data)) {
                await You(`pick up ${s_suffix(mon_nam(game.u.ustuck))} tongue.`);
                await pline("But it's kind of slimy, so you drop it.");
            } else {
                await You(`don't ${Blind() ? 'feel' : 'see'} anything in here to pick up.`);
            }
            return 1;
        }
        return -2;
    }
    if (is_pool(game.u.ux, game.u.uy)) {
        if (Wwalking() || is_floater(game.youmonst.data) || is_clinger(game.youmonst.data)
            || (Flying() && !Breathless())) {
            await You(`cannot dive into the ${hliquid('water')} to pick things up.`);
            return 0;
        } else if (!Underwater()) {
            await You_cant('even see the bottom, let alone pick up something.');
            return 0;
        }
    }
    if (is_lava(game.u.ux, game.u.uy)) {
        if (Wwalking() || is_floater(game.youmonst.data) || is_clinger(game.youmonst.data)
            || (Flying() && !Breathless())) {
            await You_cant('reach the bottom to pick things up.');
            return 0;
        } else if (!likes_lava(game.youmonst.data)) {
            await You('would burn to a crisp trying to pick things up.');
            return 0;
        }
    }
    if (!OBJ_AT(game.u.ux, game.u.uy)) {
        const lev = game.level?.at(game.u.ux, game.u.uy);
        /* src/hack.c:3830 — one line per furniture kind, else the plain
           "nothing here". These return a PROMISE the async caller awaits. */
        if (!lev)
            return 0;
        if (lev.typ === THRONE)
            await pline(`It must weigh${lev.looted ? ' almost' : ''} a ton!`);
        else if (lev.typ === SINK)
            await pline_The('plumbing connects it to the floor.');
        else if (lev.typ === GRAVE)
            await You("don't need a gravestone.  Yet.");
        else if (lev.typ === FOUNTAIN)
            await You(`could drink the ${hliquid('water')}...`);
        else if (IS_DOOR(lev.typ) && (lev.doormask & D_ISOPEN))
            await pline("It won't come off the hinges.");
        else if (lev.typ === ALTAR)
            await pline('Moving the altar would be a very bad idea.');
        else if (lev.typ === STAIRS)
            await pline_The('stairs are solidly affixed.');
        else
            await There('is nothing here to pick up.');
        return 0;
    }
    const traphere = t_at(game.u.ux, game.u.uy);
    if (!can_reach_floor(!!(traphere && is_pit(traphere.ttyp)))) {
        if (traphere && uteetering_at_seen_pit(traphere)) {
            await You('cannot reach the bottom of the pit.');
        } else if (game.u.usteed && P_SKILL(P_RIDING) < P_BASIC) {
            await rider_cant_reach();
        } else if (Blind()) {
            await You('cannot reach anything here.');
        } else {
            let surf = surface(game.u.ux, game.u.uy);
            if (traphere?.ttyp === HOLE)
                surf = 'edge of the hole';
            else if (traphere?.ttyp === TRAPDOOR)
                surf = 'trap door';
            await You(`cannot reach the ${surf}.`);
        }
        return 0;
    }
    return -1; /* can do normal pickup */
}

// src/hack.c:3876 dopickup() — the ',' command.
export async function dopickup() {
    const count = game.command_count | 0;
    game.multi = 0; /* always reset */

    const ret = await pickup_checks();
    if (ret >= 0)
        return ret ? ECMD_TIME : ECMD_OK;
    if (ret === -2) {
        return await loot_mon(game.u.ustuck, { v: -count }, null) ? ECMD_TIME : ECMD_OK;
    }
    /* else ret == -1 */
    return (await pickup(-count)) ? ECMD_TIME : ECMD_OK;
}

// src/hack.c:4496 inv_cnt() — number of carried items, gold optional.
export function inv_cnt(incl_gold) {
    let ct = 0;
    for (const otmp of game.invent || [])
        if (incl_gold || otmp.invlet !== GOLD_SYM)
            ct++;
    return ct;
}

// src/hack.c:4551 rounddiv() — divide and round to nearest, sign-aware.
export function rounddiv(x, y) {
    let divsgn = 1;

    /* C panics on y == 0 */
    if (y < 0) {
        divsgn = -divsgn;
        y = -y;
    }
    if (x < 0) {
        divsgn = -divsgn;
        x = -x;
    }
    let r = Math.trunc(x / y);
    const m = x % y;
    if (2 * m >= y)
        r++;

    return divsgn * r;
}


// src/hack.c:1550 trapmove()
export async function trapmove(x, y, desttrap) {
    let anchored = false;
    let predicament, culprit;
    const steedname = !game.u.usteed ? null : y_monnam(game.u.usteed);

    if (!game.u.utrap)
        return true; /* sanity check */

    /* Caller should call reset_utrap() when we set u.utrap to 0. */
    switch (game.u.utraptype) {
    case TT_BEARTRAP:
        if (game.flags?.verbose !== false) {
            predicament = 'caught in a bear trap';
            if (game.u.usteed)
                await Norep(`${upstart(steedname)} is ${predicament}.`);
            else
                await Norep(`You are ${predicament}.`);
        }
        /* [why does diagonal movement give quickest escape?] */
        if ((game.u.dx && game.u.dy) || !rn2(5))
            game.u.utrap--;
        if (!game.u.utrap) {
            /* wriggle_free, with anchored false in the bear-trap arm */
            if (game.u.usteed)
                await pline(`${upstart(steedname)} finally lurches free.`);
            else
                await You('finally wriggle free.');
        }
        break;
    case TT_PIT: {
        const { is_pit_ttyp, climb_pit } = await import('./trap.js');
        if (desttrap && desttrap.tseen && is_pit_ttyp(desttrap.ttyp))
            return true; /* move into adjacent pit */
        /* try to escape; position stays same regardless of success */
        await climb_pit();
        break;
    }
    case TT_WEB:
        if (u_wield_art(ART_STING)) {
            /* escape trap but don't move and don't destroy it */
            game.u.utrap = 0; /* caller will call reset_utrap() */
            await pline('Sting cuts through the web!');
            break;
        }
        if (--game.u.utrap) {
            if (game.flags?.verbose !== false) {
                predicament = 'stuck to the web';
                if (game.u.usteed)
                    await Norep(`${upstart(steedname)} is ${predicament}.`);
                else
                    await Norep(`You are ${predicament}.`);
            }
        } else {
            if (game.u.usteed)
                await pline(`${upstart(steedname)} breaks out of the web.`);
            else
                await You('disentangle yourself.');
        }
        break;
    case TT_LAVA:
        if (game.flags?.verbose !== false) {
            predicament = 'stuck in the lava';
            if (game.u.usteed)
                await Norep(`${upstart(steedname)} is ${predicament}.`);
            else
                await Norep(`You are ${predicament}.`);
        }
        if (!is_lava(x, y)) {
            game.u.utrap--;
            if ((game.u.utrap & 0xff) === 0) {
                game.u.utrap = 0;
                if (game.u.usteed)
                    await You(`lead ${steedname} to the edge of the ${hliquid('lava')}.`);
                else
                    await You(`pull yourself to the edge of the ${hliquid('lava')}.`);
            }
        }
        game.u.umoved = true;
        break;
    case TT_INFLOOR:
    case TT_BURIEDBALL: {
        anchored = (game.u.utraptype === TT_BURIEDBALL);
        if (anchored) {
            const cc = { x: game.u.ux, y: game.u.uy };
            /* can move normally within radius 1 of buried ball */
            if (buried_ball(cc) && dist2(x, y, cc.x, cc.y) <= 2) {
                /* ugly hack: we need to issue some message here
                   in case "you are chained to the buried ball"
                   was the most recent message given, otherwise
                   our next attempt to move out of tether range
                   after this successful move would have its
                   can't-do-that message suppressed by Norep */
                if (game.flags?.verbose !== false)
                    await Norep("You move within the chain's reach.");
                return true;
            }
        }
        if (--game.u.utrap) {
            if (game.flags?.verbose !== false) {
                if (anchored) {
                    predicament = 'chained to the';
                    culprit = 'buried ball';
                } else {
                    predicament = 'stuck in the';
                    culprit = surface(game.u.ux, game.u.uy);
                }
                if (game.u.usteed) {
                    if (anchored)
                        await Norep(`You and ${steedname} are ${predicament} ${culprit}.`);
                    else
                        await Norep(`${upstart(steedname)} is ${predicament} ${culprit}.`);
                } else
                    await Norep(`You are ${predicament} ${culprit}.`);
            }
        } else {
 /* wriggle_free: */
            if (game.u.usteed)
                await pline(`${upstart(steedname)} finally ${
                    !anchored ? 'lurches' : 'wrenches the ball'} free.`);
            else
                await You(`finally ${!anchored ? 'wriggle' : 'wrench the ball'} free.`);
            if (anchored)
                await buried_ball_to_punishment();
        }
        break;
    }
    case TT_NONE:
        await impossible('trapmove: trapped in nothing?');
        break;
    default:
        await impossible(`trapmove: stuck in unknown trap? (${game.u.utraptype})`);
        break;
    }
    return false;
}

/* ---- boulder pushing: src/hack.c:166-645 ---- */

const The = (s) => upstart(the(s));

// src/hack.c:166 dopush() — the boulder actually moves.
async function dopush(sx, sy, rx, ry, otmp, costly) {
    /* give boulder pushing feedback if this is a different boulder than
       the last one pushed or if it's been at least 2 turns since we last
       pushed this boulder */
    if (otmp.o_id !== game.bldrpush_oid) {
        game.bldrpushtime = (game.moves | 0) + 1;
        game.bldrpush_oid = otmp.o_id;
    }
    const givemesg = (game.moves > game.bldrpushtime + 2
                      || game.moves < game.bldrpushtime);
    const what = givemesg ? the(xname(otmp)) : null;
    if (!game.u.usteed) {
        const easypush = throws_rocks(game.youmonst.data);
        if (givemesg)
            await pline(`With ${easypush ? 'little' : 'great'} effort you move ${what}.`);
        if (!easypush)
            exercise(A_STR, true);
    } else {
        if (givemesg)
            await pline(`${YMonnam(game.u.usteed)} moves ${what}.`);
    }
    game.bldrpushtime = game.moves | 0;

    /* Move the boulder *after* the message. */
    unmap_invisible(rx, ry); /* if glyph_is_invisible(levl[rx][ry].glyph) */
    otmp.next_boulder = 0;
    movobj(otmp, rx, ry); /* does newsym(rx,ry) */
    if (Blind()) {
        await feel_location(rx, ry);
        await feel_location(sx, sy);
    } else {
        newsym(sx, sy);
    }
    /* maybe adjust bill if boulder was pushed across shop boundary;
       normally otmp->unpaid would not apply because otmp isn't in
       hero's inventory, but addtobill() sets it and subfrombill()
       clears it */
    let shkp;
    if (costly && !costly_spot(rx, ry)) {
        /* pushing from inside shop to its boundary (or free spot) */
        await addtobill(otmp, false, false, false);
    } else if (!costly && costly_spot(rx, ry) && otmp.unpaid
               && ((shkp = shop_keeper((in_rooms(rx, ry, SHOPBASE) || '\0').charCodeAt(0)))
                   != null)
               && onshopbill(otmp, shkp, true)) {
        /* this can happen if hero pushes boulder from farther inside
           shop into shop's free spot (which will add it to the bill),
           then teleports or Passes_walls to doorway (without exiting
           the shop), and then pushes the boulder from the free spot
           back into the shop; it's contingent upon the shopkeeper not
           "muttering an incantation" to fracture the boulder while it
           is unpaid at the free spot */
        subfrombill(otmp, shkp);
    } else if (otmp.unpaid
               && (shkp = find_objowner(otmp, sx, sy)) != null
               && !in_rooms(rx, ry, SHOPBASE).includes(
                      String.fromCharCode(ESHK(shkp).shoproom))) {
        /* once the boulder is fully out of the shop, so that it's
         * impossible to change your mind and push it back in without
         * leaving and triggering Kops, switch it to stolen_value */
        await stolen_value(otmp, sx, sy, true, false);
    }
}

// src/hack.c:247 cannot_push_msg()
async function cannot_push_msg(otmp, sx, sy) {
    const what = the(xname(otmp));
    if (game.u.usteed)
        await pline(`${YMonnam(game.u.usteed)} tries to move ${what}, but cannot.`);
    else
        await You(`try to move ${what}, but in vain.`);
    if (Blind())
        await feel_location(sx, sy);
}

// src/hack.c:262 cannot_push()
async function cannot_push(otmp, sx, sy) {
    if (throws_rocks(game.youmonst.data)) {
        const canpickup = (!Sokoban()
                         /* similar exception as in can_lift():
                            when poly'd into a giant, you can
                            pick up a boulder if you have a free
                            slot or into the overflow ('#') slot
                            unless already carrying at least one */
                        && (inv_cnt(false) < invlet_basic
                               || !carrying(ONAMES.BOULDER))),
              willpickup = (canpickup
                          && (game.flags.autopickup && !game.context.nopick)
                          && autopick_testobj(otmp, true));

        if (game.u.usteed && P_SKILL(P_RIDING) < P_BASIC) {
            await You(`aren't skilled enough to ${
                willpickup ? 'pick up' : 'push aside'} ${
                the(xname(otmp))} from ${y_monnam(game.u.usteed)}.`);
        } else {
            /*
             * will pick up:  you easily pick it up
             * can but won't: you maneuver over it and could pick it up
             * can't pick up: you maneuver over it (possibly followed
             *     by feedback from failed auto-pickup attempt)
             */
            await pline(`However, you ${
                willpickup ? 'easily pick it up' : 'maneuver over it'}${
                (canpickup && !willpickup) ? ' and could pick it up' : ''}.`);
            /* similar to dropping everything and squeezing onto
               a Sokoban boulder's spot, moving to same breaks the
               Sokoban rules because on next step you could go
               past it without pushing it to plug a pit or hole */
            sokoban_guilt();
        }
        return 0;
    }

    if (could_move_onto_boulder(sx, sy)) {
        await pline('However, you can squeeze yourself into a small opening.');
        sokoban_guilt();
        return 0;
    } else {
        return -1;
    }
}

// src/hack.c:315 rock_disappear_msg()
async function rock_disappear_msg(otmp) {
    if (game.u.usteed)
        await pline(`${YMonnam(game.u.usteed)} pushes ${the(xname(otmp))} and suddenly it disappears!`);
    else
        await You(`push ${the(xname(otmp))} and suddenly it disappears!`);
}

// src/hack.c:327 moverock_done()
function moverock_done(sx, sy) {
    for (let otmp = game.level.objectAt(sx, sy); otmp; otmp = otmp.nexthere)
        if (otmp.ox === sx && otmp.oy === sy && otmp.otyp === ONAMES.BOULDER)
            otmp.next_boulder = 0; /* resume normal xname() */
}

// src/hack.c:336 moverock()
export async function moverock() {
    const sx = game.u.ux + game.u.dx, sy = game.u.uy + game.u.dy;
    const ret = await moverock_core(sx, sy);
    moverock_done(sx, sy);
    return ret;
}

// src/hack.c:348 moverock_core() — push every boulder on <sx,sy>.
async function moverock_core(sx, sy) {
    let firstboulder = true;
    let otmp;

    while ((otmp = sobj_at(ONAMES.BOULDER, sx, sy)) != null) {
        if (Blind()) {
            const g = glyph_at(sx, sy);
            if (!(g?.kind === 'obj' && g.otyp === ONAMES.BOULDER)) {
                /* glyph_to_obj(glyph_at(sx, sy)) != BOULDER */
                await pline('That feels like a boulder.');
                map_object(otmp, true);
                nomul(0);
                return -1;
            }
        }

        otmp.next_boulder = firstboulder ? 0 : 1;
        firstboulder = false;

        /* make sure that this boulder is visible as the top object:
           C compares with svl.level.objects[sx][sy], the top of the pile on
           that square, and only then re-links through movobj() */
        if (game.level.objectAt(sx, sy) !== otmp)
            movobj(otmp, sx, sy);

        const rx = game.u.ux + 2 * game.u.dx; /* boulder destination */
        const ry = game.u.uy + 2 * game.u.dy;
        nomul(0);

        /* using m<dir> towards an adjacent boulder steps over/onto it if
           poly'd into a giant or squeezes under/beside it if small/light
           enough but is a no-op in other circumstances unless move attempt
           reveals an unseen boulder or lack of remembered, unseen monster */
        if (game.context.nopick) {
            const oldglyph = glyph_at(sx, sy); /* before feel_location() */
            let res;

            await feel_location(sx, sy); /* same for all 3 if/else-if/else cases */
            if (throws_rocks(game.youmonst.data)) {
                /* player has used 'm<dir>' to move, so step to boulder's
                   spot without pushing it; hero is poly'd into a giant,
                   so exotic forms of locomotion are out, but might be
                   levitating (ring, potion, spell) or flying (amulet) */
                await You(`${u_locomotion('step')} over a boulder here.`);
                /* ["over" seems weird on air level but what else to say?] */
                sokoban_guilt();
                res = 0; /* move to <sx,sy> */
            } else if (could_move_onto_boulder(sx, sy)) {
                await You(`squeeze yourself ${
                    Flying() ? 'over' : 'against'} the boulder.`);
                sokoban_guilt();
                res = 0; /* move to <sx,sy> */
            } else {
                await There('is a boulder in your way.');
                /* use a move if hero learns something; see test_move() for
                   how/why 'context.door_opened' is being dragged into this */
                if (JSON.stringify(glyph_at(sx, sy)) !== JSON.stringify(oldglyph))
                    game.context.door_opened = game.context.move = true;
                res = -1; /* don't move to <sx,sy>, so no soko guilt */
            }
            return res;
        }
        if (Levitation() || Is_airlevel(game.u.uz)) {
            /* FIXME?  behavior in an air bubble on the water level should
               be similar to being on the air level; both cases probably
               ought to let push attempt proceed when flying (which implies
               not levitating) */
            if (Blind())
                await feel_location(sx, sy);
            await You(`don't have enough leverage to push ${the(xname(otmp))}.`);
            /* Give them a chance to climb over it? */
            return -1;
        }
        if (verysmall(game.youmonst.data) && !game.u.usteed) {
            if (Blind())
                await feel_location(sx, sy);
            await pline(`You're too small to push that ${xname(otmp)}.`);
            return cannot_push(otmp, sx, sy);
        }

        const dest = isok(rx, ry) ? game.level.at(rx, ry) : null;
        if (dest && !IS_OBSTRUCTED(dest.typ)
            && dest.typ !== IRONBARS
            && (!IS_DOOR(dest.typ) || !(game.u.dx && game.u.dy)
                || doorless_door(rx, ry))
            && !sobj_at(ONAMES.BOULDER, rx, ry)) {
            const ttmp = t_at(rx, ry);
            const mtmp = m_at(rx, ry);
            const costly = (costly_spot(sx, sy)
                            && !!shop_keeper((in_rooms(sx, sy, SHOPBASE) || '\0').charCodeAt(0)));

            /* KMH -- Sokoban doesn't let you push boulders diagonally */
            if (Sokoban() && game.u.dx && game.u.dy) {
                if (Blind())
                    await feel_location(sx, sy);
                await pline(`${The(xname(otmp))} won't roll diagonally on this ${
                    surface(sx, sy)}.`);
                return cannot_push(otmp, sx, sy);
            }

            if (await revive_nasty(rx, ry,
                                   'You sense movement on the other side.')) {
                return -1;
            }

            if (mtmp && !noncorporeal(game.mons[mtmp.mnum])
                && (!mtmp.mtrapped
                    || !(ttmp && is_pit(ttmp.ttyp)))) {
                let deliver_part1 = false;

                if (Blind())
                    await feel_location(sx, sy);
                if (canspotmon(mtmp)) {
                    await pline(`There's ${a_monnam(mtmp)} on the other side.`);
                    deliver_part1 = true;
                } else {
                    await You_hear(`a monster behind ${the(xname(otmp))}.`);
                    if (!Deaf())
                        deliver_part1 = true;
                    map_invisible(rx, ry);
                }
                if (game.flags?.verbose !== false) {
                    const you_or_steed = game.u.usteed
                        ? y_monnam(game.u.usteed) : 'you';
                    await pline(`${deliver_part1 ? "Perhaps that's why " : ''}${
                        deliver_part1 ? you_or_steed
                                      : upstart(you_or_steed)} cannot move ${
                        deliver_part1 ? 'it' : the(xname(otmp))}.`);
                }
                return cannot_push(otmp, sx, sy);
            }

            if (closed_door(rx, ry)) {
                await cannot_push_msg(otmp, sx, sy);
                return cannot_push(otmp, sx, sy);
            }

            disturb_buried_zombies(sx, sy);

            if (ttmp) {
                let newlev;
                switch (ttmp.ttyp) {
                case LANDMINE:
                    if (rn2(10)) {
                        obj_extract_self(otmp);
                        place_object(otmp, rx, ry);
                        newsym(sx, sy);
                        await pline(`${
                              /* "kablam" is a variation of "ka-boom" or
                                 "kablooey", rather cartoonish descriptions
                                 of the sound of an explosion, but give it
                                 even when deaf if hero sees the explosion */
                              (!Deaf() || !Blind()) ? 'KAABLAMM!!'
                              /* use an alternate exclamation when feeling
                                 the floor/ground/whatever shake (or maybe
                                 a weak shockwave if levitating or flying) */
                                                    : 'Gadzooks'}!  ${
                              Tobjnam(otmp, 'trigger')} ${
                              ttmp.madeby_u ? 'your' : 'a'} land mine.`);
                        await blow_up_landmine(ttmp);
                        /* if the boulder remains, it should fill the pit */
                        await fill_pit(game.u.ux, game.u.uy);
                        if (cansee(rx, ry))
                            newsym(rx, ry);
                        return sobj_at(ONAMES.BOULDER, sx, sy) ? -1 : 0;
                    }
                    break;
                case SPIKED_PIT:
                case PIT:
                    obj_extract_self(otmp);
                    /* vision kludge to get messages right;
                       the pit will temporarily be seen even
                       if this is one among multiple boulders */
                    if (!Blind() && game.viz_array?.[ry])
                        game.viz_array[ry][rx] |= IN_SIGHT;
                    if (!(await flooreffects(otmp, rx, ry, 'fall'))) {
                        place_object(otmp, rx, ry);
                    }
                    if (mtmp && !Blind())
                        newsym(rx, ry);
                    return sobj_at(ONAMES.BOULDER, sx, sy) ? -1 : 0;
                case HOLE:
                case TRAPDOOR:
                    /* Soundeffect(se_kerplunk_boulder_gone, 40); */
                    if (Blind())
                        await pline(`Kerplunk!  You no longer feel ${the(xname(otmp))}.`);
                    else
                        await pline(`${Tobjnam(otmp, (ttmp.ttyp === TRAPDOOR)
                                                      ? 'trigger' : 'fall')}${
                                    (ttmp.ttyp === TRAPDOOR) ? '' : ' into'} and ${
                                    otense(otmp, 'plug')} a ${
                                    (ttmp.ttyp === TRAPDOOR) ? 'trap door' : 'hole'} in the ${
                                    surface(rx, ry)}!`);
                    deltrap(ttmp);
                    await useupf(otmp, 1);
                    await bury_objs(rx, ry);
                    game.level.at(rx, ry).wall_info &= ~W_NONDIGGABLE;
                    game.level.at(rx, ry).candig = 1;
                    if (cansee(rx, ry))
                        newsym(rx, ry);
                    return sobj_at(ONAMES.BOULDER, sx, sy) ? -1 : 0;
                case LEVEL_TELEP:
                    /* 20% chance of picking current level; 100% chance for
                       that if in single-level branch (Knox) or in endgame */
                    newlev = random_teleport_level();
                    /* if trap doesn't work, skip "disappears" message */
                    if (newlev === depth(game.u.uz)) {
                        await dopush(sx, sy, rx, ry, otmp, costly);
                        continue;
                    }
                    /* FALLTHRU */
                case TELEP_TRAP:
                    await rock_disappear_msg(otmp);
                    otmp.next_boulder = 0; /* reset before moving it */
                    if (ttmp.ttyp === TELEP_TRAP) {
                        await rloco(otmp);
                    } else {
                        if (costly)
                            await stolen_value(otmp, rx, ry, !ttmp.tseen, false);
                        obj_extract_self(otmp);
                        add_to_migration(otmp);
                        const dest = {};
                        get_level(dest, newlev);
                        otmp.ox = dest.dnum;
                        otmp.oy = dest.dlevel;
                        otmp.owornmask = MIGR_RANDOM;
                    }
                    seetrap(ttmp);
                    return sobj_at(ONAMES.BOULDER, sx, sy) ? -1 : 0;
                case ROLLING_BOULDER_TRAP: {
                    let tox = rx;
                    let toy = ry;
                    /* the boulder continues until it reaches one of
                       the trap's launch spots or hits a wall / out-of-bounds */
                    while (isok(tox + game.u.dx, toy + game.u.dy)) {
                        tox += game.u.dx;
                        toy += game.u.dy;
                        if (tox === ttmp.launch.x && toy === ttmp.launch.y)
                            break;
                        if (tox === ttmp.launch2.x && toy === ttmp.launch2.y)
                            break;
                    }
                    await pline(`${Tobjnam(otmp, 'suddenly roll')} away from you!`);
                    feeltrap(ttmp);
                    await launch_obj(ONAMES.BOULDER, sx, sy, tox, toy, ROLL | LAUNCH_KNOWN);
                    return sobj_at(ONAMES.BOULDER, sx, sy) ? -1 : 0;
                }
                default:
                    break; /* boulder not affected by this trap */
                }
            }

            if (is_pool_or_lava(rx, ry)) {
                const { boulder_hits_pool } = await import('./do.js');
                if (await boulder_hits_pool(otmp, rx, ry, true))
                    continue;
            }

            /* Re-link at top of fobj so pile order survives level restore. */
            if (game.level.objects[0] !== otmp) {
                remove_object(otmp);
                place_object(otmp, otmp.ox, otmp.oy);
            }
            await dopush(sx, sy, rx, ry, otmp, costly);
        } else {
            await cannot_push_msg(otmp, sx, sy);
            return cannot_push(otmp, sx, sy);
        }
    }
    return 0;
}

/* include/hack.h TRAVP_* — findtravelpath modes */
export const TRAVP_TRAVEL = 0, TRAVP_GUESS = 1, TRAVP_VALID = 2;

// src/hack.c:1526 is_valid_travelpt(): can travel's pathfinder reach this
// map square? Unseen stone is rejected before the path search.
export async function is_valid_travelpt(x, y) {
    const u = game.u;
    if (u_at(x, y))
        return true;

    const glyph = glyph_at(x, y);
    const loc = game.level?.at(x, y);
    /* include/display.h:543 GLYPH_UNEXPLORED lies outside the cmap range,
       so glyph_is_cmap() is false for a never-seen square and only a
       remembered S_stone is rejected here */
    if (isok(x, y) && glyph?.kind === 'cmap' && glyph.cmap === cmap_names.S_stone
        && !loc?.seenv)
        return false;

    const tx = u.tx, ty = u.ty;
    u.tx = x;
    u.ty = y;
    const result = await findtravelpath(TRAVP_VALID);
    u.tx = tx;
    u.ty = ty;
    return result;
}

// src/hack.c:4079 crawl_destination(), check whether a neighboring square permits crawling.
export async function crawl_destination(x, y) {
    const { goodpos } = await import('./makemon.js');
    if (!goodpos(x, y, game.youmonst, 0))
        return false;
    if (x === game.u.ux || y === game.u.uy)
        return true;
    if (NODIAG(game.u.umonnum))
        return false; /* poly'd into a grid bug... */
    if (Passes_walls())
        return true;
    const loc = game.level.at(x, y);
    if (IS_DOOR(loc.typ) && (!doorless_door(x, y) || await block_door(x, y)))
        return false;
    return !(bad_rock(game.youmonst.data, game.u.ux, y)
             && bad_rock(game.youmonst.data, x, game.u.uy)
             && cant_squeeze_thru(game.youmonst));
}

// src/hack.c:1266 findtravelpath() — pick u.dx/u.dy for the next travel
// step: a breadth-first flood from the destination back to the hero over
// squares the hero has seen (TEST_TRAV), preferring paths without closed
// doors, boulders or seen traps. DEBUG travel displays each search frontier.
export async function findtravelpath(mode) {
    const u = game.u;
    (game.travelmap ||= new Set());

    /* if travel to adjacent, reachable location, use normal movement rules */
    if ((mode === TRAVP_TRAVEL || mode === TRAVP_VALID) && game.context.travel1
        && next2u(u.tx, u.ty)
        && await crawl_destination(u.tx, u.ty)) {
        end_running(false);
        if (await test_move(u.ux, u.uy, u.tx - u.ux, u.ty - u.uy, TEST_MOVE)) {
            if (mode === TRAVP_TRAVEL) {
                u.dx = u.tx - u.ux;
                u.dy = u.ty - u.uy;
                nomul(0);
                game.iflags.travelcc = { x: 0, y: 0 };
            }
            return true;
        }
        if (mode === TRAVP_TRAVEL)
            game.context.run = 8;
    }
    if (u.tx !== u.ux || u.ty !== u.uy) {
        const travel = Array.from({ length: COLNO },
                                  () => new Array(ROWNO).fill(0));
        let travelstep = [[], []];
        let n = 1, set = 0, radius = 1;
        let tx, ty, ux, uy;

        if (mode === TRAVP_GUESS || mode === TRAVP_VALID) {
            tx = u.ux; ty = u.uy; ux = u.tx; uy = u.ty;
        } else {
            tx = u.tx; ty = u.ty; ux = u.ux; uy = u.uy;
        }

        for (;;) { /* noguess: */
            for (const col of travel) col.fill(0);
            travelstep = [[{ x: tx, y: ty }], []];
            n = 1; set = 0; radius = 1;

            while (n !== 0) {
                let nn = 0;
                travelstep[1 - set] = [];
                for (let i = 0; i < n; i++) {
                    const x = travelstep[set][i].x, y = travelstep[set][i].y;
                    const dirmax = NODIAG(u.umonnum) ? 4 : N_DIRS;
                    let alreadyrepeated = false;

                    for (let dir = 0; dir < dirmax; ++dir) {
                        const nx = x + xdir[dirs_ord_hack[dir]];
                        const ny = y + ydir[dirs_ord_hack[dir]];

                        if (!isok(nx, ny)
                            || (mode === TRAVP_GUESS && !couldsee(nx, ny)))
                            continue;
                        if ((!Passes_walls() && !can_ooze(game.youmonst)
                             && closed_door_hack(x, y))
                            || (sobj_at(ONAMES.BOULDER, x, y)
                                && !could_move_onto_boulder(x, y))
                            || await test_move(x, y, nx - x, ny - y,
                                               TEST_TRAP)) {
                            /* closed doors and boulders usually cause a
                               delay, so prefer another path */
                            if (travel[x][y] > radius - 3) {
                                if (!alreadyrepeated) {
                                    travelstep[1 - set].push({ x, y });
                                    nn++;
                                    alreadyrepeated = true;
                                }
                                continue;
                            }
                        }
                        const nloc = game.level.at(nx, ny);
                        if (await test_move(x, y, nx - x, ny - y, TEST_TRAV)
                            && (nloc.seenv
                                || (!Blind() && couldsee(nx, ny)))) {
                            if (nx === ux && ny === uy) {
                                if (mode === TRAVP_TRAVEL
                                    || mode === TRAVP_VALID) {
                                    /* selvar.c:168 selection_getpoint
                                       returns 0 for a null selection: nomul
                                       (via mattacku etc.) can free the map
                                       mid-search, exactly as in C */
                                    const visited = game.travelmap
                                        ?.has(`${x},${y}`) ?? false;
                                    u.dx = x - ux;
                                    u.dy = y - uy;
                                    if (mode === TRAVP_TRAVEL
                                        && ((x === u.tx && y === u.ty)
                                            || visited)) {
                                        nomul(0);
                                        /* reset run so domove run checks
                                           work */
                                        game.context.run = 8;
                                        if (visited)
                                            await You('stop, unsure which way to go.');
                                        else
                                            game.iflags.travelcc = { x: 0, y: 0 };
                                    }
                                    /* selvar.c:181 selection_setpoint is
                                       a no-op for a null selection */
                                    game.travelmap?.add(`${u.ux},${u.uy}`);
                                    return true;
                                }
                            } else if (!travel[nx][ny]) {
                                travelstep[1 - set].push({ x: nx, y: ny });
                                travel[nx][ny] = radius;
                                nn++;
                            }
                        }
                    }
                }
                // src/hack.c:1430 DEBUG: warning glyph 1 marks the frontier.
                if (boolean_option('travel_debug')) {
                    await tmp_at(DISP_ALL, {
                        ch: String.fromCharCode(showsyms_at(SYM_OFF_W + 1)),
                        color: def_warnsyms[1].color, decgfx: false,
                        glyph: { kind: 'warn', wl: 1 },
                    });
                    for (let i = 0; i < nn; i++)
                        await tmp_at(travelstep[1 - set][i].x,
                                     travelstep[1 - set][i].y);
                    await game.animationFrame?.();
                    if (game.flags.runmode === RUN_CRAWL) {
                        await game.animationFrame?.();
                        await game.animationFrame?.();
                    }
                    await tmp_at(DISP_END, 0);
                }

                n = nn;
                set = 1 - set;
                radius++;
            }

            /* if guessing, find best location in travel matrix, go there */
            if (mode === TRAVP_GUESS) {
                let px = tx, py = ty;
                let dist = distmin(ux, uy, tx, ty);
                let d2 = dist2(ux, uy, tx, ty);
                let ptrav = COLNO * ROWNO;
                for (let sx = 1; sx < COLNO; ++sx)
                    for (let sy = 0; sy < ROWNO; ++sy) {
                        const ctrav = travel[sx][sy];
                        if (couldsee(sx, sy) && ctrav > 0) {
                            const nxtdist = distmin(ux, uy, sx, sy);
                            if (nxtdist === dist && ctrav < ptrav) {
                                const nd2 = dist2(ux, uy, sx, sy);
                                if (nd2 < d2) {
                                    px = sx; py = sy; d2 = nd2;
                                    ptrav = ctrav;
                                }
                            } else if (nxtdist < dist) {
                                px = sx; py = sy; dist = nxtdist;
                                d2 = dist2(ux, uy, sx, sy);
                                ptrav = ctrav;
                            }
                        }
                    }

                if (px === u.ux && py === u.uy) {
                    /* no guesses, just go in the general direction */
                    u.dx = Math.sign(u.tx - u.ux);
                    u.dy = Math.sign(u.ty - u.uy);
                    if (await test_move(u.ux, u.uy, u.dx, u.dy, TEST_MOVE)) {
                        /* selvar.c:181 — no-op when the map was freed */
                        game.travelmap?.add(`${u.ux},${u.uy}`);
                        return true;
                    }
                    break; /* goto found */
                }
                // src/hack.c:1491 DEBUG: warning glyph 2 marks the guess.
                if (boolean_option('travel_debug')) {
                    await tmp_at(DISP_ALL, {
                        ch: String.fromCharCode(showsyms_at(SYM_OFF_W + 2)),
                        color: def_warnsyms[2].color, decgfx: false,
                        glyph: { kind: 'warn', wl: 2 },
                    });
                    await tmp_at(px, py);
                    await game.animationFrame?.();
                    if (game.flags.runmode === RUN_CRAWL) {
                        await game.animationFrame?.();
                        await game.animationFrame?.();
                        await game.animationFrame?.();
                        await game.animationFrame?.();
                    }
                    await tmp_at(DISP_END, 0);
                }
                tx = px; ty = py; ux = u.ux; uy = u.uy;
                mode = TRAVP_TRAVEL;
                continue; /* goto noguess */
            }
            return false;
        }
    }

    /* found: */
    u.dx = 0;
    u.dy = 0;
    nomul(0);
    return false;
}

/* src/decl.c:81 dirs_ord[] — reordered directions, cardinals first */
const dirs_ord_hack = [DIR_W, DIR_N, DIR_E, DIR_S,
                       DIR_NW, DIR_NE, DIR_SE, DIR_SW];

/* include/rm.h closed_door() — local twin (cmd.js has one too) */
function closed_door_hack(x, y) {
    const loc = game.level?.at(x, y);
    return !!(loc && IS_DOOR(loc.typ)
              && (loc.doormask & (D_CLOSED | D_LOCKED)));
}

// src/hack.c:3090 classify_terrain() — the terrain type under the hero
// for the 'terrainstatus' status field; some types need fixing up
export function classify_terrain() {
    const lev = game.level.at(game.u.ux, game.u.uy);
    let typ = lev.lastseentyp ?? lev.typ; /* svl.lastseentyp[u.ux][u.uy] */

    /*
     * If the terrain under the hero is different now from what it
     * was on the previous check, bring iflags.terrain_typ up to date
     * and request a status update.  Unless hero is running--then the
     * update request will be suppressed.
     */
    if (Underwater()) {
        typ = xSUBMERGED;
    } else {
        switch (typ) {
        case STONE:
            if (game.level.flags?.arboreal)
                typ = TREE;
            break;
        case CORR:
        case ROOM:
            /* this matches surface() but 'floor' is odd in many places */
            typ = !Is_earthlevel(game.u.uz) ? xFLOOR : xGROUND;
            break;
        case DOOR:
            /* defaults to "doorway" (door-less or broken) */
            if ((lev.doormask & D_ISOPEN) !== 0)
                typ = xOPENDOOR;
            else if ((lev.doormask & (D_CLOSED | D_LOCKED | D_TRAPPED)) !== 0)
                typ = xSHUTDOOR;
            break;
        case DRAWBRIDGE_UP:
            /* ICE, MOAT, LAVA, or 'STONE' (which ought to be 'room') */
            typ = db_under_typ(lev.drawbridgemask);
            if (typ === STONE || typ === ROOM)
                typ = xGROUND;
            break;
        case MOAT:
            /* moat and swamp handling match waterbody_name()'s result */
            if (Is_medusa_level(game.u.uz))
                typ = xSEA;
            else if (Is_juiblex_level(game.u.uz))
                typ = xSWAMP;
            break;
        case WATER:
            if (!Is_waterlevel(game.u.uz))
                typ = xWATERWALL;
            break;
        default:
            break;
        }
    }
    if (typ !== game.iflags.terrain_typ) {
        /* terrain at hero's spot is different */
        game.iflags.terrain_typ = typ;
        /* request a status update unless hero is running */
        if (game.flags?.terrainstatus && !game.context.run)
            (game.disp ||= {}).botl = true;
    }
}

// src/hack.c:3178 switch_terrain(); when the hero's location changes to or
// from solid rock, levitation and flight are blocked or restored
export async function switch_terrain() {
    const u = game.u;
    const lev = game.level.at(u.ux, u.uy);
    const blocklev = (IS_OBSTRUCTED(lev.typ) || closed_door(u.ux, u.uy)
                      || IS_WATERWALL(lev.typ)
                      || lev.typ === LAVAWALL),
          was_levitating = !!Levitation(), was_flying = !!Flying();
    const blocked = (u.blocked ||= {});

    if (blocklev) {
        /* called from spoteffects(), stop levitating but skip float_down() */
        if (Levitation())
            await You_cant('levitate in here.');
        blocked.LEVITATION = (blocked.LEVITATION | 0) | FROMOUTSIDE;
    } else if (blocked.LEVITATION) {
        blocked.LEVITATION = (blocked.LEVITATION | 0) & ~FROMOUTSIDE;
        /* we're probably levitating now; if not, we're probably trapped
           to a buried iron ball so get float_up() feedback for that */
        if (Levitation() || blocked.LEVITATION)
            await float_up();
    }
    /* the same terrain that blocks levitation also blocks flight */
    if (blocklev) {
        if (Flying())
            await You_cant('fly in here.');
        blocked.FLYING = (blocked.FLYING | 0) | FROMOUTSIDE;
    } else if (blocked.FLYING) {
        blocked.FLYING = (blocked.FLYING | 0) & ~FROMOUTSIDE;
        float_vs_flight(); /* maybe toggle (BFlying & I_SPECIAL) */
        /* [minor bug: we don't know whether this is beginning flight or
           resuming it; that could be tracked so that this message could
           be adjusted to "resume flying", but isn't worth the effort...] */
        if (Flying())
            await You('start flying.');
    }
    if ((!!Levitation() ^ was_levitating) || (!!Flying() ^ was_flying))
        (game.disp ||= {}).botl = true; /* update Lev/Fly status condition */

    if (game.flags?.terrainstatus)
        classify_terrain();
}

// src/hack.c:4525 spot_checks(); a location's terrain changed; anything
// which depends on the old type needs to be cleaned up
export function spot_checks(x, y, old_typ) {
    const new_typ = game.level.at(x, y).typ;
    let db_ice_now = false;

    switch (old_typ) {
    case DRAWBRIDGE_UP:
        db_ice_now = ((game.level.at(x, y).drawbridgemask & DB_UNDER) === DB_ICE);
        /* FALLTHROUGH */
    case ICE:
        if ((new_typ !== old_typ)
            || (old_typ === DRAWBRIDGE_UP && !db_ice_now)) {
            /* make sure there's no MELT_ICE_AWAY timer */
            if (spot_time_left(x, y, MELT_ICE_AWAY)) {
                spot_stop_timers(x, y, MELT_ICE_AWAY);
            }
            /* adjust things affected by the ice */
            obj_ice_effects(x, y, false);
        }
        break;
    }
}

// src/hack.c:3221 set_uinwater(); besides the flag, entering or leaving
// water re-evaluates the terrain-derived properties
export async function set_uinwater(in_out) {
    if ((in_out ? 1 : 0) !== (game.u.uinwater ? 1 : 0)) {
        game.u.uinwater = in_out ? 1 : 0;
        await switch_terrain();
    }
}

// src/hack.c:105 revive_nasty(); a Rider's or the Wizard's corpse at <x,y>
// revives when something tries to cover it; returns true if one did
export async function revive_nasty(x, y, msg) {
    let mtmp;
    const cc = { x: 0, y: 0 };
    let revived = false;

    for (const otmp of game.level.objectsAt(x, y)) {
        if (otmp.otyp === ONAMES.CORPSE
            && (is_rider(game.mons[otmp.corpsenm])
                || otmp.corpsenm === PMNAMES.PM_WIZARD_OF_YENDOR)) {
            /* move any living monster already at that location */
            if ((mtmp = m_at(x, y)) && enexto(cc, x, y, mtmp.data))
                await rloc_to(mtmp, cc.x, cc.y);
            if (msg)
                await Norep(msg);
            revived = await revive_corpse(otmp);
        }
    }

    /* this location might not be safe, if not, move revived monster */
    if (revived) {
        mtmp = m_at(x, y);
        if (mtmp && !goodpos(x, y, mtmp, 0)
            && enexto(cc, x, y, mtmp.data)) {
            await rloc_to(mtmp, cc.x, cc.y);
        }
        /* else impossible? */
    }

    return revived;
}
