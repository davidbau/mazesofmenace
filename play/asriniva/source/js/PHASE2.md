# Reading the Phase II changes

This guide maps every Phase II feature of this port to the files and
functions that implement it. The port runs NetHack's C logic translated to
JavaScript over a simulated C heap. Most files therefore come in families, and
only some members of a family run in Phase II. Read section 1 first. It tells
you which copy of a function is the live one.

The four Phase II features:

| Feature | Start reading at | Section |
|---|---|---|
| Judge adapter: `createSession`, `importLivesnap`, `step`, `exportLivesnap`, `close` | `phase2-adapter.mjs` | 2 |
| Undo and redo (`^Z`, `#undo N`, `#redo N`, option `undo`) | `phase2-adapter.mjs` (`restore`, `restoreRuntime`, `onHistoryCommand`), `js/nethack/command-checkpoint.js` (`captureCommand`) | 3 |
| Livesnap portable saves | `js/nethack/livesnap-export.js` (`serializeLivesnap`), `js/nethack/livesnap-import.js` (`validateLivesnap`, `restoreLivesnap`) | 4 |
| JavaScript extension host (Quendor) | `js/nethack/extensions.js` (`createExtensionCatalogue`), `js/nethack/extension-state.js` (`installExtensions`), `js/nethack/extension-game.js` (`extensionGame`) | 5 |
| Updated NetHack C (upstream commits and the 45 curated fixes) | the live file of the C module, from the table in section 6.1 | 6 |

---

## 1. Directory map: which copy is live

| Path | What it holds | Phase II role |
|---|---|---|
| `phase2-adapter.mjs` | Session object, observation, undo history, export cache | New. The judge's entry point. |
| `js/nethack/livesnap-*.js` | Livesnap export and import, one file per area of `phase2/state/FIELDS.md` | New. |
| `js/nethack/extension-*.js`, `js/nethack/extensions.js`, `js/nethack/map-descriptions.js` | Extension host | New. |
| `js/nethack/command-checkpoint.js` | Native snapshot taken at a command boundary, used by undo | New. |
| `js/nethack/native/*.js` | Readable generated JavaScript for C modules. Each file holds a `createNativeX(C)` factory whose functions keep the C names. | **Live code for the C modules in section 6.1, first table.** Most upstream fixes for those modules are here. |
| `js/nethack/native/address/*.js` | Generated "address kernels" for cmd, detect, display, dothrow, dungeon, invent, mkobj, pickup, shk, sp_lev (plus small edits to mklev, mkmaze, muse, pray). Struct fields are numbered accessors such as `R125(obj)` and `W7(addr, v)`. | Runtime form of `js/ported/<same name>.js`. **Read the `js/ported` file instead.** It is the generator's input and carries the same fix with field names. |
| `js/ported/*.js` | Phase I translation, one file per C source file | Live for modules not listed in section 6.1, first table. For the modules in that table the file is unchanged since Phase I and **lacks the Phase II fixes**. The functions changed in Phase II run from the native copy. |
| `js/nethack/bindings/*.js` | Per-module C environments: field layouts, macros such as `Is_box`, glue between a module and the heap | Small hooks for extension types, such as `services.extensionBox`, and new helpers such as `copyWornObject`. |
| `js/nethack/*.js` (other) | Environment adapters that connect a module to the C runtime, such as `options.js`, `commands.js`, `turn-loop.js`, `terminal-input.js` | Phase II hooks: the `undo` option, history commands, extension dispatch. |
| `js/nethack/game-asset-updates.json` | Line edits applied to NetHack's Lua and text data files when they are loaded | Upstream data changes (Lua levels, `nhcore.lua`, `themerms.lua`). |
| `js/lua/` | Lua 5.4 interpreter used for level scripts | Upstream Lua fixes (`lua-sandbox.js` sits in `js/nethack`), checkpoint support for undo (`object-graph.js`, `abi.js`). |
| `js/c-runtime/` | Heap, libc, allocation and scanf emulation | Allocation tracking for undo, small libc fixes. |
| `js/libraries/regex/posix.js` | POSIX regular expressions for `MSGTYPE`, `MENUCOLOR` and autopickup patterns | Upstream regex behavior. |
| `js/vendor/es-module-lexer/` | ES module import scanner | Used by `extension-loader.js` to load module files from memory. |

