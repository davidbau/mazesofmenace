// undo.js — the undo/redo history of one game (phase2/UNDO.md).
//
// A history point is a command boundary.  The history is a key log with sparse
// snapshots, not a snapshot per move:
//
//   log     every key the game has read since history began
//   points  one per boundary, oldest first; log[0..point.end) leads to it, and
//           the rest of the point is what the player was shown there
//   cursor  the point the player is at; the points after it wait to be redone
//   marks   log positions where a move discarded waiting moves: replaying past
//           one raises the undo conduct just before that move's first key
//   frames  what the session captured between two moveloop_core() calls, where
//           no game code is running, after `at` keys of the log
//
// Undo and redo only move the cursor and show what was stored.  The game itself
// is left behind (`live` false) until a key needs it; route() then names the
// frame to restore and the keys to replay to stand at the cursor again.
const KEYFRAME_EVERY = 32;

// #undo, #redo and a cancelled '#' prompt are not moves.  The command leaves a
// request here, which the session takes when the game is back at its prompt:
// `moves` to step through the history, or none for the cancelled prompt.
let request = null;
export function requestHistory(moves) {
    request = { moves };
}
export function takeHistoryRequest() {
    const taken = request;
    request = null;
    return taken;
}

export class History {
    constructor(limit = 100, keyframeEvery = KEYFRAME_EVERY) {
        this.limit = limit;
        this.keyframeEvery = keyframeEvery;
        this.log = [];
        this.marks = [];
        this.points = [];
        this.frames = [];
        this.cursor = -1;
        this.pending = [];   // keys of the move being typed
        this.live = true;
    }

    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }

    // Between two moveloop_core() calls: time for a frame?  Not while moves wait
    // to be redone, when the log past the cursor may yet be replaced.
    atLoopTop(capture) {
        if (!this.live || this.hasTail) return;
        if (!this.frames.length) this.pending.length = 0;   // history begins here
        const last = this.frames.at(-1);
        let moves = 0;
        for (let i = this.cursor; last && i >= 0 && this.points[i].end > last.at; i--) moves++;
        if (!last || moves >= this.keyframeEvery) {
            this.frames.push({ at: this.log.length + this.pending.length, ...capture() });
        }
    }

    // Drop what was recorded past log position `end`.
    forget(end) {
        this.log.length = end;
        this.marks = this.marks.filter(mark => mark < end);
        this.frames = this.frames.filter(frame => frame.at <= end);
    }

    // The pending keys were a move: it discards the waiting moves and ends at a
    // new point.  Only `limit` moves stay behind the cursor.
    commit(point, branched) {
        if (this.hasTail) this.forget(this.point.end);
        this.points.length = this.cursor + 1;
        if (branched) this.marks.push(this.log.length);
        this.points.push(null);
        this.cursor++;
        this.join(point);
        while (this.cursor > this.limit) {
            this.points.shift();
            this.cursor--;
        }
        while (this.frames[1]?.at <= this.points[0].end) this.frames.shift();
    }

    // The pending keys were not a move: they become part of the way to the
    // current point, which now shows what they left on the screen.
    join(point) {
        this.log.push(...this.pending.splice(0));
        this.points[this.cursor] = { ...point, end: this.log.length };
    }

    // Move the cursor by `moves` (as far as it goes), abandoning any pending keys
    // and the frames taken while they were typed.
    seek(moves) {
        if (!this.hasTail) this.forget(this.log.length);
        this.pending.length = 0;
        this.cursor = Math.min(Math.max(this.cursor + moves, 0), this.points.length - 1);
        this.live = false;
        return this.point;
    }

    // How to bring the game to the cursor: restore `frame`, then play `keys`,
    // raising the undo conduct before each key whose index is in `marked`.
    route() {
        const frame = this.frames.findLast(candidate => candidate.at <= this.point.end);
        return {
            frame,
            keys: this.log.slice(frame.at, this.point.end),
            marked: new Set(this.marks.map(mark => mark - frame.at)),
        };
    }
}
