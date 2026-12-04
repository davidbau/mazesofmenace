/* NetHack 5.0	ball.c	$NHDT-Date: 1596498150 2020/08/03 23:42:30 $  $NHDT-Branch: NetHack-3.7 $:$NHDT-Revision: 1.51 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) David Cohrs, 2006. */
/* NetHack may be freely redistributed.  See license for details. */

import { C } from '../c-runtime/context.js';

/* Ball & Chain
 * =============================================================*/

export function ballrelease(showmsg)
{
    showmsg = C.boolean(showmsg);
    if (C.carried(C.uball) && !C.welded(C.uball)) {
        if (showmsg)
            C.pline("Startled, you drop the iron ball.");
        if (C.samePtr(C.uwep, C.uball))
            C.setuwep(0);
        if (C.samePtr(C.uswapwep, C.uball))
            C.setuswapwep(0);
        if (C.samePtr(C.uquiver, C.uball))
            C.setuqwep(0);
        /* [this used to test 'if (uwep != uball)' but that always passes
           after the setuwep() above] */
        C.freeinv(C.uball); /* remove from inventory but don't place on floor */
        C.encumber_msg();
    }
}

/* ball&chain might hit hero when falling through a trap door */
export function ballfall()
{
    let gets_hit;

    if (!C.uball || (C.uball && C.carried(C.uball) && C.welded(C.uball)))
        return;

    gets_hit = (((C.uball.ox != C.u.ux) || (C.uball.oy != C.u.uy))
                && ((C.samePtr(C.uwep, C.uball)) ? 0 : C.boolean(C.rn2(5, 51, 'ballfall'))));
    ballrelease(1);
    if (gets_hit) {
        let dmg = C.rn1(7, 25, 54, 'ballfall');

        C.pline_The("iron ball falls on your %s.", C.body_part(C.HEAD));
        if (C.uarmh) {
            if (C.hard_helmet(C.uarmh)) {
                C.pline("Fortunately, you are wearing a hard helmet.");
                dmg = 3;
            } else if (C.flags.verbose)
                C.pline("%s does not protect you.", C.Yname2(C.uarmh));
        }
        C.losehp((C.Half_physical_damage ? Math.trunc(C.int((dmg) + 1) / 2) : (dmg)), "crunched in the head by an iron ball",
               C.NO_KILLER_PREFIX);
    }
}

/*
 *  To make this work, we have to mess with the hero's mind.  The rules for
 *  ball&chain are:
 *
 *      1. If the hero can see them, fine.
 *      2. If the hero can't see either, it isn't seen.
 *      3. If either is felt it is seen.
 *      4. If either is felt and moved, it disappears.
 *
 *  If the hero can see, then when a move is done, the ball and chain are
 *  first picked up, the positions under them are corrected, then they
 *  are moved after the hero moves.  Not too bad.
 *
 *  If the hero is blind, then she can "feel" the ball and/or chain at any
 *  time.  However, when the hero moves, the felt ball and/or chain become
 *  unfelt and whatever was felt "under" the ball&chain appears.  Pretty
 *  nifty, but it requires that the ball&chain "remember" what was under
 *  them --- i.e. they pick-up glyphs when they are felt and drop them when
 *  moved (and felt).  When swallowed, the ball&chain are pulled completely
 *  off of the dungeon, but are still on the object chain.  They are placed
 *  under the hero when she is expelled.
 */

/*
 * from you.h
 *      int u.bglyph            glyph under the ball
 *      int u.cglyph            glyph under the chain
 *      int u.bc_felt           mask for ball/chain being felt
 *      #define BC_BALL  0x01   bit mask in u.bc_felt for ball
 *      #define BC_CHAIN 0x02   bit mask in u.bc_felt for chain
 *      int u.bc_order          ball & chain order
 *
 * u.bc_felt is also manipulated in display.c and read.c, the others only
 * in this file.  None of these variables are valid unless the player is
 * Blind.
 */

/* values for u.bc_order */
export const BCPOS_DIFFER = 0; /* ball & chain at different positions */
export const BCPOS_CHAIN = 1; /* chain on top of ball */
export const BCPOS_BALL = 2; /* ball on top of chain */

/*
 *  Place the ball & chain under the hero.  Make sure that the ball & chain
 *  variables are set (actually only needed when blind, but what the heck).
 *  It is assumed that when this is called, the ball and chain are NOT
 *  attached to the object list.
 *
 *  Should not be called while swallowed except on waterlevel.
 */
export function placebc_core()
{
    if (!C.uchain || !C.uball) {
        C.impossible("Where are your ball and chain?");
        return;
    }

    C.flooreffects(C.uchain, C.u.ux, C.u.uy, ""); /* chain might rust */

    if (C.carried(C.uball)) { /* the ball is carried */
        C.u.bc_order = BCPOS_DIFFER;
    } else {
        /* ball might rust -- already checked when carried */
        C.flooreffects(C.uball, C.u.ux, C.u.uy, "");
        C.place_object(C.uball, C.u.ux, C.u.uy);
        C.u.bc_order = BCPOS_CHAIN;
    }

    C.place_object(C.uchain, C.u.ux, C.u.uy);

    C.u.bglyph = C.u.cglyph = C.levl[C.u.ux][C.u.uy].glyph; /* pick up glyph */

    C.newsym(C.u.ux, C.u.uy);
    C.ballState.bcrestriction = 0;
}

