// api.map.permuteRectangles maps source i to the one-based slot order[i].
// Bad arguments throw. A valid permutation can still split a structure,
// so check each displacement before painting anything or changing the map.
//
// Animation slides frozen images of the displayed cells while the engine
// still sees the old world. Only after the last frame do we move the grids,
// translate linked entities and coordinate indexes, then rebuild vision.
// This keeps overlapping paths independent of the final occupancy and
// leaves Undo and Livesnap with an ordinary, fully relocated level.

import { game } from './gstate.js';
import { intRange, exactKeys } from './ext_host.js';
import * as NH from './const.js';
import { worm_tail_cells, shift_worm_segs } from './worm.js';
import * as Display from './display.js';
import { vision_recalc, vision_reset } from './vision.js';
import { fix_wall_spines } from './mkmaze.js';
import { nh_delay_output } from './animframes.js';
import { _engr_map, refile_engr_at } from './mklev.js';

export async function permute_rectangles(rectangles, order, options = {}) {
    if (!Object.keys(options).length) options = { animationStep: 1 };
    check_arguments(rectangles, order, options);
    const { level, u } = game;
    const moves = rectangles.map((r, i) => [
        rectangles[order[i] - 1].x - r.x,
        rectangles[order[i] - 1].y - r.y,
    ]);
    const index = new Map(rectangles.flatMap((r, i) => cells(r).map(sq => [String(sq), moves[i]])));
    const shift = sq => add_xy(sq, index.get(String(sq)) ?? [0, 0]);
    // Different rectangles can carry parts of one structure by the same displacement.
    for (const [reason, squares] of structures()) {
        if (!squares.length) continue;
        const [x0, y0] = squares[0], [toX, toY] = shift(squares[0]);
        if (squares.some((sq) => String(shift(sq)) !== String([sq[0] + toX - x0, sq[1] + toY - y0])))
            return { ok: false, reason };
    }
    await animateRectangles(rectangles, moves, animationOffsets(moves, options));
    vision_recalc(2);
    // Read the entire source grid first. Writing one square at a time
    // would overwrite a later source in the same cycle.
    const parseSquare = key => key.split(',').map(Number);
    const moved = [...index.keys()].map(parseSquare);
    // Remembered `lastseentyp` belongs to the map coordinate, not the sliding cell.
    const lastSeen = moved.map(([x, y]) => level.locations[x][y].lastseentyp);
    for (const grid of [level.locations, level.levelObjects]) {
        const lifted = moved.map(([x, y]) => grid[x]?.[y]);
        moved.forEach((sq, k) => {
            const [x, y] = shift(sq);
            (grid[x] ??= [])[y] = lifted[k];
        });
    }
    moved.forEach(([x, y], k) => { level.locations[x][y].lastseentyp = lastSeen[k]; });
    const relocate = (things, xKey, yKey) => {
        for (const thing of things) [thing[xKey], thing[yKey]] = shift([thing[xKey], thing[yKey]]);
    };
    relocate([...chain(game.fobj, 'nobj'), ...chain(level.buriedobjlist, 'nobj')], 'ox', 'oy');
    const mons = chain(game.fmon, 'nmon'), traps = level.traps ?? [];
    for (const worm of mons) {
        const [x, y] = shift([worm.mx, worm.my]);
        if (worm.wormno) shift_worm_segs(worm, x - worm.mx, y - worm.my);
    }
    relocate(mons, 'mx', 'my');
    const carriesHero = index.has(`${u.ux},${u.uy}`);
    relocate([u], 'ux', 'uy');
    if (carriesHero) [u.ux0, u.uy0] = [u.ux, u.uy];      // carried, not walked: no square behind
    relocate(traps, 'tx', 'ty');
    // Deduplicate trap endpoint objects via Set so aliased records shift once.
    relocate(new Set(traps.flatMap(trapEndpoints)), 'x', 'y');
    relocate(chain(game.stairs, 'next'), 'sx', 'sy');
    relocate(level.doors ?? [], 'x', 'y');
    for (const timer of chain(game.gt?.timer_base, 'next')) {
        if (timer.kind !== NH.TIMER_LEVEL || timer.func_index !== NH.MELT_ICE_AWAY) continue;
        // MELT_ICE_AWAY packs (x, y) into a_long as (x << 16) | y.
        const [x, y] = shift([timer.arg.a_long >> 16, timer.arg.a_long & 0xffff]);
        timer.arg.a_long = (x << 16) | y;
    }
    for (const area of [...(level.rooms ?? []).filter((r) => r?.hx >= 0), game.updest, game.dndest]) {
        if (!area?.lx) continue;
        relocate([area], 'lx', 'ly');
        relocate([area], 'hx', 'hy');
        if (area.nlx) {
            relocate([area], 'nlx', 'nly');
            relocate([area], 'nhx', 'nhy');
        }
    }
    // Re-key the whole engraving chain in its original order, without random relocation
    // or overwriting another engraving while swapping its square.
    const engravings = [..._engr_map];
    _engr_map.clear();
    for (const [at, e] of engravings) refile_engr_at(e, ...shift(parseSquare(at)));
    if (level.mapdesc)
        level.mapdesc = Object.fromEntries(Object.entries(level.mapdesc)
            .map(([k, d]) => [String(shift(parseSquare(k))), d]));
    // Only a successful permutation repacks exclusions. A zone can split,
    // so build row runs per original zone, keeping overlaps and zone order.
    // Creation and save/load must preserve the supplied rectangles intact.
    game.exclusion_zones = (game.exclusion_zones ?? []).flatMap((z) =>
        row_runs(box_cells(z).map(shift)).map((run) => ({ ...z, ...run })));
    fix_wall_spines(1, 0, NH.COLNO - 1, NH.ROWNO - 1);
    Display.set_wall_state();
    vision_reset();
    // The final cls() pages a pending message even without animation
    // and erases any line left visible by Esc during the slide.
    await Display.docrt(true);
    return { ok: true };
}

