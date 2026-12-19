/* ---- entities by ID ------------------------------------------------------ */

/* Every object and monster of the record, made before any is placed, so a
   reference can be resolved whichever comes first. */
struct idmap {
    unsigned id;
    void *p;
};
static struct idmap *objmap, *monmap;
static int nobjs, nmons, capobjs, capmons;

static void
remember(struct idmap **map, int *n, int *cap, unsigned id, void *p)
{
    if (*n == *cap)
        *map = (struct idmap *) realloc(*map, (*cap = *cap ? *cap * 2 : 64)
                                                  * sizeof **map);
    (*map)[*n].id = id, (*map)[(*n)++].p = p;
}

static void *
recall(struct idmap *map, int n, unsigned id)
{
    int i;

    for (i = 0; i < n; i++)
        if (map[i].id == id)
            return map[i].p;
    return (void *) 0;
}

#define OBJ_BY_ID(id) ((struct obj *) recall(objmap, nobjs, (unsigned) (id)))
#define MON_BY_ID(id) ((struct monst *) recall(monmap, nmons, (unsigned) (id)))
