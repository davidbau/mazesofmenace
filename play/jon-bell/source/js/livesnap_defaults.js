// Canonical wire defaults and property order are part of the portable format.
// Codecs emit wire order. Composite records retain an explicit order here;
// Other entries declare defaults and nested records to visit. A nonempty
// object describes nested fields; an empty object or array is a literal default.
// Nested records are normalized before comparing with a whole-record default.
import { HISTORY } from './livesnap_history.js';
import * as F from './livesnap_fields.js';
import { registry } from './livesnap_codecs.js';
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

const keep = value => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, keep(member)]));
};
const nested = name => (value, restore) => value == null ? value : normalizers[name](value, restore);
const asNormalizer = rules => typeof rules === 'function' ? rules : record(rules);
const listOf = rules => {
    const normalize = asNormalizer(rules);
    return (value, restore) => value == null ? value : value.map(member => normalize(member, restore));
};
const dictionaryOf = rules => {
    const normalize = asNormalizer(rules);
    return (value, restore) => Object.fromEntries(Object.entries(value).map(([key, member]) => [key, normalize(member, restore)]));
};
const defaulted = (rules, initial) => {
    const normalize = asNormalizer(rules);
    return Object.assign((value, restore) => normalize(value, restore), { defaultJSON: JSON.stringify(initial) });
};

const defaultsFor = (value, fields) => Object.fromEntries((typeof fields === 'string' ? fields.split(' ') : fields).map(field => [field, value]));

function record(fields, ordered = false) {
    const nestedRecord = rule => rule && typeof rule === 'object' && !Array.isArray(rule) && Object.keys(rule).length;
    const rows = Object.entries(fields).map(([key, rule]) => [key, nestedRecord(rule) ? record(rule) : rule])
        .map(([key, rule]) => [key,
        typeof rule === 'function' ? rule : keep,
        typeof rule === 'function' ? rule.defaultJSON : JSON.stringify(rule)]);
    const byName = new Map(rows.map(row => [row[0], row]));
    const normalize = (value, restore) => {
        if (value === null || typeof value !== 'object') return value;
        const record = {};
        for (const key of ordered ? [...Object.keys(fields).filter(key => key in value),
            ...Object.keys(value).filter(key => !Object.hasOwn(fields, key))] : Object.keys(value)) {
            const [, normalize = keep, defaultJSON] = byName.get(key) ?? [];
            const member = normalize(value[key], restore);
            if (!restore && defaultJSON !== undefined && JSON.stringify(member) === defaultJSON) continue;
            record[key] = member;
        }
        if (restore) for (const [key, , defaultJSON] of rows)
        if (!(key in value) && defaultJSON !== undefined) record[key] = JSON.parse(defaultJSON);
        return record;
    };
    return Object.assign(normalize, { fields });
}

const moduleTemplates = new Map();
const templateKey = key => moduleTemplates.get(key) ?? key;
export function bundleDefaults(bundle, mode) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
    return normalizers.bundle(bundle, mode === 'restore');
}

// Wire defaults live beside their field codec. Composite codecs expose their
// table or item codec so nested defaults use that same declaration.
function codecRule(codec) {
    if (codec.wireDefaults) return (value, restore) => {
        if (value == null) return value;
        const rules = typeof codec.wireDefaults === 'function'
            ? codec.wireDefaults(value, templateKey) : codec.wireDefaults;
        return record(rules)(value, restore);
    };
    if (codec.table) {
        const rules = tableRules(codec.table);
        return Object.keys(rules).length ? record(rules) : keep;
    }
    if (codec.item) {
        const normalize = codecRule(codec.item);
        return normalize === keep ? keep : listOf(normalize);
    }
    return keep;
}
function tableRules(table, overrides = {}) {
    const rules = {};
    for (const [key, , codec, initial = codec.wireDefault] of table) {
        const base = codecRule(codec), rule = overrides[key];
        const override = rule && typeof rule === 'object' && Object.keys(rule).length ? record(rule) : rule;
        const normalize = base.fields && override?.fields
            ? record({ ...base.fields, ...override.fields }) : override ?? base;
        if (normalize !== keep || initial !== undefined)
            rules[key] = initial === undefined ? normalize : defaulted(normalize, initial);
    }
    return { ...rules, ...Object.fromEntries(Object.entries(overrides).filter(([key]) => !(key in rules))) };
}

const objectFields = tableRules(F.OBJECT);

export const COLUMN_DEFAULTS = {
    "mapColumns": {
        terrain: "stone",
        ...defaultsFor(null, "orientation wallMode"),
        ...defaultsFor(false, "wallNonDiggable wallNonPassable doorTrapped sinkLootedPudding sinkLootedDishwasher sinkLootedRing treeLooted treeSwarmReleased throneLooted fountainLooted fountainWarned fountainBlessed graveEmpty graveDisturbed altarShrine altarSanctum digDownAllowed arborealSecretDoor lit wasLit roomEdge"),
        terrainTransitionResidue: 0,
        ...defaultsFor(null, "doorState drawbridgeDirection drawbridgeSubstrate ladderDirection iceOrigin altarAlignment"),
        seenDirections: 0,
        ...defaultsFor(null, "roomMembershipSearch room"),
    },
    "cellMemoryColumns": {
        "rememberedGlyph": {
            "kind": "unexplored"
        },
        "background": "unexplored",
        "object": null,
        "objectColor": null,
        "trap": null,
        "invisibleMonster": false,
        "lastSeenTerrain": "stone"
    }
};

