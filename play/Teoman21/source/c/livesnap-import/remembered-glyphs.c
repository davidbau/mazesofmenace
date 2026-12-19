/* ---- RememberedGlyph (sections 5.1, 8.2) --------------------------------- */

static int
read_remembered_glyph(struct jv *g)
{
    const char *k = get_str(g, "kind"), *s;

    if (!k || !strcmp(k, "unexplored"))
        return GLYPH_UNEXPLORED;
    if (!strcmp(k, "nothing"))
        return GLYPH_NOTHING;
    if (!strcmp(k, "invisible monster"))
        return GLYPH_INVISIBLE;
    if (!strcmp(k, "warning"))
        return warning_to_glyph(get_int(g, "level"));
    if (!strcmp(k, "trap"))
        return cmap_to_glyph(trap_to_defsym(key_index(LSK_TRAP, get_str(g, "trap"))));
    if (!strcmp(k, "terrain")) {
        static const char *const sets[] = { "main", "Mines", "Gehennom",
                                            "Fort Ludios", "Sokoban" };
        static const char *const altars[] = { "unaligned", "chaotic",
                                              "neutral", "lawful" };
        int cmap = key_index(LSK_MAPSYM, get_str(g, "symbol")), set, a;

        if (cmap == S_altar) {
            a = key_index_in(altars, SIZE(altars), get_str(g, "altarAlignment"));
            return GLYPH_ALTAR_OFF + (a < 0 ? 4 : a);
        }
        if (cmap >= S_vwall && cmap <= S_trwall) {
            set = key_index_in(sets, SIZE(sets), get_str(g, "wallSet"));
            return GLYPH_CMAP_MAIN_OFF + (set < 0 ? 0 : set)
                       * (S_trwall - S_vwall + 1) + cmap - S_vwall;
        }
        return cmap < 0 ? GLYPH_UNEXPLORED : cmap_to_glyph(cmap);
    }
    if (!strcmp(k, "monster")) {
        int mndx = mndx_of(get_str(g, "species"));
        boolean fem = (s = get_str(g, "gender")) && !strcmp(s, "female");

        s = get_str(g, "presentation");
        if (mndx < LOW_PM)
            mndx = PM_GIANT_ANT;
        return mndx + (!s || !strcmp(s, "normal")
                       ? (fem ? GLYPH_MON_FEM_OFF : GLYPH_MON_MALE_OFF)
                       : !strcmp(s, "pet")
                         ? (fem ? GLYPH_PET_FEM_OFF : GLYPH_PET_MALE_OFF)
                       : !strcmp(s, "ridden")
                         ? (fem ? GLYPH_RIDDEN_FEM_OFF : GLYPH_RIDDEN_MALE_OFF)
                         : (fem ? GLYPH_DETECT_FEM_OFF : GLYPH_DETECT_MALE_OFF));
    }
    if (!strcmp(k, "object")) {
        struct jv *d = json_member(g, "detail");
        boolean top = get_bool(g, "pileTop");
        const char *dk = get_str(d, "kind");
        int mndx = mndx_of(get_str(d, "species")), otyp;

        if (dk && !strcmp(dk, "corpse"))
            return mndx + (top ? GLYPH_BODY_PILETOP_OFF : GLYPH_BODY_OFF);
        if (dk && !strcmp(dk, "statue")) {
            boolean fem = (s = get_str(d, "gender")) && !strcmp(s, "female");

            return mndx + (fem ? (top ? GLYPH_STATUE_FEM_PILETOP_OFF
                                      : GLYPH_STATUE_FEM_OFF)
                               : (top ? GLYPH_STATUE_MALE_PILETOP_OFF
                                      : GLYPH_STATUE_MALE_OFF));
        }
        if (dk && !strcmp(dk, "object class"))
            otyp = key_index(LSK_OBJCLASS, get_str(d, "objectClass")); /* generic [n] */
        else
            otyp = otyp_of(get_str(d, dk && !strcmp(dk, "appearance")
                                     ? "appearance" : "object"));
        if (otyp < 0)
            otyp = STRANGE_OBJECT;
        return otyp + (top ? GLYPH_OBJ_PILETOP_OFF : GLYPH_OBJ_OFF);
    }
    return GLYPH_UNEXPLORED;
}
