/* ---- 1. the listing, the selector, the mods option, the #version line -- */

int ext_selector_armed = 0;   /* set around the startup prompts */
boolean ext_cmd_handled = FALSE;      /* cmd_before answered "handled" */

int
ext_configured(void)
{
    return js_ext_count();
}

/* `?` at "Who are you?" or "Shall I pick ...": the Game extensions page.
   The screen is put back exactly as it was (the nomux shadow buffer holds
   what the terminal shows). */
extern nomux_cell nomux_buf[24][80];

int
ext_selector(void)
{
    nomux_cell saved[24][80];
    int cx = ttyDisplay->curx, cy = ttyDisplay->cury;
    int i, n = ext_configured(), npicks;
    winid win;
    menu_item *picks = 0;
    anything any;
    char picked[3 * EXT_MAX_MODULES + 1];

    if (!n)
        return 0;
    ext_selector_armed = 0;
    ext_history_answer('?'); /* at "Shall I pick", a yn prompt */
    memcpy(saved, nomux_buf, sizeof saved);
    term_clear_screen();
    win = create_nhwindow(NHW_MENU);
    start_menu(win, MENU_BEHAVE_STANDARD);
    any = cg.zeroany;
    add_menu_str(win, "Selected extensions are enabled for this game.");
    add_menu_str(win, "");
    for (i = 0; i < n; i++) {
        char *name = js_ext_listing(i, 0), *desc = js_ext_listing(i, 1),
             line[BUFSZ];

        any.a_int = i + 1;
        add_menu(win, &nul_glyphinfo, &any, i < 26 ? 'a' + i : 0, 0,
                 ATR_NONE, NO_COLOR, name,
                 *js_ext_listing(i, 2) == 'y' ? MENU_ITEMFLAGS_SELECTED
                                              : MENU_ITEMFLAGS_NONE);
        if (*desc) {
            Snprintf(line, sizeof line, "    %s", desc);
            add_menu_str(win, line);
        }
        free(name), free(desc);
    }
    end_menu(win, "Enable which game extensions?");
    npicks = select_menu(win, PICK_ANY, &picks);
    destroy_nhwindow(win);
    if (npicks >= 0) {
        picked[0] = 0;
        for (i = 0; i < npicks; i++)
            Sprintf(eos(picked), "%d,", picks[i].item.a_int - 1);
        js_ext_select(picked);
    }
    free(picks);
    memcpy(nomux_buf, saved, sizeof saved);
    tty_curs(BASE_WINDOW, cx + 1, cy);
    ext_selector_armed = 1;
    return 1;
}

/* parseoptions() meets the `mods` option (API.md "The mods option"), which
   the host read before the game started.  The game reports the names the
   host could not use with its other option errors: a name that is no
   installed module, a second module for the same branch.  `value` is what
   follows the option's name (empty for `!mods`). */
void
ext_mods_option(const char *value)
{
    char *errors, *line, *next;

    while (*value == ' ')
        value++;
    if (*value == ':' || *value == '=')
        value++;
    if (!*value || !(errors = js_ext_mods_errors(value)))
        return;
    for (line = errors; *line; line = next) {
        if ((next = strchr(line, '\n')) != 0)
            *next++ = '\0';
        else
            next = eos(line);
        config_error_add("%s", line);
    }
    free(errors);
}

/* "Extensions: Quendor 5" under the #version banner, or null */
char *
ext_version_line(void)
{
    static char line[BUFSZ];
    char *s;

    if (!ext_configured())
        return 0;
    s = js_ext_listing(-1, 3);
    Strcpy(line, s);
    free(s);
    return *line ? line : 0;
}
