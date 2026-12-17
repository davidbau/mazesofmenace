// Monster identity, placement, migration, disguise and extra records.
import { alignMask, bitFlags, bool, choice, constant, coord, countedList, dungeonName, encode, fields,
    flag, historic, int, int64, levelId, mapSymbol, maskBit, moduleObjectTypeByKey, monsterKey,
    nativeText, objChain, objectKey, objectRef, optionalText, orNull, point, prefixed, record, roomId,
    species, vocabulary,
} from './livesnap_codecs.js';
import { savedTerrain } from './livesnap_map_levels.js';
import { depth, ledger_no } from './dungeon.js';
import { NH, game, stateRoot } from './runtime.js';

export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

export const levelAddress = {
    enc: value => value?.dlevel ? { levelId: levelId.enc(value), dungeon: dungeonName(value.dnum), depth: depth(value), ledger: ledger_no(value) } : null,
    dec: wire => levelId.dec(wire?.levelId ?? null),
};

// Migration stores a dungeon number and level in pairs of native fields.
// Decode into the existing object or track slot to retain its identity.
export const levelAt = (dungeon, level, codec = levelAddress) => ({
    enc: target => codec.enc({ dnum: target[dungeon], dlevel: target[level] }),
    dec: (wire, ctx, owner, target) => { ({ dnum: target[dungeon], dlevel: target[level] } = codec.dec(wire)); },
});

// ── 6 Monster ──────────────────────────────────────────────────────────────
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: NH.MON_MIGRATING, limbo: NH.MON_LIMBO | NH.MON_MIGRATING, detached: NH.MON_DETACH, deleted: NH.MON_DETACH };
const transit = bitFlags([["bubbleMoving", 16], ["endgameFree", 32], ["endgameMigrating", 64], ["obliterate", 128], ["stillArriving", 256]]);
const placementOf = (mon, ctx) => mon.mstate & NH.MON_LIMBO ? 'limbo'
: mon.mstate & NH.MON_MIGRATING ? 'migrating'
: mon.mstate & NH.MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
: ctx.following?.has(mon) ? 'following' : 'floor';
const hasMigrationRoute = mon => !!(mon.mstate & NH.MON_MIGRATING);
/**
* Fields a migrating monster keeps in mux/muy and mtrack[] (dog.c:921-935):
*   - On-level (`!hasMigrationRoute`): `believedHeroPosition` reads/writes `mux`/`muy`; `track` encodes all `MTSZ = 4` `mtrack` slots.
*   - Migrating (`hasMigrationRoute`): `believedHeroPosition` emits `[0, 0]`, `track` emits `[]` (initing 4 `{x:0,y:0}` slots on decode),
*     while the route uses `mux`/`muy` for `destinationLevel` and `mtrack[0..2]` for `arrivalMode`, flags, `preferredPosition`, `originLevel`.
*/
const arrival = vocabulary.migrationArrival;
const trackSlots = fill => Array.from({ length: NH.MTSZ }, fill);
// The native track has four slots even when only a shorter trail was recorded.
const track = {
    enc: (trail, ctx, mon) => hasMigrationRoute(mon) ? [] : trackSlots((_, i) => point.enc(trail?.[i])),
    dec: (wire, ctx, mon) => {
        if (wire !== undefined) return hasMigrationRoute(mon) ? trackSlots(() => ({ x: 0, y: 0 })) : wire.map(point.dec);
    },
};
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
/** m_ap_type, mappearance and the mextra.mcorpsenm detail that goes with them. */
export const appearance = {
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
    dec: (wire, ctx, owner, mon) => {
        const kind = APPEARANCE_KINDS.indexOf(wire.kind);
        mon.m_ap_type = kind | (wire.descriptionKnown && NH.M_AP_F_DKNOWN);
        const type = kind === 2 && moduleObjectTypeByKey(wire.value);
        mon.mappearance = type ? type.like : APPEARANCE_VALUES[kind].dec(wire.value) ?? 0;
        if (type) {
            const entries = (game.ext.mimicAppearances ??= []);
            let entry = entries.find(e => e.mon === mon);
            if (!entry) {
                entry = { mon, m_ap_type: mon.m_ap_type, mappearance: mon.mappearance };
                entries.push(entry);
                bindModuleAppearance(entry);
            }
            entry.key = wire.value;
        }
        const detail = wire.altarAlignment !== undefined ? alignMask.dec(wire.altarAlignment)
        : wire.fruit ? Number(wire.fruit.slice(6)) : wire.objectSpecies !== undefined ? species.dec(wire.objectSpecies) : null;
        if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
    },
};

