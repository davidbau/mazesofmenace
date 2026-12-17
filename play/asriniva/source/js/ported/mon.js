import {C} from '../c-runtime/context.js';
import { terrainAt, doorMaskAt } from './level-grid.js';

/* NetHack 5.0	mon.c	$NHDT-Date: 1770949988 2026/02/12 18:33:08 $  $NHDT-Branch: NetHack-3.7 $:$NHDT-Revision: 1.621 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) Derek S. Ray, 2015. */
/* NetHack may be freely redistributed.  See license for details. */

/* defined in shknam.c */

export function pet_sanity_check(mtmp, msgarg)
{
    if (C.has_edog(mtmp)) {
        let edog = C.EDOG(mtmp);

        if ((C.long(edog.droptime) > C.long(C.svm.moves)))
            C.impossible("insane pet #%u has droptime (%ld) in the future (%ld) (%s)",
                       mtmp.m_id, edog.droptime, C.svm.moves, msgarg);
        /* TODO: verify some of the other edog fields */
    }
}

export function sanity_check_single_mon(mtmp, chk_geno, msg)
{
    (chk_geno = C.char(C.boolean(chk_geno)));
    let mptr = mtmp.data;
    let mx = C.coordxy(mtmp.mx), my = C.coordxy(mtmp.my);

    if (((((!mptr
        || (C.rawPointer(mptr) < C.rawPointer(C.mons[C.LOW_PM]))) ? 1 : 0)
        || (C.rawPointer(mptr) > C.rawPointer(C.mons[C.HIGH_PM]))) ? 1 : 0)) {
        /* most sanity checks issue warnings if they detect a problem,
           but this would be too extreme to keep going */
        C.panic("illegal mon data %s; mnum=%d (%s)",
              C.fmt_ptr( mptr), mtmp.mnum, msg);
        /*NOTREACHED*/
    } else {
        let mndx = C.int(C.monsndx(mptr));

        if ((mtmp.mnum != mndx)) {
            C.impossible("monster mnum=%d, monsndx=%d (%s)",
                       mtmp.mnum, mndx, msg);
            (mtmp.mnum = C.coordxy(mndx));
        }
        /* check before DEADMONSTER() because dead monsters should still
           have sane mhpmax */
        if (/* Gremlins don't obey the (mhpmax >= m_lev) rule so disable
             * this check, at least for the time being.  We could skip it
             * when the cloned flag is set, but the original gremlin would
             * still be an issue.
            || mtmp->mhpmax < (int) mtmp->m_lev
             */
(((mtmp.mhpmax < 1) || (mtmp.mhp > mtmp.mhpmax)) ? 1 : 0))
            C.impossible("%s: level %d %s #%u [%s] has %d cur HP, %d max HP",
                       msg, C.int(mtmp.m_lev), mptr.pmnames[C.NEUTRAL],
                       mtmp.m_id, C.fmt_ptr( mtmp),
                       mtmp.mhp, mtmp.mhpmax);
        if (C.DEADMONSTER(mtmp)) {
            return;
        }
        if (((chk_geno && (C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)) != 0)) ? 1 : 0))
            C.impossible("genocided %s in play (%s)",
                       C.pmname(mptr, C.Mgender(mtmp)), msg);
        if (((mtmp.mtame && !mtmp.mpeaceful) ? 1 : 0))
            C.impossible("tame %s is not peaceful (%s)",
                       C.pmname(mptr, C.Mgender(mtmp)), msg);
    }
    if (((mtmp.isshk && !C.has_eshk(mtmp)) ? 1 : 0))
        C.impossible("shk without eshk (%s)", msg);
    if (((mtmp.ispriest && !C.has_epri(mtmp)) ? 1 : 0))
        C.impossible("priest without epri (%s)", msg);
    if (((mtmp.isgd && !C.has_egd(mtmp)) ? 1 : 0))
        C.impossible("guard without egd (%s)", msg);
    if (((mtmp.isminion && !C.has_emin(mtmp)) ? 1 : 0))
        C.impossible("minion without emin (%s)", msg);
    /* guardian angel on astral level is tame but has emin rather than edog */
    if (mtmp.mtame) {
        if (((!C.has_edog(mtmp) && !mtmp.isminion) ? 1 : 0))
            C.impossible("pet without edog (%s)", msg);
        else
            pet_sanity_check(mtmp, msg);
    }
    /* steed should be tame and saddled */
    if (C.samePtr(mtmp, C.u.usteed)) {
        let ns, nt = (!mtmp.mtame ? "not tame" : 0);

        (ns = (!C.m_carrying(mtmp, C.SADDLE) ? "no saddle" : (!C.which_armor(mtmp, C.W_SADDLE) ? "saddle not worn" : 0)));
        if (((ns || nt) ? 1 : 0))
            C.impossible("steed: %s%s%s (%s)",
                       (ns ? ns : ""), (((ns && nt) ? 1 : 0) ? ", " : ""), (nt ? nt : ""),
                       msg);
    }

    if (mtmp.mtrapped) {
        if (mtmp.wormno) {
            ; /* TODO: how to check worm in trap? */
        } else if (!C.t_at(mx, my))
            C.impossible("trapped without a trap (%s)", msg);
    }
    /* monst->mfrozen is difficult to deal with--it's used for paralysis,
       for temporary sleep, and for being busy (usually donning armor);
       code that sets mfrozen needs to also clear mcanmove, otherwise the
       helpless() test will be unreliable */
    if (((mtmp.mfrozen && mtmp.mcanmove) ? 1 : 0))
        C.impossible("frozen monster [%s%s] is able to move (%s)",
                   (mtmp.mtame ? "tame " : (mtmp.mpeaceful ? "peaceful " : "")),
                   C.pmname(mptr, C.Mgender(mtmp)), msg);

    /* monster is hiding? */
    if (mtmp.mundetected) {
        let t;

        if (!C.isok(mx, my)) /* caller will have checked this but not fixed it */
            (mx = C.coordxy((my = C.coordxy(0))));
        if (C.samePtr(mtmp, C.u.ustuck))
            C.impossible("hiding monster stuck to you (%s)", msg);
        if (((((C.samePtr(C.m_at(mx, my), mtmp) && C.hides_under(mptr)) ? 1 : 0) && !C.OBJ_AT(mx, my)) ? 1 : 0))
            C.impossible("mon hiding under nonexistent obj (%s)", msg);
        if ((((mptr.mlet == C.S_EEL) && !(((C.is_pool(mx, my) && !C.Is_waterlevel(C.u.uz)) ? 1 : 0))) ? 1 : 0))
            C.impossible("eel hiding %s (%s)",
                       (!C.Is_waterlevel(C.u.uz) ? "out of water" : "on Plane of Water"), msg);
        if (/* normally !accessible would be overridable with passes_walls,
               but not for hiding on the ceiling */
((C.ceiling_hider(mptr)
    && ((!C.has_ceiling(C.u.uz)
    || !((((((((((((terrainAt(C, mx, my) == C.POOL)
    || (terrainAt(C, mx, my) == C.MOAT)) ? 1 : 0)
    || (terrainAt(C, mx, my) == C.WATER)) ? 1 : 0)
    || (terrainAt(C, mx, my) == C.LAVAPOOL)) ? 1 : 0)
    || (terrainAt(C, mx, my) == C.LAVAWALL)) ? 1 : 0)
    || C.accessible(mx, my)) ? 1 : 0))) ? 1 : 0)) ? 1 : 0))
            C.impossible("ceiling hider hiding %s (%s)",
                       (!C.has_ceiling(C.u.uz) ? "without ceiling" : "in solid stone"),
                       msg);
        if (((((mtmp.mtrapped && !C.samePtr((t = C.t_at(mx, my)), 0)) ? 1 : 0) && !C.is_pit(t.ttyp)) ? 1 : 0))
            C.impossible("hiding while trapped in a non-pit (%s)", msg);
    } else if ((C.M_AP_TYPE(mtmp) != C.M_AP_NOTHING)) {
        let is_mimic = (C.char((mptr.mlet == C.S_MIMIC)));
        let what = ((C.M_AP_TYPE(mtmp) == C.M_AP_FURNITURE) ? "furniture" : ((C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER) ? "a monster" : ((C.M_AP_TYPE(mtmp) == C.M_AP_OBJECT) ? "an object" : "something strange")));

        if (!C.strcmp(msg, "migr")) {
            if ((C.M_AP_TYPE(mtmp) != C.M_AP_MONSTER))
                C.impossible("migrating %s mimicking %s %s",
                           (is_mimic ? "mimic" : "monster"), what, msg);
        } else if (C.Protection_from_shape_changers) {
            C.impossible(
                "mimic%s concealed as %s despite Prot-from-shape-changers %s",
                       (is_mimic ? "" : "ker"), what, msg);
        }
        /* the Wizard's clone after "double trouble" starts out mimicking
           some other monster; pet's quickmimic effect can temporarily take
           on furniture, object, or monster shape, but only until the pet
           finishes eating a mimic corpse */
        if (!(((((is_mimic || mtmp.meating) ? 1 : 0) || ((mtmp.iswiz && (C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)) ? 1 : 0)) ? 1 : 0)))
            C.impossible("non-mimic (%s) posing as %s (%s)",
                       mptr.pmnames[C.NEUTRAL], what, msg);
    }
    if (mtmp.mleashed) {
        if (!C.get_mleash(mtmp))
            C.impossible("monst %u: leashed but no leash for %s",
                       mtmp.m_id, C.mon_pmname(mtmp));
        else if (!mtmp.mtame)
            C.impossible("monst %u: leashed but not tame %s",
                       mtmp.m_id, C.mon_pmname(mtmp));
    }
}

export function mon_sanity_check()
{
    let x, y;
    let mtmp, m;

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon)) {
        /* dead monsters should still have sane data */
        sanity_check_single_mon(mtmp, 1, "fmon");
        if (((C.DEADMONSTER(mtmp) && !mtmp.isgd) ? 1 : 0))
            continue;

        (x = C.coordxy(mtmp.mx)), (y = C.coordxy(mtmp.my));
        if (((!C.isok(x, y) && !(((((mtmp.isgd && (x == 0)) ? 1 : 0) && (y == 0)) ? 1 : 0))) ? 1 : 0)) {
            C.impossible("mon (%s) claims to be at <%d,%d>?",
                       C.fmt_ptr( mtmp), x, y);
        } else if (C.samePtr(mtmp, C.u.usteed)) {
            /* steed is in fmon list but not on the map; its
               <mx,my> coordinates should match hero's location */
            if ((((x != C.u.ux) || (y != C.u.uy)) ? 1 : 0))
                C.impossible("steed (%s) claims to be at <%d,%d>?",
                           C.fmt_ptr( mtmp), x, y);
        } else if (!C.samePtr(C.svl.level.monsters[x][y], mtmp)) {
            C.impossible("mon (%s) at <%d,%d> is not there!",
                       C.fmt_ptr( mtmp), x, y);
        } else if (mtmp.wormno) {
            C.sanity_check_worm(mtmp);

        /* some temp mstate bits can be expected for a mon on fmon, as part of
           removing it, but DEADMONSTER check above should skip those. */
        } else if (C.mon_offmap(mtmp)) {
            C.impossible("floor mon (%s) with mstate set to 0x%08lx",
                       C.fmt_ptr( mtmp), mtmp.mstate);
        }
    }

    for ((x = C.coordxy(1)); (x < C.COLNO); x++)
        for ((y = C.coordxy(0)); (y < C.ROWNO); y++)
            if (!C.samePtr((mtmp = C.svl.level.monsters[x][y]), 0)) {
                for ((m = C.fmon); m; (m = m.nmon))
                    if (C.samePtr(m, mtmp))
                        break;
                if (!m)
                    C.impossible("map mon (%s) at <%d,%d> not in fmon list!",
                               C.fmt_ptr( mtmp), x, y);
                else if (C.samePtr(mtmp, C.u.usteed))
                    C.impossible("steed (%s) is on the map at <%d,%d>!",
                               C.fmt_ptr( mtmp), x, y);
                else if ((((((mtmp.mx != x) || (mtmp.my != y)) ? 1 : 0) && !C.samePtr(mtmp.data, C.mons[C.PM_LONG_WORM])) ? 1 : 0))
                    C.impossible("map mon (%s) at <%d,%d> is found at <%d,%d>?",
                               C.fmt_ptr( mtmp),
                               mtmp.mx, mtmp.my, x, y);
            }

    for ((mtmp = C.gm.migrating_mons); mtmp; (mtmp = mtmp.nmon)) {
        sanity_check_single_mon(mtmp, 0, "migr");

        if ((((C.long(C.long((C.long(mtmp.mstate) & C.long(~(C.int((C.int((C.int((C.MON_MIGRATING) | (C.MON_LIMBO))) | (C.MON_ENDGAME_MIGR))) | (C.MON_OFFMAP))))))) != C.long(0n))
            || !(C.long((C.long(mtmp.mstate) & C.long(C.MON_MIGRATING))))) ? 1 : 0))
            C.impossible("migrating mon (%s) with mstate set to 0x%08lx",
                       C.fmt_ptr( mtmp), mtmp.mstate);
    }

    C.wormno_sanity_check(); /* test for bogus worm tail */
}

/* Would monster be OK with poison gas? */
/* Does not check for actual poison gas at the location. */
/* Returns one of M_POISONGAS_foo */
export function m_poisongas_ok(mtmp)
{
    let px, py;
    let is_you = (C.char(C.samePtr(mtmp, C.gy.youmonst)));

    /* Non living, non breathing, immune monsters are not concerned */
    if (((((((C.nonliving(mtmp.data)
        || C.is_vampshifter(mtmp)) ? 1 : 0)
        || C.breathless(mtmp.data)) ? 1 : 0)
        || C.immune_poisongas(mtmp.data)) ? 1 : 0))
        return C.int(C.M_POISONGAS_OK);
    /* not is_swimmer(); assume that non-fish are swimming on
       the surface and breathing the air above it periodically
       unless located at water spot on plane of water */
    (px = C.int((is_you ? C.u.ux : mtmp.mx)));
    (py = C.int((is_you ? C.u.uy : mtmp.my)));
    if ((((((mtmp.data.mlet == C.S_EEL) || C.Is_waterlevel(C.u.uz)) ? 1 : 0) && C.is_pool(px, py)) ? 1 : 0))
        return C.int(C.M_POISONGAS_OK);
    /* exclude monsters with poison gas breath attack:
       adult green dragon and Chromatic Dragon (and iron golem,
       but nonliving() and breathless() tests also catch that) */
    if (((C.attacktype_fordmg(mtmp.data, C.AT_BREA, C.AD_DRST) || C.attacktype_fordmg(mtmp.data, C.AT_BREA, C.AD_RBRE)) ? 1 : 0))
        return C.int(C.M_POISONGAS_OK);
    if (((is_you && ((((C.u.uinvulnerable || C.Breathless) ? 1 : 0) || C.Underwater) ? 1 : 0)) ? 1 : 0))
        return C.int(C.M_POISONGAS_OK);
    if ((is_you ? C.Poison_resistance : C.resists_poison(mtmp)))
        return C.int(C.M_POISONGAS_MINOR);
    return C.int(C.M_POISONGAS_BAD);
}

/* return True if mon is capable of converting other monsters into zombies */
export function zombie_maker(mon)
{
    let pm = mon.data;

    if (mon.mcan)
        return C.char(0);

    switch (pm.mlet) {
    case C.S_ZOMBIE:
        /* Z-class monsters that aren't actually zombies go here */
        if (((C.samePtr(pm, C.mons[C.PM_GHOUL]) || C.samePtr(pm, C.mons[C.PM_SKELETON])) ? 1 : 0))
            return C.char(0);
        return C.char(1);
    case C.S_LICH:
        /* all liches will create zombies as well */
        return C.char(1);
    }
    return C.char(0);
}

/* Return monster index of zombie monster which this monster could
   be turned into, or NON_PM if it doesn't have a direct counterpart.
   Sort of the zombie-specific inverse of undead_to_corpse. */
export function zombie_form(pm)
{
    switch (pm.mlet) {
    case C.S_ZOMBIE: /* when already a zombie/ghoul/skeleton, will stay as is */
        return C.int(C.NON_PM);
    case C.S_KOBOLD:
        return C.int(C.PM_KOBOLD_ZOMBIE);
    case C.S_ORC:
        return C.int(C.PM_ORC_ZOMBIE);
    case C.S_GIANT:
        if (C.samePtr(pm, C.mons[C.PM_ETTIN]))
            return C.int(C.PM_ETTIN_ZOMBIE);
        return C.int(C.PM_GIANT_ZOMBIE);
    case C.S_HUMAN:
    case C.S_KOP:
        if (C.is_elf(pm))
            return C.int(C.PM_ELF_ZOMBIE);
        return C.int(C.PM_HUMAN_ZOMBIE);
    case C.S_HUMANOID:
        if (C.is_dwarf(pm))
            return C.int(C.PM_DWARF_ZOMBIE);
        else
            break;
    case C.S_GNOME:
        return C.int(C.PM_GNOME_ZOMBIE);
    }
    return C.int(C.NON_PM);
}

/* convert the monster index of an undead to its living counterpart */
export function undead_to_corpse(mndx)
{
    (mndx = C.int(C.int(mndx)));
    switch (mndx) {
    case C.PM_KOBOLD_ZOMBIE:
    case C.PM_KOBOLD_MUMMY:
        (mndx = C.int(C.PM_KOBOLD));
        break;
    case C.PM_DWARF_ZOMBIE:
    case C.PM_DWARF_MUMMY:
        (mndx = C.int(C.PM_DWARF));
        break;
    case C.PM_GNOME_ZOMBIE:
    case C.PM_GNOME_MUMMY:
        (mndx = C.int(C.PM_GNOME));
        break;
    case C.PM_ORC_ZOMBIE:
    case C.PM_ORC_MUMMY:
        (mndx = C.int(C.PM_ORC));
        break;
    case C.PM_ELF_ZOMBIE:
    case C.PM_ELF_MUMMY:
        (mndx = C.int(C.PM_ELF));
        break;
    case C.PM_VAMPIRE:
    case C.PM_VAMPIRE_LEADER:
/* DEFERRED */

    case C.PM_HUMAN_ZOMBIE:
    case C.PM_HUMAN_MUMMY:
        (mndx = C.int(C.PM_HUMAN));
        break;
    case C.PM_GIANT_ZOMBIE:
    case C.PM_GIANT_MUMMY:
        (mndx = C.int(C.PM_GIANT));
        break;
    case C.PM_ETTIN_ZOMBIE:
    case C.PM_ETTIN_MUMMY:
        (mndx = C.int(C.PM_ETTIN));
        break;
    default:
        break;
    }
    return C.int(mndx);
}

/* Convert the monster index of some monsters (such as quest guardians)
 * to their generic species type.
 *
 * Return associated character class monster, rather than species
 * if mode is 1.
 */
export function genus(mndx, mode)
{
    (mndx = C.int(C.int(mndx)));
    (mode = C.int(C.int(mode)));
    switch (mndx) {
    /* Quest guardians */
    case C.PM_STUDENT:
        (mndx = C.int((mode ? C.PM_ARCHEOLOGIST : C.PM_HUMAN)));
        break;
    case C.PM_CHIEFTAIN:
        (mndx = C.int((mode ? C.PM_BARBARIAN : C.PM_HUMAN)));
        break;
    case C.PM_NEANDERTHAL:
        (mndx = C.int((mode ? C.PM_CAVE_DWELLER : C.PM_HUMAN)));
        break;
    case C.PM_ATTENDANT:
        (mndx = C.int((mode ? C.PM_HEALER : C.PM_HUMAN)));
        break;
    case C.PM_PAGE:
        (mndx = C.int((mode ? C.PM_KNIGHT : C.PM_HUMAN)));
        break;
    case C.PM_ABBOT:
        (mndx = C.int((mode ? C.PM_MONK : C.PM_HUMAN)));
        break;
    case C.PM_ACOLYTE:
        (mndx = C.int((mode ? C.PM_CLERIC : C.PM_HUMAN)));
        break;
    case C.PM_HUNTER:
        (mndx = C.int((mode ? C.PM_RANGER : C.PM_HUMAN)));
        break;
    case C.PM_THUG:
        (mndx = C.int((mode ? C.PM_ROGUE : C.PM_HUMAN)));
        break;
    case C.PM_ROSHI:
        (mndx = C.int((mode ? C.PM_SAMURAI : C.PM_HUMAN)));
        break;
    case C.PM_GUIDE:
        (mndx = C.int((mode ? C.PM_TOURIST : C.PM_HUMAN)));
        break;
    case C.PM_APPRENTICE:
        (mndx = C.int((mode ? C.PM_WIZARD : C.PM_HUMAN)));
        break;
    case C.PM_WARRIOR:
        (mndx = C.int((mode ? C.PM_VALKYRIE : C.PM_HUMAN)));
        break;
    default:
        if (C.ismnum(mndx)) {
            let ptr = C.mons[mndx];

            if (C.is_human(ptr))
                (mndx = C.int(C.PM_HUMAN));
            else if (C.is_elf(ptr))
                (mndx = C.int(C.PM_ELF));
            else if (C.is_dwarf(ptr))
                (mndx = C.int(C.PM_DWARF));
            else if (C.is_gnome(ptr))
                (mndx = C.int(C.PM_GNOME));
            else if (C.is_orc(ptr))
                (mndx = C.int(C.PM_ORC));
        }
        break;
    }
    return C.int(mndx);
}

/* return monster index if chameleon, or NON_PM if not */
export function pm_to_cham(mndx)
{
    (mndx = C.int(C.int(mndx)));
    let mcham = C.int(C.NON_PM);

    /*
     * As of 3.6.0 we just check M2_SHAPESHIFTER instead of having a
     * big switch statement with hardcoded shapeshifter types here.
     */
    if (((C.ismnum(mndx) && C.is_shapeshifter(C.mons[mndx])) ? 1 : 0))
        (mcham = C.int(mndx));
    return C.int(mcham);
}

/* for deciding whether corpse will carry along full monster data */

/* Creates a monster corpse, a "special" corpse, or nothing if it doesn't
 * leave corpses.  Monsters which leave "special" corpses should have
 * G_NOCORPSE set in order to prevent wishing for one, finding tins of one,
 * etc....
 */
export function make_corpse(mtmp, corpseflags)
{
    (corpseflags = C.uint(C.uint(corpseflags)));
    let mdat = mtmp.data;
    let num;
    const obj = C.objectPointerLocal(0);
    const otmp = C.objectPointerLocal(0);
    let x = C.coordxy(mtmp.mx), y = C.coordxy(mtmp.my);
/*    int mndx = monsndx(mdat); */
    let mndx = C.int(C.monsndx(mdat));
    let corpstatflags = C.uint(corpseflags);
    let burythem = (C.char((C.uint((corpstatflags) & (C.CORPSTAT_BURIED)) != 0)));

    if (mtmp.female)
        (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_FEMALE)));
    else if (!C.is_neuter(mtmp.data))
        (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_MALE)));

    default_done: {
    default_1: {
    switch (mndx) {
    case C.PM_GRAY_DRAGON:
    case C.PM_GOLD_DRAGON:
    case C.PM_SILVER_DRAGON:
/* DEFERRED */

    case C.PM_RED_DRAGON:
    case C.PM_ORANGE_DRAGON:
    case C.PM_WHITE_DRAGON:
    case C.PM_BLACK_DRAGON:
    case C.PM_BLUE_DRAGON:
    case C.PM_GREEN_DRAGON:
    case C.PM_YELLOW_DRAGON:
        /* Make dragon scales.  This assumes that the order of the
           dragons is the same as the order of the scales. */
        if (!C.rn2((mtmp.mrevived ? 20 : 3), 597, "make_corpse")) {
            (num = C.int(C.int(((C.GRAY_DRAGON_SCALES + C.monsndx(mdat))) - (C.PM_GRAY_DRAGON))));
            (obj.value = C.mksobj_at(num, x, y, 0, 0));
            (obj.value.spe = C.char(0));
            (obj.value.cursed = (obj.value.blessed = 0));
        }
        break default_1;
    case C.PM_WHITE_UNICORN:
    case C.PM_GRAY_UNICORN:
    case C.PM_BLACK_UNICORN:
        if (((mtmp.mrevived && C.rn2(2, 607, "make_corpse")) ? 1 : 0)) {
            if (C.canseemon(mtmp))
                C.pline_mon(mtmp,
                      "%s recently regrown horn crumbles to dust.",
                      C.s_suffix(C.Monnam(mtmp)));
        } else {
            (obj.value = C.mksobj_at(C.UNICORN_HORN, x, y, 1, 0));
            if (((obj.value && mtmp.mrevived) ? 1 : 0))
                (obj.value.degraded_horn = 1);
        }
        break default_1;
    case C.PM_LONG_WORM:
        C.mksobj_at(C.WORM_TOOTH, x, y, 1, 0);
        break default_1;
    case C.PM_VAMPIRE:
    case C.PM_VAMPIRE_LEADER:
        /* include mtmp in the mkcorpstat() call */
        (num = C.int(undead_to_corpse(mndx)));
        (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_INIT)));
        (obj.value = C.mkcorpstat(C.CORPSE, mtmp, C.mons[num], x, y, corpstatflags));
        (obj.value.age = C.long(C.long(C.long(obj.value.age) - C.long(C.long((C.long(C.TAINT_AGE) + C.long(1))))))); /* this is an *OLD* corpse */
        break;
    case C.PM_KOBOLD_MUMMY:
    case C.PM_DWARF_MUMMY:
    case C.PM_GNOME_MUMMY:
    case C.PM_ORC_MUMMY:
    case C.PM_ELF_MUMMY:
    case C.PM_HUMAN_MUMMY:
    case C.PM_GIANT_MUMMY:
    case C.PM_ETTIN_MUMMY:
    case C.PM_KOBOLD_ZOMBIE:
    case C.PM_DWARF_ZOMBIE:
    case C.PM_GNOME_ZOMBIE:
    case C.PM_ORC_ZOMBIE:
    case C.PM_ELF_ZOMBIE:
    case C.PM_HUMAN_ZOMBIE:
    case C.PM_GIANT_ZOMBIE:
    case C.PM_ETTIN_ZOMBIE:
        (num = C.int(undead_to_corpse(mndx)));
        (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_INIT)));
        (obj.value = C.mkcorpstat(C.CORPSE, mtmp, C.mons[num], x, y, corpstatflags));
        (obj.value.age = C.long(C.long(C.long(obj.value.age) - C.long(C.long((C.long(C.TAINT_AGE) + C.long(1))))))); /* this is an *OLD* corpse */
        break;
    case C.PM_IRON_GOLEM:
        (num = C.int(C.d(2, 6, 651, "make_corpse")));
        while (num--)
            (obj.value = C.mksobj_at(C.IRON_CHAIN, x, y, 1, 0));
        C.free_mgivenname(mtmp); /* don't christen obj */
        break;
    case C.PM_GLASS_GOLEM:
        (num = C.int(C.d(2, 4, 657, "make_corpse"))); /* very low chance of creating all glass gems */
        while (num--)
            (obj.value = C.mksobj_at(C.int((C.FIRST_GLASS_GEM) + (C.rn2(C.NUM_GLASS_GEMS, 659, "make_corpse"))),
                            x, y, 1, 0));
        C.free_mgivenname(mtmp);
        break;
    case C.PM_CLAY_GOLEM:
        (obj.value = C.mksobj_at(C.ROCK, x, y, 0, 0));
        (obj.value.quan = C.long(C.long((C.int((C.rn2(20, 665, "make_corpse")) + (50))))));
        (obj.value.owt = C.uint(C.weight(obj.value)));
        C.free_mgivenname(mtmp);
        break;
    case C.PM_STONE_GOLEM:
        (corpstatflags = C.uint((corpstatflags) & (~C.CORPSTAT_INIT)));
        (obj.value = C.mkcorpstat(C.STATUE, 0, mdat, x, y,
                         corpstatflags));
        break;
    case C.PM_WOOD_GOLEM:
        (num = C.int(C.d(2, 4, 675, "make_corpse")));
        while (num--) {
            (obj.value = C.mksobj_at(
                            (C.rn2(2, 678, "make_corpse") ? C.QUARTERSTAFF : (C.rn2(3, 679, "make_corpse") ? C.SMALL_SHIELD : (C.rn2(3, 680, "make_corpse") ? C.CLUB : (C.rn2(3, 681, "make_corpse") ? C.ELVEN_SPEAR : C.BOOMERANG)))),
                            x, y, 1, 0));
        }
        C.free_mgivenname(mtmp);
        break;
    case C.PM_ROPE_GOLEM:
        (num = C.int(C.rn2(3, 687, "make_corpse")));
        while ((num-- > 0)) {
            (obj.value = C.mksobj_at((C.rn2(2, 689, "make_corpse") ? C.LEASH : (C.rn2(3, 690, "make_corpse") ? C.BULLWHIP : C.GRAPPLING_HOOK)),
                            x, y, 1, 0));
        }
        C.free_mgivenname(mtmp);
        break;
    case C.PM_LEATHER_GOLEM:
        (num = C.int(C.d(2, 4, 696, "make_corpse")));
        while (num--)
            (obj.value = C.mksobj_at((C.rn2(4, 698, "make_corpse") ? C.LEATHER_ARMOR : (C.rn2(3, 699, "make_corpse") ? C.LEATHER_CLOAK : C.SADDLE)),
                            x, y, 1, 0));
        C.free_mgivenname(mtmp);
        break;
    case C.PM_GOLD_GOLEM:
        /* Good luck gives more coins */
        (obj.value = C.mkgold(C.long((C.int((200) - (C.rnl(101, 705, "make_corpse"))))), x, y));
        C.free_mgivenname(mtmp);
        break;
    case C.PM_PAPER_GOLEM:
        (num = C.int(C.rnd(4, 709, "make_corpse")));
        while (num--)
            (obj.value = C.mksobj_at(C.SCR_BLANK_PAPER, x, y, 1, 0));
        C.free_mgivenname(mtmp);
        break;
    /* expired puddings will congeal into a large blob;
       like dragons, relies on the order remaining consistent */
    case C.PM_GRAY_OOZE:
    case C.PM_BROWN_PUDDING:
    case C.PM_GREEN_SLIME:
    case C.PM_BLACK_PUDDING:
        /* we have to do this here because most other places
           expect there to be an object coming back; not this one */
        (obj.value = C.mksobj_at(C.int((C.GLOB_OF_BLACK_PUDDING) - (C.int((C.PM_BLACK_PUDDING) - (mndx)))),
                        x, y, 1, 0));

        while (((obj.value && !C.samePtr((otmp.value = C.obj_nexto(obj.value)), 0)) ? 1 : 0)) {
            C.pudding_merge_message(obj.value, otmp.value);
            (obj.value = C.obj_meld(obj, otmp));
        }
        C.free_mgivenname(mtmp);
        C.newsym(x, y);
        return obj.value;
    case C.NUMMONS:
        if (mndx <= C.HIGH_PM) break default_1; /* first registered module species */
        break;
    case C.NON_PM: case C.LEAVESTATUE: /* never use as index */
        break;

    default:

        break default_1;
    }
    break default_done;
    }

        if (C.int((C.svm.mvitals[mndx].mvflags) & (C.G_NOCORPSE))) {
            return 0;
        } else {
            (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_INIT)));
            /* preserve the unique traits of some creatures */
            (obj.value = C.mkcorpstat(C.CORPSE, (/* special cancellation handling for these */
((/* normally quest leader will be unique, */
/* but he or she might have been polymorphed  */
((((((((((mtmp)).isshk
    || ((mtmp)).mtame) ? 1 : 0)
    || C.unique_corpstat(((mtmp)).data)) ? 1 : 0)
    || C.is_reviver(((mtmp)).data)) ? 1 : 0)
    || (((mtmp)).m_id == C.svq.quest_status.leader_m_id)) ? 1 : 0)
    || ((C.dmgtype(((mtmp)).data, C.AD_SEDU)
    || C.dmgtype(((mtmp)).data, C.AD_SSEX)) ? 1 : 0)) ? 1 : 0) ? mtmp : 0),
                             mdat, x, y, corpstatflags));
            if (burythem) {
                const dealloc = C.booleanLocal();

                C.bury_an_obj(obj.value, dealloc);
                C.newsym(x, y);
                return (dealloc.value ? 0 : obj.value);
            }
        }
    }
    /* All special cases should precede the G_NOCORPSE check */

    if (!obj.value)
        return 0;

    /* if polymorph or undead turning has killed this monster,
       prevent the same attack beam from hitting its corpse */
    if (C.svc.context.bypasses)
        C.bypass_obj(obj.value);

    if (C.has_mgivenname(mtmp))
        (obj.value = C.oname(obj.value, C.MGIVENNAME(mtmp), C.ONAME_NO_FLAGS));

    /*  Avoid "It was hidden under a green mold corpse!"
     *  during Blind combat. An unseen monster referred to as "it"
     *  could be killed and leave a corpse.  If a hider then hid
     *  underneath it, you could be told the corpse type of a
     *  monster that you never knew was there without this.
     *  The code in hitmu() substitutes the word "something"
     *  if the corpse's obj->dknown is 0.
     */
    if (((C.Blind && !C.sensemon(mtmp)) ? 1 : 0))
        C.clear_dknown(obj.value); /* obj->dknown = 0; */

    C.stackobj(obj.value); /* 'obj' remains valid if stacking happens */
    C.newsym(x, y);
    /* in case the corpse was placed at a different spot from where
       the monster was (not expected to happen) */
    if ((((obj.value.ox != x) || (obj.value.oy != y)) ? 1 : 0))
        C.newsym(obj.value.ox, obj.value.oy);
    return obj.value;
}

