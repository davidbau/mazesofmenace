/* ---- timers ---------------------------------------------------------------- */

/* The scheduled timers whose target is ready (an object made, or a spot on
   the level being built), appended in the queue's order; each is taken
   once.  A level's own timers go into its level file with it. */
static void
read_timers(struct jv *timers, struct jv *queue, boolean *taken,
            const char *level)
{
    timer_element **tail = &gt.timer_base;
    int i;

    while (*tail)
        tail = &(*tail)->next;
    for (i = 0; i < jlen(queue); i++) {
        struct jv *r = json_member(timers, jstr(json_element(queue, i)) ? jstr(json_element(queue, i)) : "");
        struct jv *t = json_member(r, "target");
        timer_element *te;
        anything arg;
        short kind;

        if (taken[i] || !r->t)
            continue;
        kind = (short) key_value(LSK_TIMERKIND, get_str(r, "kind"), TIMER_OBJECT);
        arg = cg.zeroany;
        if (kind == TIMER_OBJECT) {
            if (!(arg.a_obj = OBJ_BY_ID(id_number(t))))
                continue;
        } else {
            const char *at = get_str(t, "level");

            if (!at || !level || strcmp(at, level))
                continue;
            arg.a_long = ((long) get_x(t, "position") << 16) | get_y(t, "position");
        }
        te = (timer_element *) alloc(sizeof *te);
        (void) memset(te, 0, sizeof *te);
        te->tid = (unsigned long) id_number(json_member(r, "id"));
        te->timeout = get_long(r, "deadline");
        te->kind = kind;
        te->func_index = key_index(LSK_TIMER_ACTION, get_str(r, "action"));
        te->arg = arg;
        *tail = te, tail = &te->next;
        taken[i] = TRUE;
    }
}
