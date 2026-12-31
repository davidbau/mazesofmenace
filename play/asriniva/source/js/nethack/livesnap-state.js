import schema from '../../phase2/state/livesnap.schema.json' with { type: 'json' };
import ruleset from '../../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import layouts from '../wasm/tu-layouts.json' with { type: 'json' };
import { isaac64_init } from '../isaac64.js';
import { COLNO, ROOMOFFSET, ROWNO } from '../const.js';

export const tty=env=>env.start('wintty').environment.nativeContext;

export function inMap(x,y) {
    return Number.isInteger(x) && x > 0 && x < COLNO && Number.isInteger(y) && y >= 0 && y < ROWNO;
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
    const number = Number(id.slice(kind.length + 1));
    return Number.isInteger(number) && number > 0 && number <= 0xffffffff && id === kind + ':' + number ? number : 0;
}

// A wire room ID 'room:N' names native room index N. Map squares and room
// membership lists store the index plus ROOMOFFSET.
export const roomIndex = id => Number(id.slice(5));
export const roomNumber = id => roomIndex(id) + ROOMOFFSET;
export const roomId = number => 'room:' + (number - ROOMOFFSET);

// One C char as wire text. NUL is the empty string.
export const charText = byte => byte ? String.fromCharCode(byte & 255) : '';
export const charByte = text => text.charCodeAt(0) || 0;

export function invalid(reason) {
    throw TypeError('Invalid Livesnap ' + reason);
}

export function invalidState(reason) {
    throw Error('Invalid Livesnap ' + reason);
}

// Portable rulesets and glyphs are JSON records. Object key order is immaterial.
export function sameJson(left, right) {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
        || Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}

// The version-1 schema also supplies choices whose order matches native indices.
export const defs = schema.$defs;
export const engravingTypes = defs.engravingContext.properties.type.enum;
export { layouts, ruleset };
export { snap } from './livesnap-extensions.js';
export const {enums} = ruleset;
// Terrain, dungeon and transition masks use zero followed by one bit per choice.
const masks = (...keys) => keys.map((key,i) => ({key, cValue:i ? 2 ** (i-1) : 0}));
const enumTables = Object.fromEntries(Object.entries({
    ...enums,
    // Align2amask(noncoalignment()) rolls once per use, so a quest altar can hold 3. Amask2align() reads that as lawful.
    alignmentMask: [{key:'lawful', cValue:3}, ...masks('unaligned','chaotic','neutral','lawful')],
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
    return enums[group].filter(entry=>mask&entry.cValue).map(entry=>entry.key);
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
export function transferLevel(env, location, row, key, importing) {
    if (importing) [location.dnum,location.dlevel] = row[key] == null ? [0,0] : nativeLevel(env,row[key]);
    else {
        const id = levelId(env,location);
        if (id) row[key] = id;
    }
}

export function decodeNativeText(bytes) {
    if (!/[^\x00-\x7f]/.test(bytes)) return bytes;
    return utf8Decoder.decode(Uint8Array.from(bytes, ch => ch.charCodeAt(0)));
}

export const readText = (memory, pointer) => decodeNativeText(memory.readString(Number(pointer.address ?? pointer)));

// U+FFFD stands for a byte that was not UTF-8. Writing it as one invalid byte
// keeps the text's width on screen and lets it fit its native buffer.
export function encodeNativeText(text) {
    if (!/[^\x00-\x7f]/.test(text)) return text;
    return Array.from(utf8Encoder.encode(text), byte => String.fromCharCode(byte)).join('')
        .replaceAll('\xef\xbf\xbd', '\xff');
}

// The input already contains native bytes, including any truncated launch UTF-8 sequence.
export function writeCString(memory, field, bytes, label = 'native string') {
    if (bytes.includes('\0') || bytes.length >= field.length) invalidState(label);
    memory.writeString(field.address, bytes);
}

// A launch spelling can already reproduce a truncated native UTF-8 string.
export function nativeSpelling(name, original) {
    return original !== undefined && decodeNativeText(original) === name ? original : encodeNativeText(name);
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

function encodeStream({a, b, c, n, m, r}) {
    const hex = word => word.toString(16).padStart(16, '0');
    return {algorithm:'isaac64', algorithmVersion:1, wordEncoding:'u64-lower-hex-16',
        accumulator:hex(a), lastResult:hex(b), counter:hex(c), remaining:n,
        memory:Array.from(m, hex), results:Array.from(r, hex)};
}

// Lua draws from core. Its reserved stream is fixed by the seed (FIELDS 4.4).
let luaSeed, luaStream;
function reservedLuaStream(seed) {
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
            m:memory.map(word), r:results.map(word)
        });
    }
}

export function* nodes(head, nextOf = node => node.next) {
    for (let node = head; node; node = nextOf(node)) yield node;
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

// Row `index` of a native global array of records.
export function globalRecord(env, name, type, index) {
    return env.views.record(type, env.requireGlobal(name) + env.ctypes.size(type) * index);
}

// Explicit record types remain available to low-level callers.
export function gameGlobals(env) {
    return (name, type) => type ? env.views.record(type, env.requireGlobal(name)) : env.globals[name];
}

// Native lists and wire arrays both start at the head. Use the wire index
// even on reverse allocation so byte overrides stay attached to their row.
export function transferList(env,importing,owner,field,type,rows,key,transfer,link='next'){
    if(importing)owner[field]=writeList(env.views,type,rows[key],transfer,link);
    else for(const node of nodes(owner[field],node=>node[link])){
        const entries=rows[key]??=[], row={};
        transfer(node,row,entries.length);
        entries.push(row);
    }
}
