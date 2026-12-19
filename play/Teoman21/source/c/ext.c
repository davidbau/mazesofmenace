/* ext.c — the C side of the Phase II JavaScript extension host.
 *
 * phase2/extensions/API.md defines the interface: an extension module
 * (JavaScript) adds object, monster and artifact types, replaces the
 * Sokoban branch with levels of its own, listens to game events and calls
 * operations on the game.  js/extensions.js loads the modules and builds
 * each one's `api`; this file is what that `api` reaches inside NetHack:
 *
 *   1. the module listing, the `?` selector and the #version line;
 *   2. loading the enabled modules when a game starts;
 *   3. the module types, appended to mons[], objects[] and artilist[];
 *   4. the replacement branch: dungeon.lua's Sokoban entry, the names the
 *      game prints for it, and the level builders, which run where a
 *      level's .lua script would and reach des.* through NetHack's Lua;
 *   5. map descriptions;
 *   6. each module's saved state (api.state), kept here in game memory so
 *      that undo and saves carry it;
 *   7. hooks: NetHack calls ext_hook_*() at the places API.md names, and
 *      the listeners run in JavaScript while the game waits;
 *   8. the operations (api.*), exported to JavaScript as ext_op_*().
 *
 * Calls between the two sides: C asks JavaScript through EM_JS functions
 * (js_ext_*), synchronous ones for data and Asyncify ones (EM_ASYNC_JS)
 * for anything that runs module code, which may prompt and so read keys.
 * JavaScript calls the exported ext_* functions; js/extensions.js wraps
 * those that can read keys so that the game can pause inside them too.
 * Structured results go back as JSON text (ext_json()).
 *
 * Nothing here runs unless a module is configured: an ordinary game takes
 * none of these paths.
 *
 * The parts, in the order above, are the files of c/ext, included at the
 * end of this file.
 */

#include "hack.h"
#include "sp_lev.h"
#include "wintty.h"
#include <emscripten.h>

#define EXT_MAX_MODULES 8
#define EXT_MAX_LEVELS 5

#include "ext/javascript-side.c"
#include "ext/json-out.c"
#include "ext/listing-and-mods-option.c"
#include "ext/loading.c"
#include "ext/module-types.c"
#include "ext/replacement-branch.c"
#include "ext/level-builders.c"
#include "ext/map-descriptions.c"
#include "ext/module-state.c"
#include "ext/views.c"
#include "ext/queries.c"
#include "ext/hooks.c"
#include "ext/printing-and-asking.c"
#include "ext/monsters-by-id.c"
#include "ext/permute-rectangles.c"
#include "ext/reflections.c"
#include "ext/objects-by-id.c"
#include "ext/object-operations.c"
#include "ext/moving-hero-and-monsters.c"
#include "ext/monster-api.c"
#include "ext/map-changes.c"
#include "ext/other-hooks.c"
#include "ext/module-types-in-rules.c"
#include "ext/save-files.c"
#include "ext/livesnap.c"
