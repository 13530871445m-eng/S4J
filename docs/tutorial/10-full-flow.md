# 第10章：完整流程复盘 —— 从点击到结果的旅程

> **本章目标**：把前 9 章散落的算法珠子串成一条项链。我们跟随一位虚构的安全主管"老张"，走完他在当前版本 S4J 上的一次真实操作路径：打开工作台、导入数据、选择事故、查看分析包、追溯原因、预测后果、观察监测数据。每一步都对应到具体的前端组件、后端路由和服务模块。

---

## 10.1 老张的故事

老张是某石化厂的安全总监。周一早上，他打开 S4J，想做四件事：

1. 看看事故档案里那起"反应釜爆炸"的致因链到底是什么；
2. 找找历史上有没有类似的事故，别人是怎么整改的；
3. 判断这类事故可能造成什么后果，并检查监测页面有没有异常；
4. 复核几个风险点的 Bow-tie 左侧评估，看看预防屏障够不够牢。

需要先说明：**第 4 件事在当前界面里没有独立入口**。`RiskPointEditor.vue` 和报告生成模块都在代码库里，但没有挂到主导航上。老张这一站会用"组件能力"的方式验证，而不是假装界面上有一个"风险管控清单"页面。

---

## 10.2 时序图：用户的一次点击背后发生了什么

### 第一站：打开工作台，导入数据

```
老张打开浏览器，访问 http://localhost:5173
  → Vite 开发服务器返回 Vue 应用
  → src/main.js 创建应用、注册 Pinia，挂载到 #app
  → 路由进入 src/views/WorkbenchPage.vue
  → 后端 Node.js 已在 3030 端口启动（scripts/dev-all.js 同时拉起前后端）
  → 工作台加载 WorkbenchNavigation、WorkbenchHeader、RiskCockpitPanel 等组件
  → overview store 请求 /api/workbench/overview，拿到事故分组统计

老张点击左侧导航「分析 → 高级工具 → 数据导入」
  → AdvancedToolsWorkspace.vue 按需 import DataImportPanel.vue
  → 老张选择 accidents.xlsx
  → DataImportPanel.vue 动态 import('xlsx')，读取第一个工作表
  → XLSX.utils.sheet_to_json(worksheet)
  → workspaceImport.importAccidents(rows, fileName)
  → POST /api/accidents/import
      body: { items: rows, sourceName: fileName }
  → server/routes/accidents.js 调用 database.saveAccidents
      → 按 external_id upsert（存在则更新，不存在则插入）
      → 返回 { imported, updated, skipped }
  → 工作台刷新 overview，气泡图和事故列表出现新数据
```

这里没有 `visData.parseExcel`，也没有前端直接把数据写进 SQLite。前端只负责"把 Excel 读成 JSON"，入库和去重都由 Node 服务完成。

### 第二站：选择事故，启动分析

```
老张在总览页点击气泡"爆炸事故"
  → WorkbenchPage.selectType('爆炸事故')
  → overview.selectAccidentType(type)
  → 切到「事故检索」视图，AccidentListPanel 列出该类型事故

老张点击"2019·某反应釜爆炸事故"
  → WorkbenchPage.selectAccident(accidentId)
  → overview.selectAccident(accidentId)
  → resultOpen = true，右侧 WorkbenchResultDrawer 打开
  → analysis.analyzeAccident(accidentId)
      → POST /api/workbench/analysis  { accidentId }
      → 服务端命中缓存则直接返回 ready/base_ready
      → 未命中则创建基础分析任务，返回 202 { status: 'pending', jobId }
      → analysis store 轮询 GET /api/workbench/analysis/:accidentId/status
      → 基础包先到就先渲染；深度校验（Python）完成后再整体替换
```

`analysis.analyzeAccident` 有一个重要的兜底：如果后端完全连不上，而调用方传了 `fallbackAccident`，它会用本地数据生成一个 `source: 'local-fallback'` 的分析包。界面会明确标注这是降级结果，报告导出按钮也会被禁用。

### 第三站：查看分析包 —— 四个标签页

