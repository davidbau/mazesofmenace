// Private terminal continuation: visible glyphs, pending paint, overlays and native bytes.
import { NH, game } from './runtime.js';
import * as Display from './display.js';
import * as Vision from './vision.js';
import * as Glyphs from './glyphs.js';
import { assign_graphics } from './symbols.js';
import { reset_customsymbols } from './utf8map.js';
import { _engr_map } from './mklev.js';
import { align_shift_cache, mongen_order_state } from './makemon.js';
import { des_coder_state } from './sp_lev.js';
import { ledger_no } from './dungeon.js';
import {
    encode, int64, nativeText, monsterKey, mapSymbol, mapEntries, pick, definedFields, forEachCell, jsonEqual,
} from './livesnap_codecs.js';
import { glyph, drawnDescriptor } from './livesnap_map_glyphs.js';
import { MAP_WINDOW, DISPLAY_OPTIONS } from './livesnap_presentation.js';
import { resumableCommandWork } from './livesnap_command_context.js';

/** Match worn engraving text to its original bytes. Wear turns one byte at a time into ASCII. */
function alignWornText(text, original) {
    if (!text) return '';
    const { enc, dec } = nativeText;
    const char = String.fromCodePoint(text.codePointAt(0)), rest = text.slice(char.length);
    // One U+FFFD can stand for up to three bytes of a cut character.
    const choices = char === '\uFFFD'
        ? [1, 2, 3].map(length => original.slice(0, length))
        : [dec(char)];
    for (const bytes of choices) {
        const fits = [...bytes].every((byte, i) => {
            if (byte === original[i]) return true;
            if (original[i] > '\x7f') return byte === '?' || byte === ' ';
            return i < original.length && byte <= '\x7f';
        });
        if (!fits || String(enc(bytes)) !== char) continue;
        const tail = alignWornText(rest, original.slice(bytes.length));
        if (tail !== null) return bytes + tail;
    }
    return null;
}

export function restoreSplitText(parts) {
    const { player, history, hero, commandContext: { engraving: writing } } = parts.global, { name } = player;
    const { messages, pendingMessage, gameLog: [entry] } = history;
    const lines = [...messages, pendingMessage].filter(Boolean);
    const { enc, dec } = nativeText, { plname } = game, launch = enc(plname);
    const repair = (line, from, to) => { line.text = enc(dec(line.text).replace(from, () => to)); };
    if (String(launch) === name && dec(name) !== plname) {
        // Only the entry log and greeting identify copies of the launch name.
        player.name = launch;
        if (entry?.text.startsWith(name + ' the ')) repair(entry, dec(name), plname);
        for (const line of lines)
            if (line.move != null && line.text.includes(name + ', welcome ')) repair(line, dec(name), plname);
    }
    // An interrupted engraving can end inside a character whose remaining bytes are still to be written.
    const unfinished = parts[hero.level].entities.engravings[`engraving:${writing.position.join(':')}`];
    const written = dec(writing.text).slice(0, writing.nextCharacterIndex);
    const writtenText = String(enc(written));
    if (writtenText.endsWith('\uFFFD') && unfinished?.pristineText.endsWith(writtenText))
        unfinished.pristineText = enc(dec(unfinished.pristineText.slice(0, -writtenText.length)) + written);
    for (const engraving of Object.values(parts).flatMap(part =>
        Object.values(part.entities?.engravings ?? {}))) {
        const original = dec(engraving.pristineText);
        for (const [visible, recoverable] of [
            ['actualText', 'recoverableText'],
            ['rememberedText', 'recoverableRememberedText'],
        ]) {
            const text = engraving[visible];
            const stored = engraving[recoverable] ?? text;
            const bytes = text.includes('\uFFFD') ? alignWornText(stored, original) : null;
            if (bytes === null || String(enc(bytes)) !== stored) continue;
            // Only erased leading spaces separate the stored text from its visible suffix.
            const shown = bytes.slice(stored.length - text.length);
            if (engraving[recoverable] !== undefined) engraving[recoverable] = enc(bytes);
            engraving[visible] = enc(shown);
            for (const line of lines)
                if (line.text.includes('You read: "' + text + '"') || line.text.includes('You feel the words: "' + text + '"'))
                    repair(line, dec(text), shown);
        }
    }
}

export async function showStatusTime(shown) {
    const { moves } = game;
    await Display.bot();
    game.moves = shown;
    game.disp.time_botl = true;
    Display.timebot();
    game.moves = moves;
    game._timeBotlFrozenMoves = shown;
}

