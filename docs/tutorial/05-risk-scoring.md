# 第5章：风险评分与矩阵 —— 给事故打分

> **本章目标**：理解 S4J 如何给每起事故、每个风险点“打分”和“定色”。读完这一章，你会知道 AHP、熵权法、CCPS、LEC、风险矩阵这些听起来很高大上的名词，本质上都是在干同一件事：**把复杂的多维度信息，压缩成一个直观可比较的数字和颜色**。
>
> **版本提示**：如果你使用的是最新版 S4J，请注意——系统日常分析的核心风险模型已经从 LEC 迁移到了 **Bow-tie 左侧预防屏障评估**。LEC 现在更像一把“老式算盘”，虽然还在，但主角已经是 Bow-tie。我们会在下一节（第 5.5 章）详细讲这个“新主角”。

---

## 5.1 白话比喻：给电影打分，但要考虑多个维度

想象你要给一部电影打分。如果只问“好不好看”，答案会很模糊。但如果你有多个维度——剧情、演技、画面、音乐、票房——分别打分，再加权综合，结果就靠谱多了。

S4J 给事故打分也是同样的道理。它不是拍脑袋说“这起事故风险高”，而是从**六个维度**分别评估，再用一套科学的权重把它们合成一个总分。

---

## 5.2 六维风险评分体系

在 [`src/services/riskWeighting.js`](../../src/services/riskWeighting.js) 里，定义了六个风险维度：

```javascript
// src/services/riskWeighting.js（六维定义）
export const RISK_DIMENSIONS = [
  { key: 'probability', label: '历史可能性',
    basis: 'BN 样本内后验或历史风险画像，用于排序，不是设备事故发生概率。' },
  { key: 'severity',    label: '后果严重度',
    basis: '依据事故伤亡、经济损失和 CCPS 后果分级，反映后果严重程度。' },
  { key: 'evidence',    label: '证据置信度',
    basis: '样本量、相似案例和证据区间，反映结论可复核程度。' },
  { key: 'trend',       label: '趋势变化',
    basis: '年度变化或近期活跃度，作为风险抬升修正因子。' },
  { key: 'causal',      label: '因果链完整度',
    basis: 'AcciMap 覆盖率、层级完整度和原因置信度，反映系统性致因证据。' },
  { key: 'hazardLevel', label: '重大危险源分级',
    basis: '依据 GB 18218-2018 辨识分级，反映危险源固有风险等级。' }
]
```

**每个维度的分数范围都是 0~100**。比如：
- 历史可能性：BN 样本内后验是 0.82，映射成 82 分；这只用于排序，不是设备未来会不会出事的发生概率；
- 后果严重度：死了 4 个人、经济损失 500 万，映射成 75 分；
- 证据置信度：有 8 个相似案例支撑，映射成 80 分；
- 趋势变化：最近一年同类事故增多，映射成 60 分；
- 因果链完整度：六层原因缺了 2 层，映射成 55 分；
- 重大危险源分级：按 GB 18218-2018 辨识结果映射成分数。

**最终综合风险分 = 六个维度分数分别 × 权重，然后相加**。

那么问题来了：每个维度的权重是多少？谁说了算？

---

## 5.3 AHP：专家拍脑袋，但要检验一致性

**AHP（层次分析法）** 的思路是：请专家（或安全工程师）对六个维度两两比较重要性。比如：
- “历史可能性”和“后果严重度”哪个更重要？专家认为一样重要 → 打 1 分；
- “历史可能性”比“证据置信度”稍微重要 → 打 2 分；
- “历史可能性”比“趋势变化”明显重要 → 打 3 分。

这些打分填成一个 6×6 的矩阵：

```javascript
// src/services/riskWeighting.js（默认 AHP 判断矩阵）
export const DEFAULT_AHP_MATRIX = [
  // 历史可能性  严重度  证据   趋势   因果   危险源
  [  1,     1,     2,     3,     2,     2   ],  // 历史可能性
  [  1,     1,     2,     3,     2,     2   ],  // 后果严重度
  [ 1/2,   1/2,    1,     2,     1,     1   ],  // 证据置信度
  [ 1/3,   1/3,   1/2,    1,    1/2,   1/2  ],  // 趋势变化
  [ 1/2,   1/2,    1,     2,     1,     1   ],  // 因果链完整度
  [ 1/2,   1/2,    1,     2,     1,     1   ]   // 重大危险源分级
]
```

