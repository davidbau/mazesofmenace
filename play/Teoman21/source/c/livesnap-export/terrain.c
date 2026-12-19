/* ---- 8.2 / 9.8: terrain and its five flag bits -------------------------- */

/* One square's semantic terrain facts (MapColumns, TerrainFlagState). */
struct cell {
    const char *terrain, *orientation, *doorState, *dbDir, *dbSub,
        *ladder, *ice, *altar, *roomSearch;
    int wallMode, residue, room;          /* wallMode/room -1: null */
    boolean nonDig, nonPass, doorTrapped, sinkPudding, sinkDishwasher,
        sinkRing, treeLooted, treeSwarm, throneLooted, fountainLooted,
        fountainWarned, fountainBlessed, graveEmpty, graveDisturbed,
        altarShrine, altarSanctum, digDown, arborealSdoor, lit, wasLit,
        roomEdge;
    int seenv;
};

static boolean
is_wall_typ(int typ)
{
    return (typ >= VWALL && typ <= DBWALL);
}

static void
project_flags(int typ, int fl, int horizontal, struct cell *c)
{
    int named = 0;

    (void) memset(c, 0, sizeof *c);
    c->wallMode = -1;
    c->room = -1;
    c->terrain = table_entry(LSK_TERRAIN, LSK_TERRAIN_N, typ);
    if (is_wall_typ(typ)) {
        c->wallMode = fl & WM_MASK;
        c->nonDig = (fl & W_NONDIGGABLE) != 0;
        c->nonPass = (fl & W_NONPASSWALL) != 0;
        named = 0x1f;
    } else if (typ == SDOOR) {
        c->wallMode = fl & WM_MASK;
        c->doorState = (fl & D_LOCKED) ? "locked" : 0;
        c->doorTrapped = (fl & D_TRAPPED) != 0;
        named = 0x1f;
    } else if (typ == DOOR) {
        int d = fl & ~D_TRAPPED;

        c->doorState = d == D_NODOOR ? "doorway" : (d & D_BROKEN) ? "broken"
                       : (d & D_ISOPEN) ? "open" : (d & D_LOCKED) ? "locked"
                       : "closed";
        c->doorTrapped = (fl & D_TRAPPED) != 0;
        named = 0x1f;
    } else if (typ == DRAWBRIDGE_UP || typ == DRAWBRIDGE_DOWN) {
        c->dbDir = table_entry(LSK_DB_DIR, LSK_DB_DIR_N, fl & DB_DIR);
        c->dbSub = valkey(LSK_DB_SUBSTRATE, fl & DB_UNDER);
        named = 0x1f;
    } else if (typ == ALTAR) {
        c->altar = alignment_key(Amask2align(fl & AM_MASK));
        c->altarShrine = (fl & AM_SHRINE) != 0;
        c->altarSanctum = (fl & AM_SANCTUM) != 0;
        named = 0x1f;
    } else if (typ == STONE || typ == IRONBARS) {
        c->nonDig = (fl & W_NONDIGGABLE) != 0;
        c->nonPass = (fl & W_NONPASSWALL) != 0;
        named = W_NONDIGGABLE | W_NONPASSWALL;
    } else if (typ == TREE) {
        c->treeLooted = (fl & TREE_LOOTED) != 0;
        c->treeSwarm = (fl & TREE_SWARM) != 0;
        c->nonDig = (fl & W_NONDIGGABLE) != 0;
        c->nonPass = (fl & W_NONPASSWALL) != 0;
        named = 1 | 2 | 8 | 16;
    } else if (typ == SINK) {
        c->sinkPudding = (fl & S_LPUDDING) != 0;
        c->sinkDishwasher = (fl & S_LDWASHER) != 0;
        c->sinkRing = (fl & S_LRING) != 0;
        named = 7;
    } else if (typ == FOUNTAIN) {
        c->fountainLooted = (fl & F_LOOTED) != 0;
        c->fountainWarned = (fl & F_WARNED) != 0;
        named = 3;
    } else if (typ == LADDER) {
        c->ladder = valkey(LSK_LADDER, fl & 3);
        named = 3;
    } else if (typ == ICE) {
        c->ice = valkey(LSK_ICE, fl & (ICED_POOL | ICED_MOAT));
        named = ICED_POOL | ICED_MOAT;
    } else if (typ == THRONE) {
        c->throneLooted = (fl & T_LOOTED) != 0;
        named = 1;
    } else if (typ == GRAVE) {
        c->graveEmpty = (fl & 1) != 0;
        named = 1;
    }
    c->residue = fl & ~named;
    if (is_wall_typ(typ) || typ == DOOR || typ == SDOOR || typ == IRONBARS
        || typ == DRAWBRIDGE_UP || typ == DRAWBRIDGE_DOWN)
        c->orientation = horizontal ? "horizontal" : "vertical";
    else if (typ == FOUNTAIN)
        c->fountainBlessed = horizontal;
    else if (typ == GRAVE)
        c->graveDisturbed = horizontal;
    else
        c->orientation = horizontal ? "horizontal" : 0;
}

