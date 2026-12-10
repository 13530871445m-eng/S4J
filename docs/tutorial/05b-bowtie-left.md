# 第5.5章：Bow-tie 左侧预防屏障评估 —— 搭一条防线防风险

> **本章目标**：理解 S4J 最新的核心风险模型——Bow-tie 左侧预防屏障评估。读完这一章，你会知道系统如何把 AcciMap 的事故原因变成"威胁链"，如何在威胁和顶事件之间布置"预防屏障"，以及如何量化计算屏障的健康度、失效概率和残余风险。

---

## 5b.1 Bow-tie 模型是什么 —— 蝴蝶结防线

### 白话比喻

想象你是一座化工厂的安全主管，面前有一张巨大的蝴蝶结图：

- **中间的结**是"顶事件"——比如"反应釜爆炸"。这是你绝不想让它发生的事情。
- **左侧的翅膀**是各种可能引发爆炸的"威胁"：设备老化、维护不足、操作失误、冷却失效……它们像一支支箭，试图射中中间的结。
- **右侧的翅膀**是爆炸后的"后果"：人员伤亡、环境污染、停产损失……
- **左侧的防线**：在威胁和顶事件之间，你布置了一道道"预防屏障"——安全阀、巡检制度、应急培训。它们就像战场上的战壕，试图把箭拦下来。

**Bow-tie 左侧预防屏障评估**的核心问题就是：这些战壕有多牢？如果所有战壕都被突破了，残余的风险还有多大？

### 解决什么问题

传统的 LEC 方法是"拍一张照片看风险"——算出一个 D 值，告诉你风险高还是低。但它不告诉你：
- 风险是从哪里来的（威胁链）
- 你已经有了哪些防护措施（预防屏障）
- 这些防护措施有多可靠（屏障健康度）
- 防护措施万一失效，真正的残余风险是多少

Bow-tie 模型回答了这四个问题，让风险管理从"看照片"升级为"搭防线"。

### 与 AcciMap 和 BN 的关系

- **AcciMap 六层原因**（L1-L6）就是 Bow-tie 左侧的"威胁来源"。第 4 章讲的多米诺骨牌，其实就是威胁链的具象化。
- **BN 推理出的后验概率**就是"威胁激活的可能性"。第 3 章的 BN 大厨算出的"设备老化导致爆炸的概率 72%"，在 Bow-tie 里就是威胁链上的一个输入值。
- **传感器实时数据**（第 9 章）可以动态修正屏障健康度。比如温度传感器发现冷却系统异常，安全阀这个屏障的健康度就会实时下降。

---

## 5b.2 威胁链 —— 从 AcciMap 原因到顶事件的路径

### 解决什么问题

没有威胁链，风险点就是孤立的标签——"反应釜爆炸，风险高"。有了威胁链，才能知道具体路径是：**设备老化(L6) → 维护不足(L5) → 冷却失效(L4) → 超温操作(L3) → 反应釜爆炸**。每条路径的每一步都可以针对性地布置屏障。

### 前后端怎么配合

#### 第一步：从事故档案中提取威胁记录

Node 侧的 [`shared/services/accimapInference.js`](../../shared/services/accimapInference.js) 内部用 `getAccimapCauseRecords(accident)` 提取某起事故的六层致因记录；工作台的 `traceEngine` 也基于同一套 AcciMap 层级数据生成原因节点：

```javascript
// shared/services/accimapInference.js（概念示意，已简化）
const getAccimapCauseRecords = (item) => {
  const existing = normalizeAccimapCauseRecords(item)   // ① 先读事故已有的原因记录
  const baseRecords = existing.length > 0
    ? existing
    : autoMapAcciCauseRecords(item)                     // ② 如果没有，自动从文本字段推断

  // ③ 结合相似事故推断缺失层级
  const inferredRecords = inferAccimapMissingLevels(item, baseRecords, referenceItems)
  return dedupeAccimapCauseRecords([...baseRecords, ...inferredRecords])
}
```

**逐行解读**：
1. 先读事故已有的 AcciMap 原因记录（`causeNum`、`levelId`、`confidence`、`label`）。
2. 如果事故没有明确的 AcciMap 记录，系统会尝试从“直接原因”“间接原因”等文本字段自动推断。
3. 用相似事故补全缺失层级。
4. 去重后返回完整的六层威胁记录。