这个矩阵的含义是：**历史可能性和后果严重度最重要（权重最高），趋势变化最不重要（作为修正因子）**。

### 代码层面：calculateAhpWeights

```javascript
// src/services/riskWeighting.js（AHP 权重计算，已简化）
export function calculateAhpWeights(matrix = DEFAULT_AHP_MATRIX) {
  const size = RISK_DIMENSIONS.length  // 6

  // ① 对矩阵的每一行求几何平均数
  const geometricMeans = safeMatrix.map((row) => {
    const product = row.reduce((total, value) => total * Math.max(EPSILON, Number(value) || EPSILON), 1)
    return Math.pow(product, 1 / size)  // 开 6 次方根
  })

  // ② 归一化得到权重
  const rawWeights = normalizeWeights(Object.fromEntries(
    dimensionKeys().map((key, index) => [key, geometricMeans[index]])
  ))

  // ③ 一致性检验：检验专家打分是否“自相矛盾”
  const weightValues = dimensionKeys().map((key) => rawWeights[key])
  const aw = safeMatrix.map((row) =>
    row.reduce((sum, value, index) => sum + value * weightValues[index], 0)
  )
  const lambdas = aw.map((value, index) => value / Math.max(EPSILON, weightValues[index]))
  const lambdaMax = lambdas.reduce((sum, value) => sum + value, 0) / size
  const ci = (lambdaMax - size) / (size - 1)   // 一致性指标
  const ri = RI_TABLE[size] || 1.12            // 随机一致性指标
  const cr = ri > 0 ? ci / ri : 0              // 一致性比率

  return { weights: rawWeights, consistency: { lambdaMax, ci, cr } }
}
```

**一致性检验是什么？**

如果专家说“概率比严重度重要（2分）”、“严重度比证据重要（2分）”、“证据比概率重要（2分）”——这就自相矛盾了！形成了一个循环。一致性比率（CR）就是检测这种矛盾的。

- **CR < 0.1**：专家打分通过检验，权重可用；
- **CR ≥ 0.1**：专家打分有矛盾，需要重新调整矩阵。

S4J 的默认矩阵经过精心设计，CR 远小于 0.1，是安全的。

---

## 5.4 熵权法：让数据自己“说话”

AHP 的问题是：**它只反映了专家的主观判断**。如果当前这批事故数据在某个维度上差异极大（比如有的历史可能性是 1，有的是 99），说明这个维度信息量很大，应该给它更高的权重。反之，如果所有事故在某个维度上都差不多（比如趋势变化全是 50 分），那这个维度就没什么区分力，权重应该降低。

**熵权法**就是干这件事的。它名字里的“熵”来自信息论，表示“混乱度”或“不确定性”。

### 代码层面：calculateEntropyWeights

```javascript
// src/services/riskWeighting.js（熵权法，已简化）
export function calculateEntropyWeights(rows = [], fallbackWeights = calculateAhpWeights().weights) {
  const normalizedRows = rows.map(normalizeRiskDimensionScores).filter(...)
  const sampleCount = normalizedRows.length

  // 样本太少时，熵权不稳定，回退到 AHP
  if (sampleCount < 3) {
    return { weights: fallback, usedFallback: true, reason: '样本数少于 3，客观熵权不稳定，回退到 AHP 权重。' }
  }

  const k = 1 / Math.log(sampleCount)  // 常数因子

  dimensionKeys().forEach((key) => {
    const values = normalizedRows.map((row) => row[key])
    const sum = values.reduce((total, value) => total + value, 0)

    // ① 计算信息熵
    const entropy = -k * values.reduce((total, value) => {
      const p = value / sum  // 归一化比例
      return p > EPSILON ? total + p * Math.log(p) : total
    }, 0)

    // ② 熵越大 → 区分度越低 → 权重越低
    entropies[key] = Math.min(1, Math.max(0, entropy))
    divergences[key] = Math.max(0, 1 - entropies[key])  // “差异度” = 1 - 熵
  })

  // ③ 用差异度归一化得到权重
  return { weights: normalizeWeights(divergences), entropies, divergences, usedFallback: false }
}
```

