// Monster identity, placement, migration, disguise and extra records.
import {
    idNum, alignMask, bitFlags, bool, choice, constant, coord, countedList, decode, dungeonName, encode,
    fields, fieldsWithCodec, flag, numberedIdOrNull, int, int64, levelId, mapSymbol, maskBit, moduleObjectTypeByKey,
    monsterKey, nativeText, objChain, objectKey, objectRef, optionalText, orNull, point, prefixedNumber,
    record, recordWithCodec, roomId, species, vocabulary,
} from './livesnap_codecs.js';
import { savedTerrain } from './livesnap_map_levels.js';
import { depth, ledger_no } from './dungeon.js';
import { NH, game, stateRoot } from './runtime.js';
import { permonstTemplate } from './makemon.js';

export const levelAddress = {
    enc: value => value?.dlevel ? { levelId: levelId.enc(value), dungeon: dungeonName(value.dnum), depth: depth(value), ledger: ledger_no(value) } : null,
    dec: wire => levelId.dec(wire?.levelId ?? null),
};
const arrival = vocabulary.arrivalMode;
const carriedWorn = mon => { let m = 0; for (let o = mon.minvent; o; o = o.nobj) m |= o.owornmask; return m; };
const transit = bitFlags([["bubbleMoving", 16], ["endgameFree", 32], ["endgameMigrating", 64], ["obliterate", 128], ["stillArriving", 256]]);
export const appearance = monsterAppearanceCodec();
const { VAULT_GUARD, PRIEST, SHOPKEEPER, MINION, PET, BONES } = monsterExtraTables();
const EXTRA = [
    ['givenName', 'mextra.mgivenname', optionalText, null],
    ...[['vaultGuard', 'egd', VAULT_GUARD], ['priest', 'epri', PRIEST], ['shopkeeper', 'eshk', SHOPKEEPER],
        ['minion', 'emin', MINION], ['pet', 'edog', PET], ['bones', 'ebones', BONES]]
        .map(([wire, field, table]) => [wire, `mextra.${field}`, orNull(record(table, Object)), null]),
];

