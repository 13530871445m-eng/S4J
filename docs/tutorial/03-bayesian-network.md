# 第3章：贝叶斯网络（BN）—— 最强大脑

> **本章目标**：理解 S4J 最核心的推理引擎——贝叶斯网络（Bayesian Network，简称 BN）。读完这一章，你会知道系统是如何像医生问诊一样，根据已有的事故症状（证据）推断出最可能的原因，以及算一算“如果当初做了某个干预，事故还会发生吗”。

---

## 3.1 白话比喻：医生问诊与侦探推理

想象你去看医生，说：“医生，我头疼、发烧、嗓子疼。”医生不会直接说“你得了流感”，而是在脑子里飞速过一遍：
- **头疼** 在感冒时出现的概率是 70%，在普通疲劳时出现的概率是 30%；
- **发烧** 在感冒时出现的概率是 80%，在疲劳时几乎不出现；
- **嗓子疼** 在感冒时出现的概率是 60%。

综合这三个症状，医生心里默默一算：**感冒的概率最高**（比如 85%），疲劳的概率很低（比如 10%）。

**贝叶斯网络干的就是这件事**。它不是凭空猜，而是根据一张“症状-病因概率关系表”，用数学公式（贝叶斯定理）算出最可能的病因。

在 S4J 里：
- **症状** = 事故的各种属性（事故类型是火灾、设备是反应釜、有直接原因记录、传感器报警……）
- **病因** = AcciMap 六层致因模型里的各个原因节点（比如 L1 政策缺陷、L3 管理失误、L5 操作违章……）
- **概率关系表** = 从历史 40 条（或更多）事故数据中学出来的“原因共现规律”

---

## 3.2 AcciMap 六层：事故分析的“人体解剖图”

在讲 BN 之前，必须先了解 S4J 使用的一套标准框架——**AcciMap**。你可以把它想象成**人体解剖图**，只不过解剖的不是身体，而是一起事故。

AcciMap 把事故成因从上到下分为 6 个层级（像一栋 6 层楼）：

| 楼层 | 层级名 | 大概含义 | 例子 |
|------|--------|---------|------|
| L6 | 政府政策与社会环境 | 最顶层，政策法规 | 危化品运输法规不完善 |
| L5 | 监管与监管机构 | 监管部门的问题 | 安检频次不足 |
| L4 | 企业管理 | 公司层面的管理 | 安全培训流于形式 |
| L3 | 技术运营与程序 | 操作流程、技术规程 | 操作规程未更新 |
| L2 | 事故进展与现场条件 | 现场具体条件 | 通风不良、照明不足 |
| L1 | 设备与环境 | 最底层，物理因素 | 反应釜腐蚀、静电接地失效 |

**为什么是六层？** 因为化工事故很少是“某一个螺丝松了”这么简单。真正严重的事故，往往是顶层的政策漏洞一路穿透到底层的设备失效，像一栋楼从顶层烧到底层。BN 的作用就是帮你算出：**这六层里，哪几层“着火”的概率最高**。

这些层级定义在 [`shared/config/accimapLevels.js`](../../shared/config/accimapLevels.js) 里，是整个系统因果分析的骨架。

---

## 3.3 前后端怎么配合？—— 双保险策略

S4J 的 BN 模块有一个非常聪明的设计：**双保险**。系统会优先请“正版大厨”（Python 的 pgmpy）来做精确计算，但如果后厨没开门（Python 环境缺失、后端没启动、或者超时），前端会立刻切换到“本地备用大厨”（JavaScript 写的启发式算法），保证用户永远能看到结果。

### 3.3.1 前端第一关：pgmpyBridge.js

[`src/services/bayesian/pgmpyBridge.js`](../../src/services/bayesian/pgmpyBridge.js) 是前端调用 BN 的“总入口”：

