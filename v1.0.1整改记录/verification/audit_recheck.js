#!/usr/bin/env node
/**
 * v1.0.1 · 数学与动态解释一致性检查的复核脚本（Node，无浏览器、无依赖）
 *
 * 用法：node audit_recheck.js <工程 src 目录>      例：node audit_recheck.js ../../src
 *       同一脚本也可指向 v1.0.0 原始快照的 src 目录，得到修复前的结果。
 *
 * 做法：用最小的 UI 桩加载 core 与各模块，取出题型生成器、原理文字等，
 * 在随机种子上**独立重算**（本文件内自写的卷积、倒位序、混叠判断等），检查题面/解析/标签与真实计算是否一致。
 * 每项输出 PASS/FAIL 与反例，最后一行是机器可读的 RECHECK_SUMMARY。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '../../src')) + path.sep;

// ---- 最小 UI 桩：只为让模块文件能被 require，并收集 registerModule 的定义 ----
const MODS = {};
globalThis.UI = { registerModule: (d) => { MODS[d.id] = d; }, h: () => ({}), w: {} };
const DSP = require(ROOT + 'core/index.node.js');
for (const f of ['ui/plot.js', 'ui/labkit.js', 'ui/butterfly.js', 'ui/tex.js']) { try { require(ROOT + f); } catch (e) { /* 绘图等与本检查无关 */ } }
UI.tex = UI.tex || { render: s => s };
UI.doc = UI.doc || { render: s => s, inline: s => s };
for (const m of ['seq', 'conv', 'dft', 'leakage', 'fft', 'block', 'ztrans', 'iir', 'fir', 'train']) { try { require(ROOT + 'modules/' + m + '.js'); } catch (e) { console.error('加载失败', m, e.message); } }
const C = DSP.C, PI = Math.PI;
const gen = (mod, id) => MODS[mod].practice.generators.find(g => g.id === id);
const make = (g, s) => g.make(DSP.exam.rng(s));

// ---- 独立的小工具（不调用被测实现） ----
function linconv(a, b) { const y = new Array(a.length + b.length - 1).fill(0); a.forEach((u, i) => b.forEach((v, j) => { y[i + j] += u * v; })); return y; }
function bitrev(i, M) { let r = 0; for (let k = 0; k < M; k++) if (i & (1 << k)) r |= 1 << (M - 1 - k); return r; }
function overlapNonzero(x, N) { const c = {}; x.forEach((v, n) => { if (v !== 0) c[n % N] = (c[n % N] || 0) + 1; }); return Object.values(c).some(k => k > 1); }

const results = [];
function check(id, fn) {
  let r;
  try { r = fn(); } catch (e) { r = { ok: false, detail: '异常：' + e.message }; }
  results.push(Object.assign({ id }, r));
  console.log((r.ok ? 'PASS ' : 'FAIL ') + id + '｜' + r.detail);
}

// A1 FIR：矩形窗“衰减与 N 无关”的说法与实测矛盾
check('A1 FIR 矩形窗文字不得声称阻带衰减与 N 无关', () => {
  const d = MODS.fir;
  const text = [d.theory, d.mistakes].join('\n');
  const bad = /与 N 无关|与 \$N\$ 无关|始终约 21 dB/.test(text);
  const F = DSP.fir, e = { wp: 0.3 * PI, ws: 0.5 * PI };
  const att = [11, 51, 151].map(N => F.measure(F.design('lowpass', 'rect', N, 0.4 * PI).h, 'lowpass', e).stopAtt);
  return { ok: !bad, detail: (bad ? '仍有“与 N 无关/始终约 21 dB”的表述；' : '无此表述；') + '实测 N=11/51/151：' + att.map(a => a.toFixed(2)).join('/') + ' dB（随 N 增加）' };
});

// A4 重叠保留练习：参数必须合法（M < N，每段有效点数 ≥ 1，段数为正整数）
check('A4 重叠保留练习 2000 个种子参数合法', () => {
  const g = gen('block', 'ols'); let bad = 0, ex = '';
  for (let s = 1; s <= 2000; s++) { const p = make(g, s); const S = p.fields[1].answer, k = p.fields[3].answer; if (!(S >= 1) || !Number.isFinite(k) || k <= 0) { bad++; if (!ex) ex = '种子 ' + s + '：' + p.fields.map(f => f.answer).join(','); } }
  return { ok: bad === 0, detail: bad + ' 个不合法' + (ex ? '，例 ' + ex : '') };
});

