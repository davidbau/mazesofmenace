// phase2/state/FIELDS.md:824-1012, include/you.h:356-507.
// Pure native hero fields. This slice does not install a game, properties,
// disguise/glyph state, or the independently owned equipment objects.
import { LivesnapError } from './livesnap.js';
import { projectAppearance, captureAppearance } from './livesnap_monster.js';
import { projectRememberedGlyph, captureRememberedGlyph, captureGlyphNumber } from './livesnap_glyph.js';
import { installHeroProperties, captureHeroProperties } from './livesnap_properties.js';

const attributes = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma'];
const components = { current: 'acurr', maximum: 'amax', bonus: 'abon',
    exercise: 'aexe', temporary: 'atemp', temporaryTimeout: 'atime' };
const experience = { currentLevel: 'ulevel', highestRecoverableLevel: 'ulevelmax',
    highestLevelEver: 'ulevelpeak' };
const health = { current: 'uhp', maximum: 'uhpmax', peakMaximum: 'uhppeak' };
const energy = { current: 'uen', maximum: 'uenmax', peakMaximum: 'uenpeak' };
const vision = { night: 'nv_range', xray: 'xray_range', unblindTelepathy: 'unblind_telepat_range' };
const combat = { toHit: 'uhitinc', damage: 'udaminc', armorClass: 'uac',
    spellProtection: 'uspellprot', spellProtectionRemaining: 'usptime', spellProtectionInterval: 'uspmtime' };
const prayer = { godAnger: 'ugangr', artifactGifts: 'ugifts', blessing: 'ublessed',
    blessingCooldown: 'ublesscnt', invulnerable: 'uinvulnerable', demigodTurns: 'udg_cnt' };
const rooms = { currentRooms: 'urooms', previousRooms: 'urooms0', enteredRooms: 'uentered',
    currentShops: 'ushops', previousShops: 'ushops0', enteredShops: 'ushops_entered', leftShops: 'ushops_left' };
const conduct = { animalFood: 'unvegetarian', animalProduct: 'unvegan', food: 'food',
    gnostic: 'gnostic', weaponHits: 'weaphit', kills: 'killer', literate: 'literate',
    objectPolymorphs: 'polypiles', selfPolymorphs: 'polyselfs', wishes: 'wishes',
    artifactWishes: 'wisharti', historicElbereth: 'hf_reserved1', sokobanCheats: 'sokocheat',
    petsObtained: 'pets', reserved1: 'reserved1', reserved2: 'reserved2', reserved3: 'reserved3', reserved4: 'reserved4' };
const roleplay = { blind: 'blind', nudist: 'nudist', deaf: 'deaf', pauper: 'pauper',
    rerollEnabled: 'reroll', bonesFilesLoaded: 'numbones', rerollsUsed: 'numrerolls' };
const events = { minorOracle: 'minor_oracle', majorOracle: 'major_oracle', readTribute: 'read_tribute',
    questCalled: 'qcalled', questExpelled: 'qexpelled', questCompleted: 'qcompleted',
    castleTuneKnowledge: 'uheard_tune', openedCastleDrawbridge: 'uopened_dbridge', invoked: 'invoked',
    enteredGehennom: 'gehennom_entered', handOfElbereth: 'uhand_of_elbereth', demigod: 'udemigod',
    vibratingSquare: 'uvibrated', ascended: 'ascended', amuletWish: 'amulet_wish' };
const possessions = { amulet: 'amulet', bell: 'bell', book: 'book', candelabrum: 'menorah', questArtifact: 'questart' };
const scalarFields = { moved: 'umoved', corridorTurnBias: 'last_str_turn', movementPoints: 'umovement',
    mortality: 'umortality', vaultTurns: 'uinvault', confuseMonsterCharges: 'umconf',
    creamBlindnessTurns: 'ucreamed', inWater: 'uinwater', canSenseUnsafeFood: 'uedibility',
    buried: 'uburied', undetected: 'uundetected' };
