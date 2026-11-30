// phase2/extensions/API.md:469-510,1624-1651,1771.
import { game } from './gstate.js';
import { Blind, Hallucination } from './youprop.js';
import { A_DEX, A_CHA, MALE, In_endgame, Is_sanctum } from './const.js';
import { ACURR } from './attrib.js';
import { Is_special, In_sokoban, In_W_tower } from './dungeon.js';
import { pmname } from './do_name.js';
import { monsndx } from './makemon.js';
import { m_at } from './mon.js';
import { canspotmon } from './display.js';
import { DEADMONSTER } from './monst.js';
import { NUMMONS } from './monst_data.js';
import { objectView } from './extension-objects.js';

export function currentExtensionLevel() {
    const name = Is_special(game.u.uz)?.proto;
    for (const branch of game.extensionHost?.registry.definitions ?? []) {
        const level = branch.definition.levels.find(level => level.id === name);
        if (level) return { owner: branch.owner, definition: branch.definition, level };
    }
    return null;
}

// API.md:919-939. The module state remains the sole persistent owner.
export function extension_water_support_at(x, y) {
    const current = currentExtensionLevel();
    if (!current?.level.floatState) return false;
    const point = game.extensionHost.states.get(current.owner).api.get(current.level.floatState);
    return Array.isArray(point) && point.length === 2
        && Number.isInteger(point[0]) && Number.isInteger(point[1])
        && point[0] >= 1 && point[0] <= 79 && point[1] >= 0 && point[1] <= 20
        && point[0] === x && point[1] === y;
}

export function hero(oid) {
    const u = game.u, level = currentExtensionLevel()?.level.id ?? null;
    const result = { x: u.ux, y: u.uy, blind: !!Blind(), hallucinating: !!Hallucination(),
        dex: ACURR(A_DEX), cha: ACURR(A_CHA), female: !!game.flags.female,
        role: game.urole.name.m, inventory: game.invent.map(obj => objectView(obj, true)),
        amulet: !!u.uhave.amulet, dungeon: game.dungeons[u.uz.dnum].dname,
        level, place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
        zone: In_endgame(u.uz) ? 'endgame' : Is_sanctum(u.uz) ? 'sanctum'
            : In_W_tower(u.ux, u.uy, u.uz) ? 'wizard_tower'
                : In_sokoban(u.uz) && !level ? 'sokoban' : null };
    if (oid !== undefined && oid !== null) {
        const contains = list => list.some(obj => obj.o_id === oid
            || (obj.cobj && contains(obj.cobj)));
        result.carries = Number.isSafeInteger(oid) && oid > 0 && contains(game.invent);
    }
    return result;
}

export function monsterView(mon) {
    if (!mon || DEADMONSTER(mon)) return null;
    const name = pmname(mon.data, MALE);
    const type = game.extensionHost?.types.monsters[monsndx(mon.data) - NUMMONS];
    return { mid: mon.m_id, name, type: type?.id ?? name,
        called: mon.mgivenname || null, x: mon.mx, y: mon.my,
        peaceful: !!mon.mpeaceful, tame: !!mon.mtame };
}

export function monsterAt(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)
        || x < 1 || x > 79 || y < 0 || y > 20) return null;
    return monsterView(m_at(x, y));
}

export function monsters() {
    return game.level.monsters.filter(mon => !DEADMONSTER(mon) && canspotmon(mon))
        .map(monsterView);
}