// A5 IIR：高通/带通/带阻的推导要写出 λc 去归一化（λc≠1 时）
check('A5 IIR 非低通设计在 λc≠1 时推导含“p→p/λc”一步', () => {
  const bad = [];
  [{ method: 'bilinear', type: 'highpass', T: 1, wp: 0.6 * PI, ws: 0.35 * PI, Ap: 1, As: 30, cutoff: 'pass' },
   { method: 'bilinear', type: 'bandpass', T: 1, wp1: 0.4 * PI, wp2: 0.6 * PI, ws1: 0.25 * PI, ws2: 0.8 * PI, Ap: 1, As: 25, cutoff: 'pass' }].forEach(d => {
    const r = DSP.iir.designDigital(d);
    if (Math.abs(r.analog.lambdaC - 1) > 1e-9 && !r.steps.some(s => /λ_c|lambda_c/.test(s.t + s.tex) && /去归一化/.test(s.t))) bad.push(d.type);
  });
  return { ok: !bad.length, detail: bad.length ? '缺少该步：' + bad.join('、') : '高通、带通均有' };
});

// A7 IIR：指标验证必须与“零极点形式”独立求值一致（含 20 阶例子），容差不得因 1e-9 dB 量级误判
check('A7 IIR 指标验证与零极点形式独立求值一致（含 20 阶）', () => {
  const out = [];
  let maxDiff = 0, falseFail = 0, total = 0;
  const specs = [{ wp: 0.1, ws: 0.15, Ap: 0.5, As: 60 }, { wp: 0.1, ws: 0.15, Ap: 0.5, As: 20 }];
  // 加上一批随机规格（固定种子）
  const r = DSP.exam.rng(424242);
  for (let i = 0; i < 120; i++) { const wp = 0.05 + 0.4 * r(); specs.push({ wp, ws: wp + 0.05 + 0.3 * r(), Ap: [0.5, 1, 2, 3][Math.floor(4 * r())], As: [15, 20, 30, 40][Math.floor(4 * r())] }); }
  specs.forEach(sp => {
    if (sp.ws >= 0.98) return;
    const d = DSP.iir.designDigital({ method: 'bilinear', type: 'lowpass', T: 1, wp: sp.wp * PI, ws: sp.ws * PI, Ap: sp.Ap, As: sp.As, cutoff: 'pass' });
    const z = d.digital.zeros, p = d.digital.poles, g = d.digital.gain;
    const H = (w) => { const e = C.expj(w); let n = C.c(g, 0), q = C.c(1, 0); z.forEach(t => { n = C.mul(n, C.sub(e, t)); }); p.forEach(t => { q = C.mul(q, C.sub(e, t)); }); return C.abs(C.div(n, q)); };
    let pmin = Infinity, pmax = 0, smax = 0;
    for (let i = 0; i <= 4000; i++) { const m = H(sp.wp * PI * i / 4000); pmin = Math.min(pmin, m); pmax = Math.max(pmax, m); }
    for (let i = 0; i <= 4000; i++) smax = Math.max(smax, H(sp.ws * PI + (PI - sp.ws * PI) * i / 4000));
    const pass = -20 * Math.log10(pmin), stop = -20 * Math.log10(smax);
    maxDiff = Math.max(maxDiff, Math.abs(pass - d.meas.passLoss), Math.abs(stop - d.meas.stopAtt));
    const indepOk = pass <= sp.Ap + 1e-6 && 20 * Math.log10(pmax / pmin) <= sp.Ap + 1e-6 && stop >= sp.As - 1e-6 && 20 * Math.log10(pmax / smax) >= sp.As - 1e-6;
    total++;
    if (indepOk && !d.ok) falseFail++;
  });
  return { ok: maxDiff < 1e-6 && falseFail === 0, detail: total + ' 个双线性低通设计：与零极点独立求值最大差 ' + maxDiff.toExponential(2) + ' dB；独立判定满足却显示“未满足”的 ' + falseFail + ' 个' };
});

