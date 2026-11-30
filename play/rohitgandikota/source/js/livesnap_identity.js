// phase2/state/FIELDS.md 4.2, 4.3, 4.5 and 4.6. These projections use native
// owners, not an imported-record cache. Project before committing any owner.
import { requireNative, nativeInteger, wireInteger, nativeText, wireText } from './livesnap_native.js';
import { allopt, iflag_boolean_options } from './options.js';
import { reset_commands, bind_key, cmd_from_func, key2txt } from './cmd.js';
import { extcmdlist, EXTCMD_FLAGS } from './extcmd_data.js';
import { regex_init, regex_compile, regex_error_desc } from './posixregex.js';
import { roles, races, aligns } from './role_data.js';
import { mons, MFLAGS, MSOUND } from './monst_data.js';
import { ONAMES, SKILLS } from './objects_data.js';
import { def_oc_syms } from './drawing_data.js';

// Most JS option owners use the option name rather than the C struct member.
const boolOptions = {
    acoustics: 'acoustics', autoDig: 'autodig', autoQuiver: 'autoquiver',
    autoOpen: 'autoopen', mailEnabled: 'mail', bonesEnabled: 'bones',
    confirmTameAttack: 'confirm', helpEnabled: 'help', tipsEnabled: 'tips',
    tutorialEnabled: 'tutorial', ignoreInterrupts: 'ignintr',
    insuranceCheckpoint: 'checkpoint', constantInventoryLetters: 'fixinv',
    mentionDecor: 'mention_decor', mentionWalls: 'mention_walls', timedDelay: 'timed_delay',
    pickup: 'autopickup', pickupStolen: 'pickup_stolen', pickupThrown: 'pickup_thrown',
    pushOldWeapon: 'pushweapon', quickFarsight: 'quick_farsight', restOnSpace: 'rest_on_space',
    safePet: 'safe_pet', safeWait: 'safe_wait', armorStatus: 'armorstatus',
    darkRoom: 'dark_room', goldUsesUnknownClass: 'goldX', implicitUncursed: 'implicit_uncursed',
    litCorridor: 'lit_corridor', showExperience: 'showexp', showScore: 'showscore',
    showVersion: 'showvers', silentBell: 'silent', sortInventory: 'sortpack',
    sparkleEffects: 'sparkle', standoutMore: 'standout', terrainStatus: 'terrainstatus',
    showTime: 'time', tombstone: 'tombstone', verboseCombat: 'verbose', weaponStatus: 'weaponstatus',
    showHeroAsRace: 'showrace', travelCommandEnabled: 'travel',
    commandAssistance: 'cmdassist', fireAssist: 'fireassist', autoDescribe: 'autodescribe',
    statusUpdates: 'status_updates', accessibleMessages: 'accessiblemsg',
    combineMetaEscape: 'altmeta', eightBitInput: 'eight_bit_tty', extendedCommandMenu: 'extmenu',
    inventorySelectionMenus: 'force_invmenu', locationCommandMenu: 'herecmd_menu',
    queryMenus: 'query_menu', popupDialogs: 'popup_dialog', showDamageMessages: 'showdamage',
    showPriceQuotes: 'price_quotes', announceMonsterSpots: 'spot_monsters',
    announceMonsterMovement: 'mon_movement', announceMapChanges: 'mention_map',
};
const optionDefaults = new Map(allopt.filter(o => o.type === 'BoolOpt').map(o => [o.name, o.initval === 'On']));
const flagNumbers = {
    pileLimit: ['pile_limit', 5], scoreListTop: ['end_top', 3], scoreListAround: ['end_around', 2],
};
const flagBits = {
    paranoidConfirmations: ['paranoia_bits', 0xC20], versionComponents: ['versinfo', 1],
    autoUnlockActions: ['autounlock', 2],
};
const enumFlags = {
    pickupBurden: ['pickup_burden', 'burden', 2],
    vanquishedSort: ['vanq_sortmode', 'vanquishedSort', 0],
    discoverySort: ['discosort', 'discoverySort', 'o', ['o', 's', 'c', 'a']],
    lootSort: ['sortloot', 'lootSort', 'l', ['n', 'l', 'f']],
    menuStyle: ['menu_style', 'menuStyle', 2], runDisplayMode: ['runmode', 'runDisplayMode', 1],
};
const disclosureFields = ['inventory', 'attributes', 'vanquished', 'genocided', 'conduct', 'overview'];
const disclosureValues = ['never', 'always', 'prompt yes', 'prompt no', 'always choose order', 'prompt choose order'];
const disclosureChars = '-+yn#?';
const layouts = ['vi', 'vi with y-z swap', 'numeric keypad', 'numeric keypad with pc compatibility',
    'phone keypad', 'phone keypad with pc compatibility'];
