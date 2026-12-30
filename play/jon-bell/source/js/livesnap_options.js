// Player identity, time, counters, gameplay options and command bindings.
import * as C from './livesnap_codecs.js';
import { listNodes } from './runtime.js';
import { regcomp } from './posixregex.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import * as Commands from './cmd.js';
import { txt2key } from './options.js';
import { def_oc_syms_chars } from './drawing.js';

// ── 4.2-4.5 identity, time, player ─────────────────────────────────────────
// Note: `identity.gameId` is added by js/livesnap.js `globalDocument()` from `ctx.gameId`
// (`game._livesnapGameId ?? 'game:'+seed+':'+datetime`) and restored from `manifest.gameId`.
export const IDENTITY = C.fieldsOf(C.int64, {
    nextEntity: "context.ident",
    nextTimer: ["svt.timer_id", C.nativeDefault(C.int64, 1)],
    nextLightSource: ["_livesnapNextLightSource", {
        enc: (next, ctx, state) => C.int64.enc(Math.max(next ?? 0, state.context.ident)),
        dec: C.int64.dec,
    }],
    nextDungeonBranch: ["context.branch_id", {
        enc: (allocated, ctx, state) => String(allocated ?? state._dungeon_branches.length),
        dec: C.int64.dec,
    }],
    heroSequence: "hero_seq",
});
const MS_PER_SECOND = 1000;
export const TIME = C.fields({
    moves: C.int64,
    turnSequence: ["moves", C.derived(C.int64.enc)],
    elapsedSimulationSeconds: ["", C.constant('0')],
    birthDatetime: ["u.ubirthday", {
        enc: seconds => new Date(seconds * MS_PER_SECOND).toISOString().replace('.000', ''),
        dec: wire => Date.parse(wire) / MS_PER_SECOND,
    }],
    realTimeSeconds: ["urealtime.realtime", C.int64],
});
const nethackrcPetType = C.choicePairs([[null, undefined], ['little dog', 'd'], ['kitten', 'c'], ['pony', 'h']]);
const HERO_BASE_ORIGINAL_ALIGNMENT = "u.ualignbase.1";
export const PLAYER = C.fieldsOf(C.nativeText, {
    name: "plname",
    role: ["flags.initrole", C.vocabulary.role],
    race: ["flags.initrace", C.vocabulary.race],
    gender: ["flags.female", C.vocabulary.gender],
    initialGender: ["flags.initgend", C.vocabulary.gender],
    alignment: [HERO_BASE_ORIGINAL_ALIGNMENT, C.vocabulary.alignment],
    characterCode: ["pl_character", C.text],
    preferredPet: ["preferred_pet", C.withFallback(nethackrcPetType, null), null],
    dogName: "flags.dogname",
    catName: "flags.catname",
    horseName: "flags.horsename",
    fruitName: "pl_fruit",
    gameSeed: ["currentSeed", C.int64],
});

// ── 4.6 GameplayFlags ──────────────────────────────────────────────────────
const objectClass = C.vocabulary.objectClass;
const DISCLOSURE_MODES = [
    ['never', '-'],
    ['always', '+'],
    ['prompt yes', 'y'],
    ['prompt no', 'n'],
    ['always choose order', '#'],
    ['prompt choose order', '?'],
];
const DISCLOSE = C.choicePairs(DISCLOSURE_MODES);
const DISCLOSURE_FIELDS = ['inventory', 'attributes', 'vanquished', 'genocided', 'conduct', 'overview'];
const disclosurePolicy = {
    enc: letters => Object.fromEntries(DISCLOSURE_FIELDS.map((field, i) => [
        field,
        DISCLOSE.enc(letters === 'none' ? '-' : letters?.[i] ?? 'n')
    ])),
    dec: wire => DISCLOSURE_FIELDS.map(field => DISCLOSE.dec(wire[field])).join(''),
};
const DIRECTION_KEY_LAYOUTS = [
    { key: 'vi', num_pad: false, num_pad_mode: 0 },
    { key: 'vi with y-z swap', num_pad: false, num_pad_mode: 1 },
    { key: 'numeric keypad', num_pad: true, num_pad_mode: 0 },
    { key: 'numeric keypad with pc compatibility', num_pad: true, num_pad_mode: 1 },
    { key: 'phone keypad', num_pad: true, num_pad_mode: 2 },
    { key: 'phone keypad with pc compatibility', num_pad: true, num_pad_mode: 3 },
];
const directionKeyLayout = {
    enc: iflags => DIRECTION_KEY_LAYOUTS.find(layout =>
        layout.num_pad === Boolean(iflags.num_pad)
        && layout.num_pad_mode === (iflags.num_pad_mode | 0))?.key,
    dec: (wire, ctx, state, iflags) => {
        const entry = DIRECTION_KEY_LAYOUTS.find(layout => layout.key === wire);
        iflags.num_pad = entry.num_pad;
        iflags.num_pad_mode = entry.num_pad_mode;
    },
};
const MENU_INVERT_BEHAVIORS = [
    "toggle every row",
    "skip protected rows when selecting",
    "never toggle protected rows",
];

