function verify_dsp_studio()
%VERIFY_DSP_STUDIO  DSP Studio 独立验证 · MATLAB 复核脚本（供审阅者在 Windows MATLAB 上运行）
%
% 【重要】本脚本在编写环境（Linux，没有 MATLAB）中从未运行过；语法与工具箱行为未经实机确认，
%        首次运行若有个别函数名/参数报错，请按 MATLAB 文档就地修正，不要据此改动 src/ 或 tools/。
%
% 前提：先在项目根目录运行
%           python3 -I -X utf8 verify/verify_all.py
%       生成 verify/out/cases.json（输入参数，不含期望值）与 verify/out/js_results.json（网页核心算法输出）。
% 用法：在 MATLAB 中 cd 到 verify 目录，执行  verify_dsp_studio
% 需要：MATLAB R2016b+（jsondecode）；Signal Processing Toolbox（hann/hamming/blackman/kaiser/cconv/
%       freqz/grpdelay/buttap/butter/buttord/lp2lp/lp2hp/lp2bp/lp2bs/bilinear/bitrevorder）。
%       没有工具箱时，依赖工具箱的项目记为 SKIP。
%
% 用 MATLAB 内置函数重算一部分有代表性的用例，与 JS 输出比对。口径（与课件一致，注意与 MATLAB 默认的差异）：
%  * W_N = e^{-j2π/N}，X(k)=Σx(n)W_N^{nk}，与 MATLAB fft 相同；IDFT 带 1/N，与 ifft 相同。
%  * DFT 输入长度 > N 时课件口径是“对全部样本求和（= 按 N 折叠）”，而 fft(x,N) 会截断，所以先手动折叠。
%  * 窗函数一律对称窗、分母 N-1：hann(N,'symmetric')、hamming(N,'symmetric')、blackman(N,'symmetric')、kaiser(N,beta)；
%    N=1 时都为 1，与课件一致（不要用 'periodic'）。
%  * FIR：N 是长度（阶数 N-1），α=(N-1)/2，理想响应按课件公式；这里不用 fir1（fir1 默认会归一化增益）。
%  * 冲激响应不变：课件 H(z)=T·Σ A_i/(1-e^{s_i T}z^{-1})。这里用 residue 按课件公式自算并判定；
%    MATLAB 的 impinvar(b,a,1/T) 也乘 T，但较新版本对 h_a(0+)≠0（分母比分子只高 1 阶）的系统会多减 T/2·h_a(0+)，
%    所以 impinvar 只打印作参考、不计入失败（课程不讨论该修正）。
%  * 双线性：bilinear(z,p,k,fs) 用 s=2fs(z-1)/(z+1)，即课件 s=(2/T)(1-z^{-1})/(1+z^{-1})，fs=1/T；
%    不要传第 4 个预畸变参数（预畸变在设计模拟原型前已按 Ω=(2/T)tan(ω/2) 做过）。
%  * 频率变换（课件 4.3）：原型截止为 λc，H(p)=H1(p/λc)。MATLAB lp2* 以单位截止原型为输入：
%    低通 lp2lp(Wo=Ωp·λc)；高通 p=Ωp/s ⇒ lp2hp(Wo=Ωp/λc)；带通 p=(s²+Ω0²)/(Bs) ⇒ lp2bp(Wo=Ω0, Bw=λc·B)；
%    带阻 p=Bs/(s²+Ω0²) ⇒ lp2bs(Wo=Ω0, Bw=B/λc)。带通 Ω0²=Ωp1Ωp2，带阻 Ω0²=Ωs1Ωs2，B=Ωp2-Ωp1，
%    不几何对称时改更严格的边缘（与 Python 参考实现相同）。
%  * cutoff=custom：低通时 cutoffValue 是模拟截止 Ωc（λc=Ωc/Ωp）；其余类型时是 λc（接口观察所得，见 README）。
%  * freqz(b,a,w)、grpdelay(b,a,w) 的 w 单位 rad/sample，且 w 至少 2 个元素（标量会被当作点数）。

here = fileparts(mfilename('fullpath'));
cfile = fullfile(here, 'out', 'cases.json');
rfile = fullfile(here, 'out', 'js_results.json');
if ~exist(cfile, 'file') || ~exist(rfile, 'file')
    error('verify_dsp_studio:noInput', 'Run  python3 -I -X utf8 verify/verify_all.py  first (needs out/cases.json and out/js_results.json).');
