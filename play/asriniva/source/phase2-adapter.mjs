import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH, shouldPersistGameFile } from './js/wasm-replay-support.js';
import { captureCommand } from './js/nethack/command-checkpoint.js';
import { CExit } from './js/nethack/functions.js';
import { rngArgument } from './js/nethack/native/rng-output.js';
import { decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture, serializeLivesnap } from './js/nethack/livesnap-export.js';
import { undoVisualState } from './js/nethack/livesnap-queues.js';
import { boundCommand, undoKeyBindings } from './js/nethack/livesnap-options.js';
import { snap } from './js/nethack/livesnap-state.js';
import { stripPrivateExtensions } from './js/nethack/livesnap-extensions.js';

import { createCallbackHistory, canReplayEffect } from './js/nethack/extension-callback-history.js';
import { attachExtensionSave } from './js/nethack/extension-save.js';
import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

// V8 otherwise grows the young generation to about 128 MiB of resident
// memory during the first launch. Keeping its initial size leaves that
// headroom under the judge's process memory limit at no measured cost in play.
const fixedYoungGeneration = '--semi-space-growth-factor=1';
if (globalThis.process?.versions?.node) (await import('node:v8')).setFlagsFromString(fixedYoungGeneration + ' --expose-gc');
// A closed game leaves hundreds of MiB of garbage and freed V8 pages
// resident until a much later collection. The judge runs sessions one
// after another in one process, so close collects and returns them.
const releaseMemory = globalThis.process?.versions?.node && (await import('node:vm')).runInNewContext('globalThis.gc');

// initoptions runs before any saved or module types are installed. Only
// pointer-free built-in glyph names survive the runtime that computed them.
const startupGlyphMemo = {};
const stateKey = 'vfs:/teleport-standalone-state.json';
const resumableEndTurnActions = new Set(['stateWrite', 'rn2', 'displayRn2', 'step', 'shove', 'pline', 'reflect', 'unreflect', 'setDescription', 'reveal', 'setStructure']);

export async function importLivesnap(record, config = record?.config, context) {
    const [checkpoint, launch] = structuredClone([record, config]);
    return openSession(launch, context, checkpoint, validateLivesnap(checkpoint, launch, {ownedLevels:true}));
}

export function createSession(config, context) {
    return openSession(structuredClone(config), context);
}

// Tests and tools can read the full record, including port-private extensions.
export const fullExport = Symbol('full Livesnap export');

// Keep the public methods outside the game scope. A caller can retain
// any of them after close without keeping the game or its history alive.
function sessionHandle(game) {
    const full = () => game ? game.exportLivesnap() : Promise.reject(Error('Livesnap requires a command boundary'));
    return {
        step(key) {
            if (!game) throw Error('NetHack session has ended');
            return game.step(key);
        },
        exportLivesnap() {
            return full().then(stripPrivateExtensions);
        },
        [fullExport]: full,
        close() {
            if (!game) return;
            game.close();
            game = undefined;
            releaseMemory?.({type: 'major', execution: 'sync', flavor: 'last-resort'});
        }
    };
}