**生活化理解**：

想象你要从 100 个学生里挑出“最特别”的。如果某个指标（比如“身高”）在 100 个人里都差不多（熵高），那这个指标就没用，权重应该低。如果另一个指标（比如“考试成绩”）从 0 分到 100 分都有（熵低，差异度高），那这个指标就很有区分力，权重应该高。

---

## 5.5 组合赋权：专家和数据“各让一步”

S4J 的做法很聪明：不把鸡蛋放在一个篮子里，而是**把 AHP 主观权重和熵权法客观权重结合起来**，默认比例是 **6:4**（主观占 60%，客观占 40%）。

```javascript
// src/services/riskWeighting.js（组合赋权）
export function combineRiskWeights(subjectiveWeights, objectiveWeights, subjectiveRatio = 0.6) {
  const ratio = Math.min(1, Math.max(0, Number(subjectiveRatio)))
  const subjective = normalizeWeights(subjectiveWeights)
  const objective = normalizeWeights(objectiveWeights)

  return normalizeWeights(Object.fromEntries(
    dimensionKeys().map((key) => [
      key,
      subjective[key] * ratio + objective[key] * (1 - ratio)  // 加权平均
    ])
  ))
}

export function buildRiskWeightingProfile(rows = [], options = {}) {
  const ahp = calculateAhpWeights(options.ahpMatrix || DEFAULT_AHP_MATRIX)
  const entropy = calculateEntropyWeights(rows, ahp.weights)

  // 如果熵权退化（样本太少或区分度不足），全部用 AHP
  const combinedWeights = entropy.usedFallback
    ? ahp.weights
    : combineRiskWeights(ahp.weights, entropy.weights, 0.6)

  return { dimensions: RISK_DIMENSIONS, ahp, entropy, combinedWeights, method: 'AHP 0.6 + entropy 0.4' }
}
```

**这个设计的妙处**：
- 即使数据很少（比如只导入 3 条事故），系统会自动回退到 AHP，不会出错；
- 数据丰富时，熵权法会“纠偏”——如果某批数据在某个维度上差异特别大，客观权重会适当提高该维度的重要性。

---

## 5.6 CCPS 严重度：后果有多惨？

评分体系里的“后果严重度”维度，需要有一个客观标准。S4J 采用了 **CCPS（化工过程安全中心）的四级后果分级** 和中国的 **GB 18218-2018** 标准。

### 代码层面：ccpsSeverity.js

```javascript
// src/services/severity/ccpsSeverity.js（核心逻辑）
export const CCPS_TIER = {
  CATASTROPHIC: { id: 4, label: '灾难性', score: 100, color: '#7f1d1d' },
  CRITICAL:     { id: 3, label: '严重',   score: 75,  color: '#dc2626' },
  MARGINAL:     { id: 2, label: '较大',   score: 40,  color: '#f59e0b' },
  NEGLIGIBLE:   { id: 1, label: '轻微',   score: 10,  color: '#3b82f6' }
}

const DEATH_TIERS = [
  { min: 10, tier: CCPS_TIER.CATASTROPHIC },
  { min: 3,  tier: CCPS_TIER.CRITICAL },
  { min: 1,  tier: CCPS_TIER.MARGINAL },
  { min: 0,  tier: CCPS_TIER.NEGLIGIBLE }
]

const LOSS_TIERS = [
  { min: 5000, tier: CCPS_TIER.CATASTROPHIC },
  { min: 1000, tier: CCPS_TIER.CRITICAL },
  { min: 100,  tier: CCPS_TIER.MARGINAL },
  { min: 0,    tier: CCPS_TIER.NEGLIGIBLE }
]

export function classifyCcpsSeverity(accident = {}) {
  const deaths = toSafeNumber(accident['死亡人数'])
  const injuries = toSafeNumber(accident['受伤人数'])
  const loss = parseEconomicLoss(accident['经济损失']) ?? 0

  const deathTier = DEATH_TIERS.find((t) => deaths >= t.min).tier
  const injuryTier = INJURY_TIERS.find((t) => injuries >= t.min).tier
  const lossTier = LOSS_TIERS.find((t) => loss >= t.min).tier

  // 取三者中最严重的一级
  const finalTier = [deathTier, injuryTier, lossTier]
    .reduce((worst, cur) => (cur.id > worst.id ? cur : worst), CCPS_TIER.NEGLIGIBLE)

  return { tier: finalTier.id, label: finalTier.label, score: finalTier.score }
}
```

