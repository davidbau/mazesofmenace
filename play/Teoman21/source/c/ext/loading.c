/* ---- 2. loading ------------------------------------------------------- */

boolean ext_loaded = FALSE;   /* the enabled modules are installed */
boolean ext_exiting = FALSE;  /* nh_terminate() has begun */

/* The game is ending: a hook that made the call that ended it (the hero
   died inside api.hurtle, say) must never resume. */
EMSCRIPTEN_KEEPALIVE int
ext_op_exiting(void)
{
    return ext_exiting;
}

/* newgame(), before anything is made; restore, before the save is read */
void
ext_load_modules(void)
{
    if (ext_loaded || !ext_configured())
        return;
    if (js_ext_load() < 0)
        panic("extension modules failed to load");
    ext_loaded = TRUE;
}
