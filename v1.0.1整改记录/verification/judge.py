#!/usr/bin/env python3
"""
v1.0.1 反向回归测试 · 第 3 步：用 NumPy 独立计算参考值，判定每个版本页面上的显示是否正确

用法：
    python3 -I judge.py cases.json v1.0.0=obs_v100.json v1.0.1=obs_v101.json [--out 结果目录]

· 参考值全部在本文件中按定义独立计算（窗函数按分母 L−1 的对称窗定义、FIR 按理想冲激响应乘窗、
  Z 逆变换用围线积分、FFT 按教材的逐级蝶形递推），不调用、不复制 DSP Studio 的实现；
· “判定口径”来自任务要求与独立验收报告（例如“答 0 不能判对”“0.989 与 1.011 对称”），写在每个用例旁；
· 同一份用例、同一个判定函数分别作用于各版本的观测结果，输出前后对照表。
需要 Python 3 与 NumPy；不需要 SciPy。
"""
import csv
import io
import json
import math
import pathlib
import re
import sys

import numpy as np

PI = math.pi


# =============================== 公共参考实现 ===============================
def window(kind, L, beta=7.865):
    """对称窗（分母 L−1），与课件 FIR 窗函数定义一致"""
    n = np.arange(L)
    if L == 1:
        return np.ones(1)
    a = 2 * PI * n / (L - 1)
    if kind == 'rect':
        return np.ones(L)
    if kind == 'hann':
        return 0.5 - 0.5 * np.cos(a)
    if kind == 'hamming':
        return 0.54 - 0.46 * np.cos(a)
    if kind == 'blackman':
        return 0.42 - 0.5 * np.cos(a) + 0.08 * np.cos(2 * a)
    if kind == 'kaiser':
        return np.i0(beta * np.sqrt(1 - (1 - 2 * n / (L - 1)) ** 2)) / np.i0(beta)
    raise ValueError(kind)


def dtft_mag(h, w):
    """|Σ h(n) e^{−jωn}|，w 为频率数组（分块计算，避免占用过多内存）"""
    out = np.empty(len(w))
    n = np.arange(len(h))
    for i in range(0, len(w), 4000):
        ww = w[i:i + 4000]
        out[i:i + 4000] = np.abs(np.exp(-1j * np.outer(ww, n)) @ h)
    return out


def first_null(wv):
    """窗谱第一谷点（rad/sample）：密集网格找第一个局部极小，再三点抛物线细化"""
    L = len(wv)
    w = np.linspace(0, 8 * PI / L * 2, 40001)
    m = dtft_mag(wv, w)
    for i in range(1, len(m) - 1):
        if m[i] <= m[i - 1] and m[i] <= m[i + 1]:
            # 在 [w[i-1], w[i+1]] 上再密一层
            ww = np.linspace(w[i - 1], w[i + 1], 2001)
            mm = dtft_mag(wv, ww)
            return float(ww[int(np.argmin(mm))])
    return PI


def num(s):
    return float(s.replace('−', '-'))


# =============================== S01 Z 变换 ===============================
def z_expand(items):
    zs, ps = [], []
    for it in items:
        dst = zs if it['t'] == 'z' else ps
        c = complex(it['re'], it['im'])
        dst.append(c)
        if it.get('conj'):
            dst.append(c.conjugate())
    return zs, ps


def z_reference(params):
    zs, ps = z_expand(params['items'])
    # 精确相消：数值完全相等的零点、极点按重数一一抵消（用例输入都是精确的小数）
    zs2, ps2 = list(zs), list(ps)
    for zz in list(zs2):
        if zz in ps2:
            ps2.remove(zz)
            zs2.remove(zz)
    radii = sorted({round(abs(p), 12) for p in ps2 if abs(p) > 1e-12})
    nopt = len(radii) + 1 if radii else 1
    roc = params['roc']
    idx = nopt - 1 if roc == 'outer' else (0 if roc == 'inner' else max(0, min(nopt - 1, int(roc))))
    if not radii:
        inner, outer = 0.0, math.inf
    else:
        inner = 0.0 if idx == 0 else radii[idx - 1]
        outer = math.inf if idx == len(radii) else radii[idx]
    stable = inner < 1 < outer
    # 围线积分 h(n) = (1/2π)∫ H(re^{jθ}) (re^{jθ})^n dθ，半径取 ROC 内一点
    if outer == math.inf:
        r = (inner * 1.5 + 0.5) if inner > 0 else 1.0
    elif inner == 0:
        r = outer * 0.5
    else:
        r = math.sqrt(inner * outer)
    M = 8192
    th = 2 * PI * np.arange(M) / M
    zc = r * np.exp(1j * th)
    H = params['K'] * np.ones(M, complex)
    for q in zs2:
        H *= (zc - q)
    for p in ps2:
        H /= (zc - p)
    h = {n: float(np.real(np.mean(H * zc ** n))) for n in range(-3, 4)}
    return {'nopt': nopt, 'stable': stable, 'h': [h[n] for n in range(-3, 4)]}


