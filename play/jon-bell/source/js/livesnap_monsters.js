// Monster identity, placement, migration, disguise and extra records.
import {
    levelId, dungeonName, bitFlags, schema, enumOf, listOf, point, mapEntries, constant, mapSymbol,
    objectKey, monsterKey, alignMask, species, deferredFieldCodecs as lazy, mapped, historic,
    countedList, record, flag, bool, terrain, coord, roomId, encode, decode, orAbsent, nativeText,
    prefixed, objChain, int64, moduleObjectTypeByKey,
} from './livesnap_codecs.js';
import { depth, ledger_no } from './dungeon.js';
import { game } from './gstate.js';
import { stateRoot } from './state.js';

const defs = schema.$defs;
export const MONSTER_SHELL = { nmon: null, minvent: null, mw: null, mextra: null, mtrack: null };

export const levelAddress = {
    enc: v => v?.dlevel ? { levelId: levelId.enc(v), dungeon: dungeonName(v.dnum), depth: depth(v), ledger: ledger_no(v) } : null,
    dec: w => levelId.dec(w?.levelId ?? null),
};

// ── 6 Monster ──────────────────────────────────────────────────────────────
const MON_DETACH = 0x02, MON_MIGRATING = 0x04, MON_LIMBO = 0x08;
const PLACEMENT_BITS = { floor: 0, following: 0, migrating: MON_MIGRATING, limbo: MON_LIMBO | MON_MIGRATING, detached: MON_DETACH, deleted: MON_DETACH };
const transit = bitFlags(Object.keys(defs.monsterTransitState.properties).map((k, i) => [k, 0x10 << i]));
const placementOf = (mon, ctx) => mon.mstate & MON_LIMBO ? 'limbo'
    : mon.mstate & MON_MIGRATING ? 'migrating'
    : mon.mstate & MON_DETACH ? (mon.mhp > 0 ? 'detached' : 'deleted')
    : ctx.following?.has(mon) ? 'following' : 'floor';
const inTransit = mon => !!(mon.mstate & MON_MIGRATING);
/**
 * Fields a migrating monster keeps in mux/muy and mtrack[] (dog.c:921-935):
 *   - On-level (`!inTransit`): `believedHeroPosition` reads/writes `mux`/`muy`; `track` encodes all `MTSZ = 4` `mtrack` slots.
 *   - Migrating (`inTransit`): `believedHeroPosition` emits `[0, 0]`, `track` emits `[]` (initing 4 `{x:0,y:0}` slots on decode),
 *     while `MIGRATION` uses `mux`/`muy` for `destinationLevel` and `mtrack[0..2]` for `arrivalMode`, flags, `preferredPosition`, `originLevel`.
 */
const whenInTransit = (codec, elseCodec = null) => ({
    enc: (mon, ctx) => inTransit(mon) ? codec.enc(mon, ctx) : elseCodec?.enc(mon, ctx),
    dec: (w, ctx, mon) => w === undefined ? undefined : (inTransit(mon) ? codec : elseCodec)?.dec(w, ctx, mon, mon),
});
const arrival = enumOf('migrationArrival'), track = listOf(point);
const transitBit = bit => ({ enc: m => !!(m.mtrack[0].y & bit), dec: (w, ctx, m) => { m.mtrack[0].y |= w && bit; } });
const MIGRATION = mapEntries(Object.entries({
    destinationLevel: { enc: m => levelId.enc({ dnum: m.mux, dlevel: m.muy }), dec: (w, ctx, m) => { ({ dnum: m.mux, dlevel: m.muy } = levelId.dec(w)); } },
    arrivalMode: { enc: m => arrival.enc(m.mtrack[0].x), dec: (w, ctx, m) => { m.mtrack[0].x = arrival.dec(w); } },
    preferredPosition: { enc: m => point.enc(m.mtrack[1]), dec: (w, ctx, m) => { m.mtrack[1] = point.dec(w); } },
    originLevel: {
        enc: (m, ctx) => levelAddress.enc({ dnum: m.mtrack[2].x, dlevel: m.mtrack[2].y }, ctx),
        dec: (w, ctx, m) => { ({ dnum: m.mtrack[2].x, dlevel: m.mtrack[2].y } = levelAddress.dec(w)); },
    },
    arrivingFromDeeperLevel: transitBit(1), originWasWizardTower: transitBit(2),
}), ([k, codec]) => [k, whenInTransit(codec)]);