Naming rule for the renamed live copies: `mon.c` is in
`js/nethack/native/monster-lifecycle.js`, `hack.c` in
`js/nethack/native/hero-movement.js`, `monmove.c` in
`js/nethack/native/monster-movement.js` and `rnd.c` in
`js/nethack/native/rng.js`. Other native files keep the C file's name.

---

## 2. How a judged session runs (`phase2-adapter.mjs`)

```
createSession(config, {storage})            importLivesnap(record, config, {storage})
        |                                           | validateLivesnap(record, config)   (livesnap-import.js)
        +------------------> openSession(config, context, checkpoint, saved)
                                   | prepareRecorderLaunch      (js/standalone-recorder-adapter.js)
                                   | advance()  runs NetHack until it reads a key
                                   v
                         sessionHandle({ step, exportLivesnap, close })
```

- `openSession` builds one game. `prepareRecorderLaunch` turns `config` (seed,
  datetime, tzOffset, nethackrc, unix_username, configfile_path) into a
  program with a virtual filesystem and the pinned recording profile
  (`js/recording-profile.js`, `phase2RecordingProfile`).
- NetHack runs synchronously until it asks for a key. The adapter's
  `readKey(isCommand)` hook supplies the next key from `keys`. When no key
  is left it throws `waiting`. That unwinds the C stack and the session
  reports the observation. `isCommand` is true for the first key of a
  command, read by `parse()` in `cmd.c` through `commandInput.read`
  (`js/nethack/program.js`). That gives `phase: 'command'`. Any other read
  gives `'prompt'`.
- `step(key)` appends the key and calls `advance()` again
  (`stepFromBoundary`). If an earlier read predicted the key, for example a
  `--More--` dismissal, `answerQueuedPrompt` consumes it instead.
- `observe()` builds `{phase, turn, screen, rng, animationFrames}`.
  `screen` comes from the shadow terminal frame (`decodeFrame` in
  `js/phase2-observation.js`). `rng` is the list `env.rngCalls`. The PRNG
  observer in `openSession` fills it with canonical strings such as
  `rn2(10)=4`. Display-only draws are not added.
- `exportLivesnap()` works only at `phase === 'command'`. It brings the live
  game to the selected history point, then calls `exportCache.capture`, which
  calls `serializeLivesnap` (section 4). Exports are cached per history point
  (`livesnapCache`, about 12 MiB).
- `close()` writes the virtual files to `storage` under
  `vfs:/teleport-standalone-state.json` and frees every runtime.

---

## 3. Undo and redo

Rules: `phase2/UNDO.md`. Undo answers instantly from saved views. The native
game is rewound lazily, when the next move or an export needs it.

### 3.1 History

- `history` (in `openSession`) is an array of command boundaries. Each entry
  holds `end` (offset into the input `timeline`), `turn`, `frame` (screen),
  `rng` (PRNG call count), `files` (virtual files), `rc` and `options` (the
  options file revision), `numberPad` and `undoKey`.
- `commitCommandBoundary` appends one entry each time the game reaches
  `parse()` after a move, free moves such as `i` or `^R` included. It keeps
  `limit + 1` entries, so `limit` moves can be undone. `limit` is
  `config.historyLimit ?? 100` and is checked to be an integer in 1..250.
- `position` is the selected entry. `restore(delta)` moves it, clamped to
  the retained range, and returns that entry's saved screen with `rng: []`
  and no animation frames.

### 3.2 Controls

| Input | Where it is recognized | Effect |
|---|---|---|
| `^Z` (or `^Y` when `number_pad:-1` swaps y and z), optionally after a count such as `87^Z` | `controlUndo(point, key)` in the adapter, called by `stepFromBoundary` | `restore(-count)` |
| `#undo N`, `#redo N` | `state.submitHistoryLine` in `js/nethack/terminal-input.js` parses the extended-command line with `/^(undo\|redo)(?: (\d+))?$/i` and calls `environment.onHistoryCommand` | `restore(-N)` or `restore(+N)` |
| bare `#undo`, `#redo` | command-table rows `undo` and `redo` (`js/ported/cmd.js` table rows, added to the ABI by `addBuyUndoRedoCommands` in `js/nethack/bindings/cmd.js`). Their handlers `doundo` and `doredo` are registered in `js/nethack/commands.js` and call `onHistoryCommand(action, 1)`. | one step |
| `Esc`, empty `Enter` or a cancelled `extmenu` at the `#` prompt | `submitHistoryLine` calls `onHistoryCommand('cancel')` | keeps history and the redo tail |

