import { cutworm } from './worm.js';
import { is_axe } from './mon.js';
import { extension_attack_monster } from './extension-combat.js';
import { DEADMONSTER } from './monst.js';
import { M_AP_TYPE, CXN_PFX_THE, HAND, LARGEST_INT } from './const.js';
import { TT_BURIEDBALL } from './const.js';
import { TT_INFLOOR } from './const.js';
import { TT_LAVA } from './const.js';
import { TT_WEB } from './const.js';
import { Upolyd } from './const.js';
import { your_race } from './polyself.js';
import { P_BOW } from './const.js';
import { u_at } from './const.js';
import { MM_IGNORELAVA } from './const.js';
import { MM_IGNOREWATER } from './const.js';
import { FORCEBUNGLE } from './const.js';
import { HURTLING } from './const.js';
import { Is_airlevel } from './const.js';
import { Is_waterlevel } from './const.js';
import { is_hole } from './const.js';
import { is_pit } from './const.js';
import { NO_TRAP_FLAGS } from './const.js';
import { FIRE_TRAP } from './const.js';
import { VIBRATING_SQUARE } from './const.js';
import { MAGIC_PORTAL } from './const.js';
import { W_ARMC } from './const.js';
import { W_ARM } from './const.js';
import { W_ARMU } from './const.js';
import { NEUTRAL } from './const.js';
import { has_mgivenname } from './const.js';
import { SUPPRESS_NAME } from './const.js';
import { EXACT_NAME } from './const.js';
import { AUGMENT_IT } from './const.js';
import { SUPPRESS_SADDLE } from './const.js';
import { ARTICLE_YOUR } from './const.js';
import { ARTICLE_A } from './const.js';
import { KILLED_BY } from './const.js';
import { WT_TOOMUCH_DIAGONAL } from './const.js';
import { extension_water_support_at } from './extension-queries.js';
import { IRONBARS } from './const.js';
import { IS_TREE } from './const.js';
import { IS_OBSTRUCTED } from './const.js';
import { D_ISOPEN } from './const.js';
import { IS_DOOR } from './const.js';
import { I_SPECIAL } from './const.js';
import { closed_door } from './cmd.js';
import { carried } from './obj.js';
import { surface } from './dungeon.js';
import { stop_occupation } from './allmain.js';
import { set_apparxy } from './monmove.js';
import { place_monster } from './makemon.js';
import { remove_monster } from './makemon.js';
import { goodpos } from './makemon.js';
import { Flying, Stone_resistance } from './youprop.js';
import { is_moat } from './dbridge.js';
import { is_waterwall } from './dbridge.js';
import { vision_recalc } from './vision.js';
import { u_on_newpos } from './teleport.js';
import { which_armor } from './worn.js';
import { Trap_Moved_Mon } from './trap.js';
import { Trap_Caught_Mon } from './trap.js';
import { Trap_Killed_Mon } from './trap.js';
import { drown } from './trap.js';
import { mintrap } from './trap.js';
import { trapname } from './trap.js';
import { dotrap } from './trap.js';
import { minstapetrify } from './trap.js';
import { instapetrify } from './trap.js';
import { noit_mhim } from './mondata.js';
import { hliquid } from './do_name.js';
import { a_monnam } from './do_name.js';
import { pmname } from './do_name.js';
import { mon_nam } from './do_name.js';
import { x_monnam } from './do_name.js';
import { map_invisible } from './display.js';
import { glyph_at } from './display.js';
import { seemimic } from './mon.js';
import { minliquid } from './mon.js';
import { setmangry } from './mon.js';
import { t_at } from './mon.js';
import { m_at } from './mon.js';
import { wake_nearto } from './mon.js';
import { touch_petrifies } from './mondata.js';
import { digests, is_whirly, is_animal } from './mondata.js';
import { s_suffix } from './hacklib.js';
import { bigmonst } from './mondata.js';
import { inv_weight } from './attrib.js';
import { weight_cap } from './attrib.js';
import { sobj_at } from './invent.js';
import { Norep } from './pline.js';
import { You_feel } from './pline.js';
import { nomul } from './hack.js';
import { check_special_room } from './hack.js';
import { switch_terrain } from './hack.js';
import { losehp } from './hack.js';
import { bad_rock } from './hack.js';
import { may_passwall } from './hack.js';
import { m_in_out_region } from './region.js';
import { in_out_region } from './region.js';
import { isok } from './hacklib.js';
import { ordin } from './hacklib.js';
import { BRK_KNOWN2NOTBREAK } from './const.js';
import { BRK_KNOWN2BREAK } from './const.js';
import { BRK_KNOWN_OUTCOME } from './const.js';
import { BRK_FROM_INV } from './const.js';
import { IS_ALTAR, TRAPDOOR, HOLE, PIT, SPIKED_PIT } from './const.js';
import { ship_object, container_impact_dmg, ghitm } from './dokick.js';
import { pline_The } from './pline.js';
import { add_to_minv } from './mkobj.js';
import { ZAP_POS } from './const.js';
import { snuff_candle, use_whip, use_pole, could_pole_mon } from './apply.js';
import { is_flammable } from './mkobj.js';
import { obj_sheds_light } from './light.js';
import { is_pick } from './mon.js';
import { display_object_at, flush_screen, temporary_object_glyph } from './display.js';
import { SHOPBASE, ESHK, WT_SPLASH_THRESHOLD } from './const.js';
import { Has_contents } from './obj.js';
import { contained_gold, weight, obfree } from './invent.js';
import { impact_disturbs_zombies } from './hack.js';
import { in_rooms } from './hack.js';
import { shop_keeper, is_unpaid, stolen_value, subfrombill, donate_gold, sellobj, make_angry_shk, inside_shop, hot_pursuit } from './shk.js';
import { rndmonnam } from './do_name.js';
import { d } from './rng.js';
import { delobj } from './mon.js';
import { costly_spot } from './shk.js';
import { potionbreathe } from './potion.js';
import { explode, explode_oil } from './explode.js';
import { is_crackable, erode_obj } from './trap.js';
import { An, Doname2, armor_simple_name, vtense, corpse_xname } from './objnam.js';
import { canspotmon } from './display.js';
import { MM_NOMSG, ERODE_CRACK, EF_DESTROY, EF_VERBOSE, ER_DESTROYED, EXPL_FIERY, ismnum } from './const.js';
import { makemon, set_malign } from './makemon.js';
import { Hallucination } from './youprop.js';
import { distu } from './hacklib.js';
import { game } from './gstate.js';
import { pline } from './display.js';
import { splitobj, unsplitobj, place_object } from './mkobj.js';
import { addinv, addinv_before, freeinv, fully_identify_obj, stackobj } from './invent.js';
import { encumber_msg, near_capacity, calc_capacity, ACURR, acurrstr, exercise,
         change_luck, Role_if } from './attrib.js';
import { A_CON, A_DEX, A_STR, SLT_ENCUMBER, BOLT_LIM, IS_SOFT, LOST_THROWN, THROWN_WEAPON,
         THROWN_TETHERED_WEAPON, STR19,
         HMON_THROWN, HMON_KICKED, HMON_APPLIED, STRAT_WAITMASK,
         engulfing_u, RLOC_MSG, POTHIT_HERO_THROW, HEAD, EYE, OBJ_FLOOR,
         OBJ_FREE, OBJ_INVENT, OBJ_MINVENT, W_WEP, W_SWAPWEP, W_QUIVER,
         ARM, FOOT, Something }
    from './const.js';
/* include/objclass.h:79 — oc_dir bits for weapons */
const PIERCE = 1;
import { singular, xname, an, the, The, otense, mshot_xname, doname,
         makeplural, Tobjnam, killer_xname }
    from './objnam.js';
import { autoreturn_weapon, skill_name, weapon_descr, weapon_type, P_SKILL }
    from './weapon.js';
import { ART_MJOLLNIR } from './artilist_data.js';
import { SKILLS, MATERIALS } from './objects_data.js';
import { rn2, rnd } from './rng.js';
import { bhit, boomhit, obj_resists, miss } from './zap.js';
import { is_pool, is_lava, wakeup } from './mon.js';
import { is_blade } from './mon.js';
import { is_missile, is_sword , welded } from './wield.js';
import { cansee } from './vision.js';
import { newsym, canseemon } from './display.js';
import { Levitation, Blind, Underwater, Fumbling, Confusion, Stunned } from './youprop.js';
import { cmdq_add_ec, cmdq_add_key } from './cmd.js';
import { doswapweapon, dowield, doquiver_core, is_ammo, setuwep,
         setuswapwep, setuqwep, set_twoweap } from './wield.js';
import { greatest_erosion } from './do_wear.js';
import { rnl } from './rng.js';
import { is_pole, is_spear, Race_if } from './u_init.js';
import { You, You_cant, You_hear, Your } from './pline.js';
import { ammo_and_launcher } from './wield.js';
import { ECMD_OK, ECMD_TIME, ECMD_CANCEL, CQ_CANNED } from './const.js';
import { getobj, GETOBJ_EXCLUDE, GETOBJ_SUGGEST, GETOBJ_DOWNPLAY,
         GETOBJ_PROMPT, GETOBJ_ALLOWCNT } from './invent.js';
import { OCLASSES, ONAMES } from './objects_data.js';
import { throws_rocks, is_orc, is_elf, is_unicorn, is_domestic, notake,
         nohands, breathless, eyecount, haseyes } from './mondata.js';
import { PMNAMES, MFLAGS, MONSYMS, ATTKS } from './monst_data.js';
import { is_weptool } from './mkobj.js';
import { hitval, weapon_hit_bonus } from './weapon.js';
import { getdir } from './cmd.js';
import { find_mac } from './worn.js';
import { distmin, isqrt, sgn } from './hacklib.js';
import { hmon, passive_obj } from './uhitm.js';
import { Monnam, Some_Monnam, upstart } from './do_name.js';
import { Deaf } from './youprop.js';
import { helpless } from './monst.js';
import { ceiling } from './dungeon.js';
import { body_part } from './polyself.js';

import { u_wipe_engr } from './engrave.js';
import { is_quest_artifact } from './questpgr.js';
import { prinv } from './invent.js';
import { P_DAGGER } from './const.js';
import { stone_missile } from './obj.js';
import { passes_rocks } from './uhitm.js';
import { dmgval } from './weapon.js';
import { artifact_hit } from './artifact.js';
import { WT_TO_DMG, STONING, FACE, KILLED_BY_AN, TIMEOUT } from './const.js';
import { Hate_silver } from './youprop.js';
import { poly_when_stoned, mon_hates_blessings, can_blnd } from './mondata.js';
import { polymon } from './polyself.js';
import { make_blinded, potionhit } from './potion.js';
import { done } from './end.js';
import { has_ceiling } from './dungeon.js';
import { helm_simple_name, hard_helmet } from './do_wear.js';
import { rn1 } from './rng.js';
import { hit } from './zap.js';
import { thesimpleoname } from './objnam.js';
import { dropy } from './do.js';
import { spec_abon } from './artifact.js';
import { drag_ball, move_bc, drop_ball } from './ball.js';
import { Punished } from './youprop.js';
// include/mondata.h:255 befriend_with_obj(). This predicate is checked before
// dogfood(), so a domestic monster offered normal food does not spend
// dogfood()'s obj_resists draw until tamedog() inspects the meal.
function befriend_with_obj(ptr, obj) {
    if (ptr.pmidx === PMNAMES.PM_MONKEY || ptr.pmidx === PMNAMES.PM_APE)
        return obj.otyp === ONAMES.BANANA;
    return is_domestic(ptr) && obj.oclass === OCLASSES.FOOD_CLASS
        && (ptr.mlet !== MONSYMS.S_UNICORN
            || game.objects[obj.otyp].oc_material === MATERIALS.VEGGY
            || (obj.otyp === ONAMES.CORPSE
                && obj.corpsenm === PMNAMES.PM_LICHEN));
}

// dothrow.js — throwing, firing, and the path a thrown thing takes.
// C ref: src/dothrow.c
//
// walk_path() is here first because several unrelated things need it: jump()
// walks the hero's leap through it, throwit() walks a missile, and the polearm
// code checks reach with it. It draws nothing at all — it is pure geometry —
// but every caller decides where something ENDS UP from its result, and a
// wrong endpoint moves the hero or an object without costing a single PRNG
// call, which is the kind of divergence the RNG log cannot show.

