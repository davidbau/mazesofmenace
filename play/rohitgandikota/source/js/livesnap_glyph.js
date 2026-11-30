// FIELDS RememberedGlyph; include/display.h glyph_offsets and glyph macros.
// Semantic memory is independent from terrain, live entities and the screen.
import * as C from './const.js';
import { cmap_names as S, defsyms } from './drawing_data.js';
import { ONAMES } from './objects_data.js';
import { requireNative as check } from './livesnap_native.js';

const wallBases = { main: C.GLYPH_CMAP_MAIN_OFF, Mines: C.GLYPH_CMAP_MINES_OFF,
    Gehennom: C.GLYPH_CMAP_GEH_OFF, 'Fort Ludios': C.GLYPH_CMAP_KNOX_OFF, Sokoban: C.GLYPH_CMAP_SOKO_OFF };
const monsterBases = { normal: [C.GLYPH_MON_MALE_OFF, C.GLYPH_MON_FEM_OFF],
    pet: [C.GLYPH_PET_MALE_OFF, C.GLYPH_PET_FEM_OFF],
    ridden: [C.GLYPH_RIDDEN_MALE_OFF, C.GLYPH_RIDDEN_FEM_OFF],
    detected: [C.GLYPH_DETECT_MALE_OFF, C.GLYPH_DETECT_FEM_OFF] };
const altars = ['unaligned', 'chaotic', 'neutral', 'lawful', null];
const monCount = C.GLYPH_MON_FEM_OFF - C.GLYPH_MON_MALE_OFF;
const objCount = C.GLYPH_CMAP_STONE_OFF - C.GLYPH_OBJ_OFF;
const terrain = (symbol, wallSet = null, altarAlignment = null) => ({ kind: 'terrain', symbol, wallSet, altarAlignment });

// include/display.h cmap_to_glyph, for caches predating numeric glyph IDs.
export function levelWallSet(root, address) {
    if (address.dnum === root.mines_dnum) return 'Mines';
    if (root.dungeons[address.dnum].flags.hellish) return 'Gehennom';
    if (address.dnum === root.knox_level?.dnum && address.dlevel === root.knox_level.dlevel) return 'Fort Ludios';
    return address.dnum === root.sokoban_dnum ? 'Sokoban' : 'main';
}
function baseIndex(tables, kind, key, count) {
    const index = tables.index(kind, key);
    check(index < count, key, 'native glyph numbering does not yet include this extension type'); return index;
}
function cmapNumber(cmap, wallSet, altarAlignment) {
    if (cmap === S.S_stone) return C.GLYPH_CMAP_STONE_OFF;
    if (cmap >= S.S_vwall && cmap <= S.S_trwall) {
        check(Object.hasOwn(wallBases, wallSet), 'rememberedGlyph.wallSet', 'wall glyph requires its saved branch set');
        return wallBases[wallSet] + cmap - S.S_vwall;
    }
    if (cmap < S.S_altar) return C.GLYPH_CMAP_A_OFF + cmap - S.S_ndoor;
    if (cmap === S.S_altar) return C.GLYPH_ALTAR_OFF + altars.indexOf(altarAlignment);
    if (cmap < S.S_arrow_trap + C.MAXTCHARS) return C.GLYPH_CMAP_B_OFF + cmap - S.S_grave;
    check(cmap >= S.S_digbeam && cmap <= S.S_goodpos, 'rememberedGlyph.symbol', 'transient glyph is not saved map memory');
    return C.GLYPH_CMAP_C_OFF + cmap - S.S_digbeam;
}

