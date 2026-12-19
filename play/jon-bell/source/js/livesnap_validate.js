import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { MODULES, COLUMN_DEFAULTS, bundleDefaults } from './livesnap_defaults.js';
import { LOADSYMS } from './symbols.js';
import { SYM_CONTROL, SYM_PCHAR } from './const.js';
import { colornames } from './coloratt.js';
import { mapCell } from './livesnap_map_levels.js';

const defs = schema.$defs, { enums, bitsets } = registry;
const pairs = Object.entries, keys = Object.keys, values = Object.values;
const equal = (a, b) => a === b || !!a && !!b && typeof a === 'object' && typeof b === 'object'
    && Array.isArray(a) === Array.isArray(b) && keys(a).length === keys(b).length
    && keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
const check = (ok, where) => { if (!ok) throw new Error(`livesnap: invalid ${where}`); };
const unique = array => new Set(array).size === array.length;
const ordered = (array, value = x => x, strict = false) => array.every((entry, i) =>
    !i || (strict ? value(array[i - 1]) < value(entry) : value(array[i - 1]) <= value(entry)));
const cellIndex = ([x, y]) => y * 80 + x;
const directory = (order, table, where) => check(coverage(order, keys(table)), where);
const addBits = (map, object, bits) => map.set(object, (map.get(object) ?? 0n) | bits);
const coverage = (a, b) => { const set = new Set(a); return set.size === a.length && a.length === b.length && b.every(id => set.has(id)); };
const closed = (properties, required = keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const string = { type: 'string' }, integer = { type: 'integer' };
const envelope = closed({
    format: { const: 'mazes-phase2-session-3' }, game: defs.bundle,
    settings: closed({ historyEnabled: { type: 'boolean' } }),
    config: closed({ seed: integer, datetime: { type: 'string', pattern: '^[0-9]{14}$' }, tzOffset: integer,
        nethackrc: string, unix_username: string, configfile_path: string,
        jsModules: { type: 'array', minItems: 1, items: closed({ id: string, entry: string,
            files: { type: 'object', additionalProperties: string } }) },
    }, ['seed', 'datetime', 'nethackrc']),
});
const DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
const descriptions = closed({ descriptions: { type: 'array', minItems: 1, items: closed({
    position: defs.coord,
    text: { type: 'string', pattern: '^[^\\0\\r\\n]{1,160}$' },
    glyph: { anyOf: [{ type: 'string', pattern: '^[!-~]$' },
        { enum: LOADSYMS.filter(s => s.range === SYM_PCHAR).map(s => s.name) }] },
    color: { enum: colornames.map(c => c.name) },
}, ['position', 'text']) } });
const symbols = new Set(LOADSYMS.filter(s => s.range !== SYM_CONTROL).map(s => s.name));
const deref = n => n?.$ref ? defs[n.$ref.slice(8)] : n;
const types = new Map(enums.object.map(t => [t.key, t]));
const typeSchemas = new Set([defs.enum_object, ...defs.object.oneOf.map(a => a.properties.type),
    ...defs.monsterAppearance.oneOf.slice(3, 6).map(a => a.properties.value), defs.lockAttemptMethod.oneOf[0].properties.tool]);
const objectShapes = new Map();
for (const arm of defs.object.oneOf)
    for (const key of arm.properties.type.enum ?? [arm.properties.type.const]) objectShapes.set(key, arm);
const enumSets = new Map(), regexps = new Map(), terrainRules = {};
const includes = (choices, value) => {
    if (!enumSets.has(choices)) enumSets.set(choices, new Set(choices));
    return enumSets.get(choices).has(value);
};
const matchesPattern = (pattern, value) => {
    if (!regexps.has(pattern)) regexps.set(pattern, new RegExp(pattern));
    return regexps.get(pattern).test(value);
};

// Compile the finite terrain flag combinations once, never per map cell.
for (const { key: terrain, cIndex } of enums.terrain) {
    const rule = terrainRules[terrain] = {};
    for (let flags = 0; flags < 32; flags++) {
        const cell = mapCell.enc({ typ: cIndex, flags });
        for (const key of keys(defs.terrainFlagState.properties)) {
            const value = cell[key] ?? COLUMN_DEFAULTS.mapColumns[key];
            const field = rule[key] ??= {};
            field[value] = (field[value] ?? 0) | (1 << flags);
        }
    }
    for (const [field, only] of pairs({ fountainBlessed: 'fountain', graveDisturbed: 'grave', arborealSecretDoor: 'secret door' }))
        rule[field] = { true: terrain === only ? -1 : 0 };
    rule.digDownAllowed = { true: terrain === 'secret door' ? 0 : -1 };
    rule.orientation = {
        horizontal: ['fountain', 'grave'].includes(terrain) ? 0 : -1,
        vertical: /wall|door|bars|drawbridge/.test(terrain) && terrain !== 'lava wall' ? -1 : 0,
    };
}

export function validateModuleTypes(saved, loaded) {
    for (const kind of ['objectTypes', 'monsterTypes', 'artifactTypes'])
        check(equal(saved?.[kind] ?? [], loaded?.[kind] ?? []), `registered ${kind}`);
}

export function validatePortableSave(record) {
    let parts = record?.game?.parts ?? {};
    const mods = parts.global?.extensions?.[MODULES];
    const objectLikes = new Map(), monsterLikes = new Map(), extensions = new Set(), inactiveColumns = new WeakSet();
    for (const [kind, map] of [['objectTypes', objectLikes], ['monsterTypes', monsterLikes]])
        if (Array.isArray(mods?.[kind])) for (const t of mods[kind]) if (t) map.set(t.key, t.like);
    const scope = (ref, part) => {
        const [owner, path] = ref.$ref.split('#');
        return [owner || part, ...path.split('/').slice(2)];
    };
    const target = (ref, part) => {
        const [owner, kind, id] = scope(ref, part);
        return parts[owner]?.entities?.[kind]?.[id];
    };
    function fits(v, node, part) {
        const n = deref(node);
        if (n === undefined || n === true) return true;
        if (n === false) return false;
        if (n.type === 'boolean') return typeof v === 'boolean';
        if (n.type === 'integer') return Number.isSafeInteger(v) && !(v < n.minimum || v > n.maximum);
        const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
        if (n.type && type !== n.type) return false;
        const props = n.properties ?? {};
        const tag = (typeSchemas.has(n) ? objectLikes.get(v) : n === defs.enum_monster ? monsterLikes.get(v) : undefined) ?? v;
        if ('const' in n && tag !== n.const && !(n.const === '5.0.0' && v === '5.0.1')) return false;
        if (n.enum && !includes(n.enum, tag)
            && !(n === defs.enum_artifact && mods?.artifactTypes?.some(t => t.key === v))) return false;
        if (type === 'number' && (!Number.isFinite(v) || v < n.minimum || v > n.maximum)) return false;
        if (type === 'string' && ((n.pattern && !matchesPattern(n.pattern, v))
            || (n.minLength !== undefined || n.maxLength !== undefined) && ([...v].length < n.minLength || [...v].length > n.maxLength)
            || (n['x-livesnap-maximum'] && BigInt(v) > BigInt(n['x-livesnap-maximum'])))) return false;
        const test = arm => fits(v, arm, part);
        const shape = n === defs.object && objectShapes.get(objectLikes.get(v?.type) ?? v?.type);
        const arms = n === defs.object ? (shape ? [shape] : []) : n.oneOf ?? n.anyOf;
        if (n.oneOf && arms.filter(test).length !== 1 || n.anyOf && !arms.some(test)
            || n.allOf && !n.allOf.every(test) || n.if && test(n.if) && !test(n.then)) return false;
        if (type === 'array') {
            if (v.length < n.minItems || v.length > n.maxItems) return false;
            const first = v[0];
            if (v.every(value => value === first)) {
                if (first === null || first === false) inactiveColumns.add(v);
                return (!n.uniqueItems || v.length <= 1) && (!v.length || fits(first, n.items, part));
            }
            return (!n.uniqueItems || v.every((x, i) => !v.slice(0, i).some(y => equal(x, y))))
                && v.every((x, i) => i && equal(x, v[i - 1]) || fits(x, n.items, part));
        }
        if (type !== 'object') return true;
        if (n === defs.extensions && Object.hasOwn(v, MODULES)) return false;
        if (n.required && !n.required.every(k => props[k]?.['x-livesnap-default'] || Object.hasOwn(v, k))) return false;
        const member = deref(n.additionalProperties);
        const identified = member?.properties?.id || deref(member?.oneOf?.[0])?.properties?.id;
        for (const k of keys(v))
            if (identified && k !== v[k]?.id || !fits(k, n.propertyNames, part)
                || !fits(v[k], Object.hasOwn(props, k) ? props[k] : n.additionalProperties,
                    n === defs.bundle.properties.parts ? k : part)) return false;
        if (n === defs.extensions || n === defs.globalExtensions) {
            keys(v).forEach(k => extensions.add(k));
            if (Object.hasOwn(v, DESCRIPTIONS)) {
                if (v !== parts[part]?.extensions || !part.startsWith('level:') || !fits(v[DESCRIPTIONS], descriptions, part)) return false;
                const rows = v[DESCRIPTIONS].descriptions;
                if (!ordered(rows, row => cellIndex(row.position), true)
                    || !rows.every(({ position: [x, y] }) => x >= 1 && x <= 79 && y >= 0 && y <= 20)) return false;
            }
        }
        if (n === defs.terrainFlagState) terrain(Object.fromEntries(pairs(v).map(([k, x]) => [k, [x]])), 1);
        if (n === defs.room && v.fillingMode && !v.needsFilling) return false;
        if (n === defs.monster && values(v.extra ?? {})
            .some(x => x?.parentMonster !== undefined && x.parentMonster !== v.id)) return false;
        return n !== defs.entityRef || !!target(v, part) && (!node['x-livesnap-targetKinds']
            || node['x-livesnap-targetKinds'].includes(scope(v, part)[1]));
    }
    check(fits(record, envelope), 'structure/reference');
    // Column defaults are implicit; avoid copying or revisiting the large maps.
    const bodies = Object.fromEntries(pairs(parts).map(([id, p]) => [id, p.map ? { ...p, map: {} } : p]));
    const bundle = bundleDefaults({ ...record.game, parts: bodies }, 'restore'), m = bundle.manifest;
    for (const id of keys(parts)) if (parts[id].map) bundle.parts[id].map = parts[id].map;
    parts = bundle.parts;
    const g = parts.global, current = m.currentLevel, overlays = g.staticOverlays;
    const levels = m.levels.map(l => l.levelId);
    const supported = [MODULES, DESCRIPTIONS, 'org.nethack.saddle-carrier-history',
        'org.nethack.mail-response-command', 'ai.mazesofmenace.phase2.transfer-landing',
        ...['tty', 'wizard-options', 'pending-topline-move', 'deferred-goto-messages'].map(k => `org.mazesofmenace.${k}.v1`)];
    check(ordered(m.requirements)
        && m.requirements.every(k => extensions.has(k) && supported.includes(k)), 'requirements');
    check(extensions.has(DESCRIPTIONS) === m.requirements.includes(DESCRIPTIONS), 'map descriptions requirement');
    if (mods) check(mods.modules?.length && coverage(mods.modules.map(mod => mod.id), keys(mods.moduleState ?? {}))
        && mods.modules.every(mod => mods.moduleState?.[mod.id]?.__host_enabled === true)
        && m.requirements.includes(MODULES), 'enabled modules');
    check(m.gameId === g.identity.gameId && current === g.hero.level && levels.includes(current), 'manifest');
    check(!!g.tutorial.suspension === (g.dungeon.tutorialDungeon != null && parts[current]?.identity.dungeon === g.dungeon.tutorialDungeon), 'tutorial suspension');
    const refs = [m.global, ...m.levels.map(l => l.part), ...m.presentation ? [m.presentation] : []];
    check(coverage(refs.map(d => d.partId), keys(parts))
        && refs.every(d => parts[d.partId]?.format === d.format), 'parts');
    check(ordered(levels), 'level order');
    for (const [id, part] of pairs(parts)) {
        check(id === part.partId && (!part.ruleset || equal(part.ruleset, m.ruleset)), `${id} identity`);
    }
    const rows = kind => pairs(parts).flatMap(([part, body]) => values(body.entities?.[kind] ?? {}).map(v => [v, part]));
    const objects = rows('objects'), monsters = rows('monsters'), owned = new Set();
    function own(ids, part, kind, parent) {
        for (const id of ids) {
            const o = parts[part].entities.objects[id];
            check(o && !owned.has(o) && o.placement.kind === kind, 'ownership');
            owned.add(o);
            if (parent) check(target(o.placement[kind === 'contained' ? 'container' : 'monster'], part) === parent, 'owner');
            if (kind === 'floor' || kind === 'buried') check(o.placement.level === part && o.position, 'placement');
            own(o.contents, part, 'contained', o);
        }
    }
    own(g.ordering.migratingObjects, 'global', 'migrating');
    own(g.ordering.billObjects, 'global', 'shop-bill');
    directory([...g.ordering.migratingMonsters, ...g.ordering.followersInTransit], g.entities.monsters, 'monster order');
    for (const [ids, placement] of [[g.ordering.migratingMonsters, 'migrating'], [g.ordering.followersInTransit, 'following']])
        check(ids.every(id => g.entities.monsters[id].placement === placement), 'transit');
    const attached = new Map();
    const batch = part => part === 'global' || part === current ? 0 : Number(part.slice(6));
    const batches = owners => check(ordered(owners, batch), 'batch order');
    directory(g.scheduler.timerQueue, g.entities.timers, 'timer queue');
    batches(g.scheduler.timerQueue.map(id => {
        const t = g.entities.timers[id];
        check(enums.timerAction.some(a => a.key === t.action && a.targetKind === t.kind), 'timer action');
        if (t.kind === 'level') {
            check(levels.includes(t.target.level), 'timer level');
            return t.target.level;
        }
        const o = target(t.target, 'global');
        attached.set(o, (attached.get(o) ?? 0) + 1);
        return scope(t.target, 'global')[0];
    }));
    const lights = g.ordering.lightSources.map(ref => target(ref, 'global'));
    const allLights = rows('lightSources').map(([light, part]) => {
        check(!!light.target !== light.heroAttached
            && (light.target ? scope(light.target, part)[0] === part : part === 'global'), 'light owner');
        return light;
    });
    check(coverage(lights, allLights), 'light directory');
    batches(g.ordering.lightSources.map(ref => scope(ref, 'global')[0]));
    batches(g.ordering.billObjects.map(id => scope(g.entities.objects[id].placement.shopkeeper, 'global')[0]));
    for (const listing of m.levels) {
        const id = listing.levelId, l = parts[id], order = l?.ordering;
        check(l && listing.part.partId === id && l.levelId === id && l.identity.levelId === id
            && id === `level:${l.identity.ledger}` && equal(listing.roomOrder, l.roomOrder), `${id} directory`);
        directory(l.roomOrder, l.rooms, `${id} rooms`);
        for (const room of values(l.rooms)) check(room.subrooms.every(r => l.rooms[r]), 'subrooms');
        for (const kind of ['monsters', 'traps', 'engravings', 'stairs', 'regions', 'worms', 'lightSources'])
            directory(order[kind], l.entities[kind], `${id}/${kind} order`);
        check(equal(g.ordering.lightSources.filter(ref => scope(ref, 'global')[0] === id)
            .map(ref => scope(ref, 'global')[2]), order.lightSources), 'light projection');
        own(order.floorObjects, id, 'floor');
        own(order.buriedObjects, id, 'buried');
        check(coverage(order.piles.flatMap(p => p.objects), order.floorObjects), `${id} piles`);
        check(ordered(order.piles, pile => cellIndex(pile.at), true)
            && order.piles.every(pile => cellIndex(pile.at) >= 0 && pile.objects.length
                && pile.objects.every(id => equal(l.entities.objects[id].position, pile.at))), 'pile position');
        const count = l.map.width * l.map.height;
        for (const columns of [l.map.columns, l.map.memory]) check(values(columns).every(c => c.length === count), 'column length');
        terrain(l.map.columns, count, l.rooms);
        const water = l.waterLevel, steering = water?.heroSteeringBubble;
        if (water) {
            check(id === g.dungeon.levelAnchors[water.kind === 'water bubbles' ? 'waterPlane' : 'airPlane']
                && coverage(water.order, keys(water.bubbles)), 'bubble directory');
            check(!steering || (water.kind === 'water bubbles' && id === current && water.bubbles[steering]), 'bubble steering');
            for (const b of values(water.bubbles))
                check(b.rows.length === b.height && b.rows.every(row => row < 2 ** b.width), 'bubble bitmap');
        }
    }
    function terrain(columns, count, rooms) {
        const rules = Array.from({ length: count }, (_, i) => terrainRules[columns.terrain?.[i] ?? 'stone']);
        const allowed = Int32Array.from(rules, (rule, i) => rule.terrainTransitionResidue[columns.terrainTransitionResidue?.[i] ?? 0] ?? 0);
        for (const [field, column] of pairs(columns)) {
            if (field === 'terrain' || field === 'terrainTransitionResidue' || inactiveColumns.has(column) || !rules[0][field]) continue;
            for (let i = 0; i < count; i++) if (column[i] !== null && column[i] !== false)
                allowed[i] &= rules[i][field][column[i]] ?? 0;
        }
        for (let i = 0; i < count; i++) {
            const room = columns.room?.[i];
            check(allowed[i] && (!room || !columns.roomMembershipSearch?.[i] && rooms?.[room]), 'terrain');
        }
    }
    const flags = new Map(bitsets.objectWornMask.flags.map(f => [f.key, BigInt(f.value)]));
    const bits = names => names.reduce((mask, name) => mask | flags.get(name), 0n);
    const worn = o => BigInt(o.wornMask), claimed = new Map();
    function slots(refs, definitions, inv, part, hero) {
        let used = 0n;
        for (const [slot, names] of pairs(definitions)) {
            if (!refs[slot]) continue;
            const o = target(refs[slot], part), required = bits(names);
            check((worn(o) & required) === required && !(used & required)
                && !(slot === 'armor' && (worn(o) & flags.get('embedded skin'))), `slot ${slot}`);
            const owner = scope(refs[slot], part)[0], kind = o.placement.kind;
            check(hero ? (hero !== g.hero || owner === 'global' || owner === current)
                && (kind === 'free' && owner === 'global' || ['floor', 'buried'].includes(kind)
                    || slot === 'ball' && inv.includes(o)) : inv.includes(o), 'worn owner');
            used |= required;
            addBits(claimed, o, required);
        }
    }
    for (const hero of [g.hero, g.tutorial.suspension?.hero].filter(Boolean)) {
        own(hero.inventory, 'global', hero === g.hero ? 'hero-inventory' : 'free');
        const inv = hero.inventory.map(id => g.entities.objects[id]);
        slots(hero.equipment, bitsets.heroEquipmentSlots, inv, 'global');
        slots(hero.punishment, bitsets.punishmentSlots, inv, 'global', hero);
    }
    const armor = bits(bitsets.monsterAggregateFlags), artifacts = bits(['carried artifact effect', 'invoked artifact effect']);
    for (const [monster, part] of monsters) {
        own(monster.inventory, part, 'monster-inventory', monster);
        const inv = monster.inventory.map(id => parts[part].entities.objects[id]);
        slots({ primaryWeapon: monster.wielded }, { primaryWeapon: ['primary weapon'] }, inv, part);
        let aggregate = 0n;
        for (const o of inv) {
            const mask = worn(o) & armor;
            check(!(aggregate & mask), 'competing monster armor');
            aggregate |= mask;
            addBits(claimed, o, mask);
        }
        check(worn(monster) === aggregate, 'monster worn aggregate');
    }
    for (const [o, part] of objects)
        if (!owned.has(o) && ['free', 'deleted'].includes(o.placement.kind)) own([o.id], part, o.placement.kind);
    for (const [o, part] of objects) {
        if (o.placement.kind === 'shop-bill') check(levels.includes(scope(o.placement.shopkeeper, part)[0])
            && target(o.placement.shopkeeper, part)?.extra?.shopkeeper, 'bill shopkeeper');
        check(owned.has(o), 'ownership/cycle');
        check(!(worn(o) & ~(artifacts | (claimed.get(o) ?? 0n))), 'unowned worn bits');
        check(o.timersAttached === (attached.get(o) ?? 0), `${o.id} timersAttached`);
        const type = types.get(objectLikes.get(o.type) ?? o.type), c = o.condition;
        check(c.onIce === (type.stateKind === 'corpse' && c.rechargeCount !== 0)
            && !(o.laidByHero && o.royalJellyUpgraded) && c.rechargeCount >= 0 && c.rechargeCount <= 7
            && (!c.hazardActive || type.conditionSemantics.hazard !== 'none')
            && (!c.broken || type.conditionSemantics.broken !== 'none')
            && (!c.locked || type.conditionSemantics.broken === 'broken lock'), `${o.id} condition`);
    }
    const display = parts.presentation?.displayOptions;
    for (const prefix of ['primary', 'rogue']) {
        const overrides = (display?.[`${prefix}SymbolOverrides`] ?? []).map(o => o.symbol);
        check(unique(overrides) && overrides.every(s => symbols.has(s)), 'symbol overrides');
        const glyphs = (display?.[`${prefix}CustomGlyphOverrides`] ?? []).map(o => `${o.symbolSet}\0${o.glyph}`);
        check(unique(glyphs) && ordered(glyphs), 'custom glyph overrides');
    }
    for (const [category, policy] of pairs(g.gameplayFlags.disclosurePolicy))
        check(['vanquished', 'genocided'].includes(category) || !policy.includes('order'), 'disclosurePolicy');
    check(!(BigInt(g.commandContext.tipsShown) & ~BigInt(bitsets.tipsShown.allowedMask)), 'tipsShown');
    for (const [key, overlay] of pairs(overlays.objectDefinitions)) {
        const type = types.get(objectLikes.get(key) ?? key), dir = overlay.directionBehavior;
        check(type, 'overlay');
        const zap = /^(wand|spellbook)$/.test(type.class);
        const strike = /^(weapon|iron ball|chain)$/.test(type.class) || type.class === 'tool' && type.stateKind === 'enchantment';
        check(dir === 'none' || enums.objectDirection.some((d, i) => d.key === dir && (zap ? i < 5 : strike && i >= 5)), `${key} dir`);
    }
    for (const [table, base, added] of [[overlays.objectDefinitions, 'object', 'objectTypes'], [g.knowledge.objectTypeKnowledge, 'object', 'objectTypes'],
        [overlays.appearanceDefinitions, 'objectAppearance'], [g.progress.monsterVitality, 'monster', 'monsterTypes'], [g.progress.artifacts, 'artifact', 'artifactTypes']])
        check(coverage(keys(table), [...enums[base], ...(mods?.[added] ?? [])].map(t => t.key)), `${base} coverage`);
}