#### 第二步：威胁记录如何进入风险点

当前版本**不再**在前端做“风险点 ↔ 事故”的自动匹配。风险点的威胁记录由调用方显式提供：

```javascript
// src/stores/standardRiskMatrix.js
export function calculateBowtieLeftModel({
  riskPoint = {},
  threatRecords = [],          // 调用方传入的威胁记录
  threatSource = 'unmatched',
  threatProbability = null
} = {}) {
  const threats = normalizeThreatRecords(threatRecords)
  const preventiveBarriers = buildPreventiveBarriers(riskPoint)
  const initialRiskValue = getInitialRiskValue(riskPoint)
  const normalizedThreatProbability = threatProbability == null
    ? calculateThreatProbabilityFromRecords(threats)
    : Number(clamp(threatProbability, 0, 1).toFixed(4))
  // ...
}
```

`RiskPointEditor.vue` 会优先使用 `editData.bowtieLeft.threats` 或调用方传入的 `threatRecords`。**如果没有威胁记录**，界面会明确显示“未匹配到可靠的 AcciMap 威胁链路”，并且残余风险回退为初始风险——不会凭空编造一条威胁链。

> 这是当前版本与早期稿的一个重要差异：早期版本有自动匹配逻辑；现在把“选择哪起事故作为威胁来源”交还给用户或上层流程，避免错误匹配污染评估结果。

#### 第三步：计算威胁概率

匹配到威胁记录后，系统计算"这些威胁 combined 起来，激活顶事件的可能性有多大"。

```javascript
// src/stores/standardRiskMatrix.js
export function calculateThreatProbabilityFromRecords(records = []) {
  const normalized = normalizeThreatRecords(records)   // 标准化并排序
  if (normalized.length === 0) return null

  const weighted = normalized.reduce((sum, record) => {
    return sum + ((ACCIMAP_LEVEL_WEIGHT[record.levelId] || 1) * record.confidence)
  }, 0)
  const maxPossible = normalized.reduce((sum, record) =>
    sum + (ACCIMAP_LEVEL_WEIGHT[record.levelId] || 1), 0)
  if (!maxPossible) return null
  return Number(clamp(weighted / maxPossible, 0, 1).toFixed(4))
}
```

**为什么 AcciMap 层级越高，权重越大？**

```javascript
const ACCIMAP_LEVEL_WEIGHT = {
  6: 1.25,   // 系统/公司层面原因（如安全文化缺失）
  5: 1.15,   // 管理层面原因（如制度漏洞）
  4: 1.05,   // 监督层面原因（如巡检不到位）
  3: 1,      // 操作者层面原因（如误操作）
  2: 0.9,    // 设备/环境层面原因（如腐蚀）
  1: 0.8     // 外部/自然原因（如地震）
}
```

越靠近系统性原因（L5-L6），越" upstream "，一旦出问题，影响的范围越大。所以它们的权重更高。

---

## 5b.3 预防屏障 —— 四道战壕

### 白话比喻

知道了威胁链之后，安全主管要做的事不是干瞪眼，而是**在威胁和顶事件之间挖坑、筑墙、设关卡**。Bow-tie 左侧模型把预防屏障分为四类，就像军队里的四道防线：

| 屏障类型 | 比喻 | 例子 |
|---------|------|------|
| **工程技术（engineering）** | 钢筋混凝土碉堡 | 安全阀、泄压装置、联锁切断、DCS 报警 |
| **管理措施（management）** | 巡逻哨兵 + 检查清单 | 巡检制度、操作规程、作业许可证、变更管理 |
| **培训措施（training）** | 士兵训练手册 | 应急演练、持证上岗、安全培训、案例学习 |
| **兜底综合（generic）** | 临时沙袋墙 | 当以上三类都没填时，把用户写的通用措施放进来 |

### 为什么个体防护和应急处置不参与左侧计算

在 `RiskPointEditor.vue` 的表单里，你确实能看到"个体防护"和"应急处置"两个字段，但代码里明确说了：**它们属于 Bow-tie 右侧**，是顶事件发生后的"减缓措施"，不是左侧的"预防措施"。

