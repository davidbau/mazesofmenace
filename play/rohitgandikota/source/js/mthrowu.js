import { extension_attack_monster } from './extension-combat.js';
// mthrowu.js — monsters throwing and shooting.
// C ref: src/mthrowu.c
//
// monmulti() first: it is the volley-size roll, and its rnd(multishot) is
// the first draw of every monster shot. monshoot()/m_throw()/ohitmon() —
// the flight itself — are the remaining consumers and arrive with thrwmu.

import { sobj_at } from './invent.js';
import { obfree, weight } from './invent.js';
import { extract_from_minvent } from './worn.js';
import { MFLAGS } from './monst_data.js';
import { ARM_GLOVES, PET_MISSILE_RANGE2, M_AP_NOTHING, M_AP_TYPE, POTHIT_OTHER_THROW } from './const.js';
import { TIMEOUT } from './const.js';
import { WT_IRON_BALL_INCR } from './const.js';
import { BRK_MELEE } from './const.js';
import { BRK_BY_HERO } from './const.js';
import { W_NONDIGGABLE } from './const.js';
import { wake_nearto, m_carrying } from './mon.js';
import { acurrstr } from './attrib.js';
import { is_flimsy } from './obj.js';
import { dissolve_bars } from './monmove.js';
import { harmless_missile } from './dothrow.js';
import { breaks } from './dothrow.js';
import { hero_breaks } from './dothrow.js';
import { game } from './gstate.js';

import { rnd } from './rng.js';
import { rounddiv } from './hack.js';
import { is_ammo, matching_launcher, ammo_and_launcher } from './wield.js';
import { multishot_class_bonus } from './dothrow.js';
import { is_prince, is_lord, is_mplayer, is_elf, is_orc,
         is_gnome, is_unicorn, nohands, throws_rocks } from './mondata.js';
import { OCLASSES, ONAMES } from './objects_data.js';
import { should_mulch_missile } from './dothrow.js';
import { delobj, m_at } from './mon.js';
import { down_gate, ship_object } from './dokick.js';
import { dropy, flooreffects } from './do.js';
import { place_object, mksobj } from './mkobj.js';
import { hold_another_object, stackobj } from './invent.js';
import { u_at, M_AP_MONSTER, XKILL_NOMSG, SLT_ENCUMBER,
         A_DEX, A_STR, WATER, LAVAWALL, M_SEEN_MAGR, M_SEEN_FIRE,
         M_SEEN_COLD, M_SEEN_SLEEP, M_SEEN_DISINT, M_SEEN_ELEC,
         M_SEEN_POISON, M_SEEN_ACID, M_SEEN_REFL } from './const.js';
import { calc_capacity, ACURR, poisoned } from './attrib.js';
import { MON_WEP } from './monst.js';
import { DEADMONSTER, is_vampshifter } from './monst.js';
import { cansee } from './vision.js';
import { makeknown, observe_object } from './o_init.js';
import { find_mac } from './worn.js';
import { omon_adj } from './dothrow.js';
import { dobuzz, hit, miss, exclam } from './zap.js';
import { distant_name, mshot_xname, simpleonames, xname, an, the,
         killer_xname } from './objnam.js';
import { pline, canspotmon, display_object_at, temporary_object_glyph,
         newsym, flush_screen } from './display.js';
import { pline_The, You } from './pline.js';
import { seemimic, setmangry, xkilled, mondied } from './mon.js';
import { dmgval } from './weapon.js';
import { resists_acid, resists_poison, resists_ston, noncorporeal,
         amorphous, nonliving } from './mondata.js';
import { mon_nam, Monnam, hliquid } from './do_name.js';
import { mhim, eyecount, can_blnd } from './mondata.js';
import { s_suffix } from './hacklib.js';
import { mon_hates_silver, touch_petrifies } from './dog.js';
import { stone_missile, is_poisonable } from './obj.js';
import { freehand } from './engrave.js';
import { passes_rocks, passive_obj } from './uhitm.js';
import { obj_extract_self } from './invent.js';
import { MATERIALS } from './objects_data.js';
import { isok, IS_OBSTRUCTED, IRONBARS, IS_SINK, BOLT_LIM, W_WEP,
         NEED_WEAPON, NEED_RANGED_WEAPON, MON_POLE_DIST, FACE,
         EYE, M_ATTK_MISS, M_ATTK_HIT } from './const.js';
import { closed_door } from './cmd.js';
import { setmnotwielded, select_rwep, mon_wield_item,
         autoreturn_weapon } from './weapon.js';
import { splitobj } from './mkobj.js';
import { canseemon } from './display.js';
import { Tobjnam, singular, The, makeplural, vtense } from './objnam.js';
import { MONSYMS } from './monst_data.js';
import { SKILLS } from './objects_data.js';
import { nomul } from './hack.js';
import { thitu } from './trap.js';
import { distmin, dist2, sgn } from './hacklib.js';
import { bigmonst } from './mondata.js';
import { body_part } from './polyself.js';
import { Your, pline_The as pline_The2 } from './pline.js';
import { stop_occupation } from './allmain.js';
import { mswings_verb } from './mhitu.js';
import { couldsee, clear_path } from './vision.js';
import { mdistu } from './monmove.js';
import { is_pole } from './u_init.js';
import { rn2 } from './rng.js';
import { ATTKS } from './monst_data.js';
import { Deaf, Hallucination, Sleep_resistance, Blind } from './youprop.js';
import { You_hear } from './pline.js';
import { Confusion, Stunned, Fumbling, Underwater } from './youprop.js';
import { Role_if } from './attrib.js';
import { PMNAMES } from './monst_data.js';
import { artifact_hit } from './artifact.js';
import { monkilled, is_pool, is_lava } from './mon.js';
import { snuff_candle } from './apply.js';
import { add_to_minv, is_flammable } from './mkobj.js';
import { obj_sheds_light } from './light.js';
import { mbodypart } from './polyself.js';
import { mhis } from './mondata.js';
import { spec_abon } from './artifact.js';
import { munstone } from './muse.js';
import { minstapetrify } from './trap.js';
import { shade_miss } from './uhitm.js';
import { Stone_resistance } from './youprop.js';
import { poly_when_stoned } from './mondata.js';
import { polymon } from './polyself.js';
import { make_stoned } from './potion.js';
import { KILLED_BY } from './const.js';
import { otense } from './objnam.js';
import { tmp_at } from './display.js';
import { Something, something, HAND, FOOT, ARM, BACKTRACK, DISP_TETHER,
         DISP_FLASH, DISP_END } from './const.js';

// src/mthrowu.c:31 hallublasts[]
const hallublasts = [
    "asteroids", "beads", "bubbles", "butterflies", "champagne", "chaos",
    "coins", "cotton candy", "crumbs", "dark matter", "darkness", "data",
    "dust specks", "emoticons", "emotions", "entropy", "flowers", "foam",
    "fog", "gamma rays", "gelatin", "gemstones", "ghosts", "glass shards",
    "glitter", "good vibes", "gravel", "gravity", "gravy", "grawlixes",
    "holy light", "hornets", "hot air", "hyphens", "hypnosis", "infrared",
    "insects", "jargon", "laser beams", "leaves", "lightening", "logic gates",
    "magma", "marbles", "mathematics", "megabytes", "metal shavings",
    "metapatterns", "meteors", "mist", "mud", "music", "nanites", "needles",
    "noise", "nostalgia", "oil", "paint", "photons", "pixels", "plasma",
    "polarity", "powder", "powerups", "prismatic light", "pure logic",
    "purple", "radio waves", "rainbows", "rock music", "rocket fuel", "rope",
    "sadness", "salt", "sand", "scrolls", "sludge", "smileys", "snowflakes",
    "sparkles", "specularity", "spores", "stars", "steam", "tetrahedrons",
    "text", "the past", "tornadoes", "toxic waste", "ultraviolet light",
    "viruses", "water", "waveforms", "wind", "X-rays", "zorkmids",
];

