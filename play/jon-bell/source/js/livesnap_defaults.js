// Both directions walk the same schema. Learn module types from this
// bundle first so a module key selects its native template's union arm.
// Only properties marked x-livesnap-default can disappear on export.
// Import fills absent defaults before any field codec reads the record.
import { TERRAIN_DEFAULTS } from './livesnap_map_glyphs.js';
import { jsonEqual } from './livesnap_codecs.js';
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';
const schemaDefs = schema.$defs;

export const COLUMN_DEFAULTS = {
    mapColumns: {
        terrain: "stone",
        ...Object.assign(TERRAIN_DEFAULTS, {
            wallMode: null,
            wallNonDiggable: false,
            wallNonPassable: false,
            doorState: null,
            doorTrapped: false,
            terrainTransitionResidue: 0,
            drawbridgeDirection: null,
            drawbridgeSubstrate: null,
            sinkLootedPudding: false,
            sinkLootedDishwasher: false,
            sinkLootedRing: false,
            treeLooted: false,
            treeSwarmReleased: false,
            throneLooted: false,
            fountainLooted: false,
            fountainWarned: false,
            ladderDirection: null,
            iceOrigin: null,
            graveEmpty: false,
            altarAlignment: null,
            altarShrine: false,
            altarSanctum: false,
        }),
        orientation: null,
        fountainBlessed: false,
        graveDisturbed: false,
        digDownAllowed: false,
        arborealSecretDoor: false,
        lit: false,
        wasLit: false,
        seenDirections: 0,
        roomMembershipSearch: null,
        room: null,
        roomEdge: false,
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

// The columns a save spelled out though every cell holds the default. The next export repeats them.
export const preservedAllDefaultColumnsFromImport = (columns, defaults) => Object.keys(columns).filter(field => field !== 'lastSeenTerrain'
    && columns[field].every(value => jsonEqual(value, defaults[field])));

// In this schema every reference goes straight to a local definition.
// Sibling annotations describe defaults and target kinds, never the shape.
// schemaProperties reads x-livesnap-default from the original property before this lookup.
const resolveRef = node => node?.$ref ? schemaDefs[node.$ref.slice('#/$defs/'.length)] : node;
const jsonValueType = value => {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    return typeof value;
};
const EMPTY_PROPS = {}, propertyRows = new WeakMap();
function schemaProperties(props) {
    let rows = propertyRows.get(props);
    if (!rows) {
        rows = Object.entries(props).map(([key, prop]) =>
            [key, prop, prop['x-livesnap-default'] === true ? JSON.stringify(prop.default) : null]);
        propertyRows.set(props, rows);
    }
    return rows;
}
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const moduleTemplates = new Map();
/** @param {"omit" | "restore"} mode */
export function applySchemaDefaults(bundle, mode) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
    return portableSaveDefaults(bundle, schemaDefs.bundle, mode === 'restore');
}

/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function matchesArm(value, node) {
    const arm = resolveRef(node), tag = moduleTemplates.get(value) ?? value, valueType = jsonValueType(value);
    const { type } = arm;
    if (type && type !== valueType && !(type === 'integer' && valueType === 'number')) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (valueType !== 'object') return true;
    return (arm.required ?? []).every(key => key in value)
        && schemaProperties(arm.properties ?? EMPTY_PROPS).every(([key, prop]) => !(key in value)
            || jsonValueType(value[key]) === 'object' || matchesArm(value[key], prop));
}
function portableSaveDefaults(value, node, restore) {
    if (value === null || typeof value !== 'object') return value;
    let schemaNode = resolveRef(node);
    for (let arms; (arms = schemaNode?.oneOf ?? schemaNode?.anyOf);)
        schemaNode = resolveRef(arms.find(arm => matchesArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value))
        return schemaNode?.items ? value.map(item => portableSaveDefaults(item, schemaNode.items, restore)) : value;
    const out = {}, props = schemaNode?.properties ?? EMPTY_PROPS;
    for (const [key, prop, defaultJSON] of schemaProperties(props)) {
        if (key in value) {
            const member = portableSaveDefaults(value[key], prop, restore);
            const omitWireDefault = !restore && defaultJSON !== null && JSON.stringify(member) === defaultJSON;
            if (omitWireDefault) continue;
            out[key] = member;
        } else if (restore && defaultJSON !== null) {
            out[key] = JSON.parse(defaultJSON);
        }
    }
    for (const key of Object.keys(value))
        if (!Object.hasOwn(props, key)) out[key] = portableSaveDefaults(value[key], schemaNode?.additionalProperties, restore);
    return out;
}
