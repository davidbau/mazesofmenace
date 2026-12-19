/* ---- 17. api.monster.* ------------------------------------------------ */

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_name(int mid, const char *text)
{
    struct monst *m = module_monster(mid);

    if (!m || !*text)
        return 0;
    (void) christen_monst(m, text);
    newsym(m->mx, m->my);
    return 1;
}

/* peaceful: 1 true, 0 false, -1 not given */
EMSCRIPTEN_KEEPALIVE int
ext_op_monster_create(const char *id, int peaceful, int tame, int x, int y)
{
    int mndx = ext_monster_by_id(id);
    struct monst probe, *m;

    json_reset();
    json_emit("null");
    if (mndx < 0 || !isok(x, y))
        return -1;
    probe = cg.zeromonst;
    probe.data = &mons[mndx];
    if (!goodpos(x, y, &probe, GP_AVOID_MONPOS))
        return 0;
    m = makemon(&mons[mndx], x, y,
                NO_MINVENT | MM_NOMSG | (peaceful == 0 ? MM_ANGRY : 0));
    if (!m)
        return 0;
    if (peaceful == 1 && !tame) {
        m->mpeaceful = 1;
        set_malign(m);
    }
    if (tame && !tamedog(m, (struct obj *) 0, FALSE)) {
        mongone(m);
        return 0;
    }
    ext_last_mon = m;
    json_reset();
    put_monster(m);
    return 0;
}

/* one inventory item for the monster just made (api.monster.create) */
EMSCRIPTEN_KEEPALIVE int
ext_op_monster_give(int mid, const char *id, int quantity, int spe, int buc)
{
    struct monst *m = monster_by_id(mid);
    int otyp = objtype_by_name(id);
    struct obj *o;

    if (!m || otyp < 0)
        return 0;
    o = mksobj(otyp, FALSE, FALSE);
    if (quantity > 0)
        o->quan = quantity;
    if (spe != -1000)
        o->spe = spe;
    set_buc(o, buc);
    o->owt = weight(o);
    (void) mpickobj(m, o);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_remove(int mid, int drop)
{
    struct monst *m = module_monster(mid);

    if (!m)
        return 0;
    if (drop)
        relobj(m, 1, FALSE);
    mongone(m);
    return 1;
}

EMSCRIPTEN_KEEPALIVE const char *
ext_op_monster_inventory(int mid)
{
    struct monst *m = module_monster(mid);
    struct obj *o;

    json_reset();
    json_emit("[");
    if (m)
        for (o = m->minvent; o; o = o->nobj) {
            if (o != m->minvent)
                json_emit(",");
            put_object(o);
        }
    json_emit("]");
    return jbuf;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_stow(int mid, int oid, int coid)
{
    struct monst *m = module_monster(mid);
    struct obj *o, *box = 0, *item = 0;
    struct ext_otype *t;

    if (!m || oid == coid)
        return 0;
    for (o = m->minvent; o; o = o->nobj) {
        if (o->o_id == (unsigned) oid)
            item = o;
        if (o->o_id == (unsigned) coid)
            box = o;
    }
    if (!item || !box || !Is_container(box) || box->otyp == BAG_OF_TRICKS
        || item->owornmask
        || ((t = ext_otype(box->otyp)) != 0 && !t->holds))
        return 0;
    obj_extract_self(item);
    (void) add_to_container(box, item);
    box->owt = weight(box);
    newsym(m->mx, m->my);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_take(int mid, int oid)
{
    struct monst *m = module_monster(mid);
    int where;
    struct obj *o = m ? find_object(oid, &where, 0) : 0, *top, *box;

    if (!o || where == 3 || where == 4 || o->owornmask)
        return 0;
    if (o->where == OBJ_INVENT) {
        freeinv(o);
    } else {
        top = outermost(o);
        box = (o->where == OBJ_CONTAINED) ? o->ocontainer : 0;
        obj_extract_self(o);
        if (box && reweigh_from(box)->where == OBJ_INVENT)
            update_inventory();
        if (top->where == OBJ_FLOOR)
            newsym(top->ox, top->oy);
    }
    (void) mpickobj(m, o);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_anger(int mid)
{
    struct monst *m = module_monster(mid);

    if (!m || !m->mpeaceful || m->mtame)
        return 0;
    m->mpeaceful = 0;
    set_malign(m);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_flee(int mid, int turns)
{
    struct monst *m = module_monster(mid);

    if (!m)
        return 0;
    monflee(m, turns, TRUE, FALSE);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_monster_transfer(int mid, const char *levelid, int x, int y)
{
    struct monst *m;
    d_level lev;
    coord cc;

    if (!level_place(levelid, &lev))
        return -1;
    if (!isok(x, y))
        return 0;
    cc.x = x, cc.y = y;
    /* one already on its way: a new destination, arrival and square
       (migrate_to_level() keeps them in mux, muy and mtrack[]) */
    for (m = gm.migrating_mons; m; m = m->nmon)
        if (m->m_id == (unsigned) mid && ext_mtype(monsndx(m->data))) {
            m->mux = lev.dnum;
            m->muy = lev.dlevel;
            m->mtrack[0].x = MIGR_EXACT_XY;
            m->mtrack[1].x = x, m->mtrack[1].y = y;
            return 1;
        }
    if (!(m = module_monster(mid)))
        return 0;
    migrate_to_level(m, ledger_no(&lev), MIGR_EXACT_XY, &cc);
    return 1;
}
