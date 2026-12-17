// The tutorial sequesters the original character until the return level change.
import { createNativeRecordViews } from './native/record-views.js';
import { enumKey, gameGlobals } from './livesnap-state.js';
import { transferHero } from './livesnap-hero.js';
import { transferVitality, writeObjectDiscoveries } from './livesnap-world.js';
import { equipmentFor } from './livesnap-validation.js';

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
        writeObjectDiscoveries(wire.objectDiscoveries,disco,G('svb').bases);
    } else {
        for(const id of disco) if(id) wire.objectDiscoveries.push(enumKey('object',id));
    }
    const vitals=V.array('struct mvitals',env.address(gg.gmst_mvitals),species);
    transferVitality(env,vitals,wire,wire,writing);
    if(writing && (saved.hero.travelTarget || saved.hero.equipment.showBashingReminder ||
        saved.hero.polymorph.appearance.kind!=='self')) throw Error('Invalid suspended hero context');
    const hero=transferHero(env,saved?.hero,actors,gg);
    if (!writing) {
        hero.inventory=actors.suspendedInventory;
        hero.equipment=equipmentFor(hero.inventory,actors.globalEntities.objects);
        wire.hero=hero;
    }
    return wire;
}
