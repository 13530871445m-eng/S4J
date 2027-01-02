# S4J 层链化工事故系统安全分析平台

**面向化工事故复盘与半导体特气场景的安全分析工作台**：把事故档案整理成一条可复核、可离线运行的证据链——从 GB 6441-2025 事故分类、AcciMap 六层因果链、风险等级与相似案例研判，到整改闭环与 DOCX/PDF 调查报告。界面已去掉 Quasar，默认进入「特气诊断」工作台，可在「历史事故证据库」「风险台账与整改」「专家复核与验证」之间切换。

> **English summary**
> S4J is an offline-first safety analysis workbench for chemical accidents and specialty-gas scenarios. It turns incident records into GB 6441-2025 classifications, AcciMap causal chains, risk and priority rankings, similar-case retrieval, corrective-action tracking, and six-section DOCX/PDF investigation reports. Unvalidated metrics are explicitly labelled, synthetic demo data is included for a three-minute local walkthrough, and GNN remains an optional research plugin that is off by default. The real accident corpus stays on the local machine and is never committed to this repository.

## 核心能力

- **事故分类**：按 GB 6441-2025 的 27 类生产安全事故分类与 WSA 编码归类，事故等级按国务院令第 493 号死亡人数口径计算，支持分类矩阵与档案补全队列。
- **因果链构建**：基于 AcciMap 六层系统致因框架（政府政策 / 监管 / 企业管理 / 技术与运营 / 人员活动 / 设备环境），把预标注原因编码呈现为层级瀑布、因果图和证据引用；缺失层不补造证据。
- **风险判断**：CCPS 四级后果分级与 5×5 风险矩阵、六维风险评分（AHP + 熵权）、启发式与 pgmpy 两条 BN 路径（分开标注）、BM25 + 结构化 + 可选语义的相似案例检索；排序分不是事故发生概率。
- **整改闭环**：整改措施状态机「待办 → 整改中 → 已验证 → 已闭环」（闭环需填写验证方式）、5-Why 追问、分析会话留痕与全局整改看板。
- **结论可信度**：未完成冻结验证的指标一律标注「未验证」/「研究状态」，仿真遥测、合成演示数据与启发式降级路径各有独立标记；特气来源台账未人工签字前保持 `candidate`。

## 界面截图（合成演示数据）

![工作台总览：历史事故证据库](docs/showcase/screenshots/01-workbench-overview.png)

*图 1：使用合成演示数据的「历史事故证据库」态势总览（16 条虚构样本；AcciMap 覆盖率、等级分布与重点事故排行仅用于演示流程）。*

![AcciMap 六层溯源链](docs/showcase/screenshots/02-accimap-six-layer-chain.png)

*图 2：一条合成演示事故（9002，虚构）的 AcciMap 六层溯源链全屏视图，缺失层明确标注「证据不足」，节点标注研究状态。*

![相似案例检索](docs/showcase/screenshots/03-similar-case-retrieval.png)

*图 3：同一合成事故（9001，虚构）的相似案例排序与分级分量；页面明确说明排序分不是发生概率，也不是已部署的 GNN 推理。*

> 截图均取自本地合成演示数据，不含真实事故、真实单位、本机路径或密钥；演示数据说明见 [docs/demo-data.md](docs/demo-data.md)。

## 3 分钟演示步骤

环境要求：Node.js >= 22；Python 3.12（>=3.11,<3.13）为可选算法运行时，未安装依赖时系统会降级并显示提示。

```bash
npm ci              # 安装前后端 Node 依赖
npm run demo:seed   # 向独立演示库 server/data/demo.sqlite 写入 16 条合成演示事故
npm run demo:start  # 以演示库启动前后端（仅绑定 127.0.0.1）：http://127.0.0.1:5173
```

