// phase2/extensions/API.md:1518-1617. Native owners retain argument and RNG order.
import { game } from './gstate.js';
import * as sp from './sp_lev.js';
import { newsym } from './display.js';
import { objectView } from './extension-objects.js';
import { monsterView } from './extension-queries.js';
import { colors } from './extension-types.js';
import { defsyms } from './drawing_data.js';

// Outside build, a temporary coder must not reset the live level flags. Nested
// contents/inventory callbacks use that same coder and carrier/container stack.
function withBuilder(operation) {
    if (game.extensionHost.building || game.extensionHost.desActive) return operation();
    const saved = { coder: game.coder, xstart: game.xstart, ystart: game.ystart,
        xsize: game.xsize, ysize: game.ysize };
    game.coder = null;
    sp.create_des_coder();
    game.xstart = game.ystart = 0;
    game.xsize = 80; game.ysize = 21;
    game.extensionHost.desActive = true;
    const restore = () => { game.extensionHost.desActive = false; Object.assign(game, saved); };
    try {
        const result = operation();
        if (result instanceof Promise) return result.finally(restore);
        restore();
        return result;
    } catch (error) { restore(); throw error; }
}

function mapDescription(spec) {
    const x = spec.x + game.xstart, y = spec.y + game.ystart;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 79 || y < 0 || y > 20)
        throw new TypeError('map_description requires an in-map square');
    if (typeof spec.text !== 'string' || !spec.text.length || spec.text.length > 160
        || /[\0\r\n]/.test(spec.text)) throw new TypeError('invalid map description text');
    if (spec.glyph !== undefined && (typeof spec.glyph !== 'string'
        || (!/^[!-~]$/.test(spec.glyph) && !defsyms.some(symbol => symbol.name === spec.glyph))))
        throw new TypeError('invalid map description glyph');
    if (spec.color !== undefined && !Object.hasOwn(colors, spec.color)
        && spec.color !== 'no color' && spec.color !== 'transparent')
        throw new TypeError('invalid map description color');
    const entries = game.level.mapDescriptions ||= [];
    if (entries.some(entry => entry.position[0] === x && entry.position[1] === y))
        throw new TypeError('duplicate map description square');
    const entry = { position: [x, y], text: spec.text };
    if (spec.glyph !== undefined) entry.glyph = spec.glyph;
    if (spec.color !== undefined) entry.color = spec.color;
    entries.push(entry);
    entries.sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
}

export function createBuilders() {
    const invoke = operation => async (...args) => await withBuilder(() => operation(...args));
    return {
        selection: { area: (...args) => withBuilder(() => sp.l_selection_fillrect(...args)) },
        des: {
            level_init: invoke(sp.lspo_level_init), level_flags: invoke(sp.lspo_level_flags),
            map: invoke(sp.lspo_map_coord),
            region: invoke((first, lit) => lit === undefined
                ? sp.lspo_region_full(first) : sp.lspo_region_sel(first, lit)),
            non_diggable: invoke(sp.lspo_non_diggable),
            non_passwall: invoke(sp.lspo_non_passwall),
            stair: invoke(sp.lspo_stair), ladder: invoke(sp.lspo_ladder),
            door: invoke((state, x, y) => sp.lspo_door({ state, x, y })),
            terrain: invoke(sp.lspo_terrain), engraving: invoke(sp.lspo_engraving),
            exclusion: invoke(sp.lspo_exclusion), levregion: invoke(sp.lspo_levregion),
            teleport_region: invoke(sp.lspo_teleport_region),
            feature: invoke(spec => sp.lspo_feature(spec.type, spec.x, spec.y)),
            map_description: invoke(mapDescription),
            trap: invoke(spec => {
                const trap = sp.lspo_trap(spec.type, spec.x, spec.y, spec);
                if (!game.extensionHost.building && trap) newsym(trap.tx, trap.ty);
                return undefined;
            }),
            object: invoke(async spec => {
                const options = { ...spec };
                if (typeof spec.contents === 'function')
                    options.contents = obj => spec.contents(obj ? objectView(obj) : null);
                const obj = await sp.lspo_object(options);
                return obj ? objectView(obj) : null;
            }),
            monster: invoke(async spec => {
                const options = { ...spec };
                if (typeof spec.inventory === 'function')
                    options.inventory = mon => spec.inventory(monsterView(mon));
                return monsterView(await sp.lspo_monster(options));
            }),
        },
    };
}
