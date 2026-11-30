// phase2/extensions/API.md:1998-2061. Validate, animate, then move native owners.
import { game } from './gstate.js';
import { mapPoint } from './extension-map.js';
import { get_wall_for_db } from './dbridge.js';
import { fix_wall_spines } from './mklev.js';
import { vision_recalc, vision_reset } from './vision.js';
import { set_wall_state, docrt, flush_screen, display_nhwindow_message,
    displayed_glyph_image, remembered_glyph_image, stone_glyph_image,
    show_glyph_image } from './display.js';
import { cmap_names as CM } from './drawing_data.js';
import { STONE, COLNO, ROWNO, ROLLING_BOULDER_TRAP, TELEP_TRAP,
    PIT, SPIKED_PIT, IS_DRAWBRIDGE, MELT_ICE_AWAY, xdir, ydir } from './const.js';

const inside = (r, x, y) => x >= r.x && x < r.x + r.width
    && y >= r.y && y < r.y + r.height;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const openGround = image => image.disp_glyph?.kind === 'cmap'
    && [CM.S_stone, CM.S_room, CM.S_darkroom, CM.S_corr, CM.S_litcorr]
        .includes(image.disp_glyph.cmap);

function argumentsForPermutation(rectangles, order, options) {
    if (!Array.isArray(rectangles) || !rectangles.length || !Array.isArray(order)
        || order.length !== rectangles.length || new Set(order).size !== order.length
        || !Array.from(order).every(n => Number.isInteger(n) && n >= 1 && n <= order.length))
        throw new TypeError('rectangles and order must describe a nonempty permutation');
    const rects = rectangles.map(r => {
        if (!r || Object.keys(r).sort().join(',') !== 'height,width,x,y'
            || !Object.values(r).every(Number.isInteger) || r.width < 1 || r.height < 1)
            throw new TypeError('each rectangle must have integer x, y, width and height');
        mapPoint(r.x, r.y); mapPoint(r.x + r.width - 1, r.y + r.height - 1);
        return { ...r };
    });
    for (const [i, r] of rects.entries()) {
        if (r.width !== rects[0].width || r.height !== rects[0].height)
            throw new TypeError('rectangles must have equal dimensions');
        for (const s of rects.slice(0, i))
            if (r.x < s.x + s.width && s.x < r.x + r.width
                && r.y < s.y + s.height && s.y < r.y + r.height)
                throw new TypeError('rectangles must be disjoint');
    }
    if (!options || typeof options !== 'object' || Array.isArray(options))
        throw new TypeError('invalid animation options');
    const keys = Object.keys(options);
    if (keys.length > 1 || keys.some(k => k !== 'animationStep' && k !== 'animationWeights'))
        throw new TypeError('choose animationStep or animationWeights');
    const integer = n => Number.isInteger(n) && n >= 1 && n <= 79;
    const weights = options.animationWeights;
    if (keys[0] === 'animationWeights') {
        if (!Array.isArray(weights) || !weights.length || weights.length > 80
            || !Array.from(weights).every(integer)) throw new TypeError('invalid animation weights');
    } else if (!integer(keys.length ? options.animationStep : 1))
        throw new TypeError('invalid animation step');
    return { rects, destinations: order.map(n => rects[n - 1]),
        weights: weights?.slice(), step: options.animationStep ?? 1 };
}

