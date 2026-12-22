# 第8章：趋势预测与 GNN —— 未来和关系网

> **本章目标**：理解 S4J 如何"看未来"和"看关系"。我们会讲两个看似无关、实则互补的算法：ARIMA 趋势预测（像看股市 K 线一样预判事故频率）和 GNN 图神经网络（像分析朋友圈影响力一样找出事故原因网络里的关键节点）。

---

## 8.1 ARIMA / Holt-Winters 趋势预测

### 白话比喻

想象你是一位安全主管，手里有过去 10 年的事故记录。你想知道：**明年、后年、大后年，我们厂大概还会发生多少起事故？** 这时候你需要一位"预言家"。ARIMA 和 Holt-Winters 就是两位预言家，它们不看水晶球，只看历史数据的规律。

- **ARIMA** 像一位数学家，他觉得"今年的事故数 = 去年的趋势 + 去年的随机波动 + 一点惯性"。
- **Holt-Winters** 像一位老厂长，他觉得"事故数不光有趋势，还有惯性推动"。

两位预言家同时出马，系统会把他们的预测都展示给你，让你心里有数。

### 解决什么问题

没有趋势预测，安全管理永远是"事后诸葛亮"——事故发生了才救火。有了 ARIMA，你可以：
- 提前三年预判事故高发态势
- 在资源有限的情况下，优先把预算投向预测中风险最高的年份
- 检验"今年的事故数是不是异常偏高"（比如预测明年应该是 3 起，结果发生了 8 起，说明有系统性隐患）

### 当前接入状态

先说清楚边界：趋势预测已经接到工作台总览的年度趋势区。结果抽屉仍保持四个标签页，不单独开“风险趋势”页。

- 后端路由：[`server/routes/services.js`](../../server/routes/services.js) 提供 `POST /api/trend/forecast`。
- Python 实现：[`server/trend_service.py`](../../server/trend_service.py)。
- 前端桥接：[`src/services/backendApi.js`](../../src/services/backendApi.js) 的 `fetchTrendForecast`。
- 界面入口：[`src/components/workbench/RiskCockpitPanel.vue`](../../src/components/workbench/RiskCockpitPanel.vue) 的“外推未来 3 年事故起数”。预测值是历史计数外推，不是发生概率。

### 调用方式

界面已经按总览里的年度计数调用 `fetchTrendForecast`。若要在别处复用，先按年份聚合：

```javascript
// 调用示例
const byYear = new Map()
for (const accident of accidents) {
  const year = Number(accident.年 || String(accident.时间 || '').slice(0, 4))
  if (!Number.isFinite(year) || year <= 0) continue
  byYear.set(year, (byYear.get(year) || 0) + 1)
}
const years = [...byYear.keys()].sort((a, b) => a - b)
const counts = years.map((year) => byYear.get(year))
const forecast = await arimaForecast(years, counts, 3)  // 预测未来 3 年
```

`arimaForecast` 本身非常简洁：

```javascript
// src/services/trend/arimaBridge.js
export async function arimaForecast(years, counts, steps = 3) {
  try {
    const data = await apiJson('/trend/forecast', {
      method: 'POST',
      body: JSON.stringify({ years, counts, steps })
    })
    if (data.status === 'ok') return data
    throw new Error(data.message || 'unknown')
  } catch (e) {
    console.warn('[arima] 降级为空结果:', e.message)
    return { status: 'fallback', holt_winters: [], arima: [], slope: 0 }
  }
}
```

看到那个 `catch` 块了吗？这就是 S4J 的"双保险"哲学——**即使 Python 环境没装好，界面也不会崩溃**，只是拿不到预测值。

#### 后端：把请求转交给时间序列服务

后端路由在 [`server/routes/services.js`](../../server/routes/services.js)：

```javascript
// server/routes/services.js（节选）
router.post('/api/trend/forecast', async (req, res, url) => {
  let body
  try {
    body = await readJsonBody(req)
    const allAccidents = typeof getAllAccidents === 'function' ? getAllAccidents() : []
    const years = Array.isArray(body?.years) ? body.years : []
    const counts = Array.isArray(body?.counts) ? body.counts : []
    const steps = Number(body?.steps) > 0 ? Number(body.steps) : 3
    const historicalSeries = buildTrendForecastResponse({ accidents: allAccidents }).forecast
    const result = await runPythonService('trend_service.py', {
      years: years.length > 0 ? years : historicalSeries.map((item) => item.year),
      counts: counts.length > 0 ? counts : historicalSeries.map((item) => item.count),
      steps
    })
    if (['missing', 'error', 'failed'].includes(result?.status)) {
      throw new Error(result.message || result.reason || 'trend_service.py returned an error status')
    }
    sendJson(res, 200, { status: 'ok', ...result })
  } catch (e) {
    sendJson(res, 503, { status: 'fallback', message: e.message, forecast: [] })
  }
})
```

