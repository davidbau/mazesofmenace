// undo.js — the undo/redo history of one game (phase2/UNDO.md).
//
// Spec mapping (phase2/UNDO.md):
//   - "Moves": a history point is a top-level command boundary (`phase: 'command'`,
//     marked in js/cmd.js parse()).  Everything typed between two boundaries is one
//     move, except #undo, #redo and a cancelled '#' prompt (which signal via
//     requestHistory() below).  History starts at the first command prompt (or the
//     restored boundary after importLivesnap).
//   - "Retention": `limit` (config.historyLimit, default 100, 1..250) moves stay
//     behind `cursor`; older points are shifted off in commit(), while keeping the
//     newest keyframe at or before points[0].end so points[0] remains reachable.
//   - "^Z" & "#undo/#redo": ^Z (or ^Y under number_pad:-1) and numeric counts are
//     intercepted in phase2-adapter.mjs (undoMoves() / step()).  #undo [N] and
//     #redo [N] run through js/cmd.js (doundo/doredo) and call requestHistory();
//     phase2-adapter.mjs arrive() consumes the request via takeHistoryRequest().
//   - "Redo and branching" & "Undo conduct": when a new move starts while a redo
//     tail exists (`hasTail`), phase2-adapter.mjs step() tentatively increments
//     u.uconduct.reserved1++ and sets `branched = true`; commit() discards the tail
//     and records that log index in `marks` so route()/catchUp() replays it once.
//     If the move turns out to be #undo/#redo/cancelled '#', play() parks immediately
//     (`if (history.live && hasHistorySeek(history.hasTail)) { command_boundary = true;
//     await display.readKey(); }`, skipping the next moveloop_core()) and arrive()
//     calls seek(), abandoning pending keys and discarding the live state + bump.
//   - "Cancelling": an empty/Esc '#' prompt calls requestHistory() with no count.
//     With a redo tail, arrive() calls seek(0) to keep the tail and pre-'#' screen;
//     otherwise arrive() calls join() so those keys attach to the current point.
//   - "The 10 performance points": forward play logs keys and only snapshots full
//     state (`{ state: captureState(), atPrompt: this.atPrompt }`) every KEYFRAME_EVERY
//     moves in atLoopTop() (frame 0 captures imported `atPrompt` BEFORE the first
//     moveloop_core() parks so catchUp() back to frame 0 re-runs `installRng()`).
//     seek() is O(1) — moves `cursor`, marks `live = false`, returns cached `point.screen`/turn
//     with rng: [] and animationFrames: [].  catchUp() runs at once after #undo/#redo and,
//     once warm, after ^Z (otherwise on the next key or exportLivesnap()), restoring `frame.state` &
//     `frame.atPrompt`, replaying `route()` keys, and caching the destination via `captureAt`/`replayPos`.
//
// Data structures:
//   log     every key the game has read since history began
//   points  one per boundary, oldest first; log[0..point.end) leads to it, and
//           the rest of the point holds the immutable screen, turn, and ^Z settings
//   cursor  index of the active point in `points`; points[cursor+1..] wait for redo
//   marks   log indices where a move discarded waiting moves (undo conduct bumps)
//   frames  state snapshots captured between two moveloop_core() calls, after `at`
//           keys of `log` (always includes a base frame at `at === 0`)
//   pending keys typed for the in-progress move since the last command boundary
//   top     log index of the latest atLoopTop(); each point keeps its own as `point.top`,
//           where catchUp() caches its frame (a move ending in a --More-- raised by
//           monsters reaches its boundary inside moveloop_core(), after that index)
//   live    true when the running game state matches `points[cursor]`
const KEYFRAME_EVERY = 64;

// #undo, #redo and a cancelled '#' prompt are not moves.  The command leaves a
// request here, which phase2-adapter.mjs arrive() takes when the game is back at
// its prompt: signed `moves` to step through history, or undefined for cancel.
let request = null;
export const requestHistory = moves => { request = { moves }; };
export const takeHistoryRequest = () => { const r = request; request = null; return r; };
export const hasHistorySeek = hasTail => request !== null && (request.moves !== undefined || hasTail);

