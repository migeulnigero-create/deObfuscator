/**
 * Luau Studio — Statik Analiz, Gizleme Tespiti, Bütünlük Doğrulayıcı,
 * Kod Haritası (Outline), Blok Ağacı (AST-benzeri), String/API Çıkarıcı, Diff ve Renklendirici
 */
(function (root) {
  'use strict';

  const Lexer = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./luau-lexer.js')
    : root.LuauLexer;

  const Passes = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./luau-passes.js')
    : root.LuauPasses;

  const ROBLOX_GLOBALS = new Set([
    'game', 'workspace', 'script', 'shared', '_G', 'task', 'Instance',
    'Vector3', 'Vector2', 'CFrame', 'Color3', 'UDim2', 'UDim', 'Enum',
    'BrickColor', 'TweenInfo', 'NumberSequence', 'ColorSequence',
    'RaycastParams', 'OverlapParams', 'Region3', 'Ray', 'Rect',
    'tick', 'time', 'wait', 'spawn', 'delay', 'warn', 'print',
    'require', 'typeof', 'pcall', 'xpcall', 'assert', 'error',
    'pairs', 'ipairs', 'next', 'select', 'unpack', 'tonumber', 'tostring',
    'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal',
    'string', 'table', 'math', 'bit32', 'utf8', 'buffer', 'coroutine', 'os', 'debug'
  ]);

  const EXPR_IF_PREV = new Set([
    '=', '(', '[', '{', ',', 'return', 'and', 'or', 'not',
    'then', 'else', 'elseif', '+', '-', '*', '/', '//', '%', '^', '..',
    '==', '~=', '<', '<=', '>', '>=',
    '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=', '::', 'until'
  ]);

  /**
   * 1. SÖZDİZİMİ VE BÜTÜNLÜK DOĞRULAYICI
   */
  function verifyIntegrity(inputCode, outputCode) {
    const inLex = Lexer.tokenize(inputCode);
    const outLex = Lexer.tokenize(outputCode);

    const checkBalance = (tokens) => {
      let parens = 0, brackets = 0, braces = 0;
      let blockOpen = 0, blockClose = 0;
      let repeatOpen = 0, untilClose = 0;
      let activeIfExpr = 0;
      let prev = null;
      const directives = [];

      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type === 'comment' && t.subtype === 'directive') {
          directives.push(t.value.trim());
          continue;
        }
        if (!Lexer.isSignificant(t)) continue;

        if (t.type === 'operator') {
          if (t.value === '(') parens++;
          else if (t.value === ')') parens--;
          else if (t.value === '[') brackets++;
          else if (t.value === ']') brackets--;
          else if (t.value === '{') braces++;
          else if (t.value === '}') braces--;
        } else if (t.type === 'keyword') {
          if (t.value === 'if') {
            if (prev && EXPR_IF_PREV.has(prev.value)) {
              activeIfExpr++;
            } else {
              blockOpen++;
            }
          } else if (t.value === 'else' && activeIfExpr > 0) {
            activeIfExpr--;
          } else if (t.value === 'function' || t.value === 'do') {
            blockOpen++;
          } else if (t.value === 'end') {
            blockClose++;
          } else if (t.value === 'repeat') {
            repeatOpen++;
          } else if (t.value === 'until') {
            untilClose++;
          }
        }
        prev = t;
      }

      return { parens, brackets, braces, blockOpen, blockClose, repeatOpen, untilClose, directives };
    };

    const inBal = checkBalance(inLex.tokens);
    const outBal = checkBalance(outLex.tokens);

    const issues = [];
    if (outLex.errors.length > inLex.errors.length) issues.push('Çıktıda yeni sözcük çözümleme hatası oluştu.');
    if (inBal.parens !== outBal.parens) issues.push('Parantez `()` dengesi değişti.');
    if (inBal.brackets !== outBal.brackets) issues.push('Köşeli parantez `[]` dengesi değişti.');
    if (inBal.braces !== outBal.braces) issues.push('Süslü parantez `{}` dengesi değişti.');
    if ((inBal.blockOpen - inBal.blockClose) !== (outBal.blockOpen - outBal.blockClose)) issues.push('Blok (`end`) dengesi değişti.');
    if ((inBal.repeatOpen - inBal.untilClose) !== (outBal.repeatOpen - outBal.untilClose)) issues.push('`repeat ... until` dengesi değişti.');
    if (inBal.directives.join('|') !== outBal.directives.join('|')) issues.push('Luau derleyici direktifleri (--!strict vb.) değişti.');

    return {
      ok: issues.length === 0,
      issues,
      inputLexerErrors: inLex.errors,
      outputLexerErrors: outLex.errors,
      directivesPreserved: outBal.directives,
      balance: outBal
    };
  }

  /**
   * 2. BLOK AĞACI (CONTROL-FLOW / SCOPE TREE) OLUŞTURUCU
   */
  function buildBlockTree(sigTokens) {
    const rootNode = { kind: 'root', label: 'Dosya Kökü (Chunk)', line: 1, endLine: null, depth: 0, children: [] };
    const stack = [rootNode];
    let activeIfExpr = 0;

    for (let i = 0; i < sigTokens.length; i++) {
      const t = sigTokens[i];
      const prev = i > 0 ? sigTokens[i - 1] : null;
      const next = i + 1 < sigTokens.length ? sigTokens[i + 1] : null;

      if (t.type === 'keyword') {
        if (t.value === 'if') {
          if (prev && EXPR_IF_PREV.has(prev.value)) {
            activeIfExpr++;
          } else {
            const node = { kind: 'if', label: 'if ... then', line: t.line, endLine: null, depth: stack.length, children: [] };
            stack[stack.length - 1].children.push(node);
            stack.push(node);
          }
        } else if (t.value === 'else' && activeIfExpr > 0) {
          activeIfExpr--;
        } else if (t.value === 'function') {
          let label = 'anonim fonksiyon';
          if (next && next.type === 'identifier') {
            label = 'function ' + next.value;
            let k = i + 2;
            while (k < sigTokens.length && (sigTokens[k].value === '.' || sigTokens[k].value === ':')) {
              label += sigTokens[k].value + (sigTokens[k + 1] ? sigTokens[k + 1].value : '');
              k += 2;
            }
          } else if (prev && prev.value === '=' && i >= 2 && sigTokens[i - 2].type === 'identifier') {
            label = sigTokens[i - 2].value + ' = function(...)';
          }
          const node = { kind: 'function', label, line: t.line, endLine: null, depth: stack.length, children: [] };
          stack[stack.length - 1].children.push(node);
          stack.push(node);
        } else if (t.value === 'for' || t.value === 'while') {
          const label = t.value === 'for'
            ? ('for ' + (next ? next.value : '') + ' ... do')
            : 'while ... do';
          const node = { kind: t.value, label, line: t.line, endLine: null, depth: stack.length, children: [] };
          stack[stack.length - 1].children.push(node);
          stack.push(node);
        } else if (t.value === 'do') {
          // Eğer üst blok for/while ise onun `do`'su; değilse bağımsız `do ... end`
          const top = stack[stack.length - 1];
          if (!(top && (top.kind === 'for' || top.kind === 'while') && !top._sawDo)) {
            const node = { kind: 'do', label: 'do ... end', line: t.line, endLine: null, depth: stack.length, children: [] };
            stack[stack.length - 1].children.push(node);
            stack.push(node);
          } else {
            top._sawDo = true;
          }
        } else if (t.value === 'repeat') {
          const node = { kind: 'repeat', label: 'repeat ... until', line: t.line, endLine: null, depth: stack.length, children: [] };
          stack[stack.length - 1].children.push(node);
          stack.push(node);
        } else if (t.value === 'end') {
          if (stack.length > 1) {
            const closed = stack.pop();
            closed.endLine = t.line;
          }
        } else if (t.value === 'until') {
          if (stack.length > 1 && stack[stack.length - 1].kind === 'repeat') {
            const closed = stack.pop();
            closed.endLine = t.line;
          }
        }
      }
    }

    return rootNode;
  }

  /**
   * 3. KAPSAMLI STATİK ANALİZ VE GİZLEME (OBFUSCATION) TESPİTİ
   */
  function analyzeCode(inputCode, outputCode, passStats) {
    const inLex = Lexer.tokenize(inputCode);
    const outLex = Lexer.tokenize(outputCode);

    const inLines = inputCode ? inputCode.split(/\r?\n/) : [];
    const outLines = outputCode ? outputCode.split(/\r?\n/) : [];
    const maxInputLineLen = inLines.reduce((m, l) => Math.max(m, l.length), 0);

    const sigOut = outLex.tokens.filter(Lexer.isSignificant);

    let obfuscatedIdentCount = 0;
    let totalIdentCount = 0;
    let escapedStringCount = 0;
    let hexOrBinNumCount = 0;
    const suspiciousCalls = new Set();
    const robloxServices = new Set();
    const requires = [];
    const extractedStrings = [];
    const urls = new Set();
    const outline = [];

    for (let i = 0; i < inLex.tokens.length; i++) {
      const t = inLex.tokens[i];
      if (t.type === 'identifier') {
        totalIdentCount++;
        if (Passes.isObfuscatedName(t.value)) obfuscatedIdentCount++;
      } else if (t.type === 'string' && /\\(\d{2,3}|x[0-9a-fA-F]{2})/.test(t.value)) {
        escapedStringCount++;
      } else if (t.type === 'number' && (t.subtype === 'hex' || t.subtype === 'binary')) {
        hexOrBinNumCount++;
      }
    }

    const SUSPICIOUS_NAMES = new Set([
      'loadstring', 'getfenv', 'setfenv', 'HttpGet', 'HttpPost',
      'hookfunction', 'hookmetamethod', 'getrawmetatable', 'setrawmetatable',
      'getgc', 'getrenv', 'getgenv', 'newcclosure', 'islclosure'
    ]);

    for (let i = 0; i < sigOut.length; i++) {
      const t = sigOut[i];
      const prev = i > 0 ? sigOut[i - 1] : null;
      const next = i + 1 < sigOut.length ? sigOut[i + 1] : null;
      const next2 = i + 2 < sigOut.length ? sigOut[i + 2] : null;

      if (t.type === 'identifier' && SUSPICIOUS_NAMES.has(t.value)) {
        suspiciousCalls.add(t.value);
      }

      if (t.type === 'identifier' && t.value === 'GetService') {
        if (next && next.value === '(' && next2 && next2.type === 'string') {
          robloxServices.add(next2.value.slice(1, -1));
        } else if (next && next.type === 'string') {
          robloxServices.add(next.value.slice(1, -1));
        }
      }

      if (t.type === 'identifier' && t.value === 'require' && next && next.value === '(') {
        let arg = '';
        let depth = 1;
        let k = i + 2;
        while (k < sigOut.length && depth > 0 && arg.length < 80) {
          if (sigOut[k].value === '(') depth++;
          else if (sigOut[k].value === ')') {
            depth--;
            if (depth === 0) break;
          }
          arg += sigOut[k].value;
          k++;
        }
        if (arg) requires.push({ target: arg, line: t.line });
      }

      if (t.type === 'string') {
        const inner = (t.subtype === 'long')
          ? t.value.replace(/^\[=*\[/, '').replace(/\]=*\]$/, '')
          : t.value.slice(1, -1);
        if (inner.length > 0) {
          extractedStrings.push({
            value: inner,
            line: t.line,
            subtype: t.subtype,
            wasDecoded: Boolean(t.decodedFrom)
          });
          const urlMatches = inner.match(/https?:\/\/[^\s"'<>]+/gi);
          if (urlMatches) urlMatches.forEach((u) => urls.add(u));
        }
      }

      if (t.type === 'keyword' && t.value === 'function') {
        const isLocal = prev && prev.type === 'keyword' && prev.value === 'local';
        if (next && next.type === 'identifier') {
          let name = next.value;
          let k = i + 2;
          while (k < sigOut.length && (sigOut[k].value === '.' || sigOut[k].value === ':')) {
            name += sigOut[k].value;
            if (k + 1 < sigOut.length && sigOut[k + 1].type === 'identifier') {
              name += sigOut[k + 1].value;
              k += 2;
            } else break;
          }
          outline.push({ kind: isLocal ? 'local-function' : 'function', name, line: t.line });
        } else if (prev && prev.value === '=') {
          const lhs = i >= 2 ? sigOut[i - 2] : null;
          if (lhs && lhs.type === 'identifier') {
            outline.push({ kind: 'assigned-function', name: lhs.value, line: t.line });
          }
        }
      }

      if (t.type === 'identifier' && t.value === 'type' && next && next.type === 'identifier' && next2 && (next2.value === '=' || next2.value === '<')) {
        const isExport = prev && prev.type === 'identifier' && prev.value === 'export';
        outline.push({ kind: isExport ? 'export-type' : 'type', name: next.value, line: t.line });
      }
    }

    const signals = [];
    let score = 0;

    if (inLines.length <= 3 && inputCode.length > 300) {
      score += 30;
      signals.push({
        level: 'high',
        title: 'Tek Satır Sıkıştırma (Minified / Packed)',
        detail: `${inputCode.length} karakter yalnızca ${inLines.length} satıra sıkıştırılmış (en uzun satır: ${maxInputLineLen} karakter).`
      });
    } else if (maxInputLineLen > 400) {
      score += 18;
      signals.push({
        level: 'medium',
        title: 'Aşırı Uzun Satır Tespit Edildi',
        detail: `En uzun satır ${maxInputLineLen} karakter uzunluğunda.`
      });
    }

    if (escapedStringCount > 0) {
      score += Math.min(25, escapedStringCount * 4);
      signals.push({
        level: escapedStringCount >= 4 ? 'high' : 'medium',
        title: 'Gizlenmiş Byte/Hex Kaçış Dizeleri',
        detail: `${escapedStringCount} adet \\ddd veya \\xHH biçiminde kodlanmış string tespit edildi.`
      });
    }

    if (passStats && passStats.stringCharDecoded > 0) {
      score += Math.min(18, passStats.stringCharDecoded * 6);
      signals.push({
        level: 'medium',
        title: 'string.char(...) Gizlemesi',
        detail: `${passStats.stringCharDecoded} adet string.char(...) çağrısı güvenli biçimde okunabilir metne çözüldü.`
      });
    }

    if (obfuscatedIdentCount > 0) {
      const ratio = totalIdentCount > 0 ? Math.round((obfuscatedIdentCount / totalIdentCount) * 100) : 0;
      score += Math.min(25, obfuscatedIdentCount * 3);
      signals.push({
        level: ratio > 15 ? 'high' : 'medium',
        title: 'Karmaşıklaştırılmış Değişken İsimleri',
        detail: `${obfuscatedIdentCount} adet gizlenmiş görünümlü tanımlayıcı (lIlI1, _0x..., L_1_ vb. — %${ratio}).`
      });
    }

    if (hexOrBinNumCount >= 3) {
      score += Math.min(12, hexOrBinNumCount * 2);
      signals.push({
        level: 'low',
        title: 'Hex / İkili Sayı Yoğunluğu',
        detail: `${hexOrBinNumCount} adet 0x/0b sayı sabiti bulundu.`
      });
    }

    if (suspiciousCalls.size > 0) {
      score += Math.min(20, suspiciousCalls.size * 8);
      signals.push({
        level: 'high',
        title: 'Dinamik Çalıştırma / Ortam Çağrıları',
        detail: `Tespit edilen çağrılar: ${Array.from(suspiciousCalls).join(', ')}.`
      });
    }

    score = Math.min(100, score);

    let levelLabel = 'Temiz / Standart Kod';
    let levelClass = 'clean';
    if (score >= 60) {
      levelLabel = 'Yüksek Gizleme / Obfuscation';
      levelClass = 'high';
    } else if (score >= 25) {
      levelLabel = 'Orta Düzey Gizleme / Sıkıştırma';
      levelClass = 'medium';
    }

    const integrity = verifyIntegrity(inputCode, outputCode);
    const blockTree = buildBlockTree(sigOut);

    return {
      integrity,
      obfuscationScore: score,
      levelLabel,
      levelClass,
      signals,
      metrics: {
        inputLines: inLines.length,
        outputLines: outLines.length,
        inputChars: inputCode.length,
        outputChars: outputCode.length,
        tokenCount: sigOut.length,
        functionCount: outline.filter((o) => o.kind.includes('function')).length,
        typeCount: outline.filter((o) => o.kind.includes('type')).length,
        stringCount: extractedStrings.length
      },
      passStats: passStats || {},
      robloxServices: Array.from(robloxServices),
      suspiciousCalls: Array.from(suspiciousCalls),
      requires,
      urls: Array.from(urls),
      extractedStrings,
      outline,
      blockTree
    };
  }

  /**
   * 4. SATIR BAZLI FARK (DIFF) HESAPLAYICI
   */
  function computeLineDiff(oldText, newText) {
    const a = oldText ? oldText.split(/\r?\n/) : [];
    const b = newText ? newText.split(/\r?\n/) : [];

    if (a.length * b.length > 350000) {
      const out = [];
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < a.length && i < b.length && a[i] === b[i]) {
          out.push({ type: 'same', oldLine: i + 1, newLine: i + 1, text: a[i] });
        } else {
          if (i < a.length) out.push({ type: 'del', oldLine: i + 1, newLine: null, text: a[i] });
          if (i < b.length) out.push({ type: 'add', oldLine: null, newLine: i + 1, text: b[i] });
        }
      }
      return out;
    }

    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));

    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }

    const diff = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        diff.push({ type: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] });
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        diff.push({ type: 'del', oldLine: i + 1, newLine: null, text: a[i] });
        i++;
      } else {
        diff.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j] });
        j++;
      }
    }
    while (i < n) { diff.push({ type: 'del', oldLine: i + 1, newLine: null, text: a[i] }); i++; }
    while (j < m) { diff.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j] }); j++; }
    return diff;
  }

  /**
   * 5. TOKEN TABANLI LUAU SÖZDİZİMİ RENKLENDİRİCİ
   */
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightLuauToLines(code) {
    const { tokens } = Lexer.tokenize(code);
    const lines = [''];

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'newline') {
        lines.push('');
        continue;
      }

      let cls = '';
      if (t.type === 'keyword') {
        cls = (t.value === 'true' || t.value === 'false' || t.value === 'nil') ? 'tok-bool' : 'tok-kw';
      } else if (t.type === 'comment') {
        cls = t.subtype === 'directive' ? 'tok-directive' : 'tok-comment';
      } else if (t.type === 'string') {
        cls = 'tok-string';
      } else if (t.type === 'number') {
        cls = 'tok-number';
      } else if (t.type === 'attribute') {
        cls = 'tok-attr';
      } else if (t.type === 'operator') {
        cls = 'tok-op';
      } else if (t.type === 'identifier') {
        if (t.contextual) cls = 'tok-ctx-kw';
        else if (ROBLOX_GLOBALS.has(t.value)) cls = 'tok-builtin';
        else cls = 'tok-ident';
      }

      const parts = t.value.split(/\r?\n/);
      for (let p = 0; p < parts.length; p++) {
        if (p > 0) lines.push('');
        const safe = escapeHtml(parts[p]);
        if (cls && safe.length > 0) {
          lines[lines.length - 1] += '<span class="' + cls + '">' + safe + '</span>';
        } else {
          lines[lines.length - 1] += safe;
        }
      }
    }

    return lines;
  }

  const api = {
    verifyIntegrity,
    analyzeCode,
    buildBlockTree,
    computeLineDiff,
    highlightLuauToLines,
    escapeHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.LuauAnalyzer = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
