import { replacementBranch } from './extension-dungeon.js';
import { copyHero, monsterEffects } from './extension-callback-history.js';
import { glyphNumber, glyphRecord } from './livesnap-glyph.js';
import layouts from '../wasm/tu-layouts.json' with {type:'json'};
import { extensionObjectActions } from './extension-objects.js';
import { extensionTransfer, resolvePlace } from './extension-travel.js';
import { setMapDescription } from './map-descriptions.js';
import { runtimeDes, runtimeMapBuilderApi, runtimeTrap } from './extension-build.js';
import { extensionMap } from './extension-map.js';
import { permuteRectangles } from './extension-permute.js';
import { sameJson, decodeNativeText, encodeNativeText, enumKey, enumIndex, inMap, globalRecord } from './livesnap-state.js';
import { nativeStateFor } from './native/state-bridge.js';

const MAP_COLUMNS = 80;
const MAP_ROWS = 21;
const A_DEX = 3, A_CHA = 5;
const PASSAGE_MAX_BYTES = 65536;
const PASSAGE_LINE_WIDTH = 76;
const MAX_FLEE_TURNS = 127;
const OBJ_FREE = 0, OBJ_DELETED = 9;

function linkedList(head, nextField) {
    const list = [];
    for (let node = head; node; node = node[nextField]) list.push(node);
    return list;
}

function gameViews(env) {
    const globals = env.globals, u = globals.u, level = globals.svl.level;
    const installed = () => env.extensions.installed;
    function moduleObject(index) {
        const key = env.extensionTypes?.find('object', index)?.key;
        return key && installed().type('object', key);
    }
    const text = p => p ? decodeNativeText(env.memory.readString(Number(p))) : null;
    const call = env.invoke;
    const table = (name, type) => index => globalRecord(env, name, type, index);
    const objectClass=table('objects','struct objclass'), descriptor=table('obj_descr','struct objdescr');
    const classSymbol=table('def_oc_syms','struct class_sym');
    function objectViewOf(obj) {
        const moduleType = moduleObject(obj.otyp);
        const objectType = objectClass(obj.otyp);
        const description = descriptor(objectType.oc_name_idx);
        const name = moduleType?.name ?? text(description.oc_name);
        const classSymbolRecord = classSymbol(obj.oclass);
        const artifactKey = env.extensionTypes?.find('artifact', obj.oartifact)?.key;
        return {
            oid: obj.o_id,
            id: name,
            type: moduleType?.id ?? name,
            quantity: Number(obj.quan),
            class: String.fromCharCode(classSymbolRecord.sym),
            material: moduleType?.material ?? enumKey('material', objectType.oc_material),
            called: text(obj.oextra?.oname),
            eroded: obj.oeroded,
            artifact: artifactKey?.slice('mod:'.length) ?? null,
            locked: !!obj.olocked,
            broken: !!obj.obroken,
        };
    }
    function monsterKey(mon) {
        return env.extensionTypes?.find('monster', mon.data.pmidx)?.key;
    }
    function monsterViewOf(mon) {
        const key = monsterKey(mon);
        const moduleType = key && installed().type('monster', key);
        const name = moduleType?.name ?? text(mon.data.pmnames[0] || mon.data.pmnames[2]);
        return {
            mid: mon.m_id,
            name,
            type: moduleType?.id ?? name,
            called: text(mon.mextra?.mgivenname),
            x: mon.mx,
            y: mon.my,
            peaceful: !!mon.mpeaceful,
            tame: !!mon.mtame,
        };
    }
    function livingMonsterById(id) {
        for (let mon = level.monlist; mon; mon = mon.nmon)
            if (mon.m_id === id && mon.mhp > 0) return mon;
    }
    function ownedMonster(owner,id) {
        const mon=livingMonsterById(id);
        return mon && installed().owns(owner, 'monster', monsterKey(mon)) ? mon : null;
    }
    const currentBranch = () => replacementBranch(env, u.uz.dnum);
    const floor = def => def?.levels[def.levels.length-u.uz.dlevel];
    const floorId = def => floor(def)?.id ?? null;
    function* levelState(field) {
        if (u.uz.dnum !== globals.svd.dungeon_topology.d_sokoban_dnum) return;
        for (const [id,def] of installed().definitions) {
            const key = floor(def)?.[field];
            if (key) yield installed().readState(id,key);
        }
    }
    env.extensionHeroPosition = () => ({x:u.ux, y:u.uy, level:floorId(currentBranch())});
    function hero(oid, findIn) {
        const {dnum,dlevel} = u.uz, svd = globals.svd, topology = svd.dungeon_topology;
        const def = currentBranch();
        const inventory = globals.gi.invent;
        const name = text(svd.dungeons[dnum].dname.address);
        const sanctum = topology.d_sanctum_level;
        let zone = null;
        if (dnum === topology.d_astral_level.dnum) zone = 'endgame';
        else if ((sanctum.dnum || sanctum.dlevel) && dnum === sanctum.dnum && dlevel === sanctum.dlevel) zone = 'sanctum';
        else if (call('In_W_tower',u.ux,u.uy,u.uz.address)) zone = 'wizard_tower';
        else if (dnum === topology.d_sokoban_dnum && !def) zone = 'sokoban';
        return {x:u.ux,y:u.uy,...env.extensionHeroSenses(),dex:call('acurr',A_DEX),cha:call('acurr',A_CHA),
            female:!!globals.flags.female,role:text(globals.gu.urole.name.m),
            inventory:linkedList(inventory,'nobj').map(o=>({...objectViewOf(o),lit:!!o.lamplit})),amulet:!!u.uhave.amulet,
            level:floorId(def),dungeon:name,
            place:`dungeon:${dnum}:${dlevel}`,zone, ...(oid!=null&&{carries:!!findIn(inventory,oid)})};
    }
    return {hero, objectViewOf, monsterViewOf, moduleObject, monsterKey, livingMonsterById, ownedMonster,
        levelState, currentBranch, floorId, installed};
}