const M_AP_TYPMASK = 7, M_AP_F_DKNOWN = 8;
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
                if (field === 'mappearance' || (value & M_AP_TYPMASK) !== 2) entry.key = null;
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
const appearance = {
    enc: mon => {
        const kind = mon.m_ap_type & M_AP_TYPMASK, detail = mon.mextra?.mcorpsenm;
        const value = (kind === 2 && moduleAppearances().find(e => e.mon === mon)?.key)
            || APPEARANCE_VALUES[kind].enc(mon.mappearance);
        const detailType = kind === 2 ? objectKey.enc(mon.mappearance) : value;
        return {
            kind: APPEARANCE_KINDS[kind], value, descriptionKnown: !!(mon.m_ap_type & M_AP_F_DKNOWN),
            ...detailType === 'altar' && { altarAlignment: alignMask.enc(detail) },
            ...detailType === 'slime mold' && { fruit: `fruit:${detail}` },
            ...SPECIES_OBJECTS.includes(detailType) && { objectSpecies: species.enc(detail) },
        };
    },
    dec: (w, ctx, mon) => {
        const kind = APPEARANCE_KINDS.indexOf(w.kind);
        mon.m_ap_type = kind | (w.descriptionKnown && M_AP_F_DKNOWN);
        const type = kind === 2 && moduleObjectTypeByKey(w.value);
        mon.mappearance = type ? type.like : APPEARANCE_VALUES[kind].dec(w.value) ?? 0;
        if (type) {
            const entries = (game.ext.mimicAppearances ??= []);
            let entry = entries.find(e => e.mon === mon);
            if (!entry) {
                entry = { mon, m_ap_type: mon.m_ap_type, mappearance: mon.mappearance };
                entries.push(entry);
                bindModuleAppearance(entry);
            }
            entry.key = w.value;
        }
        const detail = w.altarAlignment !== undefined ? alignMask.dec(w.altarAlignment)
            : w.fruit ? Number(w.fruit.slice(6)) : w.objectSpecies !== undefined ? species.dec(w.objectSpecies) : null;
        if (detail !== null) (mon.mextra ??= {}).mcorpsenm = detail;
    },
};
lazy.appearance = appearance;

