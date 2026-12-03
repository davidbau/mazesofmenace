// @ts-nocheck
// game.js — Core game data structures.
// C ref: rm.h struct rm, dungeon.h, you.h
import { COLNO, ROWNO, STONE } from './const.js';
import { NO_COLOR } from './terminal.js';
import { CLONE } from './state.js';
// C obj.h: scalar #define aliases in struct obj.  Store each value once,
// while keeping the C field names at the call sites.  These accessors belong
// to the prototype: struct copies and saves contain the real fields only.
const objProto = {};
for (const [alias, field] of Object.entries({
    on_ice: 'recharged',
    orotten: 'oeroded', odiluted: 'oeroded', norevive: 'oeroded2',
    degraded_horn: 'obroken', opoisoned: 'otrapped',
    leashmon: 'corpsenm', fromsink: 'corpsenm', novelidx: 'corpsenm',
    migr_species: 'corpsenm', next_boulder: 'corpsenm',
    spestudied: 'usecount', wishedfor: 'usecount',
})) {
    Object.defineProperty(objProto, alias, {
        get() { return this[field]; },
        set(value) { this[field] = value; },
        enumerable: true,
    });
}

// C newobj() followed by *obj = <initial value>.  This is a shallow struct
// copy, not a copy of objects reached through its pointers (including oextra).
// The caller supplies zero-initialization or an existing struct as C does.
//
// WHICH ALLOCATION A STALE struct obj POINTER READS.  C can keep a pointer to
// a free()d object (muse_unslime's lit oil, see js/light.js); mkobj.c:2825
// dealloc_obj_real() zeroes the struct before free(), so the stale pointer
// reads a zeroed obj (where == OBJ_FREE, ox == oy == otyp == lamplit == 0)
// until malloc hands the same block to a later allocation, and then it reads
// fitted to Linux recordings, is 6ea644291).
//
// bytes and lives in the nano allocator's 97..112-byte class (freed bytes 1-5
// and 8-9 hold nanov2's free-slot guard and next-slot index), which it shares
// with win/tty's tty_menu_item (104 bytes), strings of 97..112 bytes and Lua
// objects.  Nano hands a freed slot back only to an allocation served from
// the same 16 KB block, and each CPU has its own current block, so reuse
// depends on scheduling: re-recording 103 dangling-oil games three times each
// 77%, and the per-game split 48/41/13/1 for 3/2/1/0 panics is the binomial
// for p = 0.77, with no game reliably reusing -- including the 97 where the
// slot's very next 112-byte object request reuses it under LIFO.  So the
// pointer reads it: a freed chunk keeps its zeroed contents (the stale pointer
// reads them) and newobj() takes fresh memory.  `occupant` links stay the
// representation of reuse for readers (js/light.js) should a reusing policy
export const freed_obj_chunks = {
    push(chunk) {
        void chunk; /* free(): the slot joins its nano block's free list */
    },
    pop() {
        return null; /* macOS nano: the next request is served from another block */
    },
};
export function newobj(...fields) {
    const chunk = freed_obj_chunks.pop(); /* malloc reuses a freed chunk */
    const obj = fields.length === 1 ? { __proto__: objProto, ...fields[0] }
        : fields.length === 2 ? { __proto__: objProto, ...fields[0], ...fields[1] }
        : Object.assign({ __proto__: objProto }, ...fields);
    if (chunk) chunk.occupant = obj;
    return obj;
}

// C you.h: struct you. Worn slots are globals in C, not members of this
// struct; their placement on game.u must not make memcpy duplicate objects.
export const YOU_FIELDS = (`
    ux uy dx dy dz tx ty ux0 uy0 uz uz0 utolev utotype ucamefrom umoved
    last_str_turn ulevel ulevelmax ulevelpeak utrap utraptype
    urooms urooms0 uentered ushops ushops0 ushops_entered ushops_left
    uhunger uhs uprops umconf usick_type nv_range xray_range unblind_telepat_range
    bglyph cglyph bc_order bc_felt umonster umonnum mh mhmax mtimedone macurr mamax
    ulycn ucreamed uswldtim uswallow uinwater uundetected mfemale uinvulnerable
    uburied uedibility uhandedness udg_cnt uevent uhave uconduct uroleplay
    acurr aexe abon amax atemp atime ualign ualignbase uluck moreluck uhitinc
    udaminc uac uspellprot usptime uspmtime uhp uhpmax uhppeak uen uenmax uenpeak
    uhpinc ueninc ugangr ugifts ublessed ublesscnt umoney0 uspare1 uexp urexp
    ucleansed usleep uinvault ustuck usteed ustuck_mid usteed_mid ugallop urideturns
    umortality ugrave_arise weapon_slots skills_advanced skill_record
    weapon_skills twoweap mcham umovement uachieved umonst HDeaf
`).trim().split(/\s+/);
const YOU_INLINE_FIELDS = new Set((`
    uz uz0 utolev ucamefrom urooms urooms0 uentered ushops ushops0
    ushops_entered ushops_left uprops macurr mamax uevent uhave uconduct
    uroleplay acurr aexe abon amax atemp atime ualign ualignbase uhpinc ueninc
    skill_record weapon_skills uachieved
`).trim().split(/\s+/));

