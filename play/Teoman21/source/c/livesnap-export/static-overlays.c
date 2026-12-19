/* ---- 11.4: static overlays ---------------------------------------------- */

static const char *
direction_key(int otyp)
{
    int dir = objects[otyp].oc_dir, cls = objects[otyp].oc_class;
    static const char *const strikes[] = {
        "none", "piercing", "slashing", "piercing and slashing", "whacking",
        "piercing and whacking", "slashing and whacking",
        "piercing, slashing, and whacking"
    };

    if (cls == WAND_CLASS || cls == SPBOOK_CLASS)
        return dir == NODIR ? "non-directional" : dir == IMMEDIATE
               ? "immediate" : dir == RAY ? "ray" : "not applicable";
    if (cls == WEAPON_CLASS
        || (cls == TOOL_CLASS && objects[otyp].oc_skill != P_NONE)
        || otyp == HEAVY_IRON_BALL || otyp == IRON_CHAIN)
        return strikes[dir & 7];
    return "none";
}

static void
put_overlay(int i, boolean appearance)
{
    struct objclass *oc = &objects[i];
    const char *descr = obj_descr[oc->oc_descr_idx].oc_descr;

    key(object_key(i));
    begin_map();
    field_str("unidentifiedDescription", descr);
    field_str("color", table_entry(LSK_COLOR, LSK_COLOR_N, oc->oc_color));
    field_str("material", table_entry(LSK_MATERIAL, LSK_MATERIAL_N, oc->oc_material));
    field_bool("tough", oc->oc_tough);
    if (!appearance) {
        field_int("generationProbability", oc->oc_prob);
        field_str("directionBehavior", direction_key(i));
    }
    key("descriptionSource");
    if (oc->oc_descr_idx != i && i < NUM_OBJECTS)
        value_str(object_key(oc->oc_descr_idx));
    else
        value_null();
    end_map();
}

static void
put_static_overlays(void)
{
    struct fruit *f;
    int i;

    key("staticOverlays");
    begin_map();
    key("fruits");
    begin_list();
    for (f = gf.ffruit; f; f = f->nextf) {
        begin_map();
        key("id"), value_id("fruit", f->fid);
        field_str("name", f->fname);
        end_map();
    }
    end_list();
    key("objectDefinitions");
    begin_map();
    for (i = 0; i < NUM_OBJECTS + ext_nobjs; i++)
        if (i >= NUM_OBJECTS || OBJ_NAME(objects[i]))
            put_overlay(i, FALSE);
    end_map();
    key("appearanceDefinitions");
    begin_map();
    for (i = 0; i < NUM_OBJECTS; i++)
        if (!OBJ_NAME(objects[i]))
            put_overlay(i, TRUE);
    end_map();
    key("extensions"), begin_map(), end_map();
    end_map();
}
