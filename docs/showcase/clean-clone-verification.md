# S4J 2.1.0 干净克隆终验报告

> 终验日期：2027-01-02　|　任务包 6（只验证与写文档，不改功能）
>
> 验证对象：本地集成分支 `integration/showcase` 的 commit `67161d3`（按顺序合并任务包 1–5 对应分支，并合入待审批的 `feat/p2-followup`）。合并到 `main` 后最终提交应包含同一批内容。
>
> 环境：Windows 11、Node.js v24.22.1、npm 11.19.1、uv（Python 3.12.13，由 `uv sync --locked` 创建 `.venv`）、Chrome headless（Playwright 驱动系统 Chrome 仅用于走查）。临时克隆目录：`tmp/clean-clone-verify`（验证后清理，不入库）。

## 1. 干净克隆与 README 步骤实测

```text
git clone --branch integration/showcase --single-branch <workspace> tmp/clean-clone-verify
```

克隆后仓库内**没有**真实事故快照、SQLite、标注草稿、`node_modules`、`.venv`、`dist` 或 `release/`；`git status` 干净。

| 步骤 | 命令 | 实际耗时 | 结果 / 卡点 |
| --- | --- | --- | --- |
| 1. 克隆 | `git clone ...` | 构建耗时 < 1 分钟 | 778 个跟踪文件，工作区干净 |
| 2. Node 依赖 | `npm ci --no-audit --no-fund` | **29 s** | exit 0，199 个包；npm 11 提示 3 个包有未审批 install scripts（`@parcel/watcher`、`esbuild`、`vue-demi`），未阻塞构建与测试。为遵守本机磁盘写入边界，本次使用临时 npm cache 并经本机代理访问 `registry.npmjs.org`（package-lock 的 resolved 地址） |
| 3. Python 依赖 | `uv sync --locked` | **57 s** | exit 0，安装 91+ 包，创建 `.venv`（Python 3.12.13）；为遵守磁盘边界使用临时 `UV_CACHE_DIR` |
| 4. 演示数据 | `npm run demo:seed` | **1 s** | 写入独立演示库 `server/data/demo.sqlite`：事故 16、措施 32、会话 5、5-Why 6；状态分布：待办 18 / 整改中 6 / 已验证 4 / 已闭环 4 |
| 5. 启动 | `npm run demo:start` | 数秒内就绪（Vite ready 384 ms；base warm-up 485 ms） | 后端 `/api/health` 200（`databaseConfigured:true`），前端 `http://127.0.0.1:5173` 200；演示模式使用独立演示库与演示数据目录 |
| 6. 3 分钟演示脚本走查 | Chrome 实际操作 + 下载校验 | **14 s**（纯走查，不含讲解） | 全部步骤通过，见下表 |
| 7. 构建 | `npm run build` | **8 s**（Vite 5.80 s） | exit 0 |
| 8. JS/Vue 测试 | `npm test` | **41 s** | **232 测试文件 / 1202 测试全部通过**（空载重跑） |
| 9. 审计脚本 | 见 §2 | 各步骤均在数秒内 | 7 个脚本全部 exit 0 |
| 10. Python 单测 | `.venv/Scripts/python.exe -m unittest discover ...` | 15.5 s / 3.0 s | `server/python/tests` **12/12 OK**；`server/python/special_gas/tests` **37/37 OK** |

### 3 分钟脚本走查结果（干净克隆实例）

| 脚本步骤 | 实测结果 |
| --- | --- |
| 默认打开特气诊断页 | `#special-gas-title` = 「半导体特气安全工作台」，预设按钮 `SiH4 微漏` 可见 |
| 历史事故证据库总览 | 显示 16 条样本、62.5% 合成演示覆盖率、`【合成演示】` 事故名称 |
| 事故检索列表 | 16 行；点击「甲醇储罐区输送泵泄漏火灾」打开事故 9001 结果抽屉 |
| 事故溯源 / AcciMap | 全屏展示 6 个层级元素（`[data-accimap-layer]` = 6），第 6 层显示「证据不足」 |
| 相似案例检索 | 「排序分不是发生概率，也不是已部署的 GNN 推理」提示存在；显示案例 9002、9003 |
| 档案闭环 | 标题「事故 9001 补全与整改」；5-Why、已闭环/整改中措施、AcciMap 分析会话均存在 |
| 报告导出 | 下载 `S4J_事故调查分析报告_9001.docx`（**10,530 字节**）与 `.pdf`（**111,447 字节**）；无页面错误 |
| 控制台错误 | `pageErrors: []` |

> 说明：走查用浏览器由主工作区已安装的 Playwright 驱动系统 Chrome 完成，不属于干净克隆的 npm 依赖；干净克隆自身只使用 `package.json`/`package-lock.json` 中的依赖。

## 2. 全量验收结果（干净克隆，先 build 后 test）

