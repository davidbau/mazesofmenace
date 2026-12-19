/* ---- 14. objects by id ------------------------------------------------- */

static struct obj *
find_in(struct obj *chain, unsigned oid)
{
    struct obj *o, *found;

    for (o = chain; o; o = o->nobj) {
        if (o->o_id == oid)
            return o;
        if (Has_contents(o) && (found = find_in(o->cobj, oid)) != 0)
            return found;
    }
    return 0;
}

/* Where an object is, for the operations that reach it:
   1 hero's pack, 2 floor here, 3 buried here, 4 a monster's pack here
   (each at any depth inside containers). */
static struct obj *
find_object(unsigned oid, int *where, struct monst **owner)
{
    struct obj *o;
    struct monst *m;

    if ((o = find_in(gi.invent, oid)) != 0)
        return *where = 1, o;
    if ((o = find_in(fobj, oid)) != 0)
        return *where = 2, o;
    if ((o = find_in(svl.level.buriedobjlist, oid)) != 0)
        return *where = 3, o;
    for (m = fmon; m; m = m->nmon)
        if (!DEADMONSTER(m) && (o = find_in(m->minvent, oid)) != 0) {
            if (owner)
                *owner = m;
            return *where = 4, o;
        }
    return *where = 0, (struct obj *) 0;
}

/* After something left container `box`: the containers around it weigh
   what they now hold.  Returns the outermost one. */
static struct obj *
reweigh_from(struct obj *box)
{
    for (;;) {
        box->owt = weight(box);
        if (box->where != OBJ_CONTAINED)
            return box;
        box = box->ocontainer;
    }
}

/* the outermost object holding o (o itself when not contained) */
static struct obj *
outermost(struct obj *o)
{
    while (o->where == OBJ_CONTAINED)
        o = o->ocontainer;
    return o;
}

static int
objtype_by_name(const char *id)
{
    int otyp = ext_object_by_id(id);

    return otyp >= 0 ? otyp : ext_find_native_object(id);
}

/* buc: 1 blessed, -1 cursed, 0 uncursed, other: as made */
static void
set_buc(struct obj *o, int buc)
{
    if (buc == 1)
        bless(o);
    else if (buc == -1)
        curse(o);
    else if (buc == 0)
        uncurse(o);
}
