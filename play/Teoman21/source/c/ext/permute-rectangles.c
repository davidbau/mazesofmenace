/* ---- 12. api.map.permuteRectangles ----------------------------------- */

/* Rectangles of equal size trade places: rectangle i goes to where
   rectangle order[i] - 1 was.  Everything on them moves with them; the
   slide is drawn first (API.md, "Drawing the frames"). */

struct cell_img {
    int glyph;           /* the glyph displayed there */
    schar mark;          /* 1: the landmark below is drawn over it */
    short sym, color;
};

static boolean
open_ground(int glyph)
{
    int c;

    if (!glyph_is_cmap(glyph))
        return FALSE;
    c = glyph_to_cmap(glyph);
    return c == S_stone || c == S_room || c == S_darkroom || c == S_corr
           || c == S_litcorr;
}

/* paint one cell of an image (or nothing's landmark) at (x, y) */
static void
paint(coordxy x, coordxy y, const struct cell_img *c)
{
    if (!isok(x, y))
        return;
    slide.mark[x][y] = c->mark ? 2 : 1;
    slide.sym[x][y] = c->sym;
    slide.color[x][y] = c->color;
    show_glyph(x, y, c->glyph);
}

/* a square back as the map remembers it */
static void
paint_remembered(coordxy x, coordxy y)
{
    if (!isok(x, y))
        return;
    slide.mark[x][y] = 0;
    show_glyph(x, y, levl[x][y].glyph);
}

/* where an image is drawn after frame k of nframes */
static int
slide_offset(int d, int k, int nframes, int step, int nweights,
             const int *weights)
{
    long p = 0, t = 0;
    int i, a = d < 0 ? -d : d;

    if (nweights) {
        for (i = 0; i < nweights; i++) {
            t += weights[i];
            if (i < k)
                p += weights[i];
        }
        a = (int) ((a * p * 2 + t) / (2 * t));
    } else {
        a = min(a, k * step);
    }
    return d < 0 ? -a : a;
}

static boolean
rect_has(const int *r, coordxy x, coordxy y)
{
    return x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
}

/* a structure that a moving rectangle would cut in two */
static boolean
cut_by(const int *r, int lx, int ly, int hx, int hy)
{
    boolean meets = hx >= r[0] && lx < r[0] + r[2] && hy >= r[1]
                    && ly < r[1] + r[3];
    boolean inside = lx >= r[0] && hx < r[0] + r[2] && ly >= r[1]
                     && hy < r[1] + r[3];

    return meets && !inside;
}

#define PERMUTE_OK 0
#define SPLIT_ROOM 1
#define SPLIT_ARRIVAL 2
#define SPLIT_WORM 3
#define SPLIT_TRAP 4
#define SPLIT_PIT 5
#define SPLIT_DRAWBRIDGE 6

static int
permute_refusal(int n, const int *r, const int *order)
{
    int i, k;
    struct monst *m;
    struct trap *t;

    for (i = 0; i < n; i++) {
        const int *ri = &r[4 * i];

        if (order[i] - 1 == i)
            continue;
        for (k = 0; k < svn.nroom; k++)
            if (cut_by(ri, svr.rooms[k].lx - 1, svr.rooms[k].ly - 1,
                       svr.rooms[k].hx + 1, svr.rooms[k].hy + 1))
                return SPLIT_ROOM;
        if (cut_by(ri, svu.updest.lx, svu.updest.ly, svu.updest.hx,
                   svu.updest.hy)
            || cut_by(ri, svd.dndest.lx, svd.dndest.ly, svd.dndest.hx,
                      svd.dndest.hy))
            return SPLIT_ARRIVAL;
        for (m = fmon; m; m = m->nmon)
            if (!DEADMONSTER(m) && m->wormno && rect_has(ri, m->mx, m->my))
                return SPLIT_WORM;
        for (t = gf.ftrap; t; t = t->ntrap) {
            if (rect_has(ri, t->tx, t->ty)
                && ((t->launch.x && !rect_has(ri, t->launch.x, t->launch.y))
                    || (t->teledest.x
                        && !rect_has(ri, t->teledest.x, t->teledest.y))))
                return SPLIT_TRAP;
        }
        if (u.utrap && u.utraptype == TT_PIT && rect_has(ri, u.ux, u.uy)
            && !rect_has(ri, u.ux0, u.uy0))
            ; /* the pit goes with the hero */
        for (coordxy x = ri[0]; x < ri[0] + ri[2]; x++)
            for (coordxy y = ri[1]; y < ri[1] + ri[3]; y++)
                if (isok(x, y) && (IS_DRAWBRIDGE(levl[x][y].typ)
                                   || is_drawbridge_wall(x, y) >= 0))
                    return SPLIT_DRAWBRIDGE;
    }
    return PERMUTE_OK;
}

/* Where square (x, y) goes: into the destination of the moving rectangle
   that holds it, or nowhere. */
static int perm_n;
static const int *perm_r, *perm_order;