// src/dothrow.c:39 multishot_class_bonus() — role-based volley bonus.
//
// Draws nothing; the Caveman sling/spear arm is what turns a flint volley
// into rnd(2) at the roll below. `pm` is the role's mnum (string or index).
export function multishot_class_bonus(pm, ammo, launcher) {
    let multishot = 0;
    const skill = game.objects[ammo.otyp].oc_skill;
    const is = (name) => pm === name || pm === PMNAMES[name];

    if (is('PM_CAVE_DWELLER')) {
        /* give bonus for low-tech gear */
        if (skill === -SKILLS.P_SLING || skill === SKILLS.P_SPEAR)
            multishot++;
    } else if (is('PM_MONK')) {
        /* allow higher volley count despite skill limitation */
        if (skill === -SKILLS.P_SHURIKEN)
            multishot++;
    } else if (is('PM_RANGER')) {
        /* arbitrary; encourage use of other missiles beside daggers */
        if (skill !== SKILLS.P_DAGGER)
            multishot++;
    } else if (is('PM_ROGUE')) {
        /* possibly should add knives... */
        if (skill === SKILLS.P_DAGGER)
            multishot++;
    } else if (is('PM_NINJA') || is('PM_SAMURAI')) {
        if (is('PM_NINJA')
            && (skill === -SKILLS.P_SHURIKEN || skill === -SKILLS.P_DART))
            multishot++;
        /* role-specific launcher and its ammo */
        if (ammo.otyp === ONAMES.YA && launcher
            && launcher.otyp === ONAMES.YUMI)
            multishot++;
    }
    return multishot;
}

// src/dothrow.c:100 throw_obj() — ask a direction, then throw.
//
// res starts at ECMD_TIME and only a cancelled getdir() changes it, so a
// throw that reaches this point takes a turn. The artifact arms (Mjollnir)
// and the petrifying-corpse arm need subsystems that are absent; each is
// gated on state no current session reaches and recorded if hit.
export async function throw_obj(obj, shotlimit) {
    let res = ECMD_TIME;
    const u = game.u;
    const save_osplit = game.context.objsplit
                        ? { ...game.context.objsplit } : null;

    /* ask "in what direction?" */
    if (!await getdir(null))
        return ECMD_OK; /* ECMD_CANCEL — no time passes */

    /*
     * Throwing gold is usually for getting rid of it when
     * a leprechaun approaches, or for bribing an oncoming
     * angry monster.  So throw the whole object.
     *
     * If the gold is in quiver, throw one coin at a time,
     * possibly using a sling.
     */
    if (obj.oclass === OCLASSES.COIN_CLASS && obj !== u.uquiver) {
        /* throw_gold will unsplit the stack itself if necessary and may have
           freed the object, so don't route through unsplit_stack here */
        return throw_gold(obj); /* check */
    }

    /* src/dothrow.c:127-131: direction selection precedes canletgo(), so a
       refused worn item still consumes the direction key but no game turn. */
    const { canletgo_with_feedback } = await import('./do.js');
    if (!await canletgo_with_feedback(obj, 'throw'))
        return ECMD_OK;

    if (obj.oartifact === ART_MJOLLNIR && obj !== u.uwep) {
        await pline(`${The(xname(obj))} must be wielded before it can be thrown.`);
        return ECMD_OK;
    }
    if ((obj.oartifact === ART_MJOLLNIR && ACURR(A_STR) < STR19(25))
        || (obj.otyp === ONAMES.BOULDER
            && !throws_rocks(game.mons?.[u.umonnum]))) {
        await pline("It's too heavy.");
        return ECMD_TIME;
    }
    if (!u.dx && !u.dy && !u.dz) {
        await You('cannot throw an object at yourself.');
        return ECMD_OK;
    }
    u_wipe_engr(2);

    if (!game.u.uarmg && obj.otyp === ONAMES.CORPSE
        && touch_petrifies(game.mons[obj.corpsenm]) && !Stone_resistance()) {
        await You(`throw ${corpse_xname(obj, null, CXN_PFX_THE)} with your bare ${
            /* throwing with one hand, but pluralize since the
               expression "with your bare hands" sounds better */
            makeplural(body_part(HAND))}.`);
        /* Sprintf(svk.killer.name, "throwing %s bare-handed", killer_xname(obj)) */
        await instapetrify(`throwing ${killer_xname(obj)} bare-handed`);
    }

    /* welded(obj) needs cursed-weld state; nothing wields cursed yet */

    /* src/dothrow.c:158 — multishot. Ammo volleys need the matching
       launcher wielded; a lone item or mismatched launcher stays at 1 and
       draws nothing, which is why a hand-thrown arrow is a single shot. */
    let multishot = 1;
    if (obj.quan > 1
        && (is_ammo(obj) ? ammo_and_launcher(obj, game.u.uwep)
                         : obj.oclass === OCLASSES.WEAPON_CLASS)
        && !(Confusion() || Stunned())) {
        const skill = game.objects[obj.otyp].oc_skill;
        const mnum = game.urole?.mnum;
        const role_is = (pm) => mnum === pm || mnum === PMNAMES[pm];
        const weakmultishot =
            (role_is('PM_WIZARD') || role_is('PM_CLERIC')
             || (role_is('PM_HEALER') && skill !== SKILLS.P_KNIFE)
             || (role_is('PM_TOURIST') && skill !== -SKILLS.P_DART)
             || Fumbling() || ACURR(A_DEX) <= 6);

        switch (P_SKILL(weapon_type(obj))) {
        case SKILLS.P_EXPERT:
            multishot++;
            /* FALLTHRU */
        case SKILLS.P_SKILLED:
            if (!weakmultishot)
                multishot++;
            break;
        default:
            break;
        }
        /* ...or is using a special weapon for their role... */
        multishot += multishot_class_bonus(mnum, obj, game.u.uwep);

        /* ...or using their race's special bow; no bonus for spears */
        if (!weakmultishot) {
            if (Race_if('PM_ELF')) {
                if (obj.otyp === ONAMES.ELVEN_ARROW && game.u.uwep
                    && game.u.uwep.otyp === ONAMES.ELVEN_BOW)
                    multishot++;
            } else if (Race_if('PM_ORC')) {
                if (obj.otyp === ONAMES.ORCISH_ARROW && game.u.uwep
                    && game.u.uwep.otyp === ONAMES.ORCISH_BOW)
                    multishot++;
            } else if (Race_if('PM_GNOME')) {
                /* arbitrary; there isn't any gnome-specific gear */
                if (skill === -SKILLS.P_CROSSBOW)
                    multishot++;
            }
            /* when launcher is own quest artifact, give extra +1 with any
               type of ammo appropriate for that launcher (compensates for
               elven and orcish rangers loss of bonus for use of racial bow
               plus racial arrows if they switch to the Longbow of Diana) */
            if (game.u.uwep && is_quest_artifact(game.u.uwep)
                && ammo_and_launcher(obj, game.u.uwep))
                ++multishot;
        }

        if (multishot > 1 && skill === -SKILLS.P_CROSSBOW
            && ammo_and_launcher(obj, game.u.uwep)
            && acurrstr() < (Race_if('PM_GNOME') ? 16 : 18))
            multishot = rnd(multishot);

        multishot = rnd(multishot);
        if (multishot > obj.quan)
            multishot = obj.quan;
        if (shotlimit > 0 && multishot > shotlimit)
            multishot = shotlimit;
    }

    const m_shot_s = ammo_and_launcher(obj, game.u.uwep);
    if (multishot > 1 || shotlimit > 0) {
        await You(`${m_shot_s ? 'shoot' : 'throw'} ${multishot} ${
            multishot === 1 ? singular(obj, xname) : xname(obj)}.`);
    }

    const wep_mask = obj.owornmask || 0;
    const m_shot = (game.m_shot ||= {});
    m_shot.s = m_shot_s;
    m_shot.o = obj.otyp;
    m_shot.n = multishot;
    let oldslot = null;
    for (m_shot.i = 1; m_shot.i <= m_shot.n; m_shot.i++) {
        const twoweap = !!u.twoweap;
        let otmp;
        if (obj && obj.quan > 1) {
            otmp = splitobj(obj, 1);
        } else {
            otmp = obj;
            const index = game.invent.indexOf(otmp);
            oldslot = index >= 0 ? (game.invent[index + 1] || null) : null;
            if (otmp.owornmask) {
                const { remove_worn_item } = await import('./steal.js');
                await remove_worn_item(otmp, false);
            }
            obj = null;
        }
        await freeinv(otmp);
        await throwit(otmp, wep_mask, twoweap, oldslot);
        await encumber_msg();
    }
    m_shot.n = m_shot.i = 0;
    m_shot.o = 0;
    m_shot.s = false;

    /* src/dothrow.c:290 — undo a pre-existing object split if the leftover
       stack is one of its halves */
    if (obj && obj !== game.u.uquiver && save_osplit
        && (obj.o_id === save_osplit.parent_oid
            || obj.o_id === save_osplit.child_oid)) {
        /* futureproofing: objsplit will have been affected if partial stack
           was thrown; objects will have been split off stack to throw. */
        (game.context ||= {}).objsplit = save_osplit;
        await unsplitobj(obj);
    }
    return res;
}

// src/dothrow.c:1181 check_shop_obj()
async function check_shop_obj(obj, x, y, broken) {
    let costly_xy;
    const shkp = shop_keeper((game.u.ushops || '\0').charCodeAt(0));

    if (!shkp)
        return;

    costly_xy = costly_spot(x, y);
    if (broken || !costly_xy
        || (in_rooms(x, y, SHOPBASE) || '').charAt(0) !== (game.u.ushops || '').charAt(0)) {
        /* thrown out of a shop or into a different shop */
        if (is_unpaid(obj))
            await stolen_value(obj, game.u.ux, game.u.uy, !!shkp.mpeaceful,
                               false);
        if (broken)
            obj.no_charge = 1;
    } else if (costly_xy) {
        const oshops = in_rooms(x, y, SHOPBASE) || '';

        /* ushops0: in case we threw while levitating and recoiled
           out of shop (most likely to the shk's spot in front of door) */
        if (oshops.charAt(0) === (game.u.ushops || '').charAt(0)
            || oshops.charAt(0) === (game.u.ushops0 || '').charAt(0)) {
            if (is_unpaid(obj)) {
                const gtg = Has_contents(obj) ? contained_gold(obj, true) : 0;

                subfrombill(obj, shkp);
                if (gtg > 0)
                    await donate_gold(gtg, shkp, true);
            } else if (x !== shkp.mx || y !== shkp.my) {
                await sellobj(obj, x, y);
            }
        }
    }
}

// src/dothrow.c:1220 harmless_missile()
export function harmless_missile(obj) {
    const otyp = obj.otyp;

    /* this list is fairly arbitrary */
    switch (otyp) {
    case ONAMES.SLING:
    case ONAMES.EUCALYPTUS_LEAF:
    case ONAMES.KELP_FROND:
    case ONAMES.SPRIG_OF_WOLFSBANE:
    case ONAMES.FORTUNE_COOKIE:
    case ONAMES.PANCAKE:
        return true;
    case ONAMES.RUBBER_HOSE:
    case ONAMES.BAG_OF_TRICKS:
        return (obj.spe < 1);
    case ONAMES.SACK:
    case ONAMES.OILSKIN_SACK:
    case ONAMES.BAG_OF_HOLDING:
        return !Has_contents(obj);
    default:
        if (obj.oclass === OCLASSES.SCROLL_CLASS) /* scrolls but not all paper objs */
            return true;
        if (game.objects[otyp].oc_material === MATERIALS.CLOTH)
            return true;
        break;
    }
    return false;
}

// src/dothrow.c:1460 throwit_return()
function throwit_return(clear_thrownobj) {
    (game.iflags ||= {}).returning_missile = null;
    if (clear_thrownobj)
        game.thrownobj = null;
}

// src/dothrow.c:1468 swallowit() -- give a missile to the engulfing monster.
async function swallowit(obj) {
    if (obj !== game.u.uball) {
        const { mpickobj } = await import('./steal.js');
        await mpickobj(game.u.ustuck, obj); /* clears game.thrownobj */
        throwit_return(false);
    } else {
        throwit_return(true);
    }
}

// src/dothrow.c:1855 return_throw_to_inv() -- put a caught missile back in
// its original stack or inventory slot, then restore its weapon slot.
async function return_throw_to_inv(obj, wep_mask, twoweap, oldslot) {
    const split = game.context?.objsplit || {};
    let combined = null;

    if (obj.o_id === split.parent_oid || obj.o_id === split.child_oid) {
        game.invent.unshift(obj);
        obj.where = OBJ_INVENT;
        combined = await unsplitobj(obj);
        if (combined) {
            obj = combined;
        } else {
            const index = game.invent.indexOf(obj);
            if (index >= 0)
                game.invent.splice(index, 1);
            obj.where = OBJ_FREE;
        }
    }

    if (!combined) {
        obj.nomerge = 1;
        obj = await addinv_before(obj, oldslot);
        obj.nomerge = 0;

        if ((obj.owornmask & W_QUIVER)
            && ((obj.owornmask | wep_mask) & (W_WEP | W_SWAPWEP)))
            setuqwep(null);
        if ((wep_mask & W_WEP) && !game.u.uwep)
            await setuwep(obj);
        else if ((wep_mask & W_SWAPWEP) && !game.u.uswapwep)
            setuswapwep(obj);
        else if ((wep_mask & W_QUIVER) && !game.u.uquiver)
            setuqwep(obj);
        if (twoweap && !game.u.twoweap)
            set_twoweap(true);
    }

    return obj;
}

