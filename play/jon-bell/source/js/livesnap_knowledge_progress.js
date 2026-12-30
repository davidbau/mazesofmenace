import * as C from './livesnap_codecs.js';
import './livesnap_monsters.js';
import './isaac64.js';
import { game, types } from './runtime.js';
import { oracle_keys } from './rumors.js';
import { OC_DESCR } from './oc_descr_data.js';
import * as OC from './nhlobj.js';
import { overview } from './livesnap_dungeon.js';
import * as Objects from './o_init.js';

const { values, fromEntries } = Object;

export function exportKnowledgeState(ctx) {
    return {
        // o_init.c disco[]: discoveries grouped by class, in discovery order within a class
        objectDiscoveries: discoveryOrder(game._disco),
        objectTypeKnowledge: fromEntries([
            ...C.enums.object.map(({ key, cIndex }) => [key, objectTypeKnowledge.enc(cIndex)]),
            ...values(types.objects).map(modObj => {
                const key = C.moduleKey(modObj);
                return [key, { ...objectTypeKnowledge.enc(key), encountered: true, nameKnown: true }];
            }),
        ]),
        levelOverview: overview(ctx),
        eggKnowledge: eggKnowledge(game.mvitals),
    };
}

// Object classes are nonnegative integer indices, so values() visits
// them in numeric order even when a higher class was discovered first.
export const discoveryOrder = disco => values(disco ?? {}).flatMap(list => list.filter(Boolean).map(C.objectKey.enc));
export function discoveries(discovered) {
    const disco = {};
    for (const otyp of discovered.map(C.objectKey.dec)) (disco[OC.MKOBJ_OC_CLASS[otyp]] ??= []).push(otyp);
    return disco;
}

/** The prices quoted for a type so far (shk.js record_price_quote); never quoted is C's reversed pair, written null. */
const REVERSED_PRICE_SENTINEL = { oc_sell_minseen: Infinity, oc_sell_maxseen: 0, oc_buy_minseen: Infinity, oc_buy_maxseen: 0 };
const PRICE_BOUNDS = [
    ['sellPriceMinimumSeen', 'oc_sell_minseen', 'sell'], ['sellPriceMaximumSeen', 'oc_sell_maxseen', 'sell'],
    ['buyPriceMinimumSeen', 'oc_buy_minseen', 'buy'], ['buyPriceMaximumSeen', 'oc_buy_maxseen', 'buy'],
];
const objectTypeKnowledge = {
    wireDefaults: {
        nameKnown: false, encountered: false, userName: null,
        sellPriceMinimumSeen: null, sellPriceMaximumSeen: null,
        buyPriceMinimumSeen: null, buyPriceMaximumSeen: null,
    },
    enc(cIndex) {
        const seen = game._oc_price_seen?.[cIndex];
        const quoted = { sell: seen?.oc_sell_minseen <= seen?.oc_sell_maxseen, buy: seen?.oc_buy_minseen <= seen?.oc_buy_maxseen };
        return {
            nameKnown: !!game._oc_name_known?.[cIndex],
            encountered: !!game._oc_encountered?.[cIndex],
            userName: C.optionalText.enc(game._oc_uname?.[cIndex]),
            ...C.mapEntries(PRICE_BOUNDS, ([field, native, side]) => [field, quoted[side] ? String(seen[native]) : null]),
        };
    },
    dec(wire, cIndex) {
        game._oc_name_known[cIndex] = Number(wire.nameKnown);
        game._oc_encountered[cIndex] = Number(wire.encountered);
        const uname = C.optionalText.dec(wire.userName);
        if (uname != null) game._oc_uname[cIndex] = uname;
        for (const [field, native] of PRICE_BOUNDS)
            if (wire[field] !== null) (game._oc_price_seen[cIndex] ??= { ...REVERSED_PRICE_SENTINEL })[native] = BigInt(wire[field]);
    },
};

const MV_KNOWS_EGG = 8;
export const eggKnowledge = vitals => C.mapEntries(
    C.monsterKey.all().filter(([, mndx]) => vitals?.[mndx]?.mvflags & MV_KNOWS_EGG),
    ([key]) => [key, true],
);

export function importKnowledge(ctx) {
    const { knowledge, progress, staticOverlays } = ctx.global;
    game._oc_name_known = {};
    game._oc_encountered = {};
    game._oc_uname = {};
    game._oc_price_seen = {};
    for (const { key, cIndex = key } of [...C.enums.object, ...values(types.objects).map(t => ({ key: C.moduleKey(t) }))]) {
        if (knowledge.objectTypeKnowledge[key]) objectTypeKnowledge.dec(knowledge.objectTypeKnowledge[key], cIndex);
    }
    restoreObjectDefinitionsAndAppearances(staticOverlays);
    game._disco = discoveries(knowledge.objectDiscoveries);
    C.decode(PROGRESS, game, progress, ctx);
}

