// light.js — mobile light sources.
// C ref: src/light.c
//
// Light sources are "things" that have a physical position and range,
// attached to objects and monsters. do_light_sources() runs during every
// vision recalc and stamps TEMP_LIT into the could-see array for squares a
// source lights; vision_recalc() then treats those squares as lit. Nothing
// here draws RNG.
//
// Representation: C's light_source.id is an anything-union POINTER fixed up
// across save/restore (LSF_NEEDS_FIXUP). This port stores the owner's id
// NUMBER (monster m_id / object o_id) and re-resolves it against the current
// level on every do_light_sources() pass — the same "recalculate everything,
// remember nothing" contract the C file documents, in a form the snapshot
// serializer can round-trip without pointer fixups.

import { DEADMONSTER } from './monst.js';
import { FM_YOU, FM_FMON, FM_MIGRATE, FM_MYDOGS,
         FM_EVERYWHERE, RANGE_LEVEL } from './const.js';
import { artifact_light } from './artifact.js';
import { game } from './gstate.js';
import { COLNO, ROWNO, OBJ_FREE, LS_NONE, LS_OBJECT, LS_MONSTER,
         NHW_MENU, ECMD_OK, SIZEOF_LIGHT_SOURCE } from './const.js';
import { fmt_ptr } from './hacklib.js';
import { ONAMES } from './objects_data.js';
/* imported from vision.c, for small circles (src/light.c:56) */
import { circle_ptr, clear_path, COULD_SEE, TEMP_LIT } from './vision.js';
import { Is_candle, ignitable } from './obj.js';
import { end_burn, obj_is_local } from './timeout.js';
import { find_oid } from './shk.js';
import { impossible } from './pline.js';



// include/vision.h:15 enum ls_sources
export { LS_NONE, LS_OBJECT, LS_MONSTER };

// include/vision.h:59
export const MAX_RADIUS = 15;

// src/light.c:41 flags
const LSF_SHOW = 0x1; /* display the light source */
const LSF_NEEDS_FIXUP = 0x2;

function note_unported_light(what) {
    (game.unported ||= new Set()).add('light:' + what);
}

function lights() {
    return (game.light_sources ||= []);
}

// src/light.c:361 discard_flashes(). Owner IDs are already
// numeric in JS, but ghostly restoration must map them into the new game.
function discard_flashes() {
    for (const source of [...lights()])
        if (source.type === LS_OBJECT && !source.id)
            del_light_source(source.type, source.id);
}

// src/light.c:421 save_light_sources()
export function save_light_sources(range, release = false) {
    discard_flashes();
    game.vision_full_recalc = 0;
    const selected = lights().filter(source => {
        const local = source.type === LS_OBJECT
            ? obj_is_local(find_oid(source.id))
            : find_mid(source.id, FM_EVERYWHERE).mx > 0;
        return local === (range === RANGE_LEVEL);
    });
    const saved = selected.map(source =>
        ({...source, flags: source.flags | LSF_NEEDS_FIXUP}));
    if (release)
        game.light_sources = lights().filter(source => !selected.includes(source));
    return saved;
}

// src/light.c:479 restore_light_sources(). Restoring the
// saved chain prepends each element, reversing its saved order.
export function restore_light_sources(saved) {
    for (const source of saved || [])
        lights().unshift({...source});
}

// src/light.c:517 relink_light_sources()
export function relink_light_sources(ghostly, idmap) {
    for (const source of lights()) {
        if (!(source.flags & LSF_NEEDS_FIXUP))
            continue;
        const id = ghostly ? idmap.get(source.id) : source.id;
        const owner = source.type === LS_OBJECT
            ? find_oid(id) : find_mid(id, FM_EVERYWHERE);
        if (!owner)
            throw new Error(`relink_light_sources: cannot find owner ${id}`);
        source.id = id;
        source.flags &= ~LSF_NEEDS_FIXUP;
    }
}

// src/light.c:63 new_light_source() — caller passes the owner's id number.
export function new_light_source(x, y, range, type, id) {
    new_light_core(x, y, range, type, id);
}

