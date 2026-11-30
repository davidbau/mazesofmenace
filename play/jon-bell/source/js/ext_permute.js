// ext_permute.js — implements `api.map.permuteRectangles(rectangles, order, options)`
// (phase2/extensions/API.md Section 5, "Map Operations"): atomically permutes
// equal-sized disjoint map rectangles and everything on them, preceded by
// frame-by-frame sliding animation, with 0 turns and 0 RNG.
//
// Four-stage pipeline:
//   1. Argument validation (`check_arguments`): equal-sized, disjoint, in-bounds
//      `{ x, y, width, height }` rectangles; 1-based bijection `order` where
//      rectangle `i` moves to the slot of `rectangles[order[i] - 1]`; options
//      holding exactly one of `animationStep` (default 1) or `animationWeights`.
//   2. Atomic refusal check (`structures`): before mutating anything, checks
//      every indivisible structure (room, up/down arrival region, trap +
//      launch/teledest endpoints, conjoined pits, long worm, drawbridge +
//      portcullis) so every cell of a structure receives the same displacement
//      vector; otherwise returns `{ ok: false, reason }` untouched.
//   3. Sliding animation (`frame_offsets` + `animate`): captures displayed
//      cells of non-stone moving rectangles, settles unseen messages (`--More--`
//      matching wintty display_nhwindow(WIN_MESSAGE, FALSE)), and paints each
//      frame in 3 passes (clear old footprints -> still open-ground endpoints ->
//      moving open-ground then non-ground, hero's image last), flushing +
//      emitting one animation frame (`nh_delay_output()`) per step.
//   4. Atomic commit (`permute_rectangles`): disables vision (`vision_recalc(2)`),
//      lifts & lands `level.locations` and `level.levelObjects` (preserving
//      `lastseentyp` at the original map square), shifts floor/buried objects,
//      worm segments + monsters, hero (snapping `ux0`/`uy0` so no trail stays),
//      traps + deduplicated endpoints, stairs, doors, `MELT_ICE_AWAY` timers,
//      rooms/arrival regions, engravings, `level.mapdesc`, and `exclusion_zones`
//      (re-packed via `row_runs()`), then calls `fix_wall_spines()`,
//      `set_wall_state()`, `vision_reset()`, and `docrt()`.
//
// Undo / import: permutes only plain state inside `game` and `game.level`, so
// undo snapshots and Livesnap capture the result automatically.
import { game } from './gstate.js';
import { COLNO, ROWNO, STONE, isok, is_pit, IS_DRAWBRIDGE, DB_DIR, TIMER_LEVEL, MELT_ICE_AWAY,
    xdir, ydir } from './const.js';
import { worm_tail_cells, shift_worm_segs } from './worm.js';
import { show_glyph_cell, flush_screen, flush_pending_messages, force_more_pages, docrt, set_wall_state, GLYPHCLS_CMAP, S_STONE_C,
    S_ROOM_C, S_DARKROOM_C, S_CORR_C, S_LITCORR_C } from './display.js';
import { vision_recalc, vision_reset } from './vision.js';
import { fix_wall_spines } from './mkmaze.js';
import { nh_delay_output } from './animframes.js';
import { engr_at, rloc_engr } from './engrave.js';

const OPEN_GROUND = [S_STONE_C, S_ROOM_C, S_DARKROOM_C, S_CORR_C, S_LITCORR_C];
export const chain = (first, next) => { const all = []; for (let node = first; node; node = node[next]) all.push(node); return all; };
const cells = ({ x, y, width, height }) =>
    Array.from({ length: width * height }, (unused, at) => [x + (at % width), y + Math.trunc(at / width)]);

