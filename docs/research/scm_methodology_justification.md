# SCM 因果推断方法论支撑文献

**编制日期：** 2026-07-25
**适用范围：** S4J 层链化工事故系统安全分析平台因果推断模块（`src/services/causal/`、`server/causal_service.py`）

## 概述

S4J 平台在事故链构建与情景推演环节采用结构因果模型（Structural Causal Model, SCM）作为方法论基础。相较于纯概率图模型（如贝叶斯网络仅刻画变量间的联合分布），SCM 通过结构方程显式编码因果生成机制，使得平台具备以下能力：

1. **因果发现**：从历史事故数据中识别变量间的因果方向与邻接结构，而非仅学习条件独立性。
2. **反事实推理**：在“若某屏障提前失效”等假设情景下，估算从未观测到的反事实结果。
3. **干预分析**：通过 do-演算评估具体干预措施（如增设传感器、更换工艺）对事故后果的因果效应。

平台在 Python 算法层引入 `pgmpy`、`dowhy`、`causal-learn` 三个库分别承担贝叶斯网络结构学习、SCM 估计与因果发现任务，其方法学依据见下列分节文献。

## 一、因果发现（PC / GES 算法）

因果发现模块通过约束式与评分式两类算法从观测数据中恢复因果图结构，作为 SCM 的图结构先验。

### 1. Pearl, J. (1995). Causal diagrams for empirical research.

- **作者：** Pearl, J.
- **年份：** 1995
- **标题：** Causal diagrams for empirical research.
- **出处：** Biometrika, 82(4), 669-688.
- **DOI：** 10.1093/biomet/82.4.669
- **在本项目中的应用：** 奠定有向无环图（DAG）作为因果假设表达工具的理论基础。S4J 在 `src/services/causal/scmCounterfactual.js` 与 `server/causal_service.py` 中以 DAG 编码 AcciMap 六层风险因素之间的因果方向，并据此判断是否满足 d-分离条件，为后续反事实推理提供图结构依据。

### 2. Spirtes, P., Glymour, C., & Scheines, R. (1991). From probability to causality.

- **作者：** Spirtes, P., Glymour, C., & Scheines, R.
- **年份：** 1991
- **标题：** From probability to causality.
- **出处：** Philosophical Studies, 64(1), 1-36.
- **DOI：** 10.1007/BF00355789
- **在本项目中的应用：** PC 算法的理论原典。S4J 通过 `causal-learn` 的 PC 实现对历史事故特征矩阵执行条件独立性检验，输出候选因果骨架，再由领域规则（AcciMap 层级约束）剪枝，得到与安全工程语义一致的因果图。

### 3. Spirtes, P., Glymour, C., & Scheines, R. (2000). Causation, Prediction, and Search (2nd ed.).

- **作者：** Spirtes, P., Glymour, C., & Scheines, R.
- **年份：** 2000
- **标题：** Causation, Prediction, and Search (2nd ed.).
- **出处：** MIT Press, Cambridge, MA.
- **ISBN：** 978-0262284158
- **在本项目中的应用：** 系统化论述基于约束的因果发现算法（PC、FCI）的完备性与正确性条件。S4J 在因果图构建报告（`src/services/causalMetrics.js`）中引用其因果充分性假设讨论，明确告知用户当存在未观测混杂时因果方向判定的不确定性。

### 4. Chickering, D. M. (2002). Optimal structure identification with greedy search.

- **作者：** Chickering, D. M.
- **年份：** 2002
- **标题：** Optimal structure identification with greedy search.
- **出处：** Journal of Machine Learning Research, 3, 507-554.
- **DOI：** 10.1162/153244303321897725
- **在本项目中的应用：** GES（Greedy Equivalence Search）算法的原始出处，证明在 BIC 评分下 GES 满足一致渐近最优性。S4J 在样本量充足（≥200）的子场景中调用 `causal-learn` 的 GES 实现作为 PC 算法的交叉验证，以评分式结果校验约束式结果的稳健性。

## 二、反事实推理（Twin Network / 后门调整）

反事实模块基于已识别的因果图，估算干预效应与个体反事实结果。

### 5. Pearl, J. (2009). Causality: Models, Reasoning and Inference (2nd ed.).

- **作者：** Pearl, J.
- **年份：** 2009
- **标题：** Causality: Models, Reasoning and Inference (2nd ed.).
- **出处：** Cambridge University Press.
- **ISBN：** 978-0521895606
- **在本项目中的应用：** SCM 的体系化教科书，系统论述 do-演算、后门准则、前门准则与结构反事实的三步法（ abduction / action / prediction ）。S4J 在 `src/services/causal/scmCounterfactual.js` 中实现“若关键屏障失效，事故等级会如何变化”的反事实查询时，遵循 Pearl 第 7 章的反事实计算流程；在 `dowhy` 调用层使用后门调整估计平均因果效应（ACE）。

