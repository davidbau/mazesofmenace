// Hero attributes, properties, polymorph, equipment and conduct.
import * as C from './livesnap_codecs.js';
import { glyph as rememberedGlyph } from './livesnap_map_glyphs.js';
import { appearance } from './livesnap_monsters.js';

// ── 3.4 Properties: u.uprops[] keyed by every ruleset property ─────────────
const PROPERTY_SLOTS = [...C.vocabulary.property.toValue];
const PROPERTY = C.fields({ intrinsic: C.int64, extrinsic: C.int64, blocked: C.int64 });
const DEAF = 16, TIMEOUT_MASK = 0xffffff;
/** C's one HDeaf is two words in the port: u.uprops[DEAF].intrinsic and the flat u.HDeaf its timeout counts down. */
const properties = {
    enc: (u, ctx) => {
        const props = C.mapEntries(PROPERTY_SLOTS, ([key, index]) => [key, C.encode(PROPERTY, u.uprops[index], ctx)]);
        const slotIntrinsic = u.uprops[DEAF]?.intrinsic;
        const combinedSources = (slotIntrinsic | u.HDeaf) & ~TIMEOUT_MASK;
        const longerTimeout = Math.max(slotIntrinsic & TIMEOUT_MASK, u.HDeaf & TIMEOUT_MASK);
        props[C.vocabulary.property.enc(DEAF)].intrinsic = C.int64.enc(combinedSources | longerTimeout);
        return props;
    },
    dec: (wire, ctx, state, u) => {
        for (const [key, index] of PROPERTY_SLOTS) u.uprops[index] = readSlot(PROPERTY, wire?.[key], ctx);
        u.HDeaf = u.uprops[DEAF].intrinsic;
    },
};

// Properties, skills and spells have flat, zero-initialized native slots.
// A missing row gets its own writable copy in the same field order.
const readSlot = (table, row, ctx) => row ? C.decode(table, {}, row, ctx)
    : C.mapEntries(table, ([, field]) => [field, 0]);
const SKILL_NAMES = [
    'no skill', 'dagger', 'knife', 'axe', 'pick-axe', 'short sword', 'broadsword', 'long sword', 'two-handed sword', 'saber',
    'club', 'mace', 'morning star', 'flail', 'hammer', 'quarterstaff', 'polearms', 'spear', 'trident', 'lance',
    'bow', 'sling', 'crossbow', 'dart', 'shuriken', 'boomerang', 'whip', 'unicorn horn', 'attack spells', 'healing spells',
    'divination spells', 'enchantment spells', 'clerical spells', 'escape spells', 'matter spells',
    'bare handed combat', 'two weapon combat', 'riding',
];
const skill = C.choice(SKILL_NAMES);
const SKILL = C.fieldsOf(C.int, { current: "skill", maximum: "max_skill", advance: C.int });
const skillMap = {
    enc: (skills, ctx) => C.mapEntries(SKILL_NAMES, (key, index) => [key, C.encode(SKILL, skills?.[index] ?? {}, ctx)]),
    dec: (wire, ctx) => SKILL_NAMES.map(key => readSlot(SKILL, wire?.[key], ctx)),
};
// Save occupied slots in order. Knowledge is remaining retention time
// in turns. Only the menu converts it to a percentage. Rebuild the full
// book, including the spare slot initialized by u_init, for later learning.
const MAXSPELL = 42;
const SPELL = C.fields({
    spell: ["sp_id", C.objectKey],
    level: ["sp_lev", C.int],
    knowledge: ["sp_know", C.int],
});
const spells = {
    enc: (book, ctx) => (book ?? []).filter(slot => slot.sp_id).map(slot => C.encode(SPELL, slot, ctx)),
    dec: (learned, ctx) => Array.from({ length: MAXSPELL + 1 }, (_, i) => readSlot(SPELL, learned[i], ctx)),
};
/** u.uachieved[]: a negative entry is a rank title earned while female. */
const achievementKey = C.vocabulary.achievement;
const ACH_ATTAINED_RANK_2 = 23, ACH_ATTAINED_RANK_9 = 30;
const achievements = {
    enc: list => (list ?? []).filter(Boolean).map(code => {
        const rank = Math.abs(code) >= ACH_ATTAINED_RANK_2 && Math.abs(code) <= ACH_ATTAINED_RANK_9;
        const achievement = achievementKey.enc(Math.abs(code));
        let gender = null;
        if (rank) gender = code < 0 ? 'female' : 'male';
        return { achievement, gender };
    }),
    dec: wire => wire.map(({ achievement, gender: sex }) => achievementKey.dec(achievement) * (sex === 'female' ? -1 : 1)),
};