const menuInverts = ['toggle every row', 'skip protected rows when selecting', 'never toggle protected rows'];
const previousMessages = ['single message', 'combination', 'full history', 'reversed history'];
const messageActions = ['show', 'suppress repeats', 'hide', 'stop for acknowledgement'];
const petKeys = { d: 'little dog', c: 'kitten', h: 'pony' };
const defaultOrder = [12, 5, 2, 3, 7, 9, 10, 8, 4, 11, 6, 13, 14, 15, 16];

const check = (ok, path, reason) => requireNative(ok, `global.${path}`, reason);
function index(values, key, path) {
    const n = values.indexOf(key);
    check(n >= 0, path, 'unknown value'); return n;
}
function at(values, n, path) {
    check(Number.isInteger(n) && values[n] !== undefined, path, 'unknown native value'); return values[n];
}
function enumIndex(registry, kind, key) {
    const rows = registry.enums[kind], row = rows.find(r => r.key === key);
    check(row, kind, 'unknown type'); return row.cIndex ?? rows.indexOf(row);
}
function enumKey(registry, kind, n) {
    const rows = registry.enums[kind], row = rows.find((r, i) => (r.cIndex ?? i) === n);
    check(row, kind, 'unknown native type'); return row.key;
}
function optionLocation(name) {
    return [iflag_boolean_options.has(name) ? 'iflags' : 'flags',
        name === 'safe_pet' ? 'safe_dog' : name === 'eight_bit_tty' ? 'wc_eight_bit_input' : name];
}
function boolOption(root, name) {
    const [owner, field] = optionLocation(name);
    const value = root[owner]?.[field];
    check(optionDefaults.has(name), name, 'option has no compiled default');
    return value === undefined ? optionDefaults.get(name) : !!value;
}
function commandDefault(cmd) {
    // C parseautocomplete toggles AUTOCOMP_ADJ when the default changes.
    return !!(cmd.flags & EXTCMD_FLAGS.AUTOCOMPLETE) !== !!(cmd.flags & EXTCMD_FLAGS.AUTOCOMP_ADJ);
}
function commandText(bind) {
    return bind?.cmd ? bind.cmd.ef_txt + (bind.param ? `(${wireText(bind.param, 'command parameter')})` : '') : 'nothing';
}
function keyByte(key) {
    const special = { '<space>': 32, '<enter>': 10, '<esc>': 27, '<del>': 127 };
    if (Object.hasOwn(special, key)) return special[key];
    let meta = 0;
    if (key.startsWith('M-')) { meta = 128; key = key.slice(2); }
    if (/^\^[@A-Z[\]\\^_?]$/.test(key))
        return meta | (key[1] === '?' ? 127 : key.charCodeAt(1) & 31);
    check(/^[!-~]$/.test(key), 'flags.commandBindings.key', 'unknown portable key spelling');
    return meta | key.charCodeAt(0);
}
function validatedBindings(bindings) {
    const keys = new Set();
    return bindings.map(binding => {
        const key = keyByte(binding.key), text = binding.command;
        check(key && !keys.has(key), 'flags.commandBindings', 'duplicate or zero key'); keys.add(key);
        const match = /^([^()]+)(?:\(([^()]*)\))?$/.exec(text);
        check(match, 'flags.commandBindings', 'invalid command parameter form');
        const cmd = extcmdlist.find(c => c.ef_txt === match[1] && !(c.flags & EXTCMD_FLAGS.INTERNALCMD));
        check((text === 'nothing') || cmd, 'flags.commandBindings', 'unknown canonical command');
        const wants = !!(cmd?.flags & EXTCMD_FLAGS.CMD_PARAM);
        check(wants ? !!match[2] && nativeText(match[2]).length <= 30 : match[2] === undefined,
              'flags.commandBindings', 'unsupported or missing command parameter');
        return { key, text };
    });
}
function makeCommands(flags, iflags, bindings = []) {
    const owner = { flags, iflags };
    reset_commands(true, owner);
    reset_commands(false, owner);
    for (const bind of bindings) bind_key(bind.key, bind.text, true, owner);
    owner.Cmd.extcmd_char = cmd_from_func('#', owner);
    return owner.Cmd;
}
function compileRules(rules, message) {
    return rules.map(rule => {
        const regex = regex_init(), pattern = nativeText(rule.pattern);
        check(!pattern.includes('\0'), 'flags.rules', 'NUL pattern is unsupported');
        check(regex_compile(Uint8Array.from(pattern, c => c.charCodeAt(0)), regex),
              'flags.rules', regex_error_desc(regex));
        return message ? { pattern, regex, msgtype: index(messageActions, rule.action, 'flags.messageRules') }
            : { pattern, regex, grab: index(['never pick up', 'always pick up'], rule.action, 'flags.autopickupExceptions') === 1 };
    });
}