// Every entry in this plan is computed before any native owner is changed.
function planPermutation(rects, destinations) {
    const delta = (x, y) => {
        const i = rects.findIndex(r => inside(r, x, y));
        return i < 0 ? [0, 0] : [destinations[i].x - rects[i].x,
            destinations[i].y - rects[i].y];
    };
    const translate = (x, y) => { const [dx, dy] = delta(x, y); return [x + dx, y + dy]; };
    const writes = new Map(), replacements = [];
    const write = (object, fields) => {
        if (object) writes.set(object, { ...writes.get(object), ...fields });
    };
    const point = (object, x = 'x', y = 'y') => {
        if (!object || !Number.isInteger(object[x]) || !Number.isInteger(object[y])
            || object[x] < 1 || object[x] >= COLNO || object[y] < 0 || object[y] >= ROWNO) return;
        const [xx, yy] = translate(object[x], object[y]);
        write(object, { [x]: xx, [y]: yy });
    };
    const bounds = (object, keys = ['lx', 'ly', 'hx', 'hy']) => {
        if (!object) return true;
        const [lx, ly, hx, hy] = keys.map(k => object[k]);
        // Native empty and unspecified bounds are not actual map rectangles.
        if (lx === undefined || hx < lx || hy < ly || (!lx && !ly && !hx && !hy)) return true;
        const d = delta(lx, ly);
        for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++)
            if (!same(d, delta(x, y))) return false;
        write(object, { [keys[0]]: lx + d[0], [keys[1]]: ly + d[1],
            [keys[2]]: hx + d[0], [keys[3]]: hy + d[1] });
        return true;
    };
    const level = game.level;
    const rooms = new Set([...(level.rooms ?? []), ...(level.subrooms ?? [])]);
    for (const room of rooms) for (const sub of room.sbrooms ?? []) rooms.add(sub);
    for (const room of rooms) if (!bounds(room)) return { reason: 'split_room' };
    for (const arrival of [game.updest, game.dndest])
        if (!bounds(arrival) || !bounds(arrival, ['nlx', 'nly', 'nhx', 'nhy']))
            return { reason: 'split_arrival' };
    for (const region of game.lregions ?? [])
        for (const area of [region.inarea, region.delarea])
            if (!bounds(area, ['x1', 'y1', 'x2', 'y2'])) return { reason: 'split_arrival' };

    // src/sp_lev.c:648-703,947-979. Role anchors belong to their home level,
    // including the ones retained by a monster temporarily migrating away.
    const sameLevel = lev => lev?.dnum === game.u.uz.dnum && lev.dlevel === game.u.uz.dlevel;
    const anchors = (mon, migrating = false) => {
        const priest = mon.epri ?? mon.mextra?.epri, shop = mon.eshk ?? mon.mextra?.eshk;
        const guard = mon.mextra?.egd;
        if (mon.ispriest && (!migrating || sameLevel(priest?.shrlevel))) point(priest?.shrpos);
        if (mon.isshk && (!migrating || sameLevel(shop?.shoplevel))) {
            point(shop?.shk); point(shop?.shd);
        }
        if (mon.isgd && guard && (!migrating || sameLevel(guard.gdlevel))) {
            point(guard, 'gdx', 'gdy'); point(guard, 'ogx', 'ogy');
            for (let i = guard.fcbeg; i < guard.fcend; i++) point(guard.fakecorr[i], 'fx', 'fy');
        }
    };
    for (const mon of level.monsters) {
        const d = delta(mon.mx, mon.my);
        if (mon.wormno) for (let s = game.worms?.wtails[mon.wormno]; s; s = s.nseg) {
            if (s.wx && !same(d, delta(s.wx, s.wy))) return { reason: 'split_worm' };
            point(s, 'wx', 'wy');
        }
        point(mon, 'mx', 'my'); point(mon.mgoal); anchors(mon);
    }
    for (const mon of game.migrating_mons ?? []) anchors(mon, true);
    for (const trap of level.traps) {
        const d = delta(trap.tx, trap.ty);
        if (trap.ttyp === ROLLING_BOULDER_TRAP) {
            const a = trap.launch, b = trap.launch2;
            if (a && b) {
                const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
                for (let i = 0; i <= n; i++)
                    if (!same(d, delta(a.x + i * Math.sign(b.x - a.x),
                        a.y + i * Math.sign(b.y - a.y)))) return { reason: 'split_trap' };
            }
            point(a); point(b);
        } else if (trap.ttyp === TELEP_TRAP) point(trap.teledest ?? trap.launch);
        if (trap.ttyp === PIT || trap.ttyp === SPIKED_PIT)
            for (let i = 0; i < 8; i++)
                if ((trap.conjoined & (1 << i))
                    && !same(d, delta(trap.tx + xdir[i], trap.ty + ydir[i])))
                    return { reason: 'split_pit' };
        point(trap, 'tx', 'ty');
    }
    for (let x = 1; x < COLNO; x++) for (let y = 0; y < ROWNO; y++)
        if (IS_DRAWBRIDGE(level.at(x, y).typ)) {
            const wall = { x, y }; get_wall_for_db(wall);
            if (!same(delta(x, y), delta(wall.x, wall.y))) return { reason: 'split_drawbridge' };
        }

    // Grid heads move as grids. Never rebuild pile order or re-place detached monsters.
    const grid = original => new Map([...(original ?? [])].map(([key, value]) => {
        const [x, y] = key.split(',').map(Number); return [translate(x, y).join(','), value];
    }));
    const objAt = grid(level.objAt), monAt = grid(level.monAt);
    for (const obj of [...level.objects, ...(level.buriedobjs ?? [])]) point(obj, 'ox', 'oy');
    for (let stair = game.stairs; stair; stair = stair.next) point(stair, 'sx', 'sy');
    point(level.upstair); point(level.dnstair);
    for (const door of level.doors) point(door);
    for (const engraving of level.lev_engr ?? []) point(engraving);
    for (const entry of level.mapDescriptions ?? []) {
        const [x, y] = translate(...entry.position); write(entry, { position: [x, y] });
    }
    for (const timer of game.timer_base ?? []) if (timer.func_index === MELT_ICE_AWAY) {
        const [x, y] = translate((timer.arg >>> 16) & 0xffff, timer.arg & 0xffff);
        write(timer, { arg: (x << 16) | y });
    }
    point(game.u, 'ux', 'uy');
    if (!same(delta(game.u.ux, game.u.uy), [0, 0])) {
        const [x, y] = translate(game.u.ux, game.u.uy); write(game.u, { ux0: x, uy0: y });
    }
    point(game.iflags?.travelcc); point(game.context?.digging?.pos);

    // An exclusion is a set of squares, not an indivisible arrival rectangle.
    // Preserve unchanged records; partition a cut zone into exact row runs.
    const zones = [];
    for (const zone of game.exclusion_zones ?? []) {
        const cells = new Set(); let changed = false;
        for (let y = zone.ly; y <= zone.hy; y++) for (let x = zone.lx; x <= zone.hx; x++) {
            const [xx, yy] = translate(x, y); cells.add(`${xx},${yy}`);
            if (xx < zone.lx || xx > zone.hx || yy < zone.ly || yy > zone.hy) changed = true;
        }
        if (!changed) { zones.push(zone); continue; }
        const pieces = [];
        for (let y = 0; y < ROWNO; y++) for (let x = 1; x < COLNO; x++) {
            if (!cells.has(`${x},${y}`)) continue;
            const lx = x; while (x + 1 < COLNO && cells.has(`${x + 1},${y}`)) x++;
            const above = pieces.find(r => r.lx === lx && r.hx === x && r.hy === y - 1);
            if (above) above.hy = y;
            else pieces.push({ ...zone, lx, ly: y, hx: x, hy: y });
        }
        zones.push(...pieces);
    }
    if (game.exclusion_zones) replacements.push(() => { game.exclusion_zones = zones; });
    const terrain = rects.map(r => Array.from({ length: r.height }, (_, y) =>
        Array.from({ length: r.width }, (_, x) => level.at(r.x + x, r.y + y))));
    return { commit() {
        for (const [i, r] of destinations.entries())
            for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++)
                level.locations[r.x + x][r.y + y] = terrain[i][y][x];
        for (const [object, fields] of writes) Object.assign(object, fields);
        // state/FIELDS.md:442. Descriptions are saved in row-major order.
        level.mapDescriptions?.sort((a, b) => a.position[1] - b.position[1]
            || a.position[0] - b.position[0]);
        level.objAt = objAt; level.monAt = monAt;
        for (const replace of replacements) replace();
    } };
}