export function projectGlyphNumber(r, tables) {
    switch (r.kind) {
    case 'unexplored': return C.GLYPH_UNEXPLORED_OFF;
    case 'nothing': return C.GLYPH_NOTHING_OFF;
    case 'invisible monster': return C.GLYPH_INVIS_OFF;
    case 'warning': return C.GLYPH_WARNING_OFF + r.level;
    case 'monster': return monsterBases[r.presentation][Number(r.gender === 'female')]
        + baseIndex(tables, 'monster', r.species, monCount);
    case 'trap': return C.GLYPH_TRAP_OFF + tables.index('trap', r.trap) - 1;
    case 'terrain': return cmapNumber(tables.index('mapSymbol', r.symbol), r.wallSet, r.altarAlignment);
    case 'object': {
        const d = r.detail, pile = r.pileTop;
        if (d.kind === 'corpse') return (pile ? C.GLYPH_BODY_PILETOP_OFF : C.GLYPH_BODY_OFF)
            + baseIndex(tables, 'monster', d.species, monCount);
        if (d.kind === 'statue') return (d.gender === 'female'
            ? (pile ? C.GLYPH_STATUE_FEM_PILETOP_OFF : C.GLYPH_STATUE_FEM_OFF)
            : (pile ? C.GLYPH_STATUE_MALE_PILETOP_OFF : C.GLYPH_STATUE_MALE_OFF))
            + baseIndex(tables, 'monster', d.species, monCount);
        const kind = d.kind === 'object class' ? 'objectClass' : d.kind === 'appearance' ? 'objectAppearance' : 'object';
        const key = d.object ?? d.objectClass ?? d.appearance;
        return (pile ? C.GLYPH_OBJ_PILETOP_OFF : C.GLYPH_OBJ_OFF) + baseIndex(tables, kind, key, objCount);
    }
    default: check(false, 'rememberedGlyph', 'unknown remembered glyph kind');
    }
}

export function captureGlyphNumber(g, tables) {
    if (g === -1 || g === C.GLYPH_UNEXPLORED_OFF) return { kind: 'unexplored' };
    if (g === C.GLYPH_NOTHING_OFF) return { kind: 'nothing' };
    if (g === C.GLYPH_INVIS_OFF) return { kind: 'invisible monster' };
    for (const [presentation, bases] of Object.entries(monsterBases))
        for (let sex = 0; sex < 2; sex++) if (g >= bases[sex] && g < bases[sex] + monCount)
            return { kind: 'monster', species: tables.key('monster', g - bases[sex]), gender: sex ? 'female' : 'male', presentation };
    for (const [base, kind, pileTop, gender] of [
        [C.GLYPH_BODY_OFF, 'corpse', false], [C.GLYPH_BODY_PILETOP_OFF, 'corpse', true],
        [C.GLYPH_STATUE_MALE_OFF, 'statue', false, 'male'], [C.GLYPH_STATUE_FEM_OFF, 'statue', false, 'female'],
        [C.GLYPH_STATUE_MALE_PILETOP_OFF, 'statue', true, 'male'], [C.GLYPH_STATUE_FEM_PILETOP_OFF, 'statue', true, 'female'],
    ]) if (g >= base && g < base + monCount) return { kind: 'object', pileTop,
        detail: { kind, species: tables.key('monster', g - base), ...(gender ? { gender } : {}) } };
    for (const [base, pileTop] of [[C.GLYPH_OBJ_OFF, false], [C.GLYPH_OBJ_PILETOP_OFF, true]]) {
        if (g < base || g >= base + objCount) continue;
        const index = g - base;
        const generic = tables.registry.enums.objectClass.find(r => r.cIndex === index);
        const appearance = tables.registry.enums.objectAppearance.find(r => r.cIndex === index);
        return { kind: 'object', pileTop, detail: generic ? { kind: 'object class', objectClass: generic.key }
            : appearance ? { kind: 'appearance', appearance: appearance.key }
            : { kind: 'object', object: tables.key('object', index) } };
    }
    if (g >= C.GLYPH_WARNING_OFF && g < C.GLYPH_WARNING_OFF + 6) return { kind: 'warning', level: g - C.GLYPH_WARNING_OFF };
    if (g === C.GLYPH_CMAP_STONE_OFF) return terrain(tables.key('mapSymbol', S.S_stone));
    for (const [set, base] of Object.entries(wallBases))
        if (g >= base && g <= base + S.S_trwall - S.S_vwall)
            return terrain(tables.key('mapSymbol', S.S_vwall + g - base), set);
    if (g >= C.GLYPH_ALTAR_OFF && g < C.GLYPH_ALTAR_OFF + 5)
        return terrain(tables.key('mapSymbol', S.S_altar), null, altars[g - C.GLYPH_ALTAR_OFF]);
    if (g >= C.GLYPH_TRAP_OFF && g < C.GLYPH_TRAP_OFF + C.MAXTCHARS)
        return { kind: 'trap', trap: tables.key('trap', g - C.GLYPH_TRAP_OFF + 1) };
    for (const [base, first, last] of [[C.GLYPH_CMAP_A_OFF, S.S_ndoor, S.S_brdnladder],
        [C.GLYPH_CMAP_B_OFF, S.S_grave, S.S_arrow_trap - 1], [C.GLYPH_CMAP_C_OFF, S.S_digbeam, S.S_goodpos]])
        if (g >= base && g <= base + last - first) return terrain(tables.key('mapSymbol', first + g - base));
    check(false, 'rememberedGlyph', `native glyph ${g} is transient or unsupported`);
}