右侧抽屉 [`src/components/WorkbenchResultDrawer.vue`](../../src/components/WorkbenchResultDrawer.vue) 有四个标签页，它们读取的是同一个 `bundle`：

```
bundle
  ├── analysis    → 「事故分析」
  ├── warning     → 「监测预警」
  ├── trace       → 「事故溯源」
  ├── prediction  → 「后果预测」
  └── occurrenceRisk（在「后果预测」页里单独展示）
```

#### 3.1 事故分析

```
WorkbenchResultDrawer 默认停在「事故分析」
  → 显示：
    - severityIndex / riskScore（严重程度指数）
    - riskLevel（风险等级）
    - keyFactors（关键因素列表）
    - ccpsAssessment（CCPS 四级后果分级，0-100 分）
    - matrixPosition（CCPS LOPA 5×5 风险矩阵定位）
    - evidence（来源字段、原文、sourceRef）
```

这里的 `ccpsAssessment` 和 `matrixPosition` 来自 [`shared/services/riskAssessment.js`](../../shared/services/riskAssessment.js)，由服务端在 `analysisBundle.js` 里组装。界面上每个结论都带"依据"脚注，避免把评分当成没有出处的数字。

#### 3.2 事故溯源

```
老张切到「事故溯源」
  → 显示 trace.method 的中文说明
  → 顶部固定提示："当前为关联与排序结果，不解释为事故发生概率。"
  → AccimapWaterfall 展示六层致因分布
  → 相似案例列表：案例 ID、名称、排序分数
  → topDirectCauses：直接原因节点
```

`trace` 由 [`server/services/workbench/traceEngine.js`](../../server/services/workbench/traceEngine.js) 生成：

```javascript
const retrieval = await retrieveSimilarCases(accident, accidents, {
  runPythonService: options.runPythonService,
  limit: options.similarLimit || 8
})

let nodes = mappedAccimapNodes(accident)
let method = 'accimap-statistical'
let status = 'research'

const qualifiedModel = options.modelRegistry?.resolveForRelease?.('trace') || null
if (qualifiedModel && typeof options.runBnRanking === 'function') {
  const ranked = await options.runBnRanking({ accident, evidence, nodes })
  // ... 用 BN 后验排名重排节点
  method = 'bn-posterior-ranking'
  status = 'qualified'
} else {
  limitations.push('没有通过验证且具备可追溯 CPD 的 BN 模型，当前仅展示 AcciMap 统计关联。')
}
```

**信任门控**是这里的关键：没有合格模型时，系统不会假装做了 BN 推理，而是明确退回"AcciMap 统计关联"，并把原因写进 `limitations`。

#### 3.3 后果预测

```
老张切到「后果预测」
  → 按事故类型列出：
    - 历史样本数
    - empiricalShare（历史经验占比）
    - shareInterval（Wilson 区间）
    - observedOutcomes（死亡/受伤/事故等级分布）
    - typicalCases（典型相似案例）
  → 下方单独展示 occurrenceRisk：
    - status = 'disabled' 时，列出缺少的数据项
    - 仅当正常运行样本、暴露时长、工况、报警、检维修、未遂事件和时间窗都齐备时，才给出泊松暴露率研究估计
```

后果预测不是 API 581，也不输出"设备未来事故概率"。它做的是：检索相似案例 → 按事故类型分组 → 统计经验占比和 Wilson 区间。代码在 [`server/services/workbench/consequencePredictionEngine.js`](../../server/services/workbench/consequencePredictionEngine.js)。

`occurrenceRiskEngine.js` 需要正常运行时数据、暴露量和统计窗口。数据不满足时直接返回 `disabled` 且 `probability = null`。数据齐备时，才用观察期内事件计数和暴露时长计算泊松过程概率，并标明这是未校准的研究估计。历史事故案例库不会被拿来充当分母。

### 第四站：监测预警

