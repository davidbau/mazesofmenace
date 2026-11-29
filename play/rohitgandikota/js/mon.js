import { um_dist, m_unleash, leashable } from './apply.js';
import { gazemu } from './mhitu.js';
import { aggravate } from './wizard.js';
import { stop_occupation } from './allmain.js';
import { ledger_no } from './dungeon.js';
import { level_difficulty } from './dungeon.js';
import { montoostrong } from './makemon.js';
import { monmax_difficulty } from './makemon.js';
import { simple_typename } from './objnam.js';
import { The } from './objnam.js';
import { pline_mon } from './pline.js';
import { MON_LIMBO, is_hole } from './const.js';
import { MIGR_APPROX_XY } from './const.js';
import { NATTK } from './const.js';
import { c_obj_colors } from './const.js';
import { W_AMUL } from './const.js';
import { end_burn } from './timeout.js';
import { extract_from_minvent } from './worn.js';
import { m_useup } from './mthrowu.js';
import { wary_dog } from './dog.js';
import { makeknown } from './o_init.js';
import { unmap_object, glyph_is_invisible_at } from './display.js';
import { is_vampshifter } from './monst.js';
import { revive_corpse } from './do.js';
import { placebc } from './ball.js';
import { monsndx, mbirth_limit, mkclass_poly } from './makemon.js';
import { name_to_mon } from './mondata.js';
import { name_to_monclass } from './read.js';
import { getlin, closed_door } from './cmd.js';
import { coord_desc } from './getpos.js';
import { mungspaces } from './hacklib.js';
import { QBUFSZ, GPCOORDS_NONE, GPCOORDS_MAP, thats_enough_tries, MAXMONNO } from './const.js';
import { kill_egg } from './timeout.js';
import { Has_contents } from './obj.js';
import { dead_species } from './mkobj.js';
import { LOW_PM } from './const.js';
import { is_vampire, is_shapeshifter, vegan } from './mondata.js';
import { can_hide_under_obj } from './monmove.js';
import { u_at, OBJ_AT } from './const.js';
import { mon_explodes } from './explode.js';
import { fill_pit, mselftouch } from './trap.js';
import { poly_steed, dismount_steed } from './steed.js';
import { nemdead, nemesis_stinks, leaddead } from './quest.js';
import { minimal_monnam } from './do_name.js';
import { impossible } from './pline.js';
import { DISMOUNT_GENERIC } from './const.js';
import { possibly_unwield } from './weapon.js';
import { Protection_from_shape_changers } from './youprop.js';
import { remove_worm, wormgone, place_wsegs } from './worm.js';
import { gd_move, grddead } from './vault.js';
import { MON_MIGRATING } from './const.js';
import { wizdeadorgone } from './wizard.js';
import { MON_ENDGAME_FREE } from './const.js';
import { mon_offmap, is_lightblocker_mappear } from './monst.js';
import { dist2 } from './hacklib.js';
import { m_dowear, mon_break_armor } from './worn.js';
import { is_hider, perceives, is_human, is_unicorn , regenerates, hides_under } from './mondata.js';
import { ceiling_hider, emits_light, resist_conflict, resists_fire, pm_invisible } from './mondata.js';
import { new_light_source, del_light_source, any_light_source,
         LS_OBJECT, LS_MONSTER } from './light.js';
import { sensemon } from './display.js';
import { mdistu, mon_track_clear, m_everyturn_effect,
         set_apparxy as set_apparxy_ref, monflee, m_canseeu, monnear } from './monmove.js';
// mon.js — monster bookkeeping.
// C ref: src/mon.c
//
// Only the once-per-turn allotment is here so far. mcalcmove() is the first
// thing every game turn draws: one rn2(NORMAL_SPEED) per monster on the level,
// unconditionally, so the count is the monster census and a level generated
// with the wrong number of monsters desynchronises on its very first turn.

import { game } from './gstate.js';
import { is_elf, is_dwarf, is_gnome } from './mondata.js';
import { set_mon_data } from './mondata.js';
import { get_wormno, initworm, place_worm_tail_randomly,
         worm_cross, worm_wire } from './worm.js';
import { adjalign, change_luck, exercise } from './attrib.js';
import { couldsee, cansee, does_block, unblock_point, vision_recalc, recalc_block_point,
         COULD_SEE, IN_SIGHT } from './vision.js';
import { finish_meating } from './dogmove.js';
import { growl, maybe_gasp } from './sounds.js';
import { sengr_at } from './engrave.js';
import { Amonnam, Monnam, mon_nam, noname_monnam, x_monnam, upstart }
    from './do_name.js';
import { hot_pursuit, shkgone, replshk } from './shk.js';
import { OBJ_MINVENT } from './const.js';
import { is_metallic, is_mines_prize, is_soko_prize } from './obj.js';
import { bad_rock, disturb_buried_zombies, may_dig, may_passwall }
    from './hack.js';
import { which_armor } from './worn.js';
import { obj_resists, destroy_items, resist } from './zap.js';
import { mksobj_at, splitobj, mkobj, place_object, clear_splitobjs, mkgold,
         undead_to_corpse, zombie_form, discard_minvent,
         add_to_container, add_to_minv } from './mkobj.js';
import { weight, update_inventory, nxtobj } from './invent.js';
import { newsym, canseemon, canspotmon, display_nhwindow_message, pline,
         see_monsters, flash_glyph_at, mon_to_glyph } from './display.js';
import { rn1, rn2, rnd, rnl, d, rn2_on_display_rng } from './rng.js';
import { DEADMONSTER, MON_WEP } from './monst.js';
import { remove_monster, place_monster, goodpos, grow_up, makemon } from './makemon.js';
import { enexto_core, enexto, noteleport_level, rloc, tele_restrict,
         rloc_to_flag } from './teleport.js';
import { GP_CHECKSCARY, STRAT_WAITFORU, BOLT_LIM, NC_SHOW_MSG, ismnum,
         G_GENOD, A_NONE, A_CHAOTIC, A_STR, ARTICLE_NONE, ARTICLE_THE, ARTICLE_A,
         ARTICLE_YOUR, FIRE_RES, COLD_RES, SLEEP_RES, DISINT_RES,
         SHOCK_RES, POISON_RES, ACID_RES, STONE_RES, TELEPORT,
         TELEPORT_CONTROL, TELEPAT, LAST_PROP, INTRINSIC,
         SUPPRESS_SADDLE, SUPPRESS_HALLUCINATION, SUPPRESS_INVISIBLE,
         SUPPRESS_IT, SUPPRESS_NAME, AUGMENT_IT, EXACT_NAME, PRONOUN_HALLU, NO_NC_FLAGS,
         NC_VIA_WAND_OR_SPELL } from './const.js';
import { G_UNIQ } from './const.js';
import { MON_DETACH, P_DAGGER, P_SABER, M_AP_TYPE, M_AP_NOTHING, M_AP_MONSTER, STRAT_WAITMASK, XKILL_GIVEMSG,
         M_AP_FURNITURE, M_AP_OBJECT, ROOM, is_pit, I_SPECIAL,
         XKILL_NOMSG, XKILL_NOCORPSE, MON_EXPLODE,
         PLNMSG_UNKNOWN, PLNMSG_GROWL } from './const.js';
import { NO_MM_FLAGS, W_ARM } from './const.js';
import { Is_dragon_scales, Is_dragon_mail } from './mondata.js';
import { PMNAMES, MONSYMS, MFLAGS, ATTKS, MSOUND } from './monst_data.js';
import { def_monsyms, cmap_names } from './drawing_data.js';
import { visible_region_at, create_gas_cloud } from './region.js';
import { stairway_find_type_dir } from './stairs.js';
import { record_achievement } from './insight.js';
import { shtypes } from './shknam.js';
import { ACH_MEDU, LL_UMONST, LL_ACHIEVE, ESHK, D_TRAPPED, D_NODOOR } from './const.js';

import { has_ceiling, surface } from './dungeon.js';
import { new_mgivenname } from './do_name.js';
import { in_rooms } from './hack.js';
import { m_harmless_trap } from './trap.js';
import { hastrack } from './track.js';

// include/trap.h:125 fixed_tele_trap()
const fixed_tele_trap = (t) => t.ttyp === TELEP_TRAP
                            && isok(t.teledest?.x, t.teledest?.y);
import { g_at, obfree, sobj_at, obj_extract_self, stackobj } from './invent.js';
import { OBJ_FLOOR } from './obj.js';
import { online2, isok } from './hacklib.js';
/* onscary() and in_your_sanctuary() are src/monmove.c and src/priest.c
   functions living in js/monmove.js, which imports this file. Both sides
   export function declarations, so the cycle resolves through hoisting. */
import { onscary, in_your_sanctuary, m_can_break_boulder, mon_knows_traps, can_fog, inhishop, mon_would_take_item } from './monmove.js';
import { Is_waterlevel, Is_rogue_level, engulfing_u, In_endgame,
         Is_astralevel, has_emin, has_epri, has_eshk, RLOC_NOMSG,
         RLOC_MSG, MON_OBLITERATE } from './const.js';
import { bigmonst, amorphous, is_whirly, noncorporeal, slithy, needspick, nohands, nolimbs, verysmall, is_giant, tunnels, passes_walls, throws_rocks, passes_bars, is_displacer, notake, strongmonst, is_covetous,
    is_clinger, is_flyer, is_floater, mindless, dmgtype, attacktype, mon_resistancebits, humanoid, is_undead, unsolid, breathless, amphibious, pronoun_gender, big_little_match } from './mondata.js';
import { ONAMES, OCLASSES, MATERIALS } from './objects_data.js';
import { distant_name, doname, makeplural } from './objnam.js';
import { You, You_feel, You_hear, You_see, set_msg_xy } from './pline.js';
import { digests, sticks } from './mondata.js';
import { u_locomotion } from './hack.js';
import { Blind, Hallucination, Deaf, Breathless, Underwater, Poison_resistance, Unaware } from './youprop.js';
import { immune_poisongas, attacktype_fordmg,
         resists_poison as resists_poison_gas } from './mondata.js';
import { M_POISONGAS_OK, M_POISONGAS_MINOR, M_POISONGAS_BAD } from './const.js';
/* include/obj.h:321 polyfood(), mlevelgain(), mhealup(), ofood();
   src/mon.c:1384 mstoning(); include/mondata.h:28 cant_drown();
   src/mon.c:44 LEVEL_SPECIFIC_NOCORPSE(); src/mon.c:549 KEEPTRAITS();
   include/you.h ALIGNLIM; include/youprop.h Blind_telepat;
   include/mondata.h always_hostile(); include/prop.h:25 res_to_mr() */
import { ofood, polyfood } from './obj.js';
const mlevelgain = (obj) => (ofood(obj) && obj.corpsenm === PMNAMES.PM_WRAITH);
const mhealup = (obj) => (ofood(obj) && obj.corpsenm === PMNAMES.PM_NURSE);
const mstoning = (obj) =>
    (ofood(obj) && ismnum(obj.corpsenm)
     && flesh_petrifies(game.mons[obj.corpsenm]));
const cant_drown = (ptr) => (is_swimmer(ptr) || amphibious(ptr) || breathless(ptr));
const LEVEL_SPECIFIC_NOCORPSE = (mdat) =>
    (Is_rogue_level(game.u.uz)
     || !game.level.flags.deathdrops
     || (game.level.flags.graveyard && is_undead(mdat) && rn2(3)));
const KEEPTRAITS = (mon) =>
    (mon.isshk || mon.mtame || unique_corpstat(mon.data)
     || is_reviver(mon.data)
        /* normally quest leader will be unique, */
        /* but he or she might have been polymorphed  */
     || mon.m_id === game.quest_status?.leader_m_id
        /* special cancellation handling for these */
     || (dmgtype(mon.data, ATTKS.AD_SEDU) || dmgtype(mon.data, ATTKS.AD_SSEX)));
const ALIGNLIM = () => (10 + Math.trunc(game.moves / 200));
const Blind_telepat = () => !!(game.u.intrinsic?.HTelepat || game.u.uprops?.TELEPAT);
const always_hostile = (ptr) => ((ptr.mflags2 & MFLAGS.M2_HOSTILE) !== 0);
/* include/hack.h:1236 Maybe_Half_Phys() */
const Maybe_Half_Phys = (dmg) =>
    (!!(game.u.intrinsic?.HHalf_physical_damage || game.u.uprops?.HALF_PHDAM)
     ? Math.trunc((dmg + 1) / 2) : dmg);
const res_to_mr = (r) =>
    ((FIRE_RES <= (r) && (r) <= STONE_RES) ? (1 << ((r) - 1)) : 0x00);
/* include/objects.h NUM_GLASS_GEMS */
const NUM_GLASS_GEMS = () => (ONAMES.LAST_GLASS_GEM - ONAMES.FIRST_GLASS_GEM + 1);
import { experience, more_experienced, newexplevel } from './exper.js';
import { touch_petrifies, acidic, slimeproof, mon_hates_silver, could_reach_item } from './dog.js';
import { is_rider, set_mimic_sym, hideunder, is_male, is_female } from './makemon.js';
import { mpickobj } from './steal.js';
import { nonliving, is_neuter, is_animal, is_mplayer, has_head, haseyes,
         olfaction, is_orc } from './mondata.js';
import { mkcorpstat } from './mklev.js';
import { CORPSTAT_NONE, CORPSTAT_INIT, CORPSTAT_FEMALE, CORPSTAT_MALE,
         CORPSTAT_HISTORIC, TAINT_AGE,
         CORPSTAT_BURIED } from './const.js';
import { MAX_CARR_CAP, WT_HUMAN, W_ARMG, W_ARMS, P_AXE, P_PICK_AXE, IS_TREE } from './const.js';

// include/monflag.h:180 MZ_HUMAN is MZ_MEDIUM
const MZ_HUMAN = MFLAGS.MZ_MEDIUM;

import { COLNO, ROWNO, POOL, MOAT, WATER, DRAWBRIDGE_UP, DB_UNDER, DB_LAVA,
         LAVAPOOL, LAVAWALL, IRONBARS,
         D_CLOSED, D_LOCKED, D_BROKEN, IS_OBSTRUCTED, IS_DOOR, IS_WATERWALL,
         ALLOW_ALL, ALLOW_U, ALLOW_SSM, ALLOW_WALL, ALLOW_DIG, ALLOW_BARS,
         ALLOW_TRAPS, ALLOW_M, ALLOW_SANCT, ALLOW_ROCK, NOTONL, OPENDOOR,
         UNLOCKDOOR, BUSTDOOR, ALLOW_TM, ALLOW_MDISP, NON_PM,
         NOGARLIC, TEMPLE, TRAPNUM, TELEP_TRAP, SHOPBASE,
         W_NONDIGGABLE } from './const.js';

// include/permonst.h:80
export const NORMAL_SPEED = 12;

// include/monst.h — mspeed values
const MSLOW = 1, MFAST = 2;

// src/mon.c:470 genus() — the base type of a quest guardian or racial
// monster: mode 1 gives the role's monster, 0 the race's.
export function genus(mndx, mode) {
    switch (mndx) {
    case PMNAMES.PM_STUDENT:
        mndx = mode ? PMNAMES.PM_ARCHEOLOGIST : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_CHIEFTAIN:
        mndx = mode ? PMNAMES.PM_BARBARIAN : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_NEANDERTHAL:
        mndx = mode ? PMNAMES.PM_CAVE_DWELLER : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_ATTENDANT:
        mndx = mode ? PMNAMES.PM_HEALER : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_PAGE:
        mndx = mode ? PMNAMES.PM_KNIGHT : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_ABBOT:
        mndx = mode ? PMNAMES.PM_MONK : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_ACOLYTE:
        mndx = mode ? PMNAMES.PM_CLERIC : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_HUNTER:
        mndx = mode ? PMNAMES.PM_RANGER : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_THUG:
        mndx = mode ? PMNAMES.PM_ROGUE : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_ROSHI:
        mndx = mode ? PMNAMES.PM_SAMURAI : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_GUIDE:
        mndx = mode ? PMNAMES.PM_TOURIST : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_APPRENTICE:
        mndx = mode ? PMNAMES.PM_WIZARD : PMNAMES.PM_HUMAN;
        break;
    case PMNAMES.PM_WARRIOR:
        mndx = mode ? PMNAMES.PM_VALKYRIE : PMNAMES.PM_HUMAN;
        break;
    default:
        if (ismnum(mndx)) {
            const ptr = game.mons[mndx];

            if (is_human(ptr))
                mndx = PMNAMES.PM_HUMAN;
            else if (is_elf(ptr))
                mndx = PMNAMES.PM_ELF;
            else if (is_dwarf(ptr))
                mndx = PMNAMES.PM_DWARF;
            else if (is_gnome(ptr))
                mndx = PMNAMES.PM_GNOME;
            else if (is_orc(ptr))
                mndx = PMNAMES.PM_ORC;
        }
        break;
    }
    return mndx;
}

// src/mon.c:1130 mcalcmove()
export function mcalcmove(mon, m_moving) {
    let mmove = mon.data.mmove;

    if (mon.mspeed === MSLOW) {
        if (mmove < NORMAL_SPEED)
            mmove = Math.trunc((2 * mmove + 1) / 3);
        else
            mmove = 4 + Math.trunc(mmove / 3);
    } else if (mon.mspeed === MFAST) {
        mmove = Math.trunc((4 * mmove + 2) / 3);
    }

    /* the u.usteed gallop branch needs a steed; nothing rides yet */

    if (m_moving) {
        /* Randomly round the speed to a multiple of NORMAL_SPEED. The rn2 is
           evaluated before the comparison, so it fires even when mmove is
           already a multiple and mmove_adj is 0. */
        const mmove_adj = mmove % NORMAL_SPEED;
        mmove -= mmove_adj;
        if (rn2(NORMAL_SPEED) < mmove_adj)
            mmove += NORMAL_SPEED;
    }
    return mmove;
}

// src/mon.c mcalcdistress() — per-turn status effects. Everything it touches
// (stoning, sliming, timed invisibility, ...) needs subsystems that are not
// ported, and none of them draw for a monster with no such state.
export async function mcalcdistress() {
    /* src/mon.c:4527 iter_mons(m_calcdistress) */
    for (const mtmp of [...(game.level?.monsters || [])]) {
        if (mtmp.mhp <= 0) continue;
        await m_calcdistress(mtmp);
    }
}

// src/mon.c:1180 m_calcdistress() — once per turn per monster: regenerate,
// shapeshift, and time out temporary maladies.
async function m_calcdistress(mtmp) {
    /* non-moving monsters get a liquid check here */
    if (mtmp.data.mmove === 0 && await minliquid(mtmp))
        return;
    /* src/monmove.c:307 mon_regen(mtmp, FALSE) */
    if (game.moves % 20 === 0 || regenerates(game.mons[mtmp.mnum]))
        healmon(mtmp, 1, 0);
    if (mtmp.mspec_used)
        mtmp.mspec_used--;

    /* possibly polymorph shapechangers and lycanthropes */
    if (mtmp.cham != null && mtmp.cham >= 0)
        await decide_to_shapeshift(mtmp);
    {
        const { were_change } = await import('./were.js');
        await were_change(mtmp);
    }

    /* gradually time out temporary problems */
    if (mtmp.mblinded && !--mtmp.mblinded)
        mtmp.mcansee = 1;
    if (mtmp.mfrozen && !--mtmp.mfrozen)
        mtmp.mcanmove = 1;
    if (mtmp.mfleetim && !--mtmp.mfleetim)
        mtmp.mflee = 0;
}

// src/mon.c:298 movemon() — let every monster take its turn.
/* src/decl.c gs.somebody_can_move — a GLOBAL in C, set by
   movemon_singlemon the moment it subtracts a monster's movement ration
   and sees NORMAL_SPEED still banked. It is NOT the per-monster return
   value: the early-exit arms below (equipping, hiders, eels) return
   without acting, but the flag they already set is what makes movemon()
   run the whole sweep again so the monster gets its extra action THIS
   turn. Conflating the two deferred those extra actions to the next
   turn and reordered every monster interleave at occupation seams. */
var gs_somebody_can_move = false;

// src/mon.c:2487 dmonsfree(): unlink monsters detached during the sweep.
export function dmonsfree() {
    const monsters = game.level?.monsters;
    if (!monsters)
        return;

    for (let i = monsters.length - 1; i >= 0; --i) {
        const mtmp = monsters[i];
        if (DEADMONSTER(mtmp) && !mtmp.isgd)
            monsters.splice(i, 1);
    }
    if (game.iflags)
        game.iflags.purge_monsters = 0;
}

export async function movemon() {
    gs_somebody_can_move = false;
    /* src/mon.c:4500 iter_mons_safe() — C snapshots fmon into itermonarr[]
       and iterates THAT, so a mid-loop death (mondead splices our array) or
       a mid-loop birth (clone_mon unshifts) cannot skip or repeat a mover.
       Iterating the live array skipped the monster that shifted into a
       spliced slot, which desynced follower pairs from C.
       A TRUE return from the per-monster body stops the sweep (C uses it
       for the hero-leaving-level abort), it does not mean "can move". */
    for (const mtmp of [...(game.level?.monsters || [])]) {
        if (await movemon_singlemon(mtmp)) break;
    }
    if (any_light_source())
        game.vision_full_recalc = 1; /* in case a mon moved w/ a light source */
    clear_splitobjs();
    dmonsfree();

    /* src/mon.c:1343, a monster can schedule the hero's departure, notably
       when a quest leader expels the hero. Finish it at the end of this
       monster sweep so no command is read on the level being left. */
    if (game.u?.utotype) {
        const { deferred_goto } = await import('./do.js');
        await deferred_goto();
        gs_somebody_can_move = false;
    }
    return gs_somebody_can_move;
}

// src/mon.c:330 m_poisongas_ok()
export function m_poisongas_ok(mtmp) {
    const is_you = mtmp === game.youmonst;
    if (nonliving(mtmp.data) || is_vampshifter(mtmp)
        || breathless(mtmp.data) || immune_poisongas(mtmp.data))
        return M_POISONGAS_OK;
    const px = is_you ? game.u.ux : mtmp.mx;
    const py = is_you ? game.u.uy : mtmp.my;
    if ((mtmp.data.mlet === MONSYMS.S_EEL || Is_waterlevel(game.u.uz))
        && is_pool(px, py))
        return M_POISONGAS_OK;
    if (attacktype_fordmg(mtmp.data, ATTKS.AT_BREA, ATTKS.AD_DRST)
        || attacktype_fordmg(mtmp.data, ATTKS.AT_BREA, ATTKS.AD_RBRE))
        return M_POISONGAS_OK;
    if (is_you && (game.u.uinvulnerable || Breathless() || Underwater()))
        return M_POISONGAS_OK;
    if (is_you ? Poison_resistance() : resists_poison_gas(mtmp))
        return M_POISONGAS_MINOR;
    return M_POISONGAS_BAD;
}

// src/mon.c:1214 movemon_singlemon()
async function movemon_singlemon(mtmp) {
    /* src/mon.c:1219 — end monster movement early if hero is flagged to
       leave the level. TRUE stops iter_mons_safe's sweep. */
    if (game.u?.utotype) {
        gs_somebody_can_move = false;
        return true;
    }

    /* src/mon.c:1227, parked guards retain their corridor until it clears. */
    if (mtmp.isgd && !mtmp.mx && !(mtmp.mstate & MON_MIGRATING)) {
        if (game.moves > (mtmp.mlstmv || 0)) {
            await gd_move(mtmp);
            mtmp.mlstmv = game.moves;
        }
        return false;
    }
    if (DEADMONSTER(mtmp))
        return false;

    /* src/mon.c:1244 — a monster that is no longer on this map does not act. */
    if (mon_offmap(mtmp))
        return false;

    /* src/mon.c:1248 m_everyturn_effect() — fog clouds shed harmless
       vapor where they stand, before the movement-energy gate */
    await m_everyturn_effect(mtmp);

    if (globalThis.__dog_trace && mtmp.mtame)
        console.error(`DOGNRG turn=${game.moves} mv=${mtmp.movement}`);
    if (globalThis.__dog_trace && mtmp.mnum === 158)
        console.error(`LICH t=${game.moves} mv=${mtmp.movement}`);
    if (mtmp.movement < NORMAL_SPEED)
        return false;
    mtmp.movement -= NORMAL_SPEED;
    /* src/mon.c:1256 — the flag is decided HERE, before the monster acts,
       and survives every early exit below. */
    if (mtmp.movement >= NORMAL_SPEED)
        gs_somebody_can_move = true;

    /* src/mon.c:1259 — vision! A monster whose move changed the light or
       blockage map recalculates before the NEXT monster acts, so its
       couldsee() gates read fresh data mid-sweep. */
    if (game.vision_full_recalc)
        vision_recalc(0);

    /* src/mon.c:1263-1264 — reset obj bypasses, forget the splitobj pair */
    clear_splitobjs();

    /* src/mon.c:1265 minliquid() runs for every moving monster. */
    if (await minliquid(mtmp))
        return false;

    /* src/mon.c:1268 — after losing equipment, try to put on replacement.
       C's comment: "hostiles only try to equip things if they think hero
       isn't nearby; if they think hero is nearby, leave the flag intact so
       that it can be checked again on subsequent moves". Note the distance is
       to mux/muy, where the monster BELIEVES the hero is, not u.ux/u.uy. */
    if (mtmp.misc_worn_check & I_SPECIAL) {
        if (mtmp.mpeaceful || mtmp.mtame
            || dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy) > (3 * 3)) {
            mtmp.misc_worn_check &= ~I_SPECIAL;
            const oldworn = mtmp.misc_worn_check;
            await m_dowear(mtmp, false);
            if (mtmp.misc_worn_check !== oldworn || !mtmp.mcanmove)
                return false; /* is spending this turn equipping */
        }
    }

    /* src/mon.c:1286, hidden monsters may spend their turn staying concealed.
       Unseen eels can hide here even when they cannot move out of a pool. */
    if (is_hider(mtmp.data)) {
        if (restrap(mtmp))
            return false;
        if (M_AP_TYPE(mtmp) === M_AP_FURNITURE
            || M_AP_TYPE(mtmp) === M_AP_OBJECT)
            return false;
        if (mtmp.mundetected)
            return false;
    } else if (mtmp.data.mlet === MONSYMS.S_EEL && !mtmp.mundetected
               && (mtmp.mflee || !m_next2u(mtmp))
               && !canseemon(mtmp) && !rn2(4)) {
        if (hideunder(mtmp))
            return false;
    }

    /* src/mon.c:1306 — under Conflict a monster that can see the hero and
       is within bolt range may spend its action fighting a neighbor
       instead. fightm's head rolls resist_conflict, so the call order
       against dochug is draw-visible. The call to fightm() must be _last_:
       the monster might have died if it returns 1. */
    if (game.u.uprops?.CONFLICT && !mtmp.iswiz && m_canseeu(mtmp)) {
        if (cansee(mtmp.mx, mtmp.my)
            && (mdistu(mtmp) <= BOLT_LIM * BOLT_LIM)
            && await fightm(mtmp))
            return false; /* mon might have died */
    }
    await dochugw(mtmp, true);
    return false;
}

