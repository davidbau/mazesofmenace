/* ---- 9.4: light sources -------------------------------------------------- */

static void
light_id(light_source *ls, char *b)
{
    if (ls->type == LS_OBJECT)
        Sprintf(b, "light:object:%u", ((struct obj *) ls->id.a_obj)->o_id);
    else if (ls->id.a_monst == &gy.youmonst)
        Strcpy(b, "light:hero");
    else
        Sprintf(b, "light:monster:%u", ((struct monst *) ls->id.a_monst)->m_id);
}

static void
put_light_id(light_source *ls)
{
    char b[64];

    light_id(ls, b);
    value_str(b);
}

static void
put_light_source(light_source *ls, boolean global)
{
    char b[64];

    (void) global;
    light_id(ls, b);
    key(b);
    begin_map();
    field_str("id", b);
    key("target");
    if (ls->type == LS_OBJECT)
        value_object_ref(ls->id.a_obj);
    else if (ls->id.a_monst == &gy.youmonst)
        value_null();
    else
        value_monster_ref(ls->id.a_monst);
    field_int("radius", ls->range);
    field_bool("heroAttached", ls->type == LS_MONSTER && ls->id.a_monst == &gy.youmonst);
    key("extensions"), begin_map(), end_map();
    end_map();
}
