# S4J 面试拷问包（20 题）

> 使用说明：以下按安全工程师口径作答——先讲标准/方法，再讲实现，再讲证据边界。所有事实均来自仓库当前版本（S4J 2.1.0）；答不上来或尚未验证的点明确写「目前没做/未验证，原因是……」，**不要编造指标或部署经历**。每题末尾的「证据」为仓库文件或文档章节，便于本人核对后再用。
>
> 配套材料：[3 分钟演示脚本](demo-script.md) · [验证与边界](../validation-and-limitations.md) · [合成演示数据](../demo-data.md) · [E2E 与安全审计](../audits/2027-01-02-e2e-security-audit.md)

---

### Q1. 你的数据从哪里来？有没有版权、隐私或合规风险？

**参考答法**：
标准和方法层面，安全事故案例的沉淀首先要解决"来源可追溯、使用有授权、敏感信息脱敏"三件事。我的处理原则是：**真实事故快照只留在本机，不进入公开仓库**——仓库里只有一条虚构示例和 16 条明确标注的合成演示数据；`README` 的"数据边界"和 `.gitignore` 都写清了真实事故快照、SQLite、标注草稿、原始表格与密钥不入库。真实数据的收集、引用与再分发授权由本人在本机按来源逐条确认，目前**没有完成全部来源的授权审计**，所以我不公开真实语料，也不宣称拥有它们的再分发权。文献方法依据放在 `server/data/workbenchSources.json`，5 条文献元数据做过 Crossref 核对（2026-07-13），那是文献元数据核验，不是事故数据版权许可。特气来源另有 `docs/validation/source-signoff-ledger.md`，全部保持 `candidate`，没有人工对照正版原件签字前不升级。

**证据**：`README.md`「数据边界」；`docs/源码与提交包边界.md`；`docs/demo-data.md`；`docs/validation/source-signoff-ledger.md`；`server/data/workbenchSources.json`；`.gitignore`。

---

### Q2. AcciMap 四层覆盖只有 7/516，说明什么？

**参考答法**：
先讲口径：AcciMap 的"四层覆盖"应按**唯一层级**统计，不能按原因编码个数统计。本机正式快照 `server/workspace/accidents.json` 共 516 条，其中 276 条有至少 1 个原因编码、240 条为空；映射到六层后出现至少 4 个不同层级的记录只有 **7 条（7/516，1.4%）**。如果按"编码个数 ≥ 4"会算成 13/516（2.5%），那是错误口径。代码在 `shared/services/accimapCoverage.js#countAccimapLayers` 用 `levelId` 去重实现。
这说明三件事：第一，**主要瓶颈是数据标注覆盖率，不是 AcciMap 展示代码**——大多数记录缺原因编码或缺间接原因；第二，工作台驾驶舱读的是运行库，经过档案补全队列人工回填后运行库覆盖率可以高于正式快照，但那个数字不能反推正式快照；第三，仓库不包含正式快照，516 和 7/516 来自既有文档记录，clone 内无法复算，精确复算需要在本机正式快照上执行并留档。所以汇报时我会带分母和口径，不说"AcciMap 自动构建率很高"。

**证据**：`docs/manuals/算法方法论与文献依据.md` 第 32 行；`shared/services/accimapCoverage.js`；`server/services/workbench/curationQueue.js`；`docs/validation-and-limitations.md` §2.1。

---

### Q3. 贝叶斯网络的参数从哪来？是拍脑袋吗？

