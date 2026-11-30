// role.js — role / race / gender / alignment compatibility and selection.
// C ref: src/role.c
//
// The tables themselves are generated from src/role.c into js/role_data.js by
// tools/gen-roledata.mjs, with the `allow` bitmasks already resolved to
// numbers.
//
// In sessions whose rc does not pin role/race/gender/alignment, these pickers
// are the *first* thing to draw a random number — before o_init. Their argument
// values are visible in the recordings, e.g. seed0002 begins
// `rn2(13) @ pick_role` / `rn2(2) @ pick_race` / `rn2(2) @ pick_gend` /
// `rn2(1) @ pick_align`.

import { game } from './gstate.js';
import { ROLE_CHAOTIC, ROLE_LAWFUL, ROLE_NEUTRAL, ROLE_MALE, ROLE_FEMALE, ROLE_NEUTER, BP_ALIGN, BP_GEND, BP_RACE, BP_ROLE, NUM_BP } from './const.js';
import { s_suffix, strsubst, strkitten, strstri } from './hacklib.js';
import { rn2 } from './rng.js';
import { roles, races, genders, aligns } from './role_data.js';
import { mons as MONS_INIT, NUMMONS, PMNAMES, MSOUND, MFLAGS } from './monst_data.js';
import { ONAMES, SKILLS } from './objects_data.js';

// include/monflag.h — msound is a number in the generated table. Assigning the
// C identifier as a *string* here would make every `ptr.msound === MS_LEADER`
// test in makemon.c/peace_minded() silently false. See docs/plan/NOTES.md.
const { MS_LEADER, MS_NEMESIS } = MSOUND;

// include/you.h
export const ROLE_NONE = -1;
export const ROLE_RANDOM = -2;
const ROLE_RACEMASK = 0x0ff8;   /* allowable races */
const ROLE_GENDMASK = 0xf000;   /* allowable genders */
const ROLE_ALIGNMASK = 0x07;    /* AM_MASK, include/align.h:33 */
/* number of *player-selectable* genders and alignments — the tables carry more
   (a "group" gender, an "unaligned" alignment) that players cannot pick. */
const ROLE_GENDERS = 2;
const ROLE_ALIGNS = 3;

// include/hack.h:1301
export const PICK_RANDOM = 0;
export const PICK_RIGID = 1;

// IndexOkT(i, tab) — is i a valid index into a NUL-terminated table? Our
// generated tables already exclude the terminator, so length is the count of
// real entries.
const IndexOkT = (i, tab) => i >= 0 && i < tab.length;

// gr.rfilter — the set of roles/races/genders/alignments the player has ruled
// out from the '~' menu during character selection. Kept as C-shaped state
// because ok_role()/ok_race()/ok_gend()/ok_align() consult it directly and
// every rigid_role_checks() draw depends on what it excludes.
export const rfilter = { roles: new Array(roles.length).fill(0), mask: 0 };

// Every module-scoped C global that outlives a single game has to be zeroed
// between segments, because the judge runs all 44 sessions in ONE process where
// the C ran 44 separate ones. gr.rfilter is the case that bit: a session that
// used the '~' menu left its filter set for whatever ran next, so the corpus
// score depended on session order.
export function reset_role_globals() {
    rfilter.roles.fill(0);
    rfilter.mask = 0;
    game.mons = null;
}

// src/role.c:1290 clearrolefilter()
export function clearrolefilter(which) {
    switch (which) {
    case RS_filter:
        rfilter.mask = 0;   /* race, gender and alignment filters */
        /* FALLTHRU */
    case RS_ROLE:
        rfilter.roles.fill(0);
        break;
    case RS_RACE:
        rfilter.mask &= ~ROLE_RACEMASK;
        break;
    case RS_GENDER:
        rfilter.mask &= ~ROLE_GENDMASK;
        break;
    case RS_ALGNMNT:
        rfilter.mask &= ~ROLE_ALIGNMASK;
        break;
    default:
        break;
    }
}

// src/role.c:1268 setrolefilter() — the menu returns the NAME string of each
// unacceptable choice, and this works out which of the four tables it came from.
export function setrolefilter(bufp) {
    let i;
    if ((i = str2role(bufp)) !== ROLE_NONE && i !== ROLE_RANDOM)
        rfilter.roles[i] = 1;
    else if ((i = str2race(bufp)) !== ROLE_NONE && i !== ROLE_RANDOM)
        rfilter.mask |= races[i].selfmask;
    else if ((i = str2gend(bufp)) !== ROLE_NONE && i !== ROLE_RANDOM)
        rfilter.mask |= genders[i].allow;
    else if ((i = str2align(bufp)) !== ROLE_NONE && i !== ROLE_RANDOM)
        rfilter.mask |= aligns[i].allow;
    else
        return false;
    return true;
}

// src/role.c:1314 gotrolefilter()
export function gotrolefilter() {
    if (rfilter.mask) return true;
    for (let i = 0; i < roles.length; ++i)
        if (rfilter.roles[i]) return true;
    return false;
}

