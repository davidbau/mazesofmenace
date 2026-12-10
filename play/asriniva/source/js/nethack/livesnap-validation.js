// Compile the assertions actually used by the version-1 interchange schema.
// The supplied module catalogue extends object and monster enums by base type.
import schema from '../../phase2/state/livesnap.schema.json' with {type:'json'};

const jsonType=value=>value===null?'null':Array.isArray(value)?'array':typeof value;
const groups=['object','monster','artifact'];
const primitiveSets=Object.fromEntries(groups.map(group=>[group,new Set(schema.$defs['enum_'+group].enum)]));
const canonical=value=>JSON.stringify(value,(_,v)=>jsonType(v)==='object' ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);
function compile(modules) {
    const cache=new WeakMap();
    const additions=Object.fromEntries(groups.map(group=>[group,modules?.[group+'Types']??[]]));
    function validator(node) {
        if(node.$ref)return validator(schema.$defs[node.$ref.split('/').at(-1)]);
        if(cache.has(node))return cache.get(node);
        // Recursive schemas (notably JSON extension values) resolve through this closure.
        let check;
        const match=value=>check(value);
        cache.set(node,match);
        const tests=[];
        if(node.type){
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
            const kinds=choices.map(choice=>choice.properties?.kind?.const);
            if(choices.every((choice,i)=>choice.type==='object' && choice.required?.includes('kind') &&
                typeof kinds[i]==='string' && !groups.some(group=>primitiveSets[group].has(kinds[i]))) &&
                new Set(kinds).size===kinds.length){
                const byKind=new Map(kinds.map((kind,i)=>[kind,branches[i]]));
                tests.push(v=>byKind.get(v?.kind)?.(v)??false);
            }else tests.push(node.oneOf?v=>branches.reduce((count,test)=>count+Number(test(v)),0)===1:v=>branches.some(test=>test(v)));
        }
        if(node.allOf)tests.push(...node.allOf.map(validator));
        if(node.if){const cond=validator(node.if),then=validator(node.then);tests.push(v=>!cond(v)||then(v));}
        if(node.pattern){const re=new RegExp(node.pattern,'u');tests.push(v=>typeof v!=='string'||re.test(v));}
        if(node.minLength!==undefined||node.maxLength!==undefined)tests.push(v=>typeof v!=='string'||
            ([...v].length>=(node.minLength??0) && [...v].length<=(node.maxLength??Infinity)));
        if(node.minimum!==undefined||node.maximum!==undefined)tests.push(v=>typeof v!=='number'||
            (v>=(node.minimum??-Infinity) && v<=(node.maximum??Infinity)));
        if(node.items || node.minItems!==undefined || node.maxItems!==undefined || node.uniqueItems){
            const item=node.items?validator(node.items):()=>true;
            tests.push(v=>!Array.isArray(v)||(v.length>=(node.minItems??0) && v.length<=(node.maxItems??Infinity) &&
                Object.keys(v).length===v.length && v.every(item) && (!node.uniqueItems || new Set(v.map(canonical)).size===v.length)));
        }
        if(node.properties||node.additionalProperties!==undefined||node.required||node.propertyNames){
            const props=new Map(Object.entries(node.properties??{}).map(([k,s])=>[k,validator(s)]));
            const extra=typeof node.additionalProperties==='object'?validator(node.additionalProperties):()=>node.additionalProperties!==false;
            const allowed=node.propertyNames?validator(node.propertyNames):()=>true;
            tests.push(v=>jsonType(v)!=='object'||((node.required??[]).every(k=>Object.hasOwn(v,k)) &&
                Object.entries(v).every(([k,value])=>allowed(k)&&(props.get(k)??extra)(value))));
        }
        check=v=>tests.every(test=>test(v));
        return match;
    }
    return Object.fromEntries(['manifest','globalDocument','levelDocument','presentationDocument'].map(key=>[key,validator(schema.$defs[key])]));
}
let standard;
export function validateDocuments(manifest, global, levels, presentation) {
    const modules=global.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    const checks=modules?compile(modules):(standard??=compile());
    for(const [kind,doc] of [['manifest',manifest],['globalDocument',global],...levels.map(level=>['levelDocument',level])]){
        if(!checks[kind](doc))throw TypeError('Invalid Livesnap schema for '+(doc.partId??kind));
    }
    if(presentation && !checks.presentationDocument(presentation))throw TypeError('Invalid Livesnap schema for presentation');
}

