// attrib.js — the hero's characteristics.
// C ref: src/attrib.c
//
// init_attr(75) hands out the points the role's attrbase[] does not already
// account for, one rnd_attr() draw per point, retrying when the chosen
// characteristic is already at its racial cap. So the number of rn2(100) calls
// depends on the role's base spread AND the race's attrmin/attrmax — a wrong
// race silently changes the draw count.
//
// vary_init_attr() then rolls rn2(20) for each of the six, and rn2(7) only for
// the ones that pass, so its count depends on the first six results.

import { game } from './gstate.js';
import { stagger, name_to_mon, type_is_pname } from './mondata.js';
import { shieldeff } from './display.js';
import { You, Your } from './pline.js';
import { pline, see_monsters } from './display.js';
import { UNENCUMBERED, OVERLOADED , LEFT_SIDE, RIGHT_SIDE,
         FROMEXPER, FROMRACE, FROMOUTSIDE, FROMFORM,
         Is_airlevel, TIMEOUT, I_SPECIAL } from './const.js';
import { strongmonst, throws_rocks } from './mondata.js';
import { OCLASSES, ONAMES } from './objects_data.js';
import { ART_OGRESMASHER } from './artilist_data.js';
import { rn2, rn1, rnd, d } from './rng.js';
import { role_abil, race_abil } from './role_data.js';
import { add_weapon_skill, lose_weapon_skill } from './weapon.js';
import { You_feel } from './pline.js';
import {
    A_STR, A_INT, A_WIS, A_DEX, A_CON, A_CHA,
    SATIATED, NOT_HUNGRY, HUNGRY, WEAK, FAINTING, FAINTED,
    MOD_ENCUMBER, HVY_ENCUMBER, EXT_ENCUMBER,
    LUCKMIN, LUCKMAX, G_UNIQ, KILLED_BY_AN, KILLED_BY, DIED, POISONING,
} from './const.js';
import { ATTKS, MFLAGS, PMNAMES, MONSYMS } from './monst_data.js';
import { Upolyd } from './const.js';
import { livelog_printf, impossible } from './pline.js';
import { LL_ALIGNMENT, A_CG_CONVERT, A_CG_HELM_ON, A_CG_HELM_OFF, A_CURRENT, Is_astralevel } from './const.js';
import { aligns } from './role_data.js';
import { summon_furies } from './makemon.js';
import { retouch_equipment, what_gives, is_art } from './artifact.js';
import { Hallucination, Blindfolded_only, Fumbling, Levitation, Flying, Fixed_abil,
         Poison_resistance, Half_gas_damage } from './youprop.js';
import { ysimple_name, bare_artifactname, the } from './objnam.js';
import { strstri } from './hacklib.js';
import { body_part, float_vs_flight } from './polyself.js';
import { Boots_on } from './do_wear.js';
import { FACE, something, ismnum, W_ARMC, W_ARMH, W_ARMF } from './const.js';
import { haseyes } from './mondata.js';
import { ART_EYES_OF_THE_OVERWORLD } from './artilist_data.js';

// include/you.h:247 Role_if()
export function Role_if(pm) {
    const m = game.urole?.mnum;
    return m === pm || m === PMNAMES[pm];
}

// src/hack.c:4295 weight_cap(). Restore temporary levitation overrides.
export function weight_cap() {
    const u = game.u;
    const props = u.uprops ||= {}, blocked = u.blocked ||= {};
    const save_ELev = props.LEVITATION || 0,
          save_BLev = blocked.LEVITATION || 0;

    // Boots confer properties before the dressing action finishes.
    if (game.afternmv === Boots_on && (save_ELev & W_ARMF) !== 0) {
        props.LEVITATION &= ~W_ARMF;
        float_vs_flight();
    }
    // Levitation still increases capacity when the floor blocks floating.
    blocked.LEVITATION = (blocked.LEVITATION | 0) & ~I_SPECIAL;

    /* include/weight.h:12,14: WT_WEIGHTCAP_STRCON, WT_WEIGHTCAP_SPARE */
    let carrcap = (25 * (acurrstr() + acurr(A_CON))) + 50;

    if (Upolyd(u)) {
        const ptr = game.youmonst.data;
        if (ptr.mlet === MONSYMS.S_NYMPH) {
            carrcap = 1000;
        } else if (!ptr.cwt) {
            carrcap = Math.trunc(carrcap * ptr.msize / 2);
        } else if (!strongmonst(ptr) || ptr.cwt > 1450) {
            carrcap = Math.trunc(carrcap * ptr.cwt / 1450);
        }
    }

    /* src/hack.c:4325 — levitating, on the Plane of Air, or riding a
       strong steed lifts the cap to MAX_CARR_CAP outright */
    if (Levitation() || Is_airlevel(u.uz)
        || (u.usteed && strongmonst(u.usteed.data))) {
        carrcap = 1000;             /* MAX_CARR_CAP */
    } else {
        if (carrcap > 1000)         /* MAX_CARR_CAP */
            carrcap = 1000;
        /* include/weight.h WT_WOUNDEDLEG_REDUCT (100) per wounded leg; the
           side bits live in EWounded_legs (worn-ring bits). Flying negates. */
        if (!Flying()) {
            if ((u.EWounded_legs || 0) & LEFT_SIDE)
                carrcap -= 100;
            if ((u.EWounded_legs || 0) & RIGHT_SIDE)
                carrcap -= 100;
        }
    }

    if ((props.LEVITATION || 0) !== save_ELev
        || (blocked.LEVITATION || 0) !== save_BLev) {
        props.LEVITATION = save_ELev;
        blocked.LEVITATION = save_BLev;
        float_vs_flight();
    }

    return Math.max(carrcap, 1);    /* never return 0 */
}

// src/hack.c inv_weight() — how far the hero is OVER capacity, negative when
// under it. Sets game.wc as a side effect, which calc_capacity reads, so the
// two cannot be reordered.
//
// It reads the CACHED obj.owt, as C does, not a fresh weight() call: an object
// whose weight has since been adjusted has an owt that no longer matches.
export function inv_weight() {
    let wt = 0;

    for (const otmp of game.invent || []) {
        if (otmp.oclass === OCLASSES.COIN_CLASS)
            wt += Math.trunc((otmp.quan + 50) / 100);
        else if (otmp.otyp !== ONAMES.BOULDER
                 || !throws_rocks(game.youmonst.data))
            wt += otmp.owt;
    }
    game.wc = weight_cap();
    return wt - game.wc;
}

