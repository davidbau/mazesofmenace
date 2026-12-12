// Player identity, time, counters, gameplay options and command bindings.
import {
    mapped, withDefault, int64, constant, choice, nativeText, snakeCase, mapEntries, enumOf,
    schemaChoice, schema, members, int, listOf, record, bool,
} from './livesnap_codecs.js';
import { DOSET_BOOLS } from './doset_data.js';
import { regcomp } from './posixregex.js';
import { EXTCMDLIST } from './cmd_extcmd_data.js';
import {
    spkeys_binds, key2txt, reset_commands, bind_specialkey, bind_key, parseautocomplete,
} from './cmd.js';
import { txt2key } from './options.js';
import { def_oc_syms_chars } from './drawing.js';

const defs = schema.$defs;
// ── 4.2-4.5 identity, time, player ─────────────────────────────────────────
// Note: `identity.gameId` is added by js/livesnap.js `globalDocument()` from `ctx.gameId`
// (`game._livesnapGameId ?? 'game:'+seed+':'+datetime`) and restored from `manifest.gameId`.
export const IDENTITY = mapped('identityState', {
    nextEntity: 'context.ident', nextTimer: ['svt.timer_id', withDefault(int64, 1)],
    nextLightSource: 'context.ident',
    // Allocated dungeon connections. The port can derive the initial
    // counter from the layout when setup did not store a separate value.
    nextDungeonBranch: ['context.branch_id', {
        enc: (allocated, ctx, g) => String(allocated ?? g._dungeon_branches.length),
        dec: int64.dec,
    }],
    heroSequence: 'hero_seq',
});
export const TIME = mapped('timeState', {
    // The host's turn sequence is not the authoritative NetHack move counter.
    moves: 'moves', turnSequence: ['moves', { enc: int64.enc, dec: () => undefined }], elapsedSimulationSeconds: constant('0'),
    birthDatetime: ['u.ubirthday', { enc: s => new Date(s * 1000).toISOString().replace('.000', ''), dec: w => Date.parse(w) / 1000 }],
    realTimeSeconds: 'urealtime.realtime',
});
const PREFERRED_PET_LETTERS = choice([null, 'little dog', 'kitten', 'pony'], [undefined, 'd', 'c', 'h']);
export const PLAYER = mapped('playerIdentity', {
    name: ['plname', nativeText], role: 'flags.initrole', race: 'flags.initrace',
    gender: 'flags.female', initialGender: 'flags.initgend', alignment: 'u.ualignbase.1',
    characterCode: 'pl_character',
    preferredPet: ['preferred_pet', { enc: v => PREFERRED_PET_LETTERS.enc(v) ?? null, dec: PREFERRED_PET_LETTERS.dec }],
    dogName: ['flags.dogname', nativeText], catName: ['flags.catname', nativeText],
    horseName: ['flags.horsename', nativeText], fruitName: ['pl_fruit', nativeText], gameSeed: ['currentSeed', int64],
});