def judge_S01(obs, cases):
    out = []
    for c, o in zip(cases['S01'], obs['S01']):
        ref = z_reference(c['params'])
        sel = [x for x in o['opts'] if x['on']]
        page_stable = None
        if sel:
            t = sel[0]['text']
            page_stable = ('不稳定' not in t) and ('稳定' in t)
        hv = None
        if o.get('hRow'):
            try:
                hv = [num(v) for v in o['hRow'].split(',')]
            except ValueError:
                hv = None
        ok_h = hv is not None and len(hv) == 7 and max(abs(a - b) for a, b in zip(hv, ref['h'])) <= 2e-3
        ok = (page_stable == ref['stable']) and (len(o['opts']) == ref['nopt']) and ok_h
        out.append(dict(id=c['id'], ok=ok, detail=f"页面：{len(o['opts'])} 个 ROC，选中项{'稳定' if page_stable else '不稳定'}，h(−3…3)={o.get('hRow')}；参考：{ref['nopt']} 个 ROC，{'稳定' if ref['stable'] else '不稳定'}，h={[round(v, 3) for v in ref['h']]}"))
    return out


# =============================== S02–S04 泄漏 ===============================
def theory_claim(text):
    """从“最大谱线”说明中取出页面声称的理论值；没有“理论 … = 数”形式的断言时返回 None"""
    for m in re.finditer('理论', text):
        seg = re.split('[；，）（]', text[m.end():])[0]
        g = re.match(r'\s*([-−]?\d+(?:\.\d+)?)', seg)
        if g:
            return num(g.group(1))
        g = re.search(r'=\s*([-−]?\d+(?:\.\d+)?)', seg)
        if g:
            return num(g.group(1))
    return None