1. 浏览器打开 `http://127.0.0.1:5173`，首次进入默认是「特气诊断」，可在左侧导航切换。
2. 点击「历史事故证据库」查看总览态势、年度趋势、GB 6441-2025 × 等级矩阵和重点事故排行；切到「事故检索列表」打开任一合成演示事故。
3. 在右侧结果抽屉点「事故溯源」，查看 AcciMap 六层溯源链与相似案例排序（可点「全屏查看」放大链路）。
4. 点「档案闭环」查看/修订档案、整改措施与 5-Why，并可直接「导出 DOCX / 导出 PDF」六段式调查报告。
5. 演示完成后在终端按 `Ctrl+C` 停止；清除演示库执行 `npm run demo:clear`。演示库与正式运行库 `server/data/s4j.sqlite`、正式事故快照完全隔离，详见 [docs/demo-data.md](docs/demo-data.md)。

## 诚实边界

- **个人研究 / 教学 / 展示工具**：未在企业部署，不替代专业安全评价、法定事故调查或设备控制指令。
- **演示数据为合成/虚构数据**：16 条演示事故及配套整改、5-Why、分析会话全部为虚构示例，不代表任何真实企业或真实事故，不能作为真实统计或验证指标使用；真实事故快照、标注案例、SQLite、原始表格与密钥一律不入库。
- **不宣称未验证指标**：未完成冻结验证的指标统一显示「未验证」或「研究状态」；当前 `server/data/workbenchModels.json` 中的模型记录均无冻结验证报告（`validationReportId: null`），本项目不宣称任何准确率、召回率、预测误差或校准指标。
- **GNN 默认未部署**：GNN 是默认关闭的可选研究对照插件（仅在 `S4J_ENABLE_GNN_RESEARCH=1` 且本机有已训练模型与白名单源码目录时才可研究推理）；无本地模型时相似检索为 AcciMap 原因重叠 / BM25 等检索口径。
- **BN 两条路径分开**：`/api/bn/infer` 是启发式路径，`/api/bn/inference` 才走 pgmpy；结果均需专业人员复核，不能解释为设备事故发生概率。
- **特气结论为研究级**：来源台账在人工对照正版原件签字前一律为 `candidate`；后果评估当前未集成物理扩散模型，仿真遥测不代表现场观测。
- 逐模块验证状态、已知局限、数据口径与文档差异见 [docs/validation-and-limitations.md](docs/validation-and-limitations.md)。

## 技术栈

S4J 2.1.0 是 Vue 3 + Vite + Pinia、自研 S4j 界面组件、Node.js 原生 HTTP + SQLite、Python 算法运行时组成的安全分析工作台。事故档案支持单条查看、修订、整改措施、5-Why、分析会话和六段式调查报告（DOCX / PDF）。未完成冻结验证的指标显示“未验证”。`/api/gnn/similar` 在本机存在已训练模型和 GNN 源码时才会走节点分数推理；否则保持 AcciMap 原因重叠检索，不宣称已部署 GNN。

根目录可生成可离线运行的 **S4J 运行工作台包**。

## 目录结构

根目录是唯一长期维护的开发源，顶层按职责划分为 6 个目录：

```text
S4J/
├── src/                # 前端源码（Vue 3 + Pinia，入口 src/App.vue → WorkbenchPage.vue，含 features/specialGas/）
├── server/             # 后端源码（Node.js 原生 HTTP + SQLite，入口 server/index.js；Python 算法与 server/python/）
├── shared/             # 前后端共享配置与领域规则（AcciMap 层级、风险评分、特气目录等）
├── scripts/            # 开发启动、数据同步、架构审计与离线发布包脚本
├── public/             # 前端静态资源（本机同步的 accidents.json 不入库）
├── docs/               # 全部文档（已统一归口）
│   ├── tutorial/       # 11 章算法小白教程（对照源码）
│   ├── manuals/        # 项目介绍、软件说明书、用户手册与方法论
│   └── research/       # 文献调研与方法论证记录
├── package.json        # Node.js 依赖与开发/验收脚本
├── pyproject.toml      # Python 算法运行时依赖声明（支持 uv 与 pip）
└── uv.lock             # 跨平台 Python 依赖锁文件
```

根目录之外的源码快照、历史提交包、发布产物均不参与启动和构建，也不进入版本库。

## 文档

