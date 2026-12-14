// Display options, symbol sets, menu colors, status and map windows.
import * as Symbols from './symbols.js';
import { SYM_BOULDER } from './const.js';
import * as C from './livesnap_codecs.js';
import * as Colors from './coloratt.js';
import { compileRulePattern, option, autoOption } from './livesnap_options.js';
import * as Options from './options.js';
import { status_hilite_linestr_gather } from './botl.js';
import { stateShared } from './state.js';

const portableSymbolSet = slot => ({
    enc: g => g.gs.symset[slot].name ?? null,
    dec: (name, ctx, g) => {
        if ((g.gs.symset[slot].name ?? null) !== name) {
            if (name) Symbols.load_symset(name, slot);
            else { Symbols.clear_symsetentry(slot, true); (slot ? Symbols.init_rogue_symbols : Symbols.init_primary_symbols)(); }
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
const BOULDER_IDX = Symbols.SYM_OFFSETS.X + SYM_BOULDER, BOULDER_DEFAULT = 96;
const boulderCodePoint = g => g._livesnapBoulderCodePoint ?? (g.go?.ov_primary_syms?.[BOULDER_IDX] || BOULDER_DEFAULT);
const symbols = Symbols.LOADSYMS.filter(sp => sp.range !== 1);
const symbolNames = C.choice(symbols.map(sp => sp.name), symbols.map(sp => sp.idx));
const symbolOverrides = (field, init) => C.orderedSet({
    enc: (g, supplied) => {
        const ov = g.go?.[field] ?? [], b = boulderCodePoint(g), out = [];
        for (const [idx, symbol] of symbolNames.toKey) {
            let codePoint = ov[idx];
            // Keep even an explicit zero from a supplied override.
            if (!(supplied.includes(symbol) && symbolNames.toValue.get(symbol) === idx)) {
                if (idx === BOULDER_IDX) {
                    codePoint ||= BOULDER_DEFAULT;
                    if (field !== 'ov_rogue_syms' || codePoint === (b || BOULDER_DEFAULT)) continue;
                } else if (!codePoint) continue;
            }
            out.push({ symbol, codePoint });
        }
        return out;
    },
    dec: (w, ctx, g) => {
        const b = g.go?.[field]?.[BOULDER_IDX] || 0;
        init();
        if (b) g.go[field][BOULDER_IDX] = b;
        for (const { symbol, codePoint } of w) {
            const idx = symbolNames.toValue.get(symbol);
            if (idx === undefined) throw new Error(`livesnap: unknown symbol override ${symbol}`);
            g.go[field][idx] = codePoint;
        }
    },
}, `_livesnapSymbolOverrideOrder.${field}`, row => row.symbol);
const DEF_WARN = [48, 49, 50, 51, 52, 53], ATTR_VALUES = [0, 1, 2, 3, 4, 5, 7];
// 14 DisplayOptionsPresentation — helper codecs:
//   - `portableSymbolSet(0/1)`: `gs.symset[slot].name` (`load_symset` or `clear_symsetentry` + `init_*_symbols` when changed).
//   - `boulderCodePoint`: `ov_primary_syms[BOULDER_IDX] || 96` (init both tables); `symbolOverrides`: skips BOULDER_IDX on primary.
//   - `warningCodePoints`: `gw.warnsyms ?? DEF_WARN` (6); `menuColorRules`: reversed `menu_colorings` + `color_attr_parse_str` + `regcomp`.
//   - `statusConditions`: `CONDTESTS`/`cond_enabled_arr()` -> `game._condEnabled`;
//     `statusHighlightRules`: `status_hilite_linestr_gather()` (js/botl.js) <-> `store_status_hilite()` (js/options.js).
export const DISPLAY_OPTIONS = C.mapped('displayOptionsPresentation', {
    primarySymbolSet: portableSymbolSet(0), rogueSymbolSet: portableSymbolSet(1),
    primaryCustomGlyphOverrides: customGlyphOverrides('_primaryCustomGlyphOverrides'),
    rogueCustomGlyphOverrides: customGlyphOverrides('_rogueCustomGlyphOverrides'),
    boulderCodePoint: {
        enc: boulderCodePoint,
        dec: (w, ctx, g) => {
            g._livesnapBoulderCodePoint = w;
            Symbols.init_ov_primary_symbols(); Symbols.init_ov_rogue_symbols();
            if (w !== BOULDER_DEFAULT) g.go.ov_primary_syms[BOULDER_IDX] = g.go.ov_rogue_syms[BOULDER_IDX] = w;
        },
    },
    primarySymbolOverrides: symbolOverrides('ov_primary_syms', Symbols.init_ov_primary_symbols),
    rogueSymbolOverrides: symbolOverrides('ov_rogue_syms', Symbols.init_ov_rogue_symbols),
    warningCodePoints: { enc: g => (g.gw?.warnsyms ?? DEF_WARN).slice(0, DEF_WARN.length), dec: (w, ctx, g) => { (g.gw ??= {}).warnsyms = w.slice(); } },
    persistentInventoryMode: ['iflags.perminv_mode', [0, 1, 2, 5, 6, 8]],
    menuHeadingColor: ['iflags.menu_headings.color', [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 8]],
    menuHeadingAttribute: ['iflags.menu_headings.attr', ATTR_VALUES],
    menuObjectSymbols: 'iflags.menuobjsyms',
    menuColorRules: {
        enc: g => (g.menu_colorings ?? []).toReversed().map(r => ({
            pattern: C.nativeText.enc(r.origstr ?? r.match.source),
            colorSpec: Colors.clr2colorname(r.color) + (r.attr ? `&${Colors.attr2attrname(r.attr)}` : ''),
        })),
        dec: (w, ctx, g) => {
            g.menu_colorings = w.length ? w.toReversed().map(({ pattern, colorSpec }) => {
                const ca = {};
                if (!Colors.color_attr_parse_str(ca, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                const p = C.nativeText.dec(pattern);
                return { match: compileRulePattern(p, ctx), color: ca.color, attr: ca.attr, origstr: p };
            }) : null;
        },
    },
    statusConditionSort: 'condmenu_sortorder',
    statusConditions: C.orderedSet({
        enc: () => Options.CONDTESTS.filter((_, i) => Options.cond_enabled_arr()[i]).map(row => row[0]),
        dec: (keys, ctx, g) => { g._condEnabled = Options.CONDTESTS.map(row => keys.includes(row[0])); },
    }, '_livesnapStatusConditionOrder'),
    statusLines: ['iflags.wc2_statuslines', [2, 3]],
    statusHighlightTurns: 'iflags.hilite_delta',
    statusHighlightRules: {
        enc: () => status_hilite_linestr_gather().map(line => C.nativeText.enc(line.str)),
        dec: (rules, ctx, game) => {
            game.status_field_hilites = []; game.status_condition_hilites = [];
            for (const rule of rules) Options.store_status_hilite(C.nativeText.dec(rule));
        },
    },
    persistentInventory: option('perm_invent'), useMenuColor: option('menucolors'), topScoresWindow: option('toptenwin'),
}, { auto: autoOption });
const COORD_DISPLAY = C.schemaChoice('mapWindowPresentation', 'coordinateDisplay', [...'nmcfs']);
export const MAP_WINDOW = C.mapped('mapWindowPresentation', {
    coordinateDisplay: ['iflags.getpos_coords', { enc: v => COORD_DISPLAY.enc(v || 'n'), dec: COORD_DISPLAY.dec }],
    locationFilter: 'iflags.getloc_filter',
    petHighlightAttribute: ['iflags.wc2_petattr', ATTR_VALUES],
    highlightPets: option('hilite_pet'), highlightObjectPiles: option('hilite_pile'),
    useLocationMenus: option('whatis_menu'), skipSimilarTerrain: option('whatis_moveskip'),
});
