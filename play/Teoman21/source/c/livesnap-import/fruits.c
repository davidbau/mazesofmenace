/* ---- 11.4: fruits ------------------------------------------------------------- */

static void
read_fruits(struct jv *fruits)
{
    struct fruit *f, **tail = &gf.ffruit;
    int i;

    while ((f = gf.ffruit) != 0)
        gf.ffruit = f->nextf, free(f);
    for (i = 0; i < jlen(fruits); i++) {
        struct jv *v = json_element(fruits, i);
        const char *s = get_str(v, "name");

        f = (struct fruit *) alloc(sizeof *f);
        (void) memset(f, 0, sizeof *f);
        f->fid = (int) id_number(json_member(v, "id"));
        Strcpy(f->fname, s ? s : "");
        *tail = f, tail = &f->nextf;
    }
}
