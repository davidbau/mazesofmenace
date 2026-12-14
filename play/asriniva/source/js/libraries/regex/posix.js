/* Standalone POSIX ERE boolean-matching service for NetHack's configured
 * REG_EXTENDED|REG_NOSUB, C-locale Emscripten musl regex interface.
 *
 * Parser/compatibility rules are adapted from musl's TRE regcomp.c/regexec.c:
 * Copyright (c) 2001-2009 Ville Laurikari <vl@iki.fi>. All rights reserved.
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDER AND CONTRIBUTORS ``AS IS''
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
 * POSSIBILITY OF SUCH DAMAGE.
 *
 * Uses its own parser and position NFA, not JavaScript RegExp matching.
 * Inputs are Uint8Array or byte strings (each JS code unit must be <=255);
 * embedded NUL terminates a C string. TextEncoder is the caller's choice for
 * converting Unicode to UTF-8. In musl's C locale, bytes 128..255 map to
 * surrogate code units 0xdf80..0xdfff, not Unicode scalars.
 *
 * Scope: exactly compile flags 9; no BRE, capture offsets, UTF-8 locale,
 * REG_ICASE or REG_NEWLINE. Unsupported flags throw, rather than silently
 * changing semantics. ERE \1 is literal '1' in the reference (BRE alone has
 * backreferences). NFA expansion is bounded at one million states or
 * transitions and parser nesting is capped at ten thousand groups. Resource
 * exhaustion returns REG_ESPACE, without claiming identical native allocation
 * thresholds. No host, Node, Wasm, filesystem or network dependency.
 */

export const REG_EXTENDED = 1, REG_ICASE = 2, REG_NEWLINE = 4, REG_NOSUB = 8;
export const REG_NOTBOL = 1, REG_NOTEOL = 2;
export const REG_OK = 0, REG_NOMATCH = 1, REG_BADPAT = 2, REG_ECOLLATE = 3;
export const REG_ECTYPE = 4, REG_EESCAPE = 5, REG_ESUBREG = 6, REG_EBRACK = 7;
export const REG_EPAREN = 8, REG_EBRACE = 9, REG_BADBR = 10, REG_ERANGE = 11;
export const REG_ESPACE = 12, REG_BADRPT = 13;

const messages = ['No error', 'No match', 'Invalid regexp',
  'Unknown collating element', 'Unknown character class name',
  'Trailing backslash', 'Invalid back reference', "Missing ']'", "Missing ')'",
  "Missing '}'", 'Invalid contents of {}', 'Invalid character range',
  'Out of memory', 'Repetition not preceded by valid expression'];
export function posixRegexError(code) { return messages[code] ?? 'Unknown error'; }
const linuxMessages = ['Success', 'No match', 'Invalid regular expression', 'Invalid collation character',
  'Invalid character class name', 'Trailing backslash', 'Invalid back reference', 'Unmatched [, [^, [:, [., or [=',
  'Unmatched ( or \\(', 'Unmatched \\{', 'Invalid content of \\{\\}', 'Invalid range end', 'Memory exhausted',
  'Invalid preceding regular expression', 'Premature end of regular expression', 'Regular expression too big',
  'Unmatched ) or \\)'];
export function linuxRegexError(code) { return linuxMessages[code] ?? nativeRegexError(code); }
const DARWIN_REG_BADMAX = 18;
const nativeMessages = ['no explanation','regexec() failed to match','invalid regular expression',
  'invalid collating element','invalid character class','trailing backslash (\\)',
  'invalid backreference number','brackets ([ ]) not balanced','parentheses not balanced',
  'braces not balanced','invalid repetition count(s)','invalid character range','out of memory',
  'repetition-operator operand invalid','empty (sub)expression','"can\'t happen" -- you found a bug',
  'invalid argument to regex routine','illegal byte sequence','maximum repetition exceeds 255'];
export function nativeRegexError(code) {
  if (code & 256) return 'REG_0x' + ((code & ~256) >>> 0).toString(16);
  return nativeMessages[code] ?? '*** unknown regexp error code ***';
}

const handles = new WeakMap();
const EMPTY = Object.freeze({ kind: 'empty' });
const MAX_STATES = 1000000;
const CLASS_NAMES = new Set(['alnum', 'alpha', 'blank', 'cntrl', 'digit',
  'graph', 'lower', 'print', 'punct', 'space', 'upper', 'xdigit']);