// src/mon.c:947 minliquid(), including lava and the dry-land eel arm.
export async function minliquid(mtmp) {
    let res;

    /* set up flag for mondead() and xkilled() */
    (game.iflags ||= {}).sad_feeling = !!(mtmp.mtame && !canseemon(mtmp));
    res = await minliquid_core(mtmp);
    /* always clear the flag */
    game.iflags.sad_feeling = false;
    return res;
}

// src/mon.c:961 minliquid_core(); guts of minliquid()
async function minliquid_core(mtmp) {
    let inpool, inlava, infountain;
    const waterwall = is_waterwall(mtmp.mx, mtmp.my);

    /* [ceiling clingers are handled below] */
    inpool = (is_pool(mtmp.mx, mtmp.my)
              && (!(is_flyer(mtmp.data) || is_floater(mtmp.data))
                  /* there's no "above the surface" on the plane of water */
                  || Is_waterlevel(game.u.uz)));
    inlava = (is_lava(mtmp.mx, mtmp.my)
              && !(is_flyer(mtmp.data) || is_floater(mtmp.data)));
    infountain = IS_FOUNTAIN(game.level.at(mtmp.mx, mtmp.my).typ);

    /* Flying and levitation keeps our steed out of the liquid
       (but not water-walking or swimming; note: if hero is in a
       water location on the Plane of Water, flight and levitating
       are blocked so this (Flying || Levitation) test fails there
       and steed will be subject to water effects, as intended) */
    if (mtmp === game.u.usteed && (Flying() || Levitation()) && !waterwall)
        return 0;

    /* Gremlin multiplying won't go on forever since the hit points
     * keep going down, and when it gets to 1 hit point the clone
     * function will fail.
     */
    if (mtmp.data === game.mons[PMNAMES.PM_GREMLIN] && (inpool || infountain) && rn2(3)) {
        if (await split_mon(mtmp, null))
            await dryup(mtmp.mx, mtmp.my, false);
        if (inpool)
            await water_damage_chain(mtmp.minvent, false);
        return 0;
    } else if (mtmp.data === game.mons[PMNAMES.PM_IRON_GOLEM] && inpool && !rn2(5)) {
        const dam = d(2, 6);

        if (cansee(mtmp.mx, mtmp.my))
            await pline_mon(mtmp, `${Monnam(mtmp)} rusts.`);
        mtmp.mhp -= dam;
        if (mtmp.mhpmax > dam)
            mtmp.mhpmax -= dam;
        if (DEADMONSTER(mtmp)) {
            await mondied(mtmp);
            if (DEADMONSTER(mtmp))
                return 1;
        }
        await water_damage_chain(mtmp.minvent, false);
        return 0;
    }

    if (inlava) {
        /*
         * Lava effects much as water effects. Lava likers are able to
         * protect their stuff. Fire resistant monsters can only protect
         * themselves  --ALI
         */
        if (!is_clinger(mtmp.data) && !likes_lava(mtmp.data)) {
            /* not fair...?  hero doesn't automatically teleport away
               from lava, just from water */
            if (can_teleport(mtmp.data) && !(await tele_restrict(mtmp))) {
                if (await rloc(mtmp, RLOC_MSG))
                    return 0;
            }
            if (!resists_fire(mtmp)) {
                if (cansee(mtmp.mx, mtmp.my)) {
                    const dummy = mtmp.data.mattk[0];
                    const how = on_fire(mtmp.data, dummy);

                    await pline_mon(mtmp, `${Monnam(mtmp)} ${
                          how === 'boiling' ? 'boils away'
                             : how === 'melting' ? 'melts away'
                                : 'burns to a crisp'}.`);
                }
                /* unlike fire -> melt ice -> pool, there's no way for the
                   hero to create lava beneath a monster, so the !mon_moving
                   case is not expected to happen (and we haven't made a
                   player-against-monster variation of the message above) */
                if (game.context?.mon_moving)
                    await mondead(mtmp); /* no corpse */
                else
                    await xkilled(mtmp, XKILL_NOMSG);
            } else {
                mtmp.mhp -= 1;
                if (DEADMONSTER(mtmp)) {
                    if (cansee(mtmp.mx, mtmp.my))
                        await pline_mon(mtmp, `${Monnam(mtmp)} surrenders to the fire.`);
                    await mondead(mtmp); /* no corpse */
                } else if (cansee(mtmp.mx, mtmp.my)) {
                    await pline_mon(mtmp, `${Monnam(mtmp)} burns slightly.`);
                }
            }
            if (!DEADMONSTER(mtmp)) {
                if (m_in_air(mtmp)) {
                    ; /* vampshifter in wolf form can revert to vampire lord
                       * and become a flyer so not need to teleport */
                } else if (likes_lava(mtmp.data)) {
                    ; /* likes_lava case is hypothetical */
                } else {
                    await fire_damage_chain(mtmp.minvent, false, false,
                                            mtmp.mx, mtmp.my);
                    if (!(await rloc(mtmp, RLOC_MSG)))
                        await deal_with_overcrowding(mtmp);
                }
                return 0;
            }
            return 1;
        }
    } else if (inpool || waterwall) {
        /* Most monsters drown in pools.  flooreffects() will take care of
         * water damage to dead monsters' inventory, but survivors need to
         * be handled here.  Swimmers are able to protect their stuff...
         */
        if ((waterwall || !is_clinger(mtmp.data))
            && !cant_drown(mtmp.data)) {
            /* like hero with teleport intrinsic or spell, teleport away
               if possible */
            if (can_teleport(mtmp.data) && !(await tele_restrict(mtmp))) {
                if (await rloc(mtmp, RLOC_MSG))
                    return 0;
            }
            if (cansee(mtmp.mx, mtmp.my)) {
                if (game.context?.mon_moving)
                    await pline_mon(mtmp, `${Monnam(mtmp)} drowns.`);
                else
                    /* hero used fire to melt ice that monster was on */
                    await You(`drown ${mon_nam(mtmp)}.`);
            }
            if (engulfing_u(mtmp)) {
                /* This can happen after a purple worm plucks you off a
                   flying steed while you are over water. */
                await pline(`${Monnam(mtmp)} sinks as ${hliquid('water')} rushes in and flushes you out.`);
            }
            if (game.context?.mon_moving)
                await mondied(mtmp); /* ok to leave corpse despite water */
            else
                await xkilled(mtmp, XKILL_NOMSG);
            if (!DEADMONSTER(mtmp)) {
                if (m_in_air(mtmp)) {
                    ; /* vampshifter in wolf form can revert to vampire lord
                       * and become a flyer so not need to teleport */
                } else {
                    await water_damage_chain(mtmp.minvent, false);
                    if (!(await rloc(mtmp, RLOC_NOMSG)))
                        await deal_with_overcrowding(mtmp);
                }
                return 0;
            }
            return 1;
        }
    } else {
        /* but eels have a difficult time outside */
        if (mtmp.data.mlet === MONSYMS.S_EEL && !Is_waterlevel(game.u.uz)
            && !breathless(mtmp.data)) {
            /* as mhp gets lower, the rate of further loss slows down */
            if (mtmp.mhp > 1 && rn2(mtmp.mhp) > rn2(8))
                mtmp.mhp--;
            await monflee(mtmp, 2, false, false);
        }
    }
    return 0;
}

import { dochugw } from './monmove.js';
import { fightm } from './mhitm.js';

// include/you.h:560 m_next2u() — distu((m)->mx, (m)->my) <= 2.
// Its C home is you.h; kept here because restrap() below is its only user so
// far and js/mon.js already exports mdistu's twin.
export const m_next2u = (mtmp) => mdistu(mtmp) <= 2;

// src/mon.c:961 restrap() — a hider that is not being watched hides again.
//
// The rn2(3) is FOURTH in the OR chain, after mcan, M_AP_TYPE and cansee, so
// it is reached only for a hider the hero cannot currently see. That ordering
// is the whole draw behaviour: put the roll earlier and every hider burns a
// draw every turn.
//
// Called from movemon_singlemon before the monster moves; returning TRUE means
// the monster spent its turn hiding and does not act.
export function restrap(mtmp) {
    let t;

    if (mtmp.mcan || M_AP_TYPE(mtmp) || cansee(mtmp.mx, mtmp.my)
        || rn2(3) || mtmp === game.u?.ustuck
        /* can't hide while trapped except in pits */
        || (mtmp.mtrapped && (t = t_at(mtmp.mx, mtmp.my))
            && !is_pit(t.ttyp))
        /* can't hide on ceiling if there isn't one */
        || (ceiling_hider(mtmp.data) && !has_ceiling(game.u?.uz))
        /* won't hide when adjacent to hero */
        || (sensemon(mtmp) && m_next2u(mtmp)))
        return false;

    if (mtmp.data.mlet === MONSYMS.S_MIMIC) {
        if (mtmp.msleeping || mtmp.mfrozen) {
            /*
             * The mimic needs to be awake to disguise itself
             * as something else.
             */
            return false;
        }
        set_mimic_sym(mtmp);
        return true;
    } else if (game.level?.at?.(mtmp.mx, mtmp.my)?.typ === ROOM) {
        mtmp.mundetected = 1;
        return true;
    }

    return false;
}

// src/mon.c:2140 mfndpos() — the squares a monster may move to.
//
// Draws NOTHING, but it decides `cnt`, and dog_move()'s and m_move()'s
// tie-breaks are rn2(++chcnt) and rn2(4 * (cnt - j)) over exactly this set. One
// extra or missing candidate square therefore changes the stream.
//
// The exotic branches — poison-gas regions, water walls, long-worm crossings,
// displacement, sanctuary, garlic — are guarded by predicates that no public
// session reaches on an ordinary early level. They are marked with
// note_unported_mon() where they would matter rather than silently dropped, so
// a session that does reach one shows up in game.unported instead of quietly
// diverging.
// src/mon.c:2130 m_in_air() — is this monster off the ground right now?
//
// mfndpos() reads it twice, for poolok and lavaok, and a flyer that cannot swim
// is exactly the case the port was getting wrong: without this, water and lava
// squares were dropped from the candidate list, so cnt came out short and the
// rn2(4 * (cnt - j)) inside m_move() drew the wrong bound.
export function m_in_air(mtmp) {
    return is_flyer(mtmp.data)
        || is_floater(mtmp.data)
        || (is_clinger(mtmp.data) && has_ceiling(game.u?.uz) && mtmp.mundetected);
}

export function mfndpos(mon, data, flag) {
    const mdat = mon.data;
    const map = game.level;
    const x = mon.mx, y = mon.my;
    const nowtyp = map.at(x, y)?.typ;
    let cnt = 0;

    data.poss = [];
    data.info = [];

    const nodiag = NODIAG(mdat);
    let wantpool = (mdat.mlet === MONSYMS.S_EEL);
    const poolok = ((!Is_waterlevel(game.u?.uz) && m_in_air(mon))
                    || (is_swimmer(mdat) && !wantpool));
    let lavaok = (m_in_air(mon) || likes_lava(mdat));
    if (mdat.pmidx === PMNAMES.PM_FLOATING_EYE)  /* prefers to avoid heat */
        lavaok = false;
    let rockok = false, treeok = false, mw_tmp;
    let thrudoor = ((flag & (ALLOW_WALL | BUSTDOOR)) !== 0);
    const poisongas_ok = m_poisongas_ok(mon) === M_POISONGAS_OK;
    let gas_reg = visible_region_at(x, y);
    const in_poisongas = !!gas_reg && gas_reg.glyph_cmap === cmap_names.S_poisoncloud;

    if (flag & ALLOW_DIG) {
        /* need to be specific about what can currently be dug */
        if (!needspick(mdat)) {
            rockok = treeok = true;
        } else if ((mw_tmp = MON_WEP(mon)) && mw_tmp.cursed
                   && mon.weapon_check === NO_WEAPON_WANTED) {
            rockok = is_pick(mw_tmp);
            treeok = is_axe(mw_tmp);
        } else {
            rockok = !!(m_carrying(mon, ONAMES.PICK_AXE)
                        || (m_carrying(mon, ONAMES.DWARVISH_MATTOCK)
                            && !which_armor(mon, W_ARMS)));
            treeok = !!(m_carrying(mon, ONAMES.AXE)
                        || (m_carrying(mon, ONAMES.BATTLE_AXE)
                            && !which_armor(mon, W_ARMS)));
        }
        if (rockok || treeok)
            thrudoor = true;
    }

    for (;;) {                                  /* nexttry: */
        if (mon.mconf) {
            flag |= ALLOW_ALL;
            flag &= ~NOTONL;
        }
        if (!mon.mcansee)
            flag |= ALLOW_SSM;

        const maxx = Math.min(x + 1, COLNO - 1);
        const maxy = Math.min(y + 1, ROWNO - 1);

        for (let nx = Math.max(1, x - 1); nx <= maxx; nx++)
            for (let ny = Math.max(0, y - 1); ny <= maxy; ny++) {
                if (nx === x && ny === y)
                    continue;
                const loc = map.at(nx, ny);
                if (!loc) continue;
                const ntyp = loc.typ;

                if (IS_OBSTRUCTED(ntyp)
                    && !((flag & ALLOW_WALL) && may_passwall(nx, ny))
                    && !((IS_TREE(ntyp) ? treeok : rockok) && may_dig(nx, ny)))
                    continue;
                /* src/mon.c:2218 — intelligent peacefuls will not dig
                   through a shop or temple wall to get somewhere, unless they
                   are already inside one. */
                if (IS_OBSTRUCTED(ntyp) && rockok
                    && !mindless(mon.data) && (mon.mpeaceful || mon.mtame)
                    && (in_rooms(nx, ny, TEMPLE) || in_rooms(nx, ny, SHOPBASE))
                    && !(in_rooms(x, y, TEMPLE) || in_rooms(x, y, SHOPBASE)))
                    continue;
                if (IS_WATERWALL(ntyp) && !is_swimmer(mdat))
                    continue;
                /* src/mon.c:2227 — KMH: iron bars. Rusting and corroding
                   attacks get through ordinary bars but not non-diggable
                   ones, so those reject the square even with ALLOW_BARS. */
                if (ntyp === IRONBARS
                    && (!(flag & ALLOW_BARS)
                        || ((loc.wall_info & W_NONDIGGABLE)
                            && (dmgtype(mdat, ATTKS.AD_RUST)
                                || dmgtype(mdat, ATTKS.AD_CORR)))))
                    continue;
                if (IS_DOOR(ntyp)
                    /* an amorphous creature can only move under or through a
                       closed door when it does not currently have the hero
                       engulfed */
                    && !((amorphous(mdat) || can_fog(mon)) && !engulfing_u(mon))
                    && (((loc.doormask & D_CLOSED) && !(flag & OPENDOOR))
                        || ((loc.doormask & D_LOCKED) && !(flag & UNLOCKDOOR)))
                    && !thrudoor)
                    continue;

                // src/mon.c:2240, avoid entering poison gas from outside it.
                if (!poisongas_ok && !in_poisongas
                    && (gas_reg = visible_region_at(nx, ny))
                    && gas_reg.glyph_cmap === cmap_names.S_poisoncloud)
                    continue;

                /* first diagonal checks (tight squeezes handled below) */
                const here = map.at(x, y);
                if (nx !== x && ny !== y
                    && (nodiag
                        || (IS_DOOR(nowtyp) && (here.doormask & ~D_BROKEN))
                        || (IS_DOOR(ntyp) && (loc.doormask & ~D_BROKEN))
                        /* no diagonal in or out of a doorway on the Rogue
                           level, where the display is the 1980 original */
                        || ((IS_DOOR(nowtyp) || IS_DOOR(ntyp))
                            && Is_rogue_level())
                        /* mustn't pass between adjacent long worm segments,
                           but can attack that way */
                        || (m_at(x, ny) && m_at(nx, y)
                            && worm_cross(x, y, nx, ny) && !m_at(nx, ny)
                            && (nx !== game.u.ux || ny !== game.u.uy))))
                    continue;

                if ((!lavaok || !(flag & ALLOW_WALL)) && ntyp === LAVAWALL)
                    continue;

                if ((poolok || is_pool(nx, ny) === wantpool)
                    && (lavaok || !is_lava(nx, ny))) {
                    let info = 0;

                    /* src/mon.c:2277 — Displacement moves the square the
                       scare check is made on, as long as the hero is visible
                       to this monster. Not modelled, so dispx/dispy are nx/ny. */
                    /* src/mon.c:2264 — with Displacement the monster tests
                       the square it BELIEVES the hero occupies against the
                       hero's real one, so scary checks read u.ux/u.uy. */
                    const monseeu = (mon.mcansee
                                     && (!game.u.uprops?.INVIS || perceives(mdat)));
                    let dispx = nx, dispy = ny;
                    if (game.u.uprops?.DISPLACED && monseeu
                        && mon.mux === nx && mon.muy === ny) {
                        dispx = game.u.ux;
                        dispy = game.u.uy;
                    }

                    /* src/mon.c:2278 — a scary square (Elbereth, a scroll of
                       scare monster) is rejected unless the monster ignores
                       them. No draw; it just removes a candidate. */
                    if (onscary(dispx, dispy, mon)) {
                        if (!(flag & ALLOW_SSM))
                            continue;
                        info |= ALLOW_SSM;
                    }

                    if (nx === game.u.ux && ny === game.u.uy) {
                        mon.mux = game.u.ux;
                        mon.muy = game.u.uy;
                        if (!(flag & ALLOW_U))
                            continue;
                        info |= ALLOW_U;
                    } else if (nx === mon.mux && ny === mon.muy) {
                        if (!(flag & ALLOW_U))
                            continue;
                        info |= ALLOW_U;
                    } else {
                        const mtmp2 = m_at(nx, ny);
                        if (mtmp2) {
                            const mmflag = flag | mm_aggression(mon, mtmp2);

                            if (mmflag & ALLOW_M) {
                                info |= ALLOW_M;
                                if (mtmp2.mtame) {
                                    if (!(mmflag & ALLOW_TM))
                                        continue;
                                    info |= ALLOW_TM;
                                }
                            } else {
                                flag &= ~ALLOW_MDISP; /* depends on defender */
                                const mmflag2 = flag | mm_displacement(mon, mtmp2);
                                if (!(mmflag2 & ALLOW_MDISP))
                                    continue;
                                info |= ALLOW_MDISP;
                            }
                        }
                    }

                    /* src/mon.c:2318 — ALLOW_SANCT only prevents MOVEMENT
                       into a temple, not attack, which is why it sits in the
                       else arm of the hero test. */
                    if (!(nx === game.u.ux && ny === game.u.uy)
                        && !(nx === mon.mux && ny === mon.muy)) {
                        if (game.level?.flags?.has_temple
                            && in_rooms(nx, ny, TEMPLE)
                            && !in_rooms(x, y, TEMPLE)
                            && in_your_sanctuary(null, nx, ny)) {
                            if (!(flag & ALLOW_SANCT))
                                continue;
                            info |= ALLOW_SANCT;
                        }
                    }

                    /* src/mon.c:2326 — C reads OBJ_AT once into `checkobj`
                       and gates both object tests on it. */
                    const checkobj = objects_here(nx, ny);

                    if (checkobj && sobj_at(ONAMES.CLOVE_OF_GARLIC, nx, ny)) {
                        if (flag & NOGARLIC)
                            continue;
                        info |= NOGARLIC;
                    }
                    if (checkobj && sobj_at(ONAMES.BOULDER, nx, ny)) {
                        if (!(flag & ALLOW_ROCK))
                            continue;
                        info |= ALLOW_ROCK;
                    }

                    /* src/mon.c:2338 — avoid standing in the hero's line;
                       reuses the monseeu computed above, as C does. */
                    if (monseeu && monlineu(mon, nx, ny)) {
                        if (flag & NOTONL)
                            continue;
                        info |= NOTONL;
                    }

                    /* diagonal tight squeeze — all THREE tests must hold.
                       Omitting cant_squeeze_thru() blocked every diagonal
                       between two walls, which cost real candidate squares:
                       seed8000 had cnt 5 where C had 8. */
                    if (nx !== x && ny !== y
                        && bad_rock(mdat, x, ny) && bad_rock(mdat, nx, y)
                        && cant_squeeze_thru(mon))
                        continue;

                    /* src/mon.c:2347 — a monster avoids a trap type it is
                       familiar with. Pets get ALLOW_TRAPS and dogmove.c does
                       the deciding instead. A HARMLESS trap is neither avoided
                       nor marked, which is the part that matters here: marking
                       it unconditionally set ALLOW_TRAPS on squares C leaves
                       clear, and m_move reads info[] to choose. */
                    const ttmp = t_at(nx, ny);
                    if (ttmp) {
                        if (ttmp.ttyp >= TRAPNUM || ttmp.ttyp === 0) {
                            /* impossible("A monster looked at a very strange
                               trap of type %d.") -- and then continues. */
                            continue;
                        }
                        /* a fixed-destination teleport trap the hero has used
                           is a route, not a hazard */
                        if (fixed_tele_trap(ttmp) && hastrack(nx, ny)) {
                            info |= ALLOW_TRAPS;
                        } else if (!m_harmless_trap(mon, ttmp)) {
                            if (!(flag & ALLOW_TRAPS)
                                && mon_knows_traps(mon, ttmp.ttyp))
                                continue;
                            info |= ALLOW_TRAPS;
                        }
                    }

                    data.poss[cnt] = { x: nx, y: ny };
                    data.info[cnt] = info;
                    cnt++;
                }
            }

        /* eels prefer water, but crawl over land when there is none nearby */
        if (!cnt && wantpool && !is_pool(x, y)) {
            wantpool = false;
            continue;
        }
        break;
    }

    data.cnt = cnt;
    return cnt;
}

// include/rm.h:500 OBJ_AT() — is there anything on this square?
function objects_here(x, y) {
    return (game.level?.objects || []).some(o => o.ox === x && o.oy === y);
}

// src/mon.c:2055 monlineu() — is <nx,ny> in a straight line from where this
// monster THINKS the hero is? Note it uses mux/muy, the remembered position,
// not the real one.
function monlineu(mon, nx, ny) {
    return online2(nx, ny, mon.mux, mon.muy);
}

/* src/mon.c m_at() */
export function m_at(x, y) {
    /* src/rm.h level.monsters[][] — C reads the GRID, not the fmon chain,
       and the grid holds a long worm at every one of its tail squares as
       well as at its head. Scanning the chain by mx/my finds only the head,
       so mfndpos saw tail squares as free and offered a monster more
       candidate positions than C does. */
    const m = game.level?.monAt?.get(`${x},${y}`);
    return (m && m.mhp > 0) ? m : null;
}

/* src/trap.c t_at() */
export function t_at(x, y) {
    return (game.level?.traps || []).find(t => t.tx === x && t.ty === y) || null;
}


// src/mon.c healmon() — heal a monster, raising mhpmax only past `overheal`.
export function healmon(mtmp, amt, overheal) {
    const oldhp = mtmp.mhp;

    if (mtmp.mhp + amt > mtmp.mhpmax + overheal) {
        mtmp.mhpmax += overheal;
        mtmp.mhp = mtmp.mhpmax;
    } else {
        mtmp.mhp += amt;
        if (mtmp.mhp > mtmp.mhpmax)
            mtmp.mhpmax = mtmp.mhp;
    }
    return mtmp.mhp - oldhp;
}

// src/mon.c:1656 meatcorpse() — for purple worms and other voracious monsters
export async function meatcorpse(mtmp) {
    const original_ptr = game.mons[mtmp.mnum];
    let ptr;
    const x = mtmp.mx, y = mtmp.my;

    /* if a pet, eating is handled separately, in dog.c */
    if (mtmp.mtame)
        return 0;

    /* skips past any globs */
    for (let otmp = sobj_at(ONAMES.CORPSE, x, y); otmp;
         /* won't get back here if otmp is split or gets used up */
         otmp = nxtobj(otmp, ONAMES.CORPSE, true)) {

        const corpsepm = game.mons[otmp.corpsenm];
        /* skip some corpses */
        if (vegan(corpsepm) /* ignore veggy corpse even if omnivorous */
            /* don't eat harmful corpses */
            || (flesh_petrifies(corpsepm) && !resists_ston(mtmp)))
            continue;
        if (is_rider(corpsepm)) {
            const revived_it = await revive_corpse(otmp);

            newsym(x, y); /* corpse is gone; mtmp might be too so do this now
                             since we're bypassing the bottom of the loop */
            if (!revived_it)
                continue; /* revival failed? if so, corpse is gone */
            /* Successful Rider revival; unlike skipped corpses, don't
               just move on to next corpse as if nothing has happened. */
            break;
        }

        if (otmp.quan > 1)
            otmp = splitobj(otmp, 1);

        if (cansee(x, y) && canseemon(mtmp)) {
            /* call distant_name() for its possible side-effects even if
               the result won't be printed */
            const otmpname = distant_name(otmp, doname);

            if (game.flags.verbose)
                await pline_mon(mtmp, `${Monnam(mtmp)} eats ${otmpname}!`);
        } else {
            /* Soundeffect(se_masticating_sound, 50); */
            if (game.flags.verbose)
                await You_hear('a masticating sound.');
        }

        await m_consume_obj(mtmp, otmp);
        /* in case it polymorphed or died */
        ptr = DEADMONSTER(mtmp) ? null : game.mons[mtmp.mnum];
        if (ptr !== original_ptr)
            return !ptr ? 2 : 1;

        /* Engulf & devour is instant, so don't set meating */
        if (mtmp.minvis)
            newsym(x, y);

        return 1;
    }
    return 0;
}

// src/mon.c:1726 mon_give_prop(); give an intrinsic to a monster
export function mon_give_prop(mtmp, prop, msgbox) {
    let msg = null;
    let intrinsic = 0; /* MR_* constant */

    /* Pets don't have all the fields that the hero does, so they can't get
       all the same intrinsics.  If it happens to choose strength gain or
       teleport control or whatever, ignore it. */
    switch (prop) {
    case FIRE_RES:
        msg = '%s shivers slightly.';
        break;
    case COLD_RES:
        msg = '%s looks quite warm.';
        break;
    case SLEEP_RES:
        msg = '%s looks wide awake.';
        break;
    case DISINT_RES:
        msg = '%s looks very firm.';
        break;
    case SHOCK_RES:
        msg = '%s crackles with static electricity.';
        break;
    case POISON_RES:
        msg = '%s looks healthy.';
        break;
    default:
        return; /* can't give it */
    }
    intrinsic = res_to_mr(prop);

    /* Don't give message if it already had this property intrinsically, but
       still do grant the intrinsic if it only had it from mresists.
       Do print the message if it only had this property extrinsically, which
       is why mon_resistancebits isn't used here. */
    if ((mtmp.data.mresists | (mtmp.mintrinsics | 0)) & intrinsic)
        msg = null;

    if (intrinsic)
        mtmp.mintrinsics = (mtmp.mintrinsics | 0) | intrinsic;

    if (canseemon(mtmp) && msg)
        msgbox.v = msg.replace('%s', Monnam(mtmp)); /* pline_mon(mtmp, msg, Monnam(mtmp)) */
}

