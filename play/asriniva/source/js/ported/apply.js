import {C} from '../c-runtime/context.js';
/* NetHack 5.0	apply.c	$NHDT-Date: 1769342601 2026/01/25 04:03:21 $  $NHDT-Branch: NetHack-3.7 $:$NHDT-Revision: 1.475 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) Robert Patrick Rankin, 2012. */
/* NetHack may be freely redistributed.  See license for details. */

 /* occupation callback */

const no_elbow_room = "don't have enough elbow-room to maneuver.";

export function do_blinding_ray(obj)
{
    obj = C.localScalar("struct obj *", obj);
    let mtmp = C.bhit(C.u.dx, C.u.dy, C.COLNO, C.FLASHED_LIGHT,
                              0,
                              0, obj);

    obj.value.ox = C.u.ux, obj.value.oy = C.u.uy; /* flash_hits_mon() wants this */
    if (mtmp) {
        C.flash_hits_mon(mtmp, obj.value);
        if (obj.value.otyp == C.EXPENSIVE_CAMERA)
            C.see_monster_closeup(mtmp, 1); /* TRUE for photo */
    }
    /* normally bhit() would do this but for FLASHED_LIGHT we want it
       to be deferred until after flash_hits_mon() */
    C.transient_light_cleanup();
}

export function use_camera(obj)
{
    if (C.Underwater) {
        C.pline("Using your camera underwater would void the warranty.");
        return C.ECMD_OK;
    }
    if (!C.getdir(0))
        return C.ECMD_CANCEL;

    if (obj.spe <= 0) {
        C.pline1(C.nothing_happens);
        return C.ECMD_TIME;
    }
    C.consume_obj_charge(obj, 1);

    if (obj.cursed && !(C.rngSource(94, 1), C.rn2(2))) {
        C.zapyourself(obj, 1);
    } else if (C.u.uswallow) {
        C.You("take a picture of %s %s.", C.s_suffix(C.mon_nam(C.u.ustuck)),
            C.mbodypart(C.u.ustuck, C.STOMACH));
    } else if (C.u.dz) {
        C.You("take a picture of the %s.",
            (C.u.dz > 0) ? C.surface(C.u.ux, C.u.uy) : C.ceiling(C.u.ux, C.u.uy));
    } else if (!C.u.dx && !C.u.dy) {
        /* TODO:  we ought to have a "selfie" joke here... */
        C.zapyourself(obj, 1);
    } else {
        C.callLocal(do_blinding_ray, obj);
    }
    return C.ECMD_TIME;
}

export function use_towel(obj)
{
    let drying_feedback = (obj == C.uwep);

    if (!C.freehand()) {
        C.You("have no free %s!", C.body_part(C.HAND));
        return C.ECMD_OK;
    } else if (obj == C.ublindf) {
        C.You("cannot use it while you're wearing it!");
        return C.ECMD_OK;
    } else if (obj.cursed) {
        let old;

        switch ((C.rngSource(125, 2), C.rn2(3))) {
        case 2:
            old = (C.Glib & C.TIMEOUT);
            C.make_glib(C.int(old) + (C.rngSource(128, 2), (C.rn2(10) + (3)))); /* + 3..12 */
            C.Your("%s %s!", C.makeplural(C.body_part(C.HAND)),
                 (old ? "are filthier than ever" : "get slimy"));
            if (C.is_wet_towel(obj))
                C.dry_a_towel(obj, -1, drying_feedback);
            return C.ECMD_TIME;
        case 1:
            if (!C.ublindf) {
                old = C.u.ucreamed;
                C.u.ucreamed += (C.rngSource(137, 2), (C.rn2(10) + (3)));
                C.pline("Yecch!  Your %s %s gunk on it!", C.body_part(C.FACE),
                      (old ? "has more" : "now has"));
                C.make_blinded(C.BlindedTimeout + C.long(C.u.ucreamed) - old, 1);
            } else {
                let what;

                what = (C.ublindf.otyp == C.LENSES)
                           ? "lenses"
                           : (obj.otyp == C.ublindf.otyp) ? "other towel"
                                                          : "blindfold";
                if (C.ublindf.cursed) {
                    C.You("push your %s %s.", what,
                        (C.rngSource(150, 2), C.rn2(2)) ? "cock-eyed" : "crooked");
                } else {
                    let saved_ublindf = C.ublindf;
                    C.You("push your %s off.", what);
                    C.Blindf_off(C.ublindf);
                    C.dropx(saved_ublindf);
                }
            }
            if (C.is_wet_towel(obj))
                C.dry_a_towel(obj, -1, drying_feedback);
            return C.ECMD_TIME;
        case 0:
            break;
        }
    }

    if (C.Glib) {
        C.make_glib(0);
        C.You("wipe off your %s.",
            !C.uarmg ? C.makeplural(C.body_part(C.HAND)) : C.gloves_simple_name(C.uarmg));
        if (C.is_wet_towel(obj))
            C.dry_a_towel(obj, -1, drying_feedback);
        return C.ECMD_TIME;
    } else if (C.u.ucreamed) {
        C.incr_itimeout(C.propertyRef(C.BLINDED), (-1 * C.int(C.u.ucreamed)));
        C.u.ucreamed = 0;
        if (!C.Blinded) {
            C.pline("You've got the glop off.");
            if (!C.gulp_blnd_check()) {
                C.set_itimeout(C.propertyRef(C.BLINDED), 1n);
                C.make_blinded(0n, 1);
            }
        } else {
            C.Your("%s feels clean now.", C.body_part(C.FACE));
        }
        if (C.is_wet_towel(obj))
            C.dry_a_towel(obj, -1, drying_feedback);
        return C.ECMD_TIME;
    }

    C.Your("%s and %s are already clean.", C.body_part(C.FACE),
         C.makeplural(C.body_part(C.HAND)));

    return C.ECMD_OK;
}

/* maybe give a stethoscope message based on floor objects */

export function its_dead(rx, ry, resp)
{
    let buf = C.stackAlloc(256);
    let more_corpses;
    let mptr;
    let corpse = C.sobj_at(C.CORPSE, rx, ry), statue = C.sobj_at(C.STATUE, rx, ry);

    if (!C.can_reach_floor(1)) { /* levitation or unskilled riding */
        corpse = 0;               /* can't reach corpse on floor */
        /* you can't reach tiny statues (even though you can fight
           tiny monsters while levitating--consistency, what's that?) */
        while (statue && C.mons[statue.corpsenm].msize == C.MZ_TINY)
            statue = C.nxtobj(statue, C.STATUE, 1);
    }
    /* when both corpse and statue are present, pick the uppermost one */
    if (corpse && statue) {
        if (C.nxtobj(statue, C.CORPSE, 1) == corpse)
            corpse = 0; /* corpse follows statue; ignore it */
        else
            statue = 0; /* corpse precedes statue; ignore statue */
    }
    more_corpses = (Number(Boolean(corpse && C.nxtobj(corpse, C.CORPSE, 1))));

    /* additional stethoscope messages from jyoung@apanix.apana.org.au */
    if (!corpse && !statue) {
        ; /* nothing to do */

    } else if (C.Hallucination) {
        if (!corpse) {
            /* it's a statue */
            C.Strcpy(buf, "You're both stoned");
        } else if (corpse.quan == 1n && !more_corpses) {
            let gndr = 2; /* neuter: "it" */
            let mtmp = C.get_mtraits(corpse, 0);

            /* (most corpses don't retain the monster's sex, so
               we're usually forced to use generic pronoun here) */
            if (mtmp) {
                mtmp.data = C.mons[mtmp.mnum];
                gndr = C.pronoun_gender(mtmp, C.PRONOUN_NO_IT);
            } else {
                mptr = C.mons[corpse.corpsenm];
                if (C.is_female(mptr))
                    gndr = 1;
                else if (C.is_male(mptr))
                    gndr = 0;
            }
            C.Sprintf(buf, "%s's dead", C.genders[gndr].he); /* "he"/"she"/"it" */
            C.byte(buf + (0)).value = C.highc(C.byte(buf + (0)).value);
        } else { /* plural */
            C.Strcpy(buf, "They're dead");
        }
        /* variations on "He's dead, Jim." (Star Trek's Dr McCoy) */
        C.You_hear("a voice say, \"%s, Jim.\"", buf);
        resp.value = C.ECMD_TIME;
        return 1;

    } else if (corpse) {
        let here = C.u_at(rx, ry),
                one = (Number(Boolean(corpse.quan == 1n && !more_corpses))), reviver = 0;
        let visglyph, corpseglyph;

        visglyph = C.glyph_at(rx, ry);
        corpseglyph = C.obj_to_glyph(corpse, C.rn2);

        if (C.Blind && (visglyph != corpseglyph))
            C.map_object(corpse, 1);

        if (C.Role_if(C.PM_HEALER)) {
            /* ok to reset `corpse' here; we're done with it */
            do {
                if (C.obj_has_timer(corpse, C.REVIVE_MON))
                    reviver = 1;
                else
                    corpse = C.nxtobj(corpse, C.CORPSE, 1);
            } while (corpse && !reviver);
        }
        C.You("determine that %s unfortunate being%s %s%s dead.",
            one ? (here ? "this" : "that") : (here ? "these" : "those"),
            one ? "" : "s", one ? "is" : "are", reviver ? " mostly" : "");
        return 1;

    } else { /* statue */
        let what, how;

        mptr = C.mons[statue.corpsenm];
        if (C.Blind) { /* ignore statue->dknown; it'll always be set */
            C.Sprintf(buf, "%s %s",
                    C.u_at(rx, ry) ? "This" : "That",
                    C.humanoid(mptr) ? "person" : "creature");
            what = buf;
        } else {
            what = C.obj_pmname(statue);
            if (!C.type_is_pname(mptr))
                what = C.The(what);
        }
        how = "fine";
        if (C.Role_if(C.PM_HEALER)) {
            let ttmp = C.t_at(rx, ry);

            if (ttmp && ttmp.ttyp == C.STATUE_TRAP)
                how = "extraordinary";
            else if (C.Has_contents(statue))
                how = "remarkable";
        }

        C.pline("%s is in %s health for a statue.", what, how);
        return 1;
    }
    return 0; /* no corpse or statue */
}

const hollow_str = "a hollow sound.  This must be a secret %s!";

/* Strictly speaking it makes no sense for usage of a stethoscope to
   not take any time; however, unless it did, the stethoscope would be
   almost useless.  As a compromise, one use per turn is free, another
   uses up the turn; this makes curse status have a tangible effect. */

export function use_stethoscope(obj)
{
    let mtmp;
    let lev;
    const res = C.localScalar("int");
    let rx, ry;
    let interference = (Number(Boolean(C.u.uswallow && C.is_whirly(C.u.ustuck.data)
                            && !(C.rngSource(325, 4), C.rn2(C.Role_if(C.PM_HEALER) ? 10 : 3)))));

    if (C.nohands(C.gy.youmonst.data)) {
        C.You("have no hands!"); /* not `body_part(HAND)' */
        return C.ECMD_OK;
    } else if (C.Deaf) {
        C.You_cant("hear anything!");
        return C.ECMD_OK;
    } else if (!C.freehand()) {
        C.You("have no free %s.", C.body_part(C.HAND));
        return C.ECMD_OK;
    }
    if (!C.getdir(0))
        return C.ECMD_CANCEL;

    res.value = (C.gh.hero_seq == C.svc.context.stethoscope_seq) ? C.ECMD_TIME : C.ECMD_OK;
    C.svc.context.stethoscope_seq = C.gh.hero_seq;

    C.gb.bhitpos.x = C.u.ux, C.gb.bhitpos.y = C.u.uy; /* tentative, reset below */
    C.gn.notonhead = C.u.uswallow;
    if (C.u.usteed && C.u.dz > 0) {
        if (interference) {
            C.pline("%s interferes.", C.Monnam(C.u.ustuck));
            C.mstatusline(C.u.ustuck);
        } else
            C.mstatusline(C.u.usteed);
        return res.value;
    } else if (C.u.uswallow && (C.u.dx || C.u.dy || C.u.dz)) {
        C.mstatusline(C.u.ustuck);
        return res.value;
    } else if (C.u.uswallow && interference) {
        C.pline("%s interferes.", C.Monnam(C.u.ustuck));
        C.mstatusline(C.u.ustuck);
        return res.value;
    } else if (C.u.dz) {
        if (C.Underwater) {
            ;
            C.You_hear("faint splashing.");
        } else if (C.u.dz < 0 || !C.can_reach_floor(1)) {
            C.cant_reach_floor(C.u.ux, C.u.uy, (C.u.dz < 0), 1, 0);
        } else if (C.callLocal(its_dead, C.u.ux, C.u.uy, res)) {
            ; /* message already given */
        } else if (C.Is_stronghold(C.u.uz)) {
            ;
            C.You_hear("the crackling of hellfire.");
        } else {
            C.pline_The("%s seems healthy enough.", C.surface(C.u.ux, C.u.uy));
        }
        return res.value;
    } else if (obj.cursed && !(C.rngSource(374, 4), C.rn2(2))) {
        ;
        C.You_hear("your heart beat.");
        return res.value;
    }
    C.confdir(0);
    if (!C.u.dx && !C.u.dy) {
        C.ustatusline();
        return res.value;
    }
    rx = C.u.ux + C.u.dx;
    ry = C.u.uy + C.u.dy;
    if (!C.isok(rx, ry)) {
        ;
        C.You_hear("a faint typing noise.");
        return C.ECMD_OK;
    }
    if ((mtmp = C.m_at(rx, ry)) != 0) {
        let mnm = C.x_monnam(mtmp, C.ARTICLE_A, 0,
                                   C.SUPPRESS_IT | C.SUPPRESS_INVISIBLE | 0x10 /* SUPPRESS_MAPPEARANCE */, 0);

        /* gb.bhitpos needed by mstatusline() iff mtmp is a long worm */
        C.gb.bhitpos.x = rx, C.gb.bhitpos.y = ry;
        C.gn.notonhead = (Number(Boolean(mtmp.mx != rx || mtmp.my != ry)));

        if (mtmp.mundetected) {
            if (!C.canspotmon(mtmp))
                C.There("is %s hidden there.", mnm);
            mtmp.mundetected = 0;
            C.newsym(mtmp.mx, mtmp.my);
        } else if (mtmp.mappearance) {
            let what = "thing";
            let use_plural = 0;
            const dummyobj = C.localRecord("struct obj");
            let odummy;

            switch (C.M_AP_TYPE(mtmp)) {
            case C.M_AP_OBJECT:
                /* FIXME?
                 *  we should probably be using object_from_map() here
                 */
                odummy = C.init_dummyobj(dummyobj, mtmp.mappearance, 1n);
                /* simple_typename() yields "fruit" for any named fruit;
                   we want the same thing '//' or ';' shows: "slime mold"
                   or "grape" or "slice of pizza" */
                if (odummy.otyp == C.SLIME_MOLD && C.has_mcorpsenm(mtmp)) {
                    odummy.spe = C.MCORPSENM(mtmp);
                    what = C.simpleonames(odummy);
                } else {
                    what = C.simple_typename(odummy.otyp);
                }
                use_plural = (Number(Boolean(C.is_boots(odummy) || C.is_gloves(odummy)
                              || odummy.otyp == C.LENSES)));
                break;
            case C.M_AP_MONSTER: /* ignore Hallucination here */
                what = C.pmname(C.mons[mtmp.mappearance], C.Mgender(mtmp));
                break;
            case C.M_AP_FURNITURE:
                what = C.defsyms[mtmp.mappearance].explanation;
                break;
            }
            C.seemimic(mtmp);
            C.pline("%s %s %s really %s.",
                  use_plural ? "Those" : "That", what,
                  use_plural ? "are" : "is", mnm);
        } else if (C.flags.verbose && !C.canspotmon(mtmp)) {
            C.There("is %s there.", mnm);
        }

        C.mstatusline(mtmp);
        if (!C.canspotmon(mtmp))
            C.map_invisible(rx, ry);
        return res.value;
    }
    if (C.unmap_invisible(rx, ry))
        C.pline_The("invisible monster must have moved.");

    lev = C.levl[rx][ry];
    switch (lev.typ) {
    case C.SDOOR:
        ;
        C.You_hear(hollow_str, "door");
        C.cvt_sdoor_to_door(lev); /* ->typ = DOOR */
        C.recalc_block_point(rx, ry);
        C.feel_newsym(rx, ry);
        return res.value;
    case C.SCORR:
        C.You_hear(hollow_str, "passage");
        lev.typ = C.CORR, lev.flags = 0;
        C.unblock_point(rx, ry);
        C.feel_newsym(rx, ry);
        return res.value;
    }

    if (!C.callLocal(its_dead, rx, ry, res))
        C.You("hear nothing special."); /* not You_hear()  */
    return res.value;
}

const whistle_str = "produce a %s whistling sound.",
                  alt_whistle_str = "produce a %s, sharp vibration.";

export function use_whistle(obj)
{
    if (!C.can_blow(C.gy.youmonst)) {
        C.You("are incapable of using the whistle.");
    } else if (C.Underwater) {
        C.You("blow bubbles through %s.", C.yname(obj));
    } else {
        if (C.Deaf)
            C.You_feel("rushing air tickle your %s.", C.body_part(C.NOSE));
        else
            C.You(whistle_str, obj.cursed ? "shrill" : "high");
        ;
        C.wake_nearby(1);
        if (obj.cursed)
            C.vault_summon_gd();
    }
}

export function use_magic_whistle(obj)
{
    if (!C.can_blow(C.gy.youmonst)) {
        C.You("are incapable of using the whistle.");
    } else if (obj.cursed && !(C.rngSource(499, 6), C.rn2(2))) {
        C.You("produce a %shigh-%s.", C.Underwater ? "very " : "",
            C.Deaf ? "frequency vibration" : "pitched humming noise");
        C.wake_nearby(1);
        if (!(C.rngSource(503, 6), C.rn2(2)) && !C.noteleport_level(C.gy.youmonst))
            C.tele_to_rnd_pet();
    } else {
        /* it's magic!  it works underwater too (at a higher pitch) */
        C.You(C.Deaf ? alt_whistle_str : whistle_str,
            C.Hallucination ? "normal"
            : (C.Underwater && !C.Deaf) ? "strange, high-pitched"
              : "strange");
        ;
        C.callLocal(magic_whistled, obj);
    }
}

/* 'obj' is assumed to be a magic whistle */