/* check mtmp and water/lava for compatibility, 0 (survived), 1 (died) */
export function minliquid(mtmp)
{
    let res;

    /* set up flag for mondead() and xkilled() */
    (C.iflags.sad_feeling = C.char(((mtmp.mtame && !C.canseemon(mtmp)) ? 1 : 0)));
    (res = C.int(minliquid_core(mtmp)));
    /* always clear the flag */
    (C.iflags.sad_feeling = C.char(0));
    return C.int(res);
}

/* guts of minliquid() */
export function minliquid_core(mtmp)
{
    let inpool, inlava, infountain;
    let waterwall = C.char(C.is_waterwall(mtmp.mx, mtmp.my));

    /* [ceiling clingers are handled below] */
    (inpool = C.char(((C.is_pool(mtmp.mx, mtmp.my) && /* there's no "above the surface" on the plane of water */
((!(((C.is_flyer(mtmp.data) || C.is_floater(mtmp.data)) ? 1 : 0)) || C.Is_waterlevel(C.u.uz)) ? 1 : 0)) ? 1 : 0)));
    (inlava = C.char(((C.is_lava(mtmp.mx, mtmp.my) && !(((C.is_flyer(mtmp.data) || C.is_floater(mtmp.data)) ? 1 : 0))) ? 1 : 0)));
    (infountain = C.char(C.IS_FOUNTAIN(terrainAt(C, mtmp.mx, mtmp.my))));

    /* Flying and levitation keeps our steed out of the liquid
       (but not water-walking or swimming; note: if hero is in a
       water location on the Plane of Water, flight and levitating
       are blocked so this (Flying || Levitation) test fails there
       and steed will be subject to water effects, as intended) */
    if (((((C.samePtr(mtmp, C.u.usteed) && ((C.Flying || C.Levitation) ? 1 : 0)) ? 1 : 0) && !waterwall) ? 1 : 0))
        return C.int(0);

    /* Gremlin multiplying won't go on forever since the hit points
     * keep going down, and when it gets to 1 hit point the clone
     * function will fail.
     */
    if (((((C.samePtr(mtmp.data, C.mons[C.PM_GREMLIN]) && ((inpool || infountain) ? 1 : 0)) ? 1 : 0) && C.rn2(3, 987, "minliquid_core")) ? 1 : 0)) {
        if (C.split_mon(mtmp, 0))
            C.dryup(mtmp.mx, mtmp.my, 0);
        if (inpool)
            C.water_damage_chain(mtmp.minvent, 0);
        return C.int(0);
    } else if (((((C.samePtr(mtmp.data, C.mons[C.PM_IRON_GOLEM]) && inpool) ? 1 : 0) && !C.rn2(5, 993, "minliquid_core")) ? 1 : 0)) {
        let dam = C.int(C.d(2, 6, 994, "minliquid_core"));

        if (C.cansee(mtmp.mx, mtmp.my))
            C.pline_mon(mtmp, "%s rusts.", C.Monnam(mtmp));
        (mtmp.mhp = C.int((mtmp.mhp) - (dam)));
        if ((mtmp.mhpmax > dam))
            (mtmp.mhpmax = C.int((mtmp.mhpmax) - (dam)));
        if (C.DEADMONSTER(mtmp)) {
            mondied(mtmp);
            if (C.DEADMONSTER(mtmp))
                return C.int(1);
        }
        C.water_damage_chain(mtmp.minvent, 0);
        return C.int(0);
    }

    if (inlava) {
        /*
         * Lava effects much as water effects. Lava likers are able to
         * protect their stuff. Fire resistant monsters can only protect
         * themselves  --ALI
         */
        if (((!C.is_clinger(mtmp.data) && !C.likes_lava(mtmp.data)) ? 1 : 0)) {
            /* not fair...?  hero doesn't automatically teleport away
               from lava, just from water */
            if (((C.can_teleport(mtmp.data) && !C.tele_restrict(mtmp)) ? 1 : 0)) {
                if (C.rloc(mtmp, C.RLOC_MSG))
                    return C.int(0);
            }
            if (!C.resists_fire(mtmp)) {
                if (C.cansee(mtmp.mx, mtmp.my)) {
                    let dummy = mtmp.data.mattk[0];
                    let how = C.on_fire(mtmp.data, dummy);

                    C.pline_mon(mtmp, "%s %s.", C.Monnam(mtmp),
                          (!C.strcmp(how, "boiling") ? "boils away" : (!C.strcmp(how, "melting") ? "melts away" : "burns to a crisp")));
                }
                /* unlike fire -> melt ice -> pool, there's no way for the
                   hero to create lava beneath a monster, so the !mon_moving
                   case is not expected to happen (and we haven't made a
                   player-against-monster variation of the message above) */
                if (C.svc.context.mon_moving)
                    mondead(mtmp); /* no corpse */
                else
                    C.callLocal(xkilled, mtmp, C.XKILL_NOMSG);
            } else {
                (mtmp.mhp = C.int((mtmp.mhp) - (1)));
                if (C.DEADMONSTER(mtmp)) {
                    if (C.cansee(mtmp.mx, mtmp.my))
                        C.pline_mon(mtmp, "%s surrenders to the fire.",
                                  C.Monnam(mtmp));
                    mondead(mtmp); /* no corpse */
                } else if (C.cansee(mtmp.mx, mtmp.my)) {
                    C.pline_mon(mtmp, "%s burns slightly.", C.Monnam(mtmp));
                }
            }
            if (!C.DEADMONSTER(mtmp)) {
                if (m_in_air(mtmp)) {
                    ; /* vampshifter in wolf form can revert to vampire lord
                       * and become a flyer so not need to teleport */
                } else if (C.likes_lava(mtmp.data)) {
                    ; /* likes_lava case is hypothetical */
                } else {
                    C.fire_damage_chain(mtmp.minvent, 0, 0,
                                             mtmp.mx, mtmp.my);
                    if (!C.rloc(mtmp, C.RLOC_MSG))
                        deal_with_overcrowding(mtmp);
                }
                return C.int(0);
            }
            return C.int(1);
        }
    } else if (((inpool || waterwall) ? 1 : 0)) {
        /* Most monsters drown in pools.  flooreffects() will take care of
         * water damage to dead monsters' inventory, but survivors need to
         * be handled here.  Swimmers are able to protect their stuff...
         */
        if (((((waterwall || !C.is_clinger(mtmp.data)) ? 1 : 0) && !C.cant_drown(mtmp.data)) ? 1 : 0)) {
            /* like hero with teleport intrinsic or spell, teleport away
               if possible */
            if (((C.can_teleport(mtmp.data) && !C.tele_restrict(mtmp)) ? 1 : 0)) {
                if (C.rloc(mtmp, C.RLOC_MSG))
                    return C.int(0);
            }
            if (C.cansee(mtmp.mx, mtmp.my)) {
                if (C.svc.context.mon_moving)
                    C.pline_mon(mtmp, "%s drowns.", C.Monnam(mtmp));
                else
                    /* hero used fire to melt ice that monster was on */
                    C.You("drown %s.", C.mon_nam(mtmp));
            }
            if (C.engulfing_u(mtmp)) {
                /* This can happen after a purple worm plucks you off a
                   flying steed while you are over water. */
                C.pline("%s sinks as %s rushes in and flushes you out.",
                      C.Monnam(mtmp), C.hliquid("water"));
            }
            if (C.svc.context.mon_moving)
                mondied(mtmp); /* ok to leave corpse despite water */
            else
                C.callLocal(xkilled, mtmp, C.XKILL_NOMSG);
            if (!C.DEADMONSTER(mtmp)) {
                if (m_in_air(mtmp)) {
                    ; /* vampshifter in wolf form can revert to vampire lord
                       * and become a flyer so not need to teleport */
                } else {
                    C.water_damage_chain(mtmp.minvent, 0);
                    if (!C.rloc(mtmp, C.RLOC_NOMSG))
                        deal_with_overcrowding(mtmp);
                }
                return C.int(0);
            }
            return C.int(1);
        }
    } else {
        /* but eels have a difficult time outside */
        if ((((((mtmp.data.mlet == C.S_EEL) && !C.Is_waterlevel(C.u.uz)) ? 1 : 0) && !C.breathless(mtmp.data)) ? 1 : 0)) {
            /* as mhp gets lower, the rate of further loss slows down */
            if ((((mtmp.mhp > 1) && (C.rn2(mtmp.mhp, 1116, "minliquid_core") > C.rn2(8, 1116, "minliquid_core"))) ? 1 : 0))
                mtmp.mhp--;
            C.monflee(mtmp, 2, 0, 0);
        }
    }
    return C.int(0);
}

/* calculate 'mon's movement for current turn; called from moveloop() */
export function mcalcmove(mon, m_moving)
 /* True: adjust for moving;
                       * False: just adjust for speed */
{
    (m_moving = C.char(C.boolean(m_moving)));
    let mmove = C.int(mon.data.mmove);
    let mmove_adj;

    /* Note: MSLOW's `+ 1' prevents slowed speed 1 getting reduced to 0;
     *       MFAST's `+ 2' prevents hasted speed 1 from becoming a no-op;
     *       both adjustments have negligible effect on higher speeds.
     */
    if ((mon.mspeed == C.MSLOW)) {
        /* slow-monster effects work better against faster monsters: they
           lose 1/3 of their speed below 12 but 2/3 of their speed above */
        if ((mmove < C.NORMAL_SPEED))
            (mmove = C.int(C.int((C.int((Math.imul(2, mmove)) + (1))) / (3))));
        else
            (mmove = C.int(C.int((4) + (C.int((mmove) / (3))))));
    } else if ((mon.mspeed == C.MFAST))
        (mmove = C.int(C.int((C.int((Math.imul(4, mmove)) + (2))) / (3))));

    if (((((C.samePtr(mon, C.u.usteed) && C.u.ugallop) ? 1 : 0) && C.svc.context.mv) ? 1 : 0)) {
        /* increase movement by a factor of 1.5; also increase variance of
           movement speed (if it's naturally 24, we don't want it to always
           become 36) */
        (mmove = C.int(C.int((Math.imul((C.rn2(2, 1152, "mcalcmove") ? 4 : 5), mmove)) / (3))));
    }

    if (m_moving) {
        /* Randomly round the monster's speed to a multiple of NORMAL_SPEED.
           This makes it impossible for the player to predict when they'll
           get a free turn (thus preventing exploits like "melee kiting"),
           while retaining guarantees about shopkeepers not being outsped
           by a normal-speed player, normal-speed players being unable
           to open up a gap when fleeing a normal-speed monster, etc. */
        (mmove_adj = C.int((mmove % C.NORMAL_SPEED)));
        (mmove = C.int((mmove) - (mmove_adj)));
        if ((C.rn2(C.NORMAL_SPEED, 1164, "mcalcmove") < mmove_adj))
            (mmove = C.int((mmove) + (C.NORMAL_SPEED)));
    }
    return C.int(mmove);
}

/* actions that happen once per ``turn'', regardless of each
   individual monster's metabolism; some of these might need to
   be reclassified to occur more in proportion with movement rate */
export function mcalcdistress()
{
    iter_mons(m_calcdistress);
}

export function m_calcdistress(mtmp)
{
    /* must check non-moving monsters once/turn in case they managed
       to end up in water or lava; note: when not in liquid they regen,
       shape-shift, timeout temporary maladies just like other monsters */
    if ((mtmp.data.mmove == 0)) {
        if (C.gv.vision_full_recalc)
            C.vision_recalc(0);
        if (minliquid(mtmp))
            return;
    }

    /* regenerate hit points */
    C.mon_regen(mtmp, 0);

    /* possibly polymorph shapechangers and lycanthropes */
    if (C.ismnum(mtmp.cham))
        C.callLocal(decide_to_shapeshift, mtmp);
    C.were_change(mtmp);

    /* gradually time out temporary problems */
    if (((mtmp.mblinded && !--mtmp.mblinded) ? 1 : 0))
        (mtmp.mcansee = 1);
    if (((mtmp.mfrozen && !--mtmp.mfrozen) ? 1 : 0))
        (mtmp.mcanmove = 1);
    if (((mtmp.mfleetim && !--mtmp.mfleetim) ? 1 : 0))
        (mtmp.mflee = 0);

    /* FIXME: mtmp->mlstmv ought to be updated here */
}

/* perform movement for a single monster.
   meant to be used with iter_mons_safe. */
export function movemon_singlemon(mtmp)
{
    /* end monster movement early if hero is flagged to leave the level */
    if (/* or if the program has lost contact with the user */
((C.u.utotype || C.program_state.done_hup) ? 1 : 0)

        ) {
        (C.gs.somebody_can_move = C.char(0));
        return C.char(1);
    }

    /* one dead monster needs to perform a move after death: vault
       guard whose temporary corridor is still on the map; live
       guards who have led the hero back to civilization get moved
       off the map too; gd_move() decides whether the temporary
       corridor can be removed and guard discarded (via clearing
       mon->isgd flag so that dmonsfree() will get rid of mon) */
    if (((((mtmp.isgd && !mtmp.mx) ? 1 : 0) && !(C.long((C.long(mtmp.mstate) & C.long(C.MON_MIGRATING))))) ? 1 : 0)) {
        /* parked at <0,0>; eventually isgd should get set to false */
        if ((C.long(C.svm.moves) > C.long(mtmp.mlstmv))) {
            C.gd_move(mtmp);
            (mtmp.mlstmv = C.long(C.svm.moves));
        }
        mtmp.movement = 0;
        return C.char(0);
    }
    if (C.DEADMONSTER(mtmp)) {
        mtmp.movement = 0;
        return C.char(0);
    }

    /* monster isn't on this map anymore */
    if (C.mon_offmap(mtmp)) {
        mtmp.movement = 0;
        return C.char(0);
    }

    C.m_everyturn_effect(mtmp);

    /* Find a monster that we have not treated yet. */
    if ((mtmp.movement < C.NORMAL_SPEED))
        return C.char(0);

    (mtmp.movement = C.coordxy((mtmp.movement) - (C.NORMAL_SPEED)));
    if ((mtmp.movement >= C.NORMAL_SPEED))
        (C.gs.somebody_can_move = C.char(1));

    if (C.gv.vision_full_recalc)
        C.vision_recalc(0); /* vision! */

    /* reset obj bypasses before next monster moves */
    if (C.svc.context.bypasses)
        C.clear_bypasses();
    C.clear_splitobjs();
    if (minliquid(mtmp))
        return C.char(0);

    /* after losing equipment, try to put on replacement */
    if (C.long((C.long(mtmp.misc_worn_check) & C.long(C.I_SPECIAL)))) {
        let oldworn;

        /* hostiles only try to equip things if they think hero isn't
         * nearby; if they think hero is nearby, leave the flag intact so
         * that it can be checked again on subsequent moves until the hero
         * is perceived to be farther away. */
        if (((((mtmp.mpeaceful || mtmp.mtame) ? 1 : 0) || (C.dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy) > Math.imul(3, 3))) ? 1 : 0)) {
            (mtmp.misc_worn_check = C.long(C.long(C.long(mtmp.misc_worn_check) & C.long(~C.I_SPECIAL))));
            (oldworn = C.long(mtmp.misc_worn_check));
            C.m_dowear(mtmp, 0);
            if ((((C.long(mtmp.misc_worn_check) != C.long(oldworn)) || !mtmp.mcanmove) ? 1 : 0))
                return C.char(0); /* is spending this turn equipping */
        }
    }

    if (C.is_hider(mtmp.data)) {
        /* unwatched mimics and piercers may hide again  [MRS] */
        if (restrap(mtmp))
            return C.char(0);
        if ((((C.M_AP_TYPE(mtmp) == C.M_AP_FURNITURE) || (C.M_AP_TYPE(mtmp) == C.M_AP_OBJECT)) ? 1 : 0))
            return C.char(0);
        if (mtmp.mundetected)
            return C.char(0);
    } else if ((((((((((mtmp.data.mlet == C.S_EEL)
        && !mtmp.mundetected) ? 1 : 0)
        && ((mtmp.mflee
        || !C.m_next2u(mtmp)) ? 1 : 0)) ? 1 : 0)
        && !C.canseemon(mtmp)) ? 1 : 0)
        && !C.rn2(4, 1297, "movemon_singlemon")) ? 1 : 0)) {
        /* some eels end up stuck in isolated pools, where they
           can't--or at least won't--move, so they never reach
           their post-move chance to re-hide */
        if (hideunder(mtmp))
            return C.char(0);
    }

    /* continue if the monster died fighting */
    if (((((C.Conflict && !mtmp.iswiz) ? 1 : 0) && C.m_canseeu(mtmp)) ? 1 : 0)) {
        /* Note:
         *  Conflict does not take effect in the first round.
         *  Therefore, A monster when stepping into the area will
         *  get to swing at you.
         *
         *  The call to fightm() must be _last_.  The monster might
         *  have died if it returns 1.
         */
        if (((((C.cansee(mtmp.mx, mtmp.my) && (C.mdistu(mtmp) <= Math.imul(C.BOLT_LIM, C.BOLT_LIM))) ? 1 : 0) && C.fightm(mtmp)) ? 1 : 0))
            return C.char(0); /* mon might have died */
    }
    C.dochugw(mtmp, 1); /* otherwise just move the monster */
    return C.char(0);
}

/* perform movement for all monsters */
export function movemon()
{
    (C.gs.somebody_can_move = C.char(0));

    iter_mons_safe(movemon_singlemon);

    if (C.any_light_source())
        (C.gv.vision_full_recalc = C.char(1)); /* in case a mon moved w/ a light source */
    /* reset obj bypasses after last monster has moved */
    if (C.svc.context.bypasses)
        C.clear_bypasses();
    C.clear_splitobjs();
    /* remove dead monsters; dead vault guard will be left at <0,0>
       if temporary corridor out of vault hasn't been removed yet */
    C.callLocal(dmonsfree);

    /* a monster may have levteleported player -dlc */
    if (C.u.utotype) {
        C.deferred_goto();
        /* changed levels, so these monsters are dormant */
        (C.gs.somebody_can_move = C.char(0));
    }

    return C.int(C.gs.somebody_can_move);
}

/* dispose of contents of an eaten container; used for pets and other mons */
export function meatbox(mon, otmp)
{
    let engulf_contents = (C.char(C.samePtr(mon.data, C.mons[C.PM_GELATINOUS_CUBE])));
    let x = C.int(mon.mx), y = C.int(mon.my);
    let cobj;

    if (((!C.Has_contents(otmp) || !C.isok(x, y)) ? 1 : 0))
        return;

    /* contents of eaten containers become engulfed or dropped onto
      the floor; this is arbitrary, but otherwise g-cubes are too
      powerful */
    if (((!engulf_contents && C.cansee(x, y)) ? 1 : 0)) {
        C.pline("%s contents spill out onto the %s.",
              C.s_suffix(C.The(C.distant_name(otmp, C.xname))),
              C.surface(x, y));
    }
    while (!C.samePtr((cobj = otmp.cobj), 0)) {
        C.obj_extract_self(cobj);
        if ((otmp.otyp == C.ICE_BOX))
            C.removed_from_icebox(cobj);
        if (engulf_contents) {
            C.mpickobj(mon, cobj);
        } else {
            if (!C.flooreffects(cobj, x, y, ""))
                C.place_object(cobj, x, y);
        }
    }
}

/* Monster mtmp consumes an object.
   Monster may die, polymorph, grow up, heal, etc; meating is not changed.
   Object is extracted from any linked list and freed. */
export function m_consume_obj(mtmp, otmp)
{
    let ispet = C.char(mtmp.mtame);

    /* non-pet: Heal up to the object's weight in hp */
    if (((!ispet && (mtmp.mhp < mtmp.mhpmax)) ? 1 : 0)) {
        healmon(mtmp, C.objects[otmp.otyp].oc_weight, 0);
    }
    if (C.Has_contents(otmp))
        meatbox(mtmp, otmp);
    if (C.samePtr(otmp, C.uball)) {
        C.unpunish();
        C.delobj(otmp);
    } else if (C.samePtr(otmp, C.uchain)) {
        C.unpunish(); /* frees uchain */
    } else {
        const pyroEgg = otmp.otyp === C.EGG && otmp.corpsenm === C.PM_PYROLISK;
        let deadmimic, slimer;
        let poly, grow, heal, eyes, mstone, vis = C.int(C.canseemon(mtmp));
        let corpsenm = (C.int(((otmp.otyp == C.CORPSE) ? otmp.corpsenm : C.NON_PM)));

        (deadmimic = C.char((((otmp.otyp == C.CORPSE)
            && (((((corpsenm == C.PM_SMALL_MIMIC)
            || (corpsenm == C.PM_LARGE_MIMIC)) ? 1 : 0)
            || (corpsenm == C.PM_GIANT_MIMIC)) ? 1 : 0)) ? 1 : 0)));
        (slimer = C.char((otmp.otyp == C.GLOB_OF_GREEN_SLIME)));
        (poly = C.int(C.polyfood(otmp)));
        (grow = C.int(C.mlevelgain(otmp)));
        (heal = C.int(C.mhealup(otmp)));
        (eyes = C.int((otmp.otyp == C.CARROT)));
        (mstone = C.int(((((C.ofood((otmp)) && C.ismnum((otmp).corpsenm)) ? 1 : 0) && C.flesh_petrifies(C.mons[(otmp).corpsenm])) ? 1 : 0)));
        C.delobj(otmp); /* munch */
        if (((poly || slimer) ? 1 : 0)) {
            let ptr = (slimer ? C.mons[C.PM_GREEN_SLIME] : 0);

            C.callLocal(newcham, mtmp, ptr, (vis ? C.NC_SHOW_MSG : C.NO_NC_FLAGS));
        }
        if (grow) {
            if (((((ispet && (C.int(mtmp.m_lev) < C.int((C.int(mtmp.data.mlevel)) + (15)))) ? 1 : 0) || !ispet) ? 1 : 0))
                C.grow_up(mtmp, 0);
        }
        if (mstone) {
            if (C.poly_when_stoned(mtmp.data)) {
                mon_to_stone(mtmp);
            } else if (!C.resists_ston(mtmp)) {
                if (vis)
                    C.pline_mon(mtmp, "%s turns to stone!",
                              C.Monnam(mtmp));
                monstone(mtmp);
            }
        }
        if (heal)
            healmon(mtmp, mtmp.mhpmax, 0);
        if (((((eyes || heal) ? 1 : 0) && !mtmp.mcansee) ? 1 : 0))
            C.mcureblindness(mtmp, C.canseemon(mtmp));
        if (((ispet && deadmimic) ? 1 : 0))
            C.quickmimic(mtmp);
        if (pyroEgg)
            C.explode(mtmp.mx, mtmp.my, -11, C.d(3, 6, 1449, "m_consume_obj"), 0, C.EXPL_FIERY);
        if ((corpsenm != C.NON_PM))
            C.callLocal(mon_givit, mtmp, C.mons[corpsenm]);
    }
}

/*
 * Maybe eat a metallic object (not just gold).
 * Return value: 0 => nothing happened, 1 => monster ate something,
 * 2 => monster died (it must have grown into a genocided form, but
 * that can't happen at present because nothing which eats objects
 * has young and old forms).
 */
export function meatmetal(mtmp)
{
    let otmp;
    let otmpname;
    let vis = C.int(C.canseemon(mtmp));

    /* If a pet, eating is handled separately, in dog.c */
    if (mtmp.mtame)
        return C.int(0);

    /* Eats topmost metal object if it is there */
    for ((otmp = C.svl.level.objects[mtmp.mx][mtmp.my]); otmp;
         (otmp = otmp.nexthere)) {
        /* Don't eat indigestible/choking/inappropriate objects */
        if (((((((C.samePtr(mtmp.data, C.mons[C.PM_RUST_MONSTER])
            && !C.is_rustprone(otmp)) ? 1 : 0)
            || (((otmp.otyp == C.AMULET_OF_STRANGULATION)
            || (otmp.otyp == C.RIN_SLOW_DIGESTION)) ? 1 : 0)) ? 1 : 0)
            || ((otmp.opoisoned
            && !C.resists_poison(mtmp)) ? 1 : 0)) ? 1 : 0))
            continue;
        if (((((C.is_metallic(otmp) && !C.obj_resists(otmp, 5, 95)) ? 1 : 0) && C.touch_artifact(otmp, mtmp)) ? 1 : 0)) {
            if (((C.samePtr(mtmp.data, C.mons[C.PM_RUST_MONSTER]) && otmp.oerodeproof) ? 1 : 0)) {
                if (vis) {
                    /* call distant_name() for its side-effects even when
                       !verbose so won't be printed */
                    (otmpname = C.distant_name(otmp, C.doname));
                    if (C.flags.verbose)
                        C.pline_mon(mtmp, "%s eats %s!",
                                  C.Monnam(mtmp), otmpname);
                }
                /* The object's rustproofing is gone now */
                (otmp.oerodeproof = 0);
                (mtmp.mstun = 1);
                if (vis) {
                    /* (see above; format even if it won't be printed) */
                    (otmpname = C.distant_name(otmp, C.doname));
                    if (C.flags.verbose)
                        C.pline_mon(mtmp, "%s spits %s out in disgust!",
                              C.Monnam(mtmp), otmpname);
                }
            } else {
                if (C.cansee(mtmp.mx, mtmp.my)) {
                    /* (see above; format even if it won't be printed) */
                    (otmpname = C.distant_name(otmp, C.doname));
                    if (C.flags.verbose)
                        C.pline_mon(mtmp, "%s eats %s!",
                                  C.Monnam(mtmp), otmpname);
                } else {
                    if (C.flags.verbose) {
                        C.You_hear("a crunching sound.");
                    }
                }
                (mtmp.meating = C.int(C.uint((C.uint((otmp.owt) / (2))) + (1))));
                m_consume_obj(mtmp, otmp);
                if (C.DEADMONSTER(mtmp))
                    return C.int(2);
                /* Left behind a pile? */
                if ((C.rnd(25, 1521, "meatmetal") < 3))
                    C.mksobj_at(C.ROCK, mtmp.mx, mtmp.my, 1, 0);
                C.newsym(mtmp.mx, mtmp.my);
                return C.int(1);
            }
        }
    }
    return C.int(0);
}

/* monster eats a pile of objects */
export function meatobj(mtmp)
 /* for gelatinous cubes */
{
    let otmp, otmp2;
    let ptr, original_ptr = mtmp.data;
    let count = C.int(0), ecount = C.int(0);
    let buf = C.stackAlloc(C.BUFSZ), otmpname;

    C.storeChar(C.ptrOffset(buf, 0), 0);
    /* If a pet, eating is handled separately, in dog.c */
    if (mtmp.mtame)
        return C.int(0);

    /* eat organic objects, including cloth and wood, if present;
       engulf others, except huge rocks and metal attached to player
       [despite comment at top, doesn't assume that eater is a g-cube] */
    for ((otmp = C.svl.level.objects[mtmp.mx][mtmp.my]); otmp; (otmp = otmp2)) {
        (otmp2 = otmp.nexthere);

        /* avoid special items; once hero picks them up, they'll cease
           being special, becoming eligible for engulf and devore if
           dropped again */
        if (C.is_mines_prize(otmp) || C.is_soko_prize(otmp) || C.nativeState?.extensionObjectType?.(otmp.otyp)?.fixed)
            continue;

        /* touch sensitive items */
        if ((((otmp.otyp == C.CORPSE) && C.is_rider(C.mons[otmp.corpsenm])) ? 1 : 0)) {
            let ox = C.int(otmp.ox), oy = C.int(otmp.oy);
            let revived_it = C.char(C.revive_corpse(otmp));

            C.newsym(ox, oy);
            /* Rider corpse isn't just inedible; can't engulf it either */
            if (!revived_it)
                continue;
            /* [should check whether revival forced 'mtmp' off the level
               and return 3 in that situation (if possible...)] */
            break;

        /* untouchable (or inaccessible) items */
        } else if (/* normally mtmp won't have stepped onto scare monster
                      scroll, but if it does, don't eat or engulf that
                      (note: scrolls inside eaten containers will still
                      become engulfed) */
((((((/* don't engulf boulders and statues or ball&chain */
(((((((otmp.otyp == C.CORPSE)
    && C.touch_petrifies(C.mons[otmp.corpsenm])) ? 1 : 0)
    && !C.resists_ston(mtmp)) ? 1 : 0)
    || (otmp.oclass == C.ROCK_CLASS)) ? 1 : 0)
    || C.samePtr(otmp, C.uball)) ? 1 : 0)
    || C.samePtr(otmp, C.uchain)) ? 1 : 0)
    || (otmp.otyp == C.SCR_SCARE_MONSTER)) ? 1 : 0)) {
            /* do nothing--neither eaten nor engulfed */
            continue;

        /* inedible items -- engulf these */
        } else if (((/* cockatrice corpses handled above; this
                      touch_petrifies() check catches eggs */
((((/* redundant due to non-organic composition but
                      included for emphasis */
((((((!C.is_organic(otmp)
    || C.obj_resists(otmp, 5, 95)) ? 1 : 0)
    || !C.touch_artifact(otmp, mtmp)) ? 1 : 0)
    || (((otmp.otyp == C.AMULET_OF_STRANGULATION)
    || (otmp.otyp == C.RIN_SLOW_DIGESTION)) ? 1 : 0)) ? 1 : 0)
    || ((otmp.opoisoned
    && !C.resists_poison(mtmp)) ? 1 : 0)) ? 1 : 0)
    || ((((((C.ofood((otmp))
    && C.ismnum((otmp).corpsenm)) ? 1 : 0)
    && C.flesh_petrifies(C.mons[(otmp).corpsenm])) ? 1 : 0)
    && !C.resists_ston(mtmp)) ? 1 : 0)) ? 1 : 0)
    || (((otmp.otyp == C.GLOB_OF_GREEN_SLIME)
    && !C.slimeproof(mtmp.data)) ? 1 : 0)) ? 1 : 0)) {
            /* engulf */
            ++ecount;
            /* call distant_name() for its possible side-effects even if
               the result won't be printed */
            (otmpname = C.distant_name(otmp, C.doname));
            if ((ecount == 1))
                C.Sprintf(buf, "%s engulfs %s.", C.Monnam(mtmp), otmpname);
            else if ((ecount == 2))
                C.Sprintf(buf, "%s engulfs several objects.", C.Monnam(mtmp));
            C.obj_extract_self(otmp);
            C.mpickobj(mtmp, otmp); /* slurp */

        /* lastly, edible items; yum! */
        } else {
            const pyroEgg = otmp.otyp === C.EGG && otmp.corpsenm === C.PM_PYROLISK;
            ++count;
            if (C.cansee(mtmp.mx, mtmp.my)) {
                /* (see above; distant_name() sometimes has side-effects */
                (otmpname = C.distant_name(otmp, C.doname));
                if (C.flags.verbose)
                    C.pline_mon(mtmp, "%s eats %s!",
                              C.Monnam(mtmp), otmpname);
                /* give this one even if !verbose */
                if ((((otmp.oclass == C.SCROLL_CLASS) && C.objdescr_is(otmp, "YUM YUM")) ? 1 : 0))
                    C.pline("Yum%c", (otmp.blessed ? 33 : 46));
            } else {
                if (C.flags.verbose)
                    C.You_hear("a slurping sound.");
            }
            m_consume_obj(mtmp, otmp);
            /* in case it polymorphed or died */
            (ptr = mtmp.data);
            if (!C.samePtr(ptr, original_ptr))
                return C.int((!ptr ? 2 : 1));
            if (pyroEgg) otmp2 = 0;
        }

        /* Engulf & devour is instant, so don't set meating */
        if (mtmp.minvis)
            C.newsym(mtmp.mx, mtmp.my);
    }

    if ((ecount > 0)) {
        if (((((C.cansee(mtmp.mx, mtmp.my) && C.flags.verbose) ? 1 : 0) && C.loadChar(C.ptrOffset(buf, 0))) ? 1 : 0))
            C.pline1(buf);
        else if (C.flags.verbose)
            C.You_hear("%s slurping sound%s.",
                     ((ecount == 1) ? "a" : "several"), C.plur(ecount));
    }
    return C.int(((((count > 0) || (ecount > 0)) ? 1 : 0) ? 1 : 0));
}

