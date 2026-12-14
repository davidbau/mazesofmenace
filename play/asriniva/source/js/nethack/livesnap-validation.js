// Compile the assertions actually used by the version-1 interchange schema.
// The supplied module catalogue extends object and monster enums by base type.
import { pendingTransferExtension } from './extension-travel.js';
import { killerBytesExtension } from './livesnap-world.js';
import { timerIdentities } from './livesnap-queues.js';
import { reflectionBacking } from './livesnap-glyph.js';
import { extendedPromptKey, engravingCommandBytes, terrainBuilderExtension, trapSettingExtension, travelCursorExtension } from './livesnap-context.js';
import { combinationRecallExtension, overlapRowExtension, statusRuleBytesExtension, inactiveMessageRowExtension, displayedGoldExtension, displayedPowerExtension, mapTtyExtension, statusHighlightsExtension } from './livesnap-presentation.js';
import { directionBinding, restoredLayoutOrder, viDirections, keypadDirections, bindingOrderExtension, bindingBytesExtension, soundOptionExtension, rulePatternExtensions, coveredBindingsExtension, configOptionsExtension, crashOptionsExtension, ttyOptionsExtension, mapOptionsExtension, wizardOptionFields, wizardOptionsExtension } from './livesnap-options.js';
import { menuPatternBytesExtension } from './livesnap-menu-options.js';
import { mapDescriptionExtension } from './map-descriptions.js';
import { cemeteryBytesExtension, engravingBytesExtension, validateEngravingBytes } from './livesnap-level.js';
import { customerNameBytes, monsterNameBytes, objectNameBytes, saddleHistory } from './livesnap-entities.js';
import { absentAttachment } from './livesnap-regions.js';
import schema from '../../phase2/state/livesnap.schema.json' with {type:'json'};
import ruleset from '../../phase2/state/nethack-5.0.0.json' with {type:'json'};

const optionalTtyExtensions = [combinationRecallExtension, overlapRowExtension, menuPatternBytesExtension, statusRuleBytesExtension, inactiveMessageRowExtension, statusHighlightsExtension, displayedGoldExtension, displayedPowerExtension, mapTtyExtension];
const {objectWornMask, monsterAggregateFlags} = ruleset.bitsets;
const objectMask = BigInt(objectWornMask.allowedMask);
const maskFor = names => objectWornMask.flags.reduce((mask, flag) =>
    names.includes(flag.key) ? mask | BigInt(flag.value) : mask, 0n);
const heroSlots = Object.entries(ruleset.bitsets.heroEquipmentSlots).map(([slot,names]) => [slot,maskFor(names)]);
const heroMask = heroSlots.reduce((mask,[,bits]) => mask | bits, 0n);
const ballBit = maskFor(ruleset.bitsets.punishmentSlots.ball), chainBit = maskFor(ruleset.bitsets.punishmentSlots.chain);
const punishmentMask = ballBit | chainBit;
const weaponBit = maskFor(['primary weapon']), monsterMask = maskFor(monsterAggregateFlags);
const equipmentMask = heroMask | monsterMask;

function validateHero(hero, objects, travel) {
    const {reserved1, reserved2, reserved3, reserved4} = hero.conduct;
    if (reserved1 < 0) throw TypeError('Invalid Livesnap negative undo count');
    if (reserved2 || reserved3 || reserved4) throw TypeError('Invalid Livesnap reserved conduct counter');
    const transition = hero.destinationType;
    const pending = transition.mechanism !== 'ordinary' || transition.removePortal || transition.deferred;
    if (Boolean(pending) !== (hero.destinationLevel != null)) throw TypeError('Invalid Livesnap hero transition destination');
    if (Boolean(travel) !== (hero.travelTarget != null)) throw TypeError('Invalid Livesnap hero travel target');
    if (Math.abs(hero.corridorTurnBias) > 2) throw TypeError('Invalid Livesnap corridor turn bias');
    const expected = new Map();
    if (hero.equipment.armor && hero.equipment.skin) throw TypeError('Competing Livesnap hero equipment for body armor');
    for (const [slot,bits] of heroSlots) {
        const ref = hero.equipment[slot];
        if (!ref) continue;
        const id = ref.$ref.split('/').at(-1);
        if (expected.has(id)) throw TypeError('Multiple Livesnap hero equipment slots for '+id);
        expected.set(id,bits);
    }
    for (const id of hero.inventory ?? []) {
        if (!objects?.[id] || (BigInt(objects[id].wornMask) & equipmentMask) !== (expected.get(id) ?? 0n))
            throw TypeError('Inconsistent Livesnap hero equipment for '+id);
        expected.delete(id);
    }
    if (expected.size) throw TypeError('Livesnap hero equipment outside inventory');
}