// include/winprocs.h:308-313
const RS_ROLE = 1, RS_RACE = 2, RS_GENDER = 3, RS_ALGNMNT = 4, RS_filter = 5;

// src/role.c:971 ok_role() — is rolenum compatible with any
// racenum/gendnum/alignnum constraints?
export function ok_role(rolenum, racenum, gendnum, alignnum) {
    let i, allow;

    if (IndexOkT(rolenum, roles)) {
        if (rfilter.roles[rolenum])
            return false;
        allow = roles[rolenum].allow;
        if (IndexOkT(racenum, races)
            && !(allow & races[racenum].allow & ROLE_RACEMASK))
            return false;
        if (gendnum >= 0 && gendnum < ROLE_GENDERS
            && !(allow & genders[gendnum].allow & ROLE_GENDMASK))
            return false;
        if (alignnum >= 0 && alignnum < ROLE_ALIGNS
            && !(allow & aligns[alignnum].allow & ROLE_ALIGNMASK))
            return false;
        return true;
    } else {
        /* random; check whether any selection is possible */
        for (i = 0; i < roles.length; i++) {
            if (rfilter.roles[i])
                continue;
            allow = roles[i].allow;
            if (IndexOkT(racenum, races)
                && !(allow & races[racenum].allow & ROLE_RACEMASK))
                continue;
            if (gendnum >= 0 && gendnum < ROLE_GENDERS
                && !(allow & genders[gendnum].allow & ROLE_GENDMASK))
                continue;
            if (alignnum >= 0 && alignnum < ROLE_ALIGNS
                && !(allow & aligns[alignnum].allow & ROLE_ALIGNMASK))
                continue;
            return true;
        }
        return false;
    }
}

// src/role.c:1015 pick_role()
export function pick_role(racenum, gendnum, alignnum, pickhow) {
    let i;
    let roles_ok = 0;
    const set = [];

    for (i = 0; i < roles.length; i++) {
        if (ok_role(i, racenum, gendnum, alignnum)
            && ok_race(i, (racenum >= 0) ? racenum : ROLE_RANDOM,
                       gendnum, alignnum)
            && ok_gend(i, racenum,
                       (gendnum >= 0) ? gendnum : ROLE_RANDOM, alignnum)
            && ok_align(i, racenum,
                        gendnum, (alignnum >= 0) ? alignnum : ROLE_RANDOM))
            set[roles_ok++] = i;
    }
    if (roles_ok === 0 || (roles_ok > 1 && pickhow === PICK_RIGID))
        return ROLE_NONE;
    return set[rn2(roles_ok)];
}

// src/role.c:1037 ok_race()
export function ok_race(rolenum, racenum, gendnum, alignnum) {
    let i, allow;

    if (IndexOkT(racenum, races)) {
        if (rfilter.mask & races[racenum].selfmask)
            return false;
        allow = races[racenum].allow;
        if (IndexOkT(rolenum, roles)
            && !(allow & roles[rolenum].allow & ROLE_RACEMASK))
            return false;
        if (gendnum >= 0 && gendnum < ROLE_GENDERS
            && !(allow & genders[gendnum].allow & ROLE_GENDMASK))
            return false;
        if (alignnum >= 0 && alignnum < ROLE_ALIGNS
            && !(allow & aligns[alignnum].allow & ROLE_ALIGNMASK))
            return false;
        return true;
    } else {
        /* random; check whether any selection is possible */
        for (i = 0; i < races.length; i++) {
            if (rfilter.mask & races[i].selfmask)
                continue;
            allow = races[i].allow;
            if (IndexOkT(rolenum, roles)
                && !(allow & roles[rolenum].allow & ROLE_RACEMASK))
                continue;
            if (gendnum >= 0 && gendnum < ROLE_GENDERS
                && !(allow & genders[gendnum].allow & ROLE_GENDMASK))
                continue;
            if (alignnum >= 0 && alignnum < ROLE_ALIGNS
                && !(allow & aligns[alignnum].allow & ROLE_ALIGNMASK))
                continue;
            return true;
        }
        return false;
    }
}

// src/role.c:1081 pick_race()
export function pick_race(rolenum, gendnum, alignnum, pickhow) {
    let i;
    let races_ok = 0;

    for (i = 0; i < races.length; i++) {
        if (ok_race(rolenum, i, gendnum, alignnum))
            races_ok++;
    }
    if (races_ok === 0 || (races_ok > 1 && pickhow === PICK_RIGID))
        return ROLE_NONE;
    races_ok = rn2(races_ok);
    for (i = 0; i < races.length; i++) {
        if (ok_race(rolenum, i, gendnum, alignnum)) {
            if (races_ok === 0)
                return i;
            else
                races_ok--;
        }
    }
    return ROLE_NONE;
}

