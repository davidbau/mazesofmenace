// Native type catalogs share the allocation and record layouts used by gameplay.
import { enums, enumIndex } from './livesnap-state.js';
import { namedMapColor } from './map-descriptions.js';

const attacks = { claw:1,bite:2,kick:3,butt:4,touch:5,sting:6,hug:7,spit:10,breath:12,gaze:15,tentacle:16,weapon:254 };
const damage = {physical:0,magic_missile:1,fire:2,cold:3,sleep:4,shock:6,poison:7,acid:8,blind:11,stun:12,
    slow:13,paralyze:14,drain_life:15,drain_energy:16,wound_legs:17,stick:19,rust:24,confuse:25,
    drain_dexterity:30,drain_constitution:31,disease:33,decay:34,hallucinate:36,corrode:42};
const sound = ['silent','bark','mew','roar',undefined,'growl','squeak','squawk','chirp','hiss','buzz','grunt','neigh','moo','wail'];
const resist = ['fire','cold','sleep','disintegration','shock','poison','acid','stone'];
const G_UNIQ = 0x1000, G_NOGEN = 0x200, G_GENO = 0x20, G_NOCORPSE = 0x10;
const M1_FLY = 0x1n, M1_BREATHLESS = 0x400n;
const M1_DIET_MASK = 0xe0000000n;
const dietFlags = {none: 0n, carnivore: 0x20000000n, herbivore: 0x40000000n, omnivore: 0x60000000n,
    metal: 0x80000000n};
