# Reading the Phase II changes

This guide maps the Phase II features of this port to the files and functions
that implement them. The port runs NetHack's C logic translated to JavaScript
over a simulated C heap, so most files come in families and only some members
run in Phase II (section 1). Find a topic in the tables below, or in section 0.

| Feature | Start reading at | Section |
|---|---|---|
| Judge adapter: `createSession`, `importLivesnap`, `step`, `exportLivesnap`, `close` | `phase2-adapter.mjs` | 2 |
| Undo and redo (`^Z`, `#undo N`, `#redo N`, option `undo`) | `js/nethack/undo-history.js` (`UndoHistory`), `phase2-adapter.mjs` (`restore`, `restoreRuntime`, `onHistoryCommand`), `js/nethack/command-checkpoint.js` (`captureCommand`) | 3 |
| Livesnap portable saves | `js/nethack/livesnap-export.js` (`serializeLivesnap`), `js/nethack/livesnap-import.js` (`validateLivesnap`, `restoreLivesnap`) | 4 |
| JavaScript extension host (Quendor) | `js/nethack/extensions.js` (`createExtensionCatalogue`), `js/nethack/extension-state.js` (`installExtensions`), `js/nethack/extension-game.js` (`extensionGame`) | 5 |
| Updated NetHack C (upstream commits and the 45 curated fixes) | 6.4 (behaviour changes by topic), 6.3 (curated), 6.1 (live file of each C module) | 6 |

## 0. Question index

| Question | Place |
|---|---|
| What a changed message or game rule does now | 6.4, then 6.3 |
| Which file is live for `foo.c` | 6.1 |
| What `createSession` returns; when `phase` is `command`, `prompt` or `terminal` | 2; adapter `readKey`, `observe`, `sessionHandle` |
| Which PRNG calls are reported | adapter `env.state('rnd').observeDraw` in `connectGame`; `rngArgument` in `js/nethack/native/rng-output.js` |
| How many moves undo keeps | adapter `DEFAULT_HISTORY_MOVES` (100), `UndoHistory.limit` (1..250) |
| What undo restores; what else a rewind must reset | 3.5, 3.6 |
| New move after undo, redo, the undo conduct | 3.4; `UndoHistory.commit` |
| `^Z` with a count or inside a prompt; `#undo 5` | 3.2; adapter `controlUndo`, `submitHistoryLine` |
| Livesnap record contents; which file owns a field | 4.1, 4.3 |
| Encoding of an unusual field (overview, altar, rocks, deleted objects, timers, regions, symbols, RNG) | 4.4 |
| Why an import is refused; restore order | 4.2; `validateLivesnap`, `installLivesnapCore` |
| Extension events: names, stopping rules, call sites | 5.3 |
| Extension `api` methods and their limits | 5.4 |
| Who owns a module type; farlook on module squares | 5.1, 5.2 |
| Saving, undoing and restoring `api.state` | `extension-state.js` `writeState`, `exportState`, `restoreState`, `captureCommand` |
| Loading module code; module types; replacing Sokoban | `compileTree`, `entryURL`, `installNativeTypes`, `replacementBranch` |

---

## 1. Directory map: which copy is live

| Path | What it holds | Phase II role |
|---|---|---|
| `phase2-adapter.mjs` | Session object, observation and replay | New. The judge's entry point. |
| `js/nethack/undo-history.js`, `js/nethack/undo-files.js` | History points, export cache and file changes | New. See section 3. |
| `js/nethack/prompt-queue.js`, `js/nethack/extension-journal.js` | Predicted prompt answers and recorded module calls | New. Keep input and callbacks in sync on replay. |
| `js/nethack/livesnap-*.js` | Livesnap export and import, one file per area of `phase2/state/FIELDS.md` | New. |
| `js/nethack/extension-*.js`, `js/nethack/extensions.js`, `js/nethack/map-descriptions.js` | Extension host | New. |
| `js/nethack/command-checkpoint.js` | Native snapshot taken at a command boundary, used by undo | New. |
| `js/nethack/native/*.js` | Readable generated JavaScript for C modules. Each file holds a `createNativeX(C)` factory whose functions keep the C names. | **Live code for the C modules in section 6.1, first table.** Most upstream fixes for those modules are here. |
| `js/nethack/native/address/*.js` | Generated address kernels. Phase II field calls like `read_obj_where(obj)` use named aliases of numbered field slots. | Runtime form of `js/ported/<same name>.js`. Read the ported source for the C names, except for the hand-optimized display loops (section 6.1). |
| `js/ported/*.js` | Phase I translation, one file per C source file | Live for modules not listed in section 6.1, first table. For the modules in that table the file is unchanged since Phase I and **lacks the Phase II fixes**. The functions changed in Phase II run from the native copy. |
| `js/nethack/bindings/*.js` | Per-module C environments: field layouts, macros such as `Is_box`, glue between a module and the heap | Small hooks for extension types, such as `services.extensionBox`, and new helpers such as `copyWornObject`. |
| `js/nethack/*.js` (other) | Environment adapters that connect a module to the C runtime, such as `options.js`, `commands.js`, `turn-loop.js`, `terminal-input.js` | Phase II hooks: the `undo` option, history commands, extension dispatch. |
| `js/nethack/game-asset-updates.json` | Line edits applied to NetHack's Lua and text data files when they are loaded | Upstream data changes (Lua levels, `nhcore.lua`, `themerms.lua`). |
| `js/lua/` | Lua 5.4 interpreter used for level scripts | Upstream Lua fixes (`lua-sandbox.js` sits in `js/nethack`), checkpoint support for undo (`js/lua/object-graph.js`, `js/lua/abi.js`). |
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
  `readKey(isCommand)` hook reads `inputTape` at `readCursor`. When no
  key is left it throws `waiting`. That unwinds the C stack and the session
  reports the observation. `isCommand` is true for the first key of a
  command, read by `parse()` in `cmd.c` through `commandInput.read`
  (`js/nethack/program.js`). That gives `phase: 'command'`. Any other read
  gives `'prompt'`.
