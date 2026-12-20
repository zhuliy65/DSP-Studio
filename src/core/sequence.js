/**
 * DSP Studio · 核心算法库 · 离散序列与基本运算（模块一）
 * ------------------------------------------------------------
 * 有限长序列统一表示为 {n0, x}：
 *   n0 —— 第一个样本对应的下标（可为负），x —— 实数数组，x[i] 对应 n = n0 + i。
 * 区间外的样本一律视为 0。
 *
 * 课程中最容易混淆的是翻转与平移的先后顺序，本文件给出四种标准形式：
 *   x(n)       原序列
 *   x(-n)      翻转：样本 x(k) 移到 n = -k
 *   x(n-m)     平移：m>0 右移（延迟），m<0 左移
 *   x(m-n)     = x(-(n-m))：先翻转得 x(-n)，再把 x(-n) 整体右移 m（不是左移！）
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});

  function seq(n0, x) { return { n0: n0 | 0, x: x.slice() }; }
  function lastIndex(s) { return s.n0 + s.x.length - 1; }
  /** 取 x(n)，区间外为 0 */
  function at(s, n) {
    const i = n - s.n0;
    return i >= 0 && i < s.x.length ? s.x[i] : 0;
  }
  /** 在 [n1, n2] 上取样，返回 {n:[], x:[]} */
  function sample(s, n1, n2) {
    const n = [], x = [];
    for (let k = n1; k <= n2; k++) { n.push(k); x.push(at(s, k)); }
    return { n, x };
  }

  // ---------------- 基本序列 ----------------
  /** 单位冲激 δ(n-k)，在 [n1,n2] 上生成 */
  function impulse(n1, n2, k) { const x = []; for (let n = n1; n <= n2; n++) x.push(n === (k || 0) ? 1 : 0); return seq(n1, x); }
  /** 单位阶跃 u(n-k) */
  function step(n1, n2, k) { const x = []; for (let n = n1; n <= n2; n++) x.push(n >= (k || 0) ? 1 : 0); return seq(n1, x); }
  /** 实指数 A·a^n·u(n)（causal=true 时乘 u(n)） */
  function expo(n1, n2, A, a, causal) {
    const x = [];
    for (let n = n1; n <= n2; n++) x.push(causal && n < 0 ? 0 : A * Math.pow(a, n));
    return seq(n1, x);
  }
  /** 正弦/余弦 A·cos(ω0 n + φ) 或 A·sin(ω0 n + φ)，ω0 以弧度/样本给出 */
  function sinusoid(n1, n2, A, w0, phi, kind) {
    const f = kind === 'sin' ? Math.sin : Math.cos;
    const x = [];
    for (let n = n1; n <= n2; n++) x.push(A * f(w0 * n + phi));
    return seq(n1, x);
  }

  // ---------------- 基本运算 ----------------
  /** 平移 y(n) = x(n-m)：每个样本的下标加 m */
  function shift(s, m) { return seq(s.n0 + m, s.x); }
  /** 翻转 y(n) = x(-n)：数组倒序，新起点 = -(原终点) */
  function flip(s) { return seq(-lastIndex(s), s.x.slice().reverse()); }
  /** y(n) = x(m-n) = x(-(n-m))：先翻转，再右移 m */
  function flipShift(s, m) { return shift(flip(s), m); }
  /** 逐点运算（对齐下标，取两序列下标并集，区间外补 0） */
  function pointwise(a, b, op) {
    const n1 = Math.min(a.n0, b.n0), n2 = Math.max(lastIndex(a), lastIndex(b));
    const x = [];
    for (let n = n1; n <= n2; n++) x.push(op(at(a, n), at(b, n)));
    return seq(n1, x);
  }
  function addSeq(a, b) { return pointwise(a, b, (p, q) => p + q); }
  function mulSeq(a, b) { return pointwise(a, b, (p, q) => p * q); }
  function scaleSeq(s, k) { return seq(s.n0, s.x.map(v => v * k)); }

  /**
   * 周期延拓 x̃(n) = Σ_r x(n + rN)，在 [n1, n2] 上取值。
   * 若序列长度 > N，各周期复制会重叠相加（时域混叠），这里如实相加。
   */
  function periodicExtend(s, N, n1, n2) {
    const n = [], x = [];
    for (let k = n1; k <= n2; k++) {
      let v = 0;
      for (let i = 0; i < s.x.length; i++) {
        const m = s.n0 + i;
        if ((((k - m) % N) + N) % N === 0) v += s.x[i];
      }
      n.push(k); x.push(v);
    }
    return { n, x };
  }
  /** 主值区间序列 x((n))_N R_N(n)：把有限长序列按模 N 折叠到 0…N-1 */
  function principal(s, N) { return periodicExtend(s, N, 0, N - 1).x; }

  /** 去掉两端的 0（保持下标正确）。全零序列返回 {n0:0, x:[0]} */
  function trim(s, eps) {
    const e = eps == null ? 0 : eps;
    let a = 0, b = s.x.length - 1;
    while (a <= b && Math.abs(s.x[a]) <= e) a++;
    while (b >= a && Math.abs(s.x[b]) <= e) b--;
    if (a > b) return seq(0, [0]);
    return seq(s.n0 + a, s.x.slice(a, b + 1));
  }

  /**
   * 非零支撑区间（v1.0.1，对应独立验收 S07）。
   * 必须区分两个概念：
   *   · 存储区间 [n0, n0+长度−1]：数组实际存放的下标范围，两端可能存着 0；
   *   · 非零区间（支撑）[n_a, n_b]：第一个与最后一个**非零**样本的下标，中间允许有 0（内部空洞不影响端点）。
   * 题目问“非零区间起点、终点”时答案是后者；全零序列没有非零区间，返回 null。
   * @param {{n0, x}} s 序列
   * @param {number} [eps=0] |x| ≤ eps 视为 0（整数题用 0）
   * @returns {{first:number, last:number}|null}
   */
  function support(s, eps) {
    const e = eps == null ? 0 : eps;
    let a = 0, b = s.x.length - 1;
    while (a <= b && Math.abs(s.x[a]) <= e) a++;
    while (b >= a && Math.abs(s.x[b]) <= e) b--;
    if (a > b) return null;
    return { first: s.n0 + a, last: s.n0 + b };
  }

  /**
   * 周期延拓时是否真的发生混叠（v1.0.1 一致性检查）：
   * 混叠指**两个非零样本**被延拓到同一位置相加，即存在非零样本 n1≠n2 且 n1 ≡ n2 (mod N)。
   * 只看存储长度 > N 会误判（例如两端存着 0 的序列、截取窗口很长的 δ(n)、R₄(n) 配 N=4）。
   * @returns {{aliased:boolean, classes:number, support:number}}
   *   classes：发生重叠的余数类个数（即主值区间中“由多个非零样本相加”的点数）；support：非零区间长度
   */
  function aliasing(s, N) {
    const cnt = new Map();
    s.x.forEach((v, i) => { if (v !== 0) { const r = (((s.n0 + i) % N) + N) % N; cnt.set(r, (cnt.get(r) || 0) + 1); } });
    let classes = 0;
    cnt.forEach(c => { if (c > 1) classes++; });
    const sp = support(s);
    return { aliased: classes > 0, classes, support: sp ? sp.last - sp.first + 1 : 0 };
  }

  /**
   * 生成 x(m-n) 的“逐样本对应表”，用于说明翻转与平移的顺序：
   * 每个原样本 x(k) 在 x(-n) 中位于 n=-k，在 x(m-n) 中位于 n=m-k。
   */
  function mapping(s, m) {
    return s.x.map((v, i) => {
      const k = s.n0 + i;
      return { k, value: v, flipped: -k, shifted: k + m, flipShifted: m - k };
    });
  }

  DSP.seq = {
    seq, at, sample, lastIndex, impulse, step, expo, sinusoid, shift, flip, flipShift,
    pointwise, add: addSeq, mul: mulSeq, scale: scaleSeq, periodicExtend, principal, trim, support, aliasing, mapping
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