| 文档 | 内容 |
|------|------|
| [算法小白教程](docs/tutorial/README.md) | 11 章，从架构到 BN、因果推断、风险评分、Bow-tie、检索、趋势预测、GNN、监测数据与 AI，逐章对照源码 |
| [项目概括总结介绍](docs/manuals/项目概括总结介绍.md) | 项目定位、功能模块与实现边界 |
| [算法方法论与文献依据](docs/manuals/算法方法论与文献依据.md) | 各算法的方法出处、适用条件与局限 |
| [项目说明书（平台版）](docs/manuals/层链化工事故系统安全分析平台_项目说明书_优化版.md) | 平台整体定位、系统设计与创新说明 |
| [早期研究方案（GNN 立项稿）](docs/manuals/项目说明书.md) | 早期研究背景与当前已部署能力边界对照 |
| [软件说明书 v2.1](docs/manuals/S4J_软件说明书_v2.1.md) | 功能规格与操作流程 |
| [用户使用手册（大众版）](docs/manuals/S4J_用户使用手册_大众版.md) | 面向非技术用户的操作指引 |
| [源码与提交包边界](docs/源码与提交包边界.md) | 版本库内容边界与发布物区分 |
| [金标案例标注流程](docs/gold-case-labeling.md) | 金标案例复核与原文补档工作流 |
| [文献与方法调研](docs/research/scm_methodology_justification.md) | SCM、GB 6441、特气与语义检索选型论证 |
| [语义检索稳定性评估](docs/research/semantic_similarity_optimization_and_normalization_stability.md) | SBERT 语义相似度性能与归一化稳定性审计 |
| [合成演示数据](docs/demo-data.md) | 16 条虚构合成演示数据、隔离演示库、一键播种与清除说明 |
| [验证与边界](docs/validation-and-limitations.md) | 各算法模块的输入、规则来源、验证程度、已知局限与数据口径 |
| [3 分钟演示脚本](docs/showcase/demo-script.md) | 基于合成演示数据的时间轴脚本、1 分钟极简版与 10 分钟深挖提纲 |
| [面试拷问包 20 题](docs/showcase/interview-qa.md) | 20 个尖锐问题参考答法与仓库证据出处 |

## 快速开始（开发与运行）
运行环境要求：**Node.js >= 22**，Python 算法运行时推荐 **Python 3.12**（`>=3.11,<3.13`）。未安装 Python 依赖时，系统仍可启动并以可见的本地降级模式运行。

### 1. 安装前端与后端（Node.js）依赖

```bash
npm ci
```

### 2. 安装 Python 算法依赖（可选，用于 BN / 因果推断 / 趋势预测 / PDF 解析）

**方式一：使用 `uv`（推荐，读取 `pyproject.toml` 与 `uv.lock` 自动创建 `.venv`）**

```bash
uv sync
# 如需启用 SBERT 语义相似检索（会额外安装 sentence-transformers 与 PyTorch）：
# uv sync --extra semantic
```

**方式二：使用原生 `pip`**

```bash
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate
pip install .
# 如需 SBERT 语义检索：pip install ".[semantic]"
```

后端会自动发现根目录下的 `.venv`（或离线包的 `.venv_runtime`），也可通过环境变量 `S4J_PYTHON_PATH` 显式指定解释器路径。

### 3. 启动与停止

```bash
npm run dev
```

浏览器访问 `http://127.0.0.1:5173`（后端 API 监听 `http://127.0.0.1:3030`）。Windows 下可将 `npm` 写作 `npm.cmd`。停止服务可执行 `Stop-S4J-Workspace.bat`，或使用 `scripts/stop-workspace.ps1`。离线一键启动使用 `Start-S4J-Workspace.bat`，会优先使用 `_runtime/node` 和 `.venv_runtime`，缺少 Python 高级依赖时保留可见的本地降级模式。

### 4. 数据库初始化与环境变量

首次启动使用新的 SQLite 文件初始化 schema。若本机存在 `server/workspace/accidents.json`，会用它给空库做种子；仓库里不包含这份事故快照。已有事故记录的运行库在重启时不会被正式快照覆盖。删除或替换 `server/data/s4j.sqlite` 后，运行库里尚未导出的档案修订会丢失，空库会重新按正式快照播种。Excel 导入按事故 ID 覆盖运行库记录。不要复制历史 `s4j.sqlite`、WAL/SHM 文件或验证缓存。管理员初始化：

