/* ---- 11.3: progress ----------------------------------------------------- */

extern void livesnap_artifact_bits(int, boolean *); /* artifact.c: the 9 bits */
extern int livesnap_artifact_discovered(int);       /* artidisco[i], or 0 */

static void
put_progress(void)
{
    int i;
    struct kinfo *k;
    static const char *const formats[] = { "killed by an", "killed by",
                                           "no prefix" };
    static const char *const bit_names[] = {
        "exists", "found", "gift", "wish", "named", "viaDip",
        "levelDefined", "bones", "randomlyGenerated"
    };

    key("progress");
    begin_map();
    key("quest");
    begin_map();
    field_bool("firstHomeReached", svq.quest_status.first_start);
    field_bool("metLeader", svq.quest_status.met_leader);
    field_int("readinessRejections", svq.quest_status.not_ready);
    field_bool("leaderAngry", svq.quest_status.pissed_off);
    field_bool("questAssigned", svq.quest_status.got_quest);
    field_bool("leaderKilled", svq.quest_status.killed_leader);
    field_bool("firstLocateReached", svq.quest_status.first_locate);
    field_bool("metIntermediary", svq.quest_status.met_intermed);
    field_bool("finalQuestAssigned", svq.quest_status.got_final);
    field_int("goalVisits", svq.quest_status.made_goal);
    field_bool("metNemesis", svq.quest_status.met_nemesis);
    field_bool("nemesisKilled", svq.quest_status.killed_nemesis);
    field_bool("fightingNemesis", svq.quest_status.in_battle);
    field_bool("cheatingDetected", svq.quest_status.cheater);
    field_bool("touchedArtifact", svq.quest_status.touched_artifact);
    field_bool("offeredArtifact", svq.quest_status.offered_artifact);
    field_bool("receivedThanks", svq.quest_status.got_thanks);
    field_str("leaderGender", LSK_GENDER[svq.quest_status.ldrgend & 3]);
    field_str("nemesisGender", LSK_GENDER[svq.quest_status.nemgend & 3]);
    field_str("deityGender", LSK_GENDER[svq.quest_status.godgend & 3]);
    field_bool("leaderDead", svq.quest_status.leader_is_dead);
    key("leader");
    if (svq.quest_status.leader_m_id)
        value_id("monster", svq.quest_status.leader_m_id);
    else
        value_null();
    end_map();
    key("artifacts");
    begin_map();
    for (i = 1; i <= NROFARTIFACTS + ext_narts; i++) {
        boolean bits[9];
        int b;

        livesnap_artifact_bits(i, bits);
        key(ls_artifact_key(i));
        begin_map();
        for (b = 0; b < 9; b++)
            field_bool(bit_names[b], bits[b]);
        end_map();
    }
    end_map();
    key("artifactDiscoveryOrder");
    begin_list();
    for (i = 0; livesnap_artifact_discovered(i); i++)
        value_str(ls_artifact_key(livesnap_artifact_discovered(i)));
    end_list();
    put_monster_vitality();
    /* by their place in the oracle file (rumors.c livesnap_oracle_index) */
    key("remainingOracles");
    begin_list();
    if (svo.oracle_cnt && svo.oracle_loc)
        for (i = 0; i < (int) svo.oracle_cnt; i++)
            value_str(oracle_key(livesnap_oracle_index(i)));
    end_list();
    field_str("castleTune", svt.tune);
    key("immediateKiller");
    if (*svk.killer.name) {
        begin_map();
        field_str("format", formats[svk.killer.format % 3]);
        field_str("name", svk.killer.name);
        end_map();
    } else {
        value_null();
    }
    key("delayedKillers");
    begin_list();
    for (k = svk.killer.next; k; k = k->next) {
        begin_map();
        field_str("property", table_entry(LSK_PROPERTY, LSK_PROPERTY_N, k->id));
        field_str("format", formats[k->format % 3]);
        field_str("name", k->name);
        end_map();
    }
    end_list();
    key("extensions"), begin_map(), end_map();
    end_map();
}
