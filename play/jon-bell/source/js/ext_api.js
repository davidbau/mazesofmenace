// Extension API: hero, movement, objects, state; map/design and monster domains below.
import { buildMapApi, requireMapSquareOrThrowTypeError, isMapPair, isWater, nativeText, assertTypeError } from './ext_api_map.js';
import { buildMonsterApi, monsterSpeciesName, liveMonsters, liveMonster, canMoveMonster } from './ext_api_monster.js';
import { NH, ext, game, listNodes, canspotmon, Hallucination, newsym, restore_command_topline, pline } from './play.js';
import { frameTextUtf8 } from './frame_utf8.js';
import { rn2, rn2_on_display_rng } from './rnd.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to, teleds as teledsWithSpotEffects } from './teleport.js';
import { place_monster } from './steed.js';
import { In_W_tower_wz } from './dochug.js';
import * as Obj from './mkobj.js';
import * as Invent from './invent.js';
import { oname } from './do_name.js';
import { discover_artifact, exist_artifact } from './artifact.js';
import { _artiexist, The, aobjnam, OC_NAME } from './objnam.js';
import { obfree } from './shk.js';
import { place_lregion } from './mkmaze.js';
import { dunlevs_in_dungeon, on_level } from './dungeon.js';
import { Blind } from './vision.js';
import { acurr } from './attrib.js';
import { dist2 } from './hacklib.js';
import { find_objtype } from './sp_lev.js';
import { def_oc_syms_chars } from './drawing.js';
import { MATERIAL_NAMES } from './ext_types.js';

const { assign, entries, hasOwn } = Object;
const LOCK_STATES = ['locked', 'unlocked', 'broken'];
const BUC = {
    blessed: Obj.bless, cursed: Obj.curse,
    async uncursed(obj) { await Obj.unbless(obj); await Obj.uncurse(obj); },
};
const PASSAGE_WRAP_WIDTH = 76, OBJ_FREE = 0, OBJ_FLOOR = 1, OBJ_INVENT = 3;

export function objectView(obj) {
    const customType = ext.obj(obj), nativeName = OC_NAME[obj.otyp], moduleArtifact = ext.artifact(obj);
    const primaryRustOrBurnOnly = obj.oeroded | 0;
    return {
        oid: obj.o_id, id: customType?.name ?? nativeName, type: customType?.id ?? nativeName,
        quantity: obj.quan, class: def_oc_syms_chars[obj.oclass], material: MATERIAL_NAMES[ext.material(obj)],
        called: frameTextUtf8(obj.oextra?.oname) ?? null, eroded: primaryRustOrBurnOnly,
        artifact: moduleArtifact?.id ?? null, locked: !!obj.olocked, broken: !!obj.obroken,
    };
}

export function monsterView(mon) {
    const speciesIndex = mon.mnum ?? mon.mndx, name = monsterSpeciesName(speciesIndex);
    return {
        mid: mon.m_id, name, type: ext.mon(speciesIndex)?.id ?? name,
        called: frameTextUtf8(mon.mextra?.mgivenname) ?? null, x: mon.mx, y: mon.my,
        peaceful: !!mon.mpeaceful, tame: !!mon.mtame,
    };
}

export const views = { monster: monsterView, object: objectView };