// ── 4.6 GameplayFlags ──────────────────────────────────────────────────────
/** A boolean option, read from where the options table says it is stored. */
const optionRows = new Map(DOSET_BOOLS.map(row => [row.name, row]));
const option = name => {
    const { box, fld, init } = optionRows.get(name);
    return { enc: g => !!(g[box]?.[fld] ?? init), dec: (w, ctx, g) => { (g[box] ??= {})[fld] = w; } };
};
/** Match a schema boolean wire name to a DOSET_BOOLS option via snake_case, lowercase, or common prefix/suffix rules. */
const autoOption = (wire, node) => {
    if (node.type !== 'boolean') return null;
    const match = [snakeCase(wire), wire.toLowerCase(),
        wire.replace(/(?:Command)?Enabled$/, '').toLowerCase(), wire.replace(/^use|^show/, '').toLowerCase()]
        .find(name => optionRows.has(name));
    return match ? option(match) : null;
};
const RENAMED_OPTIONS = mapEntries(Object.entries({
    confirmTameAttack: 'confirm', ignoreInterrupts: 'ignintr', insuranceCheckpoint: 'checkpoint',
    constantInventoryLetters: 'fixinv', pickup: 'autopickup', pushOldWeapon: 'pushweapon',
    goldUsesUnknownClass: 'goldX', showExperience: 'showexp', showVersion: 'showvers', silentBell: 'silent',
    sortInventory: 'sortpack', sparkleEffects: 'sparkle', standoutMore: 'standout', verboseCombat: 'verbose',
    showHeroAsRace: 'showrace', commandAssistance: 'cmdassist', accessibleMessages: 'accessiblemsg',
    combineMetaEscape: 'altmeta', eightBitInput: 'eight_bit_tty', extendedCommandMenu: 'extmenu',
    inventorySelectionMenus: 'force_invmenu', locationCommandMenu: 'herecmd_menu', queryMenus: 'query_menu',
    showDamageMessages: 'showdamage', showPriceQuotes: 'price_quotes', announceMonsterSpots: 'spot_monsters',
    announceMonsterMovement: 'mon_movement', announceMapChanges: 'mention_map',
}), ([wire, name]) => [wire, option(name)]);

const objectClass = enumOf('objectClass');
const DISCLOSE = schemaChoice('disclosurePolicy', 'inventory', ['-', '+', 'y', 'n', '#', '?']);
/** flags.end_disclose: one character each for C's disclosure_options "iavgco"; 'none' is all '-'. */
const DISCLOSURES = Object.keys(defs.disclosurePolicy.properties);
const disclosurePolicy = {
    enc: p => mapEntries(DISCLOSURES, (wire, i) => [wire, DISCLOSE.enc(p === 'none' ? '-' : p?.[i] ?? 'n')]),
    dec: w => DISCLOSURES.map(wire => DISCLOSE.dec(w[wire])).join(''),
};
/** flags.suppress_alert packs (major << 24) | (minor << 16) | (patch << 8). */
const suppressAlert = {
    enc: v => v ? `${v >>> 24}.${(v >> 16) & 0xff}.${(v >> 8) & 0xff}` : '',
    dec: w => w ? w.split('.').reduce((packed, part, i) => packed | (part << (24 - 8 * i)), 0) : 0,
};
const KEY_LAYOUTS = defs.gameplayFlags.properties.directionKeyLayout.enum;
/** number_pad:-1,0 are the two vi layouts; 1..4 the keypad ones. */
const directionKeyLayout = {
    enc: iflags => KEY_LAYOUTS[iflags.num_pad ? 2 + (iflags.num_pad_mode | 0) : (iflags.num_pad_mode | 0)],
    dec: (w, ctx, g, iflags) => {
        const at = KEY_LAYOUTS.indexOf(w);
        iflags.num_pad = at >= 2;
        iflags.num_pad_mode = at >= 2 ? at - 2 : at;
    },
};
/** options.c:3021: pray, trap and swim are confirmed unless the rc says otherwise. */
const PARANOID_DEFAULT = 0xc20;

