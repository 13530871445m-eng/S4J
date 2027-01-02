# S4J 2.1.0 Showcase Release Notes（草稿）

> 状态：**草稿**（收尾任务包 6 产出；待 PR #2–#8 合并后定稿）
> 版本：2.1.0　|　建议标签：`v2.1.0-showcase`　|　日期：2027-01-02
> 配套： [干净克隆终验报告](clean-clone-verification.md) · [3 分钟演示脚本](demo-script.md) · [面试拷问包 20 题](interview-qa.md) · [验证与边界](../validation-and-limitations.md) · [E2E 与安全审计](../audits/2027-01-02-e2e-security-audit.md) · [合成演示数据](../demo-data.md)

## 本版定位

S4J 2.1.0 是一个**个人研究 / 教学 / 展示**用的化工事故与半导体特气安全分析工作台，可离线运行。2.1.0 Showcase 收尾的目标不是扩张功能，而是把已有能力收成"陌生人 30 秒看懂、clone 后 3 分钟能演示、面试能讲清边界"的版本：

- 明确标注的合成演示数据与一键隔离播种，让干净 clone 不再是无数据的空库；
- README 首屏重写（定位、能力、截图、3 分钟入口、诚实边界、英文摘要）；
- 一页讲清各算法模块验证状态与局限的验证页；
- 针对关键路径与安全面的 E2E + 安全审计，只修真实缺陷并配回归测试；
- 3 分钟演示脚本 + 20 题面试拷问包；
- 干净克隆终验与发布清单。

**本版不宣称**：已在企业部署、GNN 已部署、任何未被冻结验证的准确率/召回率/预测误差/校准指标。完整边界见「已知边界」。

## 核心能力

- **事故分类**：GB 6441-2025 27 类生产安全事故类型与 WSA 编码；事故等级按国务院令第 493 号死亡人数口径。
- **因果链**：AcciMap 六层系统致因（政府政策 / 监管 / 企业管理 / 技术与运营 / 人员活动 / 设备环境），基于人工预标注原因编码展示层级瀑布、因果图与证据引用；缺失层不补造证据。
- **风险研判**：CCPS 四级后果分级、5×5 风险矩阵、六维风险评分（AHP + 熵权 + 敏感性分析）、BN 双路径（`/api/bn/infer` 启发式 / `/api/bn/inference` pgmpy）、BM25 + 结构化 + 可选本地 BGE ONNX 语义的相似案例检索。
- **整改闭环**：整改措施状态机（待办 → 整改中 → 已验证 → 已闭环，闭环必须填写验证方式）、5-Why、分析会话、全局整改看板。
- **特气安全分析**：半导体特气气柜/设备模板、释放与两相闪蒸、房间浓度、联锁状态机与表决、FMEA/HAZOP/LOPA、合规规则 SG-R01..R10、联锁权衡扫描、LHS/Sobol 不确定性、DOCX/PDF 报告与知识包（`.s4jpack`）。
- **可信度与边界**：未冻结验证的指标显示「未验证 / 研究状态」；仿真遥测、合成演示数据、启发式降级路径分别标注；特气来源台账在人工对照正本签字前保持 `candidate`。

## 快速演示（合成数据）

```bash
npm ci              # Node.js >= 22
npm run demo:seed   # 写入独立演示库 server/data/demo.sqlite（16 条虚构合成事故）
npm run demo:start  # 仅用演示库启动：http://127.0.0.1:5173
```

演示库与正式运行库 `server/data/s4j.sqlite`、正式事故快照完全隔离；合成记录带「合成演示」标记，不能通过回写快照、`data:sync` 或空库种子进入正式链路；清除演示数据执行 `npm run demo:clear`。3 分钟演示步骤见 [demo-script.md](demo-script.md)，详细隔离说明见 [docs/demo-data.md](../demo-data.md)。

## 本版主要变更（相对收尾前 2.1.0 基线）

### 1. 合成演示数据与隔离（任务包 1）