`onHistoryCommand(action, count)` (adapter) computes the move and throws
`navigation`. That unwinds the C command, and `restore` selects the view.

### 3.3 Option `undo`

- `js/nethack/options.js` (`enableOptions`) inserts boolean option `undo`
  into NetHack's option table at the index of `use_darkgray`, shifting later
  `opt_` indexes by one. It allocates its byte as `options.undo` and defines
  `environment.undoEnabled()`.
- The menu row and the description `"^Z, #undo and #redo take back moves"`
  are in `js/ported/options-data.js`.
- When undo is off, `commitCommandBoundary` stores `undoKey: false`. `^Z`
  then reaches NetHack's own suspend command ("Suspend command not
  available."). A bare `#undo` or `#redo` reaches `onHistoryCommand`, which
  moves 0 entries when `undoKey` is false. `submitHistoryLine` declines
  `#undo N` while `undoEnabled()` is false. History is still recorded.
- Livesnap stores the setting as `settings.historyEnabled`.
  `restoreLivesnap` writes it back to `options.undo`.

### 3.4 New moves after an undo, and the undo conduct

- A key typed while `position` is not the newest entry starts a branch:
  `stepFromBoundary` sets `branchStart` to the boundary's input offset.
- `readKey` increments `u.uconduct.reserved1` when the game reads the first
  key of the branch. Replays of an already committed branch increment it
  again at the offsets in `conductMarks`, so a replay rebuilds the same
  count.
- When the branch reaches the next command boundary, `commitCommandBoundary`
  pops the redo tail (`forgetPoint`) and records the branch in
  `conductMarks`. A redo before that point (`restore(+N)`) plays the undone
  moves forward again.

### 3.5 Rewinding the native game

- `rememberCommand(point)` stores a checkpoint for a boundary:
  `captureCommand(program)` in `js/nethack/command-checkpoint.js` returns a
  restore function. The checkpoint holds the heap in 384-byte pages
  (`captureHeapRange`), sharing unchanged pages with the previous
  checkpoint. It also holds the allocation map (`trackAllocations`), the
  PRNG state (`copyRngState`), open file positions, Lua state, tty message
  history, wish history and the extension module's state
  (`env.extensions.captureCommand`).
- `restoreRuntime()` runs before the next move or an uncached export. It
  takes the newest checkpoint at or before the target (`nearest`) and calls
  `rewindCommand`. If none fits, `restart()` launches a fresh game, or
  re-imports the Livesnap record through `enterCheckpoint`, and replays the
  keys of `timeline` up to the target.
- A level change writes level files and can make older checkpoints of the
  same runtime unusable. `retainRuntime` and `spareGame` keep a second
  runtime for that case.
- Undo and redo across an extension call reuse recorded module answers: the
  adapter's `journal` and `createCallbackHistory`
  (`js/nethack/extension-callback-history.js`) replay a callback's effects
  without calling the module again (`canReplayEffect`).

---

## 4. Livesnap

Spec: `phase2/state/FIELDS.md`. The record is
`{format:'mazes-phase2-session-3', config, settings, game}`. `game` is a
`nethack-livesnap-bundle-1` with a `manifest` and `parts`: one `global`
document, one `presentation` document and one level document per visited
level.

### 4.1 Export: `serializeLivesnap(program, config, options)` (`livesnap-export.js`)

1. `collectLevel` reads the current level (`exportLevel` in
   `livesnap-level.js`), its monsters, objects, traps and engravings
   (`readEntities` in `livesnap-entities.js`), and its timers and light
   sources (`exportQueues` in `livesnap-queues.js`).
2. Other visited levels come from `env.livesnapLevels`. `enableLevelCapture`
   fills that map with `env.captureDepartingLevel` each time the hero leaves
   a level, because their memory is then only in level files.
3. The global document is assembled from `transferWorld` and `transferPlayer`
   (`livesnap-world.js`), `transferHero` (`livesnap-hero.js`), `readRng`
   (`livesnap-state.js`), `readHistory` (`livesnap-presentation.js`),
   `readOptions` (`livesnap-options.js`), `readContext`
   (`livesnap-context.js`), the Lua callback state (`transferCallbacks`,
   `livesnap-tutorial.js`) and the module state
   (`env.extensions.exportState()` under
   `extensions['ai.mazesofmenace.phase2.modules.v1']`).
4. `linkMonsterAttachments` turns leash and attachment pointers into
   `$ref` links between parts and lists `manifest.requirements`.