// A8 练习题不得在题面/标签里直接给出答案
check('A8a 序列 x(m−n) 题：追问的样本不是非零区间端点本身', () => {
  const g = gen('seq', 'fs'); let bad = 0, ex = '';
  for (let s = 1; s <= 2000; s++) {
    const p = make(g, s); const a = p.fields[0].answer;
    const ns = p.fields.slice(2).map(f => +(/y\((-?\d+)\)/.exec(f.label) || [])[1]);
    if (ns[0] === a && a !== 0) { bad++; if (!ex) ex = '种子 ' + s; }
  }
  return { ok: bad === 0, detail: bad + ' 个种子追问点恰为起点' + (ex ? '，例 ' + ex : '') };
});
check('A8b 线性卷积题：输入框标签不写出起点下标', () => {
  const g = gen('conv', 'lin'); let bad = 0;
  for (let s = 1; s <= 500; s++) { const p = make(g, s); if (p.fields.slice(1).some(f => /^y\(-?\d+\)$/.test(f.label))) bad++; }
  return { ok: bad === 0, detail: bad + ' 个种子的标签含具体下标' };
});
check('A8c 倒位序题：题面示例不是被问的存储下标，且示例映射正确', () => {
  const g = gen('fft', 'bitrev'); let bad = 0, wrong = 0, ex = '';
  for (let s = 1; s <= 2000; s++) {
    const p = make(g, s), st = p.statement;
    const N = +/^(\d+) 点/.exec(st)[1], M = Math.log2(N);
    const asked = p.fields.map(f => +(/(\d+)\\to/.exec(f.label) || [])[1]);
    const m = /下标 (\d+) 放 \$x\((\d+)\)\$/.exec(st.replace('下标 0 放 $x(0)$', ''));
    if (m) { if (asked.includes(+m[1])) { bad++; if (!ex) ex = '种子 ' + s; } if (bitrev(+m[1], M) !== +m[2]) wrong++; }
  }
  return { ok: bad === 0 && wrong === 0, detail: '示例泄露答案 ' + bad + ' 个，示例映射错误 ' + wrong + ' 个' + (ex ? '，例 ' + ex : '') };
});

// A9 混叠判断按非零样本，而不是存储长度
check('A9a 周期延拓题：“有/无混叠”的说法与非零样本是否重叠一致（3000 个种子）', () => {
  const g = gen('seq', 'mod'); let bad = 0, ex = '';
  for (let s = 1; s <= 3000; s++) {
    const p = make(g, s);
    const m = /\\\{([^}]*)\\\}.*N=(\d+)/.exec(p.statement); const x = m[1].split(',').map(Number), N = +m[2];
    const truth = overlapNonzero(x, N);
    const claims = /发生混叠|，有混叠/.test(p.solution) && !/没有混叠/.test(p.solution);
    if (claims !== truth) { bad++; if (!ex) ex = '种子 ' + s + '：' + p.solution.slice(-40); }
  }
  return { ok: bad === 0, detail: bad + ' 个种子说法与实际不符' + (ex ? '，例 ' + ex : '') };
});
check('A9b 循环卷积题：混叠说明与线性卷积尾部的非零样本一致（3000 个种子）', () => {
  const g = gen('conv', 'circ'); let bad = 0, ex = '';
  for (let s = 1; s <= 3000; s++) {
    const p = make(g, s);
    const xs = [...p.statement.matchAll(/\\\{([^}]*)\\\}/g)].map(q => q[1].split(',').map(Number));
    const N = p.fields.length, lin = linconv(xs[0], xs[1]), k = lin.slice(N).filter(v => v !== 0).length;
    const mNew = /有 (\d+) 个非零样本/.exec(p.solution), mOld = /混叠 (\d+) 点/.exec(p.solution);
    const claimed = mNew ? +mNew[1] : (mOld ? +mOld[1] : 0);
    if (claimed !== k) { bad++; if (!ex) ex = '种子 ' + s + '：声称 ' + claimed + '，实际 ' + k; }
  }
  return { ok: bad === 0, detail: bad + ' 个种子不符' + (ex ? '，例 ' + ex : '') };
});

const npass = results.filter(r => r.ok).length;
console.log('RECHECK_SUMMARY ' + JSON.stringify({ root: ROOT, total: results.length, passed: npass, failed: results.length - npass }));