async function animate(rects, destinations, weights, step) {
    const images = [];
    for (const [i, r] of rects.entries()) {
        const to = destinations[i], dx = to.x - r.x, dy = to.y - r.y;
        if (!dx && !dy) continue;
        const pixels = []; let solid = true;
        for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) {
            if (game.level.at(r.x + x, r.y + y).typ !== STONE) solid = false;
            pixels.push({ x, y, image: displayed_glyph_image(r.x + x, r.y + y) });
        }
        if (!solid) images.push({ r, to, dx, dy, pixels,
            hero: inside(r, game.u.ux, game.u.uy),
            ground: pixels.every(p => openGround(p.image)), previous: [0, 0] });
    }
    if (!images.length) return;
    const stone = stone_glyph_image(), memory = new Map(), landing = new Map(), footprints = new Set();
    for (let y = 0; y < ROWNO; y++) for (let x = 1; x < COLNO; x++)
        memory.set(`${x},${y}`, remembered_glyph_image(x, y));
    for (const im of images) for (const p of im.pixels) {
        footprints.add(`${im.r.x + p.x},${im.r.y + p.y}`);
        landing.set(`${im.to.x + p.x},${im.to.y + p.y}`, openGround(p.image) ? p.image : stone);
    }
    const count = weights?.length ?? Math.max(...images.map(im =>
        Math.ceil(Math.max(Math.abs(im.dx), Math.abs(im.dy)) / step)));
    const total = weights?.reduce((a, b) => a + b, 0); let progress = 0;
    await display_nhwindow_message();
    const host = game.extensionHost, drawing = host?.drawingPermutation;
    if (host) host.drawingPermutation = true;
    try {
        for (let frame = 0; frame < count; frame++) {
            progress += weights?.[frame] ?? 0;
            for (const im of images) for (const p of im.pixels) {
                const x = im.r.x + im.previous[0] + p.x, y = im.r.y + im.previous[1] + p.y;
                const key = `${x},${y}`;
                show_glyph_image(x, y, footprints.has(key) ? landing.get(key) ?? stone : memory.get(key));
            }
            for (const im of images) if (im.ground && !im.hero)
                for (const p of im.pixels) {
                    show_glyph_image(im.r.x + p.x, im.r.y + p.y, p.image);
                    show_glyph_image(im.to.x + p.x, im.to.y + p.y, p.image);
                }
            for (const im of images) im.previous = [im.dx, im.dy].map(d => Math.sign(d)
                * (weights ? Math.floor((Math.abs(d) * progress * 2 + total) / (2 * total))
                    : Math.min(Math.abs(d), (frame + 1) * step)));
            for (const ground of [true, false]) for (const hero of [false, true])
                for (const im of images) if (!(im.ground && !im.hero) && im.hero === hero)
                    for (const p of im.pixels) if (openGround(p.image) === ground)
                        show_glyph_image(im.r.x + im.previous[0] + p.x,
                            im.r.y + im.previous[1] + p.y, p.image);
            await flush_screen(1);
            if (game.animationFrame) await game.animationFrame();
        }
    } finally {
        if (host) {
            if (drawing === undefined) delete host.drawingPermutation;
            else host.drawingPermutation = drawing;
        }
    }
}

export async function permuteRectangles(rectangles, order, options = {}) {
    const { rects, destinations, weights, step } = argumentsForPermutation(rectangles, order, options);
    const plan = planPermutation(rects, destinations);
    if (plan.reason) return { ok: false, reason: plan.reason };
    await animate(rects, destinations, weights, step);
    vision_recalc(2);
    plan.commit();
    fix_wall_spines(1, 0, COLNO - 1, ROWNO - 1);
    set_wall_state();
    vision_reset();
    await docrt();
    return { ok: true };
}