function monsterMovement(env, livingMonsterById) {
    const {globals, invoke:call} = env, u = globals.u, level = globals.svl.level;
    function refreshMovedLight(mon) {
        const lights = globals.gl.light_base;
        if (lights && (linkedList(mon.minvent,'nobj').some(item => item.lamplit)
            || linkedList(lights,'next').some(light => light.type === layouts.light.LS_MONSTER
                && env.address(light.id.a_void) === Number(mon))))
            globals.gv.vision_full_recalc = 1;
    }
    function movableMonster(id, x, y) {
        const mon = livingMonsterById(id);
        if (!mon || !inMap(x, y)) return null;
        const isSteed = Number(u.usteed) === Number(mon);
        const isHoldingHero = Number(u.ustuck) === Number(mon);
        if (mon.wormno || mon.mtrapped || isSteed || isHoldingHero) return null;
        return mon;
    }
    const squaredDistance = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
    // api.monster.step: one square toward (x, y), never diagonally through a doorway.
    function stepMonsterToward(id, x, y) {
        const mon = movableMonster(id, x, y);
        if (!mon) return false;
        const fromX = mon.mx, fromY = mon.my;
        const door = enumIndex('terrain', 'door');
        let bestX = fromX, bestY = fromY;
        let bestDistance = squaredDistance(fromX, fromY, x, y);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const candidateX = fromX + dx, candidateY = fromY + dy;
                const distance = squaredDistance(candidateX, candidateY, x, y);
                if (distance >= bestDistance || !inMap(candidateX, candidateY)) continue;
                if (!call('goodpos', candidateX, candidateY, Number(mon), 0)) continue;
                const diagonal = dx && dy;
                const throughDoor = level.locations[fromX][fromY].typ === door
                    || level.locations[candidateX][candidateY].typ === door;
                if (diagonal && throughDoor) continue;
                bestDistance = distance;
                bestX = candidateX;
                bestY = candidateY;
            }
        }
        if (bestX === fromX && bestY === fromY) return false;
        level.monsters[fromX][fromY] = 0;
        call('place_monster', Number(mon), bestX, bestY);
        call('newsym', fromX, fromY);
        call('newsym', bestX, bestY);
        refreshMovedLight(mon);
        return true;
    }
    // api.monster.shove: straight to an empty (x, y) the monster can stand on.
    function shoveMonsterTo(id, x, y) {
        const mon = movableMonster(id, x, y);
        if (!mon) return false;
        const alreadyThere = mon.mx === x && mon.my === y;
        const heroThere = u.ux === x && u.uy === y;
        if (alreadyThere || heroThere || !call('goodpos', x, y, Number(mon), 0)) return false;
        call('rloc_to', Number(mon), x, y);
        refreshMovedLight(mon);
        return true;
    }
    return {refreshMovedLight, stepMonsterToward, shoveMonsterTo};
}

