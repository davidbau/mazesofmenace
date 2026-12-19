/* ---- 20. module types in NetHack's rules ------------------------------- */

/* a fixture's refusal line, or null */
const char *
ext_fixed(struct obj *o)
{
    struct ext_otype *t = o ? ext_otype(o->otyp) : 0;

    return (t && *t->fixed) ? t->fixed : 0;
}

/* a module type like a large box or a chest is a box (obj.h Is_box) */
boolean
ext_box_otyp(int otyp)
{
    struct ext_otype *t = ext_otype(otyp);

    return t && (t->like == LARGE_BOX || t->like == CHEST);
}

/* holds: false */
boolean
ext_holds_nothing(struct obj *o)
{
    struct ext_otype *t = o ? ext_otype(o->otyp) : 0;

    return t && !t->holds;
}

/* a module monster type's killer name, or null */
const char *
ext_killer(struct permonst *pm)
{
    struct ext_mtype *t = ext_mtype(monsndx(pm));

    return (t && *t->killer) ? t->killer : 0;
}

/* a module artifact declared identified: true */
boolean
ext_artifact_identified(int artinum)
{
    int i;

    for (i = 0; i < ext_narts; i++)
        if (ext_atypes[i].artinum == artinum)
            return ext_atypes[i].identified;
    return FALSE;
}

/* map_glyphinfo(): a module monster drawn in its type's color */
void
ext_monster_color(coordxy x, coordxy y, int glyph, glyph_info *gi)
{
    struct monst *m;

    if (!ext_nmons || !isok(x, y) || u_at(x, y) || Hallucination
        || !glyph_is_monster(glyph) || !(m = m_at(x, y))
        || !ext_mtype(monsndx(m->data)))
        return;
    if (glyph_to_mon(glyph) != ext_glyph_mon(monsndx(m->data)))
        return;
    gi->gm.sym.color = m->data->mcolor; /* tty draws black as dark gray */
}

/* bhitm()'s kind, by what hit: "magic:<effect>" */
const char *
ext_magic_kind(int otyp)
{
    switch (otyp) {
    case WAN_STRIKING: case SPE_FORCE_BOLT: return "magic:striking";
    case WAN_SLOW_MONSTER: case SPE_SLOW_MONSTER: return "magic:slow";
    case WAN_SPEED_MONSTER: case SPE_HASTE_SELF: return "magic:speed";
    case WAN_UNDEAD_TURNING: case SPE_TURN_UNDEAD: return "magic:turn-undead";
    case WAN_POLYMORPH: case SPE_POLYMORPH: case POT_POLYMORPH:
        return "magic:polymorph";
    case WAN_CANCELLATION: case SPE_CANCELLATION: return "magic:cancellation";
    case WAN_TELEPORTATION: case SPE_TELEPORT_AWAY:
        return "magic:teleportation";
    case WAN_MAKE_INVISIBLE: return "magic:invisibility";
    case WAN_LOCKING: case SPE_WIZARD_LOCK: return "magic:locking";
    case WAN_PROBING: return "magic:probing";
    case WAN_OPENING: case SPE_KNOCK: return "magic:opening";
    case SPE_HEALING: case SPE_EXTRA_HEALING: return "magic:healing";
    case WAN_LIGHT: case SPE_LIGHT: return "magic:light";
    case WAN_SLEEP: case SPE_SLEEP: return "magic:sleep";
    case SPE_STONE_TO_FLESH: return "magic:stone-to-flesh";
    case SPE_DRAIN_LIFE: return "magic:drain-life";
    default: return "magic:wand";
    }
}

/* dobuzz() at buzzmonst: a listener's false lets the ray pass */
boolean
ext_ray_refused(struct monst *m, int type)
{
    static const char *const rays[] = {
        "magic:magic-missile", "magic:fire", "magic:cold", "magic:sleep",
        "magic:death", "magic:lightning", "magic:poison-gas", "magic:acid"
    };
    const char *kind = rays[(abs(type) % 10) % 8];

    if (type >= 0)
        return ext_hook_hero_attack(m, kind) == EXT_FALSE;
    return ext_hook_attack_monster(m, kind) == EXT_FALSE;
}

/* monster_action around dochug(): "before" at its top (EXT_FALSE: the
   listener ran the turn; EXT_TRUE: the monster died) ... */
static boolean action_after = FALSE;

int
ext_monster_before(struct monst *m)
{
    int r;

    action_after = FALSE;
    if (!ext_nmons || !ext_mtype(monsndx(m->data)) || !heard("monster_action"))
        return EXT_PASS;
    r = ext_hook_monster_action(m, "before");
    if (r == EXT_FALSE)
        return EXT_FALSE;
    if (DEADMONSTER(m))
        return EXT_TRUE;
    action_after = TRUE;
    return EXT_PASS;
}

/* ... and "after", once dochug() has returned, if it is still here */
void
ext_monster_after(struct monst *m)
{
    if (!action_after)
        return;
    action_after = FALSE;
    if (!DEADMONSTER(m) && !mon_offmap(m))
        (void) ext_hook_monster_action(m, "after");
}

/* The `?` help menu's license notices (API.md "notices"), after "The
   NetHack license." in dohelp().  One is shown as display_file() shows the
   license: its text goes to a file in the playground, which the pager reads
   line by line (a final '\n' ends the last line) and which is then gone. */
#define EXT_NOTICE_FILE "extnotice"

int
ext_notice_count(void)
{
    char *s;
    int n;

    if (!ext_loaded)
        return 0;
    s = js_ext_query("notices", 0, 0);
    n = atoi(s);

    free(s);
    return n;
}

/* the title of notice k, in buf (BUFSZ) */
char *
ext_notice_title(int k, char *buf)
{
    char *s = js_ext_query("notice_title", k, 0);

    Strcpy(buf, s);
    free(s);
    return buf;
}

void
ext_show_notice(int k)
{
    char *text = js_ext_query("notice", k, 0);
    FILE *f = fopen(EXT_NOTICE_FILE, "w");

    if (f) {
        fputs(text, f);
        fclose(f);
        display_file(EXT_NOTICE_FILE, TRUE);
        (void) remove(EXT_NOTICE_FILE);
    }
    free(text);
}
