// Monster identity, placement, migration, disguise and extra records.
import * as C from './livesnap_codecs.js';
import { savedTerrain } from './livesnap_map_levels.js';
import { depth, ledger_no } from './dungeon.js';
import { NH, game, listNodes, stateRoot } from './runtime.js';
import { permonstTemplate } from './makemon.js';

export const levelAddress = {
    enc: value => value?.dlevel ? { levelId: C.levelId.enc(value), dungeon: C.dungeonName(value.dnum), depth: depth(value), ledger: ledger_no(value) } : null,
    dec: wire => C.levelId.dec(wire?.levelId ?? null),
};
export const arrival = C.vocabulary.arrivalMode;
const MIGR_LEFTOVERS = 8192;
const MSLOW = 1, MFAST = 2;
const monsterSpeed = C.choice(C.vocabulary.monsterSpeed.keys, [MSLOW, 0, MFAST], 0);
const carriedWorn = mon => listNodes(mon.minvent, 'nobj').reduce((mask, obj) => mask | obj.owornmask, 0);
// mon.mstate bits: where the monster is, then what it is doing on the way.
const MON_DETACH = 2, MON_MIGRATING = 4, MON_LIMBO = 8;
const MON_BUBBLEMOVE = 0x10, MON_ENDGAME_FREE = 0x20, MON_ENDGAME_MIGR = 0x40, MON_OBLITERATE = 0x80, MON_STILL_ARRIVING = 0x100;
const transit = C.bitFlags([
    ["bubbleMoving", MON_BUBBLEMOVE], ["endgameFree", MON_ENDGAME_FREE], ["endgameMigrating", MON_ENDGAME_MIGR],
    ["obliterate", MON_OBLITERATE], ["stillArriving", MON_STILL_ARRIVING],
]);
// mon.m_ap_type: an index into APPEARANCE_KINDS, plus the DKNOWN bit.
const M_AP_TYPMASK = 7, M_AP_F_DKNOWN = 8, M_AP_OBJECT = 2;
const APPEARANCE_KINDS = ['self', 'map feature', 'object', 'monster'];
const APPEARANCE_VALUES = [C.constant(null), C.mapSymbol, C.objectKey, C.monsterKey];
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
                if (field === 'mappearance' || (value & M_AP_TYPMASK) !== M_AP_OBJECT) entry.key = null;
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

/** m_ap_type, mappearance and the associated species/fruit/altar detail. */
export const appearance = {
    wireDefaults: wire => ({
        descriptionKnown: false,
        ...wire.kind === 'object' && SPECIES_OBJECTS.includes(wire.value) && { objectSpecies: null },
    }),
    enc: mon => {
        const kind = mon.m_ap_type & M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm;
        const value = (kind === M_AP_OBJECT && moduleAppearances().find(e => e.mon === mon)?.key)
            || APPEARANCE_VALUES[kind].enc(mon.mappearance);
        const detailType = kind === M_AP_OBJECT ? C.objectKey.enc(mon.mappearance) : value;
        return {
            kind: APPEARANCE_KINDS[kind], value, descriptionKnown: !!(mon.m_ap_type & M_AP_F_DKNOWN),
            ...detailType === 'altar' && { altarAlignment: C.alignMask.enc(detail) },
            ...detailType === 'slime mold' && { fruit: `fruit:${detail}` },
            ...SPECIES_OBJECTS.includes(detailType) && { objectSpecies: C.species.enc(detail) },
        };
    },
    // The row targets the monster itself, including game.youmonst for a polymorphed hero.
    dec: ({ kind: name, value, descriptionKnown, altarAlignment, fruit, objectSpecies }, ctx, owner, mon) => {
        const kind = APPEARANCE_KINDS.indexOf(name);
        mon.m_ap_type = kind | (descriptionKnown && M_AP_F_DKNOWN);
        const type = kind === M_AP_OBJECT && C.moduleObjectTypeByKey(value);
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
        const detail = altarAlignment !== undefined ? C.alignMask.dec(altarAlignment)
            : fruit ? C.idNum(fruit) : objectSpecies !== undefined ? C.species.dec(objectSpecies) : null;
        if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
    },
};

