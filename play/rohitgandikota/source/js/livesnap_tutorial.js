// FIELDS 11.6; src/nhlua.c:1716-1794. Detached native tutorial owners only.
import * as C from './const.js';
import { requireNative as check, nativeInteger, wireInteger } from './livesnap_native.js';
import { projectHeroScalars, captureHeroScalars, captureHeroLinks, capturePunishmentGlyph } from './livesnap_hero.js';
import { captureHeroProperties, installHeroProperties } from './livesnap_properties.js';
import { projectObjectKnowledge, captureObjectKnowledge } from './livesnap_knowledge.js';
import { projectProgressState, captureProgressState } from './livesnap_progress.js';
import { projectRememberedGlyph, levelWallSet } from './livesnap_glyph.js';

// C copies struct you after setnotworn has cleared these separate globals.
// Their saved object masks, not the active hero's slots, recover the links.
const slots = [
    ['uarm', C.W_ARM], ['uarmc', C.W_ARMC], ['uarmh', C.W_ARMH],
    ['uarms', C.W_ARMS], ['uarmg', C.W_ARMG], ['uarmf', C.W_ARMF],
    ['uarmu', C.W_ARMU], ['uwep', C.W_WEP], ['uswapwep', C.W_SWAPWEP],
    ['uquiver', C.W_QUIVER], ['uamul', C.W_AMUL], ['uleft', C.W_RINGL],
    ['uright', C.W_RINGR], ['ublindf', C.W_TOOL], ['uball', C.W_BALL],
    ['uchain', C.W_CHAIN], ['uskin', C.I_SPECIAL],
];
const orders = [[], ['ball', 'chain'], ['chain', 'ball']];

function inventory(root, objects, entities) {
    const active = new Set(), suspended = new Set();
    function walk(obj, seen) {
        check(!seen.has(obj), 'tutorial.inventory', 'duplicate or cyclic inventory ownership');
        seen.add(obj);
        for (const child of obj.cobj || []) walk(child, seen);
    }
    for (const obj of root.invent || []) walk(obj, active);
    for (const obj of objects) {
        check(obj.where === C.OBJ_FREE, 'tutorial.inventory', 'suspended root is not free');
        walk(obj, suspended);
    }
    for (const obj of suspended) {
        const id = `object:${obj.o_id}`;
        check(!active.has(obj), id, 'active and suspended inventories overlap');
        check(entities.objects.get(id) === obj && entities.parts.get(id) === 'global',
            id, 'suspended object is absent from the global entity map');
    }
}

function savedSlots(objects) {
    const out = Object.fromEntries(slots.map(([field]) => [field, null]));
    for (const obj of objects) for (const [field, mask] of slots) {
        if (!(BigInt(obj.owornmask || 0) & BigInt(mask))) continue;
        if (field === 'uarm' && (BigInt(obj.owornmask) & BigInt(C.I_SPECIAL))) continue;
        check(out[field] === null, field, 'multiple suspended objects occupy a worn slot');
        out[field] = obj;
    }
    return out;
}

function authority(root, suspended) {
    check((root.u.uz.dnum === root.tutorial_dnum) === suspended,
        'tutorial.suspension', 'contradictory-authority: tutorial level and suspension disagree');
}

// The caller indexes root.gmst.invent as free global roots with indexNativeEntities.
export function captureTutorialState(root, tables, entities) {
    const stored = !!root.gmst_stored;
    authority(root, stored);
    check(stored === !!root.gmst, 'tutorial.suspension', 'native backup flag and data disagree');
    const record = { hungerWarningCompleted: !!root.tutorial_hunger_warning_completed, suspension: null };
    if (!stored) return record;
    const saved = root.gmst;
    inventory(root, saved.invent, entities);
    const u = { ...saved.ubak, ...savedSlots(saved.invent) };
    const view = { ...root, u, invent: saved.invent, spl_book: saved.spl_book, ubashmsg: false,
        youmonst: { cham: u.mcham }, disco: saved.disco, mvitals: saved.mvitals };
    const hero = captureHeroScalars(view, tables.registry, tables.dungeons, false).hero;
    const links = captureHeroLinks(view, entities.objects, entities.monsters, entities.parts);
    Object.assign(hero, { inventory: links.inventory, equipment: links.equipment,
        properties: captureHeroProperties(u, tables.registry), extensions: {} });
    Object.assign(hero.swallowing, links.swallowing); Object.assign(hero.riding, links.riding);
    hero.polymorph.appearance = { kind: 'self', value: null, descriptionKnown: false };
    check(orders[u.bc_order ?? 0], 'tutorial.punishment', 'unknown native ball/chain order');
    const wallSet = levelWallSet(root, u.uz);
    hero.punishment = { ...links.punishment, feltMask: u.bc_felt ?? 0,
        displayOrder: [...orders[u.bc_order ?? 0]],
        ballUnderlyingGlyph: capturePunishmentGlyph(u.bglyph, tables, wallSet),
        chainUnderlyingGlyph: capturePunishmentGlyph(u.cglyph, tables, wallSet) };
    const { progress, eggKnowledge } = captureProgressState(view, tables);
    record.suspension = { moves: wireInteger(saved.moves, 'tutorial.moves'), hero,
        objectDiscoveries: captureObjectKnowledge(view, tables).knowledge.objectDiscoveries,
        monsterVitality: progress.monsterVitality, eggKnowledge };
    return record;
}

