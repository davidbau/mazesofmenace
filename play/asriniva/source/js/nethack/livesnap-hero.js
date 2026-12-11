import { createNativeRecordViews } from './native/record-views.js';
import { transferAppearance, typeIndex, typeKey } from './livesnap-entities.js';
import { glyphRecord, glyphNumber } from './livesnap-glyph.js';
import { enums, enumKey, enumIndex, savedLedger } from './livesnap-state.js';

const attributes = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma'];
export const hungerCategories = ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted', 'starved'];
const traps = ['none', 'bear trap', 'pit', 'web', 'lava', 'embedded in floor', 'buried ball'];
const equipment = {primaryWeapon:'uwep',secondaryWeapon:'uswapwep',quiver:'uquiver',armor:'uarm',
    cloak:'uarmc',helmet:'uarmh',shield:'uarms',gloves:'uarmg',boots:'uarmf',shirt:'uarmu',
    amulet:'uamul',leftRing:'uleft',rightRing:'uright',facewear:'ublindf',skin:'uskin'};

// The source names and wire keys below apply in both directions. Prefixes
// describe the schema encoding of an individual scalar (boolean or decimal).
function scalars(c, out, mapping, writing) {
    for (const pair of mapping.split(' ')) {
        let [key, field] = pair.split(':');
        field ??= key;
        const mode = field[0];
        if (mode === '?' || mode === '$') field = field.slice(1);
        if (!(field in c)) throw Error('Missing NetHack hero field ' + field);
        if (writing) {
            if (mode === '?') c[field] = Number(!!out[key]);
            else writeNumber(c, field, out[key] ?? 0, key);
        } else if (mode === '?') { if (c[field]) out[key] = true; }
        else out[key] = mode === '$' ? String(c[field]) : Number(c[field]);
    }
}
function writeNumber(c, field, value, key) {
    c[field] = typeof c[field] === 'bigint' ? BigInt(value) : Number(value);
    if (typeof value === 'string' ? BigInt(c[field]) !== BigInt(value) : Number(c[field]) !== value)
        throw Error('Invalid Livesnap hero ' + key + ' outside native range');
}