// src/mon.c:1778 mon_givit(); Maybe give an intrinsic to monster from
// eating corpse that confers it.
export async function mon_givit(mtmp, ptr) {
    const prop = corpse_intrinsic(ptr);
    const vis = canseemon(mtmp);

    if (DEADMONSTER(mtmp))
        return;

    if (ptr === game.mons[PMNAMES.PM_STALKER]) {
        /*
         * Invisible stalker isn't flagged as conferring invisibility
         * so prop is 0.  For hero, eating a stalker corpse confers
         * temporary invisibility if hero is visible.  When already
         * invisible, if confers permanent invisibility and also
         * permanent see invisible.  For monsters, only permanent
         * invisibility is possible; temporary invisibility and see
         * invisible aren't implemented for them.
         *
         * A monster being invisible gains no benefit against other
         * monsters, and an invisible pet when hero can't see invisible
         * is a nuisance at best, so this is probably detrimental.
         * Players will just have to live with it if they want to be
         * able to have pets gain intrinsics from eating corpses.
         */
        if (!mtmp.perminvis || mtmp.invis_blkd) {
            const mtmpbuf = Monnam(mtmp);

            mon_set_minvis(mtmp, false);
            if (vis)
                await pline_mon(mtmp, `${mtmpbuf} ${
                      !canspotmon(mtmp) ? 'vanishes'
                      : mtmp.invis_blkd ? 'seems to flicker'
                        : 'becomes invisible'}.`);
        }
        mtmp.mstun = 1; /* no timeout but will eventually wear off */
        return;
    }

    if (prop === 0)
        return; /* no intrinsic from this corpse */

    if (!should_givit(prop, ptr))
        return; /* failed die roll */

    const msgbox = { v: null };
    mon_give_prop(mtmp, prop, msgbox);
    if (msgbox.v)
        await pline_mon(mtmp, msgbox.v);
}

// src/muse.c:2872 mcureblindness(), used by monster food effects.
export async function mcureblindness(mon, verbose) {
    if (!mon.mcansee) {
        mon.mcansee = 1;
        mon.mblinded = 0;
        if (verbose && haseyes(mon.data))
            await pline_mon(mon, `${Monnam(mon)} can see again.`);
    }
}

// src/mon.c m_consume_obj(): the monster swallows otmp.
//
// Wraith growth, polyfood, and ordinary corpse resistance conveyance are
// implemented. The remaining special food effects stay explicitly recorded.
// src/mon.c:1354 meatbox(); contents of eaten containers become engulfed or
// dropped onto the floor; this is arbitrary, but otherwise g-cubes are too
// powerful
async function meatbox(mon, otmp) {
    const engulf_contents = (mon.data === game.mons[PMNAMES.PM_GELATINOUS_CUBE]);
    const x = mon.mx, y = mon.my;
    let cobj;

    if (!Has_contents(otmp) || !isok(x, y))
        return;

    if (!engulf_contents && cansee(x, y)) {
        await pline(`${s_suffix(The(distant_name(otmp, xname)))} contents spill out onto the ${
              surface(x, y)}.`);
    }
    while ((cobj = (otmp.cobj && otmp.cobj[0])) != null) {
        obj_extract_self(cobj);
        if (otmp.otyp === ONAMES.ICE_BOX)
            await removed_from_icebox(cobj);
        if (engulf_contents) {
            await mpickobj(mon, cobj);
        } else {
            if (!(await flooreffects(cobj, x, y, '')))
                await place_object(cobj, x, y);
        }
    }
}

// src/mon.c:1392 m_consume_obj(); Monster mtmp consumes an object.
// Monster may die, polymorph, grow up, heal, etc; meating is not changed.
// Object is extracted from any linked list and freed.
export async function m_consume_obj(mtmp, otmp) {
    const ispet = mtmp.mtame;

    /* non-pet: Heal up to the object's weight in hp */
    if (!ispet && mtmp.mhp < mtmp.mhpmax) {
        healmon(mtmp, game.objects[otmp.otyp].oc_weight, 0);
    }
    if (Has_contents(otmp))
        await meatbox(mtmp, otmp);
    if (otmp === game.u.uball) {
        unpunish();
        delobj(otmp);
    } else if (otmp === game.u.uchain) {
        unpunish(); /* frees uchain */
    } else {
        let deadmimic, slimer;
        let poly, grow, heal, eyes, mstone;
        const vis = canseemon(mtmp);
        const corpsenm = (otmp.otyp === ONAMES.CORPSE ? otmp.corpsenm : NON_PM);

        deadmimic = (otmp.otyp === ONAMES.CORPSE && (corpsenm === PMNAMES.PM_SMALL_MIMIC
                                                    || corpsenm === PMNAMES.PM_LARGE_MIMIC
                                                    || corpsenm === PMNAMES.PM_GIANT_MIMIC));
        slimer = (otmp.otyp === ONAMES.GLOB_OF_GREEN_SLIME);
        poly = polyfood(otmp);
        grow = mlevelgain(otmp);
        heal = mhealup(otmp);
        eyes = (otmp.otyp === ONAMES.CARROT);
        mstone = mstoning(otmp);
        delobj(otmp); /* munch */
        if (poly || slimer) {
            const ptr = slimer ? game.mons[PMNAMES.PM_GREEN_SLIME] : null;

            await newcham(mtmp, ptr, vis ? NC_SHOW_MSG : NO_NC_FLAGS);
        }
        if (grow) {
            if ((ispet && mtmp.m_lev < mtmp.data.mlevel + 15)
                || !ispet)
                await grow_up(mtmp, null);
        }
        if (mstone) {
            if (poly_when_stoned(mtmp.data)) {
                await mon_to_stone(mtmp);
            } else if (!resists_ston(mtmp)) {
                if (vis)
                    await pline_mon(mtmp, `${Monnam(mtmp)} turns to stone!`);
                await monstone(mtmp);
            }
        }
        if (heal)
            healmon(mtmp, mtmp.mhpmax, 0);
        if ((eyes || heal) && !mtmp.mcansee)
            await mcureblindness(mtmp, canseemon(mtmp));
        if (ispet && deadmimic)
            await quickmimic(mtmp);
        /* otmp->otyp is read after delobj() in the C; the value is intact */
        if (otmp.otyp === ONAMES.EGG && corpsenm === PMNAMES.PM_PYROLISK)
            await explode(mtmp.mx, mtmp.my, -11, d(3, 6), 0, EXPL_FIERY);
        if (corpsenm !== NON_PM)
            await mon_givit(mtmp, game.mons[corpsenm]);
    }
}

// src/mon.c:3760 mon_to_stone(); changes the monster into a stone monster
// of the same type; this should only be called when poly_when_stoned() is
// true
export async function mon_to_stone(mtmp) {
    if (mtmp.data.mlet === MONSYMS.S_GOLEM) {
        /* it's a golem, and not a stone golem */
        if (canseemon(mtmp))
            await pline_mon(mtmp, `${Monnam(mtmp)} solidifies...`);
        if (await newcham(mtmp, game.mons[PMNAMES.PM_STONE_GOLEM], NO_NC_FLAGS)) {
            if (canseemon(mtmp))
                await pline(`Now it's ${an(pmname(mtmp.data, Mgender(mtmp)))}.`);
        } else {
            if (canseemon(mtmp))
                await pline('... and returns to normal.');
        }
    } else {
        /* impossible("Can't polystone %s!", a_monnam(mtmp)) */
    }
}

// src/invent.c:1430 delobj(), delete normally; unpaid objects stay on the bill.
export function delobj(obj) {
    return delobj_core(obj, false);
}

// src/invent.c:1438 delobj_core(), force bypasses resistance for Rider revival.
// Protected types return without RNG; other unforced removals draw rn2(100).
export function delobj_core(obj, force) {
    /* obj_resists(obj,0,0) protects the Amulet, the invocation tools,
       and Rider corpses */
    if (!force && obj_resists(obj, 0, 0)) {
        obj.in_use = 0; /* in case caller has set this to 1 */
        return;
    }
    const update_map = (obj.where === OBJ_FLOOR);
    const pending = obj_extract_self(obj);
    return pending ? pending.then(finish) : finish();

    function finish() {
        const objs = game.level?.objects;
        if (objs) {
            const i = objs.indexOf(obj);
            if (i >= 0) objs.splice(i, 1);
        }
        if (update_map) { /* floor object's coordinates are always up to date */
            maybe_unhide_at(obj.ox, obj.oy);
            newsym(obj.ox, obj.oy);
        }
        return obfree(obj);
    }
}

// src/mon.c:1463 meatmetal() — a rock mole or similar eats the topmost metal
// object it is standing on.
export async function meatmetal(mtmp) {
    let otmpname;
    const vis = canseemon(mtmp);

    /* If a pet, eating is handled separately, in dog.c */
    if (mtmp.mtame)
        return 0;

    /* Eats topmost metal object if it is there */
    for (let otmp = game.level.objectAt(mtmp.mx, mtmp.my); otmp; otmp = otmp.nexthere) {
        /* Don't eat indigestible/choking/inappropriate objects */
        if ((game.mons[mtmp.mnum].pmidx === PMNAMES.PM_RUST_MONSTER
             && !is_rustprone(otmp))
            || (otmp.otyp === ONAMES.AMULET_OF_STRANGULATION
                || otmp.otyp === ONAMES.RIN_SLOW_DIGESTION)
            || (otmp.opoisoned && !resists_poison(mtmp)))
            continue;
        if (is_metallic(otmp) && !obj_resists(otmp, 5, 95)
            && touch_artifact_mon(otmp, mtmp)) {
            if (game.mons[mtmp.mnum].pmidx === PMNAMES.PM_RUST_MONSTER
                && otmp.oerodeproof) {
                if (vis) {
                    /* call distant_name() for its side-effects even when
                       !verbose so won't be printed */
                    otmpname = distant_name(otmp, doname);
                    if (game.flags.verbose)
                        await pline_mon(mtmp, `${Monnam(mtmp)} eats ${otmpname}!`);
                }
                /* The object's rustproofing is gone now */
                otmp.oerodeproof = 0;
                mtmp.mstun = 1;
                if (vis) {
                    /* (see above; format even if it won't be printed) */
                    otmpname = distant_name(otmp, doname);
                    if (game.flags.verbose)
                        await pline_mon(mtmp, `${Monnam(mtmp)} spits ${otmpname} out in disgust!`);
                }
            } else {
                if (cansee(mtmp.mx, mtmp.my)) {
                    /* (see above; format even if it won't be printed) */
                    otmpname = distant_name(otmp, doname);
                    if (game.flags.verbose)
                        await pline_mon(mtmp, `${Monnam(mtmp)} eats ${otmpname}!`);
                } else {
                    if (game.flags.verbose) {
                        /* Soundeffect(se_crunching_sound, 50); */
                        await You_hear('a crunching sound.');
                    }
                }
                mtmp.meating = Math.trunc(otmp.owt / 2) + 1;
                await m_consume_obj(mtmp, otmp);
                if (DEADMONSTER(mtmp))
                    return 2;
                /* Left behind a pile? */
                if (rnd(25) < 3)
                    mksobj_at(ONAMES.ROCK, mtmp.mx, mtmp.my, true, false);
                newsym(mtmp.mx, mtmp.my);
                return 1;
            }
        }
    }
    return 0;
}

// src/mon.c:1531 meatobj() lets a gelatinous cube devour every organic
// object in its square and carry the rest. The two obj_resists() calls on an
// ordinary meal are both significant: one decides whether to engulf it, and
// delobj() makes the second before destroying it.
export async function meatobj(mtmp) {
    if (mtmp.mtame)
        return 0;

    const original_mnum = mtmp.mnum;
    let count = 0, ecount = 0, engulf_message = '';
    for (let otmp = game.level.objectAt(mtmp.mx, mtmp.my), next; otmp; otmp = next) {
        next = otmp.nexthere;
        if (!(game.level?.objects || []).includes(otmp))
            continue;
        if (is_mines_prize(otmp) || is_soko_prize(otmp))
            continue;

        const corpsenm = otmp.corpsenm ?? NON_PM;
        const corpsepm = ismnum(corpsenm) ? game.mons[corpsenm] : null;

        /* touch sensitive items */
        if (otmp.otyp === ONAMES.CORPSE && corpsepm
            && is_rider(corpsepm)) {
            const ox = otmp.ox, oy = otmp.oy;
            const revived_it = await revive_corpse(otmp);

            newsym(ox, oy);
            /* Rider corpse isn't just inedible; can't engulf it either */
            if (!revived_it)
                continue;
            /* [should check whether revival forced 'mtmp' off the level
               and return 3 in that situation (if possible...)] */
            break;
        }

        if ((otmp.otyp === ONAMES.CORPSE && corpsepm
             && touch_petrifies(corpsepm) && !resists_ston(mtmp))
            || otmp.oclass === OCLASSES.ROCK_CLASS
            || otmp === game.u.uball || otmp === game.u.uchain
            || otmp.otyp === ONAMES.SCR_SCARE_MONSTER)
            continue;

        const is_organic = game.objects[otmp.otyp].oc_material
                           <= MATERIALS.WOOD;
        const mstoning = otmp.oclass === OCLASSES.FOOD_CLASS && corpsepm
                         && (touch_petrifies(corpsepm)
                             || corpsepm.pmidx === PMNAMES.PM_MEDUSA);
        let engulf = !is_organic;
        if (!engulf && obj_resists(otmp, 5, 95))
            engulf = true;
        if (!engulf && !touch_artifact_mon(otmp, mtmp))
            engulf = true;
        if (!engulf && (otmp.otyp === ONAMES.AMULET_OF_STRANGULATION
                        || otmp.otyp === ONAMES.RIN_SLOW_DIGESTION))
            engulf = true;
        if (!engulf && otmp.opoisoned && !resists_poison(mtmp))
            engulf = true;
        if (!engulf && mstoning && !resists_ston(mtmp))
            engulf = true;
        if (!engulf && otmp.otyp === ONAMES.GLOB_OF_GREEN_SLIME
            && !slimeproof(game.mons[mtmp.mnum]))
            engulf = true;

        if (engulf) {
            ecount++;
            const otmpname = distant_name(otmp, doname);
            if (ecount === 1)
                engulf_message = `${Monnam(mtmp)} engulfs ${otmpname}.`;
            else if (ecount === 2)
                engulf_message = `${Monnam(mtmp)} engulfs several objects.`;
            obj_extract_self(otmp);
            await mpickobj(mtmp, otmp);
        } else {
            count++;
            if (cansee(mtmp.mx, mtmp.my)) {
                const otmpname = distant_name(otmp, doname);
                if (game.flags?.verbose)
                    await pline(`${Monnam(mtmp)} eats ${otmpname}!`);
                if (otmp.oclass === OCLASSES.SCROLL_CLASS
                    && game.obj_descr?.[game.objects[otmp.otyp].oc_descr_idx]
                           ?.oc_descr === 'YUM YUM')
                    await pline(otmp.blessed ? 'Yum!' : 'Yum.');
            } else if (game.flags?.verbose) {
                await You_hear('a slurping sound.');
            }
            await m_consume_obj(mtmp, otmp);
            if (mtmp.mnum !== original_mnum || DEADMONSTER(mtmp))
                return DEADMONSTER(mtmp) ? 2 : 1;
        }

        if (mtmp.minvis)
            newsym(mtmp.mx, mtmp.my);
    }

    if (ecount > 0 && game.flags?.verbose) {
        if (cansee(mtmp.mx, mtmp.my) && engulf_message)
            await pline(engulf_message);
        else
            await You_hear(ecount === 1 ? 'a slurping sound.'
                                       : 'several slurping sounds.');
    }
    return (count > 0 || ecount > 0) ? 1 : 0;
}

// include/objclass.h:194,200 is_metallic() / is_rustprone()
const is_rustprone = (otmp) => game.objects[otmp.otyp].oc_material === MATERIALS.IRON;

/* src/mondata.c resists_poison() needs the resistance tables. */
function resists_poison(mon) {
    return !!((game.mons[mon.mnum]?.mresists ?? 0) & MFLAGS.MR_POISON);
}

/* src/artifact.c:907 touch_artifact() — the real check lives in
   js/artifact.js; imported and re-exported to keep the established path
   while this file's own callers still see a local binding. */
import { touch_artifact, touch_artifact_mon } from './artifact.js';
export { touch_artifact, touch_artifact_mon };
import { pick_nasty, mon_has_amulet, mon_has_special } from './wizard.js';
import { tt_doppel } from './topten.js';
import { rloc_to } from './teleport.js';
import { unique_corpstat } from './mondata.js';
import { is_reviver } from './mondata.js';
import { flesh_petrifies } from './mondata.js';
import { s_suffix, ordin } from './hacklib.js';
import { obj_nexto } from './mkobj.js';
import { obj_meld } from './mkobj.js';
import { pudding_merge_message } from './mkobj.js';
import { free_mgivenname } from './do_name.js';
import { oname } from './do_name.js';
import { safe_oname } from './do_name.js';
import { bury_an_obj } from './dig.js';
import { bypass_obj } from './worn.js';
import { has_mgivenname } from './const.js';
import { MGIVENNAME } from './const.js';
import { ONAME_NO_FLAGS } from './const.js';
import { is_golem } from './makemon.js';
import { STOMACH } from './const.js';
import { KILLED_BY_AN } from './const.js';
import { Mgender } from './const.js';
import { There } from './pline.js';
import { body_part, uunstick } from './polyself.js';
import { pmname } from './do_name.js';
import { losehp } from './hack.js';
import { is_waterwall, is_moat, is_pool_or_lava } from './dbridge.js';
import { can_teleport } from './mondata.js';
import { on_fire } from './mondata.js';
import { Flying } from './youprop.js';
import { Levitation } from './youprop.js';
import { split_mon } from './potion.js';
import { dryup } from './fountain.js';
import { water_damage_chain } from './trap.js';
import { fire_damage_chain } from './trap.js';
import { hliquid } from './do_name.js';
import { IS_FOUNTAIN } from './const.js';
import { corpse_intrinsic } from './eat.js';
import { should_givit } from './eat.js';
import { mon_set_minvis } from './worn.js';
import { EXPL_FIERY } from './const.js';
import { xname } from './objnam.js';
import { an } from './objnam.js';
import { removed_from_icebox } from './pickup.js';
import { flooreffects } from './do.js';
import { unpunish } from './read.js';
import { poly_when_stoned } from './mondata.js';
import { quickmimic } from './dogmove.js';
import { explode } from './explode.js';
import { ghod_hitsu } from './priest.js';
import { p_coaligned } from './priest.js';
import { del_engr_at } from './engrave.js';
import { pline_The } from './pline.js';
import { verbalize } from './pline.js';
import { is_watch } from './mondata.js';
import { quest_info, stinky_nemesis } from './questpgr.js';
import { NEUTRAL } from './const.js';
import { vtense } from './objnam.js';
import { XKILL_NOCONDUCT } from './const.js';
import { EDOG } from './const.js';
import { OBJ_BURIED } from './const.js';
import { artifact_exists } from './artifact.js';
import { accessible, mb_trapped } from './monmove.js';
import { spoteffects } from './hack.js';
import { sgn } from './hacklib.js';
import { livelog_printf } from './pline.js';
import { LL_CONDUCT } from './const.js';
import { LL_KILLEDPET } from './const.js';
import { uhis } from './mhitu.js';
import { shieldeff } from './display.js';
import { mdrop_special_objs } from './steal.js';
import { migrate_to_level } from './dog.js';
import { MIGR_RANDOM } from './const.js';
import { MON_ENDGAME_MIGR } from './const.js';
import { is_home_elemental } from './makemon.js';
import { control_mon_tele } from './teleport.js';
import { MON_OFFMAP } from './const.js';


























































































































































































/* include/mondata.h:93 polyok() */
const polyok = (ptr) => (ptr.mflags2 & MFLAGS.M2_NOPOLY) === 0;
/* gu.urole.guardnum — role table carries it as a PM index */
function guardnum_of_urole() {
    const g = game.urole?.guardnum;
    return (typeof g === 'string') ? PMNAMES[g] : (g ?? -1);
}

function leadernum_of_urole() {
    const leader = game.urole?.ldrnum;
    return (typeof leader === 'string') ? PMNAMES[leader] : (leader ?? -1);
}

// src/mon.c:5915 check_gear_next_turn() — flag the monster to reconsider its
// equipment on its next move.
//
// One line, but it is the trigger for the I_SPECIAL arm in
// movemon_singlemon() above: a monster that just picked something up sets
// this, and next turn that arm calls m_dowear() and may spend the turn
// equipping. C's comment: "this hides the details of that".
export function check_gear_next_turn(mon) {
    mon.misc_worn_check |= I_SPECIAL;
}

// src/mon.c m_carrying() — the monster's object of this type, or null.
//
// This lived in monmove.js and returned a bare {} placeholder. Every caller so
// far only tested truth, but mfndpos' dig arm reads the object itself, so the
// dummy would have been a silent wrong answer the moment it was used.
export function m_carrying(mtmp, type) {
    for (const otmp of (mtmp.minvent || []))
        if (otmp.otyp === type)
            return otmp;

    return null;
}

// include/monst.h NO_WEAPON_WANTED — see js/const.js for the full enum.
const NO_WEAPON_WANTED = 0;

// include/obj.h:213 is_blade() — a cutting weapon, dagger through saber.
// WEAPON_CLASS only, unlike is_axe and is_pick which also accept a weptool.
export const is_blade = (otmp) =>
    otmp.oclass === OCLASSES.WEAPON_CLASS
    && game.objects[otmp.otyp].oc_skill >= P_DAGGER
    && game.objects[otmp.otyp].oc_skill <= P_SABER;

// include/obj.h:217,220 is_axe() / is_pick()
export const is_pick = (otmp) => (otmp.oclass === OCLASSES.WEAPON_CLASS
                           || otmp.oclass === OCLASSES.TOOL_CLASS)
                          && game.objects[otmp.otyp].oc_skill === P_PICK_AXE;
export const is_axe  = (otmp) => (otmp.oclass === OCLASSES.WEAPON_CLASS
                           || otmp.oclass === OCLASSES.TOOL_CLASS)
                          && game.objects[otmp.otyp].oc_skill === P_AXE;

// src/hack.c:953 cant_squeeze_thru() — 0 means it CAN squeeze. A small monster
// slips between two walls diagonally; a big one does not.
function cant_squeeze_thru(mon) {
    const ptr = mon.data;

    if (passes_walls(ptr))
        return 0;
    if (bigmonst(ptr)
        && !(amorphous(ptr) || is_whirly(ptr) || noncorporeal(ptr)
             || slithy(ptr)))
        return 1;
    /* curr_mon_load() needs monster inventory; nothing carries anything yet,
       so the WT_TOOMUCH_DIAGONAL test cannot fire. */
    return 0;
}

/* include/mondata.h */


/* include/mondata.h:57 — vortices and the air elemental, by symbol not flag */

/* include/mondata.h:31 — ghosts */



// ---------------------------------------------------------------------------
// The predicates mfndpos() consults. All from include/mondata.h and
// include/rm.h; none of them draw.
// ---------------------------------------------------------------------------

// include/hack.h:1414 — only the grid bug cannot move diagonally.
function NODIAG(mdat) {
    return mdat?.pmidx === PMNAMES.PM_GRID_BUG;
}

// include/mondata.h:25
function is_swimmer(ptr) {
    return (ptr.mflags1 & MFLAGS.M1_SWIM) !== 0;
}

// include/mondata.h:190 — only these two actually like it.
function likes_lava(ptr) {
    return ptr?.pmidx === PMNAMES.PM_FIRE_ELEMENTAL
        || ptr?.pmidx === PMNAMES.PM_SALAMANDER;
}

// src/dbridge.c:48 is_pool()
export function is_pool(x, y) {
    if (!isok(x, y))
        return false;
    const ltyp = game.level.at(x, y).typ;
    // MOAT stays a pool on Juiblex's level even though is_moat is false.
    return ltyp === POOL || ltyp === MOAT || ltyp === WATER || is_moat(x, y);
}

// src/dbridge.c:65 is_lava()
export function is_lava(x, y) {
    if (!isok(x, y))
        return false;
    const lev = game.level.at(x, y);
    return lev.typ === LAVAPOOL || lev.typ === LAVAWALL
        || (lev.typ === DRAWBRIDGE_UP
            && (lev.drawbridgemask & DB_UNDER) === DB_LAVA);
}

// src/mon.c:2064 mon_allowflags() — what a monster is permitted to walk into.
// Draws nothing, but it is mfndpos()'s `flag` argument, so it decides the
// candidate set the pet's tie-break draws range over.
export function mon_allowflags(mtmp) {
    let allowflags = 0;
    const d = mtmp.data;

    const can_open = !(nohands(d) || verysmall(d));
    const haskey = (mtmp.minvent || []).some((obj) =>
        obj.otyp === ONAMES.CREDIT_CARD || obj.otyp === ONAMES.SKELETON_KEY
        || obj.otyp === ONAMES.LOCK_PICK);
    const can_unlock = (can_open && haskey) || mtmp.iswiz || is_rider(d);
    const doorbuster = is_giant(d);
    let can_tunnel = tunnels(d) && !Is_rogue_level(game.u.uz);
    if (can_tunnel && needspick(d)
        && ((!mtmp.mpeaceful || game.u.uprops?.CONFLICT)
            && dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy) <= 8))
        can_tunnel = false;

    if (mtmp.mtame)
        allowflags |= ALLOW_M | ALLOW_TRAPS | ALLOW_SANCT | ALLOW_SSM;
    else if (mtmp.mpeaceful)
        allowflags |= ALLOW_SANCT | ALLOW_SSM;
    else
        allowflags |= ALLOW_U;
    /* src/mon.c:2086 — a conflicted monster that fails to resist may
       attack the hero; the roll fires for every monster while the ring
       is worn */
    if (game.u.uprops?.CONFLICT && !resist_conflict(mtmp))
        allowflags |= ALLOW_U;

    if (mtmp.isshk) allowflags |= ALLOW_SSM;
    if (mtmp.ispriest) allowflags |= ALLOW_SSM | ALLOW_SANCT;
    if (passes_walls(d)) allowflags |= (ALLOW_ROCK | ALLOW_WALL);
    if (throws_rocks(d) || m_can_break_boulder(mtmp)) allowflags |= ALLOW_ROCK;
    if (can_tunnel) allowflags |= ALLOW_DIG;
    if (doorbuster) allowflags |= BUSTDOOR;
    if (can_open) allowflags |= OPENDOOR;
    if (can_unlock) allowflags |= UNLOCKDOOR;
    if (passes_bars(d)
        && (mtmp !== game.u.ustuck
            || unsolid(game.youmonst.data) || verysmall(game.youmonst.data)))
        allowflags |= ALLOW_BARS;
    if ((d.mflags2 & MFLAGS.M2_MINION) || is_rider(d))
        allowflags |= ALLOW_SANCT;
    if (is_unicorn(d) && !noteleport_level(mtmp))
        allowflags |= NOTONL;
    if (is_human(d) || d.pmidx === PMNAMES.PM_MINOTAUR)
        allowflags |= ALLOW_SSM;
    if ((is_undead(d) && d.mlet !== MONSYMS.S_GHOST)
        || is_vampshifter_mon(mtmp))
        allowflags |= NOGARLIC;

    return allowflags;
}

