# 第4章：因果推断与级联分析 —— 事故的“多米诺骨牌”

> **本章目标**：理解 S4J 如何从“统计相关性”走向“因果性”。读完这一章，你会知道系统是怎么算出“事故像多米诺骨牌一样从 L6 一路倒到 L1”的，以及当某个事故档案缺少某些层级信息时，系统如何“抄作业”补全，还有那个神奇的“平行宇宙计算器”。

---

## 4.1 白话比喻：六层楼里的多米诺骨牌

想象一栋六层办公楼（AcciMap 六层）。最顶层（L6）政府政策部门的一名员工推了一块骨牌——**法规更新不及时**。这块骨牌倒下来，砸中了 L5 监管层的骨牌——**安全检查频次降低**；L5 的骨牌又砸中 L4 企业管理层——**安全预算被削减**；L4 砸中 L3 技术运营层——**操作规程十年没更新**；L3 砸中 L2 现场条件层——**通风系统老化**；最后 L2 砸中 L1 设备层——**反应釜静电接地失效**。**轰隆一声，事故发生了。**

**因果推断**干的就是两件事：
1. **观察历史**：看看过去 40 起事故里，骨牌是怎么倒的（哪两层之间最容易连锁倒塌）。
2. **预测未来**：如果我在 L3 用手扶住一块骨牌（干预），上面的 L4、L5、L6 还会不会继续倒下来？L1 的事故还会不会发生？

---

## 4.2 转移概率：骨牌之间的“传染性”

[`src/services/cascade/transferProbability.js`](../../src/services/cascade/transferProbability.js) 负责回答：**从 L(i+1) 到 L(i)，骨牌倒塌的传染性有多强？**

### 代码层面：learnTransferMatrix

```javascript
// src/services/cascade/transferProbability.js（核心逻辑）
export function learnTransferMatrix(accidents = []) {
  const pairs = new Map()

  accidents.forEach((accident) => {
    // ① 提取这起事故的 AcciMap 原因，按层级分组
    const records = getRecords(accident)
    const byLevel = new Map()
    records.forEach((r) => {
      const lvl = Number(r.levelId)
      if (!lvl) return
      if (!byLevel.has(lvl)) byLevel.set(lvl, [])
      byLevel.get(lvl).push(r)
    })

    // ② 看看这起事故涉及了哪几层（比如 [6, 4, 3, 1]）
    const present = [...byLevel.keys()].sort((a, b) => b - a)

    // ③ 统计相邻两层之间的“共现”
    for (let i = 0; i < present.length - 1; i++) {
      const upper = byLevel.get(present[i]) || []      // 上层原因列表
      const lower = byLevel.get(present[i + 1]) || []  // 下层原因列表
      upper.forEach((u) => lower.forEach((l) => {
        const slot = ensurePair(pairs, present[i], present[i + 1])
        slot.hits += 1   // 这对层级组合同时出现了一次
        slot.total += 1
      }))
    }

    // ④ 同时统计每层内部的总数（用于算概率的分母）
    present.forEach((lvl) => {
      const slot = ensurePair(pairs, lvl, lvl)
      slot.total += (byLevel.get(lvl) || []).length
    })
  })

  // ⑤ 计算转移概率 P(下层 | 上层) = hits / total
  pairs.forEach((slot) => {
    slot.probability = slot.total > 0 ? Number((slot.hits / slot.total).toFixed(4)) : 0
  })

  return { pairs: [...pairs.values()], sampleSize: accidents.length }
}
```

**这个算法在干什么？**

假设有 40 起事故，其中：
- 20 起事故同时包含 L4（企业管理）和 L3（技术运营）的原因；
- 30 起事故包含 L4 的原因（无论有没有 L3）。

那么 `L4 → L3` 的转移概率就是 `20 / 30 = 0.667`。意思是：**如果一起事故已经涉及 L4，那它有 66.7% 的概率也涉及 L3**。

这就是“骨牌传染性”的数学表达。

### 干预模拟

知道了转移概率，就可以做干预模拟：

