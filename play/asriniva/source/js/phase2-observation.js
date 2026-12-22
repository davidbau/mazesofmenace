import { DEC_TO_UNICODE } from './dec-graphics.js';

// 16 palette colors plus the terminal default, each with eight attribute masks.
const palette = Array(17 * 8 * 256);
function cell(ch, color = 16, attr = 0) {
    // Bound each style to 256 slots. Compare the full character before reuse.
    const slot = (color * 8 + attr) * 256 + (ch.charCodeAt(0) & 255);
    if (palette[slot]?.ch !== ch)
        palette[slot] = Object.freeze({ ch, color: color === 16 ? 'default' : color, attr });
    return palette[slot];
}
const blank = cell(' ');
// Positive masks set bold, underline and inverse. Negative masks clear them.
const styles = { 1: 2, 4: 4, 7: 1, 22: ~2, 24: ~4, 27: ~1 };

// A redraw or rewind can repeat the same text with a different cursor.
// Retain only the most recent grid and share only its frozen cells.
let previous, grid;
export function decodeFrame({ screen, cursor: [col, row] }) {
    if (screen !== previous) {
        // The recorder emits SGR, cursor-forward runs and DEC shift-in/shift-out.
        const cells = Array.from({ length: 24 }, () => Array(80).fill(blank));
        let x = 0, y = 0, color = 16, attr = 0, dec = false;
        for (const [run, params, control] of screen.matchAll(/\x1b\[([\d;]*)([Cm])|[^\x1b]+|\x1b/gu)) {
            if (control === 'C') {
                x += +params || 1;
            } else if (control === 'm') {
                for (const part of params.split(';')) {
                    const n = +part, mask = styles[n];
                    if (mask) attr = mask < 0 ? attr & mask : attr | mask;
                    else if (n === 0) { color = 16; attr = 0; }
                    else if (n === 39) color = 16;
                    else if (n >= 30 && n <= 37) color = n - 30;
                    else if (n >= 90 && n <= 97) color = n - 90 + 8;
                }
            } else {
                for (const ch of run) {
                    if (ch === '\n') { y++; x = 0; continue; }
                    if (ch === '\x0e' || ch === '\x0f') { dec = ch === '\x0e'; continue; }
                    if (y < 24 && x < 80)
                        cells[y][x] = cell(dec && DEC_TO_UNICODE[ch] || ch, color, attr);
                    x++;
                }
            }
        }
        grid = cells;
        previous = screen;
    }
    return { cells: grid.map(line => line.slice()), cursor: { row, col, visible: true } };
}
