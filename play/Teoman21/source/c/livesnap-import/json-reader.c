/* ---- JSON reading ------------------------------------------------------ */

/* A parsed value.  Objects keep their members in order; every value
   remembers its span in the source text (a part's text is kept verbatim
   for the exporter's stored levels). */
struct jv {
    char t;              /* 'o' 'a' 's' 'n' 'b' 'z'(null); 0 absent */
    int n;               /* members of an object or array */
    char **keys;         /* object member names */
    struct jv *v;        /* members */
    char *s;             /* string value */
    long long i;         /* number value (integers only in a record) */
    const char *src;     /* source text */
    size_t len;
};

static struct jv absent; /* what a missing member reads as */
static const char *jp;   /* parser position */

static void jparse(struct jv *);

static void
jspace(void)
{
    while (*jp == ' ' || *jp == '\n' || *jp == '\r' || *jp == '\t')
        jp++;
}

/* A record's character as the game's text keeps it, one byte each
   (livesnap.c emit_char): U+0000..U+00FF is the byte of that number, a
   line-drawing character as the screen shows it is the high-bit symbol
   that draws it in DECgraphics; nothing else comes from the game. */
static int
game_char(unsigned u)
{
    const struct dec_symbol *d;

    if (u < 0x100)
        return (int) u;
    for (d = dec_symbols; d->dec; d++)
        if (d->shown == u)
            return d->dec | 0x80;
    return '?';
}

static char *
jstring(void)
{
    size_t cap = 32, n = 0;
    char *s = (char *) alloc(cap);

    for (jp++; *jp && *jp != '"'; jp++) {
        int c = (unsigned char) *jp;

        if (c == '\\') {
            c = *++jp;
            if (c == 'n') c = '\n';
            else if (c == 't') c = '\t';
            else if (c == 'r') c = '\r';
            else if (c == 'b') c = '\b';
            else if (c == 'f') c = '\f';
            else if (c == 'u') {
                unsigned u = 0;
                int k;

                for (k = 0; k < 4 && jp[1]; k++) {
                    char h = *++jp;

                    u = u * 16 + (h <= '9' ? h - '0' : (h | 0x20) - 'a' + 10);
                }
                c = game_char(u);
            }
        } else if (c >= 0x80) { /* a UTF-8 sequence: one character */
            int more = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : 1;
            unsigned u = c & (0x3f >> more);

            while (more-- && (jp[1] & 0xc0) == 0x80)
                u = u << 6 | (*++jp & 0x3f);
            c = game_char(u);
        }
        if (n + 2 >= cap)
            s = (char *) realloc(s, cap *= 2);
        s[n++] = (char) c;
    }
    if (*jp == '"')
        jp++;
    s[n] = 0;
    return s;
}

static void
jmembers(struct jv *v, char close)
{
    int cap = 0;

    for (jp++, jspace(); *jp && *jp != close; jspace()) {
        if (v->n == cap) {
            cap = cap ? cap * 2 : 4;
            v->v = (struct jv *) realloc(v->v, cap * sizeof *v->v);
            if (close == '}')
                v->keys = (char **) realloc(v->keys, cap * sizeof *v->keys);
        }
        if (close == '}') {
            v->keys[v->n] = jstring();
            jspace();
            if (*jp == ':')
                jp++;
        }
        jparse(&v->v[v->n++]);
        jspace();
        if (*jp == ',')
            jp++;
    }
    if (*jp)
        jp++;
}

static void
jparse(struct jv *v)
{
    memset(v, 0, sizeof *v);
    jspace();
    v->src = jp;
    switch (*jp) {
    case '{':
        v->t = 'o';
        jmembers(v, '}');
        break;
    case '[':
        v->t = 'a';
        jmembers(v, ']');
        break;
    case '"':
        v->t = 's';
        v->s = jstring();
        break;
    case 't':
    case 'f':
        v->t = 'b';
        v->i = (*jp == 't');
        jp += v->i ? 4 : 5;
        break;
    case 'n':
        v->t = 'z';
        jp += 4;
        break;
    default:
        v->t = 'n';
        v->i = strtoll(jp, (char **) &jp, 10);
        if (*jp == '.' || *jp == 'e' || *jp == 'E')
            (void) strtod(jp, (char **) &jp);
        break;
    }
    v->len = (size_t) (jp - v->src);
}

static void
jfree(struct jv *v)
{
    int k;

    for (k = 0; k < v->n; k++) {
        jfree(&v->v[k]);
        if (v->keys)
            free(v->keys[k]);
    }
    free(v->v), free(v->keys), free(v->s);
}

/* member `k` of object `o` */
static struct jv *
json_member(struct jv *o, const char *k)
{
    int i;

    if (o && o->t == 'o')
        for (i = 0; i < o->n; i++)
            if (!strcmp(o->keys[i], k))
                return &o->v[i];
    return &absent;
}

/* element `i` of array `a` */
static struct jv *
json_element(struct jv *a, int i)
{
    return (a && a->t == 'a' && i >= 0 && i < a->n) ? &a->v[i] : &absent;
}

static int
jlen(struct jv *a)
{
    return (a && (a->t == 'a' || a->t == 'o')) ? a->n : 0;
}

/* a number, or an int64 written as a decimal string */
static long long
jnum(struct jv *v)
{
    return v->t == 'n' || v->t == 'b' ? v->i
           : v->t == 's' ? strtoll(v->s, (char **) 0, 10) : 0;
}

static const char *
jstr(struct jv *v)
{
    return v->t == 's' ? v->s : (const char *) 0;
}

/* a copy of a value's source text */
static char *
jtext(struct jv *v)
{
    char *s = (char *) alloc(v->len + 1);

    memcpy(s, v->src, v->len);
    s[v->len] = 0;
    return s;
}

#define get_int(o, k) ((int) jnum(json_member((o), (k))))
#define get_long(o, k) ((long) jnum(json_member((o), (k))))
#define get_bool(o, k) (jnum(json_member((o), (k))) != 0)
#define get_str(o, k) jstr(json_member((o), (k)))
#define get_x(o, k) ((coordxy) jnum(json_element(json_member((o), (k)), 0)))
#define get_y(o, k) ((coordxy) jnum(json_element(json_member((o), (k)), 1)))

/* a hexadecimal u64 word ("u64-lower-hex-16") */
static unsigned long long
jhex(struct jv *v)
{
    return v->t == 's' ? strtoull(v->s, (char **) 0, 16) : 0ULL;
}

/* "<prefix>:<n>" and "...#/entities/<kind>/<prefix>:<n>" references: n */
static long
id_number(struct jv *v)
{
    const char *s = jstr(v), *c;

    if (v->t == 'o')
        s = jstr(json_member(v, "$ref"));
    if (!s || !(c = strrchr(s, ':')))
        return 0;
    return strtol(c + 1, (char **) 0, 10);
}
