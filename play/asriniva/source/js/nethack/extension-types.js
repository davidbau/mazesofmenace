// Native type catalogs share the allocation and record layouts used by gameplay.
import { createNativeRecordViews } from './native/record-views.js';
import { enums, enumIndex, gameGlobals } from './livesnap-state.js';
import { namedMapColor } from './map-descriptions.js';

const attacks = { claw:1,bite:2,kick:3,butt:4,touch:5,sting:6,hug:7,spit:10,breath:12,gaze:15,tentacle:16,weapon:254 };
const damage = {physical:0,magic_missile:1,fire:2,cold:3,sleep:4,shock:6,poison:7,acid:8,blind:11,stun:12,
    slow:13,paralyze:14,drain_life:15,drain_energy:16,wound_legs:17,stick:19,rust:24,confuse:25,
    drain_dexterity:30,drain_constitution:31,disease:33,decay:34,hallucinate:36,corrode:42};
const sound = ['silent','bark','mew','roar',undefined,'growl','squeak','squawk','chirp','hiss','buzz','grunt','neigh','moo','wail'];
const resist = ['fire','cold','sleep','disintegration','shock','poison','acid','stone'];
function number(value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) throw Error('Invalid extension type value ' + value);
    return value;
}
function indexOf(items, value) { return number(items.indexOf(value),0,items.length-1); }
function validName(name) { return typeof name==='string' && /^[ -~]{1,40}$/.test(name) && !name.includes(':'); }
function modifyMonster(mon, spec) {
    if(spec.killer!==undefined && !validName(spec.killer))throw Error('Invalid monster killer name');
    for (const [key,field,min,max] of [['level','mlevel',0,49],['speed','mmove',0,60],['ac','ac',-40,10],
        ['magic_resistance','mr',0,100],['alignment','maligntyp',-20,20],['weight','cwt',0,30000],
        ['nutrition','cnutrit',0,30000]]) if (spec[key] !== undefined) mon[field]=number(spec[key],min,max);
    if(mon.geno & 0x1000)throw Error('Unique monster prototype ' + spec.like);
    mon.geno = (mon.geno & ~32) | 512;
    if(spec.no_corpse!==undefined)mon.geno = spec.no_corpse ? mon.geno|16 : mon.geno&~16;

    if(spec.sound!==undefined)mon.msound=indexOf(sound,spec.sound);
    for(const [key,bit] of [['flying',1n],['breathless',1024n]])
        if(spec[key]!==undefined) mon.mflags1=spec[key]?mon.mflags1|bit:mon.mflags1&~bit;
    if(spec.diet!==undefined){
        const bits = {none:0n,carnivore:0x20000000n,herbivore:0x40000000n,omnivore:0x60000000n,metal:0x80000000n};
        if(typeof spec.diet!=='string' || !Object.hasOwn(bits,spec.diet))throw Error('Invalid monster diet');
        mon.mflags1=(mon.mflags1 & ~0xe0000000n) | bits[spec.diet];
    }
    if(spec.resistances!==undefined){
        if(!Array.isArray(spec.resistances))throw Error('Invalid monster resistance list');
        if(new Set(spec.resistances).size!==spec.resistances.length)throw Error('Duplicate monster resistance');
        let bits=0;
        for(const key of spec.resistances)bits |= 1<<indexOf(resist,key);
        mon.mresists=bits;
    }
    if(spec.attacks!==undefined){
        if(!Array.isArray(spec.attacks))throw Error('Invalid monster attack list');
        number(spec.attacks.length,0,mon.mattk.length);
        for(let i=0;i<mon.mattk.length;i++){
            const a=spec.attacks[i];
            if(i<spec.attacks.length && (!a || typeof a!=='object' || Array.isArray(a)))throw Error('Invalid monster attack record');
            if(a && (typeof a.type!=='string' || (a.damage!==undefined && typeof a.damage!=='string')))
                throw Error('Invalid monster attack type or damage');
            Object.assign(mon.mattk[i],{aatyp:a?number(attacks[a.type],0,255):0,
                adtyp:a?number(damage[a.damage??'physical'],0,255):0,
                damn:a?number(a.dice,0,100):0,damd:a?number(a.sides,0,100):0});
        }
    }
}
export function installNativeTypes(env) {
    const installed=env.extensions?.installed, state=installed?.identities;
    if(!state?.modules.length || env.extensionTypes)return;
    const views=createNativeRecordViews(env), G=gameGlobals(env);
    const groups={object:[],monster:[],artifact:[]}, names={object:new Map(),monster:new Map(),artifact:new Map()};
    function record(global,kind,index){
        const base=env.requireGlobal(global), width=env.ctypes.size(kind);
        if(!env.extensionTableLengths.has(base) || index>=env.extensionTableLengths.get(base).length)throw Error('Extension table capacity ' + global);
        return views.record(kind,base+index*width);
    }
    for(const [group,identities,first] of [['object',state.objectTypes,481],['monster',state.monsterTypes,383],['artifact',state.artifactTypes,34]]){
        if(!identities.length)continue;
        const nativeNames=new Map(), genderNames=new Set();
        for(const entry of enums[group]){
            let name=entry.key;
            if(group==='object')name=env.memory.readString(record('obj_descr','struct objdescr',entry.cIndex).oc_name);
            if(group==='monster'){
                const names=record('mons','struct permonst',entry.cIndex).pmnames;
                const primary=names[0] || names[2];
                name=env.memory.readString(primary);
                for(const pointer of names)
                    if(pointer && pointer!==primary)genderNames.add(env.memory.readString(pointer).toLowerCase());
            }
            const lower=name.toLowerCase();
            if(!nativeNames.has(lower))nativeNames.set(lower,entry);
        }
        for(const identity of identities){
            const {key}=identity;
            const spec=installed.type(group,key), cIndex=first+groups[group].length;
            const name=group!=='artifact' && spec.name===undefined ? spec.id.split(':')[1].replaceAll('_',' ') : spec.name;
            if(!validName(name)||names[group].has(name.toLowerCase())||nativeNames.has(name.toLowerCase())||genderNames.has(name.toLowerCase()))throw Error('Invalid extension name '+name);
            const ptr=env.services.literal(name);
            const prototype=group!=='artifact' && ((group==='monster' && nativeNames.get(spec.like.toLowerCase()))
                || enums[group].find(item=>item.key.toLowerCase()===spec.like.toLowerCase()));
            if(group!=='artifact'&&!prototype)throw Error('Unknown '+group+' prototype '+spec.like);
            if(prototype)spec.like=identity.like=prototype.key;
            if(group==='monster'){
                const mon=record('mons','struct permonst',cIndex);
                env.memory.memcpy(mon.address,record('mons','struct permonst',prototype.cIndex).address,env.ctypes.size('struct permonst'));
                mon.pmidx=cIndex;
                for(let i=0;i<mon.pmnames.length;i++)mon.pmnames[i]=ptr;
                modifyMonster(mon,spec);
                if(spec.color!==undefined){
                    const color=namedMapColor(env,spec.color);
                    if(color<0||color===8)throw Error('Invalid monster color '+spec.color);
                    mon.mcolor=number(color,0,15);
                }
                mon.difficulty=env.resolve('mstrength')(mon.address);
                G('svm').mvitals[cIndex].mvflags=mon.geno&16;
            }else if(group==='object'){
                if((prototype.class==='spellbook'&&prototype.key!=='novel')||['coin','iron ball','chain','venom'].includes(prototype.class))throw Error('Invalid object prototype '+spec.like);
                if(spec.holds === false && !['large box','chest'].includes(prototype.key))
                    throw Error('Only a box can declare holds: false');
                if(spec.fixed !== undefined && (typeof spec.fixed !== 'string' || !spec.fixed.length ||
                    spec.fixed.length > 80 || /[^ -~]/.test(spec.fixed))) throw Error('Invalid fixed object message');
                const obj=record('objects','struct objclass',cIndex);
                env.memory.memcpy(obj.address,record('objects','struct objclass',prototype.cIndex).address,env.ctypes.size('struct objclass'));
                Object.assign(obj,{oc_name_idx:cIndex,oc_descr_idx:cIndex,oc_uname:0,oc_name_known:1,oc_encountered:1,oc_prob:0,oc_unique:0});
                if(spec.weight!==undefined)obj.oc_weight=number(spec.weight,0,30000);
                if(spec.cost!==undefined)obj.oc_cost=number(spec.cost,0,30000);
                if(spec.material!==undefined)obj.oc_material=enumIndex('material',spec.material);
                if(prototype.class==='wand')obj.oc_dir=1;
                Object.assign(record('obj_descr','struct objdescr',cIndex),{oc_name:ptr,oc_descr:0});
            }else{
                const object=groups.object.find(row=>row.key==='mod:'+spec.object);
                if(!object || spec.object.split(':')[0] !== spec.id.split(':')[0])throw Error('Unknown artifact object '+spec.object);
                const cls=record('objects','struct objclass',object.cIndex);
                Object.assign(record('artilist','struct artifact',cIndex),{otyp:object.cIndex,name:ptr,spfx:3n,alignment:-128,
                    role:-1,race:-1,cost:BigInt(number(spec.cost===undefined ? cls.oc_cost : spec.cost,0,100000))});
            }
            const row={...prototype,key,cIndex,baseIndex:prototype?.cIndex,name};
            groups[group].push(row); names[group].set(name.toLowerCase(),row);
        }
    }
    function monsterColor(x,y,glyphIndex){
        if(x<1||x>=80||y<0||y>=21)return;
        const m=G('svl').level.monsters[x][y];
        const row=m&&groups.monster.find(entry=>entry.cIndex===m.mnum);
        if(!row||row.baseIndex!==glyphIndex||installed.type('monster',row.key).color===undefined ||
            env.extensionHeroSenses?.().hallucinating)return;
        return m.data.mcolor;
    }
    env.extensionTypes={groups,monsterColor, find:(group,key)=>groups[group]?.find(row=>row.key===key||row.cIndex===key),
        byName:(group,name)=>names[group].get(name.toLowerCase())};
}
