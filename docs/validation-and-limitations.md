# S4J 验证与边界（Validation and Limitations）

> 适用版本：S4J 2.1.0　|　整理日期：2027-01-02
>
> 本文以仓库现有代码、测试与文档为依据，逐模块说明"输入是什么、参数/规则来源、验证到什么程度、已知局限"，并明确本项目**不宣称什么**。所有数字均给出出处路径；仓库内查不到证据的说法标为「待确认」，不估算填充，也不擅自改写原文档口径（发现的口径差异集中列在 §4）。

## 0. 证据口径与状态标签

| 标签 | 含义 |
| --- | --- |
| **已冻结指标** | 有冻结快照、不可变人工复核与可查验证报告的指标。**本文未引用任何已冻结的模型准确率/召回率指标**：`server/data/workbenchModels.json` 中 `hybrid-retrieval`、`accimap-trace`、`consequence-baseline` 的 `validationReportId` 均为 `null`、`releaseStatus` 为 `research`，`occurrence-risk` 为 `disabled`。 |
| **内部验证通过** | 仅适用于特气验证管线：双轮盲标（各 24 例）+ 人工复核 + 争议清零 + 冻结快照 + 九项指标全部达到 `server/domains/specialGas/validation/benchmark-manifest.json` 门槛时才可返回 `internally-validated`（`server/domains/specialGas/validation/runValidation.js`、`handbook-v1.md`）。发布门控只承认证据：无报告或未标记验证时一律降回 `research`（`server/services/trust/releaseGate.js`）。**仓库当前未包含可引用的已冻结特气验证报告或运行记录**，故特气结论仍按研究状态表述。 |
| **工程校验 / 单元测试** | 证明接口契约、边界条件与内部一致性，**不等于**算法准确率或外部效度。 |
| **未验证** | 没有冻结指标、没有独立标注集或基准测试支持的效果性说法。 |

自动化测试（`npm test`、`npm run build` 与 README「验收」列出的审计脚本）以及 Python 单元测试是当前仓库可重复的工程校验；其通过只说明实现满足既有测试契约。

---

## 1. 分模块验证状态与边界

### 1.1 AcciMap 构链 / 六层致因归因

- **输入**：事故档案结构化字段与人工预标注的 `accimapCauses`（1–30 号二级致因编码），映射到 6 个层级；**不是**运行时从自由文本自动抽取原因（`shared/config/accimapLevels.js`、`shared/services/accimapInference.js`）。
- **参数/规则来源**：Rasmussen (1997) 社会技术系统层级框架与 Svedung & Rasmussen (2000) 的分层表示（`docs/manuals/算法方法论与文献依据.md` §2；编码层 `shared/config/accimapLevels.js`）；层级后验权重 `INFERENCE_WEIGHT_PROFILE`（0.417 / 0.139 / 0.204 / 0.074 / 0.167）为项目归一化设定，非文献推导（`shared/services/accimapInference.js`，并在 `docs/manuals/算法方法论与文献依据.md` 第 33 行标注为经验设定）。
- **验证程度**：有单元测试覆盖覆盖率口径、层级分组、后验与级联（`shared/__tests__/accimapCoverage.test.js`、`shared/__tests__/accimapInferenceCompat.test.js`、`shared/__tests__/accimapInferenceScm.test.js`、`server/__tests__/accimapLayers.test.js`、`src/services/__tests__/accimapInference.test.js`、`src/services/__tests__/accimapCascade.test.js`）；无冻结的自动抽取准确率或专家一致性指标；`docs/manuals/算法方法论与文献依据.md` 第 31 行明确说明"自动映射准确率 90%+"缺乏验证，本项目不采用该说法。
- **已知局限**：归因质量依赖预标注质量；正式快照按唯一层级统计达到至少 4 层的记录为 7/516（1.4%，`docs/manuals/算法方法论与文献依据.md` 第 32 行），大量记录原因编码为空；启发式权重为项目经验设定，层级后验用于排序与复盘，不能解释为统计学因果效应或事故发生概率。

