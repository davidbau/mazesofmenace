# js/nethack/native: the live code of the C modules

Each file exports a factory such as `createNativeDog(C)`. Its functions keep
the C names and run with the module's C environment `C`. For the modules
below, the Phase II upstream fixes are here, and the `js/ported` file of the
same C name is an unchanged Phase I copy:

| C file | File here |
|---|---|
| `mon.c` | `monster-lifecycle.js` |
| `hack.c` | `hero-movement.js` |
| `monmove.c` | `monster-movement.js` |
| `rnd.c` | `rng.js` |
| `alloc.c`, `apply.c`, `botl.c`, `do.c`, `do_name.c`, `dog.c`, `dogmove.c`, `eat.c`, `engrave.c`, `getpos.c`, `glyphs.c`, `hacklib.c`, `light.c`, `mhitu.c`, `mondata.c`, `objnam.c`, `pline.c`, `selvar.c`, `sounds.c`, `stairs.c`, `steed.c`, `termcap.c`, `topl.c`, `track.c`, `uhitm.c`, `vault.c`, `vision.c`, `wintty.c` | `<name>.js` |

`trap.c` is the exception: `trap.js` here and `js/ported/trap.js` both carry
its fixes.

Files ending in `-state.js`, `-views.js`, `-entries.js`, `-calls.js` or
`-callbacks.js` are runtime plumbing. They hold record layouts and typed
views, or wrappers with the C function names that forward each call to the
live function above (`mon-entries.js` forwards `pet_sanity_check` to
`monster-lifecycle.js`, for example). `address/` holds generated kernels.
See `address/README.md`.

The complete map of the Phase II changes is `js/PHASE2.md`.
