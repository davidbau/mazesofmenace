// LiveSnap extension names this port reads and writes.
// The tty presentation extensions live only in parts.presentation, which
// FIELDS.md compares on reload rather than on export.
export const snap = Object.freeze({
    alignmentCache: 'org.nethack.suspended-alignment-cache',
    engulfedSight: 'org.nethack.engulfed-line-of-sight',
    classOrder: 'org.nethack.monster-class-order',
    displayedBurden: 'org.nethack.tty-displayed-burden',
    displayedGold: 'org.nethack.tty-displayed-gold',
    displayedPower: 'org.nethack.tty-displayed-power',
    inactiveRow: 'org.nethack.tty-inactive-message-row',
    moreKey: 'org.nethack.tty-more-key',
    overlapRow: 'org.nethack.tty-overlapping-status-row',
    recall: 'org.nethack.tty-combination-recall',
    statusHighlights: 'org.nethack.tty-status-highlights',
    statusLiterals: 'org.nethack.status-literals',
    travelCursor: 'org.nethack.travel-cursor',
    ttyMap: 'org.nethack.tty-map',
    ttyOptions: 'org.nethack.tty-options',
    mapOptions: 'org.nethack.map-options',
    saddleHistory: 'org.nethack.saddle-carrier-history',
    descriptions: 'ai.mazesofmenace.phase2.map-descriptions.v1',
    modules: 'ai.mazesofmenace.phase2.modules.v1'
});
// FIELDS.md defines these record extensions itself, so manifest.requirements omits them.
export const registeredExtensions = new Set([snap.saddleHistory]);