function heroZone() {
    const { ux, uy, uz } = game.u;
    return NH.In_endgame(uz) ? 'endgame'
        : on_level(uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower_wz(ux, uy, uz) ? 'wizard_tower'
        : NH.In_sokoban(uz) && !ext.branch() ? 'sokoban' : null;
}

export function levelNamed(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex(l => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: ext.branchDlevel(levels, at) }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    assertTypeError(Number.isSafeInteger(level.dnum) && level.dnum >= 0 && level.dnum < (game._n_dgns ?? game.dungeons.length)
        && Number.isSafeInteger(level.dlevel) && level.dlevel >= 1 && level.dlevel <= dunlevs_in_dungeon(level),
        `no level "${id}"`);
    return level;
}

// JSON state validation uses the value's depth in the Livesnap global part.
// A Livesnap global state value sits at depth 5:
// global -> extensions -> modules.v1 -> moduleState -> <modId> -> <key>.
const MAX_GLOBAL_STATE_DEPTH = 256, MODULE_STATE_WRAPPER_DEPTH = 4;
const MAX_SAVED_VALUE_DEPTH = MAX_GLOBAL_STATE_DEPTH - MODULE_STATE_WRAPPER_DEPTH;
const MAX_STRING_CODE_POINTS = 1048576;
function assertSavable(name, value, depth = 1) {
    assertTypeError(name !== '__proto__' && depth <= MAX_SAVED_VALUE_DEPTH
        && !(typeof value === 'string' && value.length > MAX_STRING_CODE_POINTS && [...value].length > MAX_STRING_CODE_POINTS)
        && !(name === 'constructor' && value && hasOwn(value, 'prototype')),
        `api.state.set: a save cannot hold ${name}`);
    if (value && typeof value === 'object')
        for (const [memberName, member] of entries(value)) assertSavable(memberName, member, depth + 1);
}

export function ext_api(mod) {
    const api = {};
    api.on = (event, listener) => ext.listen(mod, event, listener);
    api.state = guardApi(mod.id, 'api.state', {});
    api.state.get = key => hasOwn(game.ext.state[mod.id], key) ? structuredClone(game.ext.state[mod.id][key]) : undefined;
    api.state.set = function set(key, value) {
        key = String(key);
        if (key === '__host_enabled') return;
        const normalizedJson = JSON.parse(JSON.stringify(value === undefined ? null : value));
        assertSavable(key, normalizedJson);
        game.ext.state[mod.id][key] = normalizedJson;
    };
    api.moves = () => game.moves;
    api.rn2 = n => rn2(n);
    api.displayRn2 = n => rn2_on_display_rng(n);
    api.pline = text => pline('%s', nativeText(text));
    api.yn = question => (restore_command_topline(), Cmd.yn_function(nativeText(question), 'yn', 'n', false));
    api.hero = function hero(oid) {
        const { u } = game, A_DEX = 3, A_CHA = 5;
        const view = {
            x: u.ux, y: u.uy, blind: Blind(), hallucinating: Hallucination(),
            dex: acurr(u, A_DEX), cha: acurr(u, A_CHA), female: !!game.flags.female, role: game.urole.name.m,
            inventory: objChain(game.invent).map(obj => ({ ...objectView(obj), lit: !!obj.lamplit })),
            amulet: !!u.uhave?.amulet, dungeon: u.uz.dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[u.uz.dnum].dname,
            level: ext.level_id(), place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`, zone: heroZone(),
        };
        if (oid != null) view.carries = !!findNested(game.invent, oid);
        return view;
    };
    api.monsters = () => liveMonsters().filter(canspotmon).map(monsterView);
    api.monsterAt = (x, y) => { const mon = NH.isok(x, y) && m_at(x, y); return mon?.mhp > 0 ? monsterView(mon) : null; };
    api.objects_at = (x, y) => objChain(game.fobj).filter(obj => obj.ox === x && obj.oy === y).reverse().map(objectView);
    api.step = async function step(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon)) return false;
        let best = null, bestDist = dist2(mon.mx, mon.my, x, y);
        const isAnyDoorSquare = (px, py) => NH.IS_DOOR(game.level.at(px, py).typ);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = mon.mx + dx, ny = mon.my + dy;
            if (!NH.isok(nx, ny) || !goodpos(nx, ny, mon, 0, true)) continue;
            if (dx !== 0 && dy !== 0 && (isAnyDoorSquare(mon.mx, mon.my) || isAnyDoorSquare(nx, ny))) continue;
            const d = dist2(nx, ny, x, y);
            if (d < bestDist) { best = [nx, ny]; bestDist = d; }
        }
        if (!best) return false;
        const old = [mon.mx, mon.my];
        place_monster(mon, ...best);
        newsym(...old);
        newsym(...best);
        return true;
    };
    api.shove = async function shove(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon) || NH.u_at(x, y) || (x === mon.mx && y === mon.my) || !isMapPair([x, y]) || !goodpos(x, y, mon, 0, true))
            return false;
        await rloc_to(mon, x, y);
        return true;
    };
    const DOOR = 23;
    api.moveObject = async function moveObject(oid, x, y) {
        const obj = objChain(game.fobj).find(o => o.o_id === oid);
        if (!obj || obj.where !== OBJ_FLOOR || (!obj.mod_id && OC_NAME[obj.otyp] === 'boulder') || obj === game.uball || obj === game.uchain
            || !isMapPair([x, y]) || !(game.level.at(x, y).typ >= DOOR))
            return false;
        const old = [obj.ox, obj.oy];
        Obj.obj_extract_self(obj);
        Obj.place_object(obj, x, y);
        newsym(...old);
        newsym(x, y);
        return true;
    };
    api.hurtle = (dx, dy, distance) => Cmd.hurtle(dx, dy, distance, false);
    api.teleport = async function teleport(x, y) {
        const { u } = game, LR_UPTELE = 5, TELEDS_NO_FLAGS = 0;
        if (x === undefined && y === undefined) {
            const from = [u.ux, u.uy], r = game.updest ?? {};
            const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, LR_UPTELE, null);
            [x, y] = [u.ux, u.uy];
            [u.ux, u.uy] = from;
            if (!placed) return false;
        } else {
            const typ = requireMapSquareOrThrowTypeError(x, y).typ;
            const accessible = typ >= DOOR || (isWater(typ) && ext.float_at(x, y));
            if (!accessible || m_at(x, y)) return false;
        }
        await teledsWithSpotEffects(x, y, TELEDS_NO_FLAGS);
        return true;
    };
    api.transfer = async function transfer(levelId, message, at) {
        const level = levelNamed(mod, levelId);
        assertTypeError(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || isMapPair(at)), 'bad transfer');
        if (game.ext.transfer) return false;
        game.ext.transfer = { at: at ? [...at] : null };
        Cmd.schedule_goto(level, 0, null, message ? nativeText(message) : null);
        return true;
    };
    api.passage = function passage(text) {
        assertTypeError(ext.isString(/^[ -~\n]{0,65536}$/)(text), 'bad passage');
        restore_command_topline();
        return Cmd.dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(line => ext.wrap_line(line, PASSAGE_WRAP_WIDTH, 0)));
    };

    const CLEARED_ARTIFACT_ORIGINS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
    const wasConsumedArtifact = record => !!record?.exists && Object.keys(CLEARED_ARTIFACT_ORIGINS).every(bit => !record[bit]);
    api.createObject = async function createObject(spec, x, y) {
        if (x !== undefined) requireMapSquareOrThrowTypeError(x, y);
        const artifact = ext.types.artifacts[spec.artifact];
        assertTypeError(spec.artifact === undefined || artifact?.object.id === spec.id, `bad artifact "${spec.artifact}"`);
        let obj = await makeObject(spec);
        if (artifact) {
            const existence = _artiexist(), ONAME_LEVEL_DEF = 16, ONAME_KNOW_ARTI = 256;
            if (exist_artifact(obj.otyp, artifact.name, obj.mod_id) && !wasConsumedArtifact(existence[artifact.index])) {
                await obfree(obj, null);
                return null;
            }
            delete existence[artifact.index];
            await oname(obj, artifact.name, ONAME_LEVEL_DEF | ONAME_KNOW_ARTI);
            obj.dknown = obj.known = obj.rknown = 1;
            discover_artifact(artifact.index);
        }
        if (x !== undefined) {
            Obj.place_object(obj, x, y);
            newsym(x, y);
            return objectView(obj);
        }
        obj = await Invent.hold_another_object(obj, 'Oops!  %s out of your grasp!', The(aobjnam(obj, 'slip')), null);
        return obj?.where === OBJ_INVENT ? objectView(obj) : null;
    };
    api.consume = async function consume(oid) {
        const held = findNested(game.invent, oid), found = held ?? findNested(game.fobj, oid);
        if (!found) return false;
        const { obj, within } = found, artifact = ext.artifact(obj), W_WEP = 256, W_QUIVER = 512, W_SWAPWEP = 1024;
        if (within.length) {
            if (obj.quan > 1) { obj.quan -= 1; obj.owt = Obj.weight(obj); }
            else Obj.obj_extract_self(obj);
            reweigh(within);
            if (obj.where === OBJ_FREE) await obfree(obj, null);
            if (held) Invent.update_inventory();
        } else if (!held) await Invent.useupf(obj, 1);
        else if (obj.owornmask & ~(W_WEP | W_SWAPWEP | W_QUIVER)) return false;
        else await Invent.useup(obj);
        if (artifact) assign(_artiexist()[artifact.index], CLEARED_ARTIFACT_ORIGINS);
        return true;
    };

    api.setLock = async function setLock(oid, lock, known) {
        assertTypeError(LOCK_STATES.includes(lock) && (known == null || typeof known === 'boolean'), `bad lock "${lock}"`);
        const obj = levelObject(oid)?.obj, type = ext.obj(obj);
        if (!type?.isBoxContainer || !type.mods.has(mod.id)) return false;
        obj.olocked = Number(lock === 'locked');
        obj.obroken = Number(lock === 'broken');
        if (known != null) obj.lknown = Number(known);
        if (obj.where === OBJ_INVENT) Invent.update_inventory();
        else if (obj.where === OBJ_FLOOR) newsym(obj.ox, obj.oy);
        return true;
    };
    api.markPrize = function markPrize(oid) {
        const obj = levelObject(oid)?.obj, prize = (game.context.achieveo ??= {}), ACH_SOKO_PRIZE = 11;
        if (!obj || ext.branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(ACH_SOKO_PRIZE))
            return false;
        assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
        obj.nomerge = 1;
        return true;
    };
    api.sendObject = async function sendObject(oid, levelId) {
        const branchLevelsOnly = true, level = levelNamed(mod, levelId, branchLevelsOnly), MIGR_RANDOM = 0, MIGR_NOBREAK = 1024;
        const found = findNested(game.fobj, oid);
        if (!found || on_level(level, game.u.uz)) return false;
        const { ox, oy } = found.within[0] ?? found.obj;
        await extractObject(found);
        Obj.add_to_migration(found.obj);
        assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: MIGR_RANDOM | MIGR_NOBREAK });
        newsym(ox, oy);
        return true;
    };
    buildMonsterApi(api, mod);
    buildMapApi(api);
    api.monster = guardApi(mod.id, 'api.monster', api.monster);
    api.map = guardApi(mod.id, 'api.map', api.map);
    api.des = guardApi(mod.id, 'api.des', api.des);
    api.selection = guardApi(mod.id, 'api.selection', api.selection);
    return guardApi(mod.id, 'api', api);
}


// Object construction skips random BUC/enchant/container rolls; types stamp mod_id.
// Native object chains retain the engine order; floor queries reverse it for placement order.
export const objChain = first => listNodes(first, 'nobj');

// Stamp module ownership before creation and always clear the transient marker.
export const stampType = (type, fn) => {
    game.ext.making = type?.id;
    return fn().finally(() => { delete game.ext.making; });
};

// Validate object id and BUC before creating an object or checking monster placement.
export function checkObjectSpec({ id, buc, quantity = 1, spe = 0 }) {
    const type = ext.types.objects[id], otyp = type ? type.like : find_objtype(id, 0);
    assertTypeError(otyp && (buc === undefined || hasOwn(BUC, buc)), `bad object "${id}"`);
    assertTypeError(quantity > 0 && Number.isInteger(quantity) && Number.isInteger(spe), 'bad quantity or spe');
    return [otyp, type];
}

// A module type resolves through its native prototype; native object names use
// sp_lev's lookup. mksobj(otyp, FALSE, FALSE) skips random BUC/enchant/box-init
// rolls. game.ext.making stamps mod_id before quantity, spe and BUC overrides;
// the final weight includes those overrides.
export async function makeObject(spec) {
    const { quantity, spe, buc } = spec, [otyp, type] = checkObjectSpec(spec);
    const obj = await stampType(type, () => Obj.mksobj(otyp, false, false));
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc) await BUC[buc](obj);
    obj.owt = Obj.weight(obj);
    return obj;
}

// Search containers outermost first; extraction reweighs them innermost first.
// Object `oid` in the chain `first` or inside a container of it: { obj,
// within }, `within` being the containers that hold it, outermost first.
export function findNested(first, oid, within = []) {
    for (const obj of objChain(first)) {
        if (obj.o_id === oid) return { obj, within };
        const found = findNested(obj.cobj, oid, [...within, obj]);
        if (found) return found;
    }
}

// The same on the current level, wherever the object is: carried, on the
// floor, buried, or with a monster.
const levelObject = oid => [game.invent, game.fobj, game.level.buriedobjlist,
    ...liveMonsters().map(m => m.minvent)].reduce((hit, first) => hit ?? findNested(first, oid), undefined);

// Enclosing containers are ordered outermost first; weights update in reverse order.
function reweigh(within) {
    for (const box of within.toReversed()) box.owt = Obj.weight(box);
}

// Take a located object out of whatever holds it; recompute enclosing
// containers' weights innermost-first so outer containers see updated `owt`.
export async function extractObject({ obj, within }) {
    if (obj.where === OBJ_INVENT) await Invent.freeinv(obj);
    else Obj.obj_extract_self(obj);
    reweigh(within);
    if (within[0]?.where === OBJ_INVENT) Invent.update_inventory();
}

export const checkImports = ({ files }) => {
    for (const [path, text] of entries(files))
        if (path !== 'module.json') codeTokens(text, path);
};

const SOURCE_TOKEN = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|[\w$]+|=>|\?\.|\+\+|--|\s+|./gy;
const TEMPLATE_TEXT = /[`}](?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|\$\{)/y;
const REGEX_LITERAL = /\/(?:\\[^\r\n]|\[(?:\\.|[^\]\\])*\]|[^/\\[\r\n])+\/[a-z]*/y;
const REGEX_KEYWORD = /^(return|throw|case|delete|void|typeof|yield|await|in|of|else|do)$/;
const CONDITION_KEYWORD = /^(if|while|for|with|switch|catch)$/;
const matchAt = (pattern, source, index) => ((pattern.lastIndex = index), pattern.exec(source)?.[0]);

function codeTokens(source, path) {
    const stack = [[]], templates = [];
    let prev = '', i = 0;
    while (i < source.length) {
        let token = matchAt(SOURCE_TOKEN, source, i);
        const resume = token === '}' && templates.at(-1) === stack.length;
        if (token === '`' || resume) {
            token = matchAt(TEMPLATE_TEXT, source, i);
            if (resume) templates.pop();
            if (token.endsWith('${')) templates.push(stack.length);
        } else if (token === '/' && (!/[\w$'")\]]$/.test(prev) || REGEX_KEYWORD.test(prev)))
            token = matchAt(REGEX_LITERAL, source, i) ?? token;
        i += token.length;
        if (/^\s|^\/[*/]/.test(token)) continue;
        if (token === '?.') {
            if (/[[(]/.test(source[i])) continue;
            token = '.';
        }
        if (token.length > 1 && token !== '=>' && !/^[\w$]|^['"][\w$]+['"]$/.test(token))
            token = token.endsWith('${') ? ';' : '0';
        const group = stack.at(-1);
        if (token === '(' && prev === 'import' && group.at(-2) !== '.') ext.invalid(`${path} uses import()`);
        if ('([{'.includes(token)) {
            const inner = [];
            inner.open = token;
            inner.condition = token === '(' && CONDITION_KEYWORD.test(prev);
            group.push(inner);
            stack.push(inner);
        } else if (')]}'.includes(token)) {
            stack.pop();
            if (group.condition) token = ';';
            if (token === ']' && group.length === 1 && /^['"]/.test(group[0]))
                stack.at(-1).splice(-1, 1, '.', group[0].slice(1, -1));
        } else group.push(token);
        prev = token;
    }
    return stack[0];
}

function checkAccess(code, parent, params = [], api) {
    const scope = new Map(parent), nested = [];
    function bind(name, value) {
        if (name?.open === '{') {
            for (let i = 0; i < name.length; i++)
                if ((!i || name[i - 1] === ',') && name[i] !== '.')
                    bind(name[i + 1] === ':' ? name[i + 2] : name[i], value?.[name[i]]);
        } else scope.set(name, value);
    }
    for (let i = 0; i < params.length; i++)
        if (!i || params[i - 1] === ',') bind(params[i], i ? undefined : api);
    for (let i = 0; i < code.length; i++) {
        const t = code[i], next = code[i + 1], prev = code[i - 1];
        if (/^(let|var|const|function|class)$/.test(prev)) bind(t);
        if (next === '=>' || (t.open === '(' && next?.open === '{' && (!t.condition || prev === 'catch'))) {
            if (next === '=>') i++;
            let body = code[++i];
            if (body?.open !== '{') {
                const start = i;
                while (i < code.length && code[i] !== ',' && code[i] !== ';') i++;
                body = code.slice(start, i);
                i--;
            }
            nested.push([body, t.open ? t : [t]]);
        } else if (prev !== '.') {
            if (t.open) nested.push([t]);
            let value = scope.get(t), j = i;
            while (value && typeof value !== 'function' && code[j + 1] === '.' && !code[j + 2]?.open)
                value = value[code[j += 2]];
            if (prev === '=' && code[i - 3] !== '.') bind(code[i - 2], value);
        }
    }
    for (const [body, args] of nested) checkAccess(body, scope, args, parent ? undefined : api);
}

const refuseUnknownApi = (id, path) => { throw new ext.ExtensionError(`extension ${id}: it uses ${path}, which this host does not provide`); };
const guardApi = (id, path, members) => new Proxy(members, {
    get(target, name) {
        if (hasOwn(target, name)) return target[name];
        if (typeof name === 'string' && name !== 'then') refuseUnknownApi(id, `${path}.${name}`);
    },
});

export function refuseUnknownApisInSourceBeforeInstall({ id, install, files, entry, levels, definition }) {
    const api = ext_api({ id });
    const check = fn => checkAccess(codeTokens(fn ? Function.prototype.toString.call(fn) : files[entry]), null, [], api);
    check(install);
    Object.values(levels ?? {}).forEach(check);
    definition?.levels.forEach(level => check(level.build));
}