/* include/mondata.h — the body-plan predicates mon_allowflags consults. */







// src/mon.c:2428 mm_aggression() — may `magr` attack `mdef`?
export function mm_aggression(magr, mdef) {
    const mndx = magr.data?.pmidx;

    /* pets never fight each other */
    if (magr.mtame && mdef.mtame)
        return 0;

    /* purple worms eat shriekers */
    if ((mndx === PMNAMES.PM_PURPLE_WORM || mndx === PMNAMES.PM_BABY_PURPLE_WORM)
        && mdef.data?.pmidx === PMNAMES.PM_SHRIEKER)
        return ALLOW_M | ALLOW_TM;

    return mm_2way_aggression(magr, mdef) | mm_2way_aggression(mdef, magr);
}

// src/mon.c mm_2way_aggression() — the zombie-maker case is the only one that
// fires outside the Wizard's tower, and it needs zombie_form(), which is part
// of the death-drop tables rather than anything in the move loop.
function mm_2way_aggression(magr, mdef) {
    if (zombie_maker(magr) && zombie_form(mdef.data) !== NON_PM) {
        if (magr.mgenmklev && mdef.mgenmklev)
            return 0;
        return ALLOW_M | ALLOW_TM;
    }
    return 0;
}

// src/mon.c:2451 mm_displacement() — may `magr` barge past `mdef`?
export function mm_displacement(magr, mdef) {
    const pa = magr.data, pd = mdef.data;

    if (is_displacer(pa) && (!is_displacer(pd) || magr.m_lev > mdef.m_lev)
        && !(magr.mx !== mdef.mx && magr.my !== mdef.my && NODIAG(pd))
        && !mdef.mtrapped
        && (is_rider(pa) || pa.msize >= pd.msize))
        return ALLOW_MDISP;
    return 0;
}

/* include/mondata.h */

// src/mon.c:362 zombie_maker() — by CLASS, not by flag. There is no
// M3_ZOMBIFIER; reading one gave undefined and the predicate was always false.
export function zombie_maker(mon) {
    const pm = mon.data;
    if (mon.mcan) return false;
    if (pm.mlet === MONSYMS.S_ZOMBIE)
        return pm.pmidx !== PMNAMES.PM_GHOUL && pm.pmidx !== PMNAMES.PM_SKELETON;
    if (pm.mlet === MONSYMS.S_LICH)
        return true;
    return false;
}
/* zombie_form() is shared with corpse conversion in mkobj.js. */
// src/mon.c curr_mon_load() — total weight the monster is already carrying.
export function curr_mon_load(mtmp) {
    let curload = 0;

    for (const obj of (mtmp.minvent || [])) {
        if (obj.otyp !== ONAMES.BOULDER || !throws_rocks(game.mons[mtmp.mnum]))
            curload += obj.owt;
    }

    return curload;
}

// src/mon.c max_mon_load() — human capacity scaled by the monster's weight, or
// by its size when it has no corpse weight, then halved unless strong.
export function max_mon_load(mtmp) {
    const mdat = game.mons[mtmp.mnum];
    let maxload;

    if (!mdat.cwt)
        maxload = Math.trunc((MAX_CARR_CAP * mdat.msize) / MZ_HUMAN);
    else if (!strongmonst(mdat) || (strongmonst(mdat) && mdat.cwt > WT_HUMAN))
        maxload = Math.trunc((MAX_CARR_CAP * mdat.cwt) / WT_HUMAN);
    else
        maxload = MAX_CARR_CAP; /* strong monsters w/cwt <= WT_HUMAN */

    if (!strongmonst(mdat))
        maxload = Math.trunc(maxload / 2);

    if (maxload < 1)
        maxload = 1;

    return maxload;
}

// src/mon.c:1990 can_carry() — how many of otmp the monster could pick up.
// dog_goal()'s APPORT branch tests this AFTER spending its rn2(8), so a wrong
// answer here changes the goal but not the draw count.
export function can_carry(mtmp, otmp) {
    const otyp = otmp.otyp;
    const newload = otmp.owt;
    const mdat = game.mons[mtmp.mnum];

    if (notake(mdat))
        return 0; /* can't carry anything */

    if (!can_touch_safely(mtmp, otmp))
        return 0;

    /* hostile monsters who like gold will pick up the whole stack;
       tame monsters with hands will pick up the partial stack */
    const iquan = otmp.quan;

    /* monsters without hands can't pick up multiple objects at once
       unless they have an engulfing attack */
    if (iquan > 1) {
        let glomper = false;

        if (mdat.mlet === MONSYMS.S_DRAGON
            && (otmp.oclass === OCLASSES.COIN_CLASS
                || otmp.oclass === OCLASSES.GEM_CLASS))
            glomper = true;
        else
            for (const atk of mdat.mattk)
                if (atk[0] === ATTKS.AT_ENGL) {
                    glomper = true;
                    break;
                }
        if ((mdat.mflags1 & MFLAGS.M1_NOHANDS) && !glomper)
            return 1;
    }

    /* steeds don't pick up stuff (to avoid shop abuse) */
    if (mtmp === game.u.usteed)
        return 0;
    if (mtmp.isshk)
        return iquan; /* no limit */
    if (mtmp.mpeaceful && !mtmp.mtame)
        return 0;

    /* special--boulder throwers carry unlimited amounts of boulders */
    if (throws_rocks(mdat) && otyp === ONAMES.BOULDER)
        return iquan;

    /* nymphs deal in stolen merchandise, but not boulders or statues */
    if (mdat.mlet === MONSYMS.S_NYMPH)
        return (otmp.oclass === OCLASSES.ROCK_CLASS) ? 0 : iquan;

    if (curr_mon_load(mtmp) + newload > max_mon_load(mtmp))
        return 0;

    return iquan;
}

/* include/mondata.h and src/mon.c — the two predicates can_carry gates on.
   can_touch_safely() covers cockatrice corpses and acidic items for a monster
   without the matching resistance; neither can be on a floor before the corpse
   and resistance code lands. */


// src/mon.c can_touch_safely() — would picking this up hurt the monster?
//
// Stubbed to TRUE, it let monsters pick up silver they hate and corpses that
// petrify them, which changes what can_carry() allows and therefore which
// square m_search_items() steers them to.
export function can_touch_safely(mtmp, otmp) {
    const otyp = otmp.otyp;
    const mdat = game.mons[mtmp.mnum];

    if (otyp === ONAMES.CORPSE && touch_petrifies(game.mons[otmp.corpsenm])
        && !(mtmp.misc_worn_check & W_ARMG) && !resists_ston(mtmp))
        return false;
    if (otyp === ONAMES.CORPSE && is_rider(game.mons[otmp.corpsenm]))
        return false;
    if (game.objects[otyp].oc_material === MATERIALS.SILVER
        && mon_hates_silver(mtmp)
        && (otyp !== ONAMES.BELL_OF_OPENING || !is_covetous(mdat)))
        return false;
    /* Monster artifact contact uses the same role, alignment, and bane
       predicates as the full hero path, but stays synchronous because C
       rejects the monster without printing or applying damage. */
    if (!touch_artifact_mon(otmp, mtmp))
        return false;
    return true;
}

// include/mondata.h is_covetous()

/* resists_ston is defined at the end of this file, ported from
   include/monst.h:279 via src/mondata.c:129. */


import { thiefdead, relobj } from './steal.js';
import { completelyburns, completelyrusts, completelyrots } from './mondata.js';
import { noit_mon_nam } from './do_name.js';
import { worm_known } from './worm.js';

// src/mon.c:2734 m_detach() — take a monster off the map.
//
// C does NOT unlink from the fmon chain here: it flags MON_DETACH and bumps
// iflags.purge_monsters, and dmonsfree() does the unlinking later. That split
// matters because anything walking fmon between now and the purge still SEES
// this monster. What must happen immediately is the map slot, because m_at()
// is what mfndpos() counts free squares with.
//
export async function m_detach(mtmp, mptr, due_to_death) {
    const mx = mtmp.mx, my = mtmp.my;

    if (mtmp.mleashed)
        await m_unleash(mtmp, false);
    if (mx > 0 && emits_light(mptr))
        del_light_source(LS_MONSTER, mtmp.m_id);
    /*
     * Take mtmp off map but not out of fmon list yet (dmonsfree does that).
     *
     * Sequencing issue:  mtmp's inventory should be dropped before taking
     * it off the map but if that includes a boulder and mtmp is at a pit
     * location, dropping minvent ought to be deferred until its corpse
     * gets placed.  We compromise and just make sure mtmp is off the map
     * before dropping its former belongings.
     */
    await mon_leaving_level(mtmp);
    mtmp.mhp = 0; /* simplify some tests: force mhp to 0 */
    /* death handling for the Wizard needs to take place even if he is
       leaving the dungeon alive rather than dying */
    if (mtmp.iswiz)
        wizdeadorgone();
    /* foodead() might give quest feedback for foo having died; skip that
       if we're called for mongone() rather than mondead(); saving bones
       or wizard mode genocide of "*" can result in special monsters going
       away without having been killed */
    if (due_to_death) {
        if (mtmp.data.msound === MSOUND.MS_NEMESIS) {
            await nemdead();
            /* The Archeologist, Caveman, and Priest quest texts describe
               the nemesis's body creating noxious fumes/gas when killed. */
            if (stinky_nemesis(mtmp))
                await nemesis_stinks(mx, my);
        }
        if (mtmp.data.msound === MSOUND.MS_LEADER)
            leaddead();
        /* release (drop onto map) all objects carried by mtmp; assumes that
           mtmp->mx,my contains the appropriate location */
        await relobj(mtmp, 1, false); /* drop mtmp->minvent, issue newsym(mx,my) */
    }

    if (mtmp.m_id === game.stealmid)
        thiefdead(); /* reset theft-in-progress data */
    if (mtmp.isshk)
        shkgone(mtmp);
    if (mtmp.wormno)
        wormgone(mtmp);
    if (In_endgame(game.u.uz))
        mtmp.mstate = (mtmp.mstate | 0) | MON_ENDGAME_FREE;
    if (((mtmp.mstate | 0) & MON_DETACH) !== 0) {
        await impossible(`m_detach: ${minimal_monnam(mtmp, false)} is already detached?`);
    } else {
        mtmp.mstate = (mtmp.mstate | 0) | MON_DETACH;
        game.iflags.purge_monsters = (game.iflags.purge_monsters || 0) + 1;
    }
    /* hero is thrown from his steed when it dies or gets genocided */
    if (mtmp === game.u.usteed)
        await dismount_steed(DISMOUNT_GENERIC);
    return;
}

// src/mon.c:3267 mongone() — monster disappears, not dies.
//
// The distinction from mondead() is the whole point: no corpse, no death
// message, no experience. mk_trap_statue() uses it to throw away the monster
// it made purely to source a statue's inventory.
//
// discard_minvent() removes the pack FROM THE GAME rather than dropping it,
// which is why mk_trap_statue moves the objects into the statue first.
export async function mongone(mdef) {
    mdef.mhp = 0;               /* can skip some inventory bookkeeping */

    /* dead vault guard is actually kept at coordinate <0,0> until
       his temporary corridor to/from the vault has been removed */
    if (mdef.isgd && !await grddead(mdef))
        return;
    /* unstuck() is a no-op unless mdef holds the hero; the test keeps
       mongone() synchronous for create_object() and mk_trap_statue(),
       whose freshly made monsters never do */
    if (game.u.ustuck === mdef)
        await unstuck(mdef);
    /* src/mon.c mdrop_special_objs() checks every carried object. Ordinary
       objects fail obj_resists(obj, 0, 0), but each check still draws
       rn2(100). Orcus-town removes its two shopkeepers after stocking their
       shops, so omitting these checks shifts the rest of level generation. */
    for (const obj of [...(mdef.minvent || [])]) {
        const protected_ = obj_resists(obj, 0, 0)
            || ((obj.oartifact ?? 0) === game.urole.questarti);
        if (!protected_)
            continue;
        obj_extract_self(obj);
        const placement = place_object(obj, mdef.mx, mdef.my);
        if (placement)
            await placement;
        stackobj(obj);
    }

    /* discard_minvent(mdef, FALSE) — the pack leaves the game entirely */
    discard_minvent(mdef, false);

    await m_detach(mdef, mdef.data, false);
}

// src/mon.c:3287 monstone(), turn a monster and its inventory into a statue.
export async function monstone(mdef) {
    const x = mdef.mx, y = mdef.my;
    let remains;

    if (!await vamp_stone(mdef))
        return;
    mdef.mhp = 0;
    await lifesaved_monster(mdef);
    if (!DEADMONSTER(mdef))
        return;
    mdef.mtrapped = 0;

    const statueChance = 2
        + (((mdef.data.geno & MFLAGS.G_FREQ) > 2) ? 1 : 0);
    if (mdef.data.msize > MFLAGS.MZ_TINY || !rn2(statueChance)) {
        const held = [];
        while ((mdef.minvent || []).length) {
            const obj = mdef.minvent[0];
            await extract_from_minvent(mdef, obj, true, true);
            if (obj.otyp === ONAMES.BOULDER || obj_resists(obj, 0, 0)) {
                if (await flooreffects(obj, x, y, 'fall'))
                    continue;
                await place_object(obj, x, y);
            } else {
                if (obj.lamplit)
                    end_burn(obj, true);
                held.unshift(obj);
            }
        }

        let flags = CORPSTAT_NONE;
        if (mdef.female)
            flags |= CORPSTAT_FEMALE;
        else if (!is_neuter(mdef.data))
            flags |= CORPSTAT_MALE;
        if (mdef.data.geno & G_UNIQ)
            flags |= CORPSTAT_HISTORIC;

        remains = mkcorpstat(ONAMES.STATUE, mdef, mdef.data,
                             x, y, flags);
        if (mdef.mgivenname)
            remains = oname(remains, mdef.mgivenname, ONAME_NO_FLAGS);
        for (const obj of held)
            await add_to_container(remains, obj);
        remains.owt = weight(remains);
    } else {
        remains = mksobj_at(ONAMES.ROCK, x, y, true, false);
    }

    stackobj(remains);
    if (glyph_is_invisible_at(x, y))
        unmap_object(x, y);
    if (cansee(x, y))
        newsym(x, y);
    const wasinside = engulfing_u(mdef);
    await mondead(mdef);
    if (wasinside && digests(mdef.data))
        await You(`${u_locomotion('jump')} through an opening in the new ${xname(remains)}.`);
}

/* mon_resistancebits lives in js/mondata.js, its C home. */

// include/monst.h:279 resists_ston(), via src/mondata.c:129 Resists_Elem().
//
// This function was CALLED at js/mon.js:831 and defined nowhere. It never
// threw only because the guard in front of it short-circuits on every path
// the public sessions take.
export function resists_ston(mon) {
    return (mon_resistancebits(mon) & MFLAGS.MR_STONE) !== 0;
}

// src/mon.c:3421 set_ustuck() — set or clear what the hero is stuck to.
//
// Draws nothing. The point of having it as a function rather than an
// assignment is the clearing side: releasing u.ustuck must also clear
// uswallow and uswldtim, or the hero stays "swallowed" by nothing.
export function set_ustuck(mtmp) {
    game.disp = game.disp || {};
    game.disp.botl = true;
    game.u.ustuck = mtmp;
    if (!game.u.ustuck) {
        game.u.uswallow = 0;
        game.u.uswldtim = 0;
    }
}

// src/mon.c:3438 unstuck() — release the hero from a holder/engulfer.
export async function unstuck(mtmp) {
    if (game.u.ustuck === mtmp) {
        const ptr = game.mons[mtmp.mnum];
        const swallowed = game.u.uswallow;

        set_ustuck(null);   /* clears uswallow too */

        if (swallowed) {
            game.mswallower = null;
            game.u.ux = mtmp.mx;
            game.u.uy = mtmp.my;
            if (game.u.uball && game.u.uchain.where !== OBJ_FLOOR)
                await placebc();
            game.vision_full_recalc = 1;
            const { docrt } = await import('./display.js');
            await docrt();
        }

        /* prevent holder/engulfer from immediately re-holding */
        if (!mtmp.mspec_used && (dmgtype(ptr, ATTKS.AD_STCK)
                                 || attacktype(ptr, ATTKS.AT_ENGL)
                                 || attacktype(ptr, ATTKS.AT_HUGS)))
            mtmp.mspec_used = rnd(2);
    }
}

// src/mon.c wakeup() — wake a monster, and if this was an attack, anger it.
//
// Both `was_sleeping` and `was_peaceful` are read BEFORE the calls that clear
// them. setmangry() clears mpeaceful, so a port that tested mtmp->mpeaceful
// after it would never take the priest/shopkeeper branch -- the same ordering
// trap as anger_guards in hmon().
//
// The forcefight branch is an ELSE of the mimic branch, not a sibling: a
// hiding mimic is revealed by seemimic, everything else hiding is revealed
// only when you deliberately F-fight its square.
//
export async function wakeup(mtmp, via_attack) {
    const was_sleeping = mtmp.msleeping;

    await wake_msg(mtmp, via_attack);
    mtmp.msleeping = 0;
    if (M_AP_TYPE(mtmp) !== M_AP_NOTHING) {
        /* mimics come out of hiding, but disguised Wizard doesn't
           have to lose his disguise */
        if (M_AP_TYPE(mtmp) !== M_AP_MONSTER)
            seemimic(mtmp);
    } else if (game.context?.forcefight && !game.context?.mon_moving
               && mtmp.mundetected) {
        mtmp.mundetected = 0;
        newsym(mtmp.mx, mtmp.my);
    }
    finish_meating(mtmp);
    if (via_attack) {
        const was_peaceful = mtmp.mpeaceful;

        if (was_sleeping)
            await growl(mtmp);
        await setmangry(mtmp, true);
        if (was_peaceful) {
            if (mtmp.ispriest && in_rooms(mtmp.mx, mtmp.my, TEMPLE).length)
                await ghod_hitsu(mtmp);
            if (mtmp.isshk && !(game.u?.ushops || '').length)
                hot_pursuit(mtmp);
        }
    }
}

// src/mon.c:4143 qst_guardians_respond(). Quest guardians sense an attack on
// their leader even without line of sight. Visibility controls only the one
// summary message.
// even if they can't see it
async function qst_guardians_respond() {
    const q_guardian = game.mons[quest_info(MSOUND.MS_GUARDIAN)];
    let got_mad = 0;

    for (const mon of [...(game.level?.monsters || [])]) {
        if (DEADMONSTER(mon))
            continue;
        if (mon.data === q_guardian && mon.mpeaceful) {
            mon.mpeaceful = 0;
            if (canseemon(mon))
                ++got_mad;
        }
    }
    if (got_mad && !Hallucination()) {
        let who = q_guardian.pmnames[NEUTRAL];

        if (got_mad > 1)
            who = makeplural(who);
        await pline_The(`${who} ${vtense(who, 'appear')} to be angry too...`);
    }
}


const is_watch_mon = (mon) =>
    mon.mnum === PMNAMES.PM_WATCHMAN
    || mon.mnum === PMNAMES.PM_WATCH_CAPTAIN;

// src/mon.c:5711 angry_guards(). All peaceful Minetown watch members become
// hostile together. The counts only choose the message and do not draw RNG.
export async function angry_guards(silent) {
    let count = 0, near = 0, seen = 0, sleeping = 0;

    for (const mon of (game.level?.monsters || [])) {
        if (DEADMONSTER(mon) || !is_watch_mon(mon) || !mon.mpeaceful)
            continue;
        ++count;
        if (canspotmon(mon) && mon.mcanmove !== 0) {
            if (m_next2u(mon))
                ++near;
            else
                ++seen;
        }
        if (mon.msleeping || mon.mfrozen) {
            ++sleeping;
            mon.msleeping = 0;
            mon.mfrozen = 0;
        }
        mon.mpeaceful = 0;
    }

    if (count && !silent) {
        if (sleeping)
            await pline(`The guard${sleeping > 1 ? 's' : ''} ${sleeping > 1 ? 'wake' : 'wakes'} up.`);
        if (near) {
            await pline(`The guard${near > 1 ? 's' : ''} ${near > 1 ? 'get' : 'gets'} angry!`);
        } else if (seen) {
            await pline(`${seen === 1 ? 'An angry' : 'Angry'} guard${seen > 1 ? 's' : ''} ${seen > 1 ? 'are' : 'is'} approaching!`);
        } else {
            const who = count === 1 ? "a guard's" : "guards'";
            await You_hear(`the shrill sound of ${who} whistle${count > 1 ? 's' : ''}.`);
        }
    }
    return !!count;
}

// src/mon.c:4168 peacefuls_respond(). Eligible bystanders react in monster
// list order. Keeping each short-circuit and draw in C order is essential.
async function peacefuls_respond(mtmp) {
    const mndx = monsndx(mtmp.data);

    for (const mon of [...(game.level?.monsters || [])]) {
        if (DEADMONSTER(mon))
            continue;
        if (mon === mtmp) /* the mpeaceful test catches this since mtmp */
            continue;     /* is no longer peaceful, but be explicit...  */

        if (!mindless(mon.data) && mon.mpeaceful
            && couldsee(mon.mx, mon.my) && !mon.msleeping
            && mon.mcansee && m_canseeu(mon)) {
            let buf;
            let exclaimed = false, needpunct = false, alreadyfleeing;

            buf = '';
            if (humanoid(mon.data) || mon.isshk || mon.ispriest) {
                if (is_watch(mon.data)) {
                    /* SetVoice(mon, 0, 80, 0); */
                    await verbalize("Halt!  You're under arrest!");
                    await angry_guards(!!Deaf());
                } else {
                    if (!Deaf() && !rn2(5)) {
                        const gasp = maybe_gasp(mon);

                        if (gasp) {
                            if (gasp.slice(0, 4).toLowerCase() === 'gasp') {
                                buf = `${Monnam(mon)} gasps`;
                                needpunct = true;
                            } else {
                                buf = `${Monnam(mon)} exclaims "${gasp}"`;
                            }
                            exclaimed = true;
                        }
                    }
                    /* shopkeepers and temple priests might gasp in
                       surprise, but they won't become angry here;
                       quest leader will only get angry if hero attacks
                       own quest guardians */
                    if (mon.isshk || mon.ispriest
                        || (mon.data === game.mons[quest_info(MSOUND.MS_LEADER)]
                            && mtmp.data !== game.mons[game.urole.guardnum])) {
                        if (exclaimed)
                            await pline_mon(mon, `${buf} then shrugs.`);
                        continue;
                    }

                    if (mon.data.mlevel < rn2(10)
                        /* don't have quest guardians turn to flee */
                        && (mon.data !== game.mons[game.urole.guardnum])) {
                        alreadyfleeing = (mon.mflee || mon.mfleetim);
                        await monflee(mon, rn2(50) + 25, true, !exclaimed);
                        if (exclaimed) {
                            if (game.flags?.verbose !== false && !alreadyfleeing) {
                                buf += ' and then turns to flee.';
                                needpunct = false;
                            }
                        } else
                            exclaimed = true; /* got msg from monflee() */
                    }
                    if (buf)
                        await pline_mon(mon, `${buf}${needpunct ? '.' : ''}`);
                    if (mon.mtame) {
                        ; /* mustn't set mpeaceful to 0 as below;
                           * perhaps reduce tameness? */
                    } else {
                        mon.mpeaceful = 0;
                        mon.mstrategy &= ~STRAT_WAITMASK;
                        await adjalign(-1);
                        if (!exclaimed)
                            await pline_mon(mon, `${Monnam(mon)} gets angry!`);
                    }
                }
            } else if (mon.data.mlet === mtmp.data.mlet
                       && big_little_match(mndx, monsndx(mon.data))
                       && !rn2(3)) {
                if (!rn2(4)) {
                    await growl(mon);
                    exclaimed = (game.iflags?.last_msg === PLNMSG_GROWL);
                }
                if (rn2(6)) {
                    alreadyfleeing = (mon.mflee || mon.mfleetim);
                    await monflee(mon, rn2(25) + 15, true, !exclaimed);
                    if (exclaimed && !alreadyfleeing)
                        /* word like a separate sentence so that we
                           don't have to poke around inside growl() */
                        await pline('And then starts to flee.');
                }
            }
        }
    }
}

// src/mon.c:4265 setmangry(), turn a peaceful monster hostile.
// Elbereth penalties precede the hostile and tame early returns. After an
// angered monster responds, quest guardians and peaceful bystanders may react.
export async function setmangry(mtmp, via_attack) {
    if (via_attack && sengr_at('Elbereth', game.u.ux, game.u.uy, true)
        /* only hypocritical if monster is vulnerable to Elbereth (or
           peaceful--not vulnerable but attacking it is hypocritical) */
        && (onscary(game.u.ux, game.u.uy, mtmp) || mtmp.mpeaceful)) {
        await You_feel('like a hypocrite.');
        /* AIS: Yes, I know alignment penalties and bonuses aren't balanced
           at the moment. This is about correct relative to other "small"
           penalties; it should be fairly large, as attacking while standing
           on an Elbereth means that you're requesting peace and then
           violating your own request. I know 5 isn't actually large, but
           it's intentionally larger than the 1s and 2s that are normally
           given for this sort of thing. */
        /* reduce to 3 (average) when alignment is already very low */
        await adjalign((game.u.ualign.record > 5) ? -5 : -rnd(5));

        if (!Blind())
            await pline('The engraving beneath you fades.');
        del_engr_at(game.u.ux, game.u.uy);
    }

    /* AIS: Should this be in both places, or just in wakeup()? */
    mtmp.mstrategy &= ~STRAT_WAITMASK;
    if (!mtmp.mpeaceful)
        return;
    /* [FIXME: this logic seems wrong; peaceful humanoids gasp or exclaim
       when they see you attack a peaceful monster but they just casually
       look the other way when you attack a pet?] */
    if (mtmp.mtame)
        return;
    mtmp.mpeaceful = 0;
    if (mtmp.ispriest) {
        if (p_coaligned(mtmp))
            await adjalign(-5); /* very bad */
        else
            await adjalign(2);
    } else
        await adjalign(-1); /* attacking peaceful monsters is bad */
    if (humanoid(mtmp.data) || mtmp.isshk || mtmp.isgd) {
        if (couldsee(mtmp.mx, mtmp.my))
            await pline_mon(mtmp, `${Monnam(mtmp)} gets angry!`);
    } else {
        await growl(mtmp);
    }

    /* attacking your own quest leader will anger his or her guardians */
    if (mtmp.data === game.mons[quest_info(MSOUND.MS_LEADER)])
        await qst_guardians_respond();

    /* make other peaceful monsters react */
    if (!game.context?.mon_moving)
        await peacefuls_respond(mtmp);
}