// Entity allocation/ownership happens first. This stages data, never calls
// nh.gamestate, equips objects, renders, initializes Lua or consumes RNG.
export function projectTutorialState(record, root, tables, entities, symbols) {
    check(typeof record.hungerWarningCompleted === 'boolean', 'tutorial.hungerWarningCompleted', 'expected boolean');
    const suspended = record.suspension !== null;
    authority(root, suspended);
    const staged = { tutorial_hunger_warning_completed: record.hungerWarningCompleted,
        gmst_stored: suspended, gmst: null };
    if (!suspended) return staged;
    const saved = record.suspension, h = saved.hero;
    check(h.travelTarget === null && h.equipment.showBashingReminder === false
        && h.polymorph.appearance.kind === 'self' && h.polymorph.appearance.value === null
        && !h.polymorph.appearance.descriptionKnown && !Object.keys(h.extensions || {}).length,
        'tutorial.hero', 'non-neutral carrier or unsupported hero extension');
    const state = { global: { hero: h, time: {
        birthDatetime: new Date(root.ubirthday * 1000).toISOString().replace('.000Z', 'Z') } } };
    const projected = projectHeroScalars(state, tables.registry, tables);
    const u = projected.u;
    // Neutral carriers do not install active travel, display or appearance state.
    delete u.tx; delete u.ty;
    installHeroProperties(u, h.properties, tables.registry);
    function object(id) {
        const obj = entities.objects.get(id);
        check(obj && `object:${obj.o_id}` === id && entities.parts.get(id) === 'global', id, 'missing suspended global object');
        return obj;
    }
    const invent = h.inventory.map(object);
    inventory(root, invent, entities);
    function monster(ref) {
        if (ref === null) return null;
        const match = /^(?:(level:[1-9][0-9]*))?#\/entities\/monsters\/(monster:[1-9][0-9]*)$/.exec(ref.$ref);
        const mon = match && entities.monsters.get(match[2]);
        check(mon && entities.parts.get(match[2]) === (match[1] || 'global'), 'tutorial.hero', 'missing suspended monster reference');
        return mon;
    }
    u.ustuck = monster(h.swallowing.stuckTo); u.usteed = monster(h.riding.steed);
    const links = captureHeroLinks({ u: { ...u, ...savedSlots(invent) }, invent, ubashmsg: false },
        entities.objects, entities.monsters, entities.parts);
    for (const [key, value] of Object.entries(links.equipment))
        check(JSON.stringify(h.equipment[key]) === JSON.stringify(value), `tutorial.equipment.${key}`, 'reference disagrees with saved worn mask');
    for (const key of ['ball', 'chain'])
        check(JSON.stringify(h.punishment[key]) === JSON.stringify(links.punishment[key]), 'tutorial.punishment', 'reference is not in the saved inventory masks');
    u.bc_felt = h.punishment.feltMask;
    u.bc_order = orders.findIndex(order => JSON.stringify(order) === JSON.stringify(h.punishment.displayOrder));
    check(u.bc_order >= 0, 'tutorial.punishment', 'invalid ball/chain order');
    u.bglyph = projectRememberedGlyph(h.punishment.ballUnderlyingGlyph, tables, symbols);
    u.cglyph = projectRememberedGlyph(h.punishment.chainUnderlyingGlyph, tables, symbols);
    const knowledge = captureObjectKnowledge(root, tables), progress = captureProgressState(root, tables);
    const global = { ...knowledge, progress: { ...progress.progress, monsterVitality: saved.monsterVitality } };
    global.knowledge = { ...knowledge.knowledge, objectDiscoveries: saved.objectDiscoveries, eggKnowledge: saved.eggKnowledge };
    staged.gmst = { moves: nativeInteger(saved.moves, 'tutorial.moves'), invent, ubak: u,
        spl_book: projected.spl_book,
        disco: projectObjectKnowledge(global, tables, root.obj_descr).disco,
        mvitals: projectProgressState({ global }, tables).mvitals };
    return staged;
}
