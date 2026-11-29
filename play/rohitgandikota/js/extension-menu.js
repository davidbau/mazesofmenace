// phase2/extensions/API.md:193-222, startup Game extensions selector.
import { game } from './gstate.js';
import { NHW_MENU, PICK_ANY, ATR_NONE, MENU_BEHAVE_STANDARD,
         MENU_ITEMFLAGS_SELECTED } from './const.js';
import { NO_COLOR } from './terminal.js';
import { tty_create_nhwindow, tty_start_menu, tty_add_menu, tty_add_menu_str,
         tty_end_menu, tty_select_menu, tty_destroy_nhwindow,
         tty_base_pos, tty_curs_base, tty_putch_base } from './tty/wintty.js';
import { selectModules } from './extensions.js';

export async function selectGameExtensions(choices, echoKey = '') {
    if (!choices.length) return false;
    const display = game.nhDisplay;
    const screen = display.grid.map(row => row.map(cell => ({ ...cell })));
    const cursor = [display.cursorCol, display.cursorRow, display.cursorVisible];
    const base = tty_base_pos();
    const fields = ['_pending_message', '_toplin', '_topl_curx', '_topl_cury',
                    '_topline_physical_prefix', '_win_stop', 'bot_disabled'];
    const saved = fields.map(key => [key, Object.getOwnPropertyDescriptor(game, key)]);
    const ttyDisplay = game.ttyDisplay;
    const ttySaved = ttyDisplay && { ...ttyDisplay };
    const window = tty_create_nhwindow(NHW_MENU);
    try {
        // The pick-for-you prompt echoes its key, then the selector covers
        // it. On return the original prompt and cursor must be restored.
        if (echoKey) tty_putch_base(echoKey);
        display.clearScreen();
        tty_start_menu(window, MENU_BEHAVE_STANDARD);
        tty_add_menu_str(window, 'Selected extensions are enabled for this game.');
        tty_add_menu_str(window, '');
        choices.forEach((choice, index) => {
            tty_add_menu(window, null, choice.id,
                index < 26 ? String.fromCharCode(97 + index) : 0, 0,
                ATR_NONE, NO_COLOR, choice.name,
                choice.enabled ? MENU_ITEMFLAGS_SELECTED : 0);
            let description = choice.description;
            while (description) {
                let end = Math.min(description.length, 72);
                if (description.length > 72) {
                    const space = description.lastIndexOf(' ', 72);
                    if (space > 0) end = space;
                }
                tty_add_menu_str(window, '    ' + description.slice(0, end));
                description = description.slice(end);
                if (description.startsWith(' ')) description = description.slice(1);
            }
        });
        tty_end_menu(window, 'Enable which game extensions?');
        const selected = await tty_select_menu(window, PICK_ANY);
        if (!selected.cancelled) selectModules(choices, selected);
        return !selected.cancelled;
    } finally {
        await tty_destroy_nhwindow(window);
        for (const [key, descriptor] of saved) {
            if (descriptor) Object.defineProperty(game, key, descriptor);
            else delete game[key];
        }
        if (ttyDisplay) {
            for (const key of Object.keys(ttyDisplay)) delete ttyDisplay[key];
            Object.assign(ttyDisplay, ttySaved);
            game.ttyDisplay = ttyDisplay;
        } else {
            delete game.ttyDisplay;
        }
        for (let row = 0; row < screen.length; row++)
            for (let col = 0; col < screen[row].length; col++) {
                const cell = screen[row][col];
                display.setCell(col, row, cell.ch, cell.color, cell.attr);
            }
        tty_curs_base(base.x + 1, base.y);
        display.setCursor(cursor[0], cursor[1]);
        display.cursSet(cursor[2]);
    }
}