function installReflections(env, levelState) {
    const {globals, invoke:call} = env, u = globals.u, level = globals.svl.level;
    const blank = glyphNumber({kind:'unexplored'});
    let reflections = new Map();
    const squareKey = (x, y) => y * MAP_COLUMNS + x;
    const actorAt = (x,y) => (u.ux===x && u.uy===y) || level.monsters[x][y];
    const occupied = (x,y) => actorAt(x,y) || level.objects[x][y];
    // An empty checkpoint must not reconstruct mirrors from the module's current state.
    // Only the backing glyph of each scalar tuple can change after a checkpoint.
    const copyMirrors = rows => new Map(Array.from(rows, ([key,row]) => [key,row.slice()]));
    env.captureReflections = () => reflections.size ? copyMirrors(reflections) : null;
    function* mirrorRows(backing) {
        const declared = backing === undefined;
        for (const rows of declared ? levelState('reflectionState') : [backing]) {
            if (declared && rows == null) continue;
            if (!Array.isArray(rows) || (!declared && !rows.length)) throw TypeError('Invalid reflection backing');
            for (const row of rows) {
                if (!Array.isArray(row) || row.length !== (declared ? 4 : 5)) throw TypeError('Invalid reflection tuple');
                yield [reflectionKey(...row),row];
            }
        }
    }
    function reflectionKey(sourceX,sourceY,targetX,targetY) {
        if (!inMap(sourceX,sourceY) || !inMap(targetX,targetY)) throw TypeError('Invalid reflection coordinates');
        return squareKey(targetX, targetY);
    }
    const usesMapMemory = (x,y) => !actorAt(x,y) || env.extensionHeroSenses().hallucinating;
    env.restoreReflections = (saved, backing) => {
        reflections = saved ? copyMirrors(saved) : new Map();
        if (saved !== undefined) return;
        for (const [key,[sourceX,sourceY,targetX,targetY]] of mirrorRows()) {
            const underlying = !occupied(sourceX,sourceY) ? call('glyph_at',targetX,targetY)
                : usesMapMemory(targetX,targetY) ? level.locations[targetX][targetY].glyph : undefined;
            reflections.set(key,[sourceX,sourceY,underlying]);
        }
        if (backing === undefined) return;
        const seen = new Set();
        for (const [key,[sourceX,sourceY,,,glyph]] of mirrorRows(backing)) {
            const entry = reflections.get(key);
            if (entry?.[0] !== sourceX || entry[1] !== sourceY
                || seen.has(key) || !occupied(sourceX,sourceY) || entry[2] === undefined)
                throw TypeError('Invalid reflection backing coordinates');
            const number = glyphNumber(glyph);
            if (number === entry[2] || !sameJson(glyphRecord(number),glyph))
                throw TypeError('Invalid reflection backing glyph');
            entry[2] = number;
            seen.add(key);
        }
    };
    function reflectedGlyph(sourceX,sourceY) {
        const mon = level.monsters[sourceX][sourceY], obj = level.objects[sourceX][sourceY];
        const heroThere = u.ux===sourceX && u.uy===sourceY;
        if (heroThere || mon) {
            const monLayout=layouts.mon, flags=globals.flags, polymorphed=u.umonnum!==u.umonster;
            const female=heroThere?(polymorphed?u.mfemale:flags.female):mon.female;
            let species;
            if(env.extensionHeroSenses().hallucinating)species=env.services.rn2_on_display_rng(monLayout.NUMMONS);
            else {
                species=heroThere?(polymorphed||!flags.showrace?u.umonnum:globals.gu.urace.mnum):mon.mnum;
                if(species>=monLayout.NUMMONS)species=env.extensionTypes?.find('monster',species)?.baseIndex ?? species;
            }
            return species+(female?monLayout.GLYPH_MON_FEM_OFF:monLayout.GLYPH_MON_MALE_OFF);
        }
        if (obj) return env.objectGlyph(Number(obj));
    }
    // Preserve the underlying glyph so an empty source restores the target
    // without touching hero memory, vision or the remembered map.
    const reflectGlyph = (targetX,targetY,underlying) => {
        const entry = reflections.get(squareKey(targetX, targetY));
        if (!entry) return underlying;
        entry[2] = underlying;
        return reflectedGlyph(entry[0],entry[1]) ?? underlying;
    };
    Object.defineProperty(env, 'extensionReflection', {
        configurable:true, enumerable:true, get:() => reflections.size ? reflectGlyph : undefined
    });
    function drawReflection(targetX,targetY,entry) {
        const [sourceX,sourceY,underlying] = entry;
        // A save carries the visible reflection. If it disappears before a
        // native redraw supplies its backing glyph, ask DISPLAY for the square.
        if (underlying === undefined && !occupied(sourceX,sourceY)) {
            call('newsym',targetX,targetY);
        } else {
            call('show_glyph',targetX,targetY,underlying ?? level.locations[targetX][targetY].glyph);
            entry[2] = underlying;
        }
    }
    env.refreshReflections = () => {
        if(env.resumingInputRead)return;
        for (const [key, entry] of reflections) {
            const x = key % MAP_COLUMNS;
            const y = Math.floor(key / MAP_COLUMNS);
            // Swallowing clears the glyph buffer without redrawing individual squares.
            if (u.uswallow && call('glyph_at', x, y) === blank) entry[2] = blank;
            drawReflection(x, y, entry);
        }
    };
    function reflect(sourceX,sourceY,targetX,targetY) {
        const key = reflectionKey(sourceX,sourceY,targetX,targetY), previous = reflections.get(key);
        const entry = [sourceX,sourceY,previous ? previous[2] : call('glyph_at',targetX,targetY)];
        reflections.set(key,entry);
        drawReflection(targetX,targetY,entry);
        return !!occupied(sourceX,sourceY);
    }
    function unreflect(x,y) {
        reflections.delete(reflectionKey(x,y,x,y));
        call('newsym',x,y);
        return true;
    }
    return {reflect, unreflect, clear:() => reflections.clear()};
}