```powershell
npm.cmd run auth:create-admin
```

支持的运行环境变量：`S4J_DB_PATH`、`S4J_PYTHON_PATH`、`S4J_BACKEND_PORT`、`S4J_HOST`、`S4J_LOCAL_MODE`、`S4J_WORKSPACE_SNAPSHOT_PATH`、`VITE_BACKEND_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`、`S4J_MASTER_KEY`、`S4J_TELEMETRY_TRANSPORT`、`S4J_TELEMETRY_ENDPOINT`。后端默认只绑定 `127.0.0.1`。`S4J_DB_PATH` 不能指向事故快照、`.env` 或 `public/data/`。现场遥测只有同时配置传输协议和端点后才会连接。复制 `.env.example` 后只在本机填写，不要把 `.env` 或密钥提交到仓库。写库验证请把 `S4J_DB_PATH` 指到独立测试库。

## 数据边界

事故快照、标注案例、SQLite 和原始表格只留在本机，不进入版本库。本地正式数据源仍是 `server/workspace/accidents.json`；`npm.cmd run data:sync` 会把它同步到 `public/data/accidents.json`。两份文件需要保持相同的事故 ID 和 payload。字段形状见 `server/workspace/accidents.example.json`，那是一条虚构示例。`server/data/workbenchModels.json` 和 `server/data/workbenchSources.json` 是方法与文献元数据，可以入库。

运行库中的档案修订默认只写 SQLite。工作台驾驶舱按运行库统计 AcciMap 覆盖率，正式快照数字不会因为运行库回写自动变化。要把修订保留进正式快照，需显式执行 `npm.cmd run data:export-snapshot -- --confirm EXPORT_RUNTIME_SNAPSHOT`，或在补全队列中确认回写，然后再执行 `data:sync`。`public/data` 中带 `_backfillSource: heuristic-*` 的记录是非权威启发式回填，不能合并进正式快照或运行库。金标案例队列用 `npm.cmd run data:gold-queue` 生成。待复核草稿保存在本机 `server/workspace/gold-case-labels.json`，可在高级工具“金标案例复核”中对照原文确认后回写运行库。金标队列以外、已对照官方摘要的补档草稿保存在本机 `server/workspace/source-backed-drafts.json`，可在“原文补档复核”中确认后回写运行库。标注流程见 [docs/gold-case-labeling.md](docs/gold-case-labeling.md)。

SQLite、WAL/SHM、日志、Python 模型缓存、GNN 历史和验证运行目录属于运行态，不直接合并进源码，也不进入发布包。本地 `release/` 仍可由你自己的事故快照生成，该目录同样不进入版本库。

## 统一发布

离线交付包只能从根目录生成：

```powershell
npm.cmd run release:build
npm.cmd run release:verify
```

输出位于 `release/提交包_统一版_YYYYMMDD`（`release/` 不进入版本库），其中 `01程序/项目文件` 是自动生成的不可编辑快照，`02项目介绍与材料`、`03视频与截图`、`04数据` 在本地存在历史材料时一并复制，否则生成空目录。发布校验会检查版本、数据 ID、静态数据哈希、路径卫生、SQLite/缓存排除项、启动运行时和 SHA-256 清单。

不要在发布包内直接修改“项目文件”；修改必须回到根目录并重新执行 `release:build`。

## 验收

> 请先执行 `npm run build` 再执行 `npm test`：部分构建边界测试会读取 `dist/.vite/manifest.json`（CI 同样先构建再测试）。

```bash
npm run build
npm test
npm run audit:architecture
npm run audit:active-imports
npm run audit:workbench-build
npm run audit:special-gas-build
npm run audit:special-gas-ui
npm run audit:special-gas-sources
npm run check:utf8
```

Python 单元测试（可使用 `.venv` 或 `.venv_runtime`）：

```powershell
& .\.venv_runtime\Scripts\python.exe -B -m unittest discover -s server/python/tests -t server/python -p 'test_*.py'
& .\.venv_runtime\Scripts\python.exe -B -m unittest discover -s server/python/special_gas/tests -t server/python -p 'test_*.py'
```
