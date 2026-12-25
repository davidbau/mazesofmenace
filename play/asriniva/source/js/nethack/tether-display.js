// tmp_at owns this path. Store the reference's shown_on_map bit in the sign
// of the saved row so the existing native record and its checkpoints suffice.
const TMP_AT_MAX_GLYPHS = 160, IN_SIGHT = 2;
export function installTetherDisplay(C) {
    const visible = (x, y) => {
        const rows = C.display_read_instance_globals_v_viz_array(C.gv);
        return Boolean(C.readUint8At(C.readPointerAt(rows + y * 8) + x) & IN_SIGHT);
    };
    const point = (id, i) => C.display_address_tmp_glyph_saved(id) + i * C.sizes['struct nhcoord'];
    const writeY = (at, y) => { C.field(at, 'nhcoord', 'y').value = y; };
    const row = at => {
        const y = C.display_read_nhcoord_y(at);
        return y < 0 ? ~y : y;
    };
    C.advanceTether = (id, x, y, glyph, show, tether, flush) => {
        const count = C.field(id, 'tmp_glyph', 'sidx');
        if (count.value >= TMP_AT_MAX_GLYPHS) return;
        let draw = true;
        if (count.value) {
            const prev = point(id, count.value - 1), py = row(prev);
            draw = visible(C.display_read_nhcoord_x(prev), py);
            writeY(prev, draw ? py : ~py);
            if (draw) show(C.display_read_nhcoord_x(prev), py, tether(C.display_read_nhcoord_x(prev), py));
        }
        const current = point(id, count.value++), seen = visible(x, y);
        C.field(current, 'nhcoord', 'x').value = x;
        writeY(current, seen ? y : ~y);
        if (draw && seen) show(x, y, glyph);
        flush(0);
    };
    C.finishTether = (id, backtrack, glyph, show, erase, flush, delay) => {
        const count = C.field(id, 'tmp_glyph', 'sidx');
        while (backtrack && count.value > 1) {
            const end = point(id, --count.value);
            if (C.display_read_nhcoord_y(end) >= 0) erase(C.display_read_nhcoord_x(end), C.display_read_nhcoord_y(end));
            const prev = point(id, count.value - 1), py = row(prev);
            if (visible(C.display_read_nhcoord_x(prev), py)) {
                writeY(prev, py);
                show(C.display_read_nhcoord_x(prev), py, glyph);
                flush(0);
                delay();
            }
        }
        for (let i = 0; i < count.value; i++) {
            const spot = point(id, i);
            if (C.display_read_nhcoord_y(spot) >= 0) erase(C.display_read_nhcoord_x(spot), C.display_read_nhcoord_y(spot));
        }
    };
}