// src/mon.c:5971 see_monster_closeup(), remember first close sightings and
// photographs. Tourists receive ordinary monster experience for a first
// photograph, except for their unchanged starting pet.
export async function see_monster_closeup(mtmp, photo) {
    if (Hallucination() || (Blind() && !Blind_telepat()))
        return;

    let mndx = mtmp.mnum;
    if (M_AP_TYPE(mtmp) === M_AP_MONSTER && !sensemon(mtmp))
        mndx = mtmp.mappearance;
    if (mndx === PMNAMES.PM_LONG_WORM && game.notonhead)
        mndx = PMNAMES.PM_LONG_WORM_TAIL;

    const vitals = (game.mvitals ||= [])[mndx] ||= {};
    const lifelist = (game.context ||= {}).lifelist ||= {};
    if (!vitals.seen_close) {
        vitals.seen_close = 1;
        lifelist.total_seen_upclose = (lifelist.total_seen_upclose | 0) + 1;
    }

    if (!photo || mtmp.minvis || mtmp.mundetected
        || (M_AP_TYPE(mtmp) !== M_AP_NOTHING
            && M_AP_TYPE(mtmp) !== M_AP_MONSTER))
        return;

    if (M_AP_TYPE(mtmp) === M_AP_MONSTER)
        mndx = mtmp.mappearance;
    const photoVitals = (game.mvitals ||= [])[mndx] ||= {};
    if (photoVitals.photographed)
        return;

    photoVitals.photographed = 1;
    lifelist.total_photographed = (lifelist.total_photographed | 0) + 1;

    const role = game.urole?.mnum;
    const tourist = role === 'PM_TOURIST' || role === PMNAMES.PM_TOURIST;
    if (tourist
        && (mtmp.m_id !== game.context.startingpet_mid
            || mndx !== game.context.startingpet_typ)
        && mndx === mtmp.mnum) {
        more_experienced(experience(mtmp, 0), 0);
        await newexplevel();
    }
}


// src/mon.c:6025 see_nearby_monsters(), record adjacent close sightings.
export async function see_nearby_monsters() {
    if (Hallucination() || (Blind() && !Blind_telepat()))
        return;

    for (let x = game.u.ux - 1; x <= game.u.ux + 1; x++)
        for (let y = game.u.uy - 1; y <= game.u.uy + 1; y++) {
            if (!isok(x, y))
                continue;
            const mtmp = m_at(x, y);
            if (!mtmp)
                continue;
            let mndx = mtmp.mnum;
            if (M_AP_TYPE(mtmp) === M_AP_MONSTER)
                mndx = mtmp.mappearance;
            // C prechecks the head/appearance species before closeup handling.
            if (game.mvitals?.[mndx]?.seen_close)
                continue;
            if (canseemon(mtmp) || (mtmp.mundetected && sensemon(mtmp))) {
                game.bhitpos ||= {};
                game.bhitpos.x = x;
                game.bhitpos.y = y;
                game.notonhead = (x !== mtmp.mx || y !== mtmp.my);
                await see_monster_closeup(mtmp, false);
            }
        }
}


// src/mon.c:3470 killed() — the hero killed this monster, with a message.
// Three lines in C and a pure delegation; xkilled (263 lines) does the work
// and is recorded.
export async function killed(mtmp) {
    await xkilled(mtmp, XKILL_GIVEMSG);
}

// src/mon.c:3477 xkilled() — the hero killed this monster.
//
// The spine is the death message, mondead(), the "treasure drop" rn2(6), the
// corpse, the luck adjustments and the experience award, in that order; the
// order matters because three of those draw. Petrification and the murder
// penalty are live; the remaining engulfer, quest leader, priest, and
// shopkeeper branches stay recorded where they are not yet ported.
export async function xkilled(mtmp, xkill_flags) /* 1: suppress mesg, 2: suppress corpse, 4: pacifist */
{
    let tmp, mndx;
    const x = mtmp.mx, y = mtmp.my;
    let mdat;
    let otmp;
    let t;
    let be_sad;
    const wasinside = engulfing_u(mtmp);
    let burycorpse = false;
    const nomsg = (xkill_flags & XKILL_NOMSG) !== 0;
    let nocorpse = (xkill_flags & XKILL_NOCORPSE) !== 0;
    const noconduct = (xkill_flags & XKILL_NOCONDUCT) !== 0;
    let cleanup = false;

    /* potential pet message; always clear global flag */
    be_sad = !!game.iflags?.sad_feeling;
    (game.iflags ||= {}).sad_feeling = false;

    mtmp.mhp = 0; /* caller will usually have already done this */
    if (!noconduct) { /* KMH, conduct */
        game.u.uconduct ||= {};
        /* if (!u.uconduct.killer++): an unset counter is 0 here, not NaN */
        game.u.uconduct.killer = (game.u.uconduct.killer | 0) + 1;
        if (game.u.uconduct.killer === 1)
            livelog_printf(LL_CONDUCT, 'killed for the first time');
    }
    if (!nomsg) {
        const namedpet = has_mgivenname(mtmp) && !Hallucination();

        await You(`${nonliving(mtmp.data) ? 'destroy' : 'kill'} ${
            !(wasinside || canspotmon(mtmp)) ? 'it'
              : !mtmp.mtame ? mon_nam(mtmp)
                : x_monnam(mtmp, namedpet ? ARTICLE_NONE : ARTICLE_THE,
                           'poor', namedpet ? SUPPRESS_SADDLE : 0, false)}!`);
    }

    if (mtmp.mtrapped && (t = t_at(x, y)) != null && is_pit(t.ttyp)) {
        if (sobj_at(ONAMES.BOULDER, x, y))
            nocorpse = true; /* Prevent corpses/treasure being created
                              * "on top" of boulder that is about to fall in.
                              * This is out of order, but cannot be helped
                              * unless this whole routine is rearranged. */
        if (m_carrying(mtmp, ONAMES.BOULDER))
            burycorpse = true;
    }

    /* your pet knows who just killed it...watch out */
    if (mtmp.mtame && !mtmp.isminion)
        EDOG(mtmp).killed_by_u = 1;

    if (wasinside && game.thrownobj && game.thrownobj !== game.u.uball
        /* don't give to mon if missile is going to be destroyed */
        && game.thrownobj.oclass !== OCLASSES.POTION_CLASS
        /* don't give to mon if missile is going to return to hero */
        && game.thrownobj !== game.iflags?.returning_missile) {
        /* thrown object has killed hero's engulfer; add it to mon's
           inventory now so that it will be placed with mon's other
           stuff prior to lookhere/autopickup when hero is expelled
           below (as a side-effect, this missile has immunity from
           being consumed [for this shot/throw only]) */
        await mpickobj(mtmp, game.thrownobj);
        /* let throwing code know that missile has been disposed of */
        game.thrownobj = null;
    }

    game.vamp_rise_msg = false; /* might get set in mondead(); checked below */
    game.disintegested = nocorpse; /* alternate vamp_rise mesg needed if true */
    /* dispose of monster and make cadaver */
    if (game.stoned)
        await monstone(mtmp);
    else
        await mondead(mtmp);
    game.disintegested = false; /* reset */

    if (!DEADMONSTER(mtmp)) { /* monster lifesaved */
        /* Cannot put the non-visible lifesaving message in
         * lifesaved_monster() since the message appears only when _you_
         * kill it (as opposed to visible lifesaving which always appears).
         */
        game.stoned = false;
        if (!cansee(x, y) && !game.vamp_rise_msg)
            await pline('Maybe not...');
        return;
    }

    if (be_sad)
        await You('have a sad feeling for a moment, then it passes.');

    mdat = mtmp.data; /* note: mondead can change mtmp->data */
    mndx = monsndx(mdat);

    if (game.stoned) {
        game.stoned = false;
        cleanup = true;
    }

    if (!cleanup && (nocorpse || LEVEL_SPECIFIC_NOCORPSE(mdat)))
        cleanup = true;

    if (!cleanup) {
        /* MAIL_STRUCTURES */
        if (mdat === game.mons[PMNAMES.PM_MAIL_DAEMON]) {
            stackobj(mksobj_at(ONAMES.SCR_MAIL, x, y, false, false));
        }
        if (accessible(x, y) || is_pool(x, y)) {
            let cadaver;
            let otyp;

            /* illogical but traditional "treasure drop" */
            if (!rn2(6) && !(game.mvitals[mndx].mvflags & MFLAGS.G_NOCORPSE)
                /* no extra item from swallower or steed */
                && (x !== game.u.ux || y !== game.u.uy)
                /* no extra item from kops--too easy to abuse */
                && mdat.mlet !== MONSYMS.S_KOP
                /* no items from cloned monsters */
                && !mtmp.mcloned) {
                otmp = mkobj(OCLASSES.RANDOM_CLASS, true);
                /* don't create large objects from small monsters */
                otyp = otmp.otyp;
                if (otmp.oclass === OCLASSES.FOOD_CLASS && !(mdat.mflags2 & MFLAGS.M2_COLLECT)
                    && !otmp.oartifact) {
                    /* don't drop newly created permafood from kills, unless
                       the monster collects food; it creates too much nutrition
                       in the late game and encourages grinding in the early
                       game; oartifact check is paranoia and will be redundant
                       until an artifact comestible is added */
                    delobj(otmp);
                } else if (mdat.msize < MZ_HUMAN && otyp !== ONAMES.FIGURINE
                    /* oc_big is also oc_bimanual and oc_bulky */
                    && (otmp.owt > 30 || game.objects[otyp].oc_big)) {
                    if (otmp.oartifact) /* un-create */
                        artifact_exists(otmp, safe_oname(otmp), false,
                                        ONAME_NO_FLAGS);
                    delobj(otmp);
                } else if (!(await flooreffects(otmp, x, y, nomsg ? '' : 'fall'))) {
                    await place_object(otmp, x, y);
                    stackobj(otmp);
                }
            }
            /* corpse--none if hero was inside the monster */
            if (!wasinside && await corpse_chance(mtmp, null, false)) {
                game.zombify = (!game.thrownobj && !game.stoned && !game.u.uwep
                                && zombie_maker(game.youmonst)
                                && zombie_form(mtmp.data) !== NON_PM);
                cadaver = await make_corpse(mtmp, burycorpse ? CORPSTAT_BURIED
                                                             : CORPSTAT_NONE);
                game.zombify = false; /* reset */
                if (burycorpse && cadaver && cansee(x, y) && !mtmp.minvis
                    && cadaver.where === OBJ_BURIED && !nomsg) {
                    await pline(`${s_suffix(Monnam(mtmp))} corpse ends up buried.`);
                }
            }
        }

        if (wasinside) {
            /* spoteffects() can end up clearing level of monsters; grab a copy */
            /* museum = *mtmp; the reference copy: our object outlives the level */
            await spoteffects(true); /* poor man's expels() */
        }
        /* monster is gone, corpse or other object might now be visible */
        newsym(x, y);
    }

 /* cleanup: */
    /*
     * Punish bad behavior.
     */
    if (is_human(mdat)
        && (!always_hostile(mdat) && mtmp.malign <= 0)
        /* exclude role monsters */
        && (mndx < PMNAMES.PM_ARCHEOLOGIST || mndx > PMNAMES.PM_WIZARD)
        /* exclude plain "human", which isn't flagged as always hostile;
           it is rare and most likely to occur as the result of resurrecting
           a corpse or animating a statue and usually will be hostile */
        && mndx !== PMNAMES.PM_HUMAN
        /* only applicable if hero is lawful or neutral */
        && game.u.ualign.type !== A_CHAOTIC) {
        (game.u.intrinsic ||= {}).HTelepat = (game.u.intrinsic.HTelepat | 0) & ~INTRINSIC;
        change_luck(-2);
        await You('murderer!');
        if (Blind() && !Blind_telepat())
            await see_monsters(); /* Can't sense monsters any more. */
    }
    if ((mtmp.mpeaceful && !rn2(2)) || mtmp.mtame)
        change_luck(-1);
    if (is_unicorn(mdat) && sgn(game.u.ualign.type) === sgn(mdat.maligntyp)) {
        change_luck(-5);
        await You_feel('guilty...');
    }

    /* give experience points */
    tmp = experience(mtmp, game.mvitals[mndx].died | 0);
    more_experienced(tmp, 0);
    await newexplevel(); /* will decide if you go up */

    /* adjust alignment points */
    if (mtmp.m_id === game.quest_status?.leader_m_id) { /* REAL BAD! */
        await adjalign(-(game.u.ualign.record + Math.trunc(ALIGNLIM() / 2)));
        game.u.ugangr = (game.u.ugangr | 0) + 7; /* instantly become "extremely" angry */
        change_luck(-20);
        await pline(`That was ${game.u.uevent?.qcompleted ? 'probably ' : ''}a bad idea...`);
        if (!game.context?.mon_moving) {
            /* iter_mons(anger_quest_guardians) */
            for (const m of [...(game.level?.monsters || [])]) {
                if (DEADMONSTER(m))
                    continue;
                await anger_quest_guardians(m);
            }
        }
    } else if (mdat.msound === MSOUND.MS_NEMESIS) { /* Real good! */
        if (!game.quest_status?.killed_leader)
            await adjalign(Math.trunc(ALIGNLIM() / 4));
    } else if (mdat.msound === MSOUND.MS_GUARDIAN) { /* Bad */
        await adjalign(-Math.trunc(ALIGNLIM() / 8));
        game.u.ugangr = (game.u.ugangr | 0) + 1;
        change_luck(-4);
        if (!Hallucination())
            await pline('That was probably a bad idea...');
        else
            await pline('Whoopsie-daisy!');
    } else if (mtmp.ispriest) {
        await adjalign((p_coaligned(mtmp)) ? -2 : 2);
        /* cancel divine protection for killing your priest */
        if (p_coaligned(mtmp))
            game.u.ublessed = 0;
        if (mdat.maligntyp === A_NONE)
            await adjalign(Math.trunc(ALIGNLIM() / 4)); /* BIG bonus */
    } else if (mtmp.mtame) {
        await adjalign(-15); /* bad!! */
        /* your god is mighty displeased... */
        if (!Hallucination()) {
            /* Soundeffect(se_distant_thunder, 40); */
            await You_hear('the rumble of distant thunder...');
        } else {
            /* Soundeffect(se_applause, 40); */
            await You_hear('the studio audience applaud!');
        }
        if (!unique_corpstat(mdat)) {
            const mname = has_mgivenname(mtmp);

            livelog_printf(LL_KILLEDPET, `murdered ${mname ? MGIVENNAME(mtmp) : ''}${
                           mname ? ', ' : ''}${uhis()} faithful ${pmname(mdat, Mgender(mtmp))}`);
        }
    } else if (mtmp.mpeaceful)
        await adjalign(-5);

    /* malign was already adjusted for u.ualign.type and randomization */
    await adjalign(mtmp.malign);

    return;
}

// src/mon.c:3072 anger_quest_guardians(); iter_mons() callback
async function anger_quest_guardians(mtmp) {
    if (mtmp.data === game.mons[game.urole.guardnum])
        await setmangry(mtmp, true);
}

// src/mon.c:6058 shieldeff_mon() — the "resists!" flash.
//
// The two halves are gated DIFFERENTLY, and C's comment says why: the shield
// effect itself is visible whether or not you can make out the monster, so
// shieldeff() runs unconditionally, while the message needs cansee(). Gating
// both on cansee -- the obvious reading, since they describe one event --
// would drop the animation for an unseen resister.
//
// shieldeff (a display animation) and pline_mon are recorded; the cansee
// structure is real.
export async function shieldeff_mon(mtmp) {
    await shieldeff(mtmp.mx, mtmp.my);
    /* does not depend on seeing the monster; the shield effect is visible */
    if (cansee(mtmp.mx, mtmp.my))
        await pline_mon(mtmp, `${Monnam(mtmp)} resists!`);
}

// src/mon.c:6067 flash_mon(), briefly reveal a monster which is sensed but
// cannot otherwise be seen. Visibility is forced only for the animation and
// hallucination draws from the separate display RNG.
export async function flash_mon(mtmp) {
    const mx = mtmp.mx, my = mtmp.my;
    let count = couldsee(mx, my) ? 8 : 4;
    const row = (game.viz_array ||= [])[my] ||= [];
    const saveviz = row[mx] ?? 0;

    if (game.flags?.sparkle === false)
        count = Math.trunc(count / 2);
    row[mx] = saveviz | IN_SIGHT | COULD_SEE;
    await flash_glyph_at(mx, my,
                         mon_to_glyph(mtmp, rn2_on_display_rng), count);
    row[mx] = saveviz;
    newsym(mx, my);
}

// src/mon.c:4322 wake_msg() — "%s wakes up!" when you see it happen.
//
// It tests mtmp->msleeping, so it MUST run before wakeup() clears that flag.
// C calls it as wakeup's first statement for exactly that reason; moving it
// after the clear silences the message permanently.
//
// `interesting` (wakeup's via_attack) only picks the punctuation: "!" for an
// attack, "." otherwise. A flesh golem additionally gets " It's alive!".
export async function wake_msg(mtmp, interesting) {
    if (mtmp.msleeping && canseemon(mtmp)) {
        const alive = mtmp.mnum === PMNAMES.PM_FLESH_GOLEM
            ? " It's alive!" : '';
        await pline_mon(mtmp, `${Monnam(mtmp)} wakes up${interesting ? '!' : '.'}${alive}`);
    }
}

// src/mon.c:4409 seemimic() — a mimic is discovered and drops its disguise.
//
// is_blocker_appear is captured FIRST, before m_ap_type is cleared, because
// once the disguise is gone the monster no longer appears as anything that
// blocks light. Reading it after the clear would always be false and the
// square would stay dark. Same save-before-mutate shape as wakeup's
// was_sleeping and hmon's anger_guards.
//
// The unblock is conditional on does_block() as well: the mimic may be
// standing somewhere that blocks light on its own account, and in that case
// the point stays blocked.
//
// freemcorpsenm leaves the extra slot allocated and resets its value to
// NON_PM. This port stores the same payload directly on the monster.
export function seemimic(mtmp) {
    const is_blocker_appear = is_lightblocker_mappear(mtmp);

    if (mtmp.mcorpsenm !== undefined && mtmp.mcorpsenm !== NON_PM)
        mtmp.mcorpsenm = NON_PM;

    mtmp.m_ap_type = M_AP_NOTHING;
    mtmp.mappearance = 0;

    /*  Discovered mimics don't block light. */
    if (is_blocker_appear
        && !does_block(mtmp.mx, mtmp.my, game.level.at(mtmp.mx, mtmp.my)))
        unblock_point(mtmp.mx, mtmp.my);

    newsym(mtmp.mx, mtmp.my);
}

// src/mon.c:4431 normal_shape(). Shape protection acts on every monster,
// including forms and disguises which the hero cannot currently see.
export async function normal_shape(mon) {
    const mcham = mon.cham ?? NON_PM;
    if (ismnum(mcham)) {
        const wasCancelled = mon.mcan;
        await newcham(mon, game.mons[mcham], NC_SHOW_MSG);
        mon.cham = NON_PM;
        if (wasCancelled)
            mon.mcan = 1;
        await newsym(mon.mx, mon.my);
    }

    const { is_were, new_were } = await import('./were.js');
    if (is_were(mon.data) && mon.data.mlet !== MONSYMS.S_HUMAN)
        await new_were(mon);

    if (M_AP_TYPE(mon) !== M_AP_NOTHING) {
        if (!mon.meating) {
            if (M_AP_TYPE(mon) !== M_AP_MONSTER)
                mon.msleeping = 1;
            seemimic(mon);
        } else {
            finish_meating(mon);
        }
    }
}

// src/mon.c:4621 rescham().
export async function rescham() {
    for (const mon of (game.level?.monsters || []))
        await normal_shape(mon);
}

// src/mon.c:4627 m_restartcham() and restartcham().
export function restartcham() {
    for (const mon of (game.level?.monsters || [])) {
        if (!mon.mcan) {
            mon.cham = (mon.data?.mflags2 & MFLAGS.M2_SHAPESHIFTER)
                ? mon.mnum : NON_PM;
        }
        if (mon.data?.mlet === MONSYMS.S_MIMIC && mon.msleeping) {
            set_mimic_sym(mon);
            newsym(mon.mx, mon.my);
        }
    }
}

// src/mon.c:1827 mpickgold()
export async function mpickgold(mtmp) {
    const gold = g_at(mtmp.mx, mtmp.my);
    if (gold) {
        const material = game.objects[gold.otyp].oc_material;
        obj_extract_self(gold);
        add_to_minv(mtmp, gold);
        if (cansee(mtmp.mx, mtmp.my)) {
            if (game.flags.verbose && !mtmp.isgd)
                await pline_mon(mtmp, `${Monnam(mtmp)} picks up some ${
                    material === MATERIALS.GOLD ? 'gold' : 'money'}.`);
            newsym(mtmp.mx, mtmp.my);
        }
    }
}

// src/mon.c:1847 mpickstuff() — a monster picks up ONE object from its square.
//
// Three early returns before anything else, and their order matters because
// the second one DRAWS:
//   a shopkeeper in its own shop never picks up (it would leave the door);
//   a non-tame monster inside a shop returns on rn2(25), so 24 times in 25 it
//     does not shop -- this is the function's only draw and it is spent ONLY
//     inside a shop;
//   an item it cannot reach (a pool it cannot swim) is skipped.
//
// The corpse rule reads backwards until you follow the negations: most
// monsters SKIP corpses, and the exceptions -- nymphs, petrifying corpses,
// lizard, acidic -- fall through to can_carry() instead.
//
// Returns after the FIRST object taken; C's comment says "pick only one".
//
// distant_name/doname, mpickobj and check_gear_next_turn are recorded.
export async function mpickstuff(mtmp) {
    const mdat = game.mons[mtmp.mnum];

    /* prevent shopkeepers from leaving the door of their shop */
    if (mtmp.isshk && inhishop(mtmp))
        return false;

    /* non-tame monsters normally don't go shopping */
    if (!mtmp.mtame && in_rooms(mtmp.mx, mtmp.my, SHOPBASE)?.length
        && rn2(25))
        return false;

    /* item in a pool, but monster can't swim */
    if (!could_reach_item(mtmp, mtmp.mx, mtmp.my))
        return false;

    for (let otmp = game.level.objectAt(mtmp.mx, mtmp.my), next; otmp; otmp = next) {
        next = otmp.nexthere;
        /* avoid special items; once the hero picks them up they cease being
           special and become eligible for normal pickup */
        /* avoid special items; once the hero picks them up they cease being
           special and become eligible for normal pickup */
        if (is_mines_prize(otmp) || is_soko_prize(otmp))
            continue;

        if (mon_would_take_item(mtmp, otmp)) {
            /* Nymphs take everything.  Most monsters don't pick up corpses. */
            if (otmp.otyp === ONAMES.CORPSE && mdat.mlet !== MONSYMS.S_NYMPH
                && !touch_petrifies(game.mons[otmp.corpsenm])
                && otmp.corpsenm !== PMNAMES.PM_LIZARD
                && !acidic(game.mons[otmp.corpsenm]))
                continue;
            if (!can_touch_safely(mtmp, otmp))
                continue;
            const carryamt = can_carry(mtmp, otmp);
            if (carryamt === 0)
                continue;

            /* handle cases where the critter can only get some */
            let otmp3 = otmp;
            if (carryamt !== otmp.quan)
                otmp3 = splitobj(otmp, carryamt);

            if (cansee(mtmp.mx, mtmp.my)) {
                /* C calls distant_name() for its SIDE EFFECTS even when the
                   result is not printed, and does so BEFORE the extract */
                const otmpname = distant_name(otmp, doname);
                if (game.flags?.verbose)
                    await pline_mon(mtmp, `${Monnam(mtmp)} picks up ${otmpname}.`);
            }
            obj_extract_self(otmp3);        /* remove from floor */
            /* src/steal.c:618 mpickobj() may merge and free otmp3. */
            await mpickobj(mtmp, otmp3);
            check_gear_next_turn(mtmp);
            newsym(mtmp.mx, mtmp.my);
            return true;                    /* pick only one object */
        }
    }
    return false;
}

/* include/monflag.h:201 — corpse-generation bits, via the MFLAGS table. */
const { G_NOCORPSE: MC_G_NOCORPSE, G_FREQ: MC_G_FREQ } = MFLAGS;

