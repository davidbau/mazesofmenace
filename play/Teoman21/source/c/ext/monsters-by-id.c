/* ---- 11. monsters by id --------------------------------------------- */

/* a live monster on this level by m_id */
static struct monst *
monster_by_id(unsigned mid)
{
    struct monst *m;

    for (m = fmon; m; m = m->nmon)
        if (!DEADMONSTER(m) && m->m_id == mid)
            return m;
    return 0;
}

/* ... and one of the module types */
static struct monst *
module_monster(unsigned mid)
{
    struct monst *m = monster_by_id(mid);

    return (m && ext_mtype(monsndx(m->data))) ? m : 0;
}

/* api.monster.current(mid): the view plus hit points */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_monster_current(int mid)
{
    struct monst *m = module_monster(mid);

    json_reset();
    if (!m) {
        json_emit("null");
        return jbuf;
    }
    put_monster(m);
    jlen--, jbuf[jlen] = 0;
    field_int("hp", m->mhp);
    field_int("max_hp", m->mhpmax);
    json_emit("}");
    return jbuf;
}
