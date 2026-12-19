/* ---- the global entities ----------------------------------------------------- */

/* where a migrating object is bound (livesnap.c put_object_placement) */
static void
read_migration(struct obj *o, struct jv *p)
{
    struct jv *t = json_member(p, "migrationTraits");
    d_level to, from;
    long mask;
    int i;

    level_of(json_member(p, "destination"), &to);
    level_of(json_member(p, "migrationOrigin"), &from);
    o->ox = to.dnum, o->oy = to.dlevel;
    o->omigr_from_dnum = from.dnum, o->omigr_from_dlevel = from.dlevel;
    mask = key_index(LSK_MIGR_ARRIVAL, get_str(p, "arrival"));
    if (mask < 0)
        mask = 0;
    if (get_bool(p, "doNotBreak")) mask |= MIGR_NOBREAK;
    if (get_bool(p, "doNotScatter")) mask |= MIGR_NOSCATTER;
    if (get_bool(p, "toSpecies")) mask |= MIGR_TO_SPECIES;
    if (get_bool(p, "leftovers")) mask |= MIGR_LEFTOVERS;
    o->owornmask = mask;
    if (mask & MIGR_TO_SPECIES) {
        o->corpsenm = 0;
        for (i = 0; i < jlen(t); i++)
            o->corpsenm |= (int) key_value(LSK_MIGR_TRAIT, jstr(json_element(t, i)), 0);
    }
}

static void
read_global_entities(struct jv *g)
{
    struct jv *ents = json_member(g, "entities"), *ord = json_member(g, "ordering"),
              *objs = json_member(ents, "objects");
    struct monst *m, **mtail = &gm.migrating_mons;
    struct obj *o;
    int i;

    read_objects(objs);
    read_monsters(json_member(ents, "monsters"));
    gi.invent = chain_objects(json_member(json_member(g, "hero"), "inventory"), OBJ_INVENT,
                              (struct monst *) 0, (struct obj *) 0);
    gm.migrating_objs = chain_objects(json_member(ord, "migratingObjects"), OBJ_MIGRATING,
                                      (struct monst *) 0, (struct obj *) 0);
    for (o = gm.migrating_objs; o; o = o->nobj)
        read_migration(o, json_member(entry(objs, "object", o->o_id), "placement"));
    for (i = 0; i < jlen(json_member(ord, "migratingMonsters")); i++) {
        if (!(m = MON_BY_ID(id_number(json_element(json_member(ord, "migratingMonsters"), i)))))
            continue;
        m->nmon = 0;
        *mtail = m, mtail = &m->nmon;
    }
}