// Additional character classes recognized by Darwin in the C locale.
const DARWIN_CLASS_NAMES = new Set(['rune', 'ideogram', 'phonogram', 'special']);
// Names for single-byte collating elements in the macOS C locale.
const nativeCollatingElements = new Map(Object.entries({
  NUL: 0, SOH: 1, STX: 2, ETX: 3, EOT: 4, ENQ: 5, ACK: 6, BEL: 7,
  BS: 8, HT: 9, LF: 10, VT: 11, FF: 12, CR: 13, SO: 14, SI: 15,
  DLE: 16, DC1: 17, DC2: 18, DC3: 19, DC4: 20, NAK: 21, SYN: 22, ETB: 23,
  CAN: 24, EM: 25, SUB: 26, ESC: 27, FS: 28, GS: 29, RS: 30, US: 31,
  IS4: 28, IS3: 29, IS2: 30, IS1: 31, 'full-stop': '.', 'circumflex-accent': '^', 'low-line': '_',
  alert: 7, backspace: 8, tab: 9, newline: 10, 'vertical-tab': 11,
  'form-feed': 12, 'carriage-return': 13, DEL: 127,
  space: ' ', 'exclamation-mark': '!', 'quotation-mark': '"', 'number-sign': '#',
  'dollar-sign': '$', 'percent-sign': '%', ampersand: '&', apostrophe: "'",
  'left-parenthesis': '(', 'right-parenthesis': ')', asterisk: '*', 'plus-sign': '+',
  comma: ',', hyphen: '-', 'hyphen-minus': '-', period: '.', slash: '/', solidus: '/',
  zero: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  colon: ':', semicolon: ';', 'less-than-sign': '<', 'equals-sign': '=',
  'greater-than-sign': '>', 'question-mark': '?', 'commercial-at': '@',
  'left-square-bracket': '[', backslash: '\\', 'reverse-solidus': '\\',
  'right-square-bracket': ']', circumflex: '^', underscore: '_', 'grave-accent': '`',
  'left-brace': '{', 'left-curly-bracket': '{', 'vertical-line': '|',
  'right-brace': '}', 'right-curly-bracket': '}', tilde: '~',
}).map(([name, value]) => [name, typeof value === 'number' ? value : value.charCodeAt(0)]));
const codeUnit = byte => byte < 128 ? byte : 0xdf00 | byte;
const alpha = c => c >= 65 && c <= 90 || c >= 97 && c <= 122;
const digit = c => c >= 48 && c <= 57;
const word = c => c === 95 || alpha(c) || digit(c);
function inClass(c, name) {
  switch (name) {
    case 'alnum': return alpha(c) || digit(c);
    case 'alpha': return alpha(c);
    case 'blank': return c === 32 || c === 9;
    case 'cntrl': return c < 32 || c === 127;
    case 'digit': return digit(c);
    case 'graph': return c >= 33 && c <= 126;
    case 'lower': return c >= 97 && c <= 122;
    case 'print': return c >= 32 && c <= 126;
    case 'punct': return c >= 33 && c <= 126 && !alpha(c) && !digit(c);
    // The C locale classifies all non-NUL ASCII bytes as runes.
    case 'rune': return c > 0 && c <= 127;
    case 'ideogram':
    case 'phonogram':
    case 'special': return false;
    case 'space': return c === 32 || c >= 9 && c <= 13;
    case 'upper': return c >= 65 && c <= 90;
    case 'xdigit': return digit(c) || c >= 65 && c <= 70 || c >= 97 && c <= 102;
    default: return false;
  }
}

function cBytes(input) {
  if (typeof input === 'string') {
    const bytes = [];
    for (let i = 0; i < input.length; ++i) {
      const c = input.charCodeAt(i);
      if (c > 255) throw new TypeError('Expected a byte string; encode Unicode explicitly');
      if (!c) break;
      bytes.push(c);
    }
    return Uint8Array.from(bytes);
  }
  if (!(input instanceof Uint8Array)) throw new TypeError('Expected Uint8Array or byte string');
  const end = input.indexOf(0);
  return input.subarray(0, end < 0 ? input.length : end);
}

class CompileError extends Error {
  constructor(code) { super(posixRegexError(code)); this.code = code; }
}
const fail = code => { throw new CompileError(code); };
const character = (ranges, classes = [], negate = false) => ({ kind: 'char', ranges, classes, negate });
const literal = c => character([[c, c]]);
function branch(parts) { return parts.length ? parts.length === 1 ? parts[0] : { kind: 'concat', parts } : EMPTY; }
function alternative(parts) { return parts.length === 1 ? parts[0] : { kind: 'alt', parts }; }

