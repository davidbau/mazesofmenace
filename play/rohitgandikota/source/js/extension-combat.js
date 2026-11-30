// phase2/extensions/API.md:1257-1311,1374-1385. Native attack admission.
import { game } from './gstate.js';
import { NUMMONS } from './monst_data.js';
import { monsndx } from './makemon.js';
import { monsterView } from './extension-queries.js';

export async function extension_attack_monster(mon, kind, hero = false) {
    const host = game.extensionHost;
    if (!host) return true;
    const owned = host.types.monsters[monsndx(mon.data) - NUMMONS];
    if (owned && host.hooks.has('attack_monster')
        && await host.dispatch('attack_monster', { ...monsterView(mon), kind }) === false)
        return false;
    if (hero && host.hooks.has('hero_attack_monster')
        && await host.dispatch('hero_attack_monster', { ...monsterView(mon), kind }) === false)
        return false;
    return true;
}

export async function extension_monster_attack_hero(mon, slot) {
    const host = game.extensionHost;
    if (!host?.hooks.has('monster_attack_hero')
        || !host.types.monsters[monsndx(mon.data) - NUMMONS]) return true;
    return await host.dispatch('monster_attack_hero', { ...monsterView(mon), slot }) !== false;
}
