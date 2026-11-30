// do_wear.js — wearing and taking off armour.
// C ref: src/do_wear.c
//
// Initial u.uac is 0 when the first startup status is drawn. u_init's later
// find_ac() computes the real value before welcome and moveloop paging.

import { BUFSZ, W_ARMOR, GETOBJ_SUGGEST, GETOBJ_EXCLUDE, LEFT_HANDED } from './const.js';
import { obj_resists } from './zap.js';
import { selftouch, instapetrify } from './trap.js';
import { remove_worn_item } from './steal.js';
import { set_bc } from './ball.js';
import { gulp_blnd_check } from './mhitu.js';
import { shirt_simple_name, shield_simple_name, vtense } from './objnam.js';
import { urgent_pline } from './display.js';
import { artifact_light, retouch_object } from './artifact.js';
import { condtests } from './botl.js';
import { make_glib, make_hallucinated, toggle_blindness } from './potion.js';
import { end_burn } from './timeout.js';
import { setnotworn, which_armor } from './worn.js';
import { game } from './gstate.js';
import { propertyExtrinsic } from './hero_properties.js';
import { shk_your } from './shk.js';
import { mons } from './monst_data.js';
import { objects, ONAMES, OCLASSES } from './objects_data.js';
import { W_ARM, W_ARMC, W_ARMH, W_ARMS, W_ARMG, W_ARMF, W_ARMU, W_TOOL,
         W_RINGL, W_RINGR, W_AMUL, W_WEP, W_SWAPWEP, W_QUIVER, AC_MAX,
         W_WEAPONS, ECMD_TIME, TT_BEARTRAP, TT_INFLOOR, I_SPECIAL,
         WORN_ARMOR, WORN_CLOAK, WORN_SHIRT, WORN_HELMET, WORN_GLOVES,
         WORN_SHIELD, WORN_BOOTS, WORN_AMUL, WORN_BLINDF,
         LEFT_RING, RIGHT_RING, TIMEOUT, A_STR, A_INT, A_WIS, A_DEX, A_CON,
         A_CHA, A_MAX, A_CURRENT, A_ORIGINAL, A_CHAOTIC, A_LAWFUL, A_NEUTRAL, NH_BLACK,
         INTRINSIC, HEAD, HAND, FINGER, FACE, CQ_CANNED, st_corpse,
         st_petrifies, MENU_TRADITIONAL, MENU_COMBINATION, MENU_FULL,
         ALL_TYPES_SELECTED, ALL_FINISHED, SIGNAL_NOMENU, USE_INVLET, INVORDER_SORT, PICK_ANY,
         FROMOUTSIDE, ARTICLE_YOUR, SUPPRESS_SADDLE, SUPPRESS_HALLUCINATION } from './const.js';
import { setworn } from './worn.js';
import { welded, is_sword, setuwep, setuswapwep, setuqwep, empty_handed }
    from './wield.js';
import { bimanual, is_metallic } from './obj.js';
import { nolimbs, nohands, touch_petrifies, verysmall, humanoid, has_head, is_clinger } from './mondata.js';
import { sgn } from './hacklib.js';
import { erode_obj, float_up, float_down, is_flammable, is_rustprone, is_crackable, is_rottable,
         is_corrodeable, is_damageable } from './trap.js';
import { curse, erosion_matters, set_bknown } from './mkobj.js';
import { rn1, rn2, rnd } from './rng.js';
import { ERODE_BURN, ERODE_RUST, ERODE_CRACK, ERODE_ROT, ERODE_CORRODE,
         ERODE_NONE, EF_PAY, EF_DESTROY, ER_NOTHING,
         ER_DESTROYED } from './const.js';
import { set_occupation, stop_occupation } from './allmain.js';
import { newsym, pline, see_monsters } from './display.js';
import { There, You, You_feel, You_cant, Your, impossible } from './pline.js';
import { an, ansimpleoname, xname, yname, doname, the, safe_typename, Tobjnam, gloves_simple_name,
         boots_simple_name, suit_simple_name, Yname2, makeplural,
         makesingular, otense, corpse_xname, CXN_NOCORPSE,
         CXN_NOARTICLE, CXN_SINGULAR, CXN_ARTICLE, thesimpleoname,
         simpleonames, killer_xname, obj_is_pname,
         ARM_SUIT, ARM_SHIELD, ARM_HELM, ARM_GLOVES, ARM_BOOTS,
         ARM_CLOAK, ARM_SHIRT } from './objnam.js';
import { makeknown, observe_object } from './o_init.js';
import { hcolor, x_monnam } from './do_name.js';
import { ART_OGRESMASHER } from './artilist_data.js';
import { cmdq_pop } from './cmd.js';
import { CMDQ_KEY, ECMD_FAIL, ECMD_CANCEL } from './const.js';
import { prinv, update_inventory, useup, ECMD_OK, ggetobj, is_worn, wearing_armor }
    from './invent.js';
import { nomul, spoteffects, unmul } from './hack.js';
import { tty_yn_function } from './tty/topl.js';
import { ACURR, adjalign, change_luck, encumber_msg, Fast,
         Very_fast } from './attrib.js';
import { paranoia_bits, PARANOID_REMOVE } from './options.js';
import { Blind, Flying, Glib, Hallucination, Invis, Levitation, Stone_resistance,
         Protection_from_shape_changers, See_invisible, Detect_monsters, Punished } from './youprop.js';
import { body_part, change_sex, poly_gender, float_vs_flight } from './polyself.js';
import { surface, has_ceiling } from './dungeon.js';
import { region_danger } from './region.js';
import { make_slimed } from './potion.js';
import { can_be_strangled, cant_drown } from './mondata.js';
import { livelog_newform } from './polyself.js';
import { trycall, hliquid } from './do_name.js';
import { set_mimic_blocking } from './display.js';
import { restartcham, rescham, is_pool, is_lava } from './mon.js';
import { drown } from './trap.js';
import { Swimming, Breathless, Underwater, Unchanging } from './youprop.js';
import { NECK, Is_waterlevel, Is_airlevel } from './const.js';
import { is_pool_or_lava } from './dbridge.js';
import { pline_The } from './pline.js';
import { silly_thing } from './invent.js';
import { arti_light_description } from './light.js';
import { begin_burn } from './timeout.js';
import { is_flimsy, WrappingAllowed } from './obj.js';
import { cantweararm, has_horns, num_horns, slithy } from './mondata.js';
import { racial_exception } from './worn.js';
import { MFLAGS, MONSYMS } from './monst_data.js';
import { TT_LAVA, TT_BURIEDBALL, FOOT, LEG, plur, RIGHT_HANDED, Upolyd } from './const.js';
import { uchangealign } from './attrib.js';
import { A_CG_HELM_ON, A_CG_HELM_OFF } from './const.js';
import { W_ACCESSORY } from './const.js';

const OCLASSES_ARMOR = OCLASSES.ARMOR_CLASS;
const OCLASSES_RING = OCLASSES.RING_CLASS;
const OCLASSES_AMULET = OCLASSES.AMULET_CLASS;

export function worn(mask) {
    return (game.invent || []).find(o => (o.owornmask & mask) !== 0) || null;
}

// include/obj.h:126 greatest_erosion()
export function greatest_erosion(obj) {
    const a = obj.oeroded || 0, b = obj.oeroded2 || 0;
    return a > b ? a : b;
}

// include/hack.h:1526 ARM_BONUS(). include/objclass.h:102 aliases a_ac onto
// the oc_oc1 union member, which is the name the generated table carries.
export function ARM_BONUS(obj) {
    const a_ac = objects[obj.otyp].oc_oc1;
    return a_ac + (obj.spe || 0) - Math.min(greatest_erosion(obj), a_ac);
}

// src/do_wear.c:2473 find_ac()
export function find_ac() {
    const u = game.u;
    let uac = mons[u.umonnum ?? 0].ac;   /* base AC for the current form */

    for (const mask of [W_ARM, W_ARMC, W_ARMH, W_ARMF, W_ARMS, W_ARMG, W_ARMU]) {
        const obj = worn(mask);
        if (obj) uac -= ARM_BONUS(obj);
    }
    for (const mask of [W_RINGL, W_RINGR]) {
        const obj = worn(mask);
        if (obj && obj.otyp === ONAMES.RIN_PROTECTION) uac -= (obj.spe || 0);
    }
    const amul = u.uamul;
    if (amul && amul.otyp === ONAMES.AMULET_OF_GUARDING) uac -= 2;

    if (((u.intrinsic?.HProtection || 0) & INTRINSIC) !== 0)
        uac -= (u.ublessed || 0);
    uac -= (u.uspellprot || 0);

    if (Math.abs(uac) > AC_MAX) uac = sgn(uac) * AC_MAX;

    if (uac !== u.uac) {
        u.uac = uac;
        game.disp = game.disp || {};
        game.disp.botl = true;
    }
}

// src/do_wear.c:2528 glibr(), the once-per-turn slippery-fingers drop.
export async function glibr() {
    const u = game.u;
    const urighty = (u.uhandedness ?? 0) === 0;
    const uwep = u.uwep;
    let xfl = 0, wastwoweap = false, otherwep = null;

    const leftfall = !!u.uleft && !u.uleft.cursed
        && (!uwep || !(welded(uwep) && !urighty) || !bimanual(uwep));
    const rightfall = !!u.uright && !u.uright.cursed
        && (!uwep || !(welded(uwep) && urighty) || !bimanual(uwep));
    const { dropx, canletgo } = await import('./do.js');
    const { cmdq_clear } = await import('./cmd.js');

    if (!u.uarmg && (leftfall || rightfall)
        && !nolimbs(game.youmonst.data)) {
        await Your(`${leftfall && rightfall ? 'rings slip' : 'ring slips'} `
                   + `off your ${leftfall && rightfall
                       ? 'fingers' : body_part(FINGER)}.`);
        xfl++;
        if (leftfall) {
            const obj = u.uleft;
            await Ring_off(obj);
            await dropx(obj);
            cmdq_clear(CQ_CANNED);
        }
        if (rightfall) {
            const obj = u.uright;
            await Ring_off(obj);
            await dropx(obj);
            cmdq_clear(CQ_CANNED);
        }
    }

    let obj = u.uswapwep;
    if (u.twoweap && obj) {
        const { weapon_descr } = await import('./weapon.js');
        otherwep = is_sword(obj) ? 'sword' : weapon_descr(obj);
        if (obj.quan > 1)
            otherwep = makeplural(otherwep);
        const hand = body_part(HAND);
        const which = urighty ? 'left ' : 'right ';
        await Your(`${otherwep} ${xfl ? 'also ' : ''}`
                   + `${otense(obj, 'slip')} from your ${which}${hand}.`);
        xfl++;
        wastwoweap = true;
        setuswapwep(null);
        cmdq_clear(CQ_CANNED);
        if (canletgo(obj, ''))
            await dropx(obj);
    }

    obj = u.uwep;
    if (obj && obj.otyp !== ONAMES.AKLYS && !welded(obj)) {
        const { weapon_descr } = await import('./weapon.js');
        const savequan = obj.quan;
        let thiswep = is_sword(obj) ? 'sword' : weapon_descr(obj);
        if (otherwep && thiswep !== makesingular(otherwep))
            otherwep = null;
        if (obj.quan > 1) {
            if (thiswep === 'food')
                obj.quan = 1;
            else
                thiswep = makeplural(thiswep);
        }
        let hand = body_part(HAND), which = '';
        if (bimanual(obj))
            hand = makeplural(hand);
        else if (wastwoweap)
            which = urighty ? 'right ' : 'left ';
        await pline(`${thiswep.startsWith('corpse') ? 'The' : 'Your'} `
                    + `${otherwep ? 'other ' : ''}${thiswep} `
                    + `${xfl ? 'also ' : ''}${otense(obj, 'slip')} `
                    + `from your ${which}${hand}.`);
        obj.quan = savequan;
        await setuwep(null);
        cmdq_clear(CQ_CANNED);
        if (canletgo(obj, ''))
            await dropx(obj);
    }
}

// src/do_wear.c:608 wielding_corpse()
export async function wielding_corpse(obj, how, voluntary) {
    const u = game.u;
    if (!obj || obj.otyp !== ONAMES.CORPSE || u.uarmg)
        return;
    if (obj !== u.uwep && (obj !== u.uswapwep || !u.twoweap))
        return;

    if (touch_petrifies(game.mons[obj.corpsenm]) && !Stone_resistance()) {
        await You(`${how && is_gloves(how) ? 'now wield' : 'are wielding'} ${
            corpse_xname(obj, null, CXN_ARTICLE)} in your bare ${makeplural(body_part(HAND))}.`);
        const hbuf = how
            ? `${voluntary ? 'removing' : 'losing'} ${is_gloves(how)
                ? gloves_simple_name(how) : simpleonames(how).replace('set of ', '')}`
            : 'resistance timing out';
        await instapetrify(`${hbuf} while wielding ${killer_xname(obj)}`.slice(0, BUFSZ - 1));
        if (!Stone_resistance())
            await remove_worn_item(obj, false);
    }
}

// src/do_wear.c:646 Gloves_off()
export async function Gloves_off() {
    const u = game.u;
    const gloves = u.uarmg;
    const props = (u.uprops ||= {});
    const intrinsic = (u.intrinsic ||= {});
    const oldprop = propertyExtrinsic(u, PROP_KEYS[game.objects[gloves.otyp].oc_oprop])
        & ~WORN_GLOVES;
    const on_purpose = !game.context.mon_moving && !gloves.in_use;
    const takeoff = (game.context_takeoff ||= {});
    takeoff.mask &= ~W_ARMG;

    switch (gloves.otyp) {
    case ONAMES.LEATHER_GLOVES:
        break;
    case ONAMES.GAUNTLETS_OF_FUMBLING:
        if (!oldprop && !((intrinsic.HFumbling || 0) & ~TIMEOUT)) {
            intrinsic.HFumbling = 0;
            delete props.FUMBLING;
        }
        break;
    case ONAMES.GAUNTLETS_OF_POWER:
        makeknown(gloves.otyp);
        (game.disp ||= {}).botl = true;
        break;
    case ONAMES.GAUNTLETS_OF_DEXTERITY:
        if (!takeoff.cancelled_don)
            adj_abon(gloves, -gloves.spe);
        break;
    default:
        await impossible(`Unknown type of gloves (${gloves.otyp})`);
    }
    setworn(null, W_ARMG);
    takeoff.cancelled_don = false;
    await encumber_msg();

    if (Glib())
        make_glib(0);
    if (u.uwep && u.uwep.otyp === ONAMES.CORPSE)
        await wielding_corpse(u.uwep, gloves, on_purpose);
    if (u.twoweap && u.uswapwep && u.uswapwep.otyp === ONAMES.CORPSE)
        await wielding_corpse(u.uswapwep, gloves, on_purpose);
    if (condtests.find(c => c.id === 'bl_bareh').enabled)
        (game.disp ||= {}).botl = true;
    return 0;
}

