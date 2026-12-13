// Gameplay uses the Extension host as a namespace. Forward the original
// bindings so host sessions, hooks and type registries stay shared.
export {
    // Entity types and native object properties
    ext_types as types, ext_obj as obj, ext_mon as mon, ext_artifact as artifact,
    object_material as material, Is_box as isBox, Is_container as isContainer,

    // Event dispatch
    ext_hook as hook, ext_attack_refused as attack_refused,
    monster_hook, own_monster_hook,
    ext_object_hook as object_hook, ext_own_object_hook as own_object_hook,
    pick_lock, door, door_pending, door_message,

    // Active modules and branch data
    ext_loaded as loaded, stashes, ext_branch as branch, branch_name, rules_name, conducts, notices,
    ext_level_id as level_id, level_name, level_solved,
    ext_float_at as float_at, water_name,
    reflection, reflections,
} from './ext_host.js';