```javascript
// src/services/bayesian/pgmpyBridge.js（当前实现）
const API_TIMEOUT_MS = 6000

async function postJson(path, payload) {
  const control = withTimeoutSignal(undefined, API_TIMEOUT_MS)
  try {
    return await apiJson(path, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
      signal: control.signal
    })
  } catch (e) {
    return null          // 超时或网络错误一律返回 null，不抛异常
  } finally {
    control.dispose()
  }
}

function localFallbackInference({ accident = {}, allAccidents = [], sensorEvidence = {} } = {}) {
  const evidenceCount = Array.isArray(sensorEvidence?.causeNums) ? sensorEvidence.causeNums.length : 0
  const baseProb = Math.min(0.65, 0.25 + (allAccidents.length || 0) * 0.01 + evidenceCount * 0.04)
  return {
    source: 'pgmpy-local-fallback',
    accidentProbability: Number(baseProb.toFixed(4)),
    nodePosteriors: [],
    levelPosteriors: [],
    dominantPaths: [],
    generatedAt: new Date().toISOString()
  }
}

export async function computeBnInference({ accident, allAccidents, sensorEvidence } = {}) {
  // ① 先请求 Python 精确推理
  const response = await postJson('/api/bn/inference', { accident, allAccidents, sensorEvidence })

  // ② 有效则采用后端结果
  if (response && response.status !== 'error' && response.accidentProbability != null) {
    return { ...response, source: response.source || 'pgmpy' }
  }

  // ③ 后端不可用：返回极简本地兜底
  return localFallbackInference({ accident, allAccidents, sensorEvidence })
}
```

**这段代码的精妙之处**：
1. **超时保护**：`withTimeoutSignal` 给请求加 6 秒上限，网络不好时不会无限等待。
2. **永不抛异常**：任何错误都收敛成 `null`，界面不会因为 Python 不可用而白屏。
3. **两层兜底各司其职**：
   - `pgmpyBridge.js` 自己的 `localFallbackInference` 只给一个粗略事故概率，**不编造**节点后验；
   - 更完整的启发式后验在 Node 侧的 [`shared/services/accimapInference.js`](../../shared/services/accimapInference.js)，通过后端 `/api/bn/infer` 提供（见 3.5）。
4. **不合并假结果**：后端有效时直接采用后端结果，不再用本地空数组“补齐”节点概率，避免把降级结果伪装成精确结果。

### 3.3.2 后端路由：server/routes/bn.js

BN 相关接口在 [`server/routes/bn.js`](../../server/routes/bn.js)，可以分成两类。

**第一类：Python 精确推理**

```javascript
// server/routes/bn.js（/api/bn/inference 路由，已简化）
router.post('/api/bn/inference', async (req, res, url) => {
  try {
    const body = await readJsonBody(req)
    const result = await runPythonService('bn_service.py', { cmd: 'inference', ...body })
    sendJson(res, 200, { status: 'ok', ...result })
  } catch (e) {
    sendJson(res, 503, {
      status: 'fallback',
      message: e.message,
      accidentProbability: 0,
      nodePosteriors: [],
      levelPosteriors: [],
      dominantPaths: []
    })
  }
})
```

同一文件里还有 `/api/bn/intervention` 和 `/api/bn/mpe`，分别做干预模拟和最大后验路径搜索，失败时同样返回 503 + 空结果，而不是让前端崩溃。

**第二类：Node 侧启发式推理**

```javascript
// server/routes/bn.js（/api/bn/infer 路由）
router.post('/api/bn/infer', async (req, res, url) => {
  const body = await readJsonBody(req)
  const { accident, accidents } = resolveAccidentReference(body)
  if (!accident) {
    sendJson(res, 404, { message: '未找到对应的事故记录。' })
    return
  }

  // 直接调用共享的启发式实现，不经过 Python
  sendJson(res, 200, computeAccimapBnInference({
    accident,
    allAccidents: accidents,
    sensorEvidence: body.sensorEvidence || {},
    bnEvidence: body.bnEvidence || {}
  }))
})
```

这里的 `computeAccimapBnInference` 来自 `shared/services/accimapInference.js`，前后端共用同一份实现。

