// Monster identity, placement, migration, disguise and extra records.
import * as C from './livesnap_codecs.js';
import { savedVaultCorridorTerrain } from './livesnap_map_glyphs.js';
import { depth, ledger_no } from './dungeon.js';
import { game, listNodes, stateRoot } from './runtime.js';
import { permonstTemplate } from './makemon.js';

// mon.m_ap_type: an index into APPEARANCE_KINDS, plus the DKNOWN bit.
const M_AP_TYPMASK = 7, M_AP_F_DKNOWN = 8, M_AP_OBJECT = 2;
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

const APPEARANCE_KINDS = ['self', 'map feature', 'object', 'monster'];
const APPEARANCE_VALUES = [null, C.mapSymbol, C.objectKey, C.monsterKey];
const SPECIES_OBJECTS = ['corpse', 'statue', 'figurine', 'egg', 'tin'];
/** m_ap_type, mappearance and the associated species/fruit/altar detail. */
export const appearance = {
    wireDefaults: wire => ({
        descriptionKnown: false,
        ...wire.kind === 'object' && SPECIES_OBJECTS.includes(wire.value) && { objectSpecies: null },
    }),
    enc: mon => {
        const kind = mon.m_ap_type & M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm;
        const out = { kind: APPEARANCE_KINDS[kind], value: null, descriptionKnown: !!(mon.m_ap_type & M_AP_F_DKNOWN) };
        if (out.kind === 'self') return out;
        out.value = (kind === M_AP_OBJECT && moduleAppearances().find(e => e.mon === mon)?.key)
            || APPEARANCE_VALUES[kind].enc(mon.mappearance);
        const detailType = kind === M_AP_OBJECT ? C.objectKey.enc(mon.mappearance) : out.value;
        if (detailType === 'altar') out.altarAlignment = C.alignMask.enc(detail);
        if (detailType === 'slime mold') out.fruit = `fruit:${detail}`;
        if (SPECIES_OBJECTS.includes(detailType)) out.objectSpecies = C.species.enc(detail);
        return out;
    },
    // The row targets the monster itself, including game.youmonst for a polymorphed hero.
    dec: ({ kind: name, value, descriptionKnown, altarAlignment, fruit, objectSpecies }, ctx, owner, mon) => {
        const kind = APPEARANCE_KINDS.indexOf(name);
        mon.m_ap_type = kind | (descriptionKnown && M_AP_F_DKNOWN);
        const type = kind === M_AP_OBJECT && C.moduleObjectTypeByKey(value);
        const M_AP_SELF = 0;
        if (type) mon.mappearance = type.like;
        else if (kind === M_AP_SELF) mon.mappearance = 0;
        else mon.mappearance = APPEARANCE_VALUES[kind].dec(value) ?? 0;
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
        let detail = null;
        if (altarAlignment !== undefined) detail = C.alignMask.dec(altarAlignment);
        else if (fruit) detail = C.idNum(fruit);
        else if (objectSpecies !== undefined) detail = C.species.dec(objectSpecies);
        if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
    },
};