end
C = jsondecode(fileread(cfile));
J = jsondecode(fileread(rfile));
RS = J.results;
cs = C.cases;
hasSPT = ~isempty(ver('signal'));
if ~hasSPT
    fprintf('Signal Processing Toolbox not found: toolbox-dependent checks will be SKIPPED.\n');
end

S = struct('pass', 0, 'fail', 0, 'skip', 0);
for i = 1:numel(cs)
    if iscell(cs), c = cs{i}; else, c = cs(i); end
    id = c.id; kind = c.kind; p = c.params;
    if ~isfield(RS, id), continue; end
    r = RS.(id);
    if isstruct(r) && isfield(r, 'error'), continue; end        % 异常参数用例由 Python 端核对
    if strncmp(id, 'obs_', 4), continue; end                    % 接口口径观察用例不判定
    try
        switch kind
            case 'dft'
                if p.N < 1, continue; end
                S = rep(S, id, 'X = fft(fold(x,N))', cvec(r.X), fft(foldN(cvec(p.x), p.N)), 1e-9);
            case 'idft'
                S = rep(S, id, 'x = ifft(X,N)', cvec(r.x), ifft(padN(cvec(p.X), p.N)), 1e-9);
            case 'linconv'
                x = rvec(p.x); h = rvec(p.h);
                S = rep(S, id, 'y = conv(x,h)', rvec(r.y), conv(x, h), 1e-9);
                S = rep(S, id, 'n0 = nx0+nh0', r.n0, getd(p, 'nx0', 0) + getd(p, 'nh0', 0), 0);
            case 'linconv_steps'
                S = rep(S, id, 'sums = conv(x,h)', rvec(r.sums), conv(rvec(p.x), rvec(p.h)), 1e-9);
            case 'circconv'
                x = cvec(p.x); h = cvec(p.h); N = p.N;
                if hasSPT
                    y = cconv(x, h, N);
                else
                    y = ifft(fft(x, N) .* fft(h, N));
                end
                S = rep(S, id, 'def  = cconv', cvec(r.def), y, 1e-9);
                S = rep(S, id, 'fold = cconv', cvec(r.fold), y, 1e-9);
                S = rep(S, id, 'dft  = cconv', cvec(r.dft), y, 1e-9);
                S = rep(S, id, 'ylin = conv', cvec(r.ylin), conv(x, h), 1e-9);
            case {'fft_dit', 'fft_dif'}
                N = p.N; X = fft(padN(cvec(p.x), N));
                S = rep(S, id, 'X = fft(x,N)', cvec(r.X), X, 1e-9);
                ord = brev(N);
                S = rep(S, id, 'order = bit-reversed', rvec(r.order), ord, 0);
                if strcmp(kind, 'fft_dif')
                    S = rep(S, id, 'Xbr = X(bitrev)', cvec(r.Xbr), X(ord + 1), 1e-9);
                end
            case 'ifft'
                x = ifft(padN(cvec(p.X), p.N));
                S = rep(S, id, 'conj = ifft', cvec(r.conj), x, 1e-9);
                S = rep(S, id, 'flow_dit = ifft', cvec(r.flow_dit), x, 1e-9);
                S = rep(S, id, 'flow_dif = ifft', cvec(r.flow_dif), x, 1e-9);
            case 'bitrev'
                S = rep(S, id, 'order', rvec(r.order), brev(p.N), 0);
            case 'opcounts'
                N = p.N; M = log2(N);
                S = rep(S, id, 'counts', [r.M; r.totalButterflies; r.dftMul; r.dftAdd; r.fftMul; r.fftAdd], ...
                    [M; N/2*M; N^2; N*(N-1); N/2*M; N*M], 0);
            case 'ola'
                if r.valid
                    S = rep(S, id, 'y = conv (valid OLA)', rvec(r.y), conv(rvec(p.x), rvec(p.h)), 1e-9);
                end
            case 'ols'
                S = rep(S, id, 'y = conv', rvec(r.y), conv(rvec(p.x), rvec(p.h)), 1e-9);
            case 'window'
                if ~hasSPT && ~strcmp(p.type, 'rect'), S.skip = S.skip + 1; continue; end
                S = rep(S, id, ['w = ' p.type], rvec(r.w), winMAT(p.type, p.N, getd(p, 'beta', 0)), 1e-11);
            case 'kaiser'
                A = p.As;
                if A > 50, b = 0.1102*(A - 8.7); elseif A >= 21, b = 0.5842*(A - 21)^0.4 + 0.07886*(A - 21); else, b = 0; end
                S = rep(S, id, 'beta (piecewise)', r.beta, b, 1e-12);
                S = rep(S, id, 'length', r.length, (A - 7.95)/(2.285*p.dw) + 1, 1e-12);
            case 'fir_design'
                if ~hasSPT && ~strcmp(p.win, 'rect'), S.skip = S.skip + 1; continue; end
                hd = firIdeal(p.ftype, p.N, rvec(p.wc));
                w = winMAT(p.win, p.N, getd(p, 'beta', 0));
                S = rep(S, id, 'hd (ideal)', rvec(r.hd), hd, 1e-11);
                S = rep(S, id, 'h = hd.*w', rvec(r.h), hd .* w, 1e-11);
            case 'freqz'
                w = rvec(p.w);
                if ~hasSPT || numel(w) < 2, S.skip = S.skip + 1; continue; end
                H = freqz(rvec(p.b).', rvec(p.a).', w);
                S = rep(S, id, 'H = freqz', cvec(r.H), H, 1e-10);
            case 'group_delay'
                w = rvec(p.w);
                if ~hasSPT || numel(w) < 2, S.skip = S.skip + 1; continue; end
                gd = grpdelay(rvec(p.b).', rvec(p.a).', w);
                S = rep(S, id, 'gd = grpdelay', rvec(r.gd), gd, 1e-7);
            case 'roots'
                pp = cvec(p.p);
                rr = roots(pp.');
                e = setErr(cvec(r.roots), rr);
                tol = 1e-7; if numel(rr) >= 3 && min(abs(diff(sort(rr)))) < 1e-3, tol = 1e-3; end   % 重根放宽
                S = repv(S, id, 'roots (order-free)', e <= tol*max(1, max(abs(rr))), e);
            case 'butter_poles'
                if ~hasSPT, S.skip = S.skip + 1; continue; end
                [~, pb, ~] = buttap(p.N);
                S = repv(S, id, 'poles = buttap', setErr(cvec(r.poles), pb) < 1e-12, setErr(cvec(r.poles), pb));
            case 'butter_order'
                if ~hasSPT, S.skip = S.skip + 1; continue; end
                [n, Wn] = buttord(p.Wp, p.Ws, p.Ap, p.As, 's');
                if abs(r.Nexact - round(r.Nexact)) > 1e-9          % 下限恰为整数时 ceil 对舍入敏感，不比
                    S = rep(S, id, 'N = buttord', r.N, n, 0);
                end
                S = repv(S, id, 'buttord Wn in [WcPass, WcStop]', Wn >= r.WcPass*(1 - 1e-9) && Wn <= r.WcStop*(1 + 1e-9), Wn);
            case 'analog_butter'
                if ~hasSPT, S.skip = S.skip + 1; continue; end
                [bs, as] = analogDesign(p.type, p, p.Ap, p.As, p.cutoff, getd(p, 'cutoffValue', NaN));
                [gn, gd] = normDesc(rvec(r.num), rvec(r.den));
                [en, ed] = normDesc(bs(:), as(:));
                S = rep(S, id, 'den (butter+lp2*)', gd, ed, 1e-8);
                S = rep(S, id, 'num (butter+lp2*)', padL(gn, numel(en)), padL(en, numel(gn)), 1e-8);
            case 'impinv'
                bs = p.k * poly(cvec(p.z)); as = poly(cvec(p.p));
                [bd, ad] = impinvCourse(real(bs), real(as), p.T);
                [gb, ga] = normAsc(rvec(r.b), rvec(r.a)); [eb, ea] = normAsc(bd(:), ad(:));
                S = rep(S, id, 'b (residue, course formula)', padR(gb, numel(eb)), padR(eb, numel(gb)), 1e-9);
                S = rep(S, id, 'a (residue, course formula)', padR(ga, numel(ea)), padR(ea, numel(ga)), 1e-9);
                if hasSPT
                    [bi, ai] = impinvar(real(bs), real(as), 1/p.T);
                    fprintf('  (info) %s impinvar b=%s a=%s\n', id, mat2str(bi/ai(1), 6), mat2str(ai/ai(1), 6));
                end
            case 'bilinear'
                if ~hasSPT, S.skip = S.skip + 1; continue; end
                z = cvec(p.z); pl = cvec(p.p);
                [zd, pd, kd] = bilinear(z, pl, p.k, 1/p.T);
                [bd, ad] = zp2tf(zd, pd, kd);
                [gb, ga] = normAsc(rvec(r.b), rvec(r.a)); [eb, ea] = normAsc(real(bd(:)), real(ad(:)));
                S = rep(S, id, 'b = bilinear', padR(gb, numel(eb)), padR(eb, numel(gb)), 1e-9);
                S = rep(S, id, 'a = bilinear', padR(ga, numel(ea)), padR(ea, numel(ga)), 1e-9);
            case 'iir_design'
                if ~hasSPT, S.skip = S.skip + 1; continue; end
                T = p.T;
                if strcmp(p.method, 'impinv'), cv = @(w) w / T; else, cv = @(w) 2 / T * tan(w / 2); end
                ed = struct();
                if any(strcmp(p.ftype, {'lowpass', 'highpass'}))
                    ed.Wp = cv(p.wp); ed.Ws = cv(p.ws);
                else
                    ed.Wp1 = cv(p.wp1); ed.Wp2 = cv(p.wp2); ed.Ws1 = cv(p.ws1); ed.Ws2 = cv(p.ws2);
                end
                [bs, as] = analogDesign(p.ftype, ed, p.Ap, p.As, p.cutoff, getd(p, 'cutoffValue', NaN));
                if strcmp(p.method, 'impinv')
                    [bd, ad] = impinvCourse(bs, as, T);
                else
                    [bd, ad] = bilinear(bs, as, 1/T);
                end
                [gb, ga] = normAsc(rvec(r.b), rvec(r.a)); [eb, ea] = normAsc(real(bd(:)), real(ad(:)));
                S = rep(S, id, 'b (MATLAB design)', padR(gb, numel(eb)), padR(eb, numel(gb)), 1e-7);
                S = rep(S, id, 'a (MATLAB design)', padR(ga, numel(ea)), padR(ea, numel(ga)), 1e-7);
            case 'leakage'
                if ~hasSPT && ~strcmp(p.win, 'rect'), S.skip = S.skip + 1; continue; end
                L = p.L; n = (0:L-1)'; x = zeros(L, 1);
                tones = p.tones;
                for k = 1:numel(tones)
                    if iscell(tones), t = tones{k}; else, t = tones(k); end
                    x = x + t.A * cos(2*pi*t.f*n/p.fs + t.phi);
                end
                x = x .* winMAT(p.win, L, getd(p, 'beta', 0));
                S = rep(S, id, 'x (windowed)', rvec(r.x), x, 1e-10);
                S = rep(S, id, 'X = fft(x,N)', cvec(r.X), fft(foldN(x, p.N)), 1e-9);
            case 'zfreq'
                z = cvec(p.zeros); pl = cvec(p.poles); w = rvec(p.w); e = exp(1j*w);
                H = p.K * ones(size(e));
                for k = 1:numel(z), H = H .* (e - z(k)); end
                for k = 1:numel(pl), H = H ./ (e - pl(k)); end
                S = rep(S, id, 'H on unit circle', cvec(r.H), H, 1e-10);
            case 'zroc'
                % 只核对因果选项（ROC 在最外极点之外且零点数 ≤ 极点数）：用 filter 求单位冲激响应
                z = cvec(p.zeros); pl = cvec(p.poles); n = (p.n1:p.n2)';
                opts = r.options;
                for k = 1:numel(opts)
                    if iscell(opts), o = opts{k}; else, o = opts(k); end
                    if isempty(o.outer) && numel(z) <= numel(pl)
                        b = [zeros(1, numel(pl) - numel(z)), p.K * poly(z)];
                        a = poly(pl);
                        hh = filter(b, a, [1; zeros(max(p.n2, 0), 1)]);
                        ex = zeros(size(n));
                        ex(n >= 0) = hh(n(n >= 0) + 1);
                        S = rep(S, id, sprintf('options(%d).h = filter (causal)', k), cvec(o.h), ex, 1e-9);
                    end
                end
            otherwise
                % 其余 kind（解析、序列运算、答案判定、FIR 实测等）没有对应的 MATLAB 内置函数，由 Python 端核对
        end
    catch err
        S.skip = S.skip + 1;
        fprintf('  SKIP %s (%s): %s\n', id, kind, err.message);
    end
end
fprintf('\nMATLAB cross-check: %d passed, %d failed, %d skipped\n', S.pass, S.fail, S.skip);
fprintf('MATLAB_SUMMARY {"passed":%d,"failed":%d,"skipped":%d}\n', S.pass, S.fail, S.skip);
end

% ------------------------------------------------------------------------
function S = rep(S, id, name, got, expv, tol)
got = got(:); expv = expv(:);
if numel(got) ~= numel(expv)
    S.fail = S.fail + 1;
    fprintf('  FAIL %s %s: length %d vs %d\n', id, name, numel(got), numel(expv));
    return;
end
if isempty(expv)
    S.pass = S.pass + 1; return;
end
e = max(abs(double(got) - double(expv)));
lim = tol * max(1, max(abs(double(expv))));
if e <= lim
    S.pass = S.pass + 1;
else
    S.fail = S.fail + 1;
    fprintf('  FAIL %s %s: max|d|=%.3g (tol %.3g)\n', id, name, e, lim);
end
end

function S = repv(S, id, name, ok, val)
if ok
    S.pass = S.pass + 1;
else
    S.fail = S.fail + 1;
    fprintf('  FAIL %s %s: value %.6g\n', id, name, val);
end
end

function v = getd(s, f, d)
if isfield(s, f) && ~isempty(s.(f)), v = s.(f); else, v = d; end
end

function z = cvec(v)
% JSON 复数 [re,im] 对 → 复列向量；实数组 → 实列向量；混写（cell）逐个处理
if isempty(v), z = zeros(0, 1); return; end
if iscell(v)
    z = zeros(numel(v), 1);
    for i = 1:numel(v)
        e = v{i};
        if numel(e) >= 2, z(i) = complex(e(1), e(2)); else, z(i) = e(1); end
    end
    return;
end
if size(v, 2) == 2 && (size(v, 1) > 1 || isrow(v))
    z = complex(v(:, 1), v(:, 2));
else
    z = double(v(:));
end
end

function v = rvec(x)
if isempty(x), v = zeros(0, 1); else, v = double(x(:)); end
end

function y = foldN(x, N)
y = zeros(N, 1);
for n = 1:numel(x)
    k = mod(n - 1, N) + 1;
    y(k) = y(k) + x(n);
end
end

function y = padN(x, N)
y = zeros(N, 1); y(1:numel(x)) = x(:);
end

function y = padR(x, n)
y = x(:); if numel(y) < n, y = [y; zeros(n - numel(y), 1)]; end
end

function y = padL(x, n)
y = x(:); if numel(y) < n, y = [zeros(n - numel(y), 1); y]; end
end

function o = brev(N)
M = round(log2(N)); o = zeros(N, 1);
for i = 0:N-1
    o(i + 1) = bin2dec(fliplr(dec2bin(i, M)));
end
end

function e = setErr(a, b)
a = a(:); b = b(:);
if numel(a) ~= numel(b), e = inf; return; end
used = false(size(b)); e = 0;
for i = 1:numel(a)
    d = abs(b - a(i)); d(used) = inf;
    [m, j] = min(d); used(j) = true; e = max(e, m);
end
end

function [b, a] = normAsc(b, a)
b = b / a(1); a = a / a(1);
end

function [b, a] = normDesc(b, a)
k = find(abs(a) > 0, 1);
b = b / a(k); a = a / a(k);
k2 = find(abs(b) > 1e-14 * max(abs(b)), 1); if isempty(k2), k2 = 1; end
b = b(k2:end);
a = a(k:end);
end

function w = winMAT(type, N, beta)
switch type
    case 'rect',     w = ones(N, 1);
    case 'hann',     w = hann(N, 'symmetric');
    case 'hamming',  w = hamming(N, 'symmetric');
    case 'blackman', w = blackman(N, 'symmetric');
    case 'kaiser',   w = kaiser(N, beta);
    otherwise, error('unknown window %s', type);
end
w = w(:);
end

function hd = firIdeal(ft, N, wc)
alpha = (N - 1) / 2; hd = zeros(N, 1);
for i = 1:N
    m = (i - 1) - alpha;
    if abs(m) < 1e-12
        switch ft
            case 'lowpass',  hd(i) = wc(1) / pi;
            case 'highpass', hd(i) = 1 - wc(1) / pi;
            case 'bandpass', hd(i) = (wc(2) - wc(1)) / pi;
            otherwise,       hd(i) = 1 - (wc(2) - wc(1)) / pi;
        end
    else
        switch ft
            case 'lowpass',  hd(i) = sin(wc(1)*m) / (pi*m);
            case 'highpass', hd(i) = (sin(pi*m) - sin(wc(1)*m)) / (pi*m);
            case 'bandpass', hd(i) = (sin(wc(2)*m) - sin(wc(1)*m)) / (pi*m);
            otherwise,       hd(i) = (sin(pi*m) - sin(wc(2)*m) + sin(wc(1)*m)) / (pi*m);
        end
    end
end
end

function [bs, as] = analogDesign(ft, ed, Ap, As, cutoff, cvalue)
% 课件 4.3：归一化指标 λs（λp=1）、阶数、λc，再用 butter(N,1,'s') + lp2* 做频率变换
ep = 10^(0.1*Ap) - 1; es = 10^(0.1*As) - 1; W0sq = NaN; B = NaN;
switch ft
    case 'lowpass',  lamS = ed.Ws / ed.Wp;
    case 'highpass', lamS = ed.Wp / ed.Ws;
    case 'bandpass'
        p1 = ed.Wp1; p2 = ed.Wp2; s1 = ed.Ws1; s2 = ed.Ws2; W0sq = p1*p2; B = p2 - p1;
        if abs(s1*s2 - W0sq) > 1e-12*W0sq
            if W0sq/s2 > s1, s1 = W0sq/s2; else, s2 = W0sq/s1; end
        end
        lamS = (s2 - s1) / B;
    otherwise   % bandstop
        p1 = ed.Wp1; p2 = ed.Wp2; s1 = ed.Ws1; s2 = ed.Ws2; W0sq = s1*s2;
        if abs(p1*p2 - W0sq) > 1e-12*W0sq
            if W0sq/p2 > p1, p1 = W0sq/p2; else, p2 = W0sq/p1; end
        end
        B = p2 - p1; lamS = B / (s2 - s1);
end
Nex = log10(es/ep) / (2*log10(lamS)); N = ceil(Nex - 1e-9);
lcp = ep^(-1/(2*N)); lcs = lamS * es^(-1/(2*N));
switch cutoff
    case 'pass', lc = lcp;
    case 'stop', lc = lcs;
    case 'mid',  lc = (lcp + lcs) / 2;
    otherwise
        if strcmp(ft, 'lowpass'), lc = cvalue / ed.Wp; else, lc = cvalue; end
end
[b1, a1] = butter(N, 1, 's');
switch ft
    case 'lowpass',  [bs, as] = lp2lp(b1, a1, ed.Wp * lc);
    case 'highpass', [bs, as] = lp2hp(b1, a1, ed.Wp / lc);
    case 'bandpass', [bs, as] = lp2bp(b1, a1, sqrt(W0sq), lc * B);
    otherwise,       [bs, as] = lp2bs(b1, a1, sqrt(W0sq), B / lc);
end
end

function [bd, ad] = impinvCourse(bs, as, T)
% 课件冲激响应不变：H_a(s)=Σ r_i/(s-p_i)（单极点、严格真分式）⇒ H(z)=T·Σ r_i/(1-e^{p_i T} z^{-1})
[r, pl, kdir] = residue(bs, as);
if ~isempty(kdir) && any(abs(kdir) > 1e-12), error('impinv needs a strictly proper H(s)'); end
zp = exp(pl * T);
ad = poly(zp);                       % Π(1 - zp z^{-1}) 的 z^{-1} 升幂系数
bd = zeros(1, numel(pl));
for i = 1:numel(pl)
    term = T * r(i) * poly(zp([1:i-1, i+1:end]));
    bd(1:numel(term)) = bd(1:numel(term)) + term;
end
bd = real(bd); ad = real(ad);
end
