/**
 * DSP Studio · 应用外壳
 * ------------------------------------------------------------
 * 负责：左侧实验模块导航、顶部工具栏（恢复默认、导出、全屏演示、主题、帮助）、
 * 模块内选项卡（交互实验 / 原理说明 / 考试例题 / 自主练习 / 常见错误）、
 * 交互实验区三栏布局（中间图形、右侧参数与结果、底部分步与表格）及其可拖动分隔条、
 * 键盘快捷键、地址栏 #模块 路由、本地保存主题与布局。
 *
 * 模块注册：UI.registerModule({
 *   id, title, nav, icon, group, desc,
 *   theory: 'Markdown 文本', mistakes: 'Markdown 文本',
 *   examples: [{title, body(Markdown), solution(Markdown), load(api)}],
 *   practice: {generators:[{id,title,make(rng)}]},   // 见 practice.js
 *   mount(lab, api) → {reset(), exportData(), onShow?(), destroy?(), applyExample?(ex)}
 * })
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const h = (...a) => UI.h(...a);
  const modules = [];
  const instances = {};
  let current = null;

  UI.registerModule = function (def) { modules.push(def); };
  UI.modules = modules;

  const ICONS = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    seq: '<path d="M4 20V10M9 20V5M14 20v-7M19 20V8M2 20h20"/>',
    conv: '<path d="M3 12h4l2-6 3 12 3-9 2 3h4"/><circle cx="12" cy="12" r="10" opacity=".35"/>',
    dft: '<path d="M3 17c2-10 4-10 6 0s4 10 6 0 4-10 6 0"/><path d="M3 21h18" opacity=".5"/>',
    leak: '<path d="M2 20h20M12 20V4M8 20v-6M16 20v-6M5 20v-2M19 20v-2"/>',
    fft: '<path d="M4 5h4l8 14h4M4 19h4l8-14h4"/><circle cx="4" cy="5" r="1.5"/><circle cx="4" cy="19" r="1.5"/><circle cx="20" cy="5" r="1.5"/><circle cx="20" cy="19" r="1.5"/>',
    block: '<rect x="2" y="6" width="6" height="12" rx="1"/><rect x="9" y="6" width="6" height="12" rx="1"/><rect x="16" y="6" width="6" height="12" rx="1"/>',
    z: '<circle cx="12" cy="12" r="8"/><path d="M2 12h20M12 2v20" opacity=".5"/><path d="M15 7l2 2M17 7l-2 2"/><circle cx="8" cy="15" r="1.6"/>',
    iir: '<path d="M2 6h7c3 0 4 12 7 12h6"/><path d="M2 20h20" opacity=".5"/>',
    fir: '<path d="M2 18h20"/><path d="M4 18V8M7 18v-4M10 18V4M13 18v-4M16 18V8M19 18v-2"/>',
    train: '<path d="M4 4h12l4 4v12H4z"/><path d="M8 12l3 3 5-6"/>'
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" class="ico" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || ICONS.dft) + '</svg>'; }
  UI.icon = icon;

  // ---------------- 主题 ----------------
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    UI.store.set('theme', t);
    const b = document.getElementById('btnTheme');
    if (b) b.innerHTML = (t === 'dark' ? '☀ 浅色' : '☾ 深色');
    // 通知图形重绘（颜色来自 CSS 变量，SVG 中写的是 var()，一般会自动更新；这里保险起见触发一次）
    window.dispatchEvent(new Event('resize'));
  }
  UI.applyTheme = applyTheme;

  // ---------------- 布局（分隔条） ----------------
  function setupSplitters(lab) {
    const root = document.documentElement;
    const vs = lab.querySelector('.split-v'), hs = lab.querySelector('.split-h');
    const drag = (el, onMove) => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        document.body.classList.add('resizing');
        const mv = (ev) => onMove(ev);
        const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); document.body.classList.remove('resizing'); window.dispatchEvent(new Event('resize')); };
        window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      });
    };
    if (vs) drag(vs, (ev) => {
      const r = lab.getBoundingClientRect();
      const w = Math.max(260, Math.min(r.width * 0.55, r.right - ev.clientX));
      root.style.setProperty('--side-w', w + 'px'); UI.store.set('sideW', w);
    });
    if (hs) drag(hs, (ev) => {
      const r = lab.querySelector('.lab-center-wrap').getBoundingClientRect();
      const hh = Math.max(110, Math.min(r.height - 160, r.bottom - ev.clientY));
      root.style.setProperty('--bottom-h', hh + 'px'); UI.store.set('bottomH', hh);
    });
  }

  // ---------------- 构建模块页面 ----------------
  function buildModule(def) {
    const page = h('div', { class: 'mod', 'data-mod': def.id });
    const tabs = [{ id: 'lab', title: '交互实验' }];
    if (def.theory) tabs.push({ id: 'theory', title: '原理说明' });
    if (def.examples && def.examples.length) tabs.push({ id: 'examples', title: '考试例题' });
    if (def.practice) tabs.push({ id: 'practice', title: '自主练习' });
    if (def.mistakes) tabs.push({ id: 'mistakes', title: '常见错误' });
    const bar = h('div', { class: 'mod-tabs' });
    const body = h('div', { class: 'mod-body' });
    page.appendChild(bar); page.appendChild(body);
    const views = {};
    const btns = {};
    tabs.forEach(t => {
      const b = h('button', { type: 'button', class: 'mod-tab', html: t.title, 'data-tab': t.id });
      b.addEventListener('click', () => showTab(t.id));
      bar.appendChild(b); btns[t.id] = b;
    });
    if (def.desc) bar.appendChild(h('div', { class: 'mod-desc', html: UI.doc.inline(def.desc) }));

    // 交互实验区
    const center = h('div', { class: 'lab-center' });
    const bottom = h('div', { class: 'lab-bottom' });
    const side = h('div', { class: 'lab-side' });
    const lab = h('div', { class: 'lab' + (def.noBottom ? ' no-bottom' : '') + (def.noSide ? ' no-side' : '') }, [
      h('div', { class: 'lab-center-wrap' }, [center, h('div', { class: 'split-h', title: '拖动调整底部面板高度' }), bottom]),
      h('div', { class: 'split-v', title: '拖动调整右侧面板宽度' }),
      side
    ]);
    views.lab = lab;
    body.appendChild(lab);
    setupSplitters(lab);
    const api = makeApi(def, { center, bottom, side, page, showTab });
    let inst = null;

    // 文档类视图（延迟渲染）
    const docView = (id, html) => {
      const v = h('div', { class: 'docview' }, [h('div', { class: 'doc', html })]);
      v.querySelectorAll('.doc-action').forEach(b => b.addEventListener('click', () => inst && inst.action && inst.action(b.dataset.action)));
      return v;
    };
    function ensureView(id) {
      if (views[id]) return views[id];
      let v;
      if (id === 'theory') v = docView(id, UI.doc.render(def.theory));
      else if (id === 'mistakes') v = docView(id, UI.doc.render(def.mistakes));
      else if (id === 'examples') v = buildExamples(def, () => inst, showTab);
      else if (id === 'practice') v = UI.practice.build(def);
      views[id] = v;
      body.appendChild(v);
      return v;
    }
    function showTab(id) {
      ensureView(id);
      Object.keys(views).forEach(k => views[k].classList.toggle('on', k === id));
      Object.keys(btns).forEach(k => btns[k].classList.toggle('on', k === id));
      page.dataset.tab = id;
      if (id === 'lab') window.dispatchEvent(new Event('resize'));
    }
    return { page, mountLab() { if (!inst) inst = def.mount ? def.mount({ center, bottom, side }, api) || {} : {}; return inst; }, showTab, get inst() { return inst; } };
  }

  /** 提供给模块的工具接口 */
  function makeApi(def, ctx) {
    return {
      id: def.id,
      showTab: ctx.showTab,
      toast: UI.toast,
      store: {
        get: (k, d) => UI.store.get(def.id + '.' + k, d),
        set: (k, v) => UI.store.set(def.id + '.' + k, v)
      },
      /** 下载导出 */
      download: (name, data, mime) => UI.download(name, data, mime)
    };
  }

  /** 考试例题视图：题面 → 分步解答（逐步显示）→ 一键载入交互实验 */
  function buildExamples(def, getInst, showTab) {
    const v = h('div', { class: 'docview examples' });
    const wrap = h('div', { class: 'doc' });
    v.appendChild(wrap);
    wrap.appendChild(h('h2', { text: def.title + ' · 考试例题' }));
    wrap.appendChild(h('p', { class: 'muted', html: '每题先独立手算，再逐步展开解答对照；带“载入实验”按钮的题可以把参数送入交互实验，观察图形与逐步计算。' }));
    def.examples.forEach((ex, i) => {
      const card = h('div', { class: 'ex-card' });
      card.appendChild(h('div', { class: 'ex-title', html: '例 ' + (i + 1) + '　' + UI.doc.inline(ex.title) }));
      if (ex.source) card.appendChild(h('div', { class: 'ex-src', html: '来源：' + UI.doc.inline(ex.source) }));
      card.appendChild(h('div', { class: 'ex-body', html: UI.doc.render(ex.body) }));
      const steps = Array.isArray(ex.steps) ? ex.steps : [ex.solution];
      const sol = h('div', { class: 'ex-sol' });
      let shown = 0;
      const btnRow = h('div', { class: 'ex-btns' });
      const bNext = UI.w.button('显示下一步', () => { if (shown < steps.length) { sol.appendChild(h('div', { class: 'ex-step', html: '<span class="ex-step-no">' + (shown + 1) + '</span>' + UI.doc.render(steps[shown]) })); shown++; } if (shown >= steps.length) bNext.disabled = true; }, { kind: 'ghost' });
      const bAll = UI.w.button('显示完整解答', () => { while (shown < steps.length) bNext.click(); }, { kind: 'ghost' });
      const bHide = UI.w.button('收起', () => { sol.innerHTML = ''; shown = 0; bNext.disabled = false; }, { kind: 'ghost' });
      btnRow.appendChild(bNext); btnRow.appendChild(bAll); btnRow.appendChild(bHide);
      if (ex.load) btnRow.appendChild(UI.w.button('载入交互实验 ▶', () => { showTab('lab'); const inst = getInst(); if (inst && inst.applyExample) inst.applyExample(ex.load); }, { kind: 'primary' }));
      card.appendChild(btnRow);
      card.appendChild(sol);
      wrap.appendChild(card);
    });
    return v;
  }

  // ---------------- 导航与路由 ----------------
  function buildNav() {
    const nav = document.getElementById('nav');
    nav.innerHTML = '';
    let group = null;
    modules.forEach((m) => {
      if (m.group && m.group !== group) { group = m.group; nav.appendChild(h('div', { class: 'nav-group', text: group })); }
      const a = h('a', { class: 'nav-item', href: '#' + m.id, 'data-id': m.id, title: m.title, html: icon(m.icon) + '<span class="nav-text">' + UI.esc(m.nav || m.title) + '</span>' });
      nav.appendChild(a);
    });
    const col = h('button', { type: 'button', class: 'nav-collapse', title: '折叠/展开导航', html: '«' });
    col.addEventListener('click', () => { document.body.classList.toggle('nav-collapsed'); UI.store.set('navCollapsed', document.body.classList.contains('nav-collapsed')); col.innerHTML = document.body.classList.contains('nav-collapsed') ? '»' : '«'; window.dispatchEvent(new Event('resize')); });
    nav.appendChild(col);
  }
  function route() {
    const raw = (location.hash || '').replace(/^#\/?/, '');
    const id = raw.split('?')[0] || UI.store.get('lastModule', 'home');
    const tab = (raw.split('?')[1] || '').split('&').map(kv => kv.split('=')).find(kv => kv[0] === 'tab');
    const ok = modules.find(m => m.id === id) ? id : 'home';
    open(ok);
    // 支持 #模块?tab=practice 直接打开某个选项卡（训练中心“去练习”用）
    if (tab && instances[ok] && instances[ok].page.querySelector('.mod-tab[data-tab="' + tab[1] + '"]')) instances[ok].showTab(tab[1]);
  }
  function open(id) {
    const def = modules.find(m => m.id === id);
    if (!def) return;
    const ws = document.getElementById('workspace');
    if (current && instances[current] && instances[current].inst && instances[current].inst.onHide) instances[current].inst.onHide();
    if (UI.activePlayer && UI.activePlayer.isPlaying()) UI.activePlayer.stop();
    if (!instances[id]) { instances[id] = buildModule(def); ws.appendChild(instances[id].page); instances[id].showTab('lab'); }
    Object.keys(instances).forEach(k => instances[k].page.classList.toggle('on', k === id));
    current = id;
    const inst = instances[id].mountLab();
    if (inst.onShow) inst.onShow();
    document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('on', a.dataset.id === id));
    document.getElementById('moduleTitle').innerHTML = icon(def.icon) + '<span>' + UI.esc(def.title) + '</span>';
    document.title = def.title + ' · DSP Studio';
    UI.store.set('lastModule', id);
    // 当前模块的播放器
    const p = instances[id].page.querySelector('.player');
    UI.activePlayer = null;
    if (p && inst.player) UI.activePlayer = inst.player;
    window.dispatchEvent(new Event('resize'));
  }
  UI.open = (id) => { location.hash = '#' + id; };
  UI.currentInstance = () => current && instances[current] && instances[current].inst;
  UI.currentModule = () => modules.find(m => m.id === current);

  // ---------------- 顶部按钮 ----------------
  function exportCurrent() {
    const inst = UI.currentInstance();
    const def = UI.currentModule();
    if (!inst || !inst.exportData) { UI.toast('当前页面没有可导出的计算结果'); return; }
    const data = inst.exportData();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const base = 'DSP-Studio_' + def.title.replace(/[\\/:*?"<>|\s]/g, '') + '_' + stamp;
    if (data.csv) UI.download(base + '.csv', '﻿' + data.csv, 'text/csv');
    UI.download(base + '.json', JSON.stringify(Object.assign({ module: def.title, exportedAt: new Date().toString(), software: 'DSP Studio ' + UI.VERSION }, data.json || data), null, 2), 'application/json');
    UI.toast('已导出计算结果（JSON' + (data.csv ? ' + CSV' : '') + '）', 'ok');
  }
  function togglePresent() {
    const on = !document.body.classList.contains('present');
    document.body.classList.toggle('present', on);
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
  }
  function showHelp() {
    const html = UI.doc.render([
      '## 快速上手',
      '- 左侧选择实验模块；每个模块顶部有 **交互实验 / 原理说明 / 考试例题 / 自主练习 / 常见错误** 选项卡。',
      '- 交互实验：中间是图形，右侧改参数并看实时结果与公式，底部是分步计算、播放控制和数据表格。',
      '- 右上角 **恢复默认例题** 把当前模块参数恢复为默认例题；**导出结果** 下载 JSON / CSV；每张图右上角可导出 SVG / PNG。',
      '- 分隔条可拖动调整右侧和底部面板大小；左下角 « 可折叠导航。',
      '## 图形操作',
      '| 操作 | 作用 |',
      '| --- | --- |',
      '| 滚轮 | 缩放横轴 |',
      '| Shift + 滚轮 | 缩放纵轴 |',
      '| Ctrl + 滚轮 | 同时缩放 |',
      '| 按住左键拖动 | 平移 |',
      '| 双击 | 复位视图 |',
      '| 悬停 | 显示最近数据点的数值 |',
      '## 键盘快捷键',
      '| 按键 | 作用 |',
      '| --- | --- |',
      '| ← / → | 上一步 / 下一步 |',
      '| 空格 | 播放 / 暂停 |',
      '| Home / End | 第一步 / 最后一步 |',
      '| F | 全屏演示开关 |',
      '| T | 切换深浅主题 |',
      '> [!note] 关于离线与隐私',
      '> 本软件全部在本机浏览器中运行，不联网、不调用任何外部服务、不上传任何数据。练习进度和错题只保存在本机浏览器的本地存储中。'
    ].join('\n'));
    const ov = h('div', { class: 'overlay' }, [h('div', { class: 'dialog' }, [h('button', { type: 'button', class: 'dialog-close', html: '×', onclick: () => ov.remove() }), h('div', { class: 'doc', html })])]);
    ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  }

  // ---------------- 键盘 ----------------
  function onKey(e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const p = UI.activePlayer;
    const k = e.key;
    if (k === 'ArrowRight' && p) { p.next(); e.preventDefault(); }
    else if (k === 'ArrowLeft' && p) { p.prev(); e.preventDefault(); }
    else if (k === ' ' && p) { p.toggle(); e.preventDefault(); }
    else if (k === 'Home' && p) { p.go(0); e.preventDefault(); }
    else if (k === 'End' && p) { p.go(1e9); e.preventDefault(); }
    else if (k === 'f' || k === 'F') togglePresent();
    else if (k === 't' || k === 'T') applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    else if (k === 'Escape') { const ov = document.querySelector('.overlay'); if (ov) ov.remove(); }
  }

  UI.start = function () {
    const theme = UI.store.get('theme', (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');
    applyTheme(theme);
    const sw = UI.store.get('sideW', null), bh = UI.store.get('bottomH', null);
    if (sw) document.documentElement.style.setProperty('--side-w', sw + 'px');
    if (bh) document.documentElement.style.setProperty('--bottom-h', bh + 'px');
    if (UI.store.get('navCollapsed', false)) document.body.classList.add('nav-collapsed');
    buildNav();
    document.getElementById('btnTheme').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    document.getElementById('btnReset').addEventListener('click', () => { const inst = UI.currentInstance(); if (inst && inst.reset) { inst.reset(); UI.toast('已恢复默认例题', 'ok'); } });
    document.getElementById('btnExport').addEventListener('click', exportCurrent);
    document.getElementById('btnPresent').addEventListener('click', togglePresent);
    document.getElementById('btnHelp').addEventListener('click', showHelp);
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('present')) { document.body.classList.remove('present'); window.dispatchEvent(new Event('resize')); } });
    window.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', route);
    route();
    document.body.classList.add('ready');
  };
  UI.VERSION = '1.0.1';
})(typeof globalThis !== 'undefined' ? globalThis : this);