**参考答法**：
标准和方法上，BN 的参数包括结构（边）和条件概率表（CPD）。项目里有两条必须分开的路径：
1. **pgmpy 路径**（`/api/bn/inference`、`/intervention`、`/mpe`）：样本量 ≥ 200 时用 HillClimbSearch + BIC 评分学习结构，并施加 AcciMap 层级启发式约束（父层→子层，accident 作为目标）；样本 < 200 时回退到 AcciMap 专家先验链式结构。CPD 用 `BayesianEstimator` 估计，采用 BDeu 先验，等效样本量 10；推断/干预/MPE 用 VariableElimination。阈值来自 `shared/config/algorithmConfig.js`（`SMALL_SAMPLE_THRESHOLDS.bn = 200`），Python 端镜像在 `server/algo_thresholds.py`，代码在 `server/bn_common.py`、`server/bn_service.py`。
2. **Node 启发式路径**（`/api/bn/infer`）：不学习 CPD，按原因频率、层级频率、映射置信度、严重度、传感器证据加权计算后验；权重 `INFERENCE_WEIGHT_PROFILE`（0.417/0.139/0.204/0.074/0.167）是**项目经验设定、归一化得到，不是文献推导**。
所以回答"参数哪来"要分路径：pgmpy 路径是数据学习 + 阈值下专家先验兜底；启发式路径是显式标注的项目经验权重。两者都只能说研究级，不能当设备事故发生概率。

**证据**：`server/bn_common.py`；`server/bn_service.py`；`shared/config/algorithmConfig.js`；`server/algo_thresholds.py`；`shared/services/accimapInference.js`；`docs/manuals/算法方法论与文献依据.md` §3、§7。

---

### Q4. 你们的准确率多少？

**参考答法**：
目前**没有可以对外宣称的冻结准确率**。原因有两层：第一，检查仓库内模型注册表 `server/data/workbenchModels.json`，`hybrid-retrieval`、`accimap-trace`、`consequence-baseline` 的 `validationReportId` 都是 `null`，`releaseStatus` 都是 `research`，`occurrence-risk` 是 `disabled`；没有冻结验证报告就不允许升级状态，发布门控 `server/services/trust/releaseGate.js` 会自动把无报告记录降回 `research`。第二，现有测试通过只代表接口契约和边界条件正确，不代表算法准确率或外部效度。能给出的只有带分母的数据质量口径：正式快照 GB 6441 分类覆盖率约 89.1%（460/516），其余 56 条归"其他"（WSA10099 是标准合法类别）；AcciMap 四层覆盖率 7/516（1.4%）。这些是覆盖率，不是准确率，而且 clone 内无法复算正式快照。如果被追问某项效果，我会回答"未完成冻结验证，未验证"，并说明需要什么样的独立标注集与评估方案。

**证据**：`server/data/workbenchModels.json`；`server/services/trust/releaseGate.js`；`docs/validation-and-limitations.md` §0–§1；`docs/manuals/算法方法论与文献依据.md` 第 32、72 行。

---

### Q5. 为什么不用现成的商用平台或开源系统？

**参考答法**：
从安全工程工作流看，商用 QRA/PHA 软件（如 PHA-Pro、Phast、Effects 等）在企业落地和物理模型深度上更成熟；我没有选用它们的原因主要是定位与约束：这是一个个人研究/教学/竞赛展示型工作台，目标是**离线可运行、方法过程可解释、数据不出本机、能把分类—AcciMap—BN/检索—整改—报告串起来做教学演示**，而不是做企业级生产系统。选择自研也意味着边界很清楚：没有企业部署，不宣称替代任何商用安全评价软件，特气后果评估也只有阈值越限/毒理/燃烧分支，没有高斯羽流或重气扩散模型。如果在真实企业项目里，我会优先评估成熟商业工具或经批准的企业平台，再决定哪些部分自研。

**证据**：`README.md`「诚实边界」；`docs/manuals/项目概括总结介绍.md`；`docs/research/research_special_gas_models.md`；`docs/validation-and-limitations.md` §3。

---

### Q6. 为什么用 SQLite？并发和扩展性怎么办？