### 6. Balke, A., & Pearl, J. (1994). Counterfactual probabilities: Computational methods, bounds and applications.

- **作者：** Balke, A., & Pearl, J.
- **年份：** 1994
- **标题：** Counterfactual probabilities: Computational methods, bounds and applications.
- **出处：** In Uncertainty in Artificial Intelligence (UAI 1994), pp. 46-54. Morgan Kaufmann.
- **DOI：** 10.1016/B978-1-55860-332-5.50011-7
- **在本项目中的应用：** Twin Network（孪生网络）方法的原始出处，用于在不可识别的反事实查询下计算概率上下界。S4J 在样本不足以唯一确定结构方程参数时，采用 Balke-Pearl 线性规划界给出反事实概率区间，并在 `src/services/causal/scmCounterfactual.js` 的输出中明确标注为“区间估计”而非点估计。

### 7. Hill, A. P. (1965). The environment and disease: association or causation?

- **作者：** Hill, A. P. (Sir Austin Bradford Hill)
- **年份：** 1965
- **标题：** The environment and disease: association or causation?
- **出处：** Proceedings of the Royal Society of Medicine, 58(5), 295-300.
- **DOI：** 10.1177/003591576505800503
- **在本项目中的应用：** Hill 九准则为观察性研究中“关联 ≠ 因果”的经典判据。S4J 在因果发现结果的可视化（`src/components/SelectedAccidentCausalGraph.vue`）中附带因果边的强度证据摘要时，参考 Hill 准则中的时序性、剂量反应、合理性等维度辅助安全工程师审阅，避免将纯统计相关性误读为因果机制。

## 三、风险分级与事故分类标准

因果推断的输出最终需对接到我国法定事故等级与分类标准，才能在生产安全场景中落地。

### 8. GB 6441-1986《企业职工伤亡事故分类》

- **发布机构：** 国家标准局
- **年份：** 1986
- **标准号：** GB 6441-1986
- **状态：** 已被 GB 6441-2025《生产安全事故分类与编码》全部代替（2026-07-01 实施）
- **在本项目中的应用：** S4J 历史事故数据集（`public/data/accidents.json`、`server/workspace/accidents.json`）的事故类型字段沿用 GB 6441-1986 的 20 类基本事故分类体系（物体打击、车辆伤害、机械伤害、起重伤害、触电、淹溺、灼烫、火灾、高处坠落、坍塌、冒顶片帮、透水、放炮、火药爆炸、瓦斯爆炸、锅炉爆炸、容器爆炸、其他爆炸、中毒和窒息、其他伤害）。该分类作为因果图节点离散取值空间的领域约束。注意：分类维度应以现行 GB 6441-2025 为准，本项目在迁移完成前保留 1986 版分类以便历史数据兼容，详见 `docs/research/research_accident_grade_standards_20260715.md`。

### 9. 国务院令第493号《生产安全事故报告和调查处理条例》

- **发布机构：** 中华人民共和国国务院
- **年份：** 2007
- **文号：** 国务院令第493号
- **状态：** 现行
- **在本项目中的应用：** 其第三条规定了生产安全事故的四个等级阈值（特别重大、重大、较大、一般）。S4J 在 `server/services/workbench/accidentGrade.js` 与 `shared/config/gb6441Categories.js` 中将事故等级判定严格对齐第三条阈值（“以上”含本数、“以下”不含本数），因果推断模块输出的“事故后果等级”作为反事实推理的目标变量时，其取值空间即由本条例定义。

## 四、样本量限制与方法边界说明

S4J 当前历史事故样本规模（演示集约 40 条，完整集目标 <200 条）显著低于因果发现算法的渐近一致性所需样本量。在此条件下：

- **统计功效弱**：PC/GES 算法在 <200 样本下容易产生多余的因果边（假阳性）或漏掉弱因果边（假阴性），因果方向的判定尤其不稳定。
- **结果属探索性**：所有由因果发现算法输出的因果图均应视为“探索性假设”而非“确认性结论”，必须经安全工程师结合 AcciMap 领域知识人工复核后才能进入下游推理。
- **反事实区间化**：在样本不足以唯一确定结构方程参数时，反事实查询结果以 Balke-Pearl 上下界区间形式呈现，不输出虚假的点估计精度。
- **降级策略**：当样本量 <50 或条件独立性检验失败率 >30% 时，平台自动降级为基于领域规则与贝叶斯网络（pgmpy）的条件概率推断，不强行输出 SCM 因果结论，相关降级逻辑见 `server/serviceFallbacks.js`。

参考文献的元数据核验记录另见 `docs/research/research_foundational_methods_crossref_20260713.md`；事故等级与国家标准核查记录另见 `docs/research/research_accident_grade_standards_20260715.md`。
