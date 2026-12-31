import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH } from './js/wasm-replay-support.js';
import { captureCommand } from './js/nethack/command-checkpoint.js';
import { CExit } from './js/nethack/functions.js';
import { SdkAbortError } from './js/nethack/sdk-boundary.js';
import { rngArgument } from './js/nethack/native/rng-output.js';
import { decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture } from './js/nethack/livesnap-export.js';
import { snap } from './js/nethack/livesnap-state.js';

import { UndoHistory, rememberEditor, livesnapCache } from './js/nethack/undo-history.js';
import { trackUndoFiles, reinstateOptionsFile } from './js/nethack/undo-files.js';
import { PromptQueue } from './js/nethack/prompt-queue.js';
import { ExtensionJournal, ExtensionWait, DeferredCallback, countContent, countSavedContent, sameContent, isAnswered } from './js/nethack/extension-journal.js';
import { attachExtensionSave } from './js/nethack/extension-save.js';
import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

const STORAGE_KEY = 'vfs:/teleport-standalone-state.json';
const DEFAULT_HISTORY_MOVES = 100;
const LONG_REPLAY_KEYS = 128;
const MAX_EDITOR_KEYS = 20;
const CLOSE_GC_RSS_BYTES = 280 * 1024 * 1024;

// A closed heavy game can leave hundreds of MiB of garbage and freed V8 pages
// resident until a much later collection, and the judge runs sessions one after
// another in one process. Collect only when RSS is elevated.
const v8 = globalThis.process?.versions?.node && await import('node:v8');
v8?.setFlagsFromString('--expose-gc');
// By default V8 keeps the hidden classes of a finished or relaunched game for two
// more major collections, and their prototypes keep that whole game reachable.
v8?.setFlagsFromString('--retain-maps-for-n-gc=0');
const releaseMemory = v8 && (await import('node:vm')).runInNewContext('globalThis.gc');

function collectGarbage() {
    const rss = releaseMemory ? process.memoryUsage.rss() : 0;
    if (rss > CLOSE_GC_RSS_BYTES)
        releaseMemory({type: 'major', execution: 'sync', flavor: rss > 2 * CLOSE_GC_RSS_BYTES ? 'last-resort' : 'regular'});
}

// NetHack's own abort() (NH_abort, e.g. answering y to the wizard-mode
// "Dump core?") ends the process, like exit(0). A failed assertion still throws.
const processAborted = error => error instanceof SdkAbortError && error.message.startsWith('Aborted()');

// initoptions runs before any saved or module types are installed. Only
// pointer-free built-in glyph names survive the runtime that computed them.
const startupGlyphMemo = {};

export async function importLivesnap(record, config = record?.config, context) {
    const [checkpoint, launch] = structuredClone([record, config]);
    return openSession(launch, context, checkpoint, validateLivesnap(checkpoint, launch, {ownedLevels:true}));
}

export function createSession(config, context) {
    return openSession(structuredClone(config), context);
}

// Keep the public methods outside the game scope. A caller can retain
// any of them after close without keeping the game or its history alive.
function sessionHandle(session) {
    return {
        step(key) {
            if (!session) throw Error('NetHack session has ended');
            return session.step(key);
        },
        exportLivesnap() {
            return session ? session.exportLivesnap() : Promise.reject(Error('Livesnap requires a command boundary'));
        },
        close() {
            if (!session) return;
            session.close();
            session = undefined;
            collectGarbage();
        }
    };
}

// Stored history and pending pages own only raw frames. Never retain caller-visible rows.
function observe({turn, frame, phase = 'command', calls = [], animations}) {
    return {phase, turn, screen:decodeFrame(frame), rng:calls, animationFrames:animations?.map(decodeFrame) ?? []};
}

function readView({environment:env, terminal:{frames}}, phase) {
    // A queued prompt or returned observation owns its draws from here on.
    const calls = env.rngCalls;
    env.rngCalls = [];
    return {phase, turn:Number(env.globals.svm.moves), calls,
        frame:frames.findLast(f => !f.animation), animations:frames.filter(f => f.animation)};
}

const isLevelTravel = call => call.key === 'event:level_travel';
function isLongReplay(start, end, calls) {
    return end - start >= LONG_REPLAY_KEYS || calls.findLast(isLevelTravel)?.offset > start;
}

// History points are always commands. Prompt reads have an explicit false flag.
function matchesBoundary(expected, read) {
    return read?.frame && (expected.command ?? true) === read.command && expected.rng === read.rng
        && expected.turn === Number(read.turn) && expected.frame.screen === read.frame.screen
        && expected.frame.cursor.every((v, i) => v === read.frame.cursor[i]);
}

