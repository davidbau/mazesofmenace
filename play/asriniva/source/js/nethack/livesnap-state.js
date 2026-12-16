import { createNativeRecordViews } from "./native/record-views.js";
import registry from '../../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { isaac64_init } from '../isaac64.js';

export function invalid(reason) {
    throw TypeError('Invalid Livesnap ' + reason);
}

export function invalidState(reason) {
    throw Error('Invalid Livesnap ' + reason);
}

// Portable rulesets and glyphs are JSON records. Object key order is immaterial.
export function sameJson(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object'
        || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && sameJson(a[k], b[k]));
}

export const enums = registry.enums;
// Terrain, dungeon and transition masks use zero followed by one bit per choice.
const masks = (...keys) => keys.map((key,i) => ({key, cValue:i ? 2 ** (i-1) : 0}));
const enumTables = Object.fromEntries(Object.entries({
    ...enums,
    alignmentMask: masks('unaligned','chaotic','neutral','lawful'),
    arrivalMask: masks('ordinary','stairs','falling','portal'),
    doorMask: masks('doorway','broken','open','closed','locked')
}).map(([group, rows]) => [group, {
    byIndex: new Map(rows.map(row => [row.cValue ?? row.cIndex, row])),
    byKey: new Map(rows.map(row => [row.key, row]))
}]));
export const objectTypes = enumTables.object;
export const delayedShapeChanges = ['none', 'polymorph', 'lycanthropy'];

const utf8Decoder = new TextDecoder('utf-8', {ignoreBOM:true});
const utf8Encoder = new TextEncoder();

export function savedLedger(env, id) {
    const ledger = Number(id.slice(6));
    if (id !== 'level:' + ledger || !Number.isInteger(ledger) || ledger < 1 || ledger > env.resolve('maxledgerno')())
        invalid('level ID ' + id);
    return ledger;
}

export function decodeNativeText(bytes) {
    if (!/[^\x00-\x7f]/.test(bytes)) return bytes;
    return utf8Decoder.decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
}

export function encodeNativeText(text) {
    if (!/[^\x00-\x7f]/.test(text)) return text;
    return Array.from(utf8Encoder.encode(text), b => String.fromCharCode(b)).join('');
}

export function enumKey(group, index) {
    const row = enumTables[group].byIndex.get(Number(index));
    if (!row) throw Error(`Unknown ${group} value ${index}`);
    return row.key;
}

export function enumIndex(group, key) {
    const row = enumTables[group].byKey.get(key);
    if (!row) throw Error(`Unknown ${group} key ${key}`);
    return row.cValue ?? row.cIndex;
}

function encodeStream(ctx) {
    const hex = word => word.toString(16).padStart(16, '0');
    return { algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
        accumulator: hex(ctx.a), lastResult: hex(ctx.b), counter: hex(ctx.c), remaining: ctx.n,
        memory: Array.from(ctx.m, hex), results: Array.from(ctx.r, hex) };
}

export function reservedLuaStream(seed) {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigUint64(0, BigInt(seed), true);
    return encodeStream(isaac64_init(bytes));
}

export function readRng(environment, seed) {
    const [core, display] = environment.state('rnd').rnglist;
    return { core: encodeStream(core.rng_state), display: encodeStream(display.rng_state),
        lua: reservedLuaStream(seed),
        ...(environment.boundaryReseeding && {boundaryReseeding:environment.boundaryReseeding}) };
}

export function writeRng(environment, saved) {
    environment.commandBatches = undefined;
    environment.boundaryReseeding = saved.boundaryReseeding;
    for (const [i, stream] of [saved.core, saved.display].entries()) {
        const ctx = environment.state('rnd').rnglist[i].rng_state;
        const word = hex => BigInt('0x' + hex);
        ctx.a = word(stream.accumulator);
        ctx.b = word(stream.lastResult);
        ctx.c = word(stream.counter);
        ctx.n = stream.remaining;
        for (let j=0;j<256;j++) {
            ctx.m[j]=word(stream.memory[j]);
            ctx.r[j]=word(stream.results[j]);
        }
    }
}

export function gameGlobals(environment) {
    const views = createNativeRecordViews(environment), cache = new Map();
    return (name, type) => {
        if (!cache.has(name)) {
            type ??= name.startsWith('sv') ? 'struct instance_globals_saved_'+name.slice(2)
                : name.length===2 && name[0]==='g' ? 'struct instance_globals_'+name[1] : 'struct '+name;
            cache.set(name, views.record(type,environment.requireGlobal(name)));
        }
        return cache.get(name);
    };
}
