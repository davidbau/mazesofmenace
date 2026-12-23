import { transferAppearance, index, label, typeIndex, typeKey } from './livesnap-entities.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { transferSlots, refId, entityLink, lookup, roomIndex, defs, distinct, coord, transferBits, flagFields, recordFields, scalars, writeNumber, invalidState, enums, enumKey, enumIndex, transferLevel } from './livesnap-state.js';

const heroFields = recordFields('hero', `umoved last_str_turn umovement umortality umoney0 uinvault usleep umconf ucreamed
    uinwater uedibility ucleansed uburied uundetected`);
const experienceFields = recordFields('heroExperience', `ulevel ulevelmax ulevelpeak uexp urexp`);
const combatFields = recordFields('combatBonuses', `uhitinc udaminc uac uspellprot usptime uspmtime`);
const prayerFields = recordFields('prayerState', `ugangr ugifts ublessed ublesscnt uinvulnerable udg_cnt`);
const roleplayFields = recordFields('roleplayState', `blind nudist deaf pauper reroll numbones numrerolls`);
const conductFields = recordFields('conductState', `unvegetarian unvegan food gnostic weaphit killer literate polypiles polyselfs wishes
    wisharti hf_reserved1 sokocheat pets reserved1 reserved2 reserved3 reserved4`);

const eventFields = flagFields('heroEventState', `minor_oracle major_oracle read_tribute qcalled qexpelled qcompleted
    uopened_dbridge invoked gehennom_entered udemigod uvibrated ascended
    amulet_wish`).main;