**规则很简单**：
- 死亡人数 ≥ 10，或经济损失 ≥ 5000 万 → **灾难性（100分）**
- 死亡人数 ≥ 3，或经济损失 ≥ 1000 万 → **严重（75分）**
- 死亡人数 ≥ 1，或经济损失 ≥ 100 万 → **较大（40分）**
- 无死亡且损失 < 100 万 → **轻微（10分）**

注意：三个维度（死亡、受伤、经济损失）分别评级，最后取**最严重**的一级。这是安全工程的保守原则：宁可高估风险，不可低估。

---

## 5.7 LEC 公式：经典安全工程参考模型

S4J 仍然保留了 **LEC 风险评价法**（D = L × E × C）作为传统安全工程的参考。它就像一把“老式算盘”——经典、可靠，在很多安全评价报告里依然被要求出现。但在最新版 S4J 的日常分析中，**LEC 已从主角退居为配角**，系统默认使用 Bow-tie 左侧预防屏障评估来计算风险（详见下一章第 5.5 章）。

- **L（Likelihood）**：事故发生可能性
- **E（Exposure）**：人员暴露频率
- **C（Consequence）**：后果严重性

系统会自动从 Excel 的列中读取 L、E、C 值（如果有的话），并计算 D = L × E × C。D 值越大，风险越高。

[`src/services/severity/lecSeverity.js`](../../src/services/severity/lecSeverity.js) 负责计算 C 值（后果严重性分量），它会结合事故类型（爆炸、火灾、泄漏）、伤亡情况、危化品等级等因素综合判定。

> **注意**：如果你使用的是最新版 S4J，前端界面看到的默认风险分值很可能来自 Bow-tie 模型的残余风险计算，而不是 LEC 的 D 值。LEC 的 D 值仅作为 `lecReference` 字段保留在后台，供传统报告参考。

---

## 5.8 5×5 风险矩阵：从数字到颜色

最后，综合风险分需要映射成用户一眼就能看懂的颜色。S4J 使用 **5×5 风险矩阵**：

```javascript
// src/services/severity/riskMatrix.js（核心逻辑）
const LEVELS = ['低', '中', '高', '极高', '灾难']

const SEVERITY_ROWS = [
  { id: 1, label: '轻微', range: [0, 0.20] },
  { id: 2, label: '一般', range: [0.20, 0.40] },
  { id: 3, label: '较大', range: [0.40, 0.60] },
  { id: 4, label: '严重', range: [0.60, 0.80] },
  { id: 5, label: '灾难', range: [0.80, 1.01] }
]

const PROBABILITY_COLS = [
  { id: 1, label: '极不可能', range: [0, 0.10] },
  { id: 2, label: '不太可能', range: [0.10, 0.30] },
  { id: 3, label: '偶尔',     range: [0.30, 0.55] },
  { id: 4, label: '可能',     range: [0.55, 0.80] },
  { id: 5, label: '频繁',     range: [0.80, 1.01] }
]

const MATRIX = [
  [ '低',  '低',  '中',  '中',  '高'  ],  // 轻微
  [ '低',  '中',  '中',  '高',  '高'  ],  // 一般
  [ '中',  '中',  '高',  '高',  '极高' ],  // 较大
  [ '中',  '高',  '高',  '极高', '极高' ],  // 严重
  [ '高',  '高',  '极高', '极高', '灾难' ]   // 灾难
]

export function getRiskLevelFromMatrix(probability, severity) {
  const row = locateRow(severity)   // 看严重度落在哪一行
  const col = locateCol(probability) // 看概率落在哪一列
  const level = MATRIX[row.id - 1][col.id - 1]
  return {
    level,
    score: Number((probability * 0.5 + severity * 0.5).toFixed(4)),
    action: level === '极高' || level === '灾难' ? '必须立即制定控制措施'
          : level === '高'   ? '需要专项治理方案'
          : level === '中'   ? '纳入日常管理'
          :                   '维持现有措施'
  }
}
```

