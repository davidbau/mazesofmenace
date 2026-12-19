/* ---- ownership: which part a thing belongs to ---------------------------- */

static const char *cur_part;    /* the part being written: "global" or level */
static char level_part[32];      /* "level:<n>" of the level being written */
static boolean leaving;          /* it is a level the hero is leaving (or a
                                    restore is writing to its file) */
static long level_moves;         /* that level's last active move */

/* JSON text of members or elements, after any written before them */
static void
raw_list(const char *s)
{
    if (!s || !*s)
        return;
    if (need_comma[jdepth])
        emit(",");
    emit(s);
    need_comma[jdepth] = 1;
}

/* a reference to an entity owned by `part` */
static void
value_ref_in(const char *part, const char *kind, const char *prefix, long n)
{
    char b[128];

    if (!strcmp(part, cur_part))
        Sprintf(b, "#/entities/%s/%s:%ld", kind, prefix, n);
    else
        Sprintf(b, "%s#/entities/%s/%s:%ld", part, kind, prefix, n);
    begin_map();
    key("$ref");
    value_str(b);
    end_map();
}

static boolean on_level_chain(struct monst *);

/* the part that owns a monster: its level, or global while it migrates */
static const char *
monster_part(struct monst *m)
{
    return (m && on_level_chain(m)) ? level_part : "global";
}

static const char *
object_part(struct obj *o)
{
    while (o->where == OBJ_CONTAINED)
        o = o->ocontainer;
    switch (o->where) {
    case OBJ_FLOOR:
    case OBJ_BURIED:
        return level_part;
    case OBJ_MINVENT:
        return monster_part(o->ocarry);
    default:
        return "global";
    }
}

static void
value_object_ref(struct obj *o)
{
    if (!o)
        value_null();
    else
        value_ref_in(object_part(o), "objects", "object", o->o_id);
}

static void
value_monster_ref(struct monst *m)
{
    if (!m)
        value_null();
    else
        value_ref_in(monster_part(m), "monsters", "monster", m->m_id);
}

/* the part that owns a light source: its target's (FIELDS.md 9.4); the
   hero's own light is global */
static const char *
light_part(light_source *ls)
{
    if (ls->type == LS_OBJECT)
        return object_part((struct obj *) ls->id.a_obj);
    if (ls->id.a_monst == &gy.youmonst)
        return "global";
    return monster_part((struct monst *) ls->id.a_monst);
}
