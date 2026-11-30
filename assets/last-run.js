// Show the age of the published judging round, including while the tab stays open.
export function lastRunTime(timestamp) {
    const time = document.createElement('time');
    const run = Date.parse(timestamp);
    if (!Number.isFinite(run)) {
        time.textContent = 'Last run time unavailable';
        return time;
    }
    time.dateTime = new Date(run).toISOString();
    time.title = time.dateTime.replace('T', ' ').slice(0, 19) + ' UTC';
    function update() {
        const minutes = Math.max(0, Math.floor((Date.now() - run) / 60000));
        const [value, unit] = minutes >= 1440 ? [Math.floor(minutes / 1440), 'day']
            : minutes >= 60 ? [Math.floor(minutes / 60), 'hour'] : [minutes, 'minute'];
        time.textContent = minutes === 0 ? 'Last run less than a minute ago'
            : `Last run ${value} ${unit}${value === 1 ? '' : 's'} ago`;
    }
    update();
    setInterval(update, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
    return time;
}
