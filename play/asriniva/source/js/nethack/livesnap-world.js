// World tables which remain mutable after NetHack initializes its ruleset: object class
// overlays and knowledge, artifacts, killers, oracles, quest, fruits, dungeons,
// branches, special levels and the level overview (FIELDS.md sections 11.1-11.4).
import { typeIndex, typeKey } from './livesnap-entities.js';
import { transferCemetery } from './livesnap-level.js';
import { record, slots } from './livesnap-codec.js';
import { extensionFloor } from './native/dungeon-window-callbacks.js';
import {
    transferList, writeList, entityNumber, defs, nativeSpelling, enums, objectTypes, enumKey,
    enumIndex, decodeNativeText, encodeNativeText, levelId, transferLevel, globalRecord
} from './livesnap-state.js';

// struct mapseen: what the hero remembers of each visited level.
const overviewFields = {numbers: {fountains:'nfount', sinks:'nsink', altars:'naltar', thrones:'nthrone', graves:'ngrave',
    trees:'ntree', water:'water', lava:'lava', ice:'ice', shops:'nshop', temples:'ntemple'}};
const memoryFlags = {flags: {notReachable:'notreachable', forgotten:'forgot', knownBones:'knownbones', oracle:'oracle',
    sokobanSolved:'sokosolved', bigRoom:'bigroom', castle:'castle', castleTuneKnown:'castletune', valley:'valley',
    sanctum:'msanctum', ludios:'ludios', rogueLevel:'roguelevel', questSummons:'quest_summons', questing:'questing',
    vibratingSquare:'vibrating_square'}};
const roomMemoryFields = {flags: {seen:'seen', untended:'untended'}};
// struct q_score quest_status.
const questFields = {
    numbers: {readinessRejections:'not_ready', goalVisits:'made_goal'},
    flags: {firstHomeReached:'first_start', metLeader:'met_leader', leaderAngry:'pissed_off', questAssigned:'got_quest',
        leaderKilled:'killed_leader', firstLocateReached:'first_locate', metIntermediary:'met_intermed',
        finalQuestAssigned:'got_final', metNemesis:'met_nemesis', nemesisKilled:'killed_nemesis', fightingNemesis:'in_battle',
        cheatingDetected:'cheater', touchedArtifact:'touched_artifact', offeredArtifact:'offered_artifact',
        receivedThanks:'got_thanks', leaderDead:'leader_is_dead'},
    choices: {leaderGender:['ldrgend', 'gender'], nemesisGender:['nemgend', 'gender'], deityGender:['godgend', 'gender']}
};
// struct arti_info: existence and the origin of each artifact.
const artifactFields = {flags: {exists:'exists', found:'found', gift:'gift', wish:'wish', named:'named', viaDip:'viadip',
    levelDefined:'lvldef', bones:'bones', randomlyGenerated:'rndm'}};
const objectClassFields = {flags: {tough:'oc_tough'}, choices: {color:['oc_color', 'color'], material:['oc_material', 'material']}};
const objectKnowledgeFields = {flags: {nameKnown:'oc_name_known', encountered:'oc_encountered'}};
const dungeonFields = {numbers: {entryLevelNumber:'entry_lev', reachedLevelNumber:'dunlev_ureached', levelCount:'num_dunlevs',
    ledgerStart:'ledger_start', depthStart:'depth_start'}};
const levelFlags = {hellish:'hellish', mazeLike:'maze_like', rogueLike:'rogue_like', unconnected:'unconnected'};
const alignmentMask = {choices: {alignment:['align', 'alignmentMask']}};
// dungeon_topology d_<field>_level for each wire level anchor.
const levelAnchors = {oracle:'oracle', bigRoom:'bigroom', rogueLevel:'rogue', medusa:'medusa', castle:'stronghold',
    valley:'valley', wizardTower1:'wiz1', wizardTower2:'wiz2', wizardTower3:'wiz3', juiblex:'juiblex', orcus:'orcus',
    baalzebub:'baalzebub', asmodeus:'asmodeus', fakeWizardPortal:'portal', sanctum:'sanctum', earthPlane:'earth',
    waterPlane:'water', firePlane:'fire', airPlane:'air', astralPlane:'astral', questHome:'qstart', questLocate:'qlocate',
    questGoal:'nemesis', knox:'knox', minesEnd:'mineend', sokobanEnd:'sokoend'};