- `step(key)` appends the key and calls `advance()` again
  (`stepFromBoundary`). `previewInput` uses `PromptQueue` to predict answers
  to `--More--`, menus and disclosure questions. If the key matches a queued
  answer, `answerQueuedPrompt` consumes it instead.
- Before the first command there is no command to rewind to. `playGame` in
  `js/ported/unixmain.js`, `newgame` and `dorecover` call
  `C.startup.reach(stage)` before their first question or message. It unwinds
  the game once so that `startupCheckpoint` can hold that point. Each later
  startup key rewinds there and `resumeStartup` skips the finished part.
- `observe()` builds `{phase, turn, screen, rng, animationFrames}`.
  `screen` comes from the shadow terminal frame (`decodeFrame` in
  `js/phase2-observation.js`). `rng` is the list `env.rngCalls`. The PRNG
  observer in `connectGame` fills it with canonical strings such as
  `rn2(10)=4`. Display-only draws are not added.
- `exportLivesnap()` works only at `phase === 'command'`. It brings the live
  game to the selected history point, then calls `exportCache.capture`, which
  calls `serializeLivesnap` (section 4). Exports are cached per history point
  (`livesnapCache` in `undo-history.js`, about 12 MiB).
- `close()` writes the virtual files to `storage` under
  `vfs:/teleport-standalone-state.json` and releases the game's runtimes
  (`collectGarbage` when process memory is high).
- `rng_log_enabled` in `js/nethack/native/rng.js` skips source-site logging
  when `observeDraw` is installed. The observer still receives the draw:
  `rn2` passes the numeric argument directly instead of formatting a buffer.

---

## 3. Undo and redo

Rules: `phase2/UNDO.md`. Undo answers instantly from saved views. The native
game is rewound lazily, when the next move or an export needs it.

### 3.1 History

- `UndoHistory` stores command boundaries in `history.points`. Each point
  holds `end` (offset into `history.committedInput`), `turn`, `frame` (screen),
  `rng` (PRNG call count), `files` (virtual files), `rc` and `options` (the
  options file revision), `numberPad` and `undoKey`.
- `commitCommandBoundary` calls `history.commit` when the game reaches
  `parse()` after a move, free moves such as `i` or `^R` included. It keeps
  up to `history.limit + 1` boundaries. `UndoHistory` validates the
  limit (integer in 1..250); the adapter defaults to 100 moves.
- `history.position` selects a point. `restore(delta)` uses `history.move`
  to stay in the retained range and returns that point's saved screen with
  `rng: []` and no animation frames. `rememberEditor` caches the frames of
  a typed history command on the point where it was entered.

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

- A key typed before the newest history point starts a potential branch:
  `stepFromBoundary` sets `history.branchStart` to the point's input offset.
- `readKey` asks `history.startsBranch` when to increment
  `u.uconduct.reserved1`. The first key of a new branch and the offsets in
  `history.conductMarks` on replay therefore count the same way.
- At the next command boundary `commitCommandBoundary` calls `history.commit`
  to drop the redo tail and record the branch. A redo before that point
  (`restore(+N)`) plays the undone moves forward again.

### 3.5 Rewinding the native game

- `rememberCommand(point)` stores a checkpoint for a boundary:
  `captureCommand(program)` in `js/nethack/command-checkpoint.js` returns a
  restore function. `captureHeapRange` keeps unchanged spans of the heap
  together and splits out changed pages on 384-byte boundaries. The
  checkpoint also holds the allocation map (`trackAllocations`), the
  PRNG state (`copyRngState`), open file positions, Lua state, tty message
  history, wish history and the extension module's state
  (`env.extensions.captureCommand`).
- `captureLuaStates` connects that checkpoint to `captureStates` in
  `js/lua/abi.js`. It records every open Lua state, including the quest
  pager (`questLua`). `prepareChange` and `keepContents` copy the state
  before its first mutation. `captureObjectGraph` in `js/lua/object-graph.js`
  skips frozen prototypes and allocation records and reuses unchanged copies.
  Restoring reinstates the open states and their contents. A collection in
  progress or a reachable weak collection can prevent a checkpoint.
- `restoreRuntime()` runs before the next move or an uncached export.
  `switchRuntime` uses `history.nearest` to compare available checkpoints.
  `rewindCommand` tries them from the target back toward older points.
  If none fits, `restart()` launches a fresh game, or
  re-imports the Livesnap record through `enterCheckpoint`, and replays the
  keys of `history.committedInput` up to the target.
- In `undo-files.js`, `trackUndoFiles` watches changes to level files and
  the options file. `reinstateOptionsFile` restores the earlier options.
  Writing a level file can invalidate older checkpoints in the same runtime.
  `retainRuntime` keeps an `alternateRuntime` for that case.
  For these native files, `bindLevelArray` in
  `js/nethack/serialization.js` checks the layout and serializer before
  writing each contiguous map or last-seen terrain array in one call.
  This is not the portable Livesnap serializer.