function passageLines(text) {
    if (typeof text !== 'string' || text.length > PASSAGE_MAX_BYTES || /[^\x20-\x7e\n]/.test(text))
        throw TypeError('A passage must be printable ASCII and newlines, at most 65536 bytes');
    const lines = [];
    for (let line of text.replace(/\n$/, '').split('\n')) {
        while (line.length > PASSAGE_LINE_WIDTH) {
            const space = line.lastIndexOf(' ', PASSAGE_LINE_WIDTH);
            const end = space < 0 ? PASSAGE_LINE_WIDTH : space;
            lines.push(line.slice(0, end));
            line = line.slice(space < 0 ? PASSAGE_LINE_WIDTH : end + 1);
        }
        lines.push(line);
    }
    return lines;
}

function nativeGameEffects(env, actors, {reflect, unreflect}, {take, stow, ...objectActions}) {
    const {globals, views, invoke:call} = env, level = globals.svl.level;
    const {installed, ownedMonster, monsterKey, livingMonsterById} = actors;
    const {refreshMovedLight, stepMonsterToward, shoveMonsterTo} = monsterMovement(env, livingMonsterById);
    const ops = {
        runtimeDes:op=>runtimeDes(env,globals,op),
        trap:(...args)=>runtimeTrap(env,globals,...args),
        map_description(spec) { setMapDescription(env, spec, {refresh:true}); },
        stateWrite(id, changes) {
            const store = installed();
            for (let i = 0; i < changes.length; i += 2) store.writeState(id, changes[i], changes[i + 1]);
        },
        passage(lines) {
            const win = call('create_nhwindow', layouts.wintty.NHW_MENU);
            env.transport.scoped(() => {
                const buffer = env.transport.stackAlloc(PASSAGE_LINE_WIDTH + 1);
                for (const line of lines) {
                    env.memory.writeString(buffer, line);
                    call('putstr', win, 0, buffer);
                }
            });
            call('display_nhwindow', win, 0);
            call('destroy_nhwindow', win);
        },
        transfer:extensionTransfer(env),
        monsterTransfer(owner,id,levelId,x,y) {
            if (!inMap(x,y)) return false;
            const current=ownedMonster(owner,id);
            const mon=current ?? linkedList(globals.gm.migrating_mons,'nmon').find(migrant=>
                migrant.m_id===id && installed().owns(owner, 'monster', monsterKey(migrant)));
            if (!mon) return false;
            const dest=resolvePlace(env,owner,levelId), exact=layouts.dog.MIGR_EXACT_XY;
            if (current) {
                const ledger=globals.svd.dungeons[dest.dnum].ledger_start+dest.dlevel;
                env.transport.scoped(()=>{
                    const landing=views.record('struct nhcoord',env.transport.stackAlloc(env.ctypes.size('struct nhcoord')));
                    landing.x=x; landing.y=y;
                    call('migrate_to_level',Number(mon),ledger,exact,Number(landing));
                });
                refreshMovedLight(mon);
            } else {
                mon.mux=dest.dnum; mon.muy=dest.dlevel;
                mon.mtrack[0].x=exact;
                mon.mtrack[1].x=x; mon.mtrack[1].y=y;
            }
            return true;
        },
        ...objectActions,
        reflect,
        hurtle(dx,dy,distance) { call('hurtle',dx,dy,distance,0); },
        teleport(x,y) {
            if (!arguments.length) {
                let destination;
                const {lx, ly, hx, hy, nlx, nly, nhx, nhy} = globals.svu.updest;
                env.selectTeleportSquare=(tx,ty)=>{destination=[tx,ty];return true;};
                try {
                    call('place_lregion', lx, ly, hx, hy, nlx, nly, nhx, nhy, layouts.sp_lev.LR_UPTELE, 0);
                } finally { delete env.selectTeleportSquare; }
                if(!destination) return false;
                call('teleds',...destination,0);
                return true;
            }
            if (!inMap(x,y)) throw TypeError('Invalid teleport destination');
            if (!env.canLandAt(x,y)) return false;
            call('teleds',x,y,0);
            return true;
        },
        unreflect,
        permuteRectangles:(...args)=>permuteRectangles(env,...args),
        rn2: limit => env.services.rn2(limit),
        displayRn2: limit => env.services.rn2_on_display_rng(limit),
        yn(question) {
            const prompt = env.services.literal(encodeNativeText(question));
            const choices = env.services.literal('yn');
            const answer = call('yn_function', prompt, choices, 'n'.charCodeAt(0), 0);
            return String.fromCharCode(answer);
        },
        pline(message) { call('pline',env.services.literal('%s'),env.services.literal(encodeNativeText(message))); },
        step: stepMonsterToward,
        shove: shoveMonsterTo,
        moveObject(id, x, y) {
            let obj = level.objlist;
            while (obj && obj.o_id !== id) obj = obj.nobj;
            if (!obj || !inMap(x, y)) return false;
            // Doors and every terrain after them in the enum are open ground; walls and rock are not.
            if (level.locations[x][y].typ < enumIndex('terrain', 'door')) return false;
            if (obj.otyp === layouts.mkobj.BOULDER) return false;
            const isBallOrChain = ['uball', 'uchain'].some(name =>
                env.memory.view.getBigUint64(env.requireGlobal(name), true) === BigInt(Number(obj)));
            if (isBallOrChain) return false;
            const fromX = obj.ox, fromY = obj.oy;
            call('obj_extract_self', Number(obj));
            call('place_object', Number(obj), x, y);
            if (obj.lamplit && (fromX !== x || fromY !== y)) globals.gv.vision_full_recalc = 1;
            call('newsym', fromX, fromY);
            call('newsym', x, y);
            return true;
        }
    };
    const monsterActions = {
        take, stow,
        name(mon,name) {
            if(typeof name!=='string' || !name) return false;
            call('christen_monst',Number(mon),env.services.literal(encodeNativeText(name)));
            call('newsym',mon.mx,mon.my);
            return true;
        },
        anger(mon) {
            if(mon.mtame || !mon.mpeaceful) return false;
            mon.mpeaceful=0;
            call('set_malign',Number(mon));
            return true;
        },
        flee(mon,turns) {
            if (!Number.isInteger(turns) || turns < 1 || turns > MAX_FLEE_TURNS) return false;
            call('monflee',Number(mon),turns,1,0);
            return true;
        },
        remove(mon,drop) {
            if(drop===true) call('relobj',Number(mon),1,0);
            call('mongone',Number(mon));
            return true;
        },
    };
    // Journal the module and ID. Resolve the live monster in the runtime
    // executing the action, including when Undo replays a callback.
    for (const name of monsterEffects) {
        ops['monster.' + name] = (owner,id,...args) => {
            const mon = ownedMonster(owner,id);
            return mon ? monsterActions[name](mon,...args) : false;
        };
    }
    return ops;
}

