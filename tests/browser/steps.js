/**
 * 浏览器交互脚本执行器（开发与回归测试共用）
 *   node tests/browser/steps.js <steps.json> [输出目录]
 * steps.json: {url, width, height, theme, steps:[ {goto}, {click:"css"}, {clickText:"文本"}, {eval:"js 表达式"},
 *               {expect:"js 表达式（应为真）", msg}, {wait:ms}, {shot:"文件名.png"}, {key:"ArrowRight"}, {resize:[w,h]},
 *               {download:"css", name:"文件名正则", minBytes, msg}（点击并检查下载） ]}
 * 每个 eval/expect 的结果打印到标准输出；expect 失败计数，最后以退出码报告。
 * 需要 playwright-core（通过 NODE_PATH 指定）与本机 Chromium（CHROME_PATH，默认 /usr/bin/chromium）。
 * 页面地址：spec 中的 {{BASE}} 替换为环境变量 DSP_BASE（file:// 地址）；未设置时为 src/index.html。
 *   回归测试离线发布版：DSP_BASE=file:///…/release/DSP-Studio/index.html
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright-core');
const BASE = process.env.DSP_BASE || pathToFileURL(path.resolve(__dirname, '../../src/index.html')).href;
(async () => {
  const [specFile, outDir = '.'] = process.argv.slice(2);
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', args: ['--allow-file-access-from-files'] });
  const ctx = await browser.newContext({ viewport: { width: spec.width || 1920, height: spec.height || 1080 }, acceptDownloads: true });
  // 断网：拦截一切非 file:// / data: / blob: 请求，确保离线可用
  let blocked = [];
  await ctx.route('**/*', (route) => { const u = route.request().url(); if (/^(file|data|blob):/.test(u)) route.continue(); else { blocked.push(u); route.abort(); } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('dialog', d => d.dismiss());
  await page.addInitScript((t) => { try { if (!sessionStorage.getItem('__init')) { localStorage.clear(); sessionStorage.setItem('__init', '1'); } localStorage.setItem('dsp-studio.v1.theme', JSON.stringify(t)); } catch (e) {} }, spec.theme || 'light');
  let fails = 0, passes = 0;
  for (const st of spec.steps) {
    try {
      if (st.goto) { await page.goto(st.goto.replace('{{BASE}}', BASE)); await page.waitForTimeout(st.wait || 600); continue; }
      if (st.click) { await page.click(st.click, { timeout: 4000 }); await page.waitForTimeout(st.wait || 150); continue; }
      if (st.clickText) { await page.getByText(st.clickText, { exact: !!st.exact }).first().click({ timeout: 4000 }); await page.waitForTimeout(st.wait || 150); continue; }
      if (st.download) {
        // 点击后应触发下载：保存到输出目录并检查文件名与大小
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }), page.click(st.download, { timeout: 4000 })]);
        const name = dl.suggestedFilename();
        const dest = path.join(outDir, 'dl_' + name);
        await dl.saveAs(dest);
        const size = fs.statSync(dest).size;
        const ok = size > (st.minBytes || 50) && (!st.name || new RegExp(st.name).test(name));
        if (ok) { passes++; console.log('PASS ' + (st.msg || 'download') + '：' + name + '（' + size + ' 字节）'); }
        else { fails++; console.log('FAIL ' + (st.msg || 'download') + '：' + name + '（' + size + ' 字节）'); }
        continue;
      }
      if (st.key) { await page.keyboard.press(st.key); await page.waitForTimeout(st.wait || 100); continue; }
      if (st.wait) { await page.waitForTimeout(st.wait); continue; }
      if (st.resize) { await page.setViewportSize({ width: st.resize[0], height: st.resize[1] }); await page.waitForTimeout(400); continue; }
      if (st.shot) { await page.screenshot({ path: path.join(outDir, st.shot) }); console.log('shot ' + st.shot); continue; }
      if (st.eval) { const r = await page.evaluate(st.eval); console.log('eval:', typeof r === 'string' ? r : JSON.stringify(r)); continue; }
      if (st.expect) {
        const r = await page.evaluate(st.expect);
        if (r) { passes++; console.log('PASS ' + (st.msg || st.expect)); }
        else { fails++; console.log('FAIL ' + (st.msg || st.expect)); }
        continue;
      }
    } catch (e) { fails++; console.log('ERROR in step ' + JSON.stringify(st) + ': ' + e.message.split('\n')[0]); }
  }
  console.log('console errors: ' + (errs.length ? '\n  ' + errs.join('\n  ') : 'none'));
  console.log('blocked network requests: ' + (blocked.length ? blocked.join(', ') : 'none'));
  console.log('expect: ' + passes + ' passed, ' + fails + ' failed');
  await browser.close();
  process.exit(fails || errs.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
