// Extension API: hero, movement, objects, state; map/design and monster domains below.
import { buildMapApi, mapSquareOrThrowTypeError as square, isMapPair, isWater, nativeText, checkType } from './ext_api_map.js';
import { buildMonsterApi, monsterView, liveMonsters, liveMonster, canMoveMonster } from './ext_api_monster.js';
import { NH, ext, game } from './runtime.js';
import { frameTextUtf8 } from './frame_utf8.js';
import { rn2, rn2_on_display_rng } from './rnd.js';
import { pline } from './pline.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to as relocateWithSetApparxyPRNG, teleds as teleportHeroWithPRNG } from './teleport.js';
import { place_monster as placeMonsterWithoutWakingOrPRNG } from './steed.js';
import { In_W_tower_wz as In_W_tower } from './dochug.js';
import * as Obj from './mkobj.js';
import * as Invent from './invent.js';
import { oname } from './do_name.js';
import { discover_artifact, exist_artifact } from './artifact.js';
import { _artiexist, The, aobjnam, OC_NAME } from './objnam.js';
import { obfree } from './shk.js';
import { place_lregion } from './mkmaze.js';
import { dunlevs_in_dungeon, on_level } from './dungeon.js';
import { canspotmon, Hallucination, newsym, restore_command_topline } from './display.js';
import { Blind } from './vision.js';
import { acurr } from './attrib.js';
import { dist2 } from './hacklib.js';
import * as SPLEV from './sp_lev.js';
import { def_oc_syms_chars } from './drawing.js';
import { MATERIAL_NAMES } from './ext_types.js';
import { chain } from './ext_permute.js';

const { assign, entries, hasOwn } = Object;

function objectView(obj) {
    const customType = ext.obj(obj);
    const nativeName = OC_NAME[obj.otyp], moduleArtifact = ext.artifact(obj);
    return {
        oid: obj.o_id,
        id: customType?.name ?? nativeName,
        type: customType?.id ?? nativeName,
        quantity: obj.quan,
        class: def_oc_syms_chars[obj.oclass],
        material: MATERIAL_NAMES[ext.material(obj)],
        called: frameTextUtf8(obj.oextra?.oname) ?? null,
        eroded: obj.oeroded | 0,
        artifact: moduleArtifact?.id ?? null,
        locked: !!obj.olocked,
        broken: !!obj.obroken,
    };
}

const setLockStates = ['locked', 'unlocked', 'broken'];