class Parser {
  constructor(bytes, dialect) {
    this.bytes = bytes; this.at = 0; this.groups = 0;
    this.native = Boolean(dialect); this.linux = dialect === 'linux';
    this.trackCaptures = this.linux && bytes.some((b, i) => b === 92 && bytes[i+1] >= 49 && bytes[i+1] <= 57);
    this.closedGroups = 0; this.hasBackreference = false;
  }
  peek(n = 0) { return this.bytes[this.at + n] || 0; }
  checkLinuxBracketName(delimiter) {
    // glibc permits up to 31 bytes between the opener and its matching terminator.
    for (let i = 2; i <= 33 && this.peek(i); ++i)
      if (this.peek(i) === delimiter && this.peek(i + 1) === 93) return;
    fail(REG_EBRACK);
  }
  bracketElement() {
    const delimiter = this.peek(1);
    if (this.native && !this.linux && this.peek() === 91 && !delimiter) fail(REG_EBRACK);
    if (this.peek() !== 91 || delimiter !== 46 && delimiter !== 61)
      return { value: codeUnit(this.bytes[this.at++]), equivalent: false };
    if (!this.native) fail(REG_ECOLLATE);
    if (this.linux) this.checkLinuxBracketName(delimiter);
    this.at += 2;
    let name = '';
    while (this.peek() && !(this.peek() === delimiter && this.peek(1) === 93))
      name += String.fromCharCode(this.bytes[this.at++]);
    const value = name.length === 1
      ? codeUnit(name.charCodeAt(0)) : this.linux ? undefined : nativeCollatingElements.get(name);
    if (!this.peek() || (value === undefined && (!this.linux || delimiter === 61))) fail(REG_ECOLLATE);
    this.at += 2;
    // Darwin treats a named element such as [=space=] as its collating
    // character when it starts a range. A one-byte equivalence class
    // such as [=a=] cannot start one.
    return { value, equivalent: delimiter === 61 && name.length === 1 };
  }
  bracket() {
    let negate = false;
    if (this.peek() === 94) { negate = true; ++this.at; }
    const start = this.at, ranges = [], classes = [];
    while (true) {
      const b = this.peek();
      if (!b) fail(this.linux && this.at === start ? REG_BADPAT : REG_EBRACK);
      if (b === 93 && this.at !== start) { ++this.at; return character(ranges, classes, negate); }
      if (b === 45 && this.at !== start && this.peek(1) !== 93) {
        // A character class or a completed range cannot start a new range.
        if (this.native && !this.linux && !this.peek(1)) fail(REG_EBRACK);
        if (this.native || this.peek(1) !== 45 || this.peek(2) === 93) fail(REG_ERANGE);
      }
      if (b === 91 && this.peek(1) === 58) {
        if (this.linux) this.checkLinuxBracketName(58);
        this.at += 2;
        let name = '';
        while (this.peek() && this.peek() !== 58 && name.length < 14)
          name += String.fromCharCode(this.bytes[this.at++]);
        const known = CLASS_NAMES.has(name) || this.native && !this.linux && DARWIN_CLASS_NAMES.has(name);
        if (!known || this.peek() !== 58 || this.peek(1) !== 93) fail(REG_ECTYPE);
        this.at += 2; classes.push(name);
        if (negate && classes.length > 64) fail(REG_ESPACE);
      } else {
        const first = this.bracketElement();
        const min = first.value;
        let max = min;
        if (min === undefined && !this.peek()) fail(REG_EBRACK);
        if (this.peek() === 45 && this.peek(1) !== 93) {
          ++this.at;
          if (first.equivalent && (this.linux || this.peek())) fail(REG_ERANGE);
          if (!this.peek()) fail(this.native ? REG_EBRACK : REG_ERANGE);
          // A range must end in a character or a collating element.
          if (this.native && this.peek() === 91 && (this.peek(1) === 58 || this.peek(1) === 61)) {
            if (this.linux) this.checkLinuxBracketName(this.peek(1));
            fail(REG_ERANGE);
          }
          max = this.native ? this.bracketElement().value : codeUnit(this.bytes[this.at++]);
        }
        if (min === undefined || max === undefined) fail(REG_ECOLLATE);
        if (min > max) fail(REG_ERANGE);
        ranges.push([min, max]);
      }
      if (ranges.length + classes.length > 32768) fail(REG_ESPACE);
    }
  }
  atom() {
    if (this.native && !this.linux && this.peek() === 91 && this.peek(1) === 91 && this.peek(2) === 58
        && (this.peek(3) === 60 || this.peek(3) === 62) && this.peek(4) === 58
        && this.peek(5) === 93 && this.peek(6) === 93) {
      const assertion = this.peek(3) === 60 ? 'bow' : 'eow';
      this.at += 7;
      return { kind: 'assert', assertion };
    }
    const b = this.bytes[this.at++];
    if (b === 91) return this.bracket();
    if (b === 46) return character([[0, 0x10ffff]]);
    if (b === 94 || b === 36) return { kind: 'assert', assertion: b === 94 ? 'bol' : 'eol' };
    if (b === 123 && this.linux) fail(REG_BADRPT);
    if (b === 123 && this.native && digit(this.peek())) {
      // Darwin diagnoses the interval itself before checking for a preceding atom.
      this.interval();
      fail(REG_BADRPT);
    }
    if (b === 42 || b === 43 || b === 63 || b === 123 && !this.native) fail(REG_BADRPT);
    if (b !== 92) return literal(codeUnit(b));
    const escaped = this.bytes[this.at++];
    if (!escaped) fail(REG_EESCAPE);
    if (this.linux) {
      if (escaped >= 49 && escaped <= 57) {
        const group = escaped - 48;
        if (!(this.closedGroups & (1 << group))) fail(REG_ESUBREG);
        this.hasBackreference = true;
        return {kind:'reference', group};
      }
      const assertion = {98:'linuxWb', 66:'linuxNwb', 60:'bow', 62:'eow', 96:'start', 39:'end'}[escaped];
      if (assertion) return {kind:'assert', assertion};
      if (escaped === 119 || escaped === 87) return character([[95,95]], ['alnum'], escaped === 87);
      if (escaped === 115 || escaped === 83) return character([], ['space'], escaped === 83);
    }
    if (this.native) return literal(codeUnit(escaped));
    const macros = { 116: 9, 110: 10, 114: 13, 102: 12, 97: 7, 101: 27 };
    if (macros[escaped] !== undefined) return literal(macros[escaped]);
    if (escaped === 119 || escaped === 87) return character([[95, 95]], ['alnum'], escaped === 87);
    if (escaped === 115 || escaped === 83) return character([], ['space'], escaped === 83);
    if (escaped === 100 || escaped === 68) return character([], ['digit'], escaped === 68);
    const assertions = { 98: 'wb', 66: 'nwb', 60: 'bow', 62: 'eow' };
    if (assertions[escaped]) return { kind: 'assert', assertion: assertions[escaped] };
    if (escaped === 120) {
      const braces = this.peek() === 123;
      if (braces) ++this.at;
      let v = 0;
      for (let i = 0; i < (braces ? 8 : 2) && v < 0x110000; ++i) {
        const c = this.peek();
        const hex = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
        if (hex < 0) break;
        v = 16 * v + hex; ++this.at;
      }
      if (braces && this.bytes[this.at++] !== 125) fail(REG_EBRACE);
      return literal(v);
    }
    return literal(codeUnit(escaped));
  }
  interval() {
    const limit = this.linux ? 32767 : 255;
    const count = () => {
      if (!digit(this.peek())) return -1;
      let value = 0;
      while (digit(this.peek())) {
        value = 10 * value + this.bytes[this.at++] - 48;
        if (value > limit) {
          if (this.linux) while (digit(this.peek())) ++this.at;
          return limit + 1;
        }
      }
      return value;
    };
    const min = this.linux && this.peek() === 44 ? 0 : count();
    const max = this.peek() === 44 ? (++this.at, count()) : min;
    const oversized = min > limit || max > limit;
    if (!this.linux && oversized) fail(this.native ? DARWIN_REG_BADMAX : REG_BADBR);
    if (this.linux && this.peek() !== 125 && this.bytes.indexOf(125, this.at) < 0)
      fail(this.bytes.indexOf(44, this.at) < 0 ? REG_EBRACE : REG_BADBR);
    if (min < 0 || max >= 0 && max < min) fail(REG_BADBR);
    if (this.native && !this.peek()) fail(REG_EBRACE);
    if (this.bytes[this.at++] !== 125) fail(REG_BADBR);
    if (oversized) fail(15);
    return [min, max];
  }
  repetitions(node, assertionAtom = false) {
    let repeated = false;
    while ([42, 43, 63, 123].includes(this.peek())) {
      if (this.linux && assertionAtom) fail(REG_BADRPT);
      if (this.native && !this.linux && this.peek() === 123 && !digit(this.peek(1))) break;
      const b = this.bytes[this.at++];
      let min = b === 43 ? 1 : 0, max = b === 63 ? 1 : -1;
      if (b === 123) [min, max] = this.interval();
      if (this.native && !this.linux && (assertionAtom || repeated)) fail(REG_BADRPT);
      node = max === 0 ? EMPTY : { kind: 'repeat', child: node, min, max };
      repeated = true;
    }
    return node;
  }
  parse() {
    const stack = [];
    let parts = [], choices = [];
    while (true) {
      const b = this.peek();
      if (b === 40) {
        ++this.at; ++this.groups;
        stack.push({ parts, choices, group:this.groups, entry:this.closedGroups, alternatives:0 }); parts = []; choices = [];
        if (stack.length > 10000) fail(REG_ESPACE);
      } else if (!b || b === 124 || b === 41 && stack.length) {
        if (this.native && !this.linux && !parts.length && !(b===41 && stack.length && !choices.length)) {
          if (!b && stack.length) fail(REG_EPAREN);
          fail(14);
        }
        choices.push(branch(parts)); parts = [];
        if (b === 124) {
          const parent = stack.at(-1);
          if (parent) parent.alternatives |= this.closedGroups;
          this.closedGroups = parent?.entry ?? 0;
          ++this.at; continue;
        }
        const result = alternative(choices);
        if (!b) {
          if (stack.length) fail(REG_EPAREN);
          return result;
        }
        ++this.at;
        const parent = stack.pop();
        ({ parts, choices } = parent);
        this.closedGroups |= parent.alternatives;
        const capture = this.trackCaptures && parent.group <= 9;
        if (capture) this.closedGroups |= 1 << parent.group;
        parts.push(this.repetitions(capture ? {kind:'capture', group:parent.group, child:result} : result));
      } else {
        const atom = this.atom();
        parts.push(this.repetitions(atom, atom.kind === 'assert'));
      }
    }
  }
}

