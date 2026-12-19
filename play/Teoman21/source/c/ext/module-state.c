/* ---- 6. module state (api.state) --------------------------------------- */

/* Each module's map as JSON text, in game memory. */
static char *mstate[EXT_MAX_MODULES];

EMSCRIPTEN_KEEPALIVE const char *
ext_state_get(int module)
{
    return mstate[module] ? mstate[module] : "{}";
}

EMSCRIPTEN_KEEPALIVE void
ext_state_put(int module, const char *json)
{
    free(mstate[module]);
    mstate[module] = dupstr(json);
}
