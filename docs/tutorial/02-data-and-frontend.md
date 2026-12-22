# 第2章：数据导入与前端基础

> **本章目标**：理解用户上传的 Excel 文件是怎么变成网页上的“星星和线”的。我们会从文件解析、数据入库、图谱渲染三个环节，一步一步揭开这个魔法。

---

## 2.1 第一步：Excel 文件进入系统

你打开 S4J 工作台，进入“高级工具 → 事故数据导入”，选择一份 Excel 文件。接下来发生了什么？

### 白话比喻

想象 Excel 是一本厚厚的字典，里面记载着几十起化工事故的档案。前端是“前台收件员”，它只做最基础的拆封：确认文件能打开、读出第一个工作表、把首行当作表头。真正的归档、去重和后续分析，交给后端“档案室”。

### 代码层面：DataImportPanel 与 workspaceImport

入口组件是 [`src/components/workbench/DataImportPanel.vue`](../../src/components/workbench/DataImportPanel.vue)，它把文件交给 [`src/stores/workspaceImport.js`](../../src/stores/workspaceImport.js)：

```javascript
// src/stores/workspaceImport.js（importFile 核心逻辑）
async function importFile(file) {
  if (!file) throw new Error('请选择要导入的数据文件。')

  // ① 按需加载 xlsx，避免首屏体积变大
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })

  // ② 当前上传入口只读取第一个工作表
  const sheetName = workbook.SheetNames?.[0]
  if (!sheetName) throw new Error('数据文件中没有可读取的工作表。')

  // ③ 首行作为表头，后续每行变成一个对象（键 = 中文列名）
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' })
  if (rows.length === 0) throw new Error('数据文件中没有可导入的记录。')

  // ④ 发送到后端，由后端写入 SQLite
  result.value = await importAccidents(rows, file.name || 'manual-import')
  return result.value
}
```

**逐行解读**：
1. **按需加载**：`await import('xlsx')` 是动态导入，只有用户真的打开导入面板时才加载解析库。
2. **读取工作表**：`file.arrayBuffer()` 把浏览器里的文件读成二进制，`XLSX.read` 再翻译成工作簿对象。
3. **首行作表头**：`sheet_to_json` 默认把第一行当作字段名。比如表头是“事故名称 / 事故类型 / 死亡人数”，每一行就会变成 `{ 事故名称: '…', 事故类型: '…', 死亡人数: 4 }`。
4. **提交后端**：`importAccidents` 在 [`src/services/backendApi.js`](../../src/services/backendApi.js) 里，实际请求 `POST /api/accidents/import`。

后端路由在 [`server/routes/accidents.js`](../../server/routes/accidents.js)：

```javascript
// server/routes/accidents.js（导入路由）
router.post('/api/accidents/import', async (req, res, url) => {
  const body = await readJsonBody(req)
  const items = Array.isArray(body.items) ? body.items : []
  if (items.length === 0) {
    sendJson(res, 400, { message: '未提供事故数据。' })
    return
  }

  // 以 external_id 为键做 upsert：同 ID 覆盖，新 ID 插入
  const saveResult = saveAccidents(items, body.sourceName || 'manual-import')
  if (saveResult.changed) scheduleAnalysisWarmup(`import:${body.sourceName}`)
  sendJson(res, 200, { ok: true, count: items.length, ...saveResult })
})
```

写入逻辑在 [`server/database.js`](../../server/database.js) 的 `saveAccidents`：它把整条事故对象序列化进 `payload` 字段，并用 `external_id` 做唯一键。重复导入同一份文件不会产生重复事故，但相同 ID 会覆盖运行库里已有档案，包括尚未回写正式快照的原因和 AcciMap 修订。

### 种子数据的“复杂解析”在哪里？

项目首次启动时，只有空库才会从 `server/workspace/accidents.json` 读取内置事故，不经过上传入口。已有运行库不会在重启时被正式快照覆盖。删除 SQLite 后，尚未导出的运行库修订会丢失。

而项目自带的 Excel 种子解析逻辑——自动挑工作表、识别表头行、把中文列名映射成标准字段、自动补齐 AcciMap 原因——在 [`server/seedData.js`](../../server/seedData.js) 的 `parseSeedExcel` 里。它是早期前端解析逻辑的后端版本，只用于种子数据导入，不参与日常上传。

> **当前边界**：上传入口假设“第一行是表头、列名就是字段名”。如果拿到一份表头在前几行、或者列名不规范的 Excel，需要先整理，或扩展 `workspaceImport.js` 的解析逻辑。