const objectSlots = [...enums.object, ...enums.objectAppearance].sort((a, b) => a.cIndex - b.cIndex);
// o_init skips one generic slot per class plus slot zero. The stock
// discovery ranges stop before module types and end with two sentinels.
const classCount = enums.objectClass.length + 1, bases = [];
for (const slot of objectSlots.slice(classCount))
    bases[enumIndex('objectClass', slot.class)] ??= slot.cIndex;
for (let i = classCount + 1; i >= 0; i--) bases[i] ??= bases[i + 1] ?? objectSlots.length;

// Spell directions start at zero. Weapon strike bits share only the neutral slot.
const directionKeys = defs.enum_objectDirection.enum;
const spellDirections = directionKeys.slice(1, 5), weaponDirections = [directionKeys[0], ...directionKeys.slice(5)];

function appearancePhrase(slot) {
    return slot.baseIndex == null ? (slot.defaultAppearance ?? slot.description) || null : null;
}

// svd.disco lists discovered types in class blocks, each in discovery order.
export function transferDiscoveries(keys = [], disco, importing) {
    if (!importing) {
        for (const id of disco) if (id) keys.push(enumKey('object', id));
        return;
    }
    const next = bases.slice();
    for (let i = 0; i < disco.length; i++) disco[i] = 0;
    for (const key of keys) {
        const id = enumIndex('object', key);
        disco[next[bases.findLastIndex(start => start <= id)]++] = id;
    }
}

const G_EXTINCT = 1, G_GENOD = 2, MV_KNOWS_EGG = 8, G_GENO = 16;
export function transferVitality(env, vitals, progress, knowledge, importing) {
    const types = env.extensionTypes?.groups;
    for (const species of types ? [...enums.monster, ...types.monster] : enums.monster) {
        const vital = vitals[species.cIndex];
        const entry = importing ? progress.monsterVitality[species.key] : (progress.monsterVitality[species.key] = {});
        record(vital, entry, {numbers: {born:'born', died:'died'}, flags: {seenClose:'seen_close', photographed:'photographed'}}, importing);
        if (importing) {
            const geno = env.ctypes.getField('struct permonst', env.speciesAddress(species.cIndex), 'geno', 'unsigned short');
            vital.mvflags = (geno & G_GENO) | (entry.extinct ? G_EXTINCT : 0)
                | (entry.genocided ? G_GENOD | G_GENO : 0) | (knowledge.eggKnowledge?.[species.key] ? MV_KNOWS_EGG : 0);
        } else {
            if (vital.mvflags & G_EXTINCT) entry.extinct = true;
            if (vital.mvflags & G_GENOD) entry.genocided = true;
            if (vital.mvflags & MV_KNOWS_EGG) knowledge.eggKnowledge[species.key] = true;
        }
    }
}

export function transferWorld(env, saved) {
    const importing = saved !== undefined;
    const world = saved ?? {
        knowledge: {objectTypeKnowledge:{}, objectDiscoveries:[], eggKnowledge:{}, levelOverview:{}},
        progress: {artifacts:{}, monsterVitality:{}, quest:{}},
        staticOverlays: {objectDefinitions:{}, appearanceDefinitions:{}, fruits:[]},
        dungeon: {dungeons:{}, branches:{}, branchOrder:[], specialLevels:{}, specialLevelOrder:[],
            generatedLevels:{}, levelAnchors:{}}
    };
    const {knowledge, progress, dungeon} = world, {svd, svm} = env.globals;
    transferObjectClasses(env, world, importing);
    transferDiscoveries(knowledge.objectDiscoveries, svd.disco, importing);
    transferVitality(env, svm.mvitals, progress, knowledge, importing);
    transferArtifacts(env, progress, importing);
    transferKillers(env, progress, importing);
    transferOracles(env, progress, importing);
    transferQuest(env, progress, importing);
    transferFruits(env, world, importing);

    const names = transferDungeons(env, dungeon, importing);
    // Imports need addresses before assigning anchors. Exports need the complete overview.
    if (importing) transferLedgers(env, world, names, true);
    else dungeon.mainDungeon = names[0];
    transferDungeonAnchors(env, dungeon, names, importing);
    const branches = transferBranches(env, dungeon, names, importing);
    transferSpecialLevels(env, dungeon, importing);
    transferOverview(env, world, branches, importing);
    if (!importing) transferLedgers(env, world, names, false);
    return world;
}

