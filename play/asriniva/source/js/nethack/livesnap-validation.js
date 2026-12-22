import { MAX_NUM_WORMS } from '../const.js';
import { validateDescription } from './map-descriptions.js';
import { snap, optionalTtyExtensions } from './livesnap-extensions.js';
import { emptyExtra, punishmentOrder, refId, entityLink, signed64, entityNumber, onMap, distinct, fitsText, ruleset, defs, textLabel, textSpelling, invalid, sameJson } from './livesnap-state.js';
// Compile the assertions actually used by the version-1 interchange schema.
// The supplied module catalogue extends object and monster enums by base type.
import { directionBinding, backupKey, wizardOptionFields, mapOptionFields } from './livesnap-options.js';
import { engravingLines, destinationTraps } from './livesnap-level.js';
import { pendingRegionTypes } from './livesnap-regions.js';
import { closed, isObject as object } from './extension-loader.js';

const own = Object.hasOwn;
export const range = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
const coordxy = n => range(n,-32768,32767);
export function check(test, message) {
    if (!test) throw new TypeError('Invalid Livesnap: ' + message);
}
const nonempty = rows => Array.isArray(rows) && rows.length;
function validatePendingRegions(saved) {
    check(closed(saved,['regions']) &&
        nonempty(saved.regions), 'pending level regions');
    // levregion_add retains signed coordxy values. Placement clamps them only when the level is built.
    const bounds = r => Array.isArray(r) && r.length === 4 && [...r].every(coordxy);
    for (const row of saved.regions) {
        check(closed(row,['type','region'],['exclude','name','padding']) &&
            pendingRegionTypes.includes(row.type) && bounds(row.region) && (!own(row,'exclude') || bounds(row.exclude)) &&
            (!own(row,'padding') || coordxy(row.padding)) &&
            (!own(row,'name') || (typeof row.name === 'string' && !row.name.includes('\0'))), 'pending level region');
    }
}

function validateMapDescriptions(data) {
    check(closed(data, ['descriptions']) &&
        nonempty(data.descriptions), 'map descriptions');
    let previous = -1;
    for (const row of data.descriptions) {
        check(closed(row, ['position','text'], ['glyph','color']) &&
            onMap(row.position) && Object.values(row).every(v=>v!=null), 'map description row');
        validateDescription(row);
        const [x,y] = row.position, index = y * 80 + x;
        check(index > previous, 'map description position or order');
        previous = index;
    }
}

const supported = new Set(Object.values(snap));
const globalText = new Set([snap.fruitBytes, snap.wishBytes, snap.killerBytes,
    snap.messageBytes, snap.annotationBytes, snap.typeBytes]);
const flagOptions = new Map([
    [snap.configOptions,['configured options',['names'],{parsed:true,initial:true,messages:true}]],
    [snap.terrain,['terrain placement flags',['initialized','icedPools']]],
    [snap.travelCursor,['travel cursor',['active']]],
    [snap.soundOption,['sound option',['enabled']]],
    [snap.ttyOptions,['tty options',['nullPadding']]],
    [snap.mapOptions,['map options',['backgroundColors','pendingRedraw','pendingGlyphReset'],mapOptionFields]],
    [snap.wizardOptions,['wizard options',[],wizardOptionFields]]
]);
const {objectWornMask, monsterAggregateFlags} = ruleset.bitsets;
const objectMask = BigInt(objectWornMask.allowedMask);
const maskFor = names => objectWornMask.flags.reduce((mask, flag) =>
    names.includes(flag.key) ? mask | BigInt(flag.value) : mask, 0n);
const heroSlots = new Map(Object.entries(ruleset.bitsets.heroEquipmentSlots).map(([slot,names]) => [maskFor(names),slot]));
const heroMask = [...heroSlots.keys()].reduce((mask,bits) => mask | bits, 0n);
const ballBit = maskFor(ruleset.bitsets.punishmentSlots.ball), chainBit = maskFor(ruleset.bitsets.punishmentSlots.chain);
const punishmentMask = ballBit | chainBit;
const weaponBit = maskFor(['primary weapon']), monsterMask = maskFor(monsterAggregateFlags);
const equipmentMask = heroMask | monsterMask;

