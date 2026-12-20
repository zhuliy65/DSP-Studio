/**
 * DSP Studio · 核心算法库 · 线性卷积、循环卷积、重叠相加、重叠保留（模块二、模块六）
 * ------------------------------------------------------------
 * 线性卷积：y(n) = Σ_m x(m) h(n-m)，长度 L1+L2-1，起点 = 两序列起点之和。
 * 循环卷积：y_c(n) = Σ_{m=0}^{N-1} x(m) h((n-m))_N R_N(n)，要求两序列长度都 ≤ N。
 *   三种求法相互验证：① 定义式；② 线性卷积按 N 折叠 y_c(n)=Σ_r y(n+rN)R_N(n)；③ IDFT[X(k)H(k)]。
 *   N ≥ L1+L2-1 时 y_c = y（无时域混叠）。
 * 重叠相加：段长 L，循环卷积点数 N ≥ L+M-1，相邻段输出重叠 M-1 点相加。
 * 重叠保留：每段 N 点、相邻段输入重叠 M-1 点，第一段前补 M-1 个零，
 *   每段循环卷积丢弃前 M-1 点（被循环混叠污染），保留后 N-M+1 点依次拼接。
 * 所有函数都返回详细中间量，界面据此做动画和分步说明。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  // ---------------- 实数线性卷积 ----------------
  /** 直接线性卷积（实数），返回 {n0, y} */
  function linconv(x, h, nx0, nh0) {
    const L1 = x.length, L2 = h.length;
    if (L1 === 0 || L2 === 0) return { n0: (nx0 || 0) + (nh0 || 0), y: [] };
    const y = new Array(L1 + L2 - 1).fill(0);
    for (let i = 0; i < L1; i++) for (let k = 0; k < L2; k++) y[i + k] += x[i] * h[k];
    return { n0: (nx0 || 0) + (nh0 || 0), y };
  }
  /** 复数线性卷积 */
  function linconvC(x, h) {
    const xs = x.map(C.from), hs = h.map(C.from);
    if (!xs.length || !hs.length) return [];
    const y = [];
    for (let n = 0; n < xs.length + hs.length - 1; n++) y.push(C.c(0, 0));
    for (let i = 0; i < xs.length; i++) for (let k = 0; k < hs.length; k++) y[i + k] = C.add(y[i + k], C.mul(xs[i], hs[k]));
    return y;
  }

  /**
   * 线性卷积的逐步过程（“翻转—平移—相乘—求和”）。
   * 对每个输出下标 n，列出所有非零重叠项 m：x(m)、h(n-m)、乘积，以及求和结果。
   * @returns {{n0, y, steps:[{n, terms:[{m, xm, hnm, prod}], sum}], mRange:[m1,m2]}}
   */
  function linconvSteps(x, h, nx0, nh0) {
    const r = linconv(x, h, nx0, nh0);
    const steps = [];
    const xEnd = nx0 + x.length - 1, hEnd = nh0 + h.length - 1;
    for (let i = 0; i < r.y.length; i++) {
      const n = r.n0 + i;
      const terms = [];
      // h(n-m) 非零要求 nh0 ≤ n-m ≤ hEnd，即 n-hEnd ≤ m ≤ n-nh0
      const m1 = Math.max(nx0, n - hEnd), m2 = Math.min(xEnd, n - nh0);
      let sum = 0;
      for (let m = m1; m <= m2; m++) {
        const xm = x[m - nx0], hnm = h[n - m - nh0];
        terms.push({ m, xm, hnm, prod: xm * hnm });
        sum += xm * hnm;
      }
      steps.push({ n, terms, sum, m1, m2 });
    }
    return { n0: r.n0, y: r.y, steps };
  }

  // ---------------- 循环卷积 ----------------
  function mod(a, N) { return ((a % N) + N) % N; }
  function padTo(arr, N, zero) { const a = arr.slice(0, N); while (a.length < N) a.push(zero); return a; }

  /**
   * 循环卷积·方法①定义式（复数通用），返回 {y, rows}
   * rows[n] = [{m, xm, idx:(n-m) mod N, hidx, prod}]，用于展示“模 N 运算”的数值来源。
   */
  function circconvDef(x, h, N) {
    if (x.length > N || h.length > N) throw new Error('循环卷积要求两序列长度都 ≤ N（当前 N=' + N + '）');
    const xs = padTo(x.map(C.from), N, C.c(0, 0)), hs = padTo(h.map(C.from), N, C.c(0, 0));
    const y = [], rows = [];
    for (let n = 0; n < N; n++) {
      let s = C.c(0, 0);
      const row = [];
      for (let m = 0; m < N; m++) {
        const idx = mod(n - m, N);
        const prod = C.mul(xs[m], hs[idx]);
        s = C.add(s, prod);
        row.push({ m, xm: xs[m], idx, raw: n - m, hidx: hs[idx], prod });
      }
      y.push(s); rows.push(row);
    }
    return { y, rows };
  }

  /**
   * 循环卷积·方法②线性卷积折叠：先求线性卷积 y(n)（长度 L1+L2-1），
   * 再把 y 切成长 N 的段 y(n+rN)，各段对齐相加，取主值区间。
   * @returns {{ylin, segments:[[...]], y, aliased:boolean, aliasPositions:[n...]}}
   */
  function circconvFold(x, h, N) {
    if (x.length > N || h.length > N) throw new Error('循环卷积要求两序列长度都 ≤ N（当前 N=' + N + '）');
    const ylin = linconvC(x, h);
    const segments = [];
    for (let r = 0; r * N < ylin.length; r++) segments.push(padTo(ylin.slice(r * N, (r + 1) * N), N, C.c(0, 0)));
    const y = [];
    const aliasPositions = [];
    for (let n = 0; n < N; n++) {
      let s = C.c(0, 0), cnt = 0;
      segments.forEach((seg, r) => { if (r * N + n < ylin.length) { s = C.add(s, seg[n]); cnt++; } });
      if (cnt > 1) aliasPositions.push(n);
      y.push(s);
    }
    return { ylin, segments, y, aliased: ylin.length > N, aliasPositions };
  }

  /** 循环卷积·方法③：X(k)H(k) 后做 IDFT（用定义式 DFT，便于和 FFT 结果独立对照） */
  function circconvDFT(x, h, N) {
    const X = DSP.dft.dft(x, N), H = DSP.dft.dft(h, N);
    const Y = X.map((v, k) => C.mul(v, H[k]));
    const y = DSP.dft.idft(Y, N);
    return { X, H, Y, y };
  }

  // ---------------- 重叠相加法 ----------------
  /**
   * 重叠相加（Overlap-Add）。
   * @param {number[]} x 长输入（实数，从 n=0 开始）
   * @param {number[]} h 冲激响应，长度 M
   * @param {number} L 分段长度
   * @param {number} N 每段循环卷积（FFT）点数，正确条件 N ≥ L+M-1
   * @returns {{y, yDirect, blocks, valid, M, L, N, outLen, numBlocks, maxErr}}
   *   blocks[k] = {k, start, seg(L 点，最后一段补零), padded(N 点), circ(N 点循环卷积结果), outStart, overlapWithNext}
   */
  function overlapAdd(x, h, L, N) {
    const M = h.length, Lx = x.length;
    if (!(L >= 1) || !(N >= 1)) throw new Error('分段长度 L 与点数 N 必须为正整数');
    if (N < L || N < M) throw new Error('点数 N 不能小于段长 L 或冲激响应长度 M');
    const outLen = Lx + M - 1;
    const numBlocks = Math.ceil(Lx / L);
    const y = new Array(Math.max(outLen, numBlocks * L + N)).fill(0);
    const blocks = [];
    for (let k = 0; k < numBlocks; k++) {
      const start = k * L;
      const seg = padTo(x.slice(start, start + L), L, 0);
      const realLen = Math.min(L, Lx - start);
      const padded = padTo(seg, N, 0);
      const circ = circconvDef(padded, h, N).y.map(z => z.re);
      for (let i = 0; i < N; i++) y[start + i] += circ[i];
      blocks.push({ k, start, seg, realLen, padded, circ, outStart: start, outEnd: start + N - 1,
        usefulLen: L + M - 1, overlap: Math.max(0, N - L) });
    }
    const yDirect = linconv(x, h, 0, 0).y;
    const yOut = y.slice(0, outLen);
    let maxErr = 0;
    for (let i = 0; i < outLen; i++) maxErr = Math.max(maxErr, Math.abs(yOut[i] - yDirect[i]));
    return { y: yOut, yRaw: y, yDirect, blocks, valid: N >= L + M - 1, M, L, N, outLen, numBlocks, maxErr };
  }

  // ---------------- 重叠保留法 ----------------
  /**
   * 重叠保留（Overlap-Save）。
   * @param {number[]} x 长输入（从 n=0 开始）
   * @param {number[]} h 冲激响应，长度 M
   * @param {number} N 每段长度 = 循环卷积点数，要求 N > M-1（即 N ≥ M）
   * @returns {{y, yDirect, blocks, M, N, S, outLen, numBlocks, prepend, maxErr}}
   *   S = N-M+1 为每段有效输出点数；xp 为前补 M-1 个零、尾部补零后的输入流；
   *   blocks[k] = {k, inStart(在 xp 中的起点), input(N 点), circ, discarded(前 M-1 点), kept(后 S 点), outStart}
   */
  function overlapSave(x, h, N) {
    const M = h.length, Lx = x.length;
    if (!(N >= M) || N < 2) throw new Error('重叠保留要求 N ≥ M（每段至少保留 1 个有效点），当前 N=' + N + '，M=' + M);
    const S = N - M + 1;
    const outLen = Lx + M - 1;
    const numBlocks = Math.ceil(outLen / S);
    const prepend = M - 1;
    const totalIn = (numBlocks - 1) * S + N;
    const xp = new Array(totalIn).fill(0);
    for (let i = 0; i < Lx; i++) xp[prepend + i] = x[i];
    const y = [];
    const blocks = [];
    for (let k = 0; k < numBlocks; k++) {
      const inStart = k * S;
      const input = xp.slice(inStart, inStart + N);
      const circ = circconvDef(input, h, N).y.map(z => z.re);
      const discarded = circ.slice(0, M - 1);
      const kept = circ.slice(M - 1);
      kept.forEach(v => y.push(v));
      blocks.push({ k, inStart, input, circ, discarded, kept, outStart: k * S,
        // 该段输入在原始 x 中对应的下标范围（可能含前补零/尾补零）
        xFrom: inStart - prepend, xTo: inStart - prepend + N - 1 });
    }
    const yOut = y.slice(0, outLen);
    const yDirect = linconv(x, h, 0, 0).y;
    let maxErr = 0;
    for (let i = 0; i < outLen; i++) maxErr = Math.max(maxErr, Math.abs(yOut[i] - yDirect[i]));
    return { y: yOut, yRaw: y, yDirect, blocks, xp, M, N, S, outLen, numBlocks, prepend, maxErr };
  }

  DSP.conv = { linconv, linconvC, linconvSteps, circconvDef, circconvFold, circconvDFT, overlapAdd, overlapSave, mod };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
