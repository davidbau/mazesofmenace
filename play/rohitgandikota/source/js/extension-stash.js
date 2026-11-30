// phase2/extensions/API.md:959-996. State keys identify native containers;
// no retained object cache or module callback participates in resolution.
import { game } from './gstate.js';
import { find_level, on_level } from './dungeon.js';
import { Is_container } from './obj.js';
import { OBJ_FLOOR, OBJ_BURIED, OBJ_MIGRATING, MIGR_RANDOM, LS_OBJECT } from './const.js';
import { extract_nexthere, extract_nobj, add_to_migration } from './mkobj.js';
import { obj_stop_timers } from './timeout.js';

export function extension_stashes() {
    const stashes = [];
    for (const { owner, definition } of game.extensionHost?.registry.definitions || []) {
        const state = game.extensionHost.states.get(owner).api;
        for (const declared of definition.levels) {
            if (!declared.stashState) continue;
            const oid = state.get(declared.stashState);
            if (!Number.isSafeInteger(oid) || oid < 1) continue;
            const address = find_level(declared.id)?.dlevel;
            if (!address) continue;
            let level, owners, legacy = false;
            if (on_level(address, game.u.uz)) {
                level = game.level;
                owners = game;
            } else {
                const saved = game.saved_levels?.get(`${address.dnum}:${address.dlevel}`);
                legacy = !!saved && saved.kind !== 'native level';
                level = legacy ? saved : saved?.level;
                owners = saved?.kind === 'native level' ? saved.owners : {
                    timer_base: level?._saved_timers?.timers || [],
                    light_sources: level?._saved_lights || [],
                };
            }
            let box = (level?.objects || []).find(obj => obj.o_id === oid && obj.where === OBJ_FLOOR)
                || (level?.buriedobjs || []).find(obj => obj.o_id === oid && obj.where === OBJ_BURIED);
            if (!box) {
                box = (game.migrating_objs || []).find(obj => obj.o_id === oid
                    && obj.where === OBJ_MIGRATING
                    && obj.ox === address.dnum && obj.oy === address.dlevel);
                owners = game;
            }
            if (box && Is_container(box)) stashes.push({ box, address, level, owners, legacy });
        }
    }
    return stashes;
}

// Called before savelev releases local owners and cant_go_back deletes levels.
export function retain_extension_stashes() {
    function stopTimers(obj, owners) {
        obj_stop_timers(obj, owners);
        // Untimed lights (for example a magic lamp) follow the migrating
        // object. Timed flame cleanup has already removed its own light.
        if (owners !== game) {
            for (const source of [...(owners.light_sources || [])]) {
                if (source.type === LS_OBJECT && source.id === obj.o_id) {
                    owners.light_sources.splice(owners.light_sources.indexOf(source), 1);
                    (game.light_sources ||= []).unshift(source);
                }
            }
        }
        for (const child of obj.cobj || []) stopTimers(child, owners);
    }
    for (const { box, address, level, owners, legacy } of extension_stashes()) {
        if (box.where === OBJ_MIGRATING) continue;
        stopTimers(box, owners);
        if (box.where === OBJ_FLOOR) {
            if (legacy && !(level.objAt instanceof Map)) {
                // getlev rebuilds legacy square chains from level.objects.
                // This level is about to be discarded; do not activate it.
                for (const obj of level.objects)
                    if (obj.nexthere === box) obj.nexthere = box.nexthere;
                box.nexthere = null;
            } else {
                extract_nexthere(box, level);
            }
            extract_nobj(box, level.objects);
        } else {
            extract_nobj(box, level.buriedobjs);
        }
        // add_to_migration clears no_charge and calls maybe_reset_pick.
        add_to_migration(box);
        box.owornmask = MIGR_RANDOM;
        box.omigr_from_dnum = box.ox = address.dnum;
        box.omigr_from_dlevel = box.oy = address.dlevel;
    }
}
