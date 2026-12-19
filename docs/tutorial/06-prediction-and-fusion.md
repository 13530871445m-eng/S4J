# 第6章：预测与多源融合 —— 三个臭皮匠顶个诸葛亮

> **本章目标**：理解 S4J 里两个“预测相关”的算法。一个是基于相似案例的**后果经验分布**，另一个是当多个模型给出不同概率时，如何用信息熵把它们融合成一个最可信的答案。后者是已实现但尚未接入界面的工具模块，本章会明确区分“在用”和“备用”。

---

## 6.1 后果预测：从相似案例算经验分布

### 白话比喻

想象你要评估“反应釜爆炸”这类事故一旦发生，可能有多严重。你没有这台设备的实时失效数据，但你有一屋子历史档案。最朴素也最可靠的办法是：**找出历史上最像的几十起事故，看看它们实际造成了多少伤亡、多大损失，再告诉你这些案例的分布范围**。

这就像医生不会只凭一句“可能会很严重”下结论，而是翻出相似病例，告诉你“同类病例中，80% 出现了中度以上后果，死亡人数的中位数是 2 人”。

### 解决什么问题

早期版本曾用 API 581 的工程近似公式给设备打“体检分”。当前版本的 [`server/services/workbench/consequencePredictionEngine.js`](../../server/services/workbench/consequencePredictionEngine.js) 已改为**基于相似案例的经验分布**，原因是：

- 历史事故数据可以直接支撑“同类事故通常造成什么后果”；
- 设备失效概率需要正常运行样本、暴露时长等数据，当前数据条件不足，硬套 API 581 公式会制造虚假精度；
- 经验分布会明确给出样本数、置信区间和局限说明，读者能判断结论有多可靠。

### 代码层面：predictConsequences

```javascript
// server/services/workbench/consequencePredictionEngine.js（核心流程，已简化）
export async function predictConsequences(accident, options = {}) {
  // ① 检索相似案例（BM25 / 语义 / 案例推理）
  const retrieval = await retrieveSimilarCases(accident, options.accidents, {
    runPythonService: options.runPythonService,
    limit: options.limit || 30
  })

  // ② 按事故类型分组
  const groups = new Map()
  for (const item of matched) {
    const accidentType = String(item.accident.事故类型 || '未分类').trim() || '未分类'
    if (!groups.has(accidentType)) groups.set(accidentType, [])
    groups.get(accidentType).push(item)
  }

  // ③ 每组算经验占比 + Wilson 置信区间 + 实际后果统计
  const predictions = [...groups.entries()].map(([accidentType, entries]) => {
    const cases = entries.map((entry) => entry.accident)
    const interval = wilsonInterval(entries.length, matched.length)
    return {
      accidentType,
      sampleCount: entries.length,
      scoreKind: 'empirical-consequence-share',
      empiricalShare: interval.mean,
      shareInterval: { lower: interval.lower, upper: interval.upper },
      intervalMethod: 'wilson',
      observedOutcomes: {
        deaths: numericSummary(cases, '死亡人数'),
        injuries: numericSummary(cases, '受伤人数'),
        severityLevels: topValues(cases, '事故等级')
      },
      mainFactors: {
        directCauses: topValues(cases, '直接原因'),
        indirectCauses: topValues(cases, '间接原因'),
        equipment: topValues(cases, '工艺设备')
      },
      typicalCases: entries.slice(0, 3).map(/* 取前三个典型案例 */)
    }
  }).sort((left, right) => right.empiricalShare - left.empiricalShare)

  return {
    status: 'research',
    method: 'retrieval-weighted-empirical-distribution',
    sampleCount: matched.length,
    predictions,
    limitations: [
      ...retrieval.limitations,
      '经验占比和 Wilson 区间描述相似历史案例分布，不代表设备未来事故发生概率。'
    ]
  }
}
```

