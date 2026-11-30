// phase2/state/FIELDS.md:6; include/monst.h and mextra.h.
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText, nativeLevel, wireLevel } from './livesnap_native.js';
import { projectTerrainFlags, captureTerrainFlags } from './livesnap_map.js';

const numbers = { hitPoints: 'mhp', maximumHitPoints: 'mhpmax', level: 'm_lev', alignmentValue: 'malign',
    movement: 'movement', specialCooldown: 'mspec_used', eatingTurns: 'meating', tameness: 'mtame',
    fleeTurns: 'mfleetim', blindTurns: 'mblinded', frozenTurns: 'mfrozen' };
const longs = { lastMove: 'mlstmv', trapKnowledge: 'mtrapseen', intrinsicResistances: 'mintrinsics',
    extrinsicResistances: 'mextrinsics', observedHeroResistances: 'seen_resistance' };
const statuses = { female: 'female', invisible: 'minvis', invisibilityBlocked: 'invis_blkd',
    intrinsicallyInvisible: 'perminvis', cancelled: 'mcan', buried: 'mburied', undetected: 'mundetected',
    canSee: 'mcansee', revived: 'mrevived', cloned: 'mcloned', vengeful: 'mavenge', fleeing: 'mflee',
    sleeping: 'msleeping', stunned: 'mstun', canMove: 'mcanmove', confused: 'mconf', peaceful: 'mpeaceful',
    trapped: 'mtrapped', leashed: 'mleashed', shopkeeper: 'isshk', minion: 'isminion', vaultGuard: 'isgd',
    priest: 'ispriest', wizard: 'iswiz', temporarilyLit: 'mtemplit', everSeen: 'meverseen',
    currentlySpotted: 'mspotted', wandExperienced: 'mwandexp', generatedWithLevel: 'mgenmklev' };
const speeds = ['normal', 'slowed', 'fast'];
const transit = { bubbleMoving: 0x10, endgameFree: 0x20, endgameMigrating: 0x40, obliterate: 0x80, stillArriving: 0x100 };
const placementBits = { floor: 0, detached: 1, deleted: 2, migrating: 4, limbo: 12, following: 1 };
export function captureMonsterPlacement(m, following = false) {
    if (following) return 'following';
    const state = Number(m.mstate ?? 0);
    // f08 monst.h also retains MON_PARKED and TERRAIN_FALLOUT_MASK.
    check(!(state & ~0x700003ff), 'monster.mstate', 'unknown native monster state bits');
    return state & 2 ? 'deleted' : state & 4 ? (state & 8 ? 'limbo' : 'migrating')
        : state & 0x201 ? 'detached' : 'floor';
}
export function captureMonsterPosition(m, placement) {
    const position = [Number(m.mx ?? 0), Number(m.my ?? 0)];
    return placement === 'floor' || position.some(Boolean) ? position : null;
}
const I_SPECIAL = 0x20000000n;
const n = x => Number(x ?? 0), coord = ([x, y]) => ({ x, y }), xy = p => [p?.x ?? 0, p?.y ?? 0];
const from = (r, fields) => Object.fromEntries(Object.entries(fields).map(([wire, native]) => [native, r[wire]]));
const to = (r, fields) => Object.fromEntries(Object.entries(fields).map(([wire, native]) => [wire, n(r[native])]));
const longFrom = (r, fields) => Object.fromEntries(Object.entries(fields).map(([wire, native]) => [native, nativeInteger(r[wire], wire)]));
const longTo = (r, fields) => Object.fromEntries(Object.entries(fields).map(([wire, native]) => [wire, wireInteger(r[native], wire)]));
const petNumbers = { lastDropDistance: 'dropdist', apport: 'apport', abuse: 'abuse', revivals: 'revivals', maximumHpPenalty: 'mhpmax_penalty' };
const petTimes = { lastDropMove: 'droptime', lastWhistleMove: 'whistletime', hungryAtMove: 'hungrytime' };
const priestTimes = { lastIntoneMove: 'intone_time', lastEnterMove: 'enter_time', lastHostileMove: 'hostile_time', lastPeacefulMove: 'peaceful_time' };
const shopAmounts = { robbed: 'robbed', credit: 'credit', debit: 'debit', loan: 'loan' };
const alignment = (key, tables) => tables.lookup('alignment', key).cValue;
function alignmentKey(value, tables) {
    const row = tables.registry.enums.alignment.find(row => row.cValue === value);
    check(row, 'alignment', 'unknown native alignment'); return row.key;
}
function room(value, bias = 3) { return Number(value.slice(5)) + bias; }

