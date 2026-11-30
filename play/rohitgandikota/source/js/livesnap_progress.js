// FIELDS 11.2/11.3: quest, artifacts, species history and death attribution.
// Egg recognition shares the native mvitals owner with monster progress.
import { requireNative as check, nativeInteger, nativeText, wireText } from './livesnap_native.js';
import { G_GENOD, G_EXTINCT, MV_KNOWS_EGG } from './const.js';
import { MFLAGS } from './monst_data.js';
import { oracles } from './dat_updates.js';

const questFlags = { firstHomeReached: 'first_start', metLeader: 'met_leader', leaderAngry: 'pissed_off',
    questAssigned: 'got_quest', leaderKilled: 'killed_leader', firstLocateReached: 'first_locate',
    metIntermediary: 'met_intermed', finalQuestAssigned: 'got_final', metNemesis: 'met_nemesis',
    nemesisKilled: 'killed_nemesis', fightingNemesis: 'in_battle', cheatingDetected: 'cheater',
    touchedArtifact: 'touched_artifact', offeredArtifact: 'offered_artifact', receivedThanks: 'got_thanks',
    leaderDead: 'leader_is_dead' };
const questCounts = { readinessRejections: 'not_ready', goalVisits: 'made_goal' };
const questGenders = { leaderGender: 'quest_ldrgend', nemesisGender: 'quest_nemgend', deityGender: 'quest_godgend' };
const genders = ['male', 'female', 'neuter'];
const artifactFlags = { exists: 'exists', found: 'found', gift: 'gift', wish: 'wish', named: 'named',
    viaDip: 'viadip', levelDefined: 'lvldef', bones: 'bones', randomlyGenerated: 'rndm' };
const killerFormats = ['killed by an', 'killed by', 'no prefix'];
// src/rumors.c init_oracles(): immutable file order defines semantic identity.
// Current remaining order lives in oracle_loc and changes by swap removal.
const oracleLines = oracles.split('\n');
const oracleOffsets = oracleLines.slice(2, 2 + Number(oracleLines[1])).map(line => parseInt(line.slice(0, 5), 16));
const oracleKeys = oracleOffsets.map((_, i) => i ? `oracle ${i}` : 'scornful oracle');
const nativeFlags = (r, fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [field, +!!r[key]]));
const wireFlags = (n, fields) => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, !!n?.[field]]));

export function projectProgressState(state, tables) {
    const r = state.global.progress, q = r.quest, root = {
        quest_status: { ...nativeFlags(q, questFlags), leader_m_id: q.leader ? nativeInteger(q.leader.slice(8), 'quest.leader') : 0 },
        artiexist: [nativeFlags({}, artifactFlags)], artidisco: [], mvitals: [],
        castle_tune: nativeText(r.castleTune), killer: { format: 0, name: '', next: null },
        progress_extensions: structuredClone(r.extensions), oracle_loc: [], oracle_cnt: r.remainingOracles.length,
        oracle_flg: r.remainingOracles.length ? 1 : 0 };
    for (const [key, field] of Object.entries(questCounts)) root.quest_status[field] = q[key];
    for (const [key, field] of Object.entries(questGenders)) root[field] = genders.indexOf(q[key]);
    for (const type of tables.entries('artifact')) {
        check(r.artifacts[type.key], type.key, 'artifact progress is absent');
        root.artiexist[type.cIndex] = nativeFlags(r.artifacts[type.key], artifactFlags);
    }
    root.artidisco = r.artifactDiscoveryOrder.map(key => tables.index('artifact', key));
    for (const type of tables.entries('monster')) {
        const v = r.monsterVitality[type.key];
        check(v, type.key, 'species progress is absent');
        root.mvitals[type.cIndex] = { born: v.born, died: v.died, seen_close: +v.seenClose, photographed: +v.photographed,
            mvflags: (tables.mons[type.cIndex].geno & MFLAGS.G_NOCORPSE) | (v.genocided ? G_GENOD : 0)
                | (v.extinct ? G_EXTINCT : 0) | (state.global.knowledge.eggKnowledge[type.key] ? MV_KNOWS_EGG : 0) };
    }
    for (const key of r.remainingOracles) {
        const index = oracleKeys.indexOf(key);
        check(index >= 0, key, 'oracle is absent from the ruleset text');
        root.oracle_loc.push(oracleOffsets[index]);
    }
    if (r.immediateKiller) Object.assign(root.killer, { format: killerFormats.indexOf(r.immediateKiller.format),
        name: nativeText(r.immediateKiller.name) });
    let tail = root.killer;
    for (const k of r.delayedKillers) {
        tail.next = { id: tables.index('property', k.property), format: killerFormats.indexOf(k.format),
            name: nativeText(k.name), next: null };
        tail = tail.next;
    }
    return root;
}

export function captureProgressState(root, tables) {
    const q = root.quest_status || {}, progress = { quest: { ...wireFlags(q, questFlags),
        leader: q.leader_m_id ? `monster:${q.leader_m_id}` : null }, artifacts: {}, artifactDiscoveryOrder: [],
        monsterVitality: {}, remainingOracles: [], castleTune: wireText(root.castle_tune || '', 'castleTune'),
        immediateKiller: null, delayedKillers: [], extensions: structuredClone(root.progress_extensions || {}) };
    for (const [key, field] of Object.entries(questCounts)) progress.quest[key] = q[field] || 0;
    for (const [key, field] of Object.entries(questGenders)) progress.quest[key] = genders[root[field] || 0];
    for (const type of tables.entries('artifact')) progress.artifacts[type.key] = wireFlags(root.artiexist?.[type.cIndex], artifactFlags);
    progress.artifactDiscoveryOrder = (root.artidisco || []).filter(Boolean).map(index => tables.key('artifact', index));
    const eggKnowledge = {};
    for (const type of tables.entries('monster')) {
        const v = root.mvitals?.[type.cIndex] || {}, flags = v.mvflags || 0;
        progress.monsterVitality[type.key] = { born: v.born || 0, died: v.died || 0, genocided: !!(flags & G_GENOD),
            extinct: !!(flags & G_EXTINCT), seenClose: !!v.seen_close, photographed: !!v.photographed };
        if (flags & MV_KNOWS_EGG) eggKnowledge[type.key] = true;
    }
    if (root.oracle_flg > 0) for (const offset of root.oracle_loc.slice(0, root.oracle_cnt)) {
        const index = oracleOffsets.indexOf(offset);
        check(index >= 0, 'remainingOracles', 'native oracle offset has no ruleset identity');
        progress.remainingOracles.push(oracleKeys[index]);
    }
    const killer = k => {
        check(killerFormats[k.format], 'killer', 'unknown native killer format');
        return { format: killerFormats[k.format], name: wireText(k.name, 'killer.name') };
    };
    if (root.killer?.name) progress.immediateKiller = killer(root.killer);
    for (let k = root.killer?.next; k; k = k.next)
        progress.delayedKillers.push({ property: tables.key('property', k.id), ...killer(k) });
    return { progress, eggKnowledge };
}