// src/light.c:70 new_light_core()
function new_light_core(x, y, range, type, id) {
    if (range > MAX_RADIUS || range < 0
        || (range === 0 && (type !== LS_OBJECT || id))) {
        void impossible(`new_light_source:  illegal range ${range}`);
        return null;
    }
    const ls = { x, y, range, flags: 0, type, id };
    lights().unshift(ls);
    game.vision_full_recalc = 1;
    return ls;
}

// src/light.c:117 del_light_source() — find the (type, id) source and unlink
// it. C impossible()s when it is missing; the port stays quiet because the
// makemon arm that would have created it may predate this file in old saves.
export function del_light_source(type, id, owner = game) {
    const ls = (owner.light_sources ||= []);
    const i = ls.findIndex((s) => s.type === type && s.id === id);
    if (i >= 0) {
        ls.splice(i, 1);
        if (owner === game)
            game.vision_full_recalc = 1; // src/light.c:160 delete_ls()
    }
}

// src/light.c:826 obj_adjust_light_radius() — an artifact's light changed
// intensity (blessed/cursed state changed).
export function obj_adjust_light_radius(obj, new_radius) {
    for (const ls of lights()) {
        if (ls.type === LS_OBJECT && ls.id === obj.o_id) {
            if (new_radius !== ls.range)
                game.vision_full_recalc = 1;
            ls.range = new_radius;
            return;
        }
    }
    /* impossible("obj_adjust_light_radius: can't find %s", xname(obj)) */
}

// src/light.c:881 arti_light_radius() — light radius emitted by a lit
// artifact (or gold dragon armor): 3 blessed, 2 uncursed, 1 cursed.
export function arti_light_radius(obj) {
    let res;

    /*
     * Used by begin_burn() when setting up a new light source
     * (obj->lamplit will already be set by this point) and
     * also by bless()/unbless()/uncurse()/curse() to adjust
     * the light radius if the artifact is already lit.
     */
    if (!obj.lamplit || !artifact_light(obj))
        return 0;

    /* it's an emitting artifact; radius depends on its curse/bless state */
    res = (obj.blessed ? 3 : !obj.cursed ? 2 : 1);
    /* hero is wearing gold dragon scales? (embedded gold dragon scales
       have minimum radiance; hero as light source will use light radius
       based on monster form); otherwise, worn gold DSM gives off more
       light than other light sources */
    if (obj === game.u.uskin)
        res = 1;
    else if (obj.otyp === ONAMES.GOLD_DRAGON_SCALE_MAIL) /* DSM but not scales */
        ++res;
    return res;
}

// src/light.c:916 arti_light_description(), adverb for an artifact's
// beatitude-dependent light radius.
export function arti_light_description(obj) {
    switch (arti_light_radius(obj)) {
    case 4:
        return 'radiantly';
    case 3:
        return 'brilliantly';
    case 2:
        return 'brightly';
    case 1:
        return 'dimly';
    default:
        return 'strangely';
    }
}

// src/mon.c:377 get_mon_location() (the ls resolution arm) — a monster still
// on the map. Resolves the id against the current level.
function light_mon_location(id) {
    for (const m of (game.level?.monsters || []))
        if (m.m_id === id && m.mx > 0 && m.mhp > 0)
            return m;
    return null;
}

// src/mkobj.c get_obj_location(..., CONTAINED_TOO|BURIED_TOO) — where a lit
// object is: on the floor, in hero inventory, carried by a monster, or
// inside a container at any of those places.
function light_obj_location(id) {
    const seen = new Set();
    const from_list = (list, x, y) => {
        for (const o of (list || [])) {
            if (o.o_id === id)
                return { x: x ?? o.ox, y: y ?? o.oy };
            if (o.cobj && !seen.has(o)) {
                seen.add(o);
                const r = from_list(o.cobj, x ?? o.ox, y ?? o.oy);
                if (r) return r;
            }
        }
        return null;
    };
    let r = from_list(game.level?.objects);
    if (r) return r;
    r = from_list(game.invent, game.u?.ux, game.u?.uy);
    if (r) return r;
    for (const m of (game.level?.monsters || [])) {
        r = from_list(m.minvent, m.mx, m.my);
        if (r) return r;
    }
    return null;
}