- `ExtensionJournal` in `extension-journal.js` tracks module calls in
  `journal.calls`, their private scope and the saved redo branch. It uses
  `createCallbackHistory` and `canReplayEffect` in `extension-callback-history.js`
  to identify which effects can be replayed without repeating a listener.

### 3.6 What else a rewind must reset or keep

| State | Rule | Where |
|---|---|---|
| Glyph name cache (a JavaScript object) | Emptied on restore. `#wizcustom` keeps pointers into it while its menu waits. | `captureCommand`, `env.glyphCache` in `js/nethack/glyphs.js` |
| C tables filled on first use (such as the weapon bonus lists `arwep`, `kebabable`) | Kept: the module reports them, so an earlier checkpoint does not zero them | `rememberCommandStatic` in `address-ports.js`; `initializedStatic` in `bindings/weapon.js`, `bindings/nhlsel.js` |
| Startup questions | Dropped at the first command, at level creation and when a persistent file changes; then the game relaunches. Reroll, bones and name prompts always relaunch. | adapter `startupCheckpoint`, `prepareExtensions` |
| Save and bones files | Writing one drops the checkpoints. The memory addresses inside can differ from those of a game that never rewound; restoring ignores them. | `trackUndoFiles`, `invalidateCheckpoints` |
| `^P` at a yes/no question | A rejected key is not predicted after `^P` within that question | adapter `previewInput`, `promptAnswer` |
| Module listener record | Up to 16 MiB; 524,288 queries in one callback | `createCallbackHistory` |
| `api.des.*`, `api.selection.*` calls | Recorded as argument copies and pushed to Lua without compiling source | `extension-build.js`, `pushCall` in `js/nethack/lua.js` |
| C string literals made during commands | 1 MiB arena per game | `commandLiteralArena` in `js/c-runtime/memory.js` |

---

## 4. Livesnap

Spec: `phase2/state/FIELDS.md`. The record is
`{format:'mazes-phase2-session-3', config, settings, game}`. `game` is a
`nethack-livesnap-bundle-1` with a `manifest` and `parts`: one `global`
document, an optional `presentation` document and one level document per visited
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
  any game is allocated. `checkWornMasks` checks the hero's slot references
  against inventory masks, unknown bits, monster totals and the wielded
  weapon bit. Across all parts, only the referenced ball and chain may
  carry their respective punishment bits. `equipmentFor` also
  rebuilds the suspended hero's slots during tutorial export.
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

  It then restores options (`writeOptions` returns a map from command names
  to command rows), the command context (`writeContext` uses that map)
  and the presentation: the message history, status line
  and drawn map (`importPresentation`). This later stage can still reject
  invalid menu color patterns or symbol names, duplicate key bindings
  and unknown or repeated command completions.
- Import starts a fresh undo history at the restored boundary
  (`openSession` is called with the checkpoint).

Details that matter when continuing a game:

- `farlookSymbol` in `js/nethack/livesnap-presentation.js` preserves the
  single native symbol byte before the eight spaces in farlook messages.
  The rest uses UTF-8, except that `encodeNativeText` writes U+FFFD as one
  invalid byte (0xFF) to preserve width, not the original invalid byte.
- Without presentation data, `initializeRuntime` keeps the launch color
  and status-line settings. In `js/nethack/livesnap-symbol-options.js`,
  `desiredOverrides` distinguishes absent symbol arrays (keep the launch
  overrides) from explicit empty arrays (clear them).
- `recallsTravel` and `alignmentCache` in `js/nethack/livesnap-context.js`
  and `hasLineOfSight` in `js/nethack/livesnap-export.js` cover the travel
  cursor prompt, the suspended game's special-level cache during the tutorial,
  and line of sight while engulfed. Private presentation extensions carry
  these states; other engines' saves can omit them.
- Monster classes are sorted once, but the difficulty of an erinys can
  change later. `classOrderAbuse` in `js/nethack/livesnap-context.js` saves
  an alignment abuse value that reproduces the order, not a monster list.
  `installLivesnapCore` sorts with that value before restoring the hero's
  current abuse and the corresponding difficulty.
- `link` and `importObjectIdentity` in `js/nethack/livesnap-entities.js`
  reject repeated IDs within a linked list and unsupported loss reasons.
  Validation does not prove every cross-record invariant.

### 4.3 Which file owns which FIELDS.md section

