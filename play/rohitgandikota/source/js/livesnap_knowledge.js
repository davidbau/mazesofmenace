// FIELDS 11.2/11.4: mutable object tables, discoveries and the fruit chain.
// The caller supplies native tables including all registered extension types.
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText } from './livesnap_native.js';
import { OCLASSES, SKILLS, ONAMES, NUM_OBJECTS } from './objects_data.js';
import { PL_FSIZ } from './const.js';

const strikes = ['none', 'piercing', 'slashing', 'piercing and slashing', 'whacking',
    'piercing and whacking', 'slashing and whacking', 'piercing, slashing, and whacking'];
const rays = ['not applicable', 'non-directional', 'immediate', 'ray'];
const numericClass = value => typeof value === 'string' ? OCLASSES[value] : value;
function directions(o) {
    const c = numericClass(o.oc_class);
    return c === OCLASSES.WAND_CLASS || c === OCLASSES.SPBOOK_CLASS ? rays
        : c === OCLASSES.WEAPON_CLASS || c === OCLASSES.BALL_CLASS || c === OCLASSES.CHAIN_CLASS
            || c === OCLASSES.TOOL_CLASS && o.oc_subtyp !== SKILLS.P_NONE ? strikes : ['none'];
}
function slots(tables) {
    return [...tables.entries('object'), ...tables.entries('objectAppearance')];
}

// src/o_init.c init_objects/init_oclass_probs: derive indexes, never shuffle.
// Extension types are appended outside the native random-generation ranges.
function classIndexes(objects) {
    const bases = new Array(OCLASSES.MAXOCLASSES + 2).fill(0);
    for (let i = OCLASSES.MAXOCLASSES; i < NUM_OBJECTS; i++)
        if (!bases[objects[i].oc_class]) bases[objects[i].oc_class] = i;
    bases[OCLASSES.MAXOCLASSES] = bases[OCLASSES.MAXOCLASSES + 1] = NUM_OBJECTS;
    for (let c = OCLASSES.MAXOCLASSES - 1; c >= 0; c--)
        if (!bases[c]) bases[c] = bases[c + 1];
    const oclass_prob_totals = bases.slice(0, OCLASSES.MAXOCLASSES).map((start, c) => {
        let sum = 0;
        for (let i = start; i < bases[c + 1]; i++) sum += objects[i].oc_prob;
        return sum;
    });
    return { bases, oclass_prob_totals };
}

