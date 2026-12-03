import {C} from '../c-runtime/context.js';
import { combatFieldsFor, monsterHP, setMonsterHP, monsterX, monsterY } from './actor-fields.js';
/* NetHack 5.0	uhitm.c	$NHDT-Date: 1752823766 2025/07/17 23:29:26 $  $NHDT-Branch: NetHack-3.7 $:$NHDT-Revision: 1.477 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) Robert Patrick Rankin, 2012. */
/* NetHack may be freely redistributed.  See license for details. */

const brief_feeling =
    "have a %s feeling for a moment, then it passes.";

/* hitum_cleave() has contradictory information. There's a comment
 * beside the 1st arg 'target' stating non-null, but later on there
 * is a test for 'target' being null */

export function mhitm_mgc_atk_negated(magr, mdef, verbosely)
/* give mesg if magical cancellation prevents damage */
{
    const combat = combatFieldsFor(C);
     let armpro;
     let negated;

    /* mcan doesn't apply to youmonst; hero can't be cancelled */
    if (magr != C.gy.youmonst && combat.mcan(magr))
        return 1; /* no message if attacker has been cancelled */

    armpro = C.magic_negation(mdef);
    negated = !((C.rngSource(87, 0), C.rn2(10)) >= 3 * armpro);
    if (negated) {
        /* attack has been thwarted by negation, aka magical cancellation */
        if (verbosely) {
            if (mdef == C.gy.youmonst)
                C.You("avoid harm.");
            else if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s avoids harm.", C.Monnam(mdef));
        }
        return 1;
    }
    return 0;
}

/* multi_reason is usually a literal string; here we generate one that
   has the causing monster's type included */

export function dynamic_multi_reason(mon, verb, by_gaze)
{
    const combat = combatFieldsFor(C);
    /* combination of noname_monnam() and m_monnam(), more or less;
       accurate regardless of visibility or hallucination (only seen
       if game ends) and without personal name (M2_PNAME excepted) */
     let who = C.x_monnam(mon, C.ARTICLE_A, 0,
                         (C.SUPPRESS_IT | C.SUPPRESS_INVISIBLE
                          | C.SUPPRESS_HALLUCINATION | C.SUPPRESS_SADDLE
                          | C.SUPPRESS_NAME),
                         0);
                         let p = C.gm.multireasonbuf;

    /* prefix info for done_in_by() */
    C.Sprintf(p, "%u:", combat.m_id(mon));
    p = C.eos(p);
    C.Sprintf(p, "%s by %s%s", verb,
            !by_gaze ? who : C.s_suffix(who),
            !by_gaze ? "" : " gaze");
    C.gm.multi_reason = p;
}

export function erode_armor(mdef, hurt)
{
     let target;

    /* What the following code does: it keeps looping until it
     * finds a target for the rust monster.
     * Head, feet, etc... not covered by metal, or covered by
     * rusty metal, are not targets.  However, your body always
     * is, no matter what covers it.
     */
    while (1) {
        switch ((C.rngSource(137, 2), C.rn2(5))) {
        case 0:
            target = C.which_armor(mdef, C.W_ARMH);
            if (!target
                || C.erode_obj(target, C.xname(target), hurt, C.EF_GREASE)
                       == C.ER_NOTHING)
                continue;
            break;
        case 1:
            target = C.which_armor(mdef, C.W_ARMC);
            if (target) {
                C.erode_obj(target, C.xname(target), hurt,
                                 C.EF_GREASE | C.EF_VERBOSE);
                break;
            }
            if ((target = C.which_armor(mdef, C.W_ARM)) != 0) {
                C.erode_obj(target, C.xname(target), hurt,
                                 C.EF_GREASE | C.EF_VERBOSE);
            } else if ((target = C.which_armor(mdef, C.W_ARMU))
                       != 0) {
                C.erode_obj(target, C.xname(target), hurt,
                                 C.EF_GREASE | C.EF_VERBOSE);
            }
            break;
        case 2:
            target = C.which_armor(mdef, C.W_ARMS);
            if (!target
                || C.erode_obj(target, C.xname(target), hurt, C.EF_GREASE)
                       == C.ER_NOTHING)
                continue;
            break;
        case 3:
            target = C.which_armor(mdef, C.W_ARMG);
            if (!target
                || C.erode_obj(target, C.xname(target), hurt, C.EF_GREASE)
                       == C.ER_NOTHING)
                continue;
            break;
        case 4:
            target = C.which_armor(mdef, C.W_ARMF);
            if (!target
                || C.erode_obj(target, C.xname(target), hurt, C.EF_GREASE)
                       == C.ER_NOTHING)
                continue;
            break;
        }
        break; /* Out of while loop */
    }
}

/* FALSE means it's OK to attack */
/* target */
export function attack_checks(mtmp, wep)
/* uwep for do_attack(), null for kick_monster() */
{
    const combat = combatFieldsFor(C);
     let glyph;

    /* if you're close enough to attack, alert any waiting monster */
    combat.setMstrategy(mtmp, combat.mstrategy(mtmp) & (~C.STRAT_WAITMASK));

    if (C.engulfing_u(mtmp))
        return 0;

    if (C.svc.context.forcefight) {
        /* Do this in the caller, after we have checked that the monster
         * didn't die from the blow.  Reason: putting the 'I' there
         * causes the hero to forget the square's contents since
         * both 'I' and remembered contents are stored in .glyph.
         * If the monster dies immediately from the blow, the 'I' will
         * not stay there, so the player will have suddenly forgotten
         * the square's contents for no apparent reason.
        if (!canspotmon(mtmp)
            && !glyph_is_invisible(levl[gb.bhitpos.x][gb.bhitpos.y].glyph))
            map_invisible(gb.bhitpos.x, gb.bhitpos.y);
         */
        return 0;
    }

    /* cache the shown glyph;
       cases which might change it (by placing or removing
       'remembered, unseen monster' glyph or revealing a mimic)
       always return without further reference to this */
    glyph = C.glyph_at(C.gb.bhitpos.x, C.gb.bhitpos.y);

    /* Put up an invisible monster marker, but with exceptions for
     * monsters that hide and monsters you've been warned about.
     * The former already prints a warning message and
     * prevents you from hitting the monster just via the hidden monster
     * code below; if we also did that here, similar behavior would be
     * happening two turns in a row.  The latter shows a glyph on
     * the screen, so you know something is there.
     */
    if (!C.canspotmon(mtmp)
        && !C.glyph_is_warning(glyph) && !C.glyph_is_invisible(glyph)
        && !(!C.Blind && combat.mundetected(mtmp) && C.hides_under(mtmp.data))) {
        C.pline("Wait!  There's %s there you can't see!", C.something);
        C.map_invisible(C.gb.bhitpos.x, C.gb.bhitpos.y);
        /* if it was an invisible mimic, treat it as if we stumbled
         * onto a visible mimic
         */
        if (C.M_AP_TYPE(mtmp) && !C.Protection_from_shape_changers) {
            if (!C.u.ustuck && !combat.mflee(mtmp) && C.dmgtype(mtmp.data, C.AD_STCK)
                /* applied pole-arm attack is too far to get stuck */
                && C.m_next2u(mtmp))
                C.set_ustuck(mtmp);
        }
        /* #H7329 - if hero is on engraved "Elbereth", this will end up
         * assessing an alignment penalty and removing the engraving
         * even though no attack actually occurs.  Since it also angers
         * peacefuls, we're operating as if an attack attempt did occur
         * and the Elbereth behavior is consistent.
         */
        C.wakeup(mtmp, 1); /* always necessary; also un-mimics mimics */
        return 1;
    }

    if (C.M_AP_TYPE(mtmp) && !C.Protection_from_shape_changers && !C.sensemon(mtmp)
        && !C.glyph_is_warning(glyph)) {
        /* If a hidden mimic was in a square where a player remembers
         * some (probably different) unseen monster, the player is in
         * luck--he attacks it even though it's hidden.
         */
        if (C.glyph_is_invisible(glyph)) {
            C.seemimic(mtmp);
            return 0;
        }
        C.callLocal(stumble_onto_mimic, mtmp);
        return 1;
    }

    if (combat.mundetected(mtmp) && !C.canseemon(mtmp)
        && !C.glyph_is_warning(glyph)
        && (C.hides_under(mtmp.data) || mtmp.data.mlet == C.S_EEL)) {
        combat.setMundetected(mtmp, combat.setMsleeping(mtmp, 0));
        C.newsym(monsterX(C, mtmp), monsterY(C, mtmp));
        if (C.glyph_is_invisible(glyph)) {
            C.seemimic(mtmp);
            return 0;
        }
        if (!C.tp_sensemon(mtmp) && !C.Detect_monsters) {
             let obj;
             let lmonbuf = C.stackAlloc(256);
             let notseen;

            C.Strcpy(lmonbuf, C.l_monnam(mtmp));
            /* might be unseen if invisible and hero can't see invisible */
            notseen = !C.strcmp(lmonbuf, "it"); /* note: not strcmpi() */
            if (!C.Blind && C.Hallucination)
                C.pline("A %s %s %s!", combat.mtame(mtmp) ? "tame" : "wild",
                      notseen ? "creature" : lmonbuf,
                      notseen ? "is present" : "appears");
            else if (C.Blind || (C.is_pool(monsterX(C, mtmp), monsterY(C, mtmp)) && !C.Underwater))
                C.pline("Wait!  There's a hidden monster there!");
            else if ((obj = C.svl.level.objects[monsterX(C, mtmp)][monsterY(C, mtmp)]) != 0)
                C.pline("Wait!  There's %s hiding under %s!",
                      notseen ? C.something : C.an(lmonbuf),
                      C.doname(obj));
            return 1;
        }
    }

    /*
     * make sure to wake up a monster from the above cases if the
     * hero can sense that the monster is there.
     */
    if ((combat.mundetected(mtmp) || C.M_AP_TYPE(mtmp)) && C.sensemon(mtmp)) {
        combat.setMundetected(mtmp, 0);
        C.wakeup(mtmp, 1);
    }

    if (C.flags.confirm && combat.mpeaceful(mtmp)
        && !C.Confusion && !C.Hallucination && !C.Stunned) {
        /* Intelligent chaotic weapons (Stormbringer) want blood */
        if (C.is_art(wep, C.ART_STORMBRINGER)) {
            C.go.override_confirmation = 1;
            return 0;
        }
        if (C.canspotmon(mtmp)) {
             let qbuf = C.stackAlloc(128);

            C.Sprintf(qbuf, "Really attack %s?", C.mon_nam(mtmp));
            if (!C.paranoid_query(C.ParanoidHit, qbuf)) {
                C.svc.context.move = 0;
                return 1;
            }
        }
    }

    return 0;
}

/* it is unchivalrous for a knight to attack the defenseless or from behind */

export function check_caitiff(mtmp)
{
    const combat = combatFieldsFor(C);
    if (C.u.ualign.record <= -10)
        return;

    if (C.Role_if(C.PM_KNIGHT) && C.u.ualign.type == C.A_LAWFUL
        && !C.is_undead(mtmp.data)
        && (C.helpless(mtmp)
            || (combat.mflee(mtmp) && !combat.mavenge(mtmp)))) {
        C.You("caitiff!");
        C.adjalign(-1);
    } else if (C.Role_if(C.PM_SAMURAI) && combat.mpeaceful(mtmp)) {
        /* attacking peaceful creatures is bad for the samurai's giri */
        C.You("dishonorably attack the innocent!");
        C.adjalign(-1);
    }
}

/* maybe unparalyze monster */

export function mon_maybe_unparalyze(mtmp)
{
    const combat = combatFieldsFor(C);
    if (!combat.mcanmove(mtmp)) {
        if (!(C.rngSource(354, 5), C.rn2(10))) {
            combat.setMcanmove(mtmp, 1);
            combat.setMfrozen(mtmp, 0);
        }
    }
}

/* how easy it is for hero to hit a monster,
   using attack type aatyp and/or weapon.
   larger value == easier to hit */
/* usually AT_WEAP or AT_KICK *//* uwep or uswapwep or NULL */
export function find_roll_to_hit(mtmp, aatyp, weapon, attk_count, role_roll_penalty)
{
    const combat = combatFieldsFor(C);
     let tmp;
     let tmp2;

    role_roll_penalty.value = 0; /* default is `none' */

    tmp = 1 + C.abon() + C.find_mac(mtmp) + C.u.uhitinc
          + (C.sgn(C.Luck) * (C.div((C.abs(C.Luck) + 2) , 3)))
          + C.maybe_polyd(C.gy.youmonst.data.mlevel, C.u.ulevel);

    /* some actions should occur only once during multiple attacks */
    if (!(attk_count.value)++) {
        /* knight's chivalry or samurai's giri */
        C.callLocal(check_caitiff, mtmp);
    }

    /* adjust vs. monster state */
    if (combat.mstun(mtmp))
        tmp += 2;
    if (combat.mflee(mtmp))
        tmp += 2;
    if (combat.msleeping(mtmp))
        tmp += 2;
    if (!combat.mcanmove(mtmp))
        tmp += 4;

    /* role/race adjustments */
    if (C.Role_if(C.PM_MONK) && !C.Upolyd) {
        if (C.uarm)
            tmp -= (role_roll_penalty.value = C.gu.urole.spelarmr);
        else if (!C.uwep && !C.uarms)
            tmp += (C.div(C.u.ulevel , 3)) + 2;
    }
    if (C.is_orc(mtmp.data)
        && C.maybe_polyd(C.is_elf(C.gy.youmonst.data), C.Race_if(C.PM_ELF)))
        tmp++;

    /* encumbrance: with a lot of luggage, your agility diminishes */
    if ((tmp2 = C.near_capacity()) != 0)
        tmp -= (tmp2 * 2) - 1;
    if (C.u.utrap)
        tmp -= 3;

    /*
     * hitval applies if making a weapon attack while wielding a weapon;
     * weapon_hit_bonus applies if doing a weapon attack even bare-handed
     * or if kicking as martial artist
     */
    if (aatyp == C.AT_WEAP || aatyp == C.AT_CLAW) {
        if (weapon)
            tmp += C.hitval(weapon, mtmp);
        tmp += C.weapon_hit_bonus(weapon);
    } else if (aatyp == C.AT_KICK && C.martial_bonus()) {
        tmp += C.weapon_hit_bonus(0);
    }

    return tmp;
}

/* temporarily override 'safepet' (by faking use of 'F' prefix) when possibly
   unintentionally attacking peaceful monsters and optionally pets */

export function force_attack(mtmp, pets_too)
{
    const combat = combatFieldsFor(C);
     let attacked;
     let save_Forcefight;

    save_Forcefight = C.svc.context.forcefight;
    /* always set forcefight On for hostiles and peacefuls, maybe for pets */
    if (pets_too || !combat.mtame(mtmp))
        C.svc.context.forcefight = 1;
    attacked = C.callLocal(do_attack, mtmp);
    C.svc.context.forcefight = save_Forcefight;
    return attacked;
}

/* try to attack; return False if monster evaded;
   u.dx and u.dy must be set */

export function do_attack(mtmp)
{
    const combat = combatFieldsFor(C);
     let mdat = mtmp.data;

    /* This section of code provides protection against accidentally
     * hitting peaceful (like '@') and tame (like 'd') monsters.
     * Protection is provided as long as player is not: blind, confused,
     * hallucinating or stunned.
     * changes by wwp 5/16/85
     * More changes 12/90, -dkh-. if its tame and safepet, (and protected
     * 07/92) then we assume that you're not trying to attack. Instead,
     * you'll usually just swap places if this is a movement command
     */
    /* Intelligent chaotic weapons (Stormbringer) want blood */
    if (C.is_safemon(mtmp) && !C.svc.context.forcefight) {
        if (!C.u_wield_art(C.ART_STORMBRINGER)) {
            /* There are some additional considerations: this won't work
             * if in a shop or Punished or you miss a random roll or
             * if you can walk thru walls and your pet cannot (KAA) or
             * if your pet is a long worm with a tail.
             * There's also a chance of displacing a "frozen" monster:
             * sleeping monsters might magically walk in their sleep.
             * This block of code used to only be called for pets; now
             * that it also applies to peacefuls, non-pets mustn't be
             * forced to flee.
             */
             let foo = (Number(Boolean(C.Punished || !(C.rngSource(474, 8), C.rn2(7))
                           || (C.is_longworm(mtmp.data) && combat.wormno(mtmp))
                           || (C.IS_OBSTRUCTED(C.levl[C.u.ux][C.u.uy].typ)
                               && !C.passes_walls(mtmp.data)))));
                               let inshop = 0;
             let p;

            /* only check for in-shop if don't already have reason to stop */
            if (!foo) {
                for (p = C.in_rooms(monsterX(C, mtmp), monsterY(C, mtmp), C.SHOPBASE); C.byte(p).value; p++)
                    if (C.tended_shop(C.svr.rooms[C.byte(p).value - C.ROOMOFFSET])) {
                        inshop = 1;
                        break;
                    }
            }
            if (inshop || foo) {
                 let buf = C.stackAlloc(256);

                if (!C.svc.context.travel && !C.svc.context.run)
                    if (C.canspotmon(mtmp) && combat.isshk(mtmp))
                        return C.ECMD_TIME | C.dopay();

                if (combat.mtame(mtmp)) /* see 'additional considerations' above */
                    C.monflee(mtmp, (C.rngSource(497, 8), C.rnd(6)), 0, 0);
                C.Strcpy(buf, C.y_monnam(mtmp));
                C.byte(buf + (0)).value = C.highc(C.byte(buf + (0)).value);
                C.You("stop.  %s is in the way!", buf);
                C.end_running(1);
                return 1;
            } else if (combat.mfrozen(mtmp) || C.helpless(mtmp)
                       || (mtmp.data.mmove == 0 && (C.rngSource(504, 8), C.rn2(6)))) {
                C.pline("%s doesn't seem to move!", C.Monnam(mtmp));
                C.end_running(1);
                return 1;
            } else
                return 0;
        }
    }

    /* possibly set in attack_checks;
       examined in known_hitum, called via hitum or hmonas below */
    if (C.nativeState?.extensionAttackMonster?.(mtmp,'melee') === false) return 1;
    C.go.override_confirmation = 0;
    /* attack_checks() used to use <u.ux+u.dx,u.uy+u.dy> directly, now
       it uses gb.bhitpos instead; it might map an invisible monster there */
    C.gb.bhitpos.x = C.u.ux + C.u.dx;
    C.gb.bhitpos.y = C.u.uy + C.u.dy;
    C.gn.notonhead = (Number(Boolean(C.gb.bhitpos.x != monsterX(C, mtmp) || C.gb.bhitpos.y != monsterY(C, mtmp))));
    if (C.callLocal(attack_checks, mtmp, C.uwep))
        return 1;

    atk_done: {
    if (C.Upolyd && C.noattacks(C.gy.youmonst.data)) {
        /* certain "pacifist" monsters don't attack */
        C.You("have no way to attack monsters physically.");
        combat.setMstrategy(mtmp, combat.mstrategy(mtmp) & (~C.STRAT_WAITMASK));
        break atk_done;
    }

    if (C.check_capacity("You cannot fight while so heavily loaded.")
        /* consume extra nutrition during combat; maybe pass out */
        || C.overexertion())
        break atk_done;

    if (C.u.twoweap && !C.can_twoweapon())
        C.untwoweapon();

    if (C.gu.unweapon) {
        C.gu.unweapon = 0;
        if (C.flags.verbose) {
            if (C.uwep)
                C.You("begin bashing monsters with %s.", C.yname(C.uwep));
            else if (!C.cantwield(C.gy.youmonst.data))
                C.You("begin %s monsters with your %s %s.",
                    C.ing_suffix(C.Role_if(C.PM_MONK) ? "strike" : "bash"),
                    C.uarmg ? "gloved" : "bare", /* Del Lamb */
                    C.makeplural(C.body_part(C.HAND)));
        }
    }
    C.exercise(C.A_STR, 1); /* you're exercising muscles */
    /* andrew@orca: prevent unlimited pick-axe attacks */
    C.u_wipe_engr(3);

    /* Is the "it died" check actually correct? */
    if (mdat.mlet == C.S_LEPRECHAUN && !combat.mfrozen(mtmp) && !C.helpless(mtmp)
        && !combat.mconf(mtmp) && combat.mcansee(mtmp) && !(C.rngSource(557, 8), C.rn2(7))
        && (C.m_move(mtmp, 0) == C.MMOVE_DIED /* it died */
            || monsterX(C, mtmp) != C.u.ux + C.u.dx
            || monsterY(C, mtmp) != C.u.uy + C.u.dy)) { /* it moved */
        C.You("miss wildly and stumble forwards.");
        return 0;
    }

    if (C.Upolyd)
        C.callLocal(hmonas, mtmp);
    else
        C.callLocal(hitum, mtmp, C.gy.youmonst.data.mattk);
    combat.setMstrategy(mtmp, combat.mstrategy(mtmp) & (~C.STRAT_WAITMASK));
    }

    /* see comment in attack_checks() */
    /* we only need to check for this if we did an attack_checks()
     * and it returned 0 (it's okay to attack), and the monster didn't
     * evade.
     */
    if (C.svc.context.forcefight && !C.DEADMONSTER(mtmp) && !C.canspotmon(mtmp)
        && !C.glyph_is_invisible(C.levl[C.u.ux + C.u.dx][C.u.uy + C.u.dy].glyph)
        && !C.engulfing_u(mtmp))
        C.map_invisible(C.u.ux + C.u.dx, C.u.uy + C.u.dy);

    return 1;
}

/* really hit target monster; returns TRUE if it still lives */
/* target *//* uwep or uswapwep *//* *mhit is 1 or 0; hit (1) gets changed to miss (0)
                         * for decapitation attack against headless target *//* rollneeded and armorpenalty are used for monks  +*//*+ wearing suits so miss message can vary for missed
                         *  because of penalty vs would have missed anyway  */
export function known_hitum(mon, weapon, mhit, rollneeded, armorpenalty, uattk, dieroll)
{
    const combat = combatFieldsFor(C);
     let malive = 1;/* hmon() might destroy weapon; remember aspect for cutworm */ let slice_or_chop = (Number(Boolean(weapon
         && (C.is_blade(weapon)
         || C.is_axe(weapon)))));

    if (C.go.override_confirmation) {
        /* this may need to be generalized if weapons other than
           Stormbringer acquire similar anti-social behavior... */
        if (C.flags.verbose)
            C.Your("bloodthirsty blade attacks!");
    }

    if (!mhit.value) {
        C.callLocal(missum, mon, uattk, (rollneeded + armorpenalty > dieroll));
    } else {
         let oldhp = monsterHP(C, mon);
         let oldweaphit = C.u.uconduct.weaphit;

        /* KMH, conduct */
        if (weapon && (weapon.oclass == C.WEAPON_CLASS || C.is_weptool(weapon)))
            C.u.uconduct.weaphit++;

        /* we hit the monster; be careful: it might die or
           be knocked into a different location */
        C.gn.notonhead = (Number(Boolean(monsterX(C, mon) != C.gb.bhitpos.x || monsterY(C, mon) != C.gb.bhitpos.y)));
        malive = C.callLocal(hmon, mon, weapon, C.HMON_MELEE, dieroll);
        if (malive) {
            /* monster still alive */
            if (!(C.rngSource(625, 9), C.rn2(25)) && monsterHP(C, mon) < C.div(combat.mhpmax(mon) , 2)
                && !C.engulfing_u(mon)) {
                /* maybe should regurgitate if swallowed? */
                C.monflee(mon, !(C.rngSource(628, 9), C.rn2(3)) ? (C.rngSource(628, 9), C.rnd(100)) : 0, 0, 1);

                if (C.u.ustuck == mon && !C.u.uswallow
                    && !C.sticks(C.gy.youmonst.data))
                    C.set_ustuck(0);
            }
            /* Vorpal Blade hit converted to miss */
            /* could be headless monster or worm tail */
            if (monsterHP(C, mon) == oldhp) {
                mhit.value = 0;
                /* a miss does not break conduct */
                C.u.uconduct.weaphit = oldweaphit;
            }
            if (combat.wormno(mon) && mhit.value)
                C.cutworm(mon, C.gb.bhitpos.x, C.gb.bhitpos.y, slice_or_chop);
        }
    }
    return malive;
}

/* hit the monster next to you and the monsters to the left and right of it;
   return False if the primary target is killed, True otherwise */
/* non-Null; forcefight at nothing doesn't cleave +*/
export function hitum_cleave(target, uattk)
/*+ but we don't enforce that here; Null works ok */
{
    /* swings will be delivered in alternate directions; with consecutive
       attacks it will simulate normal swing and backswing; when swings
       are non-consecutive, hero will sometimes start a series of attacks
       with a backswing--that doesn't impact actual play, just spoils the
       simulation attempt a bit */

     let i;
    const save_bhitpos = C.localRecord("struct nhcoord");
     let save_notonhead;
     let count;
     let umort;
     let x = C.u.ux;
     let y = C.u.uy;

    /* find the direction toward primary target */
    i = C.xytodir(C.u.dx, C.u.dy);
    if (i == C.DIR_ERR) {
        C.impossible("hitum_cleave: unknown target direction [%d,%d,%d]?",
                   C.u.dx, C.u.dy, C.u.dz);
        return 1; /* target hasn't been killed */
    }
    /* adjust direction by two so that loop's increment (for clockwise)
       or decrement (for counter-clockwise) will point at the spot next
       to primary target */
    i = C.cleave_clockwise ? C.DIR_LEFT2(i) : C.DIR_RIGHT2(i);
    umort = C.u.umortality; /* used to detect life-saving */
    C.copyRecord(save_bhitpos, C.gb.bhitpos);
    save_notonhead = C.gn.notonhead;

    /*
     * Three attacks:  adjacent to primary, primary, adjacent on other
     * side.  Primary target must be present or we wouldn't have gotten
     * here (forcefight at thin air won't 'cleave').  However, the
     * first attack might kill it (gas spore explosion, weak long worm
     * occupying both spots) so we don't assume that it's still present
     * on the second attack.
     */
    for (count = 3; count > 0; --count) {
         let mtmp;
         let tx;
         let ty;
         let tmp;
         let dieroll;
         const mhit = C.localScalar("int", 0);
         const attknum = C.localScalar("int", 0);
         const armorpenalty = C.localScalar("int", 0);

        /* ++i, wrap 8 to i=0 /or/ --i, wrap -1 to i=7 */
        i = C.cleave_clockwise ? C.DIR_RIGHT(i) : C.DIR_LEFT(i);

        tx = x + C.xdir[i], ty = y + C.ydir[i]; /* current target location */
        if (!C.isok(tx, ty))
            continue;
        mtmp = C.m_at(tx, ty);
        if (!mtmp) {
            if (C.glyph_is_invisible(C.levl[tx][ty].glyph))
                C.unmap_invisible(tx, ty);
            continue;
        }

        tmp = C.callLocal(find_roll_to_hit, mtmp, uattk.aatyp, C.uwep,
                               attknum, armorpenalty);
        C.callLocal(mon_maybe_unparalyze, mtmp);
        dieroll = (C.rngSource(709, 10), C.rnd(20));
        mhit.value = (tmp > dieroll);
        C.gb.bhitpos.x = tx, C.gb.bhitpos.y = ty; /* normally set by do_attack() */
        C.gn.notonhead = (Number(Boolean(monsterX(C, mtmp) != tx || monsterY(C, mtmp) != ty)));
        C.callLocal(known_hitum, mtmp, C.uwep, mhit, tmp, armorpenalty.value,
                           uattk, dieroll);
        C.callLocal(passive, mtmp, C.uwep, mhit.value, !C.DEADMONSTER(mtmp), C.AT_WEAP, !C.uwep);

        /* stop attacking if weapon is gone or hero got paralyzed or
           killed (and then life-saved) by passive counter-attack */
        if (!C.uwep || C.gm.multi < 0 || C.u.umortality > umort)
            break;
    }
    /* set up for next time */
    C.cleave_clockwise = !C.cleave_clockwise; /* alternate */
    C.copyRecord(C.gb.bhitpos, save_bhitpos); /* in case somebody relies on bhitpos
                                * designating the primary target */
    C.gn.notonhead = save_notonhead;

    /* return False if primary target died, True otherwise; note: if 'target'
       was nonNull upon entry then it's still nonNull even if *target died */
    return (target && C.DEADMONSTER(target)) ? 0 : 1;
}

/* returns True if hero is fighting without a weapon and without a shield and
   has sufficient skill in bare-handed/martial arts to attack twice */

export function double_punch()
{
    /* note: P_BARE_HANDED_COMBAT and P_MARTIAL_ARTS are equivalent */
     let skl_lvl = C.P_SKILL(C.P_BARE_HANDED_COMBAT);

    /*
     * Chance to attempt a second bare-handed or martial arts hit:
     *  restricted  (0),        [not applicable; no one is restricted]
     *  unskilled   (1) :  0%
     *  basic       (2) :  0%
     *  skilled     (3) : 20%
     *  expert      (4) : 40%
     *  master      (5) : 60%
     *  grandmaster (6) : 80%
     */
    if (!C.uwep && !C.uarms && skl_lvl > C.P_BASIC)
        return (skl_lvl - C.P_BASIC) > (C.rngSource(752, 11), C.rn2(5));
    return 0;
}

/* hit target monster; returns TRUE if it still lives */

export function hitum(mon, uattk)
{
     let malive;
     let wep_was_destroyed = 0;
     let wepbefore = C.uwep;
     let secondwep = C.u.twoweap ? C.uswapwep : 0;
     let tmp;
     let dieroll;
     const mhit = C.localScalar("int", 0);
     const armorpenalty = C.localScalar("int", 0);
     const attknum = C.localScalar("int", 0);
     let x = C.u.ux + C.u.dx;
     let y = C.u.uy + C.u.dy;
     let oldumort = C.u.umortality;

    /* Cleaver attacks three spots, 'mon' and one on either side of 'mon';
       it can't be part of dual-wielding but we guard against that anyway;
       cleave return value reflects status of primary target ('mon') */
    if (C.u_wield_art(C.ART_CLEAVER) && !C.u.twoweap
        && !C.u.uswallow && !C.u.ustuck && !C.NODIAG(C.u.umonnum))
        return C.callLocal(hitum_cleave, mon, uattk);

    /* 0: single hit, 1: first of two hits; affects strength bonus and
       silver rings; known_hitum() -> hmon() -> hmon_hitmon() will copy
       gt.twohits into struct _hitmon_data hmd.twohits */
    C.gt.twohits = (C.uwep ? C.u.twoweap : C.callLocal(double_punch)) ? 1 : 0;

    tmp = C.callLocal(find_roll_to_hit, mon, uattk.aatyp, C.uwep, attknum, armorpenalty);
    C.callLocal(mon_maybe_unparalyze, mon);
    dieroll = (C.rngSource(780, 12), C.rnd(20));
    mhit.value = (Number(Boolean(tmp > dieroll || C.u.uswallow)));
    if (tmp > dieroll)
        C.exercise(C.A_DEX, 1);

    /* gb.bhitpos is set up by caller */
    malive = C.callLocal(known_hitum, mon, C.uwep, mhit, tmp, armorpenalty.value, uattk, dieroll);
    if (wepbefore && !C.uwep)
        wep_was_destroyed = 1;
    C.callLocal(passive, mon, C.uwep, mhit.value, malive, C.AT_WEAP, wep_was_destroyed);

    /* second attack for two-weapon combat or skilled unarmed combat;
       won't occur if Stormbringer overrode confirmation (assumes
       Stormbringer is primary weapon), or if hero became paralyzed by
       passive counter-attack, or if hero was killed by passive
       counter-attack and got life-saved, or if monster was killed or
       knocked to different location */
    if (C.gt.twohits && !(C.go.override_confirmation
                        || C.gm.multi < 0 || C.u.umortality > oldumort
                        || !malive || C.m_at(x, y) != mon)) {
        C.gt.twohits = 2; /* second of 2 hits */
        tmp = C.callLocal(find_roll_to_hit, mon, uattk.aatyp, C.uswapwep, attknum,
                               armorpenalty);
        C.callLocal(mon_maybe_unparalyze, mon);
        dieroll = (C.rngSource(804, 12), C.rnd(20));
        mhit.value = (Number(Boolean(tmp > dieroll || C.u.uswallow)));
        malive = C.callLocal(known_hitum, mon, secondwep, mhit, tmp, armorpenalty.value, uattk,
                             dieroll);
        /* second passive counter-attack only occurs if second attack hits */
        if (mhit.value)
            C.callLocal(passive, mon, secondwep, mhit.value, malive, C.AT_WEAP,
                           Number(Boolean(secondwep && !C.uswapwep)));
    }
    C.gt.twohits = 0;
    return malive;
}

