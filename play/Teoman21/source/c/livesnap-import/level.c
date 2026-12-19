/* ---- 8, 9: a level document ---------------------------------------------- */

extern void livesnap_hero_track(int *count, int *next, coord **slots); /* track.c */
extern void livesnap_set_hero_track(int count, int next);               /* track.c */
extern int ext_op_set_description(int, int, const char *, int, int); /* ext.c */
extern const struct symparse loadsyms[];

static void
read_rect(struct jv *v, coordxy *lx, coordxy *ly, coordxy *hx, coordxy *hy)
{
    *lx = get_int(v, "lowX"), *hx = get_int(v, "highX");
    *ly = get_int(v, "lowY"), *hy = get_int(v, "highY");
}

static void
read_dest(struct jv *v, dest_area *d)
{
    read_rect(json_member(v, "area"), &d->lx, &d->ly, &d->hx, &d->hy);
    read_rect(json_member(v, "exclusionArea"), &d->nlx, &d->nly, &d->nhx, &d->nhy);
}

static void
read_level_flags(struct jv *v)
{
    struct levelflags *f = &svl.level.flags;

    f->nfountains = get_int(v, "fountainCount");
    f->nsinks = get_int(v, "sinkCount");
    f->has_shop = get_bool(v, "hasShop");
    f->has_vault = get_bool(v, "hasVault");
    f->has_zoo = get_bool(v, "hasZoo");
    f->has_court = get_bool(v, "hasCourt");
    f->has_morgue = get_bool(v, "hasMorgue");
    f->has_beehive = get_bool(v, "hasBeehive");
    f->has_barracks = get_bool(v, "hasBarracks");
    f->has_temple = get_bool(v, "hasTemple");
    f->has_swamp = get_bool(v, "hasSwamp");
    f->noteleport = get_bool(v, "noTeleport");
    f->hardfloor = get_bool(v, "hardFloor");
    f->nommap = get_bool(v, "noMagicMapping");
    f->hero_memory = get_bool(v, "heroMemory");
    f->shortsighted = get_bool(v, "shortSightedMonsters");
    f->graveyard = get_bool(v, "graveyard");
    f->sokoban_rules = get_bool(v, "sokobanRules");
    f->is_maze_lev = get_bool(v, "maze");
    f->is_cavernous_lev = get_bool(v, "cavernous");
    f->arboreal = get_bool(v, "arboreal");
    f->has_town = get_bool(v, "hasTown");
    f->wizard_bones = get_bool(v, "wizardBones");
    f->corrmaze = get_bool(v, "corridorMaze");
    f->rndmongen = get_bool(v, "randomMonsterGeneration");
    f->deathdrops = get_bool(v, "deathDrops");
    f->noautosearch = get_bool(v, "noAutoSearch");
    f->fumaroles = get_bool(v, "fumaroles");
    f->stormy = get_bool(v, "stormy");
    f->temperature = get_int(v, "temperature");
    f->stasis_until = get_long(v, "stasisUntilMove");
}

/* one cell of the map's columns (an absent column is its default) */
struct cellref {
    struct jv *columns;
    int i;
};

static struct jv *
column_cell(const char *k, void *arg)
{
    struct cellref *c = (struct cellref *) arg;

    return json_element(json_member(c->columns, k), c->i);
}

static void
read_map(struct jv *map)
{
    struct jv *cols = json_member(map, "columns"), *mem = json_member(map, "memory"),
              *glyphs = json_member(mem, "rememberedGlyph"),
              *seen = json_member(mem, "lastSeenTerrain");
    struct cellref c;
    coordxy x, y;
    const char *s;

    c.columns = cols;
    for (y = 0; y < ROWNO; y++)
        for (x = 0; x < COLNO; x++) {
            struct rm *lev = &levl[x][y];
            schar typ;
            int fl, horizontal, t;

            c.i = y * COLNO + x;
            unproject(column_cell, &c, &typ, &fl, &horizontal);
            lev->typ = typ;
            lev->flags = fl;
            lev->horizontal = horizontal;
            lev->candig = jnum(column_cell(typ == SDOOR ? "arborealSecretDoor"
                                                        : "digDownAllowed",
                                           &c)) != 0;
            lev->lit = jnum(column_cell("lit", &c)) != 0;
            lev->waslit = jnum(column_cell("wasLit", &c)) != 0;
            lev->seenv = (int) jnum(column_cell("seenDirections", &c));
            lev->edge = jnum(column_cell("roomEdge", &c)) != 0;
            if ((s = jstr(column_cell("roomMembershipSearch", &c))) != 0)
                lev->roomno = key_value(LSK_ROOMSEARCH, s, NO_ROOM);
            else if (column_cell("room", &c)->t == 's')
                lev->roomno = id_number(column_cell("room", &c)) + ROOMOFFSET;
            else
                lev->roomno = NO_ROOM;
            lev->glyph = glyphs->t == 'a' ? read_remembered_glyph(json_element(glyphs, c.i))
                                          : GLYPH_UNEXPLORED;
            t = key_index(LSK_TERRAIN, jstr(json_element(seen, c.i)));
            svl.lastseentyp[x][y] = t < 0 ? STONE : t;
        }
}

