/* ---- 12.1: command context ---------------------------------------------- */


static void
put_command_context(void)
{
    struct context_info *c = &svc.context;
    struct livesnap_statics *st = livesnap_statics();
    struct _cmd_queue *q;
    char b[8];

    key("commandContext");
    begin_map();
    field_int("wizardCount", c->no_of_wizards);
    field_str("runMode", valkey(LSK_RUN, c->run));
    key("startingPet");
    if (c->startingpet_mid)
        value_id("monster", c->startingpet_mid);
    else
        value_null();
    key("startingPetSpecies");
    if (c->startingpet_typ != NON_PM && c->startingpet_mid)
        value_str(monster_key(c->startingpet_typ));
    else
        value_null();
    key("currentFruit");
    if (c->current_fruit)
        value_id("fruit", c->current_fruit);
    else
        value_null();
    field_int("mysteriousForceCounter", c->mysteryforce);
    field_int("randomizedEscapeIntroducer", c->rndencode);
    field_int("warningLevel", c->warnlevel);
    field_int64("nextAttributeCheckMove", c->next_attrib_check);
    field_int64("nextClairvoyanceMove", c->seer_turn);
    field_int64("lastSnickersneeMove", c->snickersnee_turn);
    field_int64("lastStethoscopeMove", c->stethoscope_seq);
    field_int("makeObjectTrapWarningCount", st->mkobj_trap_warnings);
    field_bool("travel", c->travel);
    field_bool("firstTravelStep", c->travel1);
    field_bool("forceFight", c->forcefight);
    field_bool("suppressPickup", c->nopick);
    field_bool("madeAmulet", c->made_amulet);
    field_bool("monstersMoving", c->mon_moving);
    field_bool("heroMovesThisCycle", TRUE);
    field_bool("movementInProgress", c->mv);
    field_bool("objectBypassesPresent", c->bypasses);
    field_bool("doorOpenedThisMonsterTurn", c->door_opened);
    field_bool("resumeWish", c->resume_wish);
    field_int64("tipsShown", c->tips);
    field_str("jingle", c->jingle);
    key("digging");
    begin_map();
    field_int("effort", c->digging.effort);
    key("level");
    if (c->digging.level.dlevel > 0)
        value_level(&c->digging.level);
    else
        value_null();
    field_coord("position", c->digging.pos.x, c->digging.pos.y);
    field_int64("lastDigMove", c->digging.lastdigtime);
    field_bool("down", c->digging.down);
    field_bool("chewing", c->digging.chew);
    field_bool("warned", c->digging.warned);
    field_bool("quiet", c->digging.quiet);
    end_map();
    put_lock_attempt();
    key("tin");
    begin_map();
    key("object"), value_object_ref(c->tin.tin);
    field_int("usedTurns", c->tin.usedtime);
    field_int("requiredTurns", c->tin.reqtime);
    end_map();
    key("spellbook");
    begin_map();
    key("object"), value_object_ref(c->spbook.book);
    field_int("remainingDelay", c->spbook.delay);
    end_map();
    key("takeoff");
    begin_map();
    field_int64("remainingMask", c->takeoff.mask);
    field_int64("currentMask", c->takeoff.what);
    field_int("remainingDelay", c->takeoff.delay);
    field_bool("cancelledPuttingOn", c->takeoff.cancelled_don);
    field_str("verb", c->takeoff.disrobing);
    end_map();
    key("meal");
    begin_map();
    key("object"), value_object_ref(c->victual.piece);
    field_int("usedTurns", c->victual.usedtime);
    field_int("requiredTurns", c->victual.reqtime);
    field_int("nutritionPerTurnCode", c->victual.nmod);
    field_bool("couldChoke", c->victual.canchoke);
    field_bool("fullWarningGiven", c->victual.fullwarn);
    field_bool("eating", c->victual.eating);
    field_bool("resetAtTurnEnd", c->victual.doreset);
    end_map();
    key("engraving");
    begin_map();
    field_str("text", c->engraving.text);
    field_int("nextCharacterIndex", c->engraving.nextc
                                 ? (int) (c->engraving.nextc - c->engraving.text)
                                 : 0);
    /* a finger is no object (engrave.c's &hands_obj) */
    key("stylus"), value_object_ref(c->engraving.stylus == &hands_obj
                                ? (struct obj *) 0 : c->engraving.stylus);
    field_str("type", engraving_types[c->engraving.type <= 6 ? c->engraving.type : 0][0]
                   ? engraving_types[c->engraving.type] : "none");
    field_coord("position", c->engraving.pos.x, c->engraving.pos.y);
    field_int("actionCount", c->engraving.actionct);
    end_map();
    key("warningTarget");
    begin_map();
    put_trait_set("objectTraits", c->warntype.obj);
    put_trait_set("polymorphedTraits", c->warntype.polyd);
    key("species");
    if (c->warntype.species)
        value_str(monster_key(monsndx(c->warntype.species)));
    else
        value_null();
    end_map();
    key("polearm");
    begin_map();
    key("lastTarget"), value_monster_ref(c->polearm.hitmon);
    end_map();
    key("splitObjects");
    begin_map();
    key("parent");
    if (c->objsplit.parent_oid)
        value_id("object", c->objsplit.parent_oid);
    else
        value_null();
    key("child");
    if (c->objsplit.child_oid)
        value_id("object", c->objsplit.child_oid);
    else
        value_null();
    end_map();
    key("tribute");
    begin_map();
    field_bool("enabled", c->tribute.enabled);
    field_bool("bookStocked", c->tribute.bookstock);
    field_bool("deathNoticed", c->tribute.Deathnotice);
    end_map();
    key("novel");
    begin_map();
    key("object");
    if (c->novel.id)
        value_id("object", c->novel.id);
    else
        value_null();
    field_int("passageCount", c->novel.count);
    key("passageIndices");
    begin_list();
    {
        int i;

        for (i = 0; i < c->novel.count && i < 30; i++)
            value_int(c->novel.pasg[i]);
    }
    end_list();
    end_map();
    key("achievementTracking");
    begin_map();
    put_prize("minesPrize", c->achieveo.mines_prize_oid,
              c->achieveo.mines_prize_otyp);
    put_prize("sokobanPrize", c->achieveo.soko_prize_oid,
              c->achieveo.soko_prize_otyp);
    put_prize("castlePrize", c->achieveo.castle_prize_old,
              c->achieveo.castle_prize_otyp);
    field_bool("minetownReached", c->achieveo.minetn_reached);
    end_map();
    key("lifeLists");
    begin_map();
    field_int64("seenUpClose", c->lifelist.total_seen_upclose);
    field_int64("photographed", c->lifelist.total_photographed);
    end_map();
    key("repeatCommand");
    begin_list();
    for (q = gc.command_queue[CQ_REPEAT]; q; q = q->next) {
        begin_map();
        switch (q->typ) {
        case CMDQ_KEY:
            field_str("kind", "key");
            b[0] = q->key, b[1] = 0;
            field_str("character", b);
            break;
        case CMDQ_EXTCMD:
            field_str("kind", "command");
            field_str("command", q->ec_entry ? q->ec_entry->ef_txt : "");
            break;
        case CMDQ_DIR:
            field_str("kind", "direction");
            key("direction");
            begin_map();
            field_int("dx", q->dirx), field_int("dy", q->diry), field_int("dz", q->dirz);
            end_map();
            break;
        case CMDQ_USER_INPUT:
            field_str("kind", "user input");
            break;
        case CMDQ_INT:
            field_str("kind", "integer");
            field_int("value", q->intval);
            break;
        }
        end_map();
    }
    end_list();
    key("lastPushedBoulder");
    if (st->last_boulder_oid)
        value_id("object", st->last_boulder_oid);
    else
        value_null();
    field_int64("lastBoulderPushMessageMove", st->last_boulder_move);
    field_int64("lastMonsterCombatNoiseMove", st->noise_move);
    field_bool("lastMonsterCombatNoiseWasFar", st->noise_far);
    field_int64("lastWarningWailMove", st->wail_move);
    field_int64("lastShopkeeperFollowMessageMove", st->shk_follow_move);
    field_coord("lastHitPosition", gb.bhitpos.x, gb.bhitpos.y);
    field_bool("lastMonsterCorpseDestroyed", gd.disintegested);
    key("savedMealHungerCategory");
    if (st->saved_hunger_category >= 0)
        value_str(hunger_key(st->saved_hunger_category));
    else
        value_null();
    field_int64("lastShopkeeperPickComplaintMove", st->pick_complaint_move);
    field_bool("deferredDecorPending", st->deferred_decor);
    /* align_shift()'s cache, read only in the move it was made (FIELDS.md
       12.1: a cache from an earlier move is written as move 0, no level) */
    if (livesnap_align_oldmoves == svm.moves) {
        field_int64("monsterAlignmentCacheMove", livesnap_align_oldmoves);
        key("monsterAlignmentCacheSpecialLevel");
        value_level(livesnap_align_lev ? &livesnap_align_lev->dlevel : (d_level *) 0);
    } else {
        field_int64("monsterAlignmentCacheMove", 0);
        field_null("monsterAlignmentCacheSpecialLevel");
    }
    field_str("lastReportedBurden", table_entry(LSK_BURDEN, LSK_BURDEN_N, go.oldcap));
    field_int("inventoryLetterCursor", gl.lastinvnr);
    key("rememberedTravelTarget");
    if (iflags.travelcc.x > 0)
        value_coord(iflags.travelcc.x, iflags.travelcc.y);
    else
        value_null();
    field_int("unsafeWaitWarningCount", st->unsafe_wait_count);
    field_int("unsafeSearchWarningCount", st->unsafe_search_count);
    key("extensions"), begin_map(), end_map();
    end_map();
}
