// FIELDS.md PresentationDocument. Options, map buffers and visible messages
// are native state; HistoryState alone owns the logical pending message.
import { game } from './gstate.js';
import { Hallucination } from './youprop.js';
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText } from './livesnap_native.js';
import { projectRememberedGlyph, projectGlyphNumber, captureGlyphNumber, captureRememberedGlyph } from './livesnap_glyph.js';
import { loadsyms, SYM_CONTROL, SYM_MAX, SYM_OFF_X, SYM_BOULDER,
    PRIMARYSET, ROGUESET, gs_symset, gs_showsyms, go_ov_primary_syms, go_ov_rogue_syms,
    project_symbol_set, project_symbol_tables, install_symbol_sets } from './symbols.js';
import { canonical_glyph_name, canonical_glyph_number, gs_sym_customizations,
    maybe_shuffle_customizations } from './glyphs.js';
import { collect_config_errors } from './options.js';
import { clr2colorname, attr2attrname, match_str2clr, match_str2attr, rgbstr_to_int32 } from './coloratt.js';
import { regex_init, regex_compile, regex_error_desc } from './posixregex.js';
import { condtests, project_status_hilites, capture_status_hilites, install_status_time_shown,
    bot_via_windowport, status_initialize } from './botl.js';
import { adjust_menu_promptstyle, new_status_window } from './tty/wintty.js';
import { addtopl } from './tty/topl.js';
import { stored_glyph_image, show_glyph_image, paint_saved_glyphs, glyphmap,
    map_description_style, update_darkroom_symbol, reconstructed_glyph, reconstructed_reflection,
    restore_underwater_view, restore_swallowed_view } from './display.js';
import { cmap_names as S } from './drawing_data.js';
import { COLNO, ROWNO, BL_TIME, GLYPH_SWALLOW_OFF, GLYPH_MON_FEM_OFF, GLYPH_MON_MALE_OFF,
    GLYPH_UNEXPLORED_OFF, custom_ureps, custom_nhcolor, NH_BASIC_COLOR,
    TOPLINE_EMPTY, TOPLINE_NEED_MORE, TOPLINE_NON_EMPTY,
    MG_PET, MG_OBJPILE, MG_FEMALE, MG_DETECT, MG_BW_LAVA, MG_BW_ICE, MG_BW_SINK, MG_BW_ENGR } from './const.js';
import { NO_COLOR, ATR_INVERSE as TERM_INVERSE } from './terminal.js';

const displayBooleans = {
    useColor: ['flags', 'color', true], useInverse: ['flags', 'use_inverse', true],
    customColors: ['iflags', 'customcolors', true], customSymbols: ['iflags', 'customsymbols', true],
    hitPointBar: ['flags', 'hitpointbar', false], persistentInventory: ['iflags', 'perm_invent', false],
    menuOverlay: ['iflags', 'menu_overlay', true], useMenuColor: ['iflags', 'menucolors', false],
    topScoresWindow: ['flags', 'toptenwin', false],
};
const mapBooleans = { highlightPets: ['flags', 'hilite_pet', false],
    highlightObjectPiles: ['flags', 'hilite_pile', false], useLocationMenus: ['iflags', 'whatis_menu', false],
    skipSimilarTerrain: ['iflags', 'whatis_moveskip', false] };
const coordinates = { none: 'n', map: 'm', compass: 'c', 'full compass': 'f', screen: 's' };
const filters = ['none', 'view', 'area'];
const modes = { none: 0, 'all except gold': 1, 'full including gold': 2,
    'all except gold with unused letters': 5, 'full including gold with unused letters': 6, 'items in use': 8 };
const menuSymbols = ['none', 'headers', 'entries', 'headers and entries', 'entries without headers', 'headers or entries'];
const symbolNames = loadsyms.filter(s => s.range !== SYM_CONTROL)
    .filter((s, i, all) => all.findIndex(v => v.name === s.name) === i);