/** The four rule lists of an options file, each in the order the game tests it (newest rule first). */
// Launch, preflight and restore all use GNU ERE, independent of tty state.
const pattern = {
    enc: rule => C.nativeText.enc(rule.pattern),
    dec: (wire, ctx, rule) => {
        rule.pattern = C.nativeText.dec(wire);
        rule.regex = regcomp(rule.pattern);
    },
};
const AUTOPICKUP_EXCEPTION = C.fields({
    pattern: ["", pattern],
    action: ["grab", C.choicePairs([["always pick up", true], ["never pick up", false]])],
});
const messageRule = C.record({
    pattern: ["", pattern],
    action: ["type", C.choicePairs([
        ["show", "show"], ["hide", "hide"],
        ["stop for acknowledgement", "stop"], ["suppress repeats", "norep"],
    ])],
}, () => ({ type: null, regex: null }));
/** Rebuild the command table from the ruleset defaults, directionKeyLayout and restOnSpace. */
const AUTOCOMPLETE = 2, AUTOCOMP_ADJ = 8192;
function rebuildDefaultsWithLayoutAndRestOnSpace(state) {
    delete state._command_binding_statics;
    Commands.reset_commands(true);
    Commands.reset_commands(false);
}
/** BIND lines: non-default bindings and unbound default keys (cmd.c:2257), by key. */
const commandBindings = C.orderedSet({
    enc: state => {
        const list = listNodes(state.Cmd.cmdbinds), keys = new Set(list.map(binding => binding.key));
        const { Cmd, _command_binding_statics: saved } = state, flags = EXTCMDLIST.map(e => e.flags);
        let defaults;
        try {
            state.Cmd = {};
            rebuildDefaultsWithLayoutAndRestOnSpace(state);
            defaults = new Map(listNodes(state.Cmd.cmdbinds).map(b => [b.key, b]));
        } finally {
            state.Cmd = Cmd;
            if (saved === undefined) delete state._command_binding_statics;
            else state._command_binding_statics = saved;
            EXTCMDLIST.forEach((e, i) => { e.flags = flags[i]; });
        }
        return [
            ...list.filter(binding => {
                const def = defaults.get(binding.key);
                return binding.cmd
                    && (binding.cmd !== def?.cmd || binding.param !== def?.param);
            }).map(binding => [
                binding.key,
                binding.cmd.name + (binding.param ? `(${binding.param})` : '')
            ]),
            ...[...defaults.keys()]
                .filter(key => !keys.has(key))
                .map(key => [key, 'nothing']),
            ...Commands.spkeys_binds
                .filter(binding => binding.name && state.Cmd.spkeys[binding.nhkf] !== binding.key)
                .map(binding => [state.Cmd.spkeys[binding.nhkf], binding.name]),
        ].sort(([a], [b]) => a - b)
            .map(([key, command]) => ({ key: Commands.key2txt(key), command }));
    },
    dec: (wire, ctx, state) => {
        const launchKeys = listNodes(state.Cmd.cmdbinds).map(binding => binding.key);
        state.Cmd.cmdbinds = null;
        rebuildDefaultsWithLayoutAndRestOnSpace(state);
        for (const { key, command } of wire) {
            const byte = txt2key(key);
            // update_rest_on_space() rebinds <space> last, no longer as a user binding.
            if (!Commands.bind_specialkey(byte, command)) Commands.bind_key(byte, command, key !== '<space>');
        }
        // The options file already gave its keys their places in C's list. Later bindings stay at the head.
        const place = binding => launchKeys.indexOf(binding.key);
        state.Cmd.cmdbinds = C.linkList(listNodes(state.Cmd.cmdbinds).sort((a, b) => place(a) - place(b)));
        state._config_errors = [];
    },
}, '_livesnapCommandBindingOrder', row => txt2key(row.key));