**逐行解读**：
1. **相似案例是前提**：没有相似案例时直接返回 `data-insufficient`，不硬算。
2. **按事故类型分组**：同样是“爆炸”，火灾爆炸和粉尘爆炸的后果分布可能完全不同，所以要分组。
3. **Wilson 区间**：小样本下直接算百分比会失真。Wilson 区间给出一个更保守的范围，例如 3/5 的样本是爆炸，区间可能是 23%~88%，而不是简单的 60%。
4. **后果统计**：死亡人数、受伤人数、事故等级都给出 min / max / mean，而不是只给一个“风险分”。
5. **局限说明**：明确写出“经验占比不等于未来发生概率”，避免误读。

### 优先级分：排序用，不是概率

[`src/services/prediction/empiricalConsequenceRisk.js`](../../src/services/prediction/empiricalConsequenceRisk.js) 提供一个排序用的优先级分：

```javascript
export function calculateEmpiricalConsequencePriority({
  empiricalShare,
  probabilityRatio,
  severityScore,
  sampleCount
} = {}) {
  const share = clamp(empiricalShare ?? probabilityRatio, 0, 1)
  const severity = clamp(severityScore, 0, 100)
  const count = Math.max(0, Number(sampleCount) || 0)
  const evidenceSupport = clamp(Math.log1p(count) / Math.log1p(20), 0, 1)

  const priorityScore = Math.round(share * 35 + severity * 0.55 + evidenceSupport * 10)
  const priorityLevel = priorityScore >= 70 ? '高' : priorityScore >= 40 ? '中' : '低'

  return {
    scoreKind: 'descriptive-priority-score',
    priorityScore,
    priorityLevel,
    evidenceSupport: Number(evidenceSupport.toFixed(4)),
    sampleWarning: count < 3 ? '相似案例较少，经验分布不稳定。' : null,
    limitations: ['该分值仅用于排列历史后果分析优先级，不代表设备事故发生概率。']
  }
}
```

**三个输入**：
- `empiricalShare`：相似案例中该事故类型的经验占比；
- `severityScore`：历史后果严重度（0-100）；
- `sampleCount`：样本数。

**为什么叫 `descriptive-priority-score`？** 因为它只回答“先分析哪一类”，不回答“设备明年会不会出事”。后者需要正常运行样本、暴露时长和时间窗数据。[`server/services/workbench/occurrenceRiskEngine.js`](../../server/services/workbench/occurrenceRiskEngine.js) 在数据不足时返回 `disabled` 且不给出概率；只有这些输入齐备时，才计算未校准的泊松暴露率估计。

---

## 6.2 熵融合：当 BN、GNN、分析师意见不一致时

### 白话比喻

你要决定明天带不带伞。你问了三个“专家”：
- 气象 App（BN）：降水概率 70%；
- 你爷爷的老寒腿（GNN）：疼得厉害，说 90% 会下雨；
- 窗外的蚂蚁（分析师）：都在搬家，说 95% 会下雨。

三个答案很接近，你心里踏实了，取个平均大概 85% 会下雨，带伞！

但换一天：
- 气象 App：20%；
- 老寒腿：80%；
- 蚂蚁：50%。

这时候三个专家分歧很大，你该信谁？**熵融合**的思路是：**分歧越大，说明这个问题本身越不确定，越不能盲目取平均**。它会根据每个专家的“信息量”和“确定性”自动分配权重。

### 代码层面：entropyFusion.js