const names = new Map(symbolNames.map(s => [s.name, s.idx]));
const int = (n, path) => nativeInteger(n, `presentation.${path}`);
function key(values, n, path) {
    const value = Object.keys(values).find(k => values[k] === n);
    check(value !== undefined, path, 'native value has no presentation spelling'); return value;
}
function color(name) {
    const n = match_str2clr(name, true);
    check(clr2colorname(n) === name, 'presentation.color', 'noncanonical color'); return n;
}
function attribute(name) {
    const n = match_str2attr(name, false);
    check(attr2attrname(n) === name, 'presentation.attribute', 'noncanonical attribute'); return n;
}
function optionSyntax(parse) {
    const result = collect_config_errors(parse);
    check(!result.errors.length, 'presentation', result.errors.join('; ')); return result.value;
}
function customEntries(custom) {
    const result = new Map();
    for (const [type, field] of [[custom_ureps, 'urep'], [custom_nhcolor, 'ccolor']]) {
        const owner = custom[type];
        for (const detail of owner?.details || []) {
            const entry = detail.content[field], value = result.get(entry.glyphidx) || {};
            if (type === custom_ureps) value.codePoint = entry.u.utf32ch;
            else value.color = entry.nhcolor;
            result.set(entry.glyphidx, value);
        }
    }
    return result;
}
function projectCustom(rows, slot) {
    const sets = new Map();
    for (const r of rows) {
        project_symbol_set(r.symbolSet, slot); // validate through the named owner
        const glyph = canonical_glyph_number(r.glyph);
        check(glyph >= 0, 'presentation.customGlyph', 'unknown canonical glyph');
        if (!sets.has(r.symbolSet)) sets.set(r.symbolSet, new Map());
        check(!sets.get(r.symbolSet).has(glyph), 'presentation.customGlyph', 'duplicate glyph');
        const value = {};
        if (r.codePoint !== undefined) value.codePoint = r.codePoint;
        if (r.color !== undefined) {
            value.color = rgbstr_to_int32(r.color);
            check(value.color !== -1, 'presentation.customGlyph.color', 'invalid custom color');
            if (!value.color) value.color = NH_BASIC_COLOR;
        }
        sets.get(r.symbolSet).set(glyph, value);
    }
    return sets;
}
function captureCustom(root, slot) {
    const sets = new Map([...root.sym_custom_overrides?.[slot] || []]
        .map(([name, entries]) => [name, new Map([...entries].map(([g, v]) => [g, { ...v }]))]));
    // Ordinary native producers may have populated the active customization
    // chains before any portable component existed.
    for (const type of [custom_ureps, custom_nhcolor]) {
        const owner = gs_sym_customizations[slot][type], name = owner.customization_name;
        if (!name) continue;
        if (!sets.has(name)) sets.set(name, new Map());
        for (const [glyph, value] of customEntries({ [type]: owner }))
            sets.get(name).set(glyph, { ...value, ...sets.get(name).get(glyph) });
    }
    const result = [];
    for (const [symbolSet, entries] of sets) {
        const base = customEntries(project_symbol_set(symbolSet, slot).custom);
        for (const [glyph, value] of entries) {
            const row = { symbolSet, glyph: canonical_glyph_name(glyph) };
            check(row.glyph, 'presentation.customGlyph', 'native glyph has no canonical name');
            if (value.codePoint && value.codePoint !== base.get(glyph)?.codePoint) row.codePoint = value.codePoint;
            if (value.color !== undefined && value.color !== base.get(glyph)?.color)
                row.color = value.color & NH_BASIC_COLOR ? clr2colorname(value.color & 0xffffff)
                    : '#' + value.color.toString(16).padStart(6, '0');
            if (row.color !== undefined || row.codePoint !== undefined) result.push(row);
        }
    }
    return result.sort((a, b) => a.symbolSet < b.symbolSet ? -1 : a.symbolSet > b.symbolSet ? 1
        : a.glyph < b.glyph ? -1 : a.glyph > b.glyph ? 1 : 0);
}
function drawnNumber(glyph, tables) {
    if (glyph.kind !== 'swallow') return projectGlyphNumber(glyph, tables);
    const n = tables.index('monster', glyph.species), part = tables.index('mapSymbol', glyph.symbol) - S.S_sw_tl;
    check(n < GLYPH_MON_FEM_OFF - GLYPH_MON_MALE_OFF && part >= 0 && part < 8,
        'presentation.drawnGlyphs', 'invalid native swallow glyph');
    return GLYPH_SWALLOW_OFF + (n << 3) + part;
}
function drawnRecord(n, tables) {
    const offset = n - GLYPH_SWALLOW_OFF;
    if (offset >= 0 && offset < (GLYPH_MON_FEM_OFF - GLYPH_MON_MALE_OFF) * 8)
        return { kind: 'swallow', species: tables.key('monster', offset >> 3), symbol: tables.key('mapSymbol', S.S_sw_tl + (offset & 7)) };
    return captureGlyphNumber(n, tables);
}