/** AUTOCOMPLETE lines: the extended commands whose autocompletion is not the default (cmd.js parseautocomplete). */
const commandAutocompletions = C.orderedSet({
    enc: () => EXTCMDLIST.filter(command => command.flags & AUTOCOMP_ADJ)
        .map(({ name, flags }) => ({ command: name, enabled: !!(flags & AUTOCOMPLETE) })),
    dec: wire => {
        for (const { command, enabled } of wire) Commands.parseautocomplete(command, enabled);
    },
}, '_livesnapAutocompleteOrder', row => row.command);

const MAX_COMMAND_PARAMETER_LENGTH = 30;
const CMD_PARAM = 16384, INTERNALCMD = 64;
export const commandByName = name => EXTCMDLIST.find(e => e.name === name);
export function validateCommandOverrides(flags) {
    const boundKeys = new Set();
    for (const { key, command } of flags.commandBindings ?? []) {
        const code = txt2key(key);
        if (!/^(?:(?:M-)?(?:[ -~]|\^[!-~])|<(?:space|enter|esc|del)>)$/.test(key)
            || !code || boundKeys.has(code))
            C.refuse('invalid or duplicate command binding key');
        boundKeys.add(code);
        if (command === 'nothing' || Commands.spkeys_binds.some(binding => binding.name === command)) continue;
        const [, name, parameter] = /^([^()]+)(?:\((.+)\))?$/.exec(command) ?? [];
        const entry = EXTCMDLIST.find(e => e.name === name && !(e.flags & INTERNALCMD));
        if (!entry || (!(entry.flags & CMD_PARAM) && parameter !== undefined) || parameter?.length > MAX_COMMAND_PARAMETER_LENGTH)
            C.refuse(`invalid command binding ${command}`);
    }
    const commands = new Set();
    for (const { command } of flags.commandAutocompletions ?? []) {
        if (!commandByName(command) || commands.has(command)) C.refuse(`invalid autocomplete ${command}`);
        commands.add(command);
    }
}

/** options.c:3021: pray, trap and swim are confirmed unless the rc says otherwise. */
const PARANOID_PRAY = 32, PARANOID_SWIM = 1024, PARANOID_TRAP = 2048;
const AUTOUNLOCK_APPLY_KEY = 2;
const PARANOID_DEFAULT = PARANOID_PRAY | PARANOID_SWIM | PARANOID_TRAP;