```javascript
// src/services/prediction/entropyFusion.js（核心逻辑）
function shannonEntropy(distribution) {
  const values = Array.isArray(distribution) ? distribution : [distribution]
  let h = 0
  values.forEach((p) => {
    const x = clamp01(p)
    if (x > 0 && x < 1) {
      h -= x * Math.log2(x) + (1 - x) * Math.log2(1 - x)
    }
  })
  return h
}

function entropyWeight(values) {
  const entropies = values.map(shannonEntropy)
  const maxEntropy = Math.log2(2)   // 二元分布的最大熵 = 1
  const divergences = entropies.map((h) => maxEntropy - h)  // 差异度 = 1 - 熵
  const sum = divergences.reduce((a, b) => a + b, 0)
  if (sum <= 0) return values.map(() => 1 / values.length)  // 全一样就平均分配
  return divergences.map((d) => d / sum)  // 归一化得到权重
}

export function entropyWeightedFusion(sources = []) {
  const values = sources.map((s) => clamp01(s.value))
  const weights = entropyWeight(values)
  const fused = values.reduce((sum, v, i) => sum + v * weights[i], 0)
  return { value: Number(clamp01(fused).toFixed(4)), weights, entropies }
}
```

**Shannon 熵的含义**：

对于一个概率值 p（比如 0.7）：
- 如果 p = 0.5，熵最大（= 1），表示最不确定；
- 如果 p = 0.01 或 0.99，熵接近 0，表示很确定。

**融合策略**：
- 某个模型给出的概率越接近 0.5（越不确定），它的熵越高，差异度越低，权重越低；
- 某个模型给出的概率越接近 0 或 1（越确定），它的熵越低，差异度越高，权重越高。

### 一个直观的例子

| 模型 | 概率 | 熵 | 差异度 | 权重 |
|------|------|---|--------|------|
| BN | 0.70 | 0.88 | 0.12 | 18% |
| GNN | 0.85 | 0.61 | 0.39 | 59% |
| 分析师 | 0.72 | 0.86 | 0.14 | 23% |

GNN 最“自信”（0.85 离 0.5 最远），所以获得了最高权重 59%。融合后的概率 ≈ 0.70×0.18 + 0.85×0.59 + 0.72×0.23 ≈ **0.80**。

### 快捷接口：fuseBnGnn

```javascript
// src/services/prediction/entropyFusion.js
export function fuseBnGnn({ bnProbability, gnnProbability, probabilityRatio } = {}) {
  const sources = []
  if (Number.isFinite(gnnProbability)) sources.push({ value: gnnProbability, label: 'gnn' })
  if (Number.isFinite(bnProbability))  sources.push({ value: bnProbability,  label: 'bn' })
  if (Number.isFinite(probabilityRatio)) sources.push({ value: probabilityRatio, label: 'analytics' })

  if (sources.length === 0) return 0
  if (sources.length === 1) return clamp01(sources[0].value)
  return entropyWeightedFusion(sources).value
}
```

**当前接入状态**：`entropyFusion.js` 提供的是可独立复用的融合工具，`entropyWeightedFusion` / `fuseBnGnn` 目前在代码库中没有调用方。工作台的后果预测走的是 6.1 节的“相似案例经验分布”，并不会把 BN、GNN、分析师三路概率自动融合。之所以保留这个模块，是因为它是纯函数、无副作用，后续接入多模型时可以直接使用，但请勿在文档或答辩中把它描述成已经在线运行的融合链路。

---

## 6.3 小结

```
设备/部件后果预测
  ├── 相似案例检索（BM25 + 向量召回）
  ├── 按事故类型分组 → 经验占比 + Wilson 区间
  ├── 观测后果统计：死亡人数 / 受伤人数 / 事故等级
  └── 输出：empiricalShare + shareInterval + evidenceRefs + 局限性声明

发生可能性（occurrenceRiskEngine）
  ├── 需要正常运行时数据、暴露量、统计窗口
  └── 数据不满足时明确返回 status = 'disabled'

多源概率融合（工具模块，尚未接入）
  ├── BN 给出概率 p1
  ├── GNN 给出概率 p2
  ├── 分析师给出概率 p3
  └── 熵融合：按各源的信息量（确定性）自动加权平均
```

关键原则：**能算的算清楚，不能算的写明白**。相似案例只描述“历史上发生过什么”，不冒充“设备将来会出事的概率”；多模型融合只提供能力，不虚构已经在用的结论。

**下一章**，我们将探索“翻旧账”的艺术——相似度检索与案例推理。
