/* ---- 6: monsters ------------------------------------------------------------ */

static int
speed_of(const char *s)
{
    return !s ? 0 : !strcmp(s, "slowed") ? MSLOW : !strcmp(s, "fast") ? MFAST
                                                                        : 0;
}

/* MonsterAppearance back to m_ap_type / mappearance / corpse species */
static void
read_appearance(struct jv *a, uchar *ap_type, unsigned *appearance,
                int *corpsenm)
{
    const char *kind = get_str(a, "kind"), *v = get_str(a, "value");

    *corpsenm = NON_PM;
    if (!kind || !strcmp(kind, "self")) {
        *ap_type = M_AP_NOTHING, *appearance = 0;
    } else if (!strcmp(kind, "map feature")) {
        *ap_type = M_AP_FURNITURE;
        *appearance = (unsigned) key_index(LSK_MAPSYM, v);
        if (*appearance == S_altar)
            *corpsenm = Align2amask(align_of(get_str(a, "altarAlignment")));
    } else if (!strcmp(kind, "object")) {
        *ap_type = M_AP_OBJECT;
        *appearance = (unsigned) otyp_of(v);
        if (json_member(a, "objectSpecies")->t == 's')
            *corpsenm = mndx_of(get_str(a, "objectSpecies"));
        else if (json_member(a, "fruit")->t == 's')
            *corpsenm = (int) id_number(json_member(a, "fruit"));
    } else if (!strcmp(kind, "monster")) {
        *ap_type = M_AP_MONSTER, *appearance = (unsigned) mndx_of(v);
    }
}

static int
room_slot(struct jv *v)
{
    return (int) id_number(v);
}

