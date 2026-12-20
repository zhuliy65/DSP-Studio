/**
 * DSP Studio · 核心算法库 · 复数表达式解析
 * ------------------------------------------------------------
 * 用途：
 *   1) 解析用户输入的序列，如 "1, 2, 3, 4"、"1+2j, -j, 0.5"、"cos(pi/4), sqrt(2)/2"；
 *   2) 考试训练判分：允许等价写法，如 "-2+2j"、"2j-2"、"2√2∠135°"、"2.828e^(j3π/4)" 都视为同一个数。
 *
 * 支持：
 *   数字 1、1.5、.5、1e-3；虚数单位 j 或 i；常数 pi/π、e；
 *   运算 + - * / ^（右结合）、括号 () {} []、隐式乘法（2j、3π、2(1+j)、√2）；
 *   函数 sqrt √ exp cos sin tan abs conj ln arg re im、W(N,k)（旋转因子 e^{-j2πk/N}）；
 *   极坐标 r∠θ（θ 默认弧度，带 ° 为角度）。
 * 不使用 eval，纯手写递归下降解析，避免任何代码注入。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  /** 把全角符号、Unicode 减号等规范化为 ASCII */
  function normalize(s) {
    return String(s)
      .replace(/[－−–—]/g, '-').replace(/＋/g, '+').replace(/[×·∙＊]/g, '*').replace(/[÷／]/g, '/')
      .replace(/（/g, '(').replace(/）/g, ')').replace(/［/g, '[').replace(/］/g, ']')
      .replace(/，/g, ',').replace(/；/g, ';').replace(/、/g, ',').replace(/＾/g, '^')
      .replace(/ｊ/g, 'j').replace(/ｉ/g, 'i').replace(/。/g, '.');
  }

  const FUNCS = ['sqrt', 'exp', 'cos', 'sin', 'tan', 'abs', 'conj', 'ln', 'arg', 're', 'im', 'W'];
  const CONSTS = ['pi', 'j', 'i', 'e'];
  const NAMES = FUNCS.concat(CONSTS).sort((a, b) => b.length - a.length);

  /** 词法分析：返回 token 数组 {t:类型, v:值} */
  function lex(src) {
    const s = normalize(src);
    const out = [];
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (num) {
        const after = s[i + num[0].length];
        // "1..2"、"1.2.3" 之类属于输入错误，不能静默当作隐式乘法
        if (after === '.' || (after && /\d/.test(after))) throw new Error('数字 "' + s.slice(i, i + num[0].length + 2) + '…" 格式错误');
        // 紧跟 j/i 的数字是虚数字面量（与 MATLAB/Python 一致：1/2j = 1/(2j) = −0.5j）
        if ((after === 'j' || after === 'i') && !/[a-zA-Z]/.test(s[i + num[0].length + 1] || '')) {
          out.push({ t: 'num', v: 0, im: parseFloat(num[0]) }); i += num[0].length + 1; continue;
        }
        out.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        const m = /^[a-zA-Z]+/.exec(s.slice(i))[0];
        // 未知的连续字母尝试按已知名称最长匹配拆开（例如 "jpi" → j·pi）
        let k = 0;
        while (k < m.length) {
          const name = NAMES.find(n => m.startsWith(n, k));
          if (!name) throw new Error('无法识别的符号 "' + m + '"');
          out.push({ t: 'id', v: name });
          k += name.length;
        }
        i += m.length;
        continue;
      }
      if (ch === 'π') { out.push({ t: 'id', v: 'pi' }); i++; continue; }
      if (ch === '√') { out.push({ t: 'id', v: 'sqrt' }); i++; continue; }
      if ('+-*/^(){}[],∠°'.indexOf(ch) >= 0) {
        let v = ch;
        if (v === '{' || v === '[') v = '(';
        if (v === '}' || v === ']') v = ')';
        out.push({ t: 'op', v });
        i++;
        continue;
      }
      throw new Error('无法识别的字符 "' + ch + '"');
    }
    return out;
  }

  /** 递归下降语法分析 + 求值 */
  function evaluate(src) {
    const toks = lex(src);
    if (toks.length === 0) throw new Error('空表达式');
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v) => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
    const expect = (v) => { if (!isOp(v)) throw new Error('缺少 "' + v + '"'); p++; };

    function startsPrimary(tk) {
      if (!tk) return false;
      return tk.t === 'num' || tk.t === 'id' || (tk.t === 'op' && tk.v === '(');
    }

    // angle := expr ('∠' expr)?
    function angle() {
      const r = expr();
      if (isOp('∠')) {
        p++;
        const th = expr();
        return C.mul(r, C.exp(C.mul(C.c(0, 1), th)));
      }
      return r;
    }
    function expr() {
      let v = term();
      while (isOp('+') || isOp('-')) {
        const op = toks[p++].v;
        const r = term();
        v = op === '+' ? C.add(v, r) : C.sub(v, r);
      }
      return v;
    }
    function term() {
      let v = unary();
      for (;;) {
        if (isOp('*')) { p++; v = C.mul(v, unary()); }
        else if (isOp('/')) {
          p++;
          const d = unary();
          if (C.abs(d) === 0) throw new Error('除数为 0');
          v = C.div(v, d);
        } else if (startsPrimary(peek())) { v = C.mul(v, power()); } // 隐式乘法
        else break;
      }
      return v;
    }
    function unary() {
      if (isOp('-')) { p++; return C.neg(unary()); }
      if (isOp('+')) { p++; return unary(); }
      return power();
    }
    function power() {
      let base = postfix();
      if (isOp('^')) {
        p++;
        const ex = unary();
        base = cpow(base, ex);
      }
      return base;
    }
    function postfix() {
      let v = primary();
      while (isOp('°')) { p++; v = C.scale(v, Math.PI / 180); }
      return v;
    }
    function primary() {
      const tk = toks[p];
      if (!tk) throw new Error('表达式不完整');
      if (tk.t === 'num') { p++; return tk.im != null ? C.c(0, tk.im) : C.c(tk.v, 0); }
      if (tk.t === 'op' && tk.v === '(') { p++; const v = angle(); expect(')'); return v; }
      if (tk.t === 'id') {
        p++;
        switch (tk.v) {
          case 'pi': return C.c(Math.PI, 0);
          case 'j': case 'i': return C.c(0, 1);
          case 'e': return C.c(Math.E, 0);
          case 'W': {
            expect('(');
            const N = angle(); expect(','); const k = angle(); expect(')');
            if (Math.abs(N.im) > 1e-12 || Math.abs(k.im) > 1e-12 || N.re === 0) throw new Error('W(N,k) 参数应为实数且 N≠0');
            if (Number.isInteger(N.re) && Number.isInteger(k.re)) return C.W(N.re, k.re);
            return C.expj(-2 * Math.PI * k.re / N.re);
          }
          default: {
            // 函数：允许 sqrt2、√2 这种省略括号的写法（只作用于紧随的一个因子）
            let a;
            if (isOp('(')) { p++; a = angle(); expect(')'); } else a = postfix();
            return applyFunc(tk.v, a);
          }
        }
      }
      throw new Error('意外的符号 "' + tk.v + '"');
    }
    const v = angle();
    if (p < toks.length) throw new Error('多余的内容 "' + toks[p].v + '"');
    if (!C.isFinite(v)) throw new Error('结果不是有限数');
    return v;
  }

  function cpow(base, ex) {
    // 整数实指数用反复平方保证精度；其余用主值 exp(ex·ln(base))
    if (Math.abs(ex.im) < 1e-15 && Number.isInteger(ex.re) && Math.abs(ex.re) <= 1024) return C.powi(base, ex.re);
    if (C.abs(base) === 0) return C.c(0, 0);
    const lnb = C.c(Math.log(C.abs(base)), C.arg(base));
    return C.exp(C.mul(ex, lnb));
  }
  function applyFunc(name, a) {
    switch (name) {
      case 'sqrt': return C.sqrt(a);
      case 'exp': return C.exp(a);
      case 'cos': return C.scale(C.add(C.exp(C.mul(C.c(0, 1), a)), C.exp(C.mul(C.c(0, -1), a))), 0.5);
      case 'sin': return C.div(C.sub(C.exp(C.mul(C.c(0, 1), a)), C.exp(C.mul(C.c(0, -1), a))), C.c(0, 2));
      case 'tan': return C.div(applyFunc('sin', a), applyFunc('cos', a));
      case 'abs': return C.c(C.abs(a), 0);
      case 'conj': return C.conj(a);
      case 'ln': return C.c(Math.log(C.abs(a)), C.arg(a));
      case 'arg': return C.c(C.arg(a), 0);
      case 're': return C.c(a.re, 0);
      case 'im': return C.c(a.im, 0);
    }
    throw new Error('未知函数 ' + name);
  }

  /** 去掉包住整个序列的一对括号 {…}、[…] 或 (…)：只有当开头的括号恰好与最后一个字符配对时才去掉 */
  function stripOuter(s) {
    const OPEN = '{[(', CLOSE = '}])';
    if (!s || OPEN.indexOf(s[0]) < 0) return s;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (OPEN.indexOf(s[i]) >= 0) depth++;
      else if (CLOSE.indexOf(s[i]) >= 0) {
        depth--;
        if (depth === 0) return i === s.length - 1 ? s.slice(1, -1).trim() : s;
      }
    }
    return s;   // 括号不配对时原样交给表达式解析器报错
  }
  /**
   * 解析序列字符串。
   * 分隔符：若含逗号/分号则只按它们分割（允许 "1 + 2j" 中有空格），否则按空白分割。
   * 外层的 {} 或 [] 会被去掉。某一项前加 "↑"（或 "@"）表示该项位于 n=0，返回 zeroIndex。
   * @returns {{values: {re,im}[], zeroIndex: number|null}}
   */
  function parseSequence(src) {
    let s = normalize(src).trim();
    s = stripOuter(s);
    if (!s) return { values: [], zeroIndex: null };
    const parts = /[,;]/.test(s) ? s.split(/[,;]/) : s.split(/\s+/);
    const values = [];
    let zeroIndex = null;
    parts.forEach((raw, idx) => {
      let t = raw.trim();
      if (!t) throw new Error('第 ' + (idx + 1) + ' 项为空');
      // n=0 标记：前缀或后缀的 ↑ / @ 均可（如 "↑2"、"2↑"），只允许出现一次
      if (t[0] === '↑' || t[0] === '@' || t[t.length - 1] === '↑' || t[t.length - 1] === '@') {
        if (zeroIndex !== null) throw new Error('n=0 标记（↑ 或 @）只能出现一次');
        zeroIndex = values.length;
        t = (t[0] === '↑' || t[0] === '@' ? t.slice(1) : t.slice(0, -1)).trim();
        if (!t) throw new Error('第 ' + (idx + 1) + ' 项只有标记没有数值');
      }
      try { values.push(evaluate(t)); }
      catch (e) { throw new Error('第 ' + (idx + 1) + ' 项 "' + t + '"：' + e.message); }
    });
    return { values, zeroIndex };
  }

  /** 只接受实数的序列解析（虚部绝对值超过 1e-12 报错） */
  function parseRealSequence(src) {
    const r = parseSequence(src);
    r.values.forEach((z, i) => {
      // v1.0.1（S14）：说明原因与去处——这些页面只演示实数序列；复数序列可在 DFT/IDFT 或 FFT 页面计算
      if (Math.abs(z.im) > 1e-12) throw new Error('第 ' + (i + 1) + ' 项是复数：本页只支持实数序列（复数序列请到 DFT 或 FFT 页面计算）');
    });
    return { values: r.values.map(z => z.re), zeroIndex: r.zeroIndex };
  }

  DSP.cexpr = { evaluate, parseSequence, parseRealSequence, lex };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