const longFields = { moneyAtStart: 'umoney0', sleepStartMove: 'usleep', lastCleansedMove: 'ucleansed' };
const hungerNames = ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted', 'starved'];
const trapNames = ['none', 'bear trap', 'pit', 'web', 'lava', 'embedded in floor', 'buried ball'];
// include/you.h:340 utotypes: these flags are independent, not an ordinal enum.
const arrivalBits = { ordinary: 0, stairs: 1, falling: 2, portal: 4 };
const equipment = { primaryWeapon: 'uwep', secondaryWeapon: 'uswapwep', quiver: 'uquiver',
    armor: 'uarm', cloak: 'uarmc', helmet: 'uarmh', shield: 'uarms', gloves: 'uarmg',
    boots: 'uarmf', shirt: 'uarmu', amulet: 'uamul', leftRing: 'uleft', rightRing: 'uright',
    facewear: 'ublindf', skin: 'uskin' };

function check(ok, path, reason) {
    if (!ok) throw new LivesnapError(path, reason);
}
function number64(value, path) {
    const integer = BigInt(value), number = Number(integer);
    check(Number.isSafeInteger(number) && BigInt(number) === integer, path,
          'native Number owner cannot represent this int64 exactly');
    return number;
}
function decimal(value, path) {
    // src/u_init.c:954 zeroes struct you. JS creates many zero fields lazily.
    if (value === undefined) value = 0;
    check(Number.isSafeInteger(value), path, 'native integer is absent or inexact');
    return String(value);
}
function toNative(source, map) {
    return Object.fromEntries(Object.entries(map).map(([wire, native]) => [native, source[wire]]));
}
function fromNative(source, map, booleans = []) {
    return Object.fromEntries(Object.entries(map).map(([wire, native]) =>
        [wire, booleans.includes(wire) ? !!source?.[native] : (source?.[native] ?? 0)]));
}
function index(registry, kind, key) {
    const entry = registry.enums[kind].find(row => row.key === key);
    check(entry && Number.isInteger(entry.cIndex), `${kind}.${key}`, 'native type index is not registered');
    return entry.cIndex;
}
function key(registry, kind, value) {
    const entry = registry.enums[kind].find(row => row.cIndex === value);
    check(entry, `${kind}.${value}`, 'unknown native type index');
    return entry.key;
}
function alignment(registry, value) {
    const entry = registry.enums.alignment.find(row => row.key === value);
    check(entry, 'alignment', 'unknown alignment'); return entry.cValue;
}
function alignmentKey(registry, value) {
    const entry = registry.enums.alignment.find(row => row.cValue === value);
    check(entry, 'alignment', 'unknown native alignment'); return entry.key;
}
function species(registry, value) { return value === null ? -1 : index(registry, 'monster', value); }
function speciesKey(registry, value) { return value === -1 ? null : key(registry, 'monster', value); }
function roomString(ids) {
    return ids.map(id => {
        const match = /^room:([0-9]+)$/.exec(id), slot = match && Number(match[1]);
        check(match && Number.isInteger(slot) && slot <= 252, 'hero.rooms', 'invalid room slot');
        return String.fromCharCode(slot + 3); // ROOMOFFSET, includes historical slots
    }).join('');
}
function roomIds(text) {
    return Array.from((text ?? '').split('\0', 1)[0], ch => {
        check(ch.charCodeAt(0) >= 3, 'hero.rooms', 'invalid native room slot');
        return `room:${ch.charCodeAt(0) - 3}`;
    });
}