`runPythonService` 把 `{years, counts, steps}` 通过标准输入（stdin）喂给 `trend_service.py`，再把 Python 的标准输出（stdout）解析成 JSON 返回。注意请求里没带年份和计数时，后端会自己从当前事故库聚合出一份历史序列，所以这个接口也可以“无参调用”。

#### Python：真正的数学计算

```python
# server/trend_service.py（核心逻辑，节选）
years = req.get("years", [])
counts = req.get("counts", [])
steps = int(req.get("steps", 3))

trend_threshold = get_threshold("trend")   # 默认 8
if len(years) < trend_threshold or len(counts) < trend_threshold:
    # 样本太少：不做 ARIMA，直接退化为简单移动平均
    print(json.dumps({
        "status": "ok",
        "trend_method": "sma_fallback",
        "sma": simple_moving_average_forecast(counts, steps=steps),
        "holt_winters": [],
        "arima": []
    }))
    sys.exit(0)

# ① 把原始数组转成 pandas 的"时间序列"对象
s = pd.Series(counts, index=pd.PeriodIndex(years, freq="Y"))

# ② Holt-Winters 加性趋势预测
hw_model = ExponentialSmoothing(s, trend="add", seasonal=None).fit(optimized=True)
out["holt_winters"] = [float(x) for x in hw_model.forecast(steps=steps).tolist()]

# ③ ARIMA：先做 ADF 平稳性检验，再自动定阶
adf_pvalue = float(adfuller(counts, autolag="AIC")[1])
d = 0 if adf_pvalue < 0.05 else 1          # 平稳则 d=0，否则差分一次

# 优先 pmdarima.auto_arima，装不上就用 statsmodels 网格搜索 AIC 最小的 (p, d, q)
arima_result = fit_arima(s)
out["arima"] = arima_result["forecast"]
out["arima_order"] = arima_result["order"]
out["trend_method"] = arima_result["method"]
out["adf_pvalue"] = adf_pvalue
```

**逐段解读**：
1. **样本阈值**：少于 8 个年度数据点时，ARIMA 的定阶没有统计意义，直接退化成“最近 3 年均值”的简单移动平均（SMA），并标记 `trend_method: 'sma_fallback'`。
2. `pd.Series(counts, index=pd.PeriodIndex(years, freq="Y"))`：把 `[2, 3, 5]` 和 `[2021, 2022, 2023]` 打包成一个“每年一个数据点”的时间序列。
3. `ExponentialSmoothing(s, trend="add", seasonal=None)`：Holt-Winters 加性趋势模型。`seasonal=None` 表示不考虑季节性（化工事故通常没有明显的春夏秋冬周期性）。
4. **ADF 检验**：`adfuller` 返回的 p 值小于 0.05 时认为序列平稳，差分阶数 `d = 0`；否则 `d = 1`。
5. **自动定阶**：`fit_arima` 优先用 `pmdarima.auto_arima`；如果没安装 pmdarima，就在 `p, q ∈ [0, 3]` 的网格里枚举，取 AIC 最小的组合；如果 ARIMA 整体失败，再退回 SMA。

两个模型都会输出 `aic`（赤池信息准则），数值越小表示拟合越好。前端不直接展示它，但它决定了网格搜索时选哪组阶数。

#### 渲染：当前没有专门的界面

前面已经说明：工作台目前没有“风险趋势”标签页，所以不存在 `EarlyWarningPanel.vue` 里的预测卡片。趋势接口返回的结构如下，接入界面时直接按这个结构渲染即可：

```json
{
  "status": "ok",
  "trend_method": "arima_auto",
  "arima_order": [1, 1, 1],
  "adf_pvalue": 0.032,
  "holt_winters": [4.1, 4.3, 4.5],
  "arima": [3.8, 3.6, 3.4],
  "aic_holt": 18.2,
  "aic_arima": 16.5
}
```