function heroZone() {
    const { ux, uy, uz } = game.u;
    return NH.In_endgame(uz) ? 'endgame'
        : on_level(uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower(ux, uy, uz) ? 'wizard_tower'
        : NH.In_sokoban(uz) && !ext.branch() ? 'sokoban' : null;
}

function levelNamed(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex((l) => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: levels.length - at }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    checkType(Number.isSafeInteger(level.dnum) && level.dnum >= 0 && level.dnum < (game._n_dgns ?? game.dungeons.length)
        && Number.isSafeInteger(level.dlevel) && level.dlevel >= 1 && level.dlevel <= dunlevs_in_dungeon(level),
        `no level "${id}"`);
    return level;
}

const KEPT_ARTIFACT_ORIGIN_BITS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
const isKeptArtifact = (record) => !!record?.exists && Object.keys(KEPT_ARTIFACT_ORIGIN_BITS).every((bit) => !record[bit]);
const BUC = {
    blessed: Obj.bless,
    cursed: Obj.curse,
    async uncursed(obj) {
        await Obj.unbless(obj);
        await Obj.uncurse(obj);
    },
};
const MAX_SAVE_DEPTH = 256;
const STATE_DEPTH = 5;
const MAX_STRING_POINTS = 1048576;
assign(ext.views, { monster: monsterView, object: objectView });

// Each operation closes over mod and stays usable when passed as a bare function.
function buildApi(mod) {
    const guardApi = (path, members) => new Proxy(members, {
        get(target, name) {
            if (hasOwn(target, name)) return target[name];
            if (typeof name === 'string' && name !== 'then') missingApi(mod.id, `${path}.${name}`);
        },
    });
    const api = {};
    api.on = function on(event, listener) {
        return ext.listen(mod, event, listener);
    };
    api.state = {};
    api.state.get = function get(key) {
        const moduleState = game.ext.state[mod.id];
        return hasOwn(moduleState, key) ? ext.cloneData(moduleState[key]) : undefined;
    };
    api.state.set = function set(key, value) {
        const store = (storable) => { game.ext.state[mod.id][key] = storable; };
        if (key === '__proto__' || typeof value === 'string') {
            assertSavable(key, value, STATE_DEPTH);
            return store(value);
        }
        if (value === undefined || value === null) return store(null);
        if (typeof value === 'boolean') return store(value);
        if (typeof value === 'number') return store(Number.isFinite(value) ? value || 0 : null);
        const json = JSON.stringify(value);
        if (json === undefined) throw new SyntaxError('"undefined" is not valid JSON');
        const jsonClone = JSON.parse(json);
        assertSavable(key, jsonClone, STATE_DEPTH);
        store(jsonClone);
    };
    api.moves = function moves() {
        return game.moves;
    };
    api.rn2 = (n) => rn2(n);
    api.displayRn2 = function displayRn2(n) {
        return rn2_on_display_rng(n);
    };
    api.pline = (text) => pline('%s', nativeText(text));
    api.yn = function yn(question) {
        restore_command_topline();
        const useQueuedReplies = false;
        return Cmd.yn_function(nativeText(question), 'yn', 'n', useQueuedReplies);
    };
    api.hero = function hero(oid) {
        const { u } = game;
        const view = {
            x: u.ux,
            y: u.uy,
            blind: Blind(),
            hallucinating: Hallucination(),
            dex: acurr(u, NH.A_DEX),
            cha: acurr(u, NH.A_CHA),
            female: !!game.flags.female,
            role: game.urole.name.m,
            inventory: objChain(game.invent).map(obj => ({ ...objectView(obj), lit: !!obj.lamplit })),
            amulet: !!u.uhave?.amulet,
            dungeon: game.dungeons[u.uz.dnum].dname,
            level: ext.level_id(),
            place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
            zone: heroZone(),
        };
        if (oid != null) view.carries = !!findNested(game.invent, oid);
        return view;
    };
    api.monsters = function monsters() {
        return liveMonsters().filter(canspotmon).map(monsterView);
    };
    api.monsterAt = function monsterAt(x, y) {
        const mon = NH.isok(x, y) && m_at(x, y);
        return mon ? monsterView(mon) : null;
    };
    api.objects_at = function objects_at(x, y) {
        const newestPlacedFirst = objChain(game.fobj).filter(obj => obj.ox === x && obj.oy === y);
        return newestPlacedFirst.reverse().map(objectView);
    };
    api.step = async function step(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon)) return false;
        let best = null, bestDist = dist2(mon.mx, mon.my, x, y);
        const isDoor = (px, py) => NH.IS_DOOR(game.level.at(px, py).typ);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const nx = mon.mx + dx, ny = mon.my + dy;
                if (!NH.isok(nx, ny) || !goodpos(nx, ny, mon, 0)) continue;
                if (dx && dy && (isDoor(mon.mx, mon.my) || isDoor(nx, ny))) continue;
                const d = dist2(nx, ny, x, y);
                if (d < bestDist) {
                    best = [nx, ny];
                    bestDist = d;
                }
            }
        }
        if (!best) return false;
        const old = [mon.mx, mon.my];
        placeMonsterWithoutWakingOrPRNG(mon, ...best);
        newsym(...old);
        newsym(...best);
        return true;
    };
    api.shove = async function shove(mid, x, y) {
        const mon = liveMonster(mid);
        if (!canMoveMonster(mon) || NH.u_at(x, y) || (x === mon.mx && y === mon.my) || !isMapPair([x, y]) || !goodpos(x, y, mon, 0))
            return false;
        await relocateWithSetApparxyPRNG(mon, x, y);
        return true;
    };
    api.moveObject = async function moveObject(oid, x, y) {
        const obj = objChain(game.fobj).find((o) => o.o_id === oid);
        if (!obj || obj.where !== NH.OBJ_FLOOR || OC_NAME[obj.otyp] === 'boulder' || obj === game.uball || obj === game.uchain
            || !isMapPair([x, y]) || !NH.ACCESSIBLE(game.level.at(x, y).typ))
            return false;
        const old = [obj.ox, obj.oy];
        Obj.obj_extract_self(obj);
        Obj.place_object(obj, x, y);
        newsym(...old);
        newsym(x, y);
        return true;
    };
    api.hurtle = function hurtle(dx, dy, distance) {
        return Cmd.hurtle(dx, dy, distance, false);
    };
    api.teleport = async function teleport(x, y) {
        const { u } = game;
        if (x === undefined && y === undefined) {
            const from = [u.ux, u.uy], r = game.updest ?? {};
            const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, NH.LR_UPTELE, null);
            [x, y] = [u.ux, u.uy];
            [u.ux, u.uy] = from;
            if (!placed) return false;
        } else {
            const typ = square(x, y).typ;
            if ((!NH.ACCESSIBLE(typ) && !(isWater(typ) && ext.float_at(x, y))) || m_at(x, y))
                return false;
        }
        await teleportHeroWithPRNG(x, y, 0);
        return true;
    };
    api.transfer = async function transfer(levelId, message, at) {
        const level = levelNamed(mod, levelId);
        checkType(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || isMapPair(at)), 'bad transfer');
        if (game.ext.transfer) return false;
        game.ext.transfer = { at: at ?? null };
        Cmd.schedule_goto(level, 0, null, message ? nativeText(message) : null);
        return true;
    };
    api.passage = function passage(text) {
        const printableAsciiPassage = ext.isString(/^[ -~\n]{0,65536}$/);
        checkType(printableAsciiPassage(text), 'bad passage');
        restore_command_topline();
        return Cmd.dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(line => ext.wrap_text(line)));
    };
    api.createObject = async function createObject(spec, x, y) {
        if (x !== undefined) square(x, y);
        const artifact = ext.types.artifacts[spec.artifact];
        checkType(spec.artifact === undefined || artifact?.object.id === spec.id, `bad artifact "${spec.artifact}"`);
        let obj = await makeObject(spec);
        if (artifact) {
            const existence = _artiexist();
            if (exist_artifact(obj.otyp, artifact.name, obj.mod_id) && !isKeptArtifact(existence[artifact.index])) {
                await obfree(obj, null);
                return null;
            }
            delete existence[artifact.index];
            await oname(obj, artifact.name, NH.ONAME_LEVEL_DEF | NH.ONAME_KNOW_ARTI);
            obj.dknown = obj.known = obj.rknown = 1;
            discover_artifact(artifact.index);
        }
        if (x !== undefined) {
            Obj.place_object(obj, x, y);
            newsym(x, y);
            return objectView(obj);
        }
        obj = await Invent.hold_another_object(obj, 'Oops!  %s out of your grasp!', The(aobjnam(obj, 'slip')), null);
        return obj?.where === NH.OBJ_INVENT ? objectView(obj) : null;
    };
    api.consume = async function consume(oid) {
        const held = findNested(game.invent, oid), found = held ?? findNested(game.fobj, oid);
        if (!found) return false;
        const { obj, within } = found, artifact = ext.artifact(obj);
        if (within.length) {
            if (obj.quan > 1) {
                obj.quan -= 1;
                obj.owt = Obj.weight(obj);
            } else {
                Obj.obj_extract_self(obj);
            }
            reweigh(within);
            if (obj.where === NH.OBJ_FREE) await obfree(obj, null);
            if (held) Invent.update_inventory();
        } else if (!held) {
            await Invent.useupf(obj, 1);
        } else if (obj.owornmask & ~(NH.W_WEP | NH.W_SWAPWEP | NH.W_QUIVER)) {
            return false;
        } else {
            await Invent.useup(obj);
        }
        if (artifact) assign(_artiexist()[artifact.index], KEPT_ARTIFACT_ORIGIN_BITS);
        return true;
    };
    api.setLock = async function setLock(oid, lock, known) {
        if (!setLockStates.includes(lock) || ![undefined, null, true, false].includes(known))
            throw new TypeError(`bad lock "${lock}"`);
        const obj = levelObject(oid)?.obj, type = ext.obj(obj);
        if (!type?.box || !type.mods.has(mod.id)) return false;
        obj.olocked = Number(lock === 'locked');
        obj.obroken = Number(lock === 'broken');
        if (known != null) obj.lknown = Number(known);
        if (obj.where === NH.OBJ_INVENT) Invent.update_inventory();
        else if (obj.where === NH.OBJ_FLOOR) newsym(obj.ox, obj.oy);
        return true;
    };
    api.markPrize = function markPrize(oid) {
        const obj = levelObject(oid)?.obj, prize = (game.context.achieveo ??= {});
        if (!obj || ext.branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(NH.ACH_SOKO_PRIZE))
            return false;
        assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
        obj.nomerge = 1;
        return true;
    };
    api.sendObject = async function sendObject(oid, levelId) {
        const level = levelNamed(mod, levelId, true), found = findNested(game.fobj, oid);
        if (!found || on_level(level, game.u.uz)) return false;
        const { ox, oy } = found.within[0] ?? found.obj;
        extractObject(found);
        Obj.add_to_migration(found.obj);
        assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: NH.MIGR_RANDOM | NH.MIGR_NOBREAK });
        newsym(ox, oy);
        return true;
    };
    api.monster = buildMonsterApi(mod, { objectView, objChain, objectOtyp, makeObject, findNested, extractObject, levelNamed });
    assign(api, buildMapApi(mod, { objectView, monsterView, stampType }));
    api.state = guardApi('api.state', api.state);
    api.monster = guardApi('api.monster', api.monster);
    api.map = guardApi('api.map', api.map);
    api.des = guardApi('api.des', api.des);
    api.selection = guardApi('api.selection', api.selection);
    return guardApi('api', api);
}

