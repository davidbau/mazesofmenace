import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH, shouldPersistGameFile } from './js/wasm-replay-support.js';
import { captureCommand } from './js/nethack/command-checkpoint.js';
import { CExit } from './js/nethack/functions.js';
import { canonicalRng, decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture, exportLivesnap } from './js/nethack/livesnap-export.js';

import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

const stateKey = 'vfs:/teleport-standalone-state.json';

function drainRngLog(filesystem) {
    const node = filesystem.root.children.get('rng.log');
    if (!node) return;
    const bytes = node.bytes;
    if (bytes.length) node.bytes = bytes.subarray(0, 0);
    // A restored command can leave the descriptor past the end of an empty log.
    for (const stream of filesystem.descriptors.values()) {
        if (stream.node === node) stream.position = 0;
    }
    return bytes;
}

export function importLivesnap(record, config = record?.config, context) {
    const checkpoint = structuredClone(record);
    return openSession(config, context, checkpoint, validateLivesnap(checkpoint, config));
}

export function createSession(config, context) {
    return openSession(config, context);
}

async function openSession(config, { storage } = {}, checkpoint, saved) {
    let launch = await prepareRecorderLaunch(config, phase2RecordingProfile(config), DEFAULT_RECORDING_EPOCH);
    let initialFiles = storage?.getItem(stateKey);
    const historicalCommand = Symbol();
    let rebuildingScope = false;
    const waiting = new Error('Waiting for a key');
    const limit = config.historyLimit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw RangeError('Invalid history limit');
    const history = [];
    // A history point's portable record is immutable. Keep at most 8 Mi UTF-16
    // code units so repeated exports after a level crossing can skip reconstruction.
    const exportedPoints = new Map();
    const exportBudget = 8 * 1024 * 1024;
    let exportSize = 0;
    const conductMarks = new Set(), startupGlyphMemo = {};
    let position = -1, timeline = '', branchStart = null;
    let opened, phase, keys = '', nextKey = 0;
    let closed = false, cancelled = false, files;
    let retry, retryOffset, retryExtensionIndex, lastRead, checkedRead;
    let alteredAllocationLayout = false, rebuildSave = false;
    const retryFromLaunch = {}, reachedRestoredCommand = {};
    const pendingSpaces = [];
    const recentCommands = new Map(), spacedCommands = new Map();
    let commandsSinceCapture = 0;
    // Before the first command the player may still select a module.
    const usesExtensions = () => opened.program.environment.extensions.installed
        || (position < 0 && config.jsModules?.length);
    function invalidateRetry() {
        retry = undefined;
        if (opened?.program.environment.luaLookupUndo) opened.program.environment.luaLookupUndo.length = 0;
        recentCommands.clear();
        spacedCommands.clear();
    }
    function rememberCommand(point) {
        if (!point || point.end !== nextKey) return;
        const captured = { restore: retry, extensionIndex };
        recentCommands.set(point, captured);
        if (recentCommands.size > 4) recentCommands.delete(recentCommands.keys().next().value);
        // Counts and prompts change how often we capture. Keep the older
        // checkpoints spread across the retained moves regardless of that rate.
        const cutoff = history[position - Math.ceil(limit / 3)];
        for (const prior of spacedCommands.keys())
            if (!cutoff || prior.end > cutoff.end) return;
        spacedCommands.set(point, captured);
        if (spacedCommands.size > 4) spacedCommands.delete(spacedCommands.keys().next().value);
    }
    let pendingPhase, insideEditor = false, allowPreview = true;
    function discardPending() {
        keys = keys.slice(0, keys.length - pendingSpaces.length);
        pendingSpaces.length = 0;
        opened = phase = undefined;
    }
    function canCaptureCommand() {
        return !config.jsModules?.length || !!opened.program.environment.extensions.captureCommand;
    }

    // Native callers are synchronous. Restart only after an asynchronous module
    // load or hook completes, then replay its recorded engine calls in order.
    class ExtensionWait {
        constructor(ready) {
            this.ready = ready.catch(error => {
                if (error instanceof ExtensionWait) return error.ready;
                throw error;
            });
        }
    }
    let extensionCalls = [], redoCalls, redoScope;
    let moduleScope = {}, knownSelection, preparedModules, pendingModuleRestore, extensionIndex = 0;
    const kinds = ['monster','object','artifact'];
    const identities = saved?.global.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    let savedTableSizes;
    if (saved?.enabledModules.length && kinds.every(kind => Array.isArray(identities?.[kind + 'Types'])))
        savedTableSizes = Object.fromEntries(kinds.map(kind => [kind, identities[kind + 'Types'].length]));
    function suspend(promise) {
        throw new ExtensionWait(promise);
    }

    function attachExtensions(env) {
        const catalogue = env.extensions = createExtensionCatalogue(config.jsModules);
        env.prepareExtensions = () => {
            if (catalogue.installed) return;
            const selected = catalogue.enabledConfig();
            if (!selected.length) return;
            if (!preparedModules) {
                knownSelection = { prefix: keys.slice(0, nextKey), selected };
                const importing = savedTableSizes ? opened : undefined;
                suspend(buildExtensionImports(selected).then(modules => {
                    preparedModules = modules;
                    if (!closed) pendingModuleRestore = importing;
                }));
            }
            const selection = selected.map(module => module.id).join(' ');
            if (moduleScope.selection !== selection) moduleScope = {selection, entries:[]};
            moduleScope.namespaces = preparedModules;
            catalogue.install(preparedModules, env, moduleScope);
            preparedModules = undefined;
        };
        env.isExtensionSuspension = error => error === waiting || error instanceof ExtensionWait;
        env.runExtensionBoundary = (key, execute, replay) => {
            const index = extensionIndex++;
            let entry = extensionCalls[index];
            if (!entry || entry.key !== key || entry.offset !== nextKey) {
                extensionCalls.length = index;
                entry = {key, offset: nextKey};
                extensionCalls.push(entry);
            }
            // A branch abandoned callbacks which may have changed ordinary JS
            // closures. Rebuild that scope by playing the accepted prefix once.
            if ((moduleScope.entries[index] || Object.hasOwn(entry,'value')) && moduleScope.entries[index] !== entry) {
                rebuildingScope = true;
                moduleScope = {};
                extensionCalls = [];
                invalidateRetry();
                suspend(Promise.resolve());
            }
            moduleScope.entries[index] = entry;
            if (Object.hasOwn(entry, 'value')) {
                return replay(structuredClone(entry.value));
            }
            // Reserve the parent slot first. A native effect can call another
            // listener and suspend before this listener has completed.
            suspend(Promise.resolve(execute(entry)).then(value => { entry.value = structuredClone(value); }));
        };
    }

    // A previously entered redo has the same editor frames at the same history
    // point. Keep the current runtime parked until the input follows or leaves it.
    let redoEditor, editorFrames, parked = false;

    function restore(positionToShow) {
        position = positionToShow;
        const point = history[position];
        if (redoCalls) {
            if (moduleScope !== redoScope) {
                // A provisional command rebuilt its own callbacks. Recover the
                // original closures with their journal and native state.
                invalidateRetry();
                opened = undefined;
                moduleScope = redoScope;
            }
            extensionCalls = redoCalls;
            redoCalls = redoScope = undefined;
        }
        keys = timeline.slice(0, point.end);
        branchStart = null;
        retry = checkedRead = undefined;
        let restored;
        const candidates = new Map([...spacedCommands,...recentCommands]);
        for (const [prior,captured] of candidates) {
            if (prior.end > point.end && !captured.restore.keepForRedo()) {
                recentCommands.delete(prior);
                spacedCommands.delete(prior);
            }
        }
        for (const [prior,restoreCommand] of [...candidates].sort(([a],[b]) => b.end-a.end)) {
            if (opened && prior.end <= point.end && restoreCommand.restore()) {
                extensionIndex = restoreCommand.extensionIndex;
                nextKey = prior.end;
                opened.program.terminal.frames.splice(0, opened.program.terminal.frames.length, prior.frame);
                const env = opened.program.environment;
                env.resumeMoreInput = env.resumeCountInput = env.resumeLineInput = env.resumePositionInput = undefined;
                files = prior.files;
                checkedRead = { command: true, frame: point.frame, rng: point.rng, park: prior.end < point.end };
                restored = true;
                break;
            }
        }
        parked = !restored && !!opened && redoEditor?.point === point;
        if (!restored && !parked) opened = undefined;
        editorFrames = !restored && position < history.length - 1 ? [] : undefined;
        phase = 'command';
        return { phase, turn: point.turn, screen: decodeFrame(point.frame), rng: [], animationFrames: [] };
    }

    const navigation = {};
    function onHistoryCommand(action, count = 1) {
        if (position < 0 || nextKey !== keys.length) return;
        if (action === 'cancel') {
            cancelled = true;
            return;
        }
        navigation.delta = history[position].options.enabled ? (action === 'undo' ? -count : count) : 0;
        if (editorFrames && action === 'redo') {
            const point = history[position], text = keys.slice(point.end);
            if (/^#redo(?: +[0-9]+)?[\n\r]$/i.test(text) && editorFrames.length === text.length - 1)
                redoEditor = {point, text, frames: editorFrames, delta: navigation.delta};
        }
        throw navigation;
    }

    function controlUndo(key) {
        if (position < 0) return 0;
        const point = history[position];
        const { enabled, numberPad, swapYZ } = point.options;
        if (!enabled || key !== (swapYZ ? '\x19' : '\x1a')) return 0;
        if (phase === 'command') return 1;
        if (!opened?.program.environment.resumeCountInput) return 0;
        const prefix = keys.slice(point.end);
        if (numberPad && prefix === 'n') return 1;
        const match = (numberPad ? /^n([0-9]+)$/ : /^([0-9]+)$/).exec(prefix);
        return match ? Number(match[1]) : 0;
    }

    function matchesBoundary(target, isCommand, frame, rng) {
        return target.command === isCommand && frame.screen === target.frame.screen
            && frame.cursor.every((v, i) => v === target.frame.cursor[i]) && rng === target.rng;
    }

    function runHistoricalCommands(run) {
        for (;;) {
            try { return run(); }
            catch (error) {
                if (error !== historicalCommand) throw error;
                // The input read has unwound. A listener in this command can
                // now suspend and rewind without repeating the earlier moves.
                retry = captureCommand(opened.program);
                alteredAllocationLayout = true;
                retryOffset = nextKey;
                retryExtensionIndex = extensionIndex;
                run = resumeNativeCommand;
            }
        }
    }

    function resumeCommand() { return runHistoricalCommands(resumeNativeCommand); }
    function resumeNativeCommand() {
        // The suspended input read has already flushed the visible map.
        opened.program.environment.resumingInputRead = true;
        return opened.program.resumeCommand();
    }

    function readKey(isCommand) {
        const env = opened.program.environment;
        if (rebuildingScope && isCommand && nextKey < keys.length && env.lastScopeCheckpoint !== nextKey) {
            env.lastScopeCheckpoint = nextKey;
            throw historicalCommand;
        }
        if (nextKey === keys.length) rebuildingScope = false;
        opened.program.environment.resumingInputRead = false;
        opened.program.environment.startupGlyphMemo = undefined;
        if (checkedRead && nextKey === keys.length - 1) {
            const frame = opened.program.terminal.frames.at(-1);
            const matches = matchesBoundary(checkedRead, isCommand, frame, opened.program.environment.state('rnd').rng_call_count);
            const { park, optional } = checkedRead;
            checkedRead = undefined;
            if (!matches && !optional) throw retryFromLaunch;
            if (matches && park) {
                drainRngLog(opened.program.environment.filesystem);
                throw reachedRestoredCommand;
            }
        }
        if (nextKey === keys.length && !isCommand && !usesExtensions() && !insideEditor
            && allowPreview && (!retry || opened.program.environment.filePagerDepth)
            && opened.program.environment.waitingForSpace && !rebuildSave && pendingSpaces.length < 8) {
            phase = 'prompt';
            if (storage && files === undefined) files = JSON.stringify(opened.program.environment.captureFiles(opened.baseline));
            const env = opened.program.environment, wait = env.waitingForSpace;
            if (wait.page) env.pendingTextPage = wait.page;
            pendingSpaces.push({ observation: observationAtBoundary(true), files, wait });
            phase = 'terminal';
            keys += ' ';
        }
        if (nextKey === keys.length) {
            lastRead = { command: isCommand, frame: opened.program.terminal.frames.at(-1),
                rng: opened.program.environment.state('rnd').rng_call_count };
            phase = isCommand ? 'command' : 'prompt';
            throw waiting;
        }
        // Only draws made after the accepted key belong to its observation.
        drainRngLog(opened.program.environment.filesystem);
        // A provisional branch supersedes marks from the abandoned future.
        const newBranch = branchStart !== null && nextKey >= branchStart;
        if (newBranch ? nextKey === branchStart : conductMarks.has(nextKey)) opened.program.environment.undoConduct++;
        opened.program.terminal.frames.length = 0;
        return recorderKey(keys.charCodeAt(nextKey++));
    }

    function enterCheckpoint(resumeModuleLoad = false) {
        restoreLivesnap(opened.program, saved, checkpoint, resumeModuleLoad);
        if (saved.enabledModules.length) opened.program.environment.restoreReflections();
        if (!keys.length) {
            phase = 'command';
            throw waiting;
        }
        return resumeCommand();
    }

    function restart() { return runHistoricalCommands(restartNative); }
    function restartNative() {
        // Reconstruct native state and open files from the original storage image.
        opened = retry = checkedRead = undefined;
        invalidateRetry();
        const point = history[position];
        if (editorFrames && point?.end === keys.length - 1)
            checkedRead = { command: true, frame: point.frame, rng: point.rng, park: true, optional: true };
        nextKey = 0;
        alteredAllocationLayout = rebuildSave = false;
        // The same startup inputs select the same modules and native table sizes.
        if (!preparedModules && knownSelection && keys.startsWith(knownSelection.prefix)) {
            if (moduleScope.selection === knownSelection.selected.map(module => module.id).join(' '))
                preparedModules = moduleScope.namespaces;
            else suspend(buildExtensionImports(knownSelection.selected).then(modules => { preparedModules = modules; }));
        }
        const typeCounts = { monster: 0, object: 0, artifact: 0 };
        for (const module of preparedModules?.values() ?? []) {
            for (const kind of kinds)
                typeCounts[kind] += module.content?.[kind + 's']?.length ?? 0;
        }
        if (pendingModuleRestore) {
            const candidate = pendingModuleRestore;
            pendingModuleRestore = undefined;
            if (kinds.every(kind => typeCounts[kind] === savedTableSizes[kind])) {
                opened = candidate;
                return enterCheckpoint(true);
            }
        }
        const reserve = !preparedModules && savedTableSizes;
        try {
            opened = launch(readKey, initialFiles, false, reserve || typeCounts);
        } catch (error) {
            // If the saved reservation fails, obtain sizes from the actual
            // module declarations through the normal two-launch restore.
            if (!reserve) throw error;
            savedTableSizes = undefined;
            opened = launch(readKey, initialFiles, false, typeCounts);
        }
        const env = opened.program.environment;
        if (!checkpoint) env.startupGlyphMemo = startupGlyphMemo;
        extensionIndex = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        env.replayingPastFrame = () => nextKey < keys.length && !(checkedRead && nextKey === keys.length - 1);
        env.positionInputOffset = () => nextKey;
        env.onHistoryCommand = onHistoryCommand;
        files = undefined;
        env.memory.invalidateCommandRetry = env.invalidateCommandRetry = invalidateRetry;
        env.filesystem.onChange = path => {
            if (path !== '/rng.log') invalidateRetry();
            // Binary saves can contain original allocation addresses.
            if (alteredAllocationLayout && /^\/nethack\/(?:save(?:\/|$)|bon[^/]*$)/.test(path)) rebuildSave = true;
            if (path === '/nethack' || (path.startsWith('/nethack/') && shouldPersistGameFile(path)))
                files = undefined;
        };
        if (checkpoint) return enterCheckpoint();
        return opened.program.run(['-u', opened.name], { programName: 'nethack' });
    }

    function rewindCommand() {
        if (!opened || !retry?.()) return false;
        nextKey = retryOffset;
        extensionIndex = retryExtensionIndex;
        const env = opened.program.environment;
        env.resumeMoreInput = env.resumeCountInput = env.resumeLineInput = env.resumePositionInput = undefined;
        return true;
    }

    function advance(resumingHook = false) {
        const previousPhase = phase;
        cancelled = false;
        phase = 'terminal';
        try {
            let status;
            if (resumingHook || (previousPhase === 'command' && opened)) {
                const point = history[position];
                const beginsCount = point?.options.enabled && nextKey === point.end && keys.length === nextKey + 1
                    && (point.options.numberPad ? keys[nextKey] === 'n' : /^[0-9]$/.test(keys[nextKey]));
                if (!resumingHook && canCaptureCommand()
                    && (!retry || usesExtensions() || ++commandsSinceCapture >= 4 || beginsCount)) {
                    commandsSinceCapture = 0;
                    retry = captureCommand(opened.program);
                    alteredAllocationLayout = true;
                    retryOffset = nextKey;
                    retryExtensionIndex = extensionIndex;
                    rememberCommand(history[position]);
                }
                status = resumeCommand();
            } else {
                // A completed editor still needs to return to its original caller.
                // A waiting editor throws at its next read and preserves the loop.
                const env = opened?.program.environment;
                insideEditor = true;
                try {
                    if (env?.resumeCountInput && /^[0-9]$/.test(keys.at(-1))) env.resumeCountInput();
                    else if (env?.resumeMoreInput) env.resumeMoreInput();
                    else if (env?.resumeLineInput) env.resumeLineInput();
                    else if (env?.resumePositionInput) env.resumePositionInput(keys.at(-1));
                } finally { insideEditor = false; }
                if (rewindCommand()) {
                    checkedRead = lastRead;
                    status = resumeCommand();
                } else status = restart();
            }
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            if (error === reachedRestoredCommand) {
                // The restored boundary now has an unwound command stack.
                // Capture it before the next key can enter a prompt or hook.
                retry = undefined;
                phase = 'command';
                return advance();
            }
            if (error === retryFromLaunch) {
                discardPending();
                return advance();
            }
            if (error instanceof ExtensionWait) return error.ready.then(() => {
                if (rewindCommand()) return advance(true);
                opened = phase = undefined;
                return advance();
            }, error => {
                if (error !== waiting) throw error;
                return observationAtBoundary();
            });
            if (error === navigation)
                return restore(Math.max(0, Math.min(history.length - 1, position + navigation.delta)));
            if (error !== waiting && !(error instanceof CExit && error.status === 0)) {
                if (!pendingSpaces.length) throw error;
                // A failure past the accepted input belongs to that future step.
                discardPending();
                allowPreview = false;
                return advance();
            }
        }
        return observationAtBoundary();
    }

    function observationAtBoundary(preview = false) {
        if (rebuildSave) {
            discardPending();
            return advance();
        }
        if (!preview && pendingSpaces.length) {
            pendingPhase = phase;
            phase = 'prompt';
            return pendingSpaces[0].observation;
        }
        if (cancelled && branchStart !== null) return restore(position);
        const { program } = opened;
        const { filesystem, ctypes } = program.environment;
        const bytes = drainRngLog(filesystem) ?? new Uint8Array();
        const frames = program.terminal.frames;
        const frame = frames.findLast(frame => !frame.animation);
        const screen = decodeFrame(frame);
        const turn = Number(ctypes.getField('struct instance_globals_saved_m',
            program.environment.requireGlobal('svm'), 'moves', 'long'));
        if (editorFrames) {
            const point = history[position], length = keys.length - point.end;
            if (phase === 'prompt' && !preview && length === editorFrames.length + 1 && length <= 20
                && keys[point.end] === '#' && turn === point.turn && !bytes.length
                && !frames.some(entry => entry.animation)
                && (!storage || (files ??= JSON.stringify(program.environment.captureFiles(opened.baseline))) === point.files))
                editorFrames.push(frame);
            else editorFrames = undefined;
        }
        if (phase === 'command') {
            if (branchStart !== null) {
                for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
                conductMarks.add(branchStart);
                for (const cache of [recentCommands, spacedCommands])
                    for (const prior of cache.keys()) if (prior.end > branchStart) cache.delete(prior);
                history.length = position + 1;
                branchStart = null;
                redoCalls = redoScope = undefined;
            }
            timeline = keys;
            if (storage && files === undefined) files = JSON.stringify(program.environment.captureFiles(opened.baseline));
            const point = { end: keys.length, turn, frame, files, rng: program.environment.state('rnd').rng_call_count, options: program.environment.undoOptions() };
            if (cancelled && position >= 0) history[position] = point;
            else {
                history.push(point);
                if (history.length > limit + 1) history.shift();
                position = history.length - 1;
            }
        }
        return { phase, turn, screen, rng: canonicalRng(new TextDecoder().decode(bytes)),
            animationFrames: frames.filter(frame => frame.animation).map(decodeFrame) };
    }

    const observation = await advance();
    return {
        observation,
        session: {
            step(key) {
                if (closed || phase === 'terminal') throw Error('NetHack session has ended');
                if (typeof key !== 'string' || key.length !== 1) throw TypeError('Expected one key');
                if (pendingSpaces.length) {
                    const head = pendingSpaces[0], offset = keys.length - pendingSpaces.length;
                    if (head.wait.rejects(recorderKey(key.charCodeAt(0)))) {
                        head.wait.ring();
                        keys = keys.slice(0,offset) + key + keys.slice(offset);
                        nextKey++;
                        return {...head.observation,rng:[],animationFrames:[]};
                    }
                    const code = recorderKey(key.charCodeAt(0));
                    // The unobserved cancellation flag belonged to a now-destroyed
                    // read-only window. Preserve the actual tty response and input tape.
                    const closedPage = pendingSpaces.length === 1 && pendingPhase === 'command'
                        && head.wait.page?.destroyed && (code === 10 || code === 27) && head.wait.acknowledge(code);
                    const messageReturn = head.wait.acceptMessageReturn(code);
                    if (closedPage || messageReturn) {
                        keys = keys.slice(0,offset) + key + keys.slice(offset+1);
                    }
                    if (key === ' ' || closedPage || messageReturn) {
                        pendingSpaces.shift();
                        if (pendingSpaces.length) return pendingSpaces[0].observation;
                        phase = pendingPhase;
                        return observationAtBoundary();
                    }
                    discardPending();
                    phase = 'prompt';
                }
                allowPreview = true;
                const undo = controlUndo(key);
                if (undo) return restore(Math.max(0, position - undo));
                if (phase === 'command' && position < history.length - 1) {
                    branchStart = keys.length;
                    if (extensionCalls.length) {
                        redoCalls = extensionCalls;
                        redoScope = moduleScope;
                        extensionCalls = extensionCalls.filter(call => call.offset <= branchStart);
                    }
                }
                keys += key;
                if (parked) {
                    const text = keys.slice(redoEditor.point.end);
                    if (redoEditor.text.startsWith(text)) {
                        if (text === redoEditor.text)
                            return restore(Math.min(history.length - 1, position + redoEditor.delta));
                        phase = 'prompt';
                        return {phase, turn: redoEditor.point.turn,
                            screen: decodeFrame(redoEditor.frames[text.length - 1]), rng: [], animationFrames: []};
                    }
                    parked = false;
                    opened = undefined;
                }
                return advance();
            },
            async exportLivesnap() {
                if (closed || phase !== 'command') throw Error('Livesnap requires a command boundary');
                const point = history[position], token = point.exportToken ??= Symbol();
                const previous = exportedPoints.get(token);
                if (previous) return JSON.parse(previous);
                if (parked) {
                    parked = false;
                    opened = undefined;
                }
                if (opened && nextKey !== keys.length) {
                    // Advance the retained command to the requested history point.
                    const target = checkedRead;
                    checkedRead = lastRead = undefined;
                    const preview = allowPreview;
                    allowPreview = false;
                    try {
                        resumeCommand();
                    } catch (error) {
                        if (error instanceof ExtensionWait) await error.ready;
                        else if (error !== waiting) throw error;
                    } finally { allowPreview = preview; }
                    if (nextKey !== keys.length || !target || !lastRead
                        || !matchesBoundary(target, lastRead.command, lastRead.frame, lastRead.rng)) opened = undefined;
                }
                let replayAgain = false;
                while (!opened || replayAgain) {
                    try {
                        const run = replayAgain ? resumeCommand : restart;
                        replayAgain = false;
                        run();
                    } catch (error) {
                        if (error instanceof ExtensionWait) {
                            await error.ready;
                            replayAgain = rebuildingScope && rewindCommand();
                            if (!replayAgain) opened = undefined;
                        } else if (error !== waiting) throw error;
                    }
                }
                const record = exportLivesnap(opened.program, config, { inputSequence: Number(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + keys.length,
                    screen: decodeFrame(point.frame) });
                const serialized = JSON.stringify(record);
                if (serialized.length <= exportBudget) {
                    for (const [prior, text] of exportedPoints) {
                        if (exportSize + serialized.length <= exportBudget) break;
                        exportedPoints.delete(prior);
                        exportSize -= text.length;
                    }
                    exportedPoints.set(token, serialized);
                    exportSize += serialized.length;
                }
                return record;
            },
            close() {
                if (closed) return;
                if (storage) {
                    const state = pendingSpaces.length ? pendingSpaces[0].files : !parked && opened && nextKey === keys.length ? JSON.stringify(opened.program.environment.captureFiles(opened.baseline))
                        : history[position].files;
                    storage.setItem(stateKey, state);
                }
                closed = true;
                invalidateRetry();
                pendingSpaces.length = 0;
                history.length = 0;
                exportedPoints.clear();
                conductMarks.clear();
                extensionCalls.length = 0;
                redoScope = redoCalls = redoEditor = editorFrames = undefined;
                moduleScope = opened = knownSelection = preparedModules = pendingModuleRestore = launch = initialFiles = storage = files = retry = lastRead = checkedRead = undefined;
                timeline = keys = '';
            }
        }
    };
}
