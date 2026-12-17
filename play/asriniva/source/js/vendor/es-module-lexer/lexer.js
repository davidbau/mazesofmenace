// Adapted from es-module-lexer 1.7.0 for the in-memory extension loader.
// Return import spans and only the export information needed by compileTree.
let source, pos, end,
  openTokenDepth,
  lastTokenPos,
  openTokenPosStack,
  openClassPosStack,
  curDynamicImport,
  templateStackDepth,
  lastSlashWasDivision,
  nextBraceIsClass,
  templateDepth,
  templateStack,
  imports,
  exports,
  name;

function addImport (ss, s, e, d) {
  const impt = { ss, se: d === -2 ? e : d === -1 ? e + 1 : 0, s, e, d, a: -1, n: undefined };
  imports.push(impt);
  return impt;
}

// Offsets delimit a scanned literal, excluding its quotes. Decode without
// evaluating module code. Legacy octal escapes are invalid in modules.
function requestName (start, end) {
  return source.slice(start, end).replace(/\\(x[\da-fA-F]{2}|u(?:[\da-fA-F]{4}|\{[\da-fA-F]+\})|\r\n|[\s\S])/g, (raw, esc, at, text) => {
    if (/^[\r\n\u2028\u2029]/.test(esc)) return '';
    if (esc === '0' && !/\d/.test(text[at + 2])) return '\0';
    if (/^[0-9xu]$/.test(esc)) syntaxError();
    if (esc.length > 1 && /^[xu]/.test(esc))
      return String.fromCodePoint(parseInt(esc[1] === '{' ? esc.slice(2,-1) : esc.slice(1), 16));
    return ({n:'\n', r:'\r', t:'\t', b:'\b', v:'\v', f:'\f'})[esc] ?? esc;
  });
}

