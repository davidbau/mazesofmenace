// Hero attributes, properties, polymorph, equipment and conduct.
import { bitFlags, bitNames, bool, choice, coord, countedList, decode, encode, fields, firstFlag, flag,
    int, int64, levelId, mapEntries, monsterKey, monsterRef, objChain, objectKey, objectRef, orderedSet,
    record, roomString, same, species, vocabulary,
} from './livesnap_codecs.js';
import { glyph } from './livesnap_map_levels.js';
import { appearance } from './livesnap_monsters.js';
import * as NH from './const.js';
import { MAXSPELL } from './spell.js';

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
/** Base/bonus/temporary/parked arrays use status order; exercise uses C order. */
// Display index -> C exercise index (this permutation is its own inverse).
const EXERCISE_INDEX = [0, 3, 4, 1, 2, 5];
const ATTRIBUTE_NAMES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const ATTRIBUTE_PARTS = Object.entries({
    current: 'acurr', maximum: 'amax', bonus: 'abon',
    exercise: 'aexe', temporary: 'atemp', temporaryTimeout: 'atime',
});
const attributes = {
    enc: u => mapEntries(ATTRIBUTE_NAMES, (name, i) =>
    [name, mapEntries(ATTRIBUTE_PARTS, ([part, field]) => [part, u[field]?.a[field === 'aexe' ? EXERCISE_INDEX[i] : i] ?? 0])]),
    dec: (wire, ctx, state, u) => ATTRIBUTE_PARTS.forEach(([part, field]) => {
        u[field] = { a: ATTRIBUTE_NAMES.map((_, i) => wire[ATTRIBUTE_NAMES[field === 'aexe' ? EXERCISE_INDEX[i] : i]][part]) };
    }),
};
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: value => mapEntries(ATTRIBUTE_NAMES, (name, i) => [name, value?.a[i] ?? 0]),
    dec: wire => ({ a: ATTRIBUTE_NAMES.map(name => wire[name]) }),
};

