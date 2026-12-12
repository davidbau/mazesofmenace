// One point per settled command boundary, including the starting position.
// The adapter pairs the parser checkpoint (frame) with the observed screen,
// turn and key settings. Only commit advances history and drops redo points.
// The limit counts moves, so we retain up to limit + 1 points.
//
// cmd.js leaves a request when # input finishes. The loop checks it
// before deferred work. The adapter consumes it when input parks.
// A signed move count seeks, including zero when undo is disabled.
// An absent count means cancel. With redo available the adapter seeks
// by zero to erase the prompt. Otherwise it joins the post-cancel
// screen and frame to the current point, even at the starting position.

let request = null;
export const requestHistory = moves => { request = { moves }; };
export const takeHistoryRequest = () => {
    const pending = request;
    request = null;
    return pending;
};
export const hasHistorySeek = hasTail => request !== null && (request.moves !== undefined || hasTail);

export class History {
    points = [];
    cursor = -1;
    pending = false; // whether the current command has received a key
    live = true; // false until the adapter reinstalls the selected frame
    frame = null;
    constructor(limit = null) {
        limit ??= 100;
        if (!Number.isInteger(limit)) throw new RangeError('historyLimit must be an integer');
        this.limit = Math.max(1, Math.min(250, limit));
    }
    get point() { return this.points[this.cursor]; }
    get hasTail() { return this.cursor < this.points.length - 1; }
    commit(point) {
        // Branch here even if the command took no game time.
        this.cursor++;
        this.points.length = this.cursor;
        this.join(point);
        if (this.cursor > this.limit) {
            this.points.shift();
            this.cursor--;
        }
    }
    join(point) {
        this.pending = false;
        point.frame = this.frame;
        this.points[this.cursor] = point;
    }
    seek(moves) {
        const last = this.points.length - 1;
        const next = Math.min(Math.max(this.cursor + moves, 0), last);
        // Even a clamped seek must discard count digits, the # prompt and
        // any tentative undo conduct already applied on the first key.
        if (this.pending || next !== this.cursor) this.live = false;
        this.pending = false;
        this.cursor = next;
        return this.point;
    }
}