function validateHero(hero, parts, travel) {
    const {global}=parts, suspended=hero!==global.hero;
    if (suspended) {
        const level=parts[hero.level], {appearance}=hero.polymorph, {ball,chain,displayOrder}=hero.punishment;
        if (!level || level.identity.dungeon===global.dungeon.tutorialDungeon || !onMap(hero.position))
            invalid('suspended hero location');
        // The backup has no active disguise, bashing reminder or ball and chain slots.
        if (hero.equipment.showBashingReminder || appearance.kind!=='self' || appearance.descriptionKnown
            || ball || chain || displayOrder?.length) invalid('suspended hero context');
    } else if (!onMap(hero.position)) invalid('hero position');
    const {active, stuckTo} = hero.swallowing, steed = hero.riding.steed;
    if ((hero.trap.remainingTurns === 0) !== (hero.trap.kind === 'none')) invalid('hero trap duration');
    if (active && !stuckTo) invalid('missing swallower');
    if (active && steed) invalid('mounted while swallowed');
    // Ordinary grabs can be adjacent. Engulfing puts both actors on one square.
    const sharedSquare = active ? stuckTo : steed;
    if (sharedSquare) {
        const [level,id] = sharedSquare.$ref.split('#/entities/monsters/');
        const monster = parts[level]?.entities.monsters?.[id];
        const travelingSteed = steed && suspended;
        if (level !== (travelingSteed ? global.hero.level : hero.level) || monster?.placement !== 'floor'
            || (!travelingSteed && !sameJson(monster.position,hero.position)))
            invalid(active ? 'swallower placement' : 'steed placement');
    }
    const {reserved1, reserved2, reserved3, reserved4} = hero.conduct;
    if (reserved1 < 0) invalid('negative undo count');
    if (reserved2 || reserved3 || reserved4) invalid('reserved conduct counter');
    const transition = hero.destinationType;
    const pending = transition.mechanism !== 'ordinary' || transition.removePortal || transition.deferred;
    if (Boolean(pending) !== (hero.destinationLevel != null)) invalid('hero transition destination');
    if (travel ? !onMap(hero.travelTarget) : hero.travelTarget != null) invalid('hero travel target');
    if (Math.abs(hero.corridorTurnBias) > 2) invalid('corridor turn bias');
    const expected = equipmentFor(hero.inventory,global.entities.objects);
    for (const slot of heroSlots.values())
        if (hero.equipment[slot]?.$ref !== expected[slot]?.$ref) invalid('hero equipment for '+slot);
}

// The tutorial retains only the worn bits. Both heroes use the same slot rules.
export function equipmentFor(inventory,objects) {
    const equipment = {};
    let used = 0n;
    for (const id of inventory ?? []) {
        if (!objects?.[id]) invalid('inventory object '+id);
        const mask = BigInt(objects[id].wornMask) & equipmentMask;
        if (!mask) continue;
        const slot = heroSlots.get(mask);
        if (!slot) invalid('hero equipment mask for '+id);
        if (used & mask) invalid('hero equipment for '+slot,'Competing');
        used |= mask;
        equipment[slot] = entityLink('objects',id);
    }
    return equipment;
}