const monsterBounds = [
    ['level', 'mlevel', 0, 49],
    ['speed', 'mmove', 0, 60],
    ['ac', 'ac', -40, 10],
    ['magic_resistance', 'mr', 0, 100],
    ['alignment', 'maligntyp', -20, 20],
    ['weight', 'cwt', 0, 30000],
    ['nutrition', 'cnutrit', 0, 30000],
];
const MAX_TYPE_WEIGHT = 30000, MAX_TYPE_COST = 30000, MAX_ARTIFACT_COST = 100000;
const MAX_ATTACK_DICE = 100;
const MAX_FIXED_MESSAGE_LENGTH = 80;
// Module types are appended after NetHack's own tables: NUM_OBJECTS, NUMMONS and NROFARTIFACTS + 1.
const FIRST_MODULE_INDEX = {object: 481, monster: 383, artifact: 34};
const NO_COLOR = 8, NODIR = 1, A_NONE = -128;
const SPFX_NOGEN = 0x1n, SPFX_RESTR = 0x2n;
const MAP_COLUMNS = 80, MAP_ROWS = 21;
function number(value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) throw Error('Invalid extension type value ' + value);
    return value;
}
function indexOf(items, value) { return number(items.indexOf(value),0,items.length-1); }
function validName(name) { return typeof name==='string' && /^[ -~]{1,40}$/.test(name) && !name.includes(':'); }
function modifyMonster(mon, spec) {
    if(spec.killer!==undefined && !validName(spec.killer))throw Error('Invalid monster killer name');
    for (const [key, field, min, max] of monsterBounds)
        if (spec[key] !== undefined) mon[field] = number(spec[key], min, max);
    if (mon.geno & G_UNIQ) throw Error('Unique monster prototype ' + spec.like);
    // Module monsters are never randomly generated and cannot be genocided.
    mon.geno = (mon.geno & ~G_GENO) | G_NOGEN;
    if (spec.no_corpse !== undefined)
        mon.geno = spec.no_corpse ? mon.geno | G_NOCORPSE : mon.geno & ~G_NOCORPSE;

    if (spec.sound !== undefined) mon.msound = indexOf(sound, spec.sound);
    for (const [key, flag] of [['flying', M1_FLY], ['breathless', M1_BREATHLESS]])
        if (spec[key] !== undefined) mon.mflags1 = spec[key] ? mon.mflags1 | flag : mon.mflags1 & ~flag;
    if (spec.diet !== undefined) {
        if (typeof spec.diet !== 'string' || !Object.hasOwn(dietFlags, spec.diet)) throw Error('Invalid monster diet');
        mon.mflags1 = (mon.mflags1 & ~M1_DIET_MASK) | dietFlags[spec.diet];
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
        for (let slot = 0; slot < mon.mattk.length; slot++) {
            const attack = spec.attacks[slot];
            const isRecord = attack && typeof attack === 'object' && !Array.isArray(attack);
            if (slot < spec.attacks.length && !isRecord) throw Error('Invalid monster attack record');
            if (attack && (typeof attack.type !== 'string'
                || (attack.damage !== undefined && typeof attack.damage !== 'string')))
                throw Error('Invalid monster attack type or damage');
            Object.assign(mon.mattk[slot], {
                aatyp: attack ? number(attacks[attack.type], 0, 255) : 0,
                adtyp: attack ? number(damage[attack.damage ?? 'physical'], 0, 255) : 0,
                damn: attack ? number(attack.dice, 0, MAX_ATTACK_DICE) : 0,
                damd: attack ? number(attack.sides, 0, MAX_ATTACK_DICE) : 0,
            });
        }
    }
}
function validObjectPrototype(prototype) {
    if (prototype.class === 'spellbook') return prototype.key === 'novel';
    return !['coin', 'iron ball', 'chain', 'venom'].includes(prototype.class);
}
function validFixedMessage(fixed) {
    return typeof fixed === 'string' && fixed.length > 0 && fixed.length <= MAX_FIXED_MESSAGE_LENGTH
        && !/[^ -~]/.test(fixed);
}
export function installNativeTypes(env) {
    const installed=env.extensions?.installed, state=installed?.identities;
    if(!state?.modules.length || env.extensionTypes)return;
    const views=env.views, globals=env.globals;
    const groups={object:[],monster:[],artifact:[]}, names={}, types={};
    function record(global,kind,index){
        const base=env.requireGlobal(global), width=env.ctypes.size(kind);
        const capacity = env.extensionTableLengths.get(base)?.length;
        if (capacity === undefined || index >= capacity) throw Error('Extension table capacity ' + global);
        return views.record(kind,base+index*width);
    }
    // Start a module row as a copy of its prototype's native record.
    function copyPrototype(global, kind, prototype, cIndex) {
        const copy = record(global, kind, cIndex);
        env.memory.memcpy(copy.address, record(global, kind, prototype.cIndex).address, env.ctypes.size(kind));
        return copy;
    }
    function installMonster(spec, prototype, cIndex, namePointer) {
        const mon = copyPrototype('mons', 'struct permonst', prototype, cIndex);
        mon.pmidx=cIndex;
        for(let i=0;i<mon.pmnames.length;i++)mon.pmnames[i]=namePointer;
        modifyMonster(mon,spec);
        if(spec.color!==undefined){
            const color=namedMapColor(spec.color)?.cIndex;
            if (color == null || color === NO_COLOR) throw Error('Invalid monster color ' + spec.color);
            mon.mcolor=color;
        }
        mon.difficulty=env.invoke('mstrength', mon.address);
        globals.svm.mvitals[cIndex].mvflags = mon.geno & G_NOCORPSE;
    }
    function installObject(spec, prototype, cIndex, namePointer) {
        if (!validObjectPrototype(prototype)) throw Error('Invalid object prototype ' + spec.like);
        if(spec.holds === false && !['large box','chest'].includes(prototype.key))
            throw Error('Only a box can declare holds: false');
        if (spec.fixed !== undefined && !validFixedMessage(spec.fixed)) throw Error('Invalid fixed object message');
        const obj = copyPrototype('objects', 'struct objclass', prototype, cIndex);
        Object.assign(obj, {
            oc_name_idx: cIndex, oc_descr_idx: cIndex, oc_uname: 0,
            oc_name_known: 1, oc_encountered: 1, oc_prob: 0, oc_unique: 0,
        });
        if (spec.weight !== undefined) obj.oc_weight = number(spec.weight, 0, MAX_TYPE_WEIGHT);
        if (spec.cost !== undefined) obj.oc_cost = number(spec.cost, 0, MAX_TYPE_COST);
        if (spec.material !== undefined) obj.oc_material = enumIndex('material', spec.material);
        if (prototype.class === 'wand') obj.oc_dir = NODIR;
        Object.assign(record('obj_descr','struct objdescr',cIndex),{oc_name:namePointer,oc_descr:0});
    }
    function installArtifact(spec, cIndex, namePointer) {
        const object=types.object.get('mod:'+spec.object);
        if(!object || spec.object.split(':')[0] !== spec.id.split(':')[0])throw Error('Unknown artifact object '+spec.object);
        const objectClass = record('objects', 'struct objclass', object.cIndex);
        const artifact = record('artilist', 'struct artifact', cIndex);
        const cost = number(spec.cost === undefined ? objectClass.oc_cost : spec.cost, 0, MAX_ARTIFACT_COST);
        Object.assign(artifact, {
            otyp: object.cIndex,
            name: namePointer,
            spfx: SPFX_NOGEN | SPFX_RESTR,
            alignment: A_NONE,
            role: -1,
            race: -1,
            cost: BigInt(cost),
        });
    }
    const declaredGroups = [['object', state.objectTypes], ['monster', state.monsterTypes], ['artifact', state.artifactTypes]];
    for (const [group, identities] of declaredGroups) {
        const first = FIRST_MODULE_INDEX[group];
        names[group]=new Map();
        types[group]=new Map();
        if(!identities.length)continue;
        const nativeNames=new Map(), genderNames=new Set();
        for(const entry of enums[group]){
            let name=entry.key;
            if(group==='object')name=env.memory.readString(record('obj_descr','struct objdescr',entry.cIndex).oc_name);
            if(group==='monster'){
                const pmnames=record('mons','struct permonst',entry.cIndex).pmnames;
                const primary=pmnames[0] || pmnames[2];
                name=env.memory.readString(primary);
                for(const pointer of pmnames)
                    if(pointer && pointer!==primary)genderNames.add(env.memory.readString(pointer).toLowerCase());
            }
            const lower=name.toLowerCase();
            if(!nativeNames.has(lower))nativeNames.set(lower,entry);
        }
        const nameTaken = lower => names[group].has(lower) || nativeNames.has(lower) || genderNames.has(lower);
        for(const identity of identities){
            const {key}=identity;
            const spec=installed.type(group,key), cIndex=first+groups[group].length;
            const name=group!=='artifact' && spec.name===undefined ? spec.id.split(':')[1].replaceAll('_',' ') : spec.name;
            if (!validName(name) || nameTaken(name.toLowerCase())) throw Error('Invalid extension name ' + name);
            spec.name=name;
            const namePointer=env.services.literal(name);
            const prototype=group!=='artifact' && ((group==='monster' && nativeNames.get(spec.like.toLowerCase()))
                || enums[group].find(item=>item.key.toLowerCase()===spec.like.toLowerCase()));
            if(group!=='artifact'&&!prototype)throw Error('Unknown '+group+' prototype '+spec.like);
            if(prototype)spec.like=identity.like=prototype.key;
            if (group === 'monster') installMonster(spec, prototype, cIndex, namePointer);
            else if (group === 'object') installObject(spec, prototype, cIndex, namePointer);
            else installArtifact(spec, cIndex, namePointer);
            const row={...prototype,key,cIndex,baseIndex:prototype?.cIndex,name};
            groups[group].push(row);
            types[group].set(key,row).set(cIndex,row);
            names[group].set(name.toLowerCase(),row);
        }
    }
    function monsterColor(x,y,glyphIndex){
        if (x < 1 || x >= MAP_COLUMNS || y < 0 || y >= MAP_ROWS) return;
        const mon=globals.svl.level.monsters[x][y];
        const row=mon&&types.monster.get(mon.mnum);
        if(!row||row.baseIndex!==glyphIndex||installed.type('monster',row.key).color===undefined ||
            env.extensionHeroSenses?.().hallucinating)return;
        return mon.data.mcolor;
    }
    env.extensionTypes={groups,monsterColor, find:(group,key)=>types[group]?.get(key),
        byName:(group,name)=>names[group].get(name.toLowerCase())};
}