// src/do_wear.c:798 dragon_armor_handling()
async function dragon_armor_handling(otmp, puton, on_purpose) {
    if (!otmp)
        return;
    const props = (game.u.uprops ||= {});

    switch (otmp.otyp) {
    case ONAMES.BLACK_DRAGON_SCALES:
    case ONAMES.BLACK_DRAGON_SCALE_MAIL:
        if (puton) {
            props.DRAIN_RES = (props.DRAIN_RES || 0) | W_ARM;
        } else {
            props.DRAIN_RES &= ~W_ARM;
            if (!props.DRAIN_RES)
                delete props.DRAIN_RES;
        }
        break;
    case ONAMES.BLUE_DRAGON_SCALES:
    case ONAMES.BLUE_DRAGON_SCALE_MAIL:
        if (puton) {
            if (!Very_fast())
                await You(`speed up${Fast() ? ' a bit more' : ''}.`);
            props.FAST = (props.FAST || 0) | W_ARM;
        } else {
            props.FAST &= ~W_ARM;
            if (!props.FAST)
                delete props.FAST;
            if (!Very_fast() && !game.context_takeoff?.cancelled_don)
                await You('slow down.');
        }
        break;
    case ONAMES.GREEN_DRAGON_SCALES:
    case ONAMES.GREEN_DRAGON_SCALE_MAIL:
        if (puton) {
            props.SICK_RES = (props.SICK_RES || 0) | W_ARM;
        } else {
            props.SICK_RES &= ~W_ARM;
            if (!props.SICK_RES)
                delete props.SICK_RES;
        }
        break;
    case ONAMES.RED_DRAGON_SCALES:
    case ONAMES.RED_DRAGON_SCALE_MAIL:
        if (puton) {
            props.INFRAVISION = (props.INFRAVISION || 0) | W_ARM;
        } else {
            props.INFRAVISION &= ~W_ARM;
            if (!props.INFRAVISION)
                delete props.INFRAVISION;
        }
        await see_monsters();
        break;
    case ONAMES.GOLD_DRAGON_SCALES:
    case ONAMES.GOLD_DRAGON_SCALE_MAIL:
        await make_hallucinated(puton ? 0 : 1, !game.program_state?.restoring, W_ARM);
        break;
    case ONAMES.ORANGE_DRAGON_SCALES:
    case ONAMES.ORANGE_DRAGON_SCALE_MAIL:
        if (puton) {
            props.FREE_ACTION = (props.FREE_ACTION || 0) | W_ARM;
        } else {
            props.FREE_ACTION &= ~W_ARM;
            if (!props.FREE_ACTION)
                delete props.FREE_ACTION;
        }
        break;
    case ONAMES.YELLOW_DRAGON_SCALES:
    case ONAMES.YELLOW_DRAGON_SCALE_MAIL:
        if (puton) {
            props.STONE_RES = (props.STONE_RES || 0) | W_ARM;
        } else {
            props.STONE_RES &= ~W_ARM;
            if (!props.STONE_RES)
                delete props.STONE_RES;
            await wielding_corpse(game.u.uwep, otmp, on_purpose);
            await wielding_corpse(game.u.uswapwep, otmp, on_purpose);
        }
        break;
    case ONAMES.WHITE_DRAGON_SCALES:
    case ONAMES.WHITE_DRAGON_SCALE_MAIL:
        if (puton) {
            props.SLOW_DIGESTION = (props.SLOW_DIGESTION || 0) | W_ARM;
        } else {
            props.SLOW_DIGESTION &= ~W_ARM;
            if (!props.SLOW_DIGESTION)
                delete props.SLOW_DIGESTION;
        }
        break;
    default:
        break;
    }
}

// src/do_wear.c Armor_on() — called when a suit becomes worn.
//
// The core is two lines and it is SCREEN-VISIBLE: setting uarm.known makes
// the suit's enchantment evident, which is what lets the status line show the
// real AC. C's comment says exactly that.
//
// dragon_armor_handling and the artifact-light branch (begin_burn plus its
// "begins to shine" message) are recorded; neither fires for ordinary
// starting armour.
export async function Armor_on() {
    if (!game.u.uarm)   /* no known instances of !uarm here but play it safe */
        return 0;
    if (!game.u.uarm.known) {
        game.u.uarm.known = 1; /* suit's +/- evident because of status line AC */
        update_inventory();
    }
    await dragon_armor_handling(game.u.uarm, true, true);
    /* gold DSM requires extra handling since it emits light when worn;
       do that after the special armor handling */
    if (artifact_light(game.u.uarm) && !game.u.uarm.lamplit) {
        begin_burn(game.u.uarm, false);
        if (!Blind())
            await pline(`${Yname2(game.u.uarm)} ${otense(game.u.uarm, 'begin')} to shine ${
                arti_light_description(game.u.uarm)}!`);
    }
    return 0;
}

function is_gold_dragon_armor(obj) {
    return obj?.otyp === ONAMES.GOLD_DRAGON_SCALES
        || obj?.otyp === ONAMES.GOLD_DRAGON_SCALE_MAIL;
}

function gold_dragon_light_radius(obj) {
    let radius = obj.blessed ? 3 : obj.cursed ? 1 : 2;
    if (obj.otyp === ONAMES.GOLD_DRAGON_SCALE_MAIL)
        radius++;
    return radius;
}

function gold_dragon_light_description(obj) {
    return ['strangely', 'dimly', 'brightly', 'brilliantly', 'radiantly'][
        gold_dragon_light_radius(obj)] || 'strangely';
}

async function begin_gold_dragon_light(obj) {
    const { new_light_source, LS_OBJECT } = await import('./light.js');
    obj.lamplit = 1;
    new_light_source(game.u.ux, game.u.uy, gold_dragon_light_radius(obj),
                     LS_OBJECT, obj.o_id);
    game.vision_full_recalc = 1;
    update_inventory();
    if (!Blind())
        await pline(`${Yname2(obj)} begins to shine ${
            gold_dragon_light_description(obj)}!`);
}

async function end_gold_dragon_light(obj) {
    const { del_light_source, LS_OBJECT } = await import('./light.js');
    del_light_source(LS_OBJECT, obj.o_id);
    obj.lamplit = 0;
    game.vision_full_recalc = 1;
    update_inventory();
    if (!Blind())
        await pline(`${Tobjnam(obj, 'stop')} shining.`);
}

/* Every armor-slot on-handler ends by revealing the item's enchantment: the
   status-line AC change makes its +/- value evident. Slot-specific magical
   effects remain in their dedicated handlers; these common tails cover the
   ordinary armor paths. */
function reveal_worn_armor(mask) {
    const obj = worn(mask);
    if (obj && !obj.known) {
        obj.known = 1;
        update_inventory();
    }
    return 0;
}

async function Cloak_on() {
    const uarmc = worn(W_ARMC);
    if (!uarmc)
        return 0;
    const prop = PROP_KEYS[game.objects[uarmc.otyp].oc_oprop];
    const oldprop = prop
        ? propertyExtrinsic(game.u, prop) & ~WORN_CLOAK : 0;

    switch (uarmc.otyp) {
    case ONAMES.CLOAK_OF_PROTECTION:
        makeknown(uarmc.otyp);
        break;
    case ONAMES.ELVEN_CLOAK:
        await toggle_stealth(uarmc, oldprop, true);
        break;
    case ONAMES.CLOAK_OF_DISPLACEMENT:
        await toggle_displacement(uarmc, oldprop, true);
        break;
    case ONAMES.MUMMY_WRAPPING:
        if ((game.u.intrinsic?.HInvis || game.u.uprops?.INVIS) && !Blind()) {
            newsym(game.u.ux, game.u.uy);
            await You(`can ${See_invisible()
                ? 'no longer see through yourself' : 'see yourself'}!`);
        }
        break;
    case ONAMES.CLOAK_OF_INVISIBILITY:
        if (!oldprop && !game.u.intrinsic?.HInvis && !Blind()) {
            makeknown(uarmc.otyp);
            newsym(game.u.ux, game.u.uy);
            await pline(`Suddenly you can${See_invisible()
                ? ' see through' : 'not see'} yourself.`);
        }
        break;
    case ONAMES.OILSKIN_CLOAK:
        await pline(`${Tobjnam(uarmc, 'fit')} very tightly.`);
        break;
    case ONAMES.ALCHEMY_SMOCK:
        (game.u.uprops ||= {}).ACID_RES =
            (game.u.uprops.ACID_RES || 0) | WORN_CLOAK;
        break;
    }
    return reveal_worn_armor(W_ARMC);
}

// src/do_wear.c:383 Cloak_off()
export async function Cloak_off() {
    const otmp = game.u.uarmc;
    const prop = PROP_KEYS[game.objects[otmp.otyp].oc_oprop];
    const oldprop = prop
        ? propertyExtrinsic(game.u, prop) & ~WORN_CLOAK : 0;

    (game.context_takeoff ||= {}).mask &= ~W_ARMC;
    setworn(null, W_ARMC);
    switch (otmp.otyp) {
    case ONAMES.ELVEN_CLOAK:
        await toggle_stealth(otmp, oldprop, false);
        break;
    case ONAMES.CLOAK_OF_DISPLACEMENT:
        await toggle_displacement(otmp, oldprop, false);
        break;
    case ONAMES.MUMMY_WRAPPING:
        if (Invis() && !Blind()) {
            newsym(game.u.ux, game.u.uy);
            await You(`can ${See_invisible()
                ? 'see through yourself' : 'no longer see yourself'}.`);
        }
        break;
    case ONAMES.CLOAK_OF_INVISIBILITY:
        if (!oldprop && !game.u.intrinsic?.HInvis && !Blind()) {
            makeknown(otmp.otyp);
            newsym(game.u.ux, game.u.uy);
            await pline(`Suddenly you can ${See_invisible()
                ? 'no longer see through yourself' : 'see yourself'}.`);
        }
        break;
    case ONAMES.ALCHEMY_SMOCK: {
        const left = (game.u.uprops?.ACID_RES || 0) & ~WORN_CLOAK;
        if (left)
            game.u.uprops.ACID_RES = left;
        else if (game.u.uprops)
            delete game.u.uprops.ACID_RES;
        break;
    }
    }
}
async function Helmet_on() {
    const uarmh = worn(W_ARMH);
    if (!uarmh)
        return 0;

    switch (uarmh.otyp) {
    case ONAMES.FEDORA:
        if (game.urole?.name?.m === 'Archeologist')
            change_luck(1);
        break;
    case ONAMES.HELM_OF_CAUTION:
        await see_monsters();
        break;
    case ONAMES.HELM_OF_BRILLIANCE:
        adjust_helmet_brilliance(uarmh, uarmh.spe || 0);
        break;
    case ONAMES.CORNUTHAUM:
        attribute_bonus_array()[A_CHA] +=
            game.urole?.name?.m === 'Wizard' ? 1 : -1;
        (game.disp ||= {}).botl = true;
        makeknown(uarmh.otyp);
        break;
    case ONAMES.HELM_OF_OPPOSITE_ALIGNMENT:
        uarmh.known = 1;
        await uchangealign(
            game.u.ualign.type !== A_NEUTRAL
                ? -game.u.ualign.type
                : ((uarmh.o_id || 0) % 2 ? A_CHAOTIC : A_LAWFUL),
            A_CG_HELM_ON);
        /* fall through: opposite-alignment helms and dunce caps autocurse */
    case ONAMES.DUNCE_CAP:
        if (!uarmh.cursed) {
            if (Blind())
                await pline(`${Tobjnam(uarmh, 'vibrate')} for a moment.`);
            else
                await pline(`${Tobjnam(uarmh, 'glow')} ${hcolor(NH_BLACK)} `
                            + 'for a moment.');
            await curse(uarmh);
            if (Blind())
                set_bknown(uarmh, 0);
            else if (game.urole?.name?.m === 'Priest')
                set_bknown(uarmh, 1);
            else if (uarmh.bknown)
                update_inventory();
        }
        (game.disp ||= {}).botl = true;
        if (Hallucination()) {
            await pline('My brain hurts!');
        } else if (uarmh.otyp === ONAMES.DUNCE_CAP) {
            const score = (game.u.acurr?.a?.[A_INT] || 0)
                + (game.u.abon?.a?.[A_INT] || 0)
                + (game.u.atemp?.a?.[A_INT] || 0);
            await You_feel(ACURR(A_INT) <= score
                ? 'like sitting in a corner.' : 'giddy.');
        } else {
            makeknown(ONAMES.HELM_OF_OPPOSITE_ALIGNMENT);
        }
        break;
    }
    return reveal_worn_armor(W_ARMH);
}

function adjust_helmet_brilliance(obj, delta) {
    if (delta) {
        makeknown(obj.otyp);
        const abon = attribute_bonus_array();
        abon[A_INT] += delta;
        abon[A_WIS] += delta;
    }
    (game.disp ||= {}).botl = true;
}

// src/do_wear.c:518 Helmet_off()
export async function Helmet_off() {
    const otmp = game.u.uarmh;
    (game.context_takeoff ||= {}).mask &= ~W_ARMH;
    switch (otmp.otyp) {
    case ONAMES.FEDORA:
        if (game.urole?.name?.m === 'Archeologist')
            change_luck(-1);
        break;
    case ONAMES.DUNCE_CAP:
        (game.disp ||= {}).botl = true;
        break;
    case ONAMES.CORNUTHAUM:
        if (!game.context_takeoff?.cancelled_don) {
            attribute_bonus_array()[A_CHA] +=
                game.urole?.name?.m === 'Wizard' ? -1 : 1;
            (game.disp ||= {}).botl = true;
        }
        break;
    case ONAMES.HELM_OF_TELEPATHY:
    case ONAMES.HELM_OF_CAUTION:
        setworn(null, W_ARMH);
        await see_monsters();
        return;
    case ONAMES.HELM_OF_BRILLIANCE:
        if (!game.context_takeoff?.cancelled_don)
            adjust_helmet_brilliance(otmp, -(otmp.spe || 0));
        break;
    case ONAMES.HELM_OF_OPPOSITE_ALIGNMENT:
        await uchangealign(
            game.u.ualignbase?.[A_CURRENT] ?? game.u.ualign.type,
            A_CG_HELM_OFF);
        break;
    }
    setworn(null, W_ARMH);
    game.context_takeoff.cancelled_don = false;
}

function attribute_bonus_array() {
    const abon = (game.u.abon ||= {});
    return abon.a ||= new Array(game.u.acurr?.a?.length || 6).fill(0);
}
function Gloves_on() {
    const uarmg = worn(W_ARMG);
    if (!uarmg)
        return 0;

    switch (uarmg.otyp) {
    case ONAMES.GAUNTLETS_OF_POWER:
        makeknown(uarmg.otyp);
        (game.disp ||= {}).botl = true;
        break;
    case ONAMES.GAUNTLETS_OF_DEXTERITY:
        if (uarmg.spe) {
            makeknown(uarmg.otyp);
            attribute_bonus_array()[A_DEX] += uarmg.spe;
        }
        (game.disp ||= {}).botl = true;
        break;
    case ONAMES.GAUNTLETS_OF_FUMBLING: {
        const intrinsic = (game.u.intrinsic ||= {});
        const old = intrinsic.HFumbling || 0;
        const oldprop = (game.u.uprops?.FUMBLING || 0) & ~WORN_GLOVES;
        if (!oldprop && !(old & ~TIMEOUT))
            intrinsic.HFumbling = (old & ~TIMEOUT)
                | Math.min(TIMEOUT, (old & TIMEOUT) + rnd(20));
        break;
    }
    }
    return reveal_worn_armor(W_ARMG);
}
function Shield_on() { return reveal_worn_armor(W_ARMS); }
function Shirt_on()  { return reveal_worn_armor(W_ARMU); }