// Input is the schema-expanded PresentationDocument from decodeLivesnap.
// The caller chooses the current graphics slot from the staged dungeon owner.
function drawnCell(n, tables) {
    const r = drawnRecord(n, tables);
    if (r.kind !== 'swallow') return projectRememberedGlyph(r, tables, gs_showsyms);
    const cmap = tables.index('mapSymbol', r.symbol), sym = gs_showsyms.P[cmap];
    return { ch: sym.ch, decgfx: !!sym.dec, color: glyphmap()[n].sym.color,
        glyph: { kind: 'swallow', cmap, mnum: tables.index('monster', r.species), glyphnum: n } };
}

export function projectPresentation(record, tables, rogue = false) {
    if (record === null) {
        // No saved presentation: use the schema's neutral options, never the
        // preceding game's settings or a replay of the saved RC.
        const defaults = name => Object.fromEntries(Object.entries(schema.$defs[name].properties)
            .map(([key, field]) => [key, structuredClone(field.default)]));
        record = { terminal: { columns: COLNO, rows: ROWNO + 3 }, extensions: {},
            mapWindow: defaults('mapWindowPresentation'), displayOptions: defaults('displayOptionsPresentation'),
            messageWindow: { currentMessages: [], requiresAcknowledgement: false },
            drawnGlyphs: null, statusTimeShown: null };
    }
    check(!Object.keys(record.extensions).length, 'presentation.extensions', 'no registered presentation extension');
    const d = record.displayOptions, m = record.mapWindow, root = { flags: {}, iflags: {} };
    for (const [values, fields] of [[d, displayBooleans], [m, mapBooleans]])
        for (const [wire, [owner, field]] of Object.entries(fields)) root[owner][field] = values[wire];
    Object.assign(root.iflags, { getpos_coords: coordinates[m.coordinateDisplay], getloc_filter: filters.indexOf(m.locationFilter),
        wc2_petattr: attribute(m.petHighlightAttribute), wc2_statuslines: d.statusLines === 'three' ? 3 : 2,
        hilite_delta: d.statusHighlightTurns, perminv_mode: modes[d.persistentInventoryMode],
        menu_headings: { color: color(d.menuHeadingColor), attr: attribute(d.menuHeadingAttribute) },
        menuobjsyms: menuSymbols.indexOf(d.menuObjectSymbols),
        menu_head_objsym: !!(menuSymbols.indexOf(d.menuObjectSymbols) & 1),
        use_menu_glyphs: !!(menuSymbols.indexOf(d.menuObjectSymbols) & (2 | 4)) });
    root.gc = { condmenu_sortorder: d.statusConditionSort === 'ranking' ? 1 : 0 };
    root.warnsyms = [...d.warningCodePoints];
    root.boulder_symbol = String.fromCharCode(d.boulderCodePoint);
    const sets = optionSyntax(() => [project_symbol_set(d.primarySymbolSet, PRIMARYSET), project_symbol_set(d.rogueSymbolSet, ROGUESET)]);
    const overrides = [d.primarySymbolOverrides, d.rogueSymbolOverrides].map(rows => {
        const result = new Array(SYM_MAX).fill(0), seen = new Set();
        result[SYM_OFF_X + SYM_BOULDER] = d.boulderCodePoint;
        for (const r of rows) {
            check(names.has(r.symbol) && !seen.has(r.symbol), 'presentation.symbolOverrides', 'unknown or duplicate canonical symbol');
            check(r.codePoint !== 0, 'presentation.symbolOverrides', 'native zero removes an override; it cannot retain a zero-valued deviation');
            seen.add(r.symbol); result[names.get(r.symbol)] = r.codePoint;
        }
        return result;
    });
    const custom = optionSyntax(() => [projectCustom(d.primaryCustomGlyphOverrides, 0), projectCustom(d.rogueCustomGlyphOverrides, 1)]);
    Object.assign(root, optionSyntax(() => project_status_hilites(d.statusHighlightRules.map(nativeText))));
    root.menu_colorings = d.menuColorRules.map(r => {
        const [name, attr = 'none'] = r.colorSpec.split('&'), match = regex_init(), origstr = nativeText(r.pattern);
        check(regex_compile(Uint8Array.from(origstr, c => c.charCodeAt(0)), match), 'presentation.menuColorRules', regex_error_desc(match));
        return { match, origstr, color: color(name), attr: attribute(attr) };
    }).reverse();
    const primarySymbols = project_symbol_tables(sets[0], overrides[0], 0);
    const rogueSymbols = project_symbol_tables(sets[1], overrides[1], 1);
    const messages = record.messageWindow.currentMessages.join('\n').split('\n').map(s => s.replace(/ +$/, '')).join('\n');
    check(!record.messageWindow.requiresAcknowledgement || messages.length, 'presentation.messageWindow', 'empty acknowledgement');
    return { root, sets, overrides, custom, conditions: d.statusConditions.map(name => {
        const i = condtests.findIndex(c => c.useropt === name); check(i >= 0, 'presentation.statusConditions', 'unknown condition'); return i;
    }), primarySymbols, rogueSymbols, symbols: rogue ? rogueSymbols : primarySymbols, which: rogue ? ROGUESET : PRIMARYSET,
    terminal: { ...record.terminal }, message: messages, acknowledgement: record.messageWindow.requiresAcknowledgement,
    drawn: record.drawnGlyphs === null ? null : record.drawnGlyphs.map(({ x, y, glyph }) => ({ x, y, number: drawnNumber(glyph, tables) })),
    statusTime: record.statusTimeShown === null ? null : int(record.statusTimeShown, 'statusTimeShown') };
}

