#!/usr/bin/env python3
"""
v1.0.1 反向回归测试 · 第 1 步：生成测试用例（只含输入参数，不含期望值）

用法：python3 -I make_cases.py            → 写出 cases.json
随机部分使用固定种子 RANDOM_SEED，Codex 复验时得到完全相同的用例。

用例按独立验收问题编号分组（S01…S15），另加“已通过验收的功能”保护组（PROTECT_*）。
每组都包含：原始反例、相邻参数、随机参数。期望值不在这里，由 judge.py 用 NumPy 独立计算。
"""
import json
import pathlib
import random

RANDOM_SEED = 20261218
HERE = pathlib.Path(__file__).resolve().parent


def leak(**kw):
    """采样与泄漏页参数（与页面 localStorage 中的参数格式一致）"""
    p = dict(fs=12800, f0=300, A=1, phiDeg=0, L=128, N=128, win='rect', beta=7.865, two=False, f1=340, A1=1,
             scale='lin', cmp=False, Lcmp=512, sweep=False)
    p.update(kw)
    return p


def fir(**kw):
    """FIR 页参数"""
    p = dict(type='lowpass', wp=0.3, ws=0.5, wp1=0.35, wp2=0.65, ws1=0.2, ws2=0.8, As=50, win='auto', betaAuto=True,
             beta=7.865, nMode='strict', N=33, wcMode='mid', wc=0.4, wc1=0.3, wc2=0.7, scale='db')
    p.update(kw)
    return p


def z(items, roc='outer', K=1):
    """Z 变换页参数：items 为零极点项 {t:'z'|'p', re, im, conj?}"""
    return dict(items=items, K=K, roc=roc, mode='move', pair=True, snap=True, n1=-10, n2=20, resp='mag')


def zp(t, re, im=0.0, conj=False):
    d = {'t': t, 're': re, 'im': im}
    if conj:
        d['conj'] = True
    return d


