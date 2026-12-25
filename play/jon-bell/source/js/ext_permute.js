// api.map.permuteRectangles maps source i to the one-based slot order[i].
// Bad arguments throw. A valid permutation can still split a structure,
// so check each displacement before painting anything or changing the map.
//
// Animation slides frozen images of the displayed cells while the engine
// still sees the old world. Only after the last frame do we move the grids,
// translate linked entities and coordinate indexes, then rebuild vision.
// This keeps overlapping paths independent of the final occupancy and
// leaves Undo and Livesnap with an ordinary, fully relocated level.

import { NH, game, listNodes, intRange, exactKeys, distinct } from './runtime.js';
import * as Worm from './worm.js';
import * as Display from './display.js';
import * as Vision from './vision.js';
import { fix_wall_spines } from './mkmaze.js';
import { _engr_map, refile_engr_at } from './mklev.js';

// The structures that must move as one: each as the list of its squares.
// Expand bounds here so the same split check covers boxes and linked entities.
function* structures() {
    const { level } = game;
    for (const room of level.rooms ?? [])
        if (room?.hx >= 0) yield ['split_room', squaresWithin(room)];
    for (const region of [game.updest, game.dndest]) {
        if (region?.lx) yield ['split_arrival', squaresWithin(region)];
        if (region?.nlx) yield ['split_arrival', squaresWithin(region, EXCLUSION_PREFIX)];
    }
    for (const trap of level.traps ?? []) {
        const trapSquare = [trap.tx, trap.ty];
        yield ['split_trap', [trapSquare, ...trapEndpoints(trap).map(end => [end.x, end.y])]];
        const joined = [0, 1, 2, 3, 4, 5, 6, 7].filter(dir => NH.is_pit(trap.ttyp) && (trap.conjoined & (1 << dir)));
        yield ['split_pit', [trapSquare, ...joined.map(dir => add_xy(trapSquare, [NH.xdir[dir], NH.ydir[dir]]))]];
    }
    for (const worm of listNodes(game.fmon, 'nmon'))
        if (worm.wormno) yield ['split_worm', [[worm.mx, worm.my], ...Worm.worm_tail_cells(worm).map((seg) => [seg.wx, seg.wy])]];
    for (let x = 1; x < NH.COLNO; x++) for (let y = 0; y < NH.ROWNO; y++) {
        const loc = level.at(x, y);
        if (NH.IS_DRAWBRIDGE(loc.typ))
            yield ['split_drawbridge', [[x, y], add_xy([x, y], PORTCULLIS_OFFSET[loc.drawbridgemask & NH.DB_DIR])]];
    }
}

