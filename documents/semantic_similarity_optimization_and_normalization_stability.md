# 语义相似度性能优化与归一化算法稳定性评估

> 面向 S4J「层链化工事故系统安全分析平台」的 SBERT 语义相似度子系统的改进方案与风险评估。
> 所有结论均基于对本仓库实际代码的审计（`server/similarity_worker.py`、`server/embeddingCache.js`、`server/reverseTraceService.js`、`server/services/workbench/retrievalService.js`、`server/applicationRuntime.js`、`server/bn_common.py`，以及已缓存模型 `paraphrase-multilingual-MiniLM-L12-v2` 的 `config.json`）。

---

## 0. 现状审计（先说结论：大部分"优化"其实已经做了）

在开方案之前，先把已经存在的东西讲清楚——避免重复造轮子。

| 你提到的方向 | 当前代码是否已实现 | 具体位置 / 现状 |
|---|---|---|
| **缓存机制** | ✅ 已实现（且设计合理） | `server/embeddingCache.js`：整个候选语料的 embeddings **只编码一次**，按 `dataset_signature`（含模型名）落盘到 `data/python-cache/emb_*.json`，之后每个事故只取自身与语料的向量在 Node 内算余弦。预热从 O(N²) 降到一次 O(N)。 |
| **向量检索替代** | ✅ 已实现（精确余弦） | `embeddingCache.js` 的 `computeSemanticSimilarities` / `scoreQueryAgainstAccidents` 就是"向量检索"；516 条规模下**精确余弦比任何 ANN 库都快且正确**。 |
| **两阶段 / 粗筛** | ✅ 部分实现 | `reverseTraceService.js` 先用关键词把候选砍到 ≤100 条再送 SBERT；`retrievalService.js` 用 **BM25 + 语义 混合**，BM25 兜底。 |
| **模型轻量化 / ONNX / 量化 / 蒸馏** | ❌ 未实现 | 模型仍是 12 层多语言 MiniLM，纯 PyTorch CPU 推理，无 ONNX、无 int8 量化、无蒸馏。 |
| **持久化 worker（避免每次重载模型）** | ✅ 已实现 | `applicationRuntime.js:1123` 注册 `similarity` worker 池，模型常驻内存。 |

**真正剩下的瓶颈（按影响排序）：**

1. **冷启动 / 缓存未命中时的 encode 传输是 JSON 浮点** —— `similarity_worker.py:91-92` 把 516×384 个 float 用 `.tolist()` 序列化成 JSON 字符串（约 2.5–3.5 MB），Node 端再解析成数组再转 `Float32Array`。这是**最大的、最便宜可优化点**。
2. **`poolSize: 1`**（`applicationRuntime.js:1128`）—— 并发的相似度请求会排队，单模型单进程。
3. **模型不是中文优化模型** —— `paraphrase-multilingual-MiniLM-L12-v2` 是 12 层、384 维、约 118M 参数、~470MB 的**多语言**模型，对中文化工事故文本既慢又未必最优。
4. **无 ONNX / 量化 / 线程调优** —— 纯 CPU 推理没用上 `onnxruntime`、`int8` 量化、`torch.set_num_threads`。

> 注意：`embeddingCache.js` 里调用的是 `similarity_service.py`，但 `runPythonService` 把 `similarity_service.py` 和 `similarity_worker.py` **都路由到同一个 `similarity` worker 池**（`applicationRuntime.js:1172-1174`），实际跑的是支持 `mode:'encode'` 的 `similarity_worker.py`。所以缓存层是**正常工作**的，不是 bug。那个 `similarity_service.py` 是历史遗留的一-shot 脚本，已退化为别名。

---

## 1. 性能改进方案（按性价比排序）

> 难度：★低成本/低风险 ★★中等 ★★★需训练或较大改动。
> 收益：对"单条查询端到端延迟"或"冷启动耗时"的改善估计（CPU 环境，516 条语料）。

