/* ---- 13. reflections (api.map.reflect) --------------------------------- */

#define EXT_MAX_REFLECTIONS 16
static struct reflection {
    coordxy sx, sy, tx, ty;
    int shown;          /* the glyph it last painted, or NO_GLYPH */
} reflections[EXT_MAX_REFLECTIONS];
static int nreflections = 0;

/* what the overlay at (tx, ty) shows, or NO_GLYPH */
static int
reflected_glyph(struct reflection *rf)
{
    struct monst *m;
    struct obj *o;

    if (u.ux == rf->sx && u.uy == rf->sy) /* hallucinated too (API.md) */
        return Hallucination
                   ? monnum_to_glyph(random_monster(rn2_on_display_rng), Ugender)
                   : hero_glyph;
    if ((m = m_at(rf->sx, rf->sy)) != 0)
        return mon_to_glyph(m, rn2_on_display_rng);
    if ((o = svl.level.objects[rf->sx][rf->sy]) != 0)
        return obj_to_glyph(o, rn2_on_display_rng);
    return NO_GLYPH;
}

static void
show_reflection(struct reflection *rf)
{
    int g = reflected_glyph(rf);

    if (g != NO_GLYPH) {
        show_glyph(rf->tx, rf->ty, g);
        rf->shown = g;
    } else if (rf->shown != NO_GLYPH && !slide.on) {
        /* the source emptied: the target shows what it would without the
           overlay (API.md reflect) */
        rf->shown = NO_GLYPH;
        newsym(rf->tx, rf->ty);
    }
}

/* flush_screen(): overlays are recomputed on every flush */
void
ext_refresh_reflections(void)
{
    int i;

    for (i = 0; i < nreflections; i++)
        show_reflection(&reflections[i]);
}

/* Livesnap restore (livesnap-import.c): the active level's overlays come
   back from the module state that lists them (API.md level.reflectionState),
   without module code; the first redraw paints them. */
void
ext_restore_reflections(void)
{
    char *s = js_ext_query("reflections", 0, 0), *p = s;
    int sx, sy, tx, ty, n;

    nreflections = 0;
    while (p && (p = strchr(p, '[')) != 0) {
        if (sscanf(p, "[%d,%d,%d,%d]%n", &sx, &sy, &tx, &ty, &n) == 4
            && nreflections < EXT_MAX_REFLECTIONS) {
            reflections[nreflections].sx = sx, reflections[nreflections].sy = sy;
            reflections[nreflections].tx = tx, reflections[nreflections].ty = ty;
            reflections[nreflections].shown = NO_GLYPH;
            nreflections++;
            p += n;
        } else {
            p++;
        }
    }
    free(s);
}

/* goto_level(), after level_leave: the overlays are transient */
void
ext_clear_reflections(void)
{
    nreflections = 0;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_reflect(int sx, int sy, int tx, int ty)
{
    int i;

    for (i = 0; i < nreflections; i++)
        if (reflections[i].tx == tx && reflections[i].ty == ty)
            break;
    if (i == nreflections) {
        if (nreflections >= EXT_MAX_REFLECTIONS)
            return 0;
        nreflections++;
    }
    reflections[i].sx = sx, reflections[i].sy = sy;
    reflections[i].tx = tx, reflections[i].ty = ty;
    reflections[i].shown = NO_GLYPH;
    if (reflected_glyph(&reflections[i]) == NO_GLYPH) {
        newsym(tx, ty);
        return 0;
    }
    show_reflection(&reflections[i]);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_unreflect(int tx, int ty)
{
    int i;

    for (i = 0; i < nreflections; i++)
        if (reflections[i].tx == tx && reflections[i].ty == ty) {
            reflections[i] = reflections[--nreflections];
            break;
        }
    newsym(tx, ty);
    return 1;
}
