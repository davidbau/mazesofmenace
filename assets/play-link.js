// Every finalist has a browser build in the site's play directory.
export function playLink(owner) {
    const handle = encodeURIComponent(owner);
    return `<a class="lb-btn play" href="/play/${handle}/" aria-label="Play ${handle}’s hosted build" title="Play the hosted browser build">Play</a>`;
}
