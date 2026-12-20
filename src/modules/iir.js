/**
 * DSP Studio · 模块八：模拟滤波器与 IIR 设计
 * ------------------------------------------------------------
 * 两种模式：
 *  ① 指标设计：数字指标 → (预畸变/线性映射) → 模拟指标 → 频率变换到归一化低通 → 巴特沃思阶数与 Ωc(λc) 范围
 *     → 原型极点 → 去归一化/频率变换 → 冲激响应不变法或双线性变换 → H(z) → 实测验证指标（绝对与相对两种口径）。
 *  ② 给定 H_a(s) 变换：输入模拟系统函数，按冲激响应不变或双线性得到 H(z)（模拟卷 B 七1、A 七 题型）。
 * 图：模拟幅频（含指标框）、s 平面、频率映射曲线、数字幅频（含指标框）、z 平面；底部逐行推导。
 * 数学全部来自 DSP.iir / DSP.poly（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const PI = Math.PI;
  const f = (v, d) => C.fmtNum(v, d == null ? 5 : d);
  const TYPES = { lowpass: '低通', highpass: '高通', bandpass: '带通', bandstop: '带阻' };

  const DEFAULTS = { mode: 'design', method: 'impinv', type: 'lowpass', T: 1, wp: 0.2, ws: 0.5, wp1: 0.4, wp2: 0.6, ws1: 0.25, ws2: 0.8, Ap: 1, As: 20,
    cutoff: 'custom', cutoffValue: 0.8, num: '3', den: '1, 5, 4', dB: true };
  const PRESETS = [
    { name: '模拟卷 B 七2（冲激不变）', desc: '原创模拟卷B 七2：ωp=0.2π 衰减≤1 dB，ωs=0.5π 衰减≥20 dB，T=1，冲激响应不变 + 巴特沃思；知识库推荐 Ωc=0.8 rad/s', p: { mode: 'design', method: 'impinv', type: 'lowpass', T: 1, wp: 0.2, ws: 0.5, Ap: 1, As: 20, cutoff: 'custom', cutoffValue: 0.8 } },
    { name: '同指标改用双线性', desc: '同 B 七2 指标，双线性变换（T=1），Ωc 取通带恰好满足', p: { mode: 'design', method: 'bilinear', type: 'lowpass', T: 1, wp: 0.2, ws: 0.5, Ap: 1, As: 20, cutoff: 'pass' } },
    { name: '双线性低通 fs=500 Hz', desc: '知识库 IIR 设计例 3：3 dB 截止 0.2π，0.5π～π 衰减≥15 dB，fs=500 Hz（T=1/500），Ωc=Ωp', p: { mode: 'design', method: 'bilinear', type: 'lowpass', T: 0.002, wp: 0.2, ws: 0.5, Ap: 3, As: 15, cutoff: 'pass' } },
    { name: '课件 4.6 例1 带阻', desc: '知识库 IIR 设计例 7（课件 4.6 例1）：fs=20 kHz，阻带 3～4 kHz ≥15 dB，通带边 2、5 kHz 3 dB，双线性，λc=1', p: { mode: 'design', method: 'bilinear', type: 'bandstop', T: 0.00005, wp1: 0.2, wp2: 0.5, ws1: 0.3, ws2: 0.4, Ap: 3, As: 15, cutoff: 'custom', cutoffValue: 1 } },
    { name: '高通（双线性）', desc: '软件自拟：ωs=0.35π ≥30 dB，ωp=0.6π ≤1 dB', p: { mode: 'design', method: 'bilinear', type: 'highpass', T: 1, wp: 0.6, ws: 0.35, Ap: 1, As: 30, cutoff: 'pass' } },
    { name: '带通（双线性）', desc: '软件自拟：通带 0.4π～0.6π ≤1 dB，阻带 ≤0.25π、≥0.8π ≥25 dB', p: { mode: 'design', method: 'bilinear', type: 'bandpass', T: 1, wp1: 0.4, wp2: 0.6, ws1: 0.25, ws2: 0.8, Ap: 1, As: 25, cutoff: 'pass' } },
    { name: '模拟卷 B 七1：3/((s+1)(s+4))', desc: '原创模拟卷B 七1：冲激响应不变法，T=0.5', p: { mode: 'transform', method: 'impinv', num: '3', den: '1, 5, 4', T: 0.5 } },
    { name: '模拟卷 A 七：一阶双线性', desc: '原创模拟卷A 七：Ha(s)=Ωc/(s+Ωc)，T=2，ωc=0.4π ⇒ Ωc=tan(0.2π)', p: { mode: 'transform', method: 'bilinear', num: 'tan(0.2*pi)', den: '1, tan(0.2*pi)', T: 2 } },
    { name: '课件 4.5 例2(2)', desc: '知识库：Ha(s)=1/(2s²+3s+1)，T=2，可切换两种方法对照', p: { mode: 'transform', method: 'bilinear', num: '1', den: '2, 3, 1', T: 2 } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let R = null, cur = 0;

    // ---------- 中间 ----------
    const cells = K.grid(lab.center, { cols: '1.2fr 1fr 1fr', rows: '1fr 1fr', areas: ['a s m', 'd d z'], cells: [{ id: 'a', area: 'a' }, { id: 's', area: 's' }, { id: 'm', area: 'm' }, { id: 'd', area: 'd' }, { id: 'z', area: 'z' }] });
    const pA = K.plot(cells.a, { title: '模拟幅频 |Ha(jΩ)|', xLabel: 'Ω (rad/s)', xName: 'Ω', labelsTopPad: true, exportName: 'IIR_模拟幅频', compact: true });
    const pS = K.plot(cells.s, { title: 's 平面', equal: true, zoom: 'xy', xName: 'σ', yName: 'jΩ', xLabel: 'σ', yLabel: 'jΩ', exportName: 'IIR_s平面', compact: true });
    const pM = K.plot(cells.m, { title: '频率映射', xLabel: 'ω (rad)', xPi: true, xName: 'ω', yName: 'Ω', yLabel: 'Ω', exportName: 'IIR_频率映射', compact: true });
    const pD = K.plot(cells.d, { title: '数字幅频 |H(e^jω)|', xLabel: 'ω (rad)', xPi: true, xName: 'ω', labelsTopPad: true, exportName: 'IIR_数字幅频' });
    const pZ = K.plot(cells.z, { title: 'z 平面', equal: true, zoom: 'xy', xName: 'Re', yName: 'Im', exportName: 'IIR_z平面', compact: true });

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);
    const pSet = w.panel('设计方式');
    const modeSeg = w.seg(null, [{ value: 'design', label: '按指标设计' }, { value: 'transform', label: '给定 Ha(s) 变换' }], P.mode, (v) => { P.mode = v; syncVis(); recompute(); });
    const methSeg = w.seg('模数映射方法', [{ value: 'impinv', label: '冲激响应不变' }, { value: 'bilinear', label: '双线性变换' }], P.method, (v) => { P.method = v; recompute(); });
    const tN = w.num('采样间隔 T', { value: P.T, min: 1e-7, max: 100, step: 0.1, unit: 's', onChange: (v) => { P.T = v; recompute(); } });
    const dbT = w.toggle('幅度用 dB 显示', P.dB, (v) => { P.dB = v; api.store.set('params', P); draw(); });
    [modeSeg.el, methSeg.el, tN.el, dbT.el].forEach(e => pSet.body.appendChild(e));
    side.appendChild(pSet.el);

    const pSpec = w.panel('数字指标（频率以 π 为单位）');
    const typeSel = w.select('滤波器类型', Object.keys(TYPES).map(k => ({ value: k, label: TYPES[k] })), P.type, (v) => { P.type = v; syncVis(); recompute(); });
    const n = (label, key, opt) => w.num(label, Object.assign({ value: P[key], min: 0, max: 1, step: 0.01, unit: '×π', onChange: (v) => { P[key] = v; recompute(); } }, opt || {}));
    const wpN = n('通带边缘 ωp', 'wp'), wsN = n('阻带边缘 ωs', 'ws');
    const wp1N = n('ωp1', 'wp1'), wp2N = n('ωp2', 'wp2'), ws1N = n('ωs1', 'ws1'), ws2N = n('ωs2', 'ws2');
    const apN = w.num('通带最大衰减 Ap', { value: P.Ap, min: 0.001, max: 20, step: 0.1, unit: 'dB', onChange: (v) => { P.Ap = v; recompute(); } });
    const asN = w.num('阻带最小衰减 As', { value: P.As, min: 1, max: 150, step: 1, unit: 'dB', onChange: (v) => { P.As = v; recompute(); } });
    const cutSel = w.select('截止频率选取', [{ value: 'pass', label: '通带恰好满足（下界）' }, { value: 'stop', label: '阻带恰好满足（上界）' }, { value: 'mid', label: '取范围中点' }, { value: 'custom', label: '自定义' }], P.cutoff, (v) => { P.cutoff = v; syncVis(); recompute(); });
    const cvN = w.num('自定义值', { value: P.cutoffValue, min: 1e-9, max: 1e9, step: 0.01, onChange: (v) => { P.cutoffValue = v; recompute(); } });
    const oneBox = h('div', { class: 'row2' }, [wpN.el, wsN.el]);
    const twoBox = h('div', {}, [h('div', { class: 'row2' }, [wp1N.el, wp2N.el]), h('div', { class: 'row2' }, [ws1N.el, ws2N.el])]);
    [typeSel.el, oneBox, twoBox, h('div', { class: 'row2' }, [apN.el, asN.el]), cutSel.el, cvN.el].forEach(e => pSpec.body.appendChild(e));
    side.appendChild(pSpec.el);

    const pTr = w.panel('模拟系统函数 Ha(s)（s 的降幂系数）');
    const numIn = w.text('分子系数', P.num, (v) => { P.num = v; recompute(); }, { validate: K.validator(K.parseReal) });
    const denIn = w.text('分母系数', P.den, (v) => { P.den = v; recompute(); }, { validate: K.validator(K.parseReal) });
    [numIn.el, denIn.el, K.note('例：3/((s+1)(s+4)) 输入分子 3、分母 1, 5, 4；系数可写表达式，如 tan(0.2*pi)。')].forEach(e => pTr.body.appendChild(e));
    side.appendChild(pTr.el);

    const pRes = w.panel('结果与验证');
    const resKv = w.kv([]);
    const verdict = h('div', { class: 'note', style: { marginTop: '6px' } });
    pRes.body.appendChild(resKv.el); pRes.body.appendChild(verdict);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 2, interval: 1500, onStep: (i) => { cur = i; showSteps(); }, labels: (i) => (R && R.steps[i] ? R.steps[i].t : '') });
    const tabs = w.tabs([{ id: 'steps', title: '逐行推导' }, { id: 'ver', title: '指标验证' }, { id: 'coef', title: '系数与零极点' }, { id: 'why', title: '方法对比' }]);
    lab.bottom.appendChild(player.el); lab.bottom.appendChild(tabs.el);
    const stepBox = h('div', { class: 'tbl-wrap' }); tabs.panes.steps.appendChild(stepBox);
    const verBox = h('div', { class: 'tbl-wrap' }); tabs.panes.ver.appendChild(verBox);
    const coefBox = h('div', { class: 'tbl-wrap' }); tabs.panes.coef.appendChild(coefBox);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(COMPARE) + '</div>';

    function syncVis() {
      const des = P.mode === 'design';
      pSpec.el.style.display = des ? '' : 'none';
      pTr.el.style.display = des ? 'none' : '';
      const two = P.type === 'bandpass' || P.type === 'bandstop';
      oneBox.style.display = two ? 'none' : '';
      twoBox.style.display = two ? '' : 'none';
      cvN.el.style.display = P.cutoff === 'custom' ? '' : 'none';
      cvN.el.querySelector('.fld-label').innerHTML = P.type === 'lowpass' ? '自定义 Ωc（rad/s）' : '自定义 λc（归一化原型的 3dB 频率）';
    }

    // ---------- 计算 ----------
    function recompute() {
      R = null;
      try { R = P.mode === 'design' ? design() : transform(); }
      catch (e) { R = { error: e.message, steps: [{ t: '无法设计', tex: '\\text{' + e.message.replace(/[{}\\]/g, '') + '}' }] }; }
      api.store.set('params', P);
      player.setCount(R.steps.length);
      cur = R.steps.length - 1; player.go(cur, true);
      draw(); showSteps(); updateSide();
    }
    function design() {
      const d = { method: P.method, type: P.type, T: P.T, Ap: P.Ap, As: P.As, cutoff: P.cutoff, cutoffValue: P.cutoffValue };
      if (P.type === 'lowpass' || P.type === 'highpass') { d.wp = P.wp * PI; d.ws = P.ws * PI; }
      else { d.wp1 = P.wp1 * PI; d.wp2 = P.wp2 * PI; d.ws1 = P.ws1 * PI; d.ws2 = P.ws2 * PI; }
      const r = DSP.iir.designDigital(d);
      const steps = r.steps.slice();
      // 指标验证（逐行）
      const m = r.meas;
      steps.push({ t: '验证通带（实测最大衰减）', tex: '\\max_{\\omega\\in\\text{通带}}\\left(-20\\lg|H(e^{j\\omega})|\\right)=' + f(m.passLoss, 4) + '\\text{ dB}' + (m.passLoss <= P.Ap + TOL ? '\\le' : '>') + f(P.Ap, 4) + '\\text{ dB}\\ ' + (m.passLoss <= P.Ap + TOL ? '\\checkmark' : '\\times') });
      steps.push({ t: '验证阻带（实测最小衰减）', tex: '\\min_{\\omega\\in\\text{阻带}}\\left(-20\\lg|H(e^{j\\omega})|\\right)=' + f(m.stopAtt, 4) + '\\text{ dB}' + (m.stopAtt >= P.As - TOL ? '\\ge' : '<') + f(P.As, 4) + '\\text{ dB}\\ ' + (m.stopAtt >= P.As - TOL ? '\\checkmark' : '\\times') });
      return Object.assign(r, { steps, kind: 'design', zpkA: r.analog.zpk, zD: r.digital.zeros || [], pD: r.digital.poles || [] });
    }
    function transform() {
      const num = K.parseReal(P.num).values, den = K.parseReal(P.den).values;
      while (num.length > 1 && num[0] === 0) num.shift();
      while (den.length > 1 && den[0] === 0) den.shift();
      if (!den.length || den[0] === 0) throw new Error('分母首项不能为 0');
      const zA = num.length > 1 ? DSP.poly.cleanRealRoots(DSP.poly.roots(num)) : [];
      const pA = den.length > 1 ? DSP.poly.cleanRealRoots(DSP.poly.roots(den)) : [];
      const k = num[0] / den[0];
      const zpk = { z: zA, p: pA, k };
      const T = P.T;
      const steps = [{ t: '模拟系统函数', tex: 'H_a(s)=\\dfrac{' + DSP.iir.polyTeX(num, 's') + '}{' + DSP.iir.polyTeX(den, 's') + '}' }];
      steps.push({ t: '零极点', tex: '\\text{极点 } s_i=' + (pA.length ? pA.map(q => C.fmt(q, 5)).join(',\\ ') : '\\text{无}') + (zA.length ? ';\\ \\text{零点 }' + zA.map(q => C.fmt(q, 5)).join(',\\ ') : '') });
      let dig;
      if (P.method === 'impinv') {
        dig = DSP.iir.impulseInvariance(zpk, T);
        steps.push({ t: '部分分式（留数）', tex: 'H_a(s)=\\sum_i\\dfrac{A_i}{s-s_i},\\quad ' + dig.residues.map((A, i) => 'A_{' + (i + 1) + '}=' + C.fmt(A, 5)).join(',\\ ') });
        steps.push({ t: '逐项映射 s_i → e^{s_i T}（T=' + f(T, 5) + '）', tex: dig.residues.map((A, i) => 'e^{s_{' + (i + 1) + '}T}=' + C.fmt(C.exp(C.scale(pA[i], T)), 5)).join(',\\ ') });
        steps.push({ t: '冲激响应不变法', tex: 'H(z)=T\\sum_i\\dfrac{A_i}{1-e^{s_iT}z^{-1}}=' + dig.residues.map((A, i) => '\\dfrac{' + C.fmt(C.scale(A, T), 5) + '}{1-(' + C.fmt(C.exp(C.scale(pA[i], T)), 5) + ')z^{-1}}').join('+') });
        dig.zeros = DSP.iir.zerosOfB(dig.b, dig.a.length);
        dig.poles = DSP.poly.cleanRealRoots(dig.zpoles);
      } else {
        dig = DSP.iir.bilinear(zpk, T);
        steps.push({ t: '双线性代换（T=' + f(T, 5) + '）', tex: 's=\\dfrac{2}{T}\\cdot\\dfrac{1-z^{-1}}{1+z^{-1}}=' + f(2 / T, 5) + '\\cdot\\dfrac{1-z^{-1}}{1+z^{-1}}' });
        steps.push({ t: '零极点映射 z=(2/T+s)/(2/T−s)', tex: '\\text{极点 }' + dig.poles.map(q => C.fmt(q, 5)).join(',\\ ') + (dig.zeros.length ? ';\\ \\text{零点 }' + dig.zeros.map(q => C.fmt(q, 5)).join(',\\ ') : '') });
      }
      steps.push({ t: '数字系统函数（合并为有理式）', tex: 'H(z)=\\dfrac{' + DSP.iir.polyTeX(dig.b, 'z', true) + '}{' + DSP.iir.polyTeX(dig.a, 'z', true) + '}' });
      const H0 = DSP.iir.digitalFreq(dig, [0])[0], Ha0 = DSP.iir.zpkFreqs(zA, pA, k, [0])[0];
      steps.push({ t: '检查直流增益', tex: 'H(e^{j0})=' + C.fmt(H0, 5) + ',\\quad H_a(j0)=' + C.fmt(Ha0, 5) + (P.method === 'bilinear' ? '\\ (\\text{双线性保持 }\\omega=0\\leftrightarrow\\Omega=0)' : '\\ (\\text{冲激不变：}H(e^{j0})\\approx H_a(j0)\\text{ 仅在混叠很小时成立})') });
      return { kind: 'transform', steps, zpkA: zpk, digital: dig, zD: dig.zeros || [], pD: dig.poles || [], num, den, T };
    }

    // ---------- 绘图 ----------
    function draw() {
      if (!R || R.error) { [pA, pS, pM, pD, pZ].forEach(p => p.setSeries([])); return; }
      const T = P.T, zpk = R.zpkA, dig = R.digital;
      const des = R.kind === 'design';
      // 模拟幅频
      let Wmax;
      if (des) { const e = R.analog.edges; const vals = Object.values(e).filter(Number.isFinite); Wmax = Math.max(...vals) * 2; }
      else Wmax = Math.max(1, ...zpk.p.map(C.abs), ...zpk.z.map(C.abs)) * 4;
      if (P.method === 'impinv') Wmax = Math.max(Wmax, PI / T * 1.2);
      const Ws = K.linspace(0, Wmax, 800);
      const Ha = DSP.iir.zpkFreqs(zpk.z, zpk.p, zpk.k, Ws).map(C.abs);
      const toY = (m) => (P.dB ? K.db(m, 1e-6) : m);
      const sA = [{ type: 'line', x: Ws, y: Ha.map(toY), color: 'var(--c-x)', name: '|Ha(jΩ)|' }];
      if (des) masks(sA, R.analog.edges, P.type, true);
      if (P.method === 'impinv') sA.push({ type: 'vline', x: PI / T, color: 'var(--warn)', label: 'π/T（折叠频率）' });
      pA.setOptions({ xDomain: [0, Wmax], yDomain: P.dB ? [-Math.max(60, (P.As || 20) + 25), 5] : [0, 1.15], yLabel: P.dB ? 'dB' : '', title: '模拟幅频 |Ha(jΩ)|' + (des ? '（N=' + R.analog.N + '）' : '') }).setSeries(sA);
      // s 平面
      const sp = zpk.p, sz = zpk.z;
      const lim = Math.max(0.5, ...sp.map(C.abs), ...sz.map(C.abs)) * 1.3;
      const sS = [{ type: 'vline', x: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.8 }, { type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 }, { type: 'xband', x0: -lim * 3, x1: 0, color: 'var(--c-y)', opacity: 0.05, label: '左半平面（稳定）' }];
      if (des && P.type === 'lowpass') sS.push({ type: 'circle', cx: 0, cy: 0, r: R.analog.Wc, color: 'var(--c-w)', dash: '4 3', width: 1 });
      sS.push({ type: 'points', x: sz.map(q => q.re), y: sz.map(q => q.im), symbol: 'o', r: 5, color: 'var(--c-zero)', name: '零点' });
      sS.push({ type: 'points', x: sp.map(q => q.re), y: sp.map(q => q.im), symbol: 'x', r: 5, color: 'var(--c-pole)', name: '极点' });
      pS.setOptions({ xDomain: [-lim, lim * 0.6], yDomain: [-lim, lim], title: 's 平面' + (des && P.type === 'lowpass' ? '（虚线圆半径 Ωc=' + f(R.analog.Wc, 4) + '）' : '') }).setSeries(sS);
      // 频率映射
      const om = K.linspace(0, PI * 0.995, 400);
      const map = P.method === 'bilinear' ? (x) => 2 / T * Math.tan(x / 2) : (x) => x / T;
      const sM = [{ type: 'line', x: om, y: om.map(map), color: 'var(--c-w)', name: P.method === 'bilinear' ? 'Ω=(2/T)tan(ω/2)' : 'Ω=ω/T' }];
      if (P.method === 'bilinear') sM.push({ type: 'line', x: om, y: om.map(x => x / T), color: 'var(--c-env)', dash: '4 3', name: 'Ω=ω/T（对照）' });
      let mapMax;
      if (des) {
        const de = digEdges();
        const sig = (v) => (Math.abs(v) >= 100 ? v.toFixed(1) : f(v, 4));
        de.forEach(([wd, lab2], i) => { const W = map(wd); sM.push({ type: 'line', x: [wd, wd, 0], y: [0, W, W], color: i % 2 ? 'var(--c-h)' : 'var(--c-x)', dash: '3 3', width: 1, name: '', hover: false }); sM.push({ type: 'text', x: 0, y: W, text: lab2 + ' → Ω=' + sig(W), color: 'var(--plot-text)', size: 10, anchor: 'start', dx: 4, dy: -3 }); });
        mapMax = Math.max(...de.map(([wd]) => map(wd))) * 1.6;
      } else mapMax = map(0.8 * PI);
      pM.setOptions({ xDomain: [0, PI], yDomain: [0, mapMax], title: P.method === 'bilinear' ? '频率映射：预畸变 Ω=(2/T)tan(ω/2)' : '频率映射：线性 Ω=ω/T' }).setSeries(sM);
      // 数字幅频
      const wd = K.linspace(0, PI, 1200);
      // v1.0.1：按零极点/部分分式结构计算频响（与指标验证同源；高阶时展开系数求值误差很大）
      const Hd = DSP.iir.digitalFreq(dig, wd).map(C.abs);
      const sD = [{ type: 'line', x: wd, y: Hd.map(toY), color: 'var(--c-y)', name: '|H(e^jω)|', width: 2 }];
      if (des) masks(sD, specDigital(), P.type, false);
      // 对照：冲激不变（含系数 T）时 H(e^jω)=Σ_k Ha(j(ω−2πk)/T)，无混叠的理想值为 Ha(jω/T)；双线性则精确等于 Ha(j(2/T)tan(ω/2))
      if (!des) {
        const Wc = P.method === 'impinv' ? wd.map(x => x / T) : wd.map(x => 2 / T * Math.tan(Math.min(x, PI * 0.9999) / 2));
        sD.push({ type: 'line', x: wd, y: DSP.iir.zpkFreqs(zpk.z, zpk.p, zpk.k, Wc).map(z => toY(C.abs(z))), color: 'var(--c-env)', dash: '5 4', name: P.method === 'impinv' ? '|Ha(jω/T)|（无混叠时的理想值）' : '|Ha(j(2/T)tan(ω/2))|（双线性精确对应）', hover: false });
      }
      pD.setOptions({ xDomain: [0, PI], yDomain: P.dB ? [-Math.max(60, (P.As || 20) + 25), 5] : null, yLabel: P.dB ? 'dB' : '', title: '数字幅频 |H(e^jω)|' + (des ? '　实测：通带最大衰减 ' + f(R.meas.passLoss, 4) + ' dB，阻带最小衰减 ' + f(R.meas.stopAtt, 4) + ' dB' : '') }).setSeries(sD);
      // z 平面
      const zz = R.zD, zp = R.pD;
      const zl = Math.max(1.3, ...zz.map(C.abs), ...zp.map(C.abs)) * 1.1;
      // v1.0.1：按实际极点判断，不再固定写“极点均在单位圆内”（给定 H_a(s) 模式可能有右半平面极点）
      const inside = zp.every(q => C.abs(q) < 1 - 1e-12);
      pZ.setOptions({ xDomain: [-zl, zl], yDomain: [-zl, zl], title: 'z 平面（' + (inside ? '极点均在单位圆内 ⇒ 因果稳定' : '有极点在单位圆上或圆外 ⇒ 因果实现不稳定') + '）' }).setSeries([
        { type: 'circle', cx: 0, cy: 0, r: 1, color: 'var(--plot-axis)', width: 1.2 },
        { type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 }, { type: 'vline', x: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 },
        { type: 'points', x: zz.map(q => q.re), y: zz.map(q => q.im), symbol: 'o', r: 5, color: 'var(--c-zero)', name: '零点', labels: multLabels(zz) },
        { type: 'points', x: zp.map(q => q.re), y: zp.map(q => q.im), symbol: 'x', r: 5, color: 'var(--c-pole)', name: '极点' }]);
    }
    function multLabels(arr) {
      return arr.map((q, i) => { const c = arr.filter(o => C.abs(C.sub(o, q)) < 1e-4).length; const first = arr.findIndex(o => C.abs(C.sub(o, q)) < 1e-4) === i; return c > 1 && first ? '×' + c : null; });
    }
    function digEdges() {
      if (P.type === 'lowpass' || P.type === 'highpass') return [[P.wp * PI, 'ωp'], [P.ws * PI, 'ωs']];
      return [[P.wp1 * PI, 'ωp1'], [P.ws1 * PI, 'ωs1'], [P.wp2 * PI, 'ωp2'], [P.ws2 * PI, 'ωs2']];
    }
    function specDigital() {
      if (P.type === 'lowpass' || P.type === 'highpass') return { Wp: P.wp * PI, Ws: P.ws * PI };
      return { Wp1: P.wp1 * PI, Wp2: P.wp2 * PI, Ws1: P.ws1 * PI, Ws2: P.ws2 * PI };
    }
    /** 指标框：通带画“允许衰减 ≤Ap”的下限线，阻带画“≥As”的上限线 */
    function masks(series, e, type, analog) {
      const yAp = P.dB ? -P.Ap : Math.pow(10, -P.Ap / 20), yAs = P.dB ? -P.As : Math.pow(10, -P.As / 20);
      const top = P.dB ? 5 : 1.15, inf = analog ? 1e9 : PI;
      const pass = [], stop = [];
      if (type === 'lowpass') { pass.push([0, e.Wp]); stop.push([e.Ws, inf]); }
      else if (type === 'highpass') { pass.push([e.Wp, inf]); stop.push([0, e.Ws]); }
      else if (type === 'bandpass') { pass.push([e.Wp1, e.Wp2]); stop.push([0, e.Ws1], [e.Ws2, inf]); }
      else { pass.push([0, e.Wp1], [e.Wp2, inf]); stop.push([e.Ws1, e.Ws2]); }
      pass.forEach(([a, b], i) => { series.push({ type: 'rect', x0: a, x1: b, y0: yAp, y1: top, color: 'var(--c-y)', fill: 'var(--c-y)', fillOpacity: 0.06, width: 1, dash: '4 3' }); });
      stop.forEach(([a, b]) => { series.push({ type: 'rect', x0: a, x1: b, y0: P.dB ? -200 : 0, y1: yAs, color: 'var(--c-h)', fill: 'var(--c-h)', fillOpacity: 0.07, width: 1, dash: '4 3' }); });
      const lp = type === 'highpass' || type === 'bandpass';   // 标注放在通带不在的一侧，避开曲线与图例
      series.push({ type: 'hline', y: yAp, color: 'var(--c-y)', label: (P.dB ? '−Ap = −' + f(P.Ap, 3) + ' dB' : '10^(−Ap/20)'), dash: '2 3', labelLeft: !lp });
      series.push({ type: 'hline', y: yAs, color: 'var(--c-h)', label: (P.dB ? '−As = −' + f(P.As, 3) + ' dB' : '10^(−As/20)'), dash: '2 3', labelLeft: lp });
    }

    // ---------- 步骤与结果 ----------
    /** 步骤标题中的 X_i、X_{ab}、e^{…} 显示为上下标（标题是纯文本，不走 TeX） */
    function subsup(t) { return t.replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>').replace(/_\{([^}]+)\}/g, '<sub>$1</sub>').replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>'); }
    function showSteps() {
      if (!R) return;
      stepBox.innerHTML = '<div class="steps iir-steps">' + R.steps.map((s, i) => '<div class="step ' + (i < cur ? 'done' : (i === cur ? 'cur' : 'todo')) + '" data-i="' + i + '"><span class="step-no">' + (i + 1) + '.</span><span class="step-t">' + subsup(UI.esc(s.t)) + '</span><span class="step-f">' + (i <= cur ? UI.tex.render(s.tex, false) : '<span class="muted">（下一步可见）</span>') + '</span></div>').join('') + '</div>';
      stepBox.querySelectorAll('.step').forEach(el => el.addEventListener('click', () => player.go(+el.dataset.i)));
      const c = stepBox.querySelector('.step.cur'); if (c) stepBox.scrollTop = Math.max(0, c.offsetTop - stepBox.clientHeight / 2);
    }
    function updateSide() {
      if (!R || R.error) { resKv.set([{ k: '错误', v: R ? R.error : '', cls: 'bad' }]); verdict.innerHTML = R && /冲激响应不变法不能设计/.test(R.error) ? '冲激响应不变法的频率映射是线性的，数字频响是模拟频响以 2π/T 为周期的延拓叠加；高通、带阻在高频不衰减，叠加后严重混叠。请改用双线性变换。' : ''; verBox.innerHTML = ''; coefBox.innerHTML = ''; return; }
      const dig = R.digital;
      if (R.kind === 'design') {
        const an = R.analog, m = R.meas;
        const lowp = P.type === 'lowpass';
        const items = [
          { k: '阶数 N（精确值）', v: an.N + '（' + f(an.Nexact, 4) + ' → 向上取整）', cls: 'em' },
          { k: lowp ? 'Ωc 可取范围' : 'λc 可取范围', v: lowp ? f(an.WcRange[0], 5) + ' ～ ' + f(an.WcRange[1], 5) + ' rad/s' : f(an.lcRange[0], 5) + ' ～ ' + f(an.lcRange[1], 5) },
          { k: lowp ? '本次 Ωc' : '本次 λc', v: lowp ? f(an.Wc, 5) + ' rad/s' : f(an.lambdaC, 5) }
        ];
        if (!lowp) items.push({ k: 'λs（原型阻带边缘）', v: f(an.lambdaS, 5) });
        items.push({ k: '通带最大衰减（绝对 / 相对）', v: f(m.passLoss, 4) + ' / ' + f(m.passLossRel, 4) + ' dB（要求 ≤ ' + f(P.Ap, 4) + '）', cls: m.passLoss <= P.Ap + TOL && m.passLossRel <= P.Ap + TOL ? 'ok' : 'bad' });
        items.push({ k: '阻带最小衰减（绝对 / 相对）', v: f(m.stopAtt, 4) + ' / ' + f(m.stopAttRel, 4) + ' dB（要求 ≥ ' + f(P.As, 4) + '）', cls: m.stopAtt >= P.As - TOL && m.stopAttRel >= P.As - TOL ? 'ok' : 'bad' });
        items.push({ k: '结论', v: R.ok ? '满足全部指标' : '未满足指标', cls: R.ok ? 'ok' : 'bad' });
        resKv.set(items);
        let v = '';
        const nearMiss = !R.ok && m.passLoss > P.Ap && m.passLoss - P.Ap < 0.02 && Math.abs(P.Ap - 3) < 1e-9;
        if (nearMiss) v = '通带衰减比 3 dB 多 ' + f(m.passLoss - P.Ap, 4) + ' dB：λc=1（或 Ωc=Ωp）对应的是<b>半功率点 10lg2 = 3.0103 dB</b>。课程中“3 dB 截止”通常就指半功率点，按这一约定该设计满足指标；若严格要求 ≤3.000 dB，可把 λc/Ωc 稍向阻带方向调整。';
        else if (!R.ok && P.cutoff === 'custom' && customOutOfRange(an)) v = '自定义的截止频率超出了可取范围（右侧“可取范围”），导致指标不满足。';
        else if (!R.ok && P.method === 'impinv') v = '冲激响应不变法存在频谱混叠：按模拟指标恰好设计时，数字频响在阻带边缘可能达不到要求（尤其 Ωc 取阻带恰好满足时）。可取更靠近通带一侧的 Ωc，或提高阶数，或改用双线性。';
        else if (R.ok) v = (P.method === 'bilinear' ? '双线性变换无混叠，预畸变保证数字边缘频率精确对应；' : '冲激响应不变法：数字频响 ≈ 模拟频响的 2π/T 周期延拓，') + '实测通带与阻带衰减均满足要求（绝对与相对两种口径）。';
        // v1.0.1：高阶时展开系数的数值问题如实提示（频响与验证用零极点/部分分式形式，结论不受影响）
        const cc = R.digital.coefCheck, ir = R.digital.imagResidue || 0;
        if ((cc && cc.maxDb > 0.01) || ir > 1e-6) v += '<div class="note warn-note" style="margin-top:6px"><b>高阶数值提示</b>：本设计共 ' + (R.digital.a.length - 1) + ' 阶。把 H(z) 展开成 b、a 两个多项式后，舍入误差使“直接用展开系数计算的频响”与零极点' + (P.method === 'impinv' ? '/部分分式' : '') + '形式相差约 ' + f(cc ? cc.maxDb : 0, 3) + ' dB' + (ir > 1e-6 ? '（展开系数还残留相对大小 ' + f(ir, 3) + ' 的虚部，已舍去）' : '') + '。图中频响与指标验证按零极点' + (P.method === 'impinv' ? '/部分分式' : '') + '形式计算，结论可信；但这组展开系数<b>不宜直接用作直接型实现</b>，实际应分解为二阶节级联。</div>';
        verdict.innerHTML = v;
        verBox.innerHTML = '<table class="tbl" style="width:auto"><thead><tr><th>检查项</th><th class="c">实测</th><th class="c">要求</th><th class="c">结果</th></tr></thead><tbody>' +
          '<tr><td>通带最大衰减（以 |H|=1 为 0 dB）</td><td class="c">' + f(m.passLoss, 4) + ' dB</td><td class="c">≤ ' + f(P.Ap, 4) + ' dB</td><td class="c">' + (m.passLoss <= P.Ap + TOL ? '✓' : '✗') + '</td></tr>' +
          '<tr><td>通带最大衰减（以通带最大增益为 0 dB）</td><td class="c">' + f(m.passLossRel, 4) + ' dB</td><td class="c">≤ ' + f(P.Ap, 4) + ' dB</td><td class="c">' + (m.passLossRel <= P.Ap + TOL ? '✓' : '✗') + '</td></tr>' +
          '<tr><td>阻带最小衰减（以 |H|=1 为 0 dB）</td><td class="c">' + f(m.stopAtt, 4) + ' dB</td><td class="c">≥ ' + f(P.As, 4) + ' dB</td><td class="c">' + (m.stopAtt >= P.As - TOL ? '✓' : '✗') + '</td></tr>' +
          '<tr><td>阻带最小衰减（以通带最大增益为 0 dB）</td><td class="c">' + f(m.stopAttRel, 4) + ' dB</td><td class="c">≥ ' + f(P.As, 4) + ' dB</td><td class="c">' + (m.stopAttRel >= P.As - TOL ? '✓' : '✗') + '</td></tr>' +
          '<tr><td>通带最小增益出现在</td><td class="c" colspan="3">ω = ' + f(m.wAtPmin / PI, 4) + 'π，|H| = ' + f(m.pmin, 5) + '</td></tr>' +
          '<tr><td>阻带最大增益出现在</td><td class="c" colspan="3">ω = ' + f(m.wAtSmax / PI, 4) + 'π，|H| = ' + f(m.smax, 5) + '</td></tr></tbody></table>' +
          '<div class="note" style="margin-top:6px">在通带/阻带内各取 4001 个频点实测（不是只看边缘点）。冲激响应不变法的数字通带增益可能略大于 1，因此同时给出“相对”口径。</div>';
      } else {
        resKv.set([{ k: '方法', v: P.method === 'impinv' ? '冲激响应不变法' : '双线性变换' }, { k: 'T', v: f(P.T, 6) + ' s' },
          { k: 'b（z⁻¹ 升幂）', v: dig.b.map(v => f(v, 5)).join(', ') }, { k: 'a（z⁻¹ 升幂）', v: dig.a.map(v => f(v, 5)).join(', ') }]);
        verdict.innerHTML = P.method === 'impinv' ? '冲激响应不变：h(n) = T·h<sub>a</sub>(nT)，极点 s<sub>i</sub> → e<sup>s<sub>i</sub>T</sup>，零点不按此规律映射。' : '双线性：s 平面左半平面一一映射到单位圆内，无混叠；频率关系 Ω=(2/T)tan(ω/2) 非线性。';
        verBox.innerHTML = '<div class="note">“给定 Ha(s)”模式没有指标，参见底部逐行推导与右侧系数。</div>';
      }
      // 系数
      let c = '<table class="tbl" style="width:auto"><thead><tr><th>k</th>' + dig.b.map((_, i) => '<th class="c">' + i + '</th>').join('') + '</tr></thead><tbody><tr><td>b_k</td>' + dig.b.map(v => '<td class="c">' + f(v, 6) + '</td>').join('') + '</tr><tr><td>a_k</td>' + dig.a.map(v => '<td class="c">' + f(v, 6) + '</td>').join('') + '</tr></tbody></table>';
      c += '<div class="note" style="margin-top:6px">数字极点：' + R.pD.map(q => C.fmt(q, 5) + '（|z|=' + f(C.abs(q), 4) + '）').join('，') + '<br>数字零点：' + (R.zD.length ? R.zD.map(q => C.fmt(q, 5)).join('，') : '无（有限平面内）') + '<br>模拟极点：' + R.zpkA.p.map(q => C.fmt(q, 5)).join('，') + '</div>';
      coefBox.innerHTML = c;
    }

    function applyParams(p) {
      Object.assign(P, p);
      modeSeg.set(P.mode, true); methSeg.set(P.method, true); dbT.set(P.dB, true); tN.set(P.T, true); typeSel.set(P.type, true);
      wpN.set(P.wp, true); wsN.set(P.ws, true); wp1N.set(P.wp1, true); wp2N.set(P.wp2, true); ws1N.set(P.ws1, true); ws2N.set(P.ws2, true);
      apN.set(P.Ap, true); asN.set(P.As, true); cutSel.set(P.cutoff, true); cvN.set(P.cutoffValue, true); numIn.set(P.num, true); denIn.set(P.den, true);
      syncVis(); recompute();
    }
    syncVis();
    recompute();
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        if (!R || R.error) return { json: { params: P, error: R && R.error } };
        return { json: { params: P, b: R.digital.b, a: R.digital.a, steps: R.steps, meas: R.meas || null, N: R.analog ? R.analog.N : null },
          csv: K.csv(['k', 'b_k', 'a_k'], K.range(0, Math.max(R.digital.b.length, R.digital.a.length) - 1).map(k => [k, R.digital.b[k] == null ? '' : R.digital.b[k], R.digital.a[k] == null ? '' : R.digital.a[k]])) };
      }
    };
  }

  const COMPARE = `
| | 冲激响应不变法 | 双线性变换法 |
| --- | --- | --- |
| 思路 | $h(n)=Th_a(nT)$：时域采样 | $s=\\frac2T\\frac{1-z^{-1}}{1+z^{-1}}$：代数代换 |
| 频率关系 | 线性 $\\omega=\\Omega T$ | 非线性 $\\Omega=\\frac2T\\tan\\frac\\omega2$（需**预畸变**） |
| 混叠 | 有：$H(e^{j\\omega})=\\sum_k H_a\\!\\left(j\\frac{\\omega-2\\pi k}{T}\\right)$ | 无：整个 $j\\Omega$ 轴压缩到单位圆一周 |
| 适用 | 低通、带通（带限） | 低通、高通、带通、带阻均可 |
| 不能做 | 高通、带阻（高频不衰减 → 严重混叠） | 线性相位不能保持；分段常数以外的幅频形状会畸变 |
| 极点映射 | $s_i\\to e^{s_iT}$ | $z=\\frac{2/T+s}{2/T-s}$ |
`;
  const theory = `
## 巴特沃思模拟低通

$$|H_a(j\\Omega)|^2=\\frac{1}{1+(\\Omega/\\Omega_c)^{2N}}$$

**阶数**：由 $\\Omega_p$ 处衰减 $\\le A_p$、$\\Omega_s$ 处衰减 $\\ge A_s$ 得
$$N\\ge\\frac{\\lg\\dfrac{10^{0.1A_s}-1}{10^{0.1A_p}-1}}{2\\lg(\\Omega_s/\\Omega_p)}$$
**$\\Omega_c$ 范围**：$\\Omega_p(10^{0.1A_p}-1)^{-\\frac1{2N}}\\le\\Omega_c\\le\\Omega_s(10^{0.1A_s}-1)^{-\\frac1{2N}}$（左端通带恰好满足，右端阻带恰好满足）。

**归一化原型极点**：$p_k=e^{j\\left(\\frac\\pi2+\\frac{(2k+1)\\pi}{2N}\\right)}$，$k=0\\sim N-1$；去归一化 $s=\\Omega_cp$。

## 频率变换（课件 4.3）

| 目标 | 原型 $\\lambda_s$ | 变换 |
| --- | --- | --- |
| 高通 | $\\lambda_s=\\Omega_p/\\Omega_s$ | $p=\\Omega_p/s$ |
| 带通 | $\\lambda_s=\\frac{\\Omega_s^2-\\Omega_0^2}{B\\Omega_s}$（取两侧较小者） | $p=\\frac{s^2+\\Omega_0^2}{Bs}$，$B=\\Omega_{p2}-\\Omega_{p1}$，$\\Omega_0^2=\\Omega_{p1}\\Omega_{p2}$ |
| 带阻 | $\\lambda_s=\\frac{B\\Omega_s}{\\Omega_0^2-\\Omega_s^2}$（取较小者） | $p=\\frac{Bs}{s^2+\\Omega_0^2}$ |

边缘不几何对称时，先调整一个边缘使之对称（使指标更严），本软件按课件的做法自动处理并在推导中写明。

## 数字化

- **冲激响应不变**：$\\Omega=\\omega/T$；$H(z)=T\\sum_i\\frac{A_i}{1-e^{s_iT}z^{-1}}$。
- **双线性**：先预畸变 $\\Omega=\\frac2T\\tan\\frac\\omega2$，设计模拟滤波器，再代换 $s=\\frac2T\\frac{1-z^{-1}}{1+z^{-1}}$。$T$ 的取值不影响最终 $H(z)$（预畸变与代换中的 $T$ 互相抵消）。

## 必须验证指标

设计完成后应在通带、阻带内实测 $|H(e^{j\\omega})|$：冲激响应不变法有混叠，按模拟指标设计不保证数字指标；本软件给出“以 $|H|=1$ 为 0 dB”和“以通带最大增益为 0 dB”两种口径。

${COMPARE}

> [!src] 依据
> 知识库《IIR 滤波器设计》（课件 4.2～4.6），原创模拟卷 A/B 第七题及其 V1.2 答案（B 七2 推荐 Ωc=0.8 rad/s）。
`;
  const mistakes = `
## IIR 设计常见错误

| 错误 | 正确做法 |
| --- | --- |
| 双线性设计忘记预畸变 | 先 $\\Omega=\\frac2T\\tan\\frac\\omega2$ 再设计模拟滤波器 |
| 冲激响应不变法也做预畸变 | 冲激不变是线性映射 $\\Omega=\\omega/T$ |
| 用冲激响应不变法设计高通/带阻 | 高频不衰减 → 混叠，必须用双线性 |
| 阶数 $N$ 四舍五入 | 一律**向上取整** |
| $\\Omega_c$ 只取通带边缘 | $\\Omega_c$ 可在范围内选取，两端分别使通带或阻带恰好满足 |
| 冲激不变法忘记乘 $T$ | $H(z)=T\\sum\\frac{A_i}{1-e^{s_iT}z^{-1}}$ |
| 设计完不验证 | 实测通带、阻带衰减（冲激不变法尤其要验证） |
`;
  const examples = [
    { title: '模拟卷 B 七2：冲激响应不变 + 巴特沃思', source: '原创模拟卷B 七2（知识库 V1.2 答案）', body: '$\\omega_p=0.2\\pi$ 衰减 $\\le1$ dB，$\\omega_s=0.5\\pi$ 衰减 $\\ge20$ dB，$T=1$。求 $N$ 与 $\\Omega_c$ 范围。',
      steps: ['线性映射：$\\Omega_p=0.2\\pi=0.62832$，$\\Omega_s=0.5\\pi=1.5708$ rad/s。', '$N\\ge\\frac{\\lg(99/0.2589)}{2\\lg2.5}\\approx3.245$ ⇒ $N=4$。', '$\\Omega_c$ 范围：$0.74393\\le\\Omega_c\\le0.88443$ rad/s。', '取 $\\Omega_c=0.8$：实测数字通带最大衰减约 0.5903 dB，阻带最小衰减约 23.48 dB，满足。'],
      load: PRESETS[0].p },
    { title: '模拟卷 B 七1：$H_a(s)=\\frac{3}{(s+1)(s+4)}$，$T=0.5$', source: '原创模拟卷B 七1', body: '用冲激响应不变法求 $H(z)$。',
      steps: ['$H_a(s)=\\frac{1}{s+1}-\\frac{1}{s+4}$。', '$H(z)=T\\left[\\frac{1}{1-e^{-0.5}z^{-1}}-\\frac{1}{1-e^{-2}z^{-1}}\\right]$。', '合并：$H(z)=\\frac{0.23560z^{-1}}{1-0.74187z^{-1}+0.08208z^{-2}}$。'], load: PRESETS[6].p },
    { title: '模拟卷 A 七：一阶双线性', source: '原创模拟卷A 七（知识库 V1.2：0.42081）', body: '$T=2$，$\\omega_c=0.4\\pi$，$H_a(s)=\\frac{\\Omega_c}{s+\\Omega_c}$。',
      steps: ['预畸变：$\\Omega_c=\\frac2T\\tan\\frac{\\omega_c}2=\\tan(0.2\\pi)=0.72654$。', '代入 $s=\\frac{1-z^{-1}}{1+z^{-1}}$：$H(z)=\\frac{\\Omega_c(1+z^{-1})}{(1+\\Omega_c)+(\\Omega_c-1)z^{-1}}$。', '$H(z)=\\frac{0.42081(1+z^{-1})}{1-0.15838z^{-1}}$；$\\omega=0$：$H=1$。'], load: PRESETS[7].p }
  ];

  /** 指标判定的 dB 容限，与核心 DSP.iir.TOL_DB 一致（v1.0.1） */
  const TOL = DSP.iir.TOL_DB;
  /** 自定义截止是否超出可取范围（低通看 Ωc，其他类型看 λc）——只有真的超出时才这样解释不满足的原因 */
  function customOutOfRange(an) {
    const lowp = an.WcRange != null;
    const v = lowp ? an.Wc : an.lambdaC, r = lowp ? an.WcRange : an.lcRange;
    return v < r[0] * (1 - 1e-12) || v > r[1] * (1 + 1e-12);
  }
  const R_ = DSP.exam;
  const practice = { generators: [
    { id: 'order', title: '巴特沃思阶数与 Ωc 范围', make(r) {
      const wp = [0.1, 0.2, 0.25, 0.3][R_.randInt(r, 0, 3)], ws = wp + [0.2, 0.25, 0.3][R_.randInt(r, 0, 2)];
      const Ap = [1, 2, 3][R_.randInt(r, 0, 2)], As = [15, 20, 25, 30][R_.randInt(r, 0, 3)];
      const meth = r() < 0.5 ? 'impinv' : 'bilinear';
      const Wp = meth === 'impinv' ? wp * PI : 2 * Math.tan(wp * PI / 2), Ws = meth === 'impinv' ? ws * PI : 2 * Math.tan(ws * PI / 2);
      const o = DSP.iir.buttOrder(Wp, Ws, Ap, As);
      return { title: (meth === 'impinv' ? '冲激响应不变' : '双线性') + '：阶数', statement: '数字低通：$\\omega_p=' + wp + '\\pi$ 衰减 $\\le' + Ap + '$ dB，$\\omega_s=' + ws + '\\pi$ 衰减 $\\ge' + As + '$ dB，$T=1$，用' + (meth === 'impinv' ? '冲激响应不变法' : '双线性变换') + '配巴特沃思。求 $\\Omega_p$、$\\Omega_s$、$N$、$\\Omega_c$ 下界与上界。',
        fields: [{ key: 'Wp', label: '\\Omega_p', answer: Wp, hint: meth === 'impinv' ? '$\\Omega=\\omega/T$' : '$\\Omega=\\frac2T\\tan\\frac\\omega2$' }, { key: 'Ws', label: '\\Omega_s', answer: Ws },
          { key: 'N', label: 'N', answer: o.N, integer: true, hint: '向上取整' }, { key: 'lo', label: '\\Omega_{c,\\min}', answer: o.WcPass }, { key: 'hi', label: '\\Omega_{c,\\max}', answer: o.WcStop }],
        solution: '$\\Omega_p=' + f(Wp, 5) + '$，$\\Omega_s=' + f(Ws, 5) + '$；$N\\ge' + f(o.Nexact, 4) + '\\Rightarrow N=' + o.N + '$；$' + f(o.WcPass, 5) + '\\le\\Omega_c\\le' + f(o.WcStop, 5) + '$。' };
    } },
    { id: 'impinv', title: '冲激响应不变法求 H(z)', make(r) {
      const a = R_.randInt(r, 1, 3), b = a + R_.randInt(r, 1, 3), T = [0.1, 0.5, 1][R_.randInt(r, 0, 2)];
      const kk = b - a;
      const d = DSP.iir.impulseInvariance({ z: [], p: [C.c(-a, 0), C.c(-b, 0)], k: kk }, T);
      return { title: '冲激响应不变', statement: '$H_a(s)=\\dfrac{' + kk + '}{(s+' + a + ')(s+' + b + ')}$，$T=' + T + '$。写成 $H(z)=\\dfrac{b_1z^{-1}}{1+a_1z^{-1}+a_2z^{-2}}$，求 $b_1,a_1,a_2$。',
        fields: [{ key: 'b1', label: 'b_1', answer: d.b[1], hint: '$H_a=\\frac1{s+' + a + '}-\\frac1{s+' + b + '}$' }, { key: 'a1', label: 'a_1', answer: d.a[1], hint: '$-(e^{-' + a + 'T}+e^{-' + b + 'T})$' }, { key: 'a2', label: 'a_2', answer: d.a[2], hint: '$e^{-' + (a + b) + 'T}$' }],
        solution: '$H(z)=T\\left[\\frac1{1-e^{-' + a + 'T}z^{-1}}-\\frac1{1-e^{-' + b + 'T}z^{-1}}\\right]$，$b_1=' + f(d.b[1], 5) + '$，$a_1=' + f(d.a[1], 5) + '$，$a_2=' + f(d.a[2], 5) + '$。' };
    } },
    { id: 'prewarp', title: '预畸变', make(r) {
      const wc = [0.2, 0.25, 0.3, 0.4, 0.5][R_.randInt(r, 0, 4)], T = [1, 2, 0.5][R_.randInt(r, 0, 2)];
      const Oc = 2 / T * Math.tan(wc * PI / 2);
      const A = Oc * T / 2;
      return { title: '一阶双线性', statement: '$T=' + T + '$，要求数字 3 dB 截止 $\\omega_c=' + wc + '\\pi$，一阶 $H_a(s)=\\frac{\\Omega_c}{s+\\Omega_c}$。求预畸变 $\\Omega_c$，以及 $H(z)=\\frac{g(1+z^{-1})}{1+a_1z^{-1}}$ 中的 $g,a_1$。',
        fields: [{ key: 'Oc', label: '\\Omega_c', answer: Oc, hint: '$\\frac2T\\tan\\frac{\\omega_c}2$' }, { key: 'g', label: 'g', answer: A / (1 + A), hint: '令 $\\alpha=\\Omega_cT/2$，$g=\\frac{\\alpha}{1+\\alpha}$' }, { key: 'a1', label: 'a_1', answer: (A - 1) / (A + 1) }],
        solution: '$\\Omega_c=' + f(Oc, 5) + '$；$\\alpha=' + f(A, 5) + '$，$g=' + f(A / (1 + A), 5) + '$，$a_1=' + f((A - 1) / (A + 1), 5) + '$。' };
    } }
  ] };

  UI.registerModule({ id: 'iir', title: '模拟滤波器与 IIR 设计', nav: 'IIR 滤波器设计', icon: 'iir', group: '第二阶段 · 系统与滤波器',
    desc: '巴特沃思 · 频率变换 · 冲激响应不变 / 双线性 · 预畸变 · 指标验证', theory, mistakes, examples, practice, mount });
})();