// src/hack.c:4372 calc_capacity()
export function calc_capacity(xtra_wt) {
    const wt = inv_weight() + xtra_wt;

    if (wt <= 0)
        return UNENCUMBERED;
    if (game.wc <= 1)
        return OVERLOADED;
    return Math.min(Math.trunc((wt * 2) / game.wc) + 1, OVERLOADED);
}

// src/hack.c:4385 near_capacity()
export function near_capacity() {
    return calc_capacity(0);
}

// src/hack.c:4391 max_capacity() -- negative means that much weight can
// still be added before the absolute carrying limit is reached.
export function max_capacity() {
    const wt = inv_weight();
    return wt - (2 * game.wc);
}

// src/pickup.c:1978 encumber_msg() — announce a CHANGE in encumbrance.
//
// Nothing prints unless the capacity actually MOVED: go.oldcap is compared
// against the fresh near_capacity() and the two switches are for getting
// heavier and for getting lighter, with different wording for the same level.
// oldcap is then updated unconditionally, INCLUDING when it did not change,
// which is why the update sits outside both branches.
//
// The stagger() verb varies by polyform and is recorded; every other string
// is C's verbatim.
export async function encumber_msg() {
    const newcap = near_capacity();
    const oldcap = game.oldcap;

    {
        if (oldcap < newcap) {
            switch (newcap) {
            case 1:
                await Your('movements are slowed slightly because of your load.');
                break;
            case 2:
                await You('rebalance your load.  Movement is difficult.');
                break;
            case 3:
                await You(`${stagger(game.youmonst.data, 'stagger')
                    } under your heavy load.  Movement is very hard.`);
                break;
            default:
                await You(`${newcap === 4 ? 'can barely' : "can't even"}`
                          + ' move a handspan with this load!');
                break;
            }
            (game.disp ||= {}).botl = true;
        } else if (oldcap > newcap) {
            switch (newcap) {
            case 0:
                await Your('movements are now unencumbered.');
                break;
            case 1:
                await Your('movements are only slowed slightly by your load.');
                break;
            case 2:
                await You('rebalance your load.  Movement is still difficult.');
                break;
            case 3:
                await You(`${stagger(game.youmonst.data, 'stagger')
                    } under your load.  Movement is still very hard.`);
                break;
            }
            (game.disp ||= {}).botl = true;
        }
    }

    game.oldcap = newcap;
}

function note_unported_attrib(what) {
    (game.unported ||= new Set()).add(what);
}


// include/attrib.h — A_STR, A_INT, A_WIS, A_DEX, A_CON, A_CHA
export const A_MAX = 6;

export const ABASE = (i) => game.u.acurr.a[i];
export const setABASE = (i, v) => { game.u.acurr.a[i] = v; };
export const AMAX = (i) => game.u.amax.a[i];
const setAMAX = (i, v) => { game.u.amax.a[i] = v; };
const ATTRMIN = (i) => game.urace.attrmin[i];
/* include/attrib.h ABON — u.abon.a[i], the item/divine bonuses; nothing
   sets them yet so the accessor answers 0 */
const ABON = (i) => game.u.abon?.a?.[i] ?? 0;
const ATTRMAX = (i) => game.urace.attrmax[i];

// src/attrib.c:679 rnd_attr() — pick a characteristic by the role's attrdist
// weights. Returns A_MAX when the weights do not cover the draw, and the
// caller treats that as a retry.
function rnd_attr() {
    let x = rn2(100);
    let i;
    for (i = 0; i < A_MAX; ++i)
        if ((x -= game.urole.attrdist[i]) < 0)
            break;
    return i;
}

// src/attrib.c:695 init_attr_role_redist()
function init_attr_role_redist(np, addition) {
    let tryct = 0;
    const adj = addition ? 1 : -1;

    while ((addition ? (np > 0) : (np < 0)) && tryct < 100) {
        const i = rnd_attr();

        if (i >= A_MAX
            || (addition ? (ABASE(i) >= ATTRMAX(i))
                         : (ABASE(i) <= ATTRMIN(i)))) {
            tryct++;
            continue;
        }
        tryct = 0;
        setABASE(i, ABASE(i) + adj);
        setAMAX(i, AMAX(i) + adj);
        np -= adj;
    }
    return np;
}

// src/attrib.c:740 redist_attr(): polymorph leaves Int and Wis alone and
// perturbs the other four racial maxima by -2..+2.
export function redist_attr() {
    for (let i = 0; i < A_MAX; i++) {
        if (i === A_INT || i === A_WIS)
            continue;
        const oldmax = AMAX(i);
        const newmax = Math.max(ATTRMIN(i),
            Math.min(ATTRMAX(i), oldmax + rn2(5) - 2));
        setAMAX(i, newmax);
        setABASE(i, Math.max(ATTRMIN(i),
            Math.trunc(ABASE(i) * newmax / oldmax)));
    }
}

// src/attrib.c:714 init_attr()
export function init_attr(np) {
    game.u.acurr = { a: new Array(A_MAX).fill(0) };
    game.u.amax = { a: new Array(A_MAX).fill(0) };
    game.u.atemp = { a: new Array(A_MAX).fill(0) };
    game.u.atime = { a: new Array(A_MAX).fill(0) };
    /* C zeroes the whole struct u at startup, so aexe starts empty too;
       exercise() reads it every tenth move. */
    game.u.aexe = { a: new Array(A_MAX).fill(0) };

    for (let i = 0; i < A_MAX; i++) {
        const base = game.urole.attrbase[i];
        setABASE(i, base);
        setAMAX(i, base);
        np -= base;
    }

    /* distribute leftover points, then remove any overshoot */
    np = init_attr_role_redist(np, true);
    np = init_attr_role_redist(np, false);
}

// src/attrib.c:762 vary_init_attr()
export function vary_init_attr() {
    for (let i = 0; i < A_MAX; i++)
        if (!rn2(20)) {
            const xd = rn2(7) - 2;   /* biased variation */
            adjattrib(i, xd, true);
            if (ABASE(i) < AMAX(i))
                setAMAX(i, ABASE(i));
        }
}