/* Monster eats a corpse off the ground.
   Return value is 0 = nothing eaten, 1 = ate a corpse, 2 = died. */
export function meatcorpse(mtmp)
 /* for purple worms and other voracious monsters */
{
    let otmp;
    let ptr, original_ptr = mtmp.data, corpsepm;
    let x = C.coordxy(mtmp.mx), y = C.coordxy(mtmp.my);

    /* if a pet, eating is handled separately, in dog.c */
    if (mtmp.mtame)
        return C.int(0);

    /* skips past any globs */
    for ((otmp = C.sobj_at(C.CORPSE, x, y)); otmp;
         /* won't get back here if otmp is split or gets used up */
         (otmp = C.nxtobj(otmp, C.CORPSE, 1))) {
        (corpsepm = C.mons[otmp.corpsenm]);
        /* skip some corpses */
        if (/* ignore veggy corpse even if omnivorous */
/* don't eat harmful corpses */
((C.vegan(corpsepm) || ((C.flesh_petrifies(corpsepm) && !C.resists_ston(mtmp)) ? 1 : 0)) ? 1 : 0))
            continue;
        if (C.is_rider(corpsepm)) {
            let revived_it = C.char(C.revive_corpse(otmp));

            C.newsym(x, y); /* corpse is gone; mtmp might be too so do this now
                             since we're bypassing the bottom of the loop */
            if (!revived_it)
                continue; /* revival failed? if so, corpse is gone */
            /* Successful Rider revival; unlike skipped corpses, don't
               just move on to next corpse as if nothing has happened.
               [Can Rider revival bump 'mtmp' off level when it's full?
               We ought to return 3 if that happens.] */
            break;
        }

        if ((C.long(otmp.quan) > C.long(1)))
            (otmp = C.splitobj(otmp, 1n));

        if (((C.cansee(x, y) && C.canseemon(mtmp)) ? 1 : 0)) {
            /* call distant_name() for its possible side-effects even if
               the result won't be printed */
            let otmpname = C.distant_name(otmp, C.doname);

            if (C.flags.verbose)
                C.pline_mon(mtmp, "%s eats %s!",
                          C.Monnam(mtmp), otmpname);
        } else {
            if (C.flags.verbose)
                C.You_hear("a masticating sound.");
        }

        m_consume_obj(mtmp, otmp);
        /* in case it polymorphed or died */
        (ptr = mtmp.data);
        if (!C.samePtr(ptr, original_ptr))
            return C.int((!ptr ? 2 : 1));

        /* Engulf & devour is instant, so don't set meating */
        if (mtmp.minvis)
            C.newsym(x, y);

        return C.int(1);
    }
    return C.int(0);
}

/* give monster property prop */
export function mon_give_prop(mtmp, prop)
{
    (prop = C.int(C.int(prop)));
    let msg = 0;
    let intrinsic = C.ushort(0); /* MR_* constant */

    /* Pets don't have all the fields that the hero does, so they can't get
       all the same intrinsics.  If it happens to choose strength gain or
       teleport control or whatever, ignore it. */
    switch (prop) {
    case C.FIRE_RES:
        (msg = "%s shivers slightly.");
        break;
    case C.COLD_RES:
        (msg = "%s looks quite warm.");
        break;
    case C.SLEEP_RES:
        (msg = "%s looks wide awake.");
        break;
    case C.DISINT_RES:
        (msg = "%s looks very firm.");
        break;
    case C.SHOCK_RES:
        (msg = "%s crackles with static electricity.");
        break;
    case C.POISON_RES:
        (msg = "%s looks healthy.");
        break;
    default:
        return; /* can't give it */
        break;
    }
    (intrinsic = C.ushort(C.res_to_mr(prop)));

    /* Don't give message if it already had this property intrinsically, but
       still do grant the intrinsic if it only had it from mresists.
       Do print the message if it only had this property extrinsically, which
       is why mon_resistancebits isn't used here. */
    if (C.int((C.int((mtmp.data.mresists) | (mtmp.mintrinsics))) & (intrinsic)))
        (msg = 0);

    if (intrinsic)
        (mtmp.mintrinsics = C.ushort((mtmp.mintrinsics) | (intrinsic)));

    if (((C.canseemon(mtmp) && msg) ? 1 : 0)) {
        // DISABLE_WARNING_FORMAT_NONLITERAL
        C.pline_mon(mtmp, msg, C.Monnam(mtmp));
        // RESTORE_WARNING_FORMAT_NONLITERAL
    }
}

/* Maybe give an intrinsic to monster from eating corpse that confers it. */
export function mon_givit(mtmp, ptr)
{
    let prop = C.int(C.corpse_intrinsic(ptr));
    let vis = C.char(C.canseemon(mtmp));

    if (C.DEADMONSTER(mtmp))
        return;

    if (C.samePtr(ptr, C.mons[C.PM_STALKER])) {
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
        if (((!mtmp.perminvis || mtmp.invis_blkd) ? 1 : 0)) {
            const mtmpbuf = C.stackAlloc(C.BUFSZ);

            C.Strcpy(mtmpbuf, C.Monnam(mtmp));
            C.mon_set_minvis(mtmp, 0);
            if (vis)
                C.pline_mon(mtmp, "%s %s.", mtmpbuf,
                      (!C.canspotmon(mtmp) ? "vanishes" : (mtmp.invis_blkd ? "seems to flicker" : "becomes invisible")));
        }
        (mtmp.mstun = 1); /* no timeout but will eventually wear off */
        return;
    }

    if ((prop == 0))
        return; /* no intrinsic from this corpse */

    if (!C.should_givit(prop, ptr))
        return; /* failed die roll */

    mon_give_prop(mtmp, prop);
}

export function mpickgold(mtmp)
{
    let gold;
    let mat_idx;

    if (!C.samePtr((gold = C.g_at(mtmp.mx, mtmp.my)), 0)) {
        (mat_idx = C.int(C.objects[gold.otyp].oc_material));
        C.obj_extract_self(gold);
        C.add_to_minv(mtmp, gold);
        if (C.cansee(mtmp.mx, mtmp.my)) {
            if (((C.flags.verbose && !mtmp.isgd) ? 1 : 0))
                C.pline_mon(mtmp, "%s picks up some %s.", C.Monnam(mtmp),
                         ((mat_idx == C.GOLD) ? "gold" : "money"));
            C.newsym(mtmp.mx, mtmp.my);
        }
    }
}

/* monster picks up one item stack from the map location they are at */
export function mpickstuff(mtmp)
{
    let otmp, otmp2, otmp3;
    let carryamt = C.int(0);

    /* prevent shopkeepers from leaving the door of their shop */
    if (((mtmp.isshk && C.inhishop(mtmp)) ? 1 : 0))
        return C.char(0);

    /* non-tame monsters normally don't go shopping */
    if (((((!mtmp.mtame && C.loadChar(C.in_rooms(mtmp.mx, mtmp.my, C.SHOPBASE))) ? 1 : 0) && C.rn2(25, 1857, "mpickstuff")) ? 1 : 0))
        return C.char(0);

    /* item in a pool, but monster can't swim */
    if (!C.could_reach_item(mtmp, mtmp.mx, mtmp.my))
        return C.char(0);

    for ((otmp = C.svl.level.objects[mtmp.mx][mtmp.my]); otmp; (otmp = otmp2)) {
        (otmp2 = otmp.nexthere);

        /* avoid special items; once hero picks them up, they'll cease
           being special, becoming eligible for normal pickup */
        if (((C.is_mines_prize(otmp) || C.is_soko_prize(otmp)) ? 1 : 0))
            continue;

        /* Nymphs take everything.  Most monsters don't pick up corpses. */
        if (C.mon_would_take_item(mtmp, otmp)) {
            if (((((/* let a handful of corpse types thru to can_carry() */
(((((otmp.otyp == C.CORPSE)
    && (mtmp.data.mlet != C.S_NYMPH)) ? 1 : 0)
    && !C.touch_petrifies(C.mons[otmp.corpsenm])) ? 1 : 0)
    && (otmp.corpsenm != C.PM_LIZARD)) ? 1 : 0)
    && !C.acidic(C.mons[otmp.corpsenm])) ? 1 : 0))
                continue;
            if (!can_touch_safely(mtmp, otmp))
                continue;
            (carryamt = C.int(can_carry(mtmp, otmp)));
            if ((carryamt == 0))
                continue;
            /* handle cases where the critter can only get some */
            (otmp3 = otmp);
            if ((C.long(carryamt) != C.long(otmp.quan))) {
                (otmp3 = C.splitobj(otmp, carryamt));
            }
            if (C.cansee(mtmp.mx, mtmp.my)) {
                /* call distant_name() for its possible side-effects even
                   if the result won't be printed; do it before the extract
                   from floor and subsequent pickup by mtmp */
                let otmpname = C.distant_name(otmp, C.doname);

                if (C.flags.verbose)
                    C.pline_mon(mtmp, "%s picks up %s.",
                              C.Monnam(mtmp), otmpname);
            }
            C.obj_extract_self(otmp3);      /* remove from floor */
            C.mpickobj(mtmp, otmp3); /* may merge and free otmp3 */
            /* let them try to equip it on the next turn */
            check_gear_next_turn(mtmp);
            C.newsym(mtmp.mx, mtmp.my);
            return C.char(1); /* pick only one object */
        }
    }
    return C.char(0);
}

export function curr_mon_load(mtmp)
{
    let curload = C.int(0);
    let obj;

    for ((obj = mtmp.minvent); obj; (obj = obj.nobj)) {
        if ((((obj.otyp != C.BOULDER) || !C.throws_rocks(mtmp.data)) ? 1 : 0))
            (curload = C.int((curload) + (obj.owt)));
    }

    return C.int(curload);
}

export function max_mon_load(mtmp)
{
    let maxload;

    /* Base monster carrying capacity is equal to human maximum
     * carrying capacity, or half human maximum if not strong.
     * (for a polymorphed player, the value used would be the
     * non-polymorphed carrying capacity instead of max/half max).
     * This is then modified by the ratio between the monster weights
     * and human weights.  Corpseless monsters are given a capacity
     * proportional to their size instead of weight.
     */
    if (!mtmp.data.cwt)
        (maxload = C.long(C.long((C.long(C.long((C.long(C.MAX_CARR_CAP) * C.long(C.long(mtmp.data.msize))))) / C.long(C.MZ_HUMAN)))));
    else if (((!C.strongmonst(mtmp.data) || ((C.strongmonst(mtmp.data) && (mtmp.data.cwt > C.WT_HUMAN)) ? 1 : 0)) ? 1 : 0))
        (maxload = C.long(C.long((C.long(C.long((C.long(C.MAX_CARR_CAP) * C.long(C.long(mtmp.data.cwt))))) / C.long(C.WT_HUMAN)))));
    else
        (maxload = C.long(C.MAX_CARR_CAP)); /*strong monsters w/cwt <= WT_HUMAN*/

    if (!C.strongmonst(mtmp.data))
        (maxload = C.long(C.long(C.long(maxload) / C.long(2))));

    if ((C.long(maxload) < C.long(1)))
        (maxload = C.long(1));

    return C.int(C.int(maxload));
}

/* can monster touch object safely? */
export function can_touch_safely(mtmp, otmp)
{
    let otyp = C.int(otmp.otyp);
    let mdat = mtmp.data;

    if ((((((((otyp == C.CORPSE)
        && C.touch_petrifies(C.mons[otmp.corpsenm])) ? 1 : 0)
        && !(C.long((C.long(mtmp.misc_worn_check) & C.long(C.W_ARMG))))) ? 1 : 0)
        && !C.resists_ston(mtmp)) ? 1 : 0))
        return C.char(0);
    if ((((otyp == C.CORPSE) && C.is_rider(C.mons[otmp.corpsenm])) ? 1 : 0))
        return C.char(0);
    if ((((((C.objects[otyp].oc_material == C.SILVER)
        && C.mon_hates_silver(mtmp)) ? 1 : 0)
        && (((otyp != C.BELL_OF_OPENING)
        || !C.is_covetous(mdat)) ? 1 : 0)) ? 1 : 0))
        return C.char(0);
    if (!C.touch_artifact(otmp, mtmp))
        return C.char(0);
    return C.char(1);
}

/* for restricting monsters' object-pickup.
 *
 * to support the new pet behavior, this now returns the max # of objects
 * that a given monster could pick up from a pile. frequently this will be
 * otmp->quan, but special cases for 'only one' now exist.
 *
 * this will probably cause very amusing behavior with pets and gold coins.
 *
 * TODO: allow picking up 2-N objects from a pile of N based on weight.
 *       Change from 'int' to 'long' to accommodate big stacks of gold.
 *       Right now we fake it by reporting a partial quantity, but the
 *       likesgold handling m_move results in picking up the whole stack.
 */
export function can_carry(mtmp, otmp)
{
    let iquan, otyp = C.int(otmp.otyp), newload = C.int(otmp.owt);
    let mdat = mtmp.data;
    let nattk = C.coordxy(0);

    if (C.notake(mdat))
        return C.int(0); /* can't carry anything */
    if (C.nativeState?.extensionObjectType?.(otyp)?.fixed)
        return 0;

    if (!can_touch_safely(mtmp, otmp))
        return C.int(0);

    /* hostile monsters who like gold will pick up the whole stack;
       tame monsters with hands will pick up the partial stack */
    (iquan = C.int(((C.long(otmp.quan) > C.long(C.long(C.LARGEST_INT))) ? C.int((20000) + (C.rn2(C.int((C.int((C.LARGEST_INT) - (20000))) + (1)), 2005, "can_carry"))) : C.int(otmp.quan))));

    /* monsters without hands can't pick up multiple objects at once
     * unless they have an engulfing attack
     *
     * ...dragons, of course, can always carry gold pieces and gems somehow
     */
    if ((iquan > 1)) {
        let glomper = C.char(0);

        if ((((mtmp.data.mlet == C.S_DRAGON) && (((otmp.oclass == C.COIN_CLASS) || (otmp.oclass == C.GEM_CLASS)) ? 1 : 0)) ? 1 : 0))
            (glomper = C.char(1));
        else
            for ((nattk = C.coordxy(0)); (nattk < C.NATTK); nattk++)
                if ((mtmp.data.mattk[nattk].aatyp == C.AT_ENGL)) {
                    (glomper = C.char(1));
                    break;
                }
        if (((C.ulong((C.ulong(mtmp.data.mflags1) & C.ulong(C.M1_NOHANDS))) && !glomper) ? 1 : 0))
            return C.int(1);
    }

    /* steeds don't pick up stuff (to avoid shop abuse) */
    if (C.samePtr(mtmp, C.u.usteed))
        return C.int(0);
    if (mtmp.isshk)
        return C.int(iquan); /* no limit */
    if (((mtmp.mpeaceful && !mtmp.mtame) ? 1 : 0))
        return C.int(0);
    /* otherwise players might find themselves obligated to violate
     * their alignment if the monster takes something they need
     */

    /* special--boulder throwers carry unlimited amounts of boulders */
    if (((C.throws_rocks(mdat) && (otyp == C.BOULDER)) ? 1 : 0))
        return C.int(iquan);

    /* nymphs deal in stolen merchandise, but not boulders or statues */
    if ((mdat.mlet == C.S_NYMPH))
        return C.int(((otmp.oclass == C.ROCK_CLASS) ? 0 : iquan));

    if ((C.int((curr_mon_load(mtmp)) + (newload)) > max_mon_load(mtmp)))
        return C.int(0);

    return C.int(iquan);
}

/* is <nx,ny> in direct line with where 'mon' thinks hero is? */
export function monlineu(mon, nx, ny)
{
    (nx = C.int(C.int(nx)));
    (ny = C.int(C.int(ny)));
    return C.char(C.online2(nx, ny, mon.mux, mon.muy));
}

/* return flags based on monster data, for mfndpos() */
export function mon_allowflags(mtmp)
{
    let allowflags = C.long(0n);
    let can_open = C.char(!(((C.nohands(mtmp.data) || C.verysmall(mtmp.data)) ? 1 : 0)));
    let can_unlock = (C.char(((((((can_open && C.monhaskey(mtmp, 1)) ? 1 : 0) || mtmp.iswiz) ? 1 : 0) || C.is_rider(mtmp.data)) ? 1 : 0)));
    let doorbuster = C.char(C.is_giant(mtmp.data));
    /* don't tunnel if on rogue level or if hostile and close enough
       to prefer a weapon; same criteria as in m_move() */
    let can_tunnel = (C.char(((C.tunnels(mtmp.data) && !C.Is_rogue_level(C.u.uz)) ? 1 : 0)));

    if (((((can_tunnel
        && C.needspick(mtmp.data)) ? 1 : 0)
        && ((((!mtmp.mpeaceful
        || C.Conflict) ? 1 : 0)
        && (C.dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy) <= 8)) ? 1 : 0)) ? 1 : 0))
        (can_tunnel = C.char(0));

    if (mtmp.mtame)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.long((C.long(C.long((C.long(C.long((C.long(C.ALLOW_M) | C.long(C.ALLOW_TRAPS)))) | C.long(C.ALLOW_SANCT)))) | C.long(C.ALLOW_SSM)))))));
    else if (mtmp.mpeaceful)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.long((C.long(C.ALLOW_SANCT) | C.long(C.ALLOW_SSM)))))));
    else
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_U))));
    if (((C.Conflict && !C.resist_conflict(mtmp)) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_U))));
    if (mtmp.isshk)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_SSM))));
    if (mtmp.ispriest)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.long((C.long(C.ALLOW_SSM) | C.long(C.ALLOW_SANCT)))))));
    if (C.passes_walls(mtmp.data))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.long((C.long(C.ALLOW_ROCK) | C.long(C.ALLOW_WALL)))))));
    if (((C.throws_rocks(mtmp.data) || C.m_can_break_boulder(mtmp)) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_ROCK))));
    if (can_tunnel)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_DIG))));
    if (doorbuster)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.BUSTDOOR))));
    if (can_open)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.OPENDOOR))));
    if (can_unlock)
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.UNLOCKDOOR))));
    if (/* restrict engulfer or holder who might try to pass iron bars while
           carrying hero; accept small subset for poly'd hero passes_bars() */
((C.passes_bars(mtmp.data)
    && ((!C.samePtr(mtmp, C.u.ustuck)
    || ((C.unsolid(C.gy.youmonst.data)
    || C.verysmall(C.gy.youmonst.data)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_BARS))));

    if (((C.is_minion(mtmp.data) || C.is_rider(mtmp.data)) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_SANCT))));
    /* unicorn may not be able to avoid hero on a noteleport level */
    if (((C.is_unicorn(mtmp.data) && !C.noteleport_level(mtmp)) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.NOTONL))));
    if (((C.is_human(mtmp.data) || C.samePtr(mtmp.data, C.mons[C.PM_MINOTAUR])) ? 1 : 0))
        (allowflags = C.long(C.long(C.long(allowflags) | C.long(C.ALLOW_SSM))));
    if (((((C.is_undead(mtmp.data) && (mtmp.data.mlet != C.S_GHOST)) ? 1 : 0) || C.is_vampshifter(mtmp)) ? 1 : 0))
        (allowflags = C.long(C.ulong(C.ulong(allowflags) | C.ulong(C.NOGARLIC))));

    return C.long(allowflags);
}

/* return TRUE if monster is up in the air/on the ceiling */
export function m_in_air(mtmp)
{
    return C.char(((((C.is_flyer(mtmp.data)
        || C.is_floater(mtmp.data)) ? 1 : 0)
        || ((((C.is_clinger(mtmp.data)
        && C.has_ceiling(C.u.uz)) ? 1 : 0)
        && mtmp.mundetected) ? 1 : 0)) ? 1 : 0));
}

/* return number of acceptable neighbour positions */
export function mfndpos(mon, data, flag)
{
    (flag = C.long(C.long(flag)));
    let mdat = mon.data;
    let ttmp;
    let x, y, nx, ny;
    let cnt = C.int(0);
    let ntyp;
    let nowtyp;
    let wantpool, poolok, lavaok, nodiag;
    let rockok = C.char(0), treeok = C.char(0), thrudoor;
    let maxx, maxy;
    let poisongas_ok, in_poisongas;
    let gas_reg;
    let gas_glyph = C.int(C.cmap_to_glyph(C.S_poisoncloud));

    (x = C.coordxy(mon.mx));
    (y = C.coordxy(mon.my));
    (nowtyp = C.uchar(terrainAt(C, x, y)));

    C.memset( data, 0, C.mfpSize);

    (nodiag = C.char(C.NODIAG(C.long((C.rawPointer(mdat) - C.rawPointer(C.mons)) / BigInt(C.pmSize)))));
    (wantpool = C.char((mdat.mlet == C.S_EEL)));
    (poolok = C.char(((((!C.Is_waterlevel(C.u.uz) && m_in_air(mon)) ? 1 : 0) || ((C.is_swimmer(mdat) && !wantpool) ? 1 : 0)) ? 1 : 0)));
    (lavaok = C.char(((m_in_air(mon) || C.likes_lava(mdat)) ? 1 : 0)));
    if (C.samePtr(mdat, C.mons[C.PM_FLOATING_EYE])) /* prefers to avoid heat */
        (lavaok = C.char(0));
    (thrudoor = C.char((C.long(C.long((C.long(flag) & C.long(C.long((C.long(C.ALLOW_WALL) | C.long(C.BUSTDOOR))))))) != C.long(0n))));
    (poisongas_ok = C.char((m_poisongas_ok(mon) == C.M_POISONGAS_OK)));
    (in_poisongas = C.char(((!C.samePtr((gas_reg = C.visible_region_at(x, y)), 0) && (gas_reg.glyph == gas_glyph)) ? 1 : 0)));

    if (C.long((C.long(flag) & C.long(C.ALLOW_DIG)))) {
        let mw_tmp;

        /* need to be specific about what can currently be dug */
        if (!C.needspick(mdat)) {
            (rockok = C.char((treeok = C.char(1))));
        } else if ((((((mw_tmp = C.MON_WEP(mon)) && mw_tmp.cursed) ? 1 : 0) && (mon.weapon_check == C.NO_WEAPON_WANTED)) ? 1 : 0)) {
            (rockok = C.char(C.is_pick(mw_tmp)));
            (treeok = C.char(C.is_axe(mw_tmp)));
        } else {
            (rockok = C.char(((C.m_carrying(mon, C.PICK_AXE)
                || ((C.m_carrying(mon, C.DWARVISH_MATTOCK)
                && !C.which_armor(mon, C.W_ARMS)) ? 1 : 0)) ? 1 : 0)));
            (treeok = C.char(((C.m_carrying(mon, C.AXE) || ((C.m_carrying(mon, C.BATTLE_AXE) && !C.which_armor(mon, C.W_ARMS)) ? 1 : 0)) ? 1 : 0)));
        }
        if (((rockok || treeok) ? 1 : 0))
            (thrudoor = C.char(1));
    }

 nexttry: for (;;) {
 /* eels prefer the water, but if there is no water nearby,
             they will crawl over land */
    if (mon.mconf) {
        (flag = C.long(C.long(C.long(flag) | C.long(C.ALLOW_ALL))));
        (flag = C.long(C.long(C.long(flag) & C.long(~C.NOTONL))));
    }
    if (!mon.mcansee)
        (flag = C.long(C.long(C.long(flag) | C.long(C.ALLOW_SSM))));
    (maxx = C.int(((C.int((x) + (1)) < C.int((C.COLNO) - (1))) ? C.int((x) + (1)) : C.int((C.COLNO) - (1)))));
    (maxy = C.int(((C.int((y) + (1)) < C.int((C.ROWNO) - (1))) ? C.int((y) + (1)) : C.int((C.ROWNO) - (1)))));
    for ((nx = C.coordxy(((1 > C.int((x) - (1))) ? 1 : C.int((x) - (1))))); (nx <= maxx); nx++)
        for ((ny = C.coordxy(((0 > C.int((y) - (1))) ? 0 : C.int((y) - (1))))); (ny <= maxy); ny++) {
            if ((((nx == x) && (ny == y)) ? 1 : 0))
                continue;
            (ntyp = C.uchar(terrainAt(C, nx, ny)));
            if (((((C.IS_OBSTRUCTED(ntyp)
                && !(((C.long((C.long(flag) & C.long(C.ALLOW_WALL)))
                && C.may_passwall(nx, ny)) ? 1 : 0))) ? 1 : 0)
                && !((((C.IS_TREE(ntyp) ? treeok : rockok)
                && C.may_dig(nx, ny)) ? 1 : 0))) ? 1 : 0))
                continue;
            /* intelligent peacefuls avoid digging shop/temple walls */
            if (((((((((((C.IS_OBSTRUCTED(ntyp)
                && rockok) ? 1 : 0)
                && !C.mindless(mon.data)) ? 1 : 0)
                && ((mon.mpeaceful
                || mon.mtame) ? 1 : 0)) ? 1 : 0)
                && ((C.loadChar(C.in_rooms(nx, ny, C.TEMPLE))
                || C.loadChar(C.in_rooms(nx, ny, C.SHOPBASE))) ? 1 : 0)) ? 1 : 0)
                && !(((C.loadChar(C.in_rooms(x, y, C.TEMPLE))
                || C.loadChar(C.in_rooms(x, y, C.SHOPBASE))) ? 1 : 0))) ? 1 : 0))
                continue;
            if (((C.IS_WATERWALL(ntyp) && !C.is_swimmer(mdat)) ? 1 : 0))
                continue;
            /* KMH -- Added iron bars */
            if ((((ntyp == C.IRONBARS)
                && ((!(C.long((C.long(flag) & C.long(C.ALLOW_BARS))))
                || (((C.levl[nx][ny].wall_info & C.W_NONDIGGABLE)
                && ((C.dmgtype(mdat, C.AD_RUST)
                || C.dmgtype(mdat, C.AD_CORR)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
                continue;
            if (((((/* an amorphous creature can only move under/through a
                   closed door if it doesn't currently have hero engulfed */
((C.IS_DOOR(ntyp)
    && !(((((C.amorphous(mdat)
    || C.can_fog(mon)) ? 1 : 0)
    && !C.engulfing_u(mon)) ? 1 : 0))) ? 1 : 0)
    && (((((doorMaskAt(C, nx, ny) & C.D_CLOSED)
    && !(C.long((C.long(flag) & C.long(C.OPENDOOR))))) ? 1 : 0)
    || (((doorMaskAt(C, nx, ny) & C.D_LOCKED)
    && !(C.long((C.long(flag) & C.long(C.UNLOCKDOOR))))) ? 1 : 0)) ? 1 : 0)) ? 1 : 0)
    && !thrudoor) ? 1 : 0))
                continue;
            /* avoid poison gas? */
            if (((((((!poisongas_ok
                && !in_poisongas) ? 1 : 0)
                && !C.samePtr((gas_reg = C.visible_region_at(nx, ny)), 0)) ? 1 : 0)
                && (gas_reg.glyph == gas_glyph)) ? 1 : 0))
                continue;
            /* first diagonal checks (tight squeezes handled below) */
            if ((((((nx != x) && (ny != y)) ? 1 : 0) && /* mustn't pass between adjacent long worm segments,
                       but can attack that way */
((((((((nodiag
    || ((C.IS_DOOR(nowtyp)
    && (doorMaskAt(C, x, y) & ~C.D_BROKEN)) ? 1 : 0)) ? 1 : 0)
    || ((C.IS_DOOR(ntyp)
    && (doorMaskAt(C, nx, ny) & ~C.D_BROKEN)) ? 1 : 0)) ? 1 : 0)
    || ((((C.IS_DOOR(nowtyp)
    || C.IS_DOOR(ntyp)) ? 1 : 0)
    && C.Is_rogue_level(C.u.uz)) ? 1 : 0)) ? 1 : 0)
    || ((((((((C.m_at(x, ny)
    && C.m_at(nx, y)) ? 1 : 0)
    && C.worm_cross(x, y, nx, ny)) ? 1 : 0)
    && !C.m_at(nx, ny)) ? 1 : 0)
    && (((nx != C.u.ux)
    || (ny != C.u.uy)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
                continue;
            if (((((!lavaok || !(C.long((C.long(flag) & C.long(C.ALLOW_WALL))))) ? 1 : 0) && (ntyp == C.LAVAWALL)) ? 1 : 0))
                continue;
            if (((((poolok || (C.is_pool(nx, ny) == wantpool)) ? 1 : 0) && ((lavaok || !C.is_lava(nx, ny)) ? 1 : 0)) ? 1 : 0)) {
                let dispx, dispy;
                let monseeu = (C.char(((mon.mcansee && ((!C.Invis || C.perceives(mdat)) ? 1 : 0)) ? 1 : 0)));
                let checkobj = C.char(C.OBJ_AT(nx, ny));

                /* Displacement also displaces the Elbereth/scare monster,
                 * as long as you are visible.
                 */
                if (((((((C.Displaced && monseeu) ? 1 : 0) && (mon.mux == nx)) ? 1 : 0) && (mon.muy == ny)) ? 1 : 0)) {
                    (dispx = C.int(C.u.ux));
                    (dispy = C.int(C.u.uy));
                } else {
                    (dispx = C.int(nx));
                    (dispy = C.int(ny));
                }

                (data.info[cnt] = C.long(0));
                if (C.onscary(dispx, dispy, mon)) {
                    if (!(C.long((C.long(flag) & C.long(C.ALLOW_SSM)))))
                        continue;
                    (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_SSM))));
                }
                if (((C.u_at(nx, ny) || (((nx == mon.mux) && (ny == mon.muy)) ? 1 : 0)) ? 1 : 0)) {
                    if (C.u_at(nx, ny)) {
                        /* If it's right next to you, it found you,
                         * displaced or no.  We must set mux and muy
                         * right now, so when we return we can tell
                         * that the ALLOW_U means to attack _you_ and
                         * not the image.
                         */
                        (mon.mux = C.coordxy(C.u.ux));
                        (mon.muy = C.coordxy(C.u.uy));
                    }
                    if (!(C.long((C.long(flag) & C.long(C.ALLOW_U)))))
                        continue;
                    (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_U))));
                } else {
                    if (C.MON_AT(nx, ny)) {
                        let mtmp2 = C.m_at(nx, ny);
                        let mmflag = C.long(C.long((C.long(flag) | C.long(mm_aggression(mon, mtmp2)))));

                        if (C.long((C.long(mmflag) & C.long(C.ALLOW_M)))) {
                            (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_M))));
                            if (mtmp2.mtame) {
                                if (!(C.long((C.long(mmflag) & C.long(C.ALLOW_TM)))))
                                    continue;
                                (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_TM))));
                            }
                        } else {
                            (flag = C.long(C.long(C.long(flag) & C.long(~C.ALLOW_MDISP)))); /* depends upon defender */
                            (mmflag = C.long(C.long((C.long(flag) | C.long(mm_displacement(mon, mtmp2))))));
                            if (!(C.long((C.long(mmflag) & C.long(C.ALLOW_MDISP)))))
                                continue;
                            (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_MDISP))));
                        }
                    }
                    /* Note: ALLOW_SANCT only prevents movement, not
                       attack, into a temple. */
                    if (((((((C.svl.level.flags.has_temple
                        && C.loadChar(C.in_rooms(nx, ny, C.TEMPLE))) ? 1 : 0)
                        && !C.loadChar(C.in_rooms(x, y, C.TEMPLE))) ? 1 : 0)
                        && C.in_your_sanctuary(0, nx, ny)) ? 1 : 0)) {
                        if (!(C.long((C.long(flag) & C.long(C.ALLOW_SANCT)))))
                            continue;
                        (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_SANCT))));
                    }
                }
                if (((checkobj && C.sobj_at(C.CLOVE_OF_GARLIC, nx, ny)) ? 1 : 0)) {
                    if (C.ulong((C.ulong(flag) & C.ulong(C.NOGARLIC))))
                        continue;
                    (data.info[cnt] = C.long(C.ulong(C.ulong(data.info[cnt]) | C.ulong(C.NOGARLIC))));
                }
                if (((checkobj && C.sobj_at(C.BOULDER, nx, ny)) ? 1 : 0)) {
                    if (!(C.long((C.long(flag) & C.long(C.ALLOW_ROCK)))))
                        continue;
                    (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_ROCK))));
                }
                if (((monseeu && monlineu(mon, nx, ny)) ? 1 : 0)) {
                    if (C.long((C.long(flag) & C.long(C.NOTONL))))
                        continue;
                    (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.NOTONL))));
                }
                /* check for diagonal tight squeeze */
                if ((((((((((nx != x)
                    && (ny != y)) ? 1 : 0)
                    && C.bad_rock(mdat, x, ny)) ? 1 : 0)
                    && C.bad_rock(mdat, nx, y)) ? 1 : 0)
                    && C.cant_squeeze_thru(mon)) ? 1 : 0))
                    continue;
                /* The monster avoids a particular type of trap if it's
                 * familiar with the trap type.  Pets get ALLOW_TRAPS
                 * and checking is done in dogmove.c.  In either case,
                 * "harmless" traps are neither avoided nor marked in info[].
                 */
                if (!C.samePtr((ttmp = C.t_at(nx, ny)), 0)) {
                    if ((((ttmp.ttyp >= C.TRAPNUM) || (ttmp.ttyp == 0)) ? 1 : 0)) {
                        C.impossible("A monster looked at a very strange trap of type %d.",
                                   ttmp.ttyp);
                            continue;
                    }
                    /* fixed-destination teleport trap, was used by hero */
                    if (((C.fixed_tele_trap(ttmp) && C.hastrack(nx, ny)) ? 1 : 0))
                        (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_TRAPS))));
                    else if (!C.m_harmless_trap(mon, ttmp)) {
                        if (!(C.long((C.long(flag) & C.long(C.ALLOW_TRAPS))))) {
                            if (C.mon_knows_traps(mon, ttmp.ttyp))
                                continue;
                        }
                        (data.info[cnt] = C.long(C.long(C.long(data.info[cnt]) | C.long(C.ALLOW_TRAPS))));
                    }
                }
                (data.poss[cnt].x = C.coordxy(nx));
                (data.poss[cnt].y = C.coordxy(ny));
                cnt++;
            }
        }
    if (((((!cnt && wantpool) ? 1 : 0) && !C.is_pool(x, y)) ? 1 : 0)) {
        (wantpool = C.char(0));
        continue nexttry;
    }
    break;
 }
    (data.cnt = C.int(cnt));
    return C.int(cnt);
}

