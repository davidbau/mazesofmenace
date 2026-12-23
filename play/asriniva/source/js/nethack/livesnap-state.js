import { createNativeRecordViews } from "./native/record-views.js";
import schema from '../../phase2/state/livesnap.schema.json' with { type: 'json' };
import ruleset from '../../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { isaac64_init } from '../isaac64.js';

// Signed native turns and prices use canonical decimal strings on the wire.
export function signed64(value) {
    return typeof value === 'string' && value.length <= 20 && /^(0|-?[1-9]\d*)$/.test(value)
        && String(BigInt.asIntN(64, BigInt(value))) === value;
}

// Only active disguise details require storage. Ignore stale native appearance data.
export function emptyExtra({extra,appearance:a}) {
    return Object.values(extra).every(v=>v==null) && a?.fruit==null && a?.altarAlignment==null && a?.objectSpecies==null;
}

export const tty=env=>env.start('wintty').environment.nativeContext;

export function inMap(x,y) {
    return Number.isInteger(x) && x > 0 && x < 80 && Number.isInteger(y) && y >= 0 && y < 21;
}

export function onMap(position) {
    return Array.isArray(position) && position.length === 2 && inMap(position[0],position[1]);
}

export function fitsText(text, max) {
    if (text.length > max)
        for (const _ of text) if (--max < 0) return false;
    return true;
}

export function distinct(values) {
    return new Set(values).size === values.length;
}

// Scope and directory are validated before resolving native identities.
export function refId(ref) {
    const path = ref?.$ref;
    return path?.slice(path.lastIndexOf('/') + 1);
}

// A floor pile lists the top first. Punishment display order starts at the bottom.
export function punishmentOrder({ball,chain}, piles) {
    if (!ball || !chain) return;
    const a=refId(ball), b=refId(chain);
    for (const {objects=[]} of piles ?? []) {
        const i=objects.indexOf(a), j=objects.indexOf(b);
        if (i>=0 && j>=0) return i<j ? ['chain','ball'] : ['ball','chain'];
    }
}

export function entityLink(group, id, part = '') {
    return {$ref: part + '#/entities/' + group + '/' + id};
}

export function lookup(registry, id) {
    const node = registry?.get(id);
    if (!node) throw Error('Dangling Livesnap entity ' + id);
    return node;
}

// Native object and monster IDs are positive unsigned integers. A zero
// remnant ID is handled separately by the attached-monster reader.
export function entityNumber(id, kind) {
    if (typeof id !== 'string') return 0;
    const n = Number(id.slice(kind.length + 1));
    return Number.isInteger(n) && n > 0 && n <= 0xffffffff && id === kind + ':' + n ? n : 0;
}

// Membership strings and overview slots can outlive the room they named.
export function roomIndex(id, count, label) {
    const i = Number(id?.slice(5));
    if (!Number.isInteger(i) || i < 0 || i >= count || id !== 'room:' + i) invalid(label);
    return i;
}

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

// The version-1 schema also supplies choices whose order matches native indices.
export const defs = schema.$defs;
export const engravingTypes = defs.engravingContext.properties.type.enum;
export { ruleset, createNativeRecordViews as recordViews };
export { snap } from './livesnap-extensions.js';
export const enums = ruleset.enums;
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

// Registry order is canonical. These sets occupy at most 32 bits in native storage.
export function enumMask(group, keys = []) {
    return keys.reduce((mask,key)=>mask|enumIndex(group,key),0);
}
export function maskKeys(group, mask) {
    return enums[group].filter(t=>mask&t.cValue).map(t=>t.key);
}

const utf8Decoder = new TextDecoder('utf-8', {ignoreBOM:true});
const utf8Encoder = new TextEncoder();

export function nativeLevel(env, id) {
    return env.levelAddresses.get(id) ?? invalid('level ID ' + id);
}

// Unplaced branches can retain a positive depth with dnum == n_dgns.
// Never index the dungeon array for a floating endpoint.
export function levelId(env, {dnum,dlevel} = env.globals.u.uz) {
    if (dlevel > 0 && dnum >= 0 && dnum < env.globals.svn.n_dgns)
        return 'level:' + (env.globals.svd.dungeons[dnum].ledger_start + dlevel);
}

