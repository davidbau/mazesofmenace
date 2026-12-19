/* ---- 5: the hero -------------------------------------------------------- */

static const char *const attr_names[] = { "strength", "intelligence",
                                          "wisdom", "dexterity",
                                          "constitution", "charisma" };

static void
put_attribute_set(const char *k, struct attribs *a)
{
    int i;

    key(k);
    begin_map();
    for (i = 0; i < A_MAX; i++)
        field_int(attr_names[i], a->a[i]);
    end_map();
}

static void
room_list(const char *k, const char *rooms)
{
    key(k);
    begin_list();
    for (; *rooms; rooms++)
        value_id("room", *rooms - ROOMOFFSET);
    end_list();
}

static void
put_hero_record(void)
{
    int i;
    struct obj *o;
    static const char *const trap_kinds[] = { "none", "bear trap", "pit",
                                              "web", "lava",
                                              "embedded in floor",
                                              "buried ball" }; /* TT_* */

    begin_map();
    field_coord("position", u.ux, u.uy);
    field_coord("previousPosition", u.ux0, u.uy0);
    key("direction");
    begin_map();
    field_int("dx", u.dx), field_int("dy", u.dy), field_int("dz", u.dz);
    end_map();
    if (svc.context.travel)
        field_coord("travelTarget", u.tx, u.ty);
    else
        field_null("travelTarget");
    key("level"), value_level(&u.uz);
    key("previousLevel"), value_level(&u.uz0);
    key("destinationLevel");
    if (u.utotype)
        value_level(&u.utolev);
    else
        value_null();
    key("destinationType");
    begin_map();
    field_str("mechanism", (u.utotype & UTOTYPE_PORTAL) ? "portal"
                    : (u.utotype & UTOTYPE_FALLING) ? "falling"
                    : (u.utotype & UTOTYPE_ATSTAIRS) ? "stairs" : "ordinary");
    field_bool("removePortal", u.utotype & UTOTYPE_RMPORTAL);
    field_bool("deferred", u.utotype & UTOTYPE_DEFERRED);
    end_map();
    key("cameFromLevel"), value_level(&u.ucamefrom);
    field_bool("moved", u.umoved);
    field_int("corridorTurnBias", u.last_str_turn);
    field_int("movementPoints", u.umovement);
    key("experience");
    begin_map();
    field_int("currentLevel", u.ulevel);
    field_int("highestRecoverableLevel", u.ulevelmax);
    field_int("highestLevelEver", u.ulevelpeak);
    field_int64("experiencePoints", u.uexp);
    field_int64("scoreExperience", u.urexp);
    key("levelHpGains");
    begin_list();
    for (i = 0; i < MAXULEV; i++)
        value_int(u.uhpinc[i]);
    end_list();
    key("levelEnergyGains");
    begin_list();
    for (i = 0; i < MAXULEV; i++)
        value_int(u.ueninc[i]);
    end_list();
    end_map();
    key("health");
    begin_map();
    field_int("current", u.uhp), field_int("maximum", u.uhpmax), field_int("peakMaximum", u.uhppeak);
    end_map();
    key("energy");
    begin_map();
    field_int("current", u.uen), field_int("maximum", u.uenmax), field_int("peakMaximum", u.uenpeak);
    end_map();
    key("polymorph");
    begin_map();
    field_str("baseSpecies", monster_key(u.umonster));
    field_str("currentSpecies", monster_key(u.umonnum));
    key("chameleonBaseSpecies");
    if (u.mcham >= LOW_PM)
        value_str(monster_key(u.mcham));
    else
        value_null();
    field_int("currentHp", u.mh);
    field_int("maximumHp", u.mhmax);
    field_int("remainingTurns", u.mtimedone);
    put_attribute_set("savedHumanCurrentAttributes", &u.macurr);
    put_attribute_set("savedHumanMaximumAttributes", &u.mamax);
    field_str("savedHumanGender", gender_key(u.mfemale));
    key("appearance");
    put_appearance(M_AP_TYPE(&gy.youmonst), gy.youmonst.mappearance,
                   NON_PM, (gy.youmonst.m_ap_type & M_AP_F_DKNOWN) != 0);
    end_map();
    key("attributes");
    begin_map();
    for (i = 0; i < A_MAX; i++) {
        key(attr_names[i]);
        begin_map();
        field_int("current", u.acurr.a[i]);
        field_int("maximum", u.amax.a[i]);
        field_int("bonus", u.abon.a[i]);
        field_int("exercise", u.aexe.a[i]);
        field_int("temporary", u.atemp.a[i]);
        field_int("temporaryTimeout", u.atime.a[i]);
        end_map();
    }
    end_map();
    key("properties");
    begin_map();
    for (i = 1; i <= LAST_PROP; i++) {
        key(table_entry(LSK_PROPERTY, LSK_PROPERTY_N, i));
        begin_map();
        field_int64("intrinsic", u.uprops[i].intrinsic);
        field_int64("extrinsic", u.uprops[i].extrinsic);
        field_int64("blocked", u.uprops[i].blocked);
        end_map();
    }
    end_map();
    key("visionRanges");
    begin_map();
    field_int("night", u.nv_range);
    field_int("xray", u.xray_range);
    field_int("unblindTelepathy", u.unblind_telepat_range);
    end_map();
    key("hunger");
    begin_map();
    field_int("nutrition", u.uhunger);
    field_str("category", hunger_key(u.uhs));
    end_map();
    key("alignment");
    begin_map();
    field_str("type", alignment_key(u.ualign.type));
    field_int("record", u.ualign.record);
    field_int("abuse", u.ualign.abuse);
    field_str("baseOriginal", alignment_key(u.ualignbase[A_ORIGINAL]));
    field_str("baseCurrent", alignment_key(u.ualignbase[A_CURRENT]));
    end_map();
    key("luck");
    begin_map();
    field_int("base", u.uluck), field_int("carriedBonus", u.moreluck);
    end_map();
    key("combatBonuses");
    begin_map();
    field_int("toHit", u.uhitinc);
    field_int("damage", u.udaminc);
    field_int("armorClass", u.uac);
    field_int("spellProtection", u.uspellprot);
    field_int("spellProtectionRemaining", u.usptime);
    field_int("spellProtectionInterval", u.uspmtime);
    end_map();
    key("prayer");
    begin_map();
    field_int("godAnger", u.ugangr);
    field_int("artifactGifts", u.ugifts);
    field_int("blessing", u.ublessed);
    field_int("blessingCooldown", u.ublesscnt);
    field_bool("invulnerable", u.uinvulnerable);
    field_int("demigodTurns", u.udg_cnt);
    end_map();
    key("rooms");
    begin_map();
    room_list("currentRooms", u.urooms);
    room_list("previousRooms", u.urooms0);
    room_list("enteredRooms", u.uentered);
    room_list("currentShops", u.ushops);
    room_list("previousShops", u.ushops0);
    room_list("enteredShops", u.ushops_entered);
    room_list("leftShops", u.ushops_left);
    end_map();
    key("trap");
    begin_map();
    field_str("kind", u.utrap && u.utraptype < SIZE(trap_kinds)
                   ? trap_kinds[u.utraptype] : "none");
    field_int("remainingTurns", u.utrap);
    end_map();
    key("swallowing");
    begin_map();
    field_bool("active", u.uswallow);
    field_int("swallowedTurns", u.uswldtim);
    key("stuckTo"), value_monster_ref(u.ustuck);
    end_map();
    key("riding");
    begin_map();
    key("steed"), value_monster_ref(u.usteed);
    field_int("gallopTurns", u.ugallop);
    field_int64("totalRidingTurns", u.urideturns);
    end_map();
    key("punishment");
    begin_map();
    key("ball"), value_object_ref(uball);
    key("chain"), value_object_ref(uchain);
    field_int("feltMask", u.bc_felt);
    /* bottom of the pile up, when the ball and chain lie on one square
       (FIELDS.md 5.1): read from the pile, as ball.c's bc_order() does,
       since u.bc_order is kept current only while the hero is blind */
    key("displayOrder");
    begin_list();
    if (uball && uchain && uball->where == OBJ_FLOOR
        && uchain->where == OBJ_FLOOR && uball->ox == uchain->ox
        && uball->oy == uchain->oy) {
        struct obj *o = svl.level.objects[uball->ox][uball->oy];

        while (o && o != uball && o != uchain)
            o = o->nexthere;
        if (o == uchain) /* the chain on top */
            value_str("ball"), value_str("chain");
        else
            value_str("chain"), value_str("ball");
    }
    end_list();
    /* never punished, the C still has its zeroed start; the reference
       writes that as unexplored (NO_GLYPH) */
    key("ballUnderlyingGlyph"), put_remembered_glyph(u.bglyph ? u.bglyph : NO_GLYPH);
    key("chainUnderlyingGlyph"), put_remembered_glyph(u.cglyph ? u.cglyph : NO_GLYPH);
    end_map();
    key("equipment");
    begin_map();
    key("primaryWeapon"), value_object_ref(uwep);
    key("secondaryWeapon"), value_object_ref(uswapwep);
    key("quiver"), value_object_ref(uquiver);
    key("armor"), value_object_ref(uarm);
    key("cloak"), value_object_ref(uarmc);
    key("helmet"), value_object_ref(uarmh);
    key("shield"), value_object_ref(uarms);
    key("gloves"), value_object_ref(uarmg);
    key("boots"), value_object_ref(uarmf);
    key("shirt"), value_object_ref(uarmu);
    key("amulet"), value_object_ref(uamul);
    key("leftRing"), value_object_ref(uleft);
    key("rightRing"), value_object_ref(uright);
    key("facewear"), value_object_ref(ublindf);
    key("skin"), value_object_ref(uskin);   /* dragon scales grown into */
    field_bool("showBashingReminder", gu.unweapon);
    end_map();
    key("inventory");
    begin_list();
    for (o = gi.invent; o; o = o->nobj)
        value_id("object", o->o_id);
    end_list();
    key("skills");
    begin_map();
    field_int("slots", u.weapon_slots);
    field_int("advances", u.skills_advanced);
    key("advancementHistory");
    begin_list();
    for (i = 0; i < u.skills_advanced; i++)
        value_str(table_entry(LSK_SKILL, LSK_SKILL_N, u.skill_record[i]));
    end_list();
    key("skills");
    begin_map();
    for (i = 0; i < P_NUM_SKILLS; i++) {
        key(table_entry(LSK_SKILL, LSK_SKILL_N, i));
        begin_map();
        field_int("current", u.weapon_skills[i].skill);
        field_int("maximum", u.weapon_skills[i].max_skill);
        field_int("advance", u.weapon_skills[i].advance);
        end_map();
    }
    end_map();
    field_bool("twoWeaponing", u.twoweap);
    end_map();
    key("spells");
    begin_list();
    for (i = 0; i < MAXSPELL && svs.spl_book[i].sp_id != NO_SPELL; i++) {
        begin_map();
        field_str("spell", object_key(svs.spl_book[i].sp_id));
        field_int("level", svs.spl_book[i].sp_lev);
        field_int("knowledge", svs.spl_book[i].sp_know);
        end_map();
    }
    end_list();
    key("conduct");
    begin_map();
    field_int("animalFood", u.uconduct.unvegetarian);
    field_int("animalProduct", u.uconduct.unvegan);
    field_int("food", u.uconduct.food);
    field_int("gnostic", u.uconduct.gnostic);
    field_int("weaponHits", u.uconduct.weaphit);
    field_int("kills", u.uconduct.killer);
    field_int("literate", u.uconduct.literate);
    field_int("objectPolymorphs", u.uconduct.polypiles);
    field_int("selfPolymorphs", u.uconduct.polyselfs);
    field_int("wishes", u.uconduct.wishes);
    field_int("artifactWishes", u.uconduct.wisharti);
    field_int("historicElbereth", u.uconduct.hf_reserved1);
    field_int("sokobanCheats", u.uconduct.sokocheat);
    field_int("petsObtained", u.uconduct.pets);
    field_int("reserved1", u.uconduct.reserved1);
    field_int("reserved2", u.uconduct.reserved2);
    field_int("reserved3", u.uconduct.reserved3);
    field_int("reserved4", u.uconduct.reserved4);
    end_map();
    key("roleplay");
    begin_map();
    field_bool("blind", u.uroleplay.blind);
    field_bool("nudist", u.uroleplay.nudist);
    field_bool("deaf", u.uroleplay.deaf);
    field_bool("pauper", u.uroleplay.pauper);
    field_bool("rerollEnabled", u.uroleplay.reroll);
    field_int("bonesFilesLoaded", u.uroleplay.numbones);
    field_int("rerollsUsed", u.uroleplay.numrerolls);
    end_map();
    key("events");
    begin_map();
    field_bool("minorOracle", u.uevent.minor_oracle);
    field_bool("majorOracle", u.uevent.major_oracle);
    field_bool("readTribute", u.uevent.read_tribute);
    field_bool("questCalled", u.uevent.qcalled);
    field_bool("questExpelled", u.uevent.qexpelled);
    field_bool("questCompleted", u.uevent.qcompleted);
    field_int("castleTuneKnowledge", u.uevent.uheard_tune);
    field_bool("openedCastleDrawbridge", u.uevent.uopened_dbridge);
    field_bool("invoked", u.uevent.invoked);
    field_bool("enteredGehennom", u.uevent.gehennom_entered);
    field_int("handOfElbereth", u.uevent.uhand_of_elbereth);
    field_bool("demigod", u.uevent.udemigod);
    field_bool("vibratingSquare", u.uevent.uvibrated);
    field_bool("ascended", u.uevent.ascended);
    field_bool("amuletWish", u.uevent.amulet_wish);
    end_map();
    key("possessions");
    begin_map();
    field_bool("amulet", u.uhave.amulet);
    field_bool("bell", u.uhave.bell);
    field_bool("book", u.uhave.book);
    field_bool("candelabrum", u.uhave.menorah);
    field_bool("questArtifact", u.uhave.questart);
    end_map();
    key("achievements");
    begin_list();
    for (i = 0; u.uachieved[i]; i++) {
        int a = u.uachieved[i];

        begin_map();
        field_str("achievement", table_entry(LSK_ACHIEVEMENT, LSK_ACHIEVEMENT_N, abs(a)));
        key("gender");
        if (a >= ACH_RNK1 && a <= ACH_RNK8)
            value_str(gender_key(a < 0));
        else if (-a >= ACH_RNK1 && -a <= ACH_RNK8)
            value_str("female");
        else
            value_null();
        end_map();
    }
    end_list();
    field_int("mortality", u.umortality);
    key("graveAriseSpecies");
    if (u.ugrave_arise >= LOW_PM)
        value_str(monster_key(u.ugrave_arise));
    else
        value_null();
    field_int64("moneyAtStart", u.umoney0);
    field_int("vaultTurns", u.uinvault);
    field_int64("sleepStartMove", u.usleep);
    key("lycanthropeSpecies");
    if (u.ulycn >= LOW_PM)
        value_str(monster_key(u.ulycn));
    else
        value_null();
    key("sicknessKinds");
    begin_list();
    if (u.usick_type & SICK_VOMITABLE)
        value_str("food poisoning");
    if (u.usick_type & SICK_NONVOMITABLE)
        value_str("illness");
    end_list();
    field_int("confuseMonsterCharges", u.umconf);
    field_int("creamBlindnessTurns", u.ucreamed);
    field_bool("inWater", u.uinwater);
    field_bool("canSenseUnsafeFood", u.uedibility);
    field_int64("lastCleansedMove", u.ucleansed);
    field_bool("buried", u.uburied);
    field_bool("undetected", u.uundetected);
    field_str("handedness", u.uhandedness ? "left-handed" : "right-handed");
    key("extensions"), begin_map(), end_map();
    end_map();
}