const text = (memory, pointer) => pointer ? memory.readString(Number(pointer.address ?? pointer)) : '';
const storeText = (memory, buffer, value) => memory.writeString(buffer.address, encodeNativeText(value));
const readChar = byte => byte ? String.fromCharCode(byte & 255) : '';

// An empty C string still has an address. Only null means no name.
function transferName(memory, item, field, row, key, importing) {
    if (importing) item[field] = row[key] == null ? 0 : memory.cstring(encodeNativeText(row[key]));
    else if (item[field]) row[key] = decodeNativeText(text(memory, item[field]));
}

function transferObjectClasses(env, {knowledge, staticOverlays:overlays}, importing) {
    const types = env.extensionTypes?.groups;
    const allObjects = types ? [...objectSlots, ...types.object] : objectSlots;

    // struct objclass: per-type definition overlays and the hero's knowledge of each type.
    for (const slot of allObjects) {
        const obj = globalRecord(env, 'objects', 'struct objclass', slot.cIndex);
        const named = slot.stateKind;
        const overlay = (named ? overlays.objectDefinitions : overlays.appearanceDefinitions)[slot.key] ??= {};
        const spell = slot.class === 'wand' || slot.class === 'spellbook';
        const weapon = ['weapon', 'iron ball', 'chain'].includes(slot.class) || (slot.class === 'tool' && obj.oc_skill !== 0);
        const directions = spell ? spellDirections : weapon ? weaponDirections : ['none'];
        if (importing) {
            const source = overlay.descriptionSource;
            obj.oc_name_idx = slot.cIndex;
            obj.oc_descr_idx = (source != null ? objectTypes.byKey.get(source) ?? allObjects.find(entry => entry.key === source) : slot).cIndex;
            if (named) {
                obj.oc_prob = overlay.generationProbability;
                // Early v1 used "none" for both zero and NODIR.
                obj.oc_dir = spell && overlay.directionBehavior === 'none' && obj.oc_dir <= 1
                    ? obj.oc_dir : directions.indexOf(overlay.directionBehavior);
            }
        } else {
            const source = allObjects[obj.oc_descr_idx];
            // Module types inherit a prototype but have no unidentified appearance.
            const description = appearancePhrase(source);
            if (description) overlay.unidentifiedDescription = description;
            if (source !== slot) overlay.descriptionSource = source.key;
            if (named) {
                overlay.generationProbability = obj.oc_prob;
                overlay.directionBehavior = directions[obj.oc_dir];
            }
        }
        record(obj, overlay, objectClassFields, importing);
        if (!named) continue;
        const known = knowledge.objectTypeKnowledge[slot.key] ??= {};
        record(obj, known, objectKnowledgeFields, importing);
        transferName(env.memory, obj, 'oc_uname', known, 'userName', importing);
        // Seen price bounds start empty (minimum above maximum).
        for (const kind of ['buy', 'sell']) {
            const min = 'oc_' + kind + '_minseen', max = 'oc_' + kind + '_maxseen';
            const low = kind + 'PriceMinimumSeen', high = kind + 'PriceMaximumSeen';
            if (importing) {
                obj[min] = BigInt(known[low] ?? '18446744073709551615');
                obj[max] = BigInt(known[high] ?? 0);
            } else if (obj[min] <= obj[max]) {
                known[low] = String(obj[min]);
                known[high] = String(obj[max]);
            }
        }
    }
    if (importing) {
        const starts = env.globals.svb.bases;
        for (let i = 0; i < bases.length; i++) starts[i] = bases[i];
        env.invoke('init_oclass_probs');
    }
}

function transferArtifacts(env, progress, importing) {
    const {views, requireGlobal} = env, types = env.extensionTypes?.groups;
    const artifacts = types ? [...enums.artifact, ...types.artifact] : enums.artifact;
    for (const art of artifacts)
        record(globalRecord(env, 'artiexist', 'struct arti_info', art.cIndex), progress.artifacts[art.key] ??= {}, artifactFields, importing);
    slots(importing, views.array('short', requireGlobal('artidisco'), artifacts.length), progress, 'artifactDiscoveryOrder',
        key => typeIndex(env, 'artifact', key), id => typeKey(env, 'artifact', id));
}