| 命令 | 结果 |
| --- | --- |
| `npm run build` | ✅ exit 0，built in 5.80s |
| `npm test` | ✅ **232 files / 1202 tests passed**（41s，稳定重跑） |
| `npm run audit:architecture` | ✅ `ok: true`，`unresolvedLocalImports: []`，`entryViolations: []` |
| `npm run audit:active-imports` | ✅ `ok: true`，`unresolvedLocalImports: []` |
| `npm run audit:workbench-build` | ✅ `ok: true`，`violations: []` |
| `npm run audit:special-gas-build` | ✅ `ok: true`，`staticViolations: []` |
| `npm run audit:special-gas-ui` | ✅ `ok: true` |
| `npm run audit:special-gas-sources` | ✅ `ok: true`，`danglingReferences: []`，`candidateCount: 20` |
| `npm run check:utf8` | ✅ `ok: true`，`invalid: []`，`bom: []` |
| `.venv/Scripts/python.exe -B -m unittest discover -s server/python/tests -t server/python -p "test_*.py"` | ✅ Ran 12 tests, OK |
| `.venv/Scripts/python.exe -B -m unittest discover -s server/python/special_gas/tests -t server/python -p "test_*.py"` | ✅ Ran 37 tests, OK |
| `uv lock --check` | ✅ Resolved 118 packages |
| `uv pip check` | ✅ Checked 91 packages, All installed packages are compatible |

### 失败项与定性

1. **首次 `npm test`（build 之前）3 个失败 —— 已定性并处理**
   - `serverArchitectureBoundary.test.js`、`specialGasDeliveryBoundary.test.js` 失败：两份边界测试读取 `dist/.vite/manifest.json`，而干净克隆在 `npm run build` 之前没有 `dist`。CI 流程本来就是先 build 再 test；README 原验收顺序把 `npm test` 写在 `npm run build` 之前。**定性：文档构建顺序问题，不是产品代码失败。** 已在任务包 2 的 README 中把 `npm run build` 移到 `npm test` 之前并加说明（commit `e5081f6`）。
   - `src/components/__tests__/releaseCopy.test.js` 失败：该测试要求发布文案 README 不含「比赛/竞赛/参赛/答辩/…」；新 README 诚实边界写有「竞赛展示工具」。**定性：文档措辞与既有发布文案契约冲突（真缺陷）。** 已改为「个人研究 / 教学 / 展示工具」（commit `e5081f6`）。
2. **更新分支并 build 后首次全量 `npm test`：1 个超时**
   - `server/__tests__/p0BackendHardening.test.js` 的「fixes the broken traceProjection.js dynamic import…」用例在并行负载下超过 5000 ms 超时；**单文件重跑 6/6 通过（860 ms）**，随后空载全量重跑 **232/1202 全通过**。同类现象在本地全量测试中也偶发过（`pythonSidecarRuntime` 在并行审查负载下超时、单跑通过）。**定性：既有测试超时阈值偏紧的稳定性问题，不是产物功能回归。** 已列为 future work（建议给该用例增加显式 timeout 或降低并行负载），本轮不改功能/测试逻辑。
3. **环境性说明（非失败）**：为遵守本机仅核心工作区可写的约束，`npm ci` 与 `uv sync` 分别使用了工作区内临时 cache；`npm ci` 访问官方 registry（经本机代理）。在可正常访问 npm/PyPI 或已配置镜像的普通环境中，直接执行 README 命令即可。npm 11 的 `install scripts not yet approved` 提示不影响构建与测试。

## 3. 仓库卫生检查

| 检查项 | 结果 |
| --- | --- |
| 真实事故数据/标注/密码/密钥是否入库 | ✅ 无：`git ls-files` 中无 `accidents.json`、`*.sqlite*`、`gold-case-queue.json`、`gold-case-labels.json`、`source-backed-drafts.json`、`reference_cases.json`、`auth.json`、`settings.json`、`*.pem`、`*.key`（仅保留 `.env.example` 模板） |
| 本机路径扫描 | ✅ 无：`git grep -I -E "E:\\Code|C:\\Users|D:\\Codex|/c/Users/|/e/Code/"`（排除二进制）无命中 |
| 密钥特征扫描 | ✅ 无：私钥头、`sk-…`、`ghp_…`、`AKIA…` 模式无命中 |
| `.gitignore` 覆盖 | ✅ 实测 `git check-ignore`：`server/data/demo.sqlite`、`-wal`、`demo-runtime/`、`server/data/s4j.sqlite`、`server/workspace/accidents.json`、`public/data/accidents.json`、`logs/app.log`、`.env`、`dist/`、`release/`、`tmp/` 均被忽略 |
| 大文件检查 | ⚠️ **存在既有大文件（非本轮新增）**：`server/models/bge-small-zh-v1.5-onnx/model_fp32.onnx` 94.8 MB、`model_fp16.onnx` 47.5 MB、`model_int8.onnx` 23.9 MB、`NotoSansSC-Regular.otf` 8.3 MB。它们是离线语义检索与中文 PDF 导出运行所需资产，本轮未删除；其余最大文件为 `uv.lock` 377 KB、`tokenizer.json` 439 KB，本轮新增截图最大 246 KB。建议后续用 Git LFS 或发布时按精度裁剪，不阻塞本次冻结 |
| 本轮新增二进制 | 仅 `docs/showcase/screenshots/*.png` 3 张（130,964 / 148,065 / 246,490 字节），已通过 `.gitignore` 例外精确放行，不含真实数据/路径/密钥 |
| 克隆体量 | 778 个跟踪文件，`.git` 约 129 MB（主要为既有 ONNX 模型对象） |