// src/dothrow.c:1441 sho_obj_return_to_u() -- display the straight return
// path used after a boomerang has been thrown underwater.
async function sho_obj_return_to_u(obj) {
    const u = game.u;
    if (!(u.dx || u.dy)
        || (game.bhitpos.x === u.ux && game.bhitpos.y === u.uy))
        return;

    let x = game.bhitpos.x - u.dx;
    let y = game.bhitpos.y - u.dy;
    let flightPos = null;
    const glyph = temporary_object_glyph(obj);
    // src/dothrow.c:1448 tmp_at(DISP_FLASH) flushes the outgoing flight's cleanup.
    await flush_screen(0);
    while (isok(x, y) && (x !== u.ux || y !== u.uy)) {
        if (flightPos)
            newsym(flightPos.x, flightPos.y);
        display_object_at(obj, x, y, glyph);
        flightPos = { x, y };
        if (game.animationFrame) {
            await flush_screen(0);
            await game.animationFrame();
        }
        x -= u.dx;
        y -= u.dy;
    }
    if (flightPos)
        newsym(flightPos.x, flightPos.y);
}

// src/dothrow.c:1482 throwit_mon_hit() -- resolve one contact between the
// in-flight object and a monster.
export async function throwit_mon_hit(obj, mon) {
    if (!mon)
        return false;
    if (mon.isshk && obj.where === OBJ_MINVENT && obj.ocarry === mon)
        return true;

    await snuff_candle(obj);
    game.notonhead = (game.bhitpos.x !== mon.mx
                      || game.bhitpos.y !== mon.my);
    const objGone = await thitmonst(mon, obj);
    mon = m_at(game.bhitpos.x, game.bhitpos.y);

    const heroShop = (game.u.ushops || '').charAt(0);
    const monsterShops = mon ? (in_rooms(mon.mx, mon.my, SHOPBASE) || '') : '';
    if (mon?.isshk
        && (!inside_shop(game.u.ux, game.u.uy)
            || (heroShop && !monsterShops.includes(heroShop))))
        hot_pursuit(mon);

    if (objGone)
        game.thrownobj = null;
    return false;
}

// src/dothrow.c:606 hitfloor(). Hard impacts test every object's resistance.
export async function hitfloor(obj, verbosely) {
    const { dropy, dropz, doaltarobj } = await import('./do.js');
    const u = game.u;
    if (IS_SOFT(game.level.at(u.ux, u.uy).typ) || u.uinwater || u.uswallow) {
        await dropy(obj);
        return;
    }
    if (IS_ALTAR(game.level.at(u.ux, u.uy).typ)) {
        await doaltarobj(obj);
    } else if (verbosely) {
        const verb = obj.otyp === ONAMES.WAN_STRIKING ? 'strike' : 'hit';
        let surf = surface(u.ux, u.uy);
        const t = t_at(u.ux, u.uy);
        if (t && t.tseen) {
            switch (t.ttyp) {
            case TRAPDOOR: surf = 'trap door'; break;
            case HOLE: surf = 'edge of the hole'; break;
            case PIT: case SPIKED_PIT: surf = 'edge of the pit'; break;
            }
        }
        await pline(`${Doname2(obj)} ${otense(obj, verb)} the ${surf}.`);
    }
    if (await hero_breaks(obj, u.ux, u.uy, BRK_FROM_INV))
        return;
    if (await ship_object(obj, u.ux, u.uy, false))
        return;
    await dropz(obj, true);
}

// src/dothrow.c:1510 throwit() — fly the missile and land it.
//
// The reachable spine includes horizontal hand-thrown or launched missiles,
// boomerang curves and catches, and their ordinary landing paths. Swallow,
// straight-up/down, and artifact throw-and-return arms remain separately gated.
export async function throwit(obj, wep_mask, twoweap = false,
                              oldslot = null) {
    const u = game.u;
    const arw = autoreturn_weapon(obj);
    let impaired = !!(u.intrinsic?.HConfusion || u.uprops?.CONFUSION
                       || u.intrinsic?.HStun || u.uprops?.STUNNED
                       || Blind() || Hallucination() || Fumbling());
    const tethered_weapon = !!(arw?.tethered && (wep_mask & W_WEP));

    game.notonhead = false;

    /* src/dothrow.c:1526 — a cursed or greased missile can slip */
    if ((obj.cursed || obj.greased) && (u.dx || u.dy) && !rn2(7)) {
        let slipok = true;
        if (ammo_and_launcher(obj, game.u.uwep)) {
            await pline(`${Tobjnam(obj, 'misfire')}!`);
        } else {
            /* only slip if it's greased or meant to be thrown */
            if (obj.greased || throwing_weapon(obj))
                /* BUG: this message is grammatically incorrect if obj has
                   a plural name; greased gloves or boots for instance. */
                await pline(`${Tobjnam(obj, 'slip')} as you throw it!`);
            else
                slipok = false;
        }
        if (slipok) {
            u.dx = rn2(3) - 1;
            u.dy = rn2(3) - 1;
            if (!u.dx && !u.dy)
                u.dz = 1;
            impaired = true;
        }
    }

    if ((u.dx || u.dy || u.dz < 1)
        && calc_capacity(obj.owt) > SLT_ENCUMBER
        && (Upolyd(u) ? (u.mh < 5 && u.mh !== u.mhmax)
                      : (u.uhp < 10 && u.uhp !== u.uhpmax))
        && obj.owt > (Upolyd(u) ? u.mh : u.uhp) * 2
        && !Is_airlevel(u.uz)) {
        await You(`have so little stamina, ${the(xname(obj))} drops from your grasp.`);
        await exercise(A_CON, false);
        u.dx = u.dy = 0;
        u.dz = 1;
    }

    game.thrownobj = obj;
    obj.how_lost = LOST_THROWN;
    (game.iflags ||= {}).returning_missile = AutoReturn(obj, wep_mask)
                                                ? obj : null;

    let mon = null;
    let endTether = null;
    if (u.uswallow) {
        if (obj === u.uball) {
            u.uball.ox = u.ux;
            u.uball.oy = u.uy;
            if (u.uchain) {
                u.uchain.ox = u.ux;
                u.uchain.oy = u.uy;
            }
        }
        mon = u.ustuck;
        game.bhitpos = { x: mon.mx, y: mon.my };
        if (tethered_weapon) {
            /* tmp_at(DISP_TETHER, obj_to_glyph(...)) opens an empty tether.
               Capturing the glyph preserves its display-RNG behavior. */
            temporary_object_glyph(obj);
            endTether = async () => {};
        }
    } else if (u.dz) {
        if (u.dz < 0 && game.iflags.returning_missile && !impaired) {
            await pline(`${Tobjnam(obj, 'hit')} the ${
                ceiling(u.ux, u.uy)} and returns to your hand!`);
            obj = await return_throw_to_inv(obj, wep_mask, twoweap, oldslot);
        } else if (u.dz < 0) {
            await toss_up(obj, !!rn2(5) && !Underwater());
        } else if (u.dz > 0 && u.usteed && obj.oclass === OCLASSES.POTION_CLASS
                   && rn2(6)) {
            const { potionhit } = await import('./potion.js');
            await potionhit(u.usteed, obj, POTHIT_HERO_THROW);
        } else {
            await hitfloor(obj, true);
        }
        throwit_return(true);
        return;
    } else if (obj.otyp === ONAMES.BOOMERANG && !Underwater()) {
        if (Is_airlevel(u.uz) || Levitation())
            await hurtle(-u.dx, -u.dy, 1, true);
        mon = await boomhit(obj, u.dx, u.dy);
        (game.iflags ||= {}).returning_missile = null;
        if (mon === game.youmonst) {
            exercise(A_DEX, true);
            obj = await return_throw_to_inv(obj, wep_mask, twoweap, oldslot);
            throwit_return(true);
            return;
        }
    } else {
        /* src/dothrow.c:1615 -- range from strength and weight */
        const crossbowing = (ammo_and_launcher(obj, game.u.uwep)
                             && weapon_type(game.u.uwep) === SKILLS.P_CROSSBOW);
        let urange = Math.trunc((crossbowing ? 18 : acurrstr()) / 2);
        let range;
        if (obj.otyp === ONAMES.HEAVY_IRON_BALL)
            range = urange - Math.trunc(obj.owt / 100);
        else
            range = urange - Math.trunc(obj.owt / 40);
        if (range < 1)
            range = 1;

        if (is_ammo(obj)) {
            if (ammo_and_launcher(obj, game.u.uwep)) {
                if (crossbowing)
                    range = BOLT_LIM;
                else
                    range++;
            } else if (obj.oclass !== OCLASSES.GEM_CLASS) {
                range = Math.trunc(range / 2);
                /* body_part(HAND) is "hand" for every un-polymorphed form */
                await pline(`You aren't wielding ${
                    an(skill_name(weapon_type(obj)))}, so you throw your ${
                    weapon_descr(obj)} by hand.`);
            }
        }

        if (Is_airlevel(u.uz) || Levitation()) {
            urange -= range;
            if (urange < 1) urange = 1;
            range -= urange;
            if (range < 1) range = 1;
        }
        if (obj.otyp === ONAMES.BOULDER)
            range = 20;
        else if (obj.oartifact === ART_MJOLLNIR)
            range = Math.trunc((range + 1) / 2);
        else if (tethered_weapon)
            range = Math.min(range, isqrt(arw.range));
        if (Underwater())
            range = 1;

        const pobjRef = { obj };
        mon = await bhit(u.dx, u.dy, range,
                         tethered_weapon ? THROWN_TETHERED_WEAPON
                                         : THROWN_WEAPON,
                         null, null, pobjRef);
        endTether = pobjRef.endTether || null;
        obj = pobjRef.obj;
        game.thrownobj = obj;

        if (Is_airlevel(u.uz) || Levitation())
            await hurtle(-u.dx, -u.dy, urange, true);

        if (!obj) {
            if (tethered_weapon && endTether)
                await endTether(false);
            throwit_return(false);
            return;
        }
    }

    if (await throwit_mon_hit(obj, mon)) {
        throwit_return(true);
        return;
    }
    if (!game.thrownobj) {
        if (tethered_weapon && endTether)
            await endTether(false);
        throwit_return(false);
        return;
    }
    if (u.uswallow && !game.iflags.returning_missile) {
        await swallowit(obj);
        return;
    }

    const bx = game.bhitpos.x, by = game.bhitpos.y;
    if (game.iflags.returning_missile) {
        if (rn2(100)) {
            if (tethered_weapon)
                await endTether(true);
            else
                await sho_obj_return_to_u(obj);
            if (!impaired && rn2(100)) {
                await pline(`${Tobjnam(obj, 'return')} to your hand!`);
                obj = await addinv_before(obj, oldslot);
                await encumber_msg();
                if (obj.owornmask & W_QUIVER)
                    setuqwep(null);
                await setuwep(obj);
                set_twoweap(twoweap);
                if (cansee(bx, by))
                    newsym(bx, by);
            } else {
                let dmg = rn2(2);
                if (!dmg) {
                    await pline(Blind()
                        ? `${Something} lands ${Levitation() ? 'beneath' : 'at'} your ${makeplural(body_part(FOOT))}.`
                        : `${Tobjnam(obj, 'return')} back to you, landing ${Levitation() ? 'beneath' : 'at'} your ${makeplural(body_part(FOOT))}.`);
                } else {
                    dmg += rnd(3);
                    await pline(Blind()
                        ? `${Tobjnam(obj, 'hit')} your ${body_part(ARM)}!`
                        : `${Tobjnam(obj, 'fly')} back toward you, hitting your ${body_part(ARM)}!`);
                    if (obj.oartifact) {
                        const { artifact_hit } = await import('./artifact.js');
                        const dmgptr = { v: dmg };
                        await artifact_hit(null, game.youmonst, obj, dmgptr, 0);
                        dmg = dmgptr.v;
                    }
                    await losehp(Maybe_Half_Phys(dmg), killer_xname(obj),
                                 KILLED_BY);
                }
                if (u.uswallow) {
                    await swallowit(obj);
                    return;
                }
                if (!await ship_object(obj, u.ux, u.uy, false)) {
                    const { dropy } = await import('./do.js');
                    await dropy(obj);
                }
            }
            throwit_return(true);
            return;
        }
        if (tethered_weapon)
            await endTether(false);
        await pline(`${Tobjnam(obj, 'fail')} to return!`);
        if (u.uswallow) {
            await swallowit(obj);
            return;
        }
    }

    /* src/dothrow.c:1780 */
    if ((!IS_SOFT(game.level.at(bx, by).typ) && breaktest(obj))
        /* venom [via #monster to spit while poly'd] fails breaktest()
           but we want to force breakage even when location IS_SOFT() */
        || obj.oclass === OCLASSES.VENOM_CLASS) {
        /* tmp_at(DISP_FLASH, obj_to_glyph(obj, rn2_on_display_rng));
           await tmp_at(gb.bhitpos.x, gb.bhitpos.y);
           await nh_delay_output();
           tmp_at(DISP_END, 0); */
        if (cansee(bx, by)) {
            display_object_at(obj, bx, by, temporary_object_glyph(obj));
            await flush_screen(0);
        }
        if (game.animationFrame)
            await game.animationFrame();
        if (cansee(bx, by))
            newsym(bx, by);
        await breakmsg(obj, cansee(bx, by));
        if (await breakobj(obj, bx, by, true, true)) {
            throwit_return(true);
            return;
        }
    }
    if (!Deaf() && !Underwater()) {
        /* Some sound effects when item lands in water or lava */
        if (is_pool(bx, by)
            || (is_lava(bx, by)
                && !is_flammable(obj, game.objects))) {
            /* Soundeffect(se_splash, 50) */
            await pline((weight(obj) > WT_SPLASH_THRESHOLD)
                        ? 'Splash!' : 'Plop!');
        }
    }
    const { flooreffects, obj_no_longer_held } = await import('./do.js');
    if (await flooreffects(obj, bx, by, 'fall')) {
        throwit_return(true);
        return;
    }
    await obj_no_longer_held(obj);
    if (mon && mon.isshk && is_pick(obj)) {
        if (cansee(bx, by))
            await pline(`${Monnam(mon)} snatches up ${the(xname(obj))}.`);
        if (game.u.ushops || obj.unpaid)
            await check_shop_obj(obj, bx, by, false);
        const { mpickobj } = await import('./steal.js');
        await mpickobj(mon, obj); /* may merge and free obj */
        throwit_return(true);
        return;
    }
    await snuff_candle(obj);
    if (!mon && await ship_object(obj, bx, by, false)) {
        throwit_return(true);
        return;
    }
    game.thrownobj = null;
    await place_object(obj, bx, by);
    /* container contents might break;
       do so before turning ownership of gt.thrownobj over to shk
       (container_impact_dmg handles item already owned by shop) */
    if (!IS_SOFT(game.level.at(bx, by).typ)) {
        /* <x,y> is spot where you initiated throw, not gb.bhitpos */
        await container_impact_dmg(obj, u.ux, u.uy);
        impact_disturbs_zombies(obj, true);
    }
    /* charge for items thrown out of shop;
       shk takes possession for items thrown into one */
    if ((game.u.ushops || obj.unpaid) && obj !== u.uball)
        await check_shop_obj(obj, bx, by, false);

    stackobj(obj);
    if (obj === u.uball)
        await drop_ball(bx, by);
    if (cansee(bx, by))
        newsym(bx, by);
    if (obj_sheds_light(obj))
        game.vision_full_recalc = 1;

    throwit_return(false);
    return;
}

