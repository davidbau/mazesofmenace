import { snap } from './livesnap-extensions.js';
import { refId, entityLink, entityNumber, signed64, distinct, fitsText, ruleset, defs, invalid } from './livesnap-state.js';
import { isObject as object } from './extension-loader.js';

// Compile the assertions actually used by the version-1 interchange schema.
// The supplied module catalogue extends object and monster enums by base type.
const own = Object.hasOwn;
const range = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
export function check(test, message) {
    if (!test) throw new TypeError('Invalid Livesnap: ' + message);
}
export const supportedExtensions = new Set(Object.values(snap));

const {objectWornMask, monsterAggregateFlags} = ruleset.bitsets;
const maskFor = names => objectWornMask.flags.reduce((mask, flag) =>
    names.includes(flag.key) ? mask | BigInt(flag.value) : mask, 0n);
const heroSlots = new Map(Object.entries(ruleset.bitsets.heroEquipmentSlots).map(([slot,names]) => [maskFor(names),slot]));
const heroMask = [...heroSlots.keys()].reduce((mask,bits) => mask | bits, 0n);
const equipmentMask = heroMask | maskFor(monsterAggregateFlags);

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
// Version 1 only marks arrays of strings and flat override records unique.
// Serialize records in schema field order so input key order does not matter.
function uniqueItems(item) {
    const fields=defs[refId(item)]?.properties;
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
// Native turn counters are signed longs. Other int64 fields can hold
// unsigned identities or masks. Summary metadata never enters the engine.
const turnLabels={
    move:'turn counter',moves:'turn counter',heroSequence:'turn counter',lastActiveMove:'turn counter',
    deadline:'timer deadline',stasisUntilMove:'level stasis deadline',nextGrowthMove:'worm growth deadline',
    completionMove:'engraving completion move',createdMove:'shop damage',repairCost:'shop damage',
    statusTimeShown:'statusTimeShown'
};
function compile(additions = {}) {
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
        // Conversion to a native mask would otherwise silently reorder these arrays.
        if(key==='migrationTraits' || field===defs.gameLogEntry.properties.attributes){
            const order=defs[refId(field.items)].enum;
            return v=>test(v) && (v.every((k,i)=>!i || order.indexOf(v[i-1])<order.indexOf(k))
                || invalid(key==='migrationTraits'?'migration traits':'game log attributes'));
        }
        // In v1 the three gameplay int64 strings are unsigned flag words.
        // The tty clamps history capacity when it creates the message window.
        if(node===defs.gameplayFlags){
            if(field.$ref==='#/$defs/int64')return v=>test(v) && range(Number(v),0,0xffffffff);
            if(key==='messageHistoryLimit')return v=>range(v,20,128);
            if(field.type==='integer')return v=>test(v) && (v|0)===v;
        }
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
        else if(type==='array'){
            const item=validator(node.items), unique=node.uniqueItems && uniqueItems(node.items);
            // All v1 map and cell-memory columns cover the entire 80 by 21 grid.
            const column=own(node,'x-livesnap-columnDefault');
            tests.push(v=>Array.isArray(v) && (column ? v.length===1680 || invalid('level column length')
                : range(v.length,node.minItems??0,node.maxItems??Infinity)) &&
                Object.keys(v).length===v.length && validArrayItems(v,item) && (!unique || unique(v)));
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
        const decimalMax=node['x-livesnap-maximum'];
        if(decimalMax!==undefined)tests.push(v=>v.length<decimalMax.length ||
            (v.length===decimalMax.length && v<=decimalMax));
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
    const types={object:modules.objectTypes,monster:modules.monsterTypes,artifact:modules.artifactTypes};
    const key=JSON.stringify(types);
    if (lastModuleSchema?.key!==key) lastModuleSchema={key,checks:compile(types)};
    return lastModuleSchema.checks;
}
