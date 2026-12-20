#!/usr/bin/env node
/**
 * DSP Studio · 离线发布包构建脚本（只用 Node 内置模块，无需安装任何依赖）
 * ------------------------------------------------------------
 * 用法（在 DSP-Studio 目录下）：  node tools/build.js
 *
 * 做的事：
 *  1. 读取 src/index.html，把 <!-- BUILD:CSS --> … <!-- /BUILD:CSS --> 之间的样式表、
 *     <!-- BUILD:JS --> … <!-- /BUILD:JS --> 之间的脚本按原顺序内联，得到单个 index.html；
 *  2. 加入严格的内容安全策略（CSP）：禁止一切网络请求（connect-src 'none'，不允许外部脚本、样式、字体、图片），
 *     只允许页面自身的内联脚本/样式以及 data:/blob: 图片（导出 PNG 用）；
 *  3. 写出 release/DSP-Studio/index.html、一键启动 .bat（CRLF 换行）、使用说明，以及 manifest.json（各文件大小与 SHA-256）；
 *  4. 项目根目录另写一个“启动 DSP Studio.bat”，直接打开 release 中的页面。
 * 压缩包由 tools/package.py 生成（Python 内置 zipfile）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'release', 'DSP-Studio');

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "font-src 'none'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');

function read(rel) { return fs.readFileSync(path.join(SRC, rel), 'utf8'); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function build() {
  let html = read('index.html');
  const version = (read('ui/app.js').match(/UI\.VERSION\s*=\s*'([^']+)'/) || [])[1] || '0.0.0';

  // ---- CSS ----
  const cssBlock = html.match(/<!-- BUILD:CSS -->([\s\S]*?)<!-- \/BUILD:CSS -->/);
  if (!cssBlock) throw new Error('index.html 中缺少 BUILD:CSS 标记');
  const cssFiles = [...cssBlock[1].matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  const css = cssFiles.map(f => '/* ===== ' + f + ' ===== */\n' + read(f)).join('\n');
  if (/@import|url\(\s*['"]?https?:/i.test(css)) throw new Error('样式表中存在外部引用');
  html = html.replace(cssBlock[0], () => '<style>\n' + css.replace(/<\/style/gi, '<\\/style') + '\n</style>');

  // ---- JS ----
  const jsBlock = html.match(/<!-- BUILD:JS -->([\s\S]*?)<!-- \/BUILD:JS -->/);
  if (!jsBlock) throw new Error('index.html 中缺少 BUILD:JS 标记');
  const jsFiles = [...jsBlock[1].matchAll(/src="([^"]+)"/g)].map(m => m[1]);
  const parts = jsFiles.map(f => {
    const code = read(f);
    if (/<\/script/i.test(code)) throw new Error(f + ' 中含有 </script，无法安全内联');
    return '/* ===== ' + f + ' ===== */\n' + code;
  });
  html = html.replace(jsBlock[0], () => '<script>\n' + parts.join('\n;\n') + '\n</script>');

  // ---- CSP 与构建信息 ----
  const stamp = new Date().toISOString();
  html = html.replace('<meta charset="UTF-8">', () =>
    '<meta charset="UTF-8">\n<meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n' +
    '<meta name="generator" content="DSP Studio ' + version + ' 离线单文件版（tools/build.js，' + stamp + '）">');
  // 安全检查：不允许残留外部资源引用
  const ext = html.match(/<(script|link|img|iframe)[^>]+(src|href)="(?!data:|#)[^"]+"/i);
  if (ext) throw new Error('仍有外部资源引用：' + ext[0]);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), html, 'utf8');

  // ---- 一键启动（Windows 批处理：CRLF；先切到 UTF-8 代码页，以便中文提示正常显示） ----
  const bat = [
    '@echo off',
    'chcp 65001 >nul',
    'rem DSP Studio 一键启动：用默认浏览器打开同目录下的离线页面（不联网、不安装任何东西）',
    'cd /d "%~dp0"',
    'if not exist "%~dp0index.html" (',
    '  echo 找不到 index.html：请把本文件与 index.html 放在同一个文件夹中。',
    '  pause',
    '  exit /b 1',
    ')',
    'start "" "%~dp0index.html"',
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(OUT, '启动 DSP Studio.bat'), bat, 'utf8');
  const rootBat = [
    '@echo off',
    'chcp 65001 >nul',
    'rem DSP Studio 一键启动（项目根目录版）：打开 release\\DSP-Studio\\index.html',
    'cd /d "%~dp0"',
    'if not exist "%~dp0release\\DSP-Studio\\index.html" (',
    '  echo 找不到 release\\DSP-Studio\\index.html：请先在本目录运行 node tools\\build.js 生成离线版。',
    '  pause',
    '  exit /b 1',
    ')',
    'start "" "%~dp0release\\DSP-Studio\\index.html"',
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(ROOT, '启动 DSP Studio.bat'), rootBat, 'utf8');

  // ---- 使用说明（纯文本，CRLF，Windows 记事本可直接打开） ----
  const readme = [
    'DSP Studio ' + version + ' · 数字信号处理交互式可视化学习平台（离线单文件版）',
    '',
    '打开方式（任选其一）：',
    '  1. 双击“启动 DSP Studio.bat”；',
    '  2. 直接双击 index.html（用 Edge、Chrome 或 Firefox 打开）。',
    '',
    '说明：',
    '  - 全部计算在本机浏览器中完成，不联网、不上传任何数据，不需要安装。',
    '  - 页面内置内容安全策略，禁止一切网络请求。',
    '  - 练习记录、错题本、界面设置保存在本机浏览器中；清除浏览器数据会一并清除。',
    '    换电脑前可在“考试训练中心 → 进度管理”中导出。',
    '  - 建议屏幕宽度 ≥ 1366 像素；按 F 全屏演示，按 T 切换深浅主题，←/→/空格 控制分步播放。',
    '  - 详细说明见同目录“使用指南.md”和“数学算法说明.md”（可用记事本打开）。',
    '',
    '构建时间：' + stamp,
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(OUT, '使用说明.txt'), '﻿' + readme, 'utf8');

  // ---- 文档副本（若已存在） ----
  ['使用指南.md', '数学算法说明.md', '已知问题.md', '更新日志.md'].forEach(f => {
    const p = path.join(ROOT, 'docs', f);
    if (fs.existsSync(p)) fs.copyFileSync(p, path.join(OUT, f));
  });

  // ---- manifest ----
  const files = fs.readdirSync(OUT).filter(f => f !== 'manifest.json').sort().map(f => {
    const b = fs.readFileSync(path.join(OUT, f));
    return { file: f, bytes: b.length, sha256: sha256(b) };
  });
  const manifest = { software: 'DSP Studio', version, builtAt: stamp, csp: CSP, sources: { css: cssFiles, js: jsFiles }, files };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

const m = build();
console.log('DSP Studio ' + m.version + ' 已构建到 release/DSP-Studio/');
m.files.forEach(f => console.log('  ' + f.file.padEnd(22) + String(f.bytes).padStart(9) + ' 字节  ' + f.sha256.slice(0, 16)));
console.log('  内联脚本 ' + m.sources.js.length + ' 个，样式表 ' + m.sources.css.length + ' 个');
