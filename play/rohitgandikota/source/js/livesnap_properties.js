// FIELDS 3.4: all raw intrinsic, extrinsic and blocked words, including zero.
import { propertynames } from './timeout.js';
import { propertyExtrinsic, setPropertyExtrinsic } from './hero_properties.js';
import { requireNative, nativeInteger, wireInteger } from './livesnap_native.js';

function intrinsicKey(property) {
    const native = propertynames.find(p => p.prop_num === property.cIndex);
    requireNative(native, `properties.${property.key}`, 'native property is not registered');
    return native.key;
}

export function captureHeroProperties(u, registry) {
    return Object.fromEntries(registry.enums.property.map(property => {
        const key = intrinsicKey(property), path = `hero.properties.${property.key}`;
        const intrinsic = (key.startsWith('H') ? u.intrinsic : u.uprops)?.[key];
        return [property.key, {
            intrinsic: wireInteger(intrinsic, `${path}.intrinsic`),
            extrinsic: wireInteger(propertyExtrinsic(u, property.cToken), `${path}.extrinsic`),
            blocked: wireInteger(u.blocked?.[property.cToken], `${path}.blocked`),
        }];
    }));
}

// Stage every conversion before changing the hero. Other native fields, such
// as the no-property worn mask in slot 0, belong to their existing owners.
export function installHeroProperties(u, properties, registry) {
    const staged = { intrinsic: { ...u.intrinsic }, uprops: { ...u.uprops },
        extrinsic: { ...u.extrinsic }, blocked: { ...u.blocked },
        EWounded_legs: u.EWounded_legs ?? 0 };
    for (const property of registry.enums.property) {
        const key = intrinsicKey(property), path = `hero.properties.${property.key}`;
        const record = properties[property.key];
        requireNative(record, path, 'property triple is absent');
        const intrinsic = nativeInteger(record.intrinsic, `${path}.intrinsic`);
        const extrinsic = nativeInteger(record.extrinsic, `${path}.extrinsic`);
        const blocked = nativeInteger(record.blocked, `${path}.blocked`);
        const owner = key.startsWith('H') ? staged.intrinsic : staged.uprops;
        if (intrinsic) owner[key] = intrinsic;
        else delete owner[key];
        setPropertyExtrinsic(staged, property.cToken, extrinsic);
        if (blocked) staged.blocked[property.cToken] = blocked;
        else delete staged.blocked[property.cToken];
        // The boolean reader's cache can retain an older positive timeout.
        // Its authority is the intrinsic word, never that cached value.
        if (property.cToken === 'HALLUC') {
            if (intrinsic) staged.uprops.HALLUC = intrinsic;
            else delete staged.uprops.HALLUC;
        }
    }
    Object.assign(u, staged);
}