// src/role.c:1107 ok_gend() — gender and alignment are not comparable
// (and also not constrainable), so alignnum is unused.
export function ok_gend(rolenum, racenum, gendnum, alignnum) {
    let i, allow;

    if (gendnum >= 0 && gendnum < ROLE_GENDERS) {
        if (rfilter.mask & genders[gendnum].allow)
            return false;
        allow = genders[gendnum].allow;
        if (IndexOkT(rolenum, roles)
            && !(allow & roles[rolenum].allow & ROLE_GENDMASK))
            return false;
        if (IndexOkT(racenum, races)
            && !(allow & races[racenum].allow & ROLE_GENDMASK))
            return false;
        return true;
    } else {
        /* random; check whether any selection is possible */
        for (i = 0; i < ROLE_GENDERS; i++) {
            if (rfilter.mask & genders[i].allow)
                continue;
            allow = genders[i].allow;
            if (IndexOkT(rolenum, roles)
                && !(allow & roles[rolenum].allow & ROLE_GENDMASK))
                continue;
            if (IndexOkT(racenum, races)
                && !(allow & races[racenum].allow & ROLE_GENDMASK))
                continue;
            return true;
        }
        return false;
    }
}

// src/role.c:1146 pick_gend()
export function pick_gend(rolenum, racenum, alignnum, pickhow) {
    let i;
    let gends_ok = 0;

    for (i = 0; i < ROLE_GENDERS; i++) {
        if (ok_gend(rolenum, racenum, i, alignnum))
            gends_ok++;
    }
    if (gends_ok === 0 || (gends_ok > 1 && pickhow === PICK_RIGID))
        return ROLE_NONE;
    gends_ok = rn2(gends_ok);
    for (i = 0; i < ROLE_GENDERS; i++) {
        if (ok_gend(rolenum, racenum, i, alignnum)) {
            if (gends_ok === 0)
                return i;
            else
                gends_ok--;
        }
    }
    return ROLE_NONE;
}

// src/role.c:1172 ok_align() — gendnum unused, see ok_gend().
export function ok_align(rolenum, racenum, gendnum, alignnum) {
    let i, allow;

    if (alignnum >= 0 && alignnum < ROLE_ALIGNS) {
        if (rfilter.mask & aligns[alignnum].allow)
            return false;
        allow = aligns[alignnum].allow;
        if (IndexOkT(rolenum, roles)
            && !(allow & roles[rolenum].allow & ROLE_ALIGNMASK))
            return false;
        if (IndexOkT(racenum, races)
            && !(allow & races[racenum].allow & ROLE_ALIGNMASK))
            return false;
        return true;
    } else {
        /* random; check whether any selection is possible */
        for (i = 0; i < ROLE_ALIGNS; i++) {
            if (rfilter.mask & aligns[i].allow)
                continue;
            allow = aligns[i].allow;
            if (IndexOkT(rolenum, roles)
                && !(allow & roles[rolenum].allow & ROLE_ALIGNMASK))
                continue;
            if (IndexOkT(racenum, races)
                && !(allow & races[racenum].allow & ROLE_ALIGNMASK))
                continue;
            return true;
        }
        return false;
    }
}

// src/role.c:1211 pick_align()
export function pick_align(rolenum, racenum, gendnum, pickhow) {
    let i;
    let aligns_ok = 0;

    for (i = 0; i < ROLE_ALIGNS; i++) {
        if (ok_align(rolenum, racenum, gendnum, i))
            aligns_ok++;
    }
    if (aligns_ok === 0 || (aligns_ok > 1 && pickhow === PICK_RIGID))
        return ROLE_NONE;
    aligns_ok = rn2(aligns_ok);
    for (i = 0; i < ROLE_ALIGNS; i++) {
        if (ok_align(rolenum, racenum, gendnum, i)) {
            if (aligns_ok === 0)
                return i;
            else
                aligns_ok--;
        }
    }
    return ROLE_NONE;
}

// include/monflag.h:138-140
const {
    M2_MALE, M2_FEMALE, M2_NEUTER, M2_PEACEFUL, M2_HOSTILE,
    M2_NASTY, M2_STALK, M3_CLOSE, M3_WANTSARTI, M3_WAITFORU,
} = MFLAGS;
const NON_PM = -1;

// include/mondata.h — the gender predicates role_init() branches on.
const is_male   = (pm) => !!(pm.mflags2 & M2_MALE);
const is_female = (pm) => !!(pm.mflags2 & M2_FEMALE);
const is_neuter = (pm) => !!(pm.mflags2 & M2_NEUTER);

// role_init() mutates mons[] (msound, mflags2, mflags3, maligntyp) for the
// quest leader and nemesis, so the table has to be per-game state rather than
// the shared generated one.
export function reset_mons() {
    game.mons = MONS_INIT.map(m => ({ ...m }));
    // Phase2 API: native indexes and random-generation bounds stay fixed.
    const additions = game.extensionHost?.types.monsters ?? [];
    game.mons.splice(NUMMONS, 0,
                     ...additions.map(type => structuredClone(type.data)));
    return game.mons;
}