/** The four rule lists of an options file, each in the order the game tests it (newest rule first). */
const AUTOPICKUP_EXCEPTION = mapped('autopickupException', {
    pattern: {
        enc: ape => nativeText.enc(ape.pattern),
        dec: (w, ctx, ape) => { ape.pattern = nativeText.dec(w); ape.regex = compilePortableGnuErePattern(ape.pattern, ctx); },
    },
    action: ['grab', [true, false]],
}, 'same');
const emptyAsNull = codec => ({ enc: codec.enc, dec: (w, ctx) => w.length ? codec.dec(w, ctx) : null });
const MESSAGE_ACTIONS = schemaChoice('messageRule', 'action', ['show', 'hide', 'stop', 'norep']);
// Supplied Linux records can use GNU ERE syntax. importPortableSave
// selects this mode when the private tty extension is absent.
const compilePortableGnuErePattern = (p, ctx) => {
    try { return regcomp(p, ctx.referenceGnuErePatterns || p === ''); }
    catch { try { return new RegExp(p.replace(/^([+*?])/, '\\$1')); } catch { return { test: () => false }; } }
};
const messageRule = {
    enc: rule => ({ pattern: nativeText.enc(rule.pattern), action: MESSAGE_ACTIONS.enc(rule.type) }),
    dec: (w, ctx) => { const p = nativeText.dec(w.pattern); return { type: MESSAGE_ACTIONS.dec(w.action), regex: compilePortableGnuErePattern(p, ctx), pattern: p }; },
};
/** BIND lines: non-default bindings and unbound default keys (cmd.c:2257), by key. */
const commandBindings = {
    enc: g => {
        const list = members(g.Cmd.cmdbinds), keys = new Set(list.map(b => b.key));
        // Runtime tables have no record of the supplied override sequence.
        const order = g._livesnapCommandBindingOrder ?? [];
        const rank = key => order.includes(key) ? order.indexOf(key) : 256 + key;
        return [
            ...list.filter(b => b.userbind && b.cmd && b.cmd.key !== b.key)
                .map(b => [b.key, b.cmd.name + (b.cmd.flags & 0x4000 ? `(${b.param})` : '')]),
            ...EXTCMDLIST.filter(ec => ec.key && !keys.has(ec.key)).map(ec => [ec.key, 'nothing']),
            ...spkeys_binds.filter(b => b.name && g.Cmd.spkeys[b.nhkf] !== b.key)
                .map(b => [g.Cmd.spkeys[b.nhkf], b.name]),
        ].sort((a, b) => rank(a[0]) - rank(b[0])).map(([key, command]) => ({ key: key2txt(key), command }));
    },
    dec: (w, ctx, g) => {
        // derivations.json: rebuild command table cleanly from ruleset defaults + directionKeyLayout + restOnSpace first
        g.Cmd.cmdbinds = null;
        delete g._command_binding_statics;
        reset_commands(true);
        reset_commands(false);
        g._livesnapCommandBindingOrder = w.map(({ key, command }) => {
            const byte = txt2key(key);
            if (!bind_specialkey(byte, command)) bind_key(byte, command, true);
            return byte;
        });
    },
};
/** AUTOCOMPLETE lines: the extended commands whose autocompletion is not the default (cmd.js parseautocomplete). */
const AUTOCOMPLETE = 0x0002, AUTOCOMP_ADJ = 0x2000;
const commandAutocompletions = {
    enc: g => {
        const rows = EXTCMDLIST.filter(command => command.flags & AUTOCOMP_ADJ)
            .map(command => ({ command: command.name, enabled: !!(command.flags & AUTOCOMPLETE) }));
        const order = [...g._livesnapAutocompleteOrder ?? [], ...rows.map(r => r.command)];
        return rows.sort((a, b) => order.indexOf(a.command) - order.indexOf(b.command));
    },
    dec: (w, ctx, g) => {
        for (const { command, enabled } of w) parseautocomplete(command, enabled);
        g._livesnapAutocompleteOrder = w.map(r => r.command);
    },
};