// TRE selects the first nullable branch and collects assertions even when a
// nullable iteration is skipped. Linux glibc accepts any matching empty path.
function compileNfa(root, linux) {
  const states = [];
  const zeroWidth = new WeakMap();
  let transitions = 0;
  const add = state => {
    if (states.length >= MAX_STATES) fail(REG_ESPACE);
    states.push(state); return states.length - 1;
  };
  const noAssertions = [0];
  const empty = () => ({ nullable: true, empty: noAssertions, first: [], last: [] });
  function connect(left, right) {
    for (const from of left) for (const to of right) {
      if (++transitions > MAX_STATES) fail(REG_ESPACE);
      states[from.id].out.push({ id: to.id, assertions: from.assertions | to.assertions });
    }
  }
  // A weaker set of requirements already accepts every boundary a stricter
  // one accepts. Keep only distinct, nonredundant paths through an empty match.
  function minimal(masks) {
    if (masks.includes(0)) return noAssertions;
    const unique = [...new Set(masks)];
    return unique.filter(m => !unique.some(n => n !== m && (m & n) === n));
  }
  function withAssertions(positions, masks) {
    if (masks.length === 1) return masks[0] === 0 ? positions :
      positions.map(p => ({ id: p.id, assertions: p.assertions | masks[0] }));
    const byPosition = new Map();
    for (const {id, assertions} of positions) {
      if (!byPosition.has(id)) byPosition.set(id, new Set());
      for (const mask of masks) byPosition.get(id).add(assertions | mask);
    }
    return [...byPosition].flatMap(([id, paths]) => minimal([...paths]).map(assertions => ({ id, assertions })));
  }
  function concat(left, right) {
    connect(left.last, right.first);
    const nullable = left.nullable && right.nullable;
    return { nullable, empty: nullable ? minimal(left.empty.flatMap(a => right.empty.map(b => a | b))) : noAssertions,
      first: left.nullable ? [...withAssertions(right.first, left.empty), ...left.first] : left.first,
      last: right.nullable ? [...withAssertions(left.last, right.empty), ...right.last] : right.last };
  }
  function union(left, right) {
    return { nullable: left.nullable || right.nullable,
      empty: linux && left.nullable && right.nullable ? minimal([...left.empty, ...right.empty]) : left.nullable ? left.empty : right.empty,
      first: [...left.first, ...right.first], last: [...left.last, ...right.last] };
  }
  function iteration(child, min, max) {
    if (max < 0) connect(child.last, child.first);
    return { ...child, nullable: min === 0 || child.nullable,
      empty: child.nullable && !(linux && min === 0) ? child.empty : noAssertions };
  }
  function characterRepetition(child, min, max) {
    // Each count follows the same chain. Link its allowed endpoints to the
    // next expression instead of connecting every optional copy to every later copy.
    const count = max < 0 ? Math.max(1, min) : max;
    const positions = [];
    for (let i = 0; i < count; i++) {
      const id = add({ ...child, out: [] });
      const position = { id, assertions: 0 };
      if (i) connect([positions[i - 1]], [position]);
      positions.push(position);
    }
    const last = max < 0 ? [positions.at(-1)] : positions.slice(Math.max(1, min) - 1);
    if (max < 0) connect(last, last);
    return { nullable: min === 0, empty: noAssertions, first: positions.slice(0, 1), last };
  }
  function emit(node) {
    const cached = zeroWidth.get(node);
    if (cached) return cached;
    const result = emitUncached(node);
    // Empty groups and assertions have no state IDs to duplicate. Cache
    // their summaries so nested repetition cannot expand them exponentially.
    if (!result.first.length) zeroWidth.set(node, result);
    return result;
  }
  function emitUncached(node) {
    switch (node.kind) {
      case 'empty': return empty();
      case 'assert': return { ...empty(), empty: [ASSERTIONS[node.assertion]] };
      case 'char': {
        const id = add({ ...node, out: [] }), position = { id, assertions: 0 };
        return { nullable: false, empty: noAssertions, first: [position], last: [position] };
      }
      case 'capture': return emit(node.child);
      case 'concat': return node.parts.map(emit).reduce(concat);
      case 'alt': return node.parts.map(emit).reduce(union);
      case 'repeat': {
        const child = node.child;
        if (child.kind === 'char') return characterRepetition(child, node.min, node.max);
        if (child.kind === 'repeat' && child.child.kind === 'char') {
          // Repeating a?, a*, or a+ yields a continuous range of counts.
          if (child.min === 0 && child.max === 1)
            return characterRepetition(child.child, 0, node.max);
          if (child.max < 0 && child.min <= 1)
            return characterRepetition(child.child, child.min * node.min, -1);
        }
        if (node.min <= 1 && node.max <= 1) return iteration(emit(node.child), node.min, node.max);
        let required = null, optional = null;
        for (let i = 0; i < node.min; ++i) {
          const copy = emit(node.child);
          required = required ? concat(required, copy) : copy;
        }
        if (node.max < 0) optional = iteration(emit(node.child), 0, -1);
        else for (let i = node.min; i < node.max; ++i) {
          const copy = emit(node.child);
          optional = union(empty(), optional ? concat(copy, optional) : copy);
        }
        return required ? optional ? concat(required, optional) : required : optional;
      }
      default: throw new Error('Invalid regex AST node');
    }
  }
  const body = emit(root), final = add({ kind: 'match', out: [] });
  const finalPosition = { id: final, assertions: 0 };
  const result = concat(body, { nullable: false, empty: noAssertions, first: [finalPosition], last: [finalPosition] });
  return { states, initial: result.first, final, linux };
}

