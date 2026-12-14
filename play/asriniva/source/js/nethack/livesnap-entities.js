import { createNativeRecordViews } from './native/record-views.js';
import { nativeSpelling } from './livesnap-world.js';
import { readSavedTerrain, writeSavedTerrain } from './livesnap-level.js';
import { enums, objectTypes, enumIndex, enumKey, gameGlobals, decodeNativeText, encodeNativeText, savedLedger } from './livesnap-state.js';

const losses = ['none', 'other', 'dropped', 'stolen', 'destroyed'];
const speeds = ['normal', 'slowed', 'fast'];
const genders = ['unspecified', 'female', 'male', 'neuter'];
const equipmentSlots = {
    primaryWeapon:'uwep', secondaryWeapon:'uswapwep', quiver:'uquiver', armor:'uarm', cloak:'uarmc',
    helmet:'uarmh', shield:'uarms', gloves:'uarmg', boots:'uarmf', shirt:'uarmu', amulet:'uamul',
    leftRing:'uleft', rightRing:'uright', facewear:'ublindf', skin:'uskin'
};
const objectBools = {blessed:'blessed', cursed:'cursed', knownExact:'known', knownDescription:'dknown',
    knownBuc:'bknown', knownErosionProof:'rknown', knownContents:'cknown', knownLock:'lknown', knownTrap:'tknown',
    unpaid:'unpaid', noCharge:'no_charge', lit:'lamplit', greased:'greased', globby:'globby',
    pickedUpPreviously:'pickup_prev', ghostly:'ghostly'};
const monBools = {female:'female', invisible:'minvis', invisibilityBlocked:'invis_blkd', intrinsicallyInvisible:'perminvis',
    cancelled:'mcan', buried:'mburied', undetected:'mundetected', canSee:'mcansee', revived:'mrevived', cloned:'mcloned',
    vengeful:'mavenge', fleeing:'mflee', sleeping:'msleeping', stunned:'mstun', canMove:'mcanmove', confused:'mconf',
    peaceful:'mpeaceful', trapped:'mtrapped', leashed:'mleashed', shopkeeper:'isshk', minion:'isminion',
    vaultGuard:'isgd', priest:'ispriest', wizard:'iswiz', temporarilyLit:'mtemplit', everSeen:'meverseen',
    currentlySpotted:'mspotted', wandExperienced:'mwandexp', generatedWithLevel:'mgenmklev'};
const monInts = {hitPoints:'mhp', maximumHitPoints:'mhpmax', level:'m_lev', alignmentValue:'malign',
    movement:'movement', specialCooldown:'mspec_used', eatingTurns:'meating', tameness:'mtame',
    fleeTurns:'mfleetim', blindTurns:'mblinded', frozenTurns:'mfrozen'};
const monLongs = {lastMove:'mlstmv', strategy:'mstrategy', trapKnowledge:'mtrapseen', intrinsicResistances:'mintrinsics',
    extrinsicResistances:'mextrinsics', observedHeroResistances:'seen_resistance', wornMask:'misc_worn_check'};
const petInts = {abuse:'abuse', apport:'apport', lastDropDistance:'dropdist', maximumHpPenalty:'mhpmax_penalty', revivals:'revivals'};
const petLongs = {hungryAtMove:'hungrytime', lastDropMove:'droptime', lastWhistleMove:'whistletime'};
const objInts = {weight:'owt', nutritionRemaining:'oeaten', timersAttached:'timed'};
const objLongs = {quantity:'quan', age:'age', wornMask:'owornmask'};
const conditionInts = {primaryDamage:'oeroded', secondaryDamage:'oeroded2', rechargeCount:'recharged'};
const where = ['free','floor','contained','hero-inventory','monster-inventory','migrating','buried','shop-bill',null,'deleted'];
const equipmentRef = id => ({ $ref: '#/entities/objects/' + id });
const objId = node => 'object:' + node.o_id;
const monId = node => 'monster:' + node.m_id;
export const emptyExtrasExtension = 'org.nethack.empty-entity-extras';
export const monsterNameBytes = 'org.nethack.monster-name-bytes';
export const objectNameBytes = 'org.nethack.object-name-bytes';
export const customerNameBytes = 'org.nethack.shop-customer-name-bytes';
export const saddleHistory = 'org.nethack.saddle-carrier-history';
function numericId(id, prefix) {
    if (!new RegExp('^' + prefix + ':[1-9][0-9]*$').test(id)) throw Error('Invalid Livesnap entity ID ' + id);
    const number = Number(id.slice(prefix.length + 1));
    if (!Number.isSafeInteger(number) || number > 0xffffffff) throw Error('Out-of-range entity ID ' + id);
    return number;
}
function transfer(c, record, fields, writing, mode) {
    for (const [key, field] of Object.entries(fields)) {
        if (!(field in c)) throw Error('Unmapped native entity field ' + field);
        if (writing) {
            const value = record[key] ?? 0;
            c[field] = typeof c[field] === 'bigint' ? BigInt(value) : Number(value);
            if (mode === 'long' ? BigInt(c[field]) !== BigInt(value) : mode !== 'bool' && Number(c[field]) !== value)
                unsupported(key + ' outside native range');
        } else if (mode === 'bool') {
            if (c[field]) record[key] = true;
        } else record[key] = mode === 'long' ? String(c[field]) : Number(c[field]);
    }
}
function label(labels, value) {
    if (labels[value] == null) throw Error('Unsupported native entity value ' + value);
    return labels[value];
}
function index(labels, value) {
    const i = labels.indexOf(value);
    if (i < 0) throw Error('Unsupported Livesnap entity value ' + value);
    return i;
}
function unsupported(name) { throw Error('Unsupported Livesnap ' + name); }
export function nativeTextBytes(row, key, label, name, limit, fallback) {
    if (!Object.hasOwn(row.extensions ?? {},key)) return;
    const spelling = row.extensions[key], bytes = spelling?.bytes;
    if (name == null || !Array.isArray(bytes) || Object.keys(spelling).length!==1 || bytes.length < 1 || bytes.length >= limit
        || !bytes.every(byte=>Number.isInteger(byte) && byte>0 && byte<=255)) unsupported(label);
    const raw = String.fromCharCode(...bytes);
    if (decodeNativeText(raw)!==name || raw===(fallback ?? encodeNativeText(name))) unsupported(label);
    return raw;
}
function givenNameSource(env, row, key, label) {
    const raw = nativeTextBytes(row,key,label,row.extra.givenName,63);
    return raw && env.services.literal(raw);
}
function exportGivenName(env, row, pointer, key) {
    const bytes=env.memory.readString(pointer), name=decodeNativeText(bytes);
    row.extra.givenName=name;
    if(name.includes('\uFFFD') && bytes!==encodeNativeText(name))
        (row.extensions??={})[key]={bytes:Array.from(bytes,ch=>ch.charCodeAt(0))};
}
function importGivenName(env, name, source) {
    if (name.includes('\0')) unsupported('given name containing NUL');
    return env.resolve('dupstr')(source ?? env.services.literal(encodeNativeText(name)));
}
const arrivalFlags={doNotBreak:1024,doNotScatter:2048,toSpecies:4096,leftovers:8192};
const transitBits={bubbleMoving:16,endgameFree:32,endgameMigrating:64,obliterate:128,stillArriving:256};
function levelAddress(env,dnum,dlevel){
    const d=gameGlobals(env)('svd').dungeons[dnum],ledger=d.ledger_start+dlevel;
    return {levelId:'level:'+ledger,ledger,depth:d.depth_start+dlevel-1,dungeon:env.memory.readString(d.dname.address)};
}
function nativeLevel(env,id){
    const ledger=savedLedger(env,id);
    return [env.resolve('ledger_to_dnum')(ledger),env.resolve('ledger_to_dlev')(ledger)];
}
function migrateObject(env,c,p,writing){
    if(writing){
        [c.ox,c.oy]=p.destination?nativeLevel(env,p.destination.levelId):[0,0];
        [c.omigr_from_dnum,c.omigr_from_dlevel]=nativeLevel(env,p.migrationOrigin.levelId);
        let bits=enumIndex('migrationArrival',p.arrival);
        for(const [key,mask] of Object.entries(arrivalFlags))if(p[key])bits|=mask;
        c.owornmask=BigInt(bits);
        if(p.toSpecies)c.corpsenm=(p.migrationTraits??[]).reduce((mask,key)=>mask|enumIndex('migrationTrait',key),0);
    }else{
        const bits=Number(c.owornmask);
        if(c.oy)p.destination=levelAddress(env,c.ox,c.oy);else p.destination=null;
        p.migrationOrigin=levelAddress(env,c.omigr_from_dnum,c.omigr_from_dlevel);
        p.arrival=enumKey('migrationArrival',bits&1023);
        for(const [key,mask] of Object.entries(arrivalFlags))if(bits&mask)p[key]=true;
        if(p.toSpecies)p.migrationTraits=enums.migrationTrait.filter(t=>c.corpsenm&t.cValue).map(t=>t.key);
    }
}
export function typeIndex(env,group,key){
    return env.extensionTypes?.find(group,key)?.cIndex ?? enumIndex(group,key);
}
export function typeKey(env,group,index){
    return env.extensionTypes?.find(group,index)?.key ?? enumKey(group,index);
}

