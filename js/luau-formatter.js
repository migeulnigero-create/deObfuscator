/**
 * Luau Studio — Akıllı Luau Kod Biçimlendirici (Beautifier / Formatter)
 *
 * Özellikler:
 *  - Tek satırlık gizlenmiş/küçültülmüş (minified) Luau dosyalarını tam okunabilir satırlara açar
 *  - Anonim callback fonksiyonlarını (Connect(function(...) ... end)) doğru girintiyle biçimlendirir
 *  - Luau `if cond then a else b` ifadelerini deyim `if ... then ... end` bloklarından doğru ayırır
 *  - Uzun veya iç içe tabloları otomatik çok satırlı düzenli hale getirir; küçük tabloları kompakt tutar
 *  - Tekli (-, #, not) ve ikili operatör boşluklarını doğru ayarlar
 *  - Luau tip açıklamalarını (: number, -> boolean, export type, :: any, @native) bozmadan biçimlendirir
 *  - Yorumları ve Luau direktiflerini (--!strict, --!native) doğru girintiyle korur
 */
(function (root) {
  'use strict';

  const EXPR_IF_PREV = new Set([
    '=', '(', '[', '{', ',', 'return', 'and', 'or', 'not',
    'then', 'else', 'elseif', '+', '-', '*', '/', '//', '%', '^', '..',
    '==', '~=', '<', '<=', '>', '>=',
    '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=', '::', 'until'
  ]);

  const UNARY_PREV = new Set([
    '=', '(', '[', '{', ',', ';', ':', 'return', 'and', 'or', 'not',
    'if', 'elseif', 'then', 'else', 'while', 'until', 'do', 'in',
    '+', '-', '*', '/', '//', '%', '^', '..',
    '==', '~=', '<', '<=', '>', '>=',
    '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..='
  ]);

  const BINARY_SPACED_OPS = new Set([
    '=', '==', '~=', '<', '<=', '>', '>=',
    '+', '-', '*', '/', '//', '%', '..',
    '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=',
    '->', '|', '&'
  ]);

  const EXPR_END_KEYWORDS = new Set([
    'true', 'false', 'nil', 'end', 'break'
  ]);

  /**
   * Bir `{` token'ının çok satırlı (multiline) açılıp açılmayacağına önceden bakar.
   */
  function shouldExpandTable(items, startIdx, maxInlineLen, maxInlineItems) {
    let depth = 0;
    let totalLen = 0;
    let commaCount = 0;
    let hasNestedTable = false;
    let hasFunction = false;
    let hasComment = false;

    for (let i = startIdx; i < items.length; i++) {
      const tok = items[i];
      if (tok.type === 'comment') hasComment = true;
      if (tok.type === 'operator' && tok.value === '{') {
        depth++;
        if (depth > 1) hasNestedTable = true;
      } else if (tok.type === 'operator' && tok.value === '}') {
        depth--;
        if (depth === 0) {
          if (hasComment || hasFunction || hasNestedTable) return true;
          if (commaCount >= maxInlineItems) return true;
          if (totalLen > maxInlineLen) return true;
          return false;
        }
      } else if (depth === 1) {
        if (tok.type === 'operator' && (tok.value === ',' || tok.value === ';')) {
          commaCount++;
        }
        if (tok.type === 'keyword' && tok.value === 'function') {
          hasFunction = true;
        }
      }
      totalLen += tok.value.length + 1;
      if (totalLen > maxInlineLen + 40) return true;
    }
    return false;
  }

  /**
   * Token akışını düzenli Luau kaynak koduna biçimlendirir.
   * @param {Array} tokens
   * @param {Object} options
   * @returns {string}
   */
  function formatTokens(tokens, options) {
    const opts = Object.assign({
      indentType: 'spaces',      // 'spaces' | 'tabs'
      indentSize: 4,             // 2 | 4
      maxTableInlineLength: 64,
      maxTableInlineItems: 4,
      blankLineBetweenFunctions: true
    }, options || {});

    const indentUnit = opts.indentType === 'tabs' ? '\t' : ' '.repeat(opts.indentSize);

    const items = [];
    let sawNewline = false;
    let blankLineCount = 0;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'whitespace') continue;
      if (t.type === 'newline') {
        if (sawNewline) blankLineCount++;
        sawNewline = true;
        continue;
      }
      items.push(Object.assign({}, t, {
        hadNewlineBefore: sawNewline,
        hadBlankLineBefore: blankLineCount > 0
      }));
      sawNewline = false;
      blankLineCount = 0;
    }

    if (items.length === 0) return '';

    const lines = [];
    let currentLine = '';
    let indentLevel = 0;

    // Her blok nesnesi: { kind, baseParenDepth, baseBracketDepth }
    const blockStack = [];
    let activeIfExprCount = 0;
    let parenDepth = 0;
    let bracketDepth = 0;
    let expectingDo = false;

    let lastSig = null;

    function topBlock() {
      return blockStack.length > 0 ? blockStack[blockStack.length - 1] : null;
    }

    function currentBaseParen() {
      const tb = topBlock();
      return tb ? tb.baseParenDepth : 0;
    }

    function currentBaseBracket() {
      const tb = topBlock();
      return tb ? tb.baseBracketDepth : 0;
    }

    function isInsideMultilineTable() {
      const tb = topBlock();
      return tb && tb.kind === 'table-multi';
    }

    function isInsideInlineTable() {
      const tb = topBlock();
      return tb && tb.kind === 'table-inline';
    }

    function getIndent(level) {
      return indentUnit.repeat(Math.max(0, level));
    }

    function flushLine() {
      const trimmed = currentLine.replace(/[ \t]+$/, '');
      if (trimmed.length > 0) {
        lines.push(trimmed);
      }
      currentLine = '';
    }

    function ensureNewLine() {
      if (currentLine.trim().length > 0) {
        flushLine();
      } else {
        currentLine = '';
      }
    }

    function addBlankLineIfNeeded() {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
    }

    function appendText(text) {
      if (currentLine.length === 0) {
        currentLine = getIndent(indentLevel) + text;
      } else {
        currentLine += text;
      }
    }

    function nextSigItem(idx) {
      for (let j = idx + 1; j < items.length; j++) {
        if (items[j].type !== 'comment') return items[j];
      }
      return null;
    }

    function needsSpace(prev, curr, next) {
      if (!prev) return false;
      const pv = prev.value;
      const cv = curr.value;

      if (pv === '.' || cv === '.') return false;
      if (pv === ':' && curr.type === 'identifier') {
        if (next && (next.value === '(' || next.value === '{' || next.type === 'string')) {
          return false;
        }
        if (prev._isMethodColon) return false;
        return true;
      }
      if (cv === ':') return false;

      if (pv === '::' || cv === '::') return true;

      if (pv === '(' || pv === '[') return false;
      if (cv === ')' || cv === ']' || cv === ',' || cv === ';') return false;
      if (cv === '(') {
        if (prev.type === 'keyword' && pv !== 'function') return true;
        if (prev.type === 'operator' && BINARY_SPACED_OPS.has(pv)) return true;
        if (pv === ',') return true;
        return false;
      }
      if (cv === '[') {
        if (prev.type === 'keyword') return true;
        if (prev.type === 'operator' && BINARY_SPACED_OPS.has(pv)) return true;
        if (pv === ',' || pv === '{') return true;
        return false;
      }

      if (pv === '{') return cv !== '}';
      if (cv === '}') return pv !== '{';
      if (cv === '{') return true;

      if (cv === '?') return false;
      if (pv === '?') return cv !== ')' && cv !== ',' && cv !== '}';

      if (pv === '#') return false;
      if (pv === '^' || cv === '^') return true;
      if (pv === '-' && prev._isUnary) return false;

      if (pv === ',' || pv === ';') return true;
      if (BINARY_SPACED_OPS.has(pv) || BINARY_SPACED_OPS.has(cv)) return true;

      return true;
    }

    function shouldBreakBefore(tok, next) {
      if (!lastSig) return false;
      if (currentLine.trim().length === 0) return false;

      const tv = tok.value;
      const pv = lastSig.value;
      const tb = topBlock();

      // Blok kapatıcılar her zaman kendi satırında (inline if-expr hariç)
      if (tok.type === 'keyword') {
        if (tv === 'end' || tv === 'until') return true;
        if ((tv === 'else' || tv === 'elseif') && activeIfExprCount === 0) return true;
      }

      if (tok.type === 'operator' && tv === '}' && isInsideMultilineTable()) {
        return true;
      }

      // Fonksiyon başlığı (parametre listesi veya dönüş tipi) içindeyken satır kırma
      if (tb && (tb.kind === 'function-header' || tb.kind === 'function-rettype')) {
        return false;
      }

      // Mevcut bloğun kendi parantez/köşeli parantez derinliğinin üstündeysek kırma
      if (parenDepth > currentBaseParen() || bracketDepth > currentBaseBracket()) {
        return false;
      }

      if (isInsideMultilineTable() || isInsideInlineTable()) return false;

      if (tok.type === 'attribute') return true;

      // `export type` / `type Foo =`
      if (
        tok.type === 'identifier' &&
        ((tv === 'export' && next && next.value === 'type') ||
          (tv === 'type' && pv !== 'export' && next && next.type === 'identifier'))
      ) {
        if (pv !== '=' && pv !== '(' && pv !== ',' && pv !== ':' && pv !== 'return') {
          return true;
        }
      }

      if (tok.type === 'keyword') {
        if (tv === 'local' || tv === 'for' || tv === 'while' || tv === 'repeat' || tv === 'return' || tv === 'break') {
          return true;
        }
        if (tv === 'if') {
          if (!EXPR_IF_PREV.has(pv)) return true;
        }
        if (tv === 'do') {
          if (!expectingDo) return true;
        }
        if (tv === 'function') {
          if (
            pv !== 'local' && pv !== '=' && pv !== '(' && pv !== ',' &&
            pv !== 'return' && pv !== '{' && pv !== '['
          ) {
            return true;
          }
        }
      }

      if (tok.type === 'identifier' && tv === 'continue') {
        if (
          lastSig.type === 'identifier' || lastSig.type === 'number' || lastSig.type === 'string' ||
          EXPR_END_KEYWORDS.has(pv) || pv === ')' || pv === ']' || pv === '}' || pv === ';'
        ) {
          return true;
        }
      }

      if (pv === ';') return true;

      if (tok.type === 'identifier') {
        if (pv === 'export' && tv === 'type') return false;
        if (pv === 'type' || pv === 'function' || pv === 'local' || pv === 'for' || pv === 'in') return false;
        if (pv === 'and' || pv === 'or' || pv === 'not' || pv === 'then' || pv === 'else' || pv === 'elseif') return false;

        const prevCanEndStmt =
          lastSig.type === 'identifier' ||
          lastSig.type === 'number' ||
          lastSig.type === 'string' ||
          EXPR_END_KEYWORDS.has(pv) ||
          pv === ')' || pv === ']' || pv === '}';

        if (prevCanEndStmt) return true;
      }

      return false;
    }

    for (let i = 0; i < items.length; i++) {
      const tok = items[i];
      const next = nextSigItem(i);

      // YORUMLAR
      if (tok.type === 'comment') {
        if (tok.subtype === 'directive') {
          ensureNewLine();
          currentLine = tok.value;
          flushLine();
          continue;
        }
        if (!tok.hadNewlineBefore && currentLine.trim().length > 0) {
          currentLine += '  ' + tok.value;
          flushLine();
        } else {
          ensureNewLine();
          if (tok.hadBlankLineBefore && lines.length > 0) {
            addBlankLineIfNeeded();
          }
          appendText(tok.value);
          flushLine();
        }
        continue;
      }

      // Tekli eksi ve metod `:` işaretleme
      if (tok.type === 'operator' && tok.value === '-') {
        tok._isUnary = !lastSig || UNARY_PREV.has(lastSig.value);
      }
      if (tok.type === 'operator' && tok.value === ':') {
        if (next && next.type === 'identifier') {
          const afterNext = nextSigItem(i + 1);
          if (afterNext && (afterNext.value === '(' || afterNext.value === '{' || afterNext.type === 'string')) {
            tok._isMethodColon = true;
          }
        }
      }

      // Satır kırma kontrolü
      if (shouldBreakBefore(tok, next)) {
        ensureNewLine();
      }

      // Üst düzey fonksiyonlar veya öznitelikler öncesinde boş satır ekle (@native ile fonksiyon arasına koyma)
      const prevWasAttr = lastSig && lastSig.type === 'attribute';
      if (
        opts.blankLineBetweenFunctions &&
        indentLevel === 0 &&
        currentLine.trim().length === 0 &&
        lines.length > 0 &&
        !prevWasAttr &&
        (
          tok.type === 'attribute' ||
          (tok.type === 'keyword' && tok.value === 'function') ||
          (tok.type === 'keyword' && tok.value === 'local' && next && next.type === 'keyword' && next.value === 'function')
        )
      ) {
        addBlankLineIfNeeded();
      } else if (
        tok.hadBlankLineBefore &&
        currentLine.trim().length === 0 &&
        lines.length > 0 &&
        parenDepth === currentBaseParen() &&
        !prevWasAttr
      ) {
        addBlankLineIfNeeded();
      }

      // --- GIRINTI AZALTMA (Token yazılmadan önce) ---
      if (tok.type === 'keyword') {
        if (tok.value === 'end') {
          const popped = blockStack.pop();
          if (popped && popped.kind !== 'table-inline') {
            indentLevel = Math.max(0, indentLevel - 1);
          }
        } else if (tok.value === 'until') {
          const tb = topBlock();
          if (tb && tb.kind === 'repeat') {
            blockStack.pop();
            indentLevel = Math.max(0, indentLevel - 1);
          }
        } else if ((tok.value === 'else' || tok.value === 'elseif') && activeIfExprCount === 0) {
          indentLevel = Math.max(0, indentLevel - 1);
        }
      } else if (tok.type === 'operator' && tok.value === '}') {
        const popped = blockStack.pop();
        if (popped && popped.kind === 'table-multi') {
          indentLevel = Math.max(0, indentLevel - 1);
        }
      }

      // --- TOKEN YAZMA ---
      if (currentLine.trim().length > 0) {
        if (needsSpace(lastSig, tok, next)) {
          currentLine += ' ';
        }
      }
      appendText(tok.value);

      // --- DURUM VE GIRINTI GÜNCELLEME (Token yazıldıktan sonra) ---
      if (tok.type === 'operator') {
        if (tok.value === '(') parenDepth++;
        else if (tok.value === ')') parenDepth = Math.max(0, parenDepth - 1);
        else if (tok.value === '[') bracketDepth++;
        else if (tok.value === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        else if (tok.value === '{') {
          const expand = shouldExpandTable(items, i, opts.maxTableInlineLength, opts.maxTableInlineItems);
          if (expand) {
            blockStack.push({ kind: 'table-multi', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
            indentLevel++;
            flushLine();
          } else {
            blockStack.push({ kind: 'table-inline', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
          }
        } else if (
          (tok.value === ',' || tok.value === ';') &&
          isInsideMultilineTable() &&
          parenDepth === currentBaseParen() &&
          bracketDepth === currentBaseBracket()
        ) {
          if (!next || next.type !== 'comment') {
            flushLine();
          }
        }
      } else if (tok.type === 'attribute') {
        flushLine();
      } else if (tok.type === 'keyword') {
        if (tok.value === 'if') {
          const isExprIf = lastSig && EXPR_IF_PREV.has(lastSig.value);
          if (isExprIf) {
            activeIfExprCount++;
          } else {
            blockStack.push({ kind: 'if-stmt', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
          }
        } else if (tok.value === 'then') {
          if (activeIfExprCount === 0) {
            indentLevel++;
            flushLine();
          }
        } else if (tok.value === 'else') {
          if (activeIfExprCount > 0) {
            activeIfExprCount--;
          } else {
            indentLevel++;
            flushLine();
          }
        } else if (tok.value === 'for' || tok.value === 'while') {
          expectingDo = true;
        } else if (tok.value === 'do') {
          expectingDo = false;
          blockStack.push({ kind: 'do', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
          indentLevel++;
          flushLine();
        } else if (tok.value === 'repeat') {
          blockStack.push({ kind: 'repeat', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
          indentLevel++;
          flushLine();
        } else if (tok.value === 'function') {
          blockStack.push({ kind: 'function-header', baseParenDepth: parenDepth, baseBracketDepth: bracketDepth });
        } else if (tok.value === 'end') {
          if (
            !next ||
            (next.value !== ')' && next.value !== ',' && next.value !== '}' && next.value !== ';' && next.value !== '.')
          ) {
            flushLine();
          }
        }
      }

      // Fonksiyon parametre listesi `)` (ve varsa Luau dönüş tipi) bitince gövdeye geç
      const tb = topBlock();
      if (
        tb &&
        tb.kind === 'function-header' &&
        tok.type === 'operator' &&
        tok.value === ')' &&
        parenDepth === tb.baseParenDepth
      ) {
        if (next && next.value === ':') {
          tb.kind = 'function-rettype';
        } else {
          tb.kind = 'function-body';
          indentLevel++;
          if (!next || next.value !== 'end') {
            flushLine();
          }
        }
      } else if (
        tb &&
        tb.kind === 'function-rettype' &&
        parenDepth === tb.baseParenDepth &&
        bracketDepth === tb.baseBracketDepth
      ) {
        const nextIsTypeCont =
          next &&
          (
            next.value === '?' || next.value === '|' || next.value === '&' ||
            next.value === '->' || next.value === '.' || next.value === '<' ||
            next.value === '>' || next.value === ',' || next.value === '(' ||
            next.value === ')' || next.value === '{' || next.value === '}' ||
            next.value === ':'
          );
        if (tok.value !== ':' && !nextIsTypeCont) {
          tb.kind = 'function-body';
          indentLevel++;
          if (!next || next.value !== 'end') {
            flushLine();
          }
        }
      }

      lastSig = tok;
    }

    flushLine();

    const cleaned = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] === '' && cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
        continue;
      }
      cleaned.push(lines[i]);
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
      cleaned.pop();
    }

    return cleaned.join('\n') + (cleaned.length > 0 ? '\n' : '');
  }

  const api = {
    formatTokens
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.LuauFormatter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