export function projectObjectKnowledge(global, tables, descriptions) {
    const k = global.knowledge, s = global.staticOverlays;
    const root = { objects: tables.objects.map(o => ({ ...o, oc_class: numericClass(o.oc_class) })),
        obj_descr: descriptions.map(d => ({ ...d })), disco: [], ffruit: null,
        knowledge_extensions: structuredClone(k.extensions), static_overlay_extensions: structuredClone(s.extensions) };
    root.obj_descr[ONAMES.SLIME_MOLD].oc_name = 'fruit';
    const types = slots(tables), byKey = new Map(types.map(t => [t.key, t.cIndex])), phrases = new Map();
    for (const type of types) {
        const named = Object.hasOwn(s.objectDefinitions, type.key);
        const r = (named ? s.objectDefinitions : s.appearanceDefinitions)[type.key], o = root.objects[type.cIndex];
        check(r && o, type.key, 'object table overlay is absent');
        const source = r.descriptionSource === null ? type.cIndex : byKey.get(r.descriptionSource);
        check(source !== undefined, type.key, 'description source has no native slot');
        const phrase = nativeText(r.unidentifiedDescription);
        check(!phrases.has(source) || phrases.get(source) === phrase, type.key, 'shared description phrases disagree');
        phrases.set(source, phrase); root.obj_descr[source].oc_descr = phrase;
        Object.assign(o, { oc_name_idx: type.cIndex, oc_descr_idx: source, oc_tough: +r.tough,
            oc_color: tables.index('color', r.color), oc_material: tables.index('material', r.material) });
        if (!named) continue;
        o.oc_prob = r.generationProbability;
        const values = directions(o);
        o.oc_dir = values === rays && r.directionBehavior === 'none' ? tables.objects[type.cIndex].oc_dir
            : values.indexOf(r.directionBehavior);
        check(o.oc_dir >= 0 && values[o.oc_dir] !== undefined, type.key, 'direction does not apply to object class');
        const known = k.objectTypeKnowledge[type.key];
        check(known, type.key, 'object knowledge is absent');
        Object.assign(o, { oc_name_known: +known.nameKnown, oc_encountered: +known.encountered,
            oc_uname: nativeText(known.userName) });
        for (const side of ['buy', 'sell']) {
            const lo = known[`${side}PriceMinimumSeen`], hi = known[`${side}PriceMaximumSeen`];
            check((lo === null) === (hi === null), type.key, 'price bounds must both be present or absent');
            const min = lo === null ? -1 : nativeInteger(lo, type.key), max = hi === null ? 0 : nativeInteger(hi, type.key);
            check(lo === null || min >= 0 && min <= max, type.key, 'invalid price bounds');
            o[`oc_${side}_minseen`] = min; o[`oc_${side}_maxseen`] = max;
        }
    }
    Object.assign(root, classIndexes(root.objects));
    const next = [...root.bases], seen = new Set(); let last = -1;
    for (const key of k.objectDiscoveries) {
        const i = tables.index('object', key), c = root.objects[i].oc_class, slot = next[c]++;
        check(i >= ONAMES.FIRST_OBJECT && !seen.has(i) && slot > last && slot < root.bases[c + 1],
            key, 'discovery order cannot fit the native class slots');
        root.disco[slot] = i; seen.add(i); last = slot;
    }
    let tail = null; const fruitIds = new Set();
    for (const fruit of s.fruits) {
        const fid = nativeInteger(fruit.id.slice(6), fruit.id), fname = nativeText(fruit.name);
        check(fid >= 1 && fid <= 127 && !fruitIds.has(fid) && fname.length < PL_FSIZ,
            fruit.id, 'fruit cannot fit the native identity or name');
        const f = { fid, fname, nextf: null };
        if (tail) tail.nextf = f; else root.ffruit = f;
        tail = f; fruitIds.add(fid);
    }
    return root;
}

export function captureObjectKnowledge(root, tables) {
    const knowledge = { objectDiscoveries: (root.disco || []).filter(Boolean).map(i => tables.key('object', i)),
        objectTypeKnowledge: {}, extensions: structuredClone(root.knowledge_extensions || {}) };
    const staticOverlays = { fruits: [], objectDefinitions: {}, appearanceDefinitions: {},
        extensions: structuredClone(root.static_overlay_extensions || {}) };
    const types = slots(tables), byIndex = new Map(types.map(t => [t.cIndex, t.key]));
    const named = new Set([...tables.entries('object')].map(t => t.key));
    for (const type of types) {
        const o = root.objects[type.cIndex], source = byIndex.get(o.oc_descr_idx);
        check(source !== undefined, type.key, 'native description has no registered identity');
        const r = { unidentifiedDescription: wireText(root.obj_descr[o.oc_descr_idx].oc_descr || null, type.key),
            color: tables.key('color', o.oc_color), material: tables.key('material', o.oc_material), tough: !!o.oc_tough,
            descriptionSource: o.oc_descr_idx === type.cIndex ? null : source };
        if (!named.has(type.key)) { staticOverlays.appearanceDefinitions[type.key] = r; continue; }
        r.generationProbability = o.oc_prob; r.directionBehavior = directions(o)[o.oc_dir];
        check(r.directionBehavior !== undefined, type.key, 'unknown native direction');
        staticOverlays.objectDefinitions[type.key] = r;
        const known = { nameKnown: !!o.oc_name_known, encountered: !!o.oc_encountered,
            userName: wireText(o.oc_uname === 0 ? null : o.oc_uname ?? null, type.key) };
        for (const side of ['buy', 'sell']) {
            const min = o[`oc_${side}_minseen`] ?? -1, max = o[`oc_${side}_maxseen`] ?? 0;
            const unseen = min < 0 || min > max;
            known[`${side}PriceMinimumSeen`] = unseen ? null : wireInteger(min, type.key);
            known[`${side}PriceMaximumSeen`] = unseen ? null : wireInteger(max, type.key);
        }
        knowledge.objectTypeKnowledge[type.key] = known;
    }
    for (let f = root.ffruit; f; f = f.nextf)
        staticOverlays.fruits.push({ id: `fruit:${f.fid}`, name: wireText(f.fname, 'fruit.name') });
    return { knowledge, staticOverlays };
}
