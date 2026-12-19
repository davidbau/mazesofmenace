/* ---- 4.1: the global document ------------------------------------------- */

/* a light source's reference from the global part */
static void
put_light_ref(light_source *ls)
{
    char b[128], id[64];
    const char *part = light_part(ls);

    light_id(ls, id);
    if (!strcmp(part, cur_part))
        Sprintf(b, "#/entities/lightSources/%s", id);
    else
        Sprintf(b, "%s#/entities/lightSources/%s", part, id);
    begin_map();
    key("$ref");
    value_str(b);
    end_map();
}

/* a level other than the current one, kept as it was left */
static boolean
inactive_level(int l)
{
    return l != ledger_no(&u.uz) && (svl.level_info[l].flags & LFILE_EXISTS)
           && stored[l].doc;
}