如果两个模型的预测差距很大，说明历史数据的规律不够强，预测只能作为参考，不能当作安全投入的硬依据。

### 两个小例子

**例 1：只有 5 年数据（会触发降级）**

| 年份 | 事故数 |
|------|--------|
| 2019 | 2 |
| 2020 | 3 |
| 2021 | 2 |
| 2022 | 5 |
| 2023 | 4 |

把 `{years: [2019,…,2023], counts: [2,3,2,5,4], steps: 3}` 发给后端。因为 5 < 阈值 8，Python 不会硬跑 ARIMA，而是返回：

```json
{
  "status": "ok",
  "trend_method": "sma_fallback",
  "note": "样本量 5 <8，降级为简单移动平均",
  "sma": [3.67, 3.67, 3.67],
  "holt_winters": [],
  "arima": []
}
```

这是刻意设计的保守行为：**数据不够就不假装能预测**。

**例 2：有 10 年数据（正常预测）**

假设 2014–2023 年事故数依次为 `[3,2,4,3,5,4,6,5,4,6]`，请求 `steps=3`。Python 返回：

```json
{
  "status": "ok",
  "trend_method": "arima_grid_search",
  "arima_order": [1, 0, 1],
  "adf_pvalue": 0.041,
  "holt_winters": [6.2, 6.4, 6.6],
  "arima": [5.9, 6.0, 6.1],
  "aic_holt": 28.7,
  "aic_arima": 27.9
}
```

这意味着：
- Holt-Winters 认为事故数还会缓慢上升（6.2 → 6.4 → 6.6）；
- ARIMA 的预测更平缓（5.9 → 6.0 → 6.1）；
- ARIMA 的 AIC 略小（27.9 < 28.7），拟合稍好一些。

两个模型的方向一致，说明“事故数维持在高位”这个结论相对稳健；如果两者方向相反，就应当只把它当作提示信号，而不是决策依据。

---

## 8.2 GNN 图神经网络 —— 朋友圈影响力传播

### 白话比喻

想象你把所有事故原因拉进一个微信群。每个原因是一个"群成员"，它们之间的关系是"互相@"——如果原因 A 和原因 B 经常在同一批事故里同时出现，就认为 A "@" 了 B。

现在问题是：**群里谁最有影响力？** 不是说话最多的那个人，而是被最多大 V @ 的那个人。GNN（图神经网络）就是一套"影响力计算引擎"：它不只数谁出现了多少次，还看谁和"已经很有影响力的人"关系好。

比如"设备老化"本身可能不算最高频原因，但如果它总是和"维护不足""超期服役"这些高危原因一起出现，GNN 就会给它打上高影响力标签——因为**它处于风险网络的枢纽位置**。

### 解决什么问题

传统统计只看单个原因的出现频率（"设备老化出现了 20 次，所以很危险"）。但现实世界的事故是网络化的：
- 设备老化 → 导致泄漏 → 遇到明火 → 爆炸
- 培训不足 → 操作失误 → 阀门开错 → 超压

GNN 能捕捉这种**结构关系**。某些原因之所以危险，不是因为它自己多常见，而是因为它连接了很多其他危险原因，就像社交网络里的"关键意见领袖"（KOL）。

### 界面与接口

#### 前端：GNN 管理面板

GNN 训练不是工作台主流程的一部分，而是放在“高级工具”里按需加载：[`src/components/workbench/AdvancedToolsWorkspace.vue`](../../src/components/workbench/AdvancedToolsWorkspace.vue) 在用户拥有 `model.manage` 权限时展示“GNN 管理”，再用 `defineAsyncComponent` 懒加载 [`src/components/GnnTrainingPanel.vue`](../../src/components/GnnTrainingPanel.vue)。

面板通过 [`src/stores/gnnAdmin.js`](../../src/stores/gnnAdmin.js) 访问后端：