/* include/prop.h enum prop_types, index to native property key. Setworn's
   generic property arm uses these keys through hero_properties. Index 0 grants no property,
   but C still stores its worn-slot mask for Ring_off_or_gone's sanity check. */
export const PROP_KEYS = ['0',
    'FIRE_RES', 'COLD_RES', 'SLEEP_RES', 'DISINT_RES', 'SHOCK_RES',
    'POISON_RES', 'ACID_RES', 'STONE_RES', 'DRAIN_RES', 'SICK_RES',
    'INVULNERABLE', 'ANTIMAGIC', 'STUNNED', 'CONFUSION', 'BLINDED', 'DEAF',
    'SICK', 'STONED', 'STRANGLED', 'VOMITING', 'GLIB', 'SLIMED', 'HALLUC',
    'HALLUC_RES', 'FUMBLING', 'WOUNDED_LEGS', 'SLEEPY', 'HUNGER',
    'SEE_INVIS', 'TELEPAT', 'WARNING', 'WARN_OF_MON', 'WARN_UNDEAD',
    'SEARCHING', 'CLAIRVOYANT', 'INFRAVISION', 'DETECT_MONSTERS', 'BLND_RES',
    'ADORNED', 'INVIS', 'DISPLACED', 'STEALTH', 'AGGRAVATE_MONSTER',
    'CONFLICT', 'JUMPING', 'TELEPORT', 'TELEPORT_CONTROL', 'LEVITATION',
    'FLYING', 'WWALKING', 'SWIMMING', 'MAGICAL_BREATHING', 'PASSES_WALLS',
    'SLOW_DIGESTION', 'HALF_SPDAM', 'HALF_PHDAM', 'REGENERATION',
    'ENERGY_REGENERATION', 'PROTECTION', 'PROT_FROM_SHAPE_CHANGERS',
    'POLYMORPH', 'POLYMORPH_CONTROL', 'UNCHANGING', 'FAST', 'REFLECTING',
    'FREE_ACTION', 'FIXED_ABIL', 'LIFESAVED'];

// src/do_wear.c:1539 set_wear()
export async function set_wear(obj) {
    game.initial_don = !obj;

    if (!obj ? game.u.ublindf : obj === game.u.ublindf)
        await Blindf_on(game.u.ublindf);
    if (!obj ? game.u.uright : obj === game.u.uright)
        await Ring_on(game.u.uright);
    if (!obj ? game.u.uleft : obj === game.u.uleft)
        await Ring_on(game.u.uleft);
    if (!obj ? game.u.uamul : obj === game.u.uamul)
        await Amulet_on(game.u.uamul);

    if (!obj ? game.u.uarmu : obj === game.u.uarmu)
        await Shirt_on();
    if (!obj ? game.u.uarm : obj === game.u.uarm)
        await Armor_on();
    if (!obj ? game.u.uarmc : obj === game.u.uarmc)
        await Cloak_on();
    if (!obj ? game.u.uarmf : obj === game.u.uarmf)
        await Boots_on();
    if (!obj ? game.u.uarmg : obj === game.u.uarmg)
        await Gloves_on();
    if (!obj ? game.u.uarmh : obj === game.u.uarmh)
        await Helmet_on();
    if (!obj ? game.u.uarms : obj === game.u.uarms)
        await Shield_on();

    game.initial_don = false;
}

function note_unported_do_wear(what) {
    (game.unported ||= new Set()).add('do_wear:' + what);
}

/* ---- the wear/take-off command layer (src/do_wear.c:1729-2489) ---- */

/* include/obj.h:278 — each of these is TWO tests in C: the object is armour
   AND its oc_armcat matches. oc_subtyp is a union field that means the weapon
   skill for a weapon, so without the class test a weapon whose skill happens
   to be 1 reads as a shield. */
const is_suit   = (o) => o.oclass === OCLASSES.ARMOR_CLASS
                         && objects[o.otyp].oc_subtyp === 0; /* ARM_SUIT */
const is_shield = (o) => o.oclass === OCLASSES.ARMOR_CLASS
                         && objects[o.otyp].oc_subtyp === 1;
const is_helmet = (o) => o.oclass === OCLASSES.ARMOR_CLASS
                         && objects[o.otyp].oc_subtyp === 2;
const is_gloves = (o) => o.oclass === OCLASSES.ARMOR_CLASS
                         && objects[o.otyp].oc_subtyp === 3;
const is_boots  = (o) => objects[o.otyp].oc_subtyp === 4;
const is_cloak  = (o) => objects[o.otyp].oc_subtyp === 5;
const is_shirt  = (o) => objects[o.otyp].oc_subtyp === 6;

/* setworn()/setnotworn() live in js/worn.js (src/worn.c), imported above.
   The reduced local copies that only tracked owornmask and a boolean
   property flag were replaced when the worn[] table landed there. */

/* src/do_wear.c:1574 donning() — is a multi-turn wear of otmp in progress?
   ga.afternmv can only hold a handler this port has; comparisons against
   unported handlers are vacuously false, exactly as if they could never be
   in progress (they cannot: nothing sets afternmv to a missing function). */
export function donning(otmp) {
    let result = false;

    if (doffing(otmp))
        result = true;
    else if (otmp === game.u.uarm)
        result = (game.afternmv === Armor_on);
    else if (otmp === game.u.uarmc)
        result = (game.afternmv === Cloak_on);
    else if (otmp === game.u.uarmh)
        result = (game.afternmv === Helmet_on);
    else if (otmp === game.u.uarmg)
        result = (game.afternmv === Gloves_on);
    else if (otmp === game.u.uarmf)
        result = (game.afternmv === Boots_on);
    else if (otmp === game.u.uarms)
        result = (game.afternmv === Shield_on);
    else if (otmp === game.u.uarmu)
        result = (game.afternmv === Shirt_on);

    return result;
}

// src/do_wear.c:1603 doffing() — is removal of otmp in progress or pending?
export function doffing(otmp) {
    const what = game.context_takeoff?.what || 0;
    let result = false;

    /* 'T' (or 'R' used for armor) sets ga.afternmv, 'A' sets takeoff.what */
    if (otmp === game.u.uarm)
        result = (game.afternmv === Armor_off || what === WORN_ARMOR);
    else if (otmp === game.u.uarmu)
        result = (game.afternmv === Shirt_off || what === WORN_SHIRT);
    else if (otmp === game.u.uarmc)
        result = (game.afternmv === Cloak_off || what === WORN_CLOAK);
    else if (otmp === game.u.uarmf)
        result = (game.afternmv === Boots_off || what === WORN_BOOTS);
    else if (otmp === game.u.uarmh)
        result = (game.afternmv === Helmet_off || what === WORN_HELMET);
    else if (otmp === game.u.uarmg)
        result = (game.afternmv === Gloves_off || what === WORN_GLOVES);
    else if (otmp === game.u.uarms)
        result = (game.afternmv === Shield_off || what === WORN_SHIELD);
    /* these 1-turn items don't need 'ga.afternmv' checks */
    else if (otmp === game.u.uamul)
        result = (what === WORN_AMUL);
    else if (otmp === game.u.uleft)
        result = (what === LEFT_RING);
    else if (otmp === game.u.uright)
        result = (what === RIGHT_RING);
    else if (otmp === game.u.ublindf)
        result = (what === WORN_BLINDF);
    else if (otmp === game.u.uwep)
        result = (what === W_WEP);
    else if (otmp === game.u.uswapwep)
        result = (what === W_SWAPWEP);
    else if (otmp === game.u.uquiver)
        result = (what === W_QUIVER);

    return result;
}

// src/do_wear.c:1664 cancel_don() — the piece being donned/doffed vanished.
export function cancel_don() {
    const tk = (game.context_takeoff ||= { mask: 0 });
    /* afternmv never has some of these values because every item of the
       corresponding armor category takes 1 turn to wear, but check all of
       them anyway (only the ported handlers can appear on this tree) */
    tk.cancelled_don = (game.afternmv === Armor_on
                        || game.afternmv === Cloak_on
                        || game.afternmv === Helmet_on
                        || game.afternmv === Gloves_on
                        || game.afternmv === Boots_on
                        || game.afternmv === Shield_on
                        || game.afternmv === Shirt_on);
    game.afternmv = null;
    game.nomovemsg = null;
    game.multi = 0;
    tk.delay = 0;
    tk.what = 0;
}

// src/do_wear.c:1688 stop_donning() -- interrupt the one multi-turn armor
// wear or removal that can be in progress. A seducer passes null, so an
// interrupted removal is announced rather than silently treated as theft.
export async function stop_donning(stolenobj) {
    const otmp = (game.invent || []).find(
        obj => (obj.owornmask & W_ARMOR) && donning(obj));
    if (!otmp)
        return 0;

    const putting_on = !doffing(otmp);
    let result = 0;
    let message = '';
    cancel_don();
    game.afternmv = null;
    if (putting_on || otmp !== stolenobj) {
        message = `You stop ${putting_on ? 'putting on' : 'taking off'} ${
            thesimpleoname(otmp)}.`;
    } else {
        result = -(game.multi | 0) | 0;
    }

    await unmul(message);
    if (putting_on) {
        const { remove_worn_item } = await import('./steal.js');
        await remove_worn_item(otmp, false);
    }
    return result;
}

// src/do_wear.c:1645 cancel_doff() — called by setworn() for the old item in
// a slot, or by setnotworn() for a specific item.
export function cancel_doff(obj, slotmask) {
    const tk = (game.context_takeoff ||= { mask: 0 });

    if (!(tk.mask & I_SPECIAL) && donning(obj))
        cancel_don(); /* applies to doffing too */
    tk.mask &= ~slotmask;
}

// src/do_wear.c:68 off_msg() / :76 on_msg()
export async function off_msg(otmp) {
    if (game.flags?.verbose !== false)
        await You(`were wearing ${doname(otmp)}.`);
}

async function on_msg(otmp) {
    if ((otmp.owornmask & (W_RINGL | W_RINGR | W_AMUL)) !== 0
        || ((otmp.owornmask & W_TOOL) !== 0 && !game.flags.verbose)) {
        await prinv(null, otmp, 0);
        return;
    }
    if (game.flags?.verbose !== false) {
        const otmp_name = xname(otmp);
        const how = otmp.otyp === ONAMES.TOWEL
            ? ` around your ${body_part(HEAD)}` : '';
        await You(`are now wearing ${obj_is_pname(otmp) ? the(otmp_name) : an(otmp_name)}${how}.`);
    }
}

// src/do_wear.c:187 Boots_on()
export async function Boots_on() {
    const uarmf = worn(W_ARMF);
    if (!uarmf) return;
    const prop = PROP_KEYS[game.objects[uarmf.otyp].oc_oprop];
    const oldprop = prop
        ? propertyExtrinsic(game.u, prop) & ~WORN_BOOTS : 0;
    switch (uarmf.otyp) {
    case ONAMES.LOW_BOOTS:
    case ONAMES.IRON_SHOES:
    case ONAMES.HIGH_BOOTS:
    case ONAMES.JUMPING_BOOTS:
    case ONAMES.KICKING_BOOTS:
        break;
    case ONAMES.SPEED_BOOTS:
        if (!oldprop && !((game.u.intrinsic?.HFast || 0) & TIMEOUT)) {
            makeknown(uarmf.otyp);
            await You_feel(`yourself speed up${
                game.u.intrinsic?.HFast ? ' a bit more' : ''}.`);
        }
        break;
    case ONAMES.WATER_WALKING_BOOTS:
        if (game.u.uinwater)
            await spoteffects(true);
        if (game.wasinwater) {
            if (!game.u.uinwater)
                makeknown(ONAMES.WATER_WALKING_BOOTS);
            game.wasinwater = 0;
        }
        break;
    case ONAMES.ELVEN_BOOTS:
        await toggle_stealth(uarmf, oldprop, true);
        break;
    case ONAMES.LEVITATION_BOOTS:
        if (!oldprop && !game.u.intrinsic?.HLevitation
            && !((game.u.blocked?.LEVITATION | 0) & FROMOUTSIDE)) {
            uarmf.known = 1;
            (game.disp ||= {}).botl = true;
            makeknown(uarmf.otyp);
            await float_up();
            if (Levitation())
                await spoteffects(false);
        } else {
            float_vs_flight();
        }
        break;
    case ONAMES.FUMBLE_BOOTS: {
        const intrinsic = (game.u.intrinsic ||= {});
        const old = intrinsic.HFumbling || 0;
        if (!oldprop && !(old & ~TIMEOUT)) {
            const timeout = Math.min(TIMEOUT, (old & TIMEOUT) + rnd(20));
            intrinsic.HFumbling = (old & ~TIMEOUT) | timeout;
        }
        break;
    }
    }
    if (game.u.uarmf && !game.u.uarmf.known) {
        game.u.uarmf.known = 1;
        update_inventory();
    }
}

// src/do_wear.c:262 Boots_off()
export async function Boots_off() {
    const otmp = game.u.uarmf;
    const otyp = otmp.otyp;
    const prop = PROP_KEYS[game.objects[otyp].oc_oprop];
    const oldprop = prop
        ? propertyExtrinsic(game.u, prop) & ~WORN_BOOTS : 0;
    (game.context_takeoff ||= {}).mask &= ~W_ARMF;
    setworn(null, W_ARMF);
    switch (otyp) {
    case ONAMES.SPEED_BOOTS:
        if (!Very_fast() && !game.context_takeoff?.cancelled_don) {
            makeknown(otyp);
            await You_feel(`yourself slow down${Fast() ? ' a bit' : ''}.`);
        }
        break;
    case ONAMES.WATER_WALKING_BOOTS:
        if ((is_pool(game.u.ux, game.u.uy) || is_lava(game.u.ux, game.u.uy))
            && !Levitation() && !Flying()
            && !(is_clinger(game.youmonst.data) && has_ceiling(game.u.uz))
            && !game.context_takeoff?.cancelled_don
            && !game.iflags?.in_lava_effects) {
            makeknown(otyp);
            await spoteffects(true);
        }
        break;
    case ONAMES.ELVEN_BOOTS:
        await toggle_stealth(otmp, oldprop, false);
        break;
    case ONAMES.FUMBLE_BOOTS:
        if (!oldprop
            && !((game.u.intrinsic?.HFumbling || 0) & ~TIMEOUT)) {
            (game.u.intrinsic ||= {}).HFumbling = 0;
            if (game.u.uprops)
                delete game.u.uprops.FUMBLING;
        }
        break;
    case ONAMES.LEVITATION_BOOTS:
        if (!oldprop && !game.u.intrinsic?.HLevitation
            && !((game.u.blocked?.LEVITATION || 0) & FROMOUTSIDE)
            && !game.context_takeoff?.cancelled_don) {
            if (!game.iflags?.in_lava_effects)
                await float_down(0, 0);
            makeknown(otyp);
        } else
            float_vs_flight();
        break;
    case ONAMES.LOW_BOOTS:
    case ONAMES.IRON_SHOES:
    case ONAMES.HIGH_BOOTS:
    case ONAMES.JUMPING_BOOTS:
    case ONAMES.KICKING_BOOTS:
        break;
    default:
        await impossible(`Unknown type of boots (${otyp})`);
    }
    (game.context_takeoff ||= {}).cancelled_don = false;
    return 0;
}

