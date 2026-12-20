/**
 * 开发用截图脚本：node tests/browser/shot.js <url> <out.png> [宽] [高] [主题] [等待ms]
 * 需要 playwright-core（通过 NODE_PATH 指定）与本机 Chromium（CHROME_PATH，默认 /usr/bin/chromium）。
 */
'use strict';
const { chromium } = require('playwright-core');
(async () => {
  const [url, out, W = '1920', H = '1080', theme = 'light', wait = '800'] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('dsp-studio.v1.theme', JSON.stringify(t)); } catch (e) {} }, theme);
  await page.goto(url);
  await page.waitForTimeout(+wait);
  await page.screenshot({ path: out });
  console.log(errs.length ? errs.join('\n') : 'no console errors');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
