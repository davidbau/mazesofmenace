/* ---- 4.6: GameplayFlags ------------------------------------------------- */

static const char *
disclosure(char c)
{
    switch (c) {
    case '-': return "never";
    case '+': return "always";
    case 'y': return "prompt yes";
    case '#': return "always choose order";
    case '?': return "prompt choose order";
    default: return "prompt no";
    }
}

static void
class_list(const char *k, const char *classes)
{
    key(k);
    begin_list();
    for (; *classes; classes++)
        value_str(table_entry(LSK_OBJCLASS, LSK_OBJCLASS_N, (int) *classes));
    end_list();
}

static const char *
message_action(int msgtype)
{
    switch (abs(msgtype)) { /* hide_unhide_msgtypes() negates for a while */
    case MSGTYP_NOREP: return "suppress repeats";
    case MSGTYP_NOSHOW: return "hide";
    case MSGTYP_STOP: return "stop for acknowledgement";
    default: return "show";
    }
}

static void
put_binding(uchar k, const char *command)
{
    char spelled[QBUFSZ];

    begin_map();
    field_str("key", key2txt(k, spelled));
    field_str("command", command);
    end_map();
}

/* The rc file's rule lists, each in the order the game tests them: the
   AUTOPICKUP_EXCEPTION and MSGTYPE chains, and the BIND and AUTOCOMPLETE
   changes that C's own option writer lists (get_changed_key_binds(),
   all_options_autocomplete()). */
static void
put_rule_lists(void)
{
    struct autopickup_exception *ape;
    struct plinemsg_type *mt;
    struct Cmd_bind *b;
    const struct ext_func_tab *ec;
    uchar bound[256];
    char command[BUFSZ];

    key("autopickupExceptions"), begin_list();
    for (ape = ga.apelist; ape; ape = ape->next) {
        begin_map();
        field_str("pattern", ape->pattern);
        field_str("action", ape->grab ? "always pick up" : "never pick up");
        end_map();
    }
    end_list();
    key("messageRules"), begin_list();
    for (mt = gp.plinemsg_types; mt; mt = mt->next) {
        begin_map();
        field_str("pattern", mt->pattern);
        field_str("action", message_action(mt->msgtype));
        end_map();
    }
    end_list();
    key("commandBindings"), begin_list();
    (void) memset(bound, 0, sizeof bound);
    for (b = gc.Cmd.cmdbinds; b; b = b->next) {
        bound[b->key] = 1;
        if (!b->userbind || !b->cmd || b->cmd->key == b->key)
            continue;
        if (b->cmd->flags & CMD_PARAM)
            Snprintf(command, sizeof command, "%s(%s)", b->cmd->ef_txt,
                     b->param ? b->param : "");
        else
            Strcpy(command, b->cmd->ef_txt);
        put_binding(b->key, command);
    }
    for (ec = extcmdlist; ec->ef_txt; ec++)
        if (ec->key && !bound[ec->key])
            put_binding(ec->key, "nothing");
    end_list();
    key("commandAutocompletions"), begin_list();
    for (ec = extcmdlist; ec->ef_txt; ec++)
        if (ec->flags & AUTOCOMP_ADJ) {
            begin_map();
            field_str("command", ec->ef_txt);
            field_bool("enabled", (ec->flags & AUTOCOMPLETE) != 0);
            end_map();
        }
    end_list();
}