### 1.2 贝叶斯网络（BN）

- **输入**：事故 `accimapCauses` 编码、死亡/受伤/经济损失等严重度字段；可选传感器证据或节点证据（`shared/services/accimapInference.js`、`server/routes/bn.js`）。存在两条必须分开标注的路径：
  - 启发式路径：`/api/bn/infer`、`/api/bn/intervene` → `computeAccimapBnInference` / `computeAccimapBnIntervention`（Node，`shared/services/accimapInference.js`）。
  - pgmpy 路径：`/api/bn/inference`、`/api/bn/intervention`、`/api/bn/mpe` → `server/bn_service.py` / `server/bn_common.py`。
- **参数/规则来源**：pgmpy 路径在有效样本量 ≥ 200 时用 HillClimbSearch + BIC（BicScore）学习结构并施加 AcciMap 层级启发约束，否则回退专家先验链式结构；CPD 用 `BayesianEstimator`（BDeu 先验、等效样本量 10）；推断/干预/MPE 用 VariableElimination（`server/bn_common.py`；`shared/config/algorithmConfig.js` 的 `SMALL_SAMPLE_THRESHOLDS.bn = 200`，Python 端镜像在 `server/algo_thresholds.py`；文献依据见 `docs/manuals/算法方法论与文献依据.md` §3、§4）。
- **验证程度**：有 Python 单元测试（`server/python/tests/test_bn_marginals.py`、`server/python/tests/test_causal_claim.py`）与接口/降级测试（`server/__tests__/runtimeAlgorithmAvailability.test.js`、`server/__tests__/pythonServiceRegistry.test.js`）；`GET /api/validation/summary` 仅汇总样本内后验均值与路径深度（`shared/services/accimapInference.js`），不是准确率或校准指标；仓库中没有 BN 的冻结 Brier/对数损失/校准度报告，`workbenchModels.json` 中相关记录均为 `research`（`server/data/workbenchModels.json`）。
- **已知局限**：观测数据条件独立假设不一定成立；小样本（< 200）结构学习不稳定并回退专家先验；启发式路径权重为项目经验设定，仅用于复盘排序；BN 后验依赖预标注原因与历史样本分布，不代表设备未来事故发生概率（`server/bn_common.py` 的 `CONDITIONAL_SEVERITY_LIMITATION`；`docs/manuals/算法方法论与文献依据.md` §3）。

### 1.3 相似案例检索（AcciMap 原因重叠 / BM25 / SBERT / GNN）

- **输入**：待检索事故的文本与结构化字段（事故名称、类型、设备、操作、阶段、工艺、原因等）、语料库全部事故；`POST /api/gnn/similar` 输入 `accidentId`（或 `accident`）与 `limit`（`server/services/workbench/retrievalService.js`、`server/routes/bn.js`）。
- **参数/规则来源**：工作台 bundle 内 `retrieveSimilarCases` 使用 BM25（Robertson & Zaragoza 2009，`shared/services/similarity/bm25Similarity.js`）+ 结构化同字段匹配，可选 SBERT 语义分量 `bge-small-zh-v1.5` 本地 ONNX（`server/similarity_worker.py` 默认 `BAAI/bge-small-zh-v1.5 ONNX`，`server/models/bge-small-zh-v1.5-onnx/model_manifest.json` dim=512，缓存见 `server/services/workbench/embeddingCache.js`），RRF 或线性加权融合（`retrievalService.js`）；`/api/gnn/similar` 在 GNN 研究插件未启用或无本地模型时走 AcciMap 原因重叠 / BM25 口径（`shared/services/accimapInference.js#findSimilarAccimapCases`、`server/routes/bn.js`、`server/services/gnn/runtime.js`）。GNN 研究对照插件默认关闭，需显式设置 `S4J_ENABLE_GNN_RESEARCH=1` 且存在已训练 `model.pt` 与白名单源码目录（`server/app/config.js`、`server/services/gnn/runtime.js`）。
- **验证程度**：有单元测试覆盖 BM25/原因重叠/嵌入缓存/融合与降级（`shared/__tests__/accimapInferenceCompat.test.js`、`server/__tests__/workbenchEvidenceRetrieval.test.js`、`server/__tests__/embeddingCache.identity.test.js`、`src/services/__tests__/accimapInference.test.js`）；无冻结的 Recall@K / MRR / nDCG 或人工相关性标注；`workbenchModels.json` 中 `hybrid-retrieval` 的 `releaseStatus` 为 `research`、`validationReportId` 为 `null`；GNN 相关训练/推理仅研究状态，未部署。
- **已知局限**：排序分不是发生概率，也不是 GNN 推理结果；缺少相关性金标准，无法给出准确率/召回率；SBERT 依赖本地 ONNX 模型与 Python 运行时，不可用时自动降级为 BM25 + 结构化并显示限制说明；现有语料规模与标注质量限制检索效果；模型选型文档口径存在差异，见 §4。

