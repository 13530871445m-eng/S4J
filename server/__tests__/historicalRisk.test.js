import { describe, expect, it } from 'vitest'
import { buildHistoricalRiskSummary } from '../services/workbench/historicalRisk.js'
import { ACCIDENT_GRADES } from '../../shared/config/gb6441Categories.js'

// 风险矩阵行 = GB 6441-2025 27 类按"大类聚合"后的 8 大类
// - "容器爆炸" 聚合进 "火灾与爆炸"
// - "泄漏" 是 2025 新增类型的独立大类
const fixtures = [
  {
    id: 1,
    年: 2024,
    事故类型: '容器爆炸',
    事故名称: '高风险反应失控',
    死亡人数: 2,
    受伤人数: 1,
    事故发生可能性L: 0,
    后果严重性C: 0,
    L: 6,
    C: 100,
    standardRisk: { D: 3600 },
    accimapCauses: [27, 13]
  },
  {
    id: 2,
    年: 2025,
    事故类型: '泄漏',
    事故名称: '储罐泄漏',
    受伤人数: 1,
    事故发生可能性L: 0,
    后果严重性C: 0,
    L: 3,
    C: 15,
    standardRisk: { D: 80 },
    accimapCauses: [29]
  }
]

describe('historical risk summary', () => {
  it('summarizes historical risk, trend, ranking and AcciMap coverage', () => {
    const summary = buildHistoricalRiskSummary(fixtures)

    expect(summary.sampleCount).toBe(2)
    expect(summary.deaths).toBe(2)
    expect(summary.injuries).toBe(2)
    expect(summary.riskDistribution.map((item) => item.level)).toEqual([
      '一般事故',
      '较大事故',
      '重大事故',
      '特别重大事故'
    ])
    expect(summary.riskDistribution.find((item) => item.level === '一般事故').count).toBe(2)
    expect(summary.standardRiskDistribution.map((item) => item.level)).toEqual([
      '重大风险',
      '较大风险',
      '一般风险',
      '低风险'
    ])
    expect(summary.standardRiskDistribution.find((item) => item.level === '重大风险').count).toBe(1)
    expect(summary.accidentGradeInferenceCount).toBe(1)
    // GB 6441-2025 矩阵：行=8 大类聚合，列=4 个事故等级
    expect(summary.riskMatrix.rows).toEqual([
      '机械与物体打击',
      '触电及灼烫',
      '坠落与坍塌',
      '淹溺',
      '火灾与爆炸',
      '中毒与窒息',
      '泄漏',
      '其他'
    ])
    expect(summary.riskMatrix.columns).toEqual(ACCIDENT_GRADES.map((grade) => grade.label))
    expect(summary.riskMatrix.cells).toHaveLength(8 * 4)
    expect(summary.riskMatrix.cells).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          row: '火灾与爆炸',
          column: '一般事故',
          count: 1,
          accidentIds: ['1'],
          totalDeaths: 2,
          totalInjuries: 1,
          avgDeaths: 2
        }),
        expect.objectContaining({
          row: '泄漏',
          column: '一般事故',
          count: 1,
          accidentIds: ['2'],
          totalDeaths: 0,
          totalInjuries: 1,
          avgDeaths: 0
        })
      ])
    )
    const explosionCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '火灾与爆炸' && cell.column === '一般事故'
    )
    expect(explosionCell.items[0]).toEqual(
      expect.objectContaining({
        id: '1',
        accidentName: '高风险反应失控',
        accidentType: '容器爆炸'
      })
    )
    expect(summary.yearlyTrend).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ year: 2024, count: 1 }),
        expect.objectContaining({ year: 2025, count: 1 })
      ])
    )
    expect(summary.topAccidents[0]).toEqual(
      expect.objectContaining({
        id: '1',
        riskLevel: '一般事故',
        standardRiskLevel: '重大风险',
        standardRiskScore: 95
      })
    )
    expect(summary.accimapCoverage.sampleCount).toBe(2)
    expect(summary.accimapCoverage.completeCount).toBe(0)
    expect(summary.topAccidents[0].accimapLayerCount).toBe(2)
    expect(summary.meta.standardRiskMethod).toBe('GB 6441-2025 + 国务院令第493号')
  })

  it('does not treat four cause codes on one layer as four-layer coverage', () => {
    const summary = buildHistoricalRiskSummary([
      {
        id: 9,
        年: 2024,
        事故类型: '泄漏',
        事故名称: '同层多编码',
        accimapCauses: [27, 28, 29, 30]
      },
      {
        id: 10,
        年: 2024,
        事故类型: '火灾',
        事故名称: '四层覆盖',
        accimapCauses: [1, 7, 11, 18]
      }
    ])

    expect(summary.accimapCoverage.completeCount).toBe(1)
    expect(summary.accimapCoverage.completeRate).toBe(50)
    expect(summary.topAccidents.find((item) => item.id === '9').accimapLayerCount).toBe(1)
    expect(summary.topAccidents.find((item) => item.id === '10').accimapLayerCount).toBe(4)
  })
})
