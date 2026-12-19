/* ---- 5. map descriptions ---------------------------------------------- */

struct map_description {
    struct map_description *next;
    d_level lev;
    coordxy x, y;
    short sym;          /* defsyms index + 1, or -(literal char), or 0 */
    short color;        /* CLR_*, or NO_COLOR for the background's own */
    char text[161];
};
static struct map_description *descs = 0;
int ext_ndescs = 0;

static struct map_description *
desc_at(coordxy x, coordxy y)
{
    struct map_description *d;

    for (d = descs; d; d = d->next)
        if (d->x == x && d->y == y && on_level(&d->lev, &u.uz))
            return d;
    return 0;
}

static int
set_desc(coordxy x, coordxy y, const char *text, int sym, int color)
{
    struct map_description *d = desc_at(x, y), **pp;

    if (!text) {
        if (!d)
            return 0;
        for (pp = &descs; *pp != d; pp = &(*pp)->next)
            ;
        *pp = d->next;
        free(d);
        ext_ndescs--;
        return 1;
    }
    if (!d) {
        d = (struct map_description *) alloc(sizeof *d);
        d->next = descs, descs = d;
        assign_level(&d->lev, &u.uz);
        d->x = x, d->y = y;
        ext_ndescs++;
    } else if (!strcmp(d->text, text) && d->sym == sym && d->color == color) {
        return 0;
    }
    Strcpy(d->text, text);
    d->sym = sym;
    d->color = color;
    return 1;
}

/* a map symbol by its defsyms name ("S_tree"), for map descriptions;
   symbols.c's loadsyms[] has the names */
extern const struct symparse loadsyms[];

EMSCRIPTEN_KEEPALIVE int
ext_defsym_index(const char *name)
{
    int i;

    for (i = 0; loadsyms[i].range; i++)
        if (loadsyms[i].range == SYM_PCHAR && !strcmp(loadsyms[i].name, name))
            return loadsyms[i].idx;
    return -1;
}

/* api.des.map_description: a second one on a square is an error */
EMSCRIPTEN_KEEPALIVE int
ext_op_des_description(int x, int y, const char *text, int sym, int color)
{
    coordxy cx = x, cy = y;

    build_abscoord(&cx, &cy);
    if (!isok(cx, cy) || desc_at(cx, cy))
        return -1;
    return set_desc(cx, cy, text, sym, color);
}

/* api.map.setDescription; text null clears */
EMSCRIPTEN_KEEPALIVE int
ext_op_set_description(int x, int y, const char *text, int sym, int color)
{
    int changed = set_desc(x, y, text, sym, color);

    if (changed)
        newsym(x, y);
    return changed;
}

/* sym: a map symbol + 1, minus a literal character, or 0 to keep the
   background's own symbol (a description that gives only a color) */
static void
set_symbol(glyph_info *gi, short sym, short color)
{
    if (sym > 0) {
        gi->gm.sym.symidx = sym - 1 + SYM_OFF_P;
        gi->ttychar = gs.showsyms[gi->gm.sym.symidx];
    } else if (sym < 0) {
        gi->ttychar = -sym;
    }
    if (color != NO_COLOR)
        gi->gm.sym.color = color;
}

/* A description changes how its square is drawn when it gives a symbol
   or a color (API.md "Drawing") */
static boolean
desc_drawn(struct map_description *d)
{
    return d && (d->sym || d->color != NO_COLOR);
}

/* map_glyphinfo(): a described square shows its symbol while the glyph
   there is the square's own background */
void
ext_desc_glyphinfo(coordxy x, coordxy y, int glyph, glyph_info *gi)
{
    struct map_description *d;
    int back;

    if (!isok(x, y))
        return;
    if (slide.on && slide.mark[x][y]) { /* a landmark carried by a slide */
        if (slide.mark[x][y] == 2)
            set_symbol(gi, slide.sym[x][y], slide.color[x][y]);
        return;
    }
    if (!ext_ndescs || !desc_drawn(d = desc_at(x, y)))
        return;
    back = back_to_glyph(x, y);
    if (glyph != back
        && !(glyph == cmap_to_glyph(S_darkroom)
             && back == cmap_to_glyph(S_room)))
        return;
    set_symbol(gi, d->sym, d->color);
}


/* farlook: the text in place of a map symbol's explanation */
const char *
ext_desc_text(coordxy x, coordxy y)
{
    struct map_description *d = ext_ndescs ? desc_at(x, y) : 0;

    return d ? d->text : 0;
}