export const ext_api = buildApi;

// Object construction skips random BUC/enchant/container rolls; types stamp mod_id.
// Native object chains retain the engine order; floor queries reverse it for placement order.
const objChain = (first) => chain(first, 'nobj');

// Stamp module ownership before creation and always clear the transient marker.
const stampType = (type, fn) => {
    game.ext.making = type?.id;
    return fn().finally(() => { delete game.ext.making; });
};

// Validate object id and BUC before creating an object or checking monster placement.
function objectOtyp({ id, buc }) {
    const type = ext.types.objects[id], otyp = type ? type.like : SPLEV.find_objtype(id, 0);
    checkType(otyp && (buc === undefined || BUC[buc]), `bad object "${id}"`);
    return [otyp, type];
}

// A module type resolves through its native prototype; native object names use
// sp_lev's lookup. mksobj(otyp, FALSE, FALSE) skips random BUC/enchant/box-init
// rolls. game.ext.making stamps mod_id before quantity, spe and BUC overrides;
// the final weight includes those overrides.
async function makeObject(spec) {
    const { quantity, spe, buc } = spec, [otyp, type] = objectOtyp(spec);
    const obj = await stampType(type, () => Obj.mksobj(otyp, false, false));
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc) await BUC[buc](obj);
    obj.owt = Obj.weight(obj);
    return obj;
}