```javascript
// src/services/cascade/transferProbability.js（simulateIntervention）
export function simulateIntervention({ transfer, baselineScore, targetLevel, multiplier = 0.5 } = {}) {
  // ① 找出所有与目标层级相关的转移概率
  const relevant = transfer.pairs.filter((p) => p.to === targetLevel || p.from === targetLevel)
  const avgProb = relevant.length > 0
    ? relevant.reduce((sum, p) => sum + p.probability, 0) / relevant.length
    : 0

  // ② 计算风险降低幅度
  const reduction = avgProb * (1 - multiplier)   // multiplier=0.5 意味着干预后传染性减半
  const score = Number((baselineScore * (1 - reduction)).toFixed(4))

  return { score, delta: Number((baselineScore - score).toFixed(4)), avgProb }
}
```

**干预的比喻**：如果我在 L3 放一堵墙（干预），原本 L4→L3 的骨牌传染性是 0.667，现在可能降到 0.333（multiplier=0.5）。系统会算出这堵墙能让整体风险降低多少个百分点。

---

## 4.3 级联瀑布：提取最常见的“骨牌倒塌路径”

[`src/services/accimapCascade.js`](../../src/services/accimapCascade.js) 不仅算转移概率，还要找出**最常出现的多米诺路径**。

### 代码层面：extractWaterfallPaths

```javascript
// src/services/accimapCascade.js（extractWaterfallPaths，已简化）
export function extractWaterfallPaths(accidents = [], { topK = 20 } = {}) {
  const pathMap = new Map()

  accidents.forEach((accident) => {
    const causes = accident?.accimapCauseRecords || []
    if (causes.length < 2) return

    // ① 按层级把原因分桶
    const levelBuckets = {}
    causes.forEach((cause) => {
      if (!cause?.levelId) return
      if (!levelBuckets[cause.levelId]) levelBuckets[cause.levelId] = []
      levelBuckets[cause.levelId].push(cause)
    })

    // ② 构建跨层路径组合（每层取 Top3 原因，组合成路径）
    const pathCombinations = buildPathCombinations(levelBuckets)

    // ③ 统计每条路径的覆盖度、严重度、权重
    pathCombinations.forEach((pathItems) => {
      const key = pathItems.map((item) => `${item.levelId}:${item.num}`).join('->')
      if (!pathMap.has(key)) {
        pathMap.set(key, { key, pathItems, count: 0, accidentIds: new Set(), severityTotal: 0, weightTotal: 0 })
      }
      const bucket = pathMap.get(key)
      bucket.count += 1
      bucket.accidentIds.add(accident.id)
      bucket.severityTotal += accident.severityScore || 0
      bucket.weightTotal += getPathWeight(pathItems)
    })
  })

  // ④ 给每条路径打分（cascadeScore），取 TopK
  return [...pathMap.values()]
    .map((entry) => {
      const sampleCount = entry.accidentIds.size
      const avgSeverity = sampleCount > 0 ? entry.severityTotal / sampleCount : 0
      const coverage = sampleCount / totalCount
      const cascadeScore = clamp(Math.round(
        avgSeverity * 0.55 +      // 平均严重度占 55%
        coverage * 100 * 0.25 +   // 覆盖率占 25%
        avgWeight * 100 * 0.2     // 路径权重占 20%
      ))
      return { ...entry, cascadeScore, coverage: Number((coverage * 100).toFixed(1)) }
    })
    .sort((a, b) => b.cascadeScore - a.cascadeScore)
    .slice(0, topK)
}
```

**核心逻辑拆解**：
1. **分桶**：把每起事故的原因按六层分桶。比如某起事故有 L6 的 1 个原因、L4 的 2 个原因、L2 的 1 个原因。
2. **组合**：`buildPathCombinations` 会从每层取前 3 个原因，排列组合成完整路径。比如 `L6:法规缺失 → L4:培训不足 → L2:通风不良`。
3. **打分（cascadeScore）**：每条路径从三个维度打分：
   - **严重度（55%）**：走这条路的事故，平均来说死伤和经济损失高不高？
   - **覆盖率（25%）**：40 起事故里，有多少起包含这条路径？
   - **路径权重（20%）**：路径越长、层级越全，分越高（高层级还有额外权重加成）。