const ASSERTIONS = { bol: 1, eol: 2, bow: 16, eow: 32, wb: 64, nwb: 128, linuxWb: 256, linuxNwb: 512, start: 1024, end: 2048 };

/** Compile configured ERE bytes. Returns {status, handle, error}; handle is
 * opaque and null on failure. Compilation never retains caller byte storage. */
export function compilePosixRegex(pattern, flags = REG_EXTENDED | REG_NOSUB, native = false) {
  if (flags !== (REG_EXTENDED | REG_NOSUB))
    throw new RangeError('Only configured REG_EXTENDED|REG_NOSUB (9) is supported');
  const bytes = cBytes(pattern);
  try {
    const parser = new Parser(bytes, native), root = parser.parse();
    const compiled = parser.hasBackreference ? {root} : compileNfa(root, parser.linux), handle = Object.freeze({});
    handles.set(handle, { ...compiled, groups: parser.groups });
    return { status: REG_OK, handle, error: posixRegexError(REG_OK) };
  } catch (error) {
    if (error instanceof CompileError || error instanceof RangeError)
      return { status: error.code ?? REG_ESPACE, handle: null,
        error: posixRegexError(error.code ?? REG_ESPACE) };
    throw error;
  }
}

function assertionMatches(name, pos, bytes, flags) {
  const before = pos ? codeUnit(bytes[pos - 1]) : 0;
  const after = pos < bytes.length ? codeUnit(bytes[pos]) : 0;
  switch (name) {
    case 'bol': return pos === 0 && !(flags & REG_NOTBOL);
    case 'eol': return pos === bytes.length && !(flags & REG_NOTEOL);
    case 'start': return pos === 0;
    case 'end': return pos === bytes.length;
    case 'linuxWb': return word(before) !== word(after);
    case 'linuxNwb': return word(before) === word(after);
    case 'bow': return !word(before) && word(after);
    case 'eow': return word(before) && !word(after);
    // musl's extension treats start/end as boundaries independently of word
    // character classification. This differs from JS's built-in \b/\B.
    case 'wb': return pos === 0 || pos === bytes.length || word(before) !== word(after);
    case 'nwb': return pos !== 0 && pos !== bytes.length && word(before) === word(after);
    default: return false;
  }
}
function assertionsMatch(mask, pos, bytes, flags, afterLinuxByte, beforeLinuxByte) {
  if (!mask) return true;
  // glibc recognizes the line boundary when the transition consumes the newline.
  if (afterLinuxByte && bytes[pos - 1] === 10) mask &= ~ASSERTIONS.bol;
  if (beforeLinuxByte && bytes[pos] === 10) mask &= ~ASSERTIONS.eol;
  for (const name in ASSERTIONS)
    if ((mask & ASSERTIONS[name]) && !assertionMatches(name, pos, bytes, flags)) return false;
  return true;
}
function characterMatches(state, c) {
  let result = state.ranges.some(([lo, hi]) => c >= lo && c <= hi)
    || state.classes.some(name => inClass(c, name));
  return state.negate ? !result : result;
}