function copy_you_inline(value) {
    if (value == null || typeof value !== 'object')
        return value;
    if (ArrayBuffer.isView(value))
        return value.slice();
    if (Array.isArray(value))
        return value.map(copy_you_inline);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy_you_inline(v)]));
}

// umonst remain pointers. Restore into the existing hero, leaving C globals
// (including the worn slots) alone. No traversal of pointed-to game graphs.
export function copy_you(source, destination = {}) {
    for (const key of YOU_FIELDS)
        destination[key] = YOU_INLINE_FIELDS.has(key)
            ? copy_you_inline(source[key]) : source[key];
    return destination;
}

// Prototype for struct rm location objects.
// C ref: rm.h:200-207 — all of these are #define aliases for the single 'flags' bitfield:
//   #define doormask   flags
//   #define altarmask  flags
//   #define wall_info  flags
//   #define ladder     flags
//   #define drawbridgemask flags
//   #define looted     flags
//   #define icedpool   flags
//   #define emptygrave flags
// In JS we have a single 'flags' field; the aliases below are getters/setters so
// any code reading loc.doormask / loc.wall_info / loc.ladder etc. transparently
// accesses loc.flags — exactly as C does via the preprocessor.
const rmProto = {};
for (const alias of [
    'doormask', 'altarmask', 'wall_info', 'ladder',
    'drawbridgemask', 'looted', 'icedpool', 'emptygrave',
]) {
    Object.defineProperty(rmProto, alias, {
        get() { return this.flags; },
        set(v) { this.flags = v; },
        enumerable: true,
        configurable: true,
    });
}
// C rm.h: disturbed aliases horizontal for graves.
Object.defineProperty(rmProto, 'disturbed', {
    get() { return this.horizontal; },
    set(v) { this.horizontal = v; },
    enumerable: true,
});
// C rm.h: fountains use the same horizontal bit as graves and walls.
Object.defineProperty(rmProto, 'blessedftn', {
    get() { return Number(this.horizontal); },
    set(v) { this.horizontal = v; },
    enumerable: true,
});
// C rm.h:224 aliases arboreal_sdoor to candig, including writes during discovery.
Object.defineProperty(rmProto, 'arboreal_sdoor', {
    get() { return this.candig; },
    set(v) { this.candig = v; },
    enumerable: true,
});
// A single map cell. Mirrors C's struct rm.  Declaring the display paint
// fields here keeps cells in V8 fast in-object mode instead of dictionary mode.
function copyLocation(d, s) {
    d.typ = s.typ;
    d.roomno = s.roomno;
    d.lit = s.lit;
    d.waslit = s.waslit;
    d.flags = s.flags;
    d.seenv = s.seenv;
    d.horizontal = s.horizontal;
    d.edge = s.edge;
    d.candig = s.candig;
    d.disp_ch = s.disp_ch;
    d.disp_is_warning = s.disp_is_warning;
    d.disp_color = s.disp_color;
    d.disp_decgfx = s.disp_decgfx;
    d.disp_attr = s.disp_attr;
    d.gnew = s.gnew;
    d.glyph_symidx = s.glyph_symidx;
    d.remembered_glyph = s.remembered_glyph;
    d.disp_glyph_color = s.disp_glyph_color;
    d.disp_glyph_ch = s.disp_glyph_ch;
    d.disp_glyph_decgfx = s.disp_glyph_decgfx;
    d.disp_glyphmap_color = s.disp_glyphmap_color;
    d.disp_cls = s.disp_cls;
    d.disp_cmap = s.disp_cmap;
    d.disp_warning_level = s.disp_warning_level;
    d.disp_mon_pm = s.disp_mon_pm;
    d.disp_mon_kind = s.disp_mon_kind;
    d.disp_mon_female = s.disp_mon_female;
    d.disp_obj_corpsenm = s.disp_obj_corpsenm;
    d.disp_obj_otyp = s.disp_obj_otyp;
    d.disp_obj_pile = s.disp_obj_pile;
    d.disp_obj_female = s.disp_obj_female;
    d.disp_obj_mod_id = s.disp_obj_mod_id;
    d.disp_trap_type = s.disp_trap_type;
    d.disp_ttychar = s.disp_ttychar;
    d.disp_framed = s.disp_framed;
    d.disp_nul_gbuf = s.disp_nul_gbuf;
    d.disp_gnew_epoch = s.disp_gnew_epoch;
    d.disp_unmapped = s.disp_unmapped;
    d.disp_flush_epoch = s.disp_flush_epoch;
    d.disp_forced_epoch = s.disp_forced_epoch;
    d.disp_flushed_cell = s.disp_flushed_cell;
    d.disp_capture_cell = s.disp_capture_cell;
    d.disp_capture_cache = s.disp_capture_cache;
    d.disp_swallow_sym = s.disp_swallow_sym;
    d.lastseentyp = s.lastseentyp;
    return d;
}
const DEFAULT_LOC = copyLocation({}, {
    typ: STONE, roomno: 0, lit: false, waslit: false, flags: 0, seenv: 0,
    horizontal: false, edge: false, candig: false, disp_ch: ' ',
    disp_is_warning: false, disp_color: NO_COLOR, disp_decgfx: false,
    disp_attr: 0, gnew: 0, glyph_symidx: -1,
});
export function Location(s) {
    copyLocation(this, s || DEFAULT_LOC);
}
Location.prototype = rmProto;
rmProto[CLONE] = (src, copies, copyOf, detached) => {
    const copy = new Location(src);
    copies.set(src, copy);
    if (detached) {
        Object.assign(copy, src);
        for (const key of Object.keys(copy)) copy[key] = copyOf(copy[key]);
    }
    return copy;
};
export function makeLocation() {
    return new Location();
}
// The dungeon level map. C ref: struct level.
export class GameMap {
    constructor() {
        this.locations = [];
        for (let x = 0; x < COLNO; x++) {
            this.locations[x] = [];
            for (let y = 0; y < ROWNO; y++) {
                this.locations[x][y] = makeLocation();
            }
        }
        this.rooms = [];
        this.nroom = 0;
        this.doors = [];
        this.doorindex = 0;
        this.objects = [];
        // C ref: mkobj.c svl.level.objects[x][y] — per-tile nexthere chain head.
        // COLNO x ROWNO 2D array, each entry is the first obj at that tile (or null).
        // Mirrors C's struct level { struct obj *objects[COLNO][ROWNO]; }.
        this.levelObjects = [];
        for (let x = 0; x < COLNO; x++) {
            this.levelObjects[x] = [];
            for (let y = 0; y < ROWNO; y++) {
                this.levelObjects[x][y] = null;
            }
        }
        this.monsters = [];
        this.traps = [];
        this.flags = {
            nfountains: 0,
            nsinks: 0,
            hero_memory: true,
            is_maze_lev: false,
        };
    }
    at(x, y) {
        if (x < 0 || x >= COLNO || y < 0 || y >= ROWNO)
            return null;
        return this.locations[x]?.[y] || null;
    }
}
// Snapshots share unchanged cells; restoring always writes into the live grid.
// Weak keys let discarded maps and their last snapshot leave with the history.
const capturedMaps = new WeakMap();
// Compile fixed property reads once, avoiding a dynamic lookup per field/cell.
const sameLocation = Function('a', 'b', 'return b && ' + Object.keys(DEFAULT_LOC)
    .map(key => `a.${key} === b.${key}`).join(' && '));