**参考答法**：
从部署与数据治理角度，这是一个单机本地工具，优先考虑**零外部服务、离线可交付、备份简单、审计可追溯**。SQLite 文件随本机数据目录走，Node 22+ 内置 `node:sqlite` 的 `DatabaseSync`，不需要额外数据库进程；运行时开 WAL 和 `busy_timeout=5000`，写库操作使用事务（`server/applicationRuntime.js`）。数据访问全部参数化，业务数据与档案修订落 SQLite，自动审计写入 `audit_logs`。
局限也要说清楚：SQLite 适合单用户/小团队本机使用，不适合高并发写入、多租户隔离或分布式部署；如果进企业需要改成服务端数据库、连接池与多租户权限模型。这是已知取舍，不是没想到。

**证据**：`server/applicationRuntime.js`（`PRAGMA journal_mode = WAL`、`SQLITE_BUSY_TIMEOUT_MS`）；`server/repositories/workspaceRepository.js`；`server/auth/schema.js`；`README.md`「数据边界」。

---

### Q7. GNN 到底部署没有？

**参考答法**：
**没有部署，也不默认启用**。当前版本把 GNN 定位为可选研究对照插件：`S4J_ENABLE_GNN_RESEARCH` 默认关闭，只有显式开启研究开关、本机存在已训练 `model.pt`、且源码目录在白名单内时，`/api/gnn/infer` 或研究入口才可能走 GNN 节点分数推理；否则 `/api/gnn/similar` 保持 **AcciMap 原因重叠 / BM25 词面检索**并明确返回 `method: "accimap-cause-overlap"`、`inference.available: false`。前端默认不显示 GNN 训练入口，需 `?experimental=1` 或研究模式且有 `model.manage` 权限。所以我在任何文档/答辩里都不会说"GNN 已部署"或"用了图神经网络做预测"。

**证据**：`server/app/config.js`（`isGnnResearchEnabled`）；`server/services/gnn/runtime.js`；`server/routes/gnn.js`；`server/routes/bn.js`（`/api/gnn/similar` 回退分支）；`docs/manuals/S4J_软件说明书_v2.1.md` §4.5；`docs/validation-and-limitations.md` §1.3、§3。

---

### Q8. AI 帮你写了多少代码？

**参考答法**：
我应该诚实回答：开发过程中使用了 AI 编程助手参与代码、测试和文档起草，但**没有逐行统计过 AI 生成比例，因此不会给一个编造的百分比**——这个数字目前是待确认，无法可靠量化。我能负责说明的是自己的决策和审查责任：需求边界、标准口径（GB 6441-2025、AcciMap、CCPS、特气物理模型边界）、哪些数据不能入库、哪些结论不能宣称、验证与安全审计验收标准由我确定；AI 生成的改动都要过测试、架构审计和安全检查才能保留。代码质量不由"谁写的"决定，而由可复现的测试、审计和诚实的局限声明证明。

**证据**：`docs/validation-and-limitations.md` §0（工程校验≠算法验证）；`docs/audits/2027-01-02-e2e-security-audit.md`；`README.md`「验收」。比例数字：**待确认（无统计）**。

---

### Q9. 这个项目里你本人做了哪些关键决策？

**参考答法**：
按安全工程视角，我做的决策主要有六类：
1. **问题边界**：定位为化工事故复盘 + 半导体特气场景的本地研究工作台，不做企业生产系统、不碰真实数据入库。
2. **标准与方法选型**：事故分类采用 GB 6441-2025 的 27 类与 WSA 编码；等级按国务院令第 493 号；因果分析用 Rasmussen 的 AcciMap 六层框架；风险严重度用 CCPS 后果分级与 5×5 矩阵；LEC 仅作内部计算不对外宣称。
3. **双路径隔离**：BN 的启发式路径与 pgmpy 路径分开；GNN 降为默认关闭的研究插件；相似检索在无模型时回退到 AcciMap 原因重叠/BM25。
4. **证据与诚实边界**：未冻结验证统一标"未验证/研究状态"；特气来源台账必须人工签字，代理不得代签；对现有文档中的夸大或过时口径不擅自改，列在验证页 §4 待人工确认。
5. **可复现验收**：以 `npm test`、`npm run build`、多个 audit 脚本、Python 单测、E2E 与安全审计作为交付门槛。
6. **合成演示数据隔离**：干净 clone 无法带真实语料，所以补 16 条明确虚构的合成演示数据和独立演示库，并加出口拦截防止合成数据进入正式快照。

