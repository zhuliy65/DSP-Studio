# -*- coding: utf-8 -*-
"""
DSP Studio 独立验证 · 可选的 SciPy 交叉核对

只有在 SciPy 可导入时才运行：用 scipy.signal 复核 verify/dsp_ref.py 的自写参考实现
（窗函数、凯塞 β、巴特沃思原型/频率变换、双线性变换、freqz、群延迟），
若 verify/out/js_results.json 存在，再顺带用 SciPy 复核其中的窗函数、freqz、双线性用例。
SciPy 不可用时打印跳过信息并以 0 退出（本环境未安装 SciPy，也不允许安装）。

    python3 -I -X utf8 verify/scipy_crosscheck.py
"""
import json
import math
import os
import sys
sys.dont_write_bytecode = True   # 不在 verify/ 下留 __pycache__

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

try:
    import scipy
    import scipy.signal as ss
except Exception as e:  # noqa: BLE001
    print('SciPy 不可用（%s），跳过交叉核对。' % e)
    print('SCIPY_CROSSCHECK {"skipped": true}')
    sys.exit(0)

import numpy as np  # noqa: E402
import dsp_ref as R  # noqa: E402

PI = math.pi
results = []


def rec(name, ok, detail=''):
    results.append((name, bool(ok), detail))


def close(a, b, tol=1e-9):
    a = np.atleast_1d(np.asarray(a, dtype=complex))
    b = np.atleast_1d(np.asarray(b, dtype=complex))
    if a.shape != b.shape:
        return False, 'shape %s≠%s' % (a.shape, b.shape)
    err = float(np.max(np.abs(a - b))) if a.size else 0.0
    return err <= tol * max(1.0, float(np.max(np.abs(b))) if b.size else 1.0), 'max|Δ|=%.3g' % err


# 1. 窗函数（对称窗，分母 N-1）
for wt, sname in [('hann', 'hann'), ('hamming', 'hamming'), ('blackman', 'blackman'), ('rect', 'boxcar')]:
    for N in [1, 2, 3, 8, 31, 32]:
        ok, d = close(R.window(wt, N), ss.windows.get_window(sname, N, fftbins=False), 1e-12)
        rec('window %s N=%d' % (wt, N), ok, d)
for beta in [0, 2.5, 5, 7.865]:
    for N in [1, 5, 21]:
        ok, d = close(R.window('kaiser', N, beta), ss.windows.kaiser(N, beta, sym=True), 1e-11)
        rec('kaiser β=%g N=%d' % (beta, N), ok, d)
# 2. 凯塞 β（SciPy 分段：>50、>21、其余；在 21 处两式都为 0）
for As in [10, 21, 30, 50, 60, 80]:
    rec('kaiser_beta As=%g' % As, abs(R.kaiser_beta(As) - ss.kaiser_beta(As)) < 1e-12)
# 3. 巴特沃思原型极点
for N in range(1, 9):
    _, p, _ = ss.buttap(N)
    rec('buttap N=%d' % N, R.match_sets(R.butter_poles(N), p) < 1e-12)
# 4. 模拟频率变换：课件 λc 原型 → SciPy lp2*_zpk（带宽参数要乘/除 λc）
cases = [('lowpass', dict(Wp=2, Ws=4), 1, 20), ('highpass', dict(Wp=4, Ws=2), 1, 20),
         ('bandpass', dict(Wp1=2, Wp2=3, Ws1=1, Ws2=5), 1, 20), ('bandstop', dict(Wp1=1, Wp2=8, Ws1=2, Ws2=3), 1, 20)]
for ft, ed, Ap, As in cases:
    sp = R.analog_spec(ft, ed, Ap, As)
    lc = sp['lcPass']
    z, p, k = R.analog_zpk(sp, lc)
    z0, p0, k0 = ss.buttap(sp['N'])
    if ft == 'lowpass':
        zs, ps, ks = ss.lp2lp_zpk(z0, p0, k0, wo=sp['Wp'] * lc)
    elif ft == 'highpass':
        zs, ps, ks = ss.lp2hp_zpk(z0, p0, k0, wo=sp['Wp'] / lc)
    elif ft == 'bandpass':
        zs, ps, ks = ss.lp2bp_zpk(z0, p0, k0, wo=math.sqrt(sp['W0sq']), bw=lc * sp['B'])
    else:
        zs, ps, ks = ss.lp2bs_zpk(z0, p0, k0, wo=math.sqrt(sp['W0sq']), bw=sp['B'] / lc)
    rec('analog %s 极点' % ft, R.match_sets(p, ps) < 1e-9 * max(1, np.max(np.abs(ps))))
    rec('analog %s 零点' % ft, R.match_sets(z, zs) < 1e-9 * max(1, np.max(np.abs(zs)) if len(zs) else 1))
    rec('analog %s 增益' % ft, abs(k - ks) < 1e-9 * max(1, abs(ks)), '%r vs %r' % (k, ks))