/* Part of mm_aggression that represents two-way aggression.  To avoid
   having to code each case twice, this function contains those cases that
   ought to happen twice, and mm_aggression will call it twice. */
export function mm_2way_aggression(magr, mdef)
{
    if (C.On_W_tower_level(C.u.uz)) {
        /* treat inside the Wizard's tower as if it were a separate level
           from outside so when hero is inside Wizard's tower, both monsters
           need to be too; when outside, the monsters need to be too */
        if ((C.In_W_tower(C.u.ux, C.u.uy, C.u.uz) ? ((!C.In_W_tower(magr.mx, magr.my, C.u.uz)
            || !C.In_W_tower(mdef.mx, mdef.my, C.u.uz)) ? 1 : 0) : ((C.In_W_tower(magr.mx, magr.my, C.u.uz)
            || C.In_W_tower(mdef.mx, mdef.my, C.u.uz)) ? 1 : 0)))
            return C.long(0n);
    }
    /* liches/zombies vs things that can be zombified

       Note: avoid this on the Castle level, partly for balance reasons
       (the monster-versus-monster fights clear out significant portions of
       the Castle and make it easier than it should be), partly for flavor
       reasons (monsters who attacked other monsters to zombify them would
       have been counterattacked to death long before the hero arrived).

       Also don't include unique monsters in this, otherwise it leads to
       them waking up early (e.g. because a zombie decided to attack the
       Wizard of Yendor). */
    if (((zombie_maker(magr) && (zombie_form(mdef.data) != C.NON_PM)) ? 1 : 0)) {
        if (((magr.mgenmklev && mdef.mgenmklev) ? 1 : 0))
            return C.long(0n);
        if (((((!C.Is_stronghold(C.u.uz) && !C.unique_corpstat(magr.data)) ? 1 : 0) && !C.unique_corpstat(mdef.data)) ? 1 : 0))
            return C.long(C.long((C.long(C.ALLOW_M) | C.long(C.ALLOW_TM))));
    }
    return C.long(0n);
}

/* Monster against monster special attacks; for the specified monster
   combinations, this allows one monster to attack another adjacent one
   in the absence of Conflict.  There is no provision for targeting
   other monsters; just hand to hand fighting when they happen to be
   next to each other. */
export function mm_aggression(magr, /* monster that is currently deciding where to move */ mdef)
 /* another monster which is next to it */
{
    let mndx = C.int(C.monsndx(magr.data));

    /* don't allow pets to fight each other */
    if (((magr.mtame && mdef.mtame) ? 1 : 0))
        return C.long(0n);

    /* supposedly purple worms are attracted to shrieking because they
       like to eat shriekers, so attack the latter when feasible */
    if ((((((mndx == C.PM_PURPLE_WORM) || (mndx == C.PM_BABY_PURPLE_WORM)) ? 1 : 0) && C.samePtr(mdef.data, C.mons[C.PM_SHRIEKER])) ? 1 : 0))
        return C.long(C.long((C.long(C.ALLOW_M) | C.long(C.ALLOW_TM))));
    /* Various other combinations such as dog vs cat, cat vs rat, and
       elf vs orc have been suggested.  For the time being we don't
       support those. */
    return C.long(C.long((C.long(mm_2way_aggression(magr, mdef)) | C.long(mm_2way_aggression(mdef, magr)))));
}

/* Monster displacing another monster out of the way */
export function mm_displacement(magr, /* monster that is currently deciding where to move */ mdef)
 /* another monster which is next to it */
{
    let pa = magr.data, pd = mdef.data;

    /* if attacker can't barge through, there's nothing to do;
       or if defender can barge through too and has a level at least
       as high as the attacker, don't let attacker do so, otherwise
       they might just end up swapping places again when defender
       gets its chance to move */
    if (/* riders can move anything; others, same size or smaller only */
((((/* no displacing trapped monsters or multi-location longworms */
((/* no displacing grid bugs diagonally */
((((C.is_displacer(pa)
    && ((!C.is_displacer(pd)
    || (magr.m_lev > mdef.m_lev)) ? 1 : 0)) ? 1 : 0)
    && !((((((magr.mx != mdef.mx)
    && (magr.my != mdef.my)) ? 1 : 0)
    && C.NODIAG(C.monsndx(pd))) ? 1 : 0))) ? 1 : 0)
    && !mdef.mtrapped) ? 1 : 0)
    && ((!mdef.wormno
    || !C.count_wsegs(mdef)) ? 1 : 0)) ? 1 : 0)
    && ((C.is_rider(pa)
    || (pa.msize >= pd.msize)) ? 1 : 0)) ? 1 : 0))
        return C.long(C.ALLOW_MDISP);
    return C.long(0n);
}

/* Is the square close enough for the monster to move or attack into? */
export function monnear(mon, x, y)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    let distance = C.int(C.dist2(mon.mx, mon.my, x, y));

    if ((((distance == 2) && C.NODIAG(C.long((C.rawPointer(mon.data) - C.rawPointer(C.mons)) / BigInt(C.pmSize)))) ? 1 : 0))
        return C.char(0);
    return C.char(C.boolean(((distance < 3))));
}

/* really free dead monsters */
export function dmonsfree()
{
    let mtmp, freetmp;
    let count = C.int(0);
    const buf = C.stackAlloc(C.QBUFSZ);

    C.storeChar(C.ptrOffset(buf, 0), 0);
    for ((mtmp = C.monLink(C.fmonAddress)); mtmp.value; ) {
        (freetmp = mtmp.value);
        if (((C.DEADMONSTER(freetmp) && !freetmp.isgd) ? 1 : 0)) {
            (mtmp.value = freetmp.nmon);
            (freetmp.nmon = 0);
            C.callLocal(dealloc_monst, freetmp);
            count++;
        } else
            (mtmp = C.monLink((freetmp.address + C.mon_nmon)));
    }

    if ((count != C.iflags.purge_monsters)) {
        C.describe_level(buf, 2);
        C.impossible("dmonsfree: %d removed doesn't match %d pending on %s",
                   count, C.iflags.purge_monsters, buf);
    }
    (C.iflags.purge_monsters = C.int(0));
}

/* called when monster is moved to larger structure */
export function replmon(mtmp, mtmp2)
{
    let otmp;

    /* transfer the monster's inventory */
    for ((otmp = mtmp2.minvent); otmp; (otmp = otmp.nobj)) {
        if ((((otmp.where != C.OBJ_MINVENT) || !C.samePtr(otmp.ocarry, mtmp)) ? 1 : 0))
            C.impossible("replmon: minvent inconsistency");
        (otmp.ocarry = mtmp2);
    }
    (mtmp.minvent = 0);
    /* before relmon(mtmp), because it could clear polearm.hitmon */
    if (C.samePtr(C.svc.context.polearm.hitmon, mtmp))
        (C.svc.context.polearm.hitmon = mtmp2);

    /* remove the old monster from the map and from `fmon' list */
    relmon(mtmp, 0);

    /* finish adding its replacement */
    if (!C.samePtr(mtmp, C.u.usteed)) /* don't place steed onto the map */
        C.place_monster(mtmp2, mtmp2.mx, mtmp2.my);
    if (mtmp2.wormno)      /* update level.monsters[wseg->wx][wseg->wy] */
        C.place_wsegs(mtmp2, mtmp); /* locations to mtmp2 not mtmp. */
    if (C.emits_light(mtmp2.data)) {
        /* since this is so rare, we don't have any `mon_move_light_source' */
        C.new_light_source(mtmp2.mx, mtmp2.my, C.emits_light(mtmp2.data),
                         C.LS_MONSTER, C.monst_to_any(mtmp2));
        /* here we rely on fact that `mtmp' hasn't actually been deleted */
        C.del_light_source(C.LS_MONSTER, C.monst_to_any(mtmp));
    }
    (mtmp2.nmon = C.fmon);
    (C.fmon = mtmp2);
    if (C.samePtr(C.u.ustuck, mtmp))
        set_ustuck(mtmp2);
    C.nativeState?.updateTutorialPet?.(mtmp, mtmp2);
    if (C.samePtr(C.u.usteed, mtmp))
        (C.u.usteed = mtmp2);
    if (mtmp2.isshk)
        C.replshk(mtmp, mtmp2);

    /* discard the old monster */
    C.callLocal(dealloc_monst, mtmp);
}

/* release mon from the display and the map's monster list,
   maybe transfer it to one of the other monster lists */
export function relmon(mon, monst_list)
 /* &gm.migrating_mons or &gm.mydogs or null */
{
    if (!C.fmon)
        C.panic("relmon: no fmon available.");

    /* take 'mon' off the map */
    mon_leaving_level(mon);

    /* remove 'mon' from the 'fmon' list */
    if (C.samePtr(mon, C.fmon)) {
        (C.fmon = C.fmon.nmon);
    } else {
        let mtmp;

        for ((mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon))
            if (C.samePtr(mtmp.nmon, mon)) {
                (mtmp.nmon = mon.nmon);
                break;
            }
        if (!mtmp)
            C.panic("relmon: mon not in list.");
    }

    if (monst_list) {
        /* insert into gm.mydogs or gm.migrating_mons */
        (mon.nmon = monst_list.value);
        (monst_list.value = mon);
    } else {
        /* orphan has no next monster */
        (mon.nmon = 0);
    }
}

export function copy_mextra(mtmp2, mtmp1)
{
    if (((((!mtmp2 || !mtmp1) ? 1 : 0) || !mtmp1.mextra) ? 1 : 0))
        return;

    if (!mtmp2.mextra)
        (mtmp2.mextra = C.newmextra());
    if (C.MGIVENNAME(mtmp1)) {
        C.new_mgivenname(mtmp2, C.int((C.int(C.strlen(C.MGIVENNAME(mtmp1)))) + (1)));
        C.Strcpy(C.MGIVENNAME(mtmp2), C.MGIVENNAME(mtmp1));
    }
    if (C.EGD(mtmp1)) {
        if (!C.EGD(mtmp2))
            C.newegd(mtmp2);
        C.assert(C.has_egd(mtmp2), 0);
        C.copyStruct(C.EGD(mtmp2), C.EGD(mtmp1), C.egdSize);
    }
    if (C.EPRI(mtmp1)) {
        if (!C.EPRI(mtmp2))
            C.newepri(mtmp2);
        C.assert(C.has_epri(mtmp2), 1);
        C.copyStruct(C.EPRI(mtmp2), C.EPRI(mtmp1), C.epriSize);
    }
    if (C.ESHK(mtmp1)) {
        if (!C.ESHK(mtmp2))
            C.neweshk(mtmp2);
        C.assert(C.has_eshk(mtmp2), 2);
        C.copyStruct(C.ESHK(mtmp2), C.ESHK(mtmp1), C.eshkSize);
    }
    if (C.EMIN(mtmp1)) {
        if (!C.EMIN(mtmp2))
            C.newemin(mtmp2);
        C.assert(C.has_emin(mtmp2), 3);
        C.copyStruct(C.EMIN(mtmp2), C.EMIN(mtmp1), C.eminSize);
    }
    if (C.EDOG(mtmp1)) {
        if (!C.EDOG(mtmp2))
            C.newedog(mtmp2);
        C.assert(C.has_edog(mtmp2), 4);
        C.copyStruct(C.EDOG(mtmp2), C.EDOG(mtmp1), C.edogSize);
    }
    if (C.EBONES(mtmp1)) {
        if (!C.EBONES(mtmp2))
            C.newebones(mtmp2);
        C.assert(C.has_ebones(mtmp2), 5);
        C.copyStruct(C.EBONES(mtmp2), C.EBONES(mtmp1), C.ebonesSize);
    }
    if (C.has_mcorpsenm(mtmp1))
        (mtmp2.mextra.mcorpsenm = C.int(mtmp1.mextra.mcorpsenm));
}

export function dealloc_mextra(m)
{
    let x = m.mextra;

    if (x) {
        if (x.mgivenname)
            C.free( x.mgivenname), (x.mgivenname = 0);
        if (x.egd)
            C.free( x.egd), (x.egd = 0);
        if (x.epri)
            C.free( x.epri), (x.epri = 0);
        if (x.eshk)
            C.free( x.eshk), (x.eshk = 0);
        if (x.emin)
            C.free( x.emin), (x.emin = 0);
        if (x.edog)
            C.free( x.edog), (x.edog = 0);
        if (x.ebones)
            C.free( x.ebones), (x.ebones = 0);
        (x.mcorpsenm = C.int(C.NON_PM)); /* no allocation to release */

        C.free( x);
        (m.mextra = 0);
    }
}

export function dealloc_monst(mon)
{
    const buf = C.stackAlloc(C.QBUFSZ);

    C.storeChar(C.ptrOffset(buf, 0), 0);
    if (mon.nmon) {
        C.describe_level(buf, 2);
        C.panic("dealloc_monst with nmon on %s", buf);
    }
    if (mon.mextra)
        dealloc_mextra(mon);
    /* clear out of date information contained in the about-to-become
       stale memory; see dealloc_obj() */
    C.copyStruct(mon, C.cg.zeromonst, C.monSize);
    C.free( mon);
}

/* 'mon' is being removed from level due to migration [relmon from keepdogs
   or migrate_to_level] or due to death [m_detach from mondead or mongone] */
export function mon_leaving_level(mon)
{
    let mx = C.coordxy(mon.mx), my = C.coordxy(mon.my);
    let onmap = (C.char(((C.isok(mx, my) && C.samePtr(C.svl.level.monsters[mx][my], mon)) ? 1 : 0)));

    /* to prevent an infinite relobj-flooreffects-hmon-killed loop */
    (mon.mtrapped = 0);
    unstuck(mon); /* mon is not swallowing or holding you nor held by you */

    /* vault guard might be at <0,0> */
    if (((onmap || C.samePtr(mon, C.svl.level.monsters[0][0])) ? 1 : 0)) {
        if (mon.wormno)
            C.remove_worm(mon);
        else
            C.remove_monster(mx, my);
    }
    if (onmap) {
        (mon.mundetected = 0); /* for migration; doesn't matter for death */
        /* unhide mimic in case its shape has been blocking line of sight
           or it is accompanying the hero to another level */
        if ((((C.M_AP_TYPE(mon) != C.M_AP_NOTHING) && (C.M_AP_TYPE(mon) != C.M_AP_MONSTER)) ? 1 : 0))
            seemimic(mon);
        /* if mon is pinned by a boulder, removing mon lets boulder drop */
        C.fill_pit(mx, my);
        C.newsym(mx, my);
    }
    /* if mon is a remembered target, forget it since it isn't here anymore */
    if (C.samePtr(mon, C.svc.context.polearm.hitmon))
        (C.svc.context.polearm.hitmon = 0);
}

/* 'mtmp' is going away; remove effects of mtmp from other data structures */
export function m_detach(mtmp, mptr, /* reflects mtmp->data _prior_ to mtmp's death */ due_to_death)
{
    (due_to_death = C.char(C.boolean(due_to_death)));
    let mx = C.coordxy(mtmp.mx), my = C.coordxy(mtmp.my);

    if (mtmp.mleashed)
        C.m_unleash(mtmp, 0);

    if ((((mx > 0) && C.emits_light(mptr)) ? 1 : 0))
        C.del_light_source(C.LS_MONSTER, C.monst_to_any(mtmp));

    /*
     * Take mtmp off map but not out of fmon list yet (dmonsfree does that).
     *
     * Sequencing issue:  mtmp's inventory should be dropped before taking
     * it off the map but if that includes a boulder and mtmp is at a pit
     * location, dropping minvent ought to be deferred until its corpse
     * gets placed.  We compromise and just make sure mtmp is off the map
     * before dropping its former belongings.
     */
    mon_leaving_level(mtmp);

    (mtmp.mhp = C.int(0)); /* simplify some tests: force mhp to 0 */
    /* death handling for the Wizard needs to take place even if he is
       leaving the dungeon alive rather than dying */
    if (mtmp.iswiz)
        C.wizdeadorgone();
    /* foodead() might give quest feedback for foo having died; skip that
       if we're called for mongone() rather than mondead(); saving bones
       or wizard mode genocide of "*" can result in special monsters going
       away without having been killed */
    if (due_to_death) {
        if ((mtmp.data.msound == C.MS_NEMESIS)) {
            C.nemdead();
            /* The Archeologist, Caveman, and Priest quest texts describe
               the nemesis's body creating noxious fumes/gas when killed. */
            if (C.stinky_nemesis(mtmp))
                C.nemesis_stinks(mx, my);
        }
        if ((mtmp.data.msound == C.MS_LEADER))
            C.leaddead();
        /* release (drop onto map) all objects carried by mtmp; assumes that
           mtmp->mx,my contains the appropriate location */
        C.relobj(mtmp, 1, 0); /* drop mtmp->minvent, issue newsym(mx,my) */
    }

    if ((mtmp.m_id == C.gs.stealmid))
        C.thiefdead(); /* reset theft-in-progress data */
    if (mtmp.isshk)
        C.shkgone(mtmp);
    if (mtmp.wormno)
        C.wormgone(mtmp);
    if (C.In_endgame(C.u.uz))
        (mtmp.mstate = C.long(C.long(C.long(mtmp.mstate) | C.long(C.MON_ENDGAME_FREE))));

    if ((C.long(C.long((C.long(mtmp.mstate) & C.long(C.MON_DETACH)))) != C.long(0))) {
        C.impossible("m_detach: %s is already detached?",
                   C.minimal_monnam(mtmp, 0));
    } else {
        (mtmp.mstate = C.long(C.long(C.long(mtmp.mstate) | C.long(C.MON_DETACH))));
        C.iflags.purge_monsters++;
    }

    C.nativeState?.updateTutorialPet?.(mtmp);
    /* hero is thrown from his steed when it dies or gets genocided */
    if (C.samePtr(mtmp, C.u.usteed))
        C.dismount_steed(C.DISMOUNT_GENERIC);
    return;
}

/* give a life-saved monster a reasonable mhpmax value in case it has
   been the victim of excessive life draining */
export function set_mon_min_mhpmax(mon, minimum_mhpmax)
 /* monster life-saving has traditionally used 10 */
{
    (minimum_mhpmax = C.int(C.int(minimum_mhpmax)));
    /* can't be less than m_lev+1 (if we just used m_lev itself, level 0
       monsters would end up allowing a minimum of 0); since life draining
       reduces m_lev, this usually won't give the monster much of a boost */
    if ((mon.mhpmax < C.int((C.int(mon.m_lev)) + (1))))
        (mon.mhpmax = C.int(C.int((C.int(mon.m_lev)) + (1))));
    /* caller can specify an alternate minimum; we'll honor it iff it is
       greater than m_lev+1; the traditional arbitrary value of 10 always
       gives level 0 and level 1 monsters a boost and has a moderate
       chance of doing so for level 2, a tiny chance for levels 3..9 */
    if ((mon.mhpmax < minimum_mhpmax))
        (mon.mhpmax = C.int(minimum_mhpmax));
}

/* find the worn amulet of life saving which will save a monster */
export function mlifesaver(mon)
{
    if (((!C.nonliving(mon.data) || C.is_vampshifter(mon)) ? 1 : 0)) {
        let otmp = C.which_armor(mon, C.W_AMUL);

        if (((otmp && (otmp.otyp == C.AMULET_OF_LIFE_SAVING)) ? 1 : 0))
            return otmp;
    }
    return 0;
}

export function lifesaved_monster(mtmp)
{
    let surviver;
    let lifesave = mlifesaver(mtmp);
    if (!lifesave && C.nativeState?.extensionMonsterLifesave?.(mtmp) === true) {
        mtmp.mcanmove = 1;
        mtmp.mfrozen = 0;
        mtmp.mhpmax = Math.max(10, mtmp.mhpmax);
        mtmp.mhp = mtmp.mhpmax;
        return;
    }

    if (lifesave) {
        /* not canseemon; amulets are on the head, so you don't want
         * to show this for a long worm with only a tail visible.
         * Nor do you check invisibility, because glowing and
         * disintegrating amulets are always visible. */
        if (C.cansee(mtmp.mx, mtmp.my)) {
            C.pline("But wait...");
            C.pline("%s medallion begins to glow!", C.s_suffix(C.Monnam(mtmp)));
            C.makeknown(C.AMULET_OF_LIFE_SAVING);
            /* amulet is visible, but monster might not be */
            if (C.canseemon(mtmp)) {
                if (((C.attacktype(mtmp.data, C.AT_EXPL) || C.attacktype(mtmp.data, C.AT_BOOM)) ? 1 : 0))
                    C.pline("%s reconstitutes!", C.Monnam(mtmp));
                else
                    C.pline("%s looks much better!", C.Monnam(mtmp));
            }
            C.pline_The("medallion crumbles to dust!");
        }
        C.m_useup(mtmp, lifesave);
        /* equip replacement amulet, if any, on next move */
        check_gear_next_turn(mtmp);

        (surviver = C.char(!(C.int((C.svm.mvitals[C.monsndx(mtmp.data)].mvflags) & (C.G_GENOD)))));
        (mtmp.mcanmove = 1);
        (mtmp.mfrozen = 0);
        if (((mtmp.mtame && !mtmp.isminion) ? 1 : 0)) {
            C.wary_dog(mtmp, !surviver);
        }
        set_mon_min_mhpmax(mtmp, 10); /* mtmp->mhpmax=max(mtmp->m_lev+1,10) */
        (mtmp.mhp = C.int(mtmp.mhpmax));

        if (!surviver) {
            /* genocided monster can't be life-saved */
            if (C.cansee(mtmp.mx, mtmp.my))
                C.pline("Unfortunately, %s is still genocided...",
                      C.mon_nam(mtmp));
            (mtmp.mhp = C.int(0));
        }
    }
}

/* when a shape-shifted vampire is killed, it reverts to base form instead
   of dying; returns True if mtmp successfully revives, False otherwise;
   "successfully revived" vampire might be killed by a booby trapped door */
export function vamprises(mtmp)
{
    let mndx = C.int(mtmp.cham);

    /*
     * Protection from shape changers protects against this because
     * the vampire will always be in normal form instead of shifted.
     * So there's no need to check for that attribute being active.
     */
    if (((((C.ismnum(mndx) && (mndx != C.monsndx(mtmp.data))) ? 1 : 0) && !(C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)))) ? 1 : 0)) {
        const action = C.stackAlloc(C.BUFSZ);
        /* alternate message phrasing for some monster types */
        let spec_mon = (C.char(((((C.nonliving(mtmp.data) || C.noncorporeal(mtmp.data)) ? 1 : 0) || C.amorphous(mtmp.data)) ? 1 : 0))),
                spec_death = (C.char(((/* disintegrated/digested */
((C.gd.disintegested || C.noncorporeal(mtmp.data)) ? 1 : 0) || C.amorphous(mtmp.data)) ? 1 : 0)));
        let x = C.coordxy(mtmp.mx), y = C.coordxy(mtmp.my);

        /* construct a 'before' argument to pass to pline(); this used
           to construct a dynamic format string but that's overkill */
        C.Snprintf(action, 256, "%s%s %s%s and rises as",
                 (C.Unaware ? "you dream that " : ""),
                 C.x_monnam(mtmp, C.ARTICLE_THE,
                          (spec_mon ? 0 : "seemingly dead"),
                          (C.int((C.SUPPRESS_INVISIBLE) | (C.AUGMENT_IT))), 0),
                 (C.Unaware ? "" : "suddenly "),
                 (spec_death ? "reconstitutes" : "transforms"), 0);
        (mtmp.mcanmove = 1);
        (mtmp.mfrozen = 0);
        set_mon_min_mhpmax(mtmp, 10); /* mtmp->mhpmax=max(m_lev+1,10) */
        (mtmp.mhp = C.int(mtmp.mhpmax));
        /* mtmp==u.ustuck can happen if previously a fog cloud or if
           poly'd hero is hugging a vampire bat */
        if (C.samePtr(mtmp, C.u.ustuck)) {
            if (C.u.uswallow)
                C.expels(mtmp, mtmp.data, 0);
            else
                C.uunstick();
        }

        if (!C.callLocal(newcham, mtmp, C.mons[mndx], C.NO_NC_FLAGS))
            return C.char(!C.DEADMONSTER(mtmp));
        (mtmp.cham = C.coordxy((C.samePtr(mtmp.data, C.mons[mndx]) ? C.NON_PM : mndx)));

        if (C.canspotmon(mtmp)) {
            /* 3.6.0 used a_monnam(mtmp); that was weird if mtmp was
               named: "Dracula suddenly transforms and rises as Dracula";
               3.6.1 used mtmp->data->mname; that ignored hallucination */
            C.pline_mon(mtmp, "%s %s!", C.upstart(action),
                      C.x_monnam(mtmp, C.ARTICLE_A, 0,
                           (C.int((C.int((C.SUPPRESS_NAME) | (C.SUPPRESS_IT))) | (C.SUPPRESS_INVISIBLE))),
                               0));
            (C.gv.vamp_rise_msg = C.char(1));
        }
        /* revived vampire is in normal shape, so can't be amorphous; if on
           a closed door spot, destroy the door and if trapped, blow it up */
        if (C.closed_door(x, y)) {
            const door_smashed = "a door being smashed", door_go_boom = "a door exploding";
            let door = C.levl[x][y];
            let trapped = C.char(((door.doormask & C.D_TRAPPED) != 0)),
                    seeit = C.char(C.cansee(x, y));

            C.set_msg_xy(x, y); /* You()/pline() will reset this */
            if (!seeit)
                C.You_hear("%s.", (trapped ? "an explosion" : door_smashed));
            else if (!C.canspotmon(mtmp))
                C.You_see("%s.", (trapped ? door_go_boom : door_smashed));
            else if (!C.Unaware)
                C.pline_The("door is smashed%s",
                          (trapped ? " and it explodes!" : "."));
            C.set_msg_xy(0, 0); /* in case none of the messages was delivered */

            (door.doormask = C.D_NODOOR);
            C.recalc_block_point(x, y);
            if (trapped) {
                let trap_killed, save_verbose = C.char(C.flags.verbose);

                (C.flags.verbose = C.char(0)); /* suppress mb_trapped() messages
                                        * (that makes the 'seeit' arg moot) */
                (trap_killed = C.char(C.mb_trapped(mtmp, seeit)));
                (C.flags.verbose = C.char(save_verbose));
                /* if the booby trap has killed the monster, mondied() will
                   have been called but no message about its death given yet;
                   mtmp was a vampire so use unconditional "destroyed" */
                if (((((trap_killed && C.canspotmon(mtmp)) ? 1 : 0) && !C.Unaware) ? 1 : 0))
                    C.pline_mon(mtmp, "%s is destroyed!", C.Monnam(mtmp));
            }
        }
        C.newsym(x, y);
        return C.char(1);
    }
    return C.char(0);
}

/* specific combination of x_monnam flags for livelogging; show what was
   actually killed even when unseen or hallucinated to be something else */

/* when a mon has died, maybe record an achievement or issue livelog message;
   moved into separate routine to unclutter mondead() */
export function logdeadmon(mtmp, mndx)
{
    (mndx = C.int(C.int(mndx)));
    let howmany = C.int(C.svm.mvitals[mndx].died);

    if ((((mndx == C.PM_MEDUSA) && (howmany == 1)) ? 1 : 0)) {
        C.record_achievement(C.ACH_MEDU); /* also generates a livelog event */
    } else if (((((C.unique_corpstat(mtmp.data)
        && (((mndx != C.PM_HIGH_CLERIC)
        || !mtmp.mrevived) ? 1 : 0)) ? 1 : 0)
        || ((mtmp.isshk
        && !mtmp.mrevived) ? 1 : 0)) ? 1 : 0)) {
        const shkdetail = C.stackAlloc(C.QBUFSZ);
        let mkilled;
        let herodidit = C.char(!C.svc.context.mon_moving);

        /*
         * livelog event; unique_corpstat() includes the Wizard and
         * any High Priest even though they aren't actually unique.
         *
         * Shopkeeper kills are logged, but only the first time per
         * shopkeeper, since their shared kill counter wouldn't work
         * for this purpose (and it wouldn't account for polymorphed
         * shopkeepers either).
         */
        C.storeChar(C.ptrOffset(shkdetail, 0), 0);
        if (mtmp.isshk) {
            (howmany = C.int(1));
            /* ", the <shoptype> proprietor" needs a trailing comma for
               the alternate phrasing "<shk>, shkdetails, has been killed"
               when hero isn't directly responsible */
            C.Snprintf(shkdetail, 128, ", the %s %s%s",
                     C.shtypes[(C.ESHK(mtmp).shoptype - C.SHOPBASE)].name,
                     /* in case shk name doesn't include Mr or Ms honorific */
                     (mtmp.female ? "proprietrix" : "proprietor"),
                     (herodidit ? "" : ","), 1);
        } else if ((mndx == C.PM_HIGH_CLERIC)) {
            /* the high priest[ess] monster is not unique; we know that
               this is the first death for this particular high priest
               (because of the !mtmp->mrevived test above) */
            (howmany = C.int(1));
        }

        /* killing a unique more than once doesn't get logged every time;
           the Wizard and the Riders can be killed more than once
           "naturally", others require deliberate player action such as
           use of undead turning to revive a corpse or petrification plus
           stone-to-flesh to create and revive a statue */
        if ((((((((((howmany <= 3)
            || (howmany == 5)) ? 1 : 0)
            || (howmany == 10)) ? 1 : 0)
            || (howmany == 25)) ? 1 : 0)
            || ((howmany % 50) == 0)) ? 1 : 0)) { /* 50, 100, 150, 200, 250 */
            const xtra = C.stackAlloc(40); /* space for " (Nth time)" when N > 1 */
            let llevent_type = C.long(C.LL_UMONST);

            /* the first kill of any unique monster is a major event;
               all kills of the Wizard and the Riders are major when
               they're logged but they still don't get logged every time */
            if ((((((howmany == 1) || mtmp.iswiz) ? 1 : 0) || C.is_rider(mtmp.data)) ? 1 : 0))
                (llevent_type = C.long(C.long(C.long(llevent_type) | C.long(C.LL_ACHIEVE))));
            C.storeChar(C.ptrOffset(xtra, 0), 0);
            if ((howmany > 1)) /* "(2nd time)" or "(50th time)" */
                C.Sprintf(xtra, " (%d%s time)", howmany, C.ordin(howmany));

            (mkilled = (C.nonliving(mtmp.data) ? "destroyed" : "killed"));
            /* hero is responsible: "killed <monst>" */
            if (herodidit)
                C.livelog_printf(llevent_type, "%s %s%s%s",
                               mkilled,
                               (     C.x_monnam((mtmp), C.ARTICLE_THE, 0, C.EXACT_NAME, 0)), shkdetail, xtra);
            else /* trap, pet, conflict:  "<monst> has been killed" */
                C.livelog_printf(llevent_type, "%s%s has been %s%s",
                               (     C.x_monnam((mtmp), C.ARTICLE_THE, 0, C.EXACT_NAME, 0)), shkdetail,
                               mkilled, xtra);
        }
    }
}

