/**
 * DSP Studio · 模块二：线性卷积与循环卷积
 * ------------------------------------------------------------
 * 线性卷积：翻转 → 移位 → 相乘 → 求和 的逐步动画（h(n−m) 平滑滑动），支持负起点序列；竖式（对位相乘）表。
 * 循环卷积：三种方法互相验证——① 定义式（模 N 下标、同心圆图）；② 线性卷积按 N 折叠（显示混叠位置）；
 *          ③ DFT 法 X(k)H(k) → IDFT；可切换 N，观察 N ≥ L1+L2−1 时与线性卷积一致。
 * 数学全部来自 DSP.conv / DSP.dft（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const fmtN = (v) => K.fn(v, 4);

  const DEFAULTS = { mode: 'lin', x: '1, 2, 3', xn0: 0, h: '1, 1, 1', hn0: 0, N: 4, detail: true, preview: false, ring: true };
  const PRESETS = [
    { name: '{1,2,3} * {1,1,1}', desc: '最基本的线性卷积：长度 3+3−1=5', p: { mode: 'lin', x: '1, 2, 3', xn0: 0, h: '1, 1, 1', hn0: 0 } },
    { name: '负起点序列', desc: 'x(n)={1, 2↑, 3}（x(−1)=1），h(n)={1↑, −1}：y 的起点 = 两起点之和 = −1', p: { mode: 'lin', x: '1, 2↑, 3', xn0: -1, h: '1↑, -1', hn0: 0 } },
    { name: 'R₄ * R₄ → 三角', desc: '两个矩形序列卷积得到三角序列', p: { mode: 'lin', x: '1, 1, 1, 1', xn0: 0, h: '1, 1, 1, 1', hn0: 0 } },
    { name: '差分 h={1,−1}', desc: '与 {1,−1} 卷积 = 一阶差分 x(n)−x(n−1)', p: { mode: 'lin', x: '0, 1, 2, 3, 2, 1', xn0: 0, h: '1, -1', hn0: 0 } },
    { name: '循环 N=4（有混叠）', desc: '{1,2,3,4}⊛{1,1,1}，N=4 < 6：前两点混叠', p: { mode: 'circ', x: '1, 2, 3, 4', xn0: 0, h: '1, 1, 1', hn0: 0, N: 4 } },
    { name: '循环 N=5（部分混叠）', desc: 'N=5：只有 n=0 混叠', p: { mode: 'circ', x: '1, 2, 3, 4', xn0: 0, h: '1, 1, 1', hn0: 0, N: 5 } },
    { name: '循环 N=6（=线性）', desc: 'N = L1+L2−1 = 6：循环卷积等于线性卷积', p: { mode: 'circ', x: '1, 2, 3, 4', xn0: 0, h: '1, 1, 1', hn0: 0, N: 6 } },
    { name: '循环 N=8（补零更多）', desc: 'N > L1+L2−1：末尾多出零，结果仍等于线性卷积', p: { mode: 'circ', x: '1, 2, 3, 4', xn0: 0, h: '1, 1, 1', hn0: 0, N: 8 } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let S = null;              // 当前计算结果
    let steps = [], cur = 0;   // 分步状态
    let cancelAnim = null, shownN = null, shownFlip = 1;

    // ---------- 中间图形 ----------
    let pA, pB, pC, pD;
    let builtMode = null;
    function buildPlots() {
      if (builtMode === P.mode) return;
      builtMode = P.mode;
      if (P.mode === 'lin') {
        const cells = K.grid(lab.center, { cols: '1fr', rows: '1.25fr 1fr 1fr', cells: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
        pA = K.plot(cells.a, { title: 'x(m) 与 h(n−m)', xLabel: 'm', xInteger: true, xName: 'm', labelsTopPad: true, exportName: '卷积_翻转移位' });
        pB = K.plot(cells.b, { title: '乘积 x(m)·h(n−m)', xLabel: 'm', xInteger: true, xName: 'm', labelsTopPad: true, exportName: '卷积_乘积' });
        pC = K.plot(cells.c, { title: '输出 y(n)', xLabel: 'n', xInteger: true, xName: 'n', yName: 'y(n)', labelsTopPad: true, exportName: '卷积_输出',
          onClickData: (x) => { const i = Math.round(x) - S.lin.n0; if (S && i >= 0 && i < S.lin.y.length) { gotoOutput(i); return true; } return false; } });
        pD = null;
      } else {
        const cells = K.grid(lab.center, { cols: '1.25fr 1fr', rows: '1fr 1fr', cells: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] });
        pA = K.plot(cells.a, { title: 'x(m) 与 h((n−m))_N R_N(m)', xLabel: 'm', xInteger: true, xName: 'm', labelsTopPad: true, exportName: '循环卷积_定义式' });
        pB = K.plot(cells.b, { title: '同心圆法', equal: true, zoom: 'xy', grid: false, legend: false, compact: true, exportName: '循环卷积_同心圆' });
        pC = K.plot(cells.c, { title: '方法②：线性卷积按 N 分段折叠', xLabel: 'n', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '循环卷积_折叠' });
        pD = K.plot(cells.d, { title: '循环卷积 y_c(n) 与线性卷积 y(n)', xLabel: 'n', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '循环卷积_结果',
          onClickData: (x) => { const n = Math.round(x); if (S && n >= 0 && n < P.N) { player.go(n + 1); return true; } return false; } });
      }
    }

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);

    const pIn = w.panel('运算与输入');
    const modeSeg = w.seg(null, [{ value: 'lin', label: '线性卷积 y=x*h' }, { value: 'circ', label: '循环卷积 x⊛h' }], P.mode, (v) => { P.mode = v; syncVis(); recompute(true); });
    pIn.body.appendChild(modeSeg.el);
    const seqVal = (extra) => K.validator(K.parseReal, (r) => (r.values.length > 24 ? '最多 24 点' : (extra ? extra(r) : '')));
    const xIn = w.text('x(n)（实数序列，逗号分隔；在某项前或后加 ↑ 或 @ 标出 n=0 位置）', P.x, (v) => { P.x = v; fromMarker('x'); recompute(true); }, { validate: seqVal() });
    const xn0 = w.num('x(n) 的起点 n₀', { value: P.xn0, min: -20, max: 20, step: 1, int: true, onChange: (v) => { P.xn0 = v; recompute(true); } });
    const hIn = w.text('h(n)（实数序列）', P.h, (v) => { P.h = v; fromMarker('h'); recompute(true); }, { validate: seqVal() });
    const hn0 = w.num('h(n) 的起点 n₀', { value: P.hn0, min: -20, max: 20, step: 1, int: true, onChange: (v) => { P.hn0 = v; recompute(true); } });
    const nBox = h('div');
    const nNum = w.num('循环卷积点数 N', { value: P.N, min: 1, max: 32, step: 1, int: true, slider: true, sliderMin: 1, sliderMax: 16,
      onChange: (v) => { P.N = v; recompute(true); }, hint: '两序列长度都必须 ≤ N；N ≥ L₁+L₂−1 时与线性卷积相同' });
    nBox.appendChild(nNum.el);
    // v1.0.1（一致性检查）：循环卷积只在 0～N−1 上定义，说明起点设置与 ↑ 标记在此模式下不起作用（以前是静默忽略）
    nBox.appendChild(K.note('循环卷积按 n=0,1,…,N−1 计：两个序列都从第一项起视为 n=0，输入中的 ↑/@ 标记和起点设置在此模式下不起作用。'));
    const startBox = h('div', { class: 'row2' }, [xn0.el, hn0.el]);
    pIn.body.appendChild(xIn.el); pIn.body.appendChild(hIn.el); pIn.body.appendChild(startBox); pIn.body.appendChild(nBox);
    const detT = w.toggle('细分步骤（移位 / 相乘 / 求和 分开播放）', P.detail, (v) => { P.detail = v; recompute(true); });
    const preT = w.toggle('预先显示完整结果（淡色）', P.preview, (v) => { P.preview = v; draw(false); });
    const linOpts = h('div', {}, [detT.el, preT.el]);
    pIn.body.appendChild(linOpts);
    side.appendChild(pIn.el);

    const pCur = w.panel('当前步骤');
    const curBox = h('div', { class: 'note' });
    pCur.body.appendChild(curBox);
    side.appendChild(pCur.el);
    const pRes = w.panel('结果与验证');
    const resKv = w.kv([]);
    pRes.body.appendChild(resKv.el);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 2, interval: 900, onStep: (i) => { const prev = cur; cur = i; draw(true, prev); }, labels: (i) => stepLabel(i) });
    const tabs = w.tabs([{ id: 'calc', title: '逐点计算表' }, { id: 'aux', title: '竖式（对位相乘）' }, { id: 'm3', title: '三种方法对照' }, { id: 'why', title: '要点' }]);
    lab.bottom.appendChild(player.el);
    lab.bottom.appendChild(tabs.el);
    const calcBox = h('div', { class: 'tbl-wrap' }); tabs.panes.calc.appendChild(calcBox);
    const auxBox = h('div', { class: 'tbl-wrap' }); tabs.panes.aux.appendChild(auxBox);
    const m3Box = h('div', { class: 'tbl-wrap' }); tabs.panes.m3.appendChild(m3Box);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(KEYS) + '</div>';

    function fromMarker(which) {
      try {
        const r = K.parseReal(which === 'x' ? P.x : P.h);
        if (r.zeroIndex != null) { const n0 = -r.zeroIndex; if (which === 'x') { P.xn0 = n0; xn0.set(n0, true); } else { P.hn0 = n0; hn0.set(n0, true); } }
      } catch (e) { /* 输入框自己会提示错误 */ }
    }
    function syncVis() {
      const circ = P.mode === 'circ';
      nBox.style.display = circ ? '' : 'none';
      startBox.style.display = circ ? 'none' : '';
      linOpts.style.display = circ ? 'none' : '';
      tabs.bar.children[1].style.display = circ ? 'none' : '';
      tabs.bar.children[2].innerHTML = circ ? '三种方法对照' : '与循环卷积的关系';
      if (circ && tabs.current() === 'aux') tabs.show('calc');
    }

    // ---------- 计算 ----------
    function recompute(resetStep) {
      let x, hh;
      try { x = K.parseReal(P.x).values; hh = K.parseReal(P.h).values; } catch (e) { return; }
      buildPlots();
      S = { x, h: hh, mode: P.mode };
      if (P.mode === 'lin') {
        S.lin = DSP.conv.linconvSteps(x, hh, P.xn0, P.hn0);
        steps = [{ ph: 'orig' }, { ph: 'flip' }];
        S.lin.steps.forEach((st, i) => {
          if (P.detail) { steps.push({ ph: 'shift', i }); steps.push({ ph: 'mul', i }); }
          steps.push({ ph: 'sum', i });
        });
      } else {
        const N = P.N;
        if (x.length > N || hh.length > N) {
          S.err = '两序列长度（' + x.length + '、' + hh.length + '）必须都 ≤ N=' + N + '，请增大 N';
          nNum.el.classList.add('invalid');
          N < Math.max(x.length, hh.length) && UI.toast(S.err, 'warn');
          P.N = Math.max(x.length, hh.length); nNum.set(P.N, true);
        }
        nNum.el.classList.remove('invalid');
        S.def = DSP.conv.circconvDef(x, hh, P.N);
        S.fold = DSP.conv.circconvFold(x, hh, P.N);
        S.dft = DSP.conv.circconvDFT(x, hh, P.N);
        S.ylin = DSP.conv.linconv(x, hh, 0, 0).y;
        steps = [{ ph: 'flip' }];
        for (let n = 0; n < P.N; n++) steps.push({ ph: 'circ', n });
      }
      player.setCount(steps.length);
      if (resetStep) { cur = 0; player.go(0, true); }
      else cur = Math.min(cur, steps.length - 1);
      api.store.set('params', P);
      shownN = null;
      draw(false);
      updateTables();
    }
    function gotoOutput(i) {
      const k = steps.findIndex(s => s.ph === 'sum' && s.i === i);
      if (k >= 0) player.go(k);
    }
    function stepLabel(i) {
      const st = steps[i];
      if (!st || !S) return '';
      if (st.ph === 'orig') return '原始序列 x(m) 与 h(m)（自变量换成 m）';
      if (st.ph === 'flip') return S.mode === 'lin' ? '翻转：h(m) → h(−m)' : '循环翻转：h(m) → h((−m))_N R_N(m)';
      if (st.ph === 'circ') return '计算 y_c(' + st.n + ')：h((' + st.n + '−m))_N 与 x(m) 对应相乘再求和';
      const n = S.lin.steps[st.i].n;
      if (st.ph === 'shift') return '移位：h(−m) 平移 ' + n + ' 得 h(' + n + '−m)' + (n < 0 ? '（向左）' : (n > 0 ? '（向右）' : ''));
      if (st.ph === 'mul') return '相乘：x(m)·h(' + n + '−m)';
      return '求和：y(' + n + ') = ' + fmtN(S.lin.steps[st.i].sum);
    }

    // ---------- 绘图 ----------
    function draw(animate, prevIdx) {
      if (!S) return;
      if (cancelAnim) { cancelAnim(); cancelAnim = null; }
      const st = steps[cur];
      if (S.mode === 'lin') {
        // 目标：翻转程度 flip（1=未翻转，−1=已翻转）、平移量 n
        let tgtFlip = st.ph === 'orig' ? 1 : -1;
        let tgtN = st.ph === 'orig' || st.ph === 'flip' ? 0 : S.lin.steps[st.i].n;
        const fromFlip = shownN == null ? tgtFlip : shownFlip, fromN = shownN == null ? tgtN : shownN;
        if (animate && (fromFlip !== tgtFlip || fromN !== tgtN)) {
          cancelAnim = K.animate(Math.min(700, 260 + 90 * Math.abs(tgtN - fromN)), (t) => drawLin(st, fromFlip + (tgtFlip - fromFlip) * t, fromN + (tgtN - fromN) * t, t < 1), () => { cancelAnim = null; });
        } else drawLin(st, tgtFlip, tgtN, false);
        shownFlip = tgtFlip; shownN = tgtN;
      } else {
        const tgtN = st.ph === 'flip' ? 0 : st.n;
        const fromN = shownN == null ? tgtN : shownN;
        if (animate && fromN !== tgtN && Math.abs(tgtN - fromN) <= 2) {
          cancelAnim = K.animate(380, (t) => drawCirc(st, fromN + (tgtN - fromN) * t, t < 1), () => { cancelAnim = null; });
        } else drawCirc(st, tgtN, false);
        shownN = tgtN;
      }
      updateSide();
      highlightTables();
    }

    /** 线性卷积绘图：flip ∈ [−1,1] 连续变化（翻转动画），nS 为当前（可为小数的）平移量 */
    function drawLin(st, flip, nS, moving) {
      const L = S.lin, x = S.x, hh = S.h, nx0 = P.xn0, nh0 = P.hn0;
      const xEnd = nx0 + x.length - 1, hEnd = nh0 + hh.length - 1;
      const yN0 = L.n0, yN1 = L.n0 + L.y.length - 1;
      // 横轴固定为整个滑动过程覆盖的范围，避免画面跳动
      const mMin = Math.min(nx0, nh0, -hEnd, yN0 - hEnd) - 1, mMax = Math.max(xEnd, hEnd, -nh0, yN1 - nh0) + 1;
      const xm = K.range(nx0, xEnd);
      // h 的位置：未翻转时 m = k；翻转并平移后 m = nS − k（k 为 h 的原下标）
      const hk = K.range(nh0, hEnd);
      const hPos = hk.map(k => (flip >= 0 ? 1 : 1) * (flip * k) + (flip < 1 ? nS * (1 - flip) / 2 : 0));
      const isOrig = st.ph === 'orig';
      const hName = isOrig ? 'h(m)' : (st.ph === 'flip' ? 'h(−m)' : 'h(' + Math.round(nS) + '−m)');
      const series = [
        { type: 'stem', x: xm, y: x, color: 'var(--c-x)', name: 'x(m)', labels: xm.length <= 16 },
        { type: 'stem', x: hPos.map(v => v + 0.14), y: hh, color: 'var(--c-h)', name: hName, hollow: true, labels: !moving && hk.length <= 16, tip: (i) => 'h(' + hk[i] + ') = ' + fmtN(hh[i]) + '<br>位于 m = ' + Math.round(hPos[i]) }
      ];
      let m1 = null, m2 = null;
      if (!moving && st.ph !== 'orig' && st.ph !== 'flip') {
        const info = L.steps[st.i];
        m1 = info.m1; m2 = info.m2;
        if (m1 <= m2) series.unshift({ type: 'xband', x0: m1 - 0.5, x1: m2 + 0.5, color: 'var(--c-hl)', opacity: 0.08, label: '重叠区 m=' + m1 + '～' + m2 });
        else series.unshift({ type: 'xband', x0: mMin, x1: mMax, color: 'var(--c-env)', opacity: 0.05, label: '无重叠 → y(n)=0' });
      }
      series.push({ type: 'vline', x: isOrig ? 0 : nS, color: 'var(--muted)', dash: '3 3', label: isOrig ? '' : 'm = n = ' + Math.round(nS) });
      pA.setOptions({ xDomain: [mMin, mMax], title: isOrig ? '原始序列：x(m) 与 h(m)' : (st.ph === 'flip' ? '翻转：h(m) → h(−m)（关于 m=0 镜像）' : '移位：h(n−m) = h(−(m−n))，即 h(−m) 右移 n') }).setSeries(series);

      // 乘积
      const prodSeries = [];
      if (!moving && (st.ph === 'mul' || st.ph === 'sum')) {
        const info = L.steps[st.i];
        const pm = info.terms.map(t => t.m), pv = info.terms.map(t => t.prod);
        if (pm.length) prodSeries.push({ type: 'stem', x: pm, y: pv, color: 'var(--c-hl)', name: 'x(m)h(' + info.n + '−m)', labels: true });
        pB.setOptions({ xDomain: [mMin, mMax], title: '乘积 x(m)·h(' + info.n + '−m)　求和 = ' + fmtN(info.sum) });
      } else pB.setOptions({ xDomain: [mMin, mMax], title: '乘积 x(m)·h(n−m)（移位后显示）' });
      prodSeries.push({ type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 });
      pB.setSeries(prodSeries);

      // 输出
      const nAll = K.range(yN0, yN1);
      const doneUpTo = st.ph === 'sum' ? st.i : (st.ph === 'orig' || st.ph === 'flip' ? -1 : st.i - 1);
      const ys = [];
      const dn = nAll.filter((n, i) => i <= doneUpTo), dv = L.y.filter((v, i) => i <= doneUpTo);
      if (P.preview) ys.push({ type: 'stem', x: nAll, y: L.y, color: 'var(--c-env)', hollow: true, name: '完整结果（预览）', opacity: 0.6 });
      if (dn.length) ys.push({ type: 'stem', x: dn, y: dv, color: 'var(--c-y)', name: 'y(n) 已算出', labels: dn.length <= 24, highlight: st.ph === 'sum' ? [dn.length - 1] : [] });
      ys.push({ type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 });
      const yr = rangeOf(L.y.concat([0]));
      pC.setOptions({ xDomain: [Math.min(mMin, yN0 - 1), Math.max(mMax, yN1 + 1)], yDomain: [yr[0] - 0.12 * (yr[1] - yr[0] || 1), yr[1] + 0.22 * (yr[1] - yr[0] || 1)],
        title: '输出 y(n)，n = ' + yN0 + '～' + yN1 + '（长度 ' + L.y.length + ' = ' + x.length + '+' + hh.length + '−1）' }).setSeries(ys);
    }
    function rangeOf(a) { let lo = Infinity, hi = -Infinity; a.forEach(v => { if (v < lo) lo = v; if (v > hi) hi = v; }); return [lo, hi]; }

    /** 循环卷积绘图：nS 可为小数（旋转动画） */
    function drawCirc(st, nS, moving) {
      const N = P.N, x = S.x, hh = S.h;
      const xs = K.range(0, N - 1).map(m => (m < x.length ? x[m] : 0));
      const hs = K.range(0, N - 1).map(m => (m < hh.length ? hh[m] : 0));
      const n = Math.round(nS);
      const isFlip = st.ph === 'flip';
      // (a) 定义式：主值区间内的 h((n−m))_N，外侧淡显周期延拓
      const ext = [], extV = [], inn = [], innV = [];
      for (let m = -N; m < 2 * N; m++) {
        const v = hs[DSP.conv.mod(n - m, N)];
        if (m >= 0 && m < N) { inn.push(m); innV.push(v); } else { ext.push(m); extV.push(v); }
      }
      const yc = S.def.y.map(z => z.re);
      const sA = [
        { type: 'xband', x0: -0.5, x1: N - 0.5, color: 'var(--accent)', opacity: 0.06, label: '主值区间 0～N−1' },
        { type: 'stem', x: K.range(0, N - 1), y: xs, color: 'var(--c-x)', name: 'x(m)', labels: N <= 16 },
        { type: 'stem', x: ext.map(v => v + 0.14), y: extV, color: 'var(--c-env)', hollow: true, name: '周期延拓 h((n−m))_N', opacity: 0.7 },
        { type: 'stem', x: inn.map(v => v + 0.14), y: innV, color: 'var(--c-h)', hollow: true, name: isFlip ? 'h((−m))_N' : 'h((' + n + '−m))_N', labels: N <= 16 }
      ];
      pA.setOptions({ xDomain: [-N - 0.6, 2 * N - 0.4], title: isFlip ? '循环翻转：h((−m))_N R_N(m)' : '定义式：y_c(' + n + ') = Σ x(m)·h((' + n + '−m))_N，m=0～' + (N - 1) }).setSeries(sA);
      // (b) 同心圆：外圈 x(m) 顺时针排列；内圈把 h 逆序排列并随 n 转动，径向对齐的两数相乘
      const sB = [{ type: 'circle', cx: 0, cy: 0, r: 1, color: 'var(--c-x)', width: 1 }, { type: 'circle', cx: 0, cy: 0, r: 0.62, color: 'var(--c-h)', width: 1 }];
      const ang = (pos) => Math.PI / 2 - 2 * Math.PI * pos / N;
      for (let m = 0; m < N; m++) {
        const a = ang(m);
        sB.push({ type: 'text', x: 1.2 * Math.cos(a), y: 1.2 * Math.sin(a), text: 'x(' + m + ')=' + fmtN(xs[m]), color: 'var(--c-x)', size: N > 10 ? 9.5 : 11, dy: 4 });
        sB.push({ type: 'points', x: [Math.cos(a)], y: [Math.sin(a)], color: 'var(--c-x)', r: 3 });
      }
      for (let k = 0; k < N; k++) {
        const a = ang(nS - k);        // h(k) 位于外圈位置 m=(n−k) mod N 的内侧
        sB.push({ type: 'text', x: 0.4 * Math.cos(a), y: 0.4 * Math.sin(a), text: N > 8 ? 'h(' + k + ')' : 'h(' + k + ')=' + fmtN(hs[k]), color: 'var(--c-h)', size: N > 10 ? 9 : 10.5, dy: 4 });
        sB.push({ type: 'points', x: [0.62 * Math.cos(a)], y: [0.62 * Math.sin(a)], color: 'var(--c-h)', r: 3, hollow: true });
      }
      sB.push({ type: 'text', x: 0, y: -1.52, text: isFlip ? '内圈：h 逆时针排列（翻转）' : 'n=' + n + '：径向对齐相乘再相加 → ' + fmtN(yc[n]), color: 'var(--plot-title)', size: 11 });
      pB.setOptions({ xDomain: [-1.75, 1.75], yDomain: [-1.65, 1.5], title: P.mode === 'circ' ? '同心圆法（内圈每步转一格）' : '' }).setSeries(sB);
      // (c) 折叠法
      const L = S.ylin.length;
      const sC = [];
      const segCount = Math.ceil(L / N);
      for (let r = 0; r < segCount; r++) sC.push({ type: 'xband', x0: r * N - 0.5, x1: Math.min((r + 1) * N, Math.max(L, N)) - 0.5, color: r % 2 ? 'var(--c-h)' : 'var(--c-x)', opacity: 0.07, label: r === 0 ? '第 0 段（主值区间）' : '第 ' + r + ' 段 → 左移 ' + r + 'N 叠加' });
      sC.push({ type: 'stem', x: K.range(0, L - 1), y: S.ylin, color: 'var(--c-y)', name: '线性卷积 y(n)', labels: L <= 24, highlight: isFlip ? [] : K.range(0, segCount - 1).map(r => r * N + n).filter(v => v < L) });
      pC.setOptions({ xDomain: [-0.8, Math.max(L, N) - 0.2], title: '方法②：线性卷积 y(n)（长 ' + L + '）每 N=' + N + ' 点一段，对齐相加' + (S.fold.aliased ? '' : '——只有一段，无混叠') }).setSeries(sC);
      // (d) 结果对照
      const sD = [];
      S.fold.aliasPositions.forEach(p => sD.push({ type: 'xband', x0: p - 0.5, x1: p + 0.5, color: 'var(--warn)', opacity: 0.14 }));
      const yl = K.range(0, Math.max(L, N) - 1).map(i => (i < L ? S.ylin[i] : 0));
      sD.push({ type: 'stem', x: K.range(0, yl.length - 1).map(i => i + 0.16), y: yl, color: 'var(--c-env)', hollow: true, name: '线性卷积 y(n)' });
      const shownIdx = isFlip ? [] : K.range(0, n);
      if (shownIdx.length) sD.push({ type: 'stem', x: shownIdx, y: shownIdx.map(i => yc[i]), color: 'var(--c-y)', name: 'y_c(n)', labels: N <= 20, highlight: [n] });
      pD.setOptions({ xDomain: [-0.8, Math.max(L, N) - 0.2], title: 'y_c(n)（N=' + N + '）与线性卷积 y(n)' + (S.fold.aliasPositions.length ? '：橙色位置发生时域混叠' : '：完全一致') }).setSeries(sD);
    }

    // ---------- 右侧信息 ----------
    function updateSide() {
      const st = steps[cur];
      if (S.mode === 'lin') {
        const L = S.lin;
        let s = '';
        if (st.ph === 'orig') s = '把自变量 n 换成 m：' + UI.tex.render('y(n)=\\sum_{m=-\\infty}^{\\infty}x(m)h(n-m)', false) + '。下一步先把 h(m) 翻转。';
        else if (st.ph === 'flip') s = '翻转：' + UI.tex.render('h(m)\\to h(-m)', false) + '（以 m=0 为轴镜像）。h 的非零区间由 [' + P.hn0 + ',' + (P.hn0 + S.h.length - 1) + '] 变为 [' + (-(P.hn0 + S.h.length - 1)) + ',' + (-P.hn0) + ']。';
        else {
          const info = L.steps[st.i];
          s = '<b>n = ' + info.n + '</b>：' + UI.tex.render('h(' + info.n + '-m)', false) + ' 由 h(−m) ' + (info.n >= 0 ? '右' : '左') + '移 ' + Math.abs(info.n) + ' 位得到。<br>';
          s += info.m1 <= info.m2 ? '重叠区：m = ' + info.m1 + '～' + info.m2 + '（共 ' + (info.m2 - info.m1 + 1) + ' 项）' : '两序列没有重叠，y(n)=0';
          if (st.ph !== 'shift') {
            const terms = info.terms.map(t => '(' + fmtN(t.xm) + ')(' + fmtN(t.hnm) + ')');
            s += '<div class="formula">' + UI.tex.render('y(' + info.n + ')=' + (terms.length ? terms.join('+') : '0') + (st.ph === 'sum' ? '=' + fmtN(info.sum) : ''), false) + '</div>';
          }
        }
        curBox.innerHTML = s;
        const sx = S.x.reduce((a, b) => a + b, 0), sh = S.h.reduce((a, b) => a + b, 0), sy = L.y.reduce((a, b) => a + b, 0);
        resKv.set([
          { k: '起点 / 终点', v: 'n = ' + L.n0 + ' ～ ' + (L.n0 + L.y.length - 1) + '（起点 = ' + P.xn0 + ' + ' + P.hn0 + '）' },
          { k: '长度', v: L.y.length + ' = ' + S.x.length + ' + ' + S.h.length + ' − 1' },
          { k: 'y(n)', v: seqWithArrow(L.y, L.n0), html: true },
          { k: '校验 Σy = Σx·Σh', v: fmtN(sy) + ' = ' + fmtN(sx) + '×' + fmtN(sh), cls: Math.abs(sy - sx * sh) < 1e-9 ? 'ok' : 'bad' }
        ]);
      } else {
        const N = P.N;
        let s;
        if (st.ph === 'flip') s = '循环翻转：' + UI.tex.render('h((-m))_N R_N(m)', false) + '，即 h(0) 不动，其余 h(1)…h(N−1) 倒序：{' + K.range(0, N - 1).map(m => fmtN(S.def.rows[0][m].hidx.re)).join(', ') + '}。';
        else {
          const row = S.def.rows[st.n];
          s = '<b>n = ' + st.n + '</b>：下标 ' + UI.tex.render('((' + st.n + '-m))_' + N, false) + ' 依次为 ' + row.map(r => r.idx).join(', ') + '<br>（如 m=' + Math.min(N - 1, st.n + 1) + '：' + (st.n + 1 < N ? '(' + st.n + '−' + (st.n + 1) + ') mod ' + N + ' = ' + DSP.conv.mod(-1, N) : '—') + '）';
          const terms = row.filter(r => r.xm.re !== 0 && r.hidx.re !== 0).map(r => '(' + fmtN(r.xm.re) + ')(' + fmtN(r.hidx.re) + ')');
          s += '<div class="formula">' + UI.tex.render('y_c(' + st.n + ')=' + (terms.length ? terms.join('+') : '0') + '=' + fmtN(S.def.y[st.n].re), false) + '</div>';
        }
        curBox.innerHTML = s;
        const Lmin = S.x.length + S.h.length - 1;
        const d1 = maxDiff(S.def.y, S.fold.y), d2 = maxDiff(S.def.y, S.dft.y);
        resKv.set([
          { k: 'N 与 L₁+L₂−1', v: N + ' 与 ' + Lmin + (N >= Lmin ? '（N 足够，无混叠）' : '（N 不足，发生混叠）'), cls: N >= Lmin ? 'ok' : 'warn' },
          { k: '混叠位置', v: S.fold.aliasPositions.length ? 'n = ' + S.fold.aliasPositions.join(', ') : '无' },
          { k: 'y_c(n)', v: K.seqStr(S.def.y.map(z => z.re)) },
          { k: '线性卷积 y(n)', v: K.seqStr(S.ylin) },
          { k: '定义式 vs 折叠法', v: d1.toExponential(1), cls: d1 < 1e-9 ? 'ok' : 'bad' },
          { k: '定义式 vs DFT 法', v: d2.toExponential(1), cls: d2 < 1e-9 ? 'ok' : 'bad' }
        ]);
      }
    }
    function maxDiff(a, b) { let m = 0; a.forEach((z, i) => { m = Math.max(m, C.abs(C.sub(z, b[i]))); }); return m; }
    function seqWithArrow(y, n0) {
      return '{' + y.map((v, i) => (i + n0 === 0 ? '<b style="text-decoration:underline">' + fmtN(v) + '↑</b>' : fmtN(v))).join(', ') + '}' + (n0 > 0 || n0 + y.length - 1 < 0 ? '　(起点 n=' + n0 + ')' : '');
    }

    // ---------- 底部表格 ----------
    function updateTables() {
      if (S.mode === 'lin') {
        const L = S.lin;
        let s = '<table class="tbl"><thead><tr><th class="c">n</th><th class="c">重叠区 m</th><th class="l">x(m)·h(n−m) 各项</th><th class="c">y(n)</th></tr></thead><tbody>';
        L.steps.forEach((info, i) => {
          s += '<tr data-i="' + i + '"><td class="c">' + info.n + '</td><td class="c">' + (info.m1 <= info.m2 ? info.m1 + '～' + info.m2 : '无') + '</td><td class="l mono">' +
            (info.terms.length ? info.terms.map(t => 'x(' + t.m + ')h(' + (info.n - t.m) + ')=' + fmtN(t.xm) + '×' + fmtN(t.hnm)).join('　+　') : '0') + '</td><td class="c"><b>' + fmtN(info.sum) + '</b></td></tr>';
        });
        calcBox.innerHTML = s + '</tbody></table>';
        calcBox.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => gotoOutput(+tr.dataset.i)));
        // 竖式
        const x = S.x, hh = S.h, ny = L.y.length;
        const cols = K.range(L.n0, L.n0 + ny - 1);
        let t = '<div class="note" style="margin:2px 0 6px">把 x 写在上面、h 的每一项依次去乘 x 并<b>右移一位</b>对齐，各列相加（不进位）即得 y(n)。最左一列对应 n = ' + L.n0 + '。</div><table class="tbl" style="width:auto"><thead><tr><th></th>' + cols.map(n => '<th class="c">n=' + n + '</th>').join('') + '</tr></thead><tbody>';
        t += '<tr><td class="l">x(n)</td>' + cols.map((n, i) => '<td class="c">' + (i < x.length ? fmtN(x[i]) : '') + '</td>').join('') + '</tr>';
        hh.forEach((hv, k) => {
          t += '<tr><td class="l">× h(' + (P.hn0 + k) + ')=' + fmtN(hv) + '</td>' + cols.map((n, i) => { const j = i - k; return '<td class="c">' + (j >= 0 && j < x.length ? fmtN(x[j] * hv) : '') + '</td>'; }).join('') + '</tr>';
        });
        t += '<tr class="hl"><td class="l"><b>y(n)</b></td>' + L.y.map(v => '<td class="c"><b>' + fmtN(v) + '</b></td>').join('') + '</tr>';
        auxBox.innerHTML = t + '</tbody></table>';
        // 与循环卷积关系
        const Lm = x.length + hh.length - 1;
        m3Box.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render('用 $N$ 点循环卷积（或 $N$ 点 DFT 相乘再 IDFT）计算本题线性卷积，需要 $N\\ge L_1+L_2-1=' + Lm + '$（两序列都补零到 $N$ 点）。若 $N<' + Lm + '$，线性卷积每隔 $N$ 点一段的尾部会折回主值区间，造成**时域混叠**。切换到“循环卷积”模式可以直接观察。\n\n[[circ|用当前序列切换到循环卷积（N=' + Lm + '）]]') + '</div>';
        const bt = m3Box.querySelector('[data-action="circ"]');
        if (bt) bt.addEventListener('click', () => applyParams(Object.assign({}, P, { mode: 'circ', N: Lm, xn0: 0, hn0: 0 })));
      } else {
        const N = P.N;
        let s = '<table class="tbl"><thead><tr><th class="c">n</th>' + K.range(0, N - 1).map(m => '<th class="c">m=' + m + '</th>').join('') + '<th class="c">y_c(n)</th></tr></thead><tbody>';
        S.def.rows.forEach((row, n) => {
          s += '<tr data-i="' + n + '"><td class="c">' + n + '</td>' + row.map(r => '<td class="c mono" title="x(' + r.m + ')·h((' + n + '−' + r.m + '))_' + N + ' = x(' + r.m + ')·h(' + r.idx + ')">' + fmtN(r.xm.re) + '·h(' + r.idx + ')</td>').join('') + '<td class="c"><b>' + fmtN(S.def.y[n].re) + '</b></td></tr>';
        });
        calcBox.innerHTML = '<div class="note" style="margin:2px 0 6px">每格写成 x(m)·h(((n−m))_N)；h 的下标按模 N 取值。等价于循环矩阵乘法 y = H<sub>c</sub>·x。</div>' + s + '</tbody></table>' + circulantTeX();
        calcBox.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => player.go(+tr.dataset.i + 1)));
        // 三种方法
        let t = '<table class="tbl" style="width:auto"><thead><tr><th class="l">方法②折叠</th>' + K.range(0, N - 1).map(n => '<th class="c">n=' + n + '</th>').join('') + '</tr></thead><tbody>';
        S.fold.segments.forEach((seg, r) => { t += '<tr><td class="l">第 ' + r + ' 段 y(n+' + r + 'N)</td>' + seg.map((z, n) => '<td class="c' + (r > 0 && r * N + n < S.ylin.length ? ' warn' : '') + '">' + (r * N + n < S.ylin.length ? fmtN(z.re) : '') + '</td>').join('') + '</tr>'; });
        t += '<tr class="hl"><td class="l"><b>相加 = y_c(n)</b></td>' + S.fold.y.map(z => '<td class="c"><b>' + fmtN(z.re) + '</b></td>').join('') + '</tr></tbody></table>';
        t += '<table class="tbl" style="width:auto;margin-top:8px"><thead><tr><th class="c">k</th><th>X(k)</th><th>H(k)</th><th>Y(k)=X(k)H(k)</th><th class="c">n</th><th>y(n)=IDFT[Y(k)]</th></tr></thead><tbody>';
        for (let k = 0; k < N; k++) t += '<tr><td class="c">' + k + '</td><td>' + K.fc(S.dft.X[k], 3) + '</td><td>' + K.fc(S.dft.H[k], 3) + '</td><td>' + K.fc(S.dft.Y[k], 3) + '</td><td class="c">' + k + '</td><td><b>' + K.fc(S.dft.y[k], 4) + '</b></td></tr>';
        m3Box.innerHTML = '<div class="note" style="margin:2px 0 6px">方法①定义式、②折叠、③DFT 三者结果应完全一致（右侧“结果与验证”给出最大偏差）。</div>' + t + '</tbody></table>';
      }
    }
    function circulantTeX() {
      const N = P.N;
      if (N > 8) return '<div class="note">（N>8 时不展开循环矩阵）</div>';
      const rows = [];
      for (let n = 0; n < N; n++) rows.push(K.range(0, N - 1).map(m => fmtN(S.def.rows[n][m].hidx.re)).join('&'));
      const xs = K.range(0, N - 1).map(m => fmtN(m < S.x.length ? S.x[m] : 0)).join('\\\\');
      const ys = S.def.y.map(z => fmtN(z.re)).join('\\\\');
      return '<div class="formula" style="margin-top:8px">' + UI.tex.render('\\begin{bmatrix}' + ys + '\\end{bmatrix}=\\begin{bmatrix}' + rows.join('\\\\') + '\\end{bmatrix}\\begin{bmatrix}' + xs + '\\end{bmatrix}', true) + '</div>';
    }
    function highlightTables() {
      const st = steps[cur];
      const idx = S.mode === 'lin' ? (st.i == null ? -1 : st.i) : (st.ph === 'circ' ? st.n : -1);
      calcBox.querySelectorAll('tbody tr').forEach(tr => tr.classList.toggle('hl', +tr.dataset.i === idx));
      const tr = calcBox.querySelector('tbody tr.hl');
      if (tr) { const top = tr.offsetTop - calcBox.clientHeight / 2; calcBox.scrollTop = Math.max(0, top); }
    }

    function applyParams(p) {
      Object.assign(P, p);
      modeSeg.set(P.mode, true); xIn.set(P.x, true); hIn.set(P.h, true); xn0.set(P.xn0, true); hn0.set(P.hn0, true); nNum.set(P.N, true);
      detT.set(P.detail, true); preT.set(P.preview, true);
      syncVis();
      recompute(true);
    }
    syncVis();
    recompute(true);
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        if (S.mode === 'lin') return { json: { params: P, n0: S.lin.n0, y: S.lin.y }, csv: K.csv(['n', 'y(n)'], S.lin.y.map((v, i) => [S.lin.n0 + i, v])) };
        return { json: { params: P, yc: S.def.y.map(z => z.re), ylin: S.ylin, aliasPositions: S.fold.aliasPositions },
          csv: K.csv(['n', 'y_c(n)', 'y_lin(n)'], K.range(0, Math.max(P.N, S.ylin.length) - 1).map(n => [n, n < P.N ? S.def.y[n].re : '', n < S.ylin.length ? S.ylin[n] : ''])) };
      }
    };
  }

  const KEYS = `
- **长度与起点**：$x$ 长 $L_1$、起点 $n_1$；$h$ 长 $L_2$、起点 $n_2$ ⇒ $y=x*h$ 长 $L_1+L_2-1$，起点 $n_1+n_2$、终点 $(n_1+L_1-1)+(n_2+L_2-1)$。
- **四步**：换元 $n\\to m$ → 翻转 $h(-m)$ → 平移得 $h(n-m)$（$n>0$ 右移）→ 对应相乘再求和。
- **快速检查**：$\\sum_n y(n)=\\sum_n x(n)\\cdot\\sum_n h(n)$。
- **循环卷积**：$y_c(n)=\\sum_{m=0}^{N-1}x(m)h((n-m))_N R_N(n)$；$y_c(n)=\\sum_r y(n+rN)R_N(n)$（线性卷积以 $N$ 为周期延拓后取主值）。
- **相等条件**：$N\\ge L_1+L_2-1$ 时循环卷积 = 线性卷积；否则前 $L_1+L_2-1-N$ 点混叠。
`;
  const theory = `
## 线性卷积

$$y(n)=x(n)*h(n)=\\sum_{m=-\\infty}^{\\infty}x(m)h(n-m)$$

对每个 $n$：把 $h(m)$ **翻转**成 $h(-m)$，再**平移** $n$ 得到 $h(n-m)$，与 $x(m)$ **逐点相乘**后**求和**。

| 量 | 结论 |
| --- | --- |
| 长度 | $L_1+L_2-1$ |
| 起点 | $n_1+n_2$（两序列起点之和） |
| 校验 | $\\sum y=\\sum x\\cdot\\sum h$ |
| 交换律 | $x*h=h*x$（可选较短的序列来翻转） |

**$x(n-m)$ 与 $x(m-n)$ 的顺序**：$x(m-n)=x(-(n-m))$——对 $m$ 而言是“先翻转再右移 $n$”；若先移位再翻转，移动方向会相反。

**竖式法（对位相乘）**：把短序列的每一项依次乘长序列，逐行右移一位，按列相加（不进位）。适合考试手算有限长序列。

## 循环卷积（$N$ 点）

$$y_c(n)=x(n)\\circledast h(n)=\\left[\\sum_{m=0}^{N-1}x(m)h((n-m))_N\\right]R_N(n)$$

两序列都看作 $N$ 点（不足补零）。三种求法：
1. **定义式**：下标 $((n-m))_N$ 取模 $N$；等价于循环矩阵乘法，也可用“同心圆法”：外圈写 $x(m)$，内圈逆序写 $h$，每求一个 $n$ 内圈转一格。
2. **线性卷积折叠**：先求线性卷积 $y(n)$，再 $y_c(n)=\\sum_r y(n+rN)R_N(n)$——把每 $N$ 点一段对齐相加。
3. **DFT 法**：$Y(k)=X(k)H(k)$，$y_c(n)=\\mathrm{IDFT}[Y(k)]$（时域循环卷积定理）。

**混叠与补零条件**：线性卷积长 $L_1+L_2-1$。$N\\ge L_1+L_2-1$ 时只有一段，$y_c(n)=y(n)$；$N<L_1+L_2-1$ 时尾部 $L_1+L_2-1-N$ 点折回到 $n=0\\sim L_1+L_2-2-N$，与原值相加（**时域混叠**）。因此用 FFT 计算线性卷积时要把两序列补零到 $N\\ge L_1+L_2-1$。

> [!src] 依据
> 知识库《DFT专题》循环卷积与线性卷积关系部分（课件第 3 章）；本模块数据为软件自拟练习数据，非真题。
`;
  const mistakes = `
## 卷积常见错误

| 错误 | 正确做法 |
| --- | --- |
| 结果长度写成 $L_1+L_2$ | 线性卷积长度 $L_1+L_2-1$ |
| 忽略起点，负下标序列从 0 开始算 | 起点 = 两序列起点之和；用 ↑ 标出 $n=0$ |
| $h(n-m)$ 移动方向弄反 | $n>0$ 时 $h(-m)$ **右移** $n$；$h(m-n)$ 是 $h(m)$ 右移 $n$ |
| 循环卷积不取模，按线性卷积算 | 下标 $((n-m))_N$；$h((-1))_N=h(N-1)$ |
| 认为循环卷积长度是 $L_1+L_2-1$ | 循环卷积结果永远是 $N$ 点 |
| 用 DFT 算线性卷积时 $N$ 取 $\\max(L_1,L_2)$ | 需 $N\\ge L_1+L_2-1$，否则时域混叠 |
| 混叠位置判断错 | 混叠发生在 $n=0\\sim L_1+L_2-2-N$（前面几个点） |
`;
  const examples = [
    { title: '线性卷积：$\\{1,2,3\\}*\\{1,1,1\\}$', source: '典型题型（软件自拟数据）', body: '两序列都从 $n=0$ 开始，求 $y(n)$。',
      steps: ['长度 $3+3-1=5$，$n=0\\sim4$。', '竖式：第一行 $1,2,3$；第二行右移一位 $1,2,3$；第三行再右移 $1,2,3$。', '按列相加：$y=\\{1,3,6,5,3\\}$。', '校验：$\\sum y=18=6\\times3$。'],
      load: { mode: 'lin', x: '1, 2, 3', xn0: 0, h: '1, 1, 1', hn0: 0 } },
    { title: '负起点：$x=\\{1,\\underset{\\uparrow}{2},3\\}$，$h=\\{\\underset{\\uparrow}{1},-1\\}$', source: '典型题型（软件自拟数据）', body: '求 $y(n)$ 并标出 $n=0$。',
      steps: ['起点 $-1+0=-1$，长度 $3+2-1=4$，$n=-1\\sim2$。', '$y(-1)=1$；$y(0)=2-1=1$；$y(1)=3-2=1$；$y(2)=-3$。', '$y(n)=\\{1,\\underset{\\uparrow}{1},1,-3\\}$。'],
      load: { mode: 'lin', x: '1, 2↑, 3', xn0: -1, h: '1↑, -1', hn0: 0 } },
    { title: '循环卷积与混叠：$\\{1,2,3,4\\}\\circledast\\{1,1,1\\}$，$N=4$', source: '典型题型（软件自拟数据）', body: '分别用折叠法和定义式求 4 点循环卷积，并指出混叠位置。',
      steps: ['线性卷积 $y=\\{1,3,6,9,7,4\\}$，长 6 > 4。', '折叠：第 0 段 $\\{1,3,6,9\\}$ + 第 1 段 $\\{7,4,0,0\\}$ = $\\{8,7,6,9\\}$。', '定义式核对 $n=0$：$x(0)h(0)+x(1)h(3)+x(2)h(2)+x(3)h(1)=1+0+3+4=8$ ✓。', '混叠位置 $n=0,1$（共 $6-4=2$ 点）；取 $N\\ge6$ 可避免。'],
      load: { mode: 'circ', x: '1, 2, 3, 4', h: '1, 1, 1', N: 4 } },
    { title: '补零条件', source: '典型题型', body: '$x$ 长 20、$h$ 长 12，用基 2 FFT 计算线性卷积，FFT 点数至少取多少？',
      steps: ['$N\\ge L_1+L_2-1=31$。', '基 2 FFT 取 $N=32$。'] }
  ];

  // ---------- 练习 ----------
  const R = DSP.exam;
  /** 循环卷积的混叠说明：按线性卷积在 n≥N 处的**非零**样本计数（全为 0 时虽 N 不足也不混叠） */
  function aliasNote(ylin, N) {
    const tail = ylin.slice(N), k = tail.filter(v => Math.abs(v) > 1e-12).length;
    return k ? '（线性卷积在 $n\\ge' + N + '$ 处有 ' + k + ' 个非零样本，折叠到前面造成混叠）' : '（虽然 $N<L_1+L_2-1$，但线性卷积在 $n\\ge' + N + '$ 处的样本都为 0，结果与线性卷积相同）';
  }
  const practice = { generators: [
    { id: 'lin', title: '线性卷积', make(r) {
      const L1 = R.randInt(r, 2, 4), L2 = R.randInt(r, 2, 3);
      const x = K.range(1, L1).map(() => R.randInt(r, -2, 3)), hh = K.range(1, L2).map(() => R.randInt(r, -1, 2));
      if (x.every(v => v === 0)) x[0] = 1; if (hh.every(v => v === 0)) hh[0] = 1;
      const n1 = R.randInt(r, -1, 1), n2 = R.randInt(r, -1, 1);
      const y = DSP.conv.linconv(x, hh, n1, n2);
      const tag = (arr, n0) => '\\{' + arr.map((v, i) => (i + n0 === 0 ? '\\underset{\\uparrow}{' + v + '}' : v)).join(',') + '\\}' + (n0 > 0 || n0 + arr.length - 1 < 0 ? '\\ (n\\text{ 从 }' + n0 + '\\text{ 起})' : '');
      return { title: '线性卷积', statement: '$x(n)=' + tag(x, n1) + '$，$h(n)=' + tag(hh, n2) + '$（↑ 表示 $n=0$）。求 $y(n)=x(n)*h(n)$ 的起始下标（两序列所给范围起点之和；该点的值可能为 0）与从起点起的各点值。',
        // v1.0.1（一致性检查）：输入框标签不再写出 y(起点+i) 的具体下标，避免把“起点”答案直接给出
        fields: [{ key: 'n0', label: '\\text{起始下标 }n_0', answer: y.n0, integer: true, hint: '起始下标 = 两序列起点之和' }].concat(y.y.map((v, i) => ({ key: 'y' + i, label: 'y(n_0' + (i ? '+' + i : '') + ')', answer: v, integer: true }))),
        hints: ['长度为 $L_1+L_2-1$', '用竖式：h 的每一项乘 x，逐行右移一位，按列相加'],
        solution: '起点 $' + y.n0 + '$，$y(n)=\\{' + y.y.join(',') + '\\}$（$n=' + y.n0 + '\\sim' + (y.n0 + y.y.length - 1) + '$）。' };
    } },
    { id: 'circ', title: '循环卷积', make(r) {
      const L1 = R.randInt(r, 3, 4), L2 = R.randInt(r, 2, 3);
      const x = K.range(1, L1).map(() => R.randInt(r, 0, 4)), hh = K.range(1, L2).map(() => R.randInt(r, -1, 2));
      if (hh.every(v => v === 0)) hh[0] = 1;
      const N = R.randInt(r, Math.max(L1, L2), L1 + L2 - 1);
      const yc = DSP.conv.circconvDef(x, hh, N).y.map(z => Math.round(z.re * 1e9) / 1e9);
      const ylin = DSP.conv.linconv(x, hh, 0, 0).y;
      return { title: N + ' 点循环卷积', statement: '$x(n)=\\{' + x.join(',') + '\\}$，$h(n)=\\{' + hh.join(',') + '\\}$（均从 $n=0$ 起）。求 ' + N + ' 点循环卷积 $y_c(n)$。',
        fields: yc.map((v, i) => ({ key: 'c' + i, label: 'y_c(' + i + ')', answer: v, integer: true })),
        hints: ['先求线性卷积 $\\{' + ylin.join(',') + '\\}$', '每 ' + N + ' 点一段对齐相加（折叠）'],
        solution: '线性卷积 $\\{' + ylin.join(',') + '\\}$，按 $N=' + N + '$ 折叠得 $y_c=\\{' + yc.join(',') + '\\}$。' + (N >= L1 + L2 - 1 ? '（$N\\ge L_1+L_2-1$，与线性卷积相同）' : aliasNote(ylin, N)) };
    } },
    { id: 'cond', title: '补零条件 / 混叠点数', make(r) {
      const L1 = R.randInt(r, 4, 40), L2 = R.randInt(r, 3, 20);
      const Lm = L1 + L2 - 1;
      const N = R.randInt(r, Math.max(L1, L2), Lm - 1);
      const p2 = 1 << Math.ceil(Math.log2(Lm));
      return { title: '循环卷积代替线性卷积', statement: '$x(n)$ 长 ' + L1 + '，$h(n)$ 长 ' + L2 + '。(1) 线性卷积长度？(2) 用 $N$ 点循环卷积代替线性卷积，$N$ 最小取多少？(3) 若用基 2 FFT，$N$ 取多少？(4) 若取 $N=' + N + '$，有多少点发生混叠？',
        fields: [{ key: 'L', label: 'L_1+L_2-1', answer: Lm, integer: true }, { key: 'N', label: 'N_{\\min}', answer: Lm, integer: true }, { key: 'p2', label: 'N_{\\text{FFT}}', answer: p2, integer: true, hint: '不小于 ' + Lm + ' 的 2 的幂' }, { key: 'a', label: '\\text{混叠点数}', answer: Lm - N, integer: true, hint: '超出 N 的点数 $L_1+L_2-1-N$' }],
        solution: '线性卷积长 ' + Lm + '；$N_{\\min}=' + Lm + '$；基 2 取 ' + p2 + '；$N=' + N + '$ 时前 ' + (Lm - N) + ' 点混叠（$n=0\\sim' + (Lm - N - 1) + '$）。' };
    } }
  ] };

  UI.registerModule({ id: 'conv', title: '线性卷积与循环卷积', nav: '卷积（线性/循环）', icon: 'conv', group: '第一阶段 · 核心算法',
    desc: '翻转 → 移位 → 相乘 → 求和 · 模 N · 混叠 · 补零条件', theory, mistakes, examples, practice, mount });
})();