```vue
<!-- src/components/GnnTrainingPanel.vue（交互逻辑节选） -->
<script setup>
import { useGnnAdminStore } from '@/stores/gnnAdmin.js'

const store = useGnnAdminStore()
const syntheticCount = ref(100)   // ① 用户可调：合成多少张图来扩充训练集
const sourceDir = ref('')         // ② GNN 源码目录（PyTorch Geometric 工程路径）

async function startTraining() {
  try {
    const result = await store.start({
      sourceDir: sourceDir.value.trim(),
      syntheticCount: Number(syntheticCount.value || 0)
    })
    Notify.create({
      type: result?.status === 'blocked' ? 'warning' : 'positive',
      message: result?.message || '训练请求已提交'
    })
  } catch (error) {
    Notify.create({ type: 'negative', message: error.message })
  }
}

// ③ 面板打开且有任务运行时，每 5 秒刷新一次训练记录
function startPolling() {
  pollTimer = setInterval(() => {
    store.loadRuns().catch(() => {})
  }, 5000)
}
</script>
```

**操作步骤**：
1. 用户填写“源码目录”（指向一个包含 PyG 训练代码的文件夹，留空则使用后端默认目录）
2. 用户填写“合成样本数”（默认 100，表示在真实图之外再造 100 张合成图扩充训练集）
3. 点击“开始训练”
4. 前端每 5 秒询问后端一次：“训练完了吗？”

#### 后端：组装命令，启动子进程

路由在 [`server/routes/gnn.js`](../../server/routes/gnn.js)，真正的调度逻辑在 [`server/applicationRuntime.js`](../../server/applicationRuntime.js) 的 `startGnnTraining`：

```javascript
// server/applicationRuntime.js（startGnnTraining 节选）
async function startGnnTraining(options = {}) {
  const exportPayload = buildGnnExportPayload()      // ① 把当前所有事故图导出为 JSON
  const dependencyStatus = await checkGnnDependencies()  // ② 检查 PyTorch/PyG 装好了没
  const runId = createRunId('gnn')                   // ③ 生成唯一任务 ID
  const runDir = getRunDir(runId)
  mkdirSync(runDir, { recursive: true })

  const inputFile = path.join(runDir, 'input_graphs.json')
  const outputFile = path.join(runDir, 'result.json')
  writeJsonFile(inputFile, exportPayload.graphs)     // ④ 把图数据写到文件里

  if (dependencyStatus.missing.length > 0) {
    // ⑤ 缺依赖就直接返回 blocked，不白跑一趟
    const blockedStatus = {
      ...statusBase,
      status: 'blocked',
      message: 'GNN 依赖缺失，请先安装所需的 Python 包后再开始训练。'
    }
    writeRunStatus(runId, blockedStatus)
    return blockedStatus
  }

  // ⑥ 组装命令行参数，启动 Python 子进程
  const child = spawn(
    getPythonExecutable(),
    [
      path.join(__dirname, 'gnn_train_bridge.py'),
      '--input', inputFile,
      '--output', outputFile,
      '--source-dir', options.sourceDir || DEFAULT_GNN_SOURCE_DIR,
      '--synthetic-count', String(Number(options.syntheticCount || 100))
    ],
    { cwd: path.resolve(__dirname, '..'), windowsHide: true }
  )
  // ... 收集 stdout/stderr，进程结束后把结果写入 runDir/status.json
}
```

**逐行解读**：
1. `buildGnnExportPayload()`：把当前 SQLite 里所有事故的邻接矩阵、活跃节点、边列表等导出成 JSON。
2. `checkGnnDependencies()`：检查 `torch`、`torch_geometric`、`numpy` 等依赖是否安装。
3. `createRunId('gnn')`：给这次训练起个唯一名字，方便后续查询。
4. `writeJsonFile(inputFile, ...)`：把图数据落地到磁盘，Python 脚本直接读文件，不用通过 stdin 传大数据。
5. 缺依赖直接 `blocked`——这是 S4J 一贯的“早失败、友好提示”策略。
6. `spawn`：启动 Python 子进程，把输入文件、输出文件、源码目录、合成样本数通过命令行参数传进去。

#### Python：图神经网络的完整训练流水线

Python 端的 `gnn_train_bridge.py` 是整章最复杂的脚本，我们按流水线顺序拆开讲：