| FIELDS.md section | File | Functions |
|---|---|---|
| 0, 2 Envelope, manifest, parts | `livesnap-export.js`, `livesnap-import.js` | `serializeLivesnap`, `validateLivesnap` |
| 3 Common records; enums, ids, RNG, text | `livesnap-state.js`, `livesnap-codec.js` | `enums`, `refId`, `entityLink`, `readRng`, `writeRng`, `encodeNativeText`, `readText`, `nodes`, `transferId`, `record`, `slots` |
| 4.4 `RngState` | `livesnap-state.js` | `readRng`, `writeRng` |
| 4.5 `PlayerIdentity`, 11 Dungeon, knowledge, progress, overlays | `livesnap-world.js` | `transferPlayer`, `transferWorld`, `transferDiscoveries` |
| 4.6 `GameplayFlags`, options and key bindings | `livesnap-options.js`, `livesnap-menu-options.js`, `livesnap-symbol-options.js`, `livesnap-custom-glyphs.js` | `readOptions`, `writeOptions`, `transferMenuOptions`, `transferSymbolOptions`, `transferCustomGlyphs` |
| 5 Hero | `livesnap-hero.js` | `transferHero`, `transferSpells` |
| 6 Monsters, 7 Objects | `livesnap-entities.js` | `readEntities`, `writeEntities`, `typeKey`, `transferSpecies`, `alignmentFields` |
| 8 Level document, map, rooms | `livesnap-level.js` | `exportLevel`, `transferMap`, `transferFeatures` |
| 9.1-9.3 Traps, engravings, stairs; 9.8 cemetery, shop damage | `livesnap-level.js` | `transferFeatures`, `transferCemetery` |
| 9.4 Light sources, 9.5 Timers, 10.3 Scheduler | `livesnap-queues.js` | `exportQueues`, `importQueues`, `collectTimers` |
| 9.7 Regions, 9.10 water-level bubbles | `livesnap-regions.js` | `exportRegions`, `importRegions`, `exportBubbles`, `importBubbles` |
| 10.4 Equipment and worn masks | `livesnap-worn.js` | `equipmentFor`, `checkWornMasks` |
| 11.5 `ScriptState`, 11.6 Tutorial | `livesnap-tutorial.js` | `transferCallbacks`, `transferTutorialSuspension` |
| 12.1 Command context | `livesnap-context.js` | `readContext`, `writeContext` |
| 12.2 History, presentation (screen, messages, status) | `livesnap-presentation.js`, `livesnap-glyph.js` | `readHistory`, `exportPresentation`, `importPresentation` |
| 4.1.1 Module state and map descriptions | `extension-state.js`, `map-descriptions.js` | `exportState`, `restoreState`, `readMapDescriptions`, `installMapDescriptions` |
| Registered extension keys | `livesnap-extensions.js` | `snap`, `registeredExtensions` |

A function named `transferX(env, value, …)` both exports and imports. It
reads native state into a wire record when no value is given (or its
`importing` flag is false) and writes the record back otherwise. Field
tables such as `questFields = {flags: {metLeader: 'met_leader', …}}` map
wire names (left) to C struct members (right).

### 4.4 Encodings that are not a plain field copy

| Wire field | Rule | File | Function |
|---|---|---|---|
| `levelOverview.*.flags.sokobanSolved` | The stored bit, never computed at export. NetHack refreshes it only in `recalc_mapseen` (`#overview`, leaving a level); a replacement floor then takes the module's completion state. | `js/nethack/livesnap-world.js`, `js/ported/dungeon.js` | `transferOverview`, `recalc_mapseen` |
| overview `altarAlignment`, `shopType` | Index into `null, chaotic, neutral, lawful`; an untended shop is `untended` | `js/nethack/livesnap-world.js` | `transferOverview` |
| `alignmentMask` | A mask of 3 (C can draw one) is written `lawful`, so import gives 4 | `js/nethack/livesnap-state.js` | `alignmentMask` |
| `species`, `corpsenm` | `species` only for objects that carry one. Rocks from a broken statue keep its species natively; it is not exported for gems and rocks. | `js/nethack/livesnap-entities.js` | `transferObjectKind`, `speciesObjects` |
| `unmodeledState` | Raw native values with no meaning for that object: `bypass`, `usecount`, `spe`, `corpsenm`, `olocked`, `obroken`, `otrapped` | `js/nethack/livesnap-entities.js` | `preserveRaw` |
| deleted objects | Import links `go.objs_deleted` by node: a deleted object may share the ID of the stack it merged into | `js/nethack/livesnap-entities.js` | `writeEntities`, `objs_deleted` |
| `timerQueue` | `timer:N`; an ID repeated across levels is renumbered. A level timer stores a packed position, an object timer links its object. | `js/nethack/livesnap-queues.js` | `collectTimers`, `exportQueues` |
| `lightSources` | `light:hero` has `heroAttached`; others link an object or monster | `js/nethack/livesnap-queues.js` | `exportQueues`, `importQueues` |
| gas cloud regions | Only gas clouds; `expirationMove` is moves plus ttl; `blamedOnHero` is the inverse of `REG_NOT_HEROS`; damage selects `poison cloud` | `js/nethack/livesnap-regions.js` | `exportRegions`, `importRegions` |
| water and air bubbles | Order, velocity and the steering bubble; export throws for a bubble carrying contents | `js/nethack/livesnap-regions.js` | `exportBubbles`, `importBubbles` |
| symbol overrides, `boulderCodePoint` | `{symbol, codePoint}` rows; boulder 96 means no override | `js/nethack/livesnap-symbol-options.js` | `transferSymbolOptions` |
| `rng.core`, `display`, `lua` | Import restores core and display; `lua` is a stream derived from the seed | `js/nethack/livesnap-state.js` | `readRng`, `writeRng` |
| `hero.equipment`, worn masks | Derived from object `wornMask`, one object per slot | `js/nethack/livesnap-worn.js` | `equipmentFor`, `checkWornMasks` |

---

## 5. Extension host

Spec: `phase2/extensions/API.md`. Module example:
`phase2/extensions/quendor/`.

