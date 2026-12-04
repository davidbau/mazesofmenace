import records from './records.json' with { type: 'json' };

// Older translation-unit field inventories expose different subsets of sinfo.
export function exposeCheckpointFields(state, memory) {
    for (const name of ['something_worth_saving', 'in_self_recover', 'in_checkpoint']) {
        if (name in state) continue;
        const at = state.address + records.records.sinfo.fields[name].offset;
        Object.defineProperty(state, name, { get: () => memory().getInt32(at, true) });
    }
}