// src/dothrow.c:2309 gem_accept(), a unicorn accepts or rejects a gem,
// adjusts Luck from its value and identification state, then relocates.
async function gem_accept(mon, obj) {
    const objclass = game.objects[obj.otyp];
    const is_buddy = sgn(mon.data.maligntyp)
        === sgn(game.u.ualign?.type ?? 0);
    const is_gem = objclass.oc_material === MATERIALS.GEMSTONE;
    let message = Monnam(mon);
    let accepted = false;

    mon.mpeaceful = 1;
    mon.mavenge = 0;

    if (obj.dknown && objclass.oc_name_known) {
        if (is_gem) {
            if (is_buddy) {
                message += ' gratefully';
                change_luck(5);
            } else {
                message += ' hesitatingly';
                change_luck(rn2(7) - 3);
            }
            accepted = true;
        }
    } else if (obj.oname != null || objclass.oc_uname) {
        if (is_gem) {
            if (is_buddy) {
                message += ' gratefully';
                change_luck(2);
            } else {
                message += ' hesitatingly';
                change_luck(rn2(3) - 1);
            }
            accepted = true;
        }
    } else if (is_gem) {
        if (is_buddy) {
            message += ' gratefully';
            change_luck(1);
        } else {
            message += ' hesitatingly';
            change_luck(rn2(3) - 1);
        }
        accepted = true;
    } else {
        message += ' graciously';
        accepted = true;
    }

    if (accepted) {
        message += ' accepts your gift.';
        if (game.u.ushops || obj.unpaid)
            await check_shop_obj(obj, mon.mx, mon.my, true);
        const { mpickobj } = await import('./steal.js');
        await mpickobj(mon, obj);
    } else {
        message += ' is not interested in your junk.';
    }

    if (!Blind())
        await pline(message);
    const { rloc, tele_restrict } = await import('./teleport.js');
    if (!await tele_restrict(mon))
        await rloc(mon, RLOC_MSG);
    return accepted ? 1 : 0;
}

// src/dothrow.c:2013 thitmonst() - resolve a thrown object at a monster.
//
// The base roll is shared by every object type. In particular, cream pies
// spend rnd(20) before their separate Dexterity check, even though the base
// to-hit number is not used for them.
export async function thitmonst(mon, obj) {
    const u = game.u;
    const mdat = game.mons[mon.mnum];
    const guaranteed_hit = engulfing_u(mon);
    const hmode = obj === u.uwep ? HMON_APPLIED
                  : obj === game.kickedobj ? HMON_KICKED : HMON_THROWN;

    const Luck = (u.uluck || 0) + (u.moreluck || 0);
    let tmp = -1 + Luck + find_mac(mon) + (u.uhitinc || 0)
              + (u.ulevel || 0);
    const dex = ACURR(A_DEX);
    if (dex < 4)
        tmp -= 3;
    else if (dex < 6)
        tmp -= 2;
    else if (dex < 8)
        tmp -= 1;
    else if (dex >= 14)
        tmp += dex - 14;

    let disttmp = 3 - distmin(u.ux, u.uy, mon.mx, mon.my);
    if (disttmp < -4)
        disttmp = -4;
    tmp += disttmp;

    if (u.uarmg && u.uwep
        && game.objects[u.uwep.otyp].oc_skill === SKILLS.P_BOW) {
        if (u.uarmg.otyp === ONAMES.GAUNTLETS_OF_POWER)
            tmp -= 2;
        else if (u.uarmg.otyp === ONAMES.GAUNTLETS_OF_FUMBLING)
            tmp -= 3;
    }

    tmp += omon_adj(mon, obj, true);
    if (is_orc(mdat) && is_elf(game.youmonst.data))
        tmp++;
    if (guaranteed_hit)
        tmp += 1000;

    /* src/dothrow.c:2082, unicorn gifts precede the ordinary to-hit roll. */
    const uslinging = !!u.uwep
        && game.objects[u.uwep.otyp].oc_skill === SKILLS.P_SLING;
    if (obj.oclass === OCLASSES.GEM_CLASS && is_unicorn(mdat)
        && game.objects[obj.otyp].oc_material !== MATERIALS.MINERAL
        && !uslinging) {
        if (helpless(mon)) {
            await tmiss(obj, mon, false);
            return 0;
        }
        if (mon.mtame) {
            await pline(`${Monnam(mon)} catches and drops ${the(xname(obj))}.`);
            return 0;
        }
        await pline(`${Monnam(mon)} catches ${the(xname(obj))}.`);
        return await gem_accept(mon, obj);
    }

    const specialForLeader = ((obj.oartifact ?? 0) === game.urole?.questarti
        || !!game.objects[obj.otyp].oc_unique
        || (obj.otyp === ONAMES.FAKE_AMULET_OF_YENDOR && !obj.known))
        && mon.m_id === game.quest_status?.leader_m_id;
    if (hmode !== HMON_APPLIED && specialForLeader) {
        mon.msleeping = 0;
        mon.mstrategy &= ~STRAT_WAITMASK;
        if (mon.mcanmove) {
            await pline(`${Some_Monnam(mon)} catches ${the(xname(obj))}.`);
            if (((game.u.uevent?.invoked && game.objects[obj.otyp].oc_unique
                  && obj.otyp !== ONAMES.AMULET_OF_YENDOR)
                 || !mon.mpeaceful)) {
                if (mon.mpeaceful && !Deaf()) {
                    fully_identify_obj(obj);
                    await pline(`"${The(xname(obj))}'s part in this is finished."`);
                    await pline('"We will guard it in case it is ever needed again."');
                }
                if (game.u.ushops || obj.unpaid) /* not very likely... */
                    await check_shop_obj(obj, mon.mx, mon.my, false);
                const { mpickobj } = await import('./steal.js');
                await mpickobj(mon, obj);
            } else {
                const { finish_quest } = await import('./quest.js');
                await finish_quest(obj);
                const next2u = distmin(mon.mx, mon.my, u.ux, u.uy) <= 1;
                await pline(`${Some_Monnam(mon)} ${next2u ? 'hands' : 'tosses'} ${the(xname(obj))} back to you.`);
                if (!next2u)
                    await sho_obj_return_to_u(obj);
                await addinv(obj);
                await encumber_msg();
            }
            return 1;
        }
        return 0;
    }

    const dieroll = rnd(20);

    if (obj.oclass === OCLASSES.WEAPON_CLASS || is_weptool(obj, game.objects)
        || obj.oclass === OCLASSES.GEM_CLASS) {
        if (hmode === HMON_KICKED) {
            tmp -= is_ammo(obj) ? 5 : 3;
        } else if (is_ammo(obj)) {
            if (!ammo_and_launcher(obj, u.uwep)) {
                tmp -= 4;
            } else {
                tmp += (u.uwep.spe || 0) - greatest_erosion(u.uwep);
                tmp += weapon_hit_bonus(u.uwep);
                if (u.uwep.oartifact)
                    tmp += spec_abon(u.uwep, mon);
                /*
                 * Elves and Samurais are highly trained w/bows,
                 * especially their own special types of bow.
                 * Polymorphing won't make you a bow expert.
                 */
                if ((Race_if(PMNAMES.PM_ELF) || Role_if(PMNAMES.PM_SAMURAI))
                    && (!Upolyd(u) || your_race(game.youmonst.data))
                    && game.objects[u.uwep.otyp].oc_skill === P_BOW) {
                    ++tmp;
                    if ((Race_if(PMNAMES.PM_ELF) && u.uwep.otyp === ONAMES.ELVEN_BOW)
                        || (Role_if(PMNAMES.PM_SAMURAI)
                            && u.uwep.otyp === ONAMES.YUMI))
                        ++tmp;
                }
            }
        } else {
            if (obj.otyp === ONAMES.BOOMERANG)
                tmp += 4;
            else if (throwing_weapon(obj))
                tmp += 2;
            else if (obj === game.thrownobj)
                tmp -= 2;
            tmp += weapon_hit_bonus(obj);
        }

        if (tmp >= dieroll) {
            const wasthrown = !!game.thrownobj;
            const chopper = is_axe(obj); // hmon may destroy the object
            let survives = !DEADMONSTER(mon);
            // API.md:1263. Applied polearms ask only attack_monster.
            if (hmode !== HMON_APPLIED
                || await extension_attack_monster(mon, 'projectile'))
                survives = await hmon(mon, obj, hmode, dieroll);
            // src/dothrow.c:2263. This aftermath also follows a refused hit.
            if (survives && mon.wormno)
                await cutworm(mon, game.bhitpos.x, game.bhitpos.y, chopper);
            exercise(A_DEX, true);
            if (wasthrown && !game.thrownobj)
                return 1;
            if (should_mulch_missile(obj)) {
                if (game.u.ushops || obj.unpaid)
                    await check_shop_obj(obj, game.bhitpos.x, game.bhitpos.y, true);
                obfree(obj, null);
                game.thrownobj = null;
                return 1;
            }
            await passive_obj(mon, obj);
        } else {
            await tmiss(obj, mon, true);
            if (hmode === HMON_APPLIED)
                await wakeup(mon, true);
        }
    } else if (obj.otyp === ONAMES.HEAVY_IRON_BALL
               || obj.otyp === ONAMES.BOULDER) {
        exercise(A_STR, true);
        if (tmp >= dieroll) {
            exercise(A_DEX, true);
            await hmon(mon, obj, hmode, dieroll);
        } else {
            await tmiss(obj, mon, true);
        }
    } else if ((obj.otyp === ONAMES.EGG || obj.otyp === ONAMES.CREAM_PIE
                || obj.otyp === ONAMES.BLINDING_VENOM
                || obj.otyp === ONAMES.ACID_VENOM)
               && (guaranteed_hit || dex > rnd(25))) {
        await hmon(mon, obj, hmode, dieroll);
        return 1;
    } else if (obj.oclass === OCLASSES.POTION_CLASS
               && (guaranteed_hit || dex > rnd(25))) {
        if (!(await extension_attack_monster(mon, 'projectile'))) return 0;
        const { potionhit } = await import('./potion.js');
        await potionhit(mon, obj, POTHIT_HERO_THROW);
        return 1;
    } else {
        const dog = await import('./dog.js');
        const acceptsFood = befriend_with_obj(mdat, obj)
            || (mon.mtame && dog.dogfood(mon, obj) <= dog.ACCFOOD);
        if (acceptsFood) {
            if (await dog.tamedog(mon, obj, true))
                return 1;
            await tmiss(obj, mon, false);
            mon.msleeping = 0;
            mon.mstrategy &= ~STRAT_WAITMASK;
        } else if (guaranteed_hit) {
            const md = u.ustuck.data;
            await wakeup(mon, true);
            if (obj.otyp === ONAMES.CORPSE
                && touch_petrifies(game.mons[obj.corpsenm]) && is_animal(md)) {
                await minstapetrify(u.ustuck, true);
                if (!u.uswallow) {
                    delobj(obj);
                    return 1;
                }
            }
            const trail = digests(md) ? ' entrails' : is_whirly(md) ? ' currents' : '';
            let monname = mon_nam(mon);
            if (trail)
                monname = s_suffix(monname);
            await pline(`${Tobjnam(obj, 'vanish')} into ${monname}${trail}.`);
        } else {
            await tmiss(obj, mon, true);
        }
    }

    return 0;
}

