/* ---- 4.2-4.6: identity, time, RNG, player, gameplay flags ----------------- */

extern isaac64_ctx *livesnap_rng_context(int which);   /* rnd.c: 0 core, 1 disp */

static void
read_identity(struct jv *v)
{
    svc.context.ident = (unsigned) get_long(v, "nextEntity");
    svt.timer_id = (unsigned long) get_long(v, "nextTimer");
    gh.hero_seq = get_long(v, "heroSequence");
}

static void
read_rng_stream(struct jv *v, isaac64_ctx *c)
{
    int i;

    c->a = jhex(json_member(v, "accumulator"));
    c->b = jhex(json_member(v, "lastResult"));
    c->c = jhex(json_member(v, "counter"));
    c->n = get_int(v, "remaining");
    for (i = 0; i < ISAAC64_SZ; i++) {
        c->m[i] = jhex(json_element(json_member(v, "memory"), i));
        c->r[i] = jhex(json_element(json_member(v, "results"), i));
    }
}

/* the player's choices, before the game is set up from them */
static void
read_character(struct jv *p, struct jv *gameplay_flags)
{
    const char *s;
    int i;

    Strcpy(svp.plname, (s = get_str(p, "name")) ? s : "");
    if ((i = key_index(LSK_ROLE, get_str(p, "role"))) >= 0)
        flags.initrole = i;
    if ((i = key_index(LSK_RACE, get_str(p, "race"))) >= 0)
        flags.initrace = i;
    flags.initgend = (s = get_str(p, "initialGender")) && !strcmp(s, "female");
    for (i = 0; i < ROLE_ALIGNS; i++)
        if (aligns[i].value == align_of(get_str(p, "alignment")))
            flags.initalign = i;
    flags.pantheon = key_index(LSK_PANTHEON,
                           get_str(gameplay_flags, "selectedPantheon"));
}

/* The rest of PlayerIdentity.  The rc file sets pettype, which a game
   cannot change (preferredPet null stands for "none" and "random"). */
static void
read_player(struct jv *p)
{
    const char *s;

    /* named now, so plnamesuffix() does not ask (read_character() sets
       it again, past the suffix stripping) */
    Strcpy(svp.plname, (s = get_str(p, "name")) ? s : "");
    flags.female = (s = get_str(p, "gender")) && !strcmp(s, "female");
    Strcpy(svp.pl_character, (s = get_str(p, "characterCode")) ? s : "");
    Strcpy(gd.dogname, (s = get_str(p, "dogName")) ? s : "");
    Strcpy(gc.catname, (s = get_str(p, "catName")) ? s : "");
    Strcpy(gh.horsename, (s = get_str(p, "horseName")) ? s : "");
    Strcpy(svp.pl_fruit, (s = get_str(p, "fruitName")) ? s : "");
}

/* the index of k in a null-terminated key list, or -1 */
static int
zkey(const char *const *t, const char *k)
{
    int i;

    for (i = 0; k && t[i]; i++)
        if (!strcmp(t[i], k))
            return i;
    return -1;
}

static void
read_class_list(struct jv *a, char *classes, int size)
{
    int i, n = 0, c;

    for (i = 0; i < jlen(a) && n < size - 1; i++)
        if ((c = key_index(LSK_OBJCLASS, jstr(json_element(a, i)))) >= 0)
            classes[n++] = (char) c;
    classes[n] = '\0';
}

static char
disclosure_char(const char *s)
{
    static const char *const names[] = {
        "never", "always", "prompt yes", "prompt no",
        "always choose order", "prompt choose order", 0
    };
    int i = zkey(names, s);

    return i < 0 ? 'n' : "-+yn#?"[i];
}

static void
read_disclosure(struct jv *d)
{
    static const char *const slots[] = { "inventory", "attributes",
                                         "vanquished", "genocided",
                                         "conduct", "overview" };
    int i;

    for (i = 0; i < SIZE(slots); i++)
        flags.end_disclose[i] = disclosure_char(get_str(d, slots[i]));
    flags.end_disclose[i] = '\0';
}

/* "major.minor.patch", or "" for none */
static unsigned long
version_bits(const char *s)
{
    unsigned long maj = 0, min = 0, patch = 0;

    if (!s || sscanf(s, "%lu.%lu.%lu", &maj, &min, &patch) != 3)
        return 0;
    return (maj << 24) | (min << 16) | (patch << 8);
}

static void
read_direction_layout(const char *s)
{
    static const char *const pads[] = {
        "numeric keypad", "numeric keypad with pc compatibility",
        "phone keypad", "phone keypad with pc compatibility", 0
    };
    int i = zkey(pads, s);

    iflags.num_pad = i >= 0;
    iflags.num_pad_mode = i >= 0 ? i : (s && !strcmp(s, "vi with y-z swap"));
}

/* The command table's saved overrides (FIELDS.md 4.6), on the table the
   layout and rest_on_space made: the key bindings, then the autocompletions
   changed from the ruleset's (cmd.c's own parsers, as for the rc file) */