/* anger all the quest guards on the level */
export function anger_quest_guardians(mtmp)
{
    if (C.samePtr(mtmp.data, C.mons[C.gu.urole.guardnum]))
        setmangry(mtmp, 1);
}

/* monster 'mtmp' has died; maybe life-save, otherwise unshapeshift and
   update vanquished stats and update map */
export function mondead(mtmp)
{
    let mptr;
    let be_sad;
    let mndx;

    /* potential pet message; always clear global flag */
    (be_sad = C.char(C.iflags.sad_feeling));
    (C.iflags.sad_feeling = C.char(0));

    (mtmp.mhp = C.int(0)); /* in case caller hasn't done this */
    lifesaved_monster(mtmp);
    if (!C.DEADMONSTER(mtmp))
        return;

    /* vampire in bat/fog/wolf form reverts to vampire instead of dying */
    if (((C.is_vampshifter(mtmp) && C.callLocal(vamprises, mtmp)) ? 1 : 0))
        return;

    if (be_sad)
        C.You("have a sad feeling for a moment, then it passes.");

    if (C.samePtr(mtmp.data, C.mons[C.PM_STEAM_VORTEX]))
        C.create_gas_cloud(mtmp.mx, mtmp.my, C.int((C.rn2(10, 3104, "mondead")) + (5)), 0); /* harmless */

    /* dead vault guard is actually kept at coordinate <0,0> until
       his temporary corridor to/from the vault has been removed;
       need to do this after life-saving and before m_detach() */
    if (((mtmp.isgd && !C.grddead(mtmp)) ? 1 : 0))
        return;

    (mptr = mtmp.data); /* save this for m_detach() */
    /* restore chameleon, lycanthropes to true form at death */
    if (C.ismnum(mtmp.cham)) {
        C.set_mon_data(mtmp, C.mons[mtmp.cham]);
        (mtmp.cham = C.coordxy(C.NON_PM));
    } else if (C.samePtr(mtmp.data, C.mons[C.PM_WEREJACKAL]))
        C.set_mon_data(mtmp, C.mons[C.PM_HUMAN_WEREJACKAL]);
    else if (C.samePtr(mtmp.data, C.mons[C.PM_WEREWOLF]))
        C.set_mon_data(mtmp, C.mons[C.PM_HUMAN_WEREWOLF]);
    else if (C.samePtr(mtmp.data, C.mons[C.PM_WERERAT]))
        C.set_mon_data(mtmp, C.mons[C.PM_HUMAN_WERERAT]);

    /*
     * svm.mvitals[].died does double duty as total number of dead monsters
     * and as experience factor for the player killing more monsters.
     * this means that a dragon dying by other means reduces the
     * experience the player gets for killing a dragon directly; this
     * is probably not too bad, since the player likely finagled the
     * first dead dragon via ring of conflict or pets, and extinguishing
     * based on only player kills probably opens more avenues of abuse
     * for rings of conflict and such.
     */
    (mndx = C.int(C.monsndx(mtmp.data)));
    if ((C.svm.mvitals[mndx].died < 255))
        C.svm.mvitals[mndx].died++;

    /* if it's a (possibly polymorphed) quest leader, mark him as dead */
    if ((mtmp.m_id == C.svq.quest_status.leader_m_id))
        (C.svq.quest_status.leader_is_dead = 1);

    /* if the mail daemon dies, no more mail delivery.  -3. */
    if ((mndx == C.PM_MAIL_DAEMON))
        (C.svm.mvitals[mndx].mvflags = C.uchar((C.svm.mvitals[mndx].mvflags) | (C.G_GENOD)));

    if ((mtmp.data.mlet == C.S_KOP)) {
        let stway = C.stairway_find_type_dir(0, 0);

        /* Dead Kops may come back. */
        switch (C.rnd(5, 3151, "mondead")) {
        case 1: /* returns near the stairs */
            if (stway) {
                C.makemon(mtmp.data, stway.sx, stway.sy, C.NO_MM_FLAGS);
                break;
            }

            /* FALLTHRU */
        case 2: /* randomly */
            C.makemon(mtmp.data, 0, 0, C.NO_MM_FLAGS);
            break;
        default:
            break;
        }
    }

    /* achievement and/or livelog */
    C.callLocal(logdeadmon, mtmp, mndx);

    if (C.glyph_is_invisible(C.levl[mtmp.mx][mtmp.my].glyph))
        C.unmap_object(mtmp.mx, mtmp.my);

    /* remove 'mtmp' from play; it will stay on the fmon list until end of
       current move, then dmonsfree() will get rid of it */
    m_detach(mtmp, mptr, 1);
    return;
}

/* TRUE if corpse might be dropped, magr may die if mon was swallowed */
export function corpse_chance(mon, magr, /* killer, if swallowed */ was_swallowed)
 /* digestion */
{
    (was_swallowed = C.char(C.boolean(was_swallowed)));
    let mdat = mon.data;
    let i, tmp;

    if (((((!magr && C.gm.mswallower) ? 1 : 0) && C.attacktype(C.gm.mswallower.data, C.AT_ENGL)) ? 1 : 0))
        (magr = C.gm.mswallower), (was_swallowed = C.char(1)); /* for gas spore boom */

    if (((C.samePtr(mdat, C.mons[C.PM_VLAD_THE_IMPALER]) || (mdat.mlet == C.S_LICH)) ? 1 : 0)) {
        if (((C.cansee(mon.mx, mon.my) && !was_swallowed) ? 1 : 0))
            C.pline_mon(mon, "%s body crumbles into dust.",
                      C.s_suffix(C.Monnam(mon)));
        return C.char(0);
    }

    /* Gas spores always explode upon death */
    for ((i = C.int(0)); (i < C.NATTK); i++) {
        if ((mdat.mattk[i].aatyp == C.AT_BOOM)) {
            if (mdat.mattk[i].damn)
                (tmp = C.int(C.d(C.int(mdat.mattk[i].damn), C.int(mdat.mattk[i].damd), 3203, "corpse_chance")));
            else if (mdat.mattk[i].damd)
                (tmp = C.int(C.d(C.int((C.int(mdat.mlevel)) + (1)), C.int(mdat.mattk[i].damd), 3205, "corpse_chance")));
            else
                (tmp = C.int(0));

            if (((was_swallowed && magr) ? 1 : 0)) {
                /* mdef is a gas spore (AT_BOOM) that is exploding inside an
                   engulfer; suppress usual explosion since it's contained */
                if (C.samePtr(magr, C.gy.youmonst)) {
                    C.There("is an explosion in your %s!", C.body_part(C.STOMACH));
                    C.Sprintf(C.svk.killer.name, "%s explosion",
                            C.s_suffix(C.pmname(mdat, C.Mgender(mon))));
                    C.losehp(((C.Half_physical_damage ? C.int(C.int((C.int(C.int((tmp) + (1)))) / (2))) : tmp)), C.svk.killer.name,
                           C.KILLED_BY_AN);
                } else {
                    C.You_hear("an explosion.");
                    (magr.mhp = C.int((magr.mhp) - (tmp)));
                    if (C.DEADMONSTER(magr))
                        mondied(magr);
                    if (C.DEADMONSTER(magr)) { /* maybe lifesaved */
                        if (C.canspotmon(magr))
                            C.pline_mon(magr, "%s rips open!", C.Monnam(magr));
                    } else if (C.canseemon(magr))
                        C.pline_mon(magr, "%s seems to have indigestion.",
                                  C.Monnam(magr));
                }
                return C.char(0);
            }

            C.mon_explodes(mon, mdat.mattk[i]);
            return C.char(0);
        }
    }

    /* must duplicate this below check in xkilled() since it results in
     * creating no objects as well as no corpse
     */
    if ((     (((((C.Is_rogue_level(C.u.uz)
        || !C.svl.level.flags.deathdrops) ? 1 : 0)
        || ((((C.svl.level.flags.graveyard
        && C.is_undead((mdat))) ? 1 : 0)
        && C.rn2(3, 3241, "corpse_chance")) ? 1 : 0)) ? 1 : 0))))
        return C.char(0);

    if (((((((((((((C.bigmonst(mdat)
        || C.samePtr(mdat, C.mons[C.PM_LIZARD])) ? 1 : 0)
        && !mon.mcloned) ? 1 : 0)
        || C.is_golem(mdat)) ? 1 : 0)
        || C.is_mplayer(mdat)) ? 1 : 0)
        || C.is_rider(mdat)) ? 1 : 0)
        || mon.isshk) ? 1 : 0))
        return C.char(1);
    (tmp = C.int((C.int((2) + ((C.int((mdat.geno) & (C.G_FREQ)) < 2))) + C.verysmall(mdat))));
    return C.char(C.boolean(!C.rn2(tmp, 3248, "corpse_chance")));
}

/* drop (perhaps) a cadaver and remove monster */
export function mondied(mdef)
{
    mondead(mdef);
    if (!C.DEADMONSTER(mdef))
        return; /* lifesaved */

    /* this assumes that the dead monster's map coordinates remain accurate */
    if (((corpse_chance(mdef, 0, 0) && ((C.accessible(mdef.mx, mdef.my) || C.is_pool(mdef.mx, mdef.my)) ? 1 : 0)) ? 1 : 0))
        C.callLocal(make_corpse, mdef, C.CORPSTAT_NONE);
}

/* monster disappears, not dies */
export function mongone(mdef)
{
    (mdef.mhp = C.int(0)); /* can skip some inventory bookkeeping */

    /* dead vault guard is actually kept at coordinate <0,0> until
       his temporary corridor to/from the vault has been removed */
    if (((mdef.isgd && !C.grddead(mdef)) ? 1 : 0))
        return;
    /* stuck to you? release */
    unstuck(mdef);
    /* drop special items like the Amulet so that a dismissed Kop or nurse
       can't remove them from the game */
    C.mdrop_special_objs(mdef);
    /* release rest of monster's inventory--it is removed from game */
    C.discard_minvent(mdef, 0);
    m_detach(mdef, mdef.data, 0);
}

/* drop a statue or rock and remove monster */
export function monstone(mdef)
{
    let otmp, obj, oldminvent;
    let x = C.coordxy(mdef.mx), y = C.coordxy(mdef.my);
    let wasinside = C.char(0);

    /* vampshifter reverts to vampire;
       3.6.3: also used to unshift shape-changed sandestin */
    if (!C.callLocal(vamp_stone, mdef))
        return;

    /* we have to make the statue before calling mondead, to be able to
     * put inventory in it, and we have to check for lifesaving before
     * making the statue....
     */
    (mdef.mhp = C.int(0)); /* in case caller hasn't done this */
    lifesaved_monster(mdef);
    if (!C.DEADMONSTER(mdef))
        return;

    (mdef.mtrapped = 0); /* (see m_detach) */

    if ((((C.int(mdef.data.msize) > C.MZ_TINY)
        || !C.rn2(C.int((2) + ((C.int((C.int((mdef.data.geno) & (C.G_FREQ)))) > 2))), 3310, "monstone")) ? 1 : 0)) {
        let corpstatflags = C.uint(C.CORPSTAT_NONE);

        (oldminvent = 0);
        /* some objects may end up outside the statue */
        while (!C.samePtr((obj = mdef.minvent), 0)) {
            C.extract_from_minvent(mdef, obj, 1, 1);
            if (/* invocation tools resist even with 0% resistance */
(((obj.otyp == C.BOULDER) || C.obj_resists(obj, 0, 0)) ? 1 : 0)) {
                if (C.flooreffects(obj, x, y, "fall"))
                    continue;
                C.place_object(obj, x, y);
            } else {
                if (obj.lamplit)
                    C.end_burn(obj, 1);
                (obj.nobj = oldminvent);
                (oldminvent = obj);
            }
        }
        /* defer statue creation until after inventory removal
           so that saved monster traits won't retain any stale
           item-conferred attributes */
        if (mdef.female)
            (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_FEMALE)));
        else if (!C.is_neuter(mdef.data))
            (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_MALE)));
        /* Archeologists should not break unique statues */
        if (C.int((mdef.data.geno) & (C.G_UNIQ)))
            (corpstatflags = C.uint((corpstatflags) | (C.CORPSTAT_HISTORIC)));
        (otmp = C.mkcorpstat(C.STATUE, mdef, mdef.data, x, y, corpstatflags));
        if (C.has_mgivenname(mdef))
            (otmp = C.oname(otmp, C.MGIVENNAME(mdef), C.ONAME_NO_FLAGS));
        while (!C.samePtr((obj = oldminvent), 0)) {
            (oldminvent = obj.nobj);
            (obj.nobj = 0); /* avoid merged-> obfree-> dealloc_obj-> panic */
            C.add_to_container(otmp, obj);
        }
        (otmp.owt = C.uint(C.weight(otmp)));
    } else
        (otmp = C.mksobj_at(C.ROCK, x, y, 1, 0));

    C.stackobj(otmp);
    /* mondead() already does this, but we must do it before the newsym */
    if (C.glyph_is_invisible(C.levl[x][y].glyph))
        C.unmap_object(x, y);
    if (C.cansee(x, y))
        C.newsym(x, y);
    /* we don't currently trap the hero in the statue in this case but we
       could */
    if (C.engulfing_u(mdef))
        (wasinside = C.char(1));
    mondead(mdef);
    if (wasinside) {
        if (C.digests(mdef.data))
            C.You("%s through an opening in the new %s.",
                C.u_locomotion("jump"), C.xname(otmp));
    }
    return;
}

/* another monster has killed the monster mdef */
export function monkilled(mdef, fltxt, how)
{
    (how = C.int(C.int(how)));
    let mptr = mdef.data;

    if (((fltxt && (mdef.wormno ? C.worm_known(mdef) : C.cansee(mdef.mx, mdef.my))) ? 1 : 0))
        C.pline_mon(mdef, "%s is %s%s%s!", C.Monnam(mdef),
              (C.nonliving(mptr) ? "destroyed" : "killed"), (C.loadChar(fltxt) ? " by the " : ""), fltxt);
    else
        /* sad feeling is deferred until after potential life-saving */
        (C.iflags.sad_feeling = C.char((mdef.mtame ? 1 : 0)));

    /* no corpse if digested or disintegrated or flammable golem burnt up;
       no corpse for a paper golem means no scrolls; golems that rust or
       rot completely are described as "falling to pieces" so they do
       leave a corpse (which means staves for wood golem, leather armor for
       leather golem, iron chains for iron golem, not a regular corpse) */
    (C.gd.disintegested = C.char((((((how == C.AD_DGST)
        || (how == -C.AD_RBRE)) ? 1 : 0)
        || (((how == C.AD_FIRE)
        && C.completelyburns(mptr)) ? 1 : 0)) ? 1 : 0)));
    if (C.gd.disintegested)
        mondead(mdef); /* never leaves a corpse */
    else
        mondied(mdef); /* calls mondead() and maybe leaves a corpse */

    if (!C.DEADMONSTER(mdef))
        return; /* life-saved */
    /* extra message if pet golem is completely destroyed;
       if not visible, this will follow "you have a sad feeling" */
    if (mdef.mtame) {
        let rxt = ((((how == C.AD_FIRE)
            && C.completelyburns(mptr)) ? 1 : 0) ? "roast" : ((((how == C.AD_RUST)
            && C.completelyrusts(mptr)) ? 1 : 0) ? "rust" : ((((how == C.AD_DCAY)
            && C.completelyrots(mptr)) ? 1 : 0) ? "rot" : 0)));
        if (rxt)
            C.pline("May %s %s in peace.", C.noit_mon_nam(mdef), rxt);
    }
    C.nativeState?.extensionMonsterKilled?.(mdef,'other');
    return;
}

export function set_ustuck(mtmp)
{
    if (((C.iflags.sanity_check || C.iflags.debug_fuzzer) ? 1 : 0)) {
        if (((mtmp && !C.m_next2u(mtmp)) ? 1 : 0))
            C.impossible("Sticking to %s at distu %d?",
                       C.mon_nam(mtmp), C.mdistu(mtmp));
    }

    (C.disp.botl = C.char(1));
    (C.u.ustuck = mtmp);
    if (!C.u.ustuck) {
        (C.u.uswallow = 0);
        (C.u.uswldtim = C.uint(0));
    }
}

export function unstuck(mtmp)
{
    if (C.samePtr(C.u.ustuck, mtmp)) {
        let ptr = mtmp.data;
        let swallowed = C.uint(C.u.uswallow);

        /* do this first so that docrt()'s botl update is accurate;
           clears u.uswallow as well as setting u.ustuck to Null */
        set_ustuck(0);

        if (swallowed) {
            (C.gm.mswallower = 0);
            (C.u.ux = C.coordxy(mtmp.mx));
            (C.u.uy = C.coordxy(mtmp.my));
            if (((C.Punished && (C.uchain.where != C.OBJ_FLOOR)) ? 1 : 0))
                C.placebc();
            (C.gv.vision_full_recalc = C.char(1));
            C.docrt();
        }

        /* prevent holder/engulfer from immediately re-holding/re-engulfing
           [note: this call to unstuck() might be because u.ustuck has just
           changed shape and doesn't have a holding attack any more, hence
           don't set mspec_used unconditionally] */
        if (((!mtmp.mspec_used
            && ((((C.dmgtype(ptr, C.AD_STCK)
            || C.attacktype(ptr, C.AT_ENGL)) ? 1 : 0)
            || C.attacktype(ptr, C.AT_HUGS)) ? 1 : 0)) ? 1 : 0))
            (mtmp.mspec_used = C.int(C.rnd(2, 3465, "unstuck")));
    }
}

export function killed(mtmp)
{
    C.callLocal(xkilled, mtmp, C.XKILL_GIVEMSG);
}

