import { describe, expect, it, vi } from 'vitest'
import { runSpecialGasValidation } from '../domains/specialGas/validation/runValidation.js'

const perfectInterlockEvents = [
  { kind: 'leak-detected', timeSeconds: 10 },
  { kind: 'alarm', timeSeconds: 11 },
  { kind: 'shutdown-command', timeSeconds: 12 },
  { kind: 'shutdown-complete', timeSeconds: 13 }
]

function caseReference(index, overrides = {}) {
  return {
    release: { massFlowKgS: 1 },
    concentration: { releasedMassKg: [0, 1], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 1], massBalanceResidualKg: [0, 0] },
    thresholdCrossings: [{ threshold: 'danger', timeSeconds: 10 }],
    interlock: { events: perfectInterlockEvents },
    fmea: { labels: ['connection leak', 'late detection'] },
    hazop: { labels: ['more pressure'] },
    lopa: { independenceViolations: ['shared-exhaust'] },
    evidence: { required: ['release', 'concentration'], provided: ['release', 'concentration'] },
    conclusions: [{ id: `conclusion-${index}`, evidenceRefs: ['source-1'] }],
    ...overrides
  }
}

function validFrozenFixture({ actualOverrides = {}, thresholdOverrides = {} } = {}) {
  const cases = Array.from({ length: 24 }, (_, index) => ({
    caseId: `case-${index + 1}`,
    materialId: 'hydrogen-v1',
    scenario: { scenarioType: index % 2 ? 'micro-leak' : 'normal' },
    reference: caseReference(index)
  }))
  return {
    projectId: 'special-gas-cabinet-v1', handbookHash: 'handbook-hash', manifestHash: 'manifest-hash',
    rounds: [{ roundKey: 'round-a', caseCount: 24, fileHash: 'file-a', handbookHash: 'handbook-hash' }, { roundKey: 'round-b', caseCount: 24, fileHash: 'file-b', handbookHash: 'handbook-hash' }],
    userReviews: Array.from({ length: 24 }, (_, index) => ({ caseId: `case-${index + 1}`, status: 'human-reviewed' })), disputes: [],
    frozen: true,
    frozenSnapshot: { frozenSnapshotHash: 'snapshot-hash' },
    cases,
    manifest: { validationThresholds: { releaseAnalyticRelativeErrorMax: 0.01, massBalanceRelativeResidualMax: 0.005, thresholdCrossingMaeSeconds: 1, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 0.8, hazopMacroF1: 0.75, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 0.95, unsupportedConclusionRateMax: 0.05, ...thresholdOverrides } },
    actualOverrides
  }
}

function executorFor(fixture, { mutate } = {}) {
  return vi.fn(async (item) => {
    const actual = structuredClone(item.reference)
    if (mutate) mutate(actual, item)
    return actual
  })
}

describe('special gas validation runner', () => {
  it('never upgrades an internal report to qualified', async () => {
    const fixture = validFrozenFixture()
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executorFor(fixture) })
    expect(result.exitCode).toBe(0)
    expect(result.validationStatus).toBe('internally-validated')
    expect(JSON.stringify(result)).not.toMatch(/"qualified"/)
  })
  it('fails before metrics when two rounds or user reviews are incomplete', async () => {
    const fixture = validFrozenFixture()
    fixture.rounds = fixture.rounds.slice(0, 1)
    fixture.userReviews = fixture.userReviews.slice(0, 23)
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executorFor(fixture) })
    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.code)).toContain('SPECIAL_GAS_VALIDATION_NOT_READY')
  })
  it('rejects a fixture that has rounds but no frozen cases and reference data', async () => {
    const fixture = validFrozenFixture()
    delete fixture.cases
    const executor = vi.fn()
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executor })
    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.code)).toContain('SPECIAL_GAS_VALIDATION_NOT_READY')
    expect(executor).not.toHaveBeenCalled()
  })
  it('executes every frozen case and derives metrics instead of accepting fixture metrics', async () => {
    const fixture = validFrozenFixture()
    fixture.metrics = { releaseAnalyticRelativeErrorMax: 0 }
    const executor = executorFor(fixture)
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executor, iterations: 25 })
    expect(executor).toHaveBeenCalledTimes(24)
    expect(result.metrics.releaseAnalyticRelativeErrorMax).toBe(0)
    expect(result.caseMetrics).toHaveLength(24)
  })
  it('uses manifest thresholds and produces a non-degenerate bootstrap interval for varied cases', async () => {
    const fixture = validFrozenFixture({ thresholdOverrides: { releaseAnalyticRelativeErrorMax: 0.001 } })
    const executor = executorFor(fixture, { mutate: (actual, item) => {
      if (item.caseId === 'case-1') actual.release.massFlowKgS = 1.01
    } })
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executor, iterations: 100, seed: 7 })
    expect(result.thresholds.releaseAnalyticRelativeErrorMax).toBe(0.001)
    expect(result.failures.map((item) => item.metric)).toContain('releaseAnalyticRelativeErrorMax')
    expect(result.bootstrapIntervals.releaseAnalyticRelativeErrorMax.confidence95[0]).not.toBe(result.bootstrapIntervals.releaseAnalyticRelativeErrorMax.confidence95[1])
  })
  it('fails when a formal conclusion has no evidence reference', async () => {
    const fixture = validFrozenFixture()
    const executor = executorFor(fixture, { mutate: (actual, item) => {
      if (item.caseId === 'case-1') actual.conclusions = [{ id: 'unsupported', evidenceRefs: [] }]
    } })
    const result = await runSpecialGasValidation(fixture, { caseExecutor: executor, iterations: 25 })
    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.metric)).toContain('unsupportedConclusionRateMax')
  })

  it('returns exit 2 for a case execution exception instead of treating it as not-ready', async () => {
    const fixture = validFrozenFixture()
    const result = await runSpecialGasValidation(fixture, { caseExecutor: async () => { throw new Error('worker offline') } })
    expect(result.exitCode).toBe(2)
    expect(result.failures[0]).toMatchObject({ code: 'SPECIAL_GAS_CASE_EXECUTION_FAILED' })
  })
})