const jsonType=value=>value===null?'null':Array.isArray(value)?'array':typeof value;
const groups=['object','monster','artifact'];
const primitiveSets=Object.fromEntries(groups.map(group=>[group,new Set(schema.$defs['enum_'+group].enum)]));
const canonical=value=>JSON.stringify(value,(_,v)=>jsonType(v)==='object' ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);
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
            registries.set(schema.$defs[owner].properties[field],{keys,complete:field!=='eggKnowledge'});
        }
    }
    function validator(node) {
        if(node.$ref){
            const check=validator(schema.$defs[node.$ref.split('/').at(-1)]);
            const kinds=node['x-livesnap-targetKinds'];
            if(kinds)return value=>check(value) && kinds.includes(value.$ref.split('/')[2]);
            const historical=node['x-livesnap-historicalKind'];
            if(historical){
                const pattern=new RegExp('^'+historical.slice(0,-1)+':([1-9][0-9]{0,9})$');
                return value=>{
                    const match=typeof value==='string' && pattern.exec(value);
                    return !!match && Number(match[1])<=0xffffffff && check(value);
                };
            }
            return check;
        }
        if(cache.has(node))return cache.get(node);
        // Recursive schemas (notably JSON extension values) resolve through this closure.
        let check;
        const match=value=>check(value);
        cache.set(node,match);
        const tests=[];
        if(node.type==='integer'){
            const min=node.minimum??-Infinity, max=node.maximum??Infinity;
            tests.push(v=>Number.isInteger(v) && v>=min && v<=max);
        }else if(node.type==='number')tests.push(Number.isFinite);
        else if(node.type){
            const types=Array.isArray(node.type)?node.type:[node.type];
            tests.push(v=>types.includes(jsonType(v)) || (types.includes('integer') && Number.isInteger(v)));
        }
        if(node.enum || Object.hasOwn(node,'const')){
            const allowed=new Set(node.enum??[node.const]);
            for(const group of groups){
                if(![...allowed].every(key=>primitiveSets[group].has(key)))continue;
                for(const {key,like} of additions[group]){
                    if(allowed.has(like) || (group==='artifact' && node===schema.$defs.enum_artifact))allowed.add(key);
                }
            }
            tests.push(v=>allowed.has(v));
        }
        if(node.anyOf || node.oneOf){
            const choices=node.anyOf??node.oneOf, branches=choices.map(validator);
            const oneMatch=v=>branches.reduce((count,test)=>count+Number(test(v)),0)===1;
            const kinds=choices.map(choice=>choice.properties?.kind?.const);
            if (node===schema.$defs.object) {
                const byType=new Map(), acceptsType=choices.map(choice=>validator(choice.properties.type));
                for (const {key} of [...ruleset.enums.object,...additions.object]) {
                    const matches=branches.filter((_,i)=>acceptsType[i](key));
                    if (matches.length===1) byType.set(key,matches[0]);
                }
                tests.push(v=>(byType.get(v?.type)??oneMatch)(v));
            } else if(choices.every((choice,i)=>choice.type==='object' && choice.required?.includes('kind') &&
                typeof kinds[i]==='string' && !groups.some(group=>primitiveSets[group].has(kinds[i]))) &&
                new Set(kinds).size===kinds.length){
                const byKind=new Map(kinds.map((kind,i)=>[kind,branches[i]]));
                tests.push(v=>byKind.get(v?.kind)?.(v)??false);
            } else if (node===schema.$defs.moduleJsonValue) {
                const byType=new Map(choices.map((choice,i)=>[choice.type,branches[i]]));
                tests.push(v=>byType.get(jsonType(v))?.(v)??false);
            }else tests.push(node.oneOf?oneMatch:v=>branches.some(test=>test(v)));
        }
        if(node.allOf)tests.push(...node.allOf.map(validator));
        if(node.if){const cond=validator(node.if),then=validator(node.then);tests.push(v=>!cond(v)||then(v));}
        if(node.pattern){const re=new RegExp(node.pattern,'u');tests.push(v=>typeof v!=='string'||re.test(v));}
        const decimalMax=node['x-livesnap-maximum'];
        if(decimalMax!==undefined)tests.push(v=>v.length<decimalMax.length ||
            (v.length===decimalMax.length && v<=decimalMax));
        if(node.minLength!==undefined||node.maxLength!==undefined)tests.push(v=>typeof v!=='string'||
            ([...v].length>=(node.minLength??0) && [...v].length<=(node.maxLength??Infinity)));
        if(node.type!=='integer' && (node.minimum!==undefined||node.maximum!==undefined))tests.push(v=>typeof v!=='number'||
            (v>=(node.minimum??-Infinity) && v<=(node.maximum??Infinity)));
        if(node.items || node.minItems!==undefined || node.maxItems!==undefined || node.uniqueItems){
            const item=node.items?validator(node.items):()=>true;
            tests.push(v=>!Array.isArray(v)||(v.length>=(node.minItems??0) && v.length<=(node.maxItems??Infinity) &&
                Object.keys(v).length===v.length && validArrayItems(v,item) && (!node.uniqueItems || new Set(v.map(canonical)).size===v.length)));
        }
        if(node.properties||node.additionalProperties!==undefined||node.required||node.propertyNames){
            const props=new Map(Object.entries(node.properties??{}).map(([k,s])=>[k,validator(s)]));
            const extra=typeof node.additionalProperties==='object'?validator(node.additionalProperties):()=>node.additionalProperties!==false;
            const registry=registries.get(node);
            if (registry) {
                tests.push(v=>{
                    if(jsonType(v)!=='object')return true;
                    const keys=Object.keys(v);
                    return (!registry.complete || keys.length===registry.keys.size) && keys.every(k=>registry.keys.has(k) && extra(v[k]));
                });
            } else {
                const allowed=node.propertyNames?validator(node.propertyNames):()=>true;
                tests.push(v=>jsonType(v)!=='object'||((node.required??[]).every(k=>Object.hasOwn(v,k)) &&
                    Object.keys(v).every(k=>allowed(k)&&(props.get(k)??extra)(v[k]))));
            }
        }
        check=tests.length===1 ? tests[0] : v=>tests.every(test=>test(v));
        cache.set(node,check);
        return check;
    }
    return Object.fromEntries(['manifest','globalDocument','levelDocument','presentationDocument'].map(key=>[key,validator(schema.$defs[key])]));
}
let standard, lastModuleSchema;
export function validateDocuments(manifest, global, levels, presentation, privateLevelSchemas) {
    const modules=global.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    let checks;
    if (modules) {
        const types=groups.map(group=>modules[group+'Types']??[]), key=JSON.stringify(types);
        if (lastModuleSchema?.key!==key) lastModuleSchema={key,checks:compile(types)};
        checks=lastModuleSchema.checks;
    } else checks=standard??=compile();
    for(const [kind,doc] of [['manifest',manifest],['globalDocument',global],...levels.map(level=>['levelDocument',level])]){
        const check=checks[kind];
        // Private checkpoints share level documents only after comparing their serialized contents.
        if(kind==='levelDocument' && privateLevelSchemas?.get(doc)===check)continue;
        if(!check(doc))throw TypeError('Invalid Livesnap schema for '+(doc.partId??kind));
        if(kind==='levelDocument')privateLevelSchemas?.set(doc,check);
    }
    if(presentation && !checks.presentationDocument(presentation))throw TypeError('Invalid Livesnap schema for presentation');
}