/* the player has killed the monster mtmp */
export function xkilled(mtmp, xkill_flags)
 /* 1: suppress mesg, 2: suppress corpse, 4: pacifist */
{
    (xkill_flags = C.int(C.int(xkill_flags)));
    let tmp, mndx;
    let x = C.coordxy(mtmp.mx), y = C.coordxy(mtmp.my);
    const museum = C.monLocal(C.cg.zeromonst);
    let mdat;
    let otmp;
    let t;
    let be_sad;
    let wasinside = C.char(C.engulfing_u(mtmp)),
            burycorpse = C.char(0),
            nomsg = C.char((C.int((xkill_flags) & (C.XKILL_NOMSG)) != 0)),
            nocorpse = C.char((C.int((xkill_flags) & (C.XKILL_NOCORPSE)) != 0)),
            noconduct = C.char((C.int((xkill_flags) & (C.XKILL_NOCONDUCT)) != 0));

    /* potential pet message; always clear global flag */
    (be_sad = C.char(C.iflags.sad_feeling));
    (C.iflags.sad_feeling = C.char(0));

    (mtmp.mhp = C.int(0)); /* caller will usually have already done this */
    if (!noconduct) { /* KMH, conduct */
        if (!C.u.uconduct.killer++)
            C.livelog_printf(C.LL_CONDUCT, "killed for the first time");
    }
    if (!nomsg) {
        let namedpet = C.char(((C.has_mgivenname(mtmp) && !C.Hallucination) ? 1 : 0));

        C.You("%s %s!",
            (C.nonliving(mtmp.data) ? "destroy" : "kill"),
            (!(((wasinside
                || C.canspotmon(mtmp)) ? 1 : 0)) ? "it" : (!mtmp.mtame ? C.mon_nam(mtmp) : C.x_monnam(mtmp, (namedpet ? C.ARTICLE_NONE : C.ARTICLE_THE),
                           "poor", (namedpet ? C.SUPPRESS_SADDLE : 0), 0))));
    }

    if (((((mtmp.mtrapped && !C.samePtr((t = C.t_at(x, y)), 0)) ? 1 : 0) && C.is_pit(t.ttyp)) ? 1 : 0)) {
        if (C.sobj_at(C.BOULDER, x, y))
            (nocorpse = C.char(1)); /* Prevent corpses/treasure being created
                              * "on top" of boulder that is about to fall in.
                              * This is out of order, but cannot be helped
                              * unless this whole routine is rearranged. */
        if (C.m_carrying(mtmp, C.BOULDER))
            (burycorpse = C.char(1));
    }

    /* your pet knows who just killed it...watch out */
    if (((mtmp.mtame && !mtmp.isminion) ? 1 : 0))
        (C.EDOG(mtmp).killed_by_u = 1);

    if (/* don't give to mon if missile is going to return to hero */
((/* don't give to mon if missile is going to be destroyed */
((((((wasinside
    && C.gt.thrownobj) ? 1 : 0)
    && !C.samePtr(C.gt.thrownobj, C.uball)) ? 1 : 0)
    && (C.gt.thrownobj.oclass != C.POTION_CLASS)) ? 1 : 0)
    && !C.samePtr(C.gt.thrownobj, C.iflags.returning_missile)) ? 1 : 0)) {
        /* thrown object has killed hero's engulfer; add it to mon's
           inventory now so that it will be placed with mon's other
           stuff prior to lookhere/autopickup when hero is expelled
           below (as a side-effect, this missile has immunity from
           being consumed [for this shot/throw only]) */
        C.mpickobj(mtmp, C.gt.thrownobj);
        /* let throwing code know that missile has been disposed of */
        (C.gt.thrownobj = 0);
    }

    (C.gv.vamp_rise_msg = C.char(0)); /* might get set in mondead(); checked below */
    (C.gd.disintegested = C.char(nocorpse)); /* alternate vamp_rise mesg needed if true */
    /* dispose of monster and make cadaver */
    if (C.gs.stoned)
        monstone(mtmp);
    else
        mondead(mtmp);
    (C.gd.disintegested = C.char(0)); /* reset */

    if (!C.DEADMONSTER(mtmp)) { /* monster lifesaved */
        /* Cannot put the non-visible lifesaving message in
         * lifesaved_monster() since the message appears only when _you_
         * kill it (as opposed to visible lifesaving which always appears).
         */
        (C.gs.stoned = C.char(0));
        if (((!C.cansee(x, y) && !C.gv.vamp_rise_msg) ? 1 : 0))
            C.pline("Maybe not...");
        return;
    }

    if (be_sad)
        C.You("have a sad feeling for a moment, then it passes.");

    (mdat = mtmp.data); /* note: mondead can change mtmp->data */
    (mndx = C.int(C.monsndx(mdat)));

    cleanup: {
    if (C.gs.stoned) {
        (C.gs.stoned = C.char(0));
        break cleanup;
    }

    if (((nocorpse
        || ((((C.Is_rogue_level(C.u.uz)
        || !C.svl.level.flags.deathdrops) ? 1 : 0)
        || ((((C.svl.level.flags.graveyard
        && C.is_undead((mdat))) ? 1 : 0)
        && C.rn2(3, 3574, "xkilled")) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
        break cleanup;

    if (C.samePtr(mdat, C.mons[C.PM_MAIL_DAEMON])) {
        C.stackobj(C.mksobj_at(C.SCR_MAIL, x, y, 0, 0));
    }

    if (((C.accessible(x, y) || C.is_pool(x, y)) ? 1 : 0)) {
        let cadaver;
        let otyp;

        /* illogical but traditional "treasure drop" */
        if (/* no items from cloned monsters */
((/* no extra item from kops--too easy to abuse */
((/* no extra item from swallower or steed */
((((!C.rn2(6, 3587, "xkilled")
    && !(C.int((C.svm.mvitals[mndx].mvflags) & (C.G_NOCORPSE)))) ? 1 : 0)
    && (((x != C.u.ux)
    || (y != C.u.uy)) ? 1 : 0)) ? 1 : 0)
    && (mdat.mlet != C.S_KOP)) ? 1 : 0)
    && !mtmp.mcloned) ? 1 : 0)) {
            (otmp = C.mkobj(C.RANDOM_CLASS, 1));
            /* don't create large objects from small monsters */
            (otyp = C.int(otmp.otyp));
            if ((((((otmp.oclass == C.FOOD_CLASS)
                && !(C.ulong((C.ulong(mdat.mflags2) & C.ulong(C.M2_COLLECT))))) ? 1 : 0)
                && !otmp.oartifact) ? 1 : 0)) {
                /* don't drop newly created permafood from kills, unless
                   the monster collects food; it creates too much nutrition
                   in the late game and encourages grinding in the early
                   game; oartifact check is paranoia and will be redundant
                   until an artifact comestible is added */
                C.delobj(otmp);
            } else if (/* oc_big is also oc_bimanual and oc_bulky */
(((((mdat.msize < C.MZ_HUMAN) && (otyp != C.FIGURINE)) ? 1 : 0) && (((otmp.owt > 30) || C.objects[otyp].oc_big) ? 1 : 0)) ? 1 : 0)) {
                if (otmp.oartifact) /* un-create */
                    C.artifact_exists(otmp, C.safe_oname(otmp), 0,
                                    C.ONAME_NO_FLAGS);
                C.delobj(otmp);
            } else if (!C.flooreffects(otmp, x, y, (nomsg ? "" : "fall"))) {
                C.place_object(otmp, x, y);
                C.stackobj(otmp);
            }
        }
        /* corpse--none if hero was inside the monster */
        if (((!wasinside && corpse_chance(mtmp, 0, 0)) ? 1 : 0)) {
            (C.gz.zombify = C.char(((((((((!C.gt.thrownobj
                && !C.gs.stoned) ? 1 : 0)
                && !C.uwep) ? 1 : 0)
                && zombie_maker(C.gy.youmonst)) ? 1 : 0)
                && (zombie_form(mtmp.data) != C.NON_PM)) ? 1 : 0)));
            (cadaver = C.callLocal(make_corpse, mtmp, (burycorpse ? C.CORPSTAT_BURIED : C.CORPSTAT_NONE)));
            (C.gz.zombify = C.char(0)); /* reset */
            if (((((((((((burycorpse
                && cadaver) ? 1 : 0)
                && C.cansee(x, y)) ? 1 : 0)
                && !mtmp.minvis) ? 1 : 0)
                && (cadaver.where == C.OBJ_BURIED)) ? 1 : 0)
                && !nomsg) ? 1 : 0)) {
                C.pline("%s corpse ends up buried.", C.s_suffix(C.Monnam(mtmp)));
            }
        }
    }

    if (wasinside) {
        /* spoteffects() can end up clearing level of monsters; grab a copy */
        C.copyStruct(museum, mtmp, C.monSize);
        (museum.nmon = 0);
        (museum.minvent = 0);
        (museum.mextra = 0);
        C.spoteffects(1); /* poor man's expels() */
        (mtmp = museum); /* use the reference copy now */
    }
    /* monster is gone, corpse or other object might now be visible */
    C.newsym(x, y);
    }
    /*
     * Punish bad behavior.
     */
    if (/* only applicable if hero is lawful or neutral */
((/* exclude plain "human", which isn't flagged as always hostile;
           it is rare and most likely to occur as the result of resurrecting
           a corpse or animating a statue and usually will be hostile */
((/* exclude role monsters */
((((C.is_human(mdat)
    && ((!C.always_hostile(mdat)
    && (mtmp.malign <= 0)) ? 1 : 0)) ? 1 : 0)
    && (((mndx < C.PM_ARCHEOLOGIST)
    || (mndx > C.PM_WIZARD)) ? 1 : 0)) ? 1 : 0)
    && (mndx != C.PM_HUMAN)) ? 1 : 0)
    && (C.u.ualign.type != C.A_CHAOTIC)) ? 1 : 0)) {
        (C.HTelepat = C.long(C.long(C.long(C.HTelepat) & C.long(~C.INTRINSIC))));
        C.change_luck(-2);
        C.You("murderer!");
        if (((C.Blind && !C.Blind_telepat) ? 1 : 0))
            C.see_monsters(); /* Can't sense monsters any more. */
    }
    if (((((mtmp.mpeaceful && !C.rn2(2, 3664, "xkilled")) ? 1 : 0) || mtmp.mtame) ? 1 : 0))
        C.change_luck(-1);
    if (((C.is_unicorn(mdat) && (C.sgn(C.u.ualign.type) == C.sgn(mdat.maligntyp))) ? 1 : 0)) {
        C.change_luck(-5);
        C.You_feel("guilty...");
    }

    /* give experience points */
    (tmp = C.int(C.experience(mtmp, C.int(C.svm.mvitals[mndx].died))));
    C.more_experienced(tmp, 0);
    C.newexplevel(); /* will decide if you go up */

    /* adjust alignment points */
    if ((mtmp.m_id == C.svq.quest_status.leader_m_id)) { /* REAL BAD! */
        C.adjalign(-(C.int((C.u.ualign.record) + (C.int((C.int(C.ALIGNLIM)) / (2))))));
        (C.u.ugangr = C.int((C.u.ugangr) + (7))); /* instantly become "extremely" angry */
        C.change_luck(-20);
        C.pline("That was %sa bad idea...",
              (C.u.uevent.qcompleted ? "probably " : ""));
        if (!C.svc.context.mon_moving)
            iter_mons(anger_quest_guardians);
    } else if ((mdat.msound == C.MS_NEMESIS)) { /* Real good! */
        if (!C.svq.quest_status.killed_leader)
            C.adjalign(C.int((C.int((C.ALIGNLIM) / (4)))));
    } else if ((mdat.msound == C.MS_GUARDIAN)) { /* Bad */
        C.adjalign(-C.int((C.int((C.ALIGNLIM) / (8)))));
        C.u.ugangr++;
        C.change_luck(-4);
        if (!C.Hallucination)
            C.pline("That was probably a bad idea...");
        else
            C.pline("Whoopsie-daisy!");
    } else if (mtmp.ispriest) {
        C.adjalign((C.p_coaligned(mtmp) ? -2 : 2));
        /* cancel divine protection for killing your priest */
        if (C.p_coaligned(mtmp))
            (C.u.ublessed = C.int(0));
        if ((mdat.maligntyp == C.A_NONE))
            C.adjalign(C.int((C.int((C.ALIGNLIM) / (4))))); /* BIG bonus */
    } else if (mtmp.mtame) {
        C.adjalign(-15); /* bad!! */
        /* your god is mighty displeased... */
        if (!C.Hallucination) {
            C.You_hear("the rumble of distant thunder...");
        } else {
            C.You_hear("the studio audience applaud!");
        }
        if (!C.unique_corpstat(mdat)) {
            let mname = C.char(C.has_mgivenname(mtmp));

            C.livelog_printf(C.LL_KILLEDPET, "murdered %s%s%s faithful %s",
                           (mname ? C.MGIVENNAME(mtmp) : ""),
                           (mname ? ", " : ""),
                           C.uhis(), C.pmname(mdat, C.Mgender(mtmp)));
        }
    } else if (mtmp.mpeaceful)
        C.adjalign(-5);

    /* malign was already adjusted for u.ualign.type and randomization */
    C.adjalign(mtmp.malign);
    C.nativeState?.extensionMonsterKilled?.(mtmp,'hero');

    return;
}

/* changes the monster into a stone monster of the same type
   this should only be called when poly_when_stoned() is true */
export function mon_to_stone(mtmp)
{
    if ((mtmp.data.mlet == C.S_GOLEM)) {
        /* it's a golem, and not a stone golem */
        if (C.canseemon(mtmp))
            C.pline_mon(mtmp, "%s solidifies...", C.Monnam(mtmp));
        if (C.callLocal(newcham, mtmp, C.mons[C.PM_STONE_GOLEM], C.NO_NC_FLAGS)) {
            if (C.canseemon(mtmp))
                C.pline("Now it's %s.", C.an(C.pmname(mtmp.data, C.Mgender(mtmp))));
        } else {
            if (C.canseemon(mtmp))
                C.pline("... and returns to normal.");
        }
    } else
        C.impossible("Can't polystone %s!", C.a_monnam(mtmp));
}

export function vamp_stone(mtmp)
{
    if (C.is_vampshifter(mtmp)) {
        let mndx = C.int(mtmp.cham);
        let x = C.coordxy(mtmp.mx), y = C.coordxy(mtmp.my);

        /* this only happens if shapeshifted */
        if ((((((mndx >= C.LOW_PM) && (mndx != C.monsndx(mtmp.data))) ? 1 : 0) && !(C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)))) ? 1 : 0)) {
            const buf = C.stackAlloc(C.BUFSZ);

            /* construct a format string before transformation */
            C.Sprintf(buf, "The lapidifying %s %s %s",
                    C.x_monnam(mtmp, C.ARTICLE_NONE, 0,
                             (C.int((C.int((C.int((C.SUPPRESS_SADDLE) | (C.SUPPRESS_HALLUCINATION))) | (C.SUPPRESS_INVISIBLE))) | (C.SUPPRESS_IT))), 0),
                    (C.amorphous(mtmp.data) ? "coalesces on the" : (C.is_flyer(mtmp.data) ? "drops to the" : "writhes on the")),
                    C.surface(x, y));
            (mtmp.mcanmove = 1);
            (mtmp.mfrozen = 0);
            set_mon_min_mhpmax(mtmp, 10); /* mtmp->mhpmax=max(m_lev+1,10) */
            (mtmp.mhp = C.int(mtmp.mhpmax));
            /* this can happen if previously a fog cloud */
            if (C.engulfing_u(mtmp))
                C.expels(mtmp, mtmp.data, 0);
            if (((C.amorphous(mtmp.data) && C.closed_door(mtmp.mx, mtmp.my)) ? 1 : 0)) {
                const new_xy = C.coordLocal();

                if (C.enexto(new_xy, mtmp.mx, mtmp.my, C.mons[mndx])) {
                    C.rloc_to(mtmp, new_xy.x, new_xy.y);
                }
            }
            if (C.canspotmon(mtmp)) {
                C.pline_mon(mtmp, "%s!", buf);
                C.display_nhwindow(C.WIN_MESSAGE, 0);
            }
            C.callLocal(newcham, mtmp, C.mons[mndx], C.NO_NC_FLAGS);
            if (C.samePtr(mtmp.data, C.mons[mndx]))
                (mtmp.cham = C.coordxy(C.NON_PM));
            else
                (mtmp.cham = C.coordxy(mndx));
            if (C.canspotmon(mtmp)) {
                C.pline_mon(mtmp,
                      "%s rises from the %s with renewed agility!",
                      C.Amonnam(mtmp), C.surface(mtmp.mx, mtmp.my));
            }
            C.newsym(mtmp.mx, mtmp.my);
            return C.char(0);   /* didn't petrify */
        }
    } else if (((C.ismnum(mtmp.cham) && C.int((C.mons[mtmp.cham].mresists) & (C.MR_STONE))) ? 1 : 0)) {
        /* sandestins are stoning-immune so if hit by stoning damage
           they revert to innate shape rather than become a statue */
        (mtmp.mcanmove = 1);
        (mtmp.mfrozen = 0);
        set_mon_min_mhpmax(mtmp, 10); /* mtmp->mhpmax=max(mtmp->m_lev+1,10) */
        (mtmp.mhp = C.int(mtmp.mhpmax));
        C.callLocal(newcham, mtmp, C.mons[mtmp.cham], C.NC_SHOW_MSG);
        C.newsym(mtmp.mx, mtmp.my);
        return C.char(0);   /* didn't petrify */
    }
    return C.char(1);
}

/* drop monster into "limbo" - that is, migrate to the current level */
export function m_into_limbo(mtmp)
{
    let target_lev = C.coordxy(C.ledger_no(C.u.uz)), xyloc = C.coordxy(C.MIGR_APPROX_XY);

    (mtmp.mstate = C.long(C.long(C.long(mtmp.mstate) | C.long(C.MON_LIMBO))));
    migrate_mon(mtmp, target_lev, xyloc);
}

export function migrate_mon(mtmp, target_lev, /* destination level */ xyloc)
      /* MIGR_xxx flag for location within destination */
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
        unstuck(mtmp);
        C.mdrop_special_objs(mtmp);
    }
    C.migrate_to_level(mtmp, target_lev, xyloc, 0);
}

export function ok_to_obliterate(mtmp)
{
    /*
     * Add checks for monsters that should not be obliterated
     * here (return FALSE).
     */
    if (((((((((((((C.samePtr(mtmp.data, C.mons[C.PM_WIZARD_OF_YENDOR])
        || C.is_rider(mtmp.data)) ? 1 : 0)
        || C.has_emin(mtmp)) ? 1 : 0)
        || C.has_epri(mtmp)) ? 1 : 0)
        || C.has_eshk(mtmp)) ? 1 : 0)
        || C.samePtr(mtmp, C.u.ustuck)) ? 1 : 0)
        || C.samePtr(mtmp, C.u.usteed)) ? 1 : 0))
        return C.char(0);
    return C.char(1);
}

export function elemental_clog(mon)
{
    const msgmv = C.staticCell("elemental_clog.msgmv", "BigInt64");
    let m_lev = C.int(0);
    let mtmp, m1, m2, m3, m4, m5, zm;

    if (C.In_endgame(C.u.uz)) {
        (m1 = (m2 = (m3 = (m4 = (m5 = (zm = 0))))));
        if (((!msgmv.value || (C.long((C.svm.moves - msgmv.value)) > C.long(200n))) ? 1 : 0)) {
            if (((!msgmv.value || C.rn2(2, 3887, "elemental_clog")) ? 1 : 0))
                C.You_feel("besieged.");
            (msgmv.value = C.svm.moves);
        }
        /*
         * m1 an elemental from another plane.
         * m2 an elemental from this plane.
         * m3 the least powerful monst encountered in loop so far.
         * m4 some other non-tame monster.
         * m5 a pet.
         */
        for ((mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon)) {
            if (((C.DEADMONSTER(mtmp) || C.samePtr(mtmp, mon)) ? 1 : 0))
                continue;
            if ((((mtmp.mx == 0) && (mtmp.my == 0)) ? 1 : 0))
                continue;
            if (((C.mon_has_amulet(mtmp) || !ok_to_obliterate(mtmp)) ? 1 : 0))
                continue;
            if ((mtmp.data.mlet == C.S_ELEMENTAL)) {
                if (!C.is_home_elemental(mtmp.data)) {
                    if (!m1)
                        (m1 = mtmp);
                } else {
                    if (!m2)
                        (m2 = mtmp);
                }
            } else {
                if (!mtmp.mtame) {
                    if (((!m_lev || (mtmp.m_lev < m_lev)) ? 1 : 0)) {
                        (m_lev = C.int(mtmp.m_lev));
                        (m3 = mtmp);
                    } else if (!m4) {
                        (m4 = mtmp);
                    }
                } else {
                    if (!m5)
                        (m5 = mtmp);
                    break;
                }
            }
        }
        (mtmp = (m1 ? m1 : (m2 ? m2 : (m3 ? m3 : (m4 ? m4 : (m5 ? m5 : zm))))));
        if (mtmp) {
            let mx = C.int(mtmp.mx), my = C.int(mtmp.my);

            (mtmp.mstate = C.long(C.long(C.long(mtmp.mstate) | C.long(C.MON_OBLITERATE))));
            mongone(mtmp);
            /* places in the code might still reference mtmp->mx, mtmp->my */
            /* mtmp->mx = mtmp->my = 0; */
            C.rloc_to(mon, mx, my);           /* note: mon, not mtmp */

        /* last resort - migrate mon to the next plane */
        } else if (!C.Is_astralevel(C.u.uz)) {
            const dest = C.levelLocal(C.u.uz);
            let target_lev;

            dest.dlevel--;
            (target_lev = C.coordxy(C.ledger_no(dest)));
            (mon.mstate = C.long(C.long(C.long(mon.mstate) | C.long(C.MON_ENDGAME_MIGR))));
            migrate_mon(mon, target_lev, C.MIGR_RANDOM);
        }
    }
}

/* make monster mtmp next to you (if possible);
   might place monst on far side of a wall or boulder */
export function mnexto(mtmp, rlocflags)
{
    (rlocflags = C.uint(C.uint(rlocflags)));
    const mm = C.coordLocal();

    if (C.samePtr(mtmp, C.u.usteed)) {
        /* Keep your steed in sync with you instead */
        (mtmp.mx = C.coordxy(C.u.ux));
        (mtmp.my = C.coordxy(C.u.uy));
        return;
    }

    if (((!C.enexto(mm, C.u.ux, C.u.uy, mtmp.data) || !C.isok(mm.x, mm.y)) ? 1 : 0)) {
        deal_with_overcrowding(mtmp);
        return;
    }
    /* wizard-mode player can choose destination by setting 'montelecontrol'
       option; enexto()'s value for 'mm' will be the default; 'savemm' is
       used to make sure player doesn't choose hero's location and then
       answer 'y' to the 'override invalid spot' prompt */
    if (C.iflags.mon_telecontrol) {
        const savemm = C.coordLocal(mm);

        if (!C.control_mon_tele(mtmp, mm, rlocflags, 0)) {
            mm.x = savemm.x;
            mm.y = savemm.y;
        }
    }

    C.rloc_to_flag(mtmp, mm.x, mm.y, rlocflags);
    return;
}

export function deal_with_overcrowding(mtmp)
{
    if (C.In_endgame(C.u.uz)) {
        if (C.debugcore("mon.c", 1)) { let save_plnmsg = C.int(C.iflags.last_msg); C.pline("overcrowding: elemental_clog on %s", C.m_monnam(mtmp)); (C.iflags.last_msg = C.int(save_plnmsg)); }
        C.callLocal(elemental_clog, mtmp);
    } else {
        if (C.debugcore("mon.c", 1)) { let save_plnmsg = C.int(C.iflags.last_msg); C.pline("overcrowding: sending %s into limbo", C.m_monnam(mtmp)); (C.iflags.last_msg = C.int(save_plnmsg)); }
        m_into_limbo(mtmp);
    }
}

/* like mnexto() but requires destination to be directly accessible */
export function maybe_mnexto(mtmp)
{
    const mm = C.coordLocal();
    let ptr = mtmp.data;
    let diagok = C.char(!C.NODIAG(C.long((C.rawPointer(ptr) - C.rawPointer(C.mons)) / BigInt(C.pmSize))));
    let tryct = C.int(20);

    do {
        if (!C.enexto(mm, C.u.ux, C.u.uy, ptr))
            return;
        if (/* don't move grid bugs diagonally */
((C.couldsee(mm.x, mm.y) && ((((diagok || (mm.x == mtmp.mx)) ? 1 : 0) || (mm.y == mtmp.my)) ? 1 : 0)) ? 1 : 0)) {
            /* [this doesn't honor the 'montelecontrol' option] */
            C.rloc_to(mtmp, mm.x, mm.y);
            return;
        }
    } while ((--tryct > 0));
}

/* mnearto()
 * Put monster near (or at) location if possible.
 * Returns:
 *  2 if another monster was moved out of this one's way;
 *  1 if relocation was successful (without moving another one);
 *  0 otherwise.
 * Note: if already at the target spot, result is 1 rather than 0.
 *
 * Might be called recursively if 'move_other' is True; if so, that argument
 * will be False on the nested call so there won't be any further recursion.
 */
export function mnearto(mtmp, x, y, move_other, /* make sure mtmp gets to x, y! so move m_at(x, y) */ rlocflags)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    (move_other = C.char(C.boolean(move_other)));
    (rlocflags = C.uint(C.uint(rlocflags)));
    let othermon = 0;
    let newx, newy;
    const mm = C.coordLocal();
    let res = C.int(1);

    if ((((((mtmp.mx == x) && (mtmp.my == y)) ? 1 : 0) && C.samePtr(C.m_at(x, y), mtmp)) ? 1 : 0))
        return C.int(res);

    if (((move_other && !C.samePtr((othermon = C.m_at(x, y)), 0)) ? 1 : 0)) {
        /* take othermon off the map; it might end up immediately returning
           but for the moment it is leaving */
        mon_leaving_level(othermon);
        (othermon.mx = C.coordxy((othermon.my = C.coordxy(0)))); /* 'othermon' is not on the map */
        (othermon.mstate = C.long(C.long(C.long(othermon.mstate) | C.long(C.MON_OFFMAP))));
    }

    (newx = C.coordxy(x));
    (newy = C.coordxy(y));
    if (!C.goodpos(newx, newy, mtmp, 0)) {
        /* Actually we have real problems if enexto ever fails.
         * Migrating_mons that need to be placed will cause
         * no end of trouble.
         */
        if (((!C.enexto(mm, newx, newy, mtmp.data) || !C.isok(mm.x, mm.y)) ? 1 : 0)) {
            if (othermon) {
                /* othermon already had its mx, my set to 0 above
                 * and this would shortly cause a sanity check to fail
                 * if we just return 0 here. The caller only possesses
                 * awareness of mtmp, not othermon. */
                deal_with_overcrowding(othermon);
            }
            return C.int(0);
        }
        (newx = C.coordxy(mm.x));
        (newy = C.coordxy(mm.y));
    }
    /* [this doesn't honor the 'montelecontrol' option] */
    C.rloc_to_flag(mtmp, newx, newy, rlocflags);

    if (((move_other && othermon) ? 1 : 0)) {
        (res = C.int(2)); /* moving another monster out of the way */
        /* 'move_other'==FALSE this time; fail rather than recurse */
        if (!C.callLocal(mnearto, othermon, x, y, 0, rlocflags))
            deal_with_overcrowding(othermon);
    }

    return C.int(res);
}

/* shrieker special action: shriek, maybe summon monster, aggravate */
export function m_respond_shrieker(mtmp)
{
    if (!C.Deaf) {
        C.pline("%s shrieks.", C.Monnam(mtmp));
        C.stop_occupation();
    }
    if (!C.rn2(10, 4095, "m_respond_shrieker")) { /* 1/10 chance per shriek to create a monster */
        /* new monster has a 1/13 chance to be a purple worm, random
           otherwise; baby purple worm if adult is too difficult */
        C.makemon((C.rn2(13, 4098, "m_respond_shrieker") ? 0 : C.mons[(C.montoostrong(C.PM_PURPLE_WORM,
                                            C.monmax_difficulty_lev()) ? C.PM_BABY_PURPLE_WORM : C.PM_PURPLE_WORM)]),
                       0, 0, C.NO_MM_FLAGS);
    }
    C.aggravate();
}

/* medusa special action: gaze at hero */
export function m_respond_medusa(mtmp)
{
    let i;

    for ((i = C.int(0)); (i < C.NATTK); i++)
        if ((mtmp.data.mattk[i].aatyp == C.AT_GAZE)) {
            C.gazemu(mtmp, mtmp.data.mattk[i]);
            break;
        }
}

/* monster responds to player action; not the same as a passive attack */
export function m_respond(mtmp)
{
    if ((((mtmp.data.msound == C.MS_SHRIEK) && !C.um_dist(mtmp.mx, mtmp.my, 1)) ? 1 : 0))
        m_respond_shrieker(mtmp);
    if (((C.samePtr(mtmp.data, C.mons[C.PM_MEDUSA]) && C.couldsee(mtmp.mx, mtmp.my)) ? 1 : 0))
        m_respond_medusa(mtmp);
    /* Erinyes will inform surrounding monsters of your crimes */
    if (((((C.samePtr(mtmp.data, C.mons[C.PM_ERINYS]) && !mtmp.mpeaceful) ? 1 : 0) && C.m_canseeu(mtmp)) ? 1 : 0))
        C.aggravate();
}

/* how quest guardians respond when you attack the quest leader */
export function qst_guardians_respond()
{
    let mon;
    let q_guardian = C.mons[C.quest_info(C.MS_GUARDIAN)];
    let got_mad = C.int(0);

    /* guardians will sense this attack even if they can't see it */
    for ((mon = C.fmon); mon; (mon = mon.nmon)) {
        if (C.DEADMONSTER(mon))
            continue;
        if (((C.samePtr(mon.data, q_guardian) && mon.mpeaceful) ? 1 : 0)) {
            (mon.mpeaceful = 0);
            if (C.canseemon(mon))
                ++got_mad;
        }
    }
    if (((got_mad && !C.Hallucination) ? 1 : 0)) {
        let who = q_guardian.pmnames[C.NEUTRAL];

        if ((got_mad > 1))
            (who = C.makeplural(who));
        C.pline_The("%s %s to be angry too...",
                  who, C.vtense(who, "appear"));
    }
}

/* how other peacefuls react when you attack monster */
export function peacefuls_respond(mtmp)
{
    let mon;
    let mndx = C.int(C.monsndx(mtmp.data));

    for ((mon = C.fmon); mon; (mon = mon.nmon)) {
        if (C.DEADMONSTER(mon))
            continue;
        if (C.samePtr(mon, mtmp)) /* the mpeaceful test catches this since mtmp */
            continue;    /* is no longer peaceful, but be explicit...  */

        if (((((((((((!C.mindless(mon.data)
            && mon.mpeaceful) ? 1 : 0)
            && C.couldsee(mon.mx, mon.my)) ? 1 : 0)
            && !mon.msleeping) ? 1 : 0)
            && mon.mcansee) ? 1 : 0)
            && C.m_canseeu(mon)) ? 1 : 0)) {
            const buf = C.stackAlloc(C.BUFSZ);
            let exclaimed = C.char(0), needpunct = C.char(0), alreadyfleeing;

            C.storeChar(C.ptrOffset(buf, 0), 0);
            if (((((C.humanoid(mon.data) || mon.isshk) ? 1 : 0) || mon.ispriest) ? 1 : 0)) {
                if (C.is_watch(mon.data)) {
                    C.verbalize("Halt!  You're under arrest!");
                    C.callLocal(angry_guards, !!C.Deaf);
                } else {
                    if (((!C.Deaf && !C.rn2(5, 4187, "peacefuls_respond")) ? 1 : 0)) {
                        let gasp = C.maybe_gasp(mon);

                        if (gasp) {
                            if (!C.strncmpi(gasp, "gasp", 4)) {
                                C.Sprintf(buf, "%s gasps", C.Monnam(mon));
                                (needpunct = C.char(1));
                            } else {
                                C.Sprintf(buf, "%s exclaims \"%s\"",
                                        C.Monnam(mon), gasp);
                            }
                            (exclaimed = C.char(1));
                        }
                    }
                    /* shopkeepers and temple priests might gasp in
                       surprise, but they won't become angry here;
                       quest leader will only get angry if hero attacks
                       own quest guardians */
                    if (((((mon.isshk
                        || mon.ispriest) ? 1 : 0)
                        || ((C.samePtr(mon.data, C.mons[C.quest_info(C.MS_LEADER)])
                        && !C.samePtr(mtmp.data, C.mons[C.gu.urole.guardnum])) ? 1 : 0)) ? 1 : 0)) {
                        if (exclaimed)
                            C.pline_mon(mon, "%s%s", buf, " then shrugs.");
                        continue;
                    }

                    if (/* don't have quest guardians turn to flee */
(((mon.data.mlevel < C.rn2(10, 4213, "peacefuls_respond")) && !C.samePtr(mon.data, C.mons[C.gu.urole.guardnum])) ? 1 : 0)) {
                        (alreadyfleeing = C.char(((mon.mflee || mon.mfleetim) ? 1 : 0)));
                        C.monflee(mon, C.int((C.rn2(50, 4217, "peacefuls_respond")) + (25)), 1, !exclaimed);
                        if (exclaimed) {
                            if (((C.flags.verbose && !alreadyfleeing) ? 1 : 0)) {
                                C.Strcat(buf, " and then turns to flee.");
                                (needpunct = C.char(0));
                            }
                        } else
                            (exclaimed = C.char(1)); /* got msg from monflee() */
                    }
                    if (C.loadChar(buf))
                        C.pline_mon(mon, "%s%s", buf, (needpunct ? "." : ""));
                    if (mon.mtame) {
                        ; /* mustn't set mpeaceful to 0 as below;
                           * perhaps reduce tameness? */
                    } else {
                        (mon.mpeaceful = 0);
                        (mon.mstrategy = C.ulong(C.ulong(C.ulong(mon.mstrategy) & C.ulong(~C.STRAT_WAITMASK))));
                        C.adjalign(-1);
                        if (!exclaimed)
                            C.pline_mon(mon, "%s gets angry!", C.Monnam(mon));
                    }
                }
            } else if ((((((mon.data.mlet == mtmp.data.mlet)
                && C.big_little_match(mndx, C.monsndx(mon.data))) ? 1 : 0)
                && !C.rn2(3, 4241, "peacefuls_respond")) ? 1 : 0)) {
                if (!C.rn2(4, 4242, "peacefuls_respond")) {
                    C.growl(mon);
                    (exclaimed = C.char((C.iflags.last_msg == C.PLNMSG_GROWL)));
                }
                if (C.rn2(6, 4246, "peacefuls_respond")) {
                    (alreadyfleeing = C.char(((mon.mflee || mon.mfleetim) ? 1 : 0)));
                    C.monflee(mon, C.int((C.rn2(25, 4248, "peacefuls_respond")) + (15)), 1, !exclaimed);
                    if (((exclaimed && !alreadyfleeing) ? 1 : 0))
                        /* word like a separate sentence so that we
                           don't have to poke around inside growl() */
                        C.pline("And then starts to flee.");
                }
            }
        }
    }
}

/* Called whenever the player attacks mtmp; also called in other situations
   where mtmp gets annoyed at the player. Handles mtmp getting annoyed at the
   attack and any ramifications that might have. Useful also in situations
   where mtmp was already hostile; it checks for situations where the player
   shouldn't be attacking and any ramifications /that/ might have. */
export function setmangry(mtmp, via_attack)
{
    (via_attack = C.char(C.boolean(via_attack)));
    if (/* only hypocritical if monster is vulnerable to Elbereth (or
           peaceful--not vulnerable but attacking it is hypocritical) */
((((via_attack && C.sengr_at("Elbereth", C.u.ux, C.u.uy, 1)) ? 1 : 0) && ((C.onscary(C.u.ux, C.u.uy, mtmp) || mtmp.mpeaceful) ? 1 : 0)) ? 1 : 0)) {
        C.You_feel("like a hypocrite.");
        /* AIS: Yes, I know alignment penalties and bonuses aren't balanced
           at the moment. This is about correct relative to other "small"
           penalties; it should be fairly large, as attacking while standing
           on an Elbereth means that you're requesting peace and then
           violating your own request. I know 5 isn't actually large, but
           it's intentionally larger than the 1s and 2s that are normally
           given for this sort of thing. */
        /* reduce to 3 (average) when alignment is already very low */
        C.adjalign(((C.u.ualign.record > 5) ? -5 : -C.rnd(5, 4280, "setmangry")));

        if (!C.Blind)
            C.pline("The engraving beneath you fades.");
        C.del_engr_at(C.u.ux, C.u.uy);
    }

    /* AIS: Should this be in both places, or just in wakeup()? */
    (mtmp.mstrategy = C.ulong(C.ulong(C.ulong(mtmp.mstrategy) & C.ulong(~C.STRAT_WAITMASK))));
    if (!mtmp.mpeaceful)
        return;
    /* [FIXME: this logic seems wrong; peaceful humanoids gasp or exclaim
       when they see you attack a peaceful monster but they just casually
       look the other way when you attack a pet?] */
    if (mtmp.mtame)
        return;
    (mtmp.mpeaceful = 0);
    if (mtmp.ispriest) {
        if (C.p_coaligned(mtmp))
            C.adjalign(-5); /* very bad */
        else
            C.adjalign(2);
    } else
        C.adjalign(-1); /* attacking peaceful monsters is bad */
    if (((((C.humanoid(mtmp.data) || mtmp.isshk) ? 1 : 0) || mtmp.isgd) ? 1 : 0)) {
        if (C.couldsee(mtmp.mx, mtmp.my))
            C.pline_mon(mtmp, "%s gets angry!", C.Monnam(mtmp));
    } else {
        C.growl(mtmp);
    }

    /* attacking your own quest leader will anger his or her guardians */
    if (C.samePtr(mtmp.data, C.mons[C.quest_info(C.MS_LEADER)]))
        qst_guardians_respond();

    /* make other peaceful monsters react */
    if (!C.svc.context.mon_moving)
        C.callLocal(peacefuls_respond, mtmp);
}

/* Indicate via message that a monster has awoken. */
export function wake_msg(mtmp, interesting)
{
    (interesting = C.char(C.boolean(interesting)));
    if (((mtmp.msleeping && C.canseemon(mtmp)) ? 1 : 0)) {
        C.pline_mon(mtmp, "%s wakes up%s%s",
              C.Monnam(mtmp), (interesting ? "!" : "."),
              (C.samePtr(mtmp.data, C.mons[C.PM_FLESH_GOLEM]) ? " It's alive!" : ""));
    }
}

/* wake up a monster, possibly making it angry in the process */
export function wakeup(mtmp, via_attack)
{
    (via_attack = C.char(C.boolean(via_attack)));
    let was_sleeping = C.char(mtmp.msleeping);

    wake_msg(mtmp, via_attack);
    (mtmp.msleeping = 0);
    if ((C.M_AP_TYPE(mtmp) != C.M_AP_NOTHING)) {
        /* mimics come out of hiding, but disguised Wizard doesn't
           have to lose his disguise */
        if ((C.M_AP_TYPE(mtmp) != C.M_AP_MONSTER))
            seemimic(mtmp);
    } else if (((((C.svc.context.forcefight && !C.svc.context.mon_moving) ? 1 : 0) && mtmp.mundetected) ? 1 : 0)) {
        (mtmp.mundetected = 0);
        C.newsym(mtmp.mx, mtmp.my);
    }
    C.finish_meating(mtmp);
    if (via_attack) {
        let was_peaceful = C.char(mtmp.mpeaceful);

        if (was_sleeping)
            C.growl(mtmp);
        setmangry(mtmp, 1);
        if (was_peaceful) {
            if (((mtmp.ispriest && C.loadChar(C.in_rooms(mtmp.mx, mtmp.my, C.TEMPLE))) ? 1 : 0))
                C.ghod_hitsu(mtmp);
            if (((mtmp.isshk && !C.loadChar(C.u.ushops)) ? 1 : 0))
                C.hot_pursuit(mtmp);
        }
    }
}

/* Wake up nearby monsters without angering them. */
export function wake_nearby(petcall)
{
    (petcall = C.char(C.boolean(petcall)));
    wake_nearto_core(C.u.ux, C.u.uy, Math.imul(C.u.ulevel, 20), petcall);
}

/* Wake up monsters near some particular location. */
export function wake_nearto_core(x, y, distance, petcall)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    (distance = C.int(C.int(distance)));
    (petcall = C.char(C.boolean(petcall)));
    let mtmp;

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon)) {
        if (C.DEADMONSTER(mtmp))
            continue;
        if ((((distance == 0) || (C.dist2(mtmp.mx, mtmp.my, x, y) < distance)) ? 1 : 0)) {
            /* sleep for N turns uses mtmp->mfrozen, but so does paralysis
               so we leave mfrozen monsters alone */
            wake_msg(mtmp, 0);
            (mtmp.msleeping = 0); /* wake indeterminate sleep */
            if (!(C.int((mtmp.data.geno) & (C.G_UNIQ))))
                (mtmp.mstrategy = C.ulong(C.ulong(C.ulong(mtmp.mstrategy) & C.ulong(~C.STRAT_WAITMASK)))); /* wake 'meditation' */
            if (((C.svc.context.mon_moving || !petcall) ? 1 : 0))
                continue;
            if (mtmp.mtame) {
                if (!mtmp.isminion)
                    (C.EDOG(mtmp).whistletime = C.svm.moves);
                /* Fix up a pet who is stuck "fleeing" its master */
                C.mon_track_clear(mtmp);
            }
        }
    }
    C.disturb_buried_zombies(x, y);
}

export function wake_nearto(x, y, distance)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    (distance = C.int(C.int(distance)));
    wake_nearto_core(x, y, distance, 0);
}

/* NOTE: we must check for mimicry before calling this routine */
export function seemimic(mtmp)
{
    let is_blocker_appear = (C.char(C.is_lightblocker_mappear(mtmp)));

    if (C.has_mcorpsenm(mtmp))
        C.freemcorpsenm(mtmp);

    (mtmp.m_ap_type = C.uchar(C.M_AP_NOTHING));
    (mtmp.mappearance = C.uint(0));

    /*
     *  Discovered mimics don't block light.
     */
    if (((is_blocker_appear && !C.does_block(mtmp.mx, mtmp.my, C.levl[mtmp.mx][mtmp.my])) ? 1 : 0))
        C.unblock_point(mtmp.mx, mtmp.my);

    C.newsym(mtmp.mx, mtmp.my);
}

/* [taken out of rescham() in order to be shared by restore_cham()] */
export function normal_shape(mon)
{
    let mcham = C.int(C.int(mon.cham));

    if (C.ismnum(mcham)) {
        let mcan = C.uint(mon.mcan);

        C.callLocal(newcham, mon, C.mons[mcham], C.NC_SHOW_MSG);
        if (C.DEADMONSTER(mon)) return;
        (mon.cham = C.coordxy(C.NON_PM));
        /* newcham() may uncancel a polymorphing monster; override that */
        if (mcan)
            (mon.mcan = 1);
        C.newsym(mon.mx, mon.my);
    }
    if (((C.is_were(mon.data) && (mon.data.mlet != C.S_HUMAN)) ? 1 : 0)) {
        C.new_were(mon);
    }
    if ((C.M_AP_TYPE(mon) != C.M_AP_NOTHING)) {
        /* this used to include a cansee() check but Protection_from_
           _shape_changers shouldn't be trumped by being unseen */
        if (!mon.meating) {
            /* make revealed mimic fall asleep in lieu of shape change */
            if ((C.M_AP_TYPE(mon) != C.M_AP_MONSTER))
                (mon.msleeping = 1);
            seemimic(mon);
        } else {
            /* quickmimic: pet is midst of eating a mimic corpse;
               this terminates the meal early */
            C.finish_meating(mon);
        }
    }
}

/* freed by freedynamicdata() when game ends; doesn't need to be struct g */
export const itermonarr_initial = 0;
export const itermonsiz_initial = 0; /* size in 'monst *' pointers */

/* manage itermonarr; it used to be allocated and freed every time the
   monster movement loop ran; now, keep it around most of the time */
export function alloc_itermonarr(count)
{
    (count = C.uint(C.uint(count)));
    /* if count is 0 or bigger than itermonsiz or much smaller than
       itermonsiz, release itermonarr (and reset itermonsiz to 0) */
    if (((((!count || (count > C.itermonsiz)) ? 1 : 0) || (C.uint((count) + (40)) < C.itermonsiz)) ? 1 : 0)) {
        if (C.itermonarr)
            C.free( C.itermonarr), (C.itermonarr = 0);
        (C.itermonsiz = C.uint(0));
    }
    /* when count is more than itermonsiz (including when that just
       got reset to 0), allocate a new instance of itermonarr;
       implies that count is greater than 0 */
    if ((count > C.itermonsiz)) {
        /* overallocate to reduce free/alloc-again thrashing when the
           number of monsters varies from turn to turn */
        (C.itermonsiz = C.uint(C.uint((count) + (20))));
        (C.itermonarr = C.alloc(
                                        C.ulong((C.ulong(C.itermonsiz) * C.ulong(C.pointerSize)))));
    }
}

/* Iterate all monsters on the level, even dead or off-map ones, calling
   bfunc() for each monster.  If bfunc() returns TRUE, stop iterating.
   If the game ends during the call to bfunc(), then freedynamicdata()
   will free 'itermonarr'.

   Safe for list deletions and insertions, and guarantees calling bfunc()
   once per monster in fmon unless it returns TRUE (or game ends). */
export function iter_mons_safe(bfunc)
{
    let mtmp;
    let i, nmons;

    for ((nmons = C.uint(0)), (mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon))
        nmons++;

    /* make sure itermonarr[] is big enough to hold nmons entries */
    alloc_itermonarr(nmons);

    if (nmons) {
        for ((i = C.uint(0)), (mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon))
            (C.itermonarr[i++] = mtmp);

        for ((i = C.uint(0)); (i < nmons); i++) {
            (mtmp = C.itermonarr[i]);
            if (C.invokeMonBool(bfunc, mtmp))
                break;
        }
    }
    return;
}

/* iterate all living monsters on current level, calling vfunc for each. */
export function iter_mons(vfunc)
{
    let mtmp, mtmp2;

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp2)) {
        (mtmp2 = mtmp.nmon);
        if (((C.DEADMONSTER(mtmp) || C.mon_offmap(mtmp)) ? 1 : 0))
            continue;
        C.invokeMonVoid(vfunc, mtmp);
    }
    return;
}

/* iterate all living monsters on current level, calling bfunc for each.
   if bfunc returns TRUE, stop and return that monster. */
export function get_iter_mons(bfunc)
{
    let mtmp, mtmp2;

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp2)) {
        (mtmp2 = mtmp.nmon);
        if (((C.DEADMONSTER(mtmp) || C.mon_offmap(mtmp)) ? 1 : 0))
            continue;
        if (C.invokeMonBool(bfunc, mtmp))
            break;
    }
    return mtmp;
}

/* iterate all living monsters on current level, calling bfunc for each,
   passing x,y to the function.
   if bfunc returns TRUE, stop and return that monster. */
export function get_iter_mons_xy(bfunc, x, y)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    let mtmp, mtmp2;

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp2)) {
        (mtmp2 = mtmp.nmon);
        if (((C.DEADMONSTER(mtmp) || C.mon_offmap(mtmp)) ? 1 : 0))
            continue;
        if (C.invokeMonBoolXY(bfunc, mtmp, x, y))
            break;
    }
    return mtmp;
}

