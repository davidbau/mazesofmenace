/* ---- 12.2: history ------------------------------------------------------ */

extern int livesnap_message_history(const char ***texts, long **moves, int *count,
                               boolean *wrapped);   /* topl.c */
extern long livesnap_toplines_move(void);

static void
put_message(const char *text, long move)
{
    begin_map();
    field_str("text", text);
    if (move >= 0)
        field_int64("move", move);
    else
        field_null("move");
    end_map();
}

static void
put_history(void)
{
    const char **texts;
    long *moves;
    int i, n;
    boolean wrapped;
    struct gamelog_line *gl_;
    struct livesnap_statics *st = livesnap_statics();

    key("history");
    begin_map();
    (void) livesnap_message_history(&texts, &moves, &n, &wrapped);
    key("messages");
    begin_list();
    for (i = 0; i < n; i++)
        put_message(texts[i], moves[i]);
    end_list();
    key("pendingMessage");
    if (*gt.toplines)
        put_message(gt.toplines, livesnap_toplines_move());
    else
        value_null();
    field_int("messageRecallOffset", st->msg_recall_offset);
    field_bool("oldestAtNextWrite", wrapped);
    field_str("repeatSuppressionMessage", gp.prevmsg);
    field_str("lastMessageKind", st->last_msg_kind);
    key("lastHidingMonster");
    if (st->last_hider)
        value_id("monster", st->last_hider);
    else
        value_null();
    field_bool("whatDoesIntroShown", st->whatdoes_intro);
    field_bool("versionInformationInitialized", st->version_initialized);
    field_bool("simpleOptionsHelpEnabled", st->simple_options_help);
    field_int("warningArtifactVisibleMonsterCount", st->warn_artifact_count);
    field_int("autoSelectHintWithoutConfirmationCount", st->autoselect_hint1);
    field_int("autoSelectHintWithConfirmationCount", st->autoselect_hint2);
    field_int64("returningWeaponMessageCooldownMove", st->returning_weapon_move);
    field_int64("elementalSiegeMessageCooldownMove", st->siege_move);
    field_str("nextCleaverSweepDirection", st->cleaver_clockwise ? "clockwise"
                                                          : "counterclockwise");
    field_str("pendingDelayedShapeChange", st->delayed_shape == 1 ? "polymorph"
                                    : st->delayed_shape == 2 ? "lycanthropy"
                                    : "none");
    field_int64("lastCannibalismCheckMove", st->cannibal_move);
    field_str("lastMentionedDecor", table_entry(LSK_TERRAIN, LSK_TERRAIN_N, st->last_decor));
    key("gameLog");
    begin_list();
    for (gl_ = gg.gamelog; gl_; gl_ = gl_->next) {
        const struct ls_valkey *a;

        begin_map();
        field_int64("move", gl_->turn);
        field_str("text", gl_->text);
        key("attributes");
        begin_list();
        for (a = LSK_GAMELOG; a->key; a++)
            if (gl_->flags & a->value)
                value_str(a->key);
        end_list();
        end_map();
    }
    end_list();
    key("wishHistory");
    begin_list();
    for (i = 0; i < st->nwishes; i++)
        value_str(st->wishes[i]);
    end_list();
    end_map();
}
