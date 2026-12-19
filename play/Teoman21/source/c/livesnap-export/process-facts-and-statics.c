/* ---- process facts and statics ------------------------------------------ */

/* Function statics a record carries.  The JS build keeps them at file
   scope, here, and each site names its own (eat.c: `#define ate_brains
   livesnap_ate_brains`, and so on). */
long livesnap_ate_brains, livesnap_pickmovetime, livesnap_msgmv, livesnap_do_not_annoy;
long livesnap_align_oldmoves;       /* makemon.c align_shift() */
s_level *livesnap_align_lev;
unsigned livesnap_save_hs;
boolean livesnap_saved_hs, livesnap_clockwise, livesnap_whatdoes_once;
int livesnap_mvl_change;
boolean livesnap_plane_bubble_up;      /* mkmaze.c movebubbles()'s `up` */
struct bubble *livesnap_hero_bubble;   /* mkmaze.c's hero_bubble */
extern const char *livesnap_wish_history(int); /* zap.c */

static struct livesnap_statics statics;

/* the last message kinds (iflags.last_msg, enum plnmsg_types) */
static const char *const msg_kinds[] = {
    "none", "one item here", "tower of flame", "caught in explosion",
    "enveloped in gas", "object glows", "object name only", "okay do not die",
    "back on ground", "growl", "hide under", "monster removes item",
    "not a specific message"
};

/* Sections 12.1 and 12.2's process facts, from where NetHack keeps them. */
static struct livesnap_statics *
livesnap_statics(void)
{
    struct livesnap_statics *st = &statics;
    struct WinDesc *cw = wins[WIN_MESSAGE];
    const char *w;

    st->mkobj_trap_warnings = gm.mkot_trap_warn_count;
    st->last_boulder_oid = gb.bldrpush_oid;
    st->last_boulder_move = gb.bldrpushtime;
    st->noise_move = gn.noisetime, st->noise_far = gf.far_noise;
    st->wail_move = gw.wailmsg;
    st->shk_follow_move = gf.followmsg;
    st->pick_complaint_move = livesnap_pickmovetime;
    st->returning_weapon_move = livesnap_do_not_annoy;
    st->siege_move = livesnap_msgmv;
    st->cannibal_move = livesnap_ate_brains;
    st->deferred_decor = iflags.defer_decor;
    st->last_decor = iflags.prev_decor;
    st->whatdoes_intro = livesnap_whatdoes_once;
    /* get_lua_version() fills gl.lua_ver the first time #version runs */
    st->version_initialized = gl.lua_ver[0] != 0;
    st->simple_options_help = gs.simple_options_help;
    st->cleaver_clockwise = livesnap_clockwise;
    st->saved_hunger_category = livesnap_saved_hs ? (int) livesnap_save_hs : -1;
    st->unsafe_wait_count = gd.did_nothing_flag;
    st->unsafe_search_count = ga.already_found_flag;
    /* ^P's cursor (maxcol) behind the next history slot (maxrow) */
    st->msg_recall_offset = (cw && cw->rows)
                                ? (cw->maxrow - cw->maxcol + cw->rows) % cw->rows
                                : 0;
    st->last_msg_kind = (iflags.last_msg >= 0
                         && iflags.last_msg < SIZE(msg_kinds))
                            ? msg_kinds[iflags.last_msg] : "none";
    st->last_hider = gl.last_hider;
    st->warn_artifact_count = gw.warn_obj_cnt;
    st->autoselect_hint1 = ga.A_first_hint;
    st->autoselect_hint2 = ga.A_second_hint;
    st->delayed_shape = livesnap_mvl_change;
    for (st->nwishes = 0; st->nwishes < SIZE(st->wishes)
                          && (w = livesnap_wish_history(st->nwishes)) != 0;
         st->nwishes++)
        Strcpy(st->wishes[st->nwishes], w);
    return st;
}

static unsigned long long
game_seed(void)
{
    const char *s = getenv("NETHACK_SEED");

    return s ? strtoull(s, (char **) 0, 10) : 0ULL;
}


/* the text visible in the message window: its rows 0..cury from the
   screen, trailing blanks dropped, joined by newlines, each character as
   the screen shows it (FIELDS.md "Presentation and the top line") */
static void
value_message_window(void)
{
    struct WinDesc *cw = wins[WIN_MESSAGE];
    int r, c, len, last = cw ? cw->cury : 0;

    emit_separator();
    emit("\"");
    for (r = 0; r <= last && r < 24; r++) {
        for (len = 80; len > 0 && nomux_buf[r][len - 1].ch == ' '; len--)
            continue;
        if (r)
            emit_char('\n');
        for (c = 0; c < len; c++)
            emit_char(shown_char(&nomux_buf[r][c]));
    }
    emit("\"");
}