// src/mthrowu.c:52 rnd_hallublast(); Return a random hallucinatory blast.
export function rnd_hallublast() {
    return hallublasts[rn2(hallublasts.length)]; /* ROLL_FROM */
}

// src/mthrowu.c:198 monmulti() — how many missiles this volley holds.
//
// The rnd(multishot) fires only when the stack, launcher and confusion
// guards all pass; a lone dagger or a confused monster throws exactly one
// and draws nothing here.
export function monmulti(mtmp, otmp, mwep) {
    const mdat = game.mons[mtmp.mnum];
    let multishot = 1;

    if (otmp.quan > 1 /* no point checking if there's only 1 */
        /* ammo requires corresponding launcher be wielded */
        && (is_ammo(otmp)
                ? matching_launcher(otmp, mwep)
                /* otherwise any stackable (non-ammo) weapon */
                : otmp.oclass === OCLASSES.WEAPON_CLASS)
        && !mtmp.mconf) {
        /* Assumes lords are skilled, princes are expert */
        if (is_prince(mdat))
            multishot += 2;
        else if (is_lord(mdat))
            multishot++;
        /* fake players treated as skilled (regardless of role limits) */
        else if (is_mplayer(mdat))
            multishot++;

        /* Elven Craftsmanship makes for light, quick bows */
        if (otmp.otyp === ONAMES.ELVEN_ARROW && !otmp.cursed)
            multishot++;
        if (mwep && mwep.otyp === ONAMES.ELVEN_BOW
            && ammo_and_launcher(otmp, mwep) && !mwep.cursed)
            multishot++;
        /* 1/3 of launcher enchantment */
        if (ammo_and_launcher(otmp, mwep) && mwep.spe > 1)
            multishot += rounddiv(mwep.spe, 3);
        /* Some randomness */
        multishot = rnd(multishot);

        /* class bonus */
        multishot += multishot_class_bonus(mtmp.mnum, otmp, mwep);

        /* racial bonus */
        if ((is_elf(mdat) && otmp.otyp === ONAMES.ELVEN_ARROW
             && mwep && mwep.otyp === ONAMES.ELVEN_BOW)
            || (is_orc(mdat) && otmp.otyp === ONAMES.ORCISH_ARROW
                && mwep && mwep.otyp === ONAMES.ORCISH_BOW)
            || (is_gnome(mdat) && otmp.otyp === ONAMES.CROSSBOW_BOLT
                && mwep && mwep.otyp === ONAMES.CROSSBOW))
            multishot++;
    }

    if (otmp.quan < multishot)
        multishot = otmp.quan;
    if (multishot < 1)
        multishot = 1;
    return multishot;
}

// src/mthrowu.c drop_throw() — the missile lands (or breaks). Returns
// whether the object is gone. passive_obj (rot/corrode the missile against
// the target's passive defense) records, gated on an actual hit.
export async function drop_throw(obj, ohit, x, y) {
    let broken;

    if (obj.otyp === ONAMES.CREAM_PIE || obj.oclass === OCLASSES.VENOM_CLASS
        || (ohit && obj.otyp === ONAMES.EGG)) {
        broken = true;
    } else {
        broken = !!(ohit && should_mulch_missile(obj));
    }

    if (broken) {
        delobj(obj);
    } else {
        if (down_gate(x, y) !== -1)
            broken = !!(await ship_object(obj, x, y, false));
        if (!broken) {
            let mtmp = m_at(x, y);
            if (!(broken = await flooreffects(obj, x, y, 'fall'))) {
                await place_object(obj, x, y);
                if (!mtmp && u_at(x, y))
                    mtmp = game.youmonst;
                if (mtmp && ohit)
                    await passive_obj(mtmp, obj);
                stackobj(obj);
            }
        }
    }
    game.thrownobj = null;
    return broken;
}

function note_unported_mthrowu(what) {
    (game.unported ||= new Set()).add('mthrowu:' + what);
}

