/**
 * DSP Studio · 核心算法库 · Z 变换与系统分析（模块七）
 * ------------------------------------------------------------
 * 系统用零极点增益形式表示（与零极点图上的标记一一对应）：
 *     H(z) = K · Π(z − z_i) / Π(z − p_i)，   M = 零点个数，N = 极点个数
 * 等价的 z^{-1} 形式：H(z) = K · z^{M−N} · Π(1 − z_i z^{-1}) / Π(1 − p_i z^{-1})。
 * 原点处的零/极点只贡献 z^{±1} 因子（时移），不参与部分分式。
 *
 * ROC（收敛域）由非零极点的模把 z 平面分成若干圆环：
 *     |z| < r_1（圆内，左边序列）、r_i < |z| < r_{i+1}（圆环，双边序列）、|z| > r_max（圆外，右边序列）。
 * 判断（核心公式表 §2）：
 *     因果 ⇔ ROC 为最外极点之外，且 M ≤ N（z=∞ 不是极点）；
 *     稳定 ⇔ ROC 包含单位圆；频率响应 H(e^{jω}) 在普通意义下存在 ⇔ 单位圆在 ROC 内。
 * 逆变换：部分分式（单极点）
 *     A_k = [(1 − p_k z^{-1}) H₀(z)]_{z=p_k}，圆内侧极点 → A_k p_k^n u(n)，圆外侧极点 → −A_k p_k^n u(−n−1)。
 *     有重极点时改用围线积分的数值方法（在 ROC 内取圆周，K 点采样后做逆 DFT），并注明“数值解”。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C, P = DSP.poly;

  const ORIGIN_TOL = 1e-12;
  function isOrigin(p) { return C.abs(p) < ORIGIN_TOL; }

  /**
   * 零极点相消（v1.0.1，对应独立验收 S01）。
   * 传递函数 H(z) 的极点是**约简后**分母的根：同一位置的零点与极点按重数一一抵消。
   *   · 精确相消：|z_i − p_k| ≤ 1e-12·max(1,|p_k|)（文本输入相同的数、吸附到同一网格点都属于这种情况）。
   *     每个零点最多抵消一个极点，重数多的一方剩下的部分保留（例如二重极点只抵消一重）。
   *   · 近似相消：1e-12 < 距离 ≤ 1e-3·max(1,|p|) 时**不**约简（避免用过大的容差把真实极点消掉），
   *     只在结果中标出，界面提示“接近相消，系统仍按未约简的极点分析”。
   * 稳定性（BIBO）、ROC、h(n)、频率响应都应当由约简后的零极点给出；
   * 被抵消的极点若在单位圆上或圆外，按原式直接实现时内部状态可能发散——这是“内部稳定性”，与传递函数的 BIBO 稳定性不同。
   * @returns {{zeros, poles, cancelled:Array<{z,p}>, near:Array<{z,p,dist}>}}
   */
  const CANCEL_EXACT = 1e-12, CANCEL_NEAR = 1e-3;
  function reduce(zeros, poles) {
    const zl = zeros.slice(), pl = poles.slice();
    const cancelled = [], near = [];
    for (let i = 0; i < zl.length; i++) {
      let best = -1, bestD = Infinity;
      for (let k = 0; k < pl.length; k++) { const d = C.abs(C.sub(zl[i], pl[k])); if (d < bestD) { bestD = d; best = k; } }
      if (best < 0) continue;
      const scale = Math.max(1, C.abs(pl[best]));
      if (bestD <= CANCEL_EXACT * scale) { cancelled.push({ z: zl[i], p: pl[best] }); zl.splice(i, 1); pl.splice(best, 1); i--; }
      else if (bestD <= CANCEL_NEAR * scale) near.push({ z: zl[i], p: pl[best], dist: bestD });
    }
    return { zeros: zl, poles: pl, cancelled, near };
  }

  /** 由零极点增益得到 z^{-1} 升幂的 b、a（用于显示差分方程/系统函数） */
  function toBA(zeros, poles, K) {
    const M = zeros.length, N = poles.length;
    let b = P.fromRoots(zeros).map(z => C.scale(z, K));
    let a = P.fromRoots(poles);
    if (N > M) b = new Array(N - M).fill(0).map(() => C.c(0, 0)).concat(b);
    if (M > N) a = new Array(M - N).fill(0).map(() => C.c(0, 0)).concat(a);
    return { b, a, delay: N - M };
  }

  /** 在单位圆上求频率响应：H(e^{jω}) = K Π(e^{jω} − z_i)/Π(e^{jω} − p_i) */
  function freqResponse(zeros, poles, K, omegas) {
    return omegas.map(w => {
      const e = C.expj(w);
      let num = C.c(K, 0), den = C.c(1, 0);
      zeros.forEach(z => { num = C.mul(num, C.sub(e, z)); });
      poles.forEach(p => { den = C.mul(den, C.sub(e, p)); });
      return C.div(num, den);
    });
  }
  /** 在任意 z 处求 H(z) */
  function evalH(zeros, poles, K, z) {
    let num = C.c(K, 0), den = C.c(1, 0);
    zeros.forEach(q => { num = C.mul(num, C.sub(z, q)); });
    poles.forEach(p => { den = C.mul(den, C.sub(z, p)); });
    return C.div(num, den);
  }

  /** 非零极点的不同模（升序，合并 1e-9 内的相等值） */
  function poleRadii(poles) {
    const rs = poles.filter(p => !isOrigin(p)).map(C.abs).sort((a, b) => a - b);
    const out = [];
    rs.forEach(r => { if (!out.length || Math.abs(r - out[out.length - 1]) > 1e-9 * Math.max(1, r)) out.push(r); });
    return out;
  }

  /**
   * 列出全部可能的 ROC，并判断类型、因果性、稳定性。
   * @returns {Array<{index, inner, outer, kind, label, causal, stable, unitCircle, onCircle}>}
   */
  function rocOptions(zeros, poles) {
    const radii = poleRadii(poles);
    const M = zeros.length, N = poles.length;
    const hasInfPole = M > N;             // 零点多于极点：z=∞ 是极点
    const hasOriginPole = poles.some(isOrigin) || false;
    const opts = [];
    const onCircle = radii.some(r => Math.abs(r - 1) < 1e-9);
    if (radii.length === 0) {
      opts.push({ index: 0, inner: 0, outer: Infinity, kind: 'finite', causal: !hasInfPole, stable: true });
    } else {
      for (let i = 0; i <= radii.length; i++) {
        const inner = i === 0 ? 0 : radii[i - 1];
        const outer = i === radii.length ? Infinity : radii[i];
        let kind = 'two-sided';
        if (i === 0) kind = 'left';
        if (i === radii.length) kind = 'right';
        const contains = inner < 1 - 1e-12 && outer > 1 + 1e-12;
        opts.push({ index: i, inner, outer, kind, causal: kind === 'right' && !hasInfPole, stable: contains });
      }
    }
    opts.forEach(o => {
      o.unitCircle = o.stable;
      o.onCircle = onCircle;
      o.label = rocLabel(o, hasOriginPole, hasInfPole);
      o.kindName = { left: '左边序列', right: '右边序列', 'two-sided': '双边序列', finite: '有限长序列' }[o.kind];
    });
    return opts;
  }
  function rocLabel(o, originPole, infPole) {
    const f = (r) => C.fmtNum(r, 4);
    const lo = o.inner > 0 ? f(o.inner) + ' < |z|' : (originPole ? '0 < |z|' : '');
    const hi = o.outer < Infinity ? '|z| < ' + f(o.outer) : (infPole ? '|z| < ∞' : '');
    if (lo && hi) return lo.replace(' < |z|', '') + ' < |z| < ' + hi.replace('|z| < ', '');
    if (lo) return lo + (o.kind === 'right' || o.kind === 'finite' ? (infPole ? ' < ∞' : '（含 ∞）') : '');
    if (hi) return hi;
    return '整个 z 平面';
  }

  /** z^{-1} 升幂复系数长除 b = q·a + r */
  function divAscC(b, a) {
    const B = b.map(C.from), A = a.map(C.from);
    while (B.length > 1 && C.abs(B[B.length - 1]) === 0) B.pop();
    while (A.length > 1 && C.abs(A[A.length - 1]) === 0) A.pop();
    const nb = B.length - 1, na = A.length - 1;
    if (nb < na) return { q: [], r: B };
    const rem = B.slice();
    const q = new Array(nb - na + 1).fill(null).map(() => C.c(0, 0));
    for (let k = nb - na; k >= 0; k--) {
      const coef = C.div(rem[k + na], A[na]);
      q[k] = coef;
      for (let i = 0; i <= na; i++) rem[k + i] = C.sub(rem[k + i], C.mul(coef, A[i]));
    }
    return { q, r: rem.slice(0, Math.max(na, 1)) };
  }

  /**
   * 部分分式分解：H₀(z) = K Π(1 − z_i z^{-1}) / Π(1 − p_i z^{-1})（只取非零零极点）
   *   = Σ_i C_i z^{-i} + Σ_k A_k / (1 − p_k z^{-1})
   * @returns {{poly:[C_i], terms:[{p, A}], simple:boolean, shift:d}}，其中 H(z) = z^{d}·H₀(z)，d = M − N
   */
  function partialFractions(zeros, poles, K) {
    const nz = zeros.filter(z => !isOrigin(z)), np = poles.filter(p => !isOrigin(p));
    const d = zeros.length - poles.length;
    const b = P.fromRoots(nz).map(z => C.scale(z, K));   // 升幂 z^{-1} 系数
    const a = P.fromRoots(np);
    // 检查重极点
    let simple = true;
    for (let i = 0; i < np.length; i++) for (let j = i + 1; j < np.length; j++) {
      if (C.abs(C.sub(np[i], np[j])) < 1e-7 * Math.max(1, C.abs(np[i]))) simple = false;
    }
    let poly = [], rem = b;
    if (b.length >= a.length && a.length > 1) { const dv = divAscC(b, a); poly = dv.q; rem = dv.r; }
    else if (a.length === 1) { poly = b; rem = [C.c(0, 0)]; }
    const terms = [];
    if (simple) {
      np.forEach((pk, k) => {
        // A_k = R(z)|_{z=p_k} / Π_{j≠k}(1 − p_j/p_k)
        const Rv = P.evalAsc(rem, pk);
        let den = C.c(1, 0);
        np.forEach((pj, j) => { if (j !== k) den = C.mul(den, C.sub(C.c(1, 0), C.div(pj, pk))); });
        terms.push({ p: pk, A: C.div(Rv, den) });
      });
    }
    return { poly, terms, simple, shift: d, b, a };
  }

  /**
   * 求逆 Z 变换在 n ∈ [n1, n2] 上的值。
   * @param roc rocOptions() 返回的某一项
   * @returns {{n:[], h:[complex], method:'pf'|'contour', pf}}
   */
  function inverse(zeros, poles, K, roc, n1, n2) {
    const pf = partialFractions(zeros, poles, K);
    const n = [], h = [];
    if (pf.simple) {
      const d = pf.shift;
      for (let nn = n1; nn <= n2; nn++) {
        const m = nn + d;   // H = z^{d} H₀ ⇒ h(n) = h₀(n + d)
        let s = C.c(0, 0);
        if (m >= 0 && m < pf.poly.length) s = C.add(s, pf.poly[m]);
        pf.terms.forEach(t => {
          const r = C.abs(t.p);
          const causalPart = r <= roc.inner + 1e-12;
          if (causalPart && m >= 0) s = C.add(s, C.mul(t.A, C.powi(t.p, m)));
          if (!causalPart && m <= -1) s = C.sub(s, C.mul(t.A, C.powi(t.p, m)));
        });
        n.push(nn); h.push(s);
      }
      return { n, h, method: 'pf', pf };
    }
    // 围线积分数值法：h(n) = (1/2πj)∮ H(z) z^{n-1} dz，取 |z| = r 的圆周，用 Kp 点采样近似
    let r;
    if (roc.outer === Infinity) r = roc.inner * 1.6 + 0.3;
    else if (roc.inner === 0) r = roc.outer * 0.6;
    else r = Math.sqrt(roc.inner * roc.outer);
    const Kp = 8192;
    const Hs = [];
    for (let k = 0; k < Kp; k++) Hs.push(evalH(zeros, poles, K, C.polar(r, 2 * Math.PI * k / Kp)));
    for (let nn = n1; nn <= n2; nn++) {
      let s = C.c(0, 0);
      for (let k = 0; k < Kp; k++) s = C.add(s, C.mul(Hs[k], C.expj(2 * Math.PI * k * nn / Kp)));
      n.push(nn); h.push(C.scale(s, Math.pow(r, nn) / Kp));
    }
    return { n, h, method: 'contour', pf, radius: r };
  }

  /**
   * 生成 h(n) 的解析表达式（TeX），共轭极点对合并为实数余弦形式：
   *   A p^n + A* p*^n = 2|A| |p|^n cos(θn + φ)
   */
  function inverseTeX(pf, roc, digits) {
    const dg = digits == null ? 4 : digits;
    const f = (x) => C.fmtNum(x, dg);
    const d = pf.shift;
    const nshift = (k) => { // 写出 n + d − k 形式里的 (n−k')
      const off = k - d; // h(n)=h₀(n+d)，δ(m−k) → δ(n+d−k)
      if (off === 0) return 'n';
      return off > 0 ? 'n-' + off : 'n+' + (-off);
    };
    const parts = [];
    pf.poly.forEach((cf, i) => {
      if (C.abs(cf) < 1e-12) return;
      parts.push({ tex: coefTeX(cf, dg) + '\\delta(' + nshift(i) + ')' });
    });
    const used = new Array(pf.terms.length).fill(false);
    const nn = d === 0 ? 'n' : (d > 0 ? 'n+' + d : 'n-' + (-d));
    const uC = d === 0 ? 'u(n)' : 'u(' + nn + ')';
    const uA = 'u(-' + (d === 0 ? 'n' : '(' + nn + ')') + '-1)';
    pf.terms.forEach((t, i) => {
      if (used[i]) return;
      used[i] = true;
      const causal = C.abs(t.p) <= roc.inner + 1e-12;
      const sign = causal ? 1 : -1;
      const unit = causal ? uC : uA;
      if (Math.abs(t.p.im) > 1e-10) {
        // 找共轭伙伴
        const j = pf.terms.findIndex((s, jj) => !used[jj] && C.abs(C.sub(s.p, C.conj(t.p))) < 1e-8);
        if (j >= 0) {
          used[j] = true;
          const mag = 2 * C.abs(t.A) * sign, r = C.abs(t.p), th = C.arg(t.p), ph = C.arg(t.A);
          const thTeX = f(Math.abs(th) / Math.PI) + '\\pi ';
          const phTeX = Math.abs(ph) < 1e-10 ? '' : (ph * (th > 0 ? 1 : -1) >= 0 ? '+' : '-') + f(Math.abs(ph) / Math.PI) + '\\pi';
          parts.push({ tex: f(mag) + '\\cdot(' + f(r) + ')^{' + nn + '}\\cos(' + thTeX + (nn === 'n' ? 'n' : '(' + nn + ')') + phTeX + ')\\,' + unit });
          return;
        }
      }
      const A = C.scale(t.A, sign);
      parts.push({ tex: coefTeX(A, dg) + '(' + cTeX(t.p, dg) + ')^{' + nn + '}\\,' + unit });
    });
    if (!parts.length) return 'h(n)=0';
    let s = 'h(n)=';
    parts.forEach((p, i) => {
      let t = p.tex;
      if (i > 0 && t[0] !== '-') t = '+' + t;
      s += t;
    });
    return s;
  }
  function cTeX(z, dg) { return C.fmt(z, dg); }
  function coefTeX(z, dg) {
    const s = C.fmt(z, dg);
    if (s === '1') return '';
    if (s === '-1') return '-';
    if (Math.abs(z.im) > 0.5 * Math.pow(10, -dg) && Math.abs(z.re) > 0.5 * Math.pow(10, -dg)) return '(' + s + ')';
    return s;
  }

  DSP.zsys = { reduce, toBA, freqResponse, evalH, poleRadii, rocOptions, partialFractions, inverse, inverseTeX, isOrigin, divAscC };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