// Properties, skills and spells have flat, zero-initialized native slots.
// A missing row gets its own writable copy in the same field order.
const readSlot = (table, row, ctx) => row ? decode(table, {}, row, ctx)
: mapEntries(table, ([, field]) => [field, 0]);

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY_SLOTS = [...vocabulary.property.toValue].map(([key, cIndex]) => ({ key, cIndex }));
const SKILL_SLOTS = [...vocabulary.skill.toValue].map(([key, cIndex]) => ({ key, cIndex }));
const PROPERTY = fields({
    intrinsic: ["intrinsic", int64],
    extrinsic: ["extrinsic", int64],
    blocked: ["blocked", int64]
});
/** C's one HDeaf is two words in the port: u.uprops[NH.DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => mapEntries(PROPERTY_SLOTS, ({ key, cIndex }) => [key, encode(PROPERTY,
        cIndex === NH.DEAF ? { ...u.uprops[cIndex], intrinsic: ((u.uprops[cIndex]?.intrinsic | u.HDeaf) & ~NH.TIMEOUT)
            | Math.max(u.uprops[cIndex]?.intrinsic & NH.TIMEOUT, u.HDeaf & NH.TIMEOUT) } : u.uprops[cIndex] ?? {}, ctx)]),
    dec: (wire, ctx, state, u) => {
        for (const { key, cIndex } of PROPERTY_SLOTS) u.uprops[cIndex] = readSlot(PROPERTY, wire?.[key], ctx);
        u.HDeaf = u.uprops[NH.DEAF].intrinsic;
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const mechanism = firstFlag({
    stairs: NH.UTOTYPE_ATSTAIRS, falling: NH.UTOTYPE_FALLING, portal: NH.UTOTYPE_PORTAL,
}, 'ordinary');
const transitionFlags = bitFlags([['removePortal', NH.UTOTYPE_RMPORTAL], ['deferred', NH.UTOTYPE_DEFERRED]]);
const levelTransition = {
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
    enc: (skills, ctx) => mapEntries(SKILL_SLOTS, ({ key, cIndex }) => [key, encode(SKILL, skills?.[cIndex] ?? {}, ctx)]),
    dec: (wire, ctx) => SKILL_SLOTS.map(({ key }) => readSlot(SKILL, wire?.[key], ctx)),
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
const BC_ORDERS = [[], ['ball', 'chain'], ['chain', 'ball']];

// Every path is explicit and starts at the game or its hero record.
// Conduct includes reserved1, the number of branches after Undo. The
// timeline itself stays in the session even when this hero is suspended.
export const HERO = fields({
    position: ["u", coord('ux', 'uy')],
    previousPosition: ["u", coord('ux0', 'uy0')],
    direction: ["u", record(fields({
        dx: ["dx", int],
        dy: ["dy", int],
        dz: ["dz", int]
    }))],
    travelTarget: ["", { enc: state => state.context.travel ? [state.u.tx | 0, state.u.ty | 0] : null, dec: (wire, ctx, state) => { if (wire) [state.u.tx, state.u.ty] = wire; } }],
    level: ["u.uz", levelId],
    previousLevel: ["u.uz0", levelId],
    destinationLevel: ["u.utolev", { enc: (level, ctx, state) => state.u.utotype ? levelId.enc(level) : null, dec: levelId.dec }],
    destinationType: ["u.utotype", levelTransition],
    cameFromLevel: ["u.ucamefrom", levelId],
    moved: ["u.umoved", flag],
    corridorTurnBias: ["u.last_str_turn", int],
    movementPoints: ["u.umovement", int],
    experience: ["u", record(fields({
        currentLevel: ["ulevel", int],
        highestRecoverableLevel: ["ulevelmax", int],
        highestLevelEver: ["ulevelpeak", int],
        experiencePoints: ["uexp", experience],
        scoreExperience: ["urexp", experience],
        levelHpGains: ["uhpinc", same],
        levelEnergyGains: ["ueninc", same]
    }))],
    health: ["u", record(fields({
        current: ["uhp", int],
        maximum: ["uhpmax", int],
        peakMaximum: ["uhppeak", int]
    }))],
    energy: ["u", record(fields({
        current: ["uen", int],
        maximum: ["uenmax", int],
        peakMaximum: ["uenpeak", int]
    }))],
    polymorph: ["", record(fields({
        baseSpecies: ["u.umonster", monsterKey],
        currentSpecies: ["u.umonnum", monsterKey],
        chameleonBaseSpecies: ["youmonst.cham", species],
        currentHp: ["u.mh", int],
        maximumHp: ["u.mhmax", int],
        remainingTurns: ["u.mtimedone", int],
        savedHumanCurrentAttributes: ["u.macurr", attributeSet],
        savedHumanMaximumAttributes: ["u.mamax", attributeSet],
        savedHumanGender: ["u.mfemale", vocabulary.gender],
        appearance: ["youmonst", appearance]
    }))],
    attributes: ["u", attributes],
    properties: ["u", properties],
    visionRanges: ["u", record(fields({
        night: ["nv_range", int],
        xray: ["xray_range", int],
        unblindTelepathy: ["unblind_telepat_range", int]
    }))],
    hunger: ["u", record(fields({
        nutrition: ["uhunger", int],
        category: ["uhs", choice(["satiated","not hungry","hungry","weak","fainting","fainted","starved"])]
    }))],
    alignment: ["u", record(fields({
        type: ["ualign.type", vocabulary.alignment],
        record: ["ualign.record", int],
        abuse: ["ualign.abuse", int],
        baseOriginal: ["ualignbase.1", vocabulary.alignment],
        baseCurrent: ["ualignbase.0", vocabulary.alignment]
    }))],
    luck: ["u", record(fields({
        base: ["uluck", int],
        carriedBonus: ["moreluck", int]
    }))],
    combatBonuses: ["u", record(fields({
        toHit: ["uhitinc", int],
        damage: ["udaminc", int],
        armorClass: ["uac", int],
        spellProtection: ["uspellprot", int],
        spellProtectionRemaining: ["usptime", int],
        spellProtectionInterval: ["uspmtime", int]
    }))],
    prayer: ["u", record(fields({
        godAnger: ["ugangr", int],
        artifactGifts: ["ugifts", int],
        blessing: ["ublessed", int],
        blessingCooldown: ["ublesscnt", int],
        invulnerable: ["uinvulnerable", bool],
        demigodTurns: ["udg_cnt", int]
    }))],
    rooms: ["u", record(fields({
        currentRooms: ["urooms", roomString],
        previousRooms: ["urooms0", roomString],
        enteredRooms: ["uentered", roomString],
        currentShops: ["ushops", roomString],
        previousShops: ["ushops0", roomString],
        enteredShops: ["ushops_entered", roomString],
        leftShops: ["ushops_left", roomString]
    }))],
    trap: ["u", heroTrap],
    swallowing: ["u", record(fields({
        active: ["uswallow", flag],
        swallowedTurns: ["uswldtim", int],
        stuckTo: ["ustuck", monsterRef]
    }))],
    riding: ["u", record(fields({
        steed: ["usteed", monsterRef],
        gallopTurns: ["ugallop", int],
        totalRidingTurns: ["urideturns", int64]
    }))],
    punishment: ["", record(fields({
        ball: ["u.uball", objectRef],
        chain: ["u.uchain", objectRef],
        feltMask: ["u.bc_felt", int],
        displayOrder: ["u.bc_order", { enc: owner => BC_ORDERS[owner | 0], dec: wire => BC_ORDERS.findIndex(n => n[0] === wire[0]) }],
        ballUnderlyingGlyph: ["u.bglyph", glyph],
        chainUnderlyingGlyph: ["u.cglyph", glyph]
    }))],
    equipment: ["", record(fields({
        primaryWeapon: ["u.uwep", objectRef],
        secondaryWeapon: ["u.uswapwep", objectRef],
        quiver: ["u.uquiver", objectRef],
        armor: ["u.uarm", objectRef],
        cloak: ["u.uarmc", objectRef],
        helmet: ["u.uarmh", objectRef],
        shield: ["u.uarms", objectRef],
        gloves: ["u.uarmg", objectRef],
        boots: ["u.uarmf", objectRef],
        shirt: ["u.uarmu", objectRef],
        amulet: ["u.uamul", objectRef],
        leftRing: ["u.uleft", objectRef],
        rightRing: ["u.uright", objectRef],
        facewear: ["u.ublindf", objectRef],
        skin: ["u.uskin", objectRef],
        showBashingReminder: ["unweapon", bool]
    }))],
    inventory: ["invent", objChain],
    skills: ["u", record(fields({
        slots: ["weapon_slots", int],
        advances: ["skills_advanced", int],
        advancementHistory: ["", countedList('skill_record', 'skills_advanced', vocabulary.skill)],
        skills: ["weapon_skills", skillMap],
        twoWeaponing: ["twoweap", flag]
    }))],
    spells: ["spl_book", spells],
    conduct: ["u.uconduct", record(fields({
        animalFood: ["unvegetarian", int],
        animalProduct: ["unvegan", int],
        food: ["food", int],
        gnostic: ["gnostic", int],
        weaponHits: ["weaphit", int],
        kills: ["killer", int],
        literate: ["literate", int],
        objectPolymorphs: ["polypiles", int],
        selfPolymorphs: ["polyselfs", int],
        wishes: ["wishes", int],
        artifactWishes: ["wisharti", int],
        historicElbereth: ["hf_reserved1", int],
        sokobanCheats: ["sokocheat", int],
        petsObtained: ["pets", int],
        reserved1: ["reserved1", int],
        reserved2: ["reserved2", int],
        reserved3: ["reserved3", int],
        reserved4: ["reserved4", int]
    }))],
    roleplay: ["u.uroleplay", record(fields({
        blind: ["blind", bool],
        nudist: ["nudist", bool],
        deaf: ["deaf", bool],
        pauper: ["pauper", bool],
        rerollEnabled: ["reroll", bool],
        bonesFilesLoaded: ["numbones", int],
        rerollsUsed: ["numrerolls", int]
    }))],
    events: ["u.uevent", record(fields({
        minorOracle: ["minor_oracle", flag],
        majorOracle: ["major_oracle", flag],
        readTribute: ["read_tribute", flag],
        questCalled: ["qcalled", flag],
        questExpelled: ["qexpelled", flag],
        questCompleted: ["qcompleted", flag],
        castleTuneKnowledge: ["uheard_tune", int],
        openedCastleDrawbridge: ["uopened_dbridge", flag],
        invoked: ["invoked", flag],
        enteredGehennom: ["gehennom_entered", flag],
        handOfElbereth: ["uhand_of_elbereth", int],
        demigod: ["udemigod", flag],
        vibratingSquare: ["uvibrated", flag],
        ascended: ["ascended", flag],
        amuletWish: ["amulet_wish", flag]
    }))],
    possessions: ["u.uhave", record(fields({
        amulet: ["amulet", flag],
        bell: ["bell", flag],
        book: ["book", flag],
        candelabrum: ["menorah", flag],
        questArtifact: ["questart", flag]
    }))],
    achievements: ["u.uachieved", achievements],
    mortality: ["u.umortality", int],
    moneyAtStart: ["u.umoney0", int64],
    vaultTurns: ["u.uinvault", int],
    sleepStartMove: ["u.usleep", int64],
    sicknessKinds: ["u.usick_type", orderedSet(bitNames('sicknessKind'), '_livesnapSicknessOrder')],
    graveAriseSpecies: ["u.ugrave_arise", species],
    lycanthropeSpecies: ["u.ulycn", species],
    confuseMonsterCharges: ["u.umconf", int],
    creamBlindnessTurns: ["u.ucreamed", int],
    inWater: ["u.uinwater", flag],
    canSenseUnsafeFood: ["u.uedibility", flag],
    lastCleansedMove: ["u.ucleansed", int64],
    buried: ["u.uburied", flag],
    undetected: ["u.uundetected", flag],
    handedness: ["u.uhandedness", choice(vocabulary.handedness.keys, [1, 0], 0)]
});

export { HUNGER };
