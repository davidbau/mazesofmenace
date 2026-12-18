// Hero attributes, properties, polymorph, equipment and conduct.
import {
    bitFlags, setBitKeys, bool, choice, coord, countedList, decode, encode, fields, fieldsWithCodec, firstSetBitName,
    flag, int, int64, levelId, mapEntries, monsterKey, monsterRef, objChain, objectKey, objectRef,
    orderedSet, record, recordWithCodec, roomString, same, species, vocabulary,
} from './livesnap_codecs.js';
import { glyph as rememberedGlyph } from './livesnap_map_levels.js';
import { appearance } from './livesnap_monsters.js';
import * as NH from './const.js';
import { MAXSPELL } from './spell.js';

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** Base/bonus/temporary/parked arrays use status order; exercise uses C order. */
// Display index -> C exercise index (this permutation is its own inverse).
const EXERCISE_INDEX = [0, 3, 4, 1, 2, 5];
const ATTRIBUTE_WIRE_ORDER = EXERCISE_INDEX;
const ATTRIBUTE_NAMES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const ATTRIBUTE_PARTS = Object.entries({
    current: 'acurr', maximum: 'amax', bonus: 'abon',
    exercise: 'aexe', temporary: 'atemp', temporaryTimeout: 'atime',
});
const attributes = {
    enc: u => mapEntries(ATTRIBUTE_WIRE_ORDER, i =>
    [ATTRIBUTE_NAMES[i], mapEntries(ATTRIBUTE_PARTS, ([part, field]) => [part, u[field]?.a[field === 'aexe' ? EXERCISE_INDEX[i] : i] ?? 0])]),
    dec: (wire, ctx, state, u) => ATTRIBUTE_PARTS.forEach(([part, field]) => {
        u[field] = { a: ATTRIBUTE_NAMES.map((_, i) => wire[ATTRIBUTE_NAMES[field === 'aexe' ? EXERCISE_INDEX[i] : i]][part]) };
    }),
};
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: value => mapEntries(ATTRIBUTE_WIRE_ORDER, i => [ATTRIBUTE_NAMES[i], value?.a[i] ?? 0]),
    dec: wire => ({ a: ATTRIBUTE_NAMES.map(name => wire[name]) }),
};

