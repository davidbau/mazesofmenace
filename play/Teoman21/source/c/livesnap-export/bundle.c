/* ---- the bundle --------------------------------------------------------- */

/* manifest.levels is in string order of the ids (FIELDS.md 2.1):
   "level:10" before "level:2" */
static int
by_level_id(const genericptr_t a, const genericptr_t b)
{
    char x[16], y[16];

    Sprintf(x, "%d", *(const int *) a);
    Sprintf(y, "%d", *(const int *) b);
    return strcmp(x, y);
}

EMSCRIPTEN_KEEPALIVE const char *
livesnap_export(void)
{
    int l, i, nkept, kept[MAXLINFO], cur = ledger_no(&u.uz);
    char b[64];

    olen = 0;
    emit("");
    jdepth = 0, need_comma[0] = 0, after_key = FALSE;
    Sprintf(level_part, "level:%d", cur);
    begin_map();
    field_str("format", "nethack-livesnap-bundle-1");
    field_int("schemaVersion", 1);
    key("manifest");
    begin_map();
    field_str("format", "nethack-livesnap-manifest-1");
    field_int("schemaVersion", 1);
    field_str("profile", "continuous");
    key("ruleset");
    begin_map();
    field_str("name", "NetHack"), field_str("version", "5.0.0"), field_str("variant", "upstream");
    end_map();
    field_str("gameId", "game:teleport");
    field_int64("generation", svm.moves);
    key("checkpoint");
    begin_map();
    field_str("kind", "top-level-command-boundary");
    field_int64("moves", svm.moves);
    field_int64("inputSequence", svm.moves);
    field_int64("turnSequence", svm.moves);
    end_map();
    field_str("currentLevel", level_part);
    key("global");
    begin_map();
    field_str("partId", "global"), field_str("format", "nethack-livesnap-global-1");
    end_map();
    key("levels");
    begin_list();
    for (nkept = 0, l = 1; l < MAXLINFO; l++)
        if (l == cur || ((svl.level_info[l].flags & LFILE_EXISTS)
                         && stored[l].doc))
            kept[nkept++] = l;
    qsort(kept, nkept, sizeof kept[0], by_level_id);
    for (i = 0; i < nkept; i++) {
        l = kept[i];
        Sprintf(b, "level:%d", l);
        begin_map();
        field_str("levelId", b);
        key("part");
        begin_map();
        field_str("partId", b), field_str("format", "nethack-livesnap-level-1");
        end_map();
        key("roomOrder");
        if (l == cur) {
            put_room_order();
        } else {
            emit_separator();
            emit(stored[l].room_order);
        }
        end_map();
    }
    end_list();
    key("presentation");
    begin_map();
    field_str("partId", "presentation");
    field_str("format", "nethack-livesnap-presentation-1");
    end_map();
    key("requirements"), begin_list(), end_list(); /* js/livesnap.js */
    key("extensions"), begin_map(), end_map();
    end_map();
    key("parts");
    begin_map();
    key("global");
    put_global_document();
    cur_part = level_part;
    key(level_part);
    put_level_document();
    for (l = 1; l < MAXLINFO; l++)
        if (l != cur && (svl.level_info[l].flags & LFILE_EXISTS)
            && stored[l].doc) {
            Sprintf(b, "level:%d", l);
            key(b);
            emit_separator();
            emit(stored[l].doc);
        }
    key("presentation");
    put_presentation();
    end_map();
    end_map();
    return out;
}