// src/dungeon.c:1376 ledger_no(). The dungeon projector supplies the actual
// native dnum order; it cannot be inferred from sorted JSON member names.
function address(id, dungeons) {
    const match = /^level:([1-9][0-9]*)$/.exec(id), ledger = match && Number(match[1]);
    const dnum = dungeons.findIndex(d => ledger > d.ledger_start
        && ledger <= d.ledger_start + d.num_dunlevs);
    check(match && dnum >= 0, 'hero.level', 'level has no native dungeon address');
    return { dnum, dlevel: ledger - dungeons[dnum].ledger_start };
}
function levelId(lev, dungeons) {
    const dungeon = dungeons[lev.dnum];
    check(dungeon && lev.dlevel > 0 && lev.dlevel <= dungeon.num_dunlevs,
          'hero.level', 'invalid native dungeon address');
    return `level:${dungeon.ledger_start + lev.dlevel}`;
}

/** Native scalar slice, without touching a live root. `dungeons` and `mons`
 * are already reconstructed native tables, not constructors or callbacks.
 * Properties, appearance and punishment glyphs remain separate owner slices. */
export function projectHeroScalars(state, registry, { dungeons, mons }) {
    const h = state.global.hero;
    const u = { ...toNative(h, scalarFields), ...toNative(h.experience, experience),
        ...toNative(h.health, health), ...toNative(h.energy, energy),
        ...toNative(h.visionRanges, vision), ...toNative(h.combatBonuses, combat),
        ...toNative(h.prayer, prayer) };
    [u.ux, u.uy] = h.position; [u.ux0, u.uy0] = h.previousPosition;
    [u.dx, u.dy, u.dz] = [h.direction.dx, h.direction.dy, h.direction.dz];
    [u.tx, u.ty] = h.travelTarget || [0, 0];
    u.uz = address(h.level, dungeons); u.uz0 = address(h.previousLevel, dungeons);
    u.utolev = h.destinationLevel ? address(h.destinationLevel, dungeons) : { ...u.uz };
    u.ucamefrom = h.cameFromLevel ? address(h.cameFromLevel, dungeons) : { dnum: 0, dlevel: 0 };
    u.utotype = arrivalBits[h.destinationType.mechanism]
        | (h.destinationType.removePortal ? 0x10 : 0) | (h.destinationType.deferred ? 0x20 : 0);
    u.uexp = number64(h.experience.experiencePoints, 'hero.experience.experiencePoints');
    u.urexp = number64(h.experience.scoreExperience, 'hero.experience.scoreExperience');
    u.uhpinc = h.experience.levelHpGains.slice(); u.ueninc = h.experience.levelEnergyGains.slice();
    for (const [wire, native] of Object.entries(longFields)) u[native] = number64(h[wire], `hero.${wire}`);
    for (const [wire, native] of Object.entries(components))
        u[native] = { a: attributes.map(attr => h.attributes[attr][wire]) };
    u.ualign = { type: alignment(registry, h.alignment.type),
        record: h.alignment.record, abuse: h.alignment.abuse };
    u.ualignbase = [alignment(registry, h.alignment.baseCurrent), alignment(registry, h.alignment.baseOriginal)];
    u.uluck = h.luck.base; u.moreluck = h.luck.carriedBonus;
    u.uhunger = h.hunger.nutrition; u.uhs = hungerNames.indexOf(h.hunger.category);
    for (const [wire, native] of Object.entries(rooms)) u[native] = roomString(h.rooms[wire]);
    u.utrap = h.trap.remainingTurns; u.utraptype = trapNames.indexOf(h.trap.kind);
    u.uswallow = h.swallowing.active; u.uswldtim = h.swallowing.swallowedTurns;
    u.ugallop = h.riding.gallopTurns;
    u.urideturns = number64(h.riding.totalRidingTurns, 'hero.riding.totalRidingTurns');
    u.usick_type = (h.sicknessKinds.includes('food poisoning') ? 1 : 0)
        | (h.sicknessKinds.includes('illness') ? 2 : 0);
    u.ulycn = species(registry, h.lycanthropeSpecies); u.ugrave_arise = species(registry, h.graveAriseSpecies);
    u.uhandedness = h.handedness === 'left-handed' ? 1 : 0;
    u.uconduct = toNative(h.conduct, conduct); u.uroleplay = toNative(h.roleplay, roleplay);
    u.uevent = toNative(h.events, events); u.uhave = toNative(h.possessions, possessions);
    const p = h.polymorph;
    u.umonster = index(registry, 'monster', p.baseSpecies);
    u.umonnum = index(registry, 'monster', p.currentSpecies);
    u.mcham = species(registry, p.chameleonBaseSpecies);
    u.mh = p.currentHp; u.mhmax = p.maximumHp; u.mtimedone = p.remainingTurns;
    u.macurr = { a: attributes.map(attr => p.savedHumanCurrentAttributes[attr]) };
    u.mamax = { a: attributes.map(attr => p.savedHumanMaximumAttributes[attr]) };
    u.mfemale = p.savedHumanGender === 'female';
    check(mons[u.umonnum], 'hero.polymorph.currentSpecies', 'native monster template is absent');
    const youmonst = { m_id: 1, mnum: u.umonnum, data: mons[u.umonnum], cham: u.mcham };
    u.weapon_slots = h.skills.slots; u.skills_advanced = h.skills.advances; u.twoweap = h.skills.twoWeaponing;
    check(h.skills.advancementHistory.length === u.skills_advanced, 'hero.skills', 'advancement count mismatch');
    u.skill_record = h.skills.advancementHistory.map(skill => index(registry, 'skill', skill));
    u.weapon_skills = [];
    for (const entry of registry.enums.skill) {
        const value = h.skills.skills[entry.key];
        u.weapon_skills[entry.cIndex] = { skill: value.current, max: value.maximum, advance: value.advance };
    }
    u.uachieved = h.achievements.map(ach => {
        const id = index(registry, 'achievement', ach.achievement), rank = id >= 23 && id <= 30;
        check(rank ? ach.gender === 'male' || ach.gender === 'female' : ach.gender === null,
              'hero.achievements', 'achievement gender does not match its kind');
        return rank && ach.gender === 'female' ? -id : id;
    });
    const spl_book = h.spells.map(sp => ({ sp_id: index(registry, 'object', sp.spell),
        sp_lev: sp.level, sp_know: sp.knowledge }));
    // src/u_init.c:1010, js/allmain.js:376: birthday belongs to the root.
    const ubirthday = Date.parse(state.global.time.birthDatetime) / 1000;
    check(Number.isSafeInteger(ubirthday), 'time.birthDatetime', 'invalid saved birth instant');
    return { u, youmonst, spl_book, ubirthday };
}