// src/attrib.c:117 adjattrib(); the only draw is the rn2() that decides how
// much of the excess to take off AMAX when a decrease would go below the
// racial minimum.
export async function adjattrib(ndx, incr, msgflg) {
    /* src/attrib.c:11 — the "You feel <adj>!" adjective tables */
    const plusattr = ['strong', 'smart', 'wise',
                      'agile', 'tough', 'charismatic'];
    const minusattr = ['weak', 'stupid', 'foolish',
                       'clumsy', 'fragile', 'repulsive'];

    if (Fixed_abil() || !incr)
        return false;

    if ((ndx === A_INT || ndx === A_WIS) && game.u.uarmh
        && game.u.uarmh.otyp === ONAMES.DUNCE_CAP) {
        if (msgflg === 0)
            await Your('cap constricts briefly, then relaxes again.');
        return false;
    }

    const old_acurr = ACURR(ndx);
    const old_abase = ABASE(ndx);
    const old_amax = AMAX(ndx);
    let attrstr, abonflg;
    setABASE(ndx, ABASE(ndx) + incr);
    if (incr > 0) {
        if (ABASE(ndx) > AMAX(ndx)) {
            setAMAX(ndx, ABASE(ndx));
            if (AMAX(ndx) > ATTRMAX(ndx)) {
                setABASE(ndx, ATTRMAX(ndx));
                setAMAX(ndx, ATTRMAX(ndx));
            }
        }
        attrstr = plusattr[ndx];
        abonflg = (ABON(ndx) < 0);
    } else {
        if (ABASE(ndx) < ATTRMIN(ndx)) {
            const decr = rn2(ATTRMIN(ndx) - ABASE(ndx) + 1);
            setABASE(ndx, ATTRMIN(ndx));
            setAMAX(ndx, AMAX(ndx) - decr);
            if (AMAX(ndx) < ATTRMIN(ndx))
                setAMAX(ndx, ATTRMIN(ndx));
        }
        attrstr = minusattr[ndx];
        abonflg = (ABON(ndx) > 0);
    }
    if (ACURR(ndx) === old_acurr) {
        if (msgflg === 0 && game.flags?.verbose !== false) {
            if (ABASE(ndx) === old_abase && AMAX(ndx) === old_amax) {
                await pline(`You're ${abonflg ? 'currently' : 'already'} as ${
                    attrstr} as you can get.`);
            } else {
                const attrname = ['strength', 'intelligence', 'wisdom',
                                  'dexterity', 'constitution', 'charisma'];
                await Your(`innate ${attrname[ndx]} has ${
                    (incr > 0) ? 'improved' : 'declined'}.`);
            }
        }
        return false;
    }

    /* Any successful change also resets abuse / exercise level */
    if (game.u.aexe?.a) game.u.aexe.a[ndx] = 0;   /* AEXE(ndx) = 0 */

    (game.disp ||= {}).botl = true;
    if (msgflg <= 0)
        await You_feel(`${(incr > 1 || incr < -1) ? 'very ' : ''}${attrstr}!`);
    if (game.program_state?.in_moveloop
        && (ndx === A_STR || ndx === A_CON))
        await encumber_msg();
    return true;
}

// src/attrib.c:221 losestr() and :274 poison_strdmg(). Strength loss which
// would cross the racial floor becomes 3..6 HP damage per point. Those rolls
// happen before the remaining attribute reduction.
export async function losestr(num, knam, k_format) {
    const uhpmin = minuhpmax(1);
    const waspolyd = Upolyd(game.u);
    if (num <= 0 || ABASE(A_STR) < ATTRMIN(A_STR)) {
        await impossible(`losestr: ${ABASE(A_STR)} - ${num}`);
        return;
    }

    let ustr = ABASE(A_STR) - num;
    let damage = 0;
    while (ustr < ATTRMIN(A_STR)) {
        ++ustr;
        --num;
        damage += rn1(4, 3);
    }

    if (damage) {
        const { losehp } = await import('./hack.js');
        const { setuhpmax } = await import('./exper.js');
        await losehp(damage, knam || 'terminal frailty', knam ? k_format : KILLED_BY);
        if (Upolyd(game.u)) {
            setuhpmax(Math.max(game.u.mhmax - damage, 1), false);
        } else if (!waspolyd && game.u.uhpmax > uhpmin) {
            setuhpmax(Math.max(game.u.uhpmax - damage, uhpmin), false);
        }
        (game.disp ||= {}).botl = true;
    }

    if (num > 0 && (Upolyd(game.u) || !waspolyd))
        await adjattrib(A_STR, -num, 1);
}

export async function poison_strdmg(strloss, damage, knam, k_format) {
    await losestr(strloss, knam, k_format);
    const { losehp } = await import('./hack.js');
    await losehp(damage, knam, k_format);
}

// src/attrib.c:294 poisontell() and :317 poisoned(). Natural attacks,
// poisoned missiles, traps, and poison gas all reach this one outcome table.
async function poisontell(typ, exclaim) {
    const effects = [
        [You_feel, 'weaker'],
        [Your, 'brain is on fire'],
        [Your, 'judgement is impaired'],
        [Your, "muscles won't obey you"],
        [You_feel, 'very sick'],
        [You, 'break out in hives'],
    ];
    const effect = effects[typ];
    if (!effect)
        return;

    let msg = effect[1];
    if (typ === A_STR && ACURR(A_STR) === 125) /* STR19(25) */
        msg = 'innately weaker';
    else if (typ === A_CON && ACURR(A_CON) === 25)
        msg = 'sick inside';
    await effect[0](`${msg}${exclaim ? '!' : '.'}`);
}