/* general "damage monster" routine; return True if mon still alive */
/* HMON_xxx (0 => hand-to-hand, other => ranged) */
export function hmon(mon, obj, thrown, dieroll)
{
    if ((thrown === C.HMON_THROWN || thrown === C.HMON_KICKED)
        && C.nativeState?.extensionAttackMonster?.(mon,'projectile') === false) return 1;
    const combat = combatFieldsFor(C);
     let result;
     let anger_guards;

    anger_guards = (Number(Boolean(combat.mpeaceful(mon)
                    && (combat.ispriest(mon) || combat.isshk(mon) || C.is_watch(mon.data)))));
    result = C.callLocal(hmon_hitmon, mon, obj, thrown, dieroll);
    if (combat.ispriest(mon) && !(C.rngSource(829, 13), C.rn2(2)))
        C.ghod_hitsu(mon);
    if (anger_guards)
        C.angry_guards(!!C.Deaf);
    return result;
}

/* hero hits monster bare handed */

export function hmon_hitmon_barehands(hmd, mon)
{
     let spcdmgflg;
     const silverhit = C.localScalar("long", 0n); /* worn masks */

    if (hmd.mdat == C.mons[C.PM_SHADE]) {
        hmd.dmg = 0;
    } else {
        /* note: 1..2 or 1..4 can be substantially increased by
           strength bonus or skill bonus, usually both... */
        hmd.dmg = (C.rngSource(847, 14), C.rnd(!C.martial_bonus() ? 2 : 4));
        hmd.use_weapon_skill = 1;
        hmd.train_weapon_skill = (hmd.dmg > 1);
    }

    /* Blessed gloves give bonuses when fighting 'bare-handed'.  So do
       silver rings.  Note:  rings are worn under gloves, so you don't
       get both bonuses, and two silver rings don't give double bonus.
       When making only one hit, both rings are checked (backwards
       compatibility => playability), but when making two hits, only the
       ring on the hand making the attack is checked. */
    spcdmgflg = C.uarmg ? C.W_ARMG
              : (((hmd.twohits == 0 || hmd.twohits == 1) ? C.W_RINGR : 0n)
                 | ((hmd.twohits == 0 || hmd.twohits == 2) ? C.W_RINGL : 0n));
    hmd.dmg += C.special_dmgval(C.gy.youmonst, mon, spcdmgflg, silverhit);

    /* copy silverhit info back into struct _hitmon_data *hmd */
    switch (hmd.twohits) {
    case 0: /* only one hit being attempted; a silver ring on either hand
             * applies but having silver rings on both is same as just one */
        hmd.barehand_silver_rings = (silverhit.value & (C.W_RINGR | C.W_RINGL)) ? 1 : 0;
        break;
    case 1: /* first of two or more hit attempts; right ring applies */
        hmd.barehand_silver_rings = (silverhit.value & C.W_RINGR) ? 1 : 0;
        break;
    case 2: /* second of two or more hit attempts; left ring applies */
        hmd.barehand_silver_rings = (silverhit.value & C.W_RINGL) ? 1 : 0;
        break;
    default: /* third or later of more than two hit attempts (poly'd hero);
              * rings were applied on first and second hits */
        hmd.barehand_silver_rings = 0;
        break;
    }
    if (hmd.barehand_silver_rings > 0)
        hmd.silvermsg = 1;
}

const consumedWeapons = new WeakSet();

export function hmon_hitmon_weapon_ranged(hmd, mon, obj)
/* obj is not NULL */
{
    /* then do only 1-2 points of damage and don't use or
       train weapon's skill */
    if (hmd.mdat == C.mons[C.PM_SHADE] && !C.shade_glare(obj))
        hmd.dmg = 0;
    else
        hmd.dmg = (C.rngSource(895, 15), C.rnd(2));
    if (hmd.material == C.SILVER && C.mon_hates_silver(mon)) {
        hmd.silvermsg = hmd.silverobj = 1;
        /* if it will already inflict dmg, make it worse */
        hmd.dmg += (C.rngSource(899, 15), C.rnd((hmd.dmg) ? 20 : 10));
    }
    if (!hmd.thrown && obj == C.uwep && obj.otyp == C.BOOMERANG
        && (C.rngSource(902, 15), C.rnl(4)) == 4 - 1) {
         let more_than_1 = (obj.quan > 1n);

        C.pline("As you hit %s, %s%s breaks into splinters.",
              C.mon_nam(mon), more_than_1 ? "one of " : "",
              C.yname(obj));
        if (!more_than_1)
            C.uwepgone(); /* set gu.unweapon */
        C.useup(obj);
        if (!more_than_1) {
            obj = 0;
            consumedWeapons.add(hmd);
        }
        hmd.hittxt = 1;
        if (hmd.mdat != C.mons[C.PM_SHADE])
            hmd.dmg++;
    }
}

/* can monster be stabbed in the back? */

export function backstabbable(mon)
{
    const combat = combatFieldsFor(C);
    return Number(Boolean(!C.amorphous(mon.data)
        && !C.is_whirly(mon.data)
        && !C.noncorporeal(mon.data)
        && mon.data.mlet != C.S_BLOB
        && mon.data.mlet != C.S_EYE
        && mon.data.mlet != C.S_FUNGUS
        && C.canseemon(mon)
        && (combat.mflee(mon) || C.helpless(mon))));
}

export function hmon_hitmon_weapon_melee(hmd, mon, obj)
/* obj is not NULL */
{
    const combat = combatFieldsFor(C);
     let wtype;
     let monwep;

    /* "normal" weapon usage */
    hmd.use_weapon_skill = 1;
    hmd.dmg = C.dmgval(obj, mon);
    /* a minimal hit doesn't exercise proficiency */
    hmd.train_weapon_skill = (hmd.dmg > 1);

    /* Healer with anatomy knowledge */
    if (C.Role_if(C.PM_HEALER) && hmd.hand_to_hand
        && obj.oclass == C.WEAPON_CLASS
        && C.objects[obj.otyp].oc_skill == C.P_KNIFE)
        hmd.dmg += ((3) < ( C.div(C.svm.mvitals[C.monsndx(mon.data)].died , 6)) ? (3) : ( C.div(C.svm.mvitals[C.monsndx(mon.data)].died , 6)));

    /* special attack actions */
    if (!hmd.train_weapon_skill || mon == C.u.ustuck || C.u.twoweap
        /* Cleaver can hit up to three targets at once so don't
           let it also hit from behind or shatter foes' weapons */
        || (hmd.hand_to_hand && C.is_art(obj, C.ART_CLEAVER))) {
        ; /* no special bonuses */
    } else if (C.Role_if(C.PM_ROGUE) && C.callLocal(backstabbable, mon) && !C.Upolyd
               /* multi-shot throwing is too powerful here */
               && hmd.hand_to_hand) {
        C.You("strike %s from behind!", C.mon_nam(mon));
        hmd.dmg += (C.rngSource(964, 17), C.rnd(C.u.ulevel));
        hmd.hittxt = 1;
    } else if (hmd.dieroll == 2 && obj == C.uwep
               && obj.oclass == C.WEAPON_CLASS
               && (C.bimanual(obj)
                   || (C.Role_if(C.PM_SAMURAI) && obj.otyp == C.KATANA
                       && !C.uarms))
               && ((wtype = C.uwep_skill_type()) != C.P_NONE
                   && C.P_SKILL(wtype) >= C.P_SKILLED)
               && ((monwep = C.MON_WEP(mon)) != 0
                   && !C.is_flimsy(monwep)
                   && !C.obj_resists(monwep,
                                   50 + 15 * (C.greatest_erosion(obj)
                                              - C.greatest_erosion(monwep)),
                                   100))) {
        const from_your_blow = " from the force of your blow!";
         let buf = C.stackAlloc(256);
        /*
         * 2.5% chance of shattering defender's weapon when
         * using a two-handed weapon; less if uwep is rusted.
         * [dieroll == 2 is most successful non-beheading or
         * -bisecting hit, in case of special artifact damage;
         * the percentage chance is (1/20)*(50/100).]
         * If attacker's weapon is rustier than defender's,
         * the obj_resists chance is increased so the shatter
         * chance is decreased; if less rusty, then vice versa.
         */
        C.setmnotwielded(mon, monwep);
        combat.setWeapon_check(mon, C.NEED_WEAPON);
        if (C.canseemon(mon))
            /* Yobjnam2(X,"shatter") yields "Shk's X shatters" if X is owned
               by a shop or "Mon's X shatters" if X is carried by a monster
               (or "{Your|The} X shatters" if {carried by hero|last resort})*/
            C.Strcpy(buf, C.Yobjnam2(monwep, "shatter"));
        else /* hero is blind or can't see invisible mon */
            /* construct "Its weapon shatters"; not an exact replacement
               for Yobjnam2() if an unseen mon other than the shopkeeper
               is wielding a shop-owned weapon; telepathy or extended
               monster detection will name mon but not its weapon */
            C.Sprintf(buf, "%s weapon%s %s", C.s_suffix(C.Monnam(mon)),
                    C.plur(monwep.quan), C.otense(monwep, "shatter"));
        C.byte(buf + (256 - 30)).value = 0;
        C.pline("%s%s", buf, from_your_blow);
        C.m_useupall(mon, monwep);
        /* If someone just shattered MY weapon, I'd flee! */
        if ((C.rngSource(1009, 17), C.rn2(4))) {
            C.monflee(mon, (C.rngSource(1010, 17), C.d(2, 3)), 1, 1);
        }
        hmd.hittxt = 1;
    }

    if (obj.oartifact
        && C.artifact_hit(C.gy.youmonst, mon, obj, C.fieldRef(hmd, "dmg"), hmd.dieroll)) {
        /* artifact_hit updates 'tmp' but doesn't inflict any
           damage; however, it might cause carried items to be
           destroyed and they might do so */
        if (C.DEADMONSTER(mon)) { /* artifact killed monster */
            hmd.doreturn = 1;
            hmd.retval = 0;
            return;
            /*return FALSE;*/
        }
        /* perhaps artifact tried to behead a headless monster */
        if (hmd.dmg == 0) {
            hmd.doreturn = 1;
            hmd.retval = 1;
            return;
            /*return TRUE;*/
        }
        hmd.hittxt = 1;
    }
    if (hmd.material == C.SILVER && C.mon_hates_silver(mon)) {
        hmd.silvermsg = hmd.silverobj = 1;
    }
    if (C.artifact_light(obj) && obj.lamplit
        && C.mon_hates_light(mon))
        hmd.lightobj = 1;
    if (C.u.usteed && !hmd.thrown && hmd.dmg > 0
        && C.weapon_type(obj) == C.P_LANCE && mon != C.u.ustuck) {
        hmd.jousting = C.callLocal(joust, mon, obj);
        /* exercise skill even for minimal damage hits */
        if (hmd.jousting)
            hmd.train_weapon_skill = 1;
    }
    if (hmd.thrown == C.HMON_THROWN
        && (C.is_ammo(obj) || C.is_missile(obj))) {
        if (C.ammo_and_launcher(obj, C.uwep)) {
            /* elves and samurai do extra damage using their own
               bows with their own arrows; they're highly trained */
            if (C.Role_if(C.PM_SAMURAI) && obj.otyp == C.YA
                && C.uwep.otyp == C.YUMI)
                hmd.dmg++;
            else if (C.Race_if(C.PM_ELF) && obj.otyp == C.ELVEN_ARROW
                     && C.uwep.otyp == C.ELVEN_BOW)
                hmd.dmg++;
            hmd.train_weapon_skill = (hmd.dmg > 0);
        }
        if (obj.opoisoned && C.is_poisonable(obj))
            hmd.ispoisoned = 1;
    }
    /* permapoisoned is non-ammo/missile, limit the poison */
    if (C.permapoisoned(obj) && hmd.dieroll <= 5)
        hmd.ispoisoned = 1;
}

export function hmon_hitmon_weapon(hmd, mon, obj)
/* obj is not NULL */
{
    /* is it not a melee weapon? */
    if (/* if you strike with a bow... */
        C.is_launcher(obj)
        /* or strike with a missile in your hand... */
        || (!hmd.thrown && (C.is_missile(obj) || C.is_ammo(obj)))
        /* or use a pole at short range and not mounted... */
        || (!hmd.thrown && !C.u.usteed && C.is_pole(obj)
            && !C.is_art(obj, C.ART_SNICKERSNEE))
        /* or throw a missile without the proper bow... */
        || (C.is_ammo(obj) && (hmd.thrown != C.HMON_THROWN
                             || !C.ammo_and_launcher(obj, C.uwep)))) {
        C.callLocal(hmon_hitmon_weapon_ranged, hmd, mon, obj);
    } else {
        C.callLocal(hmon_hitmon_weapon_melee, hmd, mon, obj);
        if (hmd.doreturn)
            return;
    }
}

export function hmon_hitmon_potion(hmd, mon, obj)
/* obj is not NULL */
{
    if (obj.quan > 1n)
        obj = C.splitobj(obj, 1n);
    else
        C.setuwep(0);
    C.freeinv(obj);
    C.potionhit(mon, obj,
              hmd.hand_to_hand ? C.POTHIT_HERO_BASH : C.POTHIT_HERO_THROW);
    if (C.DEADMONSTER(mon)) {
        hmd.doreturn = 1;
        hmd.retval = 0; /* killed */
        return;
    }
    hmd.hittxt = 1;
    /* in case potion effect causes transformation */
    hmd.mdat = mon.data;
    hmd.dmg = (hmd.mdat == C.mons[C.PM_SHADE]) ? 0 : 1;
}

export function hmon_hitmon_misc_obj(hmd, mon, obj)
/* obj is not NULL */
{
    const combat = combatFieldsFor(C);
    switch (obj.otyp) {
    case C.BOULDER:         /* 1d20 */
    case C.HEAVY_IRON_BALL: /* 1d25 */
    case C.IRON_CHAIN:      /* 1d4+1 */
        hmd.dmg = C.dmgval(obj, mon);
        break;
    case C.MIRROR:
        if (C.breaktest(obj)) {
            C.You("break %s.  That's bad luck!", C.ysimple_name(obj));
            C.change_luck(-2);
            C.useup(obj);
            obj = 0;
            consumedWeapons.add(hmd);
            hmd.unarmed = 0; /* avoid obj==0 confusion */
            hmd.get_dmg_bonus = 0;
            hmd.hittxt = 1;
        }
        hmd.dmg = 1;
        break;
    case C.EXPENSIVE_CAMERA:
        C.You("succeed in destroying %s.  Congratulations!",
            C.ysimple_name(obj));
        C.release_camera_demon(obj, C.u.ux, C.u.uy);
        C.useup(obj);
        hmd.doreturn = 1;
        hmd.retval = 1;
        return;
        /*return TRUE;*/
    case C.CORPSE: /* fixed by polder@cs.vu.nl */
        if (C.touch_petrifies(C.mons[obj.corpsenm])) {
            hmd.dmg = 1;
            hmd.hittxt = 1;
            C.You("hit %s with %s.", C.mon_nam(mon),
                C.corpse_xname(obj, 0,
                             obj.dknown ? C.CXN_PFX_THE
                             : C.CXN_ARTICLE));
            C.observe_object(obj);
            if (!C.munstone(mon, 1))
                C.minstapetrify(mon, 1);
            if (C.resists_ston(mon))
                break;
            /* note: hp may be <= 0 even if munstoned==TRUE */
            hmd.doreturn = 1;
            hmd.retval = !C.DEADMONSTER(mon);
            return;
            /*return (boolean) !DEADMONSTER(mon);*/
/* maybe turn the corpse into a statue? */
        }
        hmd.dmg = (C.ismnum(obj.corpsenm) ? C.mons[obj.corpsenm].msize
                    : 0) + 1;
        break;

/* now gone */
    case C.EGG: {
         let cnt = obj.quan;

        hmd.dmg = 1; /* nominal physical damage */
        hmd.get_dmg_bonus = 0;
        hmd.hittxt = 1; /* message always given */
        /* egg is always either used up or transformed, so next
           hand-to-hand attack should yield a "bashing" mesg */
        if (obj == C.uwep)
            C.gu.unweapon = 1;
        if (obj.spe && C.ismnum(obj.corpsenm)) {
            if (obj.quan < 5n)
                C.change_luck(C.char(- (obj.quan)));
            else
                C.change_luck(-5);
        }

        if (C.ismnum(obj.corpsenm)
            && C.touch_petrifies(C.mons[obj.corpsenm])) {
            /*learn_egg_type(obj->corpsenm);*/
            C.pline("Splat!  You hit %s with %s %s egg%s!",
                  C.mon_nam(mon),
                  obj.known ? "the" : cnt > 1n ? "some" : "a",
                  obj.known ? C.mons[obj.corpsenm].pmnames[C.NEUTRAL]
                  : "petrifying",
                  C.plur(cnt));
            obj.known = 1; /* (not much point...) */
            do { if (hmd.thrown) C.obfree(obj, 0); else C.useupall(obj); obj = 0; consumedWeapons.add(hmd); } while (0);
            if (!C.munstone(mon, 1))
                C.minstapetrify(mon, 1);
            if (C.resists_ston(mon))
                break;
            hmd.doreturn = 1;
            hmd.retval = !C.DEADMONSTER(mon);
            return;
            /*return (boolean) (!DEADMONSTER(mon));*/
        } else { /* ordinary egg(s) */
             let mnum = obj.corpsenm;
             let eggp =
                (C.ismnum(mnum) && obj.known)
                    ? C.the(C.mons[mnum].pmnames[C.NEUTRAL])
                    : (cnt > 1n) ? "some" : "an";

            C.You("hit %s with %s egg%s.", C.mon_nam(mon), eggp,
                C.plur(cnt));
            if (C.touch_petrifies(hmd.mdat) && !C.stale_egg(obj)) {
                C.pline_The("egg%s %s alive any more...", C.plur(cnt),
                          (cnt == 1n) ? "isn't" : "aren't");
                if (obj.timed)
                    C.obj_stop_timers(obj);
                obj.otyp = C.ROCK;
                obj.oclass = C.GEM_CLASS;
                obj.oartifact = 0;
                obj.spe = 0;
                obj.known = obj.dknown = obj.bknown = 0;
                obj.owt = C.weight(obj);
                if (hmd.thrown)
                    C.place_object(obj, monsterX(C, mon), monsterY(C, mon));
            } else if (obj.corpsenm == C.PM_PYROLISK) {
                do { if (hmd.thrown) C.obfree(obj, 0); else C.useupall(obj); obj = 0; consumedWeapons.add(hmd); } while (0);
                C.explode(monsterX(C, mon), monsterY(C, mon), -11, (C.rngSource(1246, 20), C.d(3, 6)), 0, C.EXPL_FIERY);
                hmd.doreturn = 1;
                hmd.retval = !C.DEADMONSTER(mon);
                return;
            } else {
                C.pline("Splat!");
                do { if (hmd.thrown) C.obfree(obj, 0); else C.useupall(obj); obj = 0; consumedWeapons.add(hmd); } while (0);
                C.exercise(C.A_WIS, 0);
            }
        }
        break;
    }
    case C.CLOVE_OF_GARLIC: /* no effect against demons */
        if (C.is_undead(hmd.mdat) || C.is_vampshifter(mon)) {
            C.monflee(mon, (C.rngSource(1261, 20), C.d(2, 4)), 0, 1);
        }
        hmd.dmg = 1;
        break;
    case C.CREAM_PIE:
    case C.BLINDING_VENOM:
        combat.setMsleeping(mon, 0);
        if (C.can_blnd(C.gy.youmonst, mon,
                     C.uchar(((obj.otyp == C.BLINDING_VENOM)
                              ? C.AT_SPIT
                              : C.AT_WEAP)),
                     obj)) {
            if (C.Blind) {
                C.pline(obj.otyp == C.CREAM_PIE ? "Splat!"
                      : "Splash!");
            } else if (obj.otyp == C.BLINDING_VENOM) {
                C.pline_The("venom blinds %s%s!", C.mon_nam(mon),
                          combat.mcansee(mon) ? "" : " further");
            } else {
                 let whom = C.mon_nam(mon);
                 let what = C.The(C.xname(obj));

                if (!hmd.thrown && obj.quan > 1n)
                    what = C.An(C.singular(obj, C.xname));
                /* note: s_suffix returns a modifiable buffer */
                if (C.haseyes(hmd.mdat)
                    && hmd.mdat != C.mons[C.PM_FLOATING_EYE])
                    whom = C.strcat(C.strcat(C.s_suffix(whom), " "),
                                  C.mbodypart(mon, C.FACE));
                C.pline("%s %s over %s!", what,
                      C.vtense(what, "splash"), whom);
            }
            C.setmangry(mon, 1);
            combat.setMcansee(mon, 0);
            hmd.dmg = (C.rngSource(1295, 20), (C.rn2(25) + (21)));
            if ((C.int(combat.mblinded(mon)) + hmd.dmg) > 127)
                combat.setMblinded(mon, 127);
            else
                combat.setMblinded(mon, combat.mblinded(mon) + (hmd.dmg));
        } else {
            C.pline(obj.otyp == C.CREAM_PIE ? "Splat!" : "Splash!");
            C.setmangry(mon, 1);
        }
        {
             let more_than_1 = (obj.quan > 1n);

            if (hmd.thrown)
                C.obfree(obj, 0);
            else
                C.useup(obj);

            if (!more_than_1) {
                obj = 0;
                consumedWeapons.add(hmd);
            }
        }
        hmd.hittxt = 1;
        hmd.get_dmg_bonus = 0;
        hmd.dmg = 0;
        break;
    case C.ACID_VENOM: /* thrown (or spit) */
        if (C.resists_acid(mon)) {
            C.Your("venom hits %s harmlessly.", C.mon_nam(mon));
            hmd.dmg = 0;
        } else {
            C.Your("venom burns %s!", C.mon_nam(mon));
            hmd.dmg = C.dmgval(obj, mon);
        }
        {
             let more_than_1 = (obj.quan > 1n);

            if (hmd.thrown)
                C.obfree(obj, 0);
            else
                C.useup(obj);

            if (!more_than_1) {
                obj = 0;
                consumedWeapons.add(hmd);
            }
        }
        hmd.hittxt = 1;
        hmd.get_dmg_bonus = 0;
        break;
    default:
        if ((C.objects[obj.otyp].oc_material == C.VEGGY ||
             C.objects[obj.otyp].oc_material == C.PAPER) &&
            obj.oclass != C.SPBOOK_CLASS) {
            /* vegetables (and similar) do no damage, because they
               aren't rigid enough; paper objects also do no damage,
               except for books */
            hmd.dmg = 0;
            hmd.get_dmg_bonus = 0;
            break;
        }
        /* non-weapons can damage because of their weight */
        /* (but not too much) */
        hmd.dmg = C.div(C.uint(obj.owt + 99) , 100);
        hmd.dmg = (hmd.dmg <= 1) ? 1 : (C.rngSource(1355, 20), C.rnd(hmd.dmg));
        if (hmd.dmg > 6)
            hmd.dmg = 6;
        /* wet towel has modest damage bonus beyond its weight,
           based on its wetness */
        if (C.is_wet_towel(obj)) {
             let doubld = (mon.data == C.mons[C.PM_IRON_GOLEM]);

            /* wielded wet towel should probably use whip skill
               (but not by setting objects[TOWEL].oc_skill==P_WHIP
               because that would turn towel into a weptool);
               due to low weight, tmp always starts at 1 here, and
               due to wet towel's definition, obj->spe is 1..7 */
            hmd.dmg += obj.spe * (doubld ? 2 : 1);
            hmd.dmg = (C.rngSource(1369, 20), C.rnd(hmd.dmg)); /* wet towel damage not capped at 6 */
            /* usually lose some wetness but defer doing so
               until after hit message */
            hmd.dryit = ((C.rngSource(1372, 20), C.rn2(obj.spe + 1)) > 0);
        }
        /* things like silver wands can arrive here so we
           need another silver check; blessed check too */
        if (hmd.material == C.SILVER && C.mon_hates_silver(mon)) {
            hmd.dmg += (C.rngSource(1377, 20), C.rnd(20));
            hmd.silvermsg = hmd.silverobj = 1;
        }
        if (obj.blessed && C.mon_hates_blessings(mon))
            hmd.dmg += (C.rngSource(1381, 20), C.rnd(4));
    }
}

/* do the actual hitting monster with obj/fists */

export function hmon_hitmon_do_hit(hmd, mon, obj)
/* obj can be NULL */
{
    if (!obj) { /* attack with bare hands */
        C.callLocal(hmon_hitmon_barehands, hmd, mon);
    } else {
        /* obj is not NULL here because of the !obj check in this if block,
         , so no guard is needed ahead of stone_missile(obj) */
        /* stone missile does not hurt xorn or earth elemental, but doesn't
           pass all the way through and continue on to some further target */
        if ((hmd.thrown == C.HMON_THROWN
             || hmd.thrown == C.HMON_KICKED) /* not Applied */
            && C.stone_missile(obj) && C.passes_rocks(hmd.mdat)) {
            C.hit(C.mshot_xname(obj), mon, " but does no harm.");
            C.wakeup(mon, 1);
            hmd.doreturn = 1;
            hmd.retval = 1;
            return;
        }
        /* remember obj's name since it might end up being destroyed and
           we'll want to use it after that */
        if (!(C.artifact_light(obj) && obj.lamplit))
            C.Strcpy(hmd.saved_oname, C.cxname(obj));
        else
            C.Strcpy(hmd.saved_oname, C.bare_artifactname(obj));

        if (obj.oclass == C.WEAPON_CLASS || C.is_weptool(obj)
            || obj.oclass == C.GEM_CLASS) {
            C.callLocal(hmon_hitmon_weapon, hmd, mon, obj);
            if (hmd.doreturn)
                return;
        /* attacking with non-weapons */
        } else if (obj.oclass == C.POTION_CLASS) {
            C.callLocal(hmon_hitmon_potion, hmd, mon, obj);
            if (hmd.doreturn)
                return;
        } else {
            if (hmd.mdat == C.mons[C.PM_SHADE] && !C.callLocal(shade_aware, obj)) {
                hmd.dmg = 0;
            } else {
                C.callLocal(hmon_hitmon_misc_obj, hmd, mon, obj);
            }
        }
    }
}

export function hmon_hitmon_dmg_recalc(hmd, obj)
{
     let dmgbonus = 0;
     let strbonus;
     let absbonus;

    /*
     * Potential bonus (or penalty) from worn ring of increase damage
     * (or intrinsic bonus from eating same) or from strength.  Strength
     * bonus is increased for melee with two-handed weapons and decreased
     * for dual attacks (but when both hit, the total for the two is more
     * than the bonus for a regular single hit).
     */
    if (hmd.get_dmg_bonus) {
        /* for dual attacks, udaminc applies to both, and two-handed
           weapons use it as-is */
        dmgbonus = C.u.udaminc;
        /* throwing using a propellor gets an increase-damage bonus
           but not a strength one; other attacks get both;
           for dual attacks, 3/4 of the strength bonus is used; when
           both attacks hit, overall bonus is 3/2 rather than doubled;
           melee hit with two-handed weapon uses 3/2 strength bonus to
           approximately match double hit with two-weapon ('approximate'
           because udaminc skews in favor of two-weapon); the 3/2 factor
           for two-handed strength does not apply to polearms unless
           hero is simply bashing with one of those and does not apply
           to jousting because lances are one-handed */
        if (hmd.thrown != C.HMON_THROWN
            || !obj || !C.uwep || !C.ammo_and_launcher(obj, C.uwep)) {
            strbonus = C.dbon();
            absbonus = C.abs(strbonus);
            if (hmd.twohits)
                strbonus = (C.div((3 * absbonus + 2) , 4)) * C.sgn(strbonus);
            else if (hmd.thrown == C.HMON_MELEE && C.uwep && C.bimanual(C.uwep))
                strbonus = (C.div((3 * absbonus + 1) , 2)) * C.sgn(strbonus);
            dmgbonus += strbonus;
        }
    }

    /*
     * Potential bonus (or penalty) from weapon skill.
     * 'use_weapon_skill' is True for hand-to-hand ordinary weapon,
     * applied or jousting polearm or lance, thrown missile (dart,
     * shuriken, boomerang), or shot ammo (arrow, bolt, rock/gem when
     * wielding corresponding launcher).
     * It is False for hand-to-hand or thrown non-weapon, hand-to-hand
     * polearm or lance when not mounted, hand-to-hand missile or ammo
     * or launcher, thrown non-missile, or thrown ammo (including rocks)
     * when not wielding corresponding launcher.
     */
    if (hmd.use_weapon_skill) {
         let skillwep = obj;

        if (C.PROJECTILE(obj) && C.ammo_and_launcher(obj, C.uwep))
            skillwep = C.uwep;
        dmgbonus += C.weapon_dam_bonus(skillwep);

        /* hit for more than minimal damage (before being adjusted
           for damage or skill bonus) trains the skill toward future
           enhancement */
        if (hmd.train_weapon_skill) {
            /* [this assumes that `!thrown' implies wielded...] */
             let wtype = hmd.thrown ? C.weapon_type(skillwep)
                                    : C.uwep_skill_type();
            C.use_skill(wtype, 1);
        }
    }

    /* apply combined damage+strength and skill bonuses */
    hmd.dmg += dmgbonus;
    /* don't let penalty, if bonus is negative, turn a hit into a miss */
    if (hmd.dmg < 1)
        hmd.dmg = 1;
}

export function hmon_hitmon_poison(hmd, mon, obj)
/* obj is not NULL */
{
     let nopoison = C.int(C.uint(10 - (C.div(obj.owt , 10))));

    if (nopoison < 2)
        nopoison = 2;
    if (C.Role_if(C.PM_SAMURAI)) {
        C.You("dishonorably use a poisoned weapon!");
        C.adjalign(-C.sgn(C.u.ualign.type));
    } else if (C.u.ualign.type == C.A_LAWFUL && C.u.ualign.record > -10) {
        C.You_feel("like an evil coward for using a poisoned weapon.");
        C.adjalign(-1);
    }
    if (!C.permapoisoned(obj) && !(C.rngSource(1526, 23), C.rn2(nopoison))) {
        /* remove poison now in case obj ends up in a bones file */
        obj.opoisoned = 0;
        /* defer "obj is no longer poisoned" until after hit message */
        hmd.unpoisonmsg = 1;
    }
    if (C.resists_poison(mon))
        hmd.needpoismsg = 1;
    else if ((C.rngSource(1534, 23), C.rn2(10)))
        hmd.dmg += (C.rngSource(1535, 23), C.rnd(6));
    else
        hmd.poiskilled = 1;
}