// Resolve a PM_ name from the generated role table into a mons[] index.
function pmIndex(v) {
    if (v === 'NON_PM' || v === null || v === undefined) return NON_PM;
    if (typeof v === 'number') return v;
    const i = PMNAMES[v];
    return i === undefined ? NON_PM : i;
}

// src/role.c:2029 randrole()
export function randrole() {
    return rn2(roles.length);
}

// src/role.c:1980 role_init()
//
// Runs after o_init and before the nhlib.lua align shuffle. It draws in three
// places, and 13 of the 44 public sessions diverge here if it is missing:
//
//   - quest leader gender, when the leader monster has no fixed gender
//   - quest nemesis gender, likewise
//   - the pantheon fixup loop, which spins randrole() until it finds a role
//     with a lawful god. Priest has lgod = 0, so Priest games always enter it.
//
// The quest guardian block mutates mons[] but makes no draw.
export function role_init(initrole, initalign) {
    /* Check both initial and current gender for a new game.
       On restore, assume flags.female is correct. */
    if (game.pantheon === undefined || game.pantheon === -1) {
        if (!validgend(initrole, game.flags.initrace, game.flags.female ? 1 : 0))
            game.flags.female = !game.flags.female;
    }
    if (!validgend(initrole, game.flags.initrace, game.flags.initgend))
        game.flags.initgend = game.flags.female ? 1 : 0;

    if (!game.mons) reset_mons();
    const mons = game.mons;
    const urole = roles[initrole];
    const alignmnt = aligns[initalign].value;
    let pm;

    /* Fix up the quest leader */
    const ldrnum = pmIndex(urole.ldrnum);
    if (ldrnum !== NON_PM) {
        pm = mons[ldrnum];
        pm.msound = MS_LEADER;
        pm.mflags2 |= M2_PEACEFUL;
        pm.mflags3 |= M3_CLOSE;
        pm.maligntyp = alignmnt * 3;
        /* if gender is random, we choose it now instead of waiting
           until the leader monster is created */
        game.quest_ldrgend =
            is_neuter(pm) ? 2 : is_female(pm) ? 1 : is_male(pm)
                                                        ? 0
                                                        : (rn2(100) < 50 ? 1 : 0);
    }

    /* Fix up the quest guardians — no draw here */
    const guardnum = pmIndex(urole.guardnum);
    if (guardnum !== NON_PM) {
        pm = mons[guardnum];
        pm.mflags2 |= M2_PEACEFUL;
        pm.maligntyp = alignmnt * 3;
    }

    /* Fix up the quest nemesis */
    const neminum = pmIndex(urole.neminum);
    if (neminum !== NON_PM) {
        pm = mons[neminum];
        pm.msound = MS_NEMESIS;
        pm.mflags2 &= ~M2_PEACEFUL;
        pm.mflags2 |= (M2_NASTY | M2_STALK | M2_HOSTILE);
        pm.mflags3 &= ~M3_CLOSE;
        pm.mflags3 |= (M3_WANTSARTI | M3_WAITFORU);
        game.quest_nemgend =
            is_neuter(pm) ? 2 : is_female(pm) ? 1
                              : is_male(pm) ? 0 : (rn2(100) < 50 ? 1 : 0);
    }

    /* Fix up the god names */
    if (game.pantheon === undefined || game.pantheon === -1) { /* new game */
        let trycnt = 0;
        game.pantheon = initrole;           /* use own gods */
        /* unless they're missing */
        while (!roles[game.pantheon].lgod && ++trycnt < 100)
            game.pantheon = randrole();
        if (!roles[game.pantheon].lgod) {
            for (let i = 0; i < roles.length; i++)
                if (roles[i].lgod) { game.pantheon = i; break; }
        }
    }

    // src/role.c:2084-2085: deity gender follows the chosen pantheon and
    // starting alignment. A leading underscore marks a goddess.
    const pantheon = urole.lgod ? urole : roles[game.pantheon];
    const deity = [pantheon.lgod, pantheon.ngod, pantheon.cgod][initalign];
    game.quest_godgend = deity?.startsWith('_') ? 1 : 0;

    if (pmIndex(urole.mnum) === PMNAMES.PM_CLERIC) {
        game.objects[ONAMES.SPE_LIGHT].oc_skill = SKILLS.P_CLERIC_SPELL;
        game.objects[ONAMES.SPE_LIGHT].oc_subtyp = SKILLS.P_CLERIC_SPELL;
    }
}

