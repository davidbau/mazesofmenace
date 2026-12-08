// Every finalist has a browser build in the site's play directory.
export function playLink(owner) {
    const handle = encodeURIComponent(owner);
    return `<a class="lb-btn play" href="/play/${handle}/" data-play-owner="${handle}" aria-label="Play ${handle}’s hosted build" title="Play the hosted browser build">Play</a>`;
}

// The judge loads each Play build in a headless browser when it changes and
// records in /play/status.json whether it starts.  A build that failed (for
// example one that calls Node-only APIs) gets a disabled button whose tooltip
// says why.  A build with no entry keeps its button.
export async function markUnplayable(root = document) {
    let status;
    try { status = await (await fetch('/play/status.json', { cache: 'no-store' })).json(); } catch { return; }
    for (const a of root.querySelectorAll('a.play[data-play-owner]')) {
        const entry = status?.owners?.[decodeURIComponent(a.dataset.playOwner)];
        if (!entry || entry.playable !== false) continue;
        const span = document.createElement('span');
        span.className = a.className + ' disabled';
        span.textContent = 'Play';
        span.setAttribute('aria-disabled', 'true');
        span.tabIndex = 0;
        span.title = `This build does not run in a browser: ${entry.reason ?? 'it failed to start'} `
            + `It is judged under Node, where it may run normally.`;
        a.replaceWith(span);
    }
}