export function validateReferences(manifest,parts) {
    const requirements=new Set(),ids=new Set();
    const billed=new Set(parts.global.ordering.billObjects??[]);
    function onMap(position){
        return position && position[0]>=1 && position[0]<80 && position[1]>=0 && position[1]<21;
    }
    if(!onMap(parts.global.hero.position))throw TypeError('Invalid Livesnap hero position');
    for(const timer of Object.values(parts.global.entities.timers??{}))
        if(timer.kind==='level' && !onMap(timer.target.position))throw TypeError('Invalid Livesnap timer position '+timer.id);
    function visit(part,key,value){
        if(!value || typeof value!=='object')return;
        if(key==='extensions'){
            Object.keys(value).forEach(k=>requirements.add(k));
            return; // Extension payloads own their internal identifiers.
        }
        if(Object.hasOwn(value,'$ref')){
            const [scope,kind,id]=value.$ref.split(/#\/entities\/|\//);
            if(!Object.hasOwn(parts[scope||part]?.entities?.[kind]??{},id))
                throw TypeError('Unresolved Livesnap reference '+value.$ref+' in '+part);
            return;
        }
        for(const [name,child] of Object.entries(value))visit(part,name,child);
    }
    for(const [part,doc] of Object.entries(parts)){
        if(doc.format==='nethack-livesnap-level-1'){
            for(const damage of doc.entities.shopDamage??[])
                if(!onMap(damage.position))throw TypeError('Invalid Livesnap shop damage position in '+part);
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
                    if(kind==='traps' && ((row.destinationLevel!=null && !['hole','trap door','level teleporter','magic portal'].includes(row.type))
                        || (row.destinationPosition && !onMap(row.destinationPosition))
                        || (row.type==='rolling boulder trap' && (!onMap(row.launchPosition) || !onMap(row.secondaryLaunchPosition)))))
                        throw TypeError('Invalid Livesnap trap destination '+id+' in '+part);
                }
                if(unlinked.size)throw TypeError('Incomplete Livesnap '+kind+' order in '+part);
            }
        }
        for(const kind of ['objects','monsters']){
            for(const [id,row] of Object.entries(doc.entities?.[kind]??{})){
                if(kind==='monsters' && doc.format==='nethack-livesnap-level-1'){
                    for(const entry of row.extra?.shopkeeper?.bill??[]){
                        if(!entry.usedUp)continue;
                        const creditor=parts.global.entities.objects?.[entry.objectId]?.placement.shopkeeper?.$ref;
                        if(!row.statuses?.shopkeeper || creditor!==part+'#/entities/monsters/'+id || !billed.delete(entry.objectId))
                            throw TypeError('Invalid Livesnap shop bill for '+entry.objectId);
                    }
                }
                if(row.position && (kind==='objects' || row.placement==='floor') && !onMap(row.position))
                    throw TypeError('Invalid Livesnap entity position '+id);
                if(ids.has(id))throw TypeError('Livesnap identity appears in multiple parts: '+id);
                ids.add(id);
            }
        }
        visit(part,'',doc);
    }
    if(billed.size)throw TypeError('Missing Livesnap shop bill for '+billed.values().next().value);
    if(JSON.stringify([...requirements].sort())!==JSON.stringify(manifest.requirements??[]))
        throw TypeError('Livesnap extension requirements do not match parts');
}