**证据**：`docs/research/scm_methodology_justification.md`；`docs/manuals/算法方法论与文献依据.md`；`docs/validation/source-signoff-ledger.md`；`README.md`；`docs/demo-data.md`；`docs/validation-and-limitations.md` §4。

---

### Q10. 你和 HAZOP、双重预防机制是什么关系？

**参考答法**：
HAZOP 是基于引导词 + 参数的偏差分析，双重预防机制是风险分级管控 + 隐患排查治理。S4J 不做替代，只在两个局部做方法映射：
- 特气模块里的 **HAZOP** 是简化辅助：设备模板给出部件与参数，用 `more pressure`、`none ventilation` 等引导词生成带 `sourceRef + sourceLocator` 的偏差条目（`server/domains/specialGas/calculators/hazopEngine.js`），配套 FMEA 与 LOPA 屏障独立性/可定量性检查（`fmeaEngine.js`、`lopaEngine.js`）；手册 `handbook-v1.md` 明确它只是协议元数据，不替代外部专业核验和正式 HAZOP 会议。
- **双重预防** 对应「风险台账与整改」：风险点、Bow-tie 左侧屏障与残余风险展示、整改措施状态机（待办→整改中→已验证→已闭环，闭环需验证方式）和 5-Why；这是记录与闭环工具，不是企业正式双重预防信息系统的替代品。

**证据**：`server/domains/specialGas/calculators/hazopEngine.js`、`fmeaEngine.js`、`lopaEngine.js`；`server/domains/specialGas/validation/handbook-v1.md`；`docs/tutorial/05b-bowtie-left.md`；`server/routes/riskPoints.js`；`server/services/workbench/accidentCurationRepository.js`；`src/components/workbench/GlobalMeasuresBoard.vue`。

---

### Q11. 如果要进企业落地，还缺什么？

**参考答法**：
按企业安全数字化项目的要求，至少还缺五块，而且我知道它们是缺的：
1. **数据接入与主数据治理**：真实设备台账、工艺参数、检维修与隐患排查数据、正常运行样本与暴露时长；目前 `occurrenceRisk` 因缺这些数据而禁用，现场遥测适配器当前保持冻结/未接入。
2. **来源与模型验证**：特气来源需人工对照正版原件签字（现为 `candidate`）；模型需冻结验证集、独立复核与 Brier/校准等报告；目前无冻结报告，不能宣称准确率。
3. **安全与合规**：依赖侧仍有已知漏洞（`adm-zip`、`fast-uri`、`nanoid`、`xlsx` 等，见审计报告未修表），需做依赖升级专项与 Python 侧 `pip-audit`；还需企业级备份、监控、密钥托管和渗透测试。
4. **并发与多租户**：SQLite 单机模式需迁移到服务端数据库与严格的多租户 RBAC；当前只有本地管理员/RBAC 基础。
5. **流程与责任**：与企业 HAZOP/LOPA/变更管理/事故调查流程对接，明确结果仅辅助决策、需专业签核。

**证据**：`docs/validation-and-limitations.md` §1–§3；`docs/audits/2027-01-02-e2e-security-audit.md` §2–§3；`docs/manuals/S4J_软件说明书_v2.1.md` 遥测边界说明；`server/services/workbench/occurrenceRiskEngine.js`；`server/data/workbenchModels.json`。

---

### Q12. 特气模块的结果能直接指导现场操作吗？

