/* ---- Phase II extensions in a record (FIELDS.md 4.1.1) ------------------- */

extern int ext_description_at(int, int *, int *, const char **, int *, int *);
extern const struct symparse loadsyms[];

/* ai.mazesofmenace.phase2.map-descriptions.v1 on this level */
static void
put_map_descriptions(void)
{
    int i, x, y, sym, color;
    const char *text;

    if (!ext_description_at(0, &x, &y, &text, &sym, &color))
        return;
    key("ai.mazesofmenace.phase2.map-descriptions.v1");
    begin_map();
    key("descriptions");
    begin_list();
    for (i = 0; ext_description_at(i, &x, &y, &text, &sym, &color); i++) {
        begin_map();
        field_coord("position", x, y);
        field_str("text", text);
        if (sym < 0) {
            char g[2];

            g[0] = (char) -sym, g[1] = 0;
            field_str("glyph", g);
        } else if (sym > 0) {
            int k;

            for (k = 0; loadsyms[k].range; k++)
                if (loadsyms[k].range == SYM_PCHAR
                    && loadsyms[k].idx == sym - 1) {
                    field_str("glyph", loadsyms[k].name);
                    break;
                }
        }
        if (color != NO_COLOR) /* the color options' name: "light blue" */
            field_str("color", clr2colorname(color));
        end_map();
    }
    end_list();
    end_map();
}

/* The types the enabled modules added, for the global part's
   ai.mazesofmenace.phase2.modules.v1 extension: {objectTypes, monsterTypes,
   artifactTypes}, each in registration order.  js/livesnap.js adds the
   modules themselves and their saved state, which the JavaScript host
   knows, and the manifest's requirements. */
EMSCRIPTEN_KEEPALIVE const char *
livesnap_module_types(void)
{
    int i, t;

    olen = 0;
    emit("");
    jdepth = 0, need_comma[0] = 0, after_key = FALSE;
    begin_map();
    key("objectTypes");
    begin_list();
    for (i = 0; (t = ext_added_type(0, i)) >= 0; i++) {
        begin_map();
        field_str("key", ext_object_key(t));
        field_str("like", table_entry(LSK_OBJECT, LSK_OBJECT_N, ext_like_otyp(t)));
        end_map();
    }
    end_list();
    key("monsterTypes");
    begin_list();
    for (i = 0; (t = ext_added_type(1, i)) >= 0; i++) {
        begin_map();
        field_str("key", ext_monster_key(t));
        field_str("like", table_entry(LSK_MONSTER, LSK_MONSTER_N, ext_like_mndx(t)));
        end_map();
    }
    end_list();
    key("artifactTypes");
    begin_list();
    for (i = 0; (t = ext_added_type(2, i)) >= 0; i++) {
        begin_map();
        field_str("key", ext_artifact_key(t));
        end_map();
    }
    end_list();
    end_map();
    return out;
}