- 新增 16 条明确标注的虚构事故（覆盖火灾、容器爆炸、可燃气体/蒸气爆炸、粉尘爆炸、中毒、窒息、高处坠落、触电等），其中 10 条达到至少 4 层 AcciMap（含 1 条 6 层）；配套 32 条整改措施（四状态齐全）、5 条分析会话、6 条 5-Why。
- 新增 `npm run demo:seed` / `demo:start` / `demo:clear`：独立演示库、独立运行时数据目录、独立演示快照路径；拒绝覆盖任何已有非演示数据；重复 seed 幂等。
- 合成演示记录出口拦截：`exportRuntimeAccidentsToSnapshot`、`syncAccidentSnapshot`、空库 bootstrap 均拒绝合成记录；补齐数据质量/幂等/拒绝覆盖/路径保护/环境隔离测试与 `docs/demo-data.md`。

### 2. README 首屏与截图（任务包 2）

- 重写 README 首屏：一句话定位、英文摘要（4 句）、5 条核心能力、3 张合成演示截图（总览 / AcciMap 六层链路 / 相似案例检索）、3 分钟演示步骤与诚实边界；原有技术细节与命令保留在下文。
- 截图来自合成演示数据实际运行（1440×900），仓库通过 `.gitignore` 精确放行 `docs/showcase/screenshots/*.png`。

### 3. 验证与边界页（任务包 3）

- 新增 `docs/validation-and-limitations.md`：六模块四行式说明（输入 / 参数·规则来源 / 验证程度 / 已知局限），数据口径（516 条、7/516 1.4%、89.1% / 460/516 等带分母说明），「本项目不宣称什么」，以及 8 条文档口径差异（原样列出、未擅自改口径）。

### 4. E2E + 安全审计与 5 个真实缺陷修复（任务包 4）

新增 `docs/audits/2027-01-02-e2e-security-audit.md` 与 `server/__tests__/securityAuditFixes.test.js`，修复：

- **D1**：公开 `/api/health` 泄露本机绝对 `databasePath` → 改为 `databaseConfigured` 布尔值；
- **D2**：Python 运行时缺失时特气后台任务 Promise 拒绝未被消费，导致 Node 进程退出且失败运行在 UI 无提示 → 消费 Promise 拒绝、给出中文可读错误、页面内显示「分析失败：…」；
- **D3**：空/非法 PDF 报告导入返回 500 通用错误 → 400 `REPORT_PARSE_FAILED` 可读提示；
- **D4**：超过 1MB 请求体直接销毁 socket、非法 JSON 返回 500 → 413 `BODY_TOO_LARGE` / 400 `INVALID_JSON` 结构化响应；
- **D5**：无 Python 时深度校验误报「Python 语义检索已执行」且来源标 `python-assisted` → 改为 `partial` / `node` 与「已降级为词面与结构化检索」提示。

> 行为变化提示：外部调用方若读取 `/api/health` 的 `databasePath` 字段，请改用 `databaseConfigured`；错误响应新增 `INVALID_JSON`（400）、`BODY_TOO_LARGE`（413）、`REPORT_PARSE_FAILED`（400）代码。

### 5. 演示脚本与面试拷问包（任务包 5）

- 新增 `docs/showcase/demo-script.md`：3 分钟时间轴主脚本（每步点击、台词、屏幕预期）、1 分钟极简版、10 分钟深挖提纲、现场故障处理与演示纪律。
- 新增 `docs/showcase/interview-qa.md`：20 个尖锐问题与安全工程师口径参考答法，每题附仓库证据出处。

### 6. 干净克隆终验与发布说明（任务包 6）

- 新增 `docs/showcase/clean-clone-verification.md` 与本 release notes 草稿；在全新目录完成 clone → `npm ci` → `uv sync --locked` → `demo:seed` → `demo:start` → 3 分钟脚本走查 → 全量验收，确认可复现；明确大文件、依赖漏洞与测试超时等遗留事项。

### 7. 同时并入的 2.1.0 后续修整（PR #2）

- 特气联锁权衡重扫与不确定性结果持久化写入分析运行（`baseResultHash`、`postAnalysis`、`resultHash` 重算、审计日志），报告 DOCX/PDF 输出摘要，共享排序模块 `interlockTradeoffRanking.js`，新增特气工作台端到端 UI 流程测试。
- 合规规则标题与实现语义对齐（SG-R02 / SG-R07），来源台账补录「待人工核验后补录的数值数据」与规则口径复核表（仍保持 `candidate`，代理不代签）。
- GitHub Actions 升级：`actions/checkout@v7`、`actions/setup-node@v7`、`astral-sh/setup-uv@v10.4.2`。
- 知识包（`.s4jpack`）大小上限与有界解压、JSON 请求体限制参数化、相关路由审计日志等。