export async function poisoned(reason, typ, pkiller, fatal, thrown_weapon) {
    const blast = reason === 'blast';

    if (!blast && !/poison/i.test(reason)) {
        const plural = reason.endsWith('s');
        await pline(`${/^[A-Z]/.test(reason) ? '' : 'The '}${reason} ${
            plural ? 'were' : 'was'} poisoned!`);
    }
    if (Poison_resistance()) {
        if (blast)
            await shieldeff(game.u.ux, game.u.uy);
        const { pline_The } = await import('./pline.js');
        await pline_The("poison doesn't seem to affect you.");
        return;
    }

    let killer = pkiller;
    let kprefix = KILLED_BY_AN;
    const mndx = name_to_mon(pkiller, null);
    if (ismnum(mndx) && (game.mons[mndx].geno & G_UNIQ)) {
        kprefix = KILLED_BY;
        if (!type_is_pname(game.mons[mndx]))
            killer = the(killer);
    } else if (/^(?:the |an |a )/i.test(killer)) {
        kprefix = KILLED_BY;
    }

    // C deliberately tests human HP here even while polymorphed.
    const outcome = !fatal ? 1 : rn2(fatal + (thrown_weapon ? 20 : 0));
    if (outcome === 0 && typ !== A_CHA) {
        let loss = 6 + d(4, 6);
        if (game.u.uhp <= loss) {
            game.u.uhp = -1;
            (game.disp ||= {}).botl = true;
            const { pline_The } = await import('./pline.js');
            await pline_The('poison was deadly...');
        } else {
            const olduhp = game.u.uhp;
            const newuhpmax = game.u.uhpmax - Math.trunc(loss / 2);
            const { setuhpmax } = await import('./exper.js');
            setuhpmax(Math.max(newuhpmax, minuhpmax(3)), true);
            loss = adjuhploss(loss, olduhp);

            const { losehp } = await import('./hack.js');
            await losehp(loss, killer, kprefix);
            if (await adjattrib(A_CON, typ !== A_CON ? -1 : -3, true))
                await poisontell(A_CON, true);
            if (typ !== A_CON && await adjattrib(typ, -3, true))
                await poisontell(typ, true);
        }
    } else if (outcome > 5) {
        let loss = thrown_weapon ? rnd(6) : rn1(10, 6);
        if ((blast || reason === 'gas cloud') && Half_gas_damage())
            loss = Math.trunc((loss + 1) / 2);
        const { losehp } = await import('./hack.js');
        await losehp(loss, killer, kprefix);
    } else {
        const loss = (thrown_weapon || !fatal) ? 1 : d(2, 2);
        if (await adjattrib(typ, -loss, true))
            await poisontell(typ, true);
    }

    if (game.u.uhp < 1) {
        game.killer.format = kprefix;
        game.killer.name = killer;
        const { done } = await import('./end.js');
        await done(/poison/i.test(killer) ? DIED : POISONING);
    }
    await encumber_msg();
}

// src/attrib.c:990 adjabil() — grant the intrinsics a role or race has earned
// by reaching `newlevel`. Draws nothing, but what it sets decides whether
// u_calc_moveamt() draws: Fast costs an rn2(3) every single turn.
export async function adjabil(oldlevel, newlevel) {
    const u = game.u;
    u.intrinsic ||= {};

    /* src/attrib.c:1030 — gaining an ability not already held from another
       source announces You_feel("<gainstr>!"); losing it announces losestr,
       or "less <gainstr>!" when there is none. Level-1 grants at character
       creation print nothing because oldlevel is 0 only during u_init, when
       the message window isn't live yet — C's init path passes (0, 1) before
       the game windows exist and the recordings show no such lines. */
    /* C stores the grant as a SOURCE BIT in the same intrinsic word the
       corpse-eaten FROMOUTSIDE grants use: role abilities set FROMEXPER,
       race abilities FROMRACE (attrib.c:1042 `mask`). from_what() reads the
       bits back to say "innately" vs "because of your experience". */
    const grant = async (table, mask) => {
        for (const [ulevel, ability, gainstr, losestr] of table) {
            const prevabil = u.intrinsic[ability] | 0;
            if (ulevel > oldlevel && ulevel <= newlevel) {
                const had = !!prevabil;
                u.intrinsic[ability] = (u.intrinsic[ability] | 0) | mask;
                if (!had && gainstr && oldlevel > 0)
                    await You_feel(`${gainstr}!`);
            } else if (ulevel > newlevel && ulevel <= oldlevel) {
                u.intrinsic[ability] = (u.intrinsic[ability] | 0) & ~mask;
                if (!u.intrinsic[ability])
                    delete u.intrinsic[ability];
                if (losestr && newlevel > 0)
                    await You_feel(`${losestr}!`);
                else if (gainstr && newlevel > 0)
                    await You_feel(`less ${gainstr}!`);
            }
            /* src/attrib.c:780 postadjabil(). Warning and see-invisible
               change how existing monsters are drawn immediately. */
            if (prevabil !== (u.intrinsic[ability] | 0) && u.ulevel
                && (ability === 'HWarning'
                    || ability === 'HSee_invisible'))
                await see_monsters();
        }
    };

    await grant(role_abil(game.flags.initrole ?? 0), FROMEXPER);
    const raceNoun = game.urace?.noun;
    await grant((raceNoun === 'elf' || raceNoun === 'orc')
                    ? race_abil(game.flags.initrace ?? 0) : [],
                FROMRACE);

    if (oldlevel > 0) {
        if (newlevel > oldlevel)
            await add_weapon_skill(newlevel - oldlevel);
        else
            lose_weapon_skill(oldlevel - newlevel);
    }
}

// src/attrib.c:815 check_innate_abil() — would the role/race table have
// granted this ability at the hero's current level? C matches by the
// ability word's address; the port matches by its key.
function check_innate_abil(abilKey, frommask) {
    const table = (frommask === FROMEXPER)
        ? role_abil(game.flags.initrole ?? 0)
        : race_abil(game.flags.initrace ?? 0);
    for (const [ulevel, ability] of table)
        if (ability === abilKey && (game.u.ulevel ?? 1) >= ulevel)
            return { ulevel };
    return null;
}

/* src/attrib.c:854 reasons for innate ability */
export const FROM_NONE = 0, FROM_ROLE_ABIL = 1, FROM_RACE_ABIL = 2,
             FROM_INTR = 3, FROM_EXP = 4, FROM_FORM = 5, FROM_LYCN = 6;

// src/attrib.c:863 innately()
function innately(abilKey) {
    let iptr;
    if ((iptr = check_innate_abil(abilKey, FROMEXPER)))
        return (iptr.ulevel === 1) ? FROM_ROLE_ABIL : FROM_EXP;
    if (check_innate_abil(abilKey, FROMRACE))
        return FROM_RACE_ABIL;
    const word = game.u.intrinsic?.[abilKey] | 0;
    if (word & FROMOUTSIDE)
        return FROM_INTR;
    if (word & FROMFORM)
        return FROM_FORM;
    return FROM_NONE;
}

/* include/youprop.h — the JS property model keeps the C's three words
   under different roots: game.u.intrinsic.HFoo (u.uprops[FOO].intrinsic),
   game.u.uprops.FOO (u.uprops[FOO].extrinsic, a worn-slot mask) and
   game.u.blocked.FOO.  This table is the H-name to property-key map. */
