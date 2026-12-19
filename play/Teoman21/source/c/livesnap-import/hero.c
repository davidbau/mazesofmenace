/* ---- 5: the hero ------------------------------------------------------------ */

static const char *const attr_names[] = { "strength", "intelligence",
                                          "wisdom", "dexterity",
                                          "constitution", "charisma" };

static void
read_attribute_set(struct jv *v, struct attribs *a)
{
    int i;

    for (i = 0; i < A_MAX; i++)
        a->a[i] = get_int(v, attr_names[i]);
}

/* a list of room IDs as one of u's room strings */
static void
read_room_list(struct jv *v, char *rooms, int size)
{
    int i;

    for (i = 0; i < jlen(v) && i < size - 1; i++)
        rooms[i] = (char) (id_number(json_element(v, i)) + ROOMOFFSET);
    rooms[i] = 0;
}

static int
hunger_of(const char *s)
{
    static const char *const names[] = { "satiated", "not hungry", "hungry",
                                         "weak", "fainting", "fainted",
                                         "starved" };
    int i = s ? key_index_in(names, SIZE(names), s) : -1;

    return i < 0 ? NOT_HUNGRY : i;
}

/* the hero's own state; the objects and monsters it names are linked by
   link_hero() once they exist */
static void
read_hero(struct jv *h)
{
    struct jv *v, *e, *a;
    const char *s;
    int i, mndx;
    unsigned appearance;
    uchar ap_type;
    static const char *const trap_kinds[] = { "none", "bear trap", "pit",
                                              "web", "lava",
                                              "embedded in floor",
                                              "buried ball" }; /* TT_* */

    u.ux = get_x(h, "position"), u.uy = get_y(h, "position");
    u.ux0 = get_x(h, "previousPosition"), u.uy0 = get_y(h, "previousPosition");
    v = json_member(h, "direction");
    u.dx = get_int(v, "dx"), u.dy = get_int(v, "dy"), u.dz = get_int(v, "dz");
    if (json_member(h, "travelTarget")->t == 'a')
        u.tx = get_x(h, "travelTarget"), u.ty = get_y(h, "travelTarget");
    level_of(json_member(h, "level"), &u.uz);
    level_of(json_member(h, "previousLevel"), &u.uz0);
    level_of(json_member(h, "destinationLevel"), &u.utolev);
    v = json_member(h, "destinationType");
    s = get_str(v, "mechanism");
    u.utotype = UTOTYPE_NONE;
    if (u.utolev.dlevel) {
        if (s && !strcmp(s, "portal")) u.utotype |= UTOTYPE_PORTAL;
        else if (s && !strcmp(s, "falling")) u.utotype |= UTOTYPE_FALLING;
        else if (s && !strcmp(s, "stairs")) u.utotype |= UTOTYPE_ATSTAIRS;
        if (get_bool(v, "removePortal")) u.utotype |= UTOTYPE_RMPORTAL;
        if (get_bool(v, "deferred")) u.utotype |= UTOTYPE_DEFERRED;
    }
    level_of(json_member(h, "cameFromLevel"), &u.ucamefrom);
    u.umoved = get_bool(h, "moved");
    u.last_str_turn = get_int(h, "corridorTurnBias");
    u.umovement = get_int(h, "movementPoints");

    v = json_member(h, "experience");
    u.ulevel = get_int(v, "currentLevel");
    u.ulevelmax = get_int(v, "highestRecoverableLevel");
    u.ulevelpeak = get_int(v, "highestLevelEver");
    u.uexp = get_long(v, "experiencePoints");
    u.urexp = get_long(v, "scoreExperience");
    for (i = 0; i < MAXULEV; i++) {
        u.uhpinc[i] = (xint16) jnum(json_element(json_member(v, "levelHpGains"), i));
        u.ueninc[i] = (xint16) jnum(json_element(json_member(v, "levelEnergyGains"), i));
    }
    v = json_member(h, "health");
    u.uhp = get_int(v, "current"), u.uhpmax = get_int(v, "maximum");
    u.uhppeak = get_int(v, "peakMaximum");
    v = json_member(h, "energy");
    u.uen = get_int(v, "current"), u.uenmax = get_int(v, "maximum");
    u.uenpeak = get_int(v, "peakMaximum");

    v = json_member(h, "polymorph");
    u.umonster = mndx_of(get_str(v, "baseSpecies"));
    u.umonnum = mndx_of(get_str(v, "currentSpecies"));
    u.mcham = (json_member(v, "chameleonBaseSpecies")->t == 's')
                  ? mndx_of(get_str(v, "chameleonBaseSpecies")) : NON_PM;
    u.mh = get_int(v, "currentHp"), u.mhmax = get_int(v, "maximumHp");
    u.mtimedone = get_int(v, "remainingTurns");
    read_attribute_set(json_member(v, "savedHumanCurrentAttributes"), &u.macurr);
    read_attribute_set(json_member(v, "savedHumanMaximumAttributes"), &u.mamax);
    u.mfemale = (s = get_str(v, "savedHumanGender")) && !strcmp(s, "female");
    read_appearance(json_member(v, "appearance"), &ap_type, &appearance, &mndx);
    gy.youmonst.m_ap_type = ap_type, gy.youmonst.mappearance = appearance;

    v = json_member(h, "attributes");
    for (i = 0; i < A_MAX; i++) {
        a = json_member(v, attr_names[i]);
        u.acurr.a[i] = get_int(a, "current");
        u.amax.a[i] = get_int(a, "maximum");
        u.abon.a[i] = get_int(a, "bonus");
        u.aexe.a[i] = get_int(a, "exercise");
        u.atemp.a[i] = get_int(a, "temporary");
        u.atime.a[i] = get_int(a, "temporaryTimeout");
    }
    v = json_member(h, "properties");
    for (i = 1; i <= LAST_PROP; i++) {
        a = json_member(v, LSK_PROPERTY[i]);
        u.uprops[i].intrinsic = get_long(a, "intrinsic");
        u.uprops[i].extrinsic = get_long(a, "extrinsic");
        u.uprops[i].blocked = get_long(a, "blocked");
    }
    v = json_member(h, "visionRanges");
    u.nv_range = get_int(v, "night");
    u.xray_range = get_int(v, "xray");
    u.unblind_telepat_range = get_int(v, "unblindTelepathy");
    v = json_member(h, "hunger");
    u.uhunger = get_int(v, "nutrition");
    u.uhs = hunger_of(get_str(v, "category"));
    v = json_member(h, "alignment");
    u.ualign.type = align_of(get_str(v, "type"));
    u.ualign.record = get_int(v, "record");
    u.ualign.abuse = get_int(v, "abuse");
    u.ualignbase[A_ORIGINAL] = align_of(get_str(v, "baseOriginal"));
    u.ualignbase[A_CURRENT] = align_of(get_str(v, "baseCurrent"));
    v = json_member(h, "luck");
    u.uluck = get_int(v, "base"), u.moreluck = get_int(v, "carriedBonus");
    v = json_member(h, "combatBonuses");
    u.uhitinc = get_int(v, "toHit");
    u.udaminc = get_int(v, "damage");
    u.uac = get_int(v, "armorClass");
    u.uspellprot = get_int(v, "spellProtection");
    u.usptime = get_int(v, "spellProtectionRemaining");
    u.uspmtime = get_int(v, "spellProtectionInterval");
    v = json_member(h, "prayer");
    u.ugangr = get_int(v, "godAnger");
    u.ugifts = get_int(v, "artifactGifts");
    u.ublessed = get_int(v, "blessing");
    u.ublesscnt = get_int(v, "blessingCooldown");
    u.uinvulnerable = get_bool(v, "invulnerable");
    u.udg_cnt = get_int(v, "demigodTurns");
    v = json_member(h, "rooms");
    read_room_list(json_member(v, "currentRooms"), u.urooms, SIZE(u.urooms));
    read_room_list(json_member(v, "previousRooms"), u.urooms0, SIZE(u.urooms0));
    read_room_list(json_member(v, "enteredRooms"), u.uentered, SIZE(u.uentered));
    read_room_list(json_member(v, "currentShops"), u.ushops, SIZE(u.ushops));
    read_room_list(json_member(v, "previousShops"), u.ushops0, SIZE(u.ushops0));
    read_room_list(json_member(v, "enteredShops"), u.ushops_entered,
                   SIZE(u.ushops_entered));
    read_room_list(json_member(v, "leftShops"), u.ushops_left, SIZE(u.ushops_left));
    v = json_member(h, "trap");
    u.utrap = get_int(v, "remainingTurns");
    i = key_index_in(trap_kinds, SIZE(trap_kinds), get_str(v, "kind"));
    u.utraptype = i < 0 ? 0 : i;
    v = json_member(h, "swallowing");
    u.uswallow = get_bool(v, "active");
    u.uswldtim = get_int(v, "swallowedTurns");
    v = json_member(h, "riding");
    u.ugallop = get_int(v, "gallopTurns");
    u.urideturns = get_long(v, "totalRidingTurns");
    v = json_member(h, "punishment");
    u.bc_felt = get_int(v, "feltMask");
    /* listed bottom-up: the chain last is BCPOS_CHAIN (chain on top) */
    u.bc_order = jlen(json_member(v, "displayOrder")) == 2
                     ? ((s = jstr(json_element(json_member(v, "displayOrder"), 1)))
                        && !strcmp(s, "chain") ? 1 : 2)
                     : 0;
    u.bglyph = read_remembered_glyph(json_member(v, "ballUnderlyingGlyph"));
    u.cglyph = read_remembered_glyph(json_member(v, "chainUnderlyingGlyph"));
    if (u.bglyph == GLYPH_UNEXPLORED && !json_member(v, "ball")->t) /* never punished: */
        u.bglyph = 0;                    /* the zeroed start (livesnap.c) */
    if (u.cglyph == GLYPH_UNEXPLORED && !json_member(v, "chain")->t)
        u.cglyph = 0;
    gu.unweapon = get_bool(json_member(h, "equipment"), "showBashingReminder");

    v = json_member(h, "skills");
    u.weapon_slots = get_int(v, "slots");
    u.skills_advanced = get_int(v, "advances");
    for (i = 0; i < u.skills_advanced && i < P_SKILL_LIMIT; i++)
        u.skill_record[i] = key_index(LSK_SKILL,
                                  jstr(json_element(json_member(v, "advancementHistory"), i)));
    for (i = 0; i < P_NUM_SKILLS; i++) {
        a = json_member(json_member(v, "skills"), LSK_SKILL[i]);
        u.weapon_skills[i].skill = get_int(a, "current");
        u.weapon_skills[i].max_skill = get_int(a, "maximum");
        u.weapon_skills[i].advance = get_int(a, "advance");
    }
    u.twoweap = get_bool(v, "twoWeaponing");
    v = json_member(h, "spells");
    for (i = 0; i < MAXSPELL; i++) {
        a = json_element(v, i);
        svs.spl_book[i].sp_id = a->t ? otyp_of(get_str(a, "spell")) : NO_SPELL;
        svs.spl_book[i].sp_lev = get_int(a, "level");
        svs.spl_book[i].sp_know = get_int(a, "knowledge");
    }

    v = json_member(h, "conduct");
    u.uconduct.unvegetarian = get_long(v, "animalFood");
    u.uconduct.unvegan = get_long(v, "animalProduct");
    u.uconduct.food = get_long(v, "food");
    u.uconduct.gnostic = get_long(v, "gnostic");
    u.uconduct.weaphit = get_long(v, "weaponHits");
    u.uconduct.killer = get_long(v, "kills");
    u.uconduct.literate = get_long(v, "literate");
    u.uconduct.polypiles = get_long(v, "objectPolymorphs");
    u.uconduct.polyselfs = get_long(v, "selfPolymorphs");
    u.uconduct.wishes = get_long(v, "wishes");
    u.uconduct.wisharti = get_long(v, "artifactWishes");
    u.uconduct.hf_reserved1 = get_long(v, "historicElbereth");
    u.uconduct.sokocheat = get_long(v, "sokobanCheats");
    u.uconduct.pets = get_long(v, "petsObtained");
    u.uconduct.reserved1 = get_long(v, "reserved1");
    u.uconduct.reserved2 = get_long(v, "reserved2");
    u.uconduct.reserved3 = get_long(v, "reserved3");
    u.uconduct.reserved4 = get_long(v, "reserved4");
    v = json_member(h, "roleplay");
    u.uroleplay.blind = get_bool(v, "blind");
    u.uroleplay.nudist = get_bool(v, "nudist");
    u.uroleplay.deaf = get_bool(v, "deaf");
    u.uroleplay.pauper = get_bool(v, "pauper");
    u.uroleplay.reroll = get_bool(v, "rerollEnabled");
    u.uroleplay.numbones = get_long(v, "bonesFilesLoaded");
    u.uroleplay.numrerolls = get_long(v, "rerollsUsed");
    v = json_member(h, "events");
    u.uevent.minor_oracle = get_bool(v, "minorOracle");
    u.uevent.major_oracle = get_bool(v, "majorOracle");
    u.uevent.read_tribute = get_bool(v, "readTribute");
    u.uevent.qcalled = get_bool(v, "questCalled");
    u.uevent.qexpelled = get_bool(v, "questExpelled");
    u.uevent.qcompleted = get_bool(v, "questCompleted");
    u.uevent.uheard_tune = get_int(v, "castleTuneKnowledge");
    u.uevent.uopened_dbridge = get_bool(v, "openedCastleDrawbridge");
    u.uevent.invoked = get_bool(v, "invoked");
    u.uevent.gehennom_entered = get_bool(v, "enteredGehennom");
    u.uevent.uhand_of_elbereth = get_int(v, "handOfElbereth");
    u.uevent.udemigod = get_bool(v, "demigod");
    u.uevent.uvibrated = get_bool(v, "vibratingSquare");
    u.uevent.ascended = get_bool(v, "ascended");
    u.uevent.amulet_wish = get_bool(v, "amuletWish");
    v = json_member(h, "possessions");
    u.uhave.amulet = get_bool(v, "amulet");
    u.uhave.bell = get_bool(v, "bell");
    u.uhave.book = get_bool(v, "book");
    u.uhave.menorah = get_bool(v, "candelabrum");
    u.uhave.questart = get_bool(v, "questArtifact");
    v = json_member(h, "achievements");
    (void) memset(u.uachieved, 0, sizeof u.uachieved);
    for (i = 0; i < jlen(v) && i < SIZE(u.uachieved) - 1; i++) {
        a = json_element(v, i);
        u.uachieved[i] = key_index(LSK_ACHIEVEMENT, get_str(a, "achievement"));
        if ((s = get_str(a, "gender")) && !strcmp(s, "female"))
            u.uachieved[i] = -u.uachieved[i];
    }
    u.umortality = get_int(h, "mortality");
    u.ugrave_arise = (json_member(h, "graveAriseSpecies")->t == 's')
                         ? mndx_of(get_str(h, "graveAriseSpecies")) : NON_PM;
    u.umoney0 = get_long(h, "moneyAtStart");
    u.uinvault = get_int(h, "vaultTurns");
    u.usleep = get_long(h, "sleepStartMove");
    u.ulycn = (json_member(h, "lycanthropeSpecies")->t == 's')
                  ? mndx_of(get_str(h, "lycanthropeSpecies")) : NON_PM;
    u.usick_type = 0;
    for (i = 0; i < jlen(e = json_member(h, "sicknessKinds")); i++)
        u.usick_type |= !strcmp(jstr(json_element(e, i)), "food poisoning")
                            ? SICK_VOMITABLE : SICK_NONVOMITABLE;
    u.umconf = get_int(h, "confuseMonsterCharges");
    u.ucreamed = get_int(h, "creamBlindnessTurns");
    u.uinwater = get_bool(h, "inWater");
    u.uedibility = get_bool(h, "canSenseUnsafeFood");
    u.ucleansed = get_long(h, "lastCleansedMove");
    u.uburied = get_bool(h, "buried");
    u.uundetected = get_bool(h, "undetected");
    u.uhandedness = (s = get_str(h, "handedness")) && !strcmp(s, "left-handed");
}

