/**
 * DSP Studio · 考试训练中心
 * ------------------------------------------------------------
 * 汇总各模块 def.practice.generators：
 *   总览（各模块/各题型的练习次数与正确率、薄弱题型）、综合练习（跨模块随机，可优先薄弱题型）、
 *   限时小测（指定题数与时限，结束后给出逐题结果）、错题本（跨模块，重做、移出）、进度管理（导出/导入/清空）。
 * 所有记录只存在本机浏览器 localStorage（键前缀 dsp-studio.v1.practice.），不上传。
 * 题目本身由各模块的生成器给出（参数随机、答案由核心算法库计算），本文件不自造题目、不声称来自真题。
 */
(function () {
  'use strict';
  const h = UI.h, w = UI.w;
  const pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : '—');
  const day = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const defs = () => UI.modules.filter(m => m.practice && m.practice.generators && m.practice.generators.length);
  const P = UI.practice;

  function mount(lab) {
    const box = h('div', { class: 'train' });
    lab.center.appendChild(box);
    box.appendChild(h('h1', { text: '考试训练中心' }));
    box.appendChild(h('p', { class: 'muted', html: '汇总各模块“自主练习”的题型。题目参数随机生成、答案由核心算法库计算，属于<b>典型题型（软件自拟数据）</b>，不是历年真题。练习记录与错题只保存在本机浏览器，不会上传。' }));
    const sections = [{ id: 'over', title: '总览' }, { id: 'mix', title: '综合练习' }, { id: 'quiz', title: '限时小测' }, { id: 'wrong', title: '错题本' }, { id: 'data', title: '进度管理' }];
    const nav = w.seg(null, sections.map(s => ({ value: s.id, label: s.title })), 'over', (v) => show(v));
    nav.el.classList.add('train-nav');
    box.appendChild(nav.el);
    const panes = {};
    sections.forEach(s => { panes[s.id] = h('div', { class: 'train-pane' }); box.appendChild(panes[s.id]); });
    let curSec = 'over';
    function show(id) {
      curSec = id;
      Object.keys(panes).forEach(k => { panes[k].style.display = k === id ? '' : 'none'; });
      nav.set(id, true);
      if (id === 'over') renderOverview();
      if (id === 'wrong') renderWrong();
      if (id === 'mix' && !mixState.inited) initMix();
      if (id === 'quiz' && !quizState.inited) initQuiz();
      if (id === 'data') renderData();
    }

    // ================= 模块选择（综合练习与小测共用） =================
    const selMods = new Set(UI.store.get('train.mods', defs().map(d => d.id)).filter(id => defs().some(d => d.id === id)));
    if (!selMods.size) defs().forEach(d => selMods.add(d.id));
    function modChips(onChange) {
      const row = h('div', { class: 'chip-row' });
      const draw = () => {
        row.innerHTML = '';
        defs().forEach(d => {
          const b = h('button', { type: 'button', class: 'chip' + (selMods.has(d.id) ? ' on' : ''), html: UI.esc(d.nav || d.title) });
          b.addEventListener('click', () => {
            if (selMods.has(d.id)) { if (selMods.size > 1) selMods.delete(d.id); } else selMods.add(d.id);
            UI.store.set('train.mods', [...selMods]); draw(); if (onChange) onChange();
          });
          row.appendChild(b);
        });
        const all = h('button', { type: 'button', class: 'chip ghost', html: '全选' });
        all.addEventListener('click', () => { defs().forEach(d => selMods.add(d.id)); UI.store.set('train.mods', [...selMods]); draw(); if (onChange) onChange(); });
        row.appendChild(all);
      };
      draw();
      return { el: row, redraw: draw };
    }

    /** 按模块与题型抽一道题；weak=true 时按（1−正确率）加权，没练过的题型权重也较高 */
    function pick(rng, weak) {
      const pool = [];
      defs().filter(d => selMods.has(d.id)).forEach(d => {
        const pr = P.progress(d.id);
        d.practice.generators.forEach(g => {
          const st = pr.perGen[g.id];
          let wgt = 1;
          if (weak) wgt = st && st.attempts ? 0.15 + (1 - st.correct / st.attempts) * 2 : 1.2;
          pool.push({ d, g, wgt });
        });
      });
      const tot = pool.reduce((a, b) => a + b.wgt, 0);
      let r = rng() * tot;
      for (const it of pool) { r -= it.wgt; if (r <= 0) return it; }
      return pool[pool.length - 1];
    }

    // ================= 总览 =================
    function renderOverview() {
      const el = panes.over;
      el.innerHTML = '';
      let A = 0, Cc = 0, Wn = 0, week = 0;
      const now = Date.now();
      const genRows = [];
      const rows = defs().map(d => {
        const p = P.progress(d.id);
        A += p.attempts; Cc += p.correct; Wn += p.wrong.length;
        week += p.history.filter(x => now - x.t < 7 * 864e5).length;
        d.practice.generators.forEach(g => { const s = p.perGen[g.id]; if (s && s.attempts) genRows.push({ d, g, s }); });
        const last = p.history.length ? p.history[p.history.length - 1].t : null;
        return { d, p, last };
      });
      el.appendChild(h('div', { class: 'train-kpis', html:
        kpi('已练题数', A) + kpi('全对', Cc + '<small>（' + pct(Cc, A) + '）</small>') + kpi('错题本', Wn) + kpi('近 7 天', week + '<small> 题</small>') }));
      let t = '<table class="tbl train-tbl"><thead><tr><th>模块</th><th class="c">题型</th><th class="c">已练</th><th class="c">全对</th><th>正确率</th><th class="c">错题</th><th class="c">最近练习</th><th class="c">操作</th></tr></thead><tbody>';
      rows.forEach(({ d, p, last }) => {
        const r = p.attempts ? p.correct / p.attempts : 0;
        t += '<tr><td>' + UI.esc(d.title) + '</td><td class="c">' + d.practice.generators.length + '</td><td class="c">' + p.attempts + '</td><td class="c">' + p.correct + '</td><td><div class="bar"><div class="bar-fill" style="width:' + (100 * r).toFixed(0) + '%"></div><span>' + pct(p.correct, p.attempts) + '</span></div></td><td class="c">' + p.wrong.length + '</td><td class="c muted">' + (last ? day(last) : '—') + '</td><td class="c"><a class="lnk" href="#' + d.id + '?tab=practice">去练习</a></td></tr>';
      });
      el.appendChild(h('div', { html: t + '</tbody></table>' }));
      el.appendChild(h('h3', { text: '各题型正确率（已练过的）' }));
      if (!genRows.length) { el.appendChild(h('p', { class: 'muted', text: '还没有练习记录。可以从“综合练习”开始，或进入各模块的“自主练习”。' })); return; }
      genRows.sort((a, b) => (a.s.correct / a.s.attempts) - (b.s.correct / b.s.attempts) || b.s.attempts - a.s.attempts);
      let g = '<table class="tbl train-tbl"><thead><tr><th>模块</th><th>题型</th><th class="c">已练</th><th class="c">全对</th><th>正确率</th></tr></thead><tbody>';
      genRows.forEach(({ d, g: gg, s }, i) => {
        g += '<tr' + (i < 3 && s.correct < s.attempts ? ' class="weak"' : '') + '><td>' + UI.esc(d.title) + '</td><td>' + UI.esc(gg.title) + '</td><td class="c">' + s.attempts + '</td><td class="c">' + s.correct + '</td><td><div class="bar"><div class="bar-fill" style="width:' + (100 * s.correct / s.attempts).toFixed(0) + '%"></div><span>' + pct(s.correct, s.attempts) + '</span></div></td></tr>';
      });
      el.appendChild(h('div', { html: g + '</tbody></table>' }));
      el.appendChild(h('p', { class: 'muted', text: '按正确率从低到高排列，前三个未全对的题型标为薄弱项；“综合练习”勾选“优先薄弱题型”后会更常抽到它们。' }));
    }
    const kpi = (k, v) => '<div class="kpi"><div class="kpi-v">' + v + '</div><div class="kpi-k">' + k + '</div></div>';

    // ================= 综合练习 =================
    const mixState = { inited: false };
    function initMix() {
      mixState.inited = true;
      const el = panes.mix;
      const chips = modChips();
      let weak = UI.store.get('train.weak', false);
      const weakT = w.toggle('优先薄弱题型', weak, (v) => { weak = v; UI.store.set('train.weak', v); });
      const src = h('div', { class: 'muted train-src' });
      const card = h('div');
      el.appendChild(h('div', { class: 'train-ctl' }, [h('div', { class: 'muted', text: '出题范围：' }), chips.el, h('div', { class: 'sv-row' }, [weakT.el, w.button('↻ 下一题', () => next(), { kind: 'primary' })])]));
      el.appendChild(src); el.appendChild(card);
      mixState.render = (d, g, seed) => {
        src.innerHTML = '来自：<b>' + UI.esc(d.title) + '</b> · ' + UI.esc(g.title) + '　<a class="lnk" href="#' + d.id + '">打开该模块的交互实验</a>';
        P.renderProblem(card, d, g, seed, () => { });
      };
      function next() {
        const seed = P.newSeed();
        const it = pick(DSP.exam.rng(seed), weak);
        mixState.render(it.d, it.g, seed);
      }
      next();
    }

    // ================= 限时小测 =================
    const quizState = { inited: false };
    function initQuiz() {
      quizState.inited = true;
      const el = panes.quiz;
      const setup = h('div', { class: 'train-ctl' });
      const run = h('div');
      el.appendChild(setup); el.appendChild(run);
      let count = UI.store.get('train.quizN', 8), limit = UI.store.get('train.quizT', 30);
      const chips = modChips();
      const nSeg = w.seg('题数', [5, 8, 10, 15].map(n => ({ value: n, label: n + ' 题' })), count, (v) => { count = +v; UI.store.set('train.quizN', count); });
      const tSeg = w.seg('时限', [{ value: 0, label: '不限时' }, { value: 15, label: '15 分钟' }, { value: 30, label: '30 分钟' }, { value: 45, label: '45 分钟' }], limit, (v) => { limit = +v; UI.store.set('train.quizT', limit); });
      [h('div', { class: 'muted', text: '出题范围：' }), chips.el, h('div', { class: 'row2' }, [nSeg.el, tSeg.el]),
        h('div', { class: 'sv-row' }, [w.button('开始小测', () => start(), { kind: 'primary' })]),
        h('p', { class: 'muted', text: '小测中每题点“检查全部”即提交（只记第一次）；先看“完整解析”再提交按错题计。题目会计入各模块的练习统计，做错的题自动进入错题本。' })].forEach(e => setup.appendChild(e));
      let Q = null, timer = 0;
      function start() {
        const base = P.newSeed();
        const rng = DSP.exam.rng(base);
        const items = [];
        for (let i = 0; i < count; i++) { const seed = (base + 7919 * (i + 1)) >>> 0; const it = pick(rng, false); items.push({ d: it.d, g: it.g, seed, res: null, t0: 0, dt: 0 }); }
        Q = { items, i: 0, start: Date.now(), limit: limit * 60, done: false };
        setup.style.display = 'none';
        clearInterval(timer);
        if (Q.limit) timer = setInterval(tick, 1000);
        showItem();
      }
      function tick() {
        if (!Q || Q.done) { clearInterval(timer); return; }
        const left = Q.limit - Math.floor((Date.now() - Q.start) / 1000);
        const c = run.querySelector('.quiz-clock');
        if (c) { c.textContent = '剩余 ' + Math.floor(Math.max(0, left) / 60) + ':' + String(Math.max(0, left) % 60).padStart(2, '0'); c.classList.toggle('bad', left < 60); }
        if (left <= 0) { UI.toast('时间到，自动交卷', 'warn'); finish(); }
      }
      function showItem() {
        const it = Q.items[Q.i];
        it.t0 = Date.now();
        run.innerHTML = '';
        const bar = h('div', { class: 'quiz-bar' }, [
          h('b', { text: '第 ' + (Q.i + 1) + ' / ' + Q.items.length + ' 题' }),
          h('span', { class: 'muted', html: UI.esc(it.d.title) + ' · ' + UI.esc(it.g.title) }),
          h('span', { class: 'quiz-clock' + (Q.limit ? '' : ' muted'), text: Q.limit ? '' : '不限时' }),
          w.button(Q.i < Q.items.length - 1 ? '下一题 →' : '交卷', () => { record(); if (Q.i < Q.items.length - 1) { Q.i++; showItem(); } else finish(); }, { kind: 'primary' }),
          w.button('提前交卷', () => { record(); finish(); }, { kind: 'ghost' })
        ]);
        const card = h('div');
        run.appendChild(bar); run.appendChild(card);
        P.renderProblem(card, it.d, it.g, it.seed, (info) => {
          if (it.res) return;
          if (info.revealed) it.res = 'seen';
          else if (info.checked) it.res = info.ok ? 'ok' : 'bad';
        });
        if (Q.limit) tick();
      }
      function record() { const it = Q.items[Q.i]; it.dt += Date.now() - it.t0; }
      function finish() {
        if (!Q || Q.done) return;
        Q.done = true; clearInterval(timer);
        const ok = Q.items.filter(x => x.res === 'ok').length;
        const total = Math.round((Date.now() - Q.start) / 1000);
        run.innerHTML = '';
        run.appendChild(h('div', { class: 'train-kpis', html: kpi('得分', ok + ' / ' + Q.items.length) + kpi('正确率', pct(ok, Q.items.length)) + kpi('用时', Math.floor(total / 60) + '分' + (total % 60) + '秒') }));
        const lab2 = { ok: '<span class="ok">✓ 全对</span>', bad: '<span class="bad">✗ 有错</span>', seen: '<span class="bad">先看了解析</span>' };
        let t = '<table class="tbl train-tbl"><thead><tr><th class="c">#</th><th>模块</th><th>题型</th><th class="c">结果</th><th class="c">用时</th><th class="c">操作</th></tr></thead><tbody>';
        Q.items.forEach((it, i) => { t += '<tr><td class="c">' + (i + 1) + '</td><td>' + UI.esc(it.d.title) + '</td><td>' + UI.esc(it.g.title) + '</td><td class="c">' + (lab2[it.res] || '<span class="muted">未提交</span>') + '</td><td class="c">' + Math.round(it.dt / 1000) + ' 秒</td><td class="c"><button type="button" class="btn btn-ghost btn-sm" data-i="' + i + '">重做</button></td></tr>'; });
        run.appendChild(h('div', { html: t + '</tbody></table>' }));
        run.appendChild(h('div', { class: 'sv-row' }, [w.button('再来一套', () => { setup.style.display = ''; run.innerHTML = ''; }, { kind: 'primary' })]));
        run.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => { const it = Q.items[+b.dataset.i]; show('mix'); mixState.render(it.d, it.g, it.seed); }));
      }
      quizState.stop = () => { clearInterval(timer); };
    }

    // ================= 错题本 =================
    let wrongFilter = 'all';
    function renderWrong() {
      const el = panes.wrong;
      el.innerHTML = '';
      const all = [];
      defs().forEach(d => { const p = P.progress(d.id); p.wrong.forEach(x => { const g = d.practice.generators.find(gg => gg.id === x.gen); if (g) all.push({ d, g, x }); }); });
      const fSeg = w.seg(null, [{ value: 'all', label: '全部 ' + all.length }, { value: 'auto', label: '做错自动记录 ' + all.filter(a => a.x.auto).length }, { value: 'star', label: '手动收藏 ' + all.filter(a => !a.x.auto).length }], wrongFilter, (v) => { wrongFilter = v; renderWrong(); });
      el.appendChild(h('div', { class: 'sv-row' }, [fSeg.el]));
      const redo = h('div', { class: 'train-redo' });
      const list = all.filter(a => wrongFilter === 'all' || (wrongFilter === 'auto' ? a.x.auto : !a.x.auto)).sort((a, b) => b.x.t - a.x.t);
      if (!list.length) { el.appendChild(h('p', { class: 'muted', text: all.length ? '此分类下没有题目。' : '错题本是空的。练习中做错的题会自动记录，也可以点“☆ 收藏到错题本”。' })); return; }
      el.appendChild(redo);
      let t = '<table class="tbl train-tbl"><thead><tr><th>模块</th><th>题型 / 题号</th><th class="c">来源</th><th class="c">时间</th><th class="c">操作</th></tr></thead><tbody>';
      list.forEach((a, i) => { t += '<tr><td>' + UI.esc(a.d.title) + '</td><td>' + UI.esc(a.x.title || a.g.title) + ' <span class="muted">#' + (a.x.seed % 100000) + '</span></td><td class="c">' + (a.x.auto ? '✗ 做错' : '★ 收藏') + '</td><td class="c muted">' + day(a.x.t) + '</td><td class="c"><button type="button" class="btn btn-ghost btn-sm" data-redo="' + i + '">重做</button> <button type="button" class="btn btn-ghost btn-sm" data-del="' + i + '">移出</button></td></tr>'; });
      el.appendChild(h('div', { html: t + '</tbody></table>' }));
      el.querySelectorAll('button[data-redo]').forEach(b => b.addEventListener('click', () => {
        const a = list[+b.dataset.redo];
        redo.innerHTML = '';
        const head = h('div', { class: 'sv-row' }, [h('b', { text: '重做：' + a.d.title + ' · ' + a.g.title }), w.button('收起', () => { redo.innerHTML = ''; }, { kind: 'ghost', cls: 'btn-sm' })]);
        const card = h('div');
        redo.appendChild(head); redo.appendChild(card);
        P.renderProblem(card, a.d, a.g, a.x.seed, (info) => {
          if (info.checked && info.ok) head.appendChild(w.button('已掌握，移出错题本', () => { remove(a); renderWrong(); }, { kind: 'primary', cls: 'btn-sm' }));
        });
        redo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
      el.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', () => { remove(list[+b.dataset.del]); renderWrong(); }));
    }
    function remove(a) {
      const p = P.progress(a.d.id);
      const i = p.wrong.findIndex(x => x.gen === a.x.gen && x.seed === a.x.seed);
      if (i >= 0) { p.wrong.splice(i, 1); P.saveProgress(a.d.id, p); UI.toast('已移出错题本'); }
    }

    // ================= 进度管理 =================
    function renderData() {
      const el = panes.data;
      el.innerHTML = '';
      const keys = UI.store.keys().filter(k => k.indexOf('practice.') === 0);
      el.appendChild(h('div', { class: 'doc', style: { maxWidth: 'none', padding: '0' }, html: UI.doc.render(
        '练习记录保存在本机浏览器的本地存储中（' + keys.length + ' 个模块有记录）。换电脑或换浏览器时可以先**导出**为 JSON 文件，再在新环境**导入**。\n\n' +
        '> [!warn] 注意\n> 清除浏览器数据会同时清除这些记录；直接双击打开的离线版与解压到其他目录的副本，浏览器可能视为不同来源，记录不共享。') }));
      const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
      file.addEventListener('change', () => {
        const f = file.files && file.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          try {
            const obj = JSON.parse(rd.result);
            // v1.0.1（S11）：先整包校验，任何一个模块不合格就整包拒绝、不写入；写入后逐个回读核对，按实际成功数提示
            const genIds = {};
            defs().forEach(d => { genIds[d.id] = d.practice.generators.map(g => g.id); });
            const v = DSP.exam.validateProgressFile(obj, genIds);
            if (!v.ok) throw new Error(v.errors.join('；') + '。本机记录未做任何改动');
            const ids = Object.keys(v.records);
            if (!window.confirm('导入将覆盖以下模块的本机记录：' + ids.join('、') + '。' + (v.ignored.length ? '文件中另有本软件不认识的模块 ' + v.ignored.join('、') + '，将被忽略。' : '') + '继续？')) return;
            const backup = {};
            ids.forEach(id => { backup[id] = P.progress(id); });
            const failed = [];
            ids.forEach(id => {
              P.saveProgress(id, JSON.parse(JSON.stringify(v.records[id])));
              const back = P.progress(id);
              if (JSON.stringify(back.wrong) !== JSON.stringify(v.records[id].wrong) || back.attempts !== v.records[id].attempts) failed.push(id);
            });
            if (failed.length) {
              // 回读不一致（例如本地存储已满）：恢复全部模块的原记录，避免部分覆盖
              ids.forEach(id => P.saveProgress(id, backup[id]));
              throw new Error('写入后回读不一致（' + failed.join('、') + '，可能是浏览器存储空间不足），已恢复原记录');
            }
            const nWrong = ids.reduce((a, id) => a + v.records[id].wrong.length, 0), nHist = ids.reduce((a, id) => a + v.records[id].history.length, 0);
            UI.toast('已导入 ' + ids.length + ' 个模块：' + nHist + ' 条练习记录、' + nWrong + ' 道错题' + (v.ignored.length ? '（忽略 ' + v.ignored.length + ' 个未知模块）' : ''), 'ok'); renderData();
          } catch (e) { UI.toast('导入失败：' + e.message, 'warn'); }
          file.value = '';
        };
        rd.readAsText(f);
      });
      el.appendChild(file);
      el.appendChild(h('div', { class: 'sv-row' }, [
        w.button('导出进度（JSON）', () => {
          const practice = {};
          defs().forEach(d => { practice[d.id] = P.progress(d.id); });
          UI.download('DSP-Studio-练习进度-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ software: 'DSP Studio', version: UI.VERSION, exportedAt: new Date().toString(), practice }, null, 2), 'application/json');
        }, { kind: 'primary' }),
        w.button('导入进度…', () => file.click(), { kind: 'ghost' }),
        w.button('清空全部练习记录', () => {
          if (!window.confirm('确定清空全部模块的练习记录与错题本？此操作不能撤销（建议先导出）。')) return;
          UI.store.keys().filter(k => k.indexOf('practice.') === 0).forEach(k => UI.store.remove(k));
          UI.toast('已清空'); renderData();
        }, { kind: 'ghost' })
      ]));
    }

    show('over');
    return {
      onShow() { if (curSec === 'over') renderOverview(); if (curSec === 'wrong') renderWrong(); },
      onHide() { },
      reset() { show('over'); }
    };
  }

  UI.registerModule({ id: 'train', title: '考试训练中心', nav: '考试训练中心', icon: 'train', group: '第三阶段 · 考前训练', noBottom: true, noSide: true,
    desc: '综合练习 · 限时小测 · 错题本 · 本机进度', mount });
})();
