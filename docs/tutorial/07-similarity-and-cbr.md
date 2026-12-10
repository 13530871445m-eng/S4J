# 第7章：相似度检索与案例推理 —— 翻旧账

> **本章目标**：理解 S4J 如何“翻旧账”——当用户面对一起新事故时，系统怎么从历史档案里找出最相似的案例。我们会讲三种方法：像搜索引擎一样关键词匹配的 BM25、像画像比对一样的 CBR、以及像“语义读心术”一样的 SBERT。

---

## 7.1 BM25：像搜索引擎一样“翻旧账”

### 白话比喻

你想在图书馆里找一本和《红楼梦》相似的书。你打开搜索引擎，输入“贾宝玉 林黛玉 贾府 爱情悲剧”。BM25 就是搜索引擎背后那个算法：它会看每本书里这些词出现了多少次，书有多长，以及这些词在所有书里有多罕见。**越罕见越珍贵的词（比如“贾宝玉”而不是“的”），匹配时的权重越高**。

### 代码层面：bm25Similarity.js

```javascript
// shared/services/similarity/bm25Similarity.js（核心逻辑）
const TOKEN_PATTERN = /[\u4e00-\u9fa5]|[A-Za-z][A-Za-z0-9_-]+|\d+(?:\.\d+)?/g

function tokenize(text = '') {
  const cleaned = normalizeText(text)
  if (!cleaned) return []
  return cleaned.match(TOKEN_PATTERN) || []
}

function buildCorpus(documents) {
  const docs = documents.map((doc) => tokenize(doc))
  const df = new Map()   // document frequency：每个词在多少篇文档里出现过
  const tfDocs = docs.map((terms) => {
    const tf = new Map() // term frequency：每个词在这篇文档里出现了几次
    terms.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1))
    terms.forEach((t) => { df.set(t, (df.get(t) || 0) + 1) })
    return { terms, tf, length: terms.length }
  })
  const avgLen = tfDocs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, tfDocs.length)
  return { docs: tfDocs, df, avgLen, N: tfDocs.length }
}

function bm25Score(queryTerms, doc, corpus, k1 = 1.5, b = 0.75) {
  let score = 0
  queryTerms.forEach((term) => {
    const df = corpus.df.get(term) || 0
    if (df === 0) return
    // IDF = 逆文档频率：词越罕见，IDF 越高
    const idf = Math.log(1 + (corpus.N - df + 0.5) / (df + 0.5))
    const tf = doc.tf.get(term) || 0
    // 长度归一化：长文档里的词频要打折扣
    const norm = 1 - b + b * (doc.length / Math.max(1, corpus.avgLen))
    score += idf * (tf * (k1 + 1)) / (tf + k1 * norm)
  })
  return score
}

export function findSimilarByBm25({ accident, allAccidents = [], limit = 5 } = {}) {
  if (!accident) return []
  // 把事故的多字段文本拼成一篇“文档”
  const accidentToText = (a) => [
    a['事故名称'], a['事故类型'], a['直接原因'], a['间接原因'],
    a['工艺设备'], a['工艺操作'], a['运营阶段'], a['化工工艺'],
    a['行业'], a['省份'], a['事故等级']
  ].filter(Boolean).join(' ')

  const corpus = buildCorpus([accidentToText(accident), ...allAccidents.map(accidentToText)])
  const [query, ...rest] = corpus.docs
  if (!query) return []

  const maxScore = Math.max(...rest.map((doc) => bm25Score(query.terms, doc, corpus)), 0.0001)
  return rest.map((doc, i) => {
    const score = bm25Score(query.terms, doc, corpus)
    return {
      accidentId: allAccidents[i]?.id,
      accidentName: allAccidents[i]?.['事故名称'] || '',
      accidentType: allAccidents[i]?.['事故类型'] || '',
      similarityScore: Number(Math.min(1, score / maxScore).toFixed(4)),
      bm25Raw: Number(score.toFixed(4))
    }
  })
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, limit)
}
```

**核心概念**：
1. **TF（词频）**：某个词在文档里出现次数越多，越相关。
2. **IDF（逆文档频率）**：`log((N - df + 0.5) / (df + 0.5))`。如果“静电火花”只在 2 本书里出现，那它的 IDF 就很高；如果“的”出现在所有书里，IDF 接近 0。
3. **长度归一化**：`b = 0.75` 控制文档长度的惩罚。一本 10 万字的书提到 10 次“静电火花”，不一定比一本 1 万字提到 5 次的书更相关。

**BM25 的优势**：不需要理解语义，纯粹基于词频统计，计算极快，适合大规模检索。

---

## 7.2 CBR：像“画像比对”一样找相似

### 白话比喻