function transferKillers(env, progress, importing) {
    const {memory, globals} = env;
    const killer = globals.svk.killer, formats = defs.delayedKiller.properties.format.enum;
    function transferKiller(raw, entry) {
        if (importing) {
            memory.writeString(raw.name.address, encodeNativeText(entry?.name ?? ''));
            raw.format = formats.indexOf(entry?.format ?? formats[0]);
        } else return {name:decodeNativeText(text(memory, raw.name)), format:formats[raw.format]};
    }
    if (importing) transferKiller(killer, progress.immediateKiller);
    else if (killer.name[0]) progress.immediateKiller = transferKiller(killer);
    transferList(env, importing, killer, 'next', 'struct kinfo', progress, 'delayedKillers', (raw, entry) => {
        if (importing) {
            transferKiller(raw, entry);
            raw.id = enumIndex('property', entry.property);
        } else Object.assign(entry, transferKiller(raw), {property:enumKey('property', raw.id)});
    });
}

// Remaining oracle consultations: offsets into dat/oracles, named by position.
function transferOracles(env, progress, importing) {
    const {views, memory, globals:{svo:oracles, go:oracleState}} = env;
    const oracleCount = importing ? (progress.remainingOracles?.length ?? 0) : Number(oracles.oracle_cnt);
    if (oracleCount && (importing || oracleState.oracle_flg >= 0)) {
        const lines = new TextDecoder().decode(env.filesystem.readFile('/nethack/oracles')).split('\n');
        const offsets = lines.slice(2, 2 + Number(lines[1])).map(line => BigInt(parseInt(line, 16)));
        const keys = offsets.map((_, i) => i ? 'oracle ' + i : 'scornful oracle');
        if (importing) {
            oracles.oracle_loc = memory.calloc(oracleCount, 8);
            oracles.oracle_cnt = oracleCount;
            oracleState.oracle_flg = 1;
        }
        slots(importing, views.array('unsigned long', Number(oracles.oracle_loc), oracleCount), progress, 'remainingOracles',
            key => offsets[keys.indexOf(key)], offset => keys[offsets.indexOf(offset)]);
    } else if (importing) oracles.oracle_loc = oracles.oracle_cnt = oracleState.oracle_flg = 0;
}

function transferQuest({globals, memory}, progress, importing) {
    const quest = globals.svq.quest_status;
    record(quest, progress.quest, questFields, importing);
    if (importing) quest.leader_m_id = Number(progress.quest.leader?.split(':')[1] ?? 0);
    else if (quest.leader_m_id) progress.quest.leader = 'monster:' + quest.leader_m_id;
    if (importing) storeText(memory, globals.svt.tune, progress.castleTune);
    else progress.castleTune = text(memory, globals.svt.tune);
}

// A fruit named at launch keeps its option bytes, even when they are truncated UTF-8.
function transferFruits(env, world, importing) {
    const {memory, globals:{gf, svp}} = env, preferred = text(memory, svp.pl_fruit), launchNames = new Map();
    if (importing) for (let node = gf.ffruit; node; node = node.nextf) launchNames.set(node.fid, text(memory, node.fname));
    transferList(env, importing, gf, 'ffruit', 'struct fruit', world.staticOverlays, 'fruits', (node, fruit) => {
        if (importing) {
            node.fid = Number(fruit.id.slice(6));
            const original = fruit.id === world.commandContext.currentFruit ? preferred : launchNames.get(node.fid);
            memory.writeString(node.fname.address, nativeSpelling(fruit.name, original));
        } else {
            fruit.id = 'fruit:' + node.fid;
            fruit.name = decodeNativeText(text(memory, node.fname));
        }
    }, 'nextf');
}