// The pinned v1 schema lists these in native A_STR through A_CHA order.
const attributes = defs.attributes.required;
export const hungerCategories = defs.hungerState.properties.category.enum;
const traps = defs.heroTrapState.properties.kind.enum;
export function transferHero(environment, saved, entities, suspended) {
    const views = environment.views;
    const global = environment.globals;
    const u = suspended ? views.record('struct you',environment.address(suspended.gmst_ubak)) : global.u;
    const writing = saved !== undefined;
    const hero = saved ?? (suspended ? {} : entities.hero);
    function group(key, c, mapping) {
        const out = hero[key] ??= {};
        scalars(c, out, mapping, writing);
        return out;
    }
    function list(c, out, key) {
        if (writing) {
            if (out[key].length !== c.length) invalidState('hero '+key+' length');
            for (let i=0;i<c.length;i++) writeNumber(c, i, out[key][i], key);
        } else out[key]=Array.from({length:c.length},(_,i)=>Number(c[i]));
    }
    function choice(field,out,key,values) {
        if(writing)u[field]=index(values,out[key]);
        else out[key]=label(values,u[field]);
    }
    function species(field,out,key,optional=false) {
        if(writing)u[field]=out[key] ? typeIndex(environment,'monster',out[key]) : -1;
        else if(!optional || u[field]>=0)out[key]=typeKey(environment,'monster',u[field]);
    }
    function level(c,key) {
        transferLevel(environment,c,hero,key,writing);
    }
    coord(writing,u,hero,'position','ux','uy');
    coord(writing,u,hero,'previousPosition','ux0','uy0');
    level(u.uz,'level'); level(u.uz0,'previousLevel'); level(u.ucamefrom,'cameFromLevel');
    if(writing ? hero.destinationLevel : u.utotype)level(u.utolev,'destinationLevel');
    const context=global.svc.context;
    if(!suspended && (writing ? hero.travelTarget : context.travel))coord(writing,u,hero,'travelTarget','tx','ty');
    const transition=hero.destinationType ??= {};
    const bits=transferBits(writing,transition,writing?enumIndex('arrivalMask',transition.mechanism):u.utotype,
        16,'removePortal','deferred');
    if (writing) u.utotype=bits;
    else {
        transition.mechanism=enumKey('arrivalMask',bits & 15);
        if(bits&~55) throw Error('Invalid hero transition '+bits);
    }
    scalars(u,hero,heroFields,writing);
    group('direction',u,'dx dy dz');
    group('health',u,'current:uhp maximum:uhpmax peakMaximum:uhppeak');
    group('energy',u,'current:uen maximum:uenmax peakMaximum:uenpeak');
    const xp=group('experience',u,experienceFields);
    list(u.uhpinc,xp,'levelHpGains');list(u.ueninc,xp,'levelEnergyGains');
    group('visionRanges',u,'night:nv_range xray:xray_range unblindTelepathy:unblind_telepat_range');
    group('luck',u,'base:uluck carriedBonus:moreluck');
    group('combatBonuses',u,combatFields);
    group('prayer',u,prayerFields);
    const hs=group('hunger',u,'nutrition:uhunger');
    choice('uhs',hs,'category',hungerCategories);
    const align=group('alignment',u.ualign,'record abuse type:type:alignment');
    for(const [i,key] of ['baseCurrent','baseOriginal'].entries()){
        if(writing)u.ualignbase[i]=enumIndex('alignment',align[key]);
        else align[key]=enumKey('alignment',u.ualignbase[i]);
    }
    choice('uhandedness',hero,'handedness',['right-handed','left-handed']);
    group('roleplay',u.uroleplay,roleplayFields);
    group('conduct',u.uconduct,conductFields);
    group('events',u.uevent,eventFields + ' castleTuneKnowledge:uheard_tune handOfElbereth:uhand_of_elbereth');
    group('possessions',u.uhave,'?amulet ?bell ?book candelabrum:?menorah questArtifact:?questart');
    const pol=group('polymorph',u,'currentHp:mh maximumHp:mhmax remainingTurns:mtimedone');
    species('umonster',pol,'baseSpecies');species('umonnum',pol,'currentSpecies');
    species('mcham',pol,'chameleonBaseSpecies',true);species('ulycn',hero,'lycanthropeSpecies',true);
    species('ugrave_arise',hero,'graveAriseSpecies',true);
    choice('mfemale',pol,'savedHumanGender',['male','female']);
    hero.attributes ??= {}; pol.savedHumanCurrentAttributes ??= {}; pol.savedHumanMaximumAttributes ??= {};
    for(const [i,key] of attributes.entries()){
        const values=hero.attributes[key] ??= {};
        // The human backup transposes the wire keys, but uses the same native arrays.
        for(const [row,name,field] of [
            [values,'current','acurr'],[values,'maximum','amax'],[values,'bonus','abon'],
            [values,'exercise','aexe'],[values,'temporary','atemp'],[values,'temporaryTimeout','atime'],
            [pol.savedHumanCurrentAttributes,key,'macurr'],[pol.savedHumanMaximumAttributes,key,'mamax']]){
            if(writing)writeNumber(u[field].a,i,row[name],name);
            else row[name]=u[field].a[i];
        }
    }
    const skills=group('skills',u,'slots:weapon_slots advances:skills_advanced twoWeaponing:?twoweap');
    for(const [entries,table,native,fields] of [
        [enums.property,hero.properties??={},u.uprops,'$intrinsic $extrinsic $blocked'],
        [enums.skill,skills.skills??={},u.weapon_skills,'current:skill maximum:max_skill advance']
    ])for(const {key,cIndex} of entries)
        scalars(native[cIndex],table[key]??={},fields,writing);
    if (writing) {
        const history = skills.advancementHistory ?? [];
        if (history.length !== skills.advances || history.length > u.skill_record.length)
            invalidState('skill advancement history');
        history.forEach((key, i) => u.skill_record[i] = enumIndex('skill', key));
    } else if(u.skills_advanced)skills.advancementHistory=Array.from({length:u.skills_advanced},(_,i)=>enumKey('skill',u.skill_record[i]));
    const t=group('trap',u,'remainingTurns:utrap');
    if(!writing&&!u.utrap)t.kind='none';else choice('utraptype',t,'kind',traps);
    group('riding',u,'gallopTurns:ugallop totalRidingTurns:$urideturns');
    group('swallowing',u,'active:?uswallow swallowedTurns:uswldtim');
    hero.rooms ??= {};
    for(const [key,field] of Object.entries({currentRooms:'urooms',previousRooms:'urooms0',enteredRooms:'uentered',currentShops:'ushops',previousShops:'ushops0',enteredShops:'ushops_entered',leftShops:'ushops_left'})){
        const slots=u[field];
        // Signed byte membership with ROOMOFFSET 3.
        const label='room membership '+key;
        transferSlots(writing,slots,hero.rooms,key,
            id=>roomIndex(id,125,label)+3, n=>'room:'+(n-3), label);
    }
    transferSpells(suspended?.gmst_spl_book ?? global.svs.spl_book,hero,writing);
    const monster=global.gy.youmonst;
    if(suspended) {
        if(!writing) pol.appearance={kind:'self',value:null};
    }
    else {
        if(!writing)pol.appearance={};
        transferAppearance(environment,monster,pol.appearance,writing);
    }
    const punishment=group('punishment',u,'feltMask:bc_felt');
    for(const [key,field] of [['ballUnderlyingGlyph','bglyph'],['chainUnderlyingGlyph','cglyph']]){
        if(writing)u[field]=glyphNumber(punishment[key]);else punishment[key]=glyphRecord(u[field]);
    }
    const ailments=['food poisoning','illness'];
    if(writing)u.usick_type=(hero.sicknessKinds??[]).reduce((mask,key)=>mask|1<<ailments.indexOf(key),0);
    else if(u.usick_type)hero.sicknessKinds=ailments.filter((_,i)=>u.usick_type&(1<<i));
    if(writing && !distinct((hero.achievements??[]).map(row=>row.achievement))) invalidState('achievement list');
    transferSlots(writing,u.uachieved,hero,'achievements',({achievement,gender})=>{
        if(achievement.startsWith('attained rank ') ? !['male','female'].includes(gender) : gender!=null)
            invalidState('achievement gender');
        return enumIndex('achievement',achievement)*(gender==='female'?-1:1);
    },signed=>{
        const achievement=enumKey('achievement',Math.abs(signed));
        return achievement.startsWith('attained rank ') ? {achievement,gender:signed<0?'female':'male'} : {achievement};
    },'achievement list');
    for(const [target,key,field] of [[hero.riding,'steed','usteed'],[hero.swallowing,'stuckTo','ustuck']]){
        if(writing)u[field]=target[key] ? lookup(entities.monsters,refId(target[key])) : 0;
        else if(u[field]){
            const id='monster:'+u[field].m_id;
            target[key]=entityLink('monsters',id,entities.owner('monsters',id));
        }
    }
    // setworn tracks rings without a named property in slot zero, outside the save table.
    if (writing) for (const key of ['leftRing','rightRing']) {
        const ring = hero.equipment[key] && lookup(entities.objects,refId(hero.equipment[key]));
        if (ring && !views.advance(global.objects,ring.otyp).oc_oprop)
            u.uprops[0].extrinsic |= ring.owornmask;
    }
    // BCPOS_DIFFER is zero, BCPOS_CHAIN is one and BCPOS_BALL is two.
    if(writing && !suspended)u.bc_order=1+(punishment.displayOrder??[]).indexOf('ball');
    return hero;
}

export function transferSpells(book,hero,writing) {
    if (!writing) hero.spells=[];
    else if (hero.spells.length>=book.length) invalidState('spell list length');
    for (let i=0;i<book.length;i++) {
        const slot=book[i];
        if (writing) {
            const spell=hero.spells[i];
            slot.sp_id=spell ? enumIndex('object',spell.spell) : 0;
            if (spell && !slot.sp_id) invalidState('empty learned spell');
            if (spell && (slot.sp_id<enumIndex('object','spellbook of dig') ||
                slot.sp_id>=enumIndex('object','spellbook of blank paper'))) invalidState('learned spell type');
            writeNumber(slot,'sp_lev',spell?.level??0,'spell level');
            writeNumber(slot,'sp_know',spell?.knowledge??0,'spell knowledge');
        } else if (slot.sp_id) {
            hero.spells.push({spell:enumKey('object',slot.sp_id),level:slot.sp_lev,knowledge:slot.sp_know});
        }
    }
}
