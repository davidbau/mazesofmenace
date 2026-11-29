// phase2/state/FIELDS.md:7; include/obj.h struct obj and its type-selected aliases.
import { requireNative as check, nativeInteger, wireInteger, nativeText, wireText, entityRef, nativeLevel, wireLevel } from './livesnap_native.js';
import { projectMonsterBody, captureMonsterBody, captureMonsterPlacement, captureMonsterPosition } from './livesnap_monster.js';

const bits = { blessed: 'blessed', cursed: 'cursed', knownExact: 'known', knownDescription: 'dknown',
    knownBuc: 'bknown', knownErosionProof: 'rknown', knownContents: 'cknown', knownLock: 'lknown',
    knownTrap: 'tknown', unpaid: 'unpaid', noCharge: 'no_charge', lit: 'lamplit', greased: 'greased',
    globby: 'globby', pickedUpPreviously: 'pickup_prev', ghostly: 'ghostly' };
const lost = ['none', 'other', 'dropped', 'stolen', 'destroyed']; // obj.h LOST_*
const gender = ['unspecified', 'female', 'male', 'neuter']; // CORPSTAT_*, not hero gender indexes
const special = ['ordinary', "Schrodinger's cat", 'royal coffers'];
const mail = ['normal', 'bones or wish', 'written'];
const saddleExtension = 'org.nethack.saddle-carrier-history';
const mailExtension = 'org.nethack.mail-response-command';
const number = value => Number(value ?? 0);

// JS uses separate properties for several C preprocessor aliases. Choose the
// currently applicable owner, and initialize its shared raw field too. No
// getters, gameplay setters, or mutation of a captured object is needed.
function damageFields(type) {
    const s = type.conditionSemantics;
    return [s.primaryDamage === 'rot' ? 'orotten' : s.primaryDamage === 'dilution' ? 'odiluted' : 'oeroded',
        s.secondaryDamage === 'revival prevented' ? 'norevive' : 'oeroded2',
        s.hazard === 'poison coating' ? 'opoisoned' : 'otrapped',
        s.broken === 'degraded horn' ? 'degraded_horn' : 'obroken'];
}
function assignCondition(o, c, type) {
    const [primary, secondary, hazard, broken] = damageFields(type);
    o.oeroded = o[primary] = c.primaryDamage; o.oeroded2 = o[secondary] = c.secondaryDamage;
    o.oerodeproof = Number(c.damageProof); o.recharged = c.rechargeCount;
    if (type.stateKind === 'corpse') o.on_ice = c.rechargeCount;
    o.olocked = Number(c.locked); o.obroken = o[broken] = Number(c.broken);
    o.otrapped = o[hazard] = Number(c.hazardActive);
}
function typeFields(o, r, part, state, entities, tables) {
    const kind = tables.lookup('object', r.type).stateKind;
    const species = () => r.species === null ? -1 : tables.index('monster', r.species);
    switch (kind) {
    case 'none': break;
    case 'enchantment': o.spe = r.enchantment; break;
    case 'charges': o.spe = r.charges; break;
    case 'corpse': case 'figurine': case 'statue':
        o.corpsenm = species(); o.spe = gender.indexOf(r.gender) | (r.historic ? 4 : 0); break;
    case 'egg': o.corpsenm = species(); o.spe = r.laidByHero ? 1 : r.royalJellyUpgraded ? 2 : 0; break;
    case 'tin':
        o.corpsenm = species(); o.spe = r.tinContents === 'spinach' ? 1 : r.preparation === null
            ? 0 : -(tables.index('tinPreparation', r.preparation) + 1); break;
    case 'fruit': o.spe = nativeInteger(r.fruit.slice(6), `${r.id}.fruit`); break;
    case 'candy wrapper': o.spe = tables.index('candyWrapper', r.wrapper); break;
    case 'towel': o.spe = r.wetness; break;
    case 'candelabrum': o.spe = r.attachedCandles; break;
    case 'magic lamp': o.spe = Number(r.djinniPresent); break;
    case 'special container': o.spe = special.indexOf(r.specialContents); break;
    case 'leash':
        o.leashmon = r.leashedMonster === null ? 0 : entities.monsters.get(
            state.entities.resolve(r.leashedMonster, part, 'monsters').id).m_id;
        o.corpsenm = o.leashmon; break;
    case 'potion origin': o.corpsenm = o.fromsink = Number(r.fromSink); break;
    case 'spellbook study': o.usecount = o.spestudied = r.studyCount; break;
    case 'novel': o.corpsenm = o.novelidx = r.novelIndex; o.usecount = o.spestudied = r.studyCount; break;
    case 'scare monster scroll': o.spe = r.pickupState === 'picked up' ? 1 : 0; break;
    case 'mail scroll': o.spe = mail.indexOf(r.provenance); break;
    case 'venom': o.spe = Number(r.createdByHero); break;
    case 'light origin': o.spe = r.transformedFromSpecialLight ? 0 : 1; break;
    case 'stack variant': o.spe = r.stackVariant; break;
    default: check(false, r.id, `unsupported object state kind ${kind}`);
    }
}

