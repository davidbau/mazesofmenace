/* ---- 11.5, 11.6: script state and the tutorial ---------------------------- */

/* the Lua callbacks the record names, and whether the tutorial can still
   be entered and left */
static void
read_script_state(struct jv *data)
{
    struct jv *cbs = json_member(data, "callbacks");
    int i;

    for (i = 0; i < NUM_SCRIPT_CALLBACKS; i++)
        if (jlen(json_member(cbs, script_callbacks[i].field)) > 0)
            livesnap_add_callback(script_callbacks[i].point,
                                  script_callbacks[i].lua_function);
    livesnap_set_tutorial_transition_available(
        json_member(data, "tutorialTransitionAvailable")->t
            ? get_bool(data, "tutorialTransitionAvailable") : TRUE);
}

/* The game the tutorial put aside, kept as nh.gamestate() keeps it
   (nhlua.c): copies of struct you, the spells, discoveries and monster
   counts, and the inventory as a chain of free objects whose worn masks say
   what to wear again.  The readers of the game in play read it, in that
   game's place for the while. */
static void
read_tutorial_suspension(struct jv *s)
{
    struct jv *h = json_member(s, "hero");
    static struct you active_u;
    static struct spell active_spells[MAXSPELL + 1];
    static short active_disco[NUM_OBJECTS];
    static struct mvitals active_mvitals[SIZE(svm.mvitals)];
    uchar ap_type = gy.youmonst.m_ap_type;
    unsigned appearance = gy.youmonst.mappearance;
    boolean unweapon = gu.unweapon;

    active_u = u;
    (void) memcpy(active_spells, svs.spl_book, sizeof active_spells);
    (void) memcpy(active_disco, svd.disco, sizeof active_disco);
    (void) memcpy(active_mvitals, svm.mvitals, sizeof active_mvitals);

    read_hero(h);
    read_object_discoveries(json_member(s, "objectDiscoveries"));
    read_monster_vitality(json_member(s, "monsterVitality"));
    read_egg_knowledge(json_member(s, "eggKnowledge"));
    gg.gmst_ubak = (genericptr_t *) alloc(sizeof u);
    (void) memcpy(gg.gmst_ubak, &u, sizeof u);
    gg.gmst_disco = (genericptr_t *) alloc(sizeof svd.disco);
    (void) memcpy(gg.gmst_disco, svd.disco, sizeof svd.disco);
    gg.gmst_mvitals = (genericptr_t *) alloc(sizeof svm.mvitals);
    (void) memcpy(gg.gmst_mvitals, svm.mvitals, sizeof svm.mvitals);
    (void) memcpy(gg.gmst_spl_book, svs.spl_book, sizeof svs.spl_book);
    gg.gmst_invent = chain_objects(json_member(h, "inventory"), OBJ_FREE,
                                   (struct monst *) 0, (struct obj *) 0);
    gg.gmst_moves = get_long(s, "moves");
    gg.gmst_stored = TRUE;

    u = active_u;
    (void) memcpy(svs.spl_book, active_spells, sizeof active_spells);
    (void) memcpy(svd.disco, active_disco, sizeof active_disco);
    (void) memcpy(svm.mvitals, active_mvitals, sizeof active_mvitals);
    gy.youmonst.m_ap_type = ap_type, gy.youmonst.mappearance = appearance;
    gu.unweapon = unweapon;
}

static void
read_tutorial(struct jv *t)
{
    if (get_bool(t, "hungerWarningCompleted"))
        livesnap_use_up_hunger_warning();
    if (json_member(t, "suspension")->t == 'o')
        read_tutorial_suspension(json_member(t, "suspension"));
}
