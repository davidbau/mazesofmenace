/* ---- helpers used above ------------------------------------------------- */

static const char *
hunger_key(int uhs)
{
    static const char *const names[] = { "satiated", "not hungry", "hungry",
                                         "weak", "fainting", "fainted",
                                         "starved" };

    return (uhs >= 0 && uhs < SIZE(names)) ? names[uhs] : "not hungry";
}

static const char *
level_name(int ledger)
{
    static char b[32];

    Sprintf(b, "level:%d", ledger);
    return b;
}

/* KnowledgeState price bounds: null pairs when never observed */
static void
put_price_bounds(int otyp)
{
    struct objclass *oc = &objects[otyp];

    /* C's unseen sentinel is a reversed pair (shk.c), written null */
    if (oc->oc_sell_minseen > oc->oc_sell_maxseen) {
        field_null("sellPriceMinimumSeen");
        field_null("sellPriceMaximumSeen");
    } else {
        field_int64("sellPriceMinimumSeen", oc->oc_sell_minseen);
        field_int64("sellPriceMaximumSeen", oc->oc_sell_maxseen);
    }
    if (oc->oc_buy_minseen > oc->oc_buy_maxseen) {
        field_null("buyPriceMinimumSeen");
        field_null("buyPriceMaximumSeen");
    } else {
        field_int64("buyPriceMinimumSeen", oc->oc_buy_minseen);
        field_int64("buyPriceMaximumSeen", oc->oc_buy_maxseen);
    }
}

static void
put_level_memory(mapseen *ms)
{
    int i;
    static const char *const msalign[] = { 0, "chaotic", "neutral", "lawful" };

    key(level_name(ledger_no(&ms->lev)));
    begin_map();
    key("level"), value_level(&ms->lev);
    key("features");
    begin_map();
    field_int("fountains", ms->feat.nfount);
    field_int("sinks", ms->feat.nsink);
    field_int("altars", ms->feat.naltar);
    field_int("thrones", ms->feat.nthrone);
    field_int("graves", ms->feat.ngrave);
    field_int("trees", ms->feat.ntree);
    field_int("water", ms->feat.water);
    field_int("lava", ms->feat.lava);
    field_int("ice", ms->feat.ice);
    field_int("shops", ms->feat.nshop);
    field_int("temples", ms->feat.ntemple);
    field_str("altarAlignment", msalign[ms->feat.msalign & 3]);
    key("shopType");
    if (!ms->feat.shoptype)
        value_null();
    else if (ms->feat.shoptype == SHOPBASE - 1)
        value_str("untended");
    else
        value_str(table_entry(LSK_ROOMTYPE, LSK_ROOMTYPE_N, ms->feat.shoptype));
    end_map();
    key("flags");
    begin_map();
    field_bool("notReachable", ms->flags.notreachable);
    field_bool("forgotten", ms->flags.forgot);
    field_bool("knownBones", ms->flags.knownbones);
    field_bool("oracle", ms->flags.oracle);
    field_bool("sokobanSolved", ms->flags.sokosolved);
    field_bool("bigRoom", ms->flags.bigroom);
    field_bool("castle", ms->flags.castle);
    field_bool("castleTuneKnown", ms->flags.castletune);
    field_bool("valley", ms->flags.valley);
    field_bool("sanctum", ms->flags.msanctum);
    field_bool("ludios", ms->flags.ludios);
    field_bool("rogueLevel", ms->flags.roguelevel);
    field_bool("questSummons", ms->flags.quest_summons);
    field_bool("questing", ms->flags.questing);
    field_bool("vibratingSquare", ms->flags.vibrating_square);
    end_map();
    field_str("customName", ms->custom);
    key("rooms");
    begin_list();
    for (i = 0; i < SIZE(ms->msrooms); i++)
        if (ms->msrooms[i].seen || ms->msrooms[i].untended) {
            begin_map();
            key("room"), value_id("room", i);
            field_bool("seen", ms->msrooms[i].seen);
            field_bool("untended", ms->msrooms[i].untended);
            end_map();
        }
    end_list();
    key("finalRestingPlaces");
    begin_list();
    {
        struct cemetery *c;

        for (c = ms->final_resting_place; c; c = c->next) {
            begin_map();
            field_str("who", c->who);
            field_str("deathReason", c->how);
            field_str("deathDatetime", c->when);
            field_coord("position", c->frpx, c->frpy);
            field_bool("known", c->bonesknown);
            end_map();
        }
    }
    end_list();
    key("knownBranch");
    if (ms->br)
        value_id("branch", ms->br->id);
    else
        value_null();
    end_map();
}

static const char *
oracle_key(int j)
{
    static char b[32];

    if (j == 0)
        return "scornful oracle";
    Sprintf(b, "oracle %d", j);
    return b;
}

static void
put_trait_set(const char *k, unsigned long mask)
{
    const struct ls_valkey *t;

    key(k);
    begin_list();
    for (t = LSK_MIGR_TRAIT; t->key; t++)
        if (mask & (unsigned long) t->value)
            value_str(t->key);
    end_list();
}

static void
put_prize(const char *k, unsigned oid, int otyp)
{
    char kt[64];

    key(k);
    if (oid)
        value_id("object", oid);
    else
        value_null();
    Sprintf(kt, "%sType", k);
    key(kt);
    if (oid)
        value_str(object_key(otyp));
    else
        value_null();
}

static void
put_lock_attempt(void)
{
    struct xlock_s *x = &gx.xlock;

    key("lockAttempt");
    if (!x->box && !x->door && !x->usedtime) {
        value_null();
        return;
    }
    begin_map();
    field_int("usedTurns", x->usedtime);
    field_int("successChance", x->chance);
    field_bool("magicKey", x->magic_key);
    key("method");
    begin_map();
    if (x->picktyp == SKELETON_KEY || x->picktyp == LOCK_PICK
        || x->picktyp == CREDIT_CARD) {
        field_str("kind", "picking");
        field_str("tool", x->picktyp == SKELETON_KEY ? "skeleton key"
                   : x->picktyp == LOCK_PICK ? "lock pick" : "credit card");
    } else {
        field_str("kind", "forcing");
        field_str("force", x->picktyp ? "blade" : "blunt");
    }
    end_map();
    key("box"), value_object_ref(x->box);
    key("door");
    if (x->door)
        value_coord(x->door - &levl[0][0] >= 0
                    ? (int) ((x->door - &levl[0][0]) / ROWNO) : 0,
                (int) ((x->door - &levl[0][0]) % ROWNO));
    else
        value_null();
    end_map();
}
