/**
 * DSP Studio · 核心算法库 · 考试训练判分
 * ------------------------------------------------------------
 * 判分原则（v1.0.1 重新设计，对应独立验收 S08、S09）：
 *   · 等价复数表达式都算对：-2+2j、2j-2、2√2∠135°、2.828e^(j3π/4) 视为同一个数；
 *   · 整数型答案（阶数、长度、点数、下标）用 integer:true 精确判分，不放宽；
 *   · 近似型答案的容限 tol 由三部分组成，并随期望值的大小变化：
 *       tol = max( rtol·|e| ,  min(atol, frac·|e|) ) + 机器精度保护
 *     - rtol = 0.5%：任何量级都允许 0.5% 的相对误差（约 3 位有效数字的舍入）；
 *     - atol = 0.011：允许“保留 2 位小数”的舍入（复数实部、虚部各差 0.005 时模长差约 0.0071）；
 *     - frac = 3%：但这条“2 位小数”的绝对容限**不得超过期望值本身的 3%**。
 *       否则当 |e| 很小时（例如冲激响应不变法的 b₁=0.00705），答 0 也会落在 0.011 之内，
 *       把整个系统判成零系统仍算对（S08）。加了这条上限后，小数值改按有效数字判分。
 *     - 期望值本身为 0（|e| ≤ 1e-9，例如“该点的值为 0”）时，按“保留 2 位小数”判：tol = atol。
 *     - 机器精度保护：tol 再加 16·ε·max(1,|e|,|v|)（ε 为双精度机器精度，约 2.2e-16），
 *       只用来消除 0.989 与 1.011 这类“十进制下恰好在边界上”的浮点差异（S09），
 *       量级约 1e-15，远小于任何一道题的有效精度，越界 1e-6 的答案照样判错。
 *   · 调用方可以逐题覆盖 atol、rtol、frac（例如频率类答案用 rtol=1e-3）。
 *   · 无法解析、NaN、Infinity、空白一律判错并给出原因（解析器 cexpr 负责拒绝）。
 */
