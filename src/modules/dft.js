/**
 * DSP Studio · 模块三：DFT 与 IDFT
 * ------------------------------------------------------------
 * 交互实验：时域序列 / 旋转因子单位圆 / 相量逐项求和 / 幅度谱（叠加 DTFT 包络）/ 相位或实虚部；
 * 底部：逐项乘加（播放器逐项累加）、DFT 矩阵、IDFT 验证、数据表格。
 * 数学全部来自 DSP.dft / DSP.C（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const PI = Math.PI;

  const DEFAULTS = { mode: 'custom', seq: '1, 2, 3, 4', N: 4, k: 1, fs: 1000, sig: 'cos', A: 1, f0: 250, phiDeg: 0, L: 8,
    specView: 'mag', spec2: 'phase', xAxis: 'k', envelope: true, signedK: false };

  const PRESETS = [
    { name: '经典4点 {1,2,3,4}', desc: '课程经典例题：X(k)={10,-2+2j,-2,-2-2j}', p: { mode: 'custom', seq: '1, 2, 3, 4', N: 4, k: 1 } },
    { name: '补零到 16 点', desc: '同一序列补零：谱线更密，但包络（DTFT）不变', p: { mode: 'custom', seq: '1, 2, 3, 4', N: 16, k: 2 } },
    { name: '复数序列', desc: '复数输入：不再有共轭对称', p: { mode: 'custom', seq: '1, j, -1, -j, 1+j, 0, 2, -j', N: 8, k: 1 } },
    { name: '余弦整周期 k0=2', desc: 'N=8，x(n)=cos(2π·2n/8)：只有 X(2)、X(6) 两根谱线', p: { mode: 'signal', sig: 'cos', A: 1, fs: 8000, f0: 2000, phiDeg: 0, L: 8, N: 8, k: 2 } },
    { name: '余弦非整周期 k0=2.25', desc: 'f0 不在频点上：8 根谱线都非零（泄漏）', p: { mode: 'signal', sig: 'cos', A: 1, fs: 8000, f0: 2250, phiDeg: 0, L: 8, N: 8, k: 2 } },
    { name: '直流点', desc: 'k0=0：两条谱线重合为一根 X(0)=N·A·cosφ', p: { mode: 'custom', seq: '1, 1, 1, 1, 1, 1, 1, 1', N: 8, k: 0 } },
    { name: '奈奎斯特点 (-1)^n', desc: 'k0=N/2：X(N/2)=Σ(-1)^n x(n)，实序列时为实数', p: { mode: 'custom', seq: '1, -1, 1, -1, 1, -1, 1, -1', N: 8, k: 4 } },
    { name: '带初相的余弦', desc: 'X(k0)=NA/2·e^{jφ}：相位谱读出初相', p: { mode: 'signal', sig: 'cos', A: 2, fs: 8000, f0: 1000, phiDeg: 45, L: 8, N: 8, k: 1 } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let R = null;          // 最近一次计算结果
    let stepIdx = 0;

    // ---------- 中间图形 ----------
    const cells = K.grid(lab.center, {
      cols: '1.15fr 1fr', rows: '1fr 1fr',
      cells: [{ id: 'time' }, { id: 'cplx' }, { id: 'spec' }, { id: 'spec2' }]
    });
    const sub = h('div', { class: 'plots', style: { gridTemplateColumns: '1fr 1fr', position: 'absolute', inset: '0', gap: '0' } });
    const twCell = h('div', { style: { position: 'relative', borderRight: '1px solid var(--border-2)' } });
    const chCell = h('div', { style: { position: 'relative' } });
    sub.appendChild(twCell); sub.appendChild(chCell);
    cells.cplx.fill.appendChild(sub);
    const pTime = K.plot(cells.time, { title: '时域序列 x(n)', xLabel: 'n', xInteger: true, xName: 'n', yName: 'x(n)', labelsTopPad: true });
    const pTw = new UI.Plot(twCell, { title: '旋转因子 W_N', equal: true, zoom: 'xy', grid: true, legend: false, xName: 'Re', yName: 'Im', compact: true });
    const pCh = new UI.Plot(chCell, { title: '相量逐项求和 → X(k)', equal: true, zoom: 'xy', legend: false, xName: 'Re', yName: 'Im', compact: true });
    const pSpec = K.plot(cells.spec, { title: '幅度谱 |X(k)|', xInteger: true, xName: 'k', yName: '|X(k)|', labelsTopPad: true });
    const pSpec2 = K.plot(cells.spec2, { title: '相位谱 ∠X(k)', xInteger: true, xName: 'k', labelsTopPad: true });
    [pSpec, pSpec2].forEach(p => p.setOptions({ onClickData: (x) => { const k = Math.round(xToK(x)); if (R && k >= 0 && k < R.N) { setK(k); return true; } return false; } }));

    // ---------- 右侧参数 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => { applyParams(Object.assign({}, DEFAULTS, pr.p)); });
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);

    const pIn = w.panel('输入序列');
    const modeSeg = w.seg(null, [{ value: 'custom', label: '自定义序列' }, { value: 'signal', label: '正弦/余弦生成' }], P.mode, (v) => { P.mode = v; syncVisibility(); recompute(); });
    pIn.body.appendChild(modeSeg.el);
    const customBox = h('div', { style: { marginTop: '8px' } });
    const seqIn = w.text('x(n)，n=0,1,…（逗号分隔，可含复数，如 1+2j）', P.seq, (v) => { P.seq = v; recompute(); },
      { validate: K.validator(K.parseComplex, (r) => r.values.length > 1024 ? '最多 1024 点' : '') });
    customBox.appendChild(seqIn.el);
    const sigBox = h('div', { style: { marginTop: '8px' } });
    const sigSel = w.seg('信号类型', [{ value: 'cos', label: 'A·cos' }, { value: 'sin', label: 'A·sin' }], P.sig, (v) => { P.sig = v; recompute(); });
    const aIn = w.num('幅度 A', { value: P.A, step: 0.1, onChange: (v) => { P.A = v; recompute(); } });
    const f0In = w.num('信号频率 f₀', { value: P.f0, min: 0, step: 10, unit: 'Hz', onChange: (v) => { P.f0 = v; recompute(); } });
    const phIn = w.num('初相 φ', { value: P.phiDeg, min: -360, max: 360, step: 5, unit: '°', slider: true, onChange: (v) => { P.phiDeg = v; recompute(); } });
    const LIn = w.num('采样点数 L', { value: P.L, min: 1, max: 1024, int: true, onChange: (v) => { P.L = v; recompute(); } });
    const rowA = h('div', { class: 'row2' }, [aIn.el, f0In.el]);
    sigBox.appendChild(sigSel.el); sigBox.appendChild(rowA); sigBox.appendChild(phIn.el); sigBox.appendChild(LIn.el);
    pIn.body.appendChild(customBox); pIn.body.appendChild(sigBox);
    const fsIn = w.num('采样频率 f_s（用于 k ↔ 实际频率换算）', { value: P.fs, min: 1e-6, step: 100, unit: 'Hz', onChange: (v) => { P.fs = v; recompute(); } });
    pIn.body.appendChild(fsIn.el);
    side.appendChild(pIn.el);

    const pD = w.panel('DFT 参数');
    const NIn = w.num('DFT 点数 N（不足补零）', { value: P.N, min: 1, max: 1024, int: true, slider: true, sliderMax: 64, onChange: (v) => { P.N = v; recompute(); } });
    const kIn = w.num('查看第 k 个频点', { value: P.k, min: 0, max: 1023, int: true, slider: true, sliderMax: Math.max(1, P.N - 1), onChange: (v) => { setK(v); } });
    pD.body.appendChild(NIn.el); pD.body.appendChild(kIn.el);
    const viewSeg = w.select('主频谱图', [{ value: 'mag', label: '幅度 |X(k)|' }, { value: 're', label: '实部 Re X(k)' }, { value: 'im', label: '虚部 Im X(k)' }, { value: 'phase', label: '相位 ∠X(k)' }], P.specView, (v) => { P.specView = v; draw(); });
    const view2 = w.select('副频谱图', [{ value: 'phase', label: '相位 ∠X(k)' }, { value: 'reim', label: '实部与虚部' }, { value: 'mag', label: '幅度 |X(k)|' }], P.spec2, (v) => { P.spec2 = v; draw(); });
    const axSel = w.select('频率轴', [{ value: 'k', label: '频点序号 k' }, { value: 'f', label: '实际频率 f (Hz)' }, { value: 'w', label: '数字角频率 ω' }], P.xAxis, (v) => { P.xAxis = v; draw(); });
    pD.body.appendChild(h('div', { class: 'row2' }, [viewSeg.el, view2.el]));
    pD.body.appendChild(axSel.el);
    const envT = w.toggle('叠加 DTFT 包络 |X(e^{jω})|（说明 DFT 是 DTFT 的等间隔采样）', P.envelope, (v) => { P.envelope = v; draw(); });
    const sgnT = w.toggle('按正负频率显示（k > N/2 画在负频率侧）', P.signedK, (v) => { P.signedK = v; draw(); });
    pD.body.appendChild(envT.el); pD.body.appendChild(sgnT.el);
    side.appendChild(pD.el);

    const pRes = w.panel('实时计算结果');
    const kv = w.kv([]);
    pRes.body.appendChild(kv.el);
    const remark = h('div');
    pRes.body.appendChild(remark);
    side.appendChild(pRes.el);

    const pF = w.panel('公式');
    const fBox = h('div');
    pF.body.appendChild(fBox);
    side.appendChild(pF.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 1, interval: 1000, onStep: (i) => { stepIdx = i; drawStep(); }, labels: (i) => (R ? '累加第 n = ' + i + ' 项' : '') });
    const tabs = w.tabs([{ id: 'terms', title: '逐项乘加' }, { id: 'matrix', title: 'DFT 矩阵' }, { id: 'idft', title: 'IDFT 验证' }, { id: 'table', title: '频谱数据表' }], { onShow: () => {} });
    lab.bottom.appendChild(player.el);
    lab.bottom.appendChild(tabs.el);
    const termsTbl = w.table([
      { key: 'n', title: 'n', cls: 'c', tex: true }, { key: 'x', title: 'x(n)', tex: true }, { key: 'nk', title: 'nk', cls: 'c', tex: true }, { key: 'e', title: '(nk)\\bmod N', cls: 'c', tex: true },
      { key: 'w', title: 'W_N^{nk}', tex: true }, { key: 'p', title: 'x(n)W_N^{nk}', tex: true }, { key: 's', title: '部分和' }
    ], [], { onRowClick: (i) => player.go(i) });
    const termsHead = h('div', { class: 'note', style: { marginBottom: '4px' } });
    tabs.panes.terms.appendChild(termsHead);
    tabs.panes.terms.appendChild(termsTbl.el);
    termsTbl.el.style.height = 'auto';
    const matBox = h('div');
    tabs.panes.matrix.appendChild(matBox);
    const idftBox = h('div');
    tabs.panes.idft.appendChild(idftBox);
    const specTbl = w.table([
      { key: 'k', title: 'k', cls: 'c' }, { key: 'f', title: 'f_k (Hz)' }, { key: 'w', title: 'ω_k/π' }, { key: 'X', title: 'X(k)' }, { key: 'mag', title: '|X(k)|' },
      { key: 'ph', title: '∠X(k) (°)' }, { key: 'sym', title: '共轭对称伙伴' }
    ], [], { onRowClick: (i) => setK(i) });
    tabs.panes.table.appendChild(specTbl.el);

    // ---------- 逻辑 ----------
    function syncVisibility() {
      customBox.style.display = P.mode === 'custom' ? '' : 'none';
      sigBox.style.display = P.mode === 'signal' ? '' : 'none';
    }
    function getX() {
      if (P.mode === 'custom') return K.parseComplex(P.seq).values;
      const xs = [];
      const f = P.sig === 'sin' ? Math.sin : Math.cos;
      for (let n = 0; n < P.L; n++) xs.push(C.c(P.A * f(2 * PI * P.f0 * n / P.fs + P.phiDeg * PI / 180), 0));
      return xs.map(z => C.clean(z, 1e-13));
    }
    function xToK(x) { if (!R) return x; if (P.xAxis === 'f') return x * R.N / P.fs; if (P.xAxis === 'w') return x * R.N / (2 * PI); return x; }
    function kToX(k) { if (P.xAxis === 'f') return k * P.fs / R.N; if (P.xAxis === 'w') return 2 * PI * k / R.N; return k; }

    function recompute() {
      let x;
      try { x = getX(); } catch (e) { return; }
      if (!x.length) return;
      const N = Math.max(1, Math.round(P.N));
      const X = DSP.dft.dft(x, N);
      const isReal = C.isRealArray(x);
      R = { x, N, X, isReal, L: x.length };
      kIn.input.max = N - 1;
      const sl = kIn.el.querySelector('input[type=range]');
      if (sl) sl.max = Math.max(1, N - 1);
      if (P.k > N - 1) P.k = N - 1;
      kIn.set(P.k, true);
      api.store.set('params', P);
      draw();
      updateTables();
      player.setCount(Math.max(1, Math.min(x.length, 1024)));
      player.go(player.index, true);
      stepIdx = player.index;
      drawStep();
    }
    function setK(k) {
      if (!R) return;
      P.k = Math.max(0, Math.min(R.N - 1, Math.round(k)));
      kIn.set(P.k, true);
      api.store.set('params', P);
      player.go(R.x.length - 1, true); stepIdx = R.x.length - 1;
      draw(); updateTables(); drawStep();
    }

    function specSeries(kind, color, name, opts) {
      const ks = K.range(0, R.N - 1);
      const kk = ks.map(k => (P.signedK && 2 * k > R.N ? k - R.N : k));
      const xs = kk.map(k => kToX(k));
      let ys;
      if (kind === 'mag') ys = R.X.map(C.abs);
      else if (kind === 're') ys = R.X.map(z => z.re);
      else if (kind === 'im') ys = R.X.map(z => z.im);
      else ys = DSP.dft.phaseInfo(R.X).phase.map(v => (v == null ? NaN : v));   // 相位无定义的谱线不画（S12）
      const hl = [P.k];
      return Object.assign({ type: 'stem', x: xs, y: ys.map(v => (Math.abs(v) < 1e-12 ? 0 : v)), color, name, highlight: hl, labels: R.N <= 16,
        labelFormat: kind === 'phase' ? (v) => UI.fmtPi(v) : undefined,
        tip: (i) => '<b>k = ' + i + '</b>（f = ' + UI.fmtVal(i * P.fs / R.N, 4) + ' Hz' + (P.signedK && 2 * i > R.N ? '，即 ' + UI.fmtVal((i - R.N) * P.fs / R.N, 4) + ' Hz' : '') + '）<br>X(k) = ' + K.fc(R.X[i]) + '<br>|X(k)| = ' + UI.fmtVal(C.abs(R.X[i])) + '，∠ = ' + (DSP.dft.phaseInfo(R.X).defined[i] ? UI.fmtVal(C.arg(R.X[i]) / PI, 4) + 'π' : '无定义（幅度为 0）') }, opts || {});
    }
    function envelopeSeries(kind) {
      if (!P.envelope || !(kind === 'mag' || kind === 're' || kind === 'im')) return null;
      const M = 1024;
      const lo = P.signedK ? -R.N / 2 : 0, hi = P.signedK ? R.N / 2 : R.N;
      const ks = K.linspace(lo, hi, M + 1);
      const om = ks.map(k => 2 * PI * k / R.N);
      const Xw = DSP.dft.dtft(R.x, 0, om);
      const ys = kind === 'mag' ? Xw.map(C.abs) : (kind === 're' ? Xw.map(z => z.re) : Xw.map(z => z.im));
      return { type: 'line', x: ks.map(kToX), y: ys, color: 'var(--c-env)', width: 1.3, name: 'DTFT 包络', hover: false, dash: '4 3' };
    }
    function axisOpts() {
      if (P.xAxis === 'f') return { xInteger: false, xPi: false, xLabel: 'f (Hz)', xName: 'f' };
      if (P.xAxis === 'w') return { xInteger: false, xPi: true, xLabel: 'ω (rad)', xName: 'ω' };
      return { xInteger: true, xPi: false, xLabel: 'k', xName: 'k' };
    }

    function draw() {
      if (!R) return;
      const N = R.N, x = R.x;
      // 时域
      const nAll = K.range(0, Math.max(N, x.length) - 1);
      const xr = nAll.map(n => (n < x.length ? x[n].re : 0));
      const xi = nAll.map(n => (n < x.length ? x[n].im : 0));
      const padIdx = nAll.filter(n => n >= x.length);
      const series = [{ type: 'stem', x: nAll.slice(0, x.length), y: xr.slice(0, x.length), color: 'var(--c-x)', name: R.isReal ? 'x(n)' : 'Re x(n)', labels: nAll.length <= 20 }];
      if (padIdx.length) series.push({ type: 'stem', x: padIdx, y: padIdx.map(() => 0), color: 'var(--c-env)', hollow: true, name: '补零（' + padIdx.length + ' 点）' });
      if (!R.isReal) series.push({ type: 'stem', x: nAll.slice(0, x.length).map(n => n + 0.18), y: xi.slice(0, x.length), color: 'var(--c-im)', name: 'Im x(n)', hollow: true, tip: (i) => 'n = ' + i + '<br>Im x(n) = ' + UI.fmtVal(xi[i]) });
      if (x.length > N) series.push({ type: 'xband', x0: N - 0.5, x1: x.length - 0.5, color: 'var(--warn)', label: '超出 N：时域混叠' });
      pTime.setOptions({ title: '时域序列 x(n)（L=' + x.length + '，N=' + N + '）' }).setSeries(series);

      // 频谱
      const ax = axisOpts();
      const titles = { mag: '幅度谱 |X(k)|', re: '实部 Re X(k)', im: '虚部 Im X(k)', phase: '相位谱 ∠X(k)' };
      const colors = { mag: 'var(--c-mag)', re: 'var(--c-re)', im: 'var(--c-im)', phase: 'var(--c-ph)' };
      pSpec.setOptions(Object.assign({}, ax, { title: titles[P.specView] + '（N=' + N + '，点击选择 k）', yPi: P.specView === 'phase' }));
      pSpec.setSeries([envelopeSeries(P.specView), specSeries(P.specView, colors[P.specView], titles[P.specView].split(' ')[0])]);
      if (P.spec2 === 'reim') {
        pSpec2.setOptions(Object.assign({}, ax, { title: '实部与虚部', yPi: false }));
        const a = specSeries('re', 'var(--c-re)', 'Re X(k)', { labels: false });
        const b = specSeries('im', 'var(--c-im)', 'Im X(k)', { labels: false, hollow: true });
        b.x = b.x.map(v => v + (P.xAxis === 'k' ? 0.16 : (P.xAxis === 'f' ? 0.16 * P.fs / N : 0.16 * 2 * PI / N)));
        pSpec2.setSeries([a, b]);
      } else {
        pSpec2.setOptions(Object.assign({}, ax, { title: titles[P.spec2], yPi: P.spec2 === 'phase' }));
        pSpec2.setSeries([envelopeSeries(P.spec2), specSeries(P.spec2, colors[P.spec2], titles[P.spec2].split(' ')[0])]);
      }
      updateSide();
    }

    /** 逐项乘加的图形（旋转因子单位圆 + 相量链） */
    function drawStep() {
      if (!R) return;
      const N = R.N, k = P.k;
      const tr = DSP.dft.dftTerms(R.x, N, k);
      const upto = Math.min(stepIdx, tr.terms.length - 1);
      // 单位圆上的 N 个旋转因子
      const pts = K.range(0, N - 1).map(m => C.W(N, m));
      const used = new Set(tr.terms.slice(0, upto + 1).map(t => t.exp));
      const curE = tr.terms[upto] ? tr.terms[upto].exp : 0;
      const tw = [{ type: 'circle', cx: 0, cy: 0, r: 1, color: 'var(--plot-axis)', width: 1 },
        { type: 'points', x: pts.map(z => z.re), y: pts.map(z => z.im), r: 3.2, color: 'var(--c-env)', hover: true, colors: pts.map((z, m) => (used.has(m) ? 'var(--c-w)' : 'var(--c-env)')), tip: (m) => 'W<sub>' + N + '</sub><sup>' + m + '</sup> = e<sup>-j2π·' + m + '/' + N + '</sup><br>= ' + K.fc(pts[m]),
          labels: N <= 16 ? pts.map((z, m) => (N <= 8 || m % 2 === 0 ? 'W' + toSup(m) : null)) : null },
        { type: 'arrow', x0: 0, y0: 0, x1: pts[curE].re, y1: pts[curE].im, color: 'var(--c-w)', width: 2.2 },
        { type: 'text', x: 0, y: -1.32, text: 'n=' + upto + '：W' + toSub(N) + toSup(tr.terms[upto] ? tr.terms[upto].rawExp : 0) + ' = W' + toSub(N) + toSup(curE), color: 'var(--c-w)', size: 12 }];
      pTw.setOptions({ xDomain: [-1.55, 1.55], yDomain: [-1.5, 1.45], title: '旋转因子 W' + toSub(N) + toSup(k === 0 ? 0 : 'n' + (k === 1 ? '' : k)) + '（单位圆）' }).setSeries(tw);
      // 相量链
      const chain = [];
      let cur = C.c(0, 0);
      let ext = [0, 0, 0, 0];
      tr.terms.forEach((t, i) => {
        const nx = C.add(cur, t.prod);
        ext = [Math.min(ext[0], nx.re), Math.max(ext[1], nx.re), Math.min(ext[2], nx.im), Math.max(ext[3], nx.im)];
        if (i <= upto) chain.push({ type: 'arrow', x0: cur.re, y0: cur.im, x1: nx.re, y1: nx.im, color: i === upto ? 'var(--c-hl)' : 'var(--c-x)', width: i === upto ? 2.4 : 1.8, opacity: i === upto ? 1 : 0.75 });
        else chain.push({ type: 'arrow', x0: cur.re, y0: cur.im, x1: nx.re, y1: nx.im, color: 'var(--c-env)', width: 1.2, opacity: 0.35, dash: '3 3' });
        cur = nx;
      });
      const partial = tr.terms[upto] ? tr.terms[upto].partial : C.c(0, 0);
      const done = upto >= tr.terms.length - 1;
      chain.push({ type: 'arrow', x0: 0, y0: 0, x1: partial.re, y1: partial.im, color: done ? 'var(--c-y)' : 'var(--c-6)', width: 2.6, dash: done ? null : '5 3' });
      chain.push({ type: 'points', x: [partial.re], y: [partial.im], r: 4.5, color: done ? 'var(--c-y)' : 'var(--c-6)', tip: () => (done ? 'X(' + k + ') = ' : '部分和 = ') + K.fc(partial), labels: [(done ? 'X(' + k + ')=' : 'S=') + K.fc(partial, 3)] });
      const span = Math.max(ext[1] - ext[0], ext[3] - ext[2], 1);
      const pd = span * 0.18;
      pCh.setOptions({ xDomain: [ext[0] - pd, ext[1] + pd], yDomain: [ext[2] - pd, ext[3] + pd], title: '相量逐项求和 → X(' + k + ')' }).setSeries(chain);
      // 表格高亮
      const rows = tr.terms.map((t) => ({ n: t.n, x: K.fc(t.x), nk: t.n + '×' + k + '=' + t.rawExp, e: t.exp, w: K.fc(t.w), p: K.fc(t.prod), s: K.fc(t.partial), _cls: t.n > upto ? 'dim' : '' }));
      termsTbl.set(rows, upto);
      termsHead.innerHTML = UI.tex.render('X(' + k + ')=\\sum_{n=0}^{' + (R.x.length - 1) + '}x(n)W_{' + N + '}^{' + (k === 0 ? '0' : (k === 1 ? 'n' : k + 'n')) + '}', false) +
        '　当前已累加 n = 0…' + upto + '，部分和 = <b class="mono">' + K.fc(partial) + '</b>' + (done ? '　<span class="badge badge-ok">完成</span>' : '');
    }
    function toSup(n) { const m = { n: 'ⁿ', k: 'ᵏ', '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }; return String(n).split('').map(c => m[c] || c).join(''); }
    function toSub(n) { const m = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' }; return String(n).split('').map(c => m[c] || c).join(''); }

    function updateSide() {
      const N = R.N, k = P.k, Xk = R.X[k];
      const bf = DSP.dft.binFrequency(k, N, P.fs);
      const items = [
        { k: '序列长度 $L$', v: String(R.L) },
        { k: 'DFT 点数 $N$', v: String(N) + (R.L < N ? '（补零 ' + (N - R.L) + ' 点）' : (R.L > N ? '（L>N，时域混叠！）' : '')), cls: R.L > N ? 'bad' : '' },
        { k: '谱线间隔 $F=f_s/N$', v: UI.fmtVal(P.fs / N, 5) + ' Hz' },
        { k: '第 k 点频率 $f_k=kf_s/N$', v: UI.fmtVal(bf.f, 5) + ' Hz' + (2 * k > N ? '（≡ ' + UI.fmtVal(bf.signed, 5) + ' Hz）' : '') },
        { k: '数字角频率 $\\omega_k=2\\pi k/N$', v: UI.fmtVal(2 * k / N, 4) + 'π' },
        { k: '$X(' + k + ')$', v: K.fc(Xk), cls: 'em' },
        { k: '$|X(' + k + ')|$，$\\angle X(' + k + ')$', v: UI.fmtVal(C.abs(Xk)) + '，' + (!DSP.dft.phaseInfo(R.X).defined[k] ? '—（幅度为 0，相位无定义）' : UI.fmtVal(C.arg(Xk) / PI, 4) + 'π') }
      ];
      if (R.isReal) {
        const sym = DSP.dft.conjSymmetryCheck(R.X);
        const maxErr = Math.max(...sym.map(s => s.err));
        items.push({ k: '共轭对称 $X(N-k)=X^*(k)$', v: maxErr < 1e-9 ? '满足 ✓' : '误差 ' + maxErr.toExponential(2), cls: maxErr < 1e-9 ? 'ok' : 'bad' });
      } else items.push({ k: '共轭对称', v: '复数序列一般不满足', cls: 'warn' });
      const pv = DSP.dft.parseval(R.L <= N ? R.x : R.x, R.X);
      if (R.L <= N) items.push({ k: '帕塞瓦尔 $\\sum|x|^2=\\frac1N\\sum|X|^2$', v: UI.fmtVal(pv.timeEnergy, 4) + ' = ' + UI.fmtVal(pv.freqEnergy, 4) });
      kv.set(items);
      // 情境说明
      const notes = [];
      if (k === 0) notes.push(['key', '直流点 k=0：$W_N^{0}=1$，所以 $X(0)=\\sum x(n)$（所有样本之和）。']);
      if (N % 2 === 0 && 2 * k === N) notes.push(['key', '奈奎斯特点 k=N/2：$W_N^{nN/2}=(-1)^n$，$X(N/2)=\\sum(-1)^n x(n)$；实序列时它一定是实数，且没有“对称伙伴”（自己与自己对称）。']);
      if (2 * k > N) notes.push(['note', 'k > N/2 的频点按正负频率理解对应负频率 $(k-N)f_s/N$；实序列时 $X(k)=X^*(N-k)$，与正频率 $N-k$ 互为共轭。']);
      if (R.L < N) notes.push(['tip', '补零只让频谱采样点更密（谱线间隔 $f_s/N$ 变小），包络仍是原 L 点序列的 DTFT，**不能**提高真实频率分辨能力（取决于 $L/f_s$）。']);
      if (R.L > N) notes.push(['warn', '序列长度 L > N：按定义求和相当于先把 x(n) 按 N 周期折叠再做 N 点 DFT（时域混叠），IDFT 只能恢复折叠后的序列。']);
      if (P.mode === 'signal') {
        const k0 = P.f0 * N / P.fs;
        // v1.0.1（一致性检查）：区分“k0 非整数”与“k0 为整数但补零”这两种不同原因，不再笼统写“或非整周期截取”
        const isInt = Math.abs(k0 - Math.round(k0)) < 1e-9, kk = Math.round(k0);
        const one = isInt && (kk % N === 0 || 2 * (kk % N) === N);
        let msg;
        if (isInt && R.L === N) msg = '，为整数且整周期截取：谱线只在 ' + (one ? '$k_0$ 一根（直流或 $N/2$，正负频率重合）' : '$k_0$ 与 $N-k_0$') + '，无泄漏（矩形截断时其余谱线恰好落在窗谱零点上）。';
        else if (isInt && R.L < N) msg = '，为整数，但补零（$L=' + R.L + '<N$）后 DFT 是在 L 点截断序列的 DTFT 上采样：$k_0$ 以外的谱线一般不为 0——这是补零显露出的窗谱主瓣和旁瓣，不是非整周期造成的泄漏。';
        else if (isInt) msg = '，为整数；但 $L>N$，按 N 折叠后再求 DFT，见上方混叠说明。';
        else msg = '，不是整数：真实频率落在两根谱线之间，能量泄漏到其他频点（栅栏效应）。';
        notes.push([isInt && R.L === N ? 'tip' : 'warn', '信号理论频点 $k_0=f_0N/f_s=' + UI.fmtVal(k0, 4) + '$' + msg]);
      }
      remark.innerHTML = notes.map(([t, s]) => '<div class="callout callout-' + t + '"><p>' + UI.doc.inline(s) + '</p></div>').join('');
      // 公式
      const terms = R.x.slice(0, 8).map((z, n) => '(' + K.ctex(z, 3) + ')W_{' + N + '}^{' + ((n * k) % N) + '}').join('+') + (R.x.length > 8 ? '+\\cdots' : '');
      fBox.innerHTML = '<div class="formula">' + UI.tex.render('W_N=e^{-j\\frac{2\\pi}{N}},\\quad X(k)=\\sum_{n=0}^{N-1}x(n)W_N^{nk}', true) + '</div>' +
        '<div class="formula">' + UI.tex.render('x(n)=\\frac{1}{N}\\sum_{k=0}^{N-1}X(k)W_N^{-nk}', true) + '</div>' +
        '<div class="note">本例：</div><div class="formula">' + UI.tex.render('X(' + k + ')=' + terms, true) + UI.tex.render('=' + K.ctex(Xk), true) + '</div>' +
        '<div class="note">指数 $nk$ 先对 N 取模：$W_N^{nk}=W_N^{(nk)\\bmod N}$（周期性）。</div>'.replace(/\$([^$]+)\$/g, (m, t) => UI.tex.render(t, false));
    }

    function updateTables() {
      if (!R) return;
      const N = R.N;
      // 频谱表
      const PH = DSP.dft.phaseInfo(R.X);
      specTbl.set(R.X.map((z, k) => ({ k, f: UI.fmtVal(k * P.fs / N, 5), w: UI.fmtVal(2 * k / N, 4), X: K.fc(z), mag: UI.fmtVal(C.abs(z)), ph: PH.defined[k] ? UI.fmtVal(PH.phase[k] * 180 / PI, 3) : '—', sym: R.isReal ? 'X(' + ((N - k) % N) + ')' + ((N - k) % N === k ? '（自身）' : '') : '—' })), P.k);
      // DFT 矩阵
      if (N <= 16) {
        const m = DSP.dft.dftMatrix(N);
        let s = '<div class="note">DFT 矩阵形式 ' + UI.tex.render('\\mathbf X=\\mathbf W\\mathbf x', false) + '，第 k 行第 n 列元素为 ' + UI.tex.render('W_N^{nk}', false) + '。表中写的是化简后的指数 ' + UI.tex.render('(nk)\\bmod N', false) + '；第 ' + P.k + ' 行高亮（点击行选择 k）。</div><table class="mat"><tr><td class="hd">k＼n</td>' + K.range(0, N - 1).map(n => '<td class="hd">' + n + '</td>').join('') + '</tr>';
        m.exps.forEach((row, k) => { s += '<tr data-k="' + k + '"><td class="hd">' + k + '</td>' + row.map(e => '<td class="' + (k === P.k ? 'hl' : '') + '" title="W' + N + '^' + e + ' = ' + K.fc(C.W(N, e)) + '">' + e + '</td>').join('') + '</tr>'; });
        s += '</table>';
        if (N <= 8) {
          s += '<div class="note" style="margin-top:6px">对应数值（' + UI.tex.render('W_' + N + '^{m}', false) + '）：</div><table class="mat"><tr>' + K.range(0, N - 1).map(e => '<td class="hd">m=' + e + '</td>').join('') + '</tr><tr>' + K.range(0, N - 1).map(e => '<td>' + K.fc(C.W(N, e), 4) + '</td>').join('') + '</tr></table>';
        }
        matBox.innerHTML = s;
        matBox.querySelectorAll('tr[data-k]').forEach(tr => tr.addEventListener('click', () => setK(+tr.dataset.k)));
      } else matBox.innerHTML = '<div class="note">N = ' + N + ' 时矩阵过大（' + N + '×' + N + '），这里只在 N ≤ 16 时显示。第 k 行元素为 W<sub>N</sub><sup>(nk) mod N</sup>。</div>';
      // IDFT 验证
      const xr = DSP.dft.idft(R.X, N);
      const idt = DSP.dft.idftTerms(R.X, N, 1 % N);
      const orig = K.range(0, N - 1).map(n => (n < R.L ? R.x[n] : C.c(0, 0)));
      const folded = R.L > N ? K.range(0, N - 1).map(n => { let s = C.c(0, 0); for (let i = n; i < R.L; i += N) s = C.add(s, R.x[i]); return s; }) : orig;
      let maxErr = 0;
      xr.forEach((z, n) => { maxErr = Math.max(maxErr, C.abs(C.sub(z, folded[n]))); });
      idftBox.innerHTML = '<div class="note">' + UI.tex.render('x(n)=\\frac{1}{N}\\sum_{k=0}^{N-1}X(k)W_N^{-nk}', false) + '：逆变换的指数是 <b>−nk</b>（与正变换相反），并且要乘 <b>1/N</b>。最大恢复误差 ' + maxErr.toExponential(2) + (maxErr < 1e-9 ? ' <span class="badge badge-ok">恢复成功</span>' : '') + (R.L > N ? '　<span class="badge badge-warn">L>N：恢复的是折叠后的序列</span>' : '') + '</div>' +
        '<table class="tbl" style="width:auto"><thead><tr><th>n</th><th>IDFT 结果</th><th>' + (R.L > N ? '折叠后的 x(n)' : '原序列（含补零）') + '</th></tr></thead><tbody>' +
        xr.map((z, n) => '<tr><td class="c">' + n + '</td><td>' + K.fc(z) + '</td><td>' + K.fc(folded[n]) + '</td></tr>').join('') + '</tbody></table>' +
        '<div class="note" style="margin-top:6px">以 n = ' + (1 % N) + ' 为例：' + UI.tex.render('x(' + (1 % N) + ')=\\frac{1}{' + N + '}[' + idt.terms.slice(0, 6).map(t => '(' + K.ctex(t.X, 3) + ')W_{' + N + '}^{' + (t.rawExp === 0 ? '0' : t.rawExp) + '}').join('+') + (idt.terms.length > 6 ? '+\\cdots' : '') + ']=' + K.ctex(idt.value), false) + '</div>';
    }

    function applyParams(p) {
      Object.assign(P, p);
      modeSeg.set(P.mode, true); seqIn.set(P.seq, true); sigSel.set(P.sig, true); aIn.set(P.A, true); f0In.set(P.f0, true);
      phIn.set(P.phiDeg, true); LIn.set(P.L, true); fsIn.set(P.fs, true); NIn.set(P.N, true); kIn.set(P.k, true);
      viewSeg.set(P.specView, true); view2.set(P.spec2, true); axSel.set(P.xAxis, true); envT.set(P.envelope, true); sgnT.set(P.signedK, true);
      syncVisibility();
      player.go(0, true); stepIdx = 0;
      recompute();
    }

    syncVisibility();
    recompute();
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        // 相位无定义的谱线：angle 列留空，phase_defined 列为 0（S12）；Re、Im 原始值照常导出
        const PH = DSP.dft.phaseInfo(R.X);
        const rows = R.X.map((z, k) => [k, k * P.fs / R.N, z.re, z.im, C.abs(z), PH.defined[k] ? PH.phase[k] : '', PH.defined[k] ? 1 : 0]);
        return { json: { params: P, x: R.x.map(z => [z.re, z.im]), N: R.N, X: R.X.map(z => [z.re, z.im]), phase: PH.phase, phaseThreshold: PH.thr },
          csv: K.csv(['k', 'f_k(Hz)', 'Re X(k)', 'Im X(k)', '|X(k)|', 'angle(rad)', 'phase_defined'], rows) };
      }
    };
  }

  // =================== 文档内容 ===================
  const theory = `
## DFT 与 IDFT：定义与记号

本软件严格采用教师课件记号（见知识库《核心公式表》§3）：

$$W_N=e^{-j\\frac{2\\pi}{N}},\\qquad X(k)=\\sum_{n=0}^{N-1}x(n)W_N^{nk},\\quad k=0,1,\\dots,N-1$$

$$x(n)=\\frac{1}{N}\\sum_{k=0}^{N-1}X(k)W_N^{-nk},\\quad n=0,1,\\dots,N-1$$

> [!key] 三个最容易记反的地方
> 1. **正变换指数为负**：$W_N^{nk}=e^{-j2\\pi nk/N}$；**逆变换指数为正**：$W_N^{-nk}$。
> 2. **系数 $\\frac1N$ 只在 IDFT 一侧**（课件约定）。帕塞瓦尔定理因此写成 $\\sum|x(n)|^2=\\frac1N\\sum|X(k)|^2$。
> 3. $x(n)$ 长度 $L$ 必须 $\\le N$，不足时末尾补零；$L>N$ 时得到的是时域按 $N$ 折叠后序列的 DFT。

### 旋转因子 $W_N$ 的性质

| 性质 | 公式 | 条件 |
| --- | --- | --- |
| 周期性 | $W_N^{m+N}=W_N^{m}$，所以 $W_N^{nk}=W_N^{(nk)\\bmod N}$ | 任意 N |
| 对称性 | $W_N^{m+N/2}=-W_N^{m}$，$W_N^{N/2}=-1$ | N 为偶数 |
| 四分之一 | $W_N^{N/4}=-j$ | N 为 4 的倍数 |
| 可约性 | $W_N^{2m}=W_{N/2}^{m}$ | N 为偶数（FFT 的基础） |

在“交互实验”的单位圆上，$W_N^{m}$（$m=0,\\dots,N-1$）从 $1$ 出发**顺时针**等间隔排列（因为指数为负）。计算 $X(k)$ 时，第 $n$ 项用的是 $W_N^{nk}$，即每走一步 $n$ 旋转 $k$ 格。

### $k$ 与实际频率

$$f_k=\\frac{k f_s}{N},\\qquad \\omega_k=\\frac{2\\pi k}{N},\\qquad F=\\frac{f_s}{N}\\ \\text{（谱线间隔）}$$

- $k=0$ 是**直流**：$X(0)=\\sum x(n)$。
- $N$ 为偶数时 $k=N/2$ 是**奈奎斯特频点** $f_s/2$：$X(N/2)=\\sum(-1)^nx(n)$。
- $k>N/2$ 可以理解为**负频率** $(k-N)f_s/N$（DFT 的周期性 $X(k)=X(k-N)$）。

### 共轭对称（实序列）

$x(n)$ 为实序列时 $X(N-k)=X^*(k)$（$X(N)$ 理解为 $X(0)$）。所以幅度谱关于 $N/2$ 偶对称、相位谱奇对称，只需看 $0\\sim N/2$ 一半即可；$X(0)$ 与 $X(N/2)$ 一定是实数。**复数序列没有这个性质。**

### DFT 与 DTFT 的关系

$$X(k)=X(e^{j\\omega})\\big|_{\\omega=\\frac{2\\pi k}{N}}\\qquad(L\\le N)$$

DFT 是 DTFT 在 $[0,2\\pi)$ 上的 $N$ 个等间隔采样。在实验中打开“叠加 DTFT 包络”，把 $N$ 从 4 增加到 16、64：谱线越来越密，但**包络形状不变**——补零只提高频谱采样密度，不改变信号本身包含的信息。

### 余弦序列的 DFT（课程常考）

$x(n)=A\\cos\\left(\\frac{2\\pi k_0n}{N}+\\varphi\\right)$，$k_0$ 为整数（整周期截取）时：谱线只在 $k_0$ 与 $N-k_0$，
$$X(k_0)=\\frac{NA}{2}e^{j\\varphi},\\qquad X(N-k_0)=\\frac{NA}{2}e^{-j\\varphi}$$
$k_0\\equiv0$ 或 $k_0\\equiv N/2$ 时两条谱线重合成一根，值为 $NA\\cos\\varphi$。$k_0$ 不是整数时能量泄漏到所有频点（见“采样与频谱泄漏”模块）。

> [!src] 依据
> 知识库《数字信号处理_核心公式表》§3、《DFS与DFT》§3.2 例题；预设例题 $x(n)=\\{1,2,3,4\\}$ 的结果 $\\{10,-2+2j,-2,-2-2j\\}$ 与知识库一致。
`;
  const mistakes = `
## DFT 常见错误

| 错误 | 正确做法 | 在实验中验证 |
| --- | --- | --- |
| IDFT 忘记乘 $\\frac1N$ | 课件把 $\\frac1N$ 放在 IDFT：$x(n)=\\frac1N\\sum X(k)W_N^{-nk}$ | “IDFT 验证”页：去掉 1/N 会得到 N 倍的序列 |
| 正逆变换指数符号写反 | 正变换 $W_N^{nk}$（$e^{-j\\cdots}$），逆变换 $W_N^{-nk}$ | 单位圆上旋转因子顺时针排列 |
| $W_N^{nk}$ 的指数不化简 | 先取 $(nk)\\bmod N$，再查 $W_N^{m}$ 的值 | “逐项乘加”表的 nk mod N 列 |
| 认为 $W_4^1=j$ | $W_4^1=e^{-j\\pi/2}=-j$，$W_8^1=\\frac{\\sqrt2}{2}(1-j)$ | 单位圆上悬停查看各点数值 |
| 把 $k>N/2$ 当成高于 $f_s/2$ 的正频率 | 按正负频率理解，$k$ 对应 $(k-N)f_s/N$ | 打开“按正负频率显示” |
| 复数序列也套用 $X(N-k)=X^*(k)$ | 只有实序列才共轭对称 | 预设“复数序列” |
| 认为补零能分辨更近的频率 | 补零只加密频谱采样；分辨能力由实际观察时长 $L/f_s$ 决定 | 预设“补零到 16 点” + 频谱泄漏模块实验 E |
| 直流/奈奎斯特点重复计算两次 | $k_0=0$ 或 $N/2$ 时余弦只有一根谱线 $NA\\cos\\varphi$ | 预设“直流点”“奈奎斯特点” |
| $N<L$ 时仍认为 IDFT 能恢复原序列 | $N<L$ 会时域混叠，只能恢复折叠后的序列 | 把 N 改得比 L 小，看 IDFT 验证 |
`;
  const examples = [
    { title: '4 点 DFT：$x(n)=\\{1,2,3,4\\}$', source: '知识库《DFS与DFT》§3.2 例 3；期中 2023 五(1) 的结构',
      body: '求 $x(n)=\\{1,2,3,4\\}$（$n=0\\sim3$）的 4 点 DFT。',
      steps: [
        '$N=4$：$W_4^0=1$，$W_4^1=-j$，$W_4^2=-1$，$W_4^3=j$。',
        '$X(0)=1+2+3+4=10$（直流点，所有样本之和）。',
        '$X(1)=1+2W_4^1+3W_4^2+4W_4^3=1-2j-3+4j=-2+2j$。',
        '$X(2)=1+2W_4^2+3W_4^4+4W_4^6=1-2+3-4=-2$（奈奎斯特点，交替求和，实数）。',
        '$X(3)=1+2W_4^3+3W_4^6+4W_4^9=1+2j-3-4j=-2-2j=X^*(1)$（共轭对称检查通过）。',
        '结果 $X(k)=\\{10,\\ -2+2j,\\ -2,\\ -2-2j\\}$。'
      ], load: { mode: 'custom', seq: '1, 2, 3, 4', N: 4, k: 1 } },
    { title: 'IDFT：由 $X(k)=\\{10,-2+2j,-2,-2-2j\\}$ 求 $x(n)$', source: '期中 2023 五(2) 的要点（共轭与 1/N）',
      body: '用 IDFT 定义式求 $x(1)$，并说明与正变换的两处不同。',
      steps: [
        '$x(n)=\\frac14\\sum_{k=0}^{3}X(k)W_4^{-nk}$，$W_4^{-1}=j$，$W_4^{-2}=-1$，$W_4^{-3}=-j$。',
        '$x(1)=\\frac14[10+(-2+2j)(j)+(-2)(-1)+(-2-2j)(-j)]=\\frac14[10-2-2j+2+2j-2]=\\frac14\\cdot8=2$。',
        '两处不同：指数为 $-nk$；最后乘 $\\frac1N=\\frac14$。也可用共轭法 $x(n)=\\frac1N\\{\\mathrm{DFT}[X^*(k)]\\}^*$。'
      ], load: { mode: 'custom', seq: '1, 2, 3, 4', N: 4, k: 1 } },
    { title: '余弦序列的 DFT：$N=8$，$k_0=5$ 与 $k_0=2.25$', source: '知识库《核心公式表》§3 余弦的 DFT 行',
      body: '$x(n)=\\cos(2\\pi k_0n/8)$，$n=0\\sim7$。分别求 $k_0=5$ 与 $k_0=2.25$ 时哪些 $X(k)$ 非零。',
      steps: [
        '$k_0=5$ 为整数：谱线在 $k_0=5$ 与 $N-k_0=3$，$X(3)=X(5)=\\frac{NA}{2}=4$，其余为 0。',
        '$k_0=2.25$ 不是整数：8 个 $X(k)$ 都不为 0（频谱泄漏），最大值出现在最接近的 $k=2$。',
        '在实验中把信号频率设为 $f_0=k_0f_s/N$ 即可复现（$f_s=8000$ Hz 时 $f_0=5000$ 或 $2250$ Hz）。'
      ], load: { mode: 'signal', sig: 'cos', A: 1, fs: 8000, f0: 2250, phiDeg: 0, L: 8, N: 8, k: 2 } },
    { title: '频点与实际频率', body: '$f_s=1000$ Hz，$N=8$。求 $k=3$ 与 $k=6$ 对应的频率；$k=6$ 按正负频率应怎样理解？',
      steps: ['谱线间隔 $F=f_s/N=125$ Hz。', '$k=3$：$f_3=375$ Hz。', '$k=6>N/2$：$f_6=750$ Hz，按正负频率理解为 $(6-8)\\times125=-250$ Hz；实序列时 $X(6)=X^*(2)$。'],
      load: { mode: 'custom', seq: '1, 2, 3, 4, 0, -1, 2, 1', N: 8, k: 6, fs: 1000, signedK: true } }
  ];

  // =================== 练习题生成器 ===================
  const W4 = ['1', '-j', '-1', 'j'];
  const practice = {
    generators: [
      { id: 'dft4', title: '4 点 DFT', make(r) {
        const x = [0, 0, 0, 0].map(() => DSP.exam.randInt(r, -3, 5));
        const X = DSP.dft.dft(x, 4);
        return { title: '4 点 DFT 手算',
          statement: '求 $x(n)=\\{' + x.join(',') + '\\}$（$n=0\\sim3$）的 4 点 DFT $X(k)$。答案可写 $a+bj$ 形式。',
          fields: X.map((z, k) => ({ key: 'X' + k, label: 'X(' + k + ')', answer: z, hint: k === 0 ? '$X(0)=\\sum x(n)$' : (k === 2 ? '$W_4^{2n}=(-1)^n$，交替求和' : '$W_4^{1}=-j$，$W_4^{2}=-1$，$W_4^{3}=j$；指数 $nk$ 先模 4') })),
          hints: ['旋转因子：$W_4^0=1,\\ W_4^1=-j,\\ W_4^2=-1,\\ W_4^3=j$。', '实序列满足 $X(3)=X^*(1)$，可用来检查。'],
          solution: X.map((z, k) => '$X(' + k + ')=' + x.map((v, n) => v + '\\cdot(' + W4[(n * k) % 4] + ')').join('+') + '=' + K.ctex(z) + '$').join('\n\n') };
      } },
      { id: 'idft4', title: '4 点 IDFT', make(r) {
        const x = [0, 0, 0, 0].map(() => DSP.exam.randInt(r, -2, 4));
        const X = DSP.dft.dft(x, 4);
        return { title: '4 点 IDFT',
          statement: '已知 4 点 DFT $X(k)=\\{' + X.map(z => K.ctex(z)).join(',\\ ') + '\\}$，求 $x(n)$。',
          fields: x.map((v, n) => ({ key: 'x' + n, label: 'x(' + n + ')', answer: v, hint: '$x(n)=\\frac14\\sum_k X(k)W_4^{-nk}$，$W_4^{-1}=j$' })),
          hints: ['逆变换指数为 $-nk$，最后乘 $\\frac14$。', '$x(0)=\\frac14\\sum_kX(k)$。'],
          solution: x.map((v, n) => '$x(' + n + ')=\\frac14[' + X.map((z, k) => '(' + K.ctex(z) + ')W_4^{-' + ((n * k) % 4) + '}').join('+') + ']=' + v + '$').join('\n\n') };
      } },
      { id: 'single', title: '8 点 DFT 单个频点', make(r) {
        const x = Array.from({ length: 8 }, () => DSP.exam.randInt(r, -2, 3));
        const k = DSP.exam.randInt(r, 1, 7);
        const X = DSP.dft.dft(x, 8);
        return { title: '求单个 X(k)',
          statement: '$x(n)=\\{' + x.join(',') + '\\}$（$n=0\\sim7$），求 8 点 DFT 的 $X(' + k + ')$，以及第 $n=3$ 项旋转因子的化简指数 $(3k)\\bmod 8$。',
          fields: [{ key: 'e', label: '(3\\cdot' + k + ')\\bmod 8', answer: (3 * k) % 8, integer: true, hint: '$3\\times' + k + '=' + 3 * k + '$，再对 8 取余' },
            { key: 'X', label: 'X(' + k + ')', answer: X[k], hint: '$W_8^1=\\frac{\\sqrt2}{2}(1-j)$，$W_8^2=-j$，$W_8^3=-\\frac{\\sqrt2}2(1+j)$，$W_8^{m+4}=-W_8^m$' }],
          hints: ['可写成 $\\sqrt2/2$ 的形式，例如 `1+√2/2-j`。'],
          solution: '$X(' + k + ')=\\sum_{n=0}^{7}x(n)W_8^{' + k + 'n}=' + x.map((v, n) => v + 'W_8^{' + ((n * k) % 8) + '}').join('+') + '=' + K.ctex(X[k]) + '$' };
      } },
      { id: 'freq', title: '频点 ↔ 频率', make(r) {
        const fs = [1000, 2000, 8000, 12800, 44100][DSP.exam.randInt(r, 0, 4)];
        const N = [8, 16, 64, 128, 256][DSP.exam.randInt(r, 0, 4)];
        const k = DSP.exam.randInt(r, Math.floor(N / 2) + 1, N - 1);
        return { title: '频点与实际频率',
          statement: '$f_s=' + fs + '$ Hz，做 $N=' + N + '$ 点 DFT。求谱线间隔 $F$、第 $k=' + k + '$ 点的频率 $f_k$（0～$f_s$ 范围），以及按正负频率理解时它对应的频率。',
          fields: [{ key: 'F', label: 'F', unit: 'Hz', answer: fs / N, rtol: 1e-3, hint: '$F=f_s/N$' }, { key: 'fk', label: 'f_k', unit: 'Hz', answer: k * fs / N, rtol: 1e-3, hint: '$f_k=kf_s/N$' }, { key: 'neg', label: 'f_{\\text{负}}', unit: 'Hz', answer: (k - N) * fs / N, rtol: 1e-3, hint: '$k>N/2$ 时对应 $(k-N)f_s/N$' }],
          solution: '$F=' + fs + '/' + N + '=' + UI.fmtVal(fs / N, 5) + '$ Hz；$f_{' + k + '}=' + UI.fmtVal(k * fs / N, 5) + '$ Hz；负频率 $(' + k + '-' + N + ')F=' + UI.fmtVal((k - N) * fs / N, 5) + '$ Hz。' };
      } },
      { id: 'cos', title: '余弦的 DFT', make(r) {
        const N = [8, 16][DSP.exam.randInt(r, 0, 1)];
        const k0 = DSP.exam.randInt(r, 1, N / 2 - 1);
        const A = DSP.exam.randInt(r, 1, 3);
        const phiDeg = [0, 30, 45, 60, 90, -45][DSP.exam.randInt(r, 0, 5)];
        const ph = phiDeg * PI / 180;
        return { title: '余弦序列的 DFT',
          statement: '$x(n)=' + A + '\\cos\\left(\\frac{2\\pi\\cdot' + k0 + 'n}{' + N + '}+' + (phiDeg === 0 ? '0' : UI.fmtVal(phiDeg / 180, 4) + '\\pi') + '\\right)$，$n=0\\sim' + (N - 1) + '$。求 $X(' + k0 + ')$ 与 $X(' + (N - k0) + ')$，以及 $X(0)$。',
          fields: [{ key: 'a', label: 'X(' + k0 + ')', answer: C.polar(N * A / 2, ph), hint: '$X(k_0)=\\frac{NA}{2}e^{j\\varphi}$' }, { key: 'b', label: 'X(' + (N - k0) + ')', answer: C.polar(N * A / 2, -ph), hint: '$X(N-k_0)=\\frac{NA}2e^{-j\\varphi}$' }, { key: 'c', label: 'X(0)', answer: 0, hint: '整周期余弦的平均值为 0' }],
          hints: ['可以写成极坐标形式，例如 `8∠45°`。'],
          solution: '整周期截取，谱线只在 $k_0=' + k0 + '$ 与 $N-k_0=' + (N - k0) + '$：$X(' + k0 + ')=\\frac{' + N + '\\cdot' + A + '}{2}e^{j\\varphi}=' + K.ctex(C.polar(N * A / 2, ph)) + '$，$X(' + (N - k0) + ')=' + K.ctex(C.polar(N * A / 2, -ph)) + '$，其余 $X(k)=0$。' };
      } }
    ]
  };

  UI.registerModule({ id: 'dft', title: 'DFT 与 IDFT', nav: 'DFT 与 IDFT', icon: 'dft', group: '第一阶段 · 核心算法',
    desc: '$W_N=e^{-j2\\pi/N}$ · 逐项乘加 · DFT 矩阵 · 共轭对称', theory, mistakes, examples, practice, mount });
})();
