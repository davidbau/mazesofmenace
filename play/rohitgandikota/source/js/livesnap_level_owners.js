// Join the remaining level owners to the entity/map identity passes. The
// parent commits these roots together with hero/global/presentation state.
import { projectEntityMaps } from './livesnap_world.js';
import { projectLevelFeatures, captureLevelFeatures, captureWorms } from './livesnap_level.js';
import { projectSchedules, captureSchedules } from './livesnap_schedule.js';

export function projectLevelOwners(state, tables, symbols, hero) {
    const world = projectEntityMaps(state, tables, symbols), levelRoots = new Map(), lastActiveMoves = new Map();
    for (const [id, level] of world.levels) {
        const features = projectLevelFeatures(state, id, world.entities, tables);
        Object.assign(level, features.level);
        features.root.worms = level.worms;
        delete level.worms;
        levelRoots.set(id, features.root); lastActiveMoves.set(id, features.lastActiveMove);
    }
    const schedules = projectSchedules(state, world.entities, tables, hero);
    Object.assign(world.root, levelRoots.get(state.manifest.currentLevel), schedules.root);
    levelRoots.set(state.manifest.currentLevel, world.root);
    for (const [id, batch] of schedules.inactive) Object.assign(levelRoots.get(id), batch);
    return { ...world, levelRoots, lastActiveMoves };
}

export function captureLevelOwners(root, levels, levelRoots, lastActiveMoves, current, entities, tables) {
    const documents = new Map(), schedules = captureSchedules(root, levelRoots, current, entities, tables);
    for (const [id, level] of levels) {
        const owners = id === current ? root : levelRoots.get(id);
        const record = captureLevelFeatures(level, owners, id, lastActiveMoves.get(id), entities, tables, id !== current);
        const worms = captureWorms(owners.worms, level, id, entities);
        Object.assign(record.entities, { worms: worms.records, lightSources: schedules.lightSources.get(id) });
        Object.assign(record.ordering, { worms: worms.order, lightSources: schedules.localLightOrder.get(id) });
        documents.set(id, record);
    }
    return { documents, global: { entities: { timers: schedules.timers, lightSources: schedules.lightSources.get('global') },
        scheduler: { timerQueue: schedules.timerQueue }, ordering: { lightSources: schedules.lightOrder } } };
}