// Import clones records before validation. Built-ins such as Map survive
// that clone but would lose their contents on the next JSON export.
const primitives = {
    boolean:v=>typeof v==='boolean',
    string:v=>typeof v==='string',
    null:v=>v===null,
    number:Number.isFinite,
    object:v=>object(v) && Object.getPrototypeOf(v)===Object.prototype
};
// Only these restricted object enums inherit a module object's base type.
// Glyph kinds such as "corpse" and playable races remain closed.
const objectFields=new Set([
    ...defs.object.oneOf.map(c=>c.properties.type),
    ...defs.monsterAppearance.oneOf.filter(c=>c.properties.kind.const==='object').map(c=>c.properties.value),
    defs.lockAttemptMethod.oneOf[0].properties.tool
]);
// Native turn counters are signed longs. Other int64 fields can hold
// unsigned identities or masks. Summary metadata never enters the engine.
const turnLabels={
    move:'turn counter',moves:'turn counter',heroSequence:'turn counter',lastActiveMove:'turn counter',
    deadline:'timer deadline',stasisUntilMove:'level stasis deadline',nextGrowthMove:'worm growth deadline',
    completionMove:'engraving completion move',createdMove:'shop damage',repairCost:'shop damage',
    statusTimeShown:'statusTimeShown'
};
function compile(replay, additions = {}) {
    const cache=new WeakMap(), tags=new WeakMap();
    // In v1 each complete ruleset table has a distinct entry schema, even
    // when both the active and suspended hero use the same table.
    const registry={
        propertyState:'property',skillEntry:'skill',monsterVitality:'monster',artifactState:'artifact',
        objectDefinitionOverlay:'object',objectTypeKnowledge:'object',appearanceDefinitionOverlay:'objectAppearance'
    };
    for(const group of new Set(Object.values(registry))){
        const node=defs['enum_'+group], keys=new Set(node.enum);
        for(const {key} of additions[group]??[])keys.add(key);
        tags.set(node,keys);
    }
    function property(node,key,field) {
        const test=validator(field);
        // In v1 the three gameplay int64 strings are unsigned flag words.
        // The tty clamps history capacity when it creates the message window.
        if(node===defs.gameplayFlags){
            if(field.$ref==='#/$defs/int64')return v=>test(v) && range(Number(v),0,0xffffffff);
            if(key==='messageHistoryLimit')return v=>range(v,20,128);
            if(field.type==='integer')return v=>test(v) && (v|0)===v;
        }
        // All v1 coordinate arrays (tracks, doors and worm segments) use
        // signed coordxy, including the off-map points of detached worms.
        if(field.items?.$ref==='#/$defs/coord')
            return v=>test(v) && (v.every(p=>p.every(coordxy)) ||
                invalid((key==='slots'?'hero track':key)+' coordinate outside native range'));
        // A stale alignment cache is ignored on restore.
        const count=(node===defs.commandContextState || node===defs.historyState) && key.endsWith('Count');
        const turn=key.endsWith('Move') && field.$ref==='#/$defs/int64' && key!=='monsterAlignmentCacheMove';
        const label=turnLabels[key] ?? (count || turn ? key : null);
        if(!label || node===defs.manifestSummary || node===defs.levelSummary)return test;
        const fits=count ? (key==='wizardCount' ? n=>n>>>0===n : n=>(n|0)===n)
            : v=>v==null || v.length<19 || signed64(v);
        return value=>test(value) && (fits(value) || invalid(label+' outside native range'));
    }
    function validator(node) {
        if(node.$ref){
            const check=validator(defs[refId(node)]);
            const kinds=node['x-livesnap-targetKinds'];
            if(kinds)return value=>check(value) && kinds.includes(value.$ref.split('/')[2]);
            const historical=node['x-livesnap-historicalKind'];
            return historical ? value=>!!entityNumber(value,historical.slice(0,-1)) : check;
        }
        if(cache.has(node))return cache.get(node);
        // Recursive schemas (notably JSON extension values) resolve through this closure.
        let validate;
        cache.set(node,value=>validate(value));
        const tests=[];
        // Version 1 uses single types. Every integer has both bounds and
        // the only number schema is an unrestricted module JSON value.
        const {type,minimum,maximum,minLength,maxLength}=node;
        if(type==='integer')tests.push(v=>range(v,minimum,maximum));
        else if(type==='array'){
            // Every v1 map column covers the complete 80 by 21 grid.
            if(own(node,'x-livesnap-columnDefault'))tests.push(v=>v?.length===1680 || invalid('level column length'));
            const item=validator(node.items);
            // Unique v1 arrays contain strings or flat records. Compare records in schema order.
            const fields=node.uniqueItems && defs[refId(node.items)]?.properties;
            const keys=fields && Object.keys(fields);
            tests.push(v=>{
                if(!Array.isArray(v) || v.length<(node.minItems??0) || v.length>(node.maxItems??Infinity)
                    || Object.keys(v).length!==v.length)return false;
                // Iterate holes too. A named property can hide one in the key count.
                const unique=node.uniqueItems && new Set();
                let previous;
                for(const value of v){
                    if(value===undefined || (value!==previous && !item(value)))return false;
                    if(unique)unique.add(keys ? JSON.stringify(value,keys) : value);
                    previous=value;
                }
                return !unique || unique.size===v.length;
            });
        }else if(type)tests.push(primitives[type]);
        if(node.enum || own(node,'const')){
            const allowed=tags.get(node)??new Set(node.enum??[node.const]);
            if(objectFields.has(node))for(const {key,like} of additions.object??[])
                if(allowed.has(like))allowed.add(key);
            tags.set(node,allowed);
            tests.push(v=>allowed.has(v));
        }
        if(node.anyOf)tests.push(node.anyOf.map(validator).reduce((a,b)=>v=>a(v)||b(v)));
        if(node.oneOf){
            const choices=node.oneOf, branches=choices.map(validator);
            const oneMatch=v=>branches.reduce((count,test)=>count+Number(test(v)),0)===1;
            // Use the same module-expanded tags as the field validators. Some
            // appearances share a kind and still need the full oneOf check.
            const field=['kind','type','placement'].find(key=>choices.every(c=>
                c.required?.includes(key) && tags.has(c.properties[key])));
            if(field){
                const index=new Map();
                choices.forEach((c,i)=>{
                    for(const tag of tags.get(c.properties[field]))
                        index.set(tag,index.has(tag) ? oneMatch : branches[i]);
                });
                tests.push(v=>index.get(v?.[field])?.(v)??false);
            }else tests.push(oneMatch);
        }
        if(node.allOf)tests.push(...node.allOf.map(validator));
        if(node.if){const cond=validator(node.if),then=validator(node.then);tests.push(v=>!cond(v)||then(v));}
        if(node.pattern){const re=new RegExp(node.pattern,'u');tests.push(v=>re.test(v));}
        const limit=node['x-livesnap-maximum'];
        if(limit!==undefined)tests.push(v=>v.length<limit.length ||
            (v.length===limit.length && v<=limit));
        // All version 1 string minima are one, independent of UTF-16 width.
        if(minLength)tests.push(v=>!!v.length);
        if(maxLength)tests.push(v=>fitsText(v,maxLength));
        const extra=node.additionalProperties;
        if(node.properties||extra!==undefined||node.required){
            const props=new Map(Object.entries(node.properties??{}).map(([k,s])=>[k,property(node,k,s)]));
            const fallback=typeof extra==='object'?validator(extra):()=>extra!==false;
            // Egg knowledge is the only boolean-valued map. False entries may be omitted.
            const sparse=extra?.type==='boolean', group=sparse?'monster':registry[refId(extra)];
            const keys=group && tags.get(defs['enum_'+group]);
            const required=node.required??[];
            tests.push(v=>{
                if(!type && !object(v))return true;
                for(const key of required)if(!own(v,key))return false;
                let count=0;
                for(const key in v)if(own(v,key)){
                    if(keys && !keys.has(key) || !(props.get(key)??fallback)(v[key]))return false;
                    count++;
                }
                return !keys || sparse || count===keys.size;
            });
        }
        // Scope successful checks to this schema and to immutable private replay documents.
        const seen=replay && [defs.levelDocument,defs.map,defs.staticOverlays,
            defs.knowledgeState,defs.progressState,defs.dungeonState,defs.rngState].includes(node)
            ? new WeakSet() : null;
        validate=tests.length===1 ? tests[0] : v=>{
            if(seen?.has(v))return true;
            for(const test of tests)if(!test(v))return false;
            seen?.add(v);
            return true;
        };
        cache.set(node,validate);
        return validate;
    }
    return Object.fromEntries(['manifest','globalDocument','levelDocument','presentationDocument'].map(key=>[key,validator(defs[key])]));
}
const ordinary={}, privateReplay={};
export function documentChecks(global,replay=false) {
    const cache=replay ? privateReplay : ordinary;
    const modules=global?.extensions?.[snap.modules];
    if (!modules) return cache.standard??=compile(replay);
    const types={object:modules.objectTypes,monster:modules.monsterTypes,artifact:modules.artifactTypes};
    const key=JSON.stringify(types);
    if (cache.key!==key) Object.assign(cache,{key,checks:compile(replay,types)});
    return cache.checks;
}

