// display.h uses the display RNG for both detection and a visible mount.
// Resolve an extension's prototype only when showing the real monster.
export function monsterGlyph(C, mon, random, male=C.GLYPH_MON_MALE_OFF, female=C.GLYPH_MON_FEM_OFF) {
    const props = C.field(C.u, 'you', 'uprops').address, size = C.sizes['struct prop'];
    const resist = props + C.HALLUC_RES * size;
    let species;
    if (C.field(props + C.HALLUC * size, 'prop', 'intrinsic').value
        && !C.field(resist, 'prop', 'intrinsic').value && !C.field(resist, 'prop', 'extrinsic').value) {
        species = random(C.NUMMONS);
    } else {
        species = C.field(C.field(mon, 'monst', 'data').value, 'permonst', 'pmidx').value;
        if (species >= C.NUMMONS && C.extensionGlyphIndex) species = C.extensionGlyphIndex('monster', species);
    }
    return species + (C.field(mon, 'monst', 'female').value ? female : male);
}