// src/do_wear.c:963 Amulet_on() — setworn and on_msg are its own business.
export async function Amulet_on(amul) {
    let on_msg_done = false;

    /* make sure amulet isn't wielded/alt-wielded/quivered, before wearing */
    await remove_worn_item(amul, false);
    setworn(amul, W_AMUL);

    switch (amul.otyp) {
    case ONAMES.AMULET_OF_ESP:
    case ONAMES.AMULET_OF_LIFE_SAVING:
    case ONAMES.AMULET_VERSUS_POISON:
    case ONAMES.AMULET_OF_REFLECTION:
    case ONAMES.FAKE_AMULET_OF_YENDOR:
        break;
    case ONAMES.AMULET_OF_MAGICAL_BREATHING: {
        /* amulet is already on; we need to check hero's gas-cloud status
           when it was off */
        const props = (game.u.uprops ||= {});
        props.MAGICAL_BREATHING = (props.MAGICAL_BREATHING | 0) & ~W_AMUL;
        const was_in_poison_gas = region_danger();
        props.MAGICAL_BREATHING = (props.MAGICAL_BREATHING | 0) | W_AMUL;
        if (was_in_poison_gas) {
            makeknown(ONAMES.AMULET_OF_MAGICAL_BREATHING);
            await on_msg(amul);
            on_msg_done = true;
            await You('are no longer bothered by the poison gas.');
        }
        /* no need to check for becoming able to breathe underwater;
           if we are underwater, we already can or we would have drowned */
        break;
    }
    case ONAMES.AMULET_OF_UNCHANGING:
        if (game.u.uprops?.SLIMED)
            await make_slimed(0, null);
        break;
    case ONAMES.AMULET_OF_CHANGE: {
        let call_it = false;
        const orig_sex = poly_gender();

        /* in normal play it's not possible to put on an amulet of change
           while already wearing an amulet of unchanging, but in wizard
           mode the Unchanging attribute can be set via #wizintrinsic */
        if (!Unchanging())
            change_sex();

        const new_sex = poly_gender();
        if (new_sex !== orig_sex)
            makeknown(ONAMES.AMULET_OF_CHANGE);
        await on_msg(amul); /* show 'z - amulet of change (being worn)' */
        on_msg_done = true;

        /* Don't use same message as polymorph */
        if (new_sex !== orig_sex) {
            newsym(game.u.ux, game.u.uy); /* glyphmon flag and tile have changed */
            (game.disp ||= {}).botl = true; /* role name or rank title might have changed */
            await You(`are suddenly very ${
                game.flags.female ? 'feminine' : 'masculine'}!`);
        } else {
            /* already polymorphed into single-gender monster; only
               changed the character's base sex */
            await You("don't feel like yourself.");
            /* checking dknown is redundant--amulets always have dknown set */
            call_it = (amul.dknown !== 0);
        }
        livelog_newform(false, orig_sex, new_sex);
        await pline_The('amulet disintegrates!');
        if (call_it)
            await trycall(amul);
        useup(amul);
        break;
    }
    case ONAMES.AMULET_OF_STRANGULATION:
        /* note: might already be Strangled (via #wizintrinsic) */
        if (can_be_strangled(game.youmonst) && !game.u.intrinsic?.HStrangled) {
            makeknown(ONAMES.AMULET_OF_STRANGULATION);
            (game.u.intrinsic ||= {}).HStrangled = 6;
            (game.disp ||= {}).botl = true;
            await on_msg(amul);
            on_msg_done = true;
            await pline('It constricts your throat!');
        }
        break;
    case ONAMES.AMULET_OF_RESTFUL_SLEEP: {
        const intrinsic = (game.u.intrinsic ||= {});
        const newnap = rnd(98) + 2, oldnap = ((intrinsic.HSleepy || 0) & TIMEOUT);

        if (newnap < oldnap || oldnap === 0)
            /* avoid clobbering FROMOUTSIDE bit, which might have
               gotten set by previously eating one of these amulets */
            intrinsic.HSleepy = ((intrinsic.HSleepy || 0) & ~TIMEOUT) | newnap;
        break;
    }
    case ONAMES.AMULET_OF_FLYING:
        /* setworn() has already set extrinsic flying */
        float_vs_flight(); /* block flying if levitating */
        if (Flying()) {
            /* to determine whether this flight is new we have to muck
               about in the Flying intrinsic (actually extrinsic) */
            const props = (game.u.uprops ||= {});
            props.FLYING = (props.FLYING | 0) & ~W_AMUL;
            const already_flying = !!Flying();
            props.FLYING = (props.FLYING | 0) | W_AMUL;

            if (!already_flying) {
                makeknown(ONAMES.AMULET_OF_FLYING);
                await on_msg(amul);
                on_msg_done = true;
                (game.disp ||= {}).botl = true; /* status: 'Fly' On */
                await You('are now in flight.');
            }
        }
        break;
    case ONAMES.AMULET_OF_GUARDING:
        makeknown(ONAMES.AMULET_OF_GUARDING);
        find_ac();
        break;
    case ONAMES.AMULET_OF_YENDOR:
        break;
    }

    if (!on_msg_done)
        await on_msg(amul);
}

// src/do_wear.c:1030 Amulet_off() — does its own off_msg.
// src/do_wear.c:733 Shield_off()
export async function Shield_off() {
    const uarms = game.u.uarms;
    (game.context_takeoff ||= {}).mask &= ~W_ARMS;
    /* no shield currently requires special handling when taken off, but
       keep this uncommented in case somebody adds a new one which does */
    switch (uarms?.otyp) {
    case ONAMES.SMALL_SHIELD:
    case ONAMES.SHIELD_OF_DRAIN_RESISTANCE:
    case ONAMES.SHIELD_OF_SHOCK_RESISTANCE:
    case ONAMES.ELVEN_SHIELD:
    case ONAMES.URUK_HAI_SHIELD:
    case ONAMES.ORCISH_SHIELD:
    case ONAMES.DWARVISH_ROUNDSHIELD:
    case ONAMES.LARGE_SHIELD:
    case ONAMES.SHIELD_OF_REFLECTION:
        break;
    default:
        /* impossible(unknown_type, c_shield, uarms->otyp) */
        break;
    }
    setworn(null, W_ARMS);
    return 0;
}

// src/do_wear.c:778 Shirt_off()
export async function Shirt_off() {
    const uarmu = game.u.uarmu;
    (game.context_takeoff ||= {}).mask &= ~W_ARMU;
    /* no shirt currently requires special handling when taken off, but
       keep this uncommented in case somebody adds a new one which does */
    switch (uarmu?.otyp) {
    case ONAMES.HAWAIIAN_SHIRT:
    case ONAMES.T_SHIRT:
        break;
    default:
        /* impossible(unknown_type, c_shirt, uarmu->otyp) */
        break;
    }
    setworn(null, W_ARMU);
    return 0;
}

// src/do_wear.c:909 Armor_off() — the body armor comes off; a lit artifact
// stops shining and dragon armor's secondary property is withdrawn.
export async function Armor_off() {
    const otmp = game.u.uarm;
    const was_arti_light = !!(otmp && otmp.lamplit && artifact_light(otmp));

    (game.context_takeoff ||= {}).mask &= ~W_ARM;
    setworn(null, W_ARM);
    game.context_takeoff.cancelled_don = false;

    /* taking off yellow dragon scales/mail might be fatal; arti_light
       comes from gold dragon scales/mail so they don't overlap, but
       conceptually the non-fatal change should be done before the
       potentially fatal change in case the latter results in bones */
    if (was_arti_light && !artifact_light(otmp)) {
        await end_burn(otmp, false);
        if (!Blind())
            await pline(`${Tobjnam(otmp, 'stop')} shining.`);
    }
    await dragon_armor_handling(otmp, false, true);
    return 0;
}

// src/do_wear.c:939 Armor_gone(); used for destroying armor (and by
// break_armor())
export async function Armor_gone() {
    const otmp = game.u.uarm;
    const was_arti_light = !!(otmp && otmp.lamplit && artifact_light(otmp));

    (game.context_takeoff ||= {}).mask &= ~W_ARM;
    setnotworn(game.u.uarm);
    game.context_takeoff.cancelled_don = false;

    /* taking off yellow dragon scales/mail might be fatal; arti_light
       comes from gold dragon scales/mail so they don't overlap, but
       conceptually the non-fatal change should be done before the
       potentially fatal change in case the latter results in bones */
    if (was_arti_light && !artifact_light(otmp)) {
        await end_burn(otmp, false);
        if (!Blind())
            await pline(`${Tobjnam(otmp, 'stop')} shining.`);
    }
    await dragon_armor_handling(otmp, false, false);
    return 0;
}

// src/do_wear.c:1090 Amulet_off()
export async function Amulet_off() {
    const amul = game.u.uamul; /* for off_msg() after setworn(NULL,W_AMUL) */
    let mkn = false, early_off_msg = false;

    if (!amul)
        return;
    (game.context_takeoff ||= {}).mask &= ~W_AMUL;

    switch (amul.otyp) {
    case ONAMES.AMULET_OF_ESP:
        /* need to update ability before calling see_monsters() */
        setworn(null, W_AMUL);
        await off_msg(amul);
        early_off_msg = true;

        await see_monsters();
        break;
    case ONAMES.AMULET_OF_LIFE_SAVING:
    case ONAMES.AMULET_VERSUS_POISON:
    case ONAMES.AMULET_OF_REFLECTION:
    case ONAMES.AMULET_OF_CHANGE:
    case ONAMES.AMULET_OF_UNCHANGING:
    case ONAMES.FAKE_AMULET_OF_YENDOR:
        break;
    case ONAMES.AMULET_OF_MAGICAL_BREATHING:
        /* amulet is currently still on; take it off before calling drown()
           and region_danger(); call off_msg() before specific messages */
        setworn(null, W_AMUL);
        await off_msg(amul); /* 'uamul' has been set to Null */
        early_off_msg = true;

        if (Underwater()) {
            if (!cant_drown(game.youmonst.data) && !Swimming()) {
                await You(`suddenly inhale an unhealthy amount of ${hliquid('water')}!`);
                mkn = true; /* in case of life-saving */
                await drown();
            }
        }
        if (region_danger()) {
            /* "breathing": wouldn't get here otherwise */
            await You('are breathing poison gas!');
            mkn = true;
        }
        break;
    case ONAMES.AMULET_OF_STRANGULATION:
        setworn(null, W_AMUL);
        await off_msg(amul);
        early_off_msg = true;

        if (game.u.intrinsic?.HStrangled) {
            game.u.intrinsic.HStrangled = 0;
            (game.disp ||= {}).botl = true;
            if (Breathless())
                await Your(`${body_part(NECK)} is no longer constricted!`);
            else
                await You('can breathe more easily!');
            mkn = true;
        }
        break;
    case ONAMES.AMULET_OF_RESTFUL_SLEEP:
        setworn(null, W_AMUL);
        /* HSleepy = 0L; -- avoid clobbering FROMOUTSIDE bit */
        if (!game.u.uprops?.SLEEPY
            && !((game.u.intrinsic?.HSleepy || 0) & ~TIMEOUT))
            (game.u.intrinsic ||= {}).HSleepy &= ~TIMEOUT; /* clear timeout bits */
        break;
    case ONAMES.AMULET_OF_FLYING: {
        const was_flying = !!Flying();

        /* remove amulet 'early' to determine whether Flying changes;
           also in case spoteffects() does something with the amulet */
        setworn(null, W_AMUL);
        await off_msg(amul);
        early_off_msg = true;

        float_vs_flight(); /* probably not needed here */
        if (was_flying && !Flying()) {
            (game.disp ||= {}).botl = true; /* status: 'Fly' Off */
            await You(`${(is_pool_or_lava(game.u.ux, game.u.uy)
                          || Is_waterlevel(game.u.uz) || Is_airlevel(game.u.uz))
                            ? 'stop flying'
                            : 'land'}.`);
            mkn = true; /* makeknown(AMULET_OF_FLYING) */
            await spoteffects(true);
        }
        break;
    }
    case ONAMES.AMULET_OF_GUARDING:
        find_ac();
        break;
    case ONAMES.AMULET_OF_YENDOR:
        break;
    }

    setworn(null, W_AMUL);
    if (!early_off_msg)
        await off_msg(amul); /* (not 'uamul'; it's Null now) */
    if (mkn)
        makeknown(amul.otyp);
}

// src/do_wear.c:1193 learnring(): reveal an observed effect and, once the
// type is known, the enchantment of a charged ring.
function learnring(ring, observed) {
    const ringtype = ring.otyp;
    if (observed) {
        if (game.objects[ringtype].oc_name_known)
            observe_object(ring);
        else if (ring.dknown)
            makeknown(ringtype);
    }
    if (ring.dknown && game.objects[ringtype].oc_name_known) {
        if (game.objects[ringtype].oc_charged)
            ring.known = 1;
        update_inventory();
    }
}

// src/do_wear.c extremeattr() and adjust_attrib(), limited to the three
// characteristics rings can change.  The exceptional lower limits matter
// when gauntlets of power or Ogresmasher already force an attribute to 25.
function extreme_ring_attribute(which) {
    let low = 3, high = 25;
    if (which === A_STR) {
        high = 125;
        if (worn(W_ARMG)?.otyp === ONAMES.GAUNTLETS_OF_POWER)
            low = high;
    } else if (which === A_CON
               && game.u.uwep?.oartifact === ART_OGRESMASHER) {
        low = high;
    }
    const current = ACURR(which);
    return current === low || current === high;
}

function adjust_ring_attribute(ring, which, amount) {
    const old = ACURR(which);
    game.u.abon ||= {};
    game.u.abon.a ||= new Array(game.u.acurr.a.length).fill(0);
    game.u.abon.a[which] += amount;
    const observable = old !== ACURR(which);
    if (observable || !extreme_ring_attribute(which))
        learnring(ring, observable);
    (game.disp ||= {}).botl = true;
}

// src/do_wear.c:107 toggle_stealth()
async function toggle_stealth(obj, oldprop, on) {
    if (on ? game.initial_don : game.context_takeoff?.cancelled_don)
        return;
    if (!oldprop && !game.u.intrinsic?.HStealth
        && !game.u.blocked?.STEALTH) {
        if (obj.otyp === ONAMES.RIN_STEALTH)
            learnring(obj, true);
        else
            makeknown(obj.otyp);
        if (on) {
            if (!is_boots(obj))
                await You('move very quietly.');
            else if (Levitation() || Flying())
                await You('float imperceptibly.');
            else
                await You('walk very quietly.');
        } else if (game.u.usteed) {
            const steed = x_monnam(game.u.usteed, ARTICLE_YOUR, null,
                SUPPRESS_SADDLE | SUPPRESS_HALLUCINATION, false);
            await You(`and ${steed} are noisy.`);
        } else {
            await You('sure are noisy.');
        }
    }
}

// src/do_wear.c toggle_displacement().
export async function toggle_displacement(obj, oldprop, on) {
    if (on ? game.initial_don : game.context_takeoff?.cancelled_don)
        return;
    if (!oldprop && !game.u.intrinsic?.HDisplaced
        && !game.u.blocked?.DISPLACED
        && ((!Blind() && !game.u.uswallow && !Invis())
            || game.u.unblind_telepat_range >= 0
            || Detect_monsters())) {
        if (obj)
            makeknown(obj.otyp);
        await You_feel(`that monsters${on ? '' : ' no longer'} have difficulty `
                       + 'pinpointing your location.');
    }
}

