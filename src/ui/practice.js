/**
 * DSP Studio · 考试训练框架（自主练习 + 错题本 + 本地进度）
 * ------------------------------------------------------------
 * 每个模块在 def.practice.generators 中提供题目生成器：
 *   make(rng) → {
 *     title, statement(Markdown，可含 $TeX$),
 *     fields: [{key, label(TeX), answer(数或{re,im}), integer?, atol?, rtol?, frac?, digits?, hint?(Markdown), unit?}],
 *     hints: [Markdown…]（“提示下一步”按顺序显示）, solution: Markdown（完整解析）
 *   }
 * 交互：隐藏答案 → 分步填写 → 逐项/全部检查（只显示对错，不泄露答案）→ 提示下一步 → 完整解析 →
 *       重新生成参数 → 收藏错题；进度、错题保存在浏览器本地存储（不上传）。
 * onDone(info)：首次“检查全部”时 {checked, ok}；收藏切换时 {starred}；先看解析时 {revealed}。
 * 判分：DSP.exam.checkAnswer —— 等价复数表达式与合理舍入不误判。
 */
(function (global) {
  'use strict';
  const UI = global.UI || (global.UI = {});
  const h = (...a) => UI.h(...a);

  function progress(modId) { return UI.store.get('practice.' + modId, { attempts: 0, correct: 0, perGen: {}, wrong: [], history: [] }); }
  function saveProgress(modId, p) { if (p.history.length > 300) p.history = p.history.slice(-300); UI.store.set('practice.' + modId, p); }
  function newSeed() { return (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0; }

  /**
   * 在容器中渲染一道题。
   * @returns {{problem}}
   */
  function renderProblem(box, def, gen, seed, onDone) {
    box.innerHTML = '';
    const rng = DSP.exam.rng(seed);
    let pb;
    try { pb = gen.make(rng); } catch (e) { box.appendChild(UI.callout('warn', '题目生成失败：' + UI.esc(e.message))); return null; }
    const card = h('div', { class: 'prac-card' });
    card.appendChild(h('div', { class: 'ex-title', html: UI.doc.inline(pb.title || gen.title) + '　<span class="muted" style="font-weight:400;font-size:.85em">题号 ' + gen.id + '-' + (seed % 100000) + '</span>' }));
    card.appendChild(h('div', { class: 'prac-stmt', html: UI.doc.render(pb.statement) }));
    const fieldsBox = h('div', { class: 'prac-fields' });
    const state = {};
    pb.fields.forEach((f, i) => {
      const input = h('input', { type: 'text', class: 'inp', placeholder: f.placeholder || (f.integer ? '整数' : '如 -2+2j、√2/2、1∠45°'), spellcheck: 'false' });
      const res = h('span', { class: 'res' });
      const row = h('div', { class: 'prac-field' }, [h('span', { class: 'prac-lab', html: UI.tex.render(f.label, false) + (f.unit ? ' <span class="muted">(' + f.unit + ')</span>' : '') }), input, res]);
      const why = h('div', { class: 'why' });
      row.appendChild(why);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { check(i); const nx = fieldsBox.querySelectorAll('input')[i + 1]; if (nx) nx.focus(); } });
      state[i] = { input, row, res, why, ok: null };
      fieldsBox.appendChild(row);
    });
    card.appendChild(fieldsBox);
    function check(i) {
      const f = pb.fields[i], st = state[i];
      const r = DSP.exam.checkAnswer(st.input.value, f.answer, { integer: f.integer, atol: f.atol, rtol: f.rtol, frac: f.frac });
      st.ok = r.ok;
      st.row.classList.toggle('ok', r.ok); st.row.classList.toggle('bad', !r.ok);
      st.res.innerHTML = r.ok ? '<span style="color:var(--ok)">✓</span>' : '<span style="color:var(--err)">✗</span>';
      st.why.innerHTML = r.error ? UI.esc(r.error) : (r.ok ? '' : '与正确值不符（已按 ' + (f.integer ? '整数精确' : '容限 ' + UI.fmtVal(r.tol, 4)) + ' 判分）');
      return r.ok;
    }
    const hintBox = h('div', { class: 'prac-hint' });
    const solBox = h('div', { class: 'prac-sol' });
    hintBox.style.display = 'none'; solBox.style.display = 'none';
    let hintIdx = 0, revealed = false, recorded = false;
    const btns = h('div', { class: 'prac-btns' });
    btns.appendChild(UI.w.button('检查全部', () => {
      let all = true;
      pb.fields.forEach((f, i) => { if (!check(i)) all = false; });
      if (!recorded && !revealed) {
        recorded = true;
        const p = progress(def.id);
        p.attempts++; if (all) p.correct++;
        const g = p.perGen[gen.id] || (p.perGen[gen.id] = { attempts: 0, correct: 0 });
        g.attempts++; if (all) g.correct++;
        p.history.push({ gen: gen.id, seed, ok: all, t: Date.now() });
        if (!all && !p.wrong.some(w => w.gen === gen.id && w.seed === seed)) p.wrong.push({ gen: gen.id, seed, t: Date.now(), title: pb.title || gen.title, auto: true });
        saveProgress(def.id, p);
        if (onDone) onDone({ checked: true, ok: all, gen: gen.id, seed });
      }
      UI.toast(all ? '全部正确！' : '有错误项（标红），可点“提示下一步”或检查中间结果', all ? 'ok' : 'warn');
    }, { kind: 'primary' }));
    btns.appendChild(UI.w.button('提示下一步', () => {
      hintBox.style.display = '';
      // 优先给第一个未答对字段的提示，再给总提示
      const firstBad = pb.fields.findIndex((f, i) => state[i].ok !== true);
      const hints = (pb.hints || []).slice();
      let html = '';
      if (firstBad >= 0 && pb.fields[firstBad].hint && !state[firstBad].hinted) {
        state[firstBad].hinted = true;
        html = '<b>关于 ' + UI.tex.render(pb.fields[firstBad].label, false) + '：</b>' + UI.doc.render(pb.fields[firstBad].hint);
      } else if (hintIdx < hints.length) { html = UI.doc.render(hints[hintIdx]); hintIdx++; }
      else html = '<p class="muted">没有更多提示了，可以查看完整解析。</p>';
      hintBox.appendChild(h('div', { class: 'ex-step', html: '<span class="ex-step-no">?</span>' + html }));
    }, { kind: 'ghost' }));
    btns.appendChild(UI.w.button('完整解析', () => {
      if (!revealed && !recorded && onDone) onDone({ revealed: true, gen: gen.id, seed });
      revealed = true;
      solBox.style.display = '';
      const ans = pb.fields.map(f => '$' + f.label + '=' + fmtAns(f) + '$').join('，');
      solBox.innerHTML = '<div class="callout callout-key"><div class="callout-title">参考答案</div><p>' + UI.doc.inline(ans) + '</p></div>' + UI.doc.render(pb.solution || '');
    }, { kind: 'ghost' }));
    const starBtn = UI.w.button('☆ 收藏到错题本', () => {
      const p = progress(def.id);
      const idx = p.wrong.findIndex(w => w.gen === gen.id && w.seed === seed);
      if (idx >= 0) { p.wrong.splice(idx, 1); starBtn.innerHTML = '☆ 收藏到错题本'; UI.toast('已从错题本移除'); }
      else { p.wrong.push({ gen: gen.id, seed, t: Date.now(), title: pb.title || gen.title }); starBtn.innerHTML = '<span class="star">★</span> 已收藏'; UI.toast('已收藏到错题本', 'ok'); }
      saveProgress(def.id, p);
      if (onDone) onDone({ starred: idx < 0, gen: gen.id, seed });
    }, { kind: 'ghost' });
    if (progress(def.id).wrong.some(w => w.gen === gen.id && w.seed === seed)) starBtn.innerHTML = '<span class="star">★</span> 已收藏';
    btns.appendChild(starBtn);
    card.appendChild(btns);
    card.appendChild(hintBox);
    card.appendChild(solBox);
    box.appendChild(card);
    return { problem: pb, get recorded() { return recorded; }, get revealed() { return revealed; } };
  }
  /**
   * 参考答案的显示文本。要求：显示出来的文本必须能通过本题自己的判分（v1.0.1，对应 S08“显示足够精度”）。
   * 判分对小数值按有效数字（相对误差）判，所以这里按有效数字决定小数位数：
   *   小数位数 d = max(4, 5 − 1 − ⌊lg|a|⌋)，即至少保留 5 位有效数字（例如 0.0070498 显示为 0.0070498），
   *   普通量级仍是 4 位小数。复数按模长决定位数。
   */
  function fmtAns(f) {
    const a = f.answer;
    if (typeof a === 'number' && f.integer) return String(Math.round(a));
    const mag = DSP.C.abs(DSP.C.from(a));
    let d = f.digits || 4;
    if (mag > 0 && Number.isFinite(mag)) d = Math.max(d, Math.min(12, 4 - Math.floor(Math.log10(mag))));
    return typeof a === 'number' ? DSP.C.fmtNum(a, d) : DSP.C.fmt(a, d);
  }

  /** 模块“自主练习”选项卡 */
  function build(def) {
    const v = h('div', { class: 'docview' });
    const wrap = h('div', { class: 'prac' });
    v.appendChild(wrap);
    const gens = def.practice.generators;
    let gen = gens[0];
    const head = h('div', { class: 'prac-head' }, [h('h2', { text: def.title + ' · 自主练习' })]);
    const stats = h('div', { class: 'prac-stats' });
    head.appendChild(stats);
    wrap.appendChild(head);
    const genBar = h('div', { class: 'prac-gen' });
    wrap.appendChild(h('div', { class: 'sv-row' }, [h('span', { class: 'muted', text: '题型：' }), genBar, UI.w.button('↻ 重新生成参数', () => fresh(), { kind: 'primary' })]));
    const genSeg = UI.w.seg(null, gens.map(g => ({ value: g.id, label: g.title })), gen.id, (id) => { gen = gens.find(g => g.id === id); fresh(); });
    genBar.appendChild(genSeg.el);
    wrap.appendChild(h('p', { class: 'muted', html: '答案可写成任意等价形式：<code>-2+2j</code>、<code>2j-2</code>、<code>2√2∠135°</code>、<code>2.828e^(j3π/4)</code>、<code>sqrt(2)/2</code> 等。数值允许合理舍入：一般保留 2 位小数即可；绝对值较小的数（小于约 0.37）按相对误差判分（约 3%，至少写出 2～3 位有效数字，不能写成 0）；整数题（长度、阶数、下标等）必须精确。按 Enter 检查当前项并跳到下一项。' }));
    const box = h('div');
    wrap.appendChild(box);
    const wrongBox = h('div', { style: { marginTop: '18px' } });
    wrap.appendChild(wrongBox);
    function refreshStats() {
      const p = progress(def.id);
      stats.innerHTML = '已练 <b>' + p.attempts + '</b> 题，全对 <b>' + p.correct + '</b> 题' + (p.attempts ? '（' + Math.round(100 * p.correct / p.attempts) + '%）' : '') + '　错题本 <b>' + p.wrong.length + '</b> 题';
      renderWrong();
    }
    function renderWrong() {
      const p = progress(def.id);
      wrongBox.innerHTML = '';
      if (!p.wrong.length) return;
      wrongBox.appendChild(h('h3', { text: '本模块错题本' }));
      const list = h('div', { class: 'sv-row' });
      p.wrong.slice().reverse().forEach(w => {
        const g = gens.find(x => x.id === w.gen);
        if (!g) return;
        list.appendChild(UI.w.button((w.auto ? '✗ ' : '★ ') + UI.esc(w.title) + ' #' + (w.seed % 100000), () => { gen = g; genSeg.set(g.id, true); renderProblem(box, def, g, w.seed, refreshStats); box.scrollIntoView({ behavior: 'smooth' }); }, { kind: 'ghost', cls: 'btn-sm' }));
      });
      wrongBox.appendChild(list);
    }
    function fresh() { renderProblem(box, def, gen, newSeed(), refreshStats); }
    fresh();
    refreshStats();
    return v;
  }

  UI.practice = { build, renderProblem, progress, saveProgress, newSeed };
})(typeof globalThis !== 'undefined' ? globalThis : this);
