import { setActivePinia, createPinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSpecialGasValidationReviewStore } from '../specialGasValidationReview.js'

vi.mock('../../services/specialGasValidationApi.js', () => ({
  listValidationCases: vi.fn(async () => ({ cases: [{ caseId: 'case-1' }, { caseId: 'case-2' }] })),
  getValidationCase: vi.fn(async (_projectId, caseId) => ({ packet: { caseId, reviewStatus: 'pending' } })),
  submitValidationReview: vi.fn(async () => ({ decision: { rationale: 'saved' } })),
  freezeValidationProject: vi.fn(async () => ({ project: { status: 'frozen' } })),
  startValidationRun: vi.fn(async () => ({ run: { id: 'validation-run-1', status: 'running' } })),
  getLatestValidationReport: vi.fn(async () => ({ report: { id: 'report-1' } }))
}))

describe('special gas validation review store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('opens the selected case and preserves immutable state after REVIEW_IMMUTABLE', async () => {
    const store = useSpecialGasValidationReviewStore()
    await store.loadCases()
    expect(store.cases).toHaveLength(2)
    await store.openCase('case-2')
    expect(store.selectedCaseId).toBe('case-2')
    expect(store.packet.caseId).toBe('case-2')
    const error = Object.assign(new Error('review already exists'), { code: 'REVIEW_IMMUTABLE' })
    const api = await import('../../services/specialGasValidationApi.js')
    api.submitValidationReview.mockRejectedValueOnce(error)
    await expect(store.submit({ rationale: 'attempt' })).rejects.toMatchObject({ code: 'REVIEW_IMMUTABLE' })
    expect(store.immutable).toBe(true)
  })
})
