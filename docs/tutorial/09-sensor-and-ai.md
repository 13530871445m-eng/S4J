# 第9章：监测数据与 AI —— 实时数据链路与外部模型

> **本章目标**：理解 S4J 的两条"外部输入"链路。第一条是监测数据：仿真遥测如何从服务端生成快照、触发预警、落到界面；第二条是 AI/LLM：配置怎么保存、请求怎么发出去、不可用时系统如何退回本地结果。

---

## 9.1 监测数据 —— 从快照到预警

### 白话比喻

前面几章的分析都建立在"历史事故档案"上。档案告诉你过去发生过什么，但回答不了"现在设备怎么样"。

监测数据就是系统的"仪表盘"：
- 温度测点盯着关键设备
- 压力测点盯着承压部件
- 可燃气体测点盯着泄漏风险

读数进入系统后，要经过三步加工：**校验格式 → 判断阈值/数据质量 → 生成可追踪的预警事件**。只把数字显示在屏幕上是不够的，安全系统必须留下"什么时候、哪个测点、触发了什么规则、谁确认过"的记录。

### 当前边界（先看这里）

S4J 第一阶段**只启用仿真遥测**，这一点在代码里是硬约束，不是文案修饰：

- [`server/routes/workbench.js`](../../server/routes/workbench.js) 默认注册 `simulation` provider 和 `real` provider。
- [`server/services/workbench/telemetry/realProvider.js`](../../server/services/workbench/telemetry/realProvider.js) 在没有真实 adapter 时，`getCapabilities()` 返回 `available: false`，`readSnapshot()` 直接抛出"真实遥测不可用"。
- `realProvider` 声明的传输方式包括 `mqtt`、`http`、`database`、`file-replay`，但**只是预留接口**，当前没有连接任何现场设备。

每次仿真快照都会附带一条限制说明：

```
当前为固定种子仿真数据，不代表现场观测或实时设备状态。
```

这句话会随接口返回，前端也会展示。**不要把仿真曲线当成现场数据**。

### 数据流全景

```
MonitoringWarningPanel.vue
  ↓ 用户选择场景 / 播放 / 暂停
workbenchTelemetry store
  ↓ selectScenario / advanceSimulation
workbenchApi.js
  ↓ GET /api/workbench/telemetry/snapshot?sourceType=simulation&scenarioId=...&tick=...
server/routes/workbench.js
  ↓ provider.readSnapshot()
simulationProvider.js
  ↓ validateTelemetrySnapshot()
warningEngine.evaluateWarningEvents()
  ↓ 阈值规则 + 数据质量规则 → 事件/状态迁移
telemetryRepository / warning events 表
  ↓
返回 { snapshot, warnings, transitions, limitations }
```

### 前端：场景驱动的仿真控制

监测面板是 [`src/components/workbench/MonitoringWarningPanel.vue`](../../src/components/workbench/MonitoringWarningPanel.vue)，它本身不生成数据，只负责展示和发出动作。真正的状态在 [`src/stores/workbenchTelemetry.js`](../../src/stores/workbenchTelemetry.js)：

```javascript
// src/stores/workbenchTelemetry.js（核心动作）
async function selectScenario(scenarioId) {
  const nextScenarioId = String(scenarioId || 'normal')
  stopPlayback('stopped')
  selectedScenarioId.value = nextScenarioId
  simulationTick.value = 0
  warnings.value = []
  transitions.value = []

  const result = await refreshSnapshot({
    sourceType: 'simulation',
    scenarioId: nextScenarioId,
    tick: 0
  })
  await Promise.all([
    loadHistory({ scenarioId: nextScenarioId }),
    loadWarnings({ scenarioId: nextScenarioId })
  ])
  return result
}

async function advanceSimulation() {
  if (advanceInFlight) return null
  advanceInFlight = true
  const scenarioId = selectedScenarioId.value || 'normal'
  const nextTick = simulationTick.value + 1
  try {
    const result = await refreshSnapshot({ sourceType: 'simulation', scenarioId, tick: nextTick })
    await Promise.all([
      loadHistory({ scenarioId }),
      loadWarnings({ scenarioId })
    ])
    return result
  } finally {
    advanceInFlight = false
  }
}
```