// Parent identity comes from the enclosing record, never a stale native cookie.
const parentMonster = ['parentmid', { enc: (id, ctx) => ctx.enclosingMonsterId, dec: C.prefixed('monster').dec }];
const PET = C.fieldsOf(C.int, {
    parentMonster,
    lastDropMove: ["droptime", C.int64],
    lastDropDistance: "dropdist",
    apport: C.int,
    lastWhistleMove: ["whistletime", C.int64],
    hungryAtMove: ["hungrytime", C.int64],
    previousGoal: ["ogoal", C.point],
    abuse: C.int,
    revivals: C.int,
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
const billEntry = C.recordOf(C.int64, {
    objectId: ["bo_id", C.idOrNull('object')],
    usedUp: ["useup", C.flag],
    unitPrice: "price",
    usedQuantity: "bquan",
});
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = C.fieldsOf(C.int64, {
    parentMonster,
    robbed: C.int64,
    credit: C.int64,
    debit: C.int64,
    loan: C.int64,
    shopType: ["shoptype", C.vocabulary.roomType],
    shopRoom: ["shoproom", C.roomNumber],
    following: C.bool,
    surcharge: C.bool,
    dismissKops: ["dismiss_kops", C.bool],
    homePosition: ["shk", C.point],
    doorPosition: ["shd", C.point],
    shopLevel: ["shoplevel", C.levelId],
    bill: ["", C.sliceToCountOnExport('bill', 'billct', billEntry, { setCount: true }), []],
    occupancyRecheckPending: ["bill_p", {
        enc: value => value === BILL_RECHECK,
        dec: (wire, ctx, eshk) => wire ? BILL_RECHECK : eshk.bill,
    }, false],
    breakSequence: ["break_seq", C.int],
    sequenceWasPeaceful: ["seq_peaceful", C.flag],
    visitCount: ["visitct", C.int],
    customerName: ["customer", C.nativeText],
    shopkeeperName: ["shknam", C.nativeText],
});
const BONES = C.fieldsOf(C.flag, {
    parentMonster,
    role: C.vocabulary.role,
    race: C.vocabulary.race,
    oldAlignment: ["oldalign", C.recordOf(C.int, {
        type: C.vocabulary.alignment,
        record: C.int,
        abuse: C.int,
    })],
    experienceLevelAtDeath: ["deathlevel", C.int],
    luck: C.int,
    species: ["mnum", C.monsterKey],
    female: true,
    demigod: true,
    crowned: true,
});
const MIGR_LEFTOVERS = 8192, FCSIZ = 101;
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = C.record({
    position: ["", C.coord('fx', 'fy')],
    state: ["", savedVaultCorridorTerrain('ftyp')],
});
const constructedLengthField = 'fcend';
const emptyCorridorCell = () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 });
const VAULT_GUARD = C.fieldsOf(C.int, {
    parentMonster,
    restoreCursor: "fcbeg",
    constructedLength: constructedLengthField,
    fakeCorridor: ["", C.sliceToCountOnExport(
        'fakecorr', constructedLengthField, fakeCorridorCell, { padOnImportTo: FCSIZ, empty: emptyCorridorCell },
    ), []],
    vaultRoom: ["vroom", C.prefixed('room')],
    goal: ["", C.coord('gdx', 'gdy')],
    previousPosition: ["", C.coord('ogx', 'ogy')],
    homeLevel: ["gdlevel", C.levelId],
    warningCount: "warncnt",
    dropGoldDemandCount: "dropgoldcnt",
    released: ["gddone", C.flag],
    witnessFlags: ["witness", C.int64],
});
const extraRecord = (path, table) => [path, C.orNull(C.record(table, Object)), null];
const EXTRA = C.fields({
    givenName: ["mgivenname", C.optionalText, null],
    vaultGuard: extraRecord("egd", VAULT_GUARD),
    priest: extraRecord("epri", PRIEST),
    shopkeeper: extraRecord("eshk", SHOPKEEPER),
    minion: extraRecord("emin", MINION),
    pet: extraRecord("edog", PET),
    bones: extraRecord("ebones", BONES),
}, 'mextra');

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
export const levelAddress = {
    enc: value => value?.dlevel
        ? { levelId: C.levelId.enc(value), dungeon: C.dungeonName(value.dnum), depth: depth(value), ledger: ledger_no(value) }
        : null,
    dec: wire => C.levelId.dec(wire?.levelId ?? null),
};
const levelPair = (codec, dungeon, level) => ({
    enc: target => codec.enc({ dnum: target?.[dungeon], dlevel: target?.[level] }),
    dec: (wire, ctx, owner, target) => { ({ dnum: target[dungeon], dlevel: target[level] } = codec.dec(wire)); },
});
export const levelAt = (dungeon, level) => levelPair(levelAddress, dungeon, level);
export const arrival = C.vocabulary.arrivalMode;
export const I_SPECIAL = 536870912;
const GEAR_RECHECK = I_SPECIAL;
const MSLOW = 1, MNORMAL = 0, MFAST = 2;
const monsterSpeed = C.choicePairs([
    ['slowed', MSLOW],
    ['normal', MNORMAL],
    ['fast', MFAST]
], MNORMAL);
const isMigratingOrLimbo = mon => !!(mon.mstate & MON_MIGRATING);
const migratingOrLimbo = (path, codec, wireDefault) => [path, {
    enc: (val, ctx, mon) => isMigratingOrLimbo(mon) ? codec.enc(val, ctx, mon) : undefined,
    dec: (wire, ctx, mon, cur) => wire !== undefined && isMigratingOrLimbo(mon) ? codec.dec(wire, ctx, mon, cur) : undefined,
}, wireDefault];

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
    believedHeroPosition: ["", {
        enc: mon => isMigratingOrLimbo(mon) ? [0, 0] : [mon.mux | 0, mon.muy | 0],
        dec: (wire, ctx, mon) => {
            if (wire !== undefined && !isMigratingOrLimbo(mon)) [mon.mux, mon.muy] = wire;
        },
    }],
    track: ["mtrack", {
        enc: (track, ctx, mon) => isMigratingOrLimbo(mon)
            ? [] : trackSlots((_, i) => C.point.enc(track?.[i])),
        dec: (wire, ctx, mon) => wire !== undefined && !isMigratingOrLimbo(mon)
            ? wire.map(C.point.dec) : undefined,
    }, []],
    goal: ["mgoal", C.point],
    hitPoints: "mhp",
    maximumHitPoints: "mhpmax",
    level: "m_lev",
    alignmentValue: "malign",
    movement: C.int,
    speed: ["mspeed", monsterSpeed],
    intrinsicSpeed: ["permspeed", monsterSpeed],
    lastMove: ["mlstmv", C.int64],
    specialCooldown: "mspec_used",
    eatingTurns: "meating",
    tameness: "mtame",
    fleeTurns: "mfleetim",
    blindTurns: "mblinded",
    frozenTurns: "mfrozen",
    strategy: ["mstrategy", {
        enc: value => String(value < 0 ? value >>> 0 : value ?? 0),
        dec: Number,
    }],
    trapKnowledge: ["mtrapseen", C.int64],
    transitState: ["", C.derived(mon => transit.enc(mon.mstate))],
    intrinsicResistances: ["mintrinsics", C.int64],
    extrinsicResistances: ["mextrinsics", C.int64],
    observedHeroResistances: ["seen_resistance", C.int64],
    statuses: ["", MONSTER_STATUSES],
    appearance: ["", appearance],
    inventory: ["minvent", C.objChain, []],
    wielded: ["mw", C.objectRef, null],
    /* A statue trap's model dies with its pack emptied by hand (trap.c:404-413): only carried bits are an aggregate. */
    wornMask: ["misc_worn_check", {
        enc: (mask, ctx, mon) => {
            const worn = mask & ~GEAR_RECHECK;
            return C.int64.enc(mon.mhp > 0 ? worn : (worn & carriedWorn(mon)));
        },
        dec: Number,
    }],
    weaponPreference: ["weapon_check", C.vocabulary.weaponCheck],
    wormState: ["wormno", {
        // keepdogs also parks the segment count in wormno until mon_arrive.
        enc: (n, ctx, mon) => {
            if ((isMigratingOrLimbo(mon) || ctx.following.has(mon)) && (n || mon.emptyDetachedTail))
                return { kind: 'detached segments', segmentCount: n };
            if (n) return { kind: 'level worm', wormId: `worm:${n}` };
            return { kind: 'none' };
        },
        dec: (wire, ctx, mon) => {
            if (wire.segmentCount === 0) mon.emptyDetachedTail = true;
            return wire.segmentCount ?? C.idNum(wire.wormId ?? 'worm:0');
        },
    }],
    extra: ["", {
        enc: (mon, ctx) => C.encode(EXTRA, mon, { ...ctx, enclosingMonsterId: `monster:${mon.m_id}` }),
        dec: C.record(EXTRA).dec,
    }],
    placement: ["", C.derived(placementOf)],
    destinationLevel: migratingOrLimbo('', levelPair(C.levelId, 'mux', 'muy')),
    arrivalMode: migratingOrLimbo('mtrack.0.x', arrival),
    preferredPosition: migratingOrLimbo('mtrack.1', C.point),
    originLevel: migratingOrLimbo('mtrack.2', levelAt('x', 'y')),
    gearRecheckPending: ["misc_worn_check", C.maskBit(GEAR_RECHECK), false],
    speciesLeftovers: ["migflags", C.maskBit(MIGR_LEFTOVERS), false],
    unmodeledState: ["", C.derived((mon, ctx) => {
        const modeledStateBits = PLACEMENT_BITS[placementOf(mon, ctx)] | transit.dec(transit.enc(mon.mstate));
        return (mon.mstate | 0) === modeledStateBits ? {} : { mstate: mon.mstate };
    }), {}],
    arrivingFromDeeperLevel: migratingOrLimbo('mtrack.0.y', C.maskBit(1), false),
    originWasWizardTower: migratingOrLimbo('mtrack.0.y', C.maskBit(2), false),
});

