/* ---- JSON writing ------------------------------------------------------ */

static char *out;
static size_t olen, ocap;
static int jdepth;
static unsigned char need_comma[128];
static boolean after_key;

static void
emit(const char *s)
{
    size_t n = strlen(s);

    if (olen + n + 1 > ocap) {
        ocap = (olen + n + 1) * 2 + 4096;
        out = (char *) realloc(out, ocap);
    }
    memcpy(out + olen, s, n + 1);
    olen += n;
}

/* the comma before a value, unless it follows its key */
static void
emit_separator(void)
{
    if (after_key) {
        after_key = FALSE;
        return;
    }
    if (need_comma[jdepth])
        emit(",");
    need_comma[jdepth] = 1;
}

/* One character of a JSON string.  The game's text is bytes, one character
   each: a byte past ASCII is the character of that number (U+0080..U+00FF),
   so a high-bit symbol in a message, or a key typed with the high bit set,
   reads back as the byte it was (livesnap-import.c game_char). */
static void
emit_char(unsigned c)
{
    char b[8];

    if (c == '"' || c == '\\')
        b[0] = '\\', b[1] = (char) c, b[2] = 0;
    else if (c < 0x20 || c >= 0x80)
        Sprintf(b, "\\u%04x", c);
    else
        b[0] = (char) c, b[1] = 0;
    emit(b);
}

static void
emit_string(const char *s)
{
    emit("\"");
    for (; *s; s++)
        emit_char((unsigned char) *s);
    emit("\"");
}

const struct dec_symbol dec_symbols[] = {
    { '`', 0x25c6 }, { 'a', 0x2592 }, { 'f', 0x00b0 }, { 'g', 0x00b1 },
    { 'j', 0x2518 }, { 'k', 0x2510 }, { 'l', 0x250c }, { 'm', 0x2514 },
    { 'n', 0x253c }, { 'o', 0x23ba }, { 'q', 0x2500 }, { 's', 0x23bd },
    { 't', 0x251c }, { 'u', 0x2524 }, { 'v', 0x2534 }, { 'w', 0x252c },
    { 'x', 0x2502 }, { 'y', 0x2264 }, { 'z', 0x2265 }, { '{', 0x03c0 },
    { '|', 0x2260 }, { '~', 0x00b7 }, { 0, 0 }
};

/* a screen cell's character as the screen shows it */
static unsigned
shown_char(const nomux_cell *cell)
{
    const struct dec_symbol *d;

    if (cell->decgfx)
        for (d = dec_symbols; d->dec; d++)
            if (d->dec == cell->ch)
                return d->shown;
    return (unsigned char) cell->ch;
}

static void
key(const char *k)
{
    emit_separator();
    emit_string(k);
    emit(":");
    after_key = TRUE;
}

static void
begin_map(void)
{
    emit_separator();
    emit("{");
    need_comma[++jdepth] = 0;
}

static void
end_map(void)
{
    emit("}");
    jdepth--;
}

static void
begin_list(void)
{
    emit_separator();
    emit("[");
    need_comma[++jdepth] = 0;
}

static void
end_list(void)
{
    emit("]");
    jdepth--;
}

static void
value_int(long v)
{
    char b[32];

    emit_separator();
    Sprintf(b, "%ld", v);
    emit(b);
}

/* int64 fields are decimal strings */
static void
value_int64(long long v)
{
    char b[32];

    emit_separator();
    Sprintf(b, "\"%lld\"", v);
    emit(b);
}

static void
v_u64hex(unsigned long long v)
{
    char b[32];

    emit_separator();
    Sprintf(b, "\"%016llx\"", v);
    emit(b);
}

static void
value_str(const char *s)
{
    emit_separator();
    if (s)
        emit_string(s);
    else
        emit("null");
}

static void
value_bool(boolean b)
{
    emit_separator();
    emit(b ? "true" : "false");
}

static void
value_null(void)
{
    emit_separator();
    emit("null");
}

static void
value_coord(int x, int y)
{
    begin_list();
    value_int(x);
    value_int(y);
    end_list();
}

#define field_int(k, v) (key(k), value_int((long) (v)))
#define field_int64(k, v) (key(k), value_int64((long long) (v)))
#define field_str(k, v) (key(k), value_str(v))
#define field_bool(k, v) (key(k), value_bool((v) ? TRUE : FALSE))
#define field_null(k) (key(k), value_null())
#define field_coord(k, x, y) (key(k), value_coord((x), (y)))

/* "<prefix>:<n>" */
static void
value_id(const char *prefix, long n)
{
    char b[64];

    Sprintf(b, "%s:%ld", prefix, n);
    value_str(b);
}

/* { "$ref": "#/entities/<kind>/<prefix>:<n>" } within the part */
static void
value_ref(const char *kind, const char *prefix, long n)
{
    char b[96];

    Sprintf(b, "#/entities/%s/%s:%ld", kind, prefix, n);
    begin_map();
    key("$ref");
    value_str(b);
    end_map();
}

/* a ruleset key from a table, or null out of range */
static const char *
table_entry(const char *const *t, int n, int i)
{
    return (i >= 0 && i < n) ? t[i] : 0;
}

#define object_key(otyp) ls_object_key(otyp)
#define monster_key(mndx) ls_monster_key(mndx)

static const char *
valkey(const struct ls_valkey *t, long v)
{
    for (; t->key; t++)
        if (t->value == v)
            return t->key;
    return 0;
}