`playSimulation()` 只是在 `advanceSimulation()` 外面套了一个每秒执行一次的定时器，并用 `playbackState`（`playing` / `paused` / `stopped`）控制按钮状态。`advanceInFlight` 防止上一次请求还没回来就发下一次，避免时间轴跳帧。

面板通过 props / emits 与 store 解耦，核心交互是：

- `scenario-change` → `selectScenario`
- `simulation-play` / `simulation-pause` → `playSimulation` / `pauseSimulation`
- `acknowledge` → `acknowledge(eventId)`

### 服务端：固定种子的仿真 Provider

[`server/services/workbench/telemetry/scenarioCatalog.js`](../../server/services/workbench/telemetry/scenarioCatalog.js) 定义了五个场景和三个测点：

| 场景 ID | 含义 | 行为 |
|---------|------|------|
| `normal` | 正常工况 | 信号在基线附近稳定波动 |
| `slow-degradation` | 缓慢劣化 | 每个 tick 放大 4% |
| `step-change` | 工况突变 | 第 5 个 tick 起乘以 1.38 |
| `sensor-fault` | 传感器故障 | 第 3 个 tick 起首个测点 `status: unknown` / `quality: invalid` |
| `data-interruption` | 数据中断 | 第 5 个 tick 起返回 `quality: stale` 且 `signals: []` |

测点定义里除了名称、基线、单位和阈值，还有 `candidateNodes`——把测点关联到 AcciMap 原因节点（例如温度 → `accimap:30`），并显式标注 `mappingMethod: 'telemetry-signal-candidate'`、`validationStatus: 'research'`。这说明它是"候选映射"，不是已经验证的因果结论。

仿真值的生成逻辑在 [`server/services/workbench/telemetry/simulationProvider.js`](../../server/services/workbench/telemetry/simulationProvider.js)：

```javascript
const random = createSeededRandom(hashSeed(`${seed}:${scenarioId}:${tick}`))
const factor = scenarioFactor(scenarioId, tick)
const jitter = (random() - 0.5) * 0.04
const value = definition.baseline * factor * (1 + jitter)

return {
  id: definition.id,
  name: definition.name,
  value,
  unit: definition.unit,
  threshold: definition.threshold,
  thresholdSource: SIMULATION_THRESHOLD_SOURCE,
  status: signalStatus(value, definition.threshold),
  quality: fault ? 'invalid' : 'good',
  candidateNodes: definition.candidateNodes || []
}
```

**固定种子**（默认 `20260713`）意味着同一个场景 + 同一个 tick 永远得到同一组数值。这不是为了"看起来随机"，而是为了让演示、测试和截图可以复现。

### 预警引擎：阈值规则 + 数据质量规则

预警不是前端比较一下大小，而是服务端的 [`server/services/workbench/warningEngine.js`](../../server/services/workbench/warningEngine.js)：

```javascript
export function evaluateWarningEvents(snapshot, { previousEvents = [], accidents = [] } = {}) {
  const normalizedSnapshot = validateTelemetrySnapshot(snapshot)
  const previous = (Array.isArray(previousEvents) ? previousEvents : []).map(normalizePreviousEvent)

  const thresholdSignals = normalizedSnapshot.signals.filter(
    (signal) => signal.status === 'warning' || signal.status === 'alarm'
  )
  const dataQualitySignals = normalizedSnapshot.signals.filter(
    (signal) => signal.status === 'unknown' || signal.quality === 'invalid'
  )

  const hasDataQualityIssue =
    normalizedSnapshot.quality === 'stale' ||
    normalizedSnapshot.quality === 'invalid' ||
    dataQualitySignals.length > 0

  // ... 分别生成 threshold / data-quality 两类事件
}
```

它做三件关键的事：

1. **事件去重与延续**：用 `eventKey = providerId + ruleId + signalIds` 识别"同一件事"，同一个事件不会每 tick 新增一条，而是更新 `lastSeenAt`。
2. **状态迁移**：事件在 `active` 和 `recovered` 之间切换，迁移结果放在 `transitions` 里返回。
3. **数据质量单独成事件**：传感器故障或数据中断不会被当成"读数正常"，而是生成 `data-quality` 事件，避免"没数据 = 没问题"的误判。

事件还会带上 `candidateNodes` 和当时的快照摘要，便于后续追溯。前端点击"确认预警"会调用：

```
POST /api/workbench/warnings/:id/ack
```

确认人和确认时间由服务端写入，前端不能伪造。

