/**
 * DSP Studio · 核心算法库 · 基 2 FFT（模块五：蝶形运算实验室）
 * ------------------------------------------------------------
 * 完全按课程流图实现，并记录每一级、每一个蝶形的全部中间量，供蝶形图动态生成与逐步播放。
 * 约定（知识库《FFT专题》§2.3、§3.2，级号 m 从 1 起）：
 *
 *  DIT（时域抽取，输入倒位序、输出自然序，原位运算）
 *    第 m 级：跨距 B = 2^{m-1}；旋转因子 W_N^p，p = J·2^{M-m}，J = 0…2^{m-1}-1
 *    蝶形：上 = a + W_N^p·b，下 = a − W_N^p·b                 （先乘 W，再加减）
 *
 *  DIF（频域抽取，输入自然序、输出倒位序，原位运算）
 *    第 m 级：跨距 B = N/2^m；旋转因子 W_N^p，p = J·2^{m-1}，J = 0…B-1
 *    蝶形：上 = a + b，下 = (a − b)·W_N^p                     （先加减，再乘 W）
 *
 *  IFFT 两种方法：
 *    ① 共轭法：x(n) = (1/N)·{FFT[X*(k)]}*
 *    ② 改流图：把全部 W_N^p 换成 W_N^{-p}，输出再乘 1/N
 *
 * 每级 N/2 个蝶形，共 M = log2 N 级，总蝶形数 (N/2)·log2 N。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  function log2int(N) {
    const M = Math.round(Math.log2(N));
    if (!(N >= 2) || (1 << M) !== N) throw new Error('FFT 点数必须是 2 的整数次幂（N≥2），当前 N=' + N);
    return M;
  }
  /** M 位二进制倒位：bitReverse(1, 3) = 4（001 → 100） */
  function bitReverse(n, M) {
    let r = 0;
    for (let i = 0; i < M; i++) { r = (r << 1) | (n & 1); n >>= 1; }
    return r;
  }
  /** 倒位序表：order[i] = 第 i 个位置应放入的输入下标 */
  function bitReversedOrder(N) {
    const M = log2int(N);
    const order = [];
    for (let i = 0; i < N; i++) order.push(bitReverse(i, M));
    return order;
  }
  function toBinary(n, M) { return n.toString(2).padStart(M, '0'); }

  /** 输入补零/截断到 N 点 */
  function prepare(x, N) {
    const xs = x.map(C.from);
    if (xs.length > N) throw new Error('输入长度 ' + xs.length + ' 大于 FFT 点数 ' + N + '，请增大 N');
    while (xs.length < N) xs.push(C.c(0, 0));
    return xs;
  }

  /**
   * DIT-FFT，记录完整过程。
   * @param {Array} x 输入序列（实数或复数）
   * @param {number} N 点数（2 的幂）
   * @param {object} [opt] {inverseTwiddle:true} 时使用 W_N^{-p}（IFFT 改流图法，不含 1/N）
   * @returns {{N, M, algo:'DIT', order, input, stages:[{m, span, twiddleExps, butterflies, values}], output}}
   *   stages[0] 不存在蝶形，values 为倒位序后的输入；stages[m].values 为第 m 级输出（按位置）。
   *   每个蝶形：{id, stage, top, bot, J, p, a, b, w, t, outTop, outBot}
   */
  function ditTrace(x, N, opt) {
    const inv = !!(opt && opt.inverseTwiddle);
    const M = log2int(N);
    const xs = prepare(x, N);
    const order = bitReversedOrder(N);
    let cur = order.map(i => xs[i]);
    const stages = [{ m: 0, span: 0, butterflies: [], values: cur.slice(), twiddleExps: [] }];
    let id = 0;
    for (let m = 1; m <= M; m++) {
      const B = 1 << (m - 1);            // 跨距
      const step = 1 << (M - m);         // p = J·2^{M-m}
      const next = cur.slice();
      const bfs = [];
      for (let g = 0; g < N; g += 2 * B) {
        for (let J = 0; J < B; J++) {
          const top = g + J, bot = top + B;
          const p = J * step;
          const w = C.W(N, inv ? -p : p);
          const a = cur[top], b = cur[bot];
          const t = C.mul(w, b);                // 先乘旋转因子
          const outTop = C.add(a, t), outBot = C.sub(a, t);
          next[top] = outTop; next[bot] = outBot;
          bfs.push({ id: id++, stage: m, top, bot, J, p: inv ? -p : p, a, b, w, t, outTop, outBot });
        }
      }
      const exps = [];
      for (let J = 0; J < B; J++) exps.push(inv ? -J * step : J * step);
      stages.push({ m, span: B, butterflies: bfs, values: next.slice(), twiddleExps: exps });
      cur = next;
    }
    return { N, M, algo: 'DIT', order, input: xs, stages, output: cur.slice(), outputOrder: 'natural' };
  }

  /**
   * DIF-FFT，记录完整过程。输入自然序，最后一级输出为倒位序；output 已整理为自然序，
   * outputBitReversed 保留流图末端（倒位序）的原始排列。
   */
  function difTrace(x, N, opt) {
    const inv = !!(opt && opt.inverseTwiddle);
    const M = log2int(N);
    const xs = prepare(x, N);
    const order = bitReversedOrder(N);
    let cur = xs.slice();
    const stages = [{ m: 0, span: 0, butterflies: [], values: cur.slice(), twiddleExps: [] }];
    let id = 0;
    for (let m = 1; m <= M; m++) {
      const B = N >> m;                  // 跨距 N/2^m
      const step = 1 << (m - 1);         // p = J·2^{m-1}
      const next = cur.slice();
      const bfs = [];
      for (let g = 0; g < N; g += 2 * B) {
        for (let J = 0; J < B; J++) {
          const top = g + J, bot = top + B;
          const p = J * step;
          const w = C.W(N, inv ? -p : p);
          const a = cur[top], b = cur[bot];
          const outTop = C.add(a, b);
          const diff = C.sub(a, b);
          const outBot = C.mul(diff, w);        // 先加减，后乘旋转因子
          next[top] = outTop; next[bot] = outBot;
          bfs.push({ id: id++, stage: m, top, bot, J, p: inv ? -p : p, a, b, w, t: diff, outTop, outBot });
        }
      }
      const exps = [];
      for (let J = 0; J < B; J++) exps.push(inv ? -J * step : J * step);
      stages.push({ m, span: B, butterflies: bfs, values: next.slice(), twiddleExps: exps });
      cur = next;
    }
    const natural = new Array(N);
    for (let i = 0; i < N; i++) natural[order[i]] = cur[i];
    return { N, M, algo: 'DIF', order, input: xs, stages, output: natural, outputBitReversed: cur.slice(), outputOrder: 'bitreversed' };
  }

  /** 普通 FFT（DIT），只返回结果 */
  function fft(x, N) { return ditTrace(x, N == null ? x.length : N).output; }

  /** IFFT 方法①：共轭法 x(n) = (1/N){FFT[X*(k)]}* */
  function ifftConj(X, N) {
    const NN = N == null ? X.length : N;
    const Xc = X.map(C.from).map(C.conj);
    const y = fft(Xc, NN);
    return y.map(z => C.scale(C.conj(z), 1 / NN));
  }
  /** IFFT 方法②：改流图（W^{-p}）后乘 1/N，返回 {trace, output} */
  function ifftFlow(X, N, algo) {
    const NN = N == null ? X.length : N;
    const tr = (algo === 'DIF' ? difTrace : ditTrace)(X, NN, { inverseTwiddle: true });
    return { trace: tr, output: tr.output.map(z => C.scale(z, 1 / NN)) };
  }

  /**
   * 轻量原位基 2 FFT（不记录过程，供绘制密集频谱/DTFT 包络等大点数场合使用）。
   * @param {Float64Array|number[]} re 实部（长度为 2 的幂，原位修改）
   * @param {Float64Array|number[]} im 虚部（同上）
   * @param {boolean} [inverse] true 时计算 Σ X(k) W^{-nk}（不含 1/N）
   */
  function fftInPlace(re, im, inverse) {
    const N = re.length;
    const M = log2int(N);
    for (let i = 0; i < N; i++) {           // 倒位序重排
      const j = bitReverse(i, M);
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    const sgn = inverse ? 1 : -1;
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, th = sgn * 2 * Math.PI / size;
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(th * k), wi = Math.sin(th * k);
        for (let g = k; g < N; g += size) {
          const b = g + half;
          const tr = wr * re[b] - wi * im[b], ti = wr * im[b] + wi * re[b];
          re[b] = re[g] - tr; im[b] = im[g] - ti;
          re[g] += tr; im[g] += ti;
        }
      }
    }
    return { re, im };
  }
  /** 实序列补零到 Nfft（2 的幂）后的幅度谱 |X(k)|，k=0…Nfft−1 */
  function magSpectrum(x, Nfft) {
    const re = new Float64Array(Nfft), im = new Float64Array(Nfft);
    for (let i = 0; i < Math.min(x.length, Nfft); i++) re[i] = x[i];
    fftInPlace(re, im);
    const out = new Float64Array(Nfft);
    for (let k = 0; k < Nfft; k++) out[k] = Math.hypot(re[k], im[k]);
    return out;
  }

  /** 运算量（课程计数口径）：直接 DFT 复乘 N²、复加 N(N-1)；FFT 复乘 (N/2)log2N、复加 N·log2N */
  function opCounts(N) {
    const M = log2int(N);
    return { N, M, butterfliesPerStage: N / 2, totalButterflies: (N / 2) * M,
      dftMul: N * N, dftAdd: N * (N - 1), fftMul: (N / 2) * M, fftAdd: N * M };
  }

  DSP.fft = { log2int, bitReverse, bitReversedOrder, toBinary, ditTrace, difTrace, fft, ifftConj, ifftFlow, opCounts, fftInPlace, magSpectrum };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
