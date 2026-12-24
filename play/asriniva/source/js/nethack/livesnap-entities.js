import { readSavedTerrain, writeSavedTerrain } from './livesnap-level.js';
import { emptyExtra, punishmentOrder, refId, entityLink, lookup, roomIndex, writeCString, snap, nativeSpelling, portableText, textLabel, textSpelling, coord, transferBits, writeNumber, scalars, entityNumber, invalidState, enums, enumMask, maskKeys, objectTypes, enumIndex, enumKey, decodeNativeText, nativeLevel, transferLevel, invalid } from './livesnap-state.js';

const guardFields = `restoreCursor:fcbeg
    constructedLength:fcend
    warningCount:warncnt
    dropGoldDemandCount:dropgoldcnt
    released:?gddone
    witnessFlags:$witness`;
const priestFields = `cheapskateCount:cheapskate_count
    lastIntoneMove:$intone_time
    lastEnterMove:$enter_time
    lastHostileMove:$hostile_time
    lastPeacefulMove:$peaceful_time
    shrineAlignment:shralign:alignment`;
const shopFields = `robbed:$robbed
    credit:$credit
    debit:$debit
    loan:$loan
    following:?following
    surcharge:?surcharge
    dismissKops:?dismiss_kops
    breakSequence:break_seq
    sequenceWasPeaceful:?seq_peaceful
    visitCount:visitct
    shopType:shoptype:roomType`;

const losses = ['none', 'other', 'dropped', 'stolen', 'destroyed'];
const speeds = ['normal', 'slowed', 'fast'];
const genders = ['unspecified', 'female', 'male', 'neuter'];
const equipmentSlots = {
    primaryWeapon:'uwep', secondaryWeapon:'uswapwep', quiver:'uquiver', armor:'uarm', cloak:'uarmc',
    helmet:'uarmh', shield:'uarms', gloves:'uarmg', boots:'uarmf', shirt:'uarmu', amulet:'uamul',
    leftRing:'uleft', rightRing:'uright', facewear:'ublindf', skin:'uskin', ball:'uball', chain:'uchain'
};
const objectFields = `quantity:$quan
    weight:owt
    age:$age
    wornMask:$owornmask
    nutritionRemaining:oeaten
    timersAttached:timed
    blessed:?blessed
    cursed:?cursed
    knownExact:?known
    knownDescription:?dknown
    knownBuc:?bknown
    knownErosionProof:?rknown
    knownContents:?cknown
    knownLock:?lknown
    knownTrap:?tknown
    unpaid:?unpaid
    noCharge:?no_charge
    lit:?lamplit
    greased:?greased
    globby:?globby
    pickedUpPreviously:?pickup_prev
    ghostly:?ghostly`;
const monBools = `female:?female
    invisible:?minvis
    invisibilityBlocked:?invis_blkd
    intrinsicallyInvisible:?perminvis
    cancelled:?mcan
    buried:?mburied
    undetected:?mundetected
    canSee:?mcansee
    revived:?mrevived
    cloned:?mcloned
    vengeful:?mavenge
    fleeing:?mflee
    sleeping:?msleeping
    stunned:?mstun
    canMove:?mcanmove
    confused:?mconf
    peaceful:?mpeaceful
    trapped:?mtrapped
    leashed:?mleashed
    shopkeeper:?isshk
    minion:?isminion
    vaultGuard:?isgd
    priest:?ispriest
    wizard:?iswiz
    temporarilyLit:?mtemplit
    everSeen:?meverseen
    currentlySpotted:?mspotted
    wandExperienced:?mwandexp
    generatedWithLevel:?mgenmklev`;
const monsterFields = `hitPoints:mhp
    maximumHitPoints:mhpmax
    level:m_lev
    alignmentValue:malign
    movement:movement
    lastMove:$mlstmv
    specialCooldown:mspec_used
    eatingTurns:meating
    tameness:mtame
    fleeTurns:mfleetim
    blindTurns:mblinded
    frozenTurns:mfrozen
    strategy:$mstrategy
    trapKnowledge:$mtrapseen
    intrinsicResistances:$mintrinsics
    extrinsicResistances:$mextrinsics
    observedHeroResistances:$seen_resistance
    wornMask:$misc_worn_check
    weaponPreference:weapon_check:weaponCheck`;
const petFields = `lastDropMove:$droptime
    lastDropDistance:dropdist
    apport:apport
    lastWhistleMove:$whistletime
    hungryAtMove:$hungrytime
    abuse:abuse
    revivals:revivals
    maximumHpPenalty:mhpmax_penalty
    heroTriedToKill:?killed_by_u`;
const conditionFields = `primaryDamage:oeroded
    secondaryDamage:oeroded2
    damageProof:?oerodeproof
    rechargeCount:recharged
    locked:?olocked
    broken:?obroken
    hazardActive:?otrapped`;
