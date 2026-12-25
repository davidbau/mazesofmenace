// The Hero record (FIELDS.md section 5): struct you `u`, the hero's spell book and polymorph form.
import { transferAppearance, typeIndex, typeKey } from './livesnap-entities.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { record, coord, bits, slots, choice, store } from './livesnap-codec.js';
import {
    refId, entityLink, lookup, defs, enums, enumKey, enumIndex, transferLevel
} from './livesnap-state.js';

const heroFields = {
    numbers: {corridorTurnBias:'last_str_turn', movementPoints:'umovement', mortality:'umortality',
        vaultTurns:'uinvault', confuseMonsterCharges:'umconf', creamBlindnessTurns:'ucreamed'},
    int64: {moneyAtStart:'umoney0', sleepStartMove:'usleep', lastCleansedMove:'ucleansed'},
    flags: {moved:'umoved', inWater:'uinwater', canSenseUnsafeFood:'uedibility', buried:'uburied', undetected:'uundetected'}
};
// Wire subrecords of Hero, with the struct you member that holds them when it is not `u` itself.
const heroGroups = {
    direction: {numbers: {dx:'dx', dy:'dy', dz:'dz'}},
    health: {numbers: {current:'uhp', maximum:'uhpmax', peakMaximum:'uhppeak'}},
    energy: {numbers: {current:'uen', maximum:'uenmax', peakMaximum:'uenpeak'}},
    experience: {numbers: {currentLevel:'ulevel', highestRecoverableLevel:'ulevelmax', highestLevelEver:'ulevelpeak'},
        int64: {experiencePoints:'uexp', scoreExperience:'urexp'}},
    visionRanges: {numbers: {night:'nv_range', xray:'xray_range', unblindTelepathy:'unblind_telepat_range'}},
    luck: {numbers: {base:'uluck', carriedBonus:'moreluck'}},
    combatBonuses: {numbers: {toHit:'uhitinc', damage:'udaminc', armorClass:'uac', spellProtection:'uspellprot',
        spellProtectionRemaining:'usptime', spellProtectionInterval:'uspmtime'}},
    prayer: {numbers: {godAnger:'ugangr', artifactGifts:'ugifts', blessing:'ublessed', blessingCooldown:'ublesscnt',
        demigodTurns:'udg_cnt'}, flags: {invulnerable:'uinvulnerable'}},
    hunger: {numbers: {nutrition:'uhunger'}},
    alignment: {in:'ualign', numbers: {record:'record', abuse:'abuse'}, choices: {type:['type', 'alignment']}},
    roleplay: {in:'uroleplay', numbers: {bonesFilesLoaded:'numbones', rerollsUsed:'numrerolls'},
        flags: {blind:'blind', nudist:'nudist', deaf:'deaf', pauper:'pauper', rerollEnabled:'reroll'}},
    conduct: {in:'uconduct', numbers: {animalFood:'unvegetarian', animalProduct:'unvegan', food:'food', gnostic:'gnostic',
        weaponHits:'weaphit', kills:'killer', literate:'literate', objectPolymorphs:'polypiles', selfPolymorphs:'polyselfs',
        wishes:'wishes', artifactWishes:'wisharti', historicElbereth:'hf_reserved1', sokobanCheats:'sokocheat',
        petsObtained:'pets', reserved1:'reserved1', reserved2:'reserved2', reserved3:'reserved3', reserved4:'reserved4'}},
    events: {in:'uevent', numbers: {castleTuneKnowledge:'uheard_tune', handOfElbereth:'uhand_of_elbereth'},
        flags: {minorOracle:'minor_oracle', majorOracle:'major_oracle', readTribute:'read_tribute', questCalled:'qcalled',
            questExpelled:'qexpelled', questCompleted:'qcompleted', openedCastleDrawbridge:'uopened_dbridge',
            invoked:'invoked', enteredGehennom:'gehennom_entered', demigod:'udemigod', vibratingSquare:'uvibrated',
            ascended:'ascended', amuletWish:'amulet_wish'}},
    possessions: {in:'uhave', flags: {amulet:'amulet', bell:'bell', book:'book', candelabrum:'menorah', questArtifact:'questart'}},
    polymorph: {numbers: {currentHp:'mh', maximumHp:'mhmax', remainingTurns:'mtimedone'}},
    skills: {numbers: {slots:'weapon_slots', advances:'skills_advanced'}, flags: {twoWeaponing:'twoweap'}},
    trap: {numbers: {remainingTurns:'utrap'}},
    riding: {numbers: {gallopTurns:'ugallop'}, int64: {totalRidingTurns:'urideturns'}},
    swallowing: {numbers: {swallowedTurns:'uswldtim'}, flags: {active:'uswallow'}},
    punishment: {numbers: {feltMask:'bc_felt'}}
};
// Each wire attribute record reads the same index of six struct you attribute arrays.
const attributeArrays = {current:'acurr', maximum:'amax', bonus:'abon', exercise:'aexe', temporary:'atemp', temporaryTimeout:'atime'};
const roomMemberships = {currentRooms:'urooms', previousRooms:'urooms0', enteredRooms:'uentered',
    currentShops:'ushops', previousShops:'ushops0', enteredShops:'ushops_entered', leftShops:'ushops_left'};