static void
read_rooms(struct jv *L)
{
    struct jv *rooms = json_member(L, "rooms"), *order = json_member(L, "roomOrder");
    int k, i;

    svn.nroom = gn.nsubroom = 0;
    for (k = 0; k < jlen(order); k++) {
        int slot = (int) id_number(json_element(order, k));
        struct jv *r = &absent;
        struct mkroom *m;

        for (i = 0; i < jlen(rooms); i++)
            if (id_number(json_member(&rooms->v[i], "id")) == slot)
                r = &rooms->v[i];
        if (slot < 0 || slot >= SIZE(svr.rooms))
            continue;
        m = &svr.rooms[slot];
        (void) memset(m, 0, sizeof *m);
        read_rect(json_member(r, "bounds"), &m->lx, &m->ly, &m->hx, &m->hy);
        m->rtype = key_index(LSK_ROOMTYPE, get_str(r, "type"));
        m->orig_rtype = key_index(LSK_ROOMTYPE, get_str(r, "originalType"));
        m->rlit = get_bool(r, "lit");
        m->needfill = get_bool(r, "needsFilling")
                          ? (json_member(r, "fillingMode")->t == 's' ? 2 : 1) : 0;
        m->needjoining = get_bool(r, "needsJoining");
        m->fdoor = get_int(r, "firstDoorIndex");
        m->doorct = get_int(r, "doorCount");
        m->irregular = get_bool(r, "irregular");
        m->roomnoidx = get_int(r, "roomNumberIndex");
        m->nsubrooms = 0;
        for (i = 0; i < jlen(json_member(r, "subrooms")) && i < MAX_SUBROOMS; i++)
            m->sbrooms[m->nsubrooms++]
                = &svr.rooms[id_number(json_element(json_member(r, "subrooms"), i))];
        if (slot <= MAXNROFROOMS)
            svn.nroom++;
        else
            gn.nsubroom++;
    }
    svr.rooms[svn.nroom].hx = -1;
    gs.subrooms[gn.nsubroom].hx = -1;
}

static void
read_doors(struct jv *doors)
{
    int i, n = jlen(doors);

    if (n > svd.doors_alloc) {
        free(svd.doors);
        svd.doors = (coord *) alloc(n * sizeof (coord));
        svd.doors_alloc = n;
    }
    for (i = 0; i < n; i++) {
        svd.doors[i].x = (coordxy) jnum(json_element(json_element(doors, i), 0));
        svd.doors[i].y = (coordxy) jnum(json_element(json_element(doors, i), 1));
    }
    gd.doorindex = n;
}

/* the ID's entry in an entity map, by its key */
static struct jv *
entry(struct jv *map, const char *prefix, long id)
{
    char b[64];

    Sprintf(b, "%s:%ld", prefix, id);
    return json_member(map, b);
}

/* an object chain in a list's order (the IDs in `ids`) */
static struct obj *
chain_objects(struct jv *ids, int where, struct monst *carrier,
              struct obj *container)
{
    struct obj *head = 0, **tail = &head, *o;
    int i;

    for (i = 0; i < jlen(ids); i++) {
        if (!(o = OBJ_BY_ID(id_number(json_element(ids, i)))))
            continue;
        o->where = where;
        o->ocarry = carrier;
        if (container)
            o->ocontainer = container;
        o->nobj = 0;
        *tail = o, tail = &o->nobj;
    }
    return head;
}