// src/dothrow.c:1951 tmiss() - report a miss, then sometimes wake the target.
async function tmiss(obj, mon, maybe_wakeup) {
    const missile = mshot_xname(obj);

    if (!canseemon(mon))
        await pline(`${The(missile)} ${otense(obj, 'miss')}.`);
    else
        await miss(missile, mon);
    if (maybe_wakeup && !rn2(3))
        await wakeup(mon, true);
}

// src/dothrow.c:2582 breaktest() — does this object break on impact?
export function breaktest(obj) {
    let nonbreakchance = 1;

    if (obj.oclass === OCLASSES.ARMOR_CLASS
        && game.objects[obj.otyp].oc_material === MATERIALS.GLASS)
        nonbreakchance = 90;

    if (obj_resists(obj, nonbreakchance, 99))
        return false;
    if (game.objects[obj.otyp].oc_material === MATERIALS.GLASS
        && !obj.oartifact && obj.oclass !== OCLASSES.GEM_CLASS)
        return true;
    switch (obj.oclass === OCLASSES.POTION_CLASS ? ONAMES.POT_WATER
                                                 : obj.otyp) {
    case ONAMES.EXPENSIVE_CAMERA:
    case ONAMES.POT_WATER: /* really, all potions */
    case ONAMES.EGG:
    case ONAMES.CREAM_PIE:
    case ONAMES.MELON:
    case ONAMES.ACID_VENOM:
    case ONAMES.BLINDING_VENOM:
        return true;
    default:
        return false;
    }
}


// src/dothrow.c:1256 toss_up() — an object thrown upward comes back down on
// the hero's head. Returns FALSE if the object was destroyed.
export async function toss_up(obj, hitsroof) {
    let action;
    const otyp = obj.otyp;
    const petrifier = ((otyp === ONAMES.EGG || otyp === ONAMES.CORPSE)
                       && ismnum(obj.corpsenm)
                       && touch_petrifies(game.mons[obj.corpsenm]));
    /* note: obj->quan == 1 */

    if (!has_ceiling(game.u.uz)) {
        action = 'flies up into'; /* into "the sky" or "the water above" */
    } else if (hitsroof) {
        if (breaktest(obj)) {
            await pline(`${Doname2(obj)} hits the ${ceiling(game.u.ux, game.u.uy)}.`);
            await breakmsg(obj, !Blind());
            /* crackable armor will return True for breaktest() but will
               usually return False for breakobj() */
            if (!await breakobj(obj, game.u.ux, game.u.uy, true, true)) {
                await hitfloor(obj, false);
                game.thrownobj = null;
                return true;
            }
            return false;
        }
        action = 'hits';
    } else {
        action = 'almost hits';
    }
    await pline(`${Doname2(obj)} ${action} the ${ceiling(game.u.ux, game.u.uy)
                }, then falls back on top of your ${body_part(HEAD)}.`);

    /* object now hits you */

    if (obj.oclass === OCLASSES.POTION_CLASS) {
        await potionhit(game.youmonst, obj, POTHIT_HERO_THROW);
    } else if (breaktest(obj)) {
        let blindinc;

        /* need to check for blindness result prior to destroying obj */
        blindinc = ((otyp === ONAMES.CREAM_PIE || otyp === ONAMES.BLINDING_VENOM)
                    /* AT_WEAP is ok here even if attack type was AT_SPIT */
                    && can_blnd(game.youmonst, game.youmonst, ATTKS.AT_WEAP, obj))
                       ? rnd(25)
                       : 0;
        await breakmsg(obj, !Blind());
        if (await breakobj(obj, game.u.ux, game.u.uy, true, true))
            obj = null; /* it's now gone */

        switch (otyp) {
        case ONAMES.EGG:
            if (petrifier && !Stone_resistance()
                && !(poly_when_stoned(game.youmonst.data)
                     && await polymon(PMNAMES.PM_STONE_GOLEM))) {
                /* egg ends up "all over your face"; perhaps
                   visored helmet should still save you here */
                if (game.u.uarmh)
                    await Your(`${helm_simple_name(game.u.uarmh)} fails to protect you.`);
                return await toss_up_petrify(obj);
            }
            /* FALLTHRU */
        case ONAMES.CREAM_PIE:
        case ONAMES.BLINDING_VENOM:
            await pline(`You've got it all over your ${body_part(FACE)}!`);
            if (blindinc) {
                if (otyp === ONAMES.BLINDING_VENOM && !Blind())
                    await pline('It blinds you!');
                game.u.ucreamed = (game.u.ucreamed | 0) + blindinc;
                await make_blinded(((game.u.intrinsic?.HBlinded | 0) & TIMEOUT) + blindinc, false);
                if (!Blind())
                    await Your('vision quickly clears.'); /* Your1(vision_clears) */
            }
            break;
        default:
            break;
        }
        if (!obj)
            return false;
        /* 'obj' still exists, so drop it and return True */
        await hitfloor(obj, false);
        game.thrownobj = null;
    } else if (harmless_missile(obj)) {
        await pline("It doesn't hurt.");
        await hitfloor(obj, false);
        game.thrownobj = null;
    } else { /* neither potion nor other breaking object */
        const material = game.objects[otyp].oc_material;
        const is_silver = (material === MATERIALS.SILVER);
        const less_damage = (hard_helmet(game.u.uarmh)
                             && (!is_silver || !Hate_silver()));
        let harmless = (stone_missile(obj)
                        && passes_rocks(game.youmonst.data));
        let artimsg = false;
        let dmg = dmgval(obj, game.youmonst);

        if (obj.oartifact && !harmless) {
            /* need a fake die roll here; rn1(18,2) avoids 1 and 20 */
            const dmgptr = { v: dmg };
            artimsg = await artifact_hit(null, game.youmonst, obj, dmgptr, rn1(18, 2));
            dmg = dmgptr.v;
        }

        if (!dmg) { /* probably wasn't a weapon; base damage on weight */
            dmg = Math.trunc((obj.owt + (WT_TO_DMG - 1)) / WT_TO_DMG);
            dmg = (dmg <= 1) ? 1 : rnd(dmg);
            if (dmg > 6)
                dmg = 6;
            /* since obj is a non-weapon, bonuses for silver and blessed
               haven't been applied (otherwise '!dmg' test will fail when
               they're applicable here); we don't have to worry about
               dmgval()'s artifact light against gremlin or axe against
               woody creature since both involve weapons; hero-as-shade is
               hypothetical because hero can't polymorph into that form */
            if (game.youmonst.data === game.mons[PMNAMES.PM_SHADE] && !is_silver)
                dmg = 0;
            if (obj.blessed && mon_hates_blessings(game.youmonst))
                dmg += rnd(4);
            if (is_silver && Hate_silver())
                dmg += rnd(20);
        }
        if (dmg > 1 && less_damage)
            dmg = 1;
        if (dmg > 0)
            dmg += (game.u.udaminc | 0);
        if (dmg < 0)
            dmg = 0; /* beware negative rings of increase damage */
        dmg = Maybe_Half_Phys(dmg);

        if (game.u.uarmh) {
            /* note: 'harmless' and 'petrifier' are mutually exclusive */
            if ((less_damage && dmg < (Upolyd(game.u) ? game.u.mh : game.u.uhp)) || harmless) {
                if (!artimsg) {
                    if (!harmless) /* !harmless => less_damage here */
                        await pline('Fortunately, you are wearing a hard helmet.');
                    else
                        await pline(`Unfortunately, you are wearing ${
                                    an(helm_simple_name(game.u.uarmh))}.`); /* helm or hat */
                }

            /* helmet definitely protects you when it blocks petrification */
            } else if (!petrifier) {
                if (game.flags.verbose)
                    await Your(`${helm_simple_name(game.u.uarmh)} does not protect you.`);
            }
            /* stone missile against hero in xorn form would have been
               harmless, but hitting a worn helmet negates that */
            harmless = false;
        } else if (petrifier && !Stone_resistance()
                   && !(poly_when_stoned(game.youmonst.data)
                        && await polymon(PMNAMES.PM_STONE_GOLEM))) {
            return await toss_up_petrify(obj);
        }
        if (is_silver && Hate_silver())
            await pline_The('silver sears you!');
        if (harmless)
            await hit(thesimpleoname(obj), game.youmonst, " but doesn't hurt.");

        await hitfloor(obj, true);
        game.thrownobj = null;
        if (!harmless)
            await losehp(dmg, 'falling object', KILLED_BY_AN);
    }
    return true;
}

/* the `petrify:` label of src/dothrow.c toss_up(): "what goes up..." */
async function toss_up_petrify(obj) {
    game.killer = { format: KILLED_BY, name: 'elementary physics' };
    await You('turn to stone.');
    if (obj)
        await dropy(obj); /* bypass most of hitfloor() */
    game.thrownobj = null; /* now either gone or on floor */
    await done(STONING);
    return obj ? true : false;
}

// src/dothrow.c:1430 throwing_weapon() — a weapon meant to be thrown.
export function throwing_weapon(obj) {
    return (is_missile(obj) || is_spear(obj)
            /* daggers and knife (excludes scalpel) */
            || (is_blade(obj) && !is_sword(obj)
                && (game.objects[obj.otyp].oc_dir & PIERCE) !== 0)
            || obj.otyp === ONAMES.WAR_HAMMER || obj.otyp === ONAMES.AKLYS);
}

// src/dothrow.c AutoReturn() macro. Aklys and Mjollnir return only when
// thrown from the primary weapon slot. Boomerangs return from any slot.
function AutoReturn(obj, wep_mask) {
    return !!obj && (((wep_mask & W_WEP)
                      && (obj.otyp === ONAMES.AKLYS
                          || (obj.oartifact === ART_MJOLLNIR
                              && Role_if(PMNAMES.PM_VALKYRIE))))
                     || obj.otyp === ONAMES.BOOMERANG);
}

// src/dothrow.c dothrow() — the 't' command.
//
// ok_to_throw() reads nothing (it only fails for notake, nohands or being
// overloaded), then getobj() takes the object letter and throw_obj() the
// direction. Three keys in total, and leaving them unconsumed ran both as
// commands.
// src/dothrow.c throw_ok() — which objects getobj should suggest for 't'.
//
// The '-' choice is EXCLUDED outright, so the prompt has no "- " prefix the
// way the quiver's does. A wielded single item is downplayed but still
// selectable; coins and weapons are suggested, gems only when slinging.
// include/obj.h:269 uslinging()
function uslinging() {
    return !!game.u.uwep
           && game.objects[game.u.uwep.otyp].oc_skill === SKILLS.P_SLING;
}

function throw_ok(obj) {
    if (!obj)
        return GETOBJ_EXCLUDE;

    if (obj.bknown && welded(obj)) /* not a candidate if known to be stuck */
        return GETOBJ_DOWNPLAY;

    if (AutoReturn(obj, obj.owornmask || 0)
        /* to get here, obj is boomerang or is uwep and (alkys or Mjollnir) */
        && (obj.oartifact !== ART_MJOLLNIR
            || ACURR(A_STR) >= STR19(25)))
        return GETOBJ_SUGGEST;
    if (obj.quan === 1
        && (obj === game.u.uwep || (obj === game.u.uswapwep && game.u.twoweap)))
        return GETOBJ_DOWNPLAY;

    if (obj.oclass === OCLASSES.COIN_CLASS)
        return GETOBJ_SUGGEST;

    if (!uslinging() && obj.oclass === OCLASSES.WEAPON_CLASS)
        return GETOBJ_SUGGEST;
    /* Possible extension: exclude weapons that make no sense to throw,
       such as whips, bows, slings, rubber hoses. */
    if (uslinging() && obj.oclass === OCLASSES.GEM_CLASS)
        return GETOBJ_SUGGEST;

    if (throws_rocks(game.youmonst.data) && obj.otyp === ONAMES.BOULDER)
        return GETOBJ_SUGGEST;

    return GETOBJ_DOWNPLAY;
}

// src/dothrow.c:297 ok_to_throw(), a count limits this volley to one turn.
async function ok_to_throw(shotlimit_p) {
    shotlimit_p.value = Math.max(0, Math.min(LARGEST_INT, game.command_count ?? 0));
    game.multi = 0;
    if (notake(game.youmonst.data)) {
        await You('are physically incapable of throwing or shooting anything.');
        return false;
    }
    if (nohands(game.youmonst.data)) {
        await You_cant('throw or shoot without hands.');
        return false;
    }
    const { check_capacity } = await import('./hack.js');
    return !await check_capacity(null);
}

// src/dothrow.c:352 dothrow()
export async function dothrow() {
    const shotlimit = { value: 0 };
    if (!await ok_to_throw(shotlimit))
        return ECMD_OK;
    const obj = await getobj('throw', throw_ok, GETOBJ_PROMPT | GETOBJ_ALLOWCNT);

    return obj ? await throw_obj(obj, shotlimit.value) : ECMD_CANCEL;
}

