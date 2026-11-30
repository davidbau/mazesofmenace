// dat/mon-loca.js — the Monk quest locate level.
// C ref: dat/Mon-loca.lua
//
// The earth-elemental canyon: random stairs, blessed spinach tins on a
// random floor square burned with Elbereth, and elemental/xorn packs.

import { lspo_level_flags, lspo_level_init, lspo_map_full,
         lspo_region_full, lspo_stair, lspo_object, lspo_trap,
         lspo_monster, lspo_non_diggable, lspo_engraving,
         l_selection_negate, l_selection_filter_mapchar,
         l_selection_match, l_selection_grow, l_selection_rect,
         lspo_terrain, lspo_replace_terrain, lspo_wallify } from '../sp_lev.js';
import { selection_rndcoord } from '../selvar.js';
import { rn2 } from '../rng.js';

const formations = [
`......................xxxx
..L............L...L....xx
..LLLLLLLLL.....L..L.....x
.L.L.L.L.L....LLLLLLLLL..x
...L.L.L.L........L...L...
.LLLLLLLLLLL.....LLLLLLL..
...L.L.L.L.......L.....L..
...L.L.L.L......LLLLLLLLL.
..LLLLLLLLL....L........L.
..............L.L.L.L.L.L.
..L.L..L..L.....L.L.L...L.
.L...L..L..L...L..L....LL.
..........................`,
`..........................
.LLLLL.L...........LLLLL..
...L...LLLLL.......L......
...L...L..L....LLLLLLLLLL.
..L..L.L..L....L...L....L.
.LLLL.L.L.L....L.LLLLLL...
...L....L.L....L...L...L..
...L.....L.....L...LLLL...
.LLLLL...L.....L.L.L.L.L..
...L....L.L....L.LLL.LLL..
...LLL..L.L...L....L.L....
.LLL...L...L..L.LLLLLLLLL.
..........................`
];

export async function monloca_level() {
    const des = {
        level_init: lspo_level_init,
        level_flags: lspo_level_flags,
        map: lspo_map_full,
        terrain: lspo_terrain,
        replace_terrain: lspo_replace_terrain,
        wallify: lspo_wallify,
        region: (sel, lit) => lspo_region_full(
            Array.isArray(sel) ? { area: sel, lit: lit === 'lit' } : sel),
        stair: (d, x, y) => lspo_stair(d, x, y),
        non_diggable: (s) => lspo_non_diggable(s[0], s[1], s[2], s[3]),
        object: (a, x, y, o) => lspo_object(a, x, y, o),
        engraving: (o) => lspo_engraving(o),
        trap: (t, x, y) => lspo_trap(t, x, y),
        monster: (a, x, y, o) => lspo_monster(a, x, y, o),
    };
    const selection = { area: (x1, y1, x2, y2) => [x1, y1, x2, y2] };

    des.level_init({ style: 'mines', fg: '.', smoothed: true,
                     joined: true, lit: 1, walled: true });
    des.level_flags('mazelevel', 'noflip');

    const floor = l_selection_grow(l_selection_match('.'));
    des.terrain({ selection: floor, typ: '.', lit: 1 });
    des.terrain({ selection: l_selection_rect(0, 0, 78, 20), typ: ' ' });
    des.region(selection.area(0, 0, 78, 20), 'lit');
    des.non_diggable(selection.area(0, 0, 75, 20));

    des.map({ halign: 'center', valign: 'center',
              map: formations[rn2(formations.length)], lit: 1,
              contents: () => {} });
    if (rn2(100) < 75)
        des.replace_terrain({ selection: l_selection_negate(),
                              fromterrain: 'L', toterrain: 'P' });
    des.wallify();

    /* Stairs */
    des.stair('up');
    des.stair('down');
    /* Objects */
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    /* since vegetarian monks shouldn't eat giant corpses, give a chance for
       Str boost that isn't throttled by exercise restrictions;
       make a modest effort (Elbereth only) to prevent xorns from eating the
       tins */
    const tinplace = l_selection_filter_mapchar(l_selection_negate(), '.');
    const tinloc = selection_rndcoord(tinplace, 0);
    des.object({ id: 'tin', coord: tinloc, quantity: 2, buc: 'blessed',
                 montype: 'spinach' });
    des.engraving({ coord: tinloc, type: 'burn', text: 'Elbereth' });
    /* Random traps */
    await des.trap();
    await des.trap();
    await des.trap();
    await des.trap();
    await des.trap();
    await des.trap();
    /* Random monsters. */
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('earth elemental');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
    await des.monster('xorn');
}