static void
read_command_overrides(struct jv *bindings, struct jv *autocompletions)
{
    struct ext_func_tab *ec;
    char text[BUFSZ];
    int i;

    for (i = 0; i < jlen(bindings); i++) {
        struct jv *b = json_element(bindings, i);
        const char *k = get_str(b, "key"), *command = get_str(b, "command");

        if (!k || !command)
            continue;
        Strcpy(text, k);
        (void) bind_key(txt2key(text), command, TRUE);
    }
    for (ec = extcmdlist; ec->ef_txt; ec++)
        if (ec->flags & AUTOCOMP_ADJ) /* back to the ruleset's */
            ec->flags ^= (AUTOCOMPLETE | AUTOCOMP_ADJ);
    for (i = 0; i < jlen(autocompletions); i++) {
        struct jv *a = json_element(autocompletions, i);
        const char *command = get_str(a, "command");

        if (!command)
            continue;
        Strcpy(text, command);
        parseautocomplete(text, get_bool(a, "enabled"));
    }
}

/* The autopickup exceptions and message rules, which the game can change
   while it runs: each chain rebuilt in the record's order (the game adds
   a rule at the head of its chain, so the last one first). */
static void
read_rule_lists(struct jv *exceptions, struct jv *message_rules)
{
    static const char *const actions[] = { "show", "hide", "stop for acknowledgement",
                                           "suppress repeats" };
    static const char *const msgtypes[] = { "show", "hide", "stop", "norep" }; /* MSGTYPE */
    char text[BUFSZ];
    int i, a;

    free_autopickup_exceptions();
    for (i = jlen(exceptions) - 1; i >= 0; i--) {
        struct jv *e = json_element(exceptions, i);
        const char *pattern = get_str(e, "pattern"), *action = get_str(e, "action");

        if (!pattern || strlen(pattern) > 250)
            continue;
        Sprintf(text, "\"%c%s\"", (action && !strcmp(action, "always pick up")) ? '<' : '>',
                pattern);
        (void) add_autopickup_exception(text);
    }
    msgtype_free();
    for (i = jlen(message_rules) - 1; i >= 0; i--) {
        struct jv *m = json_element(message_rules, i);
        const char *pattern = get_str(m, "pattern");

        if (!pattern || strlen(pattern) > 250)
            continue;
        a = key_index_in(actions, SIZE(actions), get_str(m, "action"));
        Sprintf(text, "%s \"%s\"", msgtypes[max(a, 0)], pattern);
        (void) msgtype_parse_add(text);
    }
}

/* The options a game can change while it runs; the launch config's rc,
   which must match the record's, set the rest. */