```
老张点击左侧导航「监测与特气 → 监测预警」
  → MonitoringWarningPanel.vue 挂载
  → workbenchTelemetry.loadCapabilities()
      → GET /api/workbench/telemetry/capabilities
  → 默认场景 normal
  → refreshSnapshot({ sourceType: 'simulation', scenarioId: 'normal', tick: 0 })
      → GET /api/workbench/telemetry/snapshot?...
      → simulationProvider 生成三个测点的固定种子数据
      → 真实 OPC UA / Modbus / MQTT 仅在配置端点后连接，默认保持断开
      → warningEngine 评估阈值事件/数据质量事件
      → 返回 { snapshot, warnings, transitions, limitations }

老张把场景切到「工况突变」
  → store.selectScenario('step-change')
  → tick 0~4 正常；tick 5 起数值乘以 1.38
  → 温度越过 75℃ 阈值，status 变成 warning
  → warningEngine 生成 threshold 事件
  → 老张点击「确认预警」
      → POST /api/workbench/warnings/:id/ack
      → 服务端记录确认人和时间
```

老张注意到面板上有一行字："当前为固定种子仿真数据，不代表现场观测或实时设备状态。" 他知道这是演示链路，不会把它当成真实工厂读数。

### 第五站：Bow-tie 风险点 —— 当前是"可运行的能力"，不是"现成的页面"

```
老张想复核风险点，但主导航里没有"风险管控清单"
  → 代码库中仍保留：
    - RiskPointEditor.vue（表单 + Bow-tie 左侧实时预览）
    - /api/risk-points（GET/POST/PUT/DELETE）
    - riskControlReport.js（按残余风险颜色分组生成 Word）
  → 但 RiskPointEditor.vue 当前没有被任何视图 import
  → 因此正确说法是："能力已实现，尚未挂载入口"
```

如果要把这条链路接回来，最小改动是：在一个新的风险点页面里挂载 `RiskPointEditor`，列表数据走 `fetchRiskPoints()`，对每条记录调用 `calculateRiskPoint()` / `calculateBowtieLeftModel()`，导出走 `downloadRiskControlReport()`。本章不把这条"待接入"链路写成用户已经能点到的功能。

### 第六站：AI 配置 —— 可选增强

```
老张打开「高级工具 → AI 配置」
  → AiSettingsPanel.vue
  → aiSettings.load() → GET /api/ai/config（不返回明文密钥）
  → 填写 baseUrl / model / apiKey
  → 保存：PUT /api/ai/config
      → 密钥留空表示保留旧值
  → 可以新增多个 Provider Profile，并逐个测试连通性

注意：
  → 工作台的四个结果标签页不调用 LLM
  → /api/ai/trace、/api/ai/predict、/api/ai/solution 仍保留
  → 前端封装 traceByAi 等函数存在，但当前没有组件调用
  → LLM 不可用时，服务端返回结构完整的 fallback 结果
```

老张把 AI 当作"写材料时的辅助"，而不是分析结论的来源。这是当前版本的真实定位。

---

## 10.3 数据流全景图

