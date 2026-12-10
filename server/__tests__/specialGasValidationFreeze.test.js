import { describe, expect, it } from 'vitest'
import { freezeSpecialGasProject } from '../domains/specialGas/validation/freeze.js'

const userReviews = Array.from({ length: 24 }, (_, index) => ({ caseId: `case-${index + 1}`, reviewerId: `reviewer-${index + 1}`, status: 'human-reviewed' }))
const cases = Array.from({ length: 24 }, (_, index) => ({ caseId: `case-${index + 1}`, materialId: 'hydrogen-v1', scenario: { scenarioType: 'micro-leak' }, reference: { release: { massFlowKgS: 1 } } }))
const valid = () => ({ projectId: 'special-gas-cabinet-v1', handbookHash: 'handbook-hash', manifestHash: 'manifest-hash', rounds: [{ roundKey: 'round-a', caseCount: 24, fileHash: 'file-a', handbookHash: 'handbook-hash' }, { roundKey: 'round-b', caseCount: 24, fileHash: 'file-b', handbookHash: 'handbook-hash' }], cases, userReviews, disputes: [] })

describe('special gas validation freeze', () => {
  it('freezes only complete isolated rounds with human reviews', () => {
    const result = freezeSpecialGasProject(valid())
    expect(result.status).toBe('frozen')
    expect(result.frozenSnapshotHash).toBeTruthy()
    expect(result.caseCount).toBe(24)
  })
  it('returns SPECIAL_GAS_VALIDATION_NOT_READY before metrics when inputs are incomplete', () => {
    expect(() => freezeSpecialGasProject({ ...valid(), rounds: valid().rounds.slice(0, 1) })).toThrowError(expect.objectContaining({ code: 'SPECIAL_GAS_VALIDATION_NOT_READY' }))
  })

  it('accepts repository-shaped userReviews and rejects missing frozen references', () => {
    const fixture = valid()
    delete fixture.cases
    expect(() => freezeSpecialGasProject(fixture)).toThrowError(expect.objectContaining({ code: 'SPECIAL_GAS_VALIDATION_NOT_READY' }))
  })
})
