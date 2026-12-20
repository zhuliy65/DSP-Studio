# -*- coding: utf-8 -*-
"""
DSP Studio 独立验证 · 参考实现（Python + NumPy，不依赖 SciPy）

原则：
  * 本文件里的每个函数都按教师课件记号从定义出发自写，没有参考、也没有读取 src/ 下的 JS 实现；
  * 期望值只来自这里的定义式 / 闭式解 / 知识库已核验的题目数值，绝不抄被测实现的输出；
  * 记号：W_N = e^{-j2π/N}；DFT X(k)=Σ x(n) W_N^{nk}；IDFT 带 1/N、用 W_N^{-nk}；
    FIR 的 N 是长度（阶数 N-1），α=(N-1)/2，窗函数分母一律 N-1；
    IIR 巴特沃思、冲激响应不变、双线性变换、频率变换均按课件 4.3–4.6 口径。
"""
import math
import cmath
import numpy as np

PI = math.pi


# ----------------------------------------------------------------------------
# 0. 小工具
# ----------------------------------------------------------------------------
def W(N, p):
    """旋转因子 W_N^p = e^{-j2πp/N}；先对 p 取模 N，减少大指数的舍入误差。"""
    p = p % N
    return cmath.exp(-2j * PI * p / N)


def is_pow2(N):
    return isinstance(N, int) and N >= 2 and (N & (N - 1)) == 0


def polymul(a, b):
    """多项式相乘（系数按同一方向排列即可），直接双重循环。"""
    a = list(a)
    b = list(b)
    out = [0j] * (len(a) + len(b) - 1)
    for i, ai in enumerate(a):
        for j, bj in enumerate(b):
            out[i + j] += ai * bj
    return np.array(out, dtype=complex)


def poly_from_roots(roots):
    """由根构造首一多项式（降幂）：Π(x - r_i)。"""
    c = np.array([1.0 + 0j])
    for r in roots:
        c = polymul(c, [1.0, -r])
    return c


def polyval_desc(c, x):
    """降幂系数多项式求值（霍纳法）。"""
    x = np.asarray(x, dtype=complex)
    y = np.zeros_like(x)
    for ci in c:
        y = y * x + ci
    return y


# ----------------------------------------------------------------------------
# 1. DFT / IDFT / DFT 矩阵 / 谱线频率
# ----------------------------------------------------------------------------
def dft(x, N):
    """X(k)=Σ_{n=0}^{L-1} x(n) W_N^{nk}，k=0..N-1。
    长度 L<N 等价于补零；L>N 时对全部样本求和（等于按 N 折叠后的 DFT）。"""
    x = np.asarray(x, dtype=complex)
    X = np.zeros(N, dtype=complex)
    for k in range(N):
        s = 0j
        for n in range(len(x)):
            s += x[n] * W(N, n * k)
        X[k] = s
    return X


def idft(X, N):
    """x(n)=(1/N) Σ_k X(k) W_N^{-nk}，n=0..N-1（长度不足 N 时按补零理解）。"""
    X = np.asarray(X, dtype=complex)
    x = np.zeros(N, dtype=complex)
    for n in range(N):
        s = 0j
        for k in range(len(X)):
            s += X[k] * W(N, -n * k)
        x[n] = s / N
    return x


def dft_terms(x, N, k):
    """逐项展开：每项的指数 nk mod N、乘积 x(n)W_N^{nk}，以及总和。"""
    x = np.asarray(x, dtype=complex)
    exps = [(n * k) % N for n in range(len(x))]
    prods = np.array([x[n] * W(N, n * k) for n in range(len(x))], dtype=complex)
    return exps, prods, prods.sum() if len(prods) else 0j


def dft_matrix(N):
    exps = [[(n * k) % N for n in range(N)] for k in range(N)]
    Wm = np.array([[W(N, n * k) for n in range(N)] for k in range(N)], dtype=complex)
    return exps, Wm


