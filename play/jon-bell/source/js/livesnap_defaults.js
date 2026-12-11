// Schema-default omission and expansion, including module union types.
import { schema } from './livesnap_codecs.js';
const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

// Schema nodes are immutable; reuse their resolved shape across cells and saves.
const resolvedSchemaReferences = new WeakMap();
const resolveSchemaReference = node => {
    if (!node?.$ref) return node;
    if (!resolvedSchemaReferences.has(node))
        resolvedSchemaReferences.set(node, { ...resolveSchemaReference(schema.$defs[node.$ref.slice(8)]), ...node, $ref: undefined });
    return resolvedSchemaReferences.get(node);
};
const jsonValueType = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const emptyProperties = {}, propertyRows = new WeakMap();
function schemaPropertyRows(props) {
    let rows = propertyRows.get(props);
    if (!rows) propertyRows.set(props, rows = Object.entries(props).map(([k, prop]) =>
        [k, prop, prop['x-livesnap-default'] === true, JSON.stringify(prop.default)]));
    return rows;
}
/** A module type has the record shape of the ruleset type it is `like` (4.1.1): its key -> that type's. */
const moduleLikeTypes = new Map();
export function learnModuleDefaultTypes(bundle) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleLikeTypes.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleLikeTypes.set(key, like);
}
/** Whether `value` is in the union arm `node`, judged by its type and tags. */
function matchesSchemaUnionArm(value, node) {
    const arm = resolveSchemaReference(node), tag = moduleLikeTypes.get(value) ?? value, vt = jsonValueType(value);
    const type = arm.type, accepts = t => t === vt || t === 'integer' && vt === 'number';
    if (type && !(Array.isArray(type) ? type.some(accepts) : accepts(type))) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (vt !== 'object') return true;
    return (arm.required ?? []).every(k => k in value)
        && schemaPropertyRows(arm.properties ?? emptyProperties).every(([k, prop]) => !(k in value)
            || jsonValueType(value[k]) === 'object' || matchesSchemaUnionArm(value[k], prop));
}
export function portableSaveDefaults(value, node, restoreOmittedDefaults) {
    if (value === null || typeof value !== 'object') return value;
    let at = resolveSchemaReference(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);) at = resolveSchemaReference(arms.find(arm => matchesSchemaUnionArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value)) return at?.items ? value.map(item => item === null || typeof item !== 'object'
        ? item : portableSaveDefaults(item, at.items, restoreOmittedDefaults)) : value;
    if (jsonValueType(value) !== 'object') return value;
    const out = {}, props = at?.properties ?? emptyProperties;
    for (const [k, prop, isDef, defaultJSON] of schemaPropertyRows(props)) {
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restoreOmittedDefaults);
            if (restoreOmittedDefaults || !isDef || JSON.stringify(member) !== defaultJSON) out[k] = member;
        } else if (restoreOmittedDefaults && isDef) out[k] = prop.default === null || typeof prop.default !== 'object'
            ? prop.default : structuredClone(prop.default);
    }
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restoreOmittedDefaults);
    return out;
}
