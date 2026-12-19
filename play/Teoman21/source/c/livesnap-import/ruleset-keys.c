/* ---- ruleset keys back to C values --------------------------------------- */

static int
key_index_in(const char *const *t, int n, const char *k)
{
    int i;

    if (k)
        for (i = 0; i < n; i++)
            if (t[i] && !strcmp(t[i], k))
                return i;
    return -1;
}

static long
key_value(const struct ls_valkey *t, const char *k, long dflt)
{
    if (k)
        for (; t->key; t++)
            if (!strcmp(t->key, k))
                return t->value;
    return dflt;
}

#define key_index(table, k) key_index_in(table, table##_N, (k))

extern int ext_object_by_id(const char *), ext_monster_by_id(const char *);
extern int ext_artifact_by_key(const char *), ext_like_otyp(int);

static int
otyp_of(const char *k)
{
    if (k && !strncmp(k, "mod:", 4))
        return ext_object_by_id(k + 4);
    return key_index(LSK_OBJECT, k);
}

static int
mndx_of(const char *k)
{
    if (!k)
        return NON_PM;
    if (!strncmp(k, "mod:", 4))
        return ext_monster_by_id(k + 4);
    return key_index(LSK_MONSTER, k);
}

static int
artifact_of(const char *k)
{
    if (!k)
        return 0;
    if (!strncmp(k, "mod:", 4))
        return ext_artifact_by_key(k + 4);
    return key_index(LSK_ARTIFACT, k);
}

static aligntyp
align_of(const char *k)
{
    return (aligntyp) key_value(LSK_ALIGNMENT, k, A_NONE);
}

/* a level reference (level:<ledger>, or an address with levelId) */
static void
level_of(struct jv *v, d_level *lev)
{
    long l = id_number(v->t == 'o' && json_member(v, "levelId")->t ? json_member(v, "levelId") : v);

    if (l > 0 && l < MAXLINFO) {
        lev->dnum = ledger_to_dnum((xint16) l);
        lev->dlevel = ledger_to_dlev((xint16) l);
    } else {
        lev->dnum = lev->dlevel = 0;
    }
}