export function projectAppearance(r, m, tables) {
    const kinds = ['self', 'map feature', 'object', 'monster'];
    m.m_ap_type = kinds.indexOf(r.kind) | (r.descriptionKnown ? 8 : 0);
    m.mappearance = r.kind === 'self' ? 0 : tables.index(r.kind === 'map feature' ? 'mapSymbol' : r.kind, r.value);
    let detail = -1;
    if (r.objectSpecies) detail = tables.index('monster', r.objectSpecies);
    if (r.fruit) detail = Number(r.fruit.slice(6));
    if (r.altarAlignment) detail = { unaligned: 0, chaotic: 1, neutral: 2, lawful: 4 }[r.altarAlignment];
    m.mcorpsenm = m.mextra.mcorpsenm = detail;
}
export function captureAppearance(m, tables) {
    const kind = ['self', 'map feature', 'object', 'monster'][n(m.m_ap_type) & 7];
    check(kind, 'monster.appearance', 'unknown native appearance');
    const value = kind === 'self' ? null : tables.key(kind === 'map feature' ? 'mapSymbol' : kind, m.mappearance);
    const r = { kind, value, descriptionKnown: !!(n(m.m_ap_type) & 8) };
    const detail = m.mcorpsenm ?? m.mextra?.mcorpsenm ?? -1;
    if (kind === 'object' && ['corpse', 'statue', 'figurine', 'egg', 'tin'].includes(value))
        r.objectSpecies = detail === -1 ? null : tables.key('monster', detail);
    if (kind === 'object' && value === 'slime mold') r.fruit = `fruit:${detail}`;
    if (kind === 'map feature' && tables.lookup('mapSymbol', value).cToken === 'S_altar') {
        r.altarAlignment = { 0: 'unaligned', 1: 'chaotic', 2: 'neutral', 4: 'lawful' }[detail];
        check(r.altarAlignment, 'monster.appearance', 'unknown altar alignment mask');
    }
    return r;
}

