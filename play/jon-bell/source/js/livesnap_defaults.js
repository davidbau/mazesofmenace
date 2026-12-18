// Both directions walk the same schema. Learn module types from this
// bundle first so a module key selects its native template's union arm.
// Only properties marked x-livesnap-default can disappear on export.
// Import fills absent defaults before any field codec reads the record.
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';
const defs = schema.$defs;

const defaultsFor = (value, fields) => Object.fromEntries(fields.split(' ').map(field => [field, value]));
export const COLUMN_DEFAULTS = {
    mapColumns: {
        terrain: "stone",
        ...defaultsFor(null, "orientation wallMode"),
        ...defaultsFor(false, "wallNonDiggable wallNonPassable doorTrapped sinkLootedPudding sinkLootedDishwasher sinkLootedRing treeLooted treeSwarmReleased throneLooted fountainLooted fountainWarned fountainBlessed graveEmpty graveDisturbed altarShrine altarSanctum digDownAllowed arborealSecretDoor lit wasLit roomEdge"),
        terrainTransitionResidue: 0,
        ...defaultsFor(null, "doorState drawbridgeDirection drawbridgeSubstrate ladderDirection iceOrigin altarAlignment"),
        seenDirections: 0,
        ...defaultsFor(null, "roomMembershipSearch room"),
    },
    cellMemoryColumns: {
        rememberedGlyph: { kind: "unexplored" },
        background: "unexplored",
        object: null,
        objectColor: null,
        trap: null,
        invisibleMonster: false,
        lastSeenTerrain: "stone",
    },
};

// In this schema every reference goes straight to a local definition.
// Sibling annotations describe defaults and target kinds, never the shape.
// fieldsOf reads defaults from the original property before this lookup.
const resolveRef = node => node?.$ref ? defs[node.$ref.slice(8)] : node;
const jsonValueType = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const noFields = {}, propertyRows = new WeakMap();
function fieldsOf(props) {
    let rows = propertyRows.get(props);
    if (!rows) {
        rows = Object.entries(props).map(([k, prop]) =>
            [k, prop, prop['x-livesnap-default'] === true ? JSON.stringify(prop.default) : null]);
        propertyRows.set(props, rows);
    }
    return rows;
}
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const moduleTemplates = new Map();
/** @param {"omit" | "restore"} mode */
export function bundleDefaults(bundle, mode) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
    return portableSaveDefaults(bundle, defs.bundle, mode === 'restore');
}

/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function matchesArm(value, node) {
    const arm = resolveRef(node), tag = moduleTemplates.get(value) ?? value, vt = jsonValueType(value);
    const { type } = arm;
    if (type && type !== vt && !(type === 'integer' && vt === 'number')) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (vt !== 'object') return true;
    return (arm.required ?? []).every(k => k in value)
        && fieldsOf(arm.properties ?? noFields).every(([k, prop]) => !(k in value)
            || jsonValueType(value[k]) === 'object' || matchesArm(value[k], prop));
}
export function portableSaveDefaults(value, node, restore) {
    if (value === null || typeof value !== 'object') return value;
    let at = resolveRef(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);)
        at = resolveRef(arms.find(arm => matchesArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value))
        return at?.items ? value.map(item => portableSaveDefaults(item, at.items, restore)) : value;
    const out = {}, props = at?.properties ?? noFields;
    for (const [k, prop, defaultJSON] of fieldsOf(props)) {
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restore);
            if (!restore && defaultJSON !== null && JSON.stringify(member) === defaultJSON) continue;
            out[k] = member;
        } else if (restore && defaultJSON !== null) {
            out[k] = JSON.parse(defaultJSON);
        }
    }
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restore);
    return out;
}
