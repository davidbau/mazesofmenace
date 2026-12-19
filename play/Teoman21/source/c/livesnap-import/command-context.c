/* ---- 12.1: command context ------------------------------------------------ */

/* the function statics a record carries (livesnap.c keeps them) */
extern long livesnap_ate_brains, livesnap_pickmovetime, livesnap_msgmv, livesnap_do_not_annoy;
extern unsigned livesnap_save_hs;
extern boolean livesnap_saved_hs, livesnap_clockwise, livesnap_whatdoes_once;
extern int livesnap_mvl_change;
extern void livesnap_wish_history_put(const char *);   /* zap.c */

static unsigned
oid_of(struct jv *v)
{
    return (unsigned) id_number(v);
}

static void
read_command_context(struct jv *c)
{
    struct context_info *x = &svc.context;
    struct jv *v;
    const char *s;
    int i;

    x->no_of_wizards = get_int(c, "wizardCount");
    x->run = (int) key_value(LSK_RUN, get_str(c, "runMode"), 0);
    x->startingpet_mid = oid_of(json_member(c, "startingPet"));
    x->startingpet_typ = json_member(c, "startingPetSpecies")->t == 's'
                             ? mndx_of(get_str(c, "startingPetSpecies")) : NON_PM;
    x->current_fruit = (int) id_number(json_member(c, "currentFruit"));
    x->mysteryforce = get_int(c, "mysteriousForceCounter");
    x->rndencode = get_int(c, "randomizedEscapeIntroducer");
    x->warnlevel = get_int(c, "warningLevel");
    x->next_attrib_check = get_long(c, "nextAttributeCheckMove");
    x->seer_turn = get_long(c, "nextClairvoyanceMove");
    x->snickersnee_turn = get_long(c, "lastSnickersneeMove");
    x->stethoscope_seq = get_long(c, "lastStethoscopeMove");
    gm.mkot_trap_warn_count = get_int(c, "makeObjectTrapWarningCount");
    x->travel = get_bool(c, "travel");
    x->travel1 = get_bool(c, "firstTravelStep");
    x->forcefight = get_bool(c, "forceFight");
    x->nopick = get_bool(c, "suppressPickup");
    x->made_amulet = get_bool(c, "madeAmulet");
    x->mon_moving = get_bool(c, "monstersMoving");
    x->mv = get_bool(c, "movementInProgress");
    x->bypasses = get_bool(c, "objectBypassesPresent");
    x->door_opened = get_bool(c, "doorOpenedThisMonsterTurn");
    x->resume_wish = get_bool(c, "resumeWish");
    x->tips = get_long(c, "tipsShown");
    Strcpy(x->jingle, (s = get_str(c, "jingle")) ? s : "");
    v = json_member(c, "digging");
    x->digging.effort = get_int(v, "effort");
    level_of(json_member(v, "level"), &x->digging.level);
    x->digging.pos.x = get_x(v, "position"), x->digging.pos.y = get_y(v, "position");
    x->digging.lastdigtime = get_long(v, "lastDigMove");
    x->digging.down = get_bool(v, "down");
    x->digging.chew = get_bool(v, "chewing");
    x->digging.warned = get_bool(v, "warned");
    x->digging.quiet = get_bool(v, "quiet");
    v = json_member(c, "lockAttempt");
    (void) memset(&gx.xlock, 0, sizeof gx.xlock);
    if (v->t == 'o') {
        struct jv *m = json_member(v, "method");

        gx.xlock.usedtime = get_int(v, "usedTurns");
        gx.xlock.chance = get_int(v, "successChance");
        gx.xlock.magic_key = get_bool(v, "magicKey");
        s = get_str(m, get_str(m, "force") ? "force" : "tool");
        gx.xlock.picktyp = !s ? 0 : !strcmp(s, "skeleton key") ? SKELETON_KEY
                           : !strcmp(s, "lock pick") ? LOCK_PICK
                           : !strcmp(s, "credit card") ? CREDIT_CARD
                           : !strcmp(s, "blade") ? 1 : 0;
        gx.xlock.box = OBJ_BY_ID(id_number(json_member(v, "box")));
        if (json_member(v, "door")->t == 'a')
            gx.xlock.door = &levl[get_x(v, "door")][get_y(v, "door")];
    }
    v = json_member(c, "tin");
    x->tin.tin = OBJ_BY_ID(id_number(json_member(v, "object")));
    x->tin.usedtime = get_int(v, "usedTurns");
    x->tin.reqtime = get_int(v, "requiredTurns");
    v = json_member(c, "spellbook");
    x->spbook.book = OBJ_BY_ID(id_number(json_member(v, "object")));
    x->spbook.delay = get_int(v, "remainingDelay");
    v = json_member(c, "takeoff");
    x->takeoff.mask = get_long(v, "remainingMask");
    x->takeoff.what = get_long(v, "currentMask");
    x->takeoff.delay = get_int(v, "remainingDelay");
    x->takeoff.cancelled_don = get_bool(v, "cancelledPuttingOn");
    Strcpy(x->takeoff.disrobing, (s = get_str(v, "verb")) ? s : "");
    v = json_member(c, "meal");
    x->victual.piece = OBJ_BY_ID(id_number(json_member(v, "object")));
    x->victual.usedtime = get_int(v, "usedTurns");
    x->victual.reqtime = get_int(v, "requiredTurns");
    x->victual.nmod = get_int(v, "nutritionPerTurnCode");
    x->victual.canchoke = get_bool(v, "couldChoke");
    x->victual.fullwarn = get_bool(v, "fullWarningGiven");
    x->victual.eating = get_bool(v, "eating");
    x->victual.doreset = get_bool(v, "resetAtTurnEnd");
    v = json_member(c, "engraving");
    Strcpy(x->engraving.text, (s = get_str(v, "text")) ? s : "");
    i = get_int(v, "nextCharacterIndex");
    x->engraving.nextc = i ? x->engraving.text + i : (char *) 0;
    x->engraving.stylus = OBJ_BY_ID(id_number(json_member(v, "stylus")));
    if (!x->engraving.stylus && *x->engraving.text)
        x->engraving.stylus = &hands_obj;   /* engraving with a finger */
    {
        static const char *const types[] = { "", "dust", "engraving", "burn",
                                             "mark", "blood", "headstone" };

        i = key_index_in(types, SIZE(types), get_str(v, "type"));
        x->engraving.type = i < 0 ? 0 : i;
    }
    x->engraving.pos.x = get_x(v, "position"), x->engraving.pos.y = get_y(v, "position");
    x->engraving.actionct = get_int(v, "actionCount");
    v = json_member(c, "warningTarget");
    x->warntype.obj = x->warntype.polyd = 0;
    for (i = 0; i < jlen(json_member(v, "objectTraits")); i++)
        x->warntype.obj |= (unsigned long) key_value(LSK_MIGR_TRAIT,
                                                jstr(json_element(json_member(v, "objectTraits"), i)), 0);
    for (i = 0; i < jlen(json_member(v, "polymorphedTraits")); i++)
        x->warntype.polyd |= (unsigned long) key_value(LSK_MIGR_TRAIT,
                                       jstr(json_element(json_member(v, "polymorphedTraits"), i)), 0);
    x->warntype.speciesidx = json_member(v, "species")->t == 's'
                                 ? mndx_of(get_str(v, "species")) : NON_PM;
    x->warntype.species = ismnum(x->warntype.speciesidx)
                              ? &mons[x->warntype.speciesidx] : 0;
    x->polearm.hitmon = MON_BY_ID(id_number(json_member(json_member(c, "polearm"), "lastTarget")));
    v = json_member(c, "splitObjects");
    x->objsplit.parent_oid = oid_of(json_member(v, "parent"));
    x->objsplit.child_oid = oid_of(json_member(v, "child"));
    v = json_member(c, "tribute");
    x->tribute.enabled = get_bool(v, "enabled");
    x->tribute.bookstock = get_bool(v, "bookStocked");
    x->tribute.Deathnotice = get_bool(v, "deathNoticed");
    v = json_member(c, "novel");
    x->novel.id = oid_of(json_member(v, "object"));
    x->novel.count = get_int(v, "passageCount");
    for (i = 0; i < x->novel.count && i < 30; i++)
        x->novel.pasg[i] = (xint8) jnum(json_element(json_member(v, "passageIndices"), i));
    v = json_member(c, "achievementTracking");
    x->achieveo.mines_prize_oid = oid_of(json_member(v, "minesPrize"));
    x->achieveo.mines_prize_otyp = otyp_of(get_str(v, "minesPrizeType"));
    x->achieveo.soko_prize_oid = oid_of(json_member(v, "sokobanPrize"));
    x->achieveo.soko_prize_otyp = otyp_of(get_str(v, "sokobanPrizeType"));
    x->achieveo.castle_prize_old = oid_of(json_member(v, "castlePrize"));
    x->achieveo.castle_prize_otyp = otyp_of(get_str(v, "castlePrizeType"));
    x->achieveo.minetn_reached = get_bool(v, "minetownReached");
    v = json_member(c, "lifeLists");
    x->lifelist.total_seen_upclose = get_long(v, "seenUpClose");
    x->lifelist.total_photographed = get_long(v, "photographed");

    gb.bldrpush_oid = oid_of(json_member(c, "lastPushedBoulder"));
    gb.bldrpushtime = get_long(c, "lastBoulderPushMessageMove");
    gn.noisetime = get_long(c, "lastMonsterCombatNoiseMove");
    gf.far_noise = get_bool(c, "lastMonsterCombatNoiseWasFar");
    gw.wailmsg = get_long(c, "lastWarningWailMove");
    gf.followmsg = get_long(c, "lastShopkeeperFollowMessageMove");
    gb.bhitpos.x = get_x(c, "lastHitPosition"), gb.bhitpos.y = get_y(c, "lastHitPosition");
    gd.disintegested = get_bool(c, "lastMonsterCorpseDestroyed");
    livesnap_saved_hs = json_member(c, "savedMealHungerCategory")->t == 's';
    livesnap_save_hs = livesnap_saved_hs ? hunger_of(get_str(c, "savedMealHungerCategory")) : 0;
    livesnap_pickmovetime = get_long(c, "lastShopkeeperPickComplaintMove");
    iflags.defer_decor = get_bool(c, "deferredDecorPending");
    go.oldcap = key_index(LSK_BURDEN, get_str(c, "lastReportedBurden"));
    if (go.oldcap < 0)
        go.oldcap = 0;
    gl.lastinvnr = get_int(c, "inventoryLetterCursor");
    if (json_member(c, "rememberedTravelTarget")->t == 'a') {
        iflags.travelcc.x = get_x(c, "rememberedTravelTarget");
        iflags.travelcc.y = get_y(c, "rememberedTravelTarget");
    }
    gd.did_nothing_flag = get_int(c, "unsafeWaitWarningCount");
    ga.already_found_flag = get_int(c, "unsafeSearchWarningCount");

    /* align_shift()'s monster weighting cache (makemon.c) */
    {
        extern long livesnap_align_oldmoves;
        extern s_level *livesnap_align_lev;
        d_level lev;

        livesnap_align_oldmoves = get_long(c, "monsterAlignmentCacheMove");
        level_of(json_member(c, "monsterAlignmentCacheSpecialLevel"), &lev);
        livesnap_align_lev = lev.dlevel ? Is_special(&lev) : (s_level *) 0;
    }

    /* the command a repeat (^A) replays */
    cmdq_clear(CQ_REPEAT);
    v = json_member(c, "repeatCommand");
    for (i = 0; i < jlen(v); i++) {
        struct jv *q = json_element(v, i);
        const char *k = get_str(q, "kind");

        if (!k)
            continue;
        if (!strcmp(k, "key")) {
            cmdq_add_key(CQ_REPEAT, (s = get_str(q, "character")) ? *s : 0);
        } else if (!strcmp(k, "command")) {
            const struct ext_func_tab *ec;

            for (ec = extcmdlist; ec->ef_txt; ec++)
                if ((s = get_str(q, "command")) && !strcmp(ec->ef_txt, s)) {
                    cmdq_add_ec(CQ_REPEAT, ec->ef_funct);
                    break;
                }
        } else if (!strcmp(k, "direction")) {
            struct jv *d = json_member(q, "direction");

            cmdq_add_dir(CQ_REPEAT, get_int(d, "dx"), get_int(d, "dy"), get_int(d, "dz"));
        } else if (!strcmp(k, "user input")) {
            cmdq_add_userinput(CQ_REPEAT);
        } else if (!strcmp(k, "integer")) {
            cmdq_add_int(CQ_REPEAT, get_int(q, "value"));
        }
    }
}