function check_arguments(rectangles, order, options) {
    const exact = (record, keys) => Object.keys(record ?? {}).sort().join() === keys;
    const integer = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
    const valid = Array.isArray(rectangles) && rectangles.every((r) => exact(r, 'height,width,x,y')
            && integer(r.width, 1, COLNO) && integer(r.height, 1, ROWNO) && isok(r.x, r.y)
            && isok(r.x + r.width - 1, r.y + r.height - 1)
            && r.width === rectangles[0].width && r.height === rectangles[0].height)
        && new Set(rectangles.flatMap((r) => cells(r).map(String))).size === rectangles.length * cells(rectangles[0]).length
        && Array.isArray(order) && order.slice().sort((a, b) => a - b).every((slot, at) => slot === at + 1)
        && order.length === rectangles.length
        && (exact(options, 'animationStep') ? integer(options.animationStep, 1, 79)
            : exact(options, 'animationWeights') && integer(options.animationWeights.length, 1, 80)
                && options.animationWeights.every((weight) => integer(weight, 1, 79)));
    if (!valid) throw new TypeError('api.map.permuteRectangles: bad rectangles, order or options');
}

// How far each rectangle has travelled after each frame: [[dx, dy] per
// rectangle] per frame, the last frame being the whole way.
function frame_offsets(moves, { animationStep, animationWeights }) {
    const sign = Math.sign, abs = Math.abs;
    if (animationWeights) {
        const total = animationWeights.reduce((sum, weight) => sum + weight, 0);
        let passed = 0;
        return animationWeights.map((weight) => {
            passed += weight;
            // Integer round-half-up of |d| * P_k / T (API.md Section 5 formula).
            return moves.map((move) => move.map((d) => sign(d) * Math.floor((abs(d) * passed * 2 + total) / (2 * total))));
        });
    }
    const frames = Math.ceil(Math.max(0, ...moves.flat().map(abs)) / animationStep);
    return Array.from({ length: frames }, (unused, k) =>
        moves.map((move) => move.map((d) => sign(d) * Math.min(abs(d), (k + 1) * animationStep))));
}

// The structures that must move as one: each as the list of its squares.
function* structures() {
    const { level } = game;
    for (const room of level.rooms ?? [])
        if (room?.hx >= 0) yield ['split_room', [[room.lx, room.ly], [room.hx, room.hy]]];
    for (const region of [game.updest, game.dndest])
        if (region?.lx) yield ['split_arrival', [[region.lx, region.ly], [region.hx, region.hy]]];
    for (const trap of level.traps ?? []) {
        const ends = [trap.launch, trap.launch2, trap.teledest].filter((end) => end?.x > 0);
        if (ends.length) yield ['split_trap', [[trap.tx, trap.ty], ...ends.map((end) => [end.x, end.y])]];
        const joined = [0, 1, 2, 3, 4, 5, 6, 7].filter((dir) => is_pit(trap.ttyp) && (trap.conjoined & (1 << dir)));
        if (joined.length) yield ['split_pit', [[trap.tx, trap.ty], ...joined.map((dir) => [trap.tx + xdir[dir], trap.ty + ydir[dir]])]];
    }
    for (const worm of chain(game.fmon, 'nmon'))
        if (worm.wormno) yield ['split_worm', [[worm.mx, worm.my], ...worm_tail_cells(worm).map((seg) => [seg.wx, seg.wy])]];
    for (let x = 1; x < COLNO; x++) for (let y = 0; y < ROWNO; y++) {
        const loc = level.at(x, y);
        if (IS_DRAWBRIDGE(loc.typ)) yield ['split_drawbridge', [[x, y], [x + PORTCULLIS[loc.drawbridgemask & DB_DIR][0], y + PORTCULLIS[loc.drawbridgemask & DB_DIR][1]]]];
    }
}
// Where a drawbridge's portcullis stands, by the bridge's direction (DB_NORTH, DB_SOUTH, DB_EAST, DB_WEST).
const PORTCULLIS = [[0, -1], [0, 1], [1, 0], [-1, 0]];
// A structure given as a list of squares; the others as the corners of a rectangle.
const LISTED = ['split_trap', 'split_pit', 'split_worm', 'split_drawbridge'];

// The displayed cell of a square, as show_glyph_cell() takes it back.
const displayed = ([x, y]) => {
    const loc = game.level.at(x, y);
    return { ch: loc.disp_ch, color: loc.disp_color, decgfx: loc.disp_decgfx, attr: loc.disp_attr, cls: loc.disp_cls,
        cmap: loc.disp_cmap, hero: x === game.u.ux && y === game.u.uy };
};
const open_ground = (cell) => cell.cls === GLYPHCLS_CMAP && OPEN_GROUND.includes(cell.cmap);
const paint = ([x, y], cell) => show_glyph_cell(x, y, cell.ch, cell.color, cell.decgfx, cell.attr, cell.cls,
    false, null, null, null, cell.cmap);