// src/role.c:747 str2role() — match a role by name or filecode.
// src/role.c:747 str2role() / :779 str2race() / :811 str2gend() / :841
// str2align().
//
// All four match a PREFIX of the given name (C uses strncmpi with the caller's
// string length), or the filecode exactly, and accept "*", "@" or a prefix of
// "random" as ROLE_RANDOM. Three of these used to index the table objects
// numerically — `aligns[i][1]` on a `{noun, adj, filecode, allow, value}`
// record — so they returned ROLE_NONE for every input. The callers' `< 0 ?
// default` fallbacks hid it: every race silently became human and every
// alignment neutral, which flips peace_minded()'s early return and so changes
// whether it draws at all.
const RANDOMSTR = 'random';

function ci_prefix(str, name) {
    return !!name && name.toLowerCase().startsWith(str.toLowerCase());
}
function ci_equal(str, name) {
    return !!name && name.toLowerCase() === str.toLowerCase();
}
function randomish(str) {
    return (str.length === 1 && (str === '*' || str === '@'))
        || ci_prefix(str, RANDOMSTR);
}

export function str2role(str) {
    if (!str) return ROLE_NONE;
    for (let i = 0; i < roles.length; i++) {
        if (ci_prefix(str, roles[i].name.m)) return i;
        if (roles[i].name.f && ci_prefix(str, roles[i].name.f)) return i;
        if (ci_equal(str, roles[i].filecode)) return i;
    }
    return randomish(str) ? ROLE_RANDOM : ROLE_NONE;
}

export function str2race(str) {
    if (!str) return ROLE_NONE;
    for (let i = 0; i < races.length; i++) {
        if (ci_prefix(str, races[i].noun)) return i;
        if (races[i].adj && ci_prefix(str, races[i].adj)) return i;
        if (ci_equal(str, races[i].filecode)) return i;
    }
    return randomish(str) ? ROLE_RANDOM : ROLE_NONE;
}

export function str2gend(str) {
    if (!str) return ROLE_NONE;
    for (let i = 0; i < ROLE_GENDERS; i++) {
        if (ci_prefix(str, genders[i].adj)) return i;
        if (ci_equal(str, genders[i].filecode)) return i;
    }
    return randomish(str) ? ROLE_RANDOM : ROLE_NONE;
}

export function str2align(str) {
    if (!str) return ROLE_NONE;
    for (let i = 0; i < ROLE_ALIGNS; i++) {
        if (ci_prefix(str, aligns[i].adj)) return i;
        if (ci_equal(str, aligns[i].filecode)) return i;
    }
    return randomish(str) ? ROLE_RANDOM : ROLE_NONE;
}

// src/role.c:2163 character_race(); the Race entry for a race-like
// monster index, or null
export function character_race(pmindex) {
    for (const r of races)
        if (r.mnum === pmindex)
            return r;
    return null;
}

export { roles, races, genders, aligns };

// ---------------------------------------------------------------------------
// Character selection
// ---------------------------------------------------------------------------

// src/role.c:1235 rigid_role_checks()
//
// Called before the menus AND again by plsel_startmenu() every time a menu
// opens. That second call site is where the draws come from: once the role is
// known, any facet the role forces gets filled by a PICK_RIGID call, and
// pick_align() with exactly one valid alignment still draws rn2(1).
export function rigid_role_checks() {
    const f = game.flags;

    if (f.initrole === ROLE_RANDOM) {
        f.initrole = pick_role(f.initrace, f.initgend, f.initalign, PICK_RANDOM);
        if (f.initrole < 0) f.initrole = randrole();
    }
    let tmp;
    if (f.initrace === ROLE_RANDOM
        && (tmp = pick_race(f.initrole, f.initgend, f.initalign,
                            PICK_RANDOM)) !== ROLE_NONE)
        f.initrace = tmp;
    if (f.initalign === ROLE_RANDOM
        && (tmp = pick_align(f.initrole, f.initrace, f.initgend,
                             PICK_RANDOM)) !== ROLE_NONE)
        f.initalign = tmp;
    if (f.initgend === ROLE_RANDOM
        && (tmp = pick_gend(f.initrole, f.initrace, f.initalign,
                            PICK_RANDOM)) !== ROLE_NONE)
        f.initgend = tmp;

    if (f.initrole !== ROLE_NONE) {
        if (f.initrace === ROLE_NONE)
            f.initrace = pick_race(f.initrole, f.initgend, f.initalign,
                                   PICK_RIGID);
        if (f.initalign === ROLE_NONE)
            f.initalign = pick_align(f.initrole, f.initrace, f.initgend,
                                     PICK_RIGID);
        if (f.initgend === ROLE_NONE)
            f.initgend = pick_gend(f.initrole, f.initrace, f.initalign,
                                   PICK_RIGID);
    }
}

// src/role.c:2246 setup_rolemenu() — the selector letter is the role name's
// initial, lowercased; a collision takes the next free letter. Rogue precedes
// Ranger in roles[], so Rogue keeps 'r'.
function menu_letters(names) {
    const used = new Set();
    return names.map((nm) => {
        let ch = nm[0].toLowerCase();
        if (used.has(ch)) {
            for (let c = 'a'.charCodeAt(0); c <= 'z'.charCodeAt(0); c++) {
                const t = String.fromCharCode(c);
                if (!used.has(t)) { ch = t; break; }
            }
        }
        used.add(ch);
        return ch;
    });
}