**参考答法**：
**不能**。特气分析在代码里统一标记为 `status: "research"`，报告 `validationStatus: "research"`，每条分析限制里写「研究级工程分析，结果不代表现场验证或 qualified 发布」；页面顶部明确「研究级工程分析 · 仿真数据不代表现场观测 · 不控制现场设备」。模型上当前后果评估以浓度阈值越限为主（含给定来源系数时的时间积分 Probit、AEGL 时长窗与燃烧分支），**未集成物理扩散模型**；遥测是只读仿真样本或本地文件回放，不是现场观测；合规规则只是候选口径（SG-R01..SG-R10 仍待人工对照标准原件确认）。所以它只能用于教学/预研和发现分析思路，不能作为切断、疏散或设备控制的依据。

**证据**：`server/domains/specialGas/application/service.js`（`limitations`、`status: 'research'`）；`server/python/special_gas/consequence_model.py`；`docs/research/research_special_gas_models.md`；`shared/domain/specialGas/complianceRules.js`；`src/features/specialGas/pages/SpecialGasWorkspace.vue`。

---

### Q13. 为什么特气来源全部是 candidate？为什么不让 AI 填上？

**参考答法**：
安全工程里，标准条款、物性数据、AEGL/Probit 系数必须能追溯到正版现行原件的准确条文/表号和人。项目台账规则明确规定：代理不得代签、不得把未核验来源标成 `verified`，`verified` 必须同时具备核验人、核验日期、精确条文/表号和非泛首页 URL。当前台账里 20 条来源全部 `candidate`，`materialCatalog.js` 中物性/阈值的 `verificationStatus` 也全部是 `candidate`；目录未声明 Probit 系数，硅烷与氯气仅声明 60 min AEGL，缺失项需要人工对照正版原件后补录。AI 凭记忆填数值会制造不可追溯的假证据，这比缺数据更危险；审计脚本 `scripts/audit-special-gas-sources.mjs` 会检查无签字却标 verified、悬空引用与缺失定位。

**证据**：`docs/validation/source-signoff-ledger.md`；`shared/domain/specialGas/materialCatalog.js`；`scripts/audit-special-gas-sources.mjs`；`server/domains/specialGas/validation/handbook-v1.md`。

---

### Q14. 为什么 AcciMap 原因不自动从事故文本里抽取？

**参考答法**：
因为自由文本自动归因在缺少标注验证时很容易产生不可追溯的"看似精确"结果。平台明确消费**人工预标注的 `accimapCauses` 编码**（1–30 号二级致因映射到六层），不是运行时从文本自动抽取；报告导入功能里的关键词启发式抽取只用于草稿建议，`public/data` 中带 `_backfillSource: heuristic-*` 的字段被明确视为非权威启发式回填，不能进入正式快照或运行库（`shared/services/heuristicBackfill.js` 会拦截，测试 `server/__tests__/workspaceBootstrap.test.js` 覆盖）。这也解释了为什么正式快照四层覆盖只有 7/516：归因质量依赖人工预标注覆盖，而补全队列就是为人工对照原文补全准备的。

**证据**：`docs/manuals/算法方法论与文献依据.md` 第 31–32 行；`shared/services/accimapInference.js`（`getAccimapCauseRecords`）；`shared/services/heuristicBackfill.js`；`server/workspaceBootstrap.js`；`server/services/workbench/curationQueue.js`。

---

### Q15. 相似检索的分数能不能当发生概率？和 SBERT/GNN 什么关系？

**参考答法**：
不能。相似检索输出的是 `ranking-score`（排序分），用于把历史案例按相关性排序；`retrievalService.js` 把 BM25、结构化字段匹配和可选语义分量（可用时）用 RRF 或线性权重融合，页面明确写「排序分不是发生概率，也不是已部署的 GNN 推理」。SEMANTIC 分量使用本地 `bge-small-zh-v1.5` ONNX（`server/similarity_worker.py`、`server/services/workbench/embeddingCache.js`），不可用时降级为 BM25 + 结构化并给出限制；`/api/gnn/similar` 在无 GNN 模型时走 AcciMap 原因重叠检索，`method: "accimap-cause-overlap"`。它没有经过概率校准，也没有冻结的 Recall@K/MRR 标注验证，所以不能说"相似度 0.8 就是 80% 概率"。

