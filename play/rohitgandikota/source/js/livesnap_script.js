// FIELDS 11.5: semantic callback tables and per-process script readiness.
import { requireNative as check } from './livesnap_native.js';

const callbacks = {
    commandBefore: ['cmd_before', 'tutorial command filter', 'tutorial_cmd_before'],
    levelEnter: ['level_enter', 'tutorial enter', 'tutorial_enter'],
    levelLeave: ['level_leave', 'tutorial leave', 'tutorial_leave'],
    endTurn: ['end_turn', 'tutorial turn', 'tutorial_turn'],
};
function singleton(list, expected, path) {
    check(Array.isArray(list) && list.length <= 1 && list.every(value => value === expected),
        path, 'callback is outside the registered ordered set');
}

export function projectScriptState(record, mode = 'continuous') {
    check(record.kind === 'upstream-5.0.0', 'scriptState.kind', 'unsupported script ruleset');
    check(mode === 'continuous' || mode === 'c-load', 'scriptState', 'unknown resume mode');
    const root = { nhcb: {}, luacore: true }, data = record.data;
    for (const [key, [hook, handler, fn]] of Object.entries(callbacks)) {
        const list = data.callbacks[key]; singleton(list, handler, `callbacks.${key}`);
        root.nhcb[hook] = list.length ? [fn] : [];
    }
    const available = mode === 'c-load' || (data.tutorialTransitionAvailable ?? true);
    root.nhcore_call_available = { enter_tutorial: available, leave_tutorial: available };
    root.questlua = mode === 'continuous' && (data.questTextLoaded ?? false);
    return root;
}

export function captureScriptState(root) {
    const registered = {}, hooks = new Set(Object.values(callbacks).map(row => row[0]));
    for (const hook of Object.keys(root.nhcb || {}))
        check(hooks.has(hook), `callbacks.${hook}`, 'unregistered native callback hook');
    for (const [key, [hook, handler, fn]] of Object.entries(callbacks)) {
        const list = root.nhcb?.[hook] || []; singleton(list, fn, `callbacks.${key}`);
        registered[key] = list.length ? [handler] : [];
    }
    const available = root.nhcore_call_available;
    const enter = available?.enter_tutorial ?? true, leave = available?.leave_tutorial ?? true;
    check(enter === leave, 'tutorialTransitionAvailable', 'native tutorial gates disagree');
    return { kind: 'upstream-5.0.0', data: { callbacks: registered,
        tutorialTransitionAvailable: enter, questTextLoaded: !!root.questlua } };
}