| # | 方案 | 预期收益 | 代价/风险 | 改动点 | 难度 |
|---|---|---|---|---|---|
| 1 | **预加热缓存（启动即编码语料）** | 消除用户首次查询的"卡顿感"（冷编码从"用户等待"移到"启动后台"） | 几乎为零；启动略变慢 | `applicationRuntime.js` 初始化后异步调用 `ensureAccidentEmbeddings` | ★ |
| 2 | **embeddings 二进制传输（base64 float32 替代 JSON 浮点）** | encode 传输体积 ↓~3×，解析更快、内存更低 | 需改 worker 输出 + 缓存解析；签名不变 | `similarity_worker.py:91-92`、`embeddingCache.js` | ★ |
| 3 | **换中文小模型（bge-small-zh-v1.5）** | 推理 ~2–3× 更快，中文语义更准 | 维度变 512，需重编码（**缓存签名已含模型名，自动失效**）；需联网或本地有该模型 | `similarity_worker.py:22`、`embeddingCache.js:10` 的 `EMBED_MODEL` | ★★ |
| 4 | **ONNX Runtime / OpenVINO 推理** | CPU 推理 ~2–3× 加速 | 需导出 ONNX 并改 worker 推理后端 | `similarity_worker.py` 推理段 | ★★ |
| 5 | **int8 动态量化** | 模型体积 ↓~50%，推理 ↑~1.5× | 轻微精度损失（余弦相似度对量化不敏感，可接受） | 导出/加载时量化 | ★★ |
| 6 | **线程与进程并行调优** | 单条编码更快 | 调参，需实测 | worker 内 `torch.set_num_threads`、intra-op 并行 | ★ |
| 7 | **增大 similarity worker 池（1→2）** | 并发查询不再排队 | 内存 ×N（每 worker 一份模型） | `applicationRuntime.js:1128` `poolSize` | ★ |
| 8 | **知识蒸馏 / 剪枝（MiniLM→4 层学生）** | 推理 ~3× 更快 | 需标注数据 + 训练管线；工程量大 | 新增蒸馏脚本 | ★★★ |
| 9 | **FAISS/annoy 向量索引** | 当前 516 条**无收益**（精确余弦已最优）；仅在语料 ≥1万条时才有意义 | 引入依赖、增加复杂度 | 仅当规模化时 | ★★（暂不必要） |

### 1.1 预加热缓存（最便宜的体验优化）
在 `applicationRuntime.js` 完成 Python 注册、拿到 `runPythonService` 后，异步触发一次全量语料编码：

```js
// 启动后（不阻塞监听端口）后台预热
setTimeout(() => {
  getAllAccidents().then((all) => {
    if (all?.length) ensureAccidentEmbeddings(all, runPythonService).catch((e) =>
      console.warn('[embed预热] 失败（首次查询将按需编码）:', e.message))
  })
}, 0)
```

### 1.2 embeddings 二进制传输（最大纯收益点）
当前 `similarity_worker.py` 的 `encode`：
```python
emb = model.encode(texts, convert_to_tensor=True, show_progress_bar=False)
return {"status": "ok", "embeddings": emb.cpu().numpy().tolist()}   # ← 516×384 浮点全变 JSON
```
改为 float32 小端字节 + base64（体积 ↓~3×，Node 端一次 `Buffer` 转换即可拿到 `Float32Array`）：
```python
import base64
arr = emb.cpu().numpy().astype('<f4')
return {"status": "ok", "dtype": "f4", "shape": list(arr.shape),
        "data": base64.b64encode(arr.tobytes()).decode('ascii')}
```
Node 端 `embeddingCache.js` 解析：
```js
import { Buffer } from 'node:buffer'
function decodeFloats(result) {
  const buf = Buffer.from(result.data, 'base64')
  const out = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
  const [n, dim] = result.shape
  const map = new Map()
  for (let i = 0; i < n; i++) map.set(ids[i], out.subarray(i * dim, (i + 1) * dim))
  return map
}
```
落盘缓存也可改为二进制 `.bin`（按 signature 命名），加载时直接 `readFileSync` → `Float32Array`，进一步省去 JSON 解析。

### 1.3 换中文小模型（推荐首选模型层优化）
`paraphrase-multilingual-MiniLM-L12-v2` 是**多语言**模型，对中文并非最优且偏重。候选：