本期教程聚焦左侧——**如何把事故拦在发生之前**。右侧的减缓措施（如消防喷淋、人员疏散、医疗急救）会在未来版本中扩展。

### 代码层面：屏障的识别与创建

```javascript
// src/stores/standardRiskMatrix.js
const buildPreventiveBarriers = (riskPoint = {}) => {
  const barriers = []

  // ① 工程技术屏障
  if (normalizeText(riskPoint.engineeringMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'engineering', 'engineeringMeasure', ...))
  }
  // ② 管理屏障
  if (normalizeText(riskPoint.managementMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'management', 'managementMeasure', ...))
  }
  // ③ 培训屏障
  if (normalizeText(riskPoint.trainingMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'training', 'trainingMeasure', ...))
  }
  // ④ 兜底：如果前三类都没有，就把通用措施放进来
  if (barriers.length === 0 && normalizeText(riskPoint.measures)) {
    barriers.push(createBarrierNode(riskPoint, 'generic', 'measures', ...))
  }

  return barriers
}
```

**这意味着**：如果用户一个措施都没填，预防屏障数组就是空的——相当于"没有任何战壕"，威胁可以长驱直入。

---

## 5b.4 屏障健康评分 —— 战壕牢不牢

### 白话比喻

挖了战壕不等于守得住。有的战壕是钢筋混凝土（措施详细 + 责任人明确），有的战壕只是插了几根木棍（措施空泛 + 无人负责）。屏障健康评分就是给每道战壕的"牢固程度"打分。

### 评分公式

```javascript
// src/stores/standardRiskMatrix.js
const getBarrierHealthScore = (riskPoint = {}, sourceField = '') => {
  let score = 0.2                                          // ① 基础分：提了这条屏障，就有 0.2
  if (normalizeText(riskPoint[sourceField])) score += 0.5  // ② 写了具体措施 +0.5
  if (normalizeText(riskPoint.workshopResponsible)) score += 0.15   // ③ 有车间责任人 +0.15
  if (normalizeText(riskPoint.teamResponsible)) score += 0.1        // ④ 有班组责任人 +0.1
  if (normalizeText(riskPoint.workshopResponsible) && normalizeText(riskPoint.teamResponsible)) {
    score += 0.05                                          // ⑤ 双责任人都有，额外 +0.05
  }
  return Number(clamp(score, 0.05, 0.95).toFixed(4))      // ⑥ clamp 到 [0.05, 0.95]
}
```

**逐行解读**：
1. **基础分 0.2**：哪怕用户只勾选了"有此屏障"但没写内容，也给 0.2。这是为了防止"完全没措施"时健康度为 0，导致后续除零或逻辑异常。
2. **措施文本 +0.5**：写了具体措施（如"每月校验安全阀，记录压力曲线"）是健康度的最大贡献项。空泛的"加强管理"也算，但系统鼓励详细描述。
3. **车间责任人 +0.15**：责任到车间，说明有组织保障。
4. **班组责任人 +0.1**：责任到班组，说明落实到一线。
5. **双责任人 +0.05**：车间和班组都有责任人，形成"双保险"。
6. **Clamp [0.05, 0.95]**：
   - 最高 0.95：战壕再牢，也给 5% 的"意外失效"空间（承认没有绝对安全）。
   - 最低 0.05：哪怕啥都没写，也给 5% 的"面子分"，防止系统崩溃。

**一个直观的例子**：

| 场景 | 措施文本 | 车间责任人 | 班组责任人 | 健康度 |
|------|----------|------------|------------|--------|
| 什么都没填 | 无 | 无 | 无 | 0.20 |
| 写了措施，无责任人 | 有 | 无 | 无 | 0.70 |
| 写了措施 + 车间责任人 | 有 | 有 | 无 | 0.85 |
| 写了措施 + 双责任人 | 有 | 有 | 有 | 0.95 |

### 屏障节点的数据结构

每个屏障在系统内部是一个"节点"对象：