```python
# server/gnn_train_bridge.py（核心流程，节选）
def main():
    graphs = load_graphs(Path(args.input))     # ① 加载真实事故图
    real_graphs = []
    for item in graphs:
        real_graphs.append({
            "adj_matrix": np.array(item.get("adj_matrix", []), dtype=np.float32),
            "active_nodes": item.get("active_nodes", []),
            "edges": [tuple(edge) for edge in item.get("edges", [])],
            "severity": { "deaths": item.get("severity", {}).get("deaths", 0),
                          "economic_loss": item.get("severity", {}).get("economic_loss", 0) }
        })

    if not real_graphs:
        return   # 没有真实图，直接失败退出

    # ② 数据增强：合成图只进训练集，绝不进验证集
    synthetic_count = max(0, int(args.synthetic_count))
    synthetic_graphs = generate_synthetic_graphs(real_graphs, num_synthetic=synthetic_count)

    # ③ 真实图按 8:2 划分，验证集只含真实图
    real_dataset = AcciMapDataset(real_graphs)
    real_indices = np.random.permutation(len(real_dataset))
    real_split = max(1, int(len(real_dataset) * 0.8))
    train_real_list = [real_dataset[i] for i in real_indices[:real_split]]
    val_real_list = [real_dataset[i] for i in real_indices[real_split:]] or train_real_list[:1]

    synthetic_dataset = AcciMapDataset(synthetic_graphs)
    synthetic_data_list = [synthetic_dataset[i] for i in range(len(synthetic_dataset))]
    train_data_list = train_real_list + synthetic_data_list

    # 全量数据集（含合成图），仅用于最终节点打分，不用于评估
    dataset = AcciMapDataset(real_graphs + synthetic_graphs)

    # ④ PSO 超参数搜索：用训练集调参，用真实图验证集打分
    device = "cuda" if torch.cuda.is_available() else "cpu"
    best_params, best_mse = pso_optimize(train_data_list, val_real_list, device=device)

    # ⑤ 用最优参数正式训练
    model, train_losses, val_losses, epochs = train_model(
        train_data_list, val_real_list, best_params, device=device
    )

    # ⑥ 两套指标：真实图验证集（可信）+ 混合数据集（仅参考）
    real_val_mae, real_val_rmse = evaluate_model(model, val_real_list, device=device)
    mixed_mae, mixed_rmse = evaluate_model(model, dataset.data_list, device=device)

    # ⑦ 把全量图送进模型，得到每个节点的风险分数
    all_scores, _, _, all_severity = get_all_predictions(model, dataset.data_list, device=device)

    # ⑧ 按事故严重度加权聚合，输出 Top 关键节点
    final_scores = np.zeros(NUM_NODES, dtype=np.float64)
    total_weight = 0.0
    for scores, weight in zip(all_scores, all_severity):
        final_scores += float(weight.item()) * scores.numpy()
        total_weight += float(weight.item())
    if total_weight > 0:
        final_scores /= total_weight
    if final_scores.max() > final_scores.min():
        final_scores = (final_scores - final_scores.min()) / (final_scores.max() - final_scores.min()) * 100

    top_nodes = [
        { "node": int(index + 1), "score": round(float(score), 4) }
        for index, score in sorted(enumerate(final_scores.tolist()), key=lambda item: item[1], reverse=True)[:10]
    ]
```

**逐段解读**：

**① 加载真实图**
每个事故在 AcciMap 里都是一张"图"：`adj_matrix`（邻接矩阵，谁连谁）、`active_nodes`（哪些节点被激活）、`edges`（边列表）、`severity`（严重度，用于后续加权）。

**② 合成图（数据增强）**
如果真实事故只有 10 起，直接训练神经网络会"过拟合"（模型死记硬背书上的例题，考试时遇到新题就不会）。`generate_synthetic_graphs` 通过随机扰动真实图的边和节点，生成若干张"看起来很像真事故"的假图，扩充训练集。

**③ 防数据泄漏的划分**
这是一个容易写错的细节：**合成图只进训练集，验证集只保留真实图**。如果验证集里混入合成图，指标会虚高，无法反映模型对真实事故的泛化能力。因此最终对外引用的指标是 `realValMae` / `realValRmse`，混合数据集上的 `mixedMae` / `mixedRmse` 只作参考。

**④ PSO 超参优化**
这是下一节（8.3）的重点。简单说：GNN 有很多"旋钮"（学习率、隐藏层大小、dropout 概率），PSO 自动帮你拧到最佳位置。

**⑤ 正式训练**
`train_model` 使用 `best_params` 里的超参数训练若干轮（epochs），并监控验证损失。