| 用户操作 | 前端入口 | 后端路由 / 服务 | Python | 输出位置 |
|---------|---------|----------------|--------|---------|
| 导入 Excel | `AdvancedToolsWorkspace` → `DataImportPanel` → `workspaceImport` | `POST /api/accidents/import` → `saveAccidents` | 无 | 总览气泡图 / 事故列表 |
| 查看总览 | `WorkbenchPage` → `workbenchOverview.loadOverview` | `GET /api/workbench/overview` | 无 | `RiskCockpitPanel` / `BubbleAggregateCanvas` |
| 选择事故 | `AccidentListPanel` → `WorkbenchPage.selectAccident` | `POST /api/workbench/analysis` + 轮询 `status` | 可选（深度校验） | `WorkbenchResultDrawer` |
| 事故分析 | `WorkbenchResultDrawer`（analysis） | `analysisBundle.js` + `riskAssessment.js` | 无 | CCPS 分级 / 风险矩阵 / 证据 |
| 事故溯源 | `WorkbenchResultDrawer`（trace） + `SelectedAccidentCausalGraph` | `traceEngine.js` → `causalGraph.js` / `retrievalService.js` | 可选（BN 排名、SBERT） | 六层瀑布 / 相似案例 / 因果图 |
| 监测预警 | `MonitoringWarningPanel` → `workbenchTelemetry` | `GET /api/workbench/telemetry/snapshot` → `simulationProvider` + `warningEngine` | 无 | 测点卡片 / 预警事件 |
| 确认预警 | `MonitoringWarningPanel` → `acknowledge` | `POST /api/workbench/warnings/:id/ack` | 无 | 事件状态更新 |
| 后果预测 | `WorkbenchResultDrawer`（prediction） | `consequencePredictionEngine.js` | 可选（SBERT 检索） | 经验占比 / Wilson 区间 / 典型案例 |
| 发生可能性 | `WorkbenchResultDrawer`（prediction 页） | `occurrenceRiskEngine.js` | 无 | 缺数据时 `disabled`；齐备时给出未校准泊松估计 |
| 导出报告 | `WorkbenchPage.exportReport` | `POST /api/workbench/report/docx` → `reportExport.js` | 无 | `.docx` 文件 |
| 调查报告 | `AccidentCurationPanel` | `POST /api/accidents/:id/investigation-report` → `investigationReport.js` | 无 | `.docx` 或 `.pdf` |
| 风险趋势 | 无界面入口 | `POST /api/trend/forecast` | `trend_service.py` | 暂无渲染位置 |
| GNN 训练 | `AdvancedToolsWorkspace` → `GnnTrainingPanel` | `POST /api/gnn/train` → `applicationRuntime.startGnnTraining` | `gnn_train_bridge.py` | GNN 管理面板 |
| AI 配置 | `AiSettingsPanel` → `aiSettings` | `GET/PUT /api/ai/config` | 无（外部 LLM） | 配置保存结果 |
| 风险点编辑 | `RiskPointEditor.vue`（未挂载） | `/api/risk-points` | 无 | 组件预览 |
| 风险控制报告 | `riskControlReport.js`（未挂载） | 无 | 无 | `.docx` 文件 |

---

## 10.4 降级策略总结 —— 哪些是"双保险"，哪些只是"工具"

前几章反复出现一个模式：Python 不可用时，Node 或前端仍能给出结果。但不同模块的降级程度差别很大，必须分开说：

| 模块 | 首选实现 | 降级实现 | 触发条件 | 降级后的结果性质 |
|------|---------|---------|---------|----------------|
| **BN 推理** | Python `bn_service.py`（pgmpy） | `shared/services/accimapInference.js` 启发式后验 | Python 缺失/超时 | 统计近似，`status: 'research'` |
| **BN 排名门控** | 合格模型 + BN 后验排名 | AcciMap 统计关联 | 无合格模型 | 明确写入 `limitations` |
| **语义检索** | BM25 + SBERT + 结构化特征 | BM25 + 结构化特征（权重重归一化） | SBERT 不可用 | `method: 'bm25+structured'`，仍可用 |
| **因果推断** | Python `causal_service.py` | 服务端/前端本地实现 | Python 缺失/超时 | 近似结果，需复核 |
| **趋势预测** | `trend_service.py`（HW + ARIMA） | 样本 < 8 时退化为 SMA；服务失败时前端返回空结果 | 样本不足/服务失败 | 明确标记 `sma_fallback` 或 `fallback` |
| **GNN 训练** | PyG 训练流水线 | `status: blocked` + 缺失依赖列表 | PyTorch/PyG 缺失 | 不产生模型，不伪造指标 |
| **LLM 文本** | 新 Provider 适配层 | 旧 `/responses` 直连 → 本地结构化 fallback | 未配置/网络失败/解析失败 | `source: 'fallback'` |
| **工作台分析** | 服务端完整 bundle | `source: 'local-fallback'` 本地包 | 后端不可达 | 界面标注降级，禁用报告导出 |
| **监测数据** | 真实遥测 adapter | 明确标识的仿真快照 | adapter 未接入 | 固定种子仿真，不可当现场数据 |