const where = ['free','floor','contained','hero-inventory','monster-inventory','migrating','buried','shop-bill',null,'deleted'];
const equipmentRef = id => entityLink('objects',id);
const objId = node => 'object:' + node.o_id;
const monId = node => 'monster:' + node.m_id;
function numericId(id, prefix) {
    return entityNumber(id,prefix) || invalidState('entity ID ' + id);
}
export function label(labels, value) {
    return labels[value] ?? unsupported('native entity value ' + value);
}
export function index(labels, value, field = 'entity value') {
    const i = labels.indexOf(value);
    if (i < 0) unsupported(field+' '+value);
    return i;
}
function unsupported(name) { throw Error('Unsupported Livesnap ' + name); }
export function nativeTextBytes(row, key, name, limit, fallback) {
    if (!Object.hasOwn(row.extensions ?? {},key)) return;
    const spelling = row.extensions[key], label = textLabel(key);
    if (name == null || !spelling || Object.keys(spelling).length !== 1) unsupported(label);
    return textSpelling(spelling.bytes,name,limit,fallback) ?? unsupported(label);
}
function importGivenName(env,row,key,original) {
    const name=row.extra.givenName;
    // Older saves can also spell out the configured pet's exact bytes.
    const raw=nativeTextBytes(row,key,name,63,original && name?.includes('\uFFFD') && decodeNativeText(original)===name ? '' : undefined);
    if(name==null)return 0;
    if(name.includes('\0'))unsupported('given name containing NUL');
    return env.memory.cstring(raw ?? nativeSpelling(name,original));
}
function exportGivenName(env,row,pointer,key,original) {
    row.extra.givenName=portableText(env.memory.readString(pointer),bytes => (row.extensions??={})[key]={bytes},original);
}
export function levelAddress(env,dnum,dlevel){
    const d=env.globals.svd.dungeons[dnum],ledger=d.ledger_start+dlevel;
    return {levelId:'level:'+ledger,ledger,depth:d.depth_start+dlevel-1,dungeon:env.dungeonKeys?.[dnum]??env.memory.readString(d.dname.address)};
}
const MIGR_NOBREAK=1024, MIGR_ARRIVAL_MASK=MIGR_NOBREAK-1, MIGR_LEFTOVERS=8192n;
const MON_OFFMAP=1, MON_DETACH=2, MON_MIGRATING=4, MON_LIMBO=8, MON_BUBBLEMOVE=16, MON_TRANSIT_FLAGS=0x1f0;
function migrateObject(env,c,p,writing){
    const bits=transferBits(writing,p,writing?enumIndex('migrationArrival',p.arrival):Number(c.owornmask),
        MIGR_NOBREAK,'doNotBreak','doNotScatter','toSpecies','leftovers');
    if(writing){
        [c.ox,c.oy]=p.destination?nativeLevel(env,p.destination.levelId):[0,0];
        [c.omigr_from_dnum,c.omigr_from_dlevel]=nativeLevel(env,p.migrationOrigin.levelId);
        c.owornmask=BigInt(bits);
        if(p.toSpecies)c.corpsenm=enumMask('migrationTrait',p.migrationTraits);
    }else{
        if(c.oy)p.destination=levelAddress(env,c.ox,c.oy);else p.destination=null;
        p.migrationOrigin=levelAddress(env,c.omigr_from_dnum,c.omigr_from_dlevel);
        p.arrival=enumKey('migrationArrival',bits&MIGR_ARRIVAL_MASK);
        if(p.toSpecies)p.migrationTraits=maskKeys('migrationTrait',c.corpsenm);
    }
}
export function typeIndex(env,group,key){
    return env.extensionTypes?.find(group,key)?.cIndex ?? enumIndex(group,key);
}
export function typeKey(env,group,index){
    return env.extensionTypes?.find(group,index)?.key ?? enumKey(group,index);
}

// Values in native spe order. Omit the wire default, including ordinary lights (spe 1).
const countValues=[0,1,2,3,4,5,6,7], flags=[false,true];
const simpleState={
    towel:['wetness',countValues], candelabrum:['attachedCandles',countValues], 'stack variant':['stackVariant',countValues],
    'magic lamp':['djinniPresent',flags], venom:['createdByHero',flags],
    'light origin':['transformedFromSpecialLight',[true,false]],
    'special container':['specialContents',['ordinary',"Schrodinger's cat",'royal coffers']],
    'scare monster scroll':['pickupState',['untouched','picked up']],
    'mail scroll':['provenance',['normal','bones or wish','written']]
};

const requiredSpecies = ['corpse','statue','figurine'];
export const speciesObjects = [...requiredSpecies,'egg','tin'];
const maxSpe={corpse:3,figurine:3,statue:7,egg:2,tin:1,'candy wrapper':enums.candyWrapper.length};