| Step | File | Function |
|---|---|---|
| List the modules in `config.jsModules`, read each `module.json`, apply the `mods` option and the `?` selection menu | `js/nethack/extensions.js` | `createExtensionCatalogue`, `select`, `showExtensionMenu`, `enabledConfig` |
| Load module code in dependency order. Reuse compiled factories for supported static imports, not game namespaces. Otherwise rewrite imports to fresh `data:` URLs. | `js/nethack/extension-loader.js` | `buildExtensionImports`, `parseTree`, `compileTree`, `entryURL`, `resolvePath` |
| Validate `notices`, `content` and `definition`, call `install(api)`, register `api.on(event, callback)` listeners, keep `api.state` | `js/nethack/extension-state.js` | `installExtensions`, `stopsListenerLoop`, `exportState`, `restoreState` |
| Add module objects, monsters and artifacts to NetHack's native tables (`objects[]`, `mons[]`), including types made `like` a native one | `js/nethack/extension-types.js` | `installNativeTypes` |
| Replace Sokoban in the dungeon | `js/nethack/extension-dungeon.js` | `replacementBranch`, `initializeExtensionDungeon` |
| Build module levels (`api.des.*`, `api.selection.*`) | `js/nethack/extension-build.js`, `js/nethack/extension-permute.js` | `buildExtensionLevel`, `runtimeDes`, `permuteRectangles` |
| Runtime API: hero, messages, `passage`, `yn`, `teleport`, monsters, objects, map | `js/nethack/extension-game.js`, `js/nethack/extension-map.js`, `js/nethack/extension-objects.js` | `extensionGame` (its `api` object), `nativeGameEffects`, `extensionMap`, `extensionObjectActions` |
| Level transfers requested by a module | `js/nethack/extension-travel.js` | `extensionTransfer`, `resolvePlace` |
| Map descriptions (`api.des.map_description`, `api.map.setDescription`) | `js/nethack/map-descriptions.js` | `setMapDescription`, `captureMapDescriptions`, `shownLandmark`, `descriptionDrawing` |
| Farlook symbol, possible meanings and the specific description | `js/ported/pager.js`, `js/nethack/pager-lookup.js` | `do_screen_description`, `lookat`, `writeMapDescription`, `waterbody_name` |
| Module state in NetHack save files, kept stashes | `js/nethack/extension-save.js`, `js/nethack/extension-stash.js` | `attachExtensionSave`, `captureStashes`, `holdsObjects` |
| Connect native events to the session | `phase2-adapter.mjs` | `attachExtensions` |
| Track module calls, suspension and redo | `js/nethack/extension-journal.js` | `ExtensionJournal`, `claim`, `replayablePrefix`, `waitFor`, `ExtensionWait`, `DeferredCallback` |
| Record callback inputs and identify replayable effects | `js/nethack/extension-callback-history.js` | `createCallbackHistory`, `canReplayEffect`, `callbackArguments` |

### 5.1 Ownership and remembered map objects

- `installExtensions` checks the namespace on a `content` export and
  records declarations per module. `owns(id, group, key)` checks which
  module declared a type, not just which namespace it used. Monster
  operations and box locks use that check. `createObject` and inventory
  lookups can resolve registered object IDs across modules. `holdsObjects`
  in `extension-stash.js` is the common container test for a stash and
  `monster.stow`; a module box can declare `holds: false`.
- `js/ported/pager.js` can match a remembered glyph to a module object
  still atop the floor pile without requiring current visibility. This
  avoids creating a temporary prototype object and spending an RNG draw.
- In `js/nethack/extension-game.js` an empty Mirror Box source uses the
  target's underlying glyph. If the swallowed view has blanked that target,
  the saved backing glyph is blanked too, rather than repainting terrain.

### 5.2 Farlook: drawing a symbol versus naming a square

- `shownLandmark` allows the drawing override only on the square's own
  background (including the dark-room variant). The terrain does not change.
- `do_screen_description` matches the **drawn** symbol. For example, the
  groove in `phase2/extensions/quendor/levels/boards_1_3.mjs` is floor
  drawn as `S_corr`. In DECgraphics, `#` has more than four possible meanings,
  so the generic part says “can be many things”. The pad in
  `phase2/extensions/quendor/levels/sliding_maze.mjs` uses
  `S_teleportation_trap`, so its generic part says “a trap”.
- `lookat` supplies the specific text, such as “a worn groove in the floor”,
  for a map glyph even without a drawing override. Objects, monsters and
  remembered invisible markers keep their own descriptions. The API specifies
  this text but not the exact prefix; a longer prefix can add a `--More--`
  prompt and change which subsequent inputs reach the game.
- `add_cmap_descr` calls `waterbody_name` for the moat alternative, and
  `lookat` calls it for the specific square. Both use the level's `waterNames`.

### 5.3 Event dispatch

`installExtensions` keeps listeners in `hooks`. `extensionGame` returns
`dispatch(event, payload)`, which calls the listeners in module order.
Stopping rules (`extension-state.js`):

- `firstFalseStops`: `cmd_before`, `hero_step`, `hero_kick`, `hero_climb`,
  `pick_lock`, `monster_action`, `monster_attack_hero`, `attack_monster`,
  `hero_attack_monster`. The first listener that returns `false` stops the loop
  and cancels the action. `cmd_before` also stops on `'handled'`.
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
| `pickup`, `chat`, `pick_lock`, `attack_monster`, `hero_attack_monster`, `monster_attack_hero`, `monster_killed`, `monster_lifesave`, `monster_action`, `object_used` | `env.extension*` hooks installed by `installNativeEvents` in `extension-game.js` and called from the matching native module |

`attack_monster`, `monster_attack_hero` and `monster_action` (phase `before`
and `after`) fire only for module monsters. `object_used` has a `how`: `apply`,
`dip`, `invoke`, `read` or `loot`.