// src/mon.c:564 await make_corpse() — drop the cadaver. The dragon-scale,
// unicorn-horn, golem and mummy/zombie special arms record when such a
// creature dies; the ordinary G_NOCORPSE-gated mkcorpstat path is real.
export async function make_corpse(mtmp, corpseflags) {
    const mdat = mtmp.data;
    let num;
    let obj = null;
    let otmp = null;
    const x = mtmp.mx, y = mtmp.my;
    const mndx = monsndx(mdat);
    let corpstatflags = corpseflags;
    const burythem = ((corpstatflags & CORPSTAT_BURIED) !== 0);
    let default_1 = false;

    if (mtmp.female)
        corpstatflags |= CORPSTAT_FEMALE;
    else if (!is_neuter(mtmp.data))
        corpstatflags |= CORPSTAT_MALE;

    switch (mndx) {
    case PMNAMES.PM_GRAY_DRAGON:
    case PMNAMES.PM_GOLD_DRAGON:
    case PMNAMES.PM_SILVER_DRAGON:
    case PMNAMES.PM_RED_DRAGON:
    case PMNAMES.PM_ORANGE_DRAGON:
    case PMNAMES.PM_WHITE_DRAGON:
    case PMNAMES.PM_BLACK_DRAGON:
    case PMNAMES.PM_BLUE_DRAGON:
    case PMNAMES.PM_GREEN_DRAGON:
    case PMNAMES.PM_YELLOW_DRAGON:
        /* Make dragon scales.  This assumes that the order of the
           dragons is the same as the order of the scales. */
        if (!rn2(mtmp.mrevived ? 20 : 3)) {
            num = ONAMES.GRAY_DRAGON_SCALES + monsndx(mdat) - PMNAMES.PM_GRAY_DRAGON;
            obj = mksobj_at(num, x, y, false, false);
            obj.spe = 0;
            obj.cursed = obj.blessed = false;
        }
        default_1 = true;
        break;
    case PMNAMES.PM_WHITE_UNICORN:
    case PMNAMES.PM_GRAY_UNICORN:
    case PMNAMES.PM_BLACK_UNICORN:
        if (mtmp.mrevived && rn2(2)) {
            if (canseemon(mtmp))
                await pline_mon(mtmp,
                      `${s_suffix(Monnam(mtmp))} recently regrown horn crumbles to dust.`);
        } else {
            obj = mksobj_at(ONAMES.UNICORN_HORN, x, y, true, false);
            if (obj && mtmp.mrevived)
                obj.degraded_horn = 1;
        }
        default_1 = true;
        break;
    case PMNAMES.PM_LONG_WORM:
        mksobj_at(ONAMES.WORM_TOOTH, x, y, true, false);
        default_1 = true;
        break;
    case PMNAMES.PM_VAMPIRE:
    case PMNAMES.PM_VAMPIRE_LEADER:
        /* include mtmp in the mkcorpstat() call */
        num = undead_to_corpse(mndx);
        corpstatflags |= CORPSTAT_INIT;
        obj = mkcorpstat(ONAMES.CORPSE, mtmp, game.mons[num], x, y, corpstatflags);
        obj.age -= (TAINT_AGE + 1); /* this is an *OLD* corpse */
        break;
    case PMNAMES.PM_KOBOLD_MUMMY:
    case PMNAMES.PM_DWARF_MUMMY:
    case PMNAMES.PM_GNOME_MUMMY:
    case PMNAMES.PM_ORC_MUMMY:
    case PMNAMES.PM_ELF_MUMMY:
    case PMNAMES.PM_HUMAN_MUMMY:
    case PMNAMES.PM_GIANT_MUMMY:
    case PMNAMES.PM_ETTIN_MUMMY:
    case PMNAMES.PM_KOBOLD_ZOMBIE:
    case PMNAMES.PM_DWARF_ZOMBIE:
    case PMNAMES.PM_GNOME_ZOMBIE:
    case PMNAMES.PM_ORC_ZOMBIE:
    case PMNAMES.PM_ELF_ZOMBIE:
    case PMNAMES.PM_HUMAN_ZOMBIE:
    case PMNAMES.PM_GIANT_ZOMBIE:
    case PMNAMES.PM_ETTIN_ZOMBIE:
        num = undead_to_corpse(mndx);
        corpstatflags |= CORPSTAT_INIT;
        obj = mkcorpstat(ONAMES.CORPSE, mtmp, game.mons[num], x, y, corpstatflags);
        obj.age -= (TAINT_AGE + 1); /* this is an *OLD* corpse */
        break;
    case PMNAMES.PM_IRON_GOLEM:
        num = d(2, 6);
        while (num--)
            obj = mksobj_at(ONAMES.IRON_CHAIN, x, y, true, false);
        free_mgivenname(mtmp); /* don't christen obj */
        break;
    case PMNAMES.PM_GLASS_GOLEM:
        num = d(2, 4); /* very low chance of creating all glass gems */
        while (num--)
            obj = mksobj_at(ONAMES.FIRST_GLASS_GEM + rn2(NUM_GLASS_GEMS()),
                            x, y, true, false);
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_CLAY_GOLEM:
        obj = mksobj_at(ONAMES.ROCK, x, y, false, false);
        obj.quan = (rn2(20) + 50);
        obj.owt = weight(obj);
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_STONE_GOLEM:
        corpstatflags &= ~CORPSTAT_INIT;
        obj = mkcorpstat(ONAMES.STATUE, null, mdat, x, y,
                         corpstatflags);
        break;
    case PMNAMES.PM_WOOD_GOLEM:
        num = d(2, 4);
        while (num--) {
            obj = mksobj_at(
                            rn2(2) ? ONAMES.QUARTERSTAFF
                            : rn2(3) ? ONAMES.SMALL_SHIELD
                            : rn2(3) ? ONAMES.CLUB
                            : rn2(3) ? ONAMES.ELVEN_SPEAR : ONAMES.BOOMERANG,
                            x, y, true, false);
        }
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_ROPE_GOLEM:
        num = rn2(3);
        while (num-- > 0) {
            obj = mksobj_at(rn2(2) ? ONAMES.LEASH
                            : rn2(3) ? ONAMES.BULLWHIP : ONAMES.GRAPPLING_HOOK,
                            x, y, true, false);
        }
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_LEATHER_GOLEM:
        num = d(2, 4);
        while (num--)
            obj = mksobj_at(rn2(4) ? ONAMES.LEATHER_ARMOR
                            : rn2(3) ? ONAMES.LEATHER_CLOAK : ONAMES.SADDLE,
                            x, y, true, false);
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_GOLD_GOLEM:
        /* Good luck gives more coins */
        obj = mkgold((200 - rnl(101)), x, y);
        free_mgivenname(mtmp);
        break;
    case PMNAMES.PM_PAPER_GOLEM:
        num = rnd(4);
        while (num--)
            obj = mksobj_at(ONAMES.SCR_BLANK_PAPER, x, y, true, false);
        free_mgivenname(mtmp);
        break;
    /* expired puddings will congeal into a large blob;
       like dragons, relies on the order remaining consistent */
    case PMNAMES.PM_GRAY_OOZE:
    case PMNAMES.PM_BROWN_PUDDING:
    case PMNAMES.PM_GREEN_SLIME:
    case PMNAMES.PM_BLACK_PUDDING:
        /* we have to do this here because most other places
           expect there to be an object coming back; not this one */
        obj = mksobj_at(ONAMES.GLOB_OF_BLACK_PUDDING - (PMNAMES.PM_BLACK_PUDDING - mndx),
                        x, y, true, false);

        while (obj && (otmp = obj_nexto(obj)) != null) {
            await pudding_merge_message(obj, otmp);
            const box1 = { v: obj }, box2 = { v: otmp };
            obj = await obj_meld(box1, box2);
        }
        free_mgivenname(mtmp);
        newsym(x, y);
        return obj;
    case NON_PM: case PMNAMES.NUMMONS: /* never use as index */
        break;
    default:
        default_1 = true;
        break;
    }
    if (default_1) {
 /* default_1: */
        if (game.mvitals[mndx].mvflags & MFLAGS.G_NOCORPSE) {
            return null;
        } else {
            corpstatflags |= CORPSTAT_INIT;
            /* preserve the unique traits of some creatures */
            obj = mkcorpstat(ONAMES.CORPSE, KEEPTRAITS(mtmp) ? mtmp : null,
                             mdat, x, y, corpstatflags);
            if (burythem) {
                const dealloc = { v: false };

                await bury_an_obj(obj, dealloc);
                newsym(x, y);
                return dealloc.v ? null : obj;
            }
        }
    }
    /* All special cases should precede the G_NOCORPSE check */

    if (!obj)
        return null;

    /* if polymorph or undead turning has killed this monster,
       prevent the same attack beam from hitting its corpse */
    if (game.context?.bypasses)
        bypass_obj(obj);

    if (has_mgivenname(mtmp))
        obj = oname(obj, MGIVENNAME(mtmp), ONAME_NO_FLAGS);

    /*  Avoid "It was hidden under a green mold corpse!"
     *  during Blind combat. An unseen monster referred to as "it"
     *  could be killed and leave a corpse.  If a hider then hid
     *  underneath it, you could be told the corpse type of a
     *  monster that you never knew was there without this.
     *  The code in hitmu() substitutes the word "something"
     *  if the corpse's obj->dknown is 0.
     */
    if (Blind() && !sensemon(mtmp))
        obj.dknown = 0; /* clear_dknown(obj) */

    stackobj(obj); /* 'obj' remains valid if stacking happens */
    newsym(x, y);
    /* in case the corpse was placed at a different spot from where
       the monster was (not expected to happen) */
    if (obj.ox !== x || obj.oy !== y)
        newsym(obj.ox, obj.oy);
    return obj;
}


// src/mon.c:3181 corpse_chance() -- does the kill leave a corpse at all?
// The ordinary tail is the draw: !rn2(2 + rare + verysmall).
export async function corpse_chance(mon, magr, /* killer, if swallowed */
                                    was_swallowed) /* digestion */
{
    const mdat = mon.data;
    let i, tmp;

    if (!magr && game.mswallower && attacktype(game.mswallower.data, ATTKS.AT_ENGL))
        magr = game.mswallower, was_swallowed = true; /* for gas spore boom */

    if (mdat === game.mons[PMNAMES.PM_VLAD_THE_IMPALER] || mdat.mlet === MONSYMS.S_LICH) {
        if (cansee(mon.mx, mon.my) && !was_swallowed)
            await pline_mon(mon, `${s_suffix(Monnam(mon))} body crumbles into dust.`);
        return false;
    }

    /* Gas spores always explode upon death */
    for (i = 0; i < NATTK; i++) {
        if (mdat.mattk[i][0] === ATTKS.AT_BOOM) {
            if (mdat.mattk[i][2])
                tmp = d(mdat.mattk[i][2], mdat.mattk[i][3]);
            else if (mdat.mattk[i][3])
                tmp = d(mdat.mlevel + 1, mdat.mattk[i][3]);
            else
                tmp = 0;

            if (was_swallowed && magr) {
                /* mdef is a gas spore (AT_BOOM) that is exploding inside an
                   engulfer; suppress usual explosion since it's contained */
                if (magr === game.youmonst) {
                    await There(`is an explosion in your ${body_part(STOMACH)}!`);
                    (game.killer ||= {}).name = `${s_suffix(pmname(mdat, Mgender(mon)))} explosion`;
                    await losehp(Maybe_Half_Phys(tmp), game.killer.name,
                                 KILLED_BY_AN);
                } else {
                    await You_hear('an explosion.');
                    magr.mhp -= tmp;
                    if (DEADMONSTER(magr))
                        await mondied(magr);
                    if (DEADMONSTER(magr)) { /* maybe lifesaved */
                        if (canspotmon(magr))
                            await pline_mon(magr, `${Monnam(magr)} rips open!`);
                    } else if (canseemon(magr))
                        await pline_mon(magr, `${Monnam(magr)} seems to have indigestion.`);
                }
                return false;
            }

            await mon_explodes(mon, mdat.mattk[i]);
            return false;
        }
    }

    /* must duplicate this below check in xkilled() since it results in
     * creating no objects as well as no corpse
     */
    if (LEVEL_SPECIFIC_NOCORPSE(mdat))
        return false;

    if (((bigmonst(mdat) || mdat === game.mons[PMNAMES.PM_LIZARD]) && !mon.mcloned)
        || is_golem(mdat) || is_mplayer(mdat) || is_rider(mdat) || mon.isshk)
        return true;
    tmp = 2 + ((mdat.geno & MFLAGS.G_FREQ) < 2 ? 1 : 0) + (verysmall(mdat) ? 1 : 0);
    return !rn2(tmp);
}

// src/mon.c:2890 vamprises(), a shifted vampire reverts instead of dying.
async function vamprises(mtmp) {
    const mndx = mtmp.cham;

    if (ismnum(mndx) && mndx !== monsndx(mtmp.data)
        && !(game.mvitals[mndx].mvflags & G_GENOD)) {
        const spec_mon = nonliving(mtmp.data) || noncorporeal(mtmp.data)
                         || amorphous(mtmp.data);
        const spec_death = game.disintegested || noncorporeal(mtmp.data)
                           || amorphous(mtmp.data);
        const x = mtmp.mx, y = mtmp.my;
        const action = `${Unaware() ? 'you dream that ' : ''}${
            x_monnam(mtmp, ARTICLE_THE, spec_mon ? null : 'seemingly dead',
                     SUPPRESS_INVISIBLE | AUGMENT_IT, false)} ${
            Unaware() ? '' : 'suddenly '}${
            spec_death ? 'reconstitutes' : 'transforms'} and rises as`;

        mtmp.mcanmove = 1;
        mtmp.mfrozen = 0;
        set_mon_min_mhpmax(mtmp, 10);
        mtmp.mhp = mtmp.mhpmax;
        if (mtmp === game.u.ustuck) {
            if (game.u.uswallow) {
                const { expels } = await import('./mhitu.js');
                await expels(mtmp, mtmp.data, false);
            } else {
                await uunstick();
            }
        }

        if (!await newcham(mtmp, game.mons[mndx], NO_NC_FLAGS))
            return !DEADMONSTER(mtmp);
        mtmp.cham = mtmp.data === game.mons[mndx] ? NON_PM : mndx;

        if (canspotmon(mtmp)) {
            await pline_mon(mtmp, `${upstart(action)} ${
                x_monnam(mtmp, ARTICLE_A, null,
                         SUPPRESS_NAME | SUPPRESS_IT | SUPPRESS_INVISIBLE,
                         false)}!`);
            game.vamp_rise_msg = true;
        }
        if (closed_door(x, y)) {
            const door = game.level.at(x, y);
            const trapped = !!(door.doormask & D_TRAPPED);
            const seeit = cansee(x, y);

            set_msg_xy(x, y);
            if (!seeit)
                await You_hear(`${trapped ? 'an explosion' : 'a door being smashed'}.`);
            else if (!canspotmon(mtmp))
                await You_see(`${trapped ? 'a door exploding' : 'a door being smashed'}.`);
            else if (!Unaware())
                await pline_The(`door is smashed${trapped ? ' and it explodes!' : '.'}`);
            set_msg_xy(0, 0);

            door.doormask = D_NODOOR;
            recalc_block_point(x, y);
            if (trapped) {
                const save_verbose = game.flags.verbose;
                game.flags.verbose = false;
                const trap_killed = await mb_trapped(mtmp, seeit);
                game.flags.verbose = save_verbose;
                if (trap_killed && canspotmon(mtmp) && !Unaware())
                    await pline_mon(mtmp, `${Monnam(mtmp)} is destroyed!`);
            }
        }
        await newsym(x, y);
        return true;
    }
    return false;
}

// src/mon.c:2997 logdeadmon(), achievements and unique-monster death events.
function logdeadmon(mtmp, mndx) {
    let howmany = game.mvitals[mndx].died;

    if (mndx === PMNAMES.PM_MEDUSA && howmany === 1) {
        record_achievement(ACH_MEDU);
    } else if ((unique_corpstat(mtmp.data)
                && (mndx !== PMNAMES.PM_HIGH_CLERIC || !mtmp.mrevived))
               || (mtmp.isshk && !mtmp.mrevived)) {
        const herodidit = !game.context.mon_moving;
        let shkdetail = '';

        if (mtmp.isshk) {
            howmany = 1;
            shkdetail = `, the ${shtypes[ESHK(mtmp).shoptype - SHOPBASE].name} ${
                mtmp.female ? 'proprietrix' : 'proprietor'}${herodidit ? '' : ','}`;
        } else if (mndx === PMNAMES.PM_HIGH_CLERIC) {
            howmany = 1;
        }

        if (howmany <= 3 || howmany === 5 || howmany === 10 || howmany === 25
            || howmany % 50 === 0) {
            let llevent_type = LL_UMONST;
            if (howmany === 1 || mtmp.iswiz || is_rider(mtmp.data))
                llevent_type |= LL_ACHIEVE;
            const xtra = howmany > 1 ? ` (${howmany}${ordin(howmany)} time)` : '';
            const mkilled = nonliving(mtmp.data) ? 'destroyed' : 'killed';
            const name = x_monnam(mtmp, ARTICLE_THE, null, EXACT_NAME, false);
            if (herodidit)
                livelog_printf(llevent_type, `${mkilled} ${name}${shkdetail}${xtra}`);
            else
                livelog_printf(llevent_type, `${name}${shkdetail} has been ${mkilled}${xtra}`);
        }
    }
}

// src/mon.c:3081 mondead(), remove a dying monster without creating its corpse.
export async function mondead(mtmp) {
    const be_sad = !!game.iflags?.sad_feeling;

    if (game.iflags)
        game.iflags.sad_feeling = false;

    mtmp.mhp = 0;
    await lifesaved_monster(mtmp);
    if (!DEADMONSTER(mtmp))
        return;
    if (is_vampshifter(mtmp) && await vamprises(mtmp))
        return;
    if (be_sad)
        await You('have a sad feeling for a moment, then it passes.');
    if (mtmp.data === game.mons[PMNAMES.PM_STEAM_VORTEX])
        await create_gas_cloud(mtmp.mx, mtmp.my, rn2(10) + 5, 0);
    /* src/mon.c:3106, a guard can remain parked until his corridor clears. */
    if (mtmp.isgd && !await grddead(mtmp))
        return;
    const mptr = mtmp.data; /* saved for m_detach light cleanup */
    /* src/mon.c:3113, the remains and death count use the true species. */
    if (ismnum(mtmp.cham)) {
        set_mon_data(mtmp, game.mons[mtmp.cham]);
        mtmp.cham = NON_PM;
    } else if (mtmp.mnum === PMNAMES.PM_WEREJACKAL) {
        set_mon_data(mtmp, game.mons[PMNAMES.PM_HUMAN_WEREJACKAL]);
    } else if (mtmp.mnum === PMNAMES.PM_WEREWOLF) {
        set_mon_data(mtmp, game.mons[PMNAMES.PM_HUMAN_WEREWOLF]);
    } else if (mtmp.mnum === PMNAMES.PM_WERERAT) {
        set_mon_data(mtmp, game.mons[PMNAMES.PM_HUMAN_WERERAT]);
    }

    /* src/mon.c:3134 — mvitals[].died doubles as the total-dead count and
       the experience factor; #vanquished reads it */
    const mndx = monsndx(mtmp.data);
    if (game.mvitals[mndx].died < 255)
        game.mvitals[mndx].died++;
    if (mtmp.m_id === game.quest_status?.leader_m_id)
        game.quest_status.leader_is_dead = true;
    /* include/global.h defines MAIL_STRUCTURES even without mail delivery. */
    if (mndx === PMNAMES.PM_MAIL_DAEMON)
        game.mvitals[mndx].mvflags |= G_GENOD;
    /* src/mon.c:3147, dead Kops may return. The branch runs before the
       original is detached, and case 1 prefers the down staircase. */
    if (mtmp.data.mlet === MONSYMS.S_KOP) {
        const stway = stairway_find_type_dir(false, false);
        switch (rnd(5)) {
        case 1:
            if (stway) {
                await makemon(mtmp.data, stway.sx, stway.sy, NO_MM_FLAGS);
                break;
            }
            /* fall through */
        case 2:
            await makemon(mtmp.data, 0, 0, NO_MM_FLAGS);
            break;
        default:
            break;
        }
    }
    logdeadmon(mtmp, mndx);
    /* src/mon.c:3170, death proves the remembered invisible marker stale.
       Clear it before detaching so the corpse or dropped object can replace
       it on the same screen boundary. */
    if (glyph_is_invisible_at(mtmp.mx, mtmp.my))
        unmap_object(mtmp.mx, mtmp.my);
    /* remove 'mtmp' from play; it will stay on the fmon list until end of
       current move, then dmonsfree() will get rid of it */
    await m_detach(mtmp, mptr, true);
}

// src/mon.c:3253 mondied() — mondead() plus, maybe, a corpse.
export async function mondied(mdef) {
    await mondead(mdef);
    if (!DEADMONSTER(mdef))
        return; /* lifesaved */

    /* this assumes that the dead monster's map coordinates remain accurate */
    if (await corpse_chance(mdef, null, false)
        && (accessible(mdef.mx, mdef.my) || is_pool(mdef.mx, mdef.my)))
        await make_corpse(mdef, CORPSTAT_NONE);
}

// src/mon.c:3377 monkilled() — "<Monster> is killed!" when the hero can see
// it, then mondied(). The golem "May it rust in peace" arms and the
// disintegration special cases record.
export async function monkilled(mdef, fltxt, how) {
    const mptr = game.mons[mdef.mnum];

    if (fltxt !== null && fltxt !== undefined
        && (mdef.wormno ? worm_known(mdef) : cansee(mdef.mx, mdef.my)))
        await pline_mon(mdef, `${Monnam(mdef)} is ${
            nonliving(mptr) ? 'destroyed' : 'killed'}${
            fltxt ? ' by the ' + fltxt : ''}!`);
    else
        /* sad feeling is deferred until after potential life-saving */
        (game.iflags ||= {}).sad_feeling = mdef.mtame ? true : false;

    /* no corpse if digested or disintegrated or flammable golem burnt up;
       no corpse for a paper golem means no scrolls; golems that rust or
       rot completely are described as "falling to pieces" so they do
       leave a corpse (which means staves for wood golem, leather armor for
       leather golem, iron chains for iron golem, not a regular corpse) */
    game.disintegested = (how === ATTKS.AD_DGST || how === -ATTKS.AD_RBRE
                          || (how === ATTKS.AD_FIRE && completelyburns(mptr)));
    if (game.disintegested)
        await mondead(mdef); /* never leaves a corpse */
    else
        await mondied(mdef); /* calls mondead() and maybe leaves a corpse */

    if (!DEADMONSTER(mdef))
        return; /* life-saved */
    /* extra message if pet golem is completely destroyed;
       if not visible, this will follow "you have a sad feeling" */
    if (mdef.mtame) {
        const rxt = (how === ATTKS.AD_FIRE && completelyburns(mptr)) ? 'roast'
                    : (how === ATTKS.AD_RUST && completelyrusts(mptr)) ? 'rust'
                      : (how === ATTKS.AD_DCAY && completelyrots(mptr)) ? 'rot'
                        : null;
        if (rxt)
            await pline(`May ${noit_mon_nam(mdef)} ${rxt} in peace.`);
    }
    return;
}

// src/mon.c:3864 ok_to_obliterate() — monsters that should not be
// obliterated by elemental_clog. The C tests the mextra blocks; this port
// also honors the flag fields its monster records actually carry.
function ok_to_obliterate(mtmp) {
    const mdat = game.mons[mtmp.mnum];
    if (mdat === game.mons[PMNAMES.PM_WIZARD_OF_YENDOR] || is_rider(mdat)
        || has_emin(mtmp) || has_epri(mtmp) || has_eshk(mtmp)
        || mtmp.isminion || mtmp.ispriest || mtmp.isshk
        || mtmp === game.u.ustuck || mtmp === game.u.usteed)
        return false;
    return true;
}

// src/mon.c:3878 elemental_clog() — the endgame planes are so full of
// monsters that a monster with no place to go obliterates a less important
// one and takes its spot: an off-plane elemental first, then a home
// elemental, the weakest ordinary hostile, any other hostile, then a pet.
let elemental_clog_msgmv = 0;       /* static long msgmv = 0L */

export async function elemental_clog(mon) {
    let m_lev = 0;
    let m1 = null, m2 = null, m3 = null, m4 = null, m5 = null;
    const zm = null;

    if (In_endgame(game.u.uz)) {
        if (!elemental_clog_msgmv
            || (game.moves - elemental_clog_msgmv) > 200) {
            if (!elemental_clog_msgmv || rn2(2))
                await You_feel('besieged.');
            elemental_clog_msgmv = game.moves;
        }
        /*
         * m1 an elemental from another plane.
         * m2 an elemental from this plane.
         * m3 the least powerful monst encountered in loop so far.
         * m4 some other non-tame monster.
         * m5 a pet.
         */
        for (const mtmp of (game.level.monsters || [])) {
            if (DEADMONSTER(mtmp) || mtmp === mon)
                continue;
            if (mtmp.mx === 0 && mtmp.my === 0)
                continue;
            if (mon_has_amulet(mtmp) || !ok_to_obliterate(mtmp))
                continue;
            const mdat = game.mons[mtmp.mnum];
            if (mdat.mlet === MONSYMS.S_ELEMENTAL) {
                if (!is_home_elemental(mdat)) {
                    if (!m1)
                        m1 = mtmp;
                } else {
                    if (!m2)
                        m2 = mtmp;
                }
            } else {
                if (!mtmp.mtame) {
                    if (!m_lev || mtmp.m_lev < m_lev) {
                        m_lev = mtmp.m_lev;
                        m3 = mtmp;
                    } else if (!m4) {
                        m4 = mtmp;
                    }
                } else {
                    if (!m5)
                        m5 = mtmp;
                    break;
                }
            }
        }
        const mtmp = m1 ? m1 : m2 ? m2 : m3 ? m3 : m4 ? m4 : m5 ? m5 : zm;
        if (mtmp) {
            const mx = mtmp.mx, my = mtmp.my;

            mtmp.mstate = (mtmp.mstate | 0) | MON_OBLITERATE;
            await mongone(mtmp);
            /* places in the code might still reference mtmp->mx, mtmp->my */
            /* mtmp->mx = mtmp->my = 0; */
            await rloc_to(mon, mx, my);           /* note: mon, not mtmp */

        /* last resort - migrate mon to the next plane */
        } else if (!Is_astralevel(game.u.uz)) {
            const dest = { dnum: game.u.uz.dnum, dlevel: game.u.uz.dlevel };
            let target_lev;

            dest.dlevel--;
            target_lev = ledger_no(dest);
            mon.mstate = (mon.mstate | 0) | MON_ENDGAME_MIGR;
            await migrate_mon(mon, target_lev, MIGR_RANDOM);
        }
    }
}

// src/mon.c:3955 mnexto() — move a monster next to the hero: enexto()'s
// two-pass search (whose collect_coords ring shuffles are the draws), then
// rloc_to. Overcrowding sends the monster to limbo; recorded.
export async function mnexto(mtmp, rlocflags) {
    const mm = { x: 0, y: 0 };

    if (mtmp === game.u.usteed) {
        /* Keep your steed in sync with you instead */
        mtmp.mx = game.u.ux;
        mtmp.my = game.u.uy;
        return;
    }

    if (!enexto(mm, game.u.ux, game.u.uy, mtmp.data) || !isok(mm.x, mm.y)) {
        await deal_with_overcrowding(mtmp);
        return;
    }
    /* wizard-mode player can choose destination by setting 'montelecontrol'
       option; enexto()'s value for 'mm' will be the default; 'savemm' is
       used to make sure player doesn't choose hero's location and then
       answer 'y' to the 'override invalid spot' prompt */
    if (game.iflags?.mon_telecontrol) {
        const savemm = { x: mm.x, y: mm.y };

        if (!(await control_mon_tele(mtmp, mm, rlocflags, false)))
            mm.x = savemm.x, mm.y = savemm.y;
    }

    await rloc_to_flag(mtmp, mm.x, mm.y, rlocflags);
    return;
}

