// Assemble a portable record from the installed native owners at a command
// boundary. No previous record, input replay or gameplay producer is used.
import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };
import { game } from './gstate.js';
import { encodeLivesnap, decodeLivesnap, resolveLivesnapConfig, linkCapturedEntities } from './livesnap.js';
import { captureGameplayState, projectGameplayState } from './livesnap_gameplay.js';
import { captureHistoryState, installHistoryState } from './livesnap_history.js';
import { captureTutorialState, projectTutorialState } from './livesnap_tutorial.js';
import { capturePresentation, projectPresentation, installPresentationOptions, installPresentationWindow } from './livesnap_presentation.js';
import { capture_bubble_state, install_bubble_state } from './mkmaze.js';
import { levelWallSet } from './livesnap_glyph.js';
import { enabledModuleRecords } from './extensions.js';
import { requireNative as check, nativeTables, nativeText } from './livesnap_native.js';
import { installIdentityState } from './livesnap_identity.js';
import { restoreExtensionReflections } from './extension-host.js';
import { derive_vision } from './vision.js';

const ruleset = { name: 'NetHack', version: '5.0.0', variant: 'upstream' };
const moduleKey = 'ai.mazesofmenace.phase2.modules.v1';
const part = (partId, kind) => ({ partId, format: `nethack-livesnap-${kind}-1` });

function captureModules(tables) {
    const choices = (game.extensionChoices || []).filter(c => c.enabled);
    if (!choices.length) return {};
    const host = game.extensionHost;
    const types = (kind, values) => values.map(t => ({ key: t.key, like: tables.key(kind, t.like) }));
    return { [moduleKey]: {
        modules: host.registry.modules.map(({ id, namespace, version }) => ({ id, namespace, version })),
        objectTypes: types('object', host.types.objects),
        monsterTypes: types('monster', host.types.monsters),
        artifactTypes: host.types.artifacts.map(t => ({ key: t.key })),
        moduleState: Object.fromEntries([...host.states].map(([id, state]) => [id, state.snapshot()])),
    } };
}

export function captureSessionRecord(launch, inputSequence, generation) {
    return JSON.parse(encodeLivesnap(captureSessionState(launch, inputSequence, generation), { schema, registry }));
}

// Internal history retains native-width RNG words and detached semantic
// owners. JSON conversion and public document validation happen only on export.
export function captureSessionState(launch, inputSequence, generation, root = game) {
    const captured = captureGameplayState(root, registry, capture_bubble_state(), game.gmst?.invent || []);
    const global = { ...part('global', 'global'), schemaVersion: 1, ruleset,
        ...captured.global, history: captureHistoryState(registry),
        tutorial: captureTutorialState(game, captured.tables, captured.entities),
        extensions: captureModules(captured.tables) };
    const levels = new Map([...captured.levels].map(([id, level]) => [id, {
        ...part(id, 'level'), schemaVersion: 1, ruleset, ...level,
    }]));
    const requirements = [...new Set([Object.keys(global.extensions),
        ...[...levels.values()].map(level => Object.keys(level.extensions))].flat())].sort();
    const manifest = { format: 'nethack-livesnap-manifest-1', schemaVersion: 1,
        profile: 'continuous', ruleset, gameId: game.gameId, generation: String(generation),
        checkpoint: { kind: 'top-level-command-boundary', moves: global.time.moves,
            inputSequence: String(inputSequence), turnSequence: global.time.turnSequence },
        currentLevel: captured.current, global: part('global', 'global'),
        levels: [...levels].map(([id, level]) => ({ levelId: id, part: part(id, 'level'), roomOrder: level.roomOrder })),
        presentation: part('presentation', 'presentation'), requirements, extensions: {} };
    const config = { seed: launch.seed, datetime: launch.datetime,
        tzOffset: launch.tzOffset ?? 0, nethackrc: launch.nethackrc };
    for (const key of ['unix_username', 'configfile_path'])
        if (Object.hasOwn(launch, key)) config[key] = launch[key];
    const modules = enabledModuleRecords(game.extensionChoices || []);
    if (modules.length) config.jsModules = modules;
    const state = { config, settings: { historyEnabled: game.iflags.undo ?? true },
        manifest, global, levels,
        presentation: capturePresentation(game, captured.tables, levelWallSet(game, game.u.uz)) };
    return state;
}

export function readSessionRecord(input, config) {
    const state = decodeLivesnap(input, { schema, registry });
    const launch = resolveLivesnapConfig(state.config, config);
    // include/youprop.h:116-120. Missing historical random images cannot be
    // reconstructed under the Livesnap import's no-RNG contract.
    const props = state.global.hero.properties, resistance = props['hallucination resistance'];
    const hallucinating = BigInt(props.hallucination.intrinsic) !== 0n
        && BigInt(resistance.intrinsic) === 0n && BigInt(resistance.extrinsic) === 0n;
    check(state.presentation?.drawnGlyphs != null || !hallucinating,
        'presentation.drawnGlyphs', 'hallucinated restoration requires a saved glyph list');
    return { state, launch };
}

// The fresh host has loaded definitions and reset static tables, but has not
// parsed the RC or generated a game. Saved semantic owners supply those facts.
export function installSessionRecord(state) {
    // Internal history keeps only detached owner records. Build the derived
    // identity graph for this installation without adding it to saved history.
    if (!state.entities) {
        state = { ...state };
        state.entities = linkCapturedEntities(state, registry);
    }
    const player = state.global.player;
    const launch = { ...game, currentSeed: state.config.seed,
        preferred_pet: { 'little dog': 'd', kitten: 'c', pony: 'h' }[player.preferredPet] || '\0',
        dogname: nativeText(player.dogName), catname: nativeText(player.catName),
        horsename: nativeText(player.horseName), extensionTypes: game.extensionHost.types };
    const tables = nativeTables(registry, launch);
    const savedModules = state.global.extensions[moduleKey];
    if (savedModules) {
        const actual = captureModules(tables)[moduleKey];
        for (const [field, keys] of [['modules', ['id', 'namespace', 'version']],
            ['objectTypes', ['key', 'like']], ['monsterTypes', ['key', 'like']], ['artifactTypes', ['key']]]) {
            const rows = values => values.map(row => keys.map(key => row[key]));
            check(JSON.stringify(rows(savedModules[field])) === JSON.stringify(rows(actual[field])),
                `${moduleKey}.${field}`, 'loaded declarations differ from saved declarations');
        }
    }
    const rogue = state.global.dungeon.levelAnchors.rogueLevel === state.manifest.currentLevel;
    const presentation = projectPresentation(state.presentation, tables, rogue);
    const staged = projectGameplayState(state, registry, launch, presentation.symbols);
    const tutorial = projectTutorialState(state.global.tutorial, staged.root,
        staged.tables, staged.entities, presentation.symbols);
    const { flags, iflags, ...root } = staged.root;
    Object.assign(game.flags ||= {}, flags);
    Object.assign(game.iflags, iflags, { undo: state.settings.historyEnabled });
    Object.assign(game, root, tutorial);
    game.program_state = { in_moveloop: true };
    installIdentityState(game, staged.identity);
    install_bubble_state(staged.bubbles);
    for (const [id, owned] of game.extensionHost.states)
        owned.restore(savedModules.moduleState[id]);
    restoreExtensionReflections();
    installPresentationOptions(presentation);
    derive_vision();
    installHistoryState(state.global.history, registry);
    installPresentationWindow(presentation, staged.tables, { wallSet: levelWallSet(game, game.u.uz) });
}