`routeMethods` in `extensions.js` uses `callbackArguments` in
`extension-callback-history.js` to key recorded calls. Two in-bounds integer
coordinates use one square index. A synchronous listener that finishes without
pending effects returns its result immediately; its effects are already live.
An asynchronous listener suspends the C command. `ExtensionWait` unwinds
the engine so the adapter can await the promise and replay the command
with the recorded answers (`journal.calls`). For a
resumable `cmd_before`, `rhack` in `js/ported/cmd.js` takes `resumedKey`
and `resumedBefore` and passes `skipBeforeHooks` to `can_do_extcmd` so
neither the Lua hook nor the module listener runs twice.

### 5.4 `api` methods

| `api` member | Behaviour and limits | File | Function |
|---|---|---|---|
| `hero(oid)` | Position, senses, `dex`, `cha`, role, inventory, `level`, `zone`; `carries` when `oid` is given | `js/nethack/extension-game.js` | `hero` |
| `objects_at`, `monsterAt`, `monsters` | A floor pile; a living monster on a square; `monsters` lists only those seen or sensed | `js/nethack/extension-game.js` | `monsters`, `monsterAt`, `objects_at` |
| `passage(text)` | Printable ASCII, at most 65536 bytes, wrapped to 76 columns in a menu window | `js/nethack/extension-game.js` | `passageLines` |
| `yn`, `pline`, `rn2`, `displayRn2` | `yn` defaults to `n` | `js/nethack/extension-game.js` | `nativeGameEffects` |
| `step`, `shove` | One square toward a target (no diagonal through a door), or relocation; refuse worms, trapped monsters, the steed and the holder | `js/nethack/extension-game.js` | `stepMonsterToward`, `shoveMonsterTo` |
| `moveObject`, `teleport` | `moveObject` refuses boulders, ball and chain and blocked terrain; `teleport()` without a square uses the up-teleport region | `js/nethack/extension-game.js` | `moveObject`, `teleport` |
| `reflect`, `unreflect` | Draw one square's occupant at another | `js/nethack/extension-game.js` | `installReflections` |
| `state.get`, `state.set`, `on` | Values are cloned and validated; an unknown event throws | `js/nethack/extension-state.js` | `installExtensions` |
| `createObject(spec, x, y)` | Quantity at least 1, `spe` in -128..127; no position puts it in inventory; an artifact already in play gives `null` | `js/nethack/extension-objects.js` | `createObject`, `artifactInPlay` |
| `consume(id)` | Uses up one from floor or inventory; refuses worn items other than wielded, quivered or swap weapon | `js/nethack/extension-objects.js` | `consume` |
| `setLock`, `sendObject`, `markPrize` | `setLock`: own boxes. `sendObject`: a floor object to another level of the branch. `markPrize`: the Sokoban replacement only. | `js/nethack/extension-objects.js` | `setLock`, `sendObject`, `markPrize` |
| `monster.name`, `anger`, `flee`, `remove`, `take`, `stow` | Own monsters only; `flee` takes 1..127 turns; `stow` needs a box that holds objects | `js/nethack/extension-game.js`, `js/nethack/extension-objects.js` | `monsterActions`, `take`, `stow` |
| `transfer`, `monster.transfer` | To a branch level id or `dungeon:<dnum>:<dlevel>`. Hero: not the current level, one pending at a time. Monster: own only, may already be migrating. | `js/nethack/extension-travel.js`, `js/nethack/extension-game.js` | `extensionTransfer`, `resolvePlace`, `monsterTransfer` |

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
`mkobj.c`, `pickup.c`, `shk.c`, `sp_lev.c`. For display, read `reglyph_darkroom`
and the glyph range table in `reset_glyphmap` in `js/nethack/native/address/display.js`;
the ported source does not include these optimizations. Four more kernels
(`mklev`, `mkmaze`, `muse`, `pray`) coexist with ordinary ported exports.

All other C files (`zap.c`, `lock.c`, `pager.c`, `options.c`, `priest.c`,
`dbridge.c`, `steal.c`, `polyself.c`, `insight.c`, `potion.c`, `mkroom.c`,
`restore.c`, `save.c`, `spell.c`, `allmain.c`, `nhlua.c`, `iactions.c`,
`teleport.c`, `mkmaze.c` and the rest): `js/ported/<name>.js`.

Lua and text data (`nhcore.lua`, `themerms.lua`, level files):
`js/nethack/game-asset-updates.json` stores `{at, old, new}` line edits
applied when the file is loaded. The loader keeps the prepared first-line
revision comment in Lua assets rather than replacing it. `get_lua_version`
reports the reference header version (5.5.1); that string does not imply
that `js/lua/` implements the entire Lua 5.5 runtime.

Pet names in the game log: `has_mgivenname` in `js/nethack/bindings/mon.js`
and `js/nethack/native/mon-state.js` returns 0 or 1, not a name pointer.
A nonzero pointer whose low byte is zero must still count as a name.

### 6.2 Recording-build differences (`phase2/BUGFIXES.md`)

