// Gameplay object operations use the same native instances as inventory and Livesnap.
import { enums } from './livesnap-state.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};

export function extensionObjectActions(env, G, views, objectView) {
    const call = (name,...args) => env.resolve(name)(...args);
    const literal = env.services.literal;
    const level = G('svl').level;
    const asObject = pointer => pointer && views.record('struct obj', Number(pointer));

    function findIn(list, id) {
        for (let obj=list; obj; obj=obj.nobj) {
            if (obj.o_id === id) return obj;
            const nested = obj.cobj && findIn(obj.cobj,id);
            if (nested) return nested;
        }
    }
    function findObject(id) {
        const found = findIn(G('gi').invent,id) || findIn(level.objlist,id) || findIn(level.buriedobjlist,id);
        if (found) return found;
        for (let m=level.monlist; m; m=m.nmon) {
            const carried = findIn(m.minvent,id);
            if (carried) return carried;
        }
    }
    const originFlags = ['gift','wish','named','viadip','lvldef','bones','rndm'];
    function artifactState(index) {
        return views.record('struct arti_info',env.requireGlobal('artiexist') + env.ctypes.size('struct arti_info') * index);
    }
    function consume(owner, id) {
        const obj=findObject(id);
        if (!obj) return false;
        let root=obj;
        while (root.where===layouts.nhlobj.OBJ_CONTAINED) root=root.v.v_ocontainer;
        const carried=root.where===layouts.nhlobj.OBJ_INVENT;
        if (!carried && root.where!==layouts.nhlobj.OBJ_FLOOR) return false;
        const weaponSlots=0x700n; // W_WEP | W_QUIVER | W_SWAPWEP
        if (carried && obj===root && (obj.owornmask & ~weaponSlots)) return false;
        const artifact=env.extensionTypes?.find('artifact',obj.oartifact);
        const info=artifact?.key.startsWith('mod:'+owner+':') && artifactState(artifact.cIndex);
        if (Number(root)!==Number(obj)) {
            const container=obj.v.v_ocontainer;
            if (obj.quan>1n) {obj.quan--;obj.owt=call('weight',Number(obj));}
            else {call('obj_extract_self',Number(obj));call('obfree',Number(obj),0);}
            call('container_weight',Number(container));
        } else if (carried) call('useup',Number(obj));
        else call('useupf',Number(obj),1n);
        if (info) for (const flag of originFlags) info[flag]=0;
        return true;
    }
    function createObject(owner, spec, x, y) {
        if (!spec || typeof spec.id !== 'string') throw TypeError('Missing object id');
        const types=env.extensionTypes, type=types?.find('object','mod:'+spec.id)
            ?? enums.object.find(row => row.key === spec.id);
        if (!type || (spec.id.includes(':') && !spec.id.startsWith(owner+':'))) throw TypeError('Unknown object '+spec.id);
        const artifact=spec.artifact && types?.find('artifact','mod:'+spec.artifact);
        const definition=artifact && env.extensions.installed.type('artifact',artifact.key);
        if (spec.artifact && (!definition || definition.object !== spec.id)) throw TypeError('Invalid object artifact');
        const onFloor=x!==undefined || y!==undefined;
        if (onFloor && (!Number.isInteger(x)||x<1||x>79||!Number.isInteger(y)||y<0||y>20)) throw TypeError('Invalid object position');
        if (spec.quantity!==undefined && (!Number.isSafeInteger(spec.quantity)||spec.quantity<1)) throw TypeError('Invalid object quantity');
        if (spec.spe!==undefined && (!Number.isInteger(spec.spe)||spec.spe < -128||spec.spe>127)) throw TypeError('Invalid object enchantment');
        const blessing={blessed:'bless',uncursed:'uncurse',cursed:'curse'};
        if (spec.buc!==undefined && !Object.hasOwn(blessing,spec.buc)) throw TypeError('Invalid object blessing');
        let obj=asObject(call('mksobj',type.cIndex,0,0));
        if (!obj) return null;
        if (artifact) {
            const name=literal(definition.name);
            const info=artifactState(artifact.cIndex);
            if (info.exists && originFlags.some(flag=>info[flag])) {call('obfree',Number(obj),0);return null;}
            if (info.exists) info.exists=0; // Reclaim an artifact previously kept by the module.
            obj=asObject(call('oname',Number(obj),name,layouts.artifact.ONAME_LEVEL_DEF|layouts.artifact.ONAME_KNOW_ARTI));
            obj.dknown=obj.known=obj.rknown=1;
            call('discover_artifact',artifact.cIndex);
            if (definition.identified) {
                const bknown=obj.bknown;
                call('fully_identify_obj',Number(obj));
                obj.bknown=bknown;
                if (['large box','chest'].includes(enums.object[type.baseIndex]?.key)) obj.cknown=obj.lknown=1;
            }
        }
        if (spec.quantity!==undefined) obj.quan=BigInt(spec.quantity);
        if (spec.spe!==undefined) obj.spe=spec.spe;
        if (spec.buc!==undefined) call(blessing[spec.buc],Number(obj));
        obj.owt=call('weight',Number(obj));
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
    function setLock(owner, id, lock, known) {
        if (!['locked','unlocked','broken'].includes(lock) || (known!=null && typeof known!=='boolean'))
            throw TypeError('Invalid box lock');
        const obj=findObject(id), type=obj && env.extensionTypes?.find('object',obj.otyp);
        if (!type || !type.key.startsWith('mod:'+owner+':') || !['large box','chest'].includes(enums.object[type.baseIndex]?.key)) return false;
        obj.olocked=Number(lock==='locked'); obj.obroken=Number(lock==='broken');
        if (known!=null) obj.lknown=Number(known);
        if (obj.where===layouts.nhlobj.OBJ_INVENT) call('update_inventory');
        else if (obj.where===layouts.nhlobj.OBJ_FLOOR) call('newsym',obj.ox,obj.oy);
        return true;
    }
    return {createObject,setLock,consume};
}