// Note: parsing is based on the _assumption_ that the source is already valid
export function parse (_source, _name) {
  openTokenDepth = 0;
  curDynamicImport = null;
  templateDepth = -1;
  lastTokenPos = -1;
  lastSlashWasDivision = false;
  templateStack = Array(1024);
  templateStackDepth = 0;
  openTokenPosStack = Array(1024);
  openClassPosStack = Array(1024);
  nextBraceIsClass = false;
  name = _name || '@';

  imports = [];
  exports = [];

  source = _source;
  pos = -1;
  end = source.length - 1;
  let ch = 0;

  while (pos++ < end) {
    ch = source.charCodeAt(pos);

    if (ch === 32 || ch < 14 && ch > 8)
      continue;

    switch (ch) {
      case 101/*e*/:
        if (openTokenDepth === 0 && keywordStart(pos) && source.startsWith('xport', pos + 1))
          tryParseExportStatement();
        break;
      case 105/*i*/:
        if (keywordStart(pos) && source.startsWith('mport', pos + 1))
          tryParseImportStatement();
        break;
      case 99/*c*/:
        if (keywordStart(pos) && source.startsWith('lass', pos + 1) && isBrOrWs(source.charCodeAt(pos + 5)))
          nextBraceIsClass = true;
        break;
      case 40/*(*/:
        openTokenPosStack[openTokenDepth++] = lastTokenPos;
        break;
      case 41/*)*/:
        if (openTokenDepth === 0)
          syntaxError();
        openTokenDepth--;
        if (curDynamicImport && curDynamicImport.d === openTokenPosStack[openTokenDepth]) {
          if (curDynamicImport.e === 0)
            curDynamicImport.e = pos;
          curDynamicImport.se = pos;
          curDynamicImport = null;
        }
        break;
      case 123/*{*/:
        // An object method named import can have parameters but cannot
        // have a literal request. A real import may precede a new block.
        const last = imports.at(-1);
        if (last?.d >= 0 && last.se === lastTokenPos && last.n === undefined)
          imports.pop();
        openClassPosStack[openTokenDepth] = nextBraceIsClass;
        nextBraceIsClass = false;
        openTokenPosStack[openTokenDepth++] = lastTokenPos;
        break;
      case 125/*}*/:
        if (openTokenDepth === 0)
          syntaxError();
        if (openTokenDepth-- === templateDepth) {
          templateDepth = templateStack[--templateStackDepth];
          templateString();
        }
        else {
          if (templateDepth !== -1 && openTokenDepth < templateDepth)
            syntaxError();
        }
        break;
      case 39/*'*/:
      case 34/*"*/:
        stringLiteral(ch);
        break;
      case 47/*/*/: {
        const next_ch = source.charCodeAt(pos + 1);
        if (next_ch === 47/*/*/) {
          lineComment();
          // dont update lastToken
          continue;
        }
        else if (next_ch === 42/***/) {
          blockComment(true);
          // dont update lastToken
          continue;
        }
        else {
          // Division / regex ambiguity handling based on checking backtrack analysis of:
          // - what token came previously (lastToken)
          // - if a closing brace or paren, what token came before the corresponding
          //   opening brace or paren (lastOpenTokenIndex)
          const lastToken = source.charCodeAt(lastTokenPos);
          const lastExport = exports[exports.length - 1];
          if (isExpressionPunctuator(lastToken) &&
              !(lastToken === 46/*.*/ && (source.charCodeAt(lastTokenPos - 1) >= 48/*0*/ && source.charCodeAt(lastTokenPos - 1) <= 57/*9*/)) &&
              !(lastToken === 43/*+*/ && source.charCodeAt(lastTokenPos - 1) === 43/*+*/) && !(lastToken === 45/*-*/ && source.charCodeAt(lastTokenPos - 1) === 45/*-*/) ||
              lastToken === 41/*)*/ && isParenKeyword(openTokenPosStack[openTokenDepth]) ||
              lastToken === 125/*}*/ && (isExpressionTerminator(openTokenPosStack[openTokenDepth]) || openClassPosStack[openTokenDepth]) ||
              lastToken === 47/*/*/ && lastSlashWasDivision ||
              isExpressionKeyword(lastTokenPos) ||
              !lastToken) {
            regularExpression();
            lastSlashWasDivision = false;
          }
          else if (lastExport && lastTokenPos >= lastExport.s && lastTokenPos <= lastExport.e) {
            // export default /some-regexp/
            regularExpression();
            lastSlashWasDivision = false;
          }
          else {
            lastSlashWasDivision = true;
          }
        }
        break;
      }
      case 96/*`*/:
        templateString();
        break;
    }
    lastTokenPos = pos;
  }

  if (templateDepth !== -1 || openTokenDepth)
    syntaxError();

  return [imports, exports];
}

function tryParseImportStatement () {
  const startPos = pos;

  pos += 6;

  let ch = commentWhitespace(true);

  switch (ch) {
    // dynamic import
    case 40/*(*/:
      openTokenPosStack[openTokenDepth++] = startPos;
      if (source.charCodeAt(lastTokenPos) === 46/*.*/)
        return;
      pos++;
      ch = commentWhitespace(true);
      const impt = curDynamicImport = addImport(startPos, pos, 0, startPos);
      if (ch === 39 || ch === 34) {
        stringLiteral(ch);
        const close = pos++;
        ch = commentWhitespace(true);
        if (ch === 44 || ch === 41) {
          impt.e = close + 1;
          impt.n = requestName(impt.s + 1, close);
        }
      }
      pos--; // main loop consumes options and the closing parenthesis
      return;
    // import.meta
    case 46/*.*/:
      pos++;
      ch = commentWhitespace(true);
      // import.meta indicated by d === -2
      if (ch === 109/*m*/ && source.startsWith('eta', pos + 1) && source.charCodeAt(lastTokenPos) !== 46/*.*/)
        addImport(startPos, startPos, pos + 4, -2);
      return;

    default:
      // no space after "import" -> not an import keyword
      if (pos === startPos + 6)
        break;
    case 34/*"*/:
    case 39/*'*/:
    case 123/*{*/:
    case 42/***/:
      // import statement only permitted at base-level
      if (openTokenDepth !== 0) {
        pos--;
        return;
      }
      // Skip quoted binding names and comments before the module request.
      let named = false;
      while (pos <= end) {
        ch = commentWhitespace(true);
        if (ch === 39 || ch === 34) {
          if (!named) return readImportString(startPos, ch);
          stringLiteral(ch);
        }
        if (ch === 123) named = true;
        if (ch === 125) named = false;
        pos++;
      }
      syntaxError();
  }
}