function note_unported_dothrow(what) {
    (game.unported ||= new Set()).add(what);
}

// src/dothrow.c:656 walk_path() — Bresenham from src to dest, calling
// check_proc at every step and stopping early when it returns false.
//
// On failure dest_cc is rewritten to the LAST square that passed, which is how
// callers learn where the path was blocked. C's comment notes the algorithm
// handles slanted moves suboptimally — a diagonal that clips a corner fails
// rather than routing around it — and that quirk is part of the behaviour.
export async function walk_path(src_cc, dest_cc, check_proc, arg) {
    let err;
    let x, y, dx, dy, x_change, y_change, i, prev_x, prev_y;
    let keep_going = true;

    dx = dest_cc.x - src_cc.x;
    dy = dest_cc.y - src_cc.y;
    prev_x = x = src_cc.x;
    prev_y = y = src_cc.y;

    if (dx < 0) {
        x_change = -1;
        dx = -dx;
    } else {
        x_change = 1;
    }
    if (dy < 0) {
        y_change = -1;
        dy = -dy;
    } else {
        y_change = 1;
    }
    i = err = 0;
    if (dx < dy) {
        while (i++ < dy) {
            prev_x = x;
            prev_y = y;
            y += y_change;
            err += dx << 1;
            if (err > dy) {
                x += x_change;
                err -= dy << 1;
            }
            /* check for early exit condition */
            if (!(keep_going = await check_proc(arg, x, y)))
                break;
        }
    } else {
        while (i++ < dx) {
            prev_x = x;
            prev_y = y;
            x += x_change;
            err += dy << 1;
            if (err > dx) {
                y += y_change;
                err -= dx << 1;
            }
            /* check for early exit condition */
            if (!(keep_going = await check_proc(arg, x, y)))
                break;
        }
    }

    if (keep_going)
        return true; /* successful */

    dest_cc.x = prev_x;
    dest_cc.y = prev_y;
    return false;
}

// src/dothrow.c:590 endmultishot()
export async function endmultishot(verbose) {
    const m_shot = (game.m_shot ||= { n: 0, i: 0, o: 0, s: 0 });

    if (m_shot.i < m_shot.n) {
        if (verbose && !game.context?.mon_moving) {
            await You(`stop ${m_shot.s ? 'firing' : 'throwing'} after the ${
                m_shot.i}${ordin(m_shot.i)} ${m_shot.s ? 'shot' : 'toss'}.`);
        }
        m_shot.n = m_shot.i; /* make current shot be the last */
    }
}

// src/dothrow.c:742 hurtle_jump(); arg is the {range} box hurtle_step reads
export async function hurtle_jump(arg, x, y) {
    let res;
    const save_EWwalking = game.u.uprops?.WWALKING;

    /* prevent jumping over water from being placed in that water */
    (game.u.uprops ||= {}).WWALKING = (game.u.uprops.WWALKING | 0) | I_SPECIAL;
    res = await hurtle_step(arg, x, y);
    if (save_EWwalking)
        game.u.uprops.WWALKING = save_EWwalking;
    else
        delete game.u.uprops.WWALKING;
    return res;
}

/* include/dungeon.h Sokoban */
const Sokoban = () => !!game.level?.flags?.sokoban_rules;
/* include/hack.h Maybe_Half_Phys() */
const Maybe_Half_Phys = (dmg) =>
    (game.u.intrinsic?.HHalf_physical_damage || game.u.uprops?.HALF_PHDAM)
        ? Math.trunc((dmg + 1) / 2) : dmg;
/* include/youprop.h */
const Wwalking = () => !!(game.u.intrinsic?.HWwalking || game.u.uprops?.WWALKING);
const Swimming = () => !!(game.u.intrinsic?.HSwimming || game.u.uprops?.SWIMMING);
const Passes_walls = () => !!(game.u.intrinsic?.HPasses_walls || game.u.uprops?.WALLWALK);
/* include/hack.h:1414 NODIAG() */
const NODIAG = (monnum) => monnum === PMNAMES.PM_GRID_BUG;

// src/dothrow.c:773 hurtle_step(); arg is a {range} box, the C int pointer
export async function hurtle_step(arg, x, y) {
    let ox, oy;
    const range = arg;
    let obj;
    let mon;
    let may_pass = true, via_jumping, stopping_short;
    let ttmp;
    let lev;
    let ltyp, dmg = 0;

    if (!isok(x, y)) {
        await You_feel('the spirits holding you back.');
        return false;
    } else if (!(await in_out_region(x, y))) {
        return false;
    } else if (range.range === 0) {
        return false; /* previous step wants to stop now */
    }
    via_jumping = ((game.u.uprops?.WWALKING | 0) & I_SPECIAL) !== 0;
    stopping_short = (via_jumping && range.range < 2);
    lev = game.level.at(x, y);
    ltyp = lev.typ;

    if (!Passes_walls() || !(may_pass = may_passwall(x, y))) {
        let why = null;
        const diagonal = (game.u.ux - x) !== 0 && (game.u.uy - y) !== 0,
              open_door = IS_DOOR(ltyp) && (lev.doormask & D_ISOPEN) !== 0,
              odoor_diag = open_door && diagonal;

        if (IS_OBSTRUCTED(game.level.at(x, y).typ)
            || closed_door(x, y) || odoor_diag) {
            why = IS_TREE(ltyp) ? 'bumping into a tree'
                  : IS_OBSTRUCTED(ltyp) ? 'bumping into a wall'
                    : odoor_diag ? 'bumping into a door frame'
                      : 'bumping into a closed door';
            if (odoor_diag)
                await You('hit the door frame!');
            await pline('Ouch!');
        } else if (ltyp === IRONBARS) {
            why = 'crashing into iron bars';
            await You('crash into some iron bars.  Ouch!');
        } else if ((obj = sobj_at(ONAMES.BOULDER, x, y)) != null) {
            why = 'bumping into a boulder';
            await You(`bump into a ${xname(obj)}.  Ouch!`);
        }  else if (!may_pass) {
            /* did we hit a no-dig non-wall position? */
            why = 'touching the edge of the universe';
            await You('smack into something!');
        } else if (diagonal
                   && bad_rock(game.youmonst.data, game.u.ux, y)
                   && bad_rock(game.youmonst.data, x, game.u.uy)) {
            const too_much = ((game.invent && game.invent.length)
                       && (inv_weight() + weight_cap() > WT_TOOMUCH_DIAGONAL));

            if (bigmonst(game.youmonst.data) || too_much) {
                why = 'wedging into a narrow crevice';
                await You(`${too_much ? 'and all your belongings ' : ''}get forcefully wedged into a crevice.`);
            }
        }
        if (why) {
            dmg = rnd(2 + range.range);
            await losehp(Maybe_Half_Phys(dmg), why, KILLED_BY);
            await wake_nearto(x, y, 10);
            return false;
        }
    }

    if ((mon = m_at(x, y)) != null) {
        let mnam;
        const glyph = glyph_at(x, y);

        mon.mundetected = 0; /* wakeup() will handle mimic */
        /* after unhiding; combination of a_monnam() and some_mon_nam();
           yields "someone" or "something" instead of "it" for unseen mon */
        mnam = x_monnam(mon, ARTICLE_A, null,
                        ((has_mgivenname(mon) ? SUPPRESS_SADDLE : 0)
                         | AUGMENT_IT),
                        false);
        if (glyph.kind !== 'mon' && glyph.kind !== 'invis')
            await You(`find ${mnam} by bumping into ${noit_mhim(mon)}.`);
        else
            await You(`bump into ${mnam}.`);
        await wakeup(mon, false);
        if (!canspotmon(mon))
            map_invisible(mon.mx, mon.my);
        await setmangry(mon, false);
        if (touch_petrifies(mon.data)
            /* this is a bodily collision, so check for body armor */
            && !game.u.uarmu && !game.u.uarm && !game.u.uarmc) {
            game.killer = { format: KILLED_BY, name: `bumping into ${an(pmname(mon.data, NEUTRAL))}` };
            await instapetrify(game.killer.name);
        }
        if (touch_petrifies(game.youmonst.data)
            && !which_armor(mon, W_ARMU | W_ARM | W_ARMC)) {
            await minstapetrify(mon, true);
        }
        await wake_nearto(x, y, 10);
        return false;
    }

    if ((game.u.ux - x) && (game.u.uy - y)
        && bad_rock(game.youmonst.data, game.u.ux, y)
        && bad_rock(game.youmonst.data, x, game.u.uy)) {
        /* Move at a diagonal. */
        if (Sokoban()) {
            await You('come to an abrupt halt!');
            return false;
        }
    }

    /* caller has already determined that dragging the ball is allowed;
       if ball is carried we might still need to drag the chain */
    if (Punished()) {
        const bc = { bc_control: 0, ballx: 0, bally: 0, chainx: 0, chainy: 0,
                     cause_delay: false };

        if (await drag_ball(x, y, bc, true))
            move_bc(0, bc.bc_control, bc.ballx, bc.bally, bc.chainx, bc.chainy);
    }

    ox = game.u.ux;
    oy = game.u.uy;
    await u_on_newpos(x, y); /* set u.<ux,uy>, u.usteed-><mx,my>; cliparound(); */
    newsym(ox, oy);    /* update old position */
    vision_recalc(1);  /* update for new position */
    await flush_screen(1);
    /* if terrain type changes, levitation or flying might become blocked
       or unblocked; might issue message, so do this after map+vision has
       been updated for new location instead of right after u_on_newpos() */
    if (ltyp !== game.level.at(ox, oy).typ)
        await switch_terrain();

    /* might be entering a special room (treasure zoo, thrown room, &c) that
       has a first-time entry message, or leaving shop with unpaid goods */
    await check_special_room(false);

    if (is_pool(x, y) && !game.u.uinwater && !extension_water_support_at(x, y)) {
        if (is_waterwall(x, y) || !(Levitation() || Flying() || Wwalking())) {
            /* couldn't move while hurtling; allow movement now so that
               drown() will give a chance to crawl out of pool and survive */
            game.multi = 0;
            await drown();
            return false;
        } else if (!Is_waterlevel(game.u.uz) && !stopping_short) {
            await Norep(`You move over ${an(is_moat(x, y) ? 'moat' : 'pool')}.`);
        }
    } else if (is_lava(x, y) && !stopping_short) {
        await Norep('You move over some lava.');
    }

    /* FIXME:
     * Each trap should really trigger on the recoil if it would
     * trigger during normal movement. However, not all the possible
     * side-effects of this are tested [as of 3.4.0] so we trigger
     * those that we have tested, and offer a message for the ones
     * that we have not yet tested.
     */
    if ((ttmp = t_at(x, y)) != null) {
        if (stopping_short) {
            ; /* see the comment above hurtle_jump() */
        } else if (ttmp.ttyp === MAGIC_PORTAL) {
            await dotrap(ttmp, NO_TRAP_FLAGS);
            return false;
        } else if (ttmp.ttyp === VIBRATING_SQUARE) {
            await pline('The ground vibrates as you pass it.');
            await dotrap(ttmp, NO_TRAP_FLAGS); /* doesn't print messages */
        } else if (ttmp.ttyp === FIRE_TRAP) {
            await dotrap(ttmp, NO_TRAP_FLAGS);
        } else if ((is_pit(ttmp.ttyp) || is_hole(ttmp.ttyp)) && Sokoban()) {
            /* air currents overcome the recoil in Sokoban;
               when jumping, caller performs last step and enters trap */
            if (!via_jumping)
                await dotrap(ttmp, NO_TRAP_FLAGS);
            range.range = 0;
            return true;
        } else {
            if (ttmp.tseen)
                await You(`pass right over ${an(trapname(ttmp.ttyp, false))}.`);
        }
    }
    if (--range.range < 0) /* make sure our range never goes negative */
        range.range = 0;
    if (range.range !== 0 && game.animationFrame)
        await game.animationFrame(); /* nh_delay_output() */
    return true;
}

// src/dothrow.c:957 will_hurtle()
export function will_hurtle(mon, x, y) {
    if (!isok(x, y))
        return false;
    /*
     * TODO: Treat walls, doors, iron bars, pools, lava, etc. specially
     * rather than just stopping before.
     */
    if (mon.data.msize >= MFLAGS.MZ_HUGE || mon === game.u.ustuck || mon.mtrapped)
        return false;
    return goodpos(x, y, mon, MM_IGNOREWATER | MM_IGNORELAVA);
}

