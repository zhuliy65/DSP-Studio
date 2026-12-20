# -*- coding: utf-8 -*-
"""
DSP Studio 独立验证 · 一键运行

    python3 -I -X utf8 verify/verify_all.py

流程：生成用例（make_cases.py）→ node tools/run_cases.js → 与 Python 独立期望值逐项比对
→ 打印分组统计，写出 verify/out/验证报告.md、verify/out/summary.json，
最后一行输出 VERIFY_SUMMARY {...}；有任何失败时退出码为 1。
"""
import datetime
import json
import os
import platform
import subprocess
import sys
sys.dont_write_bytecode = True   # 不在 verify/ 下留 __pycache__
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(HERE, 'out')
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
import make_cases as MC  # noqa: E402


def node_version():
    try:
        return subprocess.run(['node', '--version'], capture_output=True, text=True, timeout=30).stdout.strip()
    except Exception as e:  # noqa: BLE001
        return '未知（%s）' % e


def run_js(cases_path, res_path):
    cmd = ['node', os.path.join(ROOT, 'tools', 'run_cases.js'), cases_path, res_path]
    t0 = time.time()
    p = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT, timeout=600)
    dt = time.time() - t0
    if p.returncode != 0:
        print(p.stdout)
        print(p.stderr, file=sys.stderr)
        raise SystemExit('run_cases.js 运行失败（退出码 %d）' % p.returncode)
    return p.stdout.strip(), dt


def evaluate(S, results):
    rows = []
    for chk in S.checks:
        res = results.get(chk['cid'])
        ok, detail = False, ''
        try:
            if res is None:
                ok, detail = False, 'JS 结果里没有这个用例'
            elif chk['expect_error']:
                ok, detail = chk['fn'](res)
            elif isinstance(res, dict) and 'error' in res:
                ok, detail = False, 'JS 报错：%s' % res['error']
            else:
                v = MC.getp(res, chk['path']) if chk['path'] not in (None, '') else res
                ok, detail = chk['fn'](v)
        except Exception as e:  # noqa: BLE001
            ok, detail = False, '比对时异常：%s: %s' % (type(e).__name__, e)
        rows.append(dict(group=chk['group'], cid=chk['cid'], kind=chk['kind'], desc=chk['desc'], name=chk['name'],
                         ok=bool(ok), detail=detail, params=chk['params']))
    return rows


def group_stats(rows):
    order, stats = [], {}
    for r in rows:
        g = r['group']
        if g not in stats:
            order.append(g)
            stats[g] = dict(total=0, passed=0, failed=0, cases=set())
        s = stats[g]
        s['total'] += 1
        s['passed'] += r['ok']
        s['failed'] += (not r['ok'])
        s['cases'].add(r['cid'])
    return order, stats


def write_report(rows, order, stats, env, ncases, path, ncases_obs=0):
    total = len(rows)
    passed = sum(r['ok'] for r in rows)
    failed = total - passed
    L = []
    L.append('# DSP Studio 核心算法独立验证报告')
    L.append('')
    L.append('- 生成时间：%s' % env['time'])
    L.append('- 环境：Python %s，NumPy %s，Node %s，%s' % (env['python'], env['numpy'], env['node'], env['platform']))
    L.append('- 被测对象：`src/core/*.js`，经 `tools/run_cases.js` 调用（%d 个用例，耗时 %.2f s）' % (ncases, env['js_time']))
    L.append('- 期望值来源：`verify/dsp_ref.py` 自写 NumPy 实现、闭式解、知识库已核验的题目数值；**不读取、不抄录 JS 实现与输出**')
    L.append('- 容差：精确算法相对/绝对 1e-9 量级（个别病态量放宽，见各检查名）；滤波器实测指标 1e-3 dB；知识库数值按其给出的位数（半个末位）')
    L.append('')
    L.append('## 总计')
    L.append('')
    L.append('| 检查项 | 通过 | 失败 |')
    L.append('| ---: | ---: | ---: |')
    L.append('| %d | %d | %d |' % (total, passed, failed))
    L.append('')
    L.append('## 分组统计')
    L.append('')
    L.append('| 分组 | 用例数 | 检查项 | 通过 | 失败 |')
    L.append('| --- | ---: | ---: | ---: | ---: |')
    for g in order:
        s = stats[g]
        L.append('| %s | %d | %d | %d | %d |' % (g, len(s['cases']), s['total'], s['passed'], s['failed']))
    L.append('')
    L.append('## 失败明细')
    L.append('')
    fails = [r for r in rows if not r['ok']]
    if not fails:
        L.append('无。')
    else:
        L.append('| 用例 | 分组 | 说明 | 检查项 | 详情 |')
        L.append('| --- | --- | --- | --- | --- |')
        for r in fails:
            prm = json.dumps(r['params'], ensure_ascii=False)
            if len(prm) > 300:
                prm = prm[:300] + '…'
            det = r['detail'].replace('|', '\\|').replace('\n', ' ')
            L.append('| `%s` | %s | %s | %s | %s；参数 `%s` |' % (r['cid'], r['group'], r['desc'].replace('|', '\\|'),
                                                            r['name'].replace('|', '\\|'), det, prm.replace('|', '\\|')))
    L.append('')
    L.append('## 说明')
    L.append('')
    L.append('- 用例与检查项由 `verify/make_cases.py` 生成；期望值只保存在 Python 端，`verify/out/cases.json` 中只有输入参数。')
    L.append('- 另有 %d 个“接口口径观察”用例（编号 obs_*）只记录 JS 行为、不计入通过/失败，见 `疑似问题.md` 第二节。' % ncases_obs)
    L.append('- 疑似 JS 问题的数学分析见 `verify/out/疑似问题.md`（若存在）。')
    L.append('- MATLAB 复核脚本 `verify/verify_dsp_studio.m` 未在本环境运行。')
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(L) + '\n')