export function rolemenu_letters() {
    return menu_letters(roles.map(r => r.name.m));
}
export function racemenu_letters(rolenum, gendnum, alignnum) {
    return menu_letters(races.map(r => r.noun));
}
export function gendmenu_letters() {
    return menu_letters(genders.slice(0, ROLE_GENDERS).map(g => g.adj));
}
export function algnmenu_letters() {
    return menu_letters(aligns.slice(0, ROLE_ALIGNS).map(a => a.adj));
}

// src/role.c:2119 Hello() — the greeting is role-specific, and it is what the
// welcome line opens with. Only these four roles differ from "Hello".
export function Hello(mtmp) {
    switch (game.urole?.mnum) {
    case PMNAMES.PM_KNIGHT:   return 'Salutations';   /* Olde English */
    case PMNAMES.PM_SAMURAI:
        return (mtmp && mtmp.data === game.mons[PMNAMES.PM_SHOPKEEPER])
                    ? 'Irasshaimase'
                    : 'Konnichi wa'; /* Japanese */
    case PMNAMES.PM_TOURIST:  return 'Aloha';         /* Hawaiian */
    case PMNAMES.PM_VALKYRIE: return 'Velkommen';     /* Norse */
    default:                  return 'Hello';
    }
}

// src/role.c:2143 Goodbye(), role-specific level-loss and farewell text.
export function Goodbye() {
    switch (game.urole?.mnum) {
    case PMNAMES.PM_KNIGHT:   return 'Fare thee well'; /* Olde English */
    case PMNAMES.PM_SAMURAI:  return 'Sayonara';       /* Japanese */
    case PMNAMES.PM_TOURIST:  return 'Aloha';          /* Hawaiian */
    case PMNAMES.PM_VALKYRIE: return 'Farvel';         /* Norse */
    default:                  return 'Goodbye';
    }
}

// src/insight.c align_str()
export function align_str(alignment) {
    switch (alignment) {
    case  1: return 'lawful';
    case  0: return 'neutral';
    case -1: return 'chaotic';
    case -128: return 'unaligned';
    default: return 'unknown';
    }
}

// src/role.c:396 randrace()
export function randrace(rolenum) {
    let i, n = 0;

    /* Count the number of valid races */
    for (i = 0; i < races.length; i++)
        if (roles[rolenum].allow & races[i].allow & ROLE_RACEMASK)
            n++;

    /* Pick a random race */
    /* Use a factor of 100 in case of bad random number generators */
    if (n)
        n = Math.trunc(rn2(n * 100) / 100);
    for (i = 0; i < races.length; i++)
        if (roles[rolenum].allow & races[i].allow & ROLE_RACEMASK) {
            if (n)
                n--;
            else
                return i;
        }

    /* This role has no permitted races? */
    return rn2(races.length); /* rn2(SIZE(races) - 1) */
}

// src/role.c:455 randgend()
export function randgend(rolenum, racenum) {
    let i, n = 0;

    /* Count the number of valid genders */
    for (i = 0; i < ROLE_GENDERS; i++)
        if (roles[rolenum].allow & races[racenum].allow & genders[i].allow
            & ROLE_GENDMASK)
            n++;

    /* Pick a random gender */
    if (n)
        n = rn2(n);
    for (i = 0; i < ROLE_GENDERS; i++)
        if (roles[rolenum].allow & races[racenum].allow & genders[i].allow
            & ROLE_GENDMASK) {
            if (n)
                n--;
            else
                return i;
        }

    /* This role/race has no permitted genders? */
    return rn2(ROLE_GENDERS);
}

// src/role.c:499 randalign()
export function randalign(rolenum, racenum) {
    let i, n = 0;

    /* Count the number of valid alignments */
    for (i = 0; i < ROLE_ALIGNS; i++)
        if (roles[rolenum].allow & races[racenum].allow & aligns[i].allow
            & ROLE_ALIGNMASK)
            n++;

    /* Pick a random alignment */
    if (n)
        n = rn2(n);
    for (i = 0; i < ROLE_ALIGNS; i++)
        if (roles[rolenum].allow & races[racenum].allow & aligns[i].allow
            & ROLE_ALIGNMASK) {
            if (n)
                n--;
            else
                return i;
        }

    /* This role/race has no permitted alignments? */
    return rn2(ROLE_ALIGNS);
}

// src/role.c:2118 validrole()
export function validrole(rolenum) {
    return (rolenum >= 0 && rolenum < roles.length); /* IndexOkT(rolenum, roles) */
}

// src/role.c:2124 validrace()
export function validrace(rolenum, racenum) {
    /* Assumes validrole */
    return ((racenum >= 0 && racenum < races.length)
            && (roles[rolenum].allow & races[racenum].allow
                & ROLE_RACEMASK) !== 0);
}

