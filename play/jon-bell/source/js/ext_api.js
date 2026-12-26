// Extension API: hero, movement, objects, state; map/design and monster domains below.
import { buildMapApi, checkSquare, isMapPair, isWater, nativeText, checkType } from './ext_api_map.js';
import { buildMonsterApi, monsterView, liveMonsters, liveMonster, canMoveMonster } from './ext_api_monster.js';
import { NH, ext, game, listNodes } from './runtime.js';
import { frameTextUtf8 } from './frame_utf8.js';
import { rn2, rn2_on_display_rng } from './rnd.js';
import { pline } from './pline.js';
import * as Cmd from './cmd.js';
import { m_at } from './uhitm.js';
import { goodpos, rloc_to, teleds } from './teleport.js';
import { place_monster } from './steed.js';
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

const { assign, entries, hasOwn } = Object;
const LOCK_STATES = ['locked', 'unlocked', 'broken'];
const ARTIFACT_ORIGINS = { wish: 0, gift: 0, viadip: 0, named: 0, lvldef: 0, bones: 0, rndm: 0 };
const isKeptArtifact = record => !!record?.exists && Object.keys(ARTIFACT_ORIGINS).every(bit => !record[bit]);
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

export function objectView(obj) {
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

export const views = { monster: monsterView, object: objectView };

function heroZone() {
    const { ux, uy, uz } = game.u;
    return NH.In_endgame(uz) ? 'endgame'
        : on_level(uz, game.sanctum_level) ? 'sanctum'
        : In_W_tower(ux, uy, uz) ? 'wizard_tower'
        : NH.In_sokoban(uz) && !ext.branch() ? 'sokoban' : null;
}

export function levelNamed(mod, id, branchOnly) {
    const levels = mod.definition?.levels ?? [], at = levels.findIndex(l => l.id === id);
    const [, dnum, dlevel] = (!branchOnly && /^dungeon:(\d+):(\d+)$/.exec(id)) || [];
    const level = at >= 0 ? { dnum: game.sokoban_dnum, dlevel: levels.length - at }
        : { dnum: Number(dnum), dlevel: Number(dlevel) };
    checkType(Number.isSafeInteger(level.dnum) && level.dnum >= 0 && level.dnum < (game._n_dgns ?? game.dungeons.length)
        && Number.isSafeInteger(level.dlevel) && level.dlevel >= 1 && level.dlevel <= dunlevs_in_dungeon(level),
        `no level "${id}"`);
    return level;
}

// Each operation closes over mod and stays usable when passed as a bare function.
export function ext_api(mod) {
    const guardApi = (path, members) => new Proxy(members, {
        get(target, name) {
            if (hasOwn(target, name)) return target[name];
            if (typeof name === 'string' && name !== 'then') refuseUnknownApi(mod.id, `${path}.${name}`);
        },
    });
    const { map, des, selection } = buildMapApi();
    const monster = buildMonsterApi(mod);
    return guardApi('api', {
        on(event, listener) {
            return ext.listen(mod, event, listener);
        },
        state: guardApi('api.state', {
            get(key) {
                const moduleState = game.ext.state[mod.id];
                return hasOwn(moduleState, key) ? ext.cloneData(moduleState[key]) : undefined;
            },
            set(key, value) {
                const jsonClone = JSON.parse(JSON.stringify(value ?? null));
                assertSavable(key, jsonClone, STATE_DEPTH);
                game.ext.state[mod.id][key] = jsonClone;
            },
        }),
        moves: () => game.moves,
        rn2: n => rn2(n),
        displayRn2: n => rn2_on_display_rng(n),
        pline: text => pline('%s', nativeText(text)),
        yn(question) {
            restore_command_topline();
            return Cmd.yn_function(nativeText(question), 'yn', 'n', false);
        },
        hero(oid) {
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
                dungeon: u.uz.dnum === game.sokoban_dnum ? 'Sokoban' : game.dungeons[u.uz.dnum].dname,
                level: ext.level_id(),
                place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
                zone: heroZone(),
            };
            if (oid != null) view.carries = !!findNested(game.invent, oid);
            return view;
        },
        monsters() {
            return liveMonsters().filter(canspotmon).map(monsterView);
        },
        monsterAt(x, y) {
            const mon = NH.isok(x, y) && m_at(x, y);
            return mon ? monsterView(mon) : null;
        },
        objects_at(x, y) {
            return objChain(game.fobj).filter(obj => obj.ox === x && obj.oy === y).reverse().map(objectView);
        },
        async step(mid, x, y) {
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
            place_monster(mon, ...best);
            newsym(...old);
            newsym(...best);
            return true;
        },
        async shove(mid, x, y) {
            const mon = liveMonster(mid);
            if (!canMoveMonster(mon) || NH.u_at(x, y) || (x === mon.mx && y === mon.my) || !isMapPair([x, y]) || !goodpos(x, y, mon, 0))
                return false;
            await rloc_to(mon, x, y);
            return true;
        },
        async moveObject(oid, x, y) {
            const obj = objChain(game.fobj).find(o => o.o_id === oid);
            if (!obj || obj.where !== NH.OBJ_FLOOR || OC_NAME[obj.otyp] === 'boulder' || obj === game.uball || obj === game.uchain
                || !isMapPair([x, y]) || !NH.ACCESSIBLE(game.level.at(x, y).typ))
                return false;
            const old = [obj.ox, obj.oy];
            Obj.obj_extract_self(obj);
            Obj.place_object(obj, x, y);
            newsym(...old);
            newsym(x, y);
            return true;
        },
        hurtle: (dx, dy, distance) => Cmd.hurtle(dx, dy, distance, false),
        async teleport(x, y) {
            const { u } = game;
            if (x === undefined && y === undefined) {
                const from = [u.ux, u.uy], r = game.updest ?? {};
                const placed = await place_lregion(r.lx | 0, r.ly | 0, r.hx | 0, r.hy | 0,
                    r.nlx | 0, r.nly | 0, r.nhx | 0, r.nhy | 0, NH.LR_UPTELE, null);
                [x, y] = [u.ux, u.uy];
                [u.ux, u.uy] = from;
                if (!placed) return false;
            } else {
                const typ = checkSquare(x, y).typ;
                if ((!NH.ACCESSIBLE(typ) && !(isWater(typ) && ext.float_at(x, y))) || m_at(x, y))
                    return false;
            }
            await teleds(x, y, 0);
            return true;
        },
        async transfer(levelId, message, at) {
            const level = levelNamed(mod, levelId);
            checkType(!on_level(level, game.u.uz) && typeof message === 'string' && (at === undefined || isMapPair(at)), 'bad transfer');
            if (game.ext.transfer) return false;
            game.ext.transfer = { at: at ?? null };
            Cmd.schedule_goto(level, 0, null, message ? nativeText(message) : null);
            return true;
        },
        passage(text) {
            checkType(ext.isString(/^[ -~\n]{0,65536}$/)(text), 'bad passage');
            restore_command_topline();
            return Cmd.dbase_display_window(text.replace(/\n$/, '').split('\n').flatMap(ext.wrap_passage));
        },
        async createObject(spec, x, y) {
            if (x !== undefined) checkSquare(x, y);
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
        },
        async consume(oid) {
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
            if (artifact) assign(_artiexist()[artifact.index], ARTIFACT_ORIGINS);
            return true;
        },
        async setLock(oid, lock, known) {
            if (!LOCK_STATES.includes(lock) || ![undefined, null, true, false].includes(known))
                throw new TypeError(`bad lock "${lock}"`);
            const obj = levelObject(oid)?.obj, type = ext.obj(obj);
            if (!type?.box || !type.mods.has(mod.id)) return false;
            obj.olocked = Number(lock === 'locked');
            obj.obroken = Number(lock === 'broken');
            if (known != null) obj.lknown = Number(known);
            if (obj.where === NH.OBJ_INVENT) Invent.update_inventory();
            else if (obj.where === NH.OBJ_FLOOR) newsym(obj.ox, obj.oy);
            return true;
        },
        markPrize(oid) {
            const obj = levelObject(oid)?.obj, prize = (game.context.achieveo ??= {});
            if (!obj || ext.branch()?.id !== mod.id || prize.soko_prize_oid || game.u.uachieved?.includes(NH.ACH_SOKO_PRIZE))
                return false;
            assign(prize, { soko_prize_oid: oid, soko_prize_otyp: obj.otyp, soko_prize_mod: obj.mod_id });
            obj.nomerge = 1;
            return true;
        },
        async sendObject(oid, levelId) {
            const level = levelNamed(mod, levelId, true), found = findNested(game.fobj, oid);
            if (!found || on_level(level, game.u.uz)) return false;
            const { ox, oy } = found.within[0] ?? found.obj;
            await extractObject(found);
            Obj.add_to_migration(found.obj);
            assign(found.obj, { ox: level.dnum, oy: level.dlevel, owornmask: NH.MIGR_RANDOM | NH.MIGR_NOBREAK });
            newsym(ox, oy);
            return true;
        },
        monster: guardApi('api.monster', monster),
        map: guardApi('api.map', map),
        des: guardApi('api.des', des),
        selection: guardApi('api.selection', selection),
    });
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
    const type = ext.types.objects[id], otyp = type ? type.like : SPLEV.find_objtype(id, 0);
    checkType(otyp && (buc === undefined || hasOwn(BUC, buc)), `bad object "${id}"`);
    checkType(quantity > 0 && Number.isInteger(quantity) && Number.isInteger(spe), 'bad quantity or spe');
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
    if (obj.where === NH.OBJ_INVENT) await Invent.freeinv(obj);
    else Obj.obj_extract_self(obj);
    reweigh(within);
    if (within[0]?.where === NH.OBJ_INVENT) Invent.update_inventory();
}