GameMap.prototype[CLONE] = (src, copies, copyOf, detached) => {
    const copy = { __proto__: GameMap.prototype, ...src };
    copies.set(src, copy);
    const locs = src.locations;
    if (locs && !detached) {
        const reuse = copies._reuseLocs;
        if (reuse && reuse.length === locs.length && reuse[0]?.length === locs[0]?.length) {
            copies._reuseLocs = null;
            for (let x = 0; x < locs.length; x++) {
                const col = locs[x], dst = reuse[x];
                for (let y = 0; y < col.length; y++) copyLocation(dst[y], col[y]);
            }
            copy.locations = reuse;
            capturedMaps.set(copy, locs);
        } else {
            const previous = capturedMaps.get(src);
            const out = Array(locs.length);
            for (let x = 0; x < locs.length; x++) {
                const col = locs[x], nc = Array(col.length);
                for (let y = 0; y < col.length; y++) {
                    const old = previous?.[x]?.[y];
                    nc[y] = sameLocation(col[y], old) ? old : new Location(col[y]);
                }
                out[x] = nc;
            }
            copy.locations = out;
            capturedMaps.set(src, out);
        }
    }
    for (const k of Object.keys(copy))
        if ((k !== 'locations' || detached) && typeof copy[k] === 'object' && copy[k] !== null) copy[k] = copyOf(copy[k]);
    return copy;
};
