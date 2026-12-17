// Native containers are consecutive. Only box-like module types join them.
export function containerType(C, type) {
    return (type >= C.LARGE_BOX && type <= C.BAG_OF_TRICKS) || !!C.extensionBox?.(type);
}