/** `parentMonster` is the enclosing monster; parentmid is rebuilt from it. */
const parentMonster = ['parentmid', { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }];
const PET = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    lastDropMove: ["droptime", int64],
    lastDropDistance: ["dropdist", int],
    apport: ["apport", int],
    lastWhistleMove: ["whistletime", int64],
    hungryAtMove: ["hungrytime", int64],
    previousGoal: ["ogoal", point],
    abuse: ["abuse", int],
    revivals: ["revivals", int],
    maximumHpPenalty: ["mhpmax_penalty", int],
    heroTriedToKill: ["killed_by_u", flag]
});
const MINION = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    alignment: ["min_align", vocabulary.alignment],
    renegade: ["renegade", flag]
});
const PRIEST = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    shrineAlignment: ["shralign", vocabulary.alignment],
    shrineRoom: ["shroom", roomId()],
    shrinePosition: ["shrpos", point],
    shrineLevel: ["shrlevel", levelId],
    cheapskateCount: ["cheapskate_count", int],
    lastIntoneMove: ["intone_time", int64],
    lastEnterMove: ["enter_time", int64],
    lastHostileMove: ["hostile_time", int64],
    lastPeacefulMove: ["peaceful_time", int64]
});
const BILL_ENTRY = fields({
    objectId: ["bo_id", historic('object')],
    usedUp: ["useup", flag],
    unitPrice: ["price", int64],
    usedQuantity: ["bquan", int64]
});
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    robbed: ["robbed", int64],
    credit: ["credit", int64],
    debit: ["debit", int64],
    loan: ["loan", int64],
    shopType: ["shoptype", vocabulary.roomType],
    shopRoom: ["shoproom", roomId()],
    following: ["following", bool],
    surcharge: ["surcharge", bool],
    dismissKops: ["dismiss_kops", bool],
    homePosition: ["shk", point],
    doorPosition: ["shd", point],
    shopLevel: ["shoplevel", levelId],
    bill: ["", countedList('bill', 'billct', record(BILL_ENTRY), { setCount: true })],
    occupancyRecheckPending: ["bill_p", { enc: value => value === BILL_RECHECK, dec: (wire, ctx, eshk) => wire ? BILL_RECHECK : eshk.bill }],
    breakSequence: ["break_seq", int],
    sequenceWasPeaceful: ["seq_peaceful", flag],
    visitCount: ["visitct", int],
    customerName: ["customer", nativeText],
    shopkeeperName: ["shknam", nativeText]
});
const BONES = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    role: ["role", vocabulary.role],
    race: ["race", vocabulary.race],
    oldAlignment: ["oldalign", record(fields({
        type: ["type", vocabulary.alignment],
        record: ["record", int],
        abuse: ["abuse", int]
    }))],
    experienceLevelAtDeath: ["deathlevel", int],
    luck: ["luck", int],
    species: ["mnum", monsterKey],
    female: ["female", flag],
    demigod: ["demigod", flag],
    crowned: ["crowned", flag]
});
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = record([['position', '', coord('fx', 'fy')], ['state', '', savedTerrain('ftyp')]]);
const VAULT_GUARD = fields({
    parentMonster: ["parentmid", { enc: (id, ctx) => ctx.monsterId, dec: prefixed('monster').dec }],
    restoreCursor: ["fcbeg", int],
    constructedLength: ["fcend", int],
    vaultRoom: ["vroom", roomId(0)],
    goal: ["", coord('gdx', 'gdy')],
    previousPosition: ["", coord('ogx', 'ogy')],
    homeLevel: ["gdlevel", levelId],
    warningCount: ["warncnt", int],
    dropGoldDemandCount: ["dropgoldcnt", int],
    released: ["gddone", flag],
    witnessFlags: ["witness", int64],
    fakeCorridor: ["", countedList('fakecorr', 'fcend', fakeCorridorCell, { pad: NH.FCSIZ, empty: () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 }) })]
});
// Fill each optional extra from its enclosing monster. Stale parentmid
// cookies cannot select another owner.
const EXTRA = [
    ['givenName', 'mextra.mgivenname', optionalText],
    ...[['vaultGuard', 'egd', VAULT_GUARD], ['priest', 'epri', PRIEST], ['shopkeeper', 'eshk', SHOPKEEPER],
        ['minion', 'emin', MINION], ['pet', 'edog', PET], ['bones', 'ebones', BONES]]
        .map(([wire, field, table]) => [wire, `mextra.${field}`, orNull(record(table, Object))]),
];
const TRANSIT_BITS = 0x1f0;

