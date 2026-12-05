// Undo checkpoints are taken at parse() before tty input housekeeping, after
// the preceding command and world turn. Resume enters the same command tail,
// never re-running that turn (phase2/UNDO.md; C allmain.c and cmd.c:parse).
let request = null;
export const requestHistory = moves => { request = { moves }; };
export const takeHistoryRequest = () => { const r = request; request = null; return r; };
export const hasHistorySeek = hasTail => request !== null && (request.moves !== undefined || hasTail);

export class History {
    points = [];
    cursor = -1;
    pending = false; // whether the current command has received a key
    live = true;
    frame = null;
    constructor(limit = 100) {
        limit ??= 100;
        if (!Number.isInteger(limit)) throw new RangeError('historyLimit must be an integer');
        this.limit = Math.max(1, Math.min(250, limit));
    }
    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }
    commit(point) {
        this.points.length = ++this.cursor;
        this.join(point);
        if (this.cursor > this.limit) { this.points.shift(); this.cursor--; }
    }
    join(point) {
        this.pending = false;
        point.frame = this.frame;
        this.points[this.cursor] = point;
    }
    seek(moves) {
        if (this.pending) this.live = false;
        this.pending = false;
        const next = Math.min(Math.max(this.cursor + moves, 0), this.points.length - 1);
        if (next !== this.cursor) this.live = false;
        this.cursor = next;
        return this.point;
    }
}