### 一个例子

假设选择 `step-change` 场景：

1. `tick 0~4`：三个测点都在阈值以下，预警列表为空。
2. `tick 5`：`scenarioFactor` 返回 1.38，温度从 58℃ 附近升到约 80℃，超过 75℃ 阈值，`status` 变成 `warning`。
3. `warningEngine` 生成一条 `threshold` 事件，`severity: warning`，`candidateNodes` 指向 `accimap:30`。
4. 前端 `MonitoringWarningPanel` 显示事件、测点、触发时间和候选节点；用户点击"确认预警"后，事件状态更新为已确认。
5. 如果同时出现 `quality: invalid` 的测点，还会多出一条 `data-quality` 事件——两类问题分开追踪。

### 监测数据与 BN 的关系

`shared/services/accimapInference.js` 里仍保留 `buildSensorEvidenceFromPayload`，它把 `{ temperature, pressure, gasLeak, smoke }` 翻译成 BN 的传感器证据：

```javascript
export const buildSensorEvidenceFromPayload = (payload = {}) => {
  const temperature = Number(payload.temperature ?? payload.temp ?? payload['温度'])
  const pressure = Number(payload.pressure ?? payload['压力'])
  const gasLeak = Boolean(payload.gasLeak ?? payload.materialLeak ?? payload['可燃气体泄漏'])
  const smoke = Boolean(payload.smoke ?? payload.fireAlarm)

  const causeNums = []
  if (Number.isFinite(temperature) && temperature >= 120) causeNums.push(30, 29)
  if (Number.isFinite(pressure) && pressure >= 2) causeNums.push(30, 28)
  if (gasLeak) causeNums.push(27)
  if (smoke) causeNums.push(23, 28)

  return {
    temperatureHigh: Number.isFinite(temperature) && temperature >= 120,
    pressureHigh: Number.isFinite(pressure) && pressure >= 2,
    materialLeak: gasLeak,
    smokeAlert: smoke,
    causeNums: uniqueNumbers(causeNums)
  }
}
```

但要明确：**当前工作台的监测面板不会自动把快照送进 BN 推理**。`/api/bn/inference` 接受调用方传入的 `sensorEvidence`；而监测快照只通过 `candidateNodes` 标注"这个测点和哪些原因节点相关"。两者是两条独立链路，不要把它们描述成已经自动闭环。

---

## 9.2 AI / LLM —— 外部模型与本地兜底

### 白话比喻

LLM 像一位"外聘专家"：它能把 BN 结果、相似案例、风险评分翻译成自然语言，也能按指定 JSON 结构输出结论。但外聘专家有两个问题——**要配置**（API Key、模型名、接口地址），**可能联系不上**（网络故障、额度耗尽、服务宕机）。

所以 S4J 的原则是：**AI 是增强项，不是依赖项**。LLM 不可用时，所有核心分析仍然能给出本地统计结果。

### 9.2.1 配置面板

AI 配置在“高级工具 → AI 配置”里，对应 [`src/components/AiSettingsPanel.vue`](../../src/components/AiSettingsPanel.vue) 和 [`src/stores/aiSettings.js`](../../src/stores/aiSettings.js)。

配置分两层：

- **默认配置**：`provider`、`baseUrl`、`model`、`reasoningEffort`、`apiKey`。
- **Provider Profiles**：可以保存多个服务商配置，支持启用/停用、测试连通性、单独设置密钥。

密钥的处理规则是：**读取接口不返回明文，保存时留空表示保留旧密钥**。

```javascript
// AiSettingsPanel.vue（保存逻辑节选）
const payload = {
  provider: form.provider.trim(),
  baseUrl: form.baseUrl.trim(),
  model: form.model.trim(),
  reasoningEffort: form.reasoningEffort
}
if (form.apiKey.trim()) {
  payload.apiKey = form.apiKey.trim()
}
await store.save(payload)
```

对应的服务端接口是 `GET/PUT /api/ai/config`，路由在 [`server/routes/core.js`](../../server/routes/core.js)，存储落在 SQLite。读取时调用 `getAiConfig(false)`，`false` 表示不回传明文密钥。

### 9.2.2 新链路：Agent Provider 适配层

Agent 工作台（[`src/components/agent/AgentWorkspace.vue`](../../src/components/agent/AgentWorkspace.vue)）走的是新的 Provider 适配层，目录在 [`server/services/agent/provider/`](../../server/services/agent/provider/)：

