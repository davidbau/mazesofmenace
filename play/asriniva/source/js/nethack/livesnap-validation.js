import { snap, entityNumber, onMap, distinct, ruleset, defs, textSpelling, invalid, sameJson } from './livesnap-state.js';
// Compile the assertions actually used by the version-1 interchange schema.
// The supplied module catalogue extends object and monster enums by base type.
import { directionBinding, viDirections, keypadDirections, wizardOptionFields, mapOptionFields } from './livesnap-options.js';
import { validateEngravingBytes } from './livesnap-level.js';
import { pendingRegionTypes } from './livesnap-regions.js';
import { isObject as object } from './extension-loader.js';

const own = Object.hasOwn;
export const range = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
export const coordxy = n => range(n,-32768,32767);
export function check(test, message) {
    if (!test) throw new TypeError('Invalid Livesnap: ' + message);
}
export function closed(value, required, optional = []) {
    return object(value) && required.every(key => own(value, key)) &&
        Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function validatePendingRegions(saved) {
    check(closed(saved,['regions']) &&
        Array.isArray(saved.regions) && saved.regions.length > 0, 'pending level regions');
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
        Array.isArray(data.descriptions) && data.descriptions.length > 0, 'map descriptions');
    let previous = -1;
    for (const row of data.descriptions) {
        check(closed(row, ['position','text'], ['glyph','color']) &&
            Array.isArray(row.position) && row.position.length === 2 &&
            (!own(row, 'glyph') || typeof row.glyph === 'string') &&
            (!own(row, 'color') || typeof row.color === 'string'), 'map description row');
        const [x,y] = row.position, index = y * 80 + x;
        check(range(x,1,79) && range(y,0,20) && index > previous, 'map description position or order');
        previous = index;
    }
}

const supported = new Set(Object.values(snap));
const textLabels = new Map([
    [snap.fruitBytes,'fruit name bytes'], [snap.wishBytes,'wish history bytes'],
    [snap.killerBytes,'killer name bytes'], [snap.messageBytes,'message history bytes'],
    [snap.annotationBytes,'level annotation bytes'], [snap.typeBytes,'object type name bytes'],
    [snap.cemeteryBytes,'cemetery text bytes']
]);
const flagOptions = new Map([
    [snap.terrain,['terrain placement flags',['initialized','icedPools']]],
    [snap.travelCursor,['travel cursor',['active']]],
    [snap.soundOption,['sound option',['enabled']]],
    [snap.ttyOptions,['tty options',['nullPadding']]],
    [snap.mapOptions,['map options',['backgroundColors','pendingRedraw','pendingGlyphReset'],mapOptionFields]],
    [snap.wizardOptions,['wizard options',[],wizardOptionFields]]
]);
const optionalTtyExtensions = [snap.statusLiterals, snap.moreKey, snap.recall, snap.overlapRow, snap.menuPatternBytes, snap.statusBytes, snap.inactiveRow, snap.statusHighlights, snap.displayedGold, snap.displayedPower, snap.ttyMap];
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
    const {objects} = parts.global.entities;
    const {active, stuckTo} = hero.swallowing, steed = hero.riding.steed;
    if ((hero.trap.remainingTurns === 0) !== (hero.trap.kind === 'none')) invalid('hero trap duration');
    if (active && !stuckTo) invalid('missing swallower');
    if (active && steed) invalid('mounted while swallowed');
    // Ordinary grabs can be adjacent. Engulfing puts both actors on one square.
    const sharedSquare = active ? stuckTo : steed;
    if (sharedSquare) {
        const [level,id] = sharedSquare.$ref.split('#/entities/monsters/');
        const monster = parts[level]?.entities.monsters?.[id];
        const travelingSteed = steed && hero !== parts.global.hero;
        if (level !== (travelingSteed ? parts.global.hero.level : hero.level) || monster?.placement !== 'floor'
            || (!travelingSteed && !sameJson(monster.position,hero.position)))
            invalid(active ? 'swallower placement' : 'steed placement');
    }
    const {reserved1, reserved2, reserved3, reserved4} = hero.conduct;
    if (reserved1 < 0) invalid('negative undo count');
    if (reserved2 || reserved3 || reserved4) invalid('reserved conduct counter');
    const transition = hero.destinationType;
    const pending = transition.mechanism !== 'ordinary' || transition.removePortal || transition.deferred;
    if (Boolean(pending) !== (hero.destinationLevel != null)) invalid('hero transition destination');
    if (Boolean(travel) !== (hero.travelTarget != null)) invalid('hero travel target');
    if (Math.abs(hero.corridorTurnBias) > 2) invalid('corridor turn bias');
    const expected = equipmentFor(hero.inventory,objects);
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
        if (used & mask) throw TypeError('Competing Livesnap hero equipment for '+slot);
        used |= mask;
        equipment[slot] = {$ref:'#/entities/objects/'+id};
    }
    return equipment;
}