/** Capture only this slice from native fields. No imported wire records are
 * retained or consulted. Other owners supply the remaining hero fields. */
export function captureHeroScalars(root, registry, dungeons, travelActive) {
    const u = root.u;
    const h = { ...fromNative(u, scalarFields, ['moved', 'inWater', 'canSenseUnsafeFood', 'buried', 'undetected']),
        position: [u.ux, u.uy], previousPosition: [u.ux0, u.uy0],
        direction: { dx: u.dx, dy: u.dy, dz: u.dz },
        travelTarget: travelActive ? [u.tx, u.ty] : null,
        level: levelId(u.uz, dungeons), previousLevel: levelId(u.uz0, dungeons),
        destinationLevel: u.utotype ? levelId(u.utolev, dungeons) : null,
        cameFromLevel: u.ucamefrom?.dlevel ? levelId(u.ucamefrom, dungeons) : null,
        experience: { ...fromNative(u, experience), experiencePoints: decimal(u.uexp, 'u.uexp'),
            scoreExperience: decimal(u.urexp, 'u.urexp'),
            levelHpGains: Array.from({ length: 30 }, (_, i) => u.uhpinc?.[i] ?? 0),
            levelEnergyGains: Array.from({ length: 30 }, (_, i) => u.ueninc?.[i] ?? 0) },
        health: fromNative(u, health), energy: fromNative(u, energy), visionRanges: fromNative(u, vision),
        combatBonuses: fromNative(u, combat), prayer: fromNative(u, prayer, ['invulnerable']),
        alignment: { type: alignmentKey(registry, u.ualign.type), record: u.ualign.record,
            abuse: u.ualign.abuse, baseCurrent: alignmentKey(registry, u.ualignbase[0]),
            baseOriginal: alignmentKey(registry, u.ualignbase[1]) },
        luck: { base: u.uluck, carriedBonus: u.moreluck },
        hunger: { nutrition: u.uhunger, category: hungerNames[u.uhs] },
        trap: { kind: u.utrap ? trapNames[u.utraptype] : 'none', remainingTurns: u.utrap ?? 0 },
        swallowing: { active: !!u.uswallow, swallowedTurns: u.uswldtim ?? 0 },
        riding: { gallopTurns: u.ugallop ?? 0, totalRidingTurns: decimal(u.urideturns, 'u.urideturns') },
        sicknessKinds: ['food poisoning', 'illness'].filter((_, i) => u.usick_type & (1 << i)),
        lycanthropeSpecies: speciesKey(registry, u.ulycn),
        // u_init.c:989 explicitly sets NON_PM, and end.js reads absent as NON_PM.
        graveAriseSpecies: speciesKey(registry, u.ugrave_arise ?? -1),
        handedness: u.uhandedness ? 'left-handed' : 'right-handed',
        conduct: fromNative(u.uconduct, conduct),
        roleplay: fromNative(u.uroleplay, roleplay, ['blind', 'nudist', 'deaf', 'pauper', 'rerollEnabled']),
        events: fromNative(u.uevent, events, Object.keys(events).filter(k =>
            k !== 'castleTuneKnowledge' && k !== 'handOfElbereth')),
        possessions: fromNative(u.uhave, possessions, Object.keys(possessions)) };
    const mechanism = Object.entries(arrivalBits).find(([, bits]) => bits === (u.utotype & 7));
    check(mechanism && !(u.utotype & ~0x37), 'u.utotype', 'unknown native transition bits');
    h.destinationType = { mechanism: mechanism[0], removePortal: !!(u.utotype & 0x10), deferred: !!(u.utotype & 0x20) };
    for (const [wire, native] of Object.entries(longFields)) h[wire] = decimal(u[native], `u.${native}`);
    h.attributes = Object.fromEntries(attributes.map((attr, i) => [attr,
        Object.fromEntries(Object.entries(components).map(([wire, native]) => [wire, u[native]?.a[i] ?? 0]))]));
    h.rooms = Object.fromEntries(Object.entries(rooms).map(([wire, native]) => [wire, roomIds(u[native])]));
    h.polymorph = { baseSpecies: key(registry, 'monster', u.umonster), currentSpecies: key(registry, 'monster', u.umonnum),
        // polyself.c:52-65: u.mcham is a save shadow; the monster owns live cham.
        chameleonBaseSpecies: speciesKey(registry, root.youmonst.cham),
        currentHp: u.mh ?? 0, maximumHp: u.mhmax ?? 0,
        remainingTurns: u.mtimedone ?? 0, savedHumanGender: u.mfemale ? 'female' : 'male',
        savedHumanCurrentAttributes: Object.fromEntries(attributes.map((a, i) => [a, u.macurr?.a[i] ?? 0])),
        savedHumanMaximumAttributes: Object.fromEntries(attributes.map((a, i) => [a, u.mamax?.a[i] ?? 0])) };
    h.skills = { slots: u.weapon_slots ?? 0, advances: u.skills_advanced ?? 0, twoWeaponing: !!u.twoweap,
        advancementHistory: (u.skill_record ?? []).slice(0, u.skills_advanced ?? 0).map(i => key(registry, 'skill', i)),
        skills: Object.fromEntries(registry.enums.skill.map(entry => {
            const value = u.weapon_skills[entry.cIndex];
            return [entry.key, { current: value.skill, maximum: value.max, advance: value.advance }];
        })) };
    h.achievements = (u.uachieved ?? []).map(id => ({ achievement: key(registry, 'achievement', Math.abs(id)),
        gender: Math.abs(id) >= 23 && Math.abs(id) <= 30 ? (id < 0 ? 'female' : 'male') : null }));
    h.spells = [];
    // src/spell.c spellid()/num_spells(): the first NO_SPELL ends the list.
    for (let i = 0; i < 52 && root.spl_book?.[i]?.sp_id; i++) {
        const sp = root.spl_book[i];
        h.spells.push({ spell: key(registry, 'object', sp.sp_id), level: sp.sp_lev, knowledge: sp.sp_know });
    }
    check(Number.isSafeInteger(root.ubirthday), 'ubirthday', 'missing or inexact native birthday');
    const birthDatetime = new Date(root.ubirthday * 1000).toISOString().replace('.000Z', 'Z');
    return { hero: h, birthDatetime };
}