// Properties, skills and spells have flat, zero-initialized native slots.
// A missing row gets its own writable copy in the same field order.
const readSlot = (table, row, ctx) => row ? decode(table, {}, row, ctx)
: mapEntries(table, ([, field]) => [field, 0]);

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY_SLOTS = [...vocabulary.property.toValue];
const SKILL_SLOTS = [...vocabulary.skill.toValue];
const PROPERTY = fields({
    intrinsic: ["intrinsic", int64],
    extrinsic: ["extrinsic", int64],
    blocked: ["blocked", int64]
});
/** C's one HDeaf is two words in the port: u.uprops[NH.DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => {
        const properties = {};
        for (let prop = 1; prop <= 68; prop++)
            properties[vocabulary.property.enc(prop)] = encode(PROPERTY, u.uprops[prop], ctx);
        const deaf = u.uprops[NH.DEAF]?.intrinsic;
        properties[vocabulary.property.enc(NH.DEAF)].intrinsic = int64.enc(
            ((deaf | u.HDeaf) & ~NH.TIMEOUT) | Math.max(deaf & NH.TIMEOUT, u.HDeaf & NH.TIMEOUT));
        return properties;
    },
    dec: (wire, ctx, state, u) => {
        for (const [key, index] of PROPERTY_SLOTS) u.uprops[index] = readSlot(PROPERTY, wire?.[key], ctx);
        u.HDeaf = u.uprops[NH.DEAF].intrinsic;
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const mechanism = firstSetBitName({
    stairs: NH.UTOTYPE_ATSTAIRS, falling: NH.UTOTYPE_FALLING, portal: NH.UTOTYPE_PORTAL,
}, 'ordinary');
const transitionFlags = bitFlags([['removePortal', NH.UTOTYPE_RMPORTAL], ['deferred', NH.UTOTYPE_DEFERRED]]);
const levelTransition = {
    wireDefaults: transitionFlags.wireDefaults,
    enc: mask => ({ mechanism: mechanism.enc(mask), ...transitionFlags.enc(mask) }),
    dec: wire => (typeof wire.mechanism === 'string' && mechanism.dec(wire.mechanism)) | transitionFlags.dec(wire),
};
const TRAP_KINDS = ["none", "bear trap", "pit", "web", "lava", "embedded in floor", "buried ball"];
const heroTrap = {
    enc: u => ({ kind: u.utrap ? TRAP_KINDS[u.utraptype | 0] : 'none', remainingTurns: u.utrap ?? 0 }),
    dec: (wire, ctx, state, u) => { u.utrap = wire.remainingTurns; u.utraptype = Math.max(TRAP_KINDS.indexOf(wire.kind), 0); },
};
const HUNGER = choice(["satiated","not hungry","hungry","weak","fainting","fainted","starved"]);
const SKILL = fields({
    current: ["skill", int],
    maximum: ["max_skill", int],
    advance: ["advance", int]
});
const skillMap = {
    enc: (skills, ctx) => mapEntries(SKILL_SLOTS, ([key, index]) => [key, encode(SKILL, skills?.[index] ?? {}, ctx)]),
    dec: (wire, ctx) => SKILL_SLOTS.map(([key]) => readSlot(SKILL, wire?.[key], ctx)),
};
// Save occupied slots in order. Knowledge is remaining retention time
// in turns. Only the menu converts it to a percentage. Rebuild the full
// book, including the spare slot initialized by u_init, for later learning.
const SPELL = fields({
    spell: ["sp_id", objectKey],
    level: ["sp_lev", int],
    knowledge: ["sp_know", int]
});
const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => encode(SPELL, slot, ctx)),
    dec: (learned, ctx) => Array.from({ length: MAXSPELL + 1 }, (_, i) => readSlot(SPELL, learned[i], ctx)),
};
/** u.uachieved[]: a negative entry is a rank title earned while female. */
const achievementKey = vocabulary.achievement;
const achievements = {
    enc: list => (list ?? []).filter(Boolean).map(code => {
        const rank = Math.abs(code) >= 23 && Math.abs(code) <= 30;
        return { achievement: achievementKey.enc(Math.abs(code)), gender: rank ? (code < 0 ? 'female' : 'male') : null };
    }),
    dec: wire => wire.map(({ achievement, gender: sex }) => achievementKey.dec(achievement) * (sex === 'female' ? -1 : 1)),
};

// The experience system keeps both C longs as BigInts, including after resume.
const experience = { enc: value => String(value ?? 0), dec: BigInt };
// HP and energy use the same current, maximum and peak fields.
const BC_ORDER_UNUSED = [], BC_ORDER_BALL_FIRST = ['ball', 'chain'], BC_ORDER_CHAIN_FIRST = ['chain', 'ball'];
const BC_ORDERS = [BC_ORDER_UNUSED, BC_ORDER_BALL_FIRST, BC_ORDER_CHAIN_FIRST];

