# DSP Studio · 数字信号处理交互式可视化学习平台

面向电子信息类本科生期末复习的**离线**交互式学习网页：把公式变成可以操作的图形，把算法拆成可以逐步执行的过程，并配有考试例题、自主练习、错题本与限时小测。全部中文界面；全部计算在本机浏览器中完成，不联网、不上传、不需要安装。

- 版本：1.0.1（2026-12-18，针对 v1.0.0 独立验收 15 项问题的整改版，见 [docs/更新日志.md](docs/更新日志.md) 与 `v1.0.1整改记录/`）
- 记号与教师课件一致（经知识库笔记转引）：$W_N=e^{-j2\pi/N}$，$X(k)=\sum x(n)W_N^{nk}$，IDFT 系数 $\frac1N$；FIR 的 $N$ 为长度、阶数 $N-1$。

## 快速开始（Windows）

1. 双击 **`启动 DSP Studio.bat`**，或
2. 双击 `release\DSP-Studio\index.html`（单文件离线版，只需这一个文件），或
3. 把 `release\DSP-Studio-v1.0.1-离线版.zip` 拷到任意电脑，解压后双击其中的 `index.html` / `启动 DSP Studio.bat`。

也可以在本仓库的 Releases 页面直接下载离线压缩包（`DSP-Studio-v1.0.1-offline.zip`，与 `release/` 中的离线版是同一文件）。

推荐使用较新的 Edge / Chrome（或 Firefox），屏幕宽度 ≥ 1366 像素。详细用法见 [docs/使用指南.md](docs/使用指南.md)。

## 模块

| 阶段 | 模块 | 主要内容 |
| --- | --- | --- |
| 一 | 序列与运算 | 负起点、平移、翻转、$x(m-n)$ 两条正确路径与典型错误、周期延拓 |
| 一 | 卷积（线性 / 循环） | 翻转—平移—相乘—求和动画、竖式；循环卷积三种方法互验、混叠位置 |
| 一 | DFT 与 IDFT | 旋转因子单位圆、相量逐项求和、DFT 矩阵、共轭对称、IDFT 验证 |
| 一 | 采样与频谱泄漏 | 预设实验 A～E；补零 ≠ 提高分辨率；窗函数对比；两正弦分辨 |
| 一 | FFT 蝶形实验室 | 4～32 点 DIT/DIF/IFFT 真实流图，逐蝶形 / 整级执行，倒位序与旋转因子指数 |
| 一 | 分块卷积 | 重叠相加 / 重叠保留逐段动画，与直接卷积逐点对照 |
| 二 | Z 变换与零极点 | 拖动零极点、ROC 选择、因果稳定判断、同一表达式不同 ROC、h(n) 解析式 |
| 二 | 模拟滤波器与 IIR | 巴特沃思、频率变换、冲激响应不变 / 双线性、预畸变、逐行推导、**实测验证指标** |
| 二 | FIR 窗函数法 | 五种窗、经验初选与严格达标长度、长度扫描、四类线性相位、吉布斯现象 |
| 三 | 考试训练中心 | 总览统计、综合练习、限时小测、跨模块错题本、进度导出 / 导入 |

## 目录结构

```
DSP-Studio/
├─ 启动 DSP Studio.bat          一键启动（打开 release 中的离线版）
├─ README.md
├─ src/                          完整源码（双击 src/index.html 也能直接运行）
│  ├─ index.html
│  ├─ core/                      数学核心：纯函数，不依赖界面，可在 Node 中运行
│  │   complex cexpr sequence dft fft conv window poly zsys iir fir exam
│  ├─ ui/                        界面框架：公式渲染 tex、绘图 plot、控件 widgets、蝶形图、练习系统、主框架 app
│  ├─ modules/                   各学习模块（home seq conv dft leakage fft block ztrans iir fir train）
│  └─ styles/app.css
├─ release/
│  ├─ DSP-Studio/                离线单文件版：index.html + 启动 .bat + 使用说明 + 文档副本 + manifest.json
│  ├─ DSP-Studio-v1.0.1-离线版.zip   离线压缩包
│  └─ SHA256SUMS.txt
├─ tools/
│  ├─ build.js                   构建单文件离线版（Node 内置模块）
│  ├─ package.py                 打 zip 并核对 SHA-256（Python 标准库）
│  └─ run_cases.js               独立验证用：按用例调用核心算法
├─ verify/                       独立 Python/NumPy 数值验证（另有 SciPy、MATLAB 复核脚本）
├─ tests/
│  ├─ js/unit.js                 核心单元测试
│  ├─ browser/steps.js           浏览器交互测试执行器（playwright-core，断网）
│  ├─ browser/specs/*.json       各模块交互测试
│  ├─ browser/screens.json       多分辨率截图与布局检查
│  ├─ run_all.js                 一键回归
│  └─ out/                       回归测试报告与截图
├─ docs/                         使用指南、数学算法说明、已知问题、更新日志、建设进度、截图记录、待 Codex 独立验收清单
├─ 独立验收记录/                 Codex 对 v1.0.0 的独立验收报告（文字部分）
└─ v1.0.1整改记录/               针对 v1.0.0 独立验收的整改报告、问题矩阵、反向回归测试程序与结果
```

## 构建与测试（开发者）

需要 Node.js（实测 v24）与 Python 3 + NumPy（实测 3.13 / 2.2）；浏览器测试另需 `playwright-core` 与 Chromium/Chrome（不随本项目分发，不联网下载）。

```bash
node tools/build.js
```
```bash
python3 tools/package.py
```
```bash
node tests/js/unit.js
```
```bash
python3 -I -X utf8 verify/verify_all.py
```
```bash
NODE_PATH=<含 playwright-core 的 node_modules> CHROME_PATH=<浏览器路径> node tests/run_all.js
```

`run_all.js` 依次运行单元测试、独立验证、全部浏览器测试（源码版与离线发布版各一遍），结果写入 `tests/out/回归测试报告.md`。

## 正确性与验收说明

- 数学计算全部集中在 `src/core/`，算法与口径见 [docs/数学算法说明.md](docs/数学算法说明.md)。
- `verify/` 由另一个只读接口说明、不读实现的代理编写，用 Python/NumPy 从定义出发重新计算并逐项比对（556 个用例、2215 项检查）。
- 以上以及 `tests/` 的结果都是**开发者自测，不等于 Codex 独立验收**。待独立核对的项目见 [docs/待Codex独立验收清单.md](docs/待Codex独立验收清单.md)，已知限制见 [docs/已知问题.md](docs/已知问题.md)。

## 隐私与离线

- 不使用 CDN、外部字体、外部 AI 接口、数据库或任何上传功能；单文件版用内容安全策略禁止一切网络请求。
- 练习记录、错题本、界面设置只保存在本机浏览器的 localStorage 中，可在训练中心导出为 JSON 文件。
- 例题中来自知识库的标明出处；其余为“典型题型（软件自拟数据）”，不代表真题、考试范围或老师强调的重点。
