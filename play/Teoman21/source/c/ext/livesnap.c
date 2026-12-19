/* ---- 22. Livesnap (c/livesnap.c) ------------------------------------- */

/* "mod:<id>" for a module type, or null for a native one */
const char *
ext_object_key(int otyp)
{
    static char b[80];
    struct ext_otype *t = ext_otype(otyp);

    if (!t)
        return 0;
    Sprintf(b, "mod:%s", t->id);
    return b;
}

const char *
ext_monster_key(int mndx)
{
    static char b[80];
    struct ext_mtype *t = ext_mtype(mndx);

    if (!t)
        return 0;
    Sprintf(b, "mod:%s", t->id);
    return b;
}

const char *
ext_artifact_key(int artinum)
{
    static char b[80];
    const char *id = artifact_id(artinum);

    if (!id)
        return 0;
    Sprintf(b, "mod:%s", id);
    return b;
}

/* the native type a module object type is like */
int
ext_like_otyp(int otyp)
{
    struct ext_otype *t = ext_otype(otyp);

    return t ? t->like : otyp;
}

/* the current level's map descriptions, one by one (row-major order) */
int
ext_description_at(int i, int *x, int *y, const char **text, int *sym,
                   int *color)
{
    struct map_description *d, *pick = 0;
    int n = 0;
    coordxy cx, cy;

    for (cy = 0; cy < ROWNO; cy++)
        for (cx = 0; cx < COLNO; cx++)
            if ((d = desc_at(cx, cy)) != 0 && n++ == i) {
                pick = d;
                goto found;
            }
 found:
    if (!pick)
        return 0;
    *x = pick->x, *y = pick->y;
    *text = pick->text;
    *sym = pick->sym;
    *color = pick->color;
    return 1;
}
