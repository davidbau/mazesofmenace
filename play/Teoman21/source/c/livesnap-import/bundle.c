/* ---- the bundle ------------------------------------------------------------- */

extern void livesnap_capture_level(long);           /* livesnap.c */
extern void livesnap_shift_level_times(long);       /* livesnap.c */
extern void livesnap_quest_text_load(void);                  /* questpgr.c */
extern void livesnap_show_message(const char *, boolean);   /* topl.c */
extern void ext_restore_reflections(void);              /* ext.c */

static struct jv rec;     /* the session record */
static char *rec_text;    /* its text, which rec's spans point into */

/* "YYYY-MM-DDThh:mm:ssZ" as a time_t (UTC) */
static time_t
utc_time(const char *s)
{
    int y, mo, d, h, mi, se;
    time_t days; /* 64 bits: long is 32 here, and 2038 is not far off */

    if (!s || sscanf(s, "%d-%d-%dT%d:%d:%d", &y, &mo, &d, &h, &mi, &se) != 6)
        return 0;
    /* days from 1970-01-01 (proleptic Gregorian) */
    y -= mo <= 2;
    days = 365L * y + y / 4 - y / 100 + y / 400
           + (153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5 + d - 1 - 719468L;
    return days * 86400 + h * 3600L + mi * 60L + se;
}

/* the ledger of the level whose shopkeeper bills a shop-bill object */
static int
bill_level(struct jv *g, long oid)
{
    struct jv *p = json_member(entry(json_member(json_member(g, "entities"), "objects"), "object", oid),
                     "placement");
    const char *ref = jstr(json_member(json_member(p, "shopkeeper"), "$ref"));

    return (ref && !strncmp(ref, "level:", 6)) ? atoi(ref + 6) : 0;
}

/* 10.2: the bill objects a level keeps, in their batch's order */
static struct obj *
level_bills(struct jv *g, int ledger)
{
    struct jv *ids = json_member(json_member(g, "ordering"), "billObjects");
    struct obj *head = 0, **tail = &head, *o;
    int i;

    for (i = 0; i < jlen(ids); i++) {
        long oid = id_number(json_element(ids, i));

        if (bill_level(g, oid) != ledger || !(o = OBJ_BY_ID(oid)))
            continue;
        o->where = OBJ_ONBILL;
        o->nobj = 0;
        *tail = o, tail = &o->nobj;
    }
    return head;
}

/* a level's bill objects went into its file with it: forget them here */
static void
forget_bills(struct jv *g, int ledger)
{
    int i;

    for (i = 0; i < nobjs; i++)
        if (bill_level(g, objmap[i].id) == ledger)
            objmap[i].id = 0, objmap[i].p = 0;
}

/* The light list in the global ordering's live batch (FIELDS.md 10.2): the
   global lights and the current level's, each made by its own part. */
static void
order_lights(struct jv *refs)
{
    light_source *head = 0, **tail = &head, **pp, *ls;
    int i;

    for (i = 0; i < jlen(refs); i++) {
        const char *ref = jstr(json_member(json_element(refs, i), "$ref")), *id;

        if (!ref || !(id = strrchr(ref, '/')))
            continue;
        id++;
        for (pp = &gl.light_base; (ls = *pp) != 0; pp = &ls->next) {
            char b[64];

            if (ls->type == LS_OBJECT)
                Sprintf(b, "light:object:%u", ((struct obj *) ls->id.a_obj)->o_id);
            else if (ls->id.a_monst == &gy.youmonst)
                Strcpy(b, "light:hero");
            else
                Sprintf(b, "light:monster:%u", ((struct monst *) ls->id.a_monst)->m_id);
            if (!strcmp(b, id))
                break;
        }
        if (!ls)
            continue;
        *pp = ls->next;
        ls->next = 0;
        *tail = ls, tail = &ls->next;
    }
    *tail = gl.light_base;
    gl.light_base = head;
}

/* Timers in the scheduler's queue order (the levels' were taken out with
   their level files as they were written). */
static void
order_timers(struct jv *queue)
{
    timer_element *head = 0, **tail = &head, **pp, *t;
    int i;

    for (i = 0; i < jlen(queue); i++) {
        long id = id_number(json_element(queue, i));

        for (pp = &gt.timer_base; *pp; pp = &(*pp)->next)
            if ((long) (*pp)->tid == id)
                break;
        if (!(t = *pp))
            continue;
        *pp = t->next;
        t->next = 0;
        *tail = t, tail = &t->next;
    }
    *tail = gt.timer_base;
    gt.timer_base = head;
}

static boolean pending;    /* a record waits to be resumed */

/* sys/unix/unixmain.c, before the hero is named: whether a record waits to
   be resumed; if so, it names the hero (no name prompt; the lock file goes
   by the name) */
boolean
livesnap_import_begin(void)
{
    FILE *f = fopen(IMPORT_PATH, "r");
    long n;

    if (!f)
        return FALSE;
    pending = TRUE;
    (void) fseek(f, 0L, SEEK_END);
    n = ftell(f);
    (void) fseek(f, 0L, SEEK_SET);
    rec_text = (char *) alloc((unsigned) n + 1);
    n = (long) fread(rec_text, 1, (size_t) n, f);
    rec_text[n] = 0;
    (void) fclose(f);
    (void) remove(IMPORT_PATH);
    jp = rec_text;
    jparse(&rec);
    read_player(json_member(json_member(json_member(json_member(&rec, "game"), "parts"), "global"), "player"));
    /* the record's name is the game's own, even a generic one like "game"
       that plnamesuffix() would otherwise throw away and ask for again */
    free(sysopt.genericusers), sysopt.genericusers = 0;
    return TRUE;
}

boolean
livesnap_pending(void)
{
    return pending;
}

/* Is this start a game resumed from a record?  (Before
   livesnap_import_begin() reads it, the record is only a file.) */
boolean
livesnap_import_waiting(void)
{
    return pending || access(IMPORT_PATH, F_OK) == 0;
}

/* Rebuild the game of the record (see the top of this file). */
void
livesnap_import(void)
{
    struct jv *game = json_member(&rec, "game"), *parts = json_member(game, "parts"),
              *man = json_member(game, "manifest"), *g = json_member(parts, "global"),
              *levels = json_member(man, "levels"),
              *timers = json_member(json_member(g, "entities"), "timers"),
              *queue = json_member(json_member(g, "scheduler"), "timerQueue"),
              *pres = json_member(parts, "presentation"), *cur, *mw;
    const char *curid = get_str(man, "currentLevel");
    int movement, felt;
    boolean *taken = (boolean *) alloc((unsigned) (jlen(queue) + 1));
    char whynot[BUFSZ];
    d_level here;
    int i;

    (void) memset(taken, 0, (size_t) jlen(queue) + 1);
    program_state.restoring = REST_GSTATE;

    /* 1. newgame()'s static set-up; the record overrides its shuffles */
    notice_mon_off();
    svc.context.tribute.tributesz = sizeof (struct tribute_info);
    for (i = LOW_PM; i < NUMMONS; i++)
        svm.mvitals[i].mvflags = mons[i].geno & G_NOCORPSE;
    init_objects();
    ext_load_modules();
    read_character(json_member(g, "player"), json_member(g, "gameplayFlags"));
    role_init();
    init_dungeons();
    init_artifacts();
    u_init_misc();
    read_player(json_member(g, "player"));
    l_nhcore_init();
    reset_glyphmap(gm_newgame);

    /* 2. the global part */
    read_identity(json_member(g, "identity"));
    svm.moves = get_long(json_member(g, "time"), "moves");
    ubirthday = utc_time(get_str(json_member(g, "time"), "birthDatetime"));
    urealtime.realtime = get_long(json_member(g, "time"), "realTimeSeconds");
    urealtime.start_timing = getnow(); /* as restgamestate() does */
    read_gameplay_flags(json_member(g, "gameplayFlags"));
    read_dungeon_state(json_member(g, "dungeon"));
    read_generated_levels(json_member(json_member(g, "dungeon"), "generatedLevels"));
    read_knowledge(json_member(g, "knowledge"), json_member(g, "staticOverlays"));
    read_fruits(json_member(json_member(g, "staticOverlays"), "fruits"));
    read_progress(json_member(g, "progress"));
    read_hero(json_member(g, "hero"));
    /* as restore.c: the base form first (set_uasmon() copies it to
       u.mcham), and the movement left as saved (set_mon_data() would
       prorate it from the role's form to a slower one) */
    gy.youmonst.cham = u.mcham;
    movement = u.umovement;
    set_uasmon();
    u.umovement = movement;
    read_global_entities(g);
    read_tutorial(json_member(g, "tutorial"));
    read_script_state(json_member(json_member(g, "scriptState"), "data"));
    read_history(json_member(g, "history"));
    iflags.undo = get_bool(json_member(&rec, "settings"), "historyEnabled");
    if (get_bool(json_member(json_member(g, "scriptState"), "data"), "questTextLoaded"))
        livesnap_quest_text_load();
    here = u.uz;

    /* 3. the other levels, each built and written to its level file */
    program_state.restoring = REST_LEVELS;
    for (i = 0; i < jlen(levels); i++) {
        struct jv *ref = json_element(levels, i), *L;
        const char *id = get_str(ref, "levelId");
        int ledger = (int) id_number(json_member(ref, "levelId")), mark = nobjs,
            mmark = nmons;
        NHFILE *nhfp;

        if (!id || (curid && !strcmp(id, curid)) || ledger <= 0
            || ledger >= MAXLINFO)
            continue;
        L = json_member(parts, id);
        level_of(json_member(ref, "levelId"), &u.uz);
        read_level(L);
        read_map_descriptions(json_member(L, "extensions"));
        read_timers(timers, queue, taken, id);
        gb.billobjs = level_bills(g, ledger);
        svo.omoves = get_long(L, "lastActiveMove");
        livesnap_capture_level(svo.omoves); /* as a restore keeps it */
        /* as the move the level was left at, once savelev makes them
           relative to this one */
        livesnap_shift_level_times(svm.moves - svo.omoves);
        if (!(nhfp = create_levelfile(ledger, whynot)))
            panic("livesnap import: %s", whynot);
        nhfp->mode = WRITING | FREEING;
        savelev(nhfp, (xint8) ledger);
        close_nhfile(nhfp);
        svl.level_info[ledger].flags |= LFILE_EXISTS;
        nobjs = mark, nmons = mmark; /* freed with the level */
        forget_bills(g, ledger);
    }

    /* 4. the current level, then dorecover()'s closing steps */
    program_state.restoring = REST_CURRENT_LEVEL;
    u.uz = here;
    cur = json_member(parts, curid ? curid : "");
    read_level(cur);
    read_map_descriptions(json_member(cur, "extensions"));
    gb.billobjs = level_bills(g, ledger_no(&u.uz));
    read_timers(timers, queue, taken, curid);
    order_timers(queue);
    read_light_sources(json_member(json_member(g, "entities"), "lightSources"),
                       json_member(json_member(g, "ordering"), "lightSources"));
    order_lights(json_member(json_member(g, "ordering"), "lightSources"));
    link_hero(json_member(g, "hero"));
    if (u.usteed && svl.level.monsters[u.usteed->mx][u.usteed->my] == u.usteed)
        svl.level.monsters[u.usteed->mx][u.usteed->my] = 0;
    read_command_context(json_member(g, "commandContext"));
    free(taken);
    ext_restore_reflections();
    adj_erinys(u.ualign.abuse); /* the erinyes' strength, as restgamestate() */

    keep_memory(FALSE);
    felt = u.bc_felt; /* newsym() on the hero's square feels the ball */
    if (Is_rogue_level(&u.uz))
        assign_graphics(ROGUESET);
    reset_glyphmap(gm_levelchange);
    max_rank_sz();
    reglyph_darkroom();
    vision_reset();
    gv.vision_full_recalc = 1;
    vision_recalc(0);
    program_state.restoring = 0;
    program_state.something_worth_saving = 1;
    program_state.beyond_savefile_load = 1;
    read_map_window(json_member(pres, "mapWindow"));
    docrt();
    /* docrt() recalculates vision, and with notices on that would announce
       (spot_monsters) a monster the game has not noticed yet: the record
       keeps which ones it has, and the game notices the rest when it next
       looks, as it would have gone on */
    notice_mon_on();
    keep_memory(TRUE);
    u.bc_felt = felt;
    read_drawn_glyphs(json_member(pres, "drawnGlyphs"));
    /* the map first, then the status lines over it: with three status
       lines on 24 rows the map's last row shares a screen row with the
       first status line, which the game draws after it */
    disp.botl = disp.botlx = FALSE;
    flush_screen(0);
    /* the terrain under the hero is worked out again, as on arrival at a
       level (u_on_newpos), for the status line's terrainstatus field */
    iflags.terrain_typ = MAX_TYPE;
    disp.botlx = TRUE;
    bot();
    read_status_time(json_member(pres, "statusTimeShown"));
    /* What the status lines just drew is not a change: the game marks a
       field changed when a turn changes it, and the next turn's
       status_eval_next_unhilite() redraws the lines for it, which would
       bring a time field left behind by a run up to date. */
    for (i = 0; i < MAXBLSTATS; i++)
        gb.blstats[0][i].chg = gb.blstats[1][i].chg = FALSE;
    mw = json_member(pres, "messageWindow");
    livesnap_show_message(jstr(json_element(json_member(mw, "currentMessages"), 0)),
                     get_bool(mw, "requiresAcknowledgement"));
    curs_on_u();

    /* 5. the PRNG states, last: nothing above counts */
    read_rng_stream(json_member(json_member(g, "rng"), "core"), livesnap_rng_context(0));
    read_rng_stream(json_member(json_member(g, "rng"), "display"), livesnap_rng_context(1));
    /* resumed: from here on a raw-print stop (a panic's "Oops...") waits
       for a key as in any game */
    pending = FALSE;
}