/** Link already allocated native objects/monsters. This does not generate them,
 * change worn masks, place objects, reequip the hero, or recompute properties. */
export function projectHeroLinks(state, nativeObjects, nativeMonsters) {
    const h = state.global.hero, u = {};
    const resolve = (ref, kind) => {
        if (ref === null) return null;
        const node = state.entities.resolve(ref, 'global', kind);
        const table = kind === 'objects' ? nativeObjects : nativeMonsters;
        const object = table.get(node.id);
        const id = kind === 'objects' ? object?.o_id : object?.m_id;
        check(object && `${kind === 'objects' ? 'object' : 'monster'}:${id}` === node.id,
              node.id, 'native entity missing or identity mismatch');
        return object;
    };
    const invent = h.inventory.map(id => resolve({ $ref: `#/entities/objects/${id}` }, 'objects'));
    for (const [wire, native] of Object.entries(equipment)) u[native] = resolve(h.equipment[wire], 'objects');
    u.ustuck = resolve(h.swallowing.stuckTo, 'monsters'); u.usteed = resolve(h.riding.steed, 'monsters');
    u.uball = resolve(h.punishment.ball, 'objects'); u.uchain = resolve(h.punishment.chain, 'objects');
    // gu.ubashmsg has no current JS gameplay consumer; preserve the actual C fact.
    return { u, invent, ubashmsg: h.equipment.showBashingReminder };
}