// src/role.c:2133 validgend()
export function validgend(rolenum, racenum, gendnum) {
    /* Assumes validrole and validrace */
    return (gendnum >= 0 && gendnum < ROLE_GENDERS
            && (roles[rolenum].allow & races[racenum].allow
                & genders[gendnum].allow & ROLE_GENDMASK) !== 0);
}

// src/role.c:2142 validalign()
export function validalign(rolenum, racenum, alignnum) {
    /* Assumes validrole and validrace */
    return (alignnum >= 0 && alignnum < ROLE_ALIGNS
            && (roles[rolenum].allow & races[racenum].allow
                & aligns[alignnum].allow & ROLE_ALIGNMASK) !== 0);
}

// src/role.c:1488 race_alignmentcount()
function race_alignmentcount(racenum) {
    let aligncount = 0;

    if (racenum !== ROLE_NONE && racenum !== ROLE_RANDOM) {
        if (races[racenum].allow & ROLE_CHAOTIC)
            ++aligncount;
        if (races[racenum].allow & ROLE_LAWFUL)
            ++aligncount;
        if (races[racenum].allow & ROLE_NEUTRAL)
            ++aligncount;
    }
    return aligncount;
}

// src/role.c:1503 role_gendercount()
function role_gendercount(rolenum) {
    let gendcount = 0;

    if (validrole(rolenum)) {
        if (roles[rolenum].allow & ROLE_MALE)
            ++gendcount;
        if (roles[rolenum].allow & ROLE_FEMALE)
            ++gendcount;
        if (roles[rolenum].allow & ROLE_NEUTER)
            ++gendcount;
    }
    return gendcount;
}

// src/role.c:1518 promptsep() — the separator before the next post
// attribute; gr.role_post_attribs is game.role_post_attribs
function promptsep(buf, num_post_attribs) {
    const conjuct = 'and ';

    if (num_post_attribs > 1 && game.role_post_attribs < num_post_attribs
        && game.role_post_attribs > 1)
        buf += ',';
    buf += ' ';
    --game.role_post_attribs;
    if (!game.role_post_attribs && num_post_attribs > 1)
        buf += conjuct;
    return buf;
}

// src/role.c:1534 root_plselection_prompt() — "<lawful female gnomish
// cavewoman>" for the facets already pinned; gr.role_pa[] (game.role_pa)
// records the facets left to ask about
export function root_plselection_prompt(rolenum, racenum, gendnum, alignnum) {
    let k, gendercount = 0, aligncount = 0;
    let buf;
    let donefirst = false;

    /* initialize these static variables each time this is called */
    game.role_post_attribs = 0;
    game.role_pa = [];
    for (k = 0; k < NUM_BP; ++k)
        game.role_pa[k] = 0;
    buf = '';

    /* How many alignments are allowed for the desired race? */
    if (racenum !== ROLE_NONE && racenum !== ROLE_RANDOM)
        aligncount = race_alignmentcount(racenum);

    if (alignnum !== ROLE_NONE && alignnum !== ROLE_RANDOM
        && ok_align(rolenum, racenum, gendnum, alignnum)) {
        if (donefirst)
            buf += ' ';
        buf += aligns[alignnum].adj;
        donefirst = true;
    } else {
        /* in case we got here by failing the ok_align() test */
        if (alignnum !== ROLE_RANDOM)
            alignnum = ROLE_NONE;
        /* if alignment not specified, but race is specified
           and only one choice of alignment for that race then
           don't include it in the later list */
        if ((((racenum !== ROLE_NONE && racenum !== ROLE_RANDOM)
              && ok_race(rolenum, racenum, gendnum, alignnum))
             && (aligncount > 1))
            || (racenum === ROLE_NONE || racenum === ROLE_RANDOM)) {
            game.role_pa[BP_ALIGN] = 1;
            game.role_post_attribs++;
        }
    }
    /* <your lawful> */

    /* How many genders are allowed for the desired role? */
    if (validrole(rolenum))
        gendercount = role_gendercount(rolenum);

    if (gendnum !== ROLE_NONE && gendnum !== ROLE_RANDOM) {
        if (validrole(rolenum)) {
            /* if role specified, and multiple choice of genders for it,
               and name of role itself does not distinguish gender */
            if ((rolenum !== ROLE_NONE) && (gendercount > 1)
                && !roles[rolenum].name.f) {
                if (donefirst)
                    buf += ' ';
                buf += genders[gendnum].adj;
                donefirst = true;
            }
        } else {
            if (donefirst)
                buf += ' ';
            buf += genders[gendnum].adj;
            donefirst = true;
        }
    } else {
        /* if gender not specified, but role is specified
                and only one choice of gender then
                don't include it in the later list */
        if ((validrole(rolenum) && (gendercount > 1))
            || !validrole(rolenum)) {
            game.role_pa[BP_GEND] = 1;
            game.role_post_attribs++;
        }
    }
    /* <your lawful female> */

    if (racenum !== ROLE_NONE && racenum !== ROLE_RANDOM) {
        if (validrole(rolenum)
            && ok_race(rolenum, racenum, gendnum, alignnum)) {
            if (donefirst)
                buf += ' ';
            buf += (rolenum === ROLE_NONE) ? races[racenum].noun
                                           : races[racenum].adj;
            donefirst = true;
        } else if (!validrole(rolenum)) {
            if (donefirst)
                buf += ' ';
            buf += races[racenum].noun;
            donefirst = true;
        } else {
            game.role_pa[BP_RACE] = 1;
            game.role_post_attribs++;
        }
    } else {
        game.role_pa[BP_RACE] = 1;
        game.role_post_attribs++;
    }
    /* <your lawful female gnomish> || <your lawful female gnome> */

    if (validrole(rolenum)) {
        if (donefirst)
            buf += ' ';
        if (gendnum !== ROLE_NONE) {
            if (gendnum === 1 && roles[rolenum].name.f)
                buf += roles[rolenum].name.f;
            else
                buf += roles[rolenum].name.m;
        } else {
            if (roles[rolenum].name.f) {
                buf += roles[rolenum].name.m;
                buf += '/';
                buf += roles[rolenum].name.f;
            } else
                buf += roles[rolenum].name.m;
        }
        donefirst = true;
    } else if (rolenum === ROLE_NONE) {
        game.role_pa[BP_ROLE] = 1;
        game.role_post_attribs++;
    }

    if ((racenum === ROLE_NONE || racenum === ROLE_RANDOM)
        && !validrole(rolenum)) {
        if (donefirst)
            buf += ' ';
        buf += 'character';
        /*donefirst = TRUE;*/
    }
    /* <your lawful female gnomish cavewoman> || <your lawful female gnome>
     *    || <your lawful female character>
     */
    return buf;
}