static void
read_gameplay_flags(struct jv *g)
{
    boolean pad = iflags.num_pad, rest = flags.rest_on_space;
    int pad_mode = iflags.num_pad_mode;
    const char *s;

    flags.acoustics = get_bool(g, "acoustics");
    flags.autodig = get_bool(g, "autoDig");
    flags.autoquiver = get_bool(g, "autoQuiver");
    flags.autoopen = get_bool(g, "autoOpen");
    flags.beginner = get_bool(g, "beginner");
    flags.biff = get_bool(g, "mailEnabled");
    flags.bones = get_bool(g, "bonesEnabled");
    flags.confirm = get_bool(g, "confirmTameAttack");
    flags.debug = get_bool(g, "debugMode");
    flags.explore = get_bool(g, "exploreMode");
    flags.help = get_bool(g, "helpEnabled");
    flags.tips = get_bool(g, "tipsEnabled");
    flags.tutorial = get_bool(g, "tutorialEnabled");
    flags.ignintr = get_bool(g, "ignoreInterrupts");
    flags.ins_chkpt = get_bool(g, "insuranceCheckpoint");
    flags.invlet_constant = get_bool(g, "constantInventoryLetters");
    flags.mention_decor = get_bool(g, "mentionDecor");
    flags.mention_walls = get_bool(g, "mentionWalls");
    flags.nap = get_bool(g, "timedDelay");
    flags.nopick_dropped = !get_bool(g, "pickupDropped");
    flags.pickup = get_bool(g, "pickup");
    flags.pickup_stolen = get_bool(g, "pickupStolen");
    flags.pickup_thrown = get_bool(g, "pickupThrown");
    flags.pushweapon = get_bool(g, "pushOldWeapon");
    flags.quick_farsight = get_bool(g, "quickFarsight");
    flags.rest_on_space = get_bool(g, "restOnSpace");
    flags.safe_dog = get_bool(g, "safePet");
    flags.safe_wait = get_bool(g, "safeWait");
    iflags.cmdassist = get_bool(g, "commandAssistance");
    iflags.fireassist = get_bool(g, "fireAssist");
    iflags.autodescribe = get_bool(g, "autoDescribe");
    iflags.status_updates = get_bool(g, "statusUpdates");
    flags.armorstatus = get_bool(g, "armorStatus");
    flags.dark_room = get_bool(g, "darkRoom");
    flags.goldX = get_bool(g, "goldUsesUnknownClass");
    flags.implicit_uncursed = get_bool(g, "implicitUncursed");
    flags.lit_corridor = get_bool(g, "litCorridor");
    flags.end_own = get_bool(g, "showOwnScores");
    flags.showexp = get_bool(g, "showExperience");
    flags.showscore = get_bool(g, "showScore");
    flags.showvers = get_bool(g, "showVersion");
    flags.silent = get_bool(g, "silentBell");
    flags.sortpack = get_bool(g, "sortInventory");
    flags.sparkle = get_bool(g, "sparkleEffects");
    flags.standout = get_bool(g, "standoutMore");
    flags.terrainstatus = get_bool(g, "terrainStatus");
    flags.time = get_bool(g, "showTime");
    flags.tombstone = get_bool(g, "tombstone");
    flags.verbose = get_bool(g, "verboseCombat");
    flags.weaponstatus = get_bool(g, "weaponStatus");
    flags.showrace = get_bool(g, "showHeroAsRace");
    flags.travelcmd = get_bool(g, "travelCommandEnabled");
    flags.made_fruit = get_bool(g, "fruitCreated");
    a11y.accessiblemsg = get_bool(g, "accessibleMessages");
    iflags.altmeta = get_bool(g, "combineMetaEscape");
    iflags.wc_eight_bit_input = get_bool(g, "eightBitInput");
    iflags.extmenu = get_bool(g, "extendedCommandMenu");
    iflags.force_invmenu = get_bool(g, "inventorySelectionMenus");
    iflags.herecmd_menu = get_bool(g, "locationCommandMenu");
    iflags.query_menu = get_bool(g, "queryMenus");
    iflags.wc_popup_dialog = get_bool(g, "popupDialogs");
    iflags.showdamage = get_bool(g, "showDamageMessages");
    iflags.pricequotes = get_bool(g, "showPriceQuotes");
    a11y.mon_notices = get_bool(g, "announceMonsterSpots");
    a11y.mon_movement = get_bool(g, "announceMonsterMovement");
    a11y.glyph_updates = get_bool(g, "announceMapChanges");
    flags.paranoia_bits = get_long(g, "paranoidConfirmations");
    flags.versinfo = get_long(g, "versionComponents");
    flags.autounlock = get_long(g, "autoUnlockActions");
    flags.pile_limit = get_int(g, "pileLimit");
    flags.end_top = get_int(g, "scoreListTop");
    flags.end_around = get_int(g, "scoreListAround");
    flags.pickup_burden = key_index(LSK_BURDEN, get_str(g, "pickupBurden"));
    flags.pantheon = key_index(LSK_PANTHEON, get_str(g, "selectedPantheon"));
    flags.vanq_sortmode = max(0, zkey(LSK_VANQSORT, get_str(g, "vanquishedSort")));
    flags.suppress_alert = version_bits(get_str(g, "suppressAlertsBefore"));
    flags.discosort = "osca"[max(0, zkey(LSK_DISCOSORT,
                                         get_str(g, "discoverySort")))];
    flags.sortloot = "nlf"[max(0, zkey(LSK_LOOTSORT, get_str(g, "lootSort")))];
    read_class_list(json_member(g, "inventoryClassOrder"), flags.inv_order,
                    (int) sizeof flags.inv_order);
    read_class_list(json_member(g, "pickupClasses"), flags.pickup_types,
                    (int) sizeof flags.pickup_types);
    flags.menu_style = key_index(LSK_MENUSTYLE, get_str(g, "menuStyle"));
    flags.lootabc = zkey(LSK_LOOTABC, get_str(g, "lootLetterStyle")) == 1;
    flags.runmode = key_index(LSK_RUNMODE, get_str(g, "runDisplayMode"));
    read_direction_layout(get_str(g, "directionKeyLayout"));
    s = get_str(g, "menuInvertBehavior");
    iflags.menuinvertmode = !s ? 0
                            : !strcmp(s, "skip protected rows when selecting")
                              ? 1
                            : !strcmp(s, "never toggle protected rows") ? 2
                            : 0;
    s = get_str(g, "previousMessageDisplay");
    iflags.prevmsg_window = !s ? 's'
                            : !strcmp(s, "combination") ? 'c'
                            : !strcmp(s, "full history") ? 'f'
                            : !strcmp(s, "reversed history") ? 'r' : 's';
    read_disclosure(json_member(g, "disclosurePolicy"));
    /* the command table follows the layout and rest_on_space, as the
       options menu rebuilds it when they change */
    if (iflags.num_pad != pad || iflags.num_pad_mode != pad_mode) {
        reset_commands(FALSE);
        number_pad(iflags.num_pad ? 1 : 0);
    } else if (flags.rest_on_space != rest) {
        update_rest_on_space();
    }
    read_command_overrides(json_member(g, "commandBindings"),
                           json_member(g, "commandAutocompletions"));
    read_rule_lists(json_member(g, "autopickupExceptions"), json_member(g, "messageRules"));
}
