// Equivalent to o_on() for the two TRAP bindings, which use different pointer views.
export function findObjectOnChain(C, id, obj) {
    while (obj) {
        if (C.read(C.field(obj, "obj", "o_id"), "u32") === id) return obj;
        const contents = C.read(C.field(obj, "obj", "cobj"), {pointer: "struct obj"});
        const match = contents && findObjectOnChain(C, id, contents);
        if (match) return match;
        obj = C.read(C.field(obj, "obj", "nobj"), {pointer: "struct obj"});
    }
    return 0;
}