// Both zero and the invalidated digging sentinel (-1) mean no remembered level.
export function transferLevel(env, location, row, key, writing) {
    if (writing) [location.dnum,location.dlevel] = row[key] == null ? [0,0] : nativeLevel(env,row[key]);
    else {
        const id = levelId(env,location);
        if (id) row[key] = id;
    }
}

export function decodeNativeText(bytes) {
    if (!/[^\x00-\x7f]/.test(bytes)) return bytes;
    return utf8Decoder.decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
}

// Validated byte overrides can include a partial UTF-8 sequence, even in a long engraving.
export function encodeNativeText(text, bytes) {
    if (bytes) return bytes.map(b=>String.fromCharCode(b)).join('');
    if (!/[^\x00-\x7f]/.test(text)) return text;
    return Array.from(utf8Encoder.encode(text), b => String.fromCharCode(b)).join('');
}

// The input already contains native bytes, including any saved partial UTF-8 sequence.
export function writeCString(memory, field, bytes, label = 'native string') {
    if (bytes.includes('\0') || bytes.length >= field.length) invalidState(label);
    memory.writeString(field.address, bytes);
}

// A launch spelling can already reproduce a truncated native UTF-8 string.
export function nativeSpelling(name, original) {
    return original !== undefined && decodeNativeText(original) === name ? original : encodeNativeText(name);
}

// Preserve bytes only when the decoded text loses the original spelling.
export function portableText(raw, store, original) {
    const text = decodeNativeText(raw);
    if (text.includes('\uFFFD') && raw !== nativeSpelling(text,original))
        store(Array.from(raw,c=>c.charCodeAt(0)));
    return text;
}

// Native text extensions spell their diagnostic labels in their wire keys.
export const textLabel = key => key.split('.').at(-1).replaceAll('-', ' ');

export function textSpelling(bytes, text, limit = Infinity, fallback) {
    if (!Array.isArray(bytes) || !bytes.length || bytes.length >= limit) return;
    for (const b of bytes) if (!Number.isInteger(b) || b < 1 || b > 255) return;
    const raw = encodeNativeText(text,bytes);
    if (decodeNativeText(raw) === text && raw !== (fallback ?? encodeNativeText(text))) return raw;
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

// Lua draws from core. Its reserved stream is fixed by the seed (FIELDS 4.4).
let luaSeed, luaStream;
export function reservedLuaStream(seed) {
    if (seed !== luaSeed || !luaStream) {
        const bytes = new Uint8Array(8);
        new DataView(bytes.buffer).setBigUint64(0, BigInt(seed), true);
        luaStream = encodeStream(isaac64_init(bytes));
        luaSeed = seed;
    }
    return {...luaStream, memory:luaStream.memory.slice(), results:luaStream.results.slice()};
}

export function readRng(env, seed) {
    const [core,display] = env.state('rnd').rnglist, {boundaryReseeding} = env;
    return {core:encodeStream(core.rng_state), display:encodeStream(display.rng_state),
        lua:reservedLuaStream(seed), ...boundaryReseeding && {boundaryReseeding}};
}

export function writeRng(env, {core,display,boundaryReseeding}) {
    env.boundaryReseeding = boundaryReseeding;
    const word = hex => BigInt('0x' + hex);
    for (const [i, stream] of [core,display].entries()) {
        const {accumulator,lastResult,counter,remaining,memory,results} = stream;
        Object.assign(env.state('rnd').rnglist[i].rng_state, {
            a:word(accumulator), b:word(lastResult), c:word(counter), n:remaining,
            m:memory.map(word), r:results.map(word), shared:false
        });
    }
}

// Native names follow the pinned v1 property order. A dash reserves a
// separately handled value. Variants share only their common fields.
export function schemaFields(name, fields, numbers = true) {
    const {properties, oneOf} = defs[name];
    const names = fields.match(/\S+/g) ?? [], groups = {};
    let i = 0;
    for (const [key, spec] of Object.entries(properties ?? oneOf[0].properties)) {
        let mode;
        if (spec.type === 'boolean') mode = spec.default ? '!' : '?';
        else if (numbers && spec.type === 'integer') mode = '';
        else if (numbers && spec.$ref === '#/$defs/int64') mode = '$';
        else continue;
        if (oneOf && !oneOf.every(row => Object.hasOwn(row.properties,key))) continue;
        const native = names[i++];
        if (!native || native === '-') continue;
        const [field, owner = 'main'] = native.split('.').reverse();
        (groups[owner] ??= []).push(key + ':' + mode + field);
    }
    if (i !== names.length) throw Error('Review fields for ' + name);
    for (const owner in groups) groups[owner] = groups[owner].join(' ');
    return groups;
}
export const flagFields = (name, fields) => schemaFields(name, fields, false);
export const recordFields = (name, fields) => schemaFields(name, fields).main;

// Static wire key -> native field mappings. ? and ! mark flags defaulting to false and true, $ a decimal
// string. A lone wire key maps camelCase to snake_case. A third component names a ruleset enum.
const mappings = new Map();
export function scalarFields(mapping) {
    if (!mappings.has(mapping)) {
        mappings.set(mapping, mapping.split(/\s+/).map(pair => {
            const [key, field = key, group] = pair.split(':');
            const mode = field[0];
            const name = mode === '?' || mode === '!' || mode === '$' ? field.slice(1) : field;
            if (pair === key) return [name, name.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), mode, group];
            return [key, name, mode, group];
        }));
    }
    return mappings.get(mapping);
}