// ── 11.3 ProgressState ─────────────────────────────────────────────────────
// Export every native and module key in registry order. Native progress
// tables keep only nonzero rows. Egg knowledge can create a row on its
// own, even when the tutorial or current game has no other species data.
const progressTable = (types, fields) => ({
    enc: (table, ctx) => C.mapEntries(types.all(), ([key, i]) => [key, C.encode(fields, table?.[i] ?? {}, ctx)]),
    dec: (rows, ctx, eggs) => {
        const table = {};
        for (const [key, i] of types.all()) {
            const row = rows[key] ? C.decode(fields, {}, rows[key], ctx) : {};
            if (eggs?.[key]) row.mvflags |= MV_KNOWS_EGG;
            if (values(row).some(Boolean)) table[i] = row;
        }
        return table;
    },
});
const QUEST = C.fieldsOf(C.bool, {
    firstHomeReached: "first_start", metLeader: "met_leader",
    leaderAngry: "pissed_off", questAssigned: "got_quest",
    leaderKilled: "killed_leader", firstLocateReached: "first_locate",
    metIntermediary: "met_intermed", finalQuestAssigned: "got_final",
    metNemesis: "met_nemesis", nemesisKilled: "killed_nemesis",
    fightingNemesis: "in_battle", cheatingDetected: "cheater",
    touchedArtifact: "touched_artifact", offeredArtifact: "offered_artifact",
    receivedThanks: "got_thanks", leaderDead: "leader_is_dead",
    readinessRejections: ["not_ready", C.int], goalVisits: ["made_goal", C.int],
    leaderGender: ["ldrgend", C.vocabulary.gender],
    nemesisGender: ["nemgend", C.vocabulary.gender],
    deityGender: ["godgend", C.vocabulary.gender],
    leader: ["leader_m_id", C.idOrNull("monster"), null],
});
const ARTIFACT = C.fieldsOf(C.flag, {
    exists: true, found: true, gift: true, wish: true, named: true,
    viaDip: "viadip", levelDefined: "lvldef",
    bones: true, randomlyGenerated: "rndm",
});
const G_EXTINCT = 1, G_GENOD = 2, G_NOCORPSE = 16;
const MONSTER_VITALITY = C.fields({
    born: C.int, died: C.int,
    genocided: ["mvflags", { ...C.maskBit(G_GENOD),
        dec: (wire, ctx, row, mask) => mask | (wire ? G_GENOD | G_NOCORPSE : 0),
    }, false],
    extinct: ["mvflags", C.maskBit(G_EXTINCT), false],
    seenClose: ["seen_close", C.flag], photographed: C.flag,
});
const KILLED_BY_AN = 0, KILLED_BY = 1, NO_KILLER_PREFIX = 2;
const KILLER_FORMAT = C.choicePairs([["killed by an", KILLED_BY_AN], ["killed by", KILLED_BY], ["no prefix", NO_KILLER_PREFIX]]);
const KILLER = C.fields({
    format: KILLER_FORMAT,
    name: C.nativeText,
});
const delayedKillers = C.linked(C.record([['property', 'id', C.vocabulary.property], ...KILLER]));
const artifacts = progressTable(C.artifactKey, ARTIFACT);
export const vitality = progressTable(C.monsterKey, MONSTER_VITALITY);
const PROGRESS = C.fields({
    quest: ['quest_status', C.record(QUEST)],
    artifacts: ['_artiexist', artifacts],
    artifactDiscoveryOrder: ['artidisco', {
        enc: list => (list ?? []).filter(Boolean).map(C.artifactKey.enc),
        dec: wire => wire.map(C.artifactKey.dec),
    }],
    monsterVitality: ['mvitals', {
        enc: vitality.enc,
        dec: (w, ctx) => vitality.dec(w ?? {}, ctx, ctx.global.knowledge.eggKnowledge),
    }],
    remainingOracles: ['', C.moduleVariable(oracle_keys, C.same)],
    castleTune: ['_tune', C.text],
    immediateKiller: ['svk.killer', {
        enc: (k, ctx) => k?.name ? C.encode(KILLER, k, ctx) : null,
        dec: (w, ctx) => ({ id: 0, format: 0, name: '', ...w && C.decode(KILLER, {}, w, ctx), next: null }),
    }],
    delayedKillers: ['svk.killer.next', delayedKillers],
});
export function exportProgress(ctx) {
    return C.encode(PROGRESS, game, ctx);
}