/** Populate one already allocated instance. Ownership is a later shared pass. */
export function projectObjectBody(r, part, state, entities, tables) {
    check(r.propertiesMask === '0', r.id, 'object property mask is unsupported by the native ruleset');
    check(lost.includes(r.lossReason), r.id, 'object loss state is unsupported by the native ruleset');
    check(r.nameSource !== 'ruleset', r.id, 'ruleset object name source is unsupported');
    const o = entities.objects.get(r.id), type = tables.lookup('object', r.type);
    check(o, r.id, 'native object was not allocated');
    Object.assign(o, { otyp: tables.index('object', r.type), oclass: tables.index('objectClass', type.class),
        quan: nativeInteger(r.quantity, `${r.id}.quantity`), owt: r.weight, invlet: r.inventoryLetter,
        oartifact: r.artifact === null ? 0 : tables.index('artifact', r.artifact),
        age: nativeInteger(r.age, `${r.id}.age`), owornmask: nativeInteger(r.wornMask, `${r.id}.wornMask`),
        oeaten: r.nutritionRemaining, timed: r.timersAttached, how_lost: lost.indexOf(r.lossReason),
        spe: 0, corpsenm: -1, usecount: 0, in_use: 0, bypass: 0, nomerge: 0,
        oname: nativeText(r.extra.givenName), extensions: structuredClone(r.extensions) });
    for (const [wire, native] of Object.entries(bits)) o[native] = Number(r[wire]);
    assignCondition(o, r.condition, type);
    typeFields(o, r, part, state, entities, tables);
    o.oextra = {};
    if (r.extra.associatedIdentity !== null) o.oextra.omid = nativeInteger(r.extra.associatedIdentity.slice(8), `${r.id}.associatedIdentity`);
    if (r.extra.billingWeight !== null) o.oextra.omid = r.extra.billingWeight;
    if (r.extensions[mailExtension]) o.oextra.omailcmd = nativeText(r.extensions[mailExtension]);
    if (r.extensions[saddleExtension])
        o.corpsenm = o.leashmon = nativeInteger(r.extensions[saddleExtension].formerCarrier.slice(8), `${r.id}.formerCarrier`);
    for (const [field, value] of Object.entries(r.unmodeledState)) {
        o[field] = value;
        if (field === 'usecount') o.wishedfor = value;
        if (field === 'corpsenm' && type.stateKind === 'potion origin') o.fromsink = value;
    }
    if (r.placement.kind === 'migrating') {
        const p = r.placement, from = nativeLevel(p.migrationOrigin, tables), to = p.destination === null ? null : nativeLevel(p.destination, tables);
        o.ox = to?.dnum ?? 0; o.oy = to?.dlevel ?? 0;
        o.omigr_from_dnum = from.dnum; o.omigr_from_dlevel = from.dlevel;
        o.owornmask = tables.index('migrationArrival', p.arrival) | (p.doNotBreak ? 1024 : 0)
            | (p.doNotScatter ? 2048 : 0) | (p.toSpecies ? 4096 : 0) | (p.leftovers ? 8192 : 0);
        if (p.toSpecies) {
            check(!['corpse', 'statue', 'figurine', 'egg', 'tin', 'leash', 'potion origin', 'novel'].includes(type.stateKind), r.id,
                'migration traits conflict with this object type\'s native species field');
            o.corpsenm = p.migrationTraits.reduce((bits, key) => bits | tables.lookup('migrationTrait', key).cValue, 0);
        }
    }
    if (r.extra.attachedMonster) {
        const remnant = r.extra.attachedMonster;
        check(!remnant.inventory.length && remnant.wielded === null, r.id, 'saved monster traits cannot own live inventory');
        const m = projectMonsterBody(remnant, entities, tables, { m_id: Number(remnant.id.slice(8)) });
        [m.mx, m.my] = remnant.position || [0, 0];
        m.minvent = null; m.mw = null; m.nmon = null; m.data = null;
        o.omonst = o.oextra.omonst = m;
    }
    return o;
}

