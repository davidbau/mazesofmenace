/* ---- 21. NetHack's own save files (save.c, restore.c) ------------------ */

/* The extension part of a saved game, after everything else in it: the
   enabled modules with each one's api.state (JSON from the host), then
   every level's map descriptions.  A restore loads those modules as a new
   game does, their saved state replacing what install(api) set (API.md: a
   restored game loads the modules its save records). */
void
ext_save(NHFILE *nhfp)
{
    char *saved = js_ext_query("saved", 0, 0);
    struct map_description *d;
    int len = (int) strlen(saved), n = 0, k, v[6];

    Sfo_int(nhfp, &len, "ext-modules-length");
    if (len)
        Sfo_char(nhfp, saved, "ext-modules", len);
    free(saved);
    for (d = descs; d; d = d->next)
        n++;
    Sfo_int(nhfp, &n, "ext-descriptions");
    for (d = descs; d; d = d->next) {
        v[0] = d->lev.dnum, v[1] = d->lev.dlevel, v[2] = d->x, v[3] = d->y;
        v[4] = d->sym, v[5] = d->color;
        for (k = 0; k < 6; k++)
            Sfo_int(nhfp, &v[k], "ext-description");
        Sfo_char(nhfp, d->text, "ext-description-text", sizeof d->text);
    }
}

void
ext_restore(NHFILE *nhfp)
{
    struct map_description *d, **tail = &descs;
    int len = 0, n = 0, i, k, v[6];

    Sfi_int(nhfp, &len, "ext-modules-length");
    if (len > 0) {
        char *saved = (char *) alloc((unsigned) len + 1);

        Sfi_char(nhfp, saved, "ext-modules", len);
        saved[len] = '\0';
        js_ext_resume(saved);
        free(saved);
        ext_load_modules();
    }
    Sfi_int(nhfp, &n, "ext-descriptions");
    for (i = 0; i < n; i++) {
        d = (struct map_description *) alloc(sizeof *d);
        for (k = 0; k < 6; k++)
            Sfi_int(nhfp, &v[k], "ext-description");
        Sfi_char(nhfp, d->text, "ext-description-text", sizeof d->text);
        d->lev.dnum = v[0], d->lev.dlevel = v[1], d->x = v[2], d->y = v[3];
        d->sym = v[4], d->color = v[5];
        d->next = 0;
        *tail = d, tail = &d->next;
        ext_ndescs++;
    }
}
