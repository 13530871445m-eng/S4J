# 第一阶段基础方法文献元数据核验

**核验日期：** 2026-07-13  
**查询来源：** Crossref REST API `https://api.crossref.org/works/{doi}`  
**查询原因：** `parallel-cli`、`PARALLEL_API_KEY`、`OPENROUTER_API_KEY` 在当前环境均不可用，因此按 research-lookup 的降级原则使用 DOI 元数据服务。

## 已核验记录

1. Jens Rasmussen. “Risk management in a dynamic society: a modelling problem.” *Safety Science*, 1997. DOI: `10.1016/S0925-7535(97)00052-0`.
2. Stephen Robertson, Hugo Zaragoza. “The Probabilistic Relevance Framework: BM25 and Beyond.” *Foundations and Trends in Information Retrieval*, 2009. DOI: `10.1561/1500000019`.
3. Nils Reimers, Iryna Gurevych. “Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks.” *EMNLP-IJCNLP 2019*. DOI: `10.18653/v1/D19-1410`.
4. Edwin B. Wilson. “Probable Inference, the Law of Succession, and Statistical Inference.” *Journal of the American Statistical Association*, 1927. DOI: `10.1080/01621459.1927.10502953`.
5. Glenn W. Brier. “Verification of Forecasts Expressed in Terms of Probability.” *Monthly Weather Review*, 1950. DOI: `10.1175/1520-0493(1950)078<0001:VOFEIT>2.0.CO;2`.

## 使用边界

- 文献存在和方法来源已通过 DOI 元数据核验。
- 该核验不等同于平台实现已经复现论文或达到验证门槛。
- 模型只有在独立验证报告通过后才能从 `research` 提升为 `qualified`。
- 标准条款仍需以合法取得的正式版本单独核验，不能用论文引用替代标准一致性验证。
