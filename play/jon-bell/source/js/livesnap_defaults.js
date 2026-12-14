// Both directions walk the same schema. Learn module types from this
// bundle first so a module key selects its native template's union arm.
// Only properties marked x-livesnap-default can disappear on export.
// Import fills absent defaults before any field codec reads the record.
import { defs } from './livesnap_codecs.js';
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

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
    // The kit uses oneOf and anyOf for unions. Each type keyword
    // names one JSON type, with integers represented as JS numbers.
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
    // Both fixed arrays and variable lists retain every position.
    if (Array.isArray(value))
        return at?.items ? value.map(item => portableSaveDefaults(item, at.items, restore)) : value;
    const out = {}, props = at?.properties ?? noFields;
    for (const [k, prop, defaultJSON] of fieldsOf(props)) {
        // No explicit default means keep the value, including zero and
        // fixed arrays of zeros. An empty list can have a default of [].
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restore);
            if (!restore && defaultJSON !== null && JSON.stringify(member) === defaultJSON) continue;
            out[k] = member;
        } else if (restore && defaultJSON !== null) {
            // Reuse the comparison text to give each restored array or object its own copy.
            out[k] = JSON.parse(defaultJSON);
        }
    }
    // Preserve dictionary entries and extension payloads. This walk
    // applies defaults only. It does not validate closed core records.
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restore);
    return out;
}
