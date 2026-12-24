// Each wire suffix gives its camelCase key unless followed by an explicit alias.
function names(list) {
    return Object.fromEntries(list.split(/\s+/).map(item => {
        const [suffix, key = suffix.replace(/-(.)/g, (_, c) => c.toUpperCase())] = item.split(':');
        return [key, 'org.nethack.' + suffix];
    }));
}
const presentation = names(`tty-displayed-gold:displayedGold tty-displayed-power:displayedPower
tty-inactive-message-row:inactiveRow menu-pattern-bytes tty-more-key:moreKey
tty-overlapping-status-row:overlapRow tty-combination-recall:recall status-rule-bytes:statusBytes
tty-status-highlights:statusHighlights status-literals tty-map`);
// Other supported extensions must appear in the manifest requirements when used.
export const snap = Object.freeze({
    ...presentation,
    ...names(`absent-region-monster:absentMonster tutorial-alignment-cache:alignmentCache
level-annotation-bytes:annotationBytes binding-bytes binding-order
cemetery-text-bytes:cemeteryBytes config-options covered-bindings:covered crash-options
shop-customer-name-bytes:customerBytes engraving-text-bytes:engravingBytes
fruit-name-bytes:fruitBytes killer-name-bytes:killerBytes map-options message-history-bytes:messageBytes
message-pattern-bytes:messagePattern monster-name-bytes:monsterBytes object-name-bytes:objectBytes
pending-cloud-occlusion:pendingCloud
pending-level-regions:pendingRegions pickup-pattern-bytes:pickupPattern extended-prompt-key:promptKey
reflection-backing-glyphs:reflection saddle-carrier-history:saddleHistory sound-option
engraving-command-bytes:stylusBytes terrain-placement:terrain timer-identities:timerIds
pending-hero-transfer:transfer trap-setting travel-cursor tty-options object-type-name-bytes:typeBytes
wish-history-bytes:wishBytes wizard-options`),
    descriptions: 'ai.mazesofmenace.phase2.map-descriptions.v1',
    modules: 'ai.mazesofmenace.phase2.modules.v1'
});
// FIELDS.md defines these record extensions itself, so manifest.requirements omits them.
export const registeredExtensions = new Set([snap.saddleHistory]);
const portPrivate = key => key.startsWith('org.nethack.') && !registeredExtensions.has(key);

// The reference writes no port-private extensions, and exports are compared with it after
// deleting only parts.presentation. Undo keeps them in its own replay points.
export function stripPrivateExtensions(record) {
    const {manifest, parts} = record.game;
    (function visit(node) {
        for (const key in node) {
            const value = node[key];
            if (value === null || typeof value !== 'object') continue;
            if (key === 'extensions' && !Array.isArray(value)) {
                const names = Object.keys(value), kept = names.filter(name => !portPrivate(name));
                if (!kept.length && names.length) delete node[key];
                else for (const name of names) if (portPrivate(name)) delete value[name];
            } else if (!Array.isArray(value) || value.some(item => item !== null && typeof item === 'object')) visit(value);
        }
    })({...parts, presentation: undefined});
    // The writer omits other empty maps (default {}) but always writes the global one.
    parts.global.extensions ??= {};
    const requirements = manifest.requirements?.filter(name => !portPrivate(name));
    if (requirements?.length) manifest.requirements = requirements;
    else delete manifest.requirements;
    return record;
}