---

## 2.2 第二步：事故档案变成“节点和边”

现在数据已经在 SQLite 里了。用户在事故列表里选中一起事故，工作台会请求一次分析，后端把事故拆成一张**因果图**：事故是中心，周围连着直接原因、系统条件、后果。

### 白话比喻

想象你要把一份事故档案画成一张“侦探墙”：
- 事故本身贴一张最大的纸（**事件节点**）。
- 每条直接原因贴一张小纸条（**直接原因节点**）。
- 设备、间接原因等背景条件贴另一种纸条（**条件节点**）。
- 可能造成的后果再贴一种纸条（**后果节点**）。
- 然后用箭头把“条件 → 直接原因 → 事件 → 后果”连起来。

这张图不是前端“凭感觉”画的，而是后端按证据字段构建的。

### 代码层面：buildCausalGraph

建图函数在 [`server/services/workbench/causalGraph.js`](../../server/services/workbench/causalGraph.js)：

```javascript
// server/services/workbench/causalGraph.js（buildCausalGraph 节选）
function evidenceNode({ id, label, type, accidentId, sourceField, evidenceRefs, algorithmVersion }) {
  return {
    id,
    label,
    type,
    evidenceKind: 'case-field',
    caseIds: accidentId ? [String(accidentId)] : [],
    sourceField,                 // 这个节点来自哪一列，例如“直接原因”
    evidenceRefs,                // 证据引用，例如 case:123:直接原因
    validationStatus: 'research',
    algorithmVersion
  }
}

export function buildCausalGraph(accident = {}, options = {}) {
  const nodes = []
  const edges = []
  const eventId = `event:${accident.id || 'selected'}`

  // ① 事件节点
  nodes.push(evidenceNode({
    id: eventId,
    label: accident.事故类型 || accident.事故名称 || '事故事件',
    type: 'event',
    accidentId: accident.id,
    sourceField: accident.事故类型 ? '事故类型' : '事故名称',
    algorithmVersion
  }))

  // ② 条件节点：设备、间接原因
  // ③ 直接原因节点
  // ④ 后果节点
  // ⑤ 按“条件/原因 → 事件 → 后果”补边

  return { nodes: nodes.slice(0, 25), edges }
}
```

**和早期版本的区别**：
1. **建图搬到后端**：早期前端有一个 `convertToGraph` 大方法；现在前端不再自己拼节点，只负责渲染后端返回的 `analysis.trace.graph`。
2. **每个节点带证据**：节点不只有名字，还带 `sourceField`（来自哪一列）、`evidenceRefs`（证据引用）、`algorithmVersion`（算法版本）。这让图上每个点都能追溯到原始事故记录。
3. **有上限**：后端只保留前 25 个节点，避免大图拖垮浏览器；前端还会再裁一次边。
4. **类型固定**：`event`（事故事件）、`direct-cause`（直接原因）、`condition`（系统条件）、`consequence`（事故后果），前端按类型决定形状和颜色。

### 谁把图组装进分析结果？

[`server/services/workbench/traceEngine.js`](../../server/services/workbench/traceEngine.js) 负责“溯源”这一步：它读取事故的 AcciMap 原因、直接/间接原因、相似案例，再调用 `buildCausalGraph` 生成图，最后和层级信息一起放进 `analysis.trace`。

[`server/services/workbench/analysisBundle.js`](../../server/services/workbench/analysisBundle.js) 再把 `analysis`、`warning`、`trace`、`prediction`、`occurrenceRisk` 打包成一个完整分析包，通过 `/api/workbench/analysis` 返回给前端。

---

## 2.3 第三步：vis-network 与聚合气泡

数据有了，网页上的图是怎么画出来的？当前工作台有两套视觉：

1. **单起事故的因果图**：[`src/components/SelectedAccidentCausalGraph.vue`](../../src/components/SelectedAccidentCausalGraph.vue)
2. **事故总览的聚合气泡**：[`src/components/BubbleAggregateCanvas.vue`](../../src/components/BubbleAggregateCanvas.vue)

### 3.1 vis-network：画因果图

[`SelectedAccidentCausalGraph.vue`](../../src/components/SelectedAccidentCausalGraph.vue) 是当前的“主关系图”组件。它的核心逻辑分三步：

#### ① 按需加载图谱引擎

