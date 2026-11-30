// phase2/extensions/API.md:1646-1676, native core operations.
import { game } from './gstate.js';
import { tty_yn_function } from './tty/topl.js';
import { NHW_MENU, ATR_NONE, tty_create_nhwindow, tty_putstr,
         tty_display_nhwindow, tty_destroy_nhwindow } from './tty/wintty.js';

export { pline } from './display.js';
export { rn2, rn2_on_display_rng as displayRn2 } from './rng.js';

export function moves() { return game.moves; }

export async function yn(question) {
    return await tty_yn_function(question, 'yn', 'n', false);
}

export async function passage(text) {
    if (typeof text !== 'string' || text.length > 65536 || !/^[\x20-\x7e\n]*$/.test(text))
        throw new TypeError('passage requires at most 65536 bytes of printable ASCII and newlines');
    if (text.endsWith('\n')) text = text.slice(0, -1);
    const window = tty_create_nhwindow(NHW_MENU);
    try {
        for (let line of text.split('\n')) {
            while (line.length > 76) {
                const space = line.lastIndexOf(' ', 76);
                const end = space < 0 ? 76 : space;
                tty_putstr(window, ATR_NONE, line.slice(0, end));
                line = line.slice(end + (space < 0 ? 0 : 1));
            }
            tty_putstr(window, ATR_NONE, line);
        }
        // files.c read_tribute: NHW_MENU with putstr renders as a text window.
        // Unlike that owner, this operation does not record an attribution.
        await tty_display_nhwindow(window);
    } finally {
        await tty_destroy_nhwindow(window);
    }
}
