// Every finalist has a browser build in the site's play directory.
export function playLink(owner) {
    const handle = encodeURIComponent(owner);
    return `<a class="lb-btn play" href="/play/${handle}/" data-play-owner="${handle}" aria-label="Play ${handle}’s hosted build" title="Play the hosted browser build">Play</a>`;
}

// The judge loads each Play build in a headless browser when it changes and
// records in /play/status.json whether it starts, and how long it takes.  A
// build that failed (for example one that calls Node-only APIs) gets a
// disabled button whose tooltip says why; one that takes more than
// SLOW_START_MS to draw keeps its button, marked with a clock and its start
// time.  A build with no entry keeps its plain button.
const SLOW_START_MS = 5000;
export async function markPlayStatus(root = document) {
    let status;
    try { status = await (await fetch('/play/status.json', { cache: 'no-store' })).json(); } catch { return; }
    for (const a of root.querySelectorAll('a.play[data-play-owner]')) {
        const entry = status?.owners?.[decodeURIComponent(a.dataset.playOwner)];
        if (entry?.playable && entry.startMs > SLOW_START_MS) {
            const secs = Math.round(entry.startMs / 1000);
            a.classList.add('slow');
            a.innerHTML = 'Play <span aria-hidden="true">&#9719;</span>';
            a.title = `Slow to start: the game took about ${secs} s to appear when the judge last loaded it.`;
            a.setAttribute('aria-label', `Play ${a.dataset.playOwner}’s hosted build (takes about ${secs} seconds to start)`);
            continue;
        }
        if (!entry || entry.playable !== false) continue;
        const span = document.createElement('span');
        span.className = a.className + ' disabled';
        span.textContent = 'Play';
        span.setAttribute('aria-disabled', 'true');
        span.tabIndex = 0;
        span.title = `This build does not run in a browser: ${entry.reason ?? 'it failed to start'} `
            + `The contest rules require a submission to run both in the browser and under Node.`;
        a.replaceWith(span);
    }
}