| Difference | Where |
|---|---|
| `#undo` and `#redo` rows (`IFBURIED \| GENERALCMD`, no key, not autocompleted) | `js/ported/cmd.js` (`extcmdlist` rows "take back the last move", "take back an undo"), `addBuyUndoRedoCommands` in `js/nethack/bindings/cmd.js` |
| Boolean option `undo` in the full options menu | `js/ported/options-data.js`, `js/nethack/options.js` (section 3.3) |
| No development-build shopkeeper readiness message during level creation | `shop_keeper` in `js/ported/shk.js` omits the readiness check, not the invalid-resident diagnostic |
| `perm_invent` and `perminv_mode` settable in the tty menu (no persistent window drawn) | `js/ported/options.js` (`optfn_perminv_mode`, `InvOptNone`) |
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
| 23 | `alter_cost()` infinite loop | `js/ported/shk.js` | `alter_cost`: `next_shkp(read_monst_nmon(shkp), 1)` in the kernel |
| 24 | Crysknife reverts on level load | `js/ported/mkobj.js` | `place_object`: `if (!restoringLevel()) obj_no_longer_held` |
| 25 | Engraving truncation cuts a glyph | `js/ported/pager.js` | `look_engrs` |
| 26 | `perminv_mode:none` | `js/ported/options.js` | `optfn_perminv_mode`: `InvOptNone` |
| 27 | `statuslines:3` field collisions | `js/nethack/native/wintty.js` | `check_fields`, `update_right` |
| 28 | `gem_learned` past a used-up item | `js/ported/shk.js` | `gem_learned`: advance the bill pointer in the loop update, even on `continue` |
| 29 | Key-binding menu report | `js/ported/cmd.js` | `handler_rebind_keys_add`: `prevbind`, `prevcmd` |
| 30 | Restore list order (stairs, traps, engravings, zones) | `js/ported/restore.js`, `js/nethack/native/engrave.js`, `js/ported/dungeon.js` | reversed stairs; traps, engravings and exclusion zones appended at the tail (`load_exclusions`) |
| 31 | Lua callbacks run in name order | `js/nethack/game-asset-updates.json` | `nhcore.lua` edit: `table.sort` |
| 32 | `BIND=<del>` | `js/ported/options.js` | `txt2key`: `"<del>"` |
| 33 | Mimic disguise saved | `js/ported/save.js` and `js/nethack/save-lifecycle.js`; `js/ported/restore.js` and `js/nethack/restore-lifecycle.js` | `packDisguise`, `restoreDisguise` |
| 34 | `block_door` checks the right room | `js/ported/shk.js` | `block_door`, `block_entry`: `roomno < ROOMOFFSET` |
| 35 | Water vault chest unlocked when the escape item is glass | `js/nethack/game-asset-updates.json` | `themerms.lua` edit |
| 36 | Hidden monsters stay hidden on restore | `js/ported/restore.js` | `getlev`: `find_lev_obj()` before the `hideunder` loop |
| 37 | Duplicate option alias | `js/ported/options.js` | `parseoptions` resets `using_alias` after the comma split, before parsing each option |
| 38 | Lua selection clear and clone | `js/nethack/native/selvar.js`, `js/ported/nhlsel.js` | `selection_clone`: full-map `copyWithin`, not a string copy; Lua uses `copySelectionMap` |
| 39 | Tutorial `mention_decor` | `js/ported/allmain.js` | `heedTutorialDecor` |
| 40 | Message after a no-history message | `js/nethack/native/topl.js` | `maxcol < 0` branch |
| 41 | Lua boolean strings | `js/ported/nhlua.js`, `js/nethack/native/nhlua.js` | `get_table_boolean`: `"true"`, `"yes"` |
| 42 | `des.map` short rows padded | `js/ported/sp_lev.js` | `mapfrag_fromstr` |
| 43 | `#loot` after `#force` | `js/ported/lock.js` | `doforce`: `xlock.door = 0` |
| 44 | Offer the selected item | `js/ported/iactions.js` | `cmdq_add_ec(CQ_CANNED, do_reqmenu)` |
| 45 | Buy from the inventory menu | `js/ported/shk.js`, `js/ported/iactions.js` | `insufficient_funds`, `ia_buy` |

### 6.4 Other upstream behaviour changes, by topic

These are changed game behaviours beyond the 45 curated fixes. For modules with
a generated kernel, the function is named in the `js/ported` source.