4. **TopK 排序**：最后按 `cascadeScore` 排序，取出最危险的 20 条“多米诺路径”。

**结果会展示在哪里？**

在 [`src/components/analysis/AccimapWaterfall.vue`](../../src/components/analysis/AccimapWaterfall.vue) 里，你会看到一条瀑布状的链路图：
- 最上方是 L6 的原因（红色大条）
- 中间依次是 L5、L4、L3、L2
- 最下方是 L1 和事故节点

就像真的在看一排多米诺骨牌从顶楼倒到底楼的过程。

---

## 4.4 k-NN 软投票：当档案缺页时“抄作业”

现实中，很多事故档案并不完整。比如某起事故只记录了 L1 和 L3 的原因，但 L2、L4、L5、L6 都是空白。这时候怎么办？

**k-NN 软投票**就是系统的“抄作业”技能。

### 白话比喻

你是班长，要收全班同学的“六层事故分析表”。有个同学交上来的表只填了第 1 层和第 3 层，剩下几层空着。你怎么办？

1. 先看看这个同学的“上下文”——他的事故类型、设备、操作是什么。
2. 在班里找 **k=24** 个“最像”的同学（同样的事故类型、同样的设备）。
3. 看看这 24 个同学在第 2 层都写了什么。如果 15 个人写了“通风不良”，5 个人写了“照明不足”，那就投票：**第 2 层最可能是“通风不良”**。
4. 但不是简单多数决，而是**加权投票**：越像的同学（Jaccard 相似度越高），他的答案权重越大；他自己填写的置信度越高，权重也越大。

### 代码层面：kNNInference.js

```javascript
// src/services/causal/kNNInference.js（kNNSoftVote，已简化）
export function kNNSoftVote({ accident, allAccidents = [], k = 24, missingLevelIds = [] } = {}) {
  // ① 找出这起事故缺少哪些层级
  const existingRecords = getRecords(accident)
  const existingLevelIds = new Set(existingRecords.map((r) => r.levelId))
  const targetLevels = missingLevelIds.length > 0
    ? missingLevelIds
    : [6, 5, 4, 3, 2, 1].filter((id) => !existingLevelIds.has(id))

  // ② 在全部事故中找 k 个最相似的“邻居”
  const candidates = buildCandidates(accident, allAccidents, k)
  // buildCandidates 内部用 Jaccard 相似度比较事故类型、设备、操作等字段

  const out = []
  targetLevels.forEach((levelId) => {
    const counter = new Map()
    let totalWeight = 0

    // ③ 让每个邻居对目标层级进行“软投票”
    candidates.forEach((cand) => {
      cand.records
        .filter((r) => r.levelId === levelId)   // 只取该邻居在目标层级填写的答案
        .forEach((r) => {
          const w = cand.similarity * (r.confidence || 0.7)  // 权重 = 相似度 × 置信度
          counter.set(r.num, (counter.get(r.num) || 0) + w)
          totalWeight += w
        })
    })

    // ④ 取加权票数最高的答案
    const [num, bestWeight] = [...counter.entries()].sort((a, b) => b[1] - a[1])[0]

    // ⑤ 计算最终置信度（顶层原因的置信度稍微压低一点，因为越高层越难推断）
    const levelBias = [6, 5, 4].includes(levelId) ? 0.80 : 0.74
    const confidence = Math.min(0.94, Math.max(0.45,
      (bestWeight / totalWeight) * levelBias + Math.min(0.18, candidates.length * 0.012)
    ))

    out.push({ num, levelId, label: CAUSE_MAP.get(num)?.label, confidence, source: 'kNN-softvote' })
  })

  return out
}
```

