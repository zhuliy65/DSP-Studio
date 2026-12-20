/**
 * DSP Studio · 界面库 · 迷你 TeX → MathML 转换器
 * ------------------------------------------------------------
 * 不依赖任何在线 CDN 或第三方库：把常用 TeX 子集转换成浏览器原生支持的 MathML Core，
 * 由浏览器用系统数学字体（Windows 上为 Cambria Math）排版，离线可用、清晰锐利。
 * 支持：\frac \dfrac \tfrac \sqrt[n]{} 上下标、希腊字母、\sum \prod \int \lim 等大型运算符（带上下限）、
 * \left( \right)、\big 系列、\hat \bar \tilde \overline \vec、\text \mathrm \mathbf \operatorname、
 * \begin{bmatrix|pmatrix|matrix|cases|aligned}、\boxed、\color{..}{..}、\textcolor{..}{..}、
 * \underbrace{..}_{..}、\overset \underset、\pmod \bmod、空格命令等。
 * 用法：UI.tex.render('X(k)=\\sum_{n=0}^{N-1}x(n)W_N^{nk}', true) → '<math display="block">…</math>'
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});

  const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
    iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', sigma: 'σ', tau: 'τ',
    upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
  };
  const OPS = {
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', propto: '∝',
    to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', leftrightarrow: '↔',
    longrightarrow: '⟶', mapsto: '↦', uparrow: '↑', downarrow: '↓', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩',
    cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗',
    ldots: '…', cdots: '⋯', dots: '…', vdots: '⋮', ddots: '⋱', mid: '∣', parallel: '∥', perp: '⊥', angle: '∠',
    forall: '∀', exists: '∃', neg: '¬', lnot: '¬', land: '∧', lor: '∨', ll: '≪', gg: '≫', triangleq: '≜', coloneqq: '≔',
    lvert: '|', rvert: '|', lVert: '‖', rVert: '‖', vert: '|', Vert: '‖', langle: '⟨', rangle: '⟩',
    lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', setminus: '∖', backslash: '\\', prime: '′', checkmark: '✓'
  };
  const IDENT = { infty: '∞', partial: '∂', nabla: '∇', ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', emptyset: '∅', degree: '°' };
  const BIGOPS = { sum: '∑', prod: '∏', int: '∫', oint: '∮', iint: '∬', bigcup: '⋃', bigcap: '⋂' };
  const FUNCS = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'lg', 'ln',
    'exp', 'arg', 'det', 'dim', 'deg', 'gcd', 'mod', 'sgn', 'sinc', 'ceil', 'floor', 'round'];
  const LIMFUNCS = ['lim', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'argmax', 'argmin'];
  const ACCENTS = { hat: '^', widehat: '^', bar: '¯', overline: '¯', tilde: '~', widetilde: '~', vec: '→', dot: '˙', ddot: '¨', check: 'ˇ' };
  const SPACES = { ',': '0.1667em', ':': '0.2222em', ';': '0.2778em', '!': '-0.1667em', quad: '1em', qquad: '2em', ' ': '0.25em', enspace: '0.5em' };
  const COLORS = { red: '#d4380d', blue: '#1d5fd6', green: '#2e8b57', orange: '#d97706', purple: '#7c3aed', gray: '#6b7280',
    teal: '#0f9d8a', magenta: '#c026d3', brown: '#92400e', x: 'var(--c-x)', h: 'var(--c-h)', y: 'var(--c-y)', hl: 'var(--c-hl)', w: 'var(--c-w)' };

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // ---------------- 词法 ----------------
  function tokenize(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') {
        const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i));
        if (!m) { i++; continue; }
        toks.push({ t: 'cmd', v: m[1] });
        i += m[0].length;
        if (/^[a-zA-Z]/.test(m[1])) while (src[i] === ' ') i++; // 命令后的空格吞掉
        continue;
      }
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9]/.test(ch)) {
        const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i));
        toks.push({ t: 'num', v: m[0] });
        i += m[0].length;
        continue;
      }
      if (ch === '.' && /[0-9]/.test(src[i + 1] || '')) {
        const m = /^\.[0-9]+/.exec(src.slice(i));
        toks.push({ t: 'num', v: m[0] }); i += m[0].length; continue;
      }
      toks.push({ t: 'ch', v: ch });
      i++;
    }
    return toks;
  }

  // ---------------- 语法 + 生成 ----------------
  function Parser(src) { this.toks = tokenize(src); this.p = 0; }
  Parser.prototype.peek = function () { return this.toks[this.p]; };
  Parser.prototype.next = function () { return this.toks[this.p++]; };
  Parser.prototype.isCh = function (v) { const t = this.peek(); return t && t.t === 'ch' && t.v === v; };
  Parser.prototype.isCmd = function (v) { const t = this.peek(); return t && t.t === 'cmd' && t.v === v; };

  /** 解析到结束符为止的一串原子，返回 MathML 字符串（不含外层 mrow） */
  Parser.prototype.parseList = function (stop) {
    const out = [];
    while (this.p < this.toks.length) {
      const t = this.peek();
      if (stop && stop(t)) break;
      if (t.t === 'ch' && t.v === '}') break;
      const a = this.parseScripted();
      if (a != null) out.push(a);
    }
    return out.join('');
  };
  /** 读取一个参数：{…} 或单个 token */
  Parser.prototype.parseArg = function () {
    if (this.isCh('{')) { this.next(); const s = this.parseList(); if (this.isCh('}')) this.next(); return wrap(s); }
    return this.parseAtom() || '<mrow></mrow>';
  };
  /** 读取原始文本参数 {…}（\text 等用） */
  Parser.prototype.rawArg = function () {
    if (!this.isCh('{')) { const t = this.next(); return t ? t.v : ''; }
    this.next();
    let depth = 1, s = '';
    while (this.p < this.toks.length) {
      const t = this.next();
      if (t.t === 'ch' && t.v === '{') depth++;
      if (t.t === 'ch' && t.v === '}') { depth--; if (depth === 0) break; }
      s += t.t === 'cmd' ? (t.v === ' ' ? ' ' : (t.v.length === 1 ? t.v : '\\' + t.v + ' ')) : t.v;
    }
    return s;
  };
  Parser.prototype.optArg = function () {
    if (!this.isCh('[')) return null;
    this.next();
    const s = this.parseList(t => t.t === 'ch' && t.v === ']');
    if (this.isCh(']')) this.next();
    return wrap(s);
  };

  /** 原子 + 可选上下标 */
  Parser.prototype.parseScripted = function () {
    const start = this.p;
    let base = this.parseAtom();
    if (base == null) { if (this.p === start) this.p++; return null; }
    const big = this._lastBig;
    this._lastBig = null;
    let sub = null, sup = null, primes = 0;
    for (;;) {
      if (this.isCh('_')) { this.next(); sub = this.parseArg(); }
      else if (this.isCh('^')) { this.next(); sup = this.parseArg(); }
      else if (this.isCh("'")) { this.next(); primes++; }
      else break;
    }
    if (primes) sup = '<mo>' + '′'.repeat(primes) + '</mo>' + (sup || '');
    if (sub == null && sup == null) return base;
    if (big) {
      // 大型运算符：上下限放在正上/正下（行内公式由 movablelimits 自动改为右侧）
      if (sub != null && sup != null) return '<munderover>' + base + sub + wrap(sup) + '</munderover>';
      if (sub != null) return '<munder>' + base + sub + '</munder>';
      return '<mover>' + base + wrap(sup) + '</mover>';
    }
    if (sub != null && sup != null) return '<msubsup>' + base + sub + wrap(sup) + '</msubsup>';
    if (sub != null) return '<msub>' + base + sub + '</msub>';
    return '<msup>' + base + wrap(sup) + '</msup>';
  };

  Parser.prototype.parseAtom = function () {
    const t = this.peek();
    if (!t) return null;
    if (t.t === 'num') { this.next(); return '<mn>' + t.v + '</mn>'; }
    if (t.t === 'ch') {
      const v = t.v;
      if (v === '{') { this.next(); const s = this.parseList(); if (this.isCh('}')) this.next(); return wrap(s); }
      if (v === '}' || v === '_' || v === '^') return null;
      this.next();
      if (v === '&') return '<mo>&amp;</mo>';
      if (v === '~') return '<mspace width="0.333em"></mspace>';
      if (/[a-zA-Z]/.test(v)) return '<mi>' + v + '</mi>';
      if (/[一-鿿　-〿＀-￯]/.test(v)) {
        // 连续中文合并成一个 mtext
        let s = v;
        while (this.peek() && this.peek().t === 'ch' && /[一-鿿　-〿＀-￯]/.test(this.peek().v)) s += this.next().v;
        return '<mtext>' + esc(s) + '</mtext>';
      }
      if (v === '-') return '<mo>−</mo>';
      if (v === "'") return '<mo>′</mo>';
      if ('()[]|'.indexOf(v) >= 0) return '<mo stretchy="false">' + esc(v) + '</mo>';
      if (v === ',') return '<mo separator="true">,</mo>';
      return '<mo>' + esc(v) + '</mo>';
    }
    // 命令
    this.next();
    const c = t.v;
    // 希腊字母统一用正体（mathvariant=normal）：避免缺少“数学斜体希腊字母”字形的字体显示成方块
    if (GREEK[c]) return '<mi mathvariant="normal">' + GREEK[c] + '</mi>';
    if (IDENT[c]) return '<mi>' + IDENT[c] + '</mi>';
    if (OPS[c]) {
      if (c === 'lvert' || c === 'rvert' || c === 'vert') return '<mo stretchy="false">|</mo>';
      return '<mo>' + esc(OPS[c]) + '</mo>';
    }
    if (BIGOPS[c]) { this._lastBig = true; return '<mo largeop="true" movablelimits="true">' + BIGOPS[c] + '</mo>'; }
    if (FUNCS.indexOf(c) >= 0) return '<mi>' + c + '</mi><mo>&#x2061;</mo>';
    if (LIMFUNCS.indexOf(c) >= 0) { this._lastBig = true; return '<mo movablelimits="true" form="prefix">' + c + '</mo>'; }
    if (SPACES[c] !== undefined) return '<mspace width="' + SPACES[c] + '"></mspace>';
    if (c === '{' || c === '}') return '<mo stretchy="false">' + c + '</mo>';
    if (c === '\\') return '<mspace linebreak="newline"></mspace>';
    if (c === '%' || c === '#' || c === '$' || c === '_' || c === '&') return '<mo>' + esc(c) + '</mo>';
    switch (c) {
      case 'frac': case 'dfrac': case 'tfrac': case 'cfrac': {
        const a = this.parseArg(), b = this.parseArg();
        const f = '<mfrac>' + a + b + '</mfrac>';
        if (c === 'dfrac' || c === 'cfrac') return '<mstyle displaystyle="true">' + f + '</mstyle>';
        if (c === 'tfrac') return '<mstyle displaystyle="false">' + f + '</mstyle>';
        return f;
      }
      case 'binom': { const a = this.parseArg(), b = this.parseArg(); return '<mrow><mo>(</mo><mfrac linethickness="0">' + a + b + '</mfrac><mo>)</mo></mrow>'; }
      case 'sqrt': { const n = this.optArg(); const a = this.parseArg(); return n ? '<mroot>' + a + n + '</mroot>' : '<msqrt>' + a + '</msqrt>'; }
      case 'left': case 'right': case 'bigl': case 'bigr': case 'Bigl': case 'Bigr': case 'big': case 'Big': case 'biggl': case 'biggr': case 'bigg': case 'Bigg': case 'middle': {
        const d = this.next();
        let ch = d ? (d.t === 'cmd' ? (OPS[d.v] || (d.v === '{' || d.v === '}' ? d.v : (d.v === '|' ? '‖' : ''))) : d.v) : '';
        if (ch === '.') ch = '';
        if (c === 'left') {
          const inner = this.parseList(tk => tk.t === 'cmd' && tk.v === 'right');
          let closing = '';
          if (this.isCmd('right')) {
            this.next();
            const e = this.next();
            closing = e ? (e.t === 'cmd' ? (OPS[e.v] || (e.v === '{' || e.v === '}' ? e.v : (e.v === '|' ? '‖' : ''))) : e.v) : '';
            if (closing === '.') closing = '';
          }
          return '<mrow>' + (ch ? '<mo fence="true" stretchy="true">' + esc(ch) + '</mo>' : '') + inner + (closing ? '<mo fence="true" stretchy="true">' + esc(closing) + '</mo>' : '') + '</mrow>';
        }
        if (c === 'right') return ch ? '<mo fence="true">' + esc(ch) + '</mo>' : '';
        const size = /^big/.test(c) ? '1.2em' : (/^Big/.test(c) ? '1.6em' : (/^bigg/.test(c) ? '2.0em' : (/^Bigg/.test(c) ? '2.4em' : '1.2em')));
        return ch ? '<mo stretchy="true" symmetric="true" minsize="' + size + '" maxsize="' + size + '">' + esc(ch) + '</mo>' : '';
      }
      case 'text': case 'textrm': case 'mbox': case 'textbf': case 'textit': {
        const s = this.rawArg();
        const st = c === 'textbf' ? ' mathvariant="bold"' : (c === 'textit' ? ' mathvariant="italic"' : '');
        return '<mtext' + st + '>' + esc(s).replace(/^ /, ' ').replace(/ $/, ' ') + '</mtext>';
      }
      case 'mathrm': case 'operatorname': case 'rm': { const s = this.rawArg(); return '<mi mathvariant="normal">' + esc(s) + '</mi>' + (c === 'operatorname' ? '<mo>&#x2061;</mo>' : ''); }
      case 'mathbf': case 'boldsymbol': case 'bm': { const a = this.parseArg(); return '<mstyle mathvariant="bold">' + a + '</mstyle>'; }
      case 'mathit': { const a = this.parseArg(); return '<mstyle mathvariant="italic">' + a + '</mstyle>'; }
      case 'mathcal': case 'mathscr': { const s = this.rawArg(); return '<mi mathvariant="script">' + esc(s) + '</mi>'; }
      case 'mathbb': { const s = this.rawArg(); const map = { R: 'ℝ', C: 'ℂ', Z: 'ℤ', N: 'ℕ', Q: 'ℚ' }; return '<mi>' + (map[s] || esc(s)) + '</mi>'; }
      case 'boxed': { const a = this.parseArg(); return '<mrow class="tex-boxed" style="border:1.2px solid currentColor;padding:2px 5px;border-radius:2px">' + a + '</mrow>'; }
      case 'color': { const col = this.rawArg(); const a = this.parseList(); return '<mstyle mathcolor="' + esc(COLORS[col] || col) + '">' + a + '</mstyle>'; }
      case 'textcolor': { const col = this.rawArg(); const a = this.parseArg(); return '<mstyle mathcolor="' + esc(COLORS[col] || col) + '">' + a + '</mstyle>'; }
      case 'hl': { const a = this.parseArg(); return '<mrow class="tex-hl">' + a + '</mrow>'; }
      case 'underbrace': case 'overbrace': {
        const a = this.parseArg();
        const over = c === 'overbrace';
        let lab = null;
        if ((!over && this.isCh('_')) || (over && this.isCh('^'))) { this.next(); lab = this.parseArg(); }
        const brace = '<mo stretchy="true">' + (over ? '⏞' : '⏟') + '</mo>';
        const core = over ? '<mover accent="true">' + a + brace + '</mover>' : '<munder accentunder="true">' + a + brace + '</munder>';
        if (!lab) return core;
        return over ? '<mover>' + core + lab + '</mover>' : '<munder>' + core + lab + '</munder>';
      }
      case 'overset': case 'stackrel': { const top = this.parseArg(), base = this.parseArg(); return '<mover>' + base + top + '</mover>'; }
      case 'underset': { const bot = this.parseArg(), base = this.parseArg(); return '<munder>' + base + bot + '</munder>'; }
      case 'bmod': case 'mod': return '<mspace width="0.25em"></mspace><mo>mod</mo><mspace width="0.25em"></mspace>';
      case 'pmod': { const a = this.parseArg(); return '<mspace width="0.4em"></mspace><mo>(</mo><mi mathvariant="normal">mod</mi><mspace width="0.3em"></mspace>' + a + '<mo>)</mo>'; }
      case 'displaystyle': { const a = this.parseList(); return '<mstyle displaystyle="true">' + a + '</mstyle>'; }
      case 'begin': return this.parseEnv(this.rawArg());
      case 'phantom': { const a = this.parseArg(); return '<mphantom>' + a + '</mphantom>'; }
      case 'not': { const a = this.parseAtom(); return a ? a.replace('</mo>', '&#x0338;</mo>') : ''; }
      default: break;
    }
    if (ACCENTS[c]) {
      const a = this.parseArg();
      const stretch = (c === 'overline' || c === 'widehat' || c === 'widetilde') ? ' stretchy="true"' : ' stretchy="false"';
      return '<mover accent="true">' + a + '<mo' + stretch + '>' + ACCENTS[c] + '</mo></mover>';
    }
    if (c === 'underline') { const a = this.parseArg(); return '<munder accentunder="true">' + a + '<mo stretchy="true">_</mo></munder>'; }
    // 未知命令：原样显示（便于发现写错的命令）
    return '<mtext mathcolor="#c00">\\' + esc(c) + '</mtext>';
  };

  /** 矩阵与对齐环境 */
  Parser.prototype.parseEnv = function (name) {
    const rows = [[]];
    let cell = [];
    const endEnv = () => {
      if (this.isCmd('end')) { this.next(); this.rawArg(); return true; }
      return false;
    };
    while (this.p < this.toks.length) {
      if (endEnv()) break;
      const t = this.peek();
      if (t.t === 'ch' && t.v === '&') { this.next(); rows[rows.length - 1].push(cell.join('')); cell = []; continue; }
      if (t.t === 'cmd' && t.v === '\\') { this.next(); rows[rows.length - 1].push(cell.join('')); cell = []; rows.push([]); continue; }
      if (t.t === 'ch' && t.v === '}') { this.next(); continue; }
      const a = this.parseScripted();
      if (a != null) cell.push(a);
    }
    rows[rows.length - 1].push(cell.join(''));
    if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
    const align = name === 'cases' ? ' columnalign="left left"' : (name === 'aligned' || name === 'align' || name === 'align*' ? ' columnalign="right left"' : '');
    const spacing = name === 'aligned' || name === 'align' || name === 'align*' ? ' columnspacing="0"' : ' columnspacing="0.8em"';
    let tbl = '<mtable' + align + spacing + ' rowspacing="0.35em">' + rows.map(r => '<mtr>' + r.map(cc => '<mtd>' + cc + '</mtd>').join('') + '</mtr>').join('') + '</mtable>';
    if (name === 'bmatrix') tbl = '<mrow><mo fence="true">[</mo>' + tbl + '<mo fence="true">]</mo></mrow>';
    else if (name === 'pmatrix') tbl = '<mrow><mo fence="true">(</mo>' + tbl + '<mo fence="true">)</mo></mrow>';
    else if (name === 'vmatrix') tbl = '<mrow><mo fence="true">|</mo>' + tbl + '<mo fence="true">|</mo></mrow>';
    else if (name === 'cases') tbl = '<mrow><mo fence="true" stretchy="true">{</mo>' + tbl + '</mrow>';
    return tbl;
  };

  function wrap(s) { return '<mrow>' + s + '</mrow>'; }

  const cache = new Map();
  /**
   * 渲染 TeX 为 MathML 字符串。
   * @param {string} src TeX 源码
   * @param {boolean} display 是否为独立公式（居中、显示样式）
   */
  function render(src, display) {
    const key = (display ? 'D|' : 'I|') + src;
    if (cache.has(key)) return cache.get(key);
    let body;
    try { body = new Parser(src).parseList(); }
    catch (e) { body = '<mtext mathcolor="#c00">' + esc(src) + '</mtext>'; }
    const out = '<math' + (display ? ' display="block"' : '') + ' class="tex">' + (display ? '<mstyle displaystyle="true">' + body + '</mstyle>' : body) + '</math>';
    if (cache.size > 4000) cache.clear();
    cache.set(key, out);
    return out;
  }

  /**
   * 把一段文本中的 $…$（行内）与 $$…$$（独立）公式替换为 MathML，其余部分做 HTML 转义。
   * allowHTML=true 时不转义非公式部分（用于内部编写的说明文字）。
   */
  function renderText(text, allowHTML) {
    const parts = String(text).split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
    return parts.map(p => {
      if (p.startsWith('$$')) return render(p.slice(2, -2), true);
      if (p.startsWith('$') && p.length > 1) return render(p.slice(1, -1), false);
      return allowHTML ? p : esc(p);
    }).join('');
  }

  UI.tex = { render, renderText, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
