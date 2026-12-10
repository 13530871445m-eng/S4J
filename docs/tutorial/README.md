# S4J 算法小白教程：从零开始读懂化工事故分析平台

> **目标读者**：零基础用户。你不需要懂编程、不需要懂机器学习，只需要有好奇心和耐心，就能看懂这份教程。
>
> **学习目标**：理解 S4J（层链化工事故系统安全分析平台）里每一个算法是干什么的，以及当你在前端点下按钮时，数据是如何在前端 → 后端 → Python 算法引擎 → 回到屏幕之间流动的。

---

## 目录导航

| 章节 | 标题 | 内容概要 |
|------|------|----------|
| 第1章 | [系统概览与架构](01-overview.md) | 用“餐厅后厨”比喻理解 Vue 前端、Node.js 后端、Python 大厨和 SQLite 冰箱如何协作 |
| 第2章 | [数据导入与前端基础](02-data-and-frontend.md) | Excel 怎么变成网页上的“星星和线”，vis-network 图谱的魔法 |
| 第3章 | [贝叶斯网络（BN）—— 最强大脑](03-bayesian-network.md) | 像医生问诊一样推断事故原因，以及“如果当初换了设备会怎样” |
| 第4章 | [因果推断与级联 —— 多米诺骨牌](04-causal-inference.md) | 事故的六层楼、多米诺骨牌效应、抄作业补全缺失信息、平行宇宙计算器 |
| 第5章 | [风险评分与矩阵 —— 给事故打分](05-risk-scoring.md) | 五色风险矩阵、AHP+熵权组合赋权、CCPS 严重度、LEC（参考）、Bow-tie 引入 |
| 第5.5章 | [Bow-tie 左侧预防屏障评估](05b-bowtie-left.md) | 蝴蝶结防线模型、威胁链、四道屏障、健康评分、残余风险与穿透概率 |
| 第6章 | [预测与多源融合 —— 三个臭皮匠](06-prediction-and-fusion.md) | 相似案例经验分布 + Wilson 区间，以及“多源融合工具已写好但尚未接入”的真实状态 |
| 第7章 | [相似度检索与案例推理 —— 翻旧账](07-similarity-and-cbr.md) | 搜索引擎找相似事故、画像比对、语义读心术 |
| 第8章 | [趋势预测与 GNN —— 未来和关系网](08-trend-and-gnn.md) | 像预测股市一样预测事故趋势，以及朋友圈影响力传播模型 |
| 第9章 | [监测数据与 AI —— 实时链路与外援](09-sensor-and-ai.md) | 仿真遥测如何生成快照并触发预警，以及 LLM 不可用时的本地兜底 |
| 第10章 | [完整流程复盘](10-full-flow.md) | 从打开工作台到导出报告，一条路径串起所有前后端交互，并标注“已接入 / 未接入”边界 |

---

## 版本与组件映射

本教程以 **S4J 2.1.0 工作台**为基准。第 2、6、7、8、9、10 章已按当前 `WorkbenchPage` 架构校对；其余章节保留算法讲解，代码片段为教学简化示例，实际入口以下表为准。

| 旧版名称（教程早期稿） | 当前实现 |
|------|------|
| `MainPage.vue` | `src/views/WorkbenchPage.vue` |
| `chart.vue` | `src/components/SelectedAccidentCausalGraph.vue`（vis-network 因果图）+ `src/components/BubbleAggregateCanvas.vue`（聚合气泡） |
| `traceResult.vue` / `EarlyWarningPanel.vue` | `src/components/WorkbenchResultDrawer.vue`（分析 / 监测预警 / 溯源 / 后果预测四个页签）|
| `sensorStore.js` / `sensorService.js` | `src/stores/workbenchTelemetry.js` + `src/services/workbenchApi.js` + `server/services/workbench/telemetry/` |
| `visData.js`（前端大 store） | `shared/services/accimapInference.js`、`src/stores/workbenchOverview.js`、`workbenchAnalysis.js`、`workbenchTelemetry.js` |
| `src/config/accimapLevels.js` | `shared/config/accimapLevels.js` |

---

## 阅读建议

1. **按顺序读**：每一章都建立在前面的基础之上，尤其是第1、2章是理解后续算法的地基。
2. **版本提示（重要）**：如果你使用的是最新版 S4J，读完第 5 章后**请务必接着读第 5.5 章**。因为 Bow-tie 左侧预防屏障评估已取代 LEC 成为系统日常分析的核心风险模型，跳过它会对后续章节中的风险等级、残余风险、屏障健康度等概念感到困惑。
3. **不要跳过比喻**：每个算法的“白话比喻”是理解核心思想的钥匙，读完比喻再回头看技术名称，会发现它们其实没那么可怕。
4. **跟着代码走**：教程中会出现很多代码片段，但都是经过精简的（通常 5~15 行），并且带有逐行中文注释。它们的作用是告诉你：**当用户点了某个按钮，计算机到底执行了哪一行指令**。
5. **准备一杯茶**：内容很多，但每一步都讲得很细。慢慢来，一定能懂。

---

*本教程基于 S4J 项目真实代码编写。除标注“教学简化”的片段外，文中的文件路径均对应当前代码库；算法概念与实现位置如有重构，以上表映射为准。*