export function transferHero(environment, saved, entities, suspended) {
    const { ctypes, memory, requireGlobal } = environment;
    const views = createNativeRecordViews(environment);
    const global = (name,type) => views.record(type, requireGlobal(name));
    const u = suspended ? views.record('struct you',environment.address(suspended.gmst_ubak)) : global('u','struct you');
    const writing = saved !== undefined;
    const hero = saved ?? {};
    function group(key, c, mapping) {
        const out = hero[key] ??= {};
        scalars(c, out, mapping, writing);
        return out;
    }
    function coord(c, out, key, x, y) {
        if (writing) {
            writeNumber(c, x, out[key][0], key);
            writeNumber(c, y, out[key][1], key);
        } else out[key] = [c[x],c[y]];
    }
    function list(c, out, key) {
        if (writing) {
            if (out[key].length !== c.length) throw Error('Invalid Livesnap hero '+key+' length');
            for (let i=0;i<c.length;i++) writeNumber(c, i, out[key][i], key);
        } else out[key]=Array.from({length:c.length},(_,i)=>Number(c[i]));
    }
    function choice(c,field,out,key,values) {
        if (writing) {
            const index = values.indexOf(out[key]);
            if(index<0) throw Error('Unknown '+key+' '+out[key]);
            c[field]=index;
        } else out[key]=values[c[field]];
    }
    function species(c,field,out,key,optional=false) {
        if(writing)c[field]=out[key] ? typeIndex(environment,'monster',out[key]) : -1;
        else if(!optional || c[field]>=0)out[key]=typeKey(environment,'monster',c[field]);
    }
    function level(c,key) {
        if (writing) {
            const ledger=saved[key] == null ? 0 : savedLedger(environment,saved[key]);
            c.dnum=ledger ? environment.resolve('ledger_to_dnum')(ledger) : 0;
            c.dlevel=ledger ? environment.resolve('ledger_to_dlev')(ledger) : 0;
        } else if(c.dlevel)hero[key]='level:'+environment.resolve('ledger_no')(c.address);
    }
    coord(u,hero,'position','ux','uy');
    coord(u,hero,'previousPosition','ux0','uy0');
    level(u.uz,'level'); level(u.uz0,'previousLevel'); level(u.ucamefrom,'cameFromLevel');
    if(writing ? hero.destinationLevel : u.utotype)level(u.utolev,'destinationLevel');
    const context=global('svc','struct instance_globals_saved_c').context;
    if(!suspended && (writing ? hero.travelTarget : context.travel))coord(u,hero,'travelTarget','tx','ty');
    const transition=hero.destinationType ??= {};
    const mechanisms = {0:'ordinary',1:'stairs',2:'falling',4:'portal'};
    if (writing) u.utotype = Number(Object.keys(mechanisms).find(k=>mechanisms[k]===transition.mechanism))
        | (transition.removePortal ? 16 : 0) | (transition.deferred ? 32 : 0);
    else {
        transition.mechanism=mechanisms[u.utotype & 15];
        if(!transition.mechanism || (u.utotype&~55)) throw Error('Invalid hero transition '+u.utotype);
        if(u.utotype&16)transition.removePortal=true;
        if(u.utotype&32)transition.deferred=true;
    }
    scalars(u,hero,'corridorTurnBias:last_str_turn movementPoints:umovement mortality:umortality moneyAtStart:$umoney0 vaultTurns:uinvault sleepStartMove:$usleep confuseMonsterCharges:umconf creamBlindnessTurns:ucreamed lastCleansedMove:$ucleansed moved:?umoved inWater:?uinwater buried:?uburied undetected:?uundetected canSenseUnsafeFood:?uedibility',writing);
    group('direction',u,'dx dy dz');
    group('health',u,'current:uhp maximum:uhpmax peakMaximum:uhppeak');
    group('energy',u,'current:uen maximum:uenmax peakMaximum:uenpeak');
    const xp=group('experience',u,'currentLevel:ulevel highestRecoverableLevel:ulevelmax highestLevelEver:ulevelpeak experiencePoints:$uexp scoreExperience:$urexp');
    list(u.uhpinc,xp,'levelHpGains');list(u.ueninc,xp,'levelEnergyGains');
    group('visionRanges',u,'night:nv_range xray:xray_range unblindTelepathy:unblind_telepat_range');
    group('luck',u,'base:uluck carriedBonus:moreluck');
    group('combatBonuses',u,'toHit:uhitinc damage:udaminc armorClass:uac spellProtection:uspellprot spellProtectionInterval:uspmtime spellProtectionRemaining:usptime');
    group('prayer',u,'blessing:ublessed blessingCooldown:ublesscnt godAnger:ugangr artifactGifts:ugifts demigodTurns:udg_cnt invulnerable:?uinvulnerable');
    const hs=group('hunger',u,'nutrition:uhunger');
    choice(u,'uhs',hs,'category',hungerCategories);
    const align=group('alignment',u.ualign,'record abuse');
    for(const [key,c,field] of [['type',u.ualign,'type'],['baseCurrent',u.ualignbase,0],['baseOriginal',u.ualignbase,1]]) {
        if(writing)c[field]=enumIndex('alignment',align[key]);else align[key]=enumKey('alignment',c[field]);
    }
    choice(u,'uhandedness',hero,'handedness',['right-handed','left-handed']);
    group('roleplay',u.uroleplay,'blind:?blind nudist:?nudist deaf:?deaf pauper:?pauper rerollEnabled:?reroll bonesFilesLoaded:numbones rerollsUsed:numrerolls');
    group('conduct',u.uconduct,'animalFood:unvegetarian animalProduct:unvegan food gnostic weaponHits:weaphit kills:killer literate objectPolymorphs:polypiles selfPolymorphs:polyselfs wishes artifactWishes:wisharti historicElbereth:hf_reserved1 sokobanCheats:sokocheat petsObtained:pets reserved1 reserved2 reserved3 reserved4');
    group('events',u.uevent,'minorOracle:?minor_oracle majorOracle:?major_oracle readTribute:?read_tribute questCalled:?qcalled questExpelled:?qexpelled questCompleted:?qcompleted castleTuneKnowledge:uheard_tune openedCastleDrawbridge:?uopened_dbridge invoked:?invoked enteredGehennom:?gehennom_entered handOfElbereth:uhand_of_elbereth demigod:?udemigod vibratingSquare:?uvibrated ascended:?ascended amuletWish:?amulet_wish');
    group('possessions',u.uhave,'amulet:?amulet bell:?bell book:?book candelabrum:?menorah questArtifact:?questart');
    const pol=group('polymorph',u,'currentHp:mh maximumHp:mhmax remainingTurns:mtimedone');
    species(u,'umonster',pol,'baseSpecies');species(u,'umonnum',pol,'currentSpecies');
    species(u,'mcham',pol,'chameleonBaseSpecies',true);species(u,'ulycn',hero,'lycanthropeSpecies',true);
    species(u,'ugrave_arise',hero,'graveAriseSpecies',true);
    choice(u,'mfemale',pol,'savedHumanGender',['male','female']);
    hero.attributes ??= {}; pol.savedHumanCurrentAttributes ??= {}; pol.savedHumanMaximumAttributes ??= {};
    for(const [i,key] of attributes.entries()){
        const values=hero.attributes[key] ??= {};
        for(const [name,field] of Object.entries({current:'acurr',maximum:'amax',bonus:'abon',exercise:'aexe',temporary:'atemp',temporaryTimeout:'atime'})){
            if(writing)writeNumber(u[field].a, i, values[name], name);else values[name]=u[field].a[i];
        }
        for(const [name,field] of [['savedHumanCurrentAttributes','macurr'],['savedHumanMaximumAttributes','mamax']]){
            if(writing)writeNumber(u[field].a, i, pol[name][key], name);else pol[name][key]=u[field].a[i];
        }
    }
    const properties=hero.properties ??= {};
    for(const {key,cIndex} of enums.property){
        const prop=properties[key] ??= {};
        scalars(u.uprops[cIndex],prop,'intrinsic:$intrinsic extrinsic:$extrinsic blocked:$blocked',writing);
    }
    const skills=group('skills',u,'slots:weapon_slots advances:skills_advanced twoWeaponing:?twoweap');
    skills.skills ??= {};
    for(const {key,cIndex} of enums.skill){
        scalars(u.weapon_skills[cIndex],skills.skills[key] ??= {},'current:skill maximum:max_skill advance',writing);
    }
    if (writing) {
        const history = skills.advancementHistory ?? [];
        if (history.length !== skills.advances || history.length > u.skill_record.length)
            throw Error('Invalid Livesnap skill advancement history');
        history.forEach((key, i) => u.skill_record[i] = enumIndex('skill', key));
    } else if(u.skills_advanced)skills.advancementHistory=Array.from({length:u.skills_advanced},(_,i)=>enumKey('skill',u.skill_record[i]));
    const t=group('trap',u,'remainingTurns:utrap');
    if(!writing&&!u.utrap)t.kind='none';else choice(u,'utraptype',t,'kind',traps);
    group('riding',u,'gallopTurns:ugallop totalRidingTurns:$urideturns');
    group('swallowing',u,'active:?uswallow swallowedTurns:uswldtim');
    hero.rooms ??= {};
    for(const [key,field] of Object.entries({currentRooms:'urooms',previousRooms:'urooms0',enteredRooms:'uentered',currentShops:'ushops',previousShops:'ushops0',enteredShops:'ushops_entered',leftShops:'ushops_left'})){
        const slots=u[field];
        if(writing){
            const rooms=hero.rooms[key]??[];
            if(rooms.length>=slots.length) throw Error('Unterminated Livesnap room membership '+key);
            for(let i=0;i<slots.length;i++){
                slots[i]=i<rooms.length ? Number(rooms[i].slice(5))+3 : 0;
                if(i<rooms.length && (slots[i]<3 || rooms[i]!=='room:'+(slots[i]-3)))
                    throw Error('Invalid Livesnap room membership '+key);
            }
        }else {
            const rooms=[];for(let i=0;i<slots.length&&slots[i];i++)rooms.push('room:'+(slots[i]-3));
            if(rooms.length)hero.rooms[key]=rooms;
        }
    }
    const spellbook = suspended?.gmst_spl_book ?? global('svs','struct instance_globals_saved_s').spl_book;
    if(writing){
        if (hero.spells.length >= spellbook.length) throw Error('Invalid Livesnap spell list length');
        for(let i=0;i<spellbook.length;i++){
            const spell=hero.spells[i], slot=spellbook[i];
            slot.sp_id=spell ? enumIndex('object',spell.spell) : 0;
            if (spell && !slot.sp_id) throw Error('Invalid Livesnap empty learned spell');
            writeNumber(slot, 'sp_lev', spell?.level ?? 0, 'spell level');
            writeNumber(slot, 'sp_know', spell?.knowledge ?? 0, 'spell knowledge');
        }
    }else{
        hero.spells=[];
        for(const spell of spellbook){if(!spell.sp_id)break;hero.spells.push({spell:enumKey('object',spell.sp_id),level:spell.sp_lev,knowledge:spell.sp_know});}
    }
    // Entity references are reconnected after both owning parts have allocated their objects.
    if(!writing && !suspended){
        hero.inventory=[];
        for(let obj=global('gi','struct instance_globals_i').invent;obj;obj=obj.nobj)hero.inventory.push('object:'+obj.o_id);
        hero.equipment={};
        for(const [key,name] of Object.entries(equipment)){
            const at=Number(memory.view.getBigUint64(requireGlobal(name),true));
            if(at)hero.equipment[key]={$ref:'#/entities/objects/object:'+views.record('struct obj',at).o_id};
        }
        if(global('gu','struct instance_globals_u').unweapon)hero.equipment.showBashingReminder=true;
    }
    const monster=global('gy','struct instance_globals_y').youmonst;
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
    if(writing) {
        const entries=hero.achievements??[];
        if(entries.length>=u.uachieved.length || new Set(entries.map(row=>row.achievement)).size!==entries.length)
            throw Error('Invalid Livesnap achievement list');
        for(let i=0;i<u.uachieved.length;i++){
            const row=entries[i];
            if(row && (row.achievement.startsWith('attained rank ') ? !['male','female'].includes(row.gender) : row.gender!=null))
                throw Error('Invalid Livesnap achievement gender');
            u.uachieved[i]=row?enumIndex('achievement',row.achievement)*(row.gender==='female'?-1:1):0;
        }
    } else {
        for(const signed of u.uachieved){
            if(!signed)break;
            const achievement=enumKey('achievement',Math.abs(signed)),row={achievement};
            if(achievement.startsWith('attained rank '))row.gender=signed<0?'female':'male';
            (hero.achievements??=[]).push(row);
        }
    }
    const l=global('svl','struct instance_globals_saved_l').level;
    function entityRef(target,key,node,pool) {
        if(!writing&&node){
            const id=pool==='monsters'?'monster:'+node.m_id:'object:'+node.o_id;
            const part=pool==='monsters'||node.where===1?hero.level:'';
            target[key]={$ref:part+'#/entities/'+pool+'/'+id};
        }
        if(!writing||!target[key])return 0;
        const id=target[key].$ref.split('/').at(-1),resolved=entities?.[pool].get(id);
        if(!resolved)throw Error('Missing hero reference '+id);
        return resolved;
    }
    for(const [target,key,field] of [[hero.riding,'steed','usteed'],[hero.swallowing,'stuckTo','ustuck']]){
        const node=entityRef(target,key,u[field],'monsters');
        if(writing)u[field]=node;
    }
    if(suspended) return hero; // Equipment comes from the sequestered inventory's worn masks.
    const pieces={};
    for(const [key,name] of [['ball','uball'],['chain','uchain']]){
        const at=requireGlobal(name), ptr=Number(memory.view.getBigUint64(at,true));
        const node=views.record('struct obj',ptr);
        const installed=entityRef(punishment,key,node,'objects');
        pieces[key]=writing?installed:node;
        if(writing)environment.transport.storePointer(at,environment.address(installed));
    }
    const order=[];
    if(pieces.ball&&pieces.chain&&pieces.ball.where===1&&pieces.chain.where===1&&
            pieces.ball.ox===pieces.chain.ox&&pieces.ball.oy===pieces.chain.oy){
        for(let p=l.objects[pieces.ball.ox][pieces.ball.oy];p;p=p.v.v_nexthere)
            if(p.o_id===pieces.ball.o_id||p.o_id===pieces.chain.o_id)order.unshift(p.o_id===pieces.ball.o_id?'ball':'chain');
    }
    if(writing){
        const savedOrder=punishment.displayOrder??[];
        if(order.length===1 || savedOrder.length!==order.length || savedOrder.some((piece,i)=>piece!==order[i]))
            throw Error('Inconsistent Livesnap punishment display order');
        u.bc_order=order.length===0?0:order[1]==='chain'?1:2;
    } else if(order.length) punishment.displayOrder=order;
    return hero;
}