// src/role.c:1636 build_plselection_prompt() — "Shall I pick your lawful
// female gnome's role and alignment for you? [ynaq] "
export function build_plselection_prompt(rolenum, racenum, gendnum, alignnum) {
    let num_post_attribs = 0;
    let tmpbuf, buf, p;
    const flags = game.flags || {};

    tmpbuf = 'Shall I pick ';
    if (racenum !== ROLE_NONE || validrole(rolenum))
        tmpbuf += 'your ';
    else
        tmpbuf += 'a ';
    /* <your> */

    tmpbuf += root_plselection_prompt(rolenum, racenum, gendnum, alignnum);
    /* "Shall I pick a character's role, race, gender, and alignment for you?"
       plus " [ynaq] (y)" is a little too long for a conventional 80 columns;
       also, "pick a character's <anything>" sounds a bit stilted */
    tmpbuf = strsubst(tmpbuf, 'pick a character', 'pick character');
    buf = s_suffix(tmpbuf);
    /* don't bother splitting caveman/cavewoman or priest/priestess
       in order to apply possessive suffix to both halves, but do
       change "priest/priestess'" to "priest/priestess's" */
    if ((p = strstri(buf, "priest/priestess'")) >= 0
        && p + "priest/priestess'".length === buf.length)
        buf = strkitten(buf, 's');

    /* buf should now be:
     *    <your lawful female gnomish cavewoman's>
     * || <your lawful female gnome's>
     * || <your lawful female character's>
     *
     * Now append the post attributes to it
     */
    num_post_attribs = game.role_post_attribs;
    if (!num_post_attribs) {
        /* some constraints might have been mutually exclusive, in which case
           some prompting that would have been omitted is needed after all */
        if (flags.initrole === ROLE_NONE && !game.role_pa[BP_ROLE])
            game.role_pa[BP_ROLE] = ++game.role_post_attribs;
        if (flags.initrace === ROLE_NONE && !game.role_pa[BP_RACE])
            game.role_pa[BP_RACE] = ++game.role_post_attribs;
        if (flags.initalign === ROLE_NONE && !game.role_pa[BP_ALIGN])
            game.role_pa[BP_ALIGN] = ++game.role_post_attribs;
        if (flags.initgend === ROLE_NONE && !game.role_pa[BP_GEND])
            game.role_pa[BP_GEND] = ++game.role_post_attribs;
        num_post_attribs = game.role_post_attribs;
    }
    if (num_post_attribs) {
        if (game.role_pa[BP_RACE]) {
            buf = promptsep(buf, num_post_attribs);
            buf += 'race';
        }
        if (game.role_pa[BP_ROLE]) {
            buf = promptsep(buf, num_post_attribs);
            buf += 'role';
        }
        if (game.role_pa[BP_GEND]) {
            buf = promptsep(buf, num_post_attribs);
            buf += 'gender';
        }
        if (game.role_pa[BP_ALIGN]) {
            buf = promptsep(buf, num_post_attribs);
            buf += 'alignment';
        }
    }
    buf += ' for you? [ynaq] ';
    return buf;
}