function validateBoundaryStreams(streams) {
    if (!streams) return;
    const levels = streams.levels ?? [];
    for (let i = 1; i < levels.length; i++) {
        const prev = levels[i-1], next = levels[i];
        if (next.dungeonNumber < prev.dungeonNumber ||
            (next.dungeonNumber === prev.dungeonNumber && next.levelNumber <= prev.levelNumber))
            throw TypeError('Invalid Livesnap level-stream order');
    }
    const keyed = streams.keyed;
    if (!keyed) return;
    const events = schema.$defs.keyedEventStream.properties.key.enum;
    if (keyed.keys.some((row,i) => row.key !== events[i]))
        throw TypeError('Invalid Livesnap event-stream order');
    for (const [rows,field] of [[keyed.counts,'label'], [keyed.labels,'label'], [keyed.monsters,'monsterId']])
        if (rows?.some((row,i) => i > 0 && row[field] <= rows[i-1][field]))
            throw TypeError('Invalid Livesnap keyed-stream order');
    if (keyed.labels?.some(({label}) => !events.some(event => label.startsWith(event + '|'))))
        throw TypeError('Invalid Livesnap event-stream label');
}

export function validateReferences(manifest,parts) {
    const requirements=new Set(),ids=new Set();
    const billed=new Set(parts.global.ordering.billObjects??[]);
    function onMap(position){
        return position && position[0]>=1 && position[0]<80 && position[1]>=0 && position[1]<21;
    }
    function validateCemetery(entries) {
        for (const grave of entries ?? []) {
            if (!onMap(grave.position) || !/^\d{14}$/.test(grave.deathDatetime)
                || grave.who.includes('\0') || grave.deathReason.includes('\0'))
                throw TypeError('Invalid Livesnap cemetery entry');
        }
    }
    const global = parts.global;
    const fruitIds = new Set();
    for (const {id} of global.staticOverlays.fruits ?? []) {
        const number = Number(id.slice(6));
        if (!Number.isInteger(number) || number < 1 || number > 127 || id !== 'fruit:' + number || fruitIds.has(id))
            throw TypeError('Invalid Livesnap fruit identity ' + id);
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
    validateHero(global.hero, global.entities.objects, global.commandContext.travel);
    if (global.tutorial?.suspension) validateHero(global.tutorial.suspension.hero, global.entities.objects, false);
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
            throw TypeError('Invalid Livesnap punishment '+slot);
        attached.add(id);
    }
    const target=parts.global.commandContext.rememberedTravelTarget;
    if(target && !onMap(target))throw TypeError('Invalid Livesnap remembered travel target');
    if(!onMap(parts.global.hero.position))throw TypeError('Invalid Livesnap hero position');
    for(const timer of Object.values(parts.global.entities.timers??{}))
        if(timer.kind==='level' && !onMap(timer.target.position))throw TypeError('Invalid Livesnap timer position '+timer.id);
    function checkKitExtensionOwner(value,owner,part) {
        if (Object.hasOwn(value,absentAttachment)) {
            const state=value[absentAttachment], id=state?.monster;
            if (part.entities?.regions?.[owner.id]!==owner || owner.attachment.kind!=='none'
                || typeof id!=='string' || !/^monster:[1-9]\d*$/.test(id) || Number(id.slice(8))>0xffffffff
                || Object.keys(state).length!==1 || Object.values(parts).some(p=>p.entities?.monsters?.[id]))
                throw TypeError('Invalid Livesnap absent region monster');
        }
        if (Object.hasOwn(value,timerIdentities) && owner!==global)
            throw TypeError('Invalid Livesnap timer identity aliases owner');
        if (Object.hasOwn(value,killerBytesExtension) && owner!==global)
            throw TypeError('Invalid Livesnap killer name bytes owner');
        if(Object.hasOwn(value,extendedPromptKey)){
            const state=value[extendedPromptKey],byte=state?.byte;
            if(owner!==global || !Number.isInteger(byte) || byte<0 || byte>255 || Object.keys(state).length!==1)
                throw TypeError('Invalid Livesnap extended command prompt key');
        }
        if (Object.hasOwn(value,engravingCommandBytes) && owner!==global)
            throw TypeError('Invalid Livesnap engraving command bytes owner');
        if (Object.hasOwn(value,trapSettingExtension)) {
            const setting=value[trapSettingExtension], id=setting?.object;
            const tool=global.entities.objects?.[id] ?? parts[manifest.currentLevel].entities.objects?.[id];
            if (owner!==global || typeof id!=='string' || (tool?.type!=='beartrap' && tool?.type!=='land mine')
                || !Array.isArray(setting.position) || setting.position.length!==2 || !setting.position.every(Number.isInteger)
                || !onMap(setting.position) || !Number.isInteger(setting.remainingTurns)
                || setting.remainingTurns<0 || setting.remainingTurns>14 || typeof setting.forceBungle!=='boolean'
                || Object.keys(setting).length!==4)
                throw TypeError('Invalid Livesnap trap-setting state');
        }
        if (Object.hasOwn(value,terrainBuilderExtension)) {
            const flags=value[terrainBuilderExtension];
            if (owner!==global || typeof flags?.initialized!=='boolean' || typeof flags.icedPools!=='boolean'
                || Object.keys(flags).length!==2)
                throw TypeError('Invalid Livesnap terrain placement flags');
        }
        if (Object.hasOwn(value,travelCursorExtension)) {
            const cursor=value[travelCursorExtension];
            if (owner!==global || typeof cursor?.active!=='boolean' || Object.keys(cursor).length!==1)
                throw TypeError('Invalid Livesnap travel cursor');
        }
        if (owner!==parts.presentation && optionalTtyExtensions.some(key=>Object.hasOwn(value,key)))
            throw TypeError('Invalid Livesnap tty presentation owner');
        if(owner!==global && (Object.hasOwn(value,bindingBytesExtension) || Object.hasOwn(value,rulePatternExtensions.messageRules) || Object.hasOwn(value,rulePatternExtensions.autopickupExceptions)))
            throw TypeError('Invalid Livesnap rule pattern owner');
        if (Object.hasOwn(value,bindingOrderExtension)) {
            const state=value[bindingOrderExtension], stock=state?.stock, moved=state?.moved;
            const compact=state?.missing && Object.keys(state).length===1, keys=compact?state.missing:state?.keys;
            if(owner!==global || !Array.isArray(keys) || (!Object.hasOwn(value,coveredBindingsExtension) && !stock && !moved
                && !global.gameplayFlags.commandBindings?.some(bind=>bind.command!=='nothing') && !restoredLayoutOrder(keys,global.gameplayFlags.directionKeyLayout))
                || Object.keys(state).some(key=>!['keys','stock','moved','missing'].includes(key))
                || [stock,moved,state.missing].some(list=>list!==undefined && (!Array.isArray(list) || !list.length || new Set(list).size!==list.length || list.some(key=>!keys.includes(key))))
                || keys.length<(compact?1:2) || keys.length>255 || new Set(keys).size!==keys.length
                || keys.some(key=>!Number.isInteger(key) || key<1 || key>255))
                throw TypeError('Invalid Livesnap binding order');
        }
        if (Object.hasOwn(value,coveredBindingsExtension)) {
            const state=value[coveredBindingsExtension], layouts=['vi','vi swapped y/z','keypad','phone digit','pc meta-0','space'];
            if(owner!==global || !state || !Object.keys(state).length || !Object.entries(state).every(([kind,rows])=>
                ['covered','released','backups','assignments'].includes(kind) && Array.isArray(rows) && rows.length && rows.every((r,i)=>{
                    if(!r || !Number.isInteger(r.byte) || r.byte<1 || r.byte>255 || (i && rows[i-1].byte>=r.byte)
                        || typeof r.command!=='string')return false;
                    if(kind==='backups' || (kind==='released' && Object.keys(r).length===2))
                        return Object.keys(r).length===2 && (keypadDirections.includes(kind==='backups' ? r.byte&127 : r.byte) || viDirections.includes(r.byte) || [25,26,32,89,90,121,122].includes(r.byte));
                    return typeof r.original==='string' && layouts.includes(r.layout) && (Object.keys(r).length===4 ||
                        ((kind==='covered' && r.swapped===true || kind==='assignments' && directionBinding(r.byte) && r.moved===true) && Object.keys(r).length===5));
                })) || state.covered?.some(c=>state.released?.some(r=>r.byte===c.byte && (!c.swapped || r.original!==undefined))))
                throw TypeError('Invalid Livesnap covered bindings');
        }
        if (Object.hasOwn(value,configOptionsExtension)) {
            const state=value[configOptionsExtension], names=state?.names;
            if (owner!==global || !Array.isArray(names) ||
                (Object.hasOwn(state,'parsed') && state.parsed!==true) ||
                (Object.hasOwn(state,'initial') && typeof state.initial!=='boolean') ||
                (Object.hasOwn(state,'messages') && typeof state.messages!=='boolean') ||
                (!names.length && !state.parsed && state.initial===undefined && state.messages===undefined) ||
                Object.keys(state).some(key=>!['names','messages','parsed','initial'].includes(key)) ||
                !names.every(name=>typeof name==='string') || new Set(names).size!==names.length)
                throw TypeError('Invalid Livesnap configured options');
        }
        if (Object.hasOwn(value,crashOptionsExtension)) {
            const state=value[crashOptionsExtension];
            if (owner!==global || !state || typeof state!=='object' || !Object.keys(state).length)
                throw TypeError('Invalid Livesnap crash options');
            for (const [key,v] of Object.entries(state)) {
                if (key==='crash_urlmax' && Number.isInteger(v) && (v===-1 || (v>=75 && v<=2147483647))) continue;
                // parseoptions accepts at most BUFSZ/2 native bytes in one option.
                if ((key==='crash_email' || key==='crash_name') &&
                    (v===null || (typeof v==='string' && v.length<=128 && !/[^\x01-\xff]/.test(v)))) continue;
                throw TypeError('Invalid Livesnap crash options');
            }
        }
        if (Object.hasOwn(value,soundOptionExtension)) {
            const state=value[soundOptionExtension];
            if(owner!==global || typeof state?.enabled!=='boolean' || Object.keys(state).length!==1)
                throw TypeError('Invalid Livesnap sound option');
        }
        if (Object.hasOwn(value,ttyOptionsExtension)) {
            const state = value[ttyOptionsExtension];
            if (owner !== global || typeof state?.nullPadding !== 'boolean' || Object.keys(state).length !== 1)
                throw TypeError('Invalid Livesnap tty options');
        }
        if (Object.hasOwn(value,mapOptionsExtension)) {
            const state=value[mapOptionsExtension];
            const required=['backgroundColors','pendingRedraw','pendingGlyphReset'];
            const allowed=[...required,'guiColor','wrapText','asciiMap','tiledMap'];
            if (owner!==global || !state || !required.every(k=>Object.hasOwn(state,k))
                || !Object.entries(state).every(([k,v])=>allowed.includes(k) && typeof v==='boolean'))
                throw TypeError('Invalid Livesnap map options');
        }
        if (Object.hasOwn(value,wizardOptionsExtension)) {
            const flags = value[wizardOptionsExtension];
            if (owner!==global || !global.gameplayFlags.debugMode || !flags || typeof flags!=='object' || Array.isArray(flags)
                || !Object.keys(flags).length || !Object.entries(flags).every(([k,v])=>Object.hasOwn(wizardOptionFields,k) && typeof v==='boolean'))
                throw TypeError('Invalid Livesnap wizard options');
        }
        if (Object.hasOwn(value,pendingTransferExtension) && owner!==global)
            throw TypeError('Invalid Livesnap pending hero transfer owner');
        if (Object.hasOwn(value,'ai.mazesofmenace.phase2.modules.v1') && owner!==global)
            throw TypeError('Invalid Livesnap module extension owner');
        if (Object.hasOwn(value,reflectionBacking) && (owner!==parts[manifest.currentLevel]
            || !global.extensions?.['ai.mazesofmenace.phase2.modules.v1']))
            throw TypeError('Invalid Livesnap reflection backing owner');
        if (Object.hasOwn(value,cemeteryBytesExtension) && owner!==global && (owner!==part || owner.format!=='nethack-livesnap-level-1'))
            throw TypeError('Invalid Livesnap cemetery text bytes owner');
        if (Object.hasOwn(value,mapDescriptionExtension) && (owner!==part || owner.format!=='nethack-livesnap-level-1'))
            throw TypeError('Invalid Livesnap map description extension owner');
    }
    function visit(part,key,value,owner){
        if(!value || typeof value!=='object')return;
        if(key==='extensions'){
            checkKitExtensionOwner(value,owner,parts[part]);
            if (Object.hasOwn(value,engravingBytesExtension)) {
                if (parts[part].entities?.engravings?.[owner.id]!==owner)
                    throw TypeError('Invalid Livesnap engraving text bytes owner');
                validateEngravingBytes(owner);
            }
            if (Object.hasOwn(value,saddleHistory) && parts[part].entities?.objects?.[owner.id]!==owner)
                throw TypeError('Invalid Livesnap saddle carrier history owner');
            if (Object.hasOwn(value,objectNameBytes) && parts[part].entities?.objects?.[owner.id]!==owner)
                throw TypeError('Invalid Livesnap object name bytes owner');
            if (Object.hasOwn(value,customerNameBytes) && !owner.extra?.shopkeeper)
                throw TypeError('Invalid Livesnap shop customer name bytes owner');
            if ((Object.hasOwn(value,monsterNameBytes) || Object.hasOwn(value,customerNameBytes)) && parts[part].entities?.monsters?.[owner.id]!==owner
                && !Object.values(parts[part].entities?.objects??{}).some(obj=>obj.extra.attachedMonster===owner))
                throw TypeError('Invalid Livesnap monster name bytes owner');
            // A reader can restore gameplay without transient tty values.
            for (const k of Object.keys(value)) if (!optionalTtyExtensions.includes(k)) requirements.add(k);
            return; // Extension payloads own their internal identifiers.
        }
        if(Object.hasOwn(value,'$ref')){
            const [scope,kind,id]=value.$ref.split(/#\/entities\/|\//);
            if(scope===part)throw TypeError('Invalid Livesnap same-part reference '+value.$ref);
            if(!Object.hasOwn(parts[scope||part]?.entities?.[kind]??{},id))
                throw TypeError('Unresolved Livesnap reference '+value.$ref+' in '+part);
            return;
        }
        if(Array.isArray(value)){
            for(const child of value)if(child && typeof child==='object')visit(part,'',child);
            return;
        }
        for(const name of Object.keys(value)){
            const child=value[name];
            if(child && typeof child==='object')visit(part,name,child,value);
        }
    }
    if (manifest.extensions) checkKitExtensionOwner(manifest.extensions,manifest,manifest);
    for(const [part,doc] of Object.entries(parts)){
        if(doc.format==='nethack-livesnap-level-1'){
            validateCemetery(doc.entities.cemetery);
            for(const damage of doc.entities.shopDamage??[]){
                if(!onMap(damage.position))throw TypeError('Invalid Livesnap shop damage position in '+part);
                for(const value of [BigInt(damage.createdMove),BigInt(damage.repairCost)])
                    if(BigInt.asIntN(64,value)!==value)throw TypeError('Livesnap shop damage outside native range in '+part);
            }
            let lastPile = -1;
            for (const {at} of doc.ordering.piles ?? []) {
                const cell = 80 * at[1] + at[0];
                if (!onMap(at) || cell <= lastPile) throw TypeError('Invalid Livesnap pile order in '+part);
                lastPile = cell;
            }
            for(const [kind,prefix] of [['traps','trap'],['engravings','engraving'],['stairs','stair']]){
                const rows=doc.entities[kind]??{}, unlinked=new Set(Object.keys(rows));
                for(const id of doc.ordering[kind]??[]){
                    const row=rows[id];
                    if(!unlinked.delete(id) || row.id!==id || !onMap(row.position) || id!==prefix+':'+row.position.join(':'))
                        throw TypeError('Invalid Livesnap '+kind+' entry '+id+' in '+part);
                    if(kind==='engravings' && BigInt.asIntN(64,BigInt(row.completionMove)).toString()!==row.completionMove)
                        throw TypeError('Livesnap engraving completion move outside native range in '+part);
                    if(kind==='traps' && ((row.destinationLevel!=null && !['hole','trap door','level teleporter','magic portal'].includes(row.type))
                        || (row.destinationPosition && !onMap(row.destinationPosition))
                        || (row.type==='rolling boulder trap' && (!onMap(row.launchPosition) || !onMap(row.secondaryLaunchPosition)))))
                        throw TypeError('Invalid Livesnap trap destination '+id+' in '+part);
                }
                if(unlinked.size)throw TypeError('Incomplete Livesnap '+kind+' order in '+part);
            }
        }
        const occupied = new Set();
        function occupy(position,id,steed=false){
            if(!onMap(position))throw TypeError('Invalid Livesnap entity position '+id);
            if(steed)return;
            const cell = position[1]*80 + position[0];
            if(occupied.has(cell))throw TypeError('Duplicate Livesnap monster position '+id);
            occupied.add(cell);
        }
        for(const kind of ['objects','monsters']){
            for(const [id,row] of Object.entries(doc.entities?.[kind]??{})){
                checkFruit(row.fruit ?? row.appearance?.fruit);
                checkFruit(row.extra?.attachedMonster?.appearance?.fruit);
                const worn = BigInt(row.wornMask), allowed = kind === 'objects' ? objectMask : monsterMask;
                if (kind === 'objects' && (worn & equipmentMask) && ['contained','floor','buried'].includes(row.placement.kind))
                    throw TypeError('Uncarried Livesnap equipment '+id);
                if (kind === 'objects' && (worn & punishmentMask) && !attached.has(id))
                    throw TypeError('Unattached Livesnap punishment object '+id);
                if ((worn & ~allowed) !== 0n ||
                    (row.extra?.attachedMonster && (BigInt(row.extra.attachedMonster.wornMask) & ~monsterMask) !== 0n))
                    throw TypeError('Invalid Livesnap equipment mask for '+id);
                if (kind === 'monsters') {
                    const wielded = row.wielded?.$ref.split('/').at(-1), pack = row.inventory ?? [];
                    let armor = 0n;
                    for (const item of pack) {
                        const object = doc.entities.objects?.[item];
                        if (!object) throw TypeError('Missing Livesnap inventory object '+item);
                        const mask = BigInt(object.wornMask);
                        if (Boolean(mask & weaponBit) !== (item === wielded))
                            throw TypeError('Invalid Livesnap wielded weapon for '+id);
                        const slots = mask & equipmentMask;
                        if ((slots & ~(monsterMask | weaponBit)) || (slots & (slots - 1n)) || (armor & mask)) throw TypeError('Competing Livesnap monster equipment for '+id);
                        armor |= mask & monsterMask;
                    }
                    if ((wielded && !pack.includes(wielded)) || armor !== worn)
                        throw TypeError('Invalid Livesnap monster equipment for '+id);
                }
                if(kind==='monsters' && doc.format==='nethack-livesnap-level-1'){
                    for(const entry of row.extra?.shopkeeper?.bill??[]){
                        if(!entry.usedUp)continue;
                        const creditor=parts.global.entities.objects?.[entry.objectId]?.placement.shopkeeper?.$ref;
                        if(!row.statuses?.shopkeeper || creditor!==part+'#/entities/monsters/'+id || !billed.delete(entry.objectId))
                            throw TypeError('Invalid Livesnap shop bill for '+entry.objectId);
                    }
                }
                if(kind==='objects'){
                    const onLevel=row.placement.kind==='floor' || row.placement.kind==='buried';
                    if(onLevel ? row.placement.level!==part || !onMap(row.position) : row.position!=null)
                        throw TypeError('Invalid Livesnap object placement for '+id);
                }else if(row.position && row.placement==='floor'){
                    occupy(row.position,id,parts.global.hero.riding?.steed?.$ref === part+'#/entities/monsters/'+id);
                }
                if(ids.has(id))throw TypeError('Livesnap identity appears in multiple parts: '+id);
                ids.add(id);
            }
        }
        for(const [id,worm] of Object.entries(doc.entities?.worms??{})){
            const owner = doc.entities.monsters?.[worm.monster.$ref.split('/').at(-1)];
            if(owner?.wormState.wormId!==id)throw TypeError('Invalid Livesnap worm owner '+id);
            const growth = BigInt(worm.nextGrowthMove);
            if(BigInt.asIntN(64,growth)!==growth)throw TypeError('Invalid Livesnap worm growth deadline '+id);
            if(owner.placement==='floor'){
                const head = worm.segments.at(-1);
                if(!onMap(head) || head[0]!==owner.position?.[0] || head[1]!==owner.position?.[1])
                    throw TypeError('Invalid Livesnap worm head '+id);
                for(let i=0;i<worm.segments.length-1;i++)occupy(worm.segments[i],id);
            }
        }
        visit(part,'',doc);
    }
    if(billed.size)throw TypeError('Missing Livesnap shop bill for '+billed.values().next().value);
    let previousLedger = 0;
    for (const id of global.ordering.billObjects ?? []) {
        const level = global.entities.objects[id].placement.shopkeeper.$ref.split('#')[0];
        const ledger = level === manifest.currentLevel ? 0 : parts[level].identity.ledger;
        if (ledger < previousLedger) throw TypeError('Invalid Livesnap shop bill batch order');
        previousLedger = ledger;
    }
    if(JSON.stringify([...requirements].sort())!==JSON.stringify(manifest.requirements??[]))
        throw TypeError('Livesnap extension requirements do not match parts');
}