// src/mthrowu.c:321 ohitmon() — an object launched by someone other than
// the hero attacks a monster. Returns 1 when the object stops (hit, or
// range exhausted). potionhit, munstone and minstapetrify record, each
// gated on the object that needs it.
export async function ohitmon(mtmp, otmp, range, verbose) {
    const mdat = game.mons[mtmp.mnum];
    const mon_launcher = game.marcher ? MON_WEP(game.marcher) : null;
    let damage, tmp;

    game.notonhead = (game.bhitpos.x !== mtmp.mx
                      || game.bhitpos.y !== mtmp.my);
    const ismimic = (mtmp.m_ap_type ?? 0) !== 0
                    && mtmp.m_ap_type !== M_AP_MONSTER;
    const vis = cansee(game.bhitpos.x, game.bhitpos.y);
    if (vis)
        observe_object(otmp);

    // API.md:1267. Refused missiles keep flying or drop at their last square.
    if (!(await extension_attack_monster(mtmp, 'projectile'))) {
        if (!range) {
            await drop_throw(otmp, 0, mtmp.mx, mtmp.my);
            return 1;
        }
        return 0;
    }

    tmp = 5 + find_mac(mtmp) + omon_adj(mtmp, otmp, false);
    /* High level monsters will be more likely to hit, but only against
       the target the archer was aiming at. */
    if (game.marcher && game.mtarget === mtmp) {
        if (game.marcher.m_lev > 5)
            tmp += game.marcher.m_lev - 5;
        if (mon_launcher && mon_launcher.oartifact)
            tmp += spec_abon(mon_launcher, mtmp);
    }
    if (tmp < rnd(20)) {
        if (!ismimic) {
            if (vis)
                await miss(distant_name(otmp, mshot_xname), mtmp);
            else if (verbose && !game.mtarget)
                await pline('It is missed.');
        }
        if (!range) { /* Last position; object drops */
            await drop_throw(otmp, 0, mtmp.mx, mtmp.my);
            return 1;
        }
    } else if (otmp.oclass === OCLASSES.POTION_CLASS) {
        if (ismimic)
            seemimic(mtmp);
        mtmp.msleeping = 0;
        /* probably thrown by a monster rather than 'other', but the
           distinction only matters when hitting the hero */
        {
            const { potionhit } = await import('./potion.js');
            await potionhit(mtmp, otmp, POTHIT_OTHER_THROW);
        }
        return 1;
    } else {
        const material = game.objects[otmp.otyp].oc_material;
        const harmless = (stone_missile(otmp) && passes_rocks(mdat));

        damage = dmgval(otmp, mtmp);
        if (otmp.otyp === ONAMES.ACID_VENOM && resists_acid(mtmp))
            damage = 0;
        if (ismimic)
            seemimic(mtmp);
        mtmp.msleeping = 0;
        if (vis) {
            if (otmp.otyp === ONAMES.EGG) {
                await pline(`Splat!  ${Monnam(mtmp)} is hit with `
                            + `${otmp.known
                                 ? an(game.mons[otmp.corpsenm].name)
                                 : 'an'} egg!`);
            } else {
                const how = !harmless
                    ? exclam(damage)
                    : ` but passes harmlessly through ${mhim(mtmp)}.`;
                await hit(distant_name(otmp, mshot_xname), mtmp, how);
            }
        } else if (verbose && !game.mtarget) {
            await pline(`${otmp.otyp === ONAMES.EGG ? 'Splat!  ' : ''}`
                        + `${Monnam(mtmp)} is hit${exclam(damage)}`);
        }

        if (otmp.opoisoned && is_poisonable(otmp)) {
            if (resists_poison(mtmp)) {
                if (vis)
                    await pline_The(`poison doesn't seem to affect `
                                    + `${mon_nam(mtmp)}.`);
            } else {
                if (rn2(30)) {
                    damage += rnd(6);
                } else {
                    if (vis)
                        await pline_The('poison was deadly...');
                    damage = mtmp.mhp;
                }
            }
        }
        if (material === MATERIALS.SILVER && mon_hates_silver(mtmp)) {
            const flesh = (!noncorporeal(mdat) && !amorphous(mdat));

            /* note: extra silver damage is handled by dmgval() */
            if (vis) {
                let m_name = mon_nam(mtmp);
                if (flesh)
                    m_name = s_suffix(m_name) + ' flesh';
                await pline_The(`silver sears ${m_name}!`);
            } else if (verbose && !game.mtarget) {
                await pline(`${flesh ? 'Its flesh' : 'It'} is seared!`);
            }
        }
        if (otmp.otyp === ONAMES.ACID_VENOM && cansee(mtmp.mx, mtmp.my)) {
            if (resists_acid(mtmp)) {
                if (vis || (verbose && !game.mtarget))
                    await pline(`${Monnam(mtmp)} is unaffected.`);
            } else {
                if (vis)
                    await pline_The(`${hliquid('acid')} burns `
                                    + `${mon_nam(mtmp)}!`);
                else if (verbose && !game.mtarget)
                    await pline('It is burned!');
            }
        }
        if (otmp.otyp === ONAMES.EGG
            && touch_petrifies(game.mons[otmp.corpsenm])) {
            if (!await munstone(mtmp, false))
                await minstapetrify(mtmp, false);
            if (resists_ston(mtmp))
                damage = 0;
        }

        /* might already be dead (if petrified) */
        if (!harmless && !DEADMONSTER(mtmp)) {
            mtmp.mhp -= damage;
            if (DEADMONSTER(mtmp)) {
                if (vis || (verbose && !game.mtarget))
                    await pline(`${Monnam(mtmp)} is `
                        + `${(nonliving(mdat) || is_vampshifter(mtmp)
                              || !canspotmon(mtmp))
                             ? 'destroyed' : 'killed'}!`);
                /* don't blame hero for unknown rolling boulder trap */
                if (!game.context?.mon_moving
                    && (otmp.otyp !== ONAMES.BOULDER || range >= 0
                        || otmp.otrapped))
                    await xkilled(mtmp, XKILL_NOMSG);
                else
                    await mondied(mtmp);
            }
        }

        /* blinding venom and cream pie do 0 damage, but verify
           that the target is still alive anyway */
        if (!DEADMONSTER(mtmp)
            && can_blnd(null, mtmp,
                        otmp.otyp === ONAMES.BLINDING_VENOM
                            ? ATTKS.AT_SPIT : ATTKS.AT_WEAP,
                        otmp)) {
            if (vis && mtmp.mcansee)
                await pline(`${Monnam(mtmp)} is blinded by `
                    + `${the((otmp.oclass === OCLASSES.VENOM_CLASS)
                             ? 'venom'
                             : (otmp.otyp === ONAMES.CREAM_PIE)
                               ? 'pie' : xname(otmp))}.`);
            mtmp.mcansee = 0;
            tmp = (mtmp.mblinded ?? 0) + rnd(25) + 20;
            if (tmp > 127)
                tmp = 127;
            mtmp.mblinded = tmp;
        }

        if (!DEADMONSTER(mtmp) && !game.context?.mon_moving)
            await setmangry(mtmp, true);

        const objgone = await drop_throw(otmp, 1, game.bhitpos.x,
                                         game.bhitpos.y);
        if (!objgone && range === -1) { /* special case */
            obj_extract_self(otmp);     /* free it for motion again */
            return 0;
        }
        return 1;
    }
    return 0;
}

/* src/mthrowu.c:552 MT_FLIGHTCHECK — can the missile enter the next square?
   sobj is the { obj } box hits_bars() may empty when the missile breaks. */
async function mt_flightcheck(pre, sobj, dx, dy, forcehit) {
    const nx = game.bhitpos.x + dx, ny = game.bhitpos.y + dy;

    if (!isok(nx, ny))
        return true;                        /* edge of screen */
    const nloc = game.level.at(nx, ny);
    if (IS_OBSTRUCTED(nloc.typ))
        return true;                        /* wall */
    if (closed_door(nx, ny))
        return true;
    /* missile might hit iron bars; the random chance for small objects
       hitting bars is skipped when reaching them at point blank range */
    if (nloc.typ === IRONBARS
        && await hits_bars(sobj, game.bhitpos.x, game.bhitpos.y, nx, ny,
                           (pre ? 0 : forcehit), 0))
        return true;
    if (!pre && IS_SINK(game.level.at(game.bhitpos.x, game.bhitpos.y).typ))
        return true;                        /* thrown objects "sink" */
    return false;
}

// src/mthrowu.c:572 m_throw() — fly the missile from (x,y) along (dx,dy).
//
// tmp_at()/nh_delay_output() keeps one temporary missile glyph on the map as
// the object advances.  The tether
// (aklys) return journey, hero catch/gem-catch, potion hit, poisoning and
// blinding of the HERO record, each gated on the missile that would do it.
// src/mthrowu.c:532 u_catch_thrown_obj() — hero may catch a thrown object.
// The rn2(catch_chance) draw happens whenever the hero is unimpaired with a
// free hand and the object light enough; the actual catch (1 in ~90) then
// adds it to inventory.
// src/mthrowu.c:497 ucatchgem(): unicorn forms catch real and glass gems.
async function ucatchgem(gem, mon) {
    if (gem.otyp > ONAMES.LAST_GLASS_GEM
        || !is_unicorn(game.youmonst.data))
        return false;

    const gemName = xname(gem);
    const owner = s_suffix(mon_nam(mon));
    if (gem.otyp >= ONAMES.FIRST_GLASS_GEM) {
        await You(`catch the ${gemName}.`);
        await You(`are not interested in ${owner} junk.`);
        makeknown(gem.otyp);
        await dropy(gem);
    } else {
        await You(`accept ${owner} gift in the spirit in which it was intended.`);
        await hold_another_object(gem, 'You catch, but drop, %s.', gemName,
                                  'You catch:');
    }
    return true;
}

async function u_catch_thrown_obj(otmp) {
    const catch_chance = 100 - ACURR(A_DEX)
                         - ((Role_if(PMNAMES.PM_MONK) || Role_if(PMNAMES.PM_ROGUE))
                            ? 20 : 0);

    if (!Blind() && !Confusion() && !Stunned() && !Fumbling()
        && otmp.oclass !== OCLASSES.VENOM_CLASS
        && !nohands(game.youmonst.data) && freehand()
        && calc_capacity(otmp.owt) <= SLT_ENCUMBER && !rn2(catch_chance)) {
        const buf = `You catch the ${simpleonames(otmp)}!`;
        await hold_another_object(otmp, 'You catch, but drop, the %s.',
                                  simpleonames(otmp), buf);
        return true;
    }
    return false;
}

