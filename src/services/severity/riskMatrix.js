/**
 * CCPS LOPA 5×5 风险矩阵 + GB 6441-2025 伤害程度映射
 * 标准:
 *   - CCPS (Center for Chemical Process Safety) LOPA (Layer of Protection Analysis)
 *     参考: AIChE/CCPS, "Layer of Protection Analysis: Simplified Process Risk Assessment" (2001)
 *   - GB 6441-2025 第 4.2 条 按事故对人身伤害程度分类
 *
 * v1.2 修正:
 *   - 后果标签统一为 CCPS 标准（Negligible/Minor/Moderate/Major/Catastrophic）
 *   - 行标签与结论标签语义对齐
 *   - 增加 4 级风险容忍带（Low/Medium/High/Extreme）
 *   - 增加 GB 6441-2025 伤害程度映射（WSA20001-WSA20004）
 */
// GB 6441-2025 伤害程度编码常量（WSA20001-WSA20004）
// 已核对原文: bioazhun/GB+6441-2025(1).pdf 第 9 页表 2

/**
 * CCPS 5 级后果严重度（行标签）
 * 与 GB 6441-2025 第 4.2 条 4 类伤害程度对齐（重伤=Major，死亡=Catastrophic）
 */
const SEVERITY_ROWS = [
  { id: 1, label: 'Negligible',   cnLabel: '轻微', range: [0, 0.20] },
  { id: 2, label: 'Minor',        cnLabel: '一般', range: [0.20, 0.40] },
  { id: 3, label: 'Moderate',     cnLabel: '较大', range: [0.40, 0.60] },
  { id: 4, label: 'Major',        cnLabel: '严重', range: [0.60, 0.80] },
  { id: 5, label: 'Catastrophic', cnLabel: '灾难', range: [0.80, 1.01] }
]

/**
 * 5 级发生概率（列标签）
 */
const PROBABILITY_COLS = [
  { id: 1, label: 'Improbable', cnLabel: '极不可能', range: [0, 0.10] },
  { id: 2, label: 'Unlikely',   cnLabel: '不太可能', range: [0.10, 0.30] },
  { id: 3, label: 'Occasional', cnLabel: '偶尔',     range: [0.30, 0.55] },
  { id: 4, label: 'Likely',     cnLabel: '可能',     range: [0.55, 0.80] },
  { id: 5, label: 'Frequent',   cnLabel: '频繁',     range: [0.80, 1.01] }
]

/**
 * 5×5 矩阵风险等级（结论标签，与行标签语义对齐）
 * Low < Medium < High < Extreme < Catastrophic
 */
const LEVELS = ['Low', 'Medium', 'High', 'Extreme', 'Catastrophic']
const LEVEL_CN = {
  Low: '低',
  Medium: '中',
  High: '高',
  Extreme: '极高',
  Catastrophic: '灾难'
}

const MATRIX = [
  [LEVELS[0], LEVELS[0], LEVELS[1], LEVELS[1], LEVELS[2]],
  [LEVELS[0], LEVELS[1], LEVELS[1], LEVELS[2], LEVELS[2]],
  [LEVELS[1], LEVELS[1], LEVELS[2], LEVELS[2], LEVELS[3]],
  [LEVELS[1], LEVELS[2], LEVELS[2], LEVELS[3], LEVELS[3]],
  [LEVELS[2], LEVELS[2], LEVELS[3], LEVELS[3], LEVELS[4]]
]

/**
 * CCPS LOPA 4 级风险容忍带
 * riskScore = probability × severity (1-25)
 * 参考: CCPS LOPA (2001) 第 5 章 风险决策准则
 */
const RISK_TOLERANCE_BANDS = [
  { label: 'Low',     cnLabel: '低风险',     range: [1, 3],   action: '可接受，例行管理' },
  { label: 'Medium',  cnLabel: '中风险',     range: [4, 6],   action: '需控制措施' },
  { label: 'High',    cnLabel: '高风险',     range: [8, 12],  action: '需专项治理' },
  { label: 'Extreme', cnLabel: '极高风险',   range: [15, 25], action: '立即停止，需高层审批' }
]

/**
 * GB 6441-2025 伤害程度映射（WSA20001-WSA20004 → 矩阵严重度行）
 * 已核对原文: bioazhun/GB+6441-2025(1).pdf 第 9 页表 2
 */
const GB6441_2025_INJURY_MAPPING = {
  'WSA20001': { severityId: 1, label: 'Negligible',   cnLabel: '零伤亡' },
  'WSA20002': { severityId: 2, label: 'Minor',        cnLabel: '轻伤' },
  'WSA20003': { severityId: 4, label: 'Major',        cnLabel: '重伤' },
  'WSA20004': { severityId: 5, label: 'Catastrophic', cnLabel: '死亡' }
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0))

function locateRow(value) {
  return SEVERITY_ROWS.find((row) => value >= row.range[0] && value < row.range[1]) || SEVERITY_ROWS[SEVERITY_ROWS.length - 1]
}
function locateCol(value) {
  return PROBABILITY_COLS.find((col) => value >= col.range[0] && value < col.range[1]) || PROBABILITY_COLS[PROBABILITY_COLS.length - 1]
}

/**
 * 根据 GB 6441-2025 伤害程度编码获取矩阵严重度行
 * @param {string} wsaCode WSA20001-WSA20004
 * @returns {object} SEVERITY_ROWS 中的一项
 */
export function getSeverityRowByGB6441Code(wsaCode) {
  const mapping = GB6441_2025_INJURY_MAPPING[wsaCode]
  if (!mapping) return SEVERITY_ROWS[0]
  return SEVERITY_ROWS.find((r) => r.id === mapping.severityId) || SEVERITY_ROWS[0]
}

/**
 * 根据 probability 和 severity 计算 5×5 矩阵风险等级
 * @param {number} probability 0-1
 * @param {number} severity 0-1
 * @returns {{level:string,row:object,col:object,score:number,action:string}}
 */
export function getRiskLevelFromMatrix(probability, severity) {
  const p = clamp01(probability)
  const s = clamp01(severity)
  const row = locateRow(s)
  const col = locateCol(p)
  const level = MATRIX[row.id - 1][col.id - 1]
  // riskScore = (行id × 列id) 范围 1-25，用于匹配容忍带
  const riskScore = row.id * col.id
  const band = RISK_TOLERANCE_BANDS.find((b) => riskScore >= b.range[0] && riskScore <= b.range[1]) || RISK_TOLERANCE_BANDS[0]
  return {
    level,
    levelCn: LEVEL_CN[level] || level,
    row,
    col,
    score: Number((p * 0.5 + s * 0.5).toFixed(4)),
    riskScore,
    band: band.label,
    bandCn: band.cnLabel,
    action: band.action,
    toleranceBand: band
  }
}

/**
 * 根据 GB 6441-2025 伤害程度 + 概率计算风险等级
 * @param {string} wsaInjuryCode WSA20001-WSA20004
 * @param {number} probability 0-1
 * @returns {{level:string,row:object,col:object,score:number,action:string}}
 */
export function getRiskLevelByGB6441Injury(wsaInjuryCode, probability) {
  const row = getSeverityRowByGB6441Code(wsaInjuryCode)
  const s = (row.range[0] + row.range[1]) / 2  // 取行范围中点作为 severity
  return getRiskLevelFromMatrix(probability, s)
}

export const RISK_MATRIX_DEF = {
  SEVERITY_ROWS,
  PROBABILITY_COLS,
  MATRIX,
  LEVELS,
  RISK_TOLERANCE_BANDS,
  GB6441_2025_INJURY_MAPPING,
  LEVEL_CN
}
