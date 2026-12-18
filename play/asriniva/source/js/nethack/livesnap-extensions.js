// Keep optional presentation keys with their owner. Other supported extensions
// have to appear in the manifest requirements when used.
function names(fields) {
    for (const key of Object.keys(fields)) fields[key] = 'org.nethack.' + fields[key];
    return fields;
}
const presentation = names({
    displayedGold: 'tty-displayed-gold',
    displayedPower: 'tty-displayed-power',
    inactiveRow: 'tty-inactive-message-row',
    menuPatternBytes: 'menu-pattern-bytes',
    moreKey: 'tty-more-key',
    overlapRow: 'tty-overlapping-status-row',
    recall: 'tty-combination-recall',
    statusBytes: 'status-rule-bytes',
    statusHighlights: 'tty-status-highlights',
    statusLiterals: 'status-literals',
    ttyMap: 'tty-map',
});
export const optionalTtyExtensions = new Set(Object.values(presentation));
export const snap = Object.freeze({
    ...presentation,
    ...names({
        absentMonster: 'absent-region-monster',
        alignmentCache: 'tutorial-alignment-cache',
        annotationBytes: 'level-annotation-bytes',
        originalBirth: 'original-birth',
        bindingBytes: 'binding-bytes',
        bindingOrder: 'binding-order',
        cemeteryBytes: 'cemetery-text-bytes',
        configOptions: 'config-options',
        covered: 'covered-bindings',
        crashOptions: 'crash-options',
        customerBytes: 'shop-customer-name-bytes',
        emptyExtras: 'empty-entity-extras',
        engravingBytes: 'engraving-text-bytes',
        fruitBytes: 'fruit-name-bytes',
        killerBytes: 'killer-name-bytes',
        mapOptions: 'map-options',
        messageBytes: 'message-history-bytes',
        messagePattern: 'message-pattern-bytes',
        monsterBytes: 'monster-name-bytes',
        objectBytes: 'object-name-bytes',
        overviewFallback: 'overview-cemetery-fallback',
        pendingCloud: 'pending-cloud-occlusion',
        pendingRegions: 'pending-level-regions',
        pickupPattern: 'pickup-pattern-bytes',
        promptKey: 'extended-prompt-key',
        reflection: 'reflection-backing-glyphs',
        saddleHistory: 'saddle-carrier-history',
        soundOption: 'sound-option',
        stylusBytes: 'engraving-command-bytes',
        terrain: 'terrain-placement',
        timerIds: 'timer-identities',
        transfer: 'pending-hero-transfer',
        trapSetting: 'trap-setting',
        travelCursor: 'travel-cursor',
        ttyOptions: 'tty-options',
        typeBytes: 'object-type-name-bytes',
        wishBytes: 'wish-history-bytes',
        wizardOptions: 'wizard-options',
    }),
    descriptions: 'ai.mazesofmenace.phase2.map-descriptions.v1',
    modules: 'ai.mazesofmenace.phase2.modules.v1'
});
