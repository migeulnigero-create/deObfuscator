/**
 * Luau Studio v2 — Arayüz Kontrolcüsü
 * Büyük 128 KB+ paketlenmiş dosyalar için optimize edilmiş, %100 tarayıcı içi çalışma.
 */
(function () {
  'use strict';

  const Lexer = window.LuauLexer;
  const Passes = window.LuauPasses;
  const Formatter = window.LuauFormatter;
  const Analyzer = window.LuauAnalyzer;
  const Samples = window.LuauSamples;

  const el = {
    dropOverlay: document.getElementById('dropOverlay'),
    fileInput: document.getElementById('fileInput'),
    fileInputInline: document.getElementById('fileInputInline'),
    sampleSelect: document.getElementById('sampleSelect'),
    toggleSidebarBtn: document.getElementById('toggleSidebarBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    runBtn: document.getElementById('runBtn'),
    sidebar: document.getElementById('sidebar'),

    optDecodeStrings: document.getElementById('optDecodeStrings'),
    optDecodeStringChar: document.getElementById('optDecodeStringChar'),
    optNormalizeStringCalls: document.getElementById('optNormalizeStringCalls'),
    optNormalizeNumbers: document.getElementById('optNormalizeNumbers'),
    optSimplifyIndex: document.getElementById('optSimplifyIndex'),
    optRemoveSemicolons: document.getElementById('optRemoveSemicolons'),
    optFoldConstants: document.getElementById('optFoldConstants'),
    optRenameLocals: document.getElementById('optRenameLocals'),
    optIndent: document.getElementById('optIndent'),
    optComments: document.getElementById('optComments'),
    optTableThreshold: document.getElementById('optTableThreshold'),
    optBlankLines: document.getElementById('optBlankLines'),
    optAutoRun: document.getElementById('optAutoRun'),

    inputFileName: document.getElementById('inputFileName'),
    inputStats: document.getElementById('inputStats'),
    inputGutter: document.getElementById('inputGutter'),
    inputCode: document.getElementById('inputCode'),
    pasteBtn: document.getElementById('pasteBtn'),
    clearBtn: document.getElementById('clearBtn'),

    outputSearch: document.getElementById('outputSearch'),
    searchMatchCount: document.getElementById('searchMatchCount'),
    outputCodeView: document.getElementById('outputCodeView'),
    wrapToggleBtn: document.getElementById('wrapToggleBtn'),
    copyBtn: document.getElementById('copyBtn'),
    downloadBtn: document.getElementById('downloadBtn'),

    moduleFilter: document.getElementById('moduleFilter'),
    bundleSummaryBadge: document.getElementById('bundleSummaryBadge'),
    modulesContainer: document.getElementById('modulesContainer'),
    modulesCount: document.getElementById('modulesCount'),

    exportReportBtn: document.getElementById('exportReportBtn'),
    reportContainer: document.getElementById('reportContainer'),
    outlineContainer: document.getElementById('outlineContainer'),
    outlineCount: document.getElementById('outlineCount'),
    treeContainer: document.getElementById('treeContainer'),
    stringFilter: document.getElementById('stringFilter'),
    stringsContainer: document.getElementById('stringsContainer'),
    stringsCount: document.getElementById('stringsCount'),
    diffContainer: document.getElementById('diffContainer'),

    integrityBadge: document.getElementById('integrityBadge'),
    statusSummary: document.getElementById('statusSummary'),
    perfMetric: document.getElementById('perfMetric'),
    toast: document.getElementById('toast')
  };

  let state = {
    fileName: 'adsiz.luau',
    formattedCode: '',
    formattedLines: [],
    analysis: null,
    highlightedLines: []
  };

  let debounceTimer = null;
  let toastTimer = null;

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  function updateInputGutter() {
    const val = el.inputCode.value;
    const lines = val ? val.split(/\r?\n/).length : 1;
    const cap = Math.min(lines, 15000);
    let nums = '';
    for (let i = 1; i <= cap; i++) nums += i + '\n';
    el.inputGutter.textContent = nums;
    el.inputStats.textContent = `${lines.toLocaleString('tr-TR')} satır · ${val.length.toLocaleString('tr-TR')} karakter`;
  }

  function getOptions() {
    const [indentType, indentSizeStr] = el.optIndent.value.split('-');
    const tblItems = parseInt(el.optTableThreshold.value, 10) || 4;
    return {
      passOpts: {
        decodeStrings: el.optDecodeStrings.checked,
        decodeStringChar: el.optDecodeStringChar.checked,
        normalizeStringCalls: el.optNormalizeStringCalls.checked,
        normalizeNumbers: el.optNormalizeNumbers.checked,
        simplifyIndex: el.optSimplifyIndex.checked,
        removeRedundantSemicolons: el.optRemoveSemicolons.checked,
        commentsMode: el.optComments.value,
        foldConstants: el.optFoldConstants.checked,
        renameObfuscatedLocals: el.optRenameLocals.checked
      },
      formatOpts: {
        indentType,
        indentSize: parseInt(indentSizeStr, 10) || 4,
        maxTableInlineItems: tblItems,
        maxTableInlineLength: tblItems * 16,
        blankLineBetweenFunctions: el.optBlankLines.checked
      }
    };
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function processCode() {
    const src = el.inputCode.value;
    updateInputGutter();

    if (!src.trim()) {
      state.formattedCode = '';
      state.formattedLines = [];
      state.analysis = null;
      state.highlightedLines = [];
      el.outputCodeView.innerHTML = '<div class="empty-state">Okunabilir çıktı burada görünecek.</div>';
      el.modulesContainer.innerHTML = '<div class="empty-state">Maui/Wax paketlenmiş Roblox dosyaları yüklendiğinde tüm gömülü ModuleScript\'ler burada listelenir.</div>';
      el.reportContainer.innerHTML = '<div class="empty-state">Kod işlendiğinde detaylı gizleme ve bütünlük raporu burada görünür.</div>';
      el.outlineContainer.innerHTML = '<div class="empty-state">Henüz fonksiyon veya tip tanımı bulunamadı.</div>';
      el.treeContainer.innerHTML = '<div class="empty-state">Kontrol akışı ve iç içe blok hiyerarşisi burada görünür.</div>';
      el.stringsContainer.innerHTML = '<div class="empty-state">Henüz dize sabiti bulunamadı.</div>';
      el.diffContainer.innerHTML = '<div class="empty-state">Orijinal ve okunabilir kod arasındaki farklar burada listelenir.</div>';
      el.modulesCount.textContent = '0';
      el.outlineCount.textContent = '0';
      el.stringsCount.textContent = '0';
      el.bundleSummaryBadge.textContent = '';
      el.integrityBadge.className = 'status-pill status-idle';
      el.integrityBadge.textContent = '⏳ Hazır';
      el.statusSummary.textContent = 'Bir Luau dosyası yükleyin veya örnek seçin.';
      el.perfMetric.textContent = '0 ms';
      return;
    }

    const t0 = performance.now();
    const { passOpts, formatOpts } = getOptions();

    const lexResult = Lexer.tokenize(src);
    const { tokens, stats } = Passes.runPasses(lexResult.tokens, passOpts);
    const formatted = Formatter.formatTokens(tokens, formatOpts);
    const analysis = Analyzer.analyzeCode(src, formatted, stats);
    const elapsed = (performance.now() - t0).toFixed(1);

    state.formattedCode = formatted;
    state.formattedLines = formatted.split('\n');
    state.analysis = analysis;
    state.highlightedLines = Analyzer.highlightLuauToLines(formatted);

    renderOutputCode();
    renderModules(analysis);
    renderReport(analysis);
    renderOutline(analysis);
    renderBlockTree(analysis.blockTree);
    renderStrings(analysis);
    renderDiff(src, formatted);

    if (analysis.integrity.ok) {
      el.integrityBadge.className = 'status-pill status-ok';
      el.integrityBadge.textContent = '✅ Güvenli — Bütünlük Doğrulandı';
    } else {
      el.integrityBadge.className = 'status-pill status-err';
      el.integrityBadge.textContent = '⚠️ Bütünlük Uyarısı';
    }

    const bundleInfo = analysis.bundle.isBundle ? ` · ${analysis.bundle.modules.length} modül` : '';
    el.statusSummary.textContent =
      `${analysis.metrics.inputLines} satır → ${analysis.metrics.outputLines.toLocaleString('tr-TR')} satır${bundleInfo} · ` +
      `Gizleme Skoru: ${analysis.obfuscationScore}/100`;
    el.perfMetric.textContent = `${elapsed} ms`;
  }

  function renderOutputCode() {
    const query = el.outputSearch.value.trim().toLowerCase();
    const rawLines = state.formattedLines;
    let matchCount = 0;

    const htmlParts = new Array(state.highlightedLines.length);
    for (let i = 0; i < state.highlightedLines.length; i++) {
      const lineNo = i + 1;
      const isHit = query && rawLines[i] && rawLines[i].toLowerCase().includes(query);
      if (isHit) matchCount++;
      htmlParts[i] =
        `<div class="code-line${isHit ? ' search-hit' : ''}" data-line="${lineNo}">` +
          `<span class="line-num">${lineNo}</span>` +
          `<span class="line-content">${state.highlightedLines[i] || ' '}</span>` +
        `</div>`;
    }

    el.outputCodeView.innerHTML = htmlParts.join('');
    el.searchMatchCount.textContent = query ? `${matchCount} eşleşme` : '';
  }

  function jumpToOutputLine(lineNo) {
    activateTab('code');
    const row = el.outputCodeView.querySelector(`.code-line[data-line="${lineNo}"]`);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      row.classList.add('highlight-flash');
      setTimeout(() => row.classList.remove('highlight-flash'), 1800);
    }
  }

  function renderModules(a) {
    const esc = Analyzer.escapeHtml;
    const mods = a.bundle && a.bundle.isBundle ? a.bundle.modules : [];
    el.modulesCount.textContent = String(mods.length);

    if (mods.length === 0) {
      el.bundleSummaryBadge.textContent = '';
      el.modulesContainer.innerHTML =
        '<div class="empty-state">Bu dosyada Maui/Wax tarzı gömülü modül arşivi tespit edilmedi. Tekil Luau dosyalarında "Kod Haritası" sekmesini kullanabilirsiniz.</div>';
      return;
    }

    el.bundleSummaryBadge.textContent = `${a.bundle.bundlerType} · ${mods.length} modül`;
    const q = el.moduleFilter.value.trim().toLowerCase();
    const filtered = mods.filter((m) => !q || m.path.toLowerCase().includes(q));

    if (filtered.length === 0) {
      el.modulesContainer.innerHTML = '<div class="empty-state">Filtreyle eşleşen modül bulunamadı.</div>';
      return;
    }

    el.modulesContainer.innerHTML = filtered.map((m) => {
      const lineCount = Math.max(1, m.endLine - m.startLine + 1);
      return `
        <div class="list-item" data-jump="${m.startLine}">
          <div class="list-item-main">
            <span class="kind-tag">#${m.id}</span>
            <span class="list-item-name" title="${esc(m.path)}">${esc(m.path)}</span>
          </div>
          <div class="list-item-actions">
            <span class="meta-text">Satır ${m.startLine}–${m.endLine} (${lineCount} satır)</span>
            <button class="btn-icon" type="button" data-dl-mod="${m.id}" title="Bu modülü ayrı .luau dosyası olarak indir">⬇️ İndir</button>
          </div>
        </div>
      `;
    }).join('');

    el.modulesContainer.querySelectorAll('[data-jump]').forEach((node) => {
      node.addEventListener('click', (e) => {
        if (e.target.closest('[data-dl-mod]')) return;
        jumpToOutputLine(parseInt(node.dataset.jump, 10));
      });
    });

    el.modulesContainer.querySelectorAll('[data-dl-mod]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = parseInt(btn.dataset.dlMod, 10);
        const mod = mods.find((m) => m.id === id);
        if (!mod) return;
        const header = `-- Modül #${mod.id}: ${mod.path} (${mod.className})\n-- Satır aralığı: ${mod.startLine}–${mod.endLine}\n\n`;
        const body = state.formattedLines.slice(mod.startLine - 1, mod.endLine).join('\n') + '\n';
        const safeName = mod.path.replace(/[^A-Za-z0-9_.-]+/g, '_') + '.luau';
        downloadBlob(header + body, safeName, 'text/plain;charset=utf-8');
        showToast(`"${safeName}" modülü indirildi.`);
      });
    });
  }

  function renderReport(a) {
    const esc = Analyzer.escapeHtml;
    const ps = a.passStats;

    const integrityHtml = a.integrity.ok
      ? `<div class="chip safe">✅ Tüm bloklar (${a.integrity.balance.blockOpen} açılan / ${a.integrity.balance.blockClose} kapanan), parantezler ve direktifler %100 korundu.</div>`
      : `<div class="chip danger">⚠️ ${a.integrity.issues.map(esc).join(' · ')}</div>`;

    const signalsHtml = a.signals.length > 0
      ? a.signals.map((s) => `
          <div class="signal-item ${s.level}">
            <strong>${esc(s.title)}</strong>
            <span>${esc(s.detail)}</span>
          </div>
        `).join('')
      : `<div class="meta-text">Belirgin bir gizleme (obfuscation) izi tespit edilmedi.</div>`;

    const servicesHtml = a.robloxServices.length > 0
      ? a.robloxServices.map((s) => `<span class="chip">${esc(s)}</span>`).join('')
      : `<span class="meta-text">GetService çağrısı tespit edilmedi.</span>`;

    const suspHtml = a.suspiciousCalls.length > 0
      ? a.suspiciousCalls.map((s) => `<span class="chip danger">${esc(s)}</span>`).join('')
      : `<span class="chip safe">Şüpheli dinamik çalıştırma çağrısı yok</span>`;

    const directivesHtml = a.integrity.directivesPreserved.length > 0
      ? a.integrity.directivesPreserved.map((d) => `<span class="chip">${esc(d)}</span>`).join('')
      : `<span class="meta-text">Direktif yok (--!strict / --!native)</span>`;

    el.reportContainer.innerHTML = `
      <div class="card">
        <h3>Sözdizimi &amp; Bütünlük Doğrulaması</h3>
        ${integrityHtml}
      </div>

      <div class="card">
        <h3>
          <span>Gizleme / Karmaşıklık Skoru</span>
          <span>${a.obfuscationScore} / 100 — ${esc(a.levelLabel)}</span>
        </h3>
        <div class="score-bar-wrap">
          <div class="score-bar ${a.levelClass}" style="width: ${Math.max(4, a.obfuscationScore)}%"></div>
        </div>
        ${signalsHtml}
      </div>

      <div class="card">
        <h3>Uygulanan Güvenli Dönüşümler</h3>
        <div class="kpi-row">
          <div class="kpi-box"><div class="kpi-val">${ps.stringsDecoded || 0}</div><div class="kpi-lbl">Escape Çözülen</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.stringCharDecoded || 0}</div><div class="kpi-lbl">string.char Çözülen</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.stringCallsNormalized || 0}</div><div class="kpi-lbl">Parantezlenen Çağrı</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.numbersNormalized || 0}</div><div class="kpi-lbl">Normalleşen Sayı</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.indexesSimplified || 0}</div><div class="kpi-lbl">Sadeleşen İndeks</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.semicolonsRemoved || 0}</div><div class="kpi-lbl">Temizlenen ;</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.constantsFolded || 0}</div><div class="kpi-lbl">Katlanan Sabit</div></div>
          <div class="kpi-box"><div class="kpi-val">${ps.localsRenamed || 0}</div><div class="kpi-lbl">Düzenlenen Değişken</div></div>
        </div>
      </div>

      <div class="card">
        <h3>Roblox Servisleri &amp; Direktifler</h3>
        <div style="margin-bottom: 10px;">
          <div class="meta-text" style="margin-bottom:6px;">Kullanılan Servisler (GetService):</div>
          <div class="chip-list">${servicesHtml}</div>
        </div>
        <div style="margin-bottom: 10px;">
          <div class="meta-text" style="margin-bottom:6px;">Dinamik / Hassas Çağrılar:</div>
          <div class="chip-list">${suspHtml}</div>
        </div>
        <div>
          <div class="meta-text" style="margin-bottom:6px;">Korunan Luau Direktifleri:</div>
          <div class="chip-list">${directivesHtml}</div>
        </div>
      </div>
    `;
  }

  function renderOutline(a) {
    const esc = Analyzer.escapeHtml;
    el.outlineCount.textContent = String(a.outline.length);

    let html = '';
    if (a.outline.length === 0) {
      html += '<div class="empty-state">Fonksiyon veya Luau tip tanımı bulunamadı.</div>';
    } else {
      html += a.outline.slice(0, 600).map((item) => {
        const isType = item.kind.includes('type');
        const tagText =
          item.kind === 'local-function' ? 'local fn' :
          item.kind === 'function' ? 'function' :
          item.kind === 'assigned-function' ? 'fn =' :
          item.kind === 'export-type' ? 'export type' : 'type';
        return `
          <div class="list-item" data-jump="${item.line}">
            <div class="list-item-main">
              <span class="kind-tag${isType ? ' type' : ''}">${tagText}</span>
              <span class="list-item-name">${esc(item.name)}</span>
            </div>
            <span class="meta-text">Satır ${item.line}</span>
          </div>
        `;
      }).join('');
    }

    if (a.passStats.renameMap && a.passStats.renameMap.length > 0) {
      html += `<div class="section-title" style="margin:14px 4px 6px;">Yeniden Adlandırılan Yerel Değişkenler (${a.passStats.renameMap.length})</div>`;
      html += a.passStats.renameMap.map((r) => `
        <div class="list-item">
          <div class="list-item-main">
            <span class="kind-tag decoded">${esc(r.kind)}</span>
            <span class="list-item-name">${esc(r.from)} → <strong>${esc(r.to)}</strong></span>
          </div>
          <span class="meta-text">Girdi #${r.line}</span>
        </div>
      `).join('');
    }

    el.outlineContainer.innerHTML = html;
    el.outlineContainer.querySelectorAll('[data-jump]').forEach((node) => {
      node.addEventListener('click', () => jumpToOutputLine(parseInt(node.dataset.jump, 10)));
    });
  }

  function renderBlockTree(rootNode) {
    const esc = Analyzer.escapeHtml;
    if (!rootNode || !rootNode.children || rootNode.children.length === 0) {
      el.treeContainer.innerHTML = '<div class="empty-state">İç içe kontrol bloğu (function, if, while, for, repeat) bulunamadı.</div>';
      return;
    }

    const rows = [];
    const maxNodes = 600;
    function walk(node, depth) {
      if (rows.length >= maxNodes) return;
      const pad = Math.min(depth, 8) * 16;
      const range = node.endLine ? `Satır ${node.line}–${node.endLine}` : `Satır ${node.line}`;
      rows.push(`
        <div class="list-item" data-jump="${node.line}" style="margin-left:${pad}px;">
          <div class="list-item-main">
            <span class="kind-tag${node.kind === 'function' ? '' : ' type'}">${esc(node.kind)}</span>
            <span class="list-item-name">${esc(node.label)}</span>
          </div>
          <span class="meta-text">${range}</span>
        </div>
      `);
      for (let i = 0; i < node.children.length; i++) walk(node.children[i], depth + 1);
    }

    for (let i = 0; i < rootNode.children.length; i++) walk(rootNode.children[i], 0);
    if (rows.length >= maxNodes) {
      rows.push(`<div class="empty-state">Performans için ilk ${maxNodes} blok düğümü gösteriliyor.</div>`);
    }

    el.treeContainer.innerHTML = rows.join('');
    el.treeContainer.querySelectorAll('[data-jump]').forEach((node) => {
      node.addEventListener('click', () => jumpToOutputLine(parseInt(node.dataset.jump, 10)));
    });
  }

  function renderStrings(a) {
    const esc = Analyzer.escapeHtml;
    const q = el.stringFilter.value.trim().toLowerCase();
    el.stringsCount.textContent = String(a.extractedStrings.length);

    let html = '';
    if (a.urls.length > 0) {
      html += `<div class="section-title" style="margin:2px 4px 6px;">Tespit Edilen URL'ler (${a.urls.length})</div>`;
      html += a.urls.map((u) => `
        <div class="list-item">
          <div class="list-item-main">
            <span class="kind-tag">URL</span>
            <span class="list-item-name">${esc(u)}</span>
          </div>
        </div>
      `).join('');
    }

    const filtered = a.extractedStrings.filter((s) => !q || s.value.toLowerCase().includes(q));
    if (filtered.length === 0) {
      html += '<div class="empty-state">Eşleşen dize sabiti bulunamadı.</div>';
    } else {
      html += `<div class="section-title" style="margin:10px 4px 6px;">Dize Sabitleri (${filtered.length.toLocaleString('tr-TR')})</div>`;
      html += filtered.slice(0, 500).map((s) => `
        <div class="list-item" data-jump="${s.line}">
          <div class="list-item-main">
            <span class="kind-tag${s.wasDecoded ? ' decoded' : ''}">${s.wasDecoded ? 'çözüldü' : s.subtype}</span>
            <span class="list-item-name">"${esc(s.value)}"</span>
          </div>
          <span class="meta-text">Satır ${s.line}</span>
        </div>
      `).join('');
    }

    el.stringsContainer.innerHTML = html;
    el.stringsContainer.querySelectorAll('[data-jump]').forEach((node) => {
      node.addEventListener('click', () => jumpToOutputLine(parseInt(node.dataset.jump, 10)));
    });
  }

  function renderDiff(oldText, newText) {
    const esc = Analyzer.escapeHtml;
    const diff = Analyzer.computeLineDiff(oldText, newText);
    const maxRender = 900;
    const slice = diff.slice(0, maxRender);

    let html = slice.map((d) => {
      const sign = d.type === 'add' ? '+' : d.type === 'del' ? '-' : ' ';
      return `
        <div class="diff-line ${d.type}">
          <span class="diff-ln">${d.oldLine || ''}</span>
          <span class="diff-ln">${d.newLine || ''}</span>
          <span class="diff-sign">${sign}</span>
          <span>${esc(d.text.length > 400 ? d.text.slice(0, 400) + ' …' : d.text)}</span>
        </div>
      `;
    }).join('');

    if (diff.length > maxRender) {
      html += `<div class="empty-state">Performans için ilk ${maxRender} fark satırı gösteriliyor (toplam ${diff.length.toLocaleString('tr-TR')} satır).</div>`;
    }
    el.diffContainer.innerHTML = html;
  }

  function activateTab(tabName) {
    document.querySelectorAll('.tab').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-' + tabName);
    });
  }

  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      state.fileName = file.name;
      el.inputFileName.textContent = file.name;
      el.inputCode.value = String(e.target.result || '');
      processCode();
      showToast(`"${file.name}" yüklendi ve okunabilir hale getirildi.`);
    };
    reader.readAsText(file, 'utf-8');
  }

  function scheduleProcess() {
    updateInputGutter();
    if (!el.optAutoRun.checked) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(processCode, el.inputCode.value.length > 50000 ? 450 : 180);
  }

  el.inputCode.addEventListener('input', scheduleProcess);
  el.inputCode.addEventListener('scroll', () => { el.inputGutter.scrollTop = el.inputCode.scrollTop; });

  el.inputCode.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      processCode();
      showToast('Kod yeniden biçimlendirildi.');
    }
  });

  el.runBtn.addEventListener('click', () => {
    processCode();
    showToast('İşlem tamamlandı.');
  });

  [
    el.optDecodeStrings, el.optDecodeStringChar, el.optNormalizeStringCalls,
    el.optNormalizeNumbers, el.optSimplifyIndex, el.optRemoveSemicolons,
    el.optFoldConstants, el.optRenameLocals, el.optIndent, el.optComments,
    el.optTableThreshold, el.optBlankLines
  ].forEach((ctrl) => ctrl.addEventListener('change', processCode));

  [el.fileInput, el.fileInputInline].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        loadFile(e.target.files[0]);
        e.target.value = '';
      }
    });
  });

  el.sampleSelect.addEventListener('change', () => {
    const key = el.sampleSelect.value;
    if (!key || !Samples[key]) return;
    state.fileName = key + '_ornek.luau';
    el.inputFileName.textContent = state.fileName;
    el.inputCode.value = Samples[key].code;
    processCode();
    showToast(`Örnek yüklendi: ${Samples[key].name}`);
    el.sampleSelect.value = '';
  });

  el.toggleSidebarBtn.addEventListener('click', () => el.sidebar.classList.toggle('collapsed'));

  el.themeToggleBtn.addEventListener('click', () => {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    el.themeToggleBtn.textContent = next === 'dark' ? '🌙 Tema' : '☀️ Tema';
    try { localStorage.setItem('luau-studio-theme', next); } catch (_) {}
  });

  el.pasteBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      el.inputCode.value = text;
      processCode();
      showToast('Panodan yapıştırıldı.');
    } catch (_) {
      showToast('Pano izni alınamadı, Ctrl+V ile yapıştırabilirsiniz.');
    }
  });

  el.clearBtn.addEventListener('click', () => {
    el.inputCode.value = '';
    state.fileName = 'adsiz.luau';
    el.inputFileName.textContent = state.fileName;
    processCode();
  });

  el.wrapToggleBtn.addEventListener('click', () => el.outputCodeView.classList.toggle('wrap-lines'));

  el.copyBtn.addEventListener('click', async () => {
    if (!state.formattedCode) return showToast('Kopyalanacak çıktı yok.');
    try {
      await navigator.clipboard.writeText(state.formattedCode);
      showToast('Okunabilir Luau kodu panoya kopyalandı.');
    } catch (_) {
      showToast('Kopyalama başarısız.');
    }
  });

  el.downloadBtn.addEventListener('click', () => {
    if (!state.formattedCode) return showToast('İndirilecek çıktı yok.');
    const base = state.fileName.replace(/\.(luau|lua|txt)$/i, '');
    const outName = base + '_readable.luau';
    downloadBlob(state.formattedCode, outName, 'text/plain;charset=utf-8');
    showToast(`"${outName}" indirildi.`);
  });

  el.exportReportBtn.addEventListener('click', () => {
    if (!state.analysis) return showToast('Dışa aktarılacak analiz yok.');
    const base = state.fileName.replace(/\.(luau|lua|txt)$/i, '');
    const outName = base + '_analiz_raporu.json';
    downloadBlob(JSON.stringify(state.analysis, null, 2), outName, 'application/json;charset=utf-8');
    showToast(`"${outName}" indirildi.`);
  });

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  el.outputSearch.addEventListener('input', renderOutputCode);
  el.moduleFilter.addEventListener('input', () => { if (state.analysis) renderModules(state.analysis); });
  el.stringFilter.addEventListener('input', () => { if (state.analysis) renderStrings(state.analysis); });

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    el.dropOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.dropOverlay.classList.add('hidden');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dropOverlay.classList.add('hidden');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      loadFile(e.dataTransfer.files[0]);
    }
  });

  try {
    const saved = localStorage.getItem('luau-studio-theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
      el.themeToggleBtn.textContent = saved === 'dark' ? '🌙 Tema' : '☀️ Tema';
    }
  } catch (_) {}

  el.inputCode.value = Samples.obfuscated.code;
  state.fileName = 'obfuscated_demo.luau';
  el.inputFileName.textContent = state.fileName;
  processCode();
})();
