/* ---- 16. moving the hero and monsters --------------------------------- */

EMSCRIPTEN_KEEPALIVE void
ext_op_hurtle(int dx, int dy, int range)
{
    hurtle(dx, dy, range, FALSE);
}

boolean ext_land_by_teleds = FALSE;   /* put_lregion_here() lands by teleds */
boolean ext_landed = FALSE;

/* api.teleport(x, y) (at 1) or api.teleport() */
EMSCRIPTEN_KEEPALIVE int
ext_op_teleport(int at, int x, int y)
{
    if (at) {
        if (!isok(x, y) || m_at(x, y)
            || !(ACCESSIBLE(levl[x][y].typ) || ext_float_at(x, y)))
            return 0;
        teleds(x, y, TELEDS_NO_FLAGS);
        return 1;
    }
    ext_land_by_teleds = TRUE;
    ext_landed = FALSE;
    place_lregion(svu.updest.lx, svu.updest.ly, svu.updest.hx, svu.updest.hy,
                  svu.updest.nlx, svu.updest.nly, svu.updest.nhx,
                  svu.updest.nhy, LR_UPTELE, (d_level *) 0);
    ext_land_by_teleds = FALSE;
    return ext_landed;
}

/* api.transfer: the landing square applied after goto_level */
static struct {
    boolean pending;
    coordxy x, y;
} transfer_at;

EMSCRIPTEN_KEEPALIVE int
ext_op_transfer(const char *levelid, const char *message, int at, int x,
                int y)
{
    d_level lev;

    if (!level_place(levelid, &lev) || on_level(&lev, &u.uz))
        return -1;
    if (u.utotype)
        return 0;
    schedule_goto(&lev, UTOTYPE_NONE, (char *) 0, *message ? message : 0);
    transfer_at.pending = at;
    transfer_at.x = x, transfer_at.y = y;
    return 1;
}

/* deferred_goto(), after goto_level() */
void
ext_transfer_landing(void)
{
    coord cc;
    coordxy x = transfer_at.x, y = transfer_at.y, ox = u.ux, oy = u.uy;

    if (!transfer_at.pending)
        return;
    transfer_at.pending = FALSE;
    if (!isok(x, y) || m_at(x, y)
        || !(ACCESSIBLE(levl[x][y].typ) || ext_float_at(x, y))) {
        if (!enexto(&cc, x, y, (struct permonst *) 0)) {
            impossible("extension hero transfer could not use its requested landing");
            return;
        }
        x = cc.x, y = cc.y;
    }
    u_on_newpos(x, y);
    newsym(ox, oy);
    newsym(x, y);
    gv.vision_full_recalc = 1;
    vision_recalc(0);
}

/* api.step: one square toward (x, y), no RNG */
EMSCRIPTEN_KEEPALIVE int
ext_op_step(int mid, int x, int y)
{
    struct monst *m = monster_by_id(mid);
    coordxy mx, my, nx, ny, bx = 0, by = 0;
    int dx, dy, best;

    if (!m || m->wormno || m->mtrapped || m == u.usteed || m == u.ustuck)
        return 0;
    mx = m->mx, my = m->my;
    best = dist2(mx, my, x, y);
    for (dy = -1; dy <= 1; dy++)
        for (dx = -1; dx <= 1; dx++) {
            int d;

            nx = mx + dx, ny = my + dy;
            if ((!dx && !dy) || !isok(nx, ny) || !goodpos(nx, ny, m, 0))
                continue;
            if (dx && dy && (IS_DOOR(levl[mx][my].typ)
                             || IS_DOOR(levl[nx][ny].typ)))
                continue;
            if ((d = dist2(nx, ny, x, y)) >= best)
                continue;
            best = d, bx = nx, by = ny;
        }
    if (!bx)
        return 0;
    remove_monster(mx, my);
    place_monster(m, bx, by);
    newsym(mx, my);
    newsym(bx, by);
    return 1;
}

/* api.shove: exactly to (x, y), as rloc_to() relocates a monster */
EMSCRIPTEN_KEEPALIVE int
ext_op_shove(int mid, int x, int y)
{
    struct monst *m = monster_by_id(mid);

    if (!m || m->wormno || m->mtrapped || m == u.usteed || m == u.ustuck
        || !isok(x, y) || u_at(x, y) || (m->mx == x && m->my == y)
        || !goodpos(x, y, m, 0))
        return 0;
    rloc_to(m, x, y);
    return 1;
}
