// The LiveSnap codec core. Every transfer function runs in both directions:
// with `writing` true it copies a wire record into native C state (import),
// otherwise it fills the wire record from native state (export). Using one
// function for both directions keeps each wire field and its C member together.
//
// A record table names the wire key on the left and the C member on the right:
//   numbers   JSON integers                 { hitPoints: 'mhp' }
//   int64     canonical decimal strings     { lastMove: 'mlstmv' }
//   flags     booleans, omitted when false  { fleeing: 'mflee' }
//   trueFlags booleans, omitted when true   { autoDig: 'autodig' }
//   choices   ruleset enum keys             { weaponPreference: ['weapon_check', 'weaponCheck'] }
// A missing wire value imports as zero, false (true for trueFlags) or the enum's first
// native value. With `omitZero`, export also skips zero numbers and choices, and a
// missing choice imports as native zero.
import { enumIndex, enumKey } from './livesnap-state.js';

// 64-bit C members read back as BigInt. The wire carries them as strings.
export function store(c, field, value) {
    c[field] = typeof c[field] === 'bigint' ? BigInt(value) : Number(value);
}

export function record(c, row, {numbers = {}, int64 = {}, flags = {}, trueFlags = {}, choices = {}}, writing, omitZero = false) {
    for (const [key, field] of Object.entries(numbers)) {
        if (writing) store(c, field, row[key] ?? 0);
        else if (!omitZero || c[field]) row[key] = Number(c[field]);
    }
    for (const [key, field] of Object.entries(int64)) {
        if (writing) store(c, field, row[key] ?? 0);
        else if (!omitZero || c[field]) row[key] = String(c[field]);
    }
    for (const [key, field] of Object.entries(flags)) {
        if (writing) c[field] = Number(!!row[key]);
        else if (c[field]) row[key] = true;
    }
    for (const [key, field] of Object.entries(trueFlags)) {
        if (writing) c[field] = Number(row[key] ?? true);
        else if (!c[field]) row[key] = false;
    }
    for (const [key, [field, group]] of Object.entries(choices)) {
        if (writing) c[field] = omitZero && row[key] == null ? 0 : enumIndex(group, row[key]);
        else if (!omitZero || c[field]) row[key] = enumKey(group, c[field]);
    }
}

// A wire [x, y] pair stored in two C members.
export function coord(writing, c, row, key, x = 'x', y = 'y') {
    if (writing) [c[x], c[y]] = row[key];
    else row[key] = [c[x], c[y]];
}

// Adjacent default-false flags packed into one C integer, starting at bit `mask`.
// Import starts from any other packed value. Export leaves `bits` untouched.
export function bits(writing, row, value, mask, ...keys) {
    for (const key of keys) {
        if (writing) {
            if (row[key]) value |= mask;
        } else if (value & mask) row[key] = true;
        mask <<= 1;
    }
    return value;
}

// A zero-padded C array holding a wire list. Export stops at the first zero.
export function slots(writing, array, row, key, encode, decode) {
    if (writing) {
        const entries = row[key] ?? [];
        for (let i = 0; i < array.length; i++) array[i] = i < entries.length ? encode(entries[i]) : 0;
    } else for (const value of array) {
        if (!value) break;
        (row[key] ??= []).push(decode(value));
    }
}

// A wire ruleset enum stored as its native index, or a fixed list of labels in native order.
export function choice(writing, c, field, row, key, labels) {
    if (writing) c[field] = labels.indexOf(row[key]);
    else row[key] = labels[c[field]];
}