function objectState(env, c, row, placement, writing) {
    const type = writing ? row.type : c.otyp;
    const def = env.extensionTypes?.find('object',type) ?? (writing ? objectTypes.byKey : objectTypes.byIndex).get(type);
    if (!def) unsupported('object type');
    if (writing) {
        c.otyp = def.cIndex;
        c.oclass = enumIndex('objectClass', def.class);
        c.where = index(where, placement.kind);
        c.o_id = numericId(row.id, 'object');
        c.how_lost = index(losses,row.lossReason,'lossReason');
        const letter = row.inventoryLetter.charCodeAt(0);
        if (letter === 0 || letter > 255) unsupported('inventory letter');
        c.invlet = letter || 0;
        c.oartifact = row.artifact ? typeIndex(env,'artifact',row.artifact) : 0;
        [c.ox,c.oy] = row.position ?? [0,0];
        if (row.propertiesMask !== '0') unsupported('object properties');
        const extra=row.extra;
        if ((row.globby && extra.associatedIdentity != null) || (extra.billingWeight != null &&
            (!row.globby || !Number.isInteger(extra.billingWeight) || extra.billingWeight < 1 || extra.billingWeight > 0xffffffff)))
            invalid('object billing weight or associated identity');
        const name = importGivenName(env,row,snap.objectBytes);
        if(name || extra.associatedIdentity || extra.billingWeight || extra.attachedMonster){
            c.oextra=env.invoke('newoextra');
            if(extra.attachedMonster){
                env.invoke('newomonst',c.address);
                monsterState(env,c.oextra.omonst,extra.attachedMonster,true,'remnant');
            }
            if(name)c.oextra.oname=name;
            c.oextra.omid=extra.associatedIdentity ? numericId(extra.associatedIdentity,'monster') : extra.billingWeight??0;
        }
    } else {
        Object.assign(row,{id:objId(c), type:def.key, placement, inventoryLetter:c.invlet ? String.fromCharCode(c.invlet & 255) : '',
            lossReason:label(losses,c.how_lost), propertiesMask:'0', condition:{}, extra:{}});
        if (placement.kind === 'floor' || placement.kind === 'buried') row.position = [c.ox,c.oy];
        if (c.oartifact) row.artifact = typeKey(env,'artifact',c.oartifact);
        if (c.oextra?.omonst) {
            row.extra.attachedMonster = {};
            monsterState(env,c.oextra.omonst,row.extra.attachedMonster,false,'remnant');
        }
        if(c.oextra?.oname)exportGivenName(env,row,c.oextra.oname,snap.objectBytes);
        if(c.oextra?.omid){
            if(c.globby)row.extra.billingWeight=c.oextra.omid;
            else row.extra.associatedIdentity='monster:'+c.oextra.omid;
        }
    }
    scalars(c,row,objectFields,writing);
    const source=row.extra.givenName==null?'none':row.artifact?'artifact':row.ghostly?'bones':'player';
    if(!writing)row.nameSource=source;
    else if(row.nameSource!==source)unsupported('object name source');
    scalars(c,row.condition,conditionFields,writing);
    const kind = def.stateKind, migrating = placement.kind === 'migrating';
    if (writing && (row.condition.onIce ?? false) !== (kind === 'corpse' && c.recharged !== 0))
        unsupported('object recharge count or ice state');
    if (!writing && migrating) {
        migrateObject(env,c,placement,false);
        row.wornMask='0';
    }
    // Species-targeted delivery owns corpsenm until the object reaches its recipient.
    const residue = row.unmodeledState, history = row.extensions?.[snap.saddleHistory];
    const {toSpecies} = placement, required = requiredSpecies.includes(kind);
    if (toSpecies && (required || row.species != null ||
        row.tinContents === 'monster' || row.preparation != null || row.leashedMonster || row.novelIndex || row.fromSink ||
        residue?.corpsenm != null || history))
        unsupported('object state conflicts with species-targeted migration');
    const corpsenm = writing ? residue?.corpsenm : toSpecies ? -1 : c.corpsenm;
    const residual=name=>{ (row.unmodeledState??={})[name]=c[name]; };
    // True requires any raw value to agree with the named field.
    const modeled={spe:kind==='enchantment' || kind==='charges', usecount:kind==='novel' || kind==='spellbook study',
        corpsenm:kind==='novel' || row.leashedMonster, bypass:false};
    if(!writing){
        if(c.bypass)residual('bypass');
        if(c.usecount && !modeled.usecount)residual('usecount');
    }
    const baseType = def.baseIndex == null ? def.key : enumKey('object',def.baseIndex);
    for(const [name,field,meaningful] of [
        ['locked','olocked',['large box','chest','ice box'].includes(baseType)],
        ['broken','obroken',def.conditionSemantics.broken !== 'none'],
        ['hazardActive','otrapped',def.conditionSemantics.hazard !== 'none'],
    ]){
        modeled[field]=meaningful;
        if(!meaningful && c[field]){
            if(writing)unsupported('object condition '+name);
            delete row.condition[name];residual(field);
        }
    }
    // Reconstruct the overloaded field from the same defaults in both directions.
    let stored = -1;
    if (speciesObjects.includes(kind)) {
        // Module objects can start at NON_PM even when the wire requires a species.
        const fallback = required && def.baseIndex != null ? 0 : -1;
        if (writing) {
            if (row.species) stored = typeIndex(env,'monster',row.species);
            modeled.corpsenm = corpsenm >= 0 || stored !== fallback;
        } else {
            stored = corpsenm >= 0 ? corpsenm : fallback;
            if (stored >= 0) row.species = typeKey(env,'monster',stored);
        }
    } else if (row.globby && baseType.startsWith('glob of ')) stored = enumIndex('monster',baseType.slice(8));
    // Stock gems can start at zero or NON_PM. Both omit the field on the wire.
    else if (baseType==='boulder' || baseType==='loadstone'
        || (baseType===row.type && def.class==='gem' && (writing || corpsenm===0))) stored = 0;
    // A debug wish can exceed the type's range. Both directions must agree
    // on the visible state, including unprepared tins and the first wrapper.
    const simple=simpleState[kind], raw=writing ? residue?.spe : c.spe;
    const defaultSpe=Number(kind==='candy wrapper');
    const low=kind==='tin' && row.species ? -enums.tinPreparation.length : defaultSpe;
    const high=simple ? simple[1].length-1 : maxSpe[kind] ?? 0;
    const spe=raw>=low && raw<=high ? raw : defaultSpe;
    if (modeled.spe) {
        if (writing) writeNumber(c,'spe',row[kind] ?? 0,'object ' + kind,unsupported);
        else if (c.spe) row[kind] = c.spe;
    } else if (required || kind==='egg') {
        if (kind === 'egg') {
            if (writing && row.laidByHero && row.royalJellyUpgraded) unsupported('egg provenance');
            if (writing) c.spe = row.laidByHero ? 1 : row.royalJellyUpgraded ? 2 : 0;
            else if (spe) row[spe === 1 ? 'laidByHero' : 'royalJellyUpgraded'] = true;
        } else if (writing) c.spe = index(genders,row.gender ?? 'unspecified') + (row.historic ? 4 : 0);
        else {
            if (spe & 3) row.gender = genders[spe & 3];
            if (kind === 'statue' && spe & 4) row.historic = true;
        }
        if (!writing && kind === 'corpse' && c.recharged) row.condition.onIce = true;
    } else if (modeled.usecount) {
        scalars(c,row,'studyCount:usecount',writing,true);
        if (kind==='novel'){
            if(!writing && !toSpecies && corpsenm)row.novelIndex=corpsenm;
            stored=row.novelIndex??0;
        }
    } else if (kind === 'potion origin') {
        modeled.corpsenm = row.fromSink || corpsenm===1;
        if (!writing && corpsenm===1)row.fromSink=true;
        stored=Number(!!row.fromSink);
    } else if(kind==='tin'){
        if(writing){
            const {tinContents,preparation,species}=row;
            if (tinContents!=='spinach' && tinContents!==(species?'monster':'empty') ||
                preparation && tinContents!=='monster') unsupported('tin contents or preparation');
            c.spe=tinContents==='spinach' ? 1 : preparation ? -1-enumIndex('tinPreparation',preparation) : 0;
        }else{
            row.tinContents=spe===1?'spinach':row.species?'monster':'empty';
            if(spe<0)row.preparation=enumKey('tinPreparation',-spe-1);
        }
    } else if(kind==='fruit'){
        if(writing)c.spe=numericId(row.fruit,'fruit');
        else if(env.invoke('fruit_from_indx', c.spe))row.fruit='fruit:'+c.spe;
        else {
            row.fruit='fruit:'+env.globals.svc.context.current_fruit;
            residual('spe');
        }
    } else if(kind==='candy wrapper'){
        if(writing)c.spe=enumIndex('candyWrapper',row.wrapper);
        else row.wrapper=enumKey('candyWrapper',spe);
    } else if(kind==='leash'){
        if(!writing && !toSpecies && corpsenm && !(corpsenm===-1 && def.baseIndex!=null))
            row.leashedMonster=entityLink('monsters','monster:'+(corpsenm >>> 0));
        stored=row.leashedMonster ? numericId(refId(row.leashedMonster),'monster')|0 : 0;
    } else if(simple){
        const [key,values]=simple, fallback=kind==='light origin' ? false : values[0];
        if(writing)c.spe=index(values,row[key]??fallback);
        else if(values[spe]!==fallback)row[key]=values[spe];
    } else if (kind !== 'none') unsupported('object state ' + kind);
    if (!modeled.spe && kind!=='fruit') {
        if (!writing && raw!==spe) residual('spe');
        if (writing && raw!=null && c.spe!==spe) unsupported('object residue spe');
    }
    const saddle = baseType === 'saddle' && !toSpecies && !migrating;
    const wornBy = saddle && placement.kind === 'monster-inventory' && (c.owornmask & 0x100000n) && placement.monster.$ref;
    if (writing && Object.hasOwn(row.extensions ?? {},snap.saddleHistory)) {
        if (!saddle || !history?.formerCarrier || Object.keys(history).length !== 1 ||
            residue?.corpsenm != null || (wornBy && wornBy !== '#/entities/monsters/' + history.formerCarrier))
            unsupported('saddle carrier history');
        stored = numericId(history.formerCarrier,'monster')|0;
        if (stored === -1) unsupported('saddle carrier history');
    } else if (!writing && saddle && corpsenm && corpsenm !== -1) {
        const formerCarrier = 'monster:' + (corpsenm >>> 0);
        if (!wornBy || wornBy === '#/entities/monsters/' + formerCarrier) {
            (row.extensions??={})[snap.saddleHistory]={formerCarrier};
            stored=corpsenm;
        }
    }
    if (writing) {
        writeNumber(c,'corpsenm',stored,'object corpsenm');
        for (const [key,value] of Object.entries(residue ?? {})) {
            if (key === 'corpsenm' && baseType === 'boulder' && value) unsupported('boulder push flag');
            const label='object residue '+key;
            if (!Object.hasOwn(modeled,key) || (modeled[key] && value!==c[key])) unsupported(label);
            writeNumber(c,key,value,label,unsupported);
        }
        if(migrating)migrateObject(env,c,placement,true);
    } else if (!toSpecies && baseType !== 'boulder' && corpsenm !== stored) {
        // Migration traits and the temporary next_boulder flag have no raw wire value.
        residual('corpsenm');
    }
}
function monsterData(env,c){
    if(!c.mextra)c.mextra=env.invoke('newmextra');
    return c.mextra;
}
function monsterExtra(env,c,row,writing){
    const extra=row.extra;
    const G=env.globals, pet=G.svc.context;
    let original;
    if(c.m_id && c.m_id===pet.startingpet_mid){
        const species=typeKey(env,'monster',pet.startingpet_typ);
        const name=species==='kitten'?G.gc.catname:species==='little dog'?G.gd.dogname:species==='pony'?G.gh.horsename:null;
        if(name)original=env.memory.readString(name.address);
    }
    if(writing){
        const at=importGivenName(env,row,snap.monsterBytes,original);
        if(at)monsterData(env,c).mgivenname=at;
    }else if(c.mextra?.mgivenname)exportGivenName(env,row,c.mextra.mgivenname,snap.monsterBytes,original);
    function level(p,r,key){
        transferLevel(env,p,r,key,writing);
    }
    function room(p,field,r,key,bias=3){
        if(writing)p[field]=roomIndex(r[key],env.globals.svr.rooms.length,key+' outside native room IDs')+bias;
        else r[key]='room:'+(p[field]-bias);
    }
    for(const [key,field] of [['shopkeeper','eshk'],['priest','epri'],['minion','emin'],['pet','edog'],['bones','ebones'],['vaultGuard','egd']]){
        if(writing ? !extra[key] : !c.mextra?.[field])continue;
        const r=writing?extra[key]:(extra[key]={}),mx=monsterData(env,c);
        if(writing)mx[field]=env.views.allocate('struct '+field);
        const p=mx[field];
        if(writing){
            if(r.parentMonster!==row.id)throw Error('Invalid parent for '+key);
            p.parentmid=c.m_id;
        }else r.parentMonster=row.id;
        if(key==='pet'){
            scalars(p,r,petFields,writing);
            coord(writing,p.ogoal,r,'previousGoal');
            continue;
        }
        if(key==='vaultGuard'){
            scalars(p,r,guardFields,writing);
            level(p.gdlevel,r,'homeLevel');
            room(p,'vroom',r,'vaultRoom',0);
            coord(writing,p,r,'goal','gdx','gdy');
            coord(writing,p,r,'previousPosition','ogx','ogy');
            if(p.fcbeg<0 || p.fcbeg>p.fcend || p.fcend>p.fakecorr.length ||
                (writing && (r.fakeCorridor?.length??0)!==p.fcend))invalidState('vault corridor extent');
            for(let i=0;i<p.fcend;i++){
                const cell=p.fakecorr[i];
                if(writing){
                    const entry=r.fakeCorridor[i];
                    coord(writing,cell,entry,'position','fx','fy');
                    [cell.ftyp,cell.flags]=writeSavedTerrain(entry.state);
                }else (r.fakeCorridor??=[]).push({position:[cell.fx,cell.fy],state:readSavedTerrain(cell.ftyp,cell.flags)});
            }
            continue;
        }
        if(key==='bones'){
            if(writing)p.mnum=typeIndex(env,'monster',r.species);
            else r.species=typeKey(env,'monster',p.mnum);
            scalars(p.oldalign,r.oldAlignment??={},'record abuse type:type:alignment',writing);
            scalars(p,r,'role:role:role race:race:race experienceLevelAtDeath:deathlevel luck ?female ?demigod ?crowned',writing);
            continue;
        }
        if(key==='minion'){
            scalars(p,r,'alignment:min_align:alignment ?renegade',writing);continue;
        }
        if(key==='priest'){
            room(p,'shroom',r,'shrineRoom');
            coord(writing,p.shrpos,r,'shrinePosition');level(p.shrlevel,r,'shrineLevel');
            scalars(p,r,priestFields,writing);
            continue;
        }
        room(p,'shoproom',r,'shopRoom');
        coord(writing,p.shk,r,'homePosition');coord(writing,p.shd,r,'doorPosition');level(p.shoplevel,r,'shopLevel');
        scalars(p,r,shopFields,writing);
        for(const [name,f] of [['customerName','customer'],['shopkeeperName','shknam']]){
            const customer = name === 'customerName';
            const player = customer ? env.memory.readString(env.globals.svp.plname.address) : undefined;
            if(writing){
                let bytes=nativeSpelling(r[name],player);
                if(customer) bytes=nativeTextBytes(row,snap.customerBytes,r[name],p[f].length,bytes) ?? bytes;
                writeCString(env.memory,p[f],bytes,name);
            }else{
                const bytes=env.memory.readString(p[f].address);
                r[name]=customer ? portableText(bytes,raw => (row.extensions??={})[snap.customerBytes]={bytes:raw},player)
                    : decodeNativeText(bytes);
            }
        }
        const ptr=env.ctypes.locate('struct eshk',p.address,'bill_p').at;
        const view=env.memory.view;
        if(writing){
            p.billct=r.bill?.length??0;
            if(p.billct>p.bill.length)throw Error('Oversize shop bill');
            view.setBigInt64(ptr,r.occupancyRecheckPending?-1000n:BigInt(p.bill.address),true);
        }else if(view.getBigInt64(ptr,true)===-1000n)r.occupancyRecheckPending=true;
        for(let i=0;i<p.billct;i++){
            const b=p.bill[i],entry=writing?r.bill[i]:{};
            if(writing)b.bo_id=numericId(entry.objectId,'object');else entry.objectId='object:'+b.bo_id;
            scalars(b,entry,'usedUp:?useup unitPrice:$price usedQuantity:$bquan',writing);
            if(!writing)(r.bill??=[]).push(entry);
        }
    }
    transferAppearance(env,c,row.appearance,writing);
}

