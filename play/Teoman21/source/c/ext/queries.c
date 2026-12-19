/* ---- 8. queries (synchronous; no time, no RNG) ------------------------- */

EMSCRIPTEN_KEEPALIVE int
ext_op_rn2(int n)
{
    return rn2(n);
}

EMSCRIPTEN_KEEPALIVE int
ext_op_display_rn2(int n)
{
    return rn2_on_display_rng(n);
}

/* the branch level id the hero is on, or "" */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_level(void)
{
    const char *id = ext_level_id(&u.uz);

    return id ? id : "";
}

EMSCRIPTEN_KEEPALIVE long
ext_op_moves(void)
{
    return svm.moves;
}

/* api.hero(oid?); oid 0 leaves out `carries` */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_hero(int oid)
{
    struct obj *o;
    const char *zone = 0, *lev = ext_level_id(&u.uz);
    boolean first = TRUE;

    if (In_endgame(&u.uz))
        zone = "endgame";
    else if (Is_sanctum(&u.uz))
        zone = "sanctum";
    else if (In_W_tower(u.ux, u.uy, &u.uz))
        zone = "wizard_tower";
    else if (In_sokoban(&u.uz) && !in_branch(&u.uz))
        zone = "sokoban";
    json_reset();
    json_emit("{");
    if (oid) {
        json_key("carries", TRUE), json_emit(carried_somewhere(gi.invent, oid)
                                    ? "true" : "false");
        first = FALSE;
    }
    json_key("x", first), json_int(u.ux);
    field_int("y", u.uy);
    field_bool("blind", Blind);
    field_bool("hallucinating", Hallucination);
    field_int("dex", ACURR(A_DEX));
    field_int("cha", ACURR(A_CHA));
    field_bool("female", flags.female);
    field_str("role", gu.urole.name.m);
    json_key("inventory", FALSE), json_emit("[");
    for (o = gi.invent; o; o = o->nobj) {
        if (o != gi.invent)
            json_emit(",");
        put_object(o);
        jlen--, jbuf[jlen] = 0; /* reopen the object for "lit" */
        field_bool("lit", o->lamplit);
        json_emit("}");
    }
    json_emit("]");
    field_bool("amulet", u.uhave.amulet);
    field_str("dungeon", svd.dungeons[u.uz.dnum].dname);
    field_str("level", lev);
    put_place("place", &u.uz);
    field_str("zone", zone);
    json_emit("}");
    return jbuf;
}

/* api.monsters(): every monster the hero can spot, fmon order */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_monsters(void)
{
    struct monst *m;
    boolean any = FALSE;

    json_reset();
    json_emit("[");
    for (m = fmon; m; m = m->nmon) {
        if (DEADMONSTER(m) || !canspotmon(m))
            continue;
        if (any)
            json_emit(",");
        put_monster(m);
        any = TRUE;
    }
    json_emit("]");
    return jbuf;
}

/* api.objects_at(x, y): floor objects, oldest placed first: the level's
   object list (fobj, newest first) read backwards, not the square's pile,
   whose order boulders and burial change */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_objects_at(int x, int y)
{
    struct obj *o, *pile[512];
    int n = 0;

    json_reset();
    json_emit("[");
    if (isok(x, y))
        for (o = fobj; o && n < 512; o = o->nobj)
            if (o->ox == x && o->oy == y)
                pile[n++] = o;
    while (n-- > 0) {
        put_object(pile[n]);
        if (n)
            json_emit(",");
    }
    json_emit("]");
    return jbuf;
}

EMSCRIPTEN_KEEPALIVE const char *
ext_op_monster_at(int x, int y)
{
    struct monst *m = isok(x, y) ? m_at(x, y) : 0;

    json_reset();
    if (m && !DEADMONSTER(m))
        put_monster(m);
    else
        json_emit("null");
    return jbuf;
}

/* api.map.getmap(x, y): nhl_getmap()'s record (nhlua.c) plus stairs' up */
EMSCRIPTEN_KEEPALIVE const char *
ext_op_getmap(int x, int y)
{
    struct rm *lev = &levl[x][y];
    char ch[2];
    stairway *sway;

    ch[0] = ext_typ2chr(lev->typ), ch[1] = 0;
    json_reset();
    json_emit("{");
    json_key("glyph", TRUE), json_int(lev->glyph);
    field_int("typ", lev->typ);
    field_str("typ_name", levltyp_to_name(lev->typ));
    field_str("mapchr", ch);
    field_int("seenv", lev->seenv);
    field_bool("horizontal", lev->horizontal);
    field_bool("lit", lev->lit);
    field_bool("waslit", lev->waslit);
    field_int("roomno", lev->roomno);
    field_bool("edge", lev->edge);
    field_bool("candig", lev->candig);
    field_bool("has_trap", t_at(x, y) != 0);
    json_key("flags", FALSE), json_emit("{");
    if (IS_DOOR(lev->typ)) {
        json_key("nodoor", TRUE), json_emit(lev->flags == D_NODOOR ? "true" : "false");
        field_bool("broken", lev->flags & D_BROKEN);
        field_bool("isopen", lev->flags & D_ISOPEN);
        field_bool("closed", lev->flags & D_CLOSED);
        field_bool("locked", lev->flags & D_LOCKED);
        field_bool("trapped", lev->flags & D_TRAPPED);
    } else if (IS_ALTAR(lev->typ)) {
        json_key("shrine", TRUE), json_emit((lev->flags & AM_SHRINE) ? "true" : "false");
    } else if (IS_THRONE(lev->typ)) {
        json_key("looted", TRUE), json_emit((lev->flags & T_LOOTED) ? "true" : "false");
    } else if (lev->typ == TREE) {
        json_key("looted", TRUE), json_emit((lev->flags & TREE_LOOTED) ? "true" : "false");
        field_bool("swarm", lev->flags & TREE_SWARM);
    } else if (IS_FOUNTAIN(lev->typ)) {
        json_key("looted", TRUE), json_emit((lev->flags & F_LOOTED) ? "true" : "false");
        field_bool("warned", lev->flags & F_WARNED);
    } else if (IS_SINK(lev->typ)) {
        json_key("pudding", TRUE), json_emit((lev->flags & S_LPUDDING) ? "true" : "false");
        field_bool("dishwasher", lev->flags & S_LDWASHER);
        field_bool("ring", lev->flags & S_LRING);
    } else if ((lev->typ == STAIRS || lev->typ == LADDER)
               && (sway = stairway_at(x, y)) != 0) {
        json_key("up", TRUE), json_emit(sway->up ? "true" : "false");
    }
    json_emit("}}");
    return jbuf;
}

EMSCRIPTEN_KEEPALIVE int
ext_op_is_lit(int x, int y)
{
    return levl[x][y].lit || templit(x, y);
}

EMSCRIPTEN_KEEPALIVE int
ext_op_can_see(int x, int y)
{
    if (gv.vision_full_recalc)
        vision_recalc(0);
    return !Blind && cansee(x, y);
}