export async function m_throw(mon, x, y, dx, dy, range, obj) {
    let mtmp, singleobj;
    let hitu = 0, blindinc = 0;
    let tempMissile = null;
    const arw = autoreturn_weapon(obj);
    const tethered_weapon = (obj === MON_WEP(mon) && !!arw && arw.tethered !== 0);
    let return_flightpath = false;

    game.bhitpos = { x, y };
    game.notonhead = false;     /* reset potentially stale value */

    if (obj.quan === 1) {
        /* Remove object from minvent; cannot be done later (the infamous
           2^32-1 orcish dagger bug) */
        if (MON_WEP(mon) === obj)
            await setmnotwielded(mon, obj);
        obj_extract_self(obj);
        singleobj = obj;
        obj = null;
    } else {
        singleobj = splitobj(obj, 1);
        obj_extract_self(singleobj);
    }
    game.thrownobj = singleobj;

    /* display.c tmp_at() restores the preceding temporary cell whenever the
       missile advances, then leaves the new one painted during messages. */
    const show_missile = async () => {
        if (tethered_weapon) {
            /* tmp_at(DISP_TETHER, ...) style: earlier positions keep their
               tether glyph until DISP_END */
            await tmp_at(game.bhitpos.x, game.bhitpos.y);
            if (game.animationFrame) {
                await game.animationFrame();
            }
            return;
        }
        if (tempMissile) {
            newsym(tempMissile.x, tempMissile.y);
            tempMissile = null;
        }
        /* tmp_at(DISP_FLASH) skips the glyph outside the hero's view, but
           m_throw() still performs the following delay. */
        if (cansee(game.bhitpos.x, game.bhitpos.y)) {
            display_object_at(singleobj, game.bhitpos.x, game.bhitpos.y,
                              missileGlyph);
            tempMissile = { x: game.bhitpos.x, y: game.bhitpos.y };
            await flush_screen(0);
        }
        if (game.animationFrame) {
            await game.animationFrame();
        }
    };
    const end_missile = () => {
        if (tempMissile) {
            newsym(tempMissile.x, tempMissile.y);
            tempMissile = null;
        }
    };

    singleobj.owornmask = 0;    /* threw one of multiple weapons in hand? */
    if (!canseemon(mon))
        singleobj.dknown = 0;   /* clear_dknown(singleobj) */

    /* C passes obj_to_glyph() to tmp_at() once, before visible flight
       squares can make the object dknown. tmp_at() retains that glyph. */
    const missileGlyph = temporary_object_glyph(singleobj);

    if ((singleobj.cursed || singleobj.greased) && (dx || dy) && !rn2(7)) {
        if (canseemon(mon) && game.flags.verbose) {
            if (is_ammo(singleobj))
                await pline(`${Monnam(mon)} misfires!`);
            else
                await pline(`${Tobjnam(singleobj, 'slip')} as `
                            + `${mon_nam(mon)} throws it!`);
        }
        dx = rn2(3) - 1;
        dy = rn2(3) - 1;
        /* check validity of new direction */
        if (!dx && !dy) {
            await drop_throw(singleobj, 0, game.bhitpos.x, game.bhitpos.y);
            return;
        }
    }

    const sobj = { obj: singleobj }; /* &singleobj for hits_bars() */
    if (await mt_flightcheck(true, sobj, dx, dy, 0)) {
        singleobj = sobj.obj;
        await drop_throw(singleobj, 0, game.bhitpos.x, game.bhitpos.y);
        return;
    }
    game.mesg_given = 0; /* a 'missile misses' message not yet shown */
    /* tmp_at(DISP_FLASH, glyph) flushes map updates before the first flight
       delay, including restoration left buffered by a preceding shot. */
    if (!tethered_weapon)
        await flush_screen(0);
    else
        await tmp_at(DISP_TETHER, missileGlyph);

    while (range-- > 0) { /* loop is always exited by break */
        game.bhitpos.x += dx;
        game.bhitpos.y += dy;
        singleobj.ox = game.bhitpos.x;
        singleobj.oy = game.bhitpos.y;
        if (cansee(game.bhitpos.x, game.bhitpos.y))
            observe_object(singleobj);

        mtmp = m_at(game.bhitpos.x, game.bhitpos.y);
        if (mtmp && await shade_miss(mon, mtmp, singleobj, true, true)) {
            /* if mtmp is a shade and missile passes harmlessly through it,
               give message and skip it in order to keep going */
            mtmp = null;
        } else if (mtmp) {
            if (await ohitmon(mtmp, singleobj, range, true))
                break;
        } else if (u_at(game.bhitpos.x, game.bhitpos.y)) {
            if (game.multi)
                nomul(0);

            if (singleobj.oclass === OCLASSES.GEM_CLASS
                && await ucatchgem(singleobj, mon)) {
                break;
            }

            /* src/mthrowu.c:695 — hero may catch the thrown object;
               rn2(catch_chance) draws whenever unimpaired with a free
               hand and light enough load. */
            if (!tethered_weapon && await u_catch_thrown_obj(singleobj))
                break;

            if (singleobj.oclass === OCLASSES.POTION_CLASS) {
                const { potionhit } = await import('./potion.js');
                const { POTHIT_MONST_THROW } = await import('./const.js');
                await potionhit(game.youmonst, singleobj, POTHIT_MONST_THROW);
                break;
            }

            const oldumort = game.u.umortality ?? 0;
            switch (singleobj.otyp) {
            case ONAMES.EGG:
            case ONAMES.CREAM_PIE:
            case ONAMES.BLINDING_VENOM:
                hitu = await thitu(8, 0, { obj: singleobj }, null);
                break;
            default: {
                let dam = dmgval(singleobj, game.youmonst);
                let hitv = 3 - distmin(game.u.ux, game.u.uy,
                                       mon.mx, mon.my);
                if (hitv < -4)
                    hitv = -4;
                /* [elves get a shooting bonus, orcs don't...] */
                if (is_elf(game.mons[mon.mnum])
                    && game.objects[singleobj.otyp].oc_skill
                       === -SKILLS.P_BOW) {
                    hitv++;
                    if (MON_WEP(mon)
                        && MON_WEP(mon).otyp === ONAMES.ELVEN_BOW)
                        hitv++;
                    if (singleobj.otyp === ONAMES.ELVEN_ARROW)
                        dam++;
                }
                if (bigmonst(game.mons[game.u.umonnum ?? 0]))
                    hitv++;
                hitv += 8 + (singleobj.spe || 0);
                if (dam < 1)
                    dam = 1;
                /* Maybe_Half_Phys: Half_physical_damage is an extrinsic no
                   recorded hero has */
                hitu = await thitu(hitv, dam, { obj: singleobj }, null);
            }
            }
            if (hitu && singleobj.opoisoned && is_poisonable(singleobj)) {
                const name = xname(singleobj), killer = killer_xname(singleobj);
                await poisoned(name, A_STR, killer,
                    (game.u.umortality ?? 0) > oldumort ? 0 : 10, true);
            }
            if (hitu && can_blnd(null, game.youmonst,
                                 (singleobj.otyp === ONAMES.BLINDING_VENOM)
                                     ? ATTKS.AT_SPIT : ATTKS.AT_WEAP,
                                 singleobj)) {
                blindinc = rnd(25);
                if (singleobj.otyp === ONAMES.CREAM_PIE) {
                    if (!Blind())
                        await pline("Yecch!  You've been creamed.");
                    else
                        await pline(`There's something sticky all over `
                                    + `your ${body_part(FACE)}.`);
                } else if (singleobj.otyp === ONAMES.BLINDING_VENOM) {
                    let eyes = body_part(EYE);
                    if (eyecount(game.youmonst.data) !== 1)
                        eyes = makeplural(eyes);
                    /* venom in the eyes */
                    if (!Blind())
                        await pline_The('venom blinds you.');
                    else
                        await Your(`${eyes} ${vtense(eyes, 'sting')}.`);
                }
            }
            if (hitu && singleobj.otyp === ONAMES.EGG) {
                if (!game.u.uprops?.STONED && !Stone_resistance()
                    && !(poly_when_stoned(game.youmonst.data)
                         && await polymon(PMNAMES.PM_STONE_GOLEM))) {
                    await make_stoned(5, null, KILLED_BY, '');
                }
            }
            await stop_occupation();
            if (hitu) {
                if (!tethered_weapon) {
                    await drop_throw(singleobj, hitu, game.u.ux, game.u.uy);
                } else {
                    /* ready for return journey */
                    return_flightpath = true;
                }
                break;
            }
        }

        const forcehit = !rn2(5);
        sobj.obj = singleobj;
        if (!range || await mt_flightcheck(false, sobj, dx, dy, forcehit)) {
            singleobj = sobj.obj;
            /* end of path or blocked */
            if (singleobj) { /* hits_bars might have destroyed it */
                /* note: pline(The(missile)) rather than pline_The(missile)
                   in order to get "Grimtooth" rather than "The Grimtooth" */
                if (range && cansee(game.bhitpos.x, game.bhitpos.y)
                    && IS_SINK(game.level.at(game.bhitpos.x,
                                             game.bhitpos.y).typ))
                    await pline(`${The(mshot_xname(singleobj))} ${
                        otense(singleobj, Hallucination() ? 'plop' : 'drop')
                        } onto the sink.`);
                else if ((game.m_shot?.n ?? 0) > 1
                    && (!game.mesg_given
                        || game.bhitpos.x !== game.u.ux
                        || game.bhitpos.y !== game.u.uy)
                    && (cansee(game.bhitpos.x, game.bhitpos.y)
                        || (game.marcher && canseemon(game.marcher))))
                    await pline(`${The(mshot_xname(singleobj))} misses.`);
                if (!tethered_weapon) {
                    await drop_throw(singleobj, 0,
                                     game.bhitpos.x, game.bhitpos.y);
                } else {
                    /*ready for return journey */
                    return_flightpath = true;
                }
            }
            break;
        }
        await show_missile();
    }
    await show_missile();
    if (arw && return_flightpath)
        await return_from_mtoss(mon, singleobj, tethered_weapon);
        /* mon could be DEADMONSTER now */
    else if (tethered_weapon)
        await tmp_at(DISP_END, 0);
    else
        end_missile();
    game.mesg_given = 0; /* reset */

    if (blindinc) {
        const { make_blinded } = await import('./potion.js');
        game.u.ucreamed = (game.u.ucreamed ?? 0) + blindinc;
        await make_blinded(((game.u.intrinsic?.HBlinded | 0) & TIMEOUT)
                           + blindinc, false);
        if (!Blind())
            await Your('vision quickly clears.'); /* Your1(vision_clears) */
    }
    game.thrownobj = null;
}

