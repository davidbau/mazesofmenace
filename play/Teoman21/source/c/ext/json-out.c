/* ---- JSON out --------------------------------------------------------- */

static char *jbuf;
static size_t jlen, jcap;

static void
json_emit(const char *s)
{
    size_t n = strlen(s);

    if (jlen + n + 1 > jcap) {
        jcap = (jlen + n + 1) * 2;
        jbuf = (char *) realloc(jbuf, jcap);
    }
    memcpy(jbuf + jlen, s, n + 1);
    jlen += n;
}

static void
json_reset(void)
{
    jlen = 0;
    json_emit("");
}

static void
json_int(long v)
{
    char b[32];

    Sprintf(b, "%ld", v);
    json_emit(b);
}

static void
json_string(const char *s)
{
    char b[8];

    if (!s) {
        json_emit("null");
        return;
    }
    json_emit("\"");
    for (; *s; s++) {
        unsigned char c = (unsigned char) *s;

        if (c == '"' || c == '\\') {
            b[0] = '\\', b[1] = c, b[2] = 0;
        } else if (c < 0x20) {
            Sprintf(b, "\\u%04x", c);
        } else {
            b[0] = c, b[1] = 0;
        }
        json_emit(b);
    }
    json_emit("\"");
}

/* key:value pairs; `first` decides the comma */
static void
json_key(const char *k, boolean first)
{
    if (!first)
        json_emit(",");
    json_string(k);
    json_emit(":");
}
#define field_int(k, v) (json_key(k, FALSE), json_int((long) (v)))
#define field_bool(k, v) (json_key(k, FALSE), json_emit((v) ? "true" : "false"))
#define field_str(k, v) (json_key(k, FALSE), json_string(v))

/* The last JSON text built, for JavaScript to read. */
EMSCRIPTEN_KEEPALIVE const char *
ext_json(void)
{
    return jbuf ? jbuf : "null";
}
