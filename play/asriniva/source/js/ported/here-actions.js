// The self menu queues Previous Messages as a key, even after rebinding.
const actions = [
    ['MCMD_PRAY', 'Pray here', 'dopray'],
    ['MCMD_ENGRAVE', 'Engrave here', 'doengrave'],
    ['MCMD_ATTRIBUTES', 'View attributes', 'doattributes'],
    ['MCMD_PREVIOUS_MESSAGES', 'Access memories', 16]
];

export function addHereActions(C, win, add) {
    for (const [id, label] of actions) add(win, C[id], C.literal(label));
    return actions.length;
}

export function queueHereAction(C, act, command, key) {
    const target = act === C.MCMD_JUMP ? 'dojump' : actions.find(([id]) => C[id] === act)?.[2];
    if (typeof target === 'string') command(C.CQ_CANNED, C.functionPointer(target));
    else if (target) key(C.CQ_CANNED, C.i8(target));
}
