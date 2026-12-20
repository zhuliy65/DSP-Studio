/**
 * DSP Studio · 核心算法库 · DFT / IDFT（模块三）
 * ------------------------------------------------------------
 * 定义（教师课件记号，见知识库核心公式表 §3）：
 *   W_N = e^{-j2π/N}
 *   DFT ：X(k) = Σ_{n=0}^{N-1} x(n) W_N^{nk}，        k = 0…N-1      （正变换指数为负，无系数）
 *   IDFT：x(n) = (1/N) Σ_{k=0}^{N-1} X(k) W_N^{-nk}， n = 0…N-1      （逆变换指数为正，系数 1/N）
 * 长度 L < N 时末尾补零；L > N 时本实现按定义对全部 L 个样本求和，
 * 结果等于“时域按 N 周期折叠后”的 N 点 DFT（即 DTFT 在 ω=2πk/N 处的采样）。
 * 这里刻意使用 O(N^2) 的定义式而不是 FFT，便于逐项展示乘加过程；FFT 见 fft.js。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  /** 统一输入为复数数组 */
  function cx(arr) { return arr.map(C.from); }

  /** N 点 DFT（定义式） */
  function dft(x, N) {
    const xs = cx(x);
    const NN = N == null ? xs.length : N;
    const X = [];
    for (let k = 0; k < NN; k++) {
      let s = C.c(0, 0);
      for (let n = 0; n < xs.length; n++) s = C.add(s, C.mul(xs[n], C.W(NN, (n * k) % NN)));
      X.push(s);
    }
    return X;
  }

  /** N 点 IDFT（定义式，含 1/N） */
  function idft(X, N) {
    const Xs = cx(X);
    const NN = N == null ? Xs.length : N;
    const x = [];
    for (let n = 0; n < NN; n++) {
      let s = C.c(0, 0);
      for (let k = 0; k < Xs.length; k++) s = C.add(s, C.mul(Xs[k], C.W(NN, -(n * k) % NN)));
      x.push(C.scale(s, 1 / NN));
    }
    return x;
  }

  /**
   * 逐项展开 X(k) = Σ x(n) W_N^{nk}，返回每一项的明细，供“分步计算”显示：
   * {n, x, exp: nk mod N, rawExp: nk, w: W_N^{nk}, prod: x(n)W_N^{nk}, partial: 累加和}
   */
  function dftTerms(x, N, k) {
    const xs = cx(x);
    const terms = [];
    let s = C.c(0, 0);
    for (let n = 0; n < Math.max(xs.length, 0); n++) {
      const rawExp = n * k;
      const e = rawExp % N;
      const w = C.W(N, e);
      const prod = C.mul(xs[n], w);
      s = C.add(s, prod);
      terms.push({ n, x: xs[n], rawExp, exp: e, w, prod, partial: s });
    }
    return { k, terms, sum: s };
  }

  /** IDFT 第 n 个输出的逐项展开（指数为 -nk，最后乘 1/N） */
  function idftTerms(X, N, n) {
    const Xs = cx(X);
    const terms = [];
    let s = C.c(0, 0);
    for (let k = 0; k < Xs.length; k++) {
      const rawExp = -n * k;
      const e = ((rawExp % N) + N) % N;
      const w = C.W(N, e);
      const prod = C.mul(Xs[k], w);
      s = C.add(s, prod);
      terms.push({ k, X: Xs[k], rawExp, exp: e, w, prod, partial: s });
    }
    return { n, terms, sum: s, value: C.scale(s, 1 / N) };
  }

  /** DFT 矩阵：exps[k][n] = nk mod N，W[k][n] = W_N^{nk} */
  function dftMatrix(N) {
    const exps = [], W = [];
    for (let k = 0; k < N; k++) {
      const er = [], wr = [];
      for (let n = 0; n < N; n++) { er.push((n * k) % N); wr.push(C.W(N, n * k)); }
      exps.push(er); W.push(wr);
    }
    return { exps, W };
  }

  /**
   * 第 k 个频点对应的实际频率：
   *   f_k = k·fs/N（0…fs 区间）；按正负频率理解时，k > N/2 对应 (k-N)·fs/N。
   *   k = N/2（N 偶）是奈奎斯特点 fs/2，正负频率重合。
   */
  function binFrequency(k, N, fs) {
    const f = k * fs / N;
    let signed = f;
    if (2 * k > N) signed = (k - N) * fs / N;
    return { f, signed, omega: 2 * Math.PI * k / N, isDC: k === 0, isNyquist: N % 2 === 0 && 2 * k === N };
  }

  /** DTFT：X(e^{jω}) = Σ x(n) e^{-jωn}，n 从 n0 开始，在给定 ω 列表上求值 */
  function dtft(x, n0, omegas) {
    const xs = cx(x);
    return omegas.map(w => {
      let re = 0, im = 0;
      for (let i = 0; i < xs.length; i++) {
        const n = (n0 || 0) + i;
        const cs = Math.cos(w * n), sn = Math.sin(w * n);
        // x·e^{-jωn} = (a+jb)(cos - j sin)
        re += xs[i].re * cs + xs[i].im * sn;
        im += xs[i].im * cs - xs[i].re * sn;
      }
      return C.c(re, im);
    });
  }

  /**
   * 共轭对称检查：实序列应有 X(N-k) = X*(k)（X(N) 理解为 X(0)）。
   * 返回每个 k 的偏差，供界面标注。
   */
  function conjSymmetryCheck(X) {
    const N = X.length;
    return X.map((Xk, k) => {
      const partner = X[(N - k) % N];
      return { k, partner: (N - k) % N, err: C.abs(C.sub(Xk, C.conj(partner))) };
    });
  }

  /** 帕塞瓦尔定理检查：Σ|x|² 与 (1/N)Σ|X|² */
  function parseval(x, X) {
    const ex = cx(x).reduce((s, z) => s + C.abs2(z), 0);
    const eX = X.reduce((s, z) => s + C.abs2(z), 0) / X.length;
    return { timeEnergy: ex, freqEnergy: eX };
  }

  /**
   * 相位是否有定义（v1.0.1，对应独立验收 S12）。幅度为 0 的复数没有相位；数值计算中“应为 0”的谱线
   * 会残留 1e-16 量级的误差，其 atan2 结果（如 2.35619 rad）没有意义。统一用**相对**阈值判断：
   *   |X(k)| ≤ thr，thr = max(1e-12, 1e-9·max_k|X(k)|) ⇒ 相位无定义。
   * 图（不画该点）、表（显示“—”）、导出（相位列留空并另给 phase_defined 列）都用这一个函数。
   * @param {Array<{re,im}>} X
   * @returns {{thr:number, defined:boolean[], phase:(number|null)[]}}
   */
  function phaseInfo(X) {
    const mags = X.map(z => Math.hypot(z.re, z.im));
    const thr = Math.max(1e-12, 1e-9 * Math.max(0, ...mags));
    const defined = mags.map(m => m > thr);
    return { thr, defined, phase: X.map((z, k) => (defined[k] ? Math.atan2(z.im, z.re) : null)) };
  }

  DSP.dft = { phaseInfo, dft, idft, dftTerms, idftTerms, dftMatrix, binFrequency, dtft, conjSymmetryCheck, parseval };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
