/* ---- 8, 9: a level document (the current level's globals) ---------------- */

extern void livesnap_hero_track(int *count, int *next, coord **slots); /* track.c */

static void
put_rect(const char *k, int lx, int ly, int hx, int hy)
{
    key(k);
    begin_map();
    field_int("lowX", lx), field_int("highX", hx), field_int("lowY", ly), field_int("highY", hy);
    end_map();
}

static void
put_dest(const char *k, dest_area *d)
{
    key(k);
    begin_map();
    put_rect("area", d->lx, d->ly, d->hx, d->hy);
    put_rect("exclusionArea", d->nlx, d->nly, d->nhx, d->nhy);
    end_map();
}

static void
put_level_flags(void)
{
    struct levelflags *f = &svl.level.flags;

    key("flags");
    begin_map();
    field_int("fountainCount", f->nfountains);
    field_int("sinkCount", f->nsinks);
    field_bool("hasShop", f->has_shop);
    field_bool("hasVault", f->has_vault);
    field_bool("hasZoo", f->has_zoo);
    field_bool("hasCourt", f->has_court);
    field_bool("hasMorgue", f->has_morgue);
    field_bool("hasBeehive", f->has_beehive);
    field_bool("hasBarracks", f->has_barracks);
    field_bool("hasTemple", f->has_temple);
    field_bool("hasSwamp", f->has_swamp);
    field_bool("noTeleport", f->noteleport);
    field_bool("hardFloor", f->hardfloor);
    field_bool("noMagicMapping", f->nommap);
    field_bool("heroMemory", f->hero_memory);
    field_bool("shortSightedMonsters", f->shortsighted);
    field_bool("graveyard", f->graveyard);
    field_bool("sokobanRules", f->sokoban_rules);
    field_bool("maze", f->is_maze_lev);
    field_bool("cavernous", f->is_cavernous_lev);
    field_bool("arboreal", f->arboreal);
    field_bool("hasTown", f->has_town);
    field_bool("wizardBones", f->wizard_bones);
    field_bool("corridorMaze", f->corrmaze);
    field_bool("randomMonsterGeneration", f->rndmongen);
    field_bool("deathDrops", f->deathdrops);
    field_bool("noAutoSearch", f->noautosearch);
    field_bool("fumaroles", f->fumaroles);
    field_bool("stormy", f->stormy);
    field_int("temperature", f->temperature);
    field_int64("stasisUntilMove", f->stasis_until);
    end_map();
}

/* a room's ID number: its slot in rooms[] (subrooms from MAXNROFROOMS + 1) */
static int
room_index(struct mkroom *r)
{
    return (int) (r - svr.rooms);
}

static void
put_room(struct mkroom *r)
{
    char b[32];
    int i;

    Sprintf(b, "room:%d", room_index(r));
    key(b);
    begin_map();
    field_str("id", b);
    put_rect("bounds", r->lx, r->ly, r->hx, r->hy);
    field_str("type", table_entry(LSK_ROOMTYPE, LSK_ROOMTYPE_N, r->rtype));
    field_str("originalType", table_entry(LSK_ROOMTYPE, LSK_ROOMTYPE_N, r->orig_rtype));
    field_bool("lit", r->rlit);
    field_bool("needsFilling", r->needfill);
    if (r->needfill == 2)
        field_str("fillingMode", "level flags only");
    field_bool("needsJoining", r->needjoining);
    field_int("firstDoorIndex", r->fdoor);
    field_int("doorCount", r->doorct);
    field_bool("irregular", r->irregular);
    field_int("roomNumberIndex", r->roomnoidx);
    key("subrooms");
    begin_list();
    for (i = 0; i < r->nsubrooms; i++)
        value_id("room", room_index(r->sbrooms[i]));
    end_list();
    key("resident"), value_monster_ref(r->resident);
    end_map();
}


/* every object owned by this level: floor, buried, and monsters' packs */
static void
put_level_objects(void)
{
    struct obj *o;
    struct monst *m;

    key("objects");
    begin_map();
    for (o = fobj; o; o = o->nobj)
        put_object_tree(o);
    for (o = svl.level.buriedobjlist; o; o = o->nobj)
        put_object_tree(o);
    for (m = fmon; m; m = m->nmon)
        for (o = m->minvent; o; o = o->nobj)
            put_object_tree(o);
    end_map();
}

