/* ---- 11.5, 11.6: script state and the tutorial ------------------------- */

const struct script_callback script_callbacks[NUM_SCRIPT_CALLBACKS] = {
    { "commandBefore", NHCB_CMD_BEFORE, "tutorial command filter", "tutorial_cmd_before" },
    { "levelEnter", NHCB_LVL_ENTER, "tutorial enter", "tutorial_enter" },
    { "levelLeave", NHCB_LVL_LEAVE, "tutorial leave", "tutorial_leave" },
    { "endTurn", NHCB_END_TURN, "tutorial turn", "tutorial_turn" },
};

/* the equipment slots, by the worn mask that fills each (worn.c worn[]) */
static const struct {
    long mask;
    struct obj **slot;
} worn_slots[] = {
    { W_WEP, &uwep }, { W_SWAPWEP, &uswapwep }, { W_QUIVER, &uquiver },
    { W_ARM, &uarm }, { W_ARMC, &uarmc }, { W_ARMH, &uarmh },
    { W_ARMS, &uarms }, { W_ARMG, &uarmg }, { W_ARMF, &uarmf },
    { W_ARMU, &uarmu }, { W_AMUL, &uamul }, { W_RINGL, &uleft },
    { W_RINGR, &uright }, { W_TOOL, &ublindf },
};

/* The game the tutorial put aside (nhlua.c nh.gamestate()), by the
   writers of the game in play: it is put back in its place for the while,
   as leaving the tutorial puts it back.  That is struct you, the spells,
   discoveries and monster counts, and the inventory (a chain of free
   objects), wearing what each one's saved worn mask names.  Travel, the
   bashing reminder and the hero's disguise are not put aside; the record
   has them at their neutral values. */
static void
put_tutorial_suspension(void)
{
    static struct you active_u;
    static struct spell active_spells[MAXSPELL + 1];
    static short active_disco[NUM_OBJECTS];
    static struct mvitals active_mvitals[SIZE(svm.mvitals)];
    struct obj *active_equipment[SIZE(worn_slots)], *active_invent = gi.invent,
               *active_skin = uskin, *o;
    boolean travel = svc.context.travel, unweapon = gu.unweapon;
    uchar ap_type = gy.youmonst.m_ap_type;
    unsigned appearance = gy.youmonst.mappearance;
    int i;

    active_u = u;
    (void) memcpy(active_spells, svs.spl_book, sizeof active_spells);
    (void) memcpy(active_disco, svd.disco, sizeof active_disco);
    (void) memcpy(active_mvitals, svm.mvitals, sizeof active_mvitals);
    (void) memcpy(&u, gg.gmst_ubak, sizeof u);
    (void) memcpy(svs.spl_book, gg.gmst_spl_book, sizeof svs.spl_book);
    (void) memcpy(svd.disco, gg.gmst_disco, sizeof svd.disco);
    (void) memcpy(svm.mvitals, gg.gmst_mvitals, sizeof svm.mvitals);
    gi.invent = gg.gmst_invent;
    for (i = 0; i < SIZE(worn_slots); i++) {
        active_equipment[i] = *worn_slots[i].slot;
        *worn_slots[i].slot = 0;
        for (o = gi.invent; o; o = o->nobj)
            if (o->owornmask & worn_slots[i].mask)
                *worn_slots[i].slot = o;
    }
    uskin = 0;
    svc.context.travel = 0, gu.unweapon = 0;
    gy.youmonst.m_ap_type = M_AP_NOTHING, gy.youmonst.mappearance = 0;

    begin_map();
    field_int64("moves", gg.gmst_moves);
    key("hero"), put_hero_record();
    put_object_discoveries();
    put_monster_vitality();
    put_egg_knowledge();
    end_map();

    u = active_u;
    (void) memcpy(svs.spl_book, active_spells, sizeof active_spells);
    (void) memcpy(svd.disco, active_disco, sizeof active_disco);
    (void) memcpy(svm.mvitals, active_mvitals, sizeof active_mvitals);
    gi.invent = active_invent;
    for (i = 0; i < SIZE(worn_slots); i++)
        *worn_slots[i].slot = active_equipment[i];
    uskin = active_skin;
    svc.context.travel = travel, gu.unweapon = unweapon;
    gy.youmonst.m_ap_type = ap_type, gy.youmonst.mappearance = appearance;
}

/* whether the tutorial's one timed event (nhlib.lua tutorial_events: the
   hunger warning) has happened, and the game it put aside while it is
   played */
static void
put_tutorial(void)
{
    key("tutorial");
    begin_map();
    field_bool("hungerWarningCompleted", livesnap_hunger_warning_done());
    key("suspension");
    if (gg.gmst_stored)
        put_tutorial_suspension();
    else
        value_null();
    end_map();
}

