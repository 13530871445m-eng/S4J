import { describe, expect, it, vi } from 'vitest'

import {
  buildAccimapConfidenceSummary,
  buildIntegratedRiskAssessment,
  buildPerformanceSummary,
  buildSystemSummary,
  createSimilarityCache,
  rankAccidentsByRisk,
  selectBackboneAccidents
} from '../demoWorkflow'

const makeAccident = (id, overrides = {}) => ({
  id,
  事故名称: `事故-${id}`,
  事故类型: '爆炸',
  事故等级: '一般',
  死亡人数: 0,
  受伤人数: 0,
  经济损失: '10',
  直接原因: '设备故障',
  间接原因: '管理缺失',
  工艺设备: '反应釜',
  单元操作: '加热',
  工艺操作: '升温',
  运营阶段: '生产',
  化工工艺: '氧化',
  bnInference: { accidentProbability: 0.15 },
  riskAssessment: { portraitScore: 30 },
  relatedAccidents: [],
  accimapCauseRecords: [
    { num: 11, levelId: 6, label: '监管责任缺失', confidence: 0.86 },
    { num: 17, levelId: 5, label: '行业监管不足', confidence: 0.82 },
    { num: 21, levelId: 4, label: '企业管理薄弱', confidence: 0.8 },
    { num: 25, levelId: 3, label: '作业组织失效', confidence: 0.78 },
    { num: 28, levelId: 2, label: '操作偏差', confidence: 0.76 },
    { num: 30, levelId: 1, label: '设备失效', confidence: 0.9 }
  ],
  ...overrides
})