## 已知边界（不宣称）

- **个人研究 / 教学 / 展示工具**：未在企业部署，不替代专业安全评价、法定事故调查、HAZOP/LOPA 正式评审或设备控制指令。
- **数据边界**：真实事故快照、标注案例、SQLite、原始表格与密钥不入库；clone 内的 516/7/89.1% 等数字引用自既有文档、无法复算（待本机复算留档）。合成演示数据的 16 条/62.5% 覆盖率等仅用于流程演示，不能当真实指标。
- **验证边界**：`server/data/workbenchModels.json` 中无冻结验证报告（`validationReportId: null`），本项目不宣称任何准确率、召回率、预测误差或校准指标；特气来源 20 条全部 `candidate`，Probit 系数与部分 AEGL 时长待人工对照正版原件补录。
- **GNN**：默认关闭的可选研究对照插件，未部署；无本地模型时相似检索走 AcciMap 原因重叠 / BM25 等口径。
- **特气模型**：当前后果评估以浓度阈值越限为主（含给定来源系数的时间积分 Probit、AEGL 时长窗、燃烧分支），未集成物理扩散模型；遥测为仿真/回放，不是现场观测；分析结果与报告统一为 `research`。
- **风险评分与趋势**：AHP 默认矩阵与部分权重为项目经验设定；BN 启发式后验/检索排序分/趋势预测不代表设备事故发生概率；趋势预测无冻结回测指标，合成演示数据仅 4 个年度不可用于推断。
- **架构与供应链**：SQLite 单机使用、非多租户；`npm audit` 生产依赖仍有 5 项已知漏洞（`adm-zip`、`fast-uri`、`nanoid`、`xlsx` 为 high，`ajv` 为 moderate），按收尾约束未做跨大版本升级，缓解与未修理由见审计报告；Python 侧本机未安装 `pip-audit`，尚未完成漏洞扫描。
- **仓库体量**：仓库内已有 ONNX 语义模型文件（约 167 MB，合计）与中文字体（8.3 MB）属于离线运行资产，建议后续 Git LFS 或按精度裁剪。

## 验证摘要（干净克隆 commit `67161d3`）

- 安装：`npm ci` 29s；`uv sync --locked` 57s；`npm run demo:seed` 1s；`npm run demo:start` 数秒就绪；3 分钟脚本实测走查 14s 全部通过（DOCX 10,530 字节 / PDF 111,447 字节）。
- `npm run build` 通过（5.80s）；`npm test` **232 文件 / 1202 测试全部通过**（41s）；架构/导入/构建/特气 UI/来源/UTF-8 共 7 个审计脚本全部通过。
- Python：`server/python/tests` 12/12；`server/python/special_gas/tests` 37/37；`uv lock --check` 与 `uv pip check` 通过。
- 详细耗时、首次失败项定性与仓库卫生检查见 [clean-clone-verification.md](clean-clone-verification.md)。

## 升级 / 冻结说明

- 无数据库 schema 破坏性变更；`data:sync` 与 `data:export-snapshot` 正式数据路径行为保持不变（仅新增对合成演示记录的出口拒绝）。
- 建议保持版本号 **2.1.0**，发布标签 `v2.1.0-showcase`；后续 bugfix 使用 `2.1.1`，新增算法或部署形态再升 `2.2.0`。
- 冻结后只修 bug；future work 清单（依赖升级、人工来源签字、冻结验证报告、文档口径统一、测试稳定性、大文件治理、企业化方向）见终验报告 §5。

## 已知问题 / 未完成事项

- 依赖漏洞未修项与 Python `pip-audit` 缺失（见上「架构与供应链」）。
- 既有测试在重负载并行下偶发 5s 超时（`p0BackendHardening`、`pythonSidecarRuntime`），单独重跑与空载全量通过；未修改测试超时逻辑。
- 文档口径差异（相似模型默认值、软件说明书 API 581/BN-GNN 融合描述、特气后果文档、51%→11% 分类率等）需人工确认后统一修订，当前仅在验证页列示。
- 3 分钟演示视频/汇报 PPT 未包含在本版；演示脚本已足够现场操作。