// glibc can use an empty capture from another path at the candidate start.
// Assertions have zero width here. The actual match still checks their conditions.
function initialEmptyGroups(root) {
  let groups = 0;
  function visit(node) {
    switch (node.kind) {
      case 'char': return false;
      case 'reference': return Boolean(groups & (1 << node.group));
      case 'concat': return node.parts.every(visit);
      case 'alt': {
        let nullable = false;
        for (const part of node.parts) if (visit(part)) nullable = true;
        return nullable;
      }
      case 'repeat': return visit(node.child) || node.min === 0;
      case 'capture':
        if (!visit(node.child)) return false;
        groups |= 1 << node.group;
    }
    return true;
  }
  visit(root);
  return groups;
}

// Keep distinct capture boundaries until the rest of the expression matches.
function matchBackreferences(root, bytes, flags, emptyGroups, emptyBoundary = false) {
  let nullable, initialPos;
  const tail = root.kind === 'concat' ? root.parts : [];
  const refIndex = tail.length - (tail.at(-1)?.assertion === 'eol' ? 2 : 1);
  const terminalRun = tail[refIndex]?.kind === 'reference' && tail[refIndex - 1]?.child?.group === tail[refIndex].group
      ? tail[refIndex - 1] : null;
  function matchesSpan(start, end, pos) {
    if (start === undefined || pos < 0 || pos + end - start > bytes.length) return false;
    for (let i = start; i < end; ++i) if (bytes[i] !== bytes[pos + i - start]) return false;
    return true;
  }
  function charRepeat(node, allowRange = false) {
    if (allowRange && node?.kind === 'char') return {child:node, min:1, max:1};
    return node?.kind === 'repeat' && (allowRange || (node.min === 0 && node.max === 1))
        && node.child.kind === 'char' ? node : null;
  }
  function addSplits(ends, split, repeat) {
    const first = split + (repeat?.min ?? 0);
    const limit = repeat?.max === -1 ? bytes.length : Math.min(bytes.length, split + (repeat?.max ?? 0));
    for (; split <= limit; split++) {
      if (split >= first) {
        // An unbounded repeat already visited here covers its entire matching suffix.
        if (repeat?.max === -1 && ends.has(split)) break;
        ends.add(split);
      }
      if (split === limit || !characterMatches(repeat.child, codeUnit(bytes[split]))) break;
    }
  }
  // For a nullable Linux expression, trailing references can use different
  // capture paths reaching the same position. A repeated character between
  // references can advance the split. An optional suffix can consume the last byte.
  function matchRunEnd(states, parts, startIndex, lastIndex, earliestEnd) {
    // Initial empty groups can satisfy the whole run before any byte is consumed.
    if (earliestEnd <= initialPos && parts.slice(startIndex, lastIndex + 1).every(part =>
        part.kind === 'reference' ? emptyGroups & (1 << part.group) : part.min === 0)) {
      for (const state of states.values()) if (state.pos === initialPos) return initialPos;
    }
    let splits = new Map();
    const first = 2 * parts[startIndex].group, second = 2 * parts[lastIndex].group;
    const between = charRepeat(parts[startIndex + 1], true);
    for (const {pos, captures} of states.values()) {
      const start = captures[first], end = captures[first + 1];
      if (!matchesSpan(start, end, pos)) continue;
      if (!splits.has(pos)) splits.set(pos, new Set());
      const split = pos + end - start;
      addSplits(splits.get(pos), split, between);
    }
    for (let i = startIndex + (between ? 2 : 1); i < lastIndex; i++) {
      const group = 2 * parts[i].group, repeat = charRepeat(parts[i + 1], true), next = new Map();
      for (const {pos, captures} of states.values()) {
        const offsets = splits.get(pos);
        if (!offsets) continue;
        const lo = captures[group], hi = captures[group + 1];
        for (const at of offsets) {
          if (!matchesSpan(lo, hi, at)) continue;
          if (!next.has(pos)) next.set(pos, new Set());
          const split = at + hi - lo;
          addSplits(next.get(pos), split, repeat);
        }
      }
      splits = next;
      if (repeat) i++;
    }
    for (const {pos, captures} of states.values()) {
      const start = captures[second], end = captures[second + 1];
      for (let limit = bytes.length; limit >= earliestEnd; limit--) {
        const split = limit - (end - start);
        if (splits.get(pos)?.has(split) && matchesSpan(start, end, split)) return limit;
      }
    }
    return -1;
  }
  function add(states, pos, captures) {
    states.set(pos + ':' + captures.join(','), {pos, captures});
  }
  function advance(node, states, earliestEnd = -1, repeated = false) {
    // No later reference reads this terminal group's offsets. Its child can use all incoming paths.
    if (node.kind === 'capture' && earliestEnd >= 0) return advance(node.child, states, earliestEnd, repeated);
    if (node.kind === 'concat') {
      const parts = node.parts;
      // All positions from earliestEnd through the end can finish the enclosing suffix.
      const anchored = node === root && parts.at(-1).assertion === 'eol';
      if (anchored) earliestEnd = bytes.length;
      const end = anchored ? parts.length - 1 : earliestEnd >= 0 ? parts.length : -1;
      const suffix = charRepeat(parts[end - 1])?.child;
      const beforeSuffix = suffix && earliestEnd > 0 && characterMatches(suffix, codeUnit(bytes[earliestEnd - 1]))
          ? earliestEnd - 1 : earliestEnd;
      const last = end - (suffix ? 2 : 1);
      let first = last;
      if (parts[last]?.kind === 'reference') while (first > 0) {
        const previous = first - (charRepeat(parts[first - 1], true) ? 2 : 1);
        if (parts[previous]?.kind !== 'reference') break;
        first = previous;
      }
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (i >= first && i < last && part.kind === 'reference' && bytes.length && !(flags & REG_NOTEOL)
            && (nullable ??= matchBackreferences(root, [], flags, emptyGroups, true) === REG_OK)) {
          const result = new Map();
          const matched = matchRunEnd(states, parts, i, last, beforeSuffix);
          if (matched >= 0) {
            add(result, Math.max(matched, earliestEnd), []);
            return result;
          }
          // With several possible endpoints, keep the ordinary capture paths as well.
          if (earliestEnd === bytes.length && i + (charRepeat(parts[i + 1], true) ? 2 : 1) === last) return result;
        }
        const ending = i === last ? beforeSuffix : i === end - 1 ? earliestEnd : -1;
        states = advance(part, states, ending, repeated);
        if (!states.size) break;
      }
      return states;
    }
    const next = new Map();
    if (node.kind === 'alt') {
      for (const part of node.parts)
        for (const [key, state] of advance(part, states, earliestEnd, repeated)) next.set(key, state);
    } else if (node.kind === 'repeat') {
      if (!repeated && (node.min > 1 || (node.min === 0 && node.max > 1))) {
        let body = node.child;
        while (body.kind === 'capture') body = body.child;
        // At a single cursor, duplicate zero-width copies have no distinct capture.
        // An enclosing repetition can revisit the group at different positions.
        if (body.kind === 'empty' || body.kind === 'assert') return advance(node.min ? body : EMPTY, states);
      }
      // Duplicating a captured unbounded character run in an interval can
      // consume the input without leaving a span for a later backreference.
      const run = node.child.kind === 'capture' && charRepeat(node.child.child, true);
      const unboundedRun = run?.min > 0 && run.max < 0;
      const duplicatedRun = unboundedRun && (node.min > 1 || (node.min === 0 && node.max > 1));
      // A final backreference loses a multi-copy capture even with several starting offsets.
      const singleStart = states.size === 1;
      // Adjacent starts with identical earlier captures share the last possible closing boundary.
      // An open interval duplicates its required copies before entering the loop.
      const overlapCount = node.max < 0 ? node.min : node.max;
      let overlapEnd = -1;
      if (run?.min > 0 && run.max > run.min && overlapCount > 1) {
        const first = states.values().next().value;
        if (singleStart || Array.from(states.values()).every((state, i) =>
            state.pos === first.pos + i && state.captures === first.captures))
          overlapEnd = first.pos + states.size - 1 + (overlapCount - 1) * run.max;
      }
      const splitRun = unboundedRun && node.min === 1 && node.max !== 1 && !repeated
          && (singleStart || node === terminalRun);
      for (let count = 0; states.size; ++count) {
        if (count >= node.min) {
          for (const [key, state] of states) {
            if (node.max < 0 && next.has(key)) states.delete(key);
            else if (node.child.kind === 'capture' && (duplicatedRun || ((node.max < 0 || count === node.max) && state.pos <= overlapEnd) || (count > node.min && count < node.max)
                || (splitRun && (count > 1 || singleStart && state.pos - state.captures[2 * node.child.group] >= 2 * run.min)))) {
              // glibc aliases directly nested captures. A partial optional copy supplies none of them.
              const captures = state.captures.slice();
              for (let capture = node.child; capture.kind === 'capture'; capture = capture.child)
                captures.fill(undefined, 2 * capture.group, 2 * capture.group + 2);
              add(next, state.pos, captures);
            } else next.set(key, state);
          }
        }
        if (count === node.max || !states.size) break;
        states = advance(node.child, states, -1, repeated || node.max !== 1);
      }
    } else for (const [key, state] of states) {
      const {pos, captures} = state;
      switch (node.kind) {
        case 'empty': next.set(key, state); break;
        case 'assert':
          // A word boundary can consume zero bytes even when an empty subject has no word.
          if ((emptyBoundary && ['linuxWb','bow','eow'].includes(node.assertion))
              || assertionMatches(node.assertion, pos, bytes, flags)) next.set(key, state);
          break;
        case 'char':
          if (pos < bytes.length && characterMatches(node, codeUnit(bytes[pos]))) add(next, pos + 1, captures);
          break;
        case 'capture':
          for (const end of advance(node.child, new Map([[key, state]]), earliestEnd, repeated).values()) {
            const saved = end.captures.slice();
            saved[2 * node.group] = pos;
            saved[2 * node.group + 1] = end.pos;
            add(next, end.pos, saved);
          }
          break;
        case 'reference': {
          const start = captures[2 * node.group], end = captures[2 * node.group + 1];
          if (matchesSpan(start, end, pos)) add(next, pos + end - start, captures);
          else if (start === undefined && pos === initialPos && (emptyGroups & (1 << node.group))) next.set(key, state);
          break;
        }
      }
    }
    return next;
  }
  for (initialPos = 0; initialPos <= bytes.length; ++initialPos) {
    const initial = new Map();
    add(initial, initialPos, []);
    if (advance(root, initial).size) return REG_OK;
  }
  return REG_NOMATCH;
}