// Placement and transit flags reconstruct the modeled bits of mstate.
// A saved raw word supersedes both before the remaining rows interpret
// mux/muy and mtrack as either a migration route or hero tracking data.
export const MONSTER = fieldsWithCodec(int, {
    id: ["m_id", prefixedNumber('monster')],
    species: ["mnum", monsterKey],
    originalShapechangerSpecies: ["cham", species, null],
    position: ["", { enc: mon => mon.mx || mon.my ? [mon.mx, mon.my] : null, dec: (wire, ctx, mon) => { [mon.mx, mon.my] = wire ?? [0, 0]; } }, null],
    believedHeroPosition: ["", {
        enc: mon => hasMigrationRoute(mon) ? [0, 0] : [mon.mux | 0, mon.muy | 0],
        dec: (wire, ctx, mon) => {
            if (wire !== undefined && !hasMigrationRoute(mon)) [mon.mux, mon.muy] = wire;
        },
    }],
    track: ["mtrack", monsterTrackCodec(), []],
    goal: ["mgoal", point],
    hitPoints: "mhp",
    maximumHitPoints: "mhpmax",
    level: "m_lev",
    alignmentValue: "malign",
    movement: "movement",
    speed: ["mspeed", choice(vocabulary.monsterSpeed.keys, [1, 0, 2], 0)],
    intrinsicSpeed: ["permspeed", choice(vocabulary.monsterSpeed.keys, [1, 0, 2], 0)],
    lastMove: ["mlstmv", int64],
    specialCooldown: "mspec_used",
    eatingTurns: "meating",
    tameness: "mtame",
    fleeTurns: "mfleetim",
    blindTurns: "mblinded",
    frozenTurns: "mfrozen",
    strategy: ["mstrategy", { enc: value => String(value < 0 ? value >>> 0 : value ?? 0), dec: Number }],
    trapKnowledge: ["mtrapseen", { enc: mask => mask === ~0 ? '-1' : int64.enc(mask), dec: int64.dec }],
    transitState: ["mstate", transit],
    intrinsicResistances: ["mintrinsics", int64],
    extrinsicResistances: ["mextrinsics", int64],
    observedHeroResistances: ["seen_resistance", int64],
    statuses: ["", recordWithCodec(flag, {
        female: "female",
        invisible: "minvis",
        invisibilityBlocked: "invis_blkd",
        intrinsicallyInvisible: "perminvis",
        cancelled: "mcan",
        buried: "mburied",
        undetected: "mundetected",
        canSee: "mcansee",
        revived: "mrevived",
        cloned: "mcloned",
        vengeful: "mavenge",
        fleeing: "mflee",
        sleeping: "msleeping",
        stunned: "mstun",
        canMove: "mcanmove",
        confused: "mconf",
        peaceful: "mpeaceful",
        trapped: "mtrapped",
        leashed: "mleashed",
        shopkeeper: "isshk",
        minion: "isminion",
        vaultGuard: "isgd",
        priest: "ispriest",
        wizard: "iswiz",
        temporarilyLit: "mtemplit",
        everSeen: "meverseen",
        currentlySpotted: "mspotted",
        wandExperienced: "mwandexp",
        generatedWithLevel: "mgenmklev"
    })],
    appearance: ["", appearance],
    inventory: ["minvent", objChain, []],
    wielded: ["mw", objectRef, null],
    /* A statue trap's model dies with its pack emptied by hand (trap.c:404-413): only carried bits are an aggregate. */
    wornMask: ["misc_worn_check", { enc: (mask, ctx, mon) => int64.enc(mask & ~NH.I_SPECIAL & (mon.mhp > 0 ? -1 : carriedWorn(mon))), dec: Number }],
    weaponPreference: ["weapon_check", vocabulary.weaponCheck],
    wormState: ["wormno", {
        // keepdogs also parks the segment count in wormno until mon_arrive.
        enc: (n, ctx, mon) => (hasMigrationRoute(mon) || ctx.following.has(mon)) && (n || mon.emptyDetachedTail)
            ? { kind: 'detached segments', segmentCount: n }
        : n ? { kind: 'level worm', wormId: `worm:${n}` } : { kind: 'none' },
        dec: (wire, ctx, mon) => {
            if (wire.segmentCount === 0) mon.emptyDetachedTail = true;
            return wire.segmentCount ?? idNum(wire.wormId ?? 'worm:0');
        },
    }],
    extra: ["", {
        table: EXTRA,
        enc: (mon, ctx) => encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }),
        dec: record(EXTRA).dec,
    }],
    placement: ["", { enc: placementOf, dec: (wire, ctx, mon) => { mon.mstate = PLACEMENT_BITS[wire]; } }],
    destinationLevel: ["", migrationOnly(levelAt('mux', 'muy', levelId))],
    arrivalMode: ["mtrack.0.x", migrationOnly(arrival)],
    preferredPosition: ["mtrack.1", migrationOnly(point)],
    originLevel: ["mtrack.2", migrationOnly(levelAt('x', 'y'))],
    gearRecheckPending: ["misc_worn_check", maskBit(NH.I_SPECIAL), false],
    speciesLeftovers: ["migflags", { enc: value => !!(value & NH.MIGR_LEFTOVERS), dec: wire => wire ? NH.MIGR_LEFTOVERS : 0 }, false],
    unmodeledState: ["", {
        enc: (mon, ctx) => {
            const modeledStateBits = PLACEMENT_BITS[placementOf(mon, ctx)] | (mon.mstate & TRANSIT_FLAG_BITS);
            return (mon.mstate | 0) === modeledStateBits ? {} : { mstate: mon.mstate };
        },
        dec: (wire, ctx, mon) => { mon.mstate = wire.mstate ?? mon.mstate; },
    }, {}],
    arrivingFromDeeperLevel: ["mtrack.0.y", migrationOnly(maskBit(1)), false],
    originWasWizardTower: ["mtrack.0.y", migrationOnly(maskBit(2)), false],
}, ['placement', 'transitState', 'unmodeledState']);

export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

export function restoreMonster(wire, ctx, mon = { ...MONSTER_SHELL }) {
    decode(MONSTER, mon, wire, ctx);
    mon.data = permonstTemplate(mon.mnum);
    return mon;
}

// Migration stores a dungeon number and level in pairs of native fields.
// Decode into the existing object or track slot to retain its identity.
export function levelAt(dungeon, level, codec = levelAddress) {
    return {
        enc: target => codec.enc({ dnum: target[dungeon], dlevel: target[level] }),
        dec: (wire, ctx, owner, target) => { ({ dnum: target[dungeon], dlevel: target[level] } = codec.dec(wire)); },
    };
}

// ── 6 Monster ──────────────────────────────────────────────────────────────
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: NH.MON_MIGRATING, limbo: NH.MON_LIMBO | NH.MON_MIGRATING, detached: NH.MON_DETACH, deleted: NH.MON_DETACH };