### 1.4 风险评分（GB 6441-2025 分类、六维评分、CCPS、矩阵与 LEC）

- **输入**：事故规范字段（事故类型、死亡/受伤人数、经济损失、年份、AcciMap 编码等）、六维风险画像输入与 LEC 字段（`shared/config/gb6441Categories.js`、`shared/services/riskAssessment.js`、`src/services/riskWeighting.js`、`src/services/severity/lecSeverity.js`）。
- **参数/规则来源**：GB 6441-2025 27 类基本事故类型与 WSA 编码、1986→2025 映射、叙述字段消歧（`shared/config/gb6441Categories.js`）；事故等级按国务院令第 493 号第三条死亡人数口径（`shared/config/gb6441Categories.js#mapToAccidentGrade`、`server/services/workbench/accidentGrade.js`）；CCPS 四级后果分级与 5×5 风险矩阵（`shared/services/riskAssessment.js`，CCPS CPQRA 2000 + GB 18218-2018）；六维 AHP + 熵权组合赋权与敏感性分析（`src/services/riskWeighting.js`，AHP 默认判断矩阵为项目经验设定，`docs/manuals/算法方法论与文献依据.md` §1/§7）；LEC 参考 Kinney & Wiruth (1976) 与 GB 6441-2025 第 4.2 条（`src/services/severity/lecSeverity.js`，当前仅作四色矩阵内部计算，竞赛口径默认不展示，见 `shared/config/algorithmConfig.js#lecCompetitionVisibility`）。
- **验证程度**：有单元测试覆盖 AHP 一致性/权重/敏感性、分类与等级（`src/services/__tests__/riskWeighting.test.js`、`shared/__tests__/gb6441Categories.test.js`、`server/__tests__/accidentGrade.test.js`、`server/__tests__/economicLoss.test.js`、`src/services/__tests__/demoWorkflow.test.js`）；`docs/manuals/算法方法论与文献依据.md` 第 72 行记录正式快照 GB 6441 分类率约 **89.1%（460/516）**，其余 10.9%（56 条）归"其他"（WSA10099，标准第 27 类合法类别），该数字来自文档记录、仓库不含正式快照，无法在 clone 内重算（待确认/不可复算）；`docs/manuals/项目概括总结介绍.md` 第 66 行"其他占比由 51% 降至约 11%、原有正确分类零误覆盖"在仓库内无对应计算脚本或验证报告，**待确认**；六维评分无外部标准数据集上的冻结验证指标（`workbenchModels.json` 无对应发布记录）。
- **已知局限**：AHP 默认判断矩阵和部分权重为项目主观经验设定；熵权法依赖样本量；CCPS 分级与矩阵定位是简化工程近似；LEC 为内部参考计算；风险分/等级用于排序与复盘，不是设备失效概率，也不是法定事故等级认定结论；叙述字段消歧仅从记录自身文本认回高置信度子类，无法判定的仍归"其他"，需人工回查原文（`shared/config/gb6441Categories.js`、`docs/manuals/算法方法论与文献依据.md` §5）。

### 1.5 特气模型（Special Gas）

