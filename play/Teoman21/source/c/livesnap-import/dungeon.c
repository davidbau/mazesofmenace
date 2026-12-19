/* ---- 11.1: the dungeon ------------------------------------------------------ */

static void
read_branch_end(struct jv *v, d_level *lev)
{
    const char *k = get_str(v, "kind");

    if (k && !strcmp(k, "level"))
        level_of(json_member(v, "level"), lev);
}

/* A dungeon whose themed-room script has loaded: load it as makerooms()
   does (its draws don't count, the PRNG is set last), then give it the
   recorded order of nhlib.lua's shuffled `align`. */
static void
read_themed_order(int dnum, struct jv *order)
{
    nhl_sandbox_info sbi = { NHL_SB_SAFE, 1 * 1024 * 1024, 0, 1 * 1024 * 1024 };
    lua_State *L;
    int k;

    if (order->t != 'a' || gl.luathemes[dnum] || !*svd.dungeons[dnum].themerms)
        return;
    if (!(L = nhl_init(&sbi)))
        return;
    if (!nhl_loadlua(L, svd.dungeons[dnum].themerms)) {
        nhl_done(L);
        return;
    }
    gl.luathemes[dnum] = (genericptr_t) L;
    iflags.in_lua = FALSE;
    lua_getglobal(L, "align");
    for (k = 0; k < jlen(order) && k < 3; k++) {
        const char *a = jstr(json_element(order, k));

        lua_pushstring(L, !a ? "neutral" : !strcmp(a, "lawful") ? "law"
                          : !strcmp(a, "chaotic") ? "chaos" : "neutral");
        lua_rawseti(L, -2, k + 1);
    }
    lua_pop(L, 1);
}

/* The dungeon tables init_dungeons() made, with the record's numbers
   (its random placements) put in, and its chains in the record's order. */
static void
read_dungeon_state(struct jv *d)
{
    struct jv *dgns = json_member(d, "dungeons"), *brs = json_member(d, "branches"),
              *sps = json_member(d, "specialLevels"), *a = json_member(d, "levelAnchors");
    branch *br, *head = 0, **btail = &head;
    s_level *sl, *shead = 0, **stail = &shead;
    int i, k;
    static const struct {
        const char *key;
        d_level *lev;
    } anchors[] = {
        { "oracle", &oracle_level }, { "medusa", &medusa_level },
        { "castle", &stronghold_level }, { "valley", &valley_level },
        { "sanctum", &sanctum_level }, { "waterPlane", &water_level },
        { "firePlane", &fire_level }, { "airPlane", &air_level },
        { "earthPlane", &earth_level }, { "astralPlane", &astral_level },
        { "questHome", &qstart_level }, { "questLocate", &qlocate_level },
        { "questGoal", &nemesis_level }, { "minesEnd", &mineend_level },
        { "sokobanEnd", &sokoend_level }, { "asmodeus", &asmodeus_level },
        { "baalzebub", &baalzebub_level }, { "bigRoom", &bigroom_level },
        { "fakeWizardPortal", &portal_level }, { "juiblex", &juiblex_level },
        { "knox", &knox_level }, { "orcus", &orcus_level },
        { "rogueLevel", &rogue_level }, { "wizardTower1", &wiz1_level },
        { "wizardTower2", &wiz2_level }, { "wizardTower3", &wiz3_level },
    };

    for (i = 0; i < svn.n_dgns; i++) {
        struct jv *v = json_member(dgns, LSK_DUNGEON[i]);
        dungeon *dg = &svd.dungeons[i];

        if (!v->t)
            continue;
        dg->entry_lev = get_int(v, "entryLevelNumber");
        dg->dunlev_ureached = get_int(v, "reachedLevelNumber");
        dg->num_dunlevs = get_int(v, "levelCount");
        dg->ledger_start = get_int(v, "ledgerStart");
        dg->depth_start = get_int(v, "depthStart");
        if (get_str(v, "themedRooms"))
            Strcpy(dg->themerms, get_str(v, "themedRooms"));
        else
            dg->themerms[0] = 0;
        read_themed_order(i, json_member(v, "themedRoomsAlignmentOrder"));
    }
    /* branches by id, chained in branchOrder */
    for (k = 0; k < jlen(json_member(d, "branchOrder")); k++) {
        long id = id_number(json_element(json_member(d, "branchOrder"), k));
        branch **pp;

        for (pp = &svb.branches; *pp; pp = &(*pp)->next)
            if ((*pp)->id == id)
                break;
        if (!(br = *pp))
            continue;
        *pp = br->next;
        br->next = 0;
        *btail = br, btail = &br->next;
    }
    *btail = svb.branches; /* any the record doesn't name */
    svb.branches = head;
    for (br = svb.branches; br; br = br->next) {
        struct jv *v = entry(brs, "branch", br->id);
        const char *s = get_str(v, "endOrientation");

        if (!v->t)
            continue;
        read_branch_end(json_member(v, "endpointA"), &br->end1);
        read_branch_end(json_member(v, "endpointB"), &br->end2);
        br->end1_up = s && !strcmp(s, "endpoint A upward");
    }
    /* the special levels the record lists, in its order: init_dungeons()
       placed some by chance (the big room), so the chain is the record's */
    for (k = 0; k < jlen(json_member(d, "specialLevelOrder")); k++) {
        struct jv *v = json_member(sps, jstr(json_element(json_member(d, "specialLevelOrder"), k)));
        const char *key = get_str(v, "key"), *s;
        s_level **pp;

        if (!key)
            continue;
        for (pp = &svs.sp_levchn; *pp; pp = &(*pp)->next)
            if (!strcmp((*pp)->proto, key))
                break;
        if ((sl = *pp) != 0) {
            *pp = sl->next;
        } else {
            sl = (s_level *) alloc(sizeof *sl);
            (void) memset(sl, 0, sizeof *sl);
            Strcpy(sl->proto, key);
        }
        sl->next = 0;
        level_of(json_member(v, "level"), &sl->dlevel);
        sl->boneid = (s = get_str(v, "bonesKey")) ? *s : 0;
        sl->rndlevs = get_int(v, "variantCount");
        *stail = sl, stail = &sl->next;
    }
    while ((sl = svs.sp_levchn) != 0) /* not in this game */
        svs.sp_levchn = sl->next, free(sl);
    svs.sp_levchn = shead;
    for (i = 0; i < SIZE(anchors); i++)
        level_of(json_member(a, anchors[i].key), anchors[i].lev);
    if (json_member(d, "invocationPosition")->t == 'a') {
        svi.inv_pos.x = get_x(d, "invocationPosition");
        svi.inv_pos.y = get_y(d, "invocationPosition");
    }
    livesnap_plane_bubble_up = get_str(d, "planeBubbleTraversal")
                               && !strcmp(get_str(d, "planeBubbleTraversal"), "forward");
}

/* The generated levels' bits (a part, VISITED) and the overview. */
static void
read_generated_levels(struct jv *gen)
{
    int i;

    for (i = 0; i < jlen(gen); i++) {
        struct jv *v = &gen->v[i];
        long l = id_number(json_member(v, "level"));

        if (l <= 0 || l >= MAXLINFO)
            continue;
        if (get_bool(v, "visited"))
            svl.level_info[l].flags |= VISITED;
    }
}
