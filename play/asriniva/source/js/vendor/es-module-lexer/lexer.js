/*
MIT License
-----------

Copyright (C) 2018-2022 Guy Bedford

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
// Adapted from es-module-lexer 1.7.0 for the in-memory extension loader.
// Native ESM validates syntax. We need request spans and a conservative
// list of plain declarations for the optional repeated-load factories.
export function parse(source, name = '@') {
  const imports = [], exports = [], stack = [];
  let pos = 0, previous = '', afterBlock = true, classPending = false;
  function syntaxError() {
    const line = source.slice(0,pos).split('\n').length;
    throw Object.assign(new Error(`Parse error ${name}:${line}:${pos-source.lastIndexOf('\n',pos-1)}`), {idx:pos});
  }
  function take(pattern) {
    pattern.lastIndex = pos;
    const match = pattern.exec(source);
    if (match) pos = pattern.lastIndex;
    return match?.[0];
  }
  // Sticky patterns consume source only at the current offset.
  const space = /(?:\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)*/y;
  const lexeme = /'(?:[^'\\\r\n]|\\(?:\r\n|[\s\S]))*'|"(?:[^"\\\r\n]|\\(?:\r\n|[\s\S]))*"|[$\w\p{ID_Continue}]+|\+\+|--|=>|\.\.\.|[^'"]/uy;
  function skip() {
    space.lastIndex = pos;
    space.test(source);
    pos = space.lastIndex;
    return pos;
  }
  function token() {
    skip();
    if (pos === source.length) return '';
    return take(lexeme) ?? syntaxError();
  }
  function template() {
    const text = take(/(?:[^\\`$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{)/y) ?? syntaxError();
    if (text.endsWith('{')) stack.push('template');
    return text.at(-1);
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

  // Consume static requests, including re-exports. For an expression,
  // inspect the first argument and leave the argument list to the main loop.
  function declaration(ss, keyword) {
    const start = skip();
    let word = token();
    if (keyword === 'export') {
      if (word !== '{' && word !== '*') {
        pos = start;
        const match = take(/(?:(?:async\s+)?function|const)\s+[A-Za-z_]\w*(?=\s|[=(/])/y);
        const n = match?.match(/\w+$/)[0] ?? '';
        exports.push({s:pos-n.length, e:pos, n});
        return n || keyword;
      }
      exports.push({s:start,e:start,n:''});
    } else {
      if (word === '.') {
        imports.push({ss,d:-2});
        return word;
      }
      if (word === '(') {
        const s = skip(), arg = token(), e = pos;
        const literal = /^['"]/.test(arg) && [',',')'].includes(token());
        const request = {ss,s,e,d:ss,n:literal ? requestName(s+1,e-1) : undefined};
        imports.push(request);
        const method = stack.length && ['{',',',';','}','*','get','set','async','static'].includes(previous);
        stack.push({request,method});
        pos = s;
        return '(';
      }
      if (stack.length) {
        pos = start;
        return keyword;
      }
    }
    // Skip a default binding and share named/namespace handling with exports.
    if (keyword === 'import' && word !== '{' && word !== '*' && !/^['"]/.test(word)) {
      word = token();
      if (word === ',') word = token();
    }
    if (word === '{') {
      do {
        word = token();
        if (!word) syntaxError();
      } while (word !== '}');
      const end = pos;
      word = token();
      if (keyword === 'export' && word !== 'from') {
        pos = end;
        return '}';
      }
    } else if (word === '*') {
      word = token();
      if (word === 'as') {
        token();
        word = token();
      }
    }
    if (word === 'from') word = token();
    if (!/^['"]/.test(word)) syntaxError();
    const se = pos, s = pos-word.length+1, e = se-1;
    skip();
    const a = source.startsWith('with',pos) || source.startsWith('assert',pos) ? pos : -1;
    imports.push({ss,se,s,e,d:-1,a,n:requestName(s,e)});
    return word;
  }

  if (source.startsWith('#!')) take(/.*/y);
  for (let word; (word = token()); previous = word) {
    // Only a slash needs the distinction between a regexp and division.
    if (word === '/' && (afterBlock ||
        /^(?:[!%&(*+,\-/:;<=>?\[^{|~]|=>|\.\.\.|case|debugger|default|delete|do|else|in|instanceof|new|return|throw|typeof|void|yield|await)$/.test(previous))) {
      take(/(?:[^\\[/\r\n]|\\.|\[(?:[^\]\\\r\n]|\\.)*\])*\/\w*/y) ?? syntaxError();
      word = 'regexp';
    }
    afterBlock = false;
    // Property names such as obj.return don't introduce an expression.
    if ((previous === '.' || previous === '#') && /^[$\w]/.test(word)) {
      word = 'property';
    } else if (word === 'import' || (word === 'export' && !stack.length)) {
      word = declaration(pos-word.length, word);
    } else if (word === 'class') {
      classPending = true;
    } else if (word === '(') {
      stack.push({control:['if','for','while','with'].includes(previous)});
    } else if (word === '{') {
      stack.push({block:classPending || [';',')','finally','catch','else'].includes(previous)});
      classPending = false;
    } else if (word === ')' || word === '}') {
      const open = stack.pop() ?? syntaxError();
      if (open === 'template') word = template();
      else {
        afterBlock = open.control || open.block;
        // A method named import may have parameters but no literal request.
        const request = open.request;
        if (open.method && request.n === undefined && source[skip()] === '{')
          imports.splice(imports.indexOf(request),1);
      }
    } else if (word === '`') {
      word = template();
    }
  }
  if (stack.length) syntaxError();
  return [imports,exports];
}