/** `parentMonster` is the enclosing monster; parentmid is rebuilt from it. */
const parentMonster = { enc: (extra, ctx) => ctx.monsterId, dec: (w, ctx, extra) => { extra.parentmid = Number(w.slice(8)); } };
const PET = mapped('petExtra', {
    parentMonster, lastDropMove: 'droptime', lastDropDistance: 'dropdist', lastWhistleMove: 'whistletime',
    hungryAtMove: 'hungrytime', previousGoal: 'ogoal', maximumHpPenalty: 'mhpmax_penalty', heroTriedToKill: 'killed_by_u',
}, 'same');
const MINION = mapped('minionExtra', { parentMonster, alignment: 'min_align' }, 'same');
const PRIEST = mapped('priestExtra', {
    parentMonster, shrineAlignment: 'shralign', shrineRoom: 'shroom', shrinePosition: 'shrpos', shrineLevel: 'shrlevel',
    lastIntoneMove: 'intone_time', lastEnterMove: 'enter_time', lastHostileMove: 'hostile_time', lastPeacefulMove: 'peaceful_time',
}, 'snake');
const BILL_ENTRY = mapped('billEntry', { objectId: ['bo_id', historic('object')], usedUp: 'useup', unitPrice: 'price', usedQuantity: 'bquan' });
/** eshk.bill_p is C's (struct bill_x *) -1000 while occupancy must be rechecked. */
const BILL_RECHECK = -1000;
const SHOPKEEPER = mapped('shopkeeperExtra', {
    parentMonster, shopType: 'shoptype', shopRoom: 'shoproom', homePosition: 'shk', doorPosition: 'shd', shopLevel: 'shoplevel',
    bill: countedList('bill', 'billct', record(BILL_ENTRY, Object), { setCount: true }),
    occupancyRecheckPending: ['bill_p', { enc: v => v === BILL_RECHECK, dec: (w, ctx, eshk) => w ? BILL_RECHECK : eshk.bill }],
    breakSequence: 'break_seq', sequenceWasPeaceful: ['seq_peaceful', flag],
    visitCount: 'visitct', customerName: ['customer', nativeText], shopkeeperName: ['shknam', nativeText],
}, { booleans: bool, auto: 'snake' });
const BONES = mapped('bonesExtra', {
    parentMonster, oldAlignment: ['oldalign', {}, 'same'], experienceLevelAtDeath: 'deathlevel', species: 'mnum',
}, 'same');
/** TerrainFlagState (9.8): a terrain and its five flag bits set aside in two fields of the owner, to be put back later. */
function savedTerrain(typ, flags) {
    return {
        enc: owner => Object.fromEntries(Object.entries(lazy.terrainFlags.enc(owner[typ], owner[flags]))
            .filter(([, value]) => value !== null && value !== false)),
        dec: (w, ctx, owner) => { owner[typ] = terrain.dec(w.terrain); owner[flags] = lazy.terrainFlags.dec(w); },
    };
}
/** A fake-corridor cell: where it is and the terrain and flags the guard will put back. */
const fakeCorridorCell = record([['position', '', coord('fx', 'fy')], ['state', '', savedTerrain('ftyp', 'flags')]], Object);
/** mextra.h FCSIZ: ROWNO + COLNO fake-corridor slots. */
const FCSIZ = 101;
const VAULT_GUARD = mapped('vaultGuardExtra', {
    parentMonster, restoreCursor: 'fcbeg', constructedLength: 'fcend', vaultRoom: ['vroom', roomId(0)],
    goal: coord('gdx', 'gdy'), previousPosition: coord('ogx', 'ogy'), homeLevel: 'gdlevel',
    warningCount: 'warncnt', dropGoldDemandCount: 'dropgoldcnt', released: 'gddone', witnessFlags: 'witness',
    fakeCorridor: countedList('fakecorr', 'fcend', fakeCorridorCell, { pad: FCSIZ, empty: () => ({ fx: 0, fy: 0, ftyp: 0, flags: 0 }) }),
});
const optional = table => ({ enc: (e, ctx) => e ? encode(table, e, ctx) : null, dec: (w, ctx) => w ? decode(table, {}, w, ctx) : undefined });
// 6.1 mextra subrecords: givenName (`mgivenname`), vaultGuard (`egd`), priest (`epri`),
// shopkeeper (`eshk`), minion (`emin`), pet (`edog`), and bones (`ebones`), each optional
// via `optional(table)`. Each subrecord starts with `parentMonster` (`enc`: `ctx.monsterId`,
// `dec`: `extra.parentmid = Number(w.slice(8))`).
const EXTRA = [
    ['givenName', 'mextra.mgivenname', orAbsent(nativeText)],
    ...[['vaultGuard', 'egd', VAULT_GUARD], ['priest', 'epri', PRIEST], ['shopkeeper', 'eshk', SHOPKEEPER],
        ['minion', 'emin', MINION], ['pet', 'edog', PET], ['bones', 'ebones', BONES]]
        .map(([wire, field, table]) => [wire, `mextra.${field}`, optional(table)]),
];
const I_SPECIAL = 0x20000000, MIGR_LEFTOVERS = 8192, MSTATE_TYPED = 0x1fe, MTSZ = 4;

/**
 * 6.1 Monster — row order is significant on decode: `placement`, `transitState`,
 * and `unmodeledState` populate `mon.mstate` first so `whenInTransit()` (`mon.mstate & MON_MIGRATING`)
 * knows whether `track`, `believedHeroPosition`, `MIGRATION`, and `wormState` read the
 * migrating layout (`mux`/`muy` = destinationLevel, `mtrack[0].x` = arrivalMode, `mtrack[0].y` bits 1/2 =
 * arrivingFromDeeperLevel/originWasWizardTower, `mtrack[1]` = preferredPosition, `mtrack[2]` = originLevel;
 * wire `track: []`, `believedHeroPosition: [0,0]`) or the on-level layout (`mux`/`muy` = believedHeroPosition,
 * 4-slot `mtrack` = `track`).
 * `placementOf()`: `MON_LIMBO`(0x08) -> 'limbo', `MON_MIGRATING`(0x04) -> 'migrating', `MON_DETACH`(0x02) ->
 * 'detached' (`mhp>0`) / 'deleted', `ctx.following.has(mon)` -> 'following', else 'floor'.
 * `transit`: `bitFlags` derived from `schema.$defs.monsterTransitState.properties` (`0x10 << i`, covering `0x10..0x100`;
 * `MSTATE_TYPED = 0x1fe`); `PLACEMENT_BITS` maps wire placement to `mstate`.
 */
