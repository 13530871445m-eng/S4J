"""
特种气体后果评估（v1.2 A10 文档化）

当前实现（v1）: 阈值比对（threshold comparison）
  - 输入: 观测浓度 ppm + 阈值参考（IDLH/TLV/PEL 等，带来源定位）
  - 输出: thresholdCrossings 列表 + eventTree 占位
  - 限制: 不估计点燃概率、不预测人员伤亡、不计算扩散范围

后期升级路线（v2，竞赛后）: 物理扩散模型
  - 室内完全混合模型 → 高斯羽流 → Britter-McQuaid 重气模型
  - 详见选型对比文档: docs/research/research_special_gas_models.md
  - UI 文案保持"后果评估"，但需在说明中标注"当前为阈值比对"

参考:
  - CCPS (2000) Guidelines for Chemical Process Quantitative Risk Analysis, 2nd Ed.
  - Britter & McQuaid (1988) Workbook on the Dispersion of Dense Gases
"""


def evaluate_consequence(payload):
    references = payload.get('thresholdReferences') or []
    if not references:
        return {
            'status': 'data-insufficient',
            'code': 'THRESHOLD_REFERENCE_REQUIRED',
            'thresholdCrossings': [],
            'limitations': ['缺少带来源定位的阈值，未执行后果判定']
        }
    concentration = payload.get('concentrationPpm')
    if concentration is None and payload.get('series'):
        concentration = max(float(item.get('ppm', 0.0)) for item in payload['series'])
    if concentration is None:
        return {'status': 'data-insufficient', 'code': 'CONCENTRATION_REQUIRED', 'thresholdCrossings': []}
    crossings = []
    for reference in references:
        value = reference.get('valuePpm')
        source_ref = reference.get('sourceRef')
        source_locator = reference.get('sourceLocator')
        if value is None or not source_ref or not source_locator:
            return {'status': 'data-insufficient', 'code': 'THRESHOLD_REFERENCE_INCOMPLETE', 'thresholdCrossings': []}
        crossings.append({
            'id': reference.get('id', ''),
            'label': reference.get('label', ''),
            'valuePpm': float(value),
            'observedPpm': float(concentration),
            'crossed': float(concentration) >= float(value),
            'sourceRef': source_ref,
            'sourceLocator': source_locator
        })
    return {
        'status': 'complete',
        'materialId': payload.get('materialId'),
        'thresholdCrossings': crossings,
        'eventTree': {'ignition': 'conditional-branch', 'probability': None},
        'limitations': [
            '未估计点燃概率，也不预测人员伤亡',
            '当前为阈值比对，未集成物理扩散模型（升级路线见 docs/research/research_special_gas_models.md）'
        ]
    }