/* the flag fields of a TerrainFlagState (shop damage, fake corridors) */
static void
put_flag_fields(struct cell *c)
{
    if (c->wallMode >= 0)
        field_int("wallMode", c->wallMode);
    field_bool("wallNonDiggable", c->nonDig);
    field_bool("wallNonPassable", c->nonPass);
    field_str("doorState", c->doorState);
    field_bool("doorTrapped", c->doorTrapped);
    field_int("terrainTransitionResidue", c->residue);
    field_str("drawbridgeDirection", c->dbDir);
    field_str("drawbridgeSubstrate", c->dbSub);
    field_bool("sinkLootedPudding", c->sinkPudding);
    field_bool("sinkLootedDishwasher", c->sinkDishwasher);
    field_bool("sinkLootedRing", c->sinkRing);
    field_bool("treeLooted", c->treeLooted);
    field_bool("treeSwarmReleased", c->treeSwarm);
    field_bool("throneLooted", c->throneLooted);
    field_bool("fountainLooted", c->fountainLooted);
    field_bool("fountainWarned", c->fountainWarned);
    field_str("ladderDirection", c->ladder);
    field_str("iceOrigin", c->ice);
    field_bool("graveEmpty", c->graveEmpty);
    field_str("altarAlignment", c->altar);
    field_bool("altarShrine", c->altarShrine);
    field_bool("altarSanctum", c->altarSanctum);
}

static void
put_terrain_flag_state(int typ, int fl)
{
    struct cell c;

    project_flags(typ, fl, 0, &c);
    begin_map();
    field_str("terrain", c.terrain);
    put_flag_fields(&c);
    end_map();
}

static void
read_cell(coordxy x, coordxy y, struct cell *c)
{
    struct rm *lev = &levl[x][y];

    project_flags(lev->typ, lev->flags, lev->horizontal, c);
    if (lev->typ == SDOOR)
        c->arborealSdoor = lev->candig;
    else
        c->digDown = lev->candig;
    c->lit = lev->lit;
    c->wasLit = lev->waslit;
    c->seenv = lev->seenv;
    c->roomEdge = lev->edge;
    if (lev->roomno == SHARED || lev->roomno == SHARED_PLUS)
        c->roomSearch = valkey(LSK_ROOMSEARCH, lev->roomno);
    else if (lev->roomno >= ROOMOFFSET)
        c->room = lev->roomno - ROOMOFFSET;
}

/* one map column: every square, row by row (cellOrder row-major-yx) */
#define CELLS(x, y) for (y = 0; y < ROWNO; y++) for (x = 0; x < COLNO; x++)

enum colkind { C_STR, C_INT, C_BOOL, C_ROOM };

/* whether a written column array holds only its default (null, false, 0,
   or "stone" for terrain) in every cell */
static boolean
all_default(const char *p)
{
    p = strchr(p, '[') + 1;
    for (;;) {
        size_t n = strcspn(p, ",]");

        if (!((n == 4 && !strncmp(p, "null", 4))
              || (n == 5 && !strncmp(p, "false", 5))
              || (n == 1 && *p == '0')
              || (n == 7 && !strncmp(p, "\"stone\"", 7))))
            return FALSE;
        if (p[n] == ']')
            return TRUE;
        p += n + 1;
    }
}

