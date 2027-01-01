// assets/news.js — single source of truth for the contest news feed.
//
// Both the front page and /leaderboard/ (and /leaderboard/phase1/) render their News section from
// NEWS_ITEMS below. To post news, add ONE entry to the TOP of this list:
//
//   { date: 'YYYY-MM-DD', dateText: 'Month D, YYYY',
//     href: '/my-article/',            // optional: makes the card clickable
//     html: `<strong>Title:</strong> body html...` },
//
// Items on the most recent date stay visible. Earlier dates fold into
// "Older news". Do not use backticks or ${ } inside html bodies.

const NEWS_ITEMS = [
    {
        date: '2027-01-01',
        dateText: 'January 1, 2027',
        href: '/phase2-winners/',
        html: `<strong>The Race to the Finish:</strong>
        The contest is over. Congratulations to Vincent Tjeng (vtjeng), the
        winner, to Owen Lockwood (lockwo) after a close race, to Jon Bell
        (jon-bell), and to every participant. Plus the last bug no leading
        port fixed.`,
    },
    {
        date: '2027-01-01',
        dateText: 'January 1, 2027',
        href: '/someone-is-helping-you/',
        html: `<strong>You Feel Like Someone Is Helping You</strong> &mdash;
        Guest essay by Teleport winner Vincent Tjeng. How his team grew
        from one coding agent to seven, why he went back to one, and
        what his dashboards told him along the way.`,
    },
    {
        date: '2026-12-27',
        dateText: 'December 27, 2026',
        href: '/two-perfect-saves/',
        html: `<strong>Two Perfect Saves:</strong>
        Congratulations to jon-bell and vtjeng, whose ports now both score
        a perfect 25.0 on Livesnap. Plus a look at whether there is a
        trade-off between maintainability and correctness.`,
    },
    {
        date: '2026-12-15',
        dateText: 'December 15, 2026',
        href: '/reading-without-comments/',
        html: `<strong>Reading Without Comments:</strong>
        Phase Two readability is measured on your diff with the comments
        stripped out. A side experiment shows why: comments almost always
        make it harder for a reader on a budget to answer questions about
        the code.`,
    },
    {
        date: '2026-11-29',
        dateText: 'November 29, 2026',
        href: '/phase-two/',
        html: `<strong>Phase Two: The Land of Quendor</strong> &mdash; Phase One is complete: congratulations to the ten winners and the two wildcard contestants. Phase Two asks the finalists to keep their ports maintainable as they absorb an updated NetHack, add undo and portable saves, and host Quendor, a new branch of the dungeon in tribute to the fiftieth anniversaries of <em>Adventure</em> and <em>Zork</em>.`,
    },
    {
        date: '2026-11-26',
        dateText: 'November 26, 2026',
        href: '/thanksgiving-threshold/',
        html: `<strong>Thanksgiving Threshold</strong> &mdash; Happy Thanksgiving to all our contestants! At least ten entries will qualify for Phase 2. The changeover is Saturday, November 28, at 7:00 p.m. EST &mdash; read on for how to prepare your runtime JavaScript before Saturday&rsquo;s baseline snapshot.`,
    },
    {
        date: '2026-11-14',
        dateText: 'November 14, 2026',
        href: '/rereading-readability/',
        html: `<strong>Rereading Readability:</strong>
        serteal is our first 100% contestant, and has also jumped from
        last place to the top in readability, from 18% to 82%, with a
        new transpiler that emits JavaScript line for line with the C.
        A look at how it works, the latest numbers, and a note on the
        key-encoding fix in the recorder.`,
    },
    {
        date: '2026-10-31',
        dateText: 'October 31, 2026',
        href: '/reading-readability/',
        html: `<strong>Reading Readability:</strong>
        the aim of the contest is a readable port, but classic measures
        like function length and cyclomatic complexity miss what that
        means. A functional test, with a small language model answering
        hard NetHack questions from each port&rsquo;s code, scores the
        contestants.`,
    },
    {
        date: '2026-10-25',
        dateText: 'October 25, 2026',
        href: '/seeing-snakes/',
        html: `<strong>Seeing the Snakes:</strong>
        twelve new held-out sessions for the last month of phase 1,
        bringing the total to 100, and no entry gets every new screen
        right. A follow-up to Hunting Zombies on how contestants use
        static code analysis to find bugs that no recorded game has
        reached yet.`,
    },
    {
        date: '2026-07-16',
        dateText: 'July 16, 2026',
        href: '/hunting-zombies/',
        html: `<strong>Hunting Zombies:</strong>
        a code review of two contest entries finds a zombie that
        vanishes without ever being killed &mdash; what one pony
        fight reveals about testing, hidden state, and large-scale
        AI coding, and the oracle technique lockwo uses to keep its
        port honest.`,
    },
    {
        date: '2026-05-21',
        dateText: 'May 21, 2026',
        href: '/first-mimic/',
        html: `<strong>The First Mimic:</strong>
        a brief report from Berkeley on serteal&rsquo;s near-perfect
        transpilation score, the first in the qualifying round, and
        the unofficial trophy he took home. The contest remains
        wide open.`,
    },
    {
        date: '2026-05-12',
        dateText: 'May 12, 2026',
        html: `<strong>Several teleport-contest bugs fixed</strong>
        thanks to careful reports from
        <a href="https://github.com/xeophon">@xeophon</a>
        (<a href="https://github.com/davidbau/teleport-contest/issues/5">#5</a>)
        and <a href="https://github.com/serteal">@serteal</a>
        (<a href="https://github.com/davidbau/teleport-contest/issues/6">#6</a>):
        the public session corpus is back in sync between contest
        and judge (38 files re-recorded), <code>seed0030</code>'s
        seg-0 character mismatch is fixed, and the scorer now
        requires the cursor to land in the recorded position for a
        screen to count as matched. Pull the latest template and
        re-run <code>bash frozen/score.sh</code> to pick up the
        corrections.`,
    },
    {
        date: '2026-05-09',
        dateText: 'May 9, 2026',
        html: `<strong>Contest updates:</strong> several improvements. Forks
        now declare a category &mdash; <em>agentic</em>,
        <em>transpiled</em>, or <em>other</em> &mdash; by running
        <code>set-category.sh</code> once before it will be scored.
        Animation-frame parity is scored as a supplemental metric,
        supported by a new API. <a href="/play/">/play/&lt;owner&gt;/</a>
        now supports saving, loading, and an in-browser options editor
        at <a href="/nethackrc/">/nethackrc/</a>, and the persistence
        API was simplified to a single <code>opts.storage</code> handle
        so save/restore survives a browser reload. (serteal&rsquo;s
        port hasn&rsquo;t regressed; their sessions just need a small
        migration to fit the new API.) The corpus was re-recorded with
        instrumentation fixes. Phase 2 is clarified as a test of
        maintainability.`,
    },
    {
        date: '2026-05-08',
        dateText: 'May 8, 2026',
        html: `<strong>serteal</strong> has submitted the first transpiled solution &mdash;
        an Emscripten compilation of the C source into a JavaScript emulation of
        the C state machine, including a simulated C heap. Click serteal&rsquo;s
        name to inspect the JavaScript, and <strong>Play</strong> to play the
        working game in the browser. It is not yet a readable JS port, and there
        is still plenty of time to write one! <em>Can you build a port that beats
        the transpiler in Phase 2?</em>`,
    },
];

function newsItemHTML(n) {
    const timeEl = `<time datetime="${n.date}">${n.dateText}</time>`;
    if (n.href) {
        return `<article class="news-item news-item-link">
    <a href="${n.href}" class="news-item-link-wrap">
        ${timeEl}
        <p>${n.html} <span class="news-arrow" aria-hidden="true">&rarr;</span></p>
    </a>
</article>`;
    }
    return `<article class="news-item">
    ${timeEl}
    <p>${n.html}</p>
</article>`;
}

function newsFeedHTML(headingTag) {
    const h = headingTag || 'h3';
    const latest = NEWS_ITEMS[0].date;
    const featured = NEWS_ITEMS.filter(item => item.date === latest);
    const rest = NEWS_ITEMS.slice(featured.length);
    return `<${h}>News</${h}>
${featured.map(newsItemHTML).join('\n')}
<details class="news-older">
    <summary>Older news</summary>
${rest.map(newsItemHTML).join('\n')}
</details>`;
}

if (typeof document !== 'undefined') {
    const mount = document.querySelector('section.news-feed[data-news]');
    if (mount) {
        mount.innerHTML = newsFeedHTML(mount.getAttribute('data-heading') || 'h3');
    }
}