| 模型 | 参数量 | 维度 | 特点 |
|---|---|---|---|
| `bge-small-zh-v1.5`（**推荐**） | ~24M | 512 | 中文 SOTA 小模型，比 MiniLM 快 2–3× 且中文更准 |
| `m3e-base` | ~110M | 768 | 中文好，但更大更慢 |
| `text2vec-base-chinese` | ~110M | 768 | 中文好，同上 |
| `paraphrase-multilingual-MiniLM-L12-v2`（现状） | ~118M | 384 | 多语言，中文非最优 |

切换只需改两处常量（`embeddingCache.js:10` 的 `EMBED_MODEL` 与 `similarity_worker.py:22` 的 `MODEL_NAME`），**缓存签名已包含模型名，旧缓存自动失效、无需手动清理**。注意维度变化（384→512）只影响向量长度，代码用 `shape` 自适应即可。

### 1.4–1.6 ONNX / 量化 / 线程（组合拳，约再 2–4×）
- **ONNX**：用 `sentence-transformers` + `onnxruntime` 导出 encoder 的 ONNX，CPU 上通常 2–3×。
- **int8 量化**：` optimum`/PyTorch 动态量化对 Transformer 编码器友好，余弦相似度对 ±1e-3 级误差不敏感，质量基本无损。
- **线程**：worker 进程内 `torch.set_num_threads(N)`（N=物理核数），避免 PyTorch 默认占满核导致与其他 worker 争抢。

### 1.7 并发池
单用户离线工作站 `poolSize:1` 够用；若前端会并发触发多处相似度（如同时打开多个面板），可升到 2，代价是内存多一份模型（~470MB/份）。

### 1.8 蒸馏（高阶，可选）
用现有 516 条事故文本作训练对（同事故类型/致因为正、异类为负），蒸馏一个 4 层、256 维的学生模型，推理可再快 ~3×。工程量最大，建议**在前述 1–7 都做完仍不满足时再考虑**。

### 1.9 关于"向量检索替代"
你现在用的就是向量检索（缓存 embeddings + 精确余弦）。**516 条规模下精确计算是正确且最快的选择**，上 FAISS/annoy 反而增加复杂度和微小误差。只有当语料增长到 1 万条以上、单次要扫全量时，才值得引入 FAISS（CPU `IVF`）做近似检索。

---

## 2. 归一化算法长期稳定性评估

### 2.0 先澄清一个命名坑（重要）
本仓库里的 `server/bn_common.py` 中的 **"BN" = Bayesian Network（贝叶斯网络）**，和你要问的 **Batch Normalization（批归一化）完全不是一回事**。前者是概率图模型（你项目里用它做事故致因推理），后者是神经网络里的一种层归一化技术。下面分开说，别混了。

### 2.1 当前语义相似度管线里"实际的归一化"是什么
只有两类，且**都和 Batch Normalization 无关**：

1. **L2 归一化（余弦准备）** —— `embeddingCache.js:56` 的 `normalize()`：把每个 embedding 除以它的模长。这是**纯数学变换，没有可学习参数、没有统计量、完全确定性**。算 1 次和算 1 万次结果一模一样，不存在"用久了变差"。
2. **冻结 SBERT 内部的 LayerNorm** —— Transformer（BERT 架构）用的是 **LayerNorm**（`config.json` 里 `layer_norm_eps: 1e-12`），不是 BatchNorm。预训练模型的 LayerNorm 权重是**冻结的**，推理时只做前向、不更新任何均值/方差。同样确定性、无漂移。

**结论（你最关心的那句话）：在"预训练编码器 + 余弦相似度"这套用法下，归一化是永久稳定的，不会因为长期运行而出现精度降级或推理质量下降。** 现有实现不需要为"稳定性"做任何额外防护。

### 2.2 如果你未来要"训练"带 BatchNorm 的模型（微调 / 下游风险分类器）
那就要认真评估 Batch Normalization 的稳定性了。下面说清风险和保障——因为你的数据特征（小样本、分布会随新事故流入而漂移）恰恰是 BatchNorm 最容易出问题的场景。