function callbackJournal(env, scope, ops, clearReflections) {
    const journals = scope.journals ??= [], suspended = scope.suspended ??= new WeakMap();
    const history = scope.history;
    function replayEffects(journal) {
        // Nested listeners record and replay their own effects.
        const index = journals.push(null) - 1;
        try {
            let result;
            for (const op of journal) {
                // State writes replace private JSON values. Keep mutable game
                // arguments separate from the saved journal, even on prompt retry.
                const args = op.name === 'stateWrite' ? op.args : structuredClone(op.args);
                try { result = ops[op.name](...args); }
                catch (error) {
                    if (!op.failed || env.isExtensionSuspension?.(error)) throw error;
                }
            }
            return result;
        } finally { journals.splice(index,1); }
    }
    const effect = name => (...args) => {
        const journal = journals.at(-1);
        if(!journal)throw Error('Extension action outside gameplay callback: '+name);
        const op = {name,args:structuredClone(args)};
        journal.hero = undefined;
        journal.ops.push(op);
        try {
            const out = (journal.opsForResume ?? ops)[name](...args);
            if (out && typeof out.then === 'function') journal.asyncOp = true;
            return out;
        }
        catch (error) {
            if (!env.isExtensionSuspension?.(error)) {
                op.failed = true;
                throw error;
            }
            // Keep the JS caller waiting while the adapter rewinds native state.
            journals.splice(journals.indexOf(journal),1);
            history?.pause();
            journal.effect = Promise.withResolvers();
            journal.boundary.reject(error);
            return journal.effect.promise;
        }
    };
    function recordStateWrite(id, key, value) {
        const journal = journals.at(-1);
        if (!journal) return;
        const last = journal.ops.at(-1);
        if (last?.name === 'stateWrite' && last.args[0] === id) last.args[1].push(key, value);
        else journal.ops.push({name:'stateWrite', args:[id, [key, value]]});
    }
    function dispatch(event, payload) {
        const store = env.extensions.installed;
        if (!store?.hasListeners(event)) {
            if (event === 'level_leave') clearReflections();
            return;
        }
        const result = env.runExtensionBoundary('event:'+event,entry=>{
            let journal = suspended.get(entry);
            if (journal) {
                // Builders already awaiting a prompt can finish through their original effect closure.
                journal.opsForResume = ops;
                const value = replayEffects(journal.ops);
                journal.boundary = Promise.withResolvers();
                journals.push(journal);
                history?.resume(entry);
                journal.effect.resolve(value);
            } else {
                // Native views are needed only for the first invocation, never for journal replay.
                if (typeof payload === 'function') payload = payload();
                journal = {ops:[], boundary:Promise.withResolvers()};
                if (entry) suspended.set(entry,journal);
                journals.push(journal);
                history?.begin(entry, payload);
                const finish = () => {
                    const idx = journals.indexOf(journal);
                    if (idx >= 0) journals.splice(idx, 1);
                    suspended.delete(entry);
                    history?.end(entry);
                };
                let dispatched;
                try { dispatched = store.dispatch(event, payload); }
                catch (error) {
                    finish();
                    journal.boundary.reject(error);
                    return journal.boundary.promise;
                }
                if (!(dispatched && typeof dispatched.then === 'function') && !journal.effect && !journal.asyncOp) {
                    finish();
                    return { sync: true, value: { ops: journal.ops, result: dispatched } };
                }
                Promise.resolve(dispatched).then(result => {
                    journal.boundary.resolve({ops:journal.ops,result});
                }, error => journal.boundary.reject(error)).finally(finish);
            }
            return journal.boundary.promise;
        },entry=>{
            replayEffects(entry.ops);
            return entry.result;
        });
        if (event === 'level_leave') clearReflections();
        return result;
    }
    return {effect, journals, dispatch, recordStateWrite};
}