/** Return REG_OK or REG_NOMATCH; no offsets are produced in REG_NOSUB mode.
 * Freed/foreign handles return REG_BADPAT; native use-after-free is undefined. */
export function execPosixRegex(handle, text, flags = 0) {
  if (!Number.isInteger(flags) || flags < 0 || flags & ~(REG_NOTBOL | REG_NOTEOL))
    throw new RangeError('Unsupported regex execution flags');
  const compiled = handles.get(handle);
  if (!compiled) return REG_BADPAT;
  const bytes = cBytes(text), { states, initial, final, linux } = compiled;
  if (compiled.root) {
    compiled.emptyGroups ??= initialEmptyGroups(compiled.root);
    return matchBackreferences(compiled.root, bytes, flags, compiled.emptyGroups);
  }
  let active = new Set();
  for (let pos = 0; pos <= bytes.length; ++pos) {
    for (const position of initial)
      if (assertionsMatch(position.assertions, pos, bytes, flags, false, linux && position.id !== final))
        active.add(position.id);
    if (active.has(final)) return REG_OK;
    const next = new Set();
    if (pos < bytes.length) for (const id of active) {
      const state = states[id];
      if (characterMatches(state, codeUnit(bytes[pos]))) for (const transition of state.out)
        if (assertionsMatch(transition.assertions, pos + 1, bytes, flags, linux, linux && transition.id !== final))
          next.add(transition.id);
    }
    active = next;
  }
  return REG_NOMATCH;
}

export function matchPosixRegex(handle, text, flags = 0) { return execPosixRegex(handle, text, flags) === REG_OK; }
export function freePosixRegex(handle) { return handles.delete(handle); }