const BCPOS_DIFFER = 0, BCPOS_CHAIN_ON_BALL = 1, BCPOS_BALL_ON_CHAIN = 2;
const BC_ORDERS = Object.assign([], {
    [BCPOS_DIFFER]: [],
    [BCPOS_CHAIN_ON_BALL]: ['ball', 'chain'],
    [BCPOS_BALL_ON_CHAIN]: ['chain', 'ball'],
});

const CONDUCT_STATE = C.recordOf(C.int, {
    animalFood: "unvegetarian",
    animalProduct: "unvegan",
    food: C.int,
    gnostic: C.int,
    weaponHits: "weaphit",
    kills: "killer",
    literate: C.int,
    objectPolymorphs: "polypiles",
    selfPolymorphs: "polyselfs",
    wishes: C.int,
    artifactWishes: "wisharti",
    historicElbereth: "hf_reserved1",
    sokobanCheats: "sokocheat",
    petsObtained: "pets",
    reserved1: C.int,
    reserved2: C.int,
    reserved3: C.int,
    reserved4: C.int,
});
const HERO_TRAP_KINDS = C.choice(["none", "bear trap", "pit", "web",
    "lava", "embedded in floor", "buried ball"]);
const heroTrap = {
    enc: u => {
        if (!u.utrap) return { kind: 'none', remainingTurns: u.utrap ?? 0 };
        return { kind: HERO_TRAP_KINDS.enc(u.utraptype | 0), remainingTurns: u.utrap };
    },
    dec: (wire, ctx, state, u) => {
        u.utrap = wire.remainingTurns;
        u.utraptype = HERO_TRAP_KINDS.toValue.get(wire.kind) ?? 0;
    },
};

// ── 5 Hero ─────────────────────────────────────────────────────────────────
const UTOTYPE_ATSTAIRS = 1, UTOTYPE_FALLING = 2, UTOTYPE_PORTAL = 4, UTOTYPE_RMPORTAL = 16, UTOTYPE_DEFERRED = 32;
const mechanism = C.highestPriorityFlag({
    stairs: UTOTYPE_ATSTAIRS, falling: UTOTYPE_FALLING, portal: UTOTYPE_PORTAL,
}, 'ordinary');
const transitionFlags = C.bitFlags([['removePortal', UTOTYPE_RMPORTAL], ['deferred', UTOTYPE_DEFERRED]]);

// ── 3.3 Attributes: six parallel arrays indexed A_STR..A_CHA ───────────────
// The port indexes its attribute arrays in status-line order, except that
// exercise keeps C's A_STR..A_CHA order. The wire lists attributes in C order.
const STATUS_ATTR_INDEX = { strength: 0, dexterity: 1, constitution: 2, intelligence: 3, wisdom: 4, charisma: 5 };
const C_ATTR_INDEX = { strength: 0, intelligence: 1, wisdom: 2, dexterity: 3, constitution: 4, charisma: 5 };
const STATUS_ORDER = Object.keys(STATUS_ATTR_INDEX);
const C_ORDER = Object.keys(C_ATTR_INDEX);
const baseAttributeBeforeBonusAndTemporary = ['current', 'acurr', STATUS_ATTR_INDEX];
const STORED_ATTRIBUTES = [
    baseAttributeBeforeBonusAndTemporary,
    ['maximum', 'amax', STATUS_ATTR_INDEX],
    ['bonus', 'abon', STATUS_ATTR_INDEX],
    ['exercise', 'aexe', C_ATTR_INDEX],
    ['temporary', 'atemp', STATUS_ATTR_INDEX],
    ['temporaryTimeout', 'atime', STATUS_ATTR_INDEX],
];
const attributes = {
    enc: u => C.mapEntries(C_ORDER, name => [
        name,
        C.mapEntries(STORED_ATTRIBUTES, ([part, field, indexByName]) => [
            part,
            u[field]?.a[indexByName[name]] ?? 0
        ])
    ]),
    dec: (wire, ctx, state, u) => STORED_ATTRIBUTES.forEach(([part, field, indexByName]) => {
        u[field] = { a: Object.keys(indexByName).map(name => wire[name][part]) };
    }),
};
const levelTransition = {
    wireDefaults: transitionFlags.wireDefaults,
    enc: mask => ({ mechanism: mechanism.enc(mask), ...transitionFlags.enc(mask) }),
    dec: wire => (typeof wire.mechanism === 'string' && mechanism.dec(wire.mechanism)) | transitionFlags.dec(wire),
};
export const HUNGER = C.choice(["satiated","not hungry","hungry","weak","fainting","fainted","starved"]);