// Commit after native object/monster tables and flags exist. No display or RNG.
export function installPresentationOptions(stage) {
    if (!stage) return;
    const { flags, iflags, gc, ...root } = stage.root;
    Object.assign(game.flags ||= {}, flags); Object.assign(game.iflags ||= {}, iflags); Object.assign(game.gc ||= {}, gc);
    Object.assign(game, structuredClone(root));
    condtests.forEach((c, i) => { c.enabled = c.choice = stage.conditions.includes(i); c.test = false; });
    install_symbol_sets(stage.sets, stage.overrides, stage.custom, stage.which);
    maybe_shuffle_customizations(); // native appearance mapping, no random draw
    update_darkroom_symbol();
    adjust_menu_promptstyle(game.iflags.menu_headings);
}

// FIELDS drawnGlyphs: a list is authoritative, including an empty list. Without
// one, reconstruct the view from installed owners without observing or drawing
// RNG. Hallucinated records require their authoritative historical glyph list.
export function installPresentationWindow(stage, tables, { paintStatus = true, wallSet = 'main' } = {}) {
    if (!stage) return { needsRedraw: true };
    check(stage.drawn !== null || !Hallucination(), 'presentation.drawnGlyphs',
        'hallucinated restoration requires a saved glyph list');
    const display = game.nhDisplay;
    check(display?.cols === stage.terminal.columns && display?.rows === stage.terminal.rows,
        'presentation.terminal', 'parent must prepare the declared terminal dimensions');
    {
        const overrides = new Map((stage.drawn ?? []).map(r => [`${r.x},${r.y}`, r.number]));
        game.gbuf = []; game.gbuf_start = new Array(ROWNO).fill(COLNO - 1); game.gbuf_stop = new Array(ROWNO).fill(0);
        for (let y = 0; y < ROWNO; y++) for (let x = 1; x < COLNO; x++) {
            const memory = captureRememberedGlyph(game.level.at(x, y).remembered_glyph, tables, wallSet);
            const remembered = projectGlyphNumber(memory, tables);
            let n = stage.drawn === null ? reconstructed_glyph(x, y, remembered)
                : overrides.get(`${x},${y}`) ?? remembered;
            const reflection = stage.drawn === null && game.extensionHost?.reflections.get(`${x},${y}`);
            if (reflection) {
                const base = drawnCell(n, tables);
                reflection.base = [base.ch, base.color, base.decgfx, 0, base.glyph];
                const reflected = reconstructed_reflection(reflection.sx, reflection.sy);
                reflection.present = reflected !== null;
                if (reflected !== null) n = reflected;
            }
            const cell = drawnCell(n, tables);
            const image = stored_glyph_image(cell);
            image.disp_color = game.flags.color !== false ? glyphmap()[n].sym.color : NO_COLOR;
            const style = map_description_style(x, y, cell.glyph);
            if (style) {
                if (style.ch !== undefined) image.disp_ch = style.ch;
                if (style.decgfx !== undefined) image.disp_decgfx = style.decgfx;
                if (style.color !== undefined) image.disp_color = style.color;
            }
            // win/tty/wintty.c:3922-3938. Pet highlighting precedes inverse;
            // paint_saved_glyphs applies its native terminal attribute.
            const flags = image.disp_glyphflags;
            image.disp_attr = (!(flags & MG_PET) || !game.flags.hilite_pet)
                && game.flags.use_inverse !== false
                && (((flags & MG_OBJPILE) && game.flags.hilite_pile)
                    || ((flags & MG_FEMALE) && game.wizard && game.iflags.wizmgender)
                    || (flags & (MG_DETECT | MG_BW_LAVA | MG_BW_ICE | MG_BW_SINK | MG_BW_ENGR)))
                ? TERM_INVERSE : 0;
            show_glyph_image(x, y, image);
        }
        paint_saved_glyphs();
        restore_underwater_view();
        restore_swallowed_view();
    }
    if (paintStatus) {
        if (game.blinit) new_status_window(); else status_initialize(false);
        bot_via_windowport();
    }
    if (stage.statusTime !== null) install_status_time_shown(stage.statusTime);
    game._topl_curx = game._topl_cury = 0; game._topline_physical_prefix = ''; game._pending_message = '';
    if (stage.message) {
        addtopl(stage.message);
        // Visible Unicode glyphs are already resolved tty cells, not signed
        // bytes to interpret a second time. History remains wholly untouched.
        const lines = stage.message.split('\n');
        lines.forEach((line, y) => { const chars = [...line]; for (let x = 0; x < display.cols; x++) display.setCell(x, y, chars[x] ?? ' ', NO_COLOR, 0); });
        game._toplin = stage.acknowledgement ? TOPLINE_NEED_MORE : TOPLINE_NON_EMPTY;
    } else {
        for (let x = 0; x < display.cols; x++) display.setCell(x, 0, ' ', NO_COLOR, 0);
        game._toplin = TOPLINE_EMPTY;
    }
    display.setCursor(game.u.ux - 1, game.u.uy + 1);
    return { needsRedraw: false };
}

