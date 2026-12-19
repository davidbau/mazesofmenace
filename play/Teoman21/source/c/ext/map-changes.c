/* ---- 18. api.map.* that change the level ------------------------------ */

static boolean premap_skips(coordxy, coordxy);
static boolean in_the_way(coordxy, coordxy);

/* api.map.reveal: as premap_detect(), over a rectangle */
EMSCRIPTEN_KEEPALIVE void
ext_op_reveal(int x1, int y1, int x2, int y2)
{
    coordxy x, y;
    struct obj *o;
    struct trap *t;

    for (x = x1; x <= x2; x++)
        for (y = y1; y <= y2; y++) {
            if (!isok(x, y) || premap_skips(x, y))
                continue;
            levl[x][y].seenv = SVALL;
            if (!cansee(x, y))
                levl[x][y].waslit = TRUE;
            if (levl[x][y].typ == SDOOR)
                levl[x][y].wall_info = 0;
            map_background(x, y, 1);
            if ((o = sobj_at(BOULDER, x, y)) != 0)
                map_object(o, 1);
        }
    for (t = gf.ftrap; t; t = t->ntrap)
        if (t->tx >= x1 && t->tx <= x2 && t->ty >= y1 && t->ty <= y2) {
            t->tseen = 1;
            map_trap(t, 1);
        }
    for (x = x1; x <= x2; x++)
        for (y = y1; y <= y2; y++)
            if (isok(x, y) && (cansee(x, y) || u_at(x, y)))
                newsym(x, y);
}

/* detect.c's skip_premap_detect() */
static boolean
premap_skips(coordxy x, coordxy y)
{
    return levl[x][y].typ == STONE
           && (levl[x][y].wall_info & (W_NONDIGGABLE | W_NONPASSWALL)) != 0;
}

/* lock.c's obstructed(x, y, TRUE): what stops a door closing */
static boolean
in_the_way(coordxy x, coordxy y)
{
    struct monst *m = m_at(x, y);

    if (m && M_AP_TYPE(m) != M_AP_FURNITURE) {
        if (M_AP_TYPE(m) == M_AP_OBJECT)
            return TRUE;
        if (!canspotmon(m))
            map_invisible(x, y);
        return TRUE;
    }
    return OBJ_AT(x, y);
}

static boolean
is_wall_at(coordxy x, coordxy y)
{
    return isok(x, y) && IS_WALL(levl[x][y].typ);
}

/* api.map.setStructure: kind 0 VWALL, 1 HWALL, 2 IRONBARS, 3 SDOOR,
   4 closed, 5 locked, 6 open door */
EMSCRIPTEN_KEEPALIVE int
ext_op_set_structure(int x, int y, int kind)
{
    static const schar typs[] = { VWALL, HWALL, IRONBARS, SDOOR, DOOR, DOOR, DOOR };
    static const int masks[] = { 0, 0, 0, 0, D_CLOSED, D_LOCKED, D_ISOPEN };
    struct rm *lev = &levl[x][y];
    schar typ = typs[kind];
    int mask = masks[kind];

    if (!(lev->typ == STONE || lev->typ == VWALL || lev->typ == HWALL
          || lev->typ == SDOOR || lev->typ == DOOR || lev->typ == IRONBARS
          || lev->typ == ROOM || lev->typ == CORR || lev->typ == POOL
          || lev->typ == MOAT))
        return 0;
    if ((lev->typ == POOL || lev->typ == MOAT)
        && (u_at(x, y) || m_at(x, y) || ext_float_at(x, y) || OBJ_AT(x, y)))
        return 0;
    if (lev->typ == typ && lev->doormask == mask)
        return 0;
    if (kind != 6 && (u_at(x, y) || in_the_way(x, y)))
        return 0;
    (void) set_levltyp(x, y, typ);
    lev->doormask = mask; /* a wall's or bars' flags (wall_info) are cleared */
    if (typ == DOOR || typ == SDOOR) {
        lev->horizontal = (is_wall_at(x - 1, y) || is_wall_at(x + 1, y))
                          && !(is_wall_at(x, y - 1) && is_wall_at(x, y + 1));
    } else {
        lev->horizontal = (typ == HWALL);
    }
    recalc_block_point(x, y);
    gv.vision_full_recalc = 1;
    vision_recalc(0);
    newsym(x, y);
    return 1;
}

/* api.map.setTerrain: kind 0 floor, 1 pool, 2 moat */
EMSCRIPTEN_KEEPALIVE int
ext_op_set_terrain(int x, int y, int kind)
{
    static const schar typs[] = { ROOM, POOL, MOAT };
    struct rm *lev = &levl[x][y];
    schar typ = typs[kind];
    struct monst *m;

    if (!(lev->typ == STONE || lev->typ == ROOM || lev->typ == CORR
          || lev->typ == POOL || lev->typ == MOAT || lev->typ == VWALL
          || lev->typ == HWALL) || lev->typ == typ)
        return 0;
    (void) set_levltyp(x, y, typ);
    lev->flags = 0;
    lev->horizontal = 0;
    recalc_block_point(x, y);
    gv.vision_full_recalc = 1;
    if (typ != ROOM) {
        liquid_flow(x, y, typ, t_at(x, y), (char *) 0);
    } else if (u_at(x, y)) {
        (void) pooleffects(FALSE);
    } else if ((m = m_at(x, y)) != 0) {
        (void) minliquid(m);
    }
    vision_recalc(0);
    newsym(x, y);
    return 1;
}