export function captureObjectMigration(o, tables) {
    const bits = number(o.owornmask), toSpecies = !!(bits & 4096);
    check(!(bits & ~0x3c0f), 'object.migration', 'unknown native migration bits');
    return { kind: 'migrating', destination: o.ox === 0 && o.oy === 0 ? null : wireLevel({ dnum: o.ox, dlevel: o.oy }, tables, true),
        migrationOrigin: wireLevel({ dnum: o.omigr_from_dnum, dlevel: o.omigr_from_dlevel }, tables, true),
        arrival: tables.key('migrationArrival', bits & 15), doNotBreak: !!(bits & 1024), doNotScatter: !!(bits & 2048),
        toSpecies, leftovers: !!(bits & 8192),
        migrationTraits: toSpecies ? tables.registry.enums.migrationTrait.filter(r => o.corpsenm & r.cValue).map(r => r.key) : [] };
}

function captureType(o, type, part, entities, tables, raw) {
    let spe = number(o.spe), kind = type.stateKind;
    const valid = (min, max) => {
        if (!Number.isInteger(spe) || spe < min || spe > max) { raw.spe = spe; spe = min; }
    };
    const species = () => o.corpsenm == null || o.corpsenm === -1 ? null : tables.key('monster', o.corpsenm);
    switch (kind) {
    case 'none': if (spe) raw.spe = spe; return {};
    case 'enchantment': return { enchantment: spe };
    case 'charges': return { charges: spe };
    case 'corpse': case 'figurine': case 'statue':
        valid(0, kind === 'statue' ? 7 : 3);
        return { species: species(), gender: gender[spe & 3], ...(kind === 'statue' ? { historic: !!(spe & 4) } : {}) };
    case 'egg': valid(0, 2); return { species: species(), laidByHero: spe === 1, royalJellyUpgraded: spe === 2 };
    case 'tin': {
        const sp = species();
        if (spe === 1) return { tinContents: 'spinach', species: sp, preparation: null };
        if (sp === null) { if (spe) raw.spe = spe; return { tinContents: 'empty', species: null, preparation: null }; }
        const preparation = tables.registry.enums.tinPreparation.find(e => e.cIndex === -spe - 1);
        if (spe && !preparation) raw.spe = spe;
        return { tinContents: 'monster', species: sp, preparation: preparation?.key ?? null };
    }
    case 'fruit': return { fruit: `fruit:${spe}` };
    case 'candy wrapper': {
        const wrappers = tables.registry.enums.candyWrapper;
        if (!wrappers.some(row => row.cIndex === spe)) { raw.spe = spe; spe = wrappers[0].cIndex; }
        return { wrapper: tables.key('candyWrapper', spe) };
    }
    case 'towel': valid(0, 7); return { wetness: spe };
    case 'candelabrum': valid(0, 7); return { attachedCandles: spe };
    case 'magic lamp': valid(0, 1); return { djinniPresent: spe === 1 };
    case 'special container': valid(0, 2); return { specialContents: special[spe] };
    case 'leash': {
        const id = number(o.leashmon);
        return { leashedMonster: id ? entityRef(entities.monsters.get(`monster:${id}`), 'monsters', part, entities) : null };
    }
    case 'potion origin': {
        const fromsink = number(o.fromsink);
        if (fromsink !== 0 && fromsink !== 1) raw.corpsenm = fromsink;
        if (spe) raw.spe = spe;
        return { fromSink: fromsink === 1 };
    }
    case 'spellbook study': if (spe) raw.spe = spe; return { studyCount: number(o.spestudied ?? o.usecount) };
    case 'novel': if (spe) raw.spe = spe; return { novelIndex: number(o.novelidx), studyCount: number(o.spestudied ?? o.usecount) };
    case 'scare monster scroll': valid(0, 1); return { pickupState: spe ? 'picked up' : 'untouched' };
    case 'mail scroll': valid(0, 2); return { provenance: mail[spe] };
    case 'venom': valid(0, 1); return { createdByHero: spe === 1 };
    case 'light origin': valid(0, 1); return { transformedFromSpecialLight: spe === 0 };
    case 'stack variant': valid(0, 7); return { stackVariant: spe };
    default: check(false, type.key, `unsupported object state kind ${kind}`);
    }
}

