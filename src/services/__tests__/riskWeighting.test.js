import { describe, expect, it } from 'vitest'

import {
  RISK_DIMENSIONS,
  analyzeWeightSensitivity,
  buildRiskWeightingProfile,
  combineRiskWeights,
  scoreRiskDimensions
} from '../riskWeighting'

const completeScores = (overrides = {}) => ({
  probability: 50,
  severity: 50,
  evidence: 50,
  trend: 50,
  causal: 50,
  hazardLevel: 50,
  ...overrides
})

const weightSum = (weights) => Object.values(weights).reduce((sum, value) => sum + value, 0)

describe('risk weighting service', () => {
  it('builds a consistent AHP baseline where probability and severity dominate', () => {
    const profile = buildRiskWeightingProfile([
      completeScores({ probability: 30, severity: 80, trend: 40 }),
      completeScores({ probability: 70, severity: 75, trend: 60 }),
      completeScores({ probability: 45, severity: 65, trend: 50 })
    ])

    expect(RISK_DIMENSIONS.map((item) => item.key)).toEqual([
      'probability',
      'severity',
      'evidence',
      'trend',
      'causal',
      'hazardLevel'
    ])
    expect(weightSum(profile.ahp.weights)).toBeCloseTo(1, 6)
    expect(profile.ahp.weights.probability).toBeCloseTo(profile.ahp.weights.severity, 4)
    expect(profile.ahp.weights.probability).toBeGreaterThan(profile.ahp.weights.evidence)
    expect(profile.ahp.weights.evidence).toBeGreaterThan(profile.ahp.weights.trend)
    expect(profile.ahp.consistency.cr).toBeLessThan(0.1)
  })

  it('uses entropy weights when sample variation is available and falls back to AHP for tiny samples', () => {
    const variedProfile = buildRiskWeightingProfile([
      completeScores({ probability: 10, severity: 90, evidence: 50, trend: 30, causal: 70 }),
      completeScores({ probability: 80, severity: 90, evidence: 50, trend: 50, causal: 70 }),
      completeScores({ probability: 20, severity: 90, evidence: 50, trend: 70, causal: 70 }),
      completeScores({ probability: 90, severity: 90, evidence: 50, trend: 90, causal: 70 })
    ])
    const tinyProfile = buildRiskWeightingProfile([completeScores({ probability: 92 })])

    expect(variedProfile.entropy.usedFallback).toBe(false)
    expect(variedProfile.entropy.weights.probability).toBeGreaterThan(variedProfile.entropy.weights.severity)
    expect(weightSum(variedProfile.entropy.weights)).toBeCloseTo(1, 6)
    expect(tinyProfile.entropy.usedFallback).toBe(true)
    expect(tinyProfile.combinedWeights).toEqual(tinyProfile.ahp.weights)
  })

  it('combines subjective and objective weights and scores dimensions with contribution detail', () => {
    const subjective = {
      probability: 0.3,
      severity: 0.3,
      evidence: 0.15,
      trend: 0.1,
      causal: 0.15
    }
    const objective = {
      probability: 0.5,
      severity: 0.1,
      evidence: 0.1,
      trend: 0.2,
      causal: 0.1
    }

    const combined = combineRiskWeights(subjective, objective, 0.6)
    const result = scoreRiskDimensions(completeScores({
      probability: 80,
      severity: 70,
      evidence: 60,
      trend: 40,
      causal: 90
    }), combined)

    expect(weightSum(combined)).toBeCloseTo(1, 6)
    expect(combined.probability).toBeCloseTo(0.38, 6)
    expect(result.score).toBeGreaterThan(0)
    expect(result.contributions).toHaveLength(6)
    expect(result.contributions[0]).toMatchObject({ key: 'probability', label: '历史可能性' })
    expect(RISK_DIMENSIONS[0].basis).toContain('不是设备事故发生概率')
  })

  it('reports Top-K overlap under weight perturbation for sensitivity analysis', () => {
    const profile = buildRiskWeightingProfile([
      completeScores({ probability: 95, severity: 90, evidence: 85, trend: 70, causal: 80 }),
      completeScores({ probability: 88, severity: 86, evidence: 70, trend: 65, causal: 76 }),
      completeScores({ probability: 60, severity: 55, evidence: 95, trend: 90, causal: 45 }),
      completeScores({ probability: 35, severity: 40, evidence: 55, trend: 50, causal: 60 })
    ])

    const sensitivity = analyzeWeightSensitivity([
      { id: 'A', dimensions: completeScores({ probability: 95, severity: 90, evidence: 85, trend: 70, causal: 80 }) },
      { id: 'B', dimensions: completeScores({ probability: 88, severity: 86, evidence: 70, trend: 65, causal: 76 }) },
      { id: 'C', dimensions: completeScores({ probability: 60, severity: 55, evidence: 95, trend: 90, causal: 45 }) },
      { id: 'D', dimensions: completeScores({ probability: 35, severity: 40, evidence: 55, trend: 50, causal: 60 }) }
    ], profile.combinedWeights, { topK: 2, perturbations: [0.1, 0.2] })

    expect(sensitivity.topK).toBe(2)
    expect(sensitivity.scenarios).toHaveLength(24)
    expect(sensitivity.minTopKOverlap).toBeGreaterThanOrEqual(50)
    expect(sensitivity.baselineTopIds).toEqual(['A', 'B'])
  })
})