const MAJOR_SHIFT = 24, MINOR_SHIFT = 16, PATCH_SHIFT = 8;
export const GAMEPLAY_FLAGS = [
    ...C.fieldsOf(C.bool, {
        autoDig: "autodig",
        autoQuiver: "autoquiver",
        beginner: true,
        debugMode: "debug",
        exploreMode: "explore",
        ignoreInterrupts: "ignintr",
        mentionDecor: "mention_decor",
        mentionWalls: "mention_walls",
        timedDelay: "nap",
        pickupDropped: ["nopick_dropped", C.nativeDefault({
            enc: value => !value,
            dec: wire => !wire,
        }, true), false],
        pickup: true,
        pushOldWeapon: "pushweapon",
        quickFarsight: "quick_farsight",
        restOnSpace: "rest_on_space",
        armorStatus: "armorstatus",
        goldUsesUnknownClass: "goldX",
        litCorridor: "lit_corridor",
        showOwnScores: "end_own",
        showExperience: "showexp",
        showScore: "showscore",
        showVersion: "showvers",
        standoutMore: "standout",
        terrainStatus: "terrainstatus",
        showTime: "time",
        weaponStatus: "weaponstatus",
        showHeroAsRace: "showrace",
        fruitCreated: "made_fruit",
    }, 'flags'),
    ...C.fieldsOf(C.nativeTrue, {
        acoustics: true,
        autoOpen: "autoopen",
        mailEnabled: "biff",
        bonesEnabled: "bones",
        confirmTameAttack: "confirm",
        helpEnabled: "help",
        tipsEnabled: "tips",
        tutorialEnabled: "tutorial",
        insuranceCheckpoint: "ins_chkpt",
        constantInventoryLetters: "invlet_constant",
        pickupStolen: "pickup_stolen",
        pickupThrown: "pickup_thrown",
        safePet: "safe_dog",
        safeWait: "safe_wait",
        darkRoom: "dark_room",
        implicitUncursed: "implicit_uncursed",
        silentBell: "silent",
        sortInventory: "sortpack",
        sparkleEffects: "sparkle",
        tombstone: true,
        verboseCombat: "verbose",
        travelCommandEnabled: "travelcmd",
    }, 'flags'),
    ...C.fields({
        paranoidConfirmations: ["paranoia_bits", C.nativeDefault(C.int64, PARANOID_DEFAULT), "0"],
        versionComponents: ["versinfo", C.nativeDefault(C.int64, 1)],
        autoUnlockActions: ["autounlock", C.nativeDefault(C.int64, AUTOUNLOCK_APPLY_KEY)],
        pileLimit: ["pile_limit", C.nativeDefault(C.int, 5)],
        scoreListTop: ["end_top", C.nativeDefault(C.int, 3)],
        scoreListAround: ["end_around", C.nativeDefault(C.int, 2)],
        pickupBurden: ["pickup_burden", C.nativeDefault(C.vocabulary.burden, 2)],
        vanquishedSort: ["vanq_sortmode", C.vocabulary.vanquishedSort],
        selectedPantheon: ["pantheon", C.vocabulary.pantheon],
        suppressAlertsBefore: ["suppress_alert", {
            enc: value => {
                if (!value) return '';
                const BYTE_MASK = 0xff;
                const major = value >>> MAJOR_SHIFT;
                const minor = (value >> MINOR_SHIFT) & BYTE_MASK;
                const patch = (value >> PATCH_SHIFT) & BYTE_MASK;
                return `${major}.${minor}.${patch}`;
            },
            dec: wire => {
                if (!wire) return 0;
                const [major, minor, patch] = wire.split('.');
                return (major << MAJOR_SHIFT) | (minor << MINOR_SHIFT) | (patch << PATCH_SHIFT);
            },
        }],
        discoverySort: ["discosort", C.nativeDefault(C.choicePairs([
            ["discovery order", "o"], ["loot order", "s"], ["alphabetical within class", "c"], ["alphabetical across classes", "a"],
        ], 0), "o")],
        lootSort: ["sortloot", C.choicePairs([["none", "n"], ["loot", "l"], ["full", "f"]], 0)],
        inventoryClassOrder: ["inv_order", C.listOf(objectClass)],
        pickupClasses: ["pickup_types", {
            enc: syms => [...syms ?? ''].map(s => objectClass.enc(def_oc_syms_chars.indexOf(s))),
            dec: wire => wire.map(key => def_oc_syms_chars[objectClass.dec(key)]).join(''),
        }, []],
        menuStyle: ["menu_style", C.vocabulary.menuStyle],
        lootLetterStyle: ["lootabc", C.nativeDefault({
            enc: value => value ? 'a/b/c' : 'object/inventory/both',
            dec: wire => wire === 'a/b/c',
        }, false)],
        runDisplayMode: ["runmode", C.vocabulary.runDisplayMode],
        disclosurePolicy: ["end_disclose", disclosurePolicy],
    }, 'flags'),
    ...C.fieldsOf(C.bool, {
        combineMetaEscape: "altmeta",
        eightBitInput: "wc_eight_bit_input",
        extendedCommandMenu: "extmenu",
        inventorySelectionMenus: "force_invmenu",
        locationCommandMenu: "herecmd_menu",
        queryMenus: "query_menu",
        popupDialogs: "wc_popup_dialog",
        showDamageMessages: "showdamage",
        showPriceQuotes: "pricequotes",
        messageHistoryLimit: ["msg_history", C.nativeDefault(C.int, 20)],
        menuInvertBehavior: ["menuinvertmode", C.nativeDefault(C.choice(MENU_INVERT_BEHAVIORS), 1), "skip protected rows when selecting"],
        previousMessageDisplay: ["prevmsg_window", C.nativeDefault(C.choicePairs([
            ["single message", "s"], ["combination", "c"], ["full history", "f"], ["reversed history", "r"],
        ]), "s"), "single message"],
    }, 'iflags'),
    ...C.fieldsOf(C.nativeTrue, {
        commandAssistance: "cmdassist",
        fireAssist: "fireassist",
        autoDescribe: "autodescribe",
        statusUpdates: ["status_updates", C.nativeTrue, true],
    }, 'iflags'),
    ...C.fieldsOf(C.bool, {
        accessibleMessages: "accessiblemsg",
        announceMonsterSpots: "mon_notices",
        announceMonsterMovement: "mon_movement",
        announceMapChanges: "glyph_updates",
    }, 'a11y'),
    ...C.fields({
        directionKeyLayout: ["iflags", directionKeyLayout, "vi"],
        autopickupExceptions: ["apelist", C.listOf(C.record(AUTOPICKUP_EXCEPTION), { emptyAsNull: true }), []],
        messageRules: ["msgtypes", C.listOf(messageRule), []],
        commandBindings: ["", commandBindings, []],
        commandAutocompletions: ["", commandAutocompletions, []],
    }),
];
