/* ---- 8.2 / 9.8: terrain from its semantic fields ------------------------ */

/* The inverse of livesnap.c's project_flags(): a square's typ, flags and
   horizontal bit from the fields of a cell (`f` reads one by name). */
static void
unproject(struct jv *(*f)(const char *, void *), void *arg, schar *typ,
          int *fl, int *horizontal)
{
    const char *orient = jstr(f("orientation", arg)), *s;
    int t = key_index(LSK_TERRAIN, jstr(f("terrain", arg)));
    int flags = (int) jnum(f("terrainTransitionResidue", arg));
#define flag_set(k) (jnum(f((k), arg)) != 0)

    if (t < 0)
        t = STONE;
    *horizontal = orient && !strcmp(orient, "horizontal");
    if (IS_WALL(t) || t == DBWALL) {
        flags |= (int) jnum(f("wallMode", arg)) & WM_MASK;
        if (flag_set("wallNonDiggable")) flags |= W_NONDIGGABLE;
        if (flag_set("wallNonPassable")) flags |= W_NONPASSWALL;
    } else if (t == SDOOR) {
        flags |= (int) jnum(f("wallMode", arg)) & WM_MASK;
        if ((s = jstr(f("doorState", arg))) && !strcmp(s, "locked"))
            flags |= D_LOCKED;
        if (flag_set("doorTrapped")) flags |= D_TRAPPED;
    } else if (t == DOOR) {
        s = jstr(f("doorState", arg));
        flags |= !s || !strcmp(s, "doorway") ? D_NODOOR
                 : !strcmp(s, "broken") ? D_BROKEN
                 : !strcmp(s, "open") ? D_ISOPEN
                 : !strcmp(s, "locked") ? D_LOCKED : D_CLOSED;
        if (flag_set("doorTrapped")) flags |= D_TRAPPED;
    } else if (t == DRAWBRIDGE_UP || t == DRAWBRIDGE_DOWN) {
        int d = key_index(LSK_DB_DIR, jstr(f("drawbridgeDirection", arg)));

        flags |= (d < 0 ? 0 : d) & DB_DIR;
        flags |= (int) key_value(LSK_DB_SUBSTRATE,
                            jstr(f("drawbridgeSubstrate", arg)), 0);
    } else if (t == ALTAR) {
        flags |= Align2amask(align_of(jstr(f("altarAlignment", arg))));
        if (flag_set("altarShrine")) flags |= AM_SHRINE;
        if (flag_set("altarSanctum")) flags |= AM_SANCTUM;
    } else if (t == STONE || t == IRONBARS) {
        if (flag_set("wallNonDiggable")) flags |= W_NONDIGGABLE;
        if (flag_set("wallNonPassable")) flags |= W_NONPASSWALL;
    } else if (t == TREE) {
        if (flag_set("treeLooted")) flags |= TREE_LOOTED;
        if (flag_set("treeSwarmReleased")) flags |= TREE_SWARM;
        if (flag_set("wallNonDiggable")) flags |= W_NONDIGGABLE;
        if (flag_set("wallNonPassable")) flags |= W_NONPASSWALL;
    } else if (t == SINK) {
        if (flag_set("sinkLootedPudding")) flags |= S_LPUDDING;
        if (flag_set("sinkLootedDishwasher")) flags |= S_LDWASHER;
        if (flag_set("sinkLootedRing")) flags |= S_LRING;
    } else if (t == FOUNTAIN) {
        if (flag_set("fountainLooted")) flags |= F_LOOTED;
        if (flag_set("fountainWarned")) flags |= F_WARNED;
        *horizontal = flag_set("fountainBlessed");
    } else if (t == LADDER) {
        flags |= (int) key_value(LSK_LADDER, jstr(f("ladderDirection", arg)), 0);
    } else if (t == ICE) {
        flags |= (int) key_value(LSK_ICE, jstr(f("iceOrigin", arg)), 0);
    } else if (t == THRONE) {
        if (flag_set("throneLooted")) flags |= T_LOOTED;
    } else if (t == GRAVE) {
        if (flag_set("graveEmpty")) flags |= 1;
        *horizontal = flag_set("graveDisturbed");
    }
#undef FB
    *typ = (schar) t, *fl = flags;
}

static struct jv *
member_of(const char *k, void *o)
{
    return json_member((struct jv *) o, k);
}

/* a TerrainFlagState record (shop damage, a guard's fake corridor) */
static void
read_terrain_flag_state(struct jv *v, schar *typ, int *fl)
{
    int horizontal;

    unproject(member_of, v, typ, fl, &horizontal);
}
