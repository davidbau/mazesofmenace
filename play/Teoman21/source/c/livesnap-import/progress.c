/* ---- 11.3: progress ------------------------------------------------------------ */

extern void livesnap_set_artifact_bits(int, const boolean *);   /* artifact.c */
extern void livesnap_set_oracles(const int *, int);              /* rumors.c */
extern void livesnap_set_artifact_discovered(int, int);

static void
read_progress(struct jv *p)
{
    struct jv *q = json_member(p, "quest"), *arts = json_member(p, "artifacts"),
              *vit = json_member(p, "monsterVitality"), *v, *k;
    static const char *const formats[] = { "killed by an", "killed by",
                                           "no prefix" };
    static const char *const bit_names[] = {
        "exists", "found", "gift", "wish", "named", "viaDip",
        "levelDefined", "bones", "randomlyGenerated"
    };
    struct kinfo **ktail;
    const char *s;
    int i, b;

    svq.quest_status.first_start = get_bool(q, "firstHomeReached");
    svq.quest_status.met_leader = get_bool(q, "metLeader");
    svq.quest_status.not_ready = get_int(q, "readinessRejections");
    svq.quest_status.pissed_off = get_bool(q, "leaderAngry");
    svq.quest_status.got_quest = get_bool(q, "questAssigned");
    svq.quest_status.killed_leader = get_bool(q, "leaderKilled");
    svq.quest_status.first_locate = get_bool(q, "firstLocateReached");
    svq.quest_status.met_intermed = get_bool(q, "metIntermediary");
    svq.quest_status.got_final = get_bool(q, "finalQuestAssigned");
    svq.quest_status.made_goal = get_int(q, "goalVisits");
    svq.quest_status.met_nemesis = get_bool(q, "metNemesis");
    svq.quest_status.killed_nemesis = get_bool(q, "nemesisKilled");
    svq.quest_status.in_battle = get_bool(q, "fightingNemesis");
    svq.quest_status.cheater = get_bool(q, "cheatingDetected");
    svq.quest_status.touched_artifact = get_bool(q, "touchedArtifact");
    svq.quest_status.offered_artifact = get_bool(q, "offeredArtifact");
    svq.quest_status.got_thanks = get_bool(q, "receivedThanks");
    svq.quest_status.ldrgend = key_index_in(LSK_GENDER, 4, get_str(q, "leaderGender"));
    svq.quest_status.nemgend = key_index_in(LSK_GENDER, 4, get_str(q, "nemesisGender"));
    svq.quest_status.godgend = key_index_in(LSK_GENDER, 4, get_str(q, "deityGender"));
    svq.quest_status.leader_is_dead = get_bool(q, "leaderDead");
    svq.quest_status.leader_m_id = (unsigned) id_number(json_member(q, "leader"));
    for (i = 0; i < jlen(arts); i++) {
        boolean bits[9];
        int a = artifact_of(arts->keys[i]);

        for (b = 0; b < 9; b++)
            bits[b] = get_bool(&arts->v[i], bit_names[b]);
        if (a > 0)
            livesnap_set_artifact_bits(a, bits);
    }
    v = json_member(p, "artifactDiscoveryOrder");
    for (i = 0; i < NROFARTIFACTS + EXT_MAX_ARTS; i++)
        livesnap_set_artifact_discovered(i, i < jlen(v) ? artifact_of(jstr(json_element(v, i)))
                                                   : 0);
    read_monster_vitality(vit);
    if ((s = get_str(p, "castleTune")) != 0)
        Strcpy(svt.tune, s);
    /* the oracles still to tell, by their place in the oracle file */
    v = json_member(p, "remainingOracles");
    {
        int *idx = (int *) alloc((unsigned) (jlen(v) + 1) * sizeof (int));

        for (i = 0; i < jlen(v); i++) {
            const char *key = jstr(json_element(v, i));

            idx[i] = !key ? -1 : !strcmp(key, "scornful oracle") ? 0
                     : !strncmp(key, "oracle ", 7) ? atoi(key + 7) : -1;
        }
        livesnap_set_oracles(idx, jlen(v));
        free(idx);
    }
    k = json_member(p, "immediateKiller");
    svk.killer.name[0] = 0;
    if (k->t == 'o') {
        svk.killer.format = key_index_in(formats, 3, get_str(k, "format"));
        Strcpy(svk.killer.name, (s = get_str(k, "name")) ? s : "");
    }
    ktail = &svk.killer.next;
    for (i = 0; i < jlen(json_member(p, "delayedKillers")); i++) {
        struct kinfo *ki = (struct kinfo *) alloc(sizeof *ki);

        k = json_element(json_member(p, "delayedKillers"), i);
        (void) memset(ki, 0, sizeof *ki);
        ki->id = key_index(LSK_PROPERTY, get_str(k, "property"));
        ki->format = key_index_in(formats, 3, get_str(k, "format"));
        Strcpy(ki->name, (s = get_str(k, "name")) ? s : "");
        *ktail = ki, ktail = &ki->next;
    }
}
