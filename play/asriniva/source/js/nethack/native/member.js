import { C } from '../../c-runtime/context.js';

// Portable counterpart of the address generator's named field accessors.
export function member(pointer, qualifiedName) {
    const [record, field] = qualifiedName.split('.');
    return C.field(pointer, record, field);
}