export function preserveNativeText(bundle) {
    // Native text codecs temporarily box strings so the tty sidecar can retain exact
    // pre-decoding bytes by bundle path; portable fields themselves remain Unicode.
    const nativeBytes = [];
    const unbox = (val, path = []) => {
        for (const key of Object.keys(val)) {
            const child = val[key];
            if (!child || typeof child !== 'object') continue;
            if (child instanceof String) {
                nativeBytes.push([[...path, key], child.bytes]);
                val[key] = String(child);
            } else unbox(child, [...path, key]);
        }
    };
    unbox(bundle);
    if (nativeBytes.length) bundle.parts.presentation.extensions[TTY_EXTENSION].nativeText = nativeBytes;
}
export function restoreNativeText(bundle, savedTty) {
    for (const [path, bytes] of savedTty?.nativeText ?? []) {
        const key = path.at(-1), owner = path.slice(0, -1).reduce((value, fieldKey) => value[fieldKey], bundle);
        owner[key] = Object.assign(new String(owner[key]), { bytes });
    }
}

function showGlyph(x, y, desc) {
    if (desc?.cls === 'mon') {
        Display.show_detected_monster_glyph(
            x, y, desc.pm, { female: desc.female, mtame: desc.kind === 'pet' }, desc.kind === 'detected',
        );
    } else if (desc?.cls === 'warning') Display.show_warning_glyph(x, y, desc.level);
    else if (desc) Display._show_remembered_glyph(x, y, desc);
    else Display.show_glyph_cell(x, y, ' ', undefined, false, 0, 'unexplored');
}

export function drawGlyph(x, y, loc, wire, ctx, buffered = false) {
    if (jsonEqual(wire, bufferedGlyph({ ...ctx, loc }))) return;
    const mndx = wire.species && monsterKey.dec(wire.species);
    if (wire.kind === 'swallow') {
        Display._show_swallow_sym(x, y, mapSymbol.dec(wire.symbol), mndx, mndx);
        return;
    }
    showGlyph(x, y, glyph.dec(wire, ctx));
    if (wire.kind === 'monster') {
        loc.disp_mon_kind = wire.presentation;
        if (buffered) loc.disp_mon_pm = mndx;
    }
}
const bufferedGlyph = ctx => drawnDescriptor(Display.displayed_glyph_descriptor(ctx.loc), ctx);
export const TTY_FIRST_X = 1;

const encodePrivateValue = value => JSON.parse(JSON.stringify(value, (_, entry) => {
    if (typeof entry === 'bigint') return { $big: String(entry) };
    if (entry instanceof Map) return { $map: [...entry] };
    if (entry instanceof Set) return { $set: [...entry] };
    return entry;
}));

