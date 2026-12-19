/* ---- 4.2-4.5: identity, time, RNG, player ----------------------------- */

extern isaac64_ctx *livesnap_rng_context(int which);   /* rnd.c: 0 core, 1 disp */
extern long livesnap_branch_count(void);                /* dungeon.c */

static void
put_identity(void)
{
    key("identity");
    begin_map();
    field_str("gameId", "game:teleport");
    field_int64("nextEntity", svc.context.ident);
    field_int64("nextTimer", svt.timer_id);
    field_int64("nextLightSource", svc.context.ident);
    field_int64("nextDungeonBranch", livesnap_branch_count());
    field_int64("heroSequence", gh.hero_seq);
    end_map();
}

static void
put_time(void)
{
    struct tm *t;
    time_t utc = ubirthday;
    char b[32];

    key("time");
    begin_map();
    field_int64("moves", svm.moves);
    field_int64("turnSequence", svm.moves);
    field_int64("elapsedSimulationSeconds", 0);
    t = gmtime(&utc);
    Sprintf(b, "%04d-%02d-%02dT%02d:%02d:%02dZ", t->tm_year + 1900,
            t->tm_mon + 1, t->tm_mday, t->tm_hour, t->tm_min, t->tm_sec);
    field_str("birthDatetime", b);
    field_int64("realTimeSeconds", 0);
    end_map();
}

static void
put_rng_stream(const char *name, isaac64_ctx *c)
{
    int i;

    key(name);
    begin_map();
    field_str("algorithm", "isaac64");
    field_int("algorithmVersion", 1);
    field_str("wordEncoding", "u64-lower-hex-16");
    key("accumulator"), v_u64hex(c->a);
    key("lastResult"), v_u64hex(c->b);
    key("counter"), v_u64hex(c->c);
    field_int("remaining", c->n);
    key("memory");
    begin_list();
    for (i = 0; i < ISAAC64_SZ; i++)
        v_u64hex(c->m[i]);
    end_list();
    key("results");
    begin_list();
    for (i = 0; i < ISAAC64_SZ; i++)
        v_u64hex(c->r[i]);
    end_list();
    end_map();
}

extern void livesnap_fresh_rng(isaac64_ctx *);   /* rnd.c: seeded, untouched */

static void
put_rng(void)
{
    isaac64_ctx fresh;

    key("rng");
    begin_map();
    put_rng_stream("core", livesnap_rng_context(0));
    put_rng_stream("display", livesnap_rng_context(1));
    livesnap_fresh_rng(&fresh);
    put_rng_stream("lua", &fresh);
    end_map();
}

static const char *
gender_key(int female)
{
    return female ? "female" : "male";
}

static void
put_player(void)
{
    char seed[32];

    key("player");
    begin_map();
    field_str("name", svp.plname);
    field_str("role", table_entry(LSK_ROLE, LSK_ROLE_N, flags.initrole));
    field_str("race", table_entry(LSK_RACE, LSK_RACE_N, flags.initrace));
    field_str("gender", gender_key(flags.female));
    field_str("initialGender", gender_key(flags.initgend));
    field_str("alignment", alignment_key(aligns[flags.initalign].value));
    field_str("characterCode", svp.pl_character);
    key("preferredPet");
    switch (gp.preferred_pet) {
    case 'd':
        value_str("little dog");
        break;
    case 'c':
        value_str("kitten");
        break;
    case 'h':
        value_str("pony");
        break;
    default:
        value_null();
    }
    field_str("dogName", gd.dogname);
    field_str("catName", gc.catname);
    field_str("horseName", gh.horsename);
    field_str("fruitName", svp.pl_fruit);
    Sprintf(seed, "%llu", (unsigned long long) game_seed());
    field_str("gameSeed", seed);
    end_map();
}
