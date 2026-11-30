// include/prop.h and youprop.h. Most extrinsic masks live in u.uprops.
// These five entries already hold intrinsic timers or their display alias,
// so their independent extrinsic words have a separate native owner.
const separateExtrinsics = new Set(['SICK', 'STONED', 'VOMITING', 'SLIMED', 'HALLUC']);

export function propertyExtrinsic(u, key) {
    if (key === 'WOUNDED_LEGS') return u.EWounded_legs ?? 0;
    return (separateExtrinsics.has(key) ? u.extrinsic : u.uprops)?.[key] ?? 0;
}

export function setPropertyExtrinsic(u, key, value) {
    if (key === 'WOUNDED_LEGS') { u.EWounded_legs = value; return; }
    const field = separateExtrinsics.has(key) ? 'extrinsic' : 'uprops';
    if (value) (u[field] ||= {})[key] = value;
    else if (u[field]) delete u[field][key];
}

// C's long mask must retain high bits when a worn slot is added or removed.
export function changePropertyExtrinsic(u, key, mask, on) {
    const value = BigInt(propertyExtrinsic(u, key)), bits = BigInt(mask);
    setPropertyExtrinsic(u, key, Number(on ? value | bits : value & ~bits));
}