export async function permute_rectangles(rectangles, order, options = {}) {
    if (!Object.keys(options).length) options = { animationStep: 1 };
    check_arguments(rectangles, order, options);
    const { level, u } = game;
    const moves = rectangles.map(({ x, y }, i) => {
        const target = rectangles[order[i] - 1];
        return [target.x - x, target.y - y];
    });
    const moveByCell = new Map(rectangles.flatMap((r, i) => squaresOf(r).map(sq => [String(sq), moves[i]])));
    const moveOf = sq => moveByCell.get(String(sq)) ?? [0, 0];
    const shift = sq => add_xy(sq, moveOf(sq));
    // Different rectangles can carry parts of one structure by the same displacement.
    for (const [reason, squares] of structures()) {
        if (new Set(squares.map(sq => String(moveOf(sq)))).size > 1)
            return { ok: false, reason };
    }
    await animateRectangles(rectangles, moves, animationOffsets(moves, options));
    Vision.vision_recalc(2);
    // Read the entire source grid first. Writing one square at a time
    // would overwrite a later source in the same cycle.
    const moved = rectangles.flatMap(squaresOf);
    // Remembered `lastseentyp` belongs to the map coordinate, not the sliding cell.
    const lastSeen = moved.map(([x, y]) => level.locations[x][y].lastseentyp);
    for (const grid of [level.locations, level.levelObjects]) {
        const lifted = moved.map(([x, y]) => grid[x]?.[y]);
        moved.forEach((sq, i) => {
            const [x, y] = shift(sq);
            (grid[x] ??= [])[y] = lifted[i];
        });
    }
    moved.forEach(([x, y], i) => { level.locations[x][y].lastseentyp = lastSeen[i]; });
    const relocate = (things, xKey = 'x', yKey = 'y') => {
        for (const thing of things) [thing[xKey], thing[yKey]] = shift([thing[xKey], thing[yKey]]);
    };
    relocate([...listNodes(game.fobj, 'nobj'), ...listNodes(level.buriedobjlist, 'nobj')], 'ox', 'oy');
    const mons = listNodes(game.fmon, 'nmon'), traps = level.traps ?? [];
    for (const worm of mons)
        if (worm.wormno) Worm.shift_worm_segs(worm, ...moveOf([worm.mx, worm.my]));
    relocate(mons, 'mx', 'my');
    const carriesHero = moveByCell.has(`${u.ux},${u.uy}`);
    relocate([u], 'ux', 'uy');
    if (carriesHero) [u.ux0, u.uy0] = [u.ux, u.uy];      // carried, not walked: no square behind
    relocate(traps, 'tx', 'ty');
    // Deduplicate trap endpoint objects via Set so aliased records shift once.
    relocate(new Set(traps.flatMap(trapEndpoints)));
    relocate(listNodes(game.stairs, 'next'), 'sx', 'sy');
    relocate(level.doors ?? []);
    for (const timer of listNodes(game.gt?.timer_base, 'next')) {
        if (timer.kind !== NH.TIMER_LEVEL || timer.func_index !== NH.MELT_ICE_AWAY) continue;
        // MELT_ICE_AWAY packs (x, y) into a_long as (x << 16) | y.
        const [x, y] = shift([timer.arg.a_long >> 16, timer.arg.a_long & 0xffff]);
        timer.arg.a_long = (x << 16) | y;
    }
    for (const area of [...(level.rooms ?? []).filter((r) => r?.hx >= 0), game.updest, game.dndest]) {
        if (!area?.lx) continue;
        for (const prefix of area.nlx ? ['', EXCLUSION_PREFIX] : ['']) {
            relocate([area], prefix + 'lx', prefix + 'ly');
            relocate([area], prefix + 'hx', prefix + 'hy');
        }
    }
    // Re-key the whole engraving chain in its original order, without random relocation
    // or overwriting another engraving while swapping its square.
    const parseSquare = key => key.split(',').map(Number);
    const engravings = [..._engr_map];
    _engr_map.clear();
    for (const [key, engr] of engravings) refile_engr_at(engr, ...shift(parseSquare(key)));
    if (level.mapdesc)
        level.mapdesc = Object.fromEntries(Object.entries(level.mapdesc)
            .map(([key, desc]) => [String(shift(parseSquare(key))), desc]));
    // Only a successful permutation repacks exclusions. A zone can split,
    // so build row runs per original zone, keeping overlaps and zone order.
    // Creation and save/load must preserve the supplied rectangles intact.
    game.exclusion_zones = (game.exclusion_zones ?? []).flatMap(zone =>
        oneRowRuns(squaresWithin(zone).map(shift)).map(run => ({ ...zone, ...run })));
    fix_wall_spines(1, 0, NH.COLNO - 1, NH.ROWNO - 1);
    Display.set_wall_state();
    Vision.vision_reset();
    // The final cls() pages a pending message even without animation
    // and erases any line left visible by Esc during the slide.
    await Display.docrt(true);
    return { ok: true };
}

// How far each rectangle has travelled after each frame: [[dx, dy] per
// rectangle] per frame, the last frame being the whole way.
function animationOffsets(moves, { animationStep, animationWeights }) {
    const offsetsAfter = travelled => moves.map(move => move.map(d => Math.sign(d) * travelled(Math.abs(d))));
    if (animationWeights) {
        const totalWeight = animationWeights.reduce((sum, weight) => sum + weight, 0);
        let elapsedWeight = 0;
        return animationWeights.map(weight => {
            elapsedWeight += weight;
            // Rounds half up, as API.md Section 5 asks.
            return offsetsAfter(distance => Math.round(distance * elapsedWeight / totalWeight));
        });
    }
    const farthest = Math.max(0, ...moves.flat().map(Math.abs));
    return Array.from({ length: Math.ceil(farthest / animationStep) }, (_, frame) =>
        offsetsAfter(distance => Math.min(distance, (frame + 1) * animationStep)));
}

const OPEN_GROUND = [Display.S_STONE_C, Display.S_ROOM_C, Display.S_DARKROOM_C, Display.S_CORR_C, Display.S_LITCORR_C];
const squaresOf = ({ x, y, width, height }) =>
    Array.from({ length: width * height }, (_, i) => [x + (i % width), y + Math.trunc(i / width)]);
// An arrival region's nlx, nly, nhx, nhy bound the part of it where nothing arrives.
const EXCLUSION_PREFIX = 'n';
function squaresWithin(bounds, prefix = '') {
    const x = bounds[prefix + 'lx'], y = bounds[prefix + 'ly'];
    return squaresOf({ x, y, width: bounds[prefix + 'hx'] - x + 1, height: bounds[prefix + 'hy'] - y + 1 });
}
const add_xy = ([x, y], [dx, dy]) => [x + dx, y + dy];

function check_arguments(rectangles, order, options) {
    const validRectangles = Array.isArray(rectangles) && rectangles.length > 0
        && rectangles.every(r => exactKeys(r, 'height,width,x,y')
            && intRange(r.width, 1, NH.COLNO) && intRange(r.height, 1, NH.ROWNO)
            && intRange(r.x, 1, NH.COLNO - 1) && intRange(r.y, 0, NH.ROWNO - 1)
            && NH.isok(r.x + r.width - 1, r.y + r.height - 1)
            && r.width === rectangles[0].width && r.height === rectangles[0].height)
        && distinct(rectangles.flatMap(squaresOf).map(String));
    const validOrder = Array.isArray(order) && order.length === rectangles?.length
        && order.toSorted((a, b) => a - b).every((slot, i) => slot === i + 1);
    const { animationStep, animationWeights } = options;
    const validAnimation = exactKeys(options, 'animationStep') ? intRange(animationStep, 1, 79)
        : exactKeys(options, 'animationWeights') && Array.isArray(animationWeights) && intRange(animationWeights.length, 1, 80)
            && Array.from(animationWeights).every(weight => intRange(weight, 1, 79));
    if (!validRectangles || !validOrder || !validAnimation)
        throw new TypeError('api.map.permuteRectangles: bad rectangles, order or options');
}