const TRACK_SLOT_COUNT = 4;
const trackSlots = fill => Array.from({ length: TRACK_SLOT_COUNT }, fill);

const carriedWorn = mon => listNodes(mon.minvent, 'nobj').reduce((mask, obj) => mask | obj.owornmask, 0);
// mon.mstate bits: where the monster is, then what it is doing on the way.
export const MON_DETACH = 2, MON_MIGRATING = 4, MON_LIMBO = 8;
const MON_BUBBLEMOVE = 16, MON_ENDGAME_FREE = 32, MON_ENDGAME_MIGR = 64, MON_OBLITERATE = 128, MON_STILL_ARRIVING = 256;
const transit = C.bitFlags([
    ["bubbleMoving", MON_BUBBLEMOVE], ["endgameFree", MON_ENDGAME_FREE], ["endgameMigrating", MON_ENDGAME_MIGR],
    ["obliterate", MON_OBLITERATE], ["stillArriving", MON_STILL_ARRIVING],
]);
const PLACEMENT_BITS = {
    floor: 0, following: 0, migrating: MON_MIGRATING,
    limbo: MON_LIMBO | MON_MIGRATING, detached: MON_DETACH, deleted: MON_DETACH,
};
function placementOf(mon, ctx) {
    if (mon.mstate & MON_LIMBO) return 'limbo';
    if (mon.mstate & MON_MIGRATING) return 'migrating';
    if (mon.mstate & MON_DETACH) return mon.mhp > 0 ? 'detached' : 'deleted';
    return ctx.following?.has(mon) ? 'following' : 'floor';
}