const BLANK = { ch: ' ', cls: GLYPHCLS_CMAP, cmap: S_STONE_C };

// Show the slide.  An image is what a moving rectangle displays now; it is
// drawn unchanged at each step of the way, in the paint order API.md gives.
async function animate(rectangles, moves, offsets) {
    const images = rectangles.map((rectangle, index) => ({ index, from: cells(rectangle), move: moves[index], drawn: [0, 0] }))
        .filter(({ from, move }) => (move[0] || move[1]) && from.some(([x, y]) => game.level.at(x, y).typ !== STONE));
    if (!images.length) return;
    // As display_nhwindow(WIN_MESSAGE, FALSE): a message still unseen is acknowledged first.
    if (game._pending_message || game._resultMessage) {
        await flush_pending_messages();
        if (game._pending_message) await force_more_pages(game._pending_message);
    }
    for (const image of images) {
        image.shown = image.from.map(displayed);
        image.hero = image.shown.some((cell) => cell.hero);
        image.still = !image.hero && image.shown.every(open_ground);
    }
    const at = ([x, y], [dx, dy]) => [x + dx, y + dy];
    const footprint = new Set(images.flatMap((image) => image.from.map(String)));
    const landing = new Map(images.flatMap((image) => image.from.map((square, k) => [String(at(square, image.move)), image.shown[k]])));
    const before = new Map();               // what squares outside the footprints showed
    const cover = (square, cell) => {
        if (!isok(...square)) return;
        if (!before.has(String(square))) before.set(String(square), displayed(square));
        paint(square, cell);
    };
    const moving = images.filter((image) => !image.still).sort((a, b) => a.hero - b.hero);
    // Hide mapdesc during frame painting: captured `shown` cells already hold
    // each square's landmark glyph/color, so show_glyph_cell() must not overlay
    // the destination square's old mapdesc on top of a passing image.
    const descriptions = game.level.mapdesc;
    game.level.mapdesc = undefined;
    for (const offset of offsets) {
        // 1. clear the moving images where they were drawn last
        for (const image of moving)
            for (const square of image.from.map((from) => at(from, image.drawn))) {
                const key = String(square), lands = landing.get(key);
                cover(square, !footprint.has(key) ? before.get(key) : lands && open_ground(lands) ? lands : BLANK);
            }
        // 2. images of open ground stay visible at both ends of their move
        for (const image of images.filter((candidate) => candidate.still))
            for (const end of [[0, 0], image.move])
                image.from.forEach((square, k) => cover(at(square, end), image.shown[k]));
        // 3. the others at this frame's position: open ground first, the hero's image last
        for (const ground of [true, false])
            for (const image of moving) {
                image.drawn = offset[image.index];
                image.from.forEach((square, k) => {
                    if (open_ground(image.shown[k]) === ground) cover(at(square, image.drawn), image.shown[k]);
                });
            }
        await flush_screen(1);
        nh_delay_output();
    }
    game.level.mapdesc = descriptions;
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

export async function permute_rectangles(rectangles, order, options = {}) {
    if (!Object.keys(options).length) options = { animationStep: 1 };
    check_arguments(rectangles, order, options);
    const { level, u } = game;
    const moves = rectangles.map((r, i) => [rectangles[order[i] - 1].x - r.x, rectangles[order[i] - 1].y - r.y]);
    const index = new Map(rectangles.flatMap((r, i) => cells(r).map((square) => [String(square), i])));
    const shift = ([x, y]) => { const move = moves[index.get(`${x},${y}`)] ?? [0, 0]; return [x + move[0], y + move[1]]; };
    for (const [reason, squares] of structures()) {
        const [x0, y0] = squares[0], [dx, dy] = shift(squares[0]);
        const area = LISTED.includes(reason) ? squares : cells({ x: x0, y: y0, width: squares[1][0] - x0 + 1, height: squares[1][1] - y0 + 1 });
        if (area.some((square) => String(shift(square)) !== String([square[0] + dx - x0, square[1] + dy - y0])))
            return { ok: false, reason };
    }
    await animate(rectangles, moves, frame_offsets(moves, options));
    vision_recalc(2);
    // Commit: everything that has a square moves through `shift`.
    const moved = [...index.keys()].map((key) => key.split(',').map(Number));
    const lift = (grid) => moved.map(([x, y]) => grid[x]?.[y]);
    // Remembered `lastseentyp` belongs to the map coordinate, not the sliding cell.
    const lastSeen = moved.map(([x, y]) => level.locations[x][y].lastseentyp);
    const land = (grid, lifted) => moved.forEach((square, k) => { const [x, y] = shift(square); (grid[x] ??= [])[y] = lifted[k]; });
    for (const grid of [level.locations, level.levelObjects]) land(grid, lift(grid));
    moved.forEach(([x, y], k) => { level.locations[x][y].lastseentyp = lastSeen[k]; });
    const relocate = (things, xKey, yKey) => {
        for (const thing of things) [thing[xKey], thing[yKey]] = shift([thing[xKey], thing[yKey]]);
    };
    relocate([...chain(game.fobj, 'nobj'), ...chain(level.buriedobjlist, 'nobj')], 'ox', 'oy');
    for (const worm of chain(game.fmon, 'nmon')) {
        const [x, y] = shift([worm.mx, worm.my]);
        if (worm.wormno) shift_worm_segs(worm, x - worm.mx, y - worm.my);
    }
    relocate(chain(game.fmon, 'nmon'), 'mx', 'my');
    const hero_moved = index.has(`${u.ux},${u.uy}`);
    relocate([u], 'ux', 'uy');
    if (hero_moved) [u.ux0, u.uy0] = [u.ux, u.uy];      // carried, not walked: no square behind
    relocate(level.traps ?? [], 'tx', 'ty');
    // Deduplicate trap endpoint objects via Set so aliased records shift once.
    relocate(new Set((level.traps ?? []).flatMap((trap) => [trap.launch, trap.launch2, trap.teledest]).filter((end) => end?.x > 0)), 'x', 'y');
    relocate(chain(game.stairs, 'next'), 'sx', 'sy');
    relocate(level.doors ?? [], 'x', 'y');
    for (const timer of chain(game.gt?.timer_base, 'next')) {
        if (timer.kind !== TIMER_LEVEL || timer.func_index !== MELT_ICE_AWAY) continue;
        // MELT_ICE_AWAY packs (x, y) into a_long as (x << 16) | y.
        const [x, y] = shift([timer.arg.a_long >> 16, timer.arg.a_long & 0xffff]);
        timer.arg.a_long = (x << 16) | y;
    }
    for (const area of [...(level.rooms ?? []).filter((room) => room?.hx >= 0), game.updest, game.dndest]) {
        if (!area?.lx) continue;
        [area.lx, area.ly] = shift([area.lx, area.ly]);
        [area.hx, area.hy] = shift([area.hx, area.hy]);
    }
    // Snapshot engravings before relocating so swapping rectangles cannot clobber each other.
    const engravings = moved.map((square) => engr_at(...square));
    engravings.forEach((engraving, k) => engraving && rloc_engr(engraving, ...shift(moved[k])));
    if (level.mapdesc)
        level.mapdesc = Object.fromEntries(Object.entries(level.mapdesc)
            .map(([key, description]) => [String(shift(key.split(',').map(Number))), description]));
    // A permutation can split an exclusion rectangle; shift every square and re-pack rows.
    game.exclusion_zones = (game.exclusion_zones ?? []).flatMap((zone) => row_runs(
        cells({ x: zone.lx, y: zone.ly, width: zone.hx - zone.lx + 1, height: zone.hy - zone.ly + 1 }).map(shift),
    ).map((run) => ({ ...zone, ...run })));
    fix_wall_spines(1, 0, COLNO - 1, ROWNO - 1);
    set_wall_state();
    vision_reset();
    await docrt();
    return { ok: true };
}