export function magic_whistled(obj)
{
    let mtmp, nextmon;
    let buf = C.stackAlloc(256), mnam = 0,
         shiftbuf = C.stackAlloc(272),
         appearbuf = C.stackAlloc(264),
         disappearbuf = C.stackAlloc(267);
    let oseen, nseen,
            already_discovered = C.objects[obj.otyp].oc_name_known != 0;
    let omx, omy, shift = 0, appear = 0, disappear = 0, trapped = 0;

    /* stasis prevents magic-whistling */
    if (C.svl.level.flags.stasis_until >= C.svm.moves)
        return;

    /* need to copy (up to 3) names as they're collected rather than just
       save pointers to them, otherwise churning through every mbuf[] might
       clobber the ones we care about */
    C.byte(shiftbuf + (0)).value = C.byte(appearbuf + (0)).value = C.byte(disappearbuf + (0)).value = 0;

    for (mtmp = C.fmon; mtmp; mtmp = nextmon) {
        nextmon = mtmp.nmon; /* trap might kill mon */
        if (C.DEADMONSTER(mtmp))
            continue;
        /* only tame monsters are affected;
           steed is already at your location, so not affected;
           this avoids trap issues if you're on a trap location */
        if (!mtmp.mtame || mtmp == C.u.usteed)
            continue;
        if (mtmp.mtrapped) {
            /* no longer in previous trap (affects mintrap) */
            mtmp.mtrapped = 0;
            C.fill_pit(mtmp.mx, mtmp.my);
        }

        oseen = C.canspotmon(mtmp); /* old 'seen' status */
        if (oseen) /* get name in case it's one we'll remember */
            mnam = C.y_monnam(mtmp); /* before mnexto(); it might disappear */
        /* mimic must be revealed before we know whether it
           actually moves because line-of-sight may change */
        if (C.M_AP_TYPE(mtmp))
            C.seemimic(mtmp);
        omx = mtmp.mx, omy = mtmp.my;
        C.mnexto(mtmp, !already_discovered ? C.RLOC_MSG : C.RLOC_NONE);

        if (mtmp.mx != omx || mtmp.my != omy) {
            if (mtmp.mundetected) { /* reveal non-mimic hider that moved */
                mtmp.mundetected = 0;
                C.newsym(mtmp.mx, mtmp.my);
            }
            /*
             * FIXME:
             *  All relocated monsters should change positions essentially
             *  simultaneously but we're dealing with them sequentially.
             *  That could kill some off in the process, each time leaving
             *  their target position (which should be occupied at least
             *  momentarily) available as a potential death trap for others.
             *
             *  Also, teleporting onto a trap introduces message sequencing
             *  issues.  We try to avoid the most obvious non sequiturs by
             *  checking whether pline() got called during mintrap().
             *  iflags.last_msg will be changed from the value we set here
             *  to PLNMSG_UNKNOWN in that situation.
             */
            C.iflags.last_msg = C.PLNMSG_enum; /* not a specific message */
            if (C.mintrap(mtmp, C.NO_TRAP_FLAGS) == C.Trap_Killed_Mon)
                C.change_luck(-1);
            if (C.iflags.last_msg != C.PLNMSG_enum) {
                ++trapped;
                continue;
            }
            /* dying while seen would have issued a message and not get here;
               being sent to an unseen location and dying there should be
               included in the disappeared case */
            nseen = C.DEADMONSTER(mtmp) ? 0 : C.canspotmon(mtmp);

            if (nseen) {
                mnam = C.y_monnam(mtmp);
                if (oseen) {
                    if (++shift == 1)
                        C.Sprintf(shiftbuf, "%s shifts location", mnam);
                } else {
                    if (++appear == 1)
                        C.Sprintf(appearbuf, "%s appears", mnam);
                }
            } else if (oseen) {
                if (++disappear == 1)
                    C.Sprintf(disappearbuf, "%s disappears", mnam);
            }
        }
    }

    /*
     * If any pets changed location, (1) they might have been in view
     * before and still in view after, (2) out of view before but in
     * view after, (3) in view before but out of view after (perhaps
     * on the far side of a boulder/door/wall), or (4) out of view
     * before and still out of view after.  The first two cases are
     * the usual ones; the fourth will happen if the hero can't see.
     *
     * If the magic whistle hasn't been discovered yet, rloc() issued
     * any applicable vanishing and/or appearing messages, and we make
     * it become discovered now if any pets moved within or into view.
     * If it has already been discovered, we told rloc() not to issue
     * messages and will issue one cumulative message now (for any of
     * the first three cases, not the fourth) to reduce verbosity for
     * the first case of a single pet (avoid "vanishes and reappears")
     * and greatly reduce verbosity for multiple pets regardless of
     * each one's case.
     */
    C.byte(buf + (0)).value = 0;
    if (!already_discovered) {
        /* message(s) were handled by rloc(); if only noticeable change was
           pet(s) disappearing, the magic whistle won't become discovered */
        if (shift + appear + trapped > 0)
            C.makeknown(obj.otyp);
    } else {
        /* could use array of cardinal number names like wishcmdassist() but
           extra precision above 3 or 4 seems pedantic; not used for 0 or 1 */
        /* magic whistle is already discovered so rloc() message(s)
           were suppressed above; if any discernible relocation occurred,
           construct a message now and issue it below */
        if (shift > 0) {
            if (shift > 1)
                C.Sprintf(shiftbuf, "%s creatures shift locations",
                        ((shift < 2) ? "sqrt(-1)" : (shift == 2) ? "two" : (shift == 3) ? "three" : (shift == 4) ? "four" : (shift <= 7) ? "several" : "many"));
            C.copynchars(buf, C.upstart(shiftbuf), 256 - 1);
        }
        if (appear > 0) {
            if (appear > 1)
                /* shift==0: N creatures appear;
                   shift==1: Foo shifts location and N other creatures appear;
                   shift >1: M creatures shift locations and N others appear */
                C.Sprintf(appearbuf, "%s %s appear", ((appear < 2) ? "sqrt(-1)" : (appear == 2) ? "two" : (appear == 3) ? "three" : (appear == 4) ? "four" : (appear <= 7) ? "several" : "many"),
                        (shift == 0) ? "creatures"
                        : (shift == 1) ? "other creatures"
                          : "others");
            if (shift == 0)
                C.copynchars(buf, C.upstart(appearbuf), 256 - 1);
            else
                C.Snprintf("magic_whistled", 669, C.eos(buf), 256n - C.strlen(buf), "%s %s",
                         /* to get here:  appear > 0 and shift != 0,
                            so "shifters, appearers" if disappear != 0
                            with ", and disappearers" yet to be appended,
                            or "shifters and appearers" otherwise */
                         disappear ? "," : " and", appearbuf);
        }
        if (disappear > 0) {
            if (disappear > 1)
                C.Sprintf(disappearbuf, "%s %s disappear", ((disappear < 2) ? "sqrt(-1)" : (disappear == 2) ? "two" : (disappear == 3) ? "three" : (disappear == 4) ? "four" : (disappear <= 7) ? "several" : "many"),
                        (shift == 0 && appear == 0) ? "creatures"
                        : (shift < 2 && appear < 2) ? "other creatures"
                          : "others");
            if (shift + appear == 0)
                C.copynchars(buf, C.upstart(disappearbuf), 256 - 1);
            else
                C.Snprintf("magic_whistled", 681, C.eos(buf), 256n - C.strlen(buf), "%s and %s",
                         (shift && appear) ? "," : "", disappearbuf);
        }
    }
    if (C.byte(buf).value)
        C.pline("%s.", buf);
    return;
}

export function um_dist(x, y, n)
{
    return C.boolean((Number(Boolean(C.abs(C.u.ux - x) > n || C.abs(C.u.uy - y) > n))));
}

export function number_leashed()
{
    let i = 0;
    let obj;

    for (obj = C.gi.invent; obj; obj = obj.nobj)
        if (obj.otyp == C.LEASH && obj.leashmon != 0)
            i++;
    return i;
}

/* otmp is about to be destroyed or stolen */

export function o_unleash(otmp)
{
    let mtmp;

    for (mtmp = C.fmon; mtmp; mtmp = mtmp.nmon)
        if (mtmp.m_id == C.uint(otmp.leashmon)) {
            mtmp.mleashed = 0;
            break;
        }
    otmp.leashmon = 0;
    C.update_inventory();
}

/* mtmp is about to die, or become untame */

export function m_unleash(mtmp, feedback)
{
    let otmp;

    if (feedback) {
        if (C.canseemon(mtmp))
            C.pline_mon(mtmp, "%s pulls free of %s leash!",
                      C.Monnam(mtmp), C.mhis(mtmp));
        else
            C.Your("leash falls slack.");
    }
    if ((otmp = C.callLocal(get_mleash, mtmp)) != 0) {
        otmp.leashmon = 0;
        C.update_inventory();
    }
    mtmp.mleashed = 0;
}

/* player is about to die (for bones) */

export function unleash_all()
{
    let otmp;
    let mtmp;

    for (otmp = C.gi.invent; otmp; otmp = otmp.nobj)
        if (otmp.otyp == C.LEASH)
            otmp.leashmon = 0;
    for (mtmp = C.fmon; mtmp; mtmp = mtmp.nmon)
        mtmp.mleashed = 0;
}

export function leashable(mtmp)
{
    return C.boolean((Number(Boolean(mtmp.mnum != C.PM_LONG_WORM
                       && !C.unsolid(mtmp.data)
                       && (!C.nolimbs(mtmp.data) || C.has_head(mtmp.data))))));
}

export function use_leash(obj)
{
    const cc = C.localRecord("struct nhcoord");
    let mtmp;

    if (C.u.uswallow) {
        /* if the leash isn't in use, assume we're trying to leash
           the engulfer; if it is use, distinguish between removing
           it from the engulfer versus from some other creature
           (note: the two in-use cases can't actually occur; all
           leashes are released when the hero gets engulfed) */
        C.You_cant((!obj.leashmon
                  ? "leash %s from inside."
                  : (obj.leashmon == C.int(C.u.ustuck.m_id))
                    ? "unleash %s from inside."
                    : "unleash anything from inside %s."),
                 C.noit_mon_nam(C.u.ustuck));
        return C.ECMD_OK;
    }
    if (!obj.leashmon && C.callLocal(number_leashed) >= C.MAXLEASHED) {
        C.You("cannot leash any more pets.");
        return C.ECMD_OK;
    }

    if (!C.get_adjacent_loc(0, 0, C.u.ux, C.u.uy, cc))
        return C.ECMD_OK;

    if (C.u_at(cc.x, cc.y)) {
        if (C.u.usteed && C.u.dz > 0) {
            mtmp = C.u.usteed;
            C.callLocal(use_leash_core, obj, mtmp, cc, 1);
            return C.ECMD_TIME;
        }
        C.pline("Leash yourself?  Very funny...");
        return C.ECMD_OK;
    }

    /*
     * From here on out, return value is 1 == a move is used.
     */

    if (!(mtmp = C.m_at(cc.x, cc.y))) {
        C.There("is no creature there.");
        C.unmap_invisible(cc.x, cc.y);
        return C.ECMD_TIME;
    }

    C.callLocal(use_leash_core, obj, mtmp, cc, C.canspotmon(mtmp));
    return C.ECMD_TIME;
}

export function use_leash_core(obj, mtmp, cc, spotmon)
{
    if (!spotmon && !C.glyph_is_invisible(C.levl[cc.x][cc.y].glyph)) {
        /* for the unleash case, we don't verify whether this unseen
           monster is the creature attached to the current leash */
        C.You("fail to %sleash something.", obj.leashmon ? "un" : "");
        /* trying again will work provided the monster is tame
           (and also that it doesn't change location by retry time) */
        C.map_invisible(cc.x, cc.y);
    } else if (!mtmp.mtame) {
        C.pline("%s %s leashed!", C.Monnam(mtmp),
              (!obj.leashmon) ? "cannot be" : "is not");
    } else if (!obj.leashmon) {
        /* applying a leash which isn't currently in use */
        if (mtmp.mleashed) {
            C.pline("This %s is already leashed.",
                  spotmon ? C.l_monnam(mtmp) : "creature");
        } else if (C.unsolid(mtmp.data)) {
            C.pline("The leash would just fall off.");
        } else if (C.nolimbs(mtmp.data) && !C.has_head(mtmp.data)) {
            C.pline("%s has no extremities the leash would fit.",
                  C.Monnam(mtmp));
        } else if (!C.callLocal(leashable, mtmp)) {
            let lmonbuf = C.stackAlloc(256);
            let lmonnam = C.l_monnam(mtmp);

            if (cc.x != mtmp.mx || cc.y != mtmp.my) {
                C.Sprintf(lmonbuf, "%s tail", C.s_suffix(lmonnam));
                lmonnam = lmonbuf;
            }
            C.pline("The leash won't fit onto %s%s.", spotmon ? "your " : "",
                  lmonnam);
        } else {
            C.You("slip the leash around %s%s.", spotmon ? "your " : "",
                C.l_monnam(mtmp));
            mtmp.mleashed = 1;
            obj.leashmon = C.int(mtmp.m_id);
            mtmp.msleeping = 0;
            C.update_inventory();
        }
    } else {
        /* applying a leash which is currently in use */
        if (obj.leashmon != C.int(mtmp.m_id)) {
            C.pline("This leash is not attached to that creature.");
        } else if (obj.cursed) {
            C.pline_The("leash would not come off!");
            C.set_bknown(obj, 1);
        } else {
            mtmp.mleashed = 0;
            obj.leashmon = 0;
            C.update_inventory();
            C.You("remove the leash from %s%s.",
                spotmon ? "your " : "", C.l_monnam(mtmp));
        }
    }
}

/* assuming mtmp->mleashed has been checked */

export function get_mleash(mtmp)
{
    let otmp;

    for (otmp = C.gi.invent; otmp; otmp = otmp.nobj)
        if (otmp.otyp == C.LEASH && C.uint(otmp.leashmon) == mtmp.m_id)
            break;
    return otmp;
}

export function mleashed_next2u(mtmp)
{
    if (mtmp.mleashed) {
        if (!C.m_next2u(mtmp))
            C.mnexto(mtmp, C.RLOC_NOMSG);
        if (!C.m_next2u(mtmp)) {
            let otmp = C.callLocal(get_mleash, mtmp);

            if (!otmp) {
                C.impossible("leashed-unleashed mon?");
                return 1;
            }

            if (otmp.cursed)
                return 1;
            mtmp.mleashed = 0;
            otmp.leashmon = 0;
            C.update_inventory();
            C.You_feel("%s leash go slack.",
                     (C.callLocal(number_leashed) > 1) ? "a" : "the");
        }
    }
    return 0;
}

export function next_to_u()
{
    if (C.get_iter_mons(mleashed_next2u))
        return 0;

    /* no pack mules for the Amulet */
    if (C.u.usteed && C.mon_has_amulet(C.u.usteed))
        return 0;
    return 1;
}

export function check_leash(x, y)
{
    let otmp;
    let mtmp;

    for (otmp = C.gi.invent; otmp; otmp = otmp.nobj) {
        if (otmp.otyp != C.LEASH || otmp.leashmon == 0)
            continue;
        mtmp = C.find_mid(otmp.leashmon, C.FM_FMON);
        if (!mtmp) {
            C.impossible("leash in use isn't attached to anything?");
            otmp.leashmon = 0;
            continue;
        }
        if (C.dist2(C.u.ux, C.u.uy, mtmp.mx, mtmp.my)
            > C.dist2(x, y, mtmp.mx, mtmp.my)) {
            if (!C.callLocal(um_dist, mtmp.mx, mtmp.my, 3)) {
                ; /* still close enough */
            } else if (otmp.cursed && !C.breathless(mtmp.data)) {
                if (C.callLocal(um_dist, mtmp.mx, mtmp.my, 5)
                    || (mtmp.mhp -= (C.rngSource(951, 19), C.rnd(2))) <= 0) {
                    let save_pacifism = C.u.uconduct.killer;

                    C.Your("leash chokes %s to death!", C.mon_nam(mtmp));
                    /* hero might not have intended to kill pet, but
                       that's the result of his actions; gain experience,
                       lose pacifism, take alignment and luck hit, make
                       corpse less likely to remain tame after revival */
                    C.xkilled(mtmp, C.XKILL_NOMSG);
                    /* life-saving doesn't ordinarily reset this */
                    if (!C.DEADMONSTER(mtmp))
                        C.u.uconduct.killer = save_pacifism;
                } else {
                    C.pline_mon(mtmp, "%s is choked by the leash!",
                              C.Monnam(mtmp));
                    /* tameness eventually drops to 1 here (never 0) */
                    if (mtmp.mtame && (C.rngSource(967, 19), C.rn2(mtmp.mtame)))
                        mtmp.mtame--;
                }
            } else {
                if (C.callLocal(um_dist, mtmp.mx, mtmp.my, 5)) {
                    C.pline("%s leash snaps loose!", C.s_suffix(C.Monnam(mtmp)));
                    C.callLocal(m_unleash, mtmp, 0);
                } else {
                    C.You("pull on the leash.");
                    if (mtmp.data.msound != C.MS_SILENT)
                        switch ((C.rngSource(977, 19), C.rn2(3))) {
                        case 0:
                            C.growl(mtmp);
                            break;
                        case 1:
                            C.yelp(mtmp);
                            break;
                        default:
                            C.whimper(mtmp);
                            break;
                        }
                }
            }
        }
    }
}

/* charisma is supposed to include qualities like leadership and personal
   magnetism rather than just appearance, but it has devolved to this... */

export function beautiful()
{
    let res;
    let cha = C.ACURR(C.A_CHA);

    /* don't bother complaining about the sexism; NetHack is not real life */
    res = ((cha >= 25) ? "sublime" /* 25 is the maximum possible */
           : (cha >= 19) ? "splendorous" /* note: not "splendiferous" */
             : (cha >= 16) ? ((C.poly_gender() == 1) ? "beautiful" : "handsome")
               : (cha >= 14) ? ((C.poly_gender() == 1) ? "winsome" : "amiable")
                 : (cha >= 11) ? "cute"
                   : (cha >= 9) ? "plain"
                     : (cha >= 6) ? "homely"
                       : (cha >= 4) ? "ugly"
                         : "hideous"); /* 3 is the minimum possible */
    return res;
}

const look_str = "look %s.";

export function use_mirror(obj)
{
    obj = C.localScalar("struct obj *", obj);
    let mirror, uvisage;
    let mtmp;
    let how_seen;
    let mlet;
    let vis, invis_mirror, useeit, monable;

    if (!C.getdir(0))
        return C.ECMD_CANCEL;
    invis_mirror = C.Invis;
    useeit = Number(Boolean(!C.Blind && (!invis_mirror || C.See_invisible)));
    uvisage = C.callLocal(beautiful);
    mirror = C.simpleonames(obj.value); /* "mirror" or "looking glass" */
    if (obj.value.cursed && !(C.rngSource(1032, 21), C.rn2(2))) {
        if (!C.Blind)
            C.pline_The("%s fogs up and doesn't reflect!", mirror);
        else
            C.pline("%s", C.nothing_seems_to_happen);
        return C.ECMD_TIME;
    }
    if (!C.u.dx && !C.u.dy && !C.u.dz) {
        if (!useeit) {
            C.You_cant("see your %s %s.", uvisage, C.body_part(C.FACE));
        } else {
            if (C.u.umonnum == C.PM_FLOATING_EYE) {
                if (C.Free_action) {
                    C.You("stiffen momentarily under your gaze.");
                } else {
                    if (C.Hallucination)
                        C.pline("Yow!  The %s stares back!", mirror);
                    else
                        C.pline("Yikes!  You've frozen yourself!");
                    if (!C.Hallucination || !(C.rngSource(1051, 21), C.rn2(4))) {
                        C.nomul(-(C.rngSource(1052, 21), C.rnd(C.MAXULEV + 6 - C.u.ulevel)));
                        C.gm.multi_reason = "gazing into a mirror";
                    }
                    C.gn.nomovemsg = 0; /* default, "you can move again" */
                }
            } else if (C.is_vampire(C.gy.youmonst.data)
                       || C.is_vampshifter(C.gy.youmonst)) {
                C.You("don't have a reflection.");
            } else if (C.u.umonnum == C.PM_UMBER_HULK) {
                C.pline("Huh?  That doesn't look like you!");
                C.make_confused(C.HConfusion + C.long((C.rngSource(1062, 21), C.d(3, 4))), 0);
            } else if (C.Hallucination) {
                C.You(look_str, C.hcolor(0));
            } else if (C.Sick) {
                C.You(look_str, "peaked");
            } else if (C.u.uhs >= C.WEAK) {
                C.You(look_str, "undernourished");
            } else if (C.Upolyd) {
                C.You("look like %s.", C.an(C.pmname(C.mons[C.u.umonnum], C.Ugender)));
            } else {
                C.You("look as %s as ever.", uvisage);
            }
        }
        return C.ECMD_TIME;
    }
    if (C.u.uswallow) {
        if (useeit)
            C.You("reflect %s %s.", C.s_suffix(C.mon_nam(C.u.ustuck)),
                C.mbodypart(C.u.ustuck, C.STOMACH));
        return C.ECMD_TIME;
    }
    if (C.Underwater) {
        if (useeit)
            C.You("%s.",
                C.Hallucination ? "give the fish a chance to fix their makeup"
                              : "reflect the murky water");
        return C.ECMD_TIME;
    }
    if (C.u.dz) {
        if (useeit)
            C.You("reflect the %s.",
                (C.u.dz > 0) ? C.surface(C.u.ux, C.u.uy) : C.ceiling(C.u.ux, C.u.uy));
        return C.ECMD_TIME;
    }
    mtmp = C.bhit(C.u.dx, C.u.dy, C.COLNO, C.INVIS_BEAM,
                0,
                0, obj);
    if (!mtmp || !C.haseyes(mtmp.data) || C.gn.notonhead)
        return C.ECMD_TIME;

    /* couldsee(mtmp->mx, mtmp->my) is implied by the fact that bhit()
       targeted it, so we can ignore possibility of X-ray vision */
    vis = C.canseemon(mtmp);
    /* ways to directly see monster (excludes X-ray vision, telepathy,
       extended detection, type-specific warning) */
    how_seen = vis ? C.howmonseen(mtmp) : 0;
    /* whether monster is able to use its vision-based capabilities */
    monable = Number(Boolean(!mtmp.mcan && (!mtmp.minvis || C.perceives(mtmp.data))));
    mlet = mtmp.data.mlet;
    if (mtmp.msleeping) {
        if (vis)
            C.pline("%s is too tired to look at your %s.", C.Monnam(mtmp),
                  mirror);
    } else if (!mtmp.mcansee) {
        if (vis)
            C.pline("%s can't see anything right now.", C.Monnam(mtmp));
    } else if (invis_mirror && !C.perceives(mtmp.data)) {
        if (vis)
            C.pline("%s fails to notice your %s.", C.Monnam(mtmp), mirror);
        /* infravision doesn't produce an image in the mirror */
    } else if ((how_seen & C.SEENMON) == C.MONSEEN_INFRAVIS) {
        if (vis) /* (redundant) */
            C.pline("%s in the dark.",
                  C.monverbself(mtmp, C.Monnam(mtmp), "are",
                              "too far away to see"));
        /* some monsters do special things */
    } else if (mlet == C.S_VAMPIRE || mlet == C.S_GHOST || C.is_vampshifter(mtmp)) {
        if (vis)
            C.pline("%s doesn't have a reflection.", C.Monnam(mtmp));
    } else if (monable && mtmp.data == C.mons[C.PM_MEDUSA]) {
        if (C.mon_reflects(mtmp, "The gaze is reflected away by %s %s!"))
            return C.ECMD_TIME;
        if (vis)
            C.pline("%s is turned to stone!", C.Monnam(mtmp));
        C.gs.stoned = 1;
        C.killed(mtmp);
    } else if (monable && mtmp.data == C.mons[C.PM_FLOATING_EYE]) {
        let tmp = (C.rngSource(1140, 21), C.d(C.int(mtmp.m_lev), C.int(mtmp.data.mattk[0].damd)));
        if (!(C.rngSource(1141, 21), C.rn2(4)))
            tmp = 120;
        if (vis)
            C.pline("%s is frozen by its reflection.", C.Monnam(mtmp));
        else
            C.You_hear("%s stop moving.", C.something);
        C.paralyze_monst(mtmp, C.int(mtmp.mfrozen) + tmp);
    } else if (monable && mtmp.data == C.mons[C.PM_UMBER_HULK]) {
        if (vis)
            C.pline("%s confuses itself!", C.Monnam(mtmp));
        mtmp.mconf = 1;
    } else if (monable && (mlet == C.S_NYMPH
                           || mtmp.data == C.mons[C.PM_AMOROUS_DEMON])) {
        if (vis) {
            let buf = C.stackAlloc(256); /* "She" or "He" */

            C.pline("%s in your %s.", /* "<mon> admires self in your mirror " */
                  C.monverbself(mtmp, C.Monnam(mtmp), "admire", 0),
                  mirror);
            C.pline("%s takes it!", C.upstart(C.strcpy(buf, C.mhe(mtmp))));
        } else
            C.pline("It steals your %s!", mirror);
        C.setnotworn(obj.value); /* in case mirror was wielded */
        C.freeinv(obj.value);
        C.mpickobj(mtmp, obj.value);
        if (!C.tele_restrict(mtmp))
            C.rloc(mtmp, C.RLOC_MSG);
    } else if (!C.is_unicorn(mtmp.data) && !C.humanoid(mtmp.data)
               && !C.is_demon(mtmp.data)
               && (!mtmp.minvis || C.perceives(mtmp.data)) && (C.rngSource(1170, 21), C.rn2(5))) {
        let do_react = 1;

        if (mtmp.mfrozen) {
            if (vis)
                C.You("discern no obvious reaction from %s.", C.mon_nam(mtmp));
            else
                C.You_feel(
                       "a bit silly gesturing the mirror in that direction.");
            do_react = 0;
        }
        if (do_react) {
            if (vis)
                C.pline("%s is frightened by its reflection.", C.Monnam(mtmp));
            C.monflee(mtmp, (C.rngSource(1184, 21), C.d(2, 4)), 0, 0);
        }
    } else if (!C.Blind) {
        if (mtmp.minvis && !C.See_invisible)
            ;
        else if ((mtmp.minvis && !C.perceives(mtmp.data))
                 /* redundant: can't get here if these are true */
                 || !C.haseyes(mtmp.data) || C.gn.notonhead || !mtmp.mcansee)
            C.pline("%s doesn't seem to notice %s reflection.", C.Monnam(mtmp),
                  C.mhis(mtmp));
        else
            C.pline("%s ignores %s reflection.", C.Monnam(mtmp), C.mhis(mtmp));
    }
    return C.ECMD_TIME;
}

