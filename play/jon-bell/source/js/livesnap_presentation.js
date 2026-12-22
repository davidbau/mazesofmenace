// Display options, symbol sets, menu colors, status and map windows.
import * as Symbols from './symbols.js';
import { SYM_BOULDER } from './const.js';
import { bool, choice, fields, int, nativeText, orderedSet, withDefault, trueByDefault,
} from './livesnap_codecs.js';
import * as Colors from './coloratt.js';
import { compileRulePattern } from './livesnap_options.js';
import * as Options from './options.js';
import { status_hilite_linestr_gather } from './botl.js';
import { stateShared } from './state.js';
import { custom_glyph_field, custom_glyph_overrides, purge_custom_entries } from './glyphs.js';

const portableSymbolSet = slot => ({
    enc: state => state.gs.symset[slot].name ?? null,
    dec: (name, ctx, state) => {
        if ((state.gs.symset[slot].name ?? null) !== name) {
            if (name) Symbols.load_symset(name, slot);
            else { Symbols.clear_symsetentry(slot, true); (slot ? Symbols.init_rogue_symbols : Symbols.init_primary_symbols)(); }
        }
        if (!slot) state._symsetLoaded = name;
    },
});
const customGlyphOverrides = slot => ({
    enc: () => custom_glyph_overrides(slot),
    dec: (rows, ctx, state) => {
        const field = custom_glyph_field(slot), name = state.gs.symset[slot].name;
        if (!rows?.length && !custom_glyph_overrides(slot).length) {
            delete state[field];
            return;
        }
        // Discard bootstrap glyph options; the portable rows are authoritative.
        purge_custom_entries(slot, false);
        delete state[field];
        if (rows?.length) {
            const copy = rows.map(row => ({ ...row }));
            stateShared(copy);
            state[field] = copy;
        }
        const names = new Set((rows ?? []).map(row => row.symbolSet));
        names.delete(name);
        for (const symbolSet of [...names, name]) {
            if (symbolSet) Symbols.load_symset(symbolSet, slot);
            else { Symbols.clear_symsetentry(slot, true); (slot ? Symbols.init_rogue_symbols : Symbols.init_primary_symbols)(); }
        }
    },
});
const BOULDER_IDX = Symbols.SYM_OFFSETS.X + SYM_BOULDER, BOULDER_DEFAULT = 96;
const boulderCodePoint = state => state._livesnapBoulderCodePoint ?? (state.go?.ov_primary_syms?.[BOULDER_IDX] || BOULDER_DEFAULT);
const symbols = Symbols.LOADSYMS.filter(sp => sp.range !== 1);
const symbolNames = choice(symbols.map(sp => sp.name), symbols.map(sp => sp.idx));
const symbolOverrides = (field, init) => orderedSet({
    enc: (state, supplied) => {
        const ov = state.go?.[field] ?? [], boulder = boulderCodePoint(state), out = [];
        for (const [idx, symbol] of symbolNames.toKey) {
            let codePoint = ov[idx];
            // Keep even an explicit zero from a supplied override.
            if (!(supplied.includes(symbol) && symbolNames.toValue.get(symbol) === idx)) {
                if (idx === BOULDER_IDX) {
                    codePoint ||= BOULDER_DEFAULT;
                    if (field !== 'ov_rogue_syms' || codePoint === (boulder || BOULDER_DEFAULT)) continue;
                } else if (!codePoint) continue;
            }
            out.push({ symbol, codePoint });
        }
        return out;
    },
    dec: (wire, ctx, state) => {
        const boulder = state.go?.[field]?.[BOULDER_IDX] || 0;
        init();
        if (boulder) state.go[field][BOULDER_IDX] = boulder;
        for (const { symbol, codePoint } of wire) {
            const idx = symbolNames.toValue.get(symbol);
            if (idx === undefined) throw new Error(`livesnap: unknown symbol override ${symbol}`);
            state.go[field][idx] = codePoint;
        }
    },
}, `_livesnapSymbolOverrideOrder.${field}`, row => row.symbol);
const DEF_WARN = [48, 49, 50, 51, 52, 53];
const menuAttribute = withDefault(choice(["none","bold","dim","italic","underline","blink","inverse"], [0, 1, 2, 3, 4, 5, 7]), 7);
// 14 DisplayOptionsPresentation — helper codecs:
//   - `portableSymbolSet(0/1)`: `gs.symset[slot].name` (`load_symset` or `clear_symsetentry` + `init_*_symbols` when changed).
//   - `boulderCodePoint`: `ov_primary_syms[BOULDER_IDX] || 96` (init both tables); `symbolOverrides`: skips BOULDER_IDX on primary.
//   - `warningCodePoints`: `gw.warnsyms ?? DEF_WARN` (6); `menuColorRules`: reversed `menu_colorings` + `color_attr_parse_str` + `regcomp`.
//   - `statusConditions`: `CONDTESTS`/`cond_enabled_arr()` -> `game._condEnabled`;
//     `statusHighlightRules`: `status_hilite_linestr_gather()` (js/botl.js) <-> `store_status_hilite()` (js/options.js).
export const DISPLAY_OPTIONS = fields({
    useColor: ["iflags.wc_color", trueByDefault, true],
    useInverse: ["iflags.wc_inverse", trueByDefault, true],
    customColors: ["iflags.customcolors", trueByDefault, true],
    customSymbols: ["iflags.customsymbols", trueByDefault, true],
    primarySymbolSet: ["", portableSymbolSet(0), null],
    rogueSymbolSet: ["", portableSymbolSet(1), null],
    boulderCodePoint: ["", {
        enc: boulderCodePoint,
        dec: (wire, ctx, state) => {
            state._livesnapBoulderCodePoint = wire;
            Symbols.init_ov_primary_symbols(); Symbols.init_ov_rogue_symbols();
            if (wire !== BOULDER_DEFAULT) state.go.ov_primary_syms[BOULDER_IDX] = state.go.ov_rogue_syms[BOULDER_IDX] = wire;
        },
    }, 96],
    primarySymbolOverrides: ["", symbolOverrides('ov_primary_syms', Symbols.init_ov_primary_symbols), []],
    rogueSymbolOverrides: ["", symbolOverrides('ov_rogue_syms', Symbols.init_ov_rogue_symbols), []],
    warningCodePoints: ["", { enc: state => (state.gw?.warnsyms ?? DEF_WARN).slice(0, DEF_WARN.length), dec: (wire, ctx, state) => { (state.gw ??= {}).warnsyms = wire.slice(); } }, [48,49,50,51,52,53]],
    primaryCustomGlyphOverrides: ["", customGlyphOverrides(0), []],
    rogueCustomGlyphOverrides: ["", customGlyphOverrides(1), []],
    hitPointBar: ["iflags.wc2_hitpointbar", bool, false],
    statusLines: ["iflags.wc2_statuslines", choice(["two","three"], [2, 3]), "two"],
    statusHighlightTurns: ["iflags.hilite_delta", int, 0],
    statusHighlightRules: ["", {
        enc: () => status_hilite_linestr_gather().map(line => nativeText.enc(line.str)),
        dec: (rules, ctx, game) => {
            game.status_field_hilites = []; game.status_condition_hilites = [];
            for (const rule of rules) Options.store_status_hilite(nativeText.dec(rule));
        },
    }, []],
    statusConditions: ["", orderedSet({
        enc: () => Options.CONDTESTS.filter((_, i) => Options.cond_enabled_arr()[i]).map(row => row[0]),
        dec: (keys, ctx, state) => {
            state._condEnabled = Options.CONDTESTS.map(row => keys.includes(row[0]));
            for (const [name] of Options.CONDTESTS) state.flags[`cond_${name}`] = keys.includes(name);    // the word the status line reads
        },
    }, '_livesnapStatusConditionOrder'), ["blind","conf","deaf","iron","fly","foodPois","grab","hallucinat","lava","levitate","ride","slime","stone","strngl","stun","termIll"]],
    statusConditionSort: ["condmenu_sortorder", choice(["alphabetical","ranking"]), "alphabetical"],
    persistentInventory: ["iflags.perm_invent", bool, false],
    persistentInventoryMode: ["iflags.perminv_mode", choice(["none","all except gold","full including gold","all except gold with unused letters","full including gold with unused letters","items in use"], [0, 1, 2, 5, 6, 8]), "none"],
    menuHeadingColor: ["iflags.menu_headings.color", withDefault(choice(["black","red","green","brown","blue","magenta","cyan","gray","orange","light green","yellow","light blue","light magenta","light cyan","white","no color"], [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 8]), 8), "no color"],
    menuHeadingAttribute: ["iflags.menu_headings.attr", menuAttribute, "inverse"],
    menuObjectSymbols: ["iflags.menuobjsyms", withDefault(choice(["none","headers","entries","headers and entries","entries without headers","headers or entries"]), 4), "entries without headers"],
    menuOverlay: ["iflags.menu_overlay", trueByDefault, true],
    useMenuColor: ["iflags.use_menu_color", bool, false],
    menuColorRules: ["", {
        enc: state => (state.menu_colorings ?? []).toReversed().map(record => ({
            pattern: nativeText.enc(record.origstr ?? record.match.source),
            colorSpec: Colors.clr2colorname(record.color) + (record.attr ? `&${Colors.attr2attrname(record.attr)}` : ''),
        })),
        dec: (wire, ctx, state) => {
            state.menu_colorings = wire.length ? wire.toReversed().map(({ pattern, colorSpec }) => {
                const ca = {};
                if (!Colors.color_attr_parse_str(ca, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                const p = nativeText.dec(pattern);
                return { match: compileRulePattern(p, ctx), color: ca.color, attr: ca.attr, origstr: p };
            }) : null;
        },
    }, []],
    topScoresWindow: ["iflags.toptenwin", bool, false],
});
const COORD_DISPLAY = withDefault(choice(["none","map","compass","full compass","screen"], [...'nmcfs']), "n");
export const MAP_WINDOW = fields({
    highlightPets: ["iflags.wc_hilite_pet", bool, false],
    highlightObjectPiles: ["iflags.hilite_pile", bool, false],
    useLocationMenus: ["iflags.getloc_usemenu", bool, false],
    coordinateDisplay: ["iflags.getpos_coords", { enc: value => COORD_DISPLAY.enc(value || 'n'), dec: COORD_DISPLAY.dec }, "none"],
    locationFilter: ["iflags.getloc_filter", choice(["none","view","area"]), "none"],
    skipSimilarTerrain: ["iflags.getloc_moveskip", bool, false],
    petHighlightAttribute: ["iflags.wc2_petattr", menuAttribute, "inverse"],
});