// Parent identity comes from the enclosing record, never a stale native cookie.
const parentMonster = ['parentmid', { enc: (id, ctx) => ctx.monsterId, dec: C.prefixed('monster').dec }];
const PET = C.fieldsOf(C.int, {
    parentMonster,
    lastDropMove: ["droptime", C.int64],
    lastDropDistance: "dropdist",
    apport: true,
    lastWhistleMove: ["whistletime", C.int64],
    hungryAtMove: ["hungrytime", C.int64],
    previousGoal: ["ogoal", C.point],
    abuse: true,
    revivals: true,
    maximumHpPenalty: "mhpmax_penalty",
    heroTriedToKill: ["killed_by_u", C.flag],
});
const MINION = C.fields({
    parentMonster,
    alignment: ["min_align", C.vocabulary.alignment],
    renegade: C.flag,
});
const PRIEST = C.fieldsOf(C.int64, {
    parentMonster,
    shrineAlignment: ["shralign", C.vocabulary.alignment],
    shrineRoom: ["shroom", C.roomNumber],
    shrinePosition: ["shrpos", C.point],
    shrineLevel: ["shrlevel", C.levelId],
    cheapskateCount: ["cheapskate_count", C.int],
    lastIntoneMove: "intone_time",
    lastEnterMove: "enter_time",
    lastHostileMove: "hostile_time",
    lastPeacefulMove: "peaceful_time",
});
const billEntry = C.record({
    objectId: ["bo_id", C.idOrNull('object')],
    usedUp: ["useup", C.flag],
    unitPrice: ["price", C.int64],
    usedQuantity: ["bquan", C.int64],
});
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = C.fieldsOf(C.int64, {
    parentMonster,
    robbed: true,
    credit: true,
    debit: true,
    loan: true,
    shopType: ["shoptype", C.vocabulary.roomType],
    shopRoom: ["shoproom", C.roomNumber],
    following: C.bool,
    surcharge: C.bool,
    dismissKops: ["dismiss_kops", C.bool],
    homePosition: ["shk", C.point],
    doorPosition: ["shd", C.point],
    shopLevel: ["shoplevel", C.levelId],
    bill: ["", C.sliceToCountOnExport('bill', 'billct', billEntry, { setCount: true }), []],
    occupancyRecheckPending: ["bill_p", { enc: value => value === BILL_RECHECK, dec: (wire, ctx, eshk) => wire ? BILL_RECHECK : eshk.bill }, false],
    breakSequence: ["break_seq", C.int],
    sequenceWasPeaceful: ["seq_peaceful", C.flag],
    visitCount: ["visitct", C.int],
    customerName: ["customer", C.nativeText],
    shopkeeperName: ["shknam", C.nativeText],
});
const BONES = C.fields({
    parentMonster,
    role: C.vocabulary.role,
    race: C.vocabulary.race,
    oldAlignment: ["oldalign", C.record({
        type: C.vocabulary.alignment,
        record: C.int,
        abuse: C.int,
    })],
    experienceLevelAtDeath: ["deathlevel", C.int],
    luck: C.int,
    species: ["mnum", C.monsterKey],
    female: C.flag,
    demigod: C.flag,
    crowned: C.flag,
});
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = C.record({
    position: ["", C.coord('fx', 'fy')],
    state: ["", savedTerrain('ftyp')],
});
const constructedLengthField = 'fcend';
const emptyCorridorCell = () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 });
const VAULT_GUARD = C.fieldsOf(C.int, {
    parentMonster,
    restoreCursor: "fcbeg",
    constructedLength: constructedLengthField,
    vaultRoom: ["vroom", C.prefixed('room')],
    goal: ["", C.coord('gdx', 'gdy')],
    previousPosition: ["", C.coord('ogx', 'ogy')],
    homeLevel: ["gdlevel", C.levelId],
    warningCount: "warncnt",
    dropGoldDemandCount: "dropgoldcnt",
    released: ["gddone", C.flag],
    witnessFlags: ["witness", C.int64],
    fakeCorridor: ["", C.sliceToCountOnExport('fakecorr', constructedLengthField, fakeCorridorCell, { padOnImportTo: NH.FCSIZ, empty: emptyCorridorCell }), []],
});
const extraRecord = table => C.orNull(C.record(table, Object));
const EXTRA = C.fields({
    givenName: ["mgivenname", C.optionalText, null],
    vaultGuard: ["egd", extraRecord(VAULT_GUARD), null],
    priest: ["epri", extraRecord(PRIEST), null],
    shopkeeper: ["eshk", extraRecord(SHOPKEEPER), null],
    minion: ["emin", extraRecord(MINION), null],
    pet: ["edog", extraRecord(PET), null],
    bones: ["ebones", extraRecord(BONES), null],
}, 'mextra');
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: MON_MIGRATING, limbo: MON_LIMBO | MON_MIGRATING, detached: MON_DETACH, deleted: MON_DETACH };
function placementOf(mon, ctx) {
    return mon.mstate & MON_LIMBO ? 'limbo'
        : mon.mstate & MON_MIGRATING ? 'migrating'
        : mon.mstate & MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
        : ctx.following?.has(mon) ? 'following' : 'floor';
}
const isMigratingMonster = mon => !!(mon.mstate & MON_MIGRATING);
const trackSlots = fill => Array.from({ length: NH.MTSZ }, fill);
const whenMigrating = fn => C.derived((mon, ctx) => isMigratingMonster(mon) ? fn(mon, ctx) : undefined);