// Every path is explicit and starts at the game or its hero record.
// Conduct includes reserved1, the number of branches after Undo. The
// timeline itself stays in the session even when this hero is suspended.
export const HERO = fieldsWithCodec(int, {
    position: ["u", coord('ux', 'uy')],
    previousPosition: ["u", coord('ux0', 'uy0')],
    direction: ["u", record({
        dx: ["dx", int],
        dy: ["dy", int],
        dz: ["dz", int]
    })],
    travelTarget: ["", { enc: state => state.context.travel ? [state.u.tx | 0, state.u.ty | 0] : null, dec: (wire, ctx, state) => { if (wire) [state.u.tx, state.u.ty] = wire; } }, null],
    level: ["u.uz", levelId],
    previousLevel: ["u.uz0", levelId],
    destinationLevel: ["u.utolev", { enc: (level, ctx, state) => state.u.utotype ? levelId.enc(level) : null, dec: levelId.dec }, null],
    destinationType: ["u.utotype", levelTransition],
    cameFromLevel: ["u.ucamefrom", levelId, null],
    moved: ["u.umoved", flag],
    corridorTurnBias: "u.last_str_turn",
    movementPoints: "u.umovement",
    experience: ["u", record({
        currentLevel: ["ulevel", int],
        highestRecoverableLevel: ["ulevelmax", int],
        highestLevelEver: ["ulevelpeak", int],
        experiencePoints: ["uexp", experience],
        scoreExperience: ["urexp", experience],
        levelHpGains: ["uhpinc", same],
        levelEnergyGains: ["ueninc", same]
    })],
    health: ["u", record({
        current: ["uhp", int],
        maximum: ["uhpmax", int],
        peakMaximum: ["uhppeak", int]
    })],
    energy: ["u", record({
        current: ["uen", int],
        maximum: ["uenmax", int],
        peakMaximum: ["uenpeak", int]
    })],
    polymorph: ["", record({
        baseSpecies: ["u.umonster", monsterKey],
        currentSpecies: ["u.umonnum", monsterKey],
        chameleonBaseSpecies: ["youmonst.cham", species, null],
        currentHp: ["u.mh", int],
        maximumHp: ["u.mhmax", int],
        remainingTurns: ["u.mtimedone", int],
        savedHumanCurrentAttributes: ["u.macurr", attributeSet],
        savedHumanMaximumAttributes: ["u.mamax", attributeSet],
        savedHumanGender: ["u.mfemale", vocabulary.gender],
        appearance: ["youmonst", appearance]
    })],
    attributes: ["u", attributes],
    properties: ["u", properties],
    visionRanges: ["u", record({
        night: ["nv_range", int],
        xray: ["xray_range", int],
        unblindTelepathy: ["unblind_telepat_range", int]
    })],
    hunger: ["u", record({
        nutrition: ["uhunger", int],
        category: ["uhs", HUNGER]
    })],
    alignment: ["u", record({
        type: ["ualign.type", vocabulary.alignment],
        record: ["ualign.record", int],
        abuse: ["ualign.abuse", int],
        baseOriginal: ["ualignbase.1", vocabulary.alignment],
        baseCurrent: ["ualignbase.0", vocabulary.alignment]
    })],
    luck: ["u", record({
        base: ["uluck", int],
        carriedBonus: ["moreluck", int]
    })],
    combatBonuses: ["u", recordWithCodec(int, {
        toHit: "uhitinc",
        damage: "udaminc",
        armorClass: "uac",
        spellProtection: "uspellprot",
        spellProtectionRemaining: "usptime",
        spellProtectionInterval: "uspmtime"
    })],
    prayer: ["u", recordWithCodec(int, {
        godAnger: "ugangr",
        artifactGifts: "ugifts",
        blessing: "ublessed",
        blessingCooldown: "ublesscnt",
        invulnerable: ["uinvulnerable", bool],
        demigodTurns: "udg_cnt"
    })],
    rooms: ["u", record({
        currentRooms: ["urooms", roomString, []],
        previousRooms: ["urooms0", roomString, []],
        enteredRooms: ["uentered", roomString, []],
        currentShops: ["ushops", roomString, []],
        previousShops: ["ushops0", roomString, []],
        enteredShops: ["ushops_entered", roomString, []],
        leftShops: ["ushops_left", roomString, []]
    })],
    trap: ["u", heroTrap],
    swallowing: ["u", record({
        active: ["uswallow", flag],
        swallowedTurns: ["uswldtim", int],
        stuckTo: ["ustuck", monsterRef, null]
    })],
    riding: ["u", record({
        steed: ["usteed", monsterRef, null],
        gallopTurns: ["ugallop", int],
        totalRidingTurns: ["urideturns", int64]
    })],
    punishment: ["", record({
        ball: ["u.uball", objectRef, null],
        chain: ["u.uchain", objectRef, null],
        feltMask: ["u.bc_felt", int],
        displayOrder: ["u.bc_order", { enc: owner => BC_ORDERS[owner | 0], dec: wire => BC_ORDERS.findIndex(n => n[0] === wire[0]) }, []],
        ballUnderlyingGlyph: ["u.bglyph", rememberedGlyph],
        chainUnderlyingGlyph: ["u.cglyph", rememberedGlyph]
    })],
    equipment: ["", record({
        primaryWeapon: ["u.uwep", objectRef, null],
        secondaryWeapon: ["u.uswapwep", objectRef, null],
        quiver: ["u.uquiver", objectRef, null],
        armor: ["u.uarm", objectRef, null],
        cloak: ["u.uarmc", objectRef, null],
        helmet: ["u.uarmh", objectRef, null],
        shield: ["u.uarms", objectRef, null],
        gloves: ["u.uarmg", objectRef, null],
        boots: ["u.uarmf", objectRef, null],
        shirt: ["u.uarmu", objectRef, null],
        amulet: ["u.uamul", objectRef, null],
        leftRing: ["u.uleft", objectRef, null],
        rightRing: ["u.uright", objectRef, null],
        facewear: ["u.ublindf", objectRef, null],
        skin: ["u.uskin", objectRef, null],
        showBashingReminder: ["unweapon", bool]
    })],
    inventory: ["invent", objChain, []],
    skills: ["u", record({
        slots: ["weapon_slots", int],
        advances: ["skills_advanced", int],
        advancementHistory: ["", countedList('skill_record', 'skills_advanced', vocabulary.skill), []],
        skills: ["weapon_skills", skillMap],
        twoWeaponing: ["twoweap", flag]
    })],
    spells: ["spl_book", spells],
    conduct: ["u.uconduct", recordWithCodec(int, {
        animalFood: "unvegetarian",
        animalProduct: "unvegan",
        food: "food",
        gnostic: "gnostic",
        weaponHits: "weaphit",
        kills: "killer",
        literate: "literate",
        objectPolymorphs: "polypiles",
        selfPolymorphs: "polyselfs",
        wishes: "wishes",
        artifactWishes: "wisharti",
        historicElbereth: "hf_reserved1",
        sokobanCheats: "sokocheat",
        petsObtained: "pets",
        reserved1: "reserved1",
        reserved2: "reserved2",
        reserved3: "reserved3",
        reserved4: "reserved4"
    })],
    roleplay: ["u.uroleplay", recordWithCodec(bool, {
        blind: "blind",
        nudist: "nudist",
        deaf: "deaf",
        pauper: "pauper",
        rerollEnabled: "reroll",
        bonesFilesLoaded: ["numbones", int],
        rerollsUsed: ["numrerolls", int]
    })],
    events: ["u.uevent", recordWithCodec(flag, {
        minorOracle: "minor_oracle",
        majorOracle: "major_oracle",
        readTribute: "read_tribute",
        questCalled: "qcalled",
        questExpelled: "qexpelled",
        questCompleted: "qcompleted",
        castleTuneKnowledge: ["uheard_tune", int],
        openedCastleDrawbridge: "uopened_dbridge",
        invoked: "invoked",
        enteredGehennom: "gehennom_entered",
        handOfElbereth: ["uhand_of_elbereth", int],
        demigod: "udemigod",
        vibratingSquare: "uvibrated",
        ascended: "ascended",
        amuletWish: "amulet_wish"
    })],
    possessions: ["u.uhave", recordWithCodec(flag, {
        amulet: "amulet",
        bell: "bell",
        book: "book",
        candelabrum: "menorah",
        questArtifact: "questart"
    })],
    achievements: ["u.uachieved", achievements, []],
    mortality: "u.umortality",
    moneyAtStart: ["u.umoney0", int64],
    vaultTurns: "u.uinvault",
    sleepStartMove: ["u.usleep", int64],
    sicknessKinds: ["u.usick_type", orderedSet(setBitKeys('sicknessKind'), '_livesnapSicknessOrder'), []],
    graveAriseSpecies: ["u.ugrave_arise", species, null],
    lycanthropeSpecies: ["u.ulycn", species, null],
    confuseMonsterCharges: "u.umconf",
    creamBlindnessTurns: "u.ucreamed",
    inWater: ["u.uinwater", flag],
    canSenseUnsafeFood: ["u.uedibility", flag],
    lastCleansedMove: ["u.ucleansed", int64],
    buried: ["u.uburied", flag],
    undetected: ["u.uundetected", flag],
    handedness: ["u.uhandedness", choice(vocabulary.handedness.keys, [1, 0], 0)]
});

export { HUNGER };