function transferDungeons(env, dungeon, importing) {
    const {memory, globals:{svd, svn:count, gl}} = env;
    const names = env.dungeonKeys ?? [];
    if (importing) count.n_dgns = names.length;
    for (let i = 0; i < count.n_dgns; i++) {
        const native = svd.dungeons[i], wire = importing ? dungeon.dungeons[names[i]] : {};
        record(native, wire, dungeonFields, importing);
        record(native.flags, wire, {flags:levelFlags, ...alignmentMask}, importing);
        for (const [key, field] of [['displayName', 'dname'], ['prototype', 'proto'], ['fillLevel', 'fill_lvl'], ['themedRooms', 'themerms']]) {
            if (importing) storeText(memory, native[field], wire[key]);
            else wire[key] = decodeNativeText(text(memory, native[field]));
        }
        if (importing) native.boneid = wire.bonesKey.charCodeAt(0) || 0;
        else {
            wire.bonesKey = readChar(native.boneid);
            if (!env.dungeonKeys) names.push(wire.displayName);
            dungeon.dungeons[names[i]] = wire;
        }
        // The themed-room Lua table gives the order in which alignments are tried.
        const themes = gl.luathemes[i];
        if (themes) {
            const align = env.peekLuaGlobal(themes, 'align');
            const words = {law:'lawful', neutral:'neutral', chaos:'chaotic'};
            if (importing) wire.themedRoomsAlignmentOrder.forEach((name, index) =>
                align.rawset(BigInt(index + 1), Object.keys(words).find(word => words[word] === name)));
            else wire.themedRoomsAlignmentOrder = [1n, 2n, 3n].map(index => words[align.values.get(index)]);
        }
    }
    return names;
}

const VISITED = 1, LFILE_EXISTS = 4;
function transferLedgers(env, {hero, dungeon, knowledge}, names, importing) {
    if (importing) env.levelAddresses = new Map();
    const current = importing ? hero.level : levelId(env);
    const generated = dungeon.generatedLevels, info = env.globals.svl.level_info;
    for (const [i, name] of names.entries()) {
        const {ledgerStart, levelCount, depthStart} = dungeon.dungeons[name];
        for (let dlevel = 1; dlevel <= levelCount; dlevel++) {
            const ledger = ledgerStart + dlevel, id = 'level:' + ledger, item = info[ledger];
            if (importing) {
                const level = generated[id];
                env.levelAddresses.set(id, [i, dlevel]);
                item.flags = (level?.visited ? VISITED : 0) | (level?.partExists && id !== current ? LFILE_EXISTS : 0);
            } else if (item.flags & (VISITED | LFILE_EXISTS) || id === current || knowledge.levelOverview[id]) {
                const wire = generated[id] = {level:id, address:{levelId:id, ledger, dungeon:name, depth:depthStart + dlevel - 1}};
                if (item.flags & VISITED) wire.visited = true;
                if (item.flags & LFILE_EXISTS || id === current) wire.partExists = true;
                const note = knowledge.levelOverview[id]?.customName;
                if (note != null) wire.annotation = note;
            }
        }
    }
}

function transferDungeonAnchors(env, dungeon, names, importing) {
    const {memory, globals, requireGlobal} = env, topology = globals.svd.dungeon_topology;
    for (const name of ['tower', 'mines', 'sokoban', 'quest', 'tutorial']) {
        if (importing) topology['d_' + name + '_dnum'] = names.indexOf(dungeon[name + 'Dungeon']);
        else dungeon[name + 'Dungeon'] = names[topology['d_' + name + '_dnum']];
    }
    for (const [key, field] of Object.entries(levelAnchors))
        transferLevel(env, topology['d_' + field + '_level'], dungeon.levelAnchors, key, importing);
    const inv = globals.svi.inv_pos;
    if (importing) [inv.x, inv.y] = dungeon.invocationPosition ?? [0, 0];
    else if (inv.x || inv.y) dungeon.invocationPosition = [inv.x, inv.y];
    // Initialize mkmaze's file statics before installing the saved traversal bit.
    if (importing) env.invoke('is_exclusion_zone', 0, -1, -1);
    const bubble = requireGlobal('mkmaze.up');
    if (importing) memory.HEAPU8[bubble] = Number(dungeon.planeBubbleTraversal === 'forward');
    else dungeon.planeBubbleTraversal = memory.HEAPU8[bubble] ? 'forward' : 'reverse';
}

// Native linked lists in wire order. Export numbers the items from one.
function transferChain(env, importing, group, field, type, ids, transfer) {
    if (importing) group[field] = writeList(env.views, type, ids, transfer);
    else {
        let index = 0;
        for (let item = group[field]; item; item = item.next) transfer(item, ++index);
    }
}