**证据**：`server/services/workbench/retrievalService.js`；`shared/services/accimapInference.js`；`server/routes/bn.js`；`server/similarity_worker.py`；`src/components/WorkbenchResultDrawer.vue`；`docs/validation-and-limitations.md` §1.3。

---

### Q16. 为什么没有"设备未来事故发生概率"？

**参考答法**：
因为概率估计需要正常运行样本、设备暴露时长、带时间戳的工况与报警/检维修历史等数据门槛，目前数据不满足。`occurrenceRiskEngine` 是 **interface-only data gate**：缺少这些输入时返回 `disabled` 并列出 missing 项，不会硬套公式制造虚假精度；`server/data/workbenchModels.json` 中 `occurrence-risk` 也是 `disabled`。页面在「后果预测」里显示的是历史相似案例的经验后果分布与 Wilson 区间，并明确"设备事故发生概率"区域因缺少数据未启用。早期教程提到过 API 581 工程近似公式，但当前代码已经改回经验分布思路，因为硬套 API 581 会在数据不足时制造假精度；软件说明书里的旧表述已列入验证页的文档差异待人工修订。

**证据**：`server/services/workbench/occurrenceRiskEngine.js`；`server/services/workbench/consequencePredictionEngine.js`；`server/data/workbenchModels.json`；`docs/tutorial/06-prediction-and-fusion.md`；`docs/tutorial/10-full-flow.md`；`docs/validation-and-limitations.md` §4 第 4 条。

---

### Q17. 趋势预测靠谱吗？

**参考答法**：
方法上用的是年度事故序列的 ARIMA / Holt-Winters：`server/trend_service.py` 先做 ADF 平稳性检验，再对 ARIMA 做 AIC 网格搜索，并用 ExponentialSmoothing；可选 pmdarima，失败或样本 < 8 时降级为移动平均 `sma_fallback`；前端 `arimaBridge.js` 在接口失败时返回 `status: "fallback"` 空结果。局限是事故年度序列很短（正式快照跨年样本有限，合成演示数据只有 16 条、4 个年度，不能用于趋势推断），没有冻结的回测误差（MAPE/RMSE）或时间外 holdout 验证，因此只能作为历史趋势演示，不是未来预测或实时预警。汇报时我会说"展示历史趋势与降级状态"，不会说"预测准确率 X%"。

**证据**：`server/trend_service.py`；`src/services/trend/arimaBridge.js`；`shared/config/algorithmConfig.js`（`SMALL_SAMPLE_THRESHOLDS.trend = 8`）；`server/python/tests/test_p0_algorithms.py`；`docs/validation-and-limitations.md` §1.6。

---

### Q18. 文档里有没有自相矛盾或夸大？你怎么处理？

**参考答法**：
有，我把它们原样列在 `docs/validation-and-limitations.md` §4，没有擅自改口径，等人工确认后再修订。典型差异包括：相似模型文档写默认 `paraphrase-multilingual-MiniLM-L12-v2`，而当前代码默认是 `bge-small-zh-v1.5`（512 维 ONNX）；六维敏感性文档写"已证明稳健"，实际代码只有敏感性分析函数和小样例单测，无冻结稳健性报告；软件说明书 §4.8 列出"BN-GNN 融合预测 / API 581 风险评估"，当前代码与教程明确没有这两项；特气后果模型文档只写阈值比对，代码已增加时间积分 Probit/AEGL/燃烧分支但仍无物理扩散模型；"其他率由 51% 降至约 11%"缺仓库内计算报告；正式快照 516/7/89.1% 等数字因快照不入库无法在 clone 内复算。我的处理原则是：以可核对的代码与既有文档为准，不编新指标，差异留痕并标"待确认"。