/* the hero's references to objects and monsters */
static void
link_hero(struct jv *h)
{
    struct jv *e = json_member(h, "equipment"), *p = json_member(h, "punishment");
    static const struct {
        const char *key;
        struct obj **slot;
    } slots[] = {
        { "primaryWeapon", &uwep }, { "secondaryWeapon", &uswapwep },
        { "quiver", &uquiver }, { "armor", &uarm }, { "cloak", &uarmc },
        { "helmet", &uarmh }, { "shield", &uarms }, { "gloves", &uarmg },
        { "boots", &uarmf }, { "shirt", &uarmu }, { "amulet", &uamul },
        { "leftRing", &uleft }, { "rightRing", &uright },
        { "facewear", &ublindf },
    };
    int i;

    for (i = 0; i < SIZE(slots); i++)
        *slots[i].slot = OBJ_BY_ID(id_number(json_member(e, slots[i].key)));
    uskin = OBJ_BY_ID(id_number(json_member(e, "skin")));
    uball = OBJ_BY_ID(id_number(json_member(p, "ball")));
    uchain = OBJ_BY_ID(id_number(json_member(p, "chain")));
    u.ustuck = MON_BY_ID(id_number(json_member(json_member(h, "swallowing"), "stuckTo")));
    u.usteed = MON_BY_ID(id_number(json_member(json_member(h, "riding"), "steed")));
}
