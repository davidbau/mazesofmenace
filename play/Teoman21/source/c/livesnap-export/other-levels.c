/* ---- other levels: their documents as they were left ------------------- */

/* A level's document is written when the hero leaves it (goto_level(),
   before savelev()); its level file keeps it unchanged until he returns
   (livesnap.h). */
struct stored_level stored[MAXLINFO];

static char *
take_output(size_t from)
{
    char *s = dupstr(out + from);

    olen = from;
    out[olen] = 0;
    return s;
}

static void
put_room_order(void)
{
    int i;

    begin_list();
    for (i = 0; i < svn.nroom; i++)
        value_id("room", room_index(&svr.rooms[i]));
    for (i = 0; i < gn.nsubroom; i++)
        value_id("room", room_index(&gs.subrooms[i]));
    end_list();
}

extern boolean livesnap_timer_is_local(timer_element *);   /* timeout.c */

/* Keep the level in memory (u.uz) as its file will have it: its document,
   and the timers, light sources and bill objects savelev() takes into the
   file, which the global part lists (with references into the level). */
static void
capture_level(long moves)
{
    int l = ledger_no(&u.uz);
    struct stored_level *sl = &stored[l];
    timer_element *t;
    light_source *ls;
    struct obj *o;
    size_t start;

    if (l <= 0 || l >= MAXLINFO)
        return;
    free(sl->doc), free(sl->room_order), free(sl->timers), free(sl->timer_ids);
    free(sl->light_refs), free(sl->bills), free(sl->bill_ids);
    Sprintf(level_part, "level:%d", l);
    leaving = TRUE, level_moves = moves;
    start = olen;
    cur_part = level_part;
    jdepth = 0, need_comma[0] = 0, after_key = FALSE;
    put_level_document();
    sl->doc = take_output(start);
    need_comma[0] = 0;
    put_room_order();
    sl->room_order = take_output(start);
    cur_part = "global";
    need_comma[0] = 0;
    for (t = gt.timer_base; t; t = t->next)
        if (livesnap_timer_is_local(t))
            put_timer(t);
    sl->timers = take_output(start);
    need_comma[0] = 0;
    for (t = gt.timer_base; t; t = t->next)
        if (livesnap_timer_is_local(t))
            value_id("timer", (long) t->tid);
    sl->timer_ids = take_output(start);
    need_comma[0] = 0;
    for (ls = gl.light_base; ls; ls = ls->next)
        if (!strcmp(light_part(ls), level_part))
            put_light_ref(ls);
    sl->light_refs = take_output(start);
    need_comma[0] = 0;
    for (o = gb.billobjs; o; o = o->nobj)
        put_object_tree(o);
    sl->bills = take_output(start);
    need_comma[0] = 0;
    for (o = gb.billobjs; o; o = o->nobj)
        value_id("object", o->o_id);
    sl->bill_ids = take_output(start);
    sl->ledger = l;
    leaving = FALSE;
}

/* livesnap-import.c: an imported level, as its file will have it */
void
livesnap_capture_level(long moves)
{
    capture_level(moves);
}

/* goto_level(): keep the level being left, as savelev() will write it:
   without the dead monsters and deleted objects it purges first, and with
   its priests' temple-entry moves forgotten */
void
livesnap_leave_level(void)
{
    struct monst *m;

    if (iflags.purge_monsters)
        dmonsfree();
    if (go.objs_deleted)
        dobjsfree();
    for (m = fmon; m; m = m->nmon)
        if (m->ispriest)
            forget_temple_entry(m);
    capture_level(svm.moves);
}

/* savemon() writes a pet's drop and hunger moves relative to the current
   move, and save_regions() a gas cloud's time to live, so a level read back
   later has them that much later (a cloud's time runs out at 0, as
   rest_regions() stops it) */
void
livesnap_shift_level_times(long delta)
{
    struct monst *m;
    int i;

    for (m = fmon; m; m = m->nmon)
        if (has_edog(m)) {
            EDOG(m)->droptime += delta;
            EDOG(m)->hungrytime += delta;
        }
    for (i = 0; i < svn.n_regions; i++)
        if (gr.regions[i]->ttl >= 0)
            gr.regions[i]->ttl = max(gr.regions[i]->ttl - delta, 0L);
}

/* a stair's or trap's destination, absolute against level 'from' (as the
   save file's relative dlevel was made absolute), made absolute against
   level 'to' instead */
static void
rebase_level(d_level *dest, d_level *from, d_level *to)
{
    if (dest->dnum == from->dnum)
        dest->dlevel -= from->dlevel;
    if (dest->dnum == to->dnum)
        dest->dlevel += to->dlevel;
}

/* the stairs and traps of the level in memory, rebased */
static void
rebase_destinations(d_level *from, d_level *to)
{
    stairway *st;
    struct trap *t;

    for (st = gs.stairs; st; st = st->next)
        rebase_level(&st->tolev, from, to);
    for (t = gf.ftrap; t; t = t->ntrap)
        rebase_level(&t->dst, from, to);
}

/* restore.c: a level of a save file, as it is written to its own file.
   getlev read it while the hero stood elsewhere: its destinations are
   based on the hero's level and its shops have no resident. Both are
   right for this level during the capture and put back for savelev. */
void
livesnap_restored_level(xint8 ledger)
{
    d_level here = u.uz, there;
    struct monst *shk;

    there.dnum = ledger_to_dnum(ledger);
    there.dlevel = ledger_to_dlev(ledger);
    rebase_destinations(&here, &there);
    livesnap_shift_level_times(svo.omoves - svm.moves);
    u.uz = there;
    for (shk = fmon; shk; shk = shk->nmon)
        if (shk->isshk)
            set_residency(shk, FALSE);
    capture_level(svo.omoves);
    for (shk = fmon; shk; shk = shk->nmon)
        if (shk->isshk)
            set_residency(shk, TRUE);
    u.uz = here;
    livesnap_shift_level_times(svm.moves - svo.omoves);
    rebase_destinations(&there, &here);
}
