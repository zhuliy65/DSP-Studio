#!/usr/bin/env node
/**
 * DSP Studio · 核心算法单元测试（Node 内置 assert，无依赖）
 *   node tests/js/unit.js
 * 期望值的来源写在每条用例旁：手算（题面可直接推出）、知识库 V1.2 已核验的答案，或任务说明中给出的核验值。
 * 不使用“先跑实现再抄输出”的期望值。另有两条回归用例对应开发中修过的缺陷。
 * 注意：这是开发者自测，不等于独立验收；独立的 Python 验证见 verify/。
 */
'use strict';
const path = require('path');
require(path.resolve(__dirname, '../../src/core/index.node.js'));
const DSP = globalThis.DSP, C = DSP.C, PI = Math.PI;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
function near(a, b, tol, what) {
  if (!(Math.abs(a - b) <= tol)) throw new Error((what || '') + ' 实际 ' + a + '，期望 ' + b + '（容限 ' + tol + '）');
}
function nearC(z, re, im, tol, what) { near(z.re, re, tol, (what || '') + ' 实部'); near(z.im, im, tol, (what || '') + ' 虚部'); }

// ---------------- 判分 ----------------
t('判分：atol/rtol 传 undefined 时仍用默认容限（回归：曾导致所有非整数答案判错）', () => {
  const E = DSP.exam;
  if (!E.checkAnswer('2.5', 2.5, { integer: undefined, atol: undefined, rtol: undefined }).ok) throw new Error('2.5 应判对');
  if (E.checkAnswer('2.6', 2.5, { atol: undefined }).ok) throw new Error('2.6 不应判对');
  if (!E.checkAnswer('3', 3, { integer: true }).ok) throw new Error('整数 3 应判对');
  if (E.checkAnswer('3.4', 3, { integer: true }).ok) throw new Error('整数题 3.4 不应判对');
});
t('判分：等价复数写法（手算 −2+2j = 2√2∠135°）', () => {
  ['-2+2j', '2j-2', '2√2∠135°', '2.828427e^(j3π/4)'].forEach(s => { if (!DSP.exam.checkAnswer(s, { re: -2, im: 2 }).ok) throw new Error(s + ' 应判对'); });
});

// ---------------- 表达式解析 ----------------
t('表达式：1/2j = −0.5j、3∠90° = 3j、"1..2" 报错（verify/接口说明.md 补充口径）', () => {
  nearC(DSP.cexpr.evaluate('1/2j'), 0, -0.5, 1e-12, '1/2j');
  nearC(DSP.cexpr.evaluate('3∠90°'), 0, 3, 1e-12, '3∠90°');
  let threw = false; try { DSP.cexpr.evaluate('1..2'); } catch (e) { threw = true; }
  if (!threw) throw new Error('1..2 应报错');
});

// ---------------- DFT / FFT ----------------
t('DFT：{1,2,3,4} → {10, −2+2j, −2, −2−2j}（手算，W_N=e^{−j2π/N}）', () => {
  const X = DSP.dft.dft([1, 2, 3, 4]);
  [[10, 0], [-2, 2], [-2, 0], [-2, -2]].forEach(([re, im], k) => nearC(X[k], re, im, 1e-12, 'X(' + k + ')'));
});
t('IDFT 系数 1/N：IDFT(DFT(x)) = x', () => {
  const x = [1, -2, 0.5, 3, 0, 2, -1, 4];
  DSP.dft.idft(DSP.dft.dft(x)).forEach((z, n) => nearC(z, x[n], 0, 1e-12, 'x(' + n + ')'));
});
t('FFT 倒位序：N=8 → 0,4,2,6,1,5,3,7（手算）', () => {
  const r = DSP.fft.bitReversedOrder(8);
  if (r.join(',') !== '0,4,2,6,1,5,3,7') throw new Error(r.join(','));
});
t('FFT 与 DFT 一致（16 点）', () => {
  const x = Array.from({ length: 16 }, (_, n) => Math.cos(0.7 * n) + 0.3 * n);
  const A = DSP.fft.fft(x), B = DSP.dft.dft(x);
  const XA = A.X || A;
  XA.forEach((z, k) => nearC(z, B[k].re, B[k].im, 1e-9, 'X(' + k + ')'));
});