const EXTRINSIC_KEYS = {
    HFire_resistance: 'FIRE_RES', HCold_resistance: 'COLD_RES',
    HSleep_resistance: 'SLEEP_RES', HDisint_resistance: 'DISINT_RES',
    HShock_resistance: 'SHOCK_RES', HPoison_resistance: 'POISON_RES',
    HDrain_resistance: 'DRAIN_RES', HAntimagic: 'ANTIMAGIC',
    HAcid_resistance: 'ACID_RES', HStone_resistance: 'STONE_RES',
    HSick_resistance: 'SICK_RES', HInvulnerable: 'INVULNERABLE',
    HStun: 'STUNNED', HConfusion: 'CONFUSION', HBlinded: 'BLINDED',
    HDeaf: 'DEAF', HSick: 'SICK', HStoned: 'STONED', HStrangled: 'STRANGLED',
    HVomiting: 'VOMITING', HGlib: 'GLIB', HSlimed: 'SLIMED',
    HHallucination: 'HALLUC', HHalluc_resistance: 'HALLUC_RES',
    HFumbling: 'FUMBLING', HWounded_legs: 'WOUNDED_LEGS', HSleepy: 'SLEEPY',
    HHunger: 'HUNGER', HSee_invisible: 'SEE_INVIS', HTelepat: 'TELEPAT',
    HWarning: 'WARNING', HWarn_of_mon: 'WARN_OF_MON',
    HUndead_warning: 'WARN_UNDEAD', HSearching: 'SEARCHING',
    HClairvoyant: 'CLAIRVOYANT', HInfravision: 'INFRAVISION',
    HDetect_monsters: 'DETECT_MONSTERS', HBlnd_resist: 'BLND_RES',
    HAdorned: 'ADORNED', HInvis: 'INVIS', HDisplaced: 'DISPLACED',
    HStealth: 'STEALTH', HAggravate_monster: 'AGGRAVATE_MONSTER',
    HConflict: 'CONFLICT', HJumping: 'JUMPING', HTeleportation: 'TELEPORT',
    HTeleport_control: 'TELEPORT_CONTROL', HLevitation: 'LEVITATION',
    HFlying: 'FLYING', HWwalking: 'WWALKING', HSwimming: 'SWIMMING',
    HMagical_breathing: 'MAGICAL_BREATHING', HPasses_walls: 'PASSES_WALLS',
    HSlow_digestion: 'SLOW_DIGESTION', HHalf_spell_damage: 'HALF_SPDAM',
    HHalf_physical_damage: 'HALF_PHDAM', HRegeneration: 'REGENERATION',
    HEnergy_regeneration: 'ENERGY_REGENERATION', HProtection: 'PROTECTION',
    HProtection_from_shape_changers: 'PROT_FROM_SHAPE_CHANGERS',
    HPolymorph: 'POLYMORPH', HPolymorph_control: 'POLYMORPH_CONTROL',
    HUnchanging: 'UNCHANGING', HFast: 'FAST', HReflecting: 'REFLECTING',
    HFree_action: 'FREE_ACTION', HFixed_abil: 'FIXED_ABIL',
    HLifesaved: 'LIFESAVED',
};

// src/attrib.c:880 is_innate()
export function is_innate(propidx) {
    let innateness;

    /* innately() would report FROM_FORM for this; caller wants specificity */
    if (propidx === 'HDrain_resistance' && ismnum(game.u.ulycn))
        return FROM_LYCN;
    if (propidx === 'HFast' && Very_fast())
        return FROM_NONE; /* can't become very fast innately */
    if ((innateness = innately(propidx)) !== FROM_NONE)
        return innateness;
    if (propidx === 'HJumping' && Role_if(PMNAMES.PM_KNIGHT)
        /* knight has intrinsic jumping, but extrinsic is more versatile so
           ignore innateness if equipment is going to claim responsibility */
        && !game.u.uprops?.[EXTRINSIC_KEYS[propidx]])
        return FROM_ROLE_ABIL;
    if ((propidx === 'HBlinded' && !haseyes(game.youmonst.data))
        || (propidx === 'HBlnd_resist'
            && ((game.u.intrinsic?.HBlnd_resist | 0) & FROMFORM) !== 0))
        return FROM_FORM;
    return FROM_NONE;
}