export class History {
    log = [];
    marks = [];
    points = [];
    frames = [];
    cursor = -1;
    pending = [];   // keys of the move being typed
    live = true;
    top = 0;
    captureAt = -1; // target log index to cache during catchUp replay
    replayPos = -1;
    constructor(limit = 100, keyframeEvery = KEYFRAME_EVERY) {
        limit ??= 100;
        if (!Number.isInteger(limit)) throw new RangeError('historyLimit must be an integer');
        this.limit = Math.max(1, Math.min(250, limit));
        this.keyframeEvery = keyframeEvery;
    }

    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }

    // Called between two moveloop_core() calls (stack empty): capture a keyframe
    // at history start and whenever KEYFRAME_EVERY moves have elapsed since the
    // last frame.  Skipped while `!live` or `hasTail` (unless catchUp requested
    // a cached frame at its destination `captureAt`).
    atLoopTop(capture) {
        this.top = this.live ? this.log.length + this.pending.length : this.replayPos;
        if (!this.live) {
            if (this.captureAt >= 0 && this.replayPos === this.captureAt) {
                const at = this.captureAt;
                this.captureAt = -1;
                // Keep the base and one other destination: alternating undo/redo
                // must not evict the frame the next forward step starts from.
                const other = this.frames.findLast(frame => frame.cached && frame.at !== at);
                this.frames = this.frames.filter((frame, idx) => idx === 0 || !frame.cached || frame === other || frame.at === at);
                let i = this.frames.length;
                while (i > 0 && this.frames[i - 1].at > at) i--;
                if (!i || this.frames[i - 1].at !== at) this.frames.splice(i, 0, { at, cached: true, ...capture() });
            }
            return;
        }
        if (this.hasTail) return;
        // Drop startup/chargen keys before the first command prompt.
        if (!this.frames.length) this.pending.length = 0;   // history begins here
        const last = this.frames.at(-1);
        if (!last || this.points[this.cursor - this.keyframeEvery + 1]?.end > last.at) {
            this.frames.push({ at: this.log.length + this.pending.length, ...capture() });
        }
    }

    // Drop what was recorded past log position `end`.
    forget(end) {
        this.log.length = end;
        this.marks = this.marks.filter(mark => mark < end);
        this.frames = this.frames.filter(frame => frame.at <= end);
    }

    // The pending keys were a move: discard any waiting redo tail, record a
    // conduct mark if branching, append the new point, and enforce `limit`.
    commit(point, branched) {
        if (this.hasTail) this.forget(this.point.end);
        this.points.length = this.cursor + 1;
        if (branched) this.marks.push(this.log.length);
        this.cursor++;
        this.join(point);
        while (this.cursor > this.limit) {
            this.points.shift();
            this.cursor--;
        }
        // Keep frames[0] at or before points[0].end so the oldest retained point stays routable.
        while (this.frames[1]?.at <= this.points[0].end) this.frames.shift();
    }

    // The pending keys were not a move (cancelled '#' at the tip, or the base
    // boundary): append them to `log` and update the current point's screen/end.
    join(point) {
        for (const key of this.pending) this.log.push(key);
        this.pending.length = 0;
        point.end = this.log.length;
        point.top = this.top;
        this.points[this.cursor] = point;
    }

    // Move the cursor by `moves` (clamped silently to [0, points.length - 1]),
    // abandoning any pending keys and (at the tip) frames captured while typing them.
    // When `hasTail` is true, `log` holds the redo tail and atLoopTop captured no
    // frames, so we must not truncate `log`.
    seek(moves) {
        if (!this.hasTail) this.forget(this.log.length);
        const hadPending = this.pending.length > 0;
        this.pending.length = 0;
        const next = Math.min(Math.max(this.cursor + moves, 0), this.points.length - 1);
        if (next !== this.cursor || hadPending) this.live = false;
        this.cursor = next;
        return this.point;
    }

    // Plan catch-up replay to `points[cursor]`: restore the newest frame at or
    // before point.end, then replay `keys` silently, raising u.uconduct.reserved1
    // before each key index in `marked`.  Marks earlier than frame.at become
    // negative and are ignored because frame.state already includes them.
    route() {
        const frame = this.frames.findLast(candidate => candidate.at <= this.point.end);
        return {
            frame,
            captureAt: this.point.top > frame.at ? this.point.top : -1,
            keys: this.log.slice(frame.at, this.point.end),
            marked: new Set(this.marks.map(mark => mark - frame.at)),
        };
    }
}
