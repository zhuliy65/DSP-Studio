/**
 * DSP Studio · 模块一：序列与基本运算
 * ------------------------------------------------------------
 * 支持负起点序列；运算：平移 x(n−m)、翻转 x(−n)、翻转+平移 x(m−n)（两种正确顺序 + 一种典型错误顺序对照）、
 * 周期延拓 x̃(n)=Σx(n+rN) 与主值区间、两序列相加/相乘。每一步用动画把样本从旧位置移到新位置。
 * 数学全部来自 DSP.seq（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const K = UI.kit, h = UI.h, w = UI.w;
  const fmt = (v) => K.fn(v, 4);
  const S = DSP.seq;

  const DEFAULTS = { gen: 'custom', x: '1, 2↑, 3, 4', n0: -1, op: 'flipShift', m: 2, path: 'A', N: 4, y: '1, 1, 1', yn0: 0, gN: 4, a: 0.8, w0: 0.25, g1: -3, g2: 10 };
  const PRESETS = [
    { name: 'x(m−n)：先翻转再右移', desc: 'x(n)={1, 2↑, 3, 4}，m=2：x(−n) 再整体右移 2', p: { op: 'flipShift', path: 'A', m: 2 } },
    { name: 'x(m−n)：先左移再翻转', desc: '同一结果的另一条正确路径：x(n+m) 再翻转', p: { op: 'flipShift', path: 'B', m: 2 } },
    { name: '典型错误：先右移再翻转', desc: '先得 x(n−m) 再翻转，得到的是 x(−n−m) ≠ x(m−n)', p: { op: 'flipShift', path: 'W', m: 2 } },
    { name: '延迟 x(n−3)', desc: 'm>0 右移（延迟）', p: { op: 'shift', m: 3 } },
    { name: '超前 x(n+2)', desc: 'm=−2：左移（超前）', p: { op: 'shift', m: -2 } },
    { name: '翻转 x(−n)', desc: '以 n=0 为轴镜像，起点变为 −(原终点)', p: { op: 'flip' } },
    { name: '周期延拓 N=4', desc: 'x̃(n)=Σx(n+rN)，主值区间 0～3', p: { op: 'period', N: 4, x: '1, 2, 3, 4', n0: 0 } },
    { name: '延拓混叠 N=3', desc: '序列长 4 > N=3：相邻周期重叠相加', p: { op: 'period', N: 3, x: '1, 2, 3, 4', n0: 0 } },
    { name: 'R₄(n)·aⁿ', desc: '两序列逐点相乘', p: { op: 'mul', gen: 'expo', a: 0.8, y: '1, 1, 1, 1', yn0: 0 } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let X = null, ST = [], cur = 0, cancel = null;

    const cells = K.grid(lab.center, { cols: '1fr', rows: '1fr 1fr 1fr', cells: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    const plots = ['a', 'b', 'c'].map((id, i) => K.plot(cells[id], { title: '', xLabel: 'n', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '序列运算_' + (i + 1) }));

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);

    const pIn = w.panel('序列 x(n)');
    const genSeg = w.select('来源', [{ value: 'custom', label: '自定义（可负起点）' }, { value: 'delta', label: '单位冲激 δ(n)' }, { value: 'step', label: '单位阶跃 u(n)' }, { value: 'rect', label: '矩形序列 R_N(n)' }, { value: 'expo', label: '实指数 aⁿu(n)' }, { value: 'cos', label: '余弦 cos(ω₀n)' }], P.gen, (v) => { P.gen = v; syncVis(); recompute(true); });
    const xIn = w.text('x(n)（逗号分隔；在 n=0 的那一项前或后加 ↑ 或 @）', P.x, (v) => { P.x = v; try { const r = K.parseReal(v); if (r.zeroIndex != null) { P.n0 = -r.zeroIndex; n0N.set(P.n0, true); } } catch (e) {} recompute(true); },
      { validate: K.validator(K.parseReal, (r) => (r.values.length > 30 ? '最多 30 点' : '')) });
    const n0N = w.num('起点 n₀（第一项的下标）', { value: P.n0, min: -30, max: 30, step: 1, int: true, onChange: (v) => { P.n0 = v; recompute(true); } });
    const customBox = h('div', {}, [xIn.el, n0N.el]);
    const gNN = w.num('R_N 的 N', { value: P.gN, min: 1, max: 20, step: 1, int: true, onChange: (v) => { P.gN = v; recompute(true); } });
    const aN = w.num('a', { value: P.a, min: -2, max: 2, step: 0.05, onChange: (v) => { P.a = v; recompute(true); } });
    const w0N = w.num('ω₀（×π）', { value: P.w0, min: 0, max: 2, step: 0.05, onChange: (v) => { P.w0 = v; recompute(true); } });
    const g1N = w.num('显示起点', { value: P.g1, min: -30, max: 0, step: 1, int: true, onChange: (v) => { P.g1 = v; recompute(true); } });
    const g2N = w.num('显示终点', { value: P.g2, min: 1, max: 30, step: 1, int: true, onChange: (v) => { P.g2 = v; recompute(true); } });
    const genBox = h('div', {}, [gNN.el, aN.el, w0N.el, h('div', { class: 'row2' }, [g1N.el, g2N.el]), K.note('冲激、阶跃、指数、余弦为无限长或无限区间序列，这里只截取显示区间内的样本参与运算。')]);
    [genSeg.el, customBox, genBox].forEach(e => pIn.body.appendChild(e));
    side.appendChild(pIn.el);

    const pOp = w.panel('运算');
    const opSel = w.select('运算类型', [{ value: 'shift', label: '平移 x(n−m)' }, { value: 'flip', label: '翻转 x(−n)' }, { value: 'flipShift', label: '翻转 + 平移 x(m−n)' }, { value: 'period', label: '周期延拓 x̃(n) 与主值区间' }, { value: 'add', label: '相加 x(n)+y(n)' }, { value: 'mul', label: '相乘 x(n)·y(n)' }], P.op, (v) => { P.op = v; syncVis(); recompute(true); });
    const mN = w.num('m', { value: P.m, min: -20, max: 20, step: 1, int: true, slider: true, sliderMin: -8, sliderMax: 8, onChange: (v) => { P.m = v; recompute(false); } });
    const pathSeg = w.seg('x(m−n) 的求法', [{ value: 'A', label: '先翻转再右移 m' }, { value: 'B', label: '先左移 m 再翻转' }, { value: 'W', label: '错误：先右移再翻转' }], P.path, (v) => { P.path = v; recompute(true); });
    const NN = w.num('周期 N', { value: P.N, min: 1, max: 20, step: 1, int: true, slider: true, sliderMin: 1, sliderMax: 12, onChange: (v) => { P.N = v; recompute(false); } });
    const yIn = w.text('y(n)', P.y, (v) => { P.y = v; try { const r = K.parseReal(v); if (r.zeroIndex != null) { P.yn0 = -r.zeroIndex; yn0N.set(P.yn0, true); } } catch (e) {} recompute(true); }, { validate: K.validator(K.parseReal) });
    const yn0N = w.num('y(n) 起点', { value: P.yn0, min: -30, max: 30, step: 1, int: true, onChange: (v) => { P.yn0 = v; recompute(true); } });
    const yBox = h('div', {}, [yIn.el, yn0N.el]);
    [opSel.el, mN.el, pathSeg.el, NN.el, yBox].forEach(e => pOp.body.appendChild(e));
    side.appendChild(pOp.el);

    const pRes = w.panel('结果');
    const resKv = w.kv([]);
    const expl = h('div', { class: 'note', style: { marginTop: '6px' } });
    pRes.body.appendChild(resKv.el); pRes.body.appendChild(expl);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 3, interval: 1300, onStep: (i) => { const prev = cur; cur = i; draw(i > prev); }, labels: (i) => (ST[i] ? ST[i].label : '') });
    const tabs = w.tabs([{ id: 'map', title: '样本对应表' }, { id: 'why', title: '顺序为什么重要' }]);
    lab.bottom.appendChild(player.el); lab.bottom.appendChild(tabs.el);
    const mapBox = h('div', { class: 'tbl-wrap' }); tabs.panes.map.appendChild(mapBox);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(WHY) + '</div>';

    function syncVis() {
      const custom = P.gen === 'custom';
      customBox.style.display = custom ? '' : 'none';
      genBox.style.display = custom ? 'none' : '';
      gNN.el.style.display = P.gen === 'rect' ? '' : 'none';
      aN.el.style.display = P.gen === 'expo' ? '' : 'none';
      w0N.el.style.display = P.gen === 'cos' ? '' : 'none';
      mN.el.style.display = ['shift', 'flipShift'].indexOf(P.op) >= 0 ? '' : 'none';
      pathSeg.el.style.display = P.op === 'flipShift' ? '' : 'none';
      NN.el.style.display = P.op === 'period' ? '' : 'none';
      yBox.style.display = ['add', 'mul'].indexOf(P.op) >= 0 ? '' : 'none';
    }
    function source() {
      if (P.gen === 'custom') { const r = K.parseReal(P.x); return S.seq(P.n0, r.values); }
      const a = P.g1, b = P.g2;
      if (P.gen === 'delta') return S.impulse(a, b, 0);
      if (P.gen === 'step') return S.step(a, b, 0);
      if (P.gen === 'rect') return S.seq(a, K.range(a, b).map(n => (n >= 0 && n < P.gN ? 1 : 0)));
      if (P.gen === 'expo') return S.expo(a, b, 1, P.a, true);
      return S.sinusoid(a, b, 1, P.w0 * Math.PI, 0, 'cos');
    }
    const xname = () => ({ custom: 'x', delta: 'δ', step: 'u', rect: 'R' + UI.subStr(P.gN), expo: 'x', cos: 'x' })[P.gen] || 'x';

    // 每个阶段：{label, title, items:[{pos, v, from, key}], name, color, result?:{n0,x}}
    function recompute(resetStep) {
      try { X = source(); } catch (e) { return; }
      const ks = X.x.map((v, i) => X.n0 + i);
      const base = { label: '原序列 x(n)', title: '原序列 x(n)，n = ' + X.n0 + '～' + S.lastIndex(X), items: ks.map((k, i) => ({ k, pos: k, v: X.x[i] })), color: 'var(--c-x)', name: 'x(n)' };
      const m = P.m;
      ST = [base];
      if (P.op === 'shift') {
        ST.push({ label: (m >= 0 ? '右移 ' + m + '（延迟）' : '左移 ' + (-m) + '（超前）') + ' → x(n' + (m >= 0 ? '−' + m : '+' + (-m)) + ')', title: 'y(n) = x(n' + (m >= 0 ? '−' + m : '+' + (-m)) + ')：每个样本 x(k) 移到 n = k' + (m >= 0 ? '+' + m : '−' + (-m)), items: base.items.map(it => ({ k: it.k, pos: it.k + m, v: it.v })), color: 'var(--c-y)', name: 'x(n−m)', final: true });
      } else if (P.op === 'flip') {
        ST.push({ label: '翻转 → x(−n)', title: 'y(n) = x(−n)：样本 x(k) 移到 n = −k', items: base.items.map(it => ({ k: it.k, pos: -it.k, v: it.v })), color: 'var(--c-y)', name: 'x(−n)', final: true });
      } else if (P.op === 'flipShift') {
        const ms = (v) => (v >= 0 ? '−' + v : '+' + (-v));
        const ps = (v) => (v >= 0 ? '+' + v : '−' + (-v));   // x(n+m) 中 m 为负时写成 x(n−|m|)
        if (P.path === 'A') {
          ST.push({ label: '① 翻转 → x(−n)', title: '① 翻转：x(−n)，样本 x(k) 移到 n = −k', items: base.items.map(it => ({ k: it.k, pos: -it.k, v: it.v })), color: 'var(--c-h)', name: 'x(−n)' });
          ST.push({ label: '② 把 x(−n) ' + (m >= 0 ? '右移 ' + m : '左移 ' + (-m)) + ' → x(−(n' + ms(m) + ')) = x(' + m + '−n)', title: '② x(−n) 整体右移 m=' + m + '：x(−(n−m)) = x(m−n)，样本 x(k) 位于 n = m−k', items: base.items.map(it => ({ k: it.k, pos: m - it.k, v: it.v })), color: 'var(--c-y)', name: 'x(m−n)', final: true });
        } else if (P.path === 'B') {
          ST.push({ label: '① ' + (m >= 0 ? '左移 ' + m : '右移 ' + (-m)) + ' → x(n' + ps(m) + ')', title: '① 先左移 m：x(n+m)，样本 x(k) 移到 n = k−m', items: base.items.map(it => ({ k: it.k, pos: it.k - m, v: it.v })), color: 'var(--c-h)', name: 'x(n+m)' });
          ST.push({ label: '② 翻转（n → −n）→ x(−n' + ps(m) + ') = x(' + m + '−n)', title: '② 再把 n 换成 −n：x(−n+m) = x(m−n)，样本 x(k) 位于 n = m−k', items: base.items.map(it => ({ k: it.k, pos: m - it.k, v: it.v })), color: 'var(--c-y)', name: 'x(m−n)', final: true });
        } else {
          ST.push({ label: '① ' + (m >= 0 ? '右移 ' + m : '左移 ' + (-m)) + ' → x(n' + ms(m) + ')', title: '① 先右移 m：x(n−m)', items: base.items.map(it => ({ k: it.k, pos: it.k + m, v: it.v })), color: 'var(--c-h)', name: 'x(n−m)' });
          ST.push({ label: '② 翻转 → x(−n' + ms(m) + ')（错误！不是 x(m−n)）', title: '② 再翻转得到 x(−n−m)：样本位于 n = −k−m —— 比正确结果 x(m−n)（位于 m−k）整体多左移了 2m', items: base.items.map(it => ({ k: it.k, pos: -it.k - m, v: it.v })), color: 'var(--err)', name: 'x(−n−m)（错误）', final: true, wrong: true });
        }
      } else if (P.op === 'period') {
        const N = P.N;
        const n1 = X.n0 - N * 2, n2 = S.lastIndex(X) + N * 2;
        const copies = [];
        for (let r = -3; r <= 3; r++) base.items.forEach(it => { const p = it.k + r * N; if (p >= n1 && p <= n2) copies.push({ k: it.k, pos: p, v: it.v, r }); });
        ST.push({ label: '把 x(n) 每隔 N=' + N + ' 复制一份（x(n+rN)）', title: '复制：x(n+rN)，r = 0, ±1, ±2, …（周期 N=' + N + '）', items: copies, color: 'var(--c-h)', name: 'x(n+rN)', copies: true });
        const pe = S.periodicExtend(X, N, n1, n2);
        ST.push({ label: '同一位置的样本相加 → x̃(n)；主值区间 0～' + (N - 1), title: '周期延拓 x̃(n) = Σ x(n+rN)' + (S.aliasing(X, N).aliased ? '（非零样本在相邻复制中重叠相加 = 混叠）' : ''), items: pe.n.map((n, i) => ({ k: null, pos: n, v: pe.x[i] })), color: 'var(--c-y)', name: 'x̃(n)', final: true, principal: S.principal(X, N) });
      } else {
        let Y;
        try { Y = S.seq(P.yn0, K.parseReal(P.y).values); } catch (e) { Y = S.seq(0, [0]); }
        const r = P.op === 'add' ? S.add(X, Y) : S.mul(X, Y);
        ST.push({ label: '第二个序列 y(n)', title: 'y(n)，n = ' + Y.n0 + '～' + S.lastIndex(Y), items: Y.x.map((v, i) => ({ k: Y.n0 + i, pos: Y.n0 + i, v })), color: 'var(--c-h)', name: 'y(n)' });
        ST.push({ label: (P.op === 'add' ? '对齐下标逐点相加' : '对齐下标逐点相乘'), title: (P.op === 'add' ? 'x(n)+y(n)' : 'x(n)·y(n)') + '：下标相同的样本运算，区间外按 0 处理', items: r.x.map((v, i) => ({ k: null, pos: r.n0 + i, v })), color: 'var(--c-y)', name: P.op === 'add' ? 'x(n)+y(n)' : 'x(n)·y(n)', final: true });
      }
      // 公共横轴
      let lo = Infinity, hi = -Infinity;
      ST.forEach(st => st.items.forEach(it => { lo = Math.min(lo, it.pos); hi = Math.max(hi, it.pos); }));
      if (P.op === 'flipShift') { base.items.forEach(it => { lo = Math.min(lo, it.pos, P.m - it.k); hi = Math.max(hi, it.pos, P.m - it.k); }); }
      ST.domain = [Math.min(lo, 0) - 1, Math.max(hi, 0) + 1];
      player.setCount(ST.length);
      cells.c.style.display = ST.length > 2 ? '' : 'none';
      cells._grid.style.gridTemplateRows = K.rows(ST.length > 2 ? '1fr 1fr 1fr' : '1fr 1fr');
      if (resetStep) { cur = 0; player.go(0, true); }
      else cur = Math.min(cur, ST.length - 1);
      api.store.set('params', P);
      draw(false, true);
      updateSide(); updateTable();
    }

    function stageSeries(st, posOf) {
      const labels = st.items.length <= 30;
      const s = [];
      if (st.copies) {
        const main = st.items.filter(it => it.r === 0), oth = st.items.filter(it => it.r !== 0);
        s.push({ type: 'stem', x: oth.map(posOf), y: oth.map(it => it.v), color: 'var(--c-h)', hollow: true, name: '复制 x(n+rN)', labels });
        s.push({ type: 'stem', x: main.map(posOf), y: main.map(it => it.v), color: 'var(--c-x)', name: 'x(n)（r=0）', labels });
      } else s.push({ type: 'stem', x: st.items.map(posOf), y: st.items.map(it => it.v), color: st.color, name: st.name, labels });
      if (st.principal) s.unshift({ type: 'xband', x0: -0.5, x1: P.N - 0.5, color: 'var(--accent)', opacity: 0.1, label: '主值区间 0～N−1' });
      if (st.wrong) {
        const correct = ST[0].items.map(it => ({ pos: P.m - it.k, v: it.v }));
        s.unshift({ type: 'stem', x: correct.map(c => c.pos + 0.15), y: correct.map(c => c.v), color: 'var(--c-y)', hollow: true, name: '正确的 x(m−n)', opacity: 0.6 });
      }
      s.push({ type: 'vline', x: 0, color: 'var(--muted)', dash: '2 3' });
      return s;
    }
    function draw(animate, instant) {
      if (cancel) { cancel(); cancel = null; }
      const vals = []; ST.forEach(st => st.items.forEach(it => vals.push(it.v)));
      const ymin = Math.min(0, ...vals), ymax = Math.max(0, ...vals);
      const pad = (ymax - ymin || 1) * 0.25;
      plots.forEach((pl, i) => {
        if (i >= ST.length) return;
        const st = ST[i];
        const opts = { xDomain: ST.domain, yDomain: [ymin - pad * 0.4, ymax + pad], title: (i === 0 ? '' : (i === 1 ? '第 1 步　' : '第 2 步　')) + st.title };
        if (i > cur) { pl.setOptions(Object.assign({}, opts, { title: (i === 1 ? '第 1 步' : '第 2 步') + '（点击“下一步”）' })).setSeries([{ type: 'vline', x: 0, color: 'var(--muted)', dash: '2 3' }]); return; }
        pl.setOptions(opts);
        if (animate && i === cur && i > 0 && !instant) {
          const prev = ST[i - 1];
          const fromPos = new Map(); prev.items.forEach(it => { if (it.k != null && !fromPos.has(it.k)) fromPos.set(it.k, it.pos); });
          const canMorph = !st.copies && !st.principal && st.items.every(it => it.k != null && fromPos.has(it.k));
          if (canMorph) {
            cancel = K.animate(700, (t) => pl.setSeries(stageSeries(st, it => fromPos.get(it.k) + (it.pos - fromPos.get(it.k)) * t)), () => { cancel = null; pl.setSeries(stageSeries(st, it => it.pos)); });
            return;
          }
        }
        pl.setSeries(stageSeries(st, it => it.pos));
      });
    }
    function seqText(items) {
      const sorted = items.slice().sort((a, b) => a.pos - b.pos);
      if (!sorted.length) return '{}';
      return '{' + sorted.map(it => (it.pos === 0 ? '<b style="text-decoration:underline">' + fmt(it.v) + '↑</b>' : fmt(it.v))).join(', ') + '}　n = ' + sorted[0].pos + '～' + sorted[sorted.length - 1].pos;
    }
    function updateSide() {
      const fin = ST[ST.length - 1];
      const items = [{ k: 'x(n)', v: seqText(ST[0].items), html: true }];
      if (P.op === 'period') {
        items.push({ k: '主值区间 x((n))_N', v: '{' + fin.principal.map(fmt).join(', ') + '}', cls: 'em' });
        // v1.0.1：按非零样本是否重叠判断混叠，而不是按存储长度（两端存着 0 时长度会误导）
        const al = S.aliasing(X, P.N);
        items.push({ k: '是否混叠', v: al.aliased ? '是：主值区间有 ' + al.classes + ' 个点由多个非零样本相加（非零区间长 ' + al.support + '）' : '否：没有两个非零样本落到同一位置（非零区间长 ' + al.support + (al.support > P.N ? '，虽 > N，但重叠处的样本为 0' : ' ≤ N=' + P.N) + '）', cls: al.aliased ? 'warn' : 'ok' });
      } else {
        const res = fin.items.filter(it => true);
        items.push({ k: fin.wrong ? '错误结果' : '结果 ' + fin.name, v: seqText(res), html: true, cls: fin.wrong ? 'bad' : 'em' });
        if (P.op === 'flipShift') {
          // v1.0.1（S07）：分开显示“存储区间”和“非零区间”。两端存着 0 时二者不同，题目问的是非零区间。
          items.push({ k: 'x(m−n) 的存储区间', v: 'n = ' + (P.m - S.lastIndex(X)) + '～' + (P.m - X.n0) + '（= m − 原存储区间，端点对调）' });
          const sx = S.support(X);
          items.push({ k: 'x(m−n) 的非零区间', v: sx ? 'n = ' + (P.m - sx.last) + '～' + (P.m - sx.first) + '（x 的非零样本在 ' + sx.first + '～' + sx.last + '）' : '全零序列，没有非零区间', cls: 'em' });
        }
      }
      resKv.set(items);
      const E = {
        shift: 'x(n−m)：<b>m>0 右移</b>（延迟），m<0 左移（超前）。区间 [n₁,n₂] → [n₁+m, n₂+m]。',
        flip: 'x(−n)：以纵轴为对称轴翻转。区间 [n₁,n₂] → [−n₂, −n₁]。',
        flipShift: P.path === 'W' ? '<b style="color:var(--err)">错误原因</b>：先得到 x(n−m)，再把 n 换成 −n，得到 x(−n−m)，不是 x(m−n)。平移量总是作用在“n”本身上：x(m−n)=x(−(n−m))，应当是把 x(−n) 中的 n 换成 n−m（右移）。'
          : 'x(m−n) = x(−(n−m))：对 x(−n) 而言是把 n 换成 n−m，即<b>右移 m</b>；若先移位，则要先<b>左移 m</b> 得 x(n+m)，再翻转。两条路径结果相同：样本 x(k) 最终位于 n = m−k，区间 [m−n₂, m−n₁]。',
        period: '周期延拓 x̃(n) = Σ<sub>r</sub> x(n+rN)：每隔 N 复制一份再相加。非零区间长度 ≤ N 时非零样本互不重叠，主值区间就是原序列各样本按 n mod N 重新排列（起点为 0 时即补零后的原序列）；有两个非零样本落到同一位置时重叠相加（时域混叠）——这正是循环卷积、频域采样中混叠的来源。',
        add: '相加/相乘：<b>按相同下标</b>对齐后逐点运算，不是按数组位置对齐；一个序列没有定义的位置按 0 处理。',
        mul: '相加/相乘：<b>按相同下标</b>对齐后逐点运算，不是按数组位置对齐；一个序列没有定义的位置按 0 处理。'
      };
      expl.innerHTML = E[P.op];
    }
    function updateTable() {
      if (P.op === 'period' || P.op === 'add' || P.op === 'mul') {
        const fin = ST[ST.length - 1];
        mapBox.innerHTML = '<table class="tbl" style="width:auto"><thead><tr><th class="c">n</th>' + fin.items.map(it => '<th class="c">' + it.pos + '</th>').join('') + '</tr></thead><tbody><tr><td class="c">' + fin.name + '</td>' + fin.items.map(it => '<td class="c' + (P.op === 'period' && it.pos >= 0 && it.pos < P.N ? ' hl' : '') + '">' + fmt(it.v) + '</td>').join('') + '</tr></tbody></table>';
        return;
      }
      const cols = ST.map(st => st.name);
      let s = '<table class="tbl" style="width:auto"><thead><tr><th class="c">原样本</th><th class="c">值</th>' + cols.slice(1).map(c => '<th class="c">在 ' + c + ' 中的位置 n</th>').join('') + '</tr></thead><tbody>';
      ST[0].items.forEach((it, i) => { s += '<tr><td class="c">x(' + it.k + ')</td><td class="c">' + fmt(it.v) + '</td>' + ST.slice(1).map(st => '<td class="c">' + st.items[i].pos + '</td>').join('') + '</tr>'; });
      mapBox.innerHTML = s + '</tbody></table><div class="note" style="margin-top:6px">读表方法：结果序列在位置 n 的值 = 原序列在“对应原样本”处的值。例如 x(m−n) 在 n 处取 x(m−n)，即原样本下标 k = m−n。</div>';
    }

    function applyParams(p) {
      Object.assign(P, p);
      genSeg.set(P.gen, true); xIn.set(P.x, true); n0N.set(P.n0, true); opSel.set(P.op, true); mN.set(P.m, true); pathSeg.set(P.path, true); NN.set(P.N, true);
      yIn.set(P.y, true); yn0N.set(P.yn0, true); gNN.set(P.gN, true); aN.set(P.a, true); w0N.set(P.w0, true); g1N.set(P.g1, true); g2N.set(P.g2, true);
      syncVis(); recompute(true);
    }
    syncVis();
    recompute(true);
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        const fin = ST[ST.length - 1];
        return { json: { params: P, x: { n0: X.n0, x: X.x }, result: fin.items.map(it => ({ n: it.pos, v: it.v })) },
          csv: K.csv(['n', fin.name], fin.items.slice().sort((a, b) => a.pos - b.pos).map(it => [it.pos, it.v])) };
      }
    };
  }

  const WHY = `
**统一方法——变量代换**：$y(n)=x(m-n)$ 的意思是“$y$ 在 $n$ 处的值 = $x$ 在 $m-n$ 处的值”。原样本 $x(k)$ 出现在满足 $m-n=k$ 的位置，即 $n=m-k$。

**两条正确路径**
1. 先翻转：$x(n)\\xrightarrow{n\\to-n}x(-n)\\xrightarrow{n\\to n-m}x(-(n-m))=x(m-n)$——把 $x(-n)$ **右移** $m$。
2. 先移位：$x(n)\\xrightarrow{n\\to n+m}x(n+m)\\xrightarrow{n\\to-n}x(-n+m)=x(m-n)$——先**左移** $m$ 再翻转。

**典型错误**：$x(n)\\to x(n-m)\\to x(-n-m)$。翻转是把**所有的** $n$ 换成 $-n$，$x(n-m)$ 翻转后是 $x(-n-m)$，不是 $x(m-n)$。

**区间速算**：$x(n)$ 在 $[n_1,n_2]$ 上非零 ⇒ $x(m-n)$ 在 $[m-n_2,\\ m-n_1]$ 上非零。卷积 $\\sum_m x(m)h(n-m)$ 中的 $h(n-m)$ 正是这种“翻转再右移 $n$”。
`;
  const theory = `
## 序列的表示

有限长序列写成 $x(n)=\\{\\dots,\\underset{\\uparrow}{x(0)},\\dots\\}$，箭头标出 $n=0$ 的位置；本软件用起点 $n_1$ 加数组表示，**起点可以为负**，区间外的样本一律为 0。

常用序列：$\\delta(n)$、$u(n)$、$R_N(n)=u(n)-u(n-N)$、$a^nu(n)$、$\\cos(\\omega_0n+\\varphi)$。

## 基本运算

| 运算 | 写法 | 样本 $x(k)$ 的新位置 | 非零区间 $[n_1,n_2]\\to$ |
| --- | --- | --- | --- |
| 平移（延迟） | $x(n-m)$，$m>0$ | $k+m$（右移） | $[n_1+m,\\ n_2+m]$ |
| 翻转 | $x(-n)$ | $-k$ | $[-n_2,\\ -n_1]$ |
| 翻转+平移 | $x(m-n)=x(-(n-m))$ | $m-k$ | $[m-n_2,\\ m-n_1]$ |
| 相加/相乘 | $x(n)\\pm y(n)$、$x(n)y(n)$ | 按**相同下标**逐点运算 | 两区间的并集 |

## 周期延拓与主值区间

$$\\tilde x(n)=\\sum_{r=-\\infty}^{\\infty}x(n+rN),\\qquad x((n))_N=\\tilde x(n)R_N(n)\\ \\text{（主值区间 }0\\sim N-1\\text{）}$$

序列长度 $\\le N$ 时各复制互不重叠；长度 $>N$ 时相邻复制重叠相加（**时域混叠**）。$((n))_N$ 就是 $n$ 对 $N$ 取余（结果在 $0\\sim N-1$），例如 $((-1))_4=3$。这是循环移位、循环卷积和 DFT 隐含周期性的基础。

> [!src] 依据
> 知识库 DSP 第 1 章（序列与运算）与《DFT专题》中周期延拓、主值区间的约定。
`;
  const mistakes = `
## 序列运算常见错误

| 错误 | 正确做法 |
| --- | --- |
| $x(n-2)$ 左移 | $m>0$ 时 $x(n-m)$ **右移**（延迟） |
| $x(2-n)$ 先右移 2 再翻转 | 先翻转再**右移** 2，或先**左移** 2 再翻转 |
| 翻转后区间写成 $[-n_1,-n_2]$ | 端点要对调：$[-n_2,-n_1]$ |
| 负起点序列按数组位置相加 | 对齐**下标**后再逐点运算 |
| $((-1))_N$ 写成 $-1$ | 取余结果在 $0\\sim N-1$：$((-1))_N=N-1$ |
| 认为周期延拓不会混叠 | 序列长度 $>N$ 时相邻复制重叠相加 |
`;
  const examples = [
    { title: '$x(n)=\\{1,\\underset{\\uparrow}{2},3,4\\}$，求 $x(2-n)$', source: '典型题型（软件自拟数据）', body: '写出 $x(2-n)$ 的非零区间与各值。',
      steps: ['原区间 $[-1,2]$，$x(-1)=1,x(0)=2,x(1)=3,x(2)=4$。', '翻转：$x(-n)$ 区间 $[-2,1]$，值（按 n 从小到大）$4,3,2,1$。', '右移 2：$x(2-n)$ 区间 $[0,3]$，$\\{\\underset{\\uparrow}{4},3,2,1\\}$。', '核对：$n=0$ 时 $x(2-0)=x(2)=4$ ✓。'],
      load: { op: 'flipShift', path: 'A', m: 2 } },
    { title: '周期延拓：$x(n)=\\{1,2,3,4\\}$，$N=3$', source: '典型题型（软件自拟数据）', body: '求主值区间 $x((n))_3$。',
      steps: ['$x(n+3)$ 把 $x(3)=4$ 带到 $n=0$。', '$\\tilde x(0)=x(0)+x(3)=5$，$\\tilde x(1)=2$，$\\tilde x(2)=3$。', '主值区间 $\\{5,2,3\\}$（长度 4 > 3，发生混叠）。'],
      load: { op: 'period', N: 3, x: '1, 2, 3, 4', n0: 0 } }
  ];

  const R_ = DSP.exam;
  const practice = { generators: [
    { id: 'fs', title: 'x(m−n) 求值', make(r) {
      // v1.0.1（S07）：题目问的是“非零区间”，答案按非零样本的首尾下标给出，不是数组的存储区间。
      // 随机样本可能在两端或内部出现 0：两端的 0 不属于非零区间，内部的 0 不影响端点。
      const L = R_.randInt(r, 3, 5), n0 = R_.randInt(r, -2, 1), m = R_.randInt(r, -2, 4);
      const x = K.range(1, L).map(() => R_.randInt(r, -3, 5));
      // 全零序列没有非零区间：把中间一项改成非零值（只在极少数种子出现，保证题目有解）
      if (x.every(v => v === 0)) x[Math.floor(L / 2)] = 1 + R_.randInt(r, 0, 4);
      const X = S.seq(n0, x);
      const Y = S.flipShift(X, m);
      const sx = S.support(X), sy = S.support(Y);      // 非零支撑：x 在 [a,b] ⇒ y=x(m−n) 在 [m−b, m−a]
      const tag = '\\{' + x.map((v, i) => (i + n0 === 0 ? '\\underset{\\uparrow}{' + v + '}' : v)).join(',') + '\\}' + (n0 > 0 ? '\\ (n_1=' + n0 + ')' : '');
      // 追问 y(0)、y(1)：与非零区间端点无关，不会把“起点”答案直接写在题面上（v1.0.1 一致性检查）
      const ns = [0, 1];
      const zeroEnds = sx.first !== n0 || sx.last !== S.lastIndex(X);
      return { title: 'x(' + m + '−n)', statement: '$x(n)=' + tag + '$。求 $y(n)=x(' + m + '-n)$ 的非零区间起点、终点（第一个与最后一个非零样本的下标），以及 $y(' + ns[0] + ')$、$y(' + ns[1] + ')$。',
        fields: [{ key: 'a', label: '\\text{起点}', answer: sy.first, integer: true, hint: '先找 $x(n)$ 第一个和最后一个非零样本的下标 $[n_a,n_b]$（两端的 0 不算），再用 $[m-n_b,\\ m-n_a]$' }, { key: 'b', label: '\\text{终点}', answer: sy.last, integer: true },
          { key: 'c', label: 'y(' + ns[0] + ')', answer: S.at(Y, ns[0]), integer: true, hint: '$y(n)=x(' + m + '-n)$，代入 n' }, { key: 'd', label: 'y(' + ns[1] + ')', answer: S.at(Y, ns[1]), integer: true }],
        solution: '$x(n)$ 的非零样本在 $n=' + sx.first + '\\sim' + sx.last + '$' + (zeroEnds ? '（存储区间 $' + n0 + '\\sim' + S.lastIndex(X) + '$ 两端的 0 不计入非零区间）' : '') + '；非零区间 $[' + m + '-(' + sx.last + '),\\ ' + m + '-(' + sx.first + ')]=[' + sy.first + ',' + sy.last + ']$；$y(' + ns[0] + ')=x(' + (m - ns[0]) + ')=' + S.at(Y, ns[0]) + '$，$y(' + ns[1] + ')=x(' + (m - ns[1]) + ')=' + S.at(Y, ns[1]) + '$。' };
    } },
    { id: 'mod', title: '模 N 与主值区间', make(r) {
      const N = R_.randInt(r, 3, 6), L = R_.randInt(r, N - 1, N + 2);
      const x = K.range(1, L).map(() => R_.randInt(r, 0, 5));
      const pv = S.principal(S.seq(0, x), N);
      const a = R_.randInt(r, -2 * N, -1);
      return { title: '周期延拓', statement: '$x(n)=\\{' + x.join(',') + '\\}$（$n=0$ 起），$N=' + N + '$。求 $((' + a + '))_' + N + '$ 以及主值区间 $x((n))_' + N + '$ 各点。',
        fields: [{ key: 'm', label: '((' + a + '))_' + N, answer: ((a % N) + N) % N, integer: true, hint: '加上 N 的整数倍落到 $0\\sim N-1$' }].concat(pv.map((v, i) => ({ key: 'p' + i, label: '\\tilde x(' + i + ')', answer: v, integer: true }))),
        solution: '$((' + a + '))_' + N + '=' + (((a % N) + N) % N) + '$；主值区间 $\\{' + pv.join(',') + '\\}$' + (S.aliasing(S.seq(0, x), N).aliased ? '（有非零样本重叠，发生混叠）' : (L > N ? '（长度 > N，但重叠处的样本为 0，没有混叠）' : '')) + '。' };
    } }
  ] };

  UI.registerModule({ id: 'seq', title: '序列与基本运算', nav: '序列与运算', icon: 'seq', group: '第一阶段 · 核心算法',
    desc: '负起点 · 平移 · 翻转 · x(m−n) 的顺序 · 周期延拓', theory, mistakes, examples, practice, mount });
})();
