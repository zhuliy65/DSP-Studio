# -*- coding: utf-8 -*-
"""
DSP Studio 独立验证 · 用例生成

* build_suite() 生成全部用例（交给 JS 的只有 id/kind/params）和比对检查项（期望值只留在 Python 这边）；
* 期望值来自 dsp_ref.py 的自写实现、闭式解或知识库已核验的题目数值，绝不来自 JS 输出；
* 单独运行本文件：只写出 verify/out/cases.json。
"""
import json
import math
import cmath
import os
import sys
sys.dont_write_bytecode = True   # 不在 verify/ 下留 __pycache__

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dsp_ref as R  # noqa: E402

PI = math.pi
OUT = os.path.join(HERE, 'out')
SQ2 = math.sqrt(2)


# ----------------------------------------------------------------------------
# JSON 读写小工具
# ----------------------------------------------------------------------------
def cpairs(arr):
    """复数数组 → [[re, im], ...]（交给 JS 的输入一律写成这种形式，MATLAB 端也好解码）。"""
    return [[float(np.real(z)), float(np.imag(z))] for z in np.atleast_1d(np.asarray(arr, dtype=complex))]


def to_f(v):
    if isinstance(v, str):
        return float(v)       # "NaN" / "Infinity" / "-Infinity"
    if isinstance(v, bool):
        raise TypeError('布尔值不是数')
    return float(v)


def to_c(v):
    if isinstance(v, (list, tuple)):
        return complex(to_f(v[0]), to_f(v[1]) if len(v) > 1 else 0.0)
    return complex(to_f(v), 0.0)


def to_carr(v):
    return np.array([to_c(e) for e in v], dtype=complex)


def to_farr(v):
    return np.array([to_f(e) for e in v], dtype=float)


def short(v, n=8):
    """失败详情里的简短显示。"""
    try:
        a = np.asarray(v)
        if a.ndim == 0:
            return repr(v)
        lst = list(a.ravel()[:n])
        s = ', '.join(('%.6g%+.6gj' % (z.real, z.imag)) if isinstance(z, complex) or np.iscomplexobj(z)
                      else ('%.6g' % z if isinstance(z, (float, np.floating)) else repr(z)) for z in lst)
        return '[' + s + (', …' if a.size > n else '') + ']'
    except Exception:  # noqa: BLE001
        return repr(v)[:200]


def getp(res, path):
    """按 'a.b.0.c' 取字段。"""
    cur = res
    if path == '':
        return cur
    for part in path.split('.'):
        if isinstance(cur, list):
            cur = cur[int(part)]
        else:
            cur = cur[part]
    return cur


# ----------------------------------------------------------------------------
# 检查项构造
# ----------------------------------------------------------------------------
def f_carr(exp, tol=1e-9):
    exp = np.asarray(exp, dtype=complex)

    def f(v):
        got = to_carr(v)
        if len(got) != len(exp):
            return False, '长度 %d ≠ 期望 %d；JS=%s 期望=%s' % (len(got), len(exp), short(got), short(exp))
        if len(exp) == 0:
            return True, '空数组'
        err = float(np.max(np.abs(got - exp)))
        lim = tol * max(1.0, float(np.max(np.abs(exp))))
        return err <= lim, 'max|Δ|=%.3g（容差 %.3g）；JS=%s 期望=%s' % (err, lim, short(got), short(exp))
    return f


def f_rarr(exp, tol=1e-9):
    exp = np.asarray(exp, dtype=float)

    def f(v):
        got = to_farr(v)
        if len(got) != len(exp):
            return False, '长度 %d ≠ 期望 %d；JS=%s 期望=%s' % (len(got), len(exp), short(got), short(exp))
        if len(exp) == 0:
            return True, '空数组'
        err = float(np.max(np.abs(got - exp)))
        lim = tol * max(1.0, float(np.max(np.abs(exp))))
        return err <= lim, 'max|Δ|=%.3g（容差 %.3g）；JS=%s 期望=%s' % (err, lim, short(got), short(exp))
    return f


def f_num(exp, tol=1e-9, rel=True):
    def f(v):
        got = to_f(v)
        if math.isinf(exp) or math.isinf(got):
            return got == exp, 'JS=%r 期望=%r' % (got, exp)
        lim = tol * max(1.0, abs(exp)) if rel else tol
        err = abs(got - exp)
        return err <= lim, 'JS=%.12g 期望=%.12g |Δ|=%.3g（容差 %.3g）' % (got, exp, err, lim)
    return f


def f_cnum(exp, tol=1e-9):
    def f(v):
        got = to_c(v)
        lim = tol * max(1.0, abs(exp))
        err = abs(got - exp)
        return err <= lim, 'JS=%s 期望=%s |Δ|=%.3g' % (got, exp, err)
    return f


def f_eq(exp):
    def f(v):
        return v == exp, 'JS=%r 期望=%r' % (v, exp)
    return f


def f_set(exp, tol=1e-9):
    """与顺序无关的复数组比较。"""
    exp = np.asarray(exp, dtype=complex)

    def f(v):
        got = to_carr(v)
        err = R.match_sets(got, exp)
        lim = tol * max(1.0, float(np.max(np.abs(exp))) if len(exp) else 1.0)
        return err <= lim, '配对误差 %.3g（容差 %.3g）；JS=%s 期望=%s' % (err, lim, short(got), short(exp))
    return f


def f_coef(exp, tol=1e-9):
    """多项式系数比较：两边都按首项归一化（a0=1 已在外部处理），短的一边补零到同长。"""
    exp = np.asarray(exp, dtype=float)

    def f(v):
        got = to_farr(v)
        n = max(len(got), len(exp))
        g = np.zeros(n)
        e = np.zeros(n)
        g[:len(got)] = got
        e[:len(exp)] = exp
        err = float(np.max(np.abs(g - e)))
        lim = tol * max(1.0, float(np.max(np.abs(e))))
        return err <= lim, 'max|Δ|=%.3g（容差 %.3g）；JS=%s 期望=%s' % (err, lim, short(got), short(exp))
    return f


class Suite:
    def __init__(self):
        self.cases = []
        self.checks = []
        self.counter = {}
        self.obs = []      # 接口口径观察：只记录 JS 实际输出，不计入通过/失败

    def observe(self, kind, params, desc, note, fields=None):
        n = self.counter.get('obs', 0) + 1
        self.counter['obs'] = n
        cid = 'obs_%03d' % n
        self.cases.append({'id': cid, 'kind': kind, 'params': params})
        self.obs.append(dict(cid=cid, kind=kind, params=params, desc=desc, note=note, fields=fields))

    def add(self, group, kind, params, desc=''):
        n = self.counter.get(kind, 0) + 1
        self.counter[kind] = n
        cid = '%s_%03d' % (kind, n)
        self.cases.append({'id': cid, 'kind': kind, 'params': params})
        return Case(self, group, cid, kind, params, desc)


class Case:
    def __init__(self, suite, group, cid, kind, params, desc):
        self.s, self.group, self.cid, self.kind, self.params, self.desc = suite, group, cid, kind, params, desc

    def check(self, name, fn, path=None, expect_error=False):
        self.s.checks.append(dict(group=self.group, cid=self.cid, kind=self.kind, desc=self.desc,
                                  name=name, fn=fn, path=path, expect_error=expect_error,
                                  params=self.params))
        return self

    # 便捷封装
    def carr(self, path, exp, tol=1e-9, name=None):
        return self.check(name or path, f_carr(exp, tol), path)

    def rarr(self, path, exp, tol=1e-9, name=None):
        return self.check(name or path, f_rarr(exp, tol), path)

    def num(self, path, exp, tol=1e-9, rel=True, name=None):
        return self.check(name or path, f_num(exp, tol, rel), path)

    def eq(self, path, exp, name=None):
        return self.check(name or path, f_eq(exp), path)

    def cset(self, path, exp, tol=1e-9, name=None):
        return self.check(name or path, f_set(exp, tol), path)

    def coef(self, path, exp, tol=1e-9, name=None):
        return self.check(name or path, f_coef(exp, tol), path)

    def err(self, name='应报错'):
        def f(res):
            ok = isinstance(res, dict) and 'error' in res
            return ok, ('JS 报错：%s' % res.get('error')) if ok else ('JS 未报错，返回 %s' % short(json.dumps(res, ensure_ascii=False)[:200]))
        return self.check(name, f, None, expect_error=True)


RNG = np.random.default_rng(20261216)


def rc(n):
    """随机复数（4 位小数，便于人工查看）。"""
    return np.round(RNG.uniform(-2, 2, n), 4) + 1j * np.round(RNG.uniform(-2, 2, n), 4)


def rr(n, lo=-3, hi=3):
    return np.round(RNG.uniform(lo, hi, n), 4)


def ri(n, lo=-4, hi=5):
    return [int(v) for v in RNG.integers(lo, hi, n)]


# ============================================================================
# 各组用例
# ============================================================================
def g_dft(S):
    G = 'DFT/IDFT'
    # 知识库已核验：4 点 DFT
    c = S.add(G, 'dft', {'x': cpairs([1, 2, 3, 4]), 'N': 4}, '知识库：x={1,2,3,4}')
    c.carr('X', [10, -2 + 2j, -2, -2 - 2j], 1e-12, 'X 与知识库数值一致')
    c.check('X(2)=Σ(-1)^n x(n)=-2（模拟卷B一1）', lambda v: (abs(to_c(v[2]) + 2) < 1e-12, 'JS X(2)=%s' % to_c(v[2])), 'X')
    # 实数直接写（接口允许）
    c = S.add(G, 'dft', {'x': [1, 2, 3, 4], 'N': 4}, '输入写成实数')
    c.carr('X', [10, -2 + 2j, -2, -2 - 2j], 1e-12)
    # 余弦整周期截取（知识库核心公式表第 3 节）
    n = np.arange(8)
    for k0, exp in [(0, {0: 8}), (4, {4: 8}), (5, {3: 4, 5: 4})]:
        x = np.cos(2 * PI * k0 * n / 8)
        e = np.zeros(8, dtype=complex)
        for kk, vv in exp.items():
            e[kk] = vv
        c = S.add(G, 'dft', {'x': cpairs(x), 'N': 8}, '余弦 k0=%d' % k0)
        c.carr('X', e, 1e-9, '谱线只在 %s' % list(exp.keys()))
    # 模拟卷 A 一1：3cos(2π3n/8)+cos(πn) ⇒ X(3)=X(5)=12，X(4)=8
    x = 3 * np.cos(2 * PI * 3 * n / 8) + np.cos(PI * n)
    e = np.zeros(8, dtype=complex)
    e[3] = e[5] = 12
    e[4] = 8
    S.add(G, 'dft', {'x': cpairs(x), 'N': 8}, '模拟卷A一1').carr('X', e, 1e-9)
    # 随机实/复、零序列、补零、折叠、N=1、非 2 的幂
    for (L, N, cplx, desc) in [(8, 8, False, '实序列 N=8'), (6, 6, True, '复序列 N=6'), (5, 7, True, '复序列 N=7'),
                               (3, 8, True, '长度<N 补零'), (10, 4, True, '长度>N 折叠'), (9, 3, False, '长度>N 折叠(实)'),
                               (1, 1, True, 'N=1'), (4, 1, True, 'N=1 多样本'), (16, 16, True, 'N=16')]:
        x = rc(L) if cplx else rr(L)
        c = S.add(G, 'dft', {'x': cpairs(x), 'N': N}, desc)
        X = R.dft(x, N)
        c.carr('X', X)
        if L > N:   # 折叠等价性：独立地先折叠再做 N 点 DFT
            xf = np.zeros(N, dtype=complex)
            for i, v in enumerate(x):
                xf[i % N] += v
            c.carr('X', R.dft(xf, N), 1e-9, 'X = 按 N 折叠后的 DFT')
        if not cplx and L == N:
            c.check('实序列共轭对称 X(N-k)=X*(k)',
                    lambda v, N=N: (max(abs(to_c(v[(N - k) % N]) - np.conj(to_c(v[k]))) for k in range(N)) < 1e-9, '共轭对称检查'), 'X')
    S.add(G, 'dft', {'x': cpairs([0, 0, 0]), 'N': 4}, '零序列').carr('X', np.zeros(4))
    # 帕塞瓦尔（独立性质检查）
    x = rc(8)
    c = S.add(G, 'dft', {'x': cpairs(x), 'N': 8}, '帕塞瓦尔')
    c.check('Σ|x|²=(1/N)Σ|X|²', lambda v, x=x: (abs(np.sum(np.abs(x) ** 2) - np.sum(np.abs(to_carr(v)) ** 2) / 8) < 1e-9, 'Parseval'), 'X')
    # IDFT
    c = S.add(G, 'idft', {'X': cpairs([10, -2 + 2j, -2, -2 - 2j]), 'N': 4}, '知识库逆变换')
    c.carr('x', [1, 2, 3, 4], 1e-12)
    for L, N in [(8, 8), (5, 5), (3, 6), (1, 1)]:
        X = rc(L)
        S.add(G, 'idft', {'X': cpairs(X), 'N': N}, 'IDFT L=%d N=%d' % (L, N)).carr('x', R.idft(X, N))
    # 往返：IDFT(DFT(x))=x
    x = rc(7)
    S.add(G, 'idft', {'X': cpairs(R.dft(x, 7)), 'N': 7}, '往返').carr('x', x, 1e-9, 'IDFT(DFT(x))=x')
    # 逐项展开
    c = S.add(G, 'dft_terms', {'x': cpairs([1, 2, 3, 4]), 'N': 4, 'k': 1}, '逐项 k=1')
    c.eq('exps', [0, 1, 2, 3]).carr('prods', [1, -2j, -3, 4j], 1e-12).check('sum', f_cnum(-2 + 2j, 1e-12), 'sum')
    for L, N, k in [(8, 8, 3), (5, 8, 6), (6, 6, 5)]:
        x = rc(L)
        ex, pr, sm = R.dft_terms(x, N, k)
        c = S.add(G, 'dft_terms', {'x': cpairs(x), 'N': N, 'k': k}, '逐项 N=%d k=%d' % (N, k))
        c.eq('exps', ex).carr('prods', pr).check('sum', f_cnum(sm), 'sum')
    # DFT 矩阵
    for N in [1, 3, 4, 8]:
        ex, Wm = R.dft_matrix(N)
        c = S.add(G, 'dft_matrix', {'N': N}, 'DFT 矩阵 N=%d' % N)
        c.eq('exps', ex)
        for k in range(N):
            c.carr('W.%d' % k, Wm[k], 1e-12)
    c = S.add(G, 'dft_matrix', {'N': 8}, 'W_8^{11}=W_8^3（模拟卷A一2）')
    c.check('W[1][3]... 即 W_8^3=-√2/2-j√2/2', lambda v: (abs(to_c(v[1][3]) - (-SQ2 / 2 - 1j * SQ2 / 2)) < 1e-12, 'JS=%s' % to_c(v[1][3])), 'W')
    # 谱线频率
    for k, N, fs in [(0, 8, 8000), (4, 8, 8000), (5, 8, 8000), (3, 7, 7000), (3, 8, 1000), (1, 512, 1000), (4, 7, 7)]:
        e = R.bin_freq(k, N, fs)
        c = S.add(G, 'bin_freq', {'k': k, 'N': N, 'fs': fs}, 'k=%d N=%d' % (k, N))
        c.num('f', e['f']).num('signed', e['signed']).num('omega', e['omega']).eq('isDC', e['isDC']).eq('isNyquist', e['isNyquist'])