static boolean
moved_to(coordxy x, coordxy y, coordxy *nx, coordxy *ny)
{
    int i;

    for (i = 0; i < perm_n; i++) {
        const int *ri = &perm_r[4 * i], *rd = &perm_r[4 * (perm_order[i] - 1)];

        if (perm_order[i] - 1 != i && rect_has(ri, x, y)) {
            *nx = x + rd[0] - ri[0], *ny = y + rd[1] - ri[1];
            return TRUE;
        }
    }
    *nx = x, *ny = y;
    return FALSE;
}

#define MOVE_XY(X, Y) do { coordxy nx_, ny_;                          \
        if (moved_to((X), (Y), &nx_, &ny_)) (X) = nx_, (Y) = ny_; } while (0)

/* a rectangle (room, zone) moves when one moving rectangle holds it */
static void
move_box(coordxy *lx, coordxy *ly, coordxy *hx, coordxy *hy)
{
    coordxy nx, ny, mx, my;

    if (moved_to(*lx, *ly, &nx, &ny) && moved_to(*hx, *hy, &mx, &my)
        && mx - nx == *hx - *lx && my - ny == *hy - *ly)
        *lx = nx, *ly = ny, *hx = mx, *hy = my;
}

static void
commit_permutation(int n, const int *r, const int *order)
{
    int k, cells = COLNO * ROWNO;
    struct {
        coordxy x, y;
        struct rm loc;
        struct obj *pile;
        struct monst *mon;
    } *sq;
    int nsq = 0;
    coordxy x, y, nx, ny;
    struct obj *o, *next;
    struct trap *t;
    struct engr *e;
    stairway *st;
    struct exclusion_zone *z;
    struct map_description *d;

    perm_n = n, perm_r = r, perm_order = order;
    sq = (void *) alloc(cells * sizeof *sq);
    /* take every moving square up ... */
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (!moved_to(x, y, &nx, &ny))
                continue;
            sq[nsq].x = x, sq[nsq].y = y;
            sq[nsq].loc = levl[x][y];
            sq[nsq].pile = 0;
            for (o = svl.level.objects[x][y]; o; o = next) {
                next = o->nexthere;
                remove_object(o);
                o->nexthere = sq[nsq].pile; /* bottom of the pile first */
                sq[nsq].pile = o;
            }
            if ((sq[nsq].mon = m_at(x, y)) != 0)
                remove_monster(x, y);
            nsq++;
        }
    /* ... and set it down where it goes */
    for (k = 0; k < nsq; k++) {
        (void) moved_to(sq[k].x, sq[k].y, &nx, &ny);
        levl[nx][ny] = sq[k].loc;
        for (o = sq[k].pile; o; o = next) {
            next = o->nexthere;
            place_object(o, nx, ny);
        }
        if (sq[k].mon)
            place_monster(sq[k].mon, nx, ny);
    }
    free(sq);
    /* everything else that holds a position */
    if (moved_to(u.ux, u.uy, &nx, &ny)) {
        u.ux = nx, u.uy = ny;
        u.ux0 = u.ux, u.uy0 = u.uy;
    }
    for (t = gf.ftrap; t; t = t->ntrap) {
        MOVE_XY(t->tx, t->ty);
        if (t->launch.x)
            MOVE_XY(t->launch.x, t->launch.y);
        if (t->teledest.x)
            MOVE_XY(t->teledest.x, t->teledest.y);
    }
    for (e = head_engr; e; e = e->nxt_engr)
        MOVE_XY(e->engr_x, e->engr_y);
    for (st = gs.stairs; st; st = st->next)
        MOVE_XY(st->sx, st->sy);
    for (k = 0; k < gd.doorindex; k++)
        MOVE_XY(svd.doors[k].x, svd.doors[k].y);
    for (d = descs; d; d = d->next)
        if (on_level(&d->lev, &u.uz))
            MOVE_XY(d->x, d->y);
    for (k = 0; k < svn.nroom; k++)
        move_box(&svr.rooms[k].lx, &svr.rooms[k].ly, &svr.rooms[k].hx,
                 &svr.rooms[k].hy);
    for (z = sve.exclusion_zones; z; z = z->next)
        move_box(&z->lx, &z->ly, &z->hx, &z->hy);
}