// src/mthrowu.c:851 return_from_mtoss() — an autoreturn weapon flies back to
// the monster that threw it.
async function return_from_mtoss(magr, otmp, tethered_weapon) {
    const impaired = !!(magr.mconf || magr.mstun || magr.mblinded);
    let notcaught = false, hits_thrower = false;
    let x = game.bhitpos.x, y = game.bhitpos.y;
    const made_it_back = rn2(100);
    let dmg = 0;

    if (otmp && made_it_back) {
        /* it made it back to thrower's location */
        if (tethered_weapon) {
            await tmp_at(DISP_END, BACKTRACK);
        } else {
            const dx = sgn(x - magr.mx),
                  dy = sgn(y - magr.my);

            if (x !== magr.mx || y !== magr.my) {
                await tmp_at(DISP_FLASH, temporary_object_glyph(otmp));
                while (isok(x, y) && (x !== magr.mx || y !== magr.my)) {
                    await tmp_at(x, y);
                    if (game.animationFrame)
                        await game.animationFrame();
                    x -= dx;
                    y -= dy;
                }
                await tmp_at(DISP_END, 0);
            }
        }
        x = magr.mx;
        y = magr.my;
        if (!impaired && rn2(100)) {
            if (!game.do_not_annoy || (game.moves - game.do_not_annoy) > 500) {
                await pline(`${Tobjnam(otmp, 'return')} to ${
                    s_suffix(mon_nam(magr))} ${mbodypart(magr, HAND)}!`);
                game.do_not_annoy = game.moves;
            }
            if (otmp) {
                add_to_minv(magr, otmp);
                if (tethered_weapon) {
                    magr.mw = otmp;
                    otmp.owornmask |= W_WEP;
                }
            }
            if (cansee(x, y))
                newsym(x, y);
        } else {
            const mlevitating = false;  /* msg future-proofing only */

            dmg = rn2(2);
            if (!dmg) {
                if (canseemon(magr)) {
                    await pline(`${Tobjnam(otmp, 'return')} back to ${
                        mon_nam(magr)}, landing ${
                        mlevitating ? 'beneath' : 'at'} ${mhis(magr)} ${
                        makeplural(mbodypart(magr, FOOT))}.`);
                } else if (!Deaf()) {
                    await You_hear(`${Something} land near ${mon_nam(magr)}.`);
                }
            } else {
                dmg += rnd(3);
                if (canseemon(magr)) {
                    await pline(`${Tobjnam(otmp, 'fly')} back toward ${
                        mon_nam(magr)}, hitting ${mhis(magr)} ${body_part(ARM)}!`);
                } else if (!Deaf()) {
                    await You_hear(`${something} hit ${mon_nam(magr)} with a thud!`);
                }
                hits_thrower = true;
            }
            notcaught = true;
        }
    } else {
        /* it didn't make it back to thrower's location */
        if (tethered_weapon)
            await tmp_at(DISP_END, 0);
        await You_hear('a loud snap!');
        notcaught = true;
    }
    if (otmp) {
        if (hits_thrower) {
            if (otmp.oartifact) {
                const dmgbox = { v: dmg };
                await artifact_hit(null, magr, otmp, dmgbox, 0);
                dmg = dmgbox.v;
            }
            magr.mhp -= dmg;
            if (DEADMONSTER(magr))
                await monkilled(magr, canspotmon(magr) ? '' : null, ATTKS.AD_PHYS);
        }
        if (notcaught) {
            await snuff_candle(otmp);
            if (!(await ship_object(otmp, x, y, false))) {
                if (await flooreffects(otmp, x, y, 'drop')) {
                    if (cansee(x, y))
                        newsym(x, y);
                    return;
                }
                await place_object(otmp, x, y);
                stackobj(otmp);
            }
            if (!Deaf() && !Underwater()) {
                /* Some sound effects when item lands in water or lava */
                if (is_pool(x, y) || (is_lava(x, y) && !is_flammable(otmp))) {
                    /* Soundeffect(se_splash, 50); */
                    await pline((weight(otmp) > 9) ? 'Splash!' : 'Plop!');
                }
            }
            if (obj_sheds_light(otmp))
                game.vision_full_recalc = 1;
        }
    }
    if (cansee(x, y))
        newsym(x, y);
}

// src/mthrowu.c:262 monshoot() — fire a volley of monmulti() missiles.
export async function monshoot(mtmp, otmp, mwep) {
    const mtarg = game.mtarget || null;
    const dm = distmin(mtmp.mx, mtmp.my,
                       mtarg ? mtarg.mx : mtmp.mux,
                       mtarg ? mtarg.my : mtmp.muy);
    const multishot = monmulti(mtmp, otmp, mwep);
    /* Caller must have called linedup() to set up game.tbx/tby. */

    if (canseemon(mtmp)) {
        let onm;
        if (multishot > 1) {
            /* "N arrows"; multishot > 1 implies otmp->quan > 1, so
               xname's result is already pluralized */
            onm = `${multishot} ${xname(otmp)}`;
        } else {
            onm = singular(otmp, xname);
            onm = otmp.oartifact ? the(onm) : an(onm);
        }
        (game.m_shot ||= {}).s = !!ammo_and_launcher(otmp, mwep);
        const trgbuf = mtarg ? mon_nam(mtarg) : '';
        await pline(`${Monnam(mtmp)} ${game.m_shot.s ? 'shoots' : 'throws'} `
                    + `${onm}${mtarg ? ' at ' : ''}${trgbuf}!`);
        game.m_shot.o = otmp.otyp;
    } else {
        (game.m_shot ||= {}).o = ONAMES.STRANGE_OBJECT;
    }
    game.m_shot.n = multishot;
    for (game.m_shot.i = 1; game.m_shot.i <= game.m_shot.n;
         game.m_shot.i++) {
        await m_throw(mtmp, mtmp.mx, mtmp.my, sgn(game.tbx),
                      sgn(game.tby), dm, otmp);
        if (DEADMONSTER(mtmp) && game.m_shot.i < game.m_shot.n)
            break; /* cancel pending shots */
    }
    /* reset 'gm.m_shot' */
    game.m_shot.n = game.m_shot.i = 0;
    game.m_shot.o = ONAMES.STRANGE_OBJECT;
    game.m_shot.s = false;
}