**⑥ 评估**
用验证集检验模型效果，输出两个指标：
- **MAE**（平均绝对误差）：预测值和真实值差了多少，单位是"起事故"或"万元损失"
- **RMSE**（均方根误差）：对大的误差惩罚更重，反映"离谱预测"的频率

需要说明的是：PSO 调参和最终验证共用同一个真实图验证集，存在模型选择偏置。小样本条件下没有更多数据可切分，脚本会在 `evalNote` 中标注这一点，不把它包装成严格的独立测试集。

**⑦⑧ 加权聚合与 Top 节点**
模型对每张图都会输出每个节点的风险分数。最后按事故的严重度（死亡人数+经济损失）加权平均，归一化到 0-100 分，输出排名最高的 10 个节点。这些节点就是"朋友圈里的 KOL"——处于风险网络枢纽位置的关键原因。

#### 渲染：训练面板上的结果展示

训练完成后，`GnnTrainingPanel.vue` 会展示任务状态、关键节点和指标：

```vue
<div v-for="run in runs" :key="run.runId" class="run-card">
  <div class="run-header">
    <span class="run-id">{{ run.runId }}</span>
    <span class="run-badge" :class="`status-${run.status}`">{{ formatRunStatus(run.status) }}</span>
  </div>
  <div class="run-line"><strong>关键节点：</strong>
    {{ run.result.topNodes.slice(0, 5).map((item) => `C${item.node}:${item.score}`).join(', ') }}
  </div>
  <div class="run-line run-line--real"><strong>真实图验证集（竞赛引用）：</strong>
    MAE {{ run.result.realValMae }}, RMSE {{ run.result.realValRmse }}
  </div>
  <div class="run-line run-line--muted"><strong>混合数据集（仅参考）：</strong>
    MAE {{ run.result.mixedMae }}, RMSE {{ run.result.mixedRmse }}
  </div>
  <div v-if="run.result.warningDetail" class="run-line run-line--warning">
    <strong>小样本警告：</strong>{{ run.result.warningDetail }}
  </div>
</div>
```

你会看到类似这样的输出：

```
关键节点：C12:94.2, C8:88.5, C23:76.1, C5:71.3, C30:68.9
真实图验证集（竞赛引用）：MAE 0.12, RMSE 0.18
混合数据集（仅参考）：MAE 0.08, RMSE 0.11
```

注意两组指标的差别：混合数据集的数字看起来更漂亮，但那是因为里面有合成图；**只有真实图验证集上的指标能作为模型效果依据**。

C12 得分 94.2，意味着原因 12（比如"安全阀失效"）在这个事故网络里的"枢纽影响力"最高，值得优先投入整改资源。这仍然是一种研究性排序，不是经过现场验证的定量风险结论。

### 一个小例子

假设你导入了 10 起真实事故，配置了 `syntheticCount=100`。一次完整训练的流程是：

1. **划分**：10 张真实图按 8:2 切成 8 张训练 + 2 张验证（验证集只有真实图）
2. **增强**：另外生成 100 张合成图，全部加入训练集 → 训练集共 108 张
3. **PSO 搜索**：在训练集上搜参，在 2 张真实验证图上打分，找到最优参数
4. **训练**：用最优参数训练，监控真实验证集的损失
5. **评估**：真实图验证集 MAE=0.12 / RMSE=0.18；混合数据集 MAE=0.08 / RMSE=0.11（仅参考）
6. **输出**：Top 3 关键节点是 C12（安全阀失效，94.2 分）、C8（腐蚀监测不足，88.5 分）、C23（应急培训缺失，76.1 分）

注意第 5 步：只有 2 张真实验证图，指标波动会非常大。面板会在样本过少时给出 `warningDetail`，不要把这种小样本指标当作稳定结论。

安全管理人员看到这份结果，可能会决定：
- 立即更换所有超期服役的安全阀（C12）
- 加装在线腐蚀监测探头（C8）
- 组织全员应急响应演练（C23）

---

## 8.3 PSO 粒子群优化 —— GNN 的调参机器人

### 白话比喻

GNN 有很多"旋钮"：学习率（步子迈多大）、隐藏层大小（脑子有多宽）、dropout（随机忘掉多少知识，防止死记硬背）。手动调参就像炒菜时凭感觉放盐——可能太咸，可能太淡。