static void
read_monster_extra(struct monst *m, struct jv *x)
{
    struct jv *e;
    const char *s;
    int i;

    if ((s = get_str(x, "givenName")) != 0)
        new_mgivenname(m, (int) strlen(s) + 1), Strcpy(MGIVENNAME(m), s);
    if ((e = json_member(x, "pet"))->t == 'o') {
        struct edog *d;

        newedog(m);
        d = EDOG(m);
        d->droptime = get_long(e, "lastDropMove");
        d->dropdist = get_int(e, "lastDropDistance");
        d->apport = get_int(e, "apport");
        d->whistletime = get_long(e, "lastWhistleMove");
        d->hungrytime = get_long(e, "hungryAtMove");
        d->ogoal.x = get_x(e, "previousGoal"), d->ogoal.y = get_y(e, "previousGoal");
        d->abuse = get_int(e, "abuse");
        d->revivals = get_int(e, "revivals");
        d->mhpmax_penalty = get_int(e, "maximumHpPenalty");
        d->killed_by_u = get_bool(e, "heroTriedToKill");
    }
    if ((e = json_member(x, "minion"))->t == 'o') {
        newemin(m);
        EMIN(m)->min_align = align_of(get_str(e, "alignment"));
        EMIN(m)->renegade = get_bool(e, "renegade");
    }
    if ((e = json_member(x, "priest"))->t == 'o') {
        struct epri *p;

        newepri(m);
        p = EPRI(m);
        p->shralign = align_of(get_str(e, "shrineAlignment"));
        p->shroom = (schar) (room_slot(json_member(e, "shrineRoom")) + ROOMOFFSET);
        p->shrpos.x = get_x(e, "shrinePosition");
        p->shrpos.y = get_y(e, "shrinePosition");
        level_of(json_member(e, "shrineLevel"), &p->shrlevel);
        p->cheapskate_count = get_int(e, "cheapskateCount");
        p->intone_time = get_long(e, "lastIntoneMove");
        p->enter_time = get_long(e, "lastEnterMove");
        p->hostile_time = get_long(e, "lastHostileMove");
        p->peaceful_time = get_long(e, "lastPeacefulMove");
    }
    if ((e = json_member(x, "shopkeeper"))->t == 'o') {
        struct eshk *k;
        struct jv *bill = json_member(e, "bill");

        neweshk(m);
        k = ESHK(m);
        k->robbed = get_long(e, "robbed");
        k->credit = get_long(e, "credit");
        k->debit = get_long(e, "debit");
        k->loan = get_long(e, "loan");
        k->shoptype = key_index(LSK_ROOMTYPE, get_str(e, "shopType"));
        k->shoproom = (schar) (room_slot(json_member(e, "shopRoom")) + ROOMOFFSET);
        k->following = get_bool(e, "following");
        k->surcharge = get_bool(e, "surcharge");
        k->dismiss_kops = get_bool(e, "dismissKops");
        k->shk.x = get_x(e, "homePosition"), k->shk.y = get_y(e, "homePosition");
        k->shd.x = get_x(e, "doorPosition"), k->shd.y = get_y(e, "doorPosition");
        level_of(json_member(e, "shopLevel"), &k->shoplevel);
        k->billct = 0;
        for (i = 0; i < jlen(bill) && i < BILLSZ; i++) {
            struct jv *b = json_element(bill, i);

            k->bill[i].bo_id = (unsigned) id_number(json_member(b, "objectId"));
            k->bill[i].useup = get_bool(b, "usedUp");
            k->bill[i].price = get_long(b, "unitPrice");
            k->bill[i].bquan = get_long(b, "usedQuantity");
            k->billct++;
        }
        k->bill_p = get_bool(e, "occupancyRecheckPending")
                        ? (struct bill_x *) -1000 : &k->bill[0];
        k->break_seq = get_long(e, "breakSequence");
        k->seq_peaceful = get_bool(e, "sequenceWasPeaceful");
        k->visitct = get_int(e, "visitCount");
        Strcpy(k->customer, (s = get_str(e, "customerName")) ? s : "");
        Strcpy(k->shknam, (s = get_str(e, "shopkeeperName")) ? s : "");
    }
    if ((e = json_member(x, "vaultGuard"))->t == 'o') {
        struct egd *g;
        struct jv *fc = json_member(e, "fakeCorridor");

        newegd(m);
        g = EGD(m);
        g->fcbeg = get_int(e, "restoreCursor");
        g->fcend = get_int(e, "constructedLength");
        g->vroom = room_slot(json_member(e, "vaultRoom"));
        g->gdx = get_x(e, "goal"), g->gdy = get_y(e, "goal");
        g->ogx = get_x(e, "previousPosition"), g->ogy = get_y(e, "previousPosition");
        level_of(json_member(e, "homeLevel"), &g->gdlevel);
        g->warncnt = get_int(e, "warningCount");
        g->dropgoldcnt = get_int(e, "dropGoldDemandCount");
        g->gddone = get_bool(e, "released");
        g->witness = get_int(e, "witnessFlags");
        for (i = 0; i < jlen(fc) && i < FCSIZ; i++) {
            struct jv *f = json_element(fc, i);
            int fl;

            g->fakecorr[i].fx = get_x(f, "position");
            g->fakecorr[i].fy = get_y(f, "position");
            read_terrain_flag_state(json_member(f, "state"), &g->fakecorr[i].ftyp, &fl);
            g->fakecorr[i].flags = fl;
        }
    }
    if ((e = json_member(x, "bones"))->t == 'o') {
        struct ebones *b;

        newebones(m);
        b = EBONES(m);
        b->role = key_index(LSK_ROLE, get_str(e, "role"));
        b->race = key_index(LSK_RACE, get_str(e, "race"));
        b->oldalign.type = align_of(get_str(json_member(e, "oldAlignment"), "type"));
        b->oldalign.record = get_int(json_member(e, "oldAlignment"), "record");
        b->oldalign.abuse = get_int(json_member(e, "oldAlignment"), "abuse");
        b->deathlevel = get_int(e, "experienceLevelAtDeath");
        b->luck = get_int(e, "luck");
        b->mnum = mndx_of(get_str(e, "species"));
        b->female = get_bool(e, "female");
        b->demigod = get_bool(e, "demigod");
        b->crowned = get_bool(e, "crowned");
    }
}

