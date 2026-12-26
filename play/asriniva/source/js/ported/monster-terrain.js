import { terrainAt } from './level-grid.js';

const NONFLYER = 0x10000000n;
const CAN_DROWN = 0x20000000n;
export const TERRAIN_FALLOUT_MASK = 0x70000000n;
export const MON_OFF_MAP_BITS = 0x27fn;
export const MON_PARKED = 0x200n;

export function queueMonsterTerrain(C, gp, mon) {
    const {mx, my, data} = mon;
    if (!(C.is_pool(mx, my) || C.Is_waterlevel(C.u.uz) || C.is_lava(mx, my)
          || C.IS_FOUNTAIN(terrainAt(C, mx, my)))) return;
    const aboveWater = (C.is_flyer(data) || C.is_floater(data))
        && !(C.samePtr(mon, C.u.usteed) && (C.Flying || C.Levitation));
    const flags = (aboveWater ? 0n : NONFLYER) | (C.cant_drown(data) ? 0n : CAN_DROWN);
    mon.mstate |= flags;
    gp.pending_terrain_effects |= Number(flags);
}

export function applyMonsterTerrain(C, gp) {
    if (!gp.pending_terrain_effects) return;
    for (let mon = C.fmon, next; mon; mon = next) {
        next = mon.nmon; // minliquid can remove the monster.
        if (!(mon.mstate & TERRAIN_FALLOUT_MASK)) continue;
        if (!C.DEADMONSTER(mon) && (mon.mstate & (NONFLYER | CAN_DROWN)))
            C.nativeLifecycle.minliquid(mon);
        mon.mstate &= ~TERRAIN_FALLOUT_MASK;
    }
    gp.pending_terrain_effects = 0;
}