export const TTY_EXTENSION = 'org.mazesofmenace.tty.v1';
export function presentationDocument(level, topline, history, ctx) {
    const vision = Vision.vision_debug_snapshot();
    const [alignmentMove, alignmentLevel] = align_shift_cache();
    const visionClear = [];
    const painted = (game._inMovemonMore ? game._paintedSnapshot : Display.capture_painted_frame())?.cells;
    const drawnGlyphs = [], buffer = [], backdrops = [];
    const standing = game._toplEmptyAfterSuppress ? null : game._msg_history?.at(-1);
    forEachCell(level.locations, 0, (loc, cellIndex, x, y) => {
        const clear = Number(vision.clear[y][x]);
        if (clear !== Number(!Vision.does_block(x, y))) visionClear.push([x, y, clear]);
        if (x < TTY_FIRST_X) return;
        const cell = { ...ctx, loc }, held = painted?.get(cellIndex);
        // An overlay can hide historical paint which neither glyph nor visible tty paint records.
        if (loc.disp_backdrop) backdrops.push([cellIndex, loc.disp_backdrop]);
        // A blank stone glyph still has an identity for look and travel, even though it paints no cell.
        const buffered = bufferedGlyph(cell);
        const visible = held ? drawnDescriptor(held.glyph, cell) : buffered;
        const erased = !held && painted && loc.disp_ch !== ' ';
        const drawn = erased ? { kind: 'unexplored' } : visible;
        // Equal glyphs can still have different paint: row_refresh can erase
        // a custom unexplored character while leaving it in the glyph buffer.
        // A remembered ghost can have no character even without a redraw cache.
        const needsBuffer = !jsonEqual(buffered, drawn)
            || (painted && loc.disp_ch != null
                && !jsonEqual(bufferPaint(loc), held ? cellPaint(held) : UNPAINTED_CELL));
        if (needsBuffer) buffer.push({
            x, y, glyph: buffered,
            paint: bufferPaint(loc),
            ...loc.disp_cls === 'mon' && loc.disp_mon_pm == null
                && { monster: [loc.disp_mon_kind, loc.disp_mon_female] },
        });
        if (!jsonEqual(drawn, glyph.enc(loc.remembered_glyph, cell)))
            drawnGlyphs.push({ x, y, glyph: drawn });
    });
    const { _botlPaintedMoves: paintedMoves, _glyphColorSlot: colorSlot } = game;
    const tty = mapEntries(PRIVATE_STATE, ([key, get]) => [key, get()]);
    if (colorSlot != null && colorSlot !== (game.gs.symset[1].name ? 1 : 0)) tty.colorSlot = colorSlot;
    if (game.gg.gmst_stored) tty.tutorialAlignment = [alignmentMove, alignmentLevel && `level:${ledger_no(alignmentLevel.dlevel)}`];
    if (visionClear.length) tty.visionClear = visionClear;
    if (NH.Is_airlevel(game.u.uz)) tty.visionPointers = { left: vision.left, right: vision.right };
    tty.screen = game._screen_output;
    if (game._topl_unfiled) tty.unfiled = true;
    if (ctx.checkpointDisplaced !== undefined) tty.checkpointDisplaced = ctx.checkpointDisplaced;
    if (game.iflags.prevmsg_window === 'c' && !game._msg_ring_imported
        && history.messages.length === game.iflags.msg_history)
        tty.comboLength = game._msg_history.length + (game._comboSkipped || 0);
    tty.fields = mapEntries(
        ttyFieldNames().filter(key => game[key] !== undefined && (key !== '_redrawClean' || game[key])),
        key => {
            const value = key === '_r1wipe' && game[key]
                ? { ...game[key], lvl: undefined }
                : game[key];
            return [key, shiftHistoryIndexes(key, value, -game._msg_history.length)];
        },
    );
    for (const [wire, prop, fields] of TTY_BOXES) tty[wire] = definedFields(game[prop], fields);
    tty.paint = [...painted ?? []].map(([cellIndex, cell]) => [cellIndex, ...cellPaint(cell)]);
    tty.buffer = buffer;
    if (backdrops.length) tty.backdrops = backdrops;
    if (ctx.moduleMemory.length) tty.moduleMemory = ctx.moduleMemory;
    if (game._topl_move != null && resumableCommandWork(game)) tty.pendingToplineMove = game._topl_move;
    if (game.ext?.transfer) tty.transferLanding = game.ext.transfer;
    return {
        format: 'nethack-livesnap-presentation-1', schemaVersion: 1, partId: 'presentation',
        terminal: { columns: COLNO, rows: TERMINAL_ROWS },
        messageWindow: {
            currentMessages: topline ? [topline] : [],
            requiresAcknowledgement: !!topline && (topline === standing || topline === game._recalledTopline),
            stagedMessages: history.pendingMessage ? [String(history.pendingMessage.text)] : [],
        },
        mapWindow: encode(MAP_WINDOW, game, ctx),
        displayOptions: encode(DISPLAY_OPTIONS, game, ctx),
        drawnGlyphs,
        statusTimeShown: game.flags.time && paintedMoves != null && paintedMoves !== game.moves ? int64.enc(paintedMoves) : null,
        // A glyph can still occupy nul_gbuf's literal blank, or have paint from an earlier
        // symset/colour option. Glyph identity alone cannot describe these tty cells.
        extensions: { [TTY_EXTENSION]: encodePrivateValue(tty) },
    };
}
// EOF defers wishes. The wizard-only options have no schema field, but our own reload keeps them.
const TTY_BOXES = [
    ['options', 'iflags', [
        '_blTerrain', 'terrain_typ', 'sounds', 'getloc_travelmode', 'term_gone', 'monpolycontrol',
        'mon_polycontrol', 'mon_telecontrol', 'menu_tab_sep', 'debug_hunger', 'debug_mongen',
        'bgcolors', 'wc_ascii_map', 'wc_tiled_map', 'wc2_guicolor', 'wc2_wraptext',
        'idlecheckpoint', 'debug_overwrite_stairs', 'sanity_check', 'trav_debug', 'wizmgender',
        'wizweight', 'invis_goldsym',
    ]],
    ['crash', 'gc', ['crash_name', 'crash_email', 'crash_urlmax']],
    ['gd', 'gd', ['domove_attempting']],
];

const { entries } = Object;
// These two caches index the port's unbounded history. Wire indices are
// relative to its end because importing retains only the configured ring.
function shiftHistoryIndexes(field, value, shift) {
    if (field === '_ckptToplHistoryLength') return value + shift;
    if (field === '_msg_semantics')
        return mapEntries(entries(value), ([index, text]) => [Number(index) + shift, text]);
    return value;
}