/* Heal the given monster by amt hitpoints, unless it is somehow prevented
   from healing. "overheal" is the maximum amount by which the max HP will
   increase to allow for the healing (the resulting HP caps at max HP +
   overheal, and the max HP stays the some unless it needs to increase to
   accommodate the new HP). Overhealing the player is not currently
   implemented by this method.

   This function should only be used for situations which are conceptually
   heals, rather than other situations where a monster's HP is set, so that
   "prevent healing" effects work correctly. In particular, it should not
   be used for cases where a monster's HP is restored upon revival, or when
   a monster is created. It also shouldn't be used for lifesaving, which
   overrides "cannot heal" effects.

   amt and overheal must not be negative (0 is allowed, and a very common
   amount for overheal). Returns the number of hitpoints healed. */
export function healmon(mtmp, amt, overheal)
{
    (amt = C.int(C.int(amt)));
    (overheal = C.int(C.int(overheal)));
    if (C.samePtr(mtmp, C.gy.youmonst)) {
        let oldhp = C.int((C.Upolyd ? C.u.mh : C.u.uhp));
        C.healup(amt, 0, 0, 0);
        return C.int(C.int(((C.Upolyd ? C.u.mh : C.u.uhp)) - (oldhp)));
    } else {
        let oldhp = C.int(mtmp.mhp);
        if ((C.int((mtmp.mhp) + (amt)) > C.int((mtmp.mhpmax) + (overheal)))) {
            (mtmp.mhpmax = C.int((mtmp.mhpmax) + (overheal)));
            (mtmp.mhp = C.int(mtmp.mhpmax));
        } else {
            (mtmp.mhp = C.int((mtmp.mhp) + (amt)));
            if ((mtmp.mhp > mtmp.mhpmax))
                (mtmp.mhpmax = C.int(mtmp.mhp));
        }
        return C.int(C.int((mtmp.mhp) - (oldhp)));
    }
}

/* force all chameleons and mimics to become themselves and werecreatures
   to revert to human form; called when Protection_from_shape_changers gets
   activated via wearing or eating ring or via #wizintrinsic */
export function rescham()
{
    iter_mons(normal_shape);
}

export function m_restartcham(mtmp)
{
    if (!mtmp.mcan)
        (mtmp.cham = C.coordxy(pm_to_cham(C.monsndx(mtmp.data))));
    if ((((mtmp.data.mlet == C.S_MIMIC) && mtmp.msleeping) ? 1 : 0)) {
        C.set_mimic_sym(mtmp);
        C.newsym(mtmp.mx, mtmp.my);
    }
}

/* let chameleons change and mimics hide again; called when taking off
   ring of protection from shape changers */
export function restartcham()
{
    iter_mons(m_restartcham);
}

/* called when restoring a monster from a saved level; protection
   against shape-changing might be different now than it was at the
   time the level was saved. */
export function restore_cham(mon)
{
    if (((C.Protection_from_shape_changers || mon.mcan) ? 1 : 0)) {
        /* force chameleon or mimic to revert to its natural shape */
        normal_shape(mon);
    } else if ((mon.cham == C.NON_PM)) {
        /* chameleon doesn't change shape here, just gets allowed to do so */
        (mon.cham = C.coordxy(pm_to_cham(C.monsndx(mon.data))));
    }
}

/* unwatched hiders may hide again; if so, returns True */
export function restrap(mtmp)
{
    let t;

    if (/* won't hide when adjacent to hero */
((/* can't hide on ceiling if there isn't one */
((/* can't hide while trapped except in pits */
((((((((((mtmp.mcan
    || C.M_AP_TYPE(mtmp)) ? 1 : 0)
    || C.cansee(mtmp.mx, mtmp.my)) ? 1 : 0)
    || C.rn2(3, 4667, "restrap")) ? 1 : 0)
    || C.samePtr(mtmp, C.u.ustuck)) ? 1 : 0)
    || ((((mtmp.mtrapped
    && !C.samePtr((t = C.t_at(mtmp.mx, mtmp.my)), 0)) ? 1 : 0)
    && !C.is_pit(t.ttyp)) ? 1 : 0)) ? 1 : 0)
    || ((C.ceiling_hider(mtmp.data)
    && !C.has_ceiling(C.u.uz)) ? 1 : 0)) ? 1 : 0)
    || ((C.sensemon(mtmp)
    && C.m_next2u(mtmp)) ? 1 : 0)) ? 1 : 0))
        return C.char(0);

    if ((mtmp.data.mlet == C.S_MIMIC)) {
        if (((mtmp.msleeping || mtmp.mfrozen) ? 1 : 0)) {
        /*
         * The mimic needs to be awake to disguise itself
         * as something else.
         */
            return C.char(0);
        }
        C.set_mimic_sym(mtmp);
        return C.char(1);
    } else if ((terrainAt(C, mtmp.mx, mtmp.my) == C.ROOM)) {
        (mtmp.mundetected = 1);
        return C.char(1);
    }

    return C.char(0);
}

/* reveal a hiding monster at x,y, either under nonexistent object,
   or an eel out of water. */
export function maybe_unhide_at(x, y)
{
    (x = C.coordxy(C.coordxy(x)));
    (y = C.coordxy(C.coordxy(y)));
    let mtmp;
    let undetected = C.char(0), trapped = C.char(0);

    if (!C.samePtr((mtmp = C.m_at(x, y)), 0)) {
        (undetected = C.char(mtmp.mundetected));
        (trapped = C.char(mtmp.mtrapped));
    } else if (C.u_at(x, y)) {
        (mtmp = C.gy.youmonst);
        (undetected = C.char(C.u.uundetected));
        (trapped = C.char(C.u.utrap));
    } else {
        return;
    }

    if (((undetected
        && ((((C.hides_under(mtmp.data)
        && ((((!C.OBJ_AT(x, y)
        || trapped) ? 1 : 0)
        || !C.can_hide_under_obj(C.svl.level.objects[x][y])) ? 1 : 0)) ? 1 : 0)
        || (((mtmp.data.mlet == C.S_EEL)
        && !C.is_pool(x, y)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
        hideunder(mtmp);
}

/* monster/hero tries to hide under something at the current location;
   if used by monster creation, should only happen during level
   creation, otherwise there will be message sequencing issues */
export function hideunder(mtmp)
{
    let t;
    let otmp;
    let seenmon = 0, seenobj = 0, locomo = 0;
    let seeit = C.int((C.gi.in_mklev ? 0 : C.canseemon(mtmp)));
    let oldundetctd, undetected = C.char(0), is_u = (C.char(C.samePtr(mtmp, C.gy.youmonst)));
    let x = C.coordxy((is_u ? C.u.ux : mtmp.mx)), y = C.coordxy((is_u ? C.u.uy : mtmp.my));

    if (C.samePtr(mtmp, C.u.ustuck)) {
        ; /* undetected==FALSE; can't hide if holding you or held by you */
    } else if ((((is_u ? C.u.utrap : mtmp.mtrapped) || ((!C.samePtr((t = C.t_at(x, y)), 0) && !C.is_pit(t.ttyp)) ? 1 : 0)) ? 1 : 0)) {
        ; /* undetected==FALSE; can't hide while trapped or on/in/under
             any non-pit trap when not trapped */
    } else if ((mtmp.data.mlet == C.S_EEL)) {
        /* aquatic creatures only hide under water, not under objects;
           they don't do so on the Plane of Water or when hero is also
           under water unless some obstacle blocks line-of-sight */
        (undetected = C.char(((((C.is_pool(x, y) && !C.Is_waterlevel(C.u.uz)) ? 1 : 0) && ((!C.Underwater || !C.couldsee(x, y)) ? 1 : 0)) ? 1 : 0)));
        if (seeit) {
            (seenobj = "the water");
            (locomo = "dive");
        }
    } else if (/* aquatic creatures don't reach here; other swimmers
                  shouldn't hide beneath underwater objects */
((/* pets won't hide under a cursed item or an item of any BUC
                  state that shares a pile with one or more cursed items */
((/* most things can be hidden under, but not all */
((/* hider-underers only hide under objects */
((C.hides_under(mtmp.data)
    && !C.samePtr((otmp = C.svl.level.objects[x][y]), 0)) ? 1 : 0)
    && C.can_hide_under_obj(otmp)) ? 1 : 0)
    && ((!mtmp.mtame
    || !C.cursed_object_at(x, y)) ? 1 : 0)) ? 1 : 0)
    && !C.is_pool_or_lava(x, y)) ? 1 : 0)) {
        if (seeit) /*&& (!is_pool(x, y) || (Underwater && distu(x, y) <= 2))*/
            (seenobj = C.ansimpleoname(otmp));
        /* most monsters won't hide under a cockatrice corpse but they
           can hide under a pile containing more than just such corpses */
        if ((is_u ? !C.Stone_resistance : !C.resists_ston(mtmp)))
            while (((((otmp && (otmp.otyp == C.CORPSE)) ? 1 : 0) && C.touch_petrifies(C.mons[otmp.corpsenm])) ? 1 : 0))
                (otmp = otmp.nexthere);
        if (otmp)
            (undetected = C.char(1));
    }

    if (is_u) {
        (oldundetctd = C.char((C.u.uundetected != 0)));
        (C.u.uundetected = (undetected ? 1 : 0));

    } else {
        if (seeit)
            (seenmon = C.y_monnam(mtmp));
        (oldundetctd = C.char((mtmp.mundetected != 0)));
        (mtmp.mundetected = (undetected ? 1 : 0));
        /* the "you see" message won't be shown for monster hiding during
           level creation because 'seeit' will be 0 so 'seenmon' and 'seenobj'
           will be Null */
        if (((((undetected && seenmon) ? 1 : 0) && seenobj) ? 1 : 0)) {
            if (!locomo)
                (locomo = C.locomotion(mtmp.data, "hide"));
            C.set_msg_xy(mtmp.mx, mtmp.my); /* pline() will reset this */
            C.You_see("%s %s under %s.", seenmon, locomo, seenobj);
            (C.iflags.last_msg = C.int(C.PLNMSG_HIDE_UNDER));
            (C.gl.last_hider = C.uint(mtmp.m_id));
        }
    }
    if ((undetected != oldundetctd))
        C.newsym(x, y);
    return C.char(undetected);
}

/* called when returning to a previously visited level */
export function hide_monst(mon)
{
    let hider_under = C.char(((C.hides_under(mon.data) || (mon.data.mlet == C.S_EEL)) ? 1 : 0));

    if (((((C.is_hider(mon.data) || hider_under) ? 1 : 0) && !(((mon.mundetected || C.M_AP_TYPE(mon)) ? 1 : 0))) ? 1 : 0)) {
        let x = C.coordxy(mon.mx), y = C.coordxy(mon.my);
        let save_viz = C.char(C.gv.viz_array[y][x]);

        /* override vision, forcing hero to be unable to see monster's spot */
        (C.gv.viz_array[y][x] = C.uchar((C.gv.viz_array[y][x]) & (~(C.int((C.IN_SIGHT) | (C.COULD_SEE))))));
        if (C.is_hider(mon.data))
            restrap(mon);
        /* try again if mimic missed its 1/3 chance to hide */
        if ((((mon.data.mlet == C.S_MIMIC) && !C.M_AP_TYPE(mon)) ? 1 : 0))
            restrap(mon);
        (C.gv.viz_array[y][x] = C.uchar(save_viz));
        if (hider_under)
            hideunder(mon);
    }
}

export function mon_animal_list(construct)
{
    (construct = C.char(C.boolean(construct)));
    if (construct) {
        const animal_temp = C.shortArrayLocal(C.SPECIAL_PM);
        let i, n;

        /* if (animal_list) impossible("animal_list already exists"); */

        for ((n = C.int(0)), (i = C.int(C.LOW_PM)); (i < C.SPECIAL_PM); i++)
            if (C.is_animal(C.mons[i]))
                (animal_temp[n++] = C.coordxy(i));
        /* if (n == 0) animal_temp[n++] = NON_PM; */

        (C.ga.animal_list = C.alloc(Math.imul(n, 2)));
        C.memcpy( C.ga.animal_list,
                       animal_temp,
                      Math.imul(n, 2));
        (C.ga.animal_list_count = C.int(n));
    } else { /* release */
        if (C.ga.animal_list)
            C.free( C.ga.animal_list), (C.ga.animal_list = 0);
        (C.ga.animal_list_count = C.int(0));
    }
}

export function pick_animal()
{
    let res;

    if (!C.ga.animal_list)
        C.callLocal(mon_animal_list, 1);
    C.assert(!C.samePtr(C.ga.animal_list, 0), 6);
    (res = C.int(C.ga.animal_list[C.rn2(C.ga.animal_list_count, 4862, "pick_animal")]));
    /* rogue level should use monsters represented by uppercase letters
       only, but since chameleons aren't generated there (not uppercase!)
       we don't perform a lot of retries */
    if (((C.Is_rogue_level(C.u.uz) && !C.isupper(C.monsym(C.mons[res]))) ? 1 : 0))
        (res = C.int(C.ga.animal_list[C.rn2(C.ga.animal_list_count, 4867, "pick_animal")]));
    return C.int(res);
}

export function decide_to_shapeshift(mon)
{
    let ptr = 0;
    let mndx;
    let was_female = C.uint(mon.female);
    let dochng = C.char(0);

    if (!C.is_vampshifter(mon)) {
        /* regular shapeshifter; 'ptr' is Null */
        if (((!mon.mspec_used && !C.rn2(6, 4881, "decide_to_shapeshift")) ? 1 : 0)) {
            (dochng = C.char(1));
            (mon.mspec_used = C.int(C.int((3) + (C.rn2(10, 4883, "decide_to_shapeshift")))));
        }
    } else if (!(C.ulong((C.ulong(mon.mstrategy) & C.ulong(C.STRAT_WAITFORU))))) {
        /* The vampire has to be in good health (mhp) to maintain
         * its shifted form.
         *
         * If we're shifted and getting low on hp, maybe shift back, or
         * if we're a fog cloud at full hp, maybe pick a different shape.
         * If we're not already shifted and in good health, maybe shift.
         */
        if ((mon.data.mlet != C.S_VAMPIRE)) {
            if ((((((mon.mhp <= C.int((C.int((mon.mhpmax) + (5))) / (6)))
                && C.rn2(4, 4894, "decide_to_shapeshift")) ? 1 : 0)
                && C.ismnum(mon.cham)) ? 1 : 0)) {
                (ptr = C.mons[mon.cham]);
                (dochng = C.char(1));
            } else if (((((((C.samePtr(mon.data, C.mons[C.PM_FOG_CLOUD])
                && (mon.mhp == mon.mhpmax)) ? 1 : 0)
                && !C.rn2(4, 4899, "decide_to_shapeshift")) ? 1 : 0)
                && ((!C.canseemon(mon)
                || (C.mdistu(mon) > Math.imul(C.BOLT_LIM, C.BOLT_LIM))) ? 1 : 0)) ? 1 : 0)) {
                /* if a fog cloud, maybe change to wolf or vampire bat;
                   those are more likely to take damage--at least when
                   tame--and then switch back to vampire; they'll also
                   switch to fog cloud if they encounter a closed door */
                (mndx = C.int(pickvampshape(mon)));
                if (C.ismnum(mndx)) {
                    (ptr = C.mons[mndx]);
                    (dochng = C.char(!C.samePtr(ptr, mon.data)));
                }
            }
            if (((((dochng && C.amorphous(mon.data)) ? 1 : 0) && C.closed_door(mon.mx, mon.my)) ? 1 : 0)) {
                const new_xy = C.coordLocal();

                if (C.enexto(new_xy, mon.mx, mon.my, ptr)) {
                    C.rloc_to(mon, new_xy.x, new_xy.y);
                }
            }
        } else {
            if ((((((mon.mhp >= C.int((Math.imul(9, mon.mhpmax)) / (10)))
                && !C.rn2(6, 4921, "decide_to_shapeshift")) ? 1 : 0)
                && ((!C.canseemon(mon)
                || (C.mdistu(mon) > Math.imul(C.BOLT_LIM, C.BOLT_LIM))) ? 1 : 0)) ? 1 : 0))
                (dochng = C.char(1)); /* 'ptr' stays Null */
        }
    }
    if (dochng) {
        if (C.callLocal(newcham, mon, ptr, C.NC_SHOW_MSG)) {
            /* for vampshift, override the 10% chance for sex change
               (by forcing original gender in case that occurred) */
            if (C.is_vampshifter(mon)) {
                (ptr = mon.data);
                if (((((!C.is_male(ptr) && !C.is_female(ptr)) ? 1 : 0) && !C.is_neuter(ptr)) ? 1 : 0))
                    (mon.female = was_female);
            }
        }
    }
}

export function pickvampshape(mon)
{
    let mndx = C.int(mon.cham), wolfchance = C.int(10);
    /* avoid picking monsters with lowercase display symbols ('d' for wolf
       and 'v' for fog cloud) on rogue level*/
    let uppercase_only = C.char(C.Is_rogue_level(C.u.uz));

    switch (mndx) {
    case C.PM_VLAD_THE_IMPALER:
        /* ensure Vlad can keep carrying the Candelabrum */
        if (C.mon_has_special(mon))
            break; /* leave mndx as is */
        (wolfchance = C.int(3));

    /*FALLTHRU*/
    case C.PM_VAMPIRE_LEADER: /* vampire lord or Vlad can become wolf */
        if (/* don't pick a walking form if that would lead to immediate
               drowning or immolation and reversion to vampire form */
((((!C.rn2(wolfchance, 4957, "pickvampshape") && !uppercase_only) ? 1 : 0) && !C.is_pool_or_lava(mon.mx, mon.my)) ? 1 : 0)) {
            (mndx = C.int(C.PM_WOLF));
            break;
        }

    /*FALLTHRU*/
    case C.PM_VAMPIRE: /* any vampire can become fog or bat */
        (mndx = C.int((((!C.rn2(4, 4967, "pickvampshape") && !uppercase_only) ? 1 : 0) ? C.PM_FOG_CLOUD : C.PM_VAMPIRE_BAT)));
        break;
    }

    /* return to base form if chosen poly target has been genocided
       or randomly if already in an alternate form (to prevent always
       switching back and forth between bat and fog) */
    if ((((C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)) != 0)
        || ((!C.samePtr(mon.data, C.mons[mon.cham])
        && !C.rn2(4, 4975, "pickvampshape")) ? 1 : 0)) ? 1 : 0))
        return C.int(mon.cham);

    return C.int(mndx);
}

/* nonshapechangers who warrant special polymorph handling */
export function isspecmon(mon)
{
    return C.char(((((((mon.isshk || mon.ispriest) ? 1 : 0) || mon.isgd) ? 1 : 0) || (mon.m_id == C.svq.quest_status.leader_m_id)) ? 1 : 0));
}

/* restrict certain special monsters (shopkeepers, aligned priests,
   vault guards) to forms that allow them to behave sensibly (catching
   gold, speaking?) so that they don't need too much extra code */
export function validspecmon(mon, mndx)
{
    (mndx = C.int(C.int(mndx)));
    if ((mndx == C.NON_PM))
        return C.char(1); /* caller wants random */

    if (!accept_newcham_form(mon, mndx))
        return C.char(0); /* geno'd or !polyok */

    if (isspecmon(mon)) {
        let ptr = C.mons[mndx];

        /* reject notake because object manipulation is expected
           and nohead because speech capability is expected */
        if (((C.notake(ptr) || !C.has_head(ptr)) ? 1 : 0))
            return C.char(0);
        /* [should we check ptr->msound here too?] */
    }
    return C.char(1); /* potential new form is ok */
}

/* used for hero polyself handling */
export function valid_vampshiftform(base, form)
{
    (base = C.int(C.int(base)));
    (form = C.int(C.int(form)));
    if ((((base >= C.LOW_PM) && C.is_vampire(C.mons[base])) ? 1 : 0)) {
        if ((((((form == C.PM_VAMPIRE_BAT)
            || (form == C.PM_FOG_CLOUD)) ? 1 : 0)
            || (((form == C.PM_WOLF)
            && (base != C.PM_VAMPIRE)) ? 1 : 0)) ? 1 : 0))
            return C.char(1);
    }
    return C.char(0);
}

/* prevent wizard mode user from specifying invalid vampshifter shape
   when using monpolycontrol to assign a new form to a vampshifter */
export function validvamp(mon, mndx_p, monclass)
{
    (monclass = C.int(C.int(monclass)));
    /* simplify caller's usage */
    if (!C.is_vampshifter(mon))
        return C.char(validspecmon(mon, mndx_p.value));

    if ((((mon.cham == C.PM_VLAD_THE_IMPALER) && C.mon_has_special(mon)) ? 1 : 0)) {
        /* Vlad with Candelabrum; override choice, then accept it */
        (mndx_p.value = C.int(C.PM_VLAD_THE_IMPALER));
        return C.char(1);
    }
    if (((C.ismnum(mndx_p.value) && C.is_shapeshifter(C.mons[mndx_p.value])) ? 1 : 0)) {
        /* player picked some type of shapeshifter; use mon's self
           (vampire or chameleon) */
        (mndx_p.value = C.int(mon.cham));
        return C.char(1);
    }
    /* basic vampires can't become wolves; any can become fog or bat
       (we don't enforce upper-case only for rogue level here) */
    if ((mndx_p.value == C.PM_WOLF))
        return C.char(C.boolean(((mon.cham != C.PM_VAMPIRE))));
    if ((((mndx_p.value == C.PM_FOG_CLOUD) || (mndx_p.value == C.PM_VAMPIRE_BAT)) ? 1 : 0))
        return C.char(1);

    /* if we get here, specific type was no good; try by class */
    switch (monclass) {
    case C.S_VAMPIRE:
        (mndx_p.value = C.int(mon.cham));
        break;
    case C.S_BAT:
        (mndx_p.value = C.int(C.PM_VAMPIRE_BAT));
        break;
    case C.S_VORTEX:
        (mndx_p.value = C.int(C.PM_FOG_CLOUD));
        break;
    case C.S_DOG:
        if ((mon.cham != C.PM_VAMPIRE)) {
            (mndx_p.value = C.int(C.PM_WOLF));
            break;
        }

        /*FALLTHRU*/
    default:
        (mndx_p.value = C.int(C.NON_PM));
        break;
    }
    return C.char(C.boolean(((mndx_p.value != C.NON_PM))));
}

export function wiz_force_cham_form(mon)
{
    const pprompt = C.stackAlloc(C.BUFSZ), parttwo = C.stackAlloc(C.QBUFSZ), buf = C.stackAlloc(C.BUFSZ), prevbuf = C.stackAlloc(C.BUFSZ);
    let monclass, len, tryct, mndx = C.intLocal(C.NON_PM);

    /* construct prompt in pieces */
    C.Sprintf(pprompt, "Change %s", C.noit_mon_nam(mon));
    C.Sprintf(parttwo, " @ %s into what?",
            C.coord_desc(C.int(mon.mx), C.int(mon.my), buf,
                       ((C.iflags.getpos_coords != C.GPCOORDS_NONE) ? C.iflags.getpos_coords : C.GPCOORDS_MAP)));
    /* combine the two parts, not exceeding QBUFSZ-1 in overall length;
       if combined length is too long it has to be due to monster's
       name so we'll chop enough of that off to fit the second part */
    if (((len = C.int(C.int((C.int(C.strlen(pprompt))) + (C.int(C.strlen(parttwo)))))) >= C.QBUFSZ))
        /* strlen(parttwo) is less than QBUFSZ/2 so strlen(pprompt) is
           more than QBUFSZ/2 and excess amount being truncated can't
           exceed pprompt's length and back up to before &pprompt[0]) */
        C.storeChar((C.ptrOffset(C.eos(pprompt), -(C.int((len) - (C.int((C.QBUFSZ) - (1))))))), 0);
    C.Strcat(pprompt, parttwo);

    C.storeChar(C.ptrOffset(buf, 0), C.storeChar(C.ptrOffset(prevbuf, 0), 0)); /* clear buffer for EDIT_GETLIN */
    (tryct = C.int(5));
    do {
        if ((tryct == C.int((5) - (1)))) { /* first retry */
            /* change "into what?" to "into what kind of monster?" */
            if ((C.ulong(C.ulong((C.ulong(C.ulong((C.ulong(C.strlen(pprompt)) + C.ulong(C.ulong(17))))) - C.ulong(1)))) < C.ulong(C.QBUFSZ)))
                C.Strcpy(C.ptrOffset(C.eos(pprompt), -(1)), " kind of monster?");
        }
        (monclass = C.int(0));
        C.getlin(pprompt, buf);
        C.mungspaces(buf);
        /* for ESC, take form selected above (might be NON_PM) */
        if ((C.loadChar(buf) == 27))
            break;
        /* for "*", use NON_PM to pick an arbitrary shape below */
        if (((!C.strcmp(buf, "*") || !C.strcmpi(buf, "random")) ? 1 : 0)) {
            (mndx.value = C.int(C.NON_PM));
            break;
        }
        (mndx.value = C.int(C.name_to_mon(buf, 0)));
        if ((mndx.value == C.NON_PM)) {
            /* didn't get a type, so check whether it's a class
               (single letter or text match with def_monsyms[]) */
            (monclass = C.int(C.name_to_monclass(buf, mndx)));
            if (((monclass && (mndx.value == C.NON_PM)) ? 1 : 0))
                (mndx.value = C.int(C.mkclass_poly(monclass)));
        }
        if (C.ismnum(mndx.value)) {
            /* got a specific type of monster; use it if we can */
            if (validvamp(mon, mndx, monclass))
                break;
            /* can't; revert to random in case we exhaust tryct */
            (mndx.value = C.int(C.NON_PM));
        }

        C.pline("It can't become that.");

        C.nhUse(prevbuf);

    } while ((--tryct > 0));

    if (!tryct)
        C.pline1(C.thats_enough_tries);
    if (((C.is_vampshifter(mon) && !validvamp(mon, mndx, monclass)) ? 1 : 0))
        (mndx.value = C.int(pickvampshape(mon))); /* don't resort to arbitrary */
    return C.int(mndx.value);
}

export function select_newcham_form(mon)
{
    let mndx = C.int(C.NON_PM), tryct;

    switch (mon.cham) {
    case C.PM_SANDESTIN:
        if (C.rn2(7, 5163, "select_newcham_form"))
            (mndx = C.int(C.pick_nasty(C.int((C.mons[C.PM_ARCHON].difficulty) - (1)))));
        break;
    case C.PM_DOPPELGANGER:
        if (!C.rn2(7, 5167, "select_newcham_form")) {
            (mndx = C.int(C.pick_nasty(C.int((C.mons[C.PM_JABBERWOCK].difficulty) - (1)))));
        } else if (C.rn2(3, 5169, "select_newcham_form")) { /* role monsters */
            (mndx = C.int(C.tt_doppel(mon)));
        } else if (!C.rn2(3, 5171, "select_newcham_form")) { /* quest guardians */
            (mndx = C.int(C.int(C.int((C.rn2(C.int((C.int((C.PM_APPRENTICE) - (C.PM_STUDENT))) + (1)), 5172, "select_newcham_form")) + (C.PM_STUDENT)))));
            /* avoid own role's guardian */
            if ((mndx == C.gu.urole.guardnum))
                (mndx = C.int(C.NON_PM));
        } else { /* general humanoids */
            (tryct = C.int(5));
            do {
                (mndx = C.int(C.int(C.int((C.rn2(C.int((C.SPECIAL_PM) - (C.LOW_PM)), 5179, "select_newcham_form")) + (C.LOW_PM)))));
                /* assert(ismnum(mndx)); */
                if (((C.humanoid(C.mons[mndx]) && C.polyok(C.mons[mndx])) ? 1 : 0))
                    break;
            } while ((--tryct > 0));
            if (!tryct)
                (mndx = C.int(C.NON_PM));
        }
        break;
    case C.PM_CHAMELEON:
        if (!C.rn2(3, 5189, "select_newcham_form"))
            (mndx = C.int(pick_animal()));
        break;
    case C.PM_VLAD_THE_IMPALER:
    case C.PM_VAMPIRE_LEADER:
    case C.PM_VAMPIRE:
        (mndx = C.int(pickvampshape(mon)));
        break;
    case C.NON_PM: /* ordinary */
      {
        let m_armr = C.which_armor(mon, C.W_ARM);

        if (((m_armr && C.Is_dragon_scales(m_armr)) ? 1 : 0))
            (mndx = C.int(C.int(((C.Dragon_scales_to_pm(m_armr) - C.mons)))));
        else if (((m_armr && C.Is_dragon_mail(m_armr)) ? 1 : 0))
            (mndx = C.int(C.int(((C.Dragon_mail_to_pm(m_armr) - C.mons)))));
      }
        break;
    }

    /* for debugging: allow control of polymorphed monster */
    if (((C.wizard && C.iflags.mon_polycontrol) ? 1 : 0))
        (mndx = C.int(C.callLocal(wiz_force_cham_form, mon)));

    /* if no form was specified above, pick one at random now */
    if ((mndx == C.NON_PM)) {
        (tryct = C.int(50));
        do {
            (mndx = C.int(C.int(C.int((C.rn2(C.int((C.SPECIAL_PM) - (C.LOW_PM)), 5217, "select_newcham_form")) + (C.LOW_PM)))));
            /* assert(ismnum(mndx); */
        } while (/* try harder to select uppercase monster on rogue level */
(((((--tryct > 0)
    && !validspecmon(mon, mndx)) ? 1 : 0)
    && (((((tryct > 40)
    && C.Is_rogue_level(C.u.uz)) ? 1 : 0)
    && !C.isupper(C.monsym(C.mons[mndx]))) ? 1 : 0)) ? 1 : 0));
    }
    return C.int(mndx);
}

/* this used to be inline within newcham() but monpolycontrol needs it too */
export function accept_newcham_form(mon, mndx)
{
    (mndx = C.int(C.int(mndx)));
    let mdat;

    if ((mndx == C.NON_PM))
        return 0;
    (mdat = C.mons[mndx]);
    if ((C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)) != 0))
        return 0;
    if (C.is_placeholder(mdat))
        return 0;
    /* select_newcham_form() might deliberately pick a player
       character type (random selection never does) which
       polyok() rejects, so we need a special case here */
    if (C.is_mplayer(mdat))
        return mdat;
    /* shapeshifters are rejected by polyok() but allow a shapeshifter
       to take on its 'natural' form */
    if (((((C.is_shapeshifter(mdat) && C.ismnum(mon.cham)) ? 1 : 0) && C.samePtr(mdat, C.mons[mon.cham])) ? 1 : 0))
        return mdat;
    /* polyok() rules out M2_PNAME, M2_WERE, and all humans except Kops */
    return (C.polyok(mdat) ? mdat : 0);
}

/* shapechanger might take on a shape that forces gender change */
export function mgender_from_permonst(mtmp, mdat)
{
    if (C.is_male(mdat)) {
        (mtmp.female = 0);
    } else if (C.is_female(mdat)) {
        (mtmp.female = 1);
    } else if (!C.is_neuter(mdat)) {
        /* usually leave as-is; same chance to change as polymorphing hero;
           vampires use controlled shapechange (from their perspective, even
           if it is random from the player's perspective) and don't undergo
           gender change */
        if (((!C.rn2(10, 5269, "mgender_from_permonst") && !(((C.is_vampire(mdat) || C.is_vampshifter(mtmp)) ? 1 : 0))) ? 1 : 0))
            (mtmp.female = !mtmp.female);
    }
}

/* make a chameleon take on another shape, or a polymorph target
   (possibly self-inflicted) become a different monster;
   returns 1 if it actually changes form */
export function newcham(mtmp, mdat, ncflags)
{
    (ncflags = C.uint(C.uint(ncflags)));
    let polyspot = (C.char((C.uint((ncflags) & (C.NC_VIA_WAND_OR_SPELL)) != 0))),
            /* "The oldmon turns into a newmon!" */
            msg = (C.char((C.uint((ncflags) & (C.NC_SHOW_MSG)) != 0))),
            seenorsensed = C.char(C.canspotmon(mtmp));
    let hpn, hpd, mndx, tryct;
    let olddata = mtmp.data;
    let p, oldname = C.stackAlloc(C.BUFSZ), l_oldname = C.stackAlloc(C.BUFSZ);

    /* Riders are immune to polymorph and green slime
       (but apparent Rider might actually be a doppelganger) */
    if ((mtmp.cham == C.NON_PM)) { /* not a shapechanger */
        if (C.is_rider(olddata))
            return C.int(0);
        /* make Nazgul and erinyes immune too, to reduce chance of
           anomalous extinction feedback during final disclosure */
        if ((C.mbirth_limit(C.monsndx(olddata)) < C.MAXMONNO))
            return C.int(0);
        /* cancelled shapechangers become uncancelled prior
           to being given a new shape */
        if (((mtmp.mcan && !C.Protection_from_shape_changers) ? 1 : 0)) {
            (mtmp.cham = C.coordxy(pm_to_cham(C.monsndx(mtmp.data))));
            if ((mtmp.cham != C.NON_PM))
                (mtmp.mcan = 0);
        }
    }

    if (msg) {
        C.Strcpy(oldname,
               /* like YMonnam() but never mention saddle */
               C.x_monnam(mtmp, (mtmp.mtame ? C.ARTICLE_YOUR : C.ARTICLE_THE),
                        0, C.SUPPRESS_SADDLE, 0));
        C.storeChar(C.ptrOffset(oldname, 0), C.highc(C.loadChar(C.ptrOffset(oldname, 0))));
    }
    /* we need this one whether msg is true or not */
    C.Strcpy(l_oldname, C.x_monnam(mtmp, C.ARTICLE_THE, 0,
                               (C.has_mgivenname(mtmp) ? C.SUPPRESS_SADDLE : 0),
                               0));

    /* mdat = 0 -> caller wants a random monster shape */
    if (C.samePtr(mdat, 0)) {
        /* select_newcham_form() loops when resorting to random but
           it doesn't always pick that so we still retry here too */
        (tryct = C.int(20));
        do {
            (mndx = C.int(select_newcham_form(mtmp)));
            (mdat = accept_newcham_form(mtmp, mndx));
            /* for the first several tries we require upper-case on
               the rogue level (after that, we take whatever we get) */
            if ((((((((tryct > 15) && C.Is_rogue_level(C.u.uz)) ? 1 : 0) && mdat) ? 1 : 0) && !C.isupper(C.monsym(mdat))) ? 1 : 0))
                (mdat = 0);
            if (mdat)
                break;
        } while ((--tryct > 0));
        if (!tryct)
            return C.int(0);
    } else if (C.int((C.svm.mvitals[C.monsndx(mdat)].mvflags) & (C.G_GENOD)))
        return C.int(0); /* passed in mdat is genocided */

    if (C.samePtr(mdat, olddata))
        return C.int(0); /* still the same monster */

    mgender_from_permonst(mtmp, mdat);
    /* Endgame mplayers start out as "Foo the Bar", but some of the
     * titles are inappropriate when polymorphed, particularly into
     * the opposite sex.  Player characters don't use ranks when
     * polymorphed, so dropping rank for mplayers seems reasonable.
     */
    if (((((((C.In_endgame(C.u.uz)
        && C.is_mplayer(olddata)) ? 1 : 0)
        && C.has_mgivenname(mtmp)) ? 1 : 0)
        && !C.samePtr((p = C.strstr(C.MGIVENNAME(mtmp), " the ")), 0)) ? 1 : 0))
        C.storeChar(p, 0);

    if (mtmp.wormno) { /* throw tail away */
        let mx = C.coordxy(mtmp.mx), my = C.coordxy(mtmp.my);

        C.wormgone(mtmp); /* discards tail segments, takes head off the map */
        /* put the head back; it will morph into mtmp's new form */
        C.place_monster(mtmp, mx, my);
    }
    if (((C.M_AP_TYPE(mtmp) && (mdat.mlet != C.S_MIMIC)) ? 1 : 0))
        seemimic(mtmp); /* revert to normal monster */

    /* (this code used to try to adjust the monster's health based on
       a normal one of its type but there are too many special cases
       which need to be handled in order to do that correctly, so just
       give the new form the same proportion of HP as its old one had) */
    (hpn = C.int(mtmp.mhp));
    (hpd = C.int(mtmp.mhpmax));
    /* set level and hit points */
    C.newmonhp(mtmp, C.monsndx(mdat));
    /* new hp: same fraction of max as before */
    (mtmp.mhp = C.int(C.int((C.long((C.long(C.long((C.long(C.long(hpn)) * C.long(C.long(mtmp.mhp))))) / C.long(C.long(hpd))))))));
    /* sanity check (potential overflow) */
    if ((((mtmp.mhp < 0) || (mtmp.mhp > mtmp.mhpmax)) ? 1 : 0))
        (mtmp.mhp = C.int(mtmp.mhpmax));
    /* unlikely but not impossible; a 1HD creature with 1HP that changes
       into a 0HD creature will require this statement */
    if (!mtmp.mhp)
        (mtmp.mhp = C.int(1));

    /* take on the new form... */
    C.set_mon_data(mtmp, mdat);

    if (mtmp.mleashed) {
        if (!C.leashable(mtmp))
            C.m_unleash(mtmp, 1);
        else
            /* if leashed, persistent inventory window needs updating
               (really only when mon_nam() is going to yield "a frog"
               rather than "Kermit" but no need to micromanage here) */
            C.update_inventory(); /* x - leash (attached to a <mon>) */
    }

    if ((C.emits_light(olddata) != C.emits_light(mtmp.data))) {
        /* used to give light, now doesn't, or vice versa,
           or light's range has changed */
        if (C.emits_light(olddata))
            C.del_light_source(C.LS_MONSTER, C.monst_to_any(mtmp));
        if (C.emits_light(mtmp.data))
            C.new_light_source(mtmp.mx, mtmp.my, C.emits_light(mtmp.data),
                             C.LS_MONSTER, C.monst_to_any(mtmp));
    }
    if (((!mtmp.perminvis || C.pm_invisible(olddata)) ? 1 : 0))
        (mtmp.perminvis = C.pm_invisible(mdat));
    (mtmp.minvis = (mtmp.invis_blkd ? 0 : mtmp.perminvis));
    if (mtmp.mundetected)
        hideunder(mtmp);
    if (C.samePtr(C.u.ustuck, mtmp)) {
        if (C.u.uswallow) {
            if (!C.attacktype(mdat, C.AT_ENGL)) {
                /* Does mdat care? */
                if (((((!C.noncorporeal(mdat)
                    && !C.is_whirly(mdat)) ? 1 : 0)
                    && !(((C.amorphous(mdat)
                    || (mdat.mlet == C.S_LIGHT)) ? 1 : 0))) ? 1 : 0)) {
                    const msgtrail = C.stackAlloc(C.BUFSZ);

                    if (C.is_vampshifter(mtmp)) {
                        C.Sprintf(msgtrail, " which was a shapeshifted %s",
                                C.noname_monnam(mtmp, C.ARTICLE_NONE));
                    } else if (C.digests(mdat)) {
                        C.Strcpy(msgtrail, "'s stomach");
                    } else {
                        C.storeChar(C.ptrOffset(msgtrail, 0), 0);
                    }
                    /* Do this even if msg is FALSE */
                    C.You("%s %s%s!",
                        (((C.amorphous(olddata) || C.is_whirly(olddata)) ? 1 : 0) ? "emerge from" : "break out of"),
                        l_oldname, msgtrail);
                    (msg = C.char(0)); /* message has been given */
                    (mtmp.mhp = C.int(1)); /* almost dead */
                }
                C.expels(mtmp, olddata, 0);
            } else {
                /* update swallow glyphs for new monster */
                C.swallowed(0);
            }
        } else if (/* sticky hero can't continue to hold mtmp if it has
                      turned into a non-solid creature; we don't use
                      uunstick() for that because its message would be
                      shown out of sequence [before 'if (msg)' below];
                      unstuck() doesn't issue any messages */
((((!C.sticks(mdat) && !C.sticks(C.gy.youmonst.data)) ? 1 : 0) || C.unsolid(mdat)) ? 1 : 0)) {
            unstuck(mtmp);
        }
    }

    if (((C.samePtr(mdat, C.mons[C.PM_LONG_WORM]) && ((mtmp.wormno = C.get_wormno()) != 0)) ? 1 : 0)) {
        C.initworm(mtmp, C.rn2(5, 5452, "newcham"));
        C.place_worm_tail_randomly(mtmp, mtmp.mx, mtmp.my);
    }

    (mtmp.meverseen = 0); /* never seen mon in present shape; newsym() ->
                          * display_monster() may change it right back */
    C.newsym(mtmp.mx, mtmp.my);

    if (msg) {
        /* oldname is capitalized and might be an assigned name */
        if (!C.canspotmon(mtmp)) { /* can't see or sense it now */
            if (seenorsensed) /* could see or sense it before */
                C.pline_mon(mtmp, "%s disappears!", oldname);
            usmellmon(mdat);
        } else if (!seenorsensed) { /* couldn't see/sense before, can now */
            let mnm = C.x_monnam(mtmp, (mtmp.mtame ? C.ARTICLE_YOUR : C.ARTICLE_A),
                                 0, 0, 0);

            C.pline_mon(mtmp, "%s appears!", C.upstart(mnm));
        } else { /* saw/sensed it before, still see/sense it now */
            C.pline_mon(mtmp, "%s turns into %s!", oldname,
                      /* "a <monster type>" even if it has a name assigned */
                      C.noname_monnam(mtmp, C.ARTICLE_A));
        }
    }

    /* when polymorph trap/wand/potion produces a vampire, turn in into
       a full-fledged vampshifter unless shape-changing is blocked */
    if ((((((mtmp.cham == C.NON_PM) && (mdat.mlet == C.S_VAMPIRE)) ? 1 : 0) && !C.Protection_from_shape_changers) ? 1 : 0))
        (mtmp.cham = C.coordxy(pm_to_cham(C.monsndx(mdat))));

    C.possibly_unwield(mtmp, polyspot); /* might lose use of weapon */
    C.mon_break_armor(mtmp, polyspot);
    if (!(C.long((C.long(mtmp.misc_worn_check) & C.long(C.W_ARMG)))))
        C.mselftouch(mtmp, "No longer petrify-resistant, ",
                   !C.svc.context.mon_moving);
    if (C.DEADMONSTER(mtmp)) return 1;
    C.queueMonsterTerrain(mtmp);
    check_gear_next_turn(mtmp);

    /* This ought to re-test can_carry() on each item in the inventory
     * rather than just checking ex-giants & boulders, but that'd be
     * pretty expensive to perform.  If implemented, then perhaps
     * minvent should be sorted in order to drop heaviest items first.
     */
    /* former giants can't continue carrying boulders */
    if (((mtmp.minvent && !C.throws_rocks(mdat)) ? 1 : 0)) {
        let otmp, otmp2;

        /* DEADMONSTER(): it is possible for flooreffects() to kill mtmp;
           the rest of its inventory would be dropped making otmp2 stale */
        for ((otmp = mtmp.minvent); ((otmp && !C.DEADMONSTER(mtmp)) ? 1 : 0); (otmp = otmp2)) {
            (otmp2 = otmp.nobj);
            if ((otmp.otyp == C.BOULDER)) {
                /* this keeps otmp from being polymorphed in the
                   same zap that the monster that held it is polymorphed */
                if (polyspot)
                    C.bypass_obj(otmp);
                C.obj_extract_self(otmp);
                /* probably ought to give some "drop" message here */
                if (C.flooreffects(otmp, mtmp.mx, mtmp.my, ""))
                    continue;
                C.place_object(otmp, mtmp.mx, mtmp.my);
            }
        }
    }
    if (C.samePtr(mtmp, C.u.usteed))
        C.poly_steed(mtmp, olddata);

    /* old form might not have been affected by Elbereth but perhaps the
       new form is */
    if (C.svc.context.mon_moving) {
        /* give 'mtmp' a new chance to pinpoint hero's location */
        if (!C.u_at(mtmp.mux, mtmp.muy))
            C.set_apparxy(mtmp);
        /* if hero is on Elbereth or scare monster, mtmp in new form might
           become scared */
        if (((((!mtmp.mpeaceful && C.onscary(mtmp.mux, mtmp.muy, mtmp)) ? 1 : 0) && monnear(mtmp, mtmp.mux, mtmp.muy)) ? 1 : 0))
            C.monflee(mtmp, C.int(C.int((C.rn2(9, 5531, "newcham")) + (2))), 1, 1); /* 2..10 turns */
    }

    return C.int(1);
}

/* sometimes an egg will be special */

/*
 * Determine if the given monster number can be hatched from an egg.
 * Return the monster number to use as the egg's corpsenm.  Return
 * NON_PM if the given monster can't be hatched.
 */
export function can_be_hatched(mnum)
{
    (mnum = C.int(C.int(mnum)));
    /* ranger quest nemesis has the oviparous bit set, making it
       be possible to wish for eggs of that unique monster; turn
       such into ordinary eggs rather than forbidding them outright */
    if ((mnum == C.PM_SCORPIUS))
        (mnum = C.int(C.PM_SCORPION));

    (mnum = C.int(C.little_to_big(mnum)));
    /*
     * Queen bees lay killer bee eggs (usually), but killer bees don't
     * grow into queen bees.  Ditto for [winged-]gargoyles.
     */
    if ((((((mnum == C.PM_KILLER_BEE)
        || (mnum == C.PM_GARGOYLE)) ? 1 : 0)
        || ((C.lays_eggs(C.mons[mnum])
        && ((!C.rn2(77, 5561, "can_be_hatched")
        || (((mnum != C.PM_QUEEN_BEE)
        && (mnum != C.PM_WINGED_GARGOYLE)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0)) ? 1 : 0))
        return C.int(mnum);
    return C.int(C.NON_PM);
}

/* type of egg laid by #sit; usually matches parent */
export function egg_type_from_parent(mnum, /* parent monster; caller must handle lays_eggs() check */ force_ordinary)
{
    (mnum = C.int(C.int(mnum)));
    (force_ordinary = C.char(C.boolean(force_ordinary)));
    if (((force_ordinary || !(!C.rn2(77, 5573, "egg_type_from_parent"))) ? 1 : 0)) {
        if ((mnum == C.PM_QUEEN_BEE))
            (mnum = C.int(C.PM_KILLER_BEE));
        else if ((mnum == C.PM_WINGED_GARGOYLE))
            (mnum = C.int(C.PM_GARGOYLE));
    }
    return C.int(mnum);
}

/* decide whether an egg of the indicated monster type is viable;
   also used to determine whether an egg or tin can be created... */
export function dead_species(m_idx, egg)
{
    (m_idx = C.int(C.int(m_idx)));
    (egg = C.char(C.boolean(egg)));
    let alt_idx;

    /* generic eggs are unhatchable and have corpsenm of NON_PM */
    if ((m_idx < C.LOW_PM))
        return C.char(1);
    /*
     * For monsters with both baby and adult forms, genociding either
     * form kills all eggs of that monster.  Monsters with more than
     * two forms (small->large->giant mimics) are more or less ignored;
     * fortunately, none of them have eggs.  Species extinction due to
     * overpopulation does not kill eggs.
     */
    /* assert(ismnum(m_idx)); */
    (alt_idx = C.int((egg ? C.big_to_little(m_idx) : m_idx)));
    return C.char(C.boolean(((((C.int((C.svm.mvitals[m_idx].mvflags) & (C.G_GENOD)) != 0)
        || (C.int((C.svm.mvitals[alt_idx].mvflags) & (C.G_GENOD)) != 0)) ? 1 : 0))));
}

/* kill off any eggs of genocided monsters */
export function kill_eggs(obj_list)
{
    let otmp;

    for ((otmp = obj_list); otmp; (otmp = otmp.nobj))
        if ((otmp.otyp == C.EGG)) {
            if (dead_species(otmp.corpsenm, 1)) {
                /*
                 * It seems we could also just catch this when
                 * it attempted to hatch, so we wouldn't have to
                 * search all of the objlists.. or stop all
                 * hatch timers based on a corpsenm.
                 */
                C.kill_egg(otmp);
            }

        } else if (C.Has_contents(otmp)) {
            kill_eggs(otmp.cobj);
        }
}

/* kill all members of genocided species */
export function kill_genocided_monsters()
{
    let mtmp, mtmp2;
    let kill_cham;
    let mndx;

    /*
     * Called during genocide, and again upon level change.  The latter
     * catches up with any migrating monsters as they finally arrive at
     * their intended destinations, so possessions get deposited there.
     *
     * Chameleon handling:
     *  1) if chameleons have been genocided, destroy them
     *     regardless of current form;
     *  2) otherwise, force every chameleon which is imitating
     *     any genocided species to take on a new form.
     */
    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp2)) {
        (mtmp2 = mtmp.nmon);
        if (C.DEADMONSTER(mtmp))
            continue;
        (mndx = C.int(C.monsndx(mtmp.data)));
        (kill_cham = C.char(((C.ismnum(mtmp.cham) && C.int((C.svm.mvitals[mtmp.cham].mvflags) & (C.G_GENOD))) ? 1 : 0)));
        if (((C.int((C.svm.mvitals[mndx].mvflags) & (C.G_GENOD)) || kill_cham) ? 1 : 0)) {
            if (((C.ismnum(mtmp.cham) && !kill_cham) ? 1 : 0))
                C.callLocal(newcham, mtmp, 0, C.NC_SHOW_MSG);
            else
                mondead(mtmp);
        }
        if (mtmp.minvent)
            kill_eggs(mtmp.minvent);
    }

    kill_eggs(C.gi.invent);
    kill_eggs(C.fobj);
    kill_eggs(C.gm.migrating_objs);
    kill_eggs(C.svl.level.buriedobjlist);
}

export function golemeffects(mon, damtype, dam)
{
    (damtype = C.int(C.int(damtype)));
    (dam = C.int(C.int(dam)));
    let heal = C.int(0), slow = C.int(0);

    if (C.samePtr(mon.data, C.mons[C.PM_FLESH_GOLEM])) {
        if ((damtype == C.AD_ELEC))
            (heal = C.int(C.int((C.int((dam) + (5))) / (6))));
        else if ((((damtype == C.AD_FIRE) || (damtype == C.AD_COLD)) ? 1 : 0))
            (slow = C.int(1));
    } else if (C.samePtr(mon.data, C.mons[C.PM_IRON_GOLEM])) {
        if ((damtype == C.AD_ELEC))
            (slow = C.int(1));
        else if ((damtype == C.AD_FIRE))
            (heal = C.int(dam));
    } else {
        return;
    }
    if (slow) {
        if ((mon.mspeed != C.MSLOW))
            C.mon_adjust_speed(mon, -1, 0);
    }
    if (heal) {
        if (healmon(mon, heal, 0)) {
            if (C.cansee(mon.mx, mon.my))
                C.pline_mon(mon, "%s seems healthier.", C.Monnam(mon));
        }
    }
}

/* anger the Minetown watch */
export function angry_guards(silent)
{
    (silent = C.char(C.boolean(silent)));
    let mtmp;
    let ct = C.int(0), nct = C.int(0), sct = C.int(0), slct = C.int(0);

    for ((mtmp = C.fmon); mtmp; (mtmp = mtmp.nmon)) {
        if (C.DEADMONSTER(mtmp))
            continue;
        if (((C.is_watch(mtmp.data) && mtmp.mpeaceful) ? 1 : 0)) {
            ct++;
            if (((C.canspotmon(mtmp) && mtmp.mcanmove) ? 1 : 0)) {
                if (C.m_next2u(mtmp))
                    nct++;
                else
                    sct++;
            }
            if (((mtmp.msleeping || mtmp.mfrozen) ? 1 : 0)) {
                slct++;
                (mtmp.msleeping = (mtmp.mfrozen = 0));
            }
            (mtmp.mpeaceful = 0);
        }
    }
    if (ct) {
        if (!silent) { /* do we want pline msgs? */
            const buf = C.stackAlloc(C.BUFSZ);

            if (slct) { /* sleeping guard(s) */
                C.Sprintf(buf, "guard%s", C.plur(slct));
                C.pline_The("%s %s up.", buf, C.vtense(buf, "wake"));
            }

            if (nct) { /* seen/sensed adjacent guard(s) */
                C.Sprintf(buf, "guard%s", C.plur(nct));
                C.pline_The("%s %s angry!", buf, C.vtense(buf, "get"));
            } else if (sct) { /* seen/sensed non-adjacent guard(s) */
                C.Sprintf(buf, "guard%s", C.plur(sct));
                C.pline("%s %s %s approaching!",
                      ((sct == 1) ? "An angry" : "Angry"),
                      buf, C.vtense(buf, "are"));
            } else {
                C.Strcpy(buf, ((ct == 1) ? "a guard's" : "guards'"));

                C.You_hear("the shrill sound of %s whistle%s.", buf, C.plur(ct));
            }
        }
        return C.char(1);
    }
    return C.char(0);
}

export function pacify_guard(mtmp)
{
    if (C.is_watch(mtmp.data))
        (mtmp.mpeaceful = 1);
}

export function pacify_guards()
{
    iter_mons(pacify_guard);
}

export function mimic_hit_msg(mtmp, otyp)
{
    (otyp = C.coordxy(C.coordxy(otyp)));
    let ap = C.coordxy(mtmp.mappearance);

    switch (C.M_AP_TYPE(mtmp)) {
    case C.M_AP_NOTHING:
    case C.M_AP_FURNITURE:
    case C.M_AP_MONSTER:
        break;
    case C.M_AP_OBJECT:
        if ((((otyp == C.SPE_HEALING) || (otyp == C.SPE_EXTRA_HEALING)) ? 1 : 0)) {
            C.pline_mon(mtmp, "%s seems a more vivid %s than before.",
                  C.The(C.simple_typename(ap)),
                  C.c_obj_colors[C.objects[ap].oc_color]);
        }
        break;
    }
}

export function usmellmon(mdat)
{
    let mndx;
    let nonspecific = C.char(0);
    let msg_given = C.char(0);

    if (mdat) {
        if (!C.olfaction(C.gy.youmonst.data))
            return C.char(0);
        (mndx = C.int(C.monsndx(mdat)));
        switch (mndx) {
        case C.PM_ROTHE:
        case C.PM_MINOTAUR:
            C.You("notice a bovine smell.");
            (msg_given = C.char(1));
            break;
        case C.PM_CAVE_DWELLER:
        case C.PM_BARBARIAN:
        case C.PM_NEANDERTHAL:
            C.You("smell body odor.");
            (msg_given = C.char(1));
            break;
        /*
        case PM_PESTILENCE:
        case PM_FAMINE:
        case PM_DEATH:
            break;
        */
        case C.PM_HORNED_DEVIL:
        case C.PM_BALROG:
        case C.PM_ASMODEUS:
        case C.PM_DISPATER:
        case C.PM_YEENOGHU:
        case C.PM_ORCUS:
            break;
        case C.PM_HUMAN_WEREJACKAL:
        case C.PM_HUMAN_WERERAT:
        case C.PM_HUMAN_WEREWOLF:
        case C.PM_WEREJACKAL:
        case C.PM_WERERAT:
        case C.PM_WEREWOLF:
        case C.PM_OWLBEAR:
            C.You("detect an odor reminiscent of an animal's den.");
            (msg_given = C.char(1));
            break;
        /*
        case PM_PURPLE_WORM:
            break;
        */
        case C.PM_STEAM_VORTEX:
            C.You("smell steam.");
            (msg_given = C.char(1));
            break;
        case C.PM_GREEN_SLIME:
            C.pline("%s stinks.", C.Something);
            (msg_given = C.char(1));
            break;
        case C.PM_VIOLET_FUNGUS:
        case C.PM_SHRIEKER:
            C.You("smell mushrooms.");
            (msg_given = C.char(1));
            break;
        /* These are here to avoid triggering the
           nonspecific treatment through the default case below*/
        case C.PM_WHITE_UNICORN:
        case C.PM_GRAY_UNICORN:
        case C.PM_BLACK_UNICORN:
        case C.PM_JELLYFISH:
            break;
        default:
            (nonspecific = C.char(1));
            break;
        }

        if (nonspecific)
            switch (mdat.mlet) {
            case C.S_DOG:
                C.You("notice a dog smell.");
                (msg_given = C.char(1));
                break;
            case C.S_DRAGON:
                C.You("smell a dragon!");
                (msg_given = C.char(1));
                break;
            case C.S_FUNGUS:
                C.pline("%s smells moldy.", C.Something);
                (msg_given = C.char(1));
                break;
            case C.S_UNICORN:
                C.You("detect a%s odor reminiscent of a stable.",
                    ((mndx == C.PM_PONY) ? "n" : " strong"));
                (msg_given = C.char(1));
                break;
            case C.S_ZOMBIE:
                C.You("smell rotting flesh.");
                (msg_given = C.char(1));
                break;
            case C.S_EEL:
                C.You("smell fish.");
                (msg_given = C.char(1));
                break;
            case C.S_ORC:
                if (((C.Upolyd ? C.is_orc(C.gy.youmonst.data) : C.Race_if(C.PM_ORC))))
                    C.You("notice an attractive smell.");
                else
                    C.pline("A foul stench makes you feel a little nauseated.");
                (msg_given = C.char(1));
                break;
            default:
                break;
            }
    }
    return C.char((msg_given ? 1 : 0));
}

/* setting misc_worn_check's I_SPECIAL bit flags a monster to reassess
   and potentially re-equip gear at the start of its next move;
   this hides the details of that */
export function check_gear_next_turn(mon)
{
    (mon.misc_worn_check = C.long(C.long(C.long(mon.misc_worn_check) | C.long(C.I_SPECIAL))));
}

/* make erinyes more dangerous based on your alignment abuse */
export function adj_erinys(abuse)
{
    (abuse = C.uint(C.uint(abuse)));
    let pm = C.mons[C.PM_ERINYS];

    if ((C.long(abuse) > C.long(5n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_SEE_INVIS))));
    }
    if ((C.long(abuse) > C.long(10n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_AMPHIBIOUS))));
    }
    if ((C.long(abuse) > C.long(15n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_FLY))));
    }
    if ((C.long(abuse) > C.long(20n))) {
        /* more powerful attack */
        (pm.mattk[0].damn = C.uchar(3));
    }
    if ((C.long(abuse) > C.long(25n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_REGEN))));
    }
    if ((C.long(abuse) > C.long(30n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_TPORT_CNTRL))));
    }
    if ((C.long(abuse) > C.long(35n))) {
        /* second attack */
        (pm.mattk[1].aatyp = C.uchar(C.AT_WEAP));
        (pm.mattk[1].adtyp = C.uchar(C.AD_DRST));
        (pm.mattk[1].damn = C.uchar(3));
        (pm.mattk[1].damd = C.uchar(4));
    }
    if ((C.long(abuse) > C.long(40n))) {
        (pm.mflags1 = C.ulong(C.ulong(C.ulong(pm.mflags1) | C.ulong(C.M1_TPORT))));
    }
    if ((C.long(abuse) > C.long(50n))) {
        /* third (spellcasting) attack */
        (pm.mattk[2].aatyp = C.uchar(C.AT_MAGC));
        (pm.mattk[2].adtyp = C.uchar(C.AD_SPEL));
        (pm.mattk[2].damn = C.uchar(3));
        (pm.mattk[2].damd = C.uchar(4));
    }

    /* also adjust level and difficulty */
    pm.mlevel = Math.min((7 + C.u.ualign.abuse) >>> 0, 49);
    (pm.difficulty = C.uchar(((C.uint((10) + (C.uint((C.u.ualign.abuse) / (3)))) < 25) ? C.uint((10) + (C.uint((C.u.ualign.abuse) / (3)))) : 25)));
}