# 5. 双线性：SciPy bilinear_zpk(fs=1/T) 与自写多项式代换
for zr, pr, kk, T in [([-1], [-2, -3], 1, 1), ([], [-0.5 + 1j * math.sqrt(3) / 2, -0.5 - 1j * math.sqrt(3) / 2], 1, 2),
                      ([2j, -2j], [-1 + 1j, -1 - 1j], 1, 1), ([-2.0], [-0.5 + 1.2j, -0.5 - 1.2j, -1.3], 2.5, 0.5)]:
    b, a = R.bilinear_zpk(zr, pr, kk, T)
    zd, pd, kd = ss.bilinear_zpk(np.array(zr, dtype=complex), np.array(pr, dtype=complex), kk, fs=1.0 / T)
    bs, as_ = ss.zpk2tf(zd, pd, kd)
    bs, as_ = np.real(bs) / np.real(as_[0]), np.real(as_) / np.real(as_[0])
    n = max(len(b), len(bs))
    ok1, d1 = close(np.pad(b, (0, n - len(b))), np.pad(bs, (0, n - len(bs))), 1e-10)
    ok2, d2 = close(np.pad(a, (0, n - len(a))), np.pad(as_, (0, n - len(as_))), 1e-10)
    rec('bilinear T=%g' % T, ok1 and ok2, d1 + ' / ' + d2)
# 6. freqz / 群延迟
rng = np.random.default_rng(7)
for _ in range(4):
    b = rng.uniform(-1, 1, 4)
    a = np.array([1, -0.6, 0.2])
    w = np.linspace(0.05, PI - 0.05, 25)
    _, H = ss.freqz(b, a, worN=w)
    ok, d = close(R.freqz(b, a, w), H, 1e-10)
    rec('freqz', ok, d)
    _, gd = ss.group_delay((b, a), w=w)
    ok, d = close(R.group_delay(b, a, w), gd, 1e-7)
    rec('group_delay', ok, d)

# 7. 若有 JS 结果，顺带用 SciPy 复核其中部分用例
cp = os.path.join(HERE, 'out', 'cases.json')
rp = os.path.join(HERE, 'out', 'js_results.json')
if os.path.exists(cp) and os.path.exists(rp):
    cases = json.load(open(cp, encoding='utf-8'))['cases']
    res = json.load(open(rp, encoding='utf-8'))['results']
    names = {'rect': 'boxcar', 'hann': 'hann', 'hamming': 'hamming', 'blackman': 'blackman'}
    for c in cases:
        r = res.get(c['id'], {})
        if 'error' in r:
            continue
        p = c['params']
        if c['kind'] == 'window':
            ref = ss.windows.kaiser(p['N'], p['beta'], sym=True) if p['type'] == 'kaiser' else ss.windows.get_window(names[p['type']], p['N'], fftbins=False)
            ok, d = close(r['w'], ref, 1e-11)
            rec('JS %s' % c['id'], ok, d)
        elif c['kind'] == 'freqz':
            _, H = ss.freqz(p['b'], p['a'], worN=np.array(p['w']))
            ok, d = close([complex(*v) for v in r['H']], H, 1e-10)
            rec('JS %s' % c['id'], ok, d)
        elif c['kind'] == 'bilinear':
            zz = np.array([complex(*v) for v in p['z']], dtype=complex)
            pp = np.array([complex(*v) for v in p['p']], dtype=complex)
            zd, pd, kd = ss.bilinear_zpk(zz, pp, p['k'], fs=1.0 / p['T'])
            bs, as_ = ss.zpk2tf(zd, pd, kd)
            bs, as_ = np.real(bs) / np.real(as_[0]), np.real(as_) / np.real(as_[0])
            jb, ja = np.array(r['b']) / r['a'][0], np.array(r['a']) / r['a'][0]
            n = max(len(jb), len(bs))
            ok1, _ = close(np.pad(jb, (0, n - len(jb))), np.pad(bs, (0, n - len(bs))), 1e-9)
            m = max(len(ja), len(as_))
            ok2, _ = close(np.pad(ja, (0, m - len(ja))), np.pad(as_, (0, m - len(as_))), 1e-9)
            rec('JS %s' % c['id'], ok1 and ok2)

npass = sum(1 for _, ok, _ in results if ok)
for name, ok, d in results:
    if not ok:
        print('  ✗ %s %s' % (name, d))
print('SciPy %s：%d 项，通过 %d，失败 %d' % (scipy.__version__, len(results), npass, len(results) - npass))
print('SCIPY_CROSSCHECK ' + json.dumps(dict(skipped=False, total=len(results), passed=npass, failed=len(results) - npass)))
sys.exit(0 if npass == len(results) else 1)
