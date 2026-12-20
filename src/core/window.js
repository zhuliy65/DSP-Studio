/**
 * DSP Studio · 核心算法库 · 窗函数与频谱分析工具（模块四、模块九共用）
 * ------------------------------------------------------------
 * 窗函数定义（知识库 FIR 笔记 §窗函数：分母一律 N-1，0 ≤ n ≤ N-1）：
 *   矩形   w(n) = 1
 *   汉宁   w(n) = 0.5 − 0.5 cos(2πn/(N−1))
 *   汉明   w(n) = 0.54 − 0.46 cos(2πn/(N−1))
 *   布莱克曼 w(n) = 0.42 − 0.5 cos(2πn/(N−1)) + 0.08 cos(4πn/(N−1))
 *   凯塞   w(n) = I0(β·sqrt(1 − (1 − 2n/(N−1))²)) / I0(β)
 * 注意：频谱分析（模块四）中常用“周期型”窗（分母 N），本软件为与课件一致统一用分母 N−1，
 * 界面中会标注这一点。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  const WINDOWS = {
    rect: { name: '矩形窗', short: '矩形', mainlobe: 4, sidelobe: -13, As: 21, trans: 1.8 },
    hann: { name: '汉宁窗', short: '汉宁', mainlobe: 8, sidelobe: -31, As: 44, trans: 6.2 },
    hamming: { name: '汉明窗', short: '汉明', mainlobe: 8, sidelobe: -41, As: 53, trans: 6.6 },
    blackman: { name: '布莱克曼窗', short: '布莱克曼', mainlobe: 12, sidelobe: -57, As: 74, trans: 11 },
    kaiser: { name: '凯塞窗', short: '凯塞', mainlobe: 10, sidelobe: -57, As: 80, trans: 10, note: 'β=7.865 时的表值' }
  };
  // 说明：mainlobe/trans 为 kπ/N 中的系数 k；sidelobe 为旁瓣峰值(dB)；As 为加窗设计后阻带最小衰减(dB)。
  // 数据来源：知识库 FIR 笔记引用的课件 5.3 p40/p52 窗函数表（经验值，近似）。

  /** 零阶第一类修正贝塞尔函数 I0(x)，级数 Σ [(x/2)^k / k!]^2，收敛到相对误差 1e-17 */
  function besselI0(x) {
    let sum = 1, term = 1;
    const q = (x / 2) * (x / 2);
    for (let k = 1; k < 500; k++) {
      term *= q / (k * k);
      sum += term;
      if (term < 1e-17 * sum) break;
    }
    return sum;
  }

  /** 生成长度 N 的窗；type ∈ rect/hann/hamming/blackman/kaiser */
  function window(type, N, beta) {
    if (!(N >= 1)) throw new Error('窗长度 N 必须 ≥ 1');
    const w = new Array(N);
    if (N === 1) { w[0] = 1; return w; }
    const D = N - 1;
    for (let n = 0; n < N; n++) {
      switch (type) {
        case 'rect': w[n] = 1; break;
        case 'hann': w[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / D); break;
        case 'hamming': w[n] = 0.54 - 0.46 * Math.cos(2 * Math.PI * n / D); break;
        case 'blackman': w[n] = 0.42 - 0.5 * Math.cos(2 * Math.PI * n / D) + 0.08 * Math.cos(4 * Math.PI * n / D); break;
        case 'kaiser': {
          const b = beta == null ? 7.865 : beta;
          const r = 1 - 2 * n / D;
          w[n] = besselI0(b * Math.sqrt(Math.max(0, 1 - r * r))) / besselI0(b);
          break;
        }
        default: throw new Error('未知窗函数 ' + type);
      }
    }
    // 消除 cos 舍入造成的 -1e-17 之类负零
    for (let n = 0; n < N; n++) if (Math.abs(w[n]) < 1e-15) w[n] = 0;
    return w;
  }

  /** 凯塞窗 β 经验公式（课件 5.3 p45 / 通用） */
  function kaiserBeta(As) {
    if (As > 50) return 0.1102 * (As - 8.7);
    if (As >= 21) return 0.5842 * Math.pow(As - 21, 0.4) + 0.07886 * (As - 21);
    return 0;
  }
  /** 凯塞窗长度经验公式 N = (As − 7.95)/(2.285Δω) + 1（近似，结果向上取整） */
  function kaiserLength(As, dw) { return (As - 7.95) / (2.285 * dw) + 1; }

  /** 实系数序列在 [0,π] 上的 DTFT 幅度（均匀网格 npts 点） */
  function magResponse(h, npts, wmax) {
    const W = wmax == null ? Math.PI : wmax;
    const om = [], mag = [];
    for (let i = 0; i < npts; i++) {
      const w = W * i / (npts - 1);
      let re = 0, im = 0;
      for (let n = 0; n < h.length; n++) { re += h[n] * Math.cos(w * n); im -= h[n] * Math.sin(w * n); }
      om.push(w); mag.push(Math.hypot(re, im));
    }
    return { om, mag };
  }

  /**
   * 窗谱分析：归一化幅度谱（dB），主瓣第一零点（谷点）位置，最高旁瓣电平。
   * 判定第一谷点：从 ω=0 起第一个局部极小值。
   */
  function windowSpectrum(w, npts) {
    const n = npts || 4096;
    const r = magResponse(w, n);
    const peak = r.mag[0] || 1;
    const db = r.mag.map(m => 20 * Math.log10(Math.max(m / peak, 1e-12)));
    let i = 1;
    while (i < n - 1 && !(db[i] <= db[i - 1] && db[i] <= db[i + 1])) i++;
    let side = -Infinity;
    for (let k = i; k < n; k++) side = Math.max(side, db[k]);
    return { om: r.om, db, firstNull: r.om[i], mainlobeWidth: 2 * r.om[i], peakSidelobe: side };
  }

  // ---------------- 窗谱的精确量（v1.0.1，对应独立验收 S03、S04 与整改要求第六节） ----------------
  /** 窗序列的 DTFT 幅度 |W(e^{jω})| = |Σ w(n)e^{−jωn}|（直接求和，供精确定位用） */
  function dtftMag(w, om) {
    let re = 0, im = 0;
    for (let n = 0; n < w.length; n++) { re += w[n] * Math.cos(om * n); im -= w[n] * Math.sin(om * n); }
    return Math.hypot(re, im);
  }
  /** 黄金分割求 [a,b] 上单峰函数 f 的极小点 */
  function goldenMin(f, a, b, iters) {
    const g = (Math.sqrt(5) - 1) / 2;
    let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
    for (let k = 0; k < (iters || 80); k++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
    }
    return (a + b) / 2;
  }

  /**
   * 按当前窗型与长度 L **数值计算**窗谱的各项指标（不套用固定表值）：
   *   · firstNull：从 ω=0 起 |W| 的第一个谷点（矩形窗恰为 2π/L；对称窗分母 L−1，零点位置与 kπ/L 的表值略有差别；
   *     凯塞窗的谷点不一定是严格的 0，统称“第一零点（谷点）”）；
   *   · 主瓣全宽 = 2·firstNull（零点到零点），主瓣半宽 = firstNull（中心到第一零点）；
   *   · bw3：−3 dB 全宽（|W|/W(0) = 1/√2 两点之间），与零点宽度是不同的量；
   *   · sidelobeDb：第一零点之后 |W|/W(0) 的最大值（dB）；
   *   · sumW = Σw(n)（相干增益 × L）：单根正弦在谱线上时的幅度与它成正比。
   * 所有角频率单位为 rad/sample；换成 Hz 乘 fs/(2π)，换成 N 点 DFT 的谱线数乘 N/(2π)。
   */
  function windowMetrics(type, L, beta, opts) {
    const nullOnly = !!(opts && opts.nullOnly);   // 只要第一零点时跳过 −3 dB 与旁瓣计算（用于按 L 搜索）
    const w = window(type, L, beta);
    const sumW = w.reduce((a, b) => a + b, 0);
    if (L < 2) return { L, sumW, cg: sumW / Math.max(L, 1), firstNull: Math.PI, fullWidth: 2 * Math.PI, halfWidth: Math.PI, bw3: 2 * Math.PI, sidelobeDb: -Infinity };
    const W0 = Math.abs(sumW) || 1;
    const f = (om) => dtftMag(w, om);
    // ① 第一谷点：步长 π/(16L) 向右扫描到第一个局部极小，再黄金分割细化
    const step = Math.PI / (16 * L);
    let prev = f(0), cur = f(step), om = step, nul = Math.PI;
    while (om + step <= Math.PI) {
      const nxt = f(om + step);
      if (cur <= prev && cur <= nxt) { nul = goldenMin(f, om - step, om + step); break; }
      prev = cur; cur = nxt; om += step;
    }
    if (nullOnly) return { L, sumW, cg: sumW / L, firstNull: nul, halfWidth: nul, fullWidth: 2 * nul };
    // ② −3 dB 半宽：在 [0, firstNull] 上二分 |W|/W0 = 1/√2
    let lo = 0, hi = nul;
    for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (f(mid) / W0 > Math.SQRT1_2) lo = mid; else hi = mid; }
    const half3 = (lo + hi) / 2;
    // ③ 最大旁瓣：第一谷点之后，用补零 FFT 找最大值所在格点，再在相邻格点之间细化
    let Nd = 1024; while (Nd < 16 * L && Nd < (1 << 17)) Nd *= 2;
    const Wm = DSP.fft.magSpectrum(w, Nd);
    let kBest = -1, vBest = 0;
    for (let k = Math.ceil(nul / (2 * Math.PI) * Nd); k <= Nd / 2; k++) if (Wm[k] > vBest) { vBest = Wm[k]; kBest = k; }
    let side = -Infinity;
    if (kBest >= 0) {
      const a = Math.max(nul, (kBest - 1) * 2 * Math.PI / Nd), b = Math.min(Math.PI, (kBest + 1) * 2 * Math.PI / Nd);
      const pk = goldenMin(x => -f(x), a, b);
      side = 20 * Math.log10(Math.max(f(pk), vBest) / W0);
    }
    return { L, sumW, cg: sumW / L, firstNull: nul, halfWidth: nul, fullWidth: 2 * nul, bw3: 2 * half3, sidelobeDb: side };
  }

  /**
   * 两个频率相差 df（Hz）时，按“df ≥ 主瓣半宽（中心到第一零点）”所需的最短截断长度 L。
   * 主瓣半宽随 L 增大单调减小，用二分搜索（每次都数值计算第一零点，不套用 kπ/L 表值）。
   * 矩形窗结果为 ⌈fs/df⌉。
   */
  function minLengthToResolve(type, df, fs, beta) {
    if (!(df > 0) || !(fs > 0) || df < fs / (1 << 18)) return null;   // 频率相同或相差过小：不讨论（避免无意义的长搜索）
    const ok = (L) => windowMetrics(type, L, beta, { nullOnly: true }).halfWidth * fs / (2 * Math.PI) <= df * (1 + 1e-12);
    let hi = 2;
    while (!ok(hi) && hi < (1 << 20)) hi *= 2;
    if (!ok(hi)) return null;
    let lo = Math.max(2, hi >> 1);
    if (ok(lo)) return lo;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid; }
    return hi;
  }

  /**
   * 单根余弦 x(n)=A·cos(ω0·n+φ)（ω0=2πf0/fs）加窗、补零到 N 点后，在谱线上的**理论幅度**与适用条件。
   * 由 cos 的两个复指数分量 (A/2)e^{±j(ω0n+φ)} 推出（不是对 DFT 结果做“事后吻合”）：
   *   X(k) = (A/2)·[ e^{jφ}·W(ωk−ω0) + e^{−jφ}·W(ωk+ω0) ]，W 为窗的 DTFT，ωk = 2πk/N。
   * 分情况：
   *   · 直流 f0≡0（mod fs）：x(n)=A·cosφ 为常数，正负频率两个分量重合于 k=0，|X(0)| = |A·cosφ|·Σw；
   *   · 奈奎斯特 f0≡fs/2：x(n)=A·cosφ·(−1)ⁿ，两个分量重合于 ω=π；只有 N 为偶数时存在谱线 k=N/2，|X(N/2)| = |A·cosφ|·Σw；
   *     N 为奇数时没有落在 π 上的谱线，属于非相干；
   *   · 普通频点且 k0=f0N/fs 为整数（相干）：|X(k0)| = (A/2)·|Σw + e^{−j2φ}·W(2ω0)|，
   *     另一分量的贡献 W(2ω0) 只有在“矩形窗 + 窗内整周期”时才恰为 0，此时 |X(k0)| = A·L/2；
   *     其他窗或非整周期时 |X(k0)| ≈ (A/2)·Σw（误差即另一分量的旁瓣贡献，函数给出精确值）；
   *   · 非相干（k0 不是整数）：真实频率落在两根谱线之间，没有“理论峰值”，最大谱线小于 (A/2)·Σw（栅栏效应）。
   * @returns {{kind:'dc'|'nyquist'|'coherent'|'noncoherent', k:number|null, value:number|null, approx:number,
   *           exactSimple:boolean, sumW:number}}
   *   value 为该谱线的精确理论幅度（非相干时为 null）；approx = (A/2)·Σw 为普通频点的相干近似；
   *   exactSimple 表示课本式（A·L/2 或 |A cosφ|·Σw）是否恰好成立。
   */
  function toneTheory(A, phi, f0, fs, L, N, type, beta) {
    const w = window(type || 'rect', L, beta);
    const sumW = w.reduce((a, b) => a + b, 0);
    const approx = Math.abs(A) / 2 * sumW;
    const fr = ((f0 % fs) + fs) % fs;                       // 折叠到 [0, fs)
    const tol = 1e-9 * fs;
    const k0 = fr * N / fs;
    const isInt = (v) => Math.abs(v - Math.round(v)) < 1e-9;
    if (fr < tol || fs - fr < tol) return { kind: 'dc', k: 0, value: Math.abs(A * Math.cos(phi)) * Math.abs(sumW), approx, exactSimple: true, sumW };
    if (Math.abs(fr - fs / 2) < tol) {
      if (N % 2 === 0) return { kind: 'nyquist', k: N / 2, value: Math.abs(A * Math.cos(phi)) * Math.abs(sumW), approx, exactSimple: true, sumW };
      return { kind: 'noncoherent', k: null, value: null, approx, exactSimple: false, sumW, note: 'N 为奇数，没有落在 fs/2 上的谱线' };
    }
    if (!isInt(k0)) return { kind: 'noncoherent', k: null, value: null, approx, exactSimple: false, sumW };
    const w0 = 2 * Math.PI * fr / fs;
    // 另一分量：e^{−jφ}·W(ωk+ω0)，ωk = ω0 ⇒ W(2ω0) = Σ w(n) e^{−j2ω0 n}
    let re = 0, im = 0;
    for (let n = 0; n < L; n++) { re += w[n] * Math.cos(2 * w0 * n); im -= w[n] * Math.sin(2 * w0 * n); }
    // X(k0)·2/A = e^{jφ}Σw + e^{−jφ}(re + j·im)
    const c = Math.cos(phi), s0 = Math.sin(phi);
    const xr = c * sumW + (c * re + s0 * im), xi = s0 * sumW + (c * im - s0 * re);
    const value = Math.abs(A) / 2 * Math.hypot(xr, xi);
    const exactSimple = Math.hypot(re, im) < 1e-9 * Math.max(1, Math.abs(sumW));
    return { kind: 'coherent', k: Math.round(k0), value, approx, exactSimple, sumW, crossMag: Math.hypot(re, im) };
  }

  // ---------------- 采样与频谱泄漏（模块四） ----------------
  /**
   * 采样多个正弦分量之和：x(n) = Σ A_i cos(2π f_i n / fs + φ_i)，n = 0…L-1，再乘窗。
   * @param {Array<{A,f,phi}>} tones
   */
  function sampleTones(tones, fs, L, winType, beta) {
    const w = window(winType || 'rect', L, beta);
    const raw = [], x = [];
    for (let n = 0; n < L; n++) {
      let v = 0;
      tones.forEach(t => { v += t.A * Math.cos(2 * Math.PI * t.f * n / fs + (t.phi || 0)); });
      raw.push(v); x.push(v * w[n]);
    }
    return { raw, x, w };
  }

  /** 实序列补零到 N 点后的 DFT 幅度（定义式按需替换为 FFT：N 为 2 的幂时用 FFT 加速） */
  function dftMag(x, N) {
    let X;
    const isPow2 = N >= 2 && (N & (N - 1)) === 0;
    if (isPow2 && x.length <= N) {
      // 2 的幂：用轻量原位 FFT（与定义式 DFT 一致，误差 ~1e-13）
      const re = new Float64Array(N), im = new Float64Array(N);
      x.forEach((v, i) => { const z = DSP.C.from(v); re[i] = z.re; im[i] = z.im; });
      DSP.fft.fftInPlace(re, im);
      X = Array.from(re, (r, k) => DSP.C.c(r, im[k]));
    } else X = DSP.dft.dft(x, N);
    return X;
  }

  /**
   * 频谱泄漏分析的关键量：
   *   F = fs/N（DFT 谱线间隔，含补零）；Tp = L/fs（真实观察时长）；
   *   物理分辨率典型尺度 ≈ fs/L（矩形窗，近似）；理论频点 k0 = f0·N/fs；最近频点 round(k0)。
   */
  function leakageInfo(f0, fs, L, N) {
    const F = fs / N, Tp = L / fs, k0 = f0 * N / fs;
    const kNear = Math.round(k0);
    const cyclesInWindow = f0 * L / fs;   // 观察窗内包含的信号周期数
    return { F, Tp, resolution: fs / L, k0, kNear, fNear: kNear * F, offset: k0 - kNear,
      cyclesInWindow, integerCycles: Math.abs(cyclesInWindow - Math.round(cyclesInWindow)) < 1e-9,
      onBin: Math.abs(k0 - kNear) < 1e-9, aliasFreq: aliasOf(f0, fs) };
  }
  /** 采样后的视在频率（折叠到 [0, fs/2]） */
  function aliasOf(f, fs) {
    let r = ((f % fs) + fs) % fs;
    if (r > fs / 2) r = fs - r;
    return r;
  }

  DSP.win = { WINDOWS, besselI0, window, kaiserBeta, kaiserLength, magResponse, windowSpectrum, windowMetrics, toneTheory, minLengthToResolve, dtftMag,
    sampleTones, dftMag, leakageInfo, aliasOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
