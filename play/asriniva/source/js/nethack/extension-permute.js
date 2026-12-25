import { levelDoors, roomIndices } from './livesnap-level.js';
import { closed } from './extension-loader.js';
import { enumKey, enumIndex, inMap, distinct, writeList } from './livesnap-state.js';
import { getMapDescription, setMapDescription, ground, shownLandmark } from './map-descriptions.js';

const MAP_COLUMNS = 80, MAP_ROWS = 21;
const MAX_ANIMATION_WEIGHTS = 80;
const DRAWBRIDGE_DIRECTION_MASK = 3;
// DB_NORTH, DB_SOUTH, DB_EAST, DB_WEST
const drawbridgeDirections = [[0,-1],[0,1],[1,0],[-1,0]];
const stone = ground('solid stone');
const openGround = new Set(['solid stone','floor of a room','dark corridor','lit corridor','dark part of a room'].map(ground));
const validSpan = span => Number.isInteger(span) && span >= 1 && span <= MAP_COLUMNS - 1;
const failure = reason => ({ok: false, reason});

function validatePermutation(rectangles, order) {
    if (!Array.isArray(rectangles) || !rectangles.length) throw TypeError('Invalid rectangle permutation');
    const validOrder = Array.isArray(order) && order.length === rectangles.length && distinct(order)
        && [...order].every(position => Number.isInteger(position) && position >= 1 && position <= order.length);
    if (!validOrder) throw TypeError('Invalid rectangle permutation');
}

// Index the rectangle covering each square; this also proves the rectangles are disjoint.
function indexRectangles(rectangles, order) {
    const {width, height} = rectangles[0];
    const positions = [], images = [];
    for (const [index, rect] of rectangles.entries()) {
        if (!closed(rect, ['x','y','width','height'])) throw TypeError('Invalid map rectangle');
        const sameSize = rect.width === width && rect.height === height;
        const fitsMap = rect.x + width <= MAP_COLUMNS && rect.y + height <= MAP_ROWS;
        if (!sameSize || !inMap(rect.x, rect.y) || !validSpan(width) || !validSpan(height) || !fitsMap)
            throw TypeError('Invalid map rectangle');
        const image = {x: rect.x, y: rect.y, dx: 0, dy: 0, cells: [], destination: order[index] - 1};
        images.push(image);
        for (let x = rect.x; x < rect.x + width; x++) {
            for (let y = rect.y; y < rect.y + height; y++) {
                const column = positions[x] ??= [];
                if (column[y] != null) throw TypeError('Overlapping map rectangles');
                column[y] = image;
            }
        }
    }
    return {width, height, images, imageAt: (x, y) => positions[x]?.[y]};
}

function readAnimationOptions(options) {
    if (!closed(options, [], ['animationWeights','animationStep'])) throw TypeError('Invalid map animation');
    const {animationWeights: weights, animationStep: step = 1} = options;
    const hasWeights = Object.hasOwn(options, 'animationWeights');
    const invalidWeights = hasWeights && (Object.hasOwn(options, 'animationStep') || !Array.isArray(weights)
        || !weights.length || weights.length > MAX_ANIMATION_WEIGHTS || ![...weights].every(validSpan));
    if (!validSpan(step) || invalidWeights) throw TypeError('Invalid map animation');
    return {weights, step};
}

