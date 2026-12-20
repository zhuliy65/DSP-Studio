/**
 * DSP Studio · 界面库 · SVG 科学绘图组件
 * ------------------------------------------------------------
 * 专为离散信号设计的轻量绘图器（无第三方依赖）：
 *   · 序列茎线图（stem）、连续曲线（line）、散点/零极点（points）、区间色带、参考线、文字、圆、箭头、圆环；
 *   · 坐标轴自动“好看”的刻度；整数刻度（下标 n、k）；π 刻度（角频率 ω）；
 *   · 滚轮缩放（默认缩放横轴，Shift+滚轮缩放纵轴，Ctrl+滚轮同时缩放），拖动平移，双击复位；
 *   · 悬停显示最近数据点的数值；可拖动点（零极点编辑）；
 *   · 导出 SVG / PNG（导出时把 CSS 变量换成实际颜色，保证离线打开颜色正确）。
 * 颜色全部取自 CSS 变量，切换深浅主题时自动跟随。
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-6) return '0';
    // 小数位数取“能把步长精确写出”的最少位数（步长 2.5 需要 1 位，0.25 需要 2 位）
    let d = 0;
    while (d < 6 && Math.abs(Math.round(step * Math.pow(10, d)) - step * Math.pow(10, d)) > 1e-6 * Math.max(1, step * Math.pow(10, d))) d++;
    let s = v.toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0)) s = v.toExponential(1);
    return s.replace('-', '−');
  }
  /** 数值显示（悬停提示等） */
  function fmtVal(v, d) {
    if (v == null || Number.isNaN(v)) return '—';
    if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
    const dd = d == null ? 4 : d;
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e6 || a < 1e-4)) return v.toExponential(3).replace('-', '−');
    let s = v.toFixed(dd);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return (s === '-0' ? '0' : s).replace('-', '−');
  }
  /** 好看的刻度步长：1、2、2.5、5 × 10^k */
  function niceStep(range, count) {
    const raw = range / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const r = raw / mag;
    let m = 10;
    if (r <= 1) m = 1; else if (r <= 2) m = 2; else if (r <= 2.5) m = 2.5; else if (r <= 5) m = 5;
    return m * mag;
  }
  function ticks(a, b, count, integer) {
    if (!(b > a)) return [a];
    let step = niceStep(b - a, count);
    if (integer) step = Math.max(1, Math.round(step) || 1);
    if (integer && step > 2 && step < 5) step = 5; else if (integer && step > 5 && step < 10) step = 10;
    const out = [];
    const start = Math.ceil(a / step - 1e-9) * step;
    for (let v = start; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return { list: out, step };
  }
  function piTicks(a, b, count) {
    const cands = [1 / 16, 1 / 8, 0.1, 0.2, 0.25, 0.5, 1, 2, 4, 8].map(k => k * Math.PI);
    const want = (b - a) / Math.max(1, count);
    const step = cands.find(s => s >= want) || cands[cands.length - 1];
    const out = [];
    for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9; v += step) out.push(v);
    return { list: out, step, pi: true };
  }
  function fmtPi(v) {
    const r = v / Math.PI;
    if (Math.abs(r) < 1e-9) return '0';
    let s = fmtVal(r, 3);
    if (s === '1') s = ''; else if (s === '−1') s = '−';
    return s + 'π';
  }

  class Plot {
    constructor(el, opts) {
      this.el = typeof el === 'string' ? document.querySelector(el) : el;
      this.el.classList.add('plot');
      this.id = 'p' + (++uid);
      this.opts = Object.assign({ grid: true, legend: true, hover: true, zoom: 'x', pad: 0.08, xInteger: false,
        xPi: false, yPi: false, equal: false, labelDigits: 3, hoverDigits: 4 }, opts || {});
      this.series = [];
      this.view = null;          // 用户缩放后的视窗 {x0,x1,y0,y1}；null = 自动
      this.svg = document.createElementNS(NS, 'svg');
      this.svg.setAttribute('class', 'plot-svg');
      this.svg.setAttribute('xmlns', NS);
      this.el.appendChild(this.svg);
      this.tip = document.createElement('div');
      this.tip.className = 'plot-tip';
      this.el.appendChild(this.tip);
      this._buildToolbar();
      this._bind();
      this._ro = new ResizeObserver(() => this._scheduleRender());
      this._ro.observe(this.el);
    }
    _buildToolbar() {
      const bar = document.createElement('div');
      bar.className = 'plot-toolbar';
      const mk = (label, title, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.title = title;
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        bar.appendChild(b);
        return b;
      };
      mk('⟲', '复位视图（双击图形也可）', () => this.resetView());
      mk('SVG', '导出 SVG 矢量图', () => this.exportSVG());
      mk('PNG', '导出 PNG 图片（2 倍分辨率）', () => this.exportPNG());
      mk('⛶', '放大到全屏', () => this.toggleFull());
      this.el.appendChild(bar);
    }
    toggleFull() {
      if (document.fullscreenElement === this.el) document.exitFullscreen();
      else if (this.el.requestFullscreen) this.el.requestFullscreen().catch(() => {});
    }
    setSeries(list) { this.series = (list || []).filter(Boolean); this._scheduleRender(); return this; }
    setOptions(o) { Object.assign(this.opts, o); this._scheduleRender(); return this; }
    resetView() { this.view = null; this.render(); }
    destroy() { this._ro.disconnect(); this.el.innerHTML = ''; }
    _scheduleRender() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = null; this.render(); });
    }

    /** 根据数据自动确定坐标范围 */
    _autoDomain() {
      const o = this.opts;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const addX = (v) => { if (Number.isFinite(v)) { if (v < x0) x0 = v; if (v > x1) x1 = v; } };
      const addY = (v) => { if (Number.isFinite(v)) { if (v < y0) y0 = v; if (v > y1) y1 = v; } };
      this.series.forEach(s => {
        if (s.noAuto) return;
        switch (s.type) {
          case 'stem': s.x.forEach(addX); s.y.forEach(addY); addY(s.base || 0); break;
          case 'line': case 'points': case 'scatter': s.x.forEach(addX); s.y.forEach(addY); break;
          case 'area': s.x.forEach(addX); s.y1.forEach(addY); (Array.isArray(s.y0) ? s.y0 : [s.y0 || 0]).forEach(addY); break;
          case 'circle': addX(s.cx - s.r); addX(s.cx + s.r); addY(s.cy - s.r); addY(s.cy + s.r); break;
          case 'arrow': addX(s.x0); addX(s.x1); addY(s.y0); addY(s.y1); break;
          case 'vline': addX(s.x); break;
          case 'hline': addY(s.y); break;
          case 'xband': addX(s.x0); addX(s.x1); break;
          default: break;
        }
      });
      if (o.xDomain) { x0 = o.xDomain[0]; x1 = o.xDomain[1]; }
      if (o.yDomain) { y0 = o.yDomain[0]; y1 = o.yDomain[1]; }
      if (!Number.isFinite(x0)) { x0 = 0; x1 = 1; }
      if (!Number.isFinite(y0)) { y0 = -1; y1 = 1; }
      if (x1 - x0 < 1e-12) { x0 -= 1; x1 += 1; }
      if (y1 - y0 < 1e-12) { const m = Math.max(1, Math.abs(y0)); y0 -= 0.5 * m; y1 += 0.5 * m; }
      if (!o.xDomain) {
        if (o.xInteger) { x0 -= 0.7; x1 += 0.7; }
        else if (o.xPadFrac) { const d = (x1 - x0) * o.xPadFrac; x0 -= d; x1 += d; }
      }
      if (!o.yDomain) {
        const d = (y1 - y0) * o.pad;
        y0 -= d; y1 += d * (o.labelsTopPad ? 2.2 : 1);
        if (o.yMin != null) y0 = Math.min(y0, o.yMin);
      }
      if (o.yFloor != null) y0 = Math.max(y0, o.yFloor);
      return { x0, x1, y0, y1 };
    }

    render() {
      const W = Math.max(60, this.el.clientWidth), H = Math.max(60, this.el.clientHeight);
      if (!this.el.clientWidth) return;
      const o = this.opts;
      const fs = 12;
      const pad = { l: o.yLabel ? 58 : 46, r: 14, t: o.title ? 28 : 12, b: o.xLabel ? 42 : 26 };
      if (o.compact) { pad.l -= 8; pad.b -= 6; }
      let d = this.view ? Object.assign({}, this.view) : this._autoDomain();
      // v1.0.1（S10）：容器过小时坐标区至少保留 24 像素，绝不出现负宽高（外层布局另保证最小行高并可滚动）
      let pw = Math.max(24, W - pad.l - pad.r), ph = Math.max(24, H - pad.t - pad.b);
      if (o.equal) {
        // 等比例：保证单位圆为正圆
        const sx = (d.x1 - d.x0) / pw, sy = (d.y1 - d.y0) / ph;
        if (sx > sy) { const c = (d.y0 + d.y1) / 2, h = sx * ph / 2; d.y0 = c - h; d.y1 = c + h; }
        else { const c = (d.x0 + d.x1) / 2, w = sy * pw / 2; d.x0 = c - w; d.x1 = c + w; }
      }
      this.domain = d;
      this.pad = pad; this.W = W; this.H = H; this.pw = pw; this.ph = ph;
      const X = (v) => pad.l + (v - d.x0) / (d.x1 - d.x0) * pw;
      const Y = (v) => pad.t + (1 - (v - d.y0) / (d.y1 - d.y0)) * ph;
      this.X = X; this.Y = Y;
      const clip = this.id + 'c';
      const out = [];
      out.push('<defs><clipPath id="' + clip + '"><rect x="' + pad.l + '" y="' + pad.t + '" width="' + pw + '" height="' + ph + '"/></clipPath>' +
        '</defs>');
      out.push('<rect class="plot-bg" x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--plot-bg)"/>');
      out.push('<rect x="' + pad.l + '" y="' + pad.t + '" width="' + pw + '" height="' + ph + '" fill="var(--plot-area)" stroke="var(--plot-frame)"/>');

      // 刻度与网格
      const xt = o.xTicks ? { list: o.xTicks, step: 1 } : (o.xPi ? piTicks(d.x0, d.x1, Math.max(2, pw / 70)) : ticks(d.x0, d.x1, Math.max(2, pw / 75), o.xInteger));
      const yt = o.yPi ? piTicks(d.y0, d.y1, Math.max(2, ph / 40)) : ticks(d.y0, d.y1, Math.max(2, ph / 42), o.yInteger);
      const g = [], tl = [];
      xt.list.forEach(v => {
        const x = X(v);
        if (x < pad.l - 0.5 || x > pad.l + pw + 0.5) return;
        if (o.grid) g.push('<line x1="' + x + '" y1="' + pad.t + '" x2="' + x + '" y2="' + (pad.t + ph) + '"/>');
        const lab = o.xTickFormat ? o.xTickFormat(v) : (xt.pi ? fmtPi(v) : fmtTick(v, xt.step));
        tl.push('<text x="' + x + '" y="' + (pad.t + ph + 15) + '" text-anchor="middle">' + esc(lab) + '</text>');
      });
      yt.list.forEach(v => {
        const y = Y(v);
        if (y < pad.t - 0.5 || y > pad.t + ph + 0.5) return;
        if (o.grid) g.push('<line x1="' + pad.l + '" y1="' + y + '" x2="' + (pad.l + pw) + '" y2="' + y + '"/>');
        const lab = o.yTickFormat ? o.yTickFormat(v) : (yt.pi ? fmtPi(v) : fmtTick(v, yt.step));
        tl.push('<text x="' + (pad.l - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + esc(lab) + '</text>');
      });
      out.push('<g stroke="var(--plot-grid)" stroke-width="1">' + g.join('') + '</g>');
      // 零轴
      const zx = [], zy = [];
      if (d.y0 < 0 && d.y1 > 0) zy.push('<line x1="' + pad.l + '" y1="' + Y(0) + '" x2="' + (pad.l + pw) + '" y2="' + Y(0) + '"/>');
      if (o.zeroX !== false && d.x0 < 0 && d.x1 > 0) zx.push('<line x1="' + X(0) + '" y1="' + pad.t + '" x2="' + X(0) + '" y2="' + (pad.t + ph) + '"/>');
      out.push('<g stroke="var(--plot-axis)" stroke-width="1.1">' + zy.join('') + zx.join('') + '</g>');

      // 数据
      const body = [];
      this.series.forEach((s, si) => body.push(this._drawSeries(s, si, X, Y, d)));
      out.push('<g clip-path="url(#' + clip + ')">' + body.join('') + '</g>');
      // 不裁剪的注记（标签可以超出绘图区一点）
      const ann = [];
      this.series.forEach(s => { if (s.type === 'stem' && s.labels) ann.push(this._stemLabels(s, X, Y, d)); });
      out.push('<g class="plot-ann">' + ann.join('') + '</g>');
      // 悬停层
      out.push('<g class="plot-hover"></g>');

      out.push('<g fill="var(--plot-text)" font-size="' + (fs - 1) + '" class="plot-ticks">' + tl.join('') + '</g>');
      if (o.xLabel) out.push('<text class="plot-axlabel" x="' + (pad.l + pw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" fill="var(--plot-text)" font-size="' + fs + '">' + esc(o.xLabel) + '</text>');
      if (o.yLabel) out.push('<text class="plot-axlabel" transform="translate(14,' + (pad.t + ph / 2) + ') rotate(-90)" text-anchor="middle" fill="var(--plot-text)" font-size="' + fs + '">' + esc(o.yLabel) + '</text>');
      if (o.title) out.push('<text class="plot-title" x="' + pad.l + '" y="18" fill="var(--plot-title)" font-size="' + (fs + 1) + '" font-weight="600">' + esc(o.title) + '</text>');
      if (o.legend) out.push(this._legend(pad, pw));
      this.svg.setAttribute('width', W);
      this.svg.setAttribute('height', H);
      this.svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      this.svg.innerHTML = out.join('');
      this.hoverLayer = this.svg.querySelector('.plot-hover');
      if (o.afterRender) o.afterRender(this);
    }

    _drawSeries(s, si, X, Y, d) {
      const col = s.color || 'var(--c-x)';
      const op = s.opacity == null ? 1 : s.opacity;
      const dash = s.dash ? ' stroke-dasharray="' + s.dash + '"' : '';
      switch (s.type) {
        case 'stem': {
          const base = s.base || 0;
          const r = s.r == null ? 3.6 : s.r;
          const hl = new Set(s.highlight || []);
          const parts = [];
          const y0 = Y(base);
          for (let i = 0; i < s.x.length; i++) {
            const v = s.y[i];
            if (!Number.isFinite(v)) continue;
            const x = X(s.x[i]), y = Y(v);
            if (x < this.pad.l - 20 || x > this.pad.l + this.pw + 20) continue;
            const isH = hl.has(i);
            const c = isH ? (s.highlightColor || 'var(--c-hl)') : col;
            const w = isH ? 2.4 : (s.width || 1.6);
            parts.push('<line x1="' + x + '" y1="' + y0 + '" x2="' + x + '" y2="' + y + '" stroke="' + c + '" stroke-width="' + w + '"/>');
            const rr = isH ? r + 1.6 : r;
            if (s.marker !== 'none') parts.push('<circle cx="' + x + '" cy="' + y + '" r="' + rr + '" fill="' + (s.hollow && !isH ? 'var(--plot-area)' : c) + '" stroke="' + c + '" stroke-width="1.4"/>');
          }
          return '<g opacity="' + op + '">' + parts.join('') + '</g>';
        }
        case 'line': {
          let p = '';
          let pen = false;
          for (let i = 0; i < s.x.length; i++) {
            const v = s.y[i];
            if (!Number.isFinite(v)) { pen = false; continue; }
            const x = X(s.x[i]), y = Math.max(-1e5, Math.min(1e5, Y(v)));
            if (s.step && pen) p += 'H' + x.toFixed(2) + 'V' + y.toFixed(2);
            else p += (pen ? 'L' : 'M') + x.toFixed(2) + ',' + y.toFixed(2);
            pen = true;
          }
          return '<path d="' + p + '" fill="none" stroke="' + col + '" stroke-width="' + (s.width || 1.8) + '" stroke-linejoin="round" opacity="' + op + '"' + dash + '/>';
        }
        case 'area': {
          const y0a = Array.isArray(s.y0) ? s.y0 : s.x.map(() => s.y0 || 0);
          let p = '';
          for (let i = 0; i < s.x.length; i++) p += (i ? 'L' : 'M') + X(s.x[i]).toFixed(2) + ',' + Y(s.y1[i]).toFixed(2);
          for (let i = s.x.length - 1; i >= 0; i--) p += 'L' + X(s.x[i]).toFixed(2) + ',' + Y(y0a[i]).toFixed(2);
          return '<path d="' + p + 'Z" fill="' + col + '" opacity="' + (s.opacity == null ? 0.18 : s.opacity) + '" stroke="none"/>';
        }
        case 'points': case 'scatter': {
          const r = s.r == null ? 5 : s.r;
          const parts = [];
          const hl = new Set(s.highlight || []);
          for (let i = 0; i < s.x.length; i++) {
            if (!Number.isFinite(s.y[i]) || !Number.isFinite(s.x[i])) continue;
            const x = X(s.x[i]), y = Y(s.y[i]);
            const c = hl.has(i) ? (s.highlightColor || 'var(--c-hl)') : (Array.isArray(s.colors) ? s.colors[i] : col);
            parts.push(symbol(s.symbol || 'circle', x, y, hl.has(i) ? r + 1.5 : r, c, s.hollow));
            if (s.labels && s.labels[i] != null) parts.push('<text x="' + (x + r + 3) + '" y="' + (y - r - 2) + '" font-size="11" fill="' + c + '">' + esc(s.labels[i]) + '</text>');
          }
          return '<g opacity="' + op + '"' + (s.draggable ? ' class="plot-draggable"' : '') + '>' + parts.join('') + '</g>';
        }
        case 'vline': {
          const x = X(s.x);
          return '<g><line x1="' + x + '" y1="' + this.pad.t + '" x2="' + x + '" y2="' + (this.pad.t + this.ph) + '" stroke="' + col + '" stroke-width="' + (s.width || 1.2) + '" opacity="' + op + '"' + (dash || ' stroke-dasharray="5 4"') + '/>' +
            (s.label ? '<text x="' + (x + 4) + '" y="' + (this.pad.t + 14 + (s.labelRow || 0) * 14) + '" font-size="11" fill="' + col + '">' + esc(s.label) + '</text>' : '') + '</g>';
        }
        case 'hline': {
          const y = Y(s.y);
          return '<g><line x1="' + this.pad.l + '" y1="' + y + '" x2="' + (this.pad.l + this.pw) + '" y2="' + y + '" stroke="' + col + '" stroke-width="' + (s.width || 1.2) + '" opacity="' + op + '"' + (dash || ' stroke-dasharray="5 4"') + '/>' +
            (s.label ? (s.labelLeft ? '<text x="' + (this.pad.l + 4) + '" y="' + (y - 4) + '" text-anchor="start"' : '<text x="' + (this.pad.l + this.pw - 4) + '" y="' + (y - 4) + '" text-anchor="end"') + ' font-size="11" fill="' + col + '">' + esc(s.label) + '</text>' : '') + '</g>';
        }
        case 'xband': {
          const x0 = X(s.x0), x1 = X(s.x1);
          return '<g><rect x="' + Math.min(x0, x1) + '" y="' + this.pad.t + '" width="' + Math.abs(x1 - x0) + '" height="' + this.ph + '" fill="' + col + '" opacity="' + (s.opacity == null ? 0.12 : s.opacity) + '"/>' +
            (s.label ? '<text x="' + (Math.min(x0, x1) + 4) + '" y="' + (this.pad.t + this.ph - 6) + '" font-size="11" fill="' + (s.textColor || col) + '">' + esc(s.label) + '</text>' : '') + '</g>';
        }
        case 'yband': {
          const y0 = Y(s.y0), y1 = Y(s.y1);
          return '<rect x="' + this.pad.l + '" y="' + Math.min(y0, y1) + '" width="' + this.pw + '" height="' + Math.abs(y1 - y0) + '" fill="' + col + '" opacity="' + (s.opacity == null ? 0.12 : s.opacity) + '"/>';
        }
        case 'rect': {
          const x0 = X(s.x0), x1 = X(s.x1), y0 = Y(s.y0), y1 = Y(s.y1);
          return '<rect x="' + Math.min(x0, x1) + '" y="' + Math.min(y0, y1) + '" width="' + Math.abs(x1 - x0) + '" height="' + Math.abs(y1 - y0) + '" fill="' + (s.fill || 'none') + '" fill-opacity="' + (s.fillOpacity == null ? 0.15 : s.fillOpacity) + '" stroke="' + col + '" stroke-width="' + (s.width || 1.2) + '"' + dash + ' rx="' + (s.rx || 0) + '"/>';
        }
        case 'text': {
          return '<text x="' + (X(s.x) + (s.dx || 0)) + '" y="' + (Y(s.y) + (s.dy || 0)) + '" text-anchor="' + (s.anchor || 'middle') + '" font-size="' + (s.size || 11) + '" fill="' + col + '"' + (s.weight ? ' font-weight="' + s.weight + '"' : '') + '>' + esc(s.text) + '</text>';
        }
        case 'circle': {
          const cx = X(s.cx), cy = Y(s.cy), rx = Math.abs(X(s.cx + s.r) - cx), ry = Math.abs(Y(s.cy + s.r) - cy);
          return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + (s.fill || 'none') + '" fill-opacity="' + (s.fillOpacity || 0.1) + '" stroke="' + col + '" stroke-width="' + (s.width || 1.4) + '"' + dash + ' opacity="' + op + '"/>';
        }
        case 'annulus': {
          // ROC 圆环：r0 < |z| < r1（r1 = Infinity 时填充到边界外）
          const cx = X(0), cy = Y(0);
          const R = (r) => [Math.abs(X(r) - cx), Math.abs(Y(r) - cy)];
          const big = 4 * Math.max(this.W, this.H);
          const [ox, oy] = s.r1 === Infinity ? [big, big] : R(s.r1);
          let p = 'M' + (cx - ox) + ',' + cy + 'a' + ox + ',' + oy + ' 0 1,0 ' + (2 * ox) + ',0a' + ox + ',' + oy + ' 0 1,0 ' + (-2 * ox) + ',0Z';
          if (s.r0 > 0) { const [ix, iy] = R(s.r0); p += 'M' + (cx - ix) + ',' + cy + 'a' + ix + ',' + iy + ' 0 1,1 ' + (2 * ix) + ',0a' + ix + ',' + iy + ' 0 1,1 ' + (-2 * ix) + ',0Z'; }
          return '<path d="' + p + '" fill="' + col + '" fill-rule="evenodd" opacity="' + (s.opacity == null ? 0.16 : s.opacity) + '"/>';
        }
        case 'arrow': {
          // 箭头头部直接画三角形（不用 marker，兼容性更好，导出也不丢颜色）
          const x0 = X(s.x0), y0 = Y(s.y0), x1 = X(s.x1), y1 = Y(s.y1);
          const L = Math.hypot(x1 - x0, y1 - y0);
          const w = s.width || 1.8;
          if (L < 0.5) return '';
          const hs = Math.min(9 + w, L * 0.45), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
          const bx = x1 - ux * hs, by = y1 - uy * hs, nx = -uy * hs * 0.42, ny = ux * hs * 0.42;
          return '<g opacity="' + op + '"><line x1="' + x0 + '" y1="' + y0 + '" x2="' + bx + '" y2="' + by + '" stroke="' + col + '" stroke-width="' + w + '"' + dash + '/>' +
            '<path d="M' + x1 + ',' + y1 + 'L' + (bx + nx) + ',' + (by + ny) + 'L' + (bx - nx) + ',' + (by - ny) + 'Z" fill="' + col + '"/></g>';
        }
        case 'path': {
          // 任意折线（数据坐标），用于包络、连线
          let p = '';
          s.pts.forEach((q, i) => { p += (i ? 'L' : 'M') + X(q[0]).toFixed(2) + ',' + Y(q[1]).toFixed(2); });
          return '<path d="' + p + (s.closed ? 'Z' : '') + '" fill="' + (s.fill || 'none') + '" stroke="' + col + '" stroke-width="' + (s.width || 1.4) + '"' + dash + ' opacity="' + op + '"/>';
        }
        default: return '';
      }
    }
    _stemLabels(s, X, Y) {
      const parts = [];
      const fmt = s.labelFormat || ((v) => fmtVal(v, this.opts.labelDigits));
      // 相对很小的值（< 峰值的 1/1000）在本刻度下看不出来，不标数值（悬停仍可读）；
      // 精确为 0 的点照常标“0”（labelSkipZero 时不标）。
      let peak = 0;
      s.y.forEach(v => { if (Number.isFinite(v)) peak = Math.max(peak, Math.abs(v)); });
      // 标签若会重叠（横向与纵向都相交）则只保留一个：按 |值| 从大到小依次放置，峰值标签优先保留
      const placed = [];
      const cand = [];
      for (let i = 0; i < s.x.length; i++) {
        const v = s.y[i];
        if (!Number.isFinite(v)) continue;
        const zero = Math.abs(v) < 1e-12;
        if (s.labelSkipZero && zero) continue;
        if (!zero && !s.labelFormat && Math.abs(v) < 1e-3 * peak) continue;
        const x = X(s.x[i]);
        if (x < this.pad.l - 2 || x > this.pad.l + this.pw + 2) continue;
        const txt = zero && !s.labelFormat ? '0' : String(fmt(v, i));
        cand.push({ i, v, x, txt, up: v >= (s.base || 0), half: textWidth(txt, 10.5) / 2 });
      }
      cand.sort((a, b) => Math.abs(b.v) - Math.abs(a.v) || a.x - b.x);
      for (const c of cand) {
        const y = Y(c.v) + (c.up ? -8 : 15);            // 文字基线
        const box = { x0: c.x - c.half - 1, x1: c.x + c.half + 1, y0: y - 10, y1: y + 2 };
        if (placed.some(q => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0)) continue;
        placed.push(box);
        parts.push('<text x="' + c.x + '" y="' + y + '" text-anchor="middle" font-size="10.5" fill="' + (s.labelColor || 'var(--plot-text)') + '">' + esc(c.txt) + '</text>');
      }
      return parts.join('');
    }
    _legend(pad, pw) {
      const items = this.series.filter(s => s.name && s.legend !== false);
      if (!items.length) return '';
      const fs = 11.5, lh = 17;
      const widths = items.map(s => 26 + textWidth(s.name, fs));
      const w = Math.max(...widths) + 10, h = items.length * lh + 6;
      let x = pad.l + pw - w - 6, y = pad.t + 6;
      if (this.opts.legend === 'left') x = pad.l + 6;
      const out = ['<g class="plot-legend"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="var(--plot-legend-bg)" stroke="var(--plot-frame)"/>'];
      items.forEach((s, i) => {
        const yy = y + 3 + lh * i + lh / 2;
        const c = s.color || 'var(--c-x)';
        if (s.type === 'stem' || s.type === 'points' || s.type === 'scatter') out.push(symbol(s.symbol || 'circle', x + 14, yy, 4, c, s.hollow));
        else if (s.type === 'xband' || s.type === 'area' || s.type === 'annulus') out.push('<rect x="' + (x + 6) + '" y="' + (yy - 5) + '" width="16" height="10" fill="' + c + '" opacity="0.4"/>');
        else out.push('<line x1="' + (x + 5) + '" y1="' + yy + '" x2="' + (x + 23) + '" y2="' + yy + '" stroke="' + c + '" stroke-width="2"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + '/>');
        out.push('<text x="' + (x + 28) + '" y="' + (yy + 4) + '" font-size="' + fs + '" fill="var(--plot-text)">' + esc(s.name) + '</text>');
      });
      out.push('</g>');
      return out.join('');
    }

    // ---------------- 交互 ----------------
    toData(px, py) {
      const d = this.domain;
      return { x: d.x0 + (px - this.pad.l) / this.pw * (d.x1 - d.x0), y: d.y0 + (1 - (py - this.pad.t) / this.ph) * (d.y1 - d.y0) };
    }
    _bind() {
      const svg = this.svg;
      let drag = null;
      const pos = (e) => { const r = svg.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
      svg.addEventListener('wheel', (e) => {
        if (this.opts.zoom === 'none' || !this.domain) return;
        e.preventDefault();
        const { px, py } = pos(e);
        const c = this.toData(px, py);
        const k = e.deltaY > 0 ? 1.18 : 1 / 1.18;
        const d = Object.assign({}, this.domain);
        const zx = !e.shiftKey || e.ctrlKey, zy = e.shiftKey || e.ctrlKey || this.opts.zoom === 'xy' || this.opts.equal;
        if (zx) { d.x0 = c.x - (c.x - d.x0) * k; d.x1 = c.x + (d.x1 - c.x) * k; }
        if (zy) { d.y0 = c.y - (c.y - d.y0) * k; d.y1 = c.y + (d.y1 - c.y) * k; }
        this.view = d;
        this._scheduleRender();
      }, { passive: false });
      svg.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || !this.domain) return;
        const { px, py } = pos(e);
        const hit = this._hitDraggable(px, py);
        if (hit) { drag = { type: 'point', hit }; e.preventDefault(); return; }
        if (this.opts.onClickData) {
          const dd = this.toData(px, py);
          if (this.opts.onClickData(dd.x, dd.y, e) === true) return;
        }
        drag = { type: 'pan', px, py, d: Object.assign({}, this.domain) };
        svg.classList.add('panning');
      });
      window.addEventListener('mousemove', (e) => {
        if (!drag) return;
        const { px, py } = pos(e);
        if (drag.type === 'point') {
          const dd = this.toData(px, py);
          if (this.opts.onPointDrag) this.opts.onPointDrag(drag.hit.si, drag.hit.i, dd.x, dd.y);
          return;
        }
        const d0 = drag.d;
        const dx = (px - drag.px) / this.pw * (d0.x1 - d0.x0), dy = (py - drag.py) / this.ph * (d0.y1 - d0.y0);
        this.view = { x0: d0.x0 - dx, x1: d0.x1 - dx, y0: d0.y0 + dy, y1: d0.y1 + dy };
        this._scheduleRender();
      });
      window.addEventListener('mouseup', () => {
        if (drag && drag.type === 'point' && this.opts.onPointDragEnd) this.opts.onPointDragEnd(drag.hit.si, drag.hit.i);
        drag = null; svg.classList.remove('panning');
      });
      svg.addEventListener('dblclick', (e) => {
        const { px, py } = pos(e);
        if (this.opts.onDblClickData) { const dd = this.toData(px, py); if (this.opts.onDblClickData(dd.x, dd.y, this._hitDraggable(px, py)) === true) return; }
        this.resetView();
      });
      svg.addEventListener('mousemove', (e) => { if (!drag) this._hover(pos(e)); });
      svg.addEventListener('mouseleave', () => this._hideHover());
    }
    _hitDraggable(px, py) {
      let best = null, bd = 11;
      this.series.forEach((s, si) => {
        if (!s.draggable) return;
        for (let i = 0; i < s.x.length; i++) {
          const dd = Math.hypot(this.X(s.x[i]) - px, this.Y(s.y[i]) - py);
          if (dd < bd) { bd = dd; best = { si, i }; }
        }
      });
      return best;
    }
    _hover({ px, py }) {
      if (!this.opts.hover || !this.domain || !this.hoverLayer) return;
      if (px < this.pad.l || px > this.pad.l + this.pw || py < this.pad.t || py > this.pad.t + this.ph) { this._hideHover(); return; }
      let best = null, bd = Infinity;
      this.series.forEach((s, si) => {
        if (s.hover === false || !(s.type === 'stem' || s.type === 'line' || s.type === 'points' || s.type === 'scatter')) return;
        const xy = s.type === 'points' || s.type === 'scatter';
        for (let i = 0; i < s.x.length; i++) {
          if (!Number.isFinite(s.y[i])) continue;
          const dx = this.X(s.x[i]) - px, dy = this.Y(s.y[i]) - py;
          // 茎线/曲线按横向距离为主，散点按二维距离
          const dist = xy ? Math.hypot(dx, dy) : Math.abs(dx) + Math.abs(dy) * 0.02;
          if (dist < bd) { bd = dist; best = { s, si, i }; }
        }
      });
      if (!best || bd > 40) { this._hideHover(); return; }
      const { s, i } = best;
      const x = this.X(s.x[i]), y = this.Y(s.y[i]);
      const c = s.color || 'var(--c-x)';
      this.hoverLayer.innerHTML = '<line x1="' + x + '" y1="' + this.pad.t + '" x2="' + x + '" y2="' + (this.pad.t + this.ph) + '" stroke="var(--plot-cross)" stroke-dasharray="3 3"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="6" fill="none" stroke="' + c + '" stroke-width="2"/>';
      let html;
      if (s.tip) html = s.tip(i);
      else if (this.opts.hoverFormat) html = this.opts.hoverFormat(s, i);
      else {
        const xs = this.opts.xPi ? fmtVal(s.x[i] / Math.PI, this.opts.hoverDigits) + 'π' : fmtVal(s.x[i], this.opts.hoverDigits);
        html = '<b>' + esc(s.name || '') + '</b> ' + esc(this.opts.xName || 'x') + ' = ' + xs + '<br>' + esc(this.opts.yName || 'y') + ' = ' + fmtVal(s.y[i], this.opts.hoverDigits);
      }
      this.tip.innerHTML = html;
      this.tip.style.display = 'block';
      const tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
      let tx = x + 12, ty = y - th - 10;
      if (tx + tw > this.W - 4) tx = x - tw - 12;
      if (ty < 2) ty = y + 12;
      this.tip.style.left = tx + 'px'; this.tip.style.top = ty + 'px';
    }
    _hideHover() { if (this.hoverLayer) this.hoverLayer.innerHTML = ''; this.tip.style.display = 'none'; }

    // ---------------- 导出 ----------------
    /** 生成可独立打开的 SVG 字符串（CSS 变量替换为当前主题的实际颜色） */
    toStandaloneSVG() {
      const cs = getComputedStyle(this.el);
      let s = new XMLSerializer().serializeToString(this.svg);
      s = s.replace(/var\((--[\w-]+)\)/g, (m, name) => cs.getPropertyValue(name).trim() || '#000');
      const font = cs.getPropertyValue('--font-ui').trim() || 'sans-serif';
      s = s.replace('<svg ', '<svg font-family="' + esc(font.replace(/"/g, "'")) + '" ');
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + s;
    }
    exportSVG(name) {
      UI.download((name || this.opts.exportName || this.opts.title || 'DSP-Studio图') + '.svg', this.toStandaloneSVG(), 'image/svg+xml');
    }
    exportPNG(name, scale) {
      const svg = this.toStandaloneSVG();
      const img = new Image();
      const k = scale || 2;
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = this.W * k; cv.height = this.H * k;
        const ctx = cv.getContext('2d');
        ctx.scale(k, k);
        ctx.drawImage(img, 0, 0, this.W, this.H);
        cv.toBlob(b => UI.download((name || this.opts.exportName || this.opts.title || 'DSP-Studio图') + '.png', b, 'image/png'), 'image/png');
      };
      img.onerror = () => UI.toast && UI.toast('PNG 导出失败，请改用 SVG 导出', 'error');
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }
  }

  function symbol(kind, x, y, r, c, hollow) {
    const fill = hollow ? 'var(--plot-area)' : c;
    switch (kind) {
      case 'x': case 'cross': {
        const k = r * 0.9;
        return '<path d="M' + (x - k) + ',' + (y - k) + 'L' + (x + k) + ',' + (y + k) + 'M' + (x - k) + ',' + (y + k) + 'L' + (x + k) + ',' + (y - k) + '" stroke="' + c + '" stroke-width="2.4" stroke-linecap="round"/>';
      }
      case 'o': return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="var(--plot-area)" fill-opacity="0.6" stroke="' + c + '" stroke-width="2.2"/>';
      case 'square': return '<rect x="' + (x - r) + '" y="' + (y - r) + '" width="' + 2 * r + '" height="' + 2 * r + '" fill="' + fill + '" stroke="' + c + '" stroke-width="1.4"/>';
      case 'diamond': return '<path d="M' + x + ',' + (y - r * 1.3) + 'L' + (x + r * 1.3) + ',' + y + 'L' + x + ',' + (y + r * 1.3) + 'L' + (x - r * 1.3) + ',' + y + 'Z" fill="' + fill + '" stroke="' + c + '" stroke-width="1.4"/>';
      case 'tri': return '<path d="M' + x + ',' + (y - r * 1.2) + 'L' + (x + r * 1.1) + ',' + (y + r * 0.8) + 'L' + (x - r * 1.1) + ',' + (y + r * 0.8) + 'Z" fill="' + fill + '" stroke="' + c + '" stroke-width="1.4"/>';
      default: return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '" stroke="' + c + '" stroke-width="1.4"/>';
    }
  }
  let measureCtx = null;
  function textWidth(t, fs) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = fs + 'px "Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC",sans-serif';
    return measureCtx.measureText(t).width;
  }

  /** 通用下载（Blob 或字符串） */
  UI.download = function (filename, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: (mime || 'text/plain') + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  };
  UI.Plot = Plot;
  UI.fmtVal = fmtVal;
  UI.fmtPi = fmtPi;
})(typeof globalThis !== 'undefined' ? globalThis : this);