// Presentation defaults are declared alongside each option's codec.
const defaultedOptions = table => {
    const defaults = Object.fromEntries(table.map(([key, , , initial]) => [key, initial]));
    return defaulted(defaults, defaults);
};

const definitions = {
    ruleset: {
        tableDigests: {},
    },
    partReference: {
        contentEncoding: "identity",
    },
    manifest: {
        ruleset: nested("ruleset"),

        global: nested("partReference"),
        levels: listOf({
            part: nested("partReference"),
            summary: {
                upConnections: [],
                downConnections: [],
            },
        }),
        requirements: [],
        extensions: {},

        presentation: nested("partReference"),
    },

    hero: tableRules(F.HERO, { achievements: listOf({ gender: null }), extensions: {} }),

    lightSource: {
        target: null,
        extensions: {},
        heroAttached: false,
    },
    mapColumns: record(defaultsFor(keep, Object.keys(COLUMN_DEFAULTS.mapColumns)), true),
    cellMemoryColumns: record({ ...defaultsFor(keep, Object.keys(COLUMN_DEFAULTS.cellMemoryColumns)), rememberedGlyph: listOf(nested("rememberedGlyph")) }, true),
    room: tableRules(F.ROOM),
    cemeteryEntry: {
        known: false,
    },
    levelDocument: {
        ruleset: nested("ruleset"),
        regionAllocationCapacity: null,
        flags: tableRules(F.LEVEL_FLAGS),
        arrival: {
            upDestination: null,
            downDestination: null,
        },
        map: {
            columns: nested("mapColumns"),
            memory: nested("cellMemoryColumns"),
        },
        doors: [],
        rooms: defaulted(dictionaryOf(nested("room")), {}),
        roomOrder: [],
        entities: {
            monsters: defaulted(dictionaryOf(nested("monster")), {}),
            objects: defaulted(dictionaryOf(nested("object")), {}),
            traps: defaulted(dictionaryOf(nested("trapRecord")), {}),
            engravings: defaulted(dictionaryOf(tableRules(F.ENGRAVING, {
                extensions: {},
            })), {}),
            stairs: defaulted(dictionaryOf({
                ...defaultsFor(false, "up ladder traversedByHero"),
                extensions: {},
            }), {}),
            regions: defaulted(dictionaryOf({
                ...defaultsFor(null, "enterMessage leaveMessage expirationMove"),
                heroInside: false,
                blamedOnHero: false,
                monstersInside: [],
                monsterRosterCapacity: null,
                visible: false,
                extensions: {},
            }), {}),
            lightSources: defaulted(dictionaryOf(nested("lightSource")), {}),
            worms: {},
            cemetery: defaulted(listOf(nested("cemeteryEntry")), []),
            shopDamage: defaulted(listOf({
                originalTerrain: codecRule(F.savedTerrain("typ")),
            }), []),
        },
        ordering: {
            ...defaultsFor([], "monsters floorObjects buriedObjects"),
            piles: defaulted(listOf({
                objects: [],
            }), []),
            ...defaultsFor([], "traps engravings stairs regions lightSources worms"),
        },
        exclusions: [],
        waterLevel: defaulted({
            bubbles: dictionaryOf({
                extensions: {},
            }),
            order: [],
            heroSteeringBubble: null,
        }, null),
        extensions: {},
    },
    monsterVitality: tableRules(F.MONSTER_VITALITY),
    messageEntry: {
        move: null,
    },
    historyState: {
        messages: defaulted(listOf(nested("messageEntry")), []),
        pendingMessage: defaulted(nested("messageEntry"), null),
        messageRecallOffset: 0, oldestAtNextWrite: false,
        ...tableRules(HISTORY),
    },
    globalDocument: record({
        format: keep,
        schemaVersion: keep,
        ruleset: nested("ruleset"),
        ...defaultsFor(keep, "partId identity time"),
        rng: {
            boundaryReseeding: {
                levels: [],
                keyed: {
                    ...defaultsFor([], "labels counts monsters"),
                },
            },
        },
        player: {
            preferredPet: null,
        },
        gameplayFlags: tableRules(F.GAMEPLAY_FLAGS, {
            commandAutocompletions: listOf({
                enabled: false,
            }),
        }),
        hero: nested("hero"),
        dungeon: {
            dungeons: dictionaryOf(tableRules(F.DUNGEON, {
                themedRoomsAlignmentOrder: null,
            })),
            branches: defaulted(dictionaryOf(tableRules(F.BRANCH)), {}),
            branchOrder: [],
            specialLevels: defaulted(dictionaryOf(tableRules(F.SPECIAL_LEVEL)), {}),
            specialLevelOrder: [],
            generatedLevels: defaulted(dictionaryOf({
                visited: false,
                partExists: false,
                annotation: null,
            }), {}),
            levelAnchors: tableRules(F.LEVEL_ANCHORS),
            invocationPosition: null,
        },
        knowledge: {
            objectDiscoveries: [],
            objectTypeKnowledge: dictionaryOf(tableRules(F.OBJECT_KNOWLEDGE)),
            levelOverview: defaulted(dictionaryOf(tableRules(F.LEVEL_MEMORY, {
                rooms: listOf({
                    room: null,
                    seen: false,
                    untended: false,
                }),
                finalRestingPlaces: listOf(nested("cemeteryEntry")),
            })), {}),
            extensions: {},
        },
        progress: {
            quest: tableRules(F.QUEST),
            artifacts: dictionaryOf(tableRules(F.ARTIFACT)),
            artifactDiscoveryOrder: [],
            monsterVitality: dictionaryOf(nested("monsterVitality")),
            remainingOracles: [],
            immediateKiller: null,
            delayedKillers: [],
            extensions: {},
        },
        entities: {
            monsters: defaulted(dictionaryOf(nested("monster")), {}),
            objects: defaulted(dictionaryOf(nested("object")), {}),
            timers: defaulted(dictionaryOf({
                extensions: {},
            }), {}),
            lightSources: defaulted(dictionaryOf(nested("lightSource")), {}),
        },
        ordering: {
            ...defaultsFor([], "migratingMonsters migratingObjects billObjects followersInTransit lightSources"),
        },
        scheduler: {
            timerQueue: [],
            extensions: {},
        },
        commandContext: tableRules(F.COMMAND_CONTEXT, {
            lockAttempt: {
                magicKey: false,
                box: null,
                door: null,
                target: defaulted(keep, null),
            },
    }),
        history: nested("historyState"),
        staticOverlays: {
            fruits: [],
            objectDefinitions: dictionaryOf({
                unidentifiedDescription: null,
                tough: false,
                descriptionSource: null,
            }),
            appearanceDefinitions: defaulted(dictionaryOf({
                unidentifiedDescription: null,
                tough: false,
                descriptionSource: null,
            }), {}),
            extensions: {},
        },
        scriptState: {
            data: {
                callbacks: {
                    ...defaultsFor([], "commandBefore levelEnter levelLeave endTurn"),
                },
                tutorialTransitionAvailable: true,
                questTextLoaded: false,
            },
        },
        tutorial: defaulted({
            hungerWarningCompleted: false,
            suspension: defaulted({
                hero: nested("hero"),
                objectDiscoveries: [],
                monsterVitality: defaulted(dictionaryOf(nested("monsterVitality")), {}),
                eggKnowledge: {},
            }, null),
        }, {"hungerWarningCompleted":false,"suspension":null}),
        extensions: {
            "ai.mazesofmenace.phase2.modules.v1": {
                modules: [],
                moduleState: {},
                ...defaultsFor([], "objectTypes monsterTypes artifactTypes"),
            },
        },
    }, true),
    presentationDocument: {
        messageWindow: {
            currentMessages: [],
            requiresAcknowledgement: false,
            stagedMessages: [],
        },
        mapWindow: defaultedOptions(F.MAP_WINDOW),
        displayOptions: defaultedOptions(F.DISPLAY_OPTIONS),
        drawnGlyphs: defaulted(listOf({
            glyph: nested("rememberedGlyph"),
        }), null),
        statusTimeShown: null,
        extensions: {},
    },
    bundle: {
        manifest: nested("manifest"),
        parts: dictionaryOf(nested("bundlePart")),
    },

    rememberedGlyph: codecRule(F.glyph),
    monster: tableRules(F.MONSTER, { extensions: {} }),

    trapRecord: tableRules(F.TRAP, { extensions: {} }),
    object(value, restore) {
        const type = registry.enums.object.find(entry => entry.key === templateKey(value.type));
        return objectByStateKind[type?.stateKind ?? 'none'](value, restore);
    },

    bundlePart(value, restore) {
        switch (value.format) {
            case 'nethack-livesnap-level-1': return normalizers.levelDocument(value, restore);
            case 'nethack-livesnap-presentation-1': return normalizers.presentationDocument(value, restore);
            default: return normalizers.globalDocument(value, restore);
        }
    },
};

const normalizers = Object.fromEntries(Object.entries(definitions).map(([name, rules]) => [name, asNormalizer(rules)]));

const objectByStateKind = Object.fromEntries(Object.entries(F.OBJECT_STATE_FIELDS).map(([kind, table]) =>
    [kind, record({ ...objectFields,
        ...kind === 'tin' ? { species: null, preparation: null } : tableRules(table),
        unmodeledState: {},
    })]));