// src/attrib.c:905 from_what() — the source of the attribute, appended to
// the ^X line; restricted to debug mode, like C.  A leading '-' on the
// property name is the C's negative propidx.
export function from_what(propidx /* special cases can have negative values */) {
    let buf = '';

    /*
     * Restrict the source of the attributes just to debug mode for now
     */
    if (game.wizard) {
        const because_of = (what) => ` because of ${what}`;

        if (propidx[0] !== '-') {
            let p;
            let obj = null;
            const innateness = is_innate(propidx);
            const HFast = game.u.intrinsic?.HFast | 0,
                  EFast = game.u.uprops?.FAST | 0;
            const HBlinded = game.u.intrinsic?.HBlinded | 0,
                  EBlinded = game.u.uprops?.BLINDED | 0;

            /*
             * Properties can be obtained from multiple sources and we
             * try to pick the most significant one.  Classification
             * priority is not set in stone; current precedence is:
             * "from the start" (from role or race at level 1),
             * "from outside" (eating corpse, divine reward, blessed potion),
             * "from experience" (from role or race at level 2+),
             * "from current form" (while polymorphed),
             * "from timed effect" (potion or spell),
             * "from worn/wielded equipment" (Firebrand, elven boots, &c),
             * "from carried equipment" (mainly quest artifacts).
             * There are exceptions.  Versatile jumping from spell or boots
             * takes priority over knight's innate but limited jumping.
             */
            if ((propidx === 'HBlinded' && game.u.uroleplay?.blind)
                || (propidx === 'HDeaf' && game.u.uroleplay?.deaf))
                buf = ' from birth';
            else if (innateness === FROM_ROLE_ABIL || innateness === FROM_RACE_ABIL)
                buf = ' innately';
            else if (innateness === FROM_INTR) /* [].intrinsic & FROMOUTSIDE */
                buf = ' intrinsically';
            else if (innateness === FROM_EXP)
                buf = ' because of your experience';
            else if (innateness === FROM_LYCN)
                buf = ' due to your lycanthropy';
            else if (innateness === FROM_FORM)
                buf = ' from your creature form';
            else if (propidx === 'HFast' && Very_fast())
                buf = because_of(
                        ((HFast & TIMEOUT) !== 0) ? 'a potion or spell'
                          : ((EFast & W_ARMF) !== 0 && game.u.uarmf?.dknown
                             && game.objects[game.u.uarmf.otyp].oc_name_known)
                              ? ysimple_name(game.u.uarmf) /* speed boots */
                                : EFast ? 'worn equipment'
                                  : something);
            else if (game.wizard
                     && (obj = what_gives(EXTRINSIC_KEYS[propidx])))
                buf = because_of(obj.oartifact
                                 ? bare_artifactname(obj)
                                 : ysimple_name(obj));
            else if (propidx === 'HBlinded' && Blindfolded_only())
                buf = because_of(ysimple_name(game.u.ublindf));
            else if (propidx === 'HBlinded' && game.u.ucreamed
                     && (HBlinded & TIMEOUT) === game.u.ucreamed
                     && !EBlinded && !(HBlinded & ~TIMEOUT))
                buf = `due to goop covering your ${body_part(FACE)}`;

            /* remove some verbosity and/or redundancy */
            if ((p = strstri(buf, ' pair of ')) >= 0)
                buf = buf.slice(0, p + 1) + buf.slice(p + 9); /* copynchars */
            else if (propidx === 'HStrangled'
                     && (p = strstri(buf, ' of strangulation')) >= 0)
                buf = buf.slice(0, p);

        } else { /* negative property index */
            /* if more blocking capabilities get implemented we'll need to
               replace this with what_blocks() comparable to what_gives() */
            switch (propidx.slice(1)) {
            case 'HBlinded':
                /* wearing the Eyes of the Overworld overrides blindness */
                if (game.u.blocked?.BLINDED
                    && is_art(game.u.ublindf, ART_EYES_OF_THE_OVERWORLD))
                    buf = because_of(bare_artifactname(game.u.ublindf));
                break;
            case 'HInvis':
                if ((game.u.blocked?.INVIS | 0) & W_ARMC)
                    buf = because_of(
                            ysimple_name(game.u.uarmc)); /* mummy wrapping */
                break;
            case 'HClairvoyant':
                if (game.wizard && ((game.u.blocked?.CLAIRVOYANT | 0) & W_ARMH))
                    buf = because_of(
                            ysimple_name(game.u.uarmh)); /* cornuthaum */
                break;
            }
        }

    } /*wizard*/
    return buf;
}

// include/youprop.h:
//     #define Fast      (HFast || EFast)
//     #define Very_fast ((HFast & ~INTRINSIC) || EFast)
// game.u.intrinsic.HFast carries role/race source bits and any timeout.
// Worn speed boots set uprops.FAST. Either a timeout or boots is very fast.
export const Fast = () => !!(game.u.intrinsic?.HFast || game.u.uprops?.FAST);
export const Very_fast = () => !!(((game.u.intrinsic?.HFast | 0) & TIMEOUT)
                                  || game.u.uprops?.FAST);

// include/attrib.h:25 ACURRSTR / ACURR(). Exceptional Strength is stored above
// 18 as 18/xx, and acurrstr() folds that back to a plain number.
// include/attrib.h:24 — #define ACURR(x) (acurr(x))
//
// It is the FUNCTION, not the array. Reading u.acurr.a[i] directly skips the
// abon/atemp terms and the 3..25 clamp, which is a different number whenever
// the hero is drained, boosted, or (as at makedog() time) not yet rolled.
export function ACURR(i) {
    return acurr(i);
}

export function acurrstr() {
    const str = ACURR(A_STR);

    if (str <= 18)
        return str;
    if (str <= 121)
        return 19 + Math.trunc(str / 50);
    return str - 100;
}

// src/attrib.c:486 AVAL — tune value for exercise gains.
const AVAL = 50;

// include/attrib.h:23 AEXE(x)
const AEXE = (i) => game.u.aexe.a[i];
const setAEXE = (i, v) => { game.u.aexe.a[i] = v; };

// src/attrib.c:490 exercise() — accumulate exercise or abuse of an attribute.
//
// The rn2(19) is the whole point: gain is harder at higher attribute values,
// 79% at 3 down to 0% at 18. It is spent whenever the accumulator is still
// under AVAL, so an ordinary hero pays it every tenth move through exerper().
export function exercise(i, inc_or_dec) {
    if (i === A_INT || i === A_CHA)
        return; /* can't exercise these */

    /* no physical exercise while polymorphed; the body's temporary */
    if (game.u.umonnum !== game.u.umonster && i !== A_WIS)
        return;

    if (Math.abs(AEXE(i)) < AVAL) {
        /*
         *      Law of diminishing returns (Part I):
         *
         *      Gain is harder at higher attribute values.
         *      79% at "3" --> 0% at "18"
         *      Loss is even at all levels (50%).
         *
         *      Note: *YES* ACURR is the right one to use.
         */
        setAEXE(i, AEXE(i) + (inc_or_dec ? (rn2(19) > ACURR(i) ? 1 : 0)
                                         : -rn2(2)));
    }
    if (game.moves > 0 && (i === A_STR || i === A_CON))
        return encumber_msg();
}

