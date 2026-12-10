# 特种气体后果评估物理模型选型对比（A10）

> **生成时间：** 2026-07-25（v1.2 改进计划 A10）
> **关联代码：** `server/python/special_gas/consequence_model.py`
> **当前实现状态：** 阈值比对（threshold comparison），未集成物理扩散模型
> **本文档定位：** 渐进式改进的"选型路线图"，避免过度承诺；当前代码引用此文档说明升级路径

## 1. 当前实现（v1）

`consequence_model.py#evaluate_consequence` 仅做阈值比对：
- 输入：观测浓度 ppm + 阈值参考（带来源定位的 IDLH / TLV / PEL 等）
- 输出：`thresholdCrossings` 列表 + `eventTree: {ignition: 'conditional-branch', probability: None}`
- 限制（已在代码 `limitations` 字段标注）：
  - 未估计点燃概率
  - 不预测人员伤亡
  - 不计算扩散范围

## 2. 候选物理模型对比

| 模型 | 适用场景 | 数学复杂度 | 数据需求 | 开源实现 | 适合 S4J 阶段 |
|---|---|---|---|---|---|
| **阈值比对（当前）** | 已知浓度的快速后果判定 | O(n) | 阈值表 | 内置 | ✅ 已实现 |
| **高斯羽流模型** | 轻气/中性浮力气体，开放空间连续/瞬时释放 | 中（解析解） | 风速/稳定度/源强 | `pydispers` / 自实现 | 中期升级 |
| **Britter-McQuaid 重气模型** | LNG/氯气等重气，重力扩散主导 | 中（经验图表） | 源强/密度比 | 自实现查表 | 中期升级 |
| **室内完全混合模型** | 室内泄漏，通风有限 | 低（解析解） | 房间体积/换气次数 | 自实现 | 中期升级 |
| **区域模型（Zone Model）** | 多房间分层 | 中高 | 房间拓扑/通风 | CFAST（NIST） | 后期升级 |
| **CFD 模型（FLACS/PHAST）** | 复杂几何/障碍物，爆炸超压 | 高（数值求解） | 几何/网格/边界条件 | 商业授权 | 不适合（授权成本） |

## 3. 选型决策

### 3.1 当前阶段（v1）：保留阈值比对
**理由：**
- 竞赛场景关注"风险预警 + 决策辅助"，阈值比对足以支撑"是否越过 IDLH/PEL"判定
- 物理扩散模型需要现场气象/几何数据，S4J 现有数据集不含此类输入
- 引入扩散模型会大幅增加 Python 依赖与计算时间，不符合"流畅性优先"约束

### 3.2 中期升级路线（v2，竞赛后）
按以下优先级排序：
1. **室内完全混合模型**：实现成本低（解析解），覆盖"受限空间作业中毒"场景
   - 参考：ASHRAE Standard 62.1通风计算
2. **高斯羽流模型**：覆盖"露天罐区泄漏"场景
   - 参考：Turner (1994) Workbook of Atmospheric Dispersion Estimates
3. **Britter-McQuaid 重气模型**：覆盖"氯气/LNG 重气扩散"场景
   - 参考：Britter & McQuaid (1988) Workbook on the Dispersion of Dense Gases

### 3.3 不采用方案
- **CFD 模型（FLACS/PHAST）**：商业授权成本高，单次模拟分钟级，不符合流畅性约束
- **机器学习代理模型**：需要大量历史事故数据训练，数据量不足

## 4. 代码侧引用

`consequence_model.py` 文件头注释引用此文档，明确：
- 当前为阈值比对
- 物理扩散模型为后期升级路线（参见本文档 §3.2）
- UI 文案保持"后果评估"但补充说明"当前为阈值比对"

## 5. 参考文献

- Britter, R. E., & McQuaid, J. (1988). *Workbook on the Dispersion of Dense Gases*. HSE.
- Turner, D. B. (1994). *Workbook of Atmospheric Dispersion Estimates*. CRC Press.
- ASHRAE. (2019). *Standard 62.1: Ventilation for Acceptable Indoor Air Quality*.
- CCPS. (2000). *Guidelines for Chemical Process Quantitative Risk Analysis* (2nd ed.). Wiley-AIChE.