// How far each rectangle has travelled after each frame: [[dx, dy] per
// rectangle] per frame, the last frame being the whole way.
function animationOffsets(moves, { animationStep, animationWeights }) {
    const sign = Math.sign, abs = Math.abs;
    if (animationWeights) {
        const totalWeight = animationWeights.reduce((sum, weight) => sum + weight, 0);
        let cumulativeWeight = 0;
        return animationWeights.map((weight) => {
            cumulativeWeight += weight;
            // Integer round-half-up of |d| * P_k / T (API.md Section 5 formula).
            return moves.map(move => move.map(d =>
                sign(d) * Math.floor((abs(d) * cumulativeWeight * 2 + totalWeight) / (2 * totalWeight))));
        });
    }
    const frames = Math.ceil(Math.max(0, ...moves.flat().map(abs)) / animationStep);
    return Array.from({ length: frames }, (unused, k) =>
        moves.map((move) => move.map((d) => sign(d) * Math.min(abs(d), (k + 1) * animationStep))));
}

const OPEN_GROUND = [Display.S_STONE_C, Display.S_ROOM_C, Display.S_DARKROOM_C, Display.S_CORR_C, Display.S_LITCORR_C];
export const chain = (first, next) => {
    const all = [];
    for (let node = first; node; node = node[next]) all.push(node);
    return all;
};
const cells = ({ x, y, width, height }) =>
    Array.from({ length: width * height }, (_, at) => [x + (at % width), y + Math.trunc(at / width)]);
function box_cells(bounds, prefix = '') {
    const x = bounds[prefix + 'lx'], y = bounds[prefix + 'ly'];
    return cells({ x, y, width: bounds[prefix + 'hx'] - x + 1, height: bounds[prefix + 'hy'] - y + 1 });
}
const add_xy = ([x, y], [dx, dy]) => [x + dx, y + dy];