// The experience system keeps both C longs as BigInts, including after resume.
const experience = { enc: value => String(value ?? 0), dec: BigInt };
const MAXULEV = 30;
const padGains = list => Array.from({ length: MAXULEV }, (_, i) => list[i] ?? 0);
const levelGains = { enc: padGains, dec: padGains };
/** One C `struct attribs` (the values parked while polymorphed). */
const attributeSet = {
    enc: value => C.mapEntries(C_ORDER, name => [name, value?.a[STATUS_ATTR_INDEX[name]] ?? 0]),
    dec: wire => ({ a: STATUS_ORDER.map(name => wire[name]) }),
};

// Every path is explicit and starts at the game or its hero record.
// Conduct includes reserved1, the number of branches after Undo. The
// timeline itself stays in the session even when this hero is suspended.
export const HERO = [
    ...C.fieldsOf(C.int, {
        position: ["u", C.coord('ux', 'uy')],
        previousPosition: ["u", C.coord('ux0', 'uy0')],
        direction: ["u", C.record({ dx: C.int, dy: C.int, dz: C.int })],
        travelTarget: ["", { enc: state => state.context.travel ? [state.u.tx | 0, state.u.ty | 0] : null,
            dec: (wire, ctx, state) => { if (wire) [state.u.tx, state.u.ty] = wire; } }, null],
        level: ["u.uz", C.levelId],
        previousLevel: ["u.uz0", C.levelId],
        destinationLevel: ["u.utolev", { enc: (level, ctx, state) => state.u.utotype ? C.levelId.enc(level) : null, dec: C.levelId.dec }, null],
        destinationType: ["u.utotype", levelTransition],
        cameFromLevel: ["u.ucamefrom", C.levelId, null],
        moved: ["u.umoved", C.flag],
        corridorTurnBias: "u.last_str_turn",
        movementPoints: "u.umovement",
        experience: ["u", C.recordOf(C.int, {
            currentLevel: "ulevel",
            highestRecoverableLevel: "ulevelmax",
            highestLevelEver: "ulevelpeak",
            experiencePoints: ["uexp", experience],
            scoreExperience: ["urexp", experience],
            levelHpGains: ["uhpinc", levelGains], levelEnergyGains: ["ueninc", levelGains],
        })],
        health: ["u", C.recordOf(C.int, { current: "uhp", maximum: "uhpmax", peakMaximum: "uhppeak" })],
        energy: ["u", C.recordOf(C.int, { current: "uen", maximum: "uenmax", peakMaximum: "uenpeak" })],
        polymorph: ["", C.recordOf(C.int, {
            baseSpecies: ["u.umonster", C.monsterKey],
            currentSpecies: ["u.umonnum", C.monsterKey],
            chameleonBaseSpecies: ["youmonst.cham", C.species, null],
            currentHp: "u.mh",
            maximumHp: "u.mhmax",
            remainingTurns: "u.mtimedone",
            savedHumanCurrentAttributes: ["u.macurr", attributeSet],
            savedHumanMaximumAttributes: ["u.mamax", attributeSet],
            savedHumanGender: ["u.mfemale", C.vocabulary.gender],
            appearance: ["youmonst", appearance],
        })],
        attributes: ["u", attributes],
        properties: ["u", properties],
        visionRanges: ["u", C.recordOf(C.int, {
            night: "nv_range",
            xray: "xray_range",
            unblindTelepathy: "unblind_telepat_range",
        })],
        hunger: ["u", C.record({
            nutrition: ["uhunger", C.int],
            category: ["uhs", HUNGER],
        })],
        alignment: ["", C.recordOf(C.int, {
            type: ["u.ualign.type", C.vocabulary.alignment],
            record: "u.ualign.record",
            abuse: "u.ualign.abuse",
            baseOriginal: ["u.ualignbase.1", C.vocabulary.alignment],
            baseCurrent: ["u.ualignbase.0", C.vocabulary.alignment],
        })],
        luck: ["u", C.recordOf(C.int, { base: "uluck", carriedBonus: "moreluck" })],
        combatBonuses: ["u", C.recordOf(C.int, {
            toHit: "uhitinc",
            damage: "udaminc",
            armorClass: "uac",
            spellProtection: "uspellprot",
            spellProtectionRemaining: "usptime",
            spellProtectionInterval: "uspmtime",
        })],
        prayer: ["u", C.recordOf(C.int, {
            godAnger: "ugangr",
            artifactGifts: "ugifts",
            blessing: "ublessed",
            blessingCooldown: "ublesscnt",
            invulnerable: ["uinvulnerable", C.bool],
            demigodTurns: "udg_cnt",
        })],
        rooms: ["u", C.recordOf(C.roomString, {
            currentRooms: "urooms",
            previousRooms: "urooms0",
            enteredRooms: "uentered",
            currentShops: "ushops",
            previousShops: "ushops0",
            enteredShops: "ushops_entered",
            leftShops: "ushops_left",
        }, '', [])],
        trap: ["u", heroTrap],
        swallowing: ["u", C.record({
            active: ["uswallow", C.flag],
            swallowedTurns: ["uswldtim", C.int],
            stuckTo: ["ustuck", C.monsterRef, null],
        })],
        riding: ["u", C.record({
            steed: ["usteed", C.monsterRef, null],
            gallopTurns: ["ugallop", C.int],
            totalRidingTurns: ["urideturns", C.int64],
        })],
        punishment: ["u", C.record({
            ball: ["uball", C.objectRef, null],
            chain: ["uchain", C.objectRef, null],
            feltMask: ["bc_felt", C.int],
            displayOrder: ["bc_order", { enc: order => BC_ORDERS[order | 0], dec: wire => BC_ORDERS.findIndex(n => n[0] === wire[0]) }, []],
            ballUnderlyingGlyph: ["bglyph", rememberedGlyph],
            chainUnderlyingGlyph: ["cglyph", rememberedGlyph],
        })],
        equipment: ["", C.record([
            ...C.fieldsOf(C.objectRef, {
                primaryWeapon: "uwep",
                secondaryWeapon: "uswapwep",
                quiver: "uquiver",
                armor: "uarm",
                cloak: "uarmc",
                helmet: "uarmh",
                shield: "uarms",
                gloves: "uarmg",
                boots: "uarmf",
                shirt: "uarmu",
                amulet: "uamul",
                leftRing: "uleft",
                rightRing: "uright",
                facewear: "ublindf",
                skin: "uskin",
            }, 'u', null),
            ['showBashingReminder', 'unweapon', C.bool],
        ])],
        inventory: ["invent", C.objChain, []],
        skills: ["u", C.recordOf(C.int, {
            slots: "weapon_slots",
            advances: "skills_advanced",
            advancementHistory: ["", C.sliceToCountOnExport('skill_record', 'skills_advanced', skill), []],
            skills: ["weapon_skills", skillMap],
            twoWeaponing: ["twoweap", C.flag],
        })],
        spells: ["spl_book", spells],
        conduct: ["u.uconduct", CONDUCT_STATE],
        roleplay: ["u.uroleplay", C.recordOf(C.bool, {
            blind: true,
            nudist: true,
            deaf: true,
            pauper: true,
            rerollEnabled: "reroll",
            bonesFilesLoaded: ["numbones", C.int],
            rerollsUsed: ["numrerolls", C.int],
        })],
        events: ["u.uevent", C.recordOf(C.flag, {
            minorOracle: "minor_oracle",
            majorOracle: "major_oracle",
            readTribute: "read_tribute",
            questCalled: "qcalled",
            questExpelled: "qexpelled",
            questCompleted: "qcompleted",
            castleTuneKnowledge: ["uheard_tune", C.int],
            openedCastleDrawbridge: "uopened_dbridge",
            invoked: true,
            enteredGehennom: "gehennom_entered",
            handOfElbereth: ["uhand_of_elbereth", C.int],
            demigod: "udemigod",
            vibratingSquare: "uvibrated",
            ascended: true,
            amuletWish: "amulet_wish",
        })],
        possessions: ["u.uhave", C.recordOf(C.flag, {
            amulet: true,
            bell: true,
            book: true,
            candelabrum: "menorah",
            questArtifact: "questart",
        })],
    }),
    ...C.fieldsOf(C.int, {
        achievements: ["uachieved", achievements, []],
        mortality: "umortality",
        moneyAtStart: ["umoney0", C.int64],
        vaultTurns: "uinvault",
        sleepStartMove: ["usleep", C.int64],
        sicknessKinds: ["usick_type", C.bitNames('sicknessKind'), []],
        graveAriseSpecies: ["ugrave_arise", C.species, null],
        lycanthropeSpecies: ["ulycn", C.species, null],
        confuseMonsterCharges: "umconf",
        creamBlindnessTurns: "ucreamed",
        inWater: ["uinwater", C.flag],
        canSenseUnsafeFood: ["uedibility", C.flag],
        lastCleansedMove: ["ucleansed", C.int64],
        buried: ["uburied", C.flag],
        undetected: ["uundetected", C.flag],
        handedness: ["uhandedness", C.choicePairs([["left-handed", 1], ["right-handed", 0]], 0)],
    }, 'u'),
];