export const MONSTER = mapped('monster', {
    id: ['m_id', prefixed('monster')], species: 'mnum', originalShapechangerSpecies: 'cham',
    // placement first: on import it decides how the fields after it are read
    placement: { enc: placementOf, dec: (w, ctx, mon) => { mon.mstate = PLACEMENT_BITS[w]; if (w === 'following') ctx.following.add(mon); } },
    transitState: { enc: mon => transit.enc(mon.mstate), dec: (w, ctx, mon) => { mon.mstate |= transit.dec(w); } },
    unmodeledState: {
        enc: (mon, ctx) => (mon.mstate | 0) === (PLACEMENT_BITS[placementOf(mon, ctx)] | mon.mstate & MSTATE_TYPED & ~0xe) ? {} : { mstate: mon.mstate },
        dec: (w, ctx, mon) => { mon.mstate = w.mstate ?? mon.mstate; },
    },
    track: whenInTransit({ enc: () => [], dec: (w, ctx, mon) => { mon.mtrack = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 })); } },
        // C retains four slots, including unused zero coordinates after a short port track.
        { enc: mon => track.enc(Array.from({ length: MTSZ }, (_, i) => mon.mtrack?.[i])), dec: (w, ctx, mon) => { mon.mtrack = track.dec(w); } }),
    position: { enc: mon => mon.mx || mon.my ? [mon.mx, mon.my] : null, dec: (w, ctx, mon) => { [mon.mx, mon.my] = w ?? [0, 0]; } },
    believedHeroPosition: whenInTransit({ enc: () => [0, 0], dec: () => {} }, coord('mux', 'muy')),
    ...MIGRATION,
    speciesLeftovers: ['migflags', { enc: v => !!(v & MIGR_LEFTOVERS), dec: w => w ? MIGR_LEFTOVERS : 0 }],
    goal: 'mgoal', hitPoints: 'mhp', maximumHitPoints: 'mhpmax', level: 'm_lev',
    alignmentValue: 'malign', movement: 'movement', speed: ['mspeed', [1, 0, 2]], intrinsicSpeed: ['permspeed', [1, 0, 2]],
    lastMove: 'mlstmv', specialCooldown: 'mspec_used', eatingTurns: 'meating', tameness: 'mtame',
    fleeTurns: 'mfleetim', blindTurns: 'mblinded', frozenTurns: 'mfrozen',
    strategy: ['mstrategy', { enc: v => String(v < 0 ? v >>> 0 : v ?? 0), dec: w => Number(w) }],
    trapKnowledge: 'mtrapseen', intrinsicResistances: 'mintrinsics', extrinsicResistances: 'mextrinsics',
    observedHeroResistances: 'seen_resistance',
    statuses: ['', {
        female: 'female', invisible: 'minvis', invisibilityBlocked: 'invis_blkd', intrinsicallyInvisible: 'perminvis',
        cancelled: 'mcan', vengeful: 'mavenge', fleeing: 'mflee', stunned: 'mstun', confused: 'mconf',
        shopkeeper: 'isshk', minion: 'isminion', vaultGuard: 'isgd', priest: 'ispriest', wizard: 'iswiz',
        temporarilyLit: 'mtemplit', currentlySpotted: 'mspotted', wandExperienced: 'mwandexp', generatedWithLevel: 'mgenmklev',
    }, { auto: wire => `m${wire.toLowerCase()}` }],
    appearance, inventory: ['minvent', objChain], wielded: 'mw',
    wornMask: { enc: mon => int64.enc(mon.misc_worn_check & ~I_SPECIAL), dec: (w, ctx, mon) => { mon.misc_worn_check = Number(w); } },
    gearRecheckPending: { enc: mon => !!(mon.misc_worn_check & I_SPECIAL), dec: (w, ctx, mon) => { mon.misc_worn_check |= w && I_SPECIAL; } },
    weaponPreference: 'weapon_check',
    wormState: ['wormno', {
        enc: (wormno, ctx, mon) => !wormno ? { kind: 'none' }
            : inTransit(mon) ? { kind: 'detached segments', segmentCount: wormno } : { kind: 'level worm', wormId: `worm:${wormno}` },
        dec: w => w.segmentCount ?? Number(w.wormId?.slice(5) ?? 0),
    }],
    extra: { enc: (mon, ctx) => encode(EXTRA, mon, { ...ctx, monsterId: `monster:${mon.m_id}` }), dec: (w, ctx, mon) => decode(EXTRA, mon, w, ctx) },
});

export { arrival, savedTerrain };