const trapEndpoints = t => [t.launch, t.launch2, t.teledest].filter(end => end?.x > 0);

// Where a drawbridge's portcullis stands, by the bridge's direction (DB_NORTH, DB_SOUTH, DB_EAST, DB_WEST).
const PORTCULLIS_OFFSET = [[0, -1], [0, 1], [1, 0], [-1, 0]];
const open_ground = cell => cell.disp_cls === Display.GLYPHCLS_CMAP && OPEN_GROUND.includes(cell.disp_cmap);
const paint = ([x, y], cell) => Display.show_glyph_cell(x, y, cell.disp_ch, cell.disp_color, cell.disp_decgfx,
    cell.disp_attr, cell.disp_cls, false, null, null, null, cell.disp_cmap, false, null, true);
const BLANK = { disp_ch: ' ', disp_cls: Display.GLYPHCLS_CMAP, disp_cmap: Display.S_STONE_C };

// Show the slide.  An image is what a moving rectangle displays now; it is
// drawn unchanged at each step of the way, in the paint order API.md gives.
async function animateRectangles(rectangles, moves, offsets) {
    const images = rectangles.map((r, index) => ({
        index, squares: squaresOf(r), move: moves[index], drawnAt: [0, 0],
    })).filter(({ squares, move }) => (move[0] || move[1]) && squares.some(([x, y]) => game.level.at(x, y).typ !== NH.STONE));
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
        image.cells = image.squares.map(([x, y]) => ({ ...game.level.at(x, y) }));
        image.showsHero = image.squares.some(([x, y]) => NH.u_at(x, y));
        image.isOpenGround = !image.showsHero && image.cells.every(open_ground);
    }
    const sources = new Set(images.flatMap(({ squares }) => squares.map(String)));
    const finalCells = new Map(images.flatMap(({ squares, move, cells }) =>
        squares.map((sq, i) => [String(add_xy(sq, move)), cells[i]])));
    const showRemembered = sq => {
        // Uncover remembered terrain with its own landmark.
        // A live redraw could expose an actor.
        game.level.mapdesc = descriptions;
        Display._show_remembered_glyph(...sq, game.level.at(...sq).remembered_glyph ?? { ch: ' ', cls: Display.GLYPHCLS_UNEXPLORED });
        game.level.mapdesc = undefined;
    };
    const openGround = images.filter(image => image.isOpenGround);
    const moving = images.filter(image => !image.isOpenGround).sort((a, b) => a.showsHero - b.showsHero);
    // Freeze landmarks and reflections into the source image. Applying the
    // destination's overlays as well would paint them onto a passing image.
    const descriptions = game.level.mapdesc;
    const reflections = game.ext.reflect;
    game.level.mapdesc = undefined;
    game.ext.reflect = {};
    try {
        for (const offset of offsets) {
            // 1. clear the moving images where they were drawn last
            for (const { squares, drawnAt } of moving)
                for (const sq of squares.map(source => add_xy(source, drawnAt))) {
                    const key = String(sq), finalCell = finalCells.get(key);
                    if (!sources.has(key)) showRemembered(sq);
                    else paint(sq, finalCell && open_ground(finalCell) ? finalCell : BLANK);
                }
            // 2. images of open ground stay visible at both ends of their move
            for (const { squares, move, cells } of openGround)
                for (const end of [[0, 0], move])
                    squares.forEach((sq, i) => paint(add_xy(sq, end), cells[i]));
            // 3. the others at this frame's position: open ground first, the hero's image last
            for (const image of moving) image.drawnAt = offset[image.index];
            for (const ground of [true, false])
                for (const { squares, cells, drawnAt } of moving)
                    squares.forEach((sq, i) => {
                        if (open_ground(cells[i]) === ground) paint(add_xy(sq, drawnAt), cells[i]);
                    });
            await Display.flush_screen(1);
            Display.nh_delay_output();
        }
    } finally {
        game.level.mapdesc = descriptions;
        game.ext.reflect = reflections;
    }
}

// The squares of a moved exclusion zone as rectangles one row high: each
// row's runs of adjacent squares, rows top to bottom.
function oneRowRuns(squares) {
    const runs = [];
    for (const [x, y] of squares.sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
        const last = runs.at(-1);
        if (last?.ly === y && last.hx === x - 1) last.hx = x;
        else runs.push({ lx: x, ly: y, hx: x, hy: y });
    }
    return runs;
}