**映射规则**：
- **蓝色**：低风险 → 维持现有措施
- **黄色**：中风险 → 纳入日常管理
- **橙色**：高风险 → 需要专项治理方案
- **红色**：极高风险 → 必须立即制定控制措施
- **深红色**：灾难风险 → 最高级别响应

这个颜色会出现在：
- 图谱节点的外框颜色；
- 风险排行榜的色块；
- `RiskDistributionChart.vue` 的环形图；
- 导出的风险管控报告里。

---

## 5.9 敏感性分析：权重变了，排名会变吗？

S4J 还做了一个很贴心的功能——**权重敏感性分析**。它会问：如果我对某个维度的权重做一点微调（比如从 30% 调到 20% 或 40%），风险排行榜的前 10 名会不会大换血？

```javascript
// src/services/riskWeighting.js（敏感性分析，已简化）
export function analyzeWeightSensitivity(items = [], weights = calculateAhpWeights().weights, options = {}) {
  const topK = Math.max(1, Math.min(Number(options.topK) || 10, safeItems.length))
  const perturbations = [0.1, 0.2]  // 对每个维度做 ±10%、±20% 的扰动

  // 计算基准排名
  const baselineTopIds = rankByWeightedScore(safeItems, normalizedWeights).slice(0, topK).map((item) => item.id)

  const scenarios = []
  perturbations.forEach((amount) => {
    dimensionKeys().forEach((key) => {
      ;[-1, 1].forEach((direction) => {
        const perturbed = { ...normalizedWeights, [key]: normalizedWeights[key] * (1 + direction * amount) }
        const topIds = rankByWeightedScore(safeItems, normalizeWeights(perturbed)).slice(0, topK).map((item) => item.id)
        const overlap = topIds.filter((id) => baselineSet.has(id)).length
        scenarios.push({ dimension: key, direction, amount, overlap, topIds })
      })
    })
  })

  return { topK, baselineTopIds, minTopKOverlap, averageTopKOverlap, scenarios }
}
```

如果扰动后前 10 名还是那 10 个人（只是顺序微调），说明排名**很稳健**，用户可以信任这个结果。如果换了一大半，说明某个维度的权重对结果影响极大，需要谨慎对待。

---

> **主线切换提示**：如果你读到这里，已经掌握了 LEC、CCPS、AHP、熵权法和风险矩阵。但请记住——在最新版 S4J 中，这些评分方法的输出主要用于**参考和对比**，系统真正的日常主角是 **Bow-tie 左侧预防屏障评估**。LEC 是"拍一张照片看风险"（静态快照），而 Bow-tie 是"搭一条防线防风险"（动态防线）。下一章（第 5.5 章）我们会详细拆解这条防线是怎么建起来的。

---

## 5.10 小结：风险评分全链路复盘

```
事故数据
  ↓
CCPS/LEC 严重度评定 → 后果严重度分数
BN 样本内后验        → 历史可能性分数（不是发生概率）
证据统计             → 证据置信度分数
时间序列分析         → 趋势变化分数
AcciMap 覆盖度       → 因果链完整度分数
重大危险源辨识       → 重大危险源分级分数
  ↓
六维分数进入 riskWeighting.js
  ├── AHP 主观权重（专家判断矩阵 + 一致性检验 CR < 0.1）
  ├── 熵权法客观权重（数据差异度决定信息量）
  └── 组合赋权（默认 6:4，AHP 为主，熵权纠偏）
  ↓
scoreRiskDimensions() → 综合风险分（0~100）
  ↓
getRiskLevelFromMatrix() → 五色风险等级（蓝黄橙红深红）
  ↓
analyzeWeightSensitivity() → 验证排名稳健性
  ↓
渲染到 RiskDistributionChart.vue / rankPanel.vue / WorkbenchResultDrawer.vue
```

**下一章**，我们将探索“预测与多源融合”——当 BN、GNN、分析师给出不同的概率时，系统如何像“三个臭皮匠顶个诸葛亮”一样，融合出一个最可信的答案。
