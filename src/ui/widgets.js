/**
 * DSP Studio · 界面库 · 本地存储、文档渲染、参数控件、数据表格、播放控制
 * ------------------------------------------------------------
 * 全部为原生 DOM 实现，无框架依赖。控件统一返回 {el, get(), set(v)}，
 * 模块代码只关心数值，不直接操作 DOM 细节。
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  UI.esc = esc;

  // ======================= 本地存储 =======================
  const KEY = 'dsp-studio.v1.';
  UI.store = {
    get(k, def) {
      try { const v = localStorage.getItem(KEY + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
    },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    remove(k) { try { localStorage.removeItem(KEY + k); } catch (e) { /* 忽略 */ } },
    keys() { try { return Object.keys(localStorage).filter(k => k.startsWith(KEY)).map(k => k.slice(KEY.length)); } catch (e) { return []; } }
  };

  // ======================= DOM 小工具 =======================
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(k => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (Array.isArray(children) ? children : (children != null ? [children] : [])).forEach(c => {
      if (c == null || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }
  UI.h = h;
  UI.math = (tex, display) => UI.tex.render(tex, display);
  UI.mathEl = (tex, display, cls) => h(display ? 'div' : 'span', { class: (display ? 'math-block ' : 'math-inline ') + (cls || ''), html: UI.tex.render(tex, display) });

  // ======================= 简易 Markdown + 公式渲染 =======================
  /**
   * 支持：# 标题、段落、- 列表、1. 列表、| 表格 |、> [!note|warn|tip|key] 提示框、$$独立公式$$、$行内公式$、
   * **粗体**、`代码`、--- 分隔线、[[按钮:动作|文字]]（模块内交互链接）。
   */
  function inline(s) {
    // 先把公式抽出来，避免被 ** 等规则误伤
    const store = [];
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, t) => { store.push(UI.tex.render(t, true)); return '\u0000' + (store.length - 1) + '\u0000'; });
    s = s.replace(/\$([^$\n]+?)\$/g, (m, t) => { store.push(UI.tex.render(t, false)); return '\u0000' + (store.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '<button type="button" class="doc-action" data-action="$1">$2</button>');
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => store[+i]);
    return s;
  }
  function renderDoc(md) {
    const lines = String(md).replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      let ln = lines[i];
      if (!ln.trim()) { i++; continue; }
      if (/^\$\$/.test(ln.trim())) {
        let buf = ln.trim().slice(2);
        if (buf.endsWith('$$') && buf.length >= 2) { out.push('<div class="math-block">' + UI.tex.render(buf.slice(0, -2), true) + '</div>'); i++; continue; }
        i++;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) { buf += ' ' + lines[i]; i++; }
        if (i < lines.length) { buf += ' ' + lines[i].trim().slice(0, -2); i++; }
        out.push('<div class="math-block">' + UI.tex.render(buf, true) + '</div>');
        continue;
      }
      const hm = /^(#{1,4})\s+(.*)$/.exec(ln);
      if (hm) { const lv = hm[1].length + 1; out.push('<h' + lv + '>' + inline(hm[2]) + '</h' + lv + '>'); i++; continue; }
      if (/^---+\s*$/.test(ln)) { out.push('<hr>'); i++; continue; }
      if (/^>\s?/.test(ln)) {
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
        let kind = 'note', title = '';
        const km = /^\[!(\w+)\]\s*(.*)$/.exec(buf[0] || '');
        if (km) { kind = km[1].toLowerCase(); title = km[2]; buf.shift(); }
        const names = { note: '说明', warn: '注意', tip: '提示', key: '要点', exam: '考试提示', src: '来源' };
        out.push('<div class="callout callout-' + kind + '"><div class="callout-title">' + inline(title || names[kind] || '说明') + '</div>' + renderDoc(buf.join('\n')) + '</div>');
        continue;
      }
      if (/^\|/.test(ln)) {
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
        // 按 | 分列：跳过 $…$ 公式内部与转义的 \|（公式里的 |z| 不会被当成列分隔符）
        const cells = (r) => {
          const t = r.trim().replace(/^\|/, '').replace(/\|$/, '');
          const out = []; let cur = '', inMath = false;
          for (let i = 0; i < t.length; i++) {
            const ch = t[i];
            if (ch === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; }
            if (ch === '$') inMath = !inMath;
            if (ch === '|' && !inMath) { out.push(cur.trim()); cur = ''; continue; }
            cur += ch;
          }
          out.push(cur.trim());
          return out;
        };
        let html = '<div class="doc-table-wrap"><table class="doc-table">';
        const head = cells(rows[0]);
        let start = 1;
        if (rows[1] && /^[\s|:-]+$/.test(rows[1]) && rows[1].indexOf('-') >= 0) start = 2;
        html += '<thead><tr>' + head.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>';
        rows.slice(start).forEach(r => { html += '<tr>' + cells(r).map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>'; });
        out.push(html + '</tbody></table></div>');
        continue;
      }
      if (/^\s*[-*]\s+/.test(ln)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          let it = lines[i].replace(/^\s*[-*]\s+/, ''); i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*]\s+/.test(lines[i])) { it += ' ' + lines[i].trim(); i++; }
          items.push(it);
        }
        out.push('<ul>' + items.map(t => '<li>' + inline(t) + '</li>').join('') + '</ul>');
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(ln)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          let it = lines[i].replace(/^\s*\d+[.)]\s+/, ''); i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) { it += ' ' + lines[i].trim(); i++; }
          items.push(it);
        }
        out.push('<ol>' + items.map(t => '<li>' + inline(t) + '</li>').join('') + '</ol>');
        continue;
      }
      const buf = [ln];
      i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\||\s*[-*]\s+|\s*\d+[.)]\s+|\$\$|---)/.test(lines[i])) { buf.push(lines[i]); i++; }
      out.push('<p>' + inline(buf.join(' ')) + '</p>');
    }
    return out.join('\n');
  }
  UI.doc = { render: renderDoc, inline };

  // ======================= 提示消息 =======================
  let toastBox = null;
  UI.toast = function (msg, type) {
    if (!toastBox) { toastBox = h('div', { class: 'toast-box' }); document.body.appendChild(toastBox); }
    const t = h('div', { class: 'toast toast-' + (type || 'info'), html: msg });
    toastBox.appendChild(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, type === 'error' ? 4200 : 2600);
  };
  UI.callout = (kind, html) => h('div', { class: 'callout callout-' + kind, html });

  // ======================= 参数控件 =======================
  const W = {};
  /** 面板（右侧参数区的分组卡片） */
  W.panel = function (title, opt) {
    const o = opt || {};
    const body = h('div', { class: 'pnl-body' });
    const head = h('div', { class: 'pnl-head' }, [h('span', { class: 'pnl-title', html: title })]);
    const el = h('section', { class: 'pnl' + (o.cls ? ' ' + o.cls : '') + (o.collapsed ? ' collapsed' : '') }, [head, body]);
    if (o.collapsible !== false) head.addEventListener('click', (e) => { if (e.target.closest('button')) return; el.classList.toggle('collapsed'); });
    if (o.actions) o.actions.forEach(a => head.appendChild(a));
    return { el, body, head };
  };
  function field(label, control, opt) {
    const o = opt || {};
    const lab = h('label', { class: 'fld-label', html: label });
    const el = h('div', { class: 'fld' + (o.cls ? ' ' + o.cls : '') }, [lab, control]);
    if (o.hint) el.appendChild(h('div', { class: 'fld-hint', html: o.hint }));
    const err = h('div', { class: 'fld-err' });
    el.appendChild(err);
    return { el, err };
  }
  /** 数值输入（可带滑块）。opt: {value,min,max,step,unit,slider,int,onChange,hint,width} */
  W.num = function (label, opt) {
    const o = Object.assign({ step: 1, slider: false }, opt);
    const input = h('input', { type: 'number', class: 'inp num', step: o.step, value: o.value });
    if (o.min != null) input.min = o.min;
    if (o.max != null) input.max = o.max;
    const row = h('div', { class: 'num-row' }, [input]);
    if (o.unit) row.appendChild(h('span', { class: 'unit', html: o.unit }));
    let slider = null;
    if (o.slider && o.min != null && o.max != null) {
      slider = h('input', { type: 'range', class: 'rng', min: o.sliderMin != null ? o.sliderMin : o.min, max: o.sliderMax != null ? o.sliderMax : o.max, step: o.sliderStep || o.step, value: o.value });
      row.appendChild(slider);
    }
    const f = field(label, row, { hint: o.hint, cls: slider ? 'has-slider' : '' });
    let cur = +o.value;
    const validate = (v) => {
      if (!Number.isFinite(v)) return '请输入数值';
      if (o.int && !Number.isInteger(v)) return '请输入整数';
      if (o.min != null && v < o.min) return '不能小于 ' + o.min;
      if (o.max != null && v > o.max) return '不能大于 ' + o.max;
      if (o.validate) return o.validate(v);
      return '';
    };
    const commit = (v, src) => {
      const msg = validate(v);
      f.err.textContent = msg;
      f.el.classList.toggle('invalid', !!msg);
      if (msg) return;
      cur = v;
      if (src !== 'input') input.value = String(+v.toFixed(10));
      if (slider && src !== 'slider') slider.value = v;
      if (o.onChange) o.onChange(v);
    };
    input.addEventListener('input', () => { if (input.value === '' || input.value === '-') return; commit(parseFloat(input.value), 'input'); });
    input.addEventListener('change', () => { const v = parseFloat(input.value); if (!Number.isFinite(v)) { input.value = cur; f.err.textContent = ''; f.el.classList.remove('invalid'); } });
    if (slider) slider.addEventListener('input', () => commit(parseFloat(slider.value), 'slider'));
    return { el: f.el, get: () => cur, set: (v, silent) => { cur = +v; input.value = String(+(+v).toFixed(10)); if (slider) slider.value = v; f.err.textContent = ''; f.el.classList.remove('invalid'); if (!silent && o.onChange) o.onChange(cur); }, input };
  };
  /** 下拉选择。options: [{value,label}] 或 字符串数组 */
  W.select = function (label, options, value, onChange, opt) {
    const sel = h('select', { class: 'inp sel' });
    const fill = (opts) => {
      sel.innerHTML = '';
      opts.forEach(op => { const v = typeof op === 'object' ? op.value : op; const l = typeof op === 'object' ? op.label : op; sel.appendChild(h('option', { value: v, text: l })); });
    };
    fill(options);
    sel.value = value;
    const f = field(label, sel, opt);
    sel.addEventListener('change', () => onChange && onChange(sel.value));
    return { el: f.el, get: () => sel.value, set: (v, silent) => { sel.value = v; if (!silent && onChange) onChange(v); }, setOptions: fill, input: sel };
  };
  /** 分段按钮（单选） */
  W.seg = function (label, options, value, onChange, opt) {
    const box = h('div', { class: 'seg' });
    let cur = value;
    const btns = options.map(op => {
      const v = typeof op === 'object' ? op.value : op, l = typeof op === 'object' ? op.label : op;
      const b = h('button', { type: 'button', class: 'seg-btn' + (v === value ? ' on' : ''), html: l, title: (op && op.title) || '' });
      b.addEventListener('click', () => { set(v); });
      b._v = v;
      box.appendChild(b);
      return b;
    });
    function set(v, silent) { cur = v; btns.forEach(b => b.classList.toggle('on', b._v === v)); if (!silent && onChange) onChange(v); }
    const f = label ? field(label, box, opt) : { el: box };
    return { el: f.el, get: () => cur, set };
  };
  /** 文本输入（序列等），validate 返回错误字符串或空 */
  W.text = function (label, value, onChange, opt) {
    const o = opt || {};
    const input = h(o.multiline ? 'textarea' : 'input', { type: 'text', class: 'inp txt' + (o.mono !== false ? ' mono' : ''), value: value, placeholder: o.placeholder || '', spellcheck: 'false', rows: o.rows || 2 });
    if (o.multiline) input.value = value;
    const f = field(label, input, { hint: o.hint });
    let cur = value;
    const run = () => {
      const v = input.value;
      const msg = o.validate ? o.validate(v) : '';
      f.err.textContent = msg || '';
      f.el.classList.toggle('invalid', !!msg);
      if (msg) return;
      cur = v;
      if (onChange) onChange(v);
    };
    let timer = null;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, o.debounce == null ? 250 : o.debounce); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !o.multiline) { clearTimeout(timer); run(); } });
    return { el: f.el, get: () => cur, set: (v, silent) => { input.value = v; cur = v; f.err.textContent = ''; f.el.classList.remove('invalid'); if (!silent && onChange) onChange(v); }, input };
  };
  /** 开关 */
  W.toggle = function (label, value, onChange, opt) {
    const input = h('input', { type: 'checkbox', class: 'chk' });
    input.checked = !!value;
    const el = h('label', { class: 'tgl' + (opt && opt.cls ? ' ' + opt.cls : '') }, [input, h('span', { class: 'tgl-ui' }), h('span', { class: 'tgl-text', html: label })]);
    input.addEventListener('change', () => onChange && onChange(input.checked));
    return { el, get: () => input.checked, set: (v, silent) => { input.checked = !!v; if (!silent && onChange) onChange(!!v); } };
  };
  W.button = function (label, onClick, opt) {
    const o = opt || {};
    const b = h('button', { type: 'button', class: 'btn ' + (o.kind ? 'btn-' + o.kind : '') + (o.cls ? ' ' + o.cls : ''), html: label, title: o.title || '' });
    b.addEventListener('click', onClick);
    return b;
  };
  /** 预设例题条 */
  W.presets = function (list, onPick, opt) {
    const box = h('div', { class: 'presets' });
    list.forEach((p, i) => {
      const b = h('button', { type: 'button', class: 'chip', html: p.name, title: p.desc || '' });
      b.addEventListener('click', () => { box.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); b.classList.add('on'); onPick(p, i); });
      box.appendChild(b);
    });
    return { el: box, mark(i) { box.querySelectorAll('.chip').forEach((c, k) => c.classList.toggle('on', k === i)); } };
  };
  /** 结果键值表：items = [{k:'标签(可含$TeX$)', v:'值', cls, tex:true}] */
  W.kv = function (items) {
    const el = h('div', { class: 'kv' });
    const setItems = (list) => {
      el.innerHTML = list.filter(Boolean).map(it => '<div class="kv-row' + (it.cls ? ' ' + it.cls : '') + '"><div class="kv-k">' + UI.doc.inline(it.k) + '</div><div class="kv-v">' + (it.tex ? UI.tex.render(it.v, false) : (it.html ? it.v : esc(it.v))) + '</div></div>').join('');
    };
    setItems(items || []);
    return { el, set: setItems };
  };
  /** 数据表格：cols = [{key,title,fmt?,cls?}]；rows = 对象数组 */
  W.table = function (cols, rows, opt) {
    const o = opt || {};
    const wrap = h('div', { class: 'tbl-wrap' + (o.cls ? ' ' + o.cls : '') });
    const set = (rs, hlIndex) => {
      let s = '<table class="tbl"><thead><tr>' + cols.map(c => '<th class="' + (c.cls || '') + '">' + (c.tex ? UI.tex.render(c.title, false) : esc(c.title)) + '</th>').join('') + '</tr></thead><tbody>';
      rs.forEach((r, i) => {
        const hl = (Array.isArray(hlIndex) ? hlIndex.indexOf(i) >= 0 : hlIndex === i) || r._hl;
        s += '<tr data-i="' + i + '" class="' + (hl ? 'hl ' : '') + (r._cls || '') + '">' + cols.map(c => {
          const v = r[c.key];
          const txt = c.fmt ? c.fmt(v, r) : (v == null ? '' : v);
          return '<td class="' + (c.cls || '') + '">' + (c.html || c.texCell ? (c.texCell ? UI.tex.render(String(txt), false) : txt) : esc(txt)) + '</td>';
        }).join('') + '</tr>';
      });
      wrap.innerHTML = s + '</tbody></table>';
      if (o.onRowClick) wrap.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => o.onRowClick(+tr.dataset.i)));
      if (hlIndex != null && o.autoScroll !== false) {
        const tr = wrap.querySelector('tr.hl');
        if (tr) { const top = tr.offsetTop - wrap.clientHeight / 2; wrap.scrollTop = Math.max(0, top); }
      }
    };
    set(rows || []);
    return { el: wrap, set };
  };
  /** 选项卡：tabs = [{id,title}]，返回 {el, panes:{id:el}, show(id)} */
  W.tabs = function (tabs, opt) {
    const o = opt || {};
    const bar = h('div', { class: 'tabbar' + (o.cls ? ' ' + o.cls : '') });
    const body = h('div', { class: 'tabbody' });
    const panes = {};
    let cur = null;
    const btns = {};
    tabs.forEach(t => {
      const b = h('button', { type: 'button', class: 'tab', html: t.title });
      b.addEventListener('click', () => show(t.id));
      bar.appendChild(b); btns[t.id] = b;
      const p = h('div', { class: 'tabpane' });
      body.appendChild(p); panes[t.id] = p;
    });
    if (o.extra) bar.appendChild(h('div', { class: 'tabbar-extra' }, o.extra));
    function show(id) {
      cur = id;
      Object.keys(panes).forEach(k => { panes[k].classList.toggle('on', k === id); btns[k].classList.toggle('on', k === id); });
      if (o.onShow) o.onShow(id);
    }
    show(o.initial || tabs[0].id);
    return { el: h('div', { class: 'tabs' + (o.cls ? ' ' + o.cls : '') }, [bar, body]), bar, panes, show, current: () => cur };
  };

  // ======================= 分步播放控制 =======================
  /**
   * 播放器：上一步/下一步/播放/暂停/调速/重置/跳到末步/进度条。
   * opt: {count, index, onStep(i), labels:(i)=>string, interval(ms, 1×速度)}
   */
  W.player = function (opt) {
    const o = Object.assign({ count: 1, index: 0, interval: 900 }, opt);
    let idx = o.index, count = o.count, timer = null, speed = 1;
    const bFirst = W.button('⏮', () => go(0), { kind: 'icon', title: '回到第一步（Home）' });
    const bPrev = W.button('◀ 上一步', () => go(idx - 1), { kind: 'ghost', title: '上一步（←）' });
    const bPlay = W.button('▶ 播放', () => toggle(), { kind: 'primary', title: '播放 / 暂停（空格）' });
    const bNext = W.button('下一步 ▶', () => go(idx + 1), { kind: 'ghost', title: '下一步（→）' });
    const bLast = W.button('⏭', () => go(count - 1), { kind: 'icon', title: '跳到最后一步（End）' });
    const range = h('input', { type: 'range', class: 'rng player-rng', min: 0, max: Math.max(0, count - 1), step: 1, value: idx });
    range.addEventListener('input', () => go(+range.value));
    const spd = h('select', { class: 'inp sel spd', title: '播放速度' });
    [0.25, 0.5, 1, 2, 4].forEach(s => spd.appendChild(h('option', { value: s, text: s + '×' })));
    spd.value = 1;
    spd.addEventListener('change', () => { speed = +spd.value; if (timer) { stop(); play(); } });
    const label = h('div', { class: 'player-label' });
    const el = h('div', { class: 'player' }, [bFirst, bPrev, bPlay, bNext, bLast, range, h('span', { class: 'player-spd' }, ['速度 ', spd]), label]);
    el._player = true;
    function render() {
      range.max = Math.max(0, count - 1); range.value = idx;
      label.innerHTML = '第 <b>' + (idx + 1) + '</b> / ' + count + ' 步' + (o.labels ? '　<span class="player-desc">' + o.labels(idx) + '</span>' : '');
      bPrev.disabled = idx <= 0; bFirst.disabled = idx <= 0; bNext.disabled = idx >= count - 1; bLast.disabled = idx >= count - 1;
    }
    function go(i, silent) {
      const ni = Math.max(0, Math.min(count - 1, i));
      idx = ni; render();
      if (!silent && o.onStep) o.onStep(idx);
      if (idx >= count - 1 && timer) stop();
    }
    function play() {
      if (idx >= count - 1) go(0);
      bPlay.innerHTML = '⏸ 暂停'; bPlay.classList.add('playing');
      timer = setInterval(() => { if (idx >= count - 1) stop(); else go(idx + 1); }, o.interval / speed);
    }
    function stop() { clearInterval(timer); timer = null; bPlay.innerHTML = '▶ 播放'; bPlay.classList.remove('playing'); }
    function toggle() { if (timer) stop(); else play(); }
    render();
    const api = { el, go, play, stop, toggle, get index() { return idx; }, setCount(n, keep) { count = Math.max(1, n); if (!keep) idx = Math.min(idx, count - 1); render(); },
      next: () => go(idx + 1), prev: () => go(idx - 1), isPlaying: () => !!timer, refresh: render };
    el.addEventListener('mouseenter', () => { UI.activePlayer = api; });
    UI.activePlayer = api;
    return api;
  };

  UI.w = W;
})(typeof globalThis !== 'undefined' ? globalThis : this);
