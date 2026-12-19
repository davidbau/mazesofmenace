/* livesnap-import.c — resume a game from a Livesnap record
 * (phase2/state/FIELDS.md).
 *
 * The mirror of c/livesnap.c: each read_* function here takes back what
 * the put_* function of the same name there writes, and the readers are
 * split the same way, one file per part of the record in
 * c/livesnap-import, included at the end of this file.  A resumed game starts
 * like a restored one (sys/unix/unixmain.c): instead of reading a save
 * file, livesnap_import() rebuilds NetHack's structures from the
 * record, in the order restore.c's dorecover() rebuilds them from a file:
 *
 *   1. the static set-up newgame() does (object and dungeon tables, role,
 *      artifacts), whose shuffles the record then overrides;
 *   2. the global part: hero, inventory, dungeon, knowledge, timers ...;
 *   3. every other level, built in memory and written to its level file
 *      (savelev), as restore does with the levels of a save file;
 *   4. the current level, then restore's closing steps (vision, display);
 *   5. last of all the PRNG states, so the work above draws nothing that
 *      counts.
 *
 * js/livesnap.js puts the record's bundle in a file for this to read and
 * checks the launch config against it first.
 */

#include "hack.h"
#include "isaac64.h"
#include "func_tab.h"
#include "wintty.h"
#include "livesnap-tables.h"
#include "livesnap.h"
#include <emscripten.h>
#include <unistd.h> /* access() */

#define IMPORT_PATH "/nh/livesnap-import.json"

extern void livesnap_set_worm(struct monst *, const coord *, int, long); /* worm.c */
extern boolean livesnap_plane_bubble_up;      /* mkmaze.c movebubbles()'s `up` */
extern struct bubble *livesnap_hero_bubble;   /* mkmaze.c's hero_bubble */

#include "livesnap-import/json-reader.c"
#include "livesnap-import/ruleset-keys.c"
#include "livesnap-import/entities-by-id.c"
#include "livesnap-import/terrain.c"
#include "livesnap-import/objects.c"
#include "livesnap-import/monsters.c"
#include "livesnap-import/remembered-glyphs.c"
#include "livesnap-import/presentation.c"
#include "livesnap-import/hero.c"
#include "livesnap-import/level.c"
#include "livesnap-import/identity-time-rng-player-flags.c"
#include "livesnap-import/dungeon.c"
#include "livesnap-import/knowledge.c"
#include "livesnap-import/progress.c"
#include "livesnap-import/fruits.c"
#include "livesnap-import/command-context.c"
#include "livesnap-import/history.c"
#include "livesnap-import/timers.c"
#include "livesnap-import/global-entities.c"
#include "livesnap-import/script-state-and-tutorial.c"
#include "livesnap-import/bundle.c"
