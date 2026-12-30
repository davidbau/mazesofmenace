// Display options, symbol sets, menu colors, status and map windows.
import * as Symbols from './symbols.js';
import { bool, choice, choicePairs, fieldsOf, int, nativeText, orderedSet, nativeDefault, nativeTrue,
} from './livesnap_codecs.js';
import * as Colors from './coloratt.js';
import { regcomp } from './posixregex.js';
import * as Options from './options.js';
import { status_hilite_linestr_gather } from './botl.js';
import { stateShared } from './state.js';
import { custom_glyph_field, custom_glyph_overrides, purge_custom_entries } from './glyphs.js';

const PERSISTENT_INVENTORY_MODES = [
    ["none", 0],
    ["all except gold", 1],
    ["full including gold", 2],
    ["all except gold with unused letters", 5],
    ["full including gold with unused letters", 6],
    ["items in use", 8],
];
function loadSymbolSet(name, slot) {
    if (name) return Symbols.load_symset(name, slot);
    Symbols.clear_symsetentry(slot, true);
    (slot ? Symbols.init_rogue_symbols : Symbols.init_primary_symbols)();
}
const customGlyphOverrides = slot => ({
    enc: () => custom_glyph_overrides(slot),
    dec: (rows, ctx, state) => {
        const field = custom_glyph_field(slot), selectedSet = state.gs.symset[slot].name;
        if (!rows?.length && !custom_glyph_overrides(slot).length) { delete state[field]; return; }
        purge_custom_entries(slot, false);
        delete state[field];
        if (rows?.length) {
            const copy = rows.map(row => ({ ...row }));
            stateShared(copy);
            state[field] = copy;
        }
        const otherSets = new Set((rows ?? []).map(row => row.symbolSet));
        otherSets.delete(selectedSet);
        for (const symbolSet of [...otherSets, selectedSet]) loadSymbolSet(symbolSet, slot);
    },
});
export function validateRulesAndSymbols(flags, { menuColorRules, primarySymbolOverrides = [], rogueSymbolOverrides = [] }) {
    for (const { colorSpec } of menuColorRules ?? []) {
        const [color, attribute = 'none'] = colorSpec.split(/&(.*)/s);
        menuColor.dec(color);
        menuAttribute.dec(attribute);
    }
    for (const rules of [flags?.autopickupExceptions, flags?.messageRules, menuColorRules])
        for (const { pattern } of rules ?? []) regcomp(nativeText.dec(pattern));
    for (const { symbol } of [...primarySymbolOverrides, ...rogueSymbolOverrides]) symbolNames.dec(symbol);
}

const SYM_CONTROL = 1, SYM_BOULDER = 2, SYM_X_OFFSET = 190;
const symbols = Symbols.LOADSYMS.filter(sp => sp.range !== SYM_CONTROL);
export const symbolNames = choice(symbols.map(sp => sp.name), symbols.map(sp => sp.idx));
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
        for (const { symbol, codePoint } of wire) state.go[field][symbolNames.dec(symbol)] = codePoint;
    },
}, `_livesnapSymbolOverrideOrder.${field}`, row => row.symbol);
const MENU_COLORS = [
    ["black", 0], ["red", 1], ["green", 2], ["brown", 3],
    ["blue", 4], ["magenta", 5], ["cyan", 6], ["gray", 7],
    ["orange", 9], ["light green", 10], ["yellow", 11], ["light blue", 12],
    ["light magenta", 13], ["light cyan", 14], ["white", 15], ["no color", 8],
];
export const menuColor = nativeDefault(choicePairs(MENU_COLORS), 8);
export const menuAttribute = nativeDefault(choicePairs([
    ["none", 0], ["bold", 1], ["dim", 2], ["italic", 3],
    ["underline", 4], ["blink", 5], ["inverse", 7],
]), 7);

