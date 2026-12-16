import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH, shouldPersistGameFile } from './js/wasm-replay-support.js';
import { captureCommand } from './js/nethack/command-checkpoint.js';
import { CExit } from './js/nethack/functions.js';
import { canonicalRng, decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture, serializeLivesnap } from './js/nethack/livesnap-export.js';
import { captureMapClip, captureUtf8Shadow, messageHistoryWriteSlot } from './js/nethack/livesnap-presentation.js';
import { undoLightState } from './js/nethack/livesnap-queues.js';
import { boundCommand, undoKeyBindings, wizardOptionFields } from './js/nethack/livesnap-options.js';
import { gameGlobals } from './js/nethack/livesnap-state.js';

import { createCallbackHistory, canReplayEffect } from './js/nethack/extension-callback-history.js';
import { attachExtensionSave } from './js/nethack/extension-save.js';
import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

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
    const checkpoint = structuredClone(record);
    config = config === record?.config ? checkpoint?.config : structuredClone(config);
    return openSession(config, context, checkpoint, validateLivesnap(checkpoint, config, {ownedLevels:true}));
}

export function createSession(config, context) {
    return openSession(structuredClone(config), context);
}

async function openSession(config, { storage } = {}, checkpoint, saved) {
    const profile = phase2RecordingProfile(config);
    // Observations use the shadow screen. Raw terminal output need not survive Undo.
    let launch = await prepareRecorderLaunch(config, profile, DEFAULT_RECORDING_EPOCH, {stdout() {}});
    let initialFiles = storage?.getItem(stateKey), baseline;
    const historicalCommand = Symbol();
    let rebuildingScope = false;
    const waiting = new Error('Waiting for a key');
    const limit = config.historyLimit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw RangeError('Invalid history limit');
    const history = [];
    // A history point's portable record is immutable. Keep at most 16 Mi UTF-16
    // code units so repeated exports after a level crossing can skip reconstruction.
    const exportedPoints = new Map();
    const exportBudget = 8 * 1024 * 1024;
    let exportSize = 0;
    function forgetPoint(point) {
        point.editor = undefined;
        const text = point.exportToken && exportedPoints.get(point.exportToken);
        if (text !== undefined) {
            exportedPoints.delete(point.exportToken);
            exportSize -= text.length;
        }
    }
    const conductMarks = new Set();
    let startupGlyphMemo = {};
    let position = -1, timeline = '', branchStart = null;
    let opened, phase, keys = '', nextKey = 0;
    let closed = false, cancelled = false, files;
    const snapshotFiles = () => JSON.stringify(opened.program.environment.captureFiles(opened.baseline));
    let retry, retryOffset, retryExtensionIndex, lastRead, checkedRead;
    let alteredAllocationLayout = false, rebuildSave = false;
    const retryFromLaunch = {}, reachedRestoredCommand = {};
    const pendingSpaces = [];
    // Disclosures often repeat a response. Keep the actual question visible until its key arrives.
    // Prompts with yn, ynq and ynaq ring and reprompt on other printable keys. Ctrl-P can change the next read.
    const answer = (previewKey, choices) => ({previewKey,
        rejects: code => code > 32 && code < 127 && !choices.includes(String.fromCharCode(code))
            && !keys.includes('\x10', history[position]?.end),
        ring: () => opened.program.environment.resolve('tty_nhbell')()
    });
    const disclosureAnswer = answer('y', 'ynaqYNAQ'), decline = answer('n', 'ynYN');
    const dismissals = {};
    let recentCommands = new Map(), spacedCommands = new Map();
    let commandsSinceCapture = 0, alternateRuntime, retainedEnd = -1;
    // Before the first command the player may still select a module.
    const usesExtensions = () => opened.program.environment.extensions.installed
        || (position < 0 && config.jsModules?.length);
    function invalidateRetry() {
        retry = undefined;
        retainedEnd = -1;
        if (opened) opened.program.environment.luaLookupUndo = undefined;
        recentCommands.clear();
        spacedCommands.clear();
    }
    function rememberCommand(point) {
        if (!point || point.end !== nextKey) return;
        const captured = { restore: retry, extensionIndex };
        recentCommands.delete(point);
        recentCommands.set(point, captured);
        const moduleSession = usesExtensions();
        const recentLimit = moduleSession ? limit + 1 : Math.min(limit + 1, 8);
        while (recentCommands.size > recentLimit) {
            const entries = recentCommands.keys(), oldest = entries.next().value;
            // Keep one branch or Redo boundary while history can still reach it.
            if (oldest.end === retainedEnd && oldest.end >= history[0].end) {
                if (recentCommands.size <= recentLimit + 1) break;
                recentCommands.delete(entries.next().value);
            } else recentCommands.delete(oldest);
        }
        // Modules already capture each command for callbacks. Keep those checkpoints directly.
        if (moduleSession) return;
        if (spacedCommands.has(point)) spacedCommands.set(point, captured);
        const intervals = Math.max(6, Math.ceil(limit / 4));
        const cutoff = history[position - Math.ceil(limit / intervals)];
        for (const prior of spacedCommands.keys()) if (!cutoff || prior.end > cutoff.end) return;
        spacedCommands.set(point, captured);
        if (spacedCommands.size > Math.min(limit, intervals) + 1)
            spacedCommands.delete(spacedCommands.keys().next().value);
    }
    class DeferredCallback {}
    let pendingPhase, discardedPrompt, insideEditor = false, allowPreview = true;
    function discardPending() {
        pendingPhase = undefined;
        alternateRuntime = undefined;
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
    let callbackHistory = createCallbackHistory();
    const kinds = ['monster','object','artifact'];
    let identities = saved?.global.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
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
                if (index && !extensionCalls[index - 1]?.callback) entry.callback = false;
                else callbackHistory.resumeBudget(extensionCalls[index - 1]);
                extensionCalls.push(entry);
            }
            // The abandoned future may have changed private JS variables.
            // Reconstruct them from the inputs to each accepted callback.
            if ((moduleScope.entries[index] || Object.hasOwn(entry,'value')) && moduleScope.entries[index] !== entry) {
                function restartScope() {
                    if (!redoScope && alternateRuntime?.scope) alternateRuntime = undefined;
                    if (moduleScope === redoScope && (recentCommands.size || spacedCommands.size)) {
                        // This input may still cancel or redo. Keep the original
                        // runtime and its checkpoints together until it commits.
                        redoRuntime = { opened, recentCommands, spacedCommands };
                        opened = undefined;
                        recentCommands = new Map();
                        spacedCommands = new Map();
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
                if ((moduleScope === redoScope || (first && !redoScope && position >= 0 && position === history.length - 1))
                    && !moduleScope.dynamicRegistration && retry && opened?.program.environment === env
                    && retryOffset === history[position].end && knownSelection && prefix.length === index
                    && prefix.every((call, i) => call === moduleScope.entries[i] && call.callback
                        && call.value && (call.key.startsWith('level:') || call.value.ops.every(canReplayEffect)))) {
                    const original = moduleScope;
                    suspend(buildExtensionImports(knownSelection.selected).then(namespaces =>
                        catalogue.reconstruct(original, namespaces, prefix, identities ?? env.savedExtensionState)).then(fresh => {
                        if (redoScope) redoRuntime = { shared: catalogue, opened };
                        // Reconstruction verified this callback prefix and shared the checkpoint's state maps.
                        if (!redoScope && alternateRuntime?.scope) {
                            const count = alternateRuntime.command.extensionIndex;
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
            const canResume = allowed => () => first && opened?.program.environment === env
                && extensionIndex === index + 1 && entry.value?.ops.every(op => !op.failed && allowed(op.name));
            suspend(Promise.resolve(execute(entry, callbackHistory)).then(value => { entry.value = structuredClone(value); }),
                key === 'event:end_turn' && canResume(name => resumableEndTurnActions.has(name)),
                key === 'event:level_travel' && canResume(name => name === 'stateWrite'), key);
        };
    }

    // A repeated history command has the same editor frames at the same history
    // point. Keep the current runtime parked until the input follows or leaves it.
    let editorFrames, tipCounts, parked = false;
    let replayPoints = [], nextDeparture = 0, nextPeriodic;
    // Charge a shared config or level document once, including after a checkpoint is evicted.
    const sharedSizes = new WeakMap(), privateLevelSchemas = new WeakMap();
    const inactiveSources = new WeakMap();
    function retainedSize(points) {
        let size = 0;
        const seen = new Set();
        for (const point of points) {
            size += point.size;
            for (const part of [point.record.config, ...point.parts.levels]) {
                if (seen.has(part)) size -= sharedSizes.get(part);
                else seen.add(part);
            }
        }
        return size;
    }
    function rememberReplayPoint({leaving = false, key, exportedText}) {
        const checkpointInterval = knownSelection ? 256 : 128;
        // The leave hook has rewound the uncommitted branch to its command boundary.
        const fork = leaving && branchStart === nextKey;
        const exportedFloor = exportedText && knownSelection && position === 0;
        if (exportedText) {
            // A verified export at the module history floor can replace points before it.
            if (replayPoints.length && (position === history.length - 1
                || (!exportedFloor && nextKey >= replayPoints.at(-1).prefix.length))) return;
            if ((!nextKey && !replayPoints.length) || !lastRead?.frame
                || !matchesBoundary(lastRead, true, history[position].frame, history[position].rng)) return;
        } else {
            if (!nextKey || (!fork && position !== history.length - 1)) return;
            if (leaving ? nextKey < nextDeparture : phase !== 'command' || nextKey !== keys.length) return;
        }
        if (!opened || rebuildingScope || rebuildSave
            || parked || (!fork && branchStart !== null) || nextKey !== history[position]?.end) return;
        if (knownSelection) {
            if (!moduleScope.installed || (!exportedText && !leaving && nextKey < (nextPeriodic ?? checkpointInterval))) return;
        } else {
            if (!history[position].options.enabled) return;
            const env = opened.program.environment;
            const levels = env.livesnapLevels.size;
            const prior = replayPoints[0]?.record.game.manifest.levels.length;
            const periodic = nextPeriodic === undefined ? (levels >= 8 ? 0 : checkpointInterval)
                : nextPeriodic - (prior && levels >= prior + 3 ? checkpointInterval - 24 : 0);
            // A rewind can land before the first departure. Keep periodic coverage there too
            // and allow earlier travel checkpoints on return trips between known levels.
            if (!exportedText && nextKey < periodic) {
                if (levels <= (prior ?? 0) + 1
                    && nextKey < periodic - checkpointInterval + (levels ? 24 : checkpointInterval / 2)) return;
                const name = key && boundCommand(env, recorderKey(key.charCodeAt(0)));
                if (!['up', 'down', 'wizlevelport'].includes(name) && !(name === '#' && !levels && nextPeriodic)) return;
            }
        }
        if (!exportedText) {
            // After a branch, keep departure checkpoints closer for short module histories.
            const moduleDelay = conductMarks.size ? Math.min(32, limit) : 32;
            nextDeparture = nextKey + (knownSelection ? moduleDelay : 96);
            nextPeriodic = nextKey + checkpointInterval;
            // A public export can already have retained this pre-departure boundary.
            if (replayPoints.some(point => point.exportToken === history[position].exportToken
                && point.extensionIndex === extensionIndex && point.last === extensionCalls[extensionIndex - 1])) return;
        }
        // Level-file writes invalidate heap checkpoints. Keep recent portable
        // checkpoints in descending input order within the shared size budget.
        const env = opened.program.environment, store = moduleScope.installed;
        try {
            // Portable saves omit host files. Keep the persistent game files alongside the record.
            if (env.changedExternalFile) return;
            const optionsFile = env.changedOptionsFile ? env.filesystem.snapshotFile(env.changedOptionsFile) : undefined;
            const disk = history[position].files ?? snapshotFiles();
            const neighbor = (exportedText && replayPoints.findLast(point => point.prefix.length >= nextKey)) || replayPoints[0];
            const reused = new Map();
            let omittedSize = 0;
            // A departure replaces the inactive level document even when its ledger is reused.
            function omitInactive(id, source) {
                const previous = neighbor?.record.game.parts[id];
                if (!inactiveSources.get(previous)?.has(source)) return false;
                reused.set(id,previous);
                omittedSize += sharedSizes.get(previous) - 4; // JSON null placeholder
                return true;
            }
            const supplied = exportedText ?? exportedPoints.get(history[position].exportToken);
            const text = supplied ?? serializeLivesnap(opened.program, config, {omitInactive,screen:decodeFrame(history[position].frame),
                inputSequence:BigInt(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + BigInt(nextKey)});
            const utf8Shadow = captureUtf8Shadow(env);
            const keyBindings = undoKeyBindings(env), lightState = undoLightState(env);
            // Each tracked binding retains a key, two command addresses, its layout and JS entry storage.
            const bindingSize = keyBindings.directions.byteLength + keyBindings.order.byteLength + 25 + 96 * keyBindings.changes.length;
            const booleanOptions = env.booleanOptionValues(), size = text.length + omittedSize + disk.length + (optionsFile?.byteLength ?? 0) + bindingSize + lightState.byteLength + (utf8Shadow?.byteLength ?? 0) + booleanOptions.length;
            if (size > exportBudget) return;
            const record = JSON.parse(text), previousConfig = replayPoints[0]?.record.config;
            for (const [id,part] of reused) record.game.parts[id] = part;
            const configText = JSON.stringify(record.config);
            if (text.includes('\uFFFD')) {
                // History preserves native bytes, and staged messages duplicate its pending line.
                const {global, presentation} = record.game.parts;
                const state = global.extensions?.['ai.mazesofmenace.phase2.modules.v1']?.moduleState;
                const staged = presentation?.messageWindow?.stagedMessages;
                const nativeText = JSON.stringify(record.game, (key, value) =>
                    value === state || value === global.history || value === staged ? undefined : value);
                if (nativeText.includes('\uFFFD')) return;
            }
            if (previousConfig && JSON.stringify(previousConfig) === configText) record.config = previousConfig;
            sharedSizes.set(record.config, configText.length);
            // An export behind the tip can share unchanged levels with its nearest later checkpoint.
            for (const {levelId} of record.game.manifest.levels) {
                if (reused.has(levelId)) continue;
                const previous = neighbor?.record.game.parts[levelId];
                // A fresh export describes this runtime. A cached export may predate a replay.
                const source = (!supplied || exportedText) && levelId !== record.game.manifest.currentLevel && env.livesnapLevels.get(levelId);
                if (!previous && !source) continue;
                const levelText = JSON.stringify(record.game.parts[levelId]);
                if (previous && JSON.stringify(previous) === levelText) {
                    record.game.parts[levelId] = previous;
                    sharedSizes.set(previous, levelText.length);
                }
                if (source) {
                    const part = record.game.parts[levelId];
                    sharedSizes.set(part,levelText.length);
                    inactiveSources.set(part,new WeakSet([source]));
                }
            }
            const parts = validateLivesnap(record, config, {ownedLevels:true, privateLevelSchemas});
            parts.messageWriteSlot = messageHistoryWriteSlot(env);
            parts.utf8Shadow = utf8Shadow;
            parts.mapClip = captureMapClip(env);
            parts.implicitThreeLineClip = !!env.implicitThreeLineClip;
            // Public saves canonicalize this host marker even if the module changed it.
            const markers = parts.enabledModules.map(id => [id, structuredClone(store.readState(id, '__host_enabled'))]);
            const flags = gameGlobals(env)('iflags','struct instance_flags');
            parts.wizardFlags = Object.fromEntries(Object.values(wizardOptionFields).map(name => [name,flags[name]]));
            const {opt_need_redraw, opt_need_glyph_reset} = gameGlobals(env)('go');
            const point = {record, parts, size, disk, optionsFile, exportToken:history[position].exportToken ??= Symbol(),
                pendingVisuals:{opt_need_redraw, opt_need_glyph_reset},
                prefix:keys.slice(0,nextKey), frame:history[position].frame, rng:history[position].rng, markers,
                keyBindings, lightState, booleanOptions,
                reflections:env.captureReflections?.(), extensionIndex, last:extensionCalls[extensionIndex - 1]};
            if (exportedText && replayPoints.length && retainedSize([point, replayPoints[0]]) > exportBudget) return;
            const retained = [];
            const oldest = history[0].end;
            for (const prior of replayPoints) {
                // Keep only older checkpoints behind the new departure. Redo history is separate.
                if (fork && prior.prefix.length >= nextKey) continue;
                if (exportedFloor ? prior.prefix.length <= nextKey
                    : retained.length >= 2 && (exportedText || retained.at(-1).prefix.length <= oldest)) break;
                retained.push(prior);
            }
            while (retained.length >= 7 || retainedSize([point, ...retained]) > exportBudget) {
                let drop = retained.length - 1;
                if (!exportedText && drop > 0 && retained[drop - 1].prefix.length > oldest) {
                    // Preserve coverage of the history floor when either budget forces an eviction.
                    const gaps = retained.slice(0, -1).map((_, i) =>
                        (i ? retained[i - 1] : point).prefix.length - retained[i + 1].prefix.length);
                    drop = gaps.lastIndexOf(Math.min(...gaps));
                }
                retained.splice(drop, 1);
            }
            replayPoints = retained;
            if (exportedText) replayPoints.push(point);
            else replayPoints.unshift(point);
        } catch {
            // Optional capture must leave a playable command eligible for ordinary replay.
        }
    }
    const commandAt = point => recentCommands.get(point) ?? spacedCommands.get(point);
    function trimCommands(end, redo) {
        for (const cache of [recentCommands, spacedCommands])
            cache.forEach((command, point) => {
                if (point.end > end && !(redo && command.restore.keepForRedo())) cache.delete(point);
            });
    }
    function nearest(end) {
        let point;
        for (const cache of [recentCommands, spacedCommands])
            for (const candidate of cache.keys())
                if (candidate.end <= end && (!point || candidate.end > point.end)) point = candidate;
        return point;
    }
    // A level-file write can invalidate every checkpoint in the active game.
    // Keep one other runtime with its own files, Lua state and module host bindings.
    function retainRuntime(end) {
        if (!opened) return;
        const point = nearest(end);
        if (!point) return;
        const command = commandAt(point);
        // A second rewind can land just before the editor used to Redo.
        const previous = nearest(point.end - 1);
        const commands = new Map();
        if (previous) commands.set(previous, commandAt(previous));
        commands.set(point, command);
        const runtime = {opened, point, command, previous, commands};
        if (!knownSelection) return runtime;
        return {...runtime, scope:moduleScope, hosts:moduleScope.hosts,
            recordStateWrite:moduleScope.recordStateWrite, last:extensionCalls[command.extensionIndex - 1]};
    }

    function restoredObservation({turn, frame}, promptFrame) {
        return { phase: promptFrame ? 'prompt' : 'command', turn, screen: decodeFrame(promptFrame ?? frame), rng: [], animationFrames: [] };
    }

    function restore(delta = 0) {
        const origin = history[position];
        position = Math.max(0, Math.min(history.length - 1, position + delta));
        const point = history[position];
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
                        ({ recentCommands, spacedCommands } = redoRuntime);
                        alteredAllocationLayout = true;
                    }
                }
                moduleScope = redoScope;
            }
            extensionCalls = redoCalls;
            redoRuntime = redoCalls = redoScope = undefined;
        }
        // The navigation command may have called a module after the last retained move.
        while (extensionCalls.length && extensionCalls.at(-1).offset > history.at(-1).end)
            extensionCalls.pop();
        keys = timeline.slice(0, point.end);
        branchStart = null;
        const keepTip = knownSelection && origin === history.at(-1)
            && !rebuildSave && !rebuildingScope && !moduleScope.dynamicRegistration
            && retry && retryOffset === origin.end && retryExtensionIndex === extensionCalls.length;
        retry = checkedRead = undefined;
        const alternate = alternateRuntime;
        const resumeModule = alternate?.scope && alternate.scope === moduleScope
            && !rebuildSave && !rebuildingScope && !moduleScope.dynamicRegistration
            && alternate.last === extensionCalls[alternate.command.extensionIndex - 1];
        const candidate = alternate?.point.end > point.end ? alternate.previous : alternate?.point;
        const nearer = candidate && candidate.end <= point.end
            && (nearest(point.end)?.end ?? -1) < candidate.end;
        const switchRuntime = knownSelection ? resumeModule && (candidate === point
            || (nearer && candidate.end >= (replayPointForInput()?.prefix.length ?? 0))) : nearer;
        if (switchRuntime) {
            alternateRuntime = retainRuntime(origin.end);
            if (alternateRuntime && alternate.navigationOnly) alternateRuntime.navigationOnly = true;
            opened = alternate.opened;
            if (resumeModule) {
                // The module's saved API wrappers route through the current native host.
                moduleScope.hosts = alternate.hosts;
                moduleScope.recordStateWrite = alternate.recordStateWrite;
                opened.program.environment.extensions.useScope(moduleScope);
            }
            recentCommands = alternate.commands;
            spacedCommands = new Map();
            commandsSinceCapture = 0;
            alteredAllocationLayout = true;
            rebuildSave = false;
            lastRead = undefined;
        }
        trimCommands(point.end, true);
        let restored = false;
        for (let prior = point; opened && prior; prior = nearest(prior.end - 1)) {
            const checkpoint = commandAt(prior);
            if (!checkpoint?.restore()) continue;
            if (prior === point && delta > 0) retainedEnd = point.end;
            extensionIndex = checkpoint.extensionIndex;
            nextKey = prior.end;
            opened.program.terminal.frames.splice(0, opened.program.terminal.frames.length, prior.frame);
            files = prior.files;
            checkedRead = { command: true, frame: point.frame, rng: point.rng, offset: point.end,
                park: prior.end < point.end, prior, checkpoint };
            restored = true;
            break;
        }
        parked = point.editor;
        if (!restored && (switchRuntime || !parked)) {
            // Keep the native tip when Redo would otherwise have to replay a level crossing.
            const tip = keepTip && recentCommands.get(origin) && (origin.end - point.end >= 128
                || extensionCalls.findLast(call => call.key === 'event:level_travel')?.offset > point.end);
            if (switchRuntime) alternateRuntime = undefined;
            else if (tip || !knownSelection) {
                // Another Base rewind must not evict the exact full-Redo checkpoint.
                if (tip || alternate?.point !== history.at(-1))
                    alternateRuntime = retainRuntime(origin.end) ?? alternate;
                recentCommands = new Map();
                spacedCommands = new Map();
            }
            opened = undefined;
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
            const G = gameGlobals(opened.program.environment);
            if (G('gc').command_count > G('gm').multi + 1n) return;
            if (branchStart === null) {
                cancelled = true;
                return;
            }
            count = 0; // Cancellation stays at this boundary while Redo is available.
        }
        navigation.delta = history[position].options.enabled ? (action === 'undo' ? -count : count) : 0;
        if (editorFrames) {
            const text = keys.slice(history[position].end);
            if (/^(?:(?:undo|redo)(?: +[0-9]+)?[\n\r]|[\n\r\x1b])$/i.test(text.slice(1)))
                rememberEditor(text, navigation.delta);
        }
        throw navigation;
    }

    function rememberEditor(text, delta) {
        if (!editorFrames?.length || editorFrames.length !== text.length - 1) return;
        const point = history[position];
        // Undo and Redo can revisit the same point. Share its 32K screen text budget.
        const size = editorFrames.reduce((n, frame) => n + frame.screen.length, 0);
        if (size <= 32768) {
            const prior = point.editor?.[0];
            point.editor = [{text, frames: editorFrames, delta, size}];
            if (prior && prior.text !== text && size + prior.size <= 32768) point.editor.push(prior);
        }
    }

    const startsCount = (point, key) => point.options.numberPad ? key === 'n' : /^[0-9]$/.test(key);
    function controlUndo(key, savedCount = false) {
        if (position < 0) return 0;
        const point = history[position];
        const { enabled, numberPad, swapYZ } = point.options;
        if (!enabled || key !== (swapYZ ? '\x19' : '\x1a')) return 0;
        if (phase === 'command') return 1;
        if (parked ? !parked.some(entry => entry.text.endsWith(key))
            : !savedCount && !opened?.program.environment.resumeCountInput) return 0;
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
                if (!rebuildingScope) rememberCommand(history.find(point => point.end === nextKey));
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
        // Keep a starting point when replaying to export or resume a restored command.
        const replaying = !retry && nextKey >= history[0]?.end
            && (phase === 'command' || (checkedRead?.park && nextKey < checkedRead.offset));
        if ((rebuildingScope || replaying) && isCommand && nextKey < keys.length && env.lastScopeCheckpoint !== nextKey) {
            env.lastScopeCheckpoint = nextKey;
            throw historicalCommand;
        }
        if (nextKey === keys.length) rebuildingScope = false;
        opened.program.environment.resumingInputRead = false;
        if (checkedRead && nextKey === (checkedRead.offset ?? keys.length - 1)) {
            const frame = opened.program.terminal.frames.at(-1);
            const matches = matchesBoundary(checkedRead, isCommand, frame, opened.program.environment.state('rnd').rng_call_count);
            const { park, optional } = checkedRead;
            checkedRead = undefined;
            if (!matches) alternateRuntime = undefined;
            if (!matches && !optional) throw retryFromLaunch;
            if (matches && park) {
                drainRngLog(opened.program.environment.filesystem);
                throw reachedRestoredCommand;
            }
        }
        const boundary = nextKey === keys.length && { inputEnd: nextKey, command: isCommand,
            frame: opened.program.terminal.frames.at(-1), rng: env.state('rnd').rng_call_count };
        const wait = env.waitingForSpace || (boundary && env.promptAnswer && !usesExtensions()
            && (env.promptAnswer === 'y' ? disclosureAnswer
                : (retry && pendingSpaces.at(-1)?.wait.message || gameGlobals(env)('program_state','struct sinfo').gameover) && decline));
        const startupMore = position < 0 && env.extensions.installed && !extensionCalls.length
            && (env.waitingForSpace?.page || (env.savedExtensionState && env.waitingForSpace?.message));
        // Repeat and extended commands use the same single-page inventory window.
        const inventory = boundary && retry && env.pickWindow !== undefined
            && env.pickWindow === gameGlobals(env)('gc').cached_pickinv_win;
        if (nextKey === keys.length && !isCommand && !insideEditor
            && allowPreview && (!retry || env.filePagerDepth || wait === decline || wait?.page || inventory || (wait?.message && !usesExtensions()))
            && wait && !rebuildSave && pendingSpaces.length < (wait.page?.file ? 16
                : wait === disclosureAnswer || pendingSpaces.some(p => p.wait === disclosureAnswer) ? 24 : 8)
            // A module waiting on its own prompt still needs the player's actual response.
            && (!usesExtensions() || startupMore || (position >= 0 && branchStart === null
                && (inventory || env.waitingForSpace.message || (pendingSpaces.at(-1)?.wait.message && env.waitingForSpace.page?.file === false))
                && extensionCalls.every(entry => Object.hasOwn(entry,'value'))))) {
            phase = 'prompt';
            if (storage && files === undefined) files = snapshotFiles();
            if (wait.page) env.pendingTextPage = wait.page;
            const kind = inventory ? 'inventory' : wait !== disclosureAnswer && !usesExtensions() && (wait.message ? 'message' : wait.previewKey === '\n' ? 'menu' : null);
            const predicted = dismissals[kind] ?? wait.previewKey;
            pendingSpaces.push({ observation: observationAtBoundary(true), files, wait, read:boundary, kind, predicted,
                endgameMenu: kind === 'menu' && !!gameGlobals(env)('program_state','struct sinfo').gameover });
            phase = 'terminal';
            keys += predicted;
        }
        if (nextKey === keys.length) {
            delete waiting.travelCursor;
            lastRead = boundary;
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

    function enterCheckpoint(resumeModuleLoad = false, reuseNames = false) {
        if (!resumeModuleLoad && saved.enabledModules.length) {
            opened.program.environment.startupGlyphMemo = () => {
                if (!startupGlyphMemo.entries) return startupGlyphMemo;
                if (reuseNames) {
                    // Skipping the first table build changes addresses written to native saves.
                    reuseNames = false;
                    alteredAllocationLayout = true;
                    return startupGlyphMemo;
                }
            };
        }
        restoreLivesnap(opened.program, saved, checkpoint, resumeModuleLoad);
        if (!keys.length) {
            phase = 'command';
            throw waiting;
        }
        return resumeCommand();
    }

    function replayPointForInput(verifyPrompt = false) {
        // A full Redo can leave the runtime parked far behind the latest move.
        if (rebuildingScope || !(knownSelection ? moduleScope.installed : verifyPrompt || editorFrames || position < history.length - 1)) return;
        return replayPoints.find(point => keys.startsWith(point.prefix)
            && (branchStart === null || branchStart >= point.prefix.length)
            && extensionCalls[point.extensionIndex - 1] === point.last);
    }

    function preferReplayPoint() {
        if (rebuildSave || !checkedRead?.park) return false;
        const point = replayPointForInput();
        if (!point || point.prefix.length > checkedRead.offset) return false;
        const skipped = point.prefix.length - nextKey;
        // Base checkpoints are spaced by input count. Skip a full interval even
        // when the target lies between two checkpoints.
        if (!knownSelection) return skipped >= 128;
        return skipped >= 256 || (skipped >= 80 && point.exportToken === history[position].exportToken)
            // Replaying several level changes can cost more than loading the newer checkpoint.
            || extensionCalls.slice(extensionIndex, point.extensionIndex)
                .filter(call => call.key === 'event:level_travel').length >= 3;
    }

    function restart() { return runHistoricalCommands(restartNative); }
    function restartNative(tryEarlierPoint = true) {
        // Rebuild native saves from the original storage image and allocation order.
        const reuseNames = keys.length > 0 && !rebuildSave;
        if (rebuildSave) replayPoints = [];
        const restoredPrompt = !knownSelection && replayPoints.length && opened && lastRead && !lastRead.command
            && ((waiting.travelCursor && lastRead.inputEnd === keys.length - 1)
                || (nextKey === keys.length - 1 && gameGlobals(opened.program.environment)('program_state','struct sinfo').gameover));
        // A provisional branch can need its own redo runtime. Drop the extra module tip before launching another game.
        if (alternateRuntime?.navigationOnly || (alternateRuntime?.scope && redoRuntime?.opened && alternateRuntime.opened !== redoRuntime.opened))
            alternateRuntime = undefined;
        opened = retry = checkedRead = undefined;
        invalidateRetry();
        const point = history[position];
        // Parking during a binary-file replay allocates another checkpoint and can force the same replay again.
        if (!rebuildSave && editorFrames && point && (point.end === keys.length - 1 || editorFrames.length))
            checkedRead = { command: true, frame: point.frame, rng: point.rng, offset: point.end, park: true, optional: true };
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
        const pointBeforeWrite = replayPointForInput(!!promptRead);
        if (pointBeforeWrite && promptRead) checkedRead = promptRead;
        // A checkpoint may already have consumed a bones file present at launch.
        const disk = pointBeforeWrite?.disk ?? initialFiles;
        const reserve = !preparedModules && savedTableSizes;
        try {
            opened = launch(readKey, disk, false, reserve || typeCounts, baseline);
        } catch (error) {
            // If the saved reservation fails, obtain sizes from the actual
            // module declarations through the normal two-launch restore.
            if (!reserve) throw error;
            savedTableSizes = undefined;
            opened = launch(readKey, disk, false, typeCounts, baseline);
        }
        // Fresh runtimes have independent writable files but the same installed assets.
        baseline = opened.baseline;
        // The adapter consumes shadow colors and discards stdout.
        opened.program.terminal.services.shadowColorsOnly = true;
        const env = opened.program.environment;
        // Command checkpoints copy the free ranges and retain no allocator aliases.
        env.memory.privateFreeList = true;
        extensionIndex = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        let restoringReplayPoint = false;
        env.replayingPastFrame = () => !restoringReplayPoint && nextKey < keys.length && !(checkedRead && nextKey === (checkedRead.offset ?? keys.length - 1));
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
        env.filesystem.onChange = path => {
            if (path === '/rng.log') return;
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
        if (pointBeforeWrite) {
            nextKey = pointBeforeWrite.prefix.length;
            extensionIndex = pointBeforeWrite.extensionIndex;
            try {
                restoringReplayPoint = true;
                env.startupGlyphMemo = () => startupGlyphMemo;
                const frame = restoreLivesnap(opened.program, pointBeforeWrite.parts, pointBeforeWrite.record);
                restoringReplayPoint = false;
                if (env.booleanOptionValues() !== pointBeforeWrite.booleanOptions)
                    throw new Error('Replay checkpoint changed boolean options');
                if (frame.screen !== pointBeforeWrite.frame.screen
                    || !frame.cursor.every((value, i) => value === pointBeforeWrite.frame.cursor[i]))
                    throw new Error('Replay checkpoint changed the displayed frame');
                if (snapshotFiles() !== pointBeforeWrite.disk) {
                    env.restoreFiles(pointBeforeWrite.disk);
                    if (snapshotFiles() !== pointBeforeWrite.disk)
                        throw new Error('Replay checkpoint changed persistent files');
                }
                // Startup reads the launch configuration before the saved options file is reinstated.
                if (pointBeforeWrite.optionsFile) env.filesystem.writeFile(optionsPath, pointBeforeWrite.optionsFile);
                undoKeyBindings(env, pointBeforeWrite.keyBindings);
                undoLightState(env, pointBeforeWrite.lightState);
                Object.assign(gameGlobals(env)('go'), pointBeforeWrite.pendingVisuals);
                files = pointBeforeWrite.disk;
                env.state('rnd').rng_call_count = pointBeforeWrite.rng;
                for (const [id, value] of pointBeforeWrite.markers)
                    moduleScope.installed.writeState(id, '__host_enabled', value);
                env.restoreReflections?.(pointBeforeWrite.reflections);
            } catch (error) {
                // A temporary display mismatch can be confined to one checkpoint.
                replayPoints = tryEarlierPoint && !(error instanceof ExtensionWait)
                    ? replayPoints.filter(point => point !== pointBeforeWrite) : [];
                if (error instanceof ExtensionWait) throw error;
                return restartNative(false);
            }
            alteredAllocationLayout = true;
            // Capture the restored branch boundary before the next module callback.
            if (knownSelection && nextKey === branchStart && nextKey === history[position].end)
                throw reachedRestoredCommand;
            return resumeCommand();
        }
        if (checkpoint) return enterCheckpoint(false, reuseNames);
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
            const cursor = opened?.program.environment.resumePositionInput;
            if (!finishTurn && !resumingHook && previousPhase === 'prompt' && cursor?.finishTravel && !usesExtensions())
                finishTurn = cursor.finishTravel(recorderKey(keys.charCodeAt(keys.length - 1)));
            if (finishTurn) status = runHistoricalCommands(finishTurn);
            // A newer portable checkpoint can skip a long replay from the retained native command.
            else if (!resumingHook && previousPhase === 'command' && preferReplayPoint()) status = restart();
            else if (resumingHook || (previousPhase === 'command' && opened)) {
                const point = history[position];
                // Counts and extended commands can navigate without making a move.
                const key = keys[nextKey], env = opened.program.environment;
                if (!resumingHook && (!retry || usesExtensions() || ++commandsSinceCapture >= 4
                    || (point?.options.enabled && nextKey === point.end && keys.length === nextKey + 1
                        && (startsCount(point, key)
                            || (env.commandBindingChanges?.size ? boundCommand(env, recorderKey(key.charCodeAt(0))) : key) === '#')))) {
                    commandsSinceCapture = 0;
                    // Replay can start at an earlier checkpoint than the requested boundary.
                    const {prior, checkpoint} = checkedRead ?? {};
                    retry = checkpoint && prior.end === nextKey && commandAt(prior) === checkpoint
                        ? checkpoint.restore : captureCommand(opened.program);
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
        const turn = Number(env.ctypes.getField('struct instance_globals_saved_m',
            env.requireGlobal('svm'), 'moves', 'long'));
        const animationFrames = frames.filter(entry => entry.animation).map(decodeFrame);
        const point = history[position], rng = env.state('rnd').rng_call_count;
        const unchanged = !preview && phase === 'prompt' && turn === point?.turn
            && !bytes?.length && !animationFrames.length && rng === point.rng;
        if (unchanged && position === history.length - 1 && branchStart === null
            && point.options.enabled && env.resumeCountInput && retry && retryOffset === point.end
            && extensionIndex === retryExtensionIndex && (!storage || (files ??= snapshotFiles()) === point.files)) {
            const prefix = keys.slice(point.end), last = extensionCalls[extensionIndex - 1];
            if ((point.options.numberPad ? /^n[0-9]{0,9}$/ : /^[0-9]{1,9}$/).test(prefix)) {
                if (tipCounts?.point !== point || tipCounts.scope !== moduleScope || tipCounts.index !== extensionIndex || tipCounts.last !== last)
                    tipCounts = {point, scope:moduleScope, index:extensionIndex, last, frames:new Map()};
                if (tipCounts.frames.size < 16) tipCounts.frames.set(prefix, frame);
            }
        }
        if (editorFrames) {
            const length = keys.length - point.end;
            if (unchanged && length === editorFrames.length + 1 && length <= 20
                && (keys[point.end] === '#' || env.resumeLineInput?.extendedCommand || env.resumeCountInput)
                && (!storage || (files ??= snapshotFiles()) === point.files))
                editorFrames.push(frame);
            else editorFrames = undefined;
        }
        if (phase === 'command') {
            tipCounts = undefined;
            if (branchStart !== null) {
                nextDeparture = branchStart;
                retainedEnd = position ? branchStart : keys.length;
                if (replayPoints[0]?.prefix.length > branchStart) {
                    replayPoints = replayPoints.filter(point => point.prefix.length <= branchStart);
                    // Short same-level forks can reuse native history until the next periodic save.
                    const replace = knownSelection && !replayPoints.length && (!position
                        || timeline.length - branchStart >= 128
                        || redoCalls?.findLast(call => call.key === 'event:level_travel')?.offset > branchStart);
                    nextPeriodic = branchStart + (replace ? 0 : 128);
                }
                for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
                conductMarks.add(branchStart);
                trimCommands(branchStart);
                // A branch at the history floor supersedes every older spaced checkpoint.
                if (!position && recentCommands.has(point))
                    spacedCommands = new Map([[point, recentCommands.get(point)]]);
                while (history.length > position + 1) forgetPoint(history.pop());
                if (alternateRuntime && ((alternateRuntime.scope && alternateRuntime.scope !== moduleScope)
                    || !history.includes(alternateRuntime.point))) alternateRuntime = undefined;
                branchStart = null;
                redoRuntime = redoCalls = redoScope = undefined;
            }
            if (alternateRuntime?.navigationOnly) alternateRuntime = undefined;
            timeline = keys;
            if (storage && files === undefined) files = snapshotFiles();
            const boundary = { end: keys.length, turn, frame, files, rng, options: env.undoOptions() };
            if (cancelled && position >= 0) {
                if (retainedEnd === point.end) {
                    retainedEnd = boundary.end;
                    retry = undefined;
                }
                forgetPoint(point);
                history[position] = boundary;
            } else {
                history.push(boundary);
                if (history.length > limit + 1) forgetPoint(history.shift());
                position = history.length - 1;
            }
        }
        return { phase, turn, screen, rng: bytes?.length ? canonicalRng(new TextDecoder().decode(bytes)) : [],
            animationFrames };
    }

    const observation = await advance();
    return {
        observation,
        session: {
            step(key) {
                if (closed || phase === 'terminal') throw Error('NetHack session has ended');
                if (typeof key !== 'string' || key.length !== 1) throw TypeError('Expected one key');
                // Dismissing a post-cancel message can replay the same move.
                if (phase === 'command') cancelled = false;
                // A repeated count at the same tip can navigate without materializing the discarded command.
                const tip = history[position];
                let savedCount = false;
                if (tipCounts && tipCounts.point === tip && position === history.length - 1 && tipCounts.scope === moduleScope
                    && tipCounts.last === extensionCalls[tipCounts.index - 1] && branchStart === null && !parked
                    && checkedRead?.offset === tip.end) {
                    const prefix = keys.slice(tip.end), frame = tipCounts.frames.get(prefix + key);
                    if (frame) {
                        keys += key;
                        phase = 'prompt';
                        return restoredObservation(tip, frame);
                    }
                    savedCount = tipCounts.frames.has(prefix);
                }
                if (pendingSpaces.length) {
                    const head = pendingSpaces[0], offset = keys.length - pendingSpaces.length;
                    const stays = (key === '>' && head.wait.nextPageStays) || (key === '.' && head.wait.selectAllStays);
                    if (stays || head.wait.rejects?.(recorderKey(key.charCodeAt(0)))) {
                        if (!stays) head.wait.ring();
                        keys = keys.slice(0,offset) + key + keys.slice(offset);
                        nextKey++;
                        return {...head.observation,rng:[],animationFrames:[]};
                    }
                    const code = recorderKey(key.charCodeAt(0));
                    if (head.wait === disclosureAnswer && 'ynYN \n'.includes(String.fromCharCode(code)))
                        disclosureAnswer.previewKey = String.fromCharCode(code);
                    if (head.kind && (code === 10 || code === 27 || code === 32))
                        dismissals[head.kind] = code === 27 || head.kind === 'inventory' ? String.fromCharCode(code) : undefined;
                    const defaultPrediction = head.predicted === head.wait.previewKey;
                    // The unobserved cancellation flag belonged to a now-destroyed
                    // read-only window. Preserve the actual tty response and input tape.
                    const closedPage = defaultPrediction && pendingSpaces.length === 1 && pendingPhase === 'command'
                        && head.wait.page?.destroyed && (code === 10 || code === 27) && head.wait.acknowledge(code);
                    // The file reader only tests for Escape between pages. The next
                    // wait in that window resets morc before reading another key.
                    const page = head.wait.page;
                    const pageReturn = defaultPrediction && code === 10 && page?.file && page.destroyed === undefined
                        && pendingSpaces[1]?.wait.page?.window === page.window;
                    // The next message or endgame text page resets morc. At a map cursor, retain the actual menu key.
                    const cursorAfterMenu = pendingSpaces.length === 1 && pendingPhase === 'prompt' && !!waiting.travelCursor;
                    const menuSpace = defaultPrediction && code === 32 && (pendingSpaces[1]?.wait.message || cursorAfterMenu
                        || (head.endgameMenu && pendingSpaces[1]?.wait.page?.file === false))
                        && head.wait.acceptMenuSpace?.(cursorAfterMenu);
                    const acknowledged = menuSpace || pageReturn || (defaultPrediction && head.wait.acceptMessageReturn?.(code));
                    const sameKey = code === head.predicted.charCodeAt(0);
                    if ((sameKey && key !== head.predicted) || closedPage || acknowledged) {
                        keys = keys.slice(0,offset) + key + keys.slice(offset+1);
                    }
                    if (sameKey || closedPage || acknowledged) {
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
                    if ((page || head.kind === 'inventory' || head.kind === 'message' || head.wait === decline) && retryOffset <= offset && rewindCommand(true)) {
                        keys = keys.slice(0,offset) + key;
                        pendingSpaces.length = 0;
                        pendingPhase = undefined;
                        checkedRead = head.read;
                        files = undefined;
                        return advance(true);
                    }
                    if (replayPoints.length && position === history.length - 1
                        && (head.wait === disclosureAnswer || head.kind === 'message' || head.endgameMenu || (!knownSelection && cursorAfterMenu)))
                        discardedPrompt = { ...head.read, offset };
                    discardPending();
                    phase = 'prompt';
                }
                allowPreview = true;
                const undo = controlUndo(key, savedCount);
                if (undo && position === 0 && phase === 'command') return restoredObservation(history[0]);
                if (undo) {
                    if (phase === 'prompt' && !parked) rememberEditor(keys.slice(tip.end) + key, -undo);
                    return restore(-undo);
                }
                // Defer periodic saves while a count can still become Undo.
                if (phase === 'command' && !(tip.options.enabled && startsCount(tip, key))) rememberReplayPoint({key});
                // Replay the cached digits and the new key together only after ruling out Undo.
                if (savedCount) phase = 'command';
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
                    else opened = undefined;
                }
                return advance();
            },
            async exportLivesnap() {
                if (closed || phase !== 'command') throw Error('Livesnap requires a command boundary');
                const point = history[position], token = point.exportToken ??= Symbol();
                const previous = exportedPoints.get(token);
                if (previous) return JSON.parse(previous);
                const exact = replayPoints.find(saved => saved.exportToken === token);
                function copy(text) {
                    if (exportSize + text.length <= 2 * exportBudget) {
                        exportedPoints.set(token, text);
                        exportSize += text.length;
                    }
                    return JSON.parse(text);
                }
                if (exact) return copy(JSON.stringify(exact.record));
                if (parked) {
                    parked = false;
                    if (!checkedRead) opened = undefined;
                }
                if (opened && nextKey !== keys.length) {
                    // Advance the retained command to the requested history point.
                    const target = checkedRead;
                    const run = preferReplayPoint() ? restart : resumeCommand;
                    checkedRead = lastRead = undefined;
                    const preview = allowPreview;
                    allowPreview = false;
                    try {
                        run();
                    } catch (error) {
                        if (error instanceof ExtensionWait) await error.ready;
                        else if (error !== waiting) throw error;
                    } finally { allowPreview = preview; }
                    if (nextKey !== keys.length || !target || !lastRead
                        || !matchesBoundary(target, lastRead.command, lastRead.frame, lastRead.rng)) {
                        alternateRuntime = opened = undefined;
                    }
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
                const serialized = serializeLivesnap(opened.program, config, { inputSequence: BigInt(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + BigInt(keys.length),
                    screen: decodeFrame(point.frame) });
                if (serialized.length <= exportBudget) {
                    for (const [prior, text] of exportedPoints) {
                        if (exportSize + serialized.length <= 2 * exportBudget) break;
                        exportedPoints.delete(prior);
                        exportSize -= text.length;
                    }
                    rememberReplayPoint({exportedText:serialized});
                }
                return copy(serialized);
            },
            close() {
                if (closed) return;
                if (storage) {
                    const state = pendingSpaces.length ? pendingSpaces[0].files
                        : phase === 'command' || parked || !opened || nextKey !== keys.length
                            ? history[position].files : snapshotFiles();
                    storage.setItem(stateKey, state);
                }
                closed = true;
                invalidateRetry();
                // A suspended map cursor can keep the native game alive through its completion callback.
                delete waiting.travelCursor;
                pendingSpaces.length = 0;
                pendingPhase = discardedPrompt = undefined;
                history.length = 0;
                exportedPoints.clear();
                replayPoints = [];
                checkpoint = saved = config = identities = callbackHistory = startupGlyphMemo = undefined;
                conductMarks.clear();
                extensionCalls.length = 0;
                alternateRuntime = redoRuntime = redoScope = redoCalls = parked = editorFrames = tipCounts = undefined;
                moduleScope = opened = knownSelection = preparedModules = pendingModuleRestore = launch = initialFiles = baseline = storage = files = retry = lastRead = checkedRead = undefined;
                timeline = keys = '';
            }
        }
    };
}
