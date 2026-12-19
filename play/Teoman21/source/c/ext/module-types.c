/* ---- 3. module types -------------------------------------------------- */

int ext_nobjs = 0, ext_nmons = 0, ext_narts = 0;

struct ext_otype {
    char id[64];
    short like;            /* the native type it copies */
    char fixed[81];        /* a fixture's refusal line, else "" */
    boolean holds;         /* holds: false makes a box that holds nothing */
    boolean invokable;
    int module;
} ext_otypes[EXT_MAX_OBJS];

struct ext_mtype {
    char id[64];
    short like;
    char killer[41];
    int module;
} ext_mtypes[EXT_MAX_MONS];

struct ext_atype {
    char id[64];
    int artinum;           /* its artilist[] index */
    boolean identified;
    int module;
} ext_atypes[EXT_MAX_ARTS];

/* mons[] and objects[] keep room after the native types (monst.c,
   objects.c, decl.c); artilist[] in artifact.c (ext_add_artilist). */

/* A native object type by the name the game prints it with. */
EMSCRIPTEN_KEEPALIVE int
ext_find_native_object(const char *name)
{
    int i;

    for (i = FIRST_OBJECT; i < NUM_OBJECTS; i++) {
        const char *nm = OBJ_NAME(objects[i]);

        if (!nm)
            continue;
        if (!strcmp(nm, name) || !strcmp(simple_typename(i), name))
            return i;
    }
    return -1;
}

/* A native monster type by its name (any gender's form). */
EMSCRIPTEN_KEEPALIVE int
ext_find_native_monster(const char *name)
{
    int i, g;

    for (i = LOW_PM; i < NUMMONS; i++)
        for (g = 0; g < NUM_MGENDERS; g++)
            if (mons[i].pmnames[g] && !strcmp(mons[i].pmnames[g], name))
                return i;
    return -1;
}

/* API.md "What like names": native types a module type may not be like */
EMSCRIPTEN_KEEPALIVE int
ext_object_like_refused(int otyp)
{
    int oclass = objects[otyp].oc_class;

    return (oclass == SPBOOK_CLASS && otyp != SPE_NOVEL)
           || oclass == COIN_CLASS || oclass == VENOM_CLASS
           || otyp == HEAVY_IRON_BALL || otyp == IRON_CHAIN;
}

EMSCRIPTEN_KEEPALIVE int
ext_monster_like_refused(int mndx)
{
    return (mons[mndx].geno & G_UNIQ) != 0;
}

/* artifact names are unique, compared ignoring case */
EMSCRIPTEN_KEEPALIVE int
ext_artifact_name_taken(const char *name)
{
    int i;

    for (i = 1; i <= NROFARTIFACTS + ext_narts; i++)
        if (!strcmpi(artiname(i), name))
            return 1;
    return 0;
}

/* A module type by its id ("quendor:grue"): index or -1 */
int
ext_object_by_id(const char *id)
{
    int i;

    for (i = 0; i < ext_nobjs; i++)
        if (!strcmp(ext_otypes[i].id, id))
            return NUM_OBJECTS + i;
    return -1;
}

int
ext_monster_by_id(const char *id)
{
    int i;

    for (i = 0; i < ext_nmons; i++)
        if (!strcmp(ext_mtypes[i].id, id))
            return NUMMONS + i;
    return -1;
}

/* API.md "Types made like a native one": copy, then override.  -1 leaves
   a field as the prototype has it. */
EMSCRIPTEN_KEEPALIVE int
ext_add_object(int module, const char *id, int like, const char *name,
               int weight, int cost, int material, int invokable,
               const char *fixed, int holds)
{
    int otyp = NUM_OBJECTS + ext_nobjs;
    struct ext_otype *t;
    struct objclass *oc;

    if (ext_nobjs >= EXT_MAX_OBJS)
        return -1;
    t = &ext_otypes[ext_nobjs++];
    Strcpy(t->id, id);
    t->like = like;
    Strcpy(t->fixed, fixed);
    t->holds = holds;
    t->invokable = invokable;
    t->module = module;

    oc = &objects[otyp];
    *oc = objects[like];
    oc->oc_name_idx = otyp;
    oc->oc_descr_idx = otyp;
    obj_descr[otyp].oc_name = dupstr(name);
    obj_descr[otyp].oc_descr = 0;
    oc->oc_uname = 0;
    oc->oc_name_known = 1;
    oc->oc_encountered = 1;
    oc->oc_prob = 0;
    oc->oc_unique = 0;
    if (weight >= 0)
        oc->oc_weight = weight;
    if (cost >= 0)
        oc->oc_cost = cost;
    if (material >= 0)
        oc->oc_material = material;
    if (oc->oc_class == WAND_CLASS)
        oc->oc_dir = NODIR;
    return otyp;
}

/* attacks: 6 x {aatyp, adtyp, damn, damd}, or null for the prototype's;
   resists: a mask, or -1; diet: -1, or the M1 food bits to set */