// src/potion.c:471 self_invis_message().
export async function self_invis_message() {
    await pline(`${Hallucination() ? 'Far out, man!  You'
                                  : 'Gee!  All of a sudden, you'} ${
        See_invisible() ? 'can see right through yourself'
                        : "can't see yourself"}.`);
}

// src/do_wear.c Ring_on()/Ring_off().

export async function Ring_on(obj) {
    const ringmask = W_RINGL | W_RINGR;
    const prop = PROP_KEYS[game.objects[obj.otyp].oc_oprop];
    let oldprop = prop ? propertyExtrinsic(game.u, prop) : 0;
    let observable;

    /* make sure ring isn't wielded; can't use remove_worn_item()
       here because it has already been set worn in a ring slot */
    if (obj === game.u.uwep)
        await setuwep(null);
    else if (obj === game.u.uswapwep)
        setuswapwep(null);
    else if (obj === game.u.uquiver)
        setuqwep(null);

    /* only mask out W_RING when we don't have both
       left and right rings of the same type */
    if ((oldprop & ringmask) !== ringmask)
        oldprop &= ~ringmask;

    switch (obj.otyp) {
    case ONAMES.RIN_TELEPORTATION:
    case ONAMES.RIN_REGENERATION:
    case ONAMES.RIN_SEARCHING:
    case ONAMES.RIN_HUNGER:
    case ONAMES.RIN_AGGRAVATE_MONSTER:
    case ONAMES.RIN_POISON_RESISTANCE:
    case ONAMES.RIN_FIRE_RESISTANCE:
    case ONAMES.RIN_COLD_RESISTANCE:
    case ONAMES.RIN_SHOCK_RESISTANCE:
    case ONAMES.RIN_CONFLICT:
    case ONAMES.RIN_TELEPORT_CONTROL:
    case ONAMES.RIN_POLYMORPH:
    case ONAMES.RIN_POLYMORPH_CONTROL:
    case ONAMES.RIN_FREE_ACTION:
    case ONAMES.RIN_SLOW_DIGESTION:
    case ONAMES.RIN_SUSTAIN_ABILITY:
        break;
    case ONAMES.MEAT_RING:
        /* wearing a meat ring does not affect vegan conduct */
        break;
    case ONAMES.RIN_STEALTH:
        await toggle_stealth(obj, oldprop, true);
        break;
    case ONAMES.RIN_WARNING:
        await see_monsters();
        break;
    case ONAMES.RIN_SEE_INVISIBLE:
        /* can now see invisible monsters */
        set_mimic_blocking(); /* do special mimic handling */
        await see_monsters();

        if (Invis() && !oldprop && !game.u.intrinsic?.HSee_invisible
            && !Blind()) {
            newsym(game.u.ux, game.u.uy);
            await pline('Suddenly you are transparent, but there!');
            learnring(obj, true);
        }
        break;
    case ONAMES.RIN_INVISIBILITY:
        if (!oldprop && !game.u.intrinsic?.HInvis
            && !game.u.blocked?.INVIS && !Blind()) {
            learnring(obj, true);
            newsym(game.u.ux, game.u.uy);
            await self_invis_message();
        }
        break;
    case ONAMES.RIN_LEVITATION:
        if (!oldprop && !game.u.intrinsic?.HLevitation
            && !((game.u.blocked?.LEVITATION | 0) & FROMOUTSIDE)) {
            await float_up();
            learnring(obj, true);
            if (Levitation())
                await spoteffects(false); /* for sinks */
        } else {
            float_vs_flight(); /* maybe toggle (BFlying & I_SPECIAL) */
        }
        break;
    case ONAMES.RIN_GAIN_STRENGTH:
        adjust_ring_attribute(obj, A_STR, obj.spe);
        break;
    case ONAMES.RIN_GAIN_CONSTITUTION:
        adjust_ring_attribute(obj, A_CON, obj.spe);
        break;
    case ONAMES.RIN_ADORNMENT:
        adjust_ring_attribute(obj, A_CHA, obj.spe);
        break;
    case ONAMES.RIN_INCREASE_ACCURACY: /* KMH */
        game.u.uhitinc = (game.u.uhitinc || 0) + obj.spe;
        break;
    case ONAMES.RIN_INCREASE_DAMAGE:
        game.u.udaminc = (game.u.udaminc || 0) + obj.spe;
        break;
    case ONAMES.RIN_PROTECTION_FROM_SHAPE_CHAN:
        await rescham();
        break;
    case ONAMES.RIN_PROTECTION:
        /* usually learn enchantment and discover type;
           won't happen if ring is unseen or if it's +0
           and the type hasn't been discovered yet */
        observable = (obj.spe !== 0);
        learnring(obj, observable);
        if (obj.spe)
            find_ac(); /* updates botl */
        break;
    }
}

// src/do_wear.c:1300 Ring_off_or_gone() — the ring leaves its finger: taken
// off (setworn) or gone entirely (setnotworn, e.g. destroyed or stolen).
// src/do_wear.c:1336 Ring_off_or_gone()
async function Ring_off_or_gone(obj, gone) {
    const mask = (obj.owornmask & (W_RINGL | W_RINGR));
    const prop = PROP_KEYS[game.objects[obj.otyp].oc_oprop];
    let observable;

    (game.context_takeoff ||= {}).mask &= ~mask;
    if (!((prop ? propertyExtrinsic(game.u, prop) : 0) & mask))
        await impossible("Strange... I didn't know you had that ring.");
    if (gone)
        setnotworn(obj);
    else
        setworn(null, obj.owornmask);

    switch (obj.otyp) {
    case ONAMES.RIN_TELEPORTATION:
    case ONAMES.RIN_REGENERATION:
    case ONAMES.RIN_SEARCHING:
    case ONAMES.RIN_HUNGER:
    case ONAMES.RIN_AGGRAVATE_MONSTER:
    case ONAMES.RIN_POISON_RESISTANCE:
    case ONAMES.RIN_FIRE_RESISTANCE:
    case ONAMES.RIN_COLD_RESISTANCE:
    case ONAMES.RIN_SHOCK_RESISTANCE:
    case ONAMES.RIN_CONFLICT:
    case ONAMES.RIN_TELEPORT_CONTROL:
    case ONAMES.RIN_POLYMORPH:
    case ONAMES.RIN_POLYMORPH_CONTROL:
    case ONAMES.RIN_FREE_ACTION:
    case ONAMES.RIN_SLOW_DIGESTION:
    case ONAMES.RIN_SUSTAIN_ABILITY:
    case ONAMES.MEAT_RING:
        break;
    case ONAMES.RIN_STEALTH:
        await toggle_stealth(obj, ((game.u.uprops?.STEALTH || 0) & ~mask), false);
        break;
    case ONAMES.RIN_WARNING:
        await see_monsters();
        break;
    case ONAMES.RIN_SEE_INVISIBLE:
        /* Make invisible monsters go away */
        if (!See_invisible()) {
            set_mimic_blocking(); /* do special mimic handling */
            await see_monsters();
        }

        if (Invis() && !See_invisible() /* Invisible */ && !Blind()) {
            newsym(game.u.ux, game.u.uy);
            await pline('Suddenly you cannot see yourself.');
            learnring(obj, true);
        }
        break;
    case ONAMES.RIN_INVISIBILITY:
        if (!Invis() && !game.u.blocked?.INVIS && !Blind()) {
            newsym(game.u.ux, game.u.uy);
            await Your(`body seems to unfade${
                See_invisible() ? ' completely.' : '...'}`);
            learnring(obj, true);
        }
        break;
    case ONAMES.RIN_LEVITATION:
        if (!((game.u.blocked?.LEVITATION | 0) & FROMOUTSIDE)) {
            await float_down(0, 0);
            if (!Levitation())
                learnring(obj, true);
        } else {
            float_vs_flight(); /* maybe toggle (BFlying & I_SPECIAL) */
        }
        break;
    case ONAMES.RIN_GAIN_STRENGTH:
        adjust_ring_attribute(obj, A_STR, -obj.spe);
        break;
    case ONAMES.RIN_GAIN_CONSTITUTION:
        adjust_ring_attribute(obj, A_CON, -obj.spe);
        break;
    case ONAMES.RIN_ADORNMENT:
        adjust_ring_attribute(obj, A_CHA, -obj.spe);
        break;
    case ONAMES.RIN_INCREASE_ACCURACY: /* KMH */
        game.u.uhitinc = (game.u.uhitinc || 0) - obj.spe;
        break;
    case ONAMES.RIN_INCREASE_DAMAGE:
        game.u.udaminc = (game.u.udaminc || 0) - obj.spe;
        break;
    case ONAMES.RIN_PROTECTION:
        /* might have been put on while blind and we can now see
           or perhaps been forgotten due to amnesia */
        observable = (obj.spe !== 0);
        learnring(obj, observable);
        if (obj.spe)
            find_ac(); /* updates botl */
        break;
    case ONAMES.RIN_PROTECTION_FROM_SHAPE_CHAN:
        /* if you're no longer protected, let the chameleons change
           shape again; however, might still be protected if wearing
           2nd ring of this type (or via #wizintrinsic) */
        if (!Protection_from_shape_changers())
            restartcham();
        break;
    }
}

// src/do_wear.c:1449 Ring_off()
export async function Ring_off(obj) {
    await Ring_off_or_gone(obj, false);
}

// src/do_wear.c:1455 Ring_gone()
export async function Ring_gone(obj) {
    await Ring_off_or_gone(obj, true);
}

// src/do_wear.c:2030 canwearobj() — find the slot; refuse with C's message
// when it is taken. The polymorph, trap and welded-weapon arms record.
// src/do_wear.c:1911 canwearobj() — which slot this armor would occupy, or
// 0 with the reason. The silent core is synchronous so equip_ok() (the
// getobj filter, src/do_wear.c:3413) can consult it per item; the async
// wrapper prints the failure when the caller asked for noise.
export function canwearobj_core(otmp) {
    const fail = (msg) => ({ mask: 0, msg });
    const already_wearing = (cc) => fail(() => You(`are already wearing ${cc}.`));
    const c_cloak = 'cloak', c_shirt = 'shirt', c_suit = 'suit', c_sword = 'sword',
          c_weapon = 'weapon', c_axe = 'axe', c_shield = 'shield', c_boots = 'boots',
          c_gloves = 'gloves', c_armor = 'armor';
    const uwep = game.u.uwep;
    const uarmh = worn(W_ARMH), uarms = worn(W_ARMS), uarmf = worn(W_ARMF),
          uarmg = worn(W_ARMG), uarm = worn(W_ARM), uarmc = worn(W_ARMC),
          uarmu = worn(W_ARMU);
    let which;

    /* this is the same check as for 'W' (dowear), but different message,
       in case we get here via 'P' (doputon) */
    if (verysmall(game.youmonst.data) || nohands(game.youmonst.data))
        return fail(() => You("can't wear any armor in your current form."));

    which = is_cloak(otmp) ? c_cloak
            : is_shirt(otmp) ? c_shirt
              : is_suit(otmp) ? c_suit
                : null;
    if (which && cantweararm(game.youmonst.data)
        /* same exception for cloaks as used in m_dowear() */
        && (which !== c_cloak
            || ((otmp.otyp !== ONAMES.MUMMY_WRAPPING)
                ? game.youmonst.data.msize !== MFLAGS.MZ_SMALL
                : !WrappingAllowed(game.youmonst.data)))
        && (racial_exception(game.youmonst, otmp) < 1)) {
        return fail(() => pline_The(`${which} will not fit on your body.`));
    } else if (otmp.owornmask & (W_ARM | W_ARMC | W_ARMH | W_ARMS | W_ARMG
                                 | W_ARMF | W_ARMU)) {
        return already_wearing('that');
    }

    if (welded(uwep) && bimanual_obj(uwep) && (is_suit(otmp) || is_shirt(otmp))) {
        return fail(() => You(`cannot do that while holding your ${
            is_sword(uwep) ? c_sword : c_weapon}.`));
    }

    if (is_helmet(otmp)) {
        if (uarmh) {
            return already_wearing(an(helm_simple_name(uarmh)));
        } else if (Upolyd(game.u) && has_horns(game.youmonst.data) && !is_flimsy(otmp)) {
            /* (flimsy exception matches polyself handling) */
            return fail(() => pline_The(`${helm_simple_name(otmp)} won't fit over your horn${
                plur(num_horns(game.youmonst.data))}.`));
        } else
            return { mask: W_ARMH };
    } else if (is_shield(otmp)) {
        if (uarms) {
            return already_wearing(an(c_shield));
        } else if (uwep && bimanual_obj(uwep)) {
            return fail(() => You(`cannot wear a shield while wielding a two-handed ${
                is_sword(uwep) ? c_sword : (uwep.otyp === ONAMES.BATTLE_AXE)
                                               ? c_axe
                                               : c_weapon}.`));
        } else if (game.u.twoweap) {
            return fail(() => You('cannot wear a shield while wielding two weapons.'));
        } else
            return { mask: W_ARMS };
    } else if (is_boots(otmp)) {
        if (uarmf) {
            return already_wearing(c_boots);
        } else if (Upolyd(game.u) && slithy(game.youmonst.data)) {
            return fail(() => You('have no feet...')); /* not body_part(FOOT) */
        } else if (Upolyd(game.u) && game.youmonst.data.mlet === MONSYMS.S_CENTAUR) {
            /* break_armor() pushes boots off for centaurs, so don't let
               dowear() put them back on;
               makeplural(body_part(FOOT)) would yield "rear hooves" here,
               which sounds odd, so use hard-coded "hooves" */
            return fail(() => You(`have too many hooves to wear ${c_boots}.`));
        } else if (game.u.utrap
                   && (game.u.utraptype === TT_BEARTRAP || game.u.utraptype === TT_INFLOOR
                       || game.u.utraptype === TT_LAVA
                       || game.u.utraptype === TT_BURIEDBALL)) {
            if (game.u.utraptype === TT_BEARTRAP) {
                return fail(() => Your(`${body_part(FOOT)} is trapped!`));
            } else if (game.u.utraptype === TT_INFLOOR || game.u.utraptype === TT_LAVA) {
                return fail(() => Your(`${makeplural(body_part(FOOT))} are stuck in the ${
                    surface(game.u.ux, game.u.uy)}!`));
            } else { /*TT_BURIEDBALL*/
                return fail(() => Your(`${body_part(LEG)} is attached to the buried ball!`));
            }
        } else
            return { mask: W_ARMF };
    } else if (is_gloves(otmp)) {
        if (uarmg) {
            return already_wearing(c_gloves);
        } else if (welded(uwep)) {
            return fail(() => You(`cannot wear gloves over your ${
                is_sword(uwep) ? c_sword : c_weapon}.`));
        } else if (Glib()) {
            /* prevent slippery bare fingers from transferring to
               gloved fingers */
            return fail(() => Your(`${fingers_or_gloves(false)} are too slippery to pull on ${
                gloves_simple_name(otmp)}.`));
        } else
            return { mask: W_ARMG };
    } else if (is_shirt(otmp)) {
        if (uarm || uarmc || uarmu) {
            if (uarmu) {
                return already_wearing(an(c_shirt));
            } else {
                return fail(() => You_cant(`wear that over your ${
                    (uarm && !uarmc) ? c_armor
                                     : cloak_simple_name(uarmc)}.`));
            }
        } else
            return { mask: W_ARMU };
    } else if (is_cloak(otmp)) {
        if (uarmc) {
            return already_wearing(an(cloak_simple_name(uarmc)));
        } else
            return { mask: W_ARMC };
    } else if (is_suit(otmp)) {
        if (uarmc) {
            return fail(() => You(`cannot wear armor over a ${cloak_simple_name(uarmc)}.`));
        } else if (uarm) {
            return already_wearing('some armor');
        } else
            return { mask: W_ARM };
    } else {
        /* getobj can't do this after setting its allow_all flag; that
           happens if you have armor for slots that are covered up or
           extra armor for slots that are filled */
        return fail(() => silly_thing('wear', otmp));
    }
}