// src/attrib.c exerper() — the periodic accumulations, every 10 moves for
// hunger and encumbrance and every 5 for status.
export function exerper() {
    if (!(game.moves % 10)) {
        /* Hunger Checks */
        const hs = (game.u.uhunger > 1000) ? SATIATED
                 : (game.u.uhunger > 150) ? NOT_HUNGRY
                 : (game.u.uhunger > 50) ? HUNGRY
                 : (game.u.uhunger > 0) ? WEAK
                 : FAINTING;

        switch (hs) {
        case SATIATED:
            exercise(A_DEX, false);
            if (Role_if('PM_MONK'))
                exercise(A_WIS, false);
            break;
        case NOT_HUNGRY:
            exercise(A_CON, true);
            break;
        case WEAK:
            exercise(A_STR, false);
            if (Role_if('PM_MONK')) /* fasting */
                exercise(A_WIS, true);
            break;
        case FAINTING:
        case FAINTED:
            exercise(A_CON, false);
            break;
        }

        /* Encumbrance Checks */
        switch (near_capacity()) {
        case MOD_ENCUMBER:
            exercise(A_STR, true);
            break;
        case HVY_ENCUMBER:
            exercise(A_STR, true);
            exercise(A_DEX, false);
            break;
        case EXT_ENCUMBER:
            exercise(A_DEX, false);
            exercise(A_CON, false);
            break;
        }
    }

    /* status checks */
    if (!(game.moves % 5)) {
        /* Every one of these is driven by an intrinsic or affliction the hero
           cannot have before the property subsystem lands, so none can fire
           yet. They are written out rather than elided so the order of draws
           is already right when it does. */
        /* src/attrib.c — HClairvoyant & (INTRINSIC|TIMEOUT) and plain
           HRegeneration: INTRINSIC-only masks. A worn ring's extrinsic
           grant (uprops) must NOT trigger these. */
        if (game.u.intrinsic?.HClairvoyant
            && !game.u.uprops?.BLOCKED_CLAIRVOYANT)
            exercise(A_WIS, true);
        if (game.u.intrinsic?.HRegeneration)
            exercise(A_STR, true);
        if (game.u.uprops?.SICK || game.u.uprops?.VOMITING)
            exercise(A_CON, false);
        /* src/attrib.c:579 uses active Confusion or Hallucination;
           hallucination resistance suppresses this exercise penalty. */
        if (game.u.intrinsic?.HConfusion || game.u.uprops?.CONFUSION
            || Hallucination())
            exercise(A_WIS, false);
        /* src/attrib.c:581 reads HStun directly. C's Stunned aliases HStun;
           the port's flat STUNNED entry is compatibility state, not a
           separate extrinsic source. */
        if ((((game.u.intrinsic?.HWounded_legs || 0) > 0
              || (game.u.EWounded_legs || 0)) && !game.u.usteed)
            || Fumbling() || game.u.intrinsic?.HStun)
            exercise(A_DEX, false);
    }
}

// src/attrib.c exerchk() — apply the accumulated exercise when due.
export async function exerchk() {
    globalThis.__EC = (globalThis.__EC ?? 0) + 1;
    /*  Check out the periodic accumulations */
    exerper();

    /*  Are we ready for a test? */
    if (game.moves >= game.context.next_attrib_check && !game.multi) {
        for (let i = 0; i < A_MAX; i++) {
            let ax = AEXE(i);
            if (!ax)
                continue;

            const mod_val = Math.sign(ax);
            const lolim = ATTRMIN(i);
            const hilim = Math.min(ATTRMAX(i), 18);
            if (ax < 0 ? ABASE(i) <= lolim : ABASE(i) >= hilim) {
                setAEXE(i, Math.trunc(Math.abs(ax) / 2) * mod_val);
                continue;
            }
            if (game.u.umonnum !== game.u.umonster && i !== A_WIS) {
                setAEXE(i, Math.trunc(Math.abs(ax) / 2) * mod_val);
                continue;
            }

            const target = i !== A_WIS
                ? Math.trunc(Math.abs(ax) * 2 / 3) : Math.abs(ax);
            if (rn2(AVAL) <= target
                && await adjattrib(i, mod_val, -1)) {
                setAEXE(i, 0);
                ax = 0;
                await You(`${mod_val > 0 ? 'must have been' : "haven't been"} ${
                    [
                        ['exercising diligently', 'exercising properly'],
                        [null, null],
                        ['very observant', 'paying attention'],
                        ['working on your reflexes', 'working on reflexes lately'],
                        ['leading a healthy life-style', 'watching your health'],
                        [null, null],
                    ][i][mod_val > 0 ? 0 : 1]}.`);
            }
            setAEXE(i, Math.trunc(Math.abs(ax) / 2) * mod_val);
        }
        game.context.next_attrib_check += rn1(200, 800);
    }
}

// src/attrib.c:1200 acurr() — a characteristic's effective value.
//
// This is NOT a read of u.acurr.a[]. It sums three arrays and then CLAMPS,
// and the floor is a hardcoded 3, not the racial ATTRMIN:
//
//     result = (tmp >= 25) ? 25 : (tmp <= 3) ? 3 : tmp;
//
// The floor is what makes initedog() work. newgame() calls makedog() before
// u_init_inventory_attrs(), so u.acurr is still zeroed when the starting pet
// reads ACURR(A_CHA) for its apport -- and gets 3, not 0. Reading the array
// directly would give 0, `apport > rn2(8)` would never pass, dog_goal would
// never settle on a goal, and every later object in the search box would spend
// another rn2(8) that C does not.
//
// Strength is encoded differently (3..18, then 19..118 for 18/xx, then
// 119..125), which is why it skips the shared clamp.
export function acurr(chridx) {
    const a = (o) => (o?.a?.[chridx] ?? 0);
    const tmp = a(game.u.abon) + a(game.u.atemp) + a(game.u.acurr);
    let result = 0;

    if (chridx === A_STR) {
        if (tmp >= STR19(25)
            || game.u.uarmg?.otyp === ONAMES.GAUNTLETS_OF_POWER)
            result = STR19(25);         /* 125 */
        else
            result = Math.max(tmp, 3);
    } else if (chridx === A_CHA) {
        if (tmp < 18 && (game.youmonst?.data?.mlet === MONSYMS.S_NYMPH
                         || game.u.umonnum === PMNAMES.PM_AMOROUS_DEMON))
            result = 18;
    } else if (chridx === A_CON) {
        if (game.u.uwep?.oartifact === ART_OGRESMASHER)
            result = 25;
    } else if (chridx === A_INT || chridx === A_WIS) {
        if (game.u.uarmh?.otyp === ONAMES.DUNCE_CAP)
            result = 6;
    } else if (chridx === A_DEX) {
        ; /* there aren't any special cases for dexterity */
    }

    if (result === 0)                   /* none of the special cases applied */
        result = (tmp >= 25) ? 25 : (tmp <= 3) ? 3 : tmp;

    return result;
}

// include/attrib.h STR19()
const STR19 = (y) => (100 + y);

// src/attrib.c:411 change_luck() — adjust luck, clamped to LUCKMIN..LUCKMAX.
//
// The clamps are one-sided on purpose: a value already past a bound in the
// wrong direction is left alone, because only the sign-matching test fires.
export function change_luck(n) {
    game.u.uluck += n;
    if (game.u.uluck < 0 && game.u.uluck < LUCKMIN)
        game.u.uluck = LUCKMIN;
    if (game.u.uluck > 0 && game.u.uluck > LUCKMAX)
        game.u.uluck = LUCKMAX;
}