/* every object made from a part: containers get their contents */
static void
read_objects(struct jv *objs)
{
    int i;

    for (i = 0; i < jlen(objs); i++)
        (void) read_object(&objs->v[i]);
    for (i = 0; i < jlen(objs); i++) {
        struct jv *r = &objs->v[i];
        struct obj *o = OBJ_BY_ID(id_number(json_member(r, "id")));

        read_object_monster(o, r);
        o->cobj = chain_objects(json_member(r, "contents"), OBJ_CONTAINED,
                                (struct monst *) 0, o);
    }
}

/* monsters made from a part, with their inventories and weapons */
static void
read_monsters(struct jv *mons)
{
    int i;

    for (i = 0; i < jlen(mons); i++) {
        struct jv *r = &mons->v[i];
        struct monst *m = read_monster(r, FALSE);

        m->minvent = chain_objects(json_member(r, "inventory"), OBJ_MINVENT, m,
                                   (struct obj *) 0);
        m->mw = OBJ_BY_ID(id_number(json_member(r, "wielded")));
    }
}

static void
read_traps(struct jv *traps, struct jv *order)
{
    struct trap **tail = &gf.ftrap;
    int i;

    for (i = 0; i < jlen(order); i++) {
        const char *id = jstr(json_element(order, i));
        struct jv *r = json_member(traps, id ? id : "");
        struct trap *t = newtrap();

        (void) memset(t, 0, sizeof *t);
        t->tx = get_x(r, "position"), t->ty = get_y(r, "position");
        t->ttyp = key_index(LSK_TRAP, get_str(r, "type"));
        level_of(json_member(r, "destinationLevel"), &t->dst);
        if (!t->dst.dlevel) /* none: as maketrap() leaves it */
            t->dst.dnum = t->dst.dlevel = -1;
        t->tseen = get_bool(r, "seen");
        t->once = get_bool(r, "triggeredOnce");
        t->madeby_u = get_bool(r, "madeByHero");
        if (json_member(r, "destinationPosition")->t == 'a') {
            t->teledest.x = get_x(r, "destinationPosition");
            t->teledest.y = get_y(r, "destinationPosition");
        }
        if (json_member(r, "launchPosition")->t == 'a') {
            t->launch.x = get_x(r, "launchPosition");
            t->launch.y = get_y(r, "launchPosition");
            t->launch2.x = get_x(r, "secondaryLaunchPosition");
            t->launch2.y = get_y(r, "secondaryLaunchPosition");
        }
        if (t->ttyp == PIT || t->ttyp == SPIKED_PIT)
            t->conjoined = get_int(r, "adjacentPitMask");
        if (t->ttyp == SQKY_BOARD)
            t->tnote = get_int(r, "noteIndex");
        *tail = t, tail = &t->ntrap;
    }
    *tail = 0;
}

static void
read_engravings(struct jv *engrs, struct jv *order)
{
    static const char *const types[] = { "", "dust", "engraving", "burn",
                                         "mark", "blood", "headstone" };
    int i;

    /* make_engr_at() puts each new one first */
    for (i = jlen(order) - 1; i >= 0; i--) {
        const char *id = jstr(json_element(order, i));
        struct jv *r = json_member(engrs, id ? id : "");
        const char *txt[text_states], *full[text_states];
        unsigned smem = 1;
        int k;
        struct engr *e;

        txt[actual_text] = get_str(r, "actualText");
        txt[remembered_text] = get_str(r, "rememberedText");
        txt[pristine_text] = get_str(r, "pristineText");
        /* the storage keeps any wiped-off prefix (9.2 recoverableText) */
        full[actual_text] = get_str(r, "recoverableText");
        full[remembered_text] = get_str(r, "recoverableRememberedText");
        full[pristine_text] = 0;
        for (k = 0; k < text_states; k++) {
            if (!txt[k])
                txt[k] = "";
            if (!full[k] || strlen(full[k]) < strlen(txt[k]))
                full[k] = txt[k];
            if (strlen(full[k]) + 1 > smem)
                smem = (unsigned) strlen(full[k]) + 1;
        }
        e = newengr(smem * 3);
        (void) memset(e, 0, smem * 3 + sizeof (struct engr));
        e->nxt_engr = head_engr;
        head_engr = e;
        e->engr_x = get_x(r, "position"), e->engr_y = get_y(r, "position");
        for (k = 0; k < text_states; k++) {
            char *base = engr_text_space(e) + k * smem;

            Strcpy(base, full[k]);
            e->engr_txt[k] = base + strlen(full[k]) - strlen(txt[k]);
        }
        e->engr_time = get_long(r, "completionMove");
        k = key_index_in(types, SIZE(types), get_str(r, "type"));
        e->engr_type = k < 0 ? DUST : k;
        e->engr_szeach = smem;
        e->engr_alloc = smem * 3;
        e->guardobjects = get_bool(r, "guardsObjects");
        e->nowipeout = get_bool(r, "wipeproof");
        e->eread = get_bool(r, "read");
        e->erevealed = get_bool(r, "revealed");
    }
}

