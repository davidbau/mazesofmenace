/* ---- 12.2: history ---------------------------------------------------------- */

extern void livesnap_restore_message_history(const char *const *, const long *, int,
                                        boolean, int);    /* topl.c */
extern void livesnap_set_toplines_move(long);

static void
read_history(struct jv *h)
{
    static const char *const kinds[] = {
        "none", "one item here", "tower of flame", "caught in explosion",
        "enveloped in gas", "object glows", "object name only",
        "okay do not die", "back on ground", "growl", "hide under",
        "monster removes item", "not a specific message"
    };
    struct jv *msgs = json_member(h, "messages"), *pend = json_member(h, "pendingMessage"),
              *log = json_member(h, "gameLog"), *v;
    const char **texts;
    long *moves;
    const char *s;
    int i, n = jlen(msgs), k;

    texts = (const char **) alloc((n + 1) * sizeof *texts);
    moves = (long *) alloc((n + 1) * sizeof *moves);
    for (i = 0; i < n; i++) {
        v = json_element(msgs, i);
        texts[i] = (s = get_str(v, "text")) ? s : "";
        moves[i] = json_member(v, "move")->t == 'z' ? -1L : get_long(v, "move");
    }
    livesnap_restore_message_history(texts, moves, n, get_bool(h, "oldestAtNextWrite"),
                                get_int(h, "messageRecallOffset"));
    free(texts), free(moves);
    gt.toplines[0] = 0;
    if (pend->t == 'o') {
        Strcpy(gt.toplines, (s = get_str(pend, "text")) ? s : "");
        livesnap_set_toplines_move(json_member(pend, "move")->t == 'z' ? -1L
                                                       : get_long(pend, "move"));
    }
    Strcpy(gp.prevmsg, (s = get_str(h, "repeatSuppressionMessage")) ? s : "");
    i = key_index_in(kinds, SIZE(kinds), get_str(h, "lastMessageKind"));
    iflags.last_msg = i < 0 ? PLNMSG_UNKNOWN : i;
    gl.last_hider = oid_of(json_member(h, "lastHidingMonster"));
    livesnap_whatdoes_once = get_bool(h, "whatDoesIntroShown");
    if (get_bool(h, "versionInformationInitialized"))
        (void) get_lua_version();
    gs.simple_options_help = get_bool(h, "simpleOptionsHelpEnabled");
    gw.warn_obj_cnt = get_int(h, "warningArtifactVisibleMonsterCount");
    ga.A_first_hint = get_int(h, "autoSelectHintWithoutConfirmationCount");
    ga.A_second_hint = get_int(h, "autoSelectHintWithConfirmationCount");
    livesnap_do_not_annoy = get_long(h, "returningWeaponMessageCooldownMove");
    livesnap_msgmv = get_long(h, "elementalSiegeMessageCooldownMove");
    livesnap_clockwise = (s = get_str(h, "nextCleaverSweepDirection"))
                    && !strcmp(s, "clockwise");
    s = get_str(h, "pendingDelayedShapeChange");
    livesnap_mvl_change = !s ? 0 : !strcmp(s, "polymorph") ? 1
                     : !strcmp(s, "lycanthropy") ? 2 : 0;
    livesnap_ate_brains = get_long(h, "lastCannibalismCheckMove");
    i = key_index(LSK_TERRAIN, get_str(h, "lastMentionedDecor"));
    iflags.prev_decor = i < 0 ? STONE : i;
    for (i = 0; i < jlen(log); i++) {
        long fl = 0;

        v = json_element(log, i);
        for (k = 0; k < jlen(json_member(v, "attributes")); k++)
            fl |= key_value(LSK_GAMELOG, jstr(json_element(json_member(v, "attributes"), k)), 0);
        gamelog_add(fl, get_long(v, "move"), (s = get_str(v, "text")) ? s : "");
    }
    for (i = 0; i < jlen(json_member(h, "wishHistory")); i++)
        livesnap_wish_history_put(jstr(json_element(json_member(h, "wishHistory"), i)));
}