function placementOf(mon, ctx) {
    return mon.mstate & NH.MON_LIMBO ? 'limbo'
        : mon.mstate & NH.MON_MIGRATING ? 'migrating'
        : mon.mstate & NH.MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
        : ctx.following?.has(mon) ? 'following' : 'floor';
}
const hasMigrationRoute = mon => !!(mon.mstate & NH.MON_MIGRATING);
function migrationOnly(codec) {
    return {
        enc: (value, ctx, mon) => hasMigrationRoute(mon) ? codec.enc(value, ctx, mon) : undefined,
        dec: (wire, ctx, mon, target) => wire !== undefined && hasMigrationRoute(mon)
            ? codec.dec(wire, ctx, mon, target) : undefined,
    };
}
/**
* Fields a migrating monster keeps in mux/muy and mtrack[] (dog.c:921-935):
*   - On-level (`!hasMigrationRoute`): `believedHeroPosition` reads/writes `mux`/`muy`; `track` encodes all `MTSZ = 4` `mtrack` slots.
*   - Migrating (`hasMigrationRoute`): `believedHeroPosition` emits `[0, 0]`, `track` emits `[]` (initing 4 `{x:0,y:0}` slots on decode),
*     while the route uses `mux`/`muy` for `destinationLevel` and `mtrack[0..2]` for `arrivalMode`, flags, `preferredPosition`, `originLevel`.
*/

const trackSlots = fill => Array.from({ length: NH.MTSZ }, fill);
// The native track has four slots even when only a shorter trail was recorded.

const APPEARANCE_KINDS = ['self', 'map feature', 'object', 'monster'];
const APPEARANCE_VALUES = [constant(null), mapSymbol, objectKey, monsterKey];
const SPECIES_OBJECTS = ['corpse', 'statue', 'figurine', 'egg', 'tin'];
// Module objects share a native otyp. Keep their disguise identity separately,
// but invalidate it on native appearance writes, including same-otyp writes.
// DKNOWN changes alone preserve it. The ordinary numeric fields still drive
// native glyphs and object tests. Graph copies flatten accessors; rebind them
// after Undo and before capturing a natively restored game.
function bindModuleAppearance(entry) {
    const mon = entry.mon;
    if (Object.getOwnPropertyDescriptor(mon, 'mappearance')?.get) return;
    for (const field of ['m_ap_type', 'mappearance']) {
        Object.defineProperty(mon, field, {
            enumerable: true, configurable: true,
            get() { return entry[field]; },
            set(value) {
                if (field === 'mappearance' || (value & NH.M_AP_TYPMASK) !== 2) entry.key = null;
                entry[field] = value;
            },
        });
    }
}
const moduleAppearances = () => game.ext?.mimicAppearances ?? [];
stateRoot(() => {
    const entries = moduleAppearances();
    entries.forEach(bindModuleAppearance);
    return entries;
}, (entries = []) => entries.forEach(bindModuleAppearance));
const TRANSIT_FLAG_BITS = 16 | 32 | 64 | 128 | 256;

export { arrival };

function monsterTrackCodec() {
    return {
        enc: (trail, ctx, mon) => hasMigrationRoute(mon) ? [] : trackSlots((_, i) => point.enc(trail?.[i])),
        dec: (wire, ctx, mon) => {
            if (wire !== undefined) return hasMigrationRoute(mon) ? trackSlots(() => ({ x: 0, y: 0 })) : wire.map(point.dec);
        },
};
}

/** m_ap_type, mappearance and the associated species/fruit/altar detail. */
function monsterAppearanceCodec() {
    return {
        wireDefaults: (wire, templateKey) => ({
            descriptionKnown: false,
            ...wire.kind === 'object' && SPECIES_OBJECTS.includes(templateKey(wire.value)) && { objectSpecies: null },
        }),
        enc: mon => {
            const kind = mon.m_ap_type & NH.M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm;
            const value = (kind === 2 && moduleAppearances().find(e => e.mon === mon)?.key)
                || APPEARANCE_VALUES[kind].enc(mon.mappearance);
            const detailType = kind === 2 ? objectKey.enc(mon.mappearance) : value;
            return {
                kind: APPEARANCE_KINDS[kind], value, descriptionKnown: !!(mon.m_ap_type & NH.M_AP_F_DKNOWN),
                ...detailType === 'altar' && { altarAlignment: alignMask.enc(detail) },
                ...detailType === 'slime mold' && { fruit: `fruit:${detail}` },
                ...SPECIES_OBJECTS.includes(detailType) && { objectSpecies: species.enc(detail) },
            };
        },
        // The row targets the monster itself, including game.youmonst for a polymorphed hero.
        dec: ({ kind: name, value, descriptionKnown, altarAlignment, fruit, objectSpecies }, ctx, owner, mon) => {
            const kind = APPEARANCE_KINDS.indexOf(name);
            mon.m_ap_type = kind | (descriptionKnown && NH.M_AP_F_DKNOWN);
            const type = kind === 2 && moduleObjectTypeByKey(value);
            mon.mappearance = type ? type.like : APPEARANCE_VALUES[kind].dec(value) ?? 0;
            if (type) {
                const entries = (game.ext.mimicAppearances ??= []);
                let entry = entries.find(e => e.mon === mon);
                if (!entry) {
                    entry = { mon, m_ap_type: mon.m_ap_type, mappearance: mon.mappearance };
                    entries.push(entry);
                    bindModuleAppearance(entry);
                }
                entry.key = value;
            }
            const detail = altarAlignment !== undefined ? alignMask.dec(altarAlignment)
            : fruit ? idNum(fruit) : objectSpecies !== undefined ? species.dec(objectSpecies) : null;
            if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
        },
};
}