export function use_bell(optr)
{
    let obj = optr.value;
    let mtmp;
    let wakem = 0, learno = 0,
            ordinary = (Number(Boolean(obj.otyp != C.BELL_OF_OPENING || !obj.spe))),
            invoking = (Number(Boolean(obj.otyp == C.BELL_OF_OPENING
                        && C.invocation_pos(C.u.ux, C.u.uy)
                        && !C.On_stairs(C.u.ux, C.u.uy))));

    ;
    C.You("ring %s.", C.the(C.xname(obj)));

    if (C.Underwater || (C.u.uswallow && ordinary)) {
        C.pline("But the sound is muffled.");

    } else if (invoking && ordinary) {
        /* needs to be recharged... */
        C.pline("But it makes no sound.");
        learno = 1; /* help player figure out why */

    } else if (ordinary) {
        if (obj.cursed && !(C.rngSource(1224, 22), C.rn2(4))
            /* note: once any of them are gone, we stop all of them */
            && !(C.svm.mvitals[C.PM_WOOD_NYMPH].mvflags & C.G_GONE)
            && !(C.svm.mvitals[C.PM_WATER_NYMPH].mvflags & C.G_GONE)
            && !(C.svm.mvitals[C.PM_MOUNTAIN_NYMPH].mvflags & C.G_GONE)
            && (mtmp = C.makemon(C.mkclass(C.S_NYMPH, 0), C.u.ux, C.u.uy,
                               C.NO_MINVENT | C.MM_NOMSG)) != 0) {
            C.You("summon %s!", C.a_monnam(mtmp));
            if (!C.obj_resists(obj, 93, 100)) {
                C.pline("%s shattered!", C.Tobjnam(obj, "have"));
                C.useup(obj);
                optr.value = 0;
            } else
                switch ((C.rngSource(1237, 22), C.rn2(3))) {
                default:
                    break;
                case 1:
                    C.mon_adjust_speed(mtmp, 2, 0);
                    break;
                case 2: /* no explanation; it just happens... */
                    C.gn.nomovemsg = "";
                    C.gm.multi_reason = 0;
                    C.nomul(-(C.rngSource(1246, 22), C.rnd(2)));
                    break;
                }
        }
        wakem = 1;

    } else {
        /* charged Bell of Opening */
        C.consume_obj_charge(obj, 1);

        if (C.u.uswallow) {
            if (!obj.cursed)
                C.openit();
            else
                C.pline1(C.nothing_happens);

        } else if (obj.cursed) {
            const mm = C.localRecord("struct nhcoord");

            mm.x = C.u.ux;
            mm.y = C.u.uy;
            C.mkundead(mm, 0, C.NO_MINVENT);
            wakem = 1;

        } else if (invoking) {
            C.pline("%s an unsettling shrill sound...", C.Tobjnam(obj, "issue"));
            obj.age = C.svm.moves;
            learno = 1;
            wakem = 1;

        } else if (obj.blessed) {
            let res = 0;

            if (C.uchain) {
                C.unpunish();
                res = 1;
            } else if (C.u.utrap && C.u.utraptype == C.TT_BURIEDBALL) {
                C.buried_ball_to_freedom();
                res = 1;
            }
            res += C.openit();
            switch (res) {
            case 0:
                C.pline1(C.nothing_happens);
                break;
            case 1:
                C.pline("%s opens...", C.Something);
                learno = 1;
                break;
            default:
                C.pline("Things open around you...");
                learno = 1;
                break;
            }

        } else { /* uncursed */
            if (C.findit() != 0)
                learno = 1;
            else
                C.pline1(C.nothing_happens);
        }

    } /* charged BofO */

    if (learno) {
        C.makeknown(C.BELL_OF_OPENING);
        obj.known = 1;
    }
    if (wakem)
        C.wake_nearby(1);
}

export function use_candelabrum(obj)
{
    let s = (obj.spe != 1) ? "candles" : "candle";

    if (obj.lamplit) {
        C.You("snuff the %s.", s);
        C.end_burn(obj, 1);
        return;
    }
    if (obj.spe <= 0) {
        let otmp;

        C.pline("This %s has no %s.", C.xname(obj), s);
        /* only output tip if candles are in inventory */
        for (otmp = C.gi.invent; otmp; otmp = otmp.nobj)
            if (C.Is_candle(otmp))
                break;
        if (otmp)
            C.pline("To attach candles, apply them instead of the %s.",
                  C.xname(obj));
        return;
    }
    if (C.Underwater) {
        C.You("cannot make fire under water.");
        return;
    }
    if (C.u.uswallow || obj.cursed) {
        if (!C.Blind)
            C.pline_The("%s %s for a moment, then %s.", s, C.vtense(s, "flicker"),
                      C.vtense(s, "die"));
        return;
    }
    if (obj.spe < 7) {
        C.There("%s only %d %s in %s.", C.vtense(s, "are"), obj.spe, s,
              C.the(C.xname(obj)));
        if (!C.Blind)
            C.pline("%s lit.  %s dimly.", obj.spe == 1 ? "It is" : "They are",
                  C.Tobjnam(obj, "shine"));
    } else {
        C.pline("%s's %s burn%s", C.The(C.xname(obj)), s,
              (C.Blind ? "." : " brightly!"));
    }
    if (!C.invocation_pos(C.u.ux, C.u.uy) || C.On_stairs(C.u.ux, C.u.uy)) {
        C.pline_The("%s %s being rapidly consumed!", s, C.vtense(s, "are"));
        /* this used to be obj->age /= 2, rounding down; an age of
           1 would yield 0, confusing begin_burn() and producing an
           unlightable, unrefillable candelabrum; round up instead */
        obj.age = C.div((obj.age + 1n) , 2n);

        /* to make absolutely sure the game doesn't become unwinnable as
           a consequence of a broken candelabrum */
        if (obj.age == 0) {
            C.impossible("Candelabrum with candles but no fuel?");
            obj.age = 1;
        }
    } else {
        if (obj.spe == 7) {
            if (C.Blind)
                C.pline("%s a strange warmth!", C.Tobjnam(obj, "radiate"));
            else
                C.pline("%s with a strange light!", C.Tobjnam(obj, "glow"));
        }
        obj.known = 1;
    }
    C.begin_burn(obj, 0);
}

export function use_candle(optr)
{
    let obj = optr.value;
    let otmp;
    let s = (obj.quan != 1) ? "candles" : "candle";
    let qbuf = C.stackAlloc(128), qsfx = C.stackAlloc(128), q;
    let was_lamplit;

    if (C.u.uswallow) {
        C.You(no_elbow_room);
        return;
    }

    /* obj is the candle; otmp is the candelabrum */
    otmp = C.carrying(C.CANDELABRUM_OF_INVOCATION);
    if (!otmp || otmp.spe == 7) {
        C.callLocal(use_lamp, obj);
        return;
    }

    /* first, minimal candelabrum suffix for formatting candles */
    C.Sprintf(qsfx, " to\x1b%s?", C.thesimpleoname(otmp));
    /* next, format the candles as a prefix for the candelabrum */
    C.safe_qbuf(qbuf, "Attach ", qsfx, obj, C.yname, C.thesimpleoname, s);
    /* strip temporary candelabrum suffix */
    if ((q = C.strstri(qbuf, " to\x1b")) != 0)
        C.Strcpy(q, " to ");
    /* last, format final "attach candles to candelabrum?" query */
    if (C.y_n(C.safe_qbuf(qbuf, qbuf, "?", otmp, C.yname, C.thesimpleoname, "it"))
        == 110) {
        C.callLocal(use_lamp, obj);
        return;
    } else {
        if (C.long(otmp.spe) + obj.quan > 7n) {
            obj = C.splitobj(obj, 7n - C.long(otmp.spe));
            /* avoid a grammatical error if obj->quan gets
               reduced to 1 candle from more than one */
            s = (obj.quan != 1) ? "candles" : "candle";
        } else
            optr.value = 0;

        /* The candle's age field doesn't correctly reflect the amount
           of fuel in it while it's lit, because the fuel is measured
           by the timer. So to get accurate age updating, we need to
           end the burn temporarily while attaching the candle. */
        was_lamplit = obj.lamplit;
        if (was_lamplit)
            C.end_burn(obj, 1);

        C.You("attach %ld%s %s to %s.", obj.quan, !otmp.spe ? "" : " more", s,
            C.the(C.xname(otmp)));
        if (!otmp.spe || otmp.age > obj.age)
            otmp.age = obj.age;
        otmp.spe += C.int(obj.quan);
        if (otmp.lamplit && !was_lamplit)
            C.pline_The("new %s magically %s!", s, C.vtense(s, "ignite"));
        else if (!otmp.lamplit && was_lamplit)
            C.pline("%s out.", (obj.quan > 1n) ? "They go" : "It goes");
        if (obj.unpaid) {
            let shkp
                               = C.shop_keeper(C.byte(C.in_rooms(C.u.ux, C.u.uy, C.SHOPBASE)).value);

            ;
            C.verbalize("You %s %s, you bought %s!",
                      otmp.lamplit ? "burn" : "use",
                      (obj.quan > 1n) ? "them" : "it",
                      (obj.quan > 1n) ? "them" : "it");
        }
        if (obj.quan < 7n && otmp.spe == 7)
            C.pline("%s now has seven%s candles attached.", C.The(C.xname(otmp)),
                  otmp.lamplit ? " lit" : "");
        /* candelabrum's light range might increase */
        if (otmp.lamplit)
            C.obj_merge_light_sources(otmp, otmp);
        /* candles are no longer a separate light source */
        /* candles are now gone */
        C.useupall(obj);
        /* candelabrum's weight is changing */
        otmp.owt = C.weight(otmp);
        C.update_inventory();
    }
}

/* call in drop, throw, and put in box, etc. */

export function snuff_candle(otmp)
{
    let candle = C.Is_candle(otmp);

    if ((candle || otmp.otyp == C.CANDELABRUM_OF_INVOCATION)
        && otmp.lamplit) {
        let buf = C.stackAlloc(256);
        const x = C.localScalar("short");
        const y = C.localScalar("short");
        let many = candle ? (otmp.quan > 1n) : (otmp.spe > 1);

        C.get_obj_location(otmp, x, y, 0);
        if (otmp.where == C.OBJ_MINVENT ? C.cansee(x.value, y.value) : !C.Blind)
            C.pline("%s%scandle%s flame%s extinguished.", C.Shk_Your(buf, otmp),
                  (candle ? "" : "candelabrum's "), (many ? "s'" : "'s"),
                  (many ? "s are" : " is"));
        C.end_burn(otmp, 1);
        return 1;
    }
    return 0;
}

/* called when lit lamp is hit by water or put into a container or
   you've been swallowed by a monster; obj might be in transit while
   being thrown or dropped so don't assume that its location is valid */

export function snuff_lit(obj)
{
    const x = C.localScalar("short");
    const y = C.localScalar("short");

    if (obj.lamplit) {
        if (obj.otyp == C.OIL_LAMP || obj.otyp == C.MAGIC_LAMP
            || obj.otyp == C.BRASS_LANTERN || obj.otyp == C.POT_OIL) {
            C.get_obj_location(obj, x, y, 0);
            if (obj.where == C.OBJ_MINVENT ? C.cansee(x.value, y.value) : !C.Blind)
                C.pline("%s %s out!", C.Yname2(obj), C.otense(obj, "go"));
            C.end_burn(obj, 1);
            return 1;
        }
        if (C.callLocal(snuff_candle, obj))
            return 1;
    }
    return 0;
}

/* called when lit object is hit by water */

export function splash_lit(obj)
{
    let result, dunk = 0;

    /* lantern won't be extinguished by a rust trap or rust monster attack
       but will be if submerged or placed into a container or swallowed by
       a monster (for mobile light source handling, not because it ought
       to stop being lit in all those situations...) */
    if (obj.lamplit && obj.otyp == C.BRASS_LANTERN) {
        let mtmp;
        let useeit = 0, uhearit = 0, snuff = 1;

        if (obj.where == C.OBJ_INVENT) {
            useeit = !C.Blind;
            uhearit = !C.Deaf;
            /* underwater light sources aren't allowed but if hero
               is just entering water, Underwater won't be set yet */
            dunk = (Number(Boolean(C.is_pool(C.u.ux, C.u.uy)
                    && ((!C.Levitation && !C.Flying && !C.Wwalking)
                        || C.Is_waterlevel(C.u.uz)))));
            snuff = 0;
        } else if (obj.where == C.OBJ_MINVENT
                   /* don't assume that lit lantern has been swallowed;
                      a nymph might have stolen it or picked it up */
                   && ((mtmp = obj.ocarry), C.humanoid(mtmp.data))) {
            const x = C.localScalar("short");
            const y = C.localScalar("short");

            useeit = Number(Boolean(C.get_obj_location(obj, x, y, 0) && C.cansee(x.value, y.value)));
            uhearit = Number(Boolean(C.couldsee(x.value, y.value) && C.distu(x.value, y.value) < 5 * 5));
            dunk = (Number(Boolean(C.is_pool(mtmp.mx, mtmp.my)
                    && ((!C.is_flyer(mtmp.data) && !C.is_floater(mtmp.data))
                        || C.Is_waterlevel(C.u.uz)))));
            snuff = 0;
            if (useeit)
                C.set_msg_xy(x.value, y.value);
        }

        if (useeit || uhearit)
            C.pline("%s %s%s%s.", C.Yname2(obj),
                  uhearit ? "crackles" : "",
                  (uhearit && useeit) ? " and " : "",
                  useeit ? "flickers" : "");
        if (!dunk && !snuff)
            return 0;
    }

    result = C.callLocal(snuff_lit, obj);

    /* this is simpler when we wait until after lantern has been snuffed */
    if (dunk) {
        /* drain some of the battery but don't short it out entirely */
        obj.age -= (obj.age > 200n) ? 100n : (C.div(obj.age , 2n));
    }
    return result;
}

/* Called when potentially lightable object is affected by fire_damage().
   Return TRUE if object becomes lit and FALSE otherwise --ALI */

export function catch_lit(obj)
{
    const x = C.localScalar("short");
    const y = C.localScalar("short");

    if (!obj.lamplit && C.ignitable(obj) && C.get_obj_location(obj, x, y, 0)) {
        if (((obj.otyp == C.MAGIC_LAMP /* spe==0 => no djinni inside */
              /* spe==0 => no candles attached */
              || obj.otyp == C.CANDELABRUM_OF_INVOCATION) && obj.spe == 0)
            /* age_is_relative && age==0 && still-exists means out of fuel */
            || (C.age_is_relative(obj) && obj.age == 0)
            /* lantern is classified as ignitable() but not by fire */
            || obj.otyp == C.BRASS_LANTERN)
            return 0;
        if (obj.otyp == C.CANDELABRUM_OF_INVOCATION && obj.cursed)
            return 0;
        if ((obj.otyp == C.OIL_LAMP || obj.otyp == C.MAGIC_LAMP)
            /* once lit, cursed lamp is as good as non-cursed one, so failure
               to light is a minor inconvenience to make cursed be worse */
            && obj.cursed && !(C.rngSource(1595, 28), C.rn2(2)))
            return 0;

        if (obj.where == C.OBJ_INVENT || C.cansee(x.value, y.value)) {
            if (obj.where == C.OBJ_FLOOR && C.cansee(x.value, y.value))
                C.set_msg_xy(x.value, y.value);
            C.pline("%s %s %s", C.Yname2(obj),
                  /* "catches light!" or "feels warm." */
                  C.otense(obj, C.Blind ? "feel" : "catch"),
                  C.Blind ? "warm." : "light!");
        }
        if (obj.otyp == C.POT_OIL)
            C.makeknown(obj.otyp);
        if (C.carried(obj) && obj.unpaid && C.costly_spot(C.u.ux, C.u.uy)) {
            let shkp
                               = C.shop_keeper(C.byte(C.in_rooms(C.u.ux, C.u.uy, C.SHOPBASE)).value);

            /* if it catches while you have it, then it's your tough luck */
            C.check_unpaid(obj);
            ;
            C.verbalize("That's in addition to the cost of %s %s, of course.",
                      C.yname(obj),
                      (obj.quan == 1n) ? "itself" : "themselves");
            C.bill_dummy_object(obj);
        }
        C.begin_burn(obj, 0);
        return 1;
    }
    return 0;
}

/* light a lamp or candle */

export function use_lamp(obj)
{
    let buf = C.stackAlloc(256);
    let lamp = (obj.otyp == C.OIL_LAMP
                        || obj.otyp == C.MAGIC_LAMP) ? "lamp"
                       : (obj.otyp == C.BRASS_LANTERN) ? "lantern"
                         : 0;

    /*
     * When blind, lamps' and candles' on/off state can be distinguished
     * by heat.  For brass lantern assume that there is an on/off switch
     * that can be felt.
     */

    if (obj.lamplit) {
        if (lamp) /* lamp or lantern */
            C.pline("%s%s is now off.", C.Shk_Your(buf, obj), lamp);
        else
            C.You("snuff out %s.", C.yname(obj));
        C.end_burn(obj, 1);
        return;
    }
    if (C.Underwater) {
        C.pline("%s.",
              !C.Is_candle(obj) ? "This is not a diving lamp"
                              : "Sorry, fire and water don't mix");
        return;
    }
    /* magic lamps with an spe == 0 (wished for) cannot be lit */
    if ((!C.Is_candle(obj) && obj.age == 0)
        || (obj.otyp == C.MAGIC_LAMP && obj.spe == 0)) {
        if (obj.otyp == C.BRASS_LANTERN) {
            if (!C.Blind)
                C.Your("lantern is out of power.");
            else
                C.pline("%s", C.nothing_seems_to_happen);
        } else {
            C.pline("This %s has no oil.", C.xname(obj));
        }
        return;
    }
    if (obj.cursed && !(C.rngSource(1669, 29), C.rn2(2))) {
        if ((obj.otyp == C.OIL_LAMP || obj.otyp == C.MAGIC_LAMP) && !(C.rngSource(1670, 29), C.rn2(3))) {
            C.pline_The("lamp spills and covers your %s with oil.",
                      C.fingers_or_gloves(1));
            C.make_glib(C.int((C.Glib & C.TIMEOUT)) + (C.rngSource(1673, 29), C.d(2, 10)));
        } else if (!C.Blind) {
            C.pline("%s for a moment, then %s.", C.Tobjnam(obj, "flicker"),
                  C.otense(obj, "die"));
        } else {
            C.pline("%s", C.nothing_seems_to_happen);
        }
    } else {
        if (lamp) { /* lamp or lantern */
            C.check_unpaid(obj);
            C.pline("%s%s is now on.", C.Shk_Your(buf, obj), lamp);
        } else { /* candle(s) */
            C.pline("%s flame%s %s%s", C.s_suffix(C.Yname2(obj)), C.plur(obj.quan),
                  C.otense(obj, "burn"), C.Blind ? "." : " brightly!");
            if (obj.unpaid && C.costly_spot(C.u.ux, C.u.uy)
                && obj.age == 20n * C.long(C.objects[obj.otyp].oc_cost)) {
                let ithem = (obj.quan > 1n) ? "them" : "it";
                let shkp
                               = C.shop_keeper(C.byte(C.in_rooms(C.u.ux, C.u.uy, C.SHOPBASE)).value);

                ;
                C.verbalize("You burn %s, you bought %s!", ithem, ithem);
                C.bill_dummy_object(obj);
            }
        }
        C.begin_burn(obj, 0);
    }
}

