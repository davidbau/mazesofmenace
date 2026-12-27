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
    nextTimer: ["svt.timer_id", C.withDefault(C.int64, 1)],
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
export const TIME = C.fields({
    moves: C.int64,
    turnSequence: ["moves", C.derived(C.int64.enc)],
    elapsedSimulationSeconds: ["", C.constant('0')],
    birthDatetime: ["u.ubirthday", { enc: s => new Date(s * 1000).toISOString().replace('.000', ''), dec: wire => Date.parse(wire) / 1000 }],
    realTimeSeconds: ["urealtime.realtime", C.int64],
});
const preferredPet = C.choicePairs([[null, undefined], ['little dog', 'd'], ['kitten', 'c'], ['pony', 'h']]);
export const PLAYER = C.fieldsOf(C.nativeText, {
    name: "plname",
    role: ["flags.initrole", C.vocabulary.role],
    race: ["flags.initrace", C.vocabulary.race],
    gender: ["flags.female", C.vocabulary.gender],
    initialGender: ["flags.initgend", C.vocabulary.gender],
    alignment: ["u.ualignbase.1", C.vocabulary.alignment],
    characterCode: ["pl_character", C.text],
    preferredPet: ["preferred_pet", C.withFallback(preferredPet, null), null],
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
const discloseChar = (letters, idx) => DISCLOSE.enc(letters === 'none' ? '-' : letters?.[idx] ?? 'n');
const disclosurePolicy = {
    enc: letters => ({
        inventory: discloseChar(letters, 0), attributes: discloseChar(letters, 1), vanquished: discloseChar(letters, 2),
        genocided: discloseChar(letters, 3), conduct: discloseChar(letters, 4), overview: discloseChar(letters, 5),
    }),
    dec: wire => ['inventory', 'attributes', 'vanquished', 'genocided', 'conduct', 'overview'].map(k => DISCLOSE.dec(wire[k])).join(''),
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
    enc: iflags => DIRECTION_KEY_LAYOUTS.find(r => r.num_pad === Boolean(iflags.num_pad) && r.num_pad_mode === (iflags.num_pad_mode | 0))?.key,
    dec: (wire, ctx, state, iflags) => {
        const entry = DIRECTION_KEY_LAYOUTS.find(r => r.key === wire);
        iflags.num_pad = entry.num_pad;
        iflags.num_pad_mode = entry.num_pad_mode;
    },
};
const MENU_INVERT_BEHAVIORS = [
    "toggle every row",
    "skip protected rows when selecting",
    "never toggle protected rows",
];
/** options.c:3021: pray, trap and swim are confirmed unless the rc says otherwise. */
const PARANOID_PRAY = 0x20, PARANOID_SWIM = 0x400, PARANOID_TRAP = 0x800;
const AUTOUNLOCK_APPLY_KEY = 2;
const PARANOID_DEFAULT = PARANOID_PRAY | PARANOID_SWIM | PARANOID_TRAP;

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
    action: ["type", C.choicePairs([["show", "show"], ["hide", "hide"], ["stop for acknowledgement", "stop"], ["suppress repeats", "norep"]])],
}, () => ({ type: null, regex: null }));
/** Rebuild the command table from the ruleset defaults, directionKeyLayout and restOnSpace. */
const AUTOCOMPLETE = 2, AUTOCOMP_ADJ = 0x2000;
function loadDefaultBindings(state) {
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
            loadDefaultBindings(state);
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
                return binding.cmd && (binding.cmd !== def?.cmd || binding.param !== def?.param);
            }).map(binding => [binding.key, binding.cmd.name + (binding.param ? `(${binding.param})` : '')]),
            ...[...defaults.keys()].filter(key => !keys.has(key)).map(key => [key, 'nothing']),
            ...Commands.spkeys_binds.filter(binding => binding.name && state.Cmd.spkeys[binding.nhkf] !== binding.key)
                .map(binding => [state.Cmd.spkeys[binding.nhkf], binding.name]),
        ].sort(([a], [b]) => a - b).map(([key, command]) => ({ key: Commands.key2txt(key), command }));
    },
    dec: (wire, ctx, state) => {
        const launchKeys = listNodes(state.Cmd.cmdbinds).map(binding => binding.key);
        state.Cmd.cmdbinds = null;
        loadDefaultBindings(state);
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

const on = path => [path, C.trueByDefault];

export const GAMEPLAY_FLAGS = [
    ...C.fieldsOf(C.bool, {
        acoustics: C.trueByDefault,
        autoDig: "autodig",
        autoQuiver: "autoquiver",
        autoOpen: on("autoopen"),
        beginner: true,
        mailEnabled: on("biff"),
        bonesEnabled: on("bones"),
        confirmTameAttack: on("confirm"),
        debugMode: "debug",
        exploreMode: "explore",
        helpEnabled: on("help"),
        tipsEnabled: on("tips"),
        tutorialEnabled: on("tutorial"),
        ignoreInterrupts: "ignintr",
        insuranceCheckpoint: on("ins_chkpt"),
        constantInventoryLetters: on("invlet_constant"),
        mentionDecor: "mention_decor",
        mentionWalls: "mention_walls",
        timedDelay: "nap",
        pickupDropped: ["nopick_dropped", C.withDefault({ enc: value => !value, dec: wire => !wire }, true), false],
        pickup: true,
        pickupStolen: on("pickup_stolen"),
        pickupThrown: on("pickup_thrown"),
        pushOldWeapon: "pushweapon",
        quickFarsight: "quick_farsight",
        restOnSpace: "rest_on_space",
        safePet: on("safe_dog"),
        safeWait: on("safe_wait"),
        armorStatus: "armorstatus",
        darkRoom: on("dark_room"),
        goldUsesUnknownClass: "goldX",
        implicitUncursed: on("implicit_uncursed"),
        litCorridor: "lit_corridor",
        showOwnScores: "end_own",
        showExperience: "showexp",
        showScore: "showscore",
        showVersion: "showvers",
        silentBell: on("silent"),
        sortInventory: on("sortpack"),
        sparkleEffects: on("sparkle"),
        standoutMore: "standout",
        terrainStatus: "terrainstatus",
        showTime: "time",
        tombstone: C.trueByDefault,
        verboseCombat: on("verbose"),
        weaponStatus: "weaponstatus",
        showHeroAsRace: "showrace",
        travelCommandEnabled: on("travelcmd"),
        fruitCreated: "made_fruit",
    }, 'flags'),
    ...C.fieldsOf(C.bool, {
        commandAssistance: on("cmdassist"),
        fireAssist: on("fireassist"),
        autoDescribe: on("autodescribe"),
    }, 'iflags'),
    ['accessibleMessages', 'a11y.accessiblemsg', C.bool],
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
    }, 'iflags'),
    ...C.fieldsOf(C.bool, {
        announceMonsterSpots: "mon_notices",
        announceMonsterMovement: "mon_movement",
        announceMapChanges: "glyph_updates",
    }, 'a11y'),
    ['statusUpdates', 'iflags.status_updates', C.trueByDefault, true],
    ...C.fields({
        paranoidConfirmations: ["paranoia_bits", C.withDefault(C.int64, PARANOID_DEFAULT)],
        versionComponents: ["versinfo", C.withDefault(C.int64, 1)],
        autoUnlockActions: ["autounlock", C.withDefault(C.int64, AUTOUNLOCK_APPLY_KEY)],
        pileLimit: ["pile_limit", C.withDefault(C.int, 5)],
        scoreListTop: ["end_top", C.withDefault(C.int, 3)],
        scoreListAround: ["end_around", C.withDefault(C.int, 2)],
    }, 'flags'),
    ['messageHistoryLimit', 'iflags.msg_history', C.withDefault(C.int, 20)],
    ...C.fields({
        pickupBurden: ["pickup_burden", C.withDefault(C.vocabulary.burden, 2)],
        vanquishedSort: ["vanq_sortmode", C.vocabulary.vanquishedSort],
        selectedPantheon: ["pantheon", C.vocabulary.pantheon],
        suppressAlertsBefore: ["suppress_alert", {
            enc: value => value ? `${value >>> 24}.${(value >> 16) & 0xff}.${(value >> 8) & 0xff}` : '',
            dec: wire => {
                if (!wire) return 0;
                const [major, minor, patch] = wire.split('.');
                return (major << 24) | (minor << 16) | (patch << 8);
            },
        }],
        discoverySort: ["discosort", C.withDefault(C.choicePairs([
            ["discovery order", "o"], ["loot order", "s"], ["alphabetical within class", "c"], ["alphabetical across classes", "a"],
        ], 0), "o")],
        lootSort: ["sortloot", C.choicePairs([["none", "n"], ["loot", "l"], ["full", "f"]], 0)],
        inventoryClassOrder: ["inv_order", C.listOf(objectClass)],
        pickupClasses: ["pickup_types", {
            enc: syms => [...syms ?? ''].map(s => objectClass.enc(def_oc_syms_chars.indexOf(s))),
            dec: wire => wire.map(key => def_oc_syms_chars[objectClass.dec(key)]).join(''),
        }, []],
        menuStyle: ["menu_style", C.vocabulary.menuStyle],
        lootLetterStyle: ["lootabc", C.withDefault({ enc: value => value ? 'a/b/c' : 'object/inventory/both', dec: wire => wire === 'a/b/c' }, false)],
        runDisplayMode: ["runmode", C.vocabulary.runDisplayMode],
        disclosurePolicy: ["end_disclose", disclosurePolicy],
    }, 'flags'),
    ...C.fields({
        directionKeyLayout: ["iflags", directionKeyLayout, "vi"],
        menuInvertBehavior: ["iflags.menuinvertmode", C.withDefault(C.choice(MENU_INVERT_BEHAVIORS), 1), "skip protected rows when selecting"],
        previousMessageDisplay: ["iflags.prevmsg_window", C.withDefault(C.choicePairs([
            ["single message", "s"], ["combination", "c"], ["full history", "f"], ["reversed history", "r"],
        ]), "s"), "single message"],
        autopickupExceptions: ["apelist", C.listOf(C.record(AUTOPICKUP_EXCEPTION), { emptyAsNull: true }), []],
        messageRules: ["msgtypes", C.listOf(messageRule), []],
        commandBindings: ["", commandBindings, []],
        commandAutocompletions: ["", commandAutocompletions, []],
    }),
];
