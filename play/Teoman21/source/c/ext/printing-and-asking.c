/* ---- 10. operations that may print or ask ------------------------------ */

EMSCRIPTEN_KEEPALIVE void
ext_op_pline(const char *text)
{
    pline("%s", text);
}

EMSCRIPTEN_KEEPALIVE int
ext_op_yn(const char *question)
{
    return yn_function(question, ynchars, 'n', FALSE);
}

/* api.passage: lines already broken by js/extensions.js, '\n' between */
EMSCRIPTEN_KEEPALIVE void
ext_op_passage(const char *text)
{
    winid win = create_nhwindow(NHW_MENU);
    char *buf = dupstr(text), *line = buf, *nl;

    for (;;) {
        nl = strchr(line, '\n');
        if (nl)
            *nl = 0;
        putstr(win, 0, line);
        if (!nl)
            break;
        line = nl + 1;
    }
    free(buf);
    display_nhwindow(win, FALSE);
    destroy_nhwindow(win);
}