/* target */
export function hmon_hitmon_jousting(hmd, mon, obj)
/* lance; obj is not NULL */
{
    hmd.dmg += (C.rngSource(1546, 24), C.d(2, (obj == C.uwep) ? 10 : 2)); /* [was in dmgval()] */
    C.You("joust %s%s", C.mon_nam(mon), C.canseemon(mon) ? C.exclam(hmd.dmg) : ".");
    /* if this hit just broke the never-hit-with-wielded-weapon conduct
       (handled by caller...), give a livelog message for that now */
    if (C.u.uconduct.weaphit <= 1)
        C.callLocal(first_weapon_hit, obj);

    if (hmd.jousting < 0) {
        /* (must be either primary or secondary weapon to get here) */
        C.set_twoweap(0); /* sets u.twoweap = FALSE;
                             * untwoweapon() is too verbose here */
        if (obj == C.uwep)
            C.uwepgone(); /* set gu.unweapon */
        C.pline("%s shatters on impact!", C.Yname2(obj));
        /* minor side-effect: broken lance won't split puddings */
        C.useup(obj);
        obj = 0;
        consumedWeapons.add(hmd);
}
    if (C.callLocal(mhurtle_to_doom, mon, hmd.dmg, C.fieldRef(hmd, "mdat")))
        hmd.already_killed = 1;
    hmd.hittxt = 1;
}

export function hmon_hitmon_stagger(hmd, mon, obj)
{
    /* VERY small chance of stunning opponent if unarmed. */
    if ((C.rngSource(1576, 25), C.rnd(100)) < C.P_SKILL(C.P_BARE_HANDED_COMBAT) && !C.bigmonst(hmd.mdat)
        && !C.thick_skinned(hmd.mdat)) {
        if (C.canspotmon(mon))
            C.pline("%s %s from your powerful strike!", C.Monnam(mon),
                  C.makeplural(C.stagger(mon.data, "stagger")));
        if (C.callLocal(mhurtle_to_doom, mon, hmd.dmg, C.fieldRef(hmd, "mdat")))
            hmd.already_killed = 1;
        hmd.hittxt = 1;
    }
}

export function hmon_hitmon_pet(hmd, mon, obj)
{
    const combat = combatFieldsFor(C);
    if (combat.mtame(mon) && hmd.dmg > 0) {
        /* do this even if the pet is being killed or migrating (affects revival) */
        C.abuse_dog(mon); /* reduces tameness */
        /* flee if still alive and still tame; if already suffering from
           untimed fleeing, no effect, otherwise increases timed fleeing */
        if (combat.mtame(mon) && !hmd.destroyed)
            C.monflee(mon, 10 * (C.rngSource(1599, 26), C.rnd(hmd.dmg)), 0, 0);
    }
}

export function hmon_hitmon_splitmon(hmd, mon, obj)
/* obj can be NULL but guards are in place below */
{
    const combat = combatFieldsFor(C);
    if ((hmd.mdat == C.mons[C.PM_BLACK_PUDDING]
         || hmd.mdat == C.mons[C.PM_BROWN_PUDDING])
        /* pudding is alive and healthy enough to split */
        && monsterHP(C, mon) > 1 && !combat.mcan(mon) && !hmd.offmap
        /* iron weapon using melee or polearm hit [3.6.1: metal weapon too;
           also allow either or both weapons to cause split when twoweap] */
        && obj && (obj == C.uwep || (C.u.twoweap && obj == C.uswapwep))
        && ((hmd.material == C.IRON
             /* allow scalpel and tsurugi to split puddings */
             || hmd.material == C.METAL)
            /* but not bashing with darts, arrows or ya */
            && !(C.is_ammo(obj) || C.is_missile(obj)))
        && hmd.hand_to_hand) {
         let mclone;
         let withwhat = C.stackAlloc(256);

        if ((mclone = C.clone_mon(mon, 0, 0)) != 0) {
            C.byte(withwhat + (0)).value = 0;
            if (C.u.twoweap && C.flags.verbose)
                C.Sprintf(withwhat, " with %s", C.yname(obj));
            C.pline("%s divides as you hit it%s!", C.Monnam(mon), withwhat);
            hmd.hittxt = 1;
            C.mintrap(mclone, C.NO_TRAP_FLAGS);
        }
    }
}

export function hmon_hitmon_msg_hit(hmd, mon, obj)
/* obj can be NULL for hand_to_hand; otherwise not */
{
    if (!hmd.hittxt /*( thrown => obj exists )*/
        && (!hmd.destroyed
            || (hmd.thrown && C.gm.m_shot.n > 1
                && C.gm.m_shot.o == obj.otyp))) {
        if (hmd.thrown)
            C.hit(C.mshot_xname(obj), mon, C.exclam(hmd.dmg));
        else if (!C.flags.verbose)
            C.You("hit it.");
        else /* hand_to_hand */
            C.You("%s %s%s",
                (obj && (C.is_shield(obj)
                         || obj.otyp == C.HEAVY_IRON_BALL)) ? "bash"
                : (obj && (C.objects[obj.otyp].oc_skill == C.P_WHIP
                           || C.is_wet_towel(obj))) ? "lash"
                  : C.Role_if(C.PM_BARBARIAN) ? "smite"
                    : "hit",
                C.mon_nam(mon), C.canseemon(mon) ? C.exclam(hmd.dmg) : ".");
    }
}

export function hmon_hitmon_msg_silver(hmd, mon, obj)
{
     let fmt;
     let whom = C.mon_nam(mon);
     let silverobjbuf = C.stackAlloc(256);

    if (C.canspotmon(mon)) {
        if (hmd.barehand_silver_rings == 1)
            fmt = "Your silver ring sears %s!";
        else if (hmd.barehand_silver_rings == 2)
            fmt = "Your silver rings sear %s!";
        else if (hmd.silverobj && C.byte(hmd.saved_oname + (0)).value) {
            /* guard constructed format string against '%' in
               saved_oname[] from xname(via cxname()) */
            C.Snprintf("hmon_hitmon_msg_silver", 1682, silverobjbuf, 256, "Your %s%s %s",
                     C.strstri(hmd.saved_oname, "silver") ? "" : "silver ",
                     hmd.saved_oname, C.vtense(hmd.saved_oname, "sear"));
            C.strNsubst(silverobjbuf, "%", "%%", 0);
            C.strncat(silverobjbuf, " %s!",
                    C.long(256) - (C.strlen(silverobjbuf) + C.long(1)));
            fmt = silverobjbuf;
        } else
            fmt = "The silver sears %s!";
    } else {
        C.byte(whom).value = C.highc(C.byte(whom).value); /* "it" -> "It" */
        fmt = "%s is seared!";
    }
    /* note: s_suffix returns a modifiable buffer */
    if (!C.noncorporeal(hmd.mdat) && !C.amorphous(hmd.mdat))
        whom = C.strcat(C.s_suffix(whom), " flesh");

    C.pline(fmt, whom);
}

export function hmon_hitmon_msg_lightobj(hmd, mon, obj)
{
     let fmt;
     let whom = C.mon_nam(mon);
     let emitlightobjbuf = C.stackAlloc(256);

    if (C.canspotmon(mon)) {
        if (C.byte(hmd.saved_oname + (0)).value) {
            C.Sprintf(emitlightobjbuf,
                    "%s radiance penetrates deep into",
                    C.s_suffix(hmd.saved_oname));
            C.Strcat(emitlightobjbuf, " %s!");
            fmt = emitlightobjbuf;
        } else
            fmt = "The light sears %s!";
    } else {
        C.byte(whom).value = C.highc(C.byte(whom).value); /* "it" -> "It" */
        fmt = "%s is seared!";
    }
    /* note: s_suffix returns a modifiable buffer */
    if (!C.noncorporeal(hmd.mdat) && !C.amorphous(hmd.mdat))
        whom = C.strcat(C.s_suffix(whom), " flesh");

    C.pline(fmt, whom);
}

/*
 * These will segfault if passed a NULL obj pointer:
 *       hmon_hitmon_weapon_ranged,
 *       hmon_hitmon_weapon_melee,
 *       hmon_hitmon_weapon,
 *       hmon_hitmon_potion,
 *       hmon_hitmon_misc_obj,
 *       hmon_hitmon_poison,
 *       hmon_hitmon_jousting,
 *
 * These are equipped to handle a NULL obj pointer:
 *       hmon_hitmon_stagger,       - obj arg is unused
 *       hmon_hitmon_pet,           - obj arg is unused
 *       hmon_hitmon_msg_silver,    - obj arg is unused
 *       hmon_hitmon_msg_lightobj,  - obj arg is unused
 *       hmon_hitmon_do_hit,        - has obj and !obj code paths
 *       hmon_hitmon_splitmon,      - has !obj guards
 *       hmon_hitmon_msg_hit,       - has !obj guards exc. thrown which is ok
 */

/* guts of hmon(); returns True if 'mon' survives */
/* HMON_xxx (0 => hand-to-hand, other => ranged) */
export function hmon_hitmon(mon, obj, thrown, dieroll)
{
    const combat = combatFieldsFor(C);
    const hmd = C.localRecord("struct _hitmon_data");
     let maybe_knockback = 0;

    hmd.dmg = 0;
    hmd.thrown = thrown;
    hmd.twohits = thrown ? 0 : C.gt.twohits;
    hmd.dieroll = dieroll;
    hmd.mdat = mon.data;
    hmd.use_weapon_skill = 0;
    hmd.train_weapon_skill = 0;
    hmd.barehand_silver_rings = 0;
    hmd.silvermsg = 0;
    hmd.silverobj = 0;
    hmd.lightobj = 0;
    hmd.material = obj ? C.objects[obj.otyp].oc_material
                       : C.NO_MATERIAL;
    hmd.jousting = 0;
    hmd.hittxt = 0;
    hmd.get_dmg_bonus = 1;
    hmd.unarmed = Number(Boolean(!C.uwep && !C.uarm && !C.uarms));
    hmd.hand_to_hand = (Number(Boolean(thrown == C.HMON_MELEE
                        /* not grapnels; applied implies uwep */
                        || (thrown == C.HMON_APPLIED && C.is_pole(C.uwep)))));
    hmd.ispoisoned = 0;
    hmd.unpoisonmsg = 0;
    hmd.needpoismsg = 0;
    hmd.poiskilled = 0;
    hmd.already_killed = 0;
    hmd.offmap = 0;
    hmd.destroyed = 0;
    hmd.dryit = 0;
    hmd.doreturn = 0;
    hmd.retval = 0;
    C.byte(hmd.saved_oname + (0)).value = 0;

    consumedWeapons.delete(hmd);
    C.callLocal(hmon_hitmon_do_hit, hmd, mon, obj);
    if (consumedWeapons.has(hmd)) obj = 0;
    if (hmd.doreturn)
        return hmd.retval;

    /*
     ***** NOTE: perhaps obj is undefined! (if !thrown && BOOMERANG)
     *      *OR* if attacking bare-handed!
     * Note too: the cases where obj might get destroyed do not
     *      set 'use_weapon_skill', bare-handed does.
     */

    if (hmd.dmg > 0)
        C.callLocal(hmon_hitmon_dmg_recalc, hmd, obj);

    if (hmd.ispoisoned)
        C.callLocal(hmon_hitmon_poison, hmd, mon, obj);

    if (hmd.dmg < 1) {
         let mon_is_shade = (mon.data == C.mons[C.PM_SHADE]);

        /* make sure that negative damage adjustment can't result
           in inadvertently boosting the victim's hit points */
        hmd.dmg = (hmd.get_dmg_bonus && !mon_is_shade) ? 1 : 0;
        if (mon_is_shade && !hmd.hittxt
            && thrown != C.HMON_THROWN && thrown != C.HMON_KICKED)
            /* this gives "harmlessly passes through" feedback even when
               hero doesn't see it happen; presumably sensed by touch? */
            hmd.hittxt = C.callLocal(shade_miss, C.gy.youmonst, mon, obj, 0, 1);
    }

    if (hmd.jousting) {
        C.callLocal(hmon_hitmon_jousting, hmd, mon, obj);
        if (consumedWeapons.has(hmd)) obj = 0;
    } else if (hmd.unarmed && hmd.dmg > 1 && !thrown && !obj && !C.Upolyd) {
        C.callLocal(hmon_hitmon_stagger, hmd, mon, obj);
    } else if (!hmd.unarmed && hmd.dmg > 1 && !thrown && !C.Upolyd
               && !C.u.twoweap && C.uwep) {
        maybe_knockback = 1;
    }

    if (!hmd.already_killed) {
        if (obj && (obj == C.uwep || (obj == C.uswapwep && C.u.twoweap))
            /* known_hitum 'what counts as a weapon' criteria */
            && (obj.oclass == C.WEAPON_CLASS || C.is_weptool(obj))
            && (thrown == C.HMON_MELEE || thrown == C.HMON_APPLIED)
            /* if jousting, the hit was already logged */
            && !hmd.jousting
            /* note: caller has already incremented u.uconduct.weaphit
               so we test for 1; 0 shouldn't be able to happen here... */
            && hmd.dmg > 0 && C.u.uconduct.weaphit <= 1)
            C.callLocal(first_weapon_hit, obj);
        setMonsterHP(C, mon, monsterHP(C, mon) - (hmd.dmg));
    }
    /* adjustments might have made tmp become less than what
       a level-draining artifact has already done to max HP */
    if (monsterHP(C, mon) > combat.mhpmax(mon))
        setMonsterHP(C, mon, combat.mhpmax(mon));
    if (monsterX(C, mon) == 0) {
        /*
         * jousting can lead to:
         *     mhurtle_to_doom()
         *      mhurtle()
         *       mintrap()
         *        trapeffect_hole()
         *         trapeffect_level_telep()
         *          migrate_to_level()
         * Set offmap in that situation so code to follow can test for it.*/
        hmd.offmap = 1;
    }
    if (C.DEADMONSTER(mon))
        hmd.destroyed = 1;

    C.callLocal(hmon_hitmon_pet, hmd, mon, obj);

    C.callLocal(hmon_hitmon_splitmon, hmd, mon, obj);

    C.callLocal(hmon_hitmon_msg_hit, hmd, mon, obj);

    if (hmd.dryit) { /* dryit implies wet towel, so 'obj' is still intact */
        if (!(obj != 0)) C.__assert_fail("obj != NULL", "uhitm.c", 1873, "hmon_hitmon");
        C.dry_a_towel(obj, -1, 1);
    }

    if (hmd.silvermsg)
        C.callLocal(hmon_hitmon_msg_silver, hmd, mon, obj);

    if (hmd.lightobj)
        C.callLocal(hmon_hitmon_msg_lightobj, hmd, mon, obj);

    /* if a "no longer poisoned" message is coming, it will be last;
       obj->opoisoned was cleared above and any message referring to
       "poisoned <obj>" has now been given; we want just "<obj>" for
       last message, so reformat while obj is still accessible */
    if (hmd.unpoisonmsg) {
        if (!(obj != 0)) C.__assert_fail("obj != NULL", "uhitm.c", 1888, "hmon_hitmon");
        C.Strcpy(hmd.saved_oname, C.cxname(obj));
    }

    /* [note: thrown obj might go away during killed()/xkilled() call
       (via 'thrownobj'; if swallowed, it gets added to engulfer's
       minvent and might merge with a stack that's already there)] */
    /* already_killed and poiskilled won't apply for Trollsbane */

    if (hmd.needpoismsg)
        C.pline_The("poison doesn't seem to affect %s.", C.mon_nam(mon));
    if (hmd.poiskilled) {
        C.pline_The("poison was deadly...");
        if (!hmd.already_killed)
            C.xkilled(mon, C.XKILL_NOMSG);
        hmd.destroyed = 1; /* return FALSE; */
    } else if (hmd.destroyed) {
        if (!hmd.already_killed) {
            if (C.troll_baned(mon, obj))
                C.gm.mkcorpstat_norevive = 1;
            C.killed(mon); /* takes care of most messages */
            C.gm.mkcorpstat_norevive = 0;
        }
    } else if (C.u.umconf && hmd.hand_to_hand) {
        C.callLocal(nohandglow, mon);
        if (!combat.mconf(mon) && !C.resist(mon, C.SPBOOK_CLASS, 0, C.NOTELL)) {
            combat.setMconf(mon, 1);
            if (!combat.mstun(mon) && !C.helpless(mon) && C.canseemon(mon))
                C.pline("%s appears confused.", C.Monnam(mon));
        }
    }
    if (hmd.unpoisonmsg)
        C.Your("%s %s no longer poisoned.", hmd.saved_oname,
             C.vtense(hmd.saved_oname, "are"));

    if (!hmd.destroyed && !hmd.offmap) {
         const hitflags = C.localScalar("int", C.M_ATTK_HIT);

        C.wakeup(mon, 1);
        if (maybe_knockback
            && C.callLocal(mhitm_knockback, C.gy.youmonst, mon, C.gy.youmonst.data.mattk,
                               hitflags, 1)) {
            if ((hitflags.value & C.M_ATTK_DEF_DIED) != 0)
                hmd.destroyed = 1;
        }
    }
    return hmd.destroyed ? 0 : 1;
}

/* joust or martial arts punch is knocking the target back; that might
   kill 'mon' (via trap) before known_hitum() has a chance to do so;
   return True if we kill mon, False otherwise */
/* target monster *//* amount of pending damage */
export function mhurtle_to_doom(mon, tmp, mptr)
/* caller's cached copy of mon->data */
{
    /* only hurtle if pending physical damage (tmp) isn't going to kill mon */
    if (tmp < monsterHP(C, mon)) {
        C.mhurtle(mon, C.u.dx, C.u.dy, 1);
        /* update caller's cached mon->data in case mon was pushed into
           a polymorph trap or is a vampshifter whose current form has
           been killed by a trap so that it reverted to original form */
        mptr.value = mon.data;
        if (C.DEADMONSTER(mon))
            return 1;
    }
    return 0; /* mon isn't dead yet */
}

/* gamelog version of "you've broken never-hit-with-wielded-weapon conduct;
   the conduct is tracked in known_hitum(); we're called by hmon_hitmon() */

export function first_weapon_hit(weapon)
{
     let buf = C.stackAlloc(256);

    /* avoid xname() since that includes "named <foo>" and we don't want
       player-supplied <foo> in livelog */
    C.byte(buf + (0)).value = 0;
    /* include "cursed" if known but don't bother with blessed */
    if (weapon.cursed && weapon.bknown)
        C.Strcat(buf, "cursed "); /* normally supplied by doname() */
    if (C.obj_is_pname(weapon)) {
        C.Strcat(buf, C.ONAME(weapon)); /* fully IDed artifact */
    } else {
        C.Strcat(buf, C.simpleonames(weapon));
        if (weapon.oartifact && weapon.dknown)
            C.Sprintf(C.eos(buf), " named %s", C.bare_artifactname(weapon));
    }

    /* when a hit breaks the never-hit-with-wielded-weapon conduct
       (handled by caller) we need to log the message about that before
       monster is possibly killed; otherwise getting log entry sequence
         N : killed for the first time
         N : hit with a wielded weapon for the first time
       reported on the same turn (N) looks "suboptimal" */
    C.livelog_printf(C.LL_CONDUCT,
                   "hit with a wielded weapon (%s) for the first time", buf);
}

export function shade_aware(obj)
{
    if (!obj)
        return 0;
    /*
     * The things in this list either
     * 1) affect shades.
     *  OR
     * 2) are dealt with properly by other routines
     *    when it comes to shades.
     */
    if (obj.otyp == C.BOULDER
        || obj.otyp == C.HEAVY_IRON_BALL
        || obj.otyp == C.IRON_CHAIN      /* dmgval handles those first three */
        || obj.otyp == C.MIRROR          /* silver in the reflective surface */
        || obj.otyp == C.CLOVE_OF_GARLIC /* causes shades to flee */
        || C.objects[obj.otyp].oc_material == C.SILVER)
        return 1;
    return 0;
}

/* used for hero vs monster and monster vs monster; also handles
   monster vs hero but that won't happen because hero can't be a shade */

export function shade_miss(magr, mdef, obj, thrown, verbose)
{
    const combat = combatFieldsFor(C);
     let what;
     let whose;
     let target;
     let youagr = (magr == C.gy.youmonst);
     let youdef = (mdef == C.gy.youmonst);

    /* we're using dmgval() for zero/not-zero, not for actual damage amount */
    if (mdef.data != C.mons[C.PM_SHADE] || (obj && C.dmgval(obj, mdef)))
        return 0;

    if (verbose
        && ((youdef || C.cansee(monsterX(C, mdef), monsterY(C, mdef)) || C.sensemon(mdef))
            || (magr == C.gy.youmonst && C.m_next2u(mdef)))) {
        const harmlessly_thru = " harmlessly through ";

        what = (!obj || C.callLocal(shade_aware, obj)) ? "attack" : C.cxname(obj);
        target = youdef ? "you" : C.mon_nam(mdef);
        if (!thrown) {
            whose = youagr ? "Your" : C.s_suffix(C.Monnam(magr));
            C.pline("%s %s %s%s%s.", whose, what,
                  C.vtense(what, "pass"), harmlessly_thru, target);
        } else {
            C.pline("%s %s%s%s.", C.The(what), /* note: not pline_The() */
                  C.vtense(what, "pass"), harmlessly_thru, target);
        }
        if (!youdef && !C.canspotmon(mdef))
            C.map_invisible(monsterX(C, mdef), monsterY(C, mdef));
    }
    if (!youdef)
        combat.setMsleeping(mdef, 0);
    return 1;
}

/* check whether slippery clothing protects from hug or wrap attack */
/* [currently assumes that you are the attacker] */

export function m_slips_free(mdef, mattk)
{
     let obj;

    if (mattk.adtyp == C.AD_DRIN) {
        /* intelligence drain attacks the head */
        obj = C.which_armor(mdef, C.W_ARMH);
    } else {
        /* grabbing attacks the body */
        obj = C.which_armor(mdef, C.W_ARMC); /* cloak */
        if (!obj)
            obj = C.which_armor(mdef, C.W_ARM); /* suit */
        if (!obj)
            obj = C.which_armor(mdef, C.W_ARMU); /* shirt */
    }

    /* if monster's cloak/armor is greased, your grab slips off; this
       protection might fail (33% chance) when the armor is cursed */
    if (obj && (obj.greased || obj.otyp == C.OILSKIN_CLOAK)
        && (!obj.cursed || (C.rngSource(2075, 36), C.rn2(3)))) {
        C.You("%s %s %s %s!",
            (mattk.adtyp == C.AD_WRAP) ? "slip off of"
                                      : "grab, but cannot hold onto",
            C.s_suffix(C.mon_nam(mdef)), obj.greased ? "greased" : "slippery",
            /* avoid "slippery slippery cloak"
               for undiscovered oilskin cloak */
            (obj.greased || C.objects[obj.otyp].oc_name_known)
                ? C.xname(obj)
                : C.cloak_simple_name(obj));

        if (obj.greased && !(C.rngSource(2086, 36), C.rn2(2))) {
            C.pline_The("grease wears off.");
            obj.greased = 0;
        }
        return 1;
    }
    return 0;
}

/* used when hitting a monster with a lance while mounted;
   1: joust hit; 0: ordinary hit; -1: joust but break lance */
/* target */
export function joust(mon, obj)
/* weapon */
{
     let skill_rating;
     let joust_dieroll;

    if (C.Fumbling || C.Stunned)
        return 0;
    /* sanity check; lance must be wielded in order to joust */
    if (obj != C.uwep && (obj != C.uswapwep || !C.u.twoweap))
        return 0;
    /* can't joust while trapped--not enough room to maneuver;
     * TODO? if the steed is trapped in a pit, perhaps the hero ought to be
     * able to joust against a monster that's in a conjoined pit */
    if (C.u.utrap)
        return 0;

    /* if using two weapons, use worse of lance and two-weapon skills */
    skill_rating = C.P_SKILL(C.weapon_type(obj)); /* lance skill */
    if (C.u.twoweap && C.P_SKILL(C.P_TWO_WEAPON_COMBAT) < skill_rating)
        skill_rating = C.P_SKILL(C.P_TWO_WEAPON_COMBAT);
    if (skill_rating == C.P_ISRESTRICTED)
        skill_rating = C.P_UNSKILLED; /* 0=>1 */

    /* odds to joust are expert:80%, skilled:60%, basic:40%, unskilled:20% */
    if ((joust_dieroll = (C.rngSource(2122, 37), C.rn2(5))) < skill_rating) {
        if (joust_dieroll == 0 && (C.rngSource(2123, 37), C.rnl(50)) == (50 - 1) && !C.unsolid(mon.data)
            && !C.obj_resists(obj, 0, 100))
            return -1; /* hit that breaks lance */
        return 1;      /* successful joust */
    }
    return 0; /* no joust bonus; revert to ordinary attack */
}

/* send in a demon pet for the hero; exercise wisdom */

export function demonpet()
{
     let i;
     let pm;
     let dtmp;

    C.pline("Some hell-p has arrived!");
    i = !(C.rngSource(2140, 38), C.rn2(6)) ? C.ndemon(C.u.ualign.type) : C.NON_PM;
    pm = i != C.NON_PM ? C.mons[i] : C.gy.youmonst.data;
    if ((dtmp = C.makemon(pm, C.u.ux, C.u.uy, C.NO_MM_FLAGS)) != 0)
        C.tamedog(dtmp, 0, 0);
    C.exercise(C.A_WIS, 1);
}

export function theft_petrifies(otmp)
{
    if (C.uarmg || otmp.otyp != C.CORPSE
        || !C.touch_petrifies(C.mons[otmp.corpsenm]) || C.Stone_resistance)
        return 0;

/* no poly_when_stoned() critter has theft capability */
/* --More-- */

    /* stealing this corpse is fatal... */
    C.instapetrify(C.corpse_xname(otmp, "stolen", C.CXN_ARTICLE));
    /* apparently wasn't fatal after all... */
    return 1;
}

/*
 * Player uses theft attack against monster.
 *
 * If the target is wearing body armor, take all of its possessions;
 * otherwise, take one object.  [Is this really the behavior we want?]
 */

export function steal_it(mdef, mattk)
{
    const combat = combatFieldsFor(C);
     let otmp;
     let gold = 0;
     let ustealo;
     let minvent_ptr;
     let unwornmask;

    otmp = mdef.minvent;
    if (!otmp || (otmp.oclass == C.COIN_CLASS && !otmp.nobj))
        return; /* nothing to take */

    /* look for worn body armor */
    ustealo = 0;
    if (C.could_seduce(C.gy.youmonst, mdef, mattk) && combat.mcanmove(mdef)) {
        /* find armor, and move it to end of inventory in the process */
        minvent_ptr = C.fieldRef(mdef, "minvent");
        while ((otmp = minvent_ptr.value) != 0)
            if (otmp.owornmask & C.W_ARM) {
                if (ustealo)
                    C.panic("steal_it: multiple worn suits");
                minvent_ptr.value = otmp.nobj; /* take armor out of minvent */
                ustealo = otmp;
                ustealo.nobj = 0;
            } else {
                minvent_ptr = C.fieldRef(otmp, "nobj");
            }
        minvent_ptr.value = ustealo; /* put armor back into minvent */
    }
    gold = C.findgold(mdef.minvent);

    if (ustealo) { /* we will be taking everything */
         let heshe = C.stackAlloc(20);

        /* 5.0: this uses hero's base gender rather than nymph femininity
           but was using hardcoded pronouns She/her for target monster;
           switch to dynamic pronoun */
        if (C.gender(mdef) == C.int(C.u.mfemale)
            && C.gy.youmonst.data.mlet == C.S_NYMPH)
            C.You("charm %s.  %s gladly hands over %s%s possessions.",
                C.mon_nam(mdef), C.upstart(C.strcpy(heshe, C.mhe(mdef))),
                !gold ? "" : "most of ", C.mhis(mdef));
        else
            C.You("seduce %s and %s starts to take off %s clothes.",
                C.mon_nam(mdef), C.mhe(mdef), C.mhis(mdef));
    }

    /* prevent gold from being stolen so that steal-item isn't a superset
       of steal-gold; shuffling it out of minvent before selecting next
       item, and then back in case hero or monster dies (hero touching
       stolen c'trice corpse or monster wielding one and having gloves
       stolen) is less bookkeeping than skipping it within the loop or
       taking it out once and then trying to figure out how to put it back */
    if (gold)
        C.obj_extract_self(gold);

    while ((otmp = mdef.minvent) != 0) {
        if (gold) /* put 'mdef's gold back after remembering mdef->minvent */
            C.mpickobj(mdef, gold), gold = 0;
        if (!C.Upolyd)
            break; /* no longer have ability to steal */
        unwornmask = otmp.owornmask;
        /* this would take place when doname() formats the object for
           the hold_another_object() call, but we want to do it before
           otmp gets removed from mdef's inventory */
        if (otmp.oartifact && !C.Blind)
            C.find_artifact(otmp);
        /* take the object away from the monster */
        C.extract_from_minvent(mdef, otmp, 1, 0);
        /* special message for final item; no need to check owornmask because
         * ustealo is only set on objects with (owornmask & W_ARM) */
        if (otmp == ustealo)
            C.pline("%s finishes taking off %s suit.", C.Monnam(mdef),
                  C.mhis(mdef));
        /* give the object to the character */
        otmp = C.hold_another_object(otmp, "You snatched but dropped %s.",
                                   C.doname(otmp), "You steal: ");
        /* might have dropped otmp, and it might have broken or left level */
        if (!otmp || otmp.where != C.OBJ_INVENT)
            continue;
        if (C.callLocal(theft_petrifies, otmp))
            break; /* stop thieving even though hero survived */
        /* more take-away handling, after theft message */
        if (unwornmask & C.W_WEP) { /* stole wielded weapon */
            C.possibly_unwield(mdef, 0);
        } else if (unwornmask & C.W_ARMG) { /* stole worn gloves */
            C.mselftouch(mdef, 0, 1);
            if (C.DEADMONSTER(mdef)) /* it's now a statue */
                break; /* can't continue stealing */
        }

        if (!ustealo)
            break; /* only taking one item */

        /* take gold out of minvent before making next selection; if it
           is the only thing left, the loop will terminate and it will be
           put back below */
        if ((gold = C.findgold(mdef.minvent)) != 0)
            C.obj_extract_self(gold);
    }

    /* put gold back; won't happen if either hero or 'mdef' dies because
       gold will be back in monster's inventory at either of those times
       (so will be present in mdef's minvent for bones, or in its statue
       now if it has just been turned into one) */
    if (gold)
        C.mpickobj(mdef, gold);
}