/* mark individual monster type as seen from close-up,
   if we haven't seen it nearby before */
export function see_monster_closeup(mtmp, photo)
{
    (photo = C.char(C.boolean(photo)));
    let mndx;

    if (((C.Hallucination || ((C.Blind && !C.Blind_telepat) ? 1 : 0)) ? 1 : 0))
        return;

    (mndx = C.int(C.monsndx(mtmp.data)));
    if ((((C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER) && !C.sensemon(mtmp)) ? 1 : 0))
        (mndx = C.int(mtmp.mappearance));
    if ((((mndx == C.PM_LONG_WORM) && C.gn.notonhead) ? 1 : 0))
        (mndx = C.int(C.PM_LONG_WORM_TAIL));

    if (!C.svm.mvitals[mndx].seen_close) {
        (C.svm.mvitals[mndx].seen_close = 1);
        C.svc.context.lifelist.total_seen_upclose++;
    }

    /* hallucinatory monsters don't reach here--they're not recorded;
       being able to see invisible doesn't make invisible monsters show up
       on photos; likewise, telepathy allows hero to see hidden monsters
       but doesn't cause them to appear on photos */
    if (((((((photo
        && !mtmp.minvis) ? 1 : 0)
        && !mtmp.mundetected) ? 1 : 0)
        && (((C.M_AP_TYPE(mtmp) == C.M_AP_NOTHING)
        || (C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)) ? 1 : 0)) ? 1 : 0)) {
        if ((C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER)) /* cloned Wizard of Yendor */
            (mndx = C.int(mtmp.mappearance));

        if (!C.svm.mvitals[mndx].photographed) {
            (C.svm.mvitals[mndx].photographed = 1);
            C.svc.context.lifelist.total_photographed++;

            /* tourist earns points (toward EXP but not final score) for
               the first instance of each type of monster photographed;
               worm tail can be photographed but yields no EXP bonus */
            if (/* monsndx() check covers worm tail and also disguised
                   Wizard of Yendor; experienced() won't yield a reasonable
                   value for those */
((/* suppress extra points for photographing the pet that hero
                   started with (unless it has changed shape due to growing
                   up or being polymorphed) */
((C.Role_if(C.PM_TOURIST)
    && (((mtmp.m_id != C.svc.context.startingpet_mid)
    || (mndx != C.svc.context.startingpet_typ)) ? 1 : 0)) ? 1 : 0)
    && (mndx == C.monsndx(mtmp.data))) ? 1 : 0)) {
                C.more_experienced(C.experience(mtmp, 0), 0);
                C.newexplevel();
            }
        }
    }
}

/* mark a monster type as seen close-up when we see it next to us */
export function see_nearby_monsters()
{
    let mtmp;
    let mndx;
    let x, y;

    if (((C.Hallucination || ((C.Blind && !C.Blind_telepat) ? 1 : 0)) ? 1 : 0))
        return;

    for ((x = C.coordxy(C.int((C.u.ux) - (1)))); (x <= C.int((C.u.ux) + (1))); x++)
        for ((y = C.coordxy(C.int((C.u.uy) - (1)))); (y <= C.int((C.u.uy) + (1))); y++) {
            if (!C.isok(x, y))
                continue;
            if (!((mtmp = C.m_at(x, y))))
                continue;
            (mndx = C.int(C.monsndx(mtmp.data)));
            if ((C.M_AP_TYPE(mtmp) == C.M_AP_MONSTER))
                (mndx = C.int(mtmp.mappearance));
            /* skip closeup handling if this mon type has already been done */
            if (C.svm.mvitals[mndx].seen_close)
                continue;
            /* disguised mimics pass canseemon(); undetected hiders don't */
            if (((C.canseemon(mtmp) || ((mtmp.mundetected && C.sensemon(mtmp)) ? 1 : 0)) ? 1 : 0)) {
                (C.gb.bhitpos.x = C.coordxy(x)), (C.gb.bhitpos.y = C.coordxy(y));
                (C.gn.notonhead = C.char((((x != mtmp.mx) || (y != mtmp.my)) ? 1 : 0)));
                see_monster_closeup(mtmp, 0);
            }
        }
}

/* monster resists something.
   make a shield effect at monster's location and give a message */
export function shieldeff_mon(mtmp)
{
    C.shieldeff(mtmp.mx, mtmp.my);
    /* does not depend on seeing the monster; the shield effect is visible */
    if (C.cansee(mtmp.mx, mtmp.my))
        C.pline_mon(mtmp, "%s resists!", C.Monnam(mtmp));
}

export function flash_mon(mtmp)
{
    let mx = C.coordxy(mtmp.mx), my = C.coordxy(mtmp.my);
    let count = C.int((C.couldsee(mx, my) ? 8 : 4));
    let saveviz = C.char(C.gv.viz_array[my][mx]);

    if (!C.flags.sparkle)
        (count = C.int((count) / (2)));
    (C.gv.viz_array[my][mx] = C.uchar((C.gv.viz_array[my][mx]) | (C.int((C.IN_SIGHT) | (C.COULD_SEE)))));
    C.flash_glyph_at(mx, my, C.mon_to_glyph(mtmp, C.newsym_rn2), count);
    (C.gv.viz_array[my][mx] = C.uchar(saveviz));
    C.newsym(mx, my);
}

/* cleanup for 'onefile' processing */

/*mon.c*/

/* potentially of historical interest */

/* part of the original warning code which was replaced in 3.3.1 */

/* 0 */

/* bad if not fmon list or if not vault guard */

/* mimics who end up in strange locations do still hide while there */

/* after hero moves, leashed mon won't necessarily pass 'm_next2u()'
           test; 90 is farthest observed distance with expert jumping spell
           when very slow mon is already several steps away and hero jumps in
           opposite direction (if hero teleports, leashed mon moves adjacent
           immediately; knockback has shorter range than magical jumping) */

/*if (!m_next2u(mtmp))*/

/* can't do this here; leave it for mfndpos() */

/* mustn't do this; too many places assume that the stale
         * monst->mx,my values are still valid */

/* off normal map */

/* monsters don't carry statues */

/* HARDFOUGHT-only at present */

/* LIVELOG */

/* feedback handled via #monster */

/* EDIT_GETLIN preloads the input buffer with the previous
           response but we shouldn't just keep repeating that if player
           leaves it unchanged; affects retry for empty input too */

/* not used */

/* empty tin */

/* not yet implemented... */
