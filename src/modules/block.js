/**
 * DSP Studio · 模块六：分块卷积（重叠相加法 / 重叠保留法）
 * ------------------------------------------------------------
 * 分段 → 补零（或取重叠段）→ 每段 N 点循环卷积 → 重叠部分相加（或丢弃前 M−1 点）→ 拼接，
 * 逐段动画，并与直接线性卷积逐点对照；展示最后一段补零、输出尾部、N 不足时的混叠错误。
 * 数学全部来自 DSP.conv.overlapAdd / overlapSave（核心算法库），本文件只负责界面与讲解。
 */
(function () {
  'use strict';
  const K = UI.kit, h = UI.h, w = UI.w;
  const fmtN = (v) => K.fn(v, 4);
  const BLOCK_COLORS = ['var(--c-x)', 'var(--c-h)', 'var(--c-y)', 'var(--c-w)', 'var(--c-im)', 'var(--c-mag)'];
  const bc = (k) => BLOCK_COLORS[k % BLOCK_COLORS.length];

  const DEFAULTS = { method: 'ola', x: '1, 2, 3, 4, 5, 6, 7, 8, 9, 10', h: '1, 1, 1', L: 4, N: 6, Ns: 6 };
  const PRESETS = [
    { name: '重叠相加 L=4, N=6', desc: 'x 长 10、h 长 3：N = L+M−1 = 6，相邻段输出重叠 M−1=2 点相加', p: { method: 'ola', L: 4, N: 6 } },
    { name: '重叠相加 N=8（FFT）', desc: 'N 取 2 的幂 8 > L+M−1：每段多出的零不影响结果', p: { method: 'ola', L: 4, N: 8 } },
    { name: '重叠相加 N 不足（错误）', desc: 'N=5 < L+M−1=6：每段循环卷积发生混叠，结果错误', p: { method: 'ola', L: 4, N: 5 } },
    { name: '重叠保留 N=6', desc: '每段 N=6 点、相邻段重叠 M−1=2 点；丢弃每段前 2 点，保留 4 点', p: { method: 'ols', Ns: 6 } },
    { name: '重叠保留 N=8', desc: '每段保留 N−M+1=6 点', p: { method: 'ols', Ns: 8 } },
    { name: '长滤波器 M=5', desc: 'h 长 5：重叠/丢弃 4 点', p: { method: 'ols', h: '1, 2, 3, 2, 1', Ns: 8 } }
  ];

  function mount(lab, api) {
    const P = Object.assign({}, DEFAULTS, api.store.get('params', {}));
    let R = null, steps = [], cur = 0;

    // ---------- 中间图形 ----------
    const cells = K.grid(lab.center, { cols: '1fr 1fr', rows: '1fr 1fr 1fr', areas: ['a a', 'b c', 'd d'], cells: [{ id: 'a', area: 'a' }, { id: 'b', area: 'b' }, { id: 'c', area: 'c' }, { id: 'd', area: 'd' }] });
    const pIn = K.plot(cells.a, { title: '输入 x(n) 分段', xLabel: 'n', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '分块卷积_分段' });
    const pBlk = K.plot(cells.b, { title: '当前段（N 点）', xLabel: 'n（段内）', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '分块卷积_当前段' });
    const pCir = K.plot(cells.c, { title: '本段 N 点循环卷积', xLabel: 'n（段内）', xInteger: true, xName: 'n', labelsTopPad: true, exportName: '分块卷积_循环卷积' });
    const pOut = K.plot(cells.d, { title: '输出拼装', xLabel: 'n', xInteger: true, xName: 'n', yName: 'y(n)', labelsTopPad: true, exportName: '分块卷积_输出' });

    // ---------- 右侧 ----------
    const side = lab.side;
    const pPre = w.panel('预设例题');
    const presets = w.presets(PRESETS, (pr) => applyParams(Object.assign({}, DEFAULTS, pr.p)));
    pPre.body.appendChild(presets.el);
    side.appendChild(pPre.el);
    const pSet = w.panel('方法与参数');
    const mSeg = w.seg(null, [{ value: 'ola', label: '重叠相加 OLA' }, { value: 'ols', label: '重叠保留 OLS' }], P.method, (v) => { P.method = v; syncVis(); recompute(true); });
    const val = (max) => K.validator(K.parseReal, (r) => (r.values.length > max ? '最多 ' + max + ' 点' : ''));
    const xIn = w.text('长输入 x(n)，n=0,1,…（实数，最多 40 点）', P.x, (v) => { P.x = v; recompute(true); }, { validate: val(40) });
    const hIn = w.text('冲激响应 h(n)（实数，长度 M，最多 8 点）', P.h, (v) => { P.h = v; recompute(true); }, { validate: val(8) });
    const lNum = w.num('分段长度 L', { value: P.L, min: 1, max: 20, step: 1, int: true, onChange: (v) => { P.L = v; recompute(true); } });
    const nNum = w.num('点数 N（≥ L+M−1）', { value: P.N, min: 1, max: 32, step: 1, int: true, onChange: (v) => { P.N = v; recompute(true); } });
    const nsNum = w.num('每段长度 N（≥ M）', { value: P.Ns, min: 2, max: 32, step: 1, int: true, onChange: (v) => { P.Ns = v; recompute(true); } });
    const olaBox = h('div', { class: 'row2' }, [lNum.el, nNum.el]);
    [mSeg.el, xIn.el, hIn.el, olaBox, nsNum.el].forEach(e => pSet.body.appendChild(e));
    const gen = w.button('生成 x(n)=n+1（长 10）', () => { P.x = K.range(1, 10).join(', '); xIn.set(P.x, true); recompute(true); }, { kind: 'ghost' });
    const gen2 = w.button('随机 20 点', () => { P.x = K.range(1, 20).map(() => Math.round(Math.random() * 8 - 2)).join(', '); xIn.set(P.x, true); recompute(true); }, { kind: 'ghost' });
    pSet.body.appendChild(h('div', { class: 'btn-row' }, [gen, gen2]));
    side.appendChild(pSet.el);
    const pCur = w.panel('当前步骤');
    const curBox = h('div', { class: 'note' });
    pCur.body.appendChild(curBox);
    side.appendChild(pCur.el);
    const pRes = w.panel('结果与验证');
    const resKv = w.kv([]);
    pRes.body.appendChild(resKv.el);
    side.appendChild(pRes.el);

    // ---------- 底部 ----------
    const player = w.player({ count: 2, interval: 1100, onStep: (i) => { cur = i; draw(); }, labels: (i) => stepLabel(i) });
    const tabs = w.tabs([{ id: 'blk', title: '分段计算表' }, { id: 'out', title: '输出拼装表' }, { id: 'why', title: '要点' }]);
    lab.bottom.appendChild(player.el);
    lab.bottom.appendChild(tabs.el);
    const blkBox = h('div', { class: 'tbl-wrap' }); tabs.panes.blk.appendChild(blkBox);
    const outBox = h('div', { class: 'tbl-wrap' }); tabs.panes.out.appendChild(outBox);
    tabs.panes.why.innerHTML = '<div class="doc" style="max-width:none;padding:4px 6px">' + UI.doc.render(KEYS) + '</div>';

    function syncVis() { olaBox.style.display = P.method === 'ola' ? '' : 'none'; nsNum.el.style.display = P.method === 'ols' ? '' : 'none'; }

    function recompute(reset) {
      let x, hh;
      try { x = K.parseReal(P.x).values; hh = K.parseReal(P.h).values; } catch (e) { return; }
      const M = hh.length;
      try {
        if (P.method === 'ola') {
          if (P.N < P.L || P.N < M) { const n = Math.max(P.L, M); UI.toast('N 不能小于 L 或 M，已调整为 ' + n, 'warn'); P.N = n; nNum.set(n, true); }
          R = DSP.conv.overlapAdd(x, hh, P.L, P.N);
        } else {
          if (P.Ns < M || P.Ns < 2) { const n = Math.max(M, 2); UI.toast('OLS 要求 N ≥ M，已调整为 ' + n, 'warn'); P.Ns = n; nsNum.set(n, true); }
          R = DSP.conv.overlapSave(x, hh, P.Ns);
        }
      } catch (e) { UI.toast(e.message, 'error'); return; }
      R.method = P.method; R.x = x; R.h = hh;
      steps = [{ ph: 'split' }];
      R.blocks.forEach((b, k) => { steps.push({ ph: 'take', k }); steps.push({ ph: 'conv', k }); steps.push({ ph: 'place', k }); });
      steps.push({ ph: 'done' });
      player.setCount(steps.length);
      if (reset) { cur = 0; player.go(0, true); }
      api.store.set('params', P);
      updateTables();
      draw();
    }
    function stepLabel(i) {
      const st = steps[i]; if (!st || !R) return '';
      const ola = R.method === 'ola';
      if (st.ph === 'split') return ola ? '把 x(n) 按每段 L=' + R.L + ' 点切开（共 ' + R.numBlocks + ' 段）' : '前补 M−1=' + (R.M - 1) + ' 个零，按每段 N=' + R.N + ' 点、相邻重叠 M−1 点取段（共 ' + R.numBlocks + ' 段）';
      if (st.ph === 'done') return '全部完成：与直接线性卷积对照';
      const k = st.k;
      if (st.ph === 'take') return '第 ' + k + ' 段：' + (ola ? '取 L 点并补零到 N=' + R.N + ' 点' : '取 N=' + R.N + ' 点（含上一段末尾 ' + (R.M - 1) + ' 点）');
      if (st.ph === 'conv') return '第 ' + k + ' 段：与 h(n) 做 N=' + R.N + ' 点循环卷积';
      return ola ? '第 ' + k + ' 段：输出放到 n=' + R.blocks[k].start + ' 起，与前段重叠部分相加' : '第 ' + k + ' 段：丢弃前 ' + (R.M - 1) + ' 点，保留 ' + R.S + ' 点接到输出后面';
    }
    /** 截至当前步骤，各段是否已完成“放置” */
    function placedCount() {
      const st = steps[cur];
      if (st.ph === 'split') return 0;
      if (st.ph === 'done') return R.numBlocks;
      return st.ph === 'place' ? st.k + 1 : st.k;
    }

    function draw() {
      if (!R) return;
      const st = steps[cur];
      const ola = R.method === 'ola';
      const k = st.k == null ? (st.ph === 'done' ? R.numBlocks - 1 : 0) : st.k;
      const b = R.blocks[k];
      const M = R.M, N = R.N, Lx = R.x.length;
      const xMin = ola ? -1 : -(M - 1) - 1;
      const xMax = Math.max(R.outLen, ola ? R.numBlocks * R.L + N - R.L : R.xp.length - (M - 1)) + 0.5;
      // (a) 输入分段
      const sA = [];
      const ymax = Math.max(1, ...R.x.map(Math.abs));
      const top = ymax * 1.25;
      if (ola) {
        R.blocks.forEach(bb => {
          sA.push({ type: 'xband', x0: bb.start - 0.5, x1: bb.start + R.L - 0.5, color: bc(bb.k), opacity: bb.k === k && st.ph !== 'split' && st.ph !== 'done' ? 0.2 : 0.07, label: '第' + bb.k + '段' + (bb.realLen < R.L ? '(补' + (R.L - bb.realLen) + '零)' : '') });
          if (bb.realLen < R.L) sA.push({ type: 'stem', x: K.range(bb.start + bb.realLen, bb.start + R.L - 1), y: new Array(R.L - bb.realLen).fill(0), color: 'var(--c-env)', hollow: true, name: '' });
        });
      } else {
        sA.push({ type: 'xband', x0: -(M - 1) - 0.5, x1: -0.5, color: 'var(--c-env)', opacity: 0.18, label: '前补 ' + (M - 1) + ' 零' });
        R.blocks.forEach(bb => {
          const lvl = top * (1 + 0.09 * (bb.k % 2));
          const on = bb.k === k && st.ph !== 'split' && st.ph !== 'done';
          sA.push({ type: 'rect', x0: bb.xFrom - 0.4, x1: bb.xTo + 0.4, y0: -ymax * 0.12 - 0.05 * bb.k, y1: lvl, color: bc(bb.k), width: on ? 2.2 : 1, fill: bc(bb.k), fillOpacity: on ? 0.14 : 0.03 });
          sA.push({ type: 'text', x: (bb.xFrom + bb.xTo) / 2, y: lvl, dy: -4, text: '第' + bb.k + '段', color: bc(bb.k), size: 10.5 });
        });
        const padTail = R.xp.length - (M - 1) - Lx;
        if (padTail > 0) sA.push({ type: 'stem', x: K.range(Lx, Lx + padTail - 1), y: new Array(padTail).fill(0), color: 'var(--c-env)', hollow: true, name: '' });
        sA.push({ type: 'stem', x: K.range(-(M - 1), -1), y: new Array(M - 1).fill(0), color: 'var(--c-env)', hollow: true, name: '' });
      }
      sA.push({ type: 'stem', x: K.range(0, Lx - 1), y: R.x, color: 'var(--c-x)', name: 'x(n)', labels: Lx <= 24 });
      pIn.setOptions({ xDomain: [xMin, xMax], yDomain: [Math.min(0, ...R.x) * 1.2 - ymax * 0.2, top * 1.32],
        title: ola ? '输入 x(n)（长 ' + Lx + '）：每段 L=' + R.L + ' 点，共 ' + R.numBlocks + ' 段（不重叠）' : '输入 x(n)（长 ' + Lx + '）：前补 M−1=' + (M - 1) + ' 个零，每段 N=' + N + ' 点，相邻段重叠 ' + (M - 1) + ' 点' }).setSeries(sA);

      // (b) 当前段
      const showBlk = st.ph !== 'split';
      const segVals = ola ? b.padded : b.input;
      const sB = [];
      if (showBlk) {
        if (ola) {
          sB.push({ type: 'stem', x: K.range(0, b.realLen - 1), y: segVals.slice(0, b.realLen), color: bc(k), name: 'x' + k + '(n)', labels: N <= 24 });
          if (N > b.realLen) sB.push({ type: 'stem', x: K.range(b.realLen, N - 1), y: segVals.slice(b.realLen), color: 'var(--c-env)', hollow: true, name: '补零 ' + (N - b.realLen) + ' 点' });
        } else {
          if (M > 1) sB.push({ type: 'xband', x0: -0.5, x1: M - 1.5, color: 'var(--c-env)', opacity: 0.12, label: k === 0 ? '前补的零' : '与上一段重叠' });
          sB.push({ type: 'stem', x: K.range(0, N - 1), y: segVals, color: bc(k), name: '第 ' + k + ' 段输入', labels: N <= 24 });
        }
        sB.push({ type: 'stem', x: K.range(0, M - 1).map(v => v + 0.18), y: R.h, color: 'var(--c-h)', hollow: true, name: 'h(n)', opacity: 0.7 });
      }
      pBlk.setOptions({ xDomain: [-0.8, N - 0.2], title: showBlk ? (ola ? '第 ' + k + ' 段：x' + k + '(n) 补零到 N=' + N : '第 ' + k + ' 段输入（原 x 的 n=' + b.xFrom + '～' + b.xTo + '）') : '当前段（N 点）' }).setSeries(sB);

      // (c) 循环卷积结果
      const sC = [];
      const showC = st.ph === 'conv' || st.ph === 'place' || st.ph === 'done';
      if (showC) {
        if (ola) {
          const bad = !R.valid;
          sC.push({ type: 'stem', x: K.range(0, N - 1), y: b.circ, color: bc(k), name: 'y' + k + '(n)', labels: N <= 24 });
          if (N - R.L > 0) sC.push({ type: 'xband', x0: R.L - 0.5, x1: N - 0.5, color: 'var(--c-hl)', opacity: 0.08, label: '与下一段重叠 ' + (N - R.L) + ' 点' });
          if (bad) sC.push({ type: 'xband', x0: -0.5, x1: R.L + M - 2 - N + 0.5, color: 'var(--err)', opacity: 0.14, label: '混叠（N<L+M−1）' });
        } else {
          if (M > 1) sC.push({ type: 'xband', x0: -0.5, x1: M - 1.5, color: 'var(--err)', opacity: 0.12, label: '丢弃前 M−1=' + (M - 1) + ' 点（被混叠）' });
          sC.push({ type: 'stem', x: K.range(0, M - 2), y: b.discarded, color: 'var(--c-env)', hollow: true, name: '丢弃' });
          sC.push({ type: 'stem', x: K.range(M - 1, N - 1), y: b.kept, color: bc(k), name: '保留 ' + R.S + ' 点', labels: N <= 24 });
        }
      }
      pCir.setOptions({ xDomain: [-0.8, N - 0.2], title: showC ? '第 ' + k + ' 段 N=' + N + ' 点循环卷积' : '本段 N 点循环卷积' }).setSeries(sC);

      // (d) 输出拼装
      const placed = placedCount();
      const sD = [];
      const acc = new Array(R.outLen).fill(0);
      if (ola) {
        for (let q = 0; q < placed; q++) {
          const bb = R.blocks[q];
          const xs = K.range(bb.start, bb.start + N - 1).filter(n => n < R.outLen + N);
          sD.push({ type: 'stem', x: xs.map(n => n + 0.12 * ((q % 3) - 1)), y: bb.circ.slice(0, xs.length), color: bc(q), name: q < 4 ? 'y' + q + '(n−' + bb.start + ')' : '', hollow: true, opacity: 0.55, r: 2.6 });
          if (q > 0 && N > R.L) sD.push({ type: 'xband', x0: bb.start - 0.5, x1: bb.start + (N - R.L) - 0.5, color: 'var(--c-hl)', opacity: 0.07 });
          bb.circ.forEach((v, i) => { if (bb.start + i < R.outLen) acc[bb.start + i] += v; });
        }
        const lim = placed === R.numBlocks ? R.outLen : Math.min(R.outLen, placed * R.L);
        if (lim > 0) sD.push({ type: 'stem', x: K.range(0, lim - 1), y: acc.slice(0, lim), color: 'var(--c-y)', name: '累加结果（已确定）', labels: R.outLen <= 30 });
      } else {
        const kept = [];
        for (let q = 0; q < placed; q++) R.blocks[q].kept.forEach((v, i) => { if (q * R.S + i < R.outLen) kept.push(v); });
        for (let q = 0; q < placed; q++) sD.push({ type: 'xband', x0: q * R.S - 0.5, x1: Math.min(R.outLen, (q + 1) * R.S) - 0.5, color: bc(q), opacity: 0.08, label: '第' + q + '段保留' });
        if (kept.length) sD.push({ type: 'stem', x: K.range(0, kept.length - 1), y: kept, color: 'var(--c-y)', name: '拼接结果', labels: R.outLen <= 30 });
      }
      if (st.ph === 'done') sD.push({ type: 'stem', x: K.range(0, R.outLen - 1).map(n => n + 0.25), y: R.yDirect, color: 'var(--c-env)', hollow: true, name: '直接线性卷积' });
      pOut.setOptions({ xDomain: [xMin, xMax], title: '输出 y(n)（长 Lx+M−1=' + R.outLen + '）' + (st.ph === 'done' ? '：与直接线性卷积最大偏差 ' + R.maxErr.toExponential(1) : '') }).setSeries(sD);

      updateSide(st, k);
      blkBox.querySelectorAll('tbody tr').forEach(tr => tr.classList.toggle('hl', st.k != null && +tr.dataset.k === st.k));
    }

    function updateSide(st, k) {
      const ola = R.method === 'ola', M = R.M, N = R.N, b = R.blocks[k];
      let s = '';
      if (st.ph === 'split') {
        s = ola ? '重叠相加：输入<b>不重叠</b>地按 L=' + R.L + ' 点分段；每段补零到 N 点，与 h 做循环卷积；每段输出长 L+M−1=' + (R.L + M - 1) + '，比 L 多 M−1=' + (M - 1) + ' 点，与下一段输出<b>重叠相加</b>。'
          : '重叠保留：输入<b>重叠</b>地取段，每段 N=' + N + ' 点，与上一段重叠 M−1=' + (M - 1) + ' 点；第一段前补 M−1 个零。每段循环卷积的前 M−1 点被循环混叠污染，<b>丢弃</b>；后 N−M+1=' + R.S + ' 点正确，<b>保留并拼接</b>。';
      } else if (st.ph === 'done') {
        s = '全部 ' + R.numBlocks + ' 段完成。输出取前 Lx+M−1=' + R.outLen + ' 点。' + (R.maxErr < 1e-9 ? '与直接线性卷积<b>完全一致</b>。' : '<b style="color:var(--err)">与直接线性卷积不一致</b>：' + (ola ? 'N=' + N + ' < L+M−1=' + (R.L + M - 1) + '，每段循环卷积发生时域混叠。' : ''));
      } else if (ola) {
        s = '<b>第 ' + k + ' 段</b>：x' + k + '(n) = x(n+' + b.start + ')，n=0～' + (R.L - 1) + (b.realLen < R.L ? '（最后一段只有 ' + b.realLen + ' 个有效点，其余补零）' : '') + '。';
        if (st.ph !== 'take') s += '<br>N=' + N + ' 点循环卷积 = {' + b.circ.map(fmtN).join(', ') + '}' + (R.valid ? '（N ≥ L+M−1，等于线性卷积）' : '（N < L+M−1，前 ' + (R.L + M - 1 - N) + ' 点混叠！）');
        if (st.ph === 'place') s += '<br>放到 n=' + b.start + '～' + (b.start + N - 1) + '；与前一段输出的末尾 ' + (N - R.L) + ' 点重叠相加。';
      } else {
        s = '<b>第 ' + k + ' 段</b>：取 xp 的第 ' + b.inStart + '～' + (b.inStart + N - 1) + ' 点（原 x 的 n=' + b.xFrom + '～' + b.xTo + '，越界处为补零）。';
        if (st.ph !== 'take') s += '<br>循环卷积 = {' + b.circ.map(fmtN).join(', ') + '}';
        if (st.ph === 'place') s += '<br>丢弃前 ' + (M - 1) + ' 点 {' + b.discarded.map(fmtN).join(', ') + '}，保留 {' + b.kept.map(fmtN).join(', ') + '} → 输出 n=' + b.outStart + '～' + (b.outStart + R.S - 1) + '。';
      }
      curBox.innerHTML = s;
      const items = [{ k: '输入长度 Lx / 滤波器长度 M', v: R.x.length + ' / ' + M }];
      if (ola) {
        items.push({ k: '段长 L / 点数 N', v: R.L + ' / ' + N });
        items.push({ k: '条件 N ≥ L+M−1', v: N + ' ≥ ' + (R.L + M - 1) + (R.valid ? ' ✓' : ' ✗'), cls: R.valid ? 'ok' : 'bad' });
        items.push({ k: '段数 ⌈Lx/L⌉', v: String(R.numBlocks) });
        // v1.0.1：N < L+M−1 时（条件不满足）重叠点数 N−L 小于 M−1，不能再写“其中有效 M−1”
        items.push({ k: '相邻输出重叠', v: R.valid ? (N - R.L) + ' 点（其中可能非零的 M−1=' + (M - 1) + ' 点）' : (N - R.L) + ' 点（不足 M−1=' + (M - 1) + '：循环卷积已混叠，结果错误）', cls: R.valid ? '' : 'bad' });
      } else {
        items.push({ k: '每段 N / 保留 S=N−M+1', v: N + ' / ' + R.S });
        items.push({ k: '前补零 / 丢弃', v: (M - 1) + ' 个 / 每段前 ' + (M - 1) + ' 点' });
        items.push({ k: '段数 ⌈(Lx+M−1)/S⌉', v: String(R.numBlocks) });
      }
      items.push({ k: '输出长度 Lx+M−1', v: String(R.outLen) });
      items.push({ k: '与直接卷积最大偏差', v: R.maxErr.toExponential(2), cls: R.maxErr < 1e-9 ? 'ok' : 'bad' });
      resKv.set(items);
    }

    function updateTables() {
      const ola = R.method === 'ola';
      let s = '<table class="tbl"><thead><tr><th class="c">段 k</th><th class="c">' + (ola ? '原 x 下标' : 'xp 下标（原 x 下标）') + '</th><th class="l">' + (ola ? '段 x_k(n)（补零到 N）' : '段输入（N 点）') + '</th><th class="l">N 点循环卷积</th><th class="l">' + (ola ? '放置位置' : '保留部分 → 输出位置') + '</th></tr></thead><tbody>';
      R.blocks.forEach(b => {
        if (ola) s += '<tr data-k="' + b.k + '"><td class="c">' + b.k + '</td><td class="c">' + b.start + '～' + (b.start + b.realLen - 1) + '</td><td class="l mono">' + b.padded.map(fmtN).join(', ') + '</td><td class="l mono">' + b.circ.map(fmtN).join(', ') + '</td><td class="l">n=' + b.start + '～' + (b.start + R.N - 1) + '</td></tr>';
        else s += '<tr data-k="' + b.k + '"><td class="c">' + b.k + '</td><td class="c">' + b.inStart + '～' + (b.inStart + R.N - 1) + '（' + b.xFrom + '～' + b.xTo + '）</td><td class="l mono">' + b.input.map(fmtN).join(', ') + '</td><td class="l mono"><span class="muted">' + b.discarded.map(fmtN).join(', ') + '</span>' + (b.discarded.length ? ' | ' : '') + b.circ.slice(R.M - 1).map(fmtN).join(', ') + '</td><td class="l mono">' + b.kept.map(fmtN).join(', ') + ' → n=' + b.outStart + '～' + (b.outStart + R.S - 1) + '</td></tr>';
      });
      blkBox.innerHTML = s + '</tbody></table>';
      blkBox.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { const k = +tr.dataset.k; const i = steps.findIndex(st => st.ph === 'place' && st.k === k); if (i >= 0) player.go(i); }));
      // 输出拼装表
      const n = R.outLen;
      let t = '<table class="tbl" style="width:auto"><thead><tr><th class="l">n</th>' + K.range(0, n - 1).map(i => '<th class="c">' + i + '</th>').join('') + '</tr></thead><tbody>';
      if (ola) {
        R.blocks.forEach(b => { t += '<tr><td class="l" style="color:' + bc(b.k) + '">第 ' + b.k + ' 段</td>' + K.range(0, n - 1).map(i => { const j = i - b.start; return '<td class="c">' + (j >= 0 && j < R.N ? fmtN(b.circ[j]) : '') + '</td>'; }).join('') + '</tr>'; });
      } else {
        R.blocks.forEach(b => { t += '<tr><td class="l" style="color:' + bc(b.k) + '">第 ' + b.k + ' 段保留</td>' + K.range(0, n - 1).map(i => { const j = i - b.outStart; return '<td class="c">' + (j >= 0 && j < R.S ? fmtN(b.kept[j]) : '') + '</td>'; }).join('') + '</tr>'; });
      }
      t += '<tr class="hl"><td class="l"><b>y(n)</b></td>' + R.y.map(v => '<td class="c"><b>' + fmtN(v) + '</b></td>').join('') + '</tr>';
      t += '<tr><td class="l">直接卷积</td>' + R.yDirect.map((v, i) => '<td class="c' + (Math.abs(v - R.y[i]) > 1e-9 ? ' bad' : '') + '">' + fmtN(v) + '</td>').join('') + '</tr>';
      outBox.innerHTML = t + '</tbody></table>';
    }

    function applyParams(p) {
      Object.assign(P, p);
      mSeg.set(P.method, true); xIn.set(P.x, true); hIn.set(P.h, true); lNum.set(P.L, true); nNum.set(P.N, true); nsNum.set(P.Ns, true);
      syncVis();
      recompute(true);
    }
    syncVis();
    recompute(true);
    return {
      player,
      reset() { presets.mark(0); applyParams(Object.assign({}, DEFAULTS)); },
      applyExample(p) { applyParams(Object.assign({}, DEFAULTS, p)); },
      exportData() {
        return { json: { params: P, y: R.y, yDirect: R.yDirect, maxErr: R.maxErr, blocks: R.blocks },
          csv: K.csv(['n', 'y(n) 分块', 'y(n) 直接'], R.y.map((v, i) => [i, v, R.yDirect[i]])) };
      }
    };
  }

  const KEYS = `
| | 重叠相加 OLA | 重叠保留 OLS |
| --- | --- | --- |
| 输入分段 | 不重叠，每段 $L$ 点 | 重叠 $M-1$ 点，每段 $N$ 点（首段前补 $M-1$ 个零） |
| 每段处理 | 补零到 $N\\ge L+M-1$，做 $N$ 点循环卷积 | 直接做 $N$ 点循环卷积（$N\\ge M$） |
| 输出处理 | 相邻段输出重叠 $M-1$ 点**相加** | 每段**丢弃前 $M-1$ 点**，保留后 $N-M+1$ 点**拼接** |
| 为什么 | 每段输出长 $L+M-1$，比输入段多出 $M-1$ 点“尾巴” | 循环卷积前 $M-1$ 点有循环混叠，其余点等于线性卷积 |
`;
  const theory = `
## 为什么要分块

输入很长（甚至无限长、实时到来）时，不能一次做 $L_x+M-1$ 点 FFT。把输入切成短段，每段用 FFT 做循环卷积，再拼起来——这就是**分块卷积**。

## 重叠相加法（Overlap-Add）

1. 把 $x(n)$ 分成不重叠的段 $x_k(n)=x(n+kL)R_L(n)$。
2. 每段与 $h(n)$（长 $M$）的线性卷积 $y_k(n)$ 长 $L+M-1$；用 $N\\ge L+M-1$ 点循环卷积（FFT）可以无混叠地得到它。
3. $y(n)=\\sum_k y_k(n-kL)$：第 $k$ 段输出放在 $n=kL$ 起，与下一段输出的前 $M-1$ 点**重叠相加**。

## 重叠保留法（Overlap-Save）

1. 第一段前补 $M-1$ 个零；每段取 $N$ 点，相邻段**重叠 $M-1$ 点**（每次前进 $N-M+1$ 点）。
2. 每段直接与 $h(n)$ 做 $N$ 点循环卷积。由于输入段不补零，循环卷积的**前 $M-1$ 点**混入了段尾的“绕回”项，是错的；后 $N-M+1$ 点等于线性卷积。
3. **丢弃**每段前 $M-1$ 点，把保留的 $N-M+1$ 点依次**拼接**。

## 最后一段与尾部

- OLA：最后一段可能不足 $L$ 点，补零即可；最后一段输出的末尾 $M-1$ 点就是整个线性卷积的“尾巴”，总长 $L_x+M-1$。
- OLS：总共需要 $\\lceil (L_x+M-1)/(N-M+1)\\rceil$ 段才能覆盖输出尾部；末段输入不足处补零，最后截取前 $L_x+M-1$ 点。

> [!src] 依据
> 知识库《DFT专题》分段卷积部分（课件第 3 章）。预设数据为软件自拟练习数据。
`;
  const mistakes = `
## 分块卷积常见错误

| 错误 | 正确做法 |
| --- | --- |
| OLA 中 $N$ 取 $L$ | $N\\ge L+M-1$，否则每段循环卷积混叠（可在预设“N 不足”中看到误差） |
| OLS 丢弃后 $M-1$ 点 | 丢弃的是每段循环卷积的**前** $M-1$ 点 |
| OLS 忘记首段前补 $M-1$ 个零 | 不补零则输出整体错位 $M-1$ 点 |
| OLS 相邻段不重叠 | 相邻输入段重叠 $M-1$ 点（步进 $N-M+1$） |
| 漏掉输出尾部 | 输出总长 $L_x+M-1$，最后一段的尾巴要保留 |
| 把 OLA 的“重叠”理解为输入重叠 | OLA 输入不重叠，是**输出**重叠相加；OLS 是**输入**重叠 |
`;
  const examples = [
    { title: '重叠相加：$x(n)=n+1\\ (0\\le n\\le9)$，$h=\\{1,1,1\\}$，$L=4$', source: '典型题型（软件自拟数据）', body: '用重叠相加法（$N=6$）计算 $y(n)$。',
      steps: ['$M=3$，$N=L+M-1=6$；分 3 段：$\\{1,2,3,4\\},\\{5,6,7,8\\},\\{9,10,0,0\\}$。', '各段卷积：$y_0=\\{1,3,6,9,7,4\\}$，$y_1=\\{5,11,18,21,15,8\\}$，$y_2=\\{9,19,19,10,0,0\\}$。', '放置在 $n=0,4,8$ 起，重叠 2 点相加：$y(4)=7+5=12$，$y(5)=4+11=15$，$y(8)=15+9=24$，$y(9)=8+19=27$。', '$y=\\{1,3,6,9,12,15,18,21,24,27,19,10\\}$，长 $10+3-1=12$。'],
      load: { method: 'ola', L: 4, N: 6 } },
    { title: '重叠保留：同一输入，$N=6$', source: '典型题型（软件自拟数据）', body: '用重叠保留法计算，指出每段丢弃哪些点。',
      steps: ['前补 2 个零：$xp=\\{0,0,1,2,\\dots,10,\\dots\\}$；每段 6 点，步进 $S=N-M+1=4$。', '第 0 段 $\\{0,0,1,2,3,4\\}$ 的循环卷积 $\\{7,4,1,3,6,9\\}$，丢弃前 2 点 $\\{7,4\\}$，保留 $\\{1,3,6,9\\}$。', '第 1 段 $\\{3,4,5,6,7,8\\}$ → 保留 $\\{12,15,18,21\\}$；第 2 段 $\\{7,8,9,10,0,0\\}$ → 保留 $\\{24,27,19,10\\}$。', '拼接得到与重叠相加相同的结果。'],
      load: { method: 'ols', Ns: 6 } }
  ];

  const R_ = DSP.exam;
  const practice = { generators: [
    { id: 'ola', title: '重叠相加参数', make(r) {
      const Lx = R_.randInt(r, 50, 1000), M = R_.randInt(r, 5, 60), L = [32, 64, 100, 128, 200][R_.randInt(r, 0, 4)];
      return { title: '重叠相加', statement: '输入长 $' + Lx + '$，滤波器长 $M=' + M + '$，分段长 $L=' + L + '$。求：段数、每段循环卷积最小点数 $N$、相邻段输出重叠点数、输出总长。',
        fields: [{ key: 'k', label: '\\text{段数}', answer: Math.ceil(Lx / L), integer: true, hint: '$\\lceil L_x/L\\rceil$' }, { key: 'N', label: 'N_{\\min}', answer: L + M - 1, integer: true }, { key: 'o', label: '\\text{重叠}', answer: M - 1, integer: true }, { key: 'len', label: '\\text{输出长}', answer: Lx + M - 1, integer: true }],
        solution: '段数 $\\lceil ' + Lx + '/' + L + '\\rceil=' + Math.ceil(Lx / L) + '$；$N\\ge L+M-1=' + (L + M - 1) + '$；重叠 $M-1=' + (M - 1) + '$；输出长 ' + (Lx + M - 1) + '。' };
    } },
    { id: 'ols', title: '重叠保留参数', make(r) {
      let M = R_.randInt(r, 3, 40);
      const N = [32, 64, 128, 256][R_.randInt(r, 0, 3)], Lx = R_.randInt(r, 100, 2000);
      // v1.0.1（一致性检查）：重叠保留要求 M < N（否则每段有效点数 N−M+1 ≤ 0，段数为负或无穷）。
      // 只对 M ≥ N/2 的少数种子重新映射 M，其余种子的题目与 v1.0.0 完全相同（错题本按题号重做不受影响）。
      if (M >= N / 2) M = 3 + (M % Math.floor(N / 2 - 3));
      const S = N - M + 1;
      return { title: '重叠保留', statement: '滤波器长 $M=' + M + '$，每段 $N=' + N + '$ 点，输入长 $' + Lx + '$。求：每段丢弃点数、每段有效输出点数、相邻段重叠点数、所需段数。',
        fields: [{ key: 'd', label: '\\text{丢弃}', answer: M - 1, integer: true }, { key: 's', label: 'N-M+1', answer: S, integer: true }, { key: 'o', label: '\\text{输入重叠}', answer: M - 1, integer: true }, { key: 'k', label: '\\text{段数}', answer: Math.ceil((Lx + M - 1) / S), integer: true, hint: '$\\lceil(L_x+M-1)/(N-M+1)\\rceil$' }],
        solution: '丢弃前 $' + (M - 1) + '$ 点，保留 $' + S + '$ 点，输入重叠 $' + (M - 1) + '$ 点，段数 $\\lceil' + (Lx + M - 1) + '/' + S + '\\rceil=' + Math.ceil((Lx + M - 1) / S) + '$。' };
    } },
    { id: 'olaval', title: '重叠相加求值', make(r) {
      const x = K.range(1, 8).map(() => R_.randInt(r, 0, 4)), hh = [R_.randInt(r, 1, 2), R_.randInt(r, -1, 2)];
      const res = DSP.conv.overlapAdd(x, hh, 4, 5);
      return { title: '重叠相加（L=4，N=5）', statement: '$x=\\{' + x.join(',') + '\\}$，$h=\\{' + hh.join(',') + '\\}$，$L=4$、$N=5$ 重叠相加。求第 0 段输出 $y_0$ 的最后一点、第 1 段输出 $y_1$ 的第一点，以及 $y(4)$。',
        fields: [{ key: 'a', label: 'y_0(4)', answer: res.blocks[0].circ[4], integer: true }, { key: 'b', label: 'y_1(0)', answer: res.blocks[1].circ[0], integer: true }, { key: 'c', label: 'y(4)', answer: res.y[4], integer: true, hint: '$y(4)=y_0(4)+y_1(0)$' }],
        solution: '$y_0=\\{' + res.blocks[0].circ.join(',') + '\\}$，$y_1=\\{' + res.blocks[1].circ.join(',') + '\\}$，$y(4)=' + res.blocks[0].circ[4] + '+' + res.blocks[1].circ[0] + '=' + res.y[4] + '$。' };
    } }
  ] };

  UI.registerModule({ id: 'block', title: '分块卷积（重叠相加 / 重叠保留）', nav: '分块卷积 OLA/OLS', icon: 'block', group: '第一阶段 · 核心算法',
    desc: '分段 · 补零 · 循环卷积 · 重叠相加 / 丢弃 M−1 点 · 拼接', theory, mistakes, examples, practice, mount });
})();