export function light_cocktail(optr)
{
    let obj = optr.value; /* obj is a potion of oil */
    let buf = C.stackAlloc(256);
    let split1off;

    if (C.u.uswallow) {
        C.You(no_elbow_room);
        return;
    }

    if (obj.lamplit) {
        C.You("snuff the lit potion.");
        C.end_burn(obj, 1);
        /*
         * Free & add to re-merge potion.  This will average the
         * age of the potions.  Not exactly the best solution,
         * but its easy.  Don't do that unless obj is not worn (uwep,
         * uswapwep, or uquiver) because if wielded and other oil is
         * quivered a "null obj after quiver merge" panic will occur.
         */
        if (!obj.owornmask) {
            C.freeinv(obj);
            optr.value = C.addinv(obj);
        }
        return;
    } else if (C.Underwater) {
        C.There("is not enough oxygen to sustain a fire.");
        return;
    }

    split1off = (obj.quan > 1n);
    if (split1off)
        obj = C.splitobj(obj, 1n);

    C.You("light %spotion.%s", C.shk_your(buf, obj),
        C.Blind ? "" : "  It gives off a dim light.");

    if (obj.unpaid && C.costly_spot(C.u.ux, C.u.uy)) {
        let shkp  = C.shop_keeper(C.byte(C.in_rooms(C.u.ux, C.u.uy,
                                                             C.SHOPBASE)).value);

        /* Normally, we shouldn't both partially and fully charge
         * for an item, but (Yendorian Fuel) Taxes are inevitable...
         */
        C.check_unpaid(obj);
        ;
        C.verbalize("That's in addition to the cost of the potion, of course.");
        C.bill_dummy_object(obj);
    }
    C.makeknown(obj.otyp);

    C.begin_burn(obj, 0); /* after shop billing */
    if (split1off) {
        C.obj_extract_self(obj); /* free from inv */
        obj.nomerge = 1;
        obj = C.hold_another_object(obj, "You drop %s!", C.doname(obj),
                                  0);
        if (obj)
            obj.nomerge = 0;
    }
    optr.value = obj;
}

/* getobj callback for object to be rubbed - not selecting a secondary object
   to rub on a gray stone or rub jelly on */

export function rub_ok(obj)
{
    if (!obj)
        return C.GETOBJ_EXCLUDE;

    if (obj.otyp == C.OIL_LAMP || obj.otyp == C.MAGIC_LAMP
        || obj.otyp == C.BRASS_LANTERN || C.is_graystone(obj)
        || obj.otyp == C.LUMP_OF_ROYAL_JELLY)
        return C.GETOBJ_SUGGEST;

    return C.GETOBJ_EXCLUDE;
}

/* the #rub command */

export function dorub()
{
    const obj = C.localScalar("struct obj *");

    if (C.nohands(C.gy.youmonst.data)) {
        C.You("aren't able to rub anything without hands.");
        return C.ECMD_OK;
    }
    obj.value = C.getobj("rub", rub_ok, C.GETOBJ_NOFLAGS);
    if (!obj.value)
        return C.ECMD_CANCEL;
    if (obj.value.oclass == C.GEM_CLASS || obj.value.oclass == C.FOOD_CLASS) {
        if (C.is_graystone(obj.value)) {
            return C.callLocal(use_stone, obj.value);
        } else if (obj.value.otyp == C.LUMP_OF_ROYAL_JELLY) {
            return C.callLocal(use_royal_jelly, obj);
        } else {
            C.pline("Sorry, I don't know how to use that.");
            return C.ECMD_OK;
        }
    }
    if (obj.value != C.uwep) {
        if (C.wield_tool(obj.value, "rub")) {
            C.cmdq_add_ec(C.CQ_CANNED, dorub);
            C.cmdq_add_key(C.CQ_CANNED, obj.value.invlet);
            return C.ECMD_TIME;
        }
        return C.ECMD_OK;
    }

    /* now uwep is obj */
    if (C.uwep.otyp == C.MAGIC_LAMP) {
        if (C.uwep.spe > 0 && !(C.rngSource(1817, 32), C.rn2(3))) {
            C.check_unpaid_usage(C.uwep, 1); /* unusual item use */
            /* bones preparation:  perform the lamp transformation
               before releasing the djinni in case the latter turns out
               to be fatal (a hostile djinni has no chance to attack yet,
               but an indebted one who grants a wish might bestow an
               artifact which blasts the hero with lethal results) */
            C.uwep.otyp = C.OIL_LAMP;
            C.uwep.spe = 0; /* for safety */
            C.uwep.age = (C.rngSource(1826, 32), (C.rn2(500) + (1000)));
            if (C.uwep.lamplit)
                C.begin_burn(C.uwep, 1);
            C.djinni_from_bottle(C.uwep);
            C.makeknown(C.MAGIC_LAMP);
            C.update_inventory();
        } else if ((C.rngSource(1832, 32), C.rn2(2))) {
            C.You("%s smoke.", !C.Blind ? "see a puff of" : "smell");
        } else
            C.pline1(C.nothing_happens);
    } else if (obj.value.otyp == C.BRASS_LANTERN) {
        /* message from Adventure */
        C.pline("Rubbing the electric lamp is not particularly rewarding.");
        C.pline("Anyway, nothing exciting happens.");
    } else
        C.pline1(C.nothing_happens);
    return C.ECMD_TIME;
}

/* the #jump command */

export function dojump()
{
    /* Physical jump */
    return C.callLocal(jump, 0);
}

const jAny  = 0, /* any direction => magical jump */
    jHorz = 1,
    jVert = 2,
    jDiag = 3  /* jHorz|jVert */;

/* callback routine for walk_path() */

export function check_jump(arg, x, y)
{
    let traj = C.ref("int", arg).value;
    let lev = C.levl[x][y];

    if (C.Passes_walls)
        return 1;
    if (C.IS_STWALL(lev.typ))
        return 0;
    if (C.IS_DOOR(lev.typ)) {
        if (C.closed_door(x, y))
            return 0;
        if ((lev.doormask & C.D_ISOPEN) != 0 && traj != jAny
            /* reject diagonal jump into or out-of or through open door */
            && (traj == jDiag
                /* reject horizontal jump through horizontal open door
                   and non-horizontal (ie, vertical) jump through
                   non-horizontal (vertical) open door */
                || ((traj & jHorz) != 0) == (lev.horizontal != 0)))
            return 0;
        /* empty doorways aren't restricted */
    }
    /* let giants jump over boulders (what about Flying?
       and is there really enough head room for giants to jump
       at all, let alone over something tall?) */
    if (C.sobj_at(C.BOULDER, x, y) && !C.throws_rocks(C.gy.youmonst.data))
        return 0;
    return 1;
}

export function is_valid_jump_pos(x, y, magic, showmsg)
{
    if (!magic && !(C.HJumping & ~C.INTRINSIC) && !C.EJumping && C.distu(x, y) != 5) {
        /* The Knight jumping restriction still applies when riding a
         * horse.  After all, what shape is the knight piece in chess?
         */
        if (showmsg)
            C.pline("Illegal move!");
        return 0;
    } else if (C.distu(x, y) > (magic ? 6 + magic * 3 : 9)) {
        if (showmsg)
            C.pline("Too far!");
        return 0;
    } else if (!C.isok(x, y)) {
        if (showmsg)
            C.You("cannot jump there!");
        return 0;
    } else if (!C.cansee(x, y)) {
        if (showmsg)
            C.You("cannot see where to land!");
        return 0;
    } else {
        const uc = C.localRecord("struct nhcoord"), tc = C.localRecord("struct nhcoord");
        let lev = C.levl[C.u.ux][C.u.uy];
        /* we want to categorize trajectory for use in determining
           passage through doorways: horizontal, vertical, or diagonal;
           since knight's jump and other irregular directions are
           possible, we flatten those out to simplify door checks */
        let diag;
        const traj = C.localScalar("int");
        let dx = x - C.u.ux, dy = y - C.u.uy,
                ax = C.abs(dx), ay = C.abs(dy);

        /* diag: any non-orthogonal destination classified as diagonal */
        diag = (magic || C.Passes_walls || (!dx && !dy)) ? jAny
               : !dy ? jHorz : !dx ? jVert : jDiag;
        /* traj: flatten out the trajectory => some diagonals re-classified */
        if (ax >= 2 * ay)
            ay = 0;
        else if (ay >= 2 * ax)
            ax = 0;
        traj.value = (magic || C.Passes_walls || (!ax && !ay)) ? jAny
               : !ay ? jHorz : !ax ? jVert : jDiag;
        /* walk_path doesn't process the starting spot;
           this is iffy:  if you're starting on a closed door spot,
           you _can_ jump diagonally from doorway (without needing
           Passes_walls); that's intentional but is it correct? */
        if (diag == jDiag && C.IS_DOOR(lev.typ)
            && (lev.doormask & C.D_ISOPEN) != 0
            && (traj.value == jDiag
                || ((traj.value & jHorz) != 0) == (lev.horizontal != 0))) {
            if (showmsg)
                C.You_cant("jump diagonally out of a doorway.");
            return 0;
        }
        uc.x = C.u.ux, uc.y = C.u.uy;
        tc.x = x, tc.y = y; /* target */
        if (!C.walk_path(uc, tc, check_jump, traj)) {
            if (showmsg)
                C.There("is an obstacle preventing that jump.");
            return 0;
        }
    }
    return 1;
}

export function get_valid_jump_position(x, y)
{
    return (Number(Boolean(C.isok(x, y)
            && (C.ACCESSIBLE(C.levl[x][y].typ) || C.Passes_walls)
            && C.callLocal(is_valid_jump_pos, x, y, C.gj.jumping_is_magic, 0))));
}

export function display_jump_positions(on_off)
{
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        C.tmp_at(C.DISP_BEAM, C.cmap_to_glyph(C.S_goodpos));
        for (dx = -4; dx <= 4; dx++)
            for (dy = -4; dy <= 4; dy++) {
                x = dx + C.u.ux;
                y = dy + C.u.uy;
                if (C.callLocal(get_valid_jump_position, x, y) && !C.u_at(x, y))
                    C.tmp_at(x, y);
            }
    } else {
        /* off */
        C.tmp_at(C.DISP_END, 0);
    }
}

export function jump(magic)
/* 0=Physical, otherwise skill level */
{
    const cc = C.localRecord("struct nhcoord");

    /* attempt "jumping" spell if hero has no innate jumping ability */
    if (!magic && !C.Jumping && C.known_spell(C.SPE_JUMPING) >= C.spe_Fresh)
        return C.spelleffects(C.SPE_JUMPING, 0, 0);

    if (!magic && (C.nolimbs(C.gy.youmonst.data) || C.slithy(C.gy.youmonst.data))) {
        /* normally (nolimbs || slithy) implies !Jumping,
           but that isn't necessarily the case for knights */
        C.You_cant("jump; you have no legs!");
        return C.ECMD_OK;
    } else if (!magic && !C.Jumping) {
        C.You_cant("jump very far.");
        return C.ECMD_OK;

    /* if steed is immobile, can't do physical jump but can do spell one */
    } else if (!magic && C.u.usteed && C.stucksteed(0)) {
        /* stucksteed gave "<steed> won't move" message */
        return C.ECMD_OK;
    } else if (C.u.uswallow) {
        if (magic) {
            C.You("bounce around a little.");
            return C.ECMD_TIME;
        }
        C.pline("You've got to be kidding!");
        return C.ECMD_OK;
    } else if (C.u.uinwater) {
        if (magic) {
            C.You("swish around a little.");
            return C.ECMD_TIME;
        }
        C.pline("This calls for swimming, not jumping!");
        return C.ECMD_OK;
    } else if (C.u.ustuck) {
        if (C.u.ustuck.mtame && !C.Conflict && !C.u.ustuck.mconf) {
            let mtmp = C.u.ustuck;

            C.set_ustuck(0);
            C.You("pull free from %s.", C.mon_nam(mtmp));
            return C.ECMD_TIME;
        }
        if (magic) {
            C.You("writhe a little in the grasp of %s!", C.mon_nam(C.u.ustuck));
            return C.ECMD_TIME;
        }
        C.You("cannot escape from %s!", C.mon_nam(C.u.ustuck));
        return C.ECMD_OK;
    } else if (C.Levitation || C.Is_airlevel(C.u.uz) || C.Is_waterlevel(C.u.uz)) {
        if (magic) {
            C.You("flail around a little.");
            return C.ECMD_TIME;
        }
        C.You("don't have enough traction to jump.");
        return C.ECMD_OK;
    } else if (!magic && C.near_capacity() > C.UNENCUMBERED) {
        C.You("are carrying too much to jump!");
        return C.ECMD_OK;
    } else if (!magic && (C.u.uhunger <= 100 || C.ACURR(C.A_STR) < 6)) {
        C.You("lack the strength to jump!");
        return C.ECMD_OK;
    } else if (!magic && C.Wounded_legs) {
        C.legs_in_no_shape("jumping", C.u.usteed != 0);
        return C.ECMD_OK;
    } else if (C.u.usteed && C.u.utrap) {
        C.pline("%s is stuck in a trap.", C.Monnam(C.u.usteed));
        return C.ECMD_OK;
    }

    C.pline("Where do you want to jump?");
    cc.x = C.u.ux;
    cc.y = C.u.uy;
    C.gj.jumping_is_magic = magic;
    C.getpos_sethilite(display_jump_positions, get_valid_jump_position);
    if (C.getpos(cc, 1, "the desired position") < 0)
        return C.ECMD_CANCEL; /* user pressed ESC */
    if (!C.callLocal(is_valid_jump_pos, cc.x, cc.y, magic, 1)) {
        return C.ECMD_FAIL;
    } else if (C.u.usteed && C.u_at(cc.x, cc.y)) {
        C.pline("%s isn't capable of jumping in place.", C.YMonnam(C.u.usteed));
        return C.ECMD_FAIL;
    } else {
        const uc = C.localRecord("struct nhcoord");
        let side;
        const range = C.localScalar("int");
        let  temp;
        let wastrapped = 0;

        if (C.u.utrap) {
            wastrapped = 1;
            switch (C.u.utraptype) {
            case C.TT_BEARTRAP:
                side = (C.rngSource(2080, 38), C.rn2(3)) ? C.LEFT_SIDE : C.RIGHT_SIDE;
                C.You("rip yourself free of the bear trap!  Ouch!");
                C.losehp((C.Half_physical_damage ? Math.trunc(C.div(((C.rngSource(2082, 38), C.rnd(10)) + 1) , 2)) : (C.rngSource(2082, 38), C.rnd(10))), "jumping out of a bear trap",
                       C.KILLED_BY);
                C.set_wounded_legs(side, (C.rngSource(2084, 38), (C.rn2(1000) + (500))));
                break;
            case C.TT_PIT:
                C.You("leap from the pit!");
                break;
            case C.TT_WEB:
                C.You("tear the web apart as you pull yourself free!");
                C.deltrap(C.t_at(C.u.ux, C.u.uy));
                break;
            case C.TT_LAVA:
                C.You("pull yourself above the %s!", C.hliquid("lava"));
                cc.x = C.u.ux, cc.y = C.u.uy; /* take u_at() 'if' below */
                break;
            case C.TT_BURIEDBALL:
            case C.TT_INFLOOR:
                C.You("strain your %s, but you're still %s.",
                    C.makeplural(C.body_part(C.LEG)),
                    (C.u.utraptype == C.TT_INFLOOR)
                        ? "stuck in the floor"
                        : "attached to the buried ball");
                C.set_wounded_legs(C.LEFT_SIDE, (C.rngSource(2104, 38), (C.rn2(10) + (11))));
                C.set_wounded_legs(C.RIGHT_SIDE, (C.rngSource(2105, 38), (C.rn2(10) + (11))));
                return C.ECMD_TIME;
            default:
                C.impossible("Jumping out of strange trap (%d)?", C.u.utraptype);
                break;
            }
            /* if we reach here, hero is no longer trapped */
            C.reset_utrap(1);
        }
        /* jumping on hero's same spot doesn't use walk_path() and isn't
           allowed when riding (handled above) */
        if (C.u_at(cc.x, cc.y)) {
            let t;

            /* escaping from a trap takes precedence over jumping in place */
            if (wastrapped) {
                C.morehungry((C.rngSource(2121, 38), C.rnd(10)));
                return C.ECMD_TIME;
            }
            /* jumping in place on a trap will trigger it */
            if ((t = C.t_at(cc.x, cc.y)) != 0) {
                C.You("jump up and %s back down.", !C.Flying ? "come" : "fly");
                C.dotrap(t, C.FORCETRAP | C.TOOKPLUNGE);
                return C.ECMD_TIME;
            }
            /* jumping in place takes no time and doesn't exercise anything */
            C.You("%s.", C.Hallucination ? "hop up and down a bit"
                                     : "decide not to jump after all");
            return C.ECMD_OK;
        }

        /*
         * Check the path from uc to cc, calling hurtle_step at each
         * location.  The final position actually reached will be
         * in cc.
         */
        uc.x = C.u.ux;
        uc.y = C.u.uy;
        /* calculate max(abs(dx), abs(dy)) as the range */
        range.value = cc.x - uc.x;
        if (range.value < 0)
            range.value = -range.value;
        temp = cc.y - uc.y;
        if (temp < 0)
            temp = -temp;
        if (range.value < temp)
            range.value = temp;
        C.walk_path(uc, cc, C.hurtle_jump, range);
        /* hurtle_jump -> hurtle_step results in <u.ux,u.uy> == <cc.x,cc.y>
         * and usually moves the ball if punished, but does not handle all
         * the effects of landing on the final position.
         */
        C.teleds(cc.x, cc.y, C.TELEDS_NO_FLAGS);
        C.nomul(-1);
        C.gm.multi_reason = "jumping around";
        C.gn.nomovemsg = "";
        C.morehungry((C.rngSource(2161, 38), C.rnd(25)));
        return C.ECMD_TIME;
    }
}

export function tinnable(corpse)
{
    if (corpse.oeaten)
        return 0;
    if (!C.mons[corpse.corpsenm].cnutrit)
        return 0;
    return 1;
}

export function use_tinning_kit(obj)
{
    let corpse, can;
    let mptr;

    /* This takes only 1 move.  If this is to be changed to take many
     * moves, we've got to deal with decaying corpses...
     */
    if (obj.spe <= 0) {
        C.You("seem to be out of tins.");
        return;
    }
    if (!(corpse = C.floorfood("tin", 2)))
        return;
    if (corpse.oeaten) {
        C.You("cannot tin %s which is partly eaten.", C.something);
        return;
    }
    mptr = C.mons[corpse.corpsenm];
    if (C.touch_petrifies(mptr) && !C.Stone_resistance && !C.uarmg) {
        let kbuf = C.stackAlloc(256);
        let corpse_name = C.an(C.cxname(corpse));

        if (C.poly_when_stoned(C.gy.youmonst.data)) {
            C.You("tin %s without wearing gloves.", corpse_name);
            C.byte(kbuf + (0)).value = 0;
        } else {
            C.pline("Tinning %s without wearing gloves is a fatal mistake...",
                  corpse_name);
            C.Sprintf(kbuf, "trying to tin %s without gloves", corpse_name);
        }
        C.instapetrify(kbuf);
    }
    if (C.is_rider(mptr)) {
        if (C.revive_corpse(corpse))
            C.verbalize("Yes...  But War does not preserve its enemies...");
        else
            C.pline_The("corpse evades your grasp.");
        return;
    }
    if (mptr.cnutrit == 0) {
        C.pline("That's too insubstantial to tin.");
        return;
    }
    C.consume_obj_charge(obj, 1);

    if ((can = C.mksobj(C.TIN, 0, 0)) != 0) {
        const you_buy_it = "You tin it, you bought it!";

        can.corpsenm = corpse.corpsenm;
        can.cursed = obj.cursed;
        can.blessed = obj.blessed;
        can.owt = C.weight(can);
        can.known = 1;
        /* Mark tinned tins. No spinach allowed... */
        C.set_tin_variety(can, C.HOMEMADE_TIN);
        if (C.carried(corpse)) {
            if (corpse.unpaid) {
                let shkp  = C.shop_keeper(C.byte(C.in_rooms(
                                                       C.u.ux, C.u.uy, C.SHOPBASE)).value);

                ;
                C.verbalize(you_buy_it);
            }
            C.useup(corpse);
        } else {
            if (C.costly_spot(corpse.ox, corpse.oy) && !corpse.no_charge) {
                let shkp
                   = C.shop_keeper(C.byte(C.in_rooms(corpse.ox, corpse.oy, C.SHOPBASE)).value);

                ;
                C.verbalize(you_buy_it);
            }
            C.useupf(corpse, 1n);
        }
        C.hold_another_object(can, "You make, but cannot pick up, %s.",
                                   C.doname(can), 0);
    } else
        C.impossible("Tinning failed.");
}

