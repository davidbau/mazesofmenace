/* ---- 11.2: knowledge ---------------------------------------------------------- */

static void
read_level_memory(struct jv *v)
{
    static const char *const msalign[] = { "", "chaotic", "neutral", "lawful" };
    mapseen *ms = (mapseen *) alloc(sizeof *ms), **tail;
    struct jv *f = json_member(v, "features"), *fl = json_member(v, "flags"), *rooms = json_member(v, "rooms");
    struct cemetery **ctail;
    const char *s;
    int i;

    (void) memset(ms, 0, sizeof *ms);
    level_of(json_member(v, "level"), &ms->lev);
    ms->feat.nfount = get_int(f, "fountains");
    ms->feat.nsink = get_int(f, "sinks");
    ms->feat.naltar = get_int(f, "altars");
    ms->feat.nthrone = get_int(f, "thrones");
    ms->feat.ngrave = get_int(f, "graves");
    ms->feat.ntree = get_int(f, "trees");
    ms->feat.water = get_int(f, "water");
    ms->feat.lava = get_int(f, "lava");
    ms->feat.ice = get_int(f, "ice");
    ms->feat.nshop = get_int(f, "shops");
    ms->feat.ntemple = get_int(f, "temples");
    i = key_index_in(msalign, SIZE(msalign), get_str(f, "altarAlignment"));
    ms->feat.msalign = i < 0 ? 0 : i;
    s = get_str(f, "shopType");
    ms->feat.shoptype = !s ? 0 : !strcmp(s, "untended") ? SHOPBASE - 1
                        : key_index(LSK_ROOMTYPE, s);
    ms->flags.notreachable = get_bool(fl, "notReachable");
    ms->flags.forgot = get_bool(fl, "forgotten");
    ms->flags.knownbones = get_bool(fl, "knownBones");
    ms->flags.oracle = get_bool(fl, "oracle");
    ms->flags.sokosolved = get_bool(fl, "sokobanSolved");
    ms->flags.bigroom = get_bool(fl, "bigRoom");
    ms->flags.castle = get_bool(fl, "castle");
    ms->flags.castletune = get_bool(fl, "castleTuneKnown");
    ms->flags.valley = get_bool(fl, "valley");
    ms->flags.msanctum = get_bool(fl, "sanctum");
    ms->flags.ludios = get_bool(fl, "ludios");
    ms->flags.roguelevel = get_bool(fl, "rogueLevel");
    ms->flags.quest_summons = get_bool(fl, "questSummons");
    ms->flags.questing = get_bool(fl, "questing");
    ms->flags.vibrating_square = get_bool(fl, "vibratingSquare");
    if ((s = get_str(v, "customName")) != 0) {
        ms->custom = dupstr(s);
        ms->custom_lth = (unsigned) strlen(s);
    }
    for (i = 0; i < jlen(rooms); i++) {
        struct jv *r = json_element(rooms, i);
        long slot = id_number(json_member(r, "room"));

        if (slot >= 0 && slot < SIZE(ms->msrooms)) {
            ms->msrooms[slot].seen = get_bool(r, "seen");
            ms->msrooms[slot].untended = get_bool(r, "untended");
        }
    }
    ctail = &ms->final_resting_place;
    for (i = 0; i < jlen(json_member(v, "finalRestingPlaces")); i++) {
        struct jv *r = json_element(json_member(v, "finalRestingPlaces"), i);
        struct cemetery *c = (struct cemetery *) alloc(sizeof *c);

        (void) memset(c, 0, sizeof *c);
        Strcpy(c->who, (s = get_str(r, "who")) ? s : "");
        Strcpy(c->how, (s = get_str(r, "deathReason")) ? s : "");
        Strcpy(c->when, (s = get_str(r, "deathDatetime")) ? s : "");
        c->frpx = get_x(r, "position"), c->frpy = get_y(r, "position");
        c->bonesknown = get_bool(r, "known");
        *ctail = c, ctail = &c->next;
    }
    if (json_member(v, "knownBranch")->t == 's') {
        branch *br;
        long id = id_number(json_member(v, "knownBranch"));

        for (br = svb.branches; br; br = br->next)
            if (br->id == id)
                ms->br = br;
    }
    /* in dungeon order, as init_mapseen() keeps the chain */
    for (tail = &svm.mapseenchn; *tail; tail = &(*tail)->next)
        if ((*tail)->lev.dnum > ms->lev.dnum
            || ((*tail)->lev.dnum == ms->lev.dnum
                && (*tail)->lev.dlevel > ms->lev.dlevel))
            break;
    ms->next = *tail;
    *tail = ms;
}

/* disco[] keeps each class's discoveries in order from bases[class]
   (o_init.c discover_object()) */
static void
read_object_discoveries(struct jv *disc)
{
    int i;

    (void) memset(svd.disco, 0, sizeof svd.disco);
    for (i = 0; i < jlen(disc); i++) {
        int otyp = otyp_of(jstr(json_element(disc, i))), d;

        if (otyp <= STRANGE_OBJECT || otyp >= NUM_OBJECTS)
            continue;
        for (d = svb.bases[(int) objects[otyp].oc_class];
             d < NUM_OBJECTS && svd.disco[d]; d++)
            continue;
        if (d < NUM_OBJECTS)
            svd.disco[d] = otyp;
    }
}

