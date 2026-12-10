import { describe, expect, it } from 'vitest'
import { buildHistoricalRiskSummary } from '../services/workbench/historicalRisk.js'
import { ACCIDENT_GRADES } from '../../shared/config/gb6441Categories.js'

// 风险矩阵行 = GB 6441-2025 27 类按"大类聚合"后的 8 大类（实现见 historicalRisk.js GB6441_MAJOR_GROUPS）
// 覆盖多个大类与事故等级的 mock 事故样本
const RISK_MATRIX_ROWS = [
  '机械与物体打击',
  '触电及灼烫',
  '坠落与坍塌',
  '淹溺',
  '火灾与爆炸',
  '中毒与窒息',
  '泄漏',
  '其他'
]
const fixtures = [
  {
    id: 1,
    年: 2024,
    事故类型: '火灾',
    事故名称: '厂房火灾',
    死亡人数: 2,
    受伤人数: 5,
    L: 4,
    C: 40
  },
  {
    id: 2,
    年: 2024,
    事故类型: '容器爆炸',
    事故名称: '反应釜爆炸',
    死亡人数: 5,
    受伤人数: 12,
    L: 5,
    C: 100
  },
  {
    id: 3,
    年: 2025,
    事故类型: '高处坠落',
    事故名称: '脚手架坠落事故',
    死亡人数: 1,
    受伤人数: 0,
    L: 3,
    C: 15
  },
  {
    id: 4,
    年: 2025,
    事故类型: '中毒',
    事故名称: '储罐中毒事故',
    死亡人数: 12,
    受伤人数: 8,
    L: 4,
    C: 100
  },
  {
    id: 5,
    年: 2025,
    事故类型: '触电',
    事故名称: '配电箱触电事故',
    死亡人数: 35,
    受伤人数: 20,
    L: 5,
    C: 100
  }
]

describe('historical risk summary - GB6441-2025 风险矩阵结构', () => {
  const summary = buildHistoricalRiskSummary(fixtures)

  it('风险矩阵 rows 为 GB6441-2025 大类聚合后的 8 类', () => {
    expect(summary.riskMatrix.rows).toHaveLength(8)
    expect(summary.riskMatrix.rows).toEqual(RISK_MATRIX_ROWS)
  })

  it('风险矩阵 columns 为 4 个事故等级', () => {
    expect(summary.riskMatrix.columns).toHaveLength(4)
    expect(summary.riskMatrix.columns).toEqual(ACCIDENT_GRADES.map((grade) => grade.label))
  })

  it('风险矩阵 cells 长度为 32（8 × 4）', () => {
    expect(summary.riskMatrix.cells).toHaveLength(32)
  })

  it('每个单元格包含 count/totalDeaths/totalInjuries/avgDeaths/accidentIds/items 字段', () => {
    summary.riskMatrix.cells.forEach((cell) => {
      expect(cell).toEqual(
        expect.objectContaining({
          row: expect.any(String),
          column: expect.any(String),
          count: expect.any(Number),
          totalDeaths: expect.any(Number),
          totalInjuries: expect.any(Number),
          avgDeaths: expect.any(Number),
          accidentIds: expect.any(Array),
          items: expect.any(Array)
        })
      )
    })
  })

  it('行标签均为大类聚合名，不存在"未知"聚集', () => {
    const rowLabels = summary.riskMatrix.rows
    expect(rowLabels).not.toContain('未知')
    expect(rowLabels).not.toContain('unknown')
    // 每一行都在聚合大类清单中
    rowLabels.forEach((label) => {
      expect(RISK_MATRIX_ROWS).toContain(label)
    })
  })

  it('行标签含聚合大类（火灾与爆炸/中毒与窒息/泄漏/其他）', () => {
    expect(summary.riskMatrix.rows).toContain('火灾与爆炸')
    expect(summary.riskMatrix.rows).toContain('中毒与窒息')
    expect(summary.riskMatrix.rows).toContain('泄漏')
    expect(summary.riskMatrix.rows).toContain('其他')
  })

  it('行标签不含 2025 原子子类，也不含 1986 版已删除类型', () => {
    expect(summary.riskMatrix.rows).not.toContain('容器爆炸')
    expect(summary.riskMatrix.rows).not.toContain('中毒')
    expect(summary.riskMatrix.rows).not.toContain('其他爆炸')
    expect(summary.riskMatrix.rows).not.toContain('中毒和窒息')
    expect(summary.riskMatrix.rows).not.toContain('冒顶片帮')
  })

  it('火灾事故被归入"火灾与爆炸"行与"一般事故"列', () => {
    const fireCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '火灾与爆炸' && cell.column === '一般事故'
    )
    expect(fireCell.count).toBe(1)
    expect(fireCell.accidentIds).toContain('1')
    expect(fireCell.totalDeaths).toBe(2)
    expect(fireCell.totalInjuries).toBe(5)
    expect(fireCell.avgDeaths).toBe(2)
    expect(fireCell.items[0]).toEqual(
      expect.objectContaining({
        id: '1',
        accidentName: '厂房火灾',
        accidentType: '火灾'
      })
    )
  })

  it('容器爆炸事故与火灾同被归入"火灾与爆炸"行（聚合）', () => {
    const explosionCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '火灾与爆炸' && cell.column === '较大事故'
    )
    expect(explosionCell.count).toBe(1)
    expect(explosionCell.accidentIds).toContain('2')
    expect(explosionCell.totalDeaths).toBe(5)
  })

  it('高处坠落事故被归入"坠落与坍塌"行', () => {
    const fallCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '坠落与坍塌' && cell.column === '一般事故'
    )
    expect(fallCell.count).toBe(1)
    expect(fallCell.accidentIds).toContain('3')
  })

  it('中毒事故被归入"中毒与窒息"行', () => {
    const poisonCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '中毒与窒息' && cell.column === '重大事故'
    )
    expect(poisonCell.count).toBe(1)
    expect(poisonCell.totalDeaths).toBe(12)
  })

  it('触电事故被归入"触电及灼烫"行与"特别重大事故"列', () => {
    const shockCell = summary.riskMatrix.cells.find(
      (cell) => cell.row === '触电及灼烫' && cell.column === '特别重大事故'
    )
    expect(shockCell.count).toBe(1)
    expect(shockCell.totalDeaths).toBe(35)
  })

  it('avgDeaths 为 totalDeaths / count 保留 1 位小数', () => {
    const nonEmptyCells = summary.riskMatrix.cells.filter((cell) => cell.count > 0)
    nonEmptyCells.forEach((cell) => {
      const expected = Number((cell.totalDeaths / cell.count).toFixed(1))
      expect(cell.avgDeaths).toBe(expected)
    })
  })

  it('meta.standardRiskMethod 标注为 GB 6441-2025 + 国务院令第493号', () => {
    expect(summary.meta.standardRiskMethod).toBe('GB 6441-2025 + 国务院令第493号')
  })

  it('空数据集仍返回完整的 8 × 4 矩阵骨架', () => {
    const emptySummary = buildHistoricalRiskSummary([])
    expect(emptySummary.riskMatrix.rows).toHaveLength(8)
    expect(emptySummary.riskMatrix.columns).toHaveLength(4)
    expect(emptySummary.riskMatrix.cells).toHaveLength(32)
    expect(emptySummary.riskMatrix.cells.every((cell) => cell.count === 0)).toBe(true)
  })
})