const jsonType=value=>value===null?'null':Array.isArray(value)?'array':typeof value;
const groups=['object','monster','artifact'];
const primitiveSets=Object.fromEntries(groups.map(group=>[group,new Set(defs['enum_'+group].enum)]));
// Version 1 only marks arrays of strings and flat override records unique.
// Serialize records in schema field order so input key order does not matter.
function uniqueItems(item) {
    const fields=defs[item.$ref?.split('/').at(-1)]?.properties;
    if(!fields)return distinct;
    const keys=Object.keys(fields);
    return rows=>distinct(rows.map(row=>JSON.stringify(row,keys)));
}
function validArrayItems(values, check) {
    let previous;
    for (const value of values) {
        if (value === undefined || (value !== previous && !check(value))) return false;
        previous = value;
    }
    return true;
}
function compile(types = []) {
    const cache=new WeakMap();
    const additions=Object.fromEntries(groups.map((group,i)=>[group,types[i]??[]]));
    const registries=new Map();
    for (const [group,fields] of Object.entries({
        object:['staticOverlays.objectDefinitions','knowledgeState.objectTypeKnowledge'],
        objectAppearance:['staticOverlays.appearanceDefinitions'],
        artifact:['progressState.artifacts'],
        monster:['progressState.monsterVitality','knowledgeState.eggKnowledge','tutorialSuspension.monsterVitality','tutorialSuspension.eggKnowledge']
    })) {
        const keys=new Set([...ruleset.enums[group],...(additions[group]??[])].map(row=>row.key));
        for (const path of fields) {
            const [owner,field]=path.split('.');
            registries.set(defs[owner].properties[field],{keys,complete:field!=='eggKnowledge'});
        }
    }
    function validator(node) {
        if(node.$ref){
            const check=validator(defs[node.$ref.split('/').at(-1)]);
            const kinds=node['x-livesnap-targetKinds'];
            if(kinds)return value=>check(value) && kinds.includes(value.$ref.split('/')[2]);
            const historical=node['x-livesnap-historicalKind'];
            if(historical){
                const kind=historical.slice(0,-1);
                return value=>!!entityNumber(value,kind);
            }
            return check;
        }
        if(cache.has(node))return cache.get(node);
        // Recursive schemas (notably JSON extension values) resolve through this closure.
        let check;
        const match=value=>check(value);
        cache.set(node,match);
        const tests=[];
        // Version 1 uses single types. Every integer has both bounds and
        // the only number schema is an unrestricted module JSON value.
        const {type,minimum,maximum,minLength,maxLength}=node;
        if(type==='integer')tests.push(v=>range(v,minimum,maximum));
        else if(type==='number')tests.push(Number.isFinite);
        else if(type==='array'){
            const item=validator(node.items), unique=node.uniqueItems && uniqueItems(node.items);
            tests.push(v=>Array.isArray(v) && v.length>=(node.minItems??0) && v.length<=(node.maxItems??Infinity) &&
                Object.keys(v).length===v.length && validArrayItems(v,item) && (!unique || unique(v)));
        }else if(type)tests.push(v=>jsonType(v)===type);
        if(node.enum || own(node,'const')){
            const allowed=new Set(node.enum??[node.const]);
            for(const group of groups){
                if(![...allowed].every(key=>primitiveSets[group].has(key)))continue;
                for(const {key,like} of additions[group]){
                    if(allowed.has(like) || (group==='artifact' && node===defs.enum_artifact))allowed.add(key);
                }
            }
            tests.push(v=>allowed.has(v));
        }
        if(node.anyOf || node.oneOf){
            const choices=node.anyOf??node.oneOf, branches=choices.map(validator);
            const oneMatch=v=>branches.reduce((count,test)=>count+Number(test(v)),0)===1;
            const kinds=choices.map(choice=>choice.properties?.kind?.const);
            if (node===defs.object) {
                const byType=new Map(), acceptsType=choices.map(choice=>validator(choice.properties.type));
                for (const {key} of [...ruleset.enums.object,...additions.object]) {
                    const matches=branches.filter((_,i)=>acceptsType[i](key));
                    if (matches.length===1) byType.set(key,matches[0]);
                }
                tests.push(v=>(byType.get(v?.type)??oneMatch)(v));
            } else if(choices.every((choice,i)=>choice.type==='object' && choice.required?.includes('kind') &&
                typeof kinds[i]==='string' && !groups.some(group=>primitiveSets[group].has(kinds[i]))) &&
                distinct(kinds)){
                const byKind=new Map(kinds.map((kind,i)=>[kind,branches[i]]));
                tests.push(v=>byKind.get(v?.kind)?.(v)??false);
            } else if (node===defs.moduleJsonValue) {
                const byType=new Map(choices.map((choice,i)=>[choice.type,branches[i]]));
                tests.push(v=>byType.get(jsonType(v))?.(v)??false);
            }else tests.push(node.oneOf?oneMatch:v=>branches.some(test=>test(v)));
        }
        if(node.allOf)tests.push(...node.allOf.map(validator));
        if(node.if){const cond=validator(node.if),then=validator(node.then);tests.push(v=>!cond(v)||then(v));}
        if(node.pattern){const re=new RegExp(node.pattern,'u');tests.push(v=>re.test(v));}
        const decimalMax=node['x-livesnap-maximum'];
        if(decimalMax!==undefined)tests.push(v=>v.length<decimalMax.length ||
            (v.length===decimalMax.length && v<=decimalMax));
        if(minLength!==undefined || maxLength!==undefined)tests.push(v=>{
            const length=[...v].length;
            return length>=(minLength??0) && length<=(maxLength??Infinity);
        });
        if(node.properties||node.additionalProperties!==undefined||node.required||node.propertyNames){
            const props=new Map(Object.entries(node.properties??{}).map(([k,s])=>[k,validator(s)]));
            const extra=typeof node.additionalProperties==='object'?validator(node.additionalProperties):()=>node.additionalProperties!==false;
            const registry=registries.get(node), allowed=node.propertyNames && validator(node.propertyNames);
            const required=node.required??[];
            tests.push(v=>{
                if(jsonType(v)!=='object')return true;
                for(const key of required)if(!own(v,key))return false;
                let count=0;
                for(const key in v)if(own(v,key)){
                    if(registry && !registry.keys.has(key) || allowed && !allowed(key) || !(props.get(key)??extra)(v[key]))return false;
                    count++;
                }
                return !registry?.complete || count===registry.keys.size;
            });
        }
        check=tests.length===1 ? tests[0] : v=>{
            for(const test of tests)if(!test(v))return false;
            return true;
        };
        cache.set(node,check);
        return check;
    }
    return Object.fromEntries(['manifest','globalDocument','levelDocument','presentationDocument'].map(key=>[key,validator(defs[key])]));
}
let standard, lastModuleSchema;
export function documentChecks(global) {
    const modules=global?.extensions?.[snap.modules];
    if (!modules) return standard??=compile();
    const types=groups.map(group=>modules[group+'Types']??[]), key=JSON.stringify(types);
    if (lastModuleSchema?.key!==key) lastModuleSchema={key,checks:compile(types)};
    return lastModuleSchema.checks;
}

