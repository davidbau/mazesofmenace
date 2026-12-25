// Runtime map mutations use native terrain, obstruction, vision and display routines.
import { enumIndex, enumKey, inMap } from './livesnap-state.js';
import { nativeStateFor } from './native/state-bridge.js';
import { setMapDescription } from './map-descriptions.js';

const type = key => enumIndex('terrain', key);
const stone = type('stone'), room = type('room'), pool = type('pool'), moat = type('moat');
const vwall = type('vertical wall'), hwall = type('horizontal wall'), lastWall = type('drawbridge wall');
const door = type('door'), secret = type('secret door'), bars = type('iron bars');
const convertible = new Set([stone, room, type('corridor'), pool, moat, vwall, hwall]);
const D_NODOOR = 0, D_BROKEN = 1, D_ISOPEN = 2, D_CLOSED = 4, D_LOCKED = 8, D_TRAPPED = 16;
const MAP_COLUMNS = 80, MAP_ROWS = 21;
const structures = new Map([
    ['vertical wall', [vwall, D_NODOOR]], ['horizontal wall', [hwall, D_NODOOR]], ['iron bars', [bars, D_NODOOR]],
    ['secret door', [secret, D_NODOOR]], ['closed door', [door, D_CLOSED]], ['locked door', [door, D_LOCKED]],
    ['open door', [door, D_ISOPEN]]
]);
const terrain = new Map([['floor', [room]], ['pool', [pool]], ['moat', [moat]]]);
const boulder = enumIndex('object', 'boulder');
const CAN_SEE = 2, TEMP_LIT = 4, W_NONDIGGABLE = 8, W_NONPASSWALL = 16;

const terrainFlagBits = {
    altar:{shrine:8}, throne:{looted:1}, tree:{looted:1,swarm:2},
    fountain:{looted:1,warned:2}, sink:{pudding:1,dishwasher:2,ring:4}
};

function checkPosition(x, y) {
    if (!inMap(x, y)) throw TypeError('Invalid map coordinate');
}

