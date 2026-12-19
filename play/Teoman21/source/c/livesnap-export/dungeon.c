/* ---- 11.1: the dungeon -------------------------------------------------- */

static const char *
amask_align(int amask)
{
    return amask == AM_CHAOTIC ? "chaotic" : amask == AM_NEUTRAL ? "neutral"
           : amask == AM_LAWFUL ? "lawful" : "unaligned";
}

static void
put_branch_end(const char *k, d_level *lev)
{
    key(k);
    begin_map();
    if (lev->dnum >= svn.n_dgns || lev->dlevel <= 0) {
        field_str("kind", "unplaced");
    } else {
        field_str("kind", "level");
        key("level"), value_level(lev);
        field_null("position");
    }
    end_map();
}

/* The alignment order the dungeon's themed-room script shuffled when it
   loaded (nhlib.lua's `align`), or null while it is not loaded. */
static void
put_themed_order(int dnum)
{
    lua_State *L = (lua_State *) gl.luathemes[dnum];
    int i;

    if (!L) {
        value_null();
        return;
    }
    begin_list();
    lua_getglobal(L, "align");
    for (i = 1; i <= 3; i++) {
        const char *a = (lua_rawgeti(L, -1, i), lua_tostring(L, -1));

        value_str(!a ? "neutral" : !strcmp(a, "law") ? "lawful"
              : !strcmp(a, "chaos") ? "chaotic" : "neutral");
        lua_pop(L, 1);
    }
    lua_pop(L, 1);
    end_list();
}