export function mhitm_ad_rust(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.completelyrusts(pd)) { /* iron golem */
            /* note: the life-saved case is hypothetical because
               life-saving doesn't work for golems */
            C.pline("%s %s to pieces!", C.Monnam(mdef),
                  !C.mlifesaver(mdef) ? "falls" : "starts to fall");
            C.xkilled(mdef, C.XKILL_NOMSG);
            mhm.hitflags |= C.M_ATTK_DEF_DIED;
        }
        C.callLocal(erode_armor, mdef, C.ERODE_RUST);
        mhm.damage = 0; /* damageum(), int tmp */
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (combat.mcan(magr)) {
            return;
        }
        if (C.completelyrusts(pd)) {
            C.You("rust!");
            /* KMH -- this is okay with unchanging */
            C.rehumanize();
            return;
        }
        C.callLocal(erode_armor, C.gy.youmonst, C.ERODE_RUST);
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            return;
        if (C.completelyrusts(pd)) { /* PM_IRON_GOLEM */
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s %s to pieces!", C.Monnam(mdef),
                      !C.mlifesaver(mdef) ? "falls" : "starts to fall");
            C.monkilled(mdef, 0, C.AD_RUST);
            if (!C.DEADMONSTER(mdef)) {
                mhm.hitflags = C.M_ATTK_MISS;
                mhm.done = 1;
                return;
            }
            mhm.hitflags = (C.M_ATTK_DEF_DIED | (C.grow_up(magr, mdef) ? 0
                                            : C.M_ATTK_AGR_DIED));
            mhm.done = 1;
            return;
        }
        C.callLocal(erode_armor, mdef, C.ERODE_RUST);
        combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        mhm.damage = 0; /* mdamagem(), int tmp */
    }
}

export function mhitm_ad_corr(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(erode_armor, mdef, C.ERODE_CORRODE);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (combat.mcan(magr))
            return;
        C.callLocal(erode_armor, mdef, C.ERODE_CORRODE);
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            return;
        C.callLocal(erode_armor, mdef, C.ERODE_CORRODE);
        combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        mhm.damage = 0;
    }
}

export function mhitm_ad_dcay(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.completelyrots(pd)) { /* wood golem or leather golem */
            C.pline("%s %s to pieces!", C.Monnam(mdef),
                  !C.mlifesaver(mdef) ? "falls" : "starts to fall");
            C.xkilled(mdef, C.XKILL_NOMSG);
        }
        C.callLocal(erode_armor, mdef, C.ERODE_ROT);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (combat.mcan(magr))
            return;
        if (C.completelyrots(pd)) {
            C.You("rot!");
            /* KMH -- this is okay with unchanging */
            C.rehumanize();
            return;
        }
        C.callLocal(erode_armor, mdef, C.ERODE_ROT);
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            return;
        if (C.completelyrots(pd)) { /* PM_WOOD_GOLEM || PM_LEATHER_GOLEM */
            /* note: the life-saved case is hypothetical because
               life-saving doesn't work for golems */
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s %s to pieces!", C.Monnam(mdef),
                      !C.mlifesaver(mdef) ? "falls" : "starts to fall");
            C.monkilled(mdef, 0, C.AD_DCAY);
            if (!C.DEADMONSTER(mdef)) {
                mhm.done = 1;
                mhm.hitflags = C.M_ATTK_MISS;
                return;
            }
            mhm.done = 1;
            mhm.hitflags = (C.M_ATTK_DEF_DIED
                             | (C.grow_up(magr, mdef) ? 0 : C.M_ATTK_AGR_DIED));
            return;
        }
        C.callLocal(erode_armor, mdef, C.ERODE_ROT);
        combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        mhm.damage = 0;
    }
}

export function mhitm_ad_dren(magr, mattk, mdef, mhm)
{
     let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!negated && !(C.rngSource(2426, 44), C.rn2(4)))
            C.xdrainenergym(mdef, 1);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!negated && !(C.rngSource(2432, 44), C.rn2(4))) /* 25% chance */
            C.drain_en(mhm.damage, 0);
        mhm.damage = 0;
    } else {
        /* mhitm */
        if (!negated && !(C.rngSource(2437, 44), C.rn2(4)))
            C.xdrainenergym(mdef, C.boolean((Number(Boolean(C.gv.vis && C.canspotmon(mdef)
                                           && mattk.aatyp != C.AT_ENGL)))));
        mhm.damage = 0;
    }
}

export function mhitm_ad_drli(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!(C.rngSource(2451, 45), C.rn2(3)) && !(C.resists_drli(mdef) || C.defended(mdef, C.AD_DRLI))
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = (C.rngSource(2453, 45), C.d(2, 6)); /* Stormbringer uses monhp_per_lvl
                                    * (usually 1d8) */
            C.pline("%s becomes weaker!", C.Monnam(mdef));
            if (combat.mhpmax(mdef) - mhm.damage > C.int(combat.m_lev(mdef))) {
                combat.setMhpmax(mdef, combat.mhpmax(mdef) - (mhm.damage));
            } else {
                /* limit floor of mhpmax reduction to current m_lev + 1;
                   avoid increasing it if somehow already less than that */
                if (combat.mhpmax(mdef) > C.int(combat.m_lev(mdef)))
                    combat.setMhpmax(mdef, C.int(combat.m_lev(mdef)) + 1);
            }
            setMonsterHP(C, mdef, monsterHP(C, mdef) - (mhm.damage));
            /* !m_lev: level 0 monster is killed regardless of hit points
               rather than drop to level -1; note: some non-living creatures
               (golems, vortices) are subject to life-drain */
            if (C.DEADMONSTER(mdef) || !combat.m_lev(mdef)) {
                C.pline("%s %s!", C.Monnam(mdef),
                      C.nonliving(mdef.data) ? "expires" : "dies");
                C.xkilled(mdef, C.XKILL_NOMSG);
            } else
                combat.setM_lev(mdef, combat.m_lev(mdef) - 1);
            mhm.damage = 0; /* damage has already been inflicted */

            /* unlike hitting with Stormbringer, wounded hero doesn't
               heal any from the drained life */
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!(C.rngSource(2482, 45), C.rn2(3)) && !C.Drain_resistance
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)){
            C.losexp("life drainage");

            /* unlike hitting with Stormbringer, wounded attacker doesn't
               heal any from the drained life */
        }
    } else {
        /* mhitm */
        /* mhitm_ad_deth gets redirected here for Death's touch */
         let is_death = (mattk.adtyp == C.AD_DETH);

        if (is_death
            || (!(C.rngSource(2495, 45), C.rn2(3)) && !(C.resists_drli(mdef) || C.defended(mdef, C.AD_DRLI))
                && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1))) {
            if (!is_death) /* Stormbringer uses monhp_per_lvl (1d8) */
                mhm.damage = (C.rngSource(2498, 45), C.d(2, 6));
            if (C.gv.vis && C.canspotmon(mdef))
                C.pline_mon(mdef, "%s becomes weaker!", C.Monnam(mdef));
            if (combat.mhpmax(mdef) - mhm.damage > C.int(combat.m_lev(mdef))) {
                combat.setMhpmax(mdef, combat.mhpmax(mdef) - (mhm.damage));
            } else {
                /* limit floor of mhpmax reduction to current m_lev + 1;
                   avoid increasing it if somehow already less than that */
                if (combat.mhpmax(mdef) > C.int(combat.m_lev(mdef)))
                    combat.setMhpmax(mdef, C.int(combat.m_lev(mdef)) + 1);
            }
            if (combat.m_lev(mdef) == 0) /* automatic kill if drained past level 0 */
                mhm.damage = monsterHP(C, mdef);
            else
                combat.setM_lev(mdef, combat.m_lev(mdef) - 1);

            /* unlike hitting with Stormbringer, wounded attacker doesn't
               heal any from the drained life */
        }
    }
}

export function mhitm_ad_fire(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;
    const orig_dmg = mhm.damage; /* damage coming into the function */

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (!C.Blind)
            C.pline("%s is %s!", C.Monnam(mdef), C.on_fire(pd, mattk));
        if (C.completelyburns(pd)) { /* paper golem or straw golem */
            if (!C.Blind)
                /* note: the life-saved case is hypothetical because
                   life-saving doesn't work for golems */
                C.pline("%s %s!", C.Monnam(mdef),
                      !C.mlifesaver(mdef) ? "burns completely"
                                        : "is totally engulfed in flames");
            else
                C.You("smell burning%s.",
                    (pd == C.mons[C.PM_PAPER_GOLEM]) ? " paper"
                      : (pd == C.mons[C.PM_STRAW_GOLEM]) ? " straw" : "");
            C.xkilled(mdef, C.XKILL_NOMSG | C.XKILL_NOCORPSE);
            mhm.damage = 0;
            return;
            /* Don't return yet; keep hp<1 and mhm.damage=0 for pet msg */
        }
        if (C.resists_fire(mdef) || C.defended(mdef, C.AD_FIRE)) {
            if (!C.Blind)
                C.pline_The("fire doesn't heat %s!", C.mon_nam(mdef));
            C.golemeffects(mdef, C.AD_FIRE, mhm.damage);
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_FIRE, orig_dmg);
        C.ignite_items(mdef.minvent);
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            C.pline("You're %s!", C.on_fire(pd, mattk));
            if (C.completelyburns(pd)) { /* paper or straw golem */
                C.You("go up in flames!");
                C.monstunseesu(C.M_SEEN_FIRE);
                /* KMH -- this is okay with unchanging */
                C.rehumanize();
                return;
            } else if (C.Fire_resistance) {
                C.pline_The("fire doesn't feel hot!");
                C.monstseesu(C.M_SEEN_FIRE);
                mhm.damage = 0;
            } else {
                C.monstunseesu(C.M_SEEN_FIRE);
            }
            if (C.int(combat.m_lev(magr)) > (C.rngSource(2579, 46), C.rn2(20))) {
                C.destroy_items(C.gy.youmonst, C.AD_FIRE, orig_dmg);
                C.ignite_items(C.gi.invent);
            }
            C.burn_away_slime();
        } else {
            mhm.damage = 0;
        }
    } else {
        /* mhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (C.gv.vis && C.canseemon(mdef))
            C.pline_mon(mdef, "%s is %s!", C.Monnam(mdef), C.on_fire(pd, mattk));
        if (C.completelyburns(pd)) { /* paper golem or straw golem */
            /* note: the life-saved case is hypothetical because
               life-saving doesn't work for golems */
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s %s!", C.Monnam(mdef),
                      !C.mlifesaver(mdef) ? "burns completely"
                                        : "is totally engulfed in flames");
            C.monkilled(mdef, 0, C.AD_FIRE);
            if (!C.DEADMONSTER(mdef)) {
                mhm.hitflags = C.M_ATTK_MISS;
                mhm.done = 1;
                return;
            }
            mhm.hitflags = (C.M_ATTK_DEF_DIED
                             | (C.grow_up(magr, mdef) ? 0 : C.M_ATTK_AGR_DIED));
            mhm.done = 1;
            return;
        }
        if (C.resists_fire(mdef) || C.defended(mdef, C.AD_FIRE)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_The("fire doesn't seem to burn %s!", C.mon_nam(mdef));
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            C.golemeffects(mdef, C.AD_FIRE, mhm.damage);
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_FIRE, orig_dmg);
        C.ignite_items(mdef.minvent);
    }
}

export function mhitm_ad_cold(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    const orig_dmg = mhm.damage;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (!C.Blind)
            C.pline("%s is covered in frost!", C.Monnam(mdef));
        if (C.resists_cold(mdef) || C.defended(mdef, C.AD_COLD)) {
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            if (!C.Blind)
                C.pline_The("frost doesn't chill %s!", C.mon_nam(mdef));
            C.golemeffects(mdef, C.AD_COLD, mhm.damage);
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_COLD, orig_dmg);
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            C.pline("You're covered in frost!");
            if (C.Cold_resistance) {
                C.pline_The("frost doesn't seem cold!");
                C.monstseesu(C.M_SEEN_COLD);
                mhm.damage = 0;
            } else {
                C.monstunseesu(C.M_SEEN_COLD);
            }
            if (C.int(combat.m_lev(magr)) > (C.rngSource(2660, 47), C.rn2(20)))
                C.destroy_items(C.gy.youmonst, C.AD_COLD, orig_dmg);
        } else
            mhm.damage = 0;
    } else {
        /* mhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (C.gv.vis && C.canseemon(mdef))
            C.pline_mon(mdef, "%s is covered in frost!", C.Monnam(mdef));
        if (C.resists_cold(mdef) || C.defended(mdef, C.AD_COLD)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_The("frost doesn't seem to chill %s!", C.mon_nam(mdef));
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            C.golemeffects(mdef, C.AD_COLD, mhm.damage);
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_COLD, orig_dmg);
    }
}

export function mhitm_ad_elec(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    const orig_dmg = mhm.damage;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (!C.Blind)
            C.pline("%s is zapped!", C.Monnam(mdef));
        if (C.resists_elec(mdef) || C.defended(mdef, C.AD_ELEC)) {
            if (!C.Blind)
                C.pline_The("zap doesn't shock %s!", C.mon_nam(mdef));
            C.golemeffects(mdef, C.AD_ELEC, mhm.damage);
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_ELEC, orig_dmg);
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            C.You("get zapped!");
            if (C.Shock_resistance) {
                C.pline_The("zap doesn't shock you!");
                C.monstseesu(C.M_SEEN_ELEC);
                mhm.damage = 0;
            } else {
                C.monstunseesu(C.M_SEEN_ELEC);
            }
            if (C.int(combat.m_lev(magr)) > (C.rngSource(2718, 48), C.rn2(20)))
                C.destroy_items(C.gy.youmonst, C.AD_ELEC, orig_dmg);
        } else
            mhm.damage = 0;
    } else {
        /* mhitm */
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            mhm.damage = 0;
            return;
        }
        if (C.gv.vis && C.canseemon(mdef))
            C.pline_mon(mdef, "%s gets zapped!", C.Monnam(mdef));
        if (C.resists_elec(mdef) || C.defended(mdef, C.AD_ELEC)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_The("zap doesn't shock %s!", C.mon_nam(mdef));
            C.shieldeff(monsterX(C, mdef), monsterY(C, mdef));
            C.golemeffects(mdef, C.AD_ELEC, mhm.damage);
            mhm.damage = 0;
        }
        mhm.damage += C.destroy_items(mdef, C.AD_ELEC, orig_dmg);
    }
}

export function mhitm_ad_acid(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.resists_acid(mdef) || C.defended(mdef, C.AD_ACID))
            mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!combat.mcan(magr) && !(C.rngSource(2753, 49), C.rn2(3)))
            if (C.Acid_resistance) {
                C.pline("You're covered in %s, but it seems harmless.",
                      C.hliquid("acid"));
                C.monstseesu(C.M_SEEN_ACID);
                mhm.damage = 0;
            } else {
                C.pline("You're covered in %s!  It burns!", C.hliquid("acid"));
                C.exercise(C.A_STR, 0);
                C.monstunseesu(C.M_SEEN_ACID);
            }
        else
            mhm.damage = 0;
    } else {
        /* mhitm */
        if (combat.mcan(magr)) {
            mhm.damage = 0;
            return;
        }
        if (C.resists_acid(mdef) || C.defended(mdef, C.AD_ACID)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline("%s is covered in %s, but it seems harmless.",
                      C.Monnam(mdef), C.hliquid("acid"));
            mhm.damage = 0;
        } else if (C.gv.vis && C.canseemon(mdef)) {
            C.pline_mon(mdef, "%s is covered in %s!", C.Monnam(mdef), C.hliquid("acid"));
            C.pline("It burns %s!", C.mon_nam(mdef));
        }
        if (!(C.rngSource(2781, 49), C.rn2(30)))
            C.callLocal(erode_armor, mdef, C.ERODE_CORRODE);
        if (!(C.rngSource(2783, 49), C.rn2(6)))
            C.acid_damage(C.MON_WEP(mdef));
    }
}

/* steal gold */

export function mhitm_ad_sgld(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pa = magr.data;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
         let mongold = C.findgold(mdef.minvent);

        if (mongold) {
            C.obj_extract_self(mongold);
            if (C.merge_choice(C.gi.invent, mongold)
                    || C.inv_cnt(0) < C.invlet_basic) {
                C.addinv(mongold);
                C.Your("purse feels heavier.");
            } else {
                C.You("grab %s's gold, but find no room in your knapsack.",
                    C.mon_nam(mdef));
                C.dropy(mongold);
            }
        }
        C.exercise(C.A_DEX, 1);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (pd.mlet == pa.mlet)
            return;
        if (!combat.mcan(magr))
            C.stealgold(magr);
    } else {
        /* mhitm */
         let buf = C.stackAlloc(256);

        mhm.damage = 0;
        if (combat.mcan(magr))
            return;
        /* technically incorrect; no check for stealing gold from
         * between mdef's feet...
         */
        {
             let gold = C.findgold(mdef.minvent);

            if (!gold)
                return;
            C.obj_extract_self(gold);
            C.add_to_minv(magr, gold);
        }
        combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        C.Strcpy(buf, C.Monnam(magr));
        if (C.gv.vis && C.canseemon(mdef)) {
            C.pline("%s steals some gold from %s.", buf, C.mon_nam(mdef));
        }
        if (!C.tele_restrict(magr)) {
             let couldspot = C.canspotmon(magr);

            mhm.hitflags = C.M_ATTK_AGR_DONE;
            C.rloc(magr, C.RLOC_NOMSG);
            /* TODO: use RLOC_MSG instead? */
            if (C.gv.vis && couldspot && !C.canspotmon(magr))
                C.pline("%s suddenly disappears!", buf);
        }
    }
}

export function mhitm_ad_tlpt(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (mhm.damage <= 0)
            mhm.damage = 1;
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            C.pline("%s is not affected.", C.Monnam(mdef));
        } else {
             let nambuf = C.stackAlloc(256);
             let u_saw_mon = (Number(Boolean(C.canseemon(mdef) || C.engulfing_u(mdef))));

            /* record the name before losing sight of monster */
            C.Strcpy(nambuf, C.Monnam(mdef));
            if (C.u_teleport_mon(mdef, 0) && u_saw_mon
                && !(C.canseemon(mdef) || C.engulfing_u(mdef)))
                C.pline("%s suddenly disappears!", nambuf);
            if (mhm.damage >= monsterHP(C, mdef)) { /* see hitmu(mhitu.c) */
                if (monsterHP(C, mdef) == 1)
                    combat.setMhp(mdef, combat.mhp(mdef) + 1);
                mhm.damage = monsterHP(C, mdef) - 1;
            }
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
         let tmphp;

        C.hitmsg(magr, mattk);
        if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0)) {
            C.You("are not affected.");
        } else {
            if (C.flags.verbose)
                C.Your("position suddenly seems %suncertain!",
                     (C.Teleport_control && !C.Stunned && !C.unconscious()) ? ""
                     : "very ");
            C.tele();
            /* As of 3.6.2:  make sure damage isn't fatal; previously, it
               was possible to be teleported and then drop dead at
               the destination when QM's 1d4 damage gets applied below;
               even though that wasn't "wrong", it seemed strange,
               particularly if the teleportation had been controlled
               [applying the damage first and not teleporting if fatal
               is another alternative but it has its own complications] */
            if ((C.Half_physical_damage ? C.div((mhm.damage - 1) , 2) : mhm.damage)
                >= (tmphp = (C.Upolyd ? C.u.mh : C.u.uhp))) {
                mhm.damage = tmphp - 1;
                if (C.Half_physical_damage)
                    mhm.damage *= 2; /* doesn't actually increase damage;
                                       * we only get here if half the
                                       * original damage would have
                                       * been fatal, so double reduced
                                       * damage will be less than original */
                if (mhm.damage < 1) { /* implies (tmphp <= 1) */
                    mhm.damage = 1;
                    /* this might increase current HP beyond maximum HP but it
                       will be immediately reduced by caller, so that should
                       be indistinguishable from zero damage; we don't drop
                       damage all the way to zero because that inhibits any
                       passive counterattack if poly'd hero has one */
                    if (C.Upolyd && C.u.mh == 1)
                        ++C.u.mh;
                    else if (!C.Upolyd && C.u.uhp == 1)
                        ++C.u.uhp;
                    /* [don't set context.botl here] */
                }
            }
        }
    } else {
        /* mhitm */
        if (combat.mcan(magr) || mhm.damage >= monsterHP(C, mdef) || C.tele_restrict(mdef)) {
            ; /* no negation message */
        } else if (C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            if (C.gv.vis)
                C.pline_mon(mdef, "%s is not affected.", C.Monnam(mdef));
        } else {
             let mdef_Monnam = C.stackAlloc(256);
             let wasseen = C.canspotmon(mdef);

            /* save the name before monster teleports, otherwise
               we'll get "it" in the suddenly disappears message */
            if (C.gv.vis && wasseen)
                C.Strcpy(mdef_Monnam, C.Monnam(mdef));
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
            C.rloc(mdef, C.RLOC_NOMSG);
            /* TODO: use RLOC_MSG instead? */
            if (C.gv.vis && wasseen && !C.canspotmon(mdef) && mdef != C.u.usteed)
                C.pline("%s suddenly disappears!", mdef_Monnam);
            if (mhm.damage >= monsterHP(C, mdef)) { /* see hitmu(mhitu.c) */
                if (monsterHP(C, mdef) == 1)
                    combat.setMhp(mdef, combat.mhp(mdef) + 1);
                mhm.damage = monsterHP(C, mdef) - 1;
            }
        }
    }
}

/* attacker *//* magr's attack *//* defender */
export function mhitm_ad_blnd(magr, mattk, mdef, mhm)
/* optional for monster vs monster */
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.can_blnd(magr, mdef, mattk.aatyp, 0)) {
            if (!C.Blind && combat.mcansee(mdef))
                C.pline("%s is blinded.", C.Monnam(mdef));
            combat.setMcansee(mdef, 0);
            mhm.damage += combat.mblinded(mdef);
            if (mhm.damage > 127)
                mhm.damage = 127;
            combat.setMblinded(mdef, mhm.damage);
        }
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        if (C.can_blnd(magr, mdef, mattk.aatyp, 0)) {
            if (!C.Blind)
                C.pline("%s blinds you!", C.Monnam(magr));
            C.make_blinded(C.long(C.BlindedTimeout) + C.long(mhm.damage), 0);
            if (!C.Blind) /* => Eyes of the Overworld */
                C.Your1(C.vision_clears);
        }
        mhm.damage = 0;
    } else {
        /* mhitm */
        if (C.can_blnd(magr, mdef, mattk.aatyp, 0)) {
             let buf = C.stackAlloc(256);
             let rnd_tmp;

            if (C.gv.vis && combat.mcansee(mdef) && C.canspotmon(mdef)) {
                /* feedback for becoming blinded is given if observed
                   telepathically (canspotmon suffices) but additional
                   info about archon's glow is only given if seen */
                C.Snprintf("mhitm_ad_blnd", 2996, buf, 256, "%s is blinded", C.Monnam(mdef));
                if (mdef.data == C.mons[C.PM_ARCHON] && C.canseemon(mdef))
                    C.Snprintf("mhitm_ad_blnd", 2999, C.eos(buf), C.long(256) - C.strlen(buf),
                             " by %s radiance", C.s_suffix(C.mon_nam(magr)));
                C.pline("%s.", buf);
            }
            rnd_tmp = (C.rngSource(3002, 52), C.d(C.int(mattk.damn), C.int(mattk.damd)));
            if ((rnd_tmp += combat.mblinded(mdef)) > 127)
                rnd_tmp = 127;
            combat.setMblinded(mdef, rnd_tmp);
            combat.setMcansee(mdef, 0);
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        }
        if (mhm)
            mhm.damage = 0;
    }
}

export function mhitm_ad_curs(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pa = magr.data;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (C.night() && !(C.rngSource(3024, 53), C.rn2(10)) && !combat.mcan(mdef)) {
            if (pd == C.mons[C.PM_CLAY_GOLEM]) {
                if (!C.Blind)
                    C.pline("Some writing vanishes from %s head!",
                          C.s_suffix(C.mon_nam(mdef)));
                C.xkilled(mdef, C.XKILL_NOMSG);
                /* Don't return yet; keep hp<1 and mhm.damage=0 for pet msg */
            } else {
                combat.setMcan(mdef, 1);
                C.You("chuckle.");
            }
        }
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!C.night() && pa == C.mons[C.PM_GREMLIN])
            return;
        if (!combat.mcan(magr) && !(C.rngSource(3042, 53), C.rn2(10))) {
            if (!C.Deaf) {
                ;
                if (C.Blind) {
                    C.You_hear("laughter.");
                } else {
                    C.pline_mon(magr, "%s chuckles.", C.Monnam(magr));
                }
            }
            if (C.u.umonnum == C.PM_CLAY_GOLEM) {
                C.pline("Some writing vanishes from your head!");
                /* KMH -- this is okay with unchanging */
                C.rehumanize();
                return;
            }
            C.mon_give_prop(magr, C.attrcurse());
        }
    } else {
        /* mhitm */
        if (!C.night() && (pa == C.mons[C.PM_GREMLIN]))
            return;
        if (!combat.mcan(magr) && !(C.rngSource(3063, 53), C.rn2(10))) {
            combat.setMcan(mdef, 1); /* cancelled regardless of lifesave */
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
            if (C.is_were(pd) && pd.mlet != C.S_HUMAN)
                C.were_change(mdef);
            if (pd == C.mons[C.PM_CLAY_GOLEM]) {
                if (C.gv.vis && C.canseemon(mdef)) {
                    C.pline("Some writing vanishes from %s head!",
                          C.s_suffix(C.mon_nam(mdef)));
                    C.pline_mon(mdef, "%s is destroyed!", C.Monnam(mdef));
                }
                C.mondied(mdef);
                if (!C.DEADMONSTER(mdef)) {
                    mhm.hitflags = C.M_ATTK_MISS;
                    mhm.done = 1;
                    return;
                } else if (combat.mtame(mdef) && !C.gv.vis) {
                    C.You(brief_feeling, "strangely sad");
                }
                mhm.hitflags = (C.M_ATTK_DEF_DIED
                                 | (C.grow_up(magr, mdef) ? 0
                                    : C.M_ATTK_AGR_DIED));
                mhm.done = 1;
                return;
            }
            if (!C.Deaf) {
                if (!C.gv.vis)
                    C.You_hear("laughter.");
                else if (C.canseemon(magr))
                    C.pline_mon(magr, "%s chuckles.", C.Monnam(magr));
            }
        }
    }
}

/* Helper for mhitm_ad_drst(), containing some code that is also called from
 * mhitm_ad_phys (for poisoned weapons) and shouldn't be subject to magic
 * cancellation or a 1/8 chance roll.
 * In this specific case, the "mhitm" in the name ACTUALLY means just that -
 * this should be called only for monster versus monster situations. */

export function mhitm_really_poison(magr, mattk, mdef, mhm)
{
    if (C.gv.vis && C.canspotmon(magr))
        C.pline("%s %s was poisoned!", C.s_suffix(C.Monnam(magr)),
              C.mpoisons_subj(magr, mattk));
    if (C.resists_poison(mdef)) {
        if (C.gv.vis && C.canspotmon(mdef) && C.canspotmon(magr))
            C.pline_The("poison doesn't seem to affect %s.",
                        C.mon_nam(mdef));
    } else {
        mhm.damage += (C.rngSource(3115, 54), (C.rn2(10) + (6)));
        if (mhm.damage >= monsterHP(C, mdef) && C.gv.vis && C.canspotmon(mdef))
            C.pline_The("poison was deadly...");
    }
}

export function mhitm_ad_drst(magr, mattk, mdef, mhm)
{
     let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);
     let pa = magr.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!negated && !(C.rngSource(3131, 55), C.rn2(8))) {
            C.Your("%s was poisoned!", C.mpoisons_subj(magr, mattk));
            if (C.resists_poison(mdef)) {
                C.pline_The("poison doesn't seem to affect %s.", C.mon_nam(mdef));
            } else {
                if (!(C.rngSource(3136, 55), C.rn2(10))) {
                    C.Your("poison was deadly...");
                    mhm.damage = monsterHP(C, mdef);
                } else
                    mhm.damage += (C.rngSource(3140, 55), (C.rn2(10) + (6)));
            }
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
         let ptmp = C.A_STR;  /* A_STR == 0 */
         let buf = C.stackAlloc(256);

        switch (mattk.adtyp) {
        case C.AD_DRST: ptmp = C.A_STR; break;
        case C.AD_DRDX: ptmp = C.A_DEX; break;
        case C.AD_DRCO: ptmp = C.A_CON; break;
        }
        C.hitmsg(magr, mattk);
        if (!negated && !(C.rngSource(3154, 55), C.rn2(8))) {
            C.Sprintf(buf, "%s %s", C.s_suffix(C.Monnam(magr)),
                    C.mpoisons_subj(magr, mattk));
            C.poisoned(buf, ptmp, C.pmname(pa, C.Mgender(magr)), 30, 0);
        }
    } else {
        /* mhitm */
        if (!negated && !(C.rngSource(3161, 55), C.rn2(8))) {
            C.callLocal(mhitm_really_poison, magr, mattk, mdef, mhm);
        }
    }
}

export function mhitm_ad_drin(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;
     let amu;
     let lifsav;

    /*
     * Mind flayers have multiple AD_DRIN attacks (3 for plain mind flayer,
     * 5 for master mind flayer).  If one of those kills the target, skip
     * the others (for rest of attacker's current move).  To check whether
     * hero has been killed, we check mortality counter.  For a monster,
     * we check whether it was wearing an amulet of life-saving before the
     * attack and no longer wearing any amulet after the attack.
     */

    if (magr == C.gy.youmonst) {
        /* uhitm */
         let helmet;

        if (C.gn.notonhead || !C.has_head(pd)) {
            C.pline("%s doesn't seem harmed.", C.Monnam(mdef));
            /* hero should skip remaining AT_TENT+AD_DRIN attacks
               because they'll be just as harmless as this one (and also
               to reduce verbosity) */
            C.gs.skipdrin = 1;
            mhm.damage = 0;
            if (!C.Unchanging && pd == C.mons[C.PM_GREEN_SLIME]) {
                if (!C.Slimed) {
                    C.You("suck in some slime and don't feel very well.");
                    C.make_slimed(10n, 0);
                }
            }
            return;
        }
        if (C.callLocal(m_slips_free, mdef, mattk))
            return;

        if ((helmet = C.which_armor(mdef, C.W_ARMH)) != 0 && (C.rngSource(3207, 56), C.rn2(8))) {
            C.pline("%s %s blocks your attack to %s head.",
                  C.s_suffix(C.Monnam(mdef)), C.helm_simple_name(helmet),
                  C.mhis(mdef));
            return;
        }
        amu = C.which_armor(mdef, C.W_AMUL);
        lifsav = Number(Boolean(amu && amu.otyp == C.AMULET_OF_LIFE_SAVING));

        C.eat_brains(C.gy.youmonst, mdef, 1, C.fieldRef(mhm, "damage"));

        /* skip further AD_DRIN if amulet of life-saving got used up */
        if (lifsav && !C.which_armor(mdef, C.W_AMUL))
            C.gs.skipdrin = 1;

    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (C.defends(C.AD_DRIN, C.uwep) || !C.has_head(pd)) {
            C.You("don't seem harmed.");
            /* attacker should skip remaining AT_TENT+AD_DRIN attacks */
            C.gs.skipdrin = 1;
            /* Not clear what to do for green slimes */
            return;
        }
        if (C.u_slip_free(magr, mattk))
            return;

        if (C.uarmh && (C.rngSource(3235, 56), C.rn2(8))) {
            /* not body_part(HEAD) */
            C.Your("%s blocks the attack to your head.",
                 C.helm_simple_name(C.uarmh));
            return;
        }
        /* negative armor class doesn't reduce this damage */
        if (C.Half_physical_damage)
            mhm.damage = C.div((mhm.damage + 1) , 2);
        C.mdamageu(magr, mhm.damage);
        mhm.damage = 0; /* don't inflict a second dose below */

        if (!C.uarmh || C.uarmh.otyp != C.DUNCE_CAP) {
             let oldmort = C.u.umortality;
             let mhitu = C.eat_brains(magr, mdef, 1, 0);

            /* skip further AD_DRIN if hero's number of deaths went up */
            if (C.u.umortality > oldmort)
                C.gs.skipdrin = 1;
            /* eat_brains() will miss if target is mindless (won't
               happen here--hero is considered to retain his mind
               regardless of current shape) or is noncorporeal
               (can't happen here--no one can poly into a ghost
               or shade) so this check for missing is academic */
            if (mhitu == C.M_ATTK_MISS)
                return;
        }
        /* adjattrib gives dunce cap message when appropriate */
        C.adjattrib(C.A_INT, -(C.rngSource(3263, 56), C.rnd(2)), 0);
        if (!(C.rngSource(3264, 56), C.rn2(5))) {
            C.losespells();
            C.gs.skipdrin = 1;
        }
        if (!(C.rngSource(3268, 56), C.rn2(5))) {
            C.drain_weapon_skill((C.rngSource(3269, 56), C.rnd(2)));
            C.gs.skipdrin = 1;
        }
    } else {
        /* mhitm */
         let buf = C.stackAlloc(256);

        if (C.gn.notonhead || !C.has_head(pd)) {
            if (C.gv.vis && C.canspotmon(mdef))
                C.pline_mon(mdef, "%s doesn't seem harmed.", C.Monnam(mdef));
            /* Not clear what to do for green slimes */
            mhm.damage = 0;
            /* don't bother with additional DRIN attacks since they wouldn't
               be able to hit target on head either */
            C.gs.skipdrin = 1; /* affects mattackm()'s attack loop */
            return;
        }
        if ((combat.misc_worn_check(mdef) & C.W_ARMH) && (C.rngSource(3286, 56), C.rn2(8))) {
            if (C.gv.vis && C.canspotmon(magr) && C.canseemon(mdef)) {
                C.Strcpy(buf, C.s_suffix(C.Monnam(mdef)));
                C.pline("%s helmet blocks %s attack to %s head.", buf,
                      C.s_suffix(C.mon_nam(magr)), C.mhis(mdef));
            }
            return;
        }
        amu = C.which_armor(mdef, C.W_AMUL);
        lifsav = Number(Boolean(amu && amu.otyp == C.AMULET_OF_LIFE_SAVING));

        mhm.hitflags = C.eat_brains(magr, mdef, C.gv.vis, C.fieldRef(mhm, "damage"));

        /* skip further AD_DRIN if amulet of life-saving got used up */
        if (lifsav && !C.which_armor(mdef, C.W_AMUL))
            C.gs.skipdrin = 1;
    }
}