**证据**：`docs/validation-and-limitations.md` §4；对照文件 `docs/research/research_similarity.md`、`docs/manuals/S4J_软件说明书_v2.1.md` §4.8、`docs/research/research_special_gas_models.md`、`docs/manuals/项目概括总结介绍.md`。

---

### Q19. 这个项目目前最大的局限和风险是什么？

**参考答法**：
按重要性排：
1. **数据覆盖与标注质量**：正式快照 AcciMap 四层覆盖仅 7/516（1.4%），GB 6441 分类覆盖率约 89.1%，大量记录缺原因编码；这限制了因果分析的深度。
2. **验证缺口**：没有冻结准确率/召回率/校准度报告，特气来源全部 `candidate`，所以只能叫研究/教学工具，不能企业宣称效果。
3. **依赖与供应链**：`npm audit` 生产依赖仍有 5 项（4 high：`adm-zip`、`fast-uri`、`nanoid`、`xlsx`；1 moderate：`ajv`）；按冻结要求没做大版本升级，缓解包括本机 127.0.0.1 绑定、知识包内存有界读取与路径/哈希校验、不接收远程上传；Python 侧因本机没有 `pip-audit` 尚未完成漏洞扫描。完整清单与复现命令在审计报告。
4. **架构限制**：SQLite 单机、非多租户、真实遥测接入冻结、部分文档口径未统一。
5. **已修与未修**：E2E 审计修了 5 个真实缺陷（健康接口泄露路径、Python 缺失导致后台进程退出/提示错误、上传错误返回 500、请求体超限断连、深度校验降级文案不实），其余依赖项明确列为未修并给理由。

**证据**：`docs/audits/2027-01-02-e2e-security-audit.md` §2–§3；`docs/validation-and-limitations.md` §1–§3；`docs/manuals/算法方法论与文献依据.md` 第 32、72 行。

---

### Q20. 演示数据会不会混进正式数据？怎么证明隔离？

**参考答法**：
不会，而且做了三层保护：
1. **路径隔离**：合成演示数据只写独立演示库 `server/data/demo.sqlite`；`npm run demo:start` 把 `S4J_DB_PATH`、`S4J_WORKSPACE_SNAPSHOT_PATH`（演示快照目标）、`S4J_DATA_DIR`、标注/补档与验证目录全部指到演示专用路径，`S4J_LOCAL_MODE=true`，不读取正式运行库与正式快照。
2. **出口拦截**：每条合成记录带 `是否合成演示: true` 和 `数据属性: "合成演示数据（全部内容虚构，非真实事故）"`；`exportRuntimeAccidentsToSnapshot`、`syncAccidentSnapshot`、空库 bootstrap 都会拒绝含合成标记的记录（`shared/services/syntheticDemo.js`）。
3. **防覆盖与可清理**：`demo:seed` 遇到目标库已有非演示/修改过的数据会报错拒绝覆盖，重复执行幂等；`demo:clear` 只清理默认演示库及演示专用目录。测试 `server/__tests__/demoSeed.test.js` 覆盖数据质量、幂等、拒绝覆盖、路径保护、环境隔离和出口拦截；截图与演示数据全部带 `【合成演示】`、`虚构省`、`（虚构）` 字样。

**证据**：`docs/demo-data.md`；`scripts/demo/seedDemoDatabase.mjs`；`scripts/demo-start.mjs`；`scripts/demo/demoDataset.mjs`；`shared/services/syntheticDemo.js`；`server/__tests__/demoSeed.test.js`。

---

## 使用提醒

- 以上答法中的数字与状态均以当前仓库版本为准；引用前可用 `docs/validation-and-limitations.md` 复核。
- 不会答或未做的内容按 "目前没做，原因是……" 回答，不补造指标、部署经历或来源签字。
- 若面试官追问真实数据授权、来源原件签字、冻结验证报告或企业部署：如实说明尚未完成，并给出所需步骤与现有证据边界。