static void
put_gameplay_flags(void)
{
    char b[32];
    static const char *const layouts[] = {
        "vi", "numeric keypad", "numeric keypad with pc compatibility",
        "phone keypad", "phone keypad with pc compatibility"
    };

    key("gameplayFlags");
    begin_map();
    field_bool("acoustics", flags.acoustics);
    field_bool("autoDig", flags.autodig);
    field_bool("autoQuiver", flags.autoquiver);
    field_bool("autoOpen", flags.autoopen);
    field_bool("beginner", flags.beginner);
    field_bool("mailEnabled", flags.biff);
    field_bool("bonesEnabled", flags.bones);
    field_bool("confirmTameAttack", flags.confirm);
    field_bool("debugMode", flags.debug);
    field_bool("exploreMode", flags.explore);
    field_bool("helpEnabled", flags.help);
    field_bool("tipsEnabled", flags.tips);
    field_bool("tutorialEnabled", flags.tutorial);
    field_bool("ignoreInterrupts", flags.ignintr);
    field_bool("insuranceCheckpoint", flags.ins_chkpt);
    field_bool("constantInventoryLetters", flags.invlet_constant);
    field_bool("mentionDecor", flags.mention_decor);
    field_bool("mentionWalls", flags.mention_walls);
    field_bool("timedDelay", flags.nap);
    field_bool("pickupDropped", !flags.nopick_dropped);
    field_bool("pickup", flags.pickup);
    field_bool("pickupStolen", flags.pickup_stolen);
    field_bool("pickupThrown", flags.pickup_thrown);
    field_bool("pushOldWeapon", flags.pushweapon);
    field_bool("quickFarsight", flags.quick_farsight);
    field_bool("restOnSpace", flags.rest_on_space);
    field_bool("safePet", flags.safe_dog);
    field_bool("safeWait", flags.safe_wait);
    field_bool("commandAssistance", iflags.cmdassist);
    field_bool("fireAssist", iflags.fireassist);
    field_bool("autoDescribe", iflags.autodescribe);
    field_bool("statusUpdates", iflags.status_updates);
    field_bool("armorStatus", flags.armorstatus);
    field_bool("darkRoom", flags.dark_room);
    field_bool("goldUsesUnknownClass", flags.goldX);
    field_bool("implicitUncursed", flags.implicit_uncursed);
    field_bool("litCorridor", flags.lit_corridor);
    field_bool("showOwnScores", flags.end_own);
    field_bool("showExperience", flags.showexp);
    field_bool("showScore", flags.showscore);
    field_bool("showVersion", flags.showvers);
    field_bool("silentBell", flags.silent);
    field_bool("sortInventory", flags.sortpack);
    field_bool("sparkleEffects", flags.sparkle);
    field_bool("standoutMore", flags.standout);
    field_bool("terrainStatus", flags.terrainstatus);
    field_bool("showTime", flags.time);
    field_bool("tombstone", flags.tombstone);
    field_bool("verboseCombat", flags.verbose);
    field_bool("weaponStatus", flags.weaponstatus);
    field_bool("showHeroAsRace", flags.showrace);
    field_bool("travelCommandEnabled", flags.travelcmd);
    field_bool("fruitCreated", flags.made_fruit);
    field_bool("accessibleMessages", a11y.accessiblemsg);
    field_bool("combineMetaEscape", iflags.altmeta);
    field_bool("eightBitInput", iflags.wc_eight_bit_input);
    field_bool("extendedCommandMenu", iflags.extmenu);
    field_bool("inventorySelectionMenus", iflags.force_invmenu);
    field_bool("locationCommandMenu", iflags.herecmd_menu);
    field_bool("queryMenus", iflags.query_menu);
    field_bool("popupDialogs", iflags.wc_popup_dialog);
    field_bool("showDamageMessages", iflags.showdamage);
    field_bool("showPriceQuotes", iflags.pricequotes);
    field_bool("announceMonsterSpots", a11y.mon_notices);
    field_bool("announceMonsterMovement", a11y.mon_movement);
    field_bool("announceMapChanges", a11y.glyph_updates);
    field_int64("paranoidConfirmations", flags.paranoia_bits);
    field_int64("versionComponents", flags.versinfo);
    field_int64("autoUnlockActions", flags.autounlock);
    field_int("pileLimit", flags.pile_limit);
    field_int("scoreListTop", flags.end_top);
    field_int("scoreListAround", flags.end_around);
    field_int("messageHistoryLimit", iflags.msg_history);
    field_str("pickupBurden", table_entry(LSK_BURDEN, LSK_BURDEN_N, flags.pickup_burden));
    field_str("vanquishedSort", LSK_VANQSORT[flags.vanq_sortmode]);
    field_str("selectedPantheon", table_entry(LSK_PANTHEON, LSK_PANTHEON_N, flags.pantheon));
    if (flags.suppress_alert)
        Sprintf(b, "%lu.%lu.%lu", (flags.suppress_alert >> 24) & 0xff,
                (flags.suppress_alert >> 16) & 0xff,
                (flags.suppress_alert >> 8) & 0xff);
    else
        b[0] = 0;
    field_str("suppressAlertsBefore", b);
    field_str("discoverySort", LSK_DISCOSORT[flags.discosort == 's' ? 1
                                     : flags.discosort == 'c' ? 2
                                     : flags.discosort == 'a' ? 3 : 0]);
    field_str("lootSort", LSK_LOOTSORT[flags.sortloot == 'l' ? 1
                               : flags.sortloot == 'f' ? 2 : 0]);
    class_list("inventoryClassOrder", flags.inv_order);
    class_list("pickupClasses", flags.pickup_types);
    field_str("menuStyle", table_entry(LSK_MENUSTYLE, LSK_MENUSTYLE_N, flags.menu_style));
    field_str("lootLetterStyle", LSK_LOOTABC[flags.lootabc ? 1 : 0]);
    field_str("runDisplayMode", table_entry(LSK_RUNMODE, LSK_RUNMODE_N, flags.runmode));
    field_str("directionKeyLayout",
       !iflags.num_pad ? (gc.Cmd.swap_yz ? "vi with y-z swap" : "vi")
                       : layouts[1 + (iflags.num_pad_mode & 3)]);
    field_str("menuInvertBehavior",
       iflags.menuinvertmode == 1 ? "skip protected rows when selecting"
       : iflags.menuinvertmode == 2 ? "never toggle protected rows"
       : "toggle every row");
    field_str("previousMessageDisplay",
       iflags.prevmsg_window == 'c' ? "combination"
       : iflags.prevmsg_window == 'f' ? "full history"
       : iflags.prevmsg_window == 'r' ? "reversed history"
       : "single message");
    key("disclosurePolicy");
    begin_map();
    field_str("inventory", disclosure(flags.end_disclose[0]));
    field_str("attributes", disclosure(flags.end_disclose[1]));
    field_str("vanquished", disclosure(flags.end_disclose[2]));
    field_str("genocided", disclosure(flags.end_disclose[3]));
    field_str("conduct", disclosure(flags.end_disclose[4]));
    field_str("overview", disclosure(flags.end_disclose[5]));
    end_map();
    put_rule_lists();
    end_map();
}