export function mhitm_ad_stck(magr, mattk, mdef, mhm)
{
     let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);
     let pd = mdef.data;
     let barbs = (magr.data == C.mons[C.PM_BARBED_DEVIL]);

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!negated && !C.sticks(pd) && C.m_next2u(mdef)) {
            C.set_ustuck(mdef); /* it's now stuck to you */
            if (barbs)
                C.Your("barbs stick to %s!", C.y_monnam(mdef));
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!negated && !C.u.ustuck && !C.sticks(pd)) {
            C.set_ustuck(magr);
            if (barbs)
                C.pline("The barbs stick to you!");
        }
    } else {
        /* mhitm */
        if (negated)
            mhm.damage = 0;
    }
}

export function mhitm_ad_wrap(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;
     let pa = magr.data;
     let coil = Number(Boolean(C.slithy(pa) && (pa.mlet == C.S_SNAKE || pa.mlet == C.S_NAGA)));

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!C.sticks(pd)) {
             let tailmiss = !C.gn.notonhead;

            if (!C.u.ustuck && !tailmiss && !(C.rngSource(3349, 58), C.rn2(10))) {
                if (C.callLocal(m_slips_free, mdef, mattk)) {
                    mhm.damage = 0;
                } else {
                    C.You("%s yourself around %s!",
                        coil ? "coil" : "swing", C.mon_nam(mdef));
                    C.set_ustuck(mdef);
                }
            } else if (C.u.ustuck == mdef && !tailmiss) {
                /* Monsters don't wear amulets of magical breathing */
                if (C.is_pool(C.u.ux, C.u.uy) && !C.cant_drown(pd)) {
                    C.You("drown %s...", C.mon_nam(mdef));
                    mhm.damage = monsterHP(C, mdef);
                } else if (mattk.aatyp == C.AT_HUGS)
                    C.pline("%s is being crushed.", C.Monnam(mdef));
            } else {
                mhm.damage = 0;
                if (C.flags.verbose) {
                    if (coil && !tailmiss)
                        C.You("brush against %s.", C.mon_nam(mdef));
                    else
                        C.You("brush against %s %s.", C.s_suffix(C.mon_nam(mdef)),
                            tailmiss ? "tail" : C.mbodypart(mdef, C.LEG));
                }
            }
        } else
            mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        if ((!combat.mcan(magr) || C.u.ustuck == magr) && !C.sticks(pd)) {
            if (!C.u.ustuck && !(C.rngSource(3379, 58), C.rn2(10))) {
                if (C.u_slip_free(magr, mattk)) {
                    mhm.damage = 0;
                } else {
                    C.set_ustuck(magr); /* before message, for botl update */
                    C.urgent_pline("%s %s itself around you!",
                                 C.Some_Monnam(magr),
                                 coil ? "coils" : "swings");
                }
            } else if (C.u.ustuck == magr) {
                if (C.is_pool(monsterX(C, magr), monsterY(C, magr)) && !C.Swimming && !C.Amphibious
                    && !C.Breathless) {
                     let moat = Number(Boolean((C.levl[monsterX(C, magr)][monsterY(C, magr)].typ != C.POOL)
                                   && !C.is_waterwall(monsterX(C, magr), monsterY(C, magr))
                                   && !C.Is_medusa_level(C.u.uz)
                                   && !C.Is_waterlevel(C.u.uz)));

                    C.urgent_pline("%s drowns you...", C.Monnam(magr));
                    C.svk.killer.format = C.KILLED_BY_AN;
                    C.Sprintf(C.svk.killer.name, "%s by %s",
                            moat ? "moat" : "pool of water",
                            C.an(C.pmname(magr.data, C.Mgender(magr))));
                    C.done(C.DROWNING);
                } else if (mattk.aatyp == C.AT_HUGS) {
                    C.You("are being crushed.");
                }
            } else {
                mhm.damage = 0;
                if (C.flags.verbose) {
                    if (coil)
                        C.pline_mon(magr, "%s brushes against you.",
                                  C.Monnam(magr));
                    else
                        C.pline_mon(magr, "%s brushes against your %s.",
                                  C.Monnam(magr), C.body_part(C.LEG));
                }
            }
        } else
            mhm.damage = 0;
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            mhm.damage = 0;

        if (!mhm.damage && (C.canseemon(magr) || C.canseemon(mdef))) {
            C.pline("%s brushes against %s.",
                  C.Some_Monnam(magr), C.some_mon_nam(mdef));
        }
    }
}

export function mhitm_ad_plys(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!(C.rngSource(3437, 59), C.rn2(3)) && mhm.damage < monsterHP(C, mdef)
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            if (!C.Blind)
                C.pline("%s is frozen by you!", C.Monnam(mdef));
            C.paralyze_monst(mdef, (C.rngSource(3441, 59), C.rnd(10)));
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (C.gm.multi >= 0 && !(C.rngSource(3446, 59), C.rn2(3))
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            if (C.Free_action) {
                C.You("momentarily stiffen.");
            } else {
                if (C.Blind)
                    C.You("are frozen!");
                else
                    C.You("are frozen by %s!", C.mon_nam(magr));
                C.gn.nomovemsg = C.You_can_move_again;
                C.nomul(-(C.rngSource(3456, 59), C.rnd(10)));
                /* set gm.multi_reason;
                   3.6.x used "paralyzed by a monster"; be more specific */
                C.callLocal(dynamic_multi_reason, magr, "paralyzed", 0);
                C.exercise(C.A_DEX, 0);
            }
        }
    } else {
        /* mhitm */
        if (combat.mcanmove(mdef) && !(C.rngSource(3465, 59), C.rn2(3))
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            if (C.gv.vis && C.canspotmon(mdef)) {
                 let buf = C.stackAlloc(256);

                C.Strcpy(buf, C.Monnam(mdef));
                C.pline("%s is frozen by %s.", buf, C.mon_nam(magr));
            }
            C.paralyze_monst(mdef, (C.rngSource(3473, 59), C.rnd(10)));
        }
    }
}

export function mhitm_ad_slee(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!combat.msleeping(mdef) && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0)
            && C.sleep_monst(mdef, (C.rngSource(3487, 60), C.rnd(10)), -1)) {
            if (!C.Blind)
                C.pline("%s is put to sleep by you!", C.Monnam(mdef));
            C.slept_monst(mdef);
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (C.gm.multi >= 0 && !(C.rngSource(3495, 60), C.rn2(5))
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            if (C.Sleep_resistance) {
                C.monstseesu(C.M_SEEN_SLEEP);
                return;
            }
            C.monstunseesu(C.M_SEEN_SLEEP);
            C.fall_asleep(-(C.rngSource(3502, 60), C.rnd(10)), 1);
            if (C.Blind)
                C.You("are put to sleep!");
            else
                C.You("are put to sleep by %s!", C.mon_nam(magr));
        }
    } else {
        /* mhitm */
        if (!combat.msleeping(mdef) && C.sleep_monst(mdef, (C.rngSource(3510, 60), C.rnd(10)), -1)
            && C.sleep_monst(mdef, (C.rngSource(3511, 60), C.rnd(10)), -1)) {
            if (C.gv.vis && C.canspotmon(mdef)) {
                 let buf = C.stackAlloc(256);

                C.Strcpy(buf, C.Monnam(mdef));
                C.pline("%s is put to sleep by %s.", buf, C.mon_nam(magr));
            }
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
            C.slept_monst(mdef);
        }
    }
}

/* slime */

export function mhitm_ad_slim(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (negated)
            return; /* physical damage only */
        if (!(C.rngSource(3537, 61), C.rn2(4)) && !C.slimeproof(pd)) {
            if (!C.munslime(mdef, 1) && !C.DEADMONSTER(mdef)) {
                /* this assumes newcham() won't fail; since hero has
                   a slime attack, green slimes haven't been geno'd */
                C.You("turn %s into slime.", C.mon_nam(mdef));
                if (C.newcham(mdef, C.mons[C.PM_GREEN_SLIME], C.NO_NC_FLAGS))
                    pd = mdef.data;
            }
            /* munslime attempt could have been fatal */
            if (C.DEADMONSTER(mdef)) {
                mhm.hitflags = C.M_ATTK_DEF_DIED; /* skip death message */
                mhm.done = 1;
                return;
            }
            mhm.damage = 0;
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (negated) {
            if (!combat.mcan(magr))
                C.You("escape harm.");
            return;
        }
        if (C.flaming(pd)) {
            C.pline_The("slime burns away!");
            mhm.damage = 0;
        } else if (C.Unchanging || C.noncorporeal(pd)
                   || pd == C.mons[C.PM_GREEN_SLIME]) {
            C.You("are unaffected.");
            mhm.damage = 0;
        } else if (!C.Slimed) {
            C.You("don't feel very well.");
            C.make_slimed(10n, 0);
            C.delayed_killer(C.SLIMED, C.KILLED_BY_AN,
                           C.pmname(magr.data, C.Mgender(magr)));
        } else
            C.pline("Yuck!");
    } else {
        /* mhitm */
        if (negated)
            return; /* physical damage only */
        if (!(C.rngSource(3579, 61), C.rn2(4)) && !C.slimeproof(pd)) {
            if (!C.munslime(mdef, 0) && !C.DEADMONSTER(mdef)) {
                 let ncflags = C.NO_NC_FLAGS;

                if (C.gv.vis && C.canseemon(mdef))
                    ncflags |= C.NC_SHOW_MSG;
                if (C.newcham(mdef, C.mons[C.PM_GREEN_SLIME], ncflags))
                    pd = mdef.data;
                combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
                mhm.hitflags = C.M_ATTK_HIT;
            }
            /* munslime attempt could have been fatal,
               potentially to multiple monsters (SCR_FIRE) */
            if (C.DEADMONSTER(magr))
                mhm.hitflags |= C.M_ATTK_AGR_DIED;
            if (C.DEADMONSTER(mdef))
                mhm.hitflags |= C.M_ATTK_DEF_DIED;
            mhm.damage = 0;
        }
    }
    C.nhUse(pd);
}

export function mhitm_ad_ench(magr, mattk, mdef, mhm)
{
    if (magr == C.gy.youmonst) {
        /* uhitm */
        /* there's no msomearmor() function, so just do damage */
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
         let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);

        C.hitmsg(magr, mattk);
        /* uncancelled is sufficient enough; please
           don't make this attack less frequent */
        if (!negated) {
             let obj = C.some_armor(mdef);

            if (!obj) {
                /* some rings are susceptible;
                   amulets and blindfolds aren't (at present) */
                switch ((C.rngSource(3624, 62), C.rn2(5))) {
                case 0:
                    break;
                case 1:
                    obj = C.uright;
                    break;
                case 2:
                    obj = C.uleft;
                    break;
                case 3:
                    obj = C.uamul;
                    break;
                case 4:
                    obj = C.ublindf;
                    break;
                }
            }
            if (obj && C.drain_item(obj, 0)) {
                C.pline("%s less effective.", C.Yobjnam2(obj, "seem"));
            }
        }
    } else {
        /* mhitm */
        /* there's no msomearmor() function, so just do damage */
    }
}

export function mhitm_ad_slow(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let negated = C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0);

    if (C.defended(mdef, C.AD_SLOW))
        return;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!negated && combat.mspeed(mdef) != C.MSLOW) {
             let oldspeed = combat.mspeed(mdef);

            C.mon_adjust_speed(mdef, -1, 0);
            if (combat.mspeed(mdef) != oldspeed && C.canseemon(mdef))
                C.pline("%s slows down.", C.Monnam(mdef));
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!negated && C.HFast && !(C.rngSource(3674, 63), C.rn2(4)))
            C.u_slow_down();
    } else {
        /* mhitm */
        if (!negated && combat.mspeed(mdef) != C.MSLOW) {
             let oldspeed = combat.mspeed(mdef);

            C.mon_adjust_speed(mdef, -1, 0);
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
            if (combat.mspeed(mdef) != oldspeed && C.gv.vis && C.canspotmon(mdef))
                C.pline_mon(mdef, "%s slows down.", C.Monnam(mdef));
        }
    }
}

export function mhitm_ad_conf(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!combat.mconf(mdef)) {
            if (C.canseemon(mdef))
                C.pline("%s looks confused.", C.Monnam(mdef));
            combat.setMconf(mdef, 1);
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!combat.mcan(magr) && !(C.rngSource(3704, 64), C.rn2(4)) && !combat.mspec_used(magr)) {
            combat.setMspec_used(magr, combat.mspec_used(magr) + (mhm.damage + (C.rngSource(3705, 64), C.rn2(6))));
            if (C.Confusion)
                C.You("are getting even more confused.");
            else
                C.You("are getting confused.");
            C.make_confused(C.HConfusion + C.long(mhm.damage), 0);
        }
        mhm.damage = 0;
    } else {
        /* mhitm */
        /* Since confusing another monster doesn't have a real time
         * limit, setting spec_used would not really be right (though
         * we still should check for it).
         */
        if (!combat.mcan(magr) && !combat.mconf(mdef) && !combat.mspec_used(magr)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s looks confused.", C.Monnam(mdef));
            combat.setMconf(mdef, 1);
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        }
    }
}

export function mhitm_ad_poly(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let negated = (Number(Boolean(C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 0)
                       || combat.mspec_used(magr))));

    if (magr == C.gy.youmonst) {
        /* uhitm */
        /* require weaponless attack in order to honor AD_POLY */
        if (!C.uwep && mhm.damage < monsterHP(C, mdef)) {
            if (negated) {
                /* assume that you can tell by touch if blinded */
                C.pline("%s is not transformed.", C.Monnam(mdef));
            } else {
                mhm.damage = C.mon_poly(C.gy.youmonst, mdef, mhm.damage);
                if (C.DEADMONSTER(mdef))
                    mhm.hitflags |= C.M_ATTK_DEF_DIED;
                mhm.hitflags |= C.M_ATTK_HIT;
                mhm.done = 1;
            }
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if ((C.Half_physical_damage ? Math.trunc(C.div((mhm.damage + 1) , 2)) : mhm.damage) < (C.Upolyd ? C.u.mh : C.u.uhp)) {
            if (negated) {
                if (combat.mcan(magr))
                    C.You("aren't transformed.");
            } else {
                mhm.damage = C.mon_poly(magr, C.gy.youmonst, mhm.damage);
                mhm.hitflags |= C.M_ATTK_HIT;
                mhm.done = 1;
            }
        }
    } else {
        /* mhitm */
        if (mhm.damage < monsterHP(C, mdef) && !negated) {
            mhm.damage = C.mon_poly(magr, mdef, mhm.damage);
            if (C.DEADMONSTER(mdef))
                mhm.hitflags |= C.M_ATTK_DEF_DIED;
            mhm.hitflags |= C.M_ATTK_HIT;
            mhm.done = 1;
        }
    }
}

export function mhitm_ad_famn(magr, mattk, mdef, mhm)
{
    let mhitm_famn_target = 0;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm; hero can't polymorph into anything with this attack
           so this won't happen; if it could, it would be the same as
           the mhitm case except for messaging */
        mhitm_famn_target = 1;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.pline_mon(magr, "%s reaches out, and your body shrivels.",
                  C.Monnam(magr));
        C.exercise(C.A_CON, 0);
        if (!C.is_fainted())
            C.morehungry((C.rngSource(3795, 66), (C.rn2(40) + (40))));
        /* plus the normal damage */
    } else {
        mhitm_famn_target = 1;
    }
    if (mhitm_famn_target) {
        /* mhitm; it's possible for Famine to hit another monster;
           if target is something that doesn't eat, it won't be harmed;
           otherwise, just inflict the normal damage */
        if (!(C.carnivorous(pd) || C.herbivorous(pd) || C.metallivorous(pd)))
            mhm.damage = 0;
        }
}

export function mhitm_ad_pest(magr, mattk, mdef, mhm)
{
    let mhitm_pest_target = 0;
    const alt_attk = C.localRecord("struct attack");
     let pa = magr.data;

    if (magr == C.gy.youmonst) {
        /* uhitm; hero can't polymorph into anything with this attack
           so this won't happen; if it could, it would be the same as
           the mhitm case except for messaging */
        mhitm_pest_target = 1;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.pline_mon(magr, "%s reaches out, and you feel fever and chills.",
                  C.Monnam(magr));
        C.diseasemu(pa);
        /* plus the normal damage */
    } else {
        mhitm_pest_target = 1;
    }
    if (mhitm_pest_target) {
        /* mhitm; it's possible for Pestilence to hit another monster;
           treat it the same as an attack for AD_DISE damage */
        C.copyRecord(alt_attk, mattk);
        alt_attk.adtyp = C.AD_DISE;
        C.callLocal(mhitm_ad_dise, magr, alt_attk, mdef, mhm);
        }
}

export function mhitm_ad_deth(magr, mattk, mdef, mhm)
{
    let mhitm_deth_target = 0;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm; hero can't polymorph into anything with this attack
           so this won't happen; if it could, it would be the same as
           the mhitm case except for messaging */
        mhitm_deth_target = 1;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.pline_mon(magr, "%s reaches out with its deadly touch.", C.Monnam(magr));
        if (C.is_undead(pd)) {
            /* still does some damage */
            mhm.damage = C.div((mhm.damage + 1) , 2);
            C.pline("Was that the touch of death?");
            return;
        }
        switch ((C.rngSource(3858, 68), C.rn2(20))) {
        case 19:
        case 18:
        case 17:
            if (!C.Antimagic) {
                C.touch_of_death(magr);
                mhm.damage = 0;
                return;
            }

            /*FALLTHRU*/
        default: /* case 16: ... case 5: */
            C.You_feel("your life force draining away...");
            mhm.permdmg = 1; /* actual damage done by caller */
            return;
        case 4:
        case 3:
        case 2:
        case 1:
        case 0:
            if (C.Antimagic)
                C.shieldeff(C.u.ux, C.u.uy);
            C.pline("Lucky for you, it didn't work!");
            mhm.damage = 0;
            return;
        }
    } else {
        mhitm_deth_target = 1;
    }
    if (mhitm_deth_target) {
        /* mhitm; it's possible for Death to hit another monster;
           if target is undead, it will take some damage but less than an
           undead hero would; otherwise, just inflict the normal damage */
        if (C.is_undead(pd) && mhm.damage > 1)
            mhm.damage = (C.rngSource(3890, 68), C.rnd(C.div(mhm.damage , 2)));
        /* simulate Death's touch with drain life attack */
        C.callLocal(mhitm_ad_drli, magr, mattk, mdef, mhm);
        }
}

export function mhitm_ad_halu(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        mhm.damage = 0;
    } else {
        /* mhitm */
        if (!combat.mcan(magr) && C.haseyes(pd) && combat.mcansee(mdef)) {
            if (C.gv.vis && C.canseemon(mdef))
                C.pline_mon(mdef, "%s looks %sconfused.", C.Monnam(mdef),
                      combat.mconf(mdef) ? "more " : "");
            combat.setMconf(mdef, 1);
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
        }
        mhm.damage = 0;
    }
}

export function do_stone_u(mtmp)
{
    if (!C.Stoned && !C.Stone_resistance
        && !(C.poly_when_stoned(C.gy.youmonst.data)
             && C.polymon(C.PM_STONE_GOLEM))) {
         let kformat = C.KILLED_BY_AN;
         let kname = C.pmname(mtmp.data, C.Mgender(mtmp));

        if (mtmp.data.geno & C.G_UNIQ) {
            if (!C.type_is_pname(mtmp.data))
                kname = C.the(kname);
            kformat = C.KILLED_BY;
        }
        C.make_stoned(5n, 0, kformat, kname);
        return 1;
        /* done_in_by(mtmp, STONING); */
    }
    return 0;
}

export function do_stone_mon(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    /* may die from the acid if it eats a stone-curing corpse */
    let post_stone_target = 1;
    post_stone_dispatch: {
    if (C.munstone(mdef, 0))
        break post_stone_dispatch;
    if (C.poly_when_stoned(pd)) {
        C.mon_to_stone(mdef);
        mhm.damage = 0;
        return;
    }
    if (!C.resists_ston(mdef)) {
        if (C.gv.vis && C.canseemon(mdef))
            C.pline_mon(mdef, "%s turns to stone!", C.Monnam(mdef));
        C.monstone(mdef);
    } else { post_stone_target = 0; }
    }
    if (post_stone_target) {
        if (!C.DEADMONSTER(mdef)) {
            mhm.hitflags = C.M_ATTK_MISS;
            mhm.done = 1;
            return;
        } else if (combat.mtame(mdef) && !C.gv.vis) {
            C.You(brief_feeling, "peculiarly sad");
        }
        mhm.hitflags = (C.M_ATTK_DEF_DIED
                         | (C.grow_up(magr, mdef) ? 0 : C.M_ATTK_AGR_DIED));
        mhm.done = 1;
        return;
        }
    mhm.damage = (mattk.adtyp == C.AD_STON ? 0 : 1);
}

export function mhitm_ad_phys(magr, mattk, mdef, mhm)
{
     let pa = magr.data;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (pd == C.mons[C.PM_SHADE]) {
            mhm.damage = 0;
            if (!mhm.specialdmg)
                C.impossible("bad shade attack function flow?");
        }
        mhm.damage += mhm.specialdmg;

        if (mattk.aatyp == C.AT_WEAP) {
            /* hmonas() uses known_hitum() to deal physical damage,
               then also damageum() for non-AD_PHYS; don't inflict
               extra physical damage for unusual damage types */
            mhm.damage = 0;
        } else if (mattk.aatyp == C.AT_KICK
                   || mattk.aatyp == C.AT_CLAW
                   || mattk.aatyp == C.AT_TUCH
                   || mattk.aatyp == C.AT_HUGS) {
            if (C.thick_skinned(pd))
                mhm.damage = (mattk.aatyp == C.AT_KICK) ? 0
                              : C.div((mhm.damage + 1) , 2);
            /* add ring(s) of increase damage */
            if (C.u.udaminc > 0) {
                /* applies even if damage was 0 */
                mhm.damage += C.u.udaminc;
            } else if (mhm.damage > 0) {
                /* ring(s) might be negative; avoid converting
                   0 to non-0 or positive to non-positive */
                mhm.damage += C.u.udaminc;
                if (mhm.damage < 1)
                    mhm.damage = 1;
            }
        }
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        if (mattk.aatyp == C.AT_HUGS && !C.sticks(pd)) {
            if (!C.u.ustuck && (C.rngSource(4024, 72), C.rn2(2))) {
                if (C.u_slip_free(magr, mattk)) {
                    mhm.damage = 0;
                    mhm.hitflags |= C.M_ATTK_MISS;
                } else {
                    C.set_ustuck(magr);
                    C.pline_mon(magr, "%s grabs you!", C.Monnam(magr));
                    mhm.hitflags |= C.M_ATTK_HIT;
                }
            } else if (C.u.ustuck == magr) {
                C.exercise(C.A_STR, 0);
                C.You("are being %s.",
                    (pa == C.mons[C.PM_ROPE_GOLEM]) ? "choked" : "crushed");
            }
        } else { /* hand to hand weapon */
             let otmp = C.MON_WEP(magr);

            if (mattk.aatyp == C.AT_WEAP && otmp) {
                 let marmg;
                 let tmp;
                 let was_poisoned = (Number(Boolean(otmp.opoisoned
                                        || C.permapoisoned(otmp))));

                if (otmp.otyp == C.CORPSE
                    && C.touch_petrifies(C.mons[otmp.corpsenm])) {
                    mhm.damage = 1;
                    C.pline_mon(magr, "%s hits you with the %s corpse.",
                              C.Monnam(magr),
                              C.mons[otmp.corpsenm].pmnames[C.NEUTRAL]);
                    if (!C.Stoned) {
                        if (C.callLocal(do_stone_u, magr)) {
                            mhm.hitflags = C.M_ATTK_HIT;
                            mhm.done = 1;
                            return;
                        }
                    }
                }
                mhm.damage += C.dmgval(otmp, mdef);
                if ((marmg = C.which_armor(magr, C.W_ARMG)) != 0
                    && marmg.otyp == C.GAUNTLETS_OF_POWER)
                    mhm.damage += (C.rngSource(4064, 72), (C.rn2(4) + (3))); /* 3..6 */
                if (mhm.damage <= 0)
                    mhm.damage = 1;
                if (!otmp.oartifact
                    || !C.artifact_hit(magr, mdef, otmp, C.fieldRef(mhm, "damage"),
                                     C.gm.mhitu_dieroll)) {
                    C.hitmsg(magr, mattk);
                    mhm.hitflags |= C.M_ATTK_HIT;
                }
                if (!mhm.damage)
                    return;
                if (C.objects[otmp.otyp].oc_material == C.SILVER
                    && C.Hate_silver) {
                    C.pline_The("silver sears your flesh!");
                    C.exercise(C.A_CON, 0);
                }
                /* this redundancy necessary because you have
                   to take the damage _before_ being cloned;
                   need to have at least 2 hp left to split */
                tmp = mhm.damage;
                if (C.u.uac < 0)
                    tmp -= (C.rngSource(4085, 72), C.rnd(-C.u.uac));
                if (tmp < 1)
                    tmp = 1;
                if (C.Half_physical_damage)
                    tmp = C.div((tmp + 1) , 2);

                if (C.u.mh - tmp > 1
                    && (C.objects[otmp.otyp].oc_material == C.IRON
                        /* relevant 'metal' objects are scalpel and tsurugi */
                        || C.objects[otmp.otyp].oc_material == C.METAL)
                    && (C.u.umonnum == C.PM_BLACK_PUDDING
                        || C.u.umonnum == C.PM_BROWN_PUDDING)) {
                    if (tmp > 1)
                        C.exercise(C.A_STR, 0);
                    /* inflict damage now; we know it can't be fatal */
                    C.u.mh -= tmp;
                    C.disp.botl = 1;
                    mhm.damage = 0; /* don't inflict more damage below */
                    if (C.cloneu())
                        C.You("divide as %s hits you!", C.mon_nam(magr));
                }
                C.rustm(C.gy.youmonst, otmp);
                if (was_poisoned && C.gm.mhitu_dieroll <= 5) {
                     let buf = C.stackAlloc(256);

                    /* similar to mhitm_really_poison, but we don't use the
                     * exact same values, nor do we want same 1/8 chance of
                     * poison taking (use 1/4, same as in the mhitm case). */
                    C.Sprintf(buf, "%s %s", C.s_suffix(C.Monnam(magr)),
                            C.mpoisons_subj(magr, mattk));
                    /* arbitrary, but most poison sources in the game are
                     * strength-based. With hpdamchance = 10, HP damage occurs
                     * 1/2 of the time and it will hit Str rest of the time.
                     * (This is the same as poisoned ammo.) */
                    C.poisoned(buf, C.A_STR, C.pmname(magr.data, C.Mgender(magr)),
                             10, 0);
                }
            } else if (mattk.aatyp != C.AT_TUCH || mhm.damage != 0
                       || magr != C.u.ustuck) {
                C.hitmsg(magr, mattk);
                mhm.hitflags |= C.M_ATTK_HIT;
            }
        }
    } else {
        /* mhitm */
         let mwep = C.MON_WEP(magr);
         let vis = Number(Boolean(C.canseemon(magr) && C.canseemon(mdef)));

        if (mattk.aatyp != C.AT_WEAP && mattk.aatyp != C.AT_CLAW)
            mwep = 0;

        if (C.callLocal(shade_miss, magr, mdef, mwep, 0, vis)) {
            mhm.damage = 0;
        } else if (mattk.aatyp == C.AT_KICK && C.thick_skinned(pd)) {
            /* [no 'kicking boots' check needed; monsters with kick attacks
               can't wear boots and monsters that wear boots don't kick] */
            mhm.damage = 0;
        } else if (mwep) { /* non-Null 'mwep' implies AT_WEAP || AT_CLAW */
             let marmg;

            if (mwep.otyp == C.CORPSE
                && C.touch_petrifies(C.mons[mwep.corpsenm])) {
                C.callLocal(do_stone_mon, magr, mattk, mdef, mhm);
                if (mhm.done)
                    return;
            }

            mhm.damage += C.dmgval(mwep, mdef);
            if ((marmg = C.which_armor(magr, C.W_ARMG)) != 0
                && marmg.otyp == C.GAUNTLETS_OF_POWER)
                mhm.damage += (C.rngSource(4155, 72), (C.rn2(4) + (3))); /* 3..6 */
            if (mhm.damage < 1) /* is this necessary?  mhitu.c has it... */
                mhm.damage = 1;
            if (mwep.oartifact) {
                /* when magr's weapon is an artifact, caller suppressed its
                   usual 'hit' message in case artifact_hit() delivers one;
                   now we'll know and might need to deliver skipped message
                   (note: if there's no message there'll be no auxiliary
                   damage so the message here isn't coming too late) */
                if (!C.artifact_hit(magr, mdef, mwep, C.fieldRef(mhm, "damage"),
                                  mhm.dieroll)) {
                    if (C.gv.vis)
                        C.pline_mon(magr, "%s hits %s.", C.Monnam(magr),
                              C.mon_nam_too(mdef, magr));
                    mhm.hitflags |= C.M_ATTK_HIT;
                }
                /* artifact_hit updates 'tmp' but doesn't inflict any
                   damage; however, it might cause carried items to be
                   destroyed and they might do so */
                if (C.DEADMONSTER(mdef)) {
                    mhm.hitflags = (C.M_ATTK_DEF_DIED
                                     | (C.grow_up(magr, mdef) ? 0
                                        : C.M_ATTK_AGR_DIED));
                    mhm.done = 1;
                    return;
                }
            }
            if (mhm.damage)
                C.rustm(mdef, mwep);
            if ((mwep.opoisoned || C.permapoisoned(mwep)) && !(C.rngSource(4184, 72), C.rn2(4))) {
                /* 1/4 chance of weapon poison applying is the same as in
                 * uhitm and mhitu cases. But since we don't need to call
                 * any special functions or go through tangled hmon_hitmon
                 * code, we can just jump straight to the poisoning. */
                C.callLocal(mhitm_really_poison, magr, mattk, mdef, mhm);
            }
        } else if (pa == C.mons[C.PM_PURPLE_WORM] && pd == C.mons[C.PM_SHRIEKER]) {
            /* hack to enhance mm_aggression(); we don't want purple
               worm's bite attack to kill a shrieker because then it
               won't swallow the corpse; but if the target survives,
               the subsequent engulf attack should accomplish that */
            if (mhm.damage >= monsterHP(C, mdef) && monsterHP(C, mdef) > 1)
                mhm.damage = monsterHP(C, mdef) - 1;
        }
    }
}