// src/mon.c:4031 mnearto() — like mnexto() but around <x,y>; with
// move_other, evict whoever stands there first and re-place them after.
// Returns 0 on failure, 1 on success, 2 when another monster was moved.
// rloc_to_flag is the same remove+place+newsym+set_apparxy reduction
// mnexto uses; the overcrowding fallback goes through elemental_clog in
// the endgame (deal_with_overcrowding, mon.c:3986) and records elsewhere.
export async function mnearto(mtmp, x, y, move_other, rlocflags) {
    let othermon = null;
    let newx, newy;
    const mm = { x: 0, y: 0 };
    let res = 1;

    if (mtmp.mx === x && mtmp.my === y && m_at(x, y) === mtmp)
        return res;

    if (move_other && (othermon = m_at(x, y)) != null) {
        /* take othermon off the map; it might end up immediately returning
           but for the moment it is leaving */
        await mon_leaving_level(othermon);
        othermon.mx = othermon.my = 0; /* 'othermon' is not on the map */
        othermon.mstate = (othermon.mstate | 0) | MON_OFFMAP;
    }

    newx = x;
    newy = y;
    if (!goodpos(newx, newy, mtmp, 0)) {
        /* Actually we have real problems if enexto ever fails. */
        if (!enexto(mm, newx, newy, mtmp.data)
            || !isok(mm.x, mm.y)) {
            if (othermon) {
                /* othermon already had its mx, my set to 0 above
                 * and this would shortly cause a sanity check to fail
                 * if we just return 0 here. The caller only possesses
                 * awareness of mtmp, not othermon. */
                await deal_with_overcrowding(othermon);
            }
            return 0;
        }
        newx = mm.x;
        newy = mm.y;
    }
    await rloc_to_flag(mtmp, newx, newy, rlocflags);

    if (move_other && othermon) {
        res = 2; /* moving another monster out of the way */
        /* 'move_other'==FALSE this time; fail rather than recurse */
        if (!(await mnearto(othermon, x, y, false, rlocflags)))
            await deal_with_overcrowding(othermon);
    }

    return res;
}

/* ==== shapechanger creation (src/mon.c) ==== */

/* animal_list for pick_animal(): every is_animal permonst, built once.
   src/mon.c:4837 — LOW_PM to SPECIAL_PM (330), is_animal is M1_ANIMAL
   (0x40000); this list held 62 entries instead of C's 98 because it used a
   wrong bit and a wrong bound, so every chameleon form re-roll drew a
   different modulus. */
let _animal_list = null;
function mon_animal_list() {
    _animal_list = [];
    for (let i = 0; i < PMNAMES.SPECIAL_PM; i++)
        if (game.mons[i] && is_animal(game.mons[i]))
            _animal_list.push(i);
}
const SPECIAL_PM_MON = PMNAMES?.SPECIAL_PM ?? 330;

// src/mon.c:4855 pick_animal()
function pick_animal() {
    if (!_animal_list)
        mon_animal_list();
    return _animal_list[rn2(_animal_list.length)];
}

// src/mon.c:4872 decide_to_shapeshift() — once per turn from m_calcdistress:
// a regular shapeshifter re-rolls its form when mspec_used is spent; a
// vampshifter manages the vampire/bat/fog/wolf cycle by health.
export async function decide_to_shapeshift(mon) {
    let ptr = null;
    let mndx;
    const was_female = mon.female;
    let dochng = false;

    if (!is_vampshifter_mon(mon)) {
        /* regular shapeshifter; 'ptr' is Null */
        if (!mon.mspec_used && !rn2(6)) {
            dochng = true;
            mon.mspec_used = 3 + rn2(10);
        }
    } else if (!(mon.mstrategy & STRAT_WAITFORU)) {
        /* The vampire has to be in good health (mhp) to maintain
         * its shifted form.
         *
         * If we're shifted and getting low on hp, maybe shift back, or
         * if we're a fog cloud at full hp, maybe pick a different shape.
         * If we're not already shifted and in good health, maybe shift.
         */
        if (game.mons[mon.mnum].mlet !== MONSYMS.S_VAMPIRE) {
            if ((mon.mhp <= Math.trunc((mon.mhpmax + 5) / 6)) && rn2(4)
                && ismnum(mon.cham)) {
                ptr = game.mons[mon.cham];
                dochng = true;
            } else if (mon.mnum === PMNAMES.PM_FOG_CLOUD
                       && mon.mhp === mon.mhpmax && !rn2(4)
                       && (!canseemon(mon)
                           || mdistu(mon) > BOLT_LIM * BOLT_LIM)) {
                /* if a fog cloud, maybe change to wolf or vampire bat;
                   those are more likely to take damage--at least when
                   tame--and then switch back to vampire; they'll also
                   switch to fog cloud if they encounter a closed door */
                mndx = pickvampshape(mon);
                if (ismnum(mndx)) {
                    ptr = game.mons[mndx];
                    dochng = (mndx !== mon.mnum);
                }
            }
            const { closed_door } = await import('./cmd.js');
            if (dochng && amorphous(game.mons[mon.mnum])
                && closed_door(mon.mx, mon.my)) {
                /* mon.c:4917 — an amorphous form re-solidifying inside a
                   closed doorway is teleported off it first: enexto()'s
                   collect_coords shuffles draw, then rloc_to(). */
                const new_xy = { x: 0, y: 0 };
                const { enexto } = await import('./teleport.js');
                if (enexto(new_xy, mon.mx, mon.my, ptr)) {
                    /* rloc_to(mon, new_xy.x, new_xy.y) */
                    remove_monster(mon.mx, mon.my);
                    const oldx = mon.mx, oldy = mon.my;
                    place_monster(mon, new_xy.x, new_xy.y);
                    newsym(oldx, oldy);
                    newsym(mon.mx, mon.my);
                }
            }
        } else {
            if (mon.mhp >= Math.trunc(9 * mon.mhpmax / 10) && !rn2(6)
                && (!canseemon(mon)
                    || mdistu(mon) > BOLT_LIM * BOLT_LIM))
                dochng = true; /* 'ptr' stays Null */
        }
    }
    if (dochng) {
        if (await newcham(mon, ptr, NC_SHOW_MSG)) {
            /* for vampshift, override the 10% chance for sex change
               (by forcing original gender in case that occurred) */
            if (is_vampshifter_mon(mon)) {
                ptr = game.mons[mon.mnum];
                if (!is_male(ptr) && !is_female(ptr) && !is_neuter(ptr))
                    mon.female = was_female;
            }
        }
    }
}

// src/mon.c:4941 pickvampshape()
function pickvampshape(mon) {
    let mndx = mon.cham, wolfchance = 10;
    // Rogue levels avoid lowercase wolf and fog-cloud symbols.
    const uppercase_only = Is_rogue_level(game.u.uz);

    switch (mndx) {
    case PMNAMES.PM_VLAD_THE_IMPALER:
        // Keep Vlad in a form which can carry the Candelabrum.
        if (mon_has_special(mon))
            break;
        wolfchance = 3;
        /* FALLTHRU */
    case PMNAMES.PM_VAMPIRE_LEADER:
        if (!rn2(wolfchance) && !uppercase_only
            // Don't choose a walking form that would drown or burn.
            && !is_pool_or_lava(mon.mx, mon.my)) {
            mndx = PMNAMES.PM_WOLF;
            break;
        }
        /* FALLTHRU */
    case PMNAMES.PM_VAMPIRE:
        mndx = (!rn2(4) && !uppercase_only) ? PMNAMES.PM_FOG_CLOUD : PMNAMES.PM_VAMPIRE_BAT;
        break;
    }
    // Genocide short-circuits the random return from an alternate form.
    if ((game.mvitals[mndx].mvflags & G_GENOD) !== 0
        || (mon.data !== game.mons[mon.cham] && !rn2(4)))
        return mon.cham;
    return mndx;
}

// src/mon.c:5015 isspecmon() — nonshapechangers who warrant special
// polymorph handling.
function isspecmon(mon) {
    return (mon.isshk || mon.ispriest || mon.isgd
            || mon.m_id === game.quest_status?.leader_m_id);
}

// src/mon.c:5024 validspecmon()
export function validspecmon(mon, mndx) {
    if (mndx === NON_PM)
        return true; /* caller wants random */

    if (!accept_newcham_form(mon, mndx))
        return false; /* geno'd or !polyok */

    if (isspecmon(mon)) {
        const ptr = game.mons[mndx];

        /* reject notake because object manipulation is expected
           and nohead because speech capability is expected */
        if (notake(ptr) || !has_head(ptr))
            return false;
    }
    return true; /* potential new form is ok */
}

// src/mon.c:5028 validvamp()
export function validvamp(mon, mndx, monclass) {
    if (!is_vampshifter(mon))
        return validspecmon(mon, mndx.v);

    if (mon.cham === PMNAMES.PM_VLAD_THE_IMPALER && mon_has_special(mon)) {
        mndx.v = PMNAMES.PM_VLAD_THE_IMPALER;
        return true;
    }
    if (ismnum(mndx.v) && is_shapeshifter(game.mons[mndx.v])) {
        mndx.v = mon.cham;
        return true;
    }
    if (mndx.v === PMNAMES.PM_WOLF)
        return mon.cham !== PMNAMES.PM_VAMPIRE;
    if (mndx.v === PMNAMES.PM_FOG_CLOUD || mndx.v === PMNAMES.PM_VAMPIRE_BAT)
        return true;

    switch (monclass) {
    case MONSYMS.S_VAMPIRE:
        mndx.v = mon.cham;
        break;
    case MONSYMS.S_BAT:
        mndx.v = PMNAMES.PM_VAMPIRE_BAT;
        break;
    case MONSYMS.S_VORTEX:
        mndx.v = PMNAMES.PM_FOG_CLOUD;
        break;
    case MONSYMS.S_DOG:
        if (mon.cham !== PMNAMES.PM_VAMPIRE) {
            mndx.v = PMNAMES.PM_WOLF;
            break;
        }
        /* FALLTHROUGH */
    default:
        mndx.v = NON_PM;
        break;
    }
    return mndx.v !== NON_PM;
}

// src/mon.c:5078 wiz_force_cham_form()
async function wiz_force_cham_form(mon) {
    let prompt = `Change ${noit_mon_nam(mon)}`;
    const cmode = game.iflags.getpos_coords !== GPCOORDS_NONE
        ? game.iflags.getpos_coords : GPCOORDS_MAP;
    const parttwo = ` @ ${coord_desc(mon.mx, mon.my, cmode)} into what?`;
    prompt = prompt.slice(0, QBUFSZ - 1 - parttwo.length) + parttwo;

    const mndx = { v: NON_PM };
    let monclass, tryct = 5;
    do {
        if (tryct === 4 && prompt.length + ' kind of monster'.length < QBUFSZ)
            prompt = prompt.slice(0, -1) + ' kind of monster?';
        monclass = 0;
        const answer = mungspaces(await getlin(prompt));
        if (answer[0] === '\x1b')
            break;
        if (answer === '*' || answer.toLowerCase() === 'random') {
            mndx.v = NON_PM;
            break;
        }
        mndx.v = name_to_mon(answer);
        if (mndx.v === NON_PM) {
            const found = name_to_monclass(answer);
            monclass = found.monclass;
            mndx.v = found.which;
            if (monclass && mndx.v === NON_PM)
                mndx.v = mkclass_poly(monclass);
        }
        if (ismnum(mndx.v)) {
            if (validvamp(mon, mndx, monclass))
                break;
            mndx.v = NON_PM;
        }
        await pline("It can't become that.");
    } while (--tryct > 0);

    if (!tryct)
        await pline(thats_enough_tries);
    if (is_vampshifter(mon) && !validvamp(mon, mndx, monclass))
        mndx.v = pickvampshape(mon);
    return mndx.v;
}

// src/mon.c:5157 select_newcham_form()
export function select_newcham_form(mon) {
    let mndx = -1;
    switch (mon.cham) {
    case PMNAMES.PM_SANDESTIN:
        if (rn2(7))
            mndx = pick_nasty(game.mons[PMNAMES.PM_ARCHON].difficulty - 1);
        break;
    case PMNAMES.PM_DOPPELGANGER:
        if (!rn2(7)) {
            mndx = pick_nasty(
                game.mons[PMNAMES.PM_JABBERWOCK].difficulty - 1);
        } else if (rn2(3)) { /* role monsters */
            mndx = tt_doppel(mon);
        } else if (!rn2(3)) { /* quest guardians */
            mndx = rn1(PMNAMES.PM_APPRENTICE - PMNAMES.PM_STUDENT + 1,
                       PMNAMES.PM_STUDENT);
            /* avoid own role's guardian */
            if (mndx === guardnum_of_urole())
                mndx = -1;
        } else { /* general humanoids */
            let tryct = 5;
            do {
                mndx = rn1(SPECIAL_PM_MON - 0 /* LOW_PM */, 0);
                if (humanoid(game.mons[mndx]) && polyok(game.mons[mndx]))
                    break;
            } while (--tryct > 0);
            if (!tryct)
                mndx = -1;
        }
        break;
    case PMNAMES.PM_CHAMELEON:
        if (!rn2(3))
            mndx = pick_animal();
        break;
    case PMNAMES.PM_VLAD_THE_IMPALER:
    case PMNAMES.PM_VAMPIRE_LEADER:
    case PMNAMES.PM_VAMPIRE:
        mndx = pickvampshape(mon);
        break;
    case NON_PM: { /* ordinary */
        const m_armr = which_armor(mon, W_ARM);

        if (m_armr && Is_dragon_scales(m_armr))
            mndx = PMNAMES.PM_GRAY_DRAGON + m_armr.otyp - ONAMES.GRAY_DRAGON_SCALES;
        else if (m_armr && Is_dragon_mail(m_armr))
            mndx = PMNAMES.PM_GRAY_DRAGON + m_armr.otyp - ONAMES.GRAY_DRAGON_SCALE_MAIL;
        break;
    }
    }

    const finishSelection = (mndx) => {
        /* The Rogue uppercase clause is part of C's AND condition. */
        if (mndx === -1) {
            let tryct = 50;
            do {
                mndx = rn1(SPECIAL_PM_MON - 0 /* LOW_PM */, 0);
            } while (--tryct > 0 && !validspecmon(mon, mndx)
                     && (tryct > 40 && Is_rogue_level(game.u.uz)
                         && !/[A-Z]/.test(def_monsyms[game.mons[mndx].mlet] ?? '')));
        }
        return mndx;
    };
    if (game.wizard && game.flags.monpolycontrol)
        return wiz_force_cham_form(mon).then(finishSelection);
    return finishSelection(mndx);
}

// src/mon.c:5228 accept_newcham_form() — mdat or null.
function accept_newcham_form(mon, mndx) {
    if (mndx === NON_PM || mndx < 0)
        return null;
    const mdat = game.mons[mndx];
    if (((game.mvitals?.[mndx]?.mvflags ?? 0) & G_GENOD) !== 0)
        return null;
    if (mndx === PMNAMES.PM_ORC || mndx === PMNAMES.PM_GIANT
        || mndx === PMNAMES.PM_ELF || mndx === PMNAMES.PM_HUMAN)
        return null; /* is_placeholder */
    /* select_newcham_form() might deliberately pick a player
       character type (random selection never does) which
       polyok() rejects, so we need a special case here */
    if (is_mplayer(mdat))
        return mdat;
    /* shapeshifters are rejected by polyok() but allow a shapeshifter
       to take on its 'natural' form */
    if ((mdat.mflags2 & MFLAGS.M2_SHAPESHIFTER) !== 0
        && (mon.cham ?? NON_PM) >= 0 && mndx === mon.cham)
        return mdat;
    /* polyok() rules out M2_NOPOLY */
    return polyok(mdat) ? mdat : null;
}

// src/mon.c:5255 mgender_from_permonst()
export function mgender_from_permonst(mtmp, mdat) {
    if (mdat.mflags2 & 0x10000 /* M2_MALE */) {
        mtmp.female = 0;
    } else if (mdat.mflags2 & 0x20000 /* M2_FEMALE */) {
        mtmp.female = 1;
    } else if (!(mdat.mflags2 & 0x40000 /* M2_NEUTER */)) {
        /* the roll fires before the vampire exemption is tested */
        if (!rn2(10) && !(mtmp.cham >= 0
                          && is_vampshifter_mon(mtmp)))
            mtmp.female = mtmp.female ? 0 : 1;
    }
}

const is_vampshifter_mon = (m) => m.cham === PMNAMES.PM_VAMPIRE
    || m.cham === PMNAMES.PM_VAMPIRE_LEADER
    || m.cham === PMNAMES.PM_VLAD_THE_IMPALER;

function restore_stoning_shapechanger(mtmp) {
    mtmp.mcanmove = 1;
    mtmp.mfrozen = 0;
    mtmp.mhpmax = Math.max(mtmp.mhpmax | 0, (mtmp.m_lev | 0) + 1, 10);
    mtmp.mhp = mtmp.mhpmax;
}

// src/mon.c:3766 vamp_stone(). A shifted vampire family member gets one
// chance to resume its natural form before petrification. Other
// shapechangers, notably sandestins, do the same when their natural form has
// intrinsic stone resistance.
export async function vamp_stone(mtmp) {
    if (is_vampshifter_mon(mtmp)) {
        const mndx = mtmp.cham;
        const x = mtmp.mx, y = mtmp.my;

        if (ismnum(mndx) && mndx !== mtmp.mnum
            && !((game.mvitals?.[mndx]?.mvflags ?? 0) & G_GENOD)) {
            const olddata = mtmp.data;
            const oldname = x_monnam(
                mtmp, ARTICLE_NONE, null,
                SUPPRESS_SADDLE | SUPPRESS_HALLUCINATION
                    | SUPPRESS_INVISIBLE | SUPPRESS_IT,
                false);
            const motion = amorphous(olddata) ? 'coalesces on the'
                : is_flyer(olddata) ? 'drops to the'
                                    : 'writhes on the';
            const firstMessage = `The lapidifying ${oldname} ${motion} ${
                surface(x, y)}`;

            restore_stoning_shapechanger(mtmp);
            if (engulfing_u(mtmp)) {
                const { expels } = await import('./mhitu.js');
                await expels(mtmp, olddata, false);
            }
            if (amorphous(olddata)) {
                const { closed_door } = await import('./cmd.js');
                if (closed_door(mtmp.mx, mtmp.my)) {
                    const new_xy = { x: 0, y: 0 };
                    if (enexto(new_xy, mtmp.mx, mtmp.my, game.mons[mndx]))
                        await rloc_to_flag(mtmp, new_xy.x, new_xy.y, 0);
                }
            }
            if (canspotmon(mtmp)) {
                await pline(`${firstMessage}!`);
                await display_nhwindow_message();
            }
            await newcham(mtmp, game.mons[mndx], NO_NC_FLAGS);
            mtmp.cham = mtmp.mnum === mndx ? NON_PM : mndx;
            if (canspotmon(mtmp)) {
                await pline(`${Amonnam(mtmp)} rises from the ${
                    surface(mtmp.mx, mtmp.my)} with renewed agility!`);
            }
            newsym(mtmp.mx, mtmp.my);
            return false;
        }
    } else if (ismnum(mtmp.cham)
               && ((game.mons[mtmp.cham]?.mresists ?? 0)
                   & MFLAGS.MR_STONE)) {
        restore_stoning_shapechanger(mtmp);
        await newcham(mtmp, game.mons[mtmp.cham], NC_SHOW_MSG);
        newsym(mtmp.mx, mtmp.my);
        return false;
    }
    return true;
}

/* rndmonst/newmonhp live in makemon.js which imports this file; wired */
let mon_fns_cham = null;
export function mon_wire_cham(fns) { mon_fns_cham = fns; }

// src/mon.c:5796 usmellmon(), used when a monster changes into an unseen
// form. The species exclusions prevent a unicorn or jellyfish from falling
// through to the generic class message.
export async function usmellmon(mdat) {
    if (!mdat || !olfaction(game.youmonst.data))
        return false;

    const mndx = mdat.pmidx;
    let nonspecific = false;

    switch (mndx) {
    case PMNAMES.PM_ROTHE:
    case PMNAMES.PM_MINOTAUR:
        await You('notice a bovine smell.');
        return true;
    case PMNAMES.PM_CAVE_DWELLER:
    case PMNAMES.PM_BARBARIAN:
    case PMNAMES.PM_NEANDERTHAL:
        await You('smell body odor.');
        return true;
    case PMNAMES.PM_HORNED_DEVIL:
    case PMNAMES.PM_BALROG:
    case PMNAMES.PM_ASMODEUS:
    case PMNAMES.PM_DISPATER:
    case PMNAMES.PM_YEENOGHU:
    case PMNAMES.PM_ORCUS:
        return false;
    case PMNAMES.PM_HUMAN_WEREJACKAL:
    case PMNAMES.PM_HUMAN_WERERAT:
    case PMNAMES.PM_HUMAN_WEREWOLF:
    case PMNAMES.PM_WEREJACKAL:
    case PMNAMES.PM_WERERAT:
    case PMNAMES.PM_WEREWOLF:
    case PMNAMES.PM_OWLBEAR:
        await You("detect an odor reminiscent of an animal's den.");
        return true;
    case PMNAMES.PM_STEAM_VORTEX:
        await You('smell steam.');
        return true;
    case PMNAMES.PM_GREEN_SLIME:
        await pline('Something stinks.');
        return true;
    case PMNAMES.PM_VIOLET_FUNGUS:
    case PMNAMES.PM_SHRIEKER:
        await You('smell mushrooms.');
        return true;
    case PMNAMES.PM_WHITE_UNICORN:
    case PMNAMES.PM_GRAY_UNICORN:
    case PMNAMES.PM_BLACK_UNICORN:
    case PMNAMES.PM_JELLYFISH:
        return false;
    default:
        nonspecific = true;
        break;
    }

    if (!nonspecific)
        return false;

    switch (mdat.mlet) {
    case MONSYMS.S_DOG:
        await You('notice a dog smell.');
        return true;
    case MONSYMS.S_DRAGON:
        await You('smell a dragon!');
        return true;
    case MONSYMS.S_FUNGUS:
        await pline('Something smells moldy.');
        return true;
    case MONSYMS.S_UNICORN:
        await You(`detect a${mndx === PMNAMES.PM_PONY ? 'n' : ' strong'} odor reminiscent of a stable.`);
        return true;
    case MONSYMS.S_ZOMBIE:
        await You('smell rotting flesh.');
        return true;
    case MONSYMS.S_EEL:
        await You('smell fish.');
        return true;
    case MONSYMS.S_ORC: {
        const heroIsOrc = is_orc(game.youmonst.data)
            || game.urace?.filecode === 'Orc';
        if (heroIsOrc)
            await You('notice an attractive smell.');
        else
            await pline('A foul stench makes you feel a little nauseated.');
        return true;
    }
    default:
        return false;
    }
}