// src/mthrowu.c:969 thrwmm() — monster throws item at another monster
export async function thrwmm(mtmp, mtarg) {
    /* Polearms won't be applied by monsters against other monsters */
    if (mtmp.weapon_check === NEED_WEAPON || !MON_WEP(mtmp)) {
        mtmp.weapon_check = NEED_RANGED_WEAPON;
        /* mon_wield_item resets weapon_check as appropriate */
        if (await mon_wield_item(mtmp) !== 0)
            return M_ATTK_MISS;
    }

    /* Pick a weapon */
    const otmp = select_rwep(mtmp);
    if (!otmp)
        return M_ATTK_MISS;
    const ispole = is_pole(otmp);

    const x = mtmp.mx;
    const y = mtmp.my;

    const mwep = MON_WEP(mtmp); /* wielded weapon */

    if (!ispole && m_lined_up(mtarg, mtmp)) {
        const chance = Math.max(BOLT_LIM - distmin(x, y, mtarg.mx, mtarg.my), 1);

        if (!mtarg.mflee || !rn2(chance)) {
            if (ammo_and_launcher(otmp, mwep)
                && dist2(mtmp.mx, mtmp.my, mtarg.mx, mtarg.my)
                   > PET_MISSILE_RANGE2)
                return M_ATTK_MISS; /* Out of range */
            /* Set target monster */
            game.mtarget = mtarg;
            game.marcher = mtmp;
            await monshoot(mtmp, otmp, mwep); /* multishot shooting or throwing */
            game.marcher = game.mtarget = null;
            nomul(0);
            return M_ATTK_HIT;
        }
    }
    return M_ATTK_MISS;
}

// src/mthrowu.c:1016 spitmm() -- a monster spits venom at another monster.
// Venom is a real temporary object, so even a failed spit spends the
// next_ident() draw in mksobj() before rolling its chance to fire.
export async function spitmm(mtmp, mattk, mtarg) {
    if (mtmp.mcan) {
        if (!Deaf() && mdistu(mtmp) < BOLT_LIM * BOLT_LIM) {
            if (canspotmon(mtmp)) {
                await pline(`A dry rattle comes from ${
                    s_suffix(mon_nam(mtmp))} throat.`);
            } else {
                await You_hear('a dry rattle nearby.');
            }
        }
        return M_ATTK_MISS;
    }

    const utarg = mtarg === game.youmonst;
    const tx = utarg ? mtmp.mux : mtarg.mx;
    const ty = utarg ? mtmp.muy : mtarg.my;
    const tbx = tx - mtmp.mx, tby = ty - mtmp.my;

    /* m_lined_up(mtarg, mtmp), with boulders blocking monster targets. */
    game.tbx = tbx;
    game.tby = tby;
    const lined = utarg
        ? lined_up(mtmp)
        : !!((!tbx || !tby || Math.abs(tbx) === Math.abs(tby))
             && distmin(tbx, tby, 0, 0) < BOLT_LIM
             && clear_path(tx, ty, mtmp.mx, mtmp.my));
    if (!lined)
        return M_ATTK_MISS;

    let otyp;
    switch (mattk[1]) {
    case ATTKS.AD_BLND:
    case ATTKS.AD_DRST:
        otyp = ONAMES.BLINDING_VENOM;
        break;
    case ATTKS.AD_ACID:
    default:
        otyp = ONAMES.ACID_VENOM;
        break;
    }
    const otmp = mksobj(otyp, true, false);

    if (!rn2(BOLT_LIM - distmin(mtmp.mx, mtmp.my, tx, ty))) {
        if (canseemon(mtmp))
            await pline(`${Monnam(mtmp)} spits venom!`);
        if (!utarg)
            game.mtarget = mtarg;
        await m_throw(mtmp, mtmp.mx, mtmp.my, sgn(game.tbx), sgn(game.tby),
                      distmin(mtmp.mx, mtmp.my, tx, ty), otmp);
        game.mtarget = null;
        nomul(0);

        if (mtmp.mtame && !mtmp.isminion && mtmp.edog
            && mtmp.edog.hungrytime > 1)
            mtmp.edog.hungrytime -= 5;
        return M_ATTK_HIT;
    }

    /* obj_extract_self() and obfree() are no-ops for this OBJ_FREE venom. */
    return M_ATTK_MISS;
}

const breathwep = [
    'fragments', 'fire', 'frost', 'sleep gas', 'a disintegration blast',
    'lightning', 'poison gas', 'acid', 'strange breath #8',
    'strange breath #9',
];

function get_atkdam_type(adtyp) {
    if (adtyp === ATTKS.AD_RBRE) {
        const randomBreaths = [
            ATTKS.AD_MAGM, ATTKS.AD_FIRE, ATTKS.AD_COLD, ATTKS.AD_SLEE,
            ATTKS.AD_DISN, ATTKS.AD_ELEC, ATTKS.AD_DRST, ATTKS.AD_ACID,
        ];
        return randomBreaths[rn2(randomBreaths.length)];
    }
    return adtyp;
}

function seen_resistance_mask(adtyp) {
    switch (adtyp) {
    case ATTKS.AD_MAGM: return M_SEEN_MAGR;
    case ATTKS.AD_FIRE: return M_SEEN_FIRE;
    case ATTKS.AD_COLD: return M_SEEN_COLD;
    case ATTKS.AD_SLEE: return M_SEEN_SLEEP;
    case ATTKS.AD_DISN: return M_SEEN_DISINT;
    case ATTKS.AD_ELEC: return M_SEEN_ELEC;
    case ATTKS.AD_DRST: return M_SEEN_POISON;
    case ATTKS.AD_ACID: return M_SEEN_ACID;
    default: return 0;
    }
}

