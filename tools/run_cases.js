#!/usr/bin/env node
/**
 * DSP Studio · 验证接口：读取 Python 生成的测试用例，调用网页同一套核心算法（src/core），输出结果 JSON。
 * 用法：node tools/run_cases.js <cases.json> <js_results.json>
 * Python 验证程序（verify/）独立计算期望值，再与本脚本输出比对——期望值不来自这里。
 * 复数在 JSON 中一律写成 [re, im]；接口字段说明见 verify/接口说明.md。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const DSP = require(path.join(__dirname, '..', 'src', 'core', 'index.node.js'));
const C = DSP.C;

const cin = (v) => (Array.isArray(v) ? C.c(v[0], v[1] || 0) : C.c(v, 0));
const cinArr = (a) => (a || []).map(cin);
const cout = (z) => [z.re, z.im];
const coutArr = (a) => a.map(z => (typeof z === 'number' ? [z, 0] : cout(z)));

const handlers = {
  dft: (p) => ({ X: coutArr(DSP.dft.dft(cinArr(p.x), p.N)) }),
  idft: (p) => ({ x: coutArr(DSP.dft.idft(cinArr(p.X), p.N)) }),
  dft_terms: (p) => { const r = DSP.dft.dftTerms(cinArr(p.x), p.N, p.k); return { exps: r.terms.map(t => t.exp), prods: coutArr(r.terms.map(t => t.prod)), sum: cout(r.sum) }; },
  dft_matrix: (p) => { const m = DSP.dft.dftMatrix(p.N); return { exps: m.exps, W: m.W.map(coutArr) }; },
  bin_freq: (p) => DSP.dft.binFrequency(p.k, p.N, p.fs),
  linconv: (p) => { const r = DSP.conv.linconv(p.x, p.h, p.nx0 || 0, p.nh0 || 0); return { y: r.y, n0: r.n0 }; },
  linconv_steps: (p) => { const r = DSP.conv.linconvSteps(p.x, p.h, p.nx0 || 0, p.nh0 || 0); return { n0: r.n0, sums: r.steps.map(s => s.sum), mranges: r.steps.map(s => [s.m1, s.m2]) }; },
  circconv: (p) => {
    const x = cinArr(p.x), h = cinArr(p.h);
    const a = DSP.conv.circconvDef(x, h, p.N), b = DSP.conv.circconvFold(x, h, p.N), c = DSP.conv.circconvDFT(x, h, p.N);
    return { def: coutArr(a.y), fold: coutArr(b.y), dft: coutArr(c.y), ylin: coutArr(b.ylin), aliasPositions: b.aliasPositions };
  },
  fft_dit: (p) => {
    const t = DSP.fft.ditTrace(cinArr(p.x), p.N);
    return { order: t.order, stages: t.stages.map(s => coutArr(s.values)), X: coutArr(t.output),
      butterflies: t.stages.slice(1).flatMap(s => s.butterflies.map(b => ({ stage: b.stage, top: b.top, bot: b.bot, p: b.p }))) };
  },
  fft_dif: (p) => {
    const t = DSP.fft.difTrace(cinArr(p.x), p.N);
    return { order: t.order, stages: t.stages.map(s => coutArr(s.values)), X: coutArr(t.output), Xbr: coutArr(t.outputBitReversed),
      butterflies: t.stages.slice(1).flatMap(s => s.butterflies.map(b => ({ stage: b.stage, top: b.top, bot: b.bot, p: b.p }))) };
  },
  ifft: (p) => ({ conj: coutArr(DSP.fft.ifftConj(cinArr(p.X), p.N)),
    flow_dit: coutArr(DSP.fft.ifftFlow(cinArr(p.X), p.N, 'DIT').output),
    flow_dif: coutArr(DSP.fft.ifftFlow(cinArr(p.X), p.N, 'DIF').output) }),
  bitrev: (p) => ({ order: DSP.fft.bitReversedOrder(p.N) }),
  opcounts: (p) => DSP.fft.opCounts(p.N),
  ola: (p) => { const r = DSP.conv.overlapAdd(p.x, p.h, p.L, p.N); return { y: r.y, valid: r.valid, numBlocks: r.numBlocks, blocks: r.blocks.map(b => ({ start: b.start, circ: b.circ })) }; },
  ols: (p) => { const r = DSP.conv.overlapSave(p.x, p.h, p.N); return { y: r.y, numBlocks: r.numBlocks, S: r.S, blocks: r.blocks.map(b => ({ inStart: b.inStart, input: b.input, circ: b.circ, kept: b.kept })) }; },
  window: (p) => ({ w: DSP.win.window(p.type, p.N, p.beta) }),
  kaiser: (p) => ({ beta: DSP.win.kaiserBeta(p.As), length: DSP.win.kaiserLength(p.As, p.dw) }),
  fir_design: (p) => { const d = DSP.fir.design(p.ftype, p.win, p.N, p.wc, p.beta); return { h: d.h, hd: d.hd, lpType: d.lpType }; },
  fir_measure: (p) => { const d = DSP.fir.design(p.ftype, p.win, p.N, DSP.fir.cutoffOf(p.ftype, p.edges), p.beta); const m = DSP.fir.measure(d.h, p.ftype, p.edges); return { stopAtt: m.stopAtt, passLoss: m.passLoss, wc: DSP.fir.cutoffOf(p.ftype, p.edges) }; },
  fir_minlen: (p) => { const t = DSP.fir.tableEstimate(p.ftype, p.edges, p.As, p.win); const m = DSP.fir.minimalLength(p.ftype, p.win || t.win, p.edges, p.As, p.beta); return { tableWin: t.win, tableN: t.N, N: m.N, As: m.As }; },
  butter_order: (p) => DSP.iir.buttOrder(p.Wp, p.Ws, p.Ap, p.As),
  butter_poles: (p) => ({ poles: coutArr(DSP.iir.buttPoles(p.N)) }),
  analog_butter: (p) => { const r = DSP.iir.analogButter(p); return { z: coutArr(r.zpk.z), p: coutArr(r.zpk.p), k: r.zpk.k, num: r.poly.num, den: r.poly.den, N: r.N, lambdaS: r.lambdaS, lambdaC: r.lambdaC }; },
  iir_design: (p) => {
    const r = DSP.iir.designDigital(Object.assign({}, p, { type: p.ftype }));
    return { b: r.digital.b, a: r.digital.a, N: r.analog.N, Nexact: r.analog.Nexact, meas: { passLoss: r.meas.passLoss, stopAtt: r.meas.stopAtt, passLossRel: r.meas.passLossRel, stopAttRel: r.meas.stopAttRel }, ok: r.ok, okAbs: r.okAbs, okRel: r.okRel, WcRange: r.analog.WcRange, lcRange: r.analog.lcRange };
  },
  impinv: (p) => { const r = DSP.iir.impulseInvariance({ z: cinArr(p.z), p: cinArr(p.p), k: p.k }, p.T); return { b: r.b, a: r.a }; },
  bilinear: (p) => { const r = DSP.iir.bilinear({ z: cinArr(p.z), p: cinArr(p.p), k: p.k }, p.T); return { b: r.b, a: r.a }; },
  freqz: (p) => ({ H: coutArr(DSP.poly.freqz(p.b, p.a, p.w)) }),
  group_delay: (p) => ({ gd: DSP.poly.groupDelay(p.b, p.a, p.w) }),
  roots: (p) => ({ roots: coutArr(DSP.poly.roots(cinArr(p.p))) }),
  zroc: (p) => {
    const z = cinArr(p.zeros), pl = cinArr(p.poles);
    const opts = DSP.zsys.rocOptions(z, pl);
    return { options: opts.map(o => { const inv = DSP.zsys.inverse(z, pl, p.K, o, p.n1, p.n2); return { inner: o.inner, outer: o.outer === Infinity ? null : o.outer, kind: o.kind, causal: o.causal, stable: o.stable, method: inv.method, h: coutArr(inv.h) }; }) };
  },
  zfreq: (p) => ({ H: coutArr(DSP.zsys.freqResponse(cinArr(p.zeros), cinArr(p.poles), p.K, p.w)) }),
  leakage: (p) => { const s = DSP.win.sampleTones(p.tones, p.fs, p.L, p.win || 'rect', p.beta); const X = DSP.win.dftMag(s.x, p.N); return { info: DSP.win.leakageInfo(p.tones[0].f, p.fs, p.L, p.N), x: s.x, X: coutArr(X) }; },
  cexpr: (p) => ({ value: cout(DSP.cexpr.evaluate(p.s)) }),
  parse_seq: (p) => { const r = DSP.cexpr.parseSequence(p.s); return { values: coutArr(r.values), zeroIndex: r.zeroIndex }; },
  seq_ops: (p) => { const s = DSP.seq.seq(p.n0, p.x); const o = (q) => ({ n0: q.n0, x: q.x }); return { flip: o(DSP.seq.flip(s)), shift: o(DSP.seq.shift(s, p.m)), flipShift: o(DSP.seq.flipShift(s, p.m)), periodic: DSP.seq.periodicExtend(s, p.Nper || 4, p.r1 || -8, p.r2 || 8) }; },
  answer_check: (p) => (DSP.exam ? DSP.exam.checkAnswer(p.input, cin(p.expected), p.opts || {}) : { error: 'exam 模块未加载' })
};

function main() {
  const [inFile, outFile] = process.argv.slice(2);
  if (!inFile || !outFile) { console.error('用法：node tools/run_cases.js <cases.json> <js_results.json>'); process.exit(2); }
  const cases = JSON.parse(fs.readFileSync(inFile, 'utf8'));
  const list = Array.isArray(cases) ? cases : cases.cases;
  const results = {};
  let nerr = 0;
  list.forEach(cs => {
    const fn = handlers[cs.kind];
    if (!fn) { results[cs.id] = { error: '未知 kind: ' + cs.kind }; nerr++; return; }
    try {
      const r = fn(cs.params || {});
      results[cs.id] = JSON.parse(JSON.stringify(r, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? (Number.isNaN(v) ? 'NaN' : (v > 0 ? 'Infinity' : '-Infinity')) : v)));
    } catch (e) {
      results[cs.id] = { error: String(e && e.message || e) };
    }
  });
  fs.writeFileSync(outFile, JSON.stringify({ generator: 'DSP Studio src/core via tools/run_cases.js', count: list.length, results }, null, 1));
  console.log('run_cases: ' + list.length + ' 个用例，未知 kind ' + nerr + ' 个 → ' + outFile);
}
main();