| Behaviour now | File | Function |
|---|---|---|
| Troll corpse revival is rolled for ages up to 100 (was 50) | `js/ported/mkobj.js` | `start_corpse_timeout` |
| A shrinking glob loses `oeaten` nutrition in proportion | `js/ported/mkobj.js` | `shrink_glob` |
| Erinys level is capped at 49 | `js/nethack/native/monster-lifecycle.js` | `adj_erinys` |
| A monster that changes form or revives over water, lava or a fountain can fall in, applied later in the turn | `js/ported/monster-terrain.js` | `queueMonsterTerrain`, `applyMonsterTerrain` |
| Dead monsters do not change shape | `js/nethack/native/monster-lifecycle.js` | `newcham`, `normal_shape` |
| Level-up while polymorphed raises the form's max HP by the increment | `js/ported/exper.js` | `pluslvl` |
| Thrown and pole hits count for the caitiff penalty in one place | `js/ported/dothrow.js` | `thitmonst`, `check_caitiff` |
| A returning tethered weapon that misses can slip off the arm, with its own messages | `js/ported/dothrow.js` | `throwit`, `releaseTether` |
| An unaware hero cannot catch a thrown object | `js/ported/mthrowu.js` | `u_catch_thrown_obj` |
| Explosion killer names handle `explosion of a` and polymorphed exploders | `js/ported/explode.js` | `explode`, `mon_explodes` |
| Carrying capacity ignores levitation from boots still being put on | `js/nethack/native/hero-movement.js` | `weight_cap` |
| A hallucinating hero's pet is not called `your` when noticed | `js/nethack/native/hero-movement.js` | `notice_mon` |
| A resurrected pet is `Your ... is resurrected!`; a miss on a pet in view never says `it` | `js/ported/zap.js` | `bhito`, `miss` |
| Devouring pet message can say `your` | `js/nethack/native/dogmove.js` | `dog_eat` |
| A deaf hero who can see the demon reads `signs something`, not `says something` | `js/ported/minion.js` | `demon_talk` |
| Vault guard speaks only within 10 squares | `js/nethack/native/vault.js` | `gd_move` |
| Reviving a named ghost's body gives the monster the ghost's name | `js/ported/zap.js` | `revive` |
| Probing identifies eggs as well as tins | `js/ported/zap.js` | `probe_objchain` |
| Destroying a tin being opened clears the tin occupation | `js/nethack/native/eat.js` | `food_disappears` |
| Eating an apple no longer says `Must be a Macintosh!` | `js/nethack/native/eat.js` | `fprefx` |
| Corpse names can show `male` or `female` | `js/nethack/native/objnam.js` | `corpse_xname`, `doname_base` |
| New wish spellings (amulet of flight, identification, ring of strength/damage) | `js/nethack/native/objnam.js` | `wishymatch` |
| Long names are cut to fit before the verb | `js/nethack/native/objnam.js` | `aobjnam` |
| Objects being used up are skipped by autopickup and falling-impact | `js/ported/pickup.js`, `js/ported/dokick.js` | `autopick_testobj`, `impact_drop` |
| Loot, tip and pay menus show object glyphs; tipping offers the surface by name | `js/ported/pickup.js`, `js/ported/shk.js` | `container_at`, `tipcontainer_gettarget`, `menu_pick_pay_items` |
| A leashed pet is named in the detach-leash menu line | `js/ported/iactions.js` | `itemactions` |
| Kicking a tree whose bees already swarmed raises no new swarm | `js/ported/dokick.js` | `kick_nondoor` |
| A disarmed or checked box is known safe: `know ... is not trapped` | `js/ported/trap.js` | `knownSafeBox`, `untrap_box`, `disarm_box` |
| Rolling boulder traps in Sokoban do not endanger monsters | `js/ported/trap.js` | `m_harmless_trap` |
| Self menu (click or `#therecmdmenu`) adds Jump, Pray, Engrave, Attributes, Previous Messages | `js/ported/cmd.js`, `js/ported/here-actions.js` | `there_cmd_menu_self`, `queueHereAction` |
| The menu's drop-by-type entry runs `#droptype` | `js/ported/cmd.js` | `act_on_act` |
| A queued or clicked far target gives its direction | `js/ported/cmd.js` | `getdir` |
| Symbol option names end at the first `=` or `:` | `js/ported/symbols.js` | `symbolDelimiter`, `parse_sym_line` |
| Menus use tab separators when `menu_tab_sep` is set | `js/ported/options.js`, `js/ported/wizcmds.js`, `js/nethack/native/botl.js` | `handler_disclose`, `wizcustom_callback`, `status_hilite_menu` |
| An empty message line takes no `^P` history slot | `js/nethack/native/topl.js` | `tty_doprev_message`, `remember_topl` |
| A vanishing engraving redraws the square | `js/nethack/native/engrave.js` | `doengrave` |
| A new T-shirt slogan | `js/ported/read.js` | `tshirt_text` |
| Vision clears each row's own bounds | `js/nethack/native/vision.js` | `get_unused_cs` |
| A temple altar is placed on a floor, ice or cloud square of the room | `js/ported/mkroom.js` | `shrine_pos` |
| Restoring a level: pets grow hungrier by the elapsed time; a ghost level's monsters lose stored movement | `js/ported/restore.js` | `getlev` |
| Level stasis is saved as a relative time | `js/ported/save.js`, `js/ported/restore.js` | `save_adjust_levelflags`, `rest_adjust_levelflags` |
| Bones delete the contents of objects that were being used up | `js/ported/bones.js` | `resetobjs` |
| Lua version reads 5.5.1; the quest text state stays loaded | `js/nethack/native/nhlua.js`, `js/ported/questpgr.js` | `get_lua_version`, `load_questtext` |

### 6.5 Port defects fixed (the behaviour is the C one)

| Symptom before the fix | File | Function |
|---|---|---|
| `monkilled` text must be a C string: a mind blast kill (empty text) printed no `is killed!`; a gas cloud death threw | `js/nethack/monster-lifecycle.js` | `withTextAddress`, `monkilled` |
| Fire burning a floor scroll or spellbook threw (BigInt count) | `js/ported/zap.js` | `burn_floor_objects` |
| Cursed towel, and a pet mind flayer's meal, threw (BigInt mix) | `js/nethack/native/apply.js`, `js/ported/eat.js` | `use_towel`, `eat_brains` |
| A changed monster dropping its weapon threw | `js/nethack/hero-equipment.js` | `distant_name` |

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
- `member(obj, "obj.where").value` in `js/ported/shk.js` becomes
  `read_obj_where(obj)` in `js/nethack/native/address/shk.js`. Similarly,
  `write_obj_in_use` sets a flag. Each is a local alias of a numbered
  `R<n>`, `W<n>` (write) or `A<n>` (address) accessor, local to one module.
  `js/nethack/native/member.js` handles named fields in the portable copy.
- Optional calls such as `C.nativeState?.extensionObjectType?.(otyp)` or
  `services.extensionBox?.(otyp)` are the extension host's hooks into stock
  code. They are absent, and do nothing, when no module is installed.

`js/nethack/native/trap.js` has its own numbered field slots (`R<n>`, `W<n>`,
`A<n>`, declared at its top) and the same function names and fixes as
`js/ported/trap.js`; read that file for the member names.