function installNativeEvents(env, actors, dispatch) {
    const {installed, monsterKey, moduleObject, objectViewOf, monsterViewOf, floorId, currentBranch} = actors;
    const views = env.views;
    const liveMonster = ptr => views.record('struct monst',env.address(ptr));
    const objectViewAt = ptr => objectViewOf(views.record('struct obj',ptr));
    const monsterViewAt = ptr => monsterViewOf(liveMonster(ptr));
    env.extensionPickup = (ptr,count) => dispatch('pickup',()=>({...objectViewAt(ptr),quantity:Number(count)}));
    env.extensionChat = ptr => dispatch('chat',()=>monsterViewAt(ptr)) === true;
    env.extensionDoorMessage = (x,y,command,action,message) => dispatch('door_message',
        ()=>({x,y,level:floorId(currentBranch()),command,action,message}));
    env.extensionPickLock = (tool,box,x,y) => dispatch('pick_lock',
        ()=>({tool:tool?objectViewAt(tool):null,target:box?'box':'door',x,y,...box&&{object:objectViewAt(box)}}));
    const state = nativeStateFor(env);
    state.extensionMonsterTurn = (target,run,offMap) => {
        if (!installed()?.hasListeners('monster_action')) return run(target);
        const mon = liveMonster(target);
        if (!monsterKey(mon)) return run(target);
        if (dispatch('monster_action',{...monsterViewOf(mon),phase:'before'}) === false) return 0;
        if (mon.mhp <= 0 || offMap(target)) return 1;
        const result = run(target);
        if (mon.mhp > 0 && !offMap(target)) dispatch('monster_action',{...monsterViewOf(mon),phase:'after'});
        return result;
    };
    state.extensionAttackMonster = (target,kind,heroAttack=true) => {
        const mon = liveMonster(target);
        const view = () => ({...monsterViewOf(mon),kind});
        if (monsterKey(mon) && dispatch('attack_monster',view) === false) return false;
        if (heroAttack) return dispatch('hero_attack_monster',view);
    };
    env.extensionModuleAttack = (target,kind) => state.extensionAttackMonster(env.address(target),kind,false);
    state.extensionMonsterAttackHero = (target,slot) => {
        if (!installed()?.hasListeners('monster_attack_hero')) return;
        const mon=liveMonster(target);
        if (!monsterKey(mon)) return;
        const allowed=dispatch('monster_attack_hero',{...monsterViewOf(mon),slot});
        return mon.mhp<=0 ? 'dead' : allowed;
    };
    state.extensionMonsterKilled = (target,how) => dispatch('monster_killed',()=>({...monsterViewAt(target),how}));
    state.extensionMonsterLifesave = target => dispatch('monster_lifesave',()=>monsterViewAt(target));
    state.extensionObjectType = env.extensionObjectType = moduleObject;
    env.extensionBox = index => ['large box','chest'].includes(moduleObject(index)?.like);
    env.builderEntityView = (kind,ptr) => kind === 'object'
        ? objectViewAt(ptr) : monsterViewAt(ptr);
    env.extensionInvokable = index => !!moduleObject(index)?.invokable;
    env.extensionUseObject = (ptr, how) => {
        if (!installed()?.hasListeners('object_used') && !env.extensionTypes?.groups.object.length) return;
        const obj = views.record('struct obj', ptr), spec = moduleObject(obj.otyp);
        if (how === 'loot' && (obj.where === OBJ_FREE || obj.where === OBJ_DELETED)) return;
        if (how !== 'apply' && (!spec || (how === 'invoke' && !spec.invokable))) return;
        const result = dispatch('object_used', ()=>({...objectViewOf(obj), how}));
        if (result === true || result === 'used_up') return result;
        if (!spec) return;
        return how === 'apply' && ['large box','chest'].includes(spec.like) ? 'box' : false;
    };
    return state;
}

