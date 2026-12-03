// The tutorial sequesters the original character until the return level change.
import { createNativeRecordViews } from './native/record-views.js';
import { enumIndex, enumKey, gameGlobals } from './livesnap-state.js';
import { transferHero } from './livesnap-hero.js';
import { transferVitality } from './livesnap-world.js';

const wornSlots = {armor:1n,cloak:2n,helmet:4n,shield:8n,gloves:16n,boots:32n,shirt:64n,
    primaryWeapon:256n,quiver:512n,secondaryWeapon:1024n,amulet:65536n,leftRing:131072n,
    rightRing:262144n,facewear:524288n};

export function transferTutorialSuspension(env, saved, actors) {
    const G=gameGlobals(env), gg=G('gg'), V=createNativeRecordViews(env);
    const writing=saved!==undefined;
    if (!writing && !gg.gmst_stored) return null;
    const wire=saved??{moves:String(gg.gmst_moves),objectDiscoveries:[],eggKnowledge:{},monsterVitality:{}};
    const count=G('svd').disco.length, species=G('svm').mvitals.length;
    if (writing) {
        gg.gmst_stored=1;
        gg.gmst_moves=BigInt(wire.moves);
        gg.gmst_ubak=env.memory.calloc(1,env.ctypes.size('struct you'));
        gg.gmst_disco=env.memory.calloc(count,env.ctypes.size('short'));
        gg.gmst_mvitals=env.memory.calloc(species,env.ctypes.size('struct mvitals'));
    }
    const disco=V.array('short',env.address(gg.gmst_disco),count);
    if (writing) {
        const next=Array.from(G('svb').bases);
        for (const key of wire.objectDiscoveries) {
            const id=enumIndex('object',key);
            const cls=env.ctypes.getField('struct objclass',env.requireGlobal('objects')+id*env.ctypes.size('struct objclass'),'oc_class','char');
            disco[next[cls]++]=id;
        }
    } else {
        for(const id of disco) if(id) wire.objectDiscoveries.push(enumKey('object',id));
    }
    const vitals=V.array('struct mvitals',env.address(gg.gmst_mvitals),species);
    transferVitality(env,vitals,wire,wire,writing);
    if(writing && (saved.hero.travelTarget || saved.hero.equipment.showBashingReminder ||
        saved.hero.polymorph.appearance.kind!=='self')) throw Error('Invalid suspended hero context');
    const hero=transferHero(env,saved?.hero,actors,gg);
    const equipment={},inventory=[];
    for(let obj=gg.gmst_invent;obj;obj=obj.nobj) {
        const id='object:'+obj.o_id;
        inventory.push(id);
        for(const [slot,mask] of Object.entries(wornSlots)) if(obj.owornmask&mask) {
            const name=slot==='armor' && (obj.owornmask&0x20000000n) ? 'skin' : slot;
            if(equipment[name])throw Error('Duplicate suspended equipment '+name);
            equipment[name]={$ref:'#/entities/objects/'+id};
        }
    }
    if(writing) {
        for(const name of new Set([...Object.keys(equipment),...Object.keys(hero.equipment)])) {
            if(name==='showBashingReminder' && !hero.equipment[name])continue;
            if(equipment[name]?.$ref!==hero.equipment[name]?.$ref)throw Error('Inconsistent suspended equipment '+name);
        }
    } else Object.assign(wire,{hero:Object.assign(hero,{inventory,equipment})});
    return wire;
}