// ---------------- 卷积 ----------------
t('线性卷积 {1,2,3}*{1,1,1} = {1,3,6,5,3}；4 点循环卷积 = {4,3,6,5}（手算）', () => {
  const y = DSP.conv.linconv([1, 2, 3], [1, 1, 1]).y;
  if (y.join(',') !== '1,3,6,5,3') throw new Error('线性 ' + y);
  const c = DSP.conv.circconvDef([1, 2, 3], [1, 1, 1], 4).y.map(z => z.re);
  if (c.join(',') !== '4,3,6,5') throw new Error('循环 ' + c);
});

// ---------------- 窗函数 ----------------
t('汉宁窗 N=5（分母 N−1）= {0, 0.5, 1, 0.5, 0}（手算）', () => {
  DSP.win.window('hann', 5).forEach((v, i) => near(v, [0, 0.5, 1, 0.5, 0][i], 1e-12, 'w(' + i + ')'));
});
t('凯塞 β(As=60) = 0.1102×51.3 = 5.65326（手算）', () => near(DSP.win.kaiserBeta(60), 5.65326, 1e-9));

// ---------------- Z 变换 ----------------
t('Z：z²/((z−0.5)(z−2))，0.5<|z|<2 → h(0)=−1/3，h(−1)=−2/3（手算部分分式）', () => {
  const zeros = [C.c(0, 0), C.c(0, 0)], poles = [C.c(0.5, 0), C.c(2, 0)];
  const rocs = DSP.zsys.rocOptions(zeros, poles);
  if (rocs.length !== 3) throw new Error('应有 3 种 ROC');
  const mid = rocs[1];
  if (!mid.stable || mid.causal) throw new Error('中间 ROC 应稳定、非因果');
  if (!rocs[2].causal || rocs[2].stable) throw new Error('|z|>2 应因果、不稳定');
  const r = DSP.zsys.inverse(zeros, poles, 1, mid, -1, 0);
  near(r.h[0].re, -2 / 3, 1e-9, 'h(−1)'); near(r.h[1].re, -1 / 3, 1e-9, 'h(0)');
});