| 文件 | 用途 |
|------|------|
| `openaiChatCompletions.js` | OpenAI `/chat/completions`，支持流式 SSE 和工具调用 |
| `openaiResponses.js` | OpenAI Responses API |
| `openaiCompatible.js` | 兼容其他 OpenAI 风格接口 |
| `ollama.js` | 本地 Ollama |
| `mock.js` | 测试用假 Provider |
| `legacyLlmFacade.js` | 把旧的"纯文本 LLM"调用接到新适配层 |

适配器的统一形态是 `createResponse({ messages, tools, signal })`，返回一个可迭代对象，由 `normalize.js` 收集成文本或工具调用。`legacyLlmFacade` 的作用是：**新 Provider 层可用就用新层；不可用就返回 `null`，再由调用方回退到旧直连或本地逻辑**。

```javascript
// server/services/agent/provider/legacyLlmFacade.js（节选）
export async function callLegacyLlm({ systemPrompt, userPrompt, providerResolver } = {}) {
  if (typeof providerResolver !== 'function') return null

  let provider
  try {
    provider = providerResolver()
  } catch (error) {
    return null
  }
  if (!provider || typeof provider.createResponse !== 'function') return null

  const iterable = provider.createResponse({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    tools: []
  })

  const collected = await collectProviderResponse(iterable)
  if (collected.error) throw new Error(collected.error.message || 'LLM request failed')
  return collected.text || null
}
```

这里有一个重要的安全设计：`legacyLlmFacade` **不向外泄露 Authorization header、上游完整错误体或密钥**，只把清洗后的错误信息抛给上层。

### 9.2.3 旧链路：/api/ai/* 三个文本接口

[`server/routes/core.js`](../../server/routes/core.js) 仍然保留三个接口：

| 接口 | 用途 | 服务端函数 |
|------|------|-----------|
| `POST /api/ai/trace` | 生成溯源解释 | `createTraceAiResponse` |
| `POST /api/ai/predict` | 生成预测建议 | `createPredictAiResponse` |
| `POST /api/ai/solution` | 生成整改方案 | `createSolutionAiResponse` |

这些函数定义在 [`server/applicationRuntime.js`](../../server/applicationRuntime.js)。它们的共同结构是：

```javascript
async function createTraceAiResponse(body) {
  const accidents = getAllAccidents()
  const accident = accidents.find((item) =>
    String(item.id) === String(body.accidentId) ||
    normalizeText(item.事故名称) === normalizeText(body.accidentName)
  )

  const fallback = {
    source: 'fallback',
    mode: 'trace',
    matched: Boolean(accident),
    summary: accident
      ? `${accident.事故名称}。该溯源结果基于本地事故数据集自动生成。`
      : '未找到完全匹配的事故，已返回通用溯源模板。',
    causes: accident ? normalizeCauseRecords(accident) : [],
    evidence: accident ? [
      { field: '直接原因', value: accident.直接原因 || '未提供' },
      { field: '间接原因', value: accident.间接原因 || '未提供' },
      { field: '工艺设备', value: accident.工艺设备 || '未提供' }
    ] : [],
    recommendations: [
      '结合完整事故链路，复核直接原因与间接原因是否一致。',
      '复查运行阶段、设备防护与应急处置准备情况。',
      '参考相似历史事故，确认当前溯源是否遗漏系统层原因。'
    ]
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical safety analysis assistant. Respond with JSON only.',
      userPrompt: JSON.stringify({
        task: 'trace',
        query: body.accidentName || body.accidentId || '',
        accident: accident || null,
        localTraceData: body.traceData || null
      })
    })
    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) return fallback
    return {
      ...fallback,
      source: 'llm',
      summary: parsed.summary || fallback.summary,
      rootCauses: Array.isArray(parsed.rootCauses) ? parsed.rootCauses : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations
    }
  } catch (error) {
    return { ...fallback, error: error.message }
  }
}
```

注意 `fallback` 不是"报错提示"，而是一份**结构完整、可继续使用**的结果：有摘要、有原因、有证据字段、有建议，只是来源标记为 `fallback`。LLM 返回的 JSON 解析失败时，也退回这份结果，而不是把半截文本塞给界面。

`callResponsesApi` 的回退顺序是两级：