export function unplacebc_core()
{
    if (C.u.uswallow) {
        if (C.Is_waterlevel(C.u.uz)) {
            /* we need to proceed with the removal from the floor
             * so that movebubbles() processing will disregard it as
             * intended. Ignore all the vision stuff.
             */
            if (!C.carried(C.uball))
                C.obj_extract_self(C.uball);
            C.obj_extract_self(C.uchain);
        }
        /* ball&chain not unplaced while swallowed */
        return;
    }

    if (!C.carried(C.uball)) {
        C.obj_extract_self(C.uball);
        if (C.Blind && (C.u.bc_felt & C.BC_BALL)) /* drop glyph */
            C.levl[C.uball.ox][C.uball.oy].glyph = C.u.bglyph;
        C.maybe_unhide_at(C.uball.ox, C.uball.oy);
        C.newsym(C.uball.ox, C.uball.oy);
    }
    C.obj_extract_self(C.uchain);
    if (C.Blind && (C.u.bc_felt & C.BC_CHAIN)) /* drop glyph */
        C.levl[C.uchain.ox][C.uchain.oy].glyph = C.u.cglyph;
    C.maybe_unhide_at(C.uchain.ox, C.uchain.oy);

    C.newsym(C.uchain.ox, C.uchain.oy);
    C.u.bc_felt = 0; /* feel nothing */
}

export function check_restriction(restriction)
{
    restriction = C.int(restriction);
    let ret = 0;

    if (!C.ballState.bcrestriction || (restriction == C.override_restriction))
        ret = 1;
    else
        ret = (C.ballState.bcrestriction == restriction) ? 1 : 0;
    return ret;
}

export function placebc()
{
    if (!check_restriction(0)) {
if (C.config_DEVELOPMENT_LOG) {
        let panicbuf = C.stackAlloc(C.BUFSZ);

        C.Sprintf(panicbuf, "placebc denied, restriction in effect");
        C.paniclog("placebc", panicbuf);
}
        return;
    }
    if (C.uchain && C.uchain.where != C.OBJ_FREE) {
        C.impossible("bc already placed?");
        return;
    }
    placebc_core();
}

export function unplacebc()
{
    if (C.ballState.bcrestriction) {
        C.impossible("unplacebc denied, restriction in place");
        return;
    }
    unplacebc_core();
}

export function unplacebc_and_covet_placebc()
{
    let restriction = 0;

    if (C.ballState.bcrestriction) {
        C.impossible("unplacebc_and_covet_placebc denied, already restricted");
    } else {
        restriction = C.ballState.bcrestriction = C.rnd(400, 229, 'unplacebc_and_covet_placebc');
        unplacebc_core();
    }
    return restriction;
}

export function lift_covet_and_placebc(pin)
{
    pin = C.int(pin);
    if (!check_restriction(pin)) {
if (C.config_DEVELOPMENT_LOG) {
        let panicbuf = C.stackAlloc(C.BUFSZ);

        C.Sprintf(panicbuf, "lift_covet_and_placebc denied, %s",
                (pin != C.ballState.bcrestriction) ? "pin mismatch"
                                       : "restriction in effect");
        C.paniclog("placebc", panicbuf);
}
        return;
    }
    if (C.uchain && C.uchain.where != C.OBJ_FREE) {
        C.impossible("bc already placed?");
        return;
    }
    placebc_core();
}

/* BREADCRUMBS */

/*
 *  Return the stacking of the hero's ball & chain.  This assumes that the
 *  hero is being punished.
 */
export function bc_order()
{
    let obj;

    if (C.uchain.ox != C.uball.ox || C.uchain.oy != C.uball.oy || C.carried(C.uball)
        || C.u.uswallow)
        return BCPOS_DIFFER;

    for (obj = C.svl.level.objects[C.uball.ox][C.uball.oy]; obj;
         obj = obj.nexthere) {
        if (C.samePtr(obj, C.uchain))
            return BCPOS_CHAIN;
        if (C.samePtr(obj, C.uball))
            return BCPOS_BALL;
    }
    C.impossible("bc_order:  ball&chain not in same location!");
    return BCPOS_DIFFER;
}

/*
 *  set_bc()
 *
 *  The hero is either about to go blind or already blind and just punished.
 *  Set up the ball and chain variables so that the ball and chain are "felt".
 */
export function set_bc(already_blind)
{
    already_blind = C.int(already_blind);
    let ball_on_floor = !C.carried(C.uball);

    C.u.bc_order = bc_order(); /* get the order */
    C.u.bc_felt = ball_on_floor ? C.BC_BALL | C.BC_CHAIN : C.BC_CHAIN; /* felt */

    if (already_blind || C.u.uswallow) {
        C.u.cglyph = C.u.bglyph = C.levl[C.u.ux][C.u.uy].glyph;
        return;
    }

    /*
     *  Since we can still see, remove the ball&chain and get the glyph that
     *  would be beneath them.  Then put the ball&chain back.  This is pretty
     *  disgusting, but it will work.
     */
    C.remove_object(C.uchain);
    if (ball_on_floor)
        C.remove_object(C.uball);

    C.newsym(C.uchain.ox, C.uchain.oy);
    C.u.cglyph = C.levl[C.uchain.ox][C.uchain.oy].glyph;

    if (C.u.bc_order == BCPOS_DIFFER) { /* different locations */
        C.place_object(C.uchain, C.uchain.ox, C.uchain.oy);
        C.newsym(C.uchain.ox, C.uchain.oy);
        if (ball_on_floor) {
            C.newsym(C.uball.ox, C.uball.oy); /* see under ball */
            C.u.bglyph = C.levl[C.uball.ox][C.uball.oy].glyph;
            C.place_object(C.uball, C.uball.ox, C.uball.oy);
            C.newsym(C.uball.ox, C.uball.oy); /* restore ball */
        }
    } else {
        C.u.bglyph = C.u.cglyph;
        if (C.u.bc_order == BCPOS_CHAIN) {
            C.place_object(C.uball, C.uball.ox, C.uball.oy);
            C.place_object(C.uchain, C.uchain.ox, C.uchain.oy);
        } else {
            C.place_object(C.uchain, C.uchain.ox, C.uchain.oy);
            C.place_object(C.uball, C.uball.ox, C.uball.oy);
        }
        C.newsym(C.uball.ox, C.uball.oy);
    }
}