def judge_LEAK(obs, cases):
    out = []
    for c, o in zip(cases['LEAK'], obs['LEAK']):
        p = c['params']
        L, N, fs = p['L'], p['N'], p['fs']
        n = np.arange(L)
        x = p['A'] * np.cos(2 * PI * p['f0'] * n / fs + p['phiDeg'] * PI / 180)
        if p['two']:
            x = x + p['A1'] * np.cos(2 * PI * p['f1'] * n / fs)
        wv = window(p['win'], L, p['beta'])
        X = np.abs(np.fft.fft(x * wv, N))
        peak = float(X.max())
        problems, checks = [], []
        # ① 理论值断言：凡是写了“理论 … = 数”的条目，与该条目所指谱线 |X(k)| 的 NumPy 值比较
        for key, val in o['kv'].items():
            claim = theory_claim(val)
            if claim is None:
                continue
            g = re.search(r'\|X\((\d+)\)\|', val)
            kk = int(g.group(1)) if g else int(np.argmax(X[:N // 2 + 1]))
            checks.append('理论值')
            if abs(claim - X[kk]) > 1e-3 * max(1.0, X[kk]):
                problems.append(f'“{key}”声称理论值 {claim}，|X({kk})| 实为 {X[kk]:.4f}')
        # ①′ “最大谱线”的数值本身
        mx = next((v for k, v in o['kv'].items() if k.startswith('最大谱线')), '')
        g = re.search(r'\|X\((\d+)\)\| = ([\d.]+)', mx)
        if g:
            checks.append('最大谱线')
            hmax = float(np.max(X[:N // 2 + 1]))
            if abs(float(g.group(2)) - hmax) > 1e-3 * max(1.0, hmax):
                problems.append(f'最大谱线显示 {g.group(2)}，实际 {hmax:.4f}')
        # ② “其余谱线为 0”的断言
        if re.search('都为 0|数值上为 0', o['side']):
            checks.append('零谱线')
            nz = int(np.sum(X > 1e-6 * peak))
            if nz > 2:
                big = sorted(X, reverse=True)
                problems.append(f'声称其余谱线为 0，实际非零谱线 {nz} 根（第三大 {big[2]:.4f}）')
        # ③ 主瓣半宽（图中阴影标签、文字）
        hz = first_null(wv) * fs / (2 * PI)
        for t in o['svgText'] + [o['side']]:
            for g in re.finditer(r'主瓣 ±([\d.]+) ?Hz', t):
                checks.append('图中主瓣半宽')
                v = float(g.group(1))
                if abs(v - hz) > 5e-3 * hz:
                    problems.append(f'图中主瓣 ±{v} Hz，第一零点实为 ±{hz:.3f} Hz')
            for g in re.finditer(r'主瓣半宽[^\d]{0,16}?([\d.]+) ?Hz', t):
                checks.append('文字主瓣半宽')
                v = float(g.group(1))
                if abs(v - hz) > 5e-3 * hz:
                    problems.append(f'文字主瓣半宽 {v} Hz，第一零点实为 {hz:.3f} Hz')
        out.append(dict(id=c['id'], ok=not problems, detail=('；'.join(problems) if problems else '核对了：' + ('、'.join(sorted(set(checks))) or '无可核对的断言') + f'（实际峰值 {peak:.4f}，第一零点 {hz:.3f} Hz）')))
    return out


# =============================== S05–S06 FIR ===============================
TABLE_AS = [('rect', 21), ('hann', 44), ('hamming', 53), ('blackman', 74)]


def fir_design(typ, win, N, wc, beta=None):
    n = np.arange(N)
    a = (N - 1) / 2
    m = n - a
    with np.errstate(divide='ignore', invalid='ignore'):
        lp = np.where(np.abs(m) < 1e-12, wc / PI, np.sin(wc * m) / (PI * m))
        allp = np.where(np.abs(m) < 1e-12, 1.0, np.sin(PI * m) / (PI * m))
    hd = lp if typ == 'lowpass' else allp - lp
    return hd * window(win, N, beta if beta is not None else 7.865)


def stop_att(h, band):
    w = np.linspace(band[0], band[1], 20001)
    m = dtft_mag(h, w)
    i = int(np.argmax(m))
    lo, hi = w[max(0, i - 1)], w[min(len(w) - 1, i + 1)]
    ww = np.linspace(lo, hi, 401)
    mm = max(float(m.max()), float(dtft_mag(h, ww).max()))
    return -20 * math.log10(mm)


def fir_reference(p):
    typ = p['type']
    wp, ws = p['wp'] * PI, p['ws'] * PI
    win = p['win']
    if win == 'auto':      # 课件窗函数表：取表中阻带最小衰减 ≥ As 的第一个窗，否则布莱克曼
        win = next((k for k, a in TABLE_AS if a >= p['As']), 'blackman')
    wc = p['wc'] * PI if p['wcMode'] == 'manual' else (wp + ws) / 2
    band = (ws, PI) if typ == 'lowpass' else (0.0, ws)
    for N in range(3, 401):
        if typ == 'highpass' and N % 2 == 0:
            continue
        a = stop_att(fir_design(typ, win, N, wc), band)
        if a >= p['As']:
            return {'N': N, 'As': a, 'win': win}
    return {'N': None, 'win': win}


def judge_FIR(obs, cases):
    out = []
    for c, o in zip(cases['FIR'], obs['FIR']):
        ref = fir_reference(c['params'])
        v = o['kv'].get('严格达标最短 N', '')
        g = re.match(r'(\d+)', v)
        pageN = int(g.group(1)) if g else None
        err = o['kv'].get('错误', '')
        if ref['N'] is None:
            ok = pageN is None and '未找到' in (v + err)
        else:
            ok = pageN == ref['N']
        att = o['kv'].get('实测阻带最小衰减', '')
        ga = re.match(r'([\d.]+)', att)
        if ok and ref['N'] is not None and ga:
            ok = abs(float(ga.group(1)) - ref['As']) <= 2e-3
        out.append(dict(id=c['id'], ok=ok, detail=f"页面：严格达标 N={pageN}，实测 {att[:12]}{('，错误：' + err[:40]) if err else ''}；参考：{ref['win']} 窗 N={ref['N']}" + (f"，{ref['As']:.3f} dB" if ref['N'] else '')))
    return out


# =============================== S07 序列练习 ===============================
def parse_seq_statement(st):
    m = re.search(r'x\(n\)=\\\{(.*?)\\\}', st)
    body = m.group(1)
    vals, zero = [], None
    for i, tok in enumerate(re.split(r',(?![^{]*\})', body)):
        u = re.match(r'\\underset\{\\uparrow\}\{(-?\d+)\}', tok)
        if u:
            zero = i
            vals.append(int(u.group(1)))
        else:
            vals.append(int(tok))
    n1 = re.search(r'n_1=(-?\d+)', st)
    n0 = int(n1.group(1)) if n1 else -zero
    mm = int(re.search(r'y\(n\)=x\((-?\d+)-n\)', st).group(1))
    return n0, vals, mm


def judge_S07(obs, cases):
    out, bad = [], []
    for o in obs['S07']:
        n0, x, m = parse_seq_statement(o['statement'])
        nz = [n0 + i for i, v in enumerate(x) if v != 0]
        a, b = (m - max(nz), m - min(nz)) if nz else (None, None)
        ans = {f['key']: f for f in o['answers']}

        def y(nn):
            k = m - nn
            return x[k - n0] if n0 <= k < n0 + len(x) else 0
        errs = []
        if ans['a']['answer'] != a or ans['b']['answer'] != b:
            errs.append(f"区间 页面[{ans['a']['answer']},{ans['b']['answer']}] 参考[{a},{b}]")
        for key in ('c', 'd'):
            nn = int(re.search(r'y\((-?\d+)\)', ans[key]['label']).group(1))
            if ans[key]['answer'] != y(nn):
                errs.append(f'y({nn}) 页面 {ans[key]["answer"]} 参考 {y(nn)}')
        if errs:
            bad.append(f"种子 {o['seed']}：" + '，'.join(errs))
    out.append(dict(id=f"S07-非零区间 种子 1–{len(obs['S07'])}", ok=not bad, detail=(f'{len(bad)} 个种子不符；例：' + '；'.join(bad[:3])) if bad else f"{len(obs['S07'])} 个种子的起点、终点、两个样本值全部与独立解析一致"))
    return out


# =============================== S08–S09 判分 ===============================
def judge_GRADE(obs, cases):
    out = []
    for c, o in zip(cases['GRADE'], obs['GRADE']):
        out.append(dict(id=f"判分：{c['input']} vs {c['expected'] if not isinstance(c['expected'], float) else round(c['expected'], 9)}", ok=(o['ok'] == c['expect']), detail=f"期望{'判对' if c['expect'] else '判错'}，页面{'判对' if o['ok'] else '判错'}（{c['why']}）"))
    ii = obs['IMPINV']
    g = re.search(r'\\dfrac\{(\d+)\}\{\(s\+(\d+)\)\(s\+(\d+)\)\}', ii['statement'])
    T = float(re.search(r'T=([\d.]+)', ii['statement']).group(1))
    k, a, b = int(g.group(1)), int(g.group(2)), int(g.group(3))
    b1 = T * k / (b - a) * (math.exp(-a * T) - math.exp(-b * T))
    ok = (not ii['withZero'][0]) and ii['with00705'][0] and ii['withZero'][1] and ii['withZero'][2]
    out.append(dict(id='S08-impinv 种子 2 题卡：b1 填 0 / 0.00705', ok=ok, detail=f"独立计算 b1=T(e^(-{a}T)−e^(-{b}T))={b1:.9f}；填 0 时 b1 {'判对' if ii['withZero'][0] else '判错'}，填 0.00705 时 {'判对' if ii['with00705'][0] else '判错'}"))
    z = obs['ZERO']
    out.append(dict(id='S08-全部题型 × 种子 1–100：非零答案（|答案|≥1e-3）答 0 不得判对', ok=not z, detail=(f'{len(z)} 个字段答 0 被判对，例：' + '；'.join(f"{q['mod']}/{q['gen']}-{q['seed']} {q['key']}={q['answer'] if not isinstance(q['answer'], dict) else q['answer']}" for q in z[:4])) if z else '无'))
    s = obs['SELF']
    out.append(dict(id='S08-显示的参考答案原样回填必须判对（全部题型 × 种子 1–100）', ok=not s['bad'], detail=f"{s['problems']} 道题、{s['fields']} 个字段，失败 {len(s['bad'])}" + (('；例：' + json.dumps(s['bad'][:3], ensure_ascii=False)) if s['bad'] else '')))
    return out


# =============================== 其余问题 ===============================
def judge_misc(obs, cases):
    out = []
    # S10
    for r in obs['S10']:
        ok = r['negativeCount'] == 0 and min(r['svgHeights'] or [0]) >= 100 and not r['hScroll']
        out.append(dict(id=f"S10-910×512 {r['module']}", ok=ok, detail=f"负尺寸属性 {r['negativeCount']} 个{(' ' + ','.join(r['negative'][:3])) if r['negative'] else ''}；图高 {r['svgHeights']}；横向滚动 {'有' if r['hScroll'] else '无'}"))
    # S11
    s11 = obs['S11']
    before = {'attempts': 9, 'correct': 9, 'perGen': {}, 'wrong': [], 'history': []}
    for name in ('bad', 'mixed'):
        r = s11[name]
        dft = json.loads(r['dft']) if r['dft'] else None
        ok = dft == before and r['seq'] is None and any('失败' in t for t in r['toasts']) and not any('已导入' in t for t in r['toasts'])
        out.append(dict(id=f'S11-导入{"无效" if name == "bad" else "混合"}文件', ok=ok, detail=f"提示：{r['toasts']}；dft 记录{'未改变' if dft == before else '被改变'}；seq 记录{'未写入' if r['seq'] is None else '被写入'}"))
    r = s11['good']
    dft = json.loads(r['dft']) if r['dft'] else {}
    exp = r['file']['practice']['dft']
    ok = dft.get('wrong') == exp['wrong'] and dft.get('history') == exp['history'] and dft.get('attempts') == exp['attempts'] and any('已导入 1 个模块' in t for t in r['toasts'])
    out.append(dict(id='S11-导入有效文件', ok=ok, detail=f"提示：{r['toasts']}；记录{'与文件一致' if ok else '不一致'}"))
    # S12
    csv_text = obs['S12']['csv']
    rows = list(csv.reader(io.StringIO(csv_text or '')))
    bad = []
    if rows:
        hdr = rows[0]
        im, ia = hdr.index('|X(k)|'), hdr.index('angle(rad)')
        mags = [float(r[im]) for r in rows[1:]]
        big = max(mags)
        for r in rows[1:]:
            if float(r[im]) <= 1e-9 * big and r[ia].strip() not in ('', 'NaN'):
                bad.append(f'k={r[0]} |X|={r[im]} 却导出相位 {r[ia]}')
    out.append(dict(id='S12-DFT 直流示例导出：零幅度谱线不给相位', ok=bool(rows) and not bad, detail=('；'.join(bad[:3]) if bad else ('无 CSV' if not rows else f'{len(rows) - 1} 行，零幅度谱线相位均留空'))))
    # S13
    st = obs['S13']['statement']
    out.append(dict(id='S13-倒位序题写明从 0 开始的存储下标', ok=('从 0 开始' in st), detail=re.sub(r'\$.*?\$', '…', st)[:90]))
    # S14
    s14 = obs['S14']
    ok = '实数' in s14['label'] and '只支持实数' in (s14['err'] or '')
    out.append(dict(id='S14-卷积页输入复数时说明仅支持实数', ok=ok, detail=f"标签：{s14['label']}；提示：{s14['err']}"))
    # S15
    s15 = obs['S15']
    over = [t for t in s15['fir'] if t['right'] > t['width'] - 2]
    ok = s15['fft']['minFont'] >= 9 and not over
    out.append(dict(id='S15-1366×768：32 点蝶形最小字号 ≥ 9 px、FIR 图题不超出图宽', ok=ok, detail=f"蝶形最小字号 {s15['fft']['minFont']} px；超宽图题 {[t['title'] for t in over]}"))
    # 控制台与网络
    out.append(dict(id='全程控制台无错误、无外部网络请求', ok=not obs['consoleErrors'] and not obs['blocked'], detail=f"控制台错误 {len(obs['consoleErrors'])} 条{(' 例：' + obs['consoleErrors'][0][:80]) if obs['consoleErrors'] else ''}；拦截请求 {len(obs['blocked'])} 个"))
    return out


def bitrev(i, M):
    return int(format(i, f'0{M}b')[::-1], 2)


def judge_FFT(obs, cases):
    out = []
    total_bf = 0
    errs = []
    for t in obs['PROTECT_FFT']:
        N, algo = t['N'], t['algo']
        M = int(math.log2(N))
        x = np.array([complex((i % 5) - 2, [0, 2, -1][i % 3]) for i in range(N)])
        v = x[[bitrev(i, M) for i in range(N)]] if algo == 'dit' else x.copy()
        for r in range(1, M + 1):
            d = 2 ** (r - 1) if algo == 'dit' else 2 ** (M - r)
            nv = v.copy()
            pairs = set()
            for i in range(N):
                if i & d:
                    continue
                j = i + d
                p = (i % d) * N // (2 * d)
                W = np.exp(-2j * PI * p / N)
                a, b = v[i], v[j]
                if algo == 'dit':
                    nv[i], nv[j] = a + W * b, a - W * b
                else:
                    nv[i], nv[j] = a + b, (a - b) * W
                pairs.add((i, j, p))
            v = nv
            st = t['stages'][r]
            page = np.array([complex(a, b) for a, b in st['values']])
            if np.max(np.abs(page - v)) > 1e-9:
                errs.append(f'{algo.upper()}{N} 第 {r} 级数值不符')
            if {tuple(b) for b in st['bf']} != pairs:
                errs.append(f'{algo.upper()}{N} 第 {r} 级蝶形配对或指数不符')
            total_bf += len(st['bf'])
        ref = np.fft.fft(x)
        outp = np.array([complex(a, b) for a, b in t['output']])
        if np.max(np.abs(outp - ref)) > 1e-9:
            errs.append(f'{algo.upper()}{N} 输出与 numpy.fft.fft 不符')
    out.append(dict(id='保护-FFT 4/8/16/32 点 DIT、DIF 逐级蝶形与 NumPy 一致', ok=not errs, detail=(f'共 {total_bf} 个蝶形逐个核对；' + ('；'.join(errs[:4]) if errs else '全部一致'))))
    return out


GROUPS = [('S01 Z 变换零极点相消', judge_S01), ('S02–S04 采样与泄漏', judge_LEAK), ('S05–S06 FIR 严格长度', judge_FIR),
          ('S07 序列练习', judge_S07), ('S08–S09 判分', judge_GRADE), ('S10–S15 交互与显示', judge_misc), ('保护：FFT 蝶形', judge_FFT)]


def main():
    args = sys.argv[1:]
    outdir = None
    if '--out' in args:
        i = args.index('--out')
        outdir = pathlib.Path(args[i + 1])
        args = args[:i] + args[i + 2:]
    cases = json.loads(pathlib.Path(args[0]).read_text(encoding='utf-8'))
    versions = [a.split('=', 1) for a in args[1:]]
    allres = {}
    for name, path in versions:
        obs = json.loads(pathlib.Path(path).read_text(encoding='utf-8'))
        res = []
        for g, fn in GROUPS:
            for r in fn(obs, cases):
                r['group'] = g
                res.append(r)
        allres[name] = res
        npass = sum(r['ok'] for r in res)
        print(f'== {name}：{npass}/{len(res)} 项通过')
        for r in res:
            print(('  PASS ' if r['ok'] else '  FAIL ') + r['id'] + '｜' + r['detail'][:150])
    if outdir:
        outdir.mkdir(parents=True, exist_ok=True)
        (outdir / 'judge_results.json').write_text(json.dumps(allres, ensure_ascii=False, indent=1), encoding='utf-8')
        names = [n for n, _ in versions]
        with (outdir / 'judge_results.csv').open('w', encoding='utf-8-sig', newline='') as f:
            wr = csv.writer(f)
            wr.writerow(['分组', '用例'] + [f'{n} 结果' for n in names] + [f'{n} 实测' for n in names])
            for i, r in enumerate(allres[names[0]]):
                wr.writerow([r['group'], r['id']] + ['通过' if allres[n][i]['ok'] else '失败' for n in names] + [allres[n][i]['detail'] for n in names])
        print('已写出', outdir / 'judge_results.json', outdir / 'judge_results.csv')
    # 退出码：最后一个版本（被测新版本）有失败则为 1
    return 0 if all(r['ok'] for r in allres[versions[-1][0]]) else 1


if __name__ == '__main__':
    sys.exit(main())