/** The entity capture pass supplies current ownership in `parts` (ID -> part
 * ID). It must rebuild that map after transfers; this never consults an old
 * imported record. Maps contain the exact native instances, not ID copies. */
export function captureHeroLinks(root, nativeObjects, nativeMonsters, parts) {
    const ref = (entity, kind) => {
        if (entity == null) return null;
        const id = kind === 'objects' ? `object:${entity.o_id}` : `monster:${entity.m_id}`;
        const table = kind === 'objects' ? nativeObjects : nativeMonsters;
        check(table.get(id) === entity, id, 'native identity is not in the entity capture map');
        const part = parts.get(id);
        check(part === 'global' || /^level:[1-9][0-9]*$/.test(part), id, 'native owner part is absent');
        return { $ref: `${part === 'global' ? '' : part}#/entities/${kind}/${id}` };
    };
    const u = root.u;
    const inventory = root.invent.map(object => {
        const value = ref(object, 'objects');
        check(parts.get(`object:${object.o_id}`) === 'global', 'hero.inventory', 'non-global inventory object');
        return value.$ref.split('/').at(-1);
    });
    return {
        inventory,
        equipment: { ...Object.fromEntries(Object.entries(equipment).map(([wire, native]) =>
            [wire, ref(u[native], 'objects')])), showBashingReminder: !!root.ubashmsg },
        swallowing: { stuckTo: ref(u.ustuck, 'monsters') },
        riding: { steed: ref(u.usteed, 'monsters') },
        punishment: { ball: ref(u.uball, 'objects'), chain: ref(u.uchain, 'objects') },
    };
}

