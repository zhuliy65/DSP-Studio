/**
 * DSP Studio · 模块七：Z 变换与零极点
 * ------------------------------------------------------------
 * 可拖动的零极点编辑器（共轭成对、吸附实轴/网格、点击添加、双击删除），单位圆与 ROC 圆环；
 * 选择 ROC（左边/双边/右边），给出 H(z)、部分分式、h(n) 的解析式与数值、因果性与稳定性判断；
 * 频率响应（ROC 含单位圆时才有意义）。“同一表达式、不同 ROC”在底部并列对照。
 * 数学全部来自 DSP.zsys / DSP.poly（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const C = DSP.C, K = UI.kit, h = UI.h, w = UI.w;
  const fmt = (v, d) => C.fmtNum(v, d == null ? 4 : d);
  const PI = Math.PI;

  // 零极点“项”：{t:'z'|'p', re, im, conj}；conj=true 且 im≠0 表示一对共轭点；conj=true 且 im=0 表示二重实根
  const pol = (r, deg) => ({ re: r * Math.cos(deg * PI / 180), im: r * Math.sin(deg * PI / 180) });
  const PRESETS = [
    { name: 'aⁿu(n)，a=0.8', desc: 'H(z)=z/(z−0.8)，ROC |z|>0.8：因果稳定', p: { items: [{ t: 'z', re: 0, im: 0 }, { t: 'p', re: 0.8, im: 0 }], K: 1, roc: 'outer' } },
    { name: '−aⁿu(−n−1)', desc: '同一表达式 z/(z−0.8)，ROC |z|<0.8：左边序列', p: { items: [{ t: 'z', re: 0, im: 0 }, { t: 'p', re: 0.8, im: 0 }], K: 1, roc: 'inner' } },
    { name: 'u(n)', desc: 'z/(z−1)，ROC |z|>1：极点在单位圆上，不稳定', p: { items: [{ t: 'z', re: 0, im: 0 }, { t: 'p', re: 1, im: 0 }], K: 1, roc: 'outer' } },
    { name: '极点 0.5 与 2', desc: 'z²/((z−0.5)(z−2))：三种 ROC 对应三种序列，只有 0.5<|z|<2 稳定', p: { items: [{ t: 'z', re: 0, im: 0, conj: true }, { t: 'p', re: 0.5, im: 0 }, { t: 'p', re: 2, im: 0 }], K: 1, roc: 1 } },
    { name: '谐振器', desc: '共轭极点 0.9e^{±jπ/4}：幅频在 ω=π/4 附近出现峰值', p: { items: [{ t: 'z', re: 0, im: 0, conj: true }, Object.assign({ t: 'p', conj: true }, pol(0.9, 45))], K: 1, roc: 'outer' } },
    { name: '陷波器', desc: '零点在单位圆 e^{±jπ/3}、极点 0.9e^{±jπ/3}：ω=π/3 处幅度为 0', p: { items: [Object.assign({ t: 'z', conj: true }, pol(1, 60)), Object.assign({ t: 'p', conj: true }, pol(0.9, 60))], K: 1, roc: 'outer' } },
    { name: 'FIR 4 点平均', desc: 'H=(1+z⁻¹+z⁻²+z⁻³)/4：零点 −1、±j，三阶极点在原点', p: { items: [{ t: 'z', re: -1, im: 0 }, { t: 'z', re: 0, im: 1, conj: true }, { t: 'p', re: 0, im: 0 }, { t: 'p', re: 0, im: 0, conj: true }], K: 0.25, roc: 'outer' } },
    { name: '二重极点', desc: 'z²/(z−0.5)²：h(n)=(n+1)0.5ⁿu(n)（重极点用围线积分数值求逆）', p: { items: [{ t: 'z', re: 0, im: 0, conj: true }, { t: 'p', re: 0.5, im: 0, conj: true }], K: 1, roc: 'outer' } }
  ];
  const DEFAULTS = { items: PRESETS[3].p.items, K: 1, roc: 1, mode: 'move', pair: true, snap: true, n1: -10, n2: 20, resp: 'mag' };

  function expand(items) {
    const zeros = [], poles = [];
    items.forEach(it => {
      const arr = it.t === 'z' ? zeros : poles;
      arr.push(C.c(it.re, it.im));
      if (it.conj) arr.push(C.c(it.re, -it.im));
    });
    return { zeros, poles };
  }
  function itemsFromText(zs, ps) {
    const out = [];
    const take = (src, t) => {
      const v = K.parseComplex(src).values.map(z => ({ re: z.re, im: z.im }));
      const used = new Array(v.length).fill(false);
      v.forEach((a, i) => {
        if (used[i]) return;
        used[i] = true;
        if (Math.abs(a.im) > 1e-9) {
          const j = v.findIndex((b, jj) => !used[jj] && Math.abs(b.re - a.re) < 1e-9 && Math.abs(b.im + a.im) < 1e-9);
          if (j >= 0) { used[j] = true; out.push({ t, re: a.re, im: Math.abs(a.im), conj: true }); return; }
        }
        out.push({ t, re: a.re, im: a.im });
      });
    };
    if (zs.trim()) take(zs, 'z');
    if (ps.trim()) take(ps, 'p');
    return out;
  }

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    P.items = (P.items || []).map(it => Object.assign({}, it));
    let R = null;

    // ---------- 中间 ----------
    const cells = K.grid(lab.center, { cols: '1fr 1.15fr', rows: '1fr 1fr', areas: ['z h', 'z m'], cells: [{ id: 'z', area: 'z' }, { id: 'h', area: 'h' }, { id: 'm', area: 'm' }] });
    const pZ = K.plot(cells.z, { title: 'z 平面（拖动零极点）', equal: true, zoom: 'xy', xName: 'Re z', yName: 'Im z', xLabel: 'Re z', yLabel: 'Im z', exportName: 'Z变换_零极点',
      onPointDrag: (si, i, x, y) => dragPoint(si, i, x, y), onPointDragEnd: (si, i) => dragEnd(si, i),
      onClickData: (x, y) => clickAdd(x, y), onDblClickData: (x, y, hit) => { if (hit) { removePoint(hit.si, hit.i); return true; } return false; } });
    const pH = K.plot(cells.h, { title: 'h(n)', xLabel: 'n', xInteger: true, xName: 'n', yName: 'h(n)', labelsTopPad: true, exportName: 'Z变换_h(n)' });
    const pM = K.plot(cells.m, { title: '频率响应', xLabel: 'ω (rad)', xPi: true, xName: 'ω', labelsTopPad: true, exportName: 'Z变换_频响' });

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设系统');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, JSON.parse(JSON.stringify(pr.p)))));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);
    const pEd = w.panel('零极点编辑');
    const modeSeg = w.seg('鼠标操作', [{ value: 'move', label: '拖动' }, { value: 'zero', label: '+ 零点' }, { value: 'pole', label: '+ 极点' }, { value: 'del', label: '删除' }], P.mode, (v) => { P.mode = v; });
    const pairT = w.toggle('新增点自动加共轭（实系数）', P.pair, (v) => { P.pair = v; });
    const snapT = w.toggle('吸附实轴与 0.05 网格', P.snap, (v) => { P.snap = v; });
    const kN = w.num('增益 K（H(z)=K·Π(z−zᵢ)/Π(z−pᵢ)）', { value: P.K, min: -100, max: 100, step: 0.05, onChange: (v) => { P.K = v; recompute(); } });
    const zIn = w.text('零点（逗号分隔，可写 0.9∠45° 或 0.5+0.5j）', '', (v) => fromText(), { validate: (s) => { if (!s.trim()) return ''; try { K.parseComplex(s); return ''; } catch (e) { return e.message; } } });
    const pIn = w.text('极点', '', (v) => fromText(), { validate: (s) => { if (!s.trim()) return ''; try { K.parseComplex(s); return ''; } catch (e) { return e.message; } } });
    const clr = w.button('清空', () => { P.items = []; recompute(); }, { kind: 'ghost' });
    [modeSeg.el, h('div', { class: 'row2' }, [pairT.el, snapT.el]), kN.el, zIn.el, pIn.el, h('div', { class: 'btn-row' }, [clr]), K.note('提示：双击某个点可删除；拖动共轭点时其共轭点同步移动；拖到实轴附近会吸附为实数（共轭对变为二重实根）。')].forEach(e => pEd.body.appendChild(e));
    side.appendChild(pEd.el);
    const pRoc = w.panel('收敛域 ROC');
    const rocBox = h('div', { class: 'roc-list' });
    pRoc.body.appendChild(rocBox);
    side.appendChild(pRoc.el);
    const pRes = w.panel('系统性质');
    const resBox = h('div');
    pRes.body.appendChild(resBox);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const tabs = w.tabs([{ id: 'rocs', title: '同一表达式 · 不同 ROC' }, { id: 'pf', title: '部分分式与 h(n)' }, { id: 'eq', title: '系统函数与差分方程' }, { id: 'why', title: '判据' }]);
    lab.bottom.appendChild(tabs.el);
    const rocsBox = h('div', { class: 'tbl-wrap' }); tabs.panes.rocs.appendChild(rocsBox);
    const pfBox = h('div', { class: 'tbl-wrap' }); tabs.panes.pf.appendChild(pfBox);
    const eqBox = h('div', { class: 'tbl-wrap' }); tabs.panes.eq.appendChild(eqBox);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(RULES) + '</div>';

    // ---------- 编辑交互 ----------
    let dragMap = [];   // pZ 中可拖动点 → {item, mirror}
    function snap(x, y) {
      if (!P.snap) return [x, y];
      if (Math.abs(y) < 0.04) y = 0;
      const g = 0.05;
      const rx = Math.round(x / g) * g, ry = Math.round(y / g) * g;
      if (Math.abs(rx - x) < 0.018) x = rx;
      if (Math.abs(ry - y) < 0.018 && y !== 0) y = ry;
      // 吸附单位圆
      const r = Math.hypot(x, y);
      if (Math.abs(r - 1) < 0.025 && r > 0) { x /= r; y /= r; }
      return [+x.toFixed(6), +y.toFixed(6)];
    }
    function clickAdd(x, y) {
      if (P.mode !== 'zero' && P.mode !== 'pole') return false;
      const [sx, sy] = snap(x, y);
      const t = P.mode === 'zero' ? 'z' : 'p';
      if (P.pair && Math.abs(sy) > 1e-9) P.items.push({ t, re: sx, im: Math.abs(sy), conj: true });
      else P.items.push({ t, re: sx, im: sy });
      recompute();
      return true;
    }
    function hitInfo(si, i) { const s = pZ.series[si]; return s && s.meta ? s.meta[i] : null; }
    function dragPoint(si, i, x, y) {
      if (P.mode === 'del') return;
      const m = hitInfo(si, i); if (!m) return;
      let [sx, sy] = snap(x, y);
      const it = P.items[m.item];
      if (it.conj) { it.re = sx; it.im = Math.abs(sy); }
      else { it.re = sx; it.im = sy; }
      recompute(true);
    }
    function dragEnd(si, i) {
      if (P.mode === 'del') { removePoint(si, i); return; }
      recompute();
    }
    function removePoint(si, i) {
      const m = hitInfo(si, i); if (!m) return;
      const it = P.items[m.item];
      if (it.conj && Math.abs(it.im) < 1e-12) { it.conj = false; }   // 二重实根删去一个
      else P.items.splice(m.item, 1);
      recompute();
    }
    function fromText() {
      try { P.items = itemsFromText(zIn.input.value, pIn.input.value); recompute(false, true); } catch (e) { /* 输入框提示 */ }
    }
    function syncText() {
      const { zeros, poles } = expand(P.items);
      const t = (arr) => arr.map(z => C.fmt(C.clean(z, 1e-9), 4)).join(', ');
      zIn.set(t(zeros), true); pIn.set(t(poles), true);
    }

    // ---------- 计算 ----------
    function recompute(fast, keepText) {
      const ex = expand(P.items);
      // v1.0.1（S01）：先按重数约简精确相消的零极点，ROC、因果/稳定、h(n)、频响全部由约简后的 H(z) 给出；
      // 零极点图仍画用户放置的原始零极点，并把相消的一对标出来。
      const red = DSP.zsys.reduce(ex.zeros, ex.poles);
      const zeros = red.zeros, poles = red.poles;
      const rocs = DSP.zsys.rocOptions(zeros, poles);
      let idx;
      if (P.roc === 'outer') idx = rocs.length - 1;
      else if (P.roc === 'inner') idx = 0;
      else idx = Math.max(0, Math.min(rocs.length - 1, +P.roc || 0));
      const roc = rocs[idx];
      R = { zeros, poles, zeros0: ex.zeros, poles0: ex.poles, red, rocs, idx, roc };
      try {
        R.inv = DSP.zsys.inverse(zeros, poles, P.K, roc, P.n1, P.n2);
        // 去掉浮点舍入残差（相对最大值 1e-10 以下视为 0），避免出现 4.4e-16 之类的标注
        const big = R.inv.h.reduce((a, z) => Math.max(a, C.abs(z)), 0);
        R.inv.h = R.inv.h.map(z => C.c(Math.abs(z.re) < 1e-10 * big ? 0 : z.re, Math.abs(z.im) < 1e-10 * big ? 0 : z.im));
      } catch (e) { R.inv = null; R.err = e.message; }
      const realSys = P.items.every(it => it.conj || Math.abs(it.im) < 1e-12);
      const N = fast ? 256 : 1024;
      const ws = realSys ? K.linspace(0, PI, N) : K.linspace(-PI, PI, 2 * N);
      R.ws = ws; R.H = DSP.zsys.freqResponse(zeros, poles, P.K, ws); R.realSys = realSys;
      api.store.set('params', P);
      if (!keepText) syncText();
      draw();
      if (!fast) { updateRoc(); updateSide(); updateTables(); }
      else updateRoc();
    }

    function draw() {
      const { zeros, poles, roc } = R;
      // z 平面
      const all = zeros.concat(poles).map(C.abs).filter(isFinite);
      const lim = Math.max(1.5, ...all.map(r => r * 1.25));
      const sZ = [];
      if (roc) sZ.push({ type: 'annulus', r0: roc.inner, r1: roc.outer, color: roc.stable ? 'var(--c-y)' : 'var(--c-h)', opacity: 0.16 });
      DSP.zsys.poleRadii(poles).forEach(r => sZ.push({ type: 'circle', cx: 0, cy: 0, r, color: 'var(--c-pole)', width: 0.8, dash: '3 3' }));
      sZ.push({ type: 'circle', cx: 0, cy: 0, r: 1, color: 'var(--plot-axis)', width: 1.3 });
      sZ.push({ type: 'hline', y: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 });
      sZ.push({ type: 'vline', x: 0, color: 'var(--plot-axis)', dash: '1 0', width: 0.6 });
      // 可拖动点：zeros 与 poles 各一个系列，meta 记录对应的 item
      const mk = (t) => {
        const xs = [], ys = [], meta = [], labels = [];
        P.items.forEach((it, k) => {
          if (it.t !== t) return;
          const mult = (it.conj && Math.abs(it.im) < 1e-12) ? 2 : 1;
          xs.push(it.re); ys.push(it.im); meta.push({ item: k }); labels.push(mult > 1 ? '×2' : null);
          if (it.conj && Math.abs(it.im) >= 1e-12) { xs.push(it.re); ys.push(-it.im); meta.push({ item: k, mirror: true }); labels.push(null); }
        });
        // 同一位置的重复点标注重数
        const cnt = {};
        xs.forEach((x, i) => { const key = x.toFixed(4) + ',' + ys[i].toFixed(4); cnt[key] = (cnt[key] || 0) + (labels[i] === '×2' ? 2 : 1); });
        const lab2 = xs.map((x, i) => { const c = cnt[x.toFixed(4) + ',' + ys[i].toFixed(4)]; return c > 1 ? '×' + c : null; });
        return { xs, ys, meta, labels: lab2 };
      };
      const Z = mk('z'), Pp = mk('p');
      sZ.push({ type: 'points', x: Z.xs, y: Z.ys, symbol: 'o', r: 6, color: 'var(--c-zero)', name: '零点 ○', draggable: true, meta: Z.meta, labels: Z.labels });
      sZ.push({ type: 'points', x: Pp.xs, y: Pp.ys, symbol: 'x', r: 6, color: 'var(--c-pole)', name: '极点 ×', draggable: true, meta: Pp.meta, labels: Pp.labels });
      // 精确相消的零极点：画虚线圈并标注“相消”；接近但未相消的标“近消”
      R.red.cancelled.forEach(c => { sZ.push({ type: 'circle', cx: c.p.re, cy: c.p.im, r: lim * 0.07, color: 'var(--muted)', dash: '3 2', width: 1.2 }); sZ.push({ type: 'text', x: c.p.re, y: c.p.im, dy: -14, text: '相消', color: 'var(--muted)', size: 11 }); });
      R.red.near.forEach(c => sZ.push({ type: 'text', x: c.p.re, y: c.p.im, dy: 20, text: '近消（未约简）', color: 'var(--warn)', size: 11 }));
      pZ.setOptions({ xDomain: [-lim, lim], yDomain: [-lim, lim], title: 'z 平面　ROC：' + (roc ? roc.label : '—') + (R.red.cancelled.length ? '（按约简后的 H(z)）' : '') }).setSeries(sZ);
      // h(n)
      if (R.inv) {
        const hn = R.inv.h;
        const isReal = hn.every(z => Math.abs(z.im) < 1e-8 * Math.max(1, C.abs(z)));
        const ys = hn.map(z => z.re);
        const big = ys.map(Math.abs).reduce((a, b) => Math.max(a, b), 0);
        const sH = [{ type: 'stem', x: R.inv.n, y: ys, color: roc && roc.stable ? 'var(--c-y)' : 'var(--c-h)', name: isReal ? 'h(n)' : 'Re h(n)', labels: R.inv.n.length <= 32 && big < 1e4 }];
        if (!isReal) sH.push({ type: 'stem', x: R.inv.n.map(v => v + 0.2), y: hn.map(z => z.im), color: 'var(--c-im)', hollow: true, name: 'Im h(n)' });
        sH.push({ type: 'vline', x: -0.5, color: 'var(--muted)', dash: '2 3', label: 'n<0 | n≥0' });
        const yl = Math.max(1e-6, Math.min(big, 50));
        pH.setOptions({ xDomain: [P.n1 - 0.6, P.n2 + 0.6], yDomain: big > 50 ? [-yl * 1.2, yl * 1.3] : null,
          title: 'h(n)（' + (roc ? roc.kindName : '') + '，' + (R.inv.method === 'pf' ? '部分分式法' : '围线积分数值法') + '）' + (big > 50 ? '　数值发散，纵轴已截断' : '') }).setSeries(sH);
      } else pH.setOptions({ title: 'h(n)：' + (R.err || '无法求逆') }).setSeries([]);
      // 频响
      const mags = R.H.map(C.abs);
      const sM = [];
      const ok = roc && roc.stable;
      if (P.resp === 'phase') sM.push({ type: 'line', x: R.ws, y: R.H.map(C.arg), color: 'var(--c-ph)', name: '∠H(e^jω)' });
      else if (P.resp === 'db') sM.push({ type: 'line', x: R.ws, y: mags.map(m => K.db(m, 1e-6)), color: 'var(--c-mag)', name: '20lg|H(e^jω)| (dB)' });
      else sM.push({ type: 'line', x: R.ws, y: mags.map(m => Math.min(m, 1e4)), color: 'var(--c-mag)', name: '|H(e^jω)|' });
      R.zeros.concat(R.poles).forEach((q, i) => { if (Math.abs(C.abs(q) - 1) < 1e-6) sM.push({ type: 'vline', x: C.arg(q), color: i < R.zeros.length ? 'var(--c-zero)' : 'var(--c-pole)' }); });
      pM.setOptions({ xDomain: R.realSys ? [0, PI] : [-PI, PI], yDomain: P.resp === 'mag' && Math.max(...mags) > 1e3 ? [0, 1e3] : null,
        title: (P.resp === 'phase' ? '相频 ∠H(e^jω)' : (P.resp === 'db' ? '幅频 (dB)' : '幅频 |H(e^jω)|')) + (ok ? '' : '　⚠ ROC 不含单位圆：DTFT 不存在，此曲线只是 H(z) 在单位圆上的取值') }).setSeries(sM);
    }

    function updateRoc() {
      rocBox.innerHTML = '';
      R.rocs.forEach((o, i) => {
        const b = h('button', { type: 'button', class: 'roc-opt' + (i === R.idx ? ' on' : ''), html: '<b>' + o.label + '</b><span>' + o.kindName + ' · ' + (o.causal ? '因果' : '非因果') + ' · ' + (o.stable ? '<span class="ok">稳定</span>' : '<span class="bad">不稳定</span>') + '</span>' });
        b.addEventListener('click', () => { P.roc = i === R.rocs.length - 1 ? 'outer' : (i === 0 ? 'inner' : i); recompute(); });
        rocBox.appendChild(b);
      });
      const segM = h('div', { class: 'seg', style: { marginTop: '8px' } });
      [['mag', '|H|'], ['db', 'dB'], ['phase', '相位']].forEach(([v, l]) => { const b = h('button', { type: 'button', class: 'seg-btn' + (P.resp === v ? ' on' : ''), html: l }); b.addEventListener('click', () => { P.resp = v; draw(); updateRoc(); }); segM.appendChild(b); });
      rocBox.appendChild(h('div', { class: 'fld' }, [h('label', { class: 'fld-label', html: '频响显示' }), segM]));
    }
    function hzTeX() {
      // 因式形式：共轭对合并为实二次因式
      const fac = (t) => {
        const parts = [];
        P.items.forEach(it => {
          if (it.t !== t) return;
          if (it.conj && Math.abs(it.im) > 1e-9) parts.push('(z^2' + sgn(-2 * it.re) + 'z' + sgn(it.re * it.re + it.im * it.im) + ')');
          else if (it.conj) parts.push('(z' + sgn(-it.re) + ')^2');
          else if (Math.abs(it.im) > 1e-9) parts.push('(z-(' + C.fmt(C.c(it.re, it.im), 4) + '))');
          else parts.push(Math.abs(it.re) < 1e-12 ? 'z' : '(z' + sgn(-it.re) + ')');
        });
        return parts.length ? parts.join('') : '1';
      };
      const sgn = (v) => (Math.abs(v) < 1e-12 ? '' : (v > 0 ? '+' : '-') + fmt(Math.abs(v)));
      const k = Math.abs(P.K - 1) < 1e-12 ? '' : fmt(P.K);
      return 'H(z)=' + k + '\\dfrac{' + fac('z').replace(/\(z\)/g, 'z') + '}{' + fac('p') + '}';
    }
    function updateSide() {
      const o = R.roc;
      const reasons = [];
      reasons.push(o.causal ? '因果：ROC 是某圆的外部且包含 ∞（分子次数 ≤ 分母次数）' : (o.kind === 'right' ? '非因果：分子次数高于分母，z=∞ 是极点，h(n) 在 n<0 有值' : '非因果：ROC 不是 |z|>R 的形式'));
      reasons.push(o.stable ? '稳定：ROC 包含单位圆 |z|=1' : (o.onCircle ? '不稳定：有极点在单位圆上' : '不稳定：ROC 不包含单位圆'));
      resBox.innerHTML = '<div class="formula">' + UI.tex.render(hzTeX(), true) + '</div>' + cancelNote() +
        '<div class="kv"><div class="kv-row"><div class="kv-k">ROC</div><div class="kv-v">' + o.label + '（' + o.kindName + '）</div></div>' +
        '<div class="kv-row ' + (o.causal ? 'ok' : 'warn') + '"><div class="kv-k">因果性</div><div class="kv-v">' + (o.causal ? '因果' : '非因果') + '</div></div>' +
        '<div class="kv-row ' + (o.stable ? 'ok' : 'bad') + '"><div class="kv-k">稳定性</div><div class="kv-v">' + (o.stable ? '稳定' : '不稳定') + '</div></div>' +
        '<div class="kv-row ' + (o.causal && o.stable ? 'ok' : '') + '"><div class="kv-k">因果且稳定</div><div class="kv-v">' + (o.causal && o.stable ? '是（全部极点在单位圆内）' : '否') + '</div></div></div>' +
        '<div class="note" style="margin-top:6px">' + reasons.join('；') + '。</div>' +
        (R.inv && R.inv.method === 'pf' ? '<div class="formula" style="margin-top:6px">' + UI.tex.render(DSP.zsys.inverseTeX(R.inv.pf, o, 4), false) + '</div>' : (R.inv ? '<div class="note">含重极点：h(n) 由围线积分数值计算（半径 ' + fmt(R.inv.radius, 3) + '），未给出解析式。</div>' : ''));
    }
    /**
     * 零极点相消的说明（S01）：约简后的 H(z)、BIBO 稳定性的依据，以及被抵消极点的内部稳定性提醒。
     * 近似相消（距离在 1e-12～1e-3 之间）不约简，只提示。
     */
    function cancelNote() {
      const r = R.red;
      if (!r.cancelled.length && !r.near.length) return '';
      let t = '';
      if (r.cancelled.length) {
        const pts = r.cancelled.map(c => 'z=' + C.fmt(C.clean(c.p, 1e-12), 4)).join('，');
        const bad = r.cancelled.filter(c => C.abs(c.p) >= 1 - 1e-12);
        t += '<div class="note warn-note" style="margin-top:6px"><b>零极点相消</b>：' + pts + ' 处的零点与极点按重数抵消，约简后 ' +
          UI.tex.render('H(z)=' + reducedTeX(), false) + '。ROC、因果性、稳定性（BIBO）、h(n) 与频响都按约简后的 H(z) 计算' +
          (R.poles.length ? '。' : '：约简后没有非零极点，ROC 为整个 z 平面（' + (R.zeros.length > R.poles.length ? '除 ∞' : '含 ∞') + '）。') +
          (bad.length ? ' 注意：被抵消的极点 ' + bad.map(c => C.fmt(C.clean(c.p, 1e-12), 4)).join('，') + ' 不在单位圆内，若按原式先实现极点、再实现零点，内部状态会发散——这是<b>内部稳定性</b>问题，不影响约简后传递函数的 BIBO 稳定性。' : '') + '</div>';
      }
      if (r.near.length) t += '<div class="note" style="margin-top:6px"><b>接近相消（未约简）</b>：' + r.near.map(c => '零点 ' + C.fmt(c.z, 6) + ' 与极点 ' + C.fmt(c.p, 6) + ' 相距 ' + UI.fmtVal(c.dist, 3)).join('；') + '。二者不相等，极点仍然存在，系统仍按原极点分析。</div>';
      return t;
    }
    /** 约简后的 H(z)（因式形式，供说明用） */
    function reducedTeX() {
      const fac = (arr) => arr.length ? arr.map(q => C.abs(q) < 1e-12 ? 'z' : '(z-(' + C.fmt(C.clean(q, 1e-12), 4) + '))').join('') : '1';
      const k = Math.abs(P.K - 1) < 1e-12 ? '' : fmt(P.K);
      return R.poles.length ? k + '\\dfrac{' + fac(R.zeros) + '}{' + fac(R.poles) + '}' : (k || '') + fac(R.zeros).replace(/^1$/, k ? '' : '1');
    }
    function updateTables() {
      const { zeros, poles } = R;
      // 不同 ROC 并列
      let s = '<table class="tbl"><thead><tr><th>ROC</th><th class="c">序列类型</th><th class="c">因果</th><th class="c">稳定</th><th class="l">h(n)</th><th class="l">h(−3)…h(3)</th></tr></thead><tbody>';
      R.rocs.forEach((o, i) => {
        let inv = null; try { inv = DSP.zsys.inverse(zeros, poles, P.K, o, -3, 3); } catch (e) { }
        const tex = inv && inv.method === 'pf' ? UI.tex.render(DSP.zsys.inverseTeX(inv.pf, o, 3), false) : '（重极点，数值）';
        s += '<tr data-i="' + i + '" class="' + (i === R.idx ? 'hl' : '') + '" style="cursor:pointer"><td>' + o.label + '</td><td class="c">' + o.kindName + '</td><td class="c">' + (o.causal ? '✓' : '✗') + '</td><td class="c">' + (o.stable ? '✓' : '✗') + '</td><td class="l">' + tex + '</td><td class="l mono">' + (inv ? inv.h.map(z => fmt(z.re, 3)).join(', ') : '') + '</td></tr>';
      });
      rocsBox.innerHTML = s + '</tbody></table><div class="note" style="margin-top:6px">同一个 H(z) 表达式，ROC 不同 → 序列不同。点击一行切换 ROC。</div>';
      rocsBox.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { const i = +tr.dataset.i; P.roc = i === R.rocs.length - 1 ? 'outer' : (i === 0 ? 'inner' : i); recompute(); }));
      // 部分分式
      if (R.inv) {
        const pf = R.inv.pf;
        let t = '<div class="note">把 H(z) 写成 z^{d}·H₀(z)（d=M−N=' + pf.shift + '），H₀(z) = Σ c_k z^{−k} + Σ A_i/(1−p_i z^{−1})。每个极点项按其相对 ROC 的位置取因果（ROC 在其外）或反因果（ROC 在其内）序列。</div>';
        t += '<table class="tbl" style="width:auto"><thead><tr><th class="c">极点 p_i</th><th class="c">|p_i|</th><th class="c">留数 A_i</th><th>对应序列</th></tr></thead><tbody>';
        if (pf.simple) pf.terms.forEach(q => { const causal = C.abs(q.p) <= R.roc.inner + 1e-12; t += '<tr><td class="c">' + C.fmt(q.p, 4) + '</td><td class="c">' + fmt(C.abs(q.p)) + '</td><td class="c">' + C.fmt(q.A, 4) + '</td><td>' + (causal ? 'A·pⁿ·u(n)（ROC 在 |p| 外）' : '−A·pⁿ·u(−n−1)（ROC 在 |p| 内）') + '</td></tr>'; });
        else t += '<tr><td colspan="4">含重极点，部分分式需要 (1−pz⁻¹)^{−k} 项，本软件改用围线积分数值求 h(n)</td></tr>';
        t += '</tbody></table>';
        if (pf.poly && pf.poly.some(c => C.abs(c) > 1e-12)) t += '<div class="note">多项式部分 c_k：' + pf.poly.map(c => C.fmt(c, 4)).join(', ') + '（对应 δ 项）</div>';
        t += '<table class="tbl" style="width:auto;margin-top:6px"><thead><tr><th>n</th>' + R.inv.n.map(n => '<th class="c">' + n + '</th>').join('') + '</tr></thead><tbody><tr><td>h(n)</td>' + R.inv.h.map(z => '<td class="c">' + C.fmt(C.clean(z, 1e-10), 4) + '</td>').join('') + '</tr></tbody></table>';
        pfBox.innerHTML = t;
      } else pfBox.innerHTML = '<div class="note">' + (R.err || '') + '</div>';
      // 系统函数
      const ba = DSP.zsys.toBA(zeros, poles, P.K);
      const real = R.realSys;
      const bR = ba.b.map(z => z.re), aR = ba.a.map(z => z.re);
      let e = '<div class="formula">' + UI.tex.render(hzTeX(), true) + '</div>';
      if (real) {
        e += '<div class="formula">' + UI.tex.render('H(z)=\\dfrac{' + DSP.iir.polyTeX(bR, 'z', true) + '}{' + DSP.iir.polyTeX(aR, 'z', true) + '}', true) + '</div>';
        if (R.roc.causal) {
          const terms = [];
          bR.forEach((c, k) => { if (Math.abs(c) > 1e-12) terms.push((c < 0 ? '-' : '+') + fmt(Math.abs(c)) + 'x(n' + (k ? '-' + k : '') + ')'); });
          aR.forEach((c, k) => { if (k > 0 && Math.abs(c) > 1e-12) terms.push((c > 0 ? '-' : '+') + fmt(Math.abs(c)) + 'y(n-' + k + ')'); });
          e += '<div class="note">因果实现的差分方程：</div><div class="formula">' + UI.tex.render('y(n)=' + terms.join('').replace(/^\+/, ''), false) + '</div>';
        } else e += '<div class="note">当前 ROC 非因果，差分方程不能按时间递推实现（只能离线计算）。</div>';
      } else e += '<div class="note">零极点不是共轭成对，系数为复数。</div>';
      eqBox.innerHTML = e;
    }

    function applyParams(p) {
      Object.assign(P, p);
      P.items = (P.items || []).map(it => Object.assign({}, it));
      modeSeg.set(P.mode, true); pairT.set(P.pair, true); snapT.set(P.snap, true); kN.set(P.K, true);
      recompute();
    }
    recompute();
    return {
      reset() { presets.mark(3); applyParams(Object.assign({}, DEFAULTS, JSON.parse(JSON.stringify(PRESETS[3].p)))); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, JSON.parse(JSON.stringify(p)))); },
      exportData() {
        return { json: { zeros: R.zeros, poles: R.poles, K: P.K, roc: R.roc.label, causal: R.roc.causal, stable: R.roc.stable, n: R.inv && R.inv.n, h: R.inv && R.inv.h.map(z => [z.re, z.im]) },
          csv: R.inv ? K.csv(['n', 'Re h(n)', 'Im h(n)'], R.inv.n.map((n, i) => [n, R.inv.h[i].re, R.inv.h[i].im])) : '' };
      }
    };
  }

  const RULES = `
| 性质 | 由 ROC 判断 | 由零极点判断（有理 H(z)） |
| --- | --- | --- |
| 右边序列 | ROC 为 $|z|>R_-$（某圆外部） | ROC 在最外侧极点之外 |
| 左边序列 | ROC 为 $|z|<R_+$ | ROC 在最内侧非零极点之内 |
| 双边序列 | ROC 为圆环 $R_-<|z|<R_+$ | 介于两个极点圆之间 |
| 因果 | ROC 为某圆外部**且包含 $\\infty$** | 右边序列且分子次数 ≤ 分母次数 |
| 稳定 | ROC **包含单位圆** | — |
| 因果稳定 | $R_-<1$，ROC 为 $|z|>R_-$ | **全部极点在单位圆内** |

- ROC 内不能有极点；ROC 以极点为边界。
- 只有 ROC 包含单位圆时，$H(e^{j\\omega})=H(z)|_{z=e^{j\\omega}}$（DTFT）才存在。
`;
  const theory = `
## Z 变换与收敛域

$$X(z)=\\sum_{n=-\\infty}^{\\infty}x(n)z^{-n},\\qquad \\text{ROC：使级数绝对收敛的 } z$$

同一个表达式可对应不同序列，**必须同时给出 ROC**：
$$\\frac{z}{z-a}\\ \\leftrightarrow\\ a^nu(n),\\ |z|>|a|;\\qquad \\frac{z}{z-a}\\ \\leftrightarrow\\ -a^nu(-n-1),\\ |z|<|a|$$

## 系统函数的零极点

$$H(z)=K\\frac{\\prod_i(z-z_i)}{\\prod_k(z-p_k)}$$

- 极点决定 $h(n)$ 的“模式”：$|p|<1$ 的因果项衰减，$|p|>1$ 的因果项发散；共轭极点 $re^{\\pm j\\theta}$ 对应 $r^n\\cos(\\theta n+\\varphi)$。
- **几何法看幅频**：$|H(e^{j\\omega})|=|K|\\frac{\\prod|e^{j\\omega}-z_i|}{\\prod|e^{j\\omega}-p_k|}$——单位圆上的点靠近极点时幅度大（谐振峰），靠近零点时幅度小；零点在单位圆上则该频率幅度为 0（陷波）。

## 逆 Z 变换（部分分式法）

$H(z)=z^d H_0(z)$，$H_0(z)=\\sum c_kz^{-k}+\\sum_i\\frac{A_i}{1-p_iz^{-1}}$，对每个极点按 ROC 选择：ROC 在 $|p_i|$ 外 → $A_ip_i^nu(n)$；ROC 在 $|p_i|$ 内 → $-A_ip_i^nu(-n-1)$。

${RULES}

> [!src] 依据
> 知识库 DSP 第 2 章（Z 变换、ROC、系统函数与因果稳定性）。
`;
  const mistakes = `
## Z 变换常见错误

| 错误 | 正确做法 |
| --- | --- |
| 只写 $X(z)$ 不写 ROC | 表达式 + ROC 才能唯一确定序列 |
| “极点在单位圆内就稳定” | 稳定看 ROC 是否含单位圆；“全部极点在单位圆内”是**因果**系统稳定的条件 |
| ROC 跨过极点 | ROC 以极点为边界，内部不含极点 |
| 左边序列写成 $-a^nu(-n)$ | 应为 $-a^nu(-n-1)$（$n\\le-1$） |
| 部分分式直接对 $X(z)$ 展开 | 通常对 $X(z)/z$ 展开，或写成 $1/(1-pz^{-1})$ 形式 |
| 分子次数高于分母仍判为因果 | $z=\\infty$ 为极点，ROC 不含 $\\infty$，非因果 |
`;
  const examples = [
    { title: '$H(z)=\\dfrac{z^2}{(z-0.5)(z-2)}$ 的三种 ROC', source: '典型题型（软件自拟数据）', body: '分别写出三种 ROC 对应的 $h(n)$，判断因果性与稳定性。',
      steps: ['$\\dfrac{H(z)}{z}=\\dfrac{z}{(z-0.5)(z-2)}=\\dfrac{-1/3}{z-0.5}+\\dfrac{4/3}{z-2}$。', '$|z|>2$：$h(n)=[-\\frac13(0.5)^n+\\frac43 2^n]u(n)$，因果、不稳定。', '$0.5<|z|<2$：$h(n)=-\\frac13(0.5)^nu(n)-\\frac43 2^nu(-n-1)$，非因果、稳定（含单位圆）。', '$|z|<0.5$：$h(n)=[\\frac13(0.5)^n-\\frac43 2^n]u(-n-1)$，非因果、不稳定。'],
      load: { items: [{ t: 'z', re: 0, im: 0, conj: true }, { t: 'p', re: 0.5, im: 0 }, { t: 'p', re: 2, im: 0 }], K: 1, roc: 1 } },
    { title: '因果稳定条件', source: '典型题型', body: '因果系统 $H(z)=\\dfrac{1}{1-az^{-1}}$ 稳定的条件？',
      steps: ['因果 ⇒ ROC 为 $|z|>|a|$。', '稳定 ⇒ ROC 含单位圆 ⇒ $|a|<1$。'] }
  ];

  const R_ = DSP.exam;
  const practice = { generators: [
    { id: 'roc', title: '判断因果与稳定', make(r) {
      const p1 = [0.25, 0.5, 0.8][R_.randInt(r, 0, 2)], p2 = [1.25, 1.5, 2, 3][R_.randInt(r, 0, 3)];
      const rocs = DSP.zsys.rocOptions([C.c(0, 0), C.c(0, 0)], [C.c(p1, 0), C.c(p2, 0)]);
      const i = R_.randInt(r, 0, 2), o = rocs[i];
      return { title: 'ROC 与系统性质', statement: '$H(z)=\\dfrac{z^2}{(z-' + p1 + ')(z-' + p2 + ')}$，ROC：$' + o.label.replace('（含 ∞）', '') + '$。判断：因果（1 是 0 否）、稳定（1 是 0 否），并求 $h(0)$。',
        fields: [{ key: 'c', label: '\\text{因果}', answer: o.causal ? 1 : 0, integer: true }, { key: 's', label: '\\text{稳定}', answer: o.stable ? 1 : 0, integer: true, hint: '看 ROC 是否包含单位圆' },
          { key: 'h0', label: 'h(0)', answer: DSP.zsys.inverse([C.c(0, 0), C.c(0, 0)], [C.c(p1, 0), C.c(p2, 0)], 1, o, 0, 0).h[0].re, hint: '先求部分分式 $A_1,A_2$' }],
        solution: o.kindName + '：' + (o.causal ? '因果' : '非因果') + '，' + (o.stable ? '稳定' : '不稳定') + '；$' + DSP.zsys.inverseTeX(DSP.zsys.partialFractions([C.c(0, 0), C.c(0, 0)], [C.c(p1, 0), C.c(p2, 0)], 1), o, 4) + '$' };
    } },
    { id: 'res', title: '留数（部分分式系数）', make(r) {
      const p1 = R_.randInt(r, 1, 4) / 5, p2 = -R_.randInt(r, 1, 4) / 5;
      const pf = DSP.zsys.partialFractions([C.c(0, 0), C.c(0, 0)], [C.c(p1, 0), C.c(p2, 0)], 1);
      const A1 = pf.terms.find(t => Math.abs(t.p.re - p1) < 1e-9).A.re, A2 = pf.terms.find(t => Math.abs(t.p.re - p2) < 1e-9).A.re;
      return { title: '部分分式', statement: '$H(z)=\\dfrac{1}{(1-' + fmt(p1) + 'z^{-1})(1' + (p2 < 0 ? '+' : '-') + fmt(Math.abs(p2)) + 'z^{-1})}=\\dfrac{A_1}{1-' + fmt(p1) + 'z^{-1}}+\\dfrac{A_2}{1' + (p2 < 0 ? '+' : '-') + fmt(Math.abs(p2)) + 'z^{-1}}$。求 $A_1,A_2$。',
        fields: [{ key: 'a1', label: 'A_1', answer: A1, hint: '$A_1=\\left.(1-p_1z^{-1})H(z)\\right|_{z=p_1}$' }, { key: 'a2', label: 'A_2', answer: A2 }],
        solution: '$A_1=\\dfrac{p_1}{p_1-p_2}=' + fmt(A1) + '$，$A_2=\\dfrac{p_2}{p_2-p_1}=' + fmt(A2) + '$。' };
    } }
  ] };

  UI.registerModule({ id: 'ztrans', title: 'Z 变换与零极点', nav: 'Z 变换与零极点', icon: 'z', group: '第二阶段 · 系统与滤波器',
    desc: '零极点拖动 · ROC 选择 · 因果/稳定 · 同一表达式不同 ROC', theory, mistakes, examples, practice, noBottom: false, mount });
})();