5. `config` keeps only the launch fields. `jsModules` is included only when
   a module is enabled.

### 4.2 Import: `validateLivesnap` then `restoreLivesnap` (`livesnap-import.js`)

- `validateLivesnap(record, config)` checks the envelope with closed key
  sets (`closed`), that the saved config equals the launch config (seed,
  datetime, tzOffset defaulting to 0, nethackrc, unix_username,
  configfile_path), that the modules match in order and bytes (`sameModule`
  from `extension-loader.js`), the ruleset (`NetHack 5.0.0 upstream`) and
  the part references. It throws `TypeError('Invalid Livesnap: …')` before
  any game is allocated.
- `restoreLivesnap(program, saved, record)` calls `installLivesnapCore`,
  which works in this order:
  1. `initializeRuntime`: `early_init`, `choose_windows('tty')`,
     `initoptions`, tty windows, `vision_init`.
  2. Extension modules (`selectFromMenu`, `installNativeTypes`,
     `restoreState`).
  3. Player, birthday, clock and identity counters, then `getlock`.
  4. Lua scripts (`installScripts`) and the dungeon, knowledge and progress
     state (`transferWorld`).
  5. Inactive levels: `installInactiveLevels` writes each one with the game's
     own `savelev` into a level file.
  6. The current level: `writeEntities`, `importLevel`, `transferHero` and
     `importQueues`.
  7. Vision is recomputed. `writeRng` restores every PRNG stream last.

  It then restores options (`writeOptions`), the command context
  (`writeContext`) and the presentation: the message history, status line
  and drawn map (`importPresentation`).
- Import starts a fresh undo history at the restored boundary
  (`openSession` is called with the checkpoint).

### 4.3 Which file owns which FIELDS.md section

| FIELDS.md section | File | Functions |
|---|---|---|
| 0, 2 Envelope, manifest, parts | `livesnap-export.js`, `livesnap-import.js` | `serializeLivesnap`, `validateLivesnap` |
| 3 Common records; enums, ids, RNG, text | `livesnap-state.js`, `livesnap-codec.js` | `enums`, `refId`, `entityLink`, `readRng`, `writeRng`, `encodeNativeText`, `record`, `slots` |
| 4.4 `RngState` | `livesnap-state.js` | `readRng`, `writeRng` |
| 4.5 `PlayerIdentity`, 11 Dungeon, knowledge, progress, overlays | `livesnap-world.js` | `transferPlayer`, `transferWorld`, `transferDiscoveries` |
| 4.6 `GameplayFlags`, options and key bindings | `livesnap-options.js`, `livesnap-menu-options.js`, `livesnap-symbol-options.js`, `livesnap-custom-glyphs.js` | `readOptions`, `writeOptions`, `transferMenuOptions`, `transferSymbolOptions` |
| 5 Hero | `livesnap-hero.js` | `transferHero`, `transferSpells` |
| 6 Monsters, 7 Objects | `livesnap-entities.js` | `readEntities`, `writeEntities`, `typeKey` |
| 8 Level document, map, rooms | `livesnap-level.js` | `exportLevel`, `transferMap`, `transferFeatures` |
| 9.1-9.3 Traps, engravings, stairs; 9.8 cemetery, shop damage | `livesnap-level.js` | `transferFeatures`, `transferCemetery` |
| 9.4 Light sources, 9.5 Timers, 10.3 Scheduler | `livesnap-queues.js` | `exportQueues`, `importQueues`, `collectTimers` |
| 9.7 Regions, 9.10 water-level bubbles | `livesnap-regions.js` | `exportRegions`, `importRegions`, `exportBubbles`, `importBubbles` |
| 11.5 `ScriptState`, 11.6 Tutorial | `livesnap-tutorial.js` | `transferCallbacks`, `transferTutorialSuspension` |
| 12.1 Command context | `livesnap-context.js` | `readContext`, `writeContext` |
| 12.2 History, presentation (screen, messages, status) | `livesnap-presentation.js`, `livesnap-glyph.js` | `readHistory`, `exportPresentation`, `importPresentation` |
| 4.1.1 Module state and map descriptions | `extensions.js`, `map-descriptions.js` | `exportState`, `restoreState`, `readMapDescriptions`, `installMapDescriptions` |
| Registered extension keys | `livesnap-extensions.js` | `snap`, `registeredExtensions` |