// src/light.c:169 do_light_sources() — set TEMP_LIT in the vision system's
// next-array for every location lit by a source.
export function do_light_sources(cs_rows, updateSources = true) {
    const u = game.u;
    let at_hero_range = 0;

    for (const source of updateSources ? lights() : (game.light_sources || [])) {
        // Import derives lighting without changing native source coordinates/flags.
        const ls = updateSources ? source : { ...source };
        ls.flags &= ~LSF_SHOW;

        /* Check for moved light sources. */
        if (ls.type === LS_OBJECT) {
            if (ls.range === 0) {
                /* camera flash; caller has set ls.x/y */
                ls.flags |= LSF_SHOW;
            } else {
                const loc = light_obj_location(ls.id);
                if (loc) {
                    ls.x = loc.x;
                    ls.y = loc.y;
                    ls.flags |= LSF_SHOW;
                }
            }
        } else if (ls.type === LS_MONSTER) {
            const mon = light_mon_location(ls.id);
            if (mon) {
                ls.x = mon.mx;
                ls.y = mon.my;
                ls.flags |= LSF_SHOW;
            }
        }

        /* minor optimization: don't bother with duplicate light sources
           at hero */
        if (u && ls.x === u.ux && ls.y === u.uy) {
            if (at_hero_range >= ls.range)
                ls.flags &= ~LSF_SHOW;
            else
                at_hero_range = ls.range;
        }

        if (ls.flags & LSF_SHOW) {
            /* Walk the points in the circle and see if they are visible
               from the center. If so, mark'em. */
            const limits = circle_ptr(ls.range);
            let max_y = ls.y + ls.range;
            if (max_y >= ROWNO)
                max_y = ROWNO - 1;
            let y = ls.y - ls.range;
            if (y < 0)
                y = 0;
            for (; y <= max_y; y++) {
                const row = cs_rows[y];
                const offset = limits[Math.abs(y - ls.y)];
                let min_x = ls.x - offset;
                if (min_x < 1)
                    min_x = 1;
                let max_x = ls.x + offset;
                if (max_x >= COLNO)
                    max_x = COLNO - 1;

                if (u && ls.x === u.ux && ls.y === u.uy) {
                    /* If the light source is at the hero, use the
                       COULD_SEE bits already calculated by the vision
                       system (it corrects clear_path()'s rough edges). */
                    for (let x = min_x; x <= max_x; x++)
                        if (row[x] & COULD_SEE)
                            row[x] |= TEMP_LIT;
                } else {
                    for (let x = min_x; x <= max_x; x++)
                        if ((ls.x === x && ls.y === y)
                            || clear_path(ls.x, ls.y, x, y))
                            row[x] |= TEMP_LIT;
                }
            }
        }
    }
}

// src/light.c:262 show_transient_light(). A thrown lit object is temporarily
// put on the floor so the ordinary mobile-light resolver follows it. The
// vision pass maps terrain and monsters revealed during that instant, then
// the object returns to OBJ_FREE while its flight continues.
export async function show_transient_light(obj, x, y) {
    let source = null;

    if (!obj) {
        if (game.level.at(x, y).lit)
            return;

        /* a camera flash: no object; cg.zeroany is the id (a Null one) */
        source = new_light_core(x, y, 0, LS_OBJECT, null);
        /* new_light_core() only rejects range 0 when the id isn't Null */
        if (!source) {
            void impossible('show_transient_light: no flash?');
            return;
        }
    } else {
        /* thrown or kicked lit candle or lamp; locate its light source
           to obtain its radius (for monster sightings) */
        source = lights().find((ls) =>
            ls.type === LS_OBJECT && ls.id === obj.o_id) || null;
        if (!source || obj.where !== OBJ_FREE) {
            const { simpleonames, otense } = await import('./objnam.js');

            void impossible(`transient light ${obj.lamplit ? 'lit' : 'unlit'} ${
                simpleonames(obj)} ${otense(obj, 'are')} not ${
                !source ? 'a light source' : 'free'}?`);
            return;
        }
    }

    const [{ place_object }, { obj_extract_self },
           { vision_recalc }, { canseemon, flush_screen }] =
        await Promise.all([
            import('./mkobj.js'), import('./invent.js'),
            import('./vision.js'), import('./display.js'),
        ]);

    if (obj) /* put lit candle or lamp temporarily on the map */
        await place_object(obj, game.bhitpos?.x ?? x, game.bhitpos?.y ?? y);
    else /* camera flash:  no object; directly set light source's location */
        source.x = x, source.y = y;

    vision_recalc(0);
    await flush_screen(0);

    const radiusSquared = source.range * source.range;
    for (const mon of (game.level?.monsters || [])) {
        if ((mon.mhp | 0) <= 0 || (mon.isgd && !mon.mx))
            continue;
        const dx = mon.mx - x, dy = mon.my - y;
        if (dx * dx + dy * dy <= radiusSquared && canseemon(mon))
            mon.mtemplit = 1;
    }

    if (obj) { /* take thrown/kicked candle or lamp off the map */
        if (game.animationFrame) /* nh_delay_output() */
            await game.animationFrame();
        obj_extract_self(obj); /* remove_object(obj) */
    }
}