static void
put_dungeon_state(void)
{
    int i, k;
    branch *br;
    s_level *sl;
    char b[32];
    static const char *const br_types[] = { "stairs", "no endpoint A",
                                            "no endpoint B", "portal" };

    key("dungeon");
    begin_map();
    key("dungeons");
    begin_map();
    for (i = 0; i < svn.n_dgns; i++) {
        dungeon *d = &svd.dungeons[i];
        char bone[2];

        key(LSK_DUNGEON[i]);
        begin_map();
        field_str("displayName", dungeon_name(i));
        field_str("prototype", d->proto);
        bone[0] = d->boneid, bone[1] = 0;
        field_str("bonesKey", bone);
        field_str("fillLevel", d->fill_lvl);
        field_str("themedRooms", d->themerms);
        field_int("entryLevelNumber", d->entry_lev);
        field_int("reachedLevelNumber", d->dunlev_ureached);
        field_int("levelCount", d->num_dunlevs);
        field_int("ledgerStart", d->ledger_start);
        field_int("depthStart", d->depth_start);
        field_str("alignment", amask_align(d->flags.align));
        field_bool("hellish", d->flags.hellish);
        field_bool("mazeLike", d->flags.maze_like);
        field_bool("rogueLike", d->flags.rogue_like);
        field_bool("unconnected", d->flags.unconnected);
        key("themedRoomsAlignmentOrder"), put_themed_order(i);
        end_map();
    }
    end_map();
    key("branches");
    begin_map();
    for (br = svb.branches; br; br = br->next) {
        Sprintf(b, "branch:%d", br->id);
        key(b);
        begin_map();
        field_str("id", b);
        put_branch_end("endpointA", &br->end1);
        put_branch_end("endpointB", &br->end2);
        field_str("type", br_types[br->type & 3]);
        field_str("endOrientation", br->end1_up ? "endpoint A upward"
                                         : "endpoint B upward");
        end_map();
    }
    end_map();
    key("branchOrder");
    begin_list();
    for (br = svb.branches; br; br = br->next)
        value_id("branch", br->id);
    end_list();
    key("specialLevels");
    begin_map();
    for (sl = svs.sp_levchn, k = 1; sl; sl = sl->next, k++) {
        char bone[2];

        Sprintf(b, "special:%d", k);
        key(b);
        begin_map();
        field_str("key", sl->proto);
        key("level"), value_level(&sl->dlevel);
        bone[0] = sl->boneid, bone[1] = 0;
        field_str("bonesKey", bone);
        field_int("variantCount", sl->rndlevs);
        field_str("alignment", amask_align(sl->flags.align));
        key("flags");
        begin_map();
        field_bool("town", sl->flags.town);
        field_bool("hellish", sl->flags.hellish);
        field_bool("mazeLike", sl->flags.maze_like);
        field_bool("rogueLike", sl->flags.rogue_like);
        field_bool("unconnected", sl->flags.unconnected);
        end_map();
        end_map();
    }
    end_map();
    key("specialLevelOrder");
    begin_list();
    for (sl = svs.sp_levchn, k = 1; sl; sl = sl->next, k++)
        value_id("special", k);
    end_list();
    put_generated_levels();
    field_str("mainDungeon", LSK_DUNGEON[0]);
    field_str("minesDungeon", LSK_DUNGEON[mines_dnum]);
    field_str("questDungeon", LSK_DUNGEON[quest_dnum]);
    field_str("sokobanDungeon", LSK_DUNGEON[sokoban_dnum]);
    field_str("tutorialDungeon", LSK_DUNGEON[tutorial_dnum]);
    field_str("towerDungeon", LSK_DUNGEON[tower_dnum]);
    key("levelAnchors");
    begin_map();
    key("oracle"), value_level(&oracle_level);
    key("medusa"), value_level(&medusa_level);
    key("castle"), value_level(&stronghold_level);
    key("valley"), value_level(&valley_level);
    key("sanctum"), value_level(&sanctum_level);
    key("waterPlane"), value_level(&water_level);
    key("firePlane"), value_level(&fire_level);
    key("airPlane"), value_level(&air_level);
    key("earthPlane"), value_level(&earth_level);
    key("astralPlane"), value_level(&astral_level);
    key("questHome"), value_level(&qstart_level);
    key("questLocate"), value_level(&qlocate_level);
    key("questGoal"), value_level(&nemesis_level);
    key("minesEnd"), value_level(&mineend_level);
    key("sokobanEnd"), value_level(&sokoend_level);
    key("asmodeus"), value_level(&asmodeus_level);
    key("baalzebub"), value_level(&baalzebub_level);
    key("bigRoom"), value_level(&bigroom_level);
    key("fakeWizardPortal"), value_level(&portal_level);
    key("juiblex"), value_level(&juiblex_level);
    key("knox"), value_level(&knox_level);
    key("orcus"), value_level(&orcus_level);
    key("rogueLevel"), value_level(&rogue_level);
    key("wizardTower1"), value_level(&wiz1_level);
    key("wizardTower2"), value_level(&wiz2_level);
    key("wizardTower3"), value_level(&wiz3_level);
    end_map();
    field_str("planeBubbleTraversal", livesnap_plane_bubble_up ? "forward" : "reverse");
    key("invocationPosition");
    if (svi.inv_pos.x)
        value_coord(svi.inv_pos.x, svi.inv_pos.y);
    else
        value_null();
    end_map();
}

/* GeneratedLevel records: a level with a part, a mapseen record, or the
   VISITED bit (section 11.1) */
static void
put_generated_levels(void)
{
    int i;
    d_level lev;
    mapseen *ms;

    key("generatedLevels");
    begin_map();
    for (i = 1; i < MAXLINFO; i++) {
        boolean has_part = (svl.level_info[i].flags & LFILE_EXISTS) != 0
                           || i == ledger_no(&u.uz);
        boolean visited = (svl.level_info[i].flags & VISITED) != 0;

        if (i > maxledgerno())
            break;
        lev.dnum = ledger_to_dnum(i);
        lev.dlevel = ledger_to_dlev(i);
        for (ms = svm.mapseenchn; ms; ms = ms->next)
            if (on_level(&ms->lev, &lev))
                break;
        if (!has_part && !visited && !ms)
            continue;
        key(level_name(i));
        begin_map();
        key("level"), value_level(&lev);
        key("address"), put_level_address(&lev);
        field_bool("visited", visited);
        field_bool("partExists", has_part);
        field_str("annotation", ms ? ms->custom : (char *) 0);
        end_map();
    }
    end_map();
}
