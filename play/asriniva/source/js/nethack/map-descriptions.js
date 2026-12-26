import { colornames } from '../ported/coloratt.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { snap } from './livesnap-extensions.js';
import { enums, inMap, levelId } from './livesnap-state.js';
import { terrainSymbols } from './livesnap-symbol-options.js';
import { glyphNumber } from './livesnap-glyph.js';

const MAP_COLUMNS = 80, MAP_ROWS = 21;
const MAX_DESCRIPTION_LENGTH = 160;
const squareIndex = (x, y) => MAP_COLUMNS * y + x;
export const ground = symbol => glyphNumber({kind: 'terrain', symbol});
const room = ground('floor of a room'), darkRoom = ground('dark part of a room');

// A description's glyph and color show only while the square displays its background.
export function shownLandmark(env, x, y, glyph, row) {
    if (!row) return null;
    const background = env.resolve('back_to_glyph')(x, y);
    return glyph === background || (glyph === darkRoom && background === room) ? row : null;
}

function landmarkStore(env) {
    env.landmarks ??= {
        levels: new Map(),
        draw: descriptionDrawing.bind(null, env),
        drawingPositions: new Uint8Array(MAP_COLUMNS * MAP_ROWS),
        symbolsShown: env.globals.gs.showsyms,
    };
    return env.landmarks;
}

// A checkpoint shares the directory. Copy an individual level only when editing it.
function writableLevels(landmarks) {
    if (landmarks.shared === landmarks.levels) landmarks.levels = new Map(landmarks.levels);
    return landmarks.levels;
}

// Match the names and aliases accepted by match_str2clr, without its numeric fallback.
const colorKey = name => name.toLowerCase().replace(/[ _-]/g, '');
const colors = new Map();
for (const {name, color} of colornames)
    if (name) colors.set(colorKey(name), enums.color.find(entry => entry.cToken === color));

export function namedMapColor(name) {
    if (typeof name === 'string' && /^[a-zA-Z _-]+$/.test(name)) return colors.get(colorKey(name));
}

const validText = text => typeof text === 'string' && text.length > 0
    && text.length <= MAX_DESCRIPTION_LENGTH && !/[\0\r\n]/.test(text);
const validGlyph = glyph => typeof glyph === 'string' && (/^[!-~]$/.test(glyph) || terrainSymbols.has(glyph));

export function validateDescription({text, glyph, color}) {
    if (!validText(text)) throw TypeError('Invalid map description text');
    if (glyph != null && !validGlyph(glyph))
        throw TypeError(typeof glyph === 'string' && glyph.startsWith('S_') ? 'Unknown map symbol ' + glyph : 'Invalid map glyph');
    if (color == null) return;
    const entry = namedMapColor(color);
    if (!entry) throw TypeError('Invalid map color ' + color);
    return entry;
}

// Returns whether the level's description at (x, y) changed. A null text with
// replace clears it.
function changeMapDescription(env, levelId, spec, replace, preserveColor) {
    const {x, y, text, glyph} = spec, landmarks = landmarkStore(env);
    let color = spec.color;
    if (!inMap(x, y)) throw TypeError('Invalid map-description position');
    const position = squareIndex(x, y);
    let level = landmarks.levels.get(levelId);
    const previous = level?.get(position);
    if (!replace && previous) throw TypeError('Duplicate map description');
    if (text === null && replace) {
        if (glyph != null || color != null) throw TypeError('Cleared map descriptions cannot have a glyph or color');
        if (!previous) return false;
    } else {
        const entry = validateDescription(spec);
        const sameColor = preserveColor ? previous?.color === (color ?? undefined)
            : namedMapColor(previous?.color) === entry;
        if (previous?.text === text && previous.glyph === (glyph ?? undefined) && sameColor) return false;
    }
    const levels = writableLevels(landmarks);
    if (!level || level === landmarks.shared?.get(levelId)) levels.set(levelId, level = new Map(level));
    if (text === null) return level.delete(position);
    // A superset across levels and undo branches avoids a level lookup for most cells.
    if (glyph != null || color != null) landmarks.drawingPositions[position] = 1;
    level.set(position, {position: [x, y], text, ...glyph != null && {glyph}, ...color != null && {color}});
    return true;
}