// symbols is the already installed showsyms table. Native memories store a
// rendered cache alongside the glyph descriptor; this performs only lookups.
export function projectRememberedGlyph(r, tables, symbols) {
    const glyphnum = projectGlyphNumber(r, tables);
    let glyph, ch, color = 8, decgfx = false;
    if (r.kind === 'terrain' || r.kind === 'trap') {
        const cmap = r.kind === 'terrain' ? tables.index('mapSymbol', r.symbol) : S.S_arrow_trap + tables.index('trap', r.trap) - 1;
        const sym = symbols.P[cmap];
        check(sym, 'symbols', 'installed map symbol is absent');
        ch = sym.ch; decgfx = !!sym.dec; color = defsyms[cmap].color;
        glyph = { kind: 'cmap', cmap, glyphnum };
    } else if (r.kind === 'monster') {
        const mnum = tables.index('monster', r.species), mon = tables.mons[mnum];
        ch = symbols.M[mon.mlet]; color = mon.mcolor;
        glyph = { kind: 'mon', mnum, female: r.gender === 'female', detected: r.presentation === 'detected', glyphnum };
    } else if (r.kind === 'object') {
        const d = r.detail, statue = d.kind === 'statue', body = d.kind === 'corpse';
        const otyp = statue ? ONAMES.STATUE : body ? ONAMES.CORPSE : tables.index(d.kind === 'appearance' ? 'objectAppearance'
            : d.kind === 'object class' ? 'objectClass' : 'object', d.object ?? d.appearance ?? d.objectClass);
        const o = tables.objects[otyp], corpsenm = statue || body ? tables.index('monster', d.species) : -1;
        ch = statue ? symbols.M[tables.mons[corpsenm].mlet] : otyp === ONAMES.BOULDER ? symbols.X[2] : symbols.O[o.oc_class];
        color = body ? tables.mons[corpsenm].mcolor : o.oc_color;
        glyph = { kind: 'obj', otyp, oclass: o.oc_class, corpsenm, statue, body,
            generic: d.kind === 'object class', pile: !!r.pileTop, glyphnum };
    } else if (r.kind === 'warning') {
        ch = symbols.W[r.level]; color = C.def_warnsyms[r.level].color; glyph = { kind: 'warn', wl: r.level, glyphnum };
    } else {
        const kind = r.kind === 'invisible monster' ? 'invis' : r.kind;
        ch = symbols.X[kind === 'nothing' ? 0 : kind === 'unexplored' ? 1 : 3]; glyph = { kind, glyphnum };
    }
    check(typeof ch === 'string' && ch.length > 0, 'rememberedGlyph', 'installed glyph symbol is absent');
    return { ch, color, decgfx, glyph };
}

export function captureRememberedGlyph(cell, tables, wallSet) {
    if (cell === undefined) return { kind: 'unexplored' };
    // display.c unmap/forgetting clears memory to cmap_to_glyph(S_stone).
    if (cell === null) return terrain(tables.key('mapSymbol', S.S_stone));
    const g = cell.glyph;
    check(g, 'rememberedGlyph', 'cached cell has no glyph identity');
    if (g.glyphnum !== undefined) return captureGlyphNumber(g.glyphnum, tables);
    if (g.kind === 'cmap') return captureGlyphNumber(cmapNumber(g.cmap, wallSet, g.cmap === S.S_altar ? 'neutral' : null), tables);
    if (g.kind === 'invis') return { kind: 'invisible monster' };
    if (g.kind === 'nothing' || g.kind === 'unexplored') return { kind: g.kind };
    if (g.kind === 'warn') return { kind: 'warning', level: g.wl };
    check(false, 'rememberedGlyph', 'native producer omitted a required saved glyph identity');
}