function projectExtra(r, m, tables) {
    const extra = r.extra, cookie = m.m_id;
    m.mextra = { mcorpsenm: -1 };
    m.mgivenname = m.mextra.mgivenname = nativeText(extra.givenName);
    if (extra.pet) {
        const p = extra.pet;
        m.edog = m.mextra.edog = { parentmid: cookie, ...from(p, petNumbers), ...longFrom(p, petTimes),
            ogoal: coord(p.previousGoal), killed_by_u: Number(p.heroTriedToKill) };
    }
    if (extra.minion) m.emin = m.mextra.emin = { parentmid: cookie,
        min_align: alignment(extra.minion.alignment, tables), renegade: extra.minion.renegade };
    if (extra.priest) {
        const p = extra.priest;
        m.epri = m.mextra.epri = { parentmid: cookie, shralign: alignment(p.shrineAlignment, tables),
            shroom: room(p.shrineRoom), shrpos: coord(p.shrinePosition), shrlevel: nativeLevel(p.shrineLevel, tables),
            cheapskate_count: p.cheapskateCount, ...longFrom(p, priestTimes) };
    }
    if (extra.shopkeeper) {
        const s = extra.shopkeeper, bill = s.bill.map(b => ({ bo_id: Number(b.objectId.slice(7)), useup: b.usedUp,
            price: nativeInteger(b.unitPrice, 'bill.price'), bquan: nativeInteger(b.usedQuantity, 'bill.quantity') }));
        check(bill.length <= 200, r.id, 'shop bill exceeds native capacity');
        const billct = bill.length;
        while (bill.length < 200) bill.push({ bo_id: 0, useup: false, price: 0, bquan: 0 });
        m.eshk = m.mextra.eshk = { parentmid: cookie, ...longFrom(s, shopAmounts),
            shoptype: tables.index('roomType', s.shopType), shoproom: room(s.shopRoom),
            following: s.following, surcharge: s.surcharge, dismiss_kops: s.dismissKops,
            shk: coord(s.homePosition), shd: coord(s.doorPosition), shoplevel: nativeLevel(s.shopLevel, tables),
            bill, billct, bill_p: s.occupancyRecheckPending ? -1000 : bill,
            break_seq: s.breakSequence, seq_peaceful: s.sequenceWasPeaceful, visitct: s.visitCount,
            customer: nativeText(s.customerName), shknam: nativeText(s.shopkeeperName) };
    }
    if (extra.bones) {
        const b = extra.bones;
        m.mextra.ebones = { parentmid: cookie, role: tables.index('role', b.role), race: tables.index('race', b.race),
            oldalign: { type: alignment(b.oldAlignment.type, tables), record: b.oldAlignment.record, abuse: b.oldAlignment.abuse },
            deathlevel: b.experienceLevelAtDeath, luck: b.luck, mnum: tables.index('monster', b.species),
            female: Number(b.female), demigod: Number(b.demigod), crowned: Number(b.crowned) };
    }
    if (extra.vaultGuard) {
        const g = extra.vaultGuard;
        check(g.constructedLength <= 101, r.id, 'guard corridor exceeds native FCSIZ');
        m.mextra.egd = { parentmid: cookie, fcbeg: g.restoreCursor, fcend: g.constructedLength,
            vroom: room(g.vaultRoom, 0), gdx: g.goal[0], gdy: g.goal[1],
            ogx: g.previousPosition[0], ogy: g.previousPosition[1], gdlevel: nativeLevel(g.homeLevel, tables),
            warncnt: g.warningCount, dropgoldcnt: g.dropGoldDemandCount, gddone: g.released,
            witness: nativeInteger(g.witnessFlags, 'guard.witness'),
            fakecorr: g.fakeCorridor.map(f => {
                const { typ, flags } = projectTerrainFlags(f.state, tables);
                return { fx: f.position[0], fy: f.position[1], ftyp: typ, flags, doormask: flags };
            }) };
    }
}
function captureExtra(m, tables) {
    const id = `monster:${m.m_id}`, e = m.mextra || {};
    const out = { givenName: wireText(m.mgivenname ?? e.mgivenname, `${id}.givenName`),
        pet: null, minion: null, priest: null, shopkeeper: null, bones: null, vaultGuard: null };
    const pet = m.edog || e.edog, minion = m.emin || e.emin, priest = m.epri || e.epri, shop = m.eshk || e.eshk;
    if (pet) out.pet = { parentMonster: id, ...to(pet, petNumbers), ...longTo(pet, petTimes),
        previousGoal: xy(pet.ogoal), heroTriedToKill: !!pet.killed_by_u };
    if (minion) out.minion = { parentMonster: id, alignment: alignmentKey(n(minion.min_align), tables), renegade: !!minion.renegade };
    if (priest) out.priest = { parentMonster: id, shrineAlignment: alignmentKey(n(priest.shralign), tables),
        shrineRoom: `room:${priest.shroom - 3}`, shrinePosition: xy(priest.shrpos),
        shrineLevel: wireLevel(priest.shrlevel, tables), cheapskateCount: n(priest.cheapskate_count), ...longTo(priest, priestTimes) };
    if (shop) {
        check(shop.bill_p === -1000 || shop.bill_p == null || shop.bill_p === shop.bill, id, 'shop active bill alias is invalid');
        out.shopkeeper = { parentMonster: id, ...longTo(shop, shopAmounts),
            shopType: tables.key('roomType', shop.shoptype), shopRoom: `room:${shop.shoproom - 3}`,
            following: !!shop.following, surcharge: !!shop.surcharge, dismissKops: !!shop.dismiss_kops,
            homePosition: xy(shop.shk), doorPosition: xy(shop.shd), shopLevel: wireLevel(shop.shoplevel, tables),
            bill: (shop.bill || []).slice(0, n(shop.billct)).map(b => ({ objectId: `object:${b.bo_id}`, usedUp: !!b.useup,
                unitPrice: wireInteger(b.price, 'bill.price'), usedQuantity: wireInteger(b.bquan, 'bill.quantity') })),
            occupancyRecheckPending: shop.bill_p === -1000, breakSequence: n(shop.break_seq),
            sequenceWasPeaceful: !!shop.seq_peaceful, visitCount: n(shop.visitct),
            customerName: wireText(shop.customer ?? '', `${id}.customerName`), shopkeeperName: wireText(shop.shknam ?? '', `${id}.shopkeeperName`) };
    }
    if (e.ebones) {
        const b = e.ebones;
        out.bones = { parentMonster: id, role: tables.key('role', b.role), race: tables.key('race', b.race),
            oldAlignment: { type: alignmentKey(n(b.oldalign?.type), tables), record: n(b.oldalign?.record), abuse: n(b.oldalign?.abuse) },
            experienceLevelAtDeath: n(b.deathlevel), luck: n(b.luck), species: tables.key('monster', b.mnum),
            female: !!b.female, demigod: !!b.demigod, crowned: !!b.crowned };
    }
    if (e.egd) {
        const g = e.egd;
        out.vaultGuard = { parentMonster: id, restoreCursor: g.fcbeg, constructedLength: g.fcend,
            vaultRoom: `room:${g.vroom}`, goal: [g.gdx, g.gdy], previousPosition: [g.ogx, g.ogy],
            homeLevel: wireLevel(g.gdlevel, tables), warningCount: g.warncnt, dropGoldDemandCount: g.dropgoldcnt,
            released: !!g.gddone, witnessFlags: wireInteger(g.witness, 'guard.witness'),
            fakeCorridor: g.fakecorr.slice(0, g.fcend).map(f => ({ position: [f.fx, f.fy],
                state: captureTerrainFlags({ typ: f.ftyp, flags: f.flags }, tables, true) })) };
    }
    return out;
}