function transferBranches(env, dungeon, names, importing) {
    const {svb, svd} = env.globals;
    const branchTypes = defs.branchRecord.properties.type.enum;
    const branchPointers = new Map();
    transferChain(env, importing, svb, 'branches', 'struct branch', dungeon.branchOrder, (branch, index) => {
        const id = importing ? index : 'branch:' + branch.id;
        branchPointers.set(id, branch);
        const wire = importing ? dungeon.branches[id] : {id};
        if (importing) {
            branch.id = Number(id.slice(7));
            branch.type = branchTypes.indexOf(wire.type);
            branch.end1_up = Number(wire.endOrientation === 'endpoint A upward');
        } else {
            wire.type = branchTypes[branch.type];
            wire.endOrientation = branch.end1_up ? 'endpoint A upward' : 'endpoint B upward';
        }
        for (const [key, loc] of [['endpointA', branch.end1], ['endpointB', branch.end2]]) {
            if (!importing) wire[key] = loc.dnum >= names.length ? {kind:'unplaced'} : {kind:'level', level:levelId(env, loc)};
            else if (wire[key].kind !== 'unplaced') transferLevel(env, loc, wire[key], 'level', true);
            else {
                loc.dnum = names.length;
                loc.dlevel = 0;
                // Floating Knox keeps its original main-dungeon level for named level teleport.
                if (key === 'endpointA' && wire.endpointB.kind === 'level' && wire.endpointB.level === dungeon.levelAnchors.knox) {
                    const knox = svd.dungeon_topology.d_knox_level;
                    loc.dlevel = svd.dungeons[knox.dnum].depth_start + knox.dlevel - svd.dungeons[0].depth_start;
                }
            }
        }
        if (!importing) {
            dungeon.branches[id] = wire;
            dungeon.branchOrder.push(id);
        }
    });
    return branchPointers;
}

function transferSpecialLevels(env, dungeon, importing) {
    const {memory, globals:{svd, svs}} = env, topology = svd.dungeon_topology;
    const installed = env.extensions?.installed;
    transferChain(env, importing, svs, 'sp_levchn', 'struct s_level', dungeon.specialLevelOrder, (level, index) => {
        const id = importing ? index : 'special:' + index;
        const wire = importing ? dungeon.specialLevels[id] : {flags:{}};
        transferLevel(env, level.dlevel, wire, 'level', importing);
        if (importing) {
            let key = wire.key;
            if (key.length === 15 && level.dlevel.dnum === topology.d_sokoban_dnum && installed?.levelPrototypes.size) {
                // Older exports truncated long IDs at 15 bytes. The branch depth disambiguates shared prefixes.
                for (const def of installed.definitions.values()) {
                    const declared = def.levels[def.levels.length - level.dlevel.dlevel]?.id;
                    if (declared?.startsWith(key)) key = declared;
                }
            }
            storeText(memory, level.proto, installed?.levelPrototypes.get(key) ?? key);
            level.boneid = wire.bonesKey.charCodeAt(0) || 0;
            level.rndlevs = wire.variantCount;
        } else {
            const proto = decodeNativeText(text(memory, level.proto));
            wire.key = installed?.builders.get(proto + '.lua')?.level.id ?? proto;
            wire.bonesKey = readChar(level.boneid);
            wire.variantCount = level.rndlevs;
        }
        record(level.flags, wire.flags, {flags: {town:'town', ...levelFlags}}, importing);
        record(level.flags, wire, alignmentMask, importing);
        if (!importing) {
            dungeon.specialLevels[id] = wire;
            dungeon.specialLevelOrder.push(id);
        }
    });
}

