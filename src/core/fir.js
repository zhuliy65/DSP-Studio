/**
 * DSP Studio · 核心算法库 · FIR 滤波器窗函数法设计（模块九）
 * ------------------------------------------------------------
 * 记号（核心公式表 §9，教师课件约定）：N 为**长度**，阶数为 N−1；α = τ = (N−1)/2。
 * 理想冲激响应（m = n − α）：
 *   低通 h_d(n) = sin(ω_c m)/(π m)，                  m=0 时取极限 ω_c/π
 *   高通 h_d(n) = [sin(π m) − sin(ω_c m)]/(π m)，      m=0 时 1 − ω_c/π
 *   带通 h_d(n) = [sin(ω_2 m) − sin(ω_1 m)]/(π m)，    m=0 时 (ω_2 − ω_1)/π
 *   带阻 h_d(n) = [sin(π m) − sin(ω_2 m) + sin(ω_1 m)]/(π m)，m=0 时 1 − (ω_2 − ω_1)/π
 * 加窗：h(n) = h_d(n)·w(n)，0 ≤ n ≤ N−1。窗函数法得到偶对称 h(n)：N 奇为 I 型，N 偶为 II 型
 * （II 型在 ω=π 处必为零，不能做高通、带阻）。
 * 实测阻带最小衰减 A_s = −20 lg max_{ω∈阻带}|H(e^{jω})|（以 1 为基准，与知识库验证程序口径一致），
 * 网格搜索后在局部极大值附近用黄金分割细化，精度优于 1e-4 dB。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const W = DSP.win;

  function sinc_pi(w, m) { return Math.sin(w * m) / (Math.PI * m); }

  /** 理想冲激响应（截取 0…N−1 并右移 α） */
  function idealImpulse(type, N, wc) {
    const alpha = (N - 1) / 2;
    const h = new Array(N);
    for (let n = 0; n < N; n++) {
      const m = n - alpha;
      const center = Math.abs(m) < 1e-12;
      switch (type) {
        case 'lowpass': h[n] = center ? wc / Math.PI : sinc_pi(wc, m); break;
        case 'highpass': h[n] = center ? 1 - wc / Math.PI : sinc_pi(Math.PI, m) - sinc_pi(wc, m); break;
        case 'bandpass': h[n] = center ? (wc[1] - wc[0]) / Math.PI : sinc_pi(wc[1], m) - sinc_pi(wc[0], m); break;
        case 'bandstop': h[n] = center ? 1 - (wc[1] - wc[0]) / Math.PI : sinc_pi(Math.PI, m) - sinc_pi(wc[1], m) + sinc_pi(wc[0], m); break;
        default: throw new Error('未知类型 ' + type);
      }
      if (Math.abs(h[n]) < 1e-16) h[n] = 0;   // sin(πm) 的舍入噪声
    }
    return { h, alpha };
  }

  /** 窗函数法设计 */
  function design(type, winType, N, wc, beta) {
    if (!(N >= 1) || !Number.isInteger(N)) throw new Error('长度 N 必须为正整数');
    const id = idealImpulse(type, N, wc);
    const w = W.window(winType, N, beta);
    const h = id.h.map((v, i) => v * w[i]);
    return { h, hd: id.h, w, alpha: id.alpha, N, order: N - 1, type, winType, wc, beta,
      lpType: linearPhaseType(h) };
  }

  /** 判断线性相位类型：I（N 奇偶对称）II（N 偶偶对称）III（N 奇奇对称）IV（N 偶奇对称），否则 null */
  function linearPhaseType(h, tol) {
    const t = tol == null ? 1e-12 : tol;
    const N = h.length;
    const scale = Math.max(1e-300, ...h.map(Math.abs));
    let sym = true, anti = true;
    for (let n = 0; n < N; n++) {
      if (Math.abs(h[n] - h[N - 1 - n]) > t * scale) sym = false;
      if (Math.abs(h[n] + h[N - 1 - n]) > t * scale) anti = false;
    }
    if (sym) return N % 2 ? 'I' : 'II';
    if (anti) return N % 2 ? 'III' : 'IV';
    return null;
  }
  const TYPE_INFO = {
    I: { sym: '偶对称', parity: '奇数', zeros: '无强制零点', can: '低通、高通、带通、带阻都可以' },
    II: { sym: '偶对称', parity: '偶数', zeros: 'H(π)=0（z=−1 处必有零点）', can: '不能做高通、带阻' },
    III: { sym: '奇对称', parity: '奇数', zeros: 'H(0)=H(π)=0', can: '只适合带通（微分器、希尔伯特变换器）' },
    IV: { sym: '奇对称', parity: '偶数', zeros: 'H(0)=0', can: '不能做低通、带阻' }
  };

  /** 线性相位的幅度函数 H_r(ω)：偶对称 Σ h(n)cos(ω(n−α))，奇对称 Σ h(n)sin(ω(α−n))… 这里统一给出实值 */
  function amplitude(h, w) {
    const N = h.length, alpha = (N - 1) / 2;
    let s = 0;
    for (let n = 0; n < N; n++) s += h[n] * Math.cos(w * (n - alpha));
    return s;
  }
  /** |H(e^{jω})| 直接计算（任意 h） */
  function magAt(h, w) {
    let re = 0, im = 0;
    for (let n = 0; n < h.length; n++) { re += h[n] * Math.cos(w * n); im -= h[n] * Math.sin(w * n); }
    return Math.hypot(re, im);
  }

  /** 在 [w1,w2] 上求 |H| 的最大值：网格 + 黄金分割细化（返回 {max, at}） */
  function maxMag(h, w1, w2, grid) {
    const n = grid || 2001;
    const om = [], v = [];
    for (let i = 0; i < n; i++) { const w = w1 + (w2 - w1) * i / (n - 1); om.push(w); v.push(magAt(h, w)); }
    let best = -1, at = w1;
    for (let i = 0; i < n; i++) {
      const isPeak = (i === 0 || v[i] >= v[i - 1]) && (i === n - 1 || v[i] >= v[i + 1]);
      if (!isPeak) continue;
      let val = v[i], pos = om[i];
      if (i > 0 && i < n - 1) {
        // 黄金分割在 [om[i-1], om[i+1]] 上细化局部极大
        let a = om[i - 1], b = om[i + 1];
        const g = (Math.sqrt(5) - 1) / 2;
        let c1 = b - g * (b - a), c2 = a + g * (b - a), f1 = magAt(h, c1), f2 = magAt(h, c2);
        for (let k = 0; k < 60; k++) {
          if (f1 > f2) { b = c2; c2 = c1; f2 = f1; c1 = b - g * (b - a); f1 = magAt(h, c1); }
          else { a = c1; c1 = c2; f1 = f2; c2 = a + g * (b - a); f2 = magAt(h, c2); }
        }
        const xm = (a + b) / 2, fm = magAt(h, xm);
        if (fm > val) { val = fm; pos = xm; }
      }
      if (val > best) { best = val; at = pos; }
    }
    return { max: best, at };
  }
  function minMag(h, w1, w2, grid) {
    const n = grid || 2001;
    let mn = Infinity, at = w1;
    for (let i = 0; i < n; i++) { const w = w1 + (w2 - w1) * i / (n - 1); const m = magAt(h, w); if (m < mn) { mn = m; at = w; } }
    return { min: mn, at };
  }

  /** 由设计类型与边缘频率给出通带/阻带区间（弧度） */
  function bandsOf(type, e) {
    switch (type) {
      case 'lowpass': return { pass: [[0, e.wp]], stop: [[e.ws, Math.PI]] };
      case 'highpass': return { pass: [[e.wp, Math.PI]], stop: [[0, e.ws]] };
      case 'bandpass': return { pass: [[e.wp1, e.wp2]], stop: [[0, e.ws1], [e.ws2, Math.PI]] };
      case 'bandstop': return { pass: [[0, e.wp1], [e.wp2, Math.PI]], stop: [[e.ws1, e.ws2]] };
    }
    throw new Error('未知类型');
  }
  /** 截止频率取过渡带中点 */
  function cutoffOf(type, e) {
    if (type === 'lowpass' || type === 'highpass') return (e.wp + e.ws) / 2;
    if (type === 'bandpass') return [(e.ws1 + e.wp1) / 2, (e.wp2 + e.ws2) / 2];
    return [(e.wp1 + e.ws1) / 2, (e.ws2 + e.wp2) / 2];
  }
  /** 最窄过渡带 Δω */
  function transitionOf(type, e) {
    if (type === 'lowpass') return e.ws - e.wp;
    if (type === 'highpass') return e.wp - e.ws;
    if (type === 'bandpass') return Math.min(e.wp1 - e.ws1, e.ws2 - e.wp2);
    return Math.min(e.ws1 - e.wp1, e.wp2 - e.ws2);
  }

  /** 实测指标：阻带最小衰减、通带最大衰减/波动 */
  function measure(h, type, e) {
    const bands = bandsOf(type, e);
    let smax = 0, sAt = 0;
    bands.stop.forEach(([a, b]) => { const r = maxMag(h, a, b); if (r.max > smax) { smax = r.max; sAt = r.at; } });
    let pmin = Infinity, pmax = 0;
    bands.pass.forEach(([a, b]) => { const r = minMag(h, a, b); if (r.min < pmin) pmin = r.min; const q = maxMag(h, a, b); if (q.max > pmax) pmax = q.max; });
    return { stopAtt: -20 * Math.log10(smax), stopAt: sAt, smax, pmin, pmax,
      passLoss: -20 * Math.log10(pmin), passRipple: 20 * Math.log10(pmax / pmin) };
  }

  /**
   * 按课件窗函数表选窗并估算长度：
   *   ① 由 A_s 选“表中阻带最小衰减 ≥ A_s 且过渡带最窄”的窗；② N ≥ kπ/Δω 向上取整；
   *   ③ 高通、带阻必须用奇数 N（I 型），偶数时加 1。
   * 凯塞窗用 β、N 经验公式。
   */
  function tableEstimate(type, e, As, forceWin) {
    const dw = transitionOf(type, e);
    const order = ['rect', 'hann', 'hamming', 'blackman'];
    let win = forceWin;
    if (!win) win = order.find(k => W.WINDOWS[k].As >= As) || 'blackman';
    let N, raw, beta = null;
    if (win === 'kaiser') {
      beta = W.kaiserBeta(As);
      raw = W.kaiserLength(As, dw);
    } else {
      raw = W.WINDOWS[win].trans * Math.PI / dw;
    }
    N = Math.ceil(raw - 1e-9);
    const needOdd = type === 'highpass' || type === 'bandstop';
    const parityFixed = needOdd && N % 2 === 0;
    if (parityFixed) N += 1;
    return { win, N, raw, dw, beta, parityFixed, needOdd };
  }

  /**
   * 严格达标的最短长度：从 Nstart 起逐个长度设计并实测，返回第一个满足 A_s 的 N。
   * 高通、带阻只试奇数长度。
   *
   * v1.0.1 修改（对应独立验收 S05、S06）：
   *   ① 截止频率 wc 由调用方传入（与界面实际使用的截止频率、绘图、最终测量是同一个值）。
   *      v1.0.0 在这里固定取过渡带中点，手动改截止频率后搜索结果不变（0.45π 仍显示 35，实际要 67）。
   *   ② 不再按“表值 + 6 dB”预先判定某个窗“达不到”而跳过搜索；一律在 [Nstart, Nmax] 内逐个搜索。
   *      找不到时返回 N=null，并给出搜索范围，界面写“在 N≤Nmax 内未找到”，而不是“无法达到”。
   *   ③ 为了让完整搜索在界面上足够快，每个长度先做一次“必要条件筛查”：
   *      用 FFT 在阻带内的密集格点上取 |H| 的最大值。格点只是阻带内的一部分频率，
   *      所以格点最大值 ≤ 阻带真实最大值，格点衰减 ≥ 真实衰减。
   *      若格点衰减已经 < A_s，则真实衰减更小，该长度**一定不达标**，可以直接跳过（不会漏掉解）；
   *      只有通过筛查的长度才用 measure()（2001 点网格 + 黄金分割细化）精确测量并作最终判定。
   * @param {string} type 低通/高通/带通/带阻
   * @param {string} winType 窗函数
   * @param {object} e 边缘频率（弧度）
   * @param {number} As 要求的阻带最小衰减（dB）
   * @param {number|null} beta 凯塞窗 β
   * @param {number} [Nstart=3] 起始长度
   * @param {number} [Nmax=400] 搜索上限
   * @param {number|number[]} [wc] 实际截止频率（弧度；带通/带阻为两个值）；省略时取过渡带中点
   * @returns {{N:number|null, As?:number, tried:Array<{N, As, exact:boolean}>, Nstart:number, Nmax:number, wc}}
   *   tried 中 exact=false 的项是筛查得到的“衰减上界”（真实值只会更小），exact=true 为精确测量值。
   */
  function minimalLength(type, winType, e, As, beta, Nstart, Nmax, wc) {
    const cut = wc == null ? cutoffOf(type, e) : wc;
    const needOdd = type === 'highpass' || type === 'bandstop';
    const n0 = Math.max(3, Nstart || 3), n1 = Nmax || 400;
    const thr = Math.pow(10, -As / 20);          // 阻带 |H| 允许的最大值
    const bands = bandsOf(type, e).stop;
    const FFTN = 4096;                            // 筛查用格点数（覆盖 [0, 2π)，阻带内格点间隔 2π/4096；格点疏密只影响速度，不影响结论）
    const tried = [];
    for (let N = n0; N <= n1; N++) {
      if (needOdd && N % 2 === 0) continue;
      const d = design(type, winType, N, cut, beta);
      // 必要条件筛查（见函数说明 ③）
      const coarse = coarseStopMax(d.h, bands, FFTN);
      if (coarse > thr) { tried.push({ N, As: -20 * Math.log10(coarse), exact: false }); continue; }
      const m = measure(d.h, type, e);
      tried.push({ N, As: m.stopAtt, exact: true });
      if (m.stopAtt >= As) return finish({ N, As: m.stopAtt });
    }
    return finish({ N: null });

    // 把结果附近（最后 8 个）被筛掉的长度补测精确值，供推导步骤列表显示
    function finish(r) {
      const tail = tried.slice(-8);
      tail.forEach(t => { if (!t.exact) { const m = measure(design(type, winType, t.N, cut, beta).h, type, e); t.As = m.stopAtt; t.exact = true; } });
      return Object.assign(r, { tried, Nstart: n0, Nmax: n1, wc: cut });
    }
  }
  /** 阻带内 FFT 格点上的 |H| 最大值（不大于阻带真实最大值） */
  function coarseStopMax(h, stopBands, Nfft) {
    const mag = DSP.fft.magSpectrum(h, Nfft);
    let mx = 0;
    stopBands.forEach(([a, b]) => {
      const k0 = Math.ceil(a / (2 * Math.PI) * Nfft - 1e-9), k1 = Math.floor(b / (2 * Math.PI) * Nfft + 1e-9);
      for (let k = Math.max(0, k0); k <= Math.min(Nfft / 2, k1); k++) if (mag[k] > mx) mx = mag[k];
    });
    return mx;
  }

  /** 实测过渡带宽：低通从 |H| 降到通带边容限（默认 −1 dB 视作通带边）到阻带起点（达到 A_s）。用于说明表值是经验值 */
  function measuredTransition(h, As, passDb) {
    const pd = passDb == null ? 1 : passDb;
    const n = 8001;
    let wPass = null, wStop = null;
    for (let i = 0; i < n; i++) {
      const w = Math.PI * i / (n - 1);
      const db = 20 * Math.log10(Math.max(magAt(h, w), 1e-15));
      if (wPass === null && db < -pd) wPass = w;
      if (db > -As) wStop = null; else if (wStop === null && wPass !== null) wStop = w;
    }
    return { wPass, wStop, width: wPass !== null && wStop !== null ? wStop - wPass : null };
  }

  DSP.fir = { idealImpulse, design, linearPhaseType, TYPE_INFO, amplitude, magAt, maxMag, minMag, bandsOf, cutoffOf,
    transitionOf, measure, tableEstimate, minimalLength, measuredTransition };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