(function (global) {
  'use strict';
  const DSP = global.DSP || (global.DSP = {});
  const C = DSP.C;

  const DEFAULTS = { atol: 0.011, rtol: 0.005, frac: 0.03 };
  /** 期望值绝对值不超过它就视为“期望值为 0” */
  const ZERO_EXPECT = 1e-9;
  /** 机器精度保护的倍数 */
  const EPS_GUARD = 16 * Number.EPSILON;

  /**
   * 计算某个期望值下的判分容限（不含机器精度保护）。
   * 单独导出，供界面说明“本题按多大误差判分”、供测试核对判分规则。
   * @param {{re,im}|number} expected 期望值
   * @param {{atol?, rtol?, frac?}} opts
   * @returns {{tol:number, mode:'zero'|'decimal'|'relative'}} mode 说明哪一条规则起作用
   */
  function toleranceFor(expected, opts) {
    const o = mergeOpts(opts);
    const mag = C.abs(C.from(expected));
    if (!(mag > ZERO_EXPECT)) return { tol: o.atol, mode: 'zero' };
    const rel = o.rtol * mag;
    const dec = Math.min(o.atol, o.frac * mag);
    return rel >= dec ? { tol: rel, mode: 'relative' } : { tol: dec, mode: 'decimal' };
  }

  /** 只用调用方真正给出的选项覆盖默认值：{atol: undefined} 不能把默认容限冲掉（否则 tol=NaN，任何答案都判错） */
  function mergeOpts(opts) {
    const o = Object.assign({}, DEFAULTS);
    if (opts) Object.keys(opts).forEach(k => { if (opts[k] != null) o[k] = opts[k]; });
    return o;
  }

  /**
   * @param {string} input 用户输入
   * @param {{re,im}|number} expected 期望值
   * @param {{atol?, rtol?, frac?, integer?}} opts
   * @returns {{ok:boolean, value?, err?, tol?, error?, shown?, mode?}}
   */
  function checkAnswer(input, expected, opts) {
    const o = mergeOpts(opts);
    const exp = C.from(expected);
    const s = String(input == null ? '' : input).trim();
    if (!s) return { ok: false, error: '未填写' };
    let v;
    try { v = DSP.cexpr.evaluate(s); } catch (e) { return { ok: false, error: '无法解析：' + e.message }; }
    if (!Number.isFinite(v.re) || !Number.isFinite(v.im)) return { ok: false, error: '无法解析：结果不是有限数' };
    const err = C.abs(C.sub(v, exp));
    if (o.integer) {
      const ok = Math.abs(v.im) < 1e-9 && Math.abs(v.re - Math.round(v.re)) < 1e-9 && Math.round(v.re) === Math.round(exp.re);
      return { ok, value: [v.re, v.im], err, tol: 0, shown: C.fmt(v, 6), mode: 'integer' };
    }
    const t = toleranceFor(exp, o);
    const guard = EPS_GUARD * Math.max(1, C.abs(exp), C.abs(v));
    return { ok: err <= t.tol + guard, value: [v.re, v.im], err, tol: t.tol, shown: C.fmt(v, 6), mode: t.mode };
  }

  /** 逐项判分一个序列答案，返回每项结果与总评 */
  function checkSequence(input, expectedArr, opts) {
    let parsed;
    try { parsed = DSP.cexpr.parseSequence(input).values; } catch (e) { return { ok: false, error: e.message, items: [] }; }
    const items = expectedArr.map((e, i) => (i < parsed.length
      ? checkAnswer(C.fmt(parsed[i], 12), e, opts)
      : { ok: false, error: '缺少第 ' + (i + 1) + ' 项' }));
    const extra = parsed.length > expectedArr.length;
    return { ok: !extra && items.every(r => r.ok), items, extra };
  }

  /**
   * 校验“导出的练习进度”文件（v1.0.1，对应独立验收 S11）。先整包校验、全部合格才允许写入：
   *   · 顶层必须是 {software:'DSP Studio', practice:{模块id: 记录}}；
   *   · 每个可识别模块的记录必须完整：wrong、history 为数组；attempts、correct 为非负整数且 correct ≤ attempts；
   *     perGen（可省略）每项的 attempts/correct 同样合法；wrong/history 的每一项要有 gen（本模块存在的题型）与整数 seed，
   *     history 的 ok 为布尔值；
   *   · 文件中不认识的模块单独列出（会被忽略，不算错误）。
   * 只要有一个可识别模块不合格，就整包拒绝，不写入任何记录（避免“提示已导入、实际只恢复一部分”）。
   * @param {any} obj JSON.parse 的结果
   * @param {Object<string,string[]>} genIds 每个模块的题型 id 列表
   * @returns {{ok:boolean, records:Object, ignored:string[], errors:string[]}}
   */
  function validateProgressFile(obj, genIds) {
    const errors = [], records = {}, ignored = [];
    if (!obj || typeof obj !== 'object' || obj.software !== 'DSP Studio') return { ok: false, records, ignored, errors: ['不是 DSP Studio 导出的进度文件'] };
    if (!obj.practice || typeof obj.practice !== 'object' || Array.isArray(obj.practice)) return { ok: false, records, ignored, errors: ['文件中缺少 practice 记录'] };
    const isNat = (v) => Number.isInteger(v) && v >= 0;
    Object.keys(obj.practice).forEach(id => {
      if (!genIds[id]) { ignored.push(id); return; }
      const p = obj.practice[id], gens = genIds[id], bad = [];
      if (!p || typeof p !== 'object') { errors.push(id + '：记录不是对象'); return; }
      if (!Array.isArray(p.wrong)) bad.push('wrong 不是数组');
      if (!Array.isArray(p.history)) bad.push('history 不是数组');
      const attempts = p.attempts == null ? 0 : p.attempts, correct = p.correct == null ? 0 : p.correct;
      if (!isNat(attempts) || !isNat(correct) || correct > attempts) bad.push('attempts/correct 不是合法的计数');
      if (p.perGen != null) {
        if (typeof p.perGen !== 'object' || Array.isArray(p.perGen)) bad.push('perGen 不是对象');
        else Object.keys(p.perGen).forEach(g => { const q = p.perGen[g]; if (!q || !isNat(q.attempts) || !isNat(q.correct) || q.correct > q.attempts) bad.push('perGen.' + g + ' 计数不合法'); });
      }
      const itemOk = (it, needOk) => it && typeof it === 'object' && gens.indexOf(it.gen) >= 0 && Number.isInteger(it.seed) && (!needOk || typeof it.ok === 'boolean');
      if (Array.isArray(p.wrong) && !p.wrong.every(it => itemOk(it, false))) bad.push('wrong 中有题型或题号不合法的项');
      if (Array.isArray(p.history) && !p.history.every(it => itemOk(it, true))) bad.push('history 中有不合法的项');
      if (bad.length) errors.push(id + '：' + bad.join('，'));
      else records[id] = { attempts, correct, perGen: p.perGen || {}, wrong: p.wrong, history: p.history };
    });
    if (!errors.length && !Object.keys(records).length) errors.push('文件中没有可识别的模块记录');
    return { ok: errors.length === 0, records, ignored, errors };
  }

  /** 可复现的伪随机数（mulberry32），用于“重新生成参数” */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randInt(r, lo, hi) { return lo + Math.floor(r() * (hi - lo + 1)); }

  DSP.exam = { checkAnswer, checkSequence, toleranceFor, validateProgressFile, rng, randInt, DEFAULTS, ZERO_EXPECT };
  if (typeof module !== 'undefined' && module.exports) module.exports = DSP;
})(typeof globalThis !== 'undefined' ? globalThis : this);