const decodePrivateValue = value => JSON.parse(JSON.stringify(value), (_, entry) => {
    if (entry?.$big) return BigInt(entry.$big);
    if (entry?.$map) return new Map(entry.$map);
    if (entry?.$set) return new Set(entry.$set);
    return entry;
});
const COLNO = 80, ROWNO = 21, TERMINAL_ROWS = 24, NO_COLOR = 8;
const bufferPaint = loc => [loc.disp_ch, loc.disp_color, loc.disp_decgfx, loc.disp_attr];
const cellPaint = cell => [cell.ch, cell.color, cell.dec, cell.attr];
const UNPAINTED_CELL = [' ', NO_COLOR, false, 0];
const PRIVATE_STATE = [
    ['statusFit', Display.status_fit_state],
    ['generator', des_coder_state],
    ['mongenOrder', mongen_order_state],
    ['staleVision', Vision.captureStaleVisionState, Vision.restoreStaleVisionState],
];
const TTY_FIELDS = [
    '_messageStarts', '_msg_semantics', '_ckptToplSlot', '_ckptToplHistoryLength', '_ckptToplMove',
    'bl_hilite_moves', '_goldLabelCache', '_hpbarPlain', '_hpbarTitleHl', '_ttyDismissMore',
    '_ttyClipY', '_ttyClipYmax', '_redrawClean', '_rawCursorFrozen', '_lastPaintedBotl',
    '_timeBotlFrozenMoves', '_st3', '_map_blanked', 'nhrect', 'n_rects', 'rect_cnt', 'nomovemsg',
    '_r1clean', '_getlin_hist', '_epyxPhys', '_r1wipe', '_dfr_pre_msg', '_dfr_post_msg',
];
const isStatusCacheField = key => key.startsWith('_botl')
    || key.startsWith('_status')
    || (key.startsWith('_bl') && key[3] >= 'A' && key[3] <= 'Z');
const ttyFieldNames = () => [...TTY_FIELDS, ...Object.keys(game).filter(isStatusCacheField)];

export function paintWithoutTerrainAnnouncements(paint) {
    game.program_state.in_docrt = true;
    try { paint(); }
    finally { game.program_state.in_docrt = false; }
}

