// Runtime map mutations use native terrain, obstruction, vision and display routines.
import { enumIndex, enumKey, gameGlobals } from './livesnap-state.js';
import { nativeStateFor } from './native/state-bridge.js';
import { setMapDescription } from './map-descriptions.js';

const type = key => enumIndex('terrain', key);
const stone = type('stone'), room = type('room'), pool = type('pool'), moat = type('moat');
const vwall = type('vertical wall'), hwall = type('horizontal wall'), lastWall = type('drawbridge wall');
const door = type('door'), secret = type('secret door'), bars = type('iron bars');
const convertible = new Set([stone, room, type('corridor'), pool, moat, vwall, hwall]);
const structures = new Map([
    ['vertical wall', [vwall, 0]], ['horizontal wall', [hwall, 0]], ['iron bars', [bars, 0]],
    ['secret door', [secret, 0]], ['closed door', [door, 4]], ['locked door', [door, 8]],
    ['open door', [door, 2]]
]);
const terrain = new Map([['floor', room], ['pool', pool], ['moat', moat]]);
const boulder = enumIndex('object', 'boulder');
const CAN_SEE = 2, TEMP_LIT = 4, W_NONDIGGABLE = 8, W_NONPASSWALL = 16;

const terrainFlagBits = {
    altar:{shrine:8}, throne:{looted:1}, tree:{looted:1,swarm:2},
    fountain:{looted:1,warned:2}, sink:{pudding:1,dishwasher:2,ring:4}
};

function inBounds(x, y) {
    return Number.isInteger(x) && x >= 1 && x < 80 && Number.isInteger(y) && y >= 0 && y < 21;
}
function checkPosition(x, y) {
    if (!inBounds(x, y)) throw TypeError('Invalid map coordinate');
}

export function extensionMap(env) {
    const G = gameGlobals(env), level = G('svl').level, hero = G('u', 'struct you'), vision = G('gv');
    const call = (name, ...args) => env.resolve(name)(...args);
    const visibility = (x, y) => nativeStateFor(env).visibilityState.read(y, x);
    const heroAt = (x, y) => hero.ux === x && hero.uy === y;

    function updateVision() {
        if (vision.vision_full_recalc) call('vision_recalc', 0);
    }
    function wallAt(x, y) {
        if (!inBounds(x, y)) return false;
        const current = level.locations[x][y].typ;
        return current > stone && current <= lastWall;
    }
    function floatingAt(x, y) {
        if (hero.uz.dnum !== G('svd').dungeon_topology.d_sokoban_dnum) return false;
        const installed = env.extensions.installed;
        for (const [id, definition] of installed.definitions) {
            const current = definition.levels[definition.levels.length - hero.uz.dlevel];
            if (!current?.floatState) continue;
            const pair = installed.readState(id, current.floatState);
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
        if (typ_name==='door') Object.assign(flags,{nodoor:!tile.flags,broken:!!(tile.flags&1),
            isopen:!!(tile.flags&2),closed:!!(tile.flags&4),locked:!!(tile.flags&8),trapped:!!(tile.flags&16)});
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
    function canSee(x,y) {
        checkPosition(x,y);
        updateVision();
        return !!(visibility(x,y) & CAN_SEE);
    }
    function isLit(x, y) {
        checkPosition(x, y);
        updateVision();
        const cell = visibility(x, y);
        if (level.locations[x][y].lit || (cell & TEMP_LIT)) return true;
        const lights = G('gl').light_base;
        if (!lights || !env.extensionHeroSenses().blind) return false;

        // Blind vision computes COULD_SEE but skips the native light pass.
        const rows = Array.from({length:21}, () => new Uint8Array(80));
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
        for (let trap = G('gf').ftrap; trap; trap = trap.ntrap) {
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
    function setStructure(x, y, kind) {
        checkPosition(x, y);
        const target = structures.get(kind);
        if (!target) throw TypeError('Invalid structure ' + kind);
        const tile = level.locations[x][y], old = tile.typ, [next, mask] = target;
        if (!convertible.has(old) && old !== door && old !== secret && old !== bars) return false;
        if ((old === pool || old === moat) &&
            (heroAt(x, y) || level.monsters[x][y] || level.objects[x][y] || floatingAt(x, y))) return false;
        if (old === next && tile.flags === mask) return false;
        if (kind !== 'open door' && (heroAt(x, y) || env.enableLock().call('obstructed', x, y, 1))) return false;

        call('set_levltyp', x, y, next);
        tile.flags = mask;
        tile.horizontal = Number(next === hwall || ((next === door || next === secret) &&
            (wallAt(x-1, y) || wallAt(x+1, y)) && !(wallAt(x, y-1) && wallAt(x, y+1))));
        call('recalc_block_point', x, y);
        vision.vision_full_recalc = 1;
        updateVision();
        call('newsym', x, y);
        return true;
    }
    function setTerrain(x, y, kind) {
        checkPosition(x, y);
        const next = terrain.get(kind);
        if (next === undefined) throw TypeError('Invalid terrain ' + kind);
        const tile = level.locations[x][y];
        if (!convertible.has(tile.typ) || tile.typ === next) return false;

        call('set_levltyp', x, y, next);
        tile.flags = tile.horizontal = 0;
        call('recalc_block_point', x, y);
        vision.vision_full_recalc = 1;
        if (next !== room) call('liquid_flow', x, y, next, call('t_at', x, y), 0);
        else if (heroAt(x, y)) call('pooleffects', 0);
        else if (level.monsters[x][y]) call('minliquid', Number(level.monsters[x][y]));
        updateVision();
        call('newsym', x, y);
        return true;
    }
    return {floatingAt, isLit, getmap, canSee, reveal, setStructure, setTerrain, setDescription};
}