**后端做了三步**（精确推理路径）：
1. **inference（推理）**：把当前事故和证据交给 `bn_service.py`，由 pgmpy 计算后验。
2. **失败即降级**：Python 缺失、模型构建失败或超时，返回 `status: 'fallback'`。
3. **返回 JSON**：把概率、节点后验、层级后验和主导路径打包回前端。

> **当前工作台的信任门禁**：工作台的“事故溯源”不会无条件采用 BN 结果。只有当 `modelRegistry` 中存在**通过验证的合格 BN 模型**时，才用 BN 排序原因节点；否则显示 AcciMap 统计关联，并在 `limitations` 里明确写出“没有通过验证且具备可追溯 CPD 的 BN 模型”。这是为了避免把演示级结果当成结论。

### 3.3.3 后端怎么调度 Python？—— WorkerPool

注意上面的 `runPythonService`。它不是每次 `spawn` 一个新进程，而是通过 **WorkerPool** 复用长驻 Python 进程：

```javascript
// server/runtime/pythonServiceRegistry.js（WorkerPool 配置，已简化）
return new PythonWorkerPool({
  scriptName: 'bn_worker.py',   // 长驻 Python 脚本
  scriptDir: __dirname,
  getPythonExecutable,          // 自动找 Python 解释器
  poolSize: 1                   // 只留 1 个长驻 Worker
})
```

**为什么用 WorkerPool？**

想象后厨每次接到订单都重新生火、洗锅、切菜，那上菜速度会慢死。WorkerPool 就像是“**让大厨一直站在灶台前**”。`bn_worker.py` 是一个长驻进程，Node.js 通过标准输入输出（stdin/stdout）把任务 JSON 塞给它，它算完立刻把结果 JSON 吐回来。不用频繁启动 Python，速度提升几十倍。

---

## 3.4 Python 真 BN 大厨：bn_service.py

现在进入最硬核的部分——Python 端的 [`server/bn_service.py`](../../server/bn_service.py)。这是真正的贝叶斯网络实现，基于 `pgmpy` 库。

### 3.4.1 第一步：从历史数据学习 BN 模型（build）

```python
# server/bn_service.py（build_bn_model，已简化）
from pgmpy.models import DiscreteBayesianNetwork
from pgmpy.estimators import BayesianEstimator
import pandas as pd

def build_bn_model(accidents, cause_map):
    # ① 定义网络结构：六层之间自上而下连边，每层连到对应的原因节点
    edges = []
    for i in range(2, 7):
        edges.append((f'L{i}', f'L{i-1}'))  # L6->L5, L5->L4, ...
    for cn, cause in cause_map.items():
        edges.append((f'L{cause["levelId"]}', f'C{cn_key}'))  # 层级连到具体原因
    edges.append(('L1', 'accident'))  # 最底层连到“事故”节点

    model = DiscreteBayesianNetwork(edges)

    # ② 把每条事故数据转成 0/1 向量（1 表示该原因存在，0 表示不存在）
    data = []
    for acc in accidents:
        record = {'accident': 1}
        for i in range(1, 7):
            record[f'L{i}'] = 0
        for n in range(1, 31):
            record[f'C{n}'] = 0
        causes = acc.get('accimapCauses', []) or []
        seen = set()
        for cn in causes:
            record[f'C{cn}'] = 1
            level = _lookup_level(cn)
            if level and level not in seen:
                record[f'L{level}'] = 1
                seen.add(level)
        data.append(record)

    df = pd.DataFrame(data)

    # ③ 用 BayesianEstimator + BDeu 先验学习 CPT（条件概率表）
    estimator = BayesianEstimator(model, df, state_names=state_names)
    cpds = estimator.get_parameters(prior_type='BDeu', equivalent_sample_size=10)
    model.add_cpds(*cpds)

    return {"status": "ok", "nodes": list(model.nodes()), "edges": [...], "cpds": cpds}
```