```javascript
{
  id: '反应釜升温作业-engineering',
  type: 'engineering',           // 屏障类型
  label: '安装安全阀并月度校验',  // 措施文本
  sourceField: 'engineeringMeasure',
  healthScore: 0.85,             // 健康度
  failureProbability: 0.15,      // 失效概率 = 1 - 0.85
  owner: ['张三', '李四'],        // 责任人列表
  mappedThreatLevels: [1, 2, 3]  // 该屏障主要覆盖哪些 AcciMap 层级
}
```

---

## 5b.5 屏障失效概率与残余风险 —— 战壕被突破后还剩多少风险

### 失效概率连乘

如果布置了三道屏障，各自的健康度是 0.85、0.70、0.60，那它们**同时失效**的概率是多少？

```javascript
// src/stores/standardRiskMatrix.js
calculateBowtieLeftModel({ riskPoint, threatRecords, threatProbability }) {
  // ...
  const barrierFailureProbability = preventiveBarriers.length > 0
    ? Number(preventiveBarriers.reduce(
        (product, barrier) => product * barrier.failureProbability, 1
      ).toFixed(6))
    : 1   // 没有任何屏障时，失效概率 = 1（威胁长驱直入）
  // ...
}
```

**为什么用连乘而不是加权平均？**

因为 Bow-tie 左侧的屏障是**串联**的——威胁必须突破**所有**屏障才能到达顶事件。就像一扇门上有三把锁，小偷必须同时撬开三把锁才能进门。

| 屏障 | 健康度 | 失效概率（1-健康度） |
|------|--------|---------------------|
| 安全阀 | 0.85 | 0.15 |
| 月度巡检 | 0.70 | 0.30 |
| 应急培训 | 0.60 | 0.40 |

**联合失效概率 = 0.15 × 0.30 × 0.40 = 0.018 = 1.8%**

这意味着：三道战壕同时被突破的概率只有 1.8%。如果只有一道屏障（安全阀），失效概率就是 15%。**多道屏障的叠加效果是非线性的**——不是 15%+30%+40%，而是骤降到 1.8%。

### 残余风险

```javascript
// src/stores/standardRiskMatrix.js
const residualRiskValue = normalizedThreatProbability == null
  ? initialRiskValue                                    // ① 无威胁记录时，回退到初始风险
  : Number((initialRiskValue * barrierFailureProbability).toFixed(2))  // ② 有威胁时，乘上失效概率
```

**初始风险**来自哪里？
- 如果用户手动选了风险等级（红/橙/黄/蓝）：红=100、橙=75、黄=45、蓝=20。
- 如果只有 LEC 的 D 值：D≥320→100、≥160→75、≥70→45、否则 20。

**例子**：
- 初始风险 = 75（橙色）
- 屏障联合失效概率 = 0.036
- 残余风险 = 75 × 0.036 = 2.7 → 四舍五入后根据阈值映射为**蓝色（低风险）**

原本橙色（较高风险）的风险点，因为布置了三道健康的屏障，残余风险降到了蓝色（低风险）。这就是 Bow-tie 模型的威力——它让你看到：**有了措施之后，真正的风险还剩多少**。

### 穿透概率

```javascript
const penetrationProbability = normalizedThreatProbability == null
  ? null
  : Number((normalizedThreatProbability * barrierFailureProbability).toFixed(6))
```

**穿透概率** = 威胁存在概率 × 屏障联合失效概率。

它回答的问题是："威胁真的存在，而且所有屏障都失效了，顶事件实际发生的概率是多少？"

| 指标 | 含义 | 用途 |
|------|------|------|
| 威胁概率 | 威胁链激活的可能性 | 识别高风险路径 |
| 屏障失效概率 | 所有屏障同时失效的概率 | 评估防线牢固度 |
| 残余风险值 | 初始风险 × 失效概率 | 决定风险等级颜色 |
| 穿透概率 | 威胁概率 × 失效概率 | 精确评估顶事件被触发的概率 |

---

## 5b.6 前端组件 —— 实时预览与风险管控清单

### 解决什么问题

算法再漂亮，如果用户看不到、摸不着，就没有意义。S4J 在前端设计了两个关键交互，让用户实时感受到 Bow-tie 模型的存在。

### RiskPointEditor.vue：实时预览面板

当用户在弹窗里填写一个风险点时，右侧会实时刷新"Bow-tie 左侧预览"：