/*
 *  move_bc()
 *
 *  Move the ball and chain.  This is called twice for every move.  The first
 *  time to pick up the ball and chain before the move, the second time to
 *  place the ball and chain after the move.  If the ball is carried, this
 *  function should never have BC_BALL as part of its control.
 *
 *  Should not be called while swallowed.
 */
export function move_bc(before, control, ballx, bally, chainx, chainy)
{
    before = C.int(before);
    control = C.int(control);
    ballx = C.coordxy(ballx);
    bally = C.coordxy(bally);
    chainx = C.coordxy(chainx);
    chainy = C.coordxy(chainy);
    if (C.Blind) {
        /*
         *  The hero is blind.  Time to work hard.  The ball and chain that
         *  are attached to the hero are very special.  The hero knows that
         *  they are attached, so when they move, the hero knows that they
         *  aren't at the last position remembered.  This is complicated
         *  by the fact that the hero can "feel" the surrounding locations
         *  at any time, hence, making one or both of them show up again.
         *  So, we have to keep track of which is felt at any one time and
         *  act accordingly.
         */
        if (!before) {
            if ((control & C.BC_CHAIN) && (control & C.BC_BALL)) {
                /*
                 *  Both ball and chain moved.  If felt, drop glyph.
                 */
                if (C.u.bc_felt & C.BC_BALL)
                    C.levl[C.uball.ox][C.uball.oy].glyph = C.u.bglyph;
                if (C.u.bc_felt & C.BC_CHAIN)
                    C.levl[C.uchain.ox][C.uchain.oy].glyph = C.u.cglyph;
                C.u.bc_felt = 0;

                /* Pick up glyph at new location. */
                C.u.bglyph = C.levl[ballx][bally].glyph;
                C.u.cglyph = C.levl[chainx][chainy].glyph;

                C.movobj(C.uball, ballx, bally);
                C.movobj(C.uchain, chainx, chainy);
            } else if (control & C.BC_BALL) {
                if (C.u.bc_felt & C.BC_BALL) {
                    if (C.u.bc_order == BCPOS_DIFFER) { /* ball by itself */
                        C.levl[C.uball.ox][C.uball.oy].glyph = C.u.bglyph;
                    } else if (C.u.bc_order == BCPOS_BALL) {
                        if (C.u.bc_felt & C.BC_CHAIN) { /* know chain is there */
                            C.map_object(C.uchain, 0);
                        } else {
                            C.levl[C.uball.ox][C.uball.oy].glyph = C.u.bglyph;
                        }
                    }
                    C.u.bc_felt &= ~C.BC_BALL; /* no longer feel the ball */
                }

                /* Pick up glyph at new position. */
                C.u.bglyph = (ballx != chainx || bally != chainy)
                               ? C.levl[ballx][bally].glyph
                               : C.u.cglyph;

                C.movobj(C.uball, ballx, bally);
            } else if (control & C.BC_CHAIN) {
                if (C.u.bc_felt & C.BC_CHAIN) {
                    if (C.u.bc_order == BCPOS_DIFFER) {
                        C.levl[C.uchain.ox][C.uchain.oy].glyph = C.u.cglyph;
                    } else if (C.u.bc_order == BCPOS_CHAIN) {
                        if (C.u.bc_felt & C.BC_BALL) {
                            C.map_object(C.uball, 0);
                        } else {
                            C.levl[C.uchain.ox][C.uchain.oy].glyph = C.u.cglyph;
                        }
                    }
                    C.u.bc_felt &= ~C.BC_CHAIN;
                }
                /* Pick up glyph at new position. */
                C.u.cglyph = (ballx != chainx || bally != chainy)
                               ? C.levl[chainx][chainy].glyph
                               : C.u.bglyph;

                C.movobj(C.uchain, chainx, chainy);
            }

            C.u.bc_order = bc_order(); /* reset the order */
        }

    } else {
        /*
         *  The hero is not blind.  To make this work correctly, we need to
         *  pick up the ball and chain before the hero moves, then put them
         *  in their new positions after the hero moves.
         */
        if (before) {
            if (!control) {
                /*
                 * Neither ball nor chain is moving, so remember which was
                 * on top until !before.  Use the variable u.bc_order
                 * since it is only valid when blind.
                 */
                C.u.bc_order = bc_order();
            }

            C.remove_object(C.uchain);
            C.maybe_unhide_at(C.uchain.ox, C.uchain.oy);
            C.newsym(C.uchain.ox, C.uchain.oy);
            if (!C.carried(C.uball)) {
                C.remove_object(C.uball);
                C.maybe_unhide_at(C.uball.ox, C.uball.oy);
                C.newsym(C.uball.ox, C.uball.oy);
            }
        } else {
            let on_floor = !C.carried(C.uball);

            if ((control & C.BC_CHAIN)
                || (!control && C.u.bc_order == BCPOS_CHAIN)) {
                /* If the chain moved or nothing moved & chain on top. */
                if (on_floor)
                    C.place_object(C.uball, ballx, bally);
                C.place_object(C.uchain, chainx, chainy); /* chain on top */
            } else {
                C.place_object(C.uchain, chainx, chainy);
                if (on_floor)
                    C.place_object(C.uball, ballx, bally);
                /* ball on top */
            }
            C.newsym(chainx, chainy);
            if (on_floor)
                C.newsym(ballx, bally);
        }
    }
}

