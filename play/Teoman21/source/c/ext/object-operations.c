/* ---- 15. operations on objects --------------------------------------- */

static int
artifact_by_id(const char *id)
{
    int i;

    for (i = 0; i < ext_narts; i++)
        if (!strcmp(ext_atypes[i].id, id))
            return i;
    return -1;
}


/* api.createObject; spe/quantity -1 and buc 2 leave them as made */
EMSCRIPTEN_KEEPALIVE int
ext_op_create_object(const char *id, const char *artifact, int quantity,
                     int spe, int buc, int x, int y, int at)
{
    int otyp = objtype_by_name(id), a = *artifact ? artifact_by_id(artifact) : -1;
    struct obj *o;

    json_reset();
    if (otyp < 0 || (*artifact && a < 0))
        return -1;
    o = mksobj(otyp, FALSE, FALSE);
    if (quantity > 0)
        o->quan = quantity;
    if (spe != -1000)
        o->spe = spe;
    set_buc(o, buc);
    if (a >= 0) {
        int artinum = ext_atypes[a].artinum;

        if (exist_artifact(otyp, artiname(artinum))
            && !ext_artifact_kept(artinum)) {
            obfree(o, (struct obj *) 0);
            json_emit("null");
            return 0;
        }
        o = oname(o, artiname(artinum), ONAME_LEVEL_DEF | ONAME_KNOW_ARTI);
        o->dknown = o->known = o->rknown = 1;
        discover_artifact(artinum);
        if (ext_atypes[a].identified) {
            boolean b = o->bknown;

            fully_identify_obj(o);
            o->bknown = b;
        }
    }
    o->owt = weight(o);
    if (at) {
        place_object(o, x, y);
        newsym(x, y);
    } else {
        o = hold_another_object(o, "Oops!  %s out of your grasp!",
                                The(aobjnam(o, "slip")), (const char *) 0);
    }
    if (o)
        put_object(o);
    else
        json_emit("null");
    return 0;
}

/* api.setLock: lock 0 locked, 1 unlocked, 2 broken; known -1 unchanged */
EMSCRIPTEN_KEEPALIVE int
ext_op_set_lock(int oid, int lock, int known)
{
    int where;
    struct obj *o = find_object(oid, &where, 0), *top;
    struct ext_otype *t = o ? ext_otype(o->otyp) : 0;

    if (!o || !t || !Is_box(o))
        return 0;
    o->olocked = (lock == 0);
    o->obroken = (lock == 2);
    if (known >= 0)
        o->lknown = known;
    top = outermost(o);
    if (top->where == OBJ_INVENT)
        update_inventory();
    else if (top->where == OBJ_FLOOR)
        newsym(top->ox, top->oy);
    return 1;
}

/* api.markPrize: the branch's prize, as des.object's achievement */
EMSCRIPTEN_KEEPALIVE int
ext_op_mark_prize(int oid)
{
    int where, i;
    struct obj *o = find_object(oid, &where, 0);

    if (!o || !replacement_branch.active || svc.context.achieveo.soko_prize_oid)
        return 0;
    for (i = 0; u.uachieved[i]; i++)
        if (u.uachieved[i] == ACH_SOKO_PRIZE)
            return 0;
    svc.context.achieveo.soko_prize_oid = o->o_id;
    svc.context.achieveo.soko_prize_otyp = o->otyp;
    o->nomerge = 1;
    return 1;
}


/* api.consume: one of the object, wherever the hero can reach it */
EMSCRIPTEN_KEEPALIVE int
ext_op_consume(int oid)
{
    int where;
    struct obj *o = find_object(oid, &where, 0), *box, *one;

    if (!o || (where != 1 && where != 2))
        return 0;
    if (o->where == OBJ_INVENT && (o->owornmask & ~(W_WEP | W_SWAPWEP
                                                   | W_QUIVER)))
        return 0; /* worn */
    if (o->oartifact && artifact_id(o->oartifact))
        ext_artifact_keep(o->oartifact);
    if (o->where == OBJ_INVENT) {
        useup(o);
    } else if (o->where == OBJ_FLOOR) {
        useupf(o, 1L);
    } else { /* inside a container, at any depth */
        box = o->ocontainer;
        one = (o->quan > 1L) ? splitobj(o, 1L) : o;
        obj_extract_self(one);
        obfree(one, (struct obj *) 0);
        if (reweigh_from(box)->where == OBJ_INVENT)
            update_inventory();
    }
    return 1;
}

/* api.moveObject: a floor stack to open ground */
EMSCRIPTEN_KEEPALIVE int
ext_op_move_object(int oid, int x, int y)
{
    struct obj *o;
    coordxy ox, oy;

    for (o = fobj; o; o = o->nobj)
        if (o->o_id == (unsigned) oid)
            break;
    if (!o || o->otyp == BOULDER || o == uball || o == uchain
        || !isok(x, y) || !ACCESSIBLE(levl[x][y].typ))
        return 0;
    ox = o->ox, oy = o->oy;
    obj_extract_self(o);
    place_object(o, x, y);
    newsym(ox, oy);
    newsym(x, y);
    return 1;
}

static boolean
level_place(const char *id, d_level *lev)
{
    int i = level_by_id(id), dnum, dlevel;

    if (i >= 0) {
        lev->dnum = sokoban_dnum;
        lev->dlevel = replacement_branch.nlevels - i;
        return TRUE;
    }
    if (sscanf(id, "dungeon:%d:%d", &dnum, &dlevel) == 2 && dnum >= 0
        && dnum < svn.n_dgns && dlevel >= 1
        && dlevel <= svd.dungeons[dnum].num_dunlevs) {
        lev->dnum = dnum, lev->dlevel = dlevel;
        return TRUE;
    }
    return FALSE;
}

/* api.sendObject: as a trap door ships it (MIGR_RANDOM | MIGR_NOBREAK) */
EMSCRIPTEN_KEEPALIVE int
ext_op_send_object(int oid, const char *levelid)
{
    int where;
    struct obj *o = find_object(oid, &where, 0), *top, *box;
    d_level lev;

    if (!level_place(levelid, &lev) || level_by_id(levelid) < 0)
        return -1;
    if (on_level(&lev, &u.uz) || !o || where != 2)
        return 0;
    top = outermost(o);
    box = (o->where == OBJ_CONTAINED) ? o->ocontainer : 0;
    obj_extract_self(o);
    if (box)
        (void) reweigh_from(box);
    newsym(top->ox, top->oy);
    add_to_migration(o);
    o->ox = lev.dnum;
    o->oy = lev.dlevel;
    o->owornmask = (long) (MIGR_RANDOM | MIGR_NOBREAK);
    return 1;
}