export function transferAppearance(env,c,a,writing){
    const kinds=['self','map feature','object','monster'];
    const kind=writing?index(kinds,a.kind):c.m_ap_type&7;
    const group=kind===1?'mapSymbol':kinds[kind];
    if(writing){
        c.m_ap_type=kind+(a.descriptionKnown?8:0);
        c.mappearance=kind?typeIndex(env,group,a.value):0;
    }else {
        a.kind=label(kinds,kind);a.value=kind?typeKey(env,group,c.mappearance):null;
        if(c.m_ap_type&8)a.descriptionKnown=true;
    }
    const object = kind === 2 ? env.extensions?.installed?.baseKey('object',a.value) ?? a.value : null;
    if(a.value==='altar'){
        if(writing)monsterData(env,c).mcorpsenm=enumIndex('alignmentMask',a.altarAlignment);
        else a.altarAlignment=enumKey('alignmentMask',c.mextra?.mcorpsenm??0);
    }else if(object==='slime mold'){
        if(writing)monsterData(env,c).mcorpsenm=numericId(a.fruit,'fruit');else a.fruit='fruit:'+c.mextra.mcorpsenm;
    }else if(speciesObjects.includes(object)){
        if(writing){if(a.objectSpecies)monsterData(env,c).mcorpsenm=typeIndex(env,'monster',a.objectSpecies);}
        else if(c.mextra&&c.mextra.mcorpsenm>=0)a.objectSpecies=typeKey(env,'monster',c.mextra.mcorpsenm);
    }
}
// Native wormno zero can mean no worm or a detached tail with no segments.
// Allocation identity survives Undo but cannot alias a later occupant of the address.
const emptyTails = new WeakSet();
function monsterPlacement(chain, state, hp) {
    if (state & MON_LIMBO) return 'limbo';
    if (chain === 'following' || chain === 'migrating') return chain;
    if (state & MON_DETACH) return hp <= 0 ? 'deleted' : 'detached';
    return state & MON_OFFMAP ? 'detached' : 'floor';
}
function monsterState(env, c, row, writing, chainKind='floor') {
    const remnant = chainKind === 'remnant';
    let state=Number(c.mstate);
    if (writing) {
        if (remnant && (row.inventory?.length || row.wielded || row.wormState.kind !== 'none'))
            throw Error('Invalid live inventory, weapon or worm on a monster remnant');
        c.m_id = remnant && row.id === 'monster:0' ? 0 : numericId(row.id,'monster');
        c.mnum = typeIndex(env,'monster',row.species);
        // get_mtraits supplies the species pointer when an object revives.
        if (!remnant) c.data = env.speciesAddress(c.mnum);
        c.cham = row.originalShapechangerSpecies ? typeIndex(env,'monster',row.originalShapechangerSpecies) : -1;
        c.mspeed = index(speeds,row.speed); c.permspeed = index(speeds,row.intrinsicSpeed);
    } else {
        Object.assign(row,{id:monId(c), species:typeKey(env,'monster',c.mnum), placement:monsterPlacement(chainKind, state, c.mhp),
            track:[],
            speed:label(speeds,c.mspeed), intrinsicSpeed:label(speeds,c.permspeed),
            appearance:{}, wormState:{kind:'none'}, transitState:{}, statuses:{}, extra:{}});
        if (c.cham >= 0) row.originalShapechangerSpecies = typeKey(env,'monster',c.cham);
    }
    if(writing ? row.position : c.mx || c.my) coord(writing,c,row,'position','mx','my');
    coord(writing,c.mgoal,row,'goal');
    // Migration reuses mux/muy and mtrack. Only one interpretation can survive a reload.
    const placementBits={floor:0,following:0,detached:MON_OFFMAP,deleted:MON_DETACH,migrating:MON_MIGRATING,
        limbo:MON_LIMBO|MON_MIGRATING}[row.placement];
    const migrating=!!(placementBits&MON_MIGRATING);
    state=transferBits(writing,row.transitState,writing?placementBits:state,
        MON_BUBBLEMOVE,'bubbleMoving','endgameFree','endgameMigrating','obliterate','stillArriving');
    if(writing){
        const residue=row.unmodeledState, raw=residue?.mstate??state;
        // monst.h reserves bits 0..9 and the three terrain-effect bits.
        if (residue && (Object.keys(residue).some(key=>key!=='mstate') || (raw & 0x700003ff)!==raw
            || ((raw^state)&MON_TRANSIT_FLAGS))) unsupported('monster state bits');
        // The chain can hide a missing MON_MIGRATING or a spurious detach.
        // MON_OFFMAP can legitimately survive displacement into limbo.
        if (Boolean(raw & MON_MIGRATING) !== migrating || (migrating && (raw & MON_DETACH))
            || ((raw & 0x200) && !row.statuses.vaultGuard)
            || monsterPlacement(chainKind, raw, row.hitPoints) !== row.placement)
            unsupported('monster placement conflicts with state bits');
        c.mstate=BigInt(raw);
        c.migflags=row.speciesLeftovers?MIGR_LEFTOVERS:0n;
    }else{
        // A living detached monster may have MON_DETACH instead of MON_OFFMAP, or both.
        if((state & ~MON_TRANSIT_FLAGS) !== placementBits)
            row.unmodeledState={mstate:state};
        if(c.migflags&MIGR_LEFTOVERS)row.speciesLeftovers=true;
    }
    const track=c.mtrack;
    if(migrating){
        if(writing && (row.track?.length || row.believedHeroPosition.some(Boolean)))
            invalidState('migration track or hero position');
        coord(writing,track[1],row,'preferredPosition');
        scalars(track[0],row,'arrivalMode:x:migrationArrival',writing);
        const origin=transferBits(writing,row,writing?0:track[0].y,1,'arrivingFromDeeperLevel','originWasWizardTower');
        if(writing){
            [c.mux,c.muy]=nativeLevel(env,row.destinationLevel);
            track[0].y=origin;
            [track[2].x,track[2].y]=nativeLevel(env,row.originLevel.levelId);
        }else{
            row.believedHeroPosition=[0,0];
            row.destinationLevel=levelAddress(env,c.mux,c.muy).levelId;
            row.originLevel=levelAddress(env,track[2].x,track[2].y);
        }
    }else{
        coord(writing,c,row,'believedHeroPosition','mux','muy');
        const count=writing ? row.track?.length ?? 0 : track.length;
        if(count && count!==track.length)invalidState('monster track length');
        for(let i=0;i<count;i++)coord(writing,track[i],row.track,i);
    }
    const worm=row.wormState, detached=migrating || row.placement==='following';
    const block=detached && env.memory.live.get(c.address);
    if(writing ? worm.kind!=='none' : c.wormno || emptyTails.has(block)){
        const kind=detached?'detached segments':'level worm';
        if(writing){
            if(worm.kind!==kind)invalidState(kind);
            c.wormno=worm.segmentCount??numericId(worm.wormId,'worm');
            if(!c.wormno)emptyTails.add(block);
        }else row.wormState=detached?{kind,segmentCount:c.wormno}:{kind,wormId:'worm:'+c.wormno};
    }
    monsterExtra(env,c,row,writing);
    scalars(c,row,monsterFields,writing);
    scalars(c,row.statuses,monBools,writing);
    if(writing && row.gearRecheckPending)c.misc_worn_check|=0x20000000n;
    else if(!writing && c.misc_worn_check&0x20000000n){
        row.gearRecheckPending=true;row.wornMask=String(c.misc_worn_check&~0x20000000n);
    }
}

