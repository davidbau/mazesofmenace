// Both directions walk the same schema. Learn module types from this
// bundle first so a module key selects its native template's union arm.
// Only properties marked x-livesnap-default can disappear on export.
// Import fills absent defaults before any field codec reads the record.
import { schema } from './livesnap_codecs.js';
const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

// Schema nodes are immutable; reuse their resolved shape across cells and saves.
const resolved = new WeakMap();
const resolveRef = node => {
    if (!node?.$ref) return node;
    if (!resolved.has(node))
        resolved.set(node, { ...resolveRef(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined });
    return resolved.get(node);
};
const jsonValueType = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const emptyProperties = {}, propertyRows = new WeakMap();
function propertyRowsFor(props) {
    let rows = propertyRows.get(props);
    if (!rows) {
        rows = Object.entries(props).map(([k, prop]) =>
            [k, prop, prop['x-livesnap-default'] === true, JSON.stringify(prop.default)]);
        propertyRows.set(props, rows);
    }
    return rows;
}
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const moduleTemplates = new Map();
export function learnModuleDefaultTypes(bundle) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
}
/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function matchesArm(value, node) {
    const arm = resolveRef(node), tag = moduleTemplates.get(value) ?? value, vt = jsonValueType(value);
    const type = arm.type, accepts = t => t === vt || t === 'integer' && vt === 'number';
    if (type && !(Array.isArray(type) ? type.some(accepts) : accepts(type))) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (vt !== 'object') return true;
    return (arm.required ?? []).every(k => k in value)
        && propertyRowsFor(arm.properties ?? emptyProperties).every(([k, prop]) => !(k in value)
            || jsonValueType(value[k]) === 'object' || matchesArm(value[k], prop));
}
export function portableSaveDefaults(value, node, restoreDefaults) {
    if (value === null || typeof value !== 'object') return value;
    let at = resolveRef(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);)
        at = resolveRef(arms.find(arm => matchesArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value)) {
        if (!at?.items) return value;
        return value.map(item => item === null || typeof item !== 'object'
            ? item : portableSaveDefaults(item, at.items, restoreDefaults));
    }
    const out = {}, props = at?.properties ?? emptyProperties;
    for (const [k, prop, hasWireDefault, defaultJSON] of propertyRowsFor(props)) {
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restoreDefaults);
            // Required values, even zero and fixed arrays of zeros, survive
            // unless this property explicitly allows omission of that value.
            if (!restoreDefaults && hasWireDefault && JSON.stringify(member) === defaultJSON) continue;
            out[k] = member;
        } else if (restoreDefaults && hasWireDefault) {
            // Mutable defaults belong to this record. Never lend a shared
            // schema array or object to the running game.
            out[k] = prop.default === null || typeof prop.default !== 'object'
                ? prop.default : structuredClone(prop.default);
        }
    }
    // Preserve dictionary entries and extension payloads. This walk
    // applies defaults only. It does not validate closed core records.
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restoreDefaults);
    return out;
}