/** 11.4: the shuffled appearances, materials and probabilities of the object table. */
function restoreObjectDefinitionsAndAppearances({ objectDefinitions, appearanceDefinitions }) {
    game._objDirections = {};
    for (const { key, cIndex } of [...C.enums.object, ...C.enums.objectAppearance]) {
        const slot = objectDefinitions[key] ?? appearanceDefinitions[key];
        const shown = slot.descriptionSource ? C.objectSlot.dec(slot.descriptionSource) : cIndex;
        materials[cIndex] = game._objMaterials[cIndex] = materialKey.dec(slot.material);
        probabilities[cIndex] = slot.generationProbability ?? 0;
        game._objDescrIdx[cIndex] = shown;
        game._objDescriptions[cIndex] = slot.unidentifiedDescription;
        game._objColors[cIndex] = colorKey.dec(slot.color);
        game._objTough[cIndex] = slot.tough;
        if (slot.directionBehavior !== undefined) {
            const direction = objectDirection.dec(slot.directionBehavior, ZAP_CLASSES.includes(C.objectType(cIndex).class), OC.OC_DIR[cIndex]);
            if (direction >= 0 && direction !== OC.OC_DIR[cIndex]) game._objDirections[cIndex] = direction;
        }
    }
    classTotals.fill(0);
    probabilities.forEach((prob, otyp) => { classTotals[OC.MKOBJ_OC_CLASS[otyp]] += prob; });
    const wandDirection = objectDefinitions['wand of nothing'].directionBehavior;
    if (wandDirection !== 'none') Objects.setWandDirection(objectDirection.dec(wandDirection, true));
}

// ── 11.4 StaticOverlays ────────────────────────────────────────────────────
const fruits = C.linked(C.record([
    ['id', 'fid', C.prefixed('fruit')], ['name', 'fname', C.nativeText],
]), 'nextf');
export function restoreFruits(overlays) {
    game.ffruit = fruits.dec(overlays.fruits);
}

const DIRECTIONS = C.vocabulary.directionBehavior.keys;
const ZAP_DIRECTIONS = DIRECTIONS.slice(1, 5);
const STRIKE_OFFSET = 4;
/** oc_dir is a zap direction for wands/spellbooks, otherwise a strike mask. */
const objectDirection = {
    enc: (dir, zaps) => {
        if (zaps) return ZAP_DIRECTIONS[dir];
        return dir ? DIRECTIONS[dir + STRIKE_OFFSET] : 'none';
    },
    dec: (wire, zaps, fallback) => {
        if (zaps) return wire === 'none' ? fallback : ZAP_DIRECTIONS.indexOf(wire);
        return Math.max(0, DIRECTIONS.indexOf(wire) - STRIKE_OFFSET);
    },
};

// o_init keeps these three tables live across shuffles and restores.
// Read the wand direction separately, since that scalar changes on each reset.
const { materials, probabilities, classTotals } = Objects.object_runtime_save_snapshot();
const colorKey = C.vocabulary.color, materialKey = C.vocabulary.material;
const WAN_NOTHING = 416, ZAP_CLASSES = ['wand', 'spellbook'];
/** The mutable part of one object-table slot (o_init.c shuffles and gem probabilities). */
function objectDefinition({ cIndex, class: oclass }) {
    const shown = game._objDescrIdx?.[cIndex] ?? cIndex;
    return {
        unidentifiedDescription: Object.hasOwn(game._objDescriptions ?? {}, cIndex) ? game._objDescriptions[cIndex] : OC_DESCR[shown] ?? null,
        color: colorKey.enc(game._objColors?.[cIndex] ?? OC.MKOBJ_OC_COLOR[cIndex]),
        material: materialKey.enc(materials[cIndex]),
        tough: Objects.object_tough(cIndex), generationProbability: probabilities[cIndex],
        directionBehavior: objectDirection.enc(
            game._objDirections?.[cIndex]
                ?? (cIndex === WAN_NOTHING && Objects.isWanNothingNodir() ? 1 : OC.OC_DIR[cIndex]),
            ZAP_CLASSES.includes(oclass),
        ),
        descriptionSource: shown === cIndex ? null : C.objectSlot.enc(shown),
    };
}
export function exportStaticOverlays() {
    return {
        fruits: fruits.enc(game.ffruit),
        objectDefinitions: fromEntries([
            ...C.enums.object.map(e => [e.key, objectDefinition(e)]),
            // 4.1.1: a module type is its `like` type's slot with its own material, never generated
            ...values(types.objects).map(type => {
                const like = C.objectType(type.like);
                return [C.moduleKey(type), {
                    ...objectDefinition(like), unidentifiedDescription: null, descriptionSource: null, generationProbability: 0,
                    ...like.class === 'wand' && { directionBehavior: 'non-directional' },
                    ...type.material !== undefined && { material: materialKey.enc(type.material) },
                }];
            }),
        ]),
        appearanceDefinitions: C.mapEntries(C.enums.objectAppearance, e => {
            const { generationProbability, directionBehavior, ...overlay } = objectDefinition(e);
            return [e.key, overlay];
        }),
    };
}