// src/light.c:331 transient_light_cleanup(). A light deleted during a
// projectile effect requests a full vision pass. Monsters which were only
// visible in the moving light become remembered invisible-monster markers.
export async function transient_light_cleanup() {
    const { vision_recalc } = await import('./vision.js');
    const { canspotmon, map_invisible, flush_screen } =
        await import('./display.js');

    /* in case we're cleaning up after a camera flash, get rid of light
       sources which aren't associated with a specific object */
    discard_flashes();
    if (game.vision_full_recalc) /* set by del_light_source() */
        vision_recalc(0);

    let changed = false;
    for (const mon of (game.level?.monsters || [])) {
        if ((mon.mhp | 0) <= 0 || !mon.mtemplit)
            continue;
        mon.mtemplit = 0;
        if (!canspotmon(mon)) {
            map_invisible(mon.mx, mon.my);
            changed = true;
        }
    }
    if (changed)
        await flush_screen(0);
}

// src/light.c:648 any_light_source()
export function any_light_source(type = null) {
    const sources = lights();
    return type == null ? sources.length > 0
                        : sources.some((source) => source.type === type);
}

// src/light.c:729 snuff_light_source()
export function snuff_light_source(x, y) {
    for (const ls of lights()) {
        if (ls.type === LS_OBJECT && ls.x === x && ls.y === y) {
            const obj = find_oid(ls.id);
            if (obj_is_burning(obj)) {
                if (artifact_light(obj))
                    continue;
                end_burn(obj, obj.otyp !== ONAMES.MAGIC_LAMP);
                return;
            }
        }
    }
}

// src/light.c:763 obj_sheds_light()
export function obj_sheds_light(obj) {
    return obj_is_burning(obj);
}

// src/light.c:771 obj_is_burning()
export function obj_is_burning(obj) {
    return !!(obj && obj.lamplit && (ignitable(obj) || artifact_light(obj)));
}

// src/light.c:779 obj_split_light_source(). Copy the source entry to the
// split object and resize both candle sources for their new stack sizes.
export function obj_split_light_source(src, dest) {
    const sources = lights();
    const original = [...sources];
    for (const source of original) {
        if (source.type !== LS_OBJECT || source.id !== src.o_id)
            continue;

        const copy = { ...source, id: dest.o_id };
        if (src.otyp === ONAMES.TALLOW_CANDLE
            || src.otyp === ONAMES.WAX_CANDLE) {
            const radius = (obj) => {
                let value = 1;
                while (value * value <= obj.quan && value < MAX_RADIUS)
                    value++;
                return value;
            };
            source.range = radius(src);
            copy.range = radius(dest);
            game.vision_full_recalc = 1;
        }
        sources.unshift(copy);
        dest.lamplit = 1;
    }
}

// src/light.c:376 find_mid(); the monster with id 'nid' on the lists named
// by fmflags
export function find_mid(nid, fmflags) {
    if ((fmflags & FM_YOU) && nid === 1)
        return game.youmonst;
    if (fmflags & FM_FMON)
        for (const mtmp of (game.level?.monsters || []))
            if (!DEADMONSTER(mtmp) && mtmp.m_id === nid)
                return mtmp;
    if (fmflags & FM_MIGRATE)
        for (const mtmp of (game.migrating_mons || []))
            if (mtmp.m_id === nid)
                return mtmp;
    if (fmflags & FM_MYDOGS)
        for (const mtmp of (game.mydogs || []))
            if (mtmp.m_id === nid)
                return mtmp;
    return null;
}