// One session owns the player's input and its Undo history. Native games come
// and go: any of them can be rebuilt by replaying inputTape from launch.
//
// step handles the direct Undo key. The game calls onHistoryCommand for
// extended commands. Both use restore to select a saved view. restoreRuntime
// catches up before play or an uncached export, or immediately for file changes.
// A native command checkpoint belongs to one runtime. When it cannot be
// restored, restart replays the input from launch or the imported record.
//
// On a fork, readKey applies the conduct mark before game code sees the key.
// Only observationAtBoundary commits the fork and drops the old Redo points.
// Cancelling the extended command while Redo is available restores the view.
async function openSession(config, { storage } = {}, checkpoint, saved) {
    const profile = phase2RecordingProfile(config);
    // Observations use the shadow screen. Raw terminal output need not survive Undo.
    const launch = await prepareRecorderLaunch(config, profile, DEFAULT_RECORDING_EPOCH, {stdout() {}}, true);
    const initialFiles = storage?.getItem(STORAGE_KEY);
    const exportCache = livesnapCache(config, checkpoint);
    const history = new UndoHistory(config.historyLimit ?? DEFAULT_HISTORY_MOVES, point => {
        point.editor = undefined;
        exportCache.forget(point);
        // A command checkpoint belongs to exactly one history boundary.
        // An alternate runtime can also hold a copy of the same boundary.
        checkpoints.delete(point);
        alternateRuntime?.checkpoints.delete(point);
    });

    // The tape includes any unfinished command. The game's read cursor can lag
    // behind the selected view after navigation.
    let inputTape = '', readCursor = 0;
    let phase, terminalView, closed = false, cancelled = false;
    // Native reads unwind the C stack with one of these.
    const waiting = new Error('Waiting for a key');
    const retryFromLaunch = {}, reachedRestoredCommand = {}, navigation = {}, startupStage = {}, historicalCommand = Symbol();

    // Keep the active and alternate games until their last possible restore.
    const runtimes = new Set();
    let game, alternateRuntime;
    let checkpoints = new Map(), latestCheckpoint;
    // Keys typed before the first command rewind to the latest stage of startup.
    let startupCheckpoint;
    let lastRead, expectedBoundary, rewindOrigin;
    let files, alteredAllocationLayout = false, rebuildSave = false;
    const activeEnv = () => game?.program.environment;
    const snapshotFiles = () => JSON.stringify(activeEnv().captureFiles(game.baseline));

    // A repeated history command has the same editor frames at the same history
    // point. Answer from them until the input follows or leaves that command.
    let editorFrames, cachedEditor, insideEditor = false;

    let resumeAfterPrompts, allowPreview = true;
    const promptQueue = new PromptQueue(() => activeEnv().invoke('tty_nhbell'));
    const {prompts} = promptQueue;

    const journal = new ExtensionJournal();
    let selection, preparedModules, pendingModuleRestore, rebuildingScope = false;
    const savedModuleState = saved?.global.extensions?.[snap.modules];
    let savedContent = countSavedContent(saved, savedModuleState);
    // Before the first command the player may still select a module.
    const usesExtensions = () => activeEnv().extensions.installed
        || (!history.current && config.jsModules?.length);

    function discardRuntime(keep) {
        let freed = false;
        for (const runtime of runtimes) {
            if (!closed && [keep, alternateRuntime?.game, journal.redo?.game, pendingModuleRestore].includes(runtime)) continue;
            const {memory} = runtime.program.environment;
            memory.buffer.resize(0);
            memory.commandPages = memory.allocationLog = undefined;
            memory.live.clear();
            runtimes.delete(runtime);
            freed = true;
        }
        game = keep;
        if (freed && !closed) collectGarbage();
    }
    function invalidateCheckpoints() {
        latestCheckpoint = startupCheckpoint = undefined;
        checkpoints.clear();
    }
    const captureGame = () => ({restore:captureCommand(game.program), offset:readCursor, nextCall:journal.nextCall});
    function rememberCommand(point, existing) {
        latestCheckpoint = existing ?? captureGame();
        alteredAllocationLayout = true;
        if (point?.end === readCursor) checkpoints.set(point, latestCheckpoint);
    }
    function rewindCommand(command, discardReadFile = false) {
        if (!game || !command?.restore(discardReadFile)) return false;
        readCursor = command.offset;
        journal.nextCall = command.nextCall;
        return true;
    }
    // The predicted keys were never typed.
    function discardPrompts() {
        resumeAfterPrompts = alternateRuntime = undefined;
        inputTape = inputTape.slice(0, inputTape.length - prompts.length);
        prompts.length = 0;
        game = phase = undefined;
    }

    function attachExtensions(env) {
        const catalogue = env.extensions = createExtensionCatalogue(config.jsModules);
        attachExtensionSave(env, () => {
            // The final save needs the original allocation layout. Replay before serializing it.
            if (rebuildSave) throw retryFromLaunch;
        });
        env.prepareExtensions = () => {
            // Making the first level fills module tables that rewinding to role selection would clear.
            startupCheckpoint = undefined;
            if (catalogue.installed) return;
            if (!preparedModules) {
                const selected = catalogue.enabledConfig();
                if (!selected.length) return;
                selection = { prefix: inputTape.slice(0, readCursor), selected };
                const importing = savedContent ? game : undefined;
                throw new ExtensionWait(buildExtensionImports(selected).then(modules => {
                    preparedModules = modules;
                    if (!closed) pendingModuleRestore = importing;
                }));
            }
            // Imported namespaces own the callback closures and their journal.
            catalogue.install(preparedModules, env, journal.startScope(preparedModules));
            preparedModules = undefined;
        };
        env.isExtensionSuspension = error => error === waiting || error instanceof ExtensionWait;
        env.runExtensionBoundary = (key, execute, replay) => {
            if (prompts.length) throw deferCallback(key, () => env.runExtensionBoundary(key, execute, replay));
            const claimed = journal.claim(key, readCursor), {call, index} = claimed;
            const executed = journal.scope.entries[index];
            // The abandoned future may have changed private JS variables.
            // Reconstruct them from the inputs to each accepted callback.
            if ((executed || isAnswered(call)) && executed !== call) throw rebuildScope(env, claimed);
            journal.scope.entries[index] = call;
            if (isAnswered(call)) return replay(call.value);
            // The parent slot is reserved. A native effect can call another
            // listener and suspend before this listener has completed.
            const result = execute(call, journal.callbacks);
            if (result && typeof result.then !== 'function' && result.sync) {
                call.value = result.value;
                return result.value.result;
            }
            throw journal.waitFor(result, claimed, () => activeEnv() === env);
        };
    }
    function deferCallback(key, invoke) {
        const deferred = new DeferredCallback();
        if (key === 'event:end_turn' && prompts[0].group === 'inventory') deferred.deferEndTurn = true;
        if (key === 'event:level_travel' && history.branchStart === null
            && !journal.calls[journal.nextCall] && !journal.scope.entries[journal.nextCall]) {
            deferred.canResumeArrival = true;
            deferred.invoke = invoke;
        }
        return deferred;
    }
    function rebuildScope(env, {index, isNew}) {
        const {scope, redo} = journal;
        function replayFromLaunch() {
            if (!journal.redo && alternateRuntime?.scope) alternateRuntime = undefined;
            if (journal.scope === journal.redo?.scope && checkpoints.size) {
                // This input may still cancel or redo. Keep the original
                // runtime and its checkpoints together until it commits.
                Object.assign(journal.redo, {game, checkpoints, catalogue:undefined});
                game = undefined;
                checkpoints = new Map();
            }
            rebuildingScope = true;
            journal.clear();
            invalidateCheckpoints();
        }
        // A shared runtime can rewind the pending command on the same
        // native checkpoint after its callback table has been replaced.
        // A no-op history command, or undoing moves that called no module, leaves
        // no redo journal but can still leave private module state ahead of the game.
        const prefix = (scope === redo?.scope || (isNew && !redo && history.current))
            && !scope.dynamicRegistration && latestCheckpoint && activeEnv() === env
            && latestCheckpoint.offset === history.current.end && selection && journal.replayablePrefix(index);
        if (!prefix) {
            replayFromLaunch();
            return new ExtensionWait(Promise.resolve());
        }
        const catalogue = env.extensions;
        return new ExtensionWait(buildExtensionImports(selection.selected).then(namespaces =>
            catalogue.reconstruct(scope, namespaces, prefix, savedModuleState ?? env.savedExtensionState)).then(fresh => {
                if (journal.redo) Object.assign(journal.redo, {game, catalogue});
                // Reconstruction verified this callback prefix and shared the checkpoint's state maps.
                else if (alternateRuntime?.scope) {
                    const {nextCall, lastCall} = alternateRuntime;
                    if (alternateRuntime.scope === scope && nextCall <= index && lastCall === prefix[nextCall - 1]) {
                        alternateRuntime.scope = fresh;
                        alternateRuntime.navigationOnly = true;
                    } else alternateRuntime = undefined;
                }
                journal.scope = fresh;
            }, replayFromLaunch));
    }

    // A level-file write can invalidate every checkpoint in the active game.
    // Keep one other runtime with its own files, Lua state and module host bindings.
    function retainRuntime() {
        const point = game && history.nearest(Infinity, checkpoints);
        if (!point) return;
        const {nextCall} = checkpoints.get(point), {scope} = journal;
        // Keep earlier commands for partial Redo across this level boundary.
        return {game, point, checkpoints, ...selection && {nextCall, scope,
            hosts:scope.hosts, recordStateWrite:scope.recordStateWrite, lastCall:journal.calls[nextCall - 1]}};
    }
    // Resume the alternate game if it can restore a later command than the current one.
    function switchRuntime(point, reusable) {
        const alternate = alternateRuntime, {scope} = journal;
        const candidate = alternate && history.nearest(point.end, alternate.checkpoints);
        const sameModules = reusable && alternate?.scope === scope
            && alternate.lastCall === journal.calls[alternate.nextCall - 1];
        const isNearer = candidate && (history.nearest(point.end, checkpoints)?.end ?? -1) < candidate.end;
        if (selection ? !sameModules || (candidate !== point && !isNearer) : !isNearer) return false;
        alternateRuntime = retainRuntime();
        if (alternateRuntime && alternate.navigationOnly) alternateRuntime.navigationOnly = true;
        ({game, checkpoints} = alternate);
        if (sameModules) {
            // The module's saved API wrappers route through the current native host.
            scope.hosts = alternate.hosts;
            scope.recordStateWrite = alternate.recordStateWrite;
            activeEnv().extensions.useScope(scope);
        }
        alteredAllocationLayout = true;
        rebuildSave = false;
        lastRead = undefined;
        return true;
    }

    // The saved boundary answers navigation and close directly. Consecutive
    // rewinds need only one native restore before play or an uncached export.
    function restore(delta) {
        rewindOrigin ??= history.current;
        const point = history.move(delta);
        inputTape = history.committedInput.slice(0, point.end);
        cachedEditor = point.editor;
        editorFrames = [];
        // A changed options file is observable even between navigation commands.
        if (point.rc !== rewindOrigin.rc || point.rc !== activeEnv()?.rcWrite?.id) restoreRuntime();
        phase = 'command';
        return observe(point);
    }
    // A provisional command rebuilt its own callbacks. Recover the
    // original closures with their journal and native state.
    function abandonBranch({calls, scope, game:originalGame, catalogue, checkpoints:originalCheckpoints}) {
        if (journal.scope !== scope) {
            if (catalogue && game === originalGame) catalogue.useScope(scope);
            else {
                invalidateCheckpoints();
                game = catalogue ? undefined : originalGame;
                if (game) {
                    checkpoints = originalCheckpoints;
                    alteredAllocationLayout = true;
                }
            }
            journal.scope = scope;
        }
        journal.calls = calls;
        journal.redo = undefined;
    }
    function restoreRuntime() {
        if (!rewindOrigin) return;
        const origin = rewindOrigin, point = history.current, {points} = history;
        rewindOrigin = undefined;
        if (journal.redo) abandonBranch(journal.redo);
        // The navigation command may have called a module after the last retained move.
        journal.discardAfter(history.committedInput.length);
        history.branchStart = null;
        const reusable = !rebuildSave && !rebuildingScope && !journal.scope.dynamicRegistration;
        // The last native checkpoint can precede the tip. If it is ahead of the
        // rewind target, Redo can restore it and replay the remaining callbacks.
        const keepTip = reusable && selection && origin === points.at(-1)
            && latestCheckpoint?.offset > point.end && journal.nextCall === journal.calls.length;
        latestCheckpoint = expectedBoundary = undefined;
        const switched = switchRuntime(point, reusable);
        // Each failed or missing checkpoint falls back one retained command.
        for (let i = history.position; game && i >= 0; i--) {
            const prior = points[i];
            if (!rewindCommand(checkpoints.get(prior))) continue;
            game.program.terminal.frames.splice(0, Infinity, prior.frame);
            files = prior.files;
            expectedBoundary = {...point, prior, park:prior !== point};
            return;
        }
        if (!switched && cachedEditor) return;
        // Keep the newer game when Redo would otherwise replay a level crossing.
        const tip = keepTip && isLongReplay(point.end, origin.end, journal.calls);
        if (switched) alternateRuntime = undefined;
        else if (tip || !selection) {
            // Another Base rewind must not evict the exact full-Redo checkpoint.
            if (tip || alternateRuntime?.point !== points.at(-1))
                alternateRuntime = retainRuntime() ?? alternateRuntime;
            checkpoints = new Map();
        }
        discardRuntime();
    }

    function onHistoryCommand(action, count = 1) {
        const point = history.current;
        if (!point || readCursor !== inputTape.length) return;
        if (action === 'cancel') {
            // A repeated # prompt may follow a completed action in this move.
            const G = activeEnv().globals;
            if (G.gc.command_count > G.gm.multi + 1n) return;
            if (history.branchStart === null) {
                cancelled = true;
                return;
            }
            count = 0; // Cancellation stays at this boundary while Redo is available.
        }
        navigation.delta = point.undoKey ? (action === 'undo' ? -count : count) : 0;
        // Cache the actual keystrokes only after the editor accepted navigation.
        rememberEditor(point, inputTape.slice(point.end), editorFrames, navigation.delta);
        throw navigation;
    }
    function controlUndo(point, key) {
        if (key !== point?.undoKey) return 0;
        if (phase === 'command') return 1;
        if (!cachedEditor && !activeEnv()?.resumeCountInput) return 0;
        const [, count] = (point.numberPad ? /^n([0-9]*)$/ : /^([0-9]+)$/).exec(inputTape.slice(point.end)) ?? [];
        return count === '' ? 1 : Number(count ?? 0);
    }

    function runHistoricalCommands(run) {
        for (;;) {
            try { return run(); }
            catch (error) {
                if (error === startupStage) {
                    const {stage} = error;
                    const modules = activeEnv().extensions.enabledConfig().map(module => module.id);
                    startupCheckpoint = {...captureGame(), stage, modules};
                    alteredAllocationLayout = true;
                    run = () => game.program.resumeStartup(stage);
                    continue;
                }
                if (error !== historicalCommand) throw error;
                // The input read has unwound. A listener in this command can
                // now suspend and rewind without repeating the earlier moves.
                rememberCommand(rebuildingScope ? undefined : history.points.find(point => point.end === readCursor));
                run = resumeNativeCommand;
            }
        }
    }
    function resumeCommand() { return runHistoricalCommands(resumeNativeCommand); }
    function resumeNativeCommand() {
        // The suspended input read has already flushed the visible map.
        activeEnv().resumingInputRead = true;
        return game.program.resumeCommand();
    }

    // Answer a predictable prompt before the player does, so its later pages are ready.
    function previewInput(env, boundary) {
        const extended = usesExtensions(), point = history.current;
        const wait = promptQueue.findWait(env, extended);
        if (!wait || !promptQueue.hasRoom(wait)) return;
        // Rewinding startup is cheap, so its prompts wait for the player.
        if (startupCheckpoint) return;
        const {page, message} = wait;
        // Repeat and extended commands use the same single-page inventory window.
        const isInventory = latestCheckpoint && env.pickWindow !== undefined
            && env.pickWindow === env.globals.gc.cached_pickinv_win;
        if (latestCheckpoint && !env.filePagerDepth && wait !== promptQueue.decline && !page && !isInventory
            && (extended || !message)) return;
        // A module waiting on its own prompt still needs the player's actual response.
        if (extended) {
            const isStartupPage = !point && env.extensions.installed && !journal.calls.length
                && (page || (env.savedExtensionState && message));
            const isCommandPage = point && history.branchStart === null && journal.allAnswered
                && (isInventory || message || (promptQueue.previousMessage && page?.file === false));
            if (!isStartupPage && !isCommandPage) return;
        }
        editorFrames = undefined;
        if (storage) files ??= snapshotFiles();
        if (page) env.pendingTextPage = page;
        // After Ctrl-P the next key may restore the question instead of answering it.
        const answer = env.promptAnswer;
        const choices = answer && !inputTape.includes('\x10', answer.start) ? answer.choices : undefined;
        inputTape += promptQueue.add({ ...readView(game.program, 'prompt'), files, wait, choices, read:boundary,
            gameover:!!env.globals.program_state.gameover }, isInventory, inputTape[point?.end] ?? '', extended);
        phase = 'terminal';
    }

    const atExpectedBoundary = () => readCursor === expectedBoundary?.end;
    function readKey(isCommand) {
        const { environment: env, terminal } = game.program;
        // Keep a starting point when replaying to export or resume a restored command.
        const replaying = !latestCheckpoint && readCursor >= history.points[0]?.end
            && (phase === 'command' || (expectedBoundary?.park && readCursor < expectedBoundary.end));
        if (isCommand && env.rcWrite) reinstateOptionsFile(env, history.points.findLast(point => point.end === readCursor));
        const atEnd = readCursor === inputTape.length, checking = atExpectedBoundary();
        if ((rebuildingScope || replaying) && isCommand && !atEnd && env.lastScopeCheckpoint !== readCursor) {
            env.lastScopeCheckpoint = readCursor;
            throw historicalCommand;
        }
        if (atEnd) rebuildingScope = false;
        env.resumingInputRead = false;
        const boundary = (atEnd || checking) && {end:readCursor, command:isCommand, turn:Number(env.globals.svm.moves),
            frame:terminal.frames.at(-1), rng:env.state('rnd').rng_call_count};
        if (checking) {
            const matches = matchesBoundary(expectedBoundary, boundary);
            const { park, optional } = expectedBoundary;
            expectedBoundary = undefined;
            if (!matches) {
                alternateRuntime = undefined;
                if (!optional) throw retryFromLaunch;
            } else if (park) {
                env.rngCalls.length = 0;
                throw reachedRestoredCommand;
            }
        }
        if (atEnd && !isCommand && !insideEditor && allowPreview && !rebuildSave) previewInput(env, boundary);
        if (readCursor === inputTape.length) {
            delete waiting.travelCursor;
            lastRead = boundary;
            phase = isCommand ? 'command' : 'prompt';
            throw waiting;
        }
        // Only draws made after the accepted key belong to its observation.
        env.rngCalls.length = 0;
        if (history.startsBranch(readCursor)) env.globals.u.uconduct.reserved1++;
        terminal.frames.length = 0;
        return recorderKey(inputTape.charCodeAt(readCursor++));
    }

    function enterCheckpoint(resumeModuleLoad = false) {
        restoreLivesnap(game.program, saved, checkpoint, resumeModuleLoad);
        if (!inputTape.length) {
            phase = 'command';
            throw waiting;
        }
        return resumeCommand();
    }
    function restart() { return runHistoricalCommands(restartNative); }
    function restartNative() {
        if (!rebuildSave && rewindCommand(startupCheckpoint, true)) {
            expectedBoundary = lastRead;
            // The replayed keys can open the module menu again.
            activeEnv().extensions.selectFromMenu(startupCheckpoint.modules);
            return game.program.resumeStartup(startupCheckpoint.stage);
        }
        // Rebuild native saves from the original storage image and allocation order.
        const reuseNames = !rebuildSave;
        // A provisional branch can need its own redo runtime. Drop the extra module tip before launching another game.
        const redoGame = journal.redo?.game;
        if (alternateRuntime?.navigationOnly || (alternateRuntime?.scope && redoGame && alternateRuntime.game !== redoGame))
            alternateRuntime = undefined;
        discardRuntime();
        expectedBoundary = undefined;
        invalidateCheckpoints();
        const point = history.current;
        // Parking during a binary-file replay allocates another checkpoint and can force the same replay again.
        if (!rebuildSave && editorFrames && point && (point.end === inputTape.length - 1 || editorFrames.length))
            expectedBoundary = {...point, park:true, optional:true};
        readCursor = 0;
        alteredAllocationLayout = rebuildSave = false;
        // The same startup inputs select the same modules and native table sizes.
        if (!preparedModules && selection && inputTape.startsWith(selection.prefix)) {
            preparedModules = journal.scope.namespaces;
            if (!preparedModules) throw new ExtensionWait(
                buildExtensionImports(selection.selected).then(modules => { preparedModules = modules; }));
        }
        const content = countContent(preparedModules);
        if (pendingModuleRestore) {
            const candidate = pendingModuleRestore;
            pendingModuleRestore = undefined;
            if (sameContent(content, savedContent)) {
                game = candidate;
                return enterCheckpoint(true);
            }
        }
        const reserve = !preparedModules && savedContent;
        try {
            game = launch(readKey, initialFiles, false, reserve || content);
        } catch (error) {
            // If the saved reservation fails, obtain sizes from the actual
            // module declarations through the normal two-launch restore.
            if (!reserve) throw error;
            savedContent = undefined;
            game = launch(readKey, initialFiles, false, content);
        }
        connectGame(activeEnv(), reuseNames);
        if (checkpoint) return enterCheckpoint();
        return game.program.run(['-u', game.name], { programName: 'nethack' });
    }
    function connectGame(env, reuseNames) {
        // The adapter consumes shadow colors and discards stdout.
        game.program.terminal.services.shadowColorsOnly = true;
        if (env.memory.stableBuffer) runtimes.add(game);
        journal.nextCall = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        // A startup prompt cannot be resumed, so unwind to capture each stage before it.
        env.services.startup = {reach(stage) {
            if (!reuseNames || stage === this.stage || checkpoint || history.current) return;
            startupStage.stage = stage;
            throw startupStage;
        }};
        env.replayingPastFrame = () => readCursor < inputTape.length && !atExpectedBoundary();
        // A session needs canonical draws. Standalone recorders keep the annotated file.
        env.rngCalls = [];
        env.state('rnd').observeDraw = (name, args, result) => {
            if (!env.replayingPastFrame()) env.rngCalls.push(name + '(' + (typeof args === 'number' ? args : rngArgument(args)) + ')=' + (result | 0));
        };
        env.positionInputOffset = () => readCursor;
        env.onHistoryCommand = onHistoryCommand;
        env.memory.invalidateCommandRetry = env.invalidateCommandRetry = invalidateCheckpoints;
        files = undefined;
        trackUndoFiles(env, profile.configPath, {
            invalidateCheckpoints,
            optionsRewritten() { latestCheckpoint = undefined; },
            storageChanged() { files = undefined; },
            // New binary saves can contain allocation addresses.
            nativeSaveWritten() { rebuildSave ||= alteredAllocationLayout; }
        });
        if (reuseNames) env.startupGlyphMemo = () => {
            // A cache hit skips allocations whose addresses can appear in native saves.
            if (startupGlyphMemo.entries) alteredAllocationLayout = true;
            return startupGlyphMemo;
        };
    }

    // A completed editor still needs to return to its original caller.
    // A waiting editor throws at its next read and preserves the loop.
    function resumeEditor(env, key) {
        insideEditor = true;
        try {
            if (env?.resumeCountInput && /^[0-9]$/.test(key)) env.resumeCountInput();
            else if (env?.resumeMoreInput) env.resumeMoreInput();
            else if (env?.resumeLineInput) env.resumeLineInput();
            else if (env?.resumePositionInput) env.resumePositionInput(key);
        } finally { insideEditor = false; }
    }
    function runGame(previousPhase, resumingHook, finishTurn) {
        const env = activeEnv(), key = inputTape.at(-1), cursor = env?.resumePositionInput;
        if (!finishTurn && !resumingHook && previousPhase === 'prompt' && cursor?.finishTravel && !usesExtensions())
            finishTurn = cursor.finishTravel(recorderKey(key.charCodeAt(0)));
        if (finishTurn) return runHistoricalCommands(finishTurn);
        if (resumingHook) return resumeCommand();
        if (previousPhase === 'command' && game) {
            // Reuse a restored command or the checkpoint taken on an options write.
            const point = history.current, prior = expectedBoundary?.prior ?? point;
            rememberCommand(point, prior?.end === readCursor ? checkpoints.get(prior) : undefined);
            return resumeCommand();
        }
        resumeEditor(env, key);
        if (!rewindCommand(latestCheckpoint, true)) return restart();
        expectedBoundary = lastRead;
        return resumeCommand();
    }
    function advance(resumingHook = false, finishTurn) {
        const previousPhase = phase;
        phase = 'terminal';
        try {
            const status = runGame(previousPhase, resumingHook, finishTurn);
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            const handled = handleUnwind(error);
            if (handled) return handled;
        }
        return observationAtBoundary();
    }
    // Continue after the C stack unwound. No result means the game stopped at an ordinary boundary.
    function handleUnwind(error) {
        if (error instanceof DeferredCallback) return showPrompt(error);
        if (error === reachedRestoredCommand) {
            // The restored boundary now has an unwound command stack.
            // Capture it before the next key can enter a prompt or hook.
            latestCheckpoint = undefined;
            phase = 'command';
            return advance();
        }
        if (error === retryFromLaunch) {
            discardPrompts();
            return advance();
        }
        if (error instanceof ExtensionWait) return error.ready.then(() => {
            if (error.finishTurn && error.canFinishTurn())
                return advance(false, error.finishTurn);
            if (rewindCommand(latestCheckpoint)) return advance(true);
            game = phase = undefined;
            return advance();
        }, error => {
            if (error !== waiting) throw error;
            return observationAtBoundary();
        });
        if (error === navigation) return restore(navigation.delta);
        if (processAborted(error) && !prompts.length) {
            // No input boundary follows, so no frame was captured: the screen stays as last shown.
            const { frames } = game.program.terminal;
            if (!frames.some(f => !f.animation) && lastRead?.frame) frames.push(lastRead.frame);
        } else if (error !== waiting && !(error instanceof CExit && error.status === 0)) {
            if (!prompts.length) throw error;
            // A failure past the accepted input belongs to that future step.
            discardPrompts();
            allowPreview = false;
            return advance();
        }
    }

    // Reveal the remaining prompt pages before resuming a callback or command.
    function showPrompt(resume) {
        resumeAfterPrompts = resume;
        phase = 'prompt';
        return observe(prompts[0]);
    }
    function observationAtBoundary() {
        if (rebuildSave) {
            discardPrompts();
            return advance();
        }
        if (prompts.length) return showPrompt(phase);
        const env = activeEnv(), view = readView(game.program, phase);
        const {turn, frame, calls, animations} = view;
        const point = history.current, rng = env.state('rnd').rng_call_count;
        const unchanged = phase === 'prompt' && turn === point?.turn
            && !calls.length && !animations.length && rng === point.rng;
        const typed = inputTape.length - point?.end;
        // A first typed or counted Undo can repeat after Redo at this boundary.
        if (unchanged && point.undoKey && typed === 1) editorFrames = [];
        if (editorFrames && unchanged && typed === editorFrames.length + 1 && typed <= MAX_EDITOR_KEYS
            && (inputTape[point.end] === '#' || env.resumeLineInput?.extendedCommand || env.resumeCountInput)
            && (!storage || (files ??= snapshotFiles()) === point.files))
            editorFrames.push(frame);
        else editorFrames = undefined;
        if (phase === 'command') commitCommandBoundary(env, point, view, rng);
        else if (phase === 'terminal') terminalView = {phase, turn, frame};
        return observe(view);
    }
    function commitCommandBoundary(env, point, {turn, frame}, rng) {
        if (storage) files ??= snapshotFiles();
        const cmd = env.globals.gc.Cmd, rc = env.rcWrite;
        // A replay rewrites the options file. Keep each revision's timestamps and bytes.
        const options = rc && (point?.rc === rc.id ? point.options : env.filesystem.checkpointFile(rc.node));
        const boundary = { end: inputTape.length, turn, frame, files, rng, rc:rc?.id, options,
            numberPad: cmd.num_pad, undoKey: env.undoEnabled() && (cmd.swap_yz ? '\x19' : '\x1a') };
        // The cancelled prompt replaces this boundary. Capture its new screen on departure.
        const replaces = cancelled && point;
        if (replaces) latestCheckpoint = undefined;
        journal.redo = undefined;
        history.commit(boundary, inputTape, replaces);
        startupCheckpoint = undefined;
        // Preserve the new files for immediate Undo and Redo after an options
        // write or module level change, before another command can capture them.
        if ((boundary.rc || selection && point) && !env.restoreLevels) rememberCommand(boundary);
        // The alternate game cannot supply a retained command once its tip expires.
        const alternate = alternateRuntime;
        if (alternate && (alternate.navigationOnly || (alternate.scope && alternate.scope !== journal.scope)
            || !alternate.checkpoints.has(alternate.point))) alternateRuntime = undefined;
        if (runtimes.size > 1) discardRuntime(game);
    }

    function resumeDeferredCallback(deferred) {
        resumeAfterPrompts = undefined;
        if (deferred.resumeEndTurn) return advance(false, deferred.resumeEndTurn);
        if (deferred.confirmArrival) return advance(false, () => {
            try { deferred.confirmArrival(); }
            catch (error) {
                if (error instanceof ExtensionWait && error.canResumeArrival) {
                    error.canFinishTurn = error.canResumeArrival;
                    error.finishTurn = deferred.finishTurn;
                }
                throw error;
            }
            return deferred.finishTurn();
        });
        game = undefined;
        return advance();
    }
    function answerQueuedPrompt(point, key) {
        const [prompt, next] = prompts, {wait, read, turn, frame} = prompt;
        const offset = inputTape.length - prompts.length, code = recorderKey(key.charCodeAt(0));
        const before = inputTape.slice(0, offset), staysOpen = (key === '>' && wait.nextPageStays) || (key === '.' && wait.selectAllStays);
        if (staysOpen || wait.rejects?.(code, prompt.choices)) {
            if (!staysOpen) wait.ring();
            inputTape = before + key + inputTape.slice(offset);
            // The read beyond the queued pages shifts with them.
            if (lastRead?.end === readCursor) lastRead.end++;
            readCursor++;
            return observe({phase, turn, frame});
        }
        if (promptQueue.accepts(prompt, next, code, resumeAfterPrompts, !!waiting.travelCursor)) {
            inputTape = before + key + inputTape.slice(offset + 1);
            prompts.shift();
            if (next) return observe(next);
            if (resumeAfterPrompts instanceof DeferredCallback) return resumeDeferredCallback(resumeAfterPrompts);
            phase = resumeAfterPrompts;
            return observationAtBoundary();
        }
        // Rejected keys shift the remaining predicted reads along the input tape.
        read.end = offset;
        if (promptQueue.canRewind(prompt) && latestCheckpoint?.offset <= offset && rewindCommand(latestCheckpoint, true)) {
            inputTape = before + key;
            prompts.length = 0;
            resumeAfterPrompts = undefined;
            expectedBoundary = read;
            files = undefined;
            return advance(true);
        }
        discardPrompts();
        phase = 'prompt';
        return stepFromBoundary(point, key);
    }

    function stepFromBoundary(point, key) {
        allowPreview = true;
        const undo = controlUndo(point, key), typed = inputTape.slice(point?.end) + key;
        if (undo) {
            if (!history.position && phase === 'command') return observe(point);
            if (phase === 'prompt' && !cachedEditor) rememberEditor(point, typed, editorFrames, -undo);
            return restore(-undo);
        }
        // A cached editor can navigate again without loading an intermediate game.
        const match = cachedEditor?.find(entry => entry.text.startsWith(typed));
        if (match) {
            if (typed === match.text) return restore(match.delta);
            phase = 'prompt';
            inputTape += key;
            const frame = match.frames[typed.length - 1];
            editorFrames.push(frame);
            return observe({phase, turn:point.turn, frame});
        }
        restoreRuntime();
        if ((cachedEditor || phase === 'command') && !history.atTip) {
            history.branchStart = point.end;
            journal.branch(point.end);
        }
        inputTape += key;
        if (cachedEditor) {
            cachedEditor = undefined;
            // Replay from the retained checkpoint through the verified editor boundary.
            if (game && expectedBoundary?.end === point.end) phase = 'command';
            else discardRuntime();
        }
        return advance();
    }

    // Bring a live game to the selected boundary. First try the retained
    // command. A mismatched boundary needs a clean replay.
    async function catchUp() {
        let verifying = game && readCursor !== inputTape.length;
        const target = expectedBoundary, preview = allowPreview;
        let run = !game && restart;
        if (verifying) {
            run = resumeCommand;
            expectedBoundary = lastRead = undefined;
            allowPreview = false;
        }
        while (run) {
            try {
                run();
            } catch (error) {
                if (error instanceof ExtensionWait) {
                    await error.ready;
                    if (!verifying) {
                        if (rebuildingScope && rewindCommand(latestCheckpoint)) {
                            run = resumeCommand;
                            continue;
                        }
                        game = undefined;
                    }
                } else if (error !== waiting) throw error;
            } finally { allowPreview = preview; }
            if (verifying && (readCursor !== inputTape.length || !target || !matchesBoundary(target, lastRead)))
                alternateRuntime = game = undefined;
            verifying = false;
            run = !game && restart;
        }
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
                if (closed) throw Error('NetHack session has ended');
                if (typeof key !== 'string' || key.length !== 1) throw TypeError('Expected one key');
                if (phase === 'terminal') return observe(terminalView);
                // Dismissing a post-cancel message can replay the same move.
                if (phase === 'command') cancelled = false;
                const point = history.current;
                return prompts.length ? answerQueuedPrompt(point, key) : stepFromBoundary(point, key);
            },
            async exportLivesnap() {
                if (phase !== 'command') throw Error('Livesnap requires a command boundary');
                const point = history.current;
                const previous = exportCache.get(point);
                if (previous) return previous;
                restoreRuntime();
                if (cachedEditor) {
                    cachedEditor = undefined;
                    if (!expectedBoundary) discardRuntime();
                }
                await catchUp();
                return exportCache.capture(game.program, point);
            },
            close() {
                if (storage) {
                    const isSaved = phase === 'command' || cachedEditor || !game || readCursor !== inputTape.length;
                    storage.setItem(STORAGE_KEY, prompts.length ? prompts[0].files : isSaved ? history.current.files : snapshotFiles());
                }
                closed = true;
                discardRuntime();
                checkpoints.clear();
                history.points.length = prompts.length = journal.calls.length = 0;
                alternateRuntime = pendingModuleRestore = latestCheckpoint = terminalView = undefined;
                journal.scope = journal.redo = undefined;
            }
        })
    };
}
