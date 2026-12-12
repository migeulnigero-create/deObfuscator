/**
 * Luau Studio — Tam Luau / Roblox Sözcük Çözümleyici (Lexer)
 *
 * Desteklenen sözdizimi:
 *  - Standart Lua 5.1 + Roblox Luau eklentileri
 *  - Uzun yorumlar (--[=[ ... ]=]) ve Luau direktifleri (--!strict, --!native, --!optimize)
 *  - Uzun dizeler ([=[ ... ]=]), tek/çift tırnaklı dizeler (\xHH, \ddd, \u{...}, \z)
 *  - Luau enterpolasyonlu dizeler (`merhaba {isim} {1 + 2}`) — iç içe süslü parantez destekli
 *  - Sayılar: ondalık, bilimsel, hex (0x...), ikili (0b...), alt çizgi ayırıcıları (1_000_000)
 *  - Bileşik atamalar (+=, -=, *=, /=, //=, %=, ^=, ..=), tamsayı bölme (//), tip operatörleri (::, ->, ?, |, &)
 *  - Luau öznitelikleri (@native, @checked, @deprecated)
 *  - Kayıpsız (lossless) token akışı: boşluk ve satır sonları ayrı trivia token'ları olarak saklanır
 */
(function (root) {
  'use strict';

  const KEYWORDS = new Set([
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false',
    'for', 'function', 'if', 'in', 'local', 'nil', 'not',
    'or', 'repeat', 'return', 'then', 'true', 'until', 'while'
  ]);

  const CONTEXTUAL_KEYWORDS = new Set([
    'continue', 'type', 'export', 'typeof'
  ]);

  const THREE_CHAR_OPS = new Set(['...', '..=', '//=']);
  const TWO_CHAR_OPS = new Set([
    '==', '~=', '<=', '>=', '..', '::', '->',
    '+=', '-=', '*=', '/=', '%=', '^=', '//'
  ]);
  const SINGLE_CHAR_PUNCT = new Set([
    '+', '-', '*', '/', '%', '^', '#', '<', '>', '=',
    '(', ')', '{', '}', '[', ']', ';', ':', ',', '.', '?', '|', '&'
  ]);

  function isAlpha(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
  }

  function isDigit(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return c >= 48 && c <= 57;
  }

  function isHexDigit(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
  }

  function isBinDigit(ch) {
    return ch === '0' || ch === '1';
  }

  function isIdentPart(ch) {
    return isAlpha(ch) || isDigit(ch);
  }

  /**
   * Verilen Luau kaynak kodunu kayıpsız token dizisine dönüştürür.
   * @param {string} source
   * @returns {{ tokens: Array, errors: Array }}
   */
  function tokenize(source) {
    const src = String(source || '');
    const len = src.length;
    const tokens = [];
    const errors = [];

    let i = 0;
    let line = 1;
    let col = 1;

    function advance(n) {
      for (let k = 0; k < n; k++) {
        if (src[i] === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
    }

    function matchLongBracket(pos) {
      if (src[pos] !== '[') return -1;
      let j = pos + 1;
      while (j < len && src[j] === '=') j++;
      if (j < len && src[j] === '[') {
        return j - pos - 1; // '=' sayısı
      }
      return -1;
    }

    function readLongBracket(eqCount) {
      const start = i;
      const startLine = line;
      const startCol = col;
      advance(eqCount + 2); // '[' + '='*eqCount + '['
      const closeSeq = ']' + '='.repeat(eqCount) + ']';
      const closeIdx = src.indexOf(closeSeq, i);
      if (closeIdx === -1) {
        advance(len - i);
        errors.push({
          line: startLine,
          col: startCol,
          message: 'Kapatılmamış uzun parantez bloğu ([' + '='.repeat(eqCount) + '[)'
        });
        return src.slice(start);
      }
      advance(closeIdx - i + closeSeq.length);
      return src.slice(start, i);
    }

    function readQuotedString(quote) {
      const start = i;
      const startLine = line;
      const startCol = col;
      advance(1);
      let closed = false;
      while (i < len) {
        const ch = src[i];
        if (ch === '\\') {
          advance(1);
          if (i < len) {
            if (src[i] === '\r' && src[i + 1] === '\n') {
              advance(2);
            } else {
              advance(1);
            }
          }
          continue;
        }
        if (ch === quote) {
          advance(1);
          closed = true;
          break;
        }
        if (ch === '\n' || ch === '\r') {
          errors.push({
            line: startLine,
            col: startCol,
            message: 'Kapatılmamış dize sabiti (' + quote + ')'
          });
          break;
        }
        advance(1);
      }
      if (!closed && i >= len) {
        errors.push({
          line: startLine,
          col: startCol,
          message: 'Dosya sonunda kapatılmamış dize sabiti (' + quote + ')'
        });
      }
      return src.slice(start, i);
    }

    /**
     * Luau backtick (`... {expr} ...`) enterpolasyonlu dizelerini güvenli okur.
     * İç içe `{}` ve string'leri doğru izler, böylece kod hiçbir zaman bozulmaz.
     */
    function readInterpolatedString() {
      const start = i;
      const startLine = line;
      const startCol = col;
      advance(1); // opening `
      let closed = false;

      while (i < len) {
        const ch = src[i];
        if (ch === '\\') {
          advance(1);
          if (i < len) {
            if (src[i] === '\r' && src[i + 1] === '\n') advance(2);
            else advance(1);
          }
          continue;
        }
        if (ch === '`') {
          advance(1);
          closed = true;
          break;
        }
        if (ch === '{') {
          // Enterpolasyon ifadesi içine gir
          let braceDepth = 1;
          advance(1);
          while (i < len && braceDepth > 0) {
            const c = src[i];
            if (c === '{') {
              braceDepth++;
              advance(1);
            } else if (c === '}') {
              braceDepth--;
              advance(1);
            } else if (c === '"' || c === "'") {
              readQuotedString(c);
            } else if (c === '`') {
              readInterpolatedString();
            } else if (c === '[' && matchLongBracket(i) >= 0) {
              readLongBracket(matchLongBracket(i));
            } else if (c === '-' && src[i + 1] === '-') {
              advance(2);
              const eq = matchLongBracket(i);
              if (eq >= 0) {
                readLongBracket(eq);
              } else {
                while (i < len && src[i] !== '\n') advance(1);
              }
            } else {
              advance(1);
            }
          }
          continue;
        }
        advance(1);
      }

      if (!closed) {
        errors.push({
          line: startLine,
          col: startCol,
          message: 'Kapatılmamış enterpolasyonlu dize (`)'
        });
      }
      return src.slice(start, i);
    }

    while (i < len) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      const ch = src[i];

      // 1. Satır sonu (newline)
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && src[i + 1] === '\n') {
          advance(2);
        } else {
          advance(1);
        }
        tokens.push({
          type: 'newline',
          value: src.slice(startIdx, i),
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 2. Yatay boşluk (whitespace)
      if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
        while (
          i < len &&
          (src[i] === ' ' || src[i] === '\t' || src[i] === '\f' || src[i] === '\v')
        ) {
          advance(1);
        }
        tokens.push({
          type: 'whitespace',
          value: src.slice(startIdx, i),
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 3. Yorumlar (-- ve --[=[...]=])
      if (ch === '-' && src[i + 1] === '-') {
        advance(2);
        const eq = matchLongBracket(i);
        if (eq >= 0) {
          readLongBracket(eq);
          tokens.push({
            type: 'comment',
            subtype: 'block',
            value: src.slice(startIdx, i),
            line: startLine,
            col: startCol
          });
        } else {
          while (i < len && src[i] !== '\n' && src[i] !== '\r') {
            advance(1);
          }
          const val = src.slice(startIdx, i);
          const isDirective = /^--!(strict|nonstrict|nocheck|native|optimize)\b/.test(val);
          tokens.push({
            type: 'comment',
            subtype: isDirective ? 'directive' : 'line',
            value: val,
            line: startLine,
            col: startCol
          });
        }
        continue;
      }

      // 4. Uzun dizeler ([=[ ... ]=])
      if (ch === '[') {
        const eq = matchLongBracket(i);
        if (eq >= 0) {
          const val = readLongBracket(eq);
          tokens.push({
            type: 'string',
            subtype: 'long',
            value: val,
            line: startLine,
            col: startCol
          });
          continue;
        }
      }

      // 5. Tek veya çift tırnaklı dizeler
      if (ch === '"' || ch === "'") {
        const val = readQuotedString(ch);
        tokens.push({
          type: 'string',
          subtype: ch === '"' ? 'double' : 'single',
          value: val,
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 6. Luau enterpolasyonlu dizeler (`...`)
      if (ch === '`') {
        const val = readInterpolatedString();
        tokens.push({
          type: 'string',
          subtype: 'interpolated',
          value: val,
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 7. Sayılar (hex, binary, decimal, float, exponent, underscores)
      if (isDigit(ch) || (ch === '.' && isDigit(src[i + 1]))) {
        if (ch === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
          advance(2);
          while (i < len && (isHexDigit(src[i]) || src[i] === '_')) advance(1);
          if (src[i] === '.') {
            advance(1);
            while (i < len && (isHexDigit(src[i]) || src[i] === '_')) advance(1);
          }
          if (src[i] === 'p' || src[i] === 'P') {
            advance(1);
            if (src[i] === '+' || src[i] === '-') advance(1);
            while (i < len && (isDigit(src[i]) || src[i] === '_')) advance(1);
          }
          tokens.push({
            type: 'number',
            subtype: 'hex',
            value: src.slice(startIdx, i),
            line: startLine,
            col: startCol
          });
          continue;
        }
        if (ch === '0' && (src[i + 1] === 'b' || src[i + 1] === 'B')) {
          advance(2);
          while (i < len && (isBinDigit(src[i]) || src[i] === '_')) advance(1);
          tokens.push({
            type: 'number',
            subtype: 'binary',
            value: src.slice(startIdx, i),
            line: startLine,
            col: startCol
          });
          continue;
        }
        while (i < len && (isDigit(src[i]) || src[i] === '_')) advance(1);
        if (src[i] === '.' && src[i + 1] !== '.') {
          advance(1);
          while (i < len && (isDigit(src[i]) || src[i] === '_')) advance(1);
        }
        if (src[i] === 'e' || src[i] === 'E') {
          const next = src[i + 1];
          if (isDigit(next) || ((next === '+' || next === '-') && isDigit(src[i + 2]))) {
            advance(1);
            if (src[i] === '+' || src[i] === '-') advance(1);
            while (i < len && (isDigit(src[i]) || src[i] === '_')) advance(1);
          }
        }
        tokens.push({
          type: 'number',
          subtype: 'decimal',
          value: src.slice(startIdx, i),
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 8. Luau öznitelikleri (@native, @checked, @[...])
      if (ch === '@') {
        advance(1);
        if (src[i] === '[') {
          let depth = 1;
          advance(1);
          while (i < len && depth > 0) {
            if (src[i] === '[') depth++;
            else if (src[i] === ']') depth--;
            advance(1);
          }
        } else {
          while (i < len && isIdentPart(src[i])) advance(1);
        }
        tokens.push({
          type: 'attribute',
          value: src.slice(startIdx, i),
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 9. Tanımlayıcılar ve Anahtar Kelimeler
      if (isAlpha(ch)) {
        while (i < len && isIdentPart(src[i])) advance(1);
        const val = src.slice(startIdx, i);
        if (KEYWORDS.has(val)) {
          tokens.push({
            type: 'keyword',
            value: val,
            line: startLine,
            col: startCol
          });
        } else {
          tokens.push({
            type: 'identifier',
            contextual: CONTEXTUAL_KEYWORDS.has(val),
            value: val,
            line: startLine,
            col: startCol
          });
        }
        continue;
      }

      // 10. Üç karakterli operatörler
      const three = src.slice(i, i + 3);
      if (THREE_CHAR_OPS.has(three)) {
        advance(3);
        tokens.push({
          type: 'operator',
          value: three,
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 11. İki karakterli operatörler
      const two = src.slice(i, i + 2);
      if (TWO_CHAR_OPS.has(two)) {
        advance(2);
        tokens.push({
          type: 'operator',
          value: two,
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 12. Tek karakterli operatör / noktalama
      if (SINGLE_CHAR_PUNCT.has(ch)) {
        advance(1);
        tokens.push({
          type: 'operator',
          value: ch,
          line: startLine,
          col: startCol
        });
        continue;
      }

      // 13. Bilinmeyen karakter — kayıpsız koru
      advance(1);
      tokens.push({
        type: 'unknown',
        value: ch,
        line: startLine,
        col: startCol
      });
    }

    return { tokens, errors };
  }

  /**
   * Token dizisini yeniden kaynak koda birleştirir.
   */
  function detokenize(tokens) {
    let out = '';
    for (let i = 0; i < tokens.length; i++) {
      out += tokens[i].value;
    }
    return out;
  }

  function isTrivia(tok) {
    return tok && (tok.type === 'whitespace' || tok.type === 'newline' || tok.type === 'comment');
  }

  function isSignificant(tok) {
    return tok && tok.type !== 'whitespace' && tok.type !== 'newline' && tok.type !== 'comment';
  }

  const api = {
    KEYWORDS,
    CONTEXTUAL_KEYWORDS,
    tokenize,
    detokenize,
    isTrivia,
    isSignificant
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.LuauLexer = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