// src/mthrowu.c:1093 breamm(), a monster breath attack against the hero or
// another monster.
export async function breamm(mtmp, mattk, mtarg) {
    const typ = get_atkdam_type(mattk[1]);
    const utarget = mtarg === game.youmonst;
    const tx = utarget ? mtmp.mux : mtarg.mx;
    const ty = utarget ? mtmp.muy : mtarg.my;
    const tbx = tx - mtmp.mx, tby = ty - mtmp.my;

    game.tbx = tbx;
    game.tby = tby;
    const lined = utarget
        ? lined_up(mtmp)
        : !!((!tbx || !tby || Math.abs(tbx) === Math.abs(tby))
             && distmin(tbx, tby, 0, 0) < BOLT_LIM
             && clear_path(tx, ty, mtmp.mx, mtmp.my));
    if (!lined)
        return M_ATTK_HIT;

    if (mtmp.mcan) {
        if (!Deaf()) {
            if (canseemon(mtmp))
                await pline(`${Monnam(mtmp)} coughs.`);
            else
                await You_hear('a cough.');
        }
        return M_ATTK_MISS;
    }

    const seen = mtmp.seen_resistance ?? 0;
    if (utarget && (seen & (seen_resistance_mask(typ) | M_SEEN_REFL)))
        return M_ATTK_HIT;

    if (!mtmp.mspec_used && rn2(3)) {
        if (typ >= ATTKS.AD_MAGM && typ <= ATTKS.AD_SPC2) {
            if (canseemon(mtmp)) {
                const name = Hallucination()
                    ? 'strange breath' : breathwep[(typ - ATTKS.AD_MAGM) % 10];
                await pline(`${Monnam(mtmp)} breathes ${name}!`);
            }
            game.buzzer = mtmp;
            await dobuzz(-20 - ((typ - ATTKS.AD_MAGM) % 10), mattk[2],
                         mtmp.mx, mtmp.my, sgn(game.tbx), sgn(game.tby),
                         utarget, utarget, false);
            game.buzzer = null;
            nomul(0);

            if (!utarget || !rn2(3))
                mtmp.mspec_used = 8 + rn2(18);
            if (utarget && typ === ATTKS.AD_SLEE && !Sleep_resistance())
                mtmp.mspec_used += rnd(20);
            if (mtmp.mtame && !mtmp.isminion && mtmp.edog
                && mtmp.edog.hungrytime >= 10)
                mtmp.edog.hungrytime -= 10;
        }
    } else {
        return M_ATTK_MISS;
    }
    return M_ATTK_HIT;
}

// src/mthrowu.c:1154 m_useupall()
export async function m_useupall(mon, obj) {
    await extract_from_minvent(mon, obj, true, false);
    obfree(obj, null);
}

// src/mthrowu.c:1162 m_useup()
export async function m_useup(mon, obj) {
    if (obj.quan > 1) {
        obj.quan--;
        obj.owt = weight(obj);
    } else {
        await m_useupall(mon, obj);
    }
}

// src/mthrowu.c:1174 thrwmu() — monster attempts ranged attack on the hero.
export async function thrwmu(mtmp) {
    /* Rearranged beginning so monsters can use polearms not in a line */
    if (mtmp.weapon_check === NEED_WEAPON || !MON_WEP(mtmp)) {
        mtmp.weapon_check = NEED_RANGED_WEAPON;
        /* mon_wield_item resets weapon_check as appropriate */
        if (await mon_wield_item(mtmp) !== 0)
            return;
    }

    /* Pick a weapon */
    const otmp = select_rwep(mtmp);
    if (!otmp)
        return;

    if (is_pole(otmp)) {
        if (otmp !== MON_WEP(mtmp))
            return; /* polearm must be wielded */

        const rang = dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy);
        if (rang > MON_POLE_DIST || !couldsee(mtmp.mx, mtmp.my))
            return; /* Out of range, or intervening wall */

        if (canseemon(mtmp)) {
            const onm = xname(otmp);
            await pline(`${Monnam(mtmp)} `
                + `${mswings_verb(otmp, rang <= 2)} `
                + `${otmp.oartifact ? the(onm) : an(onm)}.`);
        }

        let dam = dmgval(otmp, game.youmonst);
        let hitv = 3 - distmin(game.u.ux, game.u.uy, mtmp.mx, mtmp.my);
        if (hitv < -4)
            hitv = -4;
        if (bigmonst(game.mons[game.u.umonnum ?? 0]))
            hitv++;
        hitv += 8 + (otmp.spe || 0);
        if (dam < 1)
            dam = 1;

        await thitu(hitv, dam, { obj: otmp }, null);
        await stop_occupation();
        return;
    } else if (autoreturn_weapon(otmp) && !mwelded_mt(otmp)) {
        const arw = autoreturn_weapon(otmp);
        const rang = dist2(mtmp.mx, mtmp.my, mtmp.mux, mtmp.muy);
        if (rang > arw.range || !couldsee(mtmp.mx, mtmp.my))
            return; /* Out of range, or intervening wall */
        /* always_toss = TRUE; the tether return journey is recorded in
           m_throw */
    }

    const x = mtmp.mx, y = mtmp.my;
    /* If you are coming toward the monster, soften you up with missiles;
       if you are retreating, chase unless you are getting too far away. */
    const always_toss = !!autoreturn_weapon(otmp);
    if (!lined_up(mtmp)
        || (URETREATING(x, y)
            && (!always_toss
                && rn2(BOLT_LIM - distmin(x, y, mtmp.mux, mtmp.muy)))))
        return;

    const mwep = MON_WEP(mtmp); /* wielded weapon */
    await monshoot(mtmp, otmp, mwep); /* multishot shooting or throwing */
    /* src/mthrowu.c:1263, firing a volley interrupts any counted command
       even when the missile hits a pet or another monster instead of the
       hero.  The occupation wrapper notices multi == 0 on its next call and
       releases the queued input. */
    nomul(0);
}

/* src/mthrowu.c:18 URETREATING(x,y) */
function URETREATING(x, y) {
    return distmin(game.u.ux, game.u.uy, x, y)
           > distmin(game.u.ux0 ?? game.u.ux, game.u.uy0 ?? game.u.uy, x, y);
}

/* wield.c mwelded(), local: caller guarantees a monster's item */
function mwelded_mt(obj) {
    return !!(obj && (obj.owornmask & W_WEP) && obj.cursed);
}

// src/mthrowu.c:1280 blocking_terrain() — terrain at x,y blocks linedup
// checks.
function blocking_terrain(x, y) {
    if (!isok(x, y))
        return true;
    const typ = game.level.at(x, y).typ;
    /* src/dbridge.c:38 is_waterwall() is IS_WATERWALL(typ), i.e. WATER */
    if (IS_OBSTRUCTED(typ) || closed_door(x, y)
        || typ === WATER || typ === LAVAWALL)
        return true;
    return false;
}

// src/mthrowu.c:1295 linedup_callback() — walk from (bx,by) toward (ax,ay)
// along a straight or diagonal line within BOLT_LIM, calling fnc for each
// step; stops at blocking terrain, returns true when fnc does.
// src/mthrowu.c:1330 linedup()
export function linedup(ax, ay, bx, by, boulderhandling) { /* 0=block, 1=ignore, 2=conditionally block */
    let dx, dy, boulderspots;

    /* These two values are set for use after successful return. */
    game.tbx = ax - bx;
    game.tby = ay - by;

    /* sometimes displacement makes a monster think that you're at its
       own location; prevent it from throwing and zapping in that case */
    if (!game.tbx && !game.tby)
        return false;

    /* straight line, orthogonal to the map or diagonal */
    if ((!game.tbx || !game.tby || Math.abs(game.tbx) === Math.abs(game.tby))
        && distmin(game.tbx, game.tby, 0, 0) < BOLT_LIM) {
        if (u_at(ax, ay) ? couldsee(bx, by)
                         : clear_path(ax, ay, bx, by))
            return true;
        /* don't have line of sight, but might still be lined up
           if that lack of sight is due solely to boulders */
        if (boulderhandling === 0)
            return false;
        dx = sgn(ax - bx), dy = sgn(ay - by);
        boulderspots = 0;
        do {
            /* <bx,by> is guaranteed to eventually converge with <ax,ay> */
            bx += dx, by += dy;
            if (blocking_terrain(bx, by))
                return false;
            if (sobj_at(ONAMES.BOULDER, bx, by))
                ++boulderspots;
        } while (bx !== ax || by !== ay);
        /* reached target position without encountering obstacle */
        if (boulderhandling === 1 || rn2(2 + boulderspots) < 2)
            return true;
    }
    return false;
}