export function capturePresentation(root, tables, wallSet = 'main') {
    check(root === game, 'presentation', 'module owners must belong to the installed game');
    const display = root.nhDisplay, d = {}, m = {};
    check(display, 'presentation.terminal', 'display is absent');
    for (const [values, fields] of [[d, displayBooleans], [m, mapBooleans]])
        for (const [wire, [owner, field, fallback]] of Object.entries(fields)) values[wire] = root[owner]?.[field] === undefined ? fallback : !!root[owner][field];
    const f = root.iflags || {};
    Object.assign(m, { coordinateDisplay: key(coordinates, f.getpos_coords ?? 'n', 'coordinateDisplay'), locationFilter: filters[f.getloc_filter ?? 0],
        petHighlightAttribute: attr2attrname(f.wc2_petattr ?? 7) });
    Object.assign(d, { primarySymbolSet: gs_symset[0].name, rogueSymbolSet: gs_symset[1].name,
        boulderCodePoint: root.boulder_symbol?.charCodeAt(0) ?? 96,
        warningCodePoints: [...root.warnsyms || [48,49,50,51,52,53]],
        primaryCustomGlyphOverrides: optionSyntax(() => captureCustom(root, 0)), rogueCustomGlyphOverrides: optionSyntax(() => captureCustom(root, 1)),
        statusLines: (f.wc2_statuslines ?? 2) === 3 ? 'three' : 'two', statusHighlightTurns: f.hilite_delta ?? 0,
        statusHighlightRules: capture_status_hilites().map(s => wireText(s, 'statusHighlightRules')),
        statusConditions: condtests.filter(c => c.enabled).map(c => c.useropt), statusConditionSort: root.gc?.condmenu_sortorder ? 'ranking' : 'alphabetical',
        persistentInventoryMode: key(modes, f.perminv_mode ?? 0, 'persistentInventoryMode'),
        menuHeadingColor: clr2colorname(f.menu_headings?.color ?? NO_COLOR), menuHeadingAttribute: attr2attrname(f.menu_headings?.attr ?? 7),
        menuObjectSymbols: menuSymbols[f.menuobjsyms ?? 4],
        menuColorRules: [...root.menu_colorings || []].reverse().map(r => ({ pattern: wireText(r.origstr, 'menuColorRules.pattern'),
            colorSpec: clr2colorname(r.color) + (r.attr ? '&' + attr2attrname(r.attr) : '') })) });
    for (const [field, overrides] of [['primarySymbolOverrides', go_ov_primary_syms], ['rogueSymbolOverrides', go_ov_rogue_syms]])
        d[field] = symbolNames.filter(s => overrides[s.idx] && !(s.name === 'S_boulder' && overrides[s.idx] === d.boulderCodePoint))
            .map(s => ({ symbol: s.name, codePoint: overrides[s.idx] }));
    const currentMessages = root._toplin === TOPLINE_EMPTY || !root._toplin ? []
        : [display.grid.slice(0, (root._topl_cury || 0) + 1).map(row => row.map(c => c.ch).join('').replace(/ +$/, '')).join('\n')];
    const drawnGlyphs = root.level ? [] : null;
    if (drawnGlyphs) for (let y = 0; y < ROWNO; y++) for (let x = 1; x < COLNO; x++) {
        const memory = projectGlyphNumber(captureRememberedGlyph(root.level.at(x, y).remembered_glyph, tables, wallSet), tables);
        const cell = root.gbuf?.[y]?.[x], n = cell ? cell.disp_glyphnum : GLYPH_UNEXPLORED_OFF;
        check(Number.isInteger(n), `presentation.drawnGlyphs[${x},${y}]`, 'native draw omitted its glyph identity');
        if (n !== memory) drawnGlyphs.push({ x, y, glyph: drawnRecord(n, tables) });
    }
    const shown = root.blstats?.[root.now_or_before_idx || 0]?.[BL_TIME]?.a;
    return { format: 'nethack-livesnap-presentation-1', schemaVersion: 1, partId: 'presentation',
        terminal: { columns: display.cols, rows: display.rows }, mapWindow: m, displayOptions: d,
        messageWindow: { currentMessages, requiresAcknowledgement: root._toplin === TOPLINE_NEED_MORE,
            // FIELDS: repeat pendingMessage.text, including decoded mixed glyphs.
            stagedMessages: root._toplines ? [root._toplines] : [] }, drawnGlyphs,
        statusTimeShown: root.flags?.time && shown !== undefined && shown !== root.moves ? wireInteger(shown, 'statusTimeShown') : null,
        extensions: {} };
}