/** Populates an already allocated monster, including its true native template
 * pointer. No makemon, equipment reassessment, clock catch-up or RNG. */
export function projectMonsterBody(r, entities, tables, instance = entities.monsters.get(r.id)) {
    const m = instance;
    check(m && m.m_id === Number(r.id.slice(8)), r.id, 'native monster was not allocated');
    const mnum = tables.index('monster', r.species);
    check(tables.mons[mnum], r.id, 'native monster template is absent');
    Object.assign(m, from(r, numbers), longFrom(r, longs), {
        mnum, data: tables.mons[mnum], cham: r.originalShapechangerSpecies === null ? -1 : tables.index('monster', r.originalShapechangerSpecies),
        mspeed: speeds.indexOf(r.speed), permspeed: speeds.indexOf(r.intrinsicSpeed),
        mstrategy: nativeInteger(r.strategy, `${r.id}.strategy`), mgoal: coord(r.goal),
        misc_worn_check: nativeInteger(BigInt(r.wornMask) | (r.gearRecheckPending ? I_SPECIAL : 0n), `${r.id}.wornMask`),
        weapon_check: tables.index('weaponCheck', r.weaponPreference),
        migflags: r.speciesLeftovers ? 8192 : 0, extensions: structuredClone(r.extensions) });
    for (const [wire, native] of Object.entries(statuses)) m[native] = Number(r.statuses[wire]);
    m.mstate = placementBits[r.placement];
    for (const [key, bit] of Object.entries(transit)) if (r.transitState[key]) m.mstate |= bit;
    if (r.unmodeledState.mstate !== undefined) m.mstate = r.unmodeledState.mstate;
    if (r.placement === 'migrating' || r.placement === 'limbo') {
        const to = nativeLevel(r.destinationLevel, tables), from = nativeLevel(r.originLevel, tables);
        m.mux = to.dnum; m.muy = to.dlevel;
        m.mtrack = [{ x: tables.index('migrationArrival', r.arrivalMode),
            y: (r.arrivingFromDeeperLevel ? 1 : 0) | (r.originWasWizardTower ? 2 : 0) },
        coord(r.preferredPosition), { x: from.dnum, y: from.dlevel }, { x: 0, y: 0 }];
    } else {
        [m.mux, m.muy] = r.believedHeroPosition;
        m.mtrack = r.track.map(coord);
    }
    m.wormno = r.wormState.kind === 'none' ? 0 : r.wormState.kind === 'level worm'
        ? Number(r.wormState.wormId.slice(5)) : r.wormState.segmentCount;
    projectExtra(r, m, tables); projectAppearance(r.appearance, m, tables);
    return m;
}

