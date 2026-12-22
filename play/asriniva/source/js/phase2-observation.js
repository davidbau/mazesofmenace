import { DEC_TO_UNICODE } from './dec-graphics.js';

// 16 palette colors plus the terminal default, each with eight attribute masks.
const palette = Array.from({ length: 17 * 8 }, () => []);
function cell(ch, color = 16, attr = 0) {
    // Bound each style to 256 slots. Compare the full character before reuse.
    const index = ch.charCodeAt(0) & 255;
    const row = palette[color * 8 + attr];
    if (row[index]?.ch !== ch)
        row[index] = Object.freeze({ ch, color: color === 16 ? 'default' : color, attr });
    return row[index];
}
const blank = cell(' ');
// Positive masks set bold, underline and inverse. Negative masks clear them.
const styles = { 1: 2, 4: 4, 7: 1, 22: ~2, 24: ~4, 27: ~1 };

// The recorder emits SGR, cursor-forward runs and DEC shift-in/shift-out.
export function decodeFrame({ screen, cursor: [col, row] }) {
    const cells = Array.from({ length: 24 }, () => Array(80).fill(blank));
    const tokens = /\x1b\[([\d;]*)([Cm])|[^\x1b]+|\x1b/gu;
    let x = 0, y = 0, color = 16, attr = 0, dec = false;
    for (let match; (match = tokens.exec(screen));) {
        const [run, params, control] = match;
        if (control === 'C') {
            x += Number(params) || 1;
        } else if (control === 'm') {
            for (const part of params.includes(';') ? params.split(';') : [params]) {
                const n = Number(part), mask = styles[n];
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
    return { cells, cursor: { row, col, visible: true } };
}

export function canonicalRng(rawLogText) {
    const calls = /^(?:\d+[ \t]+)?((?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\))[ \t]*=[ \t]*(-?\d+)(?=\s|$)/gm;
    return Array.from(rawLogText.matchAll(calls), ([, call, result]) => call + '=' + result);
}