// JSON state validation uses the value's depth in the Livesnap global part.
// A Livesnap global state value sits at depth 5:
// global -> extensions -> modules.v1 -> moduleState -> <modId> -> <key>.
function unsavable(name) {
    throw new TypeError(`api.state.set: a save cannot hold ${name}`);
}

// Walk a value as JSON holds it, with the key or member name it is kept under.
function assertSavable(name, value, depth) {
    if (name === '__proto__') unsavable(name);
    if (depth > MAX_SAVE_DEPTH) unsavable(name);
    // Only a string over the limit in UTF-16 units can be over it in code points.
    if (typeof value === 'string' && value.length > MAX_STRING_POINTS
        && [...value].length > MAX_STRING_POINTS) unsavable(name);
    if (name === 'constructor' && value && hasOwn(value, 'prototype')) unsavable(name);
    if (value && typeof value === 'object')
        for (const [memberName, member] of entries(value)) assertSavable(memberName, member, depth + 1);
}

// Search containers outermost first; extraction reweighs them innermost first.
// Object `oid` in the chain `first` or inside a container of it: { obj,
// within }, `within` being the containers that hold it, outermost first.
function findNested(first, oid, within = []) {
    for (const obj of objChain(first)) {
        if (obj.o_id === oid) return { obj, within };
        const found = findNested(obj.cobj, oid, [...within, obj]);
        if (found) return found;
    }
}