const punishmentOrders = [[], ['ball', 'chain'], ['chain', 'ball']];

function heroRegistry(tables) {
    return { ...tables.registry, enums: { ...tables.registry.enums,
        object: [...tables.entries('object')], monster: [...tables.entries('monster')] } };
}

export function heroFreeObjects(root) {
    return [root.u.uball, root.u.uchain].filter(object => object && object.where === 0);
}

// C zeroes struct you; an unset JS field therefore means glyph 0, not -1.
// The live ball owner stores a cached cell after punishment starts.
export function capturePunishmentGlyph(value, tables, wallSet) {
    return typeof value === 'object' && value !== null
        ? captureRememberedGlyph(value, tables, wallSet) : captureGlyphNumber(value ?? 0, tables);
}

function punishmentTogether(u) {
    return u.uball?.where === 1 && u.uchain?.where === 1
        && u.uball.ox === u.uchain.ox && u.uball.oy === u.uchain.oy;
}

// FIELDS 5: join the independently owned hero fields after entity allocation.
// Do not call setworn, set_uasmon or placebc: those recompute saved state.
export function projectHeroState(state, tables, symbols, entities) {
    const root = projectHeroScalars(state, heroRegistry(tables), tables);
    const links = projectHeroLinks(state, entities.objects, entities.monsters);
    Object.assign(root.u, links.u);
    root.invent = links.invent; root.ubashmsg = links.ubashmsg;
    const h = state.global.hero, p = h.punishment;
    installHeroProperties(root.u, h.properties, tables.registry);
    root.youmonst.mextra = { mcorpsenm: -1 };
    projectAppearance(h.polymorph.appearance, root.youmonst, tables);
    const order = punishmentOrders.findIndex(value => JSON.stringify(value) === JSON.stringify(p.displayOrder));
    check(order >= 0, 'hero.punishment.displayOrder', 'invalid ball and chain order');
    check(!order || punishmentTogether(root.u), 'hero.punishment.displayOrder', 'ordered pieces do not share a floor square');
    Object.assign(root.u, { bc_felt: p.feltMask, bc_order: order,
        bglyph: projectRememberedGlyph(p.ballUnderlyingGlyph, tables, symbols),
        cglyph: projectRememberedGlyph(p.chainUnderlyingGlyph, tables, symbols) });
    root.u.extensions = structuredClone(h.extensions);
    return root;
}

export function captureHeroState(root, tables, entities, wallSet, travelActive) {
    const { hero } = captureHeroScalars(root, heroRegistry(tables), tables.dungeons, travelActive);
    const links = captureHeroLinks(root, entities.objects, entities.monsters, entities.parts);
    for (const field of ['swallowing', 'riding', 'punishment'])
        links[field] = { ...hero[field], ...links[field] };
    Object.assign(hero, links);
    hero.properties = captureHeroProperties(root.u, tables.registry);
    hero.polymorph.appearance = captureAppearance(root.youmonst, tables);
    // FIELDS 5: no pile order exists for absent, carried or loose pieces.
    // unpunish leaves the old C integer behind, but it has no live meaning.
    const order = punishmentTogether(root.u) ? root.u.bc_order ?? 0 : 0;
    check(punishmentOrders[order], 'hero.punishment.displayOrder', 'unknown native ball and chain order');
    // C zeroes struct you. Unset JS under-glyph fields therefore mean glyph 0,
    // not NO_GLYPH. Both memories survive unpunish even without object refs.
    Object.assign(hero.punishment, { feltMask: root.u.bc_felt ?? 0,
        displayOrder: [...punishmentOrders[order]],
        ballUnderlyingGlyph: capturePunishmentGlyph(root.u.bglyph, tables, wallSet),
        chainUnderlyingGlyph: capturePunishmentGlyph(root.u.cglyph, tables, wallSet) });
    hero.extensions = structuredClone(root.u.extensions || {});
    return hero;
}
