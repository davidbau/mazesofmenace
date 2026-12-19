/* ---- 9. hooks --------------------------------------------------------- */

/* The events some listener waits for (js/extensions.js sets them). */
static const char *const event_names[] = {
    "cmd_before", "hero_step", "monster_lifesave", "hero_bump", "hero_kick",
    "hero_climb", "door_message", "attack_monster", "hero_attack_monster",
    "object_used", "pick_lock", "pickup", "monster_action",
    "monster_attack_hero", "monster_killed", "chat", "level_leave",
    "level_travel", "end_turn", 0
};
static unsigned long listening = 0;

EMSCRIPTEN_KEEPALIVE int
ext_listen(const char *event)
{
    int i;

    for (i = 0; event_names[i]; i++)
        if (!strcmp(event_names[i], event)) {
            listening |= 1UL << i;
            return 1;
        }
    return 0;
}

static boolean
heard(const char *event)
{
    int i;

    if (!listening)
        return FALSE;
    for (i = 0; event_names[i]; i++)
        if (!strcmp(event_names[i], event))
            return (listening & (1UL << i)) != 0;
    return FALSE;
}

/* the payload is the JSON just built */
static int
dispatch(const char *event)
{
    char *payload = dupstr(jbuf);
    int r = js_ext_event(event, payload);

    free(payload);
    return r;
}

static void
put_level_name(void)
{
    field_str("level", ext_level_id(&u.uz));
}

int
ext_hook_cmd_before(const char *command)
{
    if (!heard("cmd_before"))
        return EXT_PASS;
    json_reset();
    json_string(command);
    return dispatch("cmd_before");
}

/* hero_step, hero_bump, hero_kick: { from, to, level } */
int
ext_hook_move(const char *event, coordxy tx, coordxy ty)
{
    if (!heard(event))
        return EXT_PASS;
    json_reset();
    json_emit("{");
    put_xy("from", u.ux, u.uy, TRUE);
    put_xy("to", tx, ty, FALSE);
    put_level_name();
    json_emit("}");
    return dispatch(event);
}

int
ext_hook_hero_climb(void)
{
    if (!heard("hero_climb"))
        return EXT_PASS;
    json_reset();
    json_emit("{");
    put_xy("at", u.ux, u.uy, TRUE);
    put_level_name();
    json_emit("}");
    return dispatch("hero_climb");
}

void
ext_hook_level_leave(void)
{
    if (!heard("level_leave"))
        return;
    json_reset();
    json_emit("null");
    (void) dispatch("level_leave");
}

void
ext_hook_level_travel(d_level *from, boolean new_level)
{
    if (!heard("level_travel"))
        return;
    json_reset();
    json_emit("{\"from\":{");
    json_key("dnum", TRUE), json_int(from->dnum);
    field_int("dlevel", from->dlevel);
    json_emit("},\"to\":{");
    json_key("dnum", TRUE), json_int(u.uz.dnum);
    field_int("dlevel", u.uz.dlevel);
    field_int("x", u.ux);
    field_int("y", u.uy);
    json_emit("}");
    field_bool("new_level", new_level);
    json_emit("}");
    (void) dispatch("level_travel");
}

void
ext_hook_end_turn(void)
{
    if (!heard("end_turn"))
        return;
    json_reset();
    json_emit("{");
    json_key("timeSpent", TRUE), json_emit(svc.context.move ? "true" : "false");
    json_emit("}");
    (void) dispatch("end_turn");
    flush_screen(1);
}
