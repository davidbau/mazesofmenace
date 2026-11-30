// js/platform_identity.js
//
// THE REFERENCE BUILD'S PLATFORM IDENTITY.
//
// NetHack decides "am I a Mac or a Unix?" entirely at COMPILE time, so the port
// cannot detect the platform from its input.  The Phase II recorder pins what a
// recording shows of it, on every build host:
//   - PORT_ID is "Teleport" (nethack-c/patches/009-port-name.patch);
//   - the macOS arm of the apple joke is compiled out, so eating an apple
//     prints the UNIX "Core dumped." (patches/008-portable-argument-order.patch,
//     eat.c:2187-2198).

/* include/global.h:195.  Feeds mdlib.c:343 version_id_string() -- the 'V' and
 * '#version' line -- and mdlib.c:376 bannerc_string(), the chargen splash. */
export const PORT_ID = 'Teleport';

/* include/unixconf.h:432-438: "/dev/urandom" under #ifdef LINUX, "/dev/random"
 * for BSD || MACOS.  Feeds mdlib.c:511-513, one line of the compiled-options
 * page.  NOT pinned by the recorder: this is the Linux build's value. */
export const DEV_RANDOM = '/dev/urandom';