static void
put_global_document(void)
{
    struct obj *o;
    struct monst *m;
    timer_element *t;
    light_source *ls;
    int i, l;

    cur_part = "global";
    begin_map();
    field_str("format", "nethack-livesnap-global-1");
    field_int("schemaVersion", 1);
    key("ruleset");
    begin_map();
    field_str("name", "NetHack"), field_str("version", "5.0.0"), field_str("variant", "upstream");
    end_map();
    field_str("partId", "global");
    put_identity();
    put_time();
    put_rng();
    put_player();
    put_gameplay_flags();
    key("hero"), put_hero_record();
    put_dungeon_state();
    put_knowledge();
    put_progress();
    put_tutorial();
    key("entities");
    begin_map();
    key("monsters");
    begin_map();
    for (m = gm.migrating_mons; m; m = m->nmon)
        put_monster_entry(m);
    end_map();
    key("objects");
    begin_map();
    for (o = gi.invent; o; o = o->nobj)
        put_object_tree(o);
    for (o = gg.gmst_invent; o; o = o->nobj) /* put aside by the tutorial */
        put_object_tree(o);
    for (o = gm.migrating_objs; o; o = o->nobj)
        put_object_tree(o);
    for (o = gb.billobjs; o; o = o->nobj)
        put_object_tree(o);
    /* the ball and chain are off the map while the hero is engulfed:
       loose, global free objects (FIELDS.md 5.1) */
    if (uball && uball->where == OBJ_FREE)
        put_object_tree(uball);
    if (uchain && uchain->where == OBJ_FREE)
        put_object_tree(uchain);
    for (m = gm.migrating_mons; m; m = m->nmon)
        for (o = m->minvent; o; o = o->nobj)
            put_object_tree(o);
    for (l = 1; l < MAXLINFO; l++)
        if (inactive_level(l))
            raw_list(stored[l].bills);
    end_map();
    /* 10.3: every timer, the live ones and then each other level's */
    key("timers");
    begin_map();
    for (t = gt.timer_base; t; t = t->next)
        put_timer(t);
    for (l = 1; l < MAXLINFO; l++)
        if (inactive_level(l))
            raw_list(stored[l].timers);
    end_map();
    key("lightSources");
    begin_map();
    for (ls = gl.light_base; ls; ls = ls->next)
        if (!strcmp(light_part(ls), "global"))
            put_light_source(ls, TRUE);
    end_map();
    end_map();
    key("ordering");
    begin_map();
    key("migratingMonsters");
    begin_list();
    for (m = gm.migrating_mons; m; m = m->nmon)
        value_id("monster", m->m_id);
    end_list();
    key("migratingObjects");
    begin_list();
    for (o = gm.migrating_objs; o; o = o->nobj)
        value_id("object", o->o_id);
    end_list();
    key("billObjects");
    begin_list();
    for (o = gb.billobjs; o; o = o->nobj)
        value_id("object", o->o_id);
    for (l = 1; l < MAXLINFO; l++)
        if (inactive_level(l))
            raw_list(stored[l].bill_ids);
    end_list();
    key("followersInTransit"), begin_list(), end_list();
    /* 10.2: the live light list, each by its own part, then each other
       level's list */
    key("lightSources");
    begin_list();
    for (ls = gl.light_base; ls; ls = ls->next)
        put_light_ref(ls);
    for (l = 1; l < MAXLINFO; l++)
        if (inactive_level(l))
            raw_list(stored[l].light_refs);
    end_list();
    end_map();
    key("scheduler");
    begin_map();
    key("timerQueue");
    begin_list();
    for (t = gt.timer_base; t; t = t->next)
        value_id("timer", (long) t->tid);
    for (l = 1; l < MAXLINFO; l++)
        if (inactive_level(l))
            raw_list(stored[l].timer_ids);
    end_list();
    key("extensions"), begin_map(), end_map();
    end_map();
    put_command_context();
    put_history();
    put_static_overlays();
    key("scriptState");
    begin_map();
    field_str("kind", "upstream-5.0.0");
    key("data");
    begin_map();
    key("callbacks");
    begin_map();
    for (i = 0; i < NUM_SCRIPT_CALLBACKS; i++) {
        key(script_callbacks[i].field);
        begin_list();
        if (nhcb_counts[script_callbacks[i].point] > 0)
            value_str(script_callbacks[i].handler);
        end_list();
    }
    end_map();
    field_bool("tutorialTransitionAvailable", livesnap_tutorial_transition_available());
    field_bool("questTextLoaded", livesnap_quest_text_loaded());
    end_map();
    end_map();
    key("extensions"), begin_map(), end_map(); /* js/livesnap.js: modules */
    end_map();
}

static void
put_timer(timer_element *t)
{
    char b[32];

    Sprintf(b, "timer:%lu", t->tid);
    key(b);
    begin_map();
    field_str("id", b);
    field_int64("deadline", t->timeout);
    field_str("kind", valkey(LSK_TIMERKIND, t->kind));
    field_str("action", table_entry(LSK_TIMER_ACTION, LSK_TIMER_ACTION_N, t->func_index));
    key("target");
    if (t->kind == TIMER_OBJECT) {
        value_object_ref(t->arg.a_obj);
    } else {
        begin_map();
        field_str("level", level_part);
        field_coord("position", (int) ((t->arg.a_long >> 16) & 0xffff),
           (int) (t->arg.a_long & 0xffff));
        end_map();
    }
    key("extensions"), begin_map(), end_map();
    end_map();
}
