/**
 * Luau Studio — Güvenli, Anlamsal Koruyucu Okunabilirlik Pass'leri
 *
 * Temel ilke: KODUN ÇALIŞMASINI ASLA BOZMA!
 * Her pass, yalnızca %100 sözdizimsel ve anlamsal olarak eşdeğer olduğu kanıtlanabilen
 * dönüşümleri uygular ve her değişikliği istatistiklere kaydeder.
 */
(function (root) {
  'use strict';

  const Lexer = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./luau-lexer.js')
    : root.LuauLexer;

  const RESERVED = Lexer.KEYWORDS;
  const VALID_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  function prevSigIdx(tokens, idx) {
    for (let j = idx - 1; j >= 0; j--) {
      if (Lexer.isSignificant(tokens[j])) return j;
    }
    return -1;
  }

  function nextSigIdx(tokens, idx) {
    for (let j = idx + 1; j < tokens.length; j++) {
      if (Lexer.isSignificant(tokens[j])) return j;
    }
    return -1;
  }

  function parseLuauNumber(raw) {
    const clean = raw.replace(/_/g, '');
    if (/^0[xX][0-9a-fA-F]+$/.test(clean)) {
      const n = parseInt(clean.slice(2), 16);
      return Number.isSafeInteger(n) ? n : null;
    }
    if (/^0[bB][01]+$/.test(clean)) {
      const n = parseInt(clean.slice(2), 2);
      return Number.isSafeInteger(n) ? n : null;
    }
    if (/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(clean)) {
      const n = Number(clean);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function safeAsciiRepresentation(code, quote) {
    if (code === 0x0a) return '\\n';
    if (code === 0x0d) return '\\r';
    if (code === 0x09) return '\\t';
    if (code >= 0x20 && code <= 0x7e) {
      const ch = String.fromCharCode(code);
      if (ch === '\\') return '\\\\';
      if (ch === quote) return '\\' + quote;
      return ch;
    }
    return null;
  }

  /**
   * PASS 1 (Güvenli): String Escape Çözücü
   */
  function decodeSafeStringEscapes(raw) {
    if (!raw || raw.length < 2) return { value: raw, changed: false };
    const quote = raw[0];
    if (quote !== '"' && quote !== "'") return { value: raw, changed: false };
    if (raw[raw.length - 1] !== quote) return { value: raw, changed: false };

    const inner = raw.slice(1, -1);
    if (inner.indexOf('\\') === -1) return { value: raw, changed: false };

    let out = '';
    let changed = false;
    let i = 0;

    while (i < inner.length) {
      const ch = inner[i];
      if (ch !== '\\' || i + 1 >= inner.length) {
        out += ch;
        i++;
        continue;
      }

      const next = inner[i + 1];

      if (next === 'x' && i + 3 < inner.length && /^[0-9a-fA-F]{2}$/.test(inner.slice(i + 2, i + 4))) {
        const code = parseInt(inner.slice(i + 2, i + 4), 16);
        const rep = safeAsciiRepresentation(code, quote);
        if (rep !== null) {
          out += rep;
          changed = true;
          i += 4;
          continue;
        }
        out += inner.slice(i, i + 4);
        i += 4;
        continue;
      }

      if (next >= '0' && next <= '9') {
        let j = i + 1;
        while (j < inner.length && j < i + 4 && inner[j] >= '0' && inner[j] <= '9') {
          j++;
        }
        const digits = inner.slice(i + 1, j);
        const code = parseInt(digits, 10);
        if (code <= 255) {
          const rep = safeAsciiRepresentation(code, quote);
          if (rep !== null) {
            out += rep;
            changed = true;
            i = j;
            continue;
          }
        }
        out += inner.slice(i, j);
        i = j;
        continue;
      }

      if (next === 'u' && inner[i + 2] === '{') {
        const close = inner.indexOf('}', i + 3);
        if (close > i + 3 && /^[0-9a-fA-F]+$/.test(inner.slice(i + 3, close))) {
          const code = parseInt(inner.slice(i + 3, close), 16);
          if (code >= 0x20 && code <= 0x7e) {
            const rep = safeAsciiRepresentation(code, quote);
            if (rep !== null) {
              out += rep;
              changed = true;
              i = close + 1;
              continue;
            }
          }
          out += inner.slice(i, close + 1);
          i = close + 1;
          continue;
        }
      }

      out += ch + next;
      i += 2;
    }

    return { value: quote + out + quote, changed };
  }

  function passDecodeStrings(tokens, stats) {
    let count = 0;
    const out = tokens.map((tok) => {
      if (tok.type === 'string' && (tok.subtype === 'single' || tok.subtype === 'double')) {
        const res = decodeSafeStringEscapes(tok.value);
        if (res.changed) {
          count++;
          return Object.assign({}, tok, { value: res.value, decodedFrom: tok.value });
        }
      }
      return tok;
    });
    stats.stringsDecoded = count;
    return out;
  }

  /**
   * PASS 2 (Güvenli): string.char(...) Sabit Çözücü
   */
  function passDecodeStringChar(tokens, stats) {
    let count = 0;
    const out = [];
    let i = 0;

    while (i < tokens.length) {
      const t0 = tokens[i];
      if (t0.type === 'identifier' && t0.value === 'string') {
        const iDot = nextSigIdx(tokens, i);
        const iChar = iDot !== -1 ? nextSigIdx(tokens, iDot) : -1;
        const iOpen = iChar !== -1 ? nextSigIdx(tokens, iChar) : -1;

        if (
          iDot !== -1 && tokens[iDot].value === '.' &&
          iChar !== -1 && tokens[iChar].type === 'identifier' && tokens[iChar].value === 'char' &&
          iOpen !== -1 && tokens[iOpen].value === '('
        ) {
          let k = nextSigIdx(tokens, iOpen);
          const chars = [];
          let valid = true;
          let closeIdx = -1;
          let expectNum = true;

          while (k !== -1) {
            const tk = tokens[k];
            if (tk.value === ')') {
              if (chars.length === 0) valid = false;
              closeIdx = k;
              break;
            }
            if (expectNum) {
              if (tk.type !== 'number') { valid = false; break; }
              const n = parseLuauNumber(tk.value);
              if (n === null || !Number.isInteger(n) || n < 0 || n > 255) { valid = false; break; }
              const rep = safeAsciiRepresentation(n, '"');
              if (rep === null) { valid = false; break; }
              chars.push(rep);
              expectNum = false;
            } else {
              if (tk.value !== ',') { valid = false; break; }
              expectNum = true;
            }
            k = nextSigIdx(tokens, k);
          }

          const pIdx = prevSigIdx(tokens, i);
          const prevTok = pIdx !== -1 ? tokens[pIdx] : null;
          const isMember = prevTok && (prevTok.value === '.' || prevTok.value === ':');

          if (valid && closeIdx !== -1 && !isMember) {
            out.push({
              type: 'string',
              subtype: 'double',
              value: '"' + chars.join('') + '"',
              decodedFrom: 'string.char(...)',
              line: t0.line,
              col: t0.col
            });
            count++;
            i = closeIdx + 1;
            continue;
          }
        }
      }
      out.push(t0);
      i++;
    }

    stats.stringCharDecoded = count;
    return out;
  }

  /**
   * PASS 3 (Güvenli): Parantezsiz String Çağrılarını Normalleştirme
   */
  function passNormalizeStringCalls(tokens, stats) {
    let count = 0;
    const out = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'string' && (tok.subtype === 'single' || tok.subtype === 'double')) {
        const pIdx = prevSigIdx(tokens, i);
        const prev = pIdx !== -1 ? tokens[pIdx] : null;
        if (
          prev &&
          (prev.type === 'identifier' ||
            (prev.type === 'operator' && (prev.value === ')' || prev.value === ']')))
        ) {
          out.push({ type: 'operator', value: '(', line: tok.line, col: tok.col });
          out.push(tok);
          out.push({ type: 'operator', value: ')', line: tok.line, col: tok.col });
          count++;
          continue;
        }
      }
      out.push(tok);
    }

    stats.stringCallsNormalized = count;
    return out;
  }

  /**
   * PASS 4 (Güvenli): Sayısal Sabit Normalleştirme
   */
  function passNormalizeNumbers(tokens, stats) {
    let count = 0;
    const out = tokens.map((tok) => {
      if (tok.type !== 'number') return tok;
      if (tok.subtype === 'hex') {
        const clean = tok.value.replace(/_/g, '');
        if (/^0[xX][0-9a-fA-F]+$/.test(clean)) {
          const n = parseInt(clean.slice(2), 16);
          if (Number.isSafeInteger(n) && n >= 0) {
            count++;
            return Object.assign({}, tok, { value: String(n), subtype: 'decimal' });
          }
        }
      } else if (tok.subtype === 'binary') {
        const clean = tok.value.replace(/_/g, '');
        if (/^0[bB][01]+$/.test(clean)) {
          const n = parseInt(clean.slice(2), 2);
          if (Number.isSafeInteger(n) && n >= 0) {
            count++;
            return Object.assign({}, tok, { value: String(n), subtype: 'decimal' });
          }
        }
      }
      return tok;
    });
    stats.numbersNormalized = count;
    return out;
  }

  /**
   * PASS 5 (Güvenli): Tablo İndeks Sözdizimi Sadeleştirme
   */
  function extractSimpleIdentFromString(strToken) {
    if (!strToken || strToken.type !== 'string') return null;
    if (strToken.subtype !== 'single' && strToken.subtype !== 'double') return null;
    const inner = strToken.value.slice(1, -1);
    if (inner.indexOf('\\') !== -1) return null;
    if (!VALID_IDENT_RE.test(inner)) return null;
    if (RESERVED.has(inner)) return null;
    return inner;
  }

  function passSimplifyIndex(tokens, stats) {
    let count = 0;
    const out = [];
    let i = 0;

    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok.type === 'operator' && tok.value === '[') {
        const strIdx = nextSigIdx(tokens, i);
        const closeIdx = strIdx !== -1 ? nextSigIdx(tokens, strIdx) : -1;

        if (
          strIdx !== -1 &&
          closeIdx !== -1 &&
          tokens[closeIdx].type === 'operator' &&
          tokens[closeIdx].value === ']'
        ) {
          const ident = extractSimpleIdentFromString(tokens[strIdx]);
          if (ident) {
            const pIdx = prevSigIdx(tokens, i);
            const nIdx = nextSigIdx(tokens, closeIdx);
            const prevTok = pIdx !== -1 ? tokens[pIdx] : null;
            const nextTok = nIdx !== -1 ? tokens[nIdx] : null;

            const isPostfixTarget =
              prevTok &&
              (prevTok.type === 'identifier' ||
                (prevTok.type === 'operator' && (prevTok.value === ')' || prevTok.value === ']')));

            const isTableField =
              prevTok &&
              prevTok.type === 'operator' &&
              (prevTok.value === '{' || prevTok.value === ',' || prevTok.value === ';') &&
              nextTok &&
              nextTok.type === 'operator' &&
              nextTok.value === '=';

            let hasCommentInside = false;
            for (let k = i + 1; k < closeIdx; k++) {
              if (tokens[k].type === 'comment') {
                hasCommentInside = true;
                break;
              }
            }

            if (!hasCommentInside && isPostfixTarget) {
              out.push({ type: 'operator', value: '.', line: tok.line, col: tok.col });
              out.push({ type: 'identifier', value: ident, line: tokens[strIdx].line, col: tokens[strIdx].col });
              count++;
              i = closeIdx + 1;
              continue;
            }

            if (!hasCommentInside && isTableField) {
              out.push({ type: 'identifier', value: ident, line: tokens[strIdx].line, col: tokens[strIdx].col });
              count++;
              i = closeIdx + 1;
              continue;
            }
          }
        }
      }
      out.push(tok);
      i++;
    }

    stats.indexesSimplified = count;
    return out;
  }

  /**
   * PASS 6 (Güvenli): Gereksiz Noktalı Virgül Temizleyici
   */
  function passRemoveRedundantSemicolons(tokens, stats) {
    let count = 0;
    const out = [];
    let braceDepth = 0;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'operator' && tok.value === '{') {
        braceDepth++;
        out.push(tok);
        continue;
      }
      if (tok.type === 'operator' && tok.value === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        out.push(tok);
        continue;
      }

      if (tok.type === 'operator' && tok.value === ';' && braceDepth === 0) {
        const nIdx = nextSigIdx(tokens, i);
        const nextTok = nIdx !== -1 ? tokens[nIdx] : null;
        if (nextTok && nextTok.type === 'operator' && nextTok.value === '(') {
          out.push(tok);
          continue;
        }
        count++;
        continue;
      }
      out.push(tok);
    }

    stats.semicolonsRemoved = count;
    return out;
  }

  /**
   * PASS 7 (Güvenli): Yorum Politikası
   */
  function passFilterComments(tokens, mode, stats) {
    if (mode === 'keep') {
      stats.commentsRemoved = 0;
      return tokens;
    }
    let count = 0;
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'comment' && tok.subtype !== 'directive') {
        if (mode === 'strip') {
          count++;
          continue;
        }
        if (mode === 'clean-empty') {
          const stripped = tok.value.replace(/^--/, '').trim();
          if (stripped === '' || /^[-=*#_~]+$/.test(stripped)) {
            count++;
            continue;
          }
        }
      }
      out.push(tok);
    }
    stats.commentsRemoved = count;
    return out;
  }

  /**
   * PASS 8 (Güvenli): Tam Lua Öncelikli Sabit Aritmetik & Mantık İfade Katlama
   *
   * Örnekler:
   *   -907816 - (-907845)        -> 29
   *   1615920703 % 10845105      -> 28   (Lua tabanlı modulo: a - floor(a/b)*b)
   *   906428 + -906412           -> 16
   *   -659367 + 659371           -> 4
   *   ("a" .. "b")               -> "ab"
   *   (not false)                -> true
   *
   * GÜVENLİK GARANTİSİ:
   *  - Yalnızca sol ve sağ sınırları güvenli olan (operatör önceliğini asla bozmayan)
   *    saf sabit ifadeleri değerlendirir.
   *  - `x - 10 + 5` veya `10 + 5 * x` gibi değişkenle komşu ifadelere ASLA dokunmaz!
   *  - Tam Lua/Luau operatör önceliği (`^` > tekli `-` > `* / // %` > `+ -`) ve
   *    Lua modulo (`a - Math.floor(a / b) * b`) kurallarını uygular.
   */
  const ARITH_OPS = new Set(['+', '-', '*', '/', '//', '%', '^']);

  const SAFE_LEFT_BOUNDARY = new Set([
    '=', ',', ';', '(', '[', '{',
    'return', 'then', 'else', 'elseif', 'do', 'until',
    'and', 'or', '==', '~=', '<', '<=', '>', '>=',
    '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..'
  ]);

  const SAFE_RIGHT_BOUNDARY = new Set([
    ',', ';', ')', ']', '}',
    'end', 'then', 'else', 'elseif', 'do', 'until',
    'and', 'or', '==', '~=', '<', '<=', '>', '>=', '..',
    'local', 'if', 'for', 'while', 'repeat', 'return', 'break', 'function'
  ]);

  function evaluateLuaConstArith(exprTokens) {
    let pos = 0;
    let opCount = 0;

    function peek() { return pos < exprTokens.length ? exprTokens[pos] : null; }
    function consume() { return exprTokens[pos++]; }

    function parseAddSub() {
      let left = parseMulDiv();
      if (left === null) return null;
      while (peek() && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMulDiv();
        if (right === null) return null;
        opCount++;
        left = op === '+' ? (left + right) : (left - right);
        if (!Number.isFinite(left)) return null;
      }
      return left;
    }

    function parseMulDiv() {
      let left = parseUnary();
      if (left === null) return null;
      while (peek() && (peek().value === '*' || peek().value === '/' || peek().value === '//' || peek().value === '%')) {
        const op = consume().value;
        const right = parseUnary();
        if (right === null) return null;
        opCount++;
        if (op === '*') {
          left = left * right;
        } else if (op === '/') {
          if (right === 0) return null;
          left = left / right;
        } else if (op === '//') {
          if (right === 0) return null;
          left = Math.floor(left / right);
        } else if (op === '%') {
          if (right === 0) return null;
          // Exact Lua modulo: a - math.floor(a / b) * b
          left = left - Math.floor(left / right) * right;
        }
        if (!Number.isFinite(left)) return null;
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().value === '-') {
        consume();
        const val = parseUnary();
        if (val === null) return null;
        return -val;
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (base === null) return null;
      if (peek() && peek().value === '^') {
        consume();
        const exp = parseUnary();
        if (exp === null) return null;
        opCount++;
        const res = Math.pow(base, exp);
        if (!Number.isFinite(res)) return null;
        return res;
      }
      return base;
    }

    function parsePrimary() {
      const t = peek();
      if (!t) return null;
      if (t.type === 'number') {
        consume();
        return parseLuauNumber(t.value);
      }
      if (t.type === 'operator' && t.value === '(') {
        consume();
        const val = parseAddSub();
        if (val === null) return null;
        const close = peek();
        if (!close || close.value !== ')') return null;
        consume();
        return val;
      }
      return null;
    }

    const result = parseAddSub();
    if (result === null || pos !== exprTokens.length) return null;
    if (opCount === 0) return null; // Tek başına `42` veya `-5` ise dokunma
    if (!Number.isSafeInteger(result)) return null; // Kayan nokta hassasiyet kaybını önle
    return result;
  }

  function numberToTokens(val, line, col) {
    if (val < 0) {
      return [
        { type: 'operator', value: '-', line, col },
        { type: 'number', subtype: 'decimal', value: String(-val), line, col }
      ];
    }
    return [{ type: 'number', subtype: 'decimal', value: String(val), line, col }];
  }

  function passFoldConstants(tokens, stats) {
    let totalFolded = 0;
    let current = tokens;

    // Aşama 1: Tam Lua sabit aritmetik ifadelerini güvenli sınırlar içinde katla
    {
      const sig = [];
      for (let i = 0; i < current.length; i++) {
        if (Lexer.isSignificant(current[i])) sig.push(i);
      }

      const skip = new Set();
      const replaceList = new Map();

      let s = 0;
      while (s < sig.length) {
        const t = current[sig[s]];
        const canStart =
          t.type === 'number' ||
          (t.type === 'operator' && (t.value === '-' || t.value === '('));

        if (!canStart) { s++; continue; }

        // Sol sınır güvenli mi?
        const prevTok = s > 0 ? current[sig[s - 1]] : null;
        const leftOk = !prevTok || SAFE_LEFT_BOUNDARY.has(prevTok.value);
        if (!leftOk) { s++; continue; }

        // Aritmetik ifade boyunca ilerle (parantez dengesini izle)
        let e = s;
        let parenBal = 0;
        let lastBalancedEnd = -1;

        while (e < sig.length) {
          const te = current[sig[e]];
          if (te.type === 'number') {
            if (parenBal === 0) lastBalancedEnd = e;
            e++;
            continue;
          }
          if (te.type === 'operator' && ARITH_OPS.has(te.value)) {
            e++;
            continue;
          }
          if (te.type === 'operator' && te.value === '(') {
            parenBal++;
            e++;
            continue;
          }
          if (te.type === 'operator' && te.value === ')') {
            if (parenBal === 0) break; // Dış parantezin kapanışı — span burada biter
            parenBal--;
            if (parenBal === 0) lastBalancedEnd = e;
            e++;
            continue;
          }
          break;
        }

        if (lastBalancedEnd > s) {
          // Sağ sınır güvenli mi?
          const nextTok = lastBalancedEnd + 1 < sig.length ? current[sig[lastBalancedEnd + 1]] : null;
          const rightOk =
            !nextTok ||
            SAFE_RIGHT_BOUNDARY.has(nextTok.value) ||
            nextTok.type === 'identifier';

          // Arada yorum varsa atla (yorum kaybetmeyelim)
          let hasComment = false;
          for (let k = sig[s]; k <= sig[lastBalancedEnd]; k++) {
            if (current[k].type === 'comment') { hasComment = true; break; }
          }

          if (rightOk && !hasComment) {
            const slice = [];
            for (let idx = s; idx <= lastBalancedEnd; idx++) slice.push(current[sig[idx]]);
            const evaluated = evaluateLuaConstArith(slice);
            if (evaluated !== null) {
              const startOrig = sig[s];
              const endOrig = sig[lastBalancedEnd];
              replaceList.set(startOrig, numberToTokens(evaluated, t.line, t.col));
              for (let k = startOrig + 1; k <= endOrig; k++) skip.add(k);
              totalFolded++;
              s = lastBalancedEnd + 1;
              continue;
            }
          }
        }
        s++;
      }

      if (replaceList.size > 0) {
        const nextTokens = [];
        for (let i = 0; i < current.length; i++) {
          if (replaceList.has(i)) {
            const rep = replaceList.get(i);
            for (let r = 0; r < rep.length; r++) nextTokens.push(rep[r]);
          } else if (!skip.has(i)) {
            nextTokens.push(current[i]);
          }
        }
        current = nextTokens;
      }
    }

    // Aşama 2: Parantezli string birleştirme ("a" .. "b") ve (not true/false) katlama
    for (let round = 0; round < 3; round++) {
      let roundCount = 0;
      const sig = [];
      for (let i = 0; i < current.length; i++) {
        if (Lexer.isSignificant(current[i])) sig.push(i);
      }

      const skip = new Set();
      const replace = new Map();

      for (let s = 0; s < sig.length; s++) {
        const i0 = sig[s];
        const t0 = current[i0];

        if (t0.type === 'operator' && t0.value === '(' && s + 4 < sig.length) {
          const t1 = current[sig[s + 1]];
          const t2 = current[sig[s + 2]];
          const t3 = current[sig[s + 3]];
          const t4 = current[sig[s + 4]];
          if (
            t4.value === ')' &&
            t1.type === 'string' && (t1.subtype === 'double' || t1.subtype === 'single') &&
            t3.type === 'string' && (t3.subtype === 'double' || t3.subtype === 'single') &&
            t2.value === '..' && t1.value[0] === t3.value[0]
          ) {
            const q = t1.value[0];
            replace.set(i0, {
              type: 'string',
              subtype: t1.subtype,
              value: q + t1.value.slice(1, -1) + t3.value.slice(1, -1) + q,
              line: t0.line,
              col: t0.col
            });
            for (let k = i0 + 1; k <= sig[s + 4]; k++) skip.add(k);
            roundCount++;
            s += 4;
            continue;
          }
        }

        if (t0.type === 'operator' && t0.value === '(' && s + 3 < sig.length) {
          const t1 = current[sig[s + 1]];
          const t2 = current[sig[s + 2]];
          const t3 = current[sig[s + 3]];
          if (
            t1.type === 'keyword' && t1.value === 'not' &&
            t2.type === 'keyword' && (t2.value === 'true' || t2.value === 'false') &&
            t3.value === ')'
          ) {
            replace.set(i0, { type: 'keyword', value: t2.value === 'true' ? 'false' : 'true', line: t0.line, col: t0.col });
            for (let k = i0 + 1; k <= sig[s + 3]; k++) skip.add(k);
            roundCount++;
            s += 3;
            continue;
          }
        }
      }

      if (roundCount === 0) break;
      totalFolded += roundCount;
      const nextTokens = [];
      for (let i = 0; i < current.length; i++) {
        if (replace.has(i)) nextTokens.push(replace.get(i));
        else if (!skip.has(i)) nextTokens.push(current[i]);
      }
      current = nextTokens;
    }

    stats.constantsFolded = totalFolded;
    return current;
  }

  /**
   * PASS 9 (İsteğe Bağlı): Gizlenmiş Yerel Değişkenleri Yeniden Adlandırma
   */
  function isObfuscatedName(name) {
    if (!name || name.length < 2) return false;
    if (/^[lI1O0]{4,}$/.test(name)) return true;
    if (/^_0x[0-9a-fA-F]{2,}$/.test(name)) return true;
    if (/^L_\d+_?$/.test(name)) return true;
    if (/^_{3,}$/.test(name)) return true;
    if (/^[a-zA-Z]_[0-9a-fA-F]{5,}$/.test(name)) return true;
    if (/^[O0]{3,}$/.test(name)) return true;
    return false;
  }

  function passRenameObfuscatedLocals(tokens, stats) {
    const usedNames = new Set(RESERVED);
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type === 'identifier') usedNames.add(tokens[i].value);
    }

    let varCounter = 1;
    let fnCounter = 1;
    function allocName(isFunc) {
      while (true) {
        const candidate = isFunc ? ('localFn_' + fnCounter++) : ('localVar_' + varCounter++);
        if (!usedNames.has(candidate)) {
          usedNames.add(candidate);
          return candidate;
        }
      }
    }

    const scopes = [new Map()];
    const renameMap = [];

    function lookup(name) {
      for (let s = scopes.length - 1; s >= 0; s--) {
        if (scopes[s].has(name)) return scopes[s].get(name);
      }
      return null;
    }

    function pushScope() { scopes.push(new Map()); }
    function popScope() { if (scopes.length > 1) scopes.pop(); }

    const sigIdx = [];
    for (let i = 0; i < tokens.length; i++) {
      if (Lexer.isSignificant(tokens[i])) sigIdx.push(i);
    }

    const out = tokens.map((t) => Object.assign({}, t));
    let renamedCount = 0;
    const blockStack = [];
    let activeIfExpr = 0;

    for (let s = 0; s < sigIdx.length; s++) {
      const idx = sigIdx[s];
      const tok = out[idx];
      const prev = s > 0 ? out[sigIdx[s - 1]] : null;
      const next = s + 1 < sigIdx.length ? out[sigIdx[s + 1]] : null;

      if (tok.type === 'keyword') {
        if (tok.value === 'function') {
          blockStack.push('function');
          pushScope();
          let p = s + 1;
          while (p < sigIdx.length && out[sigIdx[p]].value !== '(') p++;
          if (p < sigIdx.length && out[sigIdx[p]].value === '(') {
            let q = p + 1;
            let parenDepth = 1;
            while (q < sigIdx.length && parenDepth > 0) {
              const qt = out[sigIdx[q]];
              if (qt.value === '(') parenDepth++;
              else if (qt.value === ')') parenDepth--;
              else if (parenDepth === 1 && qt.type === 'identifier') {
                const qPrev = out[sigIdx[q - 1]];
                if (qPrev && (qPrev.value === '(' || qPrev.value === ',')) {
                  if (isObfuscatedName(qt.value)) {
                    const nn = allocName(false);
                    scopes[scopes.length - 1].set(qt.value, nn);
                    renameMap.push({ from: qt.value, to: nn, kind: 'parametre', line: qt.line });
                    qt.value = nn;
                    renamedCount++;
                  }
                }
              }
              q++;
            }
          }
          continue;
        }
        if (tok.value === 'do' || tok.value === 'repeat') {
          blockStack.push(tok.value);
          pushScope();
          continue;
        }
        if (tok.value === 'if') {
          const isExprIf = prev && (
            prev.value === '=' || prev.value === '(' || prev.value === ',' ||
            prev.value === 'return' || prev.value === '{' || prev.value === '[' ||
            prev.value === 'and' || prev.value === 'or' || prev.value === 'not' ||
            prev.value === '..' || prev.value === '+' || prev.value === '-' ||
            prev.value === '*' || prev.value === '/' ||
            (activeIfExpr > 0 && (prev.value === 'then' || prev.value === 'else'))
          );
          if (isExprIf) activeIfExpr++;
          else blockStack.push('if-stmt');
          continue;
        }
        if (tok.value === 'then') {
          if (activeIfExpr === 0 && blockStack[blockStack.length - 1] === 'if-stmt') pushScope();
          continue;
        }
        if (tok.value === 'elseif' || tok.value === 'else') {
          if (activeIfExpr > 0) {
            if (tok.value === 'else') activeIfExpr--;
          } else if (blockStack[blockStack.length - 1] === 'if-stmt') {
            popScope();
            if (tok.value === 'else') pushScope();
          }
          continue;
        }
        if (tok.value === 'end') {
          blockStack.pop();
          popScope();
          continue;
        }
        if (tok.value === 'until') {
          if (blockStack[blockStack.length - 1] === 'repeat') {
            blockStack.pop();
            popScope();
          }
          continue;
        }

        if (tok.value === 'local' && next) {
          if (next.type === 'keyword' && next.value === 'function') {
            const fnNameTok = s + 2 < sigIdx.length ? out[sigIdx[s + 2]] : null;
            if (fnNameTok && fnNameTok.type === 'identifier' && isObfuscatedName(fnNameTok.value)) {
              const nn = allocName(true);
              scopes[scopes.length - 1].set(fnNameTok.value, nn);
              renameMap.push({ from: fnNameTok.value, to: nn, kind: 'yerel fonksiyon', line: fnNameTok.line });
              fnNameTok.value = nn;
              renamedCount++;
            }
          } else if (next.type === 'identifier') {
            let k = s + 1;
            while (k < sigIdx.length) {
              const kt = out[sigIdx[k]];
              if (kt.type === 'identifier') {
                if (isObfuscatedName(kt.value)) {
                  const nn = allocName(false);
                  scopes[scopes.length - 1].set(kt.value, nn);
                  renameMap.push({ from: kt.value, to: nn, kind: 'yerel değişken', line: kt.line });
                  kt.value = nn;
                  renamedCount++;
                }
                k++;
                if (k < sigIdx.length && out[sigIdx[k]].value === ':') {
                  k++;
                  let depth = 0;
                  while (k < sigIdx.length) {
                    const v = out[sigIdx[k]].value;
                    if (v === '<' || v === '(' || v === '{') depth++;
                    else if (v === '>' || v === ')' || v === '}') depth = Math.max(0, depth - 1);
                    else if (depth === 0 && (v === ',' || v === '=' || out[sigIdx[k]].type === 'keyword')) break;
                    k++;
                  }
                }
                if (k < sigIdx.length && out[sigIdx[k]].value === ',') {
                  k++;
                  continue;
                }
              }
              break;
            }
          }
          continue;
        }
      }

      if (tok.type === 'identifier') {
        const isMemberAccess = prev && (prev.value === '.' || prev.value === ':');
        const isTableKey =
          prev && (prev.value === '{' || prev.value === ',' || prev.value === ';') &&
          next && next.value === '=';
        if (!isMemberAccess && !isTableKey) {
          const mapped = lookup(tok.value);
          if (mapped) tok.value = mapped;
        }
      }
    }

    stats.localsRenamed = renamedCount;
    stats.renameMap = renameMap;
    return out;
  }

  function runPasses(tokens, options) {
    const opts = Object.assign({
      decodeStrings: true,
      decodeStringChar: true,
      normalizeStringCalls: true,
      normalizeNumbers: true,
      simplifyIndex: true,
      removeRedundantSemicolons: true,
      commentsMode: 'keep',
      foldConstants: true,
      renameObfuscatedLocals: false
    }, options || {});

    const stats = {
      stringsDecoded: 0,
      stringCharDecoded: 0,
      stringCallsNormalized: 0,
      numbersNormalized: 0,
      indexesSimplified: 0,
      semicolonsRemoved: 0,
      commentsRemoved: 0,
      constantsFolded: 0,
      localsRenamed: 0,
      renameMap: []
    };

    let current = tokens;
    if (opts.decodeStrings) current = passDecodeStrings(current, stats);
    if (opts.decodeStringChar) current = passDecodeStringChar(current, stats);
    if (opts.normalizeStringCalls) current = passNormalizeStringCalls(current, stats);
    if (opts.normalizeNumbers) current = passNormalizeNumbers(current, stats);
    if (opts.simplifyIndex) current = passSimplifyIndex(current, stats);
    if (opts.removeRedundantSemicolons) current = passRemoveRedundantSemicolons(current, stats);
    if (opts.commentsMode && opts.commentsMode !== 'keep') {
      current = passFilterComments(current, opts.commentsMode, stats);
    }
    if (opts.foldConstants) current = passFoldConstants(current, stats);
    if (opts.renameObfuscatedLocals) current = passRenameObfuscatedLocals(current, stats);

    return { tokens: current, stats };
  }

  const api = {
    runPasses,
    decodeSafeStringEscapes,
    evaluateLuaConstArith,
    isObfuscatedName
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.LuauPasses = api;
})(typeof window !== 'undefined' ? window : globalThis);
