/**
 * DSP Studio · 模块四：采样与频谱泄漏
 * ------------------------------------------------------------
 * 参数：f0、fs、观察点数 L、DFT 点数 N（N>L 即补零）、窗函数、幅度、初相，可加第二个正弦。
 * 预设 A～E 对应：整周期无泄漏 / 非整周期泄漏 / 补零看到窗谱 / 固定 L 逐步补零 / 两个相近正弦（加长 L vs 补零）。
 * 核心区分：谱线间隔 F=fs/N（频谱采样密度，补零可减小）与物理分辨率≈fs/L（由观察时长决定，补零不能改善）。
 */
(function () {
  'use strict';
  const K = UI.kit, h = UI.h, w = UI.w;
  const fmt = (v, d) => K.fn(v, d == null ? 4 : d);
  const PI = Math.PI;

  const DEFAULTS = { fs: 12800, f0: 300, A: 1, phiDeg: 0, L: 128, N: 128, win: 'rect', beta: 7.865, two: false, f1: 340, A1: 1,
    scale: 'lin', cmp: false, Lcmp: 512, sweep: false };
  const PRESETS = [
    { name: 'A 整周期 L=N=128', desc: 'fs=12800，f0=300，L=N=128：F=100 Hz，k0=3 恰为整数，窗内 3 个整周期，只有 k=3 与 k=125 两根谱线', p: { L: 128, N: 128 } },
    { name: 'B 非整周期 L=N=130', desc: 'L=N=130：k0=3.047 不是整数，能量泄漏到所有谱线', p: { L: 130, N: 130 } },
    { name: 'C 补零 L=128, N=512', desc: '同 A 的数据补零到 512 点：谱线变密，显露出矩形窗的 sinc 包络（主瓣宽 2fs/L=200 Hz）', p: { L: 128, N: 512 } },
    { name: 'D 固定 L 逐步补零', desc: 'L=128 不变，N=128→256→512→1024→2048：谱线越来越密，但包络（DTFT）不变', p: { L: 128, N: 128, sweep: true } },
    { name: 'E 两个相近正弦', desc: '300 Hz 与 340 Hz（相差 40 Hz）：L=128 补零到 2048 仍分不开；L=512 能分开', p: { two: true, f1: 340, L: 128, N: 2048, cmp: true, Lcmp: 512 } }
  ];
  const SWEEP = [1, 2, 4, 8, 16];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let R = null;

    // ---------- 中间 ----------
    const cells = K.grid(lab.center, { cols: '1fr', rows: '0.9fr 1.25fr 0.95fr', cells: [{ id: 't' }, { id: 's' }, { id: 'w' }] });
    const pT = K.plot(cells.t, { title: '时域：采样序列 x(n)', xLabel: 'n', xName: 'n', labelsTopPad: true, exportName: '泄漏_时域' });
    const pS = K.plot(cells.s, { title: '幅度谱', xLabel: 'f (Hz)', xName: 'f', labelsTopPad: true, exportName: '泄漏_频谱' });
    const pW = K.plot(cells.w, { title: '窗函数频谱', xLabel: 'f − f0 (Hz)', xName: 'Δf', labelsTopPad: true, exportName: '泄漏_窗谱' });

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设 A～E');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);
    const pSig = w.panel('信号与采样');
    const fsN = w.num('采样频率 fs', { value: P.fs, min: 1, max: 1e6, step: 100, unit: 'Hz', onChange: (v) => { P.fs = v; recompute(); } });
    const f0N = w.num('信号频率 f0', { value: P.f0, min: 0, max: 1e6, step: 10, unit: 'Hz', slider: true, sliderMin: 0, sliderMax: 1500, sliderStep: 5, onChange: (v) => { P.f0 = v; recompute(); } });
    const aN = w.num('幅度 A', { value: P.A, min: 0, max: 100, step: 0.1, onChange: (v) => { P.A = v; recompute(); } });
    const phN = w.num('初相 φ', { value: P.phiDeg, min: -360, max: 360, step: 5, unit: '°', onChange: (v) => { P.phiDeg = v; recompute(); } });
    const twoT = w.toggle('叠加第二个正弦', P.two, (v) => { P.two = v; syncVis(); recompute(); });
    const f1N = w.num('第二个频率 f1', { value: P.f1, min: 0, max: 1e6, step: 5, unit: 'Hz', slider: true, sliderMin: 0, sliderMax: 1500, sliderStep: 5, onChange: (v) => { P.f1 = v; recompute(); } });
    const a1N = w.num('第二个幅度 A1', { value: P.A1, min: 0, max: 100, step: 0.1, onChange: (v) => { P.A1 = v; recompute(); } });
    const twoBox = h('div', {}, [f1N.el, a1N.el]);
    [fsN.el, f0N.el, h('div', { class: 'row2' }, [aN.el, phN.el]), twoT.el, twoBox].forEach(e => pSig.body.appendChild(e));
    side.appendChild(pSig.el);
    const pDft = w.panel('截断与 DFT');
    const lN = w.num('观察点数 L（截断长度）', { value: P.L, min: 2, max: 4096, step: 1, int: true, onChange: (v) => { P.L = v; if (P.N < v) { P.N = v; nN.set(v, true); } recompute(); } });
    const nN = w.num('DFT 点数 N（N > L 即补零）', { value: P.N, min: 2, max: 8192, step: 1, int: true, onChange: (v) => { P.N = Math.max(v, P.L); if (v < P.L) { UI.toast('N 不能小于 L（否则时域混叠），已取 N=L', 'warn'); nN.set(P.N, true); } recompute(); } });
    const winSel = w.select('窗函数', Object.keys(DSP.win.WINDOWS).map(k => ({ value: k, label: DSP.win.WINDOWS[k].name })), P.win, (v) => { P.win = v; syncVis(); recompute(); });
    const betaN = w.num('凯塞窗 β', { value: P.beta, min: 0, max: 20, step: 0.1, onChange: (v) => { P.beta = v; recompute(); } });
    const scSeg = w.seg('纵轴', [{ value: 'lin', label: '|X(k)| 线性' }, { value: 'db', label: 'dB（归一化）' }], P.scale, (v) => { P.scale = v; draw(); });
    const cmpT = w.toggle('对照：加长观察 L（下图显示第二组）', P.cmp, (v) => { P.cmp = v; syncVis(); recompute(); });
    const lcN = w.num('对照组的 L', { value: P.Lcmp, min: 2, max: 8192, step: 1, int: true, onChange: (v) => { P.Lcmp = v; recompute(); } });
    [h('div', { class: 'row2' }, [lN.el, nN.el]), winSel.el, K.note('窗函数分母取 L−1（与课件 FIR 窗函数一致的对称型窗）；MATLAB 等软件的“周期型”窗分母为 L，数值略有差别。'), betaN.el, scSeg.el, cmpT.el, lcN.el].forEach(e => pDft.body.appendChild(e));
    side.appendChild(pDft.el);
    const pRes = w.panel('关键量');
    const resKv = w.kv([]);
    const verdict = h('div', { class: 'note', style: { marginTop: '6px' } });
    pRes.body.appendChild(resKv.el); pRes.body.appendChild(verdict);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: SWEEP.length, interval: 1400, onStep: (i) => { P.N = Math.min(8192, P.L * SWEEP[i]); nN.set(P.N, true); recompute(true); },
      labels: (i) => '补零演示：N = ' + SWEEP[i] + 'L = ' + Math.min(8192, P.L * SWEEP[i]) + '（F = fs/N = ' + fmt(P.fs / Math.min(8192, P.L * SWEEP[i]), 3) + ' Hz）' });
    const tabs = w.tabs([{ id: 'exp', title: '参数解读' }, { id: 'tbl', title: '谱线数据' }, { id: 'win', title: '窗函数对比' }]);
    lab.bottom.appendChild(player.el);
    lab.bottom.appendChild(tabs.el);
    const expBox = h('div', { class: 'doc', style: { maxWidth: 'none', padding: '4px 6px' } }); tabs.panes.exp.appendChild(expBox);
    const tbl = w.table([{ key: 'k', title: 'k', cls: 'c' }, { key: 'f', title: 'f_k = kF (Hz)' }, { key: 'm', title: '|X(k)|' }, { key: 'db', title: '20lg|X|/max (dB)' }, { key: 'note', title: '说明' }], []);
    tabs.panes.tbl.appendChild(tbl.el);
    const WT = DSP.win.WINDOWS;
    const winBox = h('div'); tabs.panes.win.appendChild(winBox);
    /**
     * “窗函数对比”页（v1.0.1，整改要求第六节）：按**当前 L、fs、N** 数值计算各窗的主瓣与旁瓣，
     * 与课件表值并列，并写清单位（rad/sample、Hz、N 点 DFT 的谱线数），不再只给一张固定表。
     */
    function renderWinTab() {
      const WT = DSP.win.WINDOWS, L = P.L, fs = P.fs, N = P.N;
      const rows = Object.keys(WT).map(k => {
        const m = DSP.win.windowMetrics(k, L, P.beta);
        return '<tr class="' + (k === P.win ? 'hl' : '') + '"><td>' + WT[k].name + (k === 'kaiser' ? '（β=' + fmt(P.beta, 3) + '）' : '') + '</td>' +
          '<td class="c">' + fmt(m.halfWidth / (2 * PI / L), 4) + '</td><td class="c">' + fmt(toHz(m.halfWidth), 4) + '</td><td class="c">' + fmt(m.halfWidth / (2 * PI) * N, 3) + '</td>' +
          '<td class="c">' + fmt(toHz(m.fullWidth), 4) + '</td><td class="c">' + fmt(toHz(m.bw3), 4) + '</td><td class="c">' + fmt(m.sidelobeDb, 3) + '</td>' +
          '<td class="c">' + WT[k].mainlobe + 'π/L，' + WT[k].sidelobe + ' dB' + (k === 'kaiser' ? '（β=7.865）' : '') + '</td></tr>';
      }).join('');
      winBox.innerHTML = '<table class="tbl" style="width:auto"><thead><tr><th>窗</th><th class="c">第一零点 ×(2π/L)</th><th class="c">主瓣半宽 (Hz)</th><th class="c">半宽 = 几根谱线（N=' + N + '）</th><th class="c">零点间全宽 (Hz)</th><th class="c">−3 dB 全宽 (Hz)</th><th class="c">最大旁瓣 (dB)</th><th class="c">课件表值（全宽、旁瓣）</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<div class="note" style="margin-top:6px">以上按当前 L=' + L + '、fs=' + fs + ' Hz 由窗的 DTFT 数值计算（窗分母取 L−1）。“主瓣半宽”= 中心到第一零点（谷点）；“零点间全宽”= 它的 2 倍；−3 dB 全宽是另一种宽度定义，数值更小。' +
        '单位换算：ω（rad/sample）× fs/(2π) = Hz，× N/(2π) = 谱线数。矩形窗第一零点恰为 2π/L（即 fs/L Hz）；对称汉宁、汉明、布莱克曼窗的零点与 4π/L、6π/L 的表值略有差别（分母是 L−1），L 越大越接近。课件表值是近似的经验值。</div>';
    }

    function syncVis() {
      twoBox.style.display = P.two ? '' : 'none';
      betaN.el.style.display = P.win === 'kaiser' ? '' : 'none';
      lcN.el.style.display = P.cmp ? '' : 'none';
    }

    function analyse(L, N) {
      const tones = [{ A: P.A, f: P.f0, phi: P.phiDeg * Math.PI / 180 }];
      if (P.two) tones.push({ A: P.A1, f: P.f1, phi: 0 });
      const s = DSP.win.sampleTones(tones, P.fs, L, P.win, P.beta);
      const X = DSP.win.dftMag(s.x, N);
      const mag = X.map(z => Math.hypot(z.re, z.im));
      let Nd = 4096; while (Nd < 8 * N && Nd < 32768) Nd *= 2;
      const env = DSP.fft.magSpectrum(s.x, Nd);
      return { tones, s, mag, env, Nd, L, N, info: DSP.win.leakageInfo(P.f0, P.fs, L, N) };
    }
    function recompute(fromSweep) {
      if (!(P.fs > 0) || !(P.L >= 2) || !(P.N >= P.L)) return;
      if (!fromSweep) { const i = SWEEP.indexOf(P.N / P.L); player.go(i >= 0 ? i : 0, true); }
      R = analyse(P.L, P.N);
      R.cmp = P.cmp ? analyse(P.Lcmp, Math.max(P.N, P.Lcmp)) : null;
      // v1.0.1：图、数值与文字共用的“同一份”派生量（见 DSP.win.windowMetrics / toneTheory）
      R.wm = DSP.win.windowMetrics(P.win, P.L, P.beta);
      R.tt = DSP.win.toneTheory(P.A, P.phiDeg * PI / 180, P.f0, P.fs, P.L, P.N, P.win, P.beta);
      R.needL = P.two ? DSP.win.minLengthToResolve(P.win, Math.abs(P.f1 - P.f0), P.fs, P.beta) : null;
      api.store.set('params', P);
      draw();
    }

    function specSeries(A, colorStem, label) {
      const fs = P.fs, N = A.N, half = Math.floor(N / 2);
      const peak = Math.max(...A.mag, 1e-300);
      const val = (m) => (P.scale === 'db' ? K.db(m / peak, 1e-8) : m);
      const ks = K.range(0, half);
      const series = [];
      // DTFT 包络（补零到 Nd 的密集 FFT）
      const ex = [], ey = [];
      for (let k = 0; k <= A.Nd / 2; k++) { ex.push(k * fs / A.Nd); ey.push(val(A.env[k])); }
      series.push({ type: 'line', x: ex, y: ey, color: 'var(--c-env)', width: 1.2, dash: '5 3', name: 'DTFT 包络 |X(e^jω)|', hover: false });
      series.push({ type: 'stem', x: ks.map(k => k * fs / N), y: ks.map(k => val(A.mag[k])), color: colorStem, name: label, r: N > 300 ? 1.6 : (N > 140 ? 2.4 : 3.2), width: N > 300 ? 1 : 1.5,
        base: P.scale === 'db' ? -160 : 0, tip: (i) => 'k = ' + i + '<br>f = ' + fmt(i * fs / N, 2) + ' Hz<br>|X(k)| = ' + fmt(A.mag[i], 4) + '<br>' + fmt(K.db(A.mag[i] / peak, 1e-8), 2) + ' dB' });
      A.tones.forEach((t, i) => series.push({ type: 'vline', x: DSP.win.aliasOf(t.f, fs), color: i ? 'var(--c-w)' : 'var(--c-hl)', label: (i ? 'f1' : 'f0') + '=' + fmt(t.f, 2) + ' Hz', labelRow: i }));
      return series;
    }
    function draw() {
      if (!R) return;
      const fs = P.fs, L = P.L, N = P.N, info = R.info;
      // 时域
      const n = K.range(0, L - 1);
      const tS = [];
      const span = [-Math.round(0.15 * N) - 1, N + Math.round(0.15 * N) + 1];
      // 连续信号（细线）
      const tc = K.linspace(Math.max(span[0], -0.15 * L), Math.min(span[1], 1.15 * L), Math.min(4000, Math.max(400, L * 10)));   // 原连续信号只画观察窗附近
      tS.push({ type: 'line', x: tc, y: tc.map(t => R.tones.reduce((a, q) => a + q.A * Math.cos(2 * Math.PI * q.f * t / fs + (q.phi || 0)), 0)), color: 'var(--c-env)', width: 0.8, name: '原连续信号', hover: false, opacity: 0.6 });
      // DFT 隐含的 N 点周期延拓
      const per = [], perV = [];
      for (let m = span[0]; m <= span[1]; m++) { if (m >= 0 && m < N) continue; const r = ((m % N) + N) % N; per.push(m); perV.push(r < L ? R.s.x[r] : 0); }
      tS.push({ type: L > 80 ? 'points' : 'stem', x: per, y: perV, color: 'var(--c-h)', hollow: true, r: L > 80 ? 1.8 : 2.6, name: 'DFT 隐含的周期延拓', opacity: 0.6 });
      if (N > L) tS.push({ type: 'xband', x0: L - 0.5, x1: N - 0.5, color: 'var(--c-env)', opacity: 0.1, label: '补零 ' + (N - L) + ' 点' });
      if (P.win !== 'rect') tS.push({ type: 'line', x: n, y: R.s.w.map(v => v * (P.A + (P.two ? P.A1 : 0))), color: 'var(--c-w)', dash: '4 3', width: 1.2, name: DSP.win.WINDOWS[P.win].name + '包络' });
      tS.push({ type: L > 80 ? 'points' : 'stem', x: n, y: R.s.x, color: 'var(--c-x)', r: L > 80 ? 2 : 3, name: P.win === 'rect' ? 'x(n)（截断 L 点）' : 'x(n)·w(n)' });
      tS.push({ type: 'xband', x0: -0.5, x1: L - 0.5, color: 'var(--accent)', opacity: 0.05 });
      pT.setOptions({ xDomain: span, title: '时域：L=' + L + ' 点（观察时长 Tp=L/fs=' + fmt(1000 * L / fs, 3) + ' ms，含 ' + fmt(info.cyclesInWindow, 3) + ' 个周期' + (info.integerCycles ? '，整周期' : '，非整周期') + '）' }).setSeries(tS);

      // 频谱
      const fMax = Math.min(fs / 2, Math.max(4 * Math.max(P.f0, P.two ? P.f1 : 0), Math.max(P.f0, P.two ? P.f1 : 0) + 12 * fs / L));
      pS.setOptions({ xDomain: [0, fMax], yDomain: P.scale === 'db' ? [-90, 6] : null, yLabel: P.scale === 'db' ? 'dB' : '|X(k)|',
        title: '幅度谱（L=' + L + '，N=' + N + '，F=fs/N=' + fmt(fs / N, 3) + ' Hz，' + DSP.win.WINDOWS[P.win].name + '）' }).setSeries(specSeries(R, 'var(--c-x)', '|X(k)|（N=' + N + '）'));

      // 下图：对照组 或 窗谱
      if (R.cmp) {
        const Lc = R.cmp.L, Nc = R.cmp.N;
        pW.setOptions({ xDomain: [0, fMax], yDomain: P.scale === 'db' ? [-90, 6] : null, xLabel: 'f (Hz)', xName: 'f', yLabel: P.scale === 'db' ? 'dB' : '|X(k)|',
          title: '对照：L=' + Lc + '，N=' + Nc + '（物理分辨率 fs/L=' + fmt(fs / Lc, 3) + ' Hz）' }).setSeries(specSeries(R.cmp, 'var(--c-y)', '|X(k)|（L=' + Lc + '）'));
      } else {
        const Wl = DSP.win.window(P.win, L, P.beta);
        let Nd = 8192; while (Nd < 16 * L && Nd < 65536) Nd *= 2;
        const Wm = DSP.fft.magSpectrum(Wl, Nd);
        const W0 = Wm[0] || 1;
        const range = 8 * fs / L;
        const xs = [], ys = [];
        for (let k = -Nd / 2; k <= Nd / 2; k++) { const f = k * fs / Nd; if (Math.abs(f) > range) continue; xs.push(f); ys.push(K.db(Wm[(k + Nd) % Nd] / W0, 1e-8)); }
        // v1.0.1（S04）：主瓣半宽 = 中心到第一零点，由当前窗型与 L 数值计算（矩形窗恰为 fs/L），
        // 图中阴影、标签与右侧文字都用同一个 R.wm，不再把“全宽”误写成“半宽”。
        const wm = R.wm, ml = toHz(wm.halfWidth), b3 = toHz(wm.bw3) / 2;
        pW.setOptions({ xDomain: [-range, range], yDomain: [-100, 5], xLabel: 'f − f0 (Hz)', xName: 'Δf', yLabel: 'dB',
          title: DSP.win.WINDOWS[P.win].name + '频谱（L=' + L + '）：主瓣全宽 ' + fmt(2 * ml, 4) + ' Hz，−3 dB 全宽 ' + fmt(2 * b3, 4) + ' Hz' }).setSeries([
          { type: 'xband', x0: -ml, x1: ml, color: 'var(--c-hl)', opacity: 0.07, label: '主瓣 ±' + fmt(ml, 4) + ' Hz（到第一零点）' },
          { type: 'line', x: xs, y: ys, color: 'var(--c-w)', width: 1.4, name: '20lg|W|/W(0)' },
          { type: 'hline', y: -3.0103, color: 'var(--c-hl)', dash: '2 3' },
          { type: 'hline', y: wm.sidelobeDb, color: 'var(--muted)', labelLeft: true, label: '本 L 实测最大旁瓣 ' + fmt(wm.sidelobeDb, 3) + ' dB（表值 ' + DSP.win.WINDOWS[P.win].sidelobe + ' dB）' }
        ]);
      }
      updateSide();
    }

    /** rad/sample → Hz */
    function toHz(om) { return om * P.fs / (2 * PI); }
    /** 单频信号最大谱线的理论说明：按直流 / 奈奎斯特 / 相干 / 非相干分别给出（数据来自 DSP.win.toneTheory） */
    function toneText(tt) {
      const wn = DSP.win.WINDOWS[P.win].name;
      if (tt.kind === 'dc') return '直流：正负频率分量重合于 k=0，理论 |A·cosφ|·Σw(n) = ' + fmt(tt.value, 4) + (P.win === 'rect' ? '（矩形窗 Σw=L）' : '') + '，不是 A·Σw/2';
      if (tt.kind === 'nyquist') return '奈奎斯特 k=N/2：正负频率分量重合，理论 |A·cosφ|·Σw(n) = ' + fmt(tt.value, 4) + '，不是 A·Σw/2';
      if (tt.kind === 'coherent') return tt.exactSimple
        ? '相干：理论 (A/2)·Σw(n) = ' + fmt(tt.value, 4) + (P.win === 'rect' ? ' = A·L/2' : '')
        : '相干：理论 ' + fmt(tt.value, 4) + ' ≈ (A/2)·Σw(n) = ' + fmt(tt.approx, 4) + '，差值来自负频率分量经' + wn + '旁瓣的贡献';
      return '非相干：k0 不是整数，没有单一的理论峰值。真实频率落在两根谱线之间，峰值一般低于相干时的 (A/2)·Σw(n) = ' + fmt(tt.approx, 4) + '（栅栏效应），但负频率分量的旁瓣叠加也可能使它略高' + (tt.note ? '（' + tt.note + '）' : '');
    }
    /** 窗内整周期且 N=L 时的结论：先在实际谱线上核对“其余谱线是否为 0”，再下结论（S03） */
    function coherentVerdict() {
      const tt = R.tt, N = P.N, peak = Math.max(...R.mag);
      const lines = tt.kind === 'coherent' ? [tt.k, (N - tt.k) % N] : [tt.k];
      let other = 0, kOther = -1;
      R.mag.forEach((m, k) => { if (lines.indexOf(k) < 0 && m > other) { other = m; kOther = k; } });
      const where = tt.kind === 'dc' ? '只有 k=0 一根谱线（直流，正负频率重合）' : (tt.kind === 'nyquist' ? '只有 k=N/2 一根谱线（正负频率在 π 处重合）' : '只有 k0=' + tt.k + ' 与 N−k0=' + ((N - tt.k) % N) + ' 两根谱线');
      if (!(peak > 0)) return '本组参数下信号在所有谱线上都为 0（例如直流且 cosφ=0）。';
      if (other <= 1e-9 * peak) return '窗内恰好整周期且 N=L：' + where + '，其余谱线数值上为 0（< 1e-9 倍峰值）——<b>看不到泄漏</b>。这是矩形窗的窗谱零点恰好落在其余谱线上，并不是没有窗谱。';
      const nb = [tt.k + 1, tt.k + 2].filter(k => k < N && lines.indexOf(k) < 0).map(k => '|X(' + k + ')| = ' + fmt(R.mag[k], 4));
      return '窗内整周期且 k0 为整数，但' + DSP.win.WINDOWS[P.win].name + '的窗谱零点不在其余谱线上：除' + where.replace('只有', '') + '外，相邻谱线并不为 0（' + nb.join('，') + '；最大的是 |X(' + kOther + ')| = ' + fmt(other, 4) + '）。这是加窗使主瓣变宽的结果，不是非整周期造成的泄漏。';
    }
    function updateSide() {
      const fs = P.fs, L = P.L, N = P.N, info = R.info;
      const peak = Math.max(...R.mag);
      let kPk = 0;
      for (let k = 1; k <= Math.floor(N / 2); k++) if (R.mag[k] > R.mag[kPk]) kPk = k;
      const kT = R.tt.k == null ? null : (R.tt.k <= N / 2 ? R.tt.k : N - R.tt.k);   // k0 在 0…N/2 内的对应谱线
      const items = [
        { k: '谱线间隔 F = fs/N', v: fmt(fs / N, 4) + ' Hz（频谱采样密度）', cls: 'em' },
        { k: '物理分辨率 ≈ fs/L = 1/Tp', v: fmt(fs / L, 4) + ' Hz（由观察时长决定）', cls: 'em' },
        { k: '观察时长 Tp = L/fs', v: fmt(1000 * L / fs, 4) + ' ms' },
        { k: 'f0 对应的“频点” k0 = f0·N/fs', v: fmt(info.k0, 4) + (info.onBin ? '（整数，恰在谱线上）' : '（非整数）'), cls: info.onBin ? 'ok' : 'warn' },
        { k: '窗内周期数 f0·L/fs', v: fmt(info.cyclesInWindow, 4) + (info.integerCycles ? '（整周期）' : '（非整周期）'), cls: info.integerCycles ? 'ok' : 'warn' },
        // 最大谱线只在 0 ≤ k ≤ N/2 中找（与频谱图显示范围一致；实信号另一半是镜像）
        { k: '最大谱线（0≤k≤N/2）', v: '|X(' + kPk + ')| = ' + fmt(R.mag[kPk], 4) },
        // 理论值只对应 k0 这一根谱线（补零时最大值未必在 k0 上，见预设 D）；非相干时不给理论峰值
        P.two ? null : (R.tt.k != null
          ? { k: 'k0 处谱线与理论值', v: '|X(' + kT + ')| = ' + fmt(R.mag[kT], 4) + '（' + toneText(R.tt) + '）', cls: Math.abs(R.tt.value - R.mag[kT]) < 1e-6 * Math.max(1, R.tt.value) ? 'ok' : 'bad' }
          : { k: '理论值', v: toneText(R.tt) }),
        { k: DSP.win.WINDOWS[P.win].name + '主瓣（本 L）', v: '半宽（中心到第一零点）' + fmt(toHz(R.wm.halfWidth), 4) + ' Hz = ' + fmt(R.wm.halfWidth / (2 * PI) * N, 4) + ' 根谱线；全宽 ' + fmt(toHz(R.wm.fullWidth), 4) + ' Hz；−3 dB 全宽 ' + fmt(toHz(R.wm.bw3), 4) + ' Hz' }
      ];
      if (P.f0 > fs / 2) items.push({ k: '注意：f0 > fs/2', v: '发生频率混叠，视在频率 ' + fmt(info.aliasFreq, 4) + ' Hz', cls: 'bad' });
      if (P.two) { const df = Math.abs(P.f1 - P.f0); items.push(R.needL == null ? { k: '两频率间隔 Δf', v: df === 0 ? '0 Hz：两个分量频率相同，实为同一频率的叠加，不存在分辨问题' : fmt(df, 4) + ' Hz：间隔过小，需要极长的观察时间', cls: 'warn' } : { k: '两频率间隔 Δf', v: fmt(df, 4) + ' Hz；主瓣半宽 ' + fmt(toHz(R.wm.halfWidth), 4) + ' Hz；按“Δf ≥ 主瓣半宽”需 L ≥ ' + R.needL + '（' + DSP.win.WINDOWS[P.win].name + '）', cls: L >= R.needL ? 'ok' : 'bad' }); }
      resKv.set(items);
      // 结论
      let v;
      if (P.two) {
        const need = R.needL;
        if (need == null) v = P.f1 === P.f0 ? '两个分量频率相同，叠加后仍是同一频率的正弦，不存在“分辨两个频率”的问题。' : '两个频率相差过小，需要极长的观察时间才能分开。';
        else v = '两个正弦相差 ' + fmt(Math.abs(P.f1 - P.f0), 3) + ' Hz。当前 L=' + L + ' 时' + DSP.win.WINDOWS[P.win].name + '的主瓣半宽（中心到第一零点）为 ' + fmt(toHz(R.wm.halfWidth), 4) + ' Hz（全宽 ' + fmt(toHz(R.wm.fullWidth), 4) + ' Hz）' + (P.win === 'rect' ? '，恰为 fs/L' : '，由当前窗与 L 数值计算') + '。按“频率间隔 ≥ 主瓣半宽”的判据需 L ≥ ' + need + (L >= need ? '，<b>可以分辨</b>。' : '，<b>分辨不开</b>——无论补零到多少点都一样（补零只让谱线更密）。') + (R.cmp ? ' 下图 L=' + R.cmp.L + '：' + (R.cmp.L >= need ? '能分开。' : '仍分不开。') : '') + '（这是常用的粗略判据：两主瓣峰值至少要错开到对方的第一零点。）';
      } else if (R.tt.kind !== 'noncoherent' && N === L) v = coherentVerdict();
      else if (N > L) v = '补零 N=' + N + '>L：谱线间隔变为 ' + fmt(fs / N, 3) + ' Hz，DFT 在<b>同一个 DTFT 包络</b>上采得更密，显露出窗谱的主瓣与旁瓣；但主瓣宽度仍由 L 决定，<b>物理分辨率不变</b>。';
      else v = '窗内不是整周期：截断处不连续（看时域图中周期延拓的接缝），能量<b>泄漏</b>到 k0 附近乃至所有谱线；峰值也偏离真实频率（栅栏效应）。可加窗降低旁瓣，或使 L 包含整周期。';
      verdict.innerHTML = v;
      // 参数解读
      expBox.innerHTML = UI.doc.render('**谱线间隔** $F=\\dfrac{f_s}{N}=\\dfrac{' + fs + '}{' + N + '}=' + fmt(fs / N, 4) + '$ Hz —— DFT 在频率轴上“采样”的密度，第 $k$ 根谱线对应 $f_k=kF$。\n\n' +
        '**物理分辨率** $\\approx\\dfrac{f_s}{L}=\\dfrac1{T_p}=' + fmt(fs / L, 4) + '$ Hz —— 由截断长度（观察时长 $T_p=L/f_s$）决定。补零（增大 $N$ 而 $L$ 不变）只减小 $F$，**不改变**分辨率。\n\n' +
        '**$k_0=f_0N/f_s=' + fmt(info.k0, 4) + '$**：' + (info.onBin ? '整数，信号频率恰好落在第 ' + info.kNear + ' 根谱线上。' : '非整数，真实频率落在第 ' + Math.floor(info.k0) + ' 与第 ' + Math.ceil(info.k0) + ' 根谱线之间（栅栏效应）。') + '\n\n' +
        '**泄漏的根源**：有限长截断 = 乘窗 ⇒ 频谱与窗谱卷积，单根谱线被抹成主瓣+旁瓣。窗内整周期且 $N=L$ 时 DFT 恰好采在零点上，泄漏“看不见”。');
      // 谱线数据：峰值附近 ±12 根
      const half = Math.floor(N / 2);
      const k0 = Math.round(info.k0);
      const rows = [];
      for (let k = Math.max(0, k0 - 12); k <= Math.min(half, k0 + 12); k++) rows.push({ k, f: fmt(k * fs / N, 3), m: fmt(R.mag[k], 5), db: fmt(K.db(R.mag[k] / peak, 1e-12), 2), note: k === k0 ? '最接近 f0' : '', _hl: k === k0 });
      tbl.set(rows);
      renderWinTab();
    }

    function applyParams(p) {
      Object.assign(P, p);
      fsN.set(P.fs, true); f0N.set(P.f0, true); aN.set(P.A, true); phN.set(P.phiDeg, true); twoT.set(P.two, true); f1N.set(P.f1, true); a1N.set(P.A1, true);
      lN.set(P.L, true); nN.set(P.N, true); winSel.set(P.win, true); betaN.set(P.beta, true); scSeg.set(P.scale, true); cmpT.set(P.cmp, true); lcN.set(P.Lcmp, true);
      syncVis();
      recompute();
      if (P.sweep) { player.go(0, true); UI.toast('点击下方“播放”或“下一步”逐步补零：N = L, 2L, 4L, 8L, 16L', 'info'); }
    }
    syncVis();
    recompute();
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        const half = Math.floor(P.N / 2);
        return { json: { params: P, F: P.fs / P.N, resolution: P.fs / P.L, k0: R.info.k0, mag: R.mag.slice(0, half + 1) },
          csv: K.csv(['k', 'f_k(Hz)', '|X(k)|'], K.range(0, half).map(k => [k, k * P.fs / P.N, R.mag[k]])) };
      }
    };
  }

  const theory = `
## 采样、截断与 DFT

对连续信号 $x_a(t)$ 以 $f_s$ 采样得到 $x(n)=x_a(nT)$，再截取 $L$ 点（相当于乘长度 $L$ 的窗 $w(n)$），最后做 $N$ 点 DFT（$N>L$ 时补零）。

| 量 | 公式 | 含义 |
| --- | --- | --- |
| 观察时长 | $T_p=L/f_s$ | 截取了多长时间的信号 |
| 谱线间隔（频谱采样间隔） | $F=f_s/N$ | DFT 在频率轴上的采样密度 |
| 物理分辨率 | $\\approx f_s/L=1/T_p$ | 能分开两个频率的最小间隔（矩形窗量级） |
| 第 $k$ 根谱线 | $f_k=kF=kf_s/N$ | $k=0\\sim N/2$ 对应 $0\\sim f_s/2$ |

## 频谱泄漏

截断 = 乘窗 ⇒ $X(e^{j\\omega})=\\frac1{2\\pi}X_a(e^{j\\omega})\\circledast W(e^{j\\omega})$：每根理想谱线都被窗谱抹开成**主瓣 + 旁瓣**。
- **矩形窗**、窗内恰好**整周期**且 $N=L$：$k_0=f_0N/f_s$ 为整数，DFT 采样点恰好落在主瓣峰与旁瓣零点上，**看不到泄漏**（预设 A）。此时普通频点的谱线幅度为 $\\dfrac{AL}{2}$；但**直流**（$f_0=0$）和**偶数 $N$ 的奈奎斯特频点**（$f_0=f_s/2$）上正负频率两个分量重合，幅度为 $AL|\\cos\\varphi|$，不是 $\\dfrac{AL}2$。
- 换成汉宁等窗后，窗谱零点不再落在其余谱线上，即使整周期，$k_0\\pm1$ 等相邻谱线也不为 0（主瓣变宽的结果，见右侧实测值）。
- 非整周期：采样点落在主瓣侧面和旁瓣上，能量分散到所有谱线（预设 B），峰值位置也偏离真实频率（**栅栏效应**）。
- 减小泄漏：加旁瓣低的窗（汉宁、汉明、布莱克曼、凯塞），代价是主瓣变宽、分辨率下降。

## 补零 ≠ 提高分辨率

补零（$L$ 不变、$N$ 增大）只是在**同一个** DTFT 包络上采得更密，$F$ 变小、谱形看得更清楚（预设 C、D），但主瓣宽度不变：矩形窗零点间全宽为 $2f_s/L$（半宽 $f_s/L$，即第一零点在 $\\pm f_s/L$），其他窗更宽（数值见“窗函数对比”页，随窗型和 $L$ 计算）。
要分开两个相近频率 $\\Delta f$，必须**加长观察时间**。常用判据是 $\\Delta f$ 不小于主瓣半宽：矩形窗即 $f_s/L\\le\\Delta f$，$L\\ge f_s/\\Delta f$（预设 E：$\\Delta f=40$ Hz，需 $L\\ge320$）；其他窗的主瓣更宽，所需 $L$ 更长。

> [!key] 一句话
> **$F=f_s/N$ 决定“谱线多密”，$f_s/L$ 决定“能分多细”。** 补零改前者，加长数据改后者。

> [!src] 依据
> 知识库《DFT专题》频谱分析与泄漏部分（课件第 3 章）；预设 A～E 的参数来自本软件的任务说明。
`;
  const mistakes = `
## 频谱分析常见错误

| 错误 | 正确理解 |
| --- | --- |
| 补零可以提高频率分辨率 | 补零只减小谱线间隔 $F$，物理分辨率由 $L$（$T_p$）决定 |
| 看到谱线都为 0 就说“没有泄漏” | 只是采样点恰好落在窗谱零点上（矩形窗、整周期且 $N=L$）；换窗后相邻谱线就不为 0 |
| 直流或奈奎斯特频点也套 $AL/2$ | 这两处正负频率分量重合，幅度为 $AL|\\cos\\varphi|$ |
| 把主瓣“全宽”当“半宽” | 矩形窗零点间全宽 $4\\pi/L$ rad（$2f_s/L$ Hz），半宽 $2\\pi/L$（$f_s/L$ Hz） |
| 分辨率写成 $f_s/N$ | 谱线间隔是 $f_s/N$；分辨率约 $f_s/L$ |
| 求最少采样点数时只看 $F$ | 要求分辨率 $F_0$ 时：$T_p\\ge1/F_0$，$L\\ge f_s/F_0$，再取 $N\\ge L$（常取 2 的幂） |
| 加窗一定更好 | 加窗降低旁瓣（泄漏）但主瓣变宽，相近频率更难分开 |
| $f_0>f_s/2$ 仍按原频率读谱 | 先检查混叠：视在频率折叠到 $[0,f_s/2]$ |
`;
  const examples = [
    { title: '预设 A：整周期', source: '本软件任务说明给定参数', body: '$f_s=12800$ Hz，$f_0=300$ Hz，$L=N=128$。求 $F$、$k_0$，并判断能否看到泄漏。',
      steps: ['$F=f_s/N=100$ Hz；$k_0=f_0/F=3$（整数）。', '窗内周期数 $f_0L/f_s=3$，整周期。', '谱线只出现在 $k=3$ 和 $k=125$，$|X(3)|=AL/2=64$（$A=1$），其余为 0，看不到泄漏。'], load: { L: 128, N: 128 } },
    { title: '预设 B：非整周期', source: '本软件任务说明给定参数', body: '同上，但 $L=N=130$。',
      steps: ['$F=12800/130\\approx98.46$ Hz；$k_0=300/98.46\\approx3.047$，非整数。', '窗内 3.047 个周期，截断处不连续。', '能量泄漏到所有谱线，峰值在 $k=3$，$|X(3)|\\approx65.26$，与 $AL/2=65$ 接近但不相等：非整周期时没有简单的理论峰值（谱线偏离主瓣峰会降低峰值，负频率分量的旁瓣叠加又可能抬高它）。'], load: { L: 130, N: 130 } },
    { title: '预设 E：补零能否分开两个频率？', source: '本软件任务说明给定参数', body: '$300$ Hz 与 $340$ Hz 两个等幅正弦，$f_s=12800$ Hz。比较 $L=128$ 补零到 $N=2048$ 与 $L=512$。',
      steps: ['$\\Delta f=40$ Hz；矩形窗需 $f_s/L\\lesssim40$，即 $L\\gtrsim320$。', '$L=128$：分辨率 100 Hz，补零到 2048 后谱线间隔 6.25 Hz，但仍只有一个宽峰。', '$L=512$：分辨率 25 Hz，出现两个峰。结论：分辨率靠加长数据，不靠补零。'], load: { two: true, f1: 340, L: 128, N: 2048, cmp: true, Lcmp: 512 } },
    { title: '最少点数', source: '典型题型（软件自拟数据）', body: '要求频率分辨率 $F_0\\le10$ Hz，信号最高频率 1 kHz。求最小记录时间、最大采样间隔、最少点数（取 2 的幂）。',
      steps: ['$T_p\\ge1/F_0=0.1$ s。', '$f_s\\ge2f_h=2$ kHz，$T\\le0.5$ ms。', '$L\\ge T_p f_s=200$，取 $N=256$。'] }
  ];

  const R_ = DSP.exam;
  const practice = { generators: [
    { id: 'param', title: 'F、k0 与分辨率', make(r) {
      const fs = [8000, 10000, 12800, 16000][R_.randInt(r, 0, 3)], N = [64, 100, 128, 200, 256, 512][R_.randInt(r, 0, 5)];
      const L = r() < 0.5 ? N : Math.round(N / 2);
      const f0 = R_.randInt(r, 2, 40) * fs / N / (r() < 0.5 ? 1 : 2);
      return { title: '谱线参数', statement: '$f_s=' + fs + '$ Hz，截取 $L=' + L + '$ 点，补零后做 $N=' + N + '$ 点 DFT，信号频率 $f_0=' + fmt(f0, 4) + '$ Hz。求谱线间隔 $F$、$k_0=f_0/F$、物理分辨率 $f_s/L$。',
        fields: [{ key: 'F', label: 'F\\ (\\text{Hz})', answer: fs / N }, { key: 'k0', label: 'k_0', answer: f0 * N / fs }, { key: 'res', label: 'f_s/L\\ (\\text{Hz})', answer: fs / L }],
        solution: '$F=' + fs + '/' + N + '=' + fmt(fs / N, 4) + '$ Hz，$k_0=' + fmt(f0 * N / fs, 4) + '$，分辨率 $' + fs + '/' + L + '=' + fmt(fs / L, 4) + '$ Hz。' };
    } },
    { id: 'minlen', title: '最少采样点数', make(r) {
      const F0 = [5, 10, 20, 25, 50][R_.randInt(r, 0, 4)], fh = [1000, 2000, 2500, 4000][R_.randInt(r, 0, 3)];
      const Tp = 1 / F0, fs = 2 * fh, Lmin = Math.ceil(Tp * fs), N2 = 1 << Math.ceil(Math.log2(Lmin));
      return { title: '频谱分析参数选择', statement: '要求分辨率 $F_0\\le' + F0 + '$ Hz，信号最高频率 $f_h=' + fh + '$ Hz（采样率取 $2f_h$）。求最小记录时间 $T_p$（s）、最少点数 $L$，基 2 FFT 点数 $N$。',
        fields: [{ key: 'Tp', label: 'T_p\\ (\\text{s})', answer: Tp }, { key: 'L', label: 'L_{\\min}', answer: Lmin, integer: true }, { key: 'N', label: 'N', answer: N2, integer: true }],
        solution: '$T_p\\ge1/F_0=' + fmt(Tp, 4) + '$ s；$f_s=' + fs + '$ Hz，$L\\ge T_pf_s=' + Lmin + '$；取 $N=' + N2 + '$。' };
    } }
  ] };

  UI.registerModule({ id: 'leakage', title: '采样与频谱泄漏', nav: '采样与频谱泄漏', icon: 'leak', group: '第一阶段 · 核心算法',
    desc: '谱线间隔 F=fs/N ≠ 分辨率 fs/L · 整周期 · 补零 · 加窗', theory, mistakes, examples, practice, mount });
})();
