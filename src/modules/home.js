/**
 * DSP Studio · 首页（模块总览与使用说明）
 */
(function () {
  'use strict';
  const h = UI.h;
  const CARDS = [
    ['seq', '离散序列与基本运算', '冲激、阶跃、指数、正余弦；平移、翻转、x(m−n) 的先后顺序；周期延拓'],
    ['conv', '线性卷积与循环卷积', '翻转—平移—相乘—求和动画；三种循环卷积互验；模 N、混叠与补零条件'],
    ['dft', 'DFT 与 IDFT', 'W_N 单位圆、相量逐项求和、DFT 矩阵、共轭对称、直流与奈奎斯特点'],
    ['leakage', '采样与频谱泄漏', 'fs、L、N、窗函数独立可调；泄漏、栅栏效应、混叠；补零 ≠ 提高分辨率'],
    ['fft', 'FFT 蝶形运算实验室', '4～32 点 DIT/DIF/IFFT 真实流图；逐蝶形执行、倒位序、旋转因子指数'],
    ['block', '重叠相加与重叠保留', '分块、补零、重叠、丢弃 M−1 点、拼接；与直接卷积逐点比较'],
    ['ztrans', 'Z 变换与系统分析', '拖动零极点；ROC 选择；因果性、稳定性；同一表达式不同 ROC 的序列'],
    ['iir', '模拟滤波器与 IIR 设计', '巴特沃思、频率变换、冲激响应不变、双线性预畸变；最终指标验证'],
    ['fir', 'FIR 滤波器与窗函数', '五种窗、四类线性相位；经验估算长度 vs 实测严格达标长度'],
    ['train', '考试训练中心', '各模块练习汇总、正确率统计、错题本（仅保存在本机）']
  ];
  function mount(lab) {
    const box = h('div', { class: 'home' });
    box.innerHTML = '<h1>DSP Studio · 数字信号处理交互式可视化学习平台</h1>' +
      '<p class="muted">把公式变成可以操作的图形，把算法拆成可以逐步执行的过程。全部计算在本机完成，离线可用，不上传任何数据。</p>';
    const grid = h('div', { class: 'home-grid' });
    CARDS.forEach(([id, t, d]) => {
      const def = UI.modules.find(m => m.id === id);
      const a = h('a', { class: 'home-card', href: '#' + id, html: UI.icon(def ? def.icon : 'dft') + '<div><b>' + t + '</b><span>' + d + '</span></div>' });
      grid.appendChild(a);
    });
    box.appendChild(grid);
    const doc = h('div', { class: 'doc', style: { maxWidth: 'none', padding: '18px 0 0' }, html: UI.doc.render(GUIDE) });
    box.appendChild(doc);
    lab.center.appendChild(box);
    return {};
  }
  const GUIDE = `
### 推荐复习路线
1. **DFT 与 IDFT** → 弄清 $W_N=e^{-j2\\pi/N}$、指数符号与 $\\frac1N$ 的位置，逐项看 $X(k)$ 怎样由相量相加得到。
2. **采样与频谱泄漏** → 依次做预设实验 A～E，重点区分“提高频谱采样密度（补零）”与“提高真实频率分辨能力（增加实际采样时长）”。
3. **FFT 蝶形运算实验室** → 用 8 点 DIT 逐个蝶形执行，对照倒位序、跨距与旋转因子指数；再与 DIF 并排比较。
4. **线性卷积与循环卷积 → 重叠相加/保留** → 先看循环卷积的折叠来源，再理解分块卷积为什么要丢弃或相加 $M-1$ 点。
5. **Z 变换 → IIR → FIR** → 最后做滤波器设计，所有设计都在整个通带、阻带上实测验证指标。

### 使用约定
- 记号与教师课件一致（经知识库笔记转引）：$W_N=e^{-j2\\pi/N}$，$X(k)=\\sum x(n)W_N^{nk}$，IDFT 系数 $\\frac1N$；FIR 的 $N$ 指**长度**，阶数为 $N-1$。
- 每个模块：**交互实验**（中间图形 / 右侧参数与结果 / 底部分步与表格）、**原理说明**、**考试例题**、**自主练习**、**常见错误**；右上角“恢复默认例题”一键回到经典例题。
- 图形：滚轮缩放、拖动平移、双击复位、悬停读数；每张图右上角可导出 SVG / PNG。按 **F** 全屏演示，**T** 切换主题，**←/→/空格** 控制分步播放。

> [!note] 关于数学正确性
> 网页的全部数学计算集中在 \`src/core\` 的纯函数里，与界面分离；另有独立的 Python/NumPy 验证程序（\`verify/\`）从定义出发重新计算并逐项比对，结果见 \`docs/\` 中的测试报告。这些都是开发者自检，**不等于独立验收**。
`;
  UI.registerModule({ id: 'home', title: '首页', nav: '首页 · 模块总览', icon: 'home', group: '', noBottom: true, noSide: true, mount });
})();