1. 先尝试新 Provider 适配层（`legacyProviderResolver` → `callLegacyLlm`）。
2. 新层拿不到文本时，再读旧配置：如果 `apiKey` 和 `model` 都存在，就直连 `${baseUrl}/responses`。
3. 两者都不可用，返回 `null`，调用方使用 `fallback`。

前端的 `traceByAi` / `predictByAi` / `generateSolutionByAi` 封装仍存在于 [`src/services/backendApi.js`](../../src/services/backendApi.js)，但当前工作台没有组件调用它们——工作台的四个结果标签页不依赖 LLM。这一点在阅读代码时很容易误解，需要特别留意。

### 9.2.4 本地解释兜底

除了服务端 fallback，`shared/services/accimapInference.js` 的启发式推理本身就会返回 `explanations`：

```javascript
explanations: [
  'AcciMap 保留为六层系统致因骨架，BN 结果回挂到层级与原因节点上。',
  sensorPayload.causeNums.length > 0
    ? '监测证据已转化为设备/工艺相关节点的补充证据。'
    : '当前结果主要基于历史事故样本与 AcciMap 原因记录推断。'
]
```

这两句话的价值在于：**它们不依赖外部服务，零延迟、可复现，并且准确描述结果来源**。它们不会假装是 LLM 写的深度分析。

### 一个小例子

**场景**：用户完成一次溯源，想看 AI 能否补充解释。

1. 如果配置了可用 Provider：`POST /api/ai/trace` → 新 Provider 适配层返回 JSON → `source: 'llm'`，界面得到更自然的摘要和建议。
2. 如果新层不可用，但旧配置里有完整的 `apiKey` + `model`：`callResponsesApi` 直连 `${baseUrl}/responses`。
3. 如果两级都不可用：`callResponsesApi` 返回 `null`，函数返回 `fallback`，`source: 'fallback'`。
4. 如果 LLM 返回了无法解析的文本：`parseJsonLoose` 返回 `null`，同样返回 `fallback`。
5. 如果 LLM 请求抛错：`catch` 块返回 `{ ...fallback, error: message }`，界面仍能展示本地结论，同时知道"外部模型这次没成功"。

几条失败路径都落在同一份本地结果上，这就是"AI 是增强项，不是依赖项"的具体实现。

---

## 9.3 小结

| 模块 | 比喻 | 解决什么问题 | 核心文件 | 当前状态 |
|------|------|-------------|---------|---------|
| **仿真遥测** | 可复现的仪表盘 | 演示/测试实时数据链路 | `server/services/workbench/telemetry/simulationProvider.js` | 已接入工作台监测面板 |
| **真实遥测** | 预留的现场接口 | 未来接入 MQTT/HTTP/数据库/回放 | `server/services/workbench/telemetry/realProvider.js` | 适配器为空，返回不可用 |
| **预警引擎** | 规则哨兵 | 阈值事件 + 数据质量事件 + 状态迁移 | `server/services/workbench/warningEngine.js` | 已接入 |
| **监测 Store** | 中央调度台 | 场景、时间轴、播放/暂停、确认预警 | `src/stores/workbenchTelemetry.js` | 已接入 |
| **传感器→BN** | 可选的证据翻译器 | 把温度/压力/泄漏转成原因节点证据 | `shared/services/accimapInference.js` | 函数可用，但监测面板未自动串联 |
| **AI 配置** | 外聘专家登记表 | 保存 provider/model/密钥 | `src/components/AiSettingsPanel.vue` + `server/routes/core.js` | 已接入高级工具 |
| **Agent Provider** | 统一的外呼总机 | 适配 OpenAI/Ollama/兼容接口 | `server/services/agent/provider/` | Agent 工作台使用 |
| **本地兜底** | 标准答案手册 | LLM 不可用时仍能返回结构化结果 | `server/applicationRuntime.js` + `shared/services/accimapInference.js` | 已实现 |

监测链路让系统能回答"现在怎么样"，但它目前展示的是明确标注的仿真数据；AI 链路让系统能"把结论说得更像人话"，但核心分析不依赖它。两条链路都遵循同一个原则：**能力可以预留，结论必须标注来源**。

**下一章**，我们把前面 9 章串成一条完整的使用路径：打开工作台、导入数据、选择事故、查看分析、追溯原因、预测后果、观察监测。