// src/dothrow.c:992 mhurtle_step(); arg is the monster
export async function mhurtle_step(arg, x, y) {
    const mon = arg;
    let mtmp;

    if (!isok(x, y))
        return false;

    if (will_hurtle(mon, x, y) && await m_in_out_region(mon, x, y)) {
        let res;

        if (mon !== game.u.usteed) {
            remove_monster(mon.mx, mon.my);
            newsym(mon.mx, mon.my);
            place_monster(mon, x, y);
            newsym(mon.mx, mon.my);
        } else {
            /* steed is hurtling, move hero which will also move steed */
            game.u.ux0 = game.u.ux, game.u.uy0 = game.u.uy;
            await u_on_newpos(x, y);
            newsym(game.u.ux0, game.u.uy0); /* update old position */
            vision_recalc(0); /* new location => different lines of sight */
        }
        await flush_screen(1);
        if (game.animationFrame)
            await game.animationFrame(); /* nh_delay_output() */
        set_apparxy(mon);
        if (is_waterwall(x, y))
            return false;
        res = await mintrap(mon, HURTLING);
        if (res === Trap_Killed_Mon
            || res === Trap_Caught_Mon
            || res === Trap_Moved_Mon)
            return false;
        return true;
    }
    if ((mtmp = m_at(x, y)) != null && mtmp !== mon) {
        if (canseemon(mon) || canseemon(mtmp))
            await pline(`${Monnam(mon)} bumps into ${a_monnam(mtmp)}.`);
        await wakeup(mtmp, !game.context?.mon_moving);
        /* check whether 'mon' is turned to stone by touching 'mtmp' */
        if (touch_petrifies(mtmp.data)
            && !which_armor(mon, W_ARMU | W_ARM | W_ARMC)) {
            await minstapetrify(mon, !game.context?.mon_moving);
            newsym(mon.mx, mon.my);
        }
        /* and whether 'mtmp' is turned to stone by being touched by 'mon' */
        if (touch_petrifies(mon.data)
            && !which_armor(mtmp, W_ARMU | W_ARM | W_ARMC)) {
            await minstapetrify(mtmp, !game.context?.mon_moving);
            newsym(mtmp.mx, mtmp.my);
        }
    } else if (u_at(x, y)) {
        /* a monster has caused 'mon' to hurtle against hero */
        await pline(`${Some_Monnam(mon)} bumps into you.`);
        await stop_occupation();
        /* check whether 'mon' is turned to stone by touching poly'd hero */
        if (Upolyd(game.u) && touch_petrifies(game.youmonst.data)
            && !which_armor(mon, W_ARMU | W_ARM | W_ARMC)) {
            /* give poly'd hero credit/blame despite a monster causing it */
            await minstapetrify(mon, true);
            newsym(mon.mx, mon.my);
        }
        /* and whether hero is turned to stone by being touched by 'mon' */
        if (touch_petrifies(mon.data) && !(game.u.uarmu || game.u.uarm || game.u.uarmc)) {
            game.killer = { format: KILLED_BY,
                            name: `being hit by ${
                     /* combine m_monnam() and noname_monnam():
                        "{your,a} hurtling cockatrice" w/o assigned name */
                     x_monnam(mon, mon.mtame ? ARTICLE_YOUR : ARTICLE_A,
                              'hurtling', EXACT_NAME | SUPPRESS_NAME, false)}` };
            await instapetrify(game.killer.name);
            newsym(game.u.ux, game.u.uy);
        }
    }

    return false;
}

// src/dothrow.c:1078 hurtle(); move the hero after recoil or knockback
export async function hurtle(dx, dy, range, verbose) {
    const uc = { x: 0, y: 0 }, cc = { x: 0, y: 0 };

    /* The chain is stretched vertically, so you shouldn't be able to move
     * very far diagonally.  The premise that you should be able to move one
     * spot leads to calculations that allow you to only move one spot away
     * from the ball, if you are levitating over the ball, or one spot
     * towards the ball, if you are at the end of the chain.  Rather than
     * bother with all of that, assume that there is no slack in the chain
     * for diagonal movement, give the player a message and return.
     */
    if (Punished() && !carried(game.u.uball)) {
        await You_feel('a tug from the iron ball.');
        nomul(0);
        return;
    } else if (game.u.utrap) {
        await You(`are anchored by the ${
            (game.u.utraptype === TT_WEB) ? 'web'
            : (game.u.utraptype === TT_LAVA) ? hliquid('lava')
              : (game.u.utraptype === TT_INFLOOR) ? surface(game.u.ux, game.u.uy)
                : (game.u.utraptype === TT_BURIEDBALL) ? 'buried ball'
                  : 'trap'}.`);
        nomul(0);
        return;
    }

    /* make sure dx and dy are [-1,0,1] */
    dx = sgn(dx);
    dy = sgn(dy);

    if (!range || (!dx && !dy) || game.u.ustuck)
        return; /* paranoia */

    nomul(-range);
    game.multi_reason = 'moving through the air';
    game.nomovemsg = ''; /* it just happens */
    if (verbose)
        await You(`${(range > 1) ? 'hurtle' : 'float'} in the opposite direction.`);
    /* if we're in the midst of shooting multiple projectiles, stop */
    await endmultishot(true);
    uc.x = game.u.ux;
    uc.y = game.u.uy;
    /* this setting of cc is only correct if dx and dy are [-1,0,1] only */
    cc.x = game.u.ux + (dx * range);
    cc.y = game.u.uy + (dy * range);
    await walk_path(uc, cc, hurtle_step, { range });
}

// src/dothrow.c:1130 mhurtle(); move a monster along a straight path
export async function mhurtle(mon, dx, dy, range) {
    const mc = { x: 0, y: 0 }, cc = { x: 0, y: 0 };

    await wakeup(mon, !game.context?.mon_moving);
    /* At the very least, debilitate the monster */
    mon.movement = 0;
    mon.mstun = 1;

    /* Is the monster stuck or too heavy to push?
     * (very large monsters have too much inertia, even floaters and flyers)
     */
    if (mon.data.msize >= MFLAGS.MZ_HUGE || mon === game.u.ustuck || mon.mtrapped) {
        if (canseemon(mon))
            await pline(`${Monnam(mon)} doesn't budge!`);
        return;
    }

    /* Make sure dx and dy are [-1,0,1] */
    dx = sgn(dx);
    dy = sgn(dy);
    if (!range || (!dx && !dy))
        return; /* paranoia */
    /* don't let grid bugs be hurtled diagonally */
    if (dx && dy && NODIAG(mon.mnum))
        return;

    /* undetected monster can be moved by your strike */
    if (mon.mundetected) {
        mon.mundetected = 0;
        newsym(mon.mx, mon.my);
    }
    if (M_AP_TYPE(mon))
        seemimic(mon);

    /* Send the monster along the path */
    mc.x = mon.mx;
    mc.y = mon.my;
    cc.x = mon.mx + (dx * range);
    cc.y = mon.my + (dy * range);
    await walk_path(mc, cc, mhurtle_step, mon);
    if (!DEADMONSTER(mon)) {
        if (t_at(mon.mx, mon.my))
            await mintrap(mon, FORCEBUNGLE);
        else
            await minliquid(mon);
    }
    return;
}

// src/dothrow.c:447 find_launcher() — the launcher in inventory matching this
// ammo, preferring one whose B/U/C is known not-cursed; a known-cursed one is
// skipped outright and an unknown one is the fallback.
export function find_launcher(ammo) {
    let oX = null;

    if (!ammo)
        return null;

    for (const otmp of (game.invent || [])) {
        if (otmp.cursed && otmp.bknown)
            continue; /* known to be cursed, so skip */
        if (ammo_and_launcher(ammo, otmp)) {
            if (otmp.bknown)
                return otmp; /* known-B or known-U (known-C won't get here) */
            if (!oX)
                oX = otmp; /* unknown-BUC; used if no known-BU item found */
        }
    }
    return oX;
}

// src/dothrow.c:1520 autoquiver() — KMH -- Automatically fill quiver.
// Suggested by Jeffrey Bay <jbay@convex.hp.com>
function autoquiver() {
    let oammo = null, omissile = null, omisc = null, altammo = null;

    if (game.u.uquiver)
        return;

    /* Scan through the inventory */
    for (const otmp of (game.invent || [])) {
        if (otmp.owornmask || otmp.oartifact || !otmp.dknown) {
            ; /* Skip it */
        } else if (otmp.otyp === ONAMES.ROCK
                   /* seen rocks or known flint or known glass */
                   || (otmp.otyp === ONAMES.FLINT
                       && game.objects[otmp.otyp].oc_name_known)
                   || (otmp.oclass === OCLASSES.GEM_CLASS
                       && game.objects[otmp.otyp].oc_material === MATERIALS.GLASS
                       && game.objects[otmp.otyp].oc_name_known)) {
            if (uslinging())
                oammo = otmp;
            else if (ammo_and_launcher(otmp, game.u.uswapwep))
                altammo = otmp;
            else if (!omisc)
                omisc = otmp;
        } else if (otmp.oclass === OCLASSES.GEM_CLASS) {
            ; /* skip non-rock gems--they're ammo but
                 player has to select them explicitly */
        } else if (is_ammo(otmp)) {
            if (ammo_and_launcher(otmp, game.u.uwep))
                /* Ammo matched with launcher (bow+arrow, crossbow+bolt) */
                oammo = otmp;
            else if (ammo_and_launcher(otmp, game.u.uswapwep))
                altammo = otmp;
            else
                /* Mismatched ammo (no better than an ordinary weapon) */
                omisc = otmp;
        } else if (is_missile(otmp)) {
            /* Missile (dart, shuriken, etc.) */
            omissile = otmp;
        } else if (otmp.oclass === OCLASSES.WEAPON_CLASS && throwing_weapon(otmp)) {
            /* Ordinary weapon */
            if (game.objects[otmp.otyp].oc_skill === P_DAGGER && !omissile)
                omissile = otmp;
            else if (otmp.otyp === ONAMES.AKLYS)
                continue;
            else
                omisc = otmp;
        }
    }

    /* Pick the best choice */
    if (oammo)
        setuqwep(oammo);
    else if (omissile)
        setuqwep(omissile);
    else if (altammo)
        setuqwep(altammo);
    else if (omisc)
        setuqwep(omisc);

    return;
}

// src/dothrow.c:469 dofire(), fire from the quiver or use a wielded polearm.
export async function dofire() {
    const shotlimit = { value: 0 };
    let obj;
    let skip_fireassist = false;
    let res = ECMD_OK;
    const uwep = game.u.uwep;
    const uwep_Throw_and_Return = !!(uwep
        && AutoReturn(uwep, uwep.owornmask || 0)
        && (uwep.oartifact !== ART_MJOLLNIR
            || ACURR(A_STR) >= STR19(25)));

    if (!await ok_to_throw(shotlimit))
        return ECMD_OK;

    obj = game.u.uquiver;
    if (uwep_Throw_and_Return && (!obj || is_ammo(obj))) {
        obj = uwep;
        skip_fireassist = true;
    } else if (!obj) {
        if (!game.flags.autoquiver) {
            /* if we're wielding a polearm, apply it */
            if (game.u.uwep && is_pole(game.u.uwep)) {
                return use_pole(game.u.uwep, true);
            /* if we're wielding a bullwhip, apply it */
            } else if (game.u.uwep && game.u.uwep.otyp === ONAMES.BULLWHIP) {
                return use_whip(game.u.uwep);
            } else if ((game.iflags.fireassist !== false)
                       && game.u.uswapwep && is_pole(game.u.uswapwep)
                       && !(game.u.uswapwep.cursed && game.u.uswapwep.bknown)) {
                /* we have a known not-cursed polearm as swap weapon.
                   swap to it and retry */
                cmdq_add_ec(CQ_CANNED, doswapweapon);
                cmdq_add_ec(CQ_CANNED, dofire);
                return ECMD_OK; /* haven't taken any time yet */
            } else {
                await You("have no ammunition readied.");
            }
        } else {
            autoquiver();
            obj = game.u.uquiver;
            if (obj) {
                /* give feedback if quiver has now been filled */
                game.u.uquiver.owornmask &= ~W_QUIVER; /* less verbose */
                await prinv('You ready:', obj, 0);
                game.u.uquiver.owornmask |= W_QUIVER;
            } else {
                await You('have nothing appropriate for your quiver.');
            }
        }
    }

    /* if autoquiver is disabled or has failed, prompt for missile */
    if (!obj) {
        /* this gives its own feedback about populating the quiver slot */
        res = await doquiver_core("fire");
        if (res !== ECMD_OK && res !== ECMD_TIME)
            return res;

        obj = game.u.uquiver;
    }

    if (game.u.uquiver && is_ammo(game.u.uquiver)
        && (game.iflags.fireassist !== false) /* optlist.h:309 — default On */
        && !skip_fireassist) {
        let olauncher;

        if (game.u.uwep && is_pole(game.u.uwep) && (await could_pole_mon()))
            return use_pole(game.u.uwep, true);
        /* Try to find a launcher */
        if (ammo_and_launcher(game.u.uquiver, game.u.uwep)) {
            obj = game.u.uquiver;
        } else if (ammo_and_launcher(game.u.uquiver, game.u.uswapwep)) {
            /* swap weapons and retry fire */
            cmdq_add_ec(CQ_CANNED, doswapweapon);
            cmdq_add_ec(CQ_CANNED, dofire);
            return res;
        } else if ((olauncher = find_launcher(game.u.uquiver)) != null) {
            /* wield launcher, retry fire */
            if (game.u.uwep && !game.flags.pushweapon)
                cmdq_add_ec(CQ_CANNED, doswapweapon);
            cmdq_add_ec(CQ_CANNED, dowield);
            cmdq_add_key(CQ_CANNED, olauncher.invlet);
            cmdq_add_ec(CQ_CANNED, dofire);
            return res;
        }
    }

    const altres = obj ? await throw_obj(obj, shotlimit.value) : ECMD_CANCEL;
    /* fire can take time by filling quiver (if that causes something which
       was wielded to be unwielded) even if the throw itself gets cancelled */
    return (res === ECMD_TIME) ? res : altres;
}

