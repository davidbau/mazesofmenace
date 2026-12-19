/* ---- 11.2: knowledge ---------------------------------------------------- */

static void
put_object_discoveries(void)
{
    int i;

    key("objectDiscoveries");
    begin_list();
    for (i = 0; i < NUM_OBJECTS; i++)
        if (svd.disco[i])
            value_str(object_key(svd.disco[i]));
    end_list();
}

static void
put_egg_knowledge(void)
{
    int i;

    key("eggKnowledge");
    begin_map();
    for (i = LOW_PM; i < NUMMONS; i++)
        if (svm.mvitals[i].mvflags & MV_KNOWS_EGG)
            field_bool(monster_key(i), TRUE);
    end_map();
}

static void
put_monster_vitality(void)
{
    int i;

    key("monsterVitality");
    begin_map();
    for (i = LOW_PM; i < NUMMONS + ext_nmons; i++) {
        struct mvitals *mv = &svm.mvitals[i];

        key(monster_key(i));
        begin_map();
        field_int("born", mv->born);
        field_int("died", mv->died);
        field_bool("genocided", mv->mvflags & G_GENOD);
        field_bool("extinct", mv->mvflags & G_EXTINCT);
        field_bool("seenClose", mv->seen_close);
        field_bool("photographed", mv->photographed);
        end_map();
    }
    end_map();
}

static void
put_knowledge(void)
{
    int i;
    mapseen *ms;

    key("knowledge");
    begin_map();
    put_object_discoveries();
    key("objectTypeKnowledge");
    begin_map();
    for (i = 0; i < NUM_OBJECTS + ext_nobjs; i++) {
        if (i < NUM_OBJECTS && !OBJ_NAME(objects[i]))
            continue; /* an appearance-only slot */
        key(object_key(i));
        begin_map();
        field_bool("nameKnown", objects[i].oc_name_known);
        field_bool("encountered", objects[i].oc_encountered);
        field_str("userName", objects[i].oc_uname);
        put_price_bounds(i);
        end_map();
    }
    end_map();
    key("levelOverview");
    begin_map();
    for (ms = svm.mapseenchn; ms; ms = ms->next)
        put_level_memory(ms);
    end_map();
    put_egg_knowledge();
    key("extensions"), begin_map(), end_map();
    end_map();
}
