import { describe, expect, it } from 'vitest'

import { classifyCcpsSeverity } from '../../shared/services/riskAssessment.js'
import { parseEconomicLoss } from '../../shared/utils/dataFormat.js'
import { workbenchRisk } from '../services/workbench/overview.js'

describe('economic loss units', () => {
  it('converts 亿, 万 and 元 into 万元', () => {
    expect(parseEconomicLoss('68.66亿')).toBeCloseTo(686600)
    expect(parseEconomicLoss('1.82亿')).toBeCloseTo(18200)
    expect(parseEconomicLoss('1亿元')).toBe(10000)
    expect(parseEconomicLoss('831万元')).toBeCloseTo(831)
    expect(parseEconomicLoss('989.85万')).toBeCloseTo(989.85)
    expect(parseEconomicLoss('1,740.8万元')).toBeCloseTo(1740.8)
    expect(parseEconomicLoss('1000元')).toBeCloseTo(0.1)
    expect(parseEconomicLoss(5000)).toBe(5000)
    expect(parseEconomicLoss('/')).toBeNull()
  })

  it('keeps a 亿元 loss in the catastrophic CCPS tier', () => {
    const assessment = classifyCcpsSeverity({ 经济损失: '1亿元', 死亡人数: 0, 受伤人数: 0 })
    expect(assessment.breakdown.loss).toBe(10000)
    expect(assessment.breakdown.lossTier).toBe(4)
    expect(assessment.label).toBe('灾难性')
  })

  it('counts textual losses in the workbench risk score', () => {
    expect(workbenchRisk.score({ 经济损失: '1000万元' })).toBe(24)
    expect(workbenchRisk.score({ 经济损失: '68.66亿' })).toBeGreaterThan(40)
    expect(workbenchRisk.score({ 经济损失: '' })).toBe(30)
  })
})