/* return TRUE if the caller needs to place the ball and chain down again */
export function drag_ball(x, y, bc_control, ballx, bally, chainx, chainy, cause_delay, allow_drag)
{
    x = C.coordxy(x);
    y = C.coordxy(y);
    allow_drag = C.boolean(allow_drag);
    let t = 0;
    let already_in_rock;

    /*
     * Should not be called while swallowed.  Should be called before
     * movement, because we might want to move the ball or chain to the
     * hero's old position.
     *
     * It is called if we are moving.  It is also called if we are
     * teleporting *if* the ball doesn't move and we thus must drag the
     * chain.  It is not called for ordinary teleportation.
     *
     * 'allow_drag' is only used in the ugly special case where teleporting
     * must drag the chain, while an identical-looking movement must drag
     * both the ball and chain.
     */

    ballx.value = C.uball.ox;
    bally.value = C.uball.oy;
    chainx.value = C.uchain.ox;
    chainy.value = C.uchain.oy;
    bc_control.value = 0;
    cause_delay.value = 0;

    if (C.dist2(x, y, C.uchain.ox, C.uchain.oy) <= 2) { /* nothing moved */
        move_bc(1, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
        return 1;
    }

    /* only need to move the chain? */
    drag: if (C.carried(C.uball) || C.distmin(x, y, C.uball.ox, C.uball.oy) <= 2) {
        let oldchainx = C.uchain.ox, oldchainy = C.uchain.oy;

        bc_control.value = C.BC_CHAIN;
        move_bc(1, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
        if (C.carried(C.uball)) {
            /* move chain only if necessary */
            if (C.distmin(x, y, C.uchain.ox, C.uchain.oy) > 1) {
                chainx.value = C.u.ux;
                chainy.value = C.u.uy;
            }
            return 1;
        }

/* #define CHAIN_IN_MIDDLE(chx, chy) \
    (distmin(x, y, chx, chy) <= 1 \
     && distmin(chx, chy, uball->ox, uball->oy) <= 1) */
/* #define IS_CHAIN_ROCK(x, y)      \
    (IS_OBSTRUCTED(levl[x][y].typ)     \
     || (IS_DOOR(levl[x][y].typ) \
         && (levl[x][y].doormask & (D_CLOSED | D_LOCKED)))) */
    /*
     * Don't ever move the chain into solid rock.  If we have to, then
     * instead undo the move_bc() and jump to the drag ball code.  Note
     * that this also means the "cannot carry and drag" message will not
     * appear, since unless we moved at least two squares there is no
     * possibility of the chain position being in solid rock.
     */
/* #define SKIP_TO_DRAG \
    do {                                                           \
        *chainx = oldchainx;                                       \
        *chainy = oldchainy;                                       \
        move_bc(0, *bc_control, *ballx, *bally, *chainx, *chainy); \
        goto drag;                                                 \
    } while (0) */

        if ((C.IS_OBSTRUCTED(C.levl[C.u.ux][C.u.uy].typ)
            || (C.IS_DOOR(C.levl[C.u.ux][C.u.uy].typ)
            && (C.levl[C.u.ux][C.u.uy].doormask & (C.D_CLOSED | C.D_LOCKED))))
            || (C.IS_OBSTRUCTED(C.levl[chainx.value][chainy.value].typ)
            || (C.IS_DOOR(C.levl[chainx.value][chainy.value].typ)
            && (C.levl[chainx.value][chainy.value].doormask & (C.D_CLOSED | C.D_LOCKED))))
            || (C.IS_OBSTRUCTED(C.levl[C.uball.ox][C.uball.oy].typ)
                || (C.IS_DOOR(C.levl[C.uball.ox][C.uball.oy].typ)
                && (C.levl[C.uball.ox][C.uball.oy].doormask & (C.D_CLOSED | C.D_LOCKED)))))
            already_in_rock = 1;
        else
            already_in_rock = 0;

        switch (C.dist2(x, y, C.uball.ox, C.uball.oy)) {
        /* two spaces diagonal from ball, move chain in-between */
        case 8:
            chainx.value = Math.trunc((C.uball.ox + x) / 2);
            chainy.value = Math.trunc((C.uball.oy + y) / 2);
            if ((C.IS_OBSTRUCTED(C.levl[chainx.value][chainy.value].typ)
                || (C.IS_DOOR(C.levl[chainx.value][chainy.value].typ)
                && (C.levl[chainx.value][chainy.value].doormask & (C.D_CLOSED | C.D_LOCKED))))
                && !already_in_rock)
                {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
            break;

        /* player is distance 2/1 from ball; move chain to one of the
         * two spaces between
         *   @
         *   __
         *    0
         */
        case 5: {
            let tempx, tempy, tempx2, tempy2;

            /* find position closest to current position of chain;
               no effect if current position is already OK */
            if (C.abs(x - C.uball.ox) == 1) {
                tempx = x;
                tempx2 = C.uball.ox;
                tempy = tempy2 = Math.trunc((C.uball.oy + y) / 2);
            } else {
                tempx = tempx2 = Math.trunc((C.uball.ox + x) / 2);
                tempy = y;
                tempy2 = C.uball.oy;
            }
            if ((C.IS_OBSTRUCTED(C.levl[tempx][tempy].typ)
                || (C.IS_DOOR(C.levl[tempx][tempy].typ)
                && (C.levl[tempx][tempy].doormask & (C.D_CLOSED | C.D_LOCKED))))
                && !(C.IS_OBSTRUCTED(C.levl[tempx2][tempy2].typ)
                || (C.IS_DOOR(C.levl[tempx2][tempy2].typ)
                && (C.levl[tempx2][tempy2].doormask & (C.D_CLOSED | C.D_LOCKED))))
                && !already_in_rock) {
                if (allow_drag) {
                    /* Avoid pathological case *if* not teleporting:
                     *   0                          0_
                     *   _X  move northeast  ----->  X@
                     *    @
                     */
                    if (C.dist2(C.u.ux, C.u.uy, C.uball.ox, C.uball.oy) == 5
                        && C.dist2(x, y, tempx, tempy) == 1)
                        {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
                    /* Avoid pathological case *if* not teleporting:
                     *    0                          0
                     *   _X  move east       ----->  X_
                     *    @                           @
                     */
                    if (C.dist2(C.u.ux, C.u.uy, C.uball.ox, C.uball.oy) == 4
                        && C.dist2(x, y, tempx, tempy) == 2)
                        {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
                }
                chainx.value = tempx2;
                chainy.value = tempy2;
            } else if (!(C.IS_OBSTRUCTED(C.levl[tempx][tempy].typ)
                || (C.IS_DOOR(C.levl[tempx][tempy].typ)
                && (C.levl[tempx][tempy].doormask & (C.D_CLOSED | C.D_LOCKED))))
                       && (C.IS_OBSTRUCTED(C.levl[tempx2][tempy2].typ)
                           || (C.IS_DOOR(C.levl[tempx2][tempy2].typ)
                           && (C.levl[tempx2][tempy2].doormask & (C.D_CLOSED | C.D_LOCKED))))
                           && !already_in_rock) {
                if (allow_drag) {
                    if (C.dist2(C.u.ux, C.u.uy, C.uball.ox, C.uball.oy) == 5
                        && C.dist2(x, y, tempx2, tempy2) == 1)
                        {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
                    if (C.dist2(C.u.ux, C.u.uy, C.uball.ox, C.uball.oy) == 4
                        && C.dist2(x, y, tempx2, tempy2) == 2)
                        {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
                }
                chainx.value = tempx;
                chainy.value = tempy;
            } else if ((C.IS_OBSTRUCTED(C.levl[tempx][tempy].typ)
                || (C.IS_DOOR(C.levl[tempx][tempy].typ)
                && (C.levl[tempx][tempy].doormask & (C.D_CLOSED | C.D_LOCKED))))
                       && (C.IS_OBSTRUCTED(C.levl[tempx2][tempy2].typ)
                           || (C.IS_DOOR(C.levl[tempx2][tempy2].typ)
                           && (C.levl[tempx2][tempy2].doormask & (C.D_CLOSED | C.D_LOCKED))))
                           && !already_in_rock) {
                {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
            } else if (C.dist2(tempx, tempy, C.uchain.ox, C.uchain.oy)
                           < C.dist2(tempx2, tempy2, C.uchain.ox, C.uchain.oy)
                       || ((C.dist2(tempx, tempy, C.uchain.ox, C.uchain.oy)
                            == C.dist2(tempx2, tempy2, C.uchain.ox, C.uchain.oy))
                           && C.rn2(2, 706, 'drag_ball'))) {
                chainx.value = tempx;
                chainy.value = tempy;
            } else {
                chainx.value = tempx2;
                chainy.value = tempy2;
            }
            break;
        }

        /* ball is two spaces horizontal or vertical from player; move*/
        /* chain in-between *unless* current chain position is OK */
        case 4:
            if ((C.distmin(x, y, C.uchain.ox, C.uchain.oy) <= 1 && C.distmin(C.uchain.ox, C.uchain.oy, C.uball.ox, C.uball.oy) <= 1))
                break;
            chainx.value = Math.trunc((x + C.uball.ox) / 2);
            chainy.value = Math.trunc((y + C.uball.oy) / 2);
            if ((C.IS_OBSTRUCTED(C.levl[chainx.value][chainy.value].typ)
                || (C.IS_DOOR(C.levl[chainx.value][chainy.value].typ)
                && (C.levl[chainx.value][chainy.value].doormask & (C.D_CLOSED | C.D_LOCKED))))
                && !already_in_rock)
                {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
            break;

        /* ball is one space diagonal from player.  Check for the
         * following special case:
         *   @
         *    _    moving southwest becomes  @_
         *   0                                0
         * (This will also catch teleporting that happens to resemble
         * this case, but oh well.)  Otherwise fall through.
         */
        case 2:
            if (C.dist2(x, y, C.uball.ox, C.uball.oy) == 2
                && C.dist2(x, y, C.uchain.ox, C.uchain.oy) == 4) {
                if (C.uchain.oy == y)
                    chainx.value = C.uball.ox;
                else
                    chainy.value = C.uball.oy;
                if ((C.IS_OBSTRUCTED(C.levl[chainx.value][chainy.value].typ)
                    || (C.IS_DOOR(C.levl[chainx.value][chainy.value].typ)
                    && (C.levl[chainx.value][chainy.value].doormask & (C.D_CLOSED | C.D_LOCKED))))
                    && !already_in_rock)
                    {
                    chainx.value = oldchainx;
                    chainy.value = oldchainy;
                    move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
                    break drag;
                }
                break;
            }
            /* FALLTHROUGH; */
        /* FALLTHRU */
        case 1:
        case 0:
            /* do nothing if possible */
            if ((C.distmin(x, y, C.uchain.ox, C.uchain.oy) <= 1 && C.distmin(C.uchain.ox, C.uchain.oy, C.uball.ox, C.uball.oy) <= 1))
                break;
            /* otherwise try to drag chain to player's old position */
            if ((C.distmin(x, y, C.u.ux, C.u.uy) <= 1 && C.distmin(C.u.ux, C.u.uy, C.uball.ox, C.uball.oy) <= 1)) {
                chainx.value = C.u.ux;
                chainy.value = C.u.uy;
                break;
            }
            /* otherwise use player's new position (they must have
               teleported, for this to happen) */
            chainx.value = x;
            chainy.value = y;
            break;

        default:
            C.impossible("bad chain movement");
            break;
        }
// #undef SKIP_TO_DRAG
// #undef CHAIN_IN_MIDDLE
        return 1;
    }

    if (C.near_capacity() > C.SLT_ENCUMBER && C.dist2(x, y, C.u.ux, C.u.uy) <= 2) {
        C.You("cannot %sdrag the heavy iron ball.",
            C.gi.invent ? "carry all that and also " : "");
        C.nomul(0);
        return 0;
    }

    if ((C.is_pool(C.uchain.ox, C.uchain.oy)
         /* water not mere continuation of previous water */
         && (C.levl[C.uchain.ox][C.uchain.oy].typ == C.POOL
             || !C.is_pool(C.uball.ox, C.uball.oy)
             || C.levl[C.uball.ox][C.uball.oy].typ == C.POOL))
        || ((t = C.t_at(C.uchain.ox, C.uchain.oy))
            && (C.is_pit(t.ttyp) || C.is_hole(t.ttyp)))) {
        if (C.Levitation) {
            C.You_feel("a tug from the iron ball.");
            if (t)
                t.tseen = 1;
        } else {
            let victim;

            C.You("are jerked back by the iron ball!");
            if ((victim = C.m_at(C.uchain.ox, C.uchain.oy)) != 0) {
                let tmp;
                let dieroll = C.rnd(20, 800, 'drag_ball');

                tmp = -2 + C.Luck + C.find_mac(victim);
                tmp += C.omon_adj(victim, C.uball, 1);

                if (tmp >= dieroll)
                    C.hmon(victim, C.uball, C.HMON_DRAGGED, dieroll);
                else
                    C.miss(C.xname(C.uball), victim);

            } /* now check again in case mon died */
            if (!C.m_at(C.uchain.ox, C.uchain.oy)
                && C.in_out_region(C.uchain.ox, C.uchain.oy)) {
                C.u.ux = C.uchain.ox;
                C.u.uy = C.uchain.oy;
                C.newsym(C.u.ux0, C.u.uy0);
            }
            C.nomul(0);

            bc_control.value = C.BC_BALL;
            move_bc(1, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
            ballx.value = C.uchain.ox;
            bally.value = C.uchain.oy;
            move_bc(0, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
            C.spoteffects(1);
            return 0;
        }
    }

    bc_control.value = C.BC_BALL | C.BC_CHAIN;

    move_bc(1, bc_control.value, ballx.value, bally.value, chainx.value, chainy.value);
    if (C.dist2(x, y, C.u.ux, C.u.uy) > 2) {
        /* Awful case: we're still in range of the ball, so we thought we
         * could only move the chain, but it turned out that the target
         * square for the chain was rock, so we had to drag it instead.
         * But we can't drag it either, because we teleported and are more
         * than one square from our old position.  Revert to the teleport
         * behavior.
         */
        ballx.value = chainx.value = x;
        bally.value = chainy.value = y;
    } else {
        let newchainx = C.u.ux, newchainy = C.u.uy;

        /*
         * Generally, chain moves to hero's previous location and ball
         * moves to chain's previous location, except that we try to
         * keep the chain directly between the hero and the ball.  But,
         * take the simple approach if the hero's previous location or
         * the potential between location is inaccessible.
         */
        if (C.dist2(x, y, C.uchain.ox, C.uchain.oy) == 4
            && !(C.IS_OBSTRUCTED(C.levl[newchainx][newchainy].typ)
                || (C.IS_DOOR(C.levl[newchainx][newchainy].typ)
                && (C.levl[newchainx][newchainy].doormask & (C.D_CLOSED | C.D_LOCKED))))) {
            newchainx = Math.trunc((x + C.uchain.ox) / 2);
            newchainy = Math.trunc((y + C.uchain.oy) / 2);
            if ((C.IS_OBSTRUCTED(C.levl[newchainx][newchainy].typ)
                || (C.IS_DOOR(C.levl[newchainx][newchainy].typ)
                && (C.levl[newchainx][newchainy].doormask & (C.D_CLOSED | C.D_LOCKED))))) {
                /* don't let chain move to inaccessible location */
                newchainx = C.u.ux;
                newchainy = C.u.uy;
            }
        }

        ballx.value = C.uchain.ox;
        bally.value = C.uchain.oy;
        chainx.value = newchainx;
        chainy.value = newchainy;
    }
// #undef IS_CHAIN_ROCK
    cause_delay.value = 1;
    return 1;
}

/*
 *  drop_ball()
 *
 *  The punished hero drops or throws her iron ball.  If the hero is
 *  blind, we must reset the order and glyph.  Check for side effects.
 *  This routine expects the ball to be already placed.
 *
 *  Should not be called while swallowed.
 */
export function drop_ball(x, y)
{
    x = C.coordxy(x);
    y = C.coordxy(y);
    if (C.Blind) {
        /* get the order */
        C.u.bc_order = bc_order();
        /* pick up glyph */
        C.u.bglyph = (C.u.bc_order) ? C.u.cglyph : C.levl[x][y].glyph;
    }

    if (x != C.u.ux || y != C.u.uy) {
        const pullmsg = "The ball pulls you out of the ";
        let t;
        let side;

        if (C.u.utrap
            && C.u.utraptype != C.TT_INFLOOR && C.u.utraptype != C.TT_BURIEDBALL) {
            switch (C.u.utraptype) {
            case C.TT_PIT:
                C.pline("%s%s!", pullmsg, "pit");
                break;
            case C.TT_WEB:
                C.pline("%s%s!", pullmsg, "web");
                /* Soundeffect(se_destroy_web, 30); -- inactive configured macro */
                C.pline_The("web is destroyed!");
                C.deltrap(C.t_at(C.u.ux, C.u.uy));
                break;
            case C.TT_LAVA:
                C.pline("%s%s!", pullmsg, C.hliquid("lava"));
                break;
            case C.TT_BEARTRAP:
                side = C.rn2(3, 912, 'drop_ball') ? C.LEFT_SIDE : C.RIGHT_SIDE;
                C.pline("%s%s!", pullmsg, "bear trap");
                C.set_wounded_legs(side, C.rn1(1000, 500, 914, 'drop_ball'));
                if (!C.u.usteed) {
                    C.Your("%s %s is severely damaged.",
                         (side == C.LEFT_SIDE) ? "left" : "right",
                         C.body_part(C.LEG));
                    C.losehp((C.Half_physical_damage ? Math.trunc(C.int((2) + 1) / 2) : (2)),
                           "leg damage from being pulled out of a bear trap",
                           C.KILLED_BY);
                }
                break;
            }
            C.reset_utrap(1);
            C.fill_pit(C.u.ux, C.u.uy);
        }

        C.u.ux0 = C.u.ux;
        C.u.uy0 = C.u.uy;
        if (!C.Levitation && !C.MON_AT(x, y) && !C.u.utrap
            && (C.is_pool(x, y)
                || ((t = C.t_at(x, y))
                    && (C.is_pit(t.ttyp)
                        || C.is_hole(t.ttyp))))
            && C.in_out_region(x, y)) {
            C.u.ux = x;
            C.u.uy = y;
        } else if (C.in_out_region(x - C.u.dx, y - C.u.dy)) {
            C.u.ux = x - C.u.dx;
            C.u.uy = y - C.u.dy;
        }
        C.gv.vision_full_recalc = 1; /* hero has moved, recalc vision later */

        if (C.Blind) {
            /* drop glyph under the chain */
            if (C.u.bc_felt & C.BC_CHAIN)
                C.levl[C.uchain.ox][C.uchain.oy].glyph = C.u.cglyph;
            C.u.bc_felt = 0; /* feel nothing */
            /* pick up new glyph */
            C.u.cglyph = (C.u.bc_order) ? C.u.bglyph : C.levl[C.u.ux][C.u.uy].glyph;
        }
        C.movobj(C.uchain, C.u.ux, C.u.uy); /* has a newsym */
        if (C.Blind) {
            C.u.bc_order = bc_order();
        }
        C.newsym(C.u.ux0, C.u.uy0); /* clean up old position */
        if (C.u.ux0 != C.u.ux || C.u.uy0 != C.u.uy) {
            C.spoteffects(1);
        }
    }
}

/* ball&chain cause hero to randomly lose stuff from inventory */
export function litter()
{
    let otmp, nextobj = 0;
    let capacity = C.weight_cap();

    for (otmp = C.gi.invent; otmp; otmp = nextobj) {
        nextobj = otmp.nobj;
        if (!C.samePtr(otmp, C.uball) && C.rnd(capacity, 972, 'litter') <= C.int(otmp.owt)) {
            if (C.canletgo(otmp, "")) {
                C.You("drop %s and %s %s down the stairs with you.",
                    C.yname(otmp), (otmp.quan == 1n) ? "it" : "they",
                    C.otense(otmp, "fall"));
                C.setnotworn(otmp);
                C.freeinv(otmp);
                C.hitfloor(otmp, 0);
            }
        }
    }
}

export function drag_down()
{
    let forward;
    let dragchance = 3;

    /*
     *  Assume that the ball falls forward if:
     *
     *  a) the character is wielding it, or
     *  b) the character has both hands available to hold it (i.e. is
     *     not wielding any weapon), or
     *  c) (perhaps) it falls forward out of his non-weapon hand
     */
    forward = C.carried(C.uball) && (C.samePtr(C.uwep, C.uball) || !C.uwep || !C.rn2(3, 999, 'drag_down'));

    if (C.carried(C.uball) && !C.welded(C.uball))
        C.You("lose your grip on the iron ball.");

    C.cls();  /* previous level is still displayed although you
               went down the stairs. Avoids bug C343-20 */

    if (forward) {
        if (C.rn2(6, 1008, 'drag_down')) {
            C.pline_The("iron ball drags you downstairs!");
            C.losehp((C.Half_physical_damage ? Math.trunc(C.int((C.rnd(6, 1010, 'drag_down')) + 1) / 2) : (C.rnd(6, 1010, 'drag_down'))),
                   "dragged downstairs by an iron ball", C.NO_KILLER_PREFIX);
            litter();
        }
    } else {
        if (C.rn2(2, 1015, 'drag_down')) {
            /* Soundeffect(se_iron_ball_hits_you, 25); -- inactive configured macro */
            C.pline_The("iron ball smacks into you!");
            C.losehp((C.Half_physical_damage ? Math.trunc(C.int((C.rnd(20, 1018, 'drag_down')) + 1) / 2) : (C.rnd(20, 1018, 'drag_down'))), "iron ball collision",
                   C.KILLED_BY_AN);
            C.exercise(C.A_STR, 0);
            dragchance -= 2;
        }
        if (C.int(dragchance) >= C.rnd(6, 1023, 'drag_down')) {
            C.pline_The("iron ball drags you downstairs!");
            C.losehp((C.Half_physical_damage ? Math.trunc(C.int((C.rnd(3, 1025, 'drag_down')) + 1) / 2) : (C.rnd(3, 1025, 'drag_down'))),
                   "dragged downstairs by an iron ball", C.NO_KILLER_PREFIX);
            C.exercise(C.A_STR, 0);
            litter();
        }
    }
}

export function bc_sanity_check()
{
    let otyp, freeball, freechain;
    let onam;

    if (C.Punished && (!C.uball || !C.uchain)) {
        C.impossible("Punished without %s%s%s?",
                   !C.uball ? "iron ball" : "",
                   (!C.uball && !C.uchain) ? " and " : "",
                   !C.uchain ? "attached chain" : "");
    } else if (!C.Punished && (C.uball || C.uchain)) {
        C.impossible("Attached %s%s%s without being Punished?",
                   C.uchain ? "chain" : "",
                   (C.uchain && C.uball) ? " and " : "",
                   C.uball ? "iron ball" : "");
    }
    /* ball is free when swallowed, when changing levels or during air bubble
       management on Plane of Water (both of which start and end in between
       sanity checking cycles, so shouldn't be relevant), other times? */
    freechain = (!C.uchain || C.uchain.where == C.OBJ_FREE);
    freeball = (!C.uball || C.uball.where == C.OBJ_FREE
                /* lie to simplify the testing logic */
                || (freechain && C.uball.where == C.OBJ_INVENT));
    if (C.uball && (C.uball.otyp != C.HEAVY_IRON_BALL
                  || (C.uball.where != C.OBJ_FLOOR
                      && C.uball.where != C.OBJ_INVENT
                      && C.uball.where != C.OBJ_FREE)
                  || (freeball ^ freechain)
                  || (C.uball.owornmask & C.W_BALL) == 0n
                  || (C.uball.owornmask & ~(C.W_BALL | C.W_WEAPONS)) != 0n)) {
        otyp = C.uball.otyp;
        onam = C.safe_typename(otyp);
        C.impossible("uball: type %d (%s), where %d, wornmask=0x%08lx",
                   otyp, onam, C.uball.where, C.uball.owornmask);
    }
    /* similar check to ball except can't be in inventory */
    if (C.uchain && (C.uchain.otyp != C.IRON_CHAIN
                   || (C.uchain.where != C.OBJ_FLOOR
                       && C.uchain.where != C.OBJ_FREE)
                   || (freechain ^ freeball)
                   /* [could simplify this to owornmask != W_CHAIN] */
                   || (C.uchain.owornmask & C.W_CHAIN) == 0n
                   || (C.uchain.owornmask & ~C.W_CHAIN) != 0n)) {
        otyp = C.uchain.otyp;
        onam = C.safe_typename(otyp);
        C.impossible("uchain: type %d (%s), where %d, wornmask=0x%08lx",
                   otyp, onam, C.uchain.where, C.uchain.owornmask);
    }
    if (C.uball && C.uchain && !(freeball && freechain)) {
        let bx, by, cx, cy, bdx, bdy, cdx, cdy;

        /* non-free chain should be under or next to the hero;
           non-free ball should be on or next to the chain or else carried */
        cx = C.uchain.ox, cy = C.uchain.oy;
        cdx = cx - C.u.ux, cdy = cy - C.u.uy;
        cdx = C.abs(cdx), cdy = C.abs(cdy);
        if (C.uball.where == C.OBJ_INVENT) /* carried(uball) */
            bx = C.u.ux, by = C.u.uy; /* get_obj_location() */
        else
            bx = C.uball.ox, by = C.uball.oy;
        bdx = bx - cx, bdy = by - cy;
        bdx = C.abs(bdx), bdy = C.abs(bdy);
        if (cdx > 1 || cdy > 1 || bdx > 1 || bdy > 1)
            C.impossible(
                     "b&c distance: you@<%d,%d>, chain@<%d,%d>, ball@<%d,%d>",
                       C.u.ux, C.u.uy, cx, cy, bx, by);
    }
    /* [check bc_order too?] */
}

/*ball.c*/