A function named `transferX(env, value, …)` both exports and imports. It
reads native state into a wire record when no value is given (or its
`importing` flag is false) and writes the record back otherwise. Field
tables such as `questFields = {flags: {metLeader: 'met_leader', …}}` map
wire names (left) to C struct members (right).

---

## 5. Extension host

Spec: `phase2/extensions/API.md`. Module example:
`phase2/extensions/quendor/`.

| Step | File | Function |
|---|---|---|
| List the modules in `config.jsModules`, read each `module.json`, apply the `mods` option and the `?` selection menu | `js/nethack/extensions.js` | `createExtensionCatalogue`, `select`, `showExtensionMenu`, `enabledConfig` |
| Load module code from memory: rewrite relative `.mjs` imports to `data:text/javascript` URLs, then `import()` | `js/nethack/extension-loader.js` | `buildExtensionImports`, `entryURL`, `resolvePath` |
| Validate `notices`, `content` and `definition`, call `install(api)`, register `api.on(event, callback)` listeners, keep `api.state` | `js/nethack/extension-state.js` | `installExtensions`, `stopsListenerLoop`, `exportState`, `restoreState` |
| Add module objects, monsters and artifacts to NetHack's native tables (`objects[]`, `mons[]`), including types made `like` a native one | `js/nethack/extension-types.js` | `installNativeTypes` |
| Replace Sokoban in the dungeon | `js/nethack/extension-dungeon.js` | `replacementBranch`, `initializeExtensionDungeon` |
| Build module levels (`api.des.*`, `api.selection.*`) | `js/nethack/extension-build.js`, `js/nethack/extension-permute.js` | `buildExtensionLevel`, `runtimeDes`, `permuteRectangles` |
| Runtime API: hero, messages, `passage`, `yn`, `teleport`, monsters, objects, map | `js/nethack/extension-game.js`, `js/nethack/extension-map.js`, `js/nethack/extension-objects.js` | `extensionGame` (its `api` object), `nativeGameEffects`, `extensionMap`, `extensionObjectActions` |
| Level transfers requested by a module | `js/nethack/extension-travel.js` | `extensionTransfer`, `resolvePlace` |
| Map descriptions (`api.map` labels, Livesnap `map-descriptions.v1`) | `js/nethack/map-descriptions.js` | `setMapDescription`, `captureMapDescriptions` |
| Module state in NetHack save files, kept stashes | `js/nethack/extension-save.js`, `js/nethack/extension-stash.js` | `attachExtensionSave`, `captureStashes` |
| Record callbacks and their effects for undo and replay | `js/nethack/extension-callback-history.js`, adapter `attachExtensions` | `createCallbackHistory`, `canReplayEffect` |

### 5.1 Event dispatch

`installExtensions` keeps listeners in `hooks`. `extensionGame` returns
`dispatch(event, payload)`, which calls the listeners in module order.
Stopping rules (`extension-state.js`):

- `firstFalseStops`: `cmd_before`, `hero_step`, `hero_kick`, `hero_climb`,
  `pick_lock`, `monster_action` and others. The first listener that returns
  `false` stops the loop and cancels the action.
- `firstTrueStops`: `chat`, `monster_lifesave`.
- `firstStringStops`: `door_message`. A string replaces the message.
- `everyListenerRuns`: `hero_bump`, `pickup`, `monster_killed`,
  `level_leave`, `level_travel`, `end_turn`.
- `object_used` stops only for the `apply`, `dip`, `invoke` and `read`
  hows.

Where the engine raises each event:

| Event | Call site |
|---|---|
| `hero_step`, `hero_bump` | `js/nethack/native/hero-movement.js` (`domove_core`, through `C.extensionMove`), `js/nethack/movement.js` |
| `hero_kick` | `js/nethack/dokick.js` |
| `hero_climb` | `js/nethack/do-lifecycle.js` |
| `level_leave`, `level_travel` | `js/nethack/native/do.js` (`goto_level`) |
| `cmd_before` | `js/nethack/commands.js` |
| `end_turn` | `js/nethack/turn-loop.js` |
| `door_message` | `js/ported/door-trap.js` |
| `pickup`, `chat`, `pick_lock`, `hero_attack_monster`, `monster_attack_hero`, `monster_killed`, `monster_lifesave`, `monster_action`, `object_used` | `env.extension*` hooks installed by `installNativeEvents` in `extension-game.js` and called from the matching native module |

An asynchronous listener suspends the C command. The adapter's
`ExtensionWait` and `suspend` throw out of the engine, await the promise,
then replay the command with the recorded answers (`journal`).

