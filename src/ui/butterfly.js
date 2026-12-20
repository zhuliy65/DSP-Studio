/**
 * DSP Studio · 界面库 · FFT 蝶形流图（按真实算法轨迹动态生成的 SVG）
 * ------------------------------------------------------------
 * 输入为 DSP.fft.ditTrace / difTrace 的完整运算记录：每一级、每个蝶形的上下节点、旋转因子指数 p、
 * 输入 a/b 与输出。图中位置、连线、旋转因子标注全部由记录计算得到，不使用任何固定图片。
 *   DIT：旋转因子标在蝶形下支路的输入端（先乘 W 再加减）；
 *   DIF：旋转因子标在蝶形下支路的输出端（先加减再乘 W）。
 * 交互：点击蝶形（或节点）选中；滚轮缩放、拖动平移、双击复位；已执行/当前/未执行三种着色。
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
  const sup = (n) => String(n).split('').map(c => SUP[c] || c).join('');
  const sub = (n) => String(n).split('').map(c => SUB[c] || c).join('');
  UI.supStr = sup; UI.subStr = sub;

  class Butterfly {
    constructor(el, opts) {
      this.el = el;
      this.opts = Object.assign({ onSelect: null }, opts || {});
      this.st = { trace: null, done: 0, selected: null, showValues: true, showBinary: true, digits: 3, title: '' };
      this.el.classList.add('bfly');
      this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.svg.setAttribute('class', 'bfly-svg');
      this.el.appendChild(this.svg);
      this.zoom = { k: 1, tx: 0, ty: 0 };
      this._bind();
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.el);
    }
    set(o) { Object.assign(this.st, o); this.render(); }
    _bind() {
      let drag = null;
      this.svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = this.svg.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const f = e.deltaY > 0 ? 1 / 1.15 : 1.15;
        const k = Math.max(0.5, Math.min(6, this.zoom.k * f));
        const ff = k / this.zoom.k;
        this.zoom.tx = px - (px - this.zoom.tx) * ff; this.zoom.ty = py - (py - this.zoom.ty) * ff; this.zoom.k = k;
        this._applyZoom();
        // 缩放后重新排版（放大到足够行高时显示节点数值与全部旋转因子标注）
        if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); });
      }, { passive: false });
      this.svg.addEventListener('mousedown', (e) => {
        const t = e.target.closest('[data-bf]');
        if (t) { const id = +t.getAttribute('data-bf'); if (this.opts.onSelect) this.opts.onSelect(id); return; }
        drag = { x: e.clientX, y: e.clientY, tx: this.zoom.tx, ty: this.zoom.ty };
      });
      window.addEventListener('mousemove', (e) => { if (!drag) return; this.zoom.tx = drag.tx + e.clientX - drag.x; this.zoom.ty = drag.ty + e.clientY - drag.y; this._applyZoom(); });
      window.addEventListener('mouseup', () => { drag = null; });
      this.svg.addEventListener('dblclick', () => { this.zoom = { k: 1, tx: 0, ty: 0 }; this.render(); });
      this.svg.addEventListener('mousemove', (e) => {
        const t = e.target.closest('[data-node]');
        const tip = this.el.querySelector('.plot-tip');
        if (!t || !tip) { if (tip) tip.style.display = 'none'; return; }
        tip.innerHTML = t.getAttribute('data-tip');
        tip.style.display = 'block';
        const r = this.el.getBoundingClientRect();
        tip.style.left = (e.clientX - r.left + 12) + 'px'; tip.style.top = (e.clientY - r.top + 12) + 'px';
      });
    }
    _applyZoom() { const g = this.svg.querySelector('.bfly-root'); if (g) g.setAttribute('transform', 'translate(' + this.zoom.tx + ',' + this.zoom.ty + ') scale(' + this.zoom.k + ')'); }

    render() {
      const tr = this.st.trace;
      const W = this.el.clientWidth, H = this.el.clientHeight;
      if (!tr || !W || !H) return;
      if (!this.el.querySelector('.plot-tip')) { const tip = document.createElement('div'); tip.className = 'plot-tip'; this.el.appendChild(tip); }
      const N = tr.N, M = tr.M, dit = tr.algo === 'DIT';
      const fmt = (z) => global.DSP.C.fmt(z, this.st.digits);
      const showBin = this.st.showBinary;
      const tOff = this.st.title ? 20 : 0;     // 顶部标题占用的高度
      const topH = 44 + tOff, botH = 10, rightW = 56;
      const rowH = (H - topH - botH) / N;
      const zk = this.zoom.k;                  // 缩放后行高变大，可显示更多标注
      const effH = rowH * zk;
      const showVals = this.st.showValues && effH >= 26;
      // v1.0.1（S15）：字号下限由 9 提高到 10.5，次要标注（W 指数、−1、数值、二进制）下限 9～10，32 点时仍可读；只改显示，不动 FFT 数值
      const fs = Math.max(10.5, Math.min(12.5, rowH * 0.6));
      // 左侧标签宽度按内容估算：二进制“iii→rrr” + “x(k)” + 数值
      const chW = fs * 0.62;
      const binW = showBin && dit ? (2 * M + 1) * chW * 0.85 + 10 : 0;
      let valW = 0;
      if (showVals) tr.stages[0].values.forEach(v => { valW = Math.max(valW, (fmt(v).length + 2) * chW * 0.8); });
      const leftW = Math.max(56, binW + (String(N - 1).length + 3) * chW + valW + 16);
      const gap = (W - leftW - rightW) / M;
      const xCol = (m) => leftW + m * gap;
      const yRow = (i) => topH + rowH * (i + 0.5);
      const done = this.st.done;
      const sel = this.st.selected;
      // 每个节点（列 m、位置 i）的值是否已经算出
      const nodeReady = (m, i) => {
        if (m === 0) return true;
        const bf = tr.stages[m].butterflies.find(b => b.top === i || b.bot === i);
        return bf.id < done;
      };
      const out = [];
      out.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--plot-bg)"/>');
      if (this.st.title) out.push('<text x="10" y="16" font-size="12.5" font-weight="600" fill="var(--plot-title)">' + esc(this.st.title) + '</text>');
      out.push('<g class="bfly-root" transform="translate(' + this.zoom.tx + ',' + this.zoom.ty + ') scale(' + this.zoom.k + ')">');
      // 级标题
      for (let m = 1; m <= M; m++) {
        const st = tr.stages[m];
        const cx = (xCol(m - 1) + xCol(m)) / 2;
        const ps = st.twiddleExps.map(p => Math.abs(p)).filter((v, i, a) => a.indexOf(v) === i);
        const pTxt = ps.length > 6 ? ps.slice(0, 3).join(',') + ',…,' + ps[ps.length - 1] : ps.join(',');
        const active = st.butterflies.some(b => b.id === sel);
        out.push('<text x="' + cx + '" y="' + (15 + tOff) + '" text-anchor="middle" font-size="12" font-weight="600" fill="' + (active ? 'var(--c-hl)' : 'var(--plot-title)') + '">第 ' + m + ' 级</text>');
        out.push('<text x="' + cx + '" y="' + (31 + tOff) + '" text-anchor="middle" font-size="10.5" fill="var(--plot-text)">跨距 ' + st.span + ' · p∈{' + (st.twiddleExps[0] < 0 || (st.twiddleExps.length > 1 && st.twiddleExps[1] < 0) ? '−' : '') + pTxt + '}</text>');
      }
      // 列底色（已完成级）
      // 连线
      const wires = [], hits = [], labels = [];
      for (let m = 1; m <= M; m++) {
        const x0 = xCol(m - 1), x1 = xCol(m);
        const c1 = x0 + gap * (dit ? 0.34 : 0.18), c2 = x1 - gap * (dit ? 0.16 : 0.36);
        tr.stages[m].butterflies.forEach(b => {
          const yt = yRow(b.top), yb = yRow(b.bot);
          const isSel = b.id === sel, isDone = b.id < done, isNext = b.id === done;
          const col = isSel ? 'var(--c-hl)' : (isDone ? 'var(--c-x)' : (isNext ? 'var(--c-h)' : 'var(--c-env)'));
          const wdt = isSel ? 2.4 : (isDone || isNext ? 1.4 : 1);
          const op = isSel || isDone || isNext ? 1 : 0.55;
          const d = 'M' + x0 + ',' + yt + 'L' + x1 + ',' + yt + 'M' + x0 + ',' + yb + 'L' + x1 + ',' + yb + 'M' + c1 + ',' + yt + 'L' + c2 + ',' + yb + 'M' + c1 + ',' + yb + 'L' + c2 + ',' + yt;
          wires.push('<path d="' + d + '" stroke="' + col + '" stroke-width="' + wdt + '" fill="none" opacity="' + op + '"/>');
          hits.push('<path data-bf="' + b.id + '" d="' + d + '" stroke="transparent" stroke-width="' + Math.max(8, rowH * 0.5) + '" fill="none" style="cursor:pointer"><title>第' + m + '级蝶形：节点 ' + b.top + ' 与 ' + b.bot + '，W' + sub(N) + sup(b.p) + '</title></path>');
          // 旋转因子与 −1 标注
          const showW = isSel || (effH >= 16 && !(b.p === 0 && effH < 22));
          const wTxt = 'W' + sub(N) + sup(b.p);
          const wColor = isSel ? 'var(--c-hl)' : 'var(--c-w)';
          if (showW) {
            if (dit) labels.push('<text x="' + (x0 + 3) + '" y="' + (yb - 3) + '" font-size="' + Math.max(10, fs - 0.5) + '" fill="' + wColor + '" font-weight="' + (isSel ? 700 : 500) + '">' + wTxt + '</text>');
            else labels.push('<text x="' + (x1 - 3) + '" y="' + (yb - 3) + '" text-anchor="end" font-size="' + Math.max(10, fs - 0.5) + '" fill="' + wColor + '" font-weight="' + (isSel ? 700 : 500) + '">' + wTxt + '</text>');
          }
          if (effH >= 18 || isSel) {
            const xm = dit ? x1 - 3 : c2 + 3;
            labels.push('<text x="' + xm + '" y="' + (yb + fs + 1) + '" text-anchor="' + (dit ? 'end' : 'start') + '" font-size="' + Math.max(9.5, fs - 1.5) + '" fill="var(--muted)">−1</text>');
          }
        });
      }
      out.push('<g>' + wires.join('') + '</g>');
      out.push('<g>' + labels.join('') + '</g>');
      // 节点
      const nodes = [];
      for (let m = 0; m <= M; m++) {
        for (let i = 0; i < N; i++) {
          const x = xCol(m), y = yRow(i);
          const ready = nodeReady(m, i);
          const selB = sel != null ? this._findBf(sel) : null;
          const isIn = selB && ((m === selB.stage - 1) && (i === selB.top || i === selB.bot));
          const isOut = selB && ((m === selB.stage) && (i === selB.top || i === selB.bot));
          const val = tr.stages[m].values[i];
          const r = isIn || isOut ? 4.6 : 3.2;
          const fill = isOut ? 'var(--c-hl)' : (isIn ? 'var(--c-h)' : (ready ? 'var(--c-x)' : 'var(--plot-area)'));
          const tipTxt = '第 ' + m + ' 级输出 · 位置 ' + i + '<br>' + (ready ? '值 = ' + esc(fmt(val)) : '尚未计算');
          nodes.push('<circle data-node="1" data-tip="' + esc(tipTxt) + '" cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '" stroke="' + (ready ? fill : 'var(--c-env)') + '" stroke-width="1.3"/>');
          if (showVals && ready && m > 0 && m < M) nodes.push('<text x="' + (x + 5) + '" y="' + (y - 4) + '" font-size="' + Math.max(9.5, fs - 1.5) + '" fill="' + (isOut ? 'var(--c-hl)' : 'var(--plot-text)') + '">' + esc(fmt(val)) + '</text>');
        }
      }
      out.push('<g>' + nodes.join('') + '</g>');
      // 左右标签
      const lab = [];
      for (let i = 0; i < N; i++) {
        const y = yRow(i) + fs * 0.35;
        const inIdx = dit ? tr.order[i] : i;
        const outIdx = dit ? i : tr.order[i];
        const v0 = tr.stages[0].values[i];
        lab.push('<text x="' + (xCol(0) - 7) + '" y="' + y + '" text-anchor="end" font-size="' + fs + '" fill="var(--c-x)">' + (tr.inverse ? (tr.conj ? 'X*' : 'X') : 'x') + '(' + inIdx + ')' + (showVals ? '<tspan fill="var(--muted)" font-size="' + Math.max(9, fs - 2) + '"> =' + esc(fmt(v0)) + '</tspan>' : '') + '</text>');
        if (showBin && dit) lab.push('<text x="4" y="' + y + '" font-size="' + Math.max(9, fs - 2) + '" fill="var(--muted)" font-family="var(--font-mono)">' + i.toString(2).padStart(M, '0') + '→' + inIdx.toString(2).padStart(M, '0') + '</text>');
        if (showBin && !dit) lab.push('<text x="' + (W - 4) + '" y="' + (y + fs) + '" text-anchor="end" font-size="' + Math.max(9, fs - 2.5) + '" fill="var(--muted)" font-family="var(--font-mono)">' + i.toString(2).padStart(M, '0') + '→' + outIdx.toString(2).padStart(M, '0') + '</text>');
        const ready = nodeReady(M, i);
        lab.push('<text x="' + (xCol(M) + 7) + '" y="' + y + '" font-size="' + fs + '" fill="' + (ready ? 'var(--c-y)' : 'var(--muted)') + '" font-weight="' + (ready ? 600 : 400) + '">' + (tr.inverse ? (tr.conj ? 'Nx*' : 'Nx') : 'X') + '(' + outIdx + ')</text>');
      }
      out.push('<g>' + lab.join('') + '</g>');
      out.push('<g>' + hits.join('') + '</g>');
      out.push('</g>');
      this.svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      this.svg.setAttribute('width', W); this.svg.setAttribute('height', H);
      this.svg.innerHTML = out.join('');
    }
    _findBf(id) {
      const tr = this.st.trace;
      for (let m = 1; m <= tr.M; m++) { const b = tr.stages[m].butterflies.find(x => x.id === id); if (b) return b; }
      return null;
    }
    /** 导出 SVG（替换 CSS 变量） */
    toStandaloneSVG() {
      const cs = getComputedStyle(this.el);
      let s = new XMLSerializer().serializeToString(this.svg);
      s = s.replace(/var\((--[\w-]+)\)/g, (m, name) => cs.getPropertyValue(name).trim() || '#000');
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + (s.indexOf('xmlns=') < 0 ? s.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ') : s).replace('<svg ', '<svg font-family="Microsoft YaHei, sans-serif" ');
    }
  }
  UI.Butterfly = Butterfly;
})(typeof globalThis !== 'undefined' ? globalThis : this);
