// Browser front end to the same createSession/step contract used for scoring.
export async function play(snapshot, nethackrc, storage) {
    const source = new URL('./source/', location.href);
    const [{ Terminal, KEY_BINDINGS }, { createSession }, response] = await Promise.all([
        import(new URL('frozen/terminal.js', location.href)),
        import(new URL(snapshot.adapter, source)),
        fetch('/assets/play-quendor.json'),
    ]);
    if (!response.ok) throw Error('Could not load Quendor');
    const terminal = new Terminal('game-container');
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const config = {
        seed, datetime: new Date().toISOString().slice(0, 19).replace(/\D/g, ''),
        tzOffset: 0, unix_username: 'wizard', nethackrc, jsModules: [await response.json()],
    };
    const { session, observation } = await createSession(config, { storage });
    const button = (id, action) => {
        const element = document.getElementById(id);
        element.onmousedown = event => event.preventDefault();
        element.onclick = () => { element.blur(); action(); };
    };
    button('new-game-btn', () => location.reload());
    button('play-again-btn', () => location.reload());
    button('save-btn', () => terminal.pushKey(83));
    button('clear-saves-btn', () => {
        if (confirm('Delete this fork’s saved games?')) {
            for (let i = storage.length - 1; i >= 0; i--) storage.removeItem(storage.key(i));
        }
    });

    function draw({ cells, cursor }) {
        cells.forEach((row, y) => row.forEach(({ ch, color, attr }, x) => {
            const fg = color === 'default' ? 7 : color;
            const old = terminal.grid[y][x];
            if (old.ch !== ch || old.color !== fg || old.attr !== attr) terminal.setCell(x, y, ch, fg, attr);
        }));
        terminal.cursSet(cursor.visible);
        terminal.setCursor(cursor.col, cursor.row);
    }
    try {
        let state = observation;
        for (;;) {
            for (const frame of state.animationFrames) {
                draw(frame);
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            draw(state.screen);
            if (state.phase === 'terminal') break;
            const key = await terminal.readKey({ bindings: KEY_BINDINGS.VI_KEYS });
            state = await session.step(String.fromCharCode(key));
        }
        document.getElementById('game-over-panel').classList.add('visible');
    } finally {
        await session.close();
    }
}