## 4. 冻结清单（对照收尾清单）

- [x] clone 后 3 分钟可演示（合成数据，标注清楚）：`npm ci` → `demo:seed`（1s）→ `demo:start`（秒级）→ 3 分钟脚本走查通过；首次环境安装约 1.5 分钟（29s + 57s），之后冷启动演示 < 1 分钟。
- [x] README 首屏 30 秒看懂，含截图和英文摘要：首屏结构为定位/英文摘要/能力/三张截图/3 分钟步骤/诚实边界。
- [x] 验证与边界页上线，数字口径带分母：`docs/validation-and-limitations.md`，含 516/7/1.4%、89.1%（460/516）口径与 8 条文档差异记录。
- [x] 关键路径 E2E 走通，安全缺陷分级清零或明示：`docs/audits/2027-01-02-e2e-security-audit.md`，5 个真实缺陷已修并有回归测试，依赖高危项明示未修与缓解。
- [x] 3 分钟脚本 + 20 题拷问包就绪：`docs/showcase/demo-script.md`、`docs/showcase/interview-qa.md`。
- [x] 干净克隆终验通过，release notes 定稿：本报告 + `docs/showcase/release-notes-2.1.0-draft.md`。

## 5. 冻结建议与遗留事项

### 建议版本号与发布

- **版本号保持 `2.1.0`**：本轮是收尾打磨（演示数据、文档、边界说明、5 个缺陷修复），没有新增运行时功能或算法，不需要升 2.2.0；后续 bugfix 走 `2.1.1`，新增算法/部署形态再升 `2.2.0`。
- 建议合并顺序：PR #2（`feat/p2-followup`）→ PR #3（任务包 1）→ PR #4（任务包 2，必要时把 base 改回 `main`）→ PR #5（任务包 3）→ PR #6（任务包 4）→ PR #7（任务包 5）→ PR #8（任务包 6）。多个 PR 是堆叠关系，合并后需把后续 PR 的 base 调整为 `main` 再合并；本地已预演顺序合并，无冲突。
- 全部合并后从根目录执行 `npm run release:build && npm run release:verify` 生成归档交付包（`release/` 不入库）。
- 可打标签 `v2.1.0-showcase`（或按仓库既有 tag 习惯），冻结后只修 bug。

### 建议关闭 / 转入 future work

- **随本次合并关闭**：收尾清单六项任务（PR #2–#8 合并后）；已修复缺陷 D1–D5 对应条目。
- **保持开启为 future work**：
  1. 依赖安全升级专项：`adm-zip`（0.5 → 0.7.x major）、`fast-uri`、`nanoid`、`ajv`、`xlsx` 替代方案；联网环境运行 `pip-audit`；
  2. 人工核验并补录特气 Probit 系数、AEGL 缺失时长与 20 条来源原件签字（`docs/validation/source-signoff-ledger.md`，代理不得代签）；
  3. 六模块冻结验证报告（BN 校准/Brier、检索 Recall@K/MRR、分类与评分外部效度、趋势回测、特气 24 例盲标运行）；
  4. 统一修订验证页 §4 列出的过时文档口径（相似模型、软件说明书 API 581/BN-GNN 融合、特气后果文档等）；
  5. 测试稳定性：给 `p0BackendHardening`、`pythonSidecarRuntime` 等重负载用例增加显式 timeout；
  6. 大文件治理：ONNX 模型与字体改 Git LFS 或按需分发；
  7. 企业化方向：真实传感器适配器解冻与现场接入、多租户/服务端数据库、备份监控；GNN 研究插件若继续推进需冻结验证后再谈部署。

### 已知边界（冻结后仍适用）

- 仅在合成演示数据上完成端到端演示；真实事故快照不入库、不可在 clone 内复算 516/7 等数字。
- 未在企业部署；GNN 未部署；无冻结准确率/召回率/预测误差指标；特气来源均为 `candidate`；不替代专业安全评价、法定事故调查或现场控制指令。
