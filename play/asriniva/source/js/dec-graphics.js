import { DEC_TO_UNICODE as base } from './terminal.js';

// The frozen terminal omits these VT100 special graphics.
export const DEC_TO_UNICODE = {
    ...base, b: '␉', c: '␌', d: '␍', e: '␊', h: '␤', i: '␋', p: '⎻', r: '⎼', '}': '£'
};