/** Capture current object body; the ownership pass supplies placement,
 * position and contents. No imported record is cached or consulted. */
export function captureObjectBody(o, part, entities, tables) {
    const id = `object:${o.o_id}`, type = tables.lookup('object', tables.key('object', o.otyp));
    check(entities.objects.get(id) === o, id, 'native object identity is not registered');
    check(!o.in_use, id, 'object is in use outside a legal command checkpoint');
    check(lost[number(o.how_lost)] !== undefined, id, 'unknown native loss state');
    const c = type.conditionSemantics, [primary, secondary, hazard, broken] = damageFields(type);
    const raw = {}, fields = captureType(o, type, part, entities, tables, raw);
    const primaryValue = number(o[primary] ?? o.oeroded), secondaryValue = number(o[secondary] ?? o.oeroded2);
    const charge = number(type.stateKind === 'corpse' ? o.on_ice ?? o.recharged : o.recharged);
    const hazardValue = number(o[hazard] ?? o.otrapped), brokenValue = number(o[broken] ?? o.obroken);
    if (c.hazard === 'none' && hazardValue) raw.otrapped = hazardValue;
    if (c.broken === 'none' && brokenValue) raw.obroken = brokenValue;
    if (c.broken !== 'broken lock' && o.olocked) raw.olocked = number(o.olocked);
    if (o.bypass) raw.bypass = number(o.bypass);
    if (!['spellbook study', 'novel'].includes(type.stateKind) && number(o.wishedfor ?? o.usecount))
        raw.usecount = number(o.wishedfor ?? o.usecount);
    const oname = wireText(o.oname, `${id}.givenName`), artifact = o.oartifact ? tables.key('artifact', o.oartifact) : null;
    const remnant = o.omonst ?? o.oextra?.omonst;
    let attachedMonster = null;
    if (remnant) {
        check(!remnant.minvent?.length && !remnant.mw, id, 'saved monster traits contain live inventory');
        const placement = captureMonsterPlacement(remnant);
        attachedMonster = { ...captureMonsterBody(remnant, placement, tables), placement,
            position: captureMonsterPosition(remnant, placement), inventory: [], wielded: null };
    }
    const extensions = structuredClone(o.extensions || {}), omid = number(o.oextra?.omid);
    delete extensions[saddleExtension]; delete extensions[mailExtension];
    if (type.key === 'saddle' && (o.leashmon ?? o.corpsenm ?? -1) !== -1)
        extensions[saddleExtension] = { formerCarrier: `monster:${o.leashmon ?? o.corpsenm}` };
    if (o.oextra?.omailcmd) extensions[mailExtension] = wireText(o.oextra.omailcmd, `${id}.mailCommand`);
    return { id, type: type.key, quantity: wireInteger(o.quan, `${id}.quantity`), weight: o.owt,
        inventoryLetter: o.invlet || '', artifact, age: wireInteger(o.age, `${id}.age`),
        wornMask: o.where === 5 ? '0' : wireInteger(o.owornmask, `${id}.wornMask`), propertiesMask: '0',
        nutritionRemaining: number(o.oeaten), timersAttached: number(o.timed),
        condition: { primaryDamage: primaryValue, secondaryDamage: secondaryValue, damageProof: !!o.oerodeproof,
            rechargeCount: charge, onIce: type.stateKind === 'corpse' && charge !== 0,
            locked: c.broken === 'broken lock' && !!o.olocked, broken: c.broken !== 'none' && !!brokenValue,
            hazardActive: c.hazard !== 'none' && !!hazardValue },
        ...Object.fromEntries(Object.entries(bits).map(([wire, native]) => [wire, !!o[native]])),
        lossReason: lost[number(o.how_lost)], nameSource: oname === null ? 'none' : artifact ? 'artifact' : o.ghostly ? 'bones' : 'player',
        ...fields, extra: { givenName: oname, attachedMonster,
            associatedIdentity: !o.globby && omid ? `monster:${omid}` : null,
            billingWeight: o.globby && omid ? omid : null }, extensions, unmodeledState: raw };
}