警察局要抓一个嫌疑人，但监控拍得太模糊。怎么办？画像师根据目击者的描述画了一张肖像：男性、30 岁左右、圆脸、戴眼镜、穿红色外套。然后警方把这张肖像和档案库里的照片一张一张比对——脸型像几分、年龄像几分、穿着像几分……**综合相似度最高**的那几张就是重点排查对象。

CBR（Case-Based Reasoning，基于案例的推理）干的就是这件事。

### 代码层面：cbrRetrieval.js

```javascript
// shared/services/similarity/cbrRetrieval.js（核心逻辑）
const FEATURE_FIELDS = [
  { field: '事故类型',  weight: 3 },   // 事故类型最重要
  { field: '工艺设备',  weight: 2 },   // 设备次之
  { field: '运营阶段',  weight: 2 },   // 运营阶段再次之
  { field: '工艺操作',  weight: 1 },
  { field: '化工工艺',  weight: 1 },
  { field: '行业',      weight: 1 }
]

function overlapRatio(target, candidate) {
  let weightedMatch = 0
  let weightedTotal = 0
  target.forEach((feat) => {
    weightedTotal += feat.weight
    if (feat.value && candidate.find((c) => c.field === feat.field && c.value === feat.value)) {
      weightedMatch += feat.weight  // 字段值完全匹配，加对应权重
    }
  })
  return weightedTotal > 0 ? weightedMatch / weightedTotal : 0
}

function localSimilarity(target, candidate) {
  // 事故名称的局部相似度：两个名称的词集合有多少重叠（Jaccard）
  const tokensA = new Set(normalizeText(target.事故名称).split(/\s+/).filter(Boolean))
  const tokensB = new Set(normalizeText(candidate.事故名称).split(/\s+/).filter(Boolean))
  const union = new Set([...tokensA, ...tokensB])
  if (union.size === 0) return 0
  let intersect = 0
  tokensA.forEach((t) => { if (tokensB.has(t)) intersect += 1 })
  return intersect / union.size
}

export function buildCbrPortrait({ accident, allAccidents = [] } = {}) {
  if (!accident) return { portraitScore: 0, similarCases: [] }
  const targetFeatures = buildFeatureVector(accident)
  const ranked = allAccidents
    .filter((item) => item && item.id !== accident.id)
    .map((candidate) => {
      const candidateFeatures = buildFeatureVector(candidate)
      const fieldSim = overlapRatio(targetFeatures, candidateFeatures)  // 字段匹配度（80%）
      const nameSim = localSimilarity(accident, candidate)              // 名称匹配度（20%）
      return { candidate, similarity: fieldSim * 0.8 + nameSim * 0.2 }
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 5)

  const avgSimilarity = ranked.length > 0
    ? ranked.reduce((sum, item) => sum + item.similarity, 0) / ranked.length
    : 0
  const reuseScore = Math.round(avgSimilarity * 100)  // 案例复用分

  // 严重度组件：死亡人数 × 8 + 受伤人数 × 2，封顶 60
  const severityComponent = Math.min(60, Math.round(
    (Number(accident.死亡人数 || 0) * 8) + (Number(accident.受伤人数 || 0) * 2)
  ))

  // 画像分 = 严重度 55% + 复用分 45%
  const portraitScore = Math.min(100, Math.round(severityComponent * 0.55 + reuseScore * 0.45))

  return {
    portraitScore,
    reuseScore,
    severityComponent,
    avgSimilarity: Number(avgSimilarity.toFixed(4)),
    similarCases: ranked.map(({ candidate, similarity }) => ({
      accidentId: candidate.id,
      accidentName: candidate['事故名称'] || '',
      similarity: Number(similarity.toFixed(4))
    }))
  }
}
```

> **当前接入位置**：`buildCbrPortrait` 由 [`server/traceService.js`](../../server/traceService.js) 调用，用于计算事故的 `portraitScore`（画像分）。工作台的新检索链路（见 7.4）用的是 BM25 + SBERT + 结构化特征，而不是 CBR 画像分。

**CBR 与 BM25 的区别**：

| | BM25 | CBR |
|---|---|---|
| 核心思想 | 文本词频匹配 | 结构化字段比对 |
| 匹配方式 | “静电火花”这个词出现了几次 | “事故类型”是否都是“火灾” |
| 权重 | IDF 自动决定 | 人工设定（事故类型权重 3，行业权重 1） |
| 输出 | 相似度分数 | 画像分 + 严重度组件 + 复用分 |

CBR 更适合**精确匹配**场景，比如“找出所有在‘反应釜’上发生的‘爆炸’事故”。BM25 更适合**模糊文本检索**，比如用户输入了一段描述，系统找最相关的案例。

---

## 7.3 SBERT：语义读心术

### 白话比喻

BM25 和 CBR 都是“看关键词”的。如果一起事故的直接原因是“静电接地失效”，另一起是“静电积聚导致火花”，BM25 可能认不出它们很像，因为没有完全一样的词。