function validateBoundaryStreams(streams) {
    if (!streams) return;
    const levels = streams.levels ?? [];
    for (let i = 1; i < levels.length; i++) {
        const prev = levels[i-1], next = levels[i];
        if (next.dungeonNumber < prev.dungeonNumber ||
            (next.dungeonNumber === prev.dungeonNumber && next.levelNumber <= prev.levelNumber))
            invalid('level-stream order');
    }
    const keyed = streams.keyed;
    if (!keyed) return;
    const events = defs.keyedEventStream.properties.key.enum;
    if (keyed.keys.some((row,i) => row.key !== events[i]))
        invalid('event-stream order');
    for (const [rows,field] of [[keyed.counts,'label'], [keyed.labels,'label'], [keyed.monsters,'monsterId']])
        if (rows?.some((row,i) => i > 0 && row[field] <= rows[i-1][field]))
            invalid('keyed-stream order');
    if (keyed.labels?.some(({label}) => !events.some(event => label.startsWith(event + '|'))))
        invalid('event-stream label');
}

export function validateReferences(manifest,parts) {
    const requirements=new Set(),ids=new Set();
    const billed=new Set(parts.global.ordering.billObjects??[]);
    const signed64 = value => String(BigInt.asIntN(64,BigInt(value)))===value;
    function validateCemetery(entries) {
        for (const grave of entries ?? []) {
            if (!onMap(grave.position) || !/^\d{14}$/.test(grave.deathDatetime)
                || grave.who.includes('\0') || grave.deathReason.includes('\0'))
                invalid('cemetery entry');
        }
    }
    const global = parts.global;
    const fruitIds = new Set();
    for (const {id} of global.staticOverlays.fruits ?? []) {
        const number = Number(id.slice(6));
        if (!range(number,1,127) || id !== 'fruit:' + number || fruitIds.has(id))
            invalid('fruit identity ' + id);
        fruitIds.add(id);
    }
    function checkFruit(id) {
        if (id != null && !fruitIds.has(id)) throw TypeError('Unknown Livesnap fruit ' + id);
    }
    checkFruit(global.commandContext.currentFruit);
    checkFruit(global.hero.polymorph.appearance?.fruit);
    checkFruit(global.tutorial?.suspension?.hero.polymorph.appearance?.fruit);
    for (const memory of Object.values(global.knowledge.levelOverview ?? {})) validateCemetery(memory.finalRestingPlaces);
    validateBoundaryStreams(global.rng.boundaryReseeding);
    validateHero(global.hero, parts, global.commandContext.travel);
    const suspended = global.tutorial?.suspension?.hero;
    if (suspended) {
        const level = parts[suspended.level];
        if (!level || level.identity.dungeon === global.dungeon.tutorialDungeon || !onMap(suspended.position))
            invalid('suspended hero location');
        validateHero(suspended, parts, false);
    }
    const punishment = global.hero.punishment, attached = new Set();
    if (Boolean(punishment.ball) !== Boolean(punishment.chain)) throw TypeError('Incomplete Livesnap punishment');
    for (const [slot,type,bit] of [['ball','heavy iron ball',ballBit],['chain','iron chain',chainBit]]) {
        if (!punishment[slot]) continue;
        const [scope,id] = punishment[slot].$ref.split('#/entities/objects/');
        const part = scope || 'global', piece = parts[part]?.entities?.objects?.[id];
        const placement = piece?.placement.kind;
        const validOwner = part === 'global' ? placement === 'free' || (slot === 'ball' && placement === 'hero-inventory')
            : part === manifest.currentLevel && placement === 'floor' && piece.placement.level === part;
        if (!validOwner || piece.type !== type || (BigInt(piece.wornMask) & punishmentMask) !== bit)
            invalid('punishment '+slot);
        attached.add(id);
    }
    const target=parts.global.commandContext.rememberedTravelTarget;
    if(target && !onMap(target))invalid('remembered travel target');
    if(!onMap(parts.global.hero.position))invalid('hero position');
    for(const timer of Object.values(parts.global.entities.timers??{}))
        if(timer.kind==='level' && !onMap(timer.target.position))invalid('timer position '+timer.id);
    const overview=global.knowledge.levelOverview ?? {};
    function checkText(key,raw,part,label) {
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
        if (optionalTtyExtensions.includes(key)) {
            if (owner !== parts.presentation) invalid('tty presentation owner');
            return;
        }
        requirements.add(key);
        const entities=part.entities;
        switch (key) {
        case snap.absentMonster: {
            const id=state?.monster;
            if (entities?.regions?.[owner.id]!==owner || owner.attachment.kind!=='none'
                || !entityNumber(id,'monster')
                || Object.keys(state).length!==1 || Object.values(parts).some(p=>p.entities?.monsters?.[id]))
                invalid('absent region monster');
            return;
        }
        case snap.engravingBytes:
            if (entities?.engravings?.[owner.id]!==owner) invalid('engraving text bytes owner');
            return validateEngravingBytes(owner);
        case snap.saddleHistory:
        case snap.objectBytes:
            if (entities?.objects?.[owner.id]!==owner)
                invalid(key===snap.saddleHistory?'saddle carrier history owner':'object name bytes owner');
            return;
        case snap.customerBytes:
        case snap.monsterBytes:
            if (key===snap.customerBytes && !owner.extra?.shopkeeper) invalid('shop customer name bytes owner');
            if (entities?.monsters?.[owner.id]!==owner
                && !Object.values(entities?.objects??{}).some(obj=>obj.extra.attachedMonster===owner))
                invalid('monster name bytes owner');
            return;
        case snap.reflection:
            if (owner!==parts[manifest.currentLevel] || !global.extensions?.[snap.modules])
                invalid('reflection backing owner');
            return;
        case snap.descriptions:
            check(owner===part && owner.format==='nethack-livesnap-level-1','map descriptions extension owner');
            return validateMapDescriptions(state);
        case snap.cemeteryBytes:
            if (owner!==global && (owner!==part || owner.format!=='nethack-livesnap-level-1'))
                invalid('cemetery text bytes owner');
            return checkText(key,state,part,textLabels.get(key));
        }
        // All remaining capabilities describe the global document.
        if (owner!==global) invalid(key===snap.transfer?'pending hero transfer owner':'global extension owner');
        checkGlobal(key,state);
    }
    function checkGlobal(key,state) {
        if (textLabels.has(key)) return checkText(key,state,global,textLabels.get(key));
        if (key===snap.pendingRegions) return validatePendingRegions(state);
        if (key===snap.alignmentCache) {
            const context=global.commandContext;
            check(closed(state, ['monsterAlignmentCacheMove'], ['monsterAlignmentCacheSpecialLevel'])
                && typeof state.monsterAlignmentCacheMove === 'string' && /^[1-9][0-9]{0,18}$/.test(state.monsterAlignmentCacheMove)
                && (!own(state, 'monsterAlignmentCacheSpecialLevel') || Object.values(global.dungeon.specialLevels ?? {})
                    .some(level => level.level === state.monsterAlignmentCacheSpecialLevel))
                && !BigInt(context.monsterAlignmentCacheMove ?? 0) && !context.monsterAlignmentCacheSpecialLevel,
                'tutorial alignment cache');
            const cached = BigInt(state.monsterAlignmentCacheMove), move = BigInt(global.time.moves), suspension = global.tutorial?.suspension;
            check(cached <= 0x7fffffffffffffffn && cached !== move && (cached > move || (suspension && cached >= BigInt(suspension.moves))),
                'unreachable tutorial alignment cache move');
            return;
        }
        if (key===snap.emptyExtras || key===snap.overviewFallback) {
            const extras=key===snap.emptyExtras, field=extras?'entities':'levels', ids=state?.[field];
            check(closed(state,[field]) && Array.isArray(ids) && ids.length && distinct(ids),
                extras?'empty entity extras':'overview cemetery levels');
            if (extras) {
                for (const id of ids) {
                    check(typeof id === 'string' && /^(object|monster):(0|[1-9][0-9]*)$/.test(id), 'empty extra identity');
                    const [kind, number] = id.split(':');
                    const row = Object.values(parts).find(p => p.entities?.[kind+'s']?.[id])?.entities[kind+'s'][id];
                    check(Number(number) <= 0xffffffff && row && Object.values(row.extra).every(v => v == null) &&
                        row.appearance?.fruit == null && row.appearance?.altarAlignment == null &&
                        row.appearance?.objectSpecies == null, 'empty extra owner');
                }
            } else for (const id of ids) {
                const graves = parts[id]?.entities?.cemetery, places = overview[id]?.finalRestingPlaces;
                check(typeof id === 'string' && Array.isArray(graves) && places?.length === graves.length &&
                    graves.every((g,i) => g.who === places[i].who && g.deathReason === places[i].deathReason &&
                        g.deathDatetime === places[i].deathDatetime && !!g.known === !!places[i].known &&
                        g.position.every((n,j) => n === places[i].position[j])), 'overview cemetery fallback');
            }
            return;
        }
        const flags=flagOptions.get(key);
        if (flags) {
            const [label,required,optional]=flags;
            if ((key===snap.wizardOptions && !global.gameplayFlags.debugMode)
                || !state || !Object.keys(state).length || !required.every(k=>own(state,k))
                || !Object.entries(state).every(([k,v])=>typeof v==='boolean' && (required.includes(k) || optional && own(optional,k))))
                invalid(label);
            return;
        }
        if (key===snap.promptKey){
            const byte=state?.byte;
            if(!range(byte,0,255) || Object.keys(state).length!==1)
                invalid('extended command prompt key');
        } else if (key===snap.trapSetting) {
            const id=state?.object;
            const tool=global.entities.objects?.[id] ?? parts[manifest.currentLevel].entities.objects?.[id];
            if (typeof id!=='string' || (tool?.type!=='beartrap' && tool?.type!=='land mine')
                || !Array.isArray(state.position) || state.position.length!==2 || !state.position.every(Number.isInteger)
                || !onMap(state.position) || !range(state.remainingTurns,0,14) || typeof state.forceBungle!=='boolean'
                || Object.keys(state).length!==4)
                invalid('trap-setting state');
        } else if (key===snap.bindingOrder) {
            const stock=state?.stock, moved=state?.moved;
            const compact=state?.missing && Object.keys(state).length===1, keys=compact?state.missing:state?.keys;
            if(!Array.isArray(keys)
                || Object.keys(state).some(key=>!['keys','stock','moved','missing'].includes(key))
                || [stock,moved,state.missing].some(list=>list!==undefined && (!Array.isArray(list) || !list.length || !distinct(list) || list.some(key=>!keys.includes(key))))
                || keys.length<(compact?1:2) || keys.length>255 || !distinct(keys)
                || keys.some(key=>!range(key,1,255)))
                invalid('binding order');
        } else if (key===snap.covered) {
            const layouts=['vi','vi swapped y/z','keypad','phone digit','pc meta-0','space'];
            if(!state || !Object.keys(state).length || !Object.entries(state).every(([kind,rows])=>
                ['covered','released','backups','assignments'].includes(kind) && Array.isArray(rows) && rows.length && rows.every((r,i)=>{
                    if(!r || !range(r.byte,1,255) || (i && rows[i-1].byte>=r.byte)
                        || typeof r.command!=='string')return false;
                    if(kind==='backups' || (kind==='released' && Object.keys(r).length===2))
                        return Object.keys(r).length===2 && (keypadDirections.includes(kind==='backups' ? r.byte&127 : r.byte) || viDirections.includes(r.byte) || [25,26,32,89,90,121,122].includes(r.byte));
                    return typeof r.original==='string' && layouts.includes(r.layout) && (Object.keys(r).length===4 ||
                        ((kind==='covered' && r.swapped===true || kind==='assignments' && directionBinding(r.byte) && r.moved===true) && Object.keys(r).length===5));
                })) || state.covered?.some(c=>state.released?.some(r=>r.byte===c.byte && (!c.swapped || r.original!==undefined))))
                invalid('covered bindings');
        } else if (key===snap.configOptions) {
            const names=state?.names;
            if (!Array.isArray(names) ||
                (own(state,'parsed') && state.parsed!==true) ||
                (own(state,'initial') && typeof state.initial!=='boolean') ||
                (own(state,'messages') && typeof state.messages!=='boolean') ||
                (!names.length && !state.parsed && state.initial===undefined && state.messages===undefined) ||
                Object.keys(state).some(key=>!['names','messages','parsed','initial'].includes(key)) ||
                !names.every(name=>typeof name==='string') || !distinct(names))
                invalid('configured options');
        } else if (key===snap.crashOptions) {
            if (!state || typeof state!=='object' || !Object.keys(state).length)
                invalid('crash options');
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
                throw TypeError('Unresolved Livesnap reference '+value.$ref+' in '+part);
            return;
        }
        if(Array.isArray(value)){
            value.forEach(child=>{if(child && typeof child==='object')visit(part,'',child);});
            return;
        }
        for(const name in value)if(own(value,name)){
            const child=value[name];
            if(child && typeof child==='object')visit(part,name,child,value);
        }
    }
    for (const [key,state] of Object.entries(manifest.extensions??{})) checkExtension(key,state,manifest,manifest);
    for(const [part,doc] of Object.entries(parts)){
        if(doc.format==='nethack-livesnap-level-1'){
            validateCemetery(doc.entities.cemetery);
            for(const damage of doc.entities.shopDamage??[]){
                if(!onMap(damage.position))invalid('shop damage position in '+part);
                if(!signed64(damage.createdMove) || !signed64(damage.repairCost))
                    throw TypeError('Livesnap shop damage outside native range in '+part);
            }
            let lastPile = -1;
            for (const {at} of doc.ordering.piles ?? []) {
                const cell = 80 * at[1] + at[0];
                if (!onMap(at) || cell <= lastPile) invalid('pile order in '+part);
                lastPile = cell;
            }
            for(const [kind,prefix] of [['traps','trap'],['engravings','engraving'],['stairs','stair']]){
                const rows=doc.entities[kind]??{}, unlinked=new Set(Object.keys(rows));
                for(const id of doc.ordering[kind]??[]){
                    const row=rows[id];
                    if(!unlinked.delete(id) || row.id!==id || !onMap(row.position) || id!==prefix+':'+row.position.join(':'))
                        invalid(kind+' entry '+id+' in '+part);
                    if(kind==='engravings' && !signed64(row.completionMove))
                        throw TypeError('Livesnap engraving completion move outside native range in '+part);
                    if(kind==='traps' && ((row.destinationLevel!=null && !['hole','trap door','level teleporter','magic portal'].includes(row.type))
                        || (row.destinationPosition && !onMap(row.destinationPosition))
                        || (row.type==='rolling boulder trap' && (!onMap(row.launchPosition) || !onMap(row.secondaryLaunchPosition)))))
                        invalid('trap destination '+id+' in '+part);
                }
                if(unlinked.size)throw TypeError('Incomplete Livesnap '+kind+' order in '+part);
            }
        }
        const occupied = new Set();
        function occupy(position,id,steed=false){
            if(!onMap(position))invalid('entity position '+id);
            if(steed)return;
            const cell = position[1]*80 + position[0];
            if(occupied.has(cell))throw TypeError('Duplicate Livesnap monster position '+id);
            occupied.add(cell);
        }
        for(const kind of ['objects','monsters']){
            for(const [id,row] of Object.entries(doc.entities?.[kind]??{})){
                if(row.id!==id)throw Error('Invalid '+kind.slice(0,-1)+' identity '+id);
                checkFruit(row.fruit ?? row.appearance?.fruit);
                checkFruit(row.extra?.attachedMonster?.appearance?.fruit);
                const worn = BigInt(row.wornMask), allowed = kind === 'objects' ? objectMask : monsterMask;
                if (kind === 'objects' && (worn & equipmentMask)
                    && !['hero-inventory','monster-inventory'].includes(row.placement.kind)
                    && !(row.placement.kind==='free' && suspended?.inventory?.includes(id)))
                    throw TypeError('Uncarried Livesnap equipment '+id);
                if (kind === 'objects' && (worn & punishmentMask) && !attached.has(id))
                    throw TypeError('Unattached Livesnap punishment object '+id);
                if ((worn & ~allowed) !== 0n ||
                    (row.extra?.attachedMonster && (BigInt(row.extra.attachedMonster.wornMask) & ~monsterMask) !== 0n))
                    invalid('equipment mask for '+id);
                if (kind === 'monsters') {
                    const wielded = row.wielded?.$ref.split('/').at(-1), pack = row.inventory ?? [];
                    let armor = 0n;
                    for (const item of pack) {
                        const object = doc.entities.objects?.[item];
                        if (!object) throw TypeError('Missing Livesnap inventory object '+item);
                        const mask = BigInt(object.wornMask);
                        if (Boolean(mask & weaponBit) !== (item === wielded))
                            invalid('wielded weapon for '+id);
                        const slots = mask & equipmentMask;
                        if ((slots & ~(monsterMask | weaponBit)) || (slots & (slots - 1n)) || (armor & mask)) throw TypeError('Competing Livesnap monster equipment for '+id);
                        armor |= mask & monsterMask;
                    }
                    if ((wielded && !pack.includes(wielded)) || armor !== worn)
                        invalid('monster equipment for '+id);
                }
                if(kind==='monsters' && doc.format==='nethack-livesnap-level-1'){
                    for(const entry of row.extra?.shopkeeper?.bill??[]){
                        if(!entry.usedUp)continue;
                        const creditor=parts.global.entities.objects?.[entry.objectId]?.placement.shopkeeper?.$ref;
                        if(!row.statuses?.shopkeeper || creditor!==part+'#/entities/monsters/'+id || !billed.delete(entry.objectId))
                            invalid('shop bill for '+entry.objectId);
                    }
                }
                if(kind==='objects'){
                    const onLevel=row.placement.kind==='floor' || row.placement.kind==='buried';
                    if(onLevel ? row.placement.level!==part || !onMap(row.position) : row.position!=null)
                        invalid('object placement for '+id);
                }else if(row.placement==='floor' && (row.position || !row.statuses.vaultGuard)){
                    occupy(row.position,id,parts.global.hero.riding?.steed?.$ref === part+'#/entities/monsters/'+id);
                }
                if(ids.has(id))throw TypeError('Livesnap identity appears in multiple parts: '+id);
                ids.add(id);
            }
        }
        for(const [id,worm] of Object.entries(doc.entities?.worms??{})){
            const owner = doc.entities.monsters?.[worm.monster.$ref.split('/').at(-1)];
            if(owner?.wormState.wormId!==id)invalid('worm owner '+id);
            if(!signed64(worm.nextGrowthMove))invalid('worm growth deadline '+id);
            if(owner.placement==='floor'){
                const head = worm.segments.at(-1);
                if(!onMap(head) || !sameJson(head,owner.position))
                    invalid('worm head '+id);
                for(let i=0;i<worm.segments.length-1;i++)occupy(worm.segments[i],id);
            }
        }
        visit(part,'',doc);
    }
    if(billed.size)throw TypeError('Missing Livesnap shop bill for '+billed.values().next().value);
    if(JSON.stringify([...requirements].sort())!==JSON.stringify(manifest.requirements??[]))
        throw TypeError('Livesnap extension requirements do not match parts');
}
