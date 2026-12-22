// Moodle XML Quiz Preview – Webview-Renderer
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  const ui = {
    showAnswers: saved.showAnswers,
    showFeedback: saved.showFeedback,
    filter: saved.filter || '',
  };
  let current = { text: '', fileName: '', baseUri: '' };
  let lastGoodHtml = '';

  const root = document.getElementById('root');

  const TYPE_LABELS = {
    multichoice: 'Multiple Choice',
    truefalse: 'Wahr/Falsch',
    shortanswer: 'Kurzantwort',
    numerical: 'Numerisch',
    essay: 'Freitext',
    matching: 'Zuordnung',
    ddmatch: 'Drag & Drop Zuordnung',
    cloze: 'Lückentext (Cloze)',
    multianswer: 'Lückentext (Cloze)',
    description: 'Beschreibung',
    ddwtos: 'Drag & Drop in Text',
    gapselect: 'Lückenauswahl',
    calculated: 'Berechnet',
    calculatedsimple: 'Einfach berechnet',
    calculatedmulti: 'Berechnet (Multiple Choice)',
    randomsamatch: 'Zufällige Kurzantwort-Zuordnung',
    random: 'Zufallsfrage',
    ordering: 'Anordnung',
    ddimageortext: 'Drag & Drop auf Bild',
    ddmarker: 'Drag & Drop Markierungen',
  };

  // ---------- Nachrichten ----------
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m && m.type === 'sync') { syncTo(m.mode, m.line); return; }
    if (!m || m.type !== 'update') return;
    if (m.config) {
      if (ui.showAnswers === undefined) ui.showAnswers = m.config.showAnswers;
      if (ui.showFeedback === undefined) ui.showFeedback = m.config.showFeedback;
    }
    const otherDoc = m.docId !== current.docId;
    current = m;
    if (otherDoc) { activeLine = -1; lastPosition = null; lastGoodHtml = ''; }
    render(otherDoc);
  });

  function persist() {
    vscode.setState({ showAnswers: ui.showAnswers, showFeedback: ui.showFeedback, filter: ui.filter });
  }

  // ---------- Helfer ----------
  const kids = (el, name) => (el ? Array.from(el.children).filter((c) => c.nodeName === name) : []);
  const kid = (el, name) => kids(el, name)[0] || null;
  const textOf = (el) => {
    const t = kid(el, 'text');
    return t ? t.textContent : '';
  };
  const val = (el, name) => {
    const c = kid(el, name);
    return c ? c.textContent.trim() : '';
  };
  const has = (el, name) => !!kid(el, name);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function stripTags(html) {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d.textContent || '';
  }

  function fmtNum(n) {
    return (Math.round(n * 1000) / 1000).toString().replace('.', ',');
  }

  function fmtFrac(f) {
    if (isNaN(f)) return '';
    return (f > 0 ? '+' : '') + fmtNum(f) + ' %';
  }

  function fracClass(f, multi) {
    if (f >= 100 || (multi && f > 0)) return 'correct';
    if (f > 0) return 'partial';
    return 'wrong';
  }

  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', mp3: 'audio/mpeg', mp4: 'video/mp4', pdf: 'application/pdf' };

  function fileMap(q) {
    const map = {};
    q.querySelectorAll('file').forEach((f) => {
      const name = f.getAttribute('name');
      if (!name) return;
      const ext = (name.split('.').pop() || '').toLowerCase();
      map[name] = `data:${MIME[ext] || 'application/octet-stream'};base64,${f.textContent.replace(/\s+/g, '')}`;
    });
    return map;
  }

  function resolveSrc(src, ctx) {
    if (!src) return src;
    const m = src.match(/^@@PLUGINFILE@@\/(.*)$/);
    if (m) {
      let name = m[1];
      try { name = decodeURIComponent(name); } catch (e) { /* ignore */ }
      name = name.split('/').pop();
      return ctx.files[name] || null;
    }
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) return src;
    return current.baseUri ? current.baseUri.replace(/\/$/, '') + '/' + src.replace(/^\.?\//, '') : src;
  }

  // erlaubte URL-Formen: relative Pfade, http(s), mailto, Anker, eingebettete Dateien
  const SAFE_URL = /^\s*(https?:|mailto:|#|@@PLUGINFILE@@|data:(image|audio|video)\/|[^:]*$)/i;

  function sanitize(html, ctx) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('script,iframe,object,embed,link,meta,base,form').forEach((n) => n.remove());
    tpl.content.querySelectorAll('*').forEach((n) => {
      for (const a of Array.from(n.attributes)) {
        if (/^on/i.test(a.name)) n.removeAttribute(a.name);
        else if ((a.name === 'href' || a.name === 'src') && !SAFE_URL.test(a.value)) n.removeAttribute(a.name);
      }
      if (n.tagName === 'IMG' || n.tagName === 'SOURCE' || n.tagName === 'AUDIO' || n.tagName === 'VIDEO') {
        const src = n.getAttribute('src');
        if (src) {
          const r = resolveSrc(src, ctx);
          if (r) n.setAttribute('src', r);
          else {
            const ph = document.createElement('span');
            ph.className = 'missing-img';
            ph.textContent = '🖼 Bild fehlt: ' + src.replace('@@PLUGINFILE@@/', '');
            n.replaceWith(ph);
          }
        }
      }
      if (n.tagName === 'A') {
        const href = n.getAttribute('href') || '';
        n.setAttribute('title', href);
        if (href.startsWith('@@PLUGINFILE@@')) {
          const r = resolveSrc(href, ctx);
          if (r) n.setAttribute('href', r);
        }
      }
    });
    return tpl.innerHTML;
  }

  /** Text-Container (questiontext, answer, feedback …) als sicheres HTML */
  function rich(container, ctx, transform) {
    if (!container) return '';
    let raw = textOf(container);
    const fmt = container.getAttribute('format') || 'html';
    const isHtml = fmt === 'html' || (fmt === 'moodle_auto_format' && /<[a-z][\s\S]*>/i.test(raw));
    if (!isHtml) raw = esc(raw).replace(/\r?\n/g, '<br>');
    if (transform) raw = transform(raw);
    return sanitize(raw, ctx);
  }

  function feedbackBox(container, ctx, cls) {
    if (!ui.showFeedback || !container) return '';
    const html = rich(container, ctx);
    if (!stripTags(html).trim() && !/<img/i.test(html)) return '';
    return `<div class="fb ${cls || ''}">${html}</div>`;
  }

  function numLabel(style, i) {
    switch (style) {
      case 'none': return '';
      case 'ABCD': return String.fromCharCode(65 + i) + '.';
      case '123': return (i + 1) + '.';
      case 'iii': return roman(i + 1).toLowerCase() + '.';
      case 'IIII': return roman(i + 1) + '.';
      default: return String.fromCharCode(97 + i) + '.';
    }
  }

  function roman(n) {
    const map = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
    return s;
  }

  function cleanCategory(path) {
    return path
      .replace(/^\$(course|module|system|coursecategory|cat)\$\/?/, '')
      .replace(/^top\/?/, '')
      .split('/')
      .filter(Boolean)
      .map((p) => p.replace(/\/\//g, '/'));
  }

  /** Zeilennummern der <question>-Elemente im Quelltext (Kommentare/CDATA übersprungen) */
  function questionLines(text) {
    const lines = [];
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<question\b/g;
    let m, line = 0, pos = 0;
    while ((m = re.exec(text))) {
      if (m[0] !== '<question') continue;
      for (let i = pos; i < m.index; i++) if (text.charCodeAt(i) === 10) line++;
      pos = m.index;
      lines.push(line);
    }
    return lines;
  }

  // ---------- Fragetypen ----------
  function renderChoices(q, ctx, multi, answers) {
    answers = answers || kids(q, 'answer');
    const numbering = val(q, 'answernumbering') || 'abc';
    const items = answers.map((a, i) => {
      const f = parseFloat(a.getAttribute('fraction') || '0');
      const show = ui.showAnswers;
      const cls = show ? fracClass(f, multi) : '';
      const checked = show && f > 0 ? ' checked' : '';
      return `<li class="${cls}">
        <span class="marker ${multi ? 'checkbox' : 'radio'}${checked}"></span>
        <span class="lbl">${numLabel(numbering, i)}</span>
        <div class="atext">${a._label != null ? esc(a._label) : rich(a, ctx)}</div>
        ${show ? `<span class="frac ${cls}">${fmtFrac(f)}</span>` : ''}
        ${feedbackBox(kid(a, 'feedback'), ctx)}
      </li>`;
    });
    const hint = multi ? 'Eine oder mehrere Antworten' : 'Eine Antwort';
    const meta = [hint];
    if (val(q, 'shuffleanswers') === 'true' || val(q, 'shuffleanswers') === '1') meta.push('Antworten gemischt');
    return `<div class="subtle">${meta.join(' · ')}</div><ul class="choices">${items.join('')}</ul>`;
  }

  function renderAnswerTable(q, ctx, cols) {
    const answers = kids(q, 'answer');
    if (!ui.showAnswers) return '<div class="fake-input"></div>';
    const head = cols.map((c) => `<th>${c.label}</th>`).join('');
    const rows = answers.map((a) => {
      const f = parseFloat(a.getAttribute('fraction') || '0');
      return `<tr class="${fracClass(f)}">${cols.map((c) => `<td>${c.cell(a, f)}</td>`).join('')}</tr>`;
    }).join('');
    return `<table class="answers"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  const fbCell = (ctx) => (a) => (ui.showFeedback ? rich(kid(a, 'feedback'), ctx) : '');
  const fracCell = (a, f) => `<span class="frac ${fracClass(f)}">${fmtFrac(f)}</span>`;

  function renderShortanswer(q, ctx) {
    const cs = val(q, 'usecase') === '1';
    const cols = [
      { label: 'Akzeptierte Antwort', cell: (a) => `<code>${esc(textOf(a))}</code>` },
      { label: 'Bewertung', cell: fracCell },
    ];
    if (ui.showFeedback) cols.push({ label: 'Feedback', cell: fbCell(ctx) });
    return `<div class="subtle">Groß-/Kleinschreibung ${cs ? 'wird beachtet' : 'egal'} · <code>*</code> = Platzhalter</div>` +
      renderAnswerTable(q, ctx, cols);
  }

  function renderNumerical(q, ctx) {
    const cols = [
      { label: 'Antwort', cell: (a) => `<code>${esc(textOf(a))}</code>` },
      { label: 'Toleranz', cell: (a) => { const t = val(a, 'tolerance'); return t && parseFloat(t) !== 0 ? '± ' + esc(t) : '–'; } },
      { label: 'Bewertung', cell: fracCell },
    ];
    if (ui.showFeedback) cols.push({ label: 'Feedback', cell: fbCell(ctx) });
    let html = renderAnswerTable(q, ctx, cols);
    const units = kid(q, 'units');
    if (units) {
      const list = kids(units, 'unit').map((u) => `<code>${esc(val(u, 'unit_name'))}</code> (×${esc(val(u, 'multiplier') || '1')})`);
      if (list.length) html += `<div class="subtle">Einheiten: ${list.join(', ')}</div>`;
    }
    return html;
  }

  function renderEssay(q, ctx) {
    const fmt = val(q, 'responseformat') || 'editor';
    const lines = parseInt(val(q, 'responsefieldlines') || '10', 10);
    const attachments = parseInt(val(q, 'attachments') || '0', 10);
    const template = textOf(kid(q, 'responsetemplate'));
    const meta = [];
    const fmtNames = { editor: 'HTML-Editor', editorfilepicker: 'HTML-Editor mit Dateiauswahl', plain: 'Nur Text', monospaced: 'Text (Festbreitenschrift)', noinline: 'Kein Online-Text' };
    meta.push('Format: ' + (fmtNames[fmt] || fmt));
    if (attachments) meta.push(`Anhänge: ${attachments < 0 ? 'unbegrenzt' : attachments}`);
    const minW = val(q, 'minwordlimit'), maxW = val(q, 'maxwordlimit');
    if (minW || maxW) meta.push(`Wörter: ${minW || 0}–${maxW || '∞'}`);
    let html = `<div class="subtle">${esc(meta.join(' · '))}</div>`;
    if (fmt !== 'noinline') {
      html += `<div class="fake-textarea ${fmt === 'monospaced' ? 'mono' : ''}" style="min-height:${Math.min(lines, 20) * 1.3}em">${template ? esc(stripTags(template)) : ''}</div>`;
    }
    const grader = kid(q, 'graderinfo');
    if (ui.showAnswers && grader && stripTags(textOf(grader)).trim()) {
      html += `<div class="box info"><div class="box-title">Informationen für Bewertende</div>${rich(grader, ctx)}</div>`;
    }
    return html;
  }

  function renderMatching(q, ctx) {
    const subs = kids(q, 'subquestion');
    const pairs = [], distractors = [];
    subs.forEach((s) => {
      const qt = stripTags(textOf(s)).trim();
      const ans = textOf(kid(s, 'answer'));
      if (!qt) distractors.push(ans);
      else pairs.push({ s, ans });
    });
    const rows = pairs.map(({ s, ans }) => `<tr>
      <td class="m-q">${rich(s, ctx)}</td>
      <td class="m-arrow">→</td>
      <td><span class="fake-select ${ui.showAnswers ? 'correct' : ''}">${ui.showAnswers ? esc(stripTags(ans)) : 'Auswählen …'}</span></td>
    </tr>`).join('');
    let html = `<table class="matching">${rows}</table>`;
    if (ui.showAnswers && distractors.length) {
      html += `<div class="subtle">Zusätzliche falsche Antworten: ${distractors.map((d) => `<span class="chip wrong">${esc(stripTags(d))}</span>`).join(' ')}</div>`;
    }
    return html;
  }

  function renderOrdering(q, ctx) {
    const answers = kids(q, 'answer');
    let items = answers.map((a, i) => ({ a, i }));
    if (!ui.showAnswers) items = items.slice().sort((x, y) => (hash(textOf(x.a)) - hash(textOf(y.a))));
    return `<div class="subtle">${ui.showAnswers ? 'Richtige Reihenfolge' : 'Elemente in die richtige Reihenfolge bringen'}</div>
      <ol class="ordering">${items.map(({ a }) => `<li><span class="grip">⋮⋮</span>${rich(a, ctx)}</li>`).join('')}</ol>`;
  }

  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  /** ddwtos & gapselect: [[n]] im Fragetext */
  function gapTransform(q, choiceTag) {
    const choices = kids(q, choiceTag).map((c) => ({ text: textOf(c), group: val(c, 'group') || '1' }));
    const transform = (html) => html.replace(/\[\[(\d+)\]\]/g, (_, n) => {
      const c = choices[parseInt(n, 10) - 1];
      if (!c) return `<span class="gap missing">[[${n}]]?</span>`;
      const inner = ui.showAnswers ? esc(stripTags(c.text)) : '&nbsp;';
      return `<span class="gap g${esc(c.group)} ${choiceTag === 'selectoption' ? 'select' : ''}" title="Lücke ${n}">${inner}</span>`;
    });
    return { choices, transform };
  }

  function renderChoicePool(choices, label) {
    const groups = {};
    choices.forEach((c, i) => { (groups[c.group] = groups[c.group] || []).push({ ...c, i }); });
    return `<div class="pool"><div class="subtle">${label}</div>` + Object.keys(groups).sort().map((g) =>
      `<div class="pool-group">${Object.keys(groups).length > 1 ? `<span class="pool-label">Gruppe ${esc(g)}</span>` : ''}${groups[g].map((c) => `<span class="gap g${esc(g)}" title="Auswahl ${c.i + 1}">${esc(stripTags(c.text))}</span>`).join('')}</div>`
    ).join('') + '</div>';
  }

  function renderCalculated(q, ctx, multi) {
    let html = '';
    if (multi) {
      html += renderChoices(q, ctx, val(q, 'single') === 'false');
    } else {
      const cols = [
        { label: 'Formel', cell: (a) => `<code>${esc(textOf(a))}</code>` },
        { label: 'Toleranz', cell: (a) => { const t = val(a, 'tolerance'); const tt = { '1': 'relativ', '2': 'nominal', '3': 'geometrisch' }[val(a, 'tolerancetype')] || ''; return t ? `± ${esc(t)} ${tt}` : '–'; } },
        { label: 'Bewertung', cell: fracCell },
      ];
      html += renderAnswerTable(q, ctx, cols);
    }
    const defs = kid(q, 'dataset_definitions');
    if (defs && ui.showAnswers) {
      const rows = kids(defs, 'dataset_definition').map((d) => {
        const name = val(d, 'name');
        const min = val(kid(d, 'minimum'), 'text') || textOf(kid(d, 'minimum'));
        const max = val(kid(d, 'maximum'), 'text') || textOf(kid(d, 'maximum'));
        const items = Array.from(d.querySelectorAll('dataset_item')).map((it) => val(it, 'value'));
        const preview = items.slice(0, 8).join(', ') + (items.length > 8 ? ' …' : '');
        return `<tr><td><code>{${esc(name)}}</code></td><td>${esc(min)} – ${esc(max)}</td><td>${items.length}</td><td class="subtle">${esc(preview)}</td></tr>`;
      }).join('');
      if (rows) html += `<table class="answers"><thead><tr><th>Platzhalter</th><th>Bereich</th><th>Werte</th><th>Beispiele</th></tr></thead><tbody>${rows}</tbody></table>`;
    }
    return html;
  }

  // ---------- Cloze ----------
  function splitUnescaped(s, sep) {
    const parts = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length) { cur += ch + s[i + 1]; i++; continue; }
      if (ch === sep) { parts.push(cur); cur = ''; continue; }
      cur += ch;
    }
    parts.push(cur);
    return parts;
  }

  const unescCloze = (s) => s.replace(/\\([~#}{=%\\/"*])/g, '$1');

  function parseClozeAnswer(s) {
    let frac = 0, rest = s.trim();
    if (rest.startsWith('=')) { frac = 100; rest = rest.slice(1); }
    else {
      const m = rest.match(/^%(-?\d+(?:[.,]\d+)?)%/);
      if (m) { frac = parseFloat(m[1].replace(',', '.')); rest = rest.slice(m[0].length); }
    }
    const parts = splitUnescaped(rest, '#');
    return { frac, text: unescCloze(parts[0]), feedback: unescCloze(parts.slice(1).join('#')) };
  }

  const CLOZE_KIND = {
    MULTICHOICE: 'select', MC: 'select', MULTICHOICE_S: 'select', MCS: 'select',
    MULTICHOICE_V: 'radio-v', MCV: 'radio-v', MULTICHOICE_VS: 'radio-v', MCVS: 'radio-v',
    MULTICHOICE_H: 'radio-h', MCH: 'radio-h', MULTICHOICE_HS: 'radio-h', MCHS: 'radio-h',
    MULTIRESPONSE: 'check-v', MR: 'check-v', MULTIRESPONSE_S: 'check-v', MRS: 'check-v',
    MULTIRESPONSE_H: 'check-h', MRH: 'check-h', MULTIRESPONSE_HS: 'check-h', MRHS: 'check-h',
    SHORTANSWER: 'text', SA: 'text', MW: 'text',
    SHORTANSWER_C: 'text-cs', SAC: 'text-cs', MWC: 'text-cs',
    NUMERICAL: 'num', NM: 'num',
  };

  function renderCloze(weight, type, body, n) {
    const kind = CLOZE_KIND[type] || 'text';
    const answers = splitUnescaped(body, '~').filter((s) => s.trim() !== '').map(parseClozeAnswer);
    const best = answers.reduce((b, a) => (a.frac > (b ? b.frac : -Infinity) ? a : b), null);
    const tip = answers.map((a) => `${fmtFrac(a.frac)}  ${stripTags(a.text)}${a.feedback ? '  — ' + stripTags(a.feedback) : ''}`).join('\n');
    const title = ui.showAnswers ? ` title="${esc(`Lücke ${n} (${type})\n${tip}`)}"` : ` title="Lücke ${n} (${type})"`;
    const w = weight !== '1' ? `<sup class="cz-w" title="Gewichtung">×${esc(weight)}</sup>` : '';
    const data = esc(JSON.stringify(answers.map((a) => ({ f: a.frac, t: stripTags(a.text) }))));

    if (kind === 'select') {
      const opts = answers.map((a, i) => `<option value="${i}" data-f="${a.frac}"${ui.showAnswers && a === best ? ' selected' : ''}>${esc(stripTags(a.text))}</option>`).join('');
      return `<span class="cz"${title}><select class="cz-select ${ui.showAnswers && best ? fracClass(best.frac) : ''}"><option value="" data-f=""></option>${opts}</select>${w}</span>`;
    }
    if (kind.startsWith('radio') || kind.startsWith('check')) {
      const multi = kind.startsWith('check');
      const items = answers.map((a) => {
        const on = ui.showAnswers && (multi ? a.frac > 0 : a === best);
        return `<span class="cz-opt ${ui.showAnswers ? fracClass(a.frac, multi) : ''}"><span class="marker ${multi ? 'checkbox' : 'radio'}${on ? ' checked' : ''}"></span>${esc(stripTags(a.text))}</span>`;
      }).join('');
      return `<span class="cz cz-list ${kind.endsWith('h') ? 'horiz' : 'vert'}"${title}>${items}${w}</span>`;
    }
    const shown = (a) => { const t = stripTags(a.text); return kind === 'num' ? t.split(':')[0] : t; };
    const value = ui.showAnswers && best ? shown(best) : '';
    const size = Math.max(6, Math.min(40, ...answers.map((a) => shown(a).length + 2)));
    return `<span class="cz"${title}><input class="cz-input ${ui.showAnswers && best ? fracClass(best.frac) : ''}" data-kind="${kind}" data-answers="${data}" size="${size}" value="${esc(value)}">${w}</span>`;
  }

  function clozeTransform(html) {
    let out = '', i = 0, n = 0;
    const re = /\{(\d*):([A-Za-z_]+):/g;
    for (;;) {
      re.lastIndex = i;
      const m = re.exec(html);
      if (!m) { out += html.slice(i); break; }
      let j = m.index + m[0].length, body = '';
      while (j < html.length) {
        const ch = html[j];
        if (ch === '\\' && j + 1 < html.length) { body += ch + html[j + 1]; j += 2; continue; }
        if (ch === '}') break;
        body += ch; j++;
      }
      if (j >= html.length) { out += html.slice(i); break; }
      out += html.slice(i, m.index) + renderCloze(m[1] || '1', m[2].toUpperCase(), body, ++n);
      i = j + 1;
    }
    return out;
  }

  function evalInput(input) {
    let answers;
    try { answers = JSON.parse(input.dataset.answers || '[]'); } catch (e) { answers = []; }
    const v = input.value.trim();
    input.classList.remove('correct', 'partial', 'wrong');
    if (!v) return;
    const kind = input.dataset.kind;
    let f = 0;
    for (const a of answers) {
      let ok = false;
      if (kind === 'num') {
        const [num, tol] = a.t.split(':');
        const x = parseFloat(v.replace(',', '.')), target = parseFloat((num || '').replace(',', '.'));
        if (num.trim() === '*') ok = true;
        else if (!isNaN(x) && !isNaN(target)) ok = Math.abs(x - target) <= (parseFloat(tol) || 0) + 1e-12;
      } else {
        const pattern = a.t.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
        ok = new RegExp('^' + pattern + '$', kind === 'text-cs' ? '' : 'i').test(v);
      }
      if (ok) { f = a.f; break; }
    }
    input.classList.add(fracClass(f));
  }

  // ---------- Frage ----------
  function renderQuestion(q, num, line) {
    const type = q.getAttribute('type') || 'unknown';
    const ctx = { files: fileMap(q) };
    const name = textOf(kid(q, 'name'));
    const qtextEl = kid(q, 'questiontext');
    let qtext = '';
    let body = '';

    switch (type) {
      case 'multichoice':
        qtext = rich(qtextEl, ctx);
        body = renderChoices(q, ctx, val(q, 'single') === 'false' || val(q, 'single') === '0');
        break;
      case 'truefalse': {
        qtext = rich(qtextEl, ctx);
        const answers = kids(q, 'answer');
        answers.forEach((a) => {
          const t = textOf(a).trim().toLowerCase();
          a._label = t === 'true' ? 'Wahr' : t === 'false' ? 'Falsch' : textOf(a);
        });
        body = renderChoices(q, ctx, false, answers).replace(/<span class="lbl">.*?<\/span>/g, '');
        break;
      }
      case 'shortanswer':
        qtext = rich(qtextEl, ctx);
        body = renderShortanswer(q, ctx);
        break;
      case 'numerical':
        qtext = rich(qtextEl, ctx);
        body = renderNumerical(q, ctx);
        break;
      case 'essay':
        qtext = rich(qtextEl, ctx);
        body = renderEssay(q, ctx);
        break;
      case 'matching':
      case 'ddmatch':
        qtext = rich(qtextEl, ctx);
        body = renderMatching(q, ctx);
        break;
      case 'cloze':
      case 'multianswer':
        qtext = rich(qtextEl, ctx, clozeTransform);
        break;
      case 'ddwtos': {
        const g = gapTransform(q, 'dragbox');
        qtext = rich(qtextEl, ctx, g.transform);
        body = renderChoicePool(g.choices, 'Verfügbare Begriffe');
        break;
      }
      case 'gapselect': {
        const g = gapTransform(q, 'selectoption');
        qtext = rich(qtextEl, ctx, g.transform);
        body = renderChoicePool(g.choices, 'Auswahloptionen');
        break;
      }
      case 'calculated':
      case 'calculatedsimple':
        qtext = rich(qtextEl, ctx, highlightPlaceholders);
        body = renderCalculated(q, ctx, false);
        break;
      case 'calculatedmulti':
        qtext = rich(qtextEl, ctx, highlightPlaceholders);
        body = renderCalculated(q, ctx, true);
        break;
      case 'ordering':
        qtext = rich(qtextEl, ctx);
        body = renderOrdering(q, ctx);
        break;
      case 'random':
        body = `<div class="box info">Zieht zufällig eine Frage aus der aktuellen Kategorie${val(q, 'questiontext') === '1' ? ' (inkl. Unterkategorien)' : ''}.</div>`;
        break;
      case 'randomsamatch':
        qtext = rich(qtextEl, ctx);
        body = `<div class="box info">Zuordnung aus ${esc(val(q, 'choose') || '?')} zufälligen Kurzantwort-Fragen${val(q, 'subcats') === '1' ? ' (inkl. Unterkategorien)' : ''}.</div>`;
        break;
      default: {
        qtext = rich(qtextEl, ctx);
        const answers = kids(q, 'answer');
        if (answers.length) body = renderChoices(q, ctx, true, answers);
        if (/^dd(imageortext|marker)$/.test(type)) {
          const bg = kid(q, 'file');
          if (bg) body = `<img class="bgimage" src="${resolveSrc('@@PLUGINFILE@@/' + bg.getAttribute('name'), ctx) || ''}">` + body;
          body += `<div class="box info">Dieser Fragetyp wird nur vereinfacht dargestellt.</div>`;
        }
      }
    }

    // kombinierte Feedbacks
    let feedback = '';
    if (ui.showFeedback) {
      feedback += feedbackBox(kid(q, 'correctfeedback'), ctx, 'ok labeled" data-label="Richtig');
      feedback += feedbackBox(kid(q, 'partiallycorrectfeedback'), ctx, 'part labeled" data-label="Teilweise richtig');
      feedback += feedbackBox(kid(q, 'incorrectfeedback'), ctx, 'bad labeled" data-label="Falsch');
      feedback += feedbackBox(kid(q, 'generalfeedback'), ctx, 'general labeled" data-label="Allgemeines Feedback');
      kids(q, 'hint').forEach((h, i) => { feedback += feedbackBox(h, ctx, `hint labeled" data-label="Hinweis ${i + 1}`); });
    }

    const tags = kids(kid(q, 'tags'), 'tag').map((t) => `<span class="tag">#${esc(textOf(t))}</span>`).join('');
    const grade = val(q, 'defaultgrade');
    const penalty = val(q, 'penalty');
    const idnumber = val(q, 'idnumber');
    const isDesc = type === 'description';
    const label = TYPE_LABELS[type] || type;
    const meta = [];
    if (!isDesc && grade) meta.push(`${fmtNum(parseFloat(grade))} Pkt.`);
    if (!isDesc && penalty && parseFloat(penalty) > 0) meta.push(`Abzug ${fmtNum(parseFloat(penalty) * 100)} %`);
    if (idnumber) meta.push(`ID ${esc(idnumber)}`);
    if (val(q, 'hidden') === '1') meta.push('verborgen');

    const search = (name + ' ' + stripTags(textOf(qtextEl)) + ' ' + label).toLowerCase();

    return `<article class="q t-${esc(type)}" data-line="${line}" data-search="${esc(search)}">
      <header>
        ${isDesc ? '<span class="num desc">i</span>' : `<span class="num">${num}</span>`}
        <button type="button" class="qname" data-line="${line}" title="Im Editor anzeigen (Zeile ${line + 1})">${esc(name) || '<em>(ohne Namen)</em>'}</button>
        <span class="badge">${esc(label)}</span>
        <span class="meta">${meta.join(' · ')}</span>
      </header>
      ${qtext ? `<div class="qtext">${qtext}</div>` : ''}
      ${body}
      ${feedback}
      ${tags ? `<div class="tags">${tags}</div>` : ''}
    </article>`;
  }

  function highlightPlaceholders(html) {
    return html.replace(/\{([a-zA-Z_][\w]*)\}/g, '<span class="ph">{$1}</span>');
  }

  // ---------- Position ----------
  let activeLine = -1;
  let lastPosition = null;

  const toolbarHeight = () => {
    const t = document.querySelector('.toolbar');
    return t ? t.offsetHeight : 0;
  };

  /** Sichtbare Kategorien und Fragen in Dokumentreihenfolge */
  function anchors() {
    return Array.from(document.querySelectorAll('h2.cat-title[data-line], article.q[data-line]'))
      .filter((el) => el.getClientRects().length)
      .map((el) => ({ el, line: parseInt(el.dataset.line, 10) }));
  }

  /** Erstes sichtbares Element und sein Abstand zum oberen Rand */
  function capturePosition() {
    const list = anchors();
    if (!list.length) return;
    const top = toolbarHeight();
    let index = list.findIndex((a) => a.el.getBoundingClientRect().bottom > top);
    if (index < 0) index = list.length - 1;
    lastPosition = window.scrollY <= 0 ? null : { index, offset: list[index].el.getBoundingClientRect().top - top };
  }

  function restorePosition() {
    if (!lastPosition) { window.scrollTo(0, 0); return; }
    const list = anchors();
    const a = list[Math.min(lastPosition.index, list.length - 1)];
    if (a) window.scrollTo(0, window.scrollY + a.el.getBoundingClientRect().top - toolbarHeight() - lastPosition.offset);
  }

  function markActive() {
    document.querySelectorAll('.active').forEach((el) => el.classList.remove('active'));
    if (activeLine < 0) return;
    const a = anchors().filter((x) => x.line <= activeLine).pop();
    if (a) a.el.classList.add('active');
  }

  /**
   * Vorschau zur Editorzeile bringen.
   * 'scroll': oberste Editorzeile, Position zwischen zwei Fragen wird interpoliert.
   * 'cursor': Frage unter dem Cursor hervorheben und nur scrollen, wenn sie nicht zu sehen ist.
   */
  function syncTo(mode, line) {
    if (mode === 'cursor') { activeLine = line; markActive(); }
    const list = anchors();
    if (!list.length) return;
    const bar = toolbarHeight();
    const topOf = (el) => el.getBoundingClientRect().top + window.scrollY;

    let i = list.length - 1;
    while (i >= 0 && list[i].line > line) i--;
    if (i < 0) {
      if (mode === 'scroll' || window.scrollY > 0) window.scrollTo(0, 0);
      return;
    }
    const cur = list[i];
    const next = list[i + 1];
    const start = topOf(cur.el);
    const end = next ? topOf(next.el) : start + cur.el.offsetHeight;
    const endLine = next ? next.line : (current.text || '').split('\n').length;
    const part = Math.min(1, (line - cur.line) / Math.max(1, endLine - cur.line));
    const y = start + part * (end - start);

    if (mode === 'scroll') { window.scrollTo(0, y - bar - 8); return; }

    const viewTop = window.scrollY + bar;
    const viewBottom = window.scrollY + window.innerHeight;
    const height = cur.el.offsetHeight;
    if (height + 16 <= viewBottom - viewTop) {
      if (start < viewTop || start + height > viewBottom) window.scrollTo(0, start - bar - 8);
    } else if (y < viewTop || y > viewBottom) {
      window.scrollTo(0, y - bar - (viewBottom - viewTop) / 3);
    }
  }

  // ---------- Gesamtansicht ----------
  /** Neu zeichnen, ohne die Leseposition zu verlieren */
  function render(fromTop) {
    if (!fromTop) capturePosition();
    draw();
    applyFilter();
    restorePosition();
  }

  function draw() {
    const text = current.text || '';
    if (!text.trim()) {
      root.innerHTML = '<p class="empty">Die Datei ist leer.</p>';
      return;
    }

    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const err = doc.querySelector('parsererror');
    if (err) {
      const msg = (err.textContent || '').replace(/\s+/g, ' ').trim();
      root.innerHTML = toolbar(null) + `<div class="error"><strong>XML-Fehler:</strong> ${esc(msg)}</div>` +
        (lastGoodHtml ? `<div class="stale">${lastGoodHtml}</div>` : '');
      bindToolbar();
      return;
    }

    const quiz = doc.documentElement;
    if (!quiz || quiz.nodeName !== 'quiz') {
      root.innerHTML = `<div class="error">Keine Moodle-XML-Datei: Das Wurzelelement ist <code>&lt;${esc(quiz ? quiz.nodeName : '?')}&gt;</code> statt <code>&lt;quiz&gt;</code>.</div>`;
      return;
    }

    const lines = questionLines(text);
    const questions = Array.from(quiz.querySelectorAll('question'));
    const stats = {};
    let num = 0, html = '', inSection = false;

    questions.forEach((q, idx) => {
      const type = q.getAttribute('type') || 'unknown';
      const line = lines[idx] != null ? lines[idx] : 0;
      if (type === 'category') {
        const parts = cleanCategory(textOf(kid(q, 'category')));
        const info = rich(kid(q, 'info'), { files: fileMap(q) });
        if (inSection) html += '</section>';
        html += `<section class="cat"><h2 class="cat-title" data-line="${line}"><button type="button" data-line="${line}" title="Im Editor anzeigen (Zeile ${line + 1})">📁 ${parts.length ? parts.map(esc).join(' <span class="sep">›</span> ') : 'Standard'}</button></h2>` +
          (stripTags(info).trim() ? `<div class="cat-info">${info}</div>` : '');
        inSection = true;
        stats.__cats = (stats.__cats || 0) + 1;
        return;
      }
      stats[type] = (stats[type] || 0) + 1;
      if (type !== 'description') num++;
      try {
        html += renderQuestion(q, num, line);
      } catch (e) {
        html += `<article class="q"><div class="error">Fehler beim Darstellen der Frage ${idx + 1}: ${esc(e.message)}</div></article>`;
      }
    });
    if (inSection) html += '</section>';
    if (!num && !stats.description) html += '<p class="empty">Keine Fragen gefunden.</p>';

    lastGoodHtml = html;
    root.innerHTML = toolbar(stats, num) + `<main>${html}</main>`;
    bindToolbar();
  }

  function toolbar(stats, total) {
    const chips = stats
      ? Object.keys(stats).filter((k) => k !== '__cats').sort((a, b) => stats[b] - stats[a])
        .map((k) => `<span class="chip">${esc(TYPE_LABELS[k] || k)} <b>${stats[k]}</b></span>`).join('')
      : '';
    const summary = stats ? `<span class="count">${total} Frage${total === 1 ? '' : 'n'}${stats.__cats ? ` · ${stats.__cats} Kategorie${stats.__cats === 1 ? '' : 'n'}` : ''}</span>` : '';
    return `<div class="toolbar">
      <div class="tb-row">
        <span class="file">${esc(current.fileName || '')}</span>
        ${summary}
        <span class="spacer"></span>
        <input type="search" id="filter" placeholder="Fragen filtern …" value="${esc(ui.filter)}">
        <label><input type="checkbox" id="tg-answers" ${ui.showAnswers ? 'checked' : ''}> Lösungen</label>
        <label><input type="checkbox" id="tg-feedback" ${ui.showFeedback ? 'checked' : ''}> Feedback</label>
      </div>
      ${chips ? `<div class="tb-row chips">${chips}</div>` : ''}
    </div>`;
  }

  function bindToolbar() {
    const a = document.getElementById('tg-answers');
    const f = document.getElementById('tg-feedback');
    const s = document.getElementById('filter');
    if (a) a.onchange = () => { ui.showAnswers = a.checked; persist(); render(); };
    if (f) f.onchange = () => { ui.showFeedback = f.checked; persist(); render(); };
    if (s) s.oninput = () => { ui.filter = s.value; persist(); applyFilter(); };
  }

  function applyFilter() {
    const term = ui.filter.trim().toLowerCase();
    document.querySelectorAll('article.q').forEach((el) => {
      el.hidden = !!term && !(el.dataset.search || '').includes(term);
    });
    document.querySelectorAll('section.cat').forEach((sec) => {
      const any = sec.querySelector('article.q:not([hidden])');
      sec.classList.toggle('dim', !!term && !any);
    });
    markActive();
  }

  // ---------- Interaktion ----------
  document.addEventListener('click', (e) => {
    // Bewusst Buttons statt <a href="#">: Bei solchen Links scrollt VS Code die Webview nach oben
    const link = e.target.closest('button[data-line]');
    if (link) {
      activeLine = parseInt(link.dataset.line, 10);
      markActive();
      vscode.postMessage({ type: 'reveal', line: parseInt(link.dataset.line, 10) });
    }
  });

  document.addEventListener('change', (e) => {
    const sel = e.target;
    if (sel.classList && sel.classList.contains('cz-select')) {
      const opt = sel.options[sel.selectedIndex];
      sel.classList.remove('correct', 'partial', 'wrong');
      if (opt && opt.dataset.f !== '') sel.classList.add(fracClass(parseFloat(opt.dataset.f)));
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.classList && e.target.classList.contains('cz-input')) evalInput(e.target);
  });

  vscode.postMessage({ type: 'ready' });
})();
