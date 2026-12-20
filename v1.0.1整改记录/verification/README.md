# v1.0.1 整改验证程序与测试记录

开发者自测程序，供 Codex 复现或改写。所有“通过”均待独立复验。

## 程序

| 文件 | 说明 |
| --- | --- |
| `make_cases.py` | 生成反向回归测试用例 `cases.json`（只含输入，随机种子 20261218） |
| `collect.js` | 打开页面（断网）采集显示内容：写参数、重新加载、读侧栏与图中文字、题卡判分、导入导出、910×512 布局、FFT 逐级数据。不做判定 |
| `judge.py` | NumPy 独立计算参考值并判定，输出前后对照。不需要 SciPy |
| `audit_recheck.js` | 数学与动态解释一致性复核（Node，无浏览器），参数为任一版本的 `src/` 目录 |
| `ui_consistency.json` | 一致性复核的界面部分，用 `tests/browser/steps.js` 运行（`DSP_BASE` 指定被测 index.html） |
| `release_check.py` | 发行版一致性检查：SHA256SUMS、解压逐字节比对、从源码重建比对、修复标记 |

依赖：Node（playwright-core 通过 NODE_PATH 提供，浏览器由 CHROME_PATH 指定）、Python 3 + NumPy。不联网、不安装任何软件。

## 结果（`results/`）

| 文件 | 内容 |
| --- | --- |
| `obs_v1.0.0.json`、`obs_v1.0.1.json`、`obs_v1.0.1_解压版.json` | 三个被测对象的原始观测 |
| `judge_results.csv` / `.json` | v1.0.0 与 v1.0.1 逐项对照（85 项：v1.0.0 通过 34，v1.0.1 通过 85） |
| `judge_v1.0.0_vs_v1.0.1.txt`、`judge_v1.0.1_解压版.txt` | 判定程序的完整输出（解压版 85/85） |
| `audit_recheck_v1.0.0.txt`、`audit_recheck_v1.0.1.txt` | 一致性复核（1/9 → 9/9） |
| `ui_consistency_v1.0.0.txt`、`ui_consistency_v1.0.1.txt` | 界面一致性（0/8 → 8/8） |
| `release_check.json` | 发行版一致性检查（整理后 5/5） |

## 复现

在本目录下执行：

```bash
python3 -I make_cases.py
```
```bash
NODE_PATH=<node_modules> CHROME_PATH=<浏览器> node collect.js <被测 index.html> cases.json obs.json
```
```bash
python3 -I judge.py cases.json 旧=obs_old.json 新=obs_new.json --out 输出目录
```
```bash
node audit_recheck.js <被测版本的 src 目录>
```

在工程根目录下执行：

```bash
DSP_BASE=<被测 index.html 的 file:// 地址> NODE_PATH=<node_modules> node tests/browser/steps.js v1.0.1整改记录/verification/ui_consistency.json <截图目录>
```
```bash
python3 -I v1.0.1整改记录/verification/release_check.py <解压目标目录>
```

v1.0.0 的被测对象当时取自独立验收目录的 `原始快照.zip`（解压后用其中的 `release/DSP-Studio/index.html` 与 `src/`）。该快照已在 2026-12-20 整理时删除，`results/` 中保留了 v1.0.0 的原始观测，可直接重新判定；如需重新采集，需另备一份 v1.0.0。
