# SBERT 语义相似度模型选型对比（A11）

> **生成时间：** 2026-07-25（v1.2 改进计划 A11）
> **关联代码：** `server/similarity_worker.py`、`shared/config/algorithmConfig.js`
> **当前默认模型：** `paraphrase-multilingual-MiniLM-L12-v2`
> **本文档定位：** 模型选型透明化，配合 `similaritySemanticModel` 可切换配置

## 1. 候选模型对比

| 模型 | 维度 | 中文表现 | 推理速度 | 模型大小 | 适用场景 |
|---|---|---|---|---|---|
| `paraphrase-multilingual-MiniLM-L12-v2` | 384 | 中 | 快（~5x） | ~120MB | 多语言轻量，当前默认 |
| `bge-large-zh-v1.5` | 1024 | 优 | 中 | ~1.3GB | 中文专业场景，需高质量相似度 |
| `bge-base-zh-v1.5` | 768 | 优 | 中快 | ~400MB | 中文通用，平衡速度与质量 |
| `m3e-base` | 768 | 优 | 中 | ~400MB | 中文通用，M3E 团队训练 |
| `m3e-small` | 512 | 良 | 快 | ~200MB | 中文轻量 |
| `text2vec-base-chinese` | 768 | 良 | 中 | ~400MB | 中文轻量，原 shibing624 |
| `GritLM/grit-7b` | 4096 | 优 | 慢 | ~14GB | 学术研究，不适合生产 |

## 2. 选型决策

### 2.1 当前默认：`paraphrase-multilingual-MiniLM-L12-v2`
**理由：**
1. **多语言支持**：S4J 数据集可能含中英混合事故描述（如 GB 标准引用英文文献时）
2. **轻量快速**：384 维 + 6 层 Transformer，CPU 推理速度适合交互式场景
3. **许可证友好**：Apache 2.0，无商用限制
4. **Sentence-Transformers 官方推荐**：作为多语言场景的入门模型

**已知不足：**
- 中文专业术语（如"放炮"、"瓦斯爆炸"等 1986 旧分类）的语义捕捉弱于纯中文模型
- 384 维在大型案例库上检索精度略低于 1024 维模型

### 2.2 推荐升级路径（按场景）
| 场景 | 推荐模型 | 理由 |
|---|---|---|
| 竞赛答辩演示 | 保持默认 | 推理速度流畅，避免大模型加载延迟 |
| 纯中文案例库 + 精度优先 | `bge-large-zh-v1.5` | 中文 SOTA，1024 维检索精度高 |
| 纯中文 + 速度优先 | `m3e-base` 或 `bge-base-zh-v1.5` | 768 维平衡速度与质量 |
| 受限内存环境 | `m3e-small` | 512 维 + 200MB，资源占用低 |

### 2.3 不采用方案
- `GritLM/grit-7b`：14GB 模型不适合生产部署
- 闭源 API 模型（OpenAI embedding-3-small 等）：违反"本地可运行"约束

## 3. 配置切换机制

### 3.1 配置点
`shared/config/algorithmConfig.js`：
```js
export const ALGO_MODE_DEFAULT = {
  ...
  similaritySemanticModel: 'paraphrase-multilingual-MiniLM-L12-v2'
}
```

### 3.2 Python 端读取
`similarity_worker.py` 通过环境变量 `SBERT_MODEL_NAME` 读取，缺省使用代码默认值：
```python
MODEL_NAME = os.environ.get("SBERT_MODEL_NAME", "paraphrase-multilingual-MiniLM-L12-v2")
```

### 3.3 切换流程
1. 修改 `algorithmConfig.js#similaritySemanticModel` 字段
2. 重启后端时设置环境变量 `SBERT_MODEL_NAME=<new-model>`
3. 首次加载新模型需要下载（受 `SBERT_LOAD_TIMEOUT` 控制）

## 4. 性能基准（参考值）

> 测试环境：Intel i7-12700H CPU，32GB RAM，无 GPU

| 模型 | 加载时间 | 100 句对相似度计算 | 内存占用 |
|---|---|---|---|
| paraphrase-multilingual-MiniLM-L12-v2 | ~3s | ~0.4s | ~500MB |
| bge-base-zh-v1.5 | ~6s | ~1.2s | ~1.2GB |
| bge-large-zh-v1.5 | ~12s | ~3.5s | ~3.5GB |

## 5. 参考文献

- Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks. EMNLP-IJCNLP 2019. DOI: `10.18653/v1/D19-1410`
- Xiao, S., et al. (2023). C-Pack: Packaged Resources To Advance General Chinese Embedding. arXiv:2309.07597. (BGE series)
- Chen, J., et al. (2023). M3E: Moka Massive Mixed Embedding. GitHub: moka-ai/m3e.
- Shibing624. (2023). text2vec: A Toolkit for Text to Vector. GitHub: shibing624/text2vec.