// src/mon.c:5278 newcham(). Return a number when all work finishes inline;
// input and asynchronous effects return their completion to the caller.
export function newcham(mtmp, mdat, ncflags) {
    const polyspot = !!(ncflags & NC_VIA_WAND_OR_SPELL);
    let msg = !!(ncflags & NC_SHOW_MSG);
    const seenorsensed = canspotmon(mtmp);
    const olddata = mtmp.data;
    let mndx, tryct = 20;

    if (mtmp.cham === NON_PM) {
        if (is_rider(olddata))
            return 0;
        if (mbirth_limit(monsndx(olddata)) < MAXMONNO)
            return 0;
        if (mtmp.mcan && !Protection_from_shape_changers()) {
            mtmp.cham = pm_to_cham(monsndx(mtmp.data));
            if (mtmp.cham !== NON_PM)
                mtmp.mcan = 0;
        }
    }

    const oldname = msg
        ? upstart(x_monnam(mtmp, mtmp.mtame ? ARTICLE_YOUR : ARTICLE_THE,
                           null, SUPPRESS_SADDLE, false))
        : '';
    const l_oldname = x_monnam(mtmp, ARTICLE_THE, null,
                              has_mgivenname(mtmp) ? SUPPRESS_SADDLE : 0, false);

    function acceptSelection(choice) {
        mndx = choice;
        mdat = accept_newcham_form(mtmp, mndx);
        if (tryct > 15 && Is_rogue_level(game.u.uz)
            && mdat && !/[A-Z]/.test(def_monsyms[mdat.mlet]))
            mdat = null;
        if (!mdat)
            --tryct;
        return mdat;
    }

    function selectForm() {
        while (tryct > 0) {
            const choice = select_newcham_form(mtmp);
            if (choice instanceof Promise)
                return choice.then((mndx) => acceptSelection(mndx)
                    ? changeForm() : selectForm());
            if (acceptSelection(choice))
                return changeForm();
        }
        return 0;
    }

    function changeForm() {
        if (mdat === olddata)
            return 0;

        mgender_from_permonst(mtmp, mdat);
        if (In_endgame(game.u.uz) && is_mplayer(olddata) && has_mgivenname(mtmp)) {
            const name = MGIVENNAME(mtmp), rank = name.indexOf(' the ');
            if (rank >= 0) {
                if (mtmp.mextra?.mgivenname)
                    mtmp.mextra.mgivenname = name.slice(0, rank);
                else
                    mtmp.mgivenname = name.slice(0, rank);
            }
        }

        if (mtmp.wormno) {
            const mx = mtmp.mx, my = mtmp.my;
            wormgone(mtmp);
            place_monster(mtmp, mx, my);
        }
        if (M_AP_TYPE(mtmp) && mdat.mlet !== MONSYMS.S_MIMIC)
            seemimic(mtmp);

        /* Give the new form the same proportion of HP as the old one. */
        const hpn = mtmp.mhp, hpd = mtmp.mhpmax;
        mon_fns_cham.newmonhp(mtmp, mndx);
        mtmp.mhp = Math.trunc((hpn * mtmp.mhp) / hpd);
        if (mtmp.mhp < 0 || mtmp.mhp > mtmp.mhpmax)
            mtmp.mhp = mtmp.mhpmax;
        if (!mtmp.mhp)
            mtmp.mhp = 1;

        set_mon_data(mtmp, mdat);
        if (mtmp.mleashed) {
            if (!leashable(mtmp))
                return m_unleash(mtmp, true).then(finishChange);
            update_inventory();
        }
        return finishChange();
    }

    function finishChange() {
        if (emits_light(olddata) !== emits_light(mdat)) {
            if (emits_light(olddata))
                del_light_source(LS_MONSTER, mtmp.m_id);
            if (emits_light(mdat))
                new_light_source(mtmp.mx, mtmp.my, emits_light(mdat),
                                 LS_MONSTER, mtmp.m_id);
        }
        if (!mtmp.perminvis || pm_invisible(olddata))
            mtmp.perminvis = pm_invisible(mdat);
        mtmp.minvis = mtmp.invis_blkd ? 0 : mtmp.perminvis;
        if (mtmp.mundetected) {
            const hidden = hideunder(mtmp);
            if (hidden instanceof Promise)
                return hidden.then(finishRelease);
        }
        return finishRelease();
    }

    function finishRelease() {
        if (game.u.ustuck === mtmp) {
            return (async () => {
                if (game.u.uswallow) {
                    if (!attacktype(mdat, ATTKS.AT_ENGL)) {
                        if (!noncorporeal(mdat) && !is_whirly(mdat)
                            && !(amorphous(mdat) || mdat.mlet === MONSYMS.S_LIGHT)) {
                            const msgtrail = is_vampshifter(mtmp)
                                ? ` which was a shapeshifted ${noname_monnam(mtmp, ARTICLE_NONE)}`
                                : digests(mdat) ? "'s stomach" : '';
                            await You(`${amorphous(olddata) || is_whirly(olddata)
                                ? 'emerge from' : 'break out of'} ${l_oldname}${msgtrail}!`);
                            msg = false;
                            mtmp.mhp = 1;
                        }
                        const { expels } = await import('./mhitu.js');
                        await expels(mtmp, olddata, false);
                    } else {
                        const { swallowed } = await import('./display.js');
                        await swallowed(0);
                    }
                } else if ((!sticks(mdat) && !sticks(game.youmonst.data))
                           || unsolid(mdat)) {
                    await unstuck(mtmp);
                }
                return finishDisplay();
            })();
        }
        return finishDisplay();
    }

    function finishDisplay() {
        if (mdat === game.mons[PMNAMES.PM_LONG_WORM]
            && (mtmp.wormno = get_wormno()) !== 0) {
            worm_wire(goodpos);
            initworm(mtmp, rn2(5));
            place_worm_tail_randomly(mtmp, mtmp.mx, mtmp.my);
        }
        mtmp.meverseen = 0;
        const pending = newsym(mtmp.mx, mtmp.my);
        const finish = () => msg ? showChange().then(finishEquipment)
                                : finishEquipment();
        return pending ? pending.then(finish) : finish();
    }

    async function showChange() {
        if (!canspotmon(mtmp)) {
            if (seenorsensed)
                await pline_mon(mtmp, `${oldname} disappears!`);
            await usmellmon(mdat);
        } else if (!seenorsensed) {
            const newname = x_monnam(
                mtmp, mtmp.mtame ? ARTICLE_YOUR : ARTICLE_A, null, 0, false);
            await pline_mon(mtmp, `${upstart(newname)} appears!`);
        } else {
            await pline_mon(mtmp, `${oldname} turns into ${noname_monnam(mtmp, ARTICLE_A)}!`);
        }
    }

    function finishEquipment() {
        if (mtmp.cham === NON_PM && mdat.mlet === MONSYMS.S_VAMPIRE
            && !Protection_from_shape_changers())
            mtmp.cham = pm_to_cham(mndx);

        /* These helpers finish inline without equipment. Their entry RNG
           must precede makemon's remaining creation work. */
        const had_wep = !!MON_WEP(mtmp);
        const unwield = possibly_unwield(mtmp, polyspot);
        return had_wep ? unwield.then(breakArmor) : breakArmor();
    }

    function breakArmor() {
        const had_worn = !!mtmp.misc_worn_check || mtmp === game.u.usteed;
        const broke = mon_break_armor(mtmp, polyspot);
        return had_worn ? broke.then(selfTouch) : selfTouch();
    }

    function selfTouch() {
        if (!(mtmp.misc_worn_check & W_ARMG)) {
            const had_wep = !!MON_WEP(mtmp);
            const touch = mselftouch(mtmp, 'No longer petrify-resistant, ',
                                     !game.context?.mon_moving);
            if (had_wep)
                return touch.then(finishInventory);
        }
        return finishInventory();
    }

    function finishInventory() {
        check_gear_next_turn(mtmp);
        /* A floor effect can kill the monster and drop its other items. */
        if (mtmp.minvent?.some(obj => obj.otyp === ONAMES.BOULDER)
            && !throws_rocks(mdat)) {
            return (async () => {
                for (const otmp of [...mtmp.minvent]) {
                    if (DEADMONSTER(mtmp))
                        break;
                    if (otmp.otyp === ONAMES.BOULDER) {
                        if (polyspot)
                            bypass_obj(otmp);
                        obj_extract_self(otmp);
                        if (await flooreffects(otmp, mtmp.mx, mtmp.my, ''))
                            continue;
                        await place_object(otmp, mtmp.mx, mtmp.my);
                    }
                }
                return finishSteed();
            })();
        }
        return finishSteed();
    }

    function finishSteed() {
        return mtmp === game.u.usteed
            ? poly_steed(mtmp, olddata).then(finishFear) : finishFear();
    }

    function finishFear() {
        if (game.context?.mon_moving) {
            if (!u_at(mtmp.mux, mtmp.muy))
                set_apparxy_ref(mtmp);
            if (!mtmp.mpeaceful
                && onscary(mtmp.mux, mtmp.muy, mtmp)
                && monnear(mtmp, mtmp.mux, mtmp.muy))
                return monflee(mtmp, rn1(9, 2), true, true).then(() => 1);
        }
        return 1;
    }

    if (!mdat)
        return selectForm();
    mndx = monsndx(mdat);
    if (game.mvitals[mndx].mvflags & G_GENOD)
        return 0;
    return changeForm();
}

// src/mon.c:4367 wake_nearby() / wake_nearto_core() — noise wakes monsters
// within u.ulevel*20 squared distance. Draw-neutral, but the waking matters:
// a monster left asleep moves differently on every later turn.
export async function wake_nearby(petcall) {
    await wake_nearto_core(game.u.ux, game.u.uy, game.u.ulevel * 20, petcall);
}

export async function wake_nearto_core(x, y, distance, petcall) {
    /* C walks the fmon chain; this port keeps it as game.level.monsters,
       newest-first (see makemon.js's unshift). There is no game.fmon. */
    for (const mtmp of (game.level?.monsters || [])) {
        if (DEADMONSTER(mtmp))
            continue;
        if (distance === 0 || dist2(mtmp.mx, mtmp.my, x, y) < distance) {
            /* sleep for N turns uses mtmp->mfrozen, but so does paralysis
               so we leave mfrozen monsters alone */
            await wake_msg(mtmp, false);
            mtmp.msleeping = 0; /* wake indeterminate sleep */
            if (!(game.mons[mtmp.mnum].geno & G_UNIQ))
                mtmp.mstrategy &= ~STRAT_WAITMASK; /* wake 'meditation' */
            if (game.context?.mon_moving || !petcall)
                continue;
            if (mtmp.mtame) {
                if (!mtmp.isminion)
                    (mtmp.edog ||= {}).whistletime = game.moves;
                /* src/mon.c:4393 — "Fix up a pet who is stuck 'fleeing' its
                   master". Skipping this left the pet's mtrack ring holding
                   stale squares, and m_move's backtrack test reads the INDEX
                   of the matching entry: `rn2(4 * (cnt - j))`. A stale ring
                   matches at the wrong j and draws the wrong modulus. */
                mon_track_clear(mtmp);
            }
        }
    }
    disturb_buried_zombies(x, y);
}

// src/mon.c:4402 wake_nearto()
export async function wake_nearto(x, y, distance) {
    await wake_nearto_core(x, y, distance, false);
}

// src/mon.c:4649 restore_cham() — reloaded shapechanger bookkeeping.
export async function restore_cham(mon) {
    if (Protection_from_shape_changers() || mon.mcan) {
        /* force chameleon or mimic to revert to its natural shape */
        await normal_shape(mon);
    } else if ((mon.cham ?? NON_PM) === NON_PM) {
        /* chameleon doesn't change shape here, just gets allowed to do so;
           pm_to_cham: only M2_SHAPESHIFTER species map to themselves */
        const ptr = game.mons[mon.mnum];
        if (ptr && (ptr.mflags2 & MFLAGS.M2_SHAPESHIFTER))
            mon.cham = mon.mnum;
    }
}

// src/mon.c:4806 hide_monst() — unwatched hiders may hide again.
export function hide_monst(mon) {
    const ptr = game.mons[mon.mnum];
    const hider_under = hides_under(ptr) || ptr.mlet === MONSYMS.S_EEL;

    if ((is_hider(ptr) || hider_under)
        && !(mon.mundetected || M_AP_TYPE(mon))) {
        const x = mon.mx, y = mon.my;
        const save_viz = game.viz_array[y][x];

        /* override vision, forcing hero to be unable to see monster's spot */
        game.viz_array[y][x] &= ~(IN_SIGHT | COULD_SEE);
        if (is_hider(ptr))
            restrap(mon);
        /* try again if mimic missed its 1/3 chance to hide */
        if (ptr.mlet === MONSYMS.S_MIMIC && !M_AP_TYPE(mon))
            restrap(mon);
        game.viz_array[y][x] = save_viz;
        if (hider_under) {
            const hidden = hideunder(mon);
            if (hidden && typeof hidden.then === 'function')
                return hidden.then(() => {});
        }
    }
}

// src/mon.c:4552 get_iter_mons() — iterate all living monsters on the
// current level, calling bfunc for each until one returns true; returns
// that monster or null. The list is snapshotted the way C's nmon walk
// tolerates a mid-loop removal.
export async function get_iter_mons(bfunc) {
    for (const mtmp of [...(game.level?.monsters || [])]) {
        if (DEADMONSTER(mtmp) || mon_offmap(mtmp))
            continue;
        if (await bfunc(mtmp))
            return mtmp;
    }
    return null;
}

// src/mon.c:2696 mon_leaving_level(), bookkeeping for a monster leaving the
// level by migration or death: off the map, unstuck, mimicry revealed.
export async function mon_leaving_level(mon) {
    const mx = mon.mx, my = mon.my;
    /* svl.level.monsters[mx][my]: the raw grid, which still holds a monster
       whose mhp mondead() has already zeroed (m_at() filters those out) */
    const onmap = (isok(mx, my) && game.level?.monAt?.get(`${mx},${my}`) === mon);

    /* to prevent an infinite relobj-flooreffects-hmon-killed loop */
    mon.mtrapped = 0;
    /* mon is not swallowing or holding you nor held by you; the await is
       taken only when there is something to release so that the synchronous
       level-creation callers of mongone() (statue templates) see the map
       removal below before they continue */
    if (game.u.ustuck === mon)
        await unstuck(mon);

    /* vault guard might be at <0,0> */
    if (onmap || mon === game.level?.monAt?.get('0,0')) {
        if (mon.wormno)
            remove_worm(mon);
        else
            remove_monster(mx, my);
    }
    if (onmap) {
        mon.mundetected = 0; /* for migration; doesn't matter for death */
        /* mimic must be revealed if it is going to migrate to another level
           or it is accompanying the hero to another level */
        if (mon.m_ap_type !== M_AP_NOTHING && mon.m_ap_type !== M_AP_MONSTER)
            seemimic(mon);
        /* if mon is pinned by a boulder, removing mon lets boulder drop;
           fill_pit()'s own guard, tested here so the await is only taken
           when a boulder can settle */
        {
            const t = t_at(mx, my);
            if (t && is_pit(t.ttyp) && sobj_at(ONAMES.BOULDER, mx, my))
                await fill_pit(mx, my);
        }
        newsym(mx, my);
    }
    if (mon === game.context?.polearm?.hitmon)
        game.context.polearm.hitmon = null;
}

// src/mon.c:2515 replmon(), replace a monster record and its references.
export async function replmon(mtmp, mtmp2) {
    for (const otmp of mtmp2.minvent || []) {
        if (otmp.where !== OBJ_MINVENT || otmp.ocarry !== mtmp)
            await impossible('replmon: minvent inconsistency');
        otmp.ocarry = mtmp2;
    }
    mtmp.minvent = null;
    if (game.context.polearm?.hitmon === mtmp)
        game.context.polearm.hitmon = mtmp2;

    await relmon(mtmp, null);

    if (mtmp !== game.u.usteed)
        place_monster(mtmp2, mtmp2.mx, mtmp2.my);
    if (mtmp2.wormno)
        place_wsegs(mtmp2, mtmp);
    if (emits_light(mtmp2.data)) {
        /* C prepends the new pointer-owned light then removes the old one.
           JS stores numeric IDs, which montraits preserves across this swap;
           remove first so deletion cannot select the new light instead. */
        del_light_source(LS_MONSTER, mtmp.m_id);
        new_light_source(mtmp2.mx, mtmp2.my, emits_light(mtmp2.data),
                         LS_MONSTER, mtmp2.m_id);
    }
    game.level.monsters.unshift(mtmp2);
    if (game.u.ustuck === mtmp)
        set_ustuck(mtmp2);
    if (game.u.usteed === mtmp)
        game.u.usteed = mtmp2;
    if (mtmp2.isshk)
        replshk(mtmp, mtmp2);
    /* dealloc_monst(mtmp): all live references have been detached above. */
}

// src/mon.c:2561 relmon(), take a monster off the level's monster list,
// prepending it to migrating_mons or mydogs when a list is given.
export async function relmon(mon, monst_list) {
    if (!(game.level?.monsters || []).length)
        throw new Error('relmon: no fmon available.');

    await mon_leaving_level(mon);

    const idx = game.level.monsters.indexOf(mon);
    if (idx < 0)
        throw new Error('relmon: mon not in list.');
    game.level.monsters.splice(idx, 1);

    if (monst_list) /* put on migrating_mons or mydogs */
        monst_list.unshift(mon);
}

// src/mon.c:2597 copy_mextra(). The extension structs contain value fields;
// eshk.bill_p is the one pointer, copied without cloning its target in C.
export function copy_mextra(mtmp2, mtmp1) {
    if (!mtmp2 || !mtmp1 || !mtmp1.mextra)
        return;
    mtmp2.mextra ||= { mcorpsenm: NON_PM };
    if (MGIVENNAME(mtmp1)) {
        new_mgivenname(mtmp2, MGIVENNAME(mtmp1).length + 1);
        mtmp2.mgivenname = MGIVENNAME(mtmp1);
    }
    if (mtmp1.mextra.egd)
        Object.assign(mtmp2.mextra.egd ||= {}, structuredClone(mtmp1.mextra.egd));
    if (mtmp1.mextra.epri)
        mtmp2.epri = Object.assign(mtmp2.mextra.epri ||= {}, structuredClone(mtmp1.mextra.epri));
    if (mtmp1.mextra.eshk) {
        mtmp2.eshk = Object.assign(mtmp2.mextra.eshk ||= {}, structuredClone({
            ...mtmp1.mextra.eshk, bill_p: null,
        }));
        mtmp2.mextra.eshk.bill_p = mtmp1.mextra.eshk.bill_p;
    }
    if (mtmp1.mextra.emin)
        Object.assign(mtmp2.mextra.emin ||= {}, structuredClone(mtmp1.mextra.emin));
    if (mtmp1.edog || mtmp1.mextra.edog)
        mtmp2.edog = Object.assign(mtmp2.mextra.edog ||= {}, structuredClone(mtmp1.edog || mtmp1.mextra.edog));
    if (mtmp1.mextra.ebones)
        Object.assign(mtmp2.mextra.ebones ||= {}, structuredClone(mtmp1.mextra.ebones));
    const mcorpsenm = mtmp1.mcorpsenm ?? mtmp1.mextra.mcorpsenm ?? NON_PM;
    if (mcorpsenm !== NON_PM)
        mtmp2.mcorpsenm = mtmp2.mextra.mcorpsenm = mcorpsenm;
}

// src/mon.c:4698 maybe_unhide_at(), a hider at <x,y> that lost its cover
// stops hiding.
export function maybe_unhide_at(x, y) {
    let mtmp;
    let undetected = false, trapped = false;

    if ((mtmp = m_at(x, y)) != null) {
        undetected = !!mtmp.mundetected;
        trapped = !!mtmp.mtrapped;
    } else if (u_at(x, y)) {
        mtmp = game.youmonst;
        undetected = !!game.u.uundetected;
        trapped = !!game.u.utrap;
    } else {
        return;
    }
    if (undetected
        && ((hides_under(mtmp.data)
             && (!OBJ_AT(x, y) || trapped
                 || !can_hide_under_obj(game.level.objectAt(x, y))))
            || (mtmp.data.mlet === MONSYMS.S_EEL && !is_pool(x, y))))
        hideunder(mtmp);
}

// src/mon.c pm_to_cham(); return the shapeshifter type for a monster index
export function pm_to_cham(mndx) {
    let mcham = NON_PM;

    /* the shapeshifters are the only monsters who use 'cham' field */
    if (ismnum(mndx) && is_shapeshifter(game.mons[mndx]))
        mcham = mndx;
    return mcham;
}

// src/mon.c:4527 iter_mons(); iterate all monsters on the level, calling
// vfunc for each
export function iter_mons(vfunc) {
    for (const mtmp of [...(game.level.monsters || [])]) {
        if (DEADMONSTER(mtmp) || mon_offmap(mtmp))
            continue;
        vfunc(mtmp);
    }
}

// src/mon.c:5015 valid_vampshiftform(); Is this a valid shapeshift form for
// a vampire?
export function valid_vampshiftform(base, form) {
    if (base >= LOW_PM && is_vampire(game.mons[base])) {
        if (form === PMNAMES.PM_VAMPIRE_BAT || form === PMNAMES.PM_FOG_CLOUD
            || (form === PMNAMES.PM_WOLF && base !== PMNAMES.PM_VAMPIRE))
            return true;
    }
    return false;
}

// src/mon.c:5538 BREEDER_EGG
const BREEDER_EGG = () => !rn2(77);

// src/mon.c:5569 egg_type_from_parent(); the type of egg a monster lays;
// caller must handle lays_eggs() check
export function egg_type_from_parent(mnum, force_ordinary) {
    if (force_ordinary || !BREEDER_EGG()) {
        if (mnum === PMNAMES.PM_QUEEN_BEE)
            mnum = PMNAMES.PM_KILLER_BEE;
        else if (mnum === PMNAMES.PM_WINGED_GARGOYLE)
            mnum = PMNAMES.PM_GARGOYLE;
    }
    return mnum;
}

// src/mon.c:5609 kill_eggs(); kill off any eggs of genocided monsters
export function kill_eggs(obj_list) {
    for (const otmp of (obj_list || [])) {
        if (otmp.otyp === ONAMES.EGG) {
            if (dead_species(otmp.corpsenm, true)) {
                /*
                 * It seems we could also just catch this when
                 * it attempted to hatch, so we wouldn't have to
                 * search all of the objlists.. or stop all
                 * hatch timers based on a corpsenm.
                 */
                kill_egg(otmp);
            }
        } else if (Has_contents(otmp)) {
            kill_eggs(otmp.cobj);
        }
    }
}

// src/mon.c:5639 kill_genocided_monsters(); kill all monsters of a genocided
// species (and their eggs, everywhere)
export async function kill_genocided_monsters() {
    let kill_cham;
    let mndx;

    /*
     * Called during genocide, and again upon level change.  The latter
     * catches up with any migrating monsters as they finally arrive at
     * their intended destinations, so possessions get deposited there.
     *
     * The initial genocide is what removes any level-resident monsters
     * of the genocided species.
     */
    for (const mtmp of [...(game.level.monsters || [])]) {
        if (DEADMONSTER(mtmp))
            continue;
        mndx = monsndx(mtmp.data);
        kill_cham = (ismnum(mtmp.cham ?? NON_PM)
                     && (game.mvitals[mtmp.cham].mvflags & G_GENOD));
        if ((game.mvitals[mndx].mvflags & G_GENOD) || kill_cham) {
            if (ismnum(mtmp.cham ?? NON_PM) && !kill_cham)
                await newcham(mtmp, null, NC_SHOW_MSG);
            else
                await mondead(mtmp);
        }
        if (mtmp.minvent)
            kill_eggs(mtmp.minvent);
    }

    kill_eggs(game.invent);
    kill_eggs(game.level.objects);
    kill_eggs(game.migrating_objs);
    kill_eggs(game.level.buriedobjs);
}

// src/mon.c:2827 mlifesaver(); the worn amulet of life saving that would fire
export function mlifesaver(mon) {
    if (!nonliving(mon.data) || is_vampshifter(mon)) {
        const otmp = which_armor(mon, W_AMUL);

        if (otmp && otmp.otyp === ONAMES.AMULET_OF_LIFE_SAVING)
            return otmp;
    }
    return null;
}

// src/mon.c:2808 set_mon_min_mhpmax()
function set_mon_min_mhpmax(mon, minimum_mhpmax) {
    if (mon.mhpmax < mon.m_lev + 1)
        mon.mhpmax = mon.m_lev + 1;
    if (mon.mhpmax < minimum_mhpmax)
        mon.mhpmax = minimum_mhpmax;
}

// src/mon.c:2839 lifesaved_monster()
async function lifesaved_monster(mtmp) {
    const lifesave = mlifesaver(mtmp);
    if (!lifesave)
        return;
    if (cansee(mtmp.mx, mtmp.my)) {
        await pline('But wait...');
        await pline(`${s_suffix(Monnam(mtmp))} medallion begins to glow!`);
        makeknown(ONAMES.AMULET_OF_LIFE_SAVING);
        if (canseemon(mtmp)) {
            await pline(`${Monnam(mtmp)} ${attacktype(mtmp.data, ATTKS.AT_EXPL)
                || attacktype(mtmp.data, ATTKS.AT_BOOM) ? 'reconstitutes' : 'looks much better'}!`);
        }
        await pline_The('medallion crumbles to dust!');
    }
    await m_useup(mtmp, lifesave);
    check_gear_next_turn(mtmp);
    const surviver = !(game.mvitals[monsndx(mtmp.data)].mvflags & G_GENOD);
    mtmp.mcanmove = 1;
    mtmp.mfrozen = 0;
    if (mtmp.mtame && !mtmp.isminion)
        await wary_dog(mtmp, !surviver);
    set_mon_min_mhpmax(mtmp, 10);
    mtmp.mhp = mtmp.mhpmax;
    if (!surviver) {
        if (cansee(mtmp.mx, mtmp.my))
            await pline(`Unfortunately, ${mon_nam(mtmp)} is still genocided...`);
        mtmp.mhp = 0;
    }
}

// src/mon.c mimic_hit_msg(); a disguised mimic hit by healing magic
export async function mimic_hit_msg(mtmp, otyp) {
    const ap = mtmp.mappearance;

    switch (M_AP_TYPE(mtmp)) {
    case M_AP_NOTHING:
    case M_AP_FURNITURE:
    case M_AP_MONSTER:
        break;
    case M_AP_OBJECT:
        if (otyp === ONAMES.SPE_HEALING || otyp === ONAMES.SPE_EXTRA_HEALING) {
            await pline_mon(mtmp, `${The(simple_typename(ap))} seems a more vivid ${
                c_obj_colors[game.objects[ap].oc_color]} than before.`);
        }
        break;
    }
}

/* include/monst.h:261 monmax_difficulty_lev() */
const monmax_difficulty_lev = () => monmax_difficulty(level_difficulty());

// src/mon.c m_respond_shrieker(); a shrieker shrieks and may call a purple worm
async function m_respond_shrieker(mtmp) {
    if (!Deaf()) {
        await pline(`${Monnam(mtmp)} shrieks.`);
        await stop_occupation();
    }
    if (!rn2(10)) { /* 1/10 chance per shriek to create a monster */
        /* new monster has a 1/13 chance to be a purple worm, random
           otherwise; baby purple worm if adult is too difficult */
        await makemon(rn2(13) ? null
                      : game.mons[montoostrong(PMNAMES.PM_PURPLE_WORM,
                                               monmax_difficulty_lev())
                                  ? PMNAMES.PM_BABY_PURPLE_WORM : PMNAMES.PM_PURPLE_WORM],
                      0, 0, NO_MM_FLAGS);
    }
    aggravate();
}

// src/mon.c m_respond_medusa(); Medusa gazes back
async function m_respond_medusa(mtmp) {
    let i;

    for (i = 0; i < NATTK; i++)
        if (mtmp.data.mattk[i][0] === ATTKS.AT_GAZE) {
            await gazemu(mtmp, mtmp.data.mattk[i]);
            break;
        }
}

// src/mon.c m_respond(); a monster reacts to being disturbed
export async function m_respond(mtmp) {
    if (mtmp.data.msound === MSOUND.MS_SHRIEK && !um_dist(mtmp.mx, mtmp.my, 1))
        await m_respond_shrieker(mtmp);
    if (mtmp.data === game.mons[PMNAMES.PM_MEDUSA] && couldsee(mtmp.mx, mtmp.my))
        await m_respond_medusa(mtmp);
    /* Erinyes will inform surrounding monsters of your crimes */
    if (mtmp.data === game.mons[PMNAMES.PM_ERINYS] && !mtmp.mpeaceful && m_canseeu(mtmp))
        aggravate();
}

// src/mon.c m_into_limbo(); send mtmp off the level with no destination
export async function m_into_limbo(mtmp) {
    const target_lev = ledger_no(game.u.uz), xyloc = MIGR_APPROX_XY;

    mtmp.mstate |= MON_LIMBO;
    await migrate_mon(mtmp, target_lev, xyloc);
}

// src/mon.c:3843 migrate_mon(); send a monster to another level
export async function migrate_mon(mtmp, target_lev, /* destination level */
                                  xyloc)      /* MIGR_xxx flag for location within destination */
{
    /*
     * If mtmp->mx is zero, this was a failed arrival attempt from a
     * prior migration and mtmp isn't on the map.  In that situation
     * it can't be engulfing or holding the hero or held by same and
     * should have dropped any special objects during that earlier
     * migration back when it had a valid map location.  So only
     * perform some actions when mx is non-zero.
     */
    if (mtmp.mx) {
        await unstuck(mtmp);
        await mdrop_special_objs(mtmp);
    }
    await migrate_to_level(mtmp, target_lev, xyloc, null);
}

// src/mon.c:3986 deal_with_overcrowding(); no room for the monster
export async function deal_with_overcrowding(mtmp) {
    if (In_endgame(game.u.uz)) {
        await elemental_clog(mtmp);
    } else {
        await m_into_limbo(mtmp);
    }
}

// src/mon.c get_iter_mons_xy(); call bfunc(mon, x, y) for every monster on
// the level until it returns True; returns that monster
export async function get_iter_mons_xy(bfunc, x, y) {
    for (const mtmp of [...(game.level?.monsters || [])]) {
        if (DEADMONSTER(mtmp) || mon_offmap(mtmp))
            continue;
        if (await bfunc(mtmp, x, y))
            return mtmp;
    }
    return null;
}

// src/mon.c maybe_mnexto(); move mtmp next to the hero if a visible spot can
// be found (evading a kick)
export async function maybe_mnexto(mtmp) {
    const mm = { x: 0, y: 0 };
    const ptr = mtmp.data;
    const diagok = !NODIAG(monsndx(ptr));
    let tryct = 20;

    do {
        if (!enexto(mm, game.u.ux, game.u.uy, ptr))
            return;
        if (couldsee(mm.x, mm.y)
            /* don't move grid bugs diagonally */
            && (diagok || mm.x === mtmp.mx || mm.y === mtmp.my)) {
            /* [this doesn't honor the 'montelecontrol' option] */
            await rloc_to(mtmp, mm.x, mm.y);
            return;
        }
    } while (--tryct > 0);
}
