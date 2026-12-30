// The command boundaries a session can revisit, their saved views and exports.
import { decodeFrame } from '../phase2-observation.js';
import { serializeLivesnap } from './livesnap-export.js';

const MAX_HISTORY_MOVES = 250;
const EDITOR_FRAME_BUDGET = 32768;
const EXPORT_CACHE_BYTES = 12 * 1024 * 1024;

// position selects a view, including zero-turn moves. Its end indexes the
// committed input. A branch that starts there keeps the later points until it
// reaches its own next command, so the player can still cancel it and redo.
export class UndoHistory {
    points = [];
    position = -1;
    committedInput = '';
    branchStart = null;
    conductMarks = new Set();

    constructor(limit, forgetPoint) {
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_HISTORY_MOVES) throw RangeError('Invalid history limit');
        this.limit = limit;
        this.forgetPoint = forgetPoint;
    }
    get current() { return this.points[this.position]; }
    get atTip() { return this.position === this.points.length - 1; }

    move(delta) {
        this.position = Math.max(0, Math.min(this.points.length - 1, this.position + delta));
        return this.current;
    }
    nearest(end, checkpoints) {
        return this.points.findLast(point => point.end <= end && checkpoints.has(point));
    }
    // A replay repeats every committed branch. A provisional branch
    // supersedes the marks of the future it abandons.
    startsBranch(offset) {
        const {branchStart} = this;
        return branchStart !== null && offset >= branchStart ? offset === branchStart : this.conductMarks.has(offset);
    }
    commit(point, input, replaceCurrent) {
        const {points, branchStart, conductMarks} = this;
        if (branchStart !== null) {
            for (const offset of conductMarks) if (offset >= branchStart) conductMarks.delete(offset);
            conductMarks.add(branchStart);
            while (!this.atTip) this.forgetPoint(points.pop());
            this.branchStart = null;
        }
        this.committedInput = input;
        if (replaceCurrent) {
            this.forgetPoint(this.current);
            points[this.position] = point;
        } else {
            points.push(point);
            if (points.length > this.limit + 1) this.forgetPoint(points.shift());
            this.position = points.length - 1;
        }
    }
}

// Count shared level documents or editor frames just once by identity.
function budget(remaining, field) {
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

// Keep the frames of a typed history command, newest first, for its next use at this point.
export function rememberEditor(point, text, frames, delta) {
    const fits = budget(EDITOR_FRAME_BUDGET, 'screen');
    if (frames?.length === text.length - 1 && fits(frames))
        point.editor = [{text, frames, delta}, ...(point.editor ?? []).filter(e => e.text !== text && fits(e.frames))];
}

export function livesnapCache(config, checkpoint) {
    const points = new Map(), documents = new WeakMap();
    function fits(exports) {
        const charge = budget(EXPORT_CACHE_BYTES, 'json');
        for (const point of exports) if (!charge(point.shared.values(), point.size)) return false;
        return true;
    }
    function read({text, shared}) {
        const save = JSON.parse(text);
        for (const [id,doc] of shared) (id === 'config' ? save : save.game.parts)[id] = JSON.parse(doc.json);
        return save;
    }
    function capture(program, point) {
        let previous;
        const shared = new Map();
        function share(id, source, build) {
            let doc = documents.get(source);
            if (!doc) {
                const json = JSON.stringify(build?.() ?? source);
                previous ??= [...points.values()].at(-1);
                // A relaunched game can have equivalent levels with new identities.
                doc = previous?.shared.get(id)?.json === json ? previous.shared.get(id) : {json};
                documents.set(source, doc);
            }
            shared.set(id, doc);
            return null;
        }
        const text = serializeLivesnap(program, config, {share, screen:decodeFrame(point.frame),
            inputSequence:BigInt(checkpoint?.game.manifest.checkpoint.inputSequence ?? 0) + BigInt(point.end)});
        // Exclude each null placeholder. Shared documents are charged separately.
        const snapshot = {text, shared, size:text.length - 4 * shared.size};
        if (fits([snapshot])) {
            points.set(point, snapshot);
            for (const prior of points.keys()) {
                if (fits(points.values())) break;
                points.delete(prior);
            }
        }
        return read(snapshot);
    }
    return {capture, get:point => points.has(point) && read(points.get(point)), forget:point => points.delete(point)};
}