export function mhitm_ad_ston(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!C.munstone(mdef, 1))
            C.minstapetrify(mdef, 1);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!(C.rngSource(4215, 73), C.rn2(3))) {
            if (combat.mcan(magr)) {
                if (!C.Deaf)
                    C.You_hear("a cough from %s!", C.mon_nam(magr));
            } else {
                if (C.Hallucination && !C.Blind) {
                    ;
                    C.You_hear("hissing."); /* You_hear() deals with Deaf */
                    C.pline("%s appears to be blowing you a kiss...",
                          C.Monnam(magr));
                } else if (!C.Deaf) {
                    C.You_hear("%s hissing!", C.s_suffix(C.mon_nam(magr)));
                } else if (!C.Blind) {
                    C.pline("%s seems to grimace.", C.Monnam(magr));
                }
                /*
                 * 5.0:  New moon is no longer overridden by carrying a
                 * lizard corpse.  Having the moon's impact on terrestrial
                 * activity be affected by carrying a dead critter felt
                 * silly.
                 *
                 * That behavior dated to when there were no corpse objects
                 * yet; "dead lizard" was a distinct item.  With a lizard
                 * corpse, hero can eat it to survive petrification and
                 * probably retain a partly eaten corpse for future use.
                 *
                 * Maintaining foodless conduct during a new moon might
                 * become a little harder.  Clearing out cockatrice nests
                 * during a new moon could become quite a bit harder.
                 */
                if (!(C.rngSource(4245, 73), C.rn2(10)) || C.flags.moonphase == C.NEW_MOON) {
                    if (C.callLocal(do_stone_u, magr)) {
                        mhm.hitflags = C.M_ATTK_HIT;
                        mhm.done = 1;
                        return;
                    }
                }
            }
        }
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            return;
        C.callLocal(do_stone_mon, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_ad_were(magr, mattk, mdef, mhm)
{
     let pa = magr.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!(C.rngSource(4279, 74), C.rn2(4)) && C.u.ulycn == C.NON_PM
            && !C.Protection_from_shape_changers && !C.defends(C.AD_WERE, C.uwep)
            && !C.callLocal(mhitm_mgc_atk_negated, magr, mdef, 1)) {
            C.urgent_pline("You feel feverish.");
            C.exercise(C.A_CON, 0);
            C.set_ulycn(C.monsndx(pa));
            C.retouch_equipment(2);
        }
    } else {
        /* mhitm */
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_ad_heal(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        /* a cancelled nurse is just an ordinary monster,
         * nurses don't heal those that cause petrification */
        if (combat.mcan(magr) || (C.Upolyd && C.touch_petrifies(pd))) {
            C.hitmsg(magr, mattk);
            return;
        }
        /* weapon check should match the one in sounds.c for MS_NURSE */
        if (!(C.uwep && (C.uwep.oclass == C.WEAPON_CLASS || C.is_weptool(C.uwep)))
            && !C.uarmu && !C.uarm && !C.uarmc
            && !C.uarms && !C.uarmg && !C.uarmf && !C.uarmh) {
             let goaway = 0;

            C.pline_mon(magr, "%s hits!  (I hope you don't mind.)",
                      C.Monnam(magr));
            if (C.Upolyd) {
                C.u.mh += (C.rngSource(4324, 75), C.rnd(7));
                if (!(C.rngSource(4325, 75), C.rn2(7))) {
                    /* no upper limit necessary; effect is temporary */
                    C.u.mhmax++;
                    if (!(C.rngSource(4328, 75), C.rn2(13)))
                        goaway = 1;
                }
                if (C.u.mh > C.u.mhmax)
                    C.u.mh = C.u.mhmax;
            } else {
                C.u.uhp += (C.rngSource(4334, 75), C.rnd(7));
                if (!(C.rngSource(4335, 75), C.rn2(7))) {
                    /* hard upper limit via nurse care: 25 * ulevel */
                    if (C.u.uhpmax < 5 * C.u.ulevel + (C.rngSource(4337, 75), C.d(2 * C.u.ulevel, 10))) {
                        C.u.uhpmax++;
                        if (C.u.uhpmax > C.u.uhppeak)
                            C.u.uhppeak = C.u.uhpmax;
                    }
                    if (!(C.rngSource(4342, 75), C.rn2(13)))
                        goaway = 1;
                }
                if (C.u.uhp > C.u.uhpmax)
                    C.u.uhp = C.u.uhpmax;
            }
            if (!(C.rngSource(4348, 75), C.rn2(3)))
                C.exercise(C.A_STR, 1);
            if (!(C.rngSource(4350, 75), C.rn2(3)))
                C.exercise(C.A_CON, 1);
            if (C.Sick)
                C.make_sick(0n, 0, 0, C.SICK_ALL);
            C.disp.botl = 1;
            if (goaway) {
                C.mongone(magr);
                mhm.done = 1;
                mhm.hitflags = C.M_ATTK_DEF_DIED; /* return 2??? */
                return;
            } else if (!(C.rngSource(4360, 75), C.rn2(33))) {
                if (!C.tele_restrict(magr))
                    C.rloc(magr, C.RLOC_MSG);
                C.monflee(magr, (C.rngSource(4363, 75), C.d(3, 6)), 1, 0);
                mhm.done = 1;
                mhm.hitflags = C.M_ATTK_HIT | C.M_ATTK_DEF_DIED; /* return 3??? */
                return;
            }
            mhm.damage = 0;
        } else {
            if (C.Role_if(C.PM_HEALER)) {
                if (!C.Deaf && !(C.svm.moves % C.long(5))) {
                    ;
                    C.verbalize("Doc, I can't help you unless you cooperate.");
                }
                mhm.damage = 0;
            } else
                C.hitmsg(magr, mattk);
        }
    } else {
        /* mhitm */
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_ad_stun(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        if (!C.Blind)
            C.pline("%s %s for a moment.", C.Monnam(mdef),
                  C.makeplural(C.stagger(pd, "stagger")));
        combat.setMstun(mdef, 1);
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!combat.mcan(magr) && !(C.rngSource(4406, 76), C.rn2(4))) {
            C.make_stunned((C.HStun & C.TIMEOUT) + C.long(mhm.damage), 1);
            mhm.damage /= 2;
        }
    } else {
        /* mhitm */
        if (combat.mcan(magr))
            return;
        if (C.canseemon(mdef))
            C.pline_mon(mdef, "%s %s for a moment.", C.Monnam(mdef),
                  C.makeplural(C.stagger(pd, "stagger")));
        combat.setMstun(mdef, 1);
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_ad_legs(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
         let side = (C.rngSource(4442, 77), C.rn2(2)) ? C.RIGHT_SIDE : C.LEFT_SIDE;
         let sidestr = (side == C.RIGHT_SIDE) ? "right" : "left";
         let Monst_name = C.Monnam(magr);
         let leg = C.body_part(C.LEG);

        /* This case is too obvious to ignore, but Nethack is not in
         * general very good at considering height--most short monsters
         * still _can_ attack you when you're flying or mounted.
         */
        if ((C.u.usteed || C.Levitation || C.Flying) && !C.is_flyer(magr.data)) {
            C.pline("%s tries to reach your %s %s!", Monst_name, sidestr, leg);
            mhm.damage = 0;
        } else if (combat.mcan(magr)) {
            C.pline_mon(magr, "%s nuzzles against your %s %s!", C.Monnam(magr),
                  sidestr, leg);
            mhm.damage = 0;
        } else {
            if (C.uarmf) {
                if ((C.rngSource(4459, 77), C.rn2(2)) && (C.uarmf.otyp == C.LOW_BOOTS
                               || C.uarmf.otyp == C.IRON_SHOES)) {
                    C.pline("%s pricks the exposed part of your %s %s!",
                          Monst_name, sidestr, leg);
                } else if (!(C.rngSource(4463, 77), C.rn2(5))) {
                    C.pline("%s pricks through your %s boot!", Monst_name,
                          sidestr);
                } else {
                    C.pline("%s scratches your %s boot!", Monst_name,
                          sidestr);
                    mhm.damage = 0;
                    return;
                }
            } else
                C.pline("%s pricks your %s %s!", Monst_name, sidestr, leg);

            C.set_wounded_legs(side, (C.rngSource(4475, 77), C.rnd(60 - C.ACURR(C.A_DEX))));
            C.exercise(C.A_STR, 0);
            C.exercise(C.A_DEX, 0);
        }
    } else {
        /* mhitm */
        if (combat.mcan(magr)) {
            mhm.damage = 0;
            return;
        }
        C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_ad_dgst(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        mhm.damage = 0;
    } else {
        /* mhitm */
         let num;
         let obj;

        /* eating a Rider or its corpse is fatal */
        if (C.is_rider(pd)) {
            if (C.gv.vis && C.canseemon(magr))
                C.pline_mon(magr, "%s %s!", C.Monnam(magr),
                      (pd == C.mons[C.PM_FAMINE])
                          ? "belches feebly, shrivels up and dies"
                          : (pd == C.mons[C.PM_PESTILENCE])
                                ? "coughs spasmodically and collapses"
                                : "vomits violently and drops dead");
            C.mondied(magr);
            if (!C.DEADMONSTER(magr)) {
                mhm.hitflags = C.M_ATTK_MISS; /* lifesaved */
                mhm.done = 1;
                return;
            } else if (combat.mtame(magr) && !C.gv.vis)
                C.You(brief_feeling, "queasy");
            mhm.hitflags = C.M_ATTK_AGR_DIED;
            mhm.done = 1;
            return;
        }
        if (C.flags.verbose && !C.Deaf) {
            /* Soundeffect? */
            ;
            C.verbalize("Burrrrp!");
        }
        C.wake_nearto(monsterX(C, magr), monsterY(C, magr), 2 * 2); /* Burrrrp! */
        mhm.damage = monsterHP(C, mdef);
        /* Use up amulet of life saving */
        if ((obj = C.mlifesaver(mdef)) != 0)
            C.m_useup(mdef, obj);

        /* Is a corpse for nutrition possible?  It may kill magr */
        if (!C.corpse_chance(mdef, magr, 1) || C.DEADMONSTER(magr))
            return;

        /* Pets get nutrition from swallowing monster whole.
         * No nutrition from G_NOCORPSE monster, eg, undead.
         * DGST monsters don't die from undead corpses
         */
        num = C.monsndx(pd);
        if (combat.mtame(magr) && !combat.isminion(magr)
            && !(C.svm.mvitals[num].mvflags & C.G_NOCORPSE)) {
             let virtualcorpse = C.mksobj(C.CORPSE, 0, 0);
             let nutrit;

            C.set_corpsenm(virtualcorpse, num);
            nutrit = C.dog_nutrition(magr, virtualcorpse);
            C.dealloc_obj(virtualcorpse);

            /* only 50% nutrition, 25% of normal eating time */
            if (combat.meating(magr) > 1)
                combat.setMeating(magr, C.div((combat.meating(magr) + 3) , 4));
            if (nutrit > 1)
                nutrit /= 2;
            C.EDOG(magr).hungrytime += C.long(nutrit);
        }
    }
}

export function mhitm_ad_samu(magr, mattk, mdef, mhm)
{
    if (magr == C.gy.youmonst) {
        /* uhitm */
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        /* when the Wizard or quest nemesis hits, there's a 1/20 chance
           to steal a quest artifact (any, not just the one for the hero's
           own role) or the Amulet or one of the invocation tools */
        if (!(C.rngSource(4583, 79), C.rn2(20)))
            C.stealamulet(magr);
    } else {
        /* mhitm */
        mhm.damage = 0;
    }
}

/* disease */

export function mhitm_ad_dise(magr, mattk, mdef, mhm)
{
    let mhitm_dise_target = 0;
     let pa = magr.data;
     let pd = mdef.data;

    if (magr == C.gy.youmonst) {
        /* uhitm; hero can't polymorph into anything with this attack so
           this won't happen; if it could, it would be the same as the
           mhitm case except for messaging */
        mhitm_dise_target = 1;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        C.hitmsg(magr, mattk);
        if (!C.diseasemu(pa))
            mhm.damage = 0;
    } else {
        mhitm_dise_target = 1;
    }
    if (mhitm_dise_target) {
        /* mhitm; protected monsters use the same criteria as for poly'd
           hero gaining sick resistance combined with any hero wielding a
           weapon or wearing dragon scales/mail that guards against disease */
        if (pd.mlet == C.S_FUNGUS || pd == C.mons[C.PM_GHOUL]
            || C.defended(mdef, C.AD_DISE))
            mhm.damage = 0;
        /* else does ordinary damage */
        }
}

/* seduce and also steal item */

export function mhitm_ad_sedu(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
     let pa = magr.data;

    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(steal_it, mdef, mattk);
        mhm.damage = 0;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
         let buf = C.stackAlloc(256);

        if (C.is_animal(magr.data)) {
            C.hitmsg(magr, mattk);
            if (combat.mcan(magr))
                return;
            /* Continue below */
        } else if (C.dmgtype(C.gy.youmonst.data, C.AD_SEDU)
                   /* !SYSOPT_SEDUCE: when hero is attacking and AD_SSEX
                      is disabled, it would be changed to another damage
                      type, but when defending, it remains as-is */
                   || C.dmgtype(C.gy.youmonst.data, C.AD_SSEX)) {
            C.pline_mon(magr, "%s %s.", C.Monnam(magr),
                  C.Deaf ? "says something but you can't hear it"
                  : magr.minvent
                    ? "brags about the goods some dungeon explorer provided"
                  : "makes some remarks about how difficult theft is lately");
            if (!C.tele_restrict(magr))
                C.rloc(magr, C.RLOC_MSG);
            mhm.hitflags = C.M_ATTK_AGR_DONE; /* return 3??? */
            mhm.done = 1;
            return;
        } else if (combat.mcan(magr)) {
            if (!C.Blind)
                C.pline("%s tries to %s you, but you seem %s.",
                      C.Adjmonnam(magr, "plain"),
                      C.flags.female ? "charm" : "seduce",
                      C.flags.female ? "unaffected" : "uninterested");
            if ((C.rngSource(4663, 81), C.rn2(3))) {
                if (!C.tele_restrict(magr))
                    C.rloc(magr, C.RLOC_MSG);
                mhm.hitflags = C.M_ATTK_AGR_DONE; /* return 3??? */
                mhm.done = 1;
                return;
            }
            return;
        }
        C.byte(buf + (0)).value = 0;
        switch (C.steal(magr, buf)) {
        case -1:
            mhm.hitflags = C.M_ATTK_AGR_DIED; /* return 2??? */
            mhm.done = 1;
            return;
        case 0:
            return;
        default:
            if (!C.is_animal(magr.data) && !C.tele_restrict(magr))
                C.rloc(magr, C.RLOC_MSG);
            if (C.is_animal(magr.data) && C.byte(buf).value) {
                if (C.canseemon(magr))
                    C.pline_mon(magr, "%s tries to %s away with %s.",
                              C.Monnam(magr),
                              C.locomotion(magr.data, "run"), buf);
            }
            C.monflee(magr, 0, 0, 0);
            mhm.hitflags = C.M_ATTK_AGR_DONE; /* return 3??? */
            mhm.done = 1;
            return;
        }
    } else {
        /* mhitm */
         let obj;

        if (combat.mcan(magr))
            return;
        /* find an object to steal, non-cursed if magr is tame */
        for (obj = mdef.minvent; obj; obj = obj.nobj)
            if (!combat.mtame(magr) || !obj.cursed)
                break;

        if (obj) {
             let buf = C.stackAlloc(256);
             let onambuf = C.stackAlloc(256);
             let mdefnambuf = C.stackAlloc(256);

            /* make a special x_monnam() call that never omits
               the saddle, and save it for later messages */
            C.Strcpy(mdefnambuf,
                   C.x_monnam(mdef, C.ARTICLE_THE, 0, 0, 0));

            if (C.u.usteed == mdef && obj == C.which_armor(mdef, C.W_SADDLE))
                /* "You can no longer ride <steed>." */
                C.dismount_steed(C.DISMOUNT_POLY);
            C.extract_from_minvent(mdef, obj, 1, 0);
            /* add_to_minv() might free 'obj' [if it merges] */
            if (C.gv.vis)
                C.Strcpy(onambuf, C.doname(obj));
            C.add_to_minv(magr, obj);
            C.Strcpy(buf, C.Monnam(magr));
            if (C.gv.vis && C.canseemon(mdef)) {
                C.pline("%s steals %s from %s!", buf, onambuf, mdefnambuf);
            }
            C.possibly_unwield(mdef, 0);
            combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU));
            C.mselftouch(mdef, 0, 0);
            if (C.DEADMONSTER(mdef)) {
                mhm.hitflags = (C.M_ATTK_DEF_DIED
                                 | (C.grow_up(magr, mdef) ? 0
                                    : C.M_ATTK_AGR_DIED));
                mhm.done = 1;
                return;
            }
            if (pa.mlet == C.S_NYMPH && !C.tele_restrict(magr)) {
                 let couldspot = C.canspotmon(magr);

                mhm.hitflags = C.M_ATTK_AGR_DONE;
                C.rloc(magr, C.RLOC_NOMSG);
                /* TODO: use RLOC_MSG instead? */
                if (C.gv.vis && couldspot && !C.canspotmon(magr))
                    C.pline("%s suddenly disappears!", buf);
            }
        }
        mhm.damage = 0;
    }
}

