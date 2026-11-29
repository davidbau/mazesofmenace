// phase2/state/FIELDS.md 12.2. These are continuation facts, independent of
// visible message pixels. Install accepts a decoded, default-expanded record.
import { game } from './gstate.js';
import { LivesnapError } from './livesnap.js';
import { capture_message_history, install_message_history } from './tty/topl.js';

const booleans = {
    whatDoesIntroShown: 'dowhatdoes_once',
    versionInformationInitialized: '_lua_ver_known',
    simpleOptionsHelpEnabled: 'simple_options_help',
};
const counters = {
    warningArtifactVisibleMonsterCount: 'warn_obj_cnt',
    autoSelectHintWithoutConfirmationCount: 'A_first_hint',
    autoSelectHintWithConfirmationCount: 'A_second_hint',
};
const moves = {
    returningWeaponMessageCooldownMove: 'do_not_annoy',
    elementalSiegeMessageCooldownMove: 'elemental_clog_msgmv',
    lastCannibalismCheckMove: 'ate_brains',
};
// include/pline.h: enum plnmsg_types, including its live count sentinel.
const messageKinds = ['none', 'one item here', 'tower of flame',
    'caught in explosion', 'enveloped in gas', 'object glows', 'object name only',
    'okay do not die', 'back on ground', 'growl', 'hide under',
    'monster removes item', 'not a specific message'];
const shapeChanges = ['none', 'polymorph', 'lycanthropy'];

function check(ok, field, reason) {
    if (!ok) throw new LivesnapError(`history.${field}`, reason);
}
function decimal(value, field) {
    check(Number.isSafeInteger(value), field, 'native integer is inexact');
    return String(value);
}
function number64(value, field) {
    const integer = BigInt(value), number = Number(integer);
    check(Number.isSafeInteger(number) && BigInt(number) === integer, field,
          'native Number owner cannot represent this int64 exactly');
    return number;
}
function enumKey(values, index, field) {
    check(Number.isInteger(index) && values[index] !== undefined, field, 'unknown native enum');
    return values[index];
}
function monsterId(value) {
    check(Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
          'lastHidingMonster', 'invalid native monster identity');
    return value ? `monster:${value}` : null;
}

export function captureHistoryState(registry) {
    const history = { ...capture_message_history(),
        repeatSuppressionMessage: game._prevmsg ?? '',
        lastMessageKind: enumKey(messageKinds, game.iflags?.last_msg ?? 0, 'lastMessageKind'),
        lastHidingMonster: monsterId(game.gl?.last_hider ?? 0),
        nextCleaverSweepDirection: game.cleave_clockwise ? 'clockwise' : 'counterclockwise',
        pendingDelayedShapeChange: enumKey(shapeChanges, game.mvl_change ?? 0, 'pendingDelayedShapeChange'),
    };
    // These owners begin zeroed in C; JS creates their fields on first use.
    for (const [wire, native] of Object.entries(booleans)) history[wire] = !!game[native];
    for (const [wire, native] of Object.entries(counters)) history[wire] = game[native] ?? 0;
    for (const [wire, native] of Object.entries(moves)) history[wire] = decimal(game[native] ?? 0, wire);
    const terrain = registry.enums.terrain.find(e => e.cIndex === (game.iflags?.prev_decor ?? 0));
    check(terrain, 'lastMentionedDecor', 'unknown native terrain');
    history.lastMentionedDecor = terrain.key;
    const attributes = registry.enums.gameLogAttribute;
    const allowed = attributes.reduce((mask, entry) => mask | entry.cValue, 0);
    history.gameLog = (game.gamelog || []).map(entry => {
        const flags = entry.flags ?? 0;
        check(Number.isInteger(flags) && flags >= 0 && flags <= allowed,
              'gameLog', 'unknown native log flags');
        return { move: decimal(entry.turn, 'gameLog.move'), text: entry.text,
            attributes: attributes.filter(a => flags & a.cValue).map(a => a.key) };
    });
    history.wishHistory = [...(game.wish_history || [])];
    return history;
}

export function installHistoryState(history, registry) {
    // Prepare all scalar conversions before the ring installer can mutate an
    // owner. No prompt, message, RNG draw or gameplay producer runs here.
    const root = { _prevmsg: history.repeatSuppressionMessage,
        cleave_clockwise: history.nextCleaverSweepDirection === 'clockwise',
        mvl_change: shapeChanges.indexOf(history.pendingDelayedShapeChange),
        wish_history: [...history.wishHistory],
    };
    for (const [wire, native] of Object.entries(booleans)) root[native] = history[wire];
    for (const [wire, native] of Object.entries(counters)) root[native] = history[wire];
    for (const [wire, native] of Object.entries(moves)) root[native] = number64(history[wire], wire);
    const hider = history.lastHidingMonster === null ? 0 : Number(history.lastHidingMonster.slice(8));
    check(monsterId(hider) === history.lastHidingMonster,
          'lastHidingMonster', 'invalid native monster identity');
    const terrain = registry.enums.terrain.find(e => e.key === history.lastMentionedDecor);
    check(terrain, 'lastMentionedDecor', 'unregistered terrain');
    root.gamelog = history.gameLog.map(entry => ({
        turn: number64(entry.move, 'gameLog.move'), text: entry.text,
        flags: entry.attributes.reduce((flags, key) => {
            const attr = registry.enums.gameLogAttribute.find(a => a.key === key);
            check(attr, 'gameLog.attributes', 'unregistered attribute');
            return flags | attr.cValue;
        }, 0),
    }));
    install_message_history(history);
    Object.assign(game, root);
    (game.iflags ||= {}).last_msg = messageKinds.indexOf(history.lastMessageKind);
    game.iflags.prev_decor = terrain.cIndex;
    (game.gl ||= {}).last_hider = hider;
}
