/**
 * CCPS 四级后果分级 + GB 15499-2025 工作损失日
 * 标准:
 *   - CCPS (Center for Chemical Process Safety) Guidelines for CPQRA, 2nd Ed (2000)
 *   - GB 18218-2018 重大危险源辨识
 *   - GB 15499-2025 工作损失日（第 18.1/18.2 条）
 *
 * v1.2 修正（A3）:
 *   - 删除 computeSeverityWeight（EF 等价伤亡当量）—— 概念在 GB 6721-2025 已删除
 *   - 新增 computeWorkLossDays（GB 15499-2025 工作损失日）
 *   - 标注"简化估算值，非精确值"：105 是重伤下限，用作 injuries 平均会高估轻伤、低估重伤
 */
import { parseEconomicLoss, toSafeNumber } from '@shared/utils/dataFormat.js'

export const CCPS_TIER = {
  CATASTROPHIC: { id: 4, label: '灾难性', score: 100, color: '#7f1d1d' },
  CRITICAL:     { id: 3, label: '严重',   score: 75,  color: '#dc2626' },
  MARGINAL:     { id: 2, label: '较大',   score: 40,  color: '#f59e0b' },
  NEGLIGIBLE:   { id: 1, label: '轻微',   score: 10,  color: '#3b82f6' }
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

export function classifyCcpsSeverity(accident = {}) {
  const deaths = toSafeNumber(accident['死亡人数'] ?? accident['伤亡人数'])
  const injuries = toSafeNumber(accident['受伤人数'])
  const loss = parseEconomicLoss(accident['经济损失']) ?? 0
  const deathTier = DEATH_TIERS.find((t) => deaths >= t.min).tier
  const injuryTier = INJURY_TIERS.find((t) => injuries >= t.min).tier
  const lossTier = LOSS_TIERS.find((t) => loss >= t.min).tier
  const finalTier = [deathTier, injuryTier, lossTier]
    .reduce((worst, cur) => (cur.id > worst.id ? cur : worst), CCPS_TIER.NEGLIGIBLE)
  return {
    tier: finalTier.id, label: finalTier.label, score: finalTier.score,
    breakdown: { deathTier: deathTier.id, injuryTier: injuryTier.id, lossTier: lossTier.id, deaths, injuries, loss }
  }
}

export function getBnSeverityFactor(accident = {}) {
  const { tier } = classifyCcpsSeverity(accident)
  const base = tier / 4
  const isExplosion = String(accident['事故类型'] || '').includes('爆炸')
  return Math.min(1, base + (isExplosion ? 0.08 : 0))
}

export function calculateCcpsScore(accident = {}) {
  return classifyCcpsSeverity(accident).score
}

/**
 * GB 15499-2025 工作损失日（简化估算值，非精确值）
 *
 * 标准: GB 15499-2025《企业职工伤亡事故经济损失分类》第 18.1/18.2 条
 *   - 死亡: 6000 日/人（GB 15499-2025 保留 1985 版标准）
 *   - 重伤: ≥105 日/人（105 为重伤下限，GB 15499-2025 第 18.1 条）
 *   - 轻伤: <105 日/人（GB 15499-2025 第 18.2 条）
 *
 * ⚠️ 简化说明:
 *   历史数据中 injuries 字段未区分轻伤/重伤，本函数用 105 日作为所有受伤的统一估算值。
 *   这会**高估轻伤**（实际 <105 日）并**低估重伤**（实际可能远高于 105 日），
 *   仅为简化估算值，非精确值。精确计算需逐伤员判定伤情等级。
 *
 * @param {object} accident 事故对象
 * @returns {{workLossDays:number,breakdown:{deaths:number,injuries:number,deathDays:number,injuryDays:number},note:string}}
 */
export function computeWorkLossDays(accident = {}) {
  const deaths = toSafeNumber(accident['死亡人数'])
  const injuries = toSafeNumber(accident['受伤人数'])
  const DEATH_DAYS_PER_PERSON = 6000   // GB 15499-2025 死亡工作损失日
  const INJURY_DAYS_PER_PERSON = 105   // GB 15499-2025 重伤下限（简化估算值）
  const deathDays = deaths * DEATH_DAYS_PER_PERSON
  const injuryDays = injuries * INJURY_DAYS_PER_PERSON
  return {
    workLossDays: deathDays + injuryDays,
    breakdown: {
      deaths,
      injuries,
      deathDays,
      injuryDays,
      deathDaysPerPerson: DEATH_DAYS_PER_PERSON,
      injuryDaysPerPerson: INJURY_DAYS_PER_PERSON
    },
    note: '简化估算值，非精确值：injuries 用 105 日（重伤下限）统一估算，高估轻伤、低估重伤'
  }
}