**关键细节**：
- **Jaccard 相似度**：比较两个事故的“上下文字段集合”（事故类型、工艺设备、运营阶段、直接原因、间接原因等）有多少重叠。重叠越多，越相似。
- **软投票**：不是简单的“1 人 1 票”，而是相似度高的邻居投的票更重。
- **层级偏见（levelBias）**：L6、L5、L4 这些高层原因比较难从局部信息推断，所以系统会故意把它们的置信度压低一点（乘以 0.80），避免过度自信。

---

## 4.5 SCM 反事实：平行宇宙计算器

如果说 BN 的干预是“假设我做了某个手术”，那么 **SCM（结构因果模型）反事实** 就是“**回到过去，改变历史，看看会怎样**”。

### 白话比喻

你玩了一款剧情游戏，主角在某个关键时刻做了一个选择，最后导致了悲剧结局。通关后，游戏给你一个“平行宇宙模式”：如果你在那个关键时刻选了另一个选项，结局会不会变？这就是反事实。

在 S4J 里，反事实问题是：**“这起事故已经发生了。但如果当初我们把 L1 的设备维护周期从 1 年缩短到 3 个月，事故还会发生吗？概率会降低多少？”**

### 代码层面：scmCounterfactual.js

```javascript
// src/services/causal/scmCounterfactual.js（核心逻辑）
export async function scmCounterfactual({ accident, intervention, allAccidents, baselineRisk, model, evidence, queryVar = 'accident' }) {
  try {
    // ① 尝试调用后端 Python 的 SCM 服务
    const r = await fetch('/api/causal/counterfactual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accident, intervention, allAccidents, baselineRisk, model, evidence, query_var: queryVar })
    })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const data = await r.json()
    if (data.status === 'ok') return data
    throw new Error(data.message || 'unknown')
  } catch (e) {
    // ② 后端不可用？降级为简单加权差值
    console.warn('[scm] 降级为加权差值:', e.message)
    return {
      status: 'fallback',
      baselineRisk: baselineRisk || 0.5,
      intervenedRisk: (baselineRisk || 0.5) * 0.65,  // 默认认为干预能降低 35% 风险
      reductionPct: 35
    }
  }
}
```

**SCM 反事实 vs BN 干预的区别**：

| | BN 干预（do-calculus） | SCM 反事实 |
|---|---|---|
| 时间点 | 面向未来：我现在做干预，未来会怎样？ | 面向过去：事故已发生，如果我当初做了不同选择？ |
| 证据处理 | 使用当前观察到的一切证据 | 必须“回溯”证据，假设某些证据也变了 |
| 复杂度 | 相对简单：截断边、固定值 | 更复杂：需要构建 Twin Network（双网络） |
| 用途 | 决策支持：这个干预值不值得做？ | 事后复盘：当初哪里做错了？ |

S4J 的 Python 后端（`server/causal_service.py`）负责真正的 SCM 计算。如果 Python 不可用，前端会fallback到一个“经验值”：**默认干预能降低 35% 的风险**。这是一个保守但合理的估计，确保系统永远能给用户一个答案。

---

## 4.6 小结：因果推断全链路复盘

```
历史事故数据
  ↓
transferProbability.js 学习跨层转移矩阵
  ├── 统计每层之间的共现频率 → P(下层 | 上层)
  └── 支持干预模拟：targetLevel × multiplier → 风险降低幅度
  ↓
accimapCascade.js 提取级联瀑布路径
  ├── 按层级分桶 → 组合路径 → 打分(cascadeScore)
  └── TopK 路径展示在 AccimapWaterfall.vue
  ↓
kNNInference.js 补全缺失层级
  ├── Jaccard 相似度找 24 个近邻
  └── 软投票推断缺失层级的原因 + 置信度
  ↓
scmCounterfactual.js 平行宇宙计算
  ├── 优先调用后端 Python SCM 服务
  └── 失败时 fallback：干预风险 = 基线 × 0.65
```

**下一章**，我们将进入“打分系统”——风险评分与矩阵。系统是怎么给每起事故、每个风险点算出红黄蓝绿的颜色的？