function refuseUnknownApi(id, path) {
    throw new ext.ExtensionError(`extension ${id}: it uses ${path}, which this host does not provide`);
}

// Catch recognizable references before install; dynamic names still use the API proxies.
const SOURCE_TOKEN = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(['"])(?:\\[\s\S]|(?!\1)[^\\])*\1|[\w$]+|\+\+|--|\s+|./gy;
const TEMPLATE_TEXT = /[`}](?:\\[\s\S]|[^\\`$]|\$(?!\{))*(?:`|\$\{)/y;
const REGEX_LITERAL = /\/(?:\\[^\r\n]|\[(?:\\.|[^\]\\])*\]|[^/\\[\r\n])+\/[a-z]*/y;
const REGEX_KEYWORD = /^(return|throw|case|delete|void|typeof|yield|await|in|of|else|do)$/;
const CONDITION_KEYWORD = /^(if|while|for|with|switch|catch)$/;
const OPERAND = '0', BOUNDARY = ';';

function matchAt(pattern, source, index) {
    pattern.lastIndex = index;
    return pattern.exec(source)?.[0];
}

// Keep words, quoted words and punctuation. Other literals become a placeholder,
// so an "api." inside text, a template or a comment is never taken for code.
function codeTokens(source) {
    const tokens = [], templateDepths = [], conditionParens = [];
    let previous = '', braceDepth = 0, index = 0;
    while (index < source.length) {
        let token = matchAt(SOURCE_TOKEN, source, index);
        // A slash after an operand divides; anywhere else it starts a regular expression.
        const startsRegex = token === '/' && (!/[\w$'")\]]$/.test(previous) || REGEX_KEYWORD.test(previous));
        const resumesTemplate = token === '}' && templateDepths.at(-1) === braceDepth;
        if (token === '`' || resumesTemplate) {
            token = matchAt(TEMPLATE_TEXT, source, index);
            if (resumesTemplate) templateDepths.pop();
            if (token.endsWith('${')) templateDepths.push(braceDepth);
        } else if (startsRegex) token = matchAt(REGEX_LITERAL, source, index) ?? token;
        index += token.length;

        const isSpaceOrComment = /^\s|^\/[/*]/.test(token);
        if (isSpaceOrComment) continue;
        const isWord = /^\w|^['"]\w+['"]$/.test(token);
        if (token.length > 1 && !isWord) token = token.endsWith('${') ? BOUNDARY : OPERAND;

        if (token === '{') braceDepth++;
        if (token === '}') braceDepth--;
        if (token === '(') conditionParens.push(CONDITION_KEYWORD.test(previous));
        previous = token === ')' && conditionParens.pop() ? BOUNDARY : token;
        tokens.push(token);
    }
    return tokens;
}

// const m = api.map; m.at()  ->  const m = api.map; api.map.at()
function expandApiAliases(code) {
    for (const [, alias, members] of code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*api((?:\.\w+)*)(?!\w)/g))
        code = code.replace(new RegExp(`(?<!\\.)\\b${alias}(?=\\.)`, 'g'), `api${members}`);
    return code;
}

// const { at } = api.map  ->  the same code followed by api.map.at
function expandDestructuring(code) {
    for (const [, names, members] of code.matchAll(/\{([^{}]*)\}\s*=\s*api((?:\.\w+)*)(?!\w)/g))
        code += ' ' + names.split(',').map(item => `api${members}.${item.trim().split(/[:=\s]/)[0]}`).join(' ');
    return code;
}

export function refuseUnknownApisInSource({ id, files }) {
    const api = ext_api({ id });
    for (const [path, source] of entries(files)) {
        if (path === 'module.json' || typeof source !== 'string') continue;
        // api['map'] . at  ->  api.map.at
        const dottedCode = codeTokens(source).join(' ').replace(/\s*([.\[\]])\s*/g, '$1')
            .replace(/\[['"](\w+)['"]\]/g, '.$1');
        if (/(?<!\.)\bimport \(/.test(dottedCode)) ext.invalid(`${path} uses import()`);
        const code = expandDestructuring(expandApiAliases(dottedCode));
        // Use the same property guards as runtime reads, stopping at API functions.
        for (const [, memberPath] of code.matchAll(/\bapi\.(\w[\w.]*)/g))
            memberPath.split('.').reduce((member, name) => typeof member === 'function' ? member : member[name], api);
    }
}