export function restorePrivateTty(savedTty, history, historyLength, ctx) {
    const tty = decodePrivateValue(savedTty);
    const painted = Display.capture_painted_frame()?.cells;
    for (const [key, get, set = get] of PRIVATE_STATE)
        if (tty[key] !== undefined) set(tty[key]);
    if (tty.unfiled && history.pendingMessage) {
        game._topl_unfiled = game._msg_history.pop();
        game._msg_moves.pop();
        historyLength--;
    }
    if (tty.comboLength != null) {
        game._comboSkipped = tty.comboLength - historyLength;
        game._msg_ring_imported = false;
    }
    const restoreOrder = [
        [game, ttyFieldNames(), {}],
        [game, Object.keys(tty.fields), tty.fields],
        ...TTY_BOXES.map(([wire, prop, fields]) => [game[prop], fields, tty[wire] ?? {}]),
    ];
    for (const [target, fields, src] of restoreOrder) {
        for (const key of fields) {
            if (key in src) target[key] = shiftHistoryIndexes(key, src[key], historyLength);
            else delete target[key];
        }
    }
    game._r1clean ??= new Map(tty.r1clean ?? []);
    game._getlin_hist ??= new Set(tty.unwrappedMessages ?? []);
    if (tty.epyx) game._epyxPhys ??= new Map(tty.epyx);
    game.gd.domove_attempting ??= tty.runPrefix ?? 0;
    if (game._r1wipe) game._r1wipe.lvl = game.level;
    else game._r1wipe = null;
    if (game._lastFlushFrame) game._lastFlushFrame.botlSeq = game._botlPaintSeq;
    const bufferedPaint = new Map();
    paintWithoutTerrainAnnouncements(() => {
        for (const { x, y, glyph: wire, paint, monster } of tty.buffer) {
            const loc = game.level.locations[x][y];
            drawGlyph(x, y, loc, wire, ctx, !!painted);
            if (wire.kind === 'warning' && !monster) {
                loc.disp_cls = 'warning';
                loc.disp_is_warning = false;
            }
            if (monster) {
                loc.disp_mon_pm = null;
                [loc.disp_mon_kind, loc.disp_mon_female] = monster;
                if (paint) loc.disp_glyphmap_color = paint[1];
            }
            if (painted) bufferedPaint.set(y * COLNO + x, paint ?? bufferPaint(loc));
        }
    });
    const backdrops = new Map(tty.backdrops ?? []);
    const SKIP_PAINT_CHAR = '\x01', paint = new Map(tty.paint.map(([cellIndex, ...cell]) => [cellIndex, cell]));
    forEachCell(game.level.locations, TTY_FIRST_X, (loc, cellIndex) => {
        // Control glyphs keep their buffer identity and the physical paint beneath it.
        if (loc.disp_ch !== SKIP_PAINT_CHAR)
            applyPaint(loc, paint.get(cellIndex) ?? UNPAINTED_CELL);
        loc.disp_capture_cell = null;
        loc.disp_capture_cache = null;
        const buffered = bufferedPaint.get(cellIndex);
        // Retain physical descriptors, including erased blanks and dormant Rogue colours.
        const physical = game._epyxPhys?.get(cellIndex);
        const glyph = physical?.glyph;
        if (physical && loc.disp_ch !== SKIP_PAINT_CHAR) {
            loc.disp_capture_cell = physical;
            loc.disp_color = physical.color;
            if (!buffered) {
                if (glyph?.cls === 'obj') loc.disp_obj_mod_id = glyph.mod_id;
                if (glyph?.swallowSymbol !== undefined) loc.disp_swallow_sym = glyph.swallowSymbol;
            }
        }
        if (buffered) {
            if (physical) loc.disp_flushed_cell = physical;
            // A missing raw character is already blank; an artificial held cell would erase its metadata on menu close.
            const skipCapture = buffered[0] == null && !painted.has(cellIndex)
                && (!physical || (loc.disp_cls === 'mon' && glyph?.cls === 'mon'));
            if (skipCapture) loc.disp_capture_cell = null;
            else loc.disp_capture_cell = physical ?? {
                ...(painted.get(cellIndex) ?? { glyph: { cls: 'unexplored' } }),
                ch: loc.disp_ch, color: loc.disp_color, dec: loc.disp_decgfx, attr: loc.disp_attr,
            };
            applyPaint(loc, buffered);
        }
        if (backdrops.has(cellIndex)) loc.disp_backdrop = backdrops.get(cellIndex);
    }, Display.invalidate_map_row);
    // Restoring map paint invalidates the redraw cache; reinstall its boundary value last.
    game._redrawClean = tty.fields._redrawClean ?? false;
    return (game._screen_output = tty.screen);
}
function applyPaint(loc, paint) {
    [loc.disp_ch, loc.disp_color, loc.disp_decgfx, loc.disp_attr] = paint;
}

const { assign } = Object;

export async function redrawWithoutLearning(ctx, activeMons, colors, symbols, tty, restoreKnowledge) {
    const { visionClear = [], visionPointers, colorSlot } = tty ?? {};
    const { u, iflags } = game;
    // Redraw rebuilds visibility, but must not rewrite what the save says the hero has noticed.
    const noticed = (owners, ...fields) => owners.map(owner => [owner, pick(owner, fields)]);
    const saved = [
        ...noticed(activeMons, 'mspotted', 'meverseen'),
        ...noticed([...ctx.made.values()].filter(owner => 'o_id' in owner), 'dknown'),
        ...noticed([..._engr_map.values()], 'erevealed'),
        ...noticed([u], 'bc_felt'),
    ];
    // restore.c selects Rogue graphics; do.c's level-change check derives the gold fallback.
    assign_graphics(NH.Is_rogue_level(u.uz) ? 1 : 0);
    // Reapplying an unchanged set would erase its installed branch wall colors.
    if (symbols !== (iflags.customsymbols !== false)) reset_customsymbols();
    if (colors !== (iflags.customcolors !== false)) Glyphs.reset_customcolors();
    if (colorSlot === 0 || colorSlot === 1) {
        Glyphs.clear_all_glyphmap_colors();
        Glyphs.apply_customizations(colorSlot, 1);
    }
    Display.check_gold_symbol();
    Display.reglyph_darkroom();
    Vision.vision_reset();
    // Bubble movement can unblock a square still covered by a gas cloud.
    // Replay the incremental grid's exceptions before deriving visibility.
    for (const [x, y, clear] of visionClear) (clear ? Vision.unblock_point : Vision.block_point)(x, y);
    if (visionPointers) Vision.restoreVisionPointerState(visionPointers);
    await Display.docrt();
    for (const [owner, fields] of saved) assign(owner, fields);
    restoreKnowledge(ctx);
    // bot() declines while u.uhp is -1, but a hero polymorphed over a dead base form still shows the status.
    if (u.uhp === -1 && !tty?.screen.endsWith('\n')) {
        u.uhp = 1;
        await Display.bot();
        u.uhp = -1;
    }
}