// src/light.c:843 candle_light_range(); light radius of candles or the
// candelabrum
export function candle_light_range(obj) {
    let radius;

    if (obj.otyp === ONAMES.CANDELABRUM_OF_INVOCATION) {
        /*
         *      The special candelabrum emits more light than the
         *      corresponding number of candles would.
         *       1..3 candles, range 2 (minimum range);
         *       4..6 candles, range 3 (normal lamp range);
         *          7 candles, range 4 (bright).
         */
        radius = (obj.spe < 4) ? 2 : (obj.spe < 7) ? 3 : 4;
    } else if (Is_candle(obj)) {
        /*
         *      Range is incremented quadratically. You can get the same
         *      amount of light as from a lamp with 4 candles, and
         *      even better light with 9 candles, and so on.
         *       1..3  candles, range 2;
         *       4..8  candles, range 3;
         *       9..15 candles, range 4; &c.
         */
        const n = obj.quan;

        radius = 1; /* always incremented at least once */
        while (radius * radius <= n && radius < MAX_RADIUS) {
            radius++;
        }
    } else {
        /* we're only called for lit candelabrum or candles */
        /* impossible("candlelight for %d?", obj->otyp); */
        radius = 3; /* lamp's value */
    }
    return radius;
}

// src/light.c:808 obj_merge_light_sources(); candles were attached to the
// candelabrum (src == dest) or merged into a lit stack
export function obj_merge_light_sources(src, dest) {
    /* src == dest implies adding to candelabrum */
    if (src !== dest)
        end_burn(src, true); /* extinguish candles */

    for (const ls of lights())
        if (ls.type === LS_OBJECT && ls.id === dest.o_id) {
            ls.range = candle_light_range(dest);
            game.vision_full_recalc = 1; /* in case range changed */
            break;
        }
}

// src/light.c:501 light_stats() — count and bytes of the light sources for
// #stats; returns the header line the format asked for
export function light_stats(hdrfmt) {
    const hdrbuf = hdrfmt.replace('%ld', String(SIZEOF_LIGHT_SOURCE));
    let count = 0, size = 0;
    for (const ls of lights()) {
        ++count;
        size += SIZEOF_LIGHT_SOURCE;
    }
    return { hdrbuf, count, size };
}

// src/light.c:935 wiz_light_sources() — the #lightsources command
export async function wiz_light_sources() {
    let buf;
    /* late-bound: js/tty/wintty.js evaluates after this module */
    const { tty_create_nhwindow, tty_destroy_nhwindow, tty_putstr,
            tty_display_nhwindow } = await import('./tty/wintty.js');

    const win = tty_create_nhwindow(NHW_MENU); /* corner text window */

    buf = `Mobile light sources: hero @ (${String(game.u.ux).padStart(2)},${
        String(game.u.uy).padStart(2)})`;
    tty_putstr(win, 0, buf);
    tty_putstr(win, 0, '');

    if (lights().length) {
        tty_putstr(win, 0, 'location range flags  type    id');
        tty_putstr(win, 0, '-------- ----- ------ ----  -------');
        for (const ls of lights()) {
            const mon = ls.type === LS_MONSTER ? find_mid(ls.id, FM_EVERYWHERE) : null;
            const owner = ls.type === LS_OBJECT ? find_oid(ls.id) : mon;
            buf = `  ${String(ls.x).padStart(2)},${String(ls.y).padStart(2)}   ${
                String(ls.range).padStart(2)}   0x${
                (ls.flags | 0).toString(16).padStart(4, '0')}  ${
                ls.type === LS_OBJECT
                    ? 'obj'
                    : ls.type === LS_MONSTER
                       ? ((mon && mon.mx > 0) /* mon_is_local() */
                          ? 'mon'
                          : (mon === game.youmonst)
                             ? 'you'
                             /* migrating monster */
                             : '<m>')
                       : '???'}  ${fmt_ptr(owner)}`;
            tty_putstr(win, 0, buf);
        }
    } else
        tty_putstr(win, 0, '<none>');

    /* display_nhwindow(win, FALSE) */
    await tty_display_nhwindow(win);
    await tty_destroy_nhwindow(win);

    return ECMD_OK;
}