但人类一看就知道：**这两个说的是同一件事**。SBERT（Sentence-BERT）就是教计算机拥有这种“语义理解力”的模型。它把每句话变成一个高维向量（比如 384 维），意思相近的句子，向量在空间中的距离就很近。

### 代码层面：semanticBridge.js

```javascript
// src/services/similarity/semanticBridge.js（核心逻辑）
const API_TIMEOUT_MS = 8000

export async function semanticSimilarity(rowsA = [], rowsB = []) {
  if (rowsA.length === 0 || rowsB.length === 0) return []
  const control = withTimeoutSignal(undefined, API_TIMEOUT_MS)
  try {
    // ① 优先调用后端 Python 的 SBERT 服务
    const data = await apiJson('/semantic/similarity', {
      method: 'POST',
      body: JSON.stringify({ rowsA, rowsB }),
      signal: control.signal
    })
    if (Array.isArray(data?.matrix)) return data.matrix
  } catch (e) {
    // swallow and fall back
  } finally {
    control.dispose()
  }

  // ② 后端不可用？降级为编辑距离（Levenshtein）
  return rowsA.map((a) =>
    rowsB.map((b) => Number(levenshteinSimilarity(String(a), String(b)).toFixed(4)))
  )
}
```

**后端 Python（`server/similarity_service.py`）** 使用 `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` 模型。这是一个经过训练的神经网络，专门用来理解句子级别的语义相似度。

**降级策略**：如果 Python 不可用，前端会回退到 **Levenshtein 编辑距离**——计算两个字符串需要改多少个字符才能变成一样。这是一种非常朴素但可靠的文本相似度度量。

### 工作台实际使用的混合检索

上面的 `semanticBridge.js` 是前端侧的通用桥接。工作台的“相似案例”走的是服务端 [`server/services/workbench/retrievalService.js`](../../server/services/workbench/retrievalService.js) 的混合排序：

```javascript
// 三路分数：BM25、SBERT 语义相似度、结构化字段重合度
const weights = semanticAvailable
  ? { bm25: 0.4, sbert: 0.35, structured: 0.25 }
  : { bm25: 0.4 / 0.65, sbert: 0, structured: 0.25 / 0.65 }

const score = clamp01(
  components.bm25 * weights.bm25 +
  components.sbert * weights.sbert +
  components.structured * weights.structured
)
```

- **BM25**：来自 `findSimilarByBm25`，只负责文本词频相关性。
- **SBERT**：通过 `embeddingCache.js` 调用 Python 服务并缓存向量，避免每次请求都重算。
- **结构化特征**：比对 `事故类型 / 工艺设备 / 工艺操作 / 运营阶段 / 化工工艺 / 行业` 六个字段的重合比例。

SBERT 不可用时，权重会在 BM25 和结构化特征之间重新归一化，同时在返回结果里写入 `limitations`（例如“SBERT 服务暂不可用，当前排序已降级为 BM25 和结构化特征”），`method` 也会变成 `bm25+structured`。结果字段包含 `score`、`scoreKind: 'ranking-score'` 和分量明细，避免把排序分误读成事故概率。

### 三种方法的对比

| 方法 | 速度 | 是否需要 Python | 理解语义？ | 适用场景 |
|------|------|----------------|-----------|----------|
| BM25 | 极快 | 否 | 否 | 大规模关键词检索 |
| CBR | 快 | 否 | 否 | 精确字段匹配、画像评分 |
| SBERT | 中等 | 是 | 是 | 深层语义理解、跨表述匹配 |

S4J 会根据配置和可用性自动选择或组合这三种方法。工作台里的相似案例结果显示在 [`src/components/WorkbenchResultDrawer.vue`](../../src/components/WorkbenchResultDrawer.vue) 的“事故溯源”标签页（`bundle.trace.similarCases`），每条记录展示案例 ID、名称和排序分数。

---

## 7.4 小结

```
用户点击事故 → 请求相似案例
  ↓
BM25：把事故文本拼成查询 → 在历史文档里做词频检索 → 得到候选排序
  ↓
SBERT（如有 Python）：把文本转成语义向量 → 计算余弦相似度 → 与 BM25 组合
  ↓
结构化特征：事故类型/设备/阶段等字段重合度 → 第三路分数
  ↓
retrievalService 按 0.4 / 0.35 / 0.25 加权 → 输出 ranking-score + limitations
  ↓
结果展示在 WorkbenchResultDrawer.vue 的“事故溯源”标签页
```

另有 CBR 画像分（`buildCbrPortrait`）在旧版溯源接口 `server/traceService.js` 中用于计算事故画像，它与工作台的混合检索是两条独立链路。

**下一章**，我们将探索“趋势预测”和“图神经网络（GNN）”——像预测股市一样预测事故趋势，以及分析关系网里的影响力。