def reasoning_for(r):
    """已人工分析过的失败类型 → 数学/语义说明（按用例内容识别，用例编号变化也能对上）。"""
    prm = r['params']
    if r['kind'] == 'cexpr' and prm.get('s') == '1..2':
        return ("'1..2' 不是合法数字。JS 把它读成 '1.' 与 '.2' 的隐式乘法，静默得到 0.2。"
                "期望与 '1+'、'2**3' 等一样报语法错误。影响：answer_check 用同一解析器，学生把 1.2 误敲成 '1..2' 时会被当作 0.2 判错，"
                "而不是提示“无法解析”。严重度：低。")
    if r['kind'] == 'parse_seq':
        s = prm.get('s', '')
        if s.strip().startswith('(') or s.strip().endswith(')'):
            return ("序列串的首字符 '(' 或末字符 ')' 被当成包住整个序列的括号剥掉（与 {}、[] 同样处理），"
                    "于是首项/末项的括号不再配对而报错。各项本应按复数表达式求值（'1, 2+j'、'1, (2), 3' 都被接受），"
                    "所以 '1, exp(j*pi)' 应得 [1, -1]，'(1+j), 2' 应得 [1+j, 2]，'(1),(2)' 应得 [1, 2]。"
                    "建议：只有首尾括号互相配对且包住整串时才剥离。严重度：中低（合法输入被拒，但不会给出错值）。")
    return '（尚未人工分析：请对照参数与详情复核）'


def write_issues(rows, S, results, path):
    fails = [r for r in rows if not r['ok']]
    L = ['# 疑似问题与接口口径观察', '',
         '> 由 `verify/verify_all.py` 自动生成（%s）。期望值由 Python 独立推出；本文件只记录与 JS 不一致之处及其数学/语义理由。' %
         datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'), '']
    L.append('## 一、比对失败（计入失败数）')
    L.append('')
    if not fails:
        L.append('无。')
    else:
        by_case = {}
        for r in fails:
            by_case.setdefault(r['cid'], []).append(r)
        for cid, rs in by_case.items():
            r0 = rs[0]
            L.append('### `%s`（%s）%s' % (cid, r0['kind'], r0['desc']))
            L.append('')
            L.append('- 输入：`%s`' % json.dumps(r0['params'], ensure_ascii=False))
            L.append('- JS 输出：`%s`' % json.dumps(results.get(cid), ensure_ascii=False)[:400])
            for r in rs:
                L.append('- 检查「%s」：%s' % (r['name'], r['detail']))
            L.append('- 分析：%s' % reasoning_for(r0))
            L.append('')
    L.append('## 二、接口口径观察（不计入通过/失败）')
    L.append('')
    L.append('接口说明没有写明的地方，这里只记录 JS 当前的实际行为，供作者决定是否需要写进接口说明或修改。')
    L.append('')
    L.append('| 用例 | 观察点 | JS 实际输出 | 说明 |')
    L.append('| --- | --- | --- | --- |')
    for o in S.obs:
        rv = results.get(o['cid'])
        if o.get('fields') and isinstance(rv, dict) and 'error' not in rv:
            rv = {k: rv.get(k) for k in o['fields']}
        out = json.dumps(rv, ensure_ascii=False)
        if len(out) > 220:
            out = out[:220] + '…'
        L.append('| `%s` | %s；输入 `%s` | `%s` | %s |' % (o['cid'], o['desc'], json.dumps(o['params'], ensure_ascii=False)[:160].replace('|', '\\|'),
                                                  out.replace('|', '\\|'), o['note'].replace('|', '\\|')))
    L.append('')
    L.append('## 三、验证程序自身采用的口径（由接口说明推出或经观察确认，非数值期望）')
    L.append('')
    for t in NOTES:
        L.append('- ' + t)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(L) + '\n')


