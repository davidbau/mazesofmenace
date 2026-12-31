# js/ported: the Phase I translation of each C source file

Each `<name>.js` here translates NetHack's `src/<name>.c`. In Phase II three
kinds of file live here:

1. **Live and changed.** The Phase II fixes for most C files are edited in
   place here, for example `zap.js`, `lock.js`, `pager.js`, `options.js`,
   `priest.js`, `polyself.js`, `restore.js`, `save.js` and `trap.js`.
2. **Readable source of a generated kernel.** `cmd.js`, `detect.js`,
   `display.js`, `dothrow.js`, `dungeon.js`, `invent.js`, `mkobj.js`,
   `pickup.js`, `shk.js` and `sp_lev.js` are the input of
   `scripts/generate-native-address.mjs`. It writes
   `js/nethack/native/address/<name>.js`, which runs. Read the fix here, with
   field names. The kernel holds the same fix with numbered accessors.
3. **Unchanged Phase I copy.** For these files the functions changed in
   Phase II run from `js/nethack/native/`, and this copy keeps the Phase I
   bodies without the fixes:

   | Phase I copy | Live Phase II code |
   |---|---|
   | `mon.js` | `js/nethack/native/monster-lifecycle.js` |
   | `hack.js` | `js/nethack/native/hero-movement.js` |
   | `monmove.js` | `js/nethack/native/monster-movement.js` |
   | `rnd.js` | `js/nethack/native/rng.js` |
   | `alloc.js`, `apply.js`, `botl.js`, `do.js`, `do_name.js`, `dog.js`, `dogmove.js`, `eat.js`, `engrave.js`, `getpos.js`, `glyphs.js`, `hacklib.js`, `light.js`, `mhitu.js`, `mondata.js`, `objnam.js`, `pline.js`, `selvar.js`, `sounds.js`, `stairs.js`, `steed.js`, `termcap.js`, `topl.js`, `track.js`, `uhitm.js`, `vault.js`, `vision.js`, `wintty.js` | `js/nethack/native/<same name>.js` |

`monster-terrain.js`, `here-actions.js`, `door-trap.js`, `container.js` and
`object-chain.js` translate no single C file: they are Phase II helpers.

The complete map of the Phase II changes is `js/PHASE2.md`.
