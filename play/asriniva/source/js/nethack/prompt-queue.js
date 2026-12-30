// Prompts that the game already passed with a predicted key, while the player still has to answer them.
const ESC = 27, ENTER = 10, SPACE = 32;
const MAX_FILE_PAGES = 16, MAX_DISCLOSURES = 24, MAX_PROMPTS = 8;

export class PromptQueue {
    prompts = [];
    #disclosure;
    // The same command can prompt several times, with different dismissal keys.
    #dismissals = {};

    constructor(ring, recalledMessages) {
        // Prompts with yn, ynq and ynaq ring and reprompt on other printable keys. Ctrl-P can change the next read.
        const question = previewKey => ({previewKey, ring,
            rejects: (code, choices) => code > SPACE && code < 127
                && !choices.includes(String.fromCharCode(code).toLowerCase()) && !recalledMessages()});
        // Disclosures often repeat a response. Keep the actual question visible until its key arrives.
        this.#disclosure = question('y');
        this.decline = question('n');
    }

    get previousMessage() { return this.prompts.at(-1)?.wait.message; }

    // Describe the current input read, if its answer is predictable.
    findWait(env, usesExtensions) {
        const {waitingForSpace, promptAnswer:choices} = env;
        if (waitingForSpace || usesExtensions || !choices) return waitingForSpace;
        if (choices !== 'yn') return this.#disclosure;
        return (this.previousMessage || env.globals.program_state.gameover) && this.decline;
    }
    hasRoom(wait) {
        const {prompts} = this, disclosing = [wait, ...prompts.map(p => p.wait)].includes(this.#disclosure);
        return prompts.length < (wait.page?.file ? MAX_FILE_PAGES : disclosing ? MAX_DISCLOSURES : MAX_PROMPTS);
    }
    // A wrong prediction here can rewind to the current command.
    canRewind({wait, group}) { return wait.page || group || wait === this.decline; }

    add(prompt, isInventory, command, usesExtensions) {
        const {wait} = prompt;
        prompt.group = isInventory ? 'inventory' : wait.message ? command + this.prompts.length
            : !usesExtensions && wait.previewKey === '\n' && wait !== this.#disclosure ? 'menu' : null;
        prompt.predicted = this.#dismissals[prompt.group] ?? wait.previewKey;
        this.prompts.push(prompt);
        return prompt.predicted;
    }

    // Learn the reply, then report whether the predicted key already had the same effect.
    accepts({wait, group, predicted, gameover}, next, code, resumesAt, atTravelCursor) {
        const {page} = wait, response = String.fromCharCode(code);
        if (wait === this.#disclosure && 'ynYN \n'.includes(response)) wait.previewKey = response;
        if (group && '\n\x1b '.includes(response))
            this.#dismissals[group] = code === ESC || group === 'inventory' ? response : undefined;
        const usedDefault = predicted === wait.previewKey;
        // The cancellation flag belongs to a now-destroyed read-only window.
        const closedPage = usedDefault && !next && resumesAt === 'command'
            && page?.destroyed && (code === ENTER || code === ESC) && wait.acknowledge(code);
        // The file reader only tests for Escape between pages; the next wait resets morc.
        const turnedPage = usedDefault && code === ENTER && page?.file && page.destroyed === undefined
            && next?.wait.page?.window === page.window;
        const cursorAfterMenu = !next && resumesAt === 'prompt' && atTravelCursor;
        const closedMenu = usedDefault && code === SPACE && (next?.wait.message || cursorAfterMenu
            || (group === 'menu' && gameover && next?.wait.page?.file === false)) && wait.acceptMenuSpace?.(cursorAfterMenu);
        return closedMenu || turnedPage || (usedDefault && wait.acceptMessageReturn?.(code))
            || closedPage || response === predicted;
    }
}