function tryParseExportStatement () {
  const start = pos;
  pos += 6;
  if (!isBrOrWs(source.charCodeAt(pos)) && !isPunctuator(source.charCodeAt(pos)))
    return;
  const ch = commentWhitespace(true);
  // Only plain const and function declarations can use cached factories.
  // Other forms use native ESM, including re-exports and live bindings.
  const match = /^(?:(?:async\s+)?function|const)\s+([A-Za-z_]\w*)(?=\s|[=(/])/.exec(source.slice(pos));
  if (match) {
    const e = pos + match[0].length;
    exports.push({s:e-match[1].length, e, n:match[1]});
    pos = e - 1;
    return;
  }
  const item = {s:pos, e:pos, n:''};
  exports.push(item);
  if (source.startsWith('default', pos)) {
    item.e = pos + 7;
    pos = item.e - 1;
    return;
  }
  if (ch === 123 || ch === 42) {
    if (ch === 123) {
      do {
        pos++;
        const token = commentWhitespace(true);
        if (token === 39 || token === 34) stringLiteral(token);
        else if (token === 125) break;
        if (pos > end) syntaxError();
      } while (true);
    }
    pos++;
    let next = commentWhitespace(true);
    if (ch === 42 && source.startsWith('as', pos)) {
      pos += 2;
      next = commentWhitespace(true);
      if (next === 39 || next === 34) {
        stringLiteral(next);
        pos++;
      } else readToWsOrPunctuator(next);
      commentWhitespace(true);
    }
    if (source.startsWith('from', pos)) {
      pos += 4;
      return readImportString(start, commentWhitespace(true));
    }
  }
  pos--;
}

function readImportString (ss, ch) {
  if (ch !== 39 && ch !== 34) syntaxError();
  const start = pos + 1;
  stringLiteral(ch);
  const impt = addImport(ss, start, pos, -1);
  impt.n = requestName(start, pos);
  // Attributes stay in the source for the native module parser.
  pos++;
  commentWhitespace(true);
  if (source.startsWith('with', pos) || source.startsWith('assert', pos))
    impt.a = pos;
  pos = impt.e;
}

function commentWhitespace (br) {
  let ch;
  do {
    ch = source.charCodeAt(pos);
    if (ch === 47/*/*/) {
      const next_ch = source.charCodeAt(pos + 1);
      if (next_ch === 47/*/*/)
        lineComment();
      else if (next_ch === 42/***/)
        blockComment(br);
      else
        return ch;
    }
    else if (br ? !isBrOrWs(ch): !isWsNotBr(ch)) {
      return ch;
    }
  } while (pos++ < end);
  return ch;
}

function templateString () {
  while (pos++ < end) {
    const ch = source.charCodeAt(pos);
    if (ch === 36/*$*/ && source.charCodeAt(pos + 1) === 123/*{*/) {
      pos++;
      templateStack[templateStackDepth++] = templateDepth;
      templateDepth = ++openTokenDepth;
      return;
    }
    if (ch === 96/*`*/)
      return;
    if (ch === 92/*\*/)
      pos++;
  }
  syntaxError();
}

function blockComment (br) {
  pos++;
  while (pos++ < end) {
    const ch = source.charCodeAt(pos);
    if (!br && isBr(ch))
      return;
    if (ch === 42/***/ && source.charCodeAt(pos + 1) === 47/*/*/) {
      pos++;
      return;
    }
  }
}

function lineComment () {
  while (pos++ < end) {
    const ch = source.charCodeAt(pos);
    if (ch === 10/*\n*/ || ch === 13/*\r*/)
      return;
  }
}

function stringLiteral (quote) {
  while (pos++ < end) {
    let ch = source.charCodeAt(pos);
    if (ch === quote)
      return;
    if (ch === 92/*\*/) {
      ch = source.charCodeAt(++pos);
      if (ch === 13/*\r*/ && source.charCodeAt(pos + 1) === 10/*\n*/)
        pos++;
    }
    else if (isBr(ch))
      break;
  }
  syntaxError();
}

function regexCharacterClass () {
  while (pos++ < end) {
    let ch = source.charCodeAt(pos);
    if (ch === 93/*]*/)
      return ch;
    if (ch === 92/*\*/)
      pos++;
    else if (ch === 10/*\n*/ || ch === 13/*\r*/)
      break;
  }
  syntaxError();
}

function regularExpression () {
  while (pos++ < end) {
    let ch = source.charCodeAt(pos);
    if (ch === 47/*/*/)
      return;
    if (ch === 91/*[*/)
      ch = regexCharacterClass();
    else if (ch === 92/*\*/)
      pos++;
    else if (ch === 10/*\n*/ || ch === 13/*\r*/)
      break;
  }
  syntaxError();
}

function readToWsOrPunctuator (ch) {
  do {
    if (isBrOrWs(ch) || isPunctuator(ch))
      return ch;
  } while (ch = source.charCodeAt(++pos));
  return ch;
}

// Note: non-asii BR and whitespace checks omitted for perf / footprint
// if there is a significant user need this can be reconsidered
function isBr (c) {
  return c === 13/*\r*/ || c === 10/*\n*/;
}

function isWsNotBr (c) {
  return c === 9 || c === 11 || c === 12 || c === 32 || c === 160;
}

function isBrOrWs (c) {
  return c > 8 && c < 14 || c === 32 || c === 160;
}

function isBrOrWsOrPunctuatorNotDot (c) {
  return c > 8 && c < 14 || c === 32 || c === 160 || isPunctuator(c) && c !== 46/*.*/;
}

function keywordStart (pos) {
  return pos === 0 || isBrOrWsOrPunctuatorNotDot(source.charCodeAt(pos - 1));
}

const expressionKeywords = ['case','debugger','delete','do','else','in','instanceof',
  'new','return','throw','typeof','void','yield','await'];

function isExpressionKeyword (pos) {
  return expressionKeywords.some(word => source.endsWith(word, pos + 1) && keywordStart(pos + 1 - word.length));
}

function isParenKeyword (pos) {
  return ['while','for','if'].some(word => source.endsWith(word, pos + 1) && keywordStart(pos + 1 - word.length));
}

function isPunctuator (ch) {
  // 23 possible punctuator endings: !%&()*+,-./:;<=>?[]^{}|~
  return ch === 33/*!*/ || ch === 37/*%*/ || ch === 38/*&*/ ||
    ch > 39 && ch < 48 || ch > 57 && ch < 64 ||
    ch === 91/*[*/ || ch === 93/*]*/ || ch === 94/*^*/ ||
    ch > 122 && ch < 127;
}

function isExpressionPunctuator (ch) {
  // 20 possible expression endings: !%&(*+,-.:;<=>?[^{|~
  return ch === 33/*!*/ || ch === 37/*%*/ || ch === 38/*&*/ ||
    ch > 39 && ch < 47 && ch !== 41 || ch > 57 && ch < 64 ||
    ch === 91/*[*/ || ch === 94/*^*/ || ch > 122 && ch < 127 && ch !== 125/*}*/;
}

function isExpressionTerminator (pos) {
  return ['=>',';',')','finally','catch','else'].some(word => source.endsWith(word, pos + 1));
}

function syntaxError () {
  throw Object.assign(new Error(`Parse error ${name}:${source.slice(0, pos).split('\n').length}:${pos - source.lastIndexOf('\n', pos - 1)}`), { idx: pos });
}
