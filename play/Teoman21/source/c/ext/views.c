/* ---- 7. views --------------------------------------------------------- */

/* an ObjectView; quantity < 0 is the object's own */
static void
put_object_n(struct obj *o, long quantity)
{
    struct ext_otype *t = ext_otype(o->otyp);
    char cls[2];

    cls[0] = def_oc_syms[(int) objects[o->otyp].oc_class].sym, cls[1] = 0;
    json_emit("{");
    json_key("oid", TRUE), json_int(o->o_id);
    field_str("id", OBJ_NAME(objects[o->otyp]));
    field_str("type", t ? t->id : OBJ_NAME(objects[o->otyp]));
    field_int("quantity", quantity < 0 ? o->quan : quantity);
    field_str("class", cls);
    field_str("material", materialnm[objects[o->otyp].oc_material]);
    field_str("called", has_oname(o) ? ONAME(o) : (char *) 0);
    field_int("eroded", o->oeroded);
    field_str("artifact", o->oartifact ? artifact_id(o->oartifact) : (char *) 0);
    field_bool("locked", o->olocked);
    field_bool("broken", o->obroken);
    json_emit("}");
}

static void
put_object(struct obj *o)
{
    put_object_n(o, -1L);
}

static const char *
mon_name(struct permonst *pm)
{
    return pm->pmnames[MALE] ? pm->pmnames[MALE] : pm->pmnames[NEUTRAL];
}

static void
put_monster(struct monst *m)
{
    struct ext_mtype *t = ext_mtype(monsndx(m->data));

    json_emit("{");
    json_key("mid", TRUE), json_int(m->m_id);
    field_str("name", mon_name(m->data));
    field_str("type", t ? t->id : mon_name(m->data));
    field_str("called", has_mgivenname(m) ? MGIVENNAME(m) : (char *) 0);
    field_int("x", m->mx);
    field_int("y", m->my);
    field_bool("peaceful", m->mpeaceful);
    field_bool("tame", m->mtame);
    json_emit("}");
}

static void
put_xy(const char *k, coordxy x, coordxy y, boolean first)
{
    json_key(k, first);
    json_emit("{");
    json_key("x", TRUE), json_int(x);
    field_int("y", y);
    json_emit("}");
}

/* "dungeon:<dnum>:<dlevel>" */
static void
put_place(const char *k, d_level *lev)
{
    char b[64];

    Sprintf(b, "dungeon:%d:%d", lev->dnum, lev->dlevel);
    field_str(k, b);
}

static boolean
carried_somewhere(struct obj *chain, unsigned oid)
{
    struct obj *o;

    for (o = chain; o; o = o->nobj)
        if (o->o_id == oid || (Has_contents(o) && carried_somewhere(o->cobj, oid)))
            return TRUE;
    return FALSE;
}