function validateBoundaryStreams({levels, keyed} = {}) {
    if (levels?.some(({dungeonNumber:d,levelNumber:n},i) => i && (d < levels[i-1].dungeonNumber ||
        d === levels[i-1].dungeonNumber && n <= levels[i-1].levelNumber))) invalid('level-stream order');
    if (!keyed) return;
    const {keys, labels, counts, monsters} = keyed, events = defs.keyedEventStream.properties.key.enum;
    if (keys.some((row,i) => row.key !== events[i])) invalid('event-stream order');
    for (const [rows,field] of [[counts,'label'], [labels,'label'], [monsters,'monsterId']])
        if (rows?.some((row,i) => i && row[field] <= rows[i-1][field])) invalid('keyed-stream order');
    if (labels?.some(({label}) => !events.some(event => label.startsWith(event + '|'))))
        invalid('event-stream label');
}

// Check ownership before allocating any native lists. Only reachable containers
// contribute children, so a detached cycle cannot account for its own members.
function validateChains({entities,ordering,hero,tutorial},billed) {
    const {monsters={},objects={}}=entities, linked=new Set();
    function claim(id) {
        if(linked.has(id))invalid('duplicate owner for '+id);
        linked.add(id);
    }
    function chain(ids,kind,parent) {
        for(const id of ids??[]) {
            const p=objects[id]?.placement;
            if(p?.kind!==kind || (parent && refId(p.container??p.monster)!==parent))
                invalid('object owner '+id);
            claim(id);
            // Children of a used-up bill item travel with its shopkeeper.
            if(billed?.has(parent))billed.set(id,billed.get(parent));
        }
    }
    function roster(ids,...placements) {
        for(const id of ids??[]) {
            const row=monsters[id];
            if(!placements.includes(row?.placement))throw Error('Invalid monster owner '+id);
            claim(id);
            chain(row.inventory,'monster-inventory',id);
        }
    }
    if(hero) {
        roster(ordering.migratingMonsters,'migrating','limbo');
        roster(ordering.followersInTransit,'following');
        chain(hero.inventory,'hero-inventory');
        chain(tutorial?.suspension?.hero.inventory,'free');
        chain(ordering.migratingObjects,'migrating');
        chain(ordering.billObjects,'shop-bill');
        for(const {id,placement} of Object.values(objects))
            if(placement.kind==='deleted' || placement.kind==='free')linked.add(id);
    } else {
        roster(ordering.monsters,'floor','limbo','detached','deleted');
        chain(ordering.floorObjects,'floor');
        chain(ordering.buriedObjects,'buried');
    }
    for(const id of linked)chain(objects[id]?.contents,'contained',id);
    if(linked.size!==Object.keys(objects).length+Object.keys(monsters).length)
        invalid('unlinked object or monster');
}