- **输入**：特气场景（物质、气柜/设备模板、释放口径、通风、探测与切断联锁、遥测样本/回放）、约束与合规定义（`server/domains/specialGas/application/service.js`、`shared/domain/specialGas/*`、`server/python/special_gas/*.py`）。
- **参数/规则来源**：释放模型、两相闪蒸、房间浓度、联锁状态机、联锁权衡扫描、不确定性（LHS/Sobol）、毒理后果（阈值越限 + 时间积分 Probit + AEGL 时长窗 + 燃烧分支）实现于 `server/python/special_gas/`（`release_model.py`、`two_phase_flash.py`、`room_concentration.py`、`consequence_model.py`、`sensitivity_analysis.py`）与 `server/domains/specialGas/calculators/interlockStateMachine.js`；物质物性与阈值来源登记在 `shared/domain/specialGas/materialCatalog.js` 与 `docs/validation/source-signoff-ledger.md`；合规规则 SG-R01..SG-R10 见 `shared/domain/specialGas/complianceRules.js`；后果模型边界说明见 `docs/research/research_special_gas_models.md`。
- **验证程度**：有 Python 单元测试（`server/python/special_gas/tests/test_release_model.py`、`test_room_concentration.py`、`test_consequence_model.py`、`test_sensitivity_analysis.py`、`test_p2_models.py`）与 Node 集成测试（`server/__tests__/specialGasService.test.js`、`specialGasRoutes.test.js`、`specialGasInterlock.test.js`、`specialGasP2Runtime.test.js`）；内部验证管线与门槛已实现（`server/domains/specialGas/validation/runValidation.js`、`benchmark-manifest.json` 规定 3 种物质 × 8 场景共 24 例与 9 项阈值，`handbook-v1.md` 限定最高状态为 `internally-validated`），但仓库内没有可引用的已冻结验证报告/运行产物；分析结果统一标为 `status: 'research'`、报告 `validationStatus: 'research'`（`service.js`）；来源台账中全部来源为 `candidate`（`docs/validation/source-signoff-ledger.md`），无已人工签字原件；`materialCatalog.js` 所有物性/阈值 `verificationStatus` 为 `candidate`，目录未声明 Probit 系数，硅烷与氯气仅声明 60 min AEGL 值，缺失项需人工对照正版原件补录。
- **已知局限**：当前后果评估仍以浓度阈值越限为主，未集成高斯羽流/重气扩散等物理扩散模型（`docs/research/research_special_gas_models.md`）；Probit 仅在提供带来源系数时输出研究级概率，且来源仍为 `candidate`（`consequence_model.py`）；AEGL 缺失时长按保守更长时长替代（`consequence_model.py`）；联锁权衡/不确定性是模型内扫描，不替代 HAZOP/LOPA 专业评审；仿真遥测不是现场观测；合规规则为候选口径，需人工对照标准原件签字确认。

### 1.6 趋势预测（ARIMA / Holt-Winters / 回退）

- **输入**：按年份聚合的事故数量/风险序列（`years`、`counts`、`steps`），由前端 `arimaForecast` 调用 `POST /api/trend/forecast`（`src/services/trend/arimaBridge.js`、`server/routes/prediction.js`、`server/trend_service.py`）。
- **参数/规则来源**：`server/trend_service.py` 使用 statsmodels：`adfuller` 平稳性检验、AIC 网格搜索 ARIMA、`ExponentialSmoothing` Holt-Winters；可选 `pmdarima`；样本 < 8 或拟合失败时降级为移动平均 `sma_fallback`（阈值镜像 `shared/config/algorithmConfig.js` `SMALL_SAMPLE_THRESHOLDS.trend = 8` 与 `server/algo_thresholds.py`；方法学引用 Box & Jenkins 1970 / Hyndman 2018 见文件头）。前端桥接在网络/接口失败时返回 `status: 'fallback'` 的空序列。
- **验证程度**：有 Python 单元测试（`server/python/tests/test_p0_algorithms.py` 覆盖 ARIMA 拟合、`forecast_request` 与短序列回退步数）与接口降级测试；仓库中没有冻结的回测误差指标（MAPE/RMSE/覆盖率），也没有独立时间外 holdout 验证；前端趋势图在样本不足时如实显示降级/空状态（`src/components/workbench/RiskCockpitPanel.vue` 的 `forecastError`/`forecast` 状态）。
- **已知局限**：事故年度序列短（正式快照 516 条跨年；演示数据 16 条仅 4 个年度，不能用于趋势推断），ARIMA 阶数与区间估计在短序列上方差大；历史统计趋势不等于未来预测，更不是实时风险预警；降级路径（移动平均/空结果）应显式标注，不应作为定量预测引用。