const MONSTER_STATUSES = C.recordOf(C.flag, {
    female: true,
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
    generatedWithLevel: "mgenmklev",
});

// Stateful fields (mstate, misc_worn_check, and the migrating vs on-level split
// on mux/muy/mtrack) are encoded in wire order here and restored explicitly in
// restoreMonster() below.
export const MONSTER = C.fieldsOf(C.int, {
    id: ["m_id", C.prefixed('monster')],
    species: ["mnum", C.monsterKey],
    originalShapechangerSpecies: ["cham", C.species, null],
    position: ["", {
        enc: (mon, ctx) => placementOf(mon, ctx) === 'floor' || mon.mx || mon.my ? [mon.mx | 0, mon.my | 0] : null,
        dec: (wire, ctx, mon) => { [mon.mx, mon.my] = wire ?? [0, 0]; },
    }, null],
    believedHeroPosition: ["", C.derived(mon => isMigratingMonster(mon) ? [0, 0] : [mon.mux | 0, mon.muy | 0])],
    track: ["", C.derived(mon => isMigratingMonster(mon) ? [] : trackSlots((_, i) => C.point.enc(mon.mtrack?.[i]))), []],
    goal: ["mgoal", C.point],
    hitPoints: "mhp",
    maximumHitPoints: "mhpmax",
    level: "m_lev",
    alignmentValue: "malign",
    movement: true,
    speed: ["mspeed", monsterSpeed],
    intrinsicSpeed: ["permspeed", monsterSpeed],
    lastMove: ["mlstmv", C.int64],
    specialCooldown: "mspec_used",
    eatingTurns: "meating",
    tameness: "mtame",
    fleeTurns: "mfleetim",
    blindTurns: "mblinded",
    frozenTurns: "mfrozen",
    strategy: ["mstrategy", { enc: value => String(value < 0 ? value >>> 0 : value ?? 0), dec: Number }],
    trapKnowledge: ["mtrapseen", { enc: mask => mask === -1 ? '-1' : C.int64.enc(mask), dec: C.int64.dec }],
    transitState: ["", C.derived(mon => transit.enc(mon.mstate))],
    intrinsicResistances: ["mintrinsics", C.int64],
    extrinsicResistances: ["mextrinsics", C.int64],
    observedHeroResistances: ["seen_resistance", C.int64],
    statuses: ["", MONSTER_STATUSES],
    appearance: ["", appearance],
    inventory: ["minvent", C.objChain, []],
    wielded: ["mw", C.objectRef, null],
    /* A statue trap's model dies with its pack emptied by hand (trap.c:404-413): only carried bits are an aggregate. */
    wornMask: ["", C.derived(mon => {
        const baseMask = mon.misc_worn_check & ~NH.I_SPECIAL;
        return C.int64.enc(mon.mhp > 0 ? baseMask : (baseMask & carriedWorn(mon)));
    })],
    weaponPreference: ["weapon_check", C.vocabulary.weaponCheck],
    wormState: ["wormno", {
        // keepdogs also parks the segment count in wormno until mon_arrive.
        enc: (n, ctx, mon) => (isMigratingMonster(mon) || ctx.following.has(mon)) && (n || mon.emptyDetachedTail)
            ? { kind: 'detached segments', segmentCount: n }
            : n ? { kind: 'level worm', wormId: `worm:${n}` } : { kind: 'none' },
        dec: (wire, ctx, mon) => {
            if (wire.segmentCount === 0) mon.emptyDetachedTail = true;
            return wire.segmentCount ?? C.idNum(wire.wormId ?? 'worm:0');
        },
    }],
    extra: ["", {
        enc: (mon, ctx) => C.encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }),
        dec: C.record(EXTRA).dec,
    }],
    placement: ["", C.derived(placementOf)],
    destinationLevel: ["", whenMigrating(mon => C.levelId.enc({ dnum: mon.mux, dlevel: mon.muy }))],
    arrivalMode: ["", whenMigrating(mon => arrival.enc(mon.mtrack?.[0]?.x))],
    preferredPosition: ["", whenMigrating(mon => C.point.enc(mon.mtrack?.[1]))],
    originLevel: ["", whenMigrating(mon => levelAddress.enc({ dnum: mon.mtrack?.[2]?.x, dlevel: mon.mtrack?.[2]?.y }))],
    gearRecheckPending: ["", C.derived(mon => !!(mon.misc_worn_check & NH.I_SPECIAL)), false],
    speciesLeftovers: ["migflags", { enc: value => !!(value & MIGR_LEFTOVERS), dec: wire => wire ? MIGR_LEFTOVERS : 0 }, false],
    unmodeledState: ["", C.derived((mon, ctx) => {
        const modeledStateBits = PLACEMENT_BITS[placementOf(mon, ctx)] | transit.dec(transit.enc(mon.mstate));
        return (mon.mstate | 0) === modeledStateBits ? {} : { mstate: mon.mstate };
    }), {}],
    arrivingFromDeeperLevel: ["", whenMigrating(mon => !!(mon.mtrack?.[0]?.y & 1)), false],
    originWasWizardTower: ["", whenMigrating(mon => !!(mon.mtrack?.[0]?.y & 2)), false],
});

