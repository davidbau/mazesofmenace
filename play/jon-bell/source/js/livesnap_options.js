// Player identity, time, counters, gameplay options and command bindings.
import { bool, choice, constant, derived, fields, int, int64, listOf, mapEntries, members, nativeText,
    orderedSet, record, text, vocabulary, withDefault, withFallback,
} from './livesnap_codecs.js';
import { regcomp } from './posixregex.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import * as Commands from './cmd.js';
import { txt2key } from './options.js';
import { def_oc_syms_chars } from './drawing.js';

// The import checks use the same command tables and parsers as the codecs.
export { EXTCMDLIST, Commands, txt2key };

// ── 4.2-4.5 identity, time, player ─────────────────────────────────────────
// Note: `identity.gameId` is added by js/livesnap.js `globalDocument()` from `ctx.gameId`
// (`game._livesnapGameId ?? 'game:'+seed+':'+datetime`) and restored from `manifest.gameId`.
export const IDENTITY = fields({
    nextEntity: ["context.ident", int64],
    nextTimer: ["svt.timer_id", withDefault(int64, 1)],
    nextLightSource: ["context.ident", int64],
    nextDungeonBranch: ["context.branch_id", {
        enc: (allocated, ctx, state) => String(allocated ?? state._dungeon_branches.length),
        dec: int64.dec,
    }],
    heroSequence: ["hero_seq", int64]
});
export const TIME = fields({
    moves: ["moves", int64],
    turnSequence: ["moves", derived(int64.enc)],
    elapsedSimulationSeconds: ["", constant('0')],
    birthDatetime: ["u.ubirthday", { enc: s => new Date(s * 1000).toISOString().replace('.000', ''), dec: wire => Date.parse(wire) / 1000 }],
    realTimeSeconds: ["urealtime.realtime", int64]
});
const preferredPet = choice([null, 'little dog', 'kitten', 'pony'], [undefined, 'd', 'c', 'h']);
export const PLAYER = fields({
    name: ["plname", nativeText],
    role: ["flags.initrole", vocabulary.role],
    race: ["flags.initrace", vocabulary.race],
    gender: ["flags.female", vocabulary.gender],
    initialGender: ["flags.initgend", vocabulary.gender],
    alignment: ["u.ualignbase.1", vocabulary.alignment],
    characterCode: ["pl_character", text],
    preferredPet: ["preferred_pet", withFallback(preferredPet, null)],
    dogName: ["flags.dogname", nativeText],
    catName: ["flags.catname", nativeText],
    horseName: ["flags.horsename", nativeText],
    fruitName: ["pl_fruit", nativeText],
    gameSeed: ["currentSeed", int64]
});

// ── 4.6 GameplayFlags ──────────────────────────────────────────────────────
const objectClass = vocabulary.objectClass;
const DISCLOSE = choice(["never","always","prompt yes","prompt no","always choose order","prompt choose order"], ['-', '+', 'y', 'n', '#', '?']);
/** flags.end_disclose: one character each for C's disclosure_options "iavgco"; 'none' is all '-'. */
const DISCLOSURES = ["inventory", "attributes", "vanquished", "genocided", "conduct", "overview"];
const disclosurePolicy = {
    enc: p => mapEntries(DISCLOSURES, (wire, i) => [wire, DISCLOSE.enc(p === 'none' ? '-' : p?.[i] ?? 'n')]),
    dec: wireValue => DISCLOSURES.map(wire => DISCLOSE.dec(wireValue[wire])).join(''),
};
/** flags.suppress_alert packs (major << 24) | (minor << 16) | (patch << 8). */
const suppressAlert = {
    enc: value => value ? `${value >>> 24}.${(value >> 16) & 0xff}.${(value >> 8) & 0xff}` : '',
    dec: wire => wire ? wire.split('.').reduce((packed, part, i) => packed | (part << (24 - 8 * i)), 0) : 0,
};
const KEY_LAYOUTS = ["vi", "vi with y-z swap", "numeric keypad", "numeric keypad with pc compatibility", "phone keypad", "phone keypad with pc compatibility"];
/** number_pad:-1,0 are the two vi layouts; 1..4 the keypad ones. */
const directionKeyLayout = {
    enc: iflags => KEY_LAYOUTS[(iflags.num_pad ? 2 : 0) + (iflags.num_pad_mode | 0)],
    dec: (wire, ctx, state, iflags) => {
        const target = KEY_LAYOUTS.indexOf(wire);
        iflags.num_pad = target >= 2;
        iflags.num_pad_mode = target >= 2 ? target - 2 : target;
    },
};
/** options.c:3021: pray, trap and swim are confirmed unless the rc says otherwise. */
const PARANOID_DEFAULT = 0xc20;

