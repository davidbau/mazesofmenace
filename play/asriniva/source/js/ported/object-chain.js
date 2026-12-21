// Equivalent to o_on() for the two TRAP bindings, which use different pointer views.
export function findObjectOnChain(C, id, obj) {
    while (obj) {
        if (objectId(C, obj) === id) return obj;
        const contents = C.read(C.field(obj, "obj", "cobj"), {pointer: "struct obj"});
        const match = contents && findObjectOnChain(C, id, contents);
        if (match) return match;
        obj = C.read(C.field(obj, "obj", "nobj"), {pointer: "struct obj"});
    }
    return 0;
}

export function objectId(C, obj) {
    return obj ? C.read(C.field(obj, "obj", "o_id"), "u32") : 0;
}

// After an item burns, another object can have been consumed too.
export function resumeInventory(C, next, id) {
    if (!id) return next;
    const head = C.read(C.field(C.global("gi"), "instance_globals_i", "invent"), {pointer:"struct obj"});
    return findObjectOnChain(C, id, head) ? next : head;
}

export function isDamageContainer(C, type) {
    return (type >= C.constant("LARGE_BOX") && type <= C.constant("BAG_OF_TRICKS")) || !!C.extensionBox?.(type);
}

export function isWaterproofContainer(C, type) {
    return type === C.constant("OILSKIN_SACK") || type === C.constant("ICE_BOX") || isBoxType(C, type);
}

export function isBoxType(C, type) {
    return type === C.constant("LARGE_BOX") || type === C.constant("CHEST") || !!C.extensionBox?.(type);
}