NOTES = [
    'iir_design / analog_butter 的 cutoff=custom：低通时 cutoffValue 为模拟截止 Ωc（rad/s），λc=Ωc/Ωp；高通/带通/带阻时 cutoffValue 直接是归一化 λc（接口说明未写，探测确认后按此生成期望）。',
    'cutoff=mid 取通带恰好与阻带恰好两个 λc 的算术平均（接口未写；几何平均会差约 1e-3）。',
    'meas.passLossRel / stopAttRel 以通带内实际最大增益为 0 dB 参考（与知识库模拟卷B七2 括号内数值一致）。',
    'okAbs/okRel 按“通带衰减 ≤ Ap、阻带衰减 ≥ As，容差 1e-6 dB”判；裕量落在 (−1e-3, −1e-6) dB 灰区的不判；ok 只在 okAbs=okRel 时核对。',
    'fir_measure.passLoss = −20lg min_{通带}|H|（绝对，不归一化）；II 型高通 H(π)=0 时只要求 passLoss 极大。',
    'fir_minlen：表选窗 = 矩形/汉宁/汉明/布莱克曼中第一个表值 ≥ As 的窗；tableN=ceil(kπ/Δω − 1e-9)，高通/带阻取奇数，低通/带通不强制奇偶；'
    '严格最短长度从小到大逐个实测（跳过 N≤2 时整窗为 0 的退化设计）。',
    'zroc 的 method（pf/contour）属实现细节，不核对；h(n) 用 ROC 内圆周上的数值围线积分独立计算。',
    'answer_check 的 tol：接受 max(atol, rtol|e|) 或 atol+rtol|e| 两种口径，ok 只用两种口径结论相同的用例核对。',
    'leakage.info 的附加字段：kNear=round(k0)，fNear=kNear·fs/N，offset=k0−kNear，cyclesInWindow=f0·L/fs，integerCycles/onBin 为是否整数，aliasFreq 为折叠到 [0, fs/2] 的频率。',
]


def main():
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    S = MC.build_suite()
    cases_path = MC.write_cases(S)
    res_path = os.path.join(OUT, 'js_results.json')
    print('[1/3] 用例：%d 个，检查项：%d 项（生成 %.1f s）→ %s' % (len(S.cases), len(S.checks), time.time() - t0, cases_path))
    msg, dt = run_js(cases_path, res_path)
    print('[2/3] %s（%.2f s）' % (msg, dt))
    with open(res_path, encoding='utf-8') as f:
        results = json.load(f)['results']
    rows = evaluate(S, results)
    order, stats = group_stats(rows)
    total = len(rows)
    passed = sum(r['ok'] for r in rows)
    failed = total - passed
    print('[3/3] 比对结果：')
    w = max(len(g) for g in order) + 2
    for g in order:
        s = stats[g]
        print('  %s 用例 %3d  检查 %4d  通过 %4d  失败 %3d' % (g.ljust(w), len(s['cases']), s['total'], s['passed'], s['failed']))
    print('  %s 用例 %3d  检查 %4d  通过 %4d  失败 %3d' % ('合计'.ljust(w), len(S.cases), total, passed, failed))
    fails = [r for r in rows if not r['ok']]
    if fails:
        print('\n失败明细：')
        for r in fails:
            print('  ✗ %s [%s] %s · %s：%s' % (r['cid'], r['group'], r['desc'], r['name'], r['detail'][:400]))
    env = dict(time=datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'), python=platform.python_version(),
               numpy=np.__version__, node=node_version(), platform=platform.platform(), js_time=dt)
    rpt = os.path.join(OUT, '验证报告.md')
    write_report(rows, order, stats, env, len(S.cases), rpt, len(S.obs))
    write_issues(rows, S, results, os.path.join(OUT, '疑似问题.md'))
    summary = dict(total=total, passed=passed, failed=failed, cases=len(S.cases), env=env,
                   groups={g: dict(cases=len(stats[g]['cases']), total=stats[g]['total'], passed=stats[g]['passed'], failed=stats[g]['failed']) for g in order},
                   failures=[dict(cid=r['cid'], group=r['group'], desc=r['desc'], check=r['name'], detail=r['detail']) for r in fails])
    with open(os.path.join(OUT, 'summary.json'), 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    print('\n报告：%s' % rpt)
    print('VERIFY_SUMMARY ' + json.dumps(dict(total=total, passed=passed, failed=failed)))
    return 1 if failed else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        print('VERIFY_SUMMARY ' + json.dumps(dict(total=0, passed=0, failed=1, error='验证程序异常')))
        sys.exit(1)
