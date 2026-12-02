import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH, shouldPersistGameFile } from './js/wasm-replay-support.js';
import { CExit } from './js/nethack/functions.js';
import { canonicalRng, decodeFrame } from './js/phase2-observation.js';
import { enableLevelCapture, exportLivesnap } from './js/nethack/livesnap-export.js';

import { buildExtensionImports, createExtensionCatalogue } from './js/nethack/extensions.js';
import { validateLivesnap, restoreLivesnap } from './js/nethack/livesnap-import.js';

const stateKey = 'vfs:/teleport-standalone-state.json';

function rngLogSize(filesystem) {
    try {
        return filesystem.stat('/rng.log').size;
    } catch (error) {
        if (error.code === 'ENOENT') return 0;
        throw error;
    }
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
    const waiting = new Error('Waiting for a key');
    const limit = config.historyLimit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw RangeError('Invalid history limit');
    const history = [];
    const conductMarks = new Set(), startupGlyphMemo = {};
    let position = -1, timeline = '', branchStart = null;
    let opened, phase, keys = '', nextKey = 0, logStart = 0;
    let closed = false, cancelled = false, files;

    // Native callers are synchronous. Restart only after an asynchronous module
    // load or hook completes, then replay its recorded engine calls in order.
    const suspension = {}, extensionCalls = [];
    let preparedModules, extensionIndex = 0;
    function suspend(promise) {
        suspension.ready = promise;
        throw suspension;
    }

    function attachExtensions(env) {
        const catalogue = env.extensions = createExtensionCatalogue(config.jsModules);
        env.prepareExtensions = () => {
            if (catalogue.installed) return;
            const selected = catalogue.enabledConfig();
            if (!selected.length) return;
            if (!preparedModules) suspend(buildExtensionImports(selected).then(modules => { preparedModules = modules; }));
            catalogue.install(preparedModules, env);
            preparedModules = undefined;
        };
        env.runExtensionBoundary = (key, execute, replay) => {
            const index = extensionIndex++, entry = extensionCalls[index];
            if (entry && entry.key === key && entry.offset === nextKey) return replay(structuredClone(entry.value));
            extensionCalls.length = index;
            const offset = nextKey;
            suspend(Promise.resolve(execute()).then(value => {
                extensionCalls.push({key, offset, value: structuredClone(value)});
            }));
        };
    }

    function restore(positionToShow) {
        position = positionToShow;
        const point = history[position];
        keys = timeline.slice(0, point.end);
        branchStart = null;
        opened = undefined;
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
        throw navigation;
    }

    function controlUndo(key) {
        if (position < 0) return 0;
        const point = history[position];
        const { enabled, numberPad, swapYZ } = point.options;
        if (!enabled || key !== (swapYZ ? '\x19' : '\x1a')) return 0;
        if (phase === 'command') return 1;
        const prefix = keys.slice(point.end);
        if (numberPad && prefix === 'n') return 1;
        const match = (numberPad ? /^n([0-9]+)$/ : /^([0-9]+)$/).exec(prefix);
        return match ? Number(match[1]) : 0;
    }

    function readKey(isCommand) {
        opened.program.environment.startupGlyphMemo = undefined;
        if (nextKey === keys.length) {
            phase = isCommand ? 'command' : 'prompt';
            throw waiting;
        }
        // During replay, earlier draws and frames belong to observations already delivered.
        if (nextKey === keys.length - 1) {
            const { filesystem } = opened.program.environment;
            logStart = rngLogSize(filesystem);
        }
        // A provisional branch supersedes marks from the abandoned future.
        const newBranch = branchStart !== null && nextKey >= branchStart;
        if (newBranch ? nextKey === branchStart : conductMarks.has(nextKey)) opened.program.environment.undoConduct++;
        opened.program.terminal.frames.length = 0;
        return recorderKey(keys.charCodeAt(nextKey++));
    }

    function restart() {
        // Reconstruct all owners, including JS closures and open files, from the
        // original storage image. Only close publishes the accepted run's files.
        opened = undefined;
        nextKey = logStart = 0;
        opened = launch(readKey, initialFiles);
        const env = opened.program.environment;
        if (!checkpoint) env.startupGlyphMemo = startupGlyphMemo;
        extensionIndex = 0;
        attachExtensions(env);
        enableLevelCapture(env);
        env.lineInputExhausted = waiting;
        env.onHistoryCommand = onHistoryCommand;
        files = undefined;
        if (storage) env.filesystem.onChange = path => {
            if (path === '/nethack' || (path.startsWith('/nethack/') && shouldPersistGameFile(path)))
                files = undefined;
        };
        if (checkpoint) {
            restoreLivesnap(opened.program, saved, checkpoint);
            if (!keys.length) {
                phase = 'command';
                throw waiting;
            }
            return opened.program.resumeCommand();
        }
        return opened.program.run(['-u', opened.name], { programName: 'nethack' });
    }

    function advance() {
        const previousPhase = phase;
        cancelled = false;
        phase = 'terminal';
        try {
            let status;
            if (previousPhase === 'command' && opened) {
                status = opened.program.resumeCommand();
            } else {
                // A completed editor still needs to return to its original caller.
                // A waiting editor throws at its next read and preserves the loop.
                const env = opened?.program.environment;
                if (env?.resumeCountInput && /^[0-9]$/.test(keys.at(-1))) env.resumeCountInput();
                else if (env?.resumeMoreInput) env.resumeMoreInput();
                else if (env?.resumeLineInput) env.resumeLineInput();
                status = restart();
            }
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            if (error === suspension) return suspension.ready.then(() => {
                opened = phase = undefined;
                return advance();
            }, error => {
                if (error !== waiting) throw error;
                return observationAtBoundary();
            });
            if (error === navigation)
                return restore(Math.max(0, Math.min(history.length - 1, position + navigation.delta)));
            if (error !== waiting && !(error instanceof CExit && error.status === 0)) throw error;
        }
        return observationAtBoundary();
    }

    function observationAtBoundary() {
        if (cancelled && branchStart !== null) return restore(position);
        const { program } = opened;
        const { filesystem, ctypes } = program.environment;
        const size = rngLogSize(filesystem);
        const bytes = new Uint8Array(size - logStart);
        if (bytes.length) {
            const fd = filesystem.open('/rng.log', 'r');
            try {
                filesystem.read(fd, bytes, 0, bytes.length, logStart);
            } finally {
                filesystem.close(fd);
            }
        }
        const frames = program.terminal.frames;
        const frame = frames.findLast(frame => !frame.animation);
        const screen = decodeFrame(frame);
        const turn = Number(ctypes.getField('struct instance_globals_saved_m',
            program.environment.requireGlobal('svm'), 'moves', 'long'));
        if (phase === 'command') {
            if (branchStart !== null) {
                for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
                conductMarks.add(branchStart);
                history.length = position + 1;
                branchStart = null;
            }
            timeline = keys;
            if (storage && files === undefined) files = JSON.stringify(program.environment.captureFiles(opened.baseline));
            const point = { end: keys.length, turn, frame, files, options: program.environment.undoOptions() };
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
                const undo = controlUndo(key);
                if (undo) return restore(Math.max(0, position - undo));
                if (phase === 'command' && position < history.length - 1) {
                    branchStart = keys.length;
                    while (extensionCalls.at(-1)?.offset > branchStart) extensionCalls.pop();
                }
                keys += key;
                return advance();
            },
            async exportLivesnap() {
                if (closed || phase !== 'command') throw Error('Livesnap requires a command boundary');
                while (!opened) {
                    try {
                        restart();
                    } catch (error) {
                        if (error === suspension) {
                            await suspension.ready;
                            opened = undefined;
                        } else if (error !== waiting) throw error;
                    }
                }
                return exportLivesnap(opened.program, config, { inputSequence: Number(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + keys.length,
                    screen: decodeFrame(history[position].frame) });
            },
            close() {
                if (closed) return;
                if (storage) {
                    const state = opened ? JSON.stringify(opened.program.environment.captureFiles(opened.baseline))
                        : history[position].files;
                    storage.setItem(stateKey, state);
                }
                closed = true;
                history.length = 0;
                conductMarks.clear();
                extensionCalls.length = 0;
                opened = launch = initialFiles = storage = files = undefined;
                timeline = keys = '';
            }
        }
    };
}