// src/dothrow.c should_mulch_missile() — does fired/thrown ammo break?
export function should_mulch_missile(obj) {
    /* only ammo (excluding magic stones) or missiles will break */
    if (!obj || !(is_ammo(obj) || is_missile(obj))
        || obj.otyp === ONAMES.BOOMERANG
        || game.objects[obj.otyp].oc_magic)
        return false;

    /* we need ammo to stay around longer on average */
    const chance = 3 + greatest_erosion(obj) - (obj.spe || 0);
    let broken = chance > 1 ? !!rn2(chance) : !rn2(4);
    if (obj.blessed && (game.context?.mon_moving ? !rn2(3) : !rnl(4)))
        broken = false;

    /* Flint and hard gems don't break easily */
    if (((obj.oclass === OCLASSES.GEM_CLASS && game.objects[obj.otyp].oc_tough)
         || obj.otyp === ONAMES.FLINT)
        && !rn2(2))
        broken = false;

    return broken;
}

// src/dothrow.c:1913 omon_adj() — to-hit adjustment for a monster target.
// The !rn2(10) wake-up is a draw, fired only for a frozen mover that is
// allowed to notice.
export function omon_adj(mon, obj, mon_notices) {
    const mdat = game.mons[mon.mnum];
    let tmp = 0;

    /* size of target affects the chance of hitting */
    tmp += mdat.msize - MFLAGS.MZ_MEDIUM; /* -2..+5 */
    /* sleeping target is more likely to be hit */
    if (mon.msleeping)
        tmp += 2;
    /* ditto for immobilized target */
    if (!mon.mcanmove || !mdat.mmove) {
        tmp += 4;
        if (mon_notices && mdat.mmove && !rn2(10)) {
            mon.mcanmove = 1;
            mon.mfrozen = 0;
        }
    }
    /* some objects are more likely to hit than others */
    switch (obj.otyp) {
    case ONAMES.HEAVY_IRON_BALL:
        if (obj !== game.u.uball)
            tmp += 2;
        break;
    case ONAMES.BOULDER:
        tmp += 6;
        break;
    default:
        if (obj.oclass === OCLASSES.WEAPON_CLASS
            || is_weptool(obj, game.objects)
            || obj.oclass === OCLASSES.GEM_CLASS)
            tmp += hitval(obj, mon);
        break;
    }
    return tmp;
}

/* include/youprop.h:405 Half_gas_damage */
const Half_gas_damage = () => !!(game.u.ublindf && game.u.ublindf.otyp === ONAMES.TOWEL
                                 && game.u.ublindf.spe > 0);
/* include/hack.h next2u() */
const next2u = (px, py) => distu(px, py) <= 2;

// src/dothrow.c:2444 breaks(), does obj break at <x,y>?  Returns 1 if so.
export async function breaks(obj, x, y) {
    const in_view = Blind() ? false : cansee(x, y);

    if (!breaktest(obj))
        return 0;
    await breakmsg(obj, in_view);
    return await breakobj(obj, x, y, false, false);
}

// src/dothrow.c:2417 hero_breaks()
export async function hero_breaks(obj, x, y, breakflags) {
    /* from_invent: thrown or dropped by player; maybe on shop bill;
       by-hero is implicit so callers don't need to specify BRK_BY_HERO */
    const from_invent = (breakflags & BRK_FROM_INV) !== 0,
          in_view = Blind() ? false : (from_invent || cansee(x, y));
    let brk = (breakflags & BRK_KNOWN_OUTCOME);

    /* only call breaktest if caller hasn't already specified the outcome */
    if (!brk)
        brk = breaktest(obj) ? BRK_KNOWN2BREAK : BRK_KNOWN2NOTBREAK;
    if (brk === BRK_KNOWN2NOTBREAK)
        return 0;

    await breakmsg(obj, in_view);
    return await breakobj(obj, x, y, true, from_invent);
}

// src/dothrow.c:2457 release_camera_demon(), a broken expensive camera
// might let its demon out.
export async function release_camera_demon(obj, x, y) {
    let mtmp;

    if (!rn2(3)
        && (mtmp = await makemon(game.mons[rn2(3) ? PMNAMES.PM_HOMUNCULUS
                                            : PMNAMES.PM_IMP], x, y,
                           MM_NOMSG)) != null) {
        if (canspotmon(mtmp))
            await pline(`${Hallucination() ? An(rndmonnam())
                                           : 'The picture-painting demon'} is released!`);
        mtmp.mpeaceful = !obj.cursed ? 1 : 0;
        set_malign(mtmp);
    }
}

// src/dothrow.c:2480 breakobj(), the effects of a breakable object
// breaking; returns 1 if it broke.
export async function breakobj(obj, x, y, hero_caused, from_invent) {
    let fracture = false;
    let explosion = false;

    if (is_crackable(obj)) /* if erodeproof, erode_obj() will say so */
        return ((await erode_obj(obj, armor_simple_name(obj), ERODE_CRACK,
                                 EF_DESTROY | EF_VERBOSE)) === ER_DESTROYED) ? 1 : 0;

    switch (obj.oclass === OCLASSES.POTION_CLASS ? ONAMES.POT_WATER : obj.otyp) {
    case ONAMES.MIRROR:
        if (hero_caused)
            change_luck(-2);
        break;
    case ONAMES.POT_WATER:      /* really, all potions */
        obj.in_use = 1; /* in case it's fatal */
        if (obj.otyp === ONAMES.POT_OIL && obj.lamplit) {
            await explode_oil(obj, x, y);
        } else if (next2u(x, y)) {
            if (!breathless(game.youmonst.data) || haseyes(game.youmonst.data)) {
                if (obj.otyp !== ONAMES.POT_WATER && !Half_gas_damage()) {
                    if (!breathless(game.youmonst.data)) {
                        /* [what about "familiar odor" when known?] */
                        await You('smell a peculiar odor...');
                    } else {
                        let eyes = body_part(EYE);

                        if (eyecount(game.youmonst.data) !== 1)
                            eyes = makeplural(eyes);
                        await Your(`${eyes} ${vtense(eyes, 'water')}.`);
                    }
                }
                await potionbreathe(obj);
            }
        }
        break;
    case ONAMES.EXPENSIVE_CAMERA:
        await release_camera_demon(obj, x, y);
        break;
    case ONAMES.EGG:
        /* breaking your own eggs is bad luck */
        if (hero_caused && obj.spe && ismnum(obj.corpsenm))
            change_luck(-Math.min(obj.quan, 5));
        if (obj.corpsenm === PMNAMES.PM_PYROLISK)
            explosion = true;
        break;
    case ONAMES.BOULDER:
    case ONAMES.STATUE:
        /* caller will handle object disposition;
           we're just doing the shop theft handling */
        fracture = true;
        break;
    default:
        break;
    }

    if (hero_caused) {
        if (from_invent || obj.unpaid) {
            if (game.u.ushops || obj.unpaid)
                await check_shop_obj(obj, x, y, true);
        } else if (!obj.no_charge && costly_spot(x, y)) {
            /* it is assumed that the obj is a floor-object */
            const o_shop = in_rooms(x, y, SHOPBASE) || '';
            const shkp = shop_keeper((o_shop || '\0').charCodeAt(0));

            if (shkp) { /* (implies *o_shop != '\0') */
                const eshkp = ESHK(shkp);

                /* base shk actions on her peacefulness at start of
                   this turn, so that "simultaneous" multiple breakage
                   isn't drastically worse than single breakage */
                if (game.hero_seq !== eshkp.break_seq)
                    eshkp.seq_peaceful = shkp.mpeaceful;
                if ((await stolen_value(obj, x, y, !!eshkp.seq_peaceful, false)) > 0
                    && (o_shop.charAt(0) !== (game.u.ushops || '').charAt(0)
                        || !inside_shop(game.u.ux, game.u.uy))
                    && game.hero_seq !== eshkp.break_seq)
                    await make_angry_shk(shkp, x, y);
                /* make_angry_shk() is only called on the first instance
                   of breakage during any particular hero move */
                eshkp.break_seq = game.hero_seq;
            }
        }
    }
    if (!fracture)
        delobj(obj);
    if (explosion)
        await explode(x, y, -11, d(3, 6), 0, EXPL_FIERY);
    return 1;
}

// src/dothrow.c:2612 breakmsg(), the message for a breaking object.
export async function breakmsg(obj, in_view) {
    let to_pieces;

    if (is_crackable(obj)) /* breakobj() will call erode_obj() for message */
        return;

    to_pieces = '';
    switch (obj.oclass === OCLASSES.POTION_CLASS ? ONAMES.POT_WATER : obj.otyp) {
    default: /* glass or crystal wand */
        /* if (obj->oclass != WAND_CLASS) impossible("breaking odd object (%d)?"); */
        /* FALLTHROUGH */
    case ONAMES.LENSES:
    case ONAMES.MIRROR:
    case ONAMES.CRYSTAL_BALL:
    case ONAMES.EXPENSIVE_CAMERA:
        to_pieces = ' into a thousand pieces';
        /* FALLTHROUGH */
    case ONAMES.POT_WATER: /* really, all potions */
        if (!in_view)
            await You_hear('something shatter!');
        else
            await pline(`${Doname2(obj)} shatter${
                        (obj.quan === 1) ? 's' : ''}${to_pieces}!`);
        break;
    case ONAMES.EGG:
    case ONAMES.MELON:
        await pline('Splat!');
        break;
    case ONAMES.CREAM_PIE:
        if (in_view)
            await pline('What a mess!');
        break;
    case ONAMES.ACID_VENOM:
    case ONAMES.BLINDING_VENOM:
        await pline('Splash!');
        break;
    }
}

// src/dothrow.c:2656 throw_gold() — the whole stack of gold is thrown (one
// coin at a time only from the quiver, via throw_obj()).
async function throw_gold(obj) {
    const u = game.u;
    let range, odx, ody;
    let mon;

    if (!u.dx && !u.dy && !u.dz) {
        await You('cannot throw gold at yourself.');
        /* If we tried to throw part of a stack, force it to merge back
           together (same as in throw_obj).  Essential for gold. */
        if (obj.o_id === game.context.objsplit?.parent_oid
            || obj.o_id === game.context.objsplit?.child_oid)
            await unsplitobj(obj);
        return ECMD_CANCEL;
    }
    freeinv(obj);
    if (u.uswallow) {
        let swallower = mon_nam(u.ustuck);

        if (digests(u.ustuck.data))
            /* note: s_suffix() returns a modifiable buffer */
            swallower = s_suffix(swallower) + ' entrails';
        await pline_The(`gold disappears into ${swallower}.`);
        add_to_minv(u.ustuck, obj);
        return ECMD_TIME;
    }

    if (u.dz) {
        if (u.dz < 0 && !Is_airlevel(u.uz) && !Underwater()
            && !Is_waterlevel(u.uz)) {
            await pline_The(`gold hits the ${ceiling(u.ux, u.uy)}, then falls back on top of your ${
                body_part(HEAD)}.`);
            /* some self damage? */
            if (u.uarmh)
                await pline(`Fortunately, you are wearing ${an(helm_simple_name(u.uarmh))}!`);
        }
        game.bhitpos = { x: u.ux, y: u.uy };
    } else {
        /* consistent with range for normal objects */
        range = Math.trunc(acurrstr() / 2) - Math.trunc(obj.owt / 40);

        /* see if the gold has a place to move into */
        odx = u.ux + u.dx;
        ody = u.uy + u.dy;
        if (!isok(odx, ody)
            || !ZAP_POS(game.level.at(odx, ody).typ) || closed_door(odx, ody)) {
            game.bhitpos = { x: u.ux, y: u.uy };
        } else {
            const pobjRef = { obj };
            mon = await bhit(u.dx, u.dy, range, THROWN_WEAPON, null, null, pobjRef);
            obj = pobjRef.obj;
            if (!obj)
                return ECMD_TIME; /* object is gone */
            if (mon) {
                if (await ghitm(mon, obj)) /* was it caught? */
                    return ECMD_TIME;
            } else {
                if (await ship_object(obj, game.bhitpos.x, game.bhitpos.y, false))
                    return ECMD_TIME;
            }
        }
    }

    const { flooreffects } = await import('./do.js');
    if (await flooreffects(obj, game.bhitpos.x, game.bhitpos.y, 'fall'))
        return ECMD_TIME;
    if (u.dz > 0)
        await pline_The(`gold hits the ${surface(game.bhitpos.x, game.bhitpos.y)}.`);
    place_object(obj, game.bhitpos.x, game.bhitpos.y);
    if (u.ushops)
        await sellobj(obj, game.bhitpos.x, game.bhitpos.y);
    stackobj(obj);
    newsym(game.bhitpos.x, game.bhitpos.y);
    return ECMD_TIME;
}