**逐行解读**：
1. **网络结构**：BN 不是乱连线的。S4J 按照 AcciMap 的六层结构预定义了边的方向：高层原因可以影响低层原因，低层原因最终导致事故。这符合因果方向的直觉（政策漏洞 → 管理缺失 → 操作失误 → 设备失效 → 事故）。
2. **0/1 向量**：每条事故被编码成一张“体检表”：30 个具体原因（C1~C30）和 6 个层级（L1~L6）各有一格，如果这起事故包含某个原因，对应格填 1，否则填 0。
3. **BayesianEstimator + BDeu**：这是学概率表的标准方法。`BDeu` 是一种先验分布，相当于给每个格子预先填了 10 个“虚拟样本”，防止数据太少时概率为 0 或 1 的极端情况。

### 3.4.2 第二步：后验推理（inference）

```python
# server/bn_service.py（inference，已简化）
from pgmpy.inference import VariableElimination

def inference(model, evidence, query_vars):
    # ① 重建 BN 模型和 CPT
    bn = DiscreteBayesianNetwork(edges)
    for var, cpd_data in model.get('cpds', {}).items():
        cpd = TabularCPD(var, len(cpd_data['states']),
                         cpd_data['values'],
                         evidence=cpd_data.get('evidence') or None,
                         evidence_card=cpd_data.get('evidence_card') or None)
        bn.add_cpds(cpd)

    # ② Variable Elimination：变量消除法，精确计算后验概率
    infer = VariableElimination(bn)
    result = infer.query(variables=query_vars, evidence=evidence, show_progress=False)

    # ③ 把结果转成字典返回
    out = {}
    for v in query_vars:
        out[v] = {s: float(p) for s, p in zip(result.state_names[v], result.values)}
    return {"status": "ok", "posteriors": out}
```

**Variable Elimination（变量消除）** 是什么？

想象你要算 `P(感冒 | 头疼=是, 发烧=是)`。BN 里有很多其他变量（比如“疲劳”、“过敏”）。变量消除法的思路是：把无关的变量一个一个“消除”掉，最后只剩下你要算的变量。这就像解方程时不断代入消元，最终得到精确解。

在 S4J 里，`query_vars` 通常是 `['accident']`，`evidence` 是当前事故已知的属性。模型会返回 `accident=1`（事故发生）的概率。

### 3.4.3 第三步：干预模拟（intervention）—— do-calculus

这是 BN 最厉害的能力之一。不仅可以问“根据现有证据，事故概率是多少”，还可以问：**“如果我强制做了某个干预，事故概率会变成多少？”**

```python
# server/bn_service.py（intervention，核心逻辑）
def intervention(model, evidence, action, query_vars):
    # ① 重建模型，但把干预变量上的所有“入边”截断
    edges = [tuple(e) for e in model.get('edges', []) if e[1] != action['variable']]
    bn = DiscreteBayesianNetwork(edges)

    for var, cpd_data in model.get('cpds', {}).items():
        if var == action['variable']:
            # ② 把干预变量的 CPT 替换成 delta 分布（确定值）
            cpd = TabularCPD(var, len(cpd_data['states']),
                            [[1.0] if i == action['value'] else [0.0]
                             for i in range(len(cpd_data['states']))])
        else:
            # 其他变量保留原来的 CPT
            cpd = TabularCPD(...)
        bn.add_cpds(cpd)

    # ③ 在新的“改造后”模型上做推理
    infer = VariableElimination(bn)
    result = infer.query(variables=query_vars, evidence=evidence, show_progress=False)
    return {"status": "ok", "posteriors": {...}}
```

**干预（do-calculus）的比喻**：

普通推理是**观察**：我看到一个人抽烟，他得肺癌的概率是多少？
干预推理是**行动**：我**强制**这个人戒烟，他得肺癌的概率会变成多少？

这两者有本质区别。因为“抽烟”可能和“压力大”有关，而“压力大”本身也会导致肺癌。如果只是观察，你分不清是抽烟导致的肺癌，还是压力导致的。但干预（do）会**切断所有影响抽烟的因素**，只看“戒烟”这个行动本身的因果效应。