export async function canwearobj(otmp, noisy) {
    const r = canwearobj_core(otmp);
    if (!r.mask && noisy && r.msg)
        await r.msg();
    return r.mask;
}

/* include/obj.h bimanual() needs both hands */
function bimanual_obj(o) {
    return objects[o.otyp].oc_bimanual
        || (objects[o.otyp].oc_class === 2 /* WEAPON */
            && objects[o.otyp].oc_big);
}

export function helm_simple_name(h) {
    /* "hat" for flimsy headgear, else "helm" */
    if (!h)
        return 'hat';
    return hard_helmet(h) ? 'helm' : 'hat';
}
// src/objnam.c:5492 cloak_simple_name()
export function cloak_simple_name(c) {
    if (c) {
        switch (c.otyp) {
        case ONAMES.ROBE: return 'robe';
        case ONAMES.MUMMY_WRAPPING: return 'wrapping';
        case ONAMES.ALCHEMY_SMOCK:
            return (game.objects[c.otyp].oc_name_known && c.dknown)
                ? 'smock' : 'apron';
        default: break;
        }
    }
    return 'cloak';
}

// src/do_wear.c:2209 accessory_or_armor_on()
export async function accessory_or_armor_on(obj) {
    let mask = 0;
    const armor = obj.oclass === OCLASSES_ARMOR;
    const ring = obj.oclass === OCLASSES_RING || obj.otyp === ONAMES.MEAT_RING;
    const amulet = obj.oclass === OCLASSES_AMULET;
    const eyewear = obj.otyp === ONAMES.BLINDFOLD || obj.otyp === ONAMES.TOWEL
        || obj.otyp === ONAMES.LENSES;

    if (obj.owornmask & (W_ACCESSORY | W_ARMOR)) {
        await You('are already wearing that!');
        return ECMD_OK;
    }

    if (armor) {
        mask = await canwearobj(obj, true);
        if (!mask)
            return ECMD_OK;
        if (obj.otyp === ONAMES.HELM_OF_OPPOSITE_ALIGNMENT
            && game.qstart_level.dnum === game.u.uz.dnum) {
            if (game.u.ualignbase[A_CURRENT] === game.u.ualignbase[A_ORIGINAL])
                await You('narrowly avoid losing all chance at your goal.');
            else
                await You('are suddenly overcome with shame and change your mind.');
            game.u.ublessed = 0;
            makeknown(obj.otyp);
            game.disp.botl = true;
            return ECMD_TIME;
        }
    } else if (ring) {
        if (nolimbs(game.youmonst.data)) {
            await You('cannot make the ring stick to your body.');
            return ECMD_OK;
        }
        const uleft = worn(W_RINGL), uright = worn(W_RINGR);
        if (uleft && uright) {
            await There(`are no more ${humanoid(game.youmonst.data) ? 'ring-' : ''}${
                fingers_or_gloves(false)} to fill.`);
            return ECMD_OK;
        }
        if (uleft) {
            mask = W_RINGR;
        } else if (uright) {
            mask = W_RINGL;
        } else {
            for (;;) {
                const answer = await tty_yn_function(
                    `Which ${humanoid(game.youmonst.data) ? 'ring-' : ''}${
                        body_part(FINGER)}, Right or Left?`, 'rl', '\0', true);
                if (answer === '\0' || answer === '\x1b')
                    return ECMD_OK;
                if (answer === 'l' || answer === 'L') { mask = W_RINGL; break; }
                if (answer === 'r' || answer === 'R') { mask = W_RINGR; break; }
            }
        }
        const uarmg = worn(W_ARMG), uwep = game.u.uwep;
        if (uarmg && Glib()) {
            await Your(`${gloves_simple_name(uarmg)
                } are too slippery to remove, so you cannot put on the ring.`);
            return ECMD_TIME; /* always uses move */
        }
        if (uarmg && uarmg.cursed) {
            const res = !uarmg.bknown;
            set_bknown(uarmg, 1);
            await You('cannot remove your gloves to put on the ring.');
            /* uses move iff we learned gloves are cursed */
            return res ? ECMD_TIME : ECMD_OK;
        }
        if (uwep) {
            const res = !uwep.bknown; /* check this before calling welded() */
            const urighty = (game.u.uhandedness ?? 0) === RIGHT_HANDED;
            if (((mask === W_RINGR && urighty)
                 || (mask === W_RINGL && !urighty)
                 || bimanual_obj(uwep)) && welded(uwep)) {
                let hand = body_part(HAND);

                /* welded will set bknown */
                if (bimanual_obj(uwep))
                    hand = makeplural(hand);
                await You(`cannot free your weapon ${hand} to put on the ring.`);
                /* uses move iff we learned weapon is cursed */
                return res ? ECMD_TIME : ECMD_OK;
            }
        }
    } else if (amulet) {
        if (worn(W_AMUL)) {
            await You('are already wearing an amulet.');
            return ECMD_OK;
        }
    } else if (eyewear) {
        if (!has_head(game.youmonst.data)) {
            await You(`have no head to wear ${ansimpleoname(obj)} on.`);
            return ECMD_OK;
        }
        const ub = worn(W_TOOL);
        if (ub) {
            if (ub.otyp === ONAMES.TOWEL) {
                await Your(`${body_part(FACE)} is already covered by a towel.`);
            } else if (ub.otyp === ONAMES.BLINDFOLD) {
                if (obj.otyp === ONAMES.LENSES)
                    await You_cant("wear lenses because you're wearing a blindfold there already.");
                else
                    await You('are already wearing a blindfold.');
            } else if (ub.otyp === ONAMES.LENSES) {
                if (obj.otyp === ONAMES.BLINDFOLD)
                    await You_cant("wear a blindfold because you're wearing some lenses there already.");
                else
                    await You('are already wearing some lenses.');
            } else {
                await You('are already wearing something.');
            }
            return ECMD_OK;
        }
    } else {
        await You("can't wear that!");
        return ECMD_OK;
    }

    if (!await retouch_object(obj, false))
        return ECMD_TIME;

    if (armor) {
        if (obj.owornmask & W_WEAPONS)
            await remove_worn_item(obj, false);
        game.wasinwater = game.u.uinwater;
        await setworn(obj, mask);
        if (obj === game.u.uarm)
            game.afternmv = Armor_on;
        else if (obj === game.u.uarmh)
            game.afternmv = Helmet_on;
        else if (obj === game.u.uarmg)
            game.afternmv = Gloves_on;
        else if (obj === game.u.uarmf)
            game.afternmv = Boots_on;
        else if (obj === game.u.uarms)
            game.afternmv = Shield_on;
        else if (obj === game.u.uarmc)
            game.afternmv = Cloak_on;
        else if (obj === game.u.uarmu)
            game.afternmv = Shirt_on;
        else
            throw new Error(`wearing armor not worn as armor? [${obj.owornmask.toString(16)}]`);

        const delay = -objects[obj.otyp].oc_delay;
        if (delay) {
            nomul(delay);
            game.multi_reason = 'dressing up';
            game.nomovemsg = 'You finish your dressing maneuver.';
        } else {
            await unmul('');
            await on_msg(obj);
        }
        const takeoff = (game.context_takeoff ||= {});
        takeoff.mask = takeoff.what = 0;
    } else if (ring) {
        await setworn(obj, mask);
        await Ring_on(obj);
        if (is_worn(obj))
            await on_msg(obj);
    } else if (amulet) {
        await Amulet_on(obj);
    } else if (eyewear) {
        await Blindf_on(obj);
    } else {
        await impossible(`putting on unexpected type of accessory: ${safe_typename(obj.otyp)}`);
    }
    return ECMD_TIME;
}

// src/do_wear.c:1461 Blindf_on()
export async function Blindf_on(otmp) {
    const already_blind = Blind();
    let changed = false;

    await remove_worn_item(otmp, false);
    setworn(otmp, W_TOOL);
    game.u.ublind = Blind() ? 1 : 0;
    await on_msg(otmp);

    if (Blind() && !already_blind) {
        changed = true;
        if (game.flags?.verbose)
            await You_cant('see any more.');
        if (Punished())
            set_bc(0);
    } else if (already_blind && !Blind()) {
        changed = true;
        if (game.u.uroleplay?.blind) {
            await pline('For the first time in your life, you can see!');
            game.u.uroleplay.blind = false;
        } else {
            await You('can see!');
        }
    }
    if (changed)
        await toggle_blindness();
}

// src/do_wear.c:1893 cursed() — check if something worn is cursed _and_
// unremovable; prints the refusal and learns bknown.
export async function cursed(otmp) {
    const uwep = worn(W_WEP);
    if ((otmp === uwep) ? welded(otmp) : !!otmp.cursed) {
        const use_plural = is_boots(otmp) || is_gloves(otmp)
                           || otmp.otyp === ONAMES.LENSES || otmp.quan > 1;
        const uarmg = worn(W_ARMG);
        if (Glib() && otmp.bknown
            && (uarmg ? otmp === uwep
                       : !!(otmp.owornmask & (W_WEP | W_RINGL | W_RINGR)))) {
            await pline(`Despite your slippery ${uarmg
                ? gloves_simple_name(uarmg) : 'fingers'}, you can't.`);
        } else {
            await You(`can't.  ${use_plural ? 'They are' : 'It is'} cursed.`);
        }
        otmp.bknown = 1;
        return 1;
    }
    return 0;
}

// src/do_wear.c:2987 better_not_take_that_off(). The prompt deliberately
// ignores current stone resistance. Losing that resistance later while the
// corpse is still carried would otherwise leave the hero unprotected.
async function better_not_take_that_off(otmp) {
    const corpse = (game.invent || []).find((obj) =>
        obj.otyp === ONAMES.CORPSE
        && touch_petrifies(game.mons[obj.corpsenm]));
    if (!corpse)
        return false;

    const { u_safe_from_fatal_corpse } = await import('./pickup.js');
    if (u_safe_from_fatal_corpse(corpse, st_corpse | st_petrifies))
        return false;

    const species = corpse_xname(corpse, null,
        CXN_SINGULAR | CXN_NOCORPSE | CXN_NOARTICLE);
    const prompt = `Take off your ${gloves_simple_name(otmp)} despite `
                 + `carrying a dead ${species}?`;
    const { paranoid_ynq } = await import('./cmd.js');
    return (await paranoid_ynq(true, prompt, false)) !== 'y';
}

// src/do_wear.c:2696 select_off() — vet removal and accumulate the takeoff
// mask; a refusal prints its reason and leaves the mask empty.
async function select_off(otmp) {
    if (!otmp) return 0;
    const uwep = worn(W_WEP), uarmg = worn(W_ARMG), uarmc = worn(W_ARMC),
          uarm = worn(W_ARM);
    const uleft = worn(W_RINGL), uright = worn(W_RINGR);
    if (!game.context_takeoff) game.context_takeoff = { mask: 0 };

    /* special ring checks; RING_ON_PRIMARY is the right hand (righty) */
    if (otmp === uright || otmp === uleft) {
        let buf = null, why = null;
        if (nolimbs(game.youmonst.data)) {
            await pline('The ring is stuck.');
            return 0;
        } else if (welded(uwep) && (otmp === uright || bimanual(uwep))) {
            buf = 'free a weapon hand';
            why = uwep;
        } else if (uarmg && (uarmg.cursed || Glib())) {
            buf = `take off your ${Glib() ? 'slippery ' : ''}`
                + gloves_simple_name(uarmg);
            if (uarmg.cursed)
                why = uarmg;
        }
        if (buf) {
            await You(`cannot ${buf} to remove the ring.`);
            if (why)
                why.bknown = 1;
            return 0;
        }
    }
    /* special glove checks */
    if (otmp === uarmg) {
        if (welded(uwep)) {
            await You('are unable to take off your gloves'
                      + ` while wielding that ${is_sword(uwep) ? 'sword' : 'weapon'}.`);
            uwep.bknown = 1;
            return 0;
        } else if (Glib()) {
            await pline(`${uarmg.unpaid ? 'The' : 'Your'} `
                      + `${gloves_simple_name(uarmg)} are too slippery to take off.`);
            return 0;
        }
        if (await better_not_take_that_off(otmp))
            return 0;
    }
    /* special boot checks */
    if (otmp === worn(W_ARMF)) {
        if (game.u.utrap && game.u.utraptype === TT_BEARTRAP) {
            await pline('The bear trap prevents you from pulling your foot out.');
            return 0;
        } else if (game.u.utrap && game.u.utraptype === TT_INFLOOR) {
            await You('are stuck in the ' + surface(game.u.ux, game.u.uy)
                      + ', and cannot pull your feet out.');
            return 0;
        }
    }
    /* special suit and shirt checks */
    if (otmp === uarm || otmp === worn(W_ARMU)) {
        let buf = null, why = null;
        if (uarmc && uarmc.cursed) {
            buf = `remove your ${cloak_simple_name(uarmc)}`;
            why = uarmc;
        } else if (otmp === worn(W_ARMU) && uarm && uarm.cursed) {
            buf = 'remove your suit';
            why = uarm;
        } else if (welded(uwep) && bimanual(uwep)) {
            buf = `release your ${is_sword(uwep) ? 'sword' : 'weapon'}`;
            why = uwep;
        }
        if (why) {
            await You(`cannot ${buf} to take off ${the(xname(otmp))}.`);
            why.bknown = 1;
            return 0;
        }
    }
    /* Cursed alternate and quivered items can be un-readied. A secondary
       weapon only uses the ordinary curse check while it is actively being
       wielded as the second half of two-weapon combat. */
    if (otmp !== worn(W_QUIVER)
        && !(otmp === worn(W_SWAPWEP) && !game.u.twoweap)
        && await cursed(otmp))
        return 0;

    for (const mask of [W_ARM, W_ARMC, W_ARMF, W_ARMG, W_ARMH, W_ARMS,
                        W_ARMU, W_RINGL, W_RINGR, W_AMUL, W_TOOL, W_WEP,
                        W_SWAPWEP, W_QUIVER]) {
        if (otmp === worn(mask)) {
            game.context_takeoff.mask |= mask;
            break;
        }
    }
    return 0;
}

// src/do_wear.c:3016 reset_remarm()
export function reset_remarm() {
    const takeoff = (game.context_takeoff ||= {});
    takeoff.what = takeoff.mask = 0;
    takeoff.disrobing = '';
}

