// Both directions walk the same schema. Learn module types from this
// bundle first so a module key selects its native template's union arm.
// Only properties marked x-livesnap-default can disappear on export.
// Import fills absent defaults before any field codec reads the record.
import { schema } from './livesnap_codecs.js';
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

// Schema nodes are immutable; reuse their resolved shape across cells and saves.
const resolved = new WeakMap();
const resolveRef = node => {
    if (!node?.$ref) return node;
    if (!resolved.has(node))
        resolved.set(node, { ...resolveRef(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined });
    return resolved.get(node);
};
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
function bundleDefaults(bundle, restore) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
    return portableSaveDefaults(bundle, schema.$defs.bundle, restore);
}
export const omitSchemaDefaults = bundle => bundleDefaults(bundle, false);
export const restoreSchemaDefaults = bundle => bundleDefaults(bundle, true);

/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function matchesArm(value, node) {
    const arm = resolveRef(node), tag = moduleTemplates.get(value) ?? value, vt = jsonValueType(value);
    const type = arm.type, accepts = t => t === vt || t === 'integer' && vt === 'number';
    if (type && !(Array.isArray(type) ? type.some(accepts) : accepts(type))) return false;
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
    if (Array.isArray(value)) {
        if (!at?.items) return value;
        // Both fixed arrays and variable lists retain every position.
        return value.map(item => portableSaveDefaults(item, at.items, restore));
    }
    const out = {}, props = at?.properties ?? noFields;
    for (const [k, prop, defaultJSON] of fieldsOf(props)) {
        // No explicit default means keep the value, including zero and
        // fixed arrays of zeros. An empty list can have a default of [].
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restore);
            if (!restore && defaultJSON !== null && JSON.stringify(member) === defaultJSON) continue;
            out[k] = member;
        } else if (restore && defaultJSON !== null) {
            const initial = prop.default;
            out[k] = initial && typeof initial === 'object' ? structuredClone(initial) : initial;
        }
    }
    // Preserve dictionary entries and extension payloads. This walk
    // applies defaults only. It does not validate closed core records.
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restore);
    return out;
}