---

## 6. Updated NetHack C: upstream commits and curated fixes

Reference: `phase2/BUGFIXES.md` (1,197 upstream commits after 5.0.0 plus 45
curated fixes, pinned at `f08b2abe3`). Find the C function, then read its
live JavaScript copy.

### 6.1 Live file for each C source file

Modules whose live code is in `js/nethack/native/`. The `js/ported` file of
the same name still holds the Phase I bodies, without the fixes:

| C file | Live file |
|---|---|
| `mon.c` | `js/nethack/native/monster-lifecycle.js` |
| `hack.c` | `js/nethack/native/hero-movement.js` |
| `monmove.c` | `js/nethack/native/monster-movement.js` |
| `rnd.c` | `js/nethack/native/rng.js` |
| `alloc.c`, `apply.c`, `botl.c`, `do.c`, `do_name.c`, `dog.c`, `dogmove.c`, `eat.c`, `engrave.c`, `getpos.c`, `glyphs.c`, `hacklib.c`, `light.c`, `mhitu.c`, `mondata.c`, `objnam.c`, `pline.c`, `selvar.c`, `sounds.c`, `stairs.c`, `steed.c`, `termcap.c`, `topl.c`, `track.c`, `uhitm.c`, `vault.c`, `vision.c`, `wintty.c` | `js/nethack/native/<name>.js` |
| `trap.c` | both `js/ported/trap.js` and `js/nethack/native/trap.js` carry the fixes |

Modules with a generated address kernel. Read `js/ported/<name>.js`, the
readable source of `js/nethack/native/address/<name>.js`:

`cmd.c`, `detect.c`, `display.c`, `dothrow.c`, `dungeon.c`, `invent.c`,
`mkobj.c`, `pickup.c`, `shk.c`, `sp_lev.c`.

All other C files (`zap.c`, `lock.c`, `pager.c`, `options.c`, `priest.c`,
`dbridge.c`, `steal.c`, `polyself.c`, `insight.c`, `potion.c`, `mkroom.c`,
`restore.c`, `save.c`, `spell.c`, `allmain.c`, `nhlua.c`, `iactions.c`,
`teleport.c`, `mkmaze.c` and the rest): `js/ported/<name>.js`.

Lua and text data (`nhcore.lua`, `themerms.lua`, level files):
`js/nethack/game-asset-updates.json` stores `{at, old, new}` line edits
applied when the file is loaded.

### 6.2 Recording-build differences (`phase2/BUGFIXES.md`)

| Difference | Where |
|---|---|
| `#undo` and `#redo` rows (`IFBURIED \| GENERALCMD`, no key, not autocompleted) | `js/ported/cmd.js` (`extcmdlist` rows "take back the last move", "take back an undo"), `addBuyUndoRedoCommands` in `js/nethack/bindings/cmd.js` |
| Boolean option `undo` in the full options menu | `js/ported/options-data.js`, `js/nethack/options.js` (section 3.3) |
| `perm_invent` and `perminv_mode` settable in the tty menu | `js/ported/options.js` (`optfn_perminv_mode`, `InvOptNone`) |
| `statuslines:3` clears a shrinking right-aligned condition | `js/nethack/native/wintty.js` (`check_fields`, `update_right`) |
| Version 5.0.1-0 Work-in-progress, port name `Teleport`, build date `May  2 2026 12:00:00` | `js/nethack/runtime-info-abi.json` (`PATCHLEVEL`, `NH_DEVEL_STATUS`, `PORT_ID`, `BUILD_DATE_TIME`), `js/ported/mdlib.js` (version string) |
| `#version` names enabled modules (`Extensions: Quendor 5`); saves from 5.0.0 on are accepted | `js/nethack/native/version.js` (`extensionVersion`, `VERSION_COMPATIBILITY`) |

### 6.3 The 45 curated fixes