const takeoff_order = [
    W_TOOL, W_WEP, W_ARMS, W_ARMG, W_RINGL, W_RINGR, W_ARMC, W_ARMH,
    W_AMUL, W_ARM, W_ARMU, W_ARMF, W_SWAPWEP, W_QUIVER,
];

// src/do_wear.c do_takeoff(), one item from the 'A' occupation. Weapon slots
// have their own feedback; armor and rings return the removed item so the
// occupation can print off_msg() in the same place C does.
async function do_takeoff() {
    const doff = game.context_takeoff;
    const was_twoweap = !!game.u.twoweap;
    let otmp = null;

    doff.mask |= I_SPECIAL;
    try {
        if (doff.what === W_WEP) {
            const uwep = worn(W_WEP);
            if (uwep && !await cursed(uwep)) {
                await setuwep(null);
                await You(was_twoweap
                    ? 'are no longer wielding either weapon.'
                    : `are ${empty_handed()}.`);
            }
        } else if (doff.what === W_SWAPWEP) {
            setuswapwep(null);
            await You(`${was_twoweap ? 'are ' : ''}no longer ${
                was_twoweap ? 'wielding two weapons at once'
                    : 'have a second weapon readied'}.`);
        } else if (doff.what === W_QUIVER) {
            setuqwep(null);
            await You('no longer have ammunition readied.');
        } else if (doff.what & (W_ARM | W_ARMC | W_ARMF | W_ARMG | W_ARMH
                                | W_ARMS | W_ARMU)) {
            otmp = worn(doff.what);
            if (otmp && !await cursed(otmp))
                await slot_off(otmp);
        } else if (doff.what === W_AMUL) {
            otmp = worn(W_AMUL);
            if (otmp && !await cursed(otmp))
                await Amulet_off();
        } else if (doff.what === W_RINGL || doff.what === W_RINGR) {
            otmp = worn(doff.what);
            if (otmp && !await cursed(otmp))
                await Ring_off(otmp);
        } else if (doff.what === W_TOOL) {
            const blindf = worn(W_TOOL);
            if (blindf && !await cursed(blindf))
                await Blindf_off(blindf);
        }
    } finally {
        doff.mask &= ~I_SPECIAL;
    }
    return otmp;
}

// src/do_wear.c take_off(), occupation callback for the 'A' command.
async function take_off() {
    const doff = game.context_takeoff;

    if (doff.what) {
        if (doff.delay > 0) {
            doff.delay--;
            return 1;
        }
        const otmp = await do_takeoff();
        if (otmp)
            await off_msg(otmp);
        doff.mask &= ~doff.what;
        doff.what = 0;
    }

    doff.what = takeoff_order.find((mask) => (doff.mask & mask) !== 0) || 0;
    doff.delay = 0;
    let otmp = null;

    if (!doff.what) {
        await You(`finish ${doff.disrobing}.`);
        return 0;
    }
    if (doff.what === W_WEP || doff.what === W_SWAPWEP
        || doff.what === W_QUIVER || doff.what === W_AMUL
        || doff.what === W_RINGL || doff.what === W_RINGR
        || doff.what === W_TOOL) {
        doff.delay = 1;
    } else {
        otmp = worn(doff.what);
        if (doff.what === W_ARM && worn(W_ARMC))
            doff.delay += 2 * (objects[worn(W_ARMC).otyp].oc_delay || 0) + 1;
        if (doff.what === W_ARMU) {
            if (worn(W_ARM))
                doff.delay += 2 * (objects[worn(W_ARM).otyp].oc_delay || 0);
            if (worn(W_ARMC))
                doff.delay += 2 * (objects[worn(W_ARMC).otyp].oc_delay || 0) + 1;
        }
    }
    if (otmp)
        doff.delay += objects[otmp.otyp].oc_delay || 0;
    if (doff.delay > 0)
        doff.delay--;

    set_occupation(take_off, doff.disrobing, 0);
    return 1;
}

// src/do_wear.c:3024 doddoremarm()
export async function doddoremarm() {
    const doff = game.context_takeoff ||= {
        mask: 0, what: 0, delay: 0, disrobing: '',
    };
    let result = 0;
    const u = game.u;
    if (doff.what || doff.mask) {
        await You(`continue ${doff.disrobing}.`);
        set_occupation(take_off, doff.disrobing, 0);
        return ECMD_OK;
    } else if (!u.uwep && !u.uswapwep && !u.uquiver && !u.uamul
               && !u.ublindf && !u.uleft && !u.uright && !wearing_armor()) {
        await You('are not wearing anything.');
        return ECMD_OK;
    }
    const { add_valid_menu_class } = await import('./pickup.js');
    add_valid_menu_class(0);
    if (game.flags.menu_style !== MENU_TRADITIONAL
        || (result = await ggetobj('take off', select_off, 0, false, null)) < -1)
        await menu_remarm(result);
    if (doff.mask) {
        doff.disrobing = doff.mask & ~W_WEAPONS ? 'disrobing' : 'disarming';
        await take_off();
    }
    return ECMD_OK;
}

// src/do_wear.c:3091 menu_remarm()
async function menu_remarm(retry) {
    const { query_remove_categories, add_valid_menu_class, menu_class_present,
            query_objlist, is_worn_by_type } = await import('./pickup.js');
    let all_worn_categories = true;
    if (retry) {
        all_worn_categories = retry === -2;
    } else if (game.flags.menu_style === MENU_FULL) {
        all_worn_categories = false;
        const pick_list = await query_remove_categories(game.invent);
        if (!pick_list.length) return 0;
        for (const pick of pick_list) {
            if (pick === ALL_TYPES_SELECTED)
                all_worn_categories = true;
            else
                add_valid_menu_class(pick);
        }
    } else if (game.flags.menu_style === MENU_COMBINATION) {
        const ggofeedback = { v: 0 };
        const i = await ggetobj('take off', select_off, 0, true, ggofeedback);
        if (ggofeedback.v & ALL_FINISHED) return 0;
        all_worn_categories = i === -2;
    }
    if (menu_class_present('u') || menu_class_present('B')
        || menu_class_present('U') || menu_class_present('C') || menu_class_present('X'))
        all_worn_categories = false;
    const pick_list = await query_objlist('What do you want to take off?', game.invent,
        SIGNAL_NOMENU | USE_INVLET | INVORDER_SORT, PICK_ANY,
        all_worn_categories ? is_worn : is_worn_by_type);
    const n = Array.isArray(pick_list) ? pick_list.length : pick_list;
    if (n > 0) {
        for (const obj of pick_list)
            await select_off(obj);
    } else if (n < 0 && game.flags.menu_style !== MENU_COMBINATION) {
        await There('is nothing else you can remove or unwield.');
    }
    return 0;
}

// src/do_wear.c:1920 armoroff()
export async function armoroff(otmp) {
    const delay = -objects[otmp.otyp].oc_delay;
    let what = null;

    if (await cursed(otmp))
        return 0;
    if (delay) {
        nomul(delay);
        game.multi_reason = 'disrobing';
        switch (objects[otmp.otyp].oc_subtyp) {
        case ARM_SUIT:
            what = suit_simple_name(otmp);
            game.afternmv = Armor_off;
            break;
        case ARM_SHIELD:
            what = shield_simple_name(otmp);
            game.afternmv = Shield_off;
            break;
        case ARM_HELM:
            what = helm_simple_name(otmp);
            game.afternmv = Helmet_off;
            break;
        case ARM_GLOVES:
            what = gloves_simple_name(otmp);
            game.afternmv = Gloves_off;
            break;
        case ARM_BOOTS:
            what = boots_simple_name(otmp);
            game.afternmv = Boots_off;
            break;
        case ARM_CLOAK:
            what = cloak_simple_name(otmp);
            game.afternmv = Cloak_off;
            break;
        case ARM_SHIRT:
            what = shirt_simple_name(otmp);
            game.afternmv = Shirt_off;
            break;
        default:
            await impossible(`Taking off unknown armor (${otmp.otyp}: ${
                objects[otmp.otyp].oc_subtyp}), delay ${delay}`);
            break;
        }
        if (what)
            game.nomovemsg = `You finish taking off your ${what}.`.slice(0, 59);
    } else {
        switch (objects[otmp.otyp].oc_subtyp) {
        case ARM_SUIT:
            await Armor_off();
            break;
        case ARM_SHIELD:
            await Shield_off();
            break;
        case ARM_HELM:
            await Helmet_off();
            break;
        case ARM_GLOVES:
            await Gloves_off();
            break;
        case ARM_BOOTS:
            await Boots_off();
            break;
        case ARM_CLOAK:
            await Cloak_off();
            break;
        case ARM_SHIRT:
            await Shirt_off();
            break;
        default:
            await impossible(`Taking off unknown armor (${otmp.otyp}: ${
                objects[otmp.otyp].oc_subtyp}), no delay`);
            break;
        }
        await off_msg(otmp);
    }
    const takeoff = (game.context_takeoff ||= {});
    takeoff.mask = takeoff.what = 0;
    return 1;
}

/* the per-slot *_off handlers, folded: drop the worn state and run the
   slot-specific feedback that is ported (Boots_off's speed message) */
async function slot_off(otmp) {
    const mask = otmp.owornmask
        & (W_ARM | W_ARMC | W_ARMH | W_ARMS | W_ARMG | W_ARMF | W_ARMU);
    if (otmp.owornmask & W_ARMF) {
        await Boots_off(otmp);
        return;
    }
    if (otmp.owornmask & W_ARMG) {
        await Gloves_off(otmp);
        return;
    }
    if (otmp.owornmask & W_ARMC) {
        await Cloak_off(otmp);
        return;
    }
    if (otmp.owornmask & W_ARMH) {
        await Helmet_off(otmp);
        return;
    }
    if (otmp.owornmask & W_ARM) {
        await Armor_off();
    } else {
        setworn(null, mask); /* each C *_off handler clears its own slot */
    }
}

// src/do_wear.c:1771 armor_or_accessory_off()
export async function armor_or_accessory_off(obj) {
    if (!(obj.owornmask & (W_ARM | W_ARMC | W_ARMH | W_ARMS | W_ARMG | W_ARMF
                           | W_ARMU | W_RINGL | W_RINGR | W_AMUL | W_TOOL))) {
        await You('are not wearing that.');
        return ECMD_OK;
    }
    const uarm = worn(W_ARM), uarmc = worn(W_ARMC), uarmu = worn(W_ARMU);
    if ((obj === uarm && uarmc) || (obj === uarmu && (uarmc || uarm))) {
        let what = '';
        if (uarmc) what += cloak_simple_name(uarmc);
        if (obj === uarmu && uarm) {
            if (uarmc) what += ' and ';
            what += 'suit';
        }
        await You(`can't take that off without taking off your ${what} first.`);
        return ECMD_OK;
    }

    reset_remarm(); /* clear context.takeoff.mask */
    await select_off(obj);
    if (!game.context_takeoff.mask)
        return ECMD_OK;
    /* none of armoroff()/Ring_/Amulet/Blindf_off() use context.takeoff.mask */
    reset_remarm();

    if (obj.owornmask & (W_ARM | W_ARMC | W_ARMH | W_ARMS | W_ARMG | W_ARMF
                         | W_ARMU)) {
        await armoroff(obj);
    } else if (obj.owornmask & (W_RINGL | W_RINGR)) {
        await off_msg(obj);
        await Ring_off(obj);
    } else if (obj.owornmask & W_AMUL) {
        await Amulet_off();
    } else if (obj.owornmask & W_TOOL) {
        await Blindf_off(obj);
    }
    return ECMD_TIME;
}

// src/do_wear.c:1495 Blindf_off()
export async function Blindf_off(otmp) {
    const was_blind = Blind(), nooffmsg = !otmp;
    let changed = false;

    if (!otmp)
        otmp = game.u.ublindf;
    if (!otmp) {
        await impossible('Blindf_off without eyewear?');
        return;
    }
    (game.context_takeoff ||= {}).mask &= ~W_TOOL;
    setworn(null, otmp.owornmask);
    game.u.ublind = Blind() ? 1 : 0;
    if (!nooffmsg)
        await off_msg(otmp);

    if (Blind()) {
        if (was_blind) {
            if (otmp.otyp !== ONAMES.LENSES)
                await You('still cannot see.');
        } else {
            changed = true;
            await You_cant('see anything now!');
            if (Punished())
                set_bc(0);
        }
    } else if (was_blind) {
        if (!await gulp_blnd_check()) {
            changed = true;
            await You('can see again.');
        }
    }
    if (changed)
        await toggle_blindness();
}

/* src/do_wear.c:1733 count_worn_stuff() */
function count_worn_stuff(all) {
    let armor = 0, accessories = 0, otmp = null;
    for (const mask of [W_ARM, W_ARMC, W_ARMH, W_ARMS, W_ARMG, W_ARMF,
                        W_ARMU]) {
        const o = worn(mask);
        if (o) { armor++; if (!otmp) otmp = o; }
    }
    /* MOREWORN skips cloaked suit/shirt for the pick, but count includes
       only ACCESSIBLE armor; C: uarm counted only if !uarmc, uarmu only if
       !uarm && !uarmc */
    const uarm = worn(W_ARM), uarmc = worn(W_ARMC), uarmu = worn(W_ARMU);
    armor = 0; otmp = null;
    for (const [mask, blocked] of [[W_ARMH, false], [W_ARMS, false],
                                   [W_ARMG, false], [W_ARMF, false],
                                   [W_ARMC, false],
                                   [W_ARM, !!uarmc],
                                   [W_ARMU, !!(uarm || uarmc)]]) {
        const o = worn(mask);
        if (o && !blocked) { armor++; otmp = o; }
    }
    let accessory = null;
    for (const mask of [W_RINGL, W_RINGR, W_AMUL, W_TOOL]) {
        const o = worn(mask);
        if (o) {
            accessories++;
            accessory = o;
        }
    }
    return { armor, accessories, otmp: all ? accessory : otmp };
}

// src/do_wear.c:1833 dotakeoff() — the 'T' command.
export async function dotakeoff() {
    const { getobj } = await import('./invent.js');
    const { takeoff_ok } = await import('./cmd.js');
    const { armor, accessories, otmp } = count_worn_stuff(false);
    if (!armor && !accessories) {
        await pline('Not wearing any armor or accessories.');
        return ECMD_OK;
    }
    let pick = otmp;
    if (armor !== 1 || (paranoia_bits() & PARANOID_REMOVE)) {
        pick = await getobj('take off', takeoff_ok, 0);
        if (!pick)
            return ECMD_OK; /* ECMD_CANCEL */
    }
    return await armor_or_accessory_off(pick);
}

// src/do_wear.c:1874 doremring() — the 'R' command.
export async function doremring() {
    const { getobj } = await import('./invent.js');
    const { remove_ok } = await import('./cmd.js');
    const { armor, accessories, otmp } = count_worn_stuff(true);
    if (!accessories && !armor) {
        await pline('Not wearing any accessories or armor.');
        return ECMD_OK;
    }
    let pick = (accessories === 1
                && !(paranoia_bits() & PARANOID_REMOVE)) ? otmp : null;
    if (!pick) {
        pick = await getobj('remove', remove_ok, 0);
        if (!pick)
            return ECMD_OK;
    }
    return await armor_or_accessory_off(pick);
}