def bin_freq(k, N, fs):
    """第 k 根谱线：f=k·fs/N；k>N/2 时带符号频率为 (k-N)fs/N；ω=2πk/N。"""
    f = k * fs / N
    signed = (k - N) * fs / N if k > N / 2 else f
    return dict(f=f, signed=signed, omega=2 * PI * k / N,
                isDC=(k % N == 0), isNyquist=(N % 2 == 0 and k == N // 2))


# ----------------------------------------------------------------------------
# 2. 线性卷积 / 循环卷积
# ----------------------------------------------------------------------------
def linconv(x, h, nx0=0, nh0=0):
    """y(n)=Σ_m x(m)h(n-m)，按定义双重循环；起点 = nx0+nh0，长度 L1+L2-1（不裁零）。"""
    x = list(x)
    h = list(h)
    L = len(x) + len(h) - 1
    y = [0.0] * L
    for i, xi in enumerate(x):
        for j, hj in enumerate(h):
            y[i + j] += xi * hj
    return np.array(y), nx0 + nh0


def linconv_steps(x, h, nx0=0, nh0=0):
    """每个输出点 n 的求和值与 m 的重叠区间 [m1,m2]（两序列支撑区间的交集）。"""
    y, n0 = linconv(x, h, nx0, nh0)
    Lx, Lh = len(x), len(h)
    sums, ranges = [], []
    for idx in range(len(y)):
        n = n0 + idx
        m1 = max(nx0, n - (nh0 + Lh - 1))
        m2 = min(nx0 + Lx - 1, n - nh0)
        s = 0.0
        for m in range(m1, m2 + 1):
            s += x[m - nx0] * h[n - m - nh0]
        sums.append(s)
        ranges.append([m1, m2])
    return n0, np.array(sums), ranges


def circconv_def(x, h, N):
    """定义式：y_c(n)=Σ_{m=0}^{N-1} x(m) h((n-m))_N。"""
    xp = np.zeros(N, dtype=complex)
    hp = np.zeros(N, dtype=complex)
    xp[:len(x)] = x
    hp[:len(h)] = h
    y = np.zeros(N, dtype=complex)
    for n in range(N):
        for m in range(N):
            y[n] += xp[m] * hp[(n - m) % N]
    return y


def circconv_fold(x, h, N):
    """线性卷积按 N 折叠：y_c(n)=Σ_r y(n+rN)。"""
    ylin, _ = linconv(np.asarray(x, dtype=complex), np.asarray(h, dtype=complex))
    y = np.zeros(N, dtype=complex)
    for i, v in enumerate(ylin):
        y[i % N] += v
    return y, ylin


def circconv_dft(x, h, N):
    return idft(dft(x, N) * dft(h, N), N)


def alias_positions(L1, L2, N):
    """发生混叠相加的位置：存在 r≥1 使 n+rN ≤ L1+L2-2。"""
    Ly = L1 + L2 - 1
    return [n for n in range(N) if n + N <= Ly - 1]


# ----------------------------------------------------------------------------
# 3. FFT（课程流图：DIT 输入倒位序；DIF 输出倒位序）
# ----------------------------------------------------------------------------
def bitrev(i, M):
    r = 0
    for _ in range(M):
        r = (r << 1) | (i & 1)
        i >>= 1
    return r


def bitrev_order(N):
    M = int(round(math.log2(N)))
    return [bitrev(i, M) for i in range(N)]


def fft_dit_trace(x, N, inverse=False):
    """按时间抽取：第 m 级跨距 2^{m-1}，p=J·2^{M-m}；上=a+W^p b，下=a-W^p b。
    inverse=True 时用 W^{-p}（IFFT 改流图，最后另乘 1/N）。
    返回 order、各级存储位置上的值 stages[0..M]、自然序输出、蝶形列表。"""
    M = int(round(math.log2(N)))
    order = bitrev_order(N)
    xp = np.zeros(N, dtype=complex)
    xp[:len(x)] = x
    cur = xp[order].copy()
    stages = [cur.copy()]
    bfs = []
    for m in range(1, M + 1):
        span = 2 ** (m - 1)
        new = cur.copy()
        for g in range(0, N, 2 ** m):
            for J in range(span):
                top, bot = g + J, g + J + span
                p = J * 2 ** (M - m)
                w = W(N, -p if inverse else p)
                a, b = cur[top], cur[bot]
                new[top] = a + w * b
                new[bot] = a - w * b
                bfs.append((m, top, bot, p))
        cur = new
        stages.append(cur.copy())
    return order, stages, cur.copy(), bfs


def fft_dif_trace(x, N, inverse=False):
    """按频率抽取：第 m 级跨距 N/2^m，p=J·2^{m-1}；上=a+b，下=(a-b)W^p；输出倒位序。"""
    M = int(round(math.log2(N)))
    order = bitrev_order(N)
    cur = np.zeros(N, dtype=complex)
    cur[:len(x)] = x
    stages = [cur.copy()]
    bfs = []
    for m in range(1, M + 1):
        span = N // 2 ** m
        new = cur.copy()
        for g in range(0, N, 2 * span):
            for J in range(span):
                top, bot = g + J, g + J + span
                p = J * 2 ** (m - 1)
                w = W(N, -p if inverse else p)
                a, b = cur[top], cur[bot]
                new[top] = a + b
                new[bot] = (a - b) * w
                bfs.append((m, top, bot, p))
        cur = new
        stages.append(cur.copy())
    Xbr = cur.copy()
    X = np.zeros(N, dtype=complex)
    for i in range(N):
        X[order[i]] = Xbr[i]          # Xbr[i] = X(bitrev(i))
    return order, stages, X, Xbr, bfs


def ifft_conj(X, N):
    """共轭法：x = (1/N)·conj(FFT(conj X))。这里的 FFT 用自写 DIT。"""
    _, _, Y, _ = fft_dit_trace(np.conj(np.asarray(X, dtype=complex)), N)
    return np.conj(Y) / N


def opcounts(N):
    M = int(round(math.log2(N)))
    return dict(N=N, M=M, butterfliesPerStage=N // 2, totalButterflies=N // 2 * M,
                dftMul=N * N, dftAdd=N * (N - 1), fftMul=N // 2 * M, fftAdd=N * M)


# ----------------------------------------------------------------------------
# 4. 重叠相加 / 重叠保留
# ----------------------------------------------------------------------------
def ola(x, h, L, N):
    """重叠相加：第 k 段 x[kL : kL+L] 补零到 N，与 h 做 N 点循环卷积，
    再 y[kL+i] += circ[i]，最后截取前 len(x)+M-1 点（N<L+M-1 时结果按此定义计算，会混叠）。"""
    M = len(h)
    nb = -(-len(x) // L)
    Ly = len(x) + M - 1
    y = np.zeros(Ly + N + L, dtype=float)
    blocks = []
    for k in range(nb):
        seg = list(x[k * L:(k + 1) * L])
        c = circconv_def(seg, h, N).real
        blocks.append(dict(start=k * L, circ=c))
        y[k * L:k * L + N] += c
    return dict(y=y[:Ly], valid=(N >= L + M - 1), numBlocks=nb, blocks=blocks)


def ols(x, h, N):
    """重叠保留：输入流 = (M-1) 个零 + x + 尾部补零；第 k 段取 [kS, kS+N)，S=N-M+1；
    每段 N 点循环卷积后丢弃前 M-1 点。"""
    M = len(h)
    S = N - M + 1
    Ly = len(x) + M - 1
    nb = -(-Ly // S)
    stream = [0.0] * (M - 1) + list(x) + [0.0] * (nb * S + N)
    blocks, y = [], []
    for k in range(nb):
        inp = np.array(stream[k * S:k * S + N], dtype=float)
        c = circconv_def(inp, h, N).real
        kept = c[M - 1:]
        blocks.append(dict(inStart=k * S, input=inp, circ=c, kept=kept))
        y.extend(kept)
    return dict(y=np.array(y[:Ly]), numBlocks=nb, S=S, blocks=blocks)


# ----------------------------------------------------------------------------
# 5. 窗函数与凯塞公式
# ----------------------------------------------------------------------------
def bessel_i0(x):
    """零阶第一类修正贝塞尔函数 I0(x)=Σ_k [(x/2)^k / k!]^2，级数求到相对 1e-17。"""
    x = float(x)
    term, s, k = 1.0, 1.0, 0
    while True:
        k += 1
        term *= (x / 2.0 / k) ** 2
        s += term
        if term < 1e-17 * s:
            break
    return s


def window(wtype, N, beta=None):
    """课件窗函数定义（分母 N-1）；N=1 时 w=[1]；N<1 或未知类型抛异常。"""
    if N < 1:
        raise ValueError('N<1')
    if N == 1:
        return np.array([1.0])
    n = np.arange(N, dtype=float)
    D = N - 1.0
    if wtype == 'rect':
        return np.ones(N)
    if wtype == 'hann':
        return 0.5 - 0.5 * np.cos(2 * PI * n / D)
    if wtype == 'hamming':
        return 0.54 - 0.46 * np.cos(2 * PI * n / D)
    if wtype == 'blackman':
        return 0.42 - 0.5 * np.cos(2 * PI * n / D) + 0.08 * np.cos(4 * PI * n / D)
    if wtype == 'kaiser':
        b = float(beta)
        i0b = bessel_i0(b)
        out = []
        for ni in n:
            t = 1.0 - (1.0 - 2.0 * ni / D) ** 2
            out.append(bessel_i0(b * math.sqrt(max(t, 0.0))) / i0b)
        return np.array(out)
    raise ValueError('unknown window')


def kaiser_beta(As):
    """课件分段公式：As>50: 0.1102(As-8.7)；21≤As≤50: 0.5842(As-21)^0.4+0.07886(As-21)；As<21: 0。"""
    if As > 50:
        return 0.1102 * (As - 8.7)
    if As >= 21:
        return 0.5842 * (As - 21) ** 0.4 + 0.07886 * (As - 21)
    return 0.0


def kaiser_length(As, dw):
    """N=(As-7.95)/(2.285Δω)+1（未取整）。"""
    return (As - 7.95) / (2.285 * dw) + 1


# ----------------------------------------------------------------------------
# 6. FIR 窗函数法
# ----------------------------------------------------------------------------
def fir_ideal(ftype, N, wc):
    """理想响应截断 h_d(n)，m=n-α，α=(N-1)/2；中心点（N 奇时 m=0）取极限。
    低通 sin(ωc m)/(πm)；高通 [sin(πm)-sin(ωc m)]/(πm)；
    带通 [sin(ω2 m)-sin(ω1 m)]/(πm)；带阻 [sin(πm)-sin(ω2 m)+sin(ω1 m)]/(πm)。"""
    alpha = (N - 1) / 2.0
    hd = np.zeros(N)
    for n in range(N):
        m = n - alpha
        if abs(m) < 1e-12:
            if ftype == 'lowpass':
                v = wc / PI
            elif ftype == 'highpass':
                v = 1 - wc / PI
            elif ftype == 'bandpass':
                v = (wc[1] - wc[0]) / PI
            else:
                v = 1 - (wc[1] - wc[0]) / PI
        else:
            if ftype == 'lowpass':
                v = math.sin(wc * m) / (PI * m)
            elif ftype == 'highpass':
                v = (math.sin(PI * m) - math.sin(wc * m)) / (PI * m)
            elif ftype == 'bandpass':
                v = (math.sin(wc[1] * m) - math.sin(wc[0] * m)) / (PI * m)
            else:
                v = (math.sin(PI * m) - math.sin(wc[1] * m) + math.sin(wc[0] * m)) / (PI * m)
        hd[n] = v
    return hd


def lp_type_of(h, tol=1e-12):
    """由对称性判断线性相位类型：偶对称 N 奇 I、N 偶 II；奇对称 N 奇 III、N 偶 IV。"""
    h = np.asarray(h, dtype=float)
    N = len(h)
    sc = max(1.0, np.max(np.abs(h)))
    if np.max(np.abs(h - h[::-1])) <= tol * sc:
        return 'I' if N % 2 else 'II'
    if np.max(np.abs(h + h[::-1])) <= tol * sc:
        return 'III' if N % 2 else 'IV'
    return None


def fir_design(ftype, win, N, wc, beta=None):
    hd = fir_ideal(ftype, N, wc)
    w = window(win, N, beta)
    h = hd * w
    return h, hd, lp_type_of(h)


def fir_cutoff(ftype, e):
    """截止取过渡带中点。"""
    if ftype in ('lowpass', 'highpass'):
        return (e['wp'] + e['ws']) / 2
    if ftype == 'bandpass':
        return [(e['ws1'] + e['wp1']) / 2, (e['wp2'] + e['ws2']) / 2]
    return [(e['wp1'] + e['ws1']) / 2, (e['ws2'] + e['wp2']) / 2]


def bands(ftype, e):
    """返回 (通带区间列表, 阻带区间列表)，单位 rad，范围 [0, π]。"""
    if ftype == 'lowpass':
        return [(0.0, e['wp'])], [(e['ws'], PI)]
    if ftype == 'highpass':
        return [(e['wp'], PI)], [(0.0, e['ws'])]
    if ftype == 'bandpass':
        return [(e['wp1'], e['wp2'])], [(0.0, e['ws1']), (e['ws2'], PI)]
    return [(0.0, e['wp1']), (e['wp2'], PI)], [(e['ws1'], e['ws2'])]


def _golden_max(f, a, b, tol=1e-13):
    """在 [a,b] 上用黄金分割求单峰函数的最大值（返回最大函数值）。"""
    g = (math.sqrt(5) - 1) / 2
    c = b - g * (b - a)
    d = a + g * (b - a)
    fc, fd = f(c), f(d)
    best = max(f(a), f(b), fc, fd)
    while b - a > tol * max(1.0, abs(a) + abs(b)):
        if fc > fd:
            b, d, fd = d, c, fc
            c = b - g * (b - a)
            fc = f(c)
        else:
            a, c, fc = c, d, fd
            d = a + g * (b - a)
            fd = f(d)
        best = max(best, fc, fd)
    return best


def band_extreme(fun_vec, fun_scalar, a, b, find_max=True, ngrid=4001, ncand=12):
    """在区间 [a,b] 上求 fun 的最大值（或最小值）：细网格初搜 + 对候选局部极值黄金分割细化。"""
    xs = np.linspace(a, b, ngrid)
    ys = fun_vec(xs)
    sgn = 1.0 if find_max else -1.0
    zs = sgn * ys
    n = len(xs)
    cand = []
    for i in range(n):
        left = zs[i - 1] if i > 0 else -np.inf
        right = zs[i + 1] if i < n - 1 else -np.inf
        if zs[i] >= left and zs[i] >= right:
            cand.append(i)
    cand.sort(key=lambda i: -zs[i])
    best = zs.max()
    for i in cand[:ncand]:
        lo = xs[max(i - 1, 0)]
        hi = xs[min(i + 1, n - 1)]
        v = _golden_max(lambda t: sgn * fun_scalar(t), lo, hi)
        best = max(best, v)
    return sgn * best


def fir_mag_vec(h):
    h = np.asarray(h, dtype=float)
    n = np.arange(len(h))

    def fv(ws):
        ws = np.atleast_1d(ws)
        return np.abs(np.exp(-1j * np.outer(ws, n)) @ h)

    def fs(w):
        return float(abs(np.sum(h * np.exp(-1j * w * n))))
    return fv, fs


def fir_measure(h, ftype, edges):
    """阻带最小衰减 stopAtt=-20lg max_{阻带}|H|，通带最大衰减 passLoss=-20lg min_{通带}|H|（绝对，不归一化）。"""
    fv, fs = fir_mag_vec(h)
    pb, sb = bands(ftype, edges)
    smax = max(band_extreme(fv, fs, a, b, True) for a, b in sb)
    pmin = min(band_extreme(fv, fs, a, b, False) for a, b in pb)
    stop = -20 * math.log10(smax) if smax > 0 else math.inf
    pl = -20 * math.log10(pmin) if pmin > 0 else math.inf
    return dict(stopAtt=stop, passLoss=pl)


# 课件窗函数表：(名称, 阻带最小衰减 dB, 过渡带系数 k，Δω ≈ kπ/N)
WIN_TABLE = [('rect', 21, 1.8), ('hann', 44, 6.2), ('hamming', 53, 6.6), ('blackman', 74, 11.0)]


def fir_transition(ftype, e):
    if ftype in ('lowpass', 'highpass'):
        return abs(e['ws'] - e['wp'])
    if ftype == 'bandpass':
        return min(e['wp1'] - e['ws1'], e['ws2'] - e['wp2'])
    return min(e['ws1'] - e['wp1'], e['wp2'] - e['ws2'])


def fir_table(ftype, e, As, win=None):
    """查表估算：选满足 As 的第一个窗（过渡带最窄），N=ceil(kπ/Δω)；高通/带阻取奇数。
    ceil 前减 1e-9，避免 6.6π/0.2π 这类整数被浮点误差推高一档。"""
    if win is None:
        win = None
        for name, a, k in WIN_TABLE:
            if a >= As:
                win = name
                break
    k = dict((nm, kk) for nm, _, kk in WIN_TABLE).get(win)
    N = None
    if k is not None:
        N = int(math.ceil(k * PI / fir_transition(ftype, e) - 1e-9))
        if ftype in ('highpass', 'bandstop') and N % 2 == 0:
            N += 1
    return win, N


def fir_minlen(ftype, win, e, As, beta=None, Nmax=400):
    """严格达标最短长度：从最短长度开始逐个实测（高通/带阻只试奇数长度），第一个 stopAtt≥As 的长度。
    汉宁/布莱克曼窗在 N≤2 时整窗为 0，h≡0 是退化滤波器（阻带“无穷衰减”但不是滤波器），跳过。"""
    wc = fir_cutoff(ftype, e)
    odd_only = ftype in ('highpass', 'bandstop')
    N = 1
    while N <= Nmax:
        if (not odd_only) or N % 2 == 1:
            h, _, _ = fir_design(ftype, win, N, wc, beta)
            if np.max(np.abs(h)) < 1e-12:
                N += 1
                continue
            m = fir_measure(h, ftype, e)
            if m['stopAtt'] >= As:
                return N, m['stopAtt']
        N += 1
    return None, None


# ----------------------------------------------------------------------------
# 7. 巴特沃思模拟滤波器与频率变换
# ----------------------------------------------------------------------------
def butter_order(Wp, Ws, Ap, As):
    ep = 10 ** (0.1 * Ap) - 1
    es = 10 ** (0.1 * As) - 1
    Nexact = math.log10(es / ep) / (2 * math.log10(Ws / Wp))
    N = int(math.ceil(Nexact - 1e-9))
    return dict(Nexact=Nexact, N=N, ep=ep, es=es,
                WcPass=Wp * ep ** (-1.0 / (2 * N)), WcStop=Ws * es ** (-1.0 / (2 * N)))


def butter_poles(N):
    """p_k = e^{j(π/2 + (2k+1)π/(2N))}，k=0..N-1（归一化 Ωc=1 的左半平面极点）。"""
    return np.array([cmath.exp(1j * (PI / 2 + (2 * k + 1) * PI / (2 * N))) for k in range(N)])


def analog_spec(ftype, ed, Ap, As):
    """模拟指标 → 归一化低通指标 λs（λp=1），带通/带阻先做几何对称调整（改更严格的那个边缘）。
    ed: lowpass/highpass 用 Wp,Ws；bandpass/bandstop 用 Wp1,Wp2,Ws1,Ws2。"""
    out = dict(ftype=ftype)
    if ftype == 'lowpass':
        out.update(Wp=ed['Wp'], Ws=ed['Ws'], lambdaS=ed['Ws'] / ed['Wp'])
    elif ftype == 'highpass':
        out.update(Wp=ed['Wp'], Ws=ed['Ws'], lambdaS=ed['Wp'] / ed['Ws'])
    elif ftype == 'bandpass':
        p1, p2, s1, s2 = ed['Wp1'], ed['Wp2'], ed['Ws1'], ed['Ws2']
        W0sq = p1 * p2
        B = p2 - p1
        if abs(s1 * s2 - W0sq) > 1e-12 * W0sq:
            s1c = W0sq / s2
            if s1c > s1:
                s1 = s1c          # Ωs1 的对称点更靠近通带 → 改 Ωs1
            else:
                s2 = W0sq / s1    # 否则改 Ωs2
        out.update(W0sq=W0sq, B=B, Wp1=p1, Wp2=p2, Ws1=s1, Ws2=s2, lambdaS=(s2 - s1) / B)
    elif ftype == 'bandstop':
        p1, p2, s1, s2 = ed['Wp1'], ed['Wp2'], ed['Ws1'], ed['Ws2']
        W0sq = s1 * s2
        if abs(p1 * p2 - W0sq) > 1e-12 * W0sq:
            p1c = W0sq / p2
            if p1c > p1:
                p1 = p1c          # 改 Ωp1（向阻带靠拢，更严格）
            else:
                p2 = W0sq / p1    # 否则改 Ωp2
        B = p2 - p1
        out.update(W0sq=W0sq, B=B, Wp1=p1, Wp2=p2, Ws1=s1, Ws2=s2, lambdaS=B / (s2 - s1))
    else:
        raise ValueError('ftype')
    ep = 10 ** (0.1 * Ap) - 1
    es = 10 ** (0.1 * As) - 1
    lam = out['lambdaS']
    Nexact = math.log10(es / ep) / (2 * math.log10(lam))
    N = int(math.ceil(Nexact - 1e-9))
    lcp = ep ** (-1.0 / (2 * N))
    lcs = lam * es ** (-1.0 / (2 * N))
    out.update(Nexact=Nexact, N=N, lcPass=lcp, lcStop=lcs)
    return out


def analog_zpk(spec, lc):
    """按课件频率变换由归一化原型（截止 λc）得到模拟滤波器 zpk。
    原型 H(p)=λc^N/Π(p-λc p_k)。
      低通 p=s/Ωp：极点 Ωp λc p_k，增益 (Ωp λc)^N；
      高通 p=Ωp/s：极点 Ωp/(λc p_k)，N 个零点在 0，增益 1（因 Π(-p_k)=1）；
      带通 p=(s²+Ω0²)/(Bs)：每个 q=λc p_k 给出 s²-qBs+Ω0²=0 的两根，N 个零点在 0，增益 (λc B)^N；
      带阻 p=Bs/(s²+Ω0²)：s²-(B/q)s+Ω0²=0 的两根，零点 ±jΩ0 各 N 个，增益 1。"""
    N = spec['N']
    pk = butter_poles(N)
    ft = spec['ftype']
    if ft == 'lowpass':
        Wp = spec['Wp']
        return [], list(Wp * lc * pk), (Wp * lc) ** N
    if ft == 'highpass':
        Wp = spec['Wp']
        return [0j] * N, list(Wp / (lc * pk)), 1.0
    B, W0sq = spec['B'], spec['W0sq']
    poles = []
    if ft == 'bandpass':
        for q in lc * pk:
            b = -q * B
            d = cmath.sqrt(b * b - 4 * W0sq)
            poles += [(-b + d) / 2, (-b - d) / 2]
        return [0j] * N, poles, (lc * B) ** N
    for q in lc * pk:
        b = -B / q
        d = cmath.sqrt(b * b - 4 * W0sq)
        poles += [(-b + d) / 2, (-b - d) / 2]
    W0 = math.sqrt(W0sq)
    return [1j * W0] * N + [-1j * W0] * N, poles, 1.0


def cutoff_lambda(spec, mode, value=None):
    """截止选择：pass/stop 为两端恰好满足的 λc；mid 取两者算术平均；
    custom：低通时 value 为模拟截止 Ωc（rad/s），λc=Ωc/Ωp；其余类型 value 直接是 λc（接口观察所得，见 README）。"""
    if mode == 'pass':
        return spec['lcPass']
    if mode == 'stop':
        return spec['lcStop']
    if mode == 'mid':
        return 0.5 * (spec['lcPass'] + spec['lcStop'])
    if mode == 'custom':
        if spec['ftype'] == 'lowpass':
            return value / spec['Wp']
        return value
    raise ValueError('cutoff')


def analog_eval(z, p, k, Omega):
    s = 1j * np.asarray(Omega, dtype=float)
    H = np.full(s.shape, k, dtype=complex)
    for zi in z:
        H = H * (s - zi)
    for pi_ in p:
        H = H / (s - pi_)
    return H


# ----------------------------------------------------------------------------
# 8. 模拟 → 数字：冲激响应不变、双线性变换
# ----------------------------------------------------------------------------
def impinv_zpk(z, p, k, T):
    """冲激响应不变：H_a(s)=Σ A_i/(s-s_i)（单极点，严格真分式），
    A_i = k Π_j(s_i - z_j) / Π_{l≠i}(s_i - s_l)；H(z)=T Σ A_i/(1-e^{s_i T} z^{-1})。
    返回 b、a（z^{-1} 升幂，a0=1）。"""
    if len(z) >= len(p):
        raise ValueError('impinv 要求严格真分式')
    A = []
    for i, si in enumerate(p):
        num = k
        for zj in z:
            num *= (si - zj)
        den = 1.0 + 0j
        for l, sl in enumerate(p):
            if l != i:
                den *= (si - sl)
        A.append(num / den)
    zp = [cmath.exp(si * T) for si in p]
    a = np.array([1.0 + 0j])
    for zi in zp:
        a = polymul(a, [1.0, -zi])
    b = np.zeros(len(p), dtype=complex)
    for i in range(len(p)):
        term = np.array([T * A[i]])
        for l, zl in enumerate(zp):
            if l != i:
                term = polymul(term, [1.0, -zl])
        b[:len(term)] += term
    return b.real, a.real


def bilinear_zpk(z, p, k, T):
    """双线性：直接把 s=c(1-w)/(1+w)（c=2/T，w=z^{-1}）代入 k Π(s-z_i)/Π(s-p_i)，
    分子分母同乘 (1+w)^D（D=max(#零点,#极点)），得到 w 的多项式（升幂），再归一化 a0=1。"""
    c = 2.0 / T
    D = max(len(z), len(p))
    num = np.array([k + 0j])
    for zi in z:
        num = polymul(num, [c - zi, -c - zi])
    for _ in range(D - len(z)):
        num = polymul(num, [1.0, 1.0])
    den = np.array([1.0 + 0j])
    for pi_ in p:
        den = polymul(den, [c - pi_, -c - pi_])
    for _ in range(D - len(p)):
        den = polymul(den, [1.0, 1.0])
    a0 = den[0]
    return (num / a0).real, (den / a0).real


def freqz(b, a, w):
    w = np.asarray(w, dtype=float)
    b = np.asarray(b, dtype=complex)
    a = np.asarray(a, dtype=complex)
    E = lambda c: np.exp(-1j * np.outer(w, np.arange(len(c)))) @ c
    return E(b) / E(a)


def group_delay(b, a, w):
    """群延迟解析式：τ(ω)=Re[Σ n b_n e^{-jωn}/B] - Re[Σ n a_n e^{-jωn}/A]。"""
    w = np.asarray(w, dtype=float)

    def gd1(c):
        c = np.asarray(c, dtype=complex)
        n = np.arange(len(c))
        E = np.exp(-1j * np.outer(w, n))
        return np.real((E @ (n * c)) / (E @ c))
    return gd1(b) - gd1(a)


def group_delay_numeric(b, a, w, h=1e-5):
    """数值导数（展开相位的中心差分）：τ ≈ -[θ(ω+h)-θ(ω-h)]/(2h)。"""
    w = np.asarray(w, dtype=float)
    Hp = freqz(b, a, w + h)
    Hm = freqz(b, a, w - h)
    dphi = np.angle(Hp / Hm)       # 小步长内相位差，等价于展开后相减
    return -dphi / (2 * h)


def iir_design(method, ftype, T, Ap, As, wd, cutoff, cutoffValue=None):
    """数字 IIR 设计（参考实现）。wd: 数字边缘 {wp,ws} 或 {wp1,wp2,ws1,ws2}。
    冲激响应不变：Ω=ω/T；双线性：Ω=(2/T)tan(ω/2)。"""
    if method == 'impinv' and ftype in ('highpass', 'bandstop'):
        raise ValueError('impinv 不能设计高通/带阻')
    conv = (lambda w: w / T) if method == 'impinv' else (lambda w: 2.0 / T * math.tan(w / 2))
    if ftype in ('lowpass', 'highpass'):
        ed = dict(Wp=conv(wd['wp']), Ws=conv(wd['ws']))
    else:
        ed = dict(Wp1=conv(wd['wp1']), Wp2=conv(wd['wp2']), Ws1=conv(wd['ws1']), Ws2=conv(wd['ws2']))
    spec = analog_spec(ftype, ed, Ap, As)
    lc = cutoff_lambda(spec, cutoff, cutoffValue)
    z, p, k = analog_zpk(spec, lc)
    if method == 'impinv':
        b, a = impinv_zpk(z, p, k, T)
    else:
        b, a = bilinear_zpk(z, p, k, T)
    meas = iir_measure(b, a, ftype, wd)
    WcRange = None
    if ftype == 'lowpass':
        WcRange = [spec['Wp'] * spec['lcPass'], spec['Wp'] * spec['lcStop']]
    return dict(b=b, a=a, N=spec['N'], Nexact=spec['Nexact'], meas=meas, spec=spec, lc=lc,
                z=z, p=p, k=k, WcRange=WcRange, lcRange=[spec['lcPass'], spec['lcStop']])


def iir_measure(b, a, ftype, wd):
    """数字滤波器实测：通带最大衰减/阻带最小衰减（以单位增益为 0 dB），
    以及相对值（以通带内实际最大增益为参考）。"""
    def fv(ws):
        return np.abs(freqz(b, a, np.atleast_1d(ws)))

    def fs(w):
        return float(np.abs(freqz(b, a, [w]))[0])
    pb, sb = bands(ftype, wd)
    pmin = min(band_extreme(fv, fs, lo, hi, False) for lo, hi in pb)
    pmax = max(band_extreme(fv, fs, lo, hi, True) for lo, hi in pb)
    smax = max(band_extreme(fv, fs, lo, hi, True) for lo, hi in sb)
    dB = lambda v: 20 * math.log10(v)
    return dict(passLoss=-dB(pmin), stopAtt=-dB(smax),
                passLossRel=dB(pmax) - dB(pmin), stopAttRel=dB(pmax) - dB(smax))


# ----------------------------------------------------------------------------
# 9. Z 变换：ROC 选项与逆变换（数值围线积分，与部分分式无关）
# ----------------------------------------------------------------------------
def zroc_options(zeros, poles, tol=1e-9):
    """收敛域按 |极点| 分界由内到外排列；z=0 处的极点不形成新的分界。"""
    mags = sorted(abs(p) for p in poles if abs(p) > tol)
    bnd = []
    for m in mags:
        if not bnd or abs(m - bnd[-1]) > tol * max(1.0, m):
            bnd.append(m)
    edges = [0.0] + bnd + [math.inf]
    opts = []
    for i in range(len(edges) - 1):
        inner, outer = edges[i], edges[i + 1]
        if inner == 0.0 and outer == math.inf:
            kind = 'finite'
        elif inner == 0.0:
            kind = 'left'
        elif outer == math.inf:
            kind = 'right'
        else:
            kind = 'two-sided'
        causal = (outer == math.inf) and (len(zeros) <= len(poles))
        stable = inner < 1.0 < outer
        opts.append(dict(inner=inner, outer=outer, kind=kind, causal=causal, stable=stable))
    return opts


def zeval(zeros, poles, K, zz):
    zz = np.asarray(zz, dtype=complex)
    H = np.full(zz.shape, K, dtype=complex)
    for q in zeros:
        H = H * (zz - q)
    for p in poles:
        H = H / (zz - p)
    return H


def zinv_contour(zeros, poles, K, inner, outer, n1, n2, M=1 << 15):
    """h(n) = (1/2πj)∮ H(z) z^{n-1} dz，围线取 ROC 内的圆 |z|=r；用 M 点梯形公式
    （周期解析函数指数收敛）。r：两端有限取几何平均；左边取 outer/1.5；右边取 1.5·inner；全平面取 1。"""
    if inner == 0.0 and outer == math.inf:
        r = 1.0
    elif inner == 0.0:
        r = outer / 1.5
    elif outer == math.inf:
        r = inner * 1.5
    else:
        r = math.sqrt(inner * outer)
    th = 2 * PI * np.arange(M) / M
    zz = r * np.exp(1j * th)
    Hz = zeval(zeros, poles, K, zz)
    out = []
    for n in range(n1, n2 + 1):
        out.append(np.mean(Hz * zz ** n))
    return np.array(out)


# ----------------------------------------------------------------------------
# 10. 频谱泄漏
# ----------------------------------------------------------------------------
def leakage(tones, fs, L, N, win='rect', beta=None):
    w = window(win, L, beta)
    n = np.arange(L)
    x = np.zeros(L)
    for t in tones:
        x += t['A'] * np.cos(2 * PI * t['f'] * n / fs + t.get('phi', 0.0))
    x = x * w
    X = dft(x, N)
    f0 = tones[0]['f']
    k0 = f0 * N / fs
    kNear = int(math.floor(k0 + 0.5))
    cyc = f0 * L / fs
    fa = abs(f0 - fs * round(f0 / fs))
    info = dict(F=fs / N, Tp=L / fs, resolution=fs / L, k0=k0, kNear=kNear, fNear=kNear * fs / N,
                offset=k0 - kNear, cyclesInWindow=cyc,
                integerCycles=abs(cyc - round(cyc)) < 1e-9, onBin=abs(k0 - round(k0)) < 1e-9,
                aliasFreq=fa)
    return info, x, X


# ----------------------------------------------------------------------------
# 11. 序列运算
# ----------------------------------------------------------------------------
def seq_ops(x, n0, m, Nper, r1, r2):
    L = len(x)
    rev = list(x)[::-1]
    flip = dict(n0=-(n0 + L - 1), x=rev)
    shift = dict(n0=n0 + m, x=list(x))
    flipShift = dict(n0=m - (n0 + L - 1), x=rev)
    ns = list(range(r1, r2 + 1))
    per = []
    for n in ns:
        s = 0.0
        for idx, v in enumerate(x):
            nn = n0 + idx                    # x(nn) 对 n 有贡献 ⇔ nn ≡ n (mod Nper)
            if (nn - n) % Nper == 0:
                s += v
        per.append(s)
    return dict(flip=flip, shift=shift, flipShift=flipShift, periodic=dict(n=ns, x=per))


# ----------------------------------------------------------------------------
# 12. 多项式求根（与顺序无关的比较由调用方完成）
# ----------------------------------------------------------------------------
def roots_desc(p):
    """降幂系数求根：去掉首部零系数后用 numpy.roots（伴随矩阵特征值），再做两步牛顿修正。"""
    p = np.asarray(p, dtype=complex)
    i = 0
    while i < len(p) and p[i] == 0:
        i += 1
    p = p[i:]
    if len(p) <= 1:
        return np.array([], dtype=complex)
    r = np.roots(p)
    dp = np.polyder(p)
    for _ in range(2):
        f = polyval_desc(p, r)
        d = polyval_desc(dp, r)
        ok = np.abs(d) > 1e-8
        r = np.where(ok, r - np.where(ok, f / np.where(ok, d, 1), 0), r)
    return r


def match_sets(a, b):
    """与顺序无关地配对两组复数（贪心最近邻），返回最大配对误差；个数不同返回 inf。"""
    a = list(np.asarray(a, dtype=complex))
    b = list(np.asarray(b, dtype=complex))
    if len(a) != len(b):
        return math.inf
    err = 0.0
    used = [False] * len(b)
    for x in a:
        best, bi = math.inf, -1
        for j, y in enumerate(b):
            if not used[j] and abs(x - y) < best:
                best, bi = abs(x - y), j
        used[bi] = True
        err = max(err, best)
    return err