export function use_unicorn_horn(optr)
{
/* number of properties we're dealing with */
    let idx, val, val_limit, trouble_count, unfixable_trbl, did_prop;
    let trouble_list = C.localArray("int", 7);
    let obj = (optr ? optr.value : 0);

    if (obj && obj.cursed) {
        let lcount = C.long((C.rngSource(2267, 41), (C.rn2(90) + (10))));

        switch (C.div((C.rngSource(2269, 41), C.rn2(13)) , 2)) { /* case 6 is half as likely as the others */
        case 0:
            C.make_sick((C.Sick & C.TIMEOUT) ? C.div((C.Sick & C.TIMEOUT) , 3n) + 1n
                                       : C.long((C.rngSource(2272, 41), (C.rn2(C.ACURR(C.A_CON)) + (20)))),
                      C.xname(obj), 1, C.SICK_NONVOMITABLE);
            break;
        case 1:
            C.make_blinded(C.BlindedTimeout + lcount, 1);
            break;
        case 2:
            if (!C.Confusion)
                C.You("suddenly feel %s.",
                    C.Hallucination ? "trippy" : "confused");
            C.make_confused((C.HConfusion & C.TIMEOUT) + lcount, 1);
            break;
        case 3:
            C.make_stunned((C.HStun & C.TIMEOUT) + lcount, 1);
            break;
        case 4:
            if (C.Vomiting)
                C.vomit();
            else
                C.make_vomiting(14n, 0);
            break;
        case 5:
            C.make_hallucinated((C.HHallucination & C.TIMEOUT) + lcount,
                                     1, 0n);
            break;
        case 6:
            if (C.Deaf) /* make_deaf() won't give feedback when already deaf */
                C.pline("%s", C.nothing_seems_to_happen);
            C.make_deaf((C.HDeaf & C.TIMEOUT) + lcount, 1);
            break;
        }
        return;
    }

    trouble_count = unfixable_trbl = did_prop = 0;

    /* collect property troubles */
    if (((C.Sick && !(C.Sick & ~C.TIMEOUT)) ? (C.Sick & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.SICK);
    if (((C.HBlinded && !(C.HBlinded & ~C.TIMEOUT)) ? (C.HBlinded & C.TIMEOUT) : 0n) > C.long(C.u.ucreamed)
        && !(C.u.uswallow
             && C.attacktype_fordmg(C.u.ustuck.data, C.AT_ENGL, C.AD_BLND)))
        trouble_list[trouble_count++] = (C.BLINDED);
    if (((C.HHallucination && !(C.HHallucination & ~C.TIMEOUT)) ? (C.HHallucination & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.HALLUC);
    if (((C.Vomiting && !(C.Vomiting & ~C.TIMEOUT)) ? (C.Vomiting & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.VOMITING);
    if (((C.HConfusion && !(C.HConfusion & ~C.TIMEOUT)) ? (C.HConfusion & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.CONFUSION);
    if (((C.HStun && !(C.HStun & ~C.TIMEOUT)) ? (C.HStun & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.STUNNED);
    if (((C.HDeaf && !(C.HDeaf & ~C.TIMEOUT)) ? (C.HDeaf & C.TIMEOUT) : 0n))
        trouble_list[trouble_count++] = (C.DEAF);

    if (trouble_count == 0) {
        C.pline1(C.nothing_happens);
        return;
    } else if (trouble_count > 1)
        C.shuffle_int_array(trouble_list, trouble_count);

    /*
     *  Chances for number of troubles to be fixed
     *               0      1      2      3      4      5      6      7
     *   blessed:  22.7%  22.7%  19.5%  15.4%  10.7%   5.7%   2.6%   0.8%
     *  uncursed:  35.4%  35.4%  22.9%   6.3%    0      0      0      0
     */
    val_limit = (C.rngSource(2341, 41), C.rn2((C.rngSource(2341, 41), C.d(2, (obj && obj.blessed) ? 4 : 2))));
    if (val_limit > trouble_count)
        val_limit = trouble_count;

    /* fix [some of] the troubles */
    for (val = 0; val < val_limit; val++) {
        idx = trouble_list[val];

        switch (idx) {
        case C.SICK:
            C.make_sick(0n, 0, 1, C.SICK_ALL);
            did_prop++;
            break;
        case C.BLINDED:
            C.make_blinded(C.long(C.u.ucreamed), 1);
            did_prop++;
            break;
        case C.HALLUC:
            C.make_hallucinated(0n, 1, 0n);
            did_prop++;
            break;
        case C.VOMITING:
            C.make_vomiting(0n, 1);
            did_prop++;
            break;
        case C.CONFUSION:
            C.make_confused(0n, 1);
            did_prop++;
            break;
        case C.STUNNED:
            C.make_stunned(0n, 1);
            did_prop++;
            break;
        case C.DEAF:
            C.make_deaf(0n, 1);
            did_prop++;
            break;
        default:
            C.impossible("use_unicorn_horn: bad trouble? (%d)", idx);
            break;
        }
    }

    if (did_prop)
        C.disp.botl = 1;
    else
        C.pline("%s", C.nothing_seems_to_happen);
}

/*
 * Timer callback routine: turn figurine into monster
 */

export function fig_transform(arg, timeout)
{
    let figurine = arg.a_obj;
    let mtmp;
    const cc = C.localRecord("struct nhcoord");
    let cansee_spot, silent, okay_spot;
    let redraw = 0;
    let suppress_see = 0;
    let monnambuf = C.stackAlloc(256), carriedby = C.stackAlloc(256);

    if (!figurine) {
        C.impossible("null figurine in fig_transform()");
        return;
    }
    silent = (timeout != C.svm.moves); /* happened while away */
    okay_spot = C.get_obj_location(figurine, C.fieldRef(cc, "x"), C.fieldRef(cc, "y"), 0);
    if (figurine.where == C.OBJ_INVENT || figurine.where == C.OBJ_MINVENT)
        okay_spot = C.enexto(cc, cc.x, cc.y, C.mons[figurine.corpsenm]);
    if (!okay_spot || !C.callLocal(figurine_location_checks, figurine, cc, 1)) {
        /* reset the timer to try again later */
        C.start_timer(C.long((C.rngSource(2418, 42), C.rnd(5000))), C.TIMER_OBJECT, C.FIG_TRANSFORM,
                           C.obj_to_any(figurine));
        return;
    }

    cansee_spot = C.cansee(cc.x, cc.y);
    mtmp = C.make_familiar(figurine, cc.x, cc.y, 1);
    if (mtmp) {
        let and_vanish = C.stackAlloc(256);
        let mshelter = C.svl.level.objects[mtmp.mx][mtmp.my];

        /* [m_monnam() yields accurate mon type, overriding hallucination] */
        C.Sprintf(monnambuf, "%s", C.an(C.m_monnam(mtmp)));
        C.byte(and_vanish + (0)).value = 0;
        if ((mtmp.minvis && !C.See_invisible)
            || (mtmp.data.mlet == C.S_MIMIC
                && C.M_AP_TYPE(mtmp) != C.M_AP_NOTHING))
            suppress_see = 1;

        if (mtmp.mundetected) {
            if (C.hides_under(mtmp.data) && mshelter) {
                C.Sprintf(and_vanish, " and %s under %s",
                        C.locomotion(mtmp.data, "crawl"), C.doname(mshelter));
            } else if (mtmp.data.mlet == C.S_MIMIC
                       || mtmp.data.mlet == C.S_EEL) {
                suppress_see = 1;
            } else
                C.Strcpy(and_vanish, " and vanish");
        }

        switch (figurine.where) {
        case C.OBJ_INVENT:
            if (C.Blind || suppress_see)
                C.You_feel("%s %s from your pack!", C.something,
                         C.locomotion(mtmp.data, "drop"));
            else
                C.You_see("%s %s out of your pack%s!", monnambuf,
                        C.locomotion(mtmp.data, "drop"), and_vanish);
            break;

        case C.OBJ_FLOOR:
            if (cansee_spot && !silent) {
                C.set_msg_xy(cc.x, cc.y);
                if (suppress_see)
                    C.pline("%s suddenly vanishes!", C.an(C.xname(figurine)));
                else
                    C.You_see("a figurine transform into %s%s!", monnambuf,
                            and_vanish);
                redraw = 1; /* update figurine's map location */
            }
            break;

        case C.OBJ_MINVENT:
            if (cansee_spot && !silent && !suppress_see) {
                let mon;

                mon = figurine.ocarry;
                /* figurine carrying monster might be invisible */
                if (C.canseemon(figurine.ocarry)
                    && (!mon.wormno || C.cansee(mon.mx, mon.my)))
                    C.Sprintf(carriedby, "%s pack", C.s_suffix(C.a_monnam(mon)));
                else if (C.is_pool(mon.mx, mon.my))
                    C.Strcpy(carriedby, "empty water");
                else
                    C.Strcpy(carriedby, "thin air");
                C.You_see("%s %s out of %s%s!", monnambuf,
                        C.locomotion(mtmp.data, "drop"), carriedby,
                        and_vanish);
            }
            break;

        default:
            C.impossible("figurine came to life where? (%d)",
                       C.int(figurine.where));
            break;
        }
    }
    /* free figurine now */
    if (C.carried(figurine)) {
        C.useup(figurine);
    } else {
        C.obj_extract_self(figurine);
        C.obfree(figurine, 0);
    }
    if (redraw)
        C.newsym(cc.x, cc.y);
}

export function figurine_location_checks(obj, cc, quietly)
{
    let x, y;

    if (C.carried(obj) && C.u.uswallow) {
        if (!quietly)
            C.You("don't have enough room in here.");
        return 0;
    }
    x = cc ? cc.x : C.u.ux;
    y = cc ? cc.y : C.u.uy;
    if (!C.isok(x, y)) {
        if (!quietly)
            C.You("cannot put the figurine there.");
        return 0;
    }
    if (C.IS_OBSTRUCTED(C.levl[x][y].typ)
        && !(C.passes_walls(C.mons[obj.corpsenm]) && C.may_passwall(x, y))) {
        if (!quietly)
            C.You("cannot place a figurine in %s!",
                C.IS_TREE(C.levl[x][y].typ) ? "a tree" : "solid rock");
        return 0;
    }
    if (C.sobj_at(C.BOULDER, x, y) && !C.passes_walls(C.mons[obj.corpsenm])
        && !C.throws_rocks(C.mons[obj.corpsenm])) {
        if (!quietly)
            C.You("cannot fit the figurine on the boulder.");
        return 0;
    }
    return 1;
}

export function use_figurine(optr)
{
    let obj = optr.value;
    let x, y;
    const cc = C.localRecord("struct nhcoord");

    if (C.u.uswallow) {
        /* can't activate a figurine while swallowed */
        if (!C.callLocal(figurine_location_checks, obj, 0, 0))
            return C.ECMD_OK;
    }
    if (!C.getdir(0)) {
        C.svc.context.move = C.gm.multi = 0;
        return C.ECMD_CANCEL;
    }
    x = C.u.ux + C.u.dx;
    y = C.u.uy + C.u.dy;
    cc.x = x;
    cc.y = y;
    /* Passing FALSE arg here will result in messages displayed */
    if (!C.callLocal(figurine_location_checks, obj, cc, 0))
        return C.ECMD_TIME;
    C.You("%s and it %stransforms.",
        (C.u.dx || C.u.dy) ? "set the figurine beside you"
                       : (C.Is_airlevel(C.u.uz) || C.Is_waterlevel(C.u.uz)
                          || C.is_pool(cc.x, cc.y))
                             ? "release the figurine"
                             : (C.u.dz < 0 ? "toss the figurine into the air"
                                         : "set the figurine on the ground"),
        C.Blind ? "supposedly " : "");
    C.make_familiar(obj, cc.x, cc.y, 0);
    C.stop_timer(C.FIG_TRANSFORM, C.obj_to_any(obj));
    C.useup(obj);
    if (C.Blind)
        C.map_invisible(cc.x, cc.y);
    optr.value = 0;
    return C.ECMD_TIME;
}

/* getobj callback for object to apply grease to */

export function grease_ok(obj)
{
    if (!obj)
        return C.GETOBJ_SUGGEST;

    /* note: if changing the list of ungreasable objects, also change
       special_throne_effect in sit.c */
    if (obj.oclass == C.COIN_CLASS)
        return C.GETOBJ_EXCLUDE;

    if (C.inaccessible_equipment(obj, 0, 0))
        return C.GETOBJ_EXCLUDE_INACCESS;

    /* Possible extension: don't suggest greasing objects which are already
     * greased. */
    return C.GETOBJ_SUGGEST;
}

export function use_grease(obj)
{
    let otmp;

    if (C.Glib) {
        C.pline("%s from your %s.", C.Tobjnam(obj, "slip"),
              C.fingers_or_gloves(0));
        C.dropx(obj);
        return C.ECMD_TIME;
    }

    if (obj.spe > 0) {
        let oldglib;

        if ((obj.cursed || C.Fumbling) && !(C.rngSource(2618, 46), C.rn2(2))) {
            C.consume_obj_charge(obj, 1);

            C.pline("%s from your %s.", C.Tobjnam(obj, "slip"),
                  C.fingers_or_gloves(0));
            C.dropx(obj);
            return C.ECMD_TIME;
        }
        otmp = C.getobj("grease", grease_ok, C.GETOBJ_PROMPT);
        if (!otmp)
            return C.ECMD_CANCEL;
        if (C.inaccessible_equipment(otmp, "grease", 0))
            return C.ECMD_OK;
        C.consume_obj_charge(obj, 1);

        oldglib = C.int((C.Glib & C.TIMEOUT));
        if (otmp != C.hands_obj) {
            C.You("cover %s with a thick layer of grease.", C.yname(otmp));
            otmp.greased = 1;
            if (obj.cursed && !C.nohands(C.gy.youmonst.data)) {
                C.make_glib(oldglib + (C.rngSource(2638, 46), (C.rn2(6) + (10)))); /* + 10..15 */
                C.pline("Some of the grease gets all over your %s.",
                      C.fingers_or_gloves(1));
            }
        } else {
            C.make_glib(oldglib + (C.rngSource(2643, 46), (C.rn2(11) + (5)))); /* + 5..15 */
            C.You("coat your %s with grease.", C.fingers_or_gloves(1));
        }
    } else {
        if (obj.known)
            C.pline("%s empty.", C.Tobjnam(obj, "are"));
        else
            C.pline("%s to be empty.", C.Tobjnam(obj, "seem"));
    }
    C.update_inventory();
    return C.ECMD_TIME;
}

/* getobj callback for object to rub on a known touchstone */

export function touchstone_ok(obj)
{
    if (!obj)
        return C.GETOBJ_EXCLUDE;

    /* Gold being suggested as a rub target is questionable - it fits the
     * real-world historic use of touchstones, but doesn't do anything
     * significant in the game. */
    if (obj.oclass == C.COIN_CLASS)
        return C.GETOBJ_SUGGEST;

    /* don't suggest identified gems */
    if (obj.oclass == C.GEM_CLASS
        && !(obj.dknown && C.objects[obj.otyp].oc_name_known))
        return C.GETOBJ_SUGGEST;

    return C.GETOBJ_DOWNPLAY;
}

/* touchstones - by Ken Arnold */

export function use_stone(tstone)
{
    const scritch = "\"scritch, scritch\"";
    let obj;
    let do_scratch;
    let streak_color;
    let stonebuf = C.stackAlloc(128);
    let oclass;
    let known;

    /* in case it was acquired while blinded */
    if (!C.Blind)
        C.observe_object(tstone);
    known = (Number(Boolean(tstone.otyp == C.TOUCHSTONE && tstone.dknown
              && C.objects[C.TOUCHSTONE].oc_name_known)));
    C.Sprintf(stonebuf, "rub on the stone%s", C.plur(tstone.quan));
    /* when the touchstone is fully known, don't bother listing extra
       junk as likely candidates for rubbing */
    if ((obj = C.getobj(stonebuf, known ? touchstone_ok : C.any_obj_ok,
                      C.GETOBJ_PROMPT)) == 0)
        return C.ECMD_CANCEL;

    if (obj == tstone && obj.quan == 1n) {
        C.You_cant("rub %s on itself.", C.the(C.xname(obj)));
        return C.ECMD_OK;
    }

    if (tstone.otyp == C.TOUCHSTONE && tstone.cursed
        && obj.oclass == C.GEM_CLASS && !C.is_graystone(obj)
        && !C.obj_resists(obj, 80, 100)) {
        if (C.Blind)
            C.You_feel("something shatter.");
        else if (C.Hallucination)
            C.pline("Oh, wow, look at the pretty shards.");
        else
            C.pline("A sharp crack shatters %s%s.",
                  (obj.quan > 1n) ? "one of " : "", C.the(C.xname(obj)));
        C.useup(obj);
        return C.ECMD_TIME;
    }

    if (C.Blind) {
        C.pline(scritch);
        return C.ECMD_TIME;
    } else if (C.Hallucination) {
        C.pline("Oh wow, man: Fractals!");
        return C.ECMD_TIME;
    }

    do_scratch = 0;
    streak_color = 0;

    oclass = obj.oclass;
    /* prevent non-gemstone rings from being treated like gems */
    if (oclass == C.RING_CLASS
        && C.objects[obj.otyp].oc_material != C.GEMSTONE
        && C.objects[obj.otyp].oc_material != C.MINERAL)
        oclass = C.RANDOM_CLASS; /* something that's neither gem nor ring */

    switch (oclass) {
    case C.GEM_CLASS: /* these have class-specific handling below */
    case C.RING_CLASS:
        if (tstone.otyp != C.TOUCHSTONE) {
            do_scratch = 1;
        } else if (obj.oclass == C.GEM_CLASS
                   && (tstone.blessed
                       || (!tstone.cursed && (C.Role_if(C.PM_ARCHEOLOGIST)
                                               || C.Race_if(C.PM_GNOME))))) {
            C.makeknown(C.TOUCHSTONE);
            C.makeknown(obj.otyp);
            C.prinv(0, obj, 0n);
            return C.ECMD_TIME;
        } else {
            /* either a ring or the touchstone was not effective */
            if (C.objects[obj.otyp].oc_material == C.GLASS) {
                do_scratch = 1;
                break;
            }
        }
        streak_color = C.c_obj_colors[C.objects[obj.otyp].oc_color];
        break; /* gem or ring */

    default:
        switch (C.objects[obj.otyp].oc_material) {
        case C.CLOTH:
            C.pline("%s a little more polished now.", C.Tobjnam(tstone, "look"));
            return C.ECMD_TIME;
        case C.LIQUID:
            if (!obj.known) /* note: not "whetstone" */
                C.You("must think this is a wetstone, do you?");
            else
                C.pline("%s a little wetter now.", C.Tobjnam(tstone, "are"));
            return C.ECMD_TIME;
        case C.WAX:
            streak_color = "waxy";
            break; /* okay even if not touchstone */
        case C.WOOD:
            streak_color = "wooden";
            break; /* okay even if not touchstone */
        case C.GOLD:
            do_scratch = 1; /* scratching and streaks */
            streak_color = "golden";
            break;
        case C.SILVER:
            do_scratch = 1; /* scratching and streaks */
            streak_color = "silvery";
            break;
        default:
            /* Objects passing the is_flimsy() test will not
               scratch a stone.  They will leave streaks on
               non-touchstones and touchstones alike. */
            if (C.is_flimsy(obj))
                streak_color = C.c_obj_colors[C.objects[obj.otyp].oc_color];
            else
                do_scratch = (tstone.otyp != C.TOUCHSTONE);
            break;
        }
        break; /* default oclass */
    }

    C.Sprintf(stonebuf, "stone%s", C.plur(tstone.quan));
    if (do_scratch)
        C.You("make %s%sscratch marks on the %s.",
            streak_color ? streak_color : "",
            streak_color ? " " : "", stonebuf);
    else if (streak_color)
        C.You_see("%s streaks on the %s.", streak_color, stonebuf);
    else
        C.pline(scritch);
    return C.ECMD_TIME;
}

export function reset_trapset()
{
    C.gt.trapinfo.tobj = 0;
    C.gt.trapinfo.force_bungle = 0;
}

/* Place a landmine/bear trap.  Helge Hafting */

export function use_trap(otmp)
{
    let ttyp, tmp;
    let what = 0;
    let buf = C.stackAlloc(256);
    let levtyp = C.levl[C.u.ux][C.u.uy].typ;
    let occutext = "setting the trap";

    if (C.nohands(C.gy.youmonst.data))
        what = "without hands";
    else if (C.Stunned)
        what = "while stunned";
    else if (C.u.uswallow)
        what = C.digests(C.u.ustuck.data) ? "while swallowed" : "while engulfed";
    else if (C.Underwater)
        what = "underwater";
    else if (C.Levitation)
        what = "while levitating";
    else if (C.is_pool(C.u.ux, C.u.uy))
        what = "in water";
    else if (C.is_lava(C.u.ux, C.u.uy))
        what = "in lava";
    else if (C.On_stairs(C.u.ux, C.u.uy)) {
        let stway = C.stairway_at(C.u.ux, C.u.uy);
        what = stway.isladder ? "on the ladder" : "on the stairs";
    } else if (C.IS_FURNITURE(levtyp) || C.IS_OBSTRUCTED(levtyp)
             || C.closed_door(C.u.ux, C.u.uy) || C.t_at(C.u.ux, C.u.uy))
        what = "here";
    else if (C.Is_airlevel(C.u.uz) || C.Is_waterlevel(C.u.uz))
        what = (levtyp == C.AIR)
                   ? "in midair"
                   : (levtyp == C.CLOUD)
                         ? "in a cloud"
                         : "in this place"; /* Air/Water Plane catch-all */
    if (what) {
        C.You_cant("set a trap %s!", what);
        C.callLocal(reset_trapset);
        return;
    }
    ttyp = (otmp.otyp == C.LAND_MINE) ? C.LANDMINE : C.BEAR_TRAP;
    if (otmp == C.gt.trapinfo.tobj && C.u_at(C.gt.trapinfo.tx, C.gt.trapinfo.ty)) {
        C.You("resume setting %s%s.", C.shk_your(buf, otmp),
            C.trapname(ttyp, 0));
        C.set_occupation(set_trap, occutext, 0);
        return;
    }
    C.gt.trapinfo.tobj = otmp;
    C.gt.trapinfo.tx = C.u.ux, C.gt.trapinfo.ty = C.u.uy;
    tmp = C.ACURR(C.A_DEX);
    C.gt.trapinfo.time_needed =
        (tmp > 17) ? 2 : (tmp > 12) ? 3 : (tmp > 7) ? 4 : 5;
    if (C.Blind)
        C.gt.trapinfo.time_needed *= 2;
    tmp = C.ACURR(C.A_STR);
    if (ttyp == C.BEAR_TRAP && tmp < 18)
        C.gt.trapinfo.time_needed += (tmp > 12) ? 1 : (tmp > 7) ? 2 : 4;
    /*[fumbling and/or confusion and/or cursed object check(s)
       should be incorporated here instead of in set_trap]*/
    if (C.u.usteed && C.P_SKILL(C.P_RIDING) < C.P_BASIC) {
        let chance;

        if (C.Fumbling || otmp.cursed)
            chance = ((C.rngSource(2883, 50), C.rnl(10)) > 3);
        else
            chance = ((C.rngSource(2885, 50), C.rnl(10)) > 5);
        C.You("aren't very skilled at reaching from %s.", C.mon_nam(C.u.usteed));
        C.Sprintf(buf, "Continue your attempt to set %s?",
                C.the(C.trapname(ttyp, 0)));
        if (C.y_n(buf) == 121) {
            if (chance) {
                switch (ttyp) {
                case C.LANDMINE: /* set it off */
                    C.gt.trapinfo.time_needed = 0;
                    C.gt.trapinfo.force_bungle = 1;
                    break;
                case C.BEAR_TRAP: /* drop it without arming it */
                    C.callLocal(reset_trapset);
                    C.You("drop %s!", C.the(C.trapname(ttyp, 0)));
                    C.dropx(otmp);
                    return;
                }
            }
        } else {
            C.callLocal(reset_trapset);
            return;
        }
    }
    C.You("begin setting %s%s.", C.shk_your(buf, otmp), C.trapname(ttyp, 0));
    C.use_unpaid_trapobj(otmp, C.u.ux, C.u.uy);
    C.set_occupation(set_trap, occutext, 0);
    return;
}

/* occupation routine called each turn while arming a beartrap or landmine */

export function set_trap()
{
    let otmp = C.gt.trapinfo.tobj;
    let ttmp;
    let ttyp;

    if (!otmp || !C.carried(otmp) || !C.u_at(C.gt.trapinfo.tx, C.gt.trapinfo.ty)) {
        /* trap object might have been stolen or hero teleported */
        C.callLocal(reset_trapset);
        return 0;
    }

    if (--C.gt.trapinfo.time_needed > 0)
        return 1; /* still busy */

    ttyp = (otmp.otyp == C.LAND_MINE) ? C.LANDMINE : C.BEAR_TRAP;
    ttmp = C.maketrap(C.u.ux, C.u.uy, ttyp);
    if (ttmp) {
        ttmp.madeby_u = 1;
        C.feeltrap(ttmp);
        if (C.byte(C.in_rooms(C.u.ux, C.u.uy, C.SHOPBASE)).value) {
            C.add_damage(C.u.ux, C.u.uy, 0n); /* schedule removal */
        }
        if (!C.gt.trapinfo.force_bungle)
            C.You("finish arming %s.", C.the(C.trapname(ttyp, 0)));
        if (((otmp.cursed || C.Fumbling) && ((C.rngSource(2941, 51), C.rnl(10)) > 5))
            || C.gt.trapinfo.force_bungle)
            C.dotrap(ttmp,
                   C.uint((C.gt.trapinfo.force_bungle ? C.FORCEBUNGLE : 0)));
    } else {
        /* this shouldn't happen */
        C.Your("trap setting attempt fails.");
    }
    C.useup(otmp);
    C.callLocal(reset_trapset);
    return 0;
}

export function use_whip(obj)
{
    let buf = C.stackAlloc(256);
    let mtmp;
    let otmp;
    let rx, ry, proficient, res = C.ECMD_OK;
    let msg_slipsfree = "The bullwhip slips free.";
    let msg_snap = "Snap!";

    if (obj != C.uwep) {
        if (C.wield_tool(obj, "lash")) {
            C.cmdq_add_ec(C.CQ_CANNED, doapply);
            C.cmdq_add_key(C.CQ_CANNED, obj.invlet);
            return C.ECMD_TIME;
        }
        return C.ECMD_OK;
    }
    if (!C.getdir(0))
        return (res | C.ECMD_CANCEL);

    if (C.u.uswallow) {
        mtmp = C.u.ustuck;
        rx = mtmp.mx;
        ry = mtmp.my;
    } else {
        C.confdir(0);
        rx = C.u.ux + C.u.dx;
        ry = C.u.uy + C.u.dy;
        if (!C.isok(rx, ry)) {
            C.You("miss.");
            return res;
        }
        mtmp = C.m_at(rx, ry);
    }

    /* fake some proficiency checks */
    proficient = 0;
    if (C.Role_if(C.PM_ARCHEOLOGIST))
        ++proficient;
    if (C.ACURR(C.A_DEX) < 6)
        proficient--;
    else if (C.ACURR(C.A_DEX) >= 14)
        proficient += (C.ACURR(C.A_DEX) - 14);
    if (C.Fumbling)
        --proficient;
    if (proficient > 3)
        proficient = 3;
    if (proficient < 0)
        proficient = 0;

    let whip_target = 0;
    whipattack: {
    if (C.u.uswallow) {
        C.There("is not enough room to flick your bullwhip.");

    } else if (C.Underwater) {
        C.There("is too much resistance to flick your bullwhip.");

    } else if (C.u.dz < 0) {
        C.You("flick a bug off of the %s.", C.ceiling(C.u.ux, C.u.uy));

    } else if (!C.u.dz && (C.IS_WATERWALL(C.levl[rx][ry].typ)
                         || C.levl[rx][ry].typ == C.LAVAWALL)) {
        C.You("cause a small splash.");
        if (C.levl[rx][ry].typ == C.LAVAWALL)
            C.fire_damage(C.uwep, 0, rx, ry);
        return C.ECMD_TIME;
    } else if ((!C.u.dx && !C.u.dy) || (C.u.dz > 0)) {
        let dam;

        /* Sometimes you hit your steed by mistake */
        if (C.u.usteed && !(C.rngSource(3024, 52), C.rn2(proficient + 2))) {
            C.You("whip %s!", C.mon_nam(C.u.usteed));
            C.kick_steed();
            return C.ECMD_TIME;
        }
        if (C.is_pool_or_lava(C.u.ux, C.u.uy)
            || C.IS_WATERWALL(C.levl[rx][ry].typ)
            || C.levl[rx][ry].typ == C.LAVAWALL) {
            C.You("cause a small splash.");
            if (C.is_lava(C.u.ux, C.u.uy))
                C.fire_damage(C.uwep, 0, C.u.ux, C.u.uy);
            return C.ECMD_TIME;
        }
        if (C.Levitation || C.u.usteed || C.Flying) {
            /* Have a shot at snaring something on the floor.  A flyer
               can reach the floor so could just pick an item up, but
               allow snagging by whip too. */
            otmp = C.svl.level.objects[C.u.ux][C.u.uy];
            if (otmp && otmp.otyp == C.CORPSE
                && (otmp.corpsenm == C.PM_HORSE
                    || otmp.corpsenm == C.little_to_big(C.PM_HORSE) /* warhorse */
                    || otmp.corpsenm == C.big_to_little(C.PM_HORSE))) { /* pony */
                C.pline("Why beat a dead horse?");
                return C.ECMD_TIME;
            }
            if (otmp && proficient) {
                C.You("wrap your bullwhip around %s on the %s.",
                    C.an(C.singular(otmp, C.xname)), C.surface(C.u.ux, C.u.uy));
                if ((C.rngSource(3052, 52), C.rnl(6)) || C.pickup_object(otmp, 1n, 1) < 1)
                    C.pline1(msg_slipsfree);
                return C.ECMD_TIME;
            }
        }
        dam = (C.rngSource(3057, 52), C.rnd(2)) + C.dbon() + obj.spe;
        if (dam <= 0)
            dam = 1;
        C.You("hit your %s with your bullwhip.", C.body_part(C.FOOT));
        C.Sprintf(buf, "killed %sself with %s bullwhip", C.uhim(), C.uhis());
        C.losehp((C.Half_physical_damage ? Math.trunc(C.div((dam + 1) , 2)) : dam), buf, C.NO_KILLER_PREFIX);
        return C.ECMD_TIME;

    } else if ((C.Fumbling || C.Glib) && !(C.rngSource(3065, 52), C.rn2(5))) {
        C.pline_The("bullwhip slips out of your %s.", C.body_part(C.HAND));
        C.dropx(obj);

    } else if (C.u.utrap && C.u.utraptype == C.TT_PIT) {
        /*
         * Assumptions:
         *
         * if you're in a pit
         *    - you are attempting to get out of the pit
         *    - if there is no suitable boulder or furniture to target,
         *      target a big monster for that, or if a small or medium
         *      monster is present, attack it
         *      [if both boulder and furniture are present, target the
         *      former because it is on top of the latter]
         * else if you are applying it towards a monster
         *    - if monster is concealed, reveal it and proceed;
         *    - if it was not concealed and is wielding a weapon, attempt
         *      to disarm it;
         *    - otherwise attack it.
         *
         * if you're confused (and thus off the mark)
         *    - you only end up hitting.
         */
        let wrapped_what = C.sobj_at(C.BOULDER, rx, ry) ? "a boulder"
                                   : C.IS_FURNITURE(C.levl[rx][ry].typ)
                                     ? C.something : 0;

        if (mtmp) {
            /* if a big monster is known to be present, target it in
               preference to boulder or furniture; if any small or medium
               monster is present, or an unseen big one, use the boulder
               or furniture if available, otherwise attack */
            if (C.bigmonst(mtmp.data) && C.canspotmon(mtmp))
                wrapped_what = C.strcpy(buf, C.mon_nam(mtmp));

            if (!wrapped_what)
                { whip_target = 1; break whipattack; }
        }
        if (wrapped_what) {
            const cc = C.localRecord("struct nhcoord");

            cc.x = rx;
            cc.y = ry;
            C.You("wrap your bullwhip around %s.", wrapped_what);
            if (proficient && (C.rngSource(3110, 52), C.rn2(proficient + 2))) {
                if (!mtmp || C.enexto(cc, rx, ry, C.gy.youmonst.data)) {
                    C.You("yank yourself out of the pit!");
                    C.reset_utrap(1); /* [was after teleds(); do this before
                                        * in case it has no alternative other
                                        * than to put hero in another trap] */
                    C.teleds(cc.x, cc.y, C.TELEDS_ALLOW_DRAG);
                    C.gv.vision_full_recalc = 1;
                }
            } else {
                C.pline1(msg_slipsfree);
            }
            if (mtmp)
                C.wakeup(mtmp, 1);
        } else
            C.pline1(msg_snap);

    } else {
        whip_target = mtmp ? 1 : 2;
    }
    }
    if (whip_target === 1) {
        otmp = 0; /* if monster is unseen, can't attempt to disarm it */
        if (!C.canspotmon(mtmp)) {
            let spotitnow;

            mtmp.mundetected = 0; /* bring non-mimic hider out of hiding */
            /* check visibility again after mundetected=0 in case being
               brought out of hiding has exposed it (might not if hero is
               blind or formerly hidden monster is also invisible) */
            spotitnow = C.canspotmon(mtmp);
            if (spotitnow || !C.glyph_is_invisible(C.levl[rx][ry].glyph)) {
                C.pline("%s is there that you %s.",
                      !spotitnow ? "A monster" : C.Amonnam(mtmp),
                      !C.Blind ? "couldn't see" : "hadn't noticed");
                if (!spotitnow)
                    C.map_invisible(rx, ry);
                else
                    C.newsym(rx, ry);
            }
        } else {
            /* monster is known so if it is wielding something, try to
               disarm it rather than make a direct attack */
            otmp = C.MON_WEP(mtmp);
        }

        if (otmp) {
            let onambuf = C.stackAlloc(256);
            let mon_hand;
            let gotit = Number(Boolean(proficient && (!C.Fumbling || !(C.rngSource(3156, 52), C.rn2(10)))));

            C.Strcpy(onambuf, C.cxname(otmp));
            if (gotit) {
                mon_hand = C.mbodypart(mtmp, C.HAND);
                if (C.bimanual(otmp))
                    mon_hand = C.makeplural(mon_hand);
            } else
                mon_hand = 0; /* lint suppression */

            C.You("wrap your bullwhip around %s.", C.yname(otmp));
            if (gotit && C.mwelded(otmp)) {
                C.pline("%s welded to %s %s%c",
                      (otmp.quan == 1n) ? "It is" : "They are", C.mhis(mtmp),
                      mon_hand, !otmp.bknown ? 33 : 46);
                C.set_bknown(otmp, 1);
                gotit = 0; /* can't pull it free */
            }
            if (gotit) {
                C.obj_extract_self(otmp);
                C.possibly_unwield(mtmp, 0);
                C.setmnotwielded(mtmp, otmp);

                switch ((C.rngSource(3179, 52), C.rn2(proficient + 1))) {
                case 2:
                    /* to floor near you */
                    C.You("yank %s to the %s!", C.yname(otmp),
                        C.surface(C.u.ux, C.u.uy));
                    C.place_object(otmp, C.u.ux, C.u.uy);
                    C.stackobj(otmp);
                    break;
                case 3:
/* right to you */
/* proficient with whip, but maybe not
                           so proficient at catching weapons */
/* 0 */
                    /* right into your inventory */
                    C.You("snatch %s!", C.yname(otmp));
                    if (otmp.otyp == C.CORPSE
                        && C.touch_petrifies(C.mons[otmp.corpsenm]) && !C.uarmg
                        && !C.Stone_resistance
                        && !(C.poly_when_stoned(C.gy.youmonst.data)
                             && C.polymon(C.PM_STONE_GOLEM))) {
                        let kbuf = C.stackAlloc(256);

                        C.Strcpy(kbuf, (otmp.quan == 1n) ? C.an(onambuf)
                                                        : onambuf);
                        C.pline("Snatching %s is a fatal mistake.", kbuf);
                        /* corpse probably has a rot timer but is now
                           OBJ_FREE; end of game cleanup will panic if
                           it isn't part of current level; plus it would
                           be missing from bones, so put it on the floor */
                        C.place_object(otmp, C.u.ux, C.u.uy); /* but don't stack */

                        C.instapetrify(kbuf);
                        /* life-saved; free the corpse again */
                        C.obj_extract_self(otmp);
                    }
                    C.hold_another_object(otmp, "You drop %s!",
                                               C.doname(otmp), 0);
                    break;
                default:
                    /* to floor beneath mon */
                    C.You("yank %s from %s %s!", C.the(onambuf),
                        C.s_suffix(C.mon_nam(mtmp)), mon_hand);
                    C.obj_no_longer_held(otmp);
                    C.place_object(otmp, mtmp.mx, mtmp.my);
                    C.stackobj(otmp);
                    break;
                }
            } else {
                C.pline1(msg_slipsfree);
            }
        } else { /* mtmp isn't wielding a weapon; attack it */
            let do_snap = 1;

            if (C.M_AP_TYPE(mtmp) && !C.Protection_from_shape_changers
                && !C.sensemon(mtmp)) {
                C.stumble_onto_mimic(mtmp);
                do_snap = 0;
            } else {
                C.You("flick your bullwhip towards %s.", C.mon_nam(mtmp));
            }
            if (proficient && C.force_attack(mtmp, 0))
                return C.ECMD_TIME;
            if (do_snap)
                C.pline1(msg_snap);
        }
        /* regardless of mtmp's weapon or hero's proficiency */
        C.wakeup(mtmp, 1);

        } else if (whip_target === 2 && (C.Is_airlevel(C.u.uz) || C.Is_waterlevel(C.u.uz))) {
        /* it must be air -- water checked above */
        C.You("snap your whip through thin air.");

    } else if (whip_target === 2) {
        C.pline1(msg_snap);
    }
    return C.ECMD_TIME;
}

const not_enough_room = "There's not enough room here to use that.",
    where_to_hit = "Where do you want to hit?",
    cant_see_spot = "won't hit anything if you can't see that spot.",
    cant_reach = "can't reach that spot from here.";

/* find pos of monster in range, if only one monster */

export function find_poleable_mon(pos)
{
    let mtmp;
    const mpos = C.localRecord("struct nhcoord");
    mpos.x = 0;
    mpos.y = 0; /* no candidate location yet */
    let impaired;
    let x, y, lo_x, hi_x, lo_y, hi_y, rt;
    let glyph;

    impaired = (Number(Boolean(C.Confusion || C.Stunned || C.Hallucination)));
    rt = C.isqrt(C.gp.polearm_range_max);
    lo_x = C.max(C.u.ux - rt, 1), hi_x = C.min(C.u.ux + rt, C.COLNO - 1);
    lo_y = C.max(C.u.uy - rt, 0), hi_y = C.min(C.u.uy + rt, C.ROWNO - 1);
    for (x = lo_x; x <= hi_x; ++x) {
        for (y = lo_y; y <= hi_y; ++y) {
            if (!C.callLocal(get_valid_polearm_position, x, y))
                continue;
            glyph = C.glyph_at(x, y);
            if (!impaired
                && C.glyph_is_monster(glyph)
                && (mtmp = C.m_at(x, y)) != 0
                && (mtmp.mtame || (mtmp.mpeaceful && C.flags.confirm)))
                continue;
            if ((C.glyph_is_monster(glyph) || C.glyph_is_invisible(glyph) || C.glyph_is_statue(glyph))
                && (!C.glyph_is_statue(glyph) || impaired)) {
                if (mpos.x)
                    return 0; /* more than one candidate location */
                mpos.x = x, mpos.y = y;
            }
        }
    }
    if (!mpos.x)
        return 0; /* no candidate location */
    C.copyRecord(pos, mpos);
    return 1;
}

export function get_valid_polearm_position(x, y)
{
    let glyph;

    glyph = C.glyph_at(x, y);

    return (Number(Boolean(C.isok(x, y) && C.distu(x, y) >= C.gp.polearm_range_min
            && C.distu(x, y) <= C.gp.polearm_range_max
            && (C.cansee(x, y) || (C.couldsee(x, y)
                                 && (C.glyph_is_monster(glyph) || C.glyph_is_invisible(glyph) || C.glyph_is_statue(glyph)))))));
}

export function display_polearm_positions(on_off)
{
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        C.tmp_at(C.DISP_BEAM, C.cmap_to_glyph(C.S_goodpos));
        for (dx = -3; dx <= 3; dx++)
            for (dy = -3; dy <= 3; dy++) {
                x = dx + C.int(C.u.ux);
                y = dy + C.int(C.u.uy);
                if (C.callLocal(get_valid_polearm_position, x, y)) {
                    C.tmp_at(x, y);
                }
            }
    } else {
        /* off */
        C.tmp_at(C.DISP_END, 0);
    }
}

/*
 * Calculate allowable range (pole's reach is always 2 steps):
 *  unskilled and basic: orthogonal direction, 4..4;
 *  skilled: as basic, plus knight's jump position, 4..5;
 *  expert: as skilled, plus diagonal, 4..8.
 *      ...9...
 *      .85458.
 *      .52125.
 *      9410149
 *      .52125.
 *      .85458.
 *      ...9...
 *  (Note: no roles in NetHack can become expert or better
 *  for polearm skill; Yeoman in slash'em can become expert.)
 */

export function calc_pole_range(min_range, max_range)
{
    let typ = C.uwep_skill_type();

    min_range.value = 4;
    if (typ == C.P_NONE || C.P_SKILL(typ) <= C.P_BASIC)
        max_range.value = 4;
    else if (C.P_SKILL(typ) == C.P_SKILLED)
        max_range.value = 5;
    else
        max_range.value = 8; /* (P_SKILL(typ) >= P_EXPERT) */

    C.gp.polearm_range_min = min_range.value;
    C.gp.polearm_range_max = max_range.value;
}

/* return TRUE if hero is wielding a polearm and there's
   at least one monster they could hit with it */

export function could_pole_mon()
{
    const min_range = C.localScalar("int");
    const max_range = C.localScalar("int");
    const cc = C.localRecord("struct nhcoord");
    let hitm = C.svc.context.polearm.hitmon;

    if (!C.uwep || !C.is_pole(C.uwep))
        return 0;

    C.callLocal(calc_pole_range, min_range, max_range);

    cc.x = C.u.ux;
    cc.y = C.u.uy;
    if (!C.callLocal(find_poleable_mon, cc)) {
        if (hitm && !C.DEADMONSTER(hitm) && C.sensemon(hitm)
            && C.mdistu(hitm) <= max_range.value && C.mdistu(hitm) >= min_range.value)
            return 1;
    } else {
        return 1;
    }
    return 0;
}

/* was Snickersnee used to attack at distance this turn already? */

export function snickersnee_used_dist_attk(obj)
{
    if (obj && obj == C.uwep && C.u_wield_art(C.ART_SNICKERSNEE)
        && C.svc.context.snickersnee_turn == C.svm.moves)
        return 1;
    return 0;
}

/* Distance attacks by pole-weapons */

export function use_pole(obj, autohit)
{
    const thump = "Thump!  Your blow bounces harmlessly off the %s.";
    let res = C.ECMD_OK;
    const max_range = C.localScalar("int");
    const min_range = C.localScalar("int");
    let  glyph;
    const cc = C.localRecord("struct nhcoord");
    let mtmp;
    let hitm = C.svc.context.polearm.hitmon;
    let freehit = 0;

    /* Are you allowed to use the pole? */
    if (C.u.uswallow) {
        C.pline(not_enough_room);
        return C.ECMD_OK;
    }
    if (obj != C.uwep) {
        if (C.wield_tool(obj, "swing")) {
            C.cmdq_add_ec(C.CQ_CANNED, doapply);
            C.cmdq_add_key(C.CQ_CANNED, obj.invlet);
            return C.ECMD_TIME;
        }
        return C.ECMD_OK;
    }
    /* assert(obj == uwep); */

    C.callLocal(calc_pole_range, min_range, max_range);

    /* Prompt for a location */
    if (!autohit)
        C.pline(where_to_hit);
    cc.x = C.u.ux;
    cc.y = C.u.uy;
    if (!C.callLocal(find_poleable_mon, cc) && hitm
        && !C.DEADMONSTER(hitm) && C.sensemon(hitm)
        && C.mdistu(hitm) <= max_range.value && C.mdistu(hitm) >= min_range.value) {
        cc.x = hitm.mx;
        cc.y = hitm.my;
    }
    if (!autohit) {
        C.getpos_sethilite(display_polearm_positions,
                         get_valid_polearm_position);
        if (C.getpos(cc, 1, "the spot to hit") < 0)
            /* ESC; uses turn iff polearm became wielded */
            return (res | C.ECMD_CANCEL);
    }

    glyph = C.glyph_at(cc.x, cc.y);
    if (C.distu(cc.x, cc.y) > max_range.value) {
        C.pline("Too far!");
        return C.ECMD_FAIL;
    } else if (C.distu(cc.x, cc.y) < min_range.value) {
        if (autohit && C.u_at(cc.x, cc.y))
            C.pline("Don't know what to hit.");
        else
            C.pline("Too close!");
        return C.ECMD_FAIL;
    } else if (!C.cansee(cc.x, cc.y) && !(C.glyph_is_monster(glyph) || C.glyph_is_invisible(glyph) || C.glyph_is_statue(glyph))) {
        C.You(cant_see_spot);
        return C.ECMD_FAIL;
    } else if (!C.couldsee(cc.x, cc.y)) { /* Eyes of the Overworld */
        C.You(cant_reach);
        return C.ECMD_FAIL;
    }

    C.svc.context.polearm.hitmon = 0;
    /* Attack the monster there */
    C.copyRecord(C.gb.bhitpos, cc);
    if ((mtmp = C.m_at(C.gb.bhitpos.x, C.gb.bhitpos.y)) != 0) {
        if (C.attack_checks(mtmp, C.uwep)) /* can attack proceed? */
            /* no, abort the attack attempt; result depends on
               res: 1 => polearm became wielded, 0 => already wielded;
               svc.context.move: 1 => discovered hidden monster at target spot,
               0 => answered 'n' to "Really attack?" prompt */
            return res | (C.svc.context.move ? C.ECMD_TIME : C.ECMD_OK);
        if (C.overexertion())
            return C.ECMD_TIME; /* burn nutrition; maybe pass out */
        C.svc.context.polearm.hitmon = mtmp;

        if (C.callLocal(snickersnee_used_dist_attk, obj)) {
            C.pline_The("blade doesn't reach there!");
            return C.ECMD_FAIL;
        }

        C.gn.notonhead = (Number(Boolean(C.gb.bhitpos.x != mtmp.mx || C.gb.bhitpos.y != mtmp.my)));

        /* Snickersnee allows one free hit from a distance per turn */
        if (obj == C.uwep && C.u_wield_art(C.ART_SNICKERSNEE)) {
            freehit = (C.svm.moves != C.svc.context.snickersnee_turn);
            C.svc.context.snickersnee_turn = C.svm.moves;
            if (freehit && !C.Deaf) {
                ;
                C.pline("Shkinng!"); /* /sha-kin!/ */
            }
        }

        C.thitmonst(mtmp, C.uwep);
    } else if (C.glyph_is_statue(glyph) /* might be hallucinatory */
               && C.sobj_at(C.STATUE, C.gb.bhitpos.x, C.gb.bhitpos.y)) {
        let t = C.t_at(C.gb.bhitpos.x, C.gb.bhitpos.y);

        if (t && t.ttyp == C.STATUE_TRAP
            && C.activate_statue_trap(t, t.tx, t.ty, 0)) {
            ; /* feedback has been give by animate_statue() */
        } else {
            /* Since statues look like monsters now, we say something
               different from "you miss" or "there's nobody there".
               Note:  we only do this when a statue is displayed here,
               because the player is probably attempting to attack it;
               other statues obscured by anything are just ignored. */
            C.pline(thump, "statue");
            C.wake_nearto(C.gb.bhitpos.x, C.gb.bhitpos.y, 25);
        }
    } else {
        /* no monster here and no statue seen or remembered here */
        C.unmap_invisible(C.gb.bhitpos.x, C.gb.bhitpos.y);

        if (C.glyph_to_obj(glyph) == C.BOULDER
            && C.sobj_at(C.BOULDER, C.gb.bhitpos.x, C.gb.bhitpos.y)) {
            C.pline(thump, "boulder");
            C.wake_nearto(C.gb.bhitpos.x, C.gb.bhitpos.y, 25);
        } else if (!C.accessible(C.gb.bhitpos.x, C.gb.bhitpos.y)
                   || C.IS_FURNITURE(C.levl[C.gb.bhitpos.x][C.gb.bhitpos.y].typ)) {
            /* similar to 'F'orcefight with a melee weapon; we know that
               the spot can be seen or we wouldn't have gotten this far */
            C.You("uselessly attack %s.",
                (C.levl[C.gb.bhitpos.x][C.gb.bhitpos.y].typ == C.STONE
                 || C.levl[C.gb.bhitpos.x][C.gb.bhitpos.y].typ == C.SCORR)
                ? "stone"
                : C.glyph_is_cmap(glyph)
                  ? C.the(C.defsyms[C.glyph_to_cmap(glyph)].explanation)
                  : "an unknown obstacle");
        } else {
            C.You("miss; there is no one there to hit.");
        }
    }
    C.u_wipe_engr(2); /* same as for melee or throwing */
    return freehit ? C.ECMD_OK : C.ECMD_TIME;
}

export function use_cream_pie(obj)
{
    let wasblind = C.Blind;
    let wascreamed = C.u.ucreamed;
    let several = 0;

    if (obj.quan > 1n) {
        several = 1;
        obj = C.splitobj(obj, 1n);
    }
    if (C.Hallucination)
        C.You("give yourself a facial.");
    else
        C.You("immerse your %s in %s%s.", C.body_part(C.FACE),
              several ? "one of " : "",
              several ? C.makeplural(C.the(C.xname(obj))) : C.the(C.xname(obj)));
    if (C.can_blnd(0, C.gy.youmonst, C.AT_WEAP, obj)) {
        let blindinc = (C.rngSource(3585, 60), C.rnd(25));

        C.u.ucreamed += blindinc;
        C.make_blinded(C.BlindedTimeout + C.long(blindinc), 0);
        if (!C.Blind || (C.Blind && wasblind))
            C.pline("There's %ssticky goop all over your %s.",
                  wascreamed ? "more " : "", C.body_part(C.FACE));
        else /* Blind  && !wasblind */
            C.You_cant("see through all the sticky goop on your %s.",
                     C.body_part(C.FACE));
    }

    C.setnotworn(obj);
    /* useup() is appropriate, but we want costly_alteration()'s message */
    C.costly_alteration(obj, C.COST_SPLAT);
    C.obj_extract_self(obj);
    C.delobj(obj);
    return C.ECMD_OK;
}

/* getobj callback for object to rub royal jelly on */

export function jelly_ok(obj)
{
    if (obj && obj.otyp == C.EGG)
        return C.GETOBJ_SUGGEST;

    return C.GETOBJ_EXCLUDE;
}

export function use_royal_jelly(optr)
{
    let oldcorpsenm;
    let was_timed;
    let eobj, obj = optr.value;
    let splitit = (obj.quan > 1n);

    if (splitit)
        obj = C.splitobj(obj, 1n);
    /* remove from inventory so that it won't be offered as a choice
       to rub on itself */
    C.freeinv(obj);

    /* right now you can rub one royal jelly on an entire stack of eggs */
    eobj = C.getobj("rub the royal jelly on", jelly_ok, C.GETOBJ_PROMPT);
    if (!eobj) {
        if (splitit) {
            C.unsplitobj(obj);
            C.update_inventory(); /* freeinv() updated perminv w/ obj omitted */
        } else {
            /* this lump was already separate; pervent merge */
            C.addinv_nomerge(obj); /* put unused lump back; updates perminv */
        }
        return C.ECMD_CANCEL;
    }

    C.You("smear royal jelly all over %s.", C.yname(eobj));
    useup_jelly: {
    if (eobj.otyp != C.EGG) {
        C.pline1(C.nothing_happens);
        break useup_jelly;
    }

    oldcorpsenm = eobj.corpsenm;
    if (eobj.corpsenm == C.PM_KILLER_BEE)
        eobj.corpsenm = C.PM_QUEEN_BEE;

    if (obj.cursed) {
        if (eobj.timed || eobj.corpsenm != oldcorpsenm)
            C.pline("The %s %s feebly.", C.xname(eobj), C.otense(eobj, "quiver"));
        else
            C.pline("%s", C.nothing_seems_to_happen);
        C.kill_egg(eobj);
        break useup_jelly;
    }

    was_timed = eobj.timed;
    if (eobj.corpsenm != C.NON_PM) {
        if (!eobj.timed)
            C.attach_egg_hatch_timeout(eobj, 0n);
        /* blessed royal jelly will make the hatched creature think
           you're the parent - but has no effect if you laid the egg */
        if (obj.blessed && !eobj.spe)
            eobj.spe = 2;
    }

    if ((eobj.timed && !was_timed) || eobj.spe == 2
        || eobj.corpsenm != oldcorpsenm)
        C.pline("The %s %s briefly.", C.xname(eobj), C.otense(eobj, "quiver"));
    else
        C.pline("%s", C.nothing_seems_to_happen);
    }

    /* not useup() because we've already done freeinv() */
    C.setnotworn(obj);
    C.obfree(obj, 0);
    optr.value = 0;
    return C.ECMD_TIME;
}

export function grapple_range()
{
    let typ = C.uwep_skill_type();
    let max_range = 4;

    if (typ == C.P_NONE || C.P_SKILL(typ) <= C.P_BASIC)
        max_range = 4;
    else if (C.P_SKILL(typ) == C.P_SKILLED)
        max_range = 5;
    else
        max_range = 8;
    return max_range;
}

export function can_grapple_location(x, y)
{
    return (Number(Boolean(C.isok(x, y) && C.cansee(x, y) && C.distu(x, y) <= C.callLocal(grapple_range))));
}

export function display_grapple_positions(on_off)
{
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        C.tmp_at(C.DISP_BEAM, C.cmap_to_glyph(C.S_goodpos));
        for (dx = -3; dx <= 3; dx++)
            for (dy = -3; dy <= 3; dy++) {
                x = dx + C.int(C.u.ux);
                y = dy + C.int(C.u.uy);
                if (C.callLocal(can_grapple_location, x, y) && !C.u_at(x, y)) {
                    C.tmp_at(x, y);
                }
            }
    } else {
        /* off */
        C.tmp_at(C.DISP_END, 0);
    }
}

export function use_grapple(obj)
{
    let res = C.ECMD_OK, typ, tohit;
    let save_confirm;
    const cc = C.localRecord("struct nhcoord");
    let mtmp;
    let otmp;

    /* Are you allowed to use the hook? */
    if (C.u.uswallow) {
        C.pline(not_enough_room);
        return C.ECMD_OK;
    }
    if (obj != C.uwep) {
        /* "cast": grappling hook evolved from slash'em's fishing pole */
        if (C.wield_tool(obj, "cast")) {
            C.cmdq_add_ec(C.CQ_CANNED, doapply);
            C.cmdq_add_key(C.CQ_CANNED, obj.invlet);
            return C.ECMD_TIME;
        }
        return C.ECMD_OK;
    }
    /* assert(obj == uwep); */

    /* Prompt for a location */
    C.pline(where_to_hit);
    cc.x = C.u.ux;
    cc.y = C.u.uy;
    C.getpos_sethilite(display_grapple_positions, can_grapple_location);
    if (C.getpos(cc, 1, "the spot to hit") < 0)
        /* ESC; uses turn iff grapnel became wielded */
        return (res | C.ECMD_CANCEL);

    /* Calculate range; unlike use_pole(), there's no minimum for range */
    typ = C.uwep_skill_type();
    if (C.distu(cc.x, cc.y) > C.callLocal(grapple_range)) {
        C.pline("Too far!");
        return res;
    } else if (!C.cansee(cc.x, cc.y)) {
        C.You(cant_see_spot);
        return res;
    } else if (!C.couldsee(cc.x, cc.y)) { /* Eyes of the Overworld */
        C.You(cant_reach);
        return res;
    }

    /* What do you want to hit? */
    tohit = (C.rngSource(3776, 66), C.rn2(5));
    if (typ != C.P_NONE && C.P_SKILL(typ) >= C.P_SKILLED) {
        let tmpwin = C.create_nhwindow(C.NHW_MENU);
        const any = C.localRecord("union any");
        let buf = C.stackAlloc(256);
        const selected = C.localScalar("menu_item *");
        let clr = C.NO_COLOR;

        C.copyRecord(any, C.cg.zeroany); /* set all bits to zero */
        any.a_int = 1; /* use index+1 (can't use 0) as identifier */
        C.start_menu(tmpwin, C.MENU_BEHAVE_STANDARD);
        any.a_int++;
        C.Sprintf(buf, "an object on the %s", C.surface(cc.x, cc.y));
        C.add_menu(tmpwin, C.nul_glyphinfo, any, 0, 0, C.ATR_NONE,
                 clr, buf, C.MENU_ITEMFLAGS_NONE);
        any.a_int++;
        C.add_menu(tmpwin, C.nul_glyphinfo, any, 0, 0, C.ATR_NONE,
                 clr, "a monster", C.MENU_ITEMFLAGS_NONE);
        any.a_int++;
        C.Sprintf(buf, "the %s", C.surface(cc.x, cc.y));
        C.add_menu(tmpwin, C.nul_glyphinfo, any, 0, 0, C.ATR_NONE, clr,
                 buf, C.MENU_ITEMFLAGS_NONE);
        C.end_menu(tmpwin, "Aim for what?");
        tohit = (C.rngSource(3799, 66), C.rn2(4));
        if (C.select_menu(tmpwin, C.PICK_ONE, selected) > 0
            && (C.rngSource(3801, 66), C.rn2(C.P_SKILL(typ) > C.P_SKILLED ? 20 : 2)))
            tohit = C.record("struct mi", selected.value).item.a_int - 1;
        C.free(selected.value);
        C.destroy_nhwindow(tmpwin);
    }

    /* possibly scuff engraving at your feet;
       any engraving at the target location is unaffected */
    if (tohit == 2 || !(C.rngSource(3809, 66), C.rn2(2)))
        C.u_wipe_engr((C.rngSource(3810, 66), C.rnd(2)));

    /* What did you hit? */
    switch (tohit) {
    case 0: /* Trap */
        /* FIXME -- untrap needs to deal with non-adjacent traps */
        break;
    case 1: /* Object */
        if ((otmp = C.svl.level.objects[cc.x][cc.y]) != 0) {
            C.You("snag an object from the %s!", C.surface(cc.x, cc.y));
            C.pickup_object(otmp, 1n, 0);
            /* If pickup fails, leave it alone */
            C.newsym(cc.x, cc.y);
            return C.ECMD_TIME;
        }
        break;
    case 2: /* Monster */
        C.copyRecord(C.gb.bhitpos, cc);
        if ((mtmp = C.m_at(cc.x, cc.y)) == 0)
            break;
        C.gn.notonhead = (Number(Boolean(C.gb.bhitpos.x != mtmp.mx || C.gb.bhitpos.y != mtmp.my)));
        save_confirm = C.flags.confirm;
        if (C.verysmall(mtmp.data) && !(C.rngSource(3832, 66), C.rn2(4))
            && C.enexto(cc, C.u.ux, C.u.uy, 0)) {
            C.flags.confirm = 0;
            C.attack_checks(mtmp, C.uwep);
            C.flags.confirm = save_confirm;
            C.check_caitiff(mtmp); /* despite fact there's no damage */
            C.You("pull in %s!", C.mon_nam(mtmp));
            mtmp.mundetected = 0;
            C.rloc_to(mtmp, cc.x, cc.y);
            return C.ECMD_TIME;
        } else if ((!C.bigmonst(mtmp.data) && !C.strongmonst(mtmp.data))
                   || (C.rngSource(3843, 66), C.rn2(4))) {
            C.flags.confirm = 0;
            C.attack_checks(mtmp, C.uwep);
            C.flags.confirm = save_confirm;
            C.thitmonst(mtmp, C.uwep);
            return C.ECMD_TIME;
        }

    /*FALLTHRU*/
    case 3: /* Surface */
        if (C.IS_AIR(C.levl[cc.x][cc.y].typ) || C.is_pool(cc.x, cc.y))
            C.pline_The("hook slices through the %s.", C.surface(cc.x, cc.y));
        else {
            C.You("are yanked toward the %s!", C.surface(cc.x, cc.y));
            C.hurtle(C.sgn(cc.x - C.u.ux), C.sgn(cc.y - C.u.uy), 1, 0);
            C.spoteffects(1);
        }
        return C.ECMD_TIME;
    default: /* Yourself (oops!) */
        if (C.P_SKILL(typ) <= C.P_BASIC) {
            C.You("hook yourself!");
            C.losehp((C.Half_physical_damage ? Math.trunc(C.div(((C.rngSource(3865, 66), (C.rn2(10) + (10))) + 1) , 2)) : (C.rngSource(3865, 66), (C.rn2(10) + (10)))), "a grappling hook",
                   C.KILLED_BY);
            return C.ECMD_TIME;
        }
        break;
    }
    C.pline1(C.nothing_happens);
    return C.ECMD_TIME;
}

export function discard_broken_wand()
{
    let obj;

    obj = C.gc.current_wand; /* [see dozap() and destroy_items()] */
    C.gc.current_wand = 0;
    if (obj)
        C.delobj(obj);
    C.nomul(0);
}

export function broken_wand_explode(obj, dmg, expltype)
{
    C.explode(C.u.ux, C.u.uy, -(obj.otyp), dmg, C.WAND_CLASS, expltype);
    C.makeknown(obj.otyp); /* explode describes the effect */
    C.callLocal(discard_broken_wand);
}

/* if x,y has lava or water, dunk any boulders at that location into it */

export function maybe_dunk_boulders(x, y)
{
    let otmp;

    while (C.is_pool_or_lava(x, y) && (otmp = C.sobj_at(C.BOULDER, x, y)) != 0) {
        C.obj_extract_self(otmp);
        C.boulder_hits_pool(otmp, x, y, 0);
    }
}

/* return 1 if the wand is broken, hence some time elapsed */

export function do_break_wand(obj)
{
    const nothing_else_happens = "But nothing else happens...";
    let i;
    let x, y;
    let mon;
    let dmg, damage;
    let affects_objects;
    let shop_damage = 0;
    let fillmsg = 0;
    let confirm = C.stackAlloc(128), buf = C.stackAlloc(256);
    let is_fragile = (Number(Boolean(C.objdescr_is(obj, "balsa")
                          || C.objdescr_is(obj, "glass"))));

    if (C.nohands(C.gy.youmonst.data)) {
        C.You_cant("break %s without hands!", C.yname(obj));
        return C.ECMD_OK;
    } else if (!C.freehand()) {
        C.Your("%s are occupied!", C.makeplural(C.body_part(C.HAND)));
        return C.ECMD_OK;
    } else if (C.ACURR(C.A_STR) < (is_fragile ? 5 : 10)) {
        C.You("don't have the strength to break %s!", C.yname(obj));
        return C.ECMD_OK;
    }
    if (!C.paranoid_query(C.ParanoidBreakwand,
                        C.safe_qbuf(confirm,
                                  "Are you really sure you want to break ",
                                  "?", obj, C.yname, C.ysimple_name, "the wand")))
        return C.ECMD_OK;
    C.pline("Raising %s high above your %s, you %s it in two!", C.yname(obj),
          C.body_part(C.HEAD), is_fragile ? "snap" : "break");

    /* [ALI] Do this first so that wand is removed from bill. Otherwise,
     * the freeinv() below also hides it from setpaid() which causes problems.
     */
    if (obj.unpaid) {
        C.check_unpaid(obj); /* Extra charge for use */
        C.costly_alteration(obj, C.COST_DSTROY);
    }

    C.gc.current_wand = obj; /* destroy_items might reset this */
    C.freeinv(obj);       /* hide it from destroy_items instead... */
    C.setnotworn(obj);    /* so we need to do this ourselves */

    if (!C.zappable(obj)) {
        C.pline(nothing_else_happens);
        C.callLocal(discard_broken_wand);
        return C.ECMD_TIME;
    }
    /* successful call to zappable() consumes a charge; put it back */
    obj.spe++;
    /* might have "wrested" a final charge, taking it from 0 to -1;
       if so, we just brought it back up to 0, which wouldn't do much
       below so give it 1..3 charges now, usually making it stronger
       than an ordinary last charge (the wand is already gone from
       inventory, so perm_invent can't accidentally reveal this) */
    if (!obj.spe)
        obj.spe = (C.rngSource(3967, 70), C.rnd(3));

    obj.ox = C.u.ux;
    obj.oy = C.u.uy;
    dmg = obj.spe * 4;
    affects_objects = 0;

    switch (obj.otyp) {
    case C.WAN_OPENING:
        if (C.u.ustuck) {
            C.release_hold();
            if (obj.dknown)
                C.makeknown(C.WAN_OPENING);
            C.callLocal(discard_broken_wand);
            return C.ECMD_TIME;
        }

        /*FALLTHRU*/
    case C.WAN_WISHING:
    case C.WAN_NOTHING:
    case C.WAN_LOCKING:
    case C.WAN_PROBING:
    case C.WAN_ENLIGHTENMENT:
    case C.WAN_SECRET_DOOR_DETECTION:
    case C.WAN_STASIS:
        C.pline(nothing_else_happens);
        C.callLocal(discard_broken_wand);
        return C.ECMD_TIME;
    case C.WAN_DEATH:
    case C.WAN_LIGHTNING:
        C.callLocal(broken_wand_explode, obj, dmg * 4, C.EXPL_MAGICAL);
        return C.ECMD_TIME;
    case C.WAN_FIRE:
        C.callLocal(broken_wand_explode, obj, dmg * 2, C.EXPL_FIERY);
        return C.ECMD_TIME;
    case C.WAN_COLD:
        C.callLocal(broken_wand_explode, obj, dmg * 2, C.EXPL_FROSTY);
        return C.ECMD_TIME;
    case C.WAN_MAGIC_MISSILE:
        C.callLocal(broken_wand_explode, obj, dmg, C.EXPL_MAGICAL);
        return C.ECMD_TIME;
    case C.WAN_STRIKING:
        /* we want this before the explosion instead of at the very end */
        ;
        C.pline("A wall of force smashes down around you!");
        dmg = (C.rngSource(4012, 70), C.d(1 + obj.spe, 6)); /* normally 2d12 */

        /*FALLTHRU*/
    case C.WAN_CANCELLATION:
    case C.WAN_POLYMORPH:
    case C.WAN_TELEPORTATION:
    case C.WAN_UNDEAD_TURNING:
        affects_objects = 1;
        break;
    default:
        break;
    }

    /* magical explosion and its visual effect occur before specific effects
     */
    /* [TODO?  This really ought to prevent the explosion from being
       fatal so that we never leave a bones file where none of the
       surrounding targets (or underlying objects) got affected yet.] */
    C.explode(obj.ox, obj.oy, -(obj.otyp), (C.rngSource(4030, 70), C.rnd(dmg)), C.WAND_CLASS,
            C.EXPL_MAGICAL);

    /* prepare for potential feedback from polymorph... */
    C.zapsetup();

    /* this makes it hit us last, so that we can see the action first */
    for (i = 0; i <= C.N_DIRS; i++) {
        C.gb.bhitpos.x = x = obj.ox + C.xdir[i];
        C.gb.bhitpos.y = y = obj.oy + C.ydir[i];
        if (!C.isok(x, y))
            continue;

        if (obj.otyp == C.WAN_DIGGING) {
            let typ;
            let dcres = C.dig_check(0, x, y);

            if (dcres < C.DIGCHECK_FAILED || dcres == C.DIGCHECK_FAIL_BOULDER) {
                if (C.IS_WALL(C.levl[x][y].typ) || C.IS_DOOR(C.levl[x][y].typ)) {
                    /* normally, pits and holes don't anger guards, but they
                     * do if it's a wall or door that's being dug */
                    C.watch_dig(0, x, y, 1);
                    if (C.byte(C.in_rooms(x, y, C.SHOPBASE)).value)
                        shop_damage = 1;
                }
                if (C.levl[x][y].typ == C.ICE)
                    C.spot_stop_timers(x, y, C.MELT_ICE_AWAY);
                /*
                 * Let liquid flow into the newly created pits.
                 * Adjust corresponding code in music.c for
                 * drum of earthquake if you alter this sequence.
                 */
                typ = C.fillholetyp(x, y, 0);
                if (typ != C.ROOM) {
                    C.levl[x][y].typ = typ, C.levl[x][y].flags = 0;
                    C.liquid_flow(x, y, typ, C.t_at(x, y),
                                fillmsg
                                  ? 0
                                  : "Some holes are quickly filled with %s!");
                    fillmsg = 1;
                } else {
                    C.digactualhole(x, y, 0,
                                  ((C.rngSource(4072, 70), C.rn2(obj.spe)) < 3
                                   || (!C.Can_dig_down(C.u.uz)
                                       && !C.levl[x][y].candig)) ? C.PIT : C.HOLE);
                }
            }
            C.fill_pit(x, y);
            C.callLocal(maybe_dunk_boulders, x, y);
            C.recalc_block_point(x, y);
            continue;
        } else if (obj.otyp == C.WAN_CREATE_MONSTER) {
            /* u.ux,u.uy creates it near you--x,y might create it in rock */
            C.makemon(0, C.u.ux, C.u.uy, C.NO_MM_FLAGS);
            continue;
        } else if (x != C.u.ux || y != C.u.uy) {
            /*
             * Wand breakage is targeting a square adjacent to the hero,
             * which might contain a monster or a pile of objects or both.
             * Handle objects last; avoids having undead turning raise an
             * undead's corpse and then attack resulting undead monster.
             * obj->bypass in bhitm() prevents the polymorphing of items
             * dropped due to monster's polymorph and prevents undead
             * turning that kills an undead from raising resulting corpse.
             */
            if ((mon = C.m_at(x, y)) != 0) {
                C.bhitm(mon, obj);
                /* if (disp.botl) bot(); */
            }
            if (affects_objects && C.svl.level.objects[x][y]) {
                C.bhitpile(obj, C.bhito, x, y, 0);
                if (C.disp.botl)
                    C.bot(); /* potion effects */
            }
        } else {
            /*
             * Wand breakage is targeting the hero.  Using xdir[]+ydir[]
             * deltas for location selection causes this case to happen
             * after all the surrounding squares have been handled.
             * Process objects first, in case damage is fatal and leaves
             * bones, or teleportation sends one or more of the objects to
             * same destination as hero (lookhere/autopickup); also avoids
             * the polymorphing of gear dropped due to hero's transformation.
             * (Unlike with monsters being hit by zaps, we can't rely on use
             * of obj->bypass in the zap code to accomplish that last case
             * since it's also used by retouch_equipment() for polyself.)
             */
            if (affects_objects && C.svl.level.objects[x][y]) {
                C.bhitpile(obj, C.bhito, x, y, 0);
                if (C.disp.botl)
                    C.bot(); /* potion effects */
            }
            damage = C.zapyourself(obj, 0);
            if (damage) {
                C.Sprintf(buf, "killed %sself by breaking a wand", C.uhim());
                C.losehp((C.Half_physical_damage ? Math.trunc(C.div((damage + 1) , 2)) : damage), buf, C.NO_KILLER_PREFIX);
            }
            if (C.disp.botl)
                C.bot(); /* blindness */
        }
    }

    /* potentially give post zap/break feedback */
    C.zapwrapup();

    /* Note: if player fell thru, this call is a no-op.
       Damage is handled in digactualhole in that case */
    if (shop_damage)
        C.pay_for_damage("dig into", 0);

    if (obj.otyp == C.WAN_LIGHT)
        C.litroom(1, obj); /* only needs to be done once */

    C.callLocal(discard_broken_wand);
    return C.ECMD_TIME;
}

/* getobj callback for object to apply - this is more complex than most other
 * callbacks because there are a lot of appliables */

export function apply_ok(obj)
{
    if (!obj)
        return C.GETOBJ_EXCLUDE;

    /* all tools, all wands (breaking), all spellbooks (flipping through -
       including blank/novel/Book of the Dead) */
    if (obj.oclass == C.TOOL_CLASS || obj.oclass == C.WAND_CLASS
        || obj.oclass == C.SPBOOK_CLASS)
        return C.GETOBJ_SUGGEST;

    /* applying coins to flip them is a minor easter egg, so do not suggest
       coin application to the player */
    if (obj.oclass == C.COIN_CLASS)
        return C.GETOBJ_DOWNPLAY;

    /* certain weapons */
    if (obj.oclass == C.WEAPON_CLASS
        && (C.is_pick(obj) || C.is_axe(obj) || C.is_pole(obj)
            || obj.otyp == C.BULLWHIP))
        return C.GETOBJ_SUGGEST;

    if (obj.oclass == C.POTION_CLASS) {
        /* permit applying unknown potions, but don't suggest them */
        if (!obj.dknown || !C.objects[obj.otyp].oc_name_known)
            return C.GETOBJ_DOWNPLAY;

        /* only applicable potion is oil, and it will only be suggested as a
           choice when already discovered */
        if (obj.otyp == C.POT_OIL)
            return C.GETOBJ_SUGGEST;
    }

    /* certain foods */
    if (obj.otyp == C.CREAM_PIE || obj.otyp == C.EUCALYPTUS_LEAF
        || obj.otyp == C.LUMP_OF_ROYAL_JELLY)
        return C.GETOBJ_SUGGEST;

    if (obj.otyp == C.BANANA && C.Hallucination)
        return C.GETOBJ_DOWNPLAY;

    if (C.is_graystone(obj)) {
        /* The only case where we don't suggest a gray stone is if we KNOW it
           isn't a touchstone. */
        if (!obj.dknown)
            return C.GETOBJ_SUGGEST;

        if (obj.otyp != C.TOUCHSTONE
            && (C.objects[C.TOUCHSTONE].oc_name_known
                || C.objects[obj.otyp].oc_name_known))
            return C.GETOBJ_EXCLUDE_SELECTABLE;

        return C.GETOBJ_SUGGEST;
    }

    /* item can't be applied; if picked anyway,
       _EXCLUDE would yield "That is a silly thing to apply.",
       _EXCLUDE_SELECTABLE yields "Sorry, I don't know how to use that." */
    return C.GETOBJ_EXCLUDE_SELECTABLE;
}

/* the #apply command, 'a' */

export function doapply()
{
    const obj = C.localScalar("struct obj *");
    let res = C.ECMD_TIME;

    if (C.nohands(C.gy.youmonst.data)) {
        C.You("aren't able to use or apply tools in your current form.");
        return C.ECMD_OK;
    }
    if (C.check_capacity(0))
        return C.ECMD_OK;

    obj.value = C.getobj("use or apply", apply_ok, C.GETOBJ_NOFLAGS);
    if (!obj.value)
        return C.ECMD_CANCEL;

    if (!C.retouch_object(obj, 0))
        return C.ECMD_TIME; /* evading your grasp costs a turn; just be
                             grateful that you don't drop it as well */

    const handled = C.useExtensionObject?.(obj.value);
    if (handled === true || handled === 'used_up') {
        if (handled === 'used_up') C.useup(obj.value);
        return C.ECMD_TIME;
    }
    if (handled === 'box') return C.use_container(obj, 1, 0);
    if (handled === false) {
        C.pline("Sorry, I don't know how to use that.");
        return C.ECMD_OK;
    }

    if (obj.value.oclass == C.WAND_CLASS)
        return C.callLocal(do_break_wand, obj.value);

    if (obj.value.oclass == C.SPBOOK_CLASS)
        return C.callLocal(flip_through_book, obj.value);

    if (obj.value.oclass == C.COIN_CLASS)
        return C.callLocal(flip_coin, obj.value);

    switch (obj.value.otyp) {
    case C.BLINDFOLD:
    case C.LENSES:
        if (obj.value == C.ublindf) {
            if (!C.cursed(obj.value))
                C.Blindf_off(obj.value);
        } else if (!C.ublindf) {
            C.Blindf_on(obj.value);
        } else {
            C.You("are already %s.",
                (C.ublindf.otyp == C.TOWEL) ? "covered by a towel"
                : (C.ublindf.otyp == C.BLINDFOLD) ? "wearing a blindfold"
                  : "wearing lenses");
        }
        break;
    case C.CREAM_PIE:
        res = C.callLocal(use_cream_pie, obj.value);
        obj.value = 0;
        break;
    case C.LUMP_OF_ROYAL_JELLY:
        res = C.callLocal(use_royal_jelly, obj);
        break;
    case C.BULLWHIP:
        res = C.callLocal(use_whip, obj.value);
        break;
    case C.GRAPPLING_HOOK:
        res = C.callLocal(use_grapple, obj.value);
        break;
    case C.LARGE_BOX:
    case C.CHEST:
    case C.ICE_BOX:
    case C.SACK:
    case C.BAG_OF_HOLDING:
    case C.OILSKIN_SACK:
        res = C.use_container(obj, 1, 0);
        break;
    case C.BAG_OF_TRICKS:
        C.bagotricks(obj.value, 0, 0);
        break;
    case C.CAN_OF_GREASE:
        res = C.callLocal(use_grease, obj.value);
        break;
    case C.LOCK_PICK:
    case C.CREDIT_CARD:
    case C.SKELETON_KEY:
        res = (C.pick_lock(obj.value, 0, 0, 0) != 0) ? C.ECMD_TIME : C.ECMD_OK;
        break;
    case C.PICK_AXE:
    case C.DWARVISH_MATTOCK:
        res = C.use_pick_axe(obj.value);
        break;
    case C.TINNING_KIT:
        C.callLocal(use_tinning_kit, obj.value);
        break;
    case C.LEASH:
        res = C.callLocal(use_leash, obj.value);
        break;
    case C.SADDLE:
        res = C.use_saddle(obj.value);
        break;
    case C.MAGIC_WHISTLE:
        C.callLocal(use_magic_whistle, obj.value);
        break;
    case C.TIN_WHISTLE:
        C.callLocal(use_whistle, obj.value);
        break;
    case C.EUCALYPTUS_LEAF:
        /* MRKR: Every Australian knows that a gum leaf makes an excellent
         * whistle, especially if your pet is a tame kangaroo named Skippy.
         */
        if (obj.value.blessed) {
            C.callLocal(use_magic_whistle, obj.value);
            /* sometimes the blessing will be worn off */
            if (!(C.rngSource(4316, 72), C.rn2(49))) {
                if (!C.Blind) {
                    C.pline("%s %s.", C.Yobjnam2(obj.value, "glow"), C.hcolor("brown"));
                    C.set_bknown(obj.value, 1);
                }
                C.unbless(obj.value);
            }
        } else {
            C.callLocal(use_whistle, obj.value);
        }
        break;
    case C.STETHOSCOPE:
        res = C.callLocal(use_stethoscope, obj.value);
        break;
    case C.MIRROR:
        res = C.callLocal(use_mirror, obj.value);
        break;
    case C.BELL:
    case C.BELL_OF_OPENING:
        C.callLocal(use_bell, obj);
        break;
    case C.CANDELABRUM_OF_INVOCATION:
        C.callLocal(use_candelabrum, obj.value);
        break;
    case C.WAX_CANDLE:
    case C.TALLOW_CANDLE:
        C.callLocal(use_candle, obj);
        break;
    case C.OIL_LAMP:
    case C.MAGIC_LAMP:
    case C.BRASS_LANTERN:
        C.callLocal(use_lamp, obj.value);
        break;
    case C.POT_OIL:
        C.callLocal(light_cocktail, obj);
        break;
    case C.EXPENSIVE_CAMERA:
        res = C.callLocal(use_camera, obj.value);
        break;
    case C.TOWEL:
        res = C.callLocal(use_towel, obj.value);
        break;
    case C.CRYSTAL_BALL:
        C.use_crystal_ball(obj);
        break;
    case C.MAGIC_MARKER:
        res = C.dowrite(obj.value);
        break;
    case C.TIN_OPENER:
        res = C.use_tin_opener(obj.value);
        break;
    case C.FIGURINE:
        res = C.callLocal(use_figurine, obj);
        break;
    case C.UNICORN_HORN:
        C.callLocal(use_unicorn_horn, obj);
        break;
    case C.WOODEN_FLUTE:
    case C.MAGIC_FLUTE:
    case C.TOOLED_HORN:
    case C.FROST_HORN:
    case C.FIRE_HORN:
    case C.WOODEN_HARP:
    case C.MAGIC_HARP:
    case C.BUGLE:
    case C.LEATHER_DRUM:
    case C.DRUM_OF_EARTHQUAKE:
        res = C.do_play_instrument(obj.value);
        break;
    case C.HORN_OF_PLENTY: /* not a musical instrument */
        C.hornoplenty(obj.value, 0, 0);
        break;
    case C.LAND_MINE:
    case C.BEARTRAP:
        C.callLocal(use_trap, obj.value);
        if (C.go.occupation == C.callbackAddress(set_trap))
            obj.value = 0; /* not gone yet but behave as if it was */
        break;
    case C.FLINT:
    case C.LUCKSTONE:
    case C.LOADSTONE:
    case C.TOUCHSTONE:
        res = C.callLocal(use_stone, obj.value);
        break;
    case C.BANANA:
        if (C.Hallucination) {
            C.pline("It rings! ... But no-one answers.");
            break;
        }

        /*FALLTHRU*/
    default:
        /* Pole-weapons can strike at a distance */
        if (C.is_pole(obj.value)) {
            res = C.callLocal(use_pole, obj.value, 0);
            break;
        } else if (C.is_pick(obj.value) || C.is_axe(obj.value)) {
            res = C.use_pick_axe(obj.value);
            break;
        }
        C.pline("Sorry, I don't know how to use that.");
        return C.ECMD_FAIL;
    }
    /* This assumes that anything that potentially destroyed obj has kept
     * track of it and set obj to null before this point. */
    if (obj.value && obj.value.oartifact) {
        res |= C.arti_speak(obj.value); /* sets ECMD_TIME bit if artifact speaks */
    }
    return res;
}

/* Keep track of unfixable troubles for purposes of messages saying you feel
 * great.
 */

export function unfixable_trouble_count(is_horn)
{
    let unfixable_trbl = 0;

    if (C.Stoned)
        unfixable_trbl++;
    if (C.Slimed)
        unfixable_trbl++;
    if (C.Strangled)
        unfixable_trbl++;
    if (C.ATEMP(C.A_DEX) < 0 && C.Wounded_legs)
        unfixable_trbl++;
    if (C.ATEMP(C.A_STR) < 0 && C.u.uhs >= C.WEAK)
        unfixable_trbl++;
    /* lycanthropy is undesirable, but it doesn't actually make you feel bad
       so don't count it as a trouble which can't be fixed */

    /*
     * Unicorn horn can fix these when they're timed but not when
     * they aren't.  Potion of restore ability doesn't touch them,
     * so they're always unfixable for the not-unihorn case.
     * [Most of these are timed only, so always curable via horn.
     * An exception is Stunned, which can be forced On by certain
     * polymorph forms (stalker, bats).]
     */
    if (C.Sick && (!is_horn || (C.Sick & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;
    if (C.Stunned && (!is_horn || (C.HStun & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;
    if (C.Confusion && (!is_horn || (C.HConfusion & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;
    if (C.Hallucination && (!is_horn || (C.HHallucination & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;
    if (C.Vomiting && (!is_horn || (C.Vomiting & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;
    if (C.Deaf && (!is_horn || (C.HDeaf & ~C.TIMEOUT) != 0n))
        unfixable_trbl++;

    return unfixable_trbl;
}

export function flip_through_book(obj)
{
    if (C.Underwater) {
        C.You("don't want to get the pages even more soggy, do you?");
        return C.ECMD_OK;
    }

    C.You("flip through the pages of %s.", C.thesimpleoname(obj));

    if (obj.otyp == C.SPE_BOOK_OF_THE_DEAD) {
        if (!C.Deaf) {
            if (!C.Hallucination) {
                ;
            }
            C.You_hear("the pages make an unpleasant %s sound.",
                     C.Hallucination ? "chuckling"
                                   : "rustling");
        } else if (!C.Blind) {
            C.You_see("the pages glow faintly %s.", C.hcolor(C.NH_RED));
        } else {
            C.You_feel("the pages tremble.");
        }
    } else if (C.Blind) {
        C.pline("The pages feel %s.",
              C.Hallucination ? "freshly picked"
                            : "rough and dry");
    } else if (obj.otyp == C.SPE_BLANK_PAPER) {
        C.pline("This spellbook %s.",
              C.Hallucination ? "doesn't have much of a plot"
                            : "has nothing written in it");
        C.makeknown(obj.otyp);
    } else if (C.Hallucination) {
        C.You("enjoy the animated initials.");
    } else if (obj.otyp == C.SPE_NOVEL) {
        C.pline("This looks like it might be interesting to read.");
    } else {
        const fadeness = [
            "fresh",
            "slightly faded",
            "very faded",
            "extremely faded",
            "barely visible"
        ];
        let findx = C.min(obj.spestudied, C.MAX_SPELL_STUDY);

        C.pline("The%s ink in this spellbook is %s.",
              C.objects[obj.otyp].oc_magic ? " magical" : "",
              fadeness[findx]);
    }

    return C.ECMD_TIME;
}

export function flip_coin(obj)
{
    let otmp = obj;
    let lose_coin = 0;

    C.You("flip %s.", C.an(C.singular(obj, C.xname)));
    if (C.Underwater) {
        C.pline("It tumbles away.");
        lose_coin = 1;
    } else if (C.Glib || C.Fumbling
               || (C.ACURR(C.A_DEX) < 10 && !(C.rngSource(4537, 75), C.rn2(C.ACURR(C.A_DEX))))) {
        C.pline("It slips between your %s.", C.fingers_or_gloves(0));
        lose_coin = 1;
    }

    if (lose_coin) {
        if (otmp.quan > 1n)
            otmp = C.splitobj(otmp, 1n);
        C.dropx(otmp);
        return C.ECMD_TIME;
    }
    if (C.Hallucination) {
        C.pline((C.rngSource(4549, 75), C.rn2(100)) ? "Wow, a double header!"
                        /* edge case */
                       : "The coin miraculously lands on its edge!");
    } else {
        C.pline("It comes up %s.", (C.rngSource(4553, 75), C.rn2(2)) ? "heads" : "tails");
    }
    return C.ECMD_TIME;
}

/*apply.c*/