| # | Fix | Live file | Function, and the code to look for |
|---:|---|---|---|
| 1 | Shop: container in transit is off your person | `js/ported/shk.js` | `stolen_value`: `ininv` tests `where === OBJ_INVENT` |
| 2 | Good AC no longer saves you from total digestion | `js/nethack/native/mhitu.js` | `gulpmu`: `totalDigestion` skips the `u.uac < 0` reduction |
| 3 | Farlook on a long engraving | `js/ported/pager.js` | `do_screen_description`: bounded by `BUFSZ` |
| 4 | `nh_snprintf` with a zero-size buffer | `js/nethack/native/hacklib.js` | terminator written only `if (size > 0n)` |
| 5 | Spellbook destroyed mid-study | `js/ported/spell.js` | `learn`: `if (!book)` resets the delay and book id |
| 6 | Monster eating a pyrolisk egg explodes | `js/nethack/native/monster-lifecycle.js` | `m_consume_obj`, `meatobj`: `pyroliskEgg`, `explode(…, EXPL_FIERY)` |
| 7 | `hmon_hitmon` weapon used up by a helper | `js/nethack/native/uhitm.js` | `consumedWeapons` set, `consume(true)` |
| 8 | Wand destroyed by a priest's god's bolt | `js/ported/priest.js`, `js/ported/zap.js` | `ghod_hitsu`; `currentWandUsedUp(zapsCurrentWand)` |
| 9 | Self-zapped wand used up | `js/ported/zap.js` | `dozap`, `zapyourself`: `gc.current_wand` |
| 10 | Lava death reads a used-up amulet | `js/ported/trap.js`, `js/nethack/native/trap.js` | `lava_effects`: `maxProtectedIds` |
| 11 | Drawbridge moves a long worm's tail | `js/ported/dbridge.js` | `do_entity`: `rloc_to`, skips `PM_LONG_WORM_TAIL` |
| 12 | `mdrop_obj` into lava | `js/ported/steal.js`, `js/nethack/bindings/steal.js` | `wornCopy = copyWornObject(obj)` |
| 13 | Land mine burns the saddle | `js/ported/trap.js`, `js/nethack/native/trap.js` | `trapeffect_landmine`: `saddleId`, `findObjectOnChain` |
| 14, 15 | Bag of holding explodes over a hole; the blast moves the hero | `js/ported/pickup.js` | `in_container`: `where === OBJ_FLOOR`, `in_use` guards |
| 16 | Shape changer reverts after placement | `js/nethack/native/dog.js` | `mon_arrive`: `restore_cham` after placement, `MON_STILL_ARRIVING` |
| 17 | Nested Lua call and the step limit | `js/nethack/lua-sandbox.js` | `nestedPcall = jumps.has(at)` |
| 18 | Fort Ludios `#overview` when the map is flipped | `js/ported/dungeon.js` | `count_feat_lastseentyp`: `[x - 4, x + 4]` |
| 19 | Nested `rehumanize` | `js/ported/polyself.js` | `polymon`: `formGeneration` |
| 20 | `#wizborn` totals line | `js/ported/insight.js` | `doborn`: `putstr(datawin, 0, buf)` |
| 21 | Glib status update | `js/ported/potion.js` | `make_glib`: `(!!C.Glib) ^ (!!xtime)` |
| 22 | Subroom numbers on restore | `js/ported/mkroom.js` | `rest_room`: `MAXNROFROOMS + 1` |
| 23 | `alter_cost()` infinite loop | `js/ported/shk.js` | `alter_cost`: `next_shkp(shkp.nmon)` |
| 24 | Crysknife reverts on level load | `js/ported/mkobj.js` | `place_object`: `if (!restoringLevel()) obj_no_longer_held` |
| 25 | Engraving truncation cuts a glyph | `js/ported/pager.js` | `look_engrs` |
| 26 | `perminv_mode:none` | `js/ported/options.js` | `optfn_perminv_mode`: `InvOptNone` |
| 27 | `statuslines:3` field collisions | `js/nethack/native/wintty.js` | `check_fields`, `update_right` |
| 28 | `gem_learned` past a used-up item | `js/ported/shk.js` | `gem_learned` |
| 29 | Key-binding menu report | `js/ported/cmd.js` | `handler_rebind_keys_add`: `prevbind`, `prevcmd` |
| 30 | Restore list order (stairs, traps, engravings) | `js/ported/restore.js` | reversed stairs, traps appended at the tail |
| 31 | Lua callbacks run in name order | `js/nethack/game-asset-updates.json` | `nhcore.lua` edit: `table.sort` |
| 32 | `BIND=<del>` | `js/ported/options.js` | `txt2key`: `"<del>"` |
| 33 | Mimic disguise saved | `js/ported/save.js` and `js/nethack/save-lifecycle.js`; `js/ported/restore.js` and `js/nethack/restore-lifecycle.js` | `packDisguise`, `restoreDisguise` |
| 34 | `block_door` checks the right room | `js/ported/shk.js` | `block_door`, `block_entry`: `roomno < ROOMOFFSET` |
| 35 | Water vault chest unlocked | `js/nethack/game-asset-updates.json` | `themerms.lua` edit |
| 36 | Hidden monsters stay hidden on restore | `js/ported/restore.js` | `getlev`: `find_lev_obj()` before the `hideunder` loop |
| 37 | Duplicate option alias | `js/ported/options.js` | `parseoptions` resets `using_alias` after the comma split, before parsing each option |
| 38 | Lua selection clear and clone | `js/nethack/native/selvar.js` | full-map `copyWithin` |
| 39 | Tutorial `mention_decor` | `js/ported/allmain.js` | `heedTutorialDecor` |
| 40 | Message after an empty history | `js/nethack/native/topl.js` | `maxcol < 0` branch |
| 41 | Lua boolean strings | `js/ported/nhlua.js` | `get_table_boolean`: `"true"`, `"yes"` |
| 42 | `des.map` short rows padded | `js/ported/sp_lev.js` | `mapfrag_fromstr` |
| 43 | `#loot` after `#force` | `js/ported/lock.js` | `doforce`: `xlock.door = 0` |
| 44 | Offer the selected item | `js/ported/iactions.js` | `cmdq_add_ec(CQ_CANNED, do_reqmenu)` |
| 45 | Buy from the inventory menu | `js/ported/shk.js`, `js/ported/iactions.js` | `insufficient_funds`, `ia_buy` |