在 S4J 里，干预意味着：“如果我强制把 L3（技术运营）的某个缺陷修复了（设为 0），事故概率会从 0.8 降到 0.3 吗？”系统会算出干预前后的概率差，告诉你**这个干预值不值得做**。

---

## 3.5 Node 侧启发式：accimapInference.js

如果 Python 后厨没开，系统不会傻等。Node 侧有一套共享的启发式实现——[`shared/services/accimapInference.js`](../../shared/services/accimapInference.js)，通过 `/api/bn/infer` 和 `/api/bn/intervene` 暴露。

### 3.5.1 本地启发式推理

```javascript
// shared/services/accimapInference.js（computeAccimapBnInference，已简化）
export const computeAccimapBnInference = ({ accident, allAccidents, sensorEvidence, bnEvidence }) => {
  // ① 统计历史数据里每个原因出现的频率
  const statistics = buildCauseStatistics(allAccidents)
  // ② 计算当前事故的严重度（死亡人数、经济损失等）
  const severityFactor = getSeverityScore(accident)
  // ③ 提取当前事故的 AcciMap 原因记录
  const accidentRecords = getAccimapCauseRecords(accident)
  // ④ 把传感器报警转成证据（温度高→原因30/29，泄漏→原因27……）
  const evidenceNums = uniqueNumbers([...buildSensorEvidenceFromPayload(sensorEvidence).causeNums, ...])
  const evidenceSet = new Set(evidenceNums)

  // ⑤ 为每个原因节点计算后验概率（加权组合）
  const nodePosteriors = [...recordMap.values()].map((record) => buildPosteriorForRecord({
    record, statistics, severityFactor, evidenceSet
  }))

  // ⑥ 计算事故总体概率（各原因概率的加权平均）
  const accidentProbability = clamp01(
    nodePosteriors.reduce((sum, item) => sum + item.posterior * Math.max(0.4, item.confidence), 0) /
      Math.max(1, nodePosteriors.reduce((sum, item) => sum + Math.max(0.4, item.confidence), 0))
  )

  return { accidentProbability, nodePosteriors, levelPosteriors, dominantPaths, ... }
}
```

**核心公式在 `buildPosteriorForRecord` 里**：

```javascript
const buildPosteriorForRecord = ({ record, statistics, severityFactor, evidenceSet, evidenceBoost = 0.18 }) => {
  const baseProbability = ((statistics.causeCounts.get(record.num) || 0) + 1) / (statistics.total + 2)
  const levelProbability = ((statistics.levelCounts.get(record.levelId) || 0) + 1) / (statistics.total + 2)
  const evidenceBonus = evidenceSet.has(record.num) ? evidenceBoost : 0

  const posterior = clamp01(
    baseProbability * 0.45 +      // 该原因在历史中的出现频率（权重45%）
    levelProbability * 0.15 +     // 该层级在历史中的出现频率（权重15%）
    record.confidence * 0.22 +    // 原因记录的置信度（权重22%）
    severityFactor * 0.08 +       // 事故严重度（权重8%）
    evidenceBonus                 // 传感器证据加成（权重18%）
  )
  return { causeNum: record.num, levelId: record.levelId, posterior, ... }
}
```

**这叫“启发式”而不是精确 BN，因为它的思路是**：
- 如果一个原因在过去 40 起事故里出现了 20 次，那它的基础概率就是 20/40 = 0.5。
- 如果有传感器证据（比如温度传感器报警）直接指向这个原因，再加 0.18 分。
- 把五个维度加权相加，得到最终的“后验概率”。

它不像 pgmpy 那样考虑原因之间的复杂依赖关系，但计算速度极快（毫秒级），而且不需要 Python 环境。**这是服务端的“保底方案”**。

### 3.5.2 本地干预模拟