describe('demo workflow adapter', () => {
  it('ranks accidents by risk with explainable scores', () => {
    const accidents = [
      makeAccident(1, {
        事故等级: '一般',
        死亡人数: 0,
        受伤人数: 1,
        经济损失: '20',
        bnInference: { accidentProbability: 0.2 },
        riskAssessment: { portraitScore: 28 }
      }),
      makeAccident(2, {
        事故等级: '重大',
        死亡人数: 8,
        受伤人数: 21,
        经济损失: '1600',
        bnInference: { accidentProbability: 0.86 },
        riskAssessment: { portraitScore: 92 },
        relatedAccidents: [{ id: 9 }, { id: 10 }, { id: 11 }, { id: 12 }, { id: 13 }]
      }),
      makeAccident(3, {
        事故等级: '较大',
        死亡人数: 2,
        受伤人数: 5,
        经济损失: '300',
        bnInference: { accidentProbability: 0.55 },
        riskAssessment: { portraitScore: 64 },
        accimapCauseRecords: [
          { num: 21, levelId: 4, label: '企业管理薄弱', confidence: 0.7 },
          { num: 30, levelId: 1, label: '设备失效', confidence: 0.9 }
        ]
      })
    ]

    const ranked = rankAccidentsByRisk(accidents, { limit: 2 })

    expect(ranked).toHaveLength(2)
    expect(ranked[0].id).toBe(2)
    expect(ranked[0].riskScore).toBeGreaterThan(ranked[1].riskScore)
    expect(Object.keys(ranked[0].riskScoreDetail)).toEqual([
      'probability',
      'severity',
      'evidence',
      'trend',
      'causal',
      'hazardLevel'
    ])
    expect(ranked[0].riskWeighting.method).toContain('AHP')
    expect(Object.values(ranked[0].riskWeighting.combinedWeights).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 6)
    expect(ranked[0].riskReason).toContain('严重度')
    expect(ranked[0].riskReason).toContain('组合权重')
    expect(ranked[0].riskReason).toContain('历史可能性')
    expect(ranked[0].riskReason).not.toContain('发生概率')
    expect(ranked[0].riskReason).toContain('趋势变化')
    expect(ranked[0].riskReason).toContain('因果链完整度')
    expect(ranked[0].riskReason).not.toContain("'")
  })

  it('selects only the TopN accidents for the default backbone graph', () => {
    const accidents = Array.from({ length: 8 }, (_, index) => makeAccident(index + 1, {
      死亡人数: index,
      受伤人数: index * 2,
      经济损失: String(index * 100)
    }))

    const selected = selectBackboneAccidents(accidents, { limit: 3 })

    expect(selected).toHaveLength(3)
    expect(selected.map((item) => item.id)).toEqual([8, 7, 6])
  })

  it('caches Top5 similar accidents until the dataset signature changes', () => {
    const computeSimilar = vi.fn((accident, allAccidents, limit) => allAccidents
      .filter((item) => item.id !== accident.id)
      .slice(0, limit)
      .map((item, index) => ({ id: item.id, 事故名称: item.事故名称, similarityScore: 95 - index })))
    const cache = createSimilarityCache({ computeSimilar })
    const accidents = Array.from({ length: 7 }, (_, index) => makeAccident(index + 1))

    const first = cache.getTopSimilar(accidents[0], accidents, 5)
    const second = cache.getTopSimilar(accidents[0], accidents, 5)
    const changed = cache.getTopSimilar(accidents[0], [...accidents, makeAccident(99)], 5)

    expect(first).toHaveLength(5)
    expect(second).toEqual(first)
    expect(computeSimilar).toHaveBeenCalledTimes(2)
    expect(changed).toHaveLength(5)
  })

  it('flags low-confidence or incomplete AcciMap mappings for human review', () => {
    const summary = buildAccimapConfidenceSummary(makeAccident(7, {
      accimapCauseRecords: [
        { num: 21, levelId: 4, label: '企业管理薄弱', confidence: 0.42 },
        { num: 30, levelId: 1, label: '设备失效', confidence: 0.91 }
      ]
    }))

    expect(summary.needsReview).toBe(true)
    expect(summary.coverageRate).toBeLessThan(1)
    expect(summary.missingLevelIds).toContain(6)
    expect(summary.lowConfidenceCauses[0].label).toBe('企业管理薄弱')
    expect(summary.reviewHint).toContain('建议人工校核')
  })

  it('summarizes validation metrics for system display', () => {
    const summary = buildPerformanceSummary({
      accimap: { accuracy: 0.912, highConfidenceRate: 0.87 },
      counterfactual: { leaveOneOutAverageError: 0.08 }
    })

    expect(summary.accimapAccuracyText).toBe('91.2%')
    expect(summary.highConfidenceText).toBe('87.0%')
    expect(summary.counterfactualErrorText).toBe('±8.0%')
  })

  it('shows unverified text when validation metrics are missing', () => {
    const summary = buildPerformanceSummary({})
    expect(summary.verified).toBe(false)
    expect(summary.accimapAccuracyText).toBe('未验证')
    expect(summary.highConfidenceText).toBe('未验证')
    expect(summary.counterfactualErrorText).toBe('未验证')
  })

  it('builds a reusable platform system summary for the product UI and README', () => {
    const summary = buildSystemSummary({
      dataCount: 40,
      backboneLimit: 30,
      metrics: {
        accimap: { accuracy: 0.918, highConfidenceRate: 0.884 },
        counterfactual: { leaveOneOutAverageError: 0.073 }
      }
    })

    expect(summary.productName).toBe('层链化工事故系统安全分析平台')
    expect(summary.fitSummary).toContain('安全科学与工程')
    expect(summary.dataSummary).toContain('默认收敛到 Top30 高风险事故骨干图')
    expect(summary.dataSummary).not.toContain("'")
    expect(summary.demoSteps.map((step) => step.title)).toEqual([
      '① 层链构建',
      '② 层链推理',
      '③ 层链对比',
      '④ 层链干预'
    ])
    expect(summary.innovationPoints).toHaveLength(3)
    expect(summary.validationItems.map((item) => item.label)).toEqual([
      'AcciMap映射准确率',
      '高置信原因占比',
      '反事实误差'
    ])
    expect(summary.validationItems[0].value).toBe('91.8%')
    expect(summary.offlineFallbacks).toContain('预置示例数据')
    expect(JSON.stringify(summary)).not.toMatch(/比赛|竞赛|参赛/)
  })

  it('builds a three-stage integrated assessment from LEC, Bow-tie and BN evidence', () => {
    const assessment = buildIntegratedRiskAssessment({
      accident: makeAccident(12, {
        死亡人数: 3,
        受伤人数: 9,
        经济损失: '450',
        riskAssessment: { portraitScore: 72 }
      }),
      riskPoint: {
        L: 6,
        E: 4,
        C: 7,
        D: 168,
        level: '橙',
        bowtieLeft: {
          threatProbability: 0.42,
          barrierFailureProbability: 0.28,
          residualRiskValue: 47,
          residualRiskLevel: '黄',
          preventiveBarriers: [
            { type: '工程', label: '联锁保护', healthScore: 0.82 },
            { type: '管理', label: '作业审批', healthScore: 0.76 },
            { type: '培训', label: '专项培训', healthScore: 0.7 }
          ]
        }
      },
      bnInference: {
        accidentProbability: 0.63,
        topSupportingNodes: [
          { label: '带压作业', posterior: 0.63, confidence: 0.79 }
        ]
      }
    })

    expect(assessment.lec.score).toBe(168)
    expect(assessment.bowtie.barrierCount).toBe(3)
    expect(assessment.bn.posteriorProbability).toBe(0.63)
    expect(assessment.overall.correctedRiskScore).toBeGreaterThan(assessment.bowtie.residualRiskValue)
    expect(assessment.overall.priority).toMatch(/立即|优先|持续/)
    expect(assessment.overall.summary).toContain('LEC')
    expect(assessment.overall.summary).toContain('Bow-tie')
    expect(assessment.overall.summary).toContain('BN')
  })
})
