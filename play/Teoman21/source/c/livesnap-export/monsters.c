/* ---- 6: monsters -------------------------------------------------------- */

static boolean
on_level_chain(struct monst *m)
{
    struct monst *x;

    for (x = fmon; x; x = x->nmon)
        if (x == m)
            return TRUE;
    return FALSE;
}

static const char *
speed_key(int s)
{
    return s == MSLOW ? "slowed" : s == MFAST ? "fast" : "normal";
}

/* MonsterAppearance from m_ap_type / mappearance / mcorpsenm */
static void
put_appearance(int ap_type, unsigned appearance, int corpsenm, boolean dknown)
{
    begin_map();
    switch (ap_type) {
    case M_AP_FURNITURE:
        field_str("kind", "map feature");
        field_str("value", table_entry(LSK_MAPSYM, LSK_MAPSYM_N, (int) appearance));
        if (appearance == S_altar)
            field_str("altarAlignment", alignment_key(Amask2align(corpsenm)));
        break;
    case M_AP_OBJECT:
        field_str("kind", "object");
        field_str("value", object_key((int) appearance));
        if (appearance == CORPSE || appearance == STATUE
            || appearance == FIGURINE || appearance == EGG
            || appearance == TIN) {
            key("objectSpecies");
            if (corpsenm != NON_PM)
                value_str(monster_key(corpsenm));
            else
                value_null();
        } else if (appearance == SLIME_MOLD) {
            key("fruit"), value_id("fruit", corpsenm);
        }
        break;
    case M_AP_MONSTER:
        field_str("kind", "monster");
        field_str("value", monster_key((int) appearance));
        break;
    default:
        field_str("kind", "self");
        field_null("value");
    }
    field_bool("descriptionKnown", dknown);
    end_map();
}

static void
put_monster_extra(struct monst *m)
{
    char parent[32];

    Sprintf(parent, "monster:%u", m->m_id);
    key("extra");
    begin_map();
    field_str("givenName", has_mgivenname(m) ? MGIVENNAME(m) : (char *) 0);
    key("pet");
    if (has_edog(m)) {
        struct edog *e = EDOG(m);

        begin_map();
        field_str("parentMonster", parent);
        field_int64("lastDropMove", e->droptime);
        field_int("lastDropDistance", e->dropdist);
        field_int("apport", e->apport);
        field_int64("lastWhistleMove", e->whistletime);
        field_int64("hungryAtMove", e->hungrytime);
        field_coord("previousGoal", e->ogoal.x, e->ogoal.y);
        field_int("abuse", e->abuse);
        field_int("revivals", e->revivals);
        field_int("maximumHpPenalty", e->mhpmax_penalty);
        field_bool("heroTriedToKill", e->killed_by_u);
        end_map();
    } else {
        value_null();
    }
    key("minion");
    if (has_emin(m)) {
        begin_map();
        field_str("parentMonster", parent);
        field_str("alignment", alignment_key(EMIN(m)->min_align));
        field_bool("renegade", EMIN(m)->renegade);
        end_map();
    } else {
        value_null();
    }
    key("priest");
    if (has_epri(m)) {
        struct epri *e = EPRI(m);

        begin_map();
        field_str("parentMonster", parent);
        field_str("shrineAlignment", alignment_key(e->shralign));
        key("shrineRoom"), value_id("room", e->shroom - ROOMOFFSET);
        field_coord("shrinePosition", e->shrpos.x, e->shrpos.y);
        key("shrineLevel"), value_level(&e->shrlevel);
        field_int("cheapskateCount", e->cheapskate_count);
        field_int64("lastIntoneMove", e->intone_time);
        field_int64("lastEnterMove", e->enter_time);
        field_int64("lastHostileMove", e->hostile_time);
        field_int64("lastPeacefulMove", e->peaceful_time);
        end_map();
    } else {
        value_null();
    }
    key("shopkeeper");
    if (has_eshk(m)) {
        struct eshk *e = ESHK(m);
        int i;

        begin_map();
        field_str("parentMonster", parent);
        field_int64("robbed", e->robbed);
        field_int64("credit", e->credit);
        field_int64("debit", e->debit);
        field_int64("loan", e->loan);
        field_str("shopType", table_entry(LSK_ROOMTYPE, LSK_ROOMTYPE_N, e->shoptype));
        key("shopRoom"), value_id("room", e->shoproom - ROOMOFFSET);
        field_bool("following", e->following);
        field_bool("surcharge", e->surcharge);
        field_bool("dismissKops", e->dismiss_kops);
        field_coord("homePosition", e->shk.x, e->shk.y);
        field_coord("doorPosition", e->shd.x, e->shd.y);
        key("shopLevel"), value_level(&e->shoplevel);
        key("bill");
        begin_list();
        for (i = 0; i < e->billct; i++) {
            begin_map();
            key("objectId"), value_id("object", e->bill[i].bo_id);
            field_bool("usedUp", e->bill[i].useup);
            field_int64("unitPrice", e->bill[i].price);
            field_int64("usedQuantity", e->bill[i].bquan);
            end_map();
        }
        end_list();
        field_bool("occupancyRecheckPending", e->bill_p == (struct bill_x *) -1000);
        field_int("breakSequence", e->break_seq);
        field_bool("sequenceWasPeaceful", e->seq_peaceful);
        field_int("visitCount", e->visitct);
        field_str("customerName", e->customer);
        field_str("shopkeeperName", e->shknam);
        end_map();
    } else {
        value_null();
    }
    key("vaultGuard");
    if (has_egd(m)) {
        struct egd *e = EGD(m);
        int i;

        begin_map();
        field_str("parentMonster", parent);
        field_int("restoreCursor", e->fcbeg);
        field_int("constructedLength", e->fcend);
        key("vaultRoom"), value_id("room", e->vroom);
        field_coord("goal", e->gdx, e->gdy);
        field_coord("previousPosition", e->ogx, e->ogy);
        key("homeLevel"), value_level(&e->gdlevel);
        field_int("warningCount", e->warncnt);
        field_int("dropGoldDemandCount", e->dropgoldcnt);
        field_bool("released", e->gddone);
        field_int64("witnessFlags", e->witness);
        key("fakeCorridor");
        begin_list();
        for (i = 0; i < e->fcend; i++) {
            begin_map();
            field_coord("position", e->fakecorr[i].fx, e->fakecorr[i].fy);
            key("state");
            put_terrain_flag_state(e->fakecorr[i].ftyp, e->fakecorr[i].flags);
            end_map();
        }
        end_list();
        end_map();
    } else {
        value_null();
    }
    key("bones");
    if (has_ebones(m)) {
        struct ebones *e = EBONES(m);

        begin_map();
        field_str("parentMonster", parent);
        field_str("role", table_entry(LSK_ROLE, LSK_ROLE_N, e->role));
        field_str("race", table_entry(LSK_RACE, LSK_RACE_N, e->race));
        key("oldAlignment");
        begin_map();
        field_str("type", alignment_key(e->oldalign.type));
        field_int("record", e->oldalign.record);
        field_int("abuse", e->oldalign.abuse);
        end_map();
        field_int("experienceLevelAtDeath", e->deathlevel);
        field_int("luck", e->luck);
        field_str("species", monster_key(e->mnum));
        field_bool("female", e->female);
        field_bool("demigod", e->demigod);
        field_bool("crowned", e->crowned);
        end_map();
    } else {
        value_null();
    }
    end_map();
}