static void
read_stairs(struct jv *stairs, struct jv *order)
{
    int i;

    /* stairway_add() puts each new one first */
    for (i = jlen(order) - 1; i >= 0; i--) {
        const char *id = jstr(json_element(order, i));
        struct jv *r = json_member(stairs, id ? id : "");
        d_level to;

        level_of(json_member(r, "destinationLevel"), &to);
        stairway_add(get_x(r, "position"), get_y(r, "position"), get_bool(r, "up"),
                     get_bool(r, "ladder"), &to);
        gs.stairs->u_traversed = get_bool(r, "traversedByHero");
    }
}

/* the light sources a part lists, in their chain order */
static void
read_light_sources(struct jv *lights, struct jv *order)
{
    int i;

    /* new_light_source() puts each new one first */
    for (i = jlen(order) - 1; i >= 0; i--) {
        const char *id = jstr(json_element(order, i));
        struct jv *r, *t;
        anything any;
        coordxy x = 0, y = 0;

        if (!id) {  /* a reference: "<part>#/entities/lightSources/<id>" */
            id = jstr(json_member(json_element(order, i), "$ref"));
            id = id ? strrchr(id, '/') + 1 : "";
        }
        r = json_member(lights, id);
        t = json_member(r, "target");
        any = cg.zeroany;
        if (get_bool(r, "heroAttached")) {
            any.a_monst = &gy.youmonst;
            x = u.ux, y = u.uy;
            new_light_source(x, y, get_int(r, "radius"), LS_MONSTER, &any);
        } else if (!strncmp(id, "light:object:", 13)) {
            struct obj *o = OBJ_BY_ID(id_number(t));

            if (!o)
                continue;
            any.a_obj = o;
            (void) get_obj_location(o, &x, &y, CONTAINED_TOO | BURIED_TOO);
            new_light_source(x, y, get_int(r, "radius"), LS_OBJECT, &any);
        } else {
            struct monst *m = MON_BY_ID(id_number(t));

            if (!m)
                continue;
            any.a_monst = m;
            new_light_source(m->mx, m->my, get_int(r, "radius"), LS_MONSTER, &any);
        }
    }
}

static void
read_exclusions(struct jv *zones)
{
    static const char *const types[] = {
        "down stair", "up stair", "portal", "branch", "teleport",
        "up teleport", "down teleport", "monster generation"
    };
    struct exclusion_zone **tail = &sve.exclusion_zones;
    int i, t;

    for (i = 0; i < jlen(zones); i++) {
        struct jv *z = json_element(zones, i);
        struct exclusion_zone *ez
            = (struct exclusion_zone *) alloc(sizeof *ez);

        t = key_index_in(types, SIZE(types), get_str(z, "type"));
        ez->zonetype = t < 0 ? LR_TELE : t;
        read_rect(json_member(z, "rectangle"), &ez->lx, &ez->ly, &ez->hx, &ez->hy);
        ez->next = 0;
        *tail = ez, tail = &ez->next;
    }
}

static void
read_cemetery(struct jv *cems)
{
    struct cemetery **tail = &svl.level.bonesinfo;
    int i;

    for (i = 0; i < jlen(cems); i++) {
        struct jv *r = json_element(cems, i);
        struct cemetery *c = (struct cemetery *) alloc(sizeof *c);
        const char *s;

        (void) memset(c, 0, sizeof *c);
        Strcpy(c->who, (s = get_str(r, "who")) ? s : "");
        Strcpy(c->how, (s = get_str(r, "deathReason")) ? s : "");
        Strcpy(c->when, (s = get_str(r, "deathDatetime")) ? s : "");
        c->frpx = get_x(r, "position"), c->frpy = get_y(r, "position");
        c->bonesknown = get_bool(r, "known");
        *tail = c, tail = &c->next;
    }
}