function check_arguments(rectangles, order, options) {
    const valid = Array.isArray(rectangles) && rectangles.every((r) => exactKeys(r, 'height,width,x,y')
            && intRange(r.width, 1, NH.COLNO) && intRange(r.height, 1, NH.ROWNO) && NH.isok(r.x, r.y)
            && NH.isok(r.x + r.width - 1, r.y + r.height - 1)
            && r.width === rectangles[0].width && r.height === rectangles[0].height)
        && new Set(rectangles.flatMap((r) => cells(r).map(String))).size === rectangles.length * cells(rectangles[0]).length
        && Array.isArray(order) && order.slice().sort((a, b) => a - b).every((slot, at) => slot === at + 1)
        && order.length === rectangles.length
        && (exactKeys(options, 'animationStep') ? intRange(options.animationStep, 1, 79)
            : exactKeys(options, 'animationWeights') && Array.isArray(options.animationWeights)
                && intRange(options.animationWeights.length, 1, 80)
                && Array.from(options.animationWeights).every((weight) => intRange(weight, 1, 79)));
    if (!valid) throw new TypeError('api.map.permuteRectangles: bad rectangles, order or options');
}

const trapEndpoints = t => [t.launch, t.launch2, t.teledest].filter(end => end?.x > 0);

// The structures that must move as one: each as the list of its squares.
// Expand bounds here so the same split check covers boxes and linked entities.
function* structures() {
    const { level } = game;
    for (const room of level.rooms ?? [])
        if (room?.hx >= 0) yield ['split_room', box_cells(room)];
    for (const region of [game.updest, game.dndest]) {
        if (region?.lx) yield ['split_arrival', box_cells(region)];
        if (region?.nlx) yield ['split_arrival', box_cells(region, 'n')];
    }
    for (const trap of level.traps ?? []) {
        const ends = trapEndpoints(trap);
        if (ends.length) yield ['split_trap', [[trap.tx, trap.ty], ...ends.map((end) => [end.x, end.y])]];
        const joined = [0, 1, 2, 3, 4, 5, 6, 7].filter((dir) => NH.is_pit(trap.ttyp) && (trap.conjoined & (1 << dir)));
        if (joined.length) yield ['split_pit', [[trap.tx, trap.ty], ...joined.map((dir) => [trap.tx + NH.xdir[dir], trap.ty + NH.ydir[dir]])]];
    }
    for (const worm of chain(game.fmon, 'nmon'))
        if (worm.wormno) yield ['split_worm', [[worm.mx, worm.my], ...worm_tail_cells(worm).map((seg) => [seg.wx, seg.wy])]];
    for (let x = 1; x < NH.COLNO; x++) for (let y = 0; y < NH.ROWNO; y++) {
        const loc = level.at(x, y);
        if (NH.IS_DRAWBRIDGE(loc.typ))
            yield ['split_drawbridge', [[x, y], add_xy([x, y], PORTCULLIS[loc.drawbridgemask & NH.DB_DIR])]];
    }
}
// Where a drawbridge's portcullis stands, by the bridge's direction (DB_NORTH, DB_SOUTH, DB_EAST, DB_WEST).
const PORTCULLIS = [[0, -1], [0, 1], [1, 0], [-1, 0]];
// The displayed cell of a square, as show_glyph_cell() takes it back.
const displayed = ([x, y]) => {
    const loc = game.level.at(x, y);
    return { ch: loc.disp_ch, color: loc.disp_color, decgfx: loc.disp_decgfx, attr: loc.disp_attr, cls: loc.disp_cls,
        cmap: loc.disp_cmap, hero: x === game.u.ux && y === game.u.uy };
};
const open_ground = (cell) => cell.cls === Display.GLYPHCLS_CMAP && OPEN_GROUND.includes(cell.cmap);
const paint = ([x, y], cell) => Display.show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, cell.attr, cell.cls,
    false, null, null, null, cell.cmap, false, null, true);