// No callbacks, display, randomness, or assignments to the live game here.
// launch is the native result of initializing the agreed immutable RC.
export function projectIdentityState(global, registry, launch) {
    const { identity: id, time, player, gameplayFlags: saved } = global;
    check(launch, 'player', 'native launch options are required');
    check(id.nextLightSource === id.nextEntity, 'identity.nextLightSource', 'anonymous light allocation is unsupported');
    check(time.turnSequence === time.moves, 'time.turnSequence', 'this native engine uses moves as its turn sequence');
    check(time.elapsedSimulationSeconds === '0' && time.realTimeSeconds === '0', 'time', 'Phase Two requires a pinned clock');
    const root = { gameId: id.gameId, context: { ident: nativeInteger(id.nextEntity, 'nextEntity') },
        timer_id: nativeInteger(id.nextTimer, 'nextTimer'), branch_id: nativeInteger(id.nextDungeonBranch, 'nextDungeonBranch'),
        hero_seq: nativeInteger(id.heroSequence, 'heroSequence'), moves: nativeInteger(time.moves, 'moves'),
        ubirthday: Date.parse(time.birthDatetime) / 1000, flags: {}, iflags: {}, svp: {},
    };
    check(root.context.ident > 0 && root.context.ident <= 0xffffffff, 'identity.nextEntity', 'native identity is outside uint32');
    check(root.timer_id > 0 && root.branch_id >= 0 && root.branch_id <= 0x7fffffff
        && root.hero_seq >= 0 && root.moves >= 0, 'identity', 'invalid native counter');
    check(Number.isSafeInteger(root.ubirthday) && new Date(root.ubirthday * 1000).toISOString().replace('.000Z', 'Z') === time.birthDatetime,
          'time.birthDatetime', 'noncanonical birth instant');
    check(player.gameSeed === String(launch.currentSeed), 'player.gameSeed', 'seed disagrees with launch');
    root.currentSeed = launch.currentSeed;
    root.plname = nativeText(player.name); root.pl_character = nativeText(player.characterCode);
    for (const [wire, field] of [['role', 'initrole'], ['race', 'initrace'], ['initialGender', 'initgend'], ['alignment', 'initalign']])
        root.flags[field] = enumIndex(registry, wire === 'initialGender' ? 'gender' : wire, player[wire]);
    check(['male', 'female'].includes(player.gender), 'player.gender', 'native female flag is binary');
    check(root.flags.initgend < 2, 'player.initialGender', 'native starting gender is binary');
    root.flags.female = player.gender === 'female';
    const poly = global.hero?.polymorph;
    if (poly && poly.currentSpecies !== poly.baseSpecies)
        check(poly.savedHumanGender === player.gender, 'player.gender', 'distinct active polymorph gender has no unambiguous wire field');
    root.pantheon = enumIndex(registry, 'pantheon', saved.selectedPantheon);
    root.urole = { ...roles[root.flags.initrole] }; root.urace = races[root.flags.initrace];
    check(root.urole.name && root.urace, 'player', 'native role/race is unavailable');
    if (!root.urole.lgod)
        for (const field of ['lgod', 'ngod', 'cgod']) root.urole[field] = roles[root.pantheon][field];
    root.preferred_pet = launch.preferred_pet || '\0';
    check((petKeys[root.preferred_pet] ?? null) === player.preferredPet, 'player.preferredPet', 'pet preference disagrees with native launch');
    for (const [wire, field] of [['dogName', 'dogname'], ['catName', 'catname'], ['horseName', 'horsename']]) {
        check(wireText(launch[field] || '', field) === player[wire], `player.${wire}`, 'pet name disagrees with native launch');
        root[field] = nativeText(player[wire]);
    }
    root.svp.pl_fruit = nativeText(player.fruitName);
    root.flags.legacy = launch.flags?.legacy ?? true;
    for (const [wire, option] of Object.entries(boolOptions)) {
        const [owner, field] = optionLocation(option); root[owner][field] = saved[wire];
    }
    root.wizard = saved.debugMode; root.discover = saved.exploreMode;
    root.flags.beginner = saved.beginner; root.flags.end_own = saved.showOwnScores;
    root.flags.made_fruit = saved.fruitCreated; root.flags.dropped_nopick = !saved.pickupDropped;
    // These existing gameplay readers use C spellings unlike the option UI.
    root.flags.travelcmd = saved.travelCommandEnabled;
    root.iflags.force_invmenu = saved.inventorySelectionMenus;
    for (const [wire, [field]] of Object.entries(flagNumbers)) root.flags[field] = nativeInteger(saved[wire], wire);
    for (const [wire, [field]] of Object.entries(flagBits)) {
        const n = nativeInteger(saved[wire], wire);
        check(n >= 0 && n <= 0xffffffff, `flags.${wire}`, 'native option bitset is outside uint32'); root.flags[field] = n;
    }
    for (const [wire, [field, kind, , nativeValues]] of Object.entries(enumFlags)) {
        const n = enumIndex(registry, kind, saved[wire]); root.flags[field] = nativeValues ? nativeValues[n] : n;
    }
    root.flags.lootabc = saved.lootLetterStyle === 'a/b/c';
    check(['a/b/c', 'object/inventory/both'].includes(saved.lootLetterStyle), 'flags.lootLetterStyle', 'unknown native loot style');
    check(saved.suppressAlertsBefore === '' || /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(saved.suppressAlertsBefore)
        && saved.suppressAlertsBefore !== '0.0.0', 'flags.suppressAlertsBefore', 'noncanonical version');
    root.flags.suppress_alert = saved.suppressAlertsBefore;
    root.flags.inv_order = saved.inventoryClassOrder.map(key => enumIndex(registry, 'objectClass', key));
    root.flags.pickup_types = saved.pickupClasses.map(key => def_oc_syms[enumIndex(registry, 'objectClass', key)]).join('');
    root.flags.end_disclose = disclosureFields.map((field, i) => {
        const n = index(disclosureValues, saved.disclosurePolicy[field], `flags.disclosurePolicy.${field}`);
        check(n < 4 || i === 2 || i === 3, 'flags.disclosurePolicy', 'ordering applies only to vanquished/genocided');
        return disclosureChars[n];
    }).join('');
    const layout = index(layouts, saved.directionKeyLayout, 'flags.directionKeyLayout');
    root.iflags.num_pad = layout >= 2; root.iflags.num_pad_mode = layout < 2 ? layout : layout - 2;
    root.iflags.menuinvertmode = index(menuInverts, saved.menuInvertBehavior, 'flags.menuInvertBehavior');
    root.iflags.prevmsg_window = 'scfr'[index(previousMessages, saved.previousMessageDisplay, 'flags.previousMessageDisplay')];
    check(saved.messageHistoryLimit >= 20 && saved.messageHistoryLimit <= 128, 'flags.messageHistoryLimit', 'tty capacity must be normalized');
    root.iflags.msg_history = saved.messageHistoryLimit;
    root.apelist = compileRules(saved.autopickupExceptions, false); root.plinemsg_types = compileRules(saved.messageRules, true);
    const bindings = validatedBindings(saved.commandBindings);
    const overrides = new Map();
    for (const override of saved.commandAutocompletions) {
        const cmd = extcmdlist.find(c => c.ef_txt === override.command);
        check(cmd && !overrides.has(override.command), 'flags.commandAutocompletions', 'unknown or duplicate command');
        check(typeof override.enabled === 'boolean', 'flags.commandAutocompletions', 'enabled must be boolean');
        overrides.set(override.command, override.enabled);
    }
    const autocomplete = extcmdlist.map(cmd => {
        const initial = commandDefault(cmd), enabled = overrides.get(cmd.ef_txt) ?? initial;
        return (enabled ? EXTCMD_FLAGS.AUTOCOMPLETE : 0) | (initial !== enabled ? EXTCMD_FLAGS.AUTOCOMP_ADJ : 0);
    });
    root.Cmd = makeCommands(root.flags, root.iflags, bindings);
    // C role_init's deterministic table edits, excluding all quest gender draws.
    const { M2_PEACEFUL, M2_NASTY, M2_STALK, M2_HOSTILE, M3_CLOSE, M3_WANTSARTI, M3_WAITFORU } = MFLAGS;
    const align = aligns[root.flags.initalign].value * 3, roleFixups = [];
    for (const [kind, n] of [['leader', root.urole.ldrnum], ['guardian', root.urole.guardnum], ['nemesis', root.urole.neminum]]) {
        if (n < 0) continue;
        const pm = mons[n], patch = kind === 'nemesis' ? {}
            : { mflags2: pm.mflags2 | M2_PEACEFUL, maligntyp: align };
        if (kind === 'leader') Object.assign(patch, { msound: MSOUND.MS_LEADER, mflags3: pm.mflags3 | M3_CLOSE });
        if (kind === 'nemesis') Object.assign(patch, { msound: MSOUND.MS_NEMESIS,
            mflags2: (pm.mflags2 & ~M2_PEACEFUL) | M2_NASTY | M2_STALK | M2_HOSTILE,
            mflags3: (pm.mflags3 & ~M3_CLOSE) | M3_WANTSARTI | M3_WAITFORU });
        roleFixups.push({ index: n, patch });
    }
    return { root, autocomplete, roleFixups,
        lightSkill: player.role === 'priest' ? SKILLS.P_CLERIC_SPELL : SKILLS.P_DIVINATION_SPELL };
}