/* 9.7: the level's gas clouds, in table order */
static void
put_regions(void)
{
    NhRegion *r;
    char b[32];
    int i, k;

    key("regions");
    begin_map();
    for (i = 0; (r = livesnap_region(i)) != 0; i++) {
        Sprintf(b, "region:%d", i + 1);
        key(b);
        begin_map();
        field_str("id", b);
        field_str("kind", "gas cloud");
        key("rectangles");
        begin_list();
        for (k = 0; k < r->nrects; k++) {
            begin_map();
            field_int("lowX", r->rects[k].lx), field_int("highX", r->rects[k].hx);
            field_int("lowY", r->rects[k].ly), field_int("highY", r->rects[k].hy);
            end_map();
        }
        end_list();
        key("attachment");
        begin_map();
        if (r->attach_2_u) {
            field_str("kind", "hero");
        } else if (r->attach_2_m) {
            field_str("kind", "monster");
            key("monster"), value_ref_in(level_part, "monsters", "monster",
                                     r->attach_2_m);
        } else {
            field_str("kind", "none");
        }
        end_map();
        field_str("enterMessage", r->enter_msg);
        field_str("leaveMessage", r->leave_msg);
        key("expirationMove");
        if (r->ttl == -1L)
            value_null();
        else /* a level left behind: from the move it was last active */
            value_int64((long long) (leaving ? level_moves : svm.moves) + r->ttl);
        field_bool("heroInside", hero_inside(r));
        field_bool("blamedOnHero", heros_fault(r));
        key("monstersInside");
        begin_list();
        for (k = 0; k < r->n_monst; k++)
            value_id("monster", r->monsters[k]);
        end_list();
        field_int("monsterRosterCapacity", leaving ? r->n_monst : r->max_monst);
        field_bool("visible", r->visible);
        field_str("displaySymbol", r->arg.a_int ? "poison cloud" : "cloud");
        field_int("damage", r->arg.a_int);
        key("extensions"), begin_map(), end_map();
        end_map();
    }
    end_map();
}

/* 9.6: the level's long worms, by worm number */
static void
put_worms(void)
{
    static coord segs[COLNO * ROWNO];
    struct monst *m;
    long grow;
    char b[32];
    int i, k, n;

    key("worms");
    begin_map();
    for (i = 1; i < MAX_NUM_WORMS; i++) {
        if ((n = livesnap_worm_segments(i, segs, SIZE(segs), &grow)) < 0)
            continue;
        for (m = fmon; m && m->wormno != i; m = m->nmon)
            continue;
        Sprintf(b, "worm:%d", i);
        key(b);
        begin_map();
        field_str("id", b);
        key("monster"), value_monster_ref(m);
        key("segments");
        begin_list();
        for (k = 0; k < n; k++)
            value_coord(segs[k].x, segs[k].y);
        end_list();
        field_int64("nextGrowthMove", grow);
        end_map();
    }
    end_map();
}

/* The Plane of Water's air bubbles or the Plane of Air's clouds
   (mkmaze.c), in list order: each one's top left corner, direction and
   bit mask (bm[0] wide, bm[1] high, then a row of bits each).  The bubble
   the hero's next move may steer belongs to the level in play only. */
static void
put_water_level(void)
{
    struct bubble *b;
    char id[32];
    int n, row, steering = 0;

    key("waterLevel");
    if (!svb.bbubbles || (!Is_waterlevel(&u.uz) && !Is_airlevel(&u.uz))) {
        value_null();
        return;
    }
    begin_map();
    field_str("kind", Is_waterlevel(&u.uz) ? "water bubbles" : "air clouds");
    put_rect("bounds", svx.xmin + 1, svy.ymin + 1, svx.xmax - 1, svy.ymax - 1);
    key("bubbles");
    begin_map();
    for (n = 1, b = svb.bbubbles; b; b = b->next, n++) {
        if (b == livesnap_hero_bubble && !leaving && Is_waterlevel(&u.uz))
            steering = n;
        Sprintf(id, "bubble:%d", n);
        key(id);
        begin_map();
        field_str("id", id);
        key("origin"), value_coord(b->x, b->y);
        key("velocity");
        begin_map();
        field_int("dx", b->dx), field_int("dy", b->dy);
        end_map();
        field_int("width", b->bm[0]);
        field_int("height", b->bm[1]);
        key("rows");
        begin_list();
        for (row = 0; row < b->bm[1]; row++)
            value_int(b->bm[2 + row]);
        end_list();
        end_map();
    }
    end_map();
    key("order");
    begin_list();
    for (n = 1, b = svb.bbubbles; b; b = b->next, n++)
        value_id("bubble", n);
    end_list();
    key("heroSteeringBubble");
    if (steering)
        value_id("bubble", steering);
    else
        value_null();
    end_map();
}