// src/do_wear.c:2432 dowear() — the 'W' command.
export async function dowear() {
    if (verysmall(game.youmonst.data) || nohands(game.youmonst.data)) {
        await pline("Don't even bother.");
        return ECMD_OK;
    }
    const u = game.u;
    if (u.uarm && u.uarmu && u.uarmc && u.uarmh && u.uarms && u.uarmg && u.uarmf
        && u.uleft && u.uright && u.uamul && u.ublindf) {
        await You('are already wearing a full complement of armor.');
        return ECMD_OK;
    }
    const { getobj } = await import('./invent.js');
    const { wear_ok } = await import('./cmd.js');
    const otmp = await getobj('wear', wear_ok, 0);
    return otmp ? await accessory_or_armor_on(otmp) : ECMD_CANCEL;
}

// src/do_wear.c:2454 doputon() — the 'P' command.
export async function doputon() {
    const u = game.u;
    if (u.uleft && u.uright && u.uamul && u.ublindf
        && u.uarm && u.uarmu && u.uarmc && u.uarmh && u.uarms && u.uarmg && u.uarmf) {
        await Your(`${humanoid(game.youmonst.data) ? 'ring-' : ''}${
            fingers_or_gloves(false)} are full, and you're already wearing an amulet and ${
            u.ublindf.otyp === ONAMES.LENSES ? 'some lenses' : 'a blindfold'}.`);
        return ECMD_OK;
    }
    const { getobj } = await import('./invent.js');
    const { puton_ok } = await import('./cmd.js');
    const otmp = await getobj('put on', puton_ok, 0);
    return otmp ? await accessory_or_armor_on(otmp) : ECMD_CANCEL;
}

// src/do_wear.c:3259 obj_erode_type() — which erosion applies to obj.
export function obj_erode_type(otmp) {
    if (is_flammable(otmp))
        return ERODE_BURN;
    else if (is_rustprone(otmp))
        return ERODE_RUST;
    else if (is_crackable(otmp))
        return ERODE_CRACK;
    else if (is_rottable(otmp))
        return ERODE_ROT;
    else if (is_corrodeable(otmp))
        return ERODE_CORRODE;
    return ERODE_NONE;
}

// src/do_wear.c:3277 destroy_arm() — erode rn2(4)+1 random worn armor
// pieces; a piece hit at max erosion is destroyed.
export async function destroy_arm() {
    const armors = [];
    const hits = rn2(4) + 1;
    let ret = 0;

    /* gather worn armor in C's uarm..uarmu order; include non-erodeable */
    for (const mask of [W_ARM, W_ARMC, W_ARMH, W_ARMS, W_ARMG, W_ARMF,
                        W_ARMU]) {
        const otmp = (game.invent || [])
            .find(o => ((o.owornmask ?? 0) & mask) !== 0);
        if (otmp)
            armors.push(otmp);
    }
    if (!armors.length)
        return 0;

    for (let i = 0; i < hits; i++) {
        const otmp = armors[rn2(armors.length)];

        if (erosion_matters(otmp, game.objects) && is_damageable(otmp)
            && !otmp.oerodeproof) {
            const erosion = obj_erode_type(otmp);

            if (erosion !== ERODE_NONE) {
                const r = await erode_obj(otmp, xname(otmp), erosion,
                                          EF_PAY | EF_DESTROY);
                if (r !== ER_NOTHING)
                    ret = 1;
                if (r === ER_DESTROYED)
                    break;
            }
        }
    }

    if (ret)
        await stop_occupation();
    return ret;
}

// src/do_wear.c:568 hard_helmet() — hard helms provide better protection
// against falling rocks.
export function hard_helmet(obj) {
    if (!obj || !is_helmet(obj))
        return false;
    return (is_metallic(obj) || is_crackable(obj)) ? true : false;
}

// src/do_wear.c:1862 ia_dotakeoff() — #altdotakeoff, the item-action
// menu's 'T'/'R': the getobj filter skips the inaccessible-equipment test
export async function ia_dotakeoff() {
    game.item_action_in_progress = true;
    const res = await dotakeoff();
    game.item_action_in_progress = false;
    return res;
}

// src/do_wear.c:3062 remarm_swapwep() — '-' picked for the alternate
// weapon from the item-action menu: un-ready it through do_takeoff()
export async function remarm_swapwep() {
    let cq;
    const cmdq = cmdq_pop();
    if (cmdq) {
        /* '-' uswapwep item-action picked from context-sensitive invent */
        cq = cmdq;
    } else {
        cq = { typ: CMDQ_KEY, key: '\0' }; /* something other than '-' */
    }
    if (cq.typ !== CMDQ_KEY || cq.key !== '-' || !game.u.uswapwep)
        return ECMD_FAIL;
    const oldbknown = game.u.uswapwep.bknown; /* when deciding whether this
                                              * command has done something that
                                              * takes time, behave as if a
                                              * cursed secondary weapon can't be
                                              * unwielded even though things
                                              * don't work that way... */
    reset_remarm();
    game.context.takeoff.what = game.context.takeoff.mask = W_SWAPWEP;
    await do_takeoff();
    return (!game.u.uswapwep || game.u.uswapwep.bknown !== oldbknown)
           ? ECMD_TIME : ECMD_OK;
}

// src/do_wear.c:2630 some_armor() — pick a worn armor piece at random,
// weighted toward the body slot (cloak, else suit, else shirt), then a 1/4
// chance each for helmet, gloves, boots and shield.
export function some_armor(victim) {
    const isyou = (victim === game.youmonst);
    let otmph, otmp;

    otmph = isyou ? worn(W_ARMC) : which_armor(victim, W_ARMC);
    if (!otmph)
        otmph = isyou ? worn(W_ARM) : which_armor(victim, W_ARM);
    if (!otmph)
        otmph = isyou ? worn(W_ARMU) : which_armor(victim, W_ARMU);

    otmp = isyou ? worn(W_ARMH) : which_armor(victim, W_ARMH);
    if (otmp && (!otmph || !rn2(4)))
        otmph = otmp;
    otmp = isyou ? worn(W_ARMG) : which_armor(victim, W_ARMG);
    if (otmp && (!otmph || !rn2(4)))
        otmph = otmp;
    otmp = isyou ? worn(W_ARMF) : which_armor(victim, W_ARMF);
    if (otmp && (!otmph || !rn2(4)))
        otmph = otmp;
    otmp = isyou ? worn(W_ARMS) : which_armor(victim, W_ARMS);
    if (otmp && (!otmph || !rn2(4)))
        otmph = otmp;
    return otmph || null;
}

// src/do_wear.c:3319 adj_abon() — gauntlets of dexterity and helm of
// brilliance move the attribute bonus with their enchantment.
export function adj_abon(otmp, delta) {
    const {uarmg, uarmh} = game.u;
    const abon = ((game.u.abon ||= {}).a ||= new Array(A_MAX).fill(0));

    if (uarmg && uarmg === otmp && otmp.otyp === ONAMES.GAUNTLETS_OF_DEXTERITY) {
        if (delta) {
            makeknown(uarmg.otyp);
            abon[A_DEX] += delta;
        }
        (game.disp ||= {}).botl = true;
    }
    if (uarmh && uarmh === otmp && otmp.otyp === ONAMES.HELM_OF_BRILLIANCE) {
        if (delta) {
            makeknown(uarmh.otyp);
            abon[A_INT] += delta;
            abon[A_WIS] += delta;
        }
        (game.disp ||= {}).botl = true;
    }
}

// src/do_wear.c:3342 inaccessible_equipment(), covered worn equipment.
// Silent selection checks return a boolean; feedback completes before true.
export function inaccessible_equipment(obj, verb, only_if_known_cursed) {
    const anycovering = !only_if_known_cursed;
    const { uarm, uarmc, uarmu, uarmg, uleft, uright } = game.u;

    if (!obj || !obj.owornmask)
        return false;

    if (obj === uarm && uarmc
        && (anycovering || (uarmc.cursed && uarmc.bknown))) {
        if (verb)
            return You(`need to take off ${yname(uarmc)} to ${verb} ${yname(obj)}.`)
                .then(() => true);
        return true;
    }
    if (obj === uarmu
        && ((uarm && (anycovering || (uarm.cursed && uarm.bknown)))
            || (uarmc && (anycovering || (uarmc.cursed && uarmc.bknown))))) {
        if (verb) {
            const sameprefix = uarm && uarmc
                && shk_your(uarmc) === shk_your(uarm);
            let buf = uarmc ? yname(uarmc) : '';
            if (uarm && uarmc)
                buf += ' and ';
            if (uarm)
                buf += sameprefix ? xname(uarm) : yname(uarm);
            return You(`need to take off ${buf} to ${verb} ${yname(obj)}.`)
                .then(() => true);
        }
        return true;
    }
    if ((obj === uleft || obj === uright) && uarmg
        && (anycovering || (uarmg.cursed && uarmg.bknown))) {
        if (verb)
            return You(`need to take off ${yname(uarmg)} to ${verb} ${yname(obj)}.`)
                .then(() => true);
        return true;
    }
    return false;
}

// src/do_wear.c:3144 wornarm_destroyed(), take a destroyed piece of worn
// armor off and use it up.
export async function wornarm_destroyed(wornarm) {
    const wornoid = wornarm.o_id;

    /* if the item is still being donned, stop that; this clears
       uarmc/uarm/&c so doing this now won't interfere with the tests in
       'if (wornarm==uarmc) ... else if (wornarm==uarm) ... else ...' */
    if (donning(wornarm))
        cancel_don();

    if (wornarm === game.u.uarmc)
        await Cloak_off();
    else if (wornarm === game.u.uarm)
        await Armor_off();
    else if (wornarm === game.u.uarmu)
        await Shirt_off();
    else if (wornarm === game.u.uarmh)
        await Helmet_off();
    else if (wornarm === game.u.uarmg)
        await Gloves_off();
    else if (wornarm === game.u.uarmf)
        await Boots_off();
    else if (wornarm === game.u.uarms)
        await Shield_off();

    /* the armor-off routine might have already used up the item;
       using carried() to check wornarm->where==OBJ_INVENT is not viable;
       scan invent instead; if already freed it shouldn't be possible to
       have re-used the stale memory for a new item yet but verify o_id
       just in case */
    for (const invobj of [...(game.invent || [])]) {
        if (invobj === wornarm && invobj.o_id === wornoid) {
            useup(wornarm);
            break;
        }
    }
}

// src/do_wear.c:3184 maybe_destroy_armor(), the armor to destroy unless it
// resists; resisted.v carries the resist so an inner layer stays safe.
function maybe_destroy_armor(armor, atmp, resisted) {
    if ((armor != null) && (!atmp || atmp === armor)
        && ((resisted.v = obj_resists(armor, 0, 90)) === false)) {
        armor.in_use = 1;
        return armor;
    }
    return null;
}

// src/do_wear.c:3196 disintegrate_arm(), destroy one worn piece of armor,
// outermost first; returns 1 when something was destroyed.
export async function disintegrate_arm(atmp) {
    let otmp = null;
    let losing_gloves = false;
    const resisted = { v: false }, resistedc = { v: false },
        resistedsuit = { v: false };

    if ((otmp = maybe_destroy_armor(game.u.uarmc, atmp, resistedc)) != null) {
        await urgent_pline(`Your ${cloak_simple_name(otmp)} crumbles and turns to dust!`);
    } else if (!resistedc.v
             && (otmp = maybe_destroy_armor(game.u.uarm, atmp, resistedsuit)) != null) {
        const suit = suit_simple_name(otmp);

        /* for gold DSM, we don't want Armor_gone() to report that it
           stops shining _after_ we've been told that it is destroyed */
        if (otmp.lamplit)
            await end_burn(otmp, false);
        await urgent_pline(`Your ${suit} ${vtense(suit, 'turn')} to dust and ${
                           vtense(suit, 'fall')} to the ${surface(game.u.ux, game.u.uy)}!`);
    } else if (!resistedc.v && !resistedsuit.v
             && (otmp = maybe_destroy_armor(game.u.uarmu, atmp, resisted)) != null) {
        await urgent_pline(`Your ${shirt_simple_name(otmp)} crumbles into tiny threads and falls apart!`); /* always "shirt" */
    } else if ((otmp = maybe_destroy_armor(game.u.uarmh, atmp, resisted)) != null) {
        await urgent_pline(`Your ${helm_simple_name(otmp)} turns to dust and is blown away!`); /* "helm" or "hat" */
    } else if ((otmp = maybe_destroy_armor(game.u.uarmg, atmp, resisted)) != null) {
        await urgent_pline(`Your ${gloves_simple_name(otmp)} vanish!`);
        losing_gloves = true;
    } else if ((otmp = maybe_destroy_armor(game.u.uarmf, atmp, resisted)) != null) {
        await urgent_pline(`Your ${boots_simple_name(otmp)} disintegrate!`);
    } else if ((otmp = maybe_destroy_armor(game.u.uarms, atmp, resisted)) != null) {
        await urgent_pline(`Your ${shield_simple_name(otmp)} crumbles away!`);
    } else {
        return 0; /* could not destroy anything */
    }

    await wornarm_destroyed(otmp);
    if (losing_gloves)
        await selftouch('You');
    await stop_occupation();
    return 1;
}

// src/do_wear.c:3480 any_worn_armor_ok(), getobj callback: worn armor only.
export function any_worn_armor_ok(obj) {
    if (obj && (obj.owornmask & W_ARMOR))
        return GETOBJ_SUGGEST;
    return GETOBJ_EXCLUDE;
}

// src/do_wear.c:60 fingers_or_gloves(); plural "fingers" or optionally "gloves"
export function fingers_or_gloves(check_gloves) {
    return ((check_gloves && game.u.uarmg)
            ? gloves_simple_name(game.u.uarmg) /* "gloves" or "gauntlets" */
            : makeplural(body_part(FINGER))); /* "fingers" */
}

// src/do_wear.c:2657 stuck_ring() — the object preventing removal of a ring
// of the given type, or null when nothing does
export function stuck_ring(ring, otyp) {
    const u = game.u;
    if (ring !== u.uleft && ring !== u.uright) {
        impossible('stuck_ring: neither left nor right?');
        return null;
    }
    if (ring && ring.otyp === otyp) {
        /* reasons ring can't be removed match those checked by select_off();
           limbless case has extra checks because ordinarily it's temporary */
        if (nolimbs(game.youmonst.data) && u.uamul
            && u.uamul.otyp === ONAMES.AMULET_OF_UNCHANGING && u.uamul.cursed)
            return u.uamul;
        /* RING_ON_PRIMARY: (ULEFTY ? uleft : uright) */
        const ring_on_primary = (u.uhandedness === LEFT_HANDED) ? u.uleft : u.uright;
        if (welded(u.uwep) && (ring === ring_on_primary || bimanual(u.uwep)))
            return u.uwep;
        if (u.uarmg && u.uarmg.cursed)
            return u.uarmg;
        if (ring.cursed)
            return ring;
        /* normally outermost layer is processed first, but slippery gloves
           wears off quickly so uncurse ring itself before handling those */
        if (u.uarmg && Glib())
            return u.uarmg;
    }
    /* either no ring or not right type or nothing prevents its removal */
    return null;
}

// src/do_wear.c:2687 unchanger() — the worn amulet of unchanging, if any
export function unchanger() {
    if (game.u.uamul && game.u.uamul.otyp === ONAMES.AMULET_OF_UNCHANGING)
        return game.u.uamul;
    return null;
}