// ---------------- IIR ----------------
t('IIR 模拟卷 B 七2：N=4，Ωc ∈ [0.74393, 0.88443]（知识库 V1.2）', () => {
  const o = DSP.iir.buttOrder(0.2 * PI, 0.5 * PI, 1, 20);
  if (o.N !== 4) throw new Error('N=' + o.N);
  near(o.WcPass, 0.74393, 6e-6, 'Ωc 下界'); near(o.WcStop, 0.88443, 6e-6, 'Ωc 上界');
});
t('IIR B 七2 取 Ωc=0.8：通带 0.5903 dB、阻带 23.48 dB（任务说明中的核验值）', () => {
  const r = DSP.iir.designDigital({ method: 'impinv', type: 'lowpass', T: 1, wp: 0.2 * PI, ws: 0.5 * PI, Ap: 1, As: 20, cutoff: 'custom', cutoffValue: 0.8 });
  near(r.meas.passLoss, 0.5903, 6e-5, '通带最大衰减'); near(r.meas.stopAtt, 23.48, 6e-3, '阻带最小衰减');
  if (!r.ok) throw new Error('应满足指标');
});
t('IIR 模拟卷 B 七1：3/((s+1)(s+4))，T=0.5 → b₁=0.5(e^{−0.5}−e^{−2})，a₁=−(e^{−0.5}+e^{−2})，a₂=e^{−2.5}（手算）', () => {
  const d = DSP.iir.impulseInvariance({ z: [], p: [C.c(-1, 0), C.c(-4, 0)], k: 3 }, 0.5);
  near(d.b[1], 0.5 * (Math.exp(-0.5) - Math.exp(-2)), 1e-12, 'b1');
  near(d.a[1], -(Math.exp(-0.5) + Math.exp(-2)), 1e-12, 'a1');
  near(d.a[2], Math.exp(-2.5), 1e-12, 'a2');
});
t('IIR 模拟卷 A 七：双线性 T=2、Ωc=tan(0.2π) → b=0.42081、a₁=−0.15838（知识库 V1.2）', () => {
  const Oc = Math.tan(0.2 * PI);
  const d = DSP.iir.bilinear({ z: [], p: [C.c(-Oc, 0)], k: Oc }, 2);
  near(d.b[0], 0.42081, 6e-6, 'b0'); near(d.b[1], 0.42081, 6e-6, 'b1'); near(d.a[1], -0.15838, 6e-6, 'a1');
});
t('数字零点：分子补齐到分母长度、去掉首部数值零（回归：曾出现 10¹⁴ 量级假零点）', () => {
  const z1 = DSP.iir.zerosOfB([2e-17, 1, -0.5], 3);
  if (z1.length !== 1) throw new Error('应只有 1 个零点，得到 ' + z1.length);
  nearC(z1[0], 0.5, 0, 1e-12, '零点');
  const z2 = DSP.iir.zerosOfB([1], 3);
  if (z2.length !== 2 || z2.some(z => C.abs(z) > 1e-12)) throw new Error('1/(1+a1z⁻¹+a2z⁻²) 应有二重零点 z=0');
  const r = DSP.iir.designDigital({ method: 'impinv', type: 'lowpass', T: 1, wp: 0.2 * PI, ws: 0.5 * PI, Ap: 1, As: 20, cutoff: 'custom', cutoffValue: 0.8 });
  if (r.digital.zeros.some(z => C.abs(z) > 100)) throw new Error('出现假零点');
});

// ---------------- FIR ----------------
t('FIR 模拟卷 A 八：汉明，初选 33（44.935 dB），34（49.064），严格 35（51.161）（任务说明核验值）', () => {
  const F = DSP.fir, e = { wp: 0.3 * PI, ws: 0.5 * PI };
  const est = F.tableEstimate('lowpass', e, 50);
  if (est.win !== 'hamming' || est.N !== 33) throw new Error(est.win + ' ' + est.N);
  [[33, 44.935], [34, 49.064], [35, 51.161]].forEach(([N, A]) => near(F.measure(F.design('lowpass', 'hamming', N, 0.4 * PI).h, 'lowpass', e).stopAtt, A, 6e-4, 'N=' + N));
  if (F.minimalLength('lowpass', 'hamming', e, 50, null, 3).N !== 35) throw new Error('严格长度应为 35');
});
t('FIR 模拟卷 B 八：汉宁高通，初选 31（39.069 dB），严格 33（43.930），N=32 为 II 型 H(π)=0', () => {
  const F = DSP.fir, e = { wp: 0.6 * PI, ws: 0.4 * PI };
  const est = F.tableEstimate('highpass', e, 40);
  if (est.win !== 'hann' || est.N !== 31) throw new Error(est.win + ' ' + est.N);
  near(F.measure(F.design('highpass', 'hann', 31, 0.5 * PI).h, 'highpass', e).stopAtt, 39.069, 6e-4, 'N=31');
  near(F.measure(F.design('highpass', 'hann', 33, 0.5 * PI).h, 'highpass', e).stopAtt, 43.930, 6e-4, 'N=33');
  if (F.minimalLength('highpass', 'hann', e, 40, null, 3).N !== 33) throw new Error('严格长度应为 33');
  const d32 = F.design('highpass', 'hann', 32, 0.5 * PI);
  if (d32.lpType !== 'II') throw new Error('N=32 应为 II 型');
  near(F.magAt(d32.h, PI), 0, 1e-12, '|H(π)|');
});

