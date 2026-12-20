#!/usr/bin/env node
/**
 * v1.0.1 反向回归测试 · 第 2 步：在真实页面上采集“页面显示了什么”（只采集，不判定）
 *
 * 用法：
 *   NODE_PATH=<含 playwright-core 的 node_modules> CHROME_PATH=<Chromium/Chrome/Edge 可执行文件> \
 *     node collect.js <index.html 路径> cases.json <输出 obs.json>
 *
 * 同一个脚本、同一份 cases.json 分别对 v1.0.0（原始快照中的 release/DSP-Studio/index.html）
 * 和 v1.0.1（release/DSP-Studio/index.html）各跑一遍；判定在 judge.py 中用 NumPy 独立完成。
 *
 * 只使用两个版本都有的接口与页面元素：localStorage 参数键 dsp-studio.v1.<模块>.params、
 * UI.modules（题型生成器）、DSP.exam.checkAnswer、DSP.fft.ditTrace/difTrace、侧栏 .kv-row、按钮文字等。
 * 页面离线打开：除 file:/data:/blob: 外的一切请求都被拦截并计数。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright-core');

const [, , target, casesPath, outPath] = process.argv;
if (!target || !casesPath || !outPath) { console.error('用法：node collect.js <index.html> cases.json obs.json'); process.exit(2); }
const BASE = pathToFileURL(path.resolve(target)).href;
const CASES = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const KEY = 'dsp-studio.v1.';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', args: ['--allow-file-access-from-files'] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const blocked = [], consoleErrors = [];
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (/^(file|data|blob):/.test(u)) return route.continue();
    blocked.push(u); return route.abort();
  });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push(String(e)));
  page.on('dialog', d => d.accept());
  let nav = 0;
  const obs = { target: path.resolve(target), base: BASE, startedAt: new Date().toISOString() };

  /** 写入模块参数后重新加载页面（带查询串保证真正重新加载），进入模块并等待 */
  async function openWith(mod, params, waitMs, extraStore) {
    await page.goto(BASE + '?r=' + (++nav) + '#home');
    await page.evaluate(([k, v, extra]) => {
      localStorage.setItem(k, JSON.stringify(v));
      if (extra) Object.keys(extra).forEach(x => localStorage.setItem(x, JSON.stringify(extra[x])));
    }, [KEY + mod + '.params', params, extraStore || null]);
    await page.goto(BASE + '?r=' + (++nav) + '#' + mod);
    await page.waitForTimeout(waitMs || 900);
  }
  /** 当前可见模块：侧栏键值对、侧栏全文、图中文字 */
  const readSide = () => page.evaluate(() => {
    const vis = (e) => e.getClientRects().length > 0;
    const kv = {};
    [...document.querySelectorAll('.kv-row')].filter(r => vis(r.closest('.kv') || r)).forEach(r => { kv[r.querySelector('.kv-k').textContent.trim()] = r.querySelector('.kv-v').textContent.trim(); });
    const side = [...document.querySelectorAll('.lab-side')].filter(vis).map(e => e.textContent).join('\n');
    const svgText = [...document.querySelectorAll('svg text')].filter(vis).map(t => t.textContent);
    return { kv, side, svgText };
  });

  // ================= S01 Z 变换 =================
  obs.S01 = [];
  for (const c of CASES.S01) {
    await openWith('ztrans', c.params, 900);
    const r = await page.evaluate(() => {
      const vis = (e) => e.getClientRects().length > 0;
      const opts = [...document.querySelectorAll('.roc-opt')].filter(vis).map(b => ({ text: b.textContent.trim(), on: b.classList.contains('on') }));
      const hl = [...document.querySelectorAll('tr.hl')].filter(vis).find(tr => tr.closest('table') && /h\(−3\)/.test(tr.closest('table').textContent));
      const hRow = hl ? hl.lastElementChild.textContent.trim() : null;
      const kv = {};
      [...document.querySelectorAll('.kv-row')].filter(r => vis(r.closest('.kv') || r)).forEach(r => { kv[r.querySelector('.kv-k').textContent.trim()] = r.querySelector('.kv-v').textContent.trim(); });
      return { opts, hRow, stability: kv['稳定性'] || null, causal: kv['因果性'] || null, roc: kv['ROC'] || null };
    });
    obs.S01.push(Object.assign({ id: c.id }, r));
  }

  // ================= S02–S04 采样与泄漏 =================
  obs.LEAK = [];
  for (const c of CASES.LEAK) {
    await openWith('leakage', c.params, 1100);
    const r = await readSide();
    // “谱线数据”表：k 与 |X(k)|
    const table = await page.evaluate(() => {
      const vis = (e) => e.getClientRects().length > 0;
      return [...document.querySelectorAll('table')].filter(t => /20lg\|X\|\/max/.test(t.textContent)).flatMap(t => [...t.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent.trim())));
    });
    obs.LEAK.push({ id: c.id, params: c.params, kv: r.kv, side: r.side, svgText: r.svgText.filter(t => /主瓣|旁瓣|半宽|全宽/.test(t)), table });
  }

  // ================= S05–S06 FIR =================
  obs.FIR = [];
  for (const c of CASES.FIR) {
    await openWith('fir', c.params, 600);
    // .kv-row 为 display:contents，没有自己的盒子：以所在 .kv 容器是否可见为准
    await page.waitForFunction(() => [...document.querySelectorAll('.kv-row')].some(r => (r.closest('.kv') || r).getClientRects().length && /严格达标最短 N|错误/.test(r.textContent)), null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(300);
    const r = await readSide();
    obs.FIR.push({ id: c.id, params: c.params, kv: r.kv });
  }

  // ================= S07、S13、判分、自检（在页面内调用题型生成器与判分器） =================
  await page.goto(BASE + '?r=' + (++nav) + '#home');
  await page.waitForTimeout(500);
  obs.S07 = await page.evaluate((c) => {
    const def = UI.modules.find(m => m.id === c.module), gen = def.practice.generators.find(g => g.id === c.gen);
    return c.seeds.map(seed => { const pb = gen.make(DSP.exam.rng(seed)); return { seed, statement: pb.statement, answers: pb.fields.map(f => ({ key: f.key, label: f.label, answer: f.answer })) }; });
  }, CASES.S07);
  obs.S13 = await page.evaluate((c) => {
    const def = UI.modules.find(m => m.id === c.module), gen = def.practice.generators.find(g => g.id === c.gen);
    const pb = gen.make(DSP.exam.rng(c.seed));
    return { statement: pb.statement, labels: pb.fields.map(f => f.label), answers: pb.fields.map(f => f.answer) };
  }, CASES.S13);
  obs.GRADE = await page.evaluate((list) => list.map(g => { const r = DSP.exam.checkAnswer(g.input, g.expected, g.opts); return { input: g.input, expected: g.expected, ok: r.ok, tol: r.tol == null ? null : r.tol, error: r.error || null }; }), CASES.GRADE);
  // 答 0 检查：所有题型 × 种子，非整数字段且 |答案| ≥ 1e-3 时，“0”不应判对
  obs.ZERO = await page.evaluate((seeds) => {
    const out = [];
    UI.modules.filter(m => m.practice && m.practice.generators).forEach(def => def.practice.generators.forEach(gen => seeds.forEach(seed => {
      let pb; try { pb = gen.make(DSP.exam.rng(seed)); } catch (e) { out.push({ mod: def.id, gen: gen.id, seed, error: e.message }); return; }
      pb.fields.forEach(f => {
        if (f.integer) return;
        const a = typeof f.answer === 'number' ? Math.abs(f.answer) : Math.hypot(f.answer.re, f.answer.im);
        if (!(a >= 1e-3)) return;
        const r = DSP.exam.checkAnswer('0', f.answer, { integer: f.integer, atol: f.atol, rtol: f.rtol, frac: f.frac });
        if (r.ok) out.push({ mod: def.id, gen: gen.id, seed, key: f.key, answer: f.answer });
      });
    })));
    return out;
  }, CASES.SELF.seeds);
  // 显示值回填自检：渲染题目 → 点“完整解析” → 把参考答案原样填回 → 点“检查全部”
  obs.SELF = await page.evaluate((seeds) => {
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-5000px;top:0;width:900px'; document.body.appendChild(box);
    const click = (t) => { const b = [...box.querySelectorAll('button')].find(x => x.textContent.includes(t)); if (b) b.click(); return !!b; };
    const norm = (s) => s.replace(/−/g, '-').replace(/\s+/g, '').replace(/·/g, '*');
    let total = 0, fields = 0; const bad = [];
    UI.modules.filter(m => m.practice && m.practice.generators).forEach(def => def.practice.generators.forEach(gen => seeds.forEach(seed => {
      const r = UI.practice.renderProblem(box, def, gen, seed, null);
      if (!r) { bad.push({ mod: def.id, gen: gen.id, seed, why: '生成失败' }); return; }
      click('完整解析');
      const maths = [...box.querySelectorAll('.callout-key math')];
      const inputs = [...box.querySelectorAll('.prac-field input')];
      if (maths.length !== inputs.length) { bad.push({ mod: def.id, gen: gen.id, seed, why: '答案数与输入框数不一致 ' + maths.length + '/' + inputs.length }); return; }
      maths.forEach((m, i) => { const t = m.textContent; inputs[i].value = norm(t.slice(t.lastIndexOf('=') + 1)); });
      click('检查全部');
      const res = [...box.querySelectorAll('.prac-field .res')].map(e => e.textContent);
      total++; fields += inputs.length;
      res.forEach((t, i) => { if (!/✓/.test(t)) bad.push({ mod: def.id, gen: gen.id, seed, field: i, shown: inputs[i].value, res: t }); });
    })));
    box.remove();
    return { problems: total, fields, bad };
  }, CASES.SELF.seeds);
  // impinv 种子 2：在真实题卡上填正确的 a1、a2，b1 填 0 → 判分；再填 0.00705
  obs.IMPINV = await page.evaluate((c) => {
    const def = UI.modules.find(m => m.id === c.module), gen = def.practice.generators.find(g => g.id === c.gen);
    const pb = gen.make(DSP.exam.rng(c.seed));
    const box = document.createElement('div'); document.body.appendChild(box);
    UI.practice.renderProblem(box, def, gen, c.seed, null);
    const inputs = [...box.querySelectorAll('.prac-field input')];
    const run = (vals) => { inputs.forEach((inp, i) => { inp.value = vals[i]; }); [...box.querySelectorAll('button')].find(b => b.textContent.includes('检查全部')).click(); return [...box.querySelectorAll('.prac-field .res')].map(e => /✓/.test(e.textContent)); };
    const exact = pb.fields.map(f => String(f.answer));
    const r0 = run(['0', exact[1], exact[2]]);
    const r1 = run(['0.00705', exact[1], exact[2]]);
    box.remove();
    return { statement: pb.statement, answers: pb.fields.map(f => f.answer), withZero: r0, with00705: r1 };
  }, CASES.IMPINV);

  // ================= 保护：FFT 每级蝶形 =================
  obs.PROTECT_FFT = await page.evaluate((Ns) => {
    const out = [];
    Ns.forEach(N => ['dit', 'dif'].forEach(algo => {
      // 与独立验收相同的输入：实部 i mod 5 − 2，虚部循环 0、2、−1
      const x = Array.from({ length: N }, (_, i) => DSP.C.c((i % 5) - 2, [0, 2, -1][i % 3]));
      const t = algo === 'dit' ? DSP.fft.ditTrace(x, N) : DSP.fft.difTrace(x, N);
      out.push({ N, algo, order: t.order, stages: t.stages.map(s => ({ m: s.m, values: s.values.map(z => [z.re, z.im]), bf: s.butterflies.map(b => [b.top, b.bot, b.p]) })), output: t.output.map(z => [z.re, z.im]) });
    }));
    return out;
  }, CASES.PROTECT_FFT.Ns);

  // ================= S13 之外的界面问题 =================
  // S12：DFT 直流示例的导出 CSV
  {
    await openWith('dft', Object.assign({}, CASES.S12.params), 900);
    const files = [];
    const onDl = async (d) => { const p = await d.path(); files.push({ name: d.suggestedFilename(), text: fs.readFileSync(p, 'utf8') }); };
    page.on('download', onDl);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.getClientRects().length && x.textContent.includes('导出结果')); b.click(); });
    await page.waitForTimeout(2000);
    page.off('download', onDl);
    obs.S12 = { csv: (files.find(f => /\.csv$/.test(f.name)) || {}).text || null, files: files.map(f => f.name) };
  }
  // S14：卷积页输入复数
  {
    await page.goto(BASE + '?r=' + (++nav) + '#conv'); await page.waitForTimeout(800);
    obs.S14 = await page.evaluate((input) => {
      const vis = (e) => e.getClientRects().length > 0;
      const inp = [...document.querySelectorAll('.lab-side input[type=text], .lab-side input:not([type])')].filter(vis)[0];
      const label = inp.closest('.fld') ? inp.closest('.fld').querySelector('.fld-label, label').textContent : '';
      inp.value = input; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));   // Enter 立即校验（否则有 250 ms 防抖）
      const err = inp.closest('.fld') ? (inp.closest('.fld').querySelector('.fld-err') || {}).textContent : '';
      return { label, err };
    }, CASES.S14.input);
  }
  // S11：训练中心导入（隔离的临时记录）
  {
    const good = { attempts: 2, correct: 1, perGen: { def: { attempts: 2, correct: 1 } }, wrong: [{ gen: 'def', seed: 7, t: 1, title: 't' }], history: [{ gen: 'def', seed: 7, ok: false, t: 1 }, { gen: 'def', seed: 8, ok: true, t: 2 }] };
    const before = { attempts: 9, correct: 9, perGen: {}, wrong: [], history: [] };
    const files = {
      bad: { software: 'DSP Studio', practice: { dft: { wrong: null } } },
      mixed: { software: 'DSP Studio', practice: { seq: { attempts: 1, correct: 1, perGen: {}, wrong: [], history: [{ gen: 'fs', seed: 3, ok: true, t: 1 }] }, dft: { attempts: 1, correct: 0, wrong: [] } } },
      good: { software: 'DSP Studio', version: 'test', practice: { dft: good } }
    };
    obs.S11 = {};
    for (const name of Object.keys(files)) {
      await page.goto(BASE + '?r=' + (++nav) + '#home');
      await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(v)); }, [KEY + 'practice.dft', before]);
      await page.goto(BASE + '?r=' + (++nav) + '#train'); await page.waitForTimeout(700);
      await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.getClientRects().length && x.textContent.trim() === '进度管理'); b.click(); });
      await page.waitForTimeout(300);
      // 按版本中给出的 genIds 修正 good 文件中的题型名（DFT 模块的第一个题型）
      const genId = await page.evaluate(() => UI.modules.find(m => m.id === 'dft').practice.generators[0].id);
      const fileObj = JSON.parse(JSON.stringify(files[name]).replace(/"def"/g, JSON.stringify(genId)));
      await page.setInputFiles('input[type=file]', { name: name + '.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fileObj)) });
      await page.waitForTimeout(800);
      obs.S11[name] = await page.evaluate((K) => ({
        toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent),
        dft: localStorage.getItem(K + 'practice.dft'), seq: localStorage.getItem(K + 'practice.seq')
      }), KEY);
      obs.S11[name].file = fileObj;
    }
  }
  // S15：1366×768 下 FFT 32 点字号、FIR 图题是否超出图宽
  {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openWith('fft', { N: 32, algo: 'DIT', seq: '1, 2, 2, 2, 0, 1, 1, 1', showValues: true, showBinary: true, digits: 3, ifftMethod: 'flow' }, 1200);
    const fft = await page.evaluate(() => {
      const t = [...document.querySelectorAll('.bfly-svg text')].filter(e => e.getClientRects().length);
      return { minFont: Math.min(...t.map(e => parseFloat(e.getAttribute('font-size') || getComputedStyle(e).fontSize))), n: t.length };
    });
    await openWith('fir', { type: 'lowpass', wp: 0.3, ws: 0.5, As: 50, win: 'auto', betaAuto: true, beta: 7.865, nMode: 'strict', N: 33, wcMode: 'manual', wc: 0.45, wc1: 0.3, wc2: 0.7, scale: 'db' }, 1500);
    const fir = await page.evaluate(() => [...document.querySelectorAll('.plot-svg')].filter(s => s.getClientRects().length).map(s => {
      const t = s.querySelector('text.plot-title'); if (!t) return null;
      return { title: t.textContent, right: parseFloat(t.getAttribute('x')) + t.getComputedTextLength(), width: s.getBoundingClientRect().width };
    }).filter(Boolean));
    obs.S15 = { fft, fir };
  }
  // S10：910×512 各模块
  {
    await page.setViewportSize({ width: CASES.S10.viewport[0], height: CASES.S10.viewport[1] });
    obs.S10 = [];
    for (const m of CASES.S10.modules) {
      await page.goto(BASE + '?r=' + (++nav) + '#' + m); await page.waitForTimeout(900);
      obs.S10.push(Object.assign({ module: m }, await page.evaluate(() => {
        const svgs = [...document.querySelectorAll('.plot-svg, .bfly-svg')].filter(s => s.getClientRects().length && s.getBoundingClientRect().width > 0);
        const neg = [];
        svgs.forEach(sv => [sv, ...sv.querySelectorAll('*')].forEach(e => ['width', 'height', 'rx', 'ry', 'r'].forEach(a => { const v = e.getAttribute(a); if (v != null && parseFloat(v) < 0) neg.push(e.tagName + '.' + a + '=' + v); })));
        return { svgHeights: svgs.map(s => Math.round(s.getBoundingClientRect().height)), negative: neg.slice(0, 10), negativeCount: neg.length, hScroll: document.documentElement.scrollWidth > window.innerWidth };
      })));
    }
  }

  obs.blocked = blocked;
  obs.consoleErrors = consoleErrors;
  obs.finishedAt = new Date().toISOString();
  fs.writeFileSync(outPath, JSON.stringify(obs, null, 1));
  await browser.close();
  console.log('已写出 ' + outPath + '（控制台错误 ' + consoleErrors.length + ' 条，拦截请求 ' + blocked.length + ' 个）');
})().catch(e => { console.error(e); process.exit(1); });