---

## 2. 数据口径

### 2.1 正式事故快照规模与 AcciMap 覆盖率

- **规模与来源**：`docs/manuals/算法方法论与文献依据.md` 第 32 行记录本机正式快照 `server/workspace/accidents.json` 共 **516 条**，其中 276 条有至少一个原因编码、240 条编码为空。按**唯一 AcciMap 层级**统计，达到至少 4 层的记录为 **7/516（1.4%）**。
- **7/516 的含义**：分母是该正式快照全部 516 条事故；分子是 `accimapCauses` 映射到 AcciMap 6 层后出现至少 4 个不同层级的记录数（`shared/services/accimapCoverage.js#countAccimapLayers`，按唯一 levelId 集合去重）。旧口径按"编码个数 ≥ 4"会得到 13/516（2.5%），**不能**当作四层覆盖率（`docs/manuals/算法方法论与文献依据.md` 第 32 行）。
- **口径边界**：工作台驾驶舱读取**运行库**（`server/data/s4j.sqlite`）统计覆盖率（`server/routes/workbench.js` → `buildHistoricalRiskSummary`），当用户通过档案补全/金标复核/原文补档回写运行库后，运行库覆盖率可高于正式快照的 7/516；该数字不能反推正式快照。`public/data` 中带 `_backfillSource: heuristic-*` 的字段是启发式回填，不是正式标注（`README.md` 数据边界、`server/__tests__/workspaceBootstrap.test.js`）。
- **可复算性说明**：正式快照、SQLite 与标注文件不入库（`.gitignore`、`README.md`），本仓库及干净 clone 无法读取或重算上述 516/7/89.1% 数字；本文只能引用既有文档出处，精确复算需在本机正式快照上执行并另行留档。

### 2.2 演示数据（合成/虚构）

- `npm run demo:seed` 写入独立演示库 `server/data/demo.sqlite` 的 16 条事故全部为**合成演示数据**，每条带 `数据属性: "合成演示数据（全部内容虚构，非真实事故）"`、`是否合成演示: true` 与 `【合成演示】` 名称前缀（`scripts/demo/demoDataset.mjs`、`docs/demo-data.md`）。
- 演示数据的 AcciMap 覆盖率、GB 6441 分布、相似检索梯度只用于演示完整流程，**不能**作为正式快照指标或验证证据；演示库与正式运行库/正式快照隔离，合成记录不能通过回写快照/bootstrap/`data:sync` 进入正式链路（`shared/services/syntheticDemo.js`、`server/services/workbench/accidentSnapshotExport.js`、`server/workspaceBootstrap.js`、`scripts/sync-accident-snapshot.mjs`）。

### 2.3 真实数据不入库的原因

- 事故快照与标注案例可能包含真实单位、人员、伤亡与调查原文，涉及隐私、版权与来源授权；`README.md`「数据边界」、`docs/源码与提交包边界.md` 与 `.gitignore` 明确：`server/workspace/accidents.json`、`public/data/accidents.json`、SQLite、WAL/SHM、金标/补档草稿、原始表格、密钥均不入库。仓库仅保留数据形状示例 `server/workspace/accidents.example.json`（1 条虚构示例）与合成演示数据。
- 方法/文献元数据（`server/data/workbenchModels.json`、`server/data/workbenchSources.json`）可以入库；`workbenchSources.json` 中 5 条文献元数据经 Crossref 核验（`verifiedAt: 2026-07-13`），这是**文献元数据核验**，不是算法验证。

