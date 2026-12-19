/* livesnap.c — Livesnap portable saves (phase2/state/FIELDS.md).
 *
 * A Livesnap record is the whole game at a command boundary, described by
 * meaning rather than by memory layout: the global part (hero, dungeon,
 * knowledge, RNG streams, command context, message history ...), one part
 * per generated level (map, rooms, monsters, objects, traps ...), and the
 * presentation part (what the message window and map show).
 *
 * livesnap_export() writes the "game" bundle of a record as JSON text,
 * reading NetHack's own structures; FIELDS.md names each wire field and the
 * C member it comes from.  The writers are in c/livesnap-export, one file
 * per part of the record (objects.c, monsters.c, hero.c, level.c ...),
 * included at the end of this file in order, and cite its sections.  Keys
 * of the ruleset (object, monster, property, skill names ...) come from
 * livesnap-tables.{h,c}, generated from the kit's registry.  The current
 * level is read live; every other level is written when the hero leaves it
 * (goto_level() calls livesnap_leave_level() before savelev()), as its
 * level file keeps it unchanged until he comes back.
 *
 * js/livesnap.js wraps the bundle into the session record;
 * livesnap-import.c is the way back.
 */

#include "hack.h"
#include "dlb.h"
#include "isaac64.h"
#include "func_tab.h"
#include "wintty.h"
#include "livesnap-tables.h"
#include "livesnap.h"
#include <emscripten.h>


/* ---- what this file uses before defining it ------------------------------ */

/* State NetHack keeps in function-static or file-static variables that a
   Livesnap record carries (sections 12.1, 12.2); collected here. */
struct livesnap_statics {
    int mkobj_trap_warnings;
    unsigned last_boulder_oid;
    long last_boulder_move, noise_move, wail_move, shk_follow_move,
        pick_complaint_move, returning_weapon_move, siege_move,
        cannibal_move;
    boolean noise_far, deferred_decor, whatdoes_intro, version_initialized,
        simple_options_help, cleaver_clockwise;
    int saved_hunger_category; /* -1: none pending */
    int unsafe_wait_count, unsafe_search_count, msg_recall_offset;
    const char *last_msg_kind;
    unsigned last_hider;
    int warn_artifact_count, autoselect_hint1, autoselect_hint2;
    int delayed_shape, last_decor, nwishes;
    char wishes[20][BUFSZ];
};

static const char *hunger_key(int);
static const char *level_name(int);
static void put_price_bounds(int);
static void put_level_memory(mapseen *);
static const char *oracle_key(int);
static void put_trait_set(const char *, unsigned long);
static void put_prize(const char *, unsigned, int);
static void put_lock_attempt(void);
static void put_generated_levels(void);
static void put_light_source(light_source *, boolean);
static void put_light_id(light_source *);
static void put_timer(timer_element *);
static void put_terrain_flag_state(int, int);
static const char *const engraving_types[] = { "", "dust", "engraving",
                                                "burn", "mark", "blood",
                                                "headstone" };
static unsigned long long game_seed(void);
extern boolean livesnap_quest_text_loaded(void);   /* questpgr.c */
static void value_message_window(void);
static struct livesnap_statics *livesnap_statics(void);
extern long livesnap_align_oldmoves;
extern s_level *livesnap_align_lev;
extern int livesnap_worm_segments(int, coord *, int, long *);  /* worm.c */
extern int livesnap_oracle_index(int);                         /* rumors.c */
extern NhRegion *livesnap_region(int);                       /* region.c */
extern int ext_like_otyp(int);                 /* ext.c */
static void put_map_descriptions(void);
static void put_water_level(void);
static void put_object_discoveries(void);
static void put_egg_knowledge(void);
static void put_monster_vitality(void);
static void put_tutorial(void);
extern boolean livesnap_plane_bubble_up;
extern struct bubble *livesnap_hero_bubble;
extern int ext_like_mndx(int), ext_added_type(int, int); /* ext.c */

#include "livesnap-export/json-writer.c"
#include "livesnap-export/names.c"
#include "livesnap-export/identity-time-rng-player.c"
#include "livesnap-export/gameplay-flags.c"
#include "livesnap-export/remembered-glyphs.c"
#include "livesnap-export/ownership.c"
#include "livesnap-export/objects.c"
#include "livesnap-export/monsters.c"
#include "livesnap-export/hero.c"
#include "livesnap-export/terrain.c"
#include "livesnap-export/level.c"
#include "livesnap-export/light-sources.c"
#include "livesnap-export/dungeon.c"
#include "livesnap-export/knowledge.c"
#include "livesnap-export/progress.c"
#include "livesnap-export/static-overlays.c"
#include "livesnap-export/command-context.c"
#include "livesnap-export/history.c"
#include "livesnap-export/helpers.c"
#include "livesnap-export/global-document.c"
#include "livesnap-export/script-state-and-tutorial.c"
#include "livesnap-export/presentation.c"
#include "livesnap-export/other-levels.c"
#include "livesnap-export/bundle.c"
#include "livesnap-export/process-facts-and-statics.c"
#include "livesnap-export/module-extensions.c"