function* chain(head, link) {
    const seen = new Set();
    for (let node=head; node; node=link(node)) {
        if (seen.has(node.address)) throw Error('Cycle in native entity list');
        seen.add(node.address);
        yield node;
    }
}
function restoreObject(env,row) {
    const obj = env.views.allocate('struct obj');
    objectState(env,obj,row,row.placement,true);
    return obj;
}

// Depth-first in native order. Save siblings before children so a deep
// container never needs a JavaScript call frame per object.
export function* objectTree(root) {
    const pending=[[root]];
    while(pending.length){
        const pair=pending.pop(), [obj,parent]=pair;
        yield pair;
        if(parent && obj.nobj)pending.push([obj.nobj,parent]);
        if(obj.cobj)pending.push([obj.cobj,obj]);
    }
}

// Rebuild only the designated container on a discarded level.
export function restoreStashTree(env, rows, root) {
    const box=restoreObject(env,root), pending=[[box,root]];
    while(pending.length){
        const [obj,row,index=0,last]=pending.pop();
        const ids=row.contents;
        if(!ids?.length)continue;
        const item=rows[ids[index]], child=restoreObject(env,item);
        child.v.v_ocontainer=obj;
        if(last)last.nobj=child;
        else obj.cobj=child;
        if(index+1<ids.length)pending.push([obj,row,index+1,child]);
        if(item.contents)pending.push([child,item]);
    }
    return box;
}

