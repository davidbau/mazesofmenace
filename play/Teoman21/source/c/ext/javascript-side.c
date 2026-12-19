/* ---- the JavaScript side (js/extensions.js, Module.nhExt) ------------- */

EM_JS(int, js_ext_count, (void), {
    return Module.nhExt ? Module.nhExt.count() : 0;
});
EM_JS(char *, js_ext_listing, (int i, int what), {
    return Module.nhExt.cString(Module.nhExt.listing(i, what));
});
EM_JS(void, js_ext_select, (const char *picked), {
    Module.nhExt.select(UTF8ToString(picked));
});
EM_JS(char *, js_ext_mods_errors, (const char *value), {
    return Module.nhExt ? Module.nhExt.cString(Module.nhExt.modsErrors(UTF8ToString(value))) : 0;
});
EM_ASYNC_JS(int, js_ext_load, (void), {
    return await Module.nhExt.load();
});
EM_ASYNC_JS(int, js_ext_build, (const char *level), {
    return await Module.nhExt.build(UTF8ToString(level));
});
EM_ASYNC_JS(int, js_ext_callback, (int id), {
    return await Module.nhExt.callback(id);
});
EM_ASYNC_JS(int, js_ext_event, (const char *event, const char *payload), {
    return await Module.nhExt.dispatch(UTF8ToString(event), UTF8ToString(payload));
});
EM_JS(char *, js_ext_query, (const char *what, int x, int y), {
    return Module.nhExt.cString(Module.nhExt.query(UTF8ToString(what), x, y));
});
EM_JS(void, js_ext_resume, (const char *saved), {
    const s = JSON.parse(UTF8ToString(saved));
    Module.nhExt.resume(s.modules, s.moduleState);
});

/* What js/extensions.js answers for a hook (Module.nhExt.dispatch) is
   one of ext.h's EXT_PASS (no listener ended the loop), EXT_TRUE,
   EXT_FALSE, EXT_HANDLED (cmd_before), EXT_USED_UP (object_used) or
   EXT_STRING (door_message; the text is in ext_json()). */
