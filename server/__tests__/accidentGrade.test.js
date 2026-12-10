import { describe, expect, it } from 'vitest'
import { inferAccidentGrade } from '../services/workbench/accidentGrade.js'

describe('accident grade', () => {
  it('uses the statutory death-count boundaries', () => {
    expect(inferAccidentGrade({ 死亡人数: 2 }).level).toBe('一般事故')
    expect(inferAccidentGrade({ 死亡人数: 3 }).level).toBe('较大事故')
    expect(inferAccidentGrade({ 死亡人数: 10 }).level).toBe('重大事故')
    expect(inferAccidentGrade({ 死亡人数: 30 }).level).toBe('特别重大事故')
  })

  it('uses the statutory economic-loss boundaries and parses units', () => {
    expect(inferAccidentGrade({ 经济损失: '999万元' }).level).toBe('一般事故')
    expect(inferAccidentGrade({ 经济损失: '1000万元' }).level).toBe('较大事故')
    expect(inferAccidentGrade({ 经济损失: '5000万元' }).level).toBe('重大事故')
    expect(inferAccidentGrade({ 经济损失: '1亿元' }).level).toBe('特别重大事故')
  })

  it('infers missing metrics from the accident description and marks the result', () => {
    const result = inferAccidentGrade({
      死亡人数: 0,
      事故名称: '储罐泄漏，造成4人死亡，直接经济损失约1200万元'
    })

    expect(result.level).toBe('较大事故')
    expect(result.inferred).toBe(true)
    expect(result.basis).toContain('事故描述')
    expect(result.metrics).toEqual(expect.objectContaining({ deaths: 4, directEconomicLossYuan: 12_000_000 }))
  })

  it('uses an explicit grade when no statutory metric is available', () => {
    const result = inferAccidentGrade({ 事故等级: '重大事故' })

    expect(result.level).toBe('重大事故')
    expect(result.inferred).toBe(false)
    expect(result.basis).toContain('事故等级字段')
  })

  it('marks a completely undocumented record as a conservative inference', () => {
    const result = inferAccidentGrade({})

    expect(result.level).toBe('一般事故')
    expect(result.inferred).toBe(true)
    expect(result.basis).toContain('缺少法定指标')
  })
})