PSO（粒子群优化）就像一群蜜蜂在花海里找最甜的那朵花：
- 每只蜜蜂是一个"粒子"，代表一组超参数（比如 `{学习率: 0.01, 隐藏层: 32, dropout: 0.2}`）
- 每只蜜蜂飞一会儿后，会记住自己找到的最甜位置（个体最优）
- 同时整个蜂群会共享一个"全局最甜位置"（全局最优）
- 下一代蜜蜂飞行时，既向自己的经验靠拢，也向群体的经验靠拢
- 飞若干轮后，蜂群 converge 到最甜的那朵花——也就是最优超参数

### 解决什么问题

手动调参费时费力，而且需要深厚的机器学习经验。PSO 让系统自动在参数空间里"摸索"，找到让验证损失最小的那组设置。

### 代码层面

在 `server/gnn_train_bridge.py` 中，PSO 的调用只有一行：

```python
best_params, best_mse = pso_optimize(train_data_list, val_data_list, device=device)
```

`pso_optimize` 函数定义在 GNN 源码目录的 `train/pso.py` 中（这个文件在项目外部，由用户在 `sourceDir` 里指定）。它的职责是：

**输入**：
- `train_data_list`：训练集（PyG Data 列表）
- `val_data_list`：验证集
- `device`：`cuda` 或 `cpu`

**内部逻辑（概念版）**：
1. 定义搜索空间：学习率 ∈ [0.0001, 0.01]，隐藏维度 ∈ {16, 32, 64, 128}，dropout ∈ [0.1, 0.5]
2. 初始化 20 个粒子，每个粒子随机取一组参数
3. 对每个粒子，用它的参数快速训练一个 GNN，计算验证集的 MSE
4. 更新个体最优和全局最优
5. 按 PSO 的速度公式更新每个粒子的位置（即调整参数）
6. 重复 3-5 步 10~20 轮
7. 返回全局最优参数和对应的 MSE

**输出**：
```python
best_params = {
    "learning_rate": 0.005,
    "hidden_dim": 64,
    "dropout": 0.3
}
best_mse = 0.015  # 验证集上的均方误差
```

这些 `best_params` 随后被传给 `train_model`，用于正式训练。

### 降级策略

如果用户的电脑没有安装 PyTorch 或 PyTorch Geometric，`gnn_train_bridge.py` 开头就会检测到：

```python
missing = get_missing_modules()  # 检查 torch, torch_geometric, numpy 等
if missing:
    output_path.write_text(json.dumps({
        "status": "blocked",
        "message": "Missing Python dependencies for GNN training.",
        "missingModules": missing
    }, indent=2), encoding="utf-8")
    return
```

前端收到 `status: blocked` 后，会在训练记录卡片里显示：

```
阻塞原因：torch, torch_geometric
```

并提示用户先安装依赖。这就是 S4J 的"优雅降级"——不是崩溃，而是明确告诉用户"缺什么，怎么补"。

---

## 8.4 小结

| 算法 | 比喻 | 解决什么问题 | 核心文件 | 当前接入状态 |
|------|------|-------------|---------|-------------|
| **ARIMA** | 股市 K 线预言家 | 根据历史事故频率预测未来趋势 | `server/trend_service.py` | 已接到风险驾驶舱“外推未来 3 年事故起数”。结果是历史计数外推，不是发生概率 |
| **Holt-Winters** | 老厂长的经验直觉 | 捕捉事故数的趋势惯性 | `server/trend_service.py` | 同上，由 `/api/trend/forecast` 选择可用方法后在驾驶舱展示 |
| **GNN** | 朋友圈影响力分析 | 找出事故原因网络里的枢纽节点 | `server/gnn_train_bridge.py` / `server/gnn_infer_bridge.py` | 高级工具 → GNN 管理。没有本机模型和源码时，`/api/gnn/similar` 仍是原因重叠检索 |
| **PSO** | 蜜蜂找最甜的花 | 自动搜索 GNN 的最优超参数 | `train/pso.py`（外部源码目录） | 随 GNN 训练一起调用 |

这四个算法共同回答了安全管理的两个终极问题：
1. **时间维度**：未来会怎样？（ARIMA/Holt-Winters）
2. **结构维度**：原因网络里谁最关键？（GNN+PSO）

**下一章**，我们将走出历史数据和数学模型，走进工厂现场——看看温度传感器、压力传感器、可燃气体探测器如何成为 BN 的"实时触角"，让系统从事后分析进化到事前预警。