function objectState(env, c, row, placement, writing, commandContext) {
    const ext=env.extensions?.installed, base=ext?.baseKey('object',row.type)??row.type;
    const def = writing ? objectTypes.byKey.get(base) : (env.extensionTypes?.find('object',c.otyp) ?? objectTypes.byIndex.get(c.otyp));
    if (!def) unsupported('object type');
    if (writing) {
        c.otyp = env.extensionTypes?.find('object',row.type)?.cIndex ?? def.cIndex;
        c.corpsenm = base.startsWith('glob of ') ? enumIndex('monster', base.slice(8)) : -1;
        c.oclass = enumIndex('objectClass', def.class);
        c.where = index(where, placement.kind);
        c.o_id = numericId(row.id, 'object');
        if (base !== row.type) ext.setEntityType('object',c.o_id,row.type);
        const letter = row.inventoryLetter.charCodeAt(0);
        if (letter === 0 || letter > 255) unsupported('inventory letter');
        c.invlet = letter || 0;
        c.how_lost = index(losses, row.lossReason);
        if (row.artifact?.startsWith('mod:')) {
            c.oartifact=env.extensionTypes.find('artifact',row.artifact).cIndex;
            ext.setEntityType('artifact',c.o_id,row.artifact);
        }
        else c.oartifact = row.artifact ? enumIndex('artifact',row.artifact) : 0;
        [c.ox,c.oy] = row.position ?? [0,0];
        if (row.propertiesMask !== '0') unsupported('object properties');
        const extra=row.extra;
        if ((row.globby && extra.associatedIdentity != null) || (extra.billingWeight != null &&
            (!row.globby || !Number.isInteger(extra.billingWeight) || extra.billingWeight < 1 || extra.billingWeight > 0xffffffff)))
            throw TypeError('Invalid Livesnap object billing weight or associated identity');
        const named = extra.givenName != null;
        if (row.nameSource !== (named ? row.artifact ? 'artifact' : row.ghostly ? 'bones' : 'player' : 'none'))
            unsupported('object name source');
        const rawNamePointer = givenNameSource(env,row,objectNameBytes,'object name bytes');
        if(named || extra.associatedIdentity || extra.billingWeight || extra.attachedMonster){
            c.oextra=env.memory.calloc(1,env.ctypes.size('struct oextra'));
            if(extra.attachedMonster){
                c.oextra.omonst=env.memory.calloc(1,env.ctypes.size('struct monst'));
                monsterState(env,c.oextra.omonst,extra.attachedMonster,true,'remnant',commandContext);
            }
            if(named)c.oextra.oname=importGivenName(env, extra.givenName, rawNamePointer);
            c.oextra.omid=extra.associatedIdentity ? numericId(extra.associatedIdentity,'monster') : extra.billingWeight??0;
        }
    } else {
        Object.assign(row,{id:objId(c), type:def.key, placement, inventoryLetter:c.invlet ? String.fromCharCode(c.invlet & 255) : '',
            lossReason:label(losses,c.how_lost), nameSource:'none', propertiesMask:'0', condition:{}, extra:{}});
        if (placement.kind === 'floor' || placement.kind === 'buried') row.position = [c.ox,c.oy];
        if (c.oartifact) row.artifact = typeKey(env,'artifact',c.oartifact);
        if (c.oextra?.omonst) {
            row.extra.attachedMonster = {};
            monsterState(env,c.oextra.omonst,row.extra.attachedMonster,false,'remnant');
        }
        if(c.oextra?.oname){
            exportGivenName(env,row,c.oextra.oname,objectNameBytes);
            row.nameSource=row.artifact?'artifact':c.ghostly?'bones':'player';
        }
        if(c.oextra?.omid){
            if(c.globby)row.extra.billingWeight=c.oextra.omid;
            else row.extra.associatedIdentity='monster:'+c.oextra.omid;
        }
    }
    transfer(c,row,objectBools,writing,'bool'); transfer(c,row,objInts,writing); transfer(c,row,objLongs,writing,'long');
    transfer(c,row.condition,conditionInts,writing);
    transfer(c,row.condition,{damageProof:'oerodeproof',locked:'olocked',broken:'obroken',hazardActive:'otrapped'},writing,'bool');
    const kind = def.stateKind;
    if (writing && (row.condition.onIce ?? false) !== (kind === 'corpse' && c.recharged !== 0))
        unsupported('object recharge count or ice state');
    if (!writing && placement.kind === 'migrating') {
        migrateObject(env,c,placement,false);
        row.wornMask='0';
    }
    // Species-targeted delivery owns corpsenm until the object reaches its recipient.
    const toSpecies = placement.toSpecies;
    if (toSpecies && (['corpse','statue','figurine'].includes(kind) || row.species != null ||
        row.tinContents === 'monster' || row.preparation != null || row.leashedMonster || row.novelIndex || row.fromSink ||
        row.unmodeledState?.corpsenm != null || row.extensions?.[saddleHistory]))
        unsupported('object state conflicts with species-targeted migration');
    const corpsenm = toSpecies ? (kind === 'egg' || kind === 'tin' ? -1 : 0) : c.corpsenm;
    const residual=(name,value)=>{ (row.unmodeledState??={})[name]=value; };
    const maxSpe={'candelabrum':7,'stack variant':7,towel:7,'light origin':1,'magic lamp':1,venom:1,'scare monster scroll':1,'mail scroll':2,'special container':2,
        corpse:3,figurine:3,statue:7,egg:2,leash:0,'potion origin':0,'spellbook study':0,novel:0};
    const spe=c.spe>=0 && c.spe<=maxSpe[kind] ? c.spe : 0;
    if(!writing && kind in maxSpe && spe!==c.spe)residual('spe',c.spe);
    if(!writing){
        if(c.bypass)residual('bypass',1);
        if(c.usecount && kind!=='novel' && kind!=='spellbook study')residual('usecount',c.usecount);
    }
    const baseType = def.baseIndex == null ? def.key : enumKey('object',def.baseIndex);
    for(const [name,field,meaningful] of [
        ['locked','olocked',['large box','chest','ice box'].includes(baseType)],
        ['broken','obroken',def.conditionSemantics.broken !== 'none'],
        ['hazardActive','otrapped',def.conditionSemantics.hazard !== 'none'],
    ]){
        if(!meaningful && c[field]){
            if(writing)unsupported('object condition '+name);
            delete row.condition[name];residual(field,1);
        }
    }
    if (kind === 'enchantment' || kind === 'charges') {
        if (writing) {
            c.spe = row[kind] ?? 0;
            if (c.spe !== (row[kind] ?? 0)) unsupported('object ' + kind);
        } else if (c.spe) row[kind] = c.spe;
    } else if (['corpse','statue','figurine','egg'].includes(kind)) {
        if (writing) c.corpsenm = row.species ? typeIndex(env,'monster',row.species) : -1;
        else if (corpsenm >= 0) row.species = typeKey(env,'monster',corpsenm);
        else if (kind !== 'egg' && def.baseIndex != null) {
            // Module types skip native otyp initialization. Keep NON_PM behind a valid species.
            row.species = typeKey(env,'monster',0);
            residual('corpsenm',corpsenm);
        }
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
    } else if (kind === 'novel' || kind === 'spellbook study') {
        if (writing) transfer(c,row,{studyCount:'usecount'},true); else if(c.usecount)row.studyCount=c.usecount;
        if (kind==='novel'){
            if(writing)transfer(c,row,{novelIndex:'corpsenm'},true);else if(corpsenm)row.novelIndex=corpsenm;
        }
    } else if (kind === 'potion origin') {
        if (writing) c.corpsenm = Number(!!row.fromSink);
        else if (corpsenm === 1) row.fromSink = true;
        else if(corpsenm!==0)residual('corpsenm',corpsenm);
    } else if(kind==='tin'){
        if(writing){
            const contents = row.tinContents === 'spinach' ? 'spinach' : row.species ? 'monster' : 'empty';
            if (contents !== row.tinContents || (contents !== 'monster' && row.preparation != null))
                unsupported('tin contents or preparation');
            c.corpsenm=row.species ? typeIndex(env,'monster',row.species) : -1;
            c.spe=row.tinContents==='spinach' ? 1 : row.preparation ? -(enumIndex('tinPreparation',row.preparation)+1) : 0;
        }else{
            if(corpsenm>=0)row.species=typeKey(env,'monster',corpsenm);
            row.tinContents=c.spe===1?'spinach':row.species?'monster':'empty';
            if(row.tinContents==='monster' && c.spe<0 && -c.spe<=enums.tinPreparation.length)
                row.preparation=enumKey('tinPreparation',-c.spe-1);
            else if(c.spe!==0 && c.spe!==1)residual('spe',c.spe);
        }
    } else if(kind==='fruit'){
        if(writing)c.spe=numericId(row.fruit,'fruit');
        else if(env.resolve('fruit_from_indx')(c.spe))row.fruit='fruit:'+c.spe;
        else {
            row.fruit='fruit:'+gameGlobals(env)('svc').context.current_fruit;
            residual('spe',c.spe);
        }
    } else if(kind==='candy wrapper'){
        if(writing)c.spe=enumIndex('candyWrapper',row.wrapper);
        else{const wrapper=enums.candyWrapper.find(e=>e.cIndex===c.spe);row.wrapper=(wrapper??enums.candyWrapper[0]).key;if(!wrapper)residual('spe',c.spe);}
    } else if(kind==='leash'){
        if(writing)c.corpsenm=row.leashedMonster?numericId(row.leashedMonster.$ref.split('/').at(-1),'monster'):0;
        else if(corpsenm===-1 && def.baseIndex!=null)residual('corpsenm',corpsenm);
        else if(corpsenm)row.leashedMonster={$ref:'#/entities/monsters/monster:'+(corpsenm >>> 0)};
    } else if(['towel','candelabrum','stack variant'].includes(kind)){
        const key={towel:'wetness',candelabrum:'attachedCandles','stack variant':'stackVariant'}[kind];
        if(writing)c.spe=row[key]??0;else if(spe)row[key]=spe;
    } else if(['magic lamp','venom','light origin'].includes(kind)){
        const key={'magic lamp':'djinniPresent',venom:'createdByHero','light origin':'transformedFromSpecialLight'}[kind];
        const reverse=kind==='light origin';
        if(writing)c.spe=Number(Boolean(row[key])!==reverse);else if(Boolean(spe)!==reverse)row[key]=true;
    } else if(['special container','scare monster scroll','mail scroll'].includes(kind)){
        const [key,values]={
            'special container':['specialContents',['ordinary',"Schrodinger's cat",'royal coffers']],
            'scare monster scroll':['pickupState',['untouched','picked up']],
            'mail scroll':['provenance',['normal','bones or wish','written']]
        }[kind];
        if(writing)c.spe=index(values,row[key]??values[0]);else if(spe)row[key]=values[spe];
    } else if (kind !== 'none') unsupported('object state ' + kind);
    else if(!writing && c.spe)residual('spe',c.spe);
    if (writing && (baseType === 'loadstone' || baseType === 'boulder')) c.corpsenm = 0;
    const saddle = baseType === 'saddle' && !toSpecies, migrating = placement.kind === 'migrating';
    const wornBy = saddle && placement.kind === 'monster-inventory' && (c.owornmask & 0x100000n) && placement.monster.$ref;
    if (writing && Object.hasOwn(row.extensions ?? {}, saddleHistory)) {
        const history = row.extensions[saddleHistory];
        if (!saddle || migrating || !history?.formerCarrier || Object.keys(history).length !== 1 ||
            row.unmodeledState?.corpsenm != null || (wornBy && wornBy !== '#/entities/monsters/' + history.formerCarrier))
            unsupported('saddle carrier history');
        const carrier = numericId(history.formerCarrier,'monster');
        if (carrier === 0xffffffff) unsupported('saddle carrier history');
        c.corpsenm = carrier;
    } else if (!writing && saddle && c.corpsenm !== -1) {
        const formerCarrier = 'monster:' + (c.corpsenm >>> 0);
        if (migrating || c.corpsenm === 0 || (wornBy && wornBy !== '#/entities/monsters/' + formerCarrier))
            residual('corpsenm',c.corpsenm);
        else (row.extensions??={})[saddleHistory]={formerCarrier};
    }
    if (writing) {
        const residue = row.unmodeledState ?? {};
        for (const key of Object.keys(residue)) {
            if (key === 'corpsenm' && baseType === 'boulder' && residue[key]) unsupported('boulder push flag');
            if (!['spe','otrapped','obroken','olocked','bypass','usecount','corpsenm'].includes(key)) unsupported('object residue ' + key);
            c[key] = residue[key];
            if (c[key] !== residue[key]) unsupported('object residue ' + key + ' outside native range');
        }
    }
    if(writing && placement.kind==='migrating')migrateObject(env,c,placement,true);
    if (!writing && baseType === 'loadstone' && !placement.toSpecies && c.corpsenm)
        residual('corpsenm', c.corpsenm);

}
function petState(c, row, writing, parent) {
    transfer(c,row,petInts,writing); transfer(c,row,petLongs,writing,'long');
    if (writing) {
        if (row.parentMonster !== parent) throw Error('Mismatched pet owner');
        [c.ogoal.x,c.ogoal.y] = row.previousGoal;
        c.killed_by_u = Number(!!row.heroTriedToKill);
    } else {
        row.parentMonster = parent;
        row.previousGoal = [c.ogoal.x,c.ogoal.y];
        if (c.killed_by_u) row.heroTriedToKill = true;
    }
}
function monsterExtra(env,c,row,writing,allocate,commandContext){
    function ensure(){
        if(!c.mextra){c.mextra=allocate('struct mextra');c.mextra.mcorpsenm=-1;}
        return c.mextra;
    }
    const extra=row.extra;
    if(writing){
        let source=givenNameSource(env,row,monsterNameBytes,'monster name bytes');
        if(!source && row.id===commandContext?.startingPet && extra.givenName?.includes('\uFFFD')){
            const G=gameGlobals(env), species=commandContext.startingPetSpecies;
            const name=species==='kitten' ? G('gc').catname
                : species==='little dog' ? G('gd').dogname
                : species==='pony' ? G('gh').horsename : null;
            if(name && decodeNativeText(env.memory.readString(name.address))===extra.givenName)source=name.address;
        }
        if(extra.givenName != null)ensure().mgivenname=importGivenName(env,extra.givenName,source);
    }
    if(!writing&&c.mextra?.mgivenname)exportGivenName(env,row,c.mextra.mgivenname,monsterNameBytes);
    function level(p,r,key){
        if(writing){
            const ledger=savedLedger(env,r[key]);
            p.dnum=env.resolve('ledger_to_dnum')(ledger);p.dlevel=env.resolve('ledger_to_dlev')(ledger);
        }else r[key]='level:'+env.resolve('ledger_no')(p.address);
    }
    function enumField(p,r,key,field,group){
        if(writing)p[field]=typeIndex(env,group,r[key]);else r[key]=typeKey(env,group,p[field]);
    }
    function coord(p,r,key){
        if(writing){
            [p.x,p.y]=r[key];
            if(p.x!==r[key][0] || p.y!==r[key][1])unsupported(key+' outside native range');
        }else r[key]=[p.x,p.y];
    }
    function room(p,field,r,key){
        if(writing){
            p[field]=Number(r[key].slice(5))+3;
            if(r[key]!=='room:'+(p[field]-3))unsupported(key+' outside native room IDs');
        }else r[key]='room:'+(p[field]-3);
    }
    for(const [key,field] of [['shopkeeper','eshk'],['priest','epri'],['minion','emin'],['pet','edog'],['bones','ebones'],['vaultGuard','egd']]){
        if(writing ? !extra[key] : !c.mextra?.[field])continue;
        const r=writing?extra[key]:(extra[key]={}),mx=ensure();
        if(writing)mx[field]=allocate('struct '+field);
        const p=mx[field];
        if(writing){
            if(r.parentMonster!==row.id)throw Error('Invalid parent for '+key);
            p.parentmid=c.m_id;
        }else r.parentMonster=row.id;
        if(key==='pet'){petState(p,r,writing,row.id);continue;}
        if(key==='vaultGuard'){
            transfer(p,r,{restoreCursor:'fcbeg',constructedLength:'fcend',warningCount:'warncnt',dropGoldDemandCount:'dropgoldcnt'},writing);
            transfer(p,r,{released:'gddone'},writing,'bool');
            transfer(p,r,{witnessFlags:'witness'},writing,'long');
            level(p.gdlevel,r,'homeLevel');
            if(writing){
                p.vroom=Number(r.vaultRoom.slice(5));
                [p.gdx,p.gdy]=r.goal;
                [p.ogx,p.ogy]=r.previousPosition;
            }else{
                r.vaultRoom='room:'+p.vroom;
                r.goal=[p.gdx,p.gdy];
                r.previousPosition=[p.ogx,p.ogy];
            }
            if(p.fcbeg<0 || p.fcbeg>p.fcend || p.fcend>p.fakecorr.length ||
                (writing && (r.fakeCorridor?.length??0)!==p.fcend))throw Error('Invalid Livesnap vault corridor extent');
            for(let i=0;i<p.fcend;i++){
                const cell=p.fakecorr[i];
                if(writing){
                    const entry=r.fakeCorridor[i];
                    [cell.fx,cell.fy]=entry.position;
                    [cell.ftyp,cell.flags]=writeSavedTerrain(entry.state);
                }else (r.fakeCorridor??=[]).push({position:[cell.fx,cell.fy],state:readSavedTerrain(cell.ftyp,cell.flags)});
            }
            continue;
        }
        if(key==='bones'){
            enumField(p,r,'role','role','role');enumField(p,r,'race','race','race');enumField(p,r,'species','mnum','monster');
            const align=r.oldAlignment??={};enumField(p.oldalign,align,'type','type','alignment');
            transfer(p.oldalign,align,{record:'record',abuse:'abuse'},writing);
            transfer(p,r,{experienceLevelAtDeath:'deathlevel',luck:'luck'},writing);
            transfer(p,r,{female:'female',demigod:'demigod',crowned:'crowned'},writing,'bool');
            continue;
        }
        if(key==='minion'){
            enumField(p,r,'alignment','min_align','alignment');
            transfer(p,r,{renegade:'renegade'},writing,'bool');continue;
        }
        if(key==='priest'){
            enumField(p,r,'shrineAlignment','shralign','alignment');
            room(p,'shroom',r,'shrineRoom');
            coord(p.shrpos,r,'shrinePosition');level(p.shrlevel,r,'shrineLevel');
            transfer(p,r,{cheapskateCount:'cheapskate_count'},writing);
            transfer(p,r,{lastIntoneMove:'intone_time',lastEnterMove:'enter_time',lastHostileMove:'hostile_time',lastPeacefulMove:'peaceful_time'},writing,'long');
            continue;
        }
        enumField(p,r,'shopType','shoptype','roomType');
        room(p,'shoproom',r,'shopRoom');
        coord(p.shk,r,'homePosition');coord(p.shd,r,'doorPosition');level(p.shoplevel,r,'shopLevel');
        transfer(p,r,{robbed:'robbed',credit:'credit',debit:'debit',loan:'loan'},writing,'long');
        transfer(p,r,{following:'following',surcharge:'surcharge',dismissKops:'dismiss_kops',sequenceWasPeaceful:'seq_peaceful'},writing,'bool');
        transfer(p,r,{breakSequence:'break_seq',visitCount:'visitct'},writing);
        for(const [name,f] of [['customerName','customer'],['shopkeeperName','shknam']]){
            const customer = name === 'customerName';
            const player = customer ? env.memory.readString(gameGlobals(env)('svp').plname.address) : undefined;
            if(writing){
                let bytes=nativeSpelling(r[name],player);
                if(customer) bytes=nativeTextBytes(row,customerNameBytes,'shop customer name bytes',r[name],p[f].length,bytes) ?? bytes;
                if(bytes.includes('\0'))throw Error('Invalid Livesnap '+name);
                if(bytes.length>=p[f].length)throw Error('Shopkeeper name too long');
                env.memory.writeString(p[f].address,bytes);
            }else{
                const bytes=env.memory.readString(p[f].address);
                r[name]=decodeNativeText(bytes);
                if(customer && r[name].includes('\uFFFD') && bytes!==nativeSpelling(r[name],player))
                    (row.extensions??={})[customerNameBytes]={bytes:Array.from(bytes,ch=>ch.charCodeAt(0))};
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
            transfer(b,entry,{usedUp:'useup'},writing,'bool');
            transfer(b,entry,{unitPrice:'price',usedQuantity:'bquan'},writing,'long');
            if(!writing)(r.bill??=[]).push(entry);
        }
    }
    transferAppearance(env,c,row.appearance,writing);
}

export function transferAppearance(env,c,a,writing){
    const kinds=['self','map feature','object','monster'],groups=[null,'mapSymbol','object','monster'];
    const kind=writing?index(kinds,a.kind):c.m_ap_type&7;
    if(writing){
        c.m_ap_type=kind+(a.descriptionKnown?8:0);
        c.mappearance=kind?typeIndex(env,groups[kind],a.value):0;
    }else {
        a.kind=label(kinds,kind);a.value=kind?typeKey(env,groups[kind],c.mappearance):null;
        if(c.m_ap_type&8)a.descriptionKnown=true;
    }
    function ensure(){
        if(!c.mextra)c.mextra=env.resolve('newmextra')();
        return c.mextra;
    }
    const object = kind === 2 ? env.extensions?.installed?.baseKey('object',a.value) ?? a.value : null;
    if(a.value==='altar'){
        const mask={0:'unaligned',1:'chaotic',2:'neutral',4:'lawful'};
        if(writing)ensure().mcorpsenm=Number(Object.keys(mask).find(k=>mask[k]===a.altarAlignment));
        else a.altarAlignment=mask[c.mextra?.mcorpsenm??0];
    }else if(object==='slime mold'){
        if(writing)ensure().mcorpsenm=numericId(a.fruit,'fruit');else a.fruit='fruit:'+c.mextra.mcorpsenm;
    }else if(['corpse','statue','figurine','egg','tin'].includes(object)){
        if(writing){if(a.objectSpecies)ensure().mcorpsenm=typeIndex(env,'monster',a.objectSpecies);}
        else if(c.mextra&&c.mextra.mcorpsenm>=0)a.objectSpecies=typeKey(env,'monster',c.mextra.mcorpsenm);
    }
}
function monsterPlacement(chain, state, hp) {
    if (state & 8) return 'limbo';
    if (chain === 'following' || chain === 'migrating') return chain;
    if (state & 2) return hp <= 0 ? 'deleted' : 'detached';
    return state & 1 ? 'detached' : 'floor';
}
function monsterState(env, c, row, writing, chainKind='floor', commandContext) {
    const views = createNativeRecordViews(env);
    function allocate(type) {
        return views.record(type, env.memory.calloc(1,env.ctypes.size(type)));
    }
    const remnant = chainKind === 'remnant';
    let state=Number(c.mstate);
    if (writing) {
        if (remnant && (row.inventory?.length || row.wielded || row.wormState.kind !== 'none'))
            throw Error('Invalid live inventory, weapon or worm on a monster remnant');
        c.m_id = remnant && row.id === 'monster:0' ? 0 : numericId(row.id,'monster');
        const ext=env.extensions?.installed,base=ext?.baseKey('monster',row.species)??row.species;
        if(!remnant && base!==row.species)ext.setEntityType('monster',c.m_id,row.species);
        c.mnum = typeIndex(env,'monster',row.species);
        // get_mtraits supplies the species pointer when an object revives.
        if (!remnant) c.data = env.requireGlobal('mons') + c.mnum * env.ctypes.size('struct permonst');
        c.cham = row.originalShapechangerSpecies ? typeIndex(env,'monster',row.originalShapechangerSpecies) : -1;
        c.mspeed = index(speeds,row.speed); c.permspeed = index(speeds,row.intrinsicSpeed);
        c.weapon_check = enumIndex('weaponCheck',row.weaponPreference);
        [c.mx,c.my] = row.position??[0,0]; [c.mux,c.muy] = row.believedHeroPosition;
        [c.mgoal.x,c.mgoal.y] = row.goal;
        row.track?.forEach(([x,y],i) => { c.mtrack[i].x = x; c.mtrack[i].y = y; });
    } else {

        Object.assign(row,{id:monId(c), species:typeKey(env,'monster',c.mnum), placement:monsterPlacement(chainKind, state, c.mhp), ...(c.mx || c.my ? {position:[c.mx,c.my]}:{}),
            believedHeroPosition:[c.mux,c.muy], goal:[c.mgoal.x,c.mgoal.y], track:Array.from({length:4},(_,i)=>[c.mtrack[i].x,c.mtrack[i].y]),
            speed:label(speeds,c.mspeed), intrinsicSpeed:label(speeds,c.permspeed), weaponPreference:enumKey('weaponCheck',c.weapon_check),
            appearance:{kind:'self',value:null}, wormState:{kind:'none'}, transitState:{}, statuses:{}, extra:{}});
        if (c.cham >= 0) row.originalShapechangerSpecies = typeKey(env,'monster',c.cham);
    }
    if(writing){
        const bits={floor:0,following:0,detached:1,deleted:2,migrating:4,limbo:12};
        state=bits[row.placement];
        for(const [key,mask] of Object.entries(transitBits))if(row.transitState?.[key])state|=mask;
        const residue=row.unmodeledState, raw=residue?.mstate??state;
        // monst.h reserves bits 0..9 and the three terrain-effect bits.
        if (residue && (Object.keys(residue).some(key=>key!=='mstate') || (raw & 0x700003ff)!==raw
            || ((raw^state)&0x1f0))) unsupported('monster state bits');
        if (monsterPlacement(chainKind, raw, row.hitPoints) !== row.placement)
            unsupported('monster placement conflicts with state bits');
        c.mstate=BigInt(raw);
        c.migflags=row.speciesLeftovers?8192n:0n;
    }else{
        for(const [key,mask] of Object.entries(transitBits))if(state&mask)row.transitState[key]=true;
        if(state&0x70000200 || (state&1 && ['limbo','migrating'].includes(row.placement)))
            row.unmodeledState={mstate:state};
        if(c.migflags&8192n)row.speciesLeftovers=true;
    }
    if(['migrating','limbo'].includes(row.placement)){
        if(writing){
            [c.mux,c.muy]=nativeLevel(env,row.destinationLevel);
            c.mtrack[0].x=enumIndex('migrationArrival',row.arrivalMode);
            c.mtrack[0].y=Number(!!row.arrivingFromDeeperLevel)+2*Number(!!row.originWasWizardTower);
            [c.mtrack[1].x,c.mtrack[1].y]=row.preferredPosition;
            [c.mtrack[2].x,c.mtrack[2].y]=nativeLevel(env,row.originLevel.levelId);
        }else{
            row.destinationLevel=levelAddress(env,c.mux,c.muy).levelId;
            row.arrivalMode=enumKey('migrationArrival',c.mtrack[0].x);
            if(c.mtrack[0].y&1)row.arrivingFromDeeperLevel=true;
            if(c.mtrack[0].y&2)row.originWasWizardTower=true;
            row.preferredPosition=[c.mtrack[1].x,c.mtrack[1].y];
            row.originLevel=levelAddress(env,c.mtrack[2].x,c.mtrack[2].y);
            row.believedHeroPosition=[0,0];row.track=[];
        }
    }
    if(writing ? row.wormState.kind!=='none' : c.wormno){
        if(['migrating','following','limbo'].includes(row.placement)){
            if(writing){
                if(row.wormState.kind!=='detached segments')throw Error('Invalid Livesnap detached worm');
                c.wormno=row.wormState.segmentCount;
                if(c.wormno!==row.wormState.segmentCount)throw Error('Invalid Livesnap detached worm length');
            }else row.wormState={kind:'detached segments',segmentCount:c.wormno};
        }else if(writing){
            if(row.wormState.kind!=='level worm')throw Error('Invalid Livesnap level worm');
            const slot=numericId(row.wormState.wormId,'worm');
            c.wormno=slot;
            if(c.wormno!==slot)throw Error('Invalid Livesnap worm number');
        }else row.wormState={kind:'level worm',wormId:'worm:'+c.wormno};
    }
    monsterExtra(env,c,row,writing,allocate,commandContext);
    transfer(c,row,monInts,writing); transfer(c,row,monLongs,writing,'long'); transfer(c,row.statuses,monBools,writing,'bool');
    if(writing && row.gearRecheckPending)c.misc_worn_check|=0x20000000n;
    else if(!writing && c.misc_worn_check&0x20000000n){
        row.gearRecheckPending=true;row.wornMask=String(c.misc_worn_check&~0x20000000n);
    }
}

function chain(head, link) {
    const nodes = [], seen = new Set();
    for (let node=head; node; node=link(node)) {
        const address = Number(node);
        if (seen.has(address)) throw Error('Cycle in native entity list');
        seen.add(address);
        nodes.push(node);
    }
    return nodes;
}
// A native level discarded upon endgame entry can still supply its designated container.
export function readStashTree(env, box, levelId) {
    const rows={};
    function collect(obj, placement) {
        const id=objId(obj), row=rows[id]={};
        objectState(env,obj,row,placement,false);
        if (obj.cobj) row.contents=chain(obj.cobj,c=>c.nobj).map(child=>
            collect(child,{kind:'contained',container:equipmentRef(id)}));
        return id;
    }
    collect(box,{kind:where[box.where],level:levelId});
    return rows;
}
export function restoreStashTree(env, rows, root) {
    const views=createNativeRecordViews(env);
    function restore(row) {
        const obj=views.record('struct obj',env.memory.calloc(1,env.ctypes.size('struct obj')));
        objectState(env,obj,row,row.placement,true);
        let last;
        for (const id of row.contents ?? []) {
            const child=restore(rows[id]);
            child.v.v_ocontainer=obj;
            if (last) last.nobj=child;
            else obj.cobj=child;
            last=child;
        }
        return obj;
    }
    return restore(root);
}

export function readEntities(env, levelId, {levelOnly=false,emptyEntityExtras}={}) {
    const globals = gameGlobals(env), views = createNativeRecordViews(env);
    const level = globals('svl').level, globalEntities = {}, levelEntities = {}, equipment = {};
    const globalOrdering = {}, levelOrdering = {};
    const seenObjects = new Set();
    const stylus = !levelOnly && globals('svc').context.engraving.stylus?.address;
    const trap = !levelOnly && globals('gt').trapinfo;
    const trapAddress = trap && trap.tobj?.address;
    let engravingStylus, trapSetting;
    function objects(head, placement, entities) {
        const nodes = chain(head, o=>o.nobj);
        for (const obj of nodes) {
            const id = objId(obj), row = {};
            if (seenObjects.has(id)) throw Error('Duplicate native object ' + id);
            seenObjects.add(id);
            if (obj.address === stylus && env.memory.live.get(stylus) === env.engravingStylusAllocation)
                engravingStylus = {$ref:(entities === levelEntities ? levelId : '')+'#/entities/objects/'+id};
            (entities.objects ??= {})[id] = row;
            objectState(env,obj,row,typeof placement==='function'?placement(obj):placement,false);
            if (obj.address === trapAddress && (row.type === 'beartrap' || row.type === 'land mine'))
                trapSetting = {object:id,position:[trap.tx,trap.ty],remainingTurns:trap.time_needed,forceBungle:!!trap.force_bungle};
            const extra = emptyEntityExtras && obj.oextra;
            if (extra && !extra.oname && !extra.omonst && !extra.omailcmd && !extra.omid) emptyEntityExtras.push(id);
            if (obj.cobj) row.contents = objects(obj.cobj,{kind:'contained',container:equipmentRef(id)},entities);
        }
        return nodes.map(objId);
    }
    if (!levelOnly) objects(globals('go').objs_deleted,{kind:'deleted'},globalEntities);
    if(!levelOnly && globals('gg').gmst_invent) objects(globals('gg').gmst_invent,{kind:'free'},globalEntities);
    if (!levelOnly) for (const name of ['uball','uchain']) {
        const piece=views.record('struct obj',env.transport.pointer(env.requireGlobal(name)));
        if (piece && piece.where===0 && !seenObjects.has(objId(piece))) objects(piece,{kind:'free'},globalEntities);
    }
    const inventory = levelOnly ? [] : objects(globals('gi').invent,{kind:'hero-inventory'},globalEntities);
    for (const [slot,name] of levelOnly ? [] : Object.entries(equipmentSlots)) {
        const addr = env.transport.pointer(env.requireGlobal(name));
        if (addr) equipment[slot] = equipmentRef(objId(views.record('struct obj',addr)));
    }
    if (!levelOnly && globals('gu').unweapon) equipment.showBashingReminder = true;
    for (const [list, head, kind] of [['floorObjects',level.objlist,'floor'],['buriedObjects',level.buriedobjlist,'buried']]) {
        if (head) levelOrdering[list] = objects(head,{kind,level:levelId},levelEntities);
    }
    const lists=[[level.monlist,'floor','monsters',levelEntities,levelOrdering]];
    if(!levelOnly){
        lists.push([globals('gm').migrating_mons,'migrating','migratingMonsters',globalEntities,globalOrdering],
            [globals('gm').mydogs,'following','followersInTransit',globalEntities,globalOrdering]);
        if(globals('gm').migrating_objs)globalOrdering.migratingObjects=objects(globals('gm').migrating_objs,()=>({kind:'migrating'}),globalEntities);
    }
    for(const [head,placement,list,entities,ordering] of lists){
        const mons=chain(head,m=>m.nmon);
        for(const mon of mons){
            const row={};
            monsterState(env,mon,row,false,placement);
            if (emptyEntityExtras && mon.mextra && mon.mextra.mcorpsenm === -1 && !Object.keys(row.extra).length)
                emptyEntityExtras.push(row.id);
            (entities.monsters??={})[row.id]=row;
            if(row.wormState.kind==='level worm'){
                const id=row.wormState.wormId,slot=mon.wormno;
                const worm=env.withWormSegments(w=>{
                    const segments=[];
                    for(let p=w.wtails[slot];p;p=p.nseg)segments.push([p.wx,p.wy]);
                    return {id,monster:{$ref:'#/entities/monsters/'+row.id},segments,nextGrowthMove:String(w.wgrowtime[slot])};
                });
                (entities.worms??={})[id]=worm;
            }
            if(mon.minvent)row.inventory=objects(mon.minvent,{kind:'monster-inventory',monster:{$ref:'#/entities/monsters/'+row.id}},entities);
            if(mon.mw)row.wielded=equipmentRef(objId(mon.mw));
        }
        if(mons.length)ordering[list]=mons.map(monId);
    }
    if(levelEntities.worms)
        levelOrdering.worms=Object.keys(levelEntities.worms).sort((a,b)=>numericId(a,'worm')-numericId(b,'worm'));
    const billed=new Map(),billEntities={};
    for(const mon of Object.values(levelEntities.monsters??{}))
        for(const entry of mon.extra.shopkeeper?.bill??[])if(entry.usedUp)billed.set(entry.objectId,mon.id);
    const billObjects=objects(globals('gb').billobjs,obj=>{
        const keeper=billed.get(objId(obj));
        if(!keeper)throw Error('Missing shopkeeper for '+objId(obj));
        return {kind:'shop-bill',shopkeeper:{$ref:levelId+'#/entities/monsters/'+keeper}};
    },billEntities);
    const billRecords=billEntities.objects??{};
    if(billObjects.length&&!levelOnly){
        Object.assign(globalEntities.objects??={},billRecords);
        globalOrdering.billObjects=billObjects;
    }
    for (const obj of Object.values(globalEntities.objects??{})) {
        const ref=obj.leashedMonster;
        if (ref && levelEntities.monsters?.[ref.$ref.split('/').at(-1)]) ref.$ref=levelId+ref.$ref;
    }
    const pileCells = new Set();
    for (const id of levelOrdering.floorObjects ?? []) {
        const [x,y] = levelEntities.objects[id].position;
        pileCells.add(y*80+x);
    }
    for (const cell of [...pileCells].sort((a,b)=>a-b)) {
        const x = cell%80, y = Math.floor(cell/80);
        const head = level.objects[x][y];
        if (head) (levelOrdering.piles ??= []).push({at:[x,y],objects:chain(head,o=>o.v.v_nexthere).map(objId)});
    }
    return {inventory,equipment,globalEntities,globalOrdering,levelEntities,levelOrdering,billObjects,billRecords,engravingStylus,trapSetting};

}

// Bill objects are globally named, but each level file owns its shopkeepers' batch.
export function partitionBillObjects(global,levelId,active) {
    const all=global.entities.objects??{},belongs=new Set(),batch=[];
    function mark(id){
        if(belongs.has(id))throw Error('Repeated billed object '+id);
        belongs.add(id);
        for(const child of all[id].contents??[])mark(child);
    }
    for(const id of global.ordering.billObjects??[]){
        const obj=all[id];
        const part=obj?.placement?.shopkeeper?.$ref.split('#')[0];
        if(!part)throw Error('Missing bill owner for '+id);
        if(part===levelId)batch.push(id);
        if(active ? part!==levelId : part===levelId)mark(id);
    }
    const objects=Object.fromEntries(Object.entries(all).filter(([id])=>active!==belongs.has(id)));
    return {...global,hero:active?global.hero:{inventory:[],equipment:{}},
        entities:{...active&&global.entities,objects},ordering:{...active&&global.ordering,billObjects:batch}};
}

export function writeEntities(env, global, levelPart) {
    const globals = gameGlobals(env), views = createNativeRecordViews(env), level = globals('svl').level;
    const monsters = new Map(), objects = new Map(), owner = new Map();
    function make(type) { return views.record(type,env.memory.calloc(1,env.ctypes.size(type))); }
    for (const part of [global,levelPart]) {
        for (const [id,row] of Object.entries(part.entities?.objects ?? {})) {
            if (row.id !== id || objects.has(id)) throw Error('Invalid object identity ' + id);
            const obj = make('struct obj');
            objectState(env,obj,row,row.placement,true,global.commandContext);
            const prizes = global.commandContext?.achievementTracking;
            if (id === prizes?.sokobanPrize || id === prizes?.minesPrize) obj.nomerge = 1;
            objects.set(id,obj); owner.set(id, part);
        }
        for (const [id,row] of Object.entries(part.entities?.monsters ?? {})) {
            if (row.id !== id || monsters.has(id)) throw Error('Invalid monster identity ' + id);
            const mon = make('struct monst');
            monsterState(env,mon,row,true,row.placement,global.commandContext); monsters.set(id,mon);
        }
    }
    function lookup(registry,id) {
        if (!registry.has(id)) throw Error('Dangling Livesnap entity ' + id);
        return registry.get(id);
    }
    const ordered = new Set();
    function link(ids, registry, next, accept) {
        let head = 0;
        for (const id of (ids ?? []).toReversed()) {
            const node = lookup(registry,id);
            if (ordered.has(id)) throw Error('Competing Livesnap entity owners for ' + id);
            ordered.add(id); accept?.(node,id);
            node[next] = head; head = node;
        }
        return head;
    }
    function objectChain(ids,placement, expectedPart, parent, parentId) {
        return link(ids,objects,'nobj',(obj,id) => {
            const part = owner.get(id), saved = part.entities.objects[id].placement;
            if (saved.kind !== placement || part !== expectedPart) throw Error('Inconsistent placement for ' + id);
            if (placement === 'contained' || placement === 'monster-inventory') {
                const container = placement === 'contained';
                const ref = container ? saved.container : saved.monster;
                if (ref?.$ref !== '#/entities/'+(container?'objects/':'monsters/')+parentId)
                    throw Error('Incorrect owner reference for ' + id);
                obj.v[container?'v_ocontainer':'v_ocarry'] = parent;
            }
        });
    }
    const deleted = Object.keys(global.entities.objects ?? {}).filter(id => global.entities.objects[id].placement.kind === 'deleted');
    if (deleted.length) globals('go').objs_deleted = objectChain(deleted,'deleted',global);
    if(global.tutorial?.suspension && global.hero.level)
        globals('gg').gmst_invent = objectChain(global.tutorial.suspension.hero.inventory,'free',global);
    globals('gi').invent = objectChain(global.hero.inventory,'hero-inventory',global);
    level.objlist = objectChain(levelPart.ordering.floorObjects,'floor',levelPart);
    level.buriedobjlist = objectChain(levelPart.ordering.buriedObjects,'buried',levelPart);
    const gm=globals('gm'), steed=global.hero.riding?.steed?.$ref.split('/').at(-1);
    function monChain(ids,part,...placements){
        return link(ids,monsters,'nmon',(mon,id)=>{
            const row=part.entities.monsters?.[id];
            if(!row || (placements.length && !placements.includes(row.placement)))throw Error('Invalid monster owner '+id);
            mon.minvent=objectChain(row.inventory,'monster-inventory',part,mon,id);
            if(row.wielded)mon.mw=lookup(objects,row.wielded.$ref.split('/').at(-1));
            if(id===steed){
                if(part!==levelPart || row.placement!=='floor' || mon.mx!==global.hero.position[0] || mon.my!==global.hero.position[1])
                    throw Error('Invalid Livesnap steed placement '+id);
            } else if(row.placement==='floor')level.monsters[mon.mx][mon.my]=mon;
            if(part===levelPart){
                if(row.placement==='deleted')globals('iflags','struct instance_flags').purge_monsters++;
                globals('gp').pending_terrain_effects|=Number(mon.mstate)&0x70000000;
            }
        });
    }
    // Rebuild the aggregate for this roster, including after staging inactive levels.
    globals('gp').pending_terrain_effects=0;
    level.monlist=monChain(levelPart.ordering.monsters,levelPart);
    const worms=levelPart.entities.worms??{},wormIds=levelPart.ordering.worms??[];
    const tailed=Object.values(levelPart.entities.monsters??{}).filter(m=>m.wormState.kind==='level worm');
    if(wormIds.length!==tailed.length || wormIds.length!==Object.keys(worms).length)
        throw Error('Invalid Livesnap worm ownership');
    let previousSlot=0;
    for(const id of wormIds){
        const row=worms[id],slot=numericId(id,'worm'),mon=lookup(monsters,row.monster.$ref.split('/').at(-1));
        if(slot<=previousSlot)throw Error('Invalid Livesnap worm slot order');
        previousSlot=slot;
        if(row.id!==id || mon.wormno!==slot)throw Error('Invalid Livesnap worm reference');
        env.withWormSegments(w=>{
            if(w.wtails[slot])throw Error('Duplicate Livesnap worm slot');
            let last;
            for(const [x,y] of row.segments){
                const p=w.newseg();
                p.nseg=0;p.wx=x;p.wy=y;
                if(last)last.nseg=p;else w.wtails[slot]=p;
                last=p;
            }
            w.wheads[slot]=last;
            w.wgrowtime[slot]=BigInt(row.nextGrowthMove);
        });
        env.resolve('place_wsegs')(Number(mon),0);
    }
    gm.migrating_mons=monChain(global.ordering?.migratingMonsters,global,'migrating','limbo');
    gm.mydogs=monChain(global.ordering?.followersInTransit,global,'following');
    gm.migrating_objs=objectChain(global.ordering?.migratingObjects,'migrating',global);
    globals('gb').billobjs=objectChain(global.ordering?.billObjects,'shop-bill',global);
    // Free and deleted objects have no active ownership index. Walk from all roots:
    // link adds children to the same Set, so a disconnected cycle stays unlinked.
    for (const [id,obj] of objects) if (obj.where === 0 || obj.where === 9) ordered.add(id);
    for (const id of ordered) {
        const part = owner.get(id), contents = part?.entities.objects[id].contents;
        if (contents?.length) objects.get(id).cobj = objectChain(contents,'contained',part,objects.get(id),id);
    }
    const piled = new Set();
    for (const {at:[x,y],objects:ids} of levelPart.ordering.piles ?? []) {
        let head = 0;
        for (const id of ids.toReversed()) {
            const node = lookup(objects,id);
            if (node.where !== 1 || node.ox !== x || node.oy !== y || piled.has(id)) throw Error('Invalid pile ' + id);
            piled.add(id); node.v.v_nexthere = head; head = node;
        }
        level.objects[x][y] = head;
    }
    for (const [id,obj] of objects) {
        if (obj.where === 1 && !piled.has(id)) throw Error('Missing pile entry ' + id);
        if (!ordered.has(id)) unsupported('unlinked object ' + id);
    }
    for(const id of monsters.keys())if(!ordered.has(id))throw Error('Unlinked monster '+id);
    for (const [slot,name] of Object.entries(equipmentSlots)) {
        const ref = global.hero.equipment[slot];
        const id = ref?.$ref?.split('/').pop();
        if (ref && !global.hero.inventory.includes(id)) throw Error('Equipment not in inventory ' + slot);
        env.transport.storePointer(env.requireGlobal(name), id ? env.address(lookup(objects,id)) : 0);
    }
    globals('gu').unweapon = Number(!!global.hero.equipment.showBashingReminder);
    return {objects,monsters};
}
