// FIELDS.md 10.4: each worn object's mask, the slots that refer to it, and each monster's total must agree.
import { entityLink, refId, ruleset, invalid } from './livesnap-state.js';

const {objectWornMask, heroEquipmentSlots, punishmentSlots, monsterAggregateFlags} = ruleset.bitsets;
const maskOf = (objects, id) => BigInt(objects?.[id]?.wornMask ?? 0);
const maskFor = names => objectWornMask.flags.reduce((mask, flag) =>
    names.includes(flag.key) ? mask | BigInt(flag.value) : mask, 0n);
const knownMask = maskFor(objectWornMask.flags.map(flag => flag.key));
const weaponMask = maskFor(['primary weapon']), monsterMask = maskFor(monsterAggregateFlags);
const slotByMask = new Map(Object.entries(heroEquipmentSlots).map(([slot,names]) => [maskFor(names),slot]));
const equipmentMask = [...slotByMask.keys()].reduce((mask,bits) => mask | bits, monsterMask);

// Rebuild the hero's slots from the masks alone.
export function equipmentFor(inventory,objects) {
    const equipment = {};
    let used = 0n;
    for (const id of inventory ?? []) {
        if (!objects?.[id]) invalid('inventory object '+id);
        const mask = BigInt(objects[id].wornMask) & equipmentMask;
        if (!mask) continue;
        const slot = slotByMask.get(mask);
        if (!slot) invalid('hero equipment mask for '+id);
        if (used & mask) throw TypeError('Competing Livesnap hero equipment for '+slot);
        used |= mask;
        equipment[slot] = entityLink('objects',id);
    }
    return equipment;
}

export function checkWornMasks(global, levels) {
    const {inventory, equipment, punishment} = global.hero, worn = equipmentFor(inventory, global.entities.objects);
    for (const slot of slotByMask.values())
        if (refId(worn[slot]) !== refId(equipment[slot])) invalid('worn mask for ' + slot);
    const parts = [global, ...levels];
    for (const slot in punishmentSlots) {
        // NetHack's restore takes any object with the bit as the hero's ball or chain, wherever it lies.
        const slotMask = maskFor(punishmentSlots[slot]);
        const wearers = parts.flatMap(({entities:{objects}}) => Object.keys(objects ?? {}).filter(id => maskOf(objects, id) & slotMask));
        if (wearers.join() !== (refId(punishment?.[slot]) ?? '')) invalid('worn mask for ' + slot);
    }
    for (const {entities:{objects, monsters}} of parts) {
        for (const id in objects) if (maskOf(objects, id) & ~knownMask) invalid('worn mask for ' + id);
        for (const id in monsters) {
            const {inventory:carried, wornMask, wielded} = monsters[id];
            const total = (carried ?? []).reduce((mask, item) => mask | maskOf(objects, item), 0n) & monsterMask;
            if (total !== BigInt(wornMask) || (wielded && !(maskOf(objects, refId(wielded)) & weaponMask)))
                invalid('worn mask for ' + id);
        }
    }
}