export function scalars(c, out, mapping, writing, omitZero = false) {
    for (const [key, field, mode, group] of scalarFields(mapping)) {
        if (!(field in c)) throw Error('Missing NetHack field ' + field);
        if (group) {
            if (writing) c[field] = omitZero && out[key] == null ? 0 : enumIndex(group, out[key]);
            else if (!omitZero || c[field]) out[key] = enumKey(group, c[field]);
        } else if (mode === '?' || mode === '!') {
            const fallback = mode === '!';
            if (writing) c[field] = Number(out[key] ?? fallback);
            else if (Boolean(c[field]) !== fallback) out[key] = !fallback;
        } else if (writing) writeNumber(c, field, out[key] ?? 0, key);
        else if (!omitZero || c[field]) out[key] = mode === '$' ? String(c[field]) : Number(c[field]);
    }
}
// Adjacent default-false flags, in order from the lowest named bit.
// Import starts with any other packed fields. Export leaves those fields untouched.
export function transferBits(writing,row,bits,mask,...keys) {
    for (const key of keys) {
        if (writing) {
            if (row[key]) bits |= mask;
        } else if (bits & mask) row[key] = true;
        mask <<= 1;
    }
    return bits;
}

export function coord(writing, c, out, key, x='x', y='y') {
    if (writing) {
        writeNumber(c, x, out[key][0], key);
        writeNumber(c, y, out[key][1], key);
    } else out[key] = [c[x], c[y]];
}

export function writeNumber(c, field, value, key, reject = invalidState) {
    c[field] = typeof c[field] === 'bigint' ? BigInt(value) : Number(value);
    if (typeof value === 'string' ? BigInt(c[field]) !== BigInt(value) : Number(c[field]) !== value)
        reject(key + ' outside native range');
}

// Native lists with zero padding. Room memberships and achievements need
// a terminator. Counted arrays and full discovery tables can use every slot.
export function transferSlots(writing, slots, row, key, encode, decode, terminated) {
    if (writing) {
        const entries = row[key] ?? [];
        if (entries.length > slots.length || (terminated && entries.length === slots.length)) invalidState(terminated || key+' length');
        for (let i=0; i<slots.length; i++) slots[i] = i<entries.length ? encode(entries[i]) : 0;
    } else for (const value of slots) {
        if (!value) break;
        (row[key] ??= []).push(decode(value));
    }
}

// Wire order starts at the head. Allocate tail first to preserve native list order.
export function writeList(views, type, rows, fill, link='next') {
    let head=0;
    for(let i=(rows?.length??0)-1;i>=0;i--){
        const node=views.allocate(type);
        fill(node,rows[i],i);
        node[link]=head;
        head=node;
    }
    return head;
}

// Explicit record types remain available to low-level callers.
export function gameGlobals(env) {
    return (name, type) => type ? env.views.record(type, env.requireGlobal(name)) : env.globals[name];
}

// Native lists and wire arrays both start at the head. Use the wire index
// even on reverse allocation so byte overrides stay attached to their row.
export function transferList(env,writing,owner,field,type,rows,key,transfer,link='next'){
    if(writing)owner[field]=writeList(env.views,type,rows[key],transfer,link);
    else for(let p=owner[field];p;p=p[link]){
        const entries=rows[key]??=[], row={};
        transfer(p,row,entries.length);
        entries.push(row);
    }
}