export function permuteRectangles(env, rectangles, order, options = {}) {
    validatePermutation(rectangles, order);
    const {width, height, images, imageAt} = indexRectangles(rectangles, order);
    const {weights, step} = readAnimationOptions(options);
    const globals = env.globals, views = env.views, call = env.invoke;
    const level = globals.svl.level, u = globals.u;
    const squareBytes = env.ctypes.size('struct rm');
    // Only moving rectangles contribute frames or overwrite map cells.
    const moving = images.filter((image, index) => image.destination !== index);
    const heroImage = imageAt(u.ux, u.uy);
    for (const image of moving) {
        const destination = images[image.destination];
        image.dx = destination.x - image.x;
        image.dy = destination.y - image.y;
        for (let y = image.y; y < image.y + height; y++) {
            for (let x = image.x; x < image.x + width; x++) {
                const square = level.locations[x][y];
                const glyph = call('glyph_at', x, y);
                const landmark = getMapDescription(env, x, y);
                image.cells.push({
                    x, y,
                    bytes: env.memory.HEAPU8.slice(square.address, square.address + squareBytes),
                    objects: level.objects[x][y],
                    monster: level.monsters[x][y],
                    terrain: square.typ,
                    glyph,
                    landmark,
                    shown: shownLandmark(env, x, y, glyph, landmark),
                });
            }
        }
    }
    const shift = (x, y) => {
        const image = imageAt(x, y);
        return image ? [x + image.dx, y + image.dy] : [x, y];
    };
    const moveCoordinates = (record, xField, yField) => {
        [record[xField], record[yField]] = shift(record[xField], record[yField]);
    };

    // Each check below refuses the permutation before anything changes.
    const boundFields = ['lx','ly','hx','hy'];
    const shiftedSquares = (rect, prefix = '') => {
        const [lx, ly, hx, hy] = boundFields.map(field => rect[prefix + field]);
        const squares = [];
        for (let x = lx; x <= hx; x++)
            for (let y = ly; y <= hy; y++) squares.push(shift(x, y));
        return squares;
    };
    const plannedBoundUpdates = [];
    // A room or arrival region must still be one rectangle after the move.
    function planShiftedArea(rect, prefix = '') {
        if (!rect[prefix + 'lx'] && !rect[prefix + 'hx']) return true;
        const squares = shiftedSquares(rect, prefix);
        const xs = squares.map(square => square[0]), ys = squares.map(square => square[1]);
        const edges = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const area = (edges[2] - edges[0] + 1) * (edges[3] - edges[1] + 1);
        if (area !== squares.length) return false;
        plannedBoundUpdates.push(() => boundFields.forEach((field, i) => { rect[prefix + field] = edges[i]; }));
        return true;
    }
    for (const index of roomIndices(globals))
        if (!planShiftedArea(globals.svr.rooms[index])) return failure('split_room');
    for (const region of [globals.svu.updest, globals.svd.dndest])
        if (!planShiftedArea(region) || !planShiftedArea(region, 'n')) return failure('split_arrival');

    const wormMoves = [];
    for (let mon = level.monlist; mon; mon = mon.nmon) {
        if (!mon.wormno) continue;
        const connected = env.withWormSegments(worms => {
            let previous;
            for (let segment = worms.wtails[mon.wormno]; segment; segment = segment.nseg) {
                if (!segment.wx) continue;
                const [x, y] = shift(segment.wx, segment.wy);
                if (previous && Math.max(Math.abs(x - previous[0]), Math.abs(y - previous[1])) > 1) return false;
                if (x !== segment.wx || y !== segment.wy) wormMoves.push([segment.address, x, y]);
                previous = [x, y];
            }
            return true;
        });
        if (!connected) return failure('split_worm');
    }

    for (let trap = globals.gf.ftrap; trap; trap = trap.ntrap) {
        const {tx, ty} = trap;
        const [newX, newY] = shift(tx, ty);
        const staysWithTrap = (x, y) => {
            const [shiftedX, shiftedY] = shift(x, y);
            return shiftedX - newX === x - tx && shiftedY - newY === y - ty;
        };
        const type = enumKey('trap', trap.ttyp);
        if (type === 'rolling boulder trap') {
            for (const end of [trap.launch, trap.vl.v_launch2])
                if (!staysWithTrap(end.x, end.y)) return failure('split_trap');
        } else if ((type === 'pit' || type === 'spiked pit') && trap.vl.v_conjoined) {
            const xdir = env.requireGlobal('xdir'), ydir = env.requireGlobal('ydir');
            for (let dir = 0; dir < 8; dir++) {
                if (!(trap.vl.v_conjoined & (1 << dir))) continue;
                const x = tx + env.memory.view.getInt8(xdir + dir);
                const y = ty + env.memory.view.getInt8(ydir + dir);
                if (!staysWithTrap(x, y)) return failure('split_pit');
            }
        }
    }

    const bridgeUp = enumIndex('terrain','drawbridge up'), bridgeDown = enumIndex('terrain','drawbridge down');
    const bridgeWall = enumIndex('terrain','drawbridge wall'), door = enumIndex('terrain','door');
    for (const image of moving) {
        for (const cell of image.cells) {
            const {x, y} = cell;
            const isBridge = cell.terrain === bridgeUp || cell.terrain === bridgeDown;
            if (!isBridge && cell.terrain !== bridgeWall && cell.terrain !== door) continue;
            const dir = isBridge ? level.locations[x][y].flags & DRAWBRIDGE_DIRECTION_MASK
                : call('is_drawbridge_wall', x, y);
            if (dir < 0) continue;
            // A bridge and its portcullis wall must move together.
            const [dx, dy] = drawbridgeDirections[dir];
            const sign = isBridge ? 1 : -1;
            const partnerX = x + sign * dx, partnerY = y + sign * dy;
            const [shiftedX, shiftedY] = shift(partnerX, partnerY);
            if (shiftedX - partnerX !== image.dx || shiftedY - partnerY !== image.dy) return failure('split_drawbridge');
        }
    }

    const exclusionRuns = [];
    for (let zone = globals.sve.exclusion_zones; zone; zone = zone.next) {
        // Keep each zone in list order, splitting its destination into horizontal runs.
        let run;
        const rowMajor = shiftedSquares(zone).sort(([ax, ay], [bx, by]) => ay - by || ax - bx);
        for (const [x, y] of rowMajor) {
            if (run && run.ly === y && x === run.hx + 1) run.hx = x;
            else exclusionRuns.push(run = {zonetype: zone.zonetype, lx: x, hx: x, ly: y, hy: y});
        }
    }

    const visibleImages = moving.filter(image => image.cells.some(cell => cell.terrain !== 0));
    if (visibleImages.length) animateSlide(env, {visibleImages, images, heroImage, imageAt, width, weights, step});

    call('vision_recalc', 2);
    for (const image of moving) {
        for (const cell of image.cells) {
            const x = cell.x + image.dx, y = cell.y + image.dy;
            env.memory.HEAPU8.set(cell.bytes, level.locations[x][y].address);
            level.objects[x][y] = cell.objects;
            level.monsters[x][y] = cell.monster;
            const {text = null, glyph, color} = cell.landmark ?? {};
            setMapDescription(env, {x, y, text, glyph, color}, {replace: true});
        }
    }
    if (wormMoves.length) env.withWormSegments(worms => {
        for (const [address, x, y] of wormMoves) Object.assign(worms.segment(address), {wx: x, wy: y});
    });
    for (const applyBounds of plannedBoundUpdates) applyBounds();
    if (exclusionRuns.length) {
        call('free_exclusions');
        globals.sve.exclusion_zones = writeList(views, 'struct exclusion_zone', exclusionRuns, (zone, row) => Object.assign(zone, row));
    }
    for (let obj = level.objlist; obj; obj = obj.nobj) moveCoordinates(obj, 'ox', 'oy');
    for (let obj = level.buriedobjlist; obj; obj = obj.nobj) moveCoordinates(obj, 'ox', 'oy');
    for (let mon = level.monlist; mon; mon = mon.nmon) moveCoordinates(mon, 'mx', 'my');
    for (let trap = globals.gf.ftrap; trap; trap = trap.ntrap) {
        moveCoordinates(trap, 'tx', 'ty');
        const type = enumKey('trap', trap.ttyp);
        if (type === 'teleportation trap' || type === 'rolling boulder trap') moveCoordinates(trap.launch, 'x', 'y');
        if (type === 'rolling boulder trap') moveCoordinates(trap.vl.v_launch2, 'x', 'y');
    }
    for (let stairs = globals.gs.stairs; stairs; stairs = stairs.next) moveCoordinates(stairs, 'sx', 'sy');
    const firstEngraving = views.record('struct engr', env.transport.pointer(env.requireGlobal('head_engr')));
    for (let engraving = firstEngraving; engraving; engraving = engraving.nxt_engr)
        moveCoordinates(engraving, 'engr_x', 'engr_y');
    for (const doorRecord of levelDoors(env)) moveCoordinates(doorRecord, 'x', 'y');
    for (let timer = globals.gt.timer_base; timer; timer = timer.next) {
        if (enumKey('timerKind', timer.kind) !== 'level') continue;
        // Level timers pack their square as (x << 16) | y.
        const packed = timer.arg.a_long;
        const [x, y] = shift(Number(packed >> 16n), Number(packed & 65535n));
        timer.arg.a_long = (BigInt(x) << 16n) | BigInt(y);
    }
    const [heroX, heroY] = shift(u.ux, u.uy);
    if (heroX !== u.ux || heroY !== u.uy) {
        call('u_on_newpos', heroX, heroY);
        u.ux0 = heroX;
        u.uy0 = heroY;
    }
    call('fix_wall_spines', 1, 0, MAP_COLUMNS - 1, MAP_ROWS - 1);
    call('set_wall_state');
    call('vision_reset');
    call('docrt');
    return {ok: true};
}