// The pinned v1 schema lists attributes in native A_STR through A_CHA order.
const attributes = defs.attributes.required;
export const hungerCategories = defs.hungerState.properties.category.enum;
const trapKinds = defs.heroTrapState.properties.kind.enum;
const ailments = ['food poisoning', 'illness'];
// Room membership bytes are signed, offset by ROOMOFFSET 3.
const ROOMOFFSET = 3;

// `suspended` is a tutorial suspension: the saved `u` copy in gmst_ubak.
export function transferHero(env, saved, entities, suspended) {
    const {views, globals} = env;
    const u = suspended ? views.record('struct you', env.address(suspended.gmst_ubak)) : globals.u;
    const importing = saved !== undefined;
    const hero = saved ?? (suspended ? {} : entities.hero);
    const species = (field, row, key, optional = false) => {
        if (importing) u[field] = row[key] ? typeIndex(env, 'monster', row[key]) : -1;
        else if (!optional || u[field] >= 0) row[key] = typeKey(env, 'monster', u[field]);
    };
    const level = (location, key) => transferLevel(env, location, hero, key, importing);

    coord(importing, u, hero, 'position', 'ux', 'uy');
    coord(importing, u, hero, 'previousPosition', 'ux0', 'uy0');
    level(u.uz, 'level');
    level(u.uz0, 'previousLevel');
    level(u.ucamefrom, 'cameFromLevel');
    if (importing ? hero.destinationLevel : u.utotype) level(u.utolev, 'destinationLevel');
    if (!suspended && (importing ? hero.travelTarget : globals.svc.context.travel)) coord(importing, u, hero, 'travelTarget', 'tx', 'ty');
    // utotype: arrival mechanism in the low bits, then UTOTYPE_RMPORTAL and UTOTYPE_DEFERRED.
    const transition = hero.destinationType ??= {};
    const totype = bits(importing, transition, importing ? enumIndex('arrivalMask', transition.mechanism) : u.utotype, 16, 'removePortal', 'deferred');
    if (importing) u.utotype = totype;
    else transition.mechanism = enumKey('arrivalMask', totype & 15);

    record(u, hero, heroFields, importing);
    for (const [key, group] of Object.entries(heroGroups)) record(group.in ? u[group.in] : u, hero[key] ??= {}, group, importing);
    const {experience, alignment, polymorph, skills, trap, punishment} = hero;
    for (const [key, array] of [['levelHpGains', u.uhpinc], ['levelEnergyGains', u.ueninc]]) {
        if (importing) experience[key].forEach((value, i) => store(array, i, value));
        else experience[key] = Array.from({length:array.length}, (_, i) => Number(array[i]));
    }
    choice(importing, u, 'uhs', hero.hunger, 'category', hungerCategories);
    for (const [i, key] of ['baseCurrent', 'baseOriginal'].entries()) {
        if (importing) u.ualignbase[i] = enumIndex('alignment', alignment[key]);
        else alignment[key] = enumKey('alignment', u.ualignbase[i]);
    }
    choice(importing, u, 'uhandedness', hero, 'handedness', ['right-handed', 'left-handed']);
    species('umonster', polymorph, 'baseSpecies');
    species('umonnum', polymorph, 'currentSpecies');
    species('mcham', polymorph, 'chameleonBaseSpecies', true);
    species('ulycn', hero, 'lycanthropeSpecies', true);
    species('ugrave_arise', hero, 'graveAriseSpecies', true);
    choice(importing, u, 'mfemale', polymorph, 'savedHumanGender', ['male', 'female']);

    // The saved human attributes transpose the wire keys but use the same native arrays.
    hero.attributes ??= {};
    const human = {macurr: polymorph.savedHumanCurrentAttributes ??= {}, mamax: polymorph.savedHumanMaximumAttributes ??= {}};
    for (const [i, key] of attributes.entries()) {
        const values = hero.attributes[key] ??= {};
        const cells = [...Object.entries(attributeArrays).map(([name, field]) => [values, name, field]),
            ...Object.entries(human).map(([field, row]) => [row, key, field])];
        for (const [row, name, field] of cells) {
            if (importing) u[field].a[i] = row[name];
            else row[name] = u[field].a[i];
        }
    }
    for (const {key, cIndex} of enums.property)
        record(u.uprops[cIndex], (hero.properties ??= {})[key] ??= {}, {int64: {intrinsic:'intrinsic', extrinsic:'extrinsic', blocked:'blocked'}}, importing);
    for (const {key, cIndex} of enums.skill)
        record(u.weapon_skills[cIndex], (skills.skills ??= {})[key] ??= {}, {numbers: {current:'skill', maximum:'max_skill', advance:'advance'}}, importing);
    if (importing) (skills.advancementHistory ?? []).forEach((key, i) => u.skill_record[i] = enumIndex('skill', key));
    else if (u.skills_advanced) skills.advancementHistory = Array.from({length:u.skills_advanced}, (_, i) => enumKey('skill', u.skill_record[i]));
    if (!importing && !u.utrap) trap.kind = 'none';
    else choice(importing, u, 'utraptype', trap, 'kind', trapKinds);

    hero.rooms ??= {};
    for (const [key, field] of Object.entries(roomMemberships))
        slots(importing, u[field], hero.rooms, key, id => Number(id.slice(5)) + ROOMOFFSET, index => 'room:' + (index - ROOMOFFSET));
    transferSpells(suspended?.gmst_spl_book ?? globals.svs.spl_book, hero, importing);
    if (suspended) {
        if (!importing) polymorph.appearance = {kind:'self', value:null};
    } else transferAppearance(env, globals.gy.youmonst, polymorph.appearance ??= {}, importing);
    for (const [key, field] of [['ballUnderlyingGlyph', 'bglyph'], ['chainUnderlyingGlyph', 'cglyph']]) {
        if (importing) u[field] = glyphNumber(punishment[key]);
        else punishment[key] = glyphRecord(u[field]);
    }
    if (importing) u.usick_type = (hero.sicknessKinds ?? []).reduce((mask, key) => mask | 1 << ailments.indexOf(key), 0);
    else if (u.usick_type) hero.sicknessKinds = ailments.filter((_, i) => u.usick_type & 1 << i);
    // u.uachieved: achievement indexes, negated for a female rank title.
    slots(importing, u.uachieved, hero, 'achievements',
        ({achievement, gender}) => enumIndex('achievement', achievement) * (gender === 'female' ? -1 : 1),
        signed => {
            const achievement = enumKey('achievement', Math.abs(signed));
            return achievement.startsWith('attained rank ') ? {achievement, gender:signed < 0 ? 'female' : 'male'} : {achievement};
        });
    for (const [target, key, field] of [[hero.riding, 'steed', 'usteed'], [hero.swallowing, 'stuckTo', 'ustuck']]) {
        if (importing) u[field] = target[key] ? lookup(entities.monsters, refId(target[key])) : 0;
        else if (u[field]) {
            const id = 'monster:' + u[field].m_id;
            target[key] = entityLink('monsters', id, entities.owner('monsters', id));
        }
    }
    if (importing) {
        // setworn tracks rings without a named property in uprops[0], outside the save table.
        for (const key of ['leftRing', 'rightRing']) {
            const ring = hero.equipment[key] && lookup(entities.objects, refId(hero.equipment[key]));
            if (ring && !views.advance(globals.objects, ring.otyp).oc_oprop) u.uprops[0].extrinsic |= ring.owornmask;
        }
        // bc_order: BCPOS_DIFFER 0, BCPOS_CHAIN 1 (chain on top), BCPOS_BALL 2.
        if (!suspended) u.bc_order = 1 + (punishment.displayOrder ?? []).indexOf('ball');
    }
    return hero;
}

export function transferSpells(book, hero, importing) {
    if (!importing) hero.spells = [];
    for (let i = 0; i < book.length; i++) {
        const slot = book[i];
        if (importing) {
            const spell = hero.spells[i];
            slot.sp_id = spell ? enumIndex('object', spell.spell) : 0;
            slot.sp_lev = spell?.level ?? 0;
            slot.sp_know = spell?.knowledge ?? 0;
        } else if (slot.sp_id) hero.spells.push({spell:enumKey('object', slot.sp_id), level:slot.sp_lev, knowledge:slot.sp_know});
    }
}
