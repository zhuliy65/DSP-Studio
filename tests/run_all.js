#!/usr/bin/env node
/**
 * DSP Studio · 一键回归测试
 *   node tests/run_all.js [--target src|release|both] [--skip-browser] [--skip-verify]
 *
 * 依次运行：
 *   1. 核心单元测试 tests/js/unit.js；
 *   2. 独立 Python 验证 verify/verify_all.py（需要 python3 + NumPy；找不到时记为“跳过”）；
 *   3. 浏览器交互测试 tests/browser/specs/*.json（需要 playwright-core 与 Chromium：
 *      NODE_PATH 指向含 playwright-core 的 node_modules，CHROME_PATH 指向浏览器；找不到时记为“跳过”），
 *      对源码版 src/index.html 和/或离线发布版 release/DSP-Studio/index.html 各跑一遍，全程断网。
 * 结果写入 tests/out/回归测试报告.md，截图写入 tests/out/shots/。
 * 这是开发者自测，不等于独立验收。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'out');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const args = process.argv.slice(2);
const ti = args.indexOf('--target');
const target = ti >= 0 && args[ti + 1] ? args[ti + 1] : 'both';
const skipBrowser = args.includes('--skip-browser'), skipVerify = args.includes('--skip-verify');

const rows = [];
function run(name, cmd, argv, opt) {
  const t0 = Date.now();
  const r = spawnSync(cmd, argv, Object.assign({ cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 }, opt || {}));
  const out = (r.stdout || '') + (r.stderr || '');
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  let summary = '', status = r.status === 0 ? '通过' : '失败';
  if (r.error) { status = '跳过'; summary = String(r.error.message || r.error).split('\n')[0]; }
  const m1 = out.match(/单元测试：(\d+) 通过，(\d+) 失败/), m2 = out.match(/VERIFY_SUMMARY (\{.*\})/), m3 = out.match(/expect: (\d+) passed, (\d+) failed/);
  if (m1) summary = m1[1] + ' 通过 / ' + m1[2] + ' 失败';
  if (m2) { const j = JSON.parse(m2[1]); summary = j.passed + ' / ' + j.total + ' 项检查通过'; }
  if (m3) summary = m3[1] + ' 项通过 / ' + m3[2] + ' 项失败' + (/console errors: none/.test(out) ? '，无控制台错误' : '，有控制台错误') + (/blocked network requests: none/.test(out) ? '，无网络请求' : '，有被拦截的网络请求');
  if (/Cannot find module 'playwright-core'/.test(out)) { status = '跳过'; summary = '未找到 playwright-core（设置 NODE_PATH）'; }
  const fails = out.split('\n').filter(l => /^(FAIL|ERROR)/.test(l)).slice(0, 8);
  rows.push({ name, status, summary, sec, fails });
  console.log((status === '通过' ? '✔' : status === '跳过' ? '–' : '✘') + ' ' + name + '  ' + summary + '  (' + sec + ' s)');
  fails.forEach(l => console.log('    ' + l));
  return r;
}

run('核心单元测试 tests/js/unit.js', process.execPath, ['tests/js/unit.js']);
if (!skipVerify) {
  const py = process.platform === 'win32' ? 'python' : 'python3';
  run('独立 Python 验证 verify/verify_all.py', py, ['-I', '-X', 'utf8', 'verify/verify_all.py']);
}
if (!skipBrowser) {
  const specs = fs.readdirSync(path.join(ROOT, 'tests', 'browser', 'specs')).filter(f => f.endsWith('.json')).sort();
  const targets = [];
  if (target === 'src' || target === 'both') targets.push(['源码版', path.join(ROOT, 'src', 'index.html')]);
  if (target === 'release' || target === 'both') targets.push(['离线发布版', path.join(ROOT, 'release', 'DSP-Studio', 'index.html')]);
  targets.forEach(([label, file]) => {
    if (!fs.existsSync(file)) { rows.push({ name: label + '：' + file, status: '跳过', summary: '文件不存在（先运行 node tools/build.js）', sec: '0', fails: [] }); return; }
    const base = pathToFileURL(file).href;
    specs.forEach(s => run(label + ' · ' + s, process.execPath, ['tests/browser/steps.js', path.join('tests', 'browser', 'specs', s), SHOTS], { env: Object.assign({}, process.env, { DSP_BASE: base }) }));
  });
}

const ok = rows.filter(r => r.status === '通过').length, bad = rows.filter(r => r.status === '失败').length, skip = rows.filter(r => r.status === '跳过').length;
const md = ['# DSP Studio 回归测试报告', '',
  '> 由 `node tests/run_all.js` 自动生成。**这是开发者自测，不等于 Codex 独立验收。**', '',
  '- 运行时间：' + new Date().toString(),
  '- 平台：' + process.platform + '，Node ' + process.version,
  '- 汇总：' + ok + ' 组通过，' + bad + ' 组失败，' + skip + ' 组跳过', '',
  '| 测试组 | 结果 | 摘要 | 用时 (s) |', '| --- | --- | --- | --- |',
  ...rows.map(r => '| ' + r.name + ' | ' + r.status + ' | ' + r.summary.replace(/\|/g, '\\|') + ' | ' + r.sec + ' |'), ''];
const failed = rows.filter(r => r.fails.length);
if (failed.length) { md.push('## 失败详情', ''); failed.forEach(r => { md.push('### ' + r.name, '', '```', ...r.fails, '```', ''); }); }
fs.writeFileSync(path.join(OUT, '回归测试报告.md'), md.join('\n'), 'utf8');
console.log('\n汇总：' + ok + ' 组通过，' + bad + ' 组失败，' + skip + ' 组跳过。报告：tests/out/回归测试报告.md');
process.exit(bad ? 1 : 0);