static void
read_shop_damage(struct jv *dmgs)
{
    struct damage **tail = &svl.level.damagelist;
    int i;

    for (i = 0; i < jlen(dmgs); i++) {
        struct jv *r = json_element(dmgs, i);
        struct damage *d = (struct damage *) alloc(sizeof *d);
        int fl;

        (void) memset(d, 0, sizeof *d);
        d->when = get_long(r, "createdMove");
        d->cost = get_long(r, "repairCost");
        d->place.x = get_x(r, "position"), d->place.y = get_y(r, "position");
        read_terrain_flag_state(json_member(r, "originalTerrain"), &d->typ, &fl);
        d->flags = (uchar) fl;
        *tail = d, tail = &d->next;
    }
}

/* ai.mazesofmenace.phase2.map-descriptions.v1 */
static void
read_map_descriptions(struct jv *ext)
{
    struct jv *ds = json_member(json_member(ext, "ai.mazesofmenace.phase2.map-descriptions.v1"),
                      "descriptions");
    int i, k;

    for (i = 0; i < jlen(ds); i++) {
        struct jv *d = json_element(ds, i);
        const char *g = get_str(d, "glyph");
        int sym = 0, color = NO_COLOR;

        if (g && g[0] && !g[1]) {
            sym = -(int) (unsigned char) g[0];
        } else if (g) {
            for (k = 0; loadsyms[k].range; k++)
                if (loadsyms[k].range == SYM_PCHAR
                    && !strcmp(loadsyms[k].name, g))
                    sym = loadsyms[k].idx + 1;
        }
        if (get_str(d, "color")) { /* a color option name or alias */
            color = match_str2clr((char *) get_str(d, "color"), TRUE);
            if (color == CLR_MAX)
                color = NO_COLOR;
        }
        (void) ext_op_set_description(get_x(d, "position"), get_y(d, "position"),
                                      get_str(d, "text"), sym, color);
    }
}

extern NhRegion *livesnap_add_gas_cloud(NhRect *, int, int);   /* region.c */

/* 9.7: the level's gas clouds, in table order; `moves` is when the level
   was last active (expirationMove is that plus the time to live) */
static void
read_regions(struct jv *regions, struct jv *order, long moves)
{
    int i, k;

    for (i = 0; i < jlen(order); i++) {
        const char *id = jstr(json_element(order, i)), *s;
        struct jv *r = json_member(regions, id ? id : ""), *rects = json_member(r, "rectangles"),
                  *a = json_member(r, "attachment"), *mons = json_member(r, "monstersInside");
        NhRect *rr = (NhRect *) alloc((jlen(rects) + 1) * sizeof (NhRect));
        NhRegion *reg;
        int cap;

        for (k = 0; k < jlen(rects); k++) {
            struct jv *x = json_element(rects, k);

            rr[k].lx = get_int(x, "lowX"), rr[k].hx = get_int(x, "highX");
            rr[k].ly = get_int(x, "lowY"), rr[k].hy = get_int(x, "highY");
        }
        reg = livesnap_add_gas_cloud(rr, jlen(rects), get_int(r, "damage"));
        free(rr);
        s = get_str(a, "kind");
        reg->attach_2_u = s && !strcmp(s, "hero");
        reg->attach_2_m = (s && !strcmp(s, "monster"))
                              ? (unsigned) id_number(json_member(a, "monster")) : 0;
        reg->enter_msg = (s = get_str(r, "enterMessage")) ? dupstr(s) : 0;
        reg->leave_msg = (s = get_str(r, "leaveMessage")) ? dupstr(s) : 0;
        reg->ttl = json_member(r, "expirationMove")->t == 's' || json_member(r, "expirationMove")->t == 'n'
                       ? get_long(r, "expirationMove") - moves : -1L;
        reg->player_flags = (get_bool(r, "heroInside") ? REG_HERO_INSIDE : 0)
                            | (get_bool(r, "blamedOnHero") ? 0 : REG_NOT_HEROS);
        free(reg->monsters);
        cap = get_int(r, "monsterRosterCapacity");
        if (cap < jlen(mons))
            cap = jlen(mons);
        reg->max_monst = cap;
        reg->monsters = cap ? (unsigned *) alloc(cap * sizeof (unsigned)) : 0;
        reg->n_monst = jlen(mons);
        for (k = 0; k < reg->n_monst; k++)
            reg->monsters[k] = (unsigned) id_number(json_element(mons, k));
        reg->visible = get_bool(r, "visible");
    }
}