// The same on the current level, wherever the object is: carried, on the
// floor, buried, or with a monster.
const levelObject = (oid) => [game.invent, game.fobj, game.level.buriedobjlist,
    ...liveMonsters().map((m) => m.minvent)].reduce((hit, first) => hit ?? findNested(first, oid), undefined);

// Enclosing containers are ordered outermost first; weights update in reverse order.
function reweigh(within) {
    for (const box of within.toReversed()) box.owt = Obj.weight(box);
}

// Take a located object out of whatever holds it; recompute enclosing
// containers' weights innermost-first so outer containers see updated `owt`.
function extractObject({ obj, within }) {
    if (obj.where === NH.OBJ_INVENT) Invent.freeinv(obj);
    else Obj.obj_extract_self(obj);
    reweigh(within);
}

function missingApi(id, path) {
    throw new ext.ExtensionError(`extension ${id}: it uses ${path}, which this host does not provide`);
}

// Catch recognizable references before install; dynamic names still use the API proxies.
function lexApi(src) {
    const token = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|[\w$]+|\+\+|--|\s+|./gy;
    const stack = [], parens = [], out = [];
    let prev = '', depth = 0, i = 0;
    while (i < src.length) {
        token.lastIndex = i;
        let t = token.exec(src)[0];
        if (t === '`' || t === '}' && stack.at(-1) === depth) {
            // Consume template text up to its next expression or closing backtick.
            t = /^[`}](?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|\$\{)/.exec(src.slice(i))[0];
            if (t[0] === '}') stack.pop();
            if (t.endsWith('${')) stack.push(depth);
        } else if (t === '/' && (!/[\w$'")\]]$/.test(prev)
            || /^(return|throw|case|delete|void|typeof|yield|await|in|of|else|do)$/.test(prev)))
            t = /^\/(?:\\[^\r\n]|\[(?:\\.|[^\]\\])*\]|[^/\\[\r\n])+\/[a-z]*/.exec(src.slice(i))?.[0] || t;
        i += t.length;
        if (/^\s|^\/[/*]/.test(t)) continue;
        if (t.length > 1 && !/^\w|^['"]\w+['"]$/.test(t)) t = t.endsWith('${') ? ';' : '0';
        if (t === '{') depth++;
        if (t === '}') depth--;
        if (t === '(') parens.push(/^(if|while|for|with|switch|catch)$/.test(prev));
        prev = t === ')' && parens.pop() ? ';' : t;
        out.push(t);
    }
    return out;
}

export function check_api_uses({ id, files }) {
    const provided = buildApi({ id });
    for (const [path, src] of entries(files)) {
        if (path === 'module.json' || typeof src !== 'string') continue;
        let code = lexApi(src).join(' ').replace(/\s*([.\[\]])\s*/g, '$1')
            .replace(/\[['"](\w+)['"]\]/g, '.$1');
        for (const [, alias, group] of code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*api((?:\.\w+)*)(?!\w)/g))
            code = code.replace(new RegExp(`(?<!\\.)\\b${alias}(?=\\.)`, 'g'), `api${group}`);
        for (const [, list, group] of code.matchAll(/\{([^{}]*)\}\s*=\s*api((?:\.\w+)*)(?!\w)/g))
            code += ' ' + list.split(',').map(item => `api${group}.${item.trim().split(/[:=\s]/)[0]}`).join(' ');
        // Use the same property guards as runtime reads, stopping at API functions.
        for (const [, name] of code.matchAll(/\bapi\.(\w[\w.]*)/g))
            name.split('.').reduce((value, key) => typeof value === 'function' ? value : value[key], provided);
    }
}
