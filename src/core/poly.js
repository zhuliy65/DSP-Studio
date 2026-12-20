/**
 * DSP Studio · 核心算法库 · 多项式、求根、部分分式、频率响应
 * ------------------------------------------------------------
 * 系数约定（务必区分）：
 *   · s 域多项式：按 s 的**降幂**排列，[c0, c1, …, cn] 表示 c0·s^n + … + cn（与 MATLAB 相同）。
 *   · z 域有理函数 H(z) = B(z)/A(z)：b、a 按 z^{-1} 的**升幂**排列，
 *     [b0, b1, …, bM] 表示 b0 + b1 z^{-1} + … + bM z^{-M}（与课程差分方程系数一致）。
 *     乘以 z^M 后它恰好也是 z 的降幂系数，因此 roots(b) 直接给出零点。
 * 求根采用 Aberth–Ehrlich 同时迭代法，再对原多项式做牛顿修正。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  /** 多项式乘法（卷积），实数或复数均可，输出复数数组 */
  function mul(a, b) {
    const A = a.map(C.from), B = b.map(C.from);
    const out = [];
    for (let i = 0; i < A.length + B.length - 1; i++) out.push(C.c(0, 0));
    for (let i = 0; i < A.length; i++) for (let k = 0; k < B.length; k++) out[i + k] = C.add(out[i + k], C.mul(A[i], B[k]));
    return out;
  }
  /** 降幂多项式相加（右对齐） */
  function addDesc(a, b) {
    const A = a.map(C.from), B = b.map(C.from);
    const n = Math.max(A.length, B.length);
    const out = [];
    for (let i = 0; i < n; i++) {
      const ai = A[i - (n - A.length)] || C.c(0, 0), bi = B[i - (n - B.length)] || C.c(0, 0);
      out.push(C.add(ai, bi));
    }
    return out;
  }
  /** 由根构造首一多项式 Π(x − r_i) 的降幂系数（复数） */
  function fromRoots(roots) {
    let p = [C.c(1, 0)];
    roots.forEach(r => { p = mul(p, [C.c(1, 0), C.neg(C.from(r))]); });
    return p;
  }
  /** 复数降幂多项式在 x 处求值（Horner） */
  function evalDesc(p, x) {
    let s = C.c(0, 0);
    for (let i = 0; i < p.length; i++) s = C.add(C.mul(s, x), C.from(p[i]));
    return s;
  }
  /** 降幂多项式求导 */
  function derivDesc(p) {
    const n = p.length - 1;
    const out = [];
    for (let i = 0; i < n; i++) out.push(C.scale(C.from(p[i]), n - i));
    return out.length ? out : [C.c(0, 0)];
  }
  /** 复数组虚部足够小时转为实数组 */
  function realPart(arr, tol) {
    const t = tol == null ? 1e-9 : tol;
    return arr.map(z => {
      const zz = C.from(z);
      if (Math.abs(zz.im) > t * Math.max(1, Math.abs(zz.re))) throw new Error('系数虚部不可忽略（' + C.fmt(zz, 6) + '），请检查零极点是否共轭成对');
      return zz.re;
    });
  }

  /**
   * 多项式求根（降幂系数，实数或复数）。
   * 返回复数根数组；首项为 0 的系数会先去掉；常数项为 0 时给出 z=0 的根。
   */
  function roots(pIn) {
    let p = pIn.map(C.from);
    while (p.length && C.abs(p[0]) === 0) p.shift();
    const out = [];
    while (p.length > 1 && C.abs(p[p.length - 1]) === 0) { p.pop(); out.push(C.c(0, 0)); }
    const n = p.length - 1;
    if (n < 1) return out;
    const lead = p[0];
    const a = p.map(z => C.div(z, lead));        // 首一化
    if (n === 1) { out.push(C.neg(a[1])); return out; }
    if (n === 2) {
      // z^2 + a1 z + a2 = 0，用数值稳定的求根公式
      const b = a[1], cc = a[2];
      const disc = C.sqrt(C.sub(C.mul(b, b), C.scale(cc, 4)));
      const s1 = C.add(b, disc), s2 = C.sub(b, disc);
      const q = C.scale(C.abs(s1) >= C.abs(s2) ? s1 : s2, -0.5);
      if (C.abs(q) === 0) { out.push(C.c(0, 0), C.c(0, 0)); return out; }
      return out.concat(polishAll([q, C.div(cc, q)], a));
    }
    // Aberth–Ehrlich：初值放在半径 R 的圆上（R 取根模的几何平均估计），错开角度避免对称停滞
    const R = Math.pow(C.abs(a[n]), 1 / n) || 1;
    let z = [];
    for (let i = 0; i < n; i++) z.push(C.polar(R * (1 + 0.01 * i / n), 2 * Math.PI * i / n + 0.4));
    const da = derivDesc(a);
    for (let iter = 0; iter < 800; iter++) {
      let maxStep = 0;
      for (let i = 0; i < n; i++) {
        const pv = evalDesc(a, z[i]), dv = evalDesc(da, z[i]);
        if (C.abs(pv) === 0) continue;
        const ratio = C.div(pv, dv);
        let sum = C.c(0, 0);
        for (let j = 0; j < n; j++) if (j !== i) sum = C.add(sum, C.div(C.c(1, 0), C.sub(z[i], z[j])));
        const w = C.div(ratio, C.sub(C.c(1, 0), C.mul(ratio, sum)));
        if (!C.isFinite(w)) continue;
        z[i] = C.sub(z[i], w);
        maxStep = Math.max(maxStep, C.abs(w) / Math.max(1, C.abs(z[i])));
      }
      if (maxStep < 1e-16) break;
    }
    return out.concat(polishAll(z, a));
  }
  /** 牛顿修正若干步（对重根无害：步长发散时保留原值） */
  function polishAll(zs, a) {
    const da = derivDesc(a);
    return zs.map(z0 => {
      let z = z0;
      for (let k = 0; k < 4; k++) {
        const pv = evalDesc(a, z), dv = evalDesc(da, z);
        if (C.abs(dv) === 0) break;
        const zn = C.sub(z, C.div(pv, dv));
        if (!C.isFinite(zn) || C.abs(evalDesc(a, zn)) > C.abs(pv)) break;
        z = zn;
      }
      return z;
    });
  }
  /** 实系数多项式的根：把近似实根的虚部清零，并使共轭对严格共轭 */
  function cleanRealRoots(rs, tol) {
    const t = tol == null ? 1e-8 : tol;
    const out = rs.map(r => (Math.abs(r.im) <= t * Math.max(1, C.abs(r)) ? C.c(r.re, 0) : r));
    const used = new Array(out.length).fill(false);
    for (let i = 0; i < out.length; i++) {
      if (used[i] || out[i].im === 0) continue;
      let best = -1, bd = Infinity;
      for (let j = 0; j < out.length; j++) {
        if (j === i || used[j]) continue;
        const d = C.abs(C.sub(out[j], C.conj(out[i])));
        if (d < bd) { bd = d; best = j; }
      }
      if (best >= 0 && bd < 1e-6 * Math.max(1, C.abs(out[i]))) {
        const re = (out[i].re + out[best].re) / 2, im = (Math.abs(out[i].im) + Math.abs(out[best].im)) / 2;
        out[i] = C.c(re, out[i].im > 0 ? im : -im);
        out[best] = C.conj(out[i]);
        used[i] = used[best] = true;
      }
    }
    return out;
  }

  // ---------------- z^{-1} 多项式工具 ----------------
  /** 去掉 z^{-1} 升幂系数末尾的 0（最高次项为 0） */
  function trimAsc(p) { const q = p.slice(); while (q.length > 1 && Math.abs(C.from(q[q.length - 1]).re) === 0 && Math.abs(C.from(q[q.length - 1]).im) === 0) q.pop(); return q; }
  /**
   * z^{-1} 多项式长除：b(x) = q(x)·a(x) + r(x)，x = z^{-1}，deg r < deg a。
   * 输入输出都为 x 的升幂系数（实数）。这正是核心公式表 §8“按 z^{-1} 做完整长除”。
   */
  function divAsc(b, a) {
    const B = trimAsc(b).map(v => +C.from(v).re), A = trimAsc(a).map(v => +C.from(v).re);
    const nb = B.length - 1, na = A.length - 1;
    if (nb < na) return { q: [], r: B.slice() };
    const rem = B.slice();
    const q = new Array(nb - na + 1).fill(0);
    for (let k = nb - na; k >= 0; k--) {
      const coef = rem[k + na] / A[na];
      q[k] = coef;
      for (let i = 0; i <= na; i++) rem[k + i] -= coef * A[i];
    }
    return { q, r: rem.slice(0, Math.max(na, 1)) };
  }
  /** 在 z 处计算 Σ c_i z^{-i} */
  function evalAsc(c, z) {
    const zi = C.div(C.c(1, 0), z);
    let s = C.c(0, 0);
    for (let i = c.length - 1; i >= 0; i--) s = C.add(C.mul(s, zi), C.from(c[i]));
    return s;
  }

  /**
   * 频率响应 H(e^{jω}) = Σ b_i e^{-jωi} / Σ a_i e^{-jωi}（b、a 为 z^{-1} 升幂系数）
   * @returns 复数数组
   */
  function freqz(b, a, omegas) {
    const B = b.map(C.from), A = a.map(C.from);
    return omegas.map(w => {
      let nr = 0, ni = 0, dr = 0, di = 0;
      for (let i = 0; i < B.length; i++) { const cs = Math.cos(w * i), sn = Math.sin(w * i); nr += B[i].re * cs + B[i].im * sn; ni += B[i].im * cs - B[i].re * sn; }
      for (let i = 0; i < A.length; i++) { const cs = Math.cos(w * i), sn = Math.sin(w * i); dr += A[i].re * cs + A[i].im * sn; di += A[i].im * cs - A[i].re * sn; }
      return C.div(C.c(nr, ni), C.c(dr, di));
    });
  }
  /**
   * 群延迟 τ(ω) = −dθ/dω，解析公式：τ = Re{Σ i·b_i e^{-jωi}/B} − Re{Σ i·a_i e^{-jωi}/A}。
   * 在 |B| 或 |A| 极小（单位圆上零点）处返回 NaN。
   */
  function groupDelay(b, a, omegas) {
    function part(c, w) {
      let sr = 0, si = 0, tr = 0, ti = 0;
      for (let i = 0; i < c.length; i++) {
        const cs = Math.cos(w * i), sn = Math.sin(w * i);
        sr += c[i] * cs; si -= c[i] * sn;
        tr += i * c[i] * cs; ti -= i * c[i] * sn;
      }
      const m2 = sr * sr + si * si;
      if (m2 < 1e-20) return NaN;
      return (tr * sr + ti * si) / m2;  // Re{T/S}
    }
    return omegas.map(w => part(b, w) - part(a, w));
  }
  /** 相位解卷绕 */
  function unwrap(ph) {
    const out = ph.slice();
    for (let i = 1; i < out.length; i++) {
      let d = out[i] - out[i - 1];
      while (d > Math.PI) { out[i] -= 2 * Math.PI; d -= 2 * Math.PI; }
      while (d < -Math.PI) { out[i] += 2 * Math.PI; d += 2 * Math.PI; }
    }
    return out;
  }

  /** s 域频率响应 H(jΩ)，num/den 为 s 的降幂系数 */
  function freqs(num, den, Omegas) {
    return Omegas.map(W => C.div(evalDesc(num, C.c(0, W)), evalDesc(den, C.c(0, W))));
  }

  DSP.poly = { mul, addDesc, fromRoots, evalDesc, derivDesc, realPart, roots, cleanRealRoots, trimAsc, divAsc,
    evalAsc, freqz, groupDelay, unwrap, freqs };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