// Slide the moving rectangles in frames: weighted steps when animationWeights is
// given, else animationStep columns per frame. Open ground stays underfoot while
// the remaining images, the hero's last, slide over it.
function animateSlide(env, {visibleImages, images, heroImage, imageAt, width, weights, step}) {
    const call = env.invoke, level = env.globals.svl.level;
    call('tty_display_nhwindow', env.memory.view.getInt32(env.requireGlobal('WIN_MESSAGE'), true), 0);
    const longestMove = Math.max(...visibleImages.map(image => Math.max(Math.abs(image.dx), Math.abs(image.dy))));
    const frameCount = weights?.length ?? Math.ceil(longestMove / step);
    const totalWeight = weights?.reduce((sum, weight) => sum + weight, 0);
    const paint = (x, y, glyph, landmark) => {
        if (!inMap(x, y)) return;
        env.extensionFrameLandmarks.set(y * MAP_COLUMNS + x, landmark ?? null);
        call('show_glyph', x, y, glyph);
    };
    // Each moving footprint has exactly one destination and at most one visible arrival.
    for (const image of visibleImages) {
        image.visible = true;
        images[image.destination].landing = image.cells;
    }
    const groundImages = new Set(visibleImages.filter(image =>
        image !== heroImage && image.cells.every(cell => openGround.has(cell.glyph))));
    const foreground = visibleImages.filter(image => !groundImages.has(image))
        .sort((a, b) => (a === heroImage) - (b === heroImage));
    let previous = visibleImages.flatMap(image => image.cells.map(cell => [cell.x, cell.y]));
    let cumulativeWeight = 0;
    try {
        env.extensionFrameLandmarks = new Map();
        for (let frame = 1; frame <= frameCount; frame++) {
            if (weights) cumulativeWeight += weights[frame - 1];
            const offset = distance => {
                const travelled = weights
                    ? Math.floor((2 * Math.abs(distance) * cumulativeWeight + totalWeight) / (2 * totalWeight))
                    : Math.min(Math.abs(distance), frame * step);
                return Math.sign(distance) * travelled;
            };
            // Erase the previous frame: uncovered squares show what lands there, or stone.
            for (const [x, y] of previous) {
                const source = imageAt(x, y);
                if (source?.visible) {
                    const landing = source.landing?.[(y - source.y) * width + x - source.x];
                    if (landing && openGround.has(landing.glyph)) paint(x, y, landing.glyph, landing.shown);
                    else paint(x, y, stone, null);
                } else if (inMap(x, y)) {
                    const glyph = level.locations[x][y].glyph;
                    paint(x, y, glyph, shownLandmark(env, x, y, glyph, getMapDescription(env, x, y)));
                }
            }
            previous = [];
            const drawImage = (image, dx, dy, openGroundPass) => {
                for (const cell of image.cells) {
                    if (openGroundPass !== undefined && openGround.has(cell.glyph) !== openGroundPass) continue;
                    const x = cell.x + dx, y = cell.y + dy;
                    paint(x, y, cell.glyph, cell.shown);
                    previous.push([x, y]);
                }
            };
            for (const image of groundImages) {
                drawImage(image, 0, 0);
                drawImage(image, image.dx, image.dy);
            }
            for (const openGroundPass of [true, false])
                for (const image of foreground) drawImage(image, offset(image.dx), offset(image.dy), openGroundPass);
            call('flush_screen', 1);
            call('tty_delay_output');
        }
    } finally {
        delete env.extensionFrameLandmarks;
    }
}
