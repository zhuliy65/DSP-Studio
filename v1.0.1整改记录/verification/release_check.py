#!/usr/bin/env python3
"""
v1.0.1 发行版一致性检查（防止“源码已修复，发行版仍是旧代码”）

用法（在 DSP-Studio 目录下）：
    python3 -I v1.0.1整改记录/verification/release_check.py <解压目标目录（可含中文与空格）>

检查项：
  1. release/SHA256SUMS.txt 中每个压缩包的哈希与文件一致（2026-12-20 起只保留 v1.0.1，不再检查 v1.0.0 原包）；
  2. v1.0.1 压缩包解压到给定目录后，每个文件与 release/DSP-Studio/ 下同名文件逐字节相同，且与 manifest.json 中的 SHA-256 一致；
  3. 用当前 src/ 重新构建一次（构建到临时目录，不覆盖发行版），与发行版 index.html 比较：除生成时间一行外完全相同；
  4. 发行版 index.html 中必须出现 v1.0.1 的修复标记、不得出现 v1.0.0 的问题代码。
结果写到 verification/results/release_check.json，并打印摘要。
"""
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
REL = ROOT / 'release'


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def main():
    dest = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp()) / '中文 路径'
    res = {'checks': []}

    def add(name, ok, detail):
        res['checks'].append({'name': name, 'ok': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + name + '｜' + detail)

    # 1. SHA256SUMS
    lines = [l.split('  ', 1) for l in (REL / 'SHA256SUMS.txt').read_text(encoding='utf-8').splitlines() if l.strip()]
    bad = [n for h, n in lines if sha(REL / n) != h]
    add('SHA256SUMS.txt 与压缩包一致', not bad and len(lines) >= 1, f'{len(lines)} 个包；不一致 {bad}')

    # 2. 解压比对
    z101 = REL / 'DSP-Studio-v1.0.1-离线版.zip'
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    with zipfile.ZipFile(z101) as z:
        assert z.testzip() is None
        names = z.namelist()
        z.extractall(dest)
    man = json.loads((REL / 'DSP-Studio' / 'manifest.json').read_text(encoding='utf-8'))
    mh = {f['file']: f['sha256'] for f in man['files']}
    diff = []
    for n in names:
        a = dest / n
        b = REL / n
        if a.read_bytes() != b.read_bytes():
            diff.append(n + '（与发行目录不同）')
        short = n.split('/', 1)[1]
        if short != 'manifest.json' and mh.get(short) != sha(a):
            diff.append(n + '（与 manifest 不符）')
    add('解压文件与发行目录逐字节相同、与 manifest 一致', not diff, f'{len(names)} 个文件，解压到 {dest}；问题 {diff}')
    res['extracted'] = str(dest / 'DSP-Studio' / 'index.html')

    # 3. 从当前源码重新构建（临时目录）并比较
    tmp = pathlib.Path(tempfile.mkdtemp())
    shutil.copytree(ROOT / 'src', tmp / 'src')
    shutil.copytree(ROOT / 'tools', tmp / 'tools')
    shutil.copytree(ROOT / 'docs', tmp / 'docs', ignore=shutil.ignore_patterns('screenshots'))
    subprocess.run(['node', str(tmp / 'tools' / 'build.js')], check=True, capture_output=True)
    norm = lambda t: re.sub(r'tools/build\.js，[^）]*）', 'tools/build.js，<时间>）', t)
    a = norm((tmp / 'release' / 'DSP-Studio' / 'index.html').read_text(encoding='utf-8'))
    b = norm((REL / 'DSP-Studio' / 'index.html').read_text(encoding='utf-8'))
    add('发行版 index.html 与当前 src 重新构建的结果相同（忽略生成时间）', a == b, f'{len(b)} 字符')
    shutil.rmtree(tmp)

    # 4. 修复标记
    html = (dest / 'DSP-Studio' / 'index.html').read_text(encoding='utf-8')
    must = {
        "UI.VERSION = '1.0.1'": '版本号',
        'function reduce(zeros, poles)': 'S01 零极点相消',
        'function toneTheory(': 'S02 单频理论幅度',
        'function windowMetrics(': 'S04 窗谱数值指标',
        'function minimalLength(type, winType, e, As, beta, Nstart, Nmax, wc)': 'S05 截止频率参数',
        'function coarseStopMax(': 'S06 必要条件筛查',
        'function support(s, eps)': 'S07 非零支撑',
        'frac: 0.03': 'S08 容限上限',
        'EPS_GUARD': 'S09 机器精度保护',
        "minmax(var(--cell-min-h)": 'S10 最小行高',
        'function validateProgressFile(': 'S11 导入校验',
        'function phaseInfo(': 'S12 相位有定义',
        '从 0 开始的下标': 'S13 题面',
        '本页只支持实数序列': 'S14 提示',
        'Math.max(10.5, Math.min(12.5': 'S15 字号',
        'function digitalFreq(': '一致性：IIR 结构频响',
        'function aliasing(s, N)': '一致性：混叠判断',
    }
    must_not = {
        'tableAs >= P.As - 6': 'S06 旧预判',
        "'（理论 A·L/2 = '": 'S02 旧标注',
        "DSP.win.WINDOWS[P.win].mainlobe / 2 * fs / L": 'S04 旧半宽',
        '与 N 无关（吉布斯现象）': '一致性：FIR 旧说法',
    }
    miss = [v for k, v in must.items() if k not in html]
    left = [v for k, v in must_not.items() if k in html]
    add('解压版 index.html 含全部 v1.0.1 修复标记', not miss, f'检查 {len(must)} 项，缺少 {miss}')
    add('解压版 index.html 不含 v1.0.0 的问题代码', not left, f'检查 {len(must_not)} 项，残留 {left}')

    out = ROOT / 'v1.0.1整改记录' / 'verification' / 'results' / 'release_check.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    # 写入记录前把本机的解压目录换成占位符，避免把本机路径写进公开的测试记录
    text = json.dumps(res, ensure_ascii=False, indent=1).replace(str(dest), '<解压目录>')
    out.write_text(text, encoding='utf-8')
    n = sum(c['ok'] for c in res['checks'])
    print(f'RELEASE_CHECK {n}/{len(res["checks"])}，解压版入口 {res["extracted"]}')
    return 0 if n == len(res['checks']) else 1


if __name__ == '__main__':
    sys.exit(main())