```javascript
// src/components/SelectedAccidentCausalGraph.vue（初始化节选）
const { Network, DataSet } = await props.networkLoader()   // 默认动态 import('vis-network/standalone')

const nodes = new DataSet(limitedNodes.map((node) => ({
  ...node,
  shape: node.type === 'event' ? 'diamond'
       : node.type === 'consequence' ? 'box'
       : 'dot',
  size: node.type === 'event' ? 28 : 20,
  // 按节点类型设置主题色
})))

const edges = new DataSet(limitedEdges.map((edge) => ({
  ...edge,
  arrows: 'to',
  smooth: { enabled: true, type: 'cubicBezier', roundness: 0.24 }
})))
```

只有用户真的打开“事故溯源”页签时，才加载 vis-network，首屏不会为图谱付出体积代价。

#### ② 使用分层布局，而不是力导向

```javascript
network = new Network(containerRef.value, { nodes, edges }, {
  layout: {
    hierarchical: {
      enabled: true,
      direction: 'LR',          // 从左到右
      sortMethod: 'directed',   // 按边的方向排序
      levelSeparation: 170,
      nodeSpacing: 120,
      treeSpacing: 180
    }
  },
  physics: { enabled: false }   // 关掉物理模拟，布局稳定、可复现
})
```

早期版本使用 `forceAtlas2Based` 力导向布局，节点会像弹簧一样慢慢稳定；现在的因果图强调“层级和方向”，所以改成从左到右的分层布局，并关闭物理模拟。这样每次打开的图形一致，不会因为随机初始位置而“长歪”。

#### ③ 点击节点看证据

```javascript
bind('click', (event) => {
  const nodeId = event.nodes?.[0]
  selectedNode.value = limitedNodes.find((node) => String(node.id) === String(nodeId)) || null
})
```

点击某个节点后，画面右侧会展开证据面板，显示：

- 证据类型（`evidenceKind`）
- 证据引用（`evidenceRefs`，例如 `case:123:直接原因`）
- 验证状态（`validationStatus`）
- 来源字段（`sourceField`）
- 案例 ID、算法版本

这就是“图上的每个点都能解释清楚它从哪来”的设计。

> **规模控制**：组件最多渲染 25 个节点、40 条边。超出部分不会画出来，避免一张图里几百个点互相遮挡。

### 3.2 聚合气泡：节点太多怎么办？

总览页不画具体因果链，而是用 [`BubbleAggregateCanvas.vue`](../../src/components/BubbleAggregateCanvas.vue) 画一张“气泡地图”：每个气泡代表一类事故或一个聚合维度，气泡大小表示数量或风险权重。

```javascript
// BubbleAggregateCanvas.vue 的输入
defineProps({
  bubbleData: { type: Array, default: () => [] }
})

// 用户点击气泡时向外抛出下钻事件
const emit = defineEmits(['drilldown'])
```

组件用原生 Canvas 绘制，带悬停提示和稳定动画。点击气泡会触发 `drilldown`，由父组件把视图切换到该类事故的详细列表。它和 vis-network 的分工是：

| 视图 | 组件 | 用途 |
|------|------|------|
| 聚合总览 | `BubbleAggregateCanvas.vue` | 先看全局分布，点击下钻 |
| 单事故因果图 | `SelectedAccidentCausalGraph.vue` | 再看具体致因链和证据 |

---

## 2.4 小结：数据旅程复盘

现在我们把前面三步串起来，看看一份 Excel 文件是如何走完从“死数据”到“活图谱”的旅程的：

```
用户上传 Excel
  ↓
DataImportPanel.vue 读取文件
  ↓
workspaceImport.importFile()：xlsx 读取第一个工作表 + 首行作表头
  ↓
POST /api/accidents/import → saveAccidents() → SQLite（external_id upsert）
  ↓
用户选中一起事故 → POST /api/workbench/analysis
  ↓
analysisBundle.js 组装 analysis / warning / trace / prediction / occurrenceRisk
  ↓
traceEngine.js + causalGraph.js 生成 { nodes, edges }
  ↓
WorkbenchResultDrawer 的“事故溯源”页签
  ↓
SelectedAccidentCausalGraph.vue 用 vis-network 分层渲染
  ↓
用户点击节点 → 右侧证据面板显示来源与验证状态
```

**下一章**，我们将深入了解这个系统最核心的算法之一——**贝叶斯网络（BN）**。当你选中一起事故，系统是如何像医生问诊一样，推断出最可能的原因路径的？
