/**
 * DSP Studio · 界面库 · 实验页面搭建小工具
 * ------------------------------------------------------------
 * 让各模块用很少的代码搭出“中间图形网格 + 右侧参数面板 + 底部分步/表格”的统一布局。
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const h = (...a) => UI.h(...a);
  const C = () => global.DSP.C;

  const K = {};
  /**
   * 在 container 中建立图形网格。
   * spec: {cols:'1fr 1fr', rows:'1fr 1fr', areas?: ["a b","c d"], cells:[{id, title?, area?, cls?}]}
   * 返回 {id: cellElement}；每个 cell 内含 .fill 容器（绝对定位铺满）。
   */
  K.grid = function (container, spec) {
    container.innerHTML = '';
    const g = h('div', { class: 'plots' });
    g.style.gridTemplateColumns = spec.cols || '1fr';
    g.style.gridTemplateRows = K.rows(spec.rows || '1fr');
    if (spec.areas) g.style.gridTemplateAreas = spec.areas.map(a => '"' + a + '"').join(' ');
    const cells = {};
    spec.cells.forEach(c => {
      const cell = h('div', { class: 'cell' + (c.cls ? ' ' + c.cls : '') });
      if (c.area) cell.style.gridArea = c.area;
      const fill = h('div', { class: 'fill' + (c.scroll ? ' cell-scroll' : '') });
      cell.appendChild(fill);
      if (c.title) cell.appendChild(h('div', { class: 'cell-title', html: c.title }));
      cell.fill = fill;
      cells[c.id] = cell;
      g.appendChild(cell);
    });
    container.appendChild(g);
    cells._grid = g;
    return cells;
  };
  /**
   * 行高模板：把每个“Xfr”行改成 minmax(var(--cell-min-h), Xfr)（v1.0.1，对应独立验收 S10）。
   * 窗口较矮（如 1366×768 屏 150% 缩放后只剩 910×512）时，每行图形至少保留 --cell-min-h 的高度，
   * 中间区域改为纵向滚动，而不是把图形压到坐标区高度为负。宽裕时与原来的 Xfr 完全相同。
   */
  K.rows = function (rows) {
    return String(rows).trim().split(/\s+/).map(t => (/^[\d.]+fr$/.test(t) ? 'minmax(var(--cell-min-h), ' + t + ')' : t)).join(' ');
  };
  /** 在 cell 中创建绘图对象 */
  K.plot = function (cell, opts) { return new UI.Plot(cell.fill || cell, opts); };

  /** 复数格式化简写 */
  K.fc = (z, d) => C().fmt(z, d == null ? 4 : d);
  K.fn = (x, d) => C().fmtNum(x, d == null ? 4 : d);
  /** 复数转 TeX（j 写成正体） */
  K.ctex = (z, d) => K.fc(z, d).replace(/j/g, '\\mathrm{j}');

  /** 步骤列表：items = [html…]，cur = 当前步（之前为 done，之后为 todo） */
  K.steps = function (el, items, cur, opt) {
    const o = opt || {};
    el.innerHTML = '<div class="steps">' + items.map((it, i) => '<div class="step ' + (i < cur ? 'done' : (i === cur ? 'cur' : (o.showFuture ? 'todo' : 'todo'))) + '" data-i="' + i + '"><span class="step-no">' + (i + 1) + '.</span>' + it + '</div>').join('') + '</div>';
    const curEl = el.querySelector('.step.cur');
    if (curEl && o.scroll !== false) { const top = curEl.offsetTop - el.clientHeight / 2 + curEl.offsetHeight / 2; el.scrollTop = Math.max(0, top); }
    if (o.onClick) el.querySelectorAll('.step').forEach(s => s.addEventListener('click', () => o.onClick(+s.dataset.i)));
  };

  /** 解析实数序列输入，返回 {values, zeroIndex} 或抛错 */
  K.parseReal = (s) => global.DSP.cexpr.parseRealSequence(s);
  K.parseComplex = (s) => global.DSP.cexpr.parseSequence(s);
  /** 输入框校验器（返回错误字符串） */
  K.validator = function (fn, extra) {
    return (s) => {
      try { const r = fn(s); if (!r.values.length) return '序列不能为空'; if (extra) return extra(r) || ''; return ''; }
      catch (e) { return e.message; }
    };
  };
  /** 把数组格式化为 {a, b, c} 字符串 */
  K.seqStr = (arr, d) => '{' + arr.map(v => (typeof v === 'number' ? K.fn(v, d) : K.fc(v, d))).join(', ') + '}';
  /** CSV 生成 */
  K.csv = function (headers, rows) {
    const q = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [headers.map(q).join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
  };
  /** 段落说明 */
  K.note = (html) => h('div', { class: 'note', html });
  /** 动画辅助：在 duration 毫秒内从 0 到 1 回调（缓动），返回取消函数 */
  K.animate = function (duration, onFrame, onDone) {
    const t0 = performance.now();
    let id = 0, stopped = false;
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const tick = (now) => {
      if (stopped) return;
      const t = Math.min(1, (now - t0) / duration);
      onFrame(ease(t));
      if (t < 1) id = requestAnimationFrame(tick); else if (onDone) onDone();
    };
    id = requestAnimationFrame(tick);
    return () => { stopped = true; cancelAnimationFrame(id); };
  };
  /** 网格向量 */
  K.linspace = (a, b, n) => { const o = []; for (let i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1)); return o; };
  K.range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
  K.db = (m, floor) => 20 * Math.log10(Math.max(m, floor == null ? 1e-12 : floor));

  UI.kit = K;
})(typeof globalThis !== 'undefined' ? globalThis : this);
