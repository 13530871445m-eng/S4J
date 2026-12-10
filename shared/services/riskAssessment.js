/**
 * 风险评估共享工具（v1.2 C2 新增）
 *
 * 用于在 server/services/workbench/analysisBundle.js 中计算：
 *   1. CCPS 四级后果分级（主评）
 *   2. 5×5 风险矩阵定位（双卡片之二）
 *
 * 与 src/services/severity/ccpsSeverity.js + riskMatrix.js 逻辑保持一致，
 * 但放在 shared/ 下以便 Node.js 后端无需 import src/。
 *
 * 标准:
 *   - CCPS Guidelines for CPQRA, 2nd Ed (2000)
 *   - GB 18218-2018 重大危险源辨识
 *   - GB 15499-2025 工作损失日
 *   - GB 6441-2025 第 4.2 条 4 类伤害程度
 */

const toSafeNumber = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const n = Number(String(value ?? '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const parseEconomicLoss = (value) => {
  if (value == null) return 0
  if (typeof value === 'number') return value
  const s = String(value).replace(/[^\d.-]/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : 0
}

export const CCPS_TIER = {
  CATASTROPHIC: { id: 4, label: '灾难性', score: 100, color: '#7f1d1d', matrixSeverityId: 5 },
  CRITICAL:     { id: 3, label: '严重',   score: 75,  color: '#dc2626', matrixSeverityId: 4 },
  MARGINAL:     { id: 2, label: '较大',   score: 40,  color: '#f59e0b', matrixSeverityId: 3 },
  NEGLIGIBLE:   { id: 1, label: '轻微',   score: 10,  color: '#3b82f6', matrixSeverityId: 2 }
}

const LOSS_TIERS = [
  { min: 5000, tier: CCPS_TIER.CATASTROPHIC },
  { min: 1000, tier: CCPS_TIER.CRITICAL },
  { min: 100,  tier: CCPS_TIER.MARGINAL },
  { min: 0,    tier: CCPS_TIER.NEGLIGIBLE }
]
const DEATH_TIERS = [
  { min: 10, tier: CCPS_TIER.CATASTROPHIC },
  { min: 3,  tier: CCPS_TIER.CRITICAL },
  { min: 1,  tier: CCPS_TIER.MARGINAL },
  { min: 0,  tier: CCPS_TIER.NEGLIGIBLE }
]
const INJURY_TIERS = [
  { min: 50, tier: CCPS_TIER.CATASTROPHIC },
  { min: 10, tier: CCPS_TIER.CRITICAL },
  { min: 3,  tier: CCPS_TIER.MARGINAL },
  { min: 0,  tier: CCPS_TIER.NEGLIGIBLE }
]

/**
 * CCPS 四级后果分级（主评）
 * @param {object} accident 事故原始对象（含 死亡人数/受伤人数/经济损失）
 * @returns {{tier:number,label:string,score:number,color:string,breakdown:object}}
 */
export function classifyCcpsSeverity(accident = {}) {
  const deaths = toSafeNumber(accident?.['死亡人数'] ?? accident?.deaths)
  const injuries = toSafeNumber(accident?.['受伤人数'] ?? accident?.injuries)
  const loss = parseEconomicLoss(accident?.['经济损失'] ?? accident?.economicLoss)
  const deathTier = DEATH_TIERS.find((t) => deaths >= t.min).tier
  const injuryTier = INJURY_TIERS.find((t) => injuries >= t.min).tier
  const lossTier = LOSS_TIERS.find((t) => loss >= t.min).tier
  const finalTier = [deathTier, injuryTier, lossTier]
    .reduce((worst, cur) => (cur.id > worst.id ? cur : worst), CCPS_TIER.NEGLIGIBLE)
  return {
    tier: finalTier.id,
    label: finalTier.label,
    score: finalTier.score,
    color: finalTier.color,
    breakdown: {
      deaths,
      injuries,
      loss,
      deathTier: deathTier.id,
      injuryTier: injuryTier.id,
      lossTier: lossTier.id
    }
  }
}

/**
 * 5×5 风险矩阵定位（CCPS LOPA）
 *
 * @param {number} probability 0-1 发生概率
 * @param {number} ccpsTier 1-4 CCPS 分级
 * @returns {{rowId:number,colId:number,level:string,band:string,riskScore:number}}
 */
export function locateRiskMatrixPosition(probability, ccpsTier) {
  const p = Math.max(0, Math.min(1, Number.isFinite(Number(probability)) ? Number(probability) : 0))

  // 5 级概率列（与 src/services/severity/riskMatrix.js 对齐）
  const PROBABILITY_COLS = [
    { id: 1, label: 'Improbable', range: [0, 0.10] },
    { id: 2, label: 'Unlikely',   range: [0.10, 0.30] },
    { id: 3, label: 'Occasional', range: [0.30, 0.55] },
    { id: 4, label: 'Likely',     range: [0.55, 0.80] },
    { id: 5, label: 'Frequent',   range: [0.80, 1.01] }
  ]
  // CCPS tier → matrix severity row（id 1-5）
  const tierToRowId = { 1: 1, 2: 2, 3: 4, 4: 5 } // CCPS NEGLIGIBLE→1, MARGINAL→2, CRITICAL→4, CATASTROPHIC→5
  const rowId = tierToRowId[ccpsTier] || 1
  const col = PROBABILITY_COLS.find((c) => p >= c.range[0] && p < c.range[1]) || PROBABILITY_COLS[PROBABILITY_COLS.length - 1]

  // 5×5 矩阵风险等级（与 riskMatrix.js MATRIX 对齐）
  const MATRIX = [
    ['Low', 'Low', 'Medium', 'Medium', 'High'],
    ['Low', 'Medium', 'Medium', 'High', 'High'],
    ['Medium', 'Medium', 'High', 'High', 'Extreme'],
    ['Medium', 'High', 'High', 'Extreme', 'Extreme'],
    ['High', 'High', 'Extreme', 'Extreme', 'Catastrophic']
  ]
  const level = MATRIX[rowId - 1][col.id - 1]
  const riskScore = rowId * col.id // 1-25

  // 4 级风险容忍带
  const RISK_TOLERANCE_BANDS = [
    { label: 'Low',     range: [1, 3],   action: '可接受，例行管理' },
    { label: 'Medium',  range: [4, 6],   action: '需控制措施' },
    { label: 'High',    range: [8, 12],  action: '需专项治理' },
    { label: 'Extreme', range: [15, 25], action: '立即停止，需高层审批' }
  ]
  const band = RISK_TOLERANCE_BANDS.find((b) => riskScore >= b.range[0] && riskScore <= b.range[1]) || RISK_TOLERANCE_BANDS[0]

  return {
    rowId,
    colId: col.id,
    rowLabel: ['Negligible', 'Minor', 'Moderate', 'Major', 'Catastrophic'][rowId - 1],
    colLabel: col.label,
    level,
    band: band.label,
    bandAction: band.action,
    riskScore,
    probability: Number(p.toFixed(4))
  }
}
