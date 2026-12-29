// sys/share/posixregex.c:66-104: regcomp(REG_EXTENDED | REG_NOSUB) and
// regexec in the Linux recorder's C locale. Both inputs are byte strings.
const classes = {
    alnum: 'A-Za-z0-9', alpha: 'A-Za-z', blank: '\\t ', cntrl: '\\x01-\\x1f\\x7f',
    digit: '0-9', graph: '\\x21-\\x7e', lower: 'a-z', print: '\\x20-\\x7e',
    punct: '\\x21-\\x2f\\x3a-\\x40\\x5b-\\x60\\x7b-\\x7e',
    space: '\\x09-\\x0d ', upper: 'A-Z', xdigit: '0-9A-Fa-f',
};
const endOfString = '(?![^\\x00])';
const wordOps = {
    w: '\\w', W: '[^\\w\\x00]', s: '[' + classes.space + ']', S: '[^\\x00' + classes.space + ']',
    b: '\\b', B: '\\B', '<': '\\b(?=\\w)', '>': '\\b(?!\\w)', '`': '^', "'": endOfString,
};
const byte = (code) => '\\x' + code.toString(16).padStart(2, '0');
const bracketError = 'Unmatched [, [^, [:, [., or [=';
const badRepeat = 'Invalid preceding regular expression';
const badRange = 'Invalid range end';
const repeatOperators = '*+?{';
class EREError extends Error {}
const fail = message => { throw new EREError(message); };

const cstring = (s) => { const i = s.indexOf('\0'); return i < 0 ? s : s.slice(0, i); };

export function ere_compile(pattern) {
    const src = cstring(pattern);
    let i = 0, groups = 0, closed = 0;
    const refs = new Set();

    // POSIX brackets: backslash is ordinary, ']' can be the first member,
    // and only a single-byte collating symbol can be a range endpoint.
    function bracket() {
        const negated = src[i] === '^';
        if (negated) i++;
        if (i === src.length) fail('Invalid regular expression');
        const first = i;
        let body = '', pending = -1, range = false;
        for (; i < src.length; i++) {
            const ch = src[i];
            if (ch === ']' && i !== first) {
                i++;
                return '[' + (negated ? '^\\x00' : '') + body + ']';
            }
            if (ch === '-' && i !== first && !range && src[i + 1] !== ']') {
                if (pending < 0) fail(badRange);
                range = true;
                continue;
            }
            let c = ch.charCodeAt(0);
            const kind = src[i + 1];
            if (ch === '[' && (kind === ':' || kind === '.' || kind === '=')) {
                const end = src.indexOf(kind + ']', i + 2);
                if (end < 0) fail(bracketError);
                if (range && kind !== '.') fail(badRange);
                const name = src.slice(i + 2, end);
                i = end + 1;
                if (kind === ':') {
                    if (!Object.hasOwn(classes, name)) fail('Invalid character class name');
                } else if (name.length !== 1) fail('Invalid collation character');
                if (kind !== '.') {
                    body += kind === ':' ? classes[name] : byte(name.charCodeAt(0));
                    pending = -1;
                    continue;
                }
                c = name.charCodeAt(0);
            }
            // Emit a literal immediately. If it starts a range, the next
            // endpoint appends '-' after it, unless the range is invalid.
            if (range) {
                if (c < pending) fail(badRange);
                body += '-';
            }
            body += byte(c);
            pending = range ? -1 : c;
            range = false;
        }
        fail(bracketError);
    }
    // glibc posix/regcomp.c: parse_reg_exp, parse_sub_exp, parse_dup_op.
    const expression = (nested) => {
        const incoming = closed;
        let alternatives = 0, source = '';
        while (i < src.length) {
            const ch = src[i++];
            if (nested && ch === ')') { closed |= alternatives; return source; }
            if (ch === '|') {
                alternatives |= closed;
                closed = incoming;
                source += '|';
                continue;
            }
            let atom, anchor = false;
            if (ch === '(') {
                const n = ++groups;
                const sub = expression(true);
                if (n <= 9) closed |= 1 << n;
                atom = `(?<g${n}>(?:${sub}))`;
            } else if (ch === '[') atom = bracket();
            else if (ch === '\\') {
                if (i === src.length) fail('Trailing backslash');
                const e = src[i++];
                if (e >= '1' && e <= '9') {
                    if (!(closed & (1 << Number(e)))) fail('Invalid back reference');
                    refs.add(Number(e));
                    atom = `(?=[^\\x00]*\\k<p${e}>(?![\\s\\S]))\\k<g${e}>`;
                } else if (Object.hasOwn(wordOps, e)) {
                    anchor = !'wWsS'.includes(e);
                    atom = wordOps[e];
                } else atom = byte(e.charCodeAt(0));
            } else if (repeatOperators.includes(ch)) fail(badRepeat);
            else if (ch === '^' || ch === '$') {
                anchor = true;
                atom = ch === '^' ? '^' : endOfString;
            } else atom = ch === '.' ? '[^\\x00]' : byte(ch.charCodeAt(0));
            while (i < src.length && repeatOperators.includes(src[i])) {
                if (anchor) fail(badRepeat);
                let op = src[i++];
                if (op === '{') {
                    const end = src.indexOf('}', i);
                    if (end < 0) fail('Unmatched \\{');
                    const m = /^(\d*)(?:,(\d*))?$/.exec(src.slice(i, end));
                    const badInterval = 'Invalid content of \\{\\}';
                    if (!m || (!m[1] && m[2] === undefined)) fail(badInterval);
                    const lo = Number(m[1]);
                    const hi = m[2] === undefined ? lo : m[2] ? Number(m[2]) : Infinity;
                    // The C parser treats all oversized bounds as equal.
                    if (hi <= 32767 && hi < lo) fail(badInterval);
                    if (lo > 32767 || (m[2] && hi > 32767)) fail('Regular expression too big');
                    op = `{${lo}${lo === hi ? '' : ',' + (hi === Infinity ? '' : hi)}}`;
                    i = end + 1;
                }
                // GNU ERE repetition operators compose, rather than denoting
                // ECMAScript lazy matching or an invalid repeated quantifier.
                atom = `(?:${atom})${op}`;
            }
            source += atom;
        }
        closed |= alternatives;
        if (nested) fail('Unmatched ( or \\(');
        return source;
    };
    let source;
    try {
        source = expression(false);
    } catch (error) {
        if (!(error instanceof EREError)) throw error;
        return { error: error.message };
    }
    if (refs.size) {
        // JS matches a backreference to a nonparticipating group as empty.
        // Mark participation by capturing the C string's terminator inside
        // the referenced group. The lookahead at the reference checks it.
        source = source.replace(/\(\?<g(\d+)>/g, (s, n) => refs.has(+n)
            ? s + `(?=[^\\x00]*(?<p${n}>\\x00))` : s);
        source = '^[^\\x00]*?(?:' + source + ')';
    }
    const re = new RegExp(source);
    const terminator = refs.size ? '\0' : '';
    return { regex: { test: (s) => re.test(cstring(s) + terminator) } };
}