export function validateReferences(manifest,parts) {
    const requirements=new Set(),entitiesById=new Map();
    const {global} = parts, {hero, commandContext:context, tutorial} = global;
    const suspension = tutorial?.suspension, suspended = suspension?.hero;
    const current=parts[manifest.currentLevel];
    check(!!suspension===(current.identity.dungeon===global.dungeon.tutorialDungeon),'tutorial suspension and current dungeon');
    // Retain the wire order when resolving creditors, independent of level iteration order.
    const bills=global.ordering.billObjects??[], billed=new Map(bills.map(id=>[id,null]));
    if(billed.size!==bills.length)invalid('repeated shop bill object');
    function validateCemetery(entries) {
        for (const grave of entries ?? []) {
            if (!onMap(grave.position) || !/^\d{14}$/.test(grave.deathDatetime)
                || grave.who.includes('\0') || grave.deathReason.includes('\0'))
                invalid('cemetery entry');
        }
    }
    const fruits = new Set();
    for (const {id} of global.staticOverlays.fruits ?? []) {
        if (!range(entityNumber(id,'fruit'),1,127) || fruits.has(id)) invalid('fruit identity ' + id);
        fruits.add(id);
    }
    function checkFruit(id, spe) {
        if (id == null) return;
        if (!fruits.has(id)) invalid('fruit ' + id,'Unknown');
        if (spe != null) {
            const raw = 'fruit:' + spe;
            if (id !== (fruits.has(raw) ? raw : context.currentFruit)) invalid('fruit spe');
        }
    }
    checkFruit(context.currentFruit);
    checkFruit(hero.polymorph.appearance?.fruit);
    checkFruit(suspended?.polymorph.appearance?.fruit);
    const overview=global.knowledge.levelOverview ?? {};
    for (const memory of Object.values(overview)) validateCemetery(memory.finalRestingPlaces);
    validateBoundaryStreams(global.rng.boundaryReseeding);
    validateHero(hero, parts, context.travel);
    if (suspended) validateHero(suspended, parts, false);
    const punishment = hero.punishment, attached = new Set();
    if (Boolean(punishment.ball) !== Boolean(punishment.chain)) invalid('punishment','Incomplete');
    for (const [slot,type,bit] of [['ball','heavy iron ball',ballBit],['chain','iron chain',chainBit]]) {
        if (!punishment[slot]) continue;
        const [scope,id] = punishment[slot].$ref.split('#/entities/objects/');
        const part = scope || 'global', piece = parts[part]?.entities?.objects?.[id];
        const placement = piece?.placement.kind;
        const validOwner = part === 'global' ? placement === 'free' || (slot === 'ball' && placement === 'hero-inventory')
            : part === current.levelId && placement === 'floor';
        if (!validOwner || piece.type !== type || (BigInt(piece.wornMask) & punishmentMask) !== bit)
            invalid('punishment '+slot);
        attached.add(id);
    }
    if(!sameJson(punishment.displayOrder??[],punishmentOrder(punishment,current.ordering.piles)??[]))
        invalid('punishment display order');
    const target=context.rememberedTravelTarget;
    if(target && !onMap(target))invalid('remembered travel target');
    function checkText(key,raw,part) {
        const label=textLabel(key);
        check(object(raw) && Object.keys(raw).length, label);
        const fruit=key===snap.fruitBytes;
        for (const [id,bytes] of Object.entries(raw)) {
            let name, limit;
            if (key===snap.cemeteryBytes) {
                const match=/^(level:[1-9]\d*):(0|[1-9]\d*):(who|deathReason)$/.exec(id);
                check(match, label);
                const [,levelId,i,field]=match;
                const entries=part===global ? overview[levelId]?.finalRestingPlaces : part.entities.cemetery;
                check(part===global ? !global.extensions?.[snap.overviewFallback]?.levels?.includes(levelId)
                    : part.levelId===levelId, label);
                name=entries?.[i]?.[field];
                limit=field==='who' ? 49 : 101;
            } else if (key===snap.killerBytes) {
                name=id==='immediate' ? global.progress.immediateKiller?.name
                    : /^(0|[1-9]\d*)$/.test(id) && global.progress.delayedKillers?.[id]?.name;
                limit=256;
            } else if (fruit) {
                name=id==='preferred' ? global.player.fruitName : global.staticOverlays.fruits?.find(f=>f.id===id)?.name;
                limit=32;
            } else if (key===snap.typeBytes) {
                name=global.knowledge.objectTypeKnowledge[id]?.userName;
                limit=63;
            } else if (key===snap.annotationBytes) {
                name=overview[id]?.customName;
                limit=256;
            } else if (key===snap.wishBytes) {
                name=/^(0|[1-9][0-9]?)$/.test(id) && global.history.wishHistory?.[id];
                limit=256;
            } else {
                const entry=/^(messages|gameLog):(0|[1-9][0-9]*)$/.exec(id);
                if (entry) name=global.history[entry[1]]?.[entry[2]]?.text;
                else if (id==='pendingMessage') name=global.history.pendingMessage?.text;
                else if (id==='repeatSuppressionMessage') name=global.history.repeatSuppressionMessage;
                limit=entry?.[1]==='gameLog' ? 512 : id==='repeatSuppressionMessage' ? 256 : 300;
            }
            // Fruit and farlook use context-dependent spellings checked during restore.
            const contextual = fruit || (key===snap.messageBytes && name?.startsWith?.('\uFFFD        '));
            check(typeof name==='string' && name.includes('\uFFFD') && !name.includes('\0')
                && textSpelling(bytes,name,limit,contextual ? '' : undefined), label);
        }
    }
    function checkExtension(key,state,owner,part) {
        if (!supported.has(key)) {
            if (owner !== manifest || manifest.requirements?.includes(key)) invalid('unsupported extension ' + key);
            return;
        }
        if (owner === manifest) invalid('manifest extension owner');
        if (optionalTtyExtensions.has(key)) {
            if (owner !== parts.presentation) invalid('tty presentation owner');
            return;
        }
        // Older saves required these display settings on the global document.
        if (owner===parts.presentation && (key===snap.mapOptions || key===snap.ttyOptions)) {
            if (own(global.extensions??{},key)) invalid('duplicate display option');
            return checkGlobal(key,state);
        }
        requirements.add(key);
        const entities=part.entities;
        switch (key) {
        case snap.pendingCloud:
            return check(part === current && entities?.regions?.[owner.id] === owner
                && owner.visible && closed(state,['pending']) && state.pending === true, 'pending cloud');
        case snap.absentMonster: {
            const id=state?.monster;
            if (entities?.regions?.[owner.id]!==owner || owner.attachment.kind!=='none'
                || !entityNumber(id,'monster')
                || Object.keys(state).length!==1 || entitiesById.has(id))
                invalid('absent region monster');
            return;
        }
        case snap.engravingBytes:
            if (entities?.engravings?.[owner.id]!==owner) invalid('engraving text bytes owner');
            return;
        case snap.saddleHistory:
        case snap.objectBytes:
            if (entities?.objects?.[owner.id]!==owner)
                invalid(textLabel(key)+' owner');
            return;
        case snap.customerBytes:
        case snap.monsterBytes:
            if (key===snap.customerBytes && !owner.extra?.shopkeeper) invalid('shop customer name bytes owner');
            if (entities?.monsters?.[owner.id]!==owner
                && !Object.values(entities?.objects??{}).some(obj=>obj.extra.attachedMonster===owner))
                invalid('monster name bytes owner');
            return;
        case snap.reflection:
            if (owner!==current || !global.extensions?.[snap.modules])
                invalid('reflection backing owner');
            return;
        case snap.descriptions:
            check(owner===part && owner.format==='nethack-livesnap-level-1','map descriptions extension owner');
            return validateMapDescriptions(state);
        case snap.cemeteryBytes:
            if (owner!==global && (owner!==part || owner.format!=='nethack-livesnap-level-1'))
                invalid('cemetery text bytes owner');
            return checkText(key,state,part);
        }
        // All remaining capabilities describe the global document.
        if (owner!==global) invalid(key===snap.transfer?'pending hero transfer owner':'global extension owner');
        checkGlobal(key,state);
    }
    function checkGlobal(key,state) {
        if (globalText.has(key)) return checkText(key,state,global);
        if (key===snap.pendingRegions) return validatePendingRegions(state);
        if (key===snap.alignmentCache) {
            check(closed(state, ['monsterAlignmentCacheMove'], ['monsterAlignmentCacheSpecialLevel'])
                && typeof state.monsterAlignmentCacheMove === 'string' && /^[1-9][0-9]{0,18}$/.test(state.monsterAlignmentCacheMove)
                && (!own(state, 'monsterAlignmentCacheSpecialLevel') || Object.values(global.dungeon.specialLevels ?? {})
                    .some(level => level.level === state.monsterAlignmentCacheSpecialLevel))
                && !BigInt(context.monsterAlignmentCacheMove ?? 0) && !context.monsterAlignmentCacheSpecialLevel,
                'tutorial alignment cache');
            const cached = BigInt(state.monsterAlignmentCacheMove), move = BigInt(global.time.moves);
            check(cached <= 0x7fffffffffffffffn && cached !== move && (cached > move || (suspension && cached >= BigInt(suspension.moves))),
                'unreachable tutorial alignment cache move');
            return;
        }
        if (key===snap.emptyExtras || key===snap.overviewFallback) {
            const extras=key===snap.emptyExtras, field=extras?'entities':'levels', ids=state?.[field];
            check(closed(state,[field]) && nonempty(ids) && distinct(ids),
                extras?'empty entity extras':'overview cemetery levels');
            if (extras) {
                for (const id of ids) {
                    const row=entitiesById.get(id);
                    check(row && emptyExtra(row),'empty extra owner');
                }
            } else for (const id of ids) {
                const graves = parts[id]?.entities?.cemetery, places = overview[id]?.finalRestingPlaces;
                const grave = ({known=false,...rest}) => ({known,...rest});
                check(typeof id === 'string' && Array.isArray(graves) &&
                    sameJson(graves.map(grave), places?.map(grave)), 'overview cemetery fallback');
            }
            return;
        }
        const flags=flagOptions.get(key);
        if (flags) {
            const [label,required,optional]=flags;
            if (!(closed(state,required,Object.keys(optional??{})) && Object.keys(state).length
                && (key!==snap.wizardOptions || global.gameplayFlags.debugMode))) invalid(label);
            for (const [field,value] of Object.entries(state)) {
                if (field==='names') {
                    if (!(Array.isArray(value) && (value.length || Object.keys(state).length>1)
                        && value.every(name=>typeof name==='string') && distinct(value))) invalid(label);
                } else if (field==='parsed' ? value!==true : typeof value!=='boolean') invalid(label);
            }
            return;
        }
        if (key===snap.promptKey){
            const byte=state?.byte;
            if(!range(byte,0,255) || Object.keys(state).length!==1)
                invalid('extended command prompt key');
        } else if (key===snap.trapSetting) {
            const id=state?.object;
            const tool=global.entities.objects?.[id] ?? current.entities.objects?.[id];
            if (typeof id!=='string' || (tool?.type!=='beartrap' && tool?.type!=='land mine')
                || !onMap(state.position) || !range(state.remainingTurns,0,14) || typeof state.forceBungle!=='boolean'
                || Object.keys(state).length!==4)
                invalid('trap-setting state');
        } else if (key===snap.bindingOrder) {
            const {stock,moved,missing,keys=missing}=state??{};
            const compact=missing && Object.keys(state).length===1;
            if(!Array.isArray(keys) || !compact && !closed(state,['keys'],['stock','moved','missing'])
                || [stock,moved,missing].some(list=>list!==undefined && (!nonempty(list) || !distinct(list) || list.some(key=>!keys.includes(key))))
                || keys.length<(compact||stock||moved?1:2) || keys.length>255 || !distinct(keys)
                || keys.some(key=>!range(key,1,255)))
                invalid('binding order');
        } else if (key===snap.covered) {
            const layouts=['vi','vi swapped y/z','keypad','phone digit','pc meta-0','space'];
            if(!state || !Object.keys(state).length || !Object.entries(state).every(([kind,rows])=>
                ['covered','released','backups','assignments'].includes(kind) && nonempty(rows) && rows.every((r,i)=>{
                    if(!r || !range(r.byte,1,255) || (i && rows[i-1].byte>=r.byte)
                        || typeof r.command!=='string')return false;
                    if(kind==='backups' || (kind==='released' && Object.keys(r).length===2))
                        return Object.keys(r).length===2 && backupKey(r.byte) && (kind==='backups' || r.byte<128);
                    return typeof r.original==='string' && layouts.includes(r.layout) && (Object.keys(r).length===4 ||
                        ((kind==='covered' && r.swapped===true || kind==='assignments' && directionBinding(r.byte) && r.moved===true) && Object.keys(r).length===5));
                })) || state.covered?.some(c=>state.released?.some(r=>r.byte===c.byte && (!c.swapped || r.original!==undefined))))
                invalid('covered bindings');
        } else if (key===snap.crashOptions) {
            if (!object(state) || !Object.keys(state).length) invalid('crash options');
            for (const [key,v] of Object.entries(state)) {
                if (key==='crash_urlmax' && (v===-1 || range(v,75,2147483647))) continue;
                // parseoptions accepts at most BUFSZ/2 native bytes in one option.
                if ((key==='crash_email' || key==='crash_name') &&
                    (v===null || (typeof v==='string' && v.length<=128 && !/[^\x01-\xff]/.test(v)))) continue;
                invalid('crash options');
            }
        }
    }
    function visit(part,key,value,owner){
        if(!value || typeof value!=='object')return;
        if(Array.isArray(value)){
            for(const child of value) visit(part,'',child);
            return;
        }
        // The validated v1 level map has no entity references or extension bags.
        if(key==='map' && owner===parts[part])return;
        if(key==='extensions'){
            for (const [name,state] of Object.entries(value)) checkExtension(name,state,owner,parts[part]);
            return; // Extension payloads own their internal identifiers.
        }
        // LevelAddress alone carries a numeric ledger in the closed v1 schema.
        // Limbo monsters can retain one on any level, including inactive ones.
        if(typeof value.ledger==='number'){
            const {ledger,dungeon,levelId,depth}=value, branch=global.dungeon.dungeons[dungeon];
            const local=ledger-branch?.ledgerStart;
            check(branch && local>=1 && local<=branch.levelCount && levelId==='level:'+ledger
                && depth===branch.depthStart+local-1, 'inconsistent level address '+levelId);
            return;
        }
        if(own(value,'$ref')){
            const [scope,kind,id]=value.$ref.split(/#\/entities\/|\//);
            if(scope===part)invalid('same-part reference '+value.$ref);
            if(!own(parts[scope||part]?.entities?.[kind]??{},id))
                invalid('reference '+value.$ref+' in '+part,'Unresolved');
            return;
        }
        for(const name in value)if(own(value,name))visit(part,name,value[name],value);
    }
    for (const [key,state] of Object.entries(manifest.extensions??{})) checkExtension(key,state,manifest,manifest);
    for(const [part,doc] of Object.entries(parts)){
        if(doc.levelId){
            validateCemetery(doc.entities.cemetery);
            for(const damage of doc.entities.shopDamage??[]){
                if(!onMap(damage.position))invalid('shop damage position in '+part);
            }
            // The same floor objects appear once in each of two independent orders.
            const {floorObjects = []} = doc.ordering, floor = new Set(floorObjects);
            if (floor.size !== floorObjects.length) invalid('duplicate floor object');
            let lastPile = -1;
            for (const {at,objects=[]} of doc.ordering.piles ?? []) {
                const cell = 80 * at[1] + at[0];
                if (!onMap(at) || cell <= lastPile) invalid('pile order in '+part);
                lastPile = cell;
                for (const id of objects)
                    if (!floor.delete(id) || !sameJson(doc.entities.objects?.[id]?.position,at)) invalid('pile entry '+id);
            }
            if (floor.size) invalid('missing pile entry');
            for(const [kind,prefix] of [['traps','trap'],['engravings','engraving'],['stairs','stair']]){
                const rows=doc.entities[kind]??{}, unlinked=new Set(Object.keys(rows));
                for(const id of doc.ordering[kind]??[]){
                    const row=rows[id];
                    if(!unlinked.delete(id) || row.id!==id || !onMap(row.position) || id!==prefix+':'+row.position.join(':'))
                        invalid(kind+' entry '+id+' in '+part);
                    if(kind==='engravings')engravingLines(row);
                    if(kind==='traps' && ((row.destinationLevel!=null && !destinationTraps.includes(row.type))
                        || (row.destinationPosition && !onMap(row.destinationPosition))
                        || (row.type==='rolling boulder trap' && (!onMap(row.launchPosition) || !onMap(row.secondaryLaunchPosition)))))
                        invalid('trap destination '+id+' in '+part);
                }
                if(unlinked.size)invalid(kind+' order in '+part,'Incomplete');
            }
        }
        let tails = 0;
        const occupied = new Set();
        function occupy(position,id,steed=false){
            if(!onMap(position))invalid('entity position '+id);
            if(steed)return;
            const cell = position[1]*80 + position[0];
            if(occupied.has(cell))invalid('monster position '+id,'Duplicate');
            occupied.add(cell);
        }
        for(const kind of ['objects','monsters']){
            const singular=kind.slice(0,-1);
            for(const [id,row] of Object.entries(doc.entities?.[kind]??{})){
                if(row.id!==id || !entityNumber(id,singular))throw Error('Invalid '+singular+' identity '+id);
                checkFruit(row.fruit ?? row.appearance?.fruit, row.fruit && row.unmodeledState?.spe);
                checkFruit(row.extra?.attachedMonster?.appearance?.fruit);
                const worn = BigInt(row.wornMask), allowed = kind === 'objects' ? objectMask : monsterMask;
                if ((worn & ~allowed) !== 0n ||
                    (row.extra?.attachedMonster && (BigInt(row.extra.attachedMonster.wornMask) & ~monsterMask) !== 0n))
                    invalid('equipment mask for '+id);
                if (kind === 'monsters') {
                    const worm = row.wormState;
                    if (worm.wormId) tails++;
                    if (worm.segmentCount >= MAX_NUM_WORMS) invalid('detached worm length');
                    const wielded = refId(row.wielded), pack = row.inventory ?? [];
                    let armor = 0n;
                    for (const item of pack) {
                        const object = doc.entities.objects?.[item];
                        if (!object) invalid('inventory object '+item,'Missing');
                        const mask = BigInt(object.wornMask);
                        if (Boolean(mask & weaponBit) !== (item === wielded))
                            invalid('wielded weapon for '+id);
                        const slots = mask & equipmentMask;
                        if ((slots & ~(monsterMask | weaponBit)) || (slots & (slots - 1n)) || (armor & mask)) invalid('monster equipment for '+id,'Competing');
                        armor |= mask & monsterMask;
                    }
                    if ((wielded && !pack.includes(wielded)) || armor !== worn)
                        invalid('monster equipment for '+id);
                    if (doc.levelId) for(const entry of row.extra?.shopkeeper?.bill??[]){
                        if(!entry.usedUp)continue;
                        const creditor=global.entities.objects?.[entry.objectId]?.placement.shopkeeper?.$ref;
                        if(!row.statuses?.shopkeeper || creditor!==part+'#/entities/monsters/'+id || billed.get(entry.objectId)!==null)
                            invalid('shop bill for '+entry.objectId);
                        billed.set(entry.objectId,doc);
                    }
                    if(row.placement==='floor' && (row.position || !row.statuses.vaultGuard))
                        occupy(row.position,id,hero.riding?.steed?.$ref === part+'#/entities/monsters/'+id);
                }else{
                    if ((worn & equipmentMask)
                        && !['hero-inventory','monster-inventory'].includes(row.placement.kind)
                        && !(row.placement.kind==='free' && suspended?.inventory?.includes(id)))
                        invalid('equipment '+id,'Uncarried');
                    if ((worn & punishmentMask) && !attached.has(id))
                        invalid('punishment object '+id,'Unattached');
                    if(row.placement.kind==='shop-bill' && !billed.has(id))invalid('unlisted shop bill '+id);
                    const onLevel=row.placement.kind==='floor' || row.placement.kind==='buried';
                    if(onLevel ? row.placement.level!==part || !onMap(row.position) : row.position!=null)
                        invalid('object placement for '+id);
                }
                if(entitiesById.has(id))throw TypeError('Livesnap identity appears in multiple parts: '+id);
                entitiesById.set(id,row);
            }
        }
        if(doc.levelId)validateChains(doc);
        const order=doc.ordering?.worms??[], worms=doc.entities?.worms??{};
        if(order.length!==tails || Object.keys(worms).length!==tails)invalid('worm ownership');
        let previous=0;
        for(const id of order){
            const slot=entityNumber(id,'worm'), worm=worms[id];
            if(slot<=previous || slot>=MAX_NUM_WORMS)invalid('worm slot order or range');
            previous=slot;
            const owner=doc.entities.monsters?.[refId(worm?.monster)];
            if(worm?.id!==id || owner?.wormState.wormId!==id)invalid('worm owner '+id);
            if(owner.placement==='floor'){
                const head = worm.segments.at(-1);
                if(!onMap(head) || !sameJson(head,owner.position))
                    invalid('worm head '+id);
                for(let i=0;i<worm.segments.length-1;i++)occupy(worm.segments[i],id);
            }
        }
    }
    // All shopkeepers are known now, independent of part order.
    validateChains(global,billed);
    // An extension may name an entity in a later part, regardless of JSON key order.
    for(const part of Object.keys(parts))visit(part,'',parts[part]);
    if(!sameJson([...requirements].sort(),manifest.requirements??[]))
        throw TypeError('Livesnap extension requirements do not match parts');
    return billed;
}