**结论**：S4J 的"离线可用"不是一句口号，而是分层的。核心分析（事故档案、AcciMap 关联、后果经验分布）不需要 Python；精确概率、语义向量、趋势预测、GNN 训练则需要 Python 或外部服务。降级时系统必须**说清楚自己降到了哪一层**，而不是用默认值把结果伪装成同等可信。

---

## 10.5 报告生成 —— 当前真正能导出的是什么

### 工作台分析报告（已接入）

在 `WorkbenchPage.vue` 里，老张点击结果抽屉的"导出报告"：

```javascript
async function exportReport() {
  const bundle = analysis.bundle
  if (!bundle || bundle.meta?.source === 'local-fallback') return
  const blob = await downloadWorkbenchReport({
    accidentId: bundle.accident.id,
    datasetSignature: bundle.meta.datasetSignature,
    algorithmVersion: bundle.meta.algorithmVersion
  })
  // 触发浏览器下载 S4J_事故安全分析报告_<id>.docx
}
```

服务端路由是 `POST /api/workbench/report/docx`，生成逻辑在 [`server/services/workbench/reportExport.js`](../../server/services/workbench/reportExport.js) 的 `createWorkbenchReportDocx(bundle)`。报告内容来自当前分析包，包括事故摘要、风险分级、AcciMap 分层、相似案例等。

两个细节值得注意：

1. **本地降级包不能导出**。`bundle.meta.source === 'local-fallback'` 时函数直接返回，避免把降级结果做成正式报告。
2. **报告绑定数据签名和算法版本**。请求里带 `datasetSignature` 和 `algorithmVersion`，避免"用旧数据生成的报告配新结论"。

### 风险控制报告与竞赛评分（模块存在，但未接入）

- [`src/services/riskControlReport.js`](../../src/services/riskControlReport.js) 的 `generateRiskControlReport()` / `downloadRiskControlReport()` 能按残余风险颜色分组生成 Word 表格，但当前没有组件调用。
- [`src/services/demoWorkflow.js`](../../src/services/demoWorkflow.js) 提供 `buildRiskDimensions`、`rankAccidentsByRisk`、`buildIntegratedRiskAssessment` 等离线分析函数，目前只有单元测试在调用，没有接入界面。

这两块可以看作"已经写好的工具箱"，而不是"用户已经能点到的功能"。如果要在答辩或演示中展示，需要先接入一个页面或脚本入口，并说明它们是离线/研究用途。

---

## 10.6 写给小白的一句话总结

回到第 1 章的那个比喻：

> **S4J 是一家餐厅。**

- **前端（Vue + S4j 组件）** 是大堂——导航、气泡图、事故列表、结果抽屉，负责把"菜"端到你面前。
- **Node 后端** 是传菜员兼账房——接单、调度分析任务、缓存结果、校验权限、登记证据，手里的小账本（SQLite）记着事故档案、模型版本和操作审计。
- **Python 算法引擎** 是后厨团队——pgmpy 做精确概率，SBERT 做语义检索，statsmodels 做趋势，PyG 做图训练。它们不在时，餐厅仍能开张，只是菜单会变短。
- **监测 Provider** 是门口的仪表——当前摆的是"仿真仪表"，读数可复现但不代表现场；真实仪表接口已经预留。
- **LLM** 是外聘的文案顾问——能帮你把结论写得更顺，但不参与核心计算，请不到也不影响开饭。

**你不需要懂每一行代码。** 你只需要知道：点开一起事故，系统会先给出基础分析包，再异步做深度校验；溯源的排序分不是事故概率；后果预测是历史经验分布；监测页面当前是仿真数据；AI 是可选增强。

**这就是当前版本的 S4J：能力有边界，结论有出处，降级有标注。**

---

*恭喜你读完了全部 10 章。如果你是从头读到这里的，你应该已经理解了每个模块"做什么、在哪做、什么时候会降级"。如果还有某个细节想深挖，回到对应章节，或者直接在代码库里找到引用的文件，跟着注释一步步走。*
