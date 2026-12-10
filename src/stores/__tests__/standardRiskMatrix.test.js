import { describe, expect, it } from 'vitest'

import {
  calculateBowtieLeftModel,
  decorateRiskPointWithBowtie,
  getResidualRiskLevelMeta
} from '../standardRiskMatrix'

describe('Bow-tie left-side calculation', () => {
  it('builds preventive barriers from engineering, management, and training measures', () => {
    const result = calculateBowtieLeftModel({
      riskPoint: {
        name: '反应釜升温作业',
        level: '红',
        engineeringMeasure: '设置联锁',
        managementMeasure: '执行变更审批',
        trainingMeasure: '开展专项培训',
        protectionMeasure: '佩戴防护面罩',
        emergencyMeasure: '配置应急喷淋',
        workshopResponsible: '张三',
        teamResponsible: '李四'
      },
      threatRecords: [
        { num: 1, levelId: 6, label: '政府缺陷', confidence: 0.8, source: 'manual' },
        { num: 2, levelId: 4, label: '管理缺失', confidence: 0.7, source: 'manual' },
        { num: 3, levelId: 3, label: '培训不足', confidence: 0.9, source: 'manual' }
      ],
      threatSource: 'accimap-direct',
      threatProbability: 0.82
    })

    expect(result.topEvent).toBe('反应釜升温作业')
    expect(result.preventiveBarriers).toHaveLength(3)
    expect(result.preventiveBarriers.map((item) => item.type)).toEqual([
      'engineering',
      'management',
      'training'
    ])
    expect(result.preventiveBarriers.every((item) => item.healthScore > 0.9)).toBe(true)
    expect(result.preventiveBarriers.every((item) => item.failureProbability < 0.1)).toBe(true)
    expect(result.preventiveBarriers.some((item) => item.label.includes('防护'))).toBe(false)
    expect(result.preventiveBarriers.some((item) => item.label.includes('应急'))).toBe(false)
  })

  it('uses a generic barrier when only combined measures exist', () => {
    const result = calculateBowtieLeftModel({
      riskPoint: {
        name: '储罐巡检',
        level: '黄',
        measures: '加强巡检并落实岗位交底',
        workshopResponsible: '王五'
      },
      threatRecords: [],
      threatSource: 'unmatched',
      threatProbability: null
    })

    expect(result.preventiveBarriers).toHaveLength(1)
    expect(result.preventiveBarriers[0].type).toBe('generic')
    expect(result.threats).toEqual([])
    expect(result.penetrationProbability).toBeNull()
    expect(result.residualRiskValue).toBe(result.initialRiskValue)
  })

  it('multiplies barrier failure probability across multiple barriers', () => {
    const result = calculateBowtieLeftModel({
      riskPoint: {
        name: '压缩机切换',
        level: '橙',
        engineeringMeasure: '设置联锁',
        managementMeasure: '执行票证审批',
        workshopResponsible: '张三'
      },
      threatRecords: [
        { num: 1, levelId: 6, label: '政府缺陷', confidence: 0.8, source: 'manual' }
      ],
      threatSource: 'riskpoint-match',
      threatProbability: 0.6
    })

    const expected = result.preventiveBarriers.reduce((product, item) => product * item.failureProbability, 1)
    expect(result.barrierFailureProbability).toBeCloseTo(expected, 8)
    expect(result.penetrationProbability).toBeCloseTo(expected * 0.6, 8)
  })

  it('falls back to initial risk when threat probability is unavailable', () => {
    const result = calculateBowtieLeftModel({
      riskPoint: {
        name: '人工录入风险点',
        level: '蓝'
      },
      threatRecords: [],
      threatSource: 'unmatched',
      threatProbability: null
    })

    expect(result.residualRiskValue).toBe(result.initialRiskValue)
    expect(result.residualRiskLevel).toBe('蓝')
  })

  it('maps residual risk thresholds to level metadata', () => {
    expect(getResidualRiskLevelMeta(85).level).toBe('红')
    expect(getResidualRiskLevelMeta(60).level).toBe('橙')
    expect(getResidualRiskLevelMeta(35).level).toBe('黄')
    expect(getResidualRiskLevelMeta(10).level).toBe('蓝')
  })

  it('decorates legacy points without throwing when only LEC fields exist', () => {
    const result = decorateRiskPointWithBowtie({
      id: 'legacy-1',
      name: '老风险点',
      L: 3,
      E: 6,
      C: 15,
      D: 270,
      level: '橙',
      label: '较大风险',
      controlLevel: '厂级',
      color: '#f57c00'
    })

    expect(result.initialRiskValue).toBe(75)
    expect(result.bowtieLeft.topEvent).toBe('老风险点')
    expect(result.residualRiskValue).toBe(result.initialRiskValue)
  })

  it('exposes auto-calculated AcciMap-BN grading and keeps LEC as reference', () => {
    const result = decorateRiskPointWithBowtie({
      id: 'risk-2',
      name: '自动分级风险点',
      L: 1,
      E: 2,
      C: 3,
      D: 6,
      engineeringMeasure: '设置联锁'
    })

    expect(result.riskMethod).toBe('AcciMap-BN')
    expect(result.autoCalculatedLevel).toBe(result.residualRiskLevel)
    expect(result.autoCalculatedLabel).toBe(result.residualRiskLabel)
    expect(result.lecReference).toEqual({
      L: 1,
      E: 2,
      C: 3,
      D: 6
    })
  })
})
