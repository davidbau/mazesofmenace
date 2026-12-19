import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH, shouldPersistGameFile } from './js/wasm-replay-support.js';
import { captureCommand } from './js/nethack/command-checkpoint.js';
import { CExit } from './js/nethack/functions.js';
import { canonicalRng, decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture, serializeLivesnap } from './js/nethack/livesnap-export.js';
import { captureMapClip, captureUtf8Shadow, messageHistoryWriteSlot } from './js/nethack/livesnap-presentation.js';
import { undoLightState } from './js/nethack/livesnap-queues.js';
import { boundCommand, undoKeyBindings, readWizardOptions } from './js/nethack/livesnap-options.js';
import { snap } from './js/nethack/livesnap-state.js';

import { createCallbackHistory, canReplayEffect } from './js/nethack/extension-callback-history.js';
import { attachExtensionSave } from './js/nethack/extension-save.js';
import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

// initoptions runs before any saved or module types are installed. Only
// pointer-free built-in glyph names survive the runtime that computed them.
const startupGlyphMemo = {};
const stateKey = 'vfs:/teleport-standalone-state.json';
const resumableEndTurnActions = new Set(['stateWrite', 'rn2', 'displayRn2', 'step', 'shove', 'pline', 'reflect', 'unreflect', 'setDescription', 'reveal', 'setStructure']);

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

export async function importLivesnap(record, config = record?.config, context) {
    const [checkpoint, launch] = structuredClone([record, config]);
    return openSession(launch, context, checkpoint, validateLivesnap(checkpoint, launch, {ownedLevels:true}));
}

export function createSession(config, context) {
    return openSession(structuredClone(config), context);
}

// Keep the public methods outside the game scope. A caller can retain
// any of them after close without keeping the game or its history alive.
function sessionHandle(game) {
    return {
        step(key) {
            if (!game) throw Error('NetHack session has ended');
            return game.step(key);
        },
        exportLivesnap() {
            return game ? game.exportLivesnap() : Promise.reject(Error('Livesnap requires a command boundary'));
        },
        close() {
            game?.close();
            game = undefined;
        }
    };
}

