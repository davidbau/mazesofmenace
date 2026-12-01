import { prepareRecorderLaunch, recorderKey } from './js/standalone-recorder-adapter.js';
import { phase2RecordingProfile } from './js/recording-profile.js';
import { DEFAULT_RECORDING_EPOCH } from './js/wasm-replay-support.js';
import { CExit } from './js/nethack/functions.js';
import { canonicalRng, decodeFrame } from './js/phase2-observation.js';

const stateKey = 'vfs:/teleport-standalone-state.json';

function rngLogSize(filesystem) {
    try {
        return filesystem.stat('/rng.log').size;
    } catch (error) {
        if (error.code === 'ENOENT') return 0;
        throw error;
    }
}

export async function importLivesnap() {
    throw new Error('Livesnap import is not implemented');
}

export async function createSession(config, { storage } = {}) {
    let launch = await prepareRecorderLaunch(config, phase2RecordingProfile(config), DEFAULT_RECORDING_EPOCH);
    let initialFiles = storage?.getItem(stateKey);
    const waiting = new Error('Waiting for a key');
    let opened, phase, keys = '', nextKey = 0, logStart = 0;

    function readKey(isCommand) {
        if (nextKey === keys.length) {
            phase = isCommand ? 'command' : 'prompt';
            throw waiting;
        }
        // During replay, earlier draws and frames belong to observations already delivered.
        if (nextKey === keys.length - 1) {
            const { filesystem } = opened.program.environment;
            logStart = rngLogSize(filesystem);
        }
        opened.program.terminal.frames.length = 0;
        return recorderKey(keys.charCodeAt(nextKey++));
    }

    function restart() {
        // Reconstruct all owners, including JS closures and open files, from the
        // original storage image. Only close publishes the accepted run's files.
        opened = undefined;
        nextKey = logStart = 0;
        opened = launch(readKey, initialFiles);
        opened.program.environment.lineInputExhausted = waiting;
        return opened.program.run(['-u', opened.name], { programName: 'nethack' });
    }

    function advance() {
        const previousPhase = phase;
        phase = 'terminal';
        try {
            let status;
            if (previousPhase === 'command') {
                status = opened.program.resumeCommand();
            } else {
                // A completed editor still needs to return to its original caller.
                // A waiting editor throws at its next read and preserves the loop.
                if (opened?.program.environment.resumeLineInput) opened.program.environment.resumeLineInput();
                status = restart();
            }
            if (status) throw Error('NetHack exited with status ' + status);
        } catch (error) {
            if (error !== waiting && !(error instanceof CExit && error.status === 0)) throw error;
        }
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
        const screen = decodeFrame(frames.findLast(frame => !frame.animation));
        const turn = Number(ctypes.getField('struct instance_globals_saved_m',
            program.environment.requireGlobal('svm'), 'moves', 'long'));
        return { phase, turn, screen, rng: canonicalRng(new TextDecoder().decode(bytes)),
            animationFrames: frames.filter(frame => frame.animation).map(decodeFrame) };
    }

    const observation = advance();
    return {
        observation,
        session: {
            step(key) {
                if (!opened || phase === 'terminal') throw Error('NetHack session has ended');
                if (typeof key !== 'string' || key.length !== 1) throw TypeError('Expected one key');
                keys += key;
                return advance();
            },
            exportLivesnap() {
                throw new Error('Livesnap export is not implemented');
            },
            close() {
                if (!opened) return;
                if (storage) storage.setItem(stateKey, JSON.stringify(opened.program.environment.captureFiles(opened.baseline)));
                opened = launch = initialFiles = storage = undefined;
                keys = '';
            }
        }
    };
}