export function extensionMap(env,levelState) {
    const globals = env.globals, level = globals.svl.level, hero = globals.u, vision = globals.gv;
    const call = env.invoke;
    const visibility = (x, y) => nativeStateFor(env).visibilityState.read(y, x);
    const heroAt = (x, y) => hero.ux === x && hero.uy === y;

    function updateVision() {
        if (vision.vision_full_recalc) call('vision_recalc', 0);
    }
    function wallAt(x, y) {
        if (!inMap(x, y)) return false;
        const current = level.locations[x][y].typ;
        return current > stone && current <= lastWall;
    }
    function floatingAt(x, y) {
        for (const pair of levelState('floatState')) {
            if (Array.isArray(pair) && pair.length === 2 && pair[0] === x && pair[1] === y)
                return true;
        }
        return false;
    }
    env.canLandAt = (x, y) => {
        const terrain = level.locations[x][y].typ;
        return !level.monsters[x][y] && (terrain >= door || ((terrain === pool || terrain === moat) && floatingAt(x, y)));
    };
    const mapCharacters=[];
    function getmap(x,y) {
        checkPosition(x,y);
        const tile = level.locations[x][y], typ = tile.typ, flags = {};
        const typ_name = enumKey('terrain',typ);
        const mapchr = mapCharacters[typ] ??= String.fromCharCode(call('splev_typ2chr',typ));
        if (typ_name === 'door') {
            const doorState = tile.flags;
            Object.assign(flags, {
                nodoor: !doorState,
                broken: !!(doorState & D_BROKEN),
                isopen: !!(doorState & D_ISOPEN),
                closed: !!(doorState & D_CLOSED),
                locked: !!(doorState & D_LOCKED),
                trapped: !!(doorState & D_TRAPPED),
            });
        }
        else if (typ_name==='stairs' || typ_name==='ladder') {
            const stair = call('stairway_at',x,y);
            if (stair) flags.up = !!env.ctypes.getField('struct stairway',Number(stair),'up','boolean');
        } else {
            for (const [field,mask] of Object.entries(terrainFlagBits[typ_name] ?? {}))
                flags[field] = !!(tile.flags & mask);
        }
        return {typ, typ_name, mapchr,
            glyph:tile.glyph,seenv:tile.seenv,horizontal:!!tile.horizontal,lit:!!tile.lit,waslit:!!tile.waslit,
            roomno:tile.roomno,edge:!!tile.edge,candig:!!tile.candig,has_trap:!!call('t_at',x,y),flags};
    }
    function currentVision(x, y) {
        checkPosition(x, y);
        updateVision();
        return visibility(x, y);
    }
    const canSee = (x, y) => !!(currentVision(x, y) & CAN_SEE);
    function isLit(x, y) {
        const cell = currentVision(x, y);
        if (level.locations[x][y].lit || (cell & TEMP_LIT)) return true;
        const lights = globals.gl.light_base;
        if (!lights || !env.extensionHeroSenses().blind) return false;

        // Blind vision computes COULD_SEE but skips the native light pass.
        const rows = Array.from({length: MAP_ROWS}, () => new Uint8Array(MAP_COLUMNS));
        rows[y][x] = cell;
        const saved = [];
        for (let light = lights; light; light = light.next)
            saved.push([light, light.x, light.y, light.flags]);
        try {
            call('do_light_sources', rows);
            return !!(rows[y][x] & TEMP_LIT);
        } finally {
            for (const [light, x, y, flags] of saved) Object.assign(light, {x, y, flags});
        }
    }
    function reveal(x1, y1, x2, y2) {
        checkPosition(x1, y1);
        checkPosition(x2, y2);
        if (x1 > x2 || y1 > y2) throw TypeError('Invalid reveal rectangle');
        updateVision();
        // premap_detect order matters when objects, traps and monsters share a cell.
        for (let x = x1; x <= x2; x++) {
            for (let y = y1; y <= y2; y++) {
                const tile = level.locations[x][y];
                if (tile.typ === stone && (tile.flags & (W_NONDIGGABLE | W_NONPASSWALL))) continue;
                tile.seenv = 255;
                if (!(visibility(x, y) & CAN_SEE)) tile.waslit = 1;
                if (tile.typ === secret) tile.flags = 0;
                call('map_background', x, y, 1);
                const obj = call('sobj_at', boulder, x, y);
                if (obj) call('map_object', obj, 1);
            }
        }
        for (let trap = globals.gf.ftrap; trap; trap = trap.ntrap) {
            if (trap.tx < x1 || trap.tx > x2 || trap.ty < y1 || trap.ty > y2) continue;
            trap.tseen = 1;
            call('map_trap', Number(trap), 1);
        }
        for (let x = x1; x <= x2; x++)
            for (let y = y1; y <= y2; y++)
                if ((visibility(x, y) & CAN_SEE) || heroAt(x, y)) call('newsym', x, y);
    }
    function setDescription(x, y, text, color, glyph) {
        const changed = setMapDescription(env, {x, y, text, color, glyph}, {replace:true, refresh:true});
        if (changed) call('newsym', x, y);
        return changed;
    }
    const setStructure = (x, y, kind) => changeTile(x, y, kind, structures);
    const setTerrain = (x, y, kind) => changeTile(x, y, kind, terrain);
    function changeTile(x, y, kind, targets) {
        checkPosition(x, y);
        const target = targets.get(kind), structure = targets === structures;
        if (!target) throw TypeError('Invalid ' + (structure ? 'structure ' : 'terrain ') + kind);
        const tile = level.locations[x][y], old = tile.typ, [next, mask = 0] = target;
        if (!convertible.has(old) && !(structure && (old === door || old === secret || old === bars))) return false;
        if (structure && (old === pool || old === moat) &&
            (heroAt(x, y) || level.monsters[x][y] || level.objects[x][y] || floatingAt(x, y))) return false;
        if (old === next && (!structure || tile.flags === mask)) return false;
        if (structure && kind !== 'open door' && (heroAt(x, y) || env.enableLock().call('obstructed', x, y, 1))) return false;

        call('set_levltyp', x, y, next);
        tile.flags = mask;
        tile.horizontal = Number(next === hwall || ((next === door || next === secret) &&
            (wallAt(x-1, y) || wallAt(x+1, y)) && !(wallAt(x, y-1) && wallAt(x, y+1))));
        call('recalc_block_point', x, y);
        vision.vision_full_recalc = 1;
        // Only terrain changes trigger liquid effects, before vision is refreshed.
        if (!structure && next !== room) call('liquid_flow', x, y, next, call('t_at', x, y), 0);
        else if (next === room) {
            if (heroAt(x, y)) call('pooleffects', 0);
            else if (level.monsters[x][y]) call('minliquid', Number(level.monsters[x][y]));
        }
        updateVision();
        call('newsym', x, y);
        return true;
    }
    return {floatingAt, isLit, getmap, canSee, reveal, setStructure, setTerrain, setDescription};
}