---

## 3. 本项目不宣称什么

1. **不宣称已在企业部署**：本项目是个人研究/教学/竞赛展示工具，不是生产级安全管理系统，未完成企业现场部署与验收。
2. **不宣称 GNN 已部署**：GNN 为可选研究对照插件，默认关闭；只有设置 `S4J_ENABLE_GNN_RESEARCH=1` 且本机存在已训练模型与白名单源码目录时才可做研究推理；无本地模型时相似检索仍是 AcciMap 原因重叠 / BM25 检索（`server/app/config.js`、`server/services/gnn/runtime.js`、`docs/manuals/S4J_软件说明书_v2.1.md` §4.5）。
3. **不宣称任何已冻结的准确率/召回率/预测误差/校准指标**：`server/data/workbenchModels.json` 的模型记录均无冻结验证报告（`validationReportId: null`），`releaseGate` 会在缺少报告时把状态降回 `research`；本文与界面中未见冻结指标的地方统一视为「未验证」。
4. **不替代专业安全评价与法定程序**：事故调查报告、风险分级、LEC/CCPS 矩阵、特气分析、BN 后验与相似检索均为研究级辅助结果，需专业人员结合现场资料复核；不构成法定事故调查结论、安全评价报告或设备控制指令。
5. **不宣称特气结果已通过专业验证**：特气来源台账全部为 `candidate`，未完成正版原件人工签字；后果评估仍是阈值越限为主的模型，未集成物理扩散模型；仿真遥测不代表现场观测；验证管线即使完成最高也只是 `internally-validated`。
6. **不宣称检索排序/BN 后验是发生概率**：排序分、严重度索引与层级后验只用于复盘和优先级排序；设备事故发生概率在缺少正常运行样本、暴露时长与时间戳工况时不输出（`server/services/workbench/occurrenceRiskEngine.js`、`WorkbenchResultDrawer.vue` 的"设备事故发生概率"区域）。
7. **不把合成演示数据当作真实指标**：演示数据明确标注虚构，其覆盖率与检索结果不可用于论文/评估中的真实数据结论。

---

## 4. 与现有文档的口径对照（发现的差异，未擅自改口径）

