// Display options, symbol sets, menu colors, status and map windows.
import {
    load_symset, clear_symsetentry, init_rogue_symbols, init_primary_symbols, SYM_OFFSETS, LOADSYMS,
    init_ov_primary_symbols, init_ov_rogue_symbols,
} from './symbols.js';
import { SYM_BOULDER } from './const.js';
import { mapped, nativeText, schemaChoice, inSavedOrder } from './livesnap_codecs.js';
import { attr2attrname, clr2colorname, color_attr_parse_str } from './coloratt.js';
import { compilePortableGnuErePattern, option, autoOption } from './livesnap_options.js';
import { CONDTESTS, cond_enabled_arr, store_status_hilite } from './options.js';
import { status_hilite_linestr_gather } from './botl.js';
import { stateShared } from './state.js';

const portableSymbolSet = slot => ({
    enc: g => g.gs.symset[slot].name ?? null,
    dec: (name, ctx, g) => {
        if ((g.gs.symset[slot].name ?? null) !== name) {
            if (name) load_symset(name, slot);
            else { clear_symsetentry(slot, true); (slot ? init_rogue_symbols : init_primary_symbols)(); }
        }
        if (!slot) g._symsetLoaded = name;
    },
});
// Carry imported glyph records verbatim. Replace these immutable values on import
// so history can share them without copying every row at each command boundary.
const customGlyphOverrides = field => ({
    enc: g => g[field]?.map(row => ({ ...row })),
    dec: (rows, ctx, g) => {
        if (rows?.length) {
            const copy = rows.map(row => ({ ...row }));
            stateShared(copy);
            g[field] = copy;
        } else delete g[field];
    },
});
const BOULDER_IDX = SYM_OFFSETS.X + SYM_BOULDER, BOULDER_DEFAULT = 96;
const boulderCodePoint = g => g._livesnapBoulderCodePoint ?? (g.go?.ov_primary_syms?.[BOULDER_IDX] || BOULDER_DEFAULT);
const symbols = LOADSYMS.filter(sp => sp.range !== 1);
const SYM_BY_IDX = new Map(symbols.map(sp => [sp.idx, sp.name]));
const SYM_BY_NAME = new Map(symbols.map(sp => [sp.name, sp.idx]));
const symbolOverrides = (fieldName, init) => ({
    enc: g => {
        const ov = g.go?.[fieldName] ?? [], b = boulderCodePoint(g), out = [];
        const supplied = g._livesnapSymbolOverrideOrder?.[fieldName] ?? [];
        for (const [idx, symbol] of SYM_BY_IDX) {
            if (supplied.includes(symbol) && SYM_BY_NAME.get(symbol) === idx) out.push({ symbol, codePoint: ov[idx] });
            else if (idx === BOULDER_IDX) {
                if (fieldName === 'ov_rogue_syms' && (ov[idx] || BOULDER_DEFAULT) !== (b || BOULDER_DEFAULT)) out.push({ symbol, codePoint: ov[idx] || BOULDER_DEFAULT });
            } else if (ov[idx]) out.push({ symbol, codePoint: ov[idx] });
        }
        // The wire arrays retain their order even though the native tables are indexed.
        return inSavedOrder(out, supplied, r => r.symbol);
    },
    dec: (w, ctx, g) => {
        const b = g.go?.[fieldName]?.[BOULDER_IDX] || 0;
        init();
        if (b) g.go[fieldName][BOULDER_IDX] = b;
        for (const { symbol, codePoint } of w) {
            const idx = SYM_BY_NAME.get(symbol);
            if (idx === undefined) throw new Error(`livesnap: unknown symbol override ${symbol}`);
            g.go[fieldName][idx] = codePoint;
        }
        (g._livesnapSymbolOverrideOrder ??= {})[fieldName] = w.map(r => r.symbol);
    },
});
const DEF_WARN = [48, 49, 50, 51, 52, 53], ATTR_VALUES = [0, 1, 2, 3, 4, 5, 7];
// 14 DisplayOptionsPresentation — helper codecs:
//   - `portableSymbolSet(0/1)`: `gs.symset[slot].name` (`load_symset` or `clear_symsetentry` + `init_*_symbols` when changed).
//   - `boulderCodePoint`: `ov_primary_syms[BOULDER_IDX] || 96` (init both tables); `symbolOverrides`: skips BOULDER_IDX on primary.
//   - `warningCodePoints`: `gw.warnsyms ?? DEF_WARN` (6); `menuColorRules`: reversed `menu_colorings` + `color_attr_parse_str` + `regcomp`.
//   - `statusConditions`: `CONDTESTS`/`cond_enabled_arr()` -> `game._condEnabled`;
//     `statusHighlightRules`: `status_hilite_linestr_gather()` (js/botl.js) <-> `store_status_hilite()` (js/options.js).
export const DISPLAY_OPTIONS = mapped('displayOptionsPresentation', {
    primarySymbolSet: portableSymbolSet(0), rogueSymbolSet: portableSymbolSet(1),
    primaryCustomGlyphOverrides: customGlyphOverrides('_primaryCustomGlyphOverrides'),
    rogueCustomGlyphOverrides: customGlyphOverrides('_rogueCustomGlyphOverrides'),
    boulderCodePoint: {
        enc: boulderCodePoint,
        dec: (w, ctx, g) => {
            g._livesnapBoulderCodePoint = w;
            init_ov_primary_symbols(); init_ov_rogue_symbols();
            if (w !== BOULDER_DEFAULT) g.go.ov_primary_syms[BOULDER_IDX] = g.go.ov_rogue_syms[BOULDER_IDX] = w;
        },
    },
    primarySymbolOverrides: symbolOverrides('ov_primary_syms', init_ov_primary_symbols),
    rogueSymbolOverrides: symbolOverrides('ov_rogue_syms', init_ov_rogue_symbols),
    warningCodePoints: { enc: g => (g.gw?.warnsyms ?? DEF_WARN).slice(0, DEF_WARN.length), dec: (w, ctx, g) => { (g.gw ??= {}).warnsyms = w.slice(); } },
    persistentInventoryMode: ['iflags.perminv_mode', [0, 1, 2, 5, 6, 8]],
    menuHeadingColor: ['iflags.menu_headings.color', [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 8]],
    menuHeadingAttribute: ['iflags.menu_headings.attr', ATTR_VALUES],
    menuObjectSymbols: 'iflags.menuobjsyms',
    menuColorRules: {
        enc: g => (g.menu_colorings ?? []).toReversed().map(r => ({
            pattern: nativeText.enc(r.origstr ?? r.match.source),
            colorSpec: clr2colorname(r.color) + (r.attr ? `&${attr2attrname(r.attr)}` : ''),
        })),
        dec: (w, ctx, g) => {
            g.menu_colorings = w.length ? w.toReversed().map(({ pattern, colorSpec }) => {
                const ca = {};
                if (!color_attr_parse_str(ca, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                const p = nativeText.dec(pattern);
                return { match: compilePortableGnuErePattern(p, ctx), color: ca.color, attr: ca.attr, origstr: p };
            }) : null;
        },
    },
    statusConditionSort: 'condmenu_sortorder',
    statusConditions: {
        enc: g => {
            const keys = CONDTESTS.filter((_, i) => cond_enabled_arr()[i]).map(row => row[0]);
            return inSavedOrder(keys, g._livesnapStatusConditionOrder);
        },
        dec: (keys, ctx, g) => {
            g._condEnabled = CONDTESTS.map(row => keys.includes(row[0]));
            g._livesnapStatusConditionOrder = keys.slice();
        },
    },
    statusLines: ['iflags.wc2_statuslines', [2, 3]],
    statusHighlightTurns: 'iflags.hilite_delta',
    statusHighlightRules: {
        enc: () => status_hilite_linestr_gather().map(line => nativeText.enc(line.str)),
        dec: (rules, ctx, game) => {
            game.status_field_hilites = []; game.status_condition_hilites = [];
            for (const rule of rules) store_status_hilite(nativeText.dec(rule));
        },
    },
    persistentInventory: option('perm_invent'), useMenuColor: option('menucolors'), topScoresWindow: option('toptenwin'),
}, { auto: autoOption });
const COORD_DISPLAY = schemaChoice('mapWindowPresentation', 'coordinateDisplay', [...'nmcfs']);
export const MAP_WINDOW = mapped('mapWindowPresentation', {
    coordinateDisplay: ['iflags.getpos_coords', { enc: v => COORD_DISPLAY.enc(v || 'n'), dec: COORD_DISPLAY.dec }],
    locationFilter: 'iflags.getloc_filter',
    petHighlightAttribute: ['iflags.wc2_petattr', ATTR_VALUES],
    highlightPets: option('hilite_pet'), highlightObjectPiles: option('hilite_pile'),
    useLocationMenus: option('whatis_menu'), skipSimilarTerrain: option('whatis_moveskip'),
});
