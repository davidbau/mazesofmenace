// dat/tou-fila.js — Tourist quest filler, upper half (above the locate
// level).
// C ref: dat/Tou-fila.lua
//
// A walled smoothed cavern (random lit) with soldiers, an H and a C.

import { lspo_level_flags, lspo_level_init, lspo_stair,
         lspo_object, lspo_trap, lspo_monster } from '../sp_lev.js';
import { percent } from '../nhlua.js';

export async function toufila_level() {
    const des = {
        level_init: lspo_level_init,
        level_flags: lspo_level_flags,
        stair: (d, x, y) => lspo_stair(d, x, y),
        object: (a, x, y, o) => lspo_object(a, x, y, o),
        trap: (t, x, y) => lspo_trap(t, x, y),
        monster: (a, x, y, o) => lspo_monster(a, x, y, o),
    };

    des.level_init({ style: 'solidfill', fg: ' ' });

    des.level_flags('mazelevel', 'noflip');

    des.level_init({ style: 'mines', fg: '.', bg: ' ', smoothed: true,
                     joined: true, walled: true });

    des.stair('up');
    des.stair('down');

    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();
    des.object();

    await des.trap();
    await des.trap();
    await des.trap();
    await des.trap();

    await des.monster({ id: 'soldier', peaceful: 0 });
    await des.monster({ id: 'soldier', peaceful: 0 });
    await des.monster({ id: 'soldier', peaceful: 0 });
    await des.monster({ id: 'soldier', peaceful: 0 });
    await des.monster({ id: 'soldier', peaceful: 0 });
    await des.monster({ class: 'H', peaceful: 0 });
    await des.monster({ class: 'C', peaceful: 0 });
    /* Ankh-Morpork citizens. */
    await des.monster({ id: 'dwarf', peaceful: 1 });
    if (percent(50)) {
        await des.monster({ id: 'dwarf', peaceful: 1 });
        await des.monster({ id: 'dwarf', peaceful: 1 });
    }
    if (percent(50)) {
        await des.monster({ id: 'rock troll', peaceful: 1 });
        await des.monster({ id: 'rock troll', peaceful: 1 });
    }
}
