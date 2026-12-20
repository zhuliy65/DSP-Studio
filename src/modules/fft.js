/**
 * DSP Studio · 模块五：FFT 蝶形运算实验室（核心模块）
 * ------------------------------------------------------------
 * 4/8/16/32 点；基 2 DIT、DIF、IFFT（改流图法 + 共轭法）；DIT 与 DIF 并排比较。
 * 蝶形图由 DSP.fft.ditTrace/difTrace 的真实运算记录动态生成；逐个蝶形 / 整级执行、自动播放、调速。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const sup = (n) => UI.supStr(n), sub = (n) => UI.subStr(n);

  const DEFAULTS = { N: 8, algo: 'DIT', seq: '1, 2, 2, 2, 0, 1, 1, 1', showValues: true, showBinary: true, digits: 3, ifftMethod: 'flow' };
  const PRESETS = [
    { name: '8点 v(n)（课件3.7例2）', desc: 'v(n)={1,2,2,2,0,1,1,1}，与知识库 FFT 专题 §2.5 手算一致', p: { N: 8, seq: '1, 2, 2, 2, 0, 1, 1, 1' } },
    { name: '4点 {1,2,3,4}', desc: '期中 2023 五(1) 的结构：X={10,-2+2j,-2,-2-2j}', p: { N: 4, seq: '1, 2, 3, 4' } },
    { name: '16点 单位冲激', desc: 'δ(n)：X(k)=1，观察每级数据如何“扩散”', p: { N: 16, seq: '1' } },
    { name: '16点 余弦', desc: 'cos(2π·3n/16)：只在 k=3、13 出现谱线', p: { N: 16, seq: 'cos(2*pi*3*0/16), cos(2*pi*3*1/16), cos(2*pi*3*2/16), cos(2*pi*3*3/16), cos(2*pi*3*4/16), cos(2*pi*3*5/16), cos(2*pi*3*6/16), cos(2*pi*3*7/16), cos(2*pi*3*8/16), cos(2*pi*3*9/16), cos(2*pi*3*10/16), cos(2*pi*3*11/16), cos(2*pi*3*12/16), cos(2*pi*3*13/16), cos(2*pi*3*14/16), cos(2*pi*3*15/16)' } },
    { name: '32点 斜坡', desc: 'x(n)=n，n=0…31：观察 5 级流图', p: { N: 32, seq: Array.from({ length: 32 }, (_, i) => i).join(', ') } },
    { name: '复数输入', desc: '复数序列同样适用', p: { N: 8, seq: '1+j, 0, -j, 2, 1, -1+j, 0, j' } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let T1 = null, T2 = null;    // 当前流图运算记录（并排时 T2 为 DIF）
    let done = 0, selected = null, xIn = [];

    // ---------- 中间：蝶形图 ----------
    const cells = K.grid(lab.center, { cols: '1fr', rows: '1fr', cells: [{ id: 'a' }] });
    let bfA = null, bfB = null;
    let builtCmp = null;
    function buildDiagrams() {
      const cmp = P.algo === 'CMP';
      if (builtCmp === cmp) return;           // 结构未变，无需重建
      builtCmp = cmp;
      [bfA, bfB].forEach(bf => { if (bf && bf._ro) bf._ro.disconnect(); });
      const wrap = cells.a.fill;
      wrap.innerHTML = '';
      const old = cells.a.querySelector('.plot-toolbar'); if (old) old.remove();
      const g = h('div', { class: 'bfly-pair', style: { gridTemplateColumns: cmp ? '1fr 1fr' : '1fr' } });
      const a = h('div'); g.appendChild(a);
      let b = null;
      if (cmp) { b = h('div'); g.appendChild(b); }
      wrap.appendChild(g);
      bfA = new UI.Butterfly(a, { onSelect: (id) => select(id) });
      bfB = b ? new UI.Butterfly(b, { onSelect: (id) => select(id) }) : null;
      const tb = h('div', { class: 'plot-toolbar always' });
      const mk = (t, title, fn) => { const bt = h('button', { type: 'button', text: t, title }); bt.addEventListener('click', fn); tb.appendChild(bt); };
      mk('⟲', '复位缩放（也可双击图形；滚轮缩放、拖动平移）', () => { [bfA, bfB].forEach(bf => { if (bf) { bf.zoom = { k: 1, tx: 0, ty: 0 }; bf.render(); } }); });
      mk('SVG', '导出蝶形图 SVG', () => api.download('FFT蝶形图_' + (P.algo === 'CMP' ? 'DIT' : P.algo) + '_N' + P.N + '.svg', bfA.toStandaloneSVG(), 'image/svg+xml'));
      if (bfB) mk('SVG(DIF)', '导出右侧 DIF 蝶形图', () => api.download('FFT蝶形图_DIF_N' + P.N + '.svg', bfB.toStandaloneSVG(), 'image/svg+xml'));
      cells.a.appendChild(tb);
    }

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, P, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);
    const pSet = w.panel('算法与输入');
    const nSeg = w.seg('点数 N', [4, 8, 16, 32].map(v => ({ value: v, label: String(v) })), P.N, (v) => { P.N = v; rebuild(true); });
    const aSeg = w.seg('算法', [{ value: 'DIT', label: 'DIT-FFT' }, { value: 'DIF', label: 'DIF-FFT' }, { value: 'IFFT', label: 'IFFT' }, { value: 'CMP', label: 'DIT/DIF 并排' }], P.algo, (v) => { P.algo = v; buildDiagrams(); rebuild(true); });
    const seqIn = w.text('输入序列 x(n)（不足 N 点自动补零；IFFT 模式下先求其 DFT 作为输入 X(k)）', P.seq, (v) => { P.seq = v; rebuild(true); },
      { validate: K.validator(K.parseComplex, (r) => (r.values.length > 32 ? '最多 32 点' : '')) });
    const imSeg = w.seg('IFFT 方法', [{ value: 'flow', label: '改流图 W⁻ᵖ' }, { value: 'conj', label: '共轭法' }], P.ifftMethod, (v) => { P.ifftMethod = v; rebuild(true); });
    const ifftBox = h('div', {}, [imSeg.el]);
    pSet.body.appendChild(nSeg.el); pSet.body.appendChild(aSeg.el); pSet.body.appendChild(seqIn.el); pSet.body.appendChild(ifftBox);
    const vT = w.toggle('显示节点数值', P.showValues, (v) => { P.showValues = v; draw(); });
    const bT = w.toggle('显示倒位序二进制', P.showBinary, (v) => { P.showBinary = v; draw(); });
    const dSel = w.select('数值小数位', [2, 3, 4].map(v => ({ value: v, label: v + ' 位' })), P.digits, (v) => { P.digits = +v; draw(); });
    pSet.body.appendChild(h('div', { class: 'row2' }, [vT.el, bT.el]));
    pSet.body.appendChild(dSel.el);
    side.appendChild(pSet.el);

    const pSel = w.panel('选中蝶形的完整运算');
    const selBox = h('div', { class: 'note' });
    pSel.body.appendChild(selBox);
    side.appendChild(pSel.el);
    const pRule = w.panel('本 N 的结构规律');
    const ruleBox = h('div');
    pRule.body.appendChild(ruleBox);
    side.appendChild(pRule.el);
    const pRes = w.panel('结果与验证');
    const resKv = w.kv([]);
    pRes.body.appendChild(resKv.el);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 2, interval: 700, onStep: (i) => { done = i; selected = i > 0 ? i - 1 : null; draw(); }, labels: (i) => stepLabel(i) });
    const bStageNext = w.button('整级执行 ⇥', () => { const b = stageEndAfter(done); player.go(b); }, { kind: 'ghost', title: '执行完当前这一级的全部蝶形' });
    const bStagePrev = w.button('⇤ 退回上一级', () => { const b = stageStartBefore(done); player.go(b); }, { kind: 'ghost' });
    player.el.insertBefore(bStagePrev, player.el.children[2]);
    player.el.insertBefore(bStageNext, player.el.children[5]);
    const tabs = w.tabs([{ id: 'log', title: '运算记录' }, { id: 'stages', title: '各级数值' }, { id: 'bitrev', title: '倒位序' }, { id: 'why', title: '为什么这样排' }]);
    lab.bottom.appendChild(player.el);
    lab.bottom.appendChild(tabs.el);
    const logTbl = w.table([
      { key: 'id', title: '#', cls: 'c' }, { key: 'm', title: '级 m', cls: 'c' }, { key: 'pair', title: '节点(上,下)', cls: 'c' }, { key: 'J', title: 'J', cls: 'c' },
      { key: 'p', title: '旋转因子', cls: 'c' }, { key: 'a', title: '输入 a（上）' }, { key: 'b', title: '输入 b（下）' }, { key: 't', title: '中间量' },
      { key: 'ot', title: '上输出' }, { key: 'ob', title: '下输出' }
    ], [], { onRowClick: (i) => { player.go(i + 1); } });
    tabs.panes.log.appendChild(logTbl.el);
    const stagesBox = h('div'); tabs.panes.stages.appendChild(stagesBox);
    const bitBox = h('div'); tabs.panes.bitrev.appendChild(bitBox);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(WHY) + '</div>';

    // ---------- 逻辑 ----------
    function totalBf() { return T1 ? T1.M * T1.N / 2 : 0; }
    function stageOf(i) { return T1 ? Math.floor(i / (T1.N / 2)) + 1 : 1; }
    function stageEndAfter(d) { const per = T1.N / 2; return Math.min(totalBf(), (Math.floor(d / per) + 1) * per); }
    /** 退回到上一级的起点：正处在某级中间则退到该级开头，恰在级边界则再退一整级 */
    function stageStartBefore(d) { const per = T1.N / 2; if (d <= 0) return 0; return d % per === 0 ? d - per : Math.floor(d / per) * per; }
    function stepLabel(i) {
      if (!T1) return '';
      if (i === 0) return T1.algo === 'DIT' ? '输入已按倒位序排列，尚未执行蝶形' : '输入为自然顺序，尚未执行蝶形';
      const b = findBf(T1, i - 1);
      return '已执行第 ' + b.stage + ' 级的蝶形（节点 ' + b.top + ',' + b.bot + '，W' + sub(T1.N) + sup(b.p) + '）' + (i === totalBf() ? '　全部完成' : '');
    }
    function findBf(T, id) { for (let m = 1; m <= T.M; m++) { const b = T.stages[m].butterflies.find(x => x.id === id); if (b) return b; } return null; }

    function rebuild(resetProgress) {
      let x;
      try { x = K.parseComplex(P.seq).values; } catch (e) { return; }
      if (x.length > P.N) { UI.toast('输入长度 ' + x.length + ' 大于 N=' + P.N + '，已截断显示前 N 点（请增大 N）', 'warn'); x = x.slice(0, P.N); }
      xIn = x;
      ifftBox.style.display = P.algo === 'IFFT' ? '' : 'none';
      if (P.algo === 'IFFT') {
        const X = DSP.fft.fft(x, P.N);
        T1 = P.ifftMethod === 'flow' ? DSP.fft.ifftFlow(X, P.N, 'DIT').trace : DSP.fft.ditTrace(X.map(C.conj), P.N);
        T1.inverse = true; T1.Xin = X;
        // 共轭法：流图的输入是 X*(k)、输出是 N·x*(n)（之后再取共轭、乘 1/N）；只改标注，不改数值（v1.0.1 一致性检查）
        T1.conj = P.ifftMethod === 'conj';
        T2 = null;
      } else if (P.algo === 'DIF') { T1 = DSP.fft.difTrace(x, P.N); T2 = null; }
      else if (P.algo === 'CMP') { T1 = DSP.fft.ditTrace(x, P.N); T2 = DSP.fft.difTrace(x, P.N); }
      else { T1 = DSP.fft.ditTrace(x, P.N); T2 = null; }
      player.setCount(totalBf() + 1);
      if (resetProgress) { done = 0; selected = null; player.go(0, true); }
      api.store.set('params', P);
      draw();
    }
    function draw() {
      if (!T1) return;
      let ttl;
      if (P.algo === 'IFFT') ttl = P.ifftMethod === 'flow' ? 'IFFT 改流图法：W' + sub(T1.N) + 'ᵖ 全部换成 W' + sub(T1.N) + '⁻ᵖ，输出再乘 1/N' : 'IFFT 共轭法：对 X*(k) 做 DIT-FFT，结果取共轭再乘 1/N';
      else if (P.algo === 'CMP') ttl = 'DIT：输入倒位序、输出自然序（先乘 W 再加减）';
      else ttl = T1.algo === 'DIT' ? 'DIT-FFT：输入倒位序、输出自然序（先乘 W 再加减）' : 'DIF-FFT：输入自然序、输出倒位序（先加减再乘 W）';
      const common = { done, selected, showValues: P.showValues, showBinary: P.showBinary, digits: P.digits };
      bfA.set(Object.assign({ trace: T1, title: ttl + '　N=' + T1.N }, common));
      if (bfB) bfB.set(Object.assign({ trace: T2, title: 'DIF：输入自然序、输出倒位序（先加减再乘 W）　N=' + T2.N }, common));
      updateSel(); updateRules(); updateTables(); updateRes();
    }
    function select(id) { selected = id; draw(); const b = findBf(T1, id); if (b) UI.toast('选中第 ' + b.stage + ' 级蝶形：节点 ' + b.top + '、' + b.bot + (id >= done ? '（尚未执行到此处）' : ''), 'info'); }

    function bfDetail(T, b) {
      const N = T.N, M = T.M, m = b.stage;
      const f = (z) => K.ctex(z, P.digits);
      const dit = T.algo === 'DIT';
      const inv = b.p < 0;
      const pRule = dit ? 'p=J\\cdot2^{M-m}=' + b.J + '\\cdot2^{' + (M - m) + '}=' + Math.abs(b.p) : 'p=J\\cdot2^{m-1}=' + b.J + '\\cdot2^{' + (m - 1) + '}=' + Math.abs(b.p);
      let s = '<div class="kv" style="margin-bottom:4px">' +
        '<div class="kv-row"><div class="kv-k">算法 / 级</div><div class="kv-v">' + T.algo + '，第 ' + m + ' 级（共 ' + M + ' 级）</div></div>' +
        '<div class="kv-row"><div class="kv-k">节点（上，下）</div><div class="kv-v">' + b.top + '，' + b.bot + '（跨距 ' + (b.bot - b.top) + '）</div></div>' +
        '<div class="kv-row"><div class="kv-k">组内序号 J</div><div class="kv-v">' + b.J + '</div></div></div>';
      s += '<div class="formula">' + UI.tex.render(pRule + (inv ? ',\\ \\text{IFFT 取 }W_N^{-p}' : ''), false) + '</div>';
      s += '<div class="formula">' + UI.tex.render('W_{' + N + '}^{' + b.p + '}=e^{' + (b.p > 0 ? '-' : '') + 'j2\\pi\\cdot' + Math.abs(b.p) + '/' + N + '}=' + f(b.w), false) + '</div>';
      s += '<div class="formula">' + UI.tex.render('a=' + f(b.a) + ',\\quad b=' + f(b.b), false) + '</div>';
      if (dit) {
        s += '<div class="formula">' + UI.tex.render('W_{' + N + '}^{' + b.p + '}b=(' + f(b.w) + ')(' + f(b.b) + ')=' + f(b.t), false) + '</div>';
        s += '<div class="formula">' + UI.tex.render('\\text{上}=a+W b=' + f(b.outTop), false) + '<br>' + UI.tex.render('\\text{下}=a-W b=' + f(b.outBot), false) + '</div>';
      } else {
        s += '<div class="formula">' + UI.tex.render('\\text{上}=a+b=' + f(b.outTop), false) + '<br>' + UI.tex.render('a-b=' + f(b.t), false) + '<br>' + UI.tex.render('\\text{下}=(a-b)W_{' + N + '}^{' + b.p + '}=' + f(b.outBot), false) + '</div>';
      }
      return s;
    }
    function updateSel() {
      if (selected == null) { selBox.innerHTML = '点击蝶形图中的任一蝶形（交叉连线处）或在下方运算记录中点一行，查看该蝶形的输入、旋转因子与输出。播放时自动显示刚执行的蝶形。'; return; }
      const b = findBf(T1, selected);
      let s = (selected >= done ? '<span class="badge badge-warn">尚未执行到此处（数值为预先算出）</span>' : '<span class="badge badge-ok">已执行</span>') + bfDetail(T1, b);
      if (T2) { const b2 = findBf(T2, selected); s += '<hr><b>同位置的 DIF 蝶形</b>' + bfDetail(T2, b2); }
      selBox.innerHTML = s;
    }
    function updateRules() {
      const N = P.N, M = Math.log2(N);
      let s = '<table class="tbl" style="font-size:.9em"><thead><tr><th class="c">级 m</th><th class="c">DIT 跨距</th><th class="l">DIT 指数 p</th><th class="c">DIF 跨距</th><th class="l">DIF 指数 p</th></tr></thead><tbody>';
      for (let m = 1; m <= M; m++) {
        const ditP = K.range(0, (1 << (m - 1)) - 1).map(J => J * (1 << (M - m)));
        const difP = K.range(0, (N >> m) - 1).map(J => J * (1 << (m - 1)));
        const cur = selected != null && findBf(T1, selected).stage === m;
        s += '<tr class="' + (cur ? 'hl' : '') + '"><td class="c">' + m + '</td><td class="c">' + (1 << (m - 1)) + '</td><td class="l">' + short(ditP) + '</td><td class="c">' + (N >> m) + '</td><td class="l">' + short(difP) + '</td></tr>';
      }
      s += '</tbody></table>';
      const oc = DSP.fft.opCounts(N);
      s += '<div class="note" style="margin-top:6px">级数 ' + UI.tex.render('M=\\log_2N=' + M, false) + '，每级 ' + UI.tex.render('N/2=' + N / 2, false) + ' 个蝶形，共 ' + UI.tex.render('\\frac N2\\log_2N=' + oc.totalButterflies, false) + ' 个。<br>复乘：FFT ' + oc.fftMul + ' 次，直接 DFT ' + oc.dftMul + ' 次；复加：FFT ' + oc.fftAdd + '，DFT ' + oc.dftAdd + '（课程计数口径，含 ' + UI.tex.render('W^0', false) + ' 等平凡乘法）。</div>';
      ruleBox.innerHTML = s;
    }
    function short(a) { return a.length > 8 ? a.slice(0, 4).join(',') + ',…,' + a[a.length - 1] : a.join(','); }
    function updateRes() {
      const ref = P.algo === 'IFFT' ? null : DSP.dft.dft(xIn, P.N);
      const items = [{ k: '点数 / 级数', v: P.N + ' / ' + Math.log2(P.N) }, { k: '已执行蝶形', v: done + ' / ' + totalBf() + '（第 ' + (done === 0 ? 0 : stageOf(done - 1)) + ' 级）' }];
      if (P.algo !== 'IFFT') {
        const out = T1.output;
        const err = Math.max(...out.map((z, k) => C.abs(C.sub(z, ref[k]))));
        items.push({ k: '与定义式 DFT 的最大偏差', v: err.toExponential(2), cls: err < 1e-9 ? 'ok' : 'bad' });
        if (T2) { const e2 = Math.max(...T2.output.map((z, k) => C.abs(C.sub(z, ref[k])))); items.push({ k: 'DIF 与定义式偏差', v: e2.toExponential(2), cls: e2 < 1e-9 ? 'ok' : 'bad' }); }
        if (done === totalBf()) items.push({ k: '输出 X(k)', v: K.seqStr(out, P.digits) });
      } else {
        const xr = P.ifftMethod === 'flow' ? T1.output.map(z => C.scale(z, 1 / P.N)) : T1.output.map(z => C.scale(C.conj(z), 1 / P.N));
        const orig = K.range(0, P.N - 1).map(n => xIn[n] || C.c(0, 0));
        const err = Math.max(...xr.map((z, n) => C.abs(C.sub(z, orig[n]))));
        items.push({ k: '输入 X(k)', v: K.seqStr(T1.Xin, P.digits) });
        items.push({ k: P.ifftMethod === 'flow' ? '流图输出 × 1/N' : '共轭 × 1/N', v: done === totalBf() ? K.seqStr(xr, P.digits) : '（执行完全部蝶形后显示）' });
        items.push({ k: '与原序列的最大偏差', v: err.toExponential(2), cls: err < 1e-9 ? 'ok' : 'bad' });
      }
      resKv.set(items);
    }
    function updateTables() {
      const f = (z) => K.fc(z, P.digits);
      const rows = [];
      for (let m = 1; m <= T1.M; m++) T1.stages[m].butterflies.forEach(b => {
        rows.push({ id: b.id + 1, m, pair: b.top + ', ' + b.bot, J: b.J, p: 'W' + sub(T1.N) + sup(b.p), a: f(b.a), b: f(b.b), t: (T1.algo === 'DIT' ? 'Wb=' : 'a−b=') + f(b.t), ot: f(b.outTop), ob: f(b.outBot), _cls: b.id >= done ? 'dim' : '' });
      });
      logTbl.set(rows, selected);
      // 各级数值
      let s = '<table class="tbl"><thead><tr><th class="c">位置</th>' + T1.stages.map((st, m) => '<th>' + (m === 0 ? (T1.algo === 'DIT' ? '输入（倒位序）' : '输入（自然序）') : '第 ' + m + ' 级输出') + '</th>').join('') + '<th>' + (T1.algo === 'DIT' ? '对应 X(k)' : '对应 X(k)（倒位序）') + '</th></tr></thead><tbody>';
      for (let i = 0; i < T1.N; i++) {
        s += '<tr><td class="c">' + i + '</td>' + T1.stages.map((st, m) => { const ready = m === 0 || T1.stages[m].butterflies.find(b => b.top === i || b.bot === i).id < done; return '<td class="' + (ready ? '' : 'muted') + '">' + (ready ? f(st.values[i]) : '·') + '</td>'; }).join('') + '<td class="c">' + (T1.inverse ? (T1.conj ? 'N·x*(' : 'N·x(') : 'X(') + (T1.algo === 'DIT' ? i : T1.order[i]) + ')</td></tr>';
      }
      stagesBox.innerHTML = s + '</tbody></table>';
      // 倒位序
      const M = T1.M;
      let t = '<div class="note">二进制位反转：位置 i 写成 ' + M + ' 位二进制，反过来读得到应放入的输入下标。' + (T1.algo === 'DIT' ? 'DIT 在<b>输入端</b>倒位序。' : 'DIF 在<b>输出端</b>倒位序。') + '</div><table class="tbl" style="width:auto"><thead><tr><th class="c">位置 i</th><th class="c">二进制</th><th class="c">倒位</th><th class="c">' + (T1.algo === 'DIT' ? '放入 x(·)' : '得到 X(·)') + '</th></tr></thead><tbody>';
      for (let i = 0; i < T1.N; i++) t += '<tr><td class="c">' + i + '</td><td class="c">' + i.toString(2).padStart(M, '0') + '</td><td class="c">' + T1.order[i].toString(2).padStart(M, '0') + '</td><td class="c">' + T1.order[i] + '</td></tr>';
      bitBox.innerHTML = t + '</tbody></table><div class="note" style="margin-top:6px">倒位序：' + T1.order.join(', ') + '</div>';
    }
    function applyParams(p) {
      Object.assign(P, p);
      nSeg.set(P.N, true); aSeg.set(P.algo, true); seqIn.set(P.seq, true); imSeg.set(P.ifftMethod, true); vT.set(P.showValues, true); bT.set(P.showBinary, true); dSel.set(P.digits, true);
      buildDiagrams();
      rebuild(true);
    }
    buildDiagrams();
    rebuild(true);
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      action(a) { if (a === 'dit8') applyParams(Object.assign({}, DEFAULTS)); },
      exportData() {
        const stages = T1.stages.map(st => st.values.map(z => [z.re, z.im]));
        const bfs = [];
        for (let m = 1; m <= T1.M; m++) T1.stages[m].butterflies.forEach(b => bfs.push({ stage: m, top: b.top, bot: b.bot, p: b.p, a: [b.a.re, b.a.im], b: [b.b.re, b.b.im], outTop: [b.outTop.re, b.outTop.im], outBot: [b.outBot.re, b.outBot.im] }));
        return { json: { params: P, algo: T1.algo, order: T1.order, stages, butterflies: bfs, output: T1.output.map(z => [z.re, z.im]) },
          csv: K.csv(['stage', 'top', 'bot', 'p', 'a', 'b', 'outTop', 'outBot'], bfs.map(b => [b.stage, b.top, b.bot, b.p, C.fmt(C.from(b.a), 6), C.fmt(C.from(b.b), 6), C.fmt(C.from(b.outTop), 6), C.fmt(C.from(b.outBot), 6)])) };
      }
    };
  }

  const WHY = `
**为什么 DIT 需要倒位序？** DIT 把 $x(n)$ 按 $n$ 的奇偶分成两半，再把每一半继续按奇偶分……每拆一次都按下标**最低位**分组。拆到 2 点时，原下标的二进制被“从低位到高位”依次用作分组依据，所以存放顺序正好是二进制**反过来读**。原位运算要求第一级的两个输入相邻存放，于是输入端必须先按倒位序重排；DIF 正好相反，倒位序出现在输出端。

**为什么每级跨距是 $2^{m-1}$（DIT）或 $N/2^m$（DIF）？** DIT 第 1 级做的是 2 点 DFT（相邻两点），第 2 级把两个 2 点 DFT 合成 4 点 DFT（相距 2），……第 $m$ 级合成 $2^m$ 点 DFT，上下两半相距 $2^{m-1}$。DIF 从整体开始对半拆，第 1 级上下两半相距 $N/2$，每级减半。

**旋转因子指数怎样确定？** DIT 第 $m$ 级合成 $2^m$ 点 DFT，需要 $W_{2^m}^J=W_N^{J\\cdot2^{M-m}}$，$J=0\\sim2^{m-1}-1$，所以 $p=J\\cdot2^{M-m}$。DIF 第 $m$ 级处理的子序列长 $N/2^{m-1}$，用 $W_{N/2^{m-1}}^J=W_N^{J\\cdot2^{m-1}}$。**结论：DIT 第 1 级只有 $W_N^0$，最后一级 $W_N^0\\sim W_N^{N/2-1}$；DIF 正好倒过来。**

**为什么每级 $N/2$ 个蝶形、总数 $\\frac N2\\log_2N$？** 每个蝶形处理 2 个数据，每级每个数据恰好参与一次，所以每级 $N/2$ 个；共 $\\log_2N$ 级。

**DIT 与 DIF 的旋转因子作用位置**：DIT 蝶形 $X=a+W b$、$a-Wb$（先乘后加减，$W$ 在下支路**输入端**）；DIF 蝶形 $a+b$、$(a-b)W$（先加减后乘，$W$ 在下支路**输出端**）。
`;
  const theory = `
## 基 2 FFT：把 $N$ 点 DFT 拆成 $\\log_2N$ 级蝶形

直接按定义计算 $N$ 点 DFT 需要 $N^2$ 次复乘；基 2 FFT 利用 $W_N$ 的**周期性**、**对称性** $W_N^{p+N/2}=-W_N^p$ 与**可约性** $W_N^{2p}=W_{N/2}^p$，把运算量降到 $\\frac N2\\log_2N$ 次复乘。

### DIT（时域抽取）：按 $n$ 的奇偶拆输入
令 $g(r)=x(2r)$，$h(r)=x(2r+1)$，它们的 $N/2$ 点 DFT 为 $G(k)$、$H(k)$：
$$X(k)=G(k)+W_N^kH(k),\\qquad X\\left(k+\\tfrac N2\\right)=G(k)-W_N^kH(k),\\quad 0\\le k\\le\\tfrac N2-1$$
这一对式子就是 **DIT 蝶形**：下支路先乘 $W_N^k$，再与上支路相加、相减。

### DIF（频域抽取）：按 $k$ 的奇偶拆输出（先把输入前后对半）
$$X(2r)=\\sum_{n=0}^{N/2-1}\\left[x(n)+x\\left(n+\\tfrac N2\\right)\\right]W_{N/2}^{nr},\\quad X(2r+1)=\\sum_{n=0}^{N/2-1}\\left[x(n)-x\\left(n+\\tfrac N2\\right)\\right]W_N^nW_{N/2}^{nr}$$
**DIF 蝶形**：上 $=a+b$，下 $=(a-b)W_N^p$——先加减、后乘。

### 每级规律（级号 $m=1\\sim M$，$M=\\log_2N$）

| | DIT（输入倒位序、输出自然序） | DIF（输入自然序、输出倒位序） |
| --- | --- | --- |
| 跨距 | $2^{m-1}$ | $N/2^m$ |
| 旋转因子 | $W_N^p$，$p=J\\cdot2^{M-m}$，$J=0\\sim2^{m-1}-1$ | $W_N^p$，$p=J\\cdot2^{m-1}$，$J=0\\sim N/2^m-1$ |
| 第 1 级 | 只有 $W_N^0$ | $W_N^0\\sim W_N^{N/2-1}$ |
| 最后一级 | $W_N^0\\sim W_N^{N/2-1}$ | 只有 $W_N^0$ |
| 每级蝶形数 | $N/2$ | $N/2$ |

### IFFT
1. **改流图法**：把正变换流图中所有 $W_N^p$ 换成 $W_N^{-p}$，输出再乘 $\\frac1N$。
2. **共轭法**：$x(n)=\\frac1N\\{\\mathrm{FFT}[X^*(k)]\\}^*$——不用改流图，一套 FFT 程序正逆通用。

### 运算量（课程计数口径）
直接 DFT：复乘 $N^2$、复加 $N(N-1)$；基 2 FFT：复乘 $\\frac N2\\log_2N$、复加 $N\\log_2N$（把 $W_N^0=1$ 等平凡乘法也计入）。例：$N=2048$ 共 11 级，每级 1024 个蝶形。

> [!src] 依据
> 知识库《FFT专题》§2–§6（课件 3.6、期中 2023 一.8、一.9、五）。预设“8 点 v(n)”的每级中间结果与知识库 §2.5、§3.3 的手算完全一致。
`;
  const mistakes = `
## FFT 常见错误

| 错误 | 正确做法 |
| --- | --- |
| DIT 输入按自然顺序画 | 常用原位形式：DIT **输入倒位序、输出自然序**；DIF 输入自然序、输出倒位序 |
| 旋转因子指数取错 | DIT 第 $m$ 级 $p=J\\cdot2^{M-m}$；DIF 第 $m$ 级 $p=J\\cdot2^{m-1}$。也可用“上节点序号左移 $M-m$ 位取低 $M$ 位”（DIT） |
| DIF 把 $W$ 乘在减法之前 | DIF：先算 $a-b$，再乘 $W$；DIT：先 $Wb$，再加减 |
| 每级蝶形数写成 $N$ | 每级 $N/2$ 个，共 $\\frac N2\\log_2N$ 个 |
| $W_8^3$ 算错 | $W_8^3=e^{-j3\\pi/4}=-\\frac{\\sqrt2}{2}-j\\frac{\\sqrt2}{2}$；$W_8^1=\\frac{\\sqrt2}{2}-j\\frac{\\sqrt2}{2}$；$W_8^2=-j$ |
| IFFT 漏乘 $\\frac1N$ 或漏第二次共轭 | $x=\\frac1N\\{\\mathrm{FFT}[X^*]\\}^*$ |
| 以为 DIT、DIF 运算量不同 | 级数、每级蝶形数、复乘次数都相同，只是旋转因子位置和排序位置不同 |
`;
  const examples = [
    { title: '4 点 DIT-FFT：$x(n)=\\{1,2,3,4\\}$', source: '知识库《FFT专题》§2.4；期中 2023 五(1) 结构',
      body: '画出 4 点 DIT 流图并逐级计算。',
      steps: ['倒位序输入：$x(0),x(2),x(1),x(3)=1,3,2,4$。', '第 1 级（跨距 1，只用 $W_4^0=1$）：$1+3=4$，$1-3=-2$；$2+4=6$，$2-4=-2$。', '第 2 级上蝶形（$W_4^0$）：$4+6=10=X(0)$，$4-6=-2=X(2)$。', '第 2 级下蝶形（$W_4^1=-j$）：$W_4^1\\cdot(-2)=2j$；$X(1)=-2+2j$，$X(3)=-2-2j$。'],
      load: { N: 4, seq: '1, 2, 3, 4', algo: 'DIT' } },
    { title: '8 点 DIT 第 3 级：$v(n)=\\{1,2,2,2,0,1,1,1\\}$', source: '知识库《FFT专题》§2.5（课件 3.7 例 2）',
      body: '已知第 2 级输出 $\\{4,1-j,-2,1+j,\\ 6,1-j,0,1+j\\}$，求最终 $V(k)$。',
      steps: ['第 3 级跨距 4，旋转因子 $W_8^0\\sim W_8^3$（$p=J$）。', '$k=0$：$4\\pm6\\Rightarrow V(0)=10,\\ V(4)=-2$。', '$k=1$：$W_8^1(1-j)=-\\sqrt2j$；$V(1)=1-2.4142j$，$V(5)=1+0.4142j$。', '$k=2$：$W_8^2\\cdot0=0$；$V(2)=V(6)=-2$。', '$k=3$：$W_8^3(1+j)=-\\sqrt2j$；$V(3)=1-0.4142j$，$V(7)=1+2.4142j$。'],
      load: { N: 8, seq: '1, 2, 2, 2, 0, 1, 1, 1', algo: 'DIT' } },
    { title: '8 点 DIF 第 1 级', source: '知识库《FFT专题》§3.3',
      body: '同一序列做 DIF，求第 1 级输出。',
      steps: ['$a=v(n)$，$b=v(n+4)$，下支路乘 $W_8^n$（$n=0\\sim3$）。', '$n=1$：$2+1=3$，$(2-1)W_8^1=0.7071-0.7071j$；$n=3$：$(2-1)W_8^3=-0.7071-0.7071j$。', '结果 $\\{1,3,3,3,\\ 1,0.7071-0.7071j,-j,-0.7071-0.7071j\\}$；最终输出为倒位序 $X(0),X(4),X(2),X(6),X(1),X(5),X(3),X(7)$。'],
      load: { N: 8, seq: '1, 2, 2, 2, 0, 1, 1, 1', algo: 'DIF' } },
    { title: '级数与蝶形数', source: '期中 2023 一.8、一.9 题型', body: '$N=2048$ 的基 2 FFT 共几级？每级几个蝶形？复乘多少次？',
      steps: ['$2048=2^{11}$，共 11 级。', '每级 $N/2=1024$ 个蝶形（DIT、DIF 相同）。', '复乘 $\\frac N2\\log_2N=1024\\times11=11264$ 次（直接 DFT 约 $4.19\\times10^6$ 次）。'] }
  ];

  // ---------- 练习 ----------
  const practice = { generators: [
    { id: 'bitrev', title: '倒位序', make(r) {
      const N = [8, 16][DSP.exam.randInt(r, 0, 1)];
      const M = Math.log2(N);
      const pos = [DSP.exam.randInt(r, 1, N - 2), DSP.exam.randInt(r, 1, N - 2)];
      const ord = DSP.fft.bitReversedOrder(N);
      // v1.0.1（S13）：明确“存储下标从 0 开始编号”，并给出下标 0、1 的对照，避免把“第 1 个”理解成首位
      // 对照示例用下标 0 与一个“未被提问”的下标（通常是 1），避免示例直接给出答案（v1.0.1 一致性检查）
      const ex = [1, N - 1, 2, N - 2].find(q => pos.indexOf(q) < 0);
      return { title: N + ' 点倒位序', statement: N + ' 点 DIT-FFT 的输入按倒位序存放，存储位置用**从 0 开始的下标**编号（例如下标 0 放 $x(0)$，下标 ' + ex + ' 放 $x(' + ord[ex] + ')$）。求存储下标 ' + pos[0] + ' 与存储下标 ' + pos[1] + ' 分别放入 $x(\\cdot)$ 的哪个下标。',
        fields: pos.map((p, i) => ({ key: 'p' + i, label: '\\text{存储下标 }' + p + '\\to x(?)', answer: ord[p], integer: true, hint: '$' + p + '$ 的 ' + M + ' 位二进制为 $' + p.toString(2).padStart(M, '0') + '$，反过来读' })),
        solution: pos.map(p => '存储下标 ' + p + '：$' + p.toString(2).padStart(M, '0') + '\\to' + ord[p].toString(2).padStart(M, '0') + '$，放 $x(' + ord[p] + ')$').join('；') + '。完整倒位序：' + ord.join(', ') };
    } },
    { id: 'twiddle', title: '旋转因子指数', make(r) {
      const N = [8, 16, 32][DSP.exam.randInt(r, 0, 2)];
      const M = Math.log2(N);
      const algo = r() < 0.5 ? 'DIT' : 'DIF';
      const m = DSP.exam.randInt(r, 1, M);
      const tr = algo === 'DIT' ? DSP.fft.ditTrace([1], N) : DSP.fft.difTrace([1], N);
      const bfs = tr.stages[m].butterflies;
      const b = bfs[DSP.exam.randInt(r, 0, bfs.length - 1)];
      return { title: algo + ' 旋转因子', statement: N + ' 点 ' + algo + '-FFT 第 ' + m + ' 级，上节点为 ' + b.top + ' 的蝶形：求它的下节点序号与旋转因子指数 $p$（即 $W_{' + N + '}^p$）。',
        fields: [{ key: 'bot', label: '\\text{下节点}', answer: b.bot, integer: true, hint: algo === 'DIT' ? '跨距 $2^{m-1}=' + (1 << (m - 1)) + '$' : '跨距 $N/2^m=' + (N >> m) + '$' },
          { key: 'p', label: 'p', answer: b.p, integer: true, hint: algo === 'DIT' ? '$p=J\\cdot2^{M-m}$，$J$ 为节点在本组内的序号（上节点序号对 $2^{m-1}$ 取余）' : '$p=J\\cdot2^{m-1}$，$J$ 为上节点序号对 $N/2^m$ 取余' }],
        solution: '跨距 ' + (b.bot - b.top) + '，下节点 ' + b.bot + '；$J=' + b.J + '$，' + (algo === 'DIT' ? '$p=J\\cdot2^{M-m}=' + b.J + '\\cdot2^{' + (M - m) + '}=' + b.p + '$' : '$p=J\\cdot2^{m-1}=' + b.J + '\\cdot2^{' + (m - 1) + '}=' + b.p + '$') };
    } },
    { id: 'fft4', title: '4 点 DIT 逐级', make(r) {
      const x = [0, 0, 0, 0].map(() => DSP.exam.randInt(r, -3, 4));
      const tr = DSP.fft.ditTrace(x, 4);
      const s1 = tr.stages[1].values, s2 = tr.stages[2].values;
      return { title: '4 点 DIT-FFT 逐级计算', statement: '$x(n)=\\{' + x.join(',') + '\\}$，用 4 点 DIT-FFT（输入倒位序 $x(0),x(2),x(1),x(3)$）计算。填写第 1 级输出（按存储位置 0～3）与最终 $X(1)$、$X(3)$。',
        fields: [0, 1, 2, 3].map(i => ({ key: 's' + i, label: '\\text{第1级}[' + i + ']', answer: s1[i], hint: '第 1 级只用 $W_4^0=1$：相邻两点相加、相减' })).concat([{ key: 'X1', label: 'X(1)', answer: s2[1], hint: '第 2 级下蝶形用 $W_4^1=-j$' }, { key: 'X3', label: 'X(3)', answer: s2[3] }]),
        solution: '倒位序输入 $\\{' + [x[0], x[2], x[1], x[3]].join(',') + '\\}$；第 1 级 $\\{' + s1.map(z => K.ctex(z)).join(',') + '\\}$；第 2 级 $X=\\{' + s2.map(z => K.ctex(z)).join(',') + '\\}$。' };
    } },
    { id: 'count', title: '级数与运算量', make(r) {
      const M = DSP.exam.randInt(r, 5, 12), N = 1 << M;
      return { title: '基 2 FFT 运算量', statement: '$N=' + N + '$ 点基 2 FFT：求级数、每级蝶形数、复数乘法次数（课程口径 $\\frac N2\\log_2N$）。',
        fields: [{ key: 'M', label: 'M', answer: M, integer: true, hint: '$M=\\log_2N$' }, { key: 'b', label: '\\text{每级蝶形}', answer: N / 2, integer: true }, { key: 'mul', label: '\\text{复乘}', answer: N / 2 * M, integer: true }],
        solution: '$M=' + M + '$，每级 $' + N / 2 + '$ 个蝶形，复乘 $' + (N / 2 * M) + '$ 次（直接 DFT 为 $N^2=' + N * N + '$ 次）。' };
    } }
  ] };

  UI.registerModule({ id: 'fft', title: 'FFT 蝶形运算实验室', nav: 'FFT 蝶形实验室', icon: 'fft', group: '第一阶段 · 核心算法',
    desc: 'DIT / DIF / IFFT · 倒位序 · 跨距 · 旋转因子指数', theory, mistakes, examples, practice, mount });
})();