export function mhitm_ad_ssex(magr, mattk, mdef, mhm)
{
    const combat = combatFieldsFor(C);
    if (magr == C.gy.youmonst) {
        /* uhitm */
        C.callLocal(mhitm_ad_sedu, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else if (mdef == C.gy.youmonst) {
        /* mhitu */
        if (C.SYSOPT_SEDUCE) {
            if (C.could_seduce(magr, mdef, mattk) == 1 && !combat.mcan(magr))
                if (C.doseduce(magr)) {
                    mhm.hitflags = C.M_ATTK_AGR_DONE;
                    mhm.done = 1;
                    return;
                }
            return;
        }
        C.callLocal(mhitm_ad_sedu, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    } else {
        /* mhitm */
        C.callLocal(mhitm_ad_sedu, magr, mattk, mdef, mhm);
        if (mhm.done)
            return;
    }
}

export function mhitm_adtyping(magr, mattk, mdef, mhm)
{
    switch (mattk.adtyp) {
    case C.AD_STUN: C.callLocal(mhitm_ad_stun, magr, mattk, mdef, mhm); break;
    case C.AD_LEGS: C.callLocal(mhitm_ad_legs, magr, mattk, mdef, mhm); break;
    case C.AD_WERE: C.callLocal(mhitm_ad_were, magr, mattk, mdef, mhm); break;
    case C.AD_HEAL: C.callLocal(mhitm_ad_heal, magr, mattk, mdef, mhm); break;
    case C.AD_PHYS: C.callLocal(mhitm_ad_phys, magr, mattk, mdef, mhm); break;
    case C.AD_FIRE: C.callLocal(mhitm_ad_fire, magr, mattk, mdef, mhm); break;
    case C.AD_COLD: C.callLocal(mhitm_ad_cold, magr, mattk, mdef, mhm); break;
    case C.AD_ELEC: C.callLocal(mhitm_ad_elec, magr, mattk, mdef, mhm); break;
    case C.AD_ACID: C.callLocal(mhitm_ad_acid, magr, mattk, mdef, mhm); break;
    case C.AD_STON: C.callLocal(mhitm_ad_ston, magr, mattk, mdef, mhm); break;
    case C.AD_SSEX: C.callLocal(mhitm_ad_ssex, magr, mattk, mdef, mhm); break;
    case C.AD_SITM:
    case C.AD_SEDU: C.callLocal(mhitm_ad_sedu, magr, mattk, mdef, mhm); break;
    case C.AD_SGLD: C.callLocal(mhitm_ad_sgld, magr, mattk, mdef, mhm); break;
    case C.AD_TLPT: C.callLocal(mhitm_ad_tlpt, magr, mattk, mdef, mhm); break;
    case C.AD_BLND: C.callLocal(mhitm_ad_blnd, magr, mattk, mdef, mhm); break;
    case C.AD_CURS: C.callLocal(mhitm_ad_curs, magr, mattk, mdef, mhm); break;
    case C.AD_DRLI: C.callLocal(mhitm_ad_drli, magr, mattk, mdef, mhm); break;
    case C.AD_RUST: C.callLocal(mhitm_ad_rust, magr, mattk, mdef, mhm); break;
    case C.AD_CORR: C.callLocal(mhitm_ad_corr, magr, mattk, mdef, mhm); break;
    case C.AD_DCAY: C.callLocal(mhitm_ad_dcay, magr, mattk, mdef, mhm); break;
    case C.AD_DREN: C.callLocal(mhitm_ad_dren, magr, mattk, mdef, mhm); break;
    case C.AD_DRST:
    case C.AD_DRDX:
    case C.AD_DRCO: C.callLocal(mhitm_ad_drst, magr, mattk, mdef, mhm); break;
    case C.AD_DRIN: C.callLocal(mhitm_ad_drin, magr, mattk, mdef, mhm); break;
    case C.AD_STCK: C.callLocal(mhitm_ad_stck, magr, mattk, mdef, mhm); break;
    case C.AD_WRAP: C.callLocal(mhitm_ad_wrap, magr, mattk, mdef, mhm); break;
    case C.AD_PLYS: C.callLocal(mhitm_ad_plys, magr, mattk, mdef, mhm); break;
    case C.AD_SLEE: C.callLocal(mhitm_ad_slee, magr, mattk, mdef, mhm); break;
    case C.AD_SLIM: C.callLocal(mhitm_ad_slim, magr, mattk, mdef, mhm); break;
    case C.AD_ENCH: C.callLocal(mhitm_ad_ench, magr, mattk, mdef, mhm); break;
    case C.AD_SLOW: C.callLocal(mhitm_ad_slow, magr, mattk, mdef, mhm); break;
    case C.AD_CONF: C.callLocal(mhitm_ad_conf, magr, mattk, mdef, mhm); break;
    case C.AD_POLY: C.callLocal(mhitm_ad_poly, magr, mattk, mdef, mhm); break;
    case C.AD_DISE: C.callLocal(mhitm_ad_dise, magr, mattk, mdef, mhm); break;
    case C.AD_SAMU: C.callLocal(mhitm_ad_samu, magr, mattk, mdef, mhm); break;
    case C.AD_DETH: C.callLocal(mhitm_ad_deth, magr, mattk, mdef, mhm); break;
    case C.AD_PEST: C.callLocal(mhitm_ad_pest, magr, mattk, mdef, mhm); break;
    case C.AD_FAMN: C.callLocal(mhitm_ad_famn, magr, mattk, mdef, mhm); break;
    case C.AD_DGST: C.callLocal(mhitm_ad_dgst, magr, mattk, mdef, mhm); break;
    case C.AD_HALU: C.callLocal(mhitm_ad_halu, magr, mattk, mdef, mhm); break;
    default:
        mhm.damage = 0;
    }
}

/* target *//* hero's attack */
export function damageum(mdef, mattk, specialdmg)
/* blessed and/or silver bonus against various things */
{
    const combat = combatFieldsFor(C);
    const mhm = C.localRecord("struct mhitm_data");

    mhm.damage = (C.rngSource(4842, 84), C.d(C.int(mattk.damn), C.int(mattk.damd)));
    mhm.hitflags = C.M_ATTK_MISS;
    mhm.permdmg = 0;
    mhm.specialdmg = specialdmg;
    mhm.done = 0;

    if (C.is_demon(C.gy.youmonst.data) && !(C.rngSource(4848, 84), C.rn2(13)) && !C.uwep
        && C.u.umonnum != C.PM_AMOROUS_DEMON && C.u.umonnum != C.PM_BALROG) {
        C.callLocal(demonpet);
        return C.M_ATTK_MISS;
    }

    C.callLocal(mhitm_adtyping, C.gy.youmonst, mattk, mdef, mhm);

    if (mhm.done)
        return mhm.hitflags;

    combat.setMstrategy(mdef, combat.mstrategy(mdef) & (~C.STRAT_WAITFORU)); /* in case player is very fast */
    setMonsterHP(C, mdef, monsterHP(C, mdef) - (mhm.damage));
    if (C.DEADMONSTER(mdef)) {
        /* troll killed by Trollsbane won't auto-revive; FIXME? same when
           Trollsbane is wielded as primary and two-weaponing kills with
           secondary, which matches monster vs monster behavior but is
           different from the non-poly'd hero vs monster behavior */
        if (mattk.aatyp == C.AT_WEAP || mattk.aatyp == C.AT_CLAW)
            C.gm.mkcorpstat_norevive = C.troll_baned(mdef, C.uwep) ? 1 : 0;
        /* (DEADMONSTER(mdef) and !mhm.damage => already killed) */
        if (combat.mtame(mdef) && !C.cansee(monsterX(C, mdef), monsterY(C, mdef))) {
            C.You_feel("embarrassed for a moment.");
            if (mhm.damage)
                C.xkilled(mdef, C.XKILL_NOMSG);
        } else if (!C.flags.verbose) {
            C.You("destroy it!");
            if (mhm.damage)
                C.xkilled(mdef, C.XKILL_NOMSG);
        } else if (mhm.damage) {
            C.killed(mdef); /* regular "you kill <mdef>" message */
        }
        C.gm.mkcorpstat_norevive = 0;
        return C.M_ATTK_DEF_DIED;
    }
    return C.M_ATTK_HIT;
}

/* Hero, as a monster which is capable of an exploding attack mattk, is
 * exploding at a target monster mdef, or just exploding at nothing (e.g. with
 * forcefight) if mdef is null.
 */

export function explum(mdef, mattk)
{
    const combat = combatFieldsFor(C);
     let tmp = (C.rngSource(4893, 85), C.d(C.int(mattk.damn), C.int(mattk.damd)));

    switch (mattk.adtyp) {
    case C.AD_BLND:
        if (mdef && !C.resists_blnd(mdef)) {
            C.pline("%s is blinded by your flash of light!", C.Monnam(mdef));
            combat.setMblinded(mdef, ((C.int(combat.mblinded(mdef)) + tmp) < ( 127) ? (C.int(combat.mblinded(mdef)) + tmp) : ( 127)));
            combat.setMcansee(mdef, 0);
        }
        break;
    case C.AD_HALU:
        if (mdef && C.haseyes(mdef.data) && combat.mcansee(mdef)) {
            C.pline("%s is affected by your flash of light!", C.Monnam(mdef));
            combat.setMconf(mdef, 1);
        }
        break;
    case C.AD_COLD:
    case C.AD_FIRE:
    case C.AD_ELEC:
        /* See comment in mon_explodes() and in zap.c for an explanation
           of this math.  Here, the player is causing the explosion, so it
           should be in the +20 to +29 range instead of negative. */
        C.explode(C.u.ux, C.u.uy, (mattk.adtyp - 1) + 20, tmp, C.MON_EXPLODE,
                C.adtyp_to_expltype(mattk.adtyp));
        if (mdef && C.DEADMONSTER(mdef)) {
            /* Other monsters may have died too, but return this if the actual
               target died. */
            return C.M_ATTK_DEF_DIED;
        }
        break;
    default:
        break;
    }
    C.wake_nearto(C.u.ux, C.u.uy, 7 * 7); /* same radius as exploding monster */
    return C.M_ATTK_HIT;
}

export function start_engulf(mdef)
{
     let u_digest = C.digests(C.gy.youmonst.data);
     let u_enfold = C.enfolds(C.gy.youmonst.data);

    if (!C.Invisible) {
        C.map_location(C.u.ux, C.u.uy, 1);
        C.tmp_at(C.DISP_ALWAYS, C.mon_to_glyph(C.gy.youmonst, C.rn2_on_display_rng));
        C.tmp_at(monsterX(C, mdef), monsterY(C, mdef));
    }
    C.You("%s %s%s!",
        u_digest ? "swallow" : u_enfold ? "enclose" : "engulf",
        C.mon_nam(mdef), u_digest ? " whole" : "");
    C.nh_delay_output();
    C.nh_delay_output();
}

export function end_engulf()
{
    if (!C.Invisible) {
        C.tmp_at(C.DISP_END, 0);
        C.newsym(C.u.ux, C.u.uy);
    }
}

export function gulpum(mdef, mattk)
{
    const combat = combatFieldsFor(C);
    const msgbuf = C.gulpum_msgbuf; /* for gn.nomovemsg */
     let tmp;
     let dam = (C.rngSource(4962, 88), C.d(C.int(mattk.damn), C.int(mattk.damd)));
     let fatal_gulp;
     let u_digest = C.digests(C.gy.youmonst.data);
     let u_enfold = C.enfolds(C.gy.youmonst.data);
     let otmp;
     let pd = mdef.data;
     let expel_verb = u_digest ? "regurgitate"
                             : u_enfold ? "release"
                               : "expel";

    /* Not totally the same as for real monsters.  Specifically, these
     * don't take multiple moves.  (It's just too hard, for too little
     * result, to program monsters which attack from inside you, which
     * would be necessary if done accurately.)  Instead, we arbitrarily
     * kill the monster immediately for AD_DGST and we regurgitate them
     * after exactly 1 round of attack otherwise.  -KAA
     */

    if (!C.engulf_target(C.gy.youmonst, mdef))
        return C.M_ATTK_MISS;

    if (!(u_digest && C.u.uhunger >= 1500) && !C.u.uswallow) {
        if (!C.flaming(C.gy.youmonst.data)) {
            for (otmp = mdef.minvent; otmp; otmp = otmp.nobj)
                C.snuff_lit(otmp);
        }

        /* force vampire in bat, cloud, or wolf form to revert back to
           vampire form now instead of dealing with that when it dies */
        if (C.is_vampshifter(mdef)
            && C.newcham(mdef, C.mons[combat.cham(mdef)], C.NO_NC_FLAGS)) {
            C.You("%s it, then %s it.",
                u_digest ? "swallow" : u_enfold ? "enclose" : "engulf",
                expel_verb);
            if (C.canspotmon(mdef)) {
                /* Avoiding a_monnam here: if the target is named, it gives us
                   a sequence like "You bite Dracula.  You swallow it, then
                   regurgitate it.  It turns into Dracula." */
                C.pline("It turns into %s.",
                      C.x_monnam(mdef, C.ARTICLE_A, 0,
                               (C.SUPPRESS_NAME | C.SUPPRESS_IT
                                | C.SUPPRESS_INVISIBLE), 0));
            } else {
                C.map_invisible(monsterX(C, mdef), monsterY(C, mdef));
            }
            return C.M_ATTK_HIT;
        }

        /* engulfing a cockatrice or digesting a Rider or Medusa */
        fatal_gulp = Number(Boolean((C.touch_petrifies(pd) && !C.Stone_resistance)
                     || (mattk.adtyp == C.AD_DGST
                         && (C.is_rider(pd) || (pd == C.mons[C.PM_MEDUSA]
                                              && !C.Stone_resistance)))));

        if (mattk.adtyp == C.AD_DGST && (!C.Slow_digestion || fatal_gulp))
            C.eating_conducts(pd);

        if (fatal_gulp && !C.is_rider(pd)) { /* petrification */
             let kbuf = C.stackAlloc(256);
             let mnam = C.pmname(pd, C.Mgender(mdef));

            if (!C.type_is_pname(pd))
                mnam = C.an(mnam);
            C.You("%s %s.", u_digest ? "englut" : "engulf", C.mon_nam(mdef));
            C.Sprintf(kbuf, "%s %s%s",
                    u_digest ? "swallowing"
                    : u_enfold ? "enclosing"
                      : "engulfing",
                    mnam, u_digest ? " whole" : "");
            C.instapetrify(kbuf);
        } else {
            C.callLocal(start_engulf, mdef);
            switch (mattk.adtyp) {
            case C.AD_DGST:
                /* eating a Rider or its corpse is fatal */
                if (C.is_rider(pd)) {
                    C.pline("Unfortunately, digesting any of it is fatal.");
                    C.callLocal(end_engulf);
                    C.Sprintf(C.svk.killer.name, "unwisely tried to eat %s",
                            C.pmname(pd, C.Mgender(mdef)));
                    C.svk.killer.format = C.NO_KILLER_PREFIX;
                    C.done(C.DIED);
                    return C.M_ATTK_MISS; /* lifesaved */
                }

                if (C.Slow_digestion) {
                    dam = 0;
                    break;
                }

                /* Use up amulet of life saving */
                if ((otmp = C.mlifesaver(mdef)) != 0)
                    C.m_useup(mdef, otmp);

                C.newuhs(0);
                /* start_engulf() issues "you engulf <mdef>" above; this
                   used to specify XKILL_NOMSG but we need "you kill <mdef>"
                   in case we're also going to get "welcome to level N+1";
                   "you totally digest <mdef>" will be coming soon (after
                   several turns) but the level-gain message seems out of
                   order if the kill message is left implicit */
                C.gm.mswallower = C.gy.youmonst;
                C.xkilled(mdef, C.XKILL_GIVEMSG | C.XKILL_NOCORPSE);
                if (!C.DEADMONSTER(mdef)) { /* monster lifesaved */
                    C.You("hurriedly regurgitate the sizzling in your %s.",
                        C.body_part(C.STOMACH));
                } else {
                    tmp = 1 + (pd.cwt >>> 8);
                    if (C.corpse_chance(mdef, C.gy.youmonst, 1)
                        && !(C.svm.mvitals[C.monsndx(pd)].mvflags & C.G_NOCORPSE)) {
                        /* nutrition only if there can be a corpse */
                        C.u.uhunger += C.div((pd.cnutrit + 1) , 2);
                    } else {
                        tmp = 0;
                    }
                    C.Sprintf(msgbuf, "You totally digest %s.", C.mon_nam(mdef));
                    if (tmp != 0) {
                        /* setting afternmv = end_engulf is tempting,
                         * but will cause problems if the player is
                         * attacked (which uses his real location) or
                         * if his See_invisible wears off
                         */
                        C.You("digest %s.", C.mon_nam(mdef));
                        if (C.Slow_digestion)
                            tmp *= 2;
                        C.nomul(-tmp);
                        C.gm.multi_reason = "digesting something";
                        C.gn.nomovemsg = msgbuf;
                        /* possible intrinsic once totally digested */
                        C.gc.corpsenm_digested = C.monsndx(pd);
                        C.ga.afternmv = C.Finish_digestion;
                    } else
                        C.pline1(msgbuf);
                    if (pd == C.mons[C.PM_GREEN_SLIME]) {
                        C.Sprintf(msgbuf, "%s isn't sitting well with you.",
                                C.The(C.pmname(pd, C.Mgender(mdef))));
                        if (!C.Unchanging) {
                            C.make_slimed(5n, 0);
                        }
                    } else
                        C.exercise(C.A_CON, 1);
                }
                C.gm.mswallower = 0;
                C.callLocal(end_engulf);
                return C.M_ATTK_DEF_DIED;
            case C.AD_PHYS:
                if (C.gy.youmonst.data == C.mons[C.PM_FOG_CLOUD]) {
                    C.pline("%s is laden with your moisture.", C.Monnam(mdef));
                    if ((C.breathless(pd) || C.amphibious(pd)) && !C.flaming(pd)) {
                        dam = 0;
                        C.pline("%s seems unharmed.", C.Monnam(mdef));
                    }
                } else {
                    C.pline("%s is %s!", C.Monnam(mdef),
                          C.enfolds(C.gy.youmonst.data) ? "being squashed"
                            : "pummeled with your debris");
                }
                break;
            case C.AD_ACID:
                C.pline("%s is covered with your goo!", C.Monnam(mdef));
                if (C.resists_acid(mdef)) {
                    C.pline("It seems harmless to %s.", C.mon_nam(mdef));
                    dam = 0;
                }
                break;
            case C.AD_BLND:
                if (C.can_blnd(C.gy.youmonst, mdef, mattk.aatyp,
                             0)) {
                    if (combat.mcansee(mdef))
                        C.pline("%s can't see in there!", C.Monnam(mdef));
                    combat.setMcansee(mdef, 0);
                    dam += combat.mblinded(mdef);
                    if (dam > 127)
                        dam = 127;
                    combat.setMblinded(mdef, dam);
                }
                dam = 0;
                break;
            case C.AD_ELEC:
                if ((C.rngSource(5141, 88), C.rn2(2))) {
                    C.pline_The("air around %s crackles with electricity.",
                              C.mon_nam(mdef));
                    if (C.resists_elec(mdef)) {
                        C.pline("%s seems unhurt.", C.Monnam(mdef));
                        dam = 0;
                    }
                    C.golemeffects(mdef, C.int(mattk.adtyp), dam);
                } else
                    dam = 0;
                break;
            case C.AD_COLD:
                if ((C.rngSource(5153, 88), C.rn2(2))) {
                    if (C.resists_cold(mdef)) {
                        C.pline("%s seems mildly chilly.", C.Monnam(mdef));
                        dam = 0;
                    } else
                        C.pline("%s is freezing to death!", C.Monnam(mdef));
                    C.golemeffects(mdef, C.int(mattk.adtyp), dam);
                } else
                    dam = 0;
                break;
            case C.AD_FIRE:
                if ((C.rngSource(5164, 88), C.rn2(2))) {
                    if (C.resists_fire(mdef)) {
                        C.pline("%s seems mildly hot.", C.Monnam(mdef));
                        dam = 0;
                    } else
                        C.pline("%s is burning to a crisp!", C.Monnam(mdef));
                    C.golemeffects(mdef, C.int(mattk.adtyp), dam);
                } else
                    dam = 0;
                break;
            case C.AD_DREN:
                if (!(C.rngSource(5175, 88), C.rn2(4)))
                    C.xdrainenergym(mdef, 1);
                dam = 0;
                break;
            }
            C.callLocal(end_engulf);
            setMonsterHP(C, mdef, monsterHP(C, mdef) - (dam));
            if (C.DEADMONSTER(mdef)) {
                C.killed(mdef);
                if (C.DEADMONSTER(mdef)) /* not lifesaved */
                    return C.M_ATTK_DEF_DIED;
            }
            C.You("%s %s!", expel_verb, C.mon_nam(mdef));
            if ((C.Slow_digestion || C.is_animal(C.gy.youmonst.data)) && u_digest) {
                C.pline("Obviously, you didn't like %s taste.",
                      C.s_suffix(C.mon_nam(mdef)));
            }
        }
    }
    return C.M_ATTK_MISS;
}

export function missum(mdef, mattk, wouldhavehit)
{
    if (wouldhavehit) /* monk is missing due to penalty for wearing suit */
        C.Your("armor is rather cumbersome...");

    if (C.could_seduce(C.gy.youmonst, mdef, mattk))
        C.You("pretend to be friendly to %s.", C.mon_nam(mdef));
    else if (C.canspotmon(mdef) && C.flags.verbose)
        C.You("miss %s.", C.mon_nam(mdef));
    else
        C.You("miss it.");
    if (!C.helpless(mdef))
        C.wakeup(mdef, 1);
}

/* check whether equipment protects against knockback */

export function m_is_steadfast(mtmp)
{
     let is_u = (mtmp == C.gy.youmonst);
     let otmp = is_u ? C.uwep : C.MON_WEP(mtmp);

    /* must be on the ground (or in water) */
    if ((is_u ? (Number(Boolean(C.Flying || C.Levitation)))
              : (Number(Boolean(C.is_flyer(mtmp.data) || C.is_floater(mtmp.data)))))
        || C.Is_airlevel(C.u.uz) /* air or cloud */
        || (C.Is_waterlevel(C.u.uz) && !C.is_pool(C.u.ux, C.u.uy))) /* air bubble */
        return 0;

    if (C.is_art(otmp, C.ART_GIANTSLAYER))
        return 1;

    /* steadfast if carrying any loadstone (and not floating or flying);
       'is_u' test not needed here; m_carrying() is 'youmonst' aware */
    if (C.m_carrying(mtmp, C.LOADSTONE))
        return 1;
    /* when mounted and steed is target of knockback, check the rider for
       a loadstone too (Giantslayer's protection doesn't extend to steed) */
    if (C.u.usteed && mtmp == C.u.usteed && C.carrying(C.LOADSTONE))
        return 1;

    return 0;
}

/* monster hits another monster hard enough to knock it back? */
/* attacker; might be hero *//* defender; might be hero (only if magr isn't)  *//* attack type and damage info *//* modified if magr or mdef dies */
export function mhitm_knockback(magr, mdef, mattk, hitflags, weapon_used)
/* True: via weapon hit */
{
    const combat = combatFieldsFor(C);
     let magrbuf = C.stackAlloc(256);
     let mdefbuf = C.stackAlloc(256);
     let otmp;
     let knockedhow;
     let dx;
     let dy;
     let defx;
     let defy;
     let knockdistance = (C.rngSource(5258, 91), C.rn2(3)) ? 1 : 2; /* 67%: 1 step, 33%: 2 steps */
     let chance = 6; /* 1/6 chance of attack knocking back a monster */
     let u_agr = (magr == C.gy.youmonst);
     let u_def = (mdef == C.gy.youmonst);
     let was_u = 0;
     let dismount = 0;
     let wep = weapon_used ? (u_agr ? C.uwep : C.MON_WEP(magr))
                                  : 0;

    if (wep && C.is_art(wep, C.ART_OGRESMASHER))
        chance = 2;

    if ((C.rngSource(5269, 91), C.rn2(chance)))
        return 0;

    /* only certain attacks qualify for knockback */
    if (!((mattk.adtyp == C.AD_PHYS)
          && (mattk.aatyp == C.AT_CLAW
              || mattk.aatyp == C.AT_KICK
              || mattk.aatyp == C.AT_BUTT
              || mattk.aatyp == C.AT_WEAP)))
        return 0;

    /* don't knockback if attacker also wants to grab or engulf */
    if (C.attacktype(magr.data, C.AT_ENGL)
        || C.attacktype(magr.data, C.AT_HUGS)
        || C.sticks(magr.data))
        return 0;

    /* decide where the first step will place the target; not accurate
       for being knocked out of saddle but doesn't need to be; used for
       test_move() and for message before actual hurtle */
    defx = u_def ? C.u.ux : monsterX(C, mdef);
    defy = u_def ? C.u.uy : monsterY(C, mdef);
    dx = C.sgn(defx - (u_agr ? C.u.ux : monsterX(C, magr)));
    dy = C.sgn(defy - (u_agr ? C.u.uy : monsterY(C, magr)));

    /* can't move most targets into or out of a doorway diagonally */
    if (u_def) {
        if (!C.test_move(defx, defy, dx, dy, C.TEST_MOVE))
            return 0;
    } else {
        /* subset of test_move() */
        if (!C.isok(defx + dx, defy + dy))
            return 0;
        if (C.IS_DOOR(C.levl[defx][defy].typ)
            && (defx - monsterX(C, magr) && defy - monsterY(C, magr))
            && !C.doorless_door(defx, defy))
            return 0;
    }

    /* if hero is stuck to a cursed saddle, knock the steed back */
    if (u_def && C.u.usteed) {
        if ((otmp = C.which_armor(C.u.usteed, C.W_SADDLE)) != 0 && otmp.cursed) {
            mdef = C.u.usteed;
            was_u = 1;
            u_def = 0;
        } else {
            dismount = 1; /* saddle is not cursed; knock hero out of it */
        }
    }

    /* monsters must be alive */
    if ((!u_agr && C.DEADMONSTER(magr))
        || (!u_def && C.DEADMONSTER(mdef)))
        return 0;

    /* attacker must be much larger than defender */
    if (!(magr.data.msize > (mdef.data.msize + 1)))
        return 0;

    /* no knockback with a flimsy or non-blunt weapon */
    if (wep && (C.is_flimsy(wep) || !C.is_blunt_weapon(wep)))
        return 0;

    /* needs a solid physical hit */
    if (C.unsolid(magr.data))
        return 0;

    /* the attack must have hit */
    /* mon-vs-mon code path doesn't set up hitflags */
    if ((u_agr || u_def) && !(hitflags.value & C.M_ATTK_HIT))
        return 0;

    /* steadfast defender cannot be pushed around */
    if (C.callLocal(m_is_steadfast, mdef)) {
        if (u_def || (C.u.usteed && mdef == C.u.usteed)) {
            C.byte(mdefbuf + (0)).value = 0;
            if (C.u.usteed)
                C.Snprintf("mhitm_knockback", 5347, mdefbuf, 256, "and %s ",
                         C.y_monnam(C.u.usteed));
            C.You("%sdon't budge.", mdefbuf);
        } else if (C.canseemon(mdef)) {
            C.pline("%s doesn't budge.", C.Monnam(mdef));
        }
        return 0;
    }

    /* subtly vary the message text if monster won't actually move */
    knockedhow = dismount ? "out of your saddle"
                 : C.will_hurtle(mdef, defx + dx, defy + dy) ? "backward"
                   : "back";

    /* give the message */
    if (u_def || C.canseemon(mdef)) {
        C.Strcpy(magrbuf, u_agr ? "You" : C.Monnam(magr));
        C.Strcpy(mdefbuf, (u_def || was_u) ? "you" : C.y_monnam(mdef));
        if (was_u)
            C.Snprintf("mhitm_knockback", 5366, C.eos(mdefbuf), C.long(256) - C.strlen(mdefbuf),
                     " and %s", C.y_monnam(C.u.usteed));
        /*
         * uhitm: You knock the gnome back with a powerful blow!
         * mhitu: The red dragon knocks you back with a forceful blow!
         * mhitm: The fire giant knocks the gnome back with a forceful strike!
         */
        C.pline("%s %s %s %s with a %s %s!",
              magrbuf, C.vtense(magrbuf, "knock"), mdefbuf, knockedhow,
              (C.rngSource(5374, 91), C.rn2(2)) ? "forceful" : "powerful", (C.rngSource(5374, 91), C.rn2(2)) ? "blow" : "strike");
    } else if (u_agr) {
        /* hero knocks unseen foe back; noticed by touch */
        C.You_feel("%s be knocked %s!", C.some_mon_nam(mdef), knockedhow);
    }

    if (C.u.ustuck && (u_def || u_agr))
        C.unstuck(C.u.ustuck);

    /* do the actual knockback effect */
    if (u_def) {
        if (dismount) {
            /* normally u.dx,u.dy indicates the direction hero is throwing,
               zapping, &c but here it is used to pass preferred direction
               for dismount to dismount_steed (for DISMOUNT_KNOCKED only) */
            C.u.dx = dx;
            C.u.dy = dy;
            C.dismount_steed(C.DISMOUNT_KNOCKED);
        } else {
            C.hurtle(dx, dy, knockdistance, 0);
            hitflags.value |= C.M_ATTK_HIT;
        }
        C.set_apparxy(magr); /* update magr's idea of where you are */
        if (!C.Stunned && !(C.rngSource(5397, 91), C.rn2(4)))
            C.make_stunned(C.long((knockdistance + 1)), 1); /* 2 or 3 */
    } else {
        C.mhurtle(mdef, dx, dy, knockdistance);
        if (!u_agr)
            hitflags.value |= C.M_ATTK_HIT;
        if (C.DEADMONSTER(mdef)) {
            if (!was_u)
                hitflags.value |= C.M_ATTK_DEF_DIED;
        } else if (!(C.rngSource(5406, 91), C.rn2(4))) {
            combat.setMstun(mdef, 1);
            /* if steed and hero were knocked back, update attacker's idea
               of where hero is */
            if (mdef == C.u.usteed)
                C.set_apparxy(magr);
        }
    }
    if (!u_agr) {
        if (C.DEADMONSTER(magr))
            hitflags.value |= C.M_ATTK_AGR_DIED;
    }

    return 1;
}

/* attack monster as a monster; returns True if mon survives */

export function hmonas(mon)
{
    const combat = combatFieldsFor(C);
     let mattk;
     const alt_attk = C.localRecord("struct attack");
     let weapon;
     let originalweapon;
     let altwep = 0;
     let weapon_used = 0;
     let odd_claw = 1;
     let i;
     let tmp;
     let dieroll;
     const armorpenalty = C.localScalar("int", 0);
     let sum = C.localArray("int", 6);
     const dhit = C.localScalar("int", 0);
     const attknum = C.localScalar("int", 0);
     let multi_claw = 0;
     let multi_weap = 0;
     let monster_survived;

    /* not used here but umpteen mhitm_ad_xxxx() need this */
    C.gv.vis = (Number(Boolean(C.canseemon(mon) || C.m_next2u(mon))));

    /* with just one touch/claw/weapon attack, both rings matter;
       with more than one, alternate right and left when checking
       whether silver ring causes successful hit */
    for (i = 0; i < C.NATTK; i++) {
        sum[i] = C.M_ATTK_MISS;
        mattk = C.getmattk(C.gy.youmonst, mon, i, sum, alt_attk);
        if (mattk.aatyp == C.AT_WEAP)
            ++multi_weap;
        if (mattk.aatyp == C.AT_WEAP
            || mattk.aatyp == C.AT_CLAW || mattk.aatyp == C.AT_TUCH)
            ++multi_claw;
    }
    multi_claw = (multi_claw > 1); /* switch from count to yes/no */
    C.gt.twohits = 0;

    C.gs.skipdrin = 0; /* [see mattackm(mhitm.c)] */

    attack_loop: for (i = 0; i < C.NATTK; i++) {
        /* sum[i] = M_ATTK_MISS; -- now done above */

        /* target might have been knocked back so no longer in range, or an
           engulfing vampshifted fog cloud killed and reverted to vampire
           that's placed at another spot (hero occupies mon's first spot) */
        if (i > 0 && (C.m_at(C.gb.bhitpos.x, C.gb.bhitpos.y) != mon
                      || C.DEADMONSTER(mon)))
            continue;

        mattk = C.getmattk(C.gy.youmonst, mon, i, sum, alt_attk);
        if (C.gs.skipdrin && mattk.aatyp == C.AT_TENT && mattk.adtyp == C.AD_DRIN)
            continue;
        weapon = 0;
        passivedone: {
        let attack_case = mattk.aatyp;
        attack_dispatch: while (1) {
        switch (attack_case) {
        case C.AT_WEAP:
            /* if (!uwep) goto weaponless; */

            odd_claw = !odd_claw; /* see case AT_CLAW,AT_TUCH below */
            /* if we've already hit with a two-handed weapon, we don't
               get to make another weapon attack (note:  monsters who
               use weapons do not have this restriction, but they also
               never have the opportunity to use two weapons) */
            if (weapon_used && (sum[i - 1] > C.M_ATTK_MISS)
                && C.uwep && C.bimanual(C.uwep))
                continue attack_loop;
            /* Certain monsters don't use weapons when encountered as enemies,
             * but players who polymorph into them have hands or claws and
             * thus should be able to use weapons.  This shouldn't prohibit
             * the use of most special abilities, either.
             * If monster has multiple claw attacks, only one can use weapon.
             */
            weapon_used = 1;
            /* Potential problem: if the monster gets multiple weapon attacks,
             * we currently allow the player to get each of these as a weapon
             * attack.  Is this really desirable?
             */
            /* approximate two-weapon mode; known_hitum() -> hmon() -> &c
               might destroy the weapon argument, but it might also already
               be Null, and we want to track that for passive() */
            originalweapon = (altwep && C.uswapwep) ? C.globalRef("uswapwep") : C.globalRef("uwep");
            if (C.uswapwep /* set up 'altwep' flag for next iteration */
                /* only consider secondary when wielding one-handed primary */
                && C.uwep && (C.uwep.oclass == C.WEAPON_CLASS || C.is_weptool(C.uwep))
                && !C.bimanual(C.uwep)
                /* only switch if not wearing shield and not at artifact;
                   shield limitation is iffy since still get extra swings
                   if polyform has them, but it matches twoweap behavior;
                   twoweap also only allows primary to be an artifact, so
                   if alternate weapon is one, don't use it */
                && !C.uarms && !C.uswapwep.oartifact
                /* only switch to uswapwep if it's a weapon */
                && (C.uswapwep.oclass == C.WEAPON_CLASS || C.is_weptool(C.uswapwep))
                /* only switch if uswapwep is not bow, arrows, or darts */
                && !(C.is_launcher(C.uswapwep) || C.is_ammo(C.uswapwep)
                     || C.is_missile(C.uswapwep)) /* dart, shuriken, boomerang */
                /* and not two-handed and not incapable of being wielded */
                && !C.bimanual(C.uswapwep)
                && !(C.objects[C.uswapwep.otyp].oc_material == C.SILVER
                     && C.Hate_silver))
                altwep = !altwep; /* toggle for next attack */
            weapon = originalweapon.value;
            if (!weapon) /* no need to go beyond no-gloves to rings; not ...*/
                originalweapon = C.globalRef("uarmg"); /*... subject to erosion damage */

            tmp = C.callLocal(find_roll_to_hit, mon, C.AT_WEAP, weapon, attknum,
                                   armorpenalty);
            C.callLocal(mon_maybe_unparalyze, mon);
            dieroll = (C.rngSource(5521, 92), C.rnd(20));
            dhit.value = (Number(Boolean(tmp > dieroll || C.u.uswallow)));
            if (multi_weap > 1)
                ++C.gt.twohits;
            /* caller must set gb.bhitpos */
            monster_survived = C.callLocal(known_hitum, mon, weapon, dhit, tmp,
                                           armorpenalty.value, mattk, dieroll);
            /* originalweapon points to an equipment slot which might
               now be empty if the weapon was destroyed during the hit;
               passive(,weapon,...) won't call passive_obj() in that case */
            weapon = originalweapon.value; /* might receive passive erosion */
            if (!monster_survived) {
                /* enemy dead, before any special abilities used */
                sum[i] = C.M_ATTK_DEF_DIED;
                break;
            } else
                sum[i] = dhit.value ? C.M_ATTK_HIT : C.M_ATTK_MISS;
            /* might be a worm that gets cut in half; if so, early return */
            if (C.m_at(C.u.ux + C.u.dx, C.u.uy + C.u.dy) != mon) {
                i = C.NATTK; /* skip additional attacks */
                /* proceed with uswapwep->cursed check, then exit loop */
                break passivedone;
            }
            /* Do not print "You hit" message; known_hitum already did it. */
            if (dhit.value && mattk.adtyp != C.AD_SPEL && mattk.adtyp != C.AD_PHYS)
                sum[i] = C.callLocal(damageum, mon, mattk, 0);
            break;
        case C.AT_CLAW:
            if (C.uwep && !C.cantwield(C.gy.youmonst.data) && !weapon_used)
                { attack_case = C.AT_WEAP; continue attack_dispatch; }

            /*FALLTHRU*/
        case C.AT_TUCH:
            if (C.uwep && C.gy.youmonst.data.mlet == C.S_LICH && !weapon_used)
                { attack_case = C.AT_WEAP; continue attack_dispatch; }

            /*FALLTHRU*/
        case C.AT_KICK:
            if (mattk.aatyp == C.AT_KICK && C.mtrapped_in_pit(C.gy.youmonst))
                continue attack_loop;

            /*FALLTHRU*/
        case C.AT_BITE:
        case C.AT_STNG:
        case C.AT_BUTT:
        case C.AT_TENT:
        /*weaponless:*/
            tmp = C.callLocal(find_roll_to_hit, mon, mattk.aatyp, 0,
                                   attknum, armorpenalty);
            C.callLocal(mon_maybe_unparalyze, mon);
            dieroll = (C.rngSource(5571, 92), C.rnd(20));
            dhit.value = (Number(Boolean(tmp > dieroll || C.u.uswallow)));
            if (dhit.value) {
                 let compat;
                 let specialdmg;
                 const silverhit = C.localScalar("long", 0n);
                 let verb = 0; /* verb or body part */

                if (!C.u.uswallow
                    && (compat = C.could_seduce(C.gy.youmonst, mon, mattk))
                       != 0) {
                    C.You("%s %s %s.",
                        (combat.mcansee(mon) && C.haseyes(mon.data)) ? "smile at"
                                                             : "talk to",
                        C.mon_nam(mon),
                        (compat == 2) ? "engagingly" : "seductively");
                    /* doesn't anger it; no wakeup() */
                    sum[i] = C.callLocal(damageum, mon, mattk, 0);
                    break;
                }
                C.wakeup(mon, 1);

                specialdmg = 0; /* blessed and/or silver bonus */
                switch (attack_case) {
                case C.AT_CLAW:
                case C.AT_TUCH:
                    /* verb=="claws" may be overridden below */
                    verb = (mattk.aatyp == C.AT_TUCH) ? "touch" : "claws";
                    /* decide if silver-hater will be hit by silver ring(s);
                       for 'multi_claw' where attacks alternate right/left,
                       assume 'even' claw or touch attacks use dominant hand
                       or paw, 'odd' ones use non-dominant hand for ring
                       interaction; even vs odd is based on actual attacks
                       rather than on index into mon->dat->mattk[] so that
                       {bite,claw,claw} instead of {claw,claw,bite} doesn't
                       make poly'd hero mysteriously switch handedness */
                    odd_claw = !odd_claw;
                    specialdmg = C.special_dmgval(C.gy.youmonst, mon,
                                                C.W_ARMG
                                                | ((odd_claw || !multi_claw)
                                                   ? C.W_RINGL : 0n)
                                                | ((!odd_claw || !multi_claw)
                                                   ? C.W_RINGR : 0n),
                                                silverhit);
                    break;
                case C.AT_TENT:
                    /* assumes mind flayer's tentacles-on-head rather
                       than sea monster's tentacle-as-arm */
                    verb = "tentacles";
                    break;
                case C.AT_KICK:
                    verb = "kick";
                    specialdmg = C.special_dmgval(C.gy.youmonst, mon, C.W_ARMF,
                                                silverhit);
                    break;
                case C.AT_BUTT:
                    verb = "head butt"; /* mbodypart(mon,HEAD)=="head" */
                    /* hypothetical; if any form with a head-butt attack
                       could wear a helmet, it would hit shades when
                       wearing a blessed (or silver) one */
                    specialdmg = C.special_dmgval(C.gy.youmonst, mon, C.W_ARMH,
                                                silverhit);
                    break;
                case C.AT_BITE:
                    verb = "bite";
                    break;
                case C.AT_STNG:
                    verb = "sting";
                    break;
                default:
                    verb = "hit";
                    break;
                }
                if (mon.data == C.mons[C.PM_SHADE] && !specialdmg) {
                    if (!C.strcmp(verb, "hit")
                        || (mattk.aatyp == C.AT_CLAW && C.humanoid(mon.data)))
                        verb = "attack";
                    C.Your("%s %s harmlessly through %s.",
                         verb, C.vtense(verb, "pass"), C.mon_nam(mon));
                } else {
                    /* either not a shade or no special silver/blessed damage,
                       other unsolid monsters are immune to AT_TUCH+AD_WRAP */
                    if (C.failed_grab(C.gy.youmonst, mon, mattk))
                        break; /* miss; message already given */

                    if (mattk.aatyp == C.AT_TENT) {
                        C.Your("tentacles suck %s.", C.mon_nam(mon));
                    } else {
                        if (mattk.aatyp == C.AT_CLAW)
                            verb = "hit"; /* not "claws" */
                        C.You("%s %s.", verb, C.mon_nam(mon));
                        if (silverhit.value && C.flags.verbose)
                            C.silver_sears(C.gy.youmonst, mon, silverhit.value);
                    }
                    sum[i] = C.callLocal(damageum, mon, mattk, specialdmg);
                }
            } else { /* !dhit */
                C.callLocal(missum, mon, mattk, (tmp + armorpenalty.value > dieroll));
            }
            break;

        case C.AT_HUGS: {
             let specialdmg;
             const silverhit = C.localScalar("long", 0n);
             let byhand = C.hug_throttles(C.mons[C.u.umonnum]);/* rope golem */ let unconcerned = (Number(Boolean(byhand
                 && !C.can_be_strangled(mon))));

            if (C.sticks(mon.data) || C.u.uswallow || C.gn.notonhead
                || (byhand && (C.uwep || !C.has_head(mon.data)))) {
                /* can't hold a holder due to subsequent ambiguity over
                   who is holding whom; can't hug engulfer from inside;
                   can't hug a worm tail (would immobilize entire worm!);
                   byhand: can't choke something that lacks a head;
                   not allowed to make a choking hug if wielding a weapon
                   (but might have grabbed w/o weapon, then wielded one,
                   and may even be attacking a different monster now) */
                if (byhand && C.uwep && C.u.ustuck
                    && !(C.sticks(C.u.ustuck.data) || C.u.uswallow))
                    C.uunstick();
                continue attack_loop; /* not 'break'; bypass passive counter-attack */
            }
            /* automatic if prev two attacks succeed, or if
               already grabbed in a previous attack */
            dhit.value = 1;
            C.wakeup(mon, 1);
            /* choking hug/throttling grab uses hands (gloves or rings);
               normal hug uses outermost of cloak/suit/shirt */
            specialdmg = C.special_dmgval(C.gy.youmonst, mon,
                                        byhand ? (C.W_ARMG | C.W_RINGL | C.W_RINGR)
                                               : (C.W_ARMC | C.W_ARM | C.W_ARMU),
                                        silverhit);
            if (unconcerned) {
                /* strangling something which can't be strangled */
                if (mattk != alt_attk) {
                    C.copyRecord(alt_attk, mattk);
                    mattk = alt_attk;
                }
                /* change damage to 1d1; not strangling but still
                   doing [minimal] physical damage to victim's body */
                mattk.damn = mattk.damd = 1;
                /* don't give 'unconcerned' feedback if there is extra damage
                   or if it is nearly destroyed or if creature doesn't have
                   the mental ability to be concerned in the first place */
                if (specialdmg || C.mindless(mon.data)
                    || monsterHP(C, mon) <= 1 + ((C.u.udaminc) > ( 1) ? (C.u.udaminc) : ( 1)))
                    unconcerned = 0;
            }
            if (mon.data == C.mons[C.PM_SHADE]) {
                 let verb = byhand ? "grasp" : "hug";

                /* hugging a shade; successful if blessed outermost armor
                   for normal hug, or blessed gloves or silver ring(s) for
                   choking hug; deals damage but never grabs hold */
                if (specialdmg) {
                    C.You("%s %s%s", verb, C.mon_nam(mon), C.exclam(specialdmg));
                    if (silverhit.value && C.flags.verbose)
                        C.silver_sears(C.gy.youmonst, mon, silverhit.value);
                    sum[i] = C.callLocal(damageum, mon, mattk, specialdmg);
                } else {
                    C.Your("%s passes harmlessly through %s.",
                         verb, C.mon_nam(mon));
                }
                break;
            }
            /* can't grab unsolid creatures (checked after shade handling) */
            if (C.failed_grab(C.gy.youmonst, mon, mattk))
                break;
            /* hug attack against ordinary foe */
            if (mon == C.u.ustuck) {
                C.pline("%s is being %s%s.", C.Monnam(mon),
                      byhand ? "throttled" : "crushed",
                      /* extra feedback for non-breather being choked */
                      unconcerned ? " but doesn't seem concerned" : "");
                if (silverhit.value && C.flags.verbose)
                    C.silver_sears(C.gy.youmonst, mon, silverhit.value);
                sum[i] = C.callLocal(damageum, mon, mattk, specialdmg);
            } else if (i >= 2 && (sum[i - 1] > C.M_ATTK_MISS)
                       && (sum[i - 2] > C.M_ATTK_MISS)) {
                /* in case we're hugging a new target while already
                   holding something else; yields feedback
                   "<u.ustuck> is no longer in your clutches" */
                if (C.u.ustuck && C.u.ustuck != mon)
                    C.uunstick();
                C.You("grab %s!", C.mon_nam(mon));
                C.set_ustuck(mon);
                if (silverhit.value && C.flags.verbose)
                    C.silver_sears(C.gy.youmonst, mon, silverhit.value);
                sum[i] = C.callLocal(damageum, mon, mattk, specialdmg);
            }
            break; /* AT_HUGS */
        }

        case C.AT_EXPL: /* automatic hit if next to */
            dhit.value = -1;
            C.wakeup(mon, 1);
            C.You("explode!");
            sum[i] = C.callLocal(explum, mon, mattk);
            break;

        case C.AT_ENGL:
            tmp = C.callLocal(find_roll_to_hit, mon, mattk.aatyp, 0,
                                   attknum, armorpenalty);
            C.callLocal(mon_maybe_unparalyze, mon);
            if ((dhit.value = (tmp > (C.rngSource(5773, 92), C.rnd(20 + i))))) {
                C.wakeup(mon, 1);
                /* can't engulf unsolid creatures */
                if (mon.data == C.mons[C.PM_SHADE]) {
                    /* no specialdmg check needed */
                    C.Your("attempt to surround %s is harmless.", C.mon_nam(mon));
                } else if (C.failed_grab(C.gy.youmonst, mon, mattk)) {
                    ; /* non-shade miss; message already given */
                } else {
                    sum[i] = C.callLocal(gulpum, mon, mattk);
                    if (sum[i] == C.M_ATTK_DEF_DIED
                        && (mon.data.mlet == C.S_ZOMBIE
                            || mon.data.mlet == C.S_MUMMY)
                        && (C.rngSource(5786, 92), C.rn2(5)) && !C.Sick_resistance) {
                        C.You_feel("%ssick.", (C.Sick) ? "very " : "");
                        C.mdamageu(mon, (C.rngSource(5788, 92), C.rnd(8)));
                    }
                }
            } else {
                C.callLocal(missum, mon, mattk, 0);
            }
            break;

        case C.AT_MAGC:
            /* No check for uwep; if wielding nothing we want to
             * do the normal 1-2 points bare hand damage...
             */
            if ((C.gy.youmonst.data.mlet == C.S_KOBOLD
                 || C.gy.youmonst.data.mlet == C.S_ORC
                 || C.gy.youmonst.data.mlet == C.S_GNOME) && !weapon_used)
                { attack_case = C.AT_WEAP; continue attack_dispatch; }

            /*FALLTHRU*/

        case C.AT_NONE:
        case C.AT_BOOM:
            continue attack_loop;
        /* Not break--avoid passive attacks from enemy */

        case C.AT_BREA:
        case C.AT_SPIT:
        case C.AT_GAZE: /* all done using #monster command */
            dhit.value = 0;
            break;

        default: /* Strange... */
            C.impossible("strange attack of yours (%d)", mattk.aatyp);
        }
        break;
        }

        if (dhit.value == -1) {
            C.u.mh = -1; /* dead in the current form */
            C.rehumanize();
        }
        if (sum[i] == C.M_ATTK_DEF_DIED) {
            /* defender dead */
            C.callLocal(passive, mon, weapon, 1, 0, mattk.aatyp, 0);
        } else {
            C.callLocal(passive, mon, weapon, (sum[i] != C.M_ATTK_MISS), 1,
                           mattk.aatyp, 0);
        }

        if (C.callLocal(mhitm_knockback, C.gy.youmonst, mon, mattk, C.arrayRef(sum, i), weapon_used))
            break;

        /* don't use sum[i] beyond this point;
           'i' will be out of bounds if we get here via 'goto' */
        }
        /* when using dual weapons, cursed secondary weapon doesn't weld,
           it gets dropped; do the same when multiple AT_WEAP attacks
           simulate twoweap */
        if (C.uswapwep && weapon == C.uswapwep && weapon.cursed) {
            C.drop_uswapwep();
            break; /* don't proceed with additional attacks */
        }
        /* stop attacking if defender has died;
           needed to defer this until after uswapwep->cursed check */
        if (C.DEADMONSTER(mon))
            break;
        if (!C.Upolyd)
            break; /* No extra attacks if no longer a monster */
        if (C.gm.multi < 0)
            break; /* If paralyzed while attacking, i.e. floating eye */
    }

    C.gv.vis = 0; /* reset */
    C.gt.twohits = 0;
    /* return value isn't used, but make it match hitum()'s */
    return !C.DEADMONSTER(mon);
}

/*      Special (passive) attacks on you by monsters done here.
 */
/* uwep or uswapwep or uarmg or uarmf or Null */
export function passive(mon, weapon, mhitb, maliveb, aatyp, wep_was_destroyed)
{
    const combat = combatFieldsFor(C);
     let ptr = mon.data;
     let i;
     let tmp;
     let mhit = mhitb ? C.M_ATTK_HIT : C.M_ATTK_MISS;
     let malive = maliveb ? C.M_ATTK_HIT : C.M_ATTK_MISS;

    for (i = 0;; i++) {
        if (i >= C.NATTK)
            return (malive | mhit); /* no passive attacks */
        if (ptr.mattk[i].aatyp == C.AT_NONE)
            break; /* try this one */
    }
    /* Note: tmp not always used */
    if (ptr.mattk[i].damn)
        tmp = (C.rngSource(5886, 93), C.d(C.int(ptr.mattk[i].damn), C.int(ptr.mattk[i].damd)));
    else if (ptr.mattk[i].damd)
        tmp = (C.rngSource(5888, 93), C.d(C.int(combat.m_lev(mon)) + 1, C.int(ptr.mattk[i].damd)));
    else
        tmp = 0;

    /*  These affect you even if they just died.
     */
    switch (ptr.mattk[i].adtyp) {
    case C.AD_FIRE:
        if (mhitb && !combat.mcan(mon) && weapon) {
            if (aatyp == C.AT_KICK) {
                if (C.uarmf && !(C.rngSource(5898, 93), C.rn2(6)))
                    C.erode_obj(C.uarmf, C.xname(C.uarmf), C.ERODE_BURN,
                                     C.EF_GREASE | C.EF_VERBOSE);
            } else if (aatyp == C.AT_WEAP || aatyp == C.AT_CLAW
                       || aatyp == C.AT_MAGC || aatyp == C.AT_TUCH)
                C.callLocal(passive_obj, mon, weapon, ptr.mattk[i]);
        }
        break;
    case C.AD_ACID:
        if (mhitb && (C.rngSource(5907, 93), C.rn2(2))) {
            if (C.Blind || !C.flags.verbose)
                C.You("are splashed!");
            else
                C.You("are splashed by %s %s!", C.s_suffix(C.mon_nam(mon)),
                    C.hliquid("acid"));

            if (!C.Acid_resistance) {
                C.mdamageu(mon, tmp);
                C.monstunseesu(C.M_SEEN_ACID);
            } else {
                C.monstseesu(C.M_SEEN_ACID);
            }
            if (!(C.rngSource(5920, 93), C.rn2(30)))
                C.callLocal(erode_armor, C.gy.youmonst, C.ERODE_CORRODE);
        }
        if (mhitb && weapon) {
            if (aatyp == C.AT_KICK) {
                if (C.uarmf && !(C.rngSource(5925, 93), C.rn2(6)))
                    C.erode_obj(C.uarmf, C.xname(C.uarmf), C.ERODE_CORRODE,
                                     C.EF_GREASE | C.EF_VERBOSE);
            } else if (aatyp == C.AT_WEAP || aatyp == C.AT_CLAW
                       || aatyp == C.AT_MAGC || aatyp == C.AT_TUCH)
                C.callLocal(passive_obj, mon, weapon, ptr.mattk[i]);
        }
        C.exercise(C.A_STR, 0);
        break;
    case C.AD_STON:
        if (mhitb) { /* successful attack */
             let protector = C.attk_protection(C.int(aatyp));

            /* hero using monsters' AT_MAGC attack is hitting hand to
               hand rather than casting a spell */
            if (aatyp == C.AT_MAGC)
                protector = C.W_ARMG;

            if (protector == 0n /* no protection */
                || (protector == C.W_ARMG && !C.uarmg
                    && !C.uwep && !wep_was_destroyed)
                || (protector == C.W_ARMF && !C.uarmf)
                || (protector == C.W_ARMH && !C.uarmh)
                || (protector == (C.W_ARMC | C.W_ARMG) && (!C.uarmc || !C.uarmg))) {
                if (!C.Stone_resistance
                    && !(C.poly_when_stoned(C.gy.youmonst.data)
                         && C.polymon(C.PM_STONE_GOLEM))) {
                    C.done_in_by(mon, C.STONING); /* "You turn to stone..." */
                    return C.M_ATTK_DEF_DIED;
                }
            }
        }
        break;
    case C.AD_RUST:
        if (mhitb && !combat.mcan(mon) && weapon) {
            if (aatyp == C.AT_KICK) {
                if (C.uarmf)
                    C.erode_obj(C.uarmf, C.xname(C.uarmf), C.ERODE_RUST,
                                     C.EF_GREASE | C.EF_VERBOSE);
            } else if (aatyp == C.AT_WEAP || aatyp == C.AT_CLAW
                       || aatyp == C.AT_MAGC || aatyp == C.AT_TUCH)
                C.callLocal(passive_obj, mon, weapon, ptr.mattk[i]);
        }
        break;
    case C.AD_CORR:
        if (mhitb && !combat.mcan(mon) && weapon) {
            if (aatyp == C.AT_KICK) {
                if (C.uarmf)
                    C.erode_obj(C.uarmf, C.xname(C.uarmf), C.ERODE_CORRODE,
                                     C.EF_GREASE | C.EF_VERBOSE);
            } else if (aatyp == C.AT_WEAP || aatyp == C.AT_CLAW
                       || aatyp == C.AT_MAGC || aatyp == C.AT_TUCH)
                C.callLocal(passive_obj, mon, weapon, ptr.mattk[i]);
        }
        break;
    case C.AD_MAGM:
        /* wrath of gods for attacking Oracle */
        if (C.Antimagic) {
            C.shieldeff(C.u.ux, C.u.uy);
            C.monstseesu(C.M_SEEN_MAGR);
            C.pline("A hail of magic missiles narrowly misses you!");
        } else {
            C.You("are hit by magic missiles appearing from thin air!");
            C.mdamageu(mon, tmp);
            C.monstunseesu(C.M_SEEN_MAGR);
        }
        break;
    case C.AD_ENCH: /* KMH -- remove enchantment (disenchanter) */
        if (mhitb) {
            if (aatyp == C.AT_KICK) {
                if (!weapon)
                    break;
            } else if (aatyp == C.AT_BITE || aatyp == C.AT_BUTT
                       || (aatyp >= C.AT_STNG && aatyp < C.AT_WEAP)) {
                break; /* no object involved */
            } else {
                /*
                 * TODO:  #H2668 - if hitting with a ring that has a
                 * positive enchantment, it ought to be subject to
                 * having that enchantment reduced.  But we don't have
                 * sufficient information here to know which hand/ring
                 * has delivered a weaponless blow.
                 */
                ;
            }
            C.callLocal(passive_obj, mon, weapon, ptr.mattk[i]);
        }
        break;
    default:
        break;
    }

    /*  These only affect you if they still live.
     */
    if (malive && !combat.mcan(mon) && (C.rngSource(6019, 93), C.rn2(3))) {
        switch (ptr.mattk[i].adtyp) {
        case C.AD_PLYS:
            if (ptr == C.mons[C.PM_FLOATING_EYE]) {
                if (!C.canseemon(mon)) {
                    break;
                }
                if (combat.mcansee(mon)) {
                    if (C.ureflects("%s gaze is reflected by your %s.",
                                  C.s_suffix(C.Monnam(mon)))) {
                        ;
                    } else if (C.Hallucination && (C.rngSource(6030, 93), C.rn2(4))) {
                        /* [it's the hero who should be getting paralyzed
                           and isn't; this message describes the monster's
                           reaction rather than the hero's escape] */
                        C.pline("%s looks %s%s.", C.Monnam(mon),
                              !(C.rngSource(6035, 93), C.rn2(2)) ? "" : "rather ",
                              !(C.rngSource(6036, 93), C.rn2(2)) ? "numb" : "stupefied");
                    } else if (C.Free_action) {
                        C.You("momentarily stiffen under %s gaze!",
                            C.s_suffix(C.mon_nam(mon)));
                    } else {
                        C.You("are frozen by %s gaze!", C.s_suffix(C.mon_nam(mon)));
                        C.nomul((C.ACURR(C.A_WIS) > 12 || (C.rngSource(6042, 93), C.rn2(4))) ? -tmp : -127);
                        /* set gm.multi_reason;
                           3.6.x used "frozen by a monster's gaze" */
                        C.callLocal(dynamic_multi_reason, mon, "frozen", 1);
                        C.gn.nomovemsg = 0;
                    }
                } else {
                    C.pline("%s cannot defend itself.",
                          C.Adjmonnam(mon, "blind"));
                    if (!(C.rngSource(6051, 93), C.rn2(500)))
                        C.change_luck(-1);
                }
            } else if (C.Free_action) {
                C.You("momentarily stiffen.");
            } else { /* gelatinous cube */
                C.You("are frozen by %s!", C.mon_nam(mon));
                C.gn.nomovemsg = C.You_can_move_again;
                C.nomul(-tmp);
                /* set gm.multi_reason;
                   3.6.x used "frozen by a monster"; be more specific */
                C.callLocal(dynamic_multi_reason, mon, "frozen", 0);
                C.exercise(C.A_DEX, 0);
            }
            break;
        case C.AD_COLD: /* brown mold or blue jelly */
            if (C.monnear(mon, C.u.ux, C.u.uy)) {
                if (C.Cold_resistance) {
                    C.shieldeff(C.u.ux, C.u.uy);
                    C.You_feel("a mild chill.");
                    C.monstseesu(C.M_SEEN_COLD);
                    C.ugolemeffects(C.AD_COLD, tmp);
                    break;
                }
                C.monstunseesu(C.M_SEEN_COLD);
                C.You("are suddenly very cold!");
                C.mdamageu(mon, tmp);
                /* monster gets stronger with your heat! */
                C.healmon(mon, C.div((tmp + (C.rngSource(6079, 93), C.rn2(2))) , 2), C.div((tmp + 1) , 2));
                /* at a certain point, the monster will reproduce! */
                if (combat.mhpmax(mon) > ((C.int(combat.m_lev(mon))) + 1) * 8)
                    C.split_mon(mon, C.gy.youmonst);
            }
            break;
        case C.AD_STUN: /* specifically yellow mold */
            if (!C.Stunned)
                C.make_stunned(C.long(tmp), 1);
            break;
        case C.AD_FIRE:
            if (C.monnear(mon, C.u.ux, C.u.uy)) {
                if (C.Fire_resistance) {
                    C.shieldeff(C.u.ux, C.u.uy);
                    C.You_feel("mildly warm.");
                    C.monstseesu(C.M_SEEN_FIRE);
                    C.ugolemeffects(C.AD_FIRE, tmp);
                    break;
                }
                C.monstunseesu(C.M_SEEN_FIRE);
                C.You("are suddenly very hot!");
                C.mdamageu(mon, tmp); /* fire damage */
            }
            break;
        case C.AD_ELEC:
            if (C.Shock_resistance) {
                C.shieldeff(C.u.ux, C.u.uy);
                C.You_feel("a mild tingle.");
                C.monstseesu(C.M_SEEN_ELEC);
                C.ugolemeffects(C.AD_ELEC, tmp);
                break;
            }
            C.monstunseesu(C.M_SEEN_ELEC);
            C.You("are jolted with electricity!");
            C.mdamageu(mon, tmp);
            break;
        default:
            break;
        }
    }
    return (malive | mhit);
}

/*
 * Special (passive) attacks on an attacking object by monsters done here.
 * Assumes the attack was successful.
 */
/* null means pick uwep, uswapwep or uarmg */
export function passive_obj(mon, obj, mattk)
/* null means we find one internally */
{
    const combat = combatFieldsFor(C);
     let ptr = mon.data;
     let i;

    /* [this first bit is obsolete; we're not called with Null anymore] */
    /* if caller hasn't specified an object, use uwep, uswapwep or uarmg */
    if (!obj) {
        obj = (C.u.twoweap && C.uswapwep && !(C.rngSource(6138, 94), C.rn2(2))) ? C.uswapwep : C.uwep;
        if (!obj && mattk.adtyp == C.AD_ENCH)
            obj = C.uarmg; /* no weapon? then must be gloves */
        if (!obj)
            return; /* no object to affect */
    }

    /* if caller hasn't specified an attack, find one */
    if (!mattk) {
        for (i = 0;; i++) {
            if (i >= C.NATTK)
                return; /* no passive attacks */
            if (ptr.mattk[i].aatyp == C.AT_NONE)
                break; /* try this one */
        }
        mattk = ptr.mattk[i];
    }

    switch (mattk.adtyp) {
    case C.AD_FIRE:
        if (!(C.rngSource(6158, 94), C.rn2(6)) && !combat.mcan(mon)
            /* steam vortex: fire resist applies, fire damage doesn't */
            && mon.data != C.mons[C.PM_STEAM_VORTEX]) {
            C.erode_obj(obj, 0, C.ERODE_BURN, C.EF_NONE);
        }
        break;
    case C.AD_ACID:
        if (!(C.rngSource(6165, 94), C.rn2(6))) {
            C.erode_obj(obj, 0, C.ERODE_CORRODE, C.EF_GREASE);
        }
        break;
    case C.AD_RUST:
        if (!combat.mcan(mon)) {
            C.erode_obj(obj, 0, C.ERODE_RUST, C.EF_GREASE);
        }
        break;
    case C.AD_CORR:
        if (!combat.mcan(mon)) {
            C.erode_obj(obj, 0, C.ERODE_CORRODE, C.EF_GREASE);
        }
        break;
    case C.AD_ENCH:
        if (!combat.mcan(mon)) {
            if (C.drain_item(obj, 1) && C.carried(obj)
                && (obj.known || obj.oclass == C.ARMOR_CLASS)) {
                C.pline("%s less effective.", C.Yobjnam2(obj, "seem"));
            }
            break;
        }

        /* FALLTHRU */
    default:
        break;
    }

    if (C.carried(obj))
        C.update_inventory();
}

/* used by stumble_onto_mimic() and bhitm() cases WAN_LOCKING, WAN_OPENING */
/* a hidden mimic (nonnull) */
export function that_is_a_mimic(mtmp, mimic_flags)
/* 0, MIM_REVEAL, MIM_OMIT_WAIT, REVEAL+OMIT */
{
    const combat = combatFieldsFor(C);
    const generic = C.mimic_generic;
     let fmtbuf = C.stackAlloc(256);
     let what = 0;
     let reveal_it = (mimic_flags & C.MIM_REVEAL) != 0;
     let omit_wait = (mimic_flags & C.MIM_OMIT_WAIT) != 0;

    C.Strcpy(fmtbuf, "Wait!  That's %s!");
    if (C.Blind) {
        if (!C.Blind_telepat)
            what = generic; /* with default fmt */
        else if (C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)
            what = C.a_monnam(mtmp); /* differs from what was sensed */
    } else {
         let x = monsterX(C, mtmp);
         let y = monsterY(C, mtmp);
         let glyph = C.glyph_at(x, y);

        if (C.glyph_is_cmap(glyph)) {
             let sym = C.glyph_to_cmap(glyph);

            if (C.M_AP_TYPE(mtmp) == C.M_AP_FURNITURE
                || (C.M_AP_TYPE(mtmp) == C.M_AP_OBJECT && sym == C.S_trapped_chest))
                C.Snprintf("that_is_a_mimic", 6227, fmtbuf, 256, "That %s actually is %%s!",
                         C.defsyms[sym].explanation);
        } else if (C.glyph_is_object(glyph)) {
             let fakeobj;
             let otmp_name;
             const otmp = C.localScalar("struct obj *", 0);

            fakeobj = C.object_from_map(glyph, x, y, otmp);
            otmp_name = (otmp.value && otmp.value.otyp != C.STRANGE_OBJECT)
                        ? C.simpleonames(otmp.value) : "strange object";
            C.Snprintf("that_is_a_mimic", 6238, fmtbuf, 256, "%s %s %s %%s!",
                     (otmp.value && C.is_plural(otmp.value)) ? "Those" : "That",
                     otmp_name, otmp.value ? C.otense(otmp.value, "are") : "is");
            if (fakeobj && otmp.value) {
                otmp.value.where = C.OBJ_FREE; /* object_from_map set to OBJ_FLOOR */
                C.dealloc_obj(otmp.value);
            }
        } else if (C.glyph_is_monster(glyph)) {
             let mtmp_name;
             let mndx = C.glyph_to_mon(glyph);

            if (!(mndx >= C.LOW_PM && mndx <= C.HIGH_PM)) C.__assert_fail("mndx >= LOW_PM && mndx <= HIGH_PM", "uhitm.c", 6247, "that_is_a_mimic");
            mtmp_name = C.pmname(C.mons[mndx], C.Mgender(mtmp));
            C.Snprintf("that_is_a_mimic", 6250, fmtbuf, 256,
                     "Wait!  That %s is really %%s!", mtmp_name);
        }

        /* cloned Wiz starts out mimicking some other monster and
           might make himself invisible before being revealed */
        if (combat.minvis(mtmp) && !C.See_invisible)
            what = generic;
        else if (C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)
            what = C.x_monnam(mtmp, C.ARTICLE_A, 0, C.EXACT_NAME, 1);
        else if (mtmp.data.mlet == C.S_MIMIC
                 && (C.M_AP_TYPE(mtmp) == C.M_AP_OBJECT
                     || C.M_AP_TYPE(mtmp) == C.M_AP_FURNITURE)
                 && (combat.msleeping(mtmp) || combat.mfrozen(mtmp)))
            /* BUG: this will misclassify a paralyzed mimic as sleeping */
            what = C.x_monnam(mtmp, C.ARTICLE_A, "sleeping", 0, 0);
        else
            what = C.a_monnam(mtmp);
    }

    if (what) {
         let i = (omit_wait && !C.strncmp(fmtbuf, "Wait!  ", 7)) ? 7 : 0;

        C.pline((fmtbuf + i), what);
    }
    if (reveal_it)
        C.seemimic(mtmp);
}

/* Note: caller must ascertain mtmp is mimicking... */

export function stumble_onto_mimic(mtmp)
{
    const combat = combatFieldsFor(C);
    C.callLocal(that_is_a_mimic, mtmp, C.MIM_REVEAL);

    if (!C.u.ustuck && !combat.mflee(mtmp) && C.dmgtype(mtmp.data, C.AD_STCK)
        /* must be adjacent; attack via polearm could be from farther away */
        && C.m_next2u(mtmp))
        C.set_ustuck(mtmp);

    C.wakeup(mtmp, 0); /* clears mimicking */
    /* if hero is blind, wakeup() won't display the monster even though
       it's no longer concealed */
    if (!C.canspotmon(mtmp)
        && !C.glyph_is_invisible(C.levl[monsterX(C, mtmp)][monsterY(C, mtmp)].glyph))
        C.map_invisible(monsterX(C, mtmp), monsterY(C, mtmp));
}

export function disguised_as_non_mon(mtmp)
{
    return (Number(Boolean(!C.sensemon(mtmp)
            && C.M_AP_TYPE(mtmp)
            && C.M_AP_TYPE(mtmp) != C.M_AP_MONSTER)));
}

export function disguised_as_mon(mtmp)
{
    return (Number(Boolean(C.M_AP_TYPE(mtmp)
            && C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)));
}

export function nohandglow(mon)
{
    const combat = combatFieldsFor(C);
     let hands;
     let altfeedback;

    if (!C.u.umconf || combat.mconf(mon))
        return;

    hands = C.makeplural(C.body_part(C.HAND));
    altfeedback = (Number(Boolean(C.Blind || C.Invisible))); /* Invisible == Invis && !See_invis */
    if (C.u.umconf == 1) {
        if (altfeedback)
            C.Your("%s stop tingling.", hands);
        else
            C.Your("%s stop glowing %s.", hands, C.hcolor(C.NH_RED));
    } else {
        if (altfeedback)
            C.pline_The("tingling in your %s lessens.", hands);
        else
            C.Your("%s no longer glow so brightly %s.", hands, C.hcolor(C.NH_RED));
    }
    C.u.umconf--;
}

/* returns 1 if light flash has noticeable effect on 'mtmp', 0 otherwise */

export function flash_hits_mon(mtmp, otmp)
/* source of flash */
{
    const combat = combatFieldsFor(C);
     let lev;
     let mx = monsterX(C, mtmp);
     let my = monsterY(C, mtmp);
     let tmp;
     let amt;
     let useeit;
     let res = 0;

    if (C.gn.notonhead)
        return 0;
    lev = C.levl[mx][my];
    useeit = C.canseemon(mtmp);

    if (C.M_AP_TYPE(mtmp) != C.M_AP_NOTHING) {
         let whatbuf = C.stackAlloc(256);
         let oldglyph = C.glyph_at(mx, my);

        /* 'altmon' probably doesn't matter here because 'whatbuf' will
           only be shown if the glyph changes and wakeup() doesn't call
           seemimic() for M_AP_MONSTER */
        C.mhidden_description(mtmp, C.MHID_ALTMON, whatbuf);

        C.wakeup(mtmp, 0); /* -> seemimic() -> newsym(); also calls
                              * finish_meating() to end quickmimic */

        /* if glyph has changed then hero saw something happen */
        if (C.glyph_at(mx, my) != oldglyph) {
            C.pline("That %s is really %s%c", whatbuf,
                  /* y_monnam()+a_monnam() */
                  C.x_monnam(mtmp, combat.mtame(mtmp) ? C.ARTICLE_YOUR : C.ARTICLE_A,
                           0, 0, 0),
                  combat.mtame(mtmp) ? 46 : 33);
            res = 1;
        }
    }

    if (combat.msleeping(mtmp) && C.haseyes(mtmp.data)) {
        combat.setMsleeping(mtmp, 0);
        if (useeit) {
            C.pline_The("flash awakens %s.", C.mon_nam(mtmp));
            res = 1;
        }
    } else if (mtmp.data.mlet != C.S_LIGHT) {
        if (!C.resists_blnd(mtmp)) {
            tmp = C.dist2(otmp.ox, otmp.oy, mx, my);
            if (useeit) {
                C.pline("%s is blinded by the flash!", C.Monnam(mtmp));
                res = 1;
            }
            if (mtmp.data == C.mons[C.PM_GREMLIN]) {
                /* Rule #1: Keep them out of the light. */
                amt = (otmp.otyp == C.WAN_LIGHT) ? (C.rngSource(6392, 100), C.d(1 + otmp.spe, 4))
                                                : (C.rngSource(6393, 100), C.rnd(((monsterHP(C, mtmp)) < ( 4) ? (monsterHP(C, mtmp)) : ( 4))));
                C.callLocal(light_hits_gremlin, mtmp, amt);
            }
            if (!C.DEADMONSTER(mtmp)) {
                if (!C.svc.context.mon_moving)
                    C.setmangry(mtmp, 1);
                if (tmp < 9 && !combat.isshk(mtmp) && (C.rngSource(6399, 100), C.rn2(4)))
                    C.monflee(mtmp, (C.rngSource(6400, 100), C.rn2(4)) ? (C.rngSource(6400, 100), C.rnd(100)) : 0, 0, 1);
                combat.setMcansee(mtmp, 0);
                combat.setMblinded(mtmp, (tmp < 3) ? 0 : (C.rngSource(6402, 100), C.rnd(1 + C.div(50 , tmp))));
            }
        } else if (useeit) {
            if (C.resists_blnd_by_arti(mtmp))
                C.shieldeff(mx, my);
            if (C.flags.verbose) {
                if (lev.lit)
                    C.pline("The flash of light shines on %s.", C.mon_nam(mtmp));
                else
                    C.pline("%s is illuminated.", C.Monnam(mtmp));
                res = 2; /* 'message has been given' temporary value */
            }
        }
    }
    if (res) {
        if (!lev.lit)
            C.display_nhwindow(C.WIN_MESSAGE, 1);
        res &= 1; /* change temporary 2 back to 0 */
    }
    return res;
}

export function light_hits_gremlin(mon, dmg)
{
    if (!C.Deaf && C.mdistu(mon) <= 90) {
        /* cry of pain can be heard somewhat farther than the waking radius */
        C.pline_mon(mon, "%s %s!", C.Monnam(mon),
                  (dmg > C.div(monsterHP(C, mon) , 2)) ? "wails in agony"
                                       : "cries out in pain");
    } else if (C.canseemon(mon)) {
        C.pline_mon(mon, "%s recoils from the light!", C.Monnam(mon));
    }
    setMonsterHP(C, mon, monsterHP(C, mon) - (dmg));
    C.wake_nearto(monsterX(C, mon), monsterY(C, mon), 30);
    if (C.DEADMONSTER(mon)) {
        if (C.svc.context.mon_moving)
            C.monkilled(mon, 0, C.AD_BLND);
        else
            C.killed(mon);
    } else if (C.cansee(monsterX(C, mon), monsterY(C, mon)) && !C.canspotmon(mon)) {
        C.map_invisible(monsterX(C, mon), monsterY(C, mon));
    }
}

/*uhitm.c*/
