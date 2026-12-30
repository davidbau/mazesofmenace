// Recorded module calls, so a replay reuses their answers instead of calling the module again.
import { createCallbackHistory, canReplayEffect } from './extension-callback-history.js';

const CONTENT_KINDS = ['monster','object','artifact'];
const END_TURN_EFFECTS = new Set(['stateWrite', 'rn2', 'displayRn2', 'step', 'shove', 'pline', 'reflect', 'unreflect', 'setDescription', 'reveal', 'setStructure']);

// Native callers are synchronous. Restart only after an asynchronous module
// load or hook completes, then replay its recorded engine calls in order.
export class ExtensionWait {
    constructor(ready) {
        this.ready = ready.catch(error => {
            if (error instanceof ExtensionWait) return error.ready;
            throw error;
        });
    }
}

// A module call reached while the player still has queued prompts to answer.
export class DeferredCallback {}

export function countContent(modules) {
    const counts = { monster: 0, object: 0, artifact: 0 };
    for (const module of modules?.values() ?? []) for (const kind of CONTENT_KINDS)
        counts[kind] += module.content?.[kind + 's']?.length ?? 0;
    return counts;
}
export function countSavedContent(saved, identities) {
    if (saved?.enabledModules.length && CONTENT_KINDS.every(kind => Array.isArray(identities?.[kind + 'Types'])))
        return Object.fromEntries(CONTENT_KINDS.map(kind => [kind, identities[kind + 'Types'].length]));
}
export const sameContent = (a, b) => CONTENT_KINDS.every(kind => a[kind] === b[kind]);

export const isAnswered = call => Object.hasOwn(call, 'value');

// calls outlives native games. scope belongs to one set of module closures and
// lists the calls that produced their private state. While a branch is
// provisional, redo keeps the calls, scope and runtime of the abandoned future.
export class ExtensionJournal {
    calls = [];
    nextCall = 0;
    scope = {};
    redo;
    callbacks = createCallbackHistory();

    get lastCall() { return this.calls[this.nextCall - 1]; }
    get allAnswered() { return this.calls.every(isAnswered); }

    startScope(namespaces) {
        if (this.scope.namespaces !== namespaces) this.scope = {namespaces, entries:[], history:this.callbacks};
        return this.scope;
    }
    clear() {
        this.scope = {};
        this.calls = [];
    }
    discardAfter(offset) {
        while (this.calls.at(-1)?.offset > offset) this.calls.pop();
    }
    branch(offset) {
        const {calls, scope} = this;
        if (!calls.length) return;
        this.redo = {calls, scope};
        this.calls = calls.filter(call => call.offset <= offset);
    }
    // Return the recorded call here, or replace a different future with a new call.
    claim(key, offset) {
        const {calls, lastCall} = this, index = this.nextCall++;
        let call = calls[index];
        const isNew = call?.key !== key || call.offset !== offset;
        if (isNew) {
            calls.length = index;
            call = {key, offset};
            // A later callback cannot reconstruct a missing earlier one.
            if (index && !lastCall?.callback) call.callback = false;
            else this.callbacks.resumeBudget(calls);
            calls.push(call);
        }
        return {call, index, isNew};
    }
    // Fresh module closures can repeat earlier calls only when every effect was recorded.
    replayablePrefix(index) {
        const prefix = this.calls.slice(0, index);
        return prefix.every((call, i) => call === this.scope.entries[i] && call.callback && call.value
            && (call.key.startsWith('level:') || call.value.ops.every(canReplayEffect))) && prefix;
    }
    // A flat listener that completed in this native game already applied
    // its effects. A resumed prompt or nested listener requires replay.
    waitFor(pending, {call, index, isNew}, sameGame) {
        const applied = allowed => () => isNew && sameGame() && this.nextCall === index + 1
            && call.value?.ops.every(op => !op.failed && allowed(op.name));
        const wait = new ExtensionWait(Promise.resolve(pending).then(value => { call.value = value; }));
        wait.canFinishTurn = call.key === 'event:end_turn' && applied(name => END_TURN_EFFECTS.has(name));
        const onlyWroteState = applied(name => name === 'stateWrite');
        wait.canResumeArrival = call.key === 'event:level_travel' && onlyWroteState;
        wait.canResumeBeforeCommand = call.key === 'event:cmd_before' && onlyWroteState;
        wait.resumedBeforeEntry = call;
        return wait;
    }
}
