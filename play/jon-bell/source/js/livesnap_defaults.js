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
    if (arm.type && ![arm.type].flat().some(t => t === vt || t === 'integer' && vt === 'number')) return false;
    if ('const' in arm) return arm.const === tag;
    if (arm.enum) return arm.enum.includes(tag);
    if (vt !== 'object') return true;
    return (arm.required ?? []).every(k => k in value)
        && Object.entries(arm.properties ?? {}).every(([k, prop]) => !(k in value)
            || jsonValueType(value[k]) === 'object' || matchesSchemaUnionArm(value[k], { ...resolveSchemaReference(prop), oneOf: undefined, anyOf: undefined }));
}
export function portableSaveDefaults(value, node, restoreOmittedDefaults) {
    let at = resolveSchemaReference(node);
    for (let arms; (arms = at?.oneOf ?? at?.anyOf);) at = resolveSchemaReference(arms.find(arm => matchesSchemaUnionArm(value, arm)) ?? arms[0]);
    if (Array.isArray(value)) return at?.items ? value.map(item => portableSaveDefaults(item, at.items, restoreOmittedDefaults)) : value;
    if (jsonValueType(value) !== 'object') return value;
    const out = {}, props = at?.properties ?? {};
    for (const [k, prop] of Object.entries(props)) {
        const isDef = prop['x-livesnap-default'] === true;
        if (k in value) {
            const member = portableSaveDefaults(value[k], prop, restoreOmittedDefaults);
            if (restoreOmittedDefaults || !isDef || JSON.stringify(member) !== JSON.stringify(prop.default)) out[k] = member;
        } else if (restoreOmittedDefaults && isDef) out[k] = structuredClone(prop.default);
    }
    for (const k of Object.keys(value))
        if (!Object.hasOwn(props, k)) out[k] = portableSaveDefaults(value[k], at?.additionalProperties, restoreOmittedDefaults);
    return out;
}