function dirtyDisplayedCell(env, x, y) {
    const globals = env.globals, state = globals.program_state;
    if (globals.gi.in_mklev || state.saving || state.restoring || state.done_hup) return;
    const cell = globals.gg.gbuf[y][x];
    if (!shownLandmark(env, x, y, cell.glyphinfo.glyph, true)) return;
    cell.gnew = 1;
    if (globals.gg.gbuf_start[y] > x) globals.gg.gbuf_start[y] = x;
    if (globals.gg.gbuf_stop[y] < x) globals.gg.gbuf_stop[y] = x;
}

export function setMapDescription(env, spec, {replace = false, refresh = false} = {}) {
    // A replacement without a repaint moves an existing row during a permutation.
    const changed = changeMapDescription(env, levelId(env), spec, replace, replace && !refresh);
    if (changed && refresh) {
        env.invoke('newsym', spec.x, spec.y);
        // The logical glyph is unchanged when only the landmark glyph or color changed.
        dirtyDisplayedCell(env, spec.x, spec.y);
    }
    return changed;
}

export function getMapDescription(env, x, y) {
    if (inMap(x, y)) return env.landmarks?.levels.get(levelId(env))?.get(squareIndex(x, y));
}

export function captureMapDescriptions(env) {
    const saved = env.landmarks;
    const levels = saved?.levels;
    if (saved) saved.shared = levels;
    return () => {
        if (saved) saved.levels = saved.shared = levels;
        env.landmarks = saved;
    };
}

export function forgetMapDescriptions(env, levelId) {
    const landmarks = env.landmarks;
    if (landmarks?.levels.has(levelId)) writableLevels(landmarks).delete(levelId);
}

// LiveSnap rows for one level, ordered by row and then column.
export function readMapDescriptions(env, levelId) {
    const rows = env.landmarks?.levels.get(levelId);
    if (!rows?.size) return;
    // Edits replace whole rows. Only the ordering array is private to each save.
    const descriptions = [...rows.values()].sort(({position: a}, {position: b}) => a[1] - b[1] || a[0] - b[0]);
    return {[snap.descriptions]: {descriptions}};
}

export function installMapDescriptions(env, parts) {
    for (const part of parts) {
        const data = part.extensions?.[snap.descriptions];
        if (!data) continue;
        forgetMapDescriptions(env, part.levelId);
        for (const {position: [x, y], ...row} of data.descriptions)
            changeMapDescription(env, part.levelId, {x, y, ...row}, false, true);
    }
}

// The character and color that override the native glyph at (x, y), if any.
function descriptionDrawing(env, x, y, glyphInfo) {
    const frame = env.extensionFrameLandmarks, position = squareIndex(x, y);
    const animated = frame?.has(position);
    const landmarks = env.landmarks;
    if (!landmarks || (!animated && !landmarks.drawingPositions[position])) return;
    const row = animated ? frame.get(position) : getMapDescription(env, x, y);
    if (!row || (!row.glyph && !row.color)) return;
    if (!animated) {
        const glyph = typeof glyphInfo === 'number' ? env.memory.view.getInt32(glyphInfo, true) : glyphInfo.glyph;
        if (!shownLandmark(env, x, y, glyph, row)) return;
    }
    const drawing = {};
    // A named map symbol also carries its cmap index for encoded glyph text.
    if (row.glyph?.length === 1) drawing.ch = row.glyph.charCodeAt(0);
    else if (row.glyph) {
        const symbol = terrainSymbols.get(row.glyph);
        drawing.symbol = symbol;
        drawing.ch = landmarks.symbolsShown[symbol];
        if (env.globals.gs.symset[env.globals.gc.currentgraphics].handling === layouts.wintty.H_UTF8) {
            const glyph = env.invoke('fn_cmap_to_glyph', symbol);
            const entry = env.requireGlobal('glyphmap') + glyph * env.ctypes.size('struct glyph_map_entry');
            const unicode = env.transport.pointer(entry + layouts.wintty.offset_struct_glyph_map_entry_u);
            const utf8 = unicode && env.transport.pointer(unicode + layouts.wintty.offset_struct_unicode_representation_utf8str);
            if (utf8) drawing.utf8 = utf8;
        }
    }
    if (row.color) drawing.color = namedMapColor(row.color).cIndex;
    return drawing;
}
