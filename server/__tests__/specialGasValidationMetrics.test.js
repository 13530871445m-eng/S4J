import { describe, expect, it } from 'vitest'
import { aggregateSpecialGasValidation, computeSpecialGasCaseMetrics } from '../domains/specialGas/validation/metrics.js'

const reference = {
  release: { massFlowKgS: 2 },
  concentration: { releasedMassKg: [0, 2], exhaustedMassKg: [0, 0.5], inventoryMassKg: [0, 1.4], massBalanceResidualKg: [0, 0.1] },
  thresholdCrossings: [{ threshold: 'danger', timeSeconds: 10 }],
  interlock: { events: [{ kind: 'alarm' }, { kind: 'shutdown-complete' }] },
  fmea: { labels: ['leak', 'detector'] },
  hazop: { labels: ['more pressure'] },
  lopa: { independenceViolations: ['shared-exhaust'] },
  evidence: { required: ['release', 'concentration'], provided: ['release', 'concentration'] },
  conclusions: [{ evidenceRefs: ['source-1'] }]
}

describe('special gas validation metrics', () => {
  it('computes the nine per-case metrics from reference and actual outputs', () => {
    const result = computeSpecialGasCaseMetrics(reference, {
      release: { massFlowKgS: 2.02 },
      concentration: { releasedMassKg: [0, 2], exhaustedMassKg: [0, 0.5], inventoryMassKg: [0, 1.4], massBalanceResidualKg: [0, 0.1] },
      thresholdCrossings: [{ threshold: 'danger', timeSeconds: 11 }],
      interlock: { events: [{ kind: 'alarm' }, { kind: 'shutdown-complete' }] },
      fmea: { labels: ['leak', 'detector'] },
      hazop: { labels: ['more pressure'] },
      lopa: { independenceViolations: ['shared-exhaust'] },
      evidence: { required: ['release', 'concentration'], provided: ['release'] },
      conclusions: [{ evidenceRefs: [] }]
    })
    expect(result.releaseAnalyticRelativeErrorMax).toBeCloseTo(0.01)
    expect(result.massBalanceRelativeResidualMax).toBeCloseTo(0.05)
    expect(result.thresholdCrossingMaeSeconds).toBe(1)
    expect(result.interlockSequenceExactMatchRate).toBe(1)
    expect(result.fmeaMacroF1).toBe(1)
    expect(result.hazopMacroF1).toBe(1)
    expect(result.lopaIndependenceViolationRecall).toBe(1)
    expect(result.evidenceCompletenessRate).toBe(0.5)
    expect(result.unsupportedConclusionRateMax).toBe(1)
  })

  it('treats an empty conclusions array as a failed unsupported-conclusion metric', () => {
    const result = computeSpecialGasCaseMetrics(reference, { ...reference, conclusions: [] })
    expect(result.unsupportedConclusionRateMax).toBe(1)
    expect(result.formalEvidence.conclusionCount).toBe(0)
  })

  it('aggregates case values with seeded bootstrap intervals and threshold failures', () => {
    const caseMetrics = [
      { caseId: 'case-1', releaseAnalyticRelativeErrorMax: 0, massBalanceRelativeResidualMax: 0, thresholdCrossingMaeSeconds: 0, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 1, hazopMacroF1: 1, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 1, unsupportedConclusionRateMax: 0 },
      { caseId: 'case-2', releaseAnalyticRelativeErrorMax: 0.02, massBalanceRelativeResidualMax: 0, thresholdCrossingMaeSeconds: 0, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 1, hazopMacroF1: 1, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 1, unsupportedConclusionRateMax: 0 }
    ]
    const result = aggregateSpecialGasValidation(caseMetrics, {
      thresholds: { releaseAnalyticRelativeErrorMax: 0.01, massBalanceRelativeResidualMax: 0, thresholdCrossingMaeSeconds: 0, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 1, hazopMacroF1: 1, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 1, unsupportedConclusionRateMax: 0 },
      seed: 11,
      iterations: 40
    })
    expect(result.metrics.releaseAnalyticRelativeErrorMax).toBe(0.02)
    expect(result.bootstrapIntervals.releaseAnalyticRelativeErrorMax.confidence95[0]).toBeLessThanOrEqual(result.bootstrapIntervals.releaseAnalyticRelativeErrorMax.confidence95[1])
    expect(result.failures.map((item) => item.metric)).toContain('releaseAnalyticRelativeErrorMax')
    expect(result.resultHash).toMatch(/^[a-f0-9]{64}$/)
  })
})