export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

export function restoreMonster(wire, ctx, mon = { ...MONSTER_SHELL }) {
    mon.mstate = wire.unmodeledState.mstate ?? (PLACEMENT_BITS[wire.placement] | transit.dec(wire.transitState));
    if (isMigratingOrLimbo(mon)) mon.mtrack = trackSlots(() => ({ x: 0, y: 0 }));
    C.decode(MONSTER, mon, wire, ctx);
    mon.data = permonstTemplate(mon.mnum);
    return mon;
}
export const W_WEP = 256, W_QUIVER = 512, W_SWAPWEP = 1024;
const W_ARMOR = 127, W_ART = 4096, W_ARTI = 8192;
const W_AMUL = 65536, W_RINGL = 131072, W_RINGR = 262144, W_TOOL = 524288;
const W_SADDLE = 1048576, W_BALL = 2097152, W_CHAIN = 4194304;
const monsterAggregateFlags = BigInt(W_ARMOR | W_AMUL | W_SADDLE);
const objectOnlyFlags = BigInt(W_WEP | W_QUIVER | W_SWAPWEP | W_ART | W_ARTI
    | W_RINGL | W_RINGR | W_TOOL | W_BALL | W_CHAIN | I_SPECIAL);
const OBJECT_WORN_MASK = monsterAggregateFlags | objectOnlyFlags;

export function validatePortableWornMasks(parts) {
    const rules = C.registry.bitsets;
    const flags = new Map(rules.objectWornMask.flags.map(flag => [flag.key, BigInt(flag.value)]));
    const bits = names => names.reduce((total, name) => total | flags.get(name), 0n);
    const mask = object => BigInt(object?.wornMask ?? 0);
    const { global } = parts;
    for (const hero of [global.hero, global.tutorial?.suspension?.hero].filter(Boolean)) {
        const inventory = (hero.inventory ?? []).map(id => global.entities.objects[id]);
        checkSlots(hero.equipment, rules.heroEquipmentSlots, inventory, 'global');
        checkSlots(hero.punishment, rules.punishmentSlots, inventory, 'global');
    }
    for (const [part, body] of Object.entries(parts)) {
        for (const object of Object.values(body.entities?.objects ?? {}))
            if (mask(object) & ~OBJECT_WORN_MASK) C.refuse('unknown worn bit');
        for (const monster of Object.values(body.entities?.monsters ?? {})) {
            const inventory = (monster.inventory ?? []).map(id => body.entities.objects[id]);
            checkSlots({ primaryWeapon: monster.wielded }, { primaryWeapon: ['primary weapon'] }, inventory, part);
            const savedMask = mask(monster);
            const carriedMask = inventory.reduce(
                (aggregate, object) => aggregate | (mask(object) & monsterAggregateFlags), 0n
            );
            if (savedMask !== carriedMask)
                C.refuse('monster worn aggregate differs');
        }
    }

    function checkSlots(slots, definitions, inventory, part) {
        for (const [slot, names] of Object.entries(definitions)) {
            const required = bits(names), object = C.entityAt(parts, slots?.[slot], part);
            if (slots?.[slot] && (!object || (mask(object) & required) !== required)) C.refuse(`invalid worn slot ${slot}`);
            for (const other of inventory) {
                if (slot === 'armor' && (mask(other) & flags.get('embedded skin'))) continue;
                if (other !== object && (mask(other) & flags.get(names.at(-1)))) C.refuse(`competing worn slot ${slot}`);
            }
        }
    }
}