static void
put_level_document(void)
{
    struct monst *m;
    struct obj *o;
    struct trap *t;
    struct engr *e;
    stairway *st;
    struct damage *dmg;
    struct cemetery *cem;
    struct exclusion_zone *z;
    light_source *ls;
    int i, count, next, ndoors;
    long wgrow;
    coord *slots;
    coordxy x, y;
    char b[64];

    begin_map();
    field_str("format", "nethack-livesnap-level-1");
    field_int("schemaVersion", 1);
    key("ruleset");
    begin_map();
    field_str("name", "NetHack"), field_str("version", "5.0.0"), field_str("variant", "upstream");
    end_map();
    field_str("partId", level_part);
    field_str("levelId", level_part);
    key("identity"), put_level_address(&u.uz);
    field_int64("lastActiveMove", leaving ? level_moves : svm.moves);
    /* a level in its file has as many region slots as regions */
    field_int("regionAllocationCapacity", leaving ? svn.n_regions : gm.max_regions);
    put_level_flags();
    key("arrival");
    begin_map();
    put_dest("upDestination", &svu.updest);
    put_dest("downDestination", &svd.dndest);
    end_map();
    put_map();
    /* a level in its file has the doors getlev counts from its rooms (a
       door added after the last room, such as a vault niche's, drops out) */
    ndoors = !leaving ? gd.doorindex
             : svn.nroom ? svr.rooms[svn.nroom - 1].fdoor
                               + svr.rooms[svn.nroom - 1].doorct
             : 0;
    key("doors");
    begin_list();
    for (i = 0; i < ndoors; i++)
        value_coord(svd.doors[i].x, svd.doors[i].y);
    end_list();
    key("rooms");
    begin_map();
    for (i = 0; i < svn.nroom; i++)
        put_room(&svr.rooms[i]);
    for (i = 0; i < gn.nsubroom; i++)
        put_room(&gs.subrooms[i]);
    end_map();
    key("roomOrder");
    begin_list();
    for (i = 0; i < svn.nroom; i++)
        value_id("room", room_index(&svr.rooms[i]));
    for (i = 0; i < gn.nsubroom; i++)
        value_id("room", room_index(&gs.subrooms[i]));
    end_list();

    key("entities");
    begin_map();
    key("monsters");
    begin_map();
    for (m = fmon; m; m = m->nmon)
        put_monster_entry(m);
    end_map();
    put_level_objects();
    key("traps");
    begin_map();
    for (t = gf.ftrap; t; t = t->ntrap) {
        Sprintf(b, "trap:%d:%d", t->tx, t->ty);
        key(b);
        begin_map();
        field_str("id", b);
        field_coord("position", t->tx, t->ty);
        field_str("type", table_entry(LSK_TRAP, LSK_TRAP_N, t->ttyp));
        key("destinationLevel");
        if (t->ttyp == LEVEL_TELEP || t->ttyp == MAGIC_PORTAL
            || t->ttyp == TRAPDOOR || t->ttyp == HOLE)
            value_level(&t->dst);
        else
            value_null();
        field_bool("seen", t->tseen);
        field_bool("triggeredOnce", t->once);
        field_bool("madeByHero", t->madeby_u);
        if (t->ttyp == TELEP_TRAP && t->teledest.x > 0)
            field_coord("destinationPosition", t->teledest.x, t->teledest.y);
        if (t->ttyp == ROLLING_BOULDER_TRAP) {
            field_coord("launchPosition", t->launch.x, t->launch.y);
            field_coord("secondaryLaunchPosition", t->launch2.x, t->launch2.y);
        }
        if (t->ttyp == PIT || t->ttyp == SPIKED_PIT)
            field_int("adjacentPitMask", t->conjoined);
        if (t->ttyp == SQKY_BOARD)
            field_int("noteIndex", t->tnote);
        key("extensions"), begin_map(), end_map();
        end_map();
    }
    end_map();
    key("engravings");
    begin_map();
    for (e = head_engr; e; e = e->nxt_engr) {
        Sprintf(b, "engraving:%d:%d", e->engr_x, e->engr_y);
        key(b);
        begin_map();
        field_str("id", b);
        field_coord("position", e->engr_x, e->engr_y);
        field_str("type", engraving_types[e->engr_type <= 6 ? e->engr_type : 0]);
        field_int64("completionMove", e->engr_time);
        field_str("actualText", e->engr_txt[actual_text]);
        field_str("rememberedText", e->engr_txt[remembered_text]);
        field_str("pristineText", e->engr_txt[pristine_text]);
        /* wiping can leave leading erased characters behind the visible
           text (wipe_engr_at), which a level save writes back */
        if (e->engr_txt[actual_text] != engr_text_space(e))
            field_str("recoverableText", engr_text_space(e));
        if (e->engr_txt[remembered_text] != engr_text_space(e) + e->engr_szeach)
            field_str("recoverableRememberedText", engr_text_space(e) + e->engr_szeach);
        field_bool("guardsObjects", e->guardobjects);
        field_bool("wipeproof", e->nowipeout);
        field_bool("read", e->eread);
        field_bool("revealed", e->erevealed);
        key("extensions"), begin_map(), end_map();
        end_map();
    }
    end_map();
    key("stairs");
    begin_map();
    for (st = gs.stairs; st; st = st->next) {
        Sprintf(b, "stair:%d:%d", st->sx, st->sy);
        key(b);
        begin_map();
        field_str("id", b);
        field_coord("position", st->sx, st->sy);
        field_bool("up", st->up);
        field_bool("ladder", st->isladder);
        key("destinationLevel"), value_level(&st->tolev);
        field_bool("traversedByHero", st->u_traversed);
        key("extensions"), begin_map(), end_map();
        end_map();
    }
    end_map();
    put_regions();
    key("lightSources");
    begin_map();
    for (ls = gl.light_base; ls; ls = ls->next)
        if (!strcmp(light_part(ls), level_part))
            put_light_source(ls, FALSE);
    end_map();
    put_worms();
    key("cemetery");
    begin_list();
    for (cem = svl.level.bonesinfo; cem; cem = cem->next) {
        begin_map();
        field_str("who", cem->who);
        field_str("deathReason", cem->how);
        field_str("deathDatetime", cem->when);
        field_coord("position", cem->frpx, cem->frpy);
        field_bool("known", cem->bonesknown);
        end_map();
    }
    end_list();
    key("shopDamage");
    begin_list();
    for (dmg = svl.level.damagelist; dmg; dmg = dmg->next) {
        begin_map();
        field_int64("createdMove", dmg->when);
        field_int64("repairCost", dmg->cost);
        field_coord("position", dmg->place.x, dmg->place.y);
        key("originalTerrain"), put_terrain_flag_state(dmg->typ, dmg->flags);
        end_map();
    }
    end_list();
    end_map();

    key("ordering");
    begin_map();
    key("monsters");
    begin_list();
    for (m = fmon; m; m = m->nmon)
        value_id("monster", m->m_id);
    end_list();
    key("floorObjects");
    begin_list();
    for (o = fobj; o; o = o->nobj)
        value_id("object", o->o_id);
    end_list();
    key("buriedObjects");
    begin_list();
    for (o = svl.level.buriedobjlist; o; o = o->nobj)
        value_id("object", o->o_id);
    end_list();
    key("piles");
    begin_list();
    for (y = 0; y < ROWNO; y++)
        for (x = 0; x < COLNO; x++)
            if (svl.level.objects[x][y]) {
                begin_map();
                field_coord("at", x, y);
                key("objects");
                begin_list();
                for (o = svl.level.objects[x][y]; o; o = o->nexthere)
                    value_id("object", o->o_id);
                end_list();
                end_map();
            }
    end_list();
    key("traps");
    begin_list();
    for (t = gf.ftrap; t; t = t->ntrap) {
        Sprintf(b, "trap:%d:%d", t->tx, t->ty);
        value_str(b);
    }
    end_list();
    key("engravings");
    begin_list();
    for (e = head_engr; e; e = e->nxt_engr) {
        Sprintf(b, "engraving:%d:%d", e->engr_x, e->engr_y);
        value_str(b);
    }
    end_list();
    key("stairs");
    begin_list();
    for (st = gs.stairs; st; st = st->next) {
        Sprintf(b, "stair:%d:%d", st->sx, st->sy);
        value_str(b);
    }
    end_list();
    key("regions");
    begin_list();
    for (i = 0; livesnap_region(i); i++)
        value_id("region", i + 1);
    end_list();
    key("lightSources");
    begin_list();
    for (ls = gl.light_base; ls; ls = ls->next)
        if (!strcmp(light_part(ls), level_part))
            put_light_id(ls);
    end_list();
    key("worms");
    begin_list();
    for (i = 1; i < MAX_NUM_WORMS; i++)
        if (livesnap_worm_segments(i, (coord *) 0, 0, &wgrow) >= 0)
            value_id("worm", i);
    end_list();
    end_map();

    key("exclusions");
    begin_list();
    for (z = sve.exclusion_zones; z; z = z->next) {
        static const char *const zones[] = {
            "down stair", "up stair", "portal", "branch", "teleport",
            "up teleport", "down teleport", "monster generation"
        };

        begin_map();
        field_str("type", (z->zonetype >= 0 && z->zonetype < SIZE(zones))
                       ? zones[z->zonetype] : "teleport");
        put_rect("rectangle", z->lx, z->ly, z->hx, z->hy);
        end_map();
    }
    end_list();
    livesnap_hero_track(&count, &next, &slots);
    key("heroTrack");
    begin_map();
    field_int("capacity", 100);
    field_int("count", count);
    field_int("nextIndex", next);
    key("slots");
    begin_list();
    for (i = 0; i < 100; i++)
        value_coord(slots[i].x, slots[i].y);
    end_list();
    end_map();
    put_water_level();
    key("specialState");
    begin_map();
    field_str("kind", "none");
    key("data"), begin_map(), end_map();
    end_map();
    key("extensions");
    begin_map();
    put_map_descriptions();
    end_map();
    end_map();
}