export function extensionGame(env, scope = {}) {
    const {globals, views, invoke:call} = env, level = globals.svl.level;
    const floorGrid = level.objects.address, pointerSize = env.ctypes.size('struct obj *');
    const actors = gameViews(env);
    const {objectViewOf, monsterViewOf, hero, ownedMonster, levelState} = actors;
    const mirrors = installReflections(env, levelState);
    const {findIn, prepareMonster, ...objects} = extensionObjectActions(env, globals, views, objectViewOf, monsterViewOf);
    const {floatingAt, isLit, getmap, canSee, ...mapActions} = extensionMap(env, levelState);
    const ops = nativeGameEffects(env, actors, mirrors, objects);
    const {effect, journals, dispatch, recordStateWrite} = callbackJournal(env, scope, ops, mirrors.clear);
    const builderApi = runtimeMapBuilderApi(effect('runtimeDes'),env);
    const passage = text => effect('passage')(passageLines(text));
    env.extensionWaterSupport=(x,y)=>floatingAt(x,y) && !!call('is_pool',x,y);
    const api = {
        // State writes leave the hero unchanged. Game effects invalidate the view before entering C.
        hero(oid) {
            const journal = journals.at(-1);
            if (oid != null || !journal || journal.opsForResume) return hero(oid, findIn);
            return copyHero(journal.hero ??= hero());
        },
        moves:()=>Number(globals.svm.moves),
        objects_at(x,y) {
            const head = inMap(x,y) && state.nativeArena.pointer(floorGrid + (MAP_ROWS*x+y)*pointerSize);
            if (!head) return [];
            const first = views.record('struct obj',head);
            if (!first.v.v_nexthere) return [objectViewOf(first)];
            // The API orders floor objects by placement, even when the pile order differs.
            const items = [];
            for (let o=level.objlist; o; o=o.nobj)
                if (o.ox===x && o.oy===y) items.push(objectViewOf(o));
            return items.reverse();
        },
        monsterAt(x, y) {
            const mon = inMap(x, y) && level.monsters[x][y];
            return mon && mon.mhp > 0 ? monsterViewOf(mon) : null;
        },
        monsters() {
            const living = linkedList(level.monlist, 'nmon').filter(mon => mon.mhp > 0);
            const perceived = living.filter(mon => call('canseemon', Number(mon)) || call('sensemon', Number(mon)));
            return perceived.map(monsterViewOf);
        },
        selection:{area:builderApi.area},
        des:{...builderApi.des, trap:effect('trap'), map_description:effect('map_description')},
        map:{ getmap, isLit, canSee, permuteRectangles:effect('permuteRectangles'),
            ...Object.fromEntries([...Object.keys(mapActions),'reflect','unreflect'].map(name=>[name,effect(name)])) },
        ...Object.fromEntries(['reflect','unreflect','permuteRectangles','rn2','displayRn2',
            'hurtle','teleport','yn','pline','step','shove','moveObject'].map(name=>[name,effect(name)]))
    };
    Object.assign(ops, mapActions);
    const state = installNativeEvents(env, actors, dispatch);
    function captureCommand() {
        const saved = env.captureReflections(), restore = actors.installed()?.captureCommand();
        // Scheduling copies the landing square. Arrival clears the whole request.
        const transfer = env.pendingExtensionTransfer;
        return () => {
            env.pendingExtensionTransfer = transfer;
            env.restoreReflections(saved);
            restore?.();
        };
    }
    function apiFor(owner) {
        const actions = {...api,
            monster:{
                transfer:effect('monsterTransfer').bind(null,owner),
                create:async (...args)=>effect('createMonster')(prepareMonster(owner,...args)),
                current(id) {
                    const mon = ownedMonster(owner, id);
                    return mon ? {...monsterViewOf(mon), hp: mon.mhp, max_hp: mon.mhpmax} : null;
                },
                inventory(id) {
                    const carried = ownedMonster(owner, id)?.minvent;
                    return linkedList(carried, 'nobj').map(objectViewOf);
                },
            },
            passage,
            consume:effect('consume'),
            createObject:effect('createObject'),
            setLock:effect('setLock').bind(null,owner),
            transfer:effect('transfer').bind(null,owner),
            sendObject:effect('sendObject').bind(null,owner),
            markPrize:id=>effect('markPrize')(owner,id)
        };
        for (const name of monsterEffects)
            actions.monster[name] = effect('monster.' + name).bind(null,owner);
        return actions;
    }
    return {apiFor, dispatch, captureCommand, recordStateWrite};
}
