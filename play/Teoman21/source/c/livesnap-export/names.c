/* ---- names of things, module types included ---------------------------- */

extern const char *ext_object_key(int);   /* ext.c: "mod:<id>" or null */
extern const char *ext_monster_key(int);
extern const char *ext_artifact_key(int);

static const char *
ls_object_key(int otyp)
{
    const char *k = ext_object_key(otyp);

    return k ? k : table_entry(LSK_OBJECT, LSK_OBJECT_N, otyp);
}

static const char *
ls_monster_key(int mndx)
{
    const char *k = ext_monster_key(mndx);

    return k ? k : table_entry(LSK_MONSTER, LSK_MONSTER_N, mndx);
}

static const char *
ls_artifact_key(int a)
{
    const char *k = ext_artifact_key(a);

    return k ? k : table_entry(LSK_ARTIFACT, LSK_ARTIFACT_N, a);
}

static const char *
alignment_key(aligntyp a)
{
    return valkey(LSK_ALIGNMENT, (long) a);
}

/* level:<ledger> */
static void
value_level(d_level *lev)
{
    if (!lev || lev->dlevel <= 0)
        value_null();
    else
        value_id("level", ledger_no(lev));
}