// 4.6 GameplayFlags — helper codecs defined above:
//   - `option(name)` (`autoOption` + `RENAMED_OPTIONS`): looks up `{ box, fld, init }` in `optionRows`
//     (from `DOSET_BOOLS`) to read/write `game[box][fld]`; `pickupDropped` inverts `dropped_nopick`,
//     `lootLetterStyle` maps `option('lootabc')` to `'a/b/c'` vs `'object/inventory/both'`.
//     29 boolean options match schema wire names automatically.
//   - `disclosurePolicy`: 6-char `flags.end_disclose` ('none' -> all '-') via `DISCLOSE` ('-','+','y','n','#','?').
//   - `suppressAlert`: packs/unpacks `(major << 24) | (minor << 16) | (patch << 8)` <-> 'major.minor.patch'.
//   - `directionKeyLayout`: `KEY_LAYOUTS` index `num_pad ? 2 + num_pad_mode : num_pad_mode`
//     (decode sets `iflags.num_pad = at >= 2`, `iflags.num_pad_mode = at >= 2 ? at - 2 : at`).
//   - `autopickupExceptions` (`emptyAsNull` + `AUTOPICKUP_EXCEPTION`: `pattern`, `grab` <-> never/always pick up);
//     `messageRules` (`messageRule`: `MESSAGE_ACTIONS` show/hide/stop/norep + `compilePortableGnuErePattern(p, ctx)` ->
//     `regcomp(p, ctx.referenceGnuErePatterns)` for GNU ERE support on reference saves).
//   - `commandBindings`: exports non-default `Cmd.cmdbinds` userbinds (incl. `flags & 0x4000` params), unbound
//     `EXTCMDLIST` defaults as `'nothing'`, and changed `spkeys_binds` in supplied order, then byte order;
//     decode calls `reset_commands(true); reset_commands(false)` then `bind_specialkey`/`bind_key`.
//   - `commandAutocompletions`: `EXTCMDLIST` entries with `AUTOCOMP_ADJ` (0x2000) replayed via `parseautocomplete()`.
export const GAMEPLAY_FLAGS = mapped('gameplayFlags', {
    ...RENAMED_OPTIONS,
    beginner: 'beginner', debugMode: 'debug', exploreMode: 'explore', timedDelay: 'nap',
    pickupDropped: { enc: g => !option('dropped_nopick').enc(g), dec: (w, ctx, g) => option('dropped_nopick').dec(!w, ctx, g) },
    showOwnScores: 'end_own', showScore: 'showscore', fruitCreated: 'made_fruit', popupDialogs: '.iflags.wc_popup_dialog',
    paranoidConfirmations: ['paranoia_bits', withDefault(int64, PARANOID_DEFAULT)],
    versionComponents: ['versinfo', withDefault(int64, 1)],
    autoUnlockActions: ['autounlock', withDefault(int64, 2)],
    pileLimit: ['pile_limit', withDefault(int, 5)],
    scoreListTop: 'end_top', scoreListAround: 'end_around', messageHistoryLimit: '.iflags.msg_history',
    pickupBurden: ['pickup_burden', withDefault(enumOf('burden'), 2)],
    vanquishedSort: 'vanq_sortmode', selectedPantheon: 'pantheon',
    suppressAlertsBefore: ['suppress_alert', suppressAlert],
    discoverySort: ['discosort', withDefault(enumOf('discoverySort', 'osca'), 'o')],
    lootSort: ['sortloot', [...'nlf']], inventoryClassOrder: 'inv_order',
    // the port keeps pickup_types as the classes' symbols
    pickupClasses: ['pickup_types', {
        enc: syms => [...syms ?? ''].map(s => objectClass.enc(def_oc_syms_chars.indexOf(s))),
        dec: w => w.map(k => def_oc_syms_chars[objectClass.dec(k)]).join(''),
    }],
    menuStyle: 'menu_style',
    lootLetterStyle: { enc: g => option('lootabc').enc(g) ? 'a/b/c' : 'object/inventory/both',
        dec: (w, ctx, g) => option('lootabc').dec(w === 'a/b/c', ctx, g) },
    runDisplayMode: 'runmode', disclosurePolicy: ['end_disclose', disclosurePolicy],
    directionKeyLayout: ['.iflags', directionKeyLayout], menuInvertBehavior: '.iflags.menuinvertmode',
    previousMessageDisplay: ['.iflags.prevmsg_window', [...'scfr']],
    autopickupExceptions: ['.apelist', emptyAsNull(listOf(record(AUTOPICKUP_EXCEPTION, Object)))],
    messageRules: ['.msgtypes', listOf(messageRule)], commandBindings, commandAutocompletions,
}, { booleans: bool, prefix: 'flags.', auto: autoOption });

export { compilePortableGnuErePattern, option, autoOption };