```javascript
// shared/services/accimapInference.js（computeAccimapBnIntervention，核心逻辑）
export const computeAccimapBnIntervention = ({ accident, allAccidents, interventions, sensorEvidence, baseline }) => {
  const nodeChanges = baseline.nodePosteriors.map((node) => {
    let multiplier = 1
    // 如果干预针对的是这个具体原因
    if (interventionMap.has(`cause:${node.causeNum}`)) {
      multiplier *= getInterventionMultiplier(causeTarget.state)  // controlled=0.58, mitigated=0.75
    }
    // 如果干预针对的是这个层级
    if (interventionMap.has(`level:${node.levelId}`)) {
      multiplier *= getInterventionMultiplier(levelTarget.state)
    }

    const after = node.posterior * multiplier   // 干预后概率 = 干预前 × 折扣系数
    return { causeNum: node.causeNum, before: node.posterior, after, delta: node.posterior - after }
  })

  const averageReduction = nodeChanges.reduce((sum, item) => sum + item.delta, 0) / nodeChanges.length
  const intervenedRisk = baseline.accidentProbability * Math.max(0.2, 1 - averageReduction * 1.1)

  return { baselineRisk, intervenedRisk, riskReduction: baselineRisk - intervenedRisk, nodeChanges }
}
```

本地干预的逻辑很直观：**干预就是把概率打个折**。如果干预状态是 `controlled`（完全控制），乘以 0.58；如果是 `mitigated`（部分缓解），乘以 0.75。然后算一下干预后的事故概率降低了多少。

---

## 3.6 结果怎么展示？

BN 推理的结果最终会进入工作台的分析包，并渲染在这些位置：

1. **`WorkbenchResultDrawer.vue` 的“事故溯源”页签**：展示 `bundle.trace` 的方法、AcciMap 层级、相似案例和主要直接原因；点击“因果图”打开 `SelectedAccidentCausalGraph.vue`。
2. **`SelectedAccidentCausalGraph.vue`**：按节点查看证据引用、来源字段和验证状态。
3. **`MonitoringWarningPanel.vue`**：展示监测预警与传感器信号；它不直接展示 BN 后验表。
4. **`/api/bn/intervene` 与 `computeBnIntervention`**：保留干预模拟能力，供后续界面或场景分析调用；当前主工作台没有独立的“干预模拟”页签。

```javascript
// 结果数据结构示例（前端收到的 JSON）
{
  accidentProbability: 0.8234,   // 事故发生的综合概率（82.34%）
  nodePosteriors: [              // 每个原因节点的后验概率
    { causeNum: 30, label: '静电接地失效', levelId: 1, posterior: 0.91 },
    { causeNum: 15, label: '操作规程缺失', levelId: 3, posterior: 0.76 }
  ],
  levelPosteriors: [             // 每层级的综合概率
    { levelId: 1, label: '设备与环境', posterior: 0.85 },
    { levelId: 3, label: '技术运营与程序', posterior: 0.72 }
  ],
  dominantPaths: [               // 最可能的因果路径
    ['L3:操作规程缺失', 'L2:培训不足', 'L1:静电接地失效', 'accident']
  ]
}
```

---

## 3.7 小结：BN 全链路复盘

```
用户选中一起事故 → 打开“事故溯源”页签
  ↓
前端 POST /api/workbench/analysis
  ↓
server/services/workbench/analysisBundle.js
  ├── traceEngine.js
  │     ├── 读取事故的 AcciMap 原因与证据
  │     ├── 有合格 BN 模型 → 调用 BN 排序（bn-posterior-ranking）
  │     └── 没有合格模型 → 保留 AcciMap 统计关联，并写明 limitations
  └── causalGraph.js → 生成因果图节点与边
        ↓
返回 bundle.trace（含 method / accimapLayers / similarCases / graph）
  ↓
WorkbenchResultDrawer.vue 渲染“事故溯源”
  ↓
SelectedAccidentCausalGraph.vue 渲染因果图，点击节点查看证据

需要 pgmpy 精确推理时（扩展路径）：
前端 pgmpyBridge.computeBnInference()
  ↓
POST /api/bn/inference → runPythonService('bn_service.py', { cmd: 'inference' })
  ↓
失败则返回 status: 'fallback'，由调用方决定是否使用 Node 侧启发式
```

**下一章**，我们将探索事故的“多米诺骨牌效应”——因果推断与级联分析。
