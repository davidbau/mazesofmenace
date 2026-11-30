// Livesnap FIELDS 9.4/9.5 and 10.2/10.3. Continuous native queues retain
// processing order. No start_timer/new_light_source or C-load insertion.
import { requireNative as check, nativeInteger, wireInteger, entityRef } from './livesnap_native.js';

const ext = e => structuredClone(e || {});
const numericLevels = levels => [...levels.keys()].sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
function targetPosition(target, hero, kind) {
    if (kind === 'monsters') return [target.mx || 0, target.my || 0];
    switch (target.where) {
    case 1: case 6: return [target.ox, target.oy];
    case 2: return targetPosition(target.ocontainer, hero, 'objects');
    case 3: return [hero.ux, hero.uy];
    case 4: return [target.ocarry.mx, target.ocarry.my];
    default: return [0, 0];
    }
}

// Resolved targets are actual shared native identities, not reconstructed
// objects. These body passes also serve the current-level commit boundary.
export function projectTimer(r, object, tables) {
    return { tid: nativeInteger(r.id.slice(6), r.id), timeout: nativeInteger(r.deadline, r.id),
        kind: r.kind === 'object' ? 3 : 1, func_index: tables.index('timerAction', r.action), needs_fixup: 0,
        arg: r.kind === 'object' ? object : ((r.target.position[0] << 16) | r.target.position[1]), extensions: ext(r.extensions) };
}
export function projectLight(r, target, kind, hero) {
    check(r.heroAttached || target, r.id, 'persistent light has no native target');
    const [x, y] = target ? targetPosition(target, hero, kind) : [hero.ux, hero.uy];
    return { x, y, range: r.radius, type: r.heroAttached || kind === 'monsters' ? 2 : 1,
        id: r.heroAttached ? 1 : kind === 'objects' ? target.o_id : target.m_id, flags: 0, extensions: ext(r.extensions) };
}

export function projectSchedules(state, entities, tables, hero) {
    const current = state.manifest.currentLevel, root = { timer_base: [], light_sources: [] }, inactive = new Map();
    for (const id of state.levels.keys()) if (id !== current) inactive.set(id, { timer_base: [], light_sources: [] });
    const batch = part => part === 'global' || part === current ? root : inactive.get(part);
    for (const id of state.global.scheduler.timerQueue) {
        const r = state.global.entities.timers[id], object = r.kind === 'object'
            ? entities.objects.get(state.entities.resolve(r.target, 'global', 'objects').id) : null;
        const part = object ? entities.parts.get(`object:${object.o_id}`) : r.target.level;
        const timer = projectTimer(r, object, tables);
        check(batch(part), id, 'timer owner has no retained batch'); batch(part).timer_base.push(timer);
    }
    for (const ref of state.global.ordering.lightSources) {
        const entry = state.entities.resolve(ref, 'global', 'lightSources'), r = entry.record;
        const target = r.target ? state.entities.resolve(r.target, entry.partId) : null;
        const kind = target?.id.startsWith('object:') ? 'objects' : 'monsters',
            native = target ? entities[kind].get(target.id) : null;
        const part = target ? entities.parts.get(target.id) : 'global';
        batch(part).light_sources.push(projectLight(r, native, kind, hero));
    }
    return { root, inactive };
}

export function captureSchedules(root, levelRoots, current, entities, tables) {
    const timers = {}, timerQueue = [], lightSources = new Map([['global', {}], ...[...levelRoots.keys()].map(id => [id, {}])]);
    const lightOrder = [], localLightOrder = new Map([...levelRoots.keys()].map(id => [id, []]));
    const batches = [['global', root], ...numericLevels(levelRoots).filter(id => id !== current).map(id => [id, levelRoots.get(id)])];
    for (const [batchPart, owners] of batches) {
        for (const t of owners.timer_base || []) {
            const id = `timer:${t.tid}`;
            check(!timers[id] && (t.kind === 3 || t.kind === 1), id, 'duplicate timer or unsupported kind');
            const object = t.kind === 3 ? (t.needs_fixup ? entities.objects.get(`object:${t.arg}`) : t.arg) : null;
            const part = object ? entities.parts.get(`object:${object.o_id}`) : batchPart === 'global' ? current : batchPart;
            check(batchPart === 'global' ? part === 'global' || part === current : part === batchPart, id, 'timer stored in wrong owner batch');
            const action = tables.key('timerAction', t.func_index);
            check(tables.lookup('timerAction', action).targetKind === (t.kind === 3 ? 'object' : 'level'), id, 'timer action/target kind mismatch');
            timers[id] = { id, deadline: wireInteger(t.timeout, id), kind: t.kind === 3 ? 'object' : 'level', action,
                target: t.kind === 3 ? entityRef(object, 'objects', 'global', entities)
                    : { level: part, position: [(t.arg >>> 16) & 65535, t.arg & 65535] }, extensions: ext(t.extensions) };
            timerQueue.push(id);
        }
        for (const l of owners.light_sources || []) {
            const heroAttached = l.type === 2 && l.id === 1;
            check(l.type === 1 || l.type === 2, 'light', 'unsupported light source');
            check(l.id, 'light', 'camera flash is not a command-boundary light');
            const kind = l.type === 1 ? 'objects' : 'monsters', entityId = `${l.type === 1 ? 'object' : 'monster'}:${l.id}`;
            const target = heroAttached ? null : entities[kind].get(entityId), part = heroAttached ? 'global' : entities.parts.get(entityId);
            check(batchPart === 'global' ? part === 'global' || part === current : part === batchPart, entityId, 'light stored in wrong owner batch');
            const id = heroAttached ? 'light:hero' : `light:${entityId}`, group = lightSources.get(part);
            check(group && !group[id], id, 'duplicate or ownerless light');
            group[id] = { id, target: target ? entityRef(target, kind, part, entities) : null,
                heroAttached, radius: l.range, extensions: ext(l.extensions) };
            lightOrder.push({ $ref: `${part === 'global' ? '' : part}#/entities/lightSources/${id}` });
            if (part !== 'global') localLightOrder.get(part).push(id);
        }
    }
    return { timers, timerQueue, lightSources, lightOrder, localLightOrder };
}