/** The four rule lists of an options file, each in the order the game tests it (newest rule first). */
const pattern = {
    enc: rule => nativeText.enc(rule.pattern),
    dec: (wire, ctx, rule) => {
        rule.pattern = nativeText.dec(wire);
        rule.regex = compileRulePattern(rule.pattern, ctx);
    },
};
const AUTOPICKUP_EXCEPTION = fields({
    pattern: ["", pattern],
    action: ["grab", choice(["always pick up","never pick up"], [true, false])]
});
// Preserve the existing interpretation of saved tty rules. If that parser
// rejects a rule, try the GNU syntax accepted at launch (e.g. x{256}).
// Preflight and installation must agree, including on invalid patterns.
export const compileRulePattern = (p, ctx) => {
    if (!ctx.referenceGnuErePatterns && p) {
        try { return regcomp(p, false); } catch {}
    }
    return regcomp(p);
};
// Reserve the native type and regex slots in their original order.
const messageRule = record(fields({
    pattern: ["", pattern],
    action: ["type", choice(["show","hide","stop for acknowledgement","suppress repeats"], ['show', 'hide', 'stop', 'norep'])]
}), () => ({ type: null, regex: null }));
/** BIND lines: non-default bindings and unbound default keys (cmd.c:2257), by key. */
const commandBindings = {
    enc: state => {
        const list = members(state.Cmd.cmdbinds), keys = new Set(list.map(binding => binding.key));
        // Runtime tables have no record of the supplied override sequence.
        const order = state._livesnapCommandBindingOrder ?? [];
        const rank = key => order.includes(key) ? order.indexOf(key) : 256 + key;
        return [
            ...list.filter(binding => binding.userbind && binding.cmd && binding.cmd.key !== binding.key)
                .map(binding => [binding.key, binding.cmd.name + (binding.cmd.flags & 0x4000 ? `(${binding.param})` : '')]),
            ...EXTCMDLIST.filter(ec => ec.key && !keys.has(ec.key)).map(ec => [ec.key, 'nothing']),
            ...Commands.spkeys_binds.filter(binding => binding.name && state.Cmd.spkeys[binding.nhkf] !== binding.key)
                .map(binding => [state.Cmd.spkeys[binding.nhkf], binding.name]),
        ].sort((a, entry) => rank(a[0]) - rank(entry[0])).map(([key, command]) => ({ key: Commands.key2txt(key), command }));
    },
    dec: (wire, ctx, state) => {
        // derivations.json: rebuild command table cleanly from ruleset defaults + directionKeyLayout + restOnSpace first
        state.Cmd.cmdbinds = null;
        delete state._command_binding_statics;
        Commands.reset_commands(true);
        Commands.reset_commands(false);
        state._livesnapCommandBindingOrder = wire.map(({ key, command }) => {
            const byte = txt2key(key);
            if (!Commands.bind_specialkey(byte, command)) Commands.bind_key(byte, command, true);
            return byte;
        });
    },
};
/** AUTOCOMPLETE lines: the extended commands whose autocompletion is not the default (cmd.js parseautocomplete). */
const AUTOCOMPLETE = 0x0002, AUTOCOMP_ADJ = 0x2000;
const commandAutocompletions = orderedSet({
    enc: () => EXTCMDLIST.filter(command => command.flags & AUTOCOMP_ADJ)
        .map(({ name, flags }) => ({ command: name, enabled: !!(flags & AUTOCOMPLETE) })),
    dec: wire => {
        for (const { command, enabled } of wire) Commands.parseautocomplete(command, enabled);
    },
}, '_livesnapAutocompleteOrder', row => row.command);