// Commit only at the parent's quiescent boundary, after all components validate.
// Message-ring allocation belongs to the separate history installer.
export function installIdentityState(target, staged) {
    const { root, autocomplete, roleFixups, lightSkill } = staged;
    check(target.objects?.[ONAMES.SPE_LIGHT] && roleFixups.every(f => target.mons?.[f.index]), 'player', 'native tables must be installed first');
    for (const key of ['flags', 'iflags', 'context', 'svp']) Object.assign(target[key] ||= {}, root[key]);
    for (const [key, value] of Object.entries(root))
        if (!['flags', 'iflags', 'context', 'svp'].includes(key)) target[key] = value;
    for (const { index, patch } of roleFixups) Object.assign(target.mons[index], patch);
    target.objects[ONAMES.SPE_LIGHT].oc_skill = target.objects[ONAMES.SPE_LIGHT].oc_subtyp = lightSkill;
    for (let i = 0; i < extcmdlist.length; i++)
        extcmdlist[i].flags = (extcmdlist[i].flags & ~(EXTCMD_FLAGS.AUTOCOMPLETE | EXTCMD_FLAGS.AUTOCOMP_ADJ)) | autocomplete[i];
}

export function captureIdentityState(root, registry, gameId = root.gameId) {
    check(typeof gameId === 'string' && gameId.length, 'identity.gameId', 'host family identity is required');
    const flags = {}, f = root.flags || {}, iflags = root.iflags || {};
    for (const [wire, option] of Object.entries(boolOptions)) flags[wire] = boolOption(root, option);
    flags.debugMode = !!root.wizard; flags.exploreMode = !!root.discover;
    flags.beginner = f.beginner ?? true; flags.showOwnScores = !!f.end_own;
    flags.fruitCreated = !!f.made_fruit; flags.pickupDropped = !boolOption(root, 'dropped_nopick');
    flags.travelCommandEnabled = f.travelcmd === undefined ? boolOption(root, 'travel') : !!f.travelcmd;
    flags.inventorySelectionMenus = iflags.force_invmenu === undefined ? boolOption(root, 'force_invmenu') : !!iflags.force_invmenu;
    for (const [wire, [field, initial]] of Object.entries(flagNumbers)) flags[wire] = nativeInteger(f[field] ?? initial, wire);
    for (const [wire, [field, initial]] of Object.entries(flagBits)) flags[wire] = wireInteger(f[field] ?? initial, wire);
    for (const [wire, [field, kind, initial, nativeValues]] of Object.entries(enumFlags)) {
        const value = f[field] ?? initial;
        flags[wire] = enumKey(registry, kind, nativeValues ? index(nativeValues, value, wire) : value);
    }
    flags.selectedPantheon = enumKey(registry, 'pantheon', root.pantheon);
    flags.suppressAlertsBefore = f.suppress_alert || '';
    flags.lootLetterStyle = f.lootabc ? 'a/b/c' : 'object/inventory/both';
    flags.inventoryClassOrder = (f.inv_order || defaultOrder).map(n => enumKey(registry, 'objectClass', n));
    flags.pickupClasses = [...(f.pickup_types || '')].map(c => enumKey(registry, 'objectClass', def_oc_syms.indexOf(c)));
    flags.disclosurePolicy = {};
    for (let i = 0; i < disclosureFields.length; i++) {
        const n = disclosureChars.indexOf((f.end_disclose || 'nnnnnn')[i]);
        check(n >= 0 && (n < 4 || i === 2 || i === 3), 'flags.disclosurePolicy', 'invalid native disclosure');
        flags.disclosurePolicy[disclosureFields[i]] = disclosureValues[n];
    }
    const cmd = root.Cmd;
    check(cmd?.cmdbinds, 'flags.commandBindings', 'native commands have not been initialized');
    flags.directionKeyLayout = layouts[cmd.num_pad ? 2 + (cmd.pcHack_compat ? 1 : 0) + (cmd.phone_layout ? 2 : 0) : cmd.swap_yz ? 1 : 0];
    flags.menuInvertBehavior = at(menuInverts, iflags.menuinvertmode ?? 1, 'flags.menuInvertBehavior');
    flags.previousMessageDisplay = at(previousMessages, 'scfr'.indexOf(iflags.prevmsg_window ?? 's'), 'flags.previousMessageDisplay');
    flags.messageHistoryLimit = iflags.msg_history ?? 20;
    flags.autopickupExceptions = (root.apelist || []).map(r => ({ pattern: wireText(r.pattern, 'apelist'), action: r.grab ? 'always pick up' : 'never pick up' }));
    flags.messageRules = (root.plinemsg_types || []).map(r => ({ pattern: wireText(r.pattern, 'plinemsg_types'), action: at(messageActions, r.msgtype, 'flags.messageRules') }));
    const baseline = makeCommands({ rest_on_space: flags.restOnSpace }, {
        num_pad: cmd.num_pad, num_pad_mode: cmd.num_pad ? (cmd.pcHack_compat ? 1 : 0) + (cmd.phone_layout ? 2 : 0) : cmd.swap_yz ? 1 : 0,
    });
    // The wire has current overrides, not C's hidden direction/space backups.
    // Reject those extra states instead of silently losing a future binding.
    const space = cmd.cmdbinds.find(b => b.key === 32)?.cmd;
    check(!cmd.unrestonspace || cmd.unrestonspace === space, 'flags.commandBindings',
        'a hidden rest-on-space binding is not representable');
    check((cmd.back_dir_cmd || []).every((b, i) => b.key === baseline.back_dir_cmd[i]?.key
        && (b.cmd?.ef_txt ?? null) === (baseline.back_dir_cmd[i]?.cmd?.ef_txt ?? null)),
        'flags.commandBindings', 'a hidden direction binding is not representable');
    const byKey = new Map(cmd.cmdbinds.map(b => [b.key, b]));
    const defaults = new Map(baseline.cmdbinds.map(b => [b.key, b]));
    flags.commandBindings = [];
    for (const key of [...new Set([...byKey.keys(), ...defaults.keys()])].sort((a, b) => a - b))
        if (commandText(byKey.get(key)) !== commandText(defaults.get(key)))
            flags.commandBindings.push({ key: key2txt(key), command: commandText(byKey.get(key)) });
    flags.commandAutocompletions = extcmdlist.filter(c => c.flags & EXTCMD_FLAGS.AUTOCOMP_ADJ)
        .map(c => ({ command: c.ef_txt, enabled: !!(c.flags & EXTCMD_FLAGS.AUTOCOMPLETE) }));
    const role = root.urole || roles[f.initrole];
    check(role, 'player.role', 'selected role is missing');
    check(['d', 'c', 'h', 'n', '\0', undefined, ''].includes(root.preferred_pet),
          'player.preferredPet', 'unknown native pet preference');
    if (root.u && root.u.umonnum !== root.u.umonster)
        check(!!root.u.mfemale === !!f.female, 'player.gender', 'distinct active polymorph gender has no unambiguous wire field');
    const player = { name: wireText(root.plname, 'player.name'), role: enumKey(registry, 'role', f.initrole),
        race: enumKey(registry, 'race', f.initrace), gender: f.female ? 'female' : 'male',
        initialGender: enumKey(registry, 'gender', f.initgend), alignment: enumKey(registry, 'alignment', f.initalign),
        characterCode: wireText(root.pl_character ?? role.name.m, 'player.characterCode'), preferredPet: petKeys[root.preferred_pet] ?? null,
        dogName: wireText(root.dogname || '', 'player.dogName'), catName: wireText(root.catname || '', 'player.catName'),
        horseName: wireText(root.horsename || '', 'player.horseName'), fruitName: wireText(root.svp?.pl_fruit, 'player.fruitName'),
        gameSeed: String(root.currentSeed),
    };
    return { identity: { gameId, nextEntity: wireInteger(root.context.ident, 'nextEntity'), nextTimer: wireInteger(root.timer_id ?? 1, 'nextTimer'),
        nextLightSource: wireInteger(root.context.ident, 'nextLightSource'), nextDungeonBranch: wireInteger(root.branch_id, 'nextDungeonBranch'),
        heroSequence: wireInteger(root.hero_seq, 'heroSequence') },
    time: { moves: wireInteger(root.moves, 'moves'), turnSequence: wireInteger(root.moves, 'turnSequence'), elapsedSimulationSeconds: '0', realTimeSeconds: '0',
        birthDatetime: new Date(root.ubirthday * 1000).toISOString().replace('.000Z', 'Z') }, player, gameplayFlags: flags };
}