**BatchNorm 为什么会"长期变差"：**
- **风险 A：train/eval 模式错配**。BatchNorm 训练时用**当前 batch 的均值/方差**，推理时用训练阶段累计的 **running_mean/running_var**。如果推理前忘了 `model.eval()`，就会拿单条/小 batch 的噪声统计去归一化 → 输出抖动、质量骤降。这是最常见的"推理质量下降"根因。
- **风险 B：小批量方差爆炸**。BatchNorm 依赖足够大的 batch 来估计均值方差。你的事故数据只有 **516 条**，且 `bn_common.py` 里 BN 结构学习的阈值就是 200（样本 <200 直接退化为专家先验）。若用这么少的数据训练带 BN 的网络，running 统计本身就不可靠。
- **风险 C：分布漂移（沉默退化）**。running_mean/running_var 是在**训练分布**上算的。化工事故语料会不断新增新型事故（领域漂移），陈旧的运行统计不会报错，只会让相似度/分类**悄悄变差**——这正是你担心的"长期精度降级"，而且最难发现。
- **风险 D：变长 / 领域偏移**。文本编码成定长向量后若输入长度分布变化，BN 也会失准。

**保障稳定性的措施清单：**
1. **推理前强制 `model.eval()`**，并把所有 BN 层 `eval()` 作为发布前检查项（最好写进 CI 断言）。
2. **优先用 LayerNorm / GroupNorm 而非 BatchNorm** 处理变长或小样本数据——它们不依赖 batch 统计，对漂移鲁棒得多。Transformer 选 LayerNorm 就是这个道理。
3. **若要保留 BatchNorm**：只在 batch 足够大（≥32，理想 ≥64）且训练/推理分布一致时用；对小数据集宁可用 `BatchNorm` 的 `track_running_stats=False` + 推理时走 batch 统计（不推荐），或直接换 GroupNorm。
4. **监控运行统计漂移**：定期（如每次数据更新后）重算 running_mean/running_var，或做"分布一致性检验（如 KS 检验）"，漂移超阈值就重训/重标定。
5. **黄金集回归测试**：固定一组"已知相似/不相似"的事故对（golden set），每次模型或依赖更新后自动跑一遍，断言相似度排序不退化。这能**先于用户发现沉默的质量下降**。
6. **版本钉死 + 缓存签名隔离**：像现在 `embeddingCache.js` 把模型名写进 `dataset_signature` 一样，把模型版本/哈希钉进产物标识，任何更换都自动失效旧缓存，避免"新旧模型结果混用"的幽灵 bug。
7. **固定随机种子 + 输入长度不变式**：保证可复现；对文本做最大长度截断/填充策略固定，避免长度分布漂移放大 BN 误差。

---

## 3. 推荐落地顺序 + 怎么量化"耗时"

**先量再改**（避免凭感觉）：
- 在 `similarity_worker.py` 的 `handle` 内对 `encode` 打点：`t0=time.time()` 前后取差，打印 `encode N texts in X.XXs`；Node 端在 `ensureAccidentEmbeddings` 记录"模型加载 + 全量编码"耗时。先拿到基线（预计冷启动全量编码 516 条约 5–15s，主要花在 CPU 推理 + JSON 序列化）。

**落地顺序（性价比优先）：**
1. **1.2 二进制传输** + **1.1 预加热**（★，半天搞定，直接削掉冷启动卡顿和序列化开销）。
2. **1.3 换 bge-small-zh-v1.5**（★★，改两个常量 + 本地放模型，中文更快更准）。
3. **1.6 + 1.4 + 1.5**（★★，ONNX + int8 + 线程调优，再 2–4×）。
4. 如仍不够 → **1.7 并发池**，最后才考虑 **1.8 蒸馏**。
5. **归一化**：当前用法无需改动；把 §2.2 的"黄金集回归 + 版本钉死"作为**长期质量护栏**写进 CI，防患于未然。

---

## 4. 我可以继续帮你做的
- 直接实现 **1.1 + 1.2**（预加热 + 二进制传输），给出可跑的 diff 并跑一次前后耗时对比。
- 帮你把模型常量切到 `bge-small-zh-v1.5` 并验证中文相似度质量不降（用现有 516 条做抽样对照）。
- 写一份"黄金集相似度回归测试"脚本，作为长期稳定性护栏。

告诉我先从哪一步动手即可。