def g_conv(S):
    G = '线性卷积'
    c = S.add(G, 'linconv', {'x': [1, 2, 0, -1], 'h': [1, -1, 2]}, '模拟卷A三1')
    c.rarr('y', [1, 1, 0, 3, 1, -2], 1e-12).eq('n0', 0)
    for x, h, nx0, nh0, desc in [([1, 2, 3], [1, -1], -2, -1, '负起点'), ([5], [1, 2, 3], 0, 0, '长度 1'),
                                 ([1, 2, 3], [4], 3, -7, '长度 1 的 h，负起点'), ([0, 0], [1, 2], 0, 0, '全零'),
                                 ([0, 1, 0], [1, 2], -1, 2, '首尾为零不裁剪'), (list(rr(7)), list(rr(4)), 3, -5, '随机'),
                                 (list(rr(1)), list(rr(1)), -4, -4, '1×1')]:
        y, n0 = R.linconv(x, h, nx0, nh0)
        c = S.add(G, 'linconv', {'x': x, 'h': h, 'nx0': nx0, 'nh0': nh0}, desc)
        c.rarr('y', y).eq('n0', n0)
        c.check('长度 L1+L2-1', lambda v, L=len(x) + len(h) - 1: (len(v) == L, 'JS 长度 %d，期望 %d' % (len(v), L)), 'y')
        n0s, sums, rg = R.linconv_steps(x, h, nx0, nh0)
        c2 = S.add(G, 'linconv_steps', {'x': x, 'h': h, 'nx0': nx0, 'nh0': nh0}, desc)
        c2.eq('n0', n0s).rarr('sums', sums).eq('mranges', rg)
    # 卷积和 = 各自和之积
    x, h = list(rr(6)), list(rr(5))
    c = S.add(G, 'linconv', {'x': x, 'h': h, 'nx0': -2, 'nh0': 1}, 'Σy=Σx·Σh')
    c.check('Σy=Σx·Σh', lambda v, s=sum(x) * sum(h): (abs(sum(to_farr(v)) - s) < 1e-9, 'Σ 检查'), 'y')

    G = '循环卷积'
    c = S.add(G, 'circconv', {'x': cpairs([1, 2, 0, 1]), 'h': cpairs([2, 1, 1, 0]), 'N': 4}, '模拟卷B三')
    for m in ('def', 'fold', 'dft'):
        c.carr(m, [3, 6, 3, 4], 1e-12, '%s = {3,6,3,4}' % m)
    c.carr('ylin', [2, 5, 3, 4, 1, 1, 0], 1e-12)
    c = S.add(G, 'circconv', {'x': cpairs([1, 2, 0, -1]), 'h': cpairs([1, -1, 2]), 'N': 4}, '模拟卷A三2')
    for m in ('def', 'fold', 'dft'):
        c.carr(m, [2, -1, 0, 3], 1e-12, '%s = {2,-1,0,3}' % m)
    c.eq('aliasPositions', [0, 1])
    c = S.add(G, 'circconv', {'x': cpairs([1, 2, 0, -1]), 'h': cpairs([1, -1, 2]), 'N': 6}, '模拟卷A三3：N=6 等于线性卷积')
    for m in ('def', 'fold', 'dft'):
        c.carr(m, [1, 1, 0, 3, 1, -2], 1e-12)
    c.eq('aliasPositions', [])
    for L1, L2, N in [(5, 4, 8), (5, 4, 9), (5, 4, 6), (5, 4, 5), (3, 3, 3), (4, 2, 4), (1, 1, 1), (4, 4, 4)]:
        x, h = rc(L1), rc(L2)
        c = S.add(G, 'circconv', {'x': cpairs(x), 'h': cpairs(h), 'N': N}, 'L1=%d L2=%d N=%d' % (L1, L2, N))
        yd = R.circconv_def(x, h, N)
        yf, ylin = R.circconv_fold(x, h, N)
        c.carr('def', yd).carr('fold', yf).carr('dft', R.circconv_dft(x, h, N)).carr('ylin', ylin)
        c.eq('aliasPositions', R.alias_positions(L1, L2, N))
        if N >= L1 + L2 - 1:
            yl = np.zeros(N, dtype=complex)
            yl[:len(ylin)] = ylin
            c.carr('def', yl, 1e-9, 'N≥L1+L2-1 时等于线性卷积（补零）')
        else:
            c.check('N<L1+L2-1 时与线性卷积不同（混叠）',
                    lambda v, yl=ylin, N=N: (float(np.max(np.abs(to_carr(v) - yl[:N]))) > 1e-6, '混叠检查'), 'def')