// ---------------- v1.0.1 独立验收问题的回归用例（期望值来自手算或独立验收报告，不抄实现输出） ----------------
t('v1.0.1 S08：impinv 关键系数 b1=0.1(e^{-0.3}−e^{-0.4})=0.0070498，答 0 判错、答 0.00705 判对', () => {
  const E = DSP.exam, b1 = 0.1 * (Math.exp(-0.3) - Math.exp(-0.4));
  if (E.checkAnswer('0', b1).ok) throw new Error('0 不应判对');
  if (!E.checkAnswer('0.00705', b1).ok) throw new Error('0.00705 应判对');
  if (E.checkAnswer('0.01', b1).ok) throw new Error('0.01 不应判对');
  if (!E.checkAnswer('0.33', 1 / 3).ok || E.checkAnswer('0.32', 1 / 3).ok) throw new Error('两位小数规则被破坏');
  if (!E.checkAnswer('0.011', 0).ok || E.checkAnswer('0.02', 0).ok) throw new Error('期望 0 的规则被破坏');
});
t('v1.0.1 S09：目标 1 时 0.989 与 1.011 对称判对，越界 1e-6 判错，整数不放宽', () => {
  const E = DSP.exam;
  ['0.989', '1.011'].forEach(v => { if (!E.checkAnswer(v, 1).ok) throw new Error(v + ' 应判对'); });
  ['0.988999', '1.011001'].forEach(v => { if (E.checkAnswer(v, 1).ok) throw new Error(v + ' 应判错'); });
  if (E.checkAnswer('-3.001', -3, { integer: true }).ok) throw new Error('整数题不应放宽');
  if (E.checkAnswer('1e309', 1).ok || E.checkAnswer('NaN', 0).ok) throw new Error('非法输入应判错');
});
t('v1.0.1 S07：非零支撑区间（两端零、内部零、全零）', () => {
  const S = DSP.seq;
  const r = S.support(S.seq(-1, [1, 4, 2, 1, 0]));          // 非零 −1…2（手算）
  if (r.first !== -1 || r.last !== 2) throw new Error(JSON.stringify(r));
  const y = S.support(S.flipShift(S.seq(-1, [1, 4, 2, 1, 0]), -1));   // x(−1−n)：[−1−2, −1−(−1)] = [−3, 0]
  if (y.first !== -3 || y.last !== 0) throw new Error(JSON.stringify(y));
  const h = S.support(S.seq(0, [0, 3, 0, 0, 5, 0]));         // 内部零不影响端点：1…4
  if (h.first !== 1 || h.last !== 4) throw new Error(JSON.stringify(h));
  if (S.support(S.seq(2, [0, 0, 0])) !== null) throw new Error('全零序列应无非零区间');
});
t('v1.0.1 S05/S06：严格达标搜索使用实际截止频率；不按表值预判（独立验收：0.45π→67，52.2917 dB；布莱克曼 81 dB→106，81.9361 dB）', () => {
  const F = DSP.fir, e = { wp: 0.3 * PI, ws: 0.5 * PI };
  const a = F.minimalLength('lowpass', 'hamming', e, 50, null, 3, 400, 0.45 * PI);
  if (a.N !== 67) throw new Error('0.45π 应为 67，得到 ' + a.N);
  near(a.As, 52.2917, 6e-4, 'N=67 的衰减');
  const b = F.minimalLength('lowpass', 'blackman', e, 81, null, 3, 400);
  if (b.N !== 106) throw new Error('布莱克曼 81 dB 应为 106，得到 ' + b.N);
  near(b.As, 81.9361, 6e-4, 'N=106 的衰减');
  if (F.minimalLength('lowpass', 'rect', e, 50, null, 3, 60).N !== null) throw new Error('矩形窗 50 dB 在 N≤60 内不应找到');
});
t('v1.0.1 S02：直流与奈奎斯特谱线幅度 A·L·|cosφ|=128（L=128、A=1、φ=0），普通频点 A·L/2=64（手算）', () => {
  const W = DSP.win;
  near(W.toneTheory(1, 0, 0, 12800, 128, 128, 'rect').value, 128, 1e-9, '直流');
  near(W.toneTheory(1, 0, 6400, 12800, 128, 128, 'rect').value, 128, 1e-9, '奈奎斯特');
  near(W.toneTheory(1, PI / 2, 0, 12800, 128, 128, 'rect').value, 0, 1e-9, '直流 φ=π/2');
  near(W.toneTheory(1, 0, 300, 12800, 128, 128, 'rect').value, 64, 1e-9, '普通频点');
  if (W.toneTheory(1, 0, 6400, 12800, 127, 127, 'rect').kind !== 'noncoherent') throw new Error('奇数 N 没有奈奎斯特谱线');
  if (W.toneTheory(1, 0, 300, 12800, 130, 130, 'rect').value !== null) throw new Error('非相干时不应给理论峰值');
});
t('v1.0.1 S03/S04：矩形窗第一零点 2π/L（fs=12800、L=128 时 ±100 Hz）；汉宁窗整周期时 |X(4)|≠0', () => {
  const W = DSP.win;
  near(W.windowMetrics('rect', 128).halfWidth * 12800 / (2 * PI), 100, 1e-6, '矩形窗主瓣半宽 Hz');
  if (W.minLengthToResolve('rect', 40, 12800) !== 320) throw new Error('矩形窗 Δf=40 Hz 应需 L=fs/Δf=320');
  const s = W.sampleTones([{ A: 1, f: 300, phi: 0 }], 12800, 128, 'hann');
  const X = W.dftMag(s.x, 128);
  if (!(C.abs(X[4]) > 1)) throw new Error('汉宁窗 k=4 应明显不为 0（独立验收 NumPy：k=2 约 16.05）');
  near(C.abs(X[2]), 16.05, 0.01, 'k=2');
});
t('v1.0.1 S01：零极点精确相消按重数约简；近而未消不约简', () => {
  const Z = DSP.zsys;
  const r = Z.reduce([C.c(1, 0)], [C.c(1, 0)]);
  if (r.poles.length || r.zeros.length || r.cancelled.length !== 1) throw new Error('(z−1)/(z−1) 应约简为 1');
  const ro = Z.rocOptions(r.zeros, r.poles);
  if (ro.length !== 1 || !ro[0].stable) throw new Error('约简为常数后 ROC 为整个平面且稳定');
  const r2 = Z.reduce([C.c(1, 0)], [C.c(1, 0), C.c(1, 0)]);
  if (r2.poles.length !== 1 || Z.rocOptions(r2.zeros, r2.poles).some(o => o.stable)) throw new Error('二重极点只消一重，单位圆极点仍不稳定');
  const r3 = Z.reduce([C.c(1.0005, 0)], [C.c(1, 0)]);
  if (r3.cancelled.length || r3.near.length !== 1) throw new Error('近而未消不应约简');
});
t('v1.0.1 S12：零幅度谱线相位无定义（相对阈值）', () => {
  const X = DSP.dft.dft([1, 1, 1, 1, 1, 1, 1, 1].map(v => C.c(v, 0)), 8);
  const ph = DSP.dft.phaseInfo(X);
  if (!ph.defined[0] || ph.defined.slice(1).some(Boolean)) throw new Error('只有 k=0 的相位有定义');
});
t('v1.0.1 S11：进度文件整包校验（wrong 为 null、缺 history 的文件必须拒绝）', () => {
  const ids = { dft: ['a'], seq: ['fs'] };
  if (DSP.exam.validateProgressFile({ software: 'DSP Studio', practice: { dft: { wrong: null } } }, ids).ok) throw new Error('坏文件应拒绝');
  const mixed = DSP.exam.validateProgressFile({ software: 'DSP Studio', practice: { seq: { wrong: [], history: [] }, dft: { wrong: [] } } }, ids);
  if (mixed.ok) throw new Error('混合文件应整包拒绝');
  const good = DSP.exam.validateProgressFile({ software: 'DSP Studio', practice: { dft: { attempts: 1, correct: 1, wrong: [], history: [{ gen: 'a', seed: 3, ok: true }] }, xx: {} } }, ids);
  if (!good.ok || good.ignored[0] !== 'xx') throw new Error('有效文件应通过，未知模块应忽略');
});

console.log('\n单元测试：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
