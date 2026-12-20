#!/usr/bin/env python3
"""
根据多分辨率截图运行日志生成 docs/截图记录.md（Python 标准库）。

用法（在 DSP-Studio 目录下）：
    DSP_BASE=file:///…/release/DSP-Studio/index.html node tests/browser/steps.js tests/browser/screens.json docs/screenshots > screens.log
    python3 tools/shots_record.py screens.log
"""
import collections
import datetime
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
NAMES = {'home': '首页', 'seq': '序列与运算', 'conv': '卷积', 'dft': 'DFT 与 IDFT', 'leakage': '采样与频谱泄漏',
         'fft': 'FFT 蝶形实验室', 'block': '分块卷积', 'ztrans': 'Z 变换与零极点', 'iir': 'IIR 设计', 'fir': 'FIR 窗函数法',
         'train': '考试训练中心'}


def main(log_path: str) -> int:
    log = pathlib.Path(log_path).read_text(encoding='utf-8')
    checks = collections.defaultdict(list)
    for line in log.splitlines():
        m = re.match(r'^(PASS|FAIL) (\S+?)：(.*)$', line)
        if m:
            checks[m.group(2)].append((m.group(1), m.group(3)))
    shots = re.findall(r'^shot (\S+\.png)$', log, re.M)
    total = sum(len(v) for v in checks.values())
    failed = sum(1 for v in checks.values() for s, _ in v if s == 'FAIL')
    summary = re.search(r'expect: (\d+) passed, (\d+) failed', log)
    lines = ['# 多分辨率截图记录', '',
             '> 由 `tools/shots_record.py` 根据截图运行日志生成。环境：Linux + Chromium（playwright-core 驱动，断网），'
             '页面为离线单文件版 `release/DSP-Studio/index.html`。Windows 字体下字形会略有不同。**开发者自测，不等于独立验收。**', '',
             f'- 生成时间：{datetime.datetime.now():%Y-%m-%d %H:%M}',
             f'- 截图 {len(shots)} 张，布局检查 {total} 项，失败 {failed} 项' + (f'（执行器汇总：{summary.group(1)} 通过 / {summary.group(2)} 失败）' if summary else ''),
             '- 每张截图对应的检查：页面无滚动溢出；图形区域不小于 120×90 像素；右侧参数栏完整可见且宽度 ≥ 200 像素（首页、训练中心只查第一项）。',
             '- 控制台错误：' + ('无' if 'console errors: none' in log else '有（见日志）') + '；网络请求：' + ('无' if 'blocked network requests: none' in log else '有（见日志）'), '',
             '| 截图 | 模块 | 分辨率 | 主题 | 检查结果 |', '| --- | --- | --- | --- | --- |']
    for s in shots:
        tag = s[:-4]
        mod, res, theme = tag.split('_')
        res_checks = checks.get(tag, [])
        ok = all(st == 'PASS' for st, _ in res_checks)
        lines.append(f'| [{s}](screenshots/{s}) | {NAMES.get(mod, mod)} | {res.replace("x", "×")} | {"深色" if theme == "dark" else "浅色"} | '
                     f'{"✓ " + str(len(res_checks)) + " 项通过" if ok else "✗ " + "；".join(d for st, d in res_checks if st == "FAIL")} |')
    lines.append('')
    (ROOT / 'docs' / '截图记录.md').write_text('\n'.join(lines), encoding='utf-8')
    print(f'docs/截图记录.md：{len(shots)} 张截图，{total} 项检查，失败 {failed}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
