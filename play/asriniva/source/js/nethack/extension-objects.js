// Gameplay object operations use the same native instances as inventory and Livesnap.
import { resolveBranchLevel } from './extension-travel.js';
import { enums, objectTypes, inMap, levelId } from './livesnap-state.js';
import { objectTree, speciesObjects } from './livesnap-entities.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};

// owornmask doubles as the migration flags of a migrating object.
const MIGR_RANDOM_NOBREAK = 1024n;
const W_WEP = 0x100n, W_QUIVER = 0x200n, W_SWAPWEP = 0x400n;
const MIN_ENCHANTMENT = -128, MAX_ENCHANTMENT = 127;

export function extensionObjectActions(env, globals, views, objectView, monsterView) {
    const call = env.invoke;
    const literal = env.services.literal;
    const level = globals.svl.level;
    const asObject = pointer => pointer && views.record('struct obj', Number(pointer));

    function* contents(list) {
        for(let root=list;root;root=root.nobj)
            for(const [obj] of objectTree(root))yield obj;
    }
    function* possessions(transit=false) {
        yield* contents(globals.gi.invent);
        yield* contents(level.objlist);
        yield* contents(level.buriedobjlist);
        const heads=[level.monlist];
        if(transit){
            yield* contents(globals.gm.migrating_objs);
            heads.push(globals.gm.migrating_mons,globals.gm.mydogs);
        }
        for(const head of heads)
            for(let mon=head;mon;mon=mon.nmon)yield* contents(mon.minvent);
    }
    const findIn=(list,id)=>contents(list).find(obj=>obj.o_id===id);
    const findObject=id=>possessions().find(obj=>obj.o_id===id);
    // Pickup can merge and free the object. Save its original tile before removal.
    function extract(obj) {
        let root=obj;
        while(root.where===layouts.nhlobj.OBJ_CONTAINED) root=root.v.v_ocontainer;
        const floor=root.where===layouts.nhlobj.OBJ_FLOOR;
        const x=root.ox,y=root.oy;
        call('obj_extract_self',Number(obj));
        if (obj.lamplit) globals.gv.vision_full_recalc = 1;
        return () => { if(floor) call('newsym',x,y); };
    }
    function sendObject(owner,id,levelId) {
        const dest=resolveBranchLevel(env,owner,levelId),u=globals.u;
        if(dest.dnum===u.uz.dnum && dest.dlevel===u.uz.dlevel) return false;
        const obj=findIn(level.objlist,id);
        if(!obj || obj.owornmask) return false;
        const redraw=extract(obj);
        call('add_to_migration',Number(obj));
        obj.ox = dest.dnum;
        obj.oy = dest.dlevel;
        obj.owornmask = MIGR_RANDOM_NOBREAK;
        redraw();
        return true;
    }
    const accessibleObject = id => findIn(globals.gi.invent,id) || findIn(level.objlist,id);
    env.levelHasModuleTypes = () => {
        const types = env.extensionTypes;
        if (!types) return false;
        function remnantSpecies(otyp,species) {
            return types.find('monster',species)
                && speciesObjects.includes(objectTypes.byIndex.get(otyp)?.stateKind);
        }
        function moduleMonster(mon) {
            if (!mon) return false;
            const species = [mon.mnum, mon.cham, mon.mextra?.ebones?.mnum];
            if (species.some(index => types.find('monster', index))) return true;
            const kind=mon.m_ap_type & layouts.mon.M_AP_TYPMASK;
            if (kind===layouts.mon.M_AP_MONSTER) return types.find('monster',mon.mappearance);
            return kind===layouts.mon.M_AP_OBJECT && (types.find('object',mon.mappearance)
                || remnantSpecies(mon.mappearance,mon.mextra?.mcorpsenm));
        }
        for(const obj of possessions())
            if(types.find('object',obj.otyp) || moduleMonster(obj.oextra?.omonst)
                || remnantSpecies(obj.otyp,obj.corpsenm))return true;
        for(let mon=level.monlist;mon;mon=mon.nmon)if(moduleMonster(mon))return true;
        return false;
    };
    const originFlags = ['gift','wish','named','viadip','lvldef','bones','rndm'];
    function artifactState(index) {
        return views.record('struct arti_info',env.requireGlobal('artiexist') + env.ctypes.size('struct arti_info') * index);
    }
    // api.monster.take: the monster picks up an object from the hero's pack or the floor.
    function take(mon, id) {
        const obj = accessibleObject(id);
        if (!obj || obj.owornmask) return false;
        const redraw = extract(obj);
        call('mpickobj', Number(mon), Number(obj));
        redraw();
        return true;
    }
    // api.monster.stow: the monster puts one of its objects into a box it carries.
    function stow(mon, id, boxId) {
        if (id === boxId) return false;
        let obj, box;
        for (let item = mon.minvent; item; item = item.nobj) {
            if (item.o_id === id) obj = item;
            if (item.o_id === boxId) box = item;
        }
        if(!box || !obj || obj.owornmask) return false;
        const moduleType=env.extensionTypes?.find('object',box.otyp);
        if (moduleType) {
            if (!env.extensionBox(box.otyp) || env.extensions.installed.type('object',moduleType.key).holds===false) return false;
        } else if (box.otyp<layouts.nhlobj.LARGE_BOX || box.otyp>=layouts.nhlobj.BAG_OF_TRICKS) return false;
        extract(obj);
        call('add_to_container',Number(box),Number(obj));
        call('container_weight',Number(box));
        call('newsym', mon.mx, mon.my);
        return true;
    }
    function consume(id) {
        const obj=accessibleObject(id);
        if (!obj) return false;
        const carried=obj.where===layouts.nhlobj.OBJ_INVENT;
        const weaponSlots = W_WEP | W_QUIVER | W_SWAPWEP;
        if (carried && (obj.owornmask & ~weaponSlots)) return false;
        const artifact=obj.quan===1n && env.extensionTypes?.find('artifact',obj.oartifact);
        const info=artifact && artifactState(artifact.cIndex);
        if (obj.where===layouts.nhlobj.OBJ_CONTAINED) {
            if (obj.quan>1n) {
                obj.quan--;
                obj.owt=call('weight',Number(obj));
                call('container_weight',Number(obj.v.v_ocontainer));
            } else {
                call('obj_extract_self',Number(obj));
                call('obfree',Number(obj),0);
            }
        } else if (carried) call('useup',Number(obj));
        else call('useupf',Number(obj),1n);
        if (info && !artifactInPlay(artifact)) for (const flag of originFlags) info[flag]=0;
        return true;
    }
    function artifactInPlay(artifact) {
        if(possessions(true).some(obj=>obj.oartifact===artifact.cIndex))return true;
        const current = levelId(env);
        for (const [id,{level:part}] of env.livesnapLevels ?? [])
            if (id !== current && Object.values(part.entities?.objects ?? {})
                .some(saved => saved.artifact === artifact.key)) return true;
        return false;
    }
    const blessing={blessed:'bless',uncursed:'uncurse',cursed:'curse'};
    function objectType(owner, spec) {
        if (!spec || typeof spec.id !== 'string') throw TypeError('Missing object id');
        const types=env.extensionTypes;
        let type=types?.find('object','mod:'+spec.id)
            ?? objectTypes.byKey.get(spec.id);
        if (!type && spec.id && !spec.id.includes(':')) {
            const descriptors=env.requireGlobal('obj_descr'), size=env.ctypes.size('struct objdescr');
            type=enums.object.find(({cIndex})=>{
                const name=views.record('struct objdescr',descriptors+cIndex*size).oc_name;
                return name && env.memory.readString(name)===spec.id;
            });
        }
        if (!type || (spec.id.includes(':') && !spec.id.startsWith(owner+':'))) throw TypeError('Unknown object '+spec.id);
        const { quantity, spe, buc } = spec;
        if (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity < 1))
            throw TypeError('Invalid object quantity');
        if (spe !== undefined && (!Number.isInteger(spe) || spe < MIN_ENCHANTMENT || spe > MAX_ENCHANTMENT))
            throw TypeError('Invalid object enchantment');
        if (buc !== undefined && (typeof buc !== 'string' || !Object.hasOwn(blessing, buc)))
            throw TypeError('Invalid object blessing');
        return type;
    }
    function configureObject(obj, spec) {
        if (spec.quantity!==undefined) obj.quan=BigInt(spec.quantity);
        if (spec.spe!==undefined) obj.spe=spec.spe;
        if (spec.buc!==undefined) call(blessing[spec.buc],Number(obj));
        obj.owt=call('weight',Number(obj));
    }
    function createObject(owner, spec, x, y) {
        const type=objectType(owner,spec), id=spec.artifact;
        const artifact=typeof id==='string' && env.extensionTypes?.find('artifact','mod:'+id);
        const definition=artifact && env.extensions.installed.type('artifact',artifact.key);
        if (id!==undefined && definition?.object!==spec.id) throw TypeError('Invalid object artifact');
        const onFloor=x!==undefined || y!==undefined;
        if (onFloor && !inMap(x,y)) throw TypeError('Invalid object position');
        let obj=asObject(call('mksobj',type.cIndex,0,0));
        if (!obj) return null;
        if (artifact) {
            const name=literal(definition.name);
            const info=artifactState(artifact.cIndex);
            if (info.exists && (originFlags.some(flag=>info[flag]) || artifactInPlay(artifact))) {
                call('obfree',Number(obj),0);
                return null;
            }
            if (info.exists) info.exists=0; // Reclaim an artifact previously kept by the module.
            obj=asObject(call('oname',Number(obj),name,layouts.artifact.ONAME_LEVEL_DEF|layouts.artifact.ONAME_KNOW_ARTI));
            obj.dknown=obj.known=obj.rknown=1;
            call('discover_artifact',artifact.cIndex);
        }
        configureObject(obj,spec);
        if (onFloor) {
            call('place_object',Number(obj),x,y);
            call('newsym',x,y);
        } else {
            const name=call('The',call('aobjnam',Number(obj),literal('slip')));
            obj=asObject(call('hold_another_object',Number(obj),literal('Oops!  %s out of your grasp!'),name,0));
            if (!obj || obj.where!==layouts.nhlobj.OBJ_INVENT) return null;
        }
        return objectView(obj);
    }
    function prepareMonster(owner, spec, x, y) {
        const type = typeof spec?.id === 'string' && env.extensionTypes?.find('monster','mod:'+spec.id);
        if (!type || !type.key.startsWith('mod:'+owner+':')) throw TypeError('Unknown monster '+spec?.id);
        if (!inMap(x,y)) throw TypeError('Invalid monster position');
        if (spec.inventory !== undefined && !Array.isArray(spec.inventory)) throw TypeError('Invalid monster inventory');
        const inventory=Array.from(spec.inventory ?? [], item => {
            if (item?.artifact !== undefined) throw TypeError('Unexpected inventory artifact');
            return {item,index:objectType(owner,item).cIndex};
        });
        return {index:type.cIndex,x,y,peaceful:spec.peaceful,tame:spec.tame,inventory};
    }
    function createMonster({index,x,y,peaceful,tame,inventory}) {
        const flags = layouts.makemon, data = env.speciesAddress(index);
        const allowed = env.transport.scoped(() => {
            const size=env.ctypes.size('struct monst'), probe=env.transport.stackAlloc(size);
            env.memory.memset(probe,0,size);
            views.record('struct monst',probe).data=data;
            return call('goodpos',x,y,probe,flags.GP_AVOID_MONPOS);
        });
        if (!allowed) return null;
        const ptr = call('makemon',data,x,y,flags.NO_MINVENT | flags.MM_NOMSG | (peaceful === false ? flags.MM_ANGRY : 0));
        if (!ptr) return null;
        const mon = views.record('struct monst',ptr);
        if (tame === true) {
            if (!call('tamedog',ptr,0,0)) {
                call('mongone',ptr);
                return null;
            }
        } else if (peaceful === true) {
            mon.mpeaceful = 1;
            call('set_malign',ptr);
        }
        for (const {item,index} of inventory) {
            const obj=asObject(call('mksobj',index,0,0));
            configureObject(obj,item);
            call('mpickobj',ptr,Number(obj));
        }
        return monsterView(mon);
    }
    function markPrize(owner, id) {
        if (env.extensions.installed.definitions.get(owner)?.nativeRole !== 'sokoban') return false;
        const tracking = globals.svc.context.achieveo;
        if (tracking.soko_prize_oid || Array.from(globals.u.uachieved).includes(layouts.insight.ACH_SOKO_PRIZE))
            return false;
        const obj = findObject(id);
        if (!obj) return false;
        tracking.soko_prize_oid = obj.o_id;
        tracking.soko_prize_otyp = obj.otyp;
        obj.nomerge = 1;
        return true;
    }
    function setLock(owner, id, lock, known) {
        if (!['locked','unlocked','broken'].includes(lock) || (known!=null && typeof known!=='boolean'))
            throw TypeError('Invalid box lock');
        const obj = findObject(id);
        const type = obj && env.extensionTypes?.find('object', obj.otyp);
        if (!type || !type.key.startsWith('mod:' + owner + ':')) return false;
        const baseKey = objectTypes.byIndex.get(type.baseIndex)?.key;
        if (!['large box','chest'].includes(baseKey)) return false;
        obj.olocked = Number(lock === 'locked');
        obj.obroken = Number(lock === 'broken');
        if (known!=null) obj.lknown=Number(known);
        if (obj.where===layouts.nhlobj.OBJ_INVENT) call('update_inventory');
        else if (obj.where===layouts.nhlobj.OBJ_FLOOR) call('newsym',obj.ox,obj.oy);
        return true;
    }
    return {findIn,sendObject,createObject,prepareMonster,createMonster,setLock,consume,markPrize,take,stow};
}
