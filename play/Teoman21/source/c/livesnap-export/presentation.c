/* ---- the presentation part ---------------------------------------------- */

/* A square of the map window: a RememberedGlyph, or a square of the box
   drawn around an engulfed hero. */
static void
put_drawn_glyph(int glyph)
{
    if (!glyph_is_swallow(glyph)) {
        put_remembered_glyph(glyph);
        return;
    }
    begin_map();
    field_str("kind", "swallow");
    field_str("species", monster_key((glyph - GLYPH_SWALLOW_OFF) >> 3));
    field_str("symbol", table_entry(LSK_MAPSYM, LSK_MAPSYM_N,
                     S_sw_tl + glyph_to_swallow(glyph)));
    end_map();
}

/* The map window's options (FIELDS.md mapWindow): pet and pile
   highlighting, and how map-location prompts move and describe. */
static void
put_map_window(void)
{
    static const char *const filters[] = { "none", "view", "area" };
    static const char *const attributes[] = { /* by ATR_ number (wintype.h) */
        "none", "bold", "dim", "italic", "underline", "blink", 0, "inverse"
    };
    const char *coords;

    switch (iflags.getpos_coords) {
    case GPCOORDS_MAP: coords = "map"; break;
    case GPCOORDS_COMPASS: coords = "compass"; break;
    case GPCOORDS_COMFULL: coords = "full compass"; break;
    case GPCOORDS_SCREEN: coords = "screen"; break;
    default: coords = "none"; break;
    }
    key("mapWindow");
    begin_map();
    field_bool("highlightPets", iflags.hilite_pet);
    field_bool("highlightObjectPiles", iflags.hilite_pile);
    field_bool("useLocationMenus", iflags.getloc_usemenu);
    field_str("coordinateDisplay", coords);
    field_str("locationFilter", filters[iflags.getloc_filter]);
    field_bool("skipSimilarTerrain", iflags.getloc_moveskip);
    field_str("petHighlightAttribute", attributes[iflags.wc2_petattr]);
    end_map();
}

static void
put_presentation(void)
{
    coordxy x, y;
    long shown;

    begin_map();
    field_str("format", "nethack-livesnap-presentation-1");
    field_int("schemaVersion", 1);
    field_str("partId", "presentation");
    key("terminal");
    begin_map();
    field_int("columns", 80), field_int("rows", 24);
    end_map();
    key("messageWindow");
    begin_map();
    key("currentMessages");
    begin_list();
    if (ttyDisplay->toplin != TOPLINE_EMPTY)
        value_message_window();
    end_list();
    field_bool("requiresAcknowledgement", ttyDisplay->toplin == TOPLINE_NEED_MORE);
    key("stagedMessages");
    begin_list();
    if (*gt.toplines)
        value_str(gt.toplines);
    end_list();
    end_map();
    put_map_window();
    key("displayOptions");
    begin_map();
    field_str("primarySymbolSet", gs.symset[PRIMARYSET].name);
    end_map();
    key("drawnGlyphs");
    begin_list();
    for (y = 0; y < ROWNO; y++)
        for (x = 1; x < COLNO; x++)
            if (gg.gbuf[y][x].glyphinfo.glyph != levl[x][y].glyph) {
                begin_map();
                field_int("x", x), field_int("y", y);
                key("glyph"), put_drawn_glyph(gg.gbuf[y][x].glyphinfo.glyph);
                end_map();
            }
    end_list();
    /* the turn the status line shows, when a run's last step left it
       behind (moveloop() skips the time update while running) */
    shown = gb.blstats[gn.now_or_before_idx][BL_TIME].a.a_long;
    if (flags.time && shown != svm.moves)
        field_int64("statusTimeShown", shown);
    end_map();
}