---

## 7. Reading the translated code

- `C.name` is the module's C environment: NetHack globals (`C.u`, `C.gc`,
  `C.svl`, `C.flags`), macros and calls into other C files.
- C casts appear as `C.int(…)`, `C.i32(…)`, `C.u8(…)` and `(… | 0)`. Booleans
  in C conditions appear as `(cond ? 1 : 0)`.
- `C.literal("text")` is a C string literal. `C.pline(…)` and
  `C.variadic(site, fmt, …)` are printf-style calls. The numbers in `C.d(3,
  6, 1449, "m_consume_obj")` and `C.rngSource(…)` give the C source line and
  function, for the PRNG log.
- `C.samePtr(a, b)` compares two C pointers.
  `C.field(record, "struct", "member")` reads a struct member by name.
- In `js/nethack/native/address/*.js`, `R<n>(p)`, `W<n>(p, v)` and `A<n>(p)`
  read, write and address field number `n`. Use the `js/ported` source
  instead.
- Optional calls such as `C.nativeState?.extensionObjectType?.(otyp)` or
  `services.extensionBox?.(otyp)` are the extension host's hooks into stock
  code. They are absent, and do nothing, when no module is installed.

---

## 8. Where to look for …

| Question | Place |
|---|---|
| What `createSession` returns; when `phase` is `command`, `prompt` or `terminal` | adapter `readKey`, `observe`, `sessionHandle` |
| Which PRNG calls are reported | adapter, `env.state('rnd').observeDraw` in `openSession`; `rngArgument` in `js/nethack/native/rng-output.js` |
| How many moves undo keeps | adapter `limit`, `commitCommandBoundary` |
| What undo restores and how fast | adapter `restore` (saved view), `restoreRuntime` and `captureCommand` (native state) |
| How a new move after undo clears redo and counts the conduct | adapter `stepFromBoundary` (`branchStart`), `readKey` (`reserved1`), `commitCommandBoundary` |
| `^Z` with a count, or `^Z` inside a prompt | adapter `controlUndo` |
| Parsing `#undo 5` | `js/nethack/terminal-input.js` `submitHistoryLine` |
| What a Livesnap record contains | `serializeLivesnap` and the table in 4.3 |
| Why an import is refused | `validateLivesnap` |
| Restore order on import | `installLivesnapCore` |
| PRNG state in a save | `readRng`, `writeRng` in `livesnap-state.js` |
| How module code is loaded without files | `extension-loader.js` `entryURL`, `moduleURL` |
| How a module's `api.state` is saved, undone and restored | `extension-state.js` `writeState`, `exportState`, `restoreState`; `env.extensions.captureCommand` |
| How module monsters and objects become real NetHack types | `extension-types.js` `installNativeTypes` |
| How Quendor replaces Sokoban | `extension-dungeon.js` `replacementBranch` |
| Which listener result cancels an action | `extension-state.js` `stopsListenerLoop` |
| Where an upstream fix for `foo.c` lives | section 6.1 |
