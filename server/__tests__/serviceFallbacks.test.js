import { describe, expect, it } from 'vitest'

import { buildTrendSeriesFromAccidents } from '../serviceFallbacks.js'

describe('service fallback text fields', () => {
  it('aggregates trend data from normal Chinese accident fields and ignores unknown years', () => {
    const series = buildTrendSeriesFromAccidents([
      { 年: '2023', 死亡人数: 2, 受伤人数: 1, 经济损失: '100' },
      { 时间: '2023.05.01', 死亡人数: 0, 受伤人数: 3, 经济损失: '0' },
      { 年: '2024', 死亡人数: 1, 受伤人数: 0, 经济损失: '50' },
      { 年: '未知', 死亡人数: 99, 受伤人数: 99, 经济损失: '9999' }
    ])

    expect(series).toEqual([
      { year: '2023', count: 2, avgSeverity: 35 },
      { year: '2024', count: 1, avgSeverity: 31 }
    ])
  })
})
