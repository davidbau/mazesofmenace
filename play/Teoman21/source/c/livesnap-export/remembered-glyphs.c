/* ---- RememberedGlyph (section 5.1, 8.2) --------------------------------- */

static const char *const wall_sets[] = { "main", "Mines", "Gehennom",
                                         "Fort Ludios", "Sokoban" };

static void
put_remembered_glyph(int glyph)
{
    begin_map();
    if (glyph == NO_GLYPH || glyph_is_unexplored(glyph)) {
        field_str("kind", "unexplored");
    } else if (glyph_is_nothing(glyph)) {
        field_str("kind", "nothing");
    } else if (glyph_is_invisible(glyph)) {
        field_str("kind", "invisible monster");
    } else if (glyph_is_warning(glyph)) {
        field_str("kind", "warning");
        field_int("level", glyph_to_warning(glyph));
    } else if (glyph_is_trap(glyph)) {
        field_str("kind", "trap");
        field_str("trap", table_entry(LSK_TRAP, LSK_TRAP_N, glyph_to_trap(glyph)));
    } else if (glyph_is_cmap(glyph)) {
        int cmap = glyph_to_cmap(glyph);

        field_str("kind", "terrain");
        field_str("symbol", table_entry(LSK_MAPSYM, LSK_MAPSYM_N, cmap));
        if (glyph >= GLYPH_CMAP_MAIN_OFF && glyph < GLYPH_CMAP_A_OFF)
            field_str("wallSet", wall_sets[(glyph - GLYPH_CMAP_MAIN_OFF)
                                    / (S_trwall - S_vwall + 1)]);
        if (glyph_is_cmap_altar(glyph)) {
            static const char *const altars[] = {
                "unaligned", "chaotic", "neutral", "lawful", 0
            };
            const char *a = altars[glyph - GLYPH_ALTAR_OFF];

            if (a)
                field_str("altarAlignment", a);
        }
    } else if (glyph_is_monster(glyph)) {
        int mndx = glyph_to_mon(glyph);

        field_str("kind", "monster");
        field_str("species", monster_key(mndx));
        field_str("gender", (glyph_is_normal_female_monster(glyph)
                      || glyph_is_female_pet(glyph)
                      || glyph_is_ridden_female_monster(glyph)
                      || glyph_is_detected_female_monster(glyph))
                         ? "female" : "male");
        field_str("presentation", glyph_is_pet(glyph) ? "pet"
                           : glyph_is_ridden_monster(glyph) ? "ridden"
                           : glyph_is_detected_monster(glyph) ? "detected"
                           : "normal");
    } else if (glyph_is_body(glyph) || glyph_is_statue(glyph)
               || glyph_is_object(glyph)) {
        field_str("kind", "object");
        field_bool("pileTop", glyph >= GLYPH_PILETOP_OFF && glyph < GLYPH_UNEXPLORED_OFF);
        key("detail");
        begin_map();
        if (glyph_is_body(glyph)) {
            field_str("kind", "corpse");
            field_str("species", monster_key(glyph_to_body_corpsenm(glyph)));
        } else if (glyph_is_statue(glyph)) {
            field_str("kind", "statue");
            field_str("species", monster_key(glyph_to_statue_corpsenm(glyph)));
            field_str("gender", (glyph_is_fem_statue(glyph)
                          || glyph_is_fem_statue_piletop(glyph))
                             ? "female" : "male");
        } else {
            int otyp = glyph_to_obj(glyph);

            if (glyph_is_generic_object(glyph)) {
                field_str("kind", "object class");
                /* the generic object [n] stands for class n */
                field_str("objectClass", table_entry(LSK_OBJCLASS, LSK_OBJCLASS_N, otyp));
            } else if (!OBJ_NAME(objects[otyp])) {
                field_str("kind", "appearance");
                field_str("appearance", object_key(otyp));
            } else {
                field_str("kind", "object");
                field_str("object", object_key(otyp));
            }
        }
        end_map();
    } else {
        field_str("kind", "unexplored");
    }
    end_map();
}
