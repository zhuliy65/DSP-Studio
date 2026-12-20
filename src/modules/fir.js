/**
 * DSP Studio · 模块九：FIR 窗函数法设计
 * ------------------------------------------------------------
 * 流程：指标 → 过渡带 Δω → 按课件窗函数表选窗 → N ≥ kπ/Δω（经验初选）→ 奇偶修正（高通/带阻须奇数）
 *      → ωc 取过渡带中点、α=(N−1)/2 → h_d(n) → w(n) → h(n)=h_d(n)w(n) → 实测阻带衰减
 *      → 不达标时逐个长度实测得到“严格达标”的最短长度。
 * 记号与知识库一致：N 为长度（阶数 N−1），窗函数分母 N−1。
 * 图：h_d(n)/w(n)/h(n)、|H| (dB) 含指标、幅度函数 H_r(ω) 与理想响应（吉布斯现象）、相位与群延迟、零点分布。
 * 数学全部来自 DSP.fir / DSP.win（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const PI = Math.PI;
  const f = (v, d) => C.fmtNum(v, d == null ? 4 : d);
  const fpi = (v, d) => f(v / PI, d == null ? 4 : d) + '\\pi';
  const TYPES = { lowpass: '低通', highpass: '高通', bandpass: '带通', bandstop: '带阻' };
  const WINS = DSP.win.WINDOWS;
  const WIN_TEX = {
    rect: () => 'w(n)=1',
    hann: (D) => 'w(n)=0.5-0.5\\cos\\dfrac{2\\pi n}{' + D + '}',
    hamming: (D) => 'w(n)=0.54-0.46\\cos\\dfrac{2\\pi n}{' + D + '}',
    blackman: (D) => 'w(n)=0.42-0.5\\cos\\dfrac{2\\pi n}{' + D + '}+0.08\\cos\\dfrac{4\\pi n}{' + D + '}',
    kaiser: (D, b) => 'w(n)=\\dfrac{I_0\\left(' + f(b, 4) + '\\sqrt{1-\\left(1-\\frac{2n}{' + D + '}\\right)^2}\\right)}{I_0(' + f(b, 4) + ')}'
  };

  /** 严格达标搜索的长度上限（逐个实测 N=3…STRICT_NMAX） */
  const STRICT_NMAX = 400;
  const DEFAULTS = { type: 'lowpass', wp: 0.3, ws: 0.5, wp1: 0.35, wp2: 0.65, ws1: 0.2, ws2: 0.8, As: 50,
    win: 'auto', betaAuto: true, beta: 7.865, nMode: 'table', N: 33, wcMode: 'mid', wc: 0.4, wc1: 0.3, wc2: 0.7, scale: 'db' };
  const PRESETS = [
    { name: '模拟卷 A 八：汉明低通', desc: '原创模拟卷A 八：ωp=0.3π，ωs=0.5π，As≥50 dB。经验初选 N=33（实测 44.935 dB，未达标）', p: { type: 'lowpass', wp: 0.3, ws: 0.5, As: 50, win: 'auto', nMode: 'table' } },
    { name: 'A 八 严格达标', desc: '同上，逐个长度实测：34 → 49.064 dB，35 → 51.161 dB，严格达标最短 N=35', p: { type: 'lowpass', wp: 0.3, ws: 0.5, As: 50, win: 'auto', nMode: 'strict' } },
    { name: '模拟卷 B 八：汉宁高通', desc: '原创模拟卷B 八：ωs=0.4π，ωp=0.6π，As≥40 dB。经验初选 N=31（实测 39.069 dB）', p: { type: 'highpass', wp: 0.6, ws: 0.4, As: 40, win: 'auto', nMode: 'table' } },
    { name: 'B 八 严格达标', desc: '高通只能取奇数长度：33 → 43.930 dB，严格达标 N=33', p: { type: 'highpass', wp: 0.6, ws: 0.4, As: 40, win: 'auto', nMode: 'strict' } },
    { name: 'B 八 误取偶数 N=32', desc: '偶对称 + N 偶 = II 型，H(e^{jπ})=0，高通在 ω=π 处被压成 0', p: { type: 'highpass', wp: 0.6, ws: 0.4, As: 40, win: 'hann', nMode: 'manual', N: 32 } },
    { name: '矩形窗：吉布斯现象', desc: '软件自拟：矩形窗 N=51。紧靠过渡带的第一旁瓣（吉布斯过冲）约 −21 dB，不随 N 降低；固定阻带边缘时实测衰减随 N 只缓慢增加（本例约 29.9 dB）', p: { type: 'lowpass', wp: 0.3, ws: 0.5, As: 20, win: 'rect', nMode: 'manual', N: 51 } },
    { name: '带通（按表选窗）', desc: '软件自拟：通带 0.35π～0.65π，阻带 ≤0.2π 与 ≥0.8π，As≥60 dB → 布莱克曼', p: { type: 'bandpass', ws1: 0.2, wp1: 0.35, wp2: 0.65, ws2: 0.8, As: 60, win: 'auto', nMode: 'table' } },
    { name: '带阻（凯塞窗）', desc: '软件自拟：通带 ≤0.2π 与 ≥0.7π，阻带 0.35π～0.55π，As≥60 dB，凯塞窗 β 由经验公式', p: { type: 'bandstop', wp1: 0.2, ws1: 0.35, ws2: 0.55, wp2: 0.7, As: 60, win: 'kaiser', betaAuto: true, nMode: 'strict' } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let R = null, cur = 0, timer = 0;

    // ---------- 中间 ----------
    const cells = K.grid(lab.center, { cols: '1fr 1fr 1fr', rows: '1fr 1fr', areas: ['h m m', 'a p z'], cells: [{ id: 'h', area: 'h' }, { id: 'm', area: 'm' }, { id: 'a', area: 'a' }, { id: 'p', area: 'p' }, { id: 'z', area: 'z' }] });
    const pH = K.plot(cells.h, { title: 'h(n) = h_d(n)·w(n)', xLabel: 'n', xInteger: true, xName: 'n', yName: 'h(n)', labelsTopPad: true, exportName: 'FIR_h(n)', compact: true });
    const pM = K.plot(cells.m, { title: '幅频', xLabel: 'ω (rad)', xPi: true, xName: 'ω', exportName: 'FIR_幅频', labelsTopPad: true });
    const pA = K.plot(cells.a, { title: '幅度函数 H_r(ω)', xLabel: 'ω (rad)', xPi: true, xName: 'ω', yName: 'H_r', exportName: 'FIR_幅度函数', compact: true });
    const pP = K.plot(cells.p, { title: '相频', xLabel: 'ω (rad)', xPi: true, xName: 'ω', yName: '相位 (rad)', exportName: 'FIR_相频', compact: true });
    const pZ = K.plot(cells.z, { title: '零点分布', equal: true, zoom: 'xy', xName: 'Re', yName: 'Im', exportName: 'FIR_零点', compact: true });

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);

    const pSpec = w.panel('设计指标（频率以 π 为单位）');
    const typeSel = w.select('滤波器类型', Object.keys(TYPES).map(k => ({ value: k, label: TYPES[k] })), P.type, (v) => { P.type = v; syncVis(); schedule(); });
    const n = (label, key) => w.num(label, { value: P[key], min: 0, max: 1, step: 0.01, unit: '×π', onChange: (v) => { P[key] = v; schedule(); } });
    const wpN = n('通带边缘 ωp', 'wp'), wsN = n('阻带边缘 ωs', 'ws');
    const ws1N = n('ωs1', 'ws1'), wp1N = n('ωp1', 'wp1'), wp2N = n('ωp2', 'wp2'), ws2N = n('ωs2', 'ws2');
    const asN = w.num('阻带最小衰减 As', { value: P.As, min: 1, max: 140, step: 1, unit: 'dB', onChange: (v) => { P.As = v; schedule(); } });
    const oneBox = h('div', { class: 'row2' }, [wpN.el, wsN.el]);
    const twoBox = h('div', {}, [h('div', { class: 'row2' }, [ws1N.el, wp1N.el]), h('div', { class: 'row2' }, [wp2N.el, ws2N.el])]);
    const bsBox = h('div', {}, []);
    [typeSel.el, oneBox, twoBox, bsBox, asN.el].forEach(e => pSpec.body.appendChild(e));
    side.appendChild(pSpec.el);

    const pWin = w.panel('窗函数与长度');
    const winSel = w.select('窗函数', [{ value: 'auto', label: '按窗函数表自动选择' }].concat(['rect', 'hann', 'hamming', 'blackman', 'kaiser'].map(k => ({ value: k, label: WINS[k].name }))), P.win, (v) => { P.win = v; syncVis(); schedule(); });
    const betaT = w.toggle('β 用经验公式（由 As 计算）', P.betaAuto, (v) => { P.betaAuto = v; syncVis(); schedule(); });
    const betaN = w.num('凯塞窗 β', { value: P.beta, min: 0, max: 20, step: 0.1, onChange: (v) => { P.beta = v; schedule(); } });
    const nSeg = w.seg('长度 N', [{ value: 'table', label: '经验初选' }, { value: 'strict', label: '严格达标' }, { value: 'manual', label: '手动' }], P.nMode, (v) => { P.nMode = v; syncVis(); schedule(); });
    const nN = w.num('手动 N（长度，阶数 N−1）', { value: P.N, min: 2, max: 301, step: 1, int: true, slider: true, sliderMin: 3, sliderMax: 151, onChange: (v) => { P.N = v; schedule(); } });
    const wcSeg = w.seg('截止频率 ωc', [{ value: 'mid', label: '过渡带中点' }, { value: 'manual', label: '手动' }], P.wcMode, (v) => { P.wcMode = v; syncVis(); schedule(); });
    const wcN = w.num('ωc', { value: P.wc, min: 0.001, max: 0.999, step: 0.01, unit: '×π', onChange: (v) => { P.wc = v; schedule(); } });
    const wc1N = w.num('ωc1', { value: P.wc1, min: 0.001, max: 0.999, step: 0.01, unit: '×π', onChange: (v) => { P.wc1 = v; schedule(); } });
    const wc2N = w.num('ωc2', { value: P.wc2, min: 0.001, max: 0.999, step: 0.01, unit: '×π', onChange: (v) => { P.wc2 = v; schedule(); } });
    const wc2Box = h('div', { class: 'row2' }, [wc1N.el, wc2N.el]);
    const scaleSeg = w.seg('幅频显示', [{ value: 'db', label: 'dB' }, { value: 'lin', label: '线性' }], P.scale, (v) => { P.scale = v; api.store.set('params', P); draw(); });
    [winSel.el, betaT.el, betaN.el, nSeg.el, nN.el, wcSeg.el, wcN.el, wc2Box, scaleSeg.el].forEach(e => pWin.body.appendChild(e));
    side.appendChild(pWin.el);

    const pRes = w.panel('结果与验证');
    const resKv = w.kv([]);
    const verdict = h('div', { class: 'note', style: { marginTop: '6px' } });
    pRes.body.appendChild(resKv.el); pRes.body.appendChild(verdict);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 2, interval: 1500, onStep: (i) => { cur = i; showSteps(); }, labels: (i) => (R && R.steps && R.steps[i] ? R.steps[i].t : '') });
    const tabs = w.tabs([{ id: 'steps', title: '逐行推导' }, { id: 'scan', title: '长度扫描（实测 As）' }, { id: 'coef', title: '系数 h(n)' }, { id: 'win', title: '窗函数表' }, { id: 'lp', title: '四类线性相位' }]);
    lab.bottom.appendChild(player.el); lab.bottom.appendChild(tabs.el);
    const stepBox = h('div', { class: 'tbl-wrap' }); tabs.panes.steps.appendChild(stepBox);
    const scanBox = h('div', { class: 'tbl-wrap' }); tabs.panes.scan.appendChild(scanBox);
    const coefBox = h('div', { class: 'tbl-wrap' }); tabs.panes.coef.appendChild(coefBox);
    const winBox = h('div', { class: 'tbl-wrap' }); tabs.panes.win.appendChild(winBox);
    const lpBox = h('div', { class: 'tbl-wrap' }); tabs.panes.lp.appendChild(lpBox);
    lpBox.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(LP_TYPES) + '</div>';

    function syncVis() {
      const two = P.type === 'bandpass' || P.type === 'bandstop';
      oneBox.style.display = two ? 'none' : '';
      twoBox.style.display = two ? '' : 'none';
      // 带阻的边缘顺序是 ωp1 < ωs1 < ωs2 < ωp2，带通是 ωs1 < ωp1 < ωp2 < ωs2：调整输入框排列
      const row1 = twoBox.children[0], row2 = twoBox.children[1];
      row1.innerHTML = ''; row2.innerHTML = '';
      if (P.type === 'bandstop') { row1.append(wp1N.el, ws1N.el); row2.append(ws2N.el, wp2N.el); }
      else { row1.append(ws1N.el, wp1N.el); row2.append(wp2N.el, ws2N.el); }
      const isK = P.win === 'kaiser';
      betaT.el.style.display = isK ? '' : 'none';
      betaN.el.style.display = isK && !P.betaAuto ? '' : 'none';
      nN.el.style.display = P.nMode === 'manual' ? '' : 'none';
      wcN.el.style.display = P.wcMode === 'manual' && !two ? '' : 'none';
      wc2Box.style.display = P.wcMode === 'manual' && two ? '' : 'none';
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(recompute, 60); }

    // ---------- 计算 ----------
    function edges() {
      const e = {};
      if (P.type === 'lowpass' || P.type === 'highpass') { e.wp = P.wp * PI; e.ws = P.ws * PI; }
      else { e.wp1 = P.wp1 * PI; e.wp2 = P.wp2 * PI; e.ws1 = P.ws1 * PI; e.ws2 = P.ws2 * PI; }
      return e;
    }
    function checkEdges(e) {
      const t = P.type, ok = (arr) => arr.every((v, i) => i === 0 || v > arr[i - 1]) && arr[0] > 0 && arr[arr.length - 1] < PI;
      if (t === 'lowpass' && !ok([e.wp, e.ws])) return '低通要求 0 < ωp < ωs < π';
      if (t === 'highpass' && !ok([e.ws, e.wp])) return '高通要求 0 < ωs < ωp < π';
      if (t === 'bandpass' && !ok([e.ws1, e.wp1, e.wp2, e.ws2])) return '带通要求 0 < ωs1 < ωp1 < ωp2 < ωs2 < π';
      if (t === 'bandstop' && !ok([e.wp1, e.ws1, e.ws2, e.wp2])) return '带阻要求 0 < ωp1 < ωs1 < ωs2 < ωp2 < π';
      return '';
    }
    function recompute() {
      try { R = compute(); } catch (e) { R = { error: e.message, steps: [{ t: '无法设计', tex: '\\text{' + e.message.replace(/[{}\\]/g, '') + '}' }] }; }
      api.store.set('params', P);
      player.setCount(R.steps.length);
      cur = R.steps.length - 1; player.go(cur, true);
      draw(); showSteps(); updateSide(); updateTables();
    }
    function compute() {
      const e = edges();
      const bad = checkEdges(e); if (bad) throw new Error(bad);
      const type = P.type, two = type === 'bandpass' || type === 'bandstop';
      const forceWin = P.win === 'auto' ? null : P.win;
      const est = DSP.fir.tableEstimate(type, e, P.As, forceWin);
      const win = est.win;
      const beta = win === 'kaiser' ? (P.betaAuto ? DSP.win.kaiserBeta(P.As) : P.beta) : null;
      // 凯塞窗：若手动 β，长度仍按经验公式（以 As 计）估算
      const wcAuto = DSP.fir.cutoffOf(type, e);
      const wc = P.wcMode === 'manual' ? (two ? [P.wc1 * PI, P.wc2 * PI] : P.wc * PI) : wcAuto;
      const needOdd = type === 'highpass' || type === 'bandstop';
      const tableAs = WINS[win].As;
      let strict = null;
      // v1.0.1（S05、S06）：严格搜索与绘图、测量使用同一个实际截止频率 wc；
      // 不再用“表值 + 6 dB”预判某个窗达不到而跳过搜索（表值是经验值，不是上限），一律逐个长度实测。
      if (P.nMode === 'strict' || P.nMode === 'table') strict = DSP.fir.minimalLength(type, win, e, P.As, beta, 3, STRICT_NMAX, wc);
      let N;
      if (P.nMode === 'manual') N = P.N;
      else if (P.nMode === 'strict') {
        if (!strict || strict.N == null) throw new Error(WINS[win].name + '：在 N=' + strict.Nstart + '～' + strict.Nmax + (needOdd ? '（只试奇数）' : '') + ' 范围内逐个实测，没有长度达到 As=' + P.As + ' dB（本窗表值约 ' + tableAs + ' dB）。这只说明搜索范围内未找到，不等于数学上无解；可换窗、放宽 As 或改用手动长度验证更长的 N');
        N = strict.N;
      }
      else N = est.N;
      const d = DSP.fir.design(type, win, N, wc, beta);
      const m = DSP.fir.measure(d.h, type, e);
      const stopOk = m.stopAtt >= P.As - 1e-9;
      // 题目通常不给通带指标；软件以“通带最大衰减 ≤ 3 dB”作为通带可用的粗略判据（用于揭示 II 型高通/带阻 H(π)=0 这类错误）
      const passOk = m.passLoss <= 3;
      const ok = stopOk && passOk;
      const alpha = (N - 1) / 2, D = N - 1;
      // ---- 推导 ----
      const steps = [];
      const dwTeX = type === 'lowpass' ? '\\omega_s-\\omega_p=' + fpi(e.ws) + '-' + fpi(e.wp) : type === 'highpass' ? '\\omega_p-\\omega_s=' + fpi(e.wp) + '-' + fpi(e.ws)
        : '\\min(\\text{两侧过渡带})';
      steps.push({ t: '过渡带宽', tex: '\\Delta\\omega=' + dwTeX + '=' + fpi(est.dw) });
      if (P.win === 'auto') steps.push({ t: '按窗函数表选窗（阻带最小衰减 ≥ As 且过渡带最窄）' + (tableAs < P.As ? '：表中没有达到 As 的窗，取衰减最大的布莱克曼窗，按表初选的 N 不够，需逐个长度实测（严格达标）' : ''), tex: 'A_s\\ge' + P.As + '\\text{ dB}\\Rightarrow\\text{' + WINS[win].name + '（表中 ' + tableAs + ' dB' + (tableAs < P.As ? '\\lt ' + P.As + ' dB' : '') + '，过渡带 ' + WINS[win].trans + '\\pi/N）}' });
      else steps.push({ t: '指定窗函数', tex: '\\text{' + WINS[win].name + '}' + (win === 'kaiser' ? '' : '\\text{（表中阻带最小衰减 ' + tableAs + ' dB' + (tableAs < P.As ? '，低于要求 ' + P.As + ' dB' : '') + '）}') });
      if (win === 'kaiser') {
        steps.push({ t: '凯塞窗 β（经验公式）', tex: P.betaAuto ? (P.As > 50 ? '\\beta=0.1102(A_s-8.7)=' + f(beta, 5) : (P.As >= 21 ? '\\beta=0.5842(A_s-21)^{0.4}+0.07886(A_s-21)=' + f(beta, 5) : '\\beta=0')) : '\\beta=' + f(beta, 5) + '\\ (\\text{手动})' });
        steps.push({ t: '凯塞窗长度（经验公式）', tex: 'N\\ge\\dfrac{A_s-7.95}{2.285\\Delta\\omega}+1=' + f(est.raw, 4) + '\\Rightarrow N=' + Math.ceil(est.raw - 1e-9) });
      } else steps.push({ t: '经验初选长度', tex: 'N\\ge\\dfrac{' + WINS[win].trans + '\\pi}{\\Delta\\omega}=\\dfrac{' + WINS[win].trans + '\\pi}{' + fpi(est.dw) + '}=' + f(est.raw, 4) + '\\Rightarrow N=' + Math.ceil(est.raw - 1e-9) });
      if (needOdd) steps.push({ t: '奇偶修正（' + TYPES[type] + '须用 I 型，N 为奇数）', tex: est.parityFixed ? 'N\\ \\text{为偶数，加 1：}N=' + est.N : 'N=' + est.N + '\\ \\text{已是奇数}' });
      if (P.nMode === 'manual') steps.push({ t: '本次使用手动长度', tex: 'N=' + N + (N !== est.N ? '\\ (\\text{经验初选为 }' + est.N + ')' : '') });
      steps.push({ t: '截止频率与延迟', tex: (two ? '\\omega_{c1}=' + fpi(wc[0]) + ',\\ \\omega_{c2}=' + fpi(wc[1]) : '\\omega_c=' + fpi(wc)) + (P.wcMode === 'mid' ? '\\ (\\text{过渡带中点})' : '') + ',\\quad\\alpha=\\dfrac{N-1}{2}=' + f(alpha) });
      steps.push({ t: '理想冲激响应', tex: hdTeX(type, wc, alpha) });
      steps.push({ t: '窗函数（分母 N−1=' + D + '）', tex: WIN_TEX[win](D, beta) + ',\\quad 0\\le n\\le ' + D });
      steps.push({ t: '加窗', tex: 'h(n)=h_d(n)\\,w(n),\\ \\ h(' + Math.floor(alpha) + ')=' + f(d.h[Math.floor(alpha)], 6) + (alpha === Math.floor(alpha) ? '' : ',\\ h(' + Math.ceil(alpha) + ')=' + f(d.h[Math.ceil(alpha)], 6)) });
      steps.push({ t: '线性相位类型', tex: '\\text{偶对称 } h(n)=h(N-1-n),\\ N=' + N + '\\ \\Rightarrow\\ \\text{' + d.lpType + ' 型}' + (d.lpType === 'II' ? '\\text{，}H(e^{j\\pi})=0' : '') });
      steps.push({ t: '实测阻带最小衰减', tex: 'A_s^{\\text{实测}}=-20\\lg\\max_{\\omega\\in\\text{阻带}}|H(e^{j\\omega})|=' + f(m.stopAtt, 3) + '\\text{ dB}\\ ' + (stopOk ? '\\ge' : '<') + P.As + '\\text{ dB}\\ ' + (stopOk ? '\\checkmark' : '\\times') });
      if (!passOk) steps.push({ t: '检查通带', tex: '\\text{通带最大衰减 }' + f(m.passLoss, 2) + '\\text{ dB：通带不可用}' });
      if (strict && strict.N != null && strict.N !== N) {
        // tried 的最后几项都是精确测量值（见 DSP.fir.minimalLength），列出达标前的最后 6 个长度
        const rows = strict.tried.slice(-6);
        steps.push({ t: '逐个长度实测（截止 ' + (two ? fpi(wc[0]) + '、' + fpi(wc[1]) : fpi(wc)) + '），找严格达标的最短长度', tex: rows.map(t => 'N=' + t.N + ':\\ ' + f(t.As, 3)).join(',\\ ') + '\\Rightarrow N_{\\min}=' + strict.N });
      }
      if (Math.abs(m.stopAtt - P.As) < 0.01) steps.push({ t: '接近阈值', tex: '\\text{实测 }' + f(m.stopAtt, 4) + '\\text{ dB 与要求只差 }' + f(Math.abs(m.stopAtt - P.As), 4) + '\\text{ dB：测量误差约 }10^{-6}\\text{ dB，结论可信，但手算查表时要注意}' });
      return { e, est, win, beta, wc, N, d, m, ok, stopOk, passOk, strict, alpha, steps, tableAs };
    }
    /** 截止频率显示（以 π 为单位；带通/带阻两个值） */
    function fwc(wc) { return Array.isArray(wc) ? f(wc[0] / PI, 4) + 'π、' + f(wc[1] / PI, 4) + 'π' : f(wc / PI, 4) + 'π'; }
    function hdTeX(type, wc, a) {
      const m = 'n-' + f(a);
      const head = 'h_d(n)=';
      if (type === 'lowpass') return head + '\\dfrac{\\sin[' + fpi(wc) + '(' + m + ')]}{\\pi(' + m + ')}' + (Number.isInteger(a) ? ',\\ h_d(' + a + ')=\\dfrac{\\omega_c}{\\pi}=' + f(wc / PI) : '');
      if (type === 'highpass') return head + '\\dfrac{\\sin[\\pi(' + m + ')]-\\sin[' + fpi(wc) + '(' + m + ')]}{\\pi(' + m + ')}' + (Number.isInteger(a) ? '=\\delta(' + m + ')-\\dfrac{\\sin[' + fpi(wc) + '(' + m + ')]}{\\pi(' + m + ')}' : '');
      if (type === 'bandpass') return head + '\\dfrac{\\sin[' + fpi(wc[1]) + '(' + m + ')]-\\sin[' + fpi(wc[0]) + '(' + m + ')]}{\\pi(' + m + ')}';
      return head + '\\dfrac{\\sin[\\pi(' + m + ')]-\\sin[' + fpi(wc[1]) + '(' + m + ')]+\\sin[' + fpi(wc[0]) + '(' + m + ')]}{\\pi(' + m + ')}';
    }

    // ---------- 绘图 ----------
    function draw() {
      // 设计失败时清空图形并把图题改为“未得到设计”，不留上一次的图名（S15）
      if (!R || R.error) { [[pH, 'h(n)'], [pM, '幅频'], [pA, 'H_r(ω)'], [pP, '相频'], [pZ, '零点']].forEach(([p, t]) => p.setOptions({ title: t + '：未得到设计（见右侧）' }).setSeries([])); return; }
      const { d, N, m, e, alpha } = R;
      const ns = K.range(0, N - 1);
      const hmax = Math.max(...d.hd.map(Math.abs), 1e-12);
      pH.setOptions({ title: 'h(n)　N=' + N + '，α=' + f(alpha), xDomain: [-1, N] }).setSeries([
        { type: 'line', x: ns, y: d.w.map(v => v * hmax), color: 'var(--c-env)', dash: '4 3', name: 'w(n)·max|h_d|', hover: false },
        { type: 'stem', x: ns, y: d.hd, color: 'var(--c-x)', hollow: true, name: 'h_d(n)', opacity: 0.55 },
        { type: 'stem', x: ns, y: d.h, color: 'var(--c-y)', name: 'h(n)', labels: N <= 25 },
        { type: 'vline', x: alpha, color: 'var(--muted)', dash: '2 3', label: 'n=α' }]);
      // 幅频
      const M = 1500, ws = K.linspace(0, PI, M);
      const mags = ws.map(x => DSP.fir.magAt(d.h, x));
      const db = P.scale === 'db';
      const toY = (v) => (db ? Math.max(-150, 20 * Math.log10(Math.max(v, 1e-12))) : v);
      const sM = [{ type: 'line', x: ws, y: mags.map(toY), color: 'var(--c-mag)', name: '|H(e^jω)|', width: 1.8 }];
      const bands = DSP.fir.bandsOf(P.type, e);
      const yAs = db ? -P.As : Math.pow(10, -P.As / 20);
      bands.pass.forEach(([a, b]) => sM.push({ type: 'xband', x0: a, x1: b, color: 'var(--c-y)', opacity: 0.07 }));
      bands.stop.forEach(([a, b]) => sM.push({ type: 'rect', x0: a, x1: b, y0: yAs, y1: db ? 10 : 1.2, color: 'var(--c-h)', fill: 'var(--c-h)', fillOpacity: 0.07, width: 1, dash: '4 3' }));
      sM.push({ type: 'hline', y: yAs, color: 'var(--c-h)', dash: '2 3', label: db ? '−As = −' + P.As + ' dB' : '10^(−As/20)', labelLeft: P.type === 'highpass' });
      sM.push({ type: 'points', x: [m.stopAt], y: [toY(m.smax)], symbol: 'o', r: 5, color: R.ok ? 'var(--ok)' : 'var(--err)', name: '阻带最大值', hover: false });
      sM.push({ type: 'text', x: m.stopAt, y: toY(m.smax), text: '实测 ' + f(m.stopAtt, 3) + ' dB', color: R.ok ? 'var(--ok)' : 'var(--err)', size: 11, anchor: m.stopAt > PI * 0.7 ? 'end' : 'start', dx: m.stopAt > PI * 0.7 ? -8 : 8, dy: -6 });
      (Array.isArray(R.wc) ? R.wc : [R.wc]).forEach(c => sM.push({ type: 'vline', x: c, color: 'var(--c-w)', dash: '3 3', label: 'ωc' }));
      pM.setOptions({ yDomain: db ? [-Math.max(100, P.As + 40), 8] : [0, 1.25], yLabel: db ? 'dB' : '',
        title: (db ? '20lg|H(e^jω)|' : '|H(e^jω)|') + '　实测 As=' + f(m.stopAtt, 3) + ' dB（要求 ≥' + P.As + '）' }).setSeries(sM);
      // 幅度函数与理想响应
      const ideal = ws.map(x => idealAt(x));
      const Hr = ws.map(x => DSP.fir.amplitude(d.h, x));
      pA.setOptions({ title: 'H_r(ω) 与理想响应', yDomain: null }).setSeries([
        { type: 'line', x: ws, y: ideal, color: 'var(--muted)', dash: '4 3', name: '理想 H_d', hover: false },
        { type: 'line', x: ws, y: Hr, color: 'var(--c-y)', name: 'H_r(ω)' },
        { type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 }]);
      // 相位
      const ph = ws.map(x => { let re = 0, im = 0; for (let k = 0; k < N; k++) { re += d.h[k] * Math.cos(x * k); im -= d.h[k] * Math.sin(x * k); } return Math.atan2(im, re); });
      const lin = ws.map(x => -alpha * x);
      pP.setOptions({ title: '相频（τ=α=' + f(alpha) + '）', yDomain: [-PI * 1.15, PI * 1.15] }).setSeries([
        { type: 'line', x: ws, y: lin.map(v => Math.atan2(Math.sin(v), Math.cos(v))), color: 'var(--c-env)', dash: '4 3', name: '−αω（折回 ±π）', hover: false },
        { type: 'line', x: ws, y: ph, color: 'var(--c-ph)', name: '∠H(e^jω)' }]);
      // 零点
      if (N <= 64) {
        const zs = DSP.iir.zerosOfB(d.h);
        const lim = Math.min(4, Math.max(1.4, ...zs.map(C.abs).filter(isFinite)) * 1.1);
        pZ.setOptions({ title: '零点（' + zs.length + ' 个）', xDomain: [-lim, lim], yDomain: [-lim, lim] }).setSeries([
          { type: 'circle', cx: 0, cy: 0, r: 1, color: 'var(--plot-axis)', width: 1.2 },
          { type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 }, { type: 'vline', x: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 },
          { type: 'points', x: zs.map(q => q.re), y: zs.map(q => q.im), symbol: 'o', r: 4, color: 'var(--c-zero)', name: '零点' },
          { type: 'points', x: [0], y: [0], symbol: 'x', r: 5, color: 'var(--c-pole)', name: '极点 ×' + (N - 1), labels: ['×' + (N - 1)] }]);
      } else pZ.setOptions({ title: '零点：N>64 不计算' }).setSeries([]);
    }
    function idealAt(x) {
      const wc = R.wc;
      switch (P.type) {
        case 'lowpass': return x < wc ? 1 : 0;
        case 'highpass': return x > wc ? 1 : 0;
        case 'bandpass': return x > wc[0] && x < wc[1] ? 1 : 0;
        default: return x > wc[0] && x < wc[1] ? 0 : 1;
      }
    }

    // ---------- 步骤、结果、表格 ----------
    /** 步骤标题中的 X_i、X_{ab}、e^{…} 显示为上下标（标题是纯文本，不走 TeX） */
    function subsup(t) { return t.replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>').replace(/_\{([^}]+)\}/g, '<sub>$1</sub>').replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>'); }
    function showSteps() {
      if (!R) return;
      stepBox.innerHTML = '<div class="steps iir-steps">' + R.steps.map((s, i) => '<div class="step ' + (i < cur ? 'done' : (i === cur ? 'cur' : 'todo')) + '" data-i="' + i + '"><span class="step-no">' + (i + 1) + '.</span><span class="step-t">' + subsup(UI.esc(s.t)) + '</span><span class="step-f">' + (i <= cur ? UI.tex.render(s.tex, false) : '<span class="muted">（下一步可见）</span>') + '</span></div>').join('') + '</div>';
      stepBox.querySelectorAll('.step').forEach(el => el.addEventListener('click', () => player.go(+el.dataset.i)));
      const c = stepBox.querySelector('.step.cur'); if (c) stepBox.scrollTop = Math.max(0, c.offsetTop - stepBox.clientHeight / 2);
    }
    function updateSide() {
      if (!R || R.error) { resKv.set([{ k: '错误', v: R ? R.error : '', cls: 'bad' }]); verdict.innerHTML = ''; return; }
      const { est, strict, N, m, d, win } = R;
      const items = [
        { k: '窗函数', v: WINS[win].name + (R.beta != null ? '（β=' + f(R.beta, 4) + '）' : '') },
        { k: '过渡带 Δω', v: f(est.dw / PI) + 'π' },
        { k: '经验初选 N', v: est.N + (est.parityFixed ? '（' + Math.ceil(est.raw - 1e-9) + ' 为偶数 → +1）' : '') + '，计算值 ' + f(est.raw, 4) },
        { k: '严格达标最短 N', v: strict && strict.N != null ? String(strict.N) + '（截止 ' + fwc(strict.wc) + '，搜索 N=' + strict.Nstart + '～' + strict.Nmax + '）' : (P.nMode === 'manual' ? '（手动模式不计算）' : 'N≤' + (strict ? strict.Nmax : STRICT_NMAX) + ' 内未找到'), cls: 'em' },
        { k: '本次 N / 阶数', v: N + ' / ' + (N - 1) },
        { k: '线性相位', v: d.lpType + ' 型，群延迟 α=' + f(R.alpha) },
        { k: '实测阻带最小衰减', v: f(m.stopAtt, 3) + ' dB（ω=' + f(m.stopAt / PI, 4) + 'π；全阻带 2001 点网格 + 峰值细化）', cls: R.stopOk ? 'ok' : 'bad' },
        { k: '通带最大衰减', v: (m.passLoss > 1e3 ? '∞' : f(m.passLoss, 4)) + ' dB', cls: R.passOk ? '' : 'bad' },
        { k: '结论', v: R.ok ? '满足 As ≥ ' + P.As + ' dB' : (!R.passOk ? '通带不可用' : '未满足 As ≥ ' + P.As + ' dB'), cls: R.ok ? 'ok' : 'bad' }
      ];
      resKv.set(items);
      let v = '';
      if (d.lpType === 'II' && (P.type === 'highpass' || P.type === 'bandstop')) v = '<b>错误示范：</b>N=' + N + ' 为偶数，偶对称 h(n) 属于 II 型，H(e<sup>jπ</sup>)=0（z=−1 处必有零点），' + TYPES[P.type] + '在 ω=π 附近的通带被压成 0。必须取奇数 N。';
      else if (!R.passOk) v = '通带最大衰减 ' + f(m.passLoss, 2) + ' dB，通带不可用（软件以 3 dB 作为通带可用的粗略判据，题目一般只给阻带指标）。';
      else if (!R.ok && P.nMode === 'table') v = '窗函数表的过渡带与衰减是<b>经验值</b>：按表初选的 N=' + N + ' 实测只有 ' + f(m.stopAtt, 3) + ' dB。' + (strict && strict.N ? '逐个长度实测，严格达标的最短长度是 N=' + strict.N + '（切换到“严格达标”查看）。' : '');
      else if (!R.ok && win === 'rect') v = '矩形窗紧靠过渡带的第一旁瓣（吉布斯过冲）约 −21 dB，不随 N 降低。加长 N 使过渡带变窄、第一旁瓣移进过渡带，所以固定阻带边缘上的实测衰减只缓慢增加（当前 N=' + N + ' 为 ' + f(m.stopAtt, 3) + ' dB；可在“长度扫描”里看到），要明显提高衰减应换窗。';
      else if (R.ok && P.nMode === 'strict') v = '从短到长逐个设计并实测，N=' + N + ' 是第一个满足 As 的长度' + ((P.type === 'highpass' || P.type === 'bandstop') ? '（只试奇数长度）' : '') + '。经验初选为 N=' + est.N + '。';
      else if (R.ok) v = '实测满足阻带衰减要求。';
      if (!R.ok && P.win !== 'auto' && R.tableAs < P.As && win !== 'kaiser') v += ' 所选' + WINS[win].name + '表中衰减 ' + R.tableAs + ' dB 低于要求。';
      verdict.innerHTML = v;
    }
    function updateTables() {
      // 窗函数表（总是显示）
      winBox.innerHTML = '<table class="tbl" style="width:auto"><thead><tr><th>窗</th><th class="c">主瓣宽度</th><th class="c">旁瓣峰值</th><th class="c">阻带最小衰减</th><th class="c">加窗后过渡带宽</th><th class="l">表达式（0≤n≤N−1）</th></tr></thead><tbody>' +
        ['rect', 'hann', 'hamming', 'blackman', 'kaiser'].map(k => '<tr class="' + (R && R.win === k ? 'hl' : '') + '"><td>' + WINS[k].name + '</td><td class="c">' + WINS[k].mainlobe + 'π/N</td><td class="c">' + WINS[k].sidelobe + ' dB</td><td class="c">' + WINS[k].As + ' dB</td><td class="c">' + WINS[k].trans + 'π/N</td><td class="l">' + UI.tex.render(WIN_TEX[k]('N-1', 7.865), false) + '</td></tr>').join('') +
        '</tbody></table><div class="note" style="margin-top:6px">数据来自知识库引用的课件 5.3 窗函数表（经验值）；凯塞窗一行为 β=7.865 时的值。模拟卷题面给出的窗函数表使用“加窗后过渡带宽”一列。</div>';
      if (!R || R.error) { scanBox.innerHTML = ''; coefBox.innerHTML = ''; return; }
      // 长度扫描
      const { est, win, beta, wc, e, N } = R;
      const lo = Math.max(3, Math.min(est.N, N) - 4), hi = Math.max(est.N, N, R.strict && R.strict.N ? R.strict.N : 0) + 3;
      const needOdd = P.type === 'highpass' || P.type === 'bandstop';
      let s = '<table class="tbl" style="width:auto"><thead><tr><th class="c">N</th><th class="c">类型</th><th class="c">实测 As (dB)</th><th class="c">≥ ' + P.As + '?</th><th>说明</th></tr></thead><tbody>';
      for (let k = lo; k <= Math.min(hi, lo + 24); k++) {
        const dd = DSP.fir.design(P.type, win, k, wc, beta);
        const mm = DSP.fir.measure(dd.h, P.type, e);
        const note = [];
        if (k === est.N) note.push('经验初选');
        if (R.strict && k === R.strict.N) note.push('严格达标最短');
        if (needOdd && k % 2 === 0) note.push('偶数：II 型 H(π)=0，' + TYPES[P.type] + '不可用');
        s += '<tr class="' + (k === N ? 'hl' : '') + '" data-n="' + k + '" style="cursor:pointer"><td class="c">' + k + '</td><td class="c">' + dd.lpType + '</td><td class="c">' + f(mm.stopAtt, 3) + '</td><td class="c">' + (mm.stopAtt >= P.As - 1e-9 ? '✓' : '✗') + '</td><td>' + note.join('；') + '</td></tr>';
      }
      scanBox.innerHTML = s + '</tbody></table><div class="note" style="margin-top:6px">实测 As 随 N 不是严格单调的（旁瓣位置随 N 移动）。点击一行可用该长度（切换为手动）。</div>';
      scanBox.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { P.nMode = 'manual'; P.N = +tr.dataset.n; nSeg.set('manual', true); nN.set(P.N, true); syncVis(); recompute(); }));
      // 系数
      const half = Math.ceil(N / 2);
      coefBox.innerHTML = '<table class="tbl" style="width:auto"><thead><tr><th class="c">n</th><th class="c">h_d(n)</th><th class="c">w(n)</th><th class="c">h(n)</th><th class="c">= h(' + (N - 1) + '−n)</th></tr></thead><tbody>' +
        K.range(0, half - 1).map(k => '<tr><td class="c">' + k + '</td><td class="c">' + f(R.d.hd[k], 6) + '</td><td class="c">' + f(R.d.w[k], 6) + '</td><td class="c">' + f(R.d.h[k], 6) + '</td><td class="c">n=' + (N - 1 - k) + '</td></tr>').join('') +
        '</tbody></table><div class="note" style="margin-top:6px">偶对称，只列前一半（n=0…' + (half - 1) + '）。完整系数可用右上角“导出结果”。</div>';
    }

    function applyParams(p) {
      Object.assign(P, p);
      typeSel.set(P.type, true); wpN.set(P.wp, true); wsN.set(P.ws, true); wp1N.set(P.wp1, true); wp2N.set(P.wp2, true); ws1N.set(P.ws1, true); ws2N.set(P.ws2, true);
      asN.set(P.As, true); winSel.set(P.win, true); betaT.set(P.betaAuto, true); betaN.set(P.beta, true); nSeg.set(P.nMode, true); nN.set(P.N, true);
      wcSeg.set(P.wcMode, true); wcN.set(P.wc, true); wc1N.set(P.wc1, true); wc2N.set(P.wc2, true); scaleSeg.set(P.scale, true);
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
        return { json: { params: P, window: R.win, beta: R.beta, N: R.N, wc: R.wc, h: R.d.h, measuredAs: R.m.stopAtt, tableN: R.est.N, strictN: R.strict && R.strict.N, linearPhaseType: R.d.lpType },
          csv: K.csv(['n', 'h_d(n)', 'w(n)', 'h(n)'], K.range(0, R.N - 1).map(k => [k, R.d.hd[k], R.d.w[k], R.d.h[k]])) };
      }
    };
  }

  const LP_TYPES = `
| 类型 | 对称性 | 长度 N | 强制零点 | 能设计 | 幅度函数 |
| --- | --- | --- | --- | --- | --- |
| I | 偶对称 $h(n)=h(N-1-n)$ | 奇数 | 无 | 低通、高通、带通、带阻 | $\\sum a(n)\\cos(\\omega n)$ |
| II | 偶对称 | 偶数 | $H(e^{j\\pi})=0$（$z=-1$） | 低通、带通（**不能高通、带阻**） | $\\sum b(n)\\cos[\\omega(n-\\frac12)]$ |
| III | 奇对称 $h(n)=-h(N-1-n)$ | 奇数 | $H(e^{j0})=H(e^{j\\pi})=0$ | 带通（微分器、希尔伯特变换器） | $\\sum c(n)\\sin(\\omega n)$ |
| IV | 奇对称 | 偶数 | $H(e^{j0})=0$（$z=1$） | 高通、带通（不能低通、带阻） | $\\sum d(n)\\sin[\\omega(n-\\frac12)]$ |

- 四类都满足线性相位，群延迟 $\\tau=\\alpha=\\frac{N-1}{2}$；偶对称 $\\theta(\\omega)=-\\alpha\\omega$，奇对称 $\\theta(\\omega)=\\frac\\pi2-\\alpha\\omega$。
- 零点成组出现：$z_0$、$1/z_0$、$z_0^*$、$1/z_0^*$（单位圆上的零点只需共轭成对，实轴上的只需倒数成对）。
- 窗函数法得到的都是偶对称（I/II 型），因此**高通、带阻必须取奇数 N**。
`;
  const theory = `
## 窗函数法步骤

1. 由指标求过渡带 $\\Delta\\omega$，按阻带衰减 $A_s$ 查窗函数表选窗（表中“阻带最小衰减”$\\ge A_s$ 且过渡带最窄）。
2. 经验初选长度：$N\\ge\\dfrac{k\\pi}{\\Delta\\omega}$（$k\\pi/N$ 为表中“加窗后过渡带宽”），向上取整；高通、带阻取奇数。
3. $\\omega_c$ 取过渡带中点，$\\alpha=\\frac{N-1}{2}$，写出 $h_d(n)$：
$$h_d(n)=\\frac{\\sin[\\omega_c(n-\\alpha)]}{\\pi(n-\\alpha)}\\quad(\\text{低通})$$
4. $h(n)=h_d(n)w(n)$，$0\\le n\\le N-1$；窗函数分母为 $N-1$，例如汉明窗 $w(n)=0.54-0.46\\cos\\frac{2\\pi n}{N-1}$。
5. **实测验证**：表中数值是经验值，按表初选的 $N$ 可能不达标，需逐个长度实测。

## 窗的作用

- 截断 $h_d(n)$ ⇔ 频域与窗谱卷积：主瓣宽度决定**过渡带**，旁瓣决定**阻带衰减与通带波动**。
- 矩形窗紧靠过渡带的第一旁瓣约 −21 dB（吉布斯过冲），**不随 N 降低**；加长 N 只让过渡带变窄。阻带边缘固定时，第一旁瓣随 N 增大移进过渡带，实测阻带衰减只缓慢增加（例：$\\omega_p=0.3\\pi$、$\\omega_s=0.5\\pi$ 时 N=11 约 21.3 dB，N=51 约 29.9 dB，N=151 约 38.3 dB），远不如换窗有效。
- 换用旁瓣更低的窗（汉宁、汉明、布莱克曼）提高衰减，代价是主瓣变宽、需要更长的 N。
- 凯塞窗用 β 连续调节：$\\beta=0.1102(A_s-8.7)$（$A_s>50$），$N\\approx\\frac{A_s-7.95}{2.285\\Delta\\omega}+1$。

${LP_TYPES}

> [!src] 依据
> 知识库《FIR 滤波器设计》（课件 5.1～5.3，窗函数表 p40/p52），原创模拟卷 A/B 第八题及其 V1.2 答案（经验初选 33／31，严格达标 35／33）。
`;
  const mistakes = `
## FIR 设计常见错误

| 错误 | 正确做法 |
| --- | --- |
| 把 $N$ 当阶数 | 本课程 $N$ 为**长度**，阶数 $N-1$，$\\alpha=\\frac{N-1}{2}$ |
| 窗函数分母写成 $N$ | 课件约定分母 $N-1$：$\\cos\\frac{2\\pi n}{N-1}$ |
| 高通/带阻取偶数 $N$ | II 型 $H(e^{j\\pi})=0$，必须奇数 |
| 以为按表初选的 $N$ 一定达标 | 表是经验值，需实测；不达标就增加 $N$ |
| 用“旁瓣峰值”一列选窗 | 选窗看“阻带最小衰减”（加窗后），如汉明 53 dB 而非 −41 dB |
| 矩形窗靠加长 $N$ 提高衰减 | 最大旁瓣（约 −21 dB）由窗形决定、不随 $N$ 降低；固定阻带边缘时衰减只缓慢增加，应换窗 |
| $\\omega_c$ 取通带边缘 | 取过渡带中点 $\\frac{\\omega_p+\\omega_s}{2}$ |
| 高通 $h_d(n)$ 漏掉 $\\delta(n-\\alpha)$ | $h_d(n)=\\delta(n-\\alpha)-\\frac{\\sin[\\omega_c(n-\\alpha)]}{\\pi(n-\\alpha)}$（$\\alpha$ 为整数） |
`;
  const examples = [
    { title: '模拟卷 A 八：汉明低通', source: '原创模拟卷A 八（知识库 V1.2 答案）', body: '$\\omega_p=0.3\\pi$，$\\omega_s=0.5\\pi$，$A_s\\ge50$ dB，窗函数表用“加窗后过渡带宽”一列。',
      steps: ['$\\Delta\\omega=0.2\\pi$；$A_s\\ge50$ dB → 汉明窗（53 dB，$6.6\\pi/N$）。', '经验初选：$N\\ge6.6\\pi/0.2\\pi=33$，$N=33$。', '$\\omega_c=0.4\\pi$，$\\alpha=16$，$h_d(n)=\\frac{\\sin[0.4\\pi(n-16)]}{\\pi(n-16)}$，$w(n)=0.54-0.46\\cos\\frac{2\\pi n}{32}$。', '实测：$N=33$ 时 44.935 dB（未达 50），$N=34$ 时 49.064 dB，$N=35$ 时 51.161 dB → 严格达标最短 $N=35$。'],
      load: PRESETS[0].p },
    { title: '模拟卷 B 八：汉宁高通', source: '原创模拟卷B 八（知识库 V1.2 答案）', body: '$\\omega_s=0.4\\pi$，$\\omega_p=0.6\\pi$，$A_s\\ge40$ dB。',
      steps: ['$\\Delta\\omega=0.2\\pi$；$A_s\\ge40$ → 汉宁窗（44 dB，$6.2\\pi/N$）。', '$N\\ge31$，且高通须奇数，$N=31$（经验初选）。', '$\\omega_c=0.5\\pi$，$\\alpha=15$，$h_d(n)=\\delta(n-15)-\\frac{\\sin[0.5\\pi(n-15)]}{\\pi(n-15)}$。', '实测 31：39.069 dB 未达标；32 为偶数（II 型，$H(\\pi)=0$）不可用；33：43.930 dB → 严格达标 $N=33$。'],
      load: PRESETS[2].p }
  ];

  const R_ = DSP.exam;
  const WIN_ORDER = ['rect', 'hann', 'hamming', 'blackman'];
  const practice = { generators: [
    { id: 'len', title: '选窗与经验初选长度', make(r) {
      const type = r() < 0.6 ? 'lowpass' : 'highpass';
      const a = [0.2, 0.25, 0.3, 0.35][R_.randInt(r, 0, 3)], dw = [0.1, 0.15, 0.2, 0.25][R_.randInt(r, 0, 3)];
      const As = [18, 30, 40, 45, 50, 60, 70][R_.randInt(r, 0, 6)];
      const e = type === 'lowpass' ? { wp: a * PI, ws: (a + dw) * PI } : { ws: a * PI, wp: (a + dw) * PI };
      const est = DSP.fir.tableEstimate(type, e, As);
      const code = WIN_ORDER.indexOf(est.win) + 1;
      return { title: 'FIR ' + TYPES[type], statement: '线性相位 FIR ' + TYPES[type] + '：' + (type === 'lowpass' ? '$\\omega_p=' + a + '\\pi$，$\\omega_s=' + f(a + dw) + '\\pi$' : '$\\omega_s=' + a + '\\pi$，$\\omega_p=' + f(a + dw) + '\\pi$') + '，$A_s\\ge' + As + '$ dB。窗函数表：矩形 21 dB/$1.8\\pi/N$，汉宁 44 dB/$6.2\\pi/N$，汉明 53 dB/$6.6\\pi/N$，布莱克曼 74 dB/$11\\pi/N$。求所选窗编号（1 矩形 2 汉宁 3 汉明 4 布莱克曼）、经验初选长度 $N$、$\\omega_c/\\pi$。',
        fields: [{ key: 'w', label: '\\text{窗编号}', answer: code, integer: true, hint: '表中阻带最小衰减 ≥ As 且过渡带最窄' }, { key: 'N', label: 'N', answer: est.N, integer: true, hint: type === 'highpass' ? '向上取整，高通须为奇数' : '向上取整' }, { key: 'wc', label: '\\omega_c/\\pi', answer: (2 * a + dw) / 2 }],
        solution: '$\\Delta\\omega=' + dw + '\\pi$，选' + WINS[est.win].name + '；$N\\ge' + WINS[est.win].trans + '/' + dw + '=' + f(est.raw, 3) + '$' + (est.parityFixed ? '，取偶数后 +1' : '') + '，$N=' + est.N + '$；$\\omega_c=' + f((2 * a + dw) / 2) + '\\pi$。' };
    } },
    { id: 'hd', title: '理想冲激响应取值', make(r) {
      const N = [11, 15, 21, 25][R_.randInt(r, 0, 3)], wc = [0.25, 0.3, 0.4, 0.5][R_.randInt(r, 0, 3)];
      const a = (N - 1) / 2, k = R_.randInt(r, 0, N - 1), hp = r() < 0.35;
      const hd = DSP.fir.idealImpulse(hp ? 'highpass' : 'lowpass', N, wc * PI).h;
      return { title: 'h_d(n)', statement: 'FIR ' + (hp ? '高通' : '低通') + '，$N=' + N + '$，$\\omega_c=' + wc + '\\pi$。求 $\\alpha$ 与 $h_d(' + k + ')$。',
        fields: [{ key: 'a', label: '\\alpha', answer: a }, { key: 'h', label: 'h_d(' + k + ')', answer: hd[k], hint: k === a ? (hp ? '$1-\\omega_c/\\pi$' : '$\\omega_c/\\pi$') : (hp ? '$-\\frac{\\sin[\\omega_c(n-\\alpha)]}{\\pi(n-\\alpha)}$' : '$\\frac{\\sin[\\omega_c(n-\\alpha)]}{\\pi(n-\\alpha)}$') }],
        solution: '$\\alpha=' + a + '$，$h_d(' + k + ')=' + f(hd[k], 6) + '$。' };
    } },
    { id: 'type', title: '线性相位类型', make(r) {
      const N = R_.randInt(r, 6, 13), anti = r() < 0.4;
      const t = anti ? (N % 2 ? 3 : 4) : (N % 2 ? 1 : 2);
      const hpOK = t === 1 || t === 4 ? 1 : 0;
      return { title: '四类线性相位', statement: '长度 $N=' + N + '$ 的 FIR，$h(n)=' + (anti ? '-' : '') + 'h(N-1-n)$。求类型编号（1～4）、群延迟 $\\tau$，以及能否设计高通（1 能 0 不能）。',
        fields: [{ key: 't', label: '\\text{类型}', answer: t, integer: true }, { key: 'tau', label: '\\tau', answer: (N - 1) / 2 }, { key: 'hp', label: '\\text{高通}', answer: hpOK, integer: true, hint: '看 ω=π 是否被强制为零' }],
        solution: (anti ? '奇' : '偶') + '对称、N ' + (N % 2 ? '奇' : '偶') + ' → ' + ['I', 'II', 'III', 'IV'][t - 1] + ' 型；$\\tau=' + f((N - 1) / 2) + '$；' + (hpOK ? '能' : '不能') + '设计高通。' };
    } }
  ] };

  UI.registerModule({ id: 'fir', title: 'FIR 窗函数法设计', nav: 'FIR 窗函数设计', icon: 'fir', group: '第二阶段 · 系统与滤波器',
    desc: '窗函数表选窗 · 经验初选与严格达标 · 四类线性相位 · 吉布斯现象', theory, mistakes, examples, practice, mount });
})();