```vue
<!-- src/components/RiskPointEditor.vue（预览面板节选） -->
<div class="preview-panel">
  <div class="preview-header">
    <span>Bow-tie 左侧预览</span>
    <span class="preview-badge" :style="{ background: preview.residualRiskColor }">
      {{ preview.residualRiskLevel }} {{ preview.residualRiskLabel }}
    </span>
  </div>

  <div class="preview-metrics">
    <div class="metric-card">
      <span class="metric-label">初始风险</span>
      <span class="metric-value">{{ preview.initialRiskValue }}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">屏障失效概率</span>
      <span class="metric-value">{{ formatPercent(preview.barrierFailureProbability) }}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">残余风险</span>
      <span class="metric-value">{{ preview.residualRiskValue }}</span>
    </div>
    <div class="metric-card">
      <span class="metric-label">穿透概率</span>
      <span class="metric-value">{{ formatPercent(preview.penetrationProbability) }}</span>
    </div>
  </div>

  <div class="preview-section">
    <div class="section-title">顶事件</div>
    <div class="preview-text">{{ preview.bowtieLeft.topEvent }}</div>
  </div>

  <div class="preview-section">
    <div class="section-title">威胁链</div>
    <div class="preview-text">
      {{ preview.bowtieLeft.threats.map(t => t.label).join(' -> ') || '未匹配到可靠威胁链路' }}
    </div>
  </div>

  <div class="preview-section">
    <div class="section-title">预防屏障</div>
    <div v-if="preview.bowtieLeft.preventiveBarriers.length > 0" class="barrier-list">
      <div v-for="barrier in preview.bowtieLeft.preventiveBarriers" :key="barrier.id" class="barrier-item">
        <span class="barrier-type">{{ barrier.type }}</span>
        <span class="barrier-text">{{ barrier.label }}</span>
        <span class="barrier-health">健康度 {{ formatPercent(barrier.healthScore) }}</span>
      </div>
    </div>
    <div v-else class="preview-text">尚未形成预防屏障，残余风险将回退为初始风险。</div>
  </div>
</div>
```

**用户的即时反馈**：
- 只填了风险点名称，没写措施 → 预览面板显示"尚未形成预防屏障，残余风险将回退为初始风险"，徽章是橙色。
- 补写了"安装安全阀并月度校验" → 工程屏障出现，健康度 0.70，残余风险下降。
- 补写了车间责任人"张三" → 健康度升到 0.85，残余风险再降，徽章变黄。
- 补写了班组责任人"李四" → 健康度升到 0.95，残余风险降到最低，徽章变蓝。

这种**即时反馈**让用户直观地理解：措施的详细程度和责任人落实，直接决定了风险等级。

### 风险管控清单与报告导出

当前工作台没有早期版本的 `EarlyWarningPanel` “monitor”页签。Bow-tie 评估结果的落地方式变为：

- **单点即时预览**：`RiskPointEditor.vue` 右侧预览面板，随表单实时刷新（注意：该组件当前没有被任何视图 import，属于“已实现但未挂载入口”）；
- **风险点持久化**：`/api/risk-points` 提供 GET / POST / PUT / DELETE；
- **批量报告**：`src/services/riskControlReport.js` 的 `generateRiskControlReport()` 仍可按残余风险颜色分组生成 Word 表格；
- **统一分析视图**：风险点与事故的关联分析可作为扩展接入 `WorkbenchResultDrawer`，当前主流程未内置独立清单页签。

如果后续要恢复“全厂风险管控清单”，推荐的数据流是：`fetchRiskPoints()` → 对每条风险点调用 `calculateRiskPoint()` → 按 `residualRiskValue` 降序 → `downloadRiskControlReport()`。

---

## 5b.7 一个小例子

**场景**：某化工厂安全员小王接到任务，评估"反应釜升温作业"的风险。

**Step 1**：小王在 `RiskPointEditor.vue` 中新建风险点：
- 名称：反应釜升温作业
- 所在车间：A3 车间
- 初始风险等级：橙（用户手动选择，对应初始风险值 75）