static void
capture_cell(coordxy x, coordxy y, struct cell_img *c)
{
    struct map_description *d = ext_ndescs ? desc_at(x, y) : 0;
    int back = back_to_glyph(x, y);

    c->glyph = glyph_at(x, y);
    c->mark = desc_drawn(d)
              && (c->glyph == back
                  || (c->glyph == cmap_to_glyph(S_darkroom)
                      && back == cmap_to_glyph(S_room)));
    c->sym = c->mark ? d->sym : 0;
    c->color = c->mark ? d->color : NO_COLOR;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_permute(int n, const int *r, const int *order, int step, int nweights,
               const int *weights)
{
    int w = r[2], h = r[3], i, j, k, pass, nframes = 0, reason, hero = -1;
    struct cell_img *img;
    schar *kind;          /* per rectangle: 0 none, 1 static, 2 sliding */
    int *px, *py;         /* where each sliding image was last drawn */
    static const struct cell_img stone = { 0, 0, 0, NO_COLOR };
    struct cell_img blank = stone;

    if ((reason = permute_refusal(n, r, order)) != PERMUTE_OK)
        return reason;
    img = (struct cell_img *) alloc(n * w * h * sizeof *img);
    kind = (schar *) alloc(n);
    px = (int *) alloc(n * sizeof *px);
    py = (int *) alloc(n * sizeof *py);
    blank.glyph = cmap_to_glyph(S_stone);
    for (i = 0; i < n; i++) {
        const int *ri = &r[4 * i];
        boolean terrain = FALSE, ground = TRUE, has_hero = FALSE;
        coordxy dx, dy;

        kind[i] = 0;
        px[i] = ri[0], py[i] = ri[1];
        if (order[i] - 1 == i)
            continue;
        for (dx = 0; dx < w; dx++)
            for (dy = 0; dy < h; dy++) {
                coordxy x = ri[0] + dx, y = ri[1] + dy;
                struct cell_img *c = &img[(i * w + dx) * h + dy];

                capture_cell(x, y, c);
                if (levl[x][y].typ != STONE)
                    terrain = TRUE;
                if (!open_ground(c->glyph))
                    ground = FALSE;
                if (u.ux == x && u.uy == y)
                    has_hero = TRUE;
            }
        if (!terrain)
            continue;
        kind[i] = (ground && !has_hero) ? 1 : 2;
        if (has_hero)
            hero = i;
        if (nweights) {
            nframes = nweights;
        } else {
            const int *rd = &r[4 * (order[i] - 1)];
            int far = max(abs(rd[0] - ri[0]), abs(rd[1] - ri[1]));

            nframes = max(nframes, (far + step - 1) / step);
        }
    }
    for (i = 0; i < n && !kind[i]; i++)
        ;
    if (i < n) {
        display_nhwindow(WIN_MESSAGE, FALSE);
        (void) memset(&slide, 0, sizeof slide);
        slide.on = TRUE;
        for (k = 1; k <= nframes; k++) {
            /* 1: clear the sliding images where they were drawn */
            for (i = 0; i < n; i++) {
                coordxy dx, dy;

                if (kind[i] != 2)
                    continue;
                for (dx = 0; dx < w; dx++)
                    for (dy = 0; dy < h; dy++) {
                        coordxy x = px[i] + dx, y = py[i] + dy;
                        const struct cell_img *land = 0;
                        boolean footprint = FALSE;

                        for (j = 0; j < n; j++) {
                            const int *rj = &r[4 * j];

                            if (kind[j] && rect_has(rj, x, y))
                                footprint = TRUE;
                        }
                        if (!footprint) {
                            paint_remembered(x, y);
                            continue;
                        }
                        /* the image that lands on (x, y) */
                        for (j = 0; j < n; j++) {
                            const int *rd = &r[4 * (order[j] - 1)];

                            if (kind[j] && order[j] - 1 != j && rect_has(rd, x, y))
                                land = &img[(j * w + x - rd[0]) * h + y - rd[1]];
                        }
                        paint(x, y, land && open_ground(land->glyph) ? land
                                                                     : &blank);
                    }
            }
            /* 2: open ground that slides, at both ends */
            for (i = 0; i < n; i++) {
                const int *ri = &r[4 * i], *rd = &r[4 * (order[i] - 1)];
                coordxy dx, dy;

                if (kind[i] != 1)
                    continue;
                for (dx = 0; dx < w; dx++)
                    for (dy = 0; dy < h; dy++) {
                        const struct cell_img *c = &img[(i * w + dx) * h + dy];

                        paint(ri[0] + dx, ri[1] + dy, c);
                        paint(rd[0] + dx, rd[1] + dy, c);
                    }
            }
            /* 3: the rest at this frame's place: open ground, then the
               other cells; the hero's image last in each pass */
            for (i = 0; i < n; i++) {
                const int *ri = &r[4 * i], *rd = &r[4 * (order[i] - 1)];

                if (kind[i] != 2)
                    continue;
                px[i] = ri[0] + slide_offset(rd[0] - ri[0], k, nframes, step,
                                             nweights, weights);
                py[i] = ri[1] + slide_offset(rd[1] - ri[1], k, nframes, step,
                                             nweights, weights);
            }
            for (pass = 0; pass < 2; pass++)
                for (j = 0; j <= n; j++) {
                    coordxy dx, dy;

                    i = (j < n) ? j : hero;
                    if (i < 0 || kind[i] != 2 || (j < n && i == hero))
                        continue;
                    for (dx = 0; dx < w; dx++)
                        for (dy = 0; dy < h; dy++) {
                            const struct cell_img *c = &img[(i * w + dx) * h + dy];

                            if (open_ground(c->glyph) == (pass == 0))
                                paint(px[i] + dx, py[i] + dy, c);
                        }
                }
            flush_screen(1);
            nh_delay_output();
        }
        slide.on = FALSE;
    }
    free(img), free(kind), free(px), free(py);
    vision_recalc(2);
    commit_permutation(n, r, order);
    fix_wall_spines(1, 0, COLNO - 1, ROWNO - 1);
    set_wall_state();
    vision_reset();
    docrt();
    return PERMUTE_OK;
}