export function linedup_callback(ax, ay, bx, by, fnc) {
    /* These two values are set for use after successful return. */
    game.tbx = ax - bx;
    game.tby = ay - by;

    /* sometimes displacement makes a monster think that you're at its
       own location; prevent it from throwing and zapping in that case */
    if (!game.tbx && !game.tby)
        return false;

    /* straight line, orthogonal to the map or diagonal */
    if ((!game.tbx || !game.tby || Math.abs(game.tbx) === Math.abs(game.tby))
        && distmin(game.tbx, game.tby, 0, 0) < BOLT_LIM) {
        const dx = sgn(ax - bx), dy = sgn(ay - by);
        do {
            /* <bx,by> is guaranteed to eventually converge with <ax,ay> */
            bx += dx, by += dy;
            if (blocking_terrain(bx, by))
                return false;
            if (fnc(bx, by))
                return true;
        } while (bx !== ax || by !== ay);
    }
    return false;
}

// src/mthrowu.c:1376 m_lined_up() — is mtmp in position to use a ranged
// attack on mtarg?
export function m_lined_up(mtarg, mtmp) {
    const utarget = (mtarg === game.youmonst);
    const tx = utarget ? mtmp.mux : mtarg.mx;
    const ty = utarget ? mtmp.muy : mtarg.my;
    const ignore_boulders = utarget && (throws_rocks(game.mons[mtmp.mnum])
                                        || m_carrying(mtmp, ONAMES.WAN_STRIKING));

    /* hero concealment usually trumps monst awareness of being lined up */
    if (utarget && game.u.umonnum !== game.u.umonster && rn2(25)
        && (game.u.uundetected
            || (M_AP_TYPE(game.youmonst) !== M_AP_NOTHING
                && M_AP_TYPE(game.youmonst) !== M_AP_MONSTER)))
        return false;

    /* [no callers care about the 1 vs 2 situation any more] */
    return linedup(tx, ty, mtmp.mx, mtmp.my,
                   utarget ? (ignore_boulders ? 1 : 2) : 0);
}

// src/mthrowu.c:1398 lined_up() — is mtmp in position to use a ranged
// attack on hero?
export function lined_up(mtmp) {
    return m_lined_up(game.youmonst, mtmp) ? true : false;
}

// src/mthrowu.c:1417 hit_bars(); objp is a {obj} box
export async function hit_bars(objp, objx, objy, barsx, barsy, breakflags) {
    const otmp = objp.obj;
    const obj_type = otmp.otyp;
    const nodissolve = (game.level.at(barsx, barsy).wall_info & W_NONDIGGABLE) !== 0,
          your_fault = (breakflags & BRK_BY_HERO) !== 0,
          melee_attk = (breakflags & BRK_MELEE) !== 0;
    let noise = 0;

    if (your_fault
        ? await hero_breaks(otmp, objx, objy, breakflags)
        : await breaks(otmp, objx, objy)) {
        objp.obj = null; /* object is now gone */
        /* breakage makes its own noises */
        if (obj_type === ONAMES.POT_ACID) {
            if (cansee(barsx, barsy) && !nodissolve) {
                await pline_The('iron bars are dissolved!');
            } else {
                /* Soundeffect(se_angry_snakes, 100) */
                await You_hear(Hallucination() ? 'angry snakes!'
                                               : 'a hissing noise.');
            }
            if (!nodissolve)
                await dissolve_bars(barsx, barsy);
        }
    } else {
        if (!Deaf()) {
            const barsounds = ['', 'Whang', 'Whap', 'Flapp', 'Clink', 'Clonk'];
            const bsindx = (obj_type === ONAMES.BOULDER || obj_type === ONAMES.HEAVY_IRON_BALL)
                           ? 1
                           : harmless_missile(otmp) ? 2
                           : is_flimsy(otmp) ? 3
                           : (otmp.oclass === OCLASSES.COIN_CLASS
                              || game.objects[obj_type].oc_material === MATERIALS.GOLD
                              || game.objects[obj_type].oc_material === MATERIALS.SILVER)
                             ? 4
                             : barsounds.length - 1;

            /* Soundeffect(se[bsindx], 100) */
            await pline(`${barsounds[bsindx]}!`);
        }
        if (!(harmless_missile(otmp) || is_flimsy(otmp)))
            noise = 4 * 4;

        if (your_fault && (otmp.otyp === ONAMES.WAR_HAMMER
                           || otmp.otyp === ONAMES.HEAVY_IRON_BALL)) {
            /* iron ball isn't a weapon or wep-tool so doesn't use obj->spe;
               weight is normally 480 but can be increased by increments
               of 160 (scrolls of punishment read while already punished) */
            const spe = ((otmp.otyp === ONAMES.HEAVY_IRON_BALL) /* 3+ for iron ball */
                         ? Math.trunc(otmp.owt / WT_IRON_BALL_INCR)
                         : otmp.spe);
            /* chance: used in saving throw for the bars; more likely to
               break those when 'chance' is _lower_; acurrstr(): 3..25 */
            const chance = (melee_attk ? 40 : 60) - acurrstr() - spe;

            if (!rn2(Math.max(2, chance))) {
                await You('break the bars apart!');
                await dissolve_bars(barsx, barsy);
                noise = noise * 2;
            }
        }

        if (noise)
            await wake_nearto(barsx, barsy, noise);
    }
}

// src/mthrowu.c:1499 hits_bars(); obj_p is a {obj} box, set to null if the
// object breaks
export async function hits_bars(obj_p, x, y, barsx, barsy, always_hit, whodidit) {
    const otmp = obj_p.obj;
    const obj_type = otmp.otyp;
    let hits = !!always_hit;

    if (!hits)
        switch (otmp.oclass) {
        case OCLASSES.WEAPON_CLASS: {
            const oskill = game.objects[obj_type].oc_skill;

            hits = (oskill !== -SKILLS.P_BOW && oskill !== -SKILLS.P_CROSSBOW
                    && oskill !== -SKILLS.P_DART && oskill !== -SKILLS.P_SHURIKEN
                    && oskill !== SKILLS.P_SPEAR
                    && oskill !== SKILLS.P_KNIFE); /* but not dagger */
            break;
        }
        case OCLASSES.ARMOR_CLASS:
            hits = (game.objects[obj_type].oc_armcat !== ARM_GLOVES);
            break;
        case OCLASSES.TOOL_CLASS:
            hits = (obj_type !== ONAMES.SKELETON_KEY && obj_type !== ONAMES.LOCK_PICK
                    && obj_type !== ONAMES.CREDIT_CARD && obj_type !== ONAMES.TALLOW_CANDLE
                    && obj_type !== ONAMES.WAX_CANDLE && obj_type !== ONAMES.LENSES
                    && obj_type !== ONAMES.TIN_WHISTLE && obj_type !== ONAMES.MAGIC_WHISTLE);
            break;
        case OCLASSES.ROCK_CLASS: /* includes boulder */
            if (obj_type !== ONAMES.STATUE || game.mons[otmp.corpsenm].msize > MFLAGS.MZ_TINY)
                hits = true;
            break;
        case OCLASSES.FOOD_CLASS:
            if (obj_type === ONAMES.CORPSE && game.mons[otmp.corpsenm].msize > MFLAGS.MZ_TINY)
                hits = true;
            else
                hits = (obj_type === ONAMES.MEAT_STICK
                        || obj_type === ONAMES.ENORMOUS_MEATBALL);
            break;
        case OCLASSES.SPBOOK_CLASS:
        case OCLASSES.WAND_CLASS:
        case OCLASSES.BALL_CLASS:
        case OCLASSES.CHAIN_CLASS:
            hits = true;
            break;
        default:
            break;
        }

    if (hits && whodidit !== -1) {
        await hit_bars(obj_p, x, y, barsx, barsy,
                       (whodidit === 1) ? BRK_BY_HERO : 0);
    }

    return hits;
}
