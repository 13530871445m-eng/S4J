/**
 * LEC 评价法（Kinney & Wiruth, 1976），C 值分级参照 GB 6441-2025 人身伤害程度 4 类
 *
 * v1.2 修正（A2+U2）:
 *   - 引用更正：LEC 法由 Kinney & Wiruth (1976) 提出，原注释 "NIOSH Job Hazard Analysis" 错误
 *   - C 值分级参照 GB 6441-2025 人身伤害程度 4 类（轻伤/重伤/死亡/零伤亡），
 *     不再引用 1986 版事故等级阈值
 *   - LEC 保留为四色矩阵内部计算（ALGO_MODE.lec），竞赛口径由 lecCompetitionVisibility 控制
 *
 * 参考:
 *   - Kinney, G.F., Wiruth, A.D. Practical Risk Analysis for Safety Management (1976)
 *   - GB 6441-2025《生产安全事故分类与代码》第 4.2 条（人身伤害程度 4 类）
 *   - algorithmConfig.js#lecCompetitionVisibility
 */
import { parseEconomicLoss, toSafeNumber } from '@shared/utils/dataFormat.js'

const CHEM_HAZARD_KEYWORDS = ['剧毒', '易燃', '爆炸品', '压缩气体', '自燃', '遇水放出易燃气体']

function detectChemicalHazard(accident = {}) {
  const text = `${accident['事故类型'] || ''} ${accident['工艺设备'] || ''} ${accident['化工工艺'] || ''}`
  return CHEM_HAZARD_KEYWORDS.some((kw) => text.includes(kw))
}

export function calculateCFromAccident(accident = {}) {
  const death = toSafeNumber(accident.死亡人数)
  const injury = toSafeNumber(accident.受伤人数)
  const loss = parseEconomicLoss(accident.经济损失) ?? 0
  const hasChemHazard = detectChemicalHazard(accident)
  const isExplosion = String(accident.事故类型 || '').includes('爆炸')

  if (death >= 10 || loss >= 5000 || (isExplosion && death >= 5)) return 100
  if (death >= 3 || loss >= 1000) return 40
  if (death >= 1 || loss >= 100) return 15
  if (injury >= 10 || loss >= 10) return 7
  if (injury >= 3 || loss >= 1) return 3
  if (injury >= 1) return 1

  if (hasChemHazard) return 7
  return 1
}

export { calculateCFromAccident as default }
