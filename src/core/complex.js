/**
 * DSP Studio · 核心算法库 · 复数运算
 * ------------------------------------------------------------
 * 复数统一用普通对象 {re, im} 表示，所有函数都不修改输入（纯函数）。
 * 本文件与界面无关：浏览器中挂到全局 DSP.C，Node 中可 require 后从 globalThis.DSP 取用，
 * 供 tools/run_cases.js 导出结果给独立的 Python 验证程序比对。
 *
 * 记号约定（与知识库《数字信号处理_核心公式表》一致）：
 *   旋转因子 W_N = e^{-j2π/N}，W_N^k = e^{-j2πk/N}；虚数单位写作 j。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});

  /** 构造复数 */
  function c(re, im) { return { re: +re || 0, im: +im || 0 }; }
  const ZERO = Object.freeze(c(0, 0));
  const ONE = Object.freeze(c(1, 0));

  /** 把实数或 {re,im} 统一转成复数对象 */
  function from(v) {
    if (v == null) return c(0, 0);
    if (typeof v === 'number') return c(v, 0);
    if (Array.isArray(v)) return c(v[0], v[1]);
    return c(v.re, v.im);
  }
  function add(a, b) { return c(a.re + b.re, a.im + b.im); }
  function sub(a, b) { return c(a.re - b.re, a.im - b.im); }
  function mul(a, b) { return c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re); }
  function scale(a, k) { return c(a.re * k, a.im * k); }
  function conj(a) { return c(a.re, -a.im); }
  function neg(a) { return c(-a.re, -a.im); }
  function abs(a) { return Math.hypot(a.re, a.im); }
  function abs2(a) { return a.re * a.re + a.im * a.im; }
  function arg(a) { return Math.atan2(a.im, a.re); }
  /** 复数除法（采用 Smith 算法，避免中间结果溢出） */
  function div(a, b) {
    if (Math.abs(b.re) >= Math.abs(b.im)) {
      if (b.re === 0 && b.im === 0) return c(NaN, NaN);
      const r = b.im / b.re, d = b.re + b.im * r;
      return c((a.re + a.im * r) / d, (a.im - a.re * r) / d);
    }
    const r = b.re / b.im, d = b.re * r + b.im;
    return c((a.re * r + a.im) / d, (a.im * r - a.re) / d);
  }
  /** e^{jθ} */
  function expj(theta) { return c(Math.cos(theta), Math.sin(theta)); }
  /** 复指数 e^{z} */
  function exp(z) { const r = Math.exp(z.re); return c(r * Math.cos(z.im), r * Math.sin(z.im)); }
  function polar(r, theta) { return c(r * Math.cos(theta), r * Math.sin(theta)); }
  /** 复数平方根（主值） */
  function sqrt(z) {
    const r = abs(z);
    if (r === 0) return c(0, 0);
    const re = Math.sqrt((r + z.re) / 2);
    const im = Math.sqrt(Math.max(0, (r - z.re) / 2));
    return c(re, z.im < 0 ? -im : im);
  }
  /** 整数次幂（反复平方） */
  function powi(z, n) {
    if (n < 0) return div(ONE, powi(z, -n));
    let result = c(1, 0), base = z;
    while (n > 0) { if (n & 1) result = mul(result, base); base = mul(base, base); n >>= 1; }
    return result;
  }
  function isFiniteC(z) { return Number.isFinite(z.re) && Number.isFinite(z.im); }
  function near(a, b, tol) { return abs(sub(a, b)) <= (tol == null ? 1e-9 : tol); }

  /**
   * 旋转因子 W_N^k = e^{-j2πk/N}。
   * 先把 k 化到 0…N-1（模 N），当 8k 能被 N 整除时（即角度是 π/4 的整数倍）
   * 直接给出精确值，避免显示成 6.1e-17 之类的舍入噪声。
   */
  function W(N, k) {
    const kk = ((k % N) + N) % N;
    if ((8 * kk) % N === 0) {
      const e = (8 * kk) / N; // 角度 = -e·π/4
      const h = Math.SQRT1_2;
      const table = [c(1, 0), c(h, -h), c(0, -1), c(-h, -h), c(-1, 0), c(-h, h), c(0, 1), c(h, h)];
      return table[e];
    }
    return expj(-2 * Math.PI * kk / N);
  }

  /** 把很小的分量清成 0（显示用，阈值默认 1e-12） */
  function clean(z, eps) {
    const e = eps == null ? 1e-12 : eps;
    return c(Math.abs(z.re) < e ? 0 : z.re, Math.abs(z.im) < e ? 0 : z.im);
  }

  /** 数值格式化：最多 digits 位小数，去掉多余的 0，-0 显示为 0 */
  function fmtNum(x, digits) {
    const d = digits == null ? 4 : digits;
    if (!Number.isFinite(x)) return Number.isNaN(x) ? 'NaN' : (x > 0 ? '∞' : '-∞');
    if (Math.abs(x) < 0.5 * Math.pow(10, -d)) return '0';
    const ax = Math.abs(x);
    if (ax !== 0 && (ax >= 1e7 || ax < 1e-4)) {
      return x.toExponential(Math.max(1, d - 1)).replace(/\.?0+e/, 'e');
    }
    let s = x.toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }

  /**
   * 复数格式化成 a+bj 形式：
   *   fmt({re:-2,im:2}) → "-2+2j"；fmt({re:0,im:-1}) → "-j"；fmt({re:0.70710678,im:-0.70710678},4) → "0.7071-0.7071j"
   */
  function fmt(z, digits) {
    const d = digits == null ? 4 : digits;
    if (typeof z === 'number') return fmtNum(z, d);
    const tiny = 0.5 * Math.pow(10, -d);
    const re = Math.abs(z.re) < tiny ? 0 : z.re;
    const im = Math.abs(z.im) < tiny ? 0 : z.im;
    if (im === 0) return fmtNum(re, d);
    const imAbs = fmtNum(Math.abs(im), d);
    const imStr = (imAbs === '1' ? '' : imAbs) + 'j';
    if (re === 0) return (im < 0 ? '-' : '') + imStr;
    return fmtNum(re, d) + (im < 0 ? '-' : '+') + imStr;
  }

  /** 极坐标格式：r∠θ（θ 以 π 为单位或角度） */
  function fmtPolar(z, digits, useDeg) {
    const r = abs(z);
    if (r < 1e-12) return '0';
    const th = arg(z);
    if (useDeg) return fmtNum(r, digits) + '∠' + fmtNum(th * 180 / Math.PI, 2) + '°';
    return fmtNum(r, digits) + '∠' + fmtNum(th / Math.PI, digits) + 'π';
  }

  /** 实数/复数数组互转工具 */
  function toComplexArray(arr) { return arr.map(from); }
  function isRealArray(arr, tol) {
    const t = tol == null ? 1e-12 : tol;
    return arr.every(z => Math.abs(z.im) <= t * Math.max(1, Math.abs(z.re)));
  }

  DSP.C = {
    c, ZERO, ONE, from, add, sub, mul, div, scale, conj, neg, abs, abs2, arg, expj, exp, polar,
    sqrt, powi, W, clean, fmt, fmtNum, fmtPolar, near, isFinite: isFiniteC, toComplexArray, isRealArray
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