// src/attrib.c:1298 adjalign() — move the hero's alignment record.
//
// Note the asymmetry, which is the whole point of the function: a NEGATIVE
// adjustment also raises ualign.abuse and only lowers the record if the new
// value is genuinely lower, while a positive one raises the record and caps it
// at ALIGNLIM. It is not `record += n`.
//
// src/mon.c:5922 adj_erinys() makes erinyes progressively more dangerous as
// alignment abuse rises. game.mons is only a shallow copy of MONS_INIT, so
// clone mattk before changing it to keep the next game at its baseline values.
export function adj_erinys(abuse) {
    const pm = game.mons[PMNAMES.PM_ERINYS];

    pm.mattk = pm.mattk.map(attack => [...attack]);
    if (abuse > 5)
        pm.mflags1 |= MFLAGS.M1_SEE_INVIS;
    if (abuse > 10)
        pm.mflags1 |= MFLAGS.M1_AMPHIBIOUS;
    if (abuse > 15)
        pm.mflags1 |= MFLAGS.M1_FLY;
    if (abuse > 20)
        pm.mattk[0][2] = 3;
    if (abuse > 25)
        pm.mflags1 |= MFLAGS.M1_REGEN;
    if (abuse > 30)
        pm.mflags1 |= MFLAGS.M1_TPORT_CNTRL;
    if (abuse > 35)
        pm.mattk[1] = [ATTKS.AT_WEAP, ATTKS.AD_DRST, 3, 4];
    if (abuse > 40)
        pm.mflags1 |= MFLAGS.M1_TPORT;
    if (abuse > 50)
        pm.mattk[2] = [ATTKS.AT_MAGC, ATTKS.AD_SPEL, 3, 4];

    pm.mlevel = Math.min(7 + abuse, 50);
    pm.difficulty = Math.min(10 + Math.trunc(abuse / 3), 25);
}

export function adjalign(n) {
    const ua = game.u.ualign;
    const newalign = ua.record + n;

    if (n < 0) {
        const newabuse = (ua.abuse || 0) - n;

        if (newalign < ua.record)
            ua.record = newalign;
        if (newabuse > (ua.abuse || 0)) {
            ua.abuse = newabuse;
            adj_erinys(newabuse);
        }
    } else if (newalign > ua.record) {
        ua.record = newalign;
        const lim = ALIGNLIM();
        if (ua.record > lim)
            ua.record = lim;
    }
}

/* include/align.h:17 ALIGNLIM — the cap on ualign.record. NOT a constant: it
   is 10 + moves/200, so it GROWS as the game runs. Writing it as a flat 10,
   which the first draft of this did, caps a long game's alignment too low. */
const ALIGNLIM = () => 10 + Math.trunc((game.moves || 0) / 200);

// src/attrib.c:1147 minuhpmax(), the smallest acceptable u.uhpmax.
export function minuhpmax(altmin) {
    if (altmin < 1)
        altmin = 1;
    return Math.max(game.u.ulevel, altmin);
}

// src/attrib.c:1182 adjuhploss(), trim a pending hp loss by however much
// current hp already dropped when uhpmax shrank.
export function adjuhploss(loss, olduhp) {
    if (!Upolyd(game.u)) {
        if (game.u.uhp < olduhp)
            loss -= (olduhp - game.u.uhp);
    } else {
        if (game.u.mh < olduhp)
            loss -= (olduhp - game.u.mh);
    }
    return Math.max(loss, 1);
}

/* include/attrib.h:36 STR18() */
const STR18 = (x) => (18 + x); /* 18/xx */

// src/attrib.c gainstr(); strength from giants (incr 0) or royal jelly
export async function gainstr(otmp, incr, givemsg) {
    let num = incr;

    if (!num) {
        if (ABASE(A_STR) < 18)
            num = (rn2(4) ? 1 : rnd(6));
        else if (ABASE(A_STR) < STR18(85))
            num = rnd(10);
        else
            num = 1;
    }
    await adjattrib(A_STR, (otmp && otmp.cursed) ? -num : num,
                    givemsg ? -1 : 1);
}

// src/attrib.c:1320 uchangealign() — change hero's alignment type, possibly
// losing use of artifacts. `reason` is A_CG_CONVERT, A_CG_HELM_ON, or
// A_CG_HELM_OFF.
export async function uchangealign(newalign, reason) {
    const oldalign = game.u.ualign.type;

    game.u.ublessed = 0; /* lose divine protection */
    /* You/Your/pline message with call flush_screen(), triggering bot(),
       so the actual data change needs to come before the message */
    (game.disp ||= {}).botl = true; /* status line needs updating */
    if (reason === A_CG_CONVERT) {
        /* conversion via altar */
        livelog_printf(LL_ALIGNMENT,
                       `permanently converted to ${aligns[1 - newalign].adj}`);
        game.u.ualignbase[A_CURRENT] = newalign;
        /* worn helm of opposite alignment might block change */
        if (!game.u.uarmh
            || game.u.uarmh.otyp !== ONAMES.HELM_OF_OPPOSITE_ALIGNMENT)
            game.u.ualign.type = game.u.ualignbase[A_CURRENT];
        await You(`have a ${(game.u.ualign.type !== oldalign) ? 'sudden ' : ''
                   }sense of a new direction.`);
    } else {
        /* putting on or taking off a helm of opposite alignment */
        game.u.ualign.type = newalign;
        if (reason === A_CG_HELM_ON) {
            adjalign(-7); /* for abuse -- record will be cleared shortly */
            await Your(`mind oscillates ${Hallucination() ? 'wildly'
                                                           : 'briefly'}.`);
            const { make_confused } = await import('./potion.js');
            await make_confused(rn1(2, 3), false);
            if (Is_astralevel(game.u.uz)
                || rn2(50) < (game.u.ualign.abuse || 0))
                await summon_furies(Is_astralevel(game.u.uz) ? 0 : 1);
            /* don't livelog taking it back off */
            livelog_printf(LL_ALIGNMENT,
                           `used a helm to turn ${aligns[1 - newalign].adj}`);
        } else if (reason === A_CG_HELM_OFF) {
            await Your(`mind is ${Hallucination()
                ? 'much of a muchness' : 'back in sync with your body'}.`);
        }
    }
    if (game.u.ualign.type !== oldalign) {
        game.u.ualign.record = 0; /* slate is wiped clean */
        await retouch_equipment(0);
    }
}
