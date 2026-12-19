/* ---- 4. the replacement branch ---------------------------------------- */

struct ext_branch {
    boolean active;
    int module;
    char name[41];            /* definition.displayName */
    char rules[41];           /* definition.rulesName, or "" */
    int nlevels;
    char ids[EXT_MAX_LEVELS][33];
    char names[EXT_MAX_LEVELS][41];
} replacement_branch;

EMSCRIPTEN_KEEPALIVE void
ext_set_branch(int module, const char *name, const char *rules)
{
    replacement_branch.active = TRUE;
    replacement_branch.module = module;
    Strcpy(replacement_branch.name, name);
    Strcpy(replacement_branch.rules, rules);
    replacement_branch.nlevels = 0;
}

EMSCRIPTEN_KEEPALIVE void
ext_add_branch_level(const char *id, const char *name)
{
    if (replacement_branch.nlevels >= EXT_MAX_LEVELS)
        return;
    Strcpy(replacement_branch.ids[replacement_branch.nlevels], id);
    Strcpy(replacement_branch.names[replacement_branch.nlevels], name);
    replacement_branch.nlevels++;
}

boolean
ext_branch_active(void)
{
    return replacement_branch.active;
}

/* init_dungeons(): rewrite dungeon.lua's Sokoban entry (API.md "Replacing
   Sokoban during dungeon setup") in the Lua state that read it. */
void
ext_rewrite_dungeon(lua_State *L)
{
    char code[2048];
    int i, n = replacement_branch.nlevels;

    if (!replacement_branch.active)
        return;
    Strcpy(code, "for i, d in ipairs(dungeon) do if d.name == 'Sokoban' then "
                 "dungeon[i] = { name = 'Sokoban', base = ");
    Sprintf(eos(code), "%d, alignment = 'neutral', flags = { 'mazelike' }, "
                       "entry = -1, levels = {", n);
    for (i = 0; i < n; i++)
        Sprintf(eos(code), " { name = '%s', base = %d },", replacement_branch.ids[i],
                n - i);
    Strcat(code, " } } end end");
    if (luaL_loadstring(L, code) != LUA_OK || lua_pcall(L, 0, 0, 0) != LUA_OK)
        panic("extension branch: %s", lua_tostring(L, -1));
}

static boolean
in_branch(d_level *lev)
{
    return replacement_branch.active && In_sokoban(lev);
}

/* The branch level's index in definition.levels (entry = 0), or -1. */
int
ext_level_index(d_level *lev)
{
    int i;

    if (!in_branch(lev))
        return -1;
    i = replacement_branch.nlevels - lev->dlevel;
    return (i >= 0 && i < replacement_branch.nlevels) ? i : -1;
}

const char *
ext_level_id(d_level *lev)
{
    int i = ext_level_index(lev);

    return i < 0 ? 0 : replacement_branch.ids[i];
}

static int
level_by_id(const char *id)
{
    int i;

    for (i = 0; i < replacement_branch.nlevels; i++)
        if (!strcmp(replacement_branch.ids[i], id))
            return i;
    return -1;
}

/* init_dungeons(), once the branch is found by its name "Sokoban"
   (sokoban_dnum): from here on the game names it by its displayName
   wherever it prints a dungeon's name. */
void
ext_name_branch(void)
{
    if (!replacement_branch.active)
        return;
    (void) strncpy(svd.dungeons[sokoban_dnum].dname, replacement_branch.name,
                   sizeof svd.dungeons[sokoban_dnum].dname - 1);
    /* its top level ends the branch, as soko1 ends Sokoban */
    sokoend_level.dnum = sokoban_dnum;
    sokoend_level.dlevel = 1;
}

/* The branch's name before a noun: "The Foo walls", "2nd Foo level". */
const char *
ext_branch_noun(void)
{
    const char *s = replacement_branch.active ? replacement_branch.name : "Sokoban";

    return !strncmp(s, "The ", 4) ? s + 4 : s;
}

/* The branch's name in a sentence ("entered Quendor"): its displayName,
   with a leading "The " lowered as NetHack lowers dungeon names. */
const char *
ext_branch_title(void)
{
    static char b[BUFSZ];

    Strcpy(b, replacement_branch.active ? replacement_branch.name : "Sokoban");
    if (!strncmp(b, "The ", 4))
        b[0] = 't';
    return b;
}

/* The branch's name for its boulder rules in #conduct (rulesName), or 0. */
const char *
ext_rules_name(void)
{
    return (replacement_branch.active && *replacement_branch.rules) ? replacement_branch.rules : 0;
}

/* The module's conducts still kept, one "You have been ..." completion per
   line (definition.conducts); the caller frees it. */
char *
ext_kept_conducts(void)
{
    return replacement_branch.active ? js_ext_query("conducts", 0, 0) : 0;
}

/* Whether a visited branch level is solved, for #overview: its
   completionState is true in module state.  Elsewhere, NetHack's flag. */
boolean
ext_level_solved(d_level *lev, boolean native)
{
    int i = ext_level_index(lev);
    char *s;
    boolean solved;

    if (i < 0)
        return native;
    s = js_ext_query("solved", i, 0);
    solved = (*s == 'y');
    free(s);
    return solved;
}

/* What waterbody_name() calls a moat square of a branch level that
   declares waterNames: the first entry whose area holds it, in buf. */
boolean
ext_water_name(coordxy x, coordxy y, char *buf)
{
    char *s;
    boolean named;

    if (ext_level_index(&u.uz) < 0)
        return FALSE;
    s = js_ext_query("water", x, y);
    named = (*s != '\0');
    if (named)
        Strcpy(buf, s);
    free(s);
    return named;
}

/* A level's label in the wizard menus: its displayName. */
const char *
ext_proto_name(const char *proto)
{
    int i = replacement_branch.active ? level_by_id(proto) : -1;

    return i < 0 ? proto : replacement_branch.names[i];
}