const BLANK = { ch: ' ', cls: Display.GLYPHCLS_CMAP, cmap: Display.S_STONE_C };

// Show the slide.  An image is what a moving rectangle displays now; it is
// drawn unchanged at each step of the way, in the paint order API.md gives.
async function animateRectangles(rectangles, moves, offsets) {
    const drawable = ({ from, move }) => (move[0] || move[1]) && from.some(([x, y]) => game.level.at(x, y).typ !== NH.STONE);
    const images = rectangles.map((r, index) => ({
        index, from: cells(r), move: moves[index], drawn: [0, 0],
    })).filter(drawable);
    if (!images.length) {
        // No pre-animation flush. Leave the command's line for the final cls().
        Display.restore_command_topline();
        return;
    }
    // As display_nhwindow(WIN_MESSAGE, FALSE): a message still unseen is acknowledged first.
    if (game._pending_message || game._resultMessage) {
        await Display.flush_pending_messages();
        if (game._pending_message) await Display.force_more_pages(game._pending_message);
    }
    for (const image of images) {
        image.shown = image.from.map(displayed);
        image.hero = image.shown.some((c) => c.hero);
        image.still = !image.hero && image.shown.every(open_ground);
    }
    const footprint = new Set(images.flatMap((img) => img.from.map(String)));
    const landing = new Map(images.flatMap((img) => img.from.map((sq, k) => [String(add_xy(sq, img.move)), img.shown[k]])));
    const cover = (sq, cell) => {
        if (!NH.isok(...sq)) return;
        if (cell) paint(sq, cell);
        else {
            // Outside the original footprints, uncover remembered terrain
            // with its own landmark. A live redraw could expose an actor.
            game.level.mapdesc = descriptions;
            Display._show_remembered_glyph(...sq, game.level.at(...sq).remembered_glyph ?? { ch: ' ', cls: Display.GLYPHCLS_UNEXPLORED });
            game.level.mapdesc = undefined;
        }
    };
    const moving = images.filter((img) => !img.still).sort((a, b) => a.hero - b.hero);
    // Freeze landmarks and reflections into the source image. Applying the
    // destination's overlays as well would paint them onto a passing image.
    const descriptions = game.level.mapdesc;
    const reflections = game.ext.reflect;
    game.level.mapdesc = undefined;
    game.ext.reflect = {};
    try {
        for (const offset of offsets) {
            // 1. clear the moving images where they were drawn last
            for (const img of moving)
                for (const sq of img.from.map((from) => add_xy(from, img.drawn))) {
                    const key = String(sq), lands = landing.get(key);
                    cover(sq, !footprint.has(key) ? null : lands && open_ground(lands) ? lands : BLANK);
                }
            // 2. images of open ground stay visible at both ends of their move
            for (const img of images) if (img.still)
                for (const end of [[0, 0], img.move])
                    img.from.forEach((sq, k) => cover(add_xy(sq, end), img.shown[k]));
            // 3. the others at this frame's position: open ground first, the hero's image last
            for (const ground of [true, false])
                for (const img of moving) {
                    img.drawn = offset[img.index];
                    img.from.forEach((sq, k) => {
                        if (open_ground(img.shown[k]) === ground)
                            cover(add_xy(sq, img.drawn), img.shown[k]);
                    });
                }
            await Display.flush_screen(1);
            nh_delay_output();
        }
    } finally {
        game.level.mapdesc = descriptions;
        game.ext.reflect = reflections;
    }
}

// The squares of a moved exclusion zone as rectangles one row high: each
// row's runs of adjacent squares, rows top to bottom.
function row_runs(squares) {
    const runs = [];
    for (const [x, y] of squares.sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
        const last = runs.at(-1);
        if (last?.ly === y && last.hx === x - 1) last.hx = x;
        else runs.push({ lx: x, ly: y, hx: x, hy: y });
    }
    return runs;
}