const UNTENDED_SHOP = 13;
function transferOverview(env, {knowledge, extensions}, branchPointers, importing) {
    const {memory, globals:{svd, svm}} = env;
    const overviewOrder = Object.keys(knowledge.levelOverview ?? {}).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
    const altarAlignments = [null, 'chaotic', 'neutral', 'lawful'];
    transferChain(env, importing, svm, 'mapseenchn', 'struct mapseen', overviewOrder, (item, index) => {
        const id = importing ? index : levelId(env, item.lev);
        const wire = importing ? knowledge.levelOverview[id] : {level:id, features:{}, flags:{}};
        record(item.feat, wire.features, overviewFields, importing);
        record(item.flags, wire.flags, memoryFlags, importing);
        // A replacement floor is solved when its module completion state says so (extensions/API.md),
        // which is what #overview shows; native sokosolved only tracks the Sokoban boulder rules.
        const floor = !importing && item.lev.dnum === svd.dungeon_topology.d_sokoban_dnum
            && extensionFloor(env, item.lev.dlevel);
        if (floor?.solved) wire.flags.sokobanSolved = true;
        else if (floor) delete wire.flags.sokobanSolved;
        transferCemetery(env, importing, item, 'final_resting_place', wire, 'finalRestingPlaces', extensions ?? {}, id);
        if (importing) {
            transferLevel(env, item.lev, wire, 'level', true);
            item.br = branchPointers.get(wire.knownBranch) ?? 0;
        } else if (item.br) wire.knownBranch = 'branch:' + item.br.id;
        transferName(memory, item, 'custom', wire, 'customName', importing);
        if (importing) {
            item.custom_lth = item.custom ? memory.strlen(Number(item.custom)) : 0;
            item.feat.msalign = altarAlignments.indexOf(wire.features.altarAlignment ?? null);
            const shop = wire.features.shopType;
            item.feat.shoptype = shop === 'untended' ? UNTENDED_SHOP : shop ? enumIndex('roomType', shop) : 0;
            for (const room of wire.rooms ?? []) record(item.msrooms[Number(room.room.slice(5))], room, roomMemoryFields, true);
        } else {
            if (item.feat.msalign) wire.features.altarAlignment = altarAlignments[item.feat.msalign];
            const type = item.feat.shoptype;
            if (type) wire.features.shopType = type === UNTENDED_SHOP ? 'untended' : enumKey('roomType', type);
            for (let i = 0; i < item.msrooms.length; i++) if (item.msrooms[i].seen || item.msrooms[i].untended) {
                const room = {room:'room:' + i};
                record(item.msrooms[i], room, roomMemoryFields, false);
                (wire.rooms ??= []).push(room);
            }
            knowledge.levelOverview[id] = wire;
        }
    });
}

// The PlayerIdentity record. Player flags use alignment indices, unlike the
// signed alignment values on the hero.
const pets = new Map([['kitten', 'c'], ['little dog', 'd'], ['pony', 'h']]);
const playerFields = {choices: {role:['initrole', 'role'], race:['initrace', 'race'], gender:['female', 'gender'], initialGender:['initgend', 'gender']}};
export function transferPlayer(env, globals, saved) {
    const flags = globals.flags, ident = globals.svp, pet = globals.gp, player = saved?.player ?? {};
    record(flags, player, playerFields, saved);
    if (saved) {
        flags.initalign = enums.alignment.find(entry => entry.key === player.alignment).cIndex;
        flags.pantheon = enumIndex('pantheon', saved.gameplayFlags.selectedPantheon);
        flags.moonphase = env.invoke('phase_of_the_moon');
        flags.friday13 = env.invoke('friday_13th');
    } else player.alignment = enums.alignment.find(entry => entry.cIndex === flags.initalign).key;
    // Startup bytes survive when they decode to the saved name, even as truncated UTF-8.
    function name(key, target) {
        const original = env.memory.readString(target.address);
        if (!saved) player[key] = decodeNativeText(original);
        else {
            const bytes = nativeSpelling(player[key], original);
            if (bytes !== original) env.memory.writeString(target.address, bytes);
        }
    }
    name('name', ident.plname);
    name('fruitName', ident.pl_fruit);
    name('dogName', globals.gd.dogname);
    name('catName', globals.gc.catname);
    name('horseName', globals.gh.horsename);
    if (saved) {
        // Monster names on every level can refer back to the starting pet.
        const {startingPet, startingPetSpecies} = saved.commandContext;
        globals.svc.context.startingpet_mid = entityNumber(startingPet, 'monster');
        globals.svc.context.startingpet_typ = startingPetSpecies ? typeIndex(env, 'monster', startingPetSpecies) : -1;
        const {leaderGender, nemesisGender} = saved.progress.quest;
        env.invoke('role_init', {leader:enumIndex('gender', leaderGender), nemesis:enumIndex('gender', nemesisGender)});
        env.invoke('hack_artifacts');
    }
    name('characterCode', ident.pl_character);
    if (!saved) {
        for (const [key, code] of pets) if (code.charCodeAt(0) === pet.preferred_pet) player.preferredPet = key;
    } else if (player.preferredPet) pet.preferred_pet = pets.get(player.preferredPet).charCodeAt(0);
    else if (pet.preferred_pet !== 'n'.charCodeAt(0)) pet.preferred_pet = 0;
    return player;
}
