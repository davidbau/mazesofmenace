// Detached native entity/map staging. The parent installs the returned roots
// together with the remaining level, global, context and presentation owners.
import { GameMap } from './game.js';
import { allocateEntityIdentities, projectEntityOwnership, projectLevelStructure, captureLevelStructure, captureLevelOwnership } from './livesnap_structure.js';
import { projectObjectBody, captureObjectBody, captureObjectMigration } from './livesnap_object.js';
import { projectMonsterBody, captureMonsterBody, captureMonsterPlacement, captureMonsterPosition } from './livesnap_monster.js';
import { projectLevelMap, captureLevelMap } from './livesnap_map.js';
import { requireNative as check, entityRef } from './livesnap_native.js';

export function projectEntityMaps(state, tables, symbols) {
    const entities = allocateEntityIdentities(state);
    for (const [part, doc] of [['global', state.global], ...state.levels]) {
        for (const r of Object.values(doc.entities.objects)) projectObjectBody(r, part, state, entities, tables);
        for (const r of Object.values(doc.entities.monsters)) projectMonsterBody(r, entities, tables);
    }
    const { root, levels: owners } = projectEntityOwnership(state, entities), levels = new Map();
    for (const [id, doc] of state.levels) {
        const level = Object.assign(new GameMap(), projectLevelStructure(state, id, tables.registry, entities), owners.get(id));
        projectLevelMap(doc.map, level, tables, symbols);
        levels.set(id, level);
    }
    return { entities, root, levels };
}

// Capture obtains IDs and owning parts from actual root/level chains, not a
// previous save. Free objects reachable from command-context must be supplied
// by that owner. Embedded monster remnants never enter the live identity map.
export function indexNativeEntities(root, levels, freeObjects = []) {
    const entities = { objects: new Map(), monsters: new Map(), parts: new Map() };
    function add(kind, value, part) {
        const id = `${kind === 'objects' ? 'object' : 'monster'}:${value[kind === 'objects' ? 'o_id' : 'm_id']}`;
        if (entities[kind].has(id)) {
            check(entities[kind].get(id) === value && entities.parts.get(id) === part, id, 'duplicate or multiply owned native identity');
            return false;
        }
        entities[kind].set(id, value); entities.parts.set(id, part); return true;
    }
    function object(o, part) {
        if (!add('objects', o, part)) return;
        for (const child of o.cobj || []) object(child, part);
    }
    function monster(m, part) {
        if (!add('monsters', m, part)) return;
        for (const o of m.minvent || []) object(o, part);
    }
    for (const o of [...(root.invent || []), ...(root.migrating_objs || []), ...(root.billobjs || []), ...freeObjects]) object(o, 'global');
    for (const m of [...(root.migrating_mons || []), ...(root.mydogs || [])]) monster(m, 'global');
    for (const [part, level] of levels) {
        for (const o of [...level.objects, ...(level.buriedobjs || [])]) object(o, part);
        if (level !== root.level)
            for (const o of level._saved_billobjs || []) object(o, 'global');
        for (const m of level.monsters) monster(m, part);
    }
    return entities;
}

export function captureEntityMaps(root, levels, tables, wallSets, freeObjects = []) {
    const entities = indexNativeEntities(root, levels, freeObjects);
    const documents = new Map([['global', { entities: { objects: {}, monsters: {} } }],
        ...[...levels].map(([id, level]) => [id, { entities: { objects: {}, monsters: {} },
            ...captureLevelStructure(level, tables.registry, entities),
            ordering: captureLevelOwnership(level, entities), map: captureLevelMap(level, tables, wallSets.get(id)) }])]);
    const ref = (o, kind, part) => entityRef(o, kind, part, entities);
    const billOwners = new Map();
    for (const m of entities.monsters.values()) {
        const shop = m.eshk || m.mextra?.eshk;
        for (const b of (shop?.bill || []).slice(0, shop?.billct || 0)) if (b.useup) {
            check(!billOwners.has(b.bo_id), `object:${b.bo_id}`, 'used-up object occurs on multiple shop bills');
            billOwners.set(b.bo_id, m);
        }
    }
    for (const [id, o] of entities.objects) {
        const part = entities.parts.get(id), where = o.where ?? 0;
        let placement;
        switch (where) {
        case 0: placement = { kind: 'free' }; break;
        case 1: case 6: placement = { kind: where === 1 ? 'floor' : 'buried', level: part }; break;
        case 2: placement = { kind: 'contained', container: ref(o.ocontainer, 'objects', part) }; break;
        case 3: placement = { kind: 'hero-inventory' }; break;
        case 4: placement = { kind: 'monster-inventory', monster: ref(o.ocarry, 'monsters', part) }; break;
        case 5: placement = captureObjectMigration(o, tables); break;
        case 7: placement = { kind: 'shop-bill', shopkeeper: ref(billOwners.get(o.o_id), 'monsters', part) }; break;
        case 9: placement = { kind: 'deleted' }; break;
        default: check(false, id, 'native object is not at a checkpoint placement');
        }
        documents.get(part).entities.objects[id] = { ...captureObjectBody(o, part, entities, tables), placement,
            position: where === 1 || where === 6 ? [o.ox, o.oy] : null,
            contents: (o.cobj || []).map(child => `object:${child.o_id}`) };
    }
    for (const [id, m] of entities.monsters) {
        const part = entities.parts.get(id), placement = captureMonsterPlacement(m, root.mydogs?.includes(m));
        documents.get(part).entities.monsters[id] = { ...captureMonsterBody(m, placement, tables), placement,
            position: captureMonsterPosition(m, placement), inventory: (m.minvent || []).map(o => `object:${o.o_id}`),
            wielded: m.mw ? ref(m.mw, 'objects', part) : null };
    }
    return { entities, documents };
}
