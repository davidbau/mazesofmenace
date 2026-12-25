import { DEC_TO_UNICODE } from './dec-graphics.js';

const palette = Array.from({ length: 17 * 8 }, () => []);
const blank = Object.freeze({ ch:' ', color:'default', attr:0 });
const line = Array(80).fill(blank);
// Positive masks set bold, underline and inverse. Negative masks clear them.
const styles = { 1: 2, 4: 4, 7: 1, 22: ~2, 24: ~4, 27: ~1 };

// The recorder emits SGR, cursor-forward runs and DEC shift-in/shift-out.
// Cursor-forward stands for a run of spaces the C screen buffer drew in the
// SGR state active at that point, so the skipped cells keep that style.
export function decodeFrame({ screen, cursor: [col, row] }) {
    // Copy each row. A caller can edit its own observation after Undo.
    const cells = [];
    while (cells.length < 24) cells.push(line.slice());
    let x = 0, y = 0, color = 16, attr = 0, dec = false;
    for (const [run, params, control] of screen.matchAll(/\x1b\[([\d;]*)([Cm])|[^\x1b]+|\x1b/gu)) {
        if (control === 'C') {
            const end = x + (Number(params) || 1);
            if ((color !== 16 || attr) && y < 24) {
                const cache = palette[color * 8 + attr];
                if (cache[32]?.ch !== ' ') cache[32] = Object.freeze({ch:' ', color:color === 16 ? 'default' : color, attr});
                const space = cache[32];
                for (; x < end && x < 80; x++) cells[y][x] = space;
            }
            x = end;
        } else if (control === 'm') {
            for (const part of params.includes(';') ? params.split(';') : [params]) {
                const n = Number(part), mask = styles[n];
                if (mask) attr = mask < 0 ? attr & mask : attr | mask;
                else if (n === 0) { color = 16; attr = 0; }
                else if (n === 39) color = 16;
                else if (n >= 30 && n <= 37) color = n - 30;
                else if (n >= 90 && n <= 97) color = n - 82;
            }
        } else {
            const cache = palette[color * 8 + attr];
            for (let ch of run) {
                if (ch === '\n') { y++; x = 0; continue; }
                if (ch === '\x0e' || ch === '\x0f') { dec = ch === '\x0e'; continue; }
                // Bound each style to 256 slots and check the whole character on collisions.
                if (dec) ch = DEC_TO_UNICODE[ch] || ch;
                const i = ch.charCodeAt(0) & 255;
                if (cache[i]?.ch !== ch) cache[i] = Object.freeze({ch, color:color === 16 ? 'default' : color, attr});
                if (y < 24 && x < 80) cells[y][x] = cache[i];
                x++;
            }
        }
    }
    return { cells, cursor: { row, col, visible: true } };
}