/* A monster from its record, not yet anywhere (its inventory, weapon and
   place come later); a nested one (a corpse's) is kept out of the map. */
static struct monst *
read_monster(struct jv *r, boolean nested)
{
    struct monst *m = newmonst();
    struct jv *st = json_member(r, "statuses"), *ts = json_member(r, "transitState"),
              *trk = json_member(r, "track"), *w = json_member(r, "wormState");
    const char *pl = get_str(r, "placement"), *s;
    int mndx = mndx_of(get_str(r, "species")), i, corpsenm;
    uchar ap_type;
    unsigned appearance;

    *m = cg.zeromonst;
    if (mndx < LOW_PM)
        mndx = PM_GIANT_ANT;
    m->m_id = (unsigned) id_number(json_member(r, "id"));
    m->data = &mons[mndx];
    m->mnum = mndx;
    m->cham = (json_member(r, "originalShapechangerSpecies")->t == 's')
                  ? mndx_of(get_str(r, "originalShapechangerSpecies")) : NON_PM;
    if (!pl || !strcmp(pl, "floor") || !strcmp(pl, "following"))
        m->mstate = 0;
    else if (!strcmp(pl, "detached") || !strcmp(pl, "deleted"))
        m->mstate = MON_DETACH; /* as m_detach() leaves it */
    else if (!strcmp(pl, "limbo"))
        m->mstate = MON_LIMBO | MON_MIGRATING;
    else if (!strcmp(pl, "migrating"))
        m->mstate = MON_MIGRATING;
    if (get_bool(ts, "bubbleMoving")) m->mstate |= MON_BUBBLEMOVE;
    if (get_bool(ts, "endgameFree")) m->mstate |= MON_ENDGAME_FREE;
    if (get_bool(ts, "endgameMigrating")) m->mstate |= MON_ENDGAME_MIGR;
    if (get_bool(ts, "obliterate")) m->mstate |= MON_OBLITERATE;
    if (get_bool(ts, "stillArriving")) m->mstate |= MON_STILL_ARRIVING;
    /* when present it is the complete native word (FIELDS.md 6): a dead
       vault guard parked until its corridor is gone was never detached */
    if (json_member(json_member(r, "unmodeledState"), "mstate")->t == 'n')
        m->mstate = get_long(json_member(r, "unmodeledState"), "mstate");
    if (json_member(r, "position")->t == 'a')
        m->mx = get_x(r, "position"), m->my = get_y(r, "position");
    m->mux = get_x(r, "believedHeroPosition");
    m->muy = get_y(r, "believedHeroPosition");
    for (i = 0; i < MTSZ && i < jlen(trk); i++) {
        m->mtrack[i].x = (coordxy) jnum(json_element(json_element(trk, i), 0));
        m->mtrack[i].y = (coordxy) jnum(json_element(json_element(trk, i), 1));
    }
    m->mgoal.x = get_x(r, "goal"), m->mgoal.y = get_y(r, "goal");
    m->mhp = get_int(r, "hitPoints");
    m->mhpmax = get_int(r, "maximumHitPoints");
    m->m_lev = get_int(r, "level");
    m->malign = get_int(r, "alignmentValue");
    m->movement = get_int(r, "movement");
    m->mspeed = speed_of(get_str(r, "speed"));
    m->permspeed = speed_of(get_str(r, "intrinsicSpeed"));
    m->mlstmv = get_long(r, "lastMove");
    m->mspec_used = get_int(r, "specialCooldown");
    m->meating = get_int(r, "eatingTurns");
    m->mtame = get_int(r, "tameness");
    m->mfleetim = get_int(r, "fleeTurns");
    m->mblinded = get_int(r, "blindTurns");
    m->mfrozen = get_int(r, "frozenTurns");
    m->mstrategy = (unsigned long) jnum(json_member(r, "strategy"));
    m->mtrapseen = get_long(r, "trapKnowledge");
    if (m->mstate & MON_MIGRATING) {
        d_level to;
        struct jv *a = json_member(r, "originLevel");

        level_of(json_member(r, "destinationLevel"), &to);
        m->mux = to.dnum, m->muy = to.dlevel;
        m->mtrack[0].x = key_index(LSK_MIGR_ARRIVAL, get_str(r, "arrivalMode"));
        m->mtrack[0].y = (get_bool(r, "arrivingFromDeeperLevel") ? 1 : 0)
                         | (get_bool(r, "originWasWizardTower") ? 2 : 0);
        m->mtrack[1].x = get_x(r, "preferredPosition");
        m->mtrack[1].y = get_y(r, "preferredPosition");
        m->mtrack[2].x = ledger_to_dnum((xint16) get_int(a, "ledger"));
        m->mtrack[2].y = ledger_to_dlev((xint16) get_int(a, "ledger"));
    }
    if (get_bool(r, "speciesLeftovers"))
        m->migflags |= MIGR_LEFTOVERS;
    m->mintrinsics = (unsigned short) get_long(r, "intrinsicResistances");
    m->mextrinsics = (unsigned short) get_long(r, "extrinsicResistances");
    m->seen_resistance = (unsigned long) jnum(json_member(r, "observedHeroResistances"));
    m->female = get_bool(st, "female");
    m->minvis = get_bool(st, "invisible");
    m->invis_blkd = get_bool(st, "invisibilityBlocked");
    m->perminvis = get_bool(st, "intrinsicallyInvisible");
    m->mcan = get_bool(st, "cancelled");
    m->mburied = get_bool(st, "buried");
    m->mundetected = get_bool(st, "undetected");
    m->mcansee = get_bool(st, "canSee");
    m->mrevived = get_bool(st, "revived");
    m->mcloned = get_bool(st, "cloned");
    m->mavenge = get_bool(st, "vengeful");
    m->mflee = get_bool(st, "fleeing");
    m->msleeping = get_bool(st, "sleeping");
    m->mstun = get_bool(st, "stunned");
    m->mcanmove = get_bool(st, "canMove");
    m->mconf = get_bool(st, "confused");
    m->mpeaceful = get_bool(st, "peaceful");
    m->mtrapped = get_bool(st, "trapped");
    m->mleashed = get_bool(st, "leashed");
    m->isshk = get_bool(st, "shopkeeper");
    m->isminion = get_bool(st, "minion");
    m->isgd = get_bool(st, "vaultGuard");
    m->ispriest = get_bool(st, "priest");
    m->iswiz = get_bool(st, "wizard");
    m->mtemplit = get_bool(st, "temporarilyLit");
    m->meverseen = get_bool(st, "everSeen");
    m->mspotted = get_bool(st, "currentlySpotted");
    m->mwandexp = get_bool(st, "wandExperienced");
    m->mgenmklev = get_bool(st, "generatedWithLevel");
    read_appearance(json_member(r, "appearance"), &ap_type, &appearance, &corpsenm);
    m->m_ap_type = ap_type, m->mappearance = appearance;
    if (get_bool(json_member(r, "appearance"), "descriptionKnown"))
        m->m_ap_type |= M_AP_F_DKNOWN;
    if (corpsenm != NON_PM) {
        newmcorpsenm(m);
        MCORPSENM(m) = corpsenm;
    }
    m->misc_worn_check = get_long(r, "wornMask");
    if (get_bool(r, "gearRecheckPending"))
        m->misc_worn_check |= I_SPECIAL;
    m->weapon_check = key_index(LSK_WEAPONCHECK, get_str(r, "weaponPreference"));
    if ((s = get_str(w, "kind")) && !strcmp(s, "level worm"))
        m->wormno = (int) id_number(json_member(w, "wormId"));
    else if (s && !strcmp(s, "detached segments"))
        m->wormno = get_int(w, "segmentCount");
    read_monster_extra(m, json_member(r, "extra"));
    if (!nested)
        remember(&monmap, &nmons, &capmons, m->m_id, m);
    return m;
}