export function readEntities(env, levelId, {stashFilter,levelOnly=!!stashFilter,emptyEntityExtras,levelEntities={},levelOrdering={}}={}) {
    const {globals,views}=env, {gm}=globals;
    const level = globals.svl.level, globalEntities = {}, equipment = {}, punishment = {};
    const globalOrdering = {};
    const seenObjects = new Set(), cells = {};
    const stylus = !levelOnly && globals.svc.context.engraving.stylus?.address;
    const trap = !levelOnly && globals.gt.trapinfo;
    const trapAddress = trap && trap.tobj?.address;
    let engravingStylus, trapSetting;
    function objects(head, placement, entities=globalEntities) {
        const ids = [];
        for (const root of chain(head, o=>o.nobj)) {
            if (stashFilter && !stashFilter(root)) continue;
            // obfree can transfer a merged object's ID to the survivor.
            if (placement.kind==='deleted' && seenObjects.has(objId(root))) continue;
            for(const [obj,parent] of objectTree(root)){
                const id=objId(obj), row={};
                if(seenObjects.has(id))throw Error('Duplicate native object '+id);
                seenObjects.add(id);
                const container=parent && objId(parent);
                (container ? entities.objects[container].contents : ids).push(id);
                if (obj.address === stylus && env.memory.live.get(stylus) === env.engravingStylusAllocation)
                    engravingStylus = entityLink('objects',id,entities === levelEntities ? levelId : '');
                (entities.objects ??= {})[id] = row;
                const where=container ? {kind:'contained',container:equipmentRef(container)}
                    : typeof placement==='function'?placement(obj):placement;
                objectState(env,obj,row,where,false);
                if (where.kind === 'floor') cells[80*row.position[1]+row.position[0]] = row.position;
                if (obj.address === trapAddress && (row.type === 'beartrap' || row.type === 'land mine'))
                    trapSetting = {object:id,position:[trap.tx,trap.ty],remainingTurns:trap.time_needed,forceBungle:!!trap.force_bungle};
                const extra = emptyEntityExtras && obj.oextra;
                if (extra && !extra.oname && !extra.omonst && !extra.omailcmd && !extra.omid) emptyEntityExtras.push(id);
                if(obj.cobj)row.contents=[];
            }
        }
        return ids;
    }
    const free={kind:'free'};
    const suspendedInventory=levelOnly ? [] : objects(globals.gg.gmst_invent,free);
    const inventory = levelOnly ? [] : objects(globals.gi.invent,{kind:'hero-inventory'});
    for (const [list, head, kind] of [['floorObjects',level.objlist,'floor'],['buriedObjects',level.buriedobjlist,'buried']]) {
        if (head) levelOrdering[list] = objects(head,{kind,level:levelId},levelEntities);
    }
    // Only the roots are filtered. Each retained container owns its whole subtree.
    if (stashFilter) return {levelEntities};
    if (!levelOnly) {
        function loose(piece) {
            if (piece && piece.where===0 && !seenObjects.has(objId(piece))) objects(piece,free);
        }
        for (const [key,name] of Object.entries(equipmentSlots)) {
            const item=views.record('struct obj',env.transport.pointer(env.requireGlobal(name)));
            if (!item) continue;
            const id=objId(item);
            if (key==='ball' || key==='chain') {
                loose(item);
                punishment[key]=entityLink('objects',id,owner('objects',id));
            } else equipment[key]=equipmentRef(id);
        }
        for (const [piece,block] of env.looseObjects??[])
            if (env.memory.live.get(piece.address)===block) loose(piece);
        if (globals.gu.unweapon) equipment.showBashingReminder = true;
    }
    const lists=[[level.monlist,'floor','monsters',levelEntities,levelOrdering]];
    if(!levelOnly){
        lists.push([gm.migrating_mons,'migrating','migratingMonsters'],
            [gm.mydogs,'following','followersInTransit']);
        if(gm.migrating_objs)globalOrdering.migratingObjects=objects(gm.migrating_objs,()=>({kind:'migrating'}));
    }
    const wormSlots=[];
    for(const [head,placement,list,entities=globalEntities,ordering=globalOrdering] of lists){
        for(const mon of chain(head,m=>m.nmon)){
            // savelev purges dead non-guards after departure capture.
            if(levelOnly && globals.iflags.purge_monsters && mon.mhp<1 && !mon.isgd)continue;
            const row={};
            monsterState(env,mon,row,false,placement);
            if (emptyEntityExtras && mon.mextra && emptyExtra(row))
                emptyEntityExtras.push(row.id);
            (entities.monsters??={})[row.id]=row;
            if(row.wormState.kind==='level worm'){
                const id=row.wormState.wormId,slot=mon.wormno;
                (entities.worms??={})[id]=env.withWormSegments(w=>({
                    id,monster:entityLink('monsters',row.id),
                    segments:Array.from(chain(w.wtails[slot],p=>p.nseg),p=>[p.wx,p.wy]),
                    nextGrowthMove:String(w.wgrowtime[slot])
                }));
                wormSlots[slot]=id;
            }
            if(mon.minvent)row.inventory=objects(mon.minvent,{kind:'monster-inventory',monster:entityLink('monsters',row.id)},entities);
            if(mon.mw)row.wielded=equipmentRef(objId(mon.mw));
            (ordering[list]??=[]).push(row.id);
        }
    }
    if(wormSlots.length)levelOrdering.worms=wormSlots.filter(Boolean);
    const billed=new Map();
    for(const mon of Object.values(levelEntities.monsters??{}))
        for(const entry of mon.extra.shopkeeper?.bill??[])if(entry.usedUp)billed.set(entry.objectId,mon.id);
    if(globals.gb.billobjs)globalOrdering.billObjects=objects(globals.gb.billobjs,obj=>{
        const keeper=billed.get(objId(obj));
        if(!keeper)throw Error('Missing shopkeeper for '+objId(obj));
        return {kind:'shop-bill',shopkeeper:entityLink('monsters',keeper,levelId)};
    });
    if (!levelOnly) objects(globals.go.objs_deleted,{kind:'deleted'});
    // Integer keys enumerate occupied cells in row-major order.
    for (const at of Object.values(cells)) {
        const head = level.objects[at[0]][at[1]];
        (levelOrdering.piles ??= []).push({at,objects:Array.from(chain(head,o=>o.v.v_nexthere),objId)});
    }
    function owner(kind,id){
        if(levelEntities[kind]?.[id])return levelId;
        if(levelOnly||globalEntities[kind]?.[id])return '';
        throw Error('Missing owner of '+id);
    }
    const order=punishmentOrder(punishment,levelOrdering.piles);
    if(order)punishment.displayOrder=order;
    return {owner,hero:{inventory,equipment,punishment},suspendedInventory,globalEntities,globalOrdering,engravingStylus,trapSetting};

}