**Step 2**：系统自动匹配事故档案
- `matchRiskPointToAccident` 发现 2019 年"某反应釜爆炸事故"的相似度为 0.78（≥0.6）。
- 提取该事故的 AcciMap 原因记录：设备老化(L6)、维护不足(L5)、冷却失效(L4)。
- `calculateThreatProbabilityFromRecords` 计算威胁概率：
  - L6 权重 1.25 × 置信度 0.7 = 0.875
  - L5 权重 1.15 × 置信度 0.7 = 0.805
  - L4 权重 1.05 × 置信度 0.7 = 0.735
  - 加权平均 = (0.875 + 0.805 + 0.735) / (1.25 + 1.15 + 1.05) = 2.415 / 3.45 = **0.70**

**Step 3**：小王填写预防屏障
- 工程技术："安装安全阀并月度校验"
- 管理措施："每班次巡检温度压力"
- 培训措施：（暂时没填）
- 车间责任人："张三"
- 班组责任人：（暂时没填）

**Step 4**：系统计算屏障健康度
- 安全阀：0.2 + 0.5（有措施）+ 0.15（有车间责任人）= **0.85**
- 巡检制度：0.2 + 0.5 + 0.15 = **0.85**
- 培训：（无）→ 不创建屏障节点

**Step 5**：系统计算失效概率与残余风险
- 屏障失效概率 = (1 - 0.85) × (1 - 0.85) = 0.15 × 0.15 = **0.0225**
- 残余风险 = 75 × 0.0225 = **1.69** → 映射为**蓝色（低风险）**
- 穿透概率 = 0.70 × 0.0225 = **0.0158**

**Step 6**：小王看到预览面板
- 徽章从橙色变成了蓝色！
- 但他注意到："培训措施"还没填，系统提示"培训"类屏障缺失。
- 他补写了"每季度开展应急演练"，并加上班组责任人"李四"。
- 培训屏障健康度 = 0.2 + 0.5 + 0.15 + 0.1 + 0.05 = **0.95**
- 新的屏障失效概率 = 0.15 × 0.15 × 0.05 = **0.0011**
- 残余风险 = 75 × 0.0011 = **0.08** → 仍然是蓝色，但安全系数大幅提升。

**结论**：原本橙色（较高风险）的作业，通过两道工程/管理屏障和一道培训屏障，残余风险降到了几乎可忽略的蓝色。小王截图发给厂长，厂长点头批准作业——但要求必须按写的措施执行，因为屏障的健康度**直接依赖于措施的落实**。

---

## 5b.8 小结

| 概念 | 比喻 | 核心公式/逻辑 | 所在文件 |
|------|------|--------------|---------|
| **威胁链** | 射向顶事件的箭 | AcciMap 层级加权平均 | `shared/services/accimapInference.js` + `standardRiskMatrix.js` |
| **预防屏障** | 四道战壕 | 工程 / 管理 / 培训 / 兜底 | `standardRiskMatrix.js` |
| **屏障健康度** | 战壕牢不牢 | 0.2 + 0.5(措施) + 0.15(车间) + 0.1(班组) + 0.05(双责) | `standardRiskMatrix.js` |
| **屏障失效概率** | 战壕被突破的概率 | `Π(1 - healthScore_i)` | `standardRiskMatrix.js` |
| **残余风险** | 战壕全塌后还剩多少 | `initialRiskValue × barrierFailureProbability` | `standardRiskMatrix.js` |
| **穿透概率** | 箭真正射中结的概率 | `threatProbability × barrierFailureProbability` | `standardRiskMatrix.js` |
| **风险点编辑** | 实时造战壕的工棚 | `RiskPointEditor.vue` 的 preview 计算属性 | `RiskPointEditor.vue` |
| **风险管控报告** | 全厂战壕总览图 | `generateRiskControlReport()` 按残余风险分组 | `src/services/riskControlReport.js` |

**下一章**，我们将回到"预测与多源融合"——当 BN、GNN、分析师给出不同的概率时，系统如何融合出一个最可信的答案。

---

*本章核心代码文件：*
- [`src/stores/standardRiskMatrix.js`](../../src/stores/standardRiskMatrix.js)
- [`shared/services/accimapInference.js`](../../shared/services/accimapInference.js)
- [`src/components/RiskPointEditor.vue`](../../src/components/RiskPointEditor.vue)
- [`src/services/riskControlReport.js`](../../src/services/riskControlReport.js)