// Placement and transit flags reconstruct the typed bits of mstate.
// A saved raw word supersedes both before the remaining rows interpret
// mux/muy and mtrack as either a migration route or hero tracking data.
export const MONSTER = fields({
    id: ["m_id", prefixed('monster')],
    species: ["mnum", monsterKey],
    originalShapechangerSpecies: ["cham", species],
    placement: ["", { enc: placementOf, dec: (wire, ctx, mon) => { mon.mstate = PLACEMENT_BITS[wire]; } }],
    transitState: ["mstate", transit],
    unmodeledState: ["", {
        enc: (mon, ctx) => {
            const typed = PLACEMENT_BITS[placementOf(mon, ctx)] | (mon.mstate & TRANSIT_BITS);
            return (mon.mstate | 0) === typed ? {} : { mstate: mon.mstate };
        },
        dec: (wire, ctx, mon) => { mon.mstate = wire.mstate ?? mon.mstate; },
    }],
    track: ["mtrack", track],
    position: ["", { enc: mon => mon.mx || mon.my ? [mon.mx, mon.my] : null, dec: (wire, ctx, mon) => { [mon.mx, mon.my] = wire ?? [0, 0]; } }],
    believedHeroPosition: ["", {
        enc: mon => hasMigrationRoute(mon) ? [0, 0] : [mon.mux | 0, mon.muy | 0],
        dec: (wire, ctx, mon) => {
            if (wire !== undefined && !hasMigrationRoute(mon)) [mon.mux, mon.muy] = wire;
        },
    }],
    destinationLevel: ["", {
        enc: mon => hasMigrationRoute(mon) ? levelId.enc({ dnum: mon.mux, dlevel: mon.muy }) : undefined,
        dec: (wire, ctx, mon) => {
            if (wire !== undefined && hasMigrationRoute(mon)) {
                const destination = levelId.dec(wire);
                mon.mux = destination.dnum; mon.muy = destination.dlevel;
            }
        },
    }],
    arrivalMode: ["mtrack.0.x", {
        enc: (value, ctx, mon) => hasMigrationRoute(mon) ? arrival.enc(value) : undefined,
        dec: (wire, ctx, mon) => wire !== undefined && hasMigrationRoute(mon) ? arrival.dec(wire) : undefined,
    }],
    preferredPosition: ["mtrack.1", {
        enc: (value, ctx, mon) => hasMigrationRoute(mon) ? point.enc(value) : undefined,
        dec: (wire, ctx, mon) => wire !== undefined && hasMigrationRoute(mon) ? point.dec(wire) : undefined,
    }],
    originLevel: ["mtrack.2", {
        enc: (slot, ctx, mon) => hasMigrationRoute(mon) ? levelAddress.enc({ dnum: slot.x, dlevel: slot.y }) : undefined,
        dec: (wire, ctx, mon, slot) => {
            if (wire !== undefined && hasMigrationRoute(mon)) {
                const origin = levelAddress.dec(wire);
                slot.x = origin.dnum; slot.y = origin.dlevel;
            }
        },
    }],
    arrivingFromDeeperLevel: ["mtrack.0.y", {
        enc: (mask, ctx, mon) => hasMigrationRoute(mon) ? !!(mask & 1) : undefined,
        dec: (wire, ctx, mon, mask) => wire !== undefined && hasMigrationRoute(mon) ? mask | (wire ? 1 : 0) : undefined,
    }],
    originWasWizardTower: ["mtrack.0.y", {
        enc: (mask, ctx, mon) => hasMigrationRoute(mon) ? !!(mask & 2) : undefined,
        dec: (wire, ctx, mon, mask) => wire !== undefined && hasMigrationRoute(mon) ? mask | (wire ? 2 : 0) : undefined,
    }],
    speciesLeftovers: ["migflags", { enc: value => !!(value & NH.MIGR_LEFTOVERS), dec: wire => wire ? NH.MIGR_LEFTOVERS : 0 }],
    goal: ["mgoal", point],
    hitPoints: ["mhp", int],
    maximumHitPoints: ["mhpmax", int],
    level: ["m_lev", int],
    alignmentValue: ["malign", int],
    movement: ["movement", int],
    speed: ["mspeed", choice(vocabulary.monsterSpeed.keys, [1, 0, 2], 0)],
    intrinsicSpeed: ["permspeed", choice(vocabulary.monsterSpeed.keys, [1, 0, 2], 0)],
    lastMove: ["mlstmv", int64],
    specialCooldown: ["mspec_used", int],
    eatingTurns: ["meating", int],
    tameness: ["mtame", int],
    fleeTurns: ["mfleetim", int],
    blindTurns: ["mblinded", int],
    frozenTurns: ["mfrozen", int],
    strategy: ["mstrategy", { enc: value => String(value < 0 ? value >>> 0 : value ?? 0), dec: Number }],
    trapKnowledge: ["mtrapseen", {
        enc: mask => mask === ~0 ? '-1' : int64.enc(mask),
        dec: int64.dec,
    }],
    intrinsicResistances: ["mintrinsics", int64],
    extrinsicResistances: ["mextrinsics", int64],
    observedHeroResistances: ["seen_resistance", int64],
    statuses: ["", record(fields({
        female: ["female", flag],
        invisible: ["minvis", flag],
        invisibilityBlocked: ["invis_blkd", flag],
        intrinsicallyInvisible: ["perminvis", flag],
        cancelled: ["mcan", flag],
        buried: ["mburied", flag],
        undetected: ["mundetected", flag],
        canSee: ["mcansee", flag],
        revived: ["mrevived", flag],
        cloned: ["mcloned", flag],
        vengeful: ["mavenge", flag],
        fleeing: ["mflee", flag],
        sleeping: ["msleeping", flag],
        stunned: ["mstun", flag],
        canMove: ["mcanmove", flag],
        confused: ["mconf", flag],
        peaceful: ["mpeaceful", flag],
        trapped: ["mtrapped", flag],
        leashed: ["mleashed", flag],
        shopkeeper: ["isshk", flag],
        minion: ["isminion", flag],
        vaultGuard: ["isgd", flag],
        priest: ["ispriest", flag],
        wizard: ["iswiz", flag],
        temporarilyLit: ["mtemplit", flag],
        everSeen: ["meverseen", flag],
        currentlySpotted: ["mspotted", flag],
        wandExperienced: ["mwandexp", flag],
        generatedWithLevel: ["mgenmklev", flag]
    }))],
    appearance: ["", appearance],
    inventory: ["minvent", objChain],
    wielded: ["mw", objectRef],
    wornMask: ["misc_worn_check", { enc: mask => int64.enc(mask & ~NH.I_SPECIAL), dec: Number }],
    gearRecheckPending: ["misc_worn_check", maskBit(NH.I_SPECIAL)],
    weaponPreference: ["weapon_check", vocabulary.weaponCheck],
    wormState: ["wormno", {
        // keepdogs also parks the segment count in wormno until mon_arrive.
        enc: (n, ctx, mon) => (hasMigrationRoute(mon) || ctx.following.has(mon)) && (n || mon.emptyDetachedTail)
            ? { kind: 'detached segments', segmentCount: n }
        : n ? { kind: 'level worm', wormId: `worm:${n}` } : { kind: 'none' },
        dec: (wire, ctx, mon) => {
            if (wire.segmentCount === 0) mon.emptyDetachedTail = true;
            return wire.segmentCount ?? Number(wire.wormId?.slice(5) ?? 0);
        },
    }],
    extra: ["", {
        enc: (mon, ctx) => encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }),
        dec: record(EXTRA).dec,
    }]
});

export { arrival };
