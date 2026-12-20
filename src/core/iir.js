/**
 * DSP Studio · 核心算法库 · 模拟滤波器与 IIR 数字滤波器设计（模块八）
 * ------------------------------------------------------------
 * 流程（知识库 IIR 笔记的流程图，课件 4.3–4.6）：
 *   数字指标 ω_p, ω_s, A_p, A_s
 *     ──冲激响应不变：Ω = ω/T ；双线性：Ω = (2/T)·tan(ω/2)（预畸变）──▶ 模拟指标
 *     ──频率变换表（高通/带通/带阻）──▶ 归一化低通原型指标 λ_p = 1, λ_s
 *     ──巴特沃思：阶数 N、3dB 截止 λ_c、极点 p_k = e^{j(π/2 + (2k+1)π/(2N))}──▶ H(p)
 *     ──代换 p = q(s)──▶ H(s) ──冲激响应不变 / 双线性──▶ H(z)
 * 最后在整个通带、整个阻带上实测数字频响，验证是否满足指标（不只看模拟原型公式）。
 *
 * 公式（核心公式表 §7）：
 *   N ≥ lg[(10^{0.1A_s} − 1)/(10^{0.1A_p} − 1)] / (2 lg(λ_s/λ_p))，向上取整
 *   Ω_c = Ω_p (10^{0.1A_p} − 1)^{−1/(2N)}（通带恰好满足）或 Ω_s (10^{0.1A_s} − 1)^{−1/(2N)}（阻带恰好满足）
 *   高通 p = Ω_p/s；带通 p = (s² + Ω_0²)/(B s)，带阻 p = B s/(s² + Ω_0²)，B = Ω_p2 − Ω_p1
 *   冲激响应不变：H(z) = T Σ A_i / (1 − e^{s_i T} z^{-1})
 *   双线性：s = (2/T)(1 − z^{-1})/(1 + z^{-1})
 * 内部全部使用零极点增益（zpk）运算，最后再展开为多项式，数值更稳定。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C, P = DSP.poly;
  const f4 = (x) => C.fmtNum(x, 4);
  const f5 = (x) => C.fmtNum(x, 5);

  /** 巴特沃思阶数与截止频率范围（低通归一化比值形式） */
  function buttOrder(Wp, Ws, Ap, As) {
    if (!(Ap > 0) || !(As > Ap)) throw new Error('要求 0 < A_p < A_s');
    if (!(Ws > Wp) || !(Wp > 0)) throw new Error('要求 0 < 通带边缘 < 阻带边缘（低通归一化后）');
    const ep = Math.pow(10, 0.1 * Ap) - 1, es = Math.pow(10, 0.1 * As) - 1;
    const Nexact = Math.log10(es / ep) / (2 * Math.log10(Ws / Wp));
    const N = Math.max(1, Math.ceil(Nexact - 1e-9));
    return { Nexact, N, ep, es,
      WcPass: Wp * Math.pow(ep, -1 / (2 * N)),   // 通带恰好满足
      WcStop: Ws * Math.pow(es, -1 / (2 * N)) }; // 阻带恰好满足
  }

  /** 归一化巴特沃思极点（Ω_c = 1）：p_k = e^{j(π/2 + (2k+1)π/(2N))}，k = 0…N−1 */
  function buttPoles(N) {
    const ps = [];
    for (let k = 0; k < N; k++) ps.push(C.expj(Math.PI / 2 + (2 * k + 1) * Math.PI / (2 * N)));
    // 实极点（N 奇数时 k=(N−1)/2 处为 −1）清理虚部
    return ps.map(p => (Math.abs(p.im) < 1e-14 ? C.c(p.re, 0) : p));
  }

  /** zpk 的 s 域频响 */
  function zpkFreqs(z, p, k, Omegas) {
    return Omegas.map(W => {
      const s = C.c(0, W);
      let num = C.c(k, 0), den = C.c(1, 0);
      z.forEach(q => { num = C.mul(num, C.sub(s, q)); });
      p.forEach(q => { den = C.mul(den, C.sub(s, q)); });
      return C.div(num, den);
    });
  }
  /** zpk 展开为 s 降幂多项式（实系数） */
  function zpkToPoly(z, p, k) {
    const num = P.realPart(P.fromRoots(z).map(v => C.scale(v, k)), 1e-7);
    const den = P.realPart(P.fromRoots(p), 1e-7);
    return { num, den };
  }

  /**
   * 数字零点：b 为 z^{-1} 升幂系数，零点是 b0 z^M + b1 z^{M-1} + … + bM 的根。
   * aLen 为分母长度（可选）。先去掉首部的“数值零”（相对 1e-12，例如冲激响应不变法得到的 b0≈2e-16），否则会出现 10^14 量级的假零点。
   */
  function zerosOfB(b0, aLen) {
    // 与分母补齐到同一长度（z^{-1} 升幂右侧补 0）：分母更长时多出来的就是 z=0 处的零点
    const b = b0.slice();
    while (aLen && b.length < aLen) b.push(0);
    const big = b.reduce((m, v) => Math.max(m, Math.abs(typeof v === 'number' ? v : C.abs(v))), 0);
    let i = 0;
    while (i < b.length - 1 && Math.abs(typeof b[i] === 'number' ? b[i] : C.abs(b[i])) <= 1e-12 * big) i++;
    const c = b.slice(i);
    return c.length > 1 ? P.cleanRealRoots(P.roots(c)) : [];
  }

  /** 二次方程 s² + b s + c = 0 的两个根（复系数） */
  function quadRoots(b, c) {
    const disc = C.sqrt(C.sub(C.mul(b, b), C.scale(c, 4)));
    return [C.scale(C.add(C.neg(b), disc), 0.5), C.scale(C.sub(C.neg(b), disc), 0.5)];
  }

  /**
   * 模拟滤波器设计（巴特沃思）。
   * @param {object} spec {type:'lowpass'|'highpass'|'bandpass'|'bandstop', Wp, Ws 或 Wp1,Wp2,Ws1,Ws2, Ap, As,
   *                       cutoff:'pass'|'stop'|'mid'|'custom', cutoffValue}
   *   cutoff 决定 3dB 截止在 [通带恰好满足, 阻带恰好满足] 区间里的取法；custom 时
   *   低通给 Ω_c 实际值，其余类型给归一化原型 λ_c。
   * @returns {{zpk:{z,p,k}, poly:{num,den}, N, Nexact, lambdaS, lambdaC, lcRange, protoPoles, steps, edges}}
   */
  function analogButter(spec) {
    const { type, Ap, As } = spec;
    const steps = [];
    let lambdaS, edges = {}, Wref = 1, B = 0, W0sq = 0;
    if (type === 'lowpass') {
      edges = { Wp: spec.Wp, Ws: spec.Ws };
      lambdaS = spec.Ws / spec.Wp; Wref = spec.Wp;
      steps.push({ t: '低通：直接用 Ω_s/Ω_p 求阶数', tex: '\\dfrac{\\Omega_s}{\\Omega_p}=\\dfrac{' + f5(spec.Ws) + '}{' + f5(spec.Wp) + '}=' + f5(lambdaS) });
    } else if (type === 'highpass') {
      edges = { Wp: spec.Wp, Ws: spec.Ws };
      if (!(spec.Ws < spec.Wp)) throw new Error('高通要求 Ω_s < Ω_p');
      lambdaS = spec.Wp / spec.Ws; Wref = spec.Wp;
      steps.push({ t: '高通 → 归一化低通原型（p = Ω_p/s）', tex: '\\lambda_p=1,\\quad\\lambda_s=\\dfrac{\\Omega_p}{\\Omega_s}=\\dfrac{' + f5(spec.Wp) + '}{' + f5(spec.Ws) + '}=' + f5(lambdaS) });
    } else if (type === 'bandpass') {
      let { Wp1, Wp2, Ws1, Ws2 } = spec;
      if (!(Ws1 < Wp1 && Wp1 < Wp2 && Wp2 < Ws2)) throw new Error('带通要求 Ω_s1 < Ω_p1 < Ω_p2 < Ω_s2');
      const prod = Wp1 * Wp2;
      steps.push({ t: '带通：检查几何对称 Ω_p1Ω_p2 与 Ω_s1Ω_s2', tex: '\\Omega_{p1}\\Omega_{p2}=' + f5(prod) + ',\\quad\\Omega_{s1}\\Omega_{s2}=' + f5(Ws1 * Ws2) });
      if (Math.abs(prod - Ws1 * Ws2) > 1e-9 * prod) {
        // 调整一个阻带边缘使之更严格（课件 4.3 p39–40）
        const cand1 = prod / Ws2;               // 若用它替换 Ω_s1
        if (cand1 > Ws1) { steps.push({ t: '不对称：Ω_p1Ω_p2/Ω_s2 > Ω_s1，把 Ω_s1 改得更严格', tex: "\\Omega_{s1}'=\\dfrac{\\Omega_{p1}\\Omega_{p2}}{\\Omega_{s2}}=" + f5(cand1) }); Ws1 = cand1; }
        else { const c2 = prod / Ws1; steps.push({ t: '不对称：Ω_p1Ω_p2/Ω_s2 ≤ Ω_s1，把 Ω_s2 改得更严格', tex: "\\Omega_{s2}'=\\dfrac{\\Omega_{p1}\\Omega_{p2}}{\\Omega_{s1}}=" + f5(c2) }); Ws2 = c2; }
      }
      B = Wp2 - Wp1; W0sq = Wp1 * Wp2;
      lambdaS = (Ws2 - Ws1) / B;
      edges = { Wp1, Wp2, Ws1, Ws2 };
      steps.push({ t: '带通 → 归一化低通原型', tex: 'B=\\Omega_{p2}-\\Omega_{p1}=' + f5(B) + ',\\ \\Omega_0^2=\\Omega_{p1}\\Omega_{p2}=' + f5(W0sq) + ',\\ \\lambda_s=\\dfrac{\\Omega_{s2}-\\Omega_{s1}}{B}=' + f5(lambdaS) });
    } else if (type === 'bandstop') {
      let { Wp1, Wp2, Ws1, Ws2 } = spec;
      if (!(Wp1 < Ws1 && Ws1 < Ws2 && Ws2 < Wp2)) throw new Error('带阻要求 Ω_p1 < Ω_s1 < Ω_s2 < Ω_p2');
      const prod = Ws1 * Ws2;
      steps.push({ t: '带阻：检查几何对称 Ω_s1Ω_s2 与 Ω_p1Ω_p2', tex: '\\Omega_{s1}\\Omega_{s2}=' + f5(prod) + ',\\quad\\Omega_{p1}\\Omega_{p2}=' + f5(Wp1 * Wp2) });
      if (Math.abs(prod - Wp1 * Wp2) > 1e-9 * prod) {
        const cand1 = prod / Wp2;               // 若用它替换 Ω_p1
        if (cand1 > Wp1) { steps.push({ t: '不对称：Ω_s1Ω_s2/Ω_p2 > Ω_p1，把 Ω_p1 改得更严格', tex: "\\Omega_{p1}'=\\dfrac{\\Omega_{s1}\\Omega_{s2}}{\\Omega_{p2}}=" + f5(cand1) }); Wp1 = cand1; }
        else { const c2 = prod / Wp1; steps.push({ t: '不对称：把 Ω_p2 改得更严格', tex: "\\Omega_{p2}'=\\dfrac{\\Omega_{s1}\\Omega_{s2}}{\\Omega_{p1}}=" + f5(c2) }); Wp2 = c2; }
      }
      B = Wp2 - Wp1; W0sq = Ws1 * Ws2;
      lambdaS = B / (Ws2 - Ws1);
      edges = { Wp1, Wp2, Ws1, Ws2 };
      steps.push({ t: '带阻 → 归一化低通原型', tex: 'B=\\Omega_{p2}-\\Omega_{p1}=' + f5(B) + ',\\ \\Omega_0^2=\\Omega_{s1}\\Omega_{s2}=' + f5(W0sq) + ',\\ \\lambda_s=\\dfrac{B}{\\Omega_{s2}-\\Omega_{s1}}=' + f5(lambdaS) });
    } else throw new Error('未知滤波器类型 ' + type);

    const ord = buttOrder(1, lambdaS, Ap, As);
    const N = ord.N;
    steps.push({ t: '阶数（向上取整）', tex: 'N\\ge\\dfrac{\\lg\\dfrac{10^{0.1A_s}-1}{10^{0.1A_p}-1}}{2\\lg\\lambda_s}=\\dfrac{\\lg\\dfrac{10^{' + f4(0.1 * As) + '}-1}{10^{' + f4(0.1 * Ap) + '}-1}}{2\\lg ' + f5(lambdaS) + '}=' + f5(ord.Nexact) + '\\ \\Rightarrow\\ N=' + N });

    // 3dB 截止（归一化原型 λ_c 的可取范围）
    const lcP = ord.WcPass, lcS = ord.WcStop;   // 以 λ_p = 1 为基准
    let lc;
    const mode = spec.cutoff || 'pass';
    if (mode === 'stop') lc = lcS;
    else if (mode === 'mid') lc = (lcP + lcS) / 2;
    else if (mode === 'custom') lc = type === 'lowpass' ? spec.cutoffValue / Wref : spec.cutoffValue;
    else lc = lcP;
    if (!(lc > 0)) throw new Error('截止频率必须为正');
    if (type === 'lowpass') {
      steps.push({ t: 'Ω_c 可取范围（左：通带恰好满足；右：阻带恰好满足）', tex: '\\Omega_p(10^{0.1A_p}-1)^{-\\frac{1}{2N}}=' + f5(lcP * Wref) + '\\ \\le\\ \\Omega_c\\ \\le\\ \\Omega_s(10^{0.1A_s}-1)^{-\\frac{1}{2N}}=' + f5(lcS * Wref) });
      steps.push({ t: '本次取值', tex: '\\Omega_c=' + f5(lc * Wref) + (mode === 'custom' && (lc < lcP - 1e-12 || lc > lcS + 1e-12) ? '\\quad\\text{（超出范围，指标可能不满足）}' : '') });
    } else {
      steps.push({ t: '原型 3dB 截止 λ_c 可取范围', tex: '(10^{0.1A_p}-1)^{-\\frac{1}{2N}}=' + f5(lcP) + '\\ \\le\\ \\lambda_c\\ \\le\\ \\lambda_s(10^{0.1A_s}-1)^{-\\frac{1}{2N}}=' + f5(lcS) + ',\\quad\\text{取 }\\lambda_c=' + f5(lc) });
    }

    const pk = buttPoles(N);
    steps.push({ t: '归一化原型极点（左半平面 N 个）', tex: 'p_k=e^{j\\left(\\frac{\\pi}{2}+\\frac{(2k+1)\\pi}{2N}\\right)},\\ k=0\\sim ' + (N - 1) });
    const protoDen = P.realPart(P.fromRoots(pk), 1e-9);
    steps.push({ t: '归一化原型 H(p)', tex: 'H(p)=\\dfrac{1}{' + polyTeX(protoDen, 'p') + '}' });

    // 原型（λ_c 去归一化后）：H_LP(p) = λ_c^N / Π(p − λ_c p_k)
    const Pk = pk.map(p => C.scale(p, lc));
    // v1.0.1（一致性检查）：高通、带通、带阻先做 p → p/λ_c 的去归一化，再做频率变换；推导中写出这一步
    const lcStep = () => ({ t: '按 λ_c 去归一化 p → p/λ_c（λ_c=' + f5(lc) + '）', tex: 'H_{LP}(p)=H\\!\\left(\\tfrac{p}{\\lambda_c}\\right)=\\dfrac{\\lambda_c^N}{\\prod_k(p-\\lambda_c p_k)},\\quad \\lambda_c=' + f5(lc) });
    const Kp = Math.pow(lc, N);
    let z = [], p = [], k = 1;
    if (type === 'lowpass') {
      const Wc = lc * Wref;
      p = pk.map(q => C.scale(q, Wc)); k = Math.pow(Wc, N);
      steps.push({ t: '去归一化 p = s/Ω_c', tex: 'H_a(s)=\\dfrac{\\Omega_c^N}{\\prod_k(s-\\Omega_c p_k)}' });
    } else if (type === 'highpass') {
      if (Math.abs(lc - 1) > 1e-12) steps.push(lcStep());
      const Wp = edges.Wp;
      z = new Array(N).fill(0).map(() => C.c(0, 0));
      p = Pk.map(q => C.div(C.c(Wp, 0), q));
      let prodNeg = C.c(1, 0); Pk.forEach(q => { prodNeg = C.mul(prodNeg, C.neg(q)); });
      k = C.div(C.c(Kp, 0), prodNeg).re;
      steps.push({ t: '代换 p = Ω_p/s 得高通', tex: 'H_a(s)=H_{LP}(p)\\big|_{p=\\frac{' + f5(Wp) + '}{s}}' });
    } else if (type === 'bandpass') {
      if (Math.abs(lc - 1) > 1e-12) steps.push(lcStep());
      z = new Array(N).fill(0).map(() => C.c(0, 0));
      Pk.forEach(q => { quadRoots(C.scale(q, -B), C.c(W0sq, 0)).forEach(r => p.push(r)); });
      k = Kp * Math.pow(B, N);
      steps.push({ t: '代换 p = (s² + Ω_0²)/(B s) 得带通（阶数翻倍为 2N）', tex: 'H_a(s)=H_{LP}(p)\\big|_{p=\\frac{s^2+' + f5(W0sq) + '}{' + f5(B) + 's}}' });
    } else {
      if (Math.abs(lc - 1) > 1e-12) steps.push(lcStep());
      for (let i = 0; i < N; i++) { z.push(C.c(0, Math.sqrt(W0sq))); z.push(C.c(0, -Math.sqrt(W0sq))); }
      Pk.forEach(q => { quadRoots(C.neg(C.div(C.c(B, 0), q)), C.c(W0sq, 0)).forEach(r => p.push(r)); });
      let prodNeg = C.c(1, 0); Pk.forEach(q => { prodNeg = C.mul(prodNeg, C.neg(q)); });
      k = C.div(C.c(Kp, 0), prodNeg).re;
      steps.push({ t: '代换 p = B s/(s² + Ω_0²) 得带阻（阶数翻倍为 2N）', tex: 'H_a(s)=H_{LP}(p)\\big|_{p=\\frac{' + f5(B) + 's}{s^2+' + f5(W0sq) + '}}' });
    }
    p = P.cleanRealRoots(p);
    const poly = zpkToPoly(z, p, k);
    steps.push({ t: '模拟系统函数（展开）', tex: 'H_a(s)=\\dfrac{' + polyTeX(poly.num, 's') + '}{' + polyTeX(poly.den, 's') + '}' });
    return { zpk: { z, p, k }, poly, N, Nexact: ord.Nexact, lambdaS, lambdaC: lc, lcRange: [lcP, lcS],
      Wc: type === 'lowpass' ? lc * Wref : null, WcRange: type === 'lowpass' ? [lcP * Wref, lcS * Wref] : null,
      protoPoles: pk, protoDen, steps, edges, B, W0sq };
  }

  /** 冲激响应不变法：H(z) = T Σ A_i/(1 − e^{s_i T} z^{-1})，要求严格真分式、单极点 */
  function impulseInvariance(zpk, T) {
    const { z, p, k } = zpk;
    if (z.length >= p.length) throw new Error('冲激响应不变法要求 H_a(s) 为严格真分式（零点数 < 极点数）');
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      if (C.abs(C.sub(p[i], p[j])) < 1e-9 * Math.max(1, C.abs(p[i]))) throw new Error('存在重极点，本实现只处理单阶极点');
    }
    // 留数 A_i = k Π(s_i − z_j)/Π_{l≠i}(s_i − s_l)
    const A = p.map((si, i) => {
      let num = C.c(k, 0), den = C.c(1, 0);
      z.forEach(q => { num = C.mul(num, C.sub(si, q)); });
      p.forEach((sl, l) => { if (l !== i) den = C.mul(den, C.sub(si, sl)); });
      return C.div(num, den);
    });
    const zp = p.map(si => C.exp(C.scale(si, T)));       // 数字极点 e^{s_i T}
    const a = P.fromRoots(zp);
    let b = [C.c(0, 0)];
    A.forEach((Ai, i) => {
      const others = zp.filter((_, l) => l !== i);
      const term = P.fromRoots(others).map(v => C.scale(C.mul(v, Ai), T));
      // 对齐长度（升幂 z^{-1}，左对齐）
      const n = Math.max(b.length, term.length);
      const nb = [];
      for (let t = 0; t < n; t++) nb.push(C.add(b[t] || C.c(0, 0), term[t] || C.c(0, 0)));
      b = nb;
    });
    const bR = realWithResidue(b), aR = realWithResidue(a);
    return { b: bR.vals, a: aR.vals, imagResidue: Math.max(bR.ratio, aR.ratio), residues: A, poles: p, zpoles: zp,
      // v1.0.1：保留部分分式结构，频响与指标验证按 T·Σ A_i/(1 − e^{s_iT}e^{−jω}) 计算（高阶时比展开系数准确得多）
      struct: { kind: 'pf', T, residues: A, zpoles: zp } };
  }

  /** 双线性变换（zpk 形式）：z = (c + s)/(c − s)，c = 2/T；多出的零点落在 z = −1 */
  function bilinear(zpk, T) {
    const c = 2 / T;
    const cc = C.c(c, 0);
    const zd = zpk.z.map(q => C.div(C.add(cc, q), C.sub(cc, q)));
    const pd = zpk.p.map(q => C.div(C.add(cc, q), C.sub(cc, q)));
    let g = C.c(zpk.k, 0);
    zpk.z.forEach(q => { g = C.mul(g, C.sub(cc, q)); });
    zpk.p.forEach(q => { g = C.div(g, C.sub(cc, q)); });
    for (let i = zpk.z.length; i < zpk.p.length; i++) zd.push(C.c(-1, 0));
    const b = P.realPart(P.fromRoots(zd).map(v => C.mul(v, g)), 1e-7);
    const a = P.realPart(P.fromRoots(pd), 1e-7);
    // v1.0.1：保留零极点结构，频响与指标验证按 g·Π(1 − z_i e^{−jω})/Π(1 − p_i e^{−jω}) 计算
    return { b, a, zeros: P.cleanRealRoots(zd), poles: P.cleanRealRoots(pd), gain: g.re, struct: { kind: 'zpk', zeros: zd, poles: pd, gain: g } };
  }


  /** 指标判定的 dB 容限（v1.0.1：由 1e-9 改为 1e-6，避开浮点舍入造成的“差 4e-9 dB 判不满足”；仍远小于显示精度） */
  const TOL_DB = 1e-6;

  /**
   * 数字滤波器的频率响应 H(e^{jω})（v1.0.1，一致性检查）：
   *   双线性：g·Π(1 − z_i e^{−jω}) / Π(1 − p_i e^{−jω})；冲激响应不变：T·Σ A_i/(1 − e^{s_iT}e^{−jω})。
   * 高阶时展开成 b、a 多项式再求值会严重损失精度（20 阶时可差几 dB），所以绘图与指标验证都用结构形式；
   * 没有结构信息时退回 b/a 多项式求值。
   */
  function digitalFreq(dig, om) {
    const st = dig && dig.struct;
    if (!st) return P.freqz(dig.b, dig.a, om);
    return om.map(w => {
      const e = C.expj(-w);                    // e^{−jω}
      if (st.kind === 'zpk') {
        let H = C.from(st.gain);
        st.zeros.forEach(q => { H = C.mul(H, C.sub(C.c(1, 0), C.mul(q, e))); });
        st.poles.forEach(q => { H = C.div(H, C.sub(C.c(1, 0), C.mul(q, e))); });
        return H;
      }
      let H = C.c(0, 0);
      st.residues.forEach((A, i) => { H = C.add(H, C.div(A, C.sub(C.c(1, 0), C.mul(st.zpoles[i], e)))); });
      return C.scale(H, st.T);
    });
  }
  /** 展开系数 b、a 与结构形式的频响差（dB），用于提示“高阶时展开系数不宜直接实现” */
  function coefConsistency(dig) {
    if (!dig.struct) return { maxDb: 0 };
    const om = []; for (let i = 0; i <= 64; i++) om.push(Math.PI * i / 64);
    const A = P.freqz(dig.b, dig.a, om), B = digitalFreq(dig, om);
    let mx = 0;
    B.forEach((h, i) => { const m = C.abs(h); if (m > 1e-3) mx = Math.max(mx, Math.abs(20 * Math.log10(Math.max(C.abs(A[i]), 1e-300) / m))); });
    return { maxDb: mx };
  }
  /**
   * 冲激响应不变法展开后的系数理论上是实数；高阶时舍入误差会留下虚部残差。
   * 取实部，并返回“最大虚部 / 最大系数”的比值，供界面提示“展开系数精度不足”（不是用户输入错误）。
   * 频响与指标验证用部分分式结构计算，不受这一残差影响。
   */
  function realWithResidue(c) {
    const mx = Math.max(...c.map(z => C.abs(C.from(z))), 1e-300);
    let ratio = 0;
    c.forEach(z => { ratio = Math.max(ratio, Math.abs(C.from(z).im) / mx); });
    return { vals: c.map(z => C.from(z).re), ratio };
  }
  /**
   * 测量数字滤波器指标：在每个通带/阻带上用细网格求 |H| 的最小/最大值。
   * bands: {pass:[[w1,w2],…], stop:[[w1,w2],…]}（弧度）
   * 返回两种口径：绝对（以 1 为基准）与相对（以通带最大值为基准）。
   */
  function measure(b, a, bands, npts, dig) {
    const n = npts || 4001;
    const resp = (om) => (dig ? digitalFreq(dig, om) : P.freqz(b, a, om));
    let pmin = Infinity, pmax = 0, smax = 0, wAtPmin = 0, wAtSmax = 0;
    bands.pass.forEach(([w1, w2]) => {
      const om = []; for (let i = 0; i < n; i++) om.push(w1 + (w2 - w1) * i / (n - 1));
      resp(om).forEach((H, i) => { const m = C.abs(H); if (m < pmin) { pmin = m; wAtPmin = om[i]; } if (m > pmax) pmax = m; });
    });
    bands.stop.forEach(([w1, w2]) => {
      const om = []; for (let i = 0; i < n; i++) om.push(w1 + (w2 - w1) * i / (n - 1));
      resp(om).forEach((H, i) => { const m = C.abs(H); if (m > smax) { smax = m; wAtSmax = om[i]; } });
    });
    return {
      passLoss: -20 * Math.log10(pmin), passLossRel: 20 * Math.log10(pmax / pmin),
      stopAtt: -20 * Math.log10(smax), stopAttRel: 20 * Math.log10(pmax / smax),
      pmin, pmax, smax, wAtPmin, wAtSmax
    };
  }

  /**
   * 完整数字 IIR 设计（巴特沃思）。
   * @param {object} d {method:'impinv'|'bilinear', type, T, Ap, As, cutoff, cutoffValue,
   *                    wp, ws（低通/高通，弧度）或 wp1,wp2,ws1,ws2（带通/带阻）}
   */
  function designDigital(d) {
    const { method, type } = d;
    const T = d.T || 1;
    if (method === 'impinv' && (type === 'highpass' || type === 'bandstop')) {
      throw new Error('冲激响应不变法不能设计高通、带阻：模拟高通/带阻在高频不衰减，按 2π/T 周期延拓后严重混叠（课件 4.4 p28–29）');
    }
    const map = method === 'bilinear' ? (w) => (2 / T) * Math.tan(w / 2) : (w) => w / T;
    const mapTeX = method === 'bilinear' ? '\\Omega=\\dfrac{2}{T}\\tan\\dfrac{\\omega}{2}' : '\\Omega=\\dfrac{\\omega}{T}';
    const steps = [];
    let spec, bands;
    const two = (type === 'bandpass' || type === 'bandstop');
    if (!two) {
      const Wp = map(d.wp), Ws = map(d.ws);
      steps.push({ t: (method === 'bilinear' ? '预畸变' : '线性映射') + '：数字边缘 → 模拟边缘（T=' + f4(T) + '）', tex: mapTeX + ':\\ \\Omega_p=' + f5(Wp) + ',\\ \\Omega_s=' + f5(Ws) });
      spec = { type, Wp, Ws, Ap: d.Ap, As: d.As, cutoff: d.cutoff, cutoffValue: d.cutoffValue };
      bands = type === 'lowpass' ? { pass: [[0, d.wp]], stop: [[d.ws, Math.PI]] } : { pass: [[d.wp, Math.PI]], stop: [[0, d.ws]] };
    } else {
      const e = { Wp1: map(d.wp1), Wp2: map(d.wp2), Ws1: map(d.ws1), Ws2: map(d.ws2) };
      steps.push({ t: (method === 'bilinear' ? '预畸变' : '线性映射') + '：四个数字边缘 → 模拟边缘', tex: mapTeX + ':\\ \\Omega_{p1}=' + f5(e.Wp1) + ',\\ \\Omega_{p2}=' + f5(e.Wp2) + ',\\ \\Omega_{s1}=' + f5(e.Ws1) + ',\\ \\Omega_{s2}=' + f5(e.Ws2) });
      spec = Object.assign({ type, Ap: d.Ap, As: d.As, cutoff: d.cutoff, cutoffValue: d.cutoffValue }, e);
      bands = type === 'bandpass'
        ? { pass: [[d.wp1, d.wp2]], stop: [[0, d.ws1], [d.ws2, Math.PI]] }
        : { pass: [[0, d.wp1], [d.wp2, Math.PI]], stop: [[d.ws1, d.ws2]] };
    }
    const an = analogButter(spec);
    an.steps.forEach(s => steps.push(s));
    let dig;
    if (method === 'bilinear') {
      dig = bilinear(an.zpk, T);
      steps.push({ t: '双线性变换', tex: 'H(z)=H_a(s)\\big|_{s=\\frac{2}{T}\\cdot\\frac{1-z^{-1}}{1+z^{-1}}}' });
    } else {
      dig = impulseInvariance(an.zpk, T);
      steps.push({ t: '部分分式后逐项映射（系数 A_i 不变，极点 s_i → e^{s_i T}）', tex: 'H(z)=T\\sum_i\\dfrac{A_i}{1-e^{s_iT}z^{-1}}' });
      dig.zeros = zerosOfB(dig.b, dig.a.length);
      dig.poles = P.cleanRealRoots(dig.zpoles);
    }
    steps.push({ t: '数字系统函数', tex: 'H(z)=\\dfrac{' + polyTeX(dig.b, 'z', true) + '}{' + polyTeX(dig.a, 'z', true) + '}' });
    const meas = measure(dig.b, dig.a, bands, null, dig);
    dig.coefCheck = coefConsistency(dig);
    const okAbs = meas.passLoss <= d.Ap + TOL_DB && meas.stopAtt >= d.As - TOL_DB;
    const okRel = meas.passLossRel <= d.Ap + TOL_DB && meas.stopAttRel >= d.As - TOL_DB;
    return { analog: an, digital: dig, steps, bands, meas, ok: okAbs && okRel, okAbs, okRel, T, method, type };
  }

  /**
   * 多项式 TeX：s/p 用降幂，z 用 z^{-1} 升幂（zinv=true）。
   * 例：polyTeX([1, 2.6131, 3.4142, 2.6131, 1], 'p') → p^4+2.6131p^3+…
   */
  function polyTeX(c, v, zinv) {
    const n = c.length - 1;
    let s = '';
    c.forEach((cf, i) => {
      const val = typeof cf === 'number' ? cf : cf.re;
      if (Math.abs(val) < 1e-12) return;
      const pw = zinv ? i : n - i;
      let mono = '';
      if (zinv) mono = pw === 0 ? '' : (pw === 1 ? 'z^{-1}' : 'z^{-' + pw + '}');
      else mono = pw === 0 ? '' : (pw === 1 ? v : v + '^{' + pw + '}');
      // 很大/很小的系数写成 a×10^{k}（避免 TeX 中出现 1.8e+9 这种写法）
      let num = C.fmtNum(Math.abs(val), 5).replace(/^(-?[\d.]+)e([+-]?)(\d+)$/, (m0, a, sg, k) => a + '\\times10^{' + (sg === '-' ? '-' : '') + k + '}');
      if (mono && num === '1') num = '';
      if (num === '0' && mono) num = C.fmtNum(Math.abs(val), 8);
      const sign = val < 0 ? '-' : (s ? '+' : '');
      s += sign + num + mono;
    });
    return s || '0';
  }

  DSP.iir = { digitalFreq, TOL_DB, zerosOfB, buttOrder, buttPoles, analogButter, impulseInvariance, bilinear, measure, designDigital, zpkFreqs, zpkToPoly, polyTeX };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