function monsterExtraTables() {
    // Parent identity comes from the enclosing record, never a stale native cookie.
    const parentMonster = ['parentmid', { enc: (id, ctx) => ctx.monsterId, dec: prefixedNumber('monster').dec }];
    const PET = fieldsWithCodec(int, {
        parentMonster,
        lastDropMove: ["droptime", int64],
        lastDropDistance: "dropdist",
        apport: "apport",
        lastWhistleMove: ["whistletime", int64],
        hungryAtMove: ["hungrytime", int64],
        previousGoal: ["ogoal", point],
        abuse: "abuse",
        revivals: "revivals",
        maximumHpPenalty: "mhpmax_penalty",
        heroTriedToKill: ["killed_by_u", flag]
    });
    const MINION = fields({
        parentMonster,
        alignment: ["min_align", vocabulary.alignment],
        renegade: ["renegade", flag]
    });
    const PRIEST = fieldsWithCodec(int64, {
        parentMonster,
        shrineAlignment: ["shralign", vocabulary.alignment],
        shrineRoom: ["shroom", roomId()],
        shrinePosition: ["shrpos", point],
        shrineLevel: ["shrlevel", levelId],
        cheapskateCount: ["cheapskate_count", int],
        lastIntoneMove: "intone_time",
        lastEnterMove: "enter_time",
        lastHostileMove: "hostile_time",
        lastPeacefulMove: "peaceful_time"
    });
    const BILL_ENTRY = fields({
        objectId: ["bo_id", numberedIdOrNull('object')],
        usedUp: ["useup", flag],
        unitPrice: ["price", int64],
        usedQuantity: ["bquan", int64]
    });
    /** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
    const BILL_RECHECK = -1000;
    const SHOPKEEPER = fieldsWithCodec(int64, {
        parentMonster,
        robbed: "robbed",
        credit: "credit",
        debit: "debit",
        loan: "loan",
        shopType: ["shoptype", vocabulary.roomType],
        shopRoom: ["shoproom", roomId()],
        following: ["following", bool],
        surcharge: ["surcharge", bool],
        dismissKops: ["dismiss_kops", bool],
        homePosition: ["shk", point],
        doorPosition: ["shd", point],
        shopLevel: ["shoplevel", levelId],
        bill: ["", countedList('bill', 'billct', record(BILL_ENTRY), { setCount: true }), []],
        occupancyRecheckPending: ["bill_p", { enc: value => value === BILL_RECHECK, dec: (wire, ctx, eshk) => wire ? BILL_RECHECK : eshk.bill }, false],
        breakSequence: ["break_seq", int],
        sequenceWasPeaceful: ["seq_peaceful", flag],
        visitCount: ["visitct", int],
        customerName: ["customer", nativeText],
        shopkeeperName: ["shknam", nativeText]
    });
    const BONES = fields({
        parentMonster,
        role: ["role", vocabulary.role],
        race: ["race", vocabulary.race],
        oldAlignment: ["oldalign", record({
            type: ["type", vocabulary.alignment],
            record: ["record", int],
            abuse: ["abuse", int]
        })],
        experienceLevelAtDeath: ["deathlevel", int],
        luck: ["luck", int],
        species: ["mnum", monsterKey],
        female: ["female", flag],
        demigod: ["demigod", flag],
        crowned: ["crowned", flag]
    });
    /** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
    const fakeCorridorCell = record([['position', '', coord('fx', 'fy')], ['state', '', savedTerrain('ftyp')]]);
    const VAULT_GUARD = fieldsWithCodec(int, {
        parentMonster,
        restoreCursor: "fcbeg",
        constructedLength: "fcend",
        vaultRoom: ["vroom", roomId(0)],
        goal: ["", coord('gdx', 'gdy')],
        previousPosition: ["", coord('ogx', 'ogy')],
        homeLevel: ["gdlevel", levelId],
        warningCount: "warncnt",
        dropGoldDemandCount: "dropgoldcnt",
        released: ["gddone", flag],
        witnessFlags: ["witness", int64],
        fakeCorridor: ["", countedList('fakecorr', 'fcend', fakeCorridorCell, { pad: NH.FCSIZ, empty: () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 }) }), []]
    });
    return { VAULT_GUARD, PRIEST, SHOPKEEPER, MINION, PET, BONES };
}
