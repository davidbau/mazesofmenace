// Canonical wire defaults and property order are part of the portable format.
// Codecs emit wire order. Composite records retain an explicit order here;
// all other entries declare only defaults and nested records to visit.
// Nested records are normalized before comparing with a whole-record default.
import { registry } from './livesnap_codecs.js';
export const MODULES = 'ai.mazesofmenace.phase2.modules.v1';

const keep = value => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, keep(member)]));
};
const nested = name => (value, restore) => value == null ? value : normalizers[name](value, restore);
const listOf = normalize => (value, restore) => value == null ? value : value.map(member => normalize(member, restore));
const dictionaryOf = normalize => (value, restore) => Object.fromEntries(
Object.entries(value).map(([key, member]) => [key, normalize(member, restore)]));
const defaulted = (normalize, initial) => Object.assign(
(value, restore) => normalize(value, restore), { defaultJSON: JSON.stringify(initial) });

const defaultsFor = (value, fields) => Object.fromEntries(fields.split(' ').map(field => [field, value]));

function record(fields, ordered = false) {
    const rows = Object.entries(fields).map(([key, rule]) => [key,
        typeof rule === 'function' ? rule : keep,
        typeof rule === 'function' ? rule.defaultJSON : JSON.stringify(rule)]);
    const byName = new Map(rows.map(row => [row[0], row]));
    return (value, restore) => {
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
}

const moduleTemplates = new Map();
const templateKey = key => moduleTemplates.get(key) ?? key;
export function bundleDefaults(bundle, mode) {
    const { objectTypes = [], monsterTypes = [] } = bundle.parts.global.extensions?.[MODULES] ?? {};
    moduleTemplates.clear();
    for (const { key, like } of [...objectTypes, ...monsterTypes]) moduleTemplates.set(key, like);
    return normalizers.bundle(bundle, mode === 'restore');
}

const objectFields = {
    id: keep, placement: nested("objectPlacement"), position: null, quantity: keep, weight: keep,
    inventoryLetter: keep, artifact: null, ...defaultsFor(keep, "age wornMask propertiesMask nutritionRemaining timersAttached"), condition: record({
        ...defaultsFor(false, "damageProof onIce locked broken hazardActive")
    }), ...defaultsFor(false, "blessed cursed knownExact knownDescription knownBuc knownErosionProof knownContents knownLock " +
        "knownTrap unpaid noCharge lit greased globby pickedUpPreviously ghostly"), lossReason: keep,
    nameSource: keep, contents: [], extra: record({
        givenName: null, attachedMonster: defaulted(nested("monster"), null), associatedIdentity: null,
        billingWeight: null,
    }), extensions: {}, type: keep,
};

const monsterFields = {
    id: keep, species: keep, originalShapechangerSpecies: null, position: null, believedHeroPosition: keep,
    track: [], ...defaultsFor(keep, "goal hitPoints maximumHitPoints level alignmentValue movement speed intrinsicSpeed lastMove " +
        "specialCooldown eatingTurns tameness fleeTurns blindTurns frozenTurns strategy trapKnowledge"), transitState: record({
        ...defaultsFor(false, "bubbleMoving endgameFree endgameMigrating obliterate stillArriving"),
    }), intrinsicResistances: keep,
    extrinsicResistances: keep, observedHeroResistances: keep, statuses: record({
        ...defaultsFor(false, "female invisible invisibilityBlocked intrinsicallyInvisible cancelled buried undetected canSee " +
            "revived cloned vengeful fleeing sleeping stunned canMove confused peaceful trapped leashed shopkeeper " +
            "minion vaultGuard priest wizard temporarilyLit everSeen currentlySpotted wandExperienced " +
            "generatedWithLevel"),
    }),
    appearance: nested("monsterAppearance"), inventory: [], wielded: null,
    wornMask: keep, weaponPreference: keep, wormState: keep,
    extra: record({
        givenName: null, vaultGuard: defaulted(record({
            released: false,
            fakeCorridor: defaulted(listOf(record({
                state: nested("terrainFlagState")
            })), [])
        }), null),
        priest: null, shopkeeper: defaulted(record({
            following: false,
            surcharge: false,
            dismissKops: false,
            bill: defaulted(listOf(record({
                usedUp: false
            })), []),
            occupancyRecheckPending: false,
            sequenceWasPeaceful: false
        }), null),
        minion: defaulted(record({
            renegade: false
        }), null), pet: defaulted(record({
            heroTriedToKill: false
        }), null),
        bones: defaulted(record({
            female: false,
            demigod: false,
            crowned: false
        }), null),
    }), extensions: {},
};

const DISPLAY_DEFAULTS = {
    useColor: true, useInverse: true, customColors: true, customSymbols: true, primarySymbolSet: null,
    rogueSymbolSet: null, boulderCodePoint: 96,
    primarySymbolOverrides: [],
    rogueSymbolOverrides: [],
    warningCodePoints: [48, 49, 50, 51, 52, 53],
    primaryCustomGlyphOverrides: [],
    rogueCustomGlyphOverrides: [], hitPointBar: false,
    statusLines: "two", statusHighlightTurns: 0, statusHighlightRules: [],
    statusConditions: ["blind", "conf", "deaf", "iron", "fly", "foodPois", "grab", "hallucinat", "lava", "levitate", "ride", "slime", "stone", "strngl", "stun", "termIll"],
    statusConditionSort: "alphabetical", persistentInventory: false, persistentInventoryMode: "none",
    menuHeadingColor: "no color", menuHeadingAttribute: "inverse",
    menuObjectSymbols: "entries without headers", menuOverlay: true, useMenuColor: false,
    menuColorRules: [], topScoresWindow: false,
};

const MAP_WINDOW_DEFAULTS = {
    highlightPets: false, highlightObjectPiles: false, useLocationMenus: false, coordinateDisplay: "none",
    locationFilter: "none", skipSimilarTerrain: false, petHighlightAttribute: "inverse",
};

const normalizers = {
    ruleset: record({
        tableDigests: {}
    }),
    partReference: record({
        contentEncoding: "identity"
    }),

    manifest: record({
        format: keep, schemaVersion: keep, profile: keep, ruleset: nested("ruleset"), ...defaultsFor(keep, "gameId generation checkpoint currentLevel"), global: nested("partReference"),
        levels: listOf(record({
            part: nested("partReference"),
            summary: record({
                upConnections: [],
                downConnections: []
            })
        })), requirements: [], extensions: {},
        producer: keep, presentation: nested("partReference"), meta: keep,
        integrity: keep,
    }, true),
    attributes: record({
        ...defaultsFor(keep, "strength intelligence wisdom dexterity constitution charisma"),
    }, true),
    attributeSet: record({
        ...defaultsFor(keep, "strength intelligence wisdom dexterity constitution charisma"),
    }, true),

    hero: record({
        travelTarget: null,
        destinationLevel: null,
        destinationType: record({
            removePortal: false,
            deferred: false
        }),
        cameFromLevel: null,
        moved: false,
        polymorph: record({
            chameleonBaseSpecies: null,
            savedHumanCurrentAttributes: nested("attributeSet"),
            savedHumanMaximumAttributes: nested("attributeSet"),
            appearance: nested("monsterAppearance")
        }),
        attributes: nested("attributes"),
        prayer: record({
            invulnerable: false
        }),
        rooms: record({
            ...defaultsFor([], "currentRooms previousRooms enteredRooms currentShops previousShops enteredShops leftShops"),
        }),
        swallowing: record({
            active: false,
            stuckTo: null
        }),
        riding: record({
            steed: null
        }),
        punishment: record({
            ball: null,
            chain: null,
            displayOrder: [],
            ballUnderlyingGlyph: nested("rememberedGlyph"),
            chainUnderlyingGlyph: nested("rememberedGlyph")
        }),
        equipment: record({
            ...defaultsFor(null, "primaryWeapon secondaryWeapon quiver armor cloak helmet shield gloves boots shirt amulet leftRing " +
                "rightRing facewear skin"), showBashingReminder: false,
        }),
        inventory: [],
        skills: record({
            advancementHistory: [],
            twoWeaponing: false
        }),
        roleplay: record({
            ...defaultsFor(false, "blind nudist deaf pauper rerollEnabled")
        }),
        events: record({
            ...defaultsFor(false, "minorOracle majorOracle readTribute questCalled questExpelled questCompleted openedCastleDrawbridge " +
                "invoked enteredGehennom demigod vibratingSquare ascended amuletWish")
        }),
        possessions: record({
            ...defaultsFor(false, "amulet bell book candelabrum questArtifact"),
        }),
        achievements: defaulted(listOf(record({
            gender: null
        })), []),
        sicknessKinds: [],
        graveAriseSpecies: null,
        lycanthropeSpecies: null,
        ...defaultsFor(false, "inWater canSenseUnsafeFood buried undetected"),
        extensions: {}
    }),

    terrainFlagState: record({
        wallMode: null,
        wallNonDiggable: false,
        wallNonPassable: false,
        doorState: null,
        doorTrapped: false,
        terrainTransitionResidue: 0,
        drawbridgeDirection: null,
        drawbridgeSubstrate: null,
        ...defaultsFor(false, "sinkLootedPudding sinkLootedDishwasher sinkLootedRing treeLooted treeSwarmReleased throneLooted " +
            "fountainLooted fountainWarned"),
        ladderDirection: null,
        iceOrigin: null,
        graveEmpty: false,
        altarAlignment: null,
        altarShrine: false,
        altarSanctum: false
    }),

    lightSource: record({
        target: null,
        extensions: {},
        heroAttached: false
    }),
    mapColumns: record({
        ...defaultsFor(keep, "terrain orientation wallMode wallNonDiggable wallNonPassable doorTrapped sinkLootedPudding " +
            "sinkLootedDishwasher sinkLootedRing treeLooted treeSwarmReleased throneLooted fountainLooted " +
            "fountainWarned fountainBlessed graveEmpty graveDisturbed altarShrine altarSanctum digDownAllowed " +
            "arborealSecretDoor lit wasLit roomEdge terrainTransitionResidue doorState drawbridgeDirection " +
            "drawbridgeSubstrate ladderDirection iceOrigin altarAlignment seenDirections roomMembershipSearch room"),
    }, true),
    cellMemoryColumns: record({
        rememberedGlyph: listOf(nested("rememberedGlyph")), ...defaultsFor(keep, "background object objectColor trap invisibleMonster lastSeenTerrain"),
    }, true),

    room: record({
        ...defaultsFor(keep, "id bounds type originalType"), lit: false, needsFilling: false,
        needsJoining: false, firstDoorIndex: keep, doorCount: keep, irregular: false, roomNumberIndex: keep,
        subrooms: [], resident: null, fillingMode: keep,
    }, true),

    cemeteryEntry: record({
        known: false
    }),

    levelDocument: record({
        ruleset: nested("ruleset"),
        regionAllocationCapacity: null,
        flags: record({
            ...defaultsFor(false, "hasShop hasVault hasZoo hasCourt hasMorgue hasBeehive hasBarracks hasTemple hasSwamp noTeleport " +
                "hardFloor noMagicMapping heroMemory shortSightedMonsters graveyard sokobanRules maze cavernous " +
                "arboreal hasTown wizardBones corridorMaze randomMonsterGeneration deathDrops noAutoSearch fumaroles " +
                "stormy")
        }),
        arrival: record({
            upDestination: null,
            downDestination: null,
        }),
        map: record({
            columns: nested("mapColumns"),
            memory: nested("cellMemoryColumns")
        }),
        doors: [],
        rooms: defaulted(dictionaryOf(nested("room")), {}),
        roomOrder: [],
        entities: record({
            monsters: defaulted(dictionaryOf(nested("monster")), {}),
            objects: defaulted(dictionaryOf(nested("object")), {}),
            traps: defaulted(dictionaryOf(nested("trapRecord")), {}),
            engravings: defaulted(dictionaryOf(record({
                ...defaultsFor(false, "guardsObjects wipeproof read revealed"),
                extensions: {}
            })), {}),
            stairs: defaulted(dictionaryOf(record({
                up: false,
                ladder: false,
                traversedByHero: false,
                extensions: {}
            })), {}),
            regions: defaulted(dictionaryOf(record({
                enterMessage: null,
                leaveMessage: null,
                expirationMove: null,
                heroInside: false,
                blamedOnHero: false,
                monstersInside: [],
                monsterRosterCapacity: null,
                visible: false,
                extensions: {}
            })), {}),
            lightSources: defaulted(dictionaryOf(nested("lightSource")), {}),
            worms: {},
            cemetery: defaulted(listOf(nested("cemeteryEntry")), []),
            shopDamage: defaulted(listOf(record({
                originalTerrain: nested("terrainFlagState")
            })), []),
        }),
        ordering: record({
            monsters: [], floorObjects: [], buriedObjects: [], piles: defaulted(listOf(record({
                objects: []
            })), []), ...defaultsFor([], "traps engravings stairs regions lightSources worms"),
        }),
        exclusions: [],
        waterLevel: defaulted(record({
            bubbles: dictionaryOf(record({
                extensions: {}
            })),
            order: [],
            heroSteeringBubble: null
        }), null),
        extensions: {}
    }),

    monsterVitality: record({
        ...defaultsFor(false, "genocided extinct seenClose photographed")
    }),

    messageEntry: record({
        move: null
    }),

    historyState: record({
        messages: defaulted(listOf(nested("messageEntry")), []),
        pendingMessage: defaulted(nested("messageEntry"), null), messageRecallOffset: 0, oldestAtNextWrite: false,
        repeatSuppressionMessage: "", lastMessageKind: "none", lastHidingMonster: null, whatDoesIntroShown: false,
        versionInformationInitialized: false, simpleOptionsHelpEnabled: false,
        warningArtifactVisibleMonsterCount: 0, autoSelectHintWithoutConfirmationCount: 0,
        autoSelectHintWithConfirmationCount: 0, returningWeaponMessageCooldownMove: "0",
        elementalSiegeMessageCooldownMove: "0", nextCleaverSweepDirection: "counterclockwise",
        pendingDelayedShapeChange: "none", lastCannibalismCheckMove: "0", lastMentionedDecor: "stone",
        gameLog: defaulted(listOf(record({
            attributes: []
        })), []), wishHistory: [],
    }, true),

    globalDocument: record({
        format: keep, schemaVersion: keep, ruleset: nested("ruleset"), partId: keep,
        identity: keep, time: keep, rng: record({
            boundaryReseeding: record({
                levels: [],
                keyed: record({
                    labels: [],
                    counts: [],
                    monsters: []
                })
            })
        }),
        player: record({
            preferredPet: null
        }), gameplayFlags: record({
            ...defaultsFor(false, "acoustics autoDig autoQuiver autoOpen beginner mailEnabled bonesEnabled confirmTameAttack debugMode " +
                "exploreMode helpEnabled tipsEnabled tutorialEnabled ignoreInterrupts insuranceCheckpoint " +
                "constantInventoryLetters mentionDecor mentionWalls timedDelay pickupDropped pickup pickupStolen " +
                "pickupThrown pushOldWeapon quickFarsight restOnSpace safePet safeWait armorStatus darkRoom " +
                "goldUsesUnknownClass implicitUncursed litCorridor showOwnScores showExperience showScore showVersion " +
                "silentBell sortInventory sparkleEffects standoutMore terrainStatus showTime tombstone verboseCombat " +
                "weaponStatus showHeroAsRace travelCommandEnabled fruitCreated commandAssistance fireAssist " +
                "autoDescribe accessibleMessages combineMetaEscape eightBitInput extendedCommandMenu " +
                "inventorySelectionMenus locationCommandMenu queryMenus popupDialogs showDamageMessages " +
                "showPriceQuotes announceMonsterSpots announceMonsterMovement announceMapChanges"),
            statusUpdates: true,
            pickupClasses: [],
            directionKeyLayout: "vi",
            menuInvertBehavior: "skip protected rows when selecting",
            previousMessageDisplay: "single message",
            autopickupExceptions: [],
            messageRules: [],
            commandBindings: [],
            commandAutocompletions: defaulted(listOf(record({
                enabled: false
            })), [])
        }), hero: nested("hero"),
        dungeon: record({
            dungeons: dictionaryOf(record({
                ...defaultsFor(false, "hellish mazeLike rogueLike unconnected"),
                themedRoomsAlignmentOrder: null
            })),
            branches: defaulted(dictionaryOf(record({
                endpointA: nested("branchEndpoint"),
                endpointB: nested("branchEndpoint")
            })), {}),
            branchOrder: [],
            specialLevels: defaulted(dictionaryOf(record({
                flags: record({
                    ...defaultsFor(false, "town hellish mazeLike rogueLike unconnected"),
                })
            })), {}),
            specialLevelOrder: [],
            generatedLevels: defaulted(dictionaryOf(record({
                visited: false,
                partExists: false,
                annotation: null
            })), {}),
            levelAnchors: record({
                ...defaultsFor(null, "airPlane asmodeus astralPlane baalzebub bigRoom castle earthPlane fakeWizardPortal firePlane juiblex " +
                    "knox medusa oracle orcus rogueLevel sanctum valley waterPlane"),
                wizardTower1: null, wizardTower2: null, wizardTower3: null, ...defaultsFor(null, "minesEnd sokobanEnd questHome questLocate questGoal"),
            }),
            invocationPosition: null
        }), knowledge: record({
            objectDiscoveries: [],
            objectTypeKnowledge: dictionaryOf(record({
                nameKnown: false, encountered: false, ...defaultsFor(null, "userName sellPriceMinimumSeen sellPriceMaximumSeen buyPriceMinimumSeen buyPriceMaximumSeen"),
            })),
            levelOverview: defaulted(dictionaryOf(record({
                features: record({
                    altarAlignment: null,
                    shopType: null
                }),
                flags: record({
                    ...defaultsFor(false, "notReachable forgotten knownBones oracle sokobanSolved bigRoom castle castleTuneKnown valley sanctum " +
                        "ludios rogueLevel questSummons questing vibratingSquare"),
                }),
                customName: null,
                rooms: defaulted(listOf(record({
                    room: null, seen: false, untended: false,
                })), []),
                finalRestingPlaces: defaulted(listOf(nested("cemeteryEntry")), []),
                knownBranch: null
            })), {}),
            extensions: {}
        }), progress: record({
            quest: record({
                ...defaultsFor(false, "firstHomeReached metLeader leaderAngry questAssigned leaderKilled firstLocateReached metIntermediary " +
                    "finalQuestAssigned metNemesis nemesisKilled fightingNemesis cheatingDetected touchedArtifact " +
                    "offeredArtifact receivedThanks leaderDead"),
                leader: null
            }),
            artifacts: dictionaryOf(record({
                ...defaultsFor(false, "exists found gift wish named viaDip levelDefined bones randomlyGenerated"),
            })),
            artifactDiscoveryOrder: [],
            monsterVitality: dictionaryOf(nested("monsterVitality")),
            remainingOracles: [],
            immediateKiller: null,
            delayedKillers: [],
            extensions: {}
        }),
        entities: record({
            monsters: defaulted(dictionaryOf(nested("monster")), {}),
            objects: defaulted(dictionaryOf(nested("object")), {}),
            timers: defaulted(dictionaryOf(record({
                extensions: {}
            })), {}),
            lightSources: defaulted(dictionaryOf(nested("lightSource")), {}),
        }), ordering: record({
            ...defaultsFor([], "migratingMonsters migratingObjects billObjects followersInTransit lightSources"),
        }), scheduler: record({
            timerQueue: [], extensions: {},
        }),
        commandContext: record({
            runMode: "none",
            startingPet: null,
            startingPetSpecies: null,
            currentFruit: null,
            lockAttempt: defaulted(record({
                magicKey: false,
                box: null,
                door: null,
                target: defaulted(keep, null)
            }), null),
            digging: record({
                level: null,
                ...defaultsFor(false, "down chewing warned quiet")
            }),
            tin: record({
                object: null
            }),
            spellbook: record({
                object: null
            }),
            takeoff: record({
                cancelledPuttingOn: false
            }),
            meal: record({
                object: null,
                ...defaultsFor(false, "couldChoke fullWarningGiven eating resetAtTurnEnd")
            }),
            engraving: record({
                stylus: null
            }),
            warningTarget: record({
                objectTraits: [], polymorphedTraits: [], species: null,
            }),
            polearm: record({
                lastTarget: null,
            }),
            splitObjects: record({
                parent: null, child: null,
            }),
            tribute: record({
                enabled: false, bookStocked: false, deathNoticed: false,
            }),
            novel: record({
                object: null,
                passageIndices: []
            }),
            achievementTracking: record({
                ...defaultsFor(null, "minesPrize sokobanPrize castlePrize minesPrizeType sokobanPrizeType castlePrizeType"), minetownReached: false,
            }),
            repeatCommand: [],
            extensions: {},
            lastPushedBoulder: null,
            lastMonsterCombatNoiseWasFar: false,
            lastShopkeeperPickComplaintMove: "0",
            deferredDecorPending: false,
            monsterAlignmentCacheMove: "0",
            monsterAlignmentCacheSpecialLevel: null,
            lastReportedBurden: "unencumbered",
            inventoryLetterCursor: 51,
            rememberedTravelTarget: null,
            unsafeWaitWarningCount: 0,
            unsafeSearchWarningCount: 0,
            lastHitPosition: [0, 0],
            lastMonsterCorpseDestroyed: false,
            savedMealHungerCategory: null,
            ...defaultsFor(false, "travel firstTravelStep forceFight suppressPickup madeAmulet monstersMoving heroMovesThisCycle " +
                "movementInProgress objectBypassesPresent doorOpenedThisMonsterTurn resumeWish")
        }), history: nested("historyState"),
        staticOverlays: record({
            fruits: [],
            objectDefinitions: dictionaryOf(record({
                unidentifiedDescription: null,
                tough: false,
                descriptionSource: null
            })),
            appearanceDefinitions: defaulted(dictionaryOf(record({
                unidentifiedDescription: null,
                tough: false,
                descriptionSource: null
            })), {}), extensions: {},
        }), scriptState: record({
            data: record({
                callbacks: record({
                    ...defaultsFor([], "commandBefore levelEnter levelLeave endTurn"),
                }), tutorialTransitionAvailable: true, questTextLoaded: false,
            })
        }),
        tutorial: defaulted(record({
            hungerWarningCompleted: false, suspension: defaulted(record({
                hero: nested("hero"),
                objectDiscoveries: [],
                monsterVitality: defaulted(dictionaryOf(nested("monsterVitality")), {}),
                eggKnowledge: {}
            }), null),
        }), {"hungerWarningCompleted": false, "suspension": null}),
        extensions: record({
            "ai.mazesofmenace.phase2.modules.v1": record({
                modules: [],
                moduleState: {},
                objectTypes: [],
                monsterTypes: [],
                artifactTypes: [],
            }),
        }),
    }, true),

    presentationDocument: record({
        messageWindow: record({
            currentMessages: [], requiresAcknowledgement: false, stagedMessages: [],
        }),
        mapWindow: defaulted(record(MAP_WINDOW_DEFAULTS), MAP_WINDOW_DEFAULTS),
        displayOptions: defaulted(record(DISPLAY_DEFAULTS), DISPLAY_DEFAULTS),
        drawnGlyphs: defaulted(listOf(record({
            glyph: nested("drawnGlyph")
        })), null),
        statusTimeShown: null,
        extensions: {}
    }),
    bundle: record({
        manifest: nested("manifest"),
        parts: dictionaryOf(nested("bundlePart"))
    }),

    monsterAppearanceSelf: record({
        descriptionKnown: false
    }),

    monsterAppearanceObject: record({
        descriptionKnown: false,
        objectSpecies: null
    }),

    monsterMigrating: record({
        ...monsterFields, ...defaultsFor(keep, "placement destinationLevel arrivalMode preferredPosition originLevel"), gearRecheckPending: false, speciesLeftovers: false,
        unmodeledState: {}, arrivingFromDeeperLevel: false, originWasWizardTower: false,
    }, true),
    monsterFloor: record({
        ...monsterFields, placement: keep, gearRecheckPending: false, speciesLeftovers: false, unmodeledState: {},
    }, true),
    branchEndpointLevel: record({
        position: null
    }),
    rememberedGlyphTerrain: record({
        wallSet: null,
        altarAlignment: null
    }),
    rememberedGlyphObject: record({
        pileTop: false
    }),

    objectPlacementMigrating: record({
        kind: keep, destination: null, migrationOrigin: keep,
        arrival: keep, ...defaultsFor(false, "doNotBreak doNotScatter toSpecies leftovers"),
        migrationTraits: [],
    }, true),
    trapRecordTeleportationTrap: record({
        id: keep, position: keep, type: keep, destinationLevel: null, seen: false, triggeredOnce: false,
        madeByHero: false, destinationPosition: keep, extensions: {},
    }, true),
    trapRecordRollingBoulderTrap: record({
        ...defaultsFor(keep, "id position type launchPosition secondaryLaunchPosition"),
        destinationLevel: null, seen: false, triggeredOnce: false, madeByHero: false, extensions: {},
    }, true),
    trapRecordPit: record({
        id: keep, position: keep, type: keep, destinationLevel: null, seen: false, triggeredOnce: false,
        madeByHero: false, adjacentPitMask: 0, extensions: {},
    }, true),
    trapRecordSqueakyBoard: record({
        id: keep, position: keep, type: keep, destinationLevel: null, seen: false, triggeredOnce: false,
        madeByHero: false, noteIndex: 0, extensions: {},
    }, true),
    trapRecordNone: record({
        id: keep, position: keep, type: keep, destinationLevel: null, seen: false, triggeredOnce: false,
        madeByHero: false, extensions: {},
    }, true),

    branchEndpoint(value, restore) {
        return value.kind === 'unplaced' ? keep(value) : normalizers.branchEndpointLevel(value, restore);
    },

    objectPlacement(value, restore) {
        return value.kind === 'migrating' ? normalizers.objectPlacementMigrating(value, restore) : keep(value);
    },

    rememberedGlyph(value, restore) {
        if (value.kind === 'terrain') return normalizers.rememberedGlyphTerrain(value, restore);
        if (value.kind === 'object') return normalizers.rememberedGlyphObject(value, restore);
        return keep(value);
    },

    monster(value, restore) {
        return (value.placement === 'migrating' || value.placement === 'limbo'
            ? normalizers.monsterMigrating : normalizers.monsterFloor)(value, restore);
    },
    monsterAppearance(value, restore) {
        const speciesObject = value.kind === 'object'
            && ['figurine', 'corpse', 'egg', 'tin', 'statue'].includes(templateKey(value.value));
        return (speciesObject ? normalizers.monsterAppearanceObject : normalizers.monsterAppearanceSelf)(value, restore);
    },
    trapRecord(value, restore) {
        switch (value.type) {
            case 'teleportation trap': return normalizers.trapRecordTeleportationTrap(value, restore);
            case 'rolling boulder trap': return normalizers.trapRecordRollingBoulderTrap(value, restore);
            case 'pit': case 'spiked pit': return normalizers.trapRecordPit(value, restore);
            case 'squeaky board': return normalizers.trapRecordSqueakyBoard(value, restore);
            default: return normalizers.trapRecordNone(value, restore);
        }
    },
    object(value, restore) {
        const type = registry.enums.object.find(entry => entry.key === templateKey(value.type));
        return objectByStateKind[type?.stateKind ?? 'none'](value, restore);
    },
    drawnGlyph: nested('rememberedGlyph'),
    bundlePart(value, restore) {
        switch (value.format) {
            case 'nethack-livesnap-level-1': return normalizers.levelDocument(value, restore);
            case 'nethack-livesnap-presentation-1': return normalizers.presentationDocument(value, restore);
            default: return normalizers.globalDocument(value, restore);
        }
    },
};

const objectTypeDefaults = {
    "none": {  },
    "enchantment": { enchantment: 0 },
    "charges": { charges: 0 },
    "corpse": { species: keep, gender: "unspecified" },
    "statue": { species: keep, gender: "unspecified", historic: false },
    "figurine": { species: keep, gender: "unspecified" },
    "egg": { species: null, laidByHero: false, royalJellyUpgraded: false },
    "tin": { tinContents: keep, species: null, preparation: null },
    "fruit": { fruit: keep },
    "candy wrapper": { wrapper: keep },
    "towel": { wetness: 0 },
    "candelabrum": { attachedCandles: 0 },
    "magic lamp": { djinniPresent: false },
    "special container": { specialContents: "ordinary" },
    "leash": { leashedMonster: null },
    "potion origin": { fromSink: false },
    "spellbook study": { studyCount: 0 },
    "novel": { novelIndex: 0, studyCount: 0 },
    "scare monster scroll": { pickupState: "untouched" },
    "mail scroll": { provenance: "normal" },
    "venom": { createdByHero: false },
    "light origin": { transformedFromSpecialLight: false },
    "stack variant": { stackVariant: 0 },
};
const objectByStateKind = Object.fromEntries(Object.entries(objectTypeDefaults).map(([kind, fields]) =>
[kind, record({ ...objectFields, ...fields, unmodeledState: {} }, true)]));