static void
put_monster_record(struct monst *m, boolean nested)
{
    long st = m->mstate;
    const char *placement;
    boolean migr;
    int i;
    struct obj *o;

    /* a monster that died this move stays on fmon, detached, until
       dmonsfree(): a dead node awaiting cleanup is "deleted" (FIELDS.md 6).
       MON_ENDGAME_FREE is only transitState.endgameFree; "following" (on
       the mydogs list) never happens at a command boundary */
    if (DEADMONSTER(m) && !nested)
        placement = "deleted";
    else if (st & MON_DETACH)
        placement = "detached";
    else if ((st & MON_LIMBO) && (st & MON_MIGRATING))
        placement = "limbo";
    else if (st & MON_MIGRATING)
        placement = "migrating";
    else
        placement = "floor";
    migr = !strcmp(placement, "migrating") || !strcmp(placement, "limbo");

    begin_map();
    key("id"), value_id("monster", m->m_id);
    field_str("species", monster_key(m->data ? monsndx(m->data) : m->mnum));
    key("originalShapechangerSpecies");
    if (m->cham >= LOW_PM)
        value_str(monster_key(m->cham));
    else
        value_null();
    field_str("placement", placement);
    /* a floor monster's is its coordinate, even a guard parked at <0,0> */
    if (!strcmp(placement, "floor") || m->mx || m->my)
        field_coord("position", m->mx, m->my);
    else
        field_null("position");
    if (migr)
        field_coord("believedHeroPosition", 0, 0);
    else
        field_coord("believedHeroPosition", m->mux, m->muy);
    key("track");
    begin_list();
    if (!migr)
        for (i = 0; i < MTSZ; i++)
            value_coord(m->mtrack[i].x, m->mtrack[i].y);
    end_list();
    field_coord("goal", m->mgoal.x, m->mgoal.y);
    field_int("hitPoints", m->mhp);
    field_int("maximumHitPoints", m->mhpmax);
    field_int("level", m->m_lev);
    field_int("alignmentValue", m->malign);
    field_int("movement", m->movement);
    field_str("speed", speed_key(m->mspeed));
    field_str("intrinsicSpeed", speed_key(m->permspeed));
    field_int64("lastMove", m->mlstmv);
    field_int("specialCooldown", m->mspec_used);
    field_int("eatingTurns", m->meating);
    field_int("tameness", m->mtame);
    field_int("fleeTurns", m->mfleetim);
    field_int("blindTurns", m->mblinded);
    field_int("frozenTurns", m->mfrozen);
    field_int64("strategy", (unsigned long) m->mstrategy);
    field_int64("trapKnowledge", m->mtrapseen);
    key("transitState");
    begin_map();
    field_bool("bubbleMoving", st & MON_BUBBLEMOVE);
    field_bool("endgameFree", st & MON_ENDGAME_FREE);
    field_bool("endgameMigrating", st & MON_ENDGAME_MIGR);
    field_bool("obliterate", st & MON_OBLITERATE);
    field_bool("stillArriving", st & MON_STILL_ARRIVING);
    end_map();
    if (migr) {
        d_level to, from;

        to.dnum = m->mux, to.dlevel = m->muy;
        from.dnum = m->mtrack[2].x, from.dlevel = m->mtrack[2].y;
        key("destinationLevel"), value_level(&to);
        field_str("arrivalMode", table_entry(LSK_MIGR_ARRIVAL, LSK_MIGR_ARRIVAL_N,
                              m->mtrack[0].x));
        field_coord("preferredPosition", m->mtrack[1].x, m->mtrack[1].y);
        key("originLevel"), put_level_address(&from);
        field_bool("arrivingFromDeeperLevel", m->mtrack[0].y & 1);
        field_bool("originWasWizardTower", m->mtrack[0].y & 2);
    }
    field_bool("speciesLeftovers", m->migflags & MIGR_LEFTOVERS);
    field_int64("intrinsicResistances", m->mintrinsics);
    field_int64("extrinsicResistances", m->mextrinsics);
    field_int64("observedHeroResistances", m->seen_resistance);
    key("statuses");
    begin_map();
    field_bool("female", m->female);
    field_bool("invisible", m->minvis);
    field_bool("invisibilityBlocked", m->invis_blkd);
    field_bool("intrinsicallyInvisible", m->perminvis);
    field_bool("cancelled", m->mcan);
    field_bool("buried", m->mburied);
    field_bool("undetected", m->mundetected);
    field_bool("canSee", m->mcansee);
    field_bool("revived", m->mrevived);
    field_bool("cloned", m->mcloned);
    field_bool("vengeful", m->mavenge);
    field_bool("fleeing", m->mflee);
    field_bool("sleeping", m->msleeping);
    field_bool("stunned", m->mstun);
    field_bool("canMove", m->mcanmove);
    field_bool("confused", m->mconf);
    field_bool("peaceful", m->mpeaceful);
    field_bool("trapped", m->mtrapped);
    field_bool("leashed", m->mleashed);
    field_bool("shopkeeper", m->isshk);
    field_bool("minion", m->isminion);
    field_bool("vaultGuard", m->isgd);
    field_bool("priest", m->ispriest);
    field_bool("wizard", m->iswiz);
    field_bool("temporarilyLit", m->mtemplit);
    field_bool("everSeen", m->meverseen);
    field_bool("currentlySpotted", m->mspotted);
    field_bool("wandExperienced", m->mwandexp);
    field_bool("generatedWithLevel", m->mgenmklev);
    end_map();
    key("appearance");
    put_appearance(M_AP_TYPE(m), m->mappearance,
                   has_mcorpsenm(m) ? MCORPSENM(m) : NON_PM,
                   (m->m_ap_type & M_AP_F_DKNOWN) != 0);
    key("inventory");
    begin_list();
    for (o = m->minvent; o; o = o->nobj)
        value_id("object", o->o_id);
    end_list();
    key("wielded"), value_object_ref(m->mw);
    field_int64("wornMask", m->misc_worn_check & ~I_SPECIAL);
    field_bool("gearRecheckPending", m->misc_worn_check & I_SPECIAL);
    field_str("weaponPreference", table_entry(LSK_WEAPONCHECK, LSK_WEAPONCHECK_N,
                               m->weapon_check));
    key("wormState");
    begin_map();
    if (!m->wormno) {
        field_str("kind", "none");
    } else if (migr || !strcmp(placement, "detached")) {
        field_str("kind", "detached segments");
        field_int("segmentCount", m->wormno);
    } else {
        field_str("kind", "level worm");
        key("wormId"), value_id("worm", m->wormno);
    }
    end_map();
    put_monster_extra(m);
    key("extensions"), begin_map(), end_map();
    key("unmodeledState");
    begin_map();
    if (st & ~(MON_DETACH | MON_MIGRATING | MON_LIMBO
               | MON_ENDGAME_FREE | MON_ENDGAME_MIGR | MON_OBLITERATE
               | MON_BUBBLEMOVE | MON_STILL_ARRIVING))
        field_int("mstate", st);
    end_map();
    end_map();
}

/* a monster and its inventory's objects (the latter into `objects`) */
static void
put_monster_entry(struct monst *m)
{
    char b[32];

    Sprintf(b, "monster:%u", m->m_id);
    key(b);
    put_monster_record(m, FALSE);
}