def g_fft(S):
    G = 'FFT 流图'
    v8 = [1, 2, 2, 2, 0, 1, 1, 1]
    c = S.add(G, 'fft_dit', {'x': cpairs(v8), 'N': 8}, '知识库 8 点 DIT')
    c.carr('stages.1', [1, 1, 3, 1, 3, 1, 3, 1], 1e-12, '第1级 {1,1,3,1,3,1,3,1}')
    c.carr('stages.2', [4, 1 - 1j, -2, 1 + 1j, 6, 1 - 1j, 0, 1 + 1j], 1e-12, '第2级')
    r = 1 + SQ2
    q = SQ2 - 1
    V = [10, 1 - r * 1j, -2, 1 - q * 1j, -2, 1 + q * 1j, -2, 1 + r * 1j]
    c.carr('X', V, 1e-12, 'V 与知识库一致（2.4142/0.4142 取精确值 1±√2）')
    c = S.add(G, 'fft_dif', {'x': cpairs(v8), 'N': 8}, '知识库 8 点 DIF')
    c.carr('stages.1', [1, 3, 3, 3, 1, SQ2 / 2 - SQ2 / 2 * 1j, -1j, -SQ2 / 2 - SQ2 / 2 * 1j], 1e-12, '第1级')
    c.carr('stages.2', [4, 6, -2, 0, 1 - 1j, -SQ2 * 1j, 1 + 1j, -SQ2 * 1j], 1e-12, '第2级')
    c.carr('Xbr', [10, -2, -2, -2, 1 - r * 1j, 1 + q * 1j, 1 - q * 1j, 1 + r * 1j], 1e-12, '末级倒位序')
    c.carr('X', V, 1e-12, '自然序')
    # 模拟卷 A 五：4 点 DIT
    c = S.add(G, 'fft_dit', {'x': cpairs([3, 1, -1, 2]), 'N': 4}, '模拟卷A五')
    c.carr('stages.0', [3, -1, 1, 2], 1e-12, '倒位序输入').carr('stages.1', [2, 4, 3, -1], 1e-12).carr('X', [5, 4 + 1j, -1, 4 - 1j], 1e-12)
    # 模拟卷 B 五：8 点 DIF
    c = S.add(G, 'fft_dif', {'x': cpairs([1, 2, 0, 1, 1, 0, 2, 1]), 'N': 8}, '模拟卷B五')
    c.carr('stages.1', [2, 2, 2, 2, 0, SQ2 - SQ2 * 1j, 2j, 0], 1e-12)
    c.carr('stages.2', [4, 4, 0, 0, 2j, SQ2 - SQ2 * 1j, -2j, -SQ2 - SQ2 * 1j], 1e-12)
    Xb = [8, SQ2 + (2 - SQ2) * 1j, 0, -SQ2 - (2 + SQ2) * 1j, 0, -SQ2 + (2 + SQ2) * 1j, 0, SQ2 - (2 - SQ2) * 1j]
    c.carr('X', Xb, 1e-12)
    c.carr('Xbr', [Xb[i] for i in [0, 4, 2, 6, 1, 5, 3, 7]], 1e-12)

    for N in [2, 4, 8, 16, 32]:
        M = int(math.log2(N))
        for L in sorted({N, max(1, N // 2 + 1)}):
            x = rc(L)
            Xref = R.dft(x, N)
            # DIT
            order, st, X, bfs = R.fft_dit_trace(x, N)
            c = S.add(G, 'fft_dit', {'x': cpairs(x), 'N': N}, 'DIT N=%d L=%d 随机复数' % (N, L))
            c.eq('order', order)
            for m in range(M + 1):
                c.carr('stages.%d' % m, st[m])
            c.carr('X', X).carr('X', Xref, 1e-9, 'X 与直接 DFT 一致')
            for m in range(1, M + 1):
                c.check('第%d级蝶形(top,bot,p)集合' % m, _bf_check([b for b in bfs if b[0] == m], m, N), 'butterflies')
            # DIF
            order, st, X, Xbr, bfs = R.fft_dif_trace(x, N)
            c = S.add(G, 'fft_dif', {'x': cpairs(x), 'N': N}, 'DIF N=%d L=%d 随机复数' % (N, L))
            c.eq('order', order)
            for m in range(M + 1):
                c.carr('stages.%d' % m, st[m])
            c.carr('Xbr', Xbr).carr('X', Xref, 1e-9, 'X 与直接 DFT 一致')
            for m in range(1, M + 1):
                c.check('第%d级蝶形(top,bot,p)集合' % m, _bf_check([b for b in bfs if b[0] == m], m, N), 'butterflies')
    for N in [2, 4, 8, 16, 32]:
        S.add(G, 'bitrev', {'N': N}, '倒位序 N=%d' % N).eq('order', R.bitrev_order(N))
    S.add(G, 'bitrev', {'N': 16}, '知识库 16 点倒位序').eq('order', [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15])

    G = 'IFFT/运算量'
    c = S.add(G, 'ifft', {'X': cpairs([10, -2 + 2j, -2, -2 - 2j]), 'N': 4}, '知识库 IFFT')
    for m in ('conj', 'flow_dit', 'flow_dif'):
        c.carr(m, [1, 2, 3, 4], 1e-12)
    for N in [2, 8, 16, 32]:
        X = rc(N)
        c = S.add(G, 'ifft', {'X': cpairs(X), 'N': N}, 'IFFT N=%d' % N)
        xr = R.idft(X, N)
        for m in ('conj', 'flow_dit', 'flow_dif'):
            c.carr(m, xr)
        c.carr('conj', R.ifft_conj(X, N), 1e-9, '共轭法（自写 DIT）')
        # 改流图：自写 DIT/DIF 用 W^{-p}，最后乘 1/N
        c.carr('flow_dit', R.fft_dit_trace(X, N, inverse=True)[2] / N, 1e-9, 'DIT 改流图')
        c.carr('flow_dif', R.fft_dif_trace(X, N, inverse=True)[2] / N, 1e-9, 'DIF 改流图')
    for N in [2, 4, 8, 16, 32, 64, 1024]:
        e = R.opcounts(N)
        c = S.add(G, 'opcounts', {'N': N}, '运算量 N=%d' % N)
        for kf in ('N', 'M', 'butterfliesPerStage', 'totalButterflies', 'dftMul', 'dftAdd', 'fftMul', 'fftAdd'):
            c.eq(kf, e[kf])
    c = S.add(G, 'opcounts', {'N': 32}, '模拟卷B一5：5 级、80 次乘')
    c.eq('M', 5).eq('fftMul', 80)
    c = S.add(G, 'opcounts', {'N': 16}, '模拟卷A一4：4 级、32 次乘')
    c.eq('M', 4).eq('fftMul', 32)


def _bf_check(exp_list, m, N):
    exp = sorted((b[1], b[2], b[3]) for b in exp_list)

    def f(v):
        got = sorted((b['top'], b['bot'], b['p']) for b in v if b.get('stage') == m)
        ok = got == exp and len(got) == N // 2
        return ok, '第%d级：JS %d 个，期望 %d 个；%s' % (m, len(got), len(exp), '' if ok else ('JS=%s 期望=%s' % (got[:6], exp[:6])))
    return f


def g_seg(S):
    G = '分段卷积 OLA/OLS'
    # 模拟卷 A 四：重叠相加
    x = [1, 0, 2, -1, 1, 3, 0, 1, 2]
    h = [1, 2, -1]
    c = S.add(G, 'ola', {'x': x, 'h': h, 'L': 3, 'N': 5}, '模拟卷A四')
    c.rarr('y', [1, 2, 1, 3, -3, 6, 5, -2, 4, 3, -2], 1e-12).eq('valid', True).eq('numBlocks', 3)
    for i, (st, cc) in enumerate([(0, [1, 2, 1, 4, -2]), (3, [-1, -1, 6, 5, -3]), (6, [0, 1, 4, 3, -2])]):
        c.eq('blocks.%d.start' % i, st).rarr('blocks.%d.circ' % i, cc, 1e-12)
    for x, h, L, N, desc in [(list(rr(10)), list(rr(3)), 4, 6, '有效 N=L+M-1'), (list(rr(8)), list(rr(3)), 3, 8, 'N>L+M-1，末段不足'),
                             (ri(7), ri(3), 3, 4, '无效 N<L+M-1（混叠）'), (ri(9), ri(4), 4, 5, '无效 N<L+M-1'),
                             (list(rr(5)), list(rr(2)), 5, 6, '单段'), (list(rr(6)), list(rr(1)), 2, 2, 'M=1')]:
        e = R.ola(x, h, L, N)
        c = S.add(G, 'ola', {'x': x, 'h': h, 'L': L, 'N': N}, desc)
        c.rarr('y', e['y']).eq('valid', e['valid']).eq('numBlocks', e['numBlocks'])
        for i, b in enumerate(e['blocks']):
            c.eq('blocks.%d.start' % i, b['start']).rarr('blocks.%d.circ' % i, b['circ'])
        ylin, _ = R.linconv(x, h)
        if e['valid']:
            c.rarr('y', ylin, 1e-9, '有效时等于线性卷积')
        else:
            c.check('无效时结果与线性卷积不同（按 OLA 定义计算）',
                    lambda v, yl=ylin: (float(np.max(np.abs(to_farr(v) - yl))) > 1e-6, '确有混叠'), 'y')
    # 模拟卷 B 四：重叠保留
    x = [1, 2, 3, -1, 0, 1, 2]
    h = [2, -1, 1]
    c = S.add(G, 'ols', {'x': x, 'h': h, 'N': 5}, '模拟卷B四')
    c.rarr('y', [2, 3, 5, -3, 4, 1, 3, -1, 2], 1e-12).eq('numBlocks', 3).eq('S', 3)
    tbl = [([0, 0, 1, 2, 3], [-1, 3, 2, 3, 5]), ([2, 3, -1, 0, 1], [3, 5, -3, 4, 1]), ([0, 1, 2, 0, 0], [0, 2, 3, -1, 2])]
    for i, (inp, cc) in enumerate(tbl):
        c.eq('blocks.%d.inStart' % i, 3 * i).rarr('blocks.%d.input' % i, inp, 1e-12).rarr('blocks.%d.circ' % i, cc, 1e-12)
        c.rarr('blocks.%d.kept' % i, cc[2:], 1e-12)
    for x, h, N, desc in [(list(rr(11)), list(rr(4)), 8, '末段补零'), (list(rr(6)), list(rr(3)), 3, 'N=M（S=1）'),
                          (list(rr(9)), list(rr(2)), 4, 'M=2'), (list(rr(4)), list(rr(4)), 16, 'N 远大于 M'),
                          (list(rr(7)), list(rr(1)), 3, 'M=1')]:
        e = R.ols(x, h, N)
        c = S.add(G, 'ols', {'x': x, 'h': h, 'N': N}, desc)
        c.rarr('y', e['y']).eq('numBlocks', e['numBlocks']).eq('S', e['S'])
        for i, b in enumerate(e['blocks']):
            c.eq('blocks.%d.inStart' % i, b['inStart']).rarr('blocks.%d.input' % i, b['input'])
            c.rarr('blocks.%d.circ' % i, b['circ']).rarr('blocks.%d.kept' % i, b['kept'])
        c.rarr('y', R.linconv(x, h)[0], 1e-9, '输出等于线性卷积')


def g_win(S):
    G = '窗函数/凯塞'
    for wt in ['rect', 'hann', 'hamming', 'blackman']:
        for N in [1, 2, 3, 4, 5, 8, 16, 31, 32]:
            S.add(G, 'window', {'type': wt, 'N': N}, '%s N=%d' % (wt, N)).rarr('w', R.window(wt, N), 1e-12)
    for beta in [0, 2.5, 5, 7.865, 10]:
        for N in [1, 2, 5, 8, 21]:
            S.add(G, 'window', {'type': 'kaiser', 'N': N, 'beta': beta}, 'kaiser β=%g N=%d' % (beta, N)).rarr('w', R.window('kaiser', N, beta), 1e-11)
    # 闭式值：汉宁 N=3 = {0,1,0}；汉明 N=2 = {0.08,0.08}；β=0 的凯塞 = 矩形
    S.add(G, 'window', {'type': 'hann', 'N': 3}, '闭式').rarr('w', [0, 1, 0], 1e-15)
    S.add(G, 'window', {'type': 'hamming', 'N': 2}, '闭式').rarr('w', [0.08, 0.08], 1e-15)
    S.add(G, 'window', {'type': 'kaiser', 'N': 6, 'beta': 0}, 'β=0 即矩形').rarr('w', np.ones(6), 1e-15)
    # 模拟卷 B 八4：汉宁 N=31，w(14)=0.989074、w(12)=0.904508
    c = S.add(G, 'window', {'type': 'hann', 'N': 31}, '模拟卷B八4 窗值')
    c.check('w(14)=0.5+0.5cos(π/15)', lambda v: (abs(to_f(v[14]) - (0.5 + 0.5 * math.cos(PI / 15))) < 1e-12, 'w(14)=%r' % v[14]), 'w')
    c.check('w(12)=0.5+0.5cos(0.2π)', lambda v: (abs(to_f(v[12]) - (0.5 + 0.5 * math.cos(0.2 * PI))) < 1e-12, 'w(12)=%r' % v[12]), 'w')
    for As, dw in [(10, 0.1 * PI), (21, 0.2 * PI), (30, 0.2 * PI), (50, 0.2 * PI), (50.5, 0.2 * PI), (60, 0.2), (80, 0.05 * PI), (100, 0.3)]:
        c = S.add(G, 'kaiser', {'As': As, 'dw': dw}, 'As=%g' % As)
        c.num('beta', R.kaiser_beta(As), 1e-12).num('length', R.kaiser_length(As, dw), 1e-12)
    S.add(G, 'kaiser', {'As': 60, 'dw': 0.2}, '闭式 β=0.1102×51.3').num('beta', 5.65326, 1e-12)


def g_fir(S):
    G = 'FIR 设计'
    cases = []
    for ft, wc in [('lowpass', 0.4 * PI), ('highpass', 0.5 * PI), ('bandpass', [0.3 * PI, 0.6 * PI]), ('bandstop', [0.35 * PI, 0.65 * PI])]:
        for win, beta in [('rect', None), ('hann', None), ('hamming', None), ('blackman', None), ('kaiser', 6.0)]:
            for N in [11, 12, 33, 1, 2]:
                if N in (1, 2) and win != 'rect':
                    continue
                cases.append((ft, win, N, wc, beta))
    cases += [('lowpass', 'hamming', 33, 0.4 * PI, None), ('highpass', 'hann', 31, 0.5 * PI, None), ('lowpass', 'kaiser', 40, 0.3 * PI, 7.865)]
    for ft, win, N, wc, beta in cases:
        p = {'ftype': ft, 'win': win, 'N': N, 'wc': wc}
        if beta is not None:
            p['beta'] = beta
        h, hd, lt = R.fir_design(ft, win, N, wc, beta)
        c = S.add(G, 'fir_design', p, '%s %s N=%d' % (ft, win, N))
        c.rarr('h', h, 1e-11).rarr('hd', hd, 1e-11)
        exp_t = 'I' if N % 2 else 'II'
        c.eq('lpType', exp_t, 'lpType（偶对称 N 奇 I / N 偶 II）')
        c.check('h 偶对称 h(n)=h(N-1-n)', lambda v: (float(np.max(np.abs(to_farr(v) - to_farr(v)[::-1]))) < 1e-12, '对称性'), 'h')
    # 知识库数值
    c = S.add(G, 'fir_design', {'ftype': 'lowpass', 'win': 'hamming', 'N': 33, 'wc': 0.4 * PI}, '模拟卷A八4')
    c.check('h(16)=0.4000', lambda v: (abs(to_f(v[16]) - 0.4) < 1e-12, 'h(16)=%r' % v[16]), 'h')
    c.check('h(15)≈0.300055', lambda v: (abs(to_f(v[15]) - 0.300055) < 1e-6, 'h(15)=%r' % v[15]), 'h')
    c.check('h(14)≈0.090273', lambda v: (abs(to_f(v[14]) - 0.090273) < 1e-6, 'h(14)=%r' % v[14]), 'h')
    c = S.add(G, 'fir_design', {'ftype': 'highpass', 'win': 'hann', 'N': 31, 'wc': 0.5 * PI}, '模拟卷B八4')
    c.check('h(15)=0.5', lambda v: (abs(to_f(v[15]) - 0.5) < 1e-12, 'h(15)=%r' % v[15]), 'h')
    c.check('h(14)≈-0.314832', lambda v: (abs(to_f(v[14]) + 0.314832) < 1e-6, 'h(14)=%r' % v[14]), 'h')
    c.check('h(13)=0', lambda v: (abs(to_f(v[13])) < 1e-12, 'h(13)=%r' % v[13]), 'h')
    c.check('h(12)≈0.095971', lambda v: (abs(to_f(v[12]) - 0.095971) < 1e-6, 'h(12)=%r' % v[12]), 'h')
    c = S.add(G, 'fir_design', {'ftype': 'highpass', 'win': 'hann', 'N': 33, 'wc': 0.5 * PI}, '模拟卷B八 工程核验 N=33')
    c.check('h(15)≈-0.3153', lambda v: (abs(to_f(v[15]) + 0.3153) < 5e-5, 'h(15)=%r' % v[15]), 'h')
    c = S.add(G, 'fir_design', {'ftype': 'lowpass', 'win': 'rect', 'N': 11, 'wc': 0.4 * PI}, '模拟卷B一7：h_d(5)=0.4')
    c.check('h_d(α)=ωc/π=0.4', lambda v: (abs(to_f(v[5]) - 0.4) < 1e-12, 'hd(5)=%r' % v[5]), 'hd')
    # 类型 II 高通在 π 处为零（偶数长度，知识库口径）
    c = S.add(G, 'fir_design', {'ftype': 'highpass', 'win': 'hann', 'N': 32, 'wc': 0.5 * PI}, 'II 型高通 H(π)=0')
    c.check('H(e^{jπ})=Σ(-1)^n h(n)=0', lambda v: (abs(sum(((-1) ** i) * to_f(t) for i, t in enumerate(v))) < 1e-12, 'H(π)'), 'h')
    c.eq('lpType', 'II')

    G = 'FIR 指标实测'
    eA = {'wp': 0.3 * PI, 'ws': 0.5 * PI}
    eB = {'wp': 0.6 * PI, 'ws': 0.4 * PI}
    for N, kb in [(33, 44.935), (34, 49.064), (35, 51.161)]:
        h, _, _ = R.fir_design('lowpass', 'hamming', N, 0.4 * PI)
        m = R.fir_measure(h, 'lowpass', eA)
        c = S.add(G, 'fir_measure', {'ftype': 'lowpass', 'win': 'hamming', 'N': N, 'edges': eA}, '模拟卷A八 N=%d' % N)
        c.num('stopAtt', kb, 1e-3, False, 'stopAtt 与知识库 %.3f dB 一致' % kb)
        c.num('stopAtt', m['stopAtt'], 1e-3, False, 'stopAtt 与自写细化测量一致')
        c.num('passLoss', m['passLoss'], 1e-3, False).num('wc', 0.4 * PI, 1e-12)
    for N, kb in [(31, 39.069), (33, 43.930)]:
        h, _, _ = R.fir_design('highpass', 'hann', N, 0.5 * PI)
        m = R.fir_measure(h, 'highpass', eB)
        c = S.add(G, 'fir_measure', {'ftype': 'highpass', 'win': 'hann', 'N': N, 'edges': eB}, '模拟卷B八 N=%d' % N)
        c.num('stopAtt', kb, 1e-3, False, 'stopAtt 与知识库 %.3f dB 一致' % kb)
        c.num('stopAtt', m['stopAtt'], 1e-3, False, 'stopAtt 与自写细化测量一致')
        c.num('passLoss', m['passLoss'], 1e-3, False).num('wc', 0.5 * PI, 1e-12)
    more = [('lowpass', 'rect', 21, {'wp': 0.2 * PI, 'ws': 0.35 * PI}, None),
            ('lowpass', 'blackman', 61, {'wp': 0.25 * PI, 'ws': 0.45 * PI}, None),
            ('lowpass', 'kaiser', 45, {'wp': 0.3 * PI, 'ws': 0.45 * PI}, 5.65326),
            ('highpass', 'hamming', 41, {'wp': 0.55 * PI, 'ws': 0.4 * PI}, None),
            ('highpass', 'hann', 32, {'wp': 0.6 * PI, 'ws': 0.4 * PI}, None),
            ('bandpass', 'hamming', 51, {'wp1': 0.4 * PI, 'wp2': 0.6 * PI, 'ws1': 0.25 * PI, 'ws2': 0.75 * PI}, None),
            ('bandpass', 'hann', 42, {'wp1': 0.4 * PI, 'wp2': 0.6 * PI, 'ws1': 0.25 * PI, 'ws2': 0.8 * PI}, None),
            ('bandstop', 'blackman', 71, {'wp1': 0.2 * PI, 'wp2': 0.8 * PI, 'ws1': 0.35 * PI, 'ws2': 0.65 * PI}, None),
            ('bandstop', 'kaiser', 55, {'wp1': 0.2 * PI, 'wp2': 0.8 * PI, 'ws1': 0.35 * PI, 'ws2': 0.65 * PI}, 4.0)]
    for ft, win, N, e, beta in more:
        p = {'ftype': ft, 'win': win, 'N': N, 'edges': e}
        if beta is not None:
            p['beta'] = beta
        wc = R.fir_cutoff(ft, e)
        h, _, _ = R.fir_design(ft, win, N, wc, beta)
        m = R.fir_measure(h, ft, e)
        c = S.add(G, 'fir_measure', p, '%s %s N=%d' % (ft, win, N))
        c.num('stopAtt', m['stopAtt'], 1e-3, False)
        if m['passLoss'] < 100:
            c.num('passLoss', m['passLoss'], 1e-3, False)
        else:   # II 型高通 H(π)=0，通带最大衰减理论上为 +∞
            c.check('passLoss 极大（H(π)=0）', lambda v: (to_f(v) > 100, 'JS passLoss=%r' % v), 'passLoss')
        if isinstance(wc, list):
            c.rarr('wc', wc, 1e-12)
        else:
            c.num('wc', wc, 1e-12)

    G = 'FIR 最短长度'
    mins = [('lowpass', None, eA, 50, ('hamming', 33, 35, 51.161), '模拟卷A八'),
            ('highpass', None, eB, 40, ('hann', 31, 33, 43.930), '模拟卷B八'),
            ('lowpass', None, eA, 20, None, '矩形窗 As=20'),
            ('bandpass', None, {'wp1': 0.4 * PI, 'wp2': 0.6 * PI, 'ws1': 0.25 * PI, 'ws2': 0.8 * PI}, 40, None, '带通 As=40'),
            ('bandstop', None, {'wp1': 0.2 * PI, 'wp2': 0.8 * PI, 'ws1': 0.35 * PI, 'ws2': 0.65 * PI}, 50, None, '带阻 As=50'),
            ('lowpass', 'blackman', {'wp': 0.3 * PI, 'ws': 0.5 * PI}, 60, None, '指定布莱克曼 As=60'),
            ('highpass', 'hamming', {'wp': 0.5 * PI, 'ws': 0.3 * PI}, 45, None, '指定汉明高通 As=45'),
            ('lowpass', None, {'wp': 0.3 * PI, 'ws': 0.55 * PI}, 50, None, '低通 Δω=0.25π'),
            ('lowpass', None, {'wp': 0.3 * PI, 'ws': 0.6 * PI}, 50, None, '低通 表估 22 为偶数（低通不强制奇数）'),
            ('bandpass', None, {'wp1': 0.4 * PI, 'wp2': 0.6 * PI, 'ws1': 0.1 * PI, 'ws2': 0.9 * PI}, 50, None, '带通 表估 22'),
            ('bandstop', None, {'wp1': 0.1 * PI, 'wp2': 0.9 * PI, 'ws1': 0.4 * PI, 'ws2': 0.6 * PI}, 50, None, '带阻 表估 22→23（取奇数）'),
            ('highpass', 'hann', {'wp': 0.5 * PI, 'ws': 0.3 * PI}, 40, None, '高通 表估 31')]
    for ft, win, e, As, kb, desc in mins:
        p = {'ftype': ft, 'edges': e, 'As': As}
        if win:
            p['win'] = win
        tw, tN = R.fir_table(ft, e, As, win)
        Nmin, Am = R.fir_minlen(ft, tw, e, As)
        c = S.add(G, 'fir_minlen', p, desc)
        c.eq('tableWin', tw).eq('tableN', tN).eq('N', Nmin).num('As', Am, 1e-3, False)
        if kb:
            c.eq('tableWin', kb[0], 'tableWin=知识库 %s' % kb[0]).eq('tableN', kb[1], 'tableN=知识库 %d' % kb[1])
            c.eq('N', kb[2], 'N=知识库 %d' % kb[2]).num('As', kb[3], 1e-3, False, 'As=知识库 %.3f' % kb[3])
    # As 超过窗表（74 dB）：表选窗口径不明确（只核对“所报窗下的严格最短长度”）
    e = {'wp': 0.3 * PI, 'ws': 0.5 * PI}
    c = S.add(G, 'fir_minlen', {'ftype': 'lowpass', 'edges': e, 'As': 80}, 'As=80 超出窗表')

    def chk80(res, e=e):
        w = res.get('tableWin')
        if w not in ('rect', 'hann', 'hamming', 'blackman'):
            return False, 'tableWin=%r 无法独立复核' % w
        Nm, Am = R.fir_minlen('lowpass', w, e, 80)
        return (res.get('N') == Nm and abs(to_f(res.get('As')) - Am) < 1e-3,
                'JS 窗=%s N=%r As=%r；自写同窗最短 N=%r As=%.4f' % (w, res.get('N'), res.get('As'), Nm, Am))
    c.check('所报窗下 N 为严格最短、As 为实测值', chk80, '')


def g_butter(S):
    G = '巴特沃思/模拟滤波器'
    for Wp, Ws, Ap, As, desc in [(1, 2, 3, 20, '基本'), (2 * PI * 5, 2 * PI * 10, 3, 30, '课件例2：N=5（4.98）'),
                                 (0.2 * PI, 0.5 * PI, 1, 20, '模拟卷B七2：N=4'), (1, 2, 10 * math.log10(2), 10 * math.log10(65), 'Nexact 恰为整数 3'),
                                 (1500 * PI, 3200 * PI, 3, 7, '课件4.4例2：N=1'), (100, 130, 0.5, 60, '高阶')]:
        e = R.butter_order(Wp, Ws, Ap, As)
        c = S.add(G, 'butter_order', {'Wp': Wp, 'Ws': Ws, 'Ap': Ap, 'As': As}, desc)
        c.num('Nexact', e['Nexact'], 1e-10).eq('N', e['N']).num('WcPass', e['WcPass'], 1e-10).num('WcStop', e['WcStop'], 1e-10)
        c.num('ep', e['ep'], 1e-12).num('es', e['es'], 1e-12)
    c = S.add(G, 'butter_order', {'Wp': 0.2 * PI, 'Ws': 0.5 * PI, 'Ap': 1, 'As': 20}, '模拟卷B七2 数值')
    c.num('Nexact', 3.245, 6e-4, False, 'Nexact≈3.245').eq('N', 4).num('WcPass', 0.74393, 6e-6, False, 'Ωc 下界 0.74393').num('WcStop', 0.88443, 6e-6, False, 'Ωc 上界 0.88443')
    for N in range(1, 9):
        c = S.add(G, 'butter_poles', {'N': N}, 'N=%d' % N)
        c.carr('poles', R.butter_poles(N), 1e-12, '按 k=0..N-1 顺序')
        c.check('全部在左半平面且 |p|=1', lambda v: (all(to_c(t).real < 0 and abs(abs(to_c(t)) - 1) < 1e-12 for t in v), '左半平面单位圆'), 'poles')
    # 模拟原型 → 各类型
    ab = [('lowpass', dict(Wp=2, Ws=4), 1, 20, 'pass', None),
          ('lowpass', dict(Wp=2, Ws=4), 1, 20, 'stop', None),
          ('lowpass', dict(Wp=2, Ws=4), 1, 20, 'mid', None),
          ('lowpass', dict(Wp=2, Ws=4), 1, 20, 'custom', 2.3),
          ('lowpass', dict(Wp=0.5, Ws=1), 3, 18, 'custom', 0.5),
          ('highpass', dict(Wp=4, Ws=2), 1, 20, 'pass', None),
          ('highpass', dict(Wp=4, Ws=2), 1, 20, 'stop', None),
          ('highpass', dict(Wp=10, Ws=3), 2, 35, 'mid', None),
          ('bandpass', dict(Wp1=1510 * PI, Wp2=1570 * PI, Ws1=1394 * PI, Ws2=1704 * PI), 3, 40, 'pass', None),
          ('bandpass', dict(Wp1=1510 * PI, Wp2=1570 * PI, Ws1=1394 * PI, Ws2=1704 * PI), 3, 40, 'stop', None),
          ('bandpass', dict(Wp1=2, Wp2=3, Ws1=1, Ws2=5), 1, 20, 'pass', None),
          ('bandpass', dict(Wp1=2, Wp2=3, Ws1=1.5, Ws2=6), 1, 25, 'mid', None),
          ('bandstop', dict(Wp1=2 * PI * 3.1, Wp2=2 * PI * 5.5, Ws1=2 * PI * 3.8, Ws2=2 * PI * 4.8), 3, 20, 'pass', None),
          ('bandstop', dict(Wp1=2 * PI * 3.1, Wp2=2 * PI * 5.5, Ws1=2 * PI * 3.8, Ws2=2 * PI * 4.8), 3, 20, 'stop', None),
          ('bandstop', dict(Wp1=1, Wp2=8, Ws1=2, Ws2=3), 1, 20, 'pass', None),
          ('bandstop', dict(Wp1=1, Wp2=8, Ws1=2, Ws2=3), 1, 20, 'custom', 1.1)]
    for ft, ed, Ap, As, cut, cv in ab:
        p = dict(type=ft, Ap=Ap, As=As, cutoff=cut)
        p.update(ed)
        if cv is not None:
            p['cutoffValue'] = cv
        sp = R.analog_spec(ft, ed, Ap, As)
        lc = R.cutoff_lambda(sp, cut, cv)
        z, pl, k = R.analog_zpk(sp, lc)
        num = (k * R.poly_from_roots(z)).real
        den = R.poly_from_roots(pl).real
        c = S.add(G, 'analog_butter', p, '%s cutoff=%s' % (ft, cut))
        c.eq('N', sp['N']).num('lambdaS', sp['lambdaS'], 1e-10).num('lambdaC', lc, 1e-10)
        c.cset('p', pl, 1e-9).cset('z', z, 1e-9).num('k', k, 1e-9)
        c.check('num/den（den 首项归一）', _nd_check(num, den), '')
        if sp['lcPass'] - 1e-12 <= lc <= sp['lcStop'] + 1e-12:   # λc 在可取范围内才要求两端都达标
            c.check('原始边缘处满足指标（JS zpk 求 |H(jΩ)|）', _edge_check(ft, ed, Ap, As), '')
        if cut == 'pass':
            c.check('通带边缘衰减恰为 Ap', _exact_edge(sp, Ap, 'pass'), '')
        if cut == 'stop':
            c.check('（调整后）阻带边缘衰减恰为 As', _exact_edge(sp, As, 'stop'), '')
    # 知识库数值
    c = S.add(G, 'analog_butter', dict(type='lowpass', Wp=0.5, Ws=1, Ap=3, As=18, cutoff='custom', cutoffValue=0.5), '课件：1/(1+64Ω⁶)')
    c.eq('N', 3).num('k', 0.125, 1e-12, name='H(s)=0.125/((s+0.5)(s²+0.5s+0.25))')
    c.check('den=[1,1,0.5,0.125]', _nd_check([0.125], [1, 1, 0.5, 0.125], 1e-12), '')
    c = S.add(G, 'analog_butter', dict(type='bandpass', Wp1=1510 * PI, Wp2=1570 * PI, Ws1=1394 * PI, Ws2=1704 * PI, Ap=3, As=40, cutoff='pass'), '课件带通例')
    c.num('lambdaS', 5.1108, 6e-5, False, 'λs≈5.1108（Ωs2′=1700.6456π）').eq('N', 3)


def _nd_check(num, den, tol=1e-9):
    num = np.asarray(num, dtype=float)
    den = np.asarray(den, dtype=float)

    def f(res):
        gn = to_farr(res['num'])
        gd = to_farr(res['den'])
        gn, gd = gn / gd[0], gd / gd[0]
        en, ed = num / den[0], den / den[0]
        if len(gd) != len(ed):
            return False, 'den 长度 %d≠%d' % (len(gd), len(ed))
        fn = f_coef(en, tol)(list(gn))
        fd = f_coef(ed, tol)(list(gd))
        return fn[0] and fd[0], 'num: %s | den: %s' % (fn[1], fd[1])
    return f


def _att_from_js(res, Om):
    z = to_carr(res['z'])
    p = to_carr(res['p'])
    k = to_f(res['k'])
    H = R.analog_eval(z, p, k, np.atleast_1d(Om))
    return -20 * np.log10(np.abs(H))


def _edge_check(ft, ed, Ap, As):
    if ft in ('lowpass', 'highpass'):
        pe, se = [ed['Wp']], [ed['Ws']]
    else:
        pe, se = [ed['Wp1'], ed['Wp2']], [ed['Ws1'], ed['Ws2']]

    def f(res):
        ap = _att_from_js(res, pe)
        as_ = _att_from_js(res, se)
        ok = np.all(ap <= Ap + 1e-7) and np.all(as_ >= As - 1e-7)
        return bool(ok), '通带边缘衰减 %s（≤%g），阻带边缘衰减 %s（≥%g）' % (short(ap), Ap, short(as_), As)
    return f


def _exact_edge(sp, A, which):
    ft = sp['ftype']
    if ft in ('lowpass', 'highpass'):
        edges = [sp['Wp']] if which == 'pass' else [sp['Ws']]
    else:
        edges = [sp['Wp1'], sp['Wp2']] if which == 'pass' else [sp['Ws1'], sp['Ws2']]

    def f(res):
        a = _att_from_js(res, edges)
        return bool(np.all(np.abs(a - A) < 1e-7)), '边缘 %s 处衰减 %s，期望 %g' % (short(edges), short(a), A)
    return f


def g_iir(S):
    G = 'IIR 数字设计'
    wB = {'wp': 0.2 * PI, 'ws': 0.5 * PI}
    bs7 = {'wp1': 0.2 * PI, 'wp2': 0.5 * PI, 'ws1': 0.3 * PI, 'ws2': 0.4 * PI}
    designs = [
        ('impinv', 'lowpass', 1, 1, 20, wB, 'custom', 0.8, '模拟卷B七2 Ωc=0.8'),
        ('impinv', 'lowpass', 1, 1, 20, wB, 'pass', None, '模拟卷B七2 Ωc=下界'),
        ('impinv', 'lowpass', 1, 1, 20, wB, 'stop', None, '模拟卷B七2 Ωc=上界'),
        ('impinv', 'lowpass', 1, 1, 20, wB, 'mid', None, '模拟卷B七2 Ωc=中点'),
        ('bilinear', 'lowpass', 1 / 500, 3, 15, wB, 'custom', 1000 * math.tan(0.1 * PI), '解题手册例14.1（Ωc=Ωp）'),
        ('bilinear', 'bandstop', 1 / 20000, 3, 15, bs7, 'custom', 1.0, '课件4.6例1 带阻（λc=1）'),
        ('bilinear', 'bandstop', 1 / 20000, 3, 15, bs7, 'pass', None, '课件4.6例1 带阻（通带恰好）'),
        ('bilinear', 'highpass', 1, 1, 30, {'wp': 0.6 * PI, 'ws': 0.35 * PI}, 'pass', None, '高通'),
        ('bilinear', 'highpass', 2, 0.5, 40, {'wp': 0.7 * PI, 'ws': 0.5 * PI}, 'stop', None, '高通 T=2'),
        ('bilinear', 'bandpass', 1, 1, 25, {'wp1': 0.4 * PI, 'wp2': 0.6 * PI, 'ws1': 0.25 * PI, 'ws2': 0.8 * PI}, 'pass', None, '带通'),
        ('impinv', 'bandpass', 1, 2, 20, {'wp1': 0.3 * PI, 'wp2': 0.5 * PI, 'ws1': 0.15 * PI, 'ws2': 0.7 * PI}, 'pass', None, '带通 冲激响应不变'),
        ('bilinear', 'bandstop', 1, 1, 20, {'wp1': 0.2 * PI, 'wp2': 0.8 * PI, 'ws1': 0.4 * PI, 'ws2': 0.55 * PI}, 'mid', None, '带阻 mid'),
        ('impinv', 'lowpass', 0.5, 2, 30, {'wp': 0.25 * PI, 'ws': 0.6 * PI}, 'mid', None, '低通 T=0.5'),
        ('bilinear', 'lowpass', 1, 0.5, 40, {'wp': 0.3 * PI, 'ws': 0.45 * PI}, 'pass', None, '低通 高阶'),
        ('bilinear', 'lowpass', 2, 1, 20, wB, 'stop', None, '低通 T=2'),
    ]
    wgrid = np.linspace(0, PI, 64)
    for method, ft, T, Ap, As, wd, cut, cv, desc in designs:
        p = dict(method=method, ftype=ft, T=T, Ap=Ap, As=As, cutoff=cut)
        p.update(wd)
        if cv is not None:
            p['cutoffValue'] = cv
        d = R.iir_design(method, ft, T, Ap, As, wd, cut, cv)
        c = S.add(G, 'iir_design', p, desc)
        c.eq('N', d['N']).num('Nexact', d['Nexact'], 1e-10)
        c.check('b（a0=1 归一后逐项）', _ba_check(d['b'], d['a'], 'b'), '')
        c.check('a（a0=1 归一后逐项）', _ba_check(d['b'], d['a'], 'a'), '')
        c.check('JS 系数的频响 = 参考设计频响', _fr_check(d['b'], d['a'], wgrid), '')
        for kf in ('passLoss', 'stopAtt', 'passLossRel', 'stopAttRel'):
            c.num('meas.' + kf, d['meas'][kf], 1e-3, False)
        m = d['meas']
        okA = _ok_expect(Ap - m['passLoss'], m['stopAtt'] - As)
        okR = _ok_expect(Ap - m['passLossRel'], m['stopAttRel'] - As)
        if okA is not None:
            c.eq('okAbs', okA)
        if okR is not None:
            c.eq('okRel', okR)
        if okA is not None and okA == okR:
            c.eq('ok', okA, 'ok（okAbs=okRel 时）')
        c.rarr('lcRange', d['lcRange'], 1e-10)
        if ft == 'lowpass':
            c.rarr('WcRange', d['WcRange'], 1e-10)
        # 知识库数值
        if desc == '模拟卷B七2 Ωc=0.8':
            c.num('meas.passLoss', 0.5903, 6e-5, False, '通带 0.5903 dB（知识库）').num('meas.stopAtt', 23.48, 6e-3, False, '阻带 23.48 dB（知识库）')
            c.num('meas.passLossRel', 0.5950, 6e-5, False, '相对通带 0.5950 dB（知识库）')
            c.rarr('WcRange', [0.74393, 0.88443], 6e-6, 'Ωc 范围 0.74393~0.88443（知识库）').eq('N', 4).eq('ok', True)
        if desc == '模拟卷B七2 Ωc=下界':
            c.num('meas.passLoss', 1.0032, 6e-5, False, '1.0032 dB（知识库）').num('meas.passLossRel', 1.0067, 6e-5, False, '1.0067 dB').num('meas.stopAtt', 25.98, 6e-3, False, '25.98 dB')
        if desc == '模拟卷B七2 Ωc=上界':
            c.num('meas.passLoss', 0.2753, 6e-5, False, '0.2753 dB（知识库）').num('meas.passLossRel', 0.2822, 6e-5, False, '0.2822 dB').num('meas.stopAtt', 20.04, 6e-3, False, '20.04 dB')
        if desc.startswith('解题手册例14.1'):
            c.check('H(z)≈0.06746(1+2z⁻¹+z⁻²)/(1-1.1430z⁻¹+0.4128z⁻²)（4 位）', _ba_approx([0.06746, 0.13492, 0.06746], [1, -1.1430, 0.4128], 6e-5), '')
        if desc == '课件4.6例1 带阻（λc=1）':
            c.check('与知识库系数一致（4 位，知识库自注末位舍入差 1e-4）',
                    _ba_approx([0.5373, -0.9878, 1.5285, -0.9878, 0.5373], [1, -1.3088, 1.3015, -0.6667, 0.3015], 1.6e-4), '')


def _ok_expect(mp, ms):
    """按 ≥ 判达标（容差 1e-6 dB）；裕量落在 (-1e-3, -1e-6) 的灰区则不判。"""
    for mgn in (mp, ms):
        if -1e-3 < mgn < -1e-6:
            return None
    return mp >= -1e-6 and ms >= -1e-6


def _ba_check(b, a, which):
    b = np.asarray(b, dtype=float) / a[0]
    a = np.asarray(a, dtype=float) / a[0]

    def f(res):
        gb = to_farr(res['b'])
        ga = to_farr(res['a'])
        gb, ga = gb / ga[0], ga / ga[0]
        return f_coef(b if which == 'b' else a, 1e-9)(list(gb if which == 'b' else ga))
    return f


def _ba_approx(b, a, tol):
    def f(res):
        gb = to_farr(res['b'])
        ga = to_farr(res['a'])
        gb, ga = gb / ga[0], ga / ga[0]
        n = max(len(gb), len(b))
        eb = np.zeros(n)
        eb[:len(b)] = b
        g2 = np.zeros(n)
        g2[:len(gb)] = gb
        na = max(len(ga), len(a))
        ea = np.zeros(na)
        ea[:len(a)] = a
        g3 = np.zeros(na)
        g3[:len(ga)] = ga
        err = max(np.max(np.abs(g2 - eb)), np.max(np.abs(g3 - ea)))
        return err <= tol, 'max|Δ|=%.3g（容差 %.3g）；JS b=%s a=%s' % (err, tol, short(gb), short(ga))
    return f


def _fr_check(b, a, w):
    Href = R.freqz(b, a, w)

    def f(res):
        H = R.freqz(to_farr(res['b']), to_farr(res['a']), w)
        err = float(np.max(np.abs(H - Href)))
        lim = 1e-7 * max(1.0, float(np.max(np.abs(Href))))
        return err <= lim, 'max|ΔH|=%.3g（容差 %.3g）' % (err, lim)
    return f


def g_map(S):
    G = '模数映射 impinv/bilinear'
    # 课件 4.4 例1：(s+1)/(s²+5s+6)，T=0.1
    c = S.add(G, 'impinv', {'z': cpairs([-1]), 'p': cpairs([-2, -3]), 'k': 1, 'T': 0.1}, '课件4.4例1')
    e2, e3 = math.exp(-0.2), math.exp(-0.3)
    c.coef('b', [0.1, -0.1 * (2 * e2 - e3)], 1e-12, 'b 闭式 0.1[1-(2e^{-0.2}-e^{-0.3})z⁻¹]')
    c.coef('a', [1, -(e2 + e3), e2 * e3], 1e-12, 'a 闭式')
    c.coef('b', [0.1, -0.08966], 6e-6 / 0.1, 'b≈(0.1, -0.08966)（知识库）')
    c.coef('a', [1, -1.5595, 0.6065], 6e-5, 'a≈(1, -1.5595, 0.6065)（知识库）')
    # 模拟卷 B 七1：3/((s+1)(s+4))，T=0.5
    c = S.add(G, 'impinv', {'z': [], 'p': cpairs([-1, -4]), 'k': 3, 'T': 0.5}, '模拟卷B七1')
    c.coef('b', [0, 0.5 * (math.exp(-0.5) - math.exp(-2))], 1e-12).coef('a', [1, -(math.exp(-0.5) + math.exp(-2)), math.exp(-2.5)], 1e-12)
    c.coef('b', [0, 0.23560], 6e-6, 'b≈0.23560z⁻¹（知识库）').coef('a', [1, -0.74187, 0.08208], 6e-6, 'a（知识库）')
    # 课件 4.5 例2(2)：1/(2s²+3s+1)，T=2
    c = S.add(G, 'impinv', {'z': [], 'p': cpairs([-0.5, -1]), 'k': 0.5, 'T': 2}, '课件4.5例2(2) 冲激响应不变')
    c.coef('b', [0, 2 * (math.exp(-1) - math.exp(-2))], 1e-12).coef('a', [1, -(math.exp(-1) + math.exp(-2)), math.exp(-3)], 1e-12)
    c = S.add(G, 'impinv', {'z': [], 'p': cpairs([-0.5 + 1j * math.sqrt(3) / 2, -0.5 - 1j * math.sqrt(3) / 2]), 'k': 1, 'T': 2}, '课件4.5例2(1) 冲激响应不变')
    bb, aa = R.impinv_zpk([], [-0.5 + 1j * math.sqrt(3) / 2, -0.5 - 1j * math.sqrt(3) / 2], 1, 2)
    c.coef('b', bb).coef('a', aa).coef('b', [0, 0.8386], 6e-5, 'b≈0.8386z⁻¹（知识库）').coef('a', [1, 0.1181, 0.1353], 6e-5, 'a（知识库）')
    c = S.add(G, 'impinv', {'z': [], 'p': cpairs([-1500 * PI]), 'k': 1500 * PI, 'T': 1 / 4000}, '课件4.4例2 一阶')
    c.coef('b', [1500 * PI / 4000], 1e-12).coef('a', [1, -math.exp(-1500 * PI / 4000)], 1e-12)
    # 双线性
    c = S.add(G, 'bilinear', {'z': cpairs([-1]), 'p': cpairs([-2, -3]), 'k': 1, 'T': 1}, '课件4.5例1')
    c.coef('b', [0.15, 0.1, -0.05], 1e-12).coef('a', [1, 0.2, 0], 1e-12)
    c = S.add(G, 'bilinear', {'z': [], 'p': cpairs([-0.5 + 1j * math.sqrt(3) / 2, -0.5 - 1j * math.sqrt(3) / 2]), 'k': 1, 'T': 2}, '课件4.5例2(1)')
    c.coef('b', [1 / 3, 2 / 3, 1 / 3], 1e-12).coef('a', [1, 0, 1 / 3], 1e-12)
    c = S.add(G, 'bilinear', {'z': [], 'p': cpairs([-0.5, -1]), 'k': 0.5, 'T': 2}, '课件4.5例2(2)')
    c.coef('b', [1 / 6, 2 / 6, 1 / 6], 1e-12).coef('a', [1, -2 / 6, 0], 1e-12)
    Oc = math.tan(0.2 * PI)
    c = S.add(G, 'bilinear', {'z': [], 'p': cpairs([-Oc]), 'k': Oc, 'T': 2}, '模拟卷A七')
    c.coef('b', [Oc / (1 + Oc), Oc / (1 + Oc)], 1e-12).coef('a', [1, (Oc - 1) / (1 + Oc)], 1e-12)
    c.coef('b', [0.42081, 0.42081], 6e-6, 'b≈0.42081（知识库 V1.2）').coef('a', [1, -0.15838], 6e-6, 'a≈-0.15838')
    # 随机稳定 zpk
    for T in (0.5, 1, 2):
        pr = [-0.5 + 1.2j, -0.5 - 1.2j, -1.3]
        zr = [-2.0]
        for kind, fn in (('impinv', R.impinv_zpk), ('bilinear', R.bilinear_zpk)):
            bb, aa = fn(zr, pr, 2.5, T)
            c = S.add(G, kind, {'z': cpairs(zr), 'p': cpairs(pr), 'k': 2.5, 'T': T}, '三阶 T=%g' % T)
            c.coef('b', bb).coef('a', aa)
    bb, aa = R.bilinear_zpk([1j * 2, -1j * 2], [-1 + 1j, -1 - 1j], 1, 1)
    c = S.add(G, 'bilinear', {'z': cpairs([2j, -2j]), 'p': cpairs([-1 + 1j, -1 - 1j]), 'k': 1, 'T': 1}, '零点数=极点数')
    c.coef('b', bb).coef('a', aa)


def g_poly(S):
    G = '频响/群延迟/求根'
    for b, a in [([1, 0.5], [1, -0.5]), (list(rr(4)), [1, -0.9, 0.2]), ([0.2, 0.3, 0.2], [1]), (list(rr(3)), [1, 0.1, -0.3, 0.05]),
                 ([1, 2, 1], [1, -1.1430, 0.4128])]:
        w = list(np.linspace(0, PI, 17)) + [0.123, 2.5]
        S.add(G, 'freqz', {'b': b, 'a': a, 'w': w}, 'freqz').carr('H', R.freqz(b, a, w), 1e-10)
        wg = list(np.linspace(0.05, PI - 0.05, 13))
        c = S.add(G, 'group_delay', {'b': b, 'a': a, 'w': wg}, '群延迟')
        c.rarr('gd', R.group_delay(b, a, wg), 1e-8, '解析式')
        c.rarr('gd', R.group_delay_numeric(b, a, wg), 1e-5, '展开相位数值导数')
    # 线性相位 FIR：群延迟恒为 (N-1)/2
    h, _, _ = R.fir_design('lowpass', 'hamming', 21, 0.4 * PI)
    wg = [0.1, 0.5, 1.0]
    S.add(G, 'group_delay', {'b': list(h), 'a': [1], 'w': wg}, '线性相位 FIR τ=10').rarr('gd', [10, 10, 10], 1e-8)
    # 模拟卷 A 七：ω=0.4π 处 |H|=1/√2，ω=0 处 H=1
    Oc = math.tan(0.2 * PI)
    b = [Oc / (1 + Oc)] * 2
    a = [1, (Oc - 1) / (1 + Oc)]
    c = S.add(G, 'freqz', {'b': b, 'a': a, 'w': [0, 0.4 * PI]}, '模拟卷A七 半功率点')
    c.check('H(0)=1，|H(0.4π)|=1/√2', lambda v: (abs(to_c(v[0]) - 1) < 1e-12 and abs(abs(to_c(v[1])) - 1 / SQ2) < 1e-12, 'JS=%s' % v), 'H')
    # 求根
    for p, desc in [([1, -3, 2], '实根'), ([1, 0, 1], '共轭虚根'), ([1, -2, 1], '二重根'), ([1, 1, 1, 1], '三次'),
                    ([2, -3, 0, 5, -1], '四次'), ([1, -1, 0], '含零根'), (list(rr(6)), '随机五次'),
                    ([1, -6, 12, -8], '三重根 (x-2)³'), ([1, -4, 6, -4, 1], '四重根 (x-1)⁴'),
                    ([1, -0.5 + 0.2j, 0.3j], '复系数'), ([0, 1, -3, 2], '首项为零')]:
        rts = R.roots_desc(p)
        pp = cpairs(p)
        mult = 4 if '四重' in desc else (3 if '三重' in desc else (2 if '二重' in desc else 1))
        # m 重根的前向误差本质上是 eps^{1/m} 量级（条件数决定），容差按重数放宽
        tol = {1: 1e-9, 2: 1e-7, 3: 1e-4, 4: 1e-3}[mult]
        rtol = {1: 1e-8, 2: 1e-7, 3: 1e-4, 4: 1e-3}[mult]
        c = S.add(G, 'roots', {'p': pp}, desc)
        c.cset('roots', rts, tol, '根集合（与顺序无关，%d 重根容差 %g）' % (mult, tol))
        c.check('由 JS 根重建多项式 = 原多项式（容差 %g）' % rtol, _rebuild_check(p, rtol), 'roots')
    S.add(G, 'roots', {'p': cpairs([1, -3, 2])}, '闭式').cset('roots', [1, 2], 1e-12)
    S.add(G, 'roots', {'p': [1, [0, -1]]}, '一次 x-j（实数与 [re,im] 混写）').cset('roots', [1j], 1e-12)


def _rebuild_check(p, rtol=1e-8):
    p = np.asarray(p, dtype=complex)
    i = 0
    while p[i] == 0:
        i += 1
    p = p[i:]

    def f(v):
        rts = to_carr(v)
        q = p[0] * R.poly_from_roots(rts)
        if len(q) != len(p):
            return False, '根的个数 %d 与次数 %d 不符' % (len(rts), len(p) - 1)
        err = float(np.max(np.abs(q - p)))
        return err < rtol * max(1, np.max(np.abs(p))), 'max|Δ系数|=%.3g' % err
    return f


def g_z(S):
    G = 'Z 变换'
    systems = [
        ([0, 1], [0.5, 2], 3, '模拟卷A二'),
        ([0, -1], [0.2, 0.4], 1, '模拟卷B二'),
        ([0], [0.9 * cmath.exp(1j * PI / 3), 0.9 * cmath.exp(-1j * PI / 3)], 1, '共轭复极点'),
        ([0], [1], 1, '单位圆上极点'),
        ([0, 0], [0.5, 0.5], 1, '二重极点'),
        ([1, 2, 3], [0.5], 1, '零点多于极点'),
        ([1, -1], [0, 0], 1, '纯 FIR（极点在原点）'),
        ([1, 2], [], 1, '纯 FIR 非因果'),
        ([1], [0, 0.5], 1, '含原点极点'),
        ([0.2], [0.5, -1.5, 3], 2, '三个不同模'),
        ([-1, 0], [0.8j, -0.8j, 1.25], 1, '复极点+实极点'),
    ]
    n1, n2 = -5, 6
    for zs, ps, K, desc in systems:
        p = {'zeros': cpairs(zs) if zs else [], 'poles': cpairs(ps) if ps else [], 'K': K, 'n1': n1, 'n2': n2}
        opts = R.zroc_options(zs, ps)
        c = S.add(G, 'zroc', p, desc)
        c.check('ROC 选项个数', lambda v, n=len(opts): (len(v) == n, 'JS %d 个，期望 %d 个' % (len(v), n)), 'options')
        for i, o in enumerate(opts):
            pre = 'options.%d.' % i
            c.num(pre + 'inner', o['inner'], 1e-9)
            if o['outer'] == math.inf:
                c.eq(pre + 'outer', None, pre + 'outer=∞(null)')
            else:
                c.num(pre + 'outer', o['outer'], 1e-9)
            c.eq(pre + 'kind', o['kind']).eq(pre + 'causal', o['causal']).eq(pre + 'stable', o['stable'])
            h = R.zinv_contour(zs, ps, K, o['inner'], o['outer'], n1, n2)
            c.carr(pre + 'h', h, 1e-9, pre + 'h（数值围线积分）')
        # 闭式核对
        nn = np.arange(n1, n2 + 1)
        if desc == '模拟卷B二':
            hc = np.where(nn >= 0, 7 * 0.4 ** nn.astype(float) - 6 * 0.2 ** nn.astype(float), 0)
            # 极点 0.2、0.4 → 三个 ROC，因果的是最外一个 options.2
            c.carr('options.2.h', hc, 1e-12, '因果 h(n)=[7(0.4)^n-6(0.2)^n]u(n)（知识库）')
            c.eq('options.2.causal', True, '|z|>0.4 因果').eq('options.2.stable', True, '|z|>0.4 稳定')
            c.check('h(0)=1，h(1)=1.6（知识库）', lambda v: (abs(to_c(v[-n1]) - 1) < 1e-12 and abs(to_c(v[1 - n1]) - 1.6) < 1e-12, 'JS h(0..1)=%s' % short(to_carr(v[-n1:2 - n1]))), 'options.2.h')
        if desc == '模拟卷A二':
            right = 0.5 ** nn.astype(float) + 2 * 2.0 ** nn
            c.carr('options.2.h', np.where(nn >= 0, right, 0), 1e-12, 'ROC①：[0.5^n+2·2^n]u(n)')
            c.carr('options.0.h', np.where(nn < 0, -right, 0), 1e-12, 'ROC③：-[…]u(-n-1)')
            c.check('ROC②：x(-1)=-1, x(0)=1, x(1)=0.5（知识库）',
                    lambda v: (abs(to_c(v[-1 - n1]) + 1) < 1e-12 and abs(to_c(v[-n1]) - 1) < 1e-12 and abs(to_c(v[1 - n1]) - 0.5) < 1e-12,
                               'JS=%s' % short(to_carr(v[-1 - n1:2 - n1]))), 'options.1.h')
            c.check('不存在既因果又稳定的 ROC', lambda v: (not any(o['causal'] and o['stable'] for o in v), '因果且稳定检查'), 'options')
        if desc == '二重极点':
            c.carr('options.1.h', np.where(nn >= 0, (nn + 1) * 0.5 ** nn.astype(float), 0), 1e-12, '(n+1)0.5^n u(n)')
        if desc == '单位圆上极点':
            c.carr('options.1.h', np.where(nn >= 0, 1.0, 0), 1e-12, 'u(n)').carr('options.0.h', np.where(nn < 0, -1.0, 0), 1e-12, '-u(-n-1)')
        if desc == '纯 FIR 非因果':
            c.carr('options.0.h', np.where(nn == -2, 1, 0) + np.where(nn == -1, -3, 0) + np.where(nn == 0, 2, 0), 1e-12, 'h={1,-3,2} 起点 -2')
    # 频响
    c = S.add(G, 'zfreq', {'zeros': cpairs([0, -1]), 'poles': cpairs([0.2, 0.4]), 'K': 1, 'w': [0, PI]}, '模拟卷B二')
    c.carr('H', [2 / 0.48, 0], 1e-12, 'H(e^{j0})=4.1667，H(e^{jπ})=0')
    for zs, ps, K in [([0.5j, -0.5j], [0.9, -0.3], 2), ([1, -1], [0.7 * cmath.exp(0.4j), 0.7 * cmath.exp(-0.4j)], 0.5)]:
        w = list(np.linspace(0, PI, 21))
        S.add(G, 'zfreq', {'zeros': cpairs(zs), 'poles': cpairs(ps), 'K': K, 'w': w}, 'zfreq').carr('H', R.zeval(zs, ps, K, np.exp(1j * np.array(w))), 1e-10)


def g_leak(S):
    G = '频谱泄漏'
    cases = [
        ([{'A': 1, 'f': 300, 'phi': 0.3}], 12800, 128, 128, 'rect', None, 'fs=12800 f0=300 L=N=128'),
        ([{'A': 1, 'f': 300, 'phi': 0.3}], 12800, 130, 130, 'rect', None, 'L=N=130（泄漏）'),
        ([{'A': 1, 'f': 300, 'phi': 0}], 12800, 128, 512, 'rect', None, 'L=128 N=512（补零）'),
        ([{'A': 1, 'f': 0, 'phi': 0}], 8, 8, 8, 'rect', None, 'N=8 k0=0'),
        ([{'A': 1, 'f': 4, 'phi': 0}], 8, 8, 8, 'rect', None, 'N=8 k0=4'),
        ([{'A': 1, 'f': 5, 'phi': 0}], 8, 8, 8, 'rect', None, 'N=8 k0=5'),
        ([{'A': 1, 'f': 2.25, 'phi': 0}], 8, 8, 8, 'rect', None, 'N=8 k0=2.25（8 根都非零）'),
        ([{'A': 2, 'f': 1000, 'phi': 0}, {'A': 0.5, 'f': 1500, 'phi': 1}], 8000, 64, 64, 'hann', None, '两音 汉宁窗'),
        ([{'A': 1, 'f': 123, 'phi': -0.7}], 1000, 50, 64, 'kaiser', 5.0, '凯塞窗'),
        ([{'A': 1, 'f': 100, 'phi': 0}], 1000, 200, 512, 'rect', None, '模拟卷A一5：F=1.953125 Hz，分辨率 5 Hz'),
        ([{'A': 1, 'f': 1000, 'phi': 0}], 8000, 512, 512, 'rect', None, '模拟卷B一6：F=15.625 Hz'),
    ]
    for tones, fs, L, N, win, beta, desc in cases:
        p = {'tones': tones, 'fs': fs, 'L': L, 'N': N, 'win': win}
        if beta is not None:
            p['beta'] = beta
        info, x, X = R.leakage(tones, fs, L, N, win, beta)
        c = S.add(G, 'leakage', p, desc)
        for kf in ('F', 'Tp', 'resolution', 'k0', 'fNear', 'offset', 'cyclesInWindow', 'aliasFreq'):
            c.num('info.' + kf, info[kf], 1e-10)
        for kf in ('kNear', 'integerCycles', 'onBin'):
            c.eq('info.' + kf, info[kf])
        c.rarr('x', x, 1e-10).carr('X', X, 1e-9)
        if desc.startswith('fs=12800 f0=300 L=N=128'):
            e = np.zeros(128, dtype=complex)
            e[3] = 64 * cmath.exp(0.3j)
            e[125] = 64 * cmath.exp(-0.3j)
            c.carr('X', e, 1e-9, '整周期：只有 X(3)=64e^{j0.3}、X(125)=64e^{-j0.3}').num('info.k0', 3, 1e-12)
        if desc.startswith('L=N=130'):
            c.num('info.k0', 3.046875, 1e-12).check('所有谱线非零（泄漏）', lambda v: (bool(np.all(np.abs(to_carr(v)) > 1e-6)), '泄漏'), 'X')
        if desc.startswith('L=128 N=512'):
            c.num('info.k0', 12, 1e-12).num('info.F', 25, 1e-12).num('info.resolution', 100, 1e-12)
            c.check('X(12)=X(500)=64（L·A/2）', lambda v: (abs(to_c(v[12]) - 64) < 1e-9 and abs(to_c(v[500]) - 64) < 1e-9, 'X(12)=%s' % to_c(v[12])), 'X')
        if desc == 'N=8 k0=0':
            c.carr('X', [8, 0, 0, 0, 0, 0, 0, 0], 1e-12, '只有 X(0)=8（知识库）')
        if desc == 'N=8 k0=4':
            c.carr('X', [0, 0, 0, 0, 8, 0, 0, 0], 1e-12, '只有 X(4)=8（知识库）')
        if desc == 'N=8 k0=5':
            c.carr('X', [0, 0, 0, 4, 0, 4, 0, 0], 1e-12, 'X(3)=X(5)=4（知识库）')
        if desc.startswith('N=8 k0=2.25'):
            c.check('8 根都非零', lambda v: (bool(np.all(np.abs(to_carr(v)) > 1e-6)), '非零'), 'X')
        if desc.startswith('模拟卷A一5'):
            c.num('info.F', 1.953125, 1e-12).num('info.resolution', 5, 1e-12).num('info.Tp', 0.2, 1e-12)
        if desc.startswith('模拟卷B一6'):
            c.num('info.F', 15.625, 1e-12).num('info.resolution', 15.625, 1e-12)


def g_parse(S):
    G = '表达式/序列解析'
    e4 = cmath.exp(1j * PI / 4)
    exprs = [('1+2j', 1 + 2j), ('1+2i', 1 + 2j), ('1 + 2 j', 1 + 2j), ('2j+1', 1 + 2j), ('(1+2j)', 1 + 2j), ('3-4j', 3 - 4j),
             ('j', 1j), ('-j', -1j), ('2*j', 2j), ('(1+j)*(1-j)', 2), ('1/(1+j)', 0.5 - 0.5j),
             ('exp(j*pi/4)', e4), ('e^(j*pi/4)', e4), ('cos(pi/4)+j*sin(pi/4)', e4), ('1∠45°', e4), ('sqrt(2)/2*(1+j)', e4),
             ('1∠0.7853981633974483', e4),
             ('W(8,3)', cmath.exp(-2j * PI * 3 / 8)), ('W(8,11)', -SQ2 / 2 - 1j * SQ2 / 2), ('W(4,1)', -1j), ('exp(-j*2*pi*3/8)', cmath.exp(-2j * PI * 3 / 8)),
             ('2^3', 8), ('2^-1', 0.5), ('j^2', -1), ('-2^2', -4), ('(1+j)^2', 2j), ('2(1+j)', 2 + 2j), ('(2)(3)', 6), ('-(1+j)', -1 - 1j),
             ('1.5e2j', 150j), ('1e-3', 0.001), ('1E3', 1000), ('.5', 0.5), ('3+4i', 3 + 4j), ('conj(1+j)', 1 - 1j), ('abs(3+4j)', 5),
             ('arg(j)', PI / 2), ('re(1+2j)', 1), ('im(1+2j)', 2), ('pi', PI), ('e', math.e), ('sqrt(-1)', 1j), ('ln(e)', 1),
             ('1∠90°', 1j), ('1∠-90°', -1j), ('2∠-45°', 2 * cmath.exp(-1j * PI / 4)), ('1∠180°', -1), ('0.7071-0.7071j', 0.7071 - 0.7071j),
             ('5∠53.13°', 5 * cmath.exp(1j * 53.13 * PI / 180)), ('sin(j)', cmath.sin(1j)), ('tan(pi/4)', 1), ('e^(j pi)', -1), ('1/(2j)', -0.5j)]
    for s, v in exprs:
        S.add(G, 'cexpr', {'s': s}, '表达式 %s' % s).check('value', f_cnum(complex(v), 1e-12), 'value')
    for s in ['abc', '1+', '', '  ', '1+*2', '1/0', '(1+2', '1,2', '∠', '1∠', 'log10(100)', 'sin()', '1+2j)', '2**3', 'W(8)', '--', '1..2']:
        S.add('异常参数', 'cexpr', {'s': s}, '非法表达式 %r' % s).err()
    seqs = [('1,2,3', [1, 2, 3], None), ('1 2 3', [1, 2, 3], None), ('{1,2,3}', [1, 2, 3], None), ('[1, 2, 3]', [1, 2, 3], None),
            ('1,↑2,3', [1, 2, 3], 1), ('1，2，↑3', [1, 2, 3], 2), ('{1, 2+j, ↑3}', [1, 2 + 1j, 3], 2), ('↑1', [1], 0),
            ('1 ,2 , 3', [1, 2, 3], None), ('1, (2), 3', [1, 2, 3], None), ('-1, 0.5, 2j', [-1, 0.5, 2j], None),
            ('1, exp(j*pi)', [1, -1], None), ('(1+j), 2', [1 + 1j, 2], None), ('(1),(2)', [1, 2], None),
            ('sqrt(2)/2, -j, 1∠90°', [SQ2 / 2, -1j, 1j], None)]
    for s, vals, zi in seqs:
        c = S.add(G, 'parse_seq', {'s': s}, '序列 %s' % s)
        c.carr('values', vals, 1e-12).eq('zeroIndex', zi)
    for s in ['1,,2', '1, abc, 3', '1, 2*, 3', '1, (2, 3']:
        S.add('异常参数', 'parse_seq', {'s': s}, '非法序列 %r' % s).err()


def g_misc(S):
    G = '序列运算/答案判定'
    for x, n0, m, Nper, r1, r2 in [([1, 2, 3], -1, 2, 4, -3, 3), ([1, 2, 3, 4, 5, 6], 0, -1, 4, -2, 6), ([2, -1, 0, 3], 3, 0, 3, -4, 8),
                                   ([5], -2, 3, 2, -3, 3), (list(rr(5)), -4, -2, 7, -10, 10)]:
        e = R.seq_ops(x, n0, m, Nper, r1, r2)
        c = S.add(G, 'seq_ops', {'x': x, 'n0': n0, 'm': m, 'Nper': Nper, 'r1': r1, 'r2': r2}, 'n0=%d m=%d N=%d' % (n0, m, Nper))
        for kf in ('flip', 'shift', 'flipShift'):
            c.eq(kf + '.n0', e[kf]['n0']).rarr(kf + '.x', e[kf]['x'], 1e-12)
        c.eq('periodic.n', e['periodic']['n']).rarr('periodic.x', e['periodic']['x'], 1e-12)
    # 答案判定：err=|输入-期望|；ok=err≤tol；默认 atol=0.011、rtol=0.5%
    # tol 的组合方式接口未写明：接受 max(atol, rtol|e|) 或 atol+rtol|e| 两种，只对两种口径结论相同的用例判 ok
    acs = [('100.4', 100, None, True), ('100.6', 100, None, False), ('0.01', 0, None, True), ('0.012', 0, None, False),
           ('1+0.01j', [1, 0], {'atol': 0.001, 'rtol': 0}, False), ('1+0.0005j', [1, 0], {'atol': 0.001, 'rtol': 0}, True),
           ('3', 3, {'integer': True}, True), ('3.2', 3, {'integer': True}, False), ('sqrt(2)/2', 0.7071, None, True),
           ('1∠90°', [0, 1], None, True), ('-2.4142j+1', [1, -2.4142], None, True), ('1-2.43j', [1, -2.4142], None, False),
           ('2.4', 2.4142, None, False), ('2.41', 2.4142, None, True), ('-1', 1, None, False), ('51.16', 51.161, {'atol': 0.01, 'rtol': 0}, True)]
    for inp, exp, opts, okexp in acs:
        p = {'input': inp, 'expected': exp}
        if opts:
            p['opts'] = opts
        ev = to_c(exp)
        try:
            val = _ac_value(inp)
        except KeyError:
            val = None
        c = S.add(G, 'answer_check', p, '答案 %s vs %s' % (inp, exp))
        c.eq('ok', okexp)
        if val is not None:
            c.num('err', abs(val - ev), 1e-12, False).check('value（解析出的输入值）', f_cnum(val, 1e-12), 'value')
        o = opts or {}
        if o.get('integer'):
            c.num('tol', 0, 1e-15, False, 'integer 时 tol=0')
        else:
            atol = o.get('atol', 0.011)
            rtol = o.get('rtol', 0.005)
            t1, t2 = max(atol, rtol * abs(ev)), atol + rtol * abs(ev)
            c.check('tol ∈ {max(atol,rtol|e|), atol+rtol|e|}',
                    lambda v, t1=t1, t2=t2: (abs(to_f(v) - t1) < 1e-12 or abs(to_f(v) - t2) < 1e-12, 'JS tol=%r；max 口径 %.6g，和口径 %.6g' % (v, t1, t2)), 'tol')
    c = S.add('异常参数', 'answer_check', {'input': 'abc', 'expected': 1}, '答案无法解析')
    c.check('ok=false 且带 error', lambda r: (r.get('ok') is False and 'error' in r, 'JS=%s' % json.dumps(r, ensure_ascii=False)), '', expect_error=True)


def _ac_value(s):
    table = {'100.4': 100.4, '100.6': 100.6, '0.01': 0.01, '0.012': 0.012, '1+0.01j': 1 + 0.01j, '1+0.0005j': 1 + 0.0005j,
             '3': 3, '3.2': 3.2, 'sqrt(2)/2': SQ2 / 2, '1∠90°': 1j, '-2.4142j+1': 1 - 2.4142j, '1-2.43j': 1 - 2.43j,
             '2.4': 2.4, '2.41': 2.41, '-1': -1, '51.16': 51.16}
    return complex(table[s])


def g_err(S):
    G = '异常参数'
    PI_ = PI
    S.add(G, 'fft_dit', {'x': cpairs([1, 2, 3]), 'N': 6}, 'FFT N=6 非 2 的幂').err()
    S.add(G, 'fft_dif', {'x': cpairs([1, 2, 3]), 'N': 12}, 'FFT N=12 非 2 的幂').err()
    S.add(G, 'fft_dit', {'x': cpairs([1, 2, 3, 4, 5]), 'N': 4}, 'DIT 输入长于 N').err()
    S.add(G, 'fft_dif', {'x': cpairs([1, 2, 3, 4, 5]), 'N': 4}, 'DIF 输入长于 N').err()
    S.add(G, 'ifft', {'X': cpairs([1, 2, 3]), 'N': 3}, 'IFFT N=3').err()
    S.add(G, 'circconv', {'x': cpairs([1, 2, 3, 4, 5]), 'h': cpairs([1, 1]), 'N': 4}, '循环卷积 x 长于 N').err()
    S.add(G, 'circconv', {'x': cpairs([1, 2]), 'h': cpairs([1, 1, 1, 1, 1]), 'N': 4}, '循环卷积 h 长于 N').err()
    S.add(G, 'ols', {'x': [1, 2, 3], 'h': [1, 1, 1, 1], 'N': 3}, 'OLS N<M').err()
    S.add(G, 'ola', {'x': [1, 2, 3], 'h': [1, 1], 'L': 4, 'N': 3}, 'OLA N<L').err()
    S.add(G, 'ola', {'x': [1, 2, 3, 4, 5, 6], 'h': [1, 1, 1, 1], 'L': 2, 'N': 3}, 'OLA N<M').err()
    S.add(G, 'window', {'type': 'hann', 'N': 0}, '窗长 N=0').err()
    S.add(G, 'window', {'type': 'rect', 'N': -3}, '窗长 N<0').err()
    S.add(G, 'window', {'type': 'foo', 'N': 5}, '未知窗名').err()
    S.add(G, 'fir_design', {'ftype': 'lowpass', 'win': 'triangle', 'N': 11, 'wc': 1.0}, 'FIR 未知窗名').err()
    S.add(G, 'iir_design', dict(method='impinv', ftype='highpass', T=1, Ap=1, As=20, wp=0.5 * PI_, ws=0.2 * PI_, cutoff='pass'), '冲激响应不变设计高通').err()
    S.add(G, 'iir_design', dict(method='impinv', ftype='bandstop', T=1, Ap=1, As=20, wp1=0.2 * PI_, wp2=0.8 * PI_, ws1=0.4 * PI_, ws2=0.6 * PI_, cutoff='pass'), '冲激响应不变设计带阻').err()
    S.add(G, 'butter_order', {'Wp': 1, 'Ws': 2, 'Ap': 20, 'As': 20}, '巴特沃思 As=Ap').err()
    S.add(G, 'butter_order', {'Wp': 1, 'Ws': 2, 'Ap': 30, 'As': 20}, '巴特沃思 As<Ap').err()
    S.add(G, 'butter_order', {'Wp': 2, 'Ws': 1, 'Ap': 1, 'As': 20}, '低通 Ws<Wp').err()
    S.add(G, 'analog_butter', dict(type='lowpass', Wp=2, Ws=4, Ap=20, As=10, cutoff='pass'), '模拟设计 As<Ap').err()
    S.add(G, 'impinv', {'z': cpairs([0, 0]), 'p': cpairs([-1, -2]), 'k': 1, 'T': 1}, '冲激响应不变 零点数=极点数').err()


def g_observe(S):
    """接口说明没有写明的口径：只记录 JS 的实际行为，写进 疑似问题.md 的“观察”一节，不计入通过/失败。"""
    S.observe('answer_check', {'input': '100.4', 'expected': 100}, 'answer_check 的 tol 组合方式',
              '期望 100、默认 atol=0.011、rtol=0.5%：max 口径 tol=0.5，和口径 tol=0.511。')
    S.observe('cexpr', {'s': '1/2j'}, "'1/2j' 的结合方式", 'Python/MATLAB 把 2j 当作字面量，1/2j=-0.5j；若 JS 得 +0.5j 说明按 (1/2)·j 解析。')
    S.observe('cexpr', {'s': '3∠90'}, "'3∠90' 不带 ° 时的角度单位", '不带 ° 按弧度；学生常把 3∠90 当 90°，界面上最好提示。')
    S.observe('cexpr', {'s': '1e'}, "'1e' 的解析", '按隐式乘法得 1·e=2.718…；也可理解为不完整的科学计数法。')
    S.observe('parse_seq', {'s': '↑1,2,↑3'}, '序列里出现两个 ↑', '两个零点标记是否应报错，接口未写明。')
    S.observe('parse_seq', {'s': ''}, '空序列字符串', '空串返回空序列还是报错，接口未写明。')
    S.observe('dft', {'x': cpairs([1, 2]), 'N': 0}, 'DFT 点数 N=0', 'N=0 返回空数组还是报错，接口未写明。')
    S.observe('fft_dit', {'x': cpairs([1]), 'N': 1}, 'FFT N=1（=2^0）', '接口写“N(2 的幂)”，N=1 是否允许未写明。')
    S.observe('fir_minlen', {'ftype': 'lowpass', 'edges': {'wp': 0.3 * PI, 'ws': 0.5 * PI}, 'As': 80}, 'As=80 超出四种固定窗的表值（布莱克曼 74 dB）',
              '表中只有凯塞窗（β=7.865）标 80 dB；JS 所选窗与“按表选窗”口径是否一致需人工判断（该窗下的严格最短长度已另行核对）。')
    S.observe('roots', {'p': cpairs([1, -6, 12, -8])}, '三重根 (x-2)³ 的精度', '三重根前向误差本质上约 eps^{1/3}≈6e-6；看 JS 根与 2 的偏差。')
    S.observe('analog_butter', dict(type='highpass', Wp=4, Ws=2, Ap=1, As=20, cutoff='custom', cutoffValue=1.5), 'custom 截止在高通时的含义',
              '低通时 cutoffValue 是模拟截止 Ωc（λc=Ωc/Ωp，模拟卷B七2 的 Ωc=0.8 即此口径）；高通/带通/带阻时看 lambdaC 是否等于 cutoffValue。', ['lambdaC', 'N', 'lambdaS'])
    S.observe('iir_design', dict(method='bilinear', ftype='highpass', T=1, Ap=1, As=30, wp=0.6 * PI, ws=0.35 * PI, cutoff='pass'), '非低通的 WcRange',
              '低通 WcRange=[Ωp·λc通带, Ωp·λc阻带] 已核对；非低通接口未定义 WcRange。', ['WcRange', 'lcRange'])


def build_suite():
    S = Suite()
    for g in (g_dft, g_conv, g_fft, g_seg, g_win, g_fir, g_butter, g_iir, g_map, g_poly, g_z, g_leak, g_parse, g_misc, g_err, g_observe):
        g(S)
    return S


def write_cases(S, path=None):
    os.makedirs(OUT, exist_ok=True)
    path = path or os.path.join(OUT, 'cases.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'generator': 'DSP Studio verify/make_cases.py（期望值不写入本文件）', 'cases': S.cases}, f, ensure_ascii=False, indent=1)
    return path


if __name__ == '__main__':
    S = build_suite()
    p = write_cases(S)
    print('已写出 %d 个用例、%d 项检查 → %s' % (len(S.cases), len(S.checks), p))
