// The LiveSnap codec core. Every transfer function runs in both directions:
// with `importing` true it copies a wire record into native C state (import),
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
import { entityNumber, enumIndex, enumKey } from './livesnap-state.js';

// 64-bit C members read back as BigInt. The wire carries them as strings.
export function store(native, field, value) {
    native[field] = typeof native[field] === 'bigint' ? BigInt(value) : Number(value);
}

export function record(native, row, {numbers = {}, int64 = {}, flags = {}, trueFlags = {}, choices = {}}, importing, omitZero = false) {
    for (const [fields, encode] of [[numbers, Number], [int64, String]]) for (const [key, field] of Object.entries(fields)) {
        if (importing) store(native, field, row[key] ?? 0);
        else if (!omitZero || native[field]) row[key] = encode(native[field]);
    }
    for (const [key, field] of Object.entries(flags)) {
        if (importing) native[field] = Number(!!row[key]);
        else if (native[field]) row[key] = true;
    }
    for (const [key, field] of Object.entries(trueFlags)) {
        if (importing) native[field] = Number(row[key] ?? true);
        else if (!native[field]) row[key] = false;
    }
    for (const [key, [field, group]] of Object.entries(choices)) {
        if (importing) native[field] = omitZero && row[key] == null ? 0 : enumIndex(group, row[key]);
        else if (!omitZero || native[field]) row[key] = enumKey(group, native[field]);
    }
}

// A native ID number, zero for none, that the wire spells 'kind:number' or omits.
export function transferId(importing, native, field, row, key, kind) {
    if (importing) native[field] = entityNumber(row[key], kind);
    else if (native[field]) row[key] = kind + ':' + native[field];
}

// A wire [x, y] pair stored in two C members.
export function coord(importing, native, row, key, x = 'x', y = 'y') {
    if (importing) [native[x], native[y]] = row[key];
    else row[key] = [native[x], native[y]];
}

// Adjacent default-false flags packed into one C integer, starting at bit `mask`.
// Import starts from any other packed value. Export leaves `bits` untouched.
export function bits(importing, row, value, mask, ...keys) {
    for (const key of keys) {
        if (importing) {
            if (row[key]) value |= mask;
        } else if (value & mask) row[key] = true;
        mask <<= 1;
    }
    return value;
}

// A zero-padded C array holding a wire list. Export stops at the first zero.
export function slots(importing, array, row, key, encode, decode) {
    if (importing) {
        const entries = row[key] ?? [];
        for (let i = 0; i < array.length; i++) array[i] = i < entries.length ? encode(entries[i]) : 0;
    } else for (const value of array) {
        if (!value) break;
        (row[key] ??= []).push(decode(value));
    }
}

// A wire ruleset enum stored as its native index, or a fixed list of labels in native order.
export function choice(importing, native, field, row, key, labels) {
    if (importing) native[field] = labels.indexOf(row[key]);
    else row[key] = labels[native[field]];
}