static void
read_egg_knowledge(struct jv *v)
{
    int i, mndx;

    for (mndx = LOW_PM; mndx < SIZE(svm.mvitals); mndx++)
        svm.mvitals[mndx].mvflags &= ~MV_KNOWS_EGG;
    for (i = 0; i < jlen(v); i++)
        if ((mndx = mndx_of(v->keys[i])) >= LOW_PM && jnum(&v->v[i]))
            svm.mvitals[mndx].mvflags |= MV_KNOWS_EGG;
}

static void
read_monster_vitality(struct jv *vit)
{
    int i;

    for (i = 0; i < jlen(vit); i++) {
        int mndx = mndx_of(vit->keys[i]);
        struct mvitals *mv;
        struct jv *v = &vit->v[i];

        if (mndx < LOW_PM)
            continue;
        mv = &svm.mvitals[mndx];
        mv->born = get_int(v, "born");
        mv->died = get_int(v, "died");
        mv->mvflags &= ~(G_GENOD | G_EXTINCT);
        if (get_bool(v, "genocided")) mv->mvflags |= G_GENOD;
        if (get_bool(v, "extinct")) mv->mvflags |= G_EXTINCT;
        mv->seen_close = get_bool(v, "seenClose");
        mv->photographed = get_bool(v, "photographed");
    }
}

static void
read_knowledge(struct jv *k, struct jv *overlays)
{
    struct jv *disc = json_member(k, "objectDiscoveries"), *types = json_member(k, "objectTypeKnowledge"),
              *defs = json_member(overlays, "objectDefinitions"),
              *apps = json_member(overlays, "appearanceDefinitions"), *v;
    int i;
    mapseen *ms;

    /* the shuffled descriptions first (static overlays), then knowledge */
    for (i = 0; i < NUM_OBJECTS; i++) {
        struct objclass *oc = &objects[i];
        int src;

        v = json_member(OBJ_NAME(objects[i]) ? defs : apps, LSK_OBJECT[i] ? LSK_OBJECT[i] : "");
        if (!v->t)
            continue;
        src = json_member(v, "descriptionSource")->t == 's'
                  ? otyp_of(get_str(v, "descriptionSource")) : i;
        oc->oc_descr_idx = src < 0 ? i : src;
        if ((src = key_index(LSK_COLOR, get_str(v, "color"))) >= 0)
            oc->oc_color = src;
        if ((src = key_index(LSK_MATERIAL, get_str(v, "material"))) >= 0)
            oc->oc_material = src;
        oc->oc_tough = get_bool(v, "tough");
        if (oc->oc_class == WAND_CLASS || oc->oc_class == SPBOOK_CLASS) {
            const char *dir = get_str(v, "directionBehavior"); /* wand of nothing */

            if (dir && !strcmp(dir, "non-directional"))
                oc->oc_dir = NODIR;
            else if (dir && !strcmp(dir, "immediate"))
                oc->oc_dir = IMMEDIATE;
            else if (dir && !strcmp(dir, "ray"))
                oc->oc_dir = RAY;
        }
        if (json_member(v, "generationProbability")->t == 'n')
            oc->oc_prob = get_int(v, "generationProbability");
    }
    read_object_discoveries(disc);
    for (i = 0; i < NUM_OBJECTS + EXT_MAX_OBJS; i++) {
        const char *key = (i < NUM_OBJECTS) ? LSK_OBJECT[i] : (const char *) 0;
        const char *s;

        if (i >= NUM_OBJECTS) {
            extern const char *ext_object_key(int);

            key = ext_object_key(i);
        }
        if (!key || !(v = json_member(types, key))->t)
            continue;
        objects[i].oc_name_known = get_bool(v, "nameKnown");
        objects[i].oc_encountered = get_bool(v, "encountered");
        /* prices seen; null pairs are C's reversed unseen sentinel */
        objects[i].oc_sell_minseen = json_member(v, "sellPriceMinimumSeen")->t == 'z'
                                         ? 0UL - 1UL : (unsigned long) get_long(v, "sellPriceMinimumSeen");
        objects[i].oc_sell_maxseen = json_member(v, "sellPriceMaximumSeen")->t == 'z'
                                         ? 0UL : (unsigned long) get_long(v, "sellPriceMaximumSeen");
        objects[i].oc_buy_minseen = json_member(v, "buyPriceMinimumSeen")->t == 'z'
                                        ? 0UL - 1UL : (unsigned long) get_long(v, "buyPriceMinimumSeen");
        objects[i].oc_buy_maxseen = json_member(v, "buyPriceMaximumSeen")->t == 'z'
                                        ? 0UL : (unsigned long) get_long(v, "buyPriceMaximumSeen");
        free(objects[i].oc_uname), objects[i].oc_uname = 0;
        if ((s = get_str(v, "userName")) != 0)
            objects[i].oc_uname = dupstr(s);
    }
    while ((ms = svm.mapseenchn) != 0) { /* the new game's own */
        svm.mapseenchn = ms->next;
        free(ms->custom), free(ms);
    }
    v = json_member(k, "levelOverview");
    for (i = 0; i < jlen(v); i++)
        read_level_memory(&v->v[i]);
    read_egg_knowledge(json_member(k, "eggKnowledge"));
}