def main():
    rnd = random.Random(RANDOM_SEED)
    cases = {'seed': RANDOM_SEED}

    # ---------------- S01 Z 变换零极点相消 ----------------
    cases['S01'] = [
        {'id': 'S01-精确相消 z=1', 'params': z([zp('z', 1), zp('p', 1)])},                               # 原始反例
        {'id': 'S01-二重极点只消一重', 'params': z([zp('z', 1), zp('p', 1, conj=True)])},                  # 残留单位圆极点
        {'id': 'S01-近而未消', 'params': z([zp('z', 1.0005), zp('p', 1)])},                                # 不得约简
        {'id': 'S01-部分相消(内域)', 'params': z([zp('z', 0.5), zp('p', 0.5), zp('p', 2)], roc='inner')},
        {'id': 'S01-圆外极点被消', 'params': z([zp('z', 2), zp('p', 2), zp('z', 0), zp('p', 0.5)])},
        {'id': 'S01-对照组(0.5与2中间)', 'params': z([zp('z', 0, conj=True), zp('p', 0.5), zp('p', 2)], roc=1)},
        {'id': 'S01-对照组(单位圆真极点)', 'params': z([zp('z', 0), zp('p', 1)])},
    ]
    # 随机：随机实极点，其中一个被同位置零点精确抵消
    for i in range(3):
        a = round(rnd.choice([-1, 1]) * rnd.uniform(1.1, 2.5), 2)
        b = round(rnd.uniform(0.2, 0.9), 2)
        cases['S01'].append({'id': f'S01-随机{i + 1}(消{a})', 'params': z([zp('z', a), zp('p', a), zp('z', 0), zp('p', b)])})

    # ---------------- S02–S04 采样与泄漏 ----------------
    L = [
        {'id': 'S02-直流 φ=0', 'params': leak(f0=0)},                                   # 原始反例 128 vs 64
        {'id': 'S02-直流 φ=90°', 'params': leak(f0=0, phiDeg=90)},
        {'id': 'S02-奈奎斯特 N 偶', 'params': leak(f0=6400)},                            # 原始反例
        {'id': 'S02-奈奎斯特 N 奇', 'params': leak(f0=6400, L=127, N=127)},
        {'id': 'S02-普通相干 A', 'params': leak()},
        {'id': 'S02-普通相干 φ=90°', 'params': leak(phiDeg=90)},
        {'id': 'S02-非整周期 B', 'params': leak(L=130, N=130)},
        {'id': 'S02-补零 C', 'params': leak(N=512)},
        {'id': 'S03-汉宁整周期', 'params': leak(win='hann')},                            # 原始反例
        {'id': 'S03-汉明整周期', 'params': leak(win='hamming')},
        {'id': 'S03-布莱克曼整周期', 'params': leak(win='blackman')},
        {'id': 'S04-双频 E 矩形', 'params': leak(two=True, N=2048)},                     # 原始反例
        {'id': 'S04-双频 E 汉宁', 'params': leak(two=True, N=2048, win='hann')},
        {'id': 'S04-双频 L=512', 'params': leak(two=True, L=512, N=2048)},
    ]
    for i in range(4):
        Lr = rnd.choice([64, 100, 128, 200])
        k0 = rnd.randint(1, Lr // 2 - 1)
        win = rnd.choice(['rect', 'hann', 'hamming', 'blackman'])
        L.append({'id': f'S02-随机{i + 1}({win},L={Lr},k0={k0})', 'params': leak(L=Lr, N=Lr, f0=12800 * k0 / Lr, win=win, phiDeg=rnd.choice([0, 30, 90, 135]))})
    cases['LEAK'] = L

    # ---------------- S05–S06 FIR 严格达标长度 ----------------
    F = [
        {'id': 'S05-A八 中点截止', 'params': fir()},                                                  # 对照：35
        {'id': 'S05-A八 手动 0.45π', 'params': fir(wcMode='manual', wc=0.45)},                        # 原始反例：67
        {'id': 'S05-A八 手动 0.42π', 'params': fir(wcMode='manual', wc=0.42)},
        {'id': 'S05-A八 手动 0.38π', 'params': fir(wcMode='manual', wc=0.38)},
        {'id': 'S05-B八 中点截止', 'params': fir(type='highpass', wp=0.6, ws=0.4, As=40)},             # 对照：33
        {'id': 'S05-B八 手动 0.47π', 'params': fir(type='highpass', wp=0.6, ws=0.4, As=40, wcMode='manual', wc=0.47)},
        {'id': 'S06-A八 As=81 自动窗', 'params': fir(As=81)},                                         # 原始反例：106
        {'id': 'S06-A八 As=78 自动窗', 'params': fir(As=78)},
    ]
    for i in range(4):
        wp = round(rnd.uniform(0.15, 0.4), 2)
        ws = round(wp + rnd.uniform(0.12, 0.3), 2)
        wc = round(rnd.uniform(wp + 0.02, ws - 0.02), 3)
        win = rnd.choice(['hann', 'hamming', 'blackman'])
        As = rnd.choice([35, 40, 45, 50, 60])
        F.append({'id': f'S05-随机{i + 1}({win},As={As})', 'params': fir(wp=wp, ws=ws, As=As, win=win, wcMode='manual', wc=wc)})
    cases['FIR'] = F

    # ---------------- S07 序列练习 ----------------
    cases['S07'] = {'module': 'seq', 'gen': 'fs', 'seeds': list(range(1, 101))}

    # ---------------- S08–S09 判分 ----------------
    # expect：按任务要求写出的判定（不是抄实现）：
    #   精确 b1=T(e^{-aT}−e^{-bT})（a=3,b=4,T=0.1，种子 2 的题目）答 0 必须判错，答 0.00705 必须判对；
    #   0.989/1.011 对目标 1 都在“两位小数”边界上，必须对称判对；越界 1e-6 必须判错；整数题必须精确。
    import math
    b1 = 0.1 * (math.exp(-0.3) - math.exp(-0.4))
    cases['GRADE'] = [
        {'input': '0', 'expected': b1, 'opts': {}, 'expect': False, 'why': 'S08：关键系数答 0 不能判对'},
        {'input': '0.00705', 'expected': b1, 'opts': {}, 'expect': True, 'why': 'S08：3 位有效数字应判对'},
        {'input': '0.0070498', 'expected': b1, 'opts': {}, 'expect': True, 'why': 'S08：更多位数应判对'},
        {'input': '0.01', 'expected': b1, 'opts': {}, 'expect': False, 'why': 'S08：1 位有效数字且相对误差 42% 应判错'},
        {'input': '0', 'expected': math.exp(-3), 'opts': {}, 'expect': False, 'why': 'S08：e^{-3}=0.0498 答 0 应判错'},
        {'input': '0.989', 'expected': 1, 'opts': {}, 'expect': True, 'why': 'S09：下边界'},
        {'input': '1.011', 'expected': 1, 'opts': {}, 'expect': True, 'why': 'S09：上边界'},
        {'input': '0.988999', 'expected': 1, 'opts': {}, 'expect': False, 'why': 'S09：越界 1e-6'},
        {'input': '1.011001', 'expected': 1, 'opts': {}, 'expect': False, 'why': 'S09：越界 1e-6'},
        {'input': '-0.989', 'expected': -1, 'opts': {}, 'expect': True, 'why': 'S09：负数下边界'},
        {'input': '0.33', 'expected': 1 / 3, 'opts': {}, 'expect': True, 'why': '保护：两位小数'},
        {'input': '0.32', 'expected': 1 / 3, 'opts': {}, 'expect': False, 'why': '保护：明显错误'},
        {'input': '100.5', 'expected': 100, 'opts': {}, 'expect': True, 'why': '保护：0.5% 相对误差'},
        {'input': '100.501', 'expected': 100, 'opts': {}, 'expect': False, 'why': '保护：超出 0.5%'},
        {'input': '0.011', 'expected': 0, 'opts': {}, 'expect': True, 'why': '保护：期望 0，两位小数'},
        {'input': '0.02', 'expected': 0, 'opts': {}, 'expect': False, 'why': '保护：期望 0'},
        {'input': '-3', 'expected': -3, 'opts': {'integer': True}, 'expect': True, 'why': '整数精确'},
        {'input': '-3.001', 'expected': -3, 'opts': {'integer': True}, 'expect': False, 'why': '整数不放宽'},
        {'input': '2√2∠135°', 'expected': {'re': -2, 'im': 2}, 'opts': {}, 'expect': True, 'why': '等价复数'},
        {'input': '1e-3', 'expected': 0.001, 'opts': {}, 'expect': True, 'why': '科学计数法'},
        {'input': 'NaN', 'expected': 0, 'opts': {}, 'expect': False, 'why': '非法输入'},
        {'input': 'Infinity', 'expected': 0, 'opts': {}, 'expect': False, 'why': '非法输入'},
        {'input': '1e309', 'expected': 1, 'opts': {}, 'expect': False, 'why': '溢出'},
    ]
    cases['IMPINV'] = {'module': 'iir', 'gen': 'impinv', 'seed': 2}
    cases['SELF'] = {'seeds': list(range(1, 101))}          # 全部题型 × 种子 1–100：显示答案回填自检、答 0 检查

    # ---------------- 其余问题 ----------------
    cases['S10'] = {'viewport': [910, 512], 'modules': ['seq', 'conv', 'dft', 'leakage', 'fft', 'block', 'ztrans', 'iir', 'fir']}
    cases['S11'] = 'import'
    cases['S12'] = {'params': {'mode': 'custom', 'seq': '1, 1, 1, 1, 1, 1, 1, 1', 'N': 8, 'k': 0}}
    cases['S13'] = {'module': 'fft', 'gen': 'bitrev', 'seed': 1}
    cases['S14'] = {'input': '1,2j,-1'}
    cases['S15'] = {'viewport': [1366, 768]}

    # ---------------- 保护：已通过独立验收的功能 ----------------
    cases['PROTECT_FFT'] = {'Ns': [4, 8, 16, 32]}       # DIT/DIF 每级蝶形与 NumPy 逐级对照（输入与验收相同的复数模式）
    (HERE / 'cases.json').write_text(json.dumps(cases, ensure_ascii=False, indent=1), encoding='utf-8')
    print('cases.json 已生成，随机种子', RANDOM_SEED)


if __name__ == '__main__':
    main()