| # | 文档位置 | 原文档说法 | 当前代码/证据 | 处理建议（待人工确认） |
| --- | --- | --- | --- | --- |
| 1 | `docs/research/research_similarity.md`、`docs/manuals/项目概括总结介绍.md`（§5） | 默认语义模型为 `paraphrase-multilingual-MiniLM-L12-v2`（384 维） | `server/similarity_worker.py` 第 4、20、23 行默认 `BAAI/bge-small-zh-v1.5` 本地 ONNX；`server/models/bge-small-zh-v1.5-onnx/model_manifest.json` `dim: 512`；`shared/config/algorithmConfig.js` `similaritySemanticModel: 'bge-small-zh-v1.5'` | 文档落后于实现；建议人工确认后统一模型口径与维度，本文以当前代码为准 |
| 2 | `docs/manuals/算法方法论与文献依据.md` 第 19 行 | "敏感性分析已证明排序在 ±10%~20% 权重扰动下稳健" | 代码有 `analyzeWeightSensitivity`（`src/services/riskWeighting.js`）；单元测试 `src/services/__tests__/riskWeighting.test.js` 断言 2 项 Top-K 在扰动下重叠率 ≥ 50%，未覆盖全量真实样本的稳健性证明 | "已证明稳健"表述过宽；建议改为"提供敏感性分析工具，单测覆盖最小样例"，本文按"有工具/有单测、无冻结稳健性报告"记录 |
| 3 | `docs/manuals/算法方法论与文献依据.md` 第 45、60 行与 §3 | "516 条 > 200 阈值，实际走真实数据驱动学结构"（BN/SCM） | `server/bn_common.py` 仅 pgmpy 路径 `/api/bn/inference` 在样本 ≥200 时学结构；`/api/bn/infer` 为 Node 启发式路径（`shared/services/accimapInference.js`） | 属实但需限定作用域；本文 §1.2 分别标注两条路径，避免把启发式 `/api/bn/infer` 误认为 pgmpy 学习 |
| 4 | `docs/manuals/S4J_软件说明书_v2.1.md` §4.8（第 161–164 行） | 列出"BN-GNN 融合预测""API 581 风险评估"并输出"预测置信度" | 当前代码（`server/services/workbench/consequencePredictionEngine.js`、`src/services/trend/arimaBridge.js`）为相似案例经验分布 + Wilson 区间与 ARIMA 趋势；`docs/tutorial/06-prediction-and-fusion.md` 与 `docs/tutorial/10-full-flow.md` 明确"后果预测不是 API 581""多源融合工具未接入" | 说明书与教程/代码矛盾；本文不采用 API 581/BN-GNN 融合宣称，建议人工修订说明书 |
| 5 | `docs/research/research_special_gas_models.md` 第 1–14 行 | "当前实现状态：阈值比对，未集成物理扩散模型；Probit 仅在提供带来源系数时给出研究级致死概率" | `server/python/special_gas/consequence_model.py` 除阈值越限外已包含时间积分 Probit、AEGL 时长窗与燃烧分支；但仍无物理扩散模型，且 Probit/AEGL 系数来源均为 `candidate`（第 181–195、301–395 行） | 文档未同步新增毒理/燃烧分支；核心边界（无扩散模型、来源待核）一致；建议人工更新文档状态，本文以代码实际能力+限制记录 |
| 6 | `docs/manuals/项目概括总结介绍.md` 第 66 行 | "实测真实数据中'其他'率由 51% 降至约 11%，原有正确分类零误覆盖" | 仓库内未找到产生该结论的脚本/冻结报告；`docs/manuals/算法方法论与文献依据.md` 第 72 行记录的正式快照口径为 89.1% 已分类（10.9% 其他） | 数字口径不同且缺证据文件；按"待确认"处理，本文不引用 51%/11% 作为验证指标 |
| 7 | `docs/manuals/算法方法论与文献依据.md` 第 99–106 行 | "对以下算法在 516 条种子数据上跑验证，产出可引用指标（见后续 validation 报告）" | 仓库有 `server/validation/*` 框架与模型注册表，但 `server/data/workbenchModels.json` 中无冻结报告；未见入库的后续验证报告 | 验证计划未落地为可引用冻结报告；按「未验证」处理，待补 |
| 8 | `docs/manuals/算法方法论与文献依据.md` 第 32 行 vs `README.md` 数据边界 | 516/7/1.4%/89.1% 等数字来自本机正式快照 | 正式快照不入库，clone 内无法复算 | 属于数据边界而非矛盾；任何引用必须带出处分母，复算需在本机做并留档 |

---

## 5. 复现与核对命令

```bash
# 工程测试与构建（不代表算法准确率）
npm test
npm run build

# 现有审计脚本
npm run audit:architecture
npm run audit:active-imports
npm run audit:workbench-build
npm run audit:special-gas-build
npm run audit:special-gas-ui
npm run audit:special-gas-sources
npm run check:utf8

# Python 单元测试（使用本机 .venv_runtime 或 .venv）
.venv_runtime/Scripts/python.exe -B -m unittest discover -s server/python/tests -t server/python -p "test_*.py"
.venv_runtime/Scripts/python.exe -B -m unittest discover -s server/python/special_gas/tests -t server/python -p "test_*.py"

# 合成演示流程（不触碰正式库/正式快照）
npm run demo:seed
npm run demo:start
```

证据核对入口：`server/data/workbenchModels.json`、`server/data/workbenchSources.json`、`docs/validation/source-signoff-ledger.md`、`server/domains/specialGas/validation/benchmark-manifest.json`、`server/domains/specialGas/validation/handbook-v1.md`、`docs/manuals/算法方法论与文献依据.md`。
