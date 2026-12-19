/* ---- the presentation part: the screen the exporter showed ---------------- */

/* the record's map memory, kept through the redraw: newsym() refreshes the
   memory of every square in view (its glyph, the terrain last seen there,
   the directions it was seen from), even one the hero had not looked at
   again since it changed (a pet placed after the screen was drawn) */
static struct kept_square {
    int glyph;        /* the remembered glyph */
    schar terrain;    /* lastseentyp: the terrain last seen there */
    uchar seenv;      /* the directions it has been seen from */
} kept_memory[COLNO][ROWNO];

static void
keep_memory(boolean restore)
{
    coordxy x, y;

    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            struct kept_square *k = &kept_memory[x][y];

            if (restore) {
                levl[x][y].glyph = k->glyph;
                svl.lastseentyp[x][y] = k->terrain;
                levl[x][y].seenv = k->seenv;
            } else {
                k->glyph = levl[x][y].glyph;
                k->terrain = svl.lastseentyp[x][y];
                k->seenv = levl[x][y].seenv;
            }
        }
}

static int
read_drawn_glyph(struct jv *g)
{
    const char *k = get_str(g, "kind");

    if (!k || strcmp(k, "swallow"))
        return read_remembered_glyph(g);
    return GLYPH_SWALLOW_OFF + (mndx_of(get_str(g, "species")) << 3)
           + key_index(LSK_MAPSYM, get_str(g, "symbol")) - S_sw_tl;
}

/* The map window's options (FIELDS.md mapWindow), before the redraw. */
static void
read_map_window(struct jv *mw)
{
    static const char *const filters[] = { "none", "view", "area" };
    static const char *const coords[] = { "none", "map", "compass", "full compass", "screen" };
    static const char coord_codes[] = { GPCOORDS_NONE, GPCOORDS_MAP, GPCOORDS_COMPASS,
                                        GPCOORDS_COMFULL, GPCOORDS_SCREEN };
    static const char *const attributes[] = {
        "none", "bold", "dim", "italic", "underline", "blink", 0, "inverse"
    };
    int i;

    iflags.hilite_pet = get_bool(mw, "highlightPets");
    iflags.hilite_pile = get_bool(mw, "highlightObjectPiles");
    iflags.getloc_usemenu = get_bool(mw, "useLocationMenus");
    i = key_index_in(coords, SIZE(coords), get_str(mw, "coordinateDisplay"));
    iflags.getpos_coords = coord_codes[max(i, 0)];
    iflags.getloc_filter = max(key_index_in(filters, SIZE(filters), get_str(mw, "locationFilter")), 0);
    iflags.getloc_moveskip = get_bool(mw, "skipSimilarTerrain");
    i = key_index_in(attributes, SIZE(attributes), get_str(mw, "petHighlightAttribute"));
    iflags.wc2_petattr = i < 0 ? ATR_INVERSE : i;
}

/* Every square shows its drawnGlyphs entry, or else its remembered glyph;
   without a list (null) the redraw stands. */
static void
read_drawn_glyphs(struct jv *drawn)
{
    coordxy x, y;
    int i;

    if (drawn->t != 'a')
        return;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++)
            show_glyph(x, y, levl[x][y].glyph);
    for (i = 0; i < jlen(drawn); i++) {
        struct jv *e = json_element(drawn, i);

        show_glyph(get_int(e, "x"), get_int(e, "y"), read_drawn_glyph(json_member(e, "glyph")));
    }
}

/* The turn the status line shows, when a run's last step left it behind:
   timebot() with moves equal to it. */
static void
read_status_time(struct jv *shown)
{
    long now = svm.moves;

    if (shown->t != 'n' && shown->t != 's')
        return;
    svm.moves = jnum(shown);
    gu.update_all = TRUE;
    timebot();
    gu.update_all = FALSE;
    svm.moves = now;
}