/* one map column; an all-default column is left out (FIELDS.md 8.2: an
   absent column is its default everywhere) */
static void
put_column(const char *name, int which)
{
    coordxy x, y;
    struct cell c;
    size_t start = olen;
    unsigned char comma = need_comma[jdepth];

    key(name);
    begin_list();
    CELLS(x, y) {
        read_cell(x, y, &c);
        switch (which) {
        case 0: value_str(c.terrain); break;
        case 1: value_str(c.orientation); break;
        case 2: if (c.wallMode < 0) value_null(); else value_int(c.wallMode); break;
        case 3: value_bool(c.nonDig); break;
        case 4: value_bool(c.nonPass); break;
        case 5: value_str(c.doorState); break;
        case 6: value_bool(c.doorTrapped); break;
        case 7: value_int(c.residue); break;
        case 8: value_str(c.dbDir); break;
        case 9: value_str(c.dbSub); break;
        case 10: value_bool(c.sinkPudding); break;
        case 11: value_bool(c.sinkDishwasher); break;
        case 12: value_bool(c.sinkRing); break;
        case 13: value_bool(c.treeLooted); break;
        case 14: value_bool(c.treeSwarm); break;
        case 15: value_bool(c.throneLooted); break;
        case 16: value_bool(c.fountainLooted); break;
        case 17: value_bool(c.fountainWarned); break;
        case 18: value_bool(c.fountainBlessed); break;
        case 19: value_str(c.ladder); break;
        case 20: value_str(c.ice); break;
        case 21: value_bool(c.graveEmpty); break;
        case 22: value_bool(c.graveDisturbed); break;
        case 23: value_str(c.altar); break;
        case 24: value_bool(c.altarShrine); break;
        case 25: value_bool(c.altarSanctum); break;
        case 26: value_bool(c.digDown); break;
        case 27: value_bool(c.arborealSdoor); break;
        case 28: value_bool(c.lit); break;
        case 29: value_bool(c.wasLit); break;
        case 30: value_int(c.seenv); break;
        case 31: value_str(c.roomSearch); break;
        case 32: if (c.room < 0) value_null(); else value_id("room", c.room); break;
        case 33: value_bool(c.roomEdge); break;
        }
    }
    end_list();
    if (all_default(out + start)) {
        olen = start, out[olen] = 0;
        need_comma[jdepth] = comma;
    }
}

static const char *const column_names[] = {
    "terrain", "orientation", "wallMode", "wallNonDiggable",
    "wallNonPassable", "doorState", "doorTrapped", "terrainTransitionResidue",
    "drawbridgeDirection", "drawbridgeSubstrate", "sinkLootedPudding",
    "sinkLootedDishwasher", "sinkLootedRing", "treeLooted",
    "treeSwarmReleased", "throneLooted", "fountainLooted", "fountainWarned",
    "fountainBlessed", "ladderDirection", "iceOrigin", "graveEmpty",
    "graveDisturbed", "altarAlignment", "altarShrine", "altarSanctum",
    "digDownAllowed", "arborealSecretDoor", "lit", "wasLit",
    "seenDirections", "roomMembershipSearch", "room", "roomEdge", 0
};

static void
put_map(void)
{
    coordxy x, y;
    int i;

    key("map");
    begin_map();
    field_int("width", COLNO);
    field_int("height", ROWNO);
    field_str("cellOrder", "row-major-yx");
    key("columns");
    begin_map();
    for (i = 0; column_names[i]; i++)
        put_column(column_names[i], i);
    end_map();
    key("memory");
    begin_map();
    key("rememberedGlyph");
    begin_list();
    CELLS(x, y) put_remembered_glyph(levl[x][y].glyph);
    end_list();
    key("lastSeenTerrain");
    begin_list();
    CELLS(x, y) value_str(table_entry(LSK_TERRAIN, LSK_TERRAIN_N, svl.lastseentyp[x][y]));
    end_list();
    end_map();
    end_map();
}