EMSCRIPTEN_KEEPALIVE int
ext_add_monster(int module, const char *id, int like, const char *name,
                int level, int speed, int ac, int mr, int align, int weight,
                int nutrition, int flying, int breathless, int no_corpse,
                long diet, int resists, const char *killer, int sound,
                int color, const int *attacks)
{
    int mndx = NUMMONS + ext_nmons, i;
    struct ext_mtype *t;
    struct permonst *pm;

    if (ext_nmons >= EXT_MAX_MONS)
        return -1;
    t = &ext_mtypes[ext_nmons++];
    Strcpy(t->id, id);
    t->like = like;
    Strcpy(t->killer, killer);
    t->module = module;

    pm = &mons[mndx];
    memcpy((genericptr_t) pm, (genericptr_t) &mons[like], sizeof *pm);
    *(enum monnums *) &pm->pmidx = (enum monnums) mndx;
    pm->pmnames[MALE] = pm->pmnames[FEMALE] = 0;
    pm->pmnames[NEUTRAL] = dupstr(name);
    if (level >= 0)
        pm->mlevel = level;
    if (speed >= 0)
        pm->mmove = speed;
    if (ac != -99)
        pm->ac = ac;
    if (mr >= 0)
        pm->mr = mr;
    if (align != -99)
        pm->maligntyp = align;
    if (weight >= 0)
        pm->cwt = weight;
    if (nutrition >= 0)
        pm->cnutrit = nutrition;
    pm->geno = (pm->geno & ~G_GENO) | G_NOGEN;
    if (no_corpse >= 0)
        pm->geno = no_corpse ? (pm->geno | G_NOCORPSE)
                             : (pm->geno & ~G_NOCORPSE);
    if (attacks)
        for (i = 0; i < NATTK; i++) {
            pm->mattk[i].aatyp = attacks[4 * i];
            pm->mattk[i].adtyp = attacks[4 * i + 1];
            pm->mattk[i].damn = attacks[4 * i + 2];
            pm->mattk[i].damd = attacks[4 * i + 3];
        }
    if (resists >= 0)
        pm->mresists = resists;
    if (flying >= 0)
        pm->mflags1 = flying ? (pm->mflags1 | M1_FLY) : (pm->mflags1 & ~M1_FLY);
    if (breathless >= 0)
        pm->mflags1 = breathless ? (pm->mflags1 | M1_BREATHLESS)
                                 : (pm->mflags1 & ~M1_BREATHLESS);
    if (diet >= 0)
        pm->mflags1 = (pm->mflags1 & ~(M1_CARNIVORE | M1_HERBIVORE
                                        | M1_METALLIVORE))
                      | (unsigned long) diet;
    if (sound >= 0)
        pm->msound = sound;
    if (color >= 0)
        pm->mcolor = color;
    pm->difficulty = mstrength(pm);
    svm.mvitals[mndx].mvflags = pm->geno & G_NOCORPSE;
    return mndx;
}

EMSCRIPTEN_KEEPALIVE int
ext_add_artifact(int module, const char *id, int otyp, const char *name,
                 long cost, int identified)
{
    struct ext_atype *t;
    int artinum;

    if (ext_narts >= EXT_MAX_ARTS)
        return -1;
    artinum = ext_add_artilist((short) otyp, dupstr(name), cost);
    if (artinum < 0)
        return -1;
    t = &ext_atypes[ext_narts++];
    Strcpy(t->id, id);
    t->artinum = artinum;
    t->identified = identified;
    t->module = module;
    return artinum;
}

EMSCRIPTEN_KEEPALIVE int
ext_object_index(const char *id)
{
    return ext_object_by_id(id);
}

/* the module type behind an index, or null */
struct ext_otype *
ext_otype(int otyp)
{
    return (otyp >= NUM_OBJECTS && otyp < NUM_OBJECTS + ext_nobjs)
               ? &ext_otypes[otyp - NUM_OBJECTS] : 0;
}

struct ext_mtype *
ext_mtype(int mndx)
{
    return (mndx >= NUMMONS && mndx < NUMMONS + ext_nmons)
               ? &ext_mtypes[mndx - NUMMONS] : 0;
}

/* Drawn as the type it is like: what_mon()/what_obj() (display.h). */
int
ext_glyph_mon(int mndx)
{
    struct ext_mtype *t = ext_mtype(mndx);

    return t ? t->like : mndx;
}

int
ext_glyph_obj(int otyp)
{
    struct ext_otype *t = ext_otype(otyp);

    return t ? t->like : otyp;
}

/* the native type a module monster type is like */
int
ext_like_mndx(int mndx)
{
    struct ext_mtype *t = ext_mtype(mndx);

    return t ? t->like : mndx;
}

/* The i-th added type of a kind (0 objects, 1 monsters, 2 artifacts), in
   registration order: its otyp, mndx or artifact number, else -1. */
int
ext_added_type(int kind, int i)
{
    if (i < 0)
        return -1;
    return kind == 0 ? (i < ext_nobjs ? NUM_OBJECTS + i : -1)
           : kind == 1 ? (i < ext_nmons ? NUMMONS + i : -1)
           : (i < ext_narts ? ext_atypes[i].artinum : -1);
}

/* a module artifact's number by its id ("<namespace>:<name>"), or 0 */
int
ext_artifact_by_key(const char *id)
{
    int i;

    for (i = 0; i < ext_narts; i++)
        if (!strcmp(ext_atypes[i].id, id))
            return ext_atypes[i].artinum;
    return 0;
}

static const char *
artifact_id(int artinum)
{
    int i;

    for (i = 0; i < ext_narts; i++)
        if (ext_atypes[i].artinum == artinum)
            return ext_atypes[i].id;
    return 0;
}