/** Placement comes from current chain ownership and mstate, never old input.
 * The separate ownership capture supplies coordinates, inventory and wielded. */
export function captureMonsterBody(m, placement, tables) {
    const id = `monster:${m.m_id}`, pending = placement === 'migrating' || placement === 'limbo';
    check(speeds[n(m.mspeed)] && speeds[n(m.permspeed)], id, 'unknown native monster speed');
    const state = n(m.mstate), typed = placementBits[placement]
        | Object.values(transit).reduce((bits, bit) => bits | (state & bit), 0);
    const worn = BigInt(n(m.misc_worn_check)), raw = {};
    if (state !== typed) raw.mstate = state;
    // JS bitwise operations sign-extend the 32-bit STRAT_APPEARMSG word.
    const strategy = n(m.mstrategy) < 0 ? n(m.mstrategy) >>> 0 : n(m.mstrategy);
    const out = { id, species: tables.key('monster', m.mnum),
        originalShapechangerSpecies: (m.cham ?? -1) === -1 ? null : tables.key('monster', m.cham),
        believedHeroPosition: pending ? [0, 0] : [n(m.mux), n(m.muy)],
        track: pending ? [] : Array.from({ length: 4 }, (_, i) => xy(m.mtrack?.[i])), goal: xy(m.mgoal),
        ...to(m, numbers), ...longTo(m, longs), speed: speeds[n(m.mspeed)], intrinsicSpeed: speeds[n(m.permspeed)],
        strategy: wireInteger(strategy, `${id}.strategy`),
        transitState: Object.fromEntries(Object.entries(transit).map(([key, bit]) => [key, !!(state & bit)])),
        speciesLeftovers: !!(n(m.migflags) & 8192),
        statuses: Object.fromEntries(Object.entries(statuses).map(([wire, native]) => [wire, !!m[native]])),
        appearance: captureAppearance(m, tables), wornMask: String(worn & ~I_SPECIAL), gearRecheckPending: !!(worn & I_SPECIAL),
        weaponPreference: tables.key('weaponCheck', n(m.weapon_check)),
        wormState: !m.wormno ? { kind: 'none' } : placement === 'floor'
            ? { kind: 'level worm', wormId: `worm:${m.wormno}` } : { kind: 'detached segments', segmentCount: m.wormno },
        extra: captureExtra(m, tables), extensions: structuredClone(m.extensions || {}), unmodeledState: raw };
    if (pending) {
        out.destinationLevel = wireLevel({ dnum: m.mux, dlevel: m.muy }, tables);
        out.arrivalMode = tables.key('migrationArrival', m.mtrack[0].x);
        out.preferredPosition = xy(m.mtrack[1]);
        out.originLevel = wireLevel({ dnum: m.mtrack[2].x, dlevel: m.mtrack[2].y }, tables, true);
        out.arrivingFromDeeperLevel = !!(m.mtrack[0].y & 1); out.originWasWizardTower = !!(m.mtrack[0].y & 2);
    }
    return out;
}