export function writeEntities(env, saved, levelPart) {
    const {billObjects,billRecords}=saved.queues.get(levelPart.levelId);
    const active=levelPart===saved.currentLevel, source=saved.global;
    const {hero,ordering,tutorial,entities}=active?source:{hero:{equipment:{}},ordering:{}};
    const suspended=tutorial?.suspension?.hero.inventory;
    const globals = env.globals, views = env.views, level = globals.svl.level;
    const monsters = new Map(), objects = new Map(), deleted = [];
    // Erasing a name leaves an allocation counted by #stats. Record just the
    // IDs restored on this level so later saves can reuse its inactive file.
    let emptyEntityExtras;
    function restoreExtra(id, owner, field) {
        if (!saved.emptyEntityExtras?.has(id)) return;
        if (!owner[field]) owner[field] = env.invoke('new' + field);
        if (!active) (emptyEntityExtras ??= []).push(id);
    }
    for (const part of [{objects:billRecords,monsters:entities?.monsters},levelPart.entities]) {
        for (const [id,row] of Object.entries(part.objects ?? {})) {
            const obj = restoreObject(env,row);
            const prizes = source.commandContext?.achievementTracking;
            if (id === prizes?.sokobanPrize || id === prizes?.minesPrize) obj.nomerge = 1;
            restoreExtra(id,obj,'oextra');
            objects.set(id,obj);
            if (row.placement.kind === 'deleted') deleted.push(id);
            if (row.placement.kind === 'free' && !suspended?.includes(id))
                (env.looseObjects??=[]).push([obj,env.memory.live.get(obj.address)]);
        }
        for (const [id,row] of Object.entries(part.monsters ?? {})) {
            const mon = views.allocate('struct monst');
            monsterState(env,mon,row,true,row.placement);
            restoreExtra(id,mon,'mextra');
            monsters.set(id,mon);
        }
    }
    // Ownership was validated on the wire. Piles use a second, independent link.
    function link(ids,registry,assign) {
        return ids?.reduceRight((next,id)=>{
            const node=lookup(registry,id);
            assign(node,next,id);
            return node;
        },0)??0;
    }
    function chain(ids,field,parent) {
        return link(ids,objects,(obj,next)=>{
            obj.nobj=next;
            if(field)obj.v[field]=parent;
        });
    }
    if(deleted.length)globals.go.objs_deleted=chain(deleted);
    if(suspended)globals.gg.gmst_invent=chain(suspended);
    globals.gi.invent=chain(hero.inventory);
    level.objlist=chain(levelPart.ordering.floorObjects);
    level.buriedobjlist=chain(levelPart.ordering.buriedObjects);
    const gm=globals.gm, steed=refId(hero.riding?.steed);
    function restoreWorm(mon,row,onMap){
        const slot=mon.wormno;
        env.withWormSegments(w=>{
            if(w.wtails[slot])throw Error('Duplicate Livesnap worm slot');
            let last;
            for(const wormSegment of row.segments){
                const p=w.newseg();
                p.nseg=0;
                coord(true,p,{wormSegment},'wormSegment','wx','wy');
                if(last)last.nseg=p;else w.wtails[slot]=p;
                last=p;
            }
            w.wheads[slot]=last;
            w.wgrowtime[slot]=BigInt(row.nextGrowthMove);
        });
        // place_wsegs also rewrites the head helper. Off-map tails retain their saved coordinates.
        if(onMap)env.invoke('place_wsegs', Number(mon),0);
    }
    function monChain(ids,part) {
        return link(ids,monsters,(mon,next,id)=>{
            mon.nmon=next;
            const row=part.monsters[id];
            mon.minvent=chain(row.inventory,'v_ocarry',mon);
            if(row.wielded)mon.mw=lookup(objects,refId(row.wielded));
            const onMap=id!==steed && row.placement==='floor';
            if(onMap)level.monsters[mon.mx][mon.my]=mon;
            if(row.wormState.kind==='level worm')restoreWorm(mon,part.worms[row.wormState.wormId],onMap);
            if(part===levelPart.entities){
                if(row.placement==='deleted')globals.iflags.purge_monsters++;
                globals.gp.pending_terrain_effects|=Number(mon.mstate)&0x70000000;
            }
        });
    }
    globals.gp.pending_terrain_effects=0;
    level.monlist=monChain(levelPart.ordering.monsters,levelPart.entities);
    gm.migrating_mons=monChain(ordering.migratingMonsters,entities);
    gm.mydogs=monChain(ordering.followersInTransit,entities);
    gm.migrating_objs=chain(ordering.migratingObjects);
    globals.gb.billobjs=chain(billObjects);
    for(const [id,obj] of objects) {
        const {contents}=billRecords[id]??levelPart.entities.objects[id];
        if(contents?.length)obj.cobj=chain(contents,'v_ocontainer',obj);
    }
    for(const {at:[x,y],objects:ids} of levelPart.ordering.piles??[])
        level.objects[x][y]=link(ids,objects,(obj,next)=>{obj.v.v_nexthere=next;});
    for (const [slot,name] of Object.entries(equipmentSlots)) {
        const id = refId(hero.equipment[slot] ?? hero.punishment?.[slot]);
        env.transport.storePointer(env.requireGlobal(name), id ? env.address(lookup(objects,id)) : 0);
    }
    globals.gu.unweapon = Number(!!hero.equipment.showBashingReminder);
    return {objects,monsters,emptyEntityExtras};
}