const BOULDER_IDX = SYM_X_OFFSET + SYM_BOULDER, BOULDER_DEFAULT = 96;
const boulderCodePoint = state => state._livesnapBoulderCodePoint ?? (state.go?.ov_primary_syms?.[BOULDER_IDX] || BOULDER_DEFAULT);
const portableSymbolSet = slot => ({
    enc: state => state.gs.symset[slot].name ?? null,
    dec: (name, ctx, state) => {
        if ((state.gs.symset[slot].name ?? null) !== name) loadSymbolSet(name, slot);
        if (!slot) state._symsetLoaded = name;
    },
});
const MENU_OBJECT_SYMBOL_MODES = [
    "none", "headers", "entries", "headers and entries",
    "entries without headers", "headers or entries",
];
// 14 DisplayOptionsPresentation — helper codecs:
//   - `portableSymbolSet(0/1)`: `gs.symset[slot].name` (`load_symset` or `clear_symsetentry` + `init_*_symbols` when changed).
//   - `boulderCodePoint`: `ov_primary_syms[BOULDER_IDX] || 96` (init both tables); `symbolOverrides`: skips BOULDER_IDX on primary.
//   - `warningCodePoints`: `gw.warnsyms ?? DEF_WARN` (6); `menuColorRules`: reversed `menu_colorings` + `color_attr_parse_str` + `regcomp`.
//   - `statusConditions`: `CONDTESTS`/`cond_enabled_arr()` -> `game._condEnabled`;
//     `statusHighlightRules`: `status_hilite_linestr_gather()` (js/botl.js) <-> `store_status_hilite()` (js/options.js).
const STATUS_CONDITION_KEYS = [
    "barehanded", "blind", "busy", "conf", "deaf", "iron", "fly", "foodPois", "glowhands", "grab",
    "hallucinat", "held", "ice", "lava", "levitate", "paralyzed", "ride", "sleep", "slime", "slip",
    "stone", "strngl", "stun", "submerged", "termIll", "tethered", "trap", "unconscious", "woundedlegs", "holding",
];
const DEF_WARN_LOOKUP_ALIASES = [48, 49, 50, 51, 52, 53];
export const DISPLAY_OPTIONS = [
    ...fieldsOf(bool, {
        useColor: ["wc_color", nativeTrue, true],
        useInverse: ["wc_inverse", nativeTrue, true],
        customColors: ["customcolors", nativeTrue, true],
        customSymbols: ["customsymbols", nativeTrue, true],
        primarySymbolSet: ["", portableSymbolSet(0), null],
        rogueSymbolSet: ["", portableSymbolSet(1), null],
        boulderCodePoint: ["", {
            enc: boulderCodePoint,
            dec: (wire, ctx, state) => {
                state._livesnapBoulderCodePoint = wire;
                Symbols.init_ov_primary_symbols();
                Symbols.init_ov_rogue_symbols();
                if (wire !== BOULDER_DEFAULT) state.go.ov_primary_syms[BOULDER_IDX] = state.go.ov_rogue_syms[BOULDER_IDX] = wire;
            },
        }, BOULDER_DEFAULT],
        primarySymbolOverrides: ["", symbolOverrides('ov_primary_syms', Symbols.init_ov_primary_symbols), []],
        rogueSymbolOverrides: ["", symbolOverrides('ov_rogue_syms', Symbols.init_ov_rogue_symbols), []],
        warningCodePoints: ["", {
            enc: state => (state.gw?.warnsyms ?? DEF_WARN_LOOKUP_ALIASES).slice(0, DEF_WARN_LOOKUP_ALIASES.length),
            dec: (wire, ctx, state) => { (state.gw ??= {}).warnsyms = wire.slice(); },
        }, DEF_WARN_LOOKUP_ALIASES],
        primaryCustomGlyphOverrides: ["", customGlyphOverrides(0), []],
        rogueCustomGlyphOverrides: ["", customGlyphOverrides(1), []],
        hitPointBar: "wc2_hitpointbar",
        statusLines: ["wc2_statuslines", choicePairs([["two", 2], ["three", 3]]), "two"],
        statusHighlightTurns: ["hilite_delta", int, 0],
        statusHighlightRules: ["", {
            enc: () => status_hilite_linestr_gather().map(line => nativeText.enc(line.str)),
            dec: (rules, ctx, game) => {
                game.status_field_hilites = [];
                game.status_condition_hilites = [];
                for (const rule of rules) Options.store_status_hilite(nativeText.dec(rule));
            },
        }, []],
        statusConditions: ["", orderedSet({
            enc: () => STATUS_CONDITION_KEYS.filter((_, i) => Options.cond_enabled_arr()[i]),
            dec: (keys, ctx, state) => {
                state._condEnabled = STATUS_CONDITION_KEYS.map(name => keys.includes(name));
                for (const name of STATUS_CONDITION_KEYS) state.flags[`cond_${name}`] = keys.includes(name);    // the word the status line reads
            },
        }, '_livesnapStatusConditionOrder'), [
            "blind", "conf", "deaf", "iron", "fly", "foodPois", "grab", "hallucinat",
            "lava", "levitate", "ride", "slime", "stone", "strngl", "stun", "termIll",
        ]],
    }, 'iflags'),
    ['statusConditionSort', 'condmenu_sortorder', choice(["alphabetical","ranking"]), "alphabetical"],
    ...fieldsOf(bool, {
        persistentInventory: "perm_invent",
        persistentInventoryMode: ["perminv_mode", choicePairs(PERSISTENT_INVENTORY_MODES), "none"],
        menuHeadingColor: ["menu_headings.color", menuColor, "no color"],
        menuHeadingAttribute: ["menu_headings.attr", menuAttribute, "inverse"],
        menuObjectSymbols: ["menuobjsyms", nativeDefault(choice(MENU_OBJECT_SYMBOL_MODES), 4), "entries without headers"],
        menuOverlay: ["menu_overlay", nativeTrue, true],
        useMenuColor: "use_menu_color",
        menuColorRules: ["", {
            enc: state => (state.menu_colorings ?? []).toReversed().map(record => ({
                pattern: nativeText.enc(record.origstr ?? record.match.source),
                colorSpec: Colors.clr2colorname(record.color) + (record.attr ? `&${Colors.attr2attrname(record.attr)}` : ''),
            })),
            dec: (wire, ctx, state) => {
                state.menu_colorings = wire.length ? wire.toReversed().map(({ pattern, colorSpec }) => {
                    const colorAndAttr = {};
                    if (!Colors.color_attr_parse_str(colorAndAttr, colorSpec)) throw new Error(`livesnap: invalid menuColorRule ${colorSpec}`);
                    const patternText = nativeText.dec(pattern);
                    return { match: regcomp(patternText), color: colorAndAttr.color, attr: colorAndAttr.attr, origstr: patternText };
                }) : null;
            },
        }, []],
        topScoresWindow: "toptenwin",
    }, 'iflags'),
];
const COORD_DISPLAY = choicePairs([
    ["none", "n"], ["map", "m"], ["compass", "c"], ["full compass", "f"], ["screen", "s"],
]);
export const MAP_WINDOW = fieldsOf(bool, {
    highlightPets: "wc_hilite_pet",
    highlightObjectPiles: "hilite_pile",
    useLocationMenus: "getloc_usemenu",
    coordinateDisplay: ["getpos_coords", {
        enc: value => COORD_DISPLAY.enc(value || 'n'),
        dec: COORD_DISPLAY.dec,
    }, "none"],
    locationFilter: ["getloc_filter", choice(["none","view","area"]), "none"],
    skipSimilarTerrain: "getloc_moveskip",
    petHighlightAttribute: ["wc2_petattr", menuAttribute, "inverse"],
}, 'iflags');