export const GAMEPLAY_FLAGS = fields({
    acoustics: ["flags.acoustics", withDefault(bool, true)],
    autoDig: ["flags.autodig", withDefault(bool, false)],
    autoQuiver: ["flags.autoquiver", withDefault(bool, false)],
    autoOpen: ["flags.autoopen", withDefault(bool, true)],
    beginner: ["flags.beginner", bool],
    mailEnabled: ["flags.biff", withDefault(bool, true)],
    bonesEnabled: ["flags.bones", withDefault(bool, true)],
    confirmTameAttack: ["flags.confirm", withDefault(bool, true)],
    debugMode: ["flags.debug", bool],
    exploreMode: ["flags.explore", bool],
    helpEnabled: ["flags.help", withDefault(bool, true)],
    tipsEnabled: ["flags.tips", withDefault(bool, true)],
    tutorialEnabled: ["flags.tutorial", withDefault(bool, true)],
    ignoreInterrupts: ["flags.ignintr", withDefault(bool, false)],
    insuranceCheckpoint: ["flags.ins_chkpt", withDefault(bool, true)],
    constantInventoryLetters: ["flags.invlet_constant", withDefault(bool, true)],
    mentionDecor: ["flags.mention_decor", withDefault(bool, false)],
    mentionWalls: ["flags.mention_walls", withDefault(bool, false)],
    timedDelay: ["flags.nap", bool],
    pickupDropped: ["flags.nopick_dropped", withDefault({ enc: value => !value, dec: wire => !wire }, true)],
    pickup: ["flags.pickup", withDefault(bool, false)],
    pickupStolen: ["flags.pickup_stolen", withDefault(bool, true)],
    pickupThrown: ["flags.pickup_thrown", withDefault(bool, true)],
    pushOldWeapon: ["flags.pushweapon", withDefault(bool, false)],
    quickFarsight: ["flags.quick_farsight", withDefault(bool, false)],
    restOnSpace: ["flags.rest_on_space", withDefault(bool, false)],
    safePet: ["flags.safe_dog", withDefault(bool, true)],
    safeWait: ["flags.safe_wait", withDefault(bool, true)],
    armorStatus: ["flags.armorstatus", withDefault(bool, false)],
    darkRoom: ["flags.dark_room", withDefault(bool, true)],
    goldUsesUnknownClass: ["flags.goldX", withDefault(bool, false)],
    implicitUncursed: ["flags.implicit_uncursed", withDefault(bool, true)],
    litCorridor: ["flags.lit_corridor", withDefault(bool, false)],
    showOwnScores: ["flags.end_own", bool],
    showExperience: ["flags.showexp", withDefault(bool, false)],
    showScore: ["flags.showscore", bool],
    showVersion: ["flags.showvers", withDefault(bool, false)],
    silentBell: ["flags.silent", withDefault(bool, true)],
    sortInventory: ["flags.sortpack", withDefault(bool, true)],
    sparkleEffects: ["flags.sparkle", withDefault(bool, true)],
    standoutMore: ["flags.standout", withDefault(bool, false)],
    terrainStatus: ["flags.terrainstatus", withDefault(bool, false)],
    showTime: ["flags.time", withDefault(bool, false)],
    tombstone: ["flags.tombstone", withDefault(bool, true)],
    verboseCombat: ["flags.verbose", withDefault(bool, true)],
    weaponStatus: ["flags.weaponstatus", withDefault(bool, false)],
    showHeroAsRace: ["flags.showrace", withDefault(bool, false)],
    travelCommandEnabled: ["flags.travelcmd", withDefault(bool, true)],
    fruitCreated: ["flags.made_fruit", bool],
    commandAssistance: ["iflags.cmdassist", withDefault(bool, true)],
    fireAssist: ["iflags.fireassist", withDefault(bool, true)],
    autoDescribe: ["iflags.autodescribe", withDefault(bool, true)],
    accessibleMessages: ["a11y.accessiblemsg", withDefault(bool, false)],
    combineMetaEscape: ["iflags.altmeta", withDefault(bool, false)],
    eightBitInput: ["iflags.wc_eight_bit_input", withDefault(bool, false)],
    extendedCommandMenu: ["iflags.extmenu", withDefault(bool, false)],
    inventorySelectionMenus: ["iflags.force_invmenu", withDefault(bool, false)],
    locationCommandMenu: ["iflags.herecmd_menu", withDefault(bool, false)],
    queryMenus: ["iflags.query_menu", withDefault(bool, false)],
    popupDialogs: ["iflags.wc_popup_dialog", bool],
    showDamageMessages: ["iflags.showdamage", withDefault(bool, false)],
    showPriceQuotes: ["iflags.pricequotes", withDefault(bool, false)],
    announceMonsterSpots: ["a11y.mon_notices", withDefault(bool, false)],
    announceMonsterMovement: ["a11y.mon_movement", withDefault(bool, false)],
    announceMapChanges: ["a11y.glyph_updates", withDefault(bool, false)],
    statusUpdates: ["iflags.status_updates", withDefault(bool, true)],
    paranoidConfirmations: ["flags.paranoia_bits", withDefault(int64, PARANOID_DEFAULT)],
    versionComponents: ["flags.versinfo", withDefault(int64, 1)],
    autoUnlockActions: ["flags.autounlock", withDefault(int64, 2)],
    pileLimit: ["flags.pile_limit", withDefault(int, 5)],
    scoreListTop: ["flags.end_top", int],
    scoreListAround: ["flags.end_around", int],
    messageHistoryLimit: ["iflags.msg_history", int],
    pickupBurden: ["flags.pickup_burden", withDefault(vocabulary.burden, 2)],
    vanquishedSort: ["flags.vanq_sortmode", vocabulary.vanquishedSort],
    selectedPantheon: ["flags.pantheon", vocabulary.pantheon],
    suppressAlertsBefore: ["flags.suppress_alert", suppressAlert],
    discoverySort: ["flags.discosort", withDefault(choice(vocabulary.discoverySort.keys, [...'osca'], 0), 'o')],
    lootSort: ["flags.sortloot", choice(vocabulary.lootSort.keys, [...'nlf'], 0)],
    inventoryClassOrder: ["flags.inv_order", listOf(objectClass)],
    pickupClasses: ["flags.pickup_types", {
        enc: syms => [...syms ?? ''].map(s => objectClass.enc(def_oc_syms_chars.indexOf(s))),
        dec: wire => wire.map(key => def_oc_syms_chars[objectClass.dec(key)]).join(''),
    }],
    menuStyle: ["flags.menu_style", vocabulary.menuStyle],
    lootLetterStyle: ["flags.lootabc", withDefault({ enc: value => value ? 'a/b/c' : 'object/inventory/both', dec: wire => wire === 'a/b/c' }, false)],
    runDisplayMode: ["flags.runmode", vocabulary.runDisplayMode],
    disclosurePolicy: ["flags.end_disclose", disclosurePolicy],
    directionKeyLayout: ["iflags", directionKeyLayout],
    menuInvertBehavior: ["iflags.menuinvertmode", withDefault(choice(["toggle every row","skip protected rows when selecting","never toggle protected rows"]), 1)],
    previousMessageDisplay: ["iflags.prevmsg_window", withDefault(choice(["single message","combination","full history","reversed history"], [...'scfr']), "s")],
    autopickupExceptions: ["apelist", listOf(record(AUTOPICKUP_EXCEPTION), { emptyAsNull: true })],
    messageRules: ["msgtypes", listOf(messageRule)],
    commandBindings: ["", commandBindings],
    commandAutocompletions: ["", commandAutocompletions]
});