export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

export function restoreMonster(wire, ctx, mon = { ...MONSTER_SHELL }) {
    mon.mstate = wire.unmodeledState.mstate ?? (PLACEMENT_BITS[wire.placement] | transit.dec(wire.transitState));
    C.decode(MONSTER, mon, wire, ctx);
    mon.misc_worn_check = Number(wire.wornMask) | (wire.gearRecheckPending ? NH.I_SPECIAL : 0);
    if (isMigratingMonster(mon)) restoreMigrationRoute(wire, mon);
    else {
        if (wire.believedHeroPosition !== undefined) [mon.mux, mon.muy] = wire.believedHeroPosition;
        if (wire.track !== undefined) mon.mtrack = wire.track.map(C.point.dec);
    }
    mon.data = permonstTemplate(mon.mnum);
    return mon;
}

// A migrating monster keeps its route where it otherwise keeps its track
// (mtrack[0..2]) and believed hero position (mux, muy).
function restoreMigrationRoute(wire, mon) {
    mon.mtrack = trackSlots(() => ({ x: 0, y: 0 }));
    if (wire.destinationLevel !== undefined) ({ dnum: mon.mux, dlevel: mon.muy } = C.levelId.dec(wire.destinationLevel));
    if (wire.arrivalMode !== undefined) mon.mtrack[0].x = arrival.dec(wire.arrivalMode);
    mon.mtrack[0].y = (wire.arrivingFromDeeperLevel ? 1 : 0) | (wire.originWasWizardTower ? 2 : 0);
    if (wire.preferredPosition !== undefined) mon.mtrack[1] = C.point.dec(wire.preferredPosition);
    if (wire.originLevel !== undefined) ({ dnum: mon.mtrack[2].x, dlevel: mon.mtrack[2].y } = levelAddress.dec(wire.originLevel));
}

// Migration stores a dungeon number and level in pairs of native fields.
// Decode into the existing object or track slot to retain its identity.
export function levelAt(dungeon, level) {
    return {
        enc: target => levelAddress.enc({ dnum: target[dungeon], dlevel: target[level] }),
        dec: (wire, ctx, owner, target) => { ({ dnum: target[dungeon], dlevel: target[level] } = levelAddress.dec(wire)); },
    };
}

