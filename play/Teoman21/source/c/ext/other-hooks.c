/* ---- 19. the other hooks (API.md section 3) ---------------------------- */

/* door_message.  A door site wraps NetHack's own call that prints the line
   in DOOR_MSG(x, y, action, command, call) (ext.h), which marks the next
   line; vpline() hands that line, exactly as it would print it, to
   ext_door_line(), and prints the first non-empty line a listener returns
   in its place.  A line NetHack does not print reaches no listener. */
static struct {
    coordxy x, y;
    const char *action, *command; /* action 0: no line is marked */
} door_mark;

void
ext_door_mark(coordxy x, coordxy y, const char *action, const char *command)
{
    door_mark.x = x, door_mark.y = y;
    door_mark.action = action, door_mark.command = command;
}

const char *
ext_door_line(const char *line, char *buf)
{
    const char *action = door_mark.action;
    char *text;

    if (!action)
        return line;
    door_mark.action = 0; /* one line per mark */
    if (!heard("door_message"))
        return line;
    json_reset();
    json_emit("{");
    json_key("x", TRUE), json_int(door_mark.x);
    field_int("y", door_mark.y);
    put_level_name();
    field_str("action", action);
    field_str("command", door_mark.command);
    field_str("message", line);
    json_emit("}");
    if (dispatch("door_message") != EXT_STRING)
        return line;
    text = js_ext_query("text", 0, 0);
    (void) strncpy(buf, text, BUFSZ - 1);
    buf[BUFSZ - 1] = '\0';
    free(text);
    return buf;
}

/* { ...MonsterView, <key>: <value> } */
static int
monster_event(const char *event, struct monst *m, const char *key,
              const char *svalue, long ivalue)
{
    if (!heard(event))
        return EXT_PASS;
    json_reset();
    put_monster(m);
    if (key) {
        jlen--, jbuf[jlen] = 0;
        if (svalue)
            field_str(key, svalue);
        else
            field_int(key, ivalue);
        json_emit("}");
    }
    return dispatch(event);
}

/* attack_monster: asked only for a module monster */
int
ext_hook_attack_monster(struct monst *m, const char *kind)
{
    if (!m || !ext_mtype(monsndx(m->data)))
        return EXT_PASS;
    return monster_event("attack_monster", m, "kind", kind, 0);
}

/* hero_attack_monster: attack_monster first (for a module monster) */
int
ext_hook_hero_attack(struct monst *m, const char *kind)
{
    if (ext_hook_attack_monster(m, kind) == EXT_FALSE)
        return EXT_FALSE;
    return monster_event("hero_attack_monster", m, "kind", kind, 0);
}

int
ext_hook_monster_lifesave(struct monst *m)
{
    return monster_event("monster_lifesave", m, 0, 0, 0);
}

void
ext_hook_monster_killed(struct monst *m, const char *how)
{
    (void) monster_event("monster_killed", m, "how", how, 0);
}

int
ext_hook_chat(struct monst *m)
{
    return monster_event("chat", m, 0, 0, 0);
}

/* monster_action, for module monsters: phase "before" or "after" */
int
ext_hook_monster_action(struct monst *m, const char *phase)
{
    if (!ext_mtype(monsndx(m->data)))
        return EXT_PASS;
    return monster_event("monster_action", m, "phase", phase, 0);
}

int
ext_hook_monster_attack_hero(struct monst *m, int slot)
{
    if (!ext_mtype(monsndx(m->data)))
        return EXT_PASS;
    return monster_event("monster_attack_hero", m, "slot", 0, slot);
}

/* object_used: how is apply, dip, invoke, read, loot or broken */
int
ext_hook_object_used(struct obj *o, const char *how)
{
    if (!heard("object_used"))
        return EXT_PASS;
    json_reset();
    put_object(o);
    jlen--, jbuf[jlen] = 0;
    field_str("how", how);
    json_emit("}");
    return dispatch("object_used");
}

boolean
ext_module_object(struct obj *o)
{
    return o && ext_otype(o->otyp) != 0;
}

boolean
ext_invokable(struct obj *o)
{
    struct ext_otype *t = o ? ext_otype(o->otyp) : 0;

    return t && t->invokable;
}

/* pick_lock: target "door" or "box" */
int
ext_hook_pick_lock(struct obj *tool, struct obj *box, coordxy x, coordxy y)
{
    if (!heard("pick_lock"))
        return EXT_PASS;
    json_reset();
    json_emit("{");
    json_key("tool", TRUE);
    if (tool)
        put_object(tool);
    else
        json_emit("null");
    field_str("target", box ? "box" : "door");
    field_int("x", x);
    field_int("y", y);
    if (box) {
        json_key("object", FALSE);
        put_object(box);
    }
    json_emit("}");
    return dispatch("pick_lock");
}

/* pickup: the merged stack, with the number picked up */
void
ext_hook_pickup(struct obj *o, long count)
{
    if (!heard("pickup"))
        return;
    json_reset();
    put_object_n(o, count);
    (void) dispatch("pickup");
}