/* Floor monsters and objects of a level onto the map, in their orders. */
static void
place_level_entities(struct jv *L)
{
    struct jv *ord = json_member(L, "ordering"), *piles = json_member(ord, "piles");
    struct monst *m, **mtail = &fmon;
    struct obj *o;
    int i, k;

    /* m_detach() counts each monster that dmonsfree() will free: the dead
       ones, except a vault guard kept until its corridor is gone */
    iflags.purge_monsters = 0;
    for (i = 0; i < jlen(json_member(ord, "monsters")); i++) {
        if (!(m = MON_BY_ID(id_number(json_element(json_member(ord, "monsters"), i)))))
            continue;
        m->nmon = 0;
        *mtail = m, mtail = &m->nmon;
        if (DEADMONSTER(m) && !m->isgd)
            iflags.purge_monsters++;
        if (m->mx && !DEADMONSTER(m) && !(m->mstate & (MON_DETACH | MON_MIGRATING)))
            svl.level.monsters[m->mx][m->my] = m;
    }
    fobj = chain_objects(json_member(ord, "floorObjects"), OBJ_FLOOR,
                         (struct monst *) 0, (struct obj *) 0);
    svl.level.buriedobjlist = chain_objects(json_member(ord, "buriedObjects"),
                                            OBJ_BURIED, (struct monst *) 0,
                                            (struct obj *) 0);
    for (i = 0; i < jlen(piles); i++) {
        struct jv *p = json_element(piles, i), *ids = json_member(p, "objects");
        coordxy x = get_x(p, "at"), y = get_y(p, "at");
        struct obj **tail = &svl.level.objects[x][y];

        for (k = 0; k < jlen(ids); k++) {
            if (!(o = OBJ_BY_ID(id_number(json_element(ids, k)))))
                continue;
            o->ox = x, o->oy = y;
            *tail = o, tail = &o->nexthere;
        }
        *tail = 0;
    }
    for (o = svl.level.buriedobjlist; o; o = o->nobj) {
        struct jv *r = entry(json_member(json_member(L, "entities"), "objects"), "object", o->o_id);

        o->ox = get_x(r, "position"), o->oy = get_y(r, "position");
    }
}

/* 9.6: the level's long worms, their segments put on the map */
static void
read_worms(struct jv *worms)
{
    static coord segs[COLNO * ROWNO];
    int i, k;

    for (i = 0; i < jlen(worms); i++) {
        struct jv *w = &worms->v[i], *sg = json_member(w, "segments");
        struct monst *m = MON_BY_ID(id_number(json_member(w, "monster")));
        int n = jlen(sg) < SIZE(segs) ? jlen(sg) : SIZE(segs);

        if (!m || !m->wormno)
            continue;
        for (k = 0; k < n; k++) {
            segs[k].x = (coordxy) jnum(json_element(json_element(sg, k), 0));
            segs[k].y = (coordxy) jnum(json_element(json_element(sg, k), 1));
        }
        livesnap_set_worm(m, segs, n, get_long(w, "nextGrowthMove"));
    }
}

/* Build a level from its document as the level in memory (u.uz is its
   address).  Its timers, which the global part schedules, come later. */
/* the Plane of Water's bubbles or the Plane of Air's clouds, linked in
   the record's order; the terrain under them is in the map already.  Only
   the level in play, read last, names the bubble the hero's next move may
   steer. */