// History stores the view at each command boundary, including zero-turn moves.
// position selects a view. Its end indexes the committed input in timeline.
// keys also includes any unfinished command, and nextKey is the runtime's
// read cursor, which can lag behind that view after navigation.
//
// step handles the direct Undo key. The game calls onHistoryCommand for
// extended commands. Both use restore to select the view. restoreRuntime
// catches up before play or an uncached export, or immediately for file changes.
// A native command checkpoint belongs to one runtime. When it cannot be
// restored, restart can load a portable LiveSnap and replay the remaining keys.
// attachExtensions journals module calls so a retry can reuse their answers.
//
// On a fork, readKey applies the conduct mark before game code sees the key.
// Only observationAtBoundary commits the fork and drops the old Redo points.
// Cancelling the extended command while Redo is available restores the view.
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
    function forgetPoint(point) {
        point.editor = undefined;
        exportedPoints.delete(point);
        // A command checkpoint belongs to exactly one history boundary.
        // A parked game can also hold a copy of the same boundary.
        checkpoints.delete(point);
        spareGame?.commands.delete(point);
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
    let retry, lastRead, checkedRead;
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
    let spareGame;
    // Before the first command the player may still select a module.
    const usesExtensions = () => activeEnv().extensions.installed
        || (position < 0 && config.jsModules?.length);
    // Keep the active and parked games until their last possible restore.
    const runtimes = new Set();
    function discardRuntime(keep) {
        for (const game of runtimes) {
            if (!closed && [keep, spareGame?.opened, redoRuntime?.opened, pendingModuleRestore].includes(game)) continue;
            const {memory} = game.program.environment;
            memory.buffer.resize(0);
            memory.commandPages = memory.allocationLog = undefined;
            memory.live.clear();
            runtimes.delete(game);
        }
        opened = keep;
    }
    function invalidateRetry() {
        retry = undefined;
        if (opened) activeEnv().luaLookupUndo = undefined;
        checkpoints.clear();
    }
    function rememberCommand(point, command) {
        retry = command ?? {restore:captureCommand(opened.program), offset:nextKey, extensionIndex};
        alteredAllocationLayout = true;
        if (point?.end === nextKey) checkpoints.set(point, retry);
    }
    class DeferredCallback {}
    let pendingPhase, discardedPrompt, insideEditor = false, allowPreview = true;
    function discardPending() {
        pendingPhase = spareGame = undefined;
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
    let journal = [], redoCalls, redoScope, redoRuntime;
    let moduleScope = {}, selection, preparedModules, pendingModuleRestore, extensionIndex = 0;
    const callbackHistory = createCallbackHistory();
    function lastCall(index = extensionIndex) { return journal[index - 1]; }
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
            if (!preparedModules) {
                const selected = catalogue.enabledConfig();
                if (!selected.length) return;
                selection = { prefix: keys.slice(0, nextKey), selected };
                const importing = savedTableSizes ? opened : undefined;
                suspend(buildExtensionImports(selected).then(modules => {
                    preparedModules = modules;
                    if (!closed) pendingModuleRestore = importing;
                }));
            }
            // Imported namespaces own the callback closures and their journal.
            if (moduleScope.namespaces !== preparedModules)
                moduleScope = {namespaces:preparedModules, entries:[], history:callbackHistory};
            catalogue.install(preparedModules, env, moduleScope);
            preparedModules = undefined;
        };
        env.isExtensionSuspension = error => error === waiting || error instanceof ExtensionWait;
        env.runExtensionBoundary = (key, execute, replay) => {
            if (pendingSpaces.length) {
                const paused = new DeferredCallback();
                if (key === 'event:end_turn' && pendingSpaces[0].group === 'inventory') paused.deferEndTurn = true;
                if (key === 'event:level_travel' && branchStart === null && !journal[extensionIndex] && !moduleScope.entries[extensionIndex]) {
                    paused.canResumeArrival = true;
                    paused.invoke = () => env.runExtensionBoundary(key, execute, replay);
                }
                throw paused;
            }
            const index = extensionIndex++;
            let entry = journal[index];
            const first = !entry || entry.key !== key || entry.offset !== nextKey;
            if (first) {
                journal.length = index;
                // Capture the next departure before a restart has to repeat this level builder.
                if (key.startsWith('level:')) nextDeparture = 0;
                entry = {key, offset: nextKey};
                // A later callback cannot reconstruct a missing earlier one.
                if (index && !lastCall(index)?.callback) entry.callback = false;
                else callbackHistory.resumeBudget(journal);
                journal.push(entry);
            }
            // The abandoned future may have changed private JS variables.
            // Reconstruct them from the inputs to each accepted callback.
            if ((moduleScope.entries[index] || Object.hasOwn(entry,'value')) && moduleScope.entries[index] !== entry) {
                function restartScope() {
                    if (!redoScope && spareGame?.scope) spareGame = undefined;
                    if (moduleScope === redoScope && checkpoints.size) {
                        // This input may still cancel or redo. Keep the original
                        // runtime and its checkpoints together until it commits.
                        redoRuntime = { opened, checkpoints };
                        opened = undefined;
                        checkpoints = new Map();
                    }
                    rebuildingScope = true;
                    moduleScope = {};
                    journal = [];
                    invalidateRetry();
                }
                // A shared runtime can rewind the pending command on the same
                // native checkpoint after its callback table has been replaced.
                const prefix = journal.slice(0, index);
                // At the tip a no-op history command can also leave private module state ahead of the game.
                if ((moduleScope === redoScope || (first && !redoScope && position >= 0 && atTip()))
                    && !moduleScope.dynamicRegistration && retry && activeEnv() === env
                    && retry.offset === current().end && selection && prefix.length === index
                    && prefix.every((call, i) => call === moduleScope.entries[i] && call.callback
                        && call.value && (call.key.startsWith('level:') || call.value.ops.every(canReplayEffect)))) {
                    const original = moduleScope;
                    suspend(buildExtensionImports(selection.selected).then(namespaces =>
                        catalogue.reconstruct(original, namespaces, prefix, identities ?? env.savedExtensionState)).then(fresh => {
                        if (redoScope) redoRuntime = { shared: catalogue, opened };
                        // Reconstruction verified this callback prefix and shared the checkpoint's state maps.
                        if (!redoScope && spareGame?.scope) {
                            const count = spareGame.extensionIndex;
                            if (spareGame.scope === original && count <= index && spareGame.last === prefix[count - 1]) {
                                spareGame.scope = fresh;
                                spareGame.navigationOnly = true;
                            } else spareGame = undefined;
                        }
                        moduleScope = fresh;
                    }, restartScope));
                }
                restartScope();
                suspend(Promise.resolve());
            }
            moduleScope.entries[index] = entry;
            if (Object.hasOwn(entry, 'value')) return replay(entry.value);
            // Reserve the parent slot first. A native effect can call another
            // listener and suspend before this listener has completed.
            // A flat listener that completed in this native game already applied
            // these effects. A resumed prompt or nested listener requires replay.
            const canResume = allowed => () => first && activeEnv() === env
                && extensionIndex === index + 1 && entry.value?.ops.every(op => !op.failed && allowed(op.name));
            suspend(Promise.resolve(execute(entry, callbackHistory)).then(value => { entry.value = value; }),
                key === 'event:end_turn' && canResume(name => resumableEndTurnActions.has(name)),
                key === 'event:level_travel' && canResume(name => name === 'stateWrite'), key);
        };
    }

    // A repeated history command has the same editor frames at the same history
    // point. Keep the current runtime parked until the input follows or leaves it.
    let editorFrames, parked = false;
    let replayPoints = [], nextDeparture = 0, nextPeriodic;
    // Each cache charges a shared document or editor frame once by identity.
    function budget(remaining = 12 * 1024 * 1024, field = 'json') {
        const seen = new Set();
        return (items, size = 0) => {
            remaining -= size;
            for (const item of items) if (!seen.has(item)) {
                seen.add(item);
                remaining -= item[field].length;
            }
            return remaining >= 0;
        };
    }
    function fitsExports(points) {
        const fits = budget();
        for (const point of points) if (!fits(point.shared.values(), point.size)) return false;
        return true;
    }
    // Module selection is final by the first command. Departures replace inactive levels.
    const documents = new WeakMap();
    // Given names, history and staged messages carry native spellings. Module state is JSON.
    const preserved = new Set(['givenName','history','stagedMessages','moduleState']);
    function ambiguous(text) {
        return text.includes('\uFFFD') && JSON.stringify(JSON.parse(text),
            (key,value) => preserved.has(key) ? undefined : value).includes('\uFFFD');
    }
    function capturePoint(point) {
        let previous;
        const shared = new Map();
        function share(id, source, build) {
            let doc = documents.get(source);
            if (!doc) {
                const json = JSON.stringify(build?.() ?? source);
                previous ??= [replayPoints[0], [...exportedPoints.values()].at(-1)];
                // A relaunched game can have equivalent levels with new identities.
                doc = previous.map(p => p?.shared.get(id)).find(d => d?.json === json) ?? {json,
                    ambiguous: id !== 'config' && ambiguous(json)};
                documents.set(source,doc);
            }
            shared.set(id,doc);
            return null;
        }
        const text = serializeLivesnap(opened.program, config, {share, screen:decodeFrame(point.frame),
            inputSequence:BigInt(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + BigInt(point.end)});
        // Exclude each null placeholder. Shared documents are charged separately.
        return {text, shared, size:text.length - 4 * shared.size};
    }
    function readPoint({text, shared}, portable) {
        const save = JSON.parse(text);
        for (const [id,doc] of shared) {
            const target = id === 'config' ? save : save.game.parts;
            target[id] = portable ? doc.value ??= JSON.parse(doc.json) : JSON.parse(doc.json);
            if (portable) documents.set(target[id],doc);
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
            if (!atTip() && nextKey >= replayPoints.at(-1)?.tip.end && !(selection && !position)) return;
            if ((!nextKey && !replayPoints.length) || (checkedRead?.prior !== tip && !matchesBoundary(tip, lastRead))) return;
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
        if (selection) {
            if (!store || (key && nextKey < (nextPeriodic ?? interval))) return;
        } else {
            if (!tip.undoKey) return;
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
            const rc = env.rcWrite, optionsFile = rc && env.filesystem.checkpointFile(rc.node);
            const disk = tip.files ?? snapshotFiles();
            // The public copy was parsed from this private, immutable boundary.
            const snapshot = exporting ?? exportedPoints.get(tip) ?? capturePoint(tip);
            // Reject lossy inactive levels before they can displace a usable replay point.
            if (snapshot.shared.values().some(doc => doc.ambiguous)) return;
            const keyBindings = undoKeyBindings(env), visualState = undoVisualState(env);
            // Each tracked binding retains a key, two command addresses, its layout and JS entry storage.
            const bindingSize = keyBindings.bindings.length + 16 + 96 * keyBindings.changes.length;
            const booleanOptions = env.booleanOptionValues(), size = snapshot.size + disk.length + (optionsFile?.bytes.length ?? 0) + bindingSize + visualState.byteLength + booleanOptions.length;
            if (ambiguous(snapshot.text)) return;
            // Public saves canonicalize this host marker even if the module changed it.
            const markers = (selection?.selected ?? []).map(({id}) => [id, structuredClone(store.readState(id, '__host_enabled'))]);
            const point = {...snapshot, size, disk, optionsFile, tip,
                markers,
                keyBindings, visualState, booleanOptions,
                reflections:env.captureReflections?.(), extensionIndex, last:lastCall()};
            if (!fitsExports([point])) return;
            // A verified fork may still cancel or Redo. Keep both sides until the branch commits.
            const retained = [point, ...replayPoints.filter(p => p.tip.end !== nextKey)]
                .sort((a, b) => b.tip.end - a.tip.end);
            // Space captures across history, including exports at the tip. Favor a requested rewind.
            while (!fitsExports(retained)) {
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
        return history.findLast(point => point.end <= end && commands.has(point));
    }
    // A level-file write can invalidate every checkpoint in the active game.
    // Keep one other runtime with its own files, Lua state and module host bindings.
    function retainRuntime() {
        const point = opened && nearest(Infinity);
        if (!point) return;
        const {extensionIndex} = checkpoints.get(point);
        // Keep earlier commands for partial Redo across this level boundary.
        return {opened, point, commands:checkpoints, ...selection && {extensionIndex, scope:moduleScope,
            hosts:moduleScope.hosts, recordStateWrite:moduleScope.recordStateWrite, last:lastCall(extensionIndex)}};
    }

    // Stored history and pending pages own only raw frames. Never retain caller-visible rows.
    function observe({turn, frame, phase = 'command', calls = [], animations}) {
        return {phase, turn, screen:decodeFrame(frame),
            rng:calls,
            animationFrames:animations?.map(decodeFrame) ?? []};
    }

    const levelTravel = call => call.key === 'event:level_travel';
    function longReplay(start, end, calls) {
        return end - start >= 128 || calls?.findLast(levelTravel)?.offset > start;
    }

    function commandCheck(point, prior) {
        return {...point, prior, optional:!prior, park:prior !== point};
    }

    // The saved boundary answers navigation and close directly. Consecutive
    // rewinds need only one native restore before play or an uncached export.
    let pendingOrigin;
    function restore(delta) {
        pendingOrigin ??= current();
        position = Math.max(0, Math.min(history.length - 1, position + delta));
        const point = current();
        keys = timeline.slice(0, point.end);
        parked = point.editor;
        editorFrames = [];
        // A changed options file is observable even between navigation commands.
        if (point.rc !== pendingOrigin.rc || point.rc !== activeEnv()?.rcWrite?.id) restoreRuntime();
        phase = 'command';
        return observe(point);
    }

    function restoreRuntime() {
        if (!pendingOrigin) return;
        const origin = pendingOrigin, point = current();
        pendingOrigin = undefined;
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
            journal = redoCalls;
            redoRuntime = redoCalls = redoScope = undefined;
        }
        // The navigation command may have called a module after the last retained move.
        while (journal.at(-1)?.offset > timeline.length)
            journal.pop();
        branchStart = null;
        const reusable = !rebuildSave && !rebuildingScope && !moduleScope.dynamicRegistration;
        // The last native checkpoint can precede the tip. If it is ahead of the
        // rewind target, Redo can restore it and replay the remaining callbacks.
        const keepTip = reusable && selection && origin === history.at(-1)
            && retry?.offset > point.end && extensionIndex === journal.length;
        retry = checkedRead = undefined;
        const alternate = spareGame;
        const resumeModule = reusable && alternate?.scope === moduleScope
            && alternate.last === lastCall(alternate.extensionIndex);
        const candidate = alternate && nearest(point.end, alternate.commands);
        const nearer = candidate && (nearest(point.end)?.end ?? -1) < candidate.end;
        // preferReplayPoint weighs portable saves after choosing the nearest live command.
        const switchRuntime = selection ? resumeModule && (candidate === point || nearer) : nearer;
        if (switchRuntime) {
            spareGame = retainRuntime();
            if (spareGame && alternate.navigationOnly) spareGame.navigationOnly = true;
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
        // Each failed or missing checkpoint falls back one retained command.
        for (let i = position; opened && i >= 0; i--) {
            const prior = history[i];
            if (!rewindCommand(checkpoints.get(prior))) continue;
            opened.program.terminal.frames.splice(0, Infinity, prior.frame);
            files = prior.files;
            checkedRead = commandCheck(point, prior);
            break;
        }
        if (!checkedRead && (switchRuntime || !parked)) {
            // Keep the newer game when Redo would otherwise replay a level crossing.
            const tip = keepTip && longReplay(point.end, origin.end, journal);
            if (switchRuntime) spareGame = undefined;
            else if (tip || !selection) {
                // Another Base rewind must not evict the exact full-Redo checkpoint.
                if (tip || alternate?.point !== history.at(-1))
                    spareGame = retainRuntime() ?? alternate;
                checkpoints = new Map();
            }
            discardRuntime();
        }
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
        navigation.delta = current().undoKey ? (action === 'undo' ? -count : count) : 0;
        // Cache the actual keystrokes only after the editor accepted navigation.
        if (editorFrames) rememberEditor(keys.slice(current().end), navigation.delta);
        throw navigation;
    }

    function rememberEditor(text, delta) {
        if (editorFrames?.length !== text.length - 1) return;
        const point = current();
        // Count shared prompt frames only once, newest sequence first.
        const fits = budget(32768, 'screen');
        const entry = {text, frames:editorFrames, delta};
        if (fits(editorFrames)) point.editor = [entry, ...(point.editor ?? []).filter(e => e.text !== text && fits(e.frames))];
    }

    const startsCount = (point, key) => point.numberPad ? key === 'n' : /^[0-9]$/.test(key);
    function controlUndo(point, key) {
        if (key !== point?.undoKey) return 0;
        const { numberPad } = point;
        if (phase === 'command') return 1;
        if (!parked && !activeEnv()?.resumeCountInput) return 0;
        const prefix = keys.slice(point.end);
        if (numberPad && prefix === 'n') return 1;
        const match = (numberPad ? /^n([0-9]+)$/ : /^([0-9]+)$/).exec(prefix);
        return match ? Number(match[1]) : 0;
    }

    function sameFrame({frame:a, turn}, b, moves) {
        return turn === Number(moves) && a.screen === b.screen && a.cursor.every((v, i) => v === b.cursor[i]);
    }

    // History points are always commands. Prompt reads have an explicit false flag.
    function matchesBoundary(target, read) {
        return read?.frame && (target.command ?? true) === read.command
            && target.rng === read.rng && sameFrame(target, read.frame, read.turn);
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
        const startupMore = position < 0 && env.extensions.installed && !journal.length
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
                && journal.every(entry => Object.hasOwn(entry,'value'))))) {
            editorFrames = undefined;
            if (storage) files ??= snapshotFiles();
            if (wait.page) env.pendingTextPage = wait.page;
            // The same command can prompt several times, with different dismissal keys.
            const group = inventory ? 'inventory' : wait.message ? (keys[current()?.end] ?? '') + pendingSpaces.length
                : base && wait !== disclosureAnswer && wait.previewKey === '\n' ? 'menu' : null;
            const predicted = dismissals[group] ?? wait.previewKey;
            pendingSpaces.push({ ...readView('prompt'), files, wait, choices, read:boundary, group, predicted,
                endgameMenu: group === 'menu' && !!env.globals.program_state.gameover });
            phase = 'terminal';
            keys += predicted;
        }
    }

    const atCheckedRead = () => nextKey === checkedRead?.end;
    function readKey(isCommand) {
        const { environment: env, terminal } = opened.program;
        // Keep a starting point when replaying to export or resume a restored command.
        const replaying = !retry && nextKey >= history[0]?.end
            && (phase === 'command' || (checkedRead?.park && nextKey < checkedRead.end));
        if ((rebuildingScope || replaying) && isCommand && nextKey < keys.length && env.lastScopeCheckpoint !== nextKey) {
            env.lastScopeCheckpoint = nextKey;
            throw historicalCommand;
        }
        const atEnd = nextKey === keys.length, checking = atCheckedRead();
        if (atEnd) rebuildingScope = false;
        env.resumingInputRead = false;
        const boundary = (atEnd || checking) && {end:nextKey, command:isCommand, turn:Number(env.globals.svm.moves),
            frame:terminal.frames.at(-1), rng:env.state('rnd').rng_call_count};
        if (checking) {
            const matches = matchesBoundary(checkedRead, boundary);
            const { park, optional } = checkedRead;
            checkedRead = undefined;
            if (!matches) {
                spareGame = undefined;
                if (!optional) throw retryFromLaunch;
            } else if (park) {
                env.rngCalls.length = 0;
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
        env.rngCalls.length = 0;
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
        if (rebuildingScope || !(selection ? moduleScope.installed : verifyPrompt || editorFrames || !atTip())) return;
        // A provisional branch shares input only through its fork. Committing
        // the branch removes later replay points before replacing the timeline.
        const end = branchStart ?? keys.length;
        return replayPoints.find(point => point.tip.end <= end
            && lastCall(point.extensionIndex) === point.last);
    }

    function preferReplayPoint() {
        if (rebuildSave || !checkedRead?.park) return false;
        const point = replayPointForInput();
        if (!point || point.tip.end > checkedRead.end) return false;
        const skipped = point.tip.end - nextKey;
        // Base checkpoints are spaced by input count. Skip a full interval even
        // when the target lies between two checkpoints.
        if (!selection) return skipped >= 128;
        return skipped >= 256 || (skipped >= 80 && point.tip === current())
            // Replaying several level changes can cost more than loading the newer checkpoint.
            || journal.slice(extensionIndex, point.extensionIndex)
                .filter(levelTravel).length >= 3;
    }

    function restart() { return runHistoricalCommands(restartNative); }
    function restartNative(tryEarlierPoint = true) {
        // Rebuild native saves from the original storage image and allocation order.
        const reuseNames = !rebuildSave;
        if (rebuildSave) replayPoints = [];
        // Check the prompt immediately preceding this key, including ordinary
        // menus and questions whose native checkpoint was invalidated.
        const promptRead = discardedPrompt ?? (!selection && replayPoints.length && opened
            && lastRead?.end === keys.length - 1 && !lastRead.command && lastRead);
        // A provisional branch can need its own redo runtime. Drop the extra module tip before launching another game.
        if (spareGame?.navigationOnly || (spareGame?.scope && redoRuntime?.opened && spareGame.opened !== redoRuntime.opened))
            spareGame = undefined;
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
        if (!preparedModules && selection && keys.startsWith(selection.prefix)) {
            if (moduleScope.namespaces) preparedModules = moduleScope.namespaces;
            else suspend(buildExtensionImports(selection.selected).then(modules => { preparedModules = modules; }));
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
        if (env.memory.stableBuffer) runtimes.add(opened);
        extensionIndex = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        let restoringReplayPoint = false;
        env.replayingPastFrame = () => !restoringReplayPoint && nextKey < keys.length && !atCheckedRead();
        // A session needs canonical draws. Standalone recorders keep the annotated file.
        env.rngCalls = [];
        env.state('rnd').observeDraw = (name, args, result) => {
            if (!env.replayingPastFrame()) env.rngCalls.push(name + '(' + rngArgument(args) + ')=' + (result | 0));
        };
        env.positionInputOffset = () => nextKey;
        env.onHistoryCommand = onHistoryCommand;
        files = undefined;
        env.memory.invalidateCommandRetry = env.invalidateCommandRetry = invalidateRetry;
        const fs = env.filesystem, optionsEntry = fs.FS.analyzePath(profile.configPath), optionsPath = optionsEntry.path;
        const maxUndoOptionsBytes = 64 * 1024;
        // A rewritten options file must keep its original inode.
        const initial = optionsEntry.object;
        if (initial?.type === 'file' && /^\/(home|nethack)\//.test(optionsPath) && initial.bytes.length <= maxUndoOptionsBytes)
            env.undoOptionsFile = initial;
        const dir = fs.root.children.get('nethack');
        const levelFile = node => node.type === 'file' && '/nethack/' + node.name !== optionsPath && !shouldPersistGameFile('/nethack/' + node.name);
        env.captureLevels = () => {
            const changed = env.rcWrite, {mtime,ctime} = dir, {nextInode} = fs;
            const files = new Map();
            const keep = node => files.set(node,fs.checkpointFile(node));
            if (env.undoOptionsFile) keep(env.undoOptionsFile);
            for (const node of dir.children.values()) if (levelFile(node)) keep(node);
            const maps = ['livesnapLevels','departedStashes'].map(key => [key,env[key] && new Map(env[key])]);
            return function restore() {
                if (env.restoreLevels === restore) return;
                env.rcWrite = changed;
                fs.nextInode = nextInode;
                Object.assign(dir,{mtime,ctime});
                for (const node of dir.children.values())
                    if (levelFile(node) && !files.has(node)) dir.children.delete(node.name);
                for (const [node,state] of files) {
                    fs.checkpointFile(node,state);
                    if (node !== initial) dir.children.set(node.name,node);
                }
                for (const [key,map] of maps) env[key] = map && new Map(map);
                env.restoreLevels = restore;
            };
        };
        fs.onChange = (path,node,created) => {
            if (path === '/rng.log') return;
            // Only newly created level files can be removed and reattached on Redo.
            env.restoreLevels = undefined;
            if (node === dir && created && levelFile(created)) return;
            const options = path === optionsPath, persistent = shouldPersistGameFile(path);
            if (!options && !persistent) return;
            const rc = env.undoOptionsFile;
            if (options && rc && node === rc && rc.bytes.length <= maxUndoOptionsBytes)
                retry = undefined;
            else {
                invalidateRetry();
                if (options || (rc && path === optionsEntry.parentPath && fs.FS.analyzePath(optionsPath).object !== rc))
                    env.undoOptionsFile = undefined;
            }
            // A persisted file contains the bytes but omits the live timestamps.
            // History retains the revision, never the live file node.
            if (options) env.rcWrite = {node, id:{}};
            if (/^\/nethack(?:\/|$)/.test(path)) {
                if (persistent) files = undefined;
                // New binary saves can contain allocation addresses.
                if (alteredAllocationLayout && !env.unpackingFile && /^\/nethack\/(?:save(?:\/|$)|bon[^/]*$)/.test(path)) rebuildSave = true;
            } else if (!options && path !== '/') env.changedExternalFile = true;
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
                const parts = validateLivesnap(record, config, {ownedLevels:true, documents});
                const frame = restoreLivesnap(opened.program, parts, record);
                restoringReplayPoint = false;
                if (env.booleanOptionValues() !== savedPoint.booleanOptions || !sameFrame(tip, frame, env.globals.svm.moves))
                    throw Error('Replay checkpoint changed options, turn or display');
                if (snapshotFiles() !== disk) {
                    env.restoreFiles(disk);
                    if (snapshotFiles() !== disk)
                        throw new Error('Replay checkpoint changed persistent files');
                }
                // Startup reads the launch configuration before the saved options file is reinstated.
                if (optionsFile) env.rcWrite = {node:fs.checkpointFile(initial,optionsFile), id:tip.rc};
                undoKeyBindings(env, savedPoint.keyBindings);
                undoVisualState(env, savedPoint.visualState);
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
            if (selection && nextKey === branchStart && nextKey === current().end)
                throw reachedRestoredCommand;
            return resumeCommand();
        }
        if (checkpoint) return enterCheckpoint();
        return opened.program.run(['-u', opened.name], { programName: 'nethack' });
    }

    function rewindCommand(command, discardReadFile = false) {
        if (!opened || !command?.restore(discardReadFile)) return false;
        nextKey = command.offset;
        extensionIndex = command.extensionIndex;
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
                if (!resumingHook) {
                    // Reuse a restored command or the checkpoint taken on an options write.
                    const prior = checkedRead?.prior ?? current();
                    rememberCommand(current(), prior?.end === nextKey ? checkpoints.get(prior) : undefined);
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
                if (rewindCommand(retry, true)) {
                    checkedRead = lastRead;
                    status = resumeCommand();
                } else status = restart();
            }
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            if (error instanceof DeferredCallback) return showPending(error);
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
                if (rewindCommand(retry)) {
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

    function readView(phase) {
        const {environment:env, terminal:{frames}} = opened.program;
        // A queued prompt or returned observation owns its draws from here on.
        const calls = env.rngCalls;
        env.rngCalls = [];
        return {phase, turn:Number(env.globals.svm.moves), calls,
            frame:frames.findLast(f => !f.animation), animations:frames.filter(f => f.animation)};
    }

    // Reveal the remaining prompt pages before resuming a callback or command.
    function showPending(resume) {
        pendingPhase = resume;
        phase = 'prompt';
        return observe(pendingSpaces[0]);
    }

    function observationAtBoundary() {
        if (rebuildSave) {
            replayPoints = [];
            discardPending();
            return advance();
        }
        if (pendingSpaces.length) return showPending(phase);
        const env = activeEnv(), view = readView(phase);
        const {turn, frame, calls, animations} = view;
        const point = current(), rng = env.state('rnd').rng_call_count;
        const unchanged = phase === 'prompt' && turn === point?.turn
            && !calls.length && !animations.length && rng === point.rng;
        // A first typed or counted Undo can repeat after Redo at this boundary.
        if (unchanged && point.undoKey && keys.length === point.end + 1) editorFrames = [];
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
                    const replace = selection && !replayPoints.length
                        && (!position || longReplay(branchStart, timeline.length, redoCalls));
                    nextPeriodic = replace ? branchStart : Math.min(branchStart + 128, selection ? Infinity : timeline.length);
                }
                // Keep the departure delay when we just captured this exact fork.
                if (replayPoints[0]?.tip !== point) nextDeparture = branchStart;
                for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
                conductMarks.add(branchStart);
                while (!atTip()) forgetPoint(history.pop());
                branchStart = null;
                redoRuntime = redoCalls = redoScope = undefined;
            }
            timeline = keys;
            if (storage) files ??= snapshotFiles();
            const cmd = env.globals.gc.Cmd;
            const boundary = { end: keys.length, turn, frame, files, rng, rc:env.rcWrite?.id,
                numberPad: cmd.num_pad, undoKey: env.undoEnabled() && (cmd.swap_yz ? '\x19' : '\x1a') };
            if (cancelled && position >= 0) {
                // The cancelled prompt replaces this boundary. Capture its new screen on departure.
                retry = undefined;
                forgetPoint(point);
                history[position] = boundary;
            } else {
                history.push(boundary);
                if (history.length > limit + 1) {
                    forgetPoint(history.shift());
                    // A portable save can supply several later commands. Retain
                    // the nearest one at or before the oldest reachable boundary.
                    while (replayPoints.at(-2)?.tip.end <= history[0].end) replayPoints.pop();
                }
                position = history.length - 1;
            }
            // Preserve the new files for immediate Undo and Redo after an options
            // write or module level change, before another command can capture them.
            if ((boundary.rc || selection && point) && !env.restoreLevels) rememberCommand(boundary);
            // The alternate game cannot supply a retained command once its tip expires.
            const alternate = spareGame;
            if (alternate && (alternate.navigationOnly || (alternate.scope && alternate.scope !== moduleScope)
                || !alternate.commands.has(alternate.point))) spareGame = undefined;
            if (runtimes.size > 1) discardRuntime(opened);
        }
        return observe(view);
    }

    // A rejected launch has no session to close and must not publish files.
    let observation;
    try { observation = await advance(); }
    catch (error) {
        closed = true;
        discardRuntime();
        throw error;
    }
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
                    const [{wait, choices, group, predicted, read, turn, frame, endgameMenu}, next] = pendingSpaces;
                    const offset = keys.length - pendingSpaces.length, code = recorderKey(key.charCodeAt(0));
                    const stays = (key === '>' && wait.nextPageStays) || (key === '.' && wait.selectAllStays);
                    if (stays || wait.rejects?.(code, choices)) {
                        if (!stays) wait.ring();
                        keys = keys.slice(0,offset) + key + keys.slice(offset);
                        // The read beyond the queued pages shifts with them.
                        if (lastRead?.end === nextKey) lastRead.end++;
                        nextKey++;
                        return observe({phase, turn, frame});
                    }
                    const response = String.fromCharCode(code);
                    if (wait === disclosureAnswer && 'ynYN \n'.includes(response))
                        disclosureAnswer.previewKey = response;
                    if (group && '\n\x1b '.includes(response))
                        dismissals[group] = code === 27 || group === 'inventory' ? response : undefined;
                    const defaultPrediction = predicted === wait.previewKey;
                    // The unobserved cancellation flag belonged to a now-destroyed
                    // read-only window. Preserve the actual tty response and input tape.
                    const closedPage = defaultPrediction && !next && pendingPhase === 'command'
                        && wait.page?.destroyed && (code === 10 || code === 27) && wait.acknowledge(code);
                    // The file reader only tests for Escape between pages. The next
                    // wait in that window resets morc before reading another key.
                    const page = wait.page;
                    const pageReturn = defaultPrediction && code === 10 && page?.file && page.destroyed === undefined
                        && next?.wait.page?.window === page.window;
                    // The next message or endgame text page resets morc. At a map cursor, retain the actual menu key.
                    const cursorAfterMenu = !next && pendingPhase === 'prompt' && !!waiting.travelCursor;
                    const menuSpace = defaultPrediction && code === 32 && (next?.wait.message || cursorAfterMenu
                        || (endgameMenu && next?.wait.page?.file === false))
                        && wait.acceptMenuSpace?.(cursorAfterMenu);
                    const acknowledged = menuSpace || pageReturn || (defaultPrediction && wait.acceptMessageReturn?.(code));
                    if (response === predicted || closedPage || acknowledged) {
                        if (key !== predicted) keys = keys.slice(0,offset) + key + keys.slice(offset+1);
                        pendingSpaces.shift();
                        if (next) return observe(next);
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
                    // Rejected keys shift the remaining predicted reads along the input tape.
                    read.end = offset;
                    if ((page || group || wait === decline) && retry?.offset <= offset && rewindCommand(retry, true)) {
                        keys = keys.slice(0,offset) + key;
                        pendingSpaces.length = 0;
                        pendingPhase = undefined;
                        checkedRead = read;
                        files = undefined;
                        return advance(true);
                    }
                    if (replayPoints.length && atTip()
                        && (!selection || wait === disclosureAnswer || wait.message || endgameMenu))
                        discardedPrompt = read;
                    discardPending();
                    phase = 'prompt';
                }
                allowPreview = true;
                const undo = controlUndo(tip, key);
                if (undo) {
                    if (!position && phase === 'command') return observe(tip);
                    if (phase === 'prompt' && !parked) rememberEditor(keys.slice(tip.end) + key, -undo);
                    return restore(-undo);
                }
                // A cached editor can navigate again without loading an intermediate game.
                if (parked) {
                    const text = keys.slice(tip.end) + key;
                    const match = parked.find(entry => entry.text.startsWith(text));
                    if (match) {
                        if (text === match.text) return restore(match.delta);
                        phase = 'prompt';
                        keys += key;
                        const frame = match.frames[text.length - 1];
                        editorFrames.push(frame);
                        return observe({phase, turn:tip.turn, frame});
                    }
                }
                restoreRuntime();
                // Defer periodic saves while a count can still become Undo.
                if (phase === 'command' && !(tip.undoKey && startsCount(tip, key))) rememberReplayPoint({key});
                if ((parked || phase === 'command') && !atTip()) {
                    branchStart = tip.end;
                    if (journal.length) {
                        redoCalls = journal;
                        redoScope = moduleScope;
                        journal = journal.filter(call => call.offset <= branchStart);
                    }
                }
                keys += key;
                if (parked) {
                    parked = false;
                    // Replay from the retained checkpoint through the verified editor boundary.
                    if (opened && checkedRead?.end === tip.end) phase = 'command';
                    else discardRuntime();
                }
                return advance();
            },
            async exportLivesnap() {
                if (phase !== 'command') throw Error('Livesnap requires a command boundary');
                const point = current();
                const previous = exportedPoints.get(point) ?? replayPoints.find(saved => saved.tip === point);
                if (previous) return readPoint(previous);
                restoreRuntime();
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
                                if (rebuildingScope && rewindCommand(retry)) {
                                    run = resumeCommand;
                                    continue;
                                }
                                opened = undefined;
                            }
                        } else if (error !== waiting) throw error;
                    } finally { allowPreview = preview; }
                    if (verify && (nextKey !== keys.length || !target || !matchesBoundary(target, lastRead)))
                        spareGame = opened = undefined;
                    verify = false;
                    run = !opened && restart;
                }
                const snapshot = capturePoint(point);
                if (fitsExports([snapshot]) && !rememberReplayPoint({exporting:snapshot})) {
                    exportedPoints.set(point,snapshot);
                    for (const prior of exportedPoints.keys()) {
                        if (fitsExports(exportedPoints.values())) break;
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
                discardRuntime();
            }
        })
    };
}