async function openSession(config, { storage } = {}, checkpoint, saved) {
    const profile = phase2RecordingProfile(config);
    // Observations use the shadow screen. Raw terminal output need not survive Undo.
    const launch = await prepareRecorderLaunch(config, profile, DEFAULT_RECORDING_EPOCH, {stdout() {}}, true);
    const initialFiles = storage?.getItem(stateKey);
    const historicalCommand = Symbol();
    let rebuildingScope = false;
    const waiting = new Error('Waiting for a key');
    const limit = config.historyLimit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw RangeError('Invalid history limit');
    const history = [];
    // Split the 24 Mi code-unit allowance evenly between serialized exports
    // and portable replay points so either can hold a long multilevel game.
    const exportedPoints = new Map();
    const exportBudget = 12 * 1024 * 1024;
    function forgetPoint(point) {
        point.editor = undefined;
        exportedPoints.delete(point);
    }
    const conductMarks = new Set();
    let position = -1, timeline = '', branchStart = null;
    let opened, phase, keys = '', nextKey = 0;
    let closed = false, cancelled = false, files;
    // Both the selected history point and the live game can change on navigation.
    const activeEnv = () => opened?.program.environment;
    const current = () => history[position];
    const atTip = () => position === history.length - 1;
    const snapshotFiles = () => JSON.stringify(activeEnv().captureFiles(opened.baseline));
    let retry, retryOffset, retryExtensionIndex, lastRead, checkedRead;
    let alteredAllocationLayout = false, rebuildSave = false;
    const retryFromLaunch = {}, reachedRestoredCommand = {};
    const pendingSpaces = [];
    // Disclosures often repeat a response. Keep the actual question visible until its key arrives.
    // Prompts with yn, ynq and ynaq ring and reprompt on other printable keys. Ctrl-P can change the next read.
    const answer = previewKey => ({previewKey,
        rejects: (code, choices) => code > 32 && code < 127 && !choices.includes(String.fromCharCode(code).toLowerCase())
            && !keys.includes('\x10', current()?.end),
        ring: () => activeEnv().invoke('tty_nhbell')
    });
    const disclosureAnswer = answer('y'), decline = answer('n');
    const dismissals = {};
    let checkpoints = new Map();
    let alternateRuntime;
    // Before the first command the player may still select a module.
    const usesExtensions = () => activeEnv().extensions.installed
        || (position < 0 && config.jsModules?.length);
    // Track only resizable buffers. Retaining the owning games would also pin their JS state.
    const heaps = new Set();
    const bufferOf = game => game?.program.environment.memory.buffer;
    function discardRuntime() {
        for (const heap of heaps) {
            if (heap === bufferOf(alternateRuntime?.opened) || heap === bufferOf(redoRuntime?.opened)
                || heap === bufferOf(pendingModuleRestore)) continue;
            heap.resize(0);
            heaps.delete(heap);
            if (heap === bufferOf(opened)) activeEnv().memory.commandPages = undefined;
        }
        opened = undefined;
    }
    function invalidateRetry() {
        retry = undefined;
        if (opened) activeEnv().luaLookupUndo = undefined;
        checkpoints.clear();
    }
    function rememberCommand(point, restore = captureCommand(opened.program)) {
        retry = restore;
        alteredAllocationLayout = true;
        retryOffset = nextKey;
        retryExtensionIndex = extensionIndex;
        if (point?.end === nextKey) checkpoints.set(point, {restore, extensionIndex});
    }
    class DeferredCallback {}
    let pendingPhase, discardedPrompt, insideEditor = false, allowPreview = true;
    function discardPending() {
        pendingPhase = alternateRuntime = undefined;
        keys = keys.slice(0, keys.length - pendingSpaces.length);
        pendingSpaces.length = 0;
        opened = phase = undefined;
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
    let extensionCalls = [], redoCalls, redoScope, redoRuntime;
    let moduleScope = {}, knownSelection, preparedModules, pendingModuleRestore, extensionIndex = 0;
    const callbackHistory = createCallbackHistory();
    function lastCall(index = extensionIndex) { return extensionCalls[index - 1]; }
    const kinds = ['monster','object','artifact'];
    const identities = saved?.global.extensions?.[snap.modules];
    let savedTableSizes;
    if (saved?.enabledModules.length && kinds.every(kind => Array.isArray(identities?.[kind + 'Types'])))
        savedTableSizes = Object.fromEntries(kinds.map(kind => [kind, identities[kind + 'Types'].length]));
    function suspend(promise, canFinishTurn, canResumeArrival, boundary) {
        const wait = new ExtensionWait(promise);
        wait.boundary = boundary;
        wait.canFinishTurn = canFinishTurn;
        wait.canResumeArrival = canResumeArrival;
        throw wait;
    }

    function attachExtensions(env) {
        const catalogue = env.extensions = createExtensionCatalogue(config.jsModules);
        attachExtensionSave(env, () => {
            // The final save needs the original allocation layout. Replay before serializing it.
            if (rebuildSave) throw retryFromLaunch;
        });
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
            if (moduleScope.selection !== selection) moduleScope = {selection, entries:[], history:callbackHistory};
            moduleScope.namespaces = preparedModules;
            catalogue.install(preparedModules, env, moduleScope);
            preparedModules = undefined;
        };
        env.isExtensionSuspension = error => error === waiting || error instanceof ExtensionWait;
        env.runExtensionBoundary = (key, execute, replay) => {
            if (pendingSpaces.length) {
                const paused = new DeferredCallback();
                if (key === 'event:end_turn' && pendingSpaces[0].kind === 'inventory') paused.deferEndTurn = true;
                if (key === 'event:level_travel' && branchStart === null && !extensionCalls[extensionIndex] && !moduleScope.entries[extensionIndex]) {
                    paused.canResumeArrival = true;
                    paused.invoke = () => env.runExtensionBoundary(key, execute, replay);
                }
                throw paused;
            }
            const index = extensionIndex++;
            let entry = extensionCalls[index];
            const first = !entry || entry.key !== key || entry.offset !== nextKey;
            if (first) {
                extensionCalls.length = index;
                // Capture the next departure before a restart has to repeat this level builder.
                if (key.startsWith('level:')) nextDeparture = 0;
                entry = {key, offset: nextKey};
                // A later callback cannot reconstruct a missing earlier one.
                if (index && !lastCall(index)?.callback) entry.callback = false;
                else callbackHistory.resumeBudget(lastCall(index));
                extensionCalls.push(entry);
            }
            // The abandoned future may have changed private JS variables.
            // Reconstruct them from the inputs to each accepted callback.
            if ((moduleScope.entries[index] || Object.hasOwn(entry,'value')) && moduleScope.entries[index] !== entry) {
                function restartScope() {
                    if (!redoScope && alternateRuntime?.scope) alternateRuntime = undefined;
                    if (moduleScope === redoScope && checkpoints.size) {
                        // This input may still cancel or redo. Keep the original
                        // runtime and its checkpoints together until it commits.
                        redoRuntime = { opened, checkpoints };
                        opened = undefined;
                        checkpoints = new Map();
                    }
                    rebuildingScope = true;
                    moduleScope = {};
                    extensionCalls = [];
                    invalidateRetry();
                }
                // A shared runtime can rewind the pending command on the same
                // native checkpoint after its callback table has been replaced.
                const prefix = extensionCalls.slice(0, index);
                // At the tip a no-op history command can also leave private module state ahead of the game.
                if ((moduleScope === redoScope || (first && !redoScope && position >= 0 && atTip()))
                    && !moduleScope.dynamicRegistration && retry && activeEnv() === env
                    && retryOffset === current().end && knownSelection && prefix.length === index
                    && prefix.every((call, i) => call === moduleScope.entries[i] && call.callback
                        && call.value && (call.key.startsWith('level:') || call.value.ops.every(canReplayEffect)))) {
                    const original = moduleScope;
                    suspend(buildExtensionImports(knownSelection.selected).then(namespaces =>
                        catalogue.reconstruct(original, namespaces, prefix, identities ?? env.savedExtensionState)).then(fresh => {
                        if (redoScope) redoRuntime = { shared: catalogue, opened };
                        // Reconstruction verified this callback prefix and shared the checkpoint's state maps.
                        if (!redoScope && alternateRuntime?.scope) {
                            const count = alternateRuntime.extensionIndex;
                            if (alternateRuntime.scope === original && count <= index && alternateRuntime.last === prefix[count - 1]) {
                                alternateRuntime.scope = fresh;
                                alternateRuntime.navigationOnly = true;
                            } else alternateRuntime = undefined;
                        }
                        moduleScope = fresh;
                    }, restartScope));
                }
                restartScope();
                suspend(Promise.resolve());
            }
            moduleScope.entries[index] = entry;
            if (Object.hasOwn(entry, 'value')) {
                // State writes install private JSON values. The module only receives copies on read.
                const stateOnly = key.startsWith('event:') && entry.value.ops.every(op => op.name === 'stateWrite');
                return replay(stateOnly ? entry.value : structuredClone(entry.value));
            }
            // Reserve the parent slot first. A native effect can call another
            // listener and suspend before this listener has completed.
            // A flat listener that completed in this native game already applied
            // these effects. A resumed prompt or nested listener requires replay.
            const canResume = allowed => () => first && activeEnv() === env
                && extensionIndex === index + 1 && entry.value?.ops.every(op => !op.failed && allowed(op.name));
            suspend(Promise.resolve(execute(entry, callbackHistory)).then(value => { entry.value = structuredClone(value); }),
                key === 'event:end_turn' && canResume(name => resumableEndTurnActions.has(name)),
                key === 'event:level_travel' && canResume(name => name === 'stateWrite'), key);
        };
    }

    // A repeated history command has the same editor frames at the same history
    // point. Keep the current runtime parked until the input follows or leaves it.
    let editorFrames, parked = false;
    let replayPoints = [], nextDeparture = 0, nextPeriodic;
    // Charge a shared config or level document once, including after a checkpoint is evicted.
    const privateLevelSchemas = new WeakMap();
    function retainedSize(points) {
        let size = 0;
        const seen = new Set();
        for (const point of points) {
            size += point.size;
            for (const part of point.shared.values()) {
                if (seen.has(part)) size -= part.json.length;
                else seen.add(part);
            }
        }
        return size;
    }
    // Module selection is final by the first command. Departures replace inactive levels.
    const documents = new WeakMap();
    function capturePoint(point) {
        const previous = [replayPoints[0], [...exportedPoints.values()].at(-1)];
        const shared = new Map();
        let size = 0;
        function share(id, source) {
            const key = id === 'config' ? config : source;
            let doc = documents.get(key);
            if (!doc) {
                const json = JSON.stringify(source);
                // A relaunched game can have equivalent levels with new identities.
                doc = previous.map(p => p?.shared.get(id)).find(d => d?.json === json) ?? {json};
                documents.set(key,doc);
            }
            shared.set(id,doc);
            size += doc.json.length - 4; // null placeholder
            return null;
        }
        const text = serializeLivesnap(opened.program, config, {share, screen:decodeFrame(point.frame),
            inputSequence:BigInt(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + BigInt(point.end)});
        return {text,shared,size:size+text.length};
    }
    function readPoint({text, shared}, portable) {
        const save = JSON.parse(text);
        for (const [id,doc] of shared) {
            if (portable && id !== 'config' && doc.json.includes('\uFFFD')) throw Error('Ambiguous native level text');
            const value = portable ? doc.value ??= JSON.parse(doc.json) : JSON.parse(doc.json);
            if (id === 'config') save.config = value;
            else save.game.parts[id] = value;
        }
        return save;
    }
    function rememberReplayPoint({leaving, key, exporting} = {}) {
        const tip = current();
        const interval = 128, store = moduleScope.installed;
        // Both a rewound leave hook and a verified replay can stop at the fork.
        const fork = branchStart === nextKey;
        // Only a periodic check at the command prompt supplies the next key.
        if (exporting) {
            if (!atTip() && nextKey >= replayPoints.at(-1)?.tip.end && !(knownSelection && !position)) return;
            if ((!nextKey && !replayPoints.length) || !matchesBoundary(tip, lastRead)) return;
        } else {
            if (!nextKey || (!fork && !atTip())) return;
            if (fork && !leaving) {
                // Repeated trips from here would otherwise replay the same long prefix.
                if (nextKey - (replayPointForInput()?.tip.end ?? 0) < 64) return;
            } else if (leaving ? nextKey < nextDeparture : phase !== 'command' || nextKey !== keys.length) return;
        }
        if (!opened || rebuildingScope || rebuildSave
            || parked || (!fork && branchStart !== null) || nextKey !== tip?.end) return;
        const env = activeEnv();
        if (knownSelection) {
            if (!store || (key && nextKey < (nextPeriodic ?? interval))) return;
        } else {
            if (!tip.options.enabled) return;
            const levels = env.livesnapLevels.size;
            // One shared config plus one document per inactive level.
            const prior = replayPoints[0]?.shared.size;
            const gap = nextKey + interval - (nextPeriodic ?? (levels >= 8 ? 0 : interval));
            // Shorten the interval after rapid level changes.
            if (key && gap < (prior && levels >= prior + 3 ? 24 : interval)) {
                if (gap < (levels ? 24 : interval / 2) && levels <= (prior ?? 0) + 1) return;
                const name = boundCommand(env, recorderKey(key.charCodeAt(0)));
                if (!['up','down','wizlevelport'].includes(name) && !(name === '#' && !levels && nextPeriodic)) return;
            }
        }
        if (!exporting) {
            // After a branch, keep departure checkpoints closer for short module histories.
            nextDeparture = nextKey + (conductMarks.size ? Math.min(32, limit) : 32);
            nextPeriodic = nextKey + interval;
            // A public export can already have retained this pre-departure boundary.
            if (replayPoints.some(point => point.tip === tip
                && point.extensionIndex === extensionIndex && point.last === lastCall())) return;
        }
        // Level-file writes invalidate heap checkpoints. Keep recent portable
        // checkpoints in descending input order within the shared size budget.
        try {
            // Portable saves omit host files. Keep the persistent game files alongside the record.
            if (env.changedExternalFile) return;
            const optionsFile = env.changedOptionsFile ? env.filesystem.snapshotFile(env.changedOptionsFile) : undefined;
            const disk = tip.files ?? snapshotFiles();
            // The public copy was parsed from this private, immutable boundary.
            const snapshot = exporting ?? exportedPoints.get(tip) ?? capturePoint(tip);
            const utf8Shadow = captureUtf8Shadow(env);
            const keyBindings = undoKeyBindings(env), lightState = undoLightState(env);
            // Each tracked binding retains a key, two command addresses, its layout and JS entry storage.
            const bindingSize = keyBindings.bindings.length + 16 + 96 * keyBindings.changes.length;
            const booleanOptions = env.booleanOptionValues(), size = snapshot.size + disk.length + (optionsFile?.byteLength ?? 0) + bindingSize + lightState.byteLength + (utf8Shadow?.byteLength ?? 0) + booleanOptions.length;
            if (size > exportBudget) return;
            if (snapshot.text.includes('\uFFFD')) {
                // Only inactive levels and config are shared. Strip the byte-preserving
                // history, its staged copy and module-owned text from this temporary parse.
                const {game} = readPoint(snapshot, true);
                const {global, presentation} = game.parts;
                delete global.history;
                delete global.extensions?.[snap.modules]?.moduleState;
                delete presentation?.messageWindow?.stagedMessages;
                if (JSON.stringify(game).includes('\uFFFD')) return;
            }
            // Keep private saves serialized until a rewind actually uses them.
            const extras = {messageWriteSlot:messageHistoryWriteSlot(env), utf8Shadow, mapClip:captureMapClip(env),
                implicitThreeLineClip:!!env.implicitThreeLineClip, wizardFlags:readWizardOptions(env)};
            // Public saves canonicalize this host marker even if the module changed it.
            const markers = (knownSelection?.selected ?? []).map(({id}) => [id, structuredClone(store.readState(id, '__host_enabled'))]);
            const {opt_need_redraw, opt_need_glyph_reset} = env.globals.go;
            const point = {...snapshot, extras, size, disk, optionsFile, tip,
                pendingVisuals:{opt_need_redraw, opt_need_glyph_reset},
                markers,
                keyBindings, lightState, booleanOptions,
                reflections:env.captureReflections?.(), extensionIndex, last:lastCall()};
            // A verified fork may still cancel or Redo. Keep both sides until the branch commits.
            const retained = [point, ...replayPoints.filter(p => p.tip.end !== nextKey)]
                .sort((a, b) => b.tip.end - a.tip.end);
            // Space captures across history, including exports at the tip. Favor a requested rewind.
            while (retained.length > 7 || retainedSize(retained) > exportBudget) {
                let drop = retained.length - 1;
                if ((!exporting || atTip()) && drop > 1 && retained[drop - 1].tip.end > history[0].end) {
                    const gaps = retained.slice(2).map((p,i) => retained[i].tip.end - p.tip.end);
                    drop = gaps.lastIndexOf(Math.min(...gaps)) + 1;
                }
                retained.splice(drop, 1);
            }
            replayPoints = retained;
            if (retained.includes(point)) {
                exportedPoints.delete(tip);
                return true;
            }
        } catch {
            // Optional capture must leave a playable command eligible for ordinary replay.
        }
    }
    function nearest(end, commands = checkpoints) {
        let point;
        for (const candidate of commands.keys())
            if (candidate.end <= end && (!point || candidate.end > point.end)) point = candidate;
        return point;
    }
    // A level-file write can invalidate every checkpoint in the active game.
    // Keep one other runtime with its own files, Lua state and module host bindings.
    function retainRuntime(end) {
        const point = opened && nearest(end);
        if (!point) return;
        const command = checkpoints.get(point), {extensionIndex} = command;
        // A second rewind can land just before the editor used to Redo.
        const previous = nearest(point.end - 1);
        const commands = new Map([[point, command]]);
        if (previous) commands.set(previous, checkpoints.get(previous));
        return {opened, point, commands, ...knownSelection && {extensionIndex, scope:moduleScope,
            hosts:moduleScope.hosts, recordStateWrite:moduleScope.recordStateWrite, last:lastCall(extensionIndex)}};
    }

    function restoredObservation({turn, frame}, promptFrame) {
        return { phase: promptFrame ? 'prompt' : 'command', turn, screen: decodeFrame(promptFrame ?? frame), rng: [], animationFrames: [] };
    }

    const levelTravel = call => call.key === 'event:level_travel';
    function longReplay(start, end, calls) {
        return end - start >= 128 || calls?.findLast(levelTravel)?.offset > start;
    }

    function commandCheck({frame, rng, end}, prior, checkpoint) {
        return {command:true, frame, rng, offset:end, prior, checkpoint, optional:!prior, park:!prior || prior.end < end};
    }

    function restore(delta = 0) {
        const origin = current();
        position = Math.max(0, Math.min(history.length - 1, position + delta));
        const point = current();
        if (redoCalls) {
            if (moduleScope !== redoScope) {
                // A provisional command rebuilt its own callbacks. Recover the
                // original closures with their journal and native state.
                if (redoRuntime?.shared && opened === redoRuntime.opened) {
                    redoRuntime.shared.useScope(redoScope);
                } else {
                    invalidateRetry();
                    opened = redoRuntime?.shared ? undefined : redoRuntime?.opened;
                    if (opened) {
                        checkpoints = redoRuntime.checkpoints;
                        alteredAllocationLayout = true;
                    }
                }
                moduleScope = redoScope;
            }
            extensionCalls = redoCalls;
            redoRuntime = redoCalls = redoScope = undefined;
        }
        // The navigation command may have called a module after the last retained move.
        while (extensionCalls.at(-1)?.offset > timeline.length)
            extensionCalls.pop();
        keys = timeline.slice(0, point.end);
        branchStart = null;
        const reusable = !rebuildSave && !rebuildingScope && !moduleScope.dynamicRegistration;
        const keepTip = reusable && knownSelection && origin === history.at(-1)
            && retry && retryOffset === origin.end && retryExtensionIndex === extensionCalls.length;
        retry = checkedRead = undefined;
        const alternate = alternateRuntime;
        const resumeModule = reusable && alternate?.scope === moduleScope
            && alternate.last === lastCall(alternate.extensionIndex);
        const candidate = alternate && nearest(point.end, alternate.commands);
        const nearer = candidate && (nearest(point.end)?.end ?? -1) < candidate.end;
        const switchRuntime = knownSelection ? resumeModule && (candidate === point
            || (nearer && candidate.end >= (replayPointForInput()?.tip.end ?? 0))) : nearer;
        if (switchRuntime) {
            alternateRuntime = retainRuntime(origin.end);
            if (alternateRuntime && alternate.navigationOnly) alternateRuntime.navigationOnly = true;
            opened = alternate.opened;
            if (resumeModule) {
                // The module's saved API wrappers route through the current native host.
                moduleScope.hosts = alternate.hosts;
                moduleScope.recordStateWrite = alternate.recordStateWrite;
                activeEnv().extensions.useScope(moduleScope);
            }
            checkpoints = alternate.commands;
            alteredAllocationLayout = true;
            rebuildSave = false;
            lastRead = undefined;
        }
        // Future commands share one copy of this runtime's Lua reads for Redo.
        const redo = {};
        for (const [future, command] of checkpoints)
            if (future.end > point.end) command.restore.keepForRedo(redo);
        for (let prior = point; opened && prior; prior = nearest(prior.end - 1)) {
            const checkpoint = checkpoints.get(prior);
            if (!checkpoint?.restore()) continue;
            extensionIndex = checkpoint.extensionIndex;
            nextKey = prior.end;
            opened.program.terminal.frames.splice(0, Infinity, prior.frame);
            files = prior.files;
            checkedRead = commandCheck(point, prior, checkpoint);
            break;
        }
        parked = point.editor;
        if (!checkedRead && (switchRuntime || !parked)) {
            // Keep the native tip when Redo would otherwise have to replay a level crossing.
            const tip = keepTip && checkpoints.get(origin) && longReplay(point.end, origin.end, extensionCalls);
            if (switchRuntime) alternateRuntime = undefined;
            else if (tip || !knownSelection) {
                // Another Base rewind must not evict the exact full-Redo checkpoint.
                if (tip || alternate?.point !== history.at(-1))
                    alternateRuntime = retainRuntime(origin.end) ?? alternate;
                checkpoints = new Map();
            }
            discardRuntime();
        }
        editorFrames = [];
        phase = 'command';
        return restoredObservation(point);
    }

    const navigation = {};
    function onHistoryCommand(action, count = 1) {
        if (position < 0 || nextKey !== keys.length) return;
        if (action === 'cancel') {
            // A repeated # prompt may follow a completed action in this move.
            const G = activeEnv().globals;
            if (G.gc.command_count > G.gm.multi + 1n) return;
            if (branchStart === null) {
                cancelled = true;
                return;
            }
            count = 0; // Cancellation stays at this boundary while Redo is available.
        }
        navigation.delta = current().options.enabled ? (action === 'undo' ? -count : count) : 0;
        if (editorFrames) {
            const text = keys.slice(current().end);
            if (/^(?:(?:undo|redo)(?: +[0-9]+)?[\n\r]|[\n\r\x1b])$/i.test(text.slice(1)))
                rememberEditor(text, navigation.delta);
        }
        throw navigation;
    }

    function rememberEditor(text, delta) {
        if (!editorFrames?.length || editorFrames.length !== text.length - 1) return;
        const point = current();
        // Count shared prompt frames only once, newest sequence first.
        let remaining = 32768;
        const seen = new Set();
        function fits({frames}) {
            for (const frame of frames) if (!seen.has(frame)) {
                seen.add(frame);
                remaining -= frame.screen.length;
            }
            return remaining >= 0;
        }
        const entry = {text, frames:editorFrames, delta};
        if (fits(entry)) point.editor = [entry, ...(point.editor ?? []).filter(e => e.text !== text && fits(e))];
    }

    const startsCount = (point, key) => point.options.numberPad ? key === 'n' : /^[0-9]$/.test(key);
    function controlUndo(key) {
        if (position < 0) return 0;
        const point = current();
        const { enabled, numberPad, swapYZ } = point.options;
        if (!enabled || key !== (swapYZ ? '\x19' : '\x1a')) return 0;
        if (phase === 'command') return 1;
        if (parked ? !parked.some(entry => entry.text.endsWith(key))
            : !activeEnv()?.resumeCountInput) return 0;
        const prefix = keys.slice(point.end);
        if (numberPad && prefix === 'n') return 1;
        const match = (numberPad ? /^n([0-9]+)$/ : /^([0-9]+)$/).exec(prefix);
        return match ? Number(match[1]) : 0;
    }

    function sameFrame(a, b) {
        return a.screen === b.screen && a.cursor.every((v, i) => v === b.cursor[i]);
    }

    // History points are always commands. Prompt reads have an explicit false flag.
    function matchesBoundary(target, read) {
        return read?.frame && (target.command ?? true) === read.command
            && target.rng === read.rng && sameFrame(read.frame, target.frame);
    }

    function runHistoricalCommands(run) {
        for (;;) {
            try { return run(); }
            catch (error) {
                if (error !== historicalCommand) throw error;
                // The input read has unwound. A listener in this command can
                // now suspend and rewind without repeating the earlier moves.
                rememberCommand(rebuildingScope ? undefined : history.find(point => point.end === nextKey));
                run = resumeNativeCommand;
            }
        }
    }

    function resumeCommand() { return runHistoricalCommands(resumeNativeCommand); }
    function resumeNativeCommand() {
        // The suspended input read has already flushed the visible map.
        activeEnv().resumingInputRead = true;
        return opened.program.resumeCommand();
    }

    function previewInput(env,boundary) {
        const base = !usesExtensions(), choices = env.promptAnswer, previous = pendingSpaces.at(-1)?.wait.message;
        // When Lua cleared the native checkpoint, a different answer can
        // still restart from a portable save and verify the question.
        const wait = env.waitingForSpace || (base && choices
            && (choices !== 'yn' ? disclosureAnswer
                : (previous || (!retry && replayPoints.length) || env.globals.program_state.gameover) && decline));
        if (!wait) return;
        const startupMore = position < 0 && env.extensions.installed && !extensionCalls.length
            && (wait.page || (env.savedExtensionState && wait.message));
        // Repeat and extended commands use the same single-page inventory window.
        const inventory = retry && env.pickWindow !== undefined
            && env.pickWindow === env.globals.gc.cached_pickinv_win;
        if ((!retry || env.luaTip || env.filePagerDepth || wait === decline || wait.page || inventory || (wait.message && base))
            && pendingSpaces.length < (wait.page?.file ? 16
                : wait === disclosureAnswer || pendingSpaces.some(p => p.wait === disclosureAnswer) ? 24 : 8)
            // A module waiting on its own prompt still needs the player's actual response.
            && (base || startupMore || (position >= 0 && branchStart === null
                && (inventory || wait.message || (previous && wait.page?.file === false))
                && extensionCalls.every(entry => Object.hasOwn(entry,'value'))))) {
            phase = 'prompt';
            if (storage) files ??= snapshotFiles();
            if (wait.page) env.pendingTextPage = wait.page;
            const kind = inventory ? 'inventory' : base && wait !== disclosureAnswer && (wait.message ? 'message' : wait.previewKey === '\n' ? 'menu' : null);
            // A player may skip arrival messages but read a travel prompt. Keep
            // separate hints by the first input of the command that opened them.
            const group = kind === 'message' ? keys[current()?.end] ?? kind : kind;
            const predicted = dismissals[group] ?? wait.previewKey;
            pendingSpaces.push({ observation: observationAtBoundary(true), files, wait, choices, read:boundary, kind, group, predicted,
                endgameMenu: kind === 'menu' && !!env.globals.program_state.gameover });
            phase = 'terminal';
            keys += predicted;
        }
    }

    const atCheckedRead = () => checkedRead && nextKey === (checkedRead.offset ?? keys.length - 1);
    function readKey(isCommand) {
        const { environment: env, terminal } = opened.program;
        // Keep a starting point when replaying to export or resume a restored command.
        const replaying = !retry && nextKey >= history[0]?.end
            && (phase === 'command' || (checkedRead?.park && nextKey < checkedRead.offset));
        if ((rebuildingScope || replaying) && isCommand && nextKey < keys.length && env.lastScopeCheckpoint !== nextKey) {
            env.lastScopeCheckpoint = nextKey;
            throw historicalCommand;
        }
        const atEnd = nextKey === keys.length, checking = atCheckedRead();
        if (atEnd) rebuildingScope = false;
        env.resumingInputRead = false;
        const boundary = (atEnd || checking) && {inputEnd:nextKey, command:isCommand,
            frame:terminal.frames.at(-1), rng:env.state('rnd').rng_call_count};
        if (checking) {
            const matches = matchesBoundary(checkedRead, boundary);
            const { park, optional } = checkedRead;
            checkedRead = undefined;
            if (!matches) alternateRuntime = undefined;
            if (!matches && !optional) throw retryFromLaunch;
            if (matches && park) {
                drainRngLog(env.filesystem);
                throw reachedRestoredCommand;
            }
        }
        if (atEnd && !isCommand && !insideEditor && allowPreview && !rebuildSave) previewInput(env,boundary);
        if (nextKey === keys.length) {
            delete waiting.travelCursor;
            lastRead = boundary;
            phase = isCommand ? 'command' : 'prompt';
            throw waiting;
        }
        // Only draws made after the accepted key belong to its observation.
        drainRngLog(env.filesystem);
        // A provisional branch supersedes marks from the abandoned future.
        const newBranch = branchStart !== null && nextKey >= branchStart;
        if (newBranch ? nextKey === branchStart : conductMarks.has(nextKey)) env.globals.u.uconduct.reserved1++;
        terminal.frames.length = 0;
        return recorderKey(keys.charCodeAt(nextKey++));
    }

    function enterCheckpoint(resumeModuleLoad = false) {
        restoreLivesnap(opened.program, saved, checkpoint, resumeModuleLoad);
        if (!keys.length) {
            phase = 'command';
            throw waiting;
        }
        return resumeCommand();
    }

    function replayPointForInput(verifyPrompt = false) {
        // A full Redo can leave the runtime parked far behind the latest move.
        if (rebuildingScope || !(knownSelection ? moduleScope.installed : verifyPrompt || editorFrames || !atTip())) return;
        // A provisional branch shares input only through its fork. Committing
        // the branch removes later replay points before replacing the timeline.
        const end = branchStart ?? keys.length;
        return replayPoints.find(point => point.tip.end <= end
            && lastCall(point.extensionIndex) === point.last);
    }

    function preferReplayPoint() {
        if (rebuildSave || !checkedRead?.park) return false;
        const point = replayPointForInput();
        if (!point || point.tip.end > checkedRead.offset) return false;
        const skipped = point.tip.end - nextKey;
        // Base checkpoints are spaced by input count. Skip a full interval even
        // when the target lies between two checkpoints.
        if (!knownSelection) return skipped >= 128;
        return skipped >= 256 || (skipped >= 80 && point.tip === current())
            // Replaying several level changes can cost more than loading the newer checkpoint.
            || extensionCalls.slice(extensionIndex, point.extensionIndex)
                .filter(levelTravel).length >= 3;
    }

    function restart() { return runHistoricalCommands(restartNative); }
    function restartNative(tryEarlierPoint = true) {
        // Rebuild native saves from the original storage image and allocation order.
        const reuseNames = !rebuildSave;
        if (rebuildSave) replayPoints = [];
        // Check the prompt immediately preceding this key, including ordinary
        // menus and questions whose native checkpoint was invalidated.
        const restoredPrompt = !knownSelection && replayPoints.length && opened
            && lastRead && !lastRead.command && lastRead.inputEnd === keys.length - 1;
        // A provisional branch can need its own redo runtime. Drop the extra module tip before launching another game.
        if (alternateRuntime?.navigationOnly || (alternateRuntime?.scope && redoRuntime?.opened && alternateRuntime.opened !== redoRuntime.opened))
            alternateRuntime = undefined;
        discardRuntime();
        checkedRead = undefined;
        invalidateRetry();
        const point = current();
        // Parking during a binary-file replay allocates another checkpoint and can force the same replay again.
        if (!rebuildSave && editorFrames && point && (point.end === keys.length - 1 || editorFrames.length))
            checkedRead = commandCheck(point);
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
        const promptRead = discardedPrompt ?? (restoredPrompt ? lastRead : undefined);
        discardedPrompt = undefined;
        const savedPoint = replayPointForInput(!!promptRead);
        if (savedPoint && promptRead) checkedRead = promptRead;
        // A checkpoint may already have consumed a bones file present at launch.
        const disk = savedPoint?.disk ?? initialFiles;
        const reserve = !preparedModules && savedTableSizes;
        try {
            opened = launch(readKey, disk, false, reserve || typeCounts);
        } catch (error) {
            // If the saved reservation fails, obtain sizes from the actual
            // module declarations through the normal two-launch restore.
            if (!reserve) throw error;
            savedTableSizes = undefined;
            opened = launch(readKey, disk, false, typeCounts);
        }
        // The adapter consumes shadow colors and discards stdout.
        opened.program.terminal.services.shadowColorsOnly = true;
        const env = activeEnv();
        // Command checkpoints copy the free ranges and retain no allocator aliases.
        env.memory.privateFreeList = true;
        if (env.memory.stableBuffer) heaps.add(env.memory.buffer);
        extensionIndex = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        let restoringReplayPoint = false;
        env.replayingPastFrame = () => !restoringReplayPoint && nextKey < keys.length && !atCheckedRead();
        env.state('rnd').discardHistoricalLog = env.replayingPastFrame;
        env.positionInputOffset = () => nextKey;
        env.onHistoryCommand = onHistoryCommand;
        files = undefined;
        env.memory.invalidateCommandRetry = env.invalidateCommandRetry = invalidateRetry;
        const optionsEntry = env.filesystem.FS.analyzePath(profile.configPath), optionsPath = optionsEntry.path;
        const maxUndoOptionsBytes = 64 * 1024;
        // Directory changes invalidate checkpoints, but sibling writes leave the options inode usable.
        if (optionsEntry.object?.type === 'file' && (optionsPath.startsWith('/home/') || optionsPath.startsWith('/nethack/')) && optionsEntry.object.bytes.length <= maxUndoOptionsBytes)
            env.undoOptionsFile = {node:optionsEntry.object};
        env.captureLevels = () => {
            const files = [];
            for (const node of env.filesystem.root.children.get('nethack').children.values()) {
                const path = '/nethack/' + node.name;
                if (node.type === 'file' && path !== optionsPath && !shouldPersistGameFile(path))
                    files.push([node,node.bytes,node.mtime,node.ctime]);
            }
            const maps = ['livesnapLevels','livesnapQueues','departedStashes'].map(key => [key,env[key] && new Map(env[key])]);
            return function restore() {
                if (env.restoreLevels === restore) return;
                for (const [node,bytes,mtime,ctime] of files) if (node.bytes !== bytes) {
                    env.filesystem.restoreFileBytes(node,bytes);
                    Object.assign(node,{mtime,ctime});
                }
                for (const [key,map] of maps) env[key] = map && new Map(map);
                env.restoreLevels = restore;
            };
        };
        env.filesystem.onChange = path => {
            if (path === '/rng.log') return;
            // Existing level and lock files are truncated on rewrite. Directory
            // changes and other files still invalidate native checkpoints.
            env.restoreLevels = undefined;
            if (path !== optionsPath && !shouldPersistGameFile(path)) return;
            const rc = env.undoOptionsFile;
            if (path === optionsPath && rc && rc.node.bytes.length <= maxUndoOptionsBytes && env.filesystem.FS.analyzePath(path).object === rc.node) {
                retry = undefined;
                if (rc.bytes) env.undoOptionsFile = {node:rc.node};
            } else {
                invalidateRetry();
                if (path === optionsPath || (rc && path === optionsEntry.parentPath && env.filesystem.FS.analyzePath(optionsPath).object !== rc.node))
                    env.undoOptionsFile = undefined;
            }
            if (path === optionsPath && (!path.startsWith('/nethack/') || !shouldPersistGameFile(path)))
                env.changedOptionsFile = path;
            else if (path !== '/' && path !== '/nethack' && !path.startsWith('/nethack/'))
                env.changedExternalFile = true;
            // New binary saves can contain allocation addresses. Decompression restores existing bytes.
            if (alteredAllocationLayout && !env.unpackingFile && /^\/nethack\/(?:save(?:\/|$)|bon[^/]*$)/.test(path)) rebuildSave = true;
            if (path === '/nethack' || (path.startsWith('/nethack/') && shouldPersistGameFile(path)))
                files = undefined;
        };
        if (reuseNames) env.startupGlyphMemo = () => {
            // A cache hit skips allocations whose addresses can appear in native saves.
            if (startupGlyphMemo.entries) alteredAllocationLayout = true;
            return startupGlyphMemo;
        };
        if (savedPoint) {
            const {tip, optionsFile, markers} = savedPoint;
            nextKey = tip.end;
            extensionIndex = savedPoint.extensionIndex;
            try {
                restoringReplayPoint = true;
                const record = readPoint(savedPoint, true);
                const parts = validateLivesnap(record, config, {ownedLevels:true, privateLevelSchemas});
                const frame = restoreLivesnap(opened.program, Object.assign(parts, savedPoint.extras), record);
                restoringReplayPoint = false;
                if (env.booleanOptionValues() !== savedPoint.booleanOptions || !sameFrame(frame, tip.frame))
                    throw Error('Replay checkpoint changed options or display');
                if (snapshotFiles() !== disk) {
                    env.restoreFiles(disk);
                    if (snapshotFiles() !== disk)
                        throw new Error('Replay checkpoint changed persistent files');
                }
                // Startup reads the launch configuration before the saved options file is reinstated.
                if (optionsFile) env.filesystem.writeFile(optionsPath, optionsFile);
                undoKeyBindings(env, savedPoint.keyBindings);
                undoLightState(env, savedPoint.lightState);
                Object.assign(env.globals.go, savedPoint.pendingVisuals);
                files = disk;
                env.state('rnd').rng_call_count = tip.rng;
                for (const [id, value] of markers)
                    moduleScope.installed.writeState(id, '__host_enabled', value);
                env.restoreReflections?.(savedPoint.reflections);
            } catch (error) {
                // A temporary display mismatch can be confined to one checkpoint.
                replayPoints = tryEarlierPoint && !(error instanceof ExtensionWait)
                    ? replayPoints.filter(point => point !== savedPoint) : [];
                if (error instanceof ExtensionWait) throw error;
                return restartNative(false);
            }
            alteredAllocationLayout = true;
            // Capture the restored branch boundary before the next module callback.
            if (knownSelection && nextKey === branchStart && nextKey === current().end)
                throw reachedRestoredCommand;
            return resumeCommand();
        }
        if (checkpoint) return enterCheckpoint();
        return opened.program.run(['-u', opened.name], { programName: 'nethack' });
    }

    function rewindCommand(discardReadFile = false) {
        if (!opened || !retry?.(discardReadFile)) return false;
        nextKey = retryOffset;
        extensionIndex = retryExtensionIndex;
        return true;
    }

    function advance(resumingHook = false, finishTurn) {
        const previousPhase = phase;
        phase = 'terminal';
        try {
            let status;
            const cursor = activeEnv()?.resumePositionInput;
            if (!finishTurn && !resumingHook && previousPhase === 'prompt' && cursor?.finishTravel && !usesExtensions())
                finishTurn = cursor.finishTravel(recorderKey(keys.charCodeAt(keys.length - 1)));
            if (finishTurn) status = runHistoricalCommands(finishTurn);
            // A newer portable checkpoint can skip a long replay from the retained native command.
            else if (!resumingHook && previousPhase === 'command' && preferReplayPoint()) status = restart();
            else if (resumingHook || (previousPhase === 'command' && opened)) {
                const point = current();
                // Counts and extended commands can navigate without making a move.
                const key = keys[nextKey], env = activeEnv();
                if (!resumingHook && (!retry || usesExtensions() || nextKey - retryOffset >= 4
                    || (point?.options.enabled && nextKey === point.end && keys.length === nextKey + 1
                        && (startsCount(point, key)
                            || (env.commandBindingChanges?.size ? boundCommand(env, recorderKey(key.charCodeAt(0))) : key) === '#')))) {
                    // Replay can start at an earlier checkpoint than the requested boundary.
                    const {prior, checkpoint} = checkedRead ?? {};
                    rememberCommand(point, checkpoint && prior.end === nextKey && checkpoints.get(prior) === checkpoint
                        ? checkpoint.restore : undefined);
                }
                status = resumeCommand();
            } else {
                // A completed editor still needs to return to its original caller.
                // A waiting editor throws at its next read and preserves the loop.
                const env = activeEnv();
                insideEditor = true;
                try {
                    if (env?.resumeCountInput && /^[0-9]$/.test(keys.at(-1))) env.resumeCountInput();
                    else if (env?.resumeMoreInput) env.resumeMoreInput();
                    else if (env?.resumeLineInput) env.resumeLineInput();
                    else if (env?.resumePositionInput) env.resumePositionInput(keys.at(-1));
                } finally { insideEditor = false; }
                if (rewindCommand(true)) {
                    checkedRead = lastRead;
                    status = resumeCommand();
                } else status = restart();
            }
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            if (error instanceof DeferredCallback) {
                // Keep the preceding prompt frames. Run the callback only after the player accepts them.
                pendingPhase = error;
                phase = 'prompt';
                return pendingSpaces[0].observation;
            }
            if (error === reachedRestoredCommand) {
                // The restored boundary now has an unwound command stack.
                // Capture it before the next key can enter a prompt or hook.
                retry = undefined;
                if (nextKey === branchStart) rememberReplayPoint();
                phase = 'command';
                return advance();
            }
            if (error === retryFromLaunch) {
                replayPoints = [];
                discardPending();
                return advance();
            }
            if (error instanceof ExtensionWait) return error.ready.then(() => {
                if (error.finishTurn && error.canFinishTurn())
                    return advance(false, error.finishTurn);
                if (rewindCommand()) {
                    if (error.boundary === 'event:level_leave') rememberReplayPoint({leaving:true});
                    return advance(true);
                }
                opened = phase = undefined;
                return advance();
            }, error => {
                if (error !== waiting) throw error;
                return observationAtBoundary();
            });
            if (error === navigation)
                return restore(navigation.delta);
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
            replayPoints = [];
            discardPending();
            return advance();
        }
        if (!preview && pendingSpaces.length) {
            pendingPhase = phase;
            phase = 'prompt';
            return pendingSpaces[0].observation;
        }
        const { environment: env, terminal } = opened.program;
        const bytes = drainRngLog(env.filesystem);
        const frames = terminal.frames;
        const frame = frames.findLast(frame => !frame.animation);
        const screen = decodeFrame(frame);
        const turn = Number(env.globals.svm.moves);
        const animationFrames = frames.filter(entry => entry.animation).map(decodeFrame);
        const point = current(), rng = env.state('rnd').rng_call_count;
        const unchanged = !preview && phase === 'prompt' && turn === point?.turn
            && !bytes?.length && !animationFrames.length && rng === point.rng;
        // A first counted Undo can be repeated after Redo, just like an editor opened after navigation.
        if (unchanged && !editorFrames && point.options.enabled && env.resumeCountInput
            && keys.length === point.end + 1 && startsCount(point, keys[point.end])) editorFrames = [];
        if (editorFrames) {
            const length = keys.length - point.end;
            if (unchanged && length === editorFrames.length + 1 && length <= 20
                && (keys[point.end] === '#' || env.resumeLineInput?.extendedCommand || env.resumeCountInput)
                && (!storage || (files ??= snapshotFiles()) === point.files))
                editorFrames.push(frame);
            else editorFrames = undefined;
        }
        if (phase === 'command') {
            editorFrames = undefined;
            if (branchStart !== null) {
                if (replayPoints[0]?.tip.end > branchStart) {
                    replayPoints = replayPoints.filter(point => point.tip.end <= branchStart);
                    // Base can replace the discarded checkpoint once play passes the old tip.
                    const replace = knownSelection && !replayPoints.length
                        && (!position || longReplay(branchStart, timeline.length, redoCalls));
                    nextPeriodic = replace ? branchStart : Math.min(branchStart + 128, knownSelection ? Infinity : timeline.length);
                }
                // Keep the departure delay when we just captured this exact fork.
                if (replayPoints[0]?.tip !== point) nextDeparture = branchStart;
                for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
                conductMarks.add(branchStart);
                for (const prior of checkpoints.keys())
                    if (prior.end > branchStart) checkpoints.delete(prior);
                while (!atTip()) forgetPoint(history.pop());
                if (alternateRuntime && ((alternateRuntime.scope && alternateRuntime.scope !== moduleScope)
                    || !history.includes(alternateRuntime.point))) alternateRuntime = undefined;
                branchStart = null;
                redoRuntime = redoCalls = redoScope = undefined;
            }
            if (alternateRuntime?.navigationOnly) alternateRuntime = undefined;
            timeline = keys;
            if (storage) files ??= snapshotFiles();
            const boundary = { end: keys.length, turn, frame, files, rng, options: env.undoOptions() };
            if (cancelled && position >= 0) {
                // The cancelled prompt replaces this boundary. Capture its new screen on departure.
                retry = undefined;
                checkpoints.delete(point);
                forgetPoint(point);
                history[position] = boundary;
            } else {
                history.push(boundary);
                if (history.length > limit + 1) {
                    const expired = history.shift();
                    forgetPoint(expired);
                    // Base can skip captures. Keep the last expired checkpoint to replay to the floor.
                    if (checkpoints.has(expired)) for (const prior of checkpoints.keys())
                        if (prior.end < expired.end) checkpoints.delete(prior);
                }
                position = history.length - 1;
            }
        }
        return { phase, turn, screen, rng: bytes?.length ? canonicalRng(new TextDecoder().decode(bytes)) : [],
            animationFrames };
    }

    const observation = await advance();
    return {
        observation,
        session: sessionHandle({
            step(key) {
                if (phase === 'terminal') throw Error('NetHack session has ended');
                if (typeof key !== 'string' || key.length !== 1) throw TypeError('Expected one key');
                // Dismissing a post-cancel message can replay the same move.
                if (phase === 'command') cancelled = false;
                const tip = current();
                if (pendingSpaces.length) {
                    const {wait, choices, kind, group, predicted, read, observation, endgameMenu} = pendingSpaces[0];
                    const offset = keys.length - pendingSpaces.length, code = recorderKey(key.charCodeAt(0));
                    const stays = (key === '>' && wait.nextPageStays) || (key === '.' && wait.selectAllStays);
                    if (stays || wait.rejects?.(code, choices)) {
                        if (!stays) wait.ring();
                        keys = keys.slice(0,offset) + key + keys.slice(offset);
                        nextKey++;
                        return {...observation,rng:[],animationFrames:[]};
                    }
                    const response = String.fromCharCode(code);
                    if (wait === disclosureAnswer && 'ynYN \n'.includes(response))
                        disclosureAnswer.previewKey = response;
                    if (kind && (code === 10 || code === 27 || code === 32))
                        dismissals[group] = code === 27 || kind === 'inventory' ? response : undefined;
                    const defaultPrediction = predicted === wait.previewKey;
                    // The unobserved cancellation flag belonged to a now-destroyed
                    // read-only window. Preserve the actual tty response and input tape.
                    const closedPage = defaultPrediction && pendingSpaces.length === 1 && pendingPhase === 'command'
                        && wait.page?.destroyed && (code === 10 || code === 27) && wait.acknowledge(code);
                    // The file reader only tests for Escape between pages. The next
                    // wait in that window resets morc before reading another key.
                    const page = wait.page;
                    const pageReturn = defaultPrediction && code === 10 && page?.file && page.destroyed === undefined
                        && pendingSpaces[1]?.wait.page?.window === page.window;
                    // The next message or endgame text page resets morc. At a map cursor, retain the actual menu key.
                    const cursorAfterMenu = pendingSpaces.length === 1 && pendingPhase === 'prompt' && !!waiting.travelCursor;
                    const menuSpace = defaultPrediction && code === 32 && (pendingSpaces[1]?.wait.message || cursorAfterMenu
                        || (endgameMenu && pendingSpaces[1]?.wait.page?.file === false))
                        && wait.acceptMenuSpace?.(cursorAfterMenu);
                    const acknowledged = menuSpace || pageReturn || (defaultPrediction && wait.acceptMessageReturn?.(code));
                    if (response === predicted || closedPage || acknowledged) {
                        if (key !== predicted) keys = keys.slice(0,offset) + key + keys.slice(offset+1);
                        pendingSpaces.shift();
                        if (pendingSpaces.length) return pendingSpaces[0].observation;
                        if (pendingPhase instanceof DeferredCallback) {
                            const paused = pendingPhase;
                            pendingPhase = undefined;
                            if (paused.resumeEndTurn) return advance(false, paused.resumeEndTurn);
                            if (paused.confirmArrival) return advance(false, () => {
                                try { paused.confirmArrival(); }
                                catch (error) {
                                    if (error instanceof ExtensionWait && error.canResumeArrival) {
                                        error.canFinishTurn = error.canResumeArrival;
                                        error.finishTurn = paused.finishTurn;
                                    }
                                    throw error;
                                }
                                return paused.finishTurn();
                            });
                            opened = undefined;
                            return advance();
                        }
                        phase = pendingPhase;
                        return observationAtBoundary();
                    }
                    if ((page || kind === 'inventory' || kind === 'message' || wait === decline) && retryOffset <= offset && rewindCommand(true)) {
                        keys = keys.slice(0,offset) + key;
                        pendingSpaces.length = 0;
                        pendingPhase = undefined;
                        checkedRead = read;
                        files = undefined;
                        return advance(true);
                    }
                    if (replayPoints.length && atTip()
                        && (!knownSelection || wait === disclosureAnswer || kind === 'message' || endgameMenu))
                        discardedPrompt = { ...read, offset };
                    discardPending();
                    phase = 'prompt';
                }
                allowPreview = true;
                const undo = controlUndo(key);
                if (undo && position === 0 && phase === 'command') return restoredObservation(history[0]);
                if (undo) {
                    if (phase === 'prompt' && !parked) rememberEditor(keys.slice(tip.end) + key, -undo);
                    return restore(-undo);
                }
                // Defer periodic saves while a count can still become Undo.
                if (phase === 'command' && !(tip.options.enabled && startsCount(tip, key))) rememberReplayPoint({key});
                if (phase === 'command' && !atTip()) {
                    branchStart = keys.length;
                    if (extensionCalls.length) {
                        redoCalls = extensionCalls;
                        redoScope = moduleScope;
                        extensionCalls = extensionCalls.filter(call => call.offset <= branchStart);
                    }
                }
                keys += key;
                if (parked) {
                    const text = keys.slice(tip.end);
                    const match = parked.find(entry => entry.text.startsWith(text));
                    if (match) {
                        if (text === match.text) return restore(match.delta);
                        phase = 'prompt';
                        const frame = match.frames[text.length - 1];
                        editorFrames?.push(frame);
                        return restoredObservation(tip, frame);
                    }
                    parked = false;
                    // Replay from the retained checkpoint through the verified editor boundary.
                    if (opened && checkedRead?.offset === tip.end) phase = 'command';
                    else discardRuntime();
                }
                return advance();
            },
            async exportLivesnap() {
                if (phase !== 'command') throw Error('Livesnap requires a command boundary');
                const point = current();
                const previous = exportedPoints.get(point) ?? replayPoints.find(saved => saved.tip === point);
                if (previous) return readPoint(previous);
                if (parked) {
                    parked = false;
                    if (!checkedRead) discardRuntime();
                }
                // First try the retained command. A mismatched boundary needs a clean replay.
                let verify = opened && nextKey !== keys.length;
                const target = checkedRead, preview = allowPreview;
                let run = !opened && restart;
                if (verify) {
                    run = preferReplayPoint() ? restart : resumeCommand;
                    checkedRead = lastRead = undefined;
                    allowPreview = false;
                }
                while (run) {
                    try {
                        run();
                    } catch (error) {
                        if (error instanceof ExtensionWait) {
                            await error.ready;
                            if (!verify) {
                                if (rebuildingScope && rewindCommand()) {
                                    run = resumeCommand;
                                    continue;
                                }
                                opened = undefined;
                            }
                        } else if (error !== waiting) throw error;
                    } finally { allowPreview = preview; }
                    if (verify && (nextKey !== keys.length || !target || !matchesBoundary(target, lastRead)))
                        alternateRuntime = opened = undefined;
                    verify = false;
                    run = !opened && restart;
                }
                const snapshot = capturePoint(point);
                if (snapshot.size <= exportBudget && !rememberReplayPoint({exporting:snapshot})) {
                    exportedPoints.set(point,snapshot);
                    for (const prior of exportedPoints.keys()) {
                        if (retainedSize(exportedPoints.values()) <= exportBudget) break;
                        exportedPoints.delete(prior);
                    }
                }
                return readPoint(snapshot);
            },
            close() {
                if (storage) {
                    const state = pendingSpaces.length ? pendingSpaces[0].files
                        : phase === 'command' || parked || !opened || nextKey !== keys.length
                            ? current().files : snapshotFiles();
                    storage.setItem(stateKey, state);
                }
                closed = true;
                alternateRuntime = redoRuntime = undefined;
                discardRuntime();
            }
        })
    };
}
