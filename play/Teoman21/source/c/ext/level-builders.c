/* ---- 4b. level builders ----------------------------------------------- */

static lua_State *build_L = 0;    /* the coder's Lua state, during build */
struct obj *ext_last_obj = 0;     /* set by lspo_object, lspo_monster */
struct monst *ext_last_mon = 0;

/* The modules' wrapper for a JavaScript function passed to des.* (a
   container's contents, a monster's inventory): __ext_cb(id). */
static int
l_ext_callback(lua_State *L)
{
    int id = (int) luaL_checkinteger(L, 1);

    if (js_ext_callback(id) < 0)
        nhl_error(L, "extension callback failed");
    return 0;
}

/* The native special levels that modules' `levels` exports rebuild, by
   name (js/extensions.js has checked each name). */
#define EXT_MAX_NATIVE_LEVELS 32
static char native_levels[EXT_MAX_NATIVE_LEVELS][32];
static int n_native_levels;

EMSCRIPTEN_KEEPALIVE int
ext_replace_native_level(const char *name)
{
    if (n_native_levels >= EXT_MAX_NATIVE_LEVELS)
        return -1;
    Strcpy(native_levels[n_native_levels++], name);
    return 0;
}

/* The name js/extensions.js knows this level's builder by, or null for a
   level the game builds itself: a replacement branch level by its id, a
   rebuilt native level by its name ("medusa" also names the variants
   "medusa-1" to "medusa-4"). */
static const char *
level_builder(const char *name)
{
    char base[BUFSZ], *dash;
    int i;

    if (replacement_branch.active && level_by_id(name) >= 0)
        return name;
    Strcpy(base, name);
    if ((dash = strrchr(base, '-')) != 0 && digit(dash[1]))
        *dash = '\0';
    for (i = 0; i < n_native_levels; i++)
        if (!strcmp(native_levels[i], name) || !strcmp(native_levels[i], base))
            return native_levels[i];
    return (const char *) 0;
}

/* load_lua(): a module's level builder runs in place of the level's
   script, after nhl_init() has run nhlib.lua. */
boolean
ext_build_level(lua_State *L, const char *file)
{
    lua_State *outer = build_L;
    const char *builder;
    char name[BUFSZ];
    int ok;

    /* makemaz() asks for "<name>.lua" */
    Strcpy(name, file);
    if (strlen(name) > 4 && !strcmp(eos(name) - 4, ".lua"))
        *(eos(name) - 4) = '\0';
    if (!(builder = level_builder(name)))
        return FALSE;
    build_L = L;
    lua_register(L, "__ext_cb", l_ext_callback);
    ok = js_ext_build(builder);
    build_L = outer;
    if (ok < 0)
        panic("extension level builder for '%s' failed", name);
    return TRUE;
}

/* api.des.*: Lua text made by js/extensions.js, run in the builder's
   state (or a runtime one).  kind 1: the result is the view of the
   object made, 2: of the monster made. */
static void put_object(struct obj *);
static void put_monster(struct monst *);

static int run_des(lua_State *, const char *);
extern lua_State *ext_runtime_lua(void);   /* nhlua.c */

EMSCRIPTEN_KEEPALIVE int
ext_op_des(const char *code, int kind)
{
    ext_last_obj = 0;
    ext_last_mon = 0;
    if (build_L) {
        if (run_des(build_L, code) < 0)
            return -1;
    } else {
        /* During play: map origin (0, 0), the whole map, no room, the
           level's flags untouched; changed trap squares are redrawn. */
        lua_State *L = ext_runtime_lua();
        coordxy xstart = gx.xstart, ystart = gy.ystart,
                xsize = gx.xsize, ysize = gy.ysize;
        struct trap *t;
        int ntraps = 0, i, r;
        struct { coordxy x, y; int ttyp; } before[256];

        if (!L)
            return -1;
        for (t = gf.ftrap; t && ntraps < 256; t = t->ntrap, ntraps++)
            before[ntraps].x = t->tx, before[ntraps].y = t->ty,
            before[ntraps].ttyp = t->ttyp;
        create_des_coder(); /* (sets the origin to (1, 0)) */
        gx.xstart = 0, gy.ystart = 0, gx.xsize = COLNO, gy.ysize = ROWNO;
        r = run_des(L, code);
        free((genericptr_t) gc.coder);
        gc.coder = NULL;
        gx.xstart = xstart, gy.ystart = ystart;
        gx.xsize = xsize, gy.ysize = ysize;
        nhl_done(L);
        for (t = gf.ftrap; t; t = t->ntrap) {
            for (i = 0; i < ntraps; i++)
                if (before[i].x == t->tx && before[i].y == t->ty
                    && before[i].ttyp == t->ttyp)
                    break;
            if (i == ntraps)
                newsym(t->tx, t->ty);
        }
        if (r < 0)
            return -1;
    }
    json_reset();
    if (kind == 1 && ext_last_obj)
        put_object(ext_last_obj);
    else if (kind == 2 && ext_last_mon)
        put_monster(ext_last_mon);
    else
        json_emit("null");
    return 0;
}

static int
run_des(lua_State *L, const char *code)
{
    if (luaL_loadbuffer(L, code, strlen(code), "=extension") != LUA_OK) {
        impossible("extension des: %s", lua_tostring(L, -1));
        lua_pop(L, 1);
        return -1;
    }
    return nhl_pcall_handle(L, 0, 0, "extension", NHLpa_impossible) ? -1 : 0;
}

/* The object or monster a des.* callback is about. */
EMSCRIPTEN_KEEPALIVE int
ext_callback_subject(int kind)
{
    json_reset();
    if (kind == 1 && ext_last_obj)
        put_object(ext_last_obj);
    else if (kind == 2 && ext_last_mon)
        put_monster(ext_last_mon);
    else
        json_emit("null");
    return 0;
}

/* sp_lev coordinates during build are relative to the map origin */
static void
build_abscoord(coordxy *x, coordxy *y)
{
    if (build_L && gc.coder)
        cvt_to_abscoord(x, y);
}

/* level.floatState: dry support on water while the module's state holds
   this square for the current level */
boolean
ext_float_at(coordxy x, coordxy y)
{
    char *r;
    boolean yes;

    if (!replacement_branch.active || ext_level_index(&u.uz) < 0)
        return FALSE;
    r = js_ext_query("float", x, y);
    yes = (*r == 'y');
    free(r);
    return yes;
}

/* a slide in progress (api.map.permuteRectangles) paints landmarks */
static struct {
    boolean on;
    schar mark[COLNO][ROWNO]; /* 0: the square's own description rule,
                                 1: no landmark, 2: the one given */
    short sym[COLNO][ROWNO], color[COLNO][ROWNO];
} slide;
