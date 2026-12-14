import { DEC_TO_UNICODE } from './dec-graphics.js';

// The recorder emits SGR, cursor-forward runs and DEC shift-in/shift-out.
export function decodeFrame({ screen, cursor: [col, row] }) {
    const cells = new Array(24);
    for (let i = 0; i < 24; i++) cells[i] = new Array(80);
    const tokens = /\x1b\[([\d;]*)([Cm])|([^\x1b\n\x0e\x0f]+|[\s\S])/gu;
    let x = 0, y = 0, color = 'default', attr = 0, dec = false;
    for (let match; (match = tokens.exec(screen));) {
        const [, params, control, run] = match;
        if (control === 'C') {
            x += Number(params) || 1;
        } else if (control === 'm') {
            for (const part of params.includes(';') ? params.split(';') : [params]) {
                const n = Number(part);
                if (n === 0) { color = 'default'; attr = 0; }
                else if (n === 1) attr |= 2;
                else if (n === 4) attr |= 4;
                else if (n === 7) attr |= 1;
                else if (n === 22) attr &= ~2;
                else if (n === 24) attr &= ~4;
                else if (n === 27) attr &= ~1;
                else if (n === 39) color = 'default';
                else if (n >= 30 && n <= 37) color = n - 30;
                else if (n >= 90 && n <= 97) color = n - 90 + 8;
            }
        } else if (run === '\n') {
            y++;
            x = 0;
        } else if (run === '\x0e' || run === '\x0f') {
            dec = run === '\x0e';
        } else {
            for (const ch of run) {
                if (y < 24 && x < 80) cells[y][x] = { ch: (dec && DEC_TO_UNICODE[ch]) || ch, color, attr };
                x++;
            }
        }
    }
    for (const line of cells)
        for (let col = 0; col < 80; col++)
            line[col] ??= { ch: ' ', color: 'default', attr: 0 };
    return { cells, cursor: { row, col, visible: true } };
}

export function canonicalRng(rawLogText) {
    const calls = /^(?:\d+[ \t]+)?((?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\))[ \t]*=[ \t]*(-?\d+)(?=\s|$)/gm;
    return Array.from(rawLogText.matchAll(calls), ([, call, result]) => call + '=' + result);
}