static void
read_water_level(struct jv *w)
{
    struct jv *bubbles = json_member(w, "bubbles"), *order = json_member(w, "order");
    struct bubble *b;
    int i, row;

    svb.bbubbles = ge.ebubbles = (struct bubble *) 0;
    livesnap_hero_bubble = (struct bubble *) 0;
    if (w->t != 'o')
        return;
    svx.xmin = get_int(json_member(w, "bounds"), "lowX") - 1;
    svx.xmax = get_int(json_member(w, "bounds"), "highX") + 1;
    svy.ymin = get_int(json_member(w, "bounds"), "lowY") - 1;
    svy.ymax = get_int(json_member(w, "bounds"), "highY") + 1;
    for (i = 0; i < jlen(order); i++) {
        struct jv *v = json_member(bubbles, jstr(json_element(order, i)));

        b = (struct bubble *) alloc(sizeof *b);
        (void) memset((genericptr_t) b, 0, sizeof *b);
        b->x = get_x(v, "origin"), b->y = get_y(v, "origin");
        b->dx = get_int(json_member(v, "velocity"), "dx");
        b->dy = get_int(json_member(v, "velocity"), "dy");
        b->bm[0] = get_int(v, "width"), b->bm[1] = get_int(v, "height");
        for (row = 0; row < b->bm[1] && row < MAX_BMASK; row++)
            b->bm[2 + row] = (uchar) jnum(json_element(json_member(v, "rows"), row));
        b->prev = ge.ebubbles;
        if (ge.ebubbles)
            ge.ebubbles->next = b;
        else
            svb.bbubbles = b;
        ge.ebubbles = b;
        if (json_member(w, "heroSteeringBubble")->t == 's'
            && !strcmp(jstr(json_member(w, "heroSteeringBubble")), jstr(json_element(order, i))))
            livesnap_hero_bubble = b;
    }
}

static void
read_level(struct jv *L)
{
    struct jv *ents = json_member(L, "entities"), *ord = json_member(L, "ordering"),
              *track = json_member(L, "heroTrack");
    int i, cap;
    coord *slots;
    int count, next;

    clear_level_structures();
    /* as level_finalize_topology() leaves a built level: no map offset, so
       a Lua script's coordinates later (the tutorial's) are absolute */
    gx.xstart = gy.ystart = 0;
    read_level_flags(json_member(L, "flags"));
    read_dest(json_member(json_member(L, "arrival"), "upDestination"), &svu.updest);
    read_dest(json_member(json_member(L, "arrival"), "downDestination"), &svd.dndest);
    read_map(json_member(L, "map"));
    read_doors(json_member(L, "doors"));
    read_rooms(L);
    read_objects(json_member(ents, "objects"));
    read_monsters(json_member(ents, "monsters"));
    place_level_entities(L);
    read_worms(json_member(ents, "worms"));
    read_traps(json_member(ents, "traps"), json_member(ord, "traps"));
    read_engravings(json_member(ents, "engravings"), json_member(ord, "engravings"));
    read_stairs(json_member(ents, "stairs"), json_member(ord, "stairs"));
    read_cemetery(json_member(ents, "cemetery"));
    read_shop_damage(json_member(ents, "shopDamage"));
    read_exclusions(json_member(L, "exclusions"));
    for (i = 0; i < jlen(json_member(L, "rooms")); i++) {
        struct jv *r = &json_member(L, "rooms")->v[i];
        long slot = id_number(json_member(r, "id"));

        if (slot >= 0 && slot < SIZE(svr.rooms))
            svr.rooms[slot].resident = MON_BY_ID(id_number(json_member(r, "resident")));
    }
    cap = get_int(L, "regionAllocationCapacity");
    if (cap > 0) {
        gr.regions = (NhRegion **) alloc(cap * sizeof (NhRegion *));
        gm.max_regions = cap;
    }
    read_regions(json_member(ents, "regions"), json_member(ord, "regions"), get_long(L, "lastActiveMove"));
    read_water_level(json_member(L, "waterLevel"));
    livesnap_hero_track(&count, &next, &slots);
    for (i = 0; i < 100; i++) {
        slots[i].x = (coordxy) jnum(json_element(json_element(json_member(track, "slots"), i), 0));
        slots[i].y = (coordxy) jnum(json_element(json_element(json_member(track, "slots"), i), 1));
    }
    livesnap_set_hero_track(get_int(track, "count"), get_int(track, "nextIndex"));
    read_light_sources(json_member(ents, "lightSources"), json_member(ord, "lightSources"));
}
